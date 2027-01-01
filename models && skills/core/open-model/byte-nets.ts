/**
 * Kimi without its word table: a byte ear and a byte mouth.
 *
 * Owner, 2026-12-31: the AI talks only in Bun command loops, "no tokenizer", single bytes. Kimi was trained on word
 * pieces, so with Kimi on that rule did not hold. Here two networks of neurons take the place of the word table at
 * both ends of Kimi, and nothing between the person and Kimi's layers is a piece id:
 *
 *   bytes ─▶ ear: a send neuron reads byte by byte and fires when a chunk is complete; the ear's neurons turn the
 *            chunk's bytes into one vector of the size Kimi's first layer reads
 *         ─▶ Kimi's layers and islands (unchanged)
 *         ─▶ mouth: reads Kimi's last state and writes one byte at a time, each byte seeing the bytes before it, until
 *            its stop neuron fires (end of chunk) or its end-of-turn neuron fires
 *         ─▶ bytes, and the mouth's chunk goes back in through the ear
 *
 * The word table is used only while they learn, as the teacher: where Kimi's training cut text, which vector each
 * piece had, and how sure Kimi was of each next piece. The mouth copies the whole spread of Kimi's guesses turned
 * into bytes (sum of the chances of every piece that starts with those bytes), not only its top pick.
 *
 * The five turn markers of the chat format (<|im_user|> and so on) are not text: they are five vectors of the ear
 * and one neuron of the mouth (end of turn), as they were the only non-byte pieces with NEUROCLAW_KIMI_BYTES too.
 *
 * Why the Dec 9 translators failed (docs/KIMI_BYTE_NETS.md): the speller guessed all 32 letters at once without seeing
 * the ones before, and the encoder added up its letters without order. Both are recurrent here.
 *
 * On by default since 2027-01-01, by the owner's choice: replies are garbled, because the nets measure far worse than the
 * word table (docs/KIMI_BYTE_NETS.md). NEUROCLAW_KIMI_BYTE_NETS=off goes back to the word table. They are used only
 * where taught nets are on this computer. Weights are text, one line per matrix: name rows cols base64 floats, in <model>/byte-nets/.
 * Node built-ins and this repository's own modules only.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/** Kimi reads and writes through the byte ear and mouth. On by default; NEUROCLAW_KIMI_BYTE_NETS=off for its word table. */
export const byteNetsOn = (env: NodeJS.ProcessEnv = process.env): boolean => !/^(0|off|false|no)$/i.test((env.NEUROCLAW_KIMI_BYTE_NETS ?? "").trim());

/** Longest chunk the ear reads and the mouth writes, in bytes. */
export const MAX_CHUNK = 32;
/** The mouth's outputs: 256 bytes, then "chunk ends", then "turn ends". */
export const END_CHUNK = 256, END_TURN = 257, MOUTH_OUT = 258;
/** The mouth's first step has no byte before it. */
const START = 256;
/** The chat format's markers, in the ear's order. */
export const MARKERS = ["<|im_system|>", "<|im_user|>", "<|im_assistant|>", "<|im_middle|>", "<|im_end|>"] as const;
export type Marker = (typeof MARKERS)[number];
const SEG_LEFT = 16, SEG_RIGHT = 8;

// ---- numbers -------------------------------------------------------------------------------------

export class Param {
  g: Float32Array;
  m: Float32Array | null = null;
  s: Float32Array | null = null;
  constructor(readonly name: string, readonly rows: number, readonly cols: number, public v: Float32Array) { this.g = new Float32Array(v.length); }
  static random(name: string, rows: number, cols: number, scale: number, r: () => number): Param {
    const v = new Float32Array(rows * cols);
    for (let i = 0; i < v.length; i++) v[i] = (r() * 2 - 1) * scale;
    return new Param(name, rows, cols, v);
  }
  static zeros(name: string, rows: number, cols = 1): Param { return new Param(name, rows, cols, new Float32Array(rows * cols)); }
}

export function rnd(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Adam with gradient clipping by the whole norm. */
export class Adam {
  private t = 0;
  constructor(private readonly ps: Param[], public lr: number, private readonly clip = 1) {}
  step(scale = 1): number {
    this.t++;
    let n2 = 0;
    for (const p of this.ps) for (let i = 0; i < p.g.length; i++) n2 += p.g[i] * p.g[i];
    const norm = Math.sqrt(n2) * scale, k = scale * (norm > this.clip ? this.clip / norm : 1);
    const b1 = 0.9, b2 = 0.999, c1 = 1 - b1 ** this.t, c2 = 1 - b2 ** this.t, lr = this.lr;
    for (const p of this.ps) {
      const m = (p.m ??= new Float32Array(p.v.length)), s = (p.s ??= new Float32Array(p.v.length)), v = p.v, g = p.g;
      for (let i = 0; i < v.length; i++) {
        const gi = g[i] * k;
        if (gi === 0) continue;
        m[i] = b1 * m[i] + (1 - b1) * gi;
        s[i] = b2 * s[i] + (1 - b2) * gi * gi;
        v[i] -= (lr * (m[i] / c1)) / (Math.sqrt(s[i] / c2) + 1e-8);
        g[i] = 0;
      }
    }
    return norm;
  }
}

/** y = W x (+ b), W rows x cols, x read from xOff. */
function mv(W: Param, x: Float32Array, y: Float32Array, b: Param | null = null, yOff = 0, xOff = 0, cols = W.cols): void {
  const v = W.v, wc = W.cols;
  for (let r = 0; r < W.rows; r++) {
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
    const o = r * wc;
    let c = 0;
    for (; c + 3 < cols; c += 4) { s0 += v[o + c] * x[xOff + c]; s1 += v[o + c + 1] * x[xOff + c + 1]; s2 += v[o + c + 2] * x[xOff + c + 2]; s3 += v[o + c + 3] * x[xOff + c + 3]; }
    for (; c < cols; c++) s0 += v[o + c] * x[xOff + c];
    y[yOff + r] = s0 + s1 + s2 + s3 + (b ? b.v[r] : 0);
  }
}
/** Gradients of y = W x + b: W.g += dy x^T, b.g += dy, dx += W^T dy. */
function mvBack(W: Param, x: Float32Array, dy: Float32Array, dx: Float32Array | null, b: Param | null = null, dyOff = 0, xOff = 0, dxOff = 0): void {
  const v = W.v, g = W.g, cols = W.cols;
  for (let r = 0; r < W.rows; r++) {
    const d = dy[dyOff + r];
    if (d === 0) continue;
    if (b) b.g[r] += d;
    const o = r * cols;
    for (let c = 0; c < cols; c++) g[o + c] += d * x[xOff + c];
    if (dx) for (let c = 0; c < cols; c++) dx[dxOff + c] += d * v[o + c];
  }
}
const sig = (x: number): number => 1 / (1 + Math.exp(-x));

/** A gated recurrent unit: h' = (1-z) n + z h. */
class Gru {
  readonly Wx: Param; readonly Uh: Param; readonly bx: Param; readonly bh: Param;
  constructor(readonly name: string, readonly I: number, readonly H: number, r: () => number | null, ps?: Map<string, Param>) {
    const get = (n: string, rows: number, cols: number, scale: number) => ps?.get(`${name}.${n}`) ?? (scale ? Param.random(`${name}.${n}`, rows, cols, scale, r as () => number) : Param.zeros(`${name}.${n}`, rows, cols));
    this.Wx = get("Wx", 3 * H, I, 1 / Math.sqrt(I));
    this.Uh = get("Uh", 3 * H, H, 1 / Math.sqrt(H));
    this.bx = get("bx", 3 * H, 1, 0);
    this.bh = get("bh", 3 * H, 1, 0);
  }
  get params(): Param[] { return [this.Wx, this.Uh, this.bx, this.bh]; }
  /** One step. Keeps what the way back needs in `c`. */
  step(x: Float32Array, h: Float32Array, c: GruCache | null): Float32Array {
    const H = this.H, gx = new Float32Array(3 * H), gh = new Float32Array(3 * H), out = new Float32Array(H);
    mv(this.Wx, x, gx, this.bx);
    mv(this.Uh, h, gh, this.bh);
    const z = new Float32Array(H), r = new Float32Array(H), n = new Float32Array(H);
    for (let i = 0; i < H; i++) {
      z[i] = sig(gx[i] + gh[i]);
      r[i] = sig(gx[H + i] + gh[H + i]);
      n[i] = Math.tanh(gx[2 * H + i] + r[i] * gh[2 * H + i]);
      out[i] = (1 - z[i]) * n[i] + z[i] * h[i];
    }
    if (c) { c.x = x; c.h = h; c.z = z; c.r = r; c.n = n; c.ghn = gh.subarray(2 * H); }
    return out;
  }
  /** The way back for one step: adds to the gradients, returns d(previous h); dx gets d(input) when asked. */
  back(c: GruCache, dh: Float32Array, dx: Float32Array | null): Float32Array {
    const H = this.H, dgx = new Float32Array(3 * H), dgh = new Float32Array(3 * H), dprev = new Float32Array(H);
    for (let i = 0; i < H; i++) {
      const z = c.z[i], r = c.r[i], n = c.n[i], d = dh[i];
      const dn = d * (1 - z), dz = d * (c.h[i] - n);
      dprev[i] = d * z;
      const dan = dn * (1 - n * n), dr = dan * c.ghn[i];
      const daz = dz * z * (1 - z), dar = dr * r * (1 - r);
      dgx[i] = daz; dgx[H + i] = dar; dgx[2 * H + i] = dan;
      dgh[i] = daz; dgh[H + i] = dar; dgh[2 * H + i] = dan * r;
    }
    mvBack(this.Wx, c.x, dgx, dx, this.bx);
    mvBack(this.Uh, c.h, dgh, dprev, this.bh);
    return dprev;
  }
}
interface GruCache { x: Float32Array; h: Float32Array; z: Float32Array; r: Float32Array; n: Float32Array; ghn: Float32Array }
const gruCache = (): GruCache => ({ x: new Float32Array(0), h: new Float32Array(0), z: new Float32Array(0), r: new Float32Array(0), n: new Float32Array(0), ghn: new Float32Array(0) });

// ---- the send neuron (where a chunk ends) ---------------------------------------------------------

/** One yes/no after each byte: does a chunk end here? It sees 16 bytes back and 8 ahead. */
export class SendNeuron {
  constructor(readonly emb: Param, readonly W1: Param, readonly b1: Param, readonly W2: Param, readonly b2: Param) {}
  static create(hidden = 384, embDim = 24, seed = 11, ps?: Map<string, Param>): SendNeuron {
    const r = rnd(seed), inDim = (SEG_LEFT + SEG_RIGHT) * embDim;
    const get = (n: string, rows: number, cols: number, scale: number) => ps?.get(n) ?? (scale ? Param.random(n, rows, cols, scale, r) : Param.zeros(n, rows, cols));
    return new SendNeuron(get("send.emb", 257, embDim, 0.5), get("send.W1", hidden, inDim, 1 / Math.sqrt(inDim)), get("send.b1", hidden, 1, 0), get("send.W2", 1, hidden, 1 / Math.sqrt(hidden)), get("send.b2", 1, 1, 0));
  }
  get params(): Param[] { return [this.emb, this.W1, this.b1, this.W2, this.b2]; }
  private window(bytes: Uint8Array, i: number): { x: Float32Array; ids: number[] } {
    const e = this.emb.cols, x = new Float32Array((SEG_LEFT + SEG_RIGHT) * e), ids: number[] = [];
    for (let k = 0; k < SEG_LEFT + SEG_RIGHT; k++) {
      const at = i - SEG_LEFT + 1 + k, id = at >= 0 && at < bytes.length ? bytes[at] : 256;
      ids.push(id);
      x.set(this.emb.v.subarray(id * e, id * e + e), k * e);
    }
    return { x, ids };
  }
  /** Chance that a chunk ends after byte i. */
  fire(bytes: Uint8Array, i: number): number {
    const { x } = this.window(bytes, i), h = new Float32Array(this.W1.rows), y = new Float32Array(1);
    mv(this.W1, x, h, this.b1);
    for (let k = 0; k < h.length; k++) h[k] = Math.tanh(h[k]);
    mv(this.W2, h, y, this.b2);
    return sig(y[0]);
  }
  /** Learn one byte; returns its loss. */
  learn(bytes: Uint8Array, i: number, ends: boolean): number {
    const { x, ids } = this.window(bytes, i), h = new Float32Array(this.W1.rows), y = new Float32Array(1);
    mv(this.W1, x, h, this.b1);
    for (let k = 0; k < h.length; k++) h[k] = Math.tanh(h[k]);
    mv(this.W2, h, y, this.b2);
    const p = sig(y[0]), dy = new Float32Array([p - (ends ? 1 : 0)]), dh = new Float32Array(h.length), dx = new Float32Array(x.length);
    mvBack(this.W2, h, dy, dh, this.b2);
    for (let k = 0; k < h.length; k++) dh[k] *= 1 - h[k] * h[k];
    mvBack(this.W1, x, dh, dx, this.b1);
    const e = this.emb.cols;
    ids.forEach((id, k) => { for (let j = 0; j < e; j++) this.emb.g[id * e + j] += dx[k * e + j]; });
    return -Math.log(Math.max(1e-9, ends ? p : 1 - p));
  }
  /** Where the chunks of `bytes` end (indices one past each chunk's last byte), never longer than MAX_CHUNK. */
  cut(bytes: Uint8Array): number[] {
    const ends: number[] = [];
    let from = 0;
    for (let i = 0; i < bytes.length; i++) {
      if (i === bytes.length - 1 || i + 1 - from >= MAX_CHUNK || this.fire(bytes, i) > 0.5) { ends.push(i + 1); from = i + 1; }
    }
    return ends;
  }
}

// ---- the ear: a chunk's bytes -> one vector for Kimi ---------------------------------------------

export class Ear {
  readonly gru: Gru;
  constructor(readonly dim: number, readonly emb: Param, gru: Gru, readonly A: Param, readonly bA: Param, readonly B: Param, readonly bB: Param, readonly marks: Param) { this.gru = gru; }
  static create(dim: number, hidden = 512, wide = 1536, embDim = 48, seed = 12, ps?: Map<string, Param>): Ear {
    const r = rnd(seed);
    const get = (n: string, rows: number, cols: number, scale: number) => ps?.get(n) ?? (scale ? Param.random(n, rows, cols, scale, r) : Param.zeros(n, rows, cols));
    const H = ps?.get("ear.gru.Uh")?.cols ?? hidden, Wd = ps?.get("ear.A")?.rows ?? wide, E = ps?.get("ear.emb")?.cols ?? embDim;
    return new Ear(dim, get("ear.emb", 256, E, 0.5), new Gru("ear.gru", E, H, r, ps), get("ear.A", Wd, H, 1 / Math.sqrt(H)), get("ear.bA", Wd, 1, 0),
      get("ear.B", dim, Wd, 1 / Math.sqrt(Wd)), get("ear.bB", dim, 1, 0), get("ear.marks", MARKERS.length, dim, 0.01));
  }
  get params(): Param[] { return [this.emb, ...this.gru.params, this.A, this.bA, this.B, this.bB, this.marks]; }
  /** The vector Kimi gets for a marker. */
  marker(m: Marker): Float32Array { const i = MARKERS.indexOf(m), d = this.dim; return this.marks.v.slice(i * d, i * d + d); }
  private run(chunk: Uint8Array, caches: GruCache[] | null): { s: Float32Array; u: Float32Array; y: Float32Array } {
    const E = this.emb.cols;
    let s: Float32Array = new Float32Array(this.gru.H);
    for (let i = 0; i < chunk.length; i++) {
      const c = caches ? (caches[i] = gruCache()) : null;
      s = this.gru.step(this.emb.v.slice(chunk[i] * E, chunk[i] * E + E), s, c);
    }
    const u = new Float32Array(this.A.rows), y = new Float32Array(this.dim);
    mv(this.A, s, u, this.bA);
    for (let k = 0; k < u.length; k++) u[k] = Math.tanh(u[k]);
    mv(this.B, u, y, this.bB);
    return { s, u, y };
  }
  /** One chunk of bytes as the vector Kimi's first layer reads. */
  hear(chunk: Uint8Array): Float32Array { return this.run(chunk.subarray(0, MAX_CHUNK), null).y; }
  /** Learn one chunk against the vector Kimi's word table has for it; returns the loss (squared error / scale). */
  learn(chunk: Uint8Array, target: Float32Array, weight: number, scale: number): number {
    const caches: GruCache[] = [], { s, u, y } = this.run(chunk, caches), dy = new Float32Array(this.dim);
    let loss = 0;
    const k = (2 * weight) / (scale * this.dim);
    for (let i = 0; i < this.dim; i++) { const d = y[i] - target[i]; loss += d * d; dy[i] = k * d; }
    const du = new Float32Array(u.length), ds = new Float32Array(s.length);
    mvBack(this.B, u, dy, du, this.bB);
    for (let i = 0; i < u.length; i++) du[i] *= 1 - u[i] * u[i];
    mvBack(this.A, s, du, ds, this.bA);
    let dh: Float32Array = ds;
    const E = this.emb.cols;
    for (let i = chunk.length - 1; i >= 0; i--) {
      const dx = new Float32Array(E);
      dh = this.gru.back(caches[i], dh, dx);
      for (let j = 0; j < E; j++) this.emb.g[chunk[i] * E + j] += dx[j];
    }
    return loss / (scale * this.dim);
  }
  /**
   * Learn one chunk from a gradient that comes from elsewhere (the way back through Kimi, kimi-backprop.ts): dy is
   * d(loss)/d(the vector this chunk gave Kimi).
   */
  learnFrom(chunk: Uint8Array, dy: Float32Array): void {
    const caches: GruCache[] = [], { s, u } = this.run(chunk, caches);
    const du = new Float32Array(u.length), ds = new Float32Array(s.length);
    mvBack(this.B, u, dy, du, this.bB);
    for (let i = 0; i < u.length; i++) du[i] *= 1 - u[i] * u[i];
    mvBack(this.A, s, du, ds, this.bA);
    let dh: Float32Array = ds;
    const E = this.emb.cols;
    for (let i = chunk.length - 1; i >= 0; i--) {
      const dx = new Float32Array(E);
      dh = this.gru.back(caches[i], dh, dx);
      for (let j = 0; j < E; j++) this.emb.g[chunk[i] * E + j] += dx[j];
    }
  }
  /** Learn a marker's vector (copied straight, it is one row each). */
  setMarker(m: Marker, row: Float32Array): void { this.marks.v.set(row, MARKERS.indexOf(m) * this.dim); }
}

// ---- the mouth: Kimi's last state -> bytes ---------------------------------------------------------

/** One state with what the mouth should write after it: for each step the byte before and the spread to copy. */
export interface MouthExample {
  state: Float32Array;
  prev: number[];
  /** Per step: [output, chance] pairs that add up to 1. */
  want: Array<Array<[number, number]>>;
}

export class Mouth {
  readonly gru: Gru;
  constructor(readonly dim: number, readonly P: Param, readonly bP: Param, readonly emb: Param, gru: Gru, readonly O: Param, readonly bO: Param) { this.gru = gru; }
  static create(dim: number, proj = 640, hidden = 640, embDim = 48, seed = 13, ps?: Map<string, Param>): Mouth {
    const r = rnd(seed);
    const get = (n: string, rows: number, cols: number, scale: number) => ps?.get(n) ?? (scale ? Param.random(n, rows, cols, scale, r) : Param.zeros(n, rows, cols));
    const Pd = ps?.get("mouth.P")?.rows ?? proj, H = ps?.get("mouth.gru.Uh")?.cols ?? hidden, E = ps?.get("mouth.emb")?.cols ?? embDim;
    return new Mouth(dim, get("mouth.P", Pd, dim, 1 / Math.sqrt(dim)), get("mouth.bP", Pd, 1, 0), get("mouth.emb", 257, E, 0.5), new Gru("mouth.gru", E + Pd, H, r, ps),
      get("mouth.O", MOUTH_OUT, H + Pd, 1 / Math.sqrt(H + Pd)), get("mouth.bO", MOUTH_OUT, 1, 0));
  }
  get params(): Param[] { return [this.P, this.bP, this.emb, ...this.gru.params, this.O, this.bO]; }
  private plan(state: Float32Array): Float32Array {
    const p = new Float32Array(this.P.rows);
    mv(this.P, state, p, this.bP);
    for (let i = 0; i < p.length; i++) p[i] = Math.tanh(p[i]);
    return p;
  }
  private input(prev: number, p: Float32Array): Float32Array {
    const E = this.emb.cols, x = new Float32Array(E + p.length);
    x.set(this.emb.v.subarray(prev * E, prev * E + E));
    x.set(p, E);
    return x;
  }
  private scores(s: Float32Array, p: Float32Array): { o: Float32Array; sp: Float32Array } {
    const sp = new Float32Array(s.length + p.length), o = new Float32Array(MOUTH_OUT);
    sp.set(s); sp.set(p, s.length);
    mv(this.O, sp, o, this.bO);
    return { o, sp };
  }
  /** A writer for one state (Kimi's final state, after its last norm). */
  writer(state: Float32Array): MouthWriter { return new MouthWriter(this, this.plan(state)); }
  /** @internal */ _step(prev: number, s: Float32Array, p: Float32Array): { s: Float32Array; o: Float32Array } {
    const ns = this.gru.step(this.input(prev, p), s, null);
    return { s: ns, o: this.scores(ns, p).o };
  }
  /** Learn one example (soft cross-entropy against Kimi's own spread); returns its loss in nats and the steps. */
  learn(ex: MouthExample, weight = 1): { nats: number; steps: number } {
    const p = this.plan(ex.state), T = ex.prev.length, caches: GruCache[] = [], sps: Float32Array[] = [], dos: Float32Array[] = [];
    let s: Float32Array = new Float32Array(this.gru.H), nats = 0;
    for (let t = 0; t < T; t++) {
      caches[t] = gruCache();
      s = this.gru.step(this.input(ex.prev[t], p), s, caches[t]);
      const { o, sp } = this.scores(s, p);
      let max = -Infinity;
      for (const v of o) if (v > max) max = v;
      let sum = 0;
      for (let k = 0; k < o.length; k++) { o[k] = Math.exp(o[k] - max); sum += o[k]; }
      for (let k = 0; k < o.length; k++) o[k] /= sum;
      for (const [k, q] of ex.want[t]) nats -= q * Math.log(Math.max(1e-12, o[k]));
      for (let k = 0; k < o.length; k++) o[k] *= weight;
      for (const [k, q] of ex.want[t]) o[k] -= q * weight;
      sps[t] = sp; dos[t] = o;
    }
    const dp = new Float32Array(p.length);
    let dh: Float32Array = new Float32Array(this.gru.H);
    const E = this.emb.cols, H = this.gru.H;
    for (let t = T - 1; t >= 0; t--) {
      const dsp = new Float32Array(H + p.length);
      mvBack(this.O, sps[t], dos[t], dsp, this.bO);
      for (let i = 0; i < H; i++) dh[i] += dsp[i];
      for (let i = 0; i < p.length; i++) dp[i] += dsp[H + i];
      const dx = new Float32Array(E + p.length);
      dh = this.gru.back(caches[t], dh, dx);
      const prev = ex.prev[t];
      for (let j = 0; j < E; j++) this.emb.g[prev * E + j] += dx[j];
      for (let i = 0; i < p.length; i++) dp[i] += dx[E + i];
    }
    for (let i = 0; i < p.length; i++) dp[i] *= 1 - p[i] * p[i];
    mvBack(this.P, ex.state, dp, null, this.bP);
    return { nats, steps: T };
  }
}

/** Writes one chunk byte by byte. */
export class MouthWriter {
  private s: Float32Array;
  private prev = START;
  constructor(private readonly mouth: Mouth, private readonly p: Float32Array) { this.s = new Float32Array(mouth.gru.H); }
  /** Chances of the next output (256 bytes, end of chunk, end of turn), after `prev`. */
  next(): Float32Array {
    const { s, o } = this.mouth._step(this.prev, this.s, this.p);
    this.s = s;
    let max = -Infinity;
    for (const v of o) if (v > max) max = v;
    let sum = 0;
    for (let k = 0; k < o.length; k++) { o[k] = Math.exp(o[k] - max); sum += o[k]; }
    for (let k = 0; k < o.length; k++) o[k] /= sum;
    return o;
  }
  /** Say which byte was written, before asking for the next. */
  wrote(b: number): void { this.prev = b; }
}

// ---- the teacher: Kimi's spread over pieces, turned into bytes --------------------------------------

/** Kimi's word table, used only while teaching. */
export interface PieceTeacher {
  readonly size: number;
  bytesOf(id: number): Uint8Array;
  isMarker(id: number): boolean;
  idOf(marker: string): number;
}

/** Every piece in byte order, so the pieces that start with some bytes are one run of the list. */
export class ByteOrder {
  readonly order: Int32Array;
  readonly bytes: Uint8Array[];
  readonly endTurn: number;
  constructor(t: PieceTeacher) {
    const ids: number[] = [];
    this.bytes = [];
    for (let id = 0; id < t.size; id++) { if (t.isMarker(id)) continue; const b = t.bytesOf(id); if (!b.length) continue; this.bytes[id] = b; ids.push(id); }
    ids.sort((a, b) => Buffer.compare(this.bytes[a], this.bytes[b]));
    this.order = Int32Array.from(ids);
    this.endTurn = t.idOf("<|im_end|>");
  }
  /**
   * What the mouth should write after a state with piece chances `probs` (already softmaxed): the steps of the path
   * `path` (bytes, then end of chunk), or of Kimi's own most likely path when `path` is null. At most `keep` outputs a step.
   */
  steps(probs: Float32Array, path: Uint8Array | null, keep = 24): { prev: number[]; want: Array<Array<[number, number]>>; wrote: Uint8Array; endTurn: boolean } {
    const order = this.order, bytes = this.bytes;
    let lo = 0, hi = order.length, depth = 0, prevByte = START;
    const prev: number[] = [], want: Array<Array<[number, number]>> = [], wrote: number[] = [];
    let endTurn = false;
    for (;;) {
      const mass = new Float64Array(MOUTH_OUT);
      let total = 0;
      if (depth === 0 && this.endTurn >= 0) { mass[END_TURN] = probs[this.endTurn]; total += mass[END_TURN]; }
      for (let k = lo; k < hi; k++) {
        const id = order[k], b = bytes[id], q = probs[id];
        const o = b.length === depth ? END_CHUNK : b[depth];
        mass[o] += q; total += q;
      }
      if (total <= 0) break;
      const ranked: Array<[number, number]> = [];
      for (let o = 0; o < MOUTH_OUT; o++) if (mass[o] > 0) ranked.push([o, mass[o] / total]);
      ranked.sort((a, b) => b[1] - a[1]);
      const kept = ranked.slice(0, keep), kt = kept.reduce((s, [, q]) => s + q, 0);
      prev.push(prevByte);
      want.push(kept.map(([o, q]) => [o, q / kt]));
      const go = path ? (depth < path.length ? path[depth] : END_CHUNK) : kept[0][0];
      if (go === END_TURN) { endTurn = true; break; }
      if (go === END_CHUNK || depth >= MAX_CHUNK - 1) break;
      // narrow to the pieces that go on with byte `go`
      let a = lo, z = hi;
      while (a < z) { const m = (a + z) >> 1, b = bytes[order[m]]; if (b.length <= depth || b[depth] < go) a = m + 1; else z = m; }
      let c = a, e = hi;
      while (c < e) { const m = (c + e) >> 1, b = bytes[order[m]]; if (b[depth] <= go) c = m + 1; else e = m; }
      lo = a; hi = c;
      wrote.push(go);
      prevByte = go;
      depth++;
      if (lo >= hi) break;
    }
    return { prev, want, wrote: Uint8Array.from(wrote), endTurn };
  }
}

export function softmax(logits: Float32Array): Float32Array {
  let max = -Infinity;
  for (const v of logits) if (v > max) max = v;
  const p = new Float32Array(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i++) { p[i] = Math.exp(logits[i] - max); sum += p[i]; }
  for (let i = 0; i < p.length; i++) p[i] /= sum;
  return p;
}

// ---- saving -------------------------------------------------------------------------------------

export function byteNetsDir(modelDir: string): string { return path.join(modelDir, "byte-nets"); }

export function saveParams(file: string, ps: Param[]): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, ps.map((p) => `${p.name} ${p.rows} ${p.cols} ${Buffer.from(p.v.buffer, p.v.byteOffset, p.v.byteLength).toString("base64")}`).join("\n") + "\n");
}
export function loadParams(file: string): Map<string, Param> {
  const out = new Map<string, Param>();
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const [name, rows, cols, b64] = line.split(" ");
    if (!b64) continue;
    const buf = Buffer.from(b64, "base64"), v = new Float32Array(buf.byteLength / 4);
    new Uint8Array(v.buffer).set(buf);
    if (v.length !== Number(rows) * Number(cols)) throw new Error(`${file}: ${name} has ${v.length} numbers, not ${rows}x${cols}`);
    out.set(name, new Param(name, Number(rows), Number(cols), v));
  }
  return out;
}

export interface ByteNets { send: SendNeuron; ear: Ear; mouth: Mouth }

export function hasByteNets(modelDir: string): boolean {
  const d = byteNetsDir(modelDir);
  return ["send.txt", "ear.txt", "mouth.txt"].every((f) => existsSync(path.join(d, f)));
}
export function loadByteNets(modelDir: string, dim: number): ByteNets {
  const d = byteNetsDir(modelDir);
  return {
    send: SendNeuron.create(undefined, undefined, undefined, loadParams(path.join(d, "send.txt"))),
    ear: Ear.create(dim, undefined, undefined, undefined, undefined, loadParams(path.join(d, "ear.txt"))),
    mouth: Mouth.create(dim, undefined, undefined, undefined, undefined, loadParams(path.join(d, "mouth.txt"))),
  };
}
export function saveByteNets(modelDir: string, n: Partial<ByteNets>, note = ""): string {
  const d = byteNetsDir(modelDir);
  if (n.send) saveParams(path.join(d, "send.txt"), n.send.params);
  if (n.ear) saveParams(path.join(d, "ear.txt"), n.ear.params);
  if (n.mouth) saveParams(path.join(d, "mouth.txt"), n.mouth.params);
  if (note) writeFileSync(path.join(d, "TRAINED.txt"), note);
  return d;
}

// ---- Kimi through the byte nets -------------------------------------------------------------------

/** The parts of Kimi the byte nets use (kimi-model.ts). */
export interface ByteKimiModel {
  readonly config: { dim: number };
  finalNormed(h: Float32Array): Float32Array;
  stepVectors(vectors: Float32Array[], start: number): Float32Array[];
  resetCache(): void;
}

/** A chat turn as the ear hears it: markers as their vectors, text as chunks the send neuron cut. */
export type Heard = Array<{ marker: Marker } | { bytes: Uint8Array }>;

/** The chat format of Moonlight and Kimi Linear, without a word table. */
export function chatHeard(turns: Array<{ role: string; content: string }>, opener = true): Heard {
  const out: Heard = [];
  const text = (t: string) => { if (t) out.push({ bytes: Buffer.from(t, "utf8") }); };
  const all = turns.length && turns[0].role === "system" ? turns : [{ role: "system", content: "You are a helpful assistant" }, ...turns];
  for (const t of all) {
    out.push({ marker: t.role === "system" ? "<|im_system|>" : t.role === "assistant" ? "<|im_assistant|>" : "<|im_user|>" });
    text(t.role);
    out.push({ marker: "<|im_middle|>" });
    text(t.content);
    out.push({ marker: "<|im_end|>" });
  }
  if (opener) { out.push({ marker: "<|im_assistant|>" }); text("assistant"); out.push({ marker: "<|im_middle|>" }); }
  return out;
}

/** Kimi reading and writing only bytes. */
export class ByteKimi {
  private at = 0;
  private last: Float32Array | null = null;
  constructor(readonly kimi: ByteKimiModel, readonly nets: ByteNets) {}

  /** The vectors for what is heard: each text cut by the send neuron, each chunk through the ear. */
  vectors(heard: Heard): Float32Array[] {
    const out: Float32Array[] = [];
    for (const h of heard) {
      if ("marker" in h) { out.push(this.nets.ear.marker(h.marker)); continue; }
      let from = 0;
      for (const end of this.nets.send.cut(h.bytes)) { out.push(this.nets.ear.hear(h.bytes.subarray(from, end))); from = end; }
    }
    return out;
  }
  /** Start a new conversation and read it. */
  read(heard: Heard): void {
    this.kimi.resetCache();
    this.at = 0;
    this.feed(this.vectors(heard));
  }
  private feed(vs: Float32Array[]): void {
    if (!vs.length) return;
    const states = this.kimi.stepVectors(vs, this.at);
    this.at += vs.length;
    this.last = states[states.length - 1];
  }
  /**
   * Write the reply byte by byte (greedy at temperature 0, else sampled), each chunk fed back through the ear, until
   * the end-of-turn neuron fires or `maxBytes`. onBytes gets each chunk as it is written.
   */
  write(o: { maxBytes?: number; temperature?: number; rng?: () => number; onBytes?: (b: Uint8Array) => void; stop?: () => boolean } = {}): Uint8Array {
    const max = o.maxBytes ?? 600, out: number[] = [], rng = o.rng ?? Math.random, temp = o.temperature ?? 0;
    while (out.length < max && this.last && !o.stop?.()) {
      const w = this.nets.mouth.writer(this.kimi.finalNormed(this.last));
      const chunk: number[] = [];
      let endTurn = false;
      for (;;) {
        const p = w.next();
        if (chunk.length === 0) p[END_CHUNK] = 0; // an empty chunk says nothing
        const pick = temp > 0 ? sampleFrom(p, temp, rng) : argmax(p);
        if (pick === END_TURN) { endTurn = true; break; }
        if (pick === END_CHUNK) break;
        chunk.push(pick);
        w.wrote(pick);
        if (chunk.length >= MAX_CHUNK || out.length + chunk.length >= max) break;
      }
      if (chunk.length) {
        const b = Uint8Array.from(chunk);
        out.push(...chunk);
        o.onBytes?.(b);
        this.feed([this.nets.ear.hear(b)]);
      }
      if (endTurn || !chunk.length) break;
    }
    return Uint8Array.from(out);
  }
  /** One reply to a conversation, as text. */
  reply(turns: Array<{ role: string; content: string }>, o: Parameters<ByteKimi["write"]>[0] = {}): string {
    this.read(chatHeard(turns));
    return Buffer.from(this.write(o)).toString("utf8");
  }
}

function argmax(p: Float32Array): number { let b = 0; for (let i = 1; i < p.length; i++) if (p[i] > p[b]) b = i; return b; }
function sampleFrom(p: Float32Array, temp: number, rng: () => number): number {
  const w = Array.from(p, (q) => q ** (1 / temp)), sum = w.reduce((a, b) => a + b, 0);
  let r = rng() * sum;
  for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return i; }
  return argmax(p);
}
