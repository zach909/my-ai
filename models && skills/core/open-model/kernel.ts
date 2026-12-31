/**
 * The one hot loop of the open model: multiply 8-bit weights by 8-bit
 * activations, 32 at a time, each group of 32 with its own float scale.
 *
 * Plain JavaScript does this at about 1 billion multiply-adds a second, which
 * is several seconds per word for a 600M-weight model. WebAssembly's 128-bit
 * SIMD does it several times faster on the same CPU core, and every runtime
 * this app runs on (Node, Bun) has it built in. There is no WebAssembly
 * toolchain here and none is added: the module below is written byte by byte
 * from the WebAssembly binary format (about 200 bytes), by this file. If the
 * runtime cannot compile it, the same arithmetic runs in plain JavaScript.
 *
 * Memory layout is the caller's (model.ts): one WebAssembly.Memory holds the
 * weights, their scales and the activations, addressed by byte offset.
 *
 *   matmul(w, s, xq, xs, y, rows, cols, ntok, ystride)
 *     w   int8   [rows][cols]          weights
 *     s   f32    [rows][cols/32]       weight scale per group of 32
 *     xq  int8   [ntok][cols]          activations, quantized
 *     xs  f32    [ntok][cols/32]       activation scale per group of 32
 *     y   f32    [ntok][ystride]       out: y[t][r] = sum_g s*xs*dot(w,xq)
 *
 * ystride lets a thread fill just its own slice of rows of a wider output.
 *
 * The token loop is inside the row loop, so one weight row (1-3 KB) is read
 * from memory once and reused for every token of a prompt.
 *
 * Fastest first: the Rust kernel (native/q8.rs through native-addon.ts, 256-bit
 * AVX2 on x86-64, bit-for-bit the same results), then the WebAssembly module
 * below, then plain JavaScript. NEUROCLAW_NATIVE=off skips the Rust one.
 */
import { loadNativeAddon } from "./native-addon.js";

export const GROUP = 32;

// ---- a tiny WebAssembly writer -------------------------------------------

export function uleb(n: number): number[] {
  const out: number[] = [];
  do {
    let b = n & 0x7f;
    n >>>= 7;
    if (n !== 0) b |= 0x80;
    out.push(b);
  } while (n !== 0);
  return out;
}
export function sleb(n: number): number[] {
  const out: number[] = [];
  for (;;) {
    const b = n & 0x7f;
    n >>= 7;
    if ((n === 0 && (b & 0x40) === 0) || (n === -1 && (b & 0x40) !== 0)) { out.push(b); return out; }
    out.push(b | 0x80);
  }
}
export function section(id: number, body: number[]): number[] {
  return [id, ...uleb(body.length), ...body];
}
export function vec(items: number[][]): number[] {
  return [...uleb(items.length), ...items.flat()];
}
export function name(s: string): number[] {
  const b = [...Buffer.from(s, "utf8")];
  return [...uleb(b.length), ...b];
}

// opcodes
const I32 = 0x7f, F32 = 0x7d, V128 = 0x7b;
const LOOP = 0x03, END = 0x0b, BR_IF = 0x0d, EMPTY = 0x40, BLOCK = 0x02;
const GET = 0x20, SET = 0x21, TEE = 0x22;
const I32_CONST = 0x41, F32_CONST = 0x43;
const I32_ADD = 0x6a, I32_SHL = 0x74, I32_SHR_U = 0x76, I32_LT_U = 0x49, I32_EQZ = 0x45, I32_MUL = 0x6c;
const F32_ADD = 0x92, F32_MUL = 0x94, F32_CONVERT_I32_S = 0xb2;
const F32_LOAD = 0x2a, F32_STORE = 0x38;
const SIMD = 0xfd;
const simd = (op: number, ...imm: number[]) => [SIMD, ...uleb(op), ...imm];
const V128_LOAD8X8_S = (offset: number) => simd(0x01, 0, ...uleb(offset)); // align 2^0
const I32X4_DOT_I16X8_S = simd(0xba);
const I32X4_ADD = simd(0xae);
const I32X4_EXTRACT = (lane: number) => simd(0x1b, lane);
const memarg = (align: number, offset: number) => [align, ...uleb(offset)];

function f32const(v: number): number[] {
  const b = Buffer.alloc(4);
  b.writeFloatLE(v);
  return [F32_CONST, ...b];
}

/** The module's bytes. Exported so a test can check it validates. */
export function kernelModuleBytes(shared: boolean): Uint8Array<ArrayBuffer> {
  // params: 0 w, 1 s, 2 xq, 3 xs, 4 y, 5 rows, 6 cols, 7 ntok, 8 ystride
  // locals: 9 r, 10 t, 11 g, 12 ngroups, 13 wp, 14 sp, 15 xp, 16 xsp, 17 rowW, 18 rowS (i32)
  //         19 acc (f32)   20 v (v128)
  const P = { w: 0, s: 1, xq: 2, xs: 3, y: 4, rows: 5, cols: 6, ntok: 7, ystride: 8 };
  const L = { r: 9, t: 10, g: 11, ng: 12, wp: 13, sp: 14, xp: 15, xsp: 16, rowW: 17, rowS: 18, acc: 19, v: 20 };
  const get = (i: number) => [GET, i];
  const set = (i: number) => [SET, i];
  const tee = (i: number) => [TEE, i];
  const addI = (i: number, n: number) => [...get(i), I32_CONST, ...sleb(n), I32_ADD, ...set(i)];

  const dot8 = (off: number) => [...get(L.wp), ...V128_LOAD8X8_S(off), ...get(L.xp), ...V128_LOAD8X8_S(off), ...I32X4_DOT_I16X8_S];

  const groupBody = [
    // v = dot(w[0..8],x[0..8]) + dot(8..16) + dot(16..24) + dot(24..32)
    ...dot8(0), ...dot8(8), ...I32X4_ADD, ...dot8(16), ...I32X4_ADD, ...dot8(24), ...I32X4_ADD,
    ...tee(L.v), ...I32X4_EXTRACT(0),
    ...get(L.v), ...I32X4_EXTRACT(1), I32_ADD,
    ...get(L.v), ...I32X4_EXTRACT(2), I32_ADD,
    ...get(L.v), ...I32X4_EXTRACT(3), I32_ADD,
    F32_CONVERT_I32_S,
    ...get(L.sp), F32_LOAD, ...memarg(2, 0), F32_MUL,
    ...get(L.xsp), F32_LOAD, ...memarg(2, 0), F32_MUL,
    ...get(L.acc), F32_ADD, ...set(L.acc),
    ...addI(L.wp, 32), ...addI(L.xp, 32), ...addI(L.sp, 4), ...addI(L.xsp, 4),
    ...addI(L.g, 1),
  ];

  const body = [
    // ng = cols >> 5
    ...get(P.cols), I32_CONST, 5, I32_SHR_U, ...set(L.ng),
    // if rows == 0 or ntok == 0 or ng == 0: return
    BLOCK, EMPTY,
    ...get(P.rows), I32_EQZ, BR_IF, 0,
    ...get(P.ntok), I32_EQZ, BR_IF, 0,
    ...get(L.ng), I32_EQZ, BR_IF, 0,
    I32_CONST, 0, ...set(L.r),
    LOOP, EMPTY, // rows
      // rowW = w + r*cols ; rowS = s + r*ng*4
      ...get(P.w), ...get(L.r), ...get(P.cols), I32_MUL, I32_ADD, ...set(L.rowW),
      ...get(P.s), ...get(L.r), ...get(L.ng), I32_MUL, I32_CONST, 2, I32_SHL, I32_ADD, ...set(L.rowS),
      I32_CONST, 0, ...set(L.t),
      ...get(P.xq), ...set(L.xp),
      ...get(P.xs), ...set(L.xsp),
      LOOP, EMPTY, // tokens
        ...get(L.rowW), ...set(L.wp),
        ...get(L.rowS), ...set(L.sp),
        ...f32const(0), ...set(L.acc),
        I32_CONST, 0, ...set(L.g),
        LOOP, EMPTY, // groups
          ...groupBody,
          ...get(L.g), ...get(L.ng), I32_LT_U, BR_IF, 0,
        END,
        // y[t*ystride + r] = acc
        ...get(P.y), ...get(L.t), ...get(P.ystride), I32_MUL, ...get(L.r), I32_ADD, I32_CONST, 2, I32_SHL, I32_ADD,
        ...get(L.acc), F32_STORE, ...memarg(2, 0),
        ...addI(L.t, 1),
        ...get(L.t), ...get(P.ntok), I32_LT_U, BR_IF, 0,
      END,
      ...addI(L.r, 1),
      ...get(L.r), ...get(P.rows), I32_LT_U, BR_IF, 0,
    END,
    END, // block
    END, // function
  ];
  const locals = vec([[10, I32], [1, F32], [1, V128]]);
  const func = [...locals, ...body];

  const bytes = [
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...section(1, vec([[0x60, ...vec([[I32], [I32], [I32], [I32], [I32], [I32], [I32], [I32], [I32]]), 0x00]])),
    // import env.memory: limits min 1, max 65536 pages (4 GiB), shared if asked
    ...section(2, vec([[...name("env"), ...name("memory"), 0x02, shared ? 0x03 : 0x01, ...uleb(1), ...uleb(65536)]])),
    ...section(3, vec([[0x00]])),
    ...section(7, vec([[...name("matmul"), 0x00, 0x00]])),
    ...section(10, vec([[...uleb(func.length), ...func]])),
  ];
  return new Uint8Array(bytes);
}

export type MatmulFn = (w: number, s: number, xq: number, xs: number, y: number, rows: number, cols: number, ntok: number, ystride: number) => void;

export interface Kernel {
  memory: WebAssembly.Memory;
  matmul: MatmulFn;
  /** "native-avx2" / "native" (Rust), "wasm-simd" or "javascript". */
  kind: string;
}

/** A matmul written in plain JavaScript over the same memory, for runtimes without WebAssembly SIMD. */
// Offsets are divided, not shifted: `>> 2` turns an offset past 2 GiB negative.
function jsMatmul(memory: WebAssembly.Memory): MatmulFn {
  return (w, s, xq, xs, y, rows, cols, ntok, ystride) => {
    const buf = memory.buffer;
    const I8 = new Int8Array(buf);
    const F = new Float32Array(buf);
    const ng = cols / GROUP;
    for (let r = 0; r < rows; r++) {
      const rowW = w + r * cols;
      const rowS = s / 4 + r * ng;
      for (let t = 0; t < ntok; t++) {
        const xrow = xq + t * cols;
        const xsrow = xs / 4 + t * ng;
        let acc = 0;
        for (let g = 0; g < ng; g++) {
          const wo = rowW + g * GROUP, xo = xrow + g * GROUP;
          let sum = 0;
          for (let k = 0; k < GROUP; k++) sum += I8[wo + k] * I8[xo + k];
          acc += sum * F[rowS + g] * F[xsrow + g];
        }
        F[y / 4 + t * ystride + r] = acc;
      }
    }
  };
}

/** The Rust matmul over `memory`, or null where the addon is not available. */
function nativeMatmul(memory: WebAssembly.Memory): { fn: MatmulFn; kind: string } | null {
  const addon = loadNativeAddon();
  if (!addon) return null;
  let buf = memory.buffer;
  let view = new Uint8Array(buf);
  const mm = addon.matmul;
  return {
    kind: addon.kind(),
    fn: (w, s, xq, xs, y, rows, cols, ntok, ystride) => {
      if (memory.buffer !== buf) { buf = memory.buffer; view = new Uint8Array(buf); }
      mm(view, w, s, xq, xs, y, rows, cols, ntok, ystride);
    },
  };
}

/** Which kernels to try: `forceJs` = plain JavaScript only, `wasm` = skip the Rust one. */
export interface KernelChoice { forceJs?: boolean; wasm?: boolean }

/**
 * Make a kernel over a fresh memory of `bytes` (rounded up to 64 KiB pages).
 * `forceJs` skips Rust and WebAssembly, `wasm` skips Rust (tests compare them).
 */
export function createKernel(bytes: number, opts: KernelChoice & { shared?: boolean } = {}): Kernel {
  const pages = Math.ceil(bytes / 65536);
  if (pages > 65536) throw new Error(`open model needs ${Math.round(bytes / 2 ** 30)} GiB, more than one memory can hold`);
  const shared = !!opts.shared;
  const memory = new WebAssembly.Memory({ initial: pages, maximum: 65536, ...(shared ? { shared: true } : {}) } as WebAssembly.MemoryDescriptor);
  if (!opts.forceJs && !opts.wasm) {
    const n = nativeMatmul(memory);
    if (n) return { memory, matmul: n.fn, kind: n.kind };
  }
  if (!opts.forceJs) {
    try {
      const mod = new WebAssembly.Module(kernelModuleBytes(shared));
      const inst = new WebAssembly.Instance(mod, { env: { memory } });
      return { memory, matmul: inst.exports.matmul as unknown as MatmulFn, kind: "wasm-simd" };
    } catch {
      // fall through to plain JavaScript
    }
  }
  return { memory, matmul: jsMatmul(memory), kind: "javascript" };
}

/** The fused island half (gate+up+silu+quantize, native/fused.rs) for rows i0..i1, offsets as matmul. */
export type SwigluFn = (w: number, s: number, xq: number, xs: number, ffn: number, cols: number, ntok: number, aq: number, as: number, i0: number, i1: number) => void;

/**
 * The Rust fused swiglu over `memory`, or null (no addon, an addon without it, or NEUROCLAW_FUSED=off: then the
 * model runs the separate steps as before).
 */
export function nativeSwiglu(memory: WebAssembly.Memory): SwigluFn | null {
  if (/^(0|off|false|no)$/i.test(process.env.NEUROCLAW_FUSED ?? "")) return null;
  const addon = loadNativeAddon();
  if (!addon || typeof addon.swigluQ8 !== "function") return null;
  let buf = memory.buffer;
  let view = new Uint8Array(buf);
  const f = addon.swigluQ8.bind(addon);
  return (w, s, xq, xs, ffn, cols, ntok, aq, as, i0, i1) => {
    if (memory.buffer !== buf) { buf = memory.buffer; view = new Uint8Array(buf); }
    f(view, w, s, xq, xs, ffn, cols, ntok, aq, as, i0, i1);
  };
}

/** Instantiate the kernel over an existing (shared) memory, for a worker thread. */
export function kernelOver(memory: WebAssembly.Memory, shared: boolean, kind = "wasm-simd"): MatmulFn {
  if (kind.startsWith("native")) {
    const n = nativeMatmul(memory);
    if (n) return n.fn;
  }
  if (kind === "javascript") return jsMatmul(memory);
  try {
    const mod = new WebAssembly.Module(kernelModuleBytes(shared));
    const inst = new WebAssembly.Instance(mod, { env: { memory } });
    return inst.exports.matmul as unknown as MatmulFn;
  } catch {
    return jsMatmul(memory);
  }
}
