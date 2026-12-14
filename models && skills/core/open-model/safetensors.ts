/**
 * Our own reader for the safetensors format, over a local file or over HTTP
 * byte ranges, so a model can be read piece by piece while it downloads and
 * the whole file never has to be stored.
 *
 * A safetensors file is: 8 bytes (little-endian length n), then n bytes of
 * JSON naming every tensor with its dtype, shape and [start, end) byte range
 * counted from the end of that JSON, then the tensors' bytes.
 *
 * Also here: turning BF16/F16/F32 bytes into floats, and MXFP4 (4-bit floats
 * in groups of 32 with one power-of-two scale per group, the form Kimi's
 * experts are published in) into floats.
 */
import { closeSync, fstatSync, openSync, readSync } from "node:fs";

/** Somewhere bytes can be read from by position. */
export interface ByteSource {
  label: string;
  read(start: number, length: number): Promise<Uint8Array>;
  /** The whole thing as text (config files, the piece table). */
  text(): Promise<string>;
}

export function fileSource(file: string): ByteSource {
  return {
    label: file,
    async read(start, length) {
      const fd = openSync(file, "r");
      try {
        const out = new Uint8Array(length);
        let got = 0;
        while (got < length) {
          const n = readSync(fd, out, got, length - got, start + got);
          if (n <= 0) throw new Error(`${file}: ended at byte ${start + got}, wanted ${start + length}`);
          got += n;
        }
        return out;
      } finally {
        closeSync(fd);
      }
    },
    async text() {
      const fd = openSync(file, "r");
      try {
        const size = fstatSync(fd).size;
        const out = Buffer.alloc(size);
        readSync(fd, out, 0, size, 0);
        return out.toString("utf8");
      } finally {
        closeSync(fd);
      }
    },
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Bytes over HTTP. Every read is one ranged request; failed requests are tried again. */
export function httpSource(url: string, opts: { retries?: number; onRequest?: (start: number, length: number) => void } = {}): ByteSource {
  const retries = opts.retries ?? 6;
  async function withRetry<T>(what: string, fn: () => Promise<T>): Promise<T> {
    let last: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await fn();
      } catch (err) {
        last = err;
        if (attempt < retries) await sleep(Math.min(60_000, 1000 * 2 ** attempt));
      }
    }
    throw new Error(`${what}: ${(last as Error)?.message ?? last}`);
  }
  return {
    label: url,
    read(start, length) {
      opts.onRequest?.(start, length);
      return withRetry(`${url} bytes ${start}-${start + length - 1}`, async () => {
        const res = await fetch(url, { headers: { Range: `bytes=${start}-${start + length - 1}` }, redirect: "follow" });
        if (res.status !== 206 && !(res.status === 200 && start === 0)) throw new Error(`HTTP ${res.status}`);
        const buf = new Uint8Array(await res.arrayBuffer());
        // A server that ignores Range sends everything from byte 0.
        const out = res.status === 200 ? buf.subarray(0, length) : buf;
        if (out.length !== length) throw new Error(`got ${out.length} bytes, wanted ${length}`);
        return out;
      });
    },
    text() {
      return withRetry(url, async () => {
        const res = await fetch(url, { redirect: "follow" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      });
    },
  };
}

export interface StTensor {
  name: string;
  dtype: string;
  shape: number[];
  /** Absolute byte range in the file. */
  start: number;
  end: number;
}

/** Read a safetensors header: two small reads, never the tensors. */
export async function readSafetensorsHeader(src: ByteSource): Promise<Map<string, StTensor>> {
  const lenBytes = await src.read(0, 8);
  const n = Number(new DataView(lenBytes.buffer, lenBytes.byteOffset, 8).getBigUint64(0, true));
  if (n <= 0 || n > 512 * 1024 * 1024) throw new Error(`${src.label}: not a safetensors file (header length ${n})`);
  const json = JSON.parse(Buffer.from(await src.read(8, n)).toString("utf8")) as Record<string, { dtype: string; shape: number[]; data_offsets: [number, number] }>;
  const base = 8 + n;
  const out = new Map<string, StTensor>();
  for (const [name, t] of Object.entries(json)) {
    if (name === "__metadata__") continue;
    out.set(name, { name, dtype: t.dtype, shape: t.shape, start: base + t.data_offsets[0], end: base + t.data_offsets[1] });
  }
  return out;
}

export function elementCountOf(t: { shape: number[] }): number {
  return t.shape.reduce((a, b) => a * b, 1);
}

/** f16 bits -> number. */
export function halfToFloat(h: number): number {
  const s = h & 0x8000 ? -1 : 1;
  const e = (h >> 10) & 0x1f;
  const m = h & 0x3ff;
  if (e === 0) return s * m * 2 ** -24;
  if (e === 31) return m ? NaN : s * Infinity;
  return s * (1 + m / 1024) * 2 ** (e - 15);
}

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
/** number -> f16 bits (round to nearest even). */
export function floatToHalf(x: number): number {
  f32[0] = x;
  const b = u32[0];
  const sign = (b >>> 16) & 0x8000;
  const exp = (b >>> 23) & 0xff;
  let mant = b & 0x7fffff;
  if (exp === 0xff) return sign | 0x7c00 | (mant ? 0x200 : 0);
  let e = exp - 127 + 15;
  if (e >= 31) return sign | 0x7c00;
  if (e <= 0) {
    if (e < -10) return sign;
    mant |= 0x800000;
    const shift = 14 - e;
    let half = mant >> shift;
    const rem = mant & ((1 << shift) - 1), mid = 1 << (shift - 1);
    if (rem > mid || (rem === mid && half & 1)) half++;
    return sign | half;
  }
  let half = (e << 10) | (mant >> 13);
  const rem = mant & 0x1fff;
  if (rem > 0x1000 || (rem === 0x1000 && half & 1)) half++;
  return sign | half;
}

/** Floats from BF16, F16 or F32 bytes. */
export function decodeFloats(dtype: string, bytes: Uint8Array): Float32Array {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dtype === "F32") {
    const out = new Float32Array(bytes.byteLength / 4);
    for (let i = 0; i < out.length; i++) out[i] = dv.getFloat32(i * 4, true);
    return out;
  }
  if (dtype === "BF16") {
    const out = new Float32Array(bytes.byteLength / 2);
    const u = new Uint32Array(out.buffer);
    for (let i = 0; i < out.length; i++) u[i] = dv.getUint16(i * 2, true) << 16;
    return out;
  }
  if (dtype === "F16") {
    const out = new Float32Array(bytes.byteLength / 2);
    for (let i = 0; i < out.length; i++) out[i] = halfToFloat(dv.getUint16(i * 2, true));
    return out;
  }
  throw new Error(`cannot read ${dtype} as numbers`);
}

/** The sixteen 4-bit float (E2M1) values: bit 3 is the sign. */
export const FP4_VALUES = Float32Array.from([0, 0.5, 1, 1.5, 2, 3, 4, 6, -0, -0.5, -1, -1.5, -2, -3, -4, -6]);

/** A power-of-two scale stored as its exponent byte (E8M0): 2^(e-127). */
export function e8m0(e: number): number {
  return e === 255 ? 0 : 2 ** (e - 127);
}

/**
 * MXFP4 to floats: `packed` holds two 4-bit values per byte (the even
 * column in the low half), `scales` one exponent byte per 32 values.
 */
export function dequantMxfp4(packed: Uint8Array, scales: Uint8Array, rows: number, cols: number): Float32Array {
  const out = new Float32Array(rows * cols);
  const groups = cols / 32;
  for (let r = 0; r < rows; r++) {
    for (let g = 0; g < groups; g++) {
      const s = e8m0(scales[r * groups + g]);
      const o = r * cols + g * 32;
      const p = (r * cols + g * 32) >> 1;
      for (let k = 0; k < 16; k++) {
        const b = packed[p + k];
        out[o + 2 * k] = FP4_VALUES[b & 15] * s;
        out[o + 2 * k + 1] = FP4_VALUES[b >> 4] * s;
      }
    }
  }
  return out;
}
