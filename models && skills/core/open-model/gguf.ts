/**
 * Reads a GGUF file: the single-file format open-weights models are published
 * in (header, key/value metadata, tensor table, then the raw tensor bytes).
 *
 * Written here from the format's description, with Node built-ins only. Used
 * once, when a downloaded model is converted into this app's own text weights
 * (text-weights.ts); the running AI never reads GGUF.
 *
 * Only the tensor encodings the supported models actually ship in are decoded:
 * F32, F16, BF16, Q8_0, Q4_0, Q4_K, Q5_K and Q6_K. Anything else is refused by
 * name rather than guessed at.
 */
import { closeSync, openSync, readSync, fstatSync } from "node:fs";

export type GgufValue = number | bigint | boolean | string | GgufValue[];

export interface GgufTensorInfo {
  name: string;
  /** ggml order: dims[0] is the innermost (contiguous) dimension. */
  dims: number[];
  type: number;
  /** Absolute byte offset of the tensor's data in the file. */
  offset: number;
  byteLength: number;
}

export interface GgufFile {
  path: string;
  version: number;
  metadata: Map<string, GgufValue>;
  tensors: Map<string, GgufTensorInfo>;
}

export const GGML_TYPE = {
  F32: 0, F16: 1, Q4_0: 2, Q4_1: 3, Q5_0: 6, Q5_1: 7, Q8_0: 8, Q8_1: 9,
  Q2_K: 10, Q3_K: 11, Q4_K: 12, Q5_K: 13, Q6_K: 14, Q8_K: 15, BF16: 30,
} as const;

/** [elements per block, bytes per block] for each decodable type. */
const BLOCK: Record<number, [number, number]> = {
  [GGML_TYPE.F32]: [1, 4],
  [GGML_TYPE.F16]: [1, 2],
  [GGML_TYPE.BF16]: [1, 2],
  [GGML_TYPE.Q8_0]: [32, 34],
  [GGML_TYPE.Q4_0]: [32, 18],
  [GGML_TYPE.Q4_K]: [256, 144],
  [GGML_TYPE.Q5_K]: [256, 176],
  [GGML_TYPE.Q6_K]: [256, 210],
};

export function ggmlTypeName(type: number): string {
  for (const [k, v] of Object.entries(GGML_TYPE)) if (v === type) return k;
  return `type ${type}`;
}

/** A forward-only reader over a file descriptor, buffered. */
class Cursor {
  private buf = Buffer.alloc(1 << 20);
  private bufStart = 0;
  private bufLen = 0;
  pos = 0;
  constructor(private fd: number) {}
  private ensure(n: number): void {
    if (this.pos >= this.bufStart && this.pos + n <= this.bufStart + this.bufLen) return;
    if (n > this.buf.length) this.buf = Buffer.alloc(n * 2);
    this.bufStart = this.pos;
    this.bufLen = readSync(this.fd, this.buf, 0, this.buf.length, this.pos);
    if (this.bufLen < n) throw new Error(`GGUF: file ends early at byte ${this.pos}`);
  }
  private at(n: number): number { this.ensure(n); const o = this.pos - this.bufStart; this.pos += n; return o; }
  u8(): number { return this.buf[this.at(1)]; }
  i8(): number { return this.buf.readInt8(this.at(1)); }
  u16(): number { return this.buf.readUInt16LE(this.at(2)); }
  i16(): number { return this.buf.readInt16LE(this.at(2)); }
  u32(): number { return this.buf.readUInt32LE(this.at(4)); }
  i32(): number { return this.buf.readInt32LE(this.at(4)); }
  f32(): number { return this.buf.readFloatLE(this.at(4)); }
  f64(): number { return this.buf.readDoubleLE(this.at(8)); }
  u64(): bigint { return this.buf.readBigUInt64LE(this.at(8)); }
  i64(): bigint { return this.buf.readBigInt64LE(this.at(8)); }
  /** A u64 that must fit in a JS number (counts, lengths, offsets). */
  size(): number {
    const v = this.u64();
    if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("GGUF: size too large");
    return Number(v);
  }
  str(): string {
    const n = this.size();
    if (n === 0) return "";
    const o = this.at(n);
    return this.buf.toString("utf8", o, o + n);
  }
}

function readValue(c: Cursor, type: number): GgufValue {
  switch (type) {
    case 0: return c.u8();
    case 1: return c.i8();
    case 2: return c.u16();
    case 3: return c.i16();
    case 4: return c.u32();
    case 5: return c.i32();
    case 6: return c.f32();
    case 7: return c.u8() !== 0;
    case 8: return c.str();
    case 9: {
      const inner = c.u32();
      const n = c.size();
      const out: GgufValue[] = new Array(n);
      for (let i = 0; i < n; i++) out[i] = readValue(c, inner);
      return out;
    }
    case 10: return c.u64();
    case 11: return c.i64();
    case 12: return c.f64();
    default: throw new Error(`GGUF: unknown metadata value type ${type}`);
  }
}

/** Read the header, metadata and tensor table. Tensor data is left on disk. */
export function readGguf(path: string): GgufFile {
  const fd = openSync(path, "r");
  try {
    const c = new Cursor(fd);
    const magic = c.u32();
    if (magic !== 0x46554747) throw new Error(`${path} is not a GGUF file`);
    const version = c.u32();
    if (version < 2 || version > 3) throw new Error(`GGUF version ${version} is not supported`);
    const tensorCount = c.size();
    const kvCount = c.size();
    const metadata = new Map<string, GgufValue>();
    for (let i = 0; i < kvCount; i++) {
      const key = c.str();
      const type = c.u32();
      metadata.set(key, readValue(c, type));
    }
    const pending: Array<{ name: string; dims: number[]; type: number; rel: number }> = [];
    for (let i = 0; i < tensorCount; i++) {
      const name = c.str();
      const nd = c.u32();
      const dims: number[] = [];
      for (let d = 0; d < nd; d++) dims.push(c.size());
      const type = c.u32();
      const rel = c.size();
      pending.push({ name, dims, type, rel });
    }
    const alignment = Number(metadata.get("general.alignment") ?? 32);
    const dataStart = Math.ceil(c.pos / alignment) * alignment;
    const fileSize = fstatSync(fd).size;
    const tensors = new Map<string, GgufTensorInfo>();
    for (const t of pending) {
      const count = t.dims.reduce((a, b) => a * b, 1);
      const block = BLOCK[t.type];
      const byteLength = block ? (count / block[0]) * block[1] : 0;
      const offset = dataStart + t.rel;
      if (block && offset + byteLength > fileSize) throw new Error(`GGUF: tensor ${t.name} runs past the end of the file`);
      tensors.set(t.name, { name: t.name, dims: t.dims, type: t.type, offset, byteLength });
    }
    return { path, version, metadata, tensors };
  } finally {
    closeSync(fd);
  }
}

// IEEE half -> float, through a lookup table (65536 entries, built once).
let HALF: Float32Array | null = null;
function halfTable(): Float32Array {
  if (HALF) return HALF;
  HALF = new Float32Array(65536);
  for (let h = 0; h < 65536; h++) {
    const s = h & 0x8000 ? -1 : 1;
    const e = (h >> 10) & 0x1f;
    const f = h & 0x3ff;
    HALF[h] = e === 0 ? s * f * 2 ** -24 : e === 31 ? (f ? NaN : s * Infinity) : s * (1 + f / 1024) * 2 ** (e - 15);
  }
  return HALF;
}

/** Element count of a tensor. */
export function elementCount(t: GgufTensorInfo): number {
  return t.dims.reduce((a, b) => a * b, 1);
}

/** Decode one tensor (or rows [rowStart, rowStart+rowCount) of it) to float32. */
export function readTensorF32(file: GgufFile, name: string, rowStart = 0, rowCount?: number): Float32Array {
  const t = file.tensors.get(name);
  if (!t) throw new Error(`GGUF: no tensor ${name}`);
  const block = BLOCK[t.type];
  if (!block) throw new Error(`GGUF: tensor ${name} is ${ggmlTypeName(t.type)}, which this reader does not decode`);
  const cols = t.dims[0];
  const rows = elementCount(t) / cols;
  const n = rowCount ?? rows - rowStart;
  if (cols % block[0] !== 0) throw new Error(`GGUF: ${name} rows do not split into whole blocks`);
  const rowBytes = (cols / block[0]) * block[1];
  const bytes = Buffer.alloc(n * rowBytes);
  const fd = openSync(file.path, "r");
  try {
    let got = 0;
    while (got < bytes.length) {
      const r = readSync(fd, bytes, got, bytes.length - got, t.offset + rowStart * rowBytes + got);
      if (r <= 0) throw new Error(`GGUF: short read on ${name}`);
      got += r;
    }
  } finally {
    closeSync(fd);
  }
  return decode(t.type, bytes, n * cols);
}

/** Decode `count` elements of `type` from `b`. Exported for tests. */
export function decode(type: number, b: Buffer, count: number): Float32Array {
  const out = new Float32Array(count);
  const H = halfTable();
  switch (type) {
    case GGML_TYPE.F32:
      for (let i = 0; i < count; i++) out[i] = b.readFloatLE(i * 4);
      return out;
    case GGML_TYPE.F16:
      for (let i = 0; i < count; i++) out[i] = H[b.readUInt16LE(i * 2)];
      return out;
    case GGML_TYPE.BF16: {
      const u = new Uint32Array(1);
      const f = new Float32Array(u.buffer);
      for (let i = 0; i < count; i++) { u[0] = b.readUInt16LE(i * 2) << 16; out[i] = f[0]; }
      return out;
    }
    case GGML_TYPE.Q8_0:
      for (let blk = 0, o = 0; o < count; blk += 34, o += 32) {
        const d = H[b.readUInt16LE(blk)];
        for (let j = 0; j < 32; j++) out[o + j] = d * b.readInt8(blk + 2 + j);
      }
      return out;
    case GGML_TYPE.Q4_0:
      for (let blk = 0, o = 0; o < count; blk += 18, o += 32) {
        const d = H[b.readUInt16LE(blk)];
        for (let j = 0; j < 16; j++) {
          const q = b[blk + 2 + j];
          out[o + j] = d * ((q & 0xf) - 8);
          out[o + j + 16] = d * ((q >> 4) - 8);
        }
      }
      return out;
    case GGML_TYPE.Q4_K:
      for (let blk = 0, o = 0; o < count; blk += 144, o += 256) {
        const d = H[b.readUInt16LE(blk)];
        const dmin = H[b.readUInt16LE(blk + 2)];
        const sc = blk + 4;
        let q = blk + 16;
        let y = o;
        for (let j = 0, is = 0; j < 256; j += 64, is += 2) {
          const [s1, m1] = scaleMinK4(b, sc, is);
          const [s2, m2] = scaleMinK4(b, sc, is + 1);
          const d1 = d * s1, mm1 = dmin * m1, d2 = d * s2, mm2 = dmin * m2;
          for (let l = 0; l < 32; l++) out[y + l] = d1 * (b[q + l] & 0xf) - mm1;
          for (let l = 0; l < 32; l++) out[y + 32 + l] = d2 * (b[q + l] >> 4) - mm2;
          q += 32;
          y += 64;
        }
      }
      return out;
    case GGML_TYPE.Q5_K:
      for (let blk = 0, o = 0; o < count; blk += 176, o += 256) {
        const d = H[b.readUInt16LE(blk)];
        const dmin = H[b.readUInt16LE(blk + 2)];
        const sc = blk + 4;
        const qh = blk + 16;
        let ql = blk + 48;
        let y = o;
        let u1 = 1, u2 = 2;
        for (let j = 0, is = 0; j < 256; j += 64, is += 2) {
          const [s1, m1] = scaleMinK4(b, sc, is);
          const [s2, m2] = scaleMinK4(b, sc, is + 1);
          const d1 = d * s1, mm1 = dmin * m1, d2 = d * s2, mm2 = dmin * m2;
          for (let l = 0; l < 32; l++) out[y + l] = d1 * ((b[ql + l] & 0xf) + (b[qh + l] & u1 ? 16 : 0)) - mm1;
          for (let l = 0; l < 32; l++) out[y + 32 + l] = d2 * ((b[ql + l] >> 4) + (b[qh + l] & u2 ? 16 : 0)) - mm2;
          ql += 32;
          y += 64;
          u1 <<= 2;
          u2 <<= 2;
        }
      }
      return out;
    case GGML_TYPE.Q6_K:
      for (let blk = 0, o = 0; o < count; blk += 210, o += 256) {
        let ql = blk;
        let qh = blk + 128;
        let sc = blk + 192;
        const d = H[b.readUInt16LE(blk + 208)];
        let y = o;
        for (let n = 0; n < 256; n += 128) {
          for (let l = 0; l < 32; l++) {
            const is = l >> 4;
            const h = b[qh + l];
            const q1 = ((b[ql + l] & 0xf) | ((h & 3) << 4)) - 32;
            const q2 = ((b[ql + l + 32] & 0xf) | (((h >> 2) & 3) << 4)) - 32;
            const q3 = ((b[ql + l] >> 4) | (((h >> 4) & 3) << 4)) - 32;
            const q4 = ((b[ql + l + 32] >> 4) | (((h >> 6) & 3) << 4)) - 32;
            out[y + l] = d * b.readInt8(sc + is) * q1;
            out[y + l + 32] = d * b.readInt8(sc + is + 2) * q2;
            out[y + l + 64] = d * b.readInt8(sc + is + 4) * q3;
            out[y + l + 96] = d * b.readInt8(sc + is + 6) * q4;
          }
          y += 128;
          ql += 64;
          qh += 32;
          sc += 8;
        }
      }
      return out;
    default:
      throw new Error(`GGUF: cannot decode ${ggmlTypeName(type)}`);
  }
}

/** The 6-bit scale and min packed into a K-quant block's 12 scale bytes. */
function scaleMinK4(b: Buffer, base: number, j: number): [number, number] {
  if (j < 4) return [b[base + j] & 63, b[base + j + 4] & 63];
  return [
    (b[base + j + 4] & 0xf) | ((b[base + j - 4] >> 6) << 4),
    (b[base + j + 4] >> 4) | ((b[base + j] >> 6) << 4),
  ];
}
