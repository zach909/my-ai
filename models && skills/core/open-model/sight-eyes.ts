/**
 * The eyes: the picture part of Kimi K3.1 Pro (the owner's choice, 2026-12-26), run by this project's own code.
 *
 * A picture comes in as 14 x 14 patches (sight-picture.ts). Each patch becomes a vector of 1024 numbers plus a learned
 * mark for where it sits. Then 27 layers follow; in each one every patch looks at every other patch (attention, with
 * the places turned into rotations: half for across, half for down) and is then worked on alone (two matrices with a
 * soft step between). At the end each square of 2 x 2 patches is joined into one vector of 4096 numbers, and
 * K3.1 Pro's own joiner turns that into a vector in the space of its words (7168 numbers).
 *
 * The big matrices are multiplied by the same kernel and threads as the language model (kernel.ts, pool.ts), 8-bit.
 *
 * The folder holds ordinary text weights (text-weights.ts), written by sight-convert.ts:
 *   eyes.txt              the sizes
 *   weights/<name>.txt    one file per matrix
 */
import { readFileSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import path from "node:path";
import { GROUP, createKernel, type Kernel } from "./kernel.js";
import { MatmulPool } from "./pool.js";
import { MERGE, PATCH, type Patches } from "./sight-picture.js";
import { matrixFileShape, readMatrixFileInto, readVector } from "./text-weights.js";

export interface EyesConfig {
  layers: number;
  dim: number;
  heads: number;
  /** Width of the three attention vectors, all heads together. */
  attn: number;
  ffn: number;
  /** The learned marks for places: this many down and across, stretched to the picture. */
  gridRows: number;
  gridCols: number;
  /** Width of the joiner's output: the word space of the model the eyes come from. */
  out: number;
  /** Added under the square root of the joiner's last norm. */
  outEps: number;
}

export const EYES_FILE = "eyes.txt";

export function writeEyesConfig(dir: string, c: EyesConfig): void {
  writeFileSync(path.join(dir, EYES_FILE), ["neuroclaw-eyes 1", ...Object.entries(c).map(([k, v]) => `${k} ${v}`)].join("\n") + "\n");
}

export function readEyesConfig(dir: string): EyesConfig {
  const lines = readFileSync(path.join(dir, EYES_FILE), "utf8").split("\n");
  if (lines[0] !== "neuroclaw-eyes 1") throw new Error(`${dir} holds no eyes`);
  const got = new Map(lines.slice(1).filter(Boolean).map((l) => [l.split(" ")[0], Number(l.split(" ")[1])]));
  const need = (k: keyof EyesConfig): number => {
    const v = got.get(k);
    if (v === undefined || !Number.isFinite(v) || v <= 0) throw new Error(`${EYES_FILE}: ${k} is missing`);
    return v;
  };
  const c: EyesConfig = { layers: need("layers"), dim: need("dim"), heads: need("heads"), attn: need("attn"), ffn: need("ffn"), gridRows: need("gridRows"), gridCols: need("gridCols"), out: need("out"), outEps: need("outEps") };
  if (c.attn % c.heads || (c.attn / c.heads) % 4) throw new Error(`${EYES_FILE}: ${c.attn} does not split into ${c.heads} heads`);
  return c;
}

interface Mat { rows: number; cols: number; w: number; s: number }

const F32_EPS = 2 ** -23;
const pad = (n: number): number => Math.ceil(n / GROUP) * GROUP;
/** Vectors multiplied at once. */
const CHUNK = 128;

export function rmsNorm(x: Float32Array, dim: number, gain: Float32Array, eps = F32_EPS): Float32Array {
  const out = new Float32Array(x.length);
  for (let o = 0; o < x.length; o += dim) {
    let sum = 0;
    for (let i = 0; i < dim; i++) sum += x[o + i] * x[o + i];
    const k = 1 / Math.sqrt(sum / dim + eps);
    for (let i = 0; i < dim; i++) out[o + i] = x[o + i] * k * gain[i];
  }
  return out;
}

/** The soft step in the layers (the tanh form). */
export const geluTanh = (x: number): number => 0.5 * x * (1 + Math.tanh(Math.sqrt(2 / Math.PI) * (x + 0.044715 * x * x * x)));

/** The error function, to about 7 digits: its series near zero, a continued fraction further out. */
export function erf(x: number): number {
  const a = Math.abs(x);
  if (a > 6) return Math.sign(x);
  if (a < 2.5) {
    let term = a, sum = a;
    for (let n = 1; n < 60 && Math.abs(term) > 1e-17; n++) { term *= (-a * a) / n; sum += term / (2 * n + 1); }
    return Math.sign(x) * (2 / Math.sqrt(Math.PI)) * sum;
  }
  let f = 0;
  for (let k = 40; k >= 1; k--) f = (k / 2) / (a + f);
  return Math.sign(x) * (1 - Math.exp(-a * a) / (Math.sqrt(Math.PI) * (a + f)));
}
/** The soft step in the joiner (the exact form). */
export const gelu = (x: number): number => 0.5 * x * (1 + erf(x / Math.SQRT2));

/** The learned place marks stretched from their own grid to the picture's (straight-line mixing of the four nearest). */
export function stretchPlaces(marks: Float32Array, fromRows: number, fromCols: number, dim: number, rows: number, cols: number): Float32Array {
  const out = new Float32Array(rows * cols * dim);
  const along = (i: number, from: number, to: number): [number, number, number] => {
    const at = Math.max(0, ((i + 0.5) * from) / to - 0.5), lo = Math.min(from - 1, Math.floor(at));
    return [lo, Math.min(from - 1, lo + 1), at - lo];
  };
  for (let y = 0; y < rows; y++) {
    const [y0, y1, fy] = along(y, fromRows, rows);
    for (let x = 0; x < cols; x++) {
      const [x0, x1, fx] = along(x, fromCols, cols);
      const a = (y0 * fromCols + x0) * dim, b = (y0 * fromCols + x1) * dim, c = (y1 * fromCols + x0) * dim, d = (y1 * fromCols + x1) * dim, o = (y * cols + x) * dim;
      for (let i = 0; i < dim; i++) out[o + i] = (1 - fy) * ((1 - fx) * marks[a + i] + fx * marks[b + i]) + fy * ((1 - fx) * marks[c + i] + fx * marks[d + i]);
    }
  }
  return out;
}

export interface Seen {
  /** Pieces down and across: one for each 28 x 28 pixels. */
  rows: number;
  cols: number;
  /** [rows * cols][4 * dim]: what the eyes see, before the joiner. */
  features: Float32Array;
  /** [rows * cols][out]: the same in the word space of the model the eyes come from. */
  words: Float32Array;
}

export class Eyes {
  readonly config: EyesConfig;
  readonly kernelKind: string;
  private readonly kernel: Kernel;
  private readonly pool: MatmulPool;
  private readonly F: Float32Array;
  private readonly I8: Int8Array;
  private readonly patchProj: Mat;
  private readonly blocks: Array<{ qkv: Mat; o: Mat; up: Mat; down: Mat; norm0: Float32Array; norm1: Float32Array }> = [];
  private readonly join0: Mat;
  private readonly join1: Mat;
  private readonly places: Float32Array;
  private readonly lastNorm: Float32Array;
  private readonly joinNorm: Float32Array;
  // working room in the kernel's memory
  private readonly xq: number;
  private readonly xs: number;
  private readonly y: number;
  /** One head's keys or values, as the weights of a multiply. */
  private readonly head: { w: number; s: number };

  /** `maxPatches`: the most patches one picture may have (sight-picture.ts toPatches, padding included). */
  constructor(dir: string, readonly maxPatches: number, opts: { threads?: number; forceJs?: boolean } = {}) {
    const c = (this.config = readEyesConfig(dir));
    const file = (name: string) => path.join(dir, "weights", `${name}.txt`);
    let top = 0;
    const take = (bytes: number) => { const at = top; top += Math.ceil(bytes / 64) * 64; return at; };
    const mat = (rows: number, cols: number): Mat => ({ rows, cols, w: take(rows * cols), s: take((rows * cols / GROUP) * 4) });
    const patchCols = pad(3 * PATCH * PATCH), joined = c.dim * MERGE * MERGE;
    this.patchProj = mat(c.dim, patchCols);
    for (let l = 0; l < c.layers; l++) {
      const v = (n: string) => readVector(dir, `blk.${l}.${n}`);
      this.blocks.push({ qkv: mat(3 * c.attn, c.dim), o: mat(c.dim, c.attn), up: mat(c.ffn, c.dim), down: mat(c.dim, c.ffn), norm0: v("norm0"), norm1: v("norm1") });
    }
    this.join0 = mat(joined, joined);
    this.join1 = mat(c.out, joined);
    const n = pad(maxPatches), headDim = c.attn / c.heads;
    const widest = Math.max(patchCols, c.dim, c.attn, c.ffn, joined, n);
    const tallest = Math.max(3 * c.attn, c.ffn, joined, c.out, n);
    this.xq = take(CHUNK * widest);
    this.xs = take(CHUNK * (widest / GROUP) * 4);
    this.y = take(CHUNK * tallest * 4);
    const headBytes = Math.max(n * pad(headDim), headDim * n);
    this.head = { w: take(headBytes), s: take((headBytes / GROUP) * 4) };

    const threads = Math.max(1, Math.min(opts.threads ?? Math.min(8, cpus().length || 1), 16));
    const shared = threads > 1 && typeof SharedArrayBuffer !== "undefined";
    this.kernel = createKernel(top, { forceJs: opts.forceJs, shared });
    this.kernelKind = this.kernel.kind;
    this.F = new Float32Array(this.kernel.memory.buffer);
    this.I8 = new Int8Array(this.kernel.memory.buffer);
    this.pool = new MatmulPool(this.kernel.memory, shared && this.kernel.kind !== "javascript", threads, this.kernel.kind);

    const load = (m: Mat, name: string) => {
      const [rows, cols] = matrixFileShape(file(name));
      if (rows !== m.rows || cols !== m.cols) throw new Error(`${name}: ${rows} x ${cols}, expected ${m.rows} x ${m.cols}`);
      readMatrixFileInto(file(name), this.I8.subarray(m.w, m.w + rows * cols), this.F.subarray(m.s / 4, m.s / 4 + (rows * cols) / GROUP));
    };
    load(this.patchProj, "patch");
    this.blocks.forEach((b, l) => { load(b.qkv, `blk.${l}.qkv`); load(b.o, `blk.${l}.o`); load(b.up, `blk.${l}.up`); load(b.down, `blk.${l}.down`); });
    load(this.join0, "join.0");
    load(this.join1, "join.1");
    const vec = (name: string, length: number) => {
      const v = readVector(dir, name);
      if (v.length !== length) throw new Error(`${name}: ${v.length} numbers, expected ${length}`);
      return v;
    };
    this.places = vec("places", c.gridRows * c.gridCols * c.dim);
    this.lastNorm = vec("norm", c.dim);
    this.joinNorm = vec("join.norm", c.out);
  }

  close(): void { this.pool.close(); }
  get memoryBytes(): number { return this.kernel.memory.buffer.byteLength; }

  /** Rows of floats to 8-bit with a scale per 32, into the kernel's memory. `at(r, i)` is where value i of row r sits in `src`. */
  private squeeze(src: Float32Array, rows: number, cols: number, width: number, w: number, s: number, at: (r: number) => number, step = 1): void {
    const { I8, F } = this;
    for (let r = 0; r < rows; r++) {
      const from = at(r);
      for (let g = 0; g < width; g += GROUP) {
        const end = Math.min(GROUP, cols - g);
        let max = 0;
        for (let k = 0; k < end; k++) { const a = Math.abs(src[from + (g + k) * step]); if (a > max) max = a; }
        F[s / 4 + (r * width + g) / GROUP] = max / 127;
        const inv = max > 0 ? 127 / max : 0, o = w + r * width + g;
        for (let k = 0; k < GROUP; k++) I8[o + k] = k < end ? Math.round(src[from + (g + k) * step] * inv) : 0;
      }
    }
  }

  /** x [n][cols] times a matrix: [n][rows]. */
  private times(m: Mat, x: Float32Array, cols: number): Float32Array {
    const n = x.length / cols, out = new Float32Array(n * m.rows);
    for (let t = 0; t < n; t += CHUNK) {
      const k = Math.min(CHUNK, n - t);
      this.squeeze(x, k, cols, m.cols, this.xq, this.xs, (r) => (t + r) * cols);
      this.pool.matmul(m.w, m.s, this.xq, this.xs, this.y, m.rows, m.cols, k);
      out.set(this.F.subarray(this.y / 4, this.y / 4 + k * m.rows), t * m.rows);
    }
    return out;
  }

  /** Every patch looks at every other patch. */
  private look(b: { qkv: Mat; o: Mat }, x: Float32Array, turn: { cos: Float32Array; sin: Float32Array }): Float32Array {
    const c = this.config, n = x.length / c.dim, hd = c.attn / c.heads, half = hd / 2, wide = 3 * c.attn;
    const qkv = this.times(b.qkv, x, c.dim);
    for (let t = 0; t < n; t++) {
      for (let h = 0; h < 2 * c.heads; h++) { // the queries and then the keys are turned by place; the values are not
        const o = t * wide + h * hd;
        for (let i = 0; i < half; i++) {
          const re = qkv[o + 2 * i], im = qkv[o + 2 * i + 1], cs = turn.cos[t * half + i], sn = turn.sin[t * half + i];
          qkv[o + 2 * i] = re * cs - im * sn;
          qkv[o + 2 * i + 1] = re * sn + im * cs;
        }
      }
    }
    const { F } = this, wideHead = pad(hd), wideN = pad(n), scale = 1 / Math.sqrt(hd);
    const mixed = new Float32Array(n * c.attn), share = new Float32Array(n * n);
    for (let h = 0; h < c.heads; h++) {
      const q = h * hd, key = c.attn + h * hd, val = 2 * c.attn + h * hd;
      this.squeeze(qkv, n, hd, wideHead, this.head.w, this.head.s, (r) => r * wide + key);
      for (let t = 0; t < n; t += CHUNK) {
        const k = Math.min(CHUNK, n - t);
        this.squeeze(qkv, k, hd, wideHead, this.xq, this.xs, (r) => (t + r) * wide + q);
        this.pool.matmul(this.head.w, this.head.s, this.xq, this.xs, this.y, n, wideHead, k);
        for (let r = 0; r < k; r++) {
          const from = this.y / 4 + r * n, to = (t + r) * n;
          let max = -Infinity;
          for (let i = 0; i < n; i++) if (F[from + i] > max) max = F[from + i];
          let sum = 0;
          for (let i = 0; i < n; i++) { const e = Math.exp((F[from + i] - max) * scale); share[to + i] = e; sum += e; }
          for (let i = 0; i < n; i++) share[to + i] /= sum;
        }
      }
      // The values stand on their side: one row for each of the head's numbers, one column for each patch.
      this.squeeze(qkv, hd, n, wideN, this.head.w, this.head.s, (r) => val + r, wide);
      for (let t = 0; t < n; t += CHUNK) {
        const k = Math.min(CHUNK, n - t);
        this.squeeze(share, k, n, wideN, this.xq, this.xs, (r) => (t + r) * n);
        this.pool.matmul(this.head.w, this.head.s, this.xq, this.xs, this.y, hd, wideN, k);
        for (let r = 0; r < k; r++) mixed.set(F.subarray(this.y / 4 + r * hd, this.y / 4 + (r + 1) * hd), (t + r) * c.attn + q);
      }
    }
    return this.times(b.o, mixed, c.attn);
  }

  see(p: Patches, onLayer?: (done: number, all: number) => void): Seen {
    const c = this.config, n = p.rows * p.cols;
    if (n > this.maxPatches) throw new Error(`the picture has ${n} patches, more than the ${this.maxPatches} there is room for`);
    if (p.rows % MERGE || p.cols % MERGE) throw new Error("a picture needs an even number of patches each way");
    const x = this.times(this.patchProj, p.values, 3 * PATCH * PATCH);
    const places = p.rows === c.gridRows && p.cols === c.gridCols ? this.places : stretchPlaces(this.places, c.gridRows, c.gridCols, c.dim, p.rows, p.cols);
    for (let i = 0; i < x.length; i++) x[i] += places[i];

    const hd = c.attn / c.heads, half = hd / 2;
    const turn = { cos: new Float32Array(n * half), sin: new Float32Array(n * half) };
    for (let t = 0; t < n; t++) {
      for (let i = 0; i < half; i++) { // across, down, across, down ...
        const place = i % 2 === 0 ? t % p.cols : Math.floor(t / p.cols);
        const a = place / 10000 ** ((4 * (i >> 1)) / hd);
        turn.cos[t * half + i] = Math.cos(a);
        turn.sin[t * half + i] = Math.sin(a);
      }
    }
    this.blocks.forEach((b, l) => {
      const a = this.look(b, rmsNorm(x, c.dim, b.norm0), turn);
      for (let i = 0; i < x.length; i++) x[i] += a[i];
      const up = this.times(b.up, rmsNorm(x, c.dim, b.norm1), c.dim);
      for (let i = 0; i < up.length; i++) up[i] = geluTanh(up[i]);
      const f = this.times(b.down, up, c.ffn);
      for (let i = 0; i < x.length; i++) x[i] += f[i];
      onLayer?.(l + 1, c.layers);
    });
    const last = rmsNorm(x, c.dim, this.lastNorm);

    const rows = p.rows / MERGE, cols = p.cols / MERGE, joined = c.dim * MERGE * MERGE;
    const features = new Float32Array(rows * cols * joined);
    for (let y = 0; y < rows; y++) for (let xx = 0; xx < cols; xx++) for (let dy = 0; dy < MERGE; dy++) for (let dx = 0; dx < MERGE; dx++) {
      const from = ((y * MERGE + dy) * p.cols + xx * MERGE + dx) * c.dim;
      features.set(last.subarray(from, from + c.dim), (y * cols + xx) * joined + (dy * MERGE + dx) * c.dim);
    }
    const mid = this.times(this.join0, features, joined);
    for (let i = 0; i < mid.length; i++) mid[i] = gelu(mid[i]);
    return { rows, cols, features, words: rmsNorm(this.times(this.join1, mid, joined), c.out, this.joinNorm, c.outEps) };
  }
}
