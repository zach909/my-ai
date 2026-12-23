/**
 * Kimi on the zip loop: bytes in, bytes out, no piece table.
 *
 * Kimi was trained on word pieces. Here two small plain networks stand
 * between the zip loop's bytes and Kimi's islands, so nothing outside them
 * ever sees a piece id (Zach, Dec 8: "no tokenizer, train translator ... like
 * Kimi has the zip loop all along"; he chose a small network only, no memory
 * of the pieces):
 *
 *   bytes -> Segmenter (where does the next chunk start?)
 *         -> Encoder   (chunk bytes -> the vector Kimi's first layer expects)
 *         -> Kimi's layers and islands, net skills
 *         -> Speller   (Kimi's last state -> the bytes of the next chunk)
 *         -> bytes
 *
 * Kimi's piece table is used only while these learn, as the teacher: it says
 * where pieces split, which input row each piece has, and which piece Kimi
 * meant. After that the table is not needed to run.
 *
 * What is lost is measured, not assumed: `compareWithPieces` gives nats per
 * byte through the translators beside nats per byte through Kimi's own
 * pieces, on the same text.
 *
 * Weights are text (one line per matrix: name, rows, cols, base64 floats),
 * in <model folder>/zip-translator/. With the flag NEUROCLAW_NEURON_CODE=on
 * (off by default) they are written instead as Bun code you can open: one
 * line per neuron, its bias and the weights it listens with, as plain numbers
 * (Zach: "no bits but Bun coding neurons"). Both forms load; numbers are
 * written with 9 digits, which gives back every float32 exactly.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { zipLoopOn } from "../runtime.js";
import { think, bytesForView } from "../thinking-stream.js";

/** Longest chunk the encoder reads and the speller writes, in bytes. */
export const MAX_CHUNK = 32;
const END = 256; // the speller's "chunk ends here"
const LEFT = 8, RIGHT = 2; // segmenter window around a byte

/** The parts of Kimi the translators use (kimi-model.ts). */
export interface KimiLike {
  readonly config: { dim: number };
  readonly pieceCount: number;
  inputRow(id: number): Float32Array;
  outputRow(id: number): Float32Array;
  finalNormed(h: Float32Array): Float32Array;
  stepVectors(vectors: Float32Array[], start: number): Float32Array[];
  resetCache(): void;
}

/** The piece table, as a teacher only. */
export interface PieceTeacher {
  /** Piece ids of plain text and markers (chat format). */
  ids(text: string): number[];
  /** Bytes of piece `id` (a marker's bytes are its text). */
  bytesOf(id: number): Uint8Array;
}

// ---- small dense networks ------------------------------------------------------

class Param {
  readonly g: Float32Array;
  constructor(readonly name: string, readonly rows: number, readonly cols: number, readonly v: Float32Array) { this.g = new Float32Array(v.length); }
  static random(name: string, rows: number, cols: number, scale: number, rnd: () => number): Param {
    const v = new Float32Array(rows * cols);
    for (let i = 0; i < v.length; i++) v[i] = (rnd() * 2 - 1) * scale;
    return new Param(name, rows, cols, v);
  }
}

class Adam {
  private readonly m: Float32Array[];
  private readonly s: Float32Array[];
  private t = 0;
  constructor(private readonly ps: Param[], public lr: number) {
    this.m = ps.map((p) => new Float32Array(p.v.length));
    this.s = ps.map((p) => new Float32Array(p.v.length));
  }
  step(scale = 1): void {
    this.t++;
    const b1 = 0.9, b2 = 0.999, c1 = 1 - b1 ** this.t, c2 = 1 - b2 ** this.t;
    this.ps.forEach((p, k) => {
      const m = this.m[k], s = this.s[k], v = p.v, g = p.g;
      for (let i = 0; i < v.length; i++) {
        const gi = g[i] * scale;
        if (gi === 0) continue; // rows not used this step keep still (embedding tables)
        m[i] = b1 * m[i] + (1 - b1) * gi;
        s[i] = b2 * s[i] + (1 - b2) * gi * gi;
        v[i] -= (this.lr * (m[i] / c1)) / (Math.sqrt(s[i] / c2) + 1e-8);
        g[i] = 0;
      }
    });
  }
}

/** y = W x + b (W rows x cols). */
function affine(W: Param, b: Param, x: Float32Array, y: Float32Array): void {
  const { rows, cols, v } = W;
  for (let r = 0; r < rows; r++) {
    let s = b.v[r];
    const o = r * cols;
    for (let c = 0; c < cols; c++) s += v[o + c] * x[c];
    y[r] = s;
  }
}
/** Gradients of y = W x + b given dy; adds dx when asked. */
function affineBack(W: Param, b: Param, x: Float32Array, dy: Float32Array, dx: Float32Array | null): void {
  const { rows, cols, v, g } = W;
  for (let r = 0; r < rows; r++) {
    const d = dy[r];
    if (d === 0) continue;
    b.g[r] += d;
    const o = r * cols;
    for (let c = 0; c < cols; c++) g[o + c] += d * x[c];
    if (dx) for (let c = 0; c < cols; c++) dx[c] += d * v[o + c];
  }
}

function rnd(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Scale a vector to root-mean-square 1 (the speller reads directions, not sizes). */
function unitRms(x: Float32Array): Float32Array {
  let ss = 0;
  for (const a of x) ss += a * a;
  const k = 1 / Math.sqrt(ss / x.length + 1e-12);
  return x.map((a) => a * k);
}

// ---- the three networks ----------------------------------------------------------

/** Where chunks start: one yes/no per byte from the bytes around it. */
export class Segmenter {
  readonly params: Param[];
  constructor(readonly emb: Param, readonly W1: Param, readonly b1: Param, readonly W2: Param, readonly b2: Param) { this.params = [emb, W1, b1, W2, b2]; }
  static create(hidden = 128, embDim = 16, seed = 1): Segmenter {
    const r = rnd(seed), inDim = (LEFT + RIGHT) * embDim;
    return new Segmenter(Param.random("seg.emb", 257, embDim, 0.5, r), Param.random("seg.W1", hidden, inDim, 1 / Math.sqrt(inDim), r),
      new Param("seg.b1", hidden, 1, new Float32Array(hidden)), Param.random("seg.W2", 1, hidden, 1 / Math.sqrt(hidden), r), new Param("seg.b2", 1, 1, new Float32Array(1)));
  }
  private input(bytes: Uint8Array, i: number): { x: Float32Array; slots: number[] } {
    const e = this.emb.cols, x = new Float32Array((LEFT + RIGHT) * e), slots: number[] = [];
    for (let k = 0; k < LEFT + RIGHT; k++) {
      const j = i - LEFT + k;
      const sym = j < 0 || j >= bytes.length ? 256 : bytes[j]; // 256 = outside the text
      slots.push(sym);
      x.set(this.emb.v.subarray(sym * e, sym * e + e), k * e);
    }
    return { x, slots };
  }
  /** Chance that a chunk starts at byte i. */
  startChance(bytes: Uint8Array, i: number): number {
    const { x } = this.input(bytes, i);
    const h = new Float32Array(this.W1.rows);
    affine(this.W1, this.b1, x, h);
    for (let k = 0; k < h.length; k++) h[k] = Math.tanh(h[k]);
    const z = new Float32Array(1);
    affine(this.W2, this.b2, h, z);
    return 1 / (1 + Math.exp(-z[0]));
  }
  /** Learn one byte; returns its loss. */
  learn(bytes: Uint8Array, i: number, starts: boolean): number {
    const { x, slots } = this.input(bytes, i);
    const h = new Float32Array(this.W1.rows);
    affine(this.W1, this.b1, x, h);
    for (let k = 0; k < h.length; k++) h[k] = Math.tanh(h[k]);
    const z = new Float32Array(1);
    affine(this.W2, this.b2, h, z);
    const p = 1 / (1 + Math.exp(-z[0])), y = starts ? 1 : 0;
    const dh = new Float32Array(h.length), dx = new Float32Array(x.length);
    affineBack(this.W2, this.b2, h, Float32Array.of(p - y), dh);
    for (let k = 0; k < h.length; k++) dh[k] *= 1 - h[k] * h[k];
    affineBack(this.W1, this.b1, x, dh, dx);
    const e = this.emb.cols;
    slots.forEach((sym, k) => { for (let c = 0; c < e; c++) this.emb.g[sym * e + c] += dx[k * e + c]; });
    return -(y * Math.log(p + 1e-9) + (1 - y) * Math.log(1 - p + 1e-9));
  }
  /** Cut bytes into chunks. */
  split(bytes: Uint8Array): Uint8Array[] {
    const out: Uint8Array[] = [];
    let from = 0;
    for (let i = 1; i <= bytes.length; i++) {
      if (i === bytes.length || i - from >= MAX_CHUNK || this.startChance(bytes, i) > 0.5) { out.push(bytes.subarray(from, i)); from = i; }
    }
    return out;
  }
}

/** Chunk bytes -> the vector Kimi's first layer expects. */
export class Encoder {
  readonly params: Param[];
  constructor(readonly emb: Param, readonly W1: Param, readonly b1: Param, readonly W2: Param, readonly b2: Param) { this.params = [emb, W1, b1, W2, b2]; }
  static create(dim: number, hidden = 512, embDim = 96, seed = 2): Encoder {
    const r = rnd(seed);
    return new Encoder(Param.random("enc.emb", MAX_CHUNK * 257, embDim, 0.3, r), Param.random("enc.W1", hidden, embDim, 1 / Math.sqrt(embDim), r),
      new Param("enc.b1", hidden, 1, new Float32Array(hidden)), Param.random("enc.W2", dim, hidden, 1 / Math.sqrt(hidden), r), new Param("enc.b2", dim, 1, new Float32Array(dim)));
  }
  /** Row of the embedding table for byte `b` at position `j` (257 = the chunk's length marker). */
  private slot(j: number, b: number): number { return j * 257 + b; }
  private bag(chunk: Uint8Array): { x: Float32Array; slots: number[] } {
    const e = this.emb.cols, x = new Float32Array(e), slots: number[] = [];
    const n = Math.min(chunk.length, MAX_CHUNK);
    for (let j = 0; j < n; j++) slots.push(this.slot(j, chunk[j]));
    slots.push(this.slot(Math.min(n, MAX_CHUNK - 1), 256)); // where it ends
    for (const s of slots) for (let c = 0; c < e; c++) x[c] += this.emb.v[s * e + c];
    return { x, slots };
  }
  vector(chunk: Uint8Array): Float32Array {
    const { x } = this.bag(chunk);
    const h = new Float32Array(this.W1.rows);
    affine(this.W1, this.b1, x, h);
    for (let k = 0; k < h.length; k++) h[k] = Math.tanh(h[k]);
    const y = new Float32Array(this.W2.rows);
    affine(this.W2, this.b2, h, y);
    return y;
  }
  /**
   * Learn chunk -> target; loss is |y - t|^2 / scale, with scale the typical
   * |t|^2 of the table (pass it). Dividing by each row's own |t|^2 blew up on
   * Moonlight: a few of its input rows are near zero, and their tiny norms
   * turned into huge steps (the encoder error climbed past 200000).
   */
  learn(chunk: Uint8Array, target: Float32Array, scale?: number): number {
    const { x, slots } = this.bag(chunk);
    const h = new Float32Array(this.W1.rows);
    affine(this.W1, this.b1, x, h);
    for (let k = 0; k < h.length; k++) h[k] = Math.tanh(h[k]);
    const y = new Float32Array(this.W2.rows);
    affine(this.W2, this.b2, h, y);
    let tt = 0, err = 0;
    for (let i = 0; i < y.length; i++) tt += target[i] * target[i];
    const k = 1 / ((scale ?? tt) + 1e-12), dy = new Float32Array(y.length);
    for (let i = 0; i < y.length; i++) { const d = y[i] - target[i]; err += d * d; dy[i] = 2 * d * k; }
    const dh = new Float32Array(h.length), dx = new Float32Array(x.length);
    affineBack(this.W2, this.b2, h, dy, dh);
    for (let i = 0; i < h.length; i++) dh[i] *= 1 - h[i] * h[i];
    affineBack(this.W1, this.b1, x, dh, dx);
    const e = this.emb.cols;
    for (const s of slots) for (let c = 0; c < e; c++) this.emb.g[s * e + c] += dx[c];
    return err * k;
  }
}

/** Kimi's last state -> the bytes of the next chunk (all positions at once). */
export class Speller {
  readonly params: Param[];
  constructor(readonly W1: Param, readonly b1: Param, readonly W2: Param, readonly b2: Param) { this.params = [W1, b1, W2, b2]; }
  static create(dim: number, hidden = 512, seed = 3): Speller {
    const r = rnd(seed);
    return new Speller(Param.random("spell.W1", hidden, dim, 1 / Math.sqrt(dim), r), new Param("spell.b1", hidden, 1, new Float32Array(hidden)),
      Param.random("spell.W2", MAX_CHUNK * 257, hidden, 1 / Math.sqrt(hidden), r), new Param("spell.b2", MAX_CHUNK * 257, 1, new Float32Array(MAX_CHUNK * 257)));
  }
  private hidden(state: Float32Array): Float32Array {
    const u = unitRms(state), h = new Float32Array(this.W1.rows);
    affine(this.W1, this.b1, u, h);
    for (let k = 0; k < h.length; k++) h[k] = Math.tanh(h[k]);
    return h;
  }
  /** Log-chances of the 257 symbols at position j. */
  private position(h: Float32Array, j: number): Float32Array {
    const H = h.length, z = new Float32Array(257);
    for (let s = 0; s < 257; s++) {
      const r = j * 257 + s, o = r * H;
      let v = this.b2.v[r];
      for (let c = 0; c < H; c++) v += this.W2.v[o + c] * h[c];
      z[s] = v;
    }
    let max = -Infinity;
    for (const v of z) if (v > max) max = v;
    let sum = 0;
    for (const v of z) sum += Math.exp(v - max);
    const lse = max + Math.log(sum);
    for (let s = 0; s < 257; s++) z[s] -= lse;
    return z;
  }
  /** Nats to spell `chunk` (its bytes, then the end) after `state`. */
  cost(state: Float32Array, chunk: Uint8Array): number {
    const h = this.hidden(state);
    let nats = 0;
    const n = Math.min(chunk.length, MAX_CHUNK);
    for (let j = 0; j <= n && j < MAX_CHUNK; j++) nats -= this.position(h, j)[j < n ? chunk[j] : END];
    return nats;
  }
  /** The most likely next chunk. */
  spell(state: Float32Array): Uint8Array {
    const h = this.hidden(state), out: number[] = [];
    for (let j = 0; j < MAX_CHUNK; j++) {
      const z = this.position(h, j);
      let best = 0;
      for (let s = 1; s < 257; s++) if (z[s] > z[best]) best = s;
      if (best === END) break;
      out.push(best);
    }
    return Uint8Array.from(out.length ? out : [32]);
  }
  /** Learn state -> chunk; returns nats. */
  learn(state: Float32Array, chunk: Uint8Array): number {
    const u = unitRms(state), h = new Float32Array(this.W1.rows);
    affine(this.W1, this.b1, u, h);
    for (let k = 0; k < h.length; k++) h[k] = Math.tanh(h[k]);
    const H = h.length, dh = new Float32Array(H);
    let nats = 0;
    const n = Math.min(chunk.length, MAX_CHUNK);
    for (let j = 0; j <= n && j < MAX_CHUNK; j++) {
      const z = this.position(h, j), want = j < n ? chunk[j] : END;
      nats -= z[want];
      for (let s = 0; s < 257; s++) {
        const d = Math.exp(z[s]) - (s === want ? 1 : 0);
        if (Math.abs(d) < 1e-5) continue;
        const r = j * 257 + s, o = r * H;
        this.b2.g[r] += d;
        for (let c = 0; c < H; c++) { this.W2.g[o + c] += d * h[c]; dh[c] += d * this.W2.v[o + c]; }
      }
    }
    for (let k = 0; k < H; k++) dh[k] *= 1 - h[k] * h[k];
    affineBack(this.W1, this.b1, u, dh, null);
    return nats;
  }
}

// ---- saving as text ---------------------------------------------------------------

export function translatorDir(modelDir: string): string { return path.join(modelDir, "zip-translator"); }

function saveParams(file: string, ps: Param[]): void {
  writeFileSync(file, ps.map((p) => `${p.name} ${p.rows} ${p.cols} ${Buffer.from(p.v.buffer, p.v.byteOffset, p.v.byteLength).toString("base64")}`).join("\n") + "\n");
}
function loadParams(file: string): Map<string, Param> {
  const out = new Map<string, Param>();
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const [name, rows, cols, b64] = line.split(" ");
    if (!b64) continue;
    const buf = Buffer.from(b64, "base64");
    const v = new Float32Array(buf.byteLength / 4);
    new Uint8Array(v.buffer).set(buf);
    if (v.length !== Number(rows) * Number(cols)) throw new Error(`${file}: ${name} has ${v.length} numbers, not ${rows}x${cols}`);
    out.set(name, new Param(name, Number(rows), Number(cols), v));
  }
  return out;
}

// ---- the same neurons as Bun code ------------------------------------------------

/** Flag: write the translators as neuron code instead of base64 lines. Off by default. */
export function neuronCodeOn(): boolean { return /^(1|on|true|yes)$/i.test(process.env.NEUROCLAW_NEURON_CODE ?? ""); }

const num = (x: number) => (x === 0 ? "0" : Number(x.toPrecision(9)).toString());
const row = (v: Float32Array, o: number, n: number) => { const a = new Array<string>(n); for (let i = 0; i < n; i++) a[i] = num(v[o + i]); return `[${a.join(",")}]`; };

/**
 * One translator as a Bun module. A weight matrix and its bias become
 * neurons: `neuron("enc.W1", 17, bias, [weights])` is neuron 17 of that
 * layer. A table with no bias (the byte codes a network reads) becomes
 * `code("enc.emb", 17, [numbers])`. Importing the file in Bun gives
 * `layers`; loadNeuronCode reads the same lines without running them.
 */
export function neuronCodeText(title: string, ps: Param[]): string {
  const by = new Map(ps.map((p) => [p.name, p]));
  const out: string[] = [
    `// ${title}: neurons written as Bun code, not bits. Written by NeuroClaw's zip translator.`,
    `// Each neuron line is: neuron(layer, number, bias, [the weight it gives each input]).`,
    `// Each code line is: code(table, number, [numbers]) -- what one input turns into.`,
    `export const layers: Record<string, { rows: number; cols: number; bias: string | null; w: number[][]; b: number[] }> = {};`,
    `function layer(name: string, rows: number, cols: number, bias: string | null) { layers[name] = { rows, cols, bias, w: [], b: [] }; }`,
    `function neuron(name: string, i: number, bias: number, w: number[]) { layers[name].w[i] = w; layers[name].b[i] = bias; }`,
    `function code(name: string, i: number, w: number[]) { layers[name].w[i] = w; }`,
  ];
  for (const p of ps) {
    if (by.has(p.name.replace(/\.b(\d)$/, ".W$1")) && /\.b\d$/.test(p.name)) continue; // a bias goes with its layer
    const biasName = /\.W\d$/.test(p.name) ? p.name.replace(/\.W(\d)$/, ".b$1") : null;
    const bias = biasName ? by.get(biasName) ?? null : null;
    out.push("", `layer(${JSON.stringify(p.name)}, ${p.rows}, ${p.cols}, ${bias ? JSON.stringify(bias.name) : "null"});`);
    for (let r = 0; r < p.rows; r++) {
      out.push(bias ? `neuron(${JSON.stringify(p.name)}, ${r}, ${num(bias.v[r])}, ${row(p.v, r * p.cols, p.cols)});`
                    : `code(${JSON.stringify(p.name)}, ${r}, ${row(p.v, r * p.cols, p.cols)});`);
    }
  }
  return out.join("\n") + "\n";
}

/** Read a neuron-code file back into the same matrices, without running it. */
export function loadNeuronCode(file: string): Map<string, Param> {
  const out = new Map<string, Param>();
  const bias = new Map<string, string>();
  let cur: Param | null = null, curBias: Param | null = null;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    let m = /^layer\("([^"]+)", (\d+), (\d+), (null|"([^"]+)")\);$/.exec(line);
    if (m) {
      cur = new Param(m[1], Number(m[2]), Number(m[3]), new Float32Array(Number(m[2]) * Number(m[3])));
      out.set(cur.name, cur);
      curBias = m[5] ? new Param(m[5], cur.rows, 1, new Float32Array(cur.rows)) : null;
      if (curBias) { out.set(curBias.name, curBias); bias.set(cur.name, curBias.name); }
      continue;
    }
    m = /^(neuron|code)\("([^"]+)", (\d+), (?:([^,]+), )?(\[.*\])\);$/.exec(line);
    if (!m) continue;
    if (!cur || cur.name !== m[2]) throw new Error(`${file}: ${m[2]} row before its layer line`);
    const r = Number(m[3]), w = JSON.parse(m[5]) as number[];
    if (w.length !== cur.cols || r >= cur.rows) throw new Error(`${file}: ${m[2]} row ${r} has ${w.length} numbers, not ${cur.cols}`);
    cur.v.set(w, r * cur.cols);
    if (m[1] === "neuron") { if (!curBias) throw new Error(`${file}: ${m[2]} has no bias`); curBias.v[r] = Number(m[4]); }
  }
  return out;
}

export interface Translators { segmenter: Segmenter; encoder: Encoder; speller: Speller }

const PARTS = ["segmenter", "encoder", "speller"] as const;

export function saveTranslators(modelDir: string, t: Translators, note = ""): string {
  const dir = translatorDir(modelDir);
  mkdirSync(dir, { recursive: true });
  for (const part of PARTS) {
    const code = path.join(dir, `${part}.neurons.ts`), lines = path.join(dir, `${part}.txt`);
    if (neuronCodeOn()) { writeFileSync(code, neuronCodeText(`zip translator ${part}`, t[part].params)); rmSync(lines, { force: true }); }
    else { saveParams(lines, t[part].params); rmSync(code, { force: true }); }
  }
  if (note) writeFileSync(path.join(dir, "TRAINED.txt"), note);
  return dir;
}

/**
 * The translator is part of Kimi, not a skill (Zach, Dec 12: "each MoE is a
 * skill, not the translator ... just like one AI model"). With its memory it
 * keeps all of Kimi, so it is how the zip loop talks to Kimi.
 *
 * Bun commands are the default runtime (core/runtime.ts, Zach Dec 18: "Bun
 * commands replace zip loop, zip go to flag"): the app hands Kimi its pieces
 * directly (the same answers, measured 0.7979 nats/byte both ways), and the
 * translator is on only with NEUROCLAW_ZIP_LOOP=on or NEUROCLAW_ZIP_TRANSLATOR=on.
 * NEUROCLAW_ZIP_TRANSLATOR=off turns it off on the Zip Loop too; with
 * NEUROCLAW_ZIP_TRANSLATOR_NET=on it uses the small networks, if they are there.
 */
export function translatorOn(modelDir: string): boolean {
  const own = (process.env.NEUROCLAW_ZIP_TRANSLATOR ?? "").trim();
  if (/^(0|off|false|no)$/i.test(own)) return false;
  if (!/^(1|on|true|yes)$/i.test(own) && !zipLoopOn()) return false;
  return translatorNetworksOn() ? hasTranslators(modelDir) : true;
}

export function hasTranslators(modelDir: string): boolean {
  const dir = translatorDir(modelDir);
  return PARTS.every((p) => existsSync(path.join(dir, `${p}.neurons.ts`)) || existsSync(path.join(dir, `${p}.txt`)));
}

/** Write translators that exist as base64 lines out again as neuron code (Bun modules). Returns the files. */
export function writeNeuronCode(modelDir: string): string[] {
  const dir = translatorDir(modelDir);
  const t = loadTranslators(modelDir);
  return PARTS.map((part) => { const f = path.join(dir, `${part}.neurons.ts`); writeFileSync(f, neuronCodeText(`zip translator ${part}`, t[part].params)); return f; });
}

export function loadTranslators(modelDir: string): Translators {
  const dir = translatorDir(modelDir);
  const read = (part: string) => existsSync(path.join(dir, `${part}.neurons.ts`)) ? loadNeuronCode(path.join(dir, `${part}.neurons.ts`)) : loadParams(path.join(dir, `${part}.txt`));
  const s = read("segmenter"), e = read("encoder"), p = read("speller");
  const get = (m: Map<string, Param>, n: string) => { const v = m.get(n); if (!v) throw new Error(`${dir}: ${n} is missing`); return v; };
  return {
    segmenter: new Segmenter(get(s, "seg.emb"), get(s, "seg.W1"), get(s, "seg.b1"), get(s, "seg.W2"), get(s, "seg.b2")),
    encoder: new Encoder(get(e, "enc.emb"), get(e, "enc.W1"), get(e, "enc.b1"), get(e, "enc.W2"), get(e, "enc.b2")),
    speller: new Speller(get(p, "spell.W1"), get(p, "spell.b1"), get(p, "spell.W2"), get(p, "spell.b2")),
  };
}

// ---- Kimi on bytes ------------------------------------------------------------------

/**
 * The rolling thinking view (thinking-stream.ts): the bytes going into Kimi, and the bytes it writes back, in pieces
 * of about 120 bytes so the view rolls while Kimi writes. Returns the onBytes wrapper and a flush for the end.
 */
function kimiThinking(kind: string, prompt: Uint8Array, onBytes?: (b: Uint8Array) => void): { onBytes: (b: Uint8Array) => void; done: (total: number) => void } {
  think({ kind: "kimi-in", source: "zip-translator", title: `${kind}: ${prompt.length} bytes in`, detail: bytesForView(prompt.subarray(Math.max(0, prompt.length - 4000))), data: { bytes: prompt.length } });
  let buf: number[] = [];
  const flush = () => { if (buf.length) { think({ kind: "kimi-out", source: "zip-translator", title: `${kind}: ${buf.length} bytes out`, detail: bytesForView(Uint8Array.from(buf)) }); buf = []; } };
  return {
    onBytes: (b) => { for (const x of b) buf.push(x); if (buf.length >= 120) flush(); onBytes?.(b); },
    done: (total) => { flush(); think({ kind: "kimi-out", source: "zip-translator", title: `${kind}: reply done, ${total} bytes`, data: { bytes: total, done: true } }); },
  };
}

/** Kimi driven by bytes only: what the zip loop sends in and gets back. */
export class ZipKimi {
  constructor(readonly kimi: KimiLike, readonly t: Translators) {}

  /** Nats per byte of `text` (every byte after the first chunk). */
  score(text: string | Uint8Array): { bytes: number; natsPerByte: number; chunks: number } {
    const bytes = typeof text === "string" ? new TextEncoder().encode(text) : text;
    const chunks = this.t.segmenter.split(bytes);
    this.kimi.resetCache();
    const states = this.kimi.stepVectors(chunks.map((c) => this.t.encoder.vector(c)), 0);
    this.kimi.resetCache();
    let nats = 0, n = 0;
    for (let i = 1; i < chunks.length; i++) {
      nats += this.t.speller.cost(this.kimi.finalNormed(states[i - 1]), chunks[i]);
      n += chunks[i].length;
    }
    return { bytes: n, natsPerByte: nats / Math.max(1, n), chunks: chunks.length };
  }

  /** Bytes in, bytes out: Kimi carries on from `prompt` until `stop` (bytes) or `maxBytes`. */
  reply(prompt: string | Uint8Array, o: { maxBytes?: number; stop?: Uint8Array[]; onBytes?: (b: Uint8Array) => void; shouldStop?: () => boolean; temperature?: number } = {}): Uint8Array {
    const bytes = typeof prompt === "string" ? new TextEncoder().encode(prompt) : prompt;
    const view = kimiThinking("Kimi (zip translator networks)", bytes, o.onBytes);
    o = { ...o, onBytes: view.onBytes };
    const maxBytes = o.maxBytes ?? 400;
    const stops = (o.stop ?? []).map((s) => Buffer.from(s).toString("latin1"));
    const chunks = this.t.segmenter.split(bytes);
    this.kimi.resetCache();
    let states = this.kimi.stepVectors(chunks.map((c) => this.t.encoder.vector(c)), 0);
    let pos = chunks.length;
    const out: number[] = [];
    while (out.length < maxBytes) {
      const next = this.t.speller.spell(this.kimi.finalNormed(states[states.length - 1]));
      if (stops.includes(Buffer.from(next).toString("latin1")) || o.shouldStop?.()) break;
      out.push(...next);
      o.onBytes?.(next);
      states = this.kimi.stepVectors([this.t.encoder.vector(next)], pos++);
    }
    this.kimi.resetCache();
    view.done(out.length);
    return Uint8Array.from(out);
  }
}

/**
 * The translator with a memory (Zach chose this on Dec 11, after the small
 * networks lost most of what Kimi knows: 7.67 nats per byte against Kimi's
 * own 0.80, and no Paris answer). The zip loop still sends bytes and gets
 * bytes back; inside, the translator remembers Kimi's piece table and uses
 * it to turn bytes into the rows Kimi learned and Kimi's choices back into
 * bytes. So it keeps everything Kimi knows: same scores, same answers.
 */
export interface MemoryKimi extends KimiLike {
  pieces: { encode(text: string): number[]; idOf(marker: string): number; markers: Map<string, number>; decodeBytes(ids: number[]): Buffer };
  generate(prompt: number[], o: { maxTokens?: number; temperature?: number; onText?: (t: string) => void; shouldStop?: () => boolean; seed?: number; loop?: (h: Float32Array, pieces: number) => "go" | "stop" }): { text: string; newTokens: number };
  score(ids: number[]): { pieces: number; nll: number };
}

export class MemoryZipKimi {
  private readonly markerRe: RegExp | null;
  constructor(readonly kimi: MemoryKimi) {
    const ms = [...kimi.pieces.markers.keys()].sort((a, b) => b.length - a.length);
    this.markerRe = ms.length ? new RegExp(`(${ms.map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`) : null;
  }
  /** Bytes -> the pieces Kimi learned (chat markers are their own pieces). */
  ids(bytes: Uint8Array | string): number[] {
    const text = typeof bytes === "string" ? bytes : new TextDecoder().decode(bytes);
    const parts = this.markerRe ? text.split(this.markerRe) : [text];
    return parts.flatMap((part, i) => (i % 2 ? [this.kimi.pieces.idOf(part)] : part ? this.kimi.pieces.encode(part) : []));
  }
  /** Nats per byte of `text`, the same number Kimi gives through its pieces. */
  score(text: string | Uint8Array): { bytes: number; natsPerByte: number; chunks: number } {
    const ids = this.ids(text);
    const s = this.kimi.score(ids);
    let bytes = 0;
    for (let i = 1; i < ids.length; i++) bytes += this.kimi.pieces.decodeBytes([ids[i]]).length;
    return { bytes, natsPerByte: (s.nll * (ids.length - 1)) / Math.max(1, bytes), chunks: ids.length };
  }
  /** Bytes in, bytes out, streamed as Kimi writes them. Stops at Kimi's end of turn. */
  reply(prompt: string | Uint8Array, o: { maxBytes?: number; stop?: Uint8Array[]; onBytes?: (b: Uint8Array) => void; shouldStop?: () => boolean; temperature?: number; loop?: (h: Float32Array, pieces: number) => "go" | "stop" } = {}): Uint8Array {
    const enc = new TextEncoder(), out: number[] = [];
    const maxBytes = o.maxBytes ?? 400;
    const view = kimiThinking("Kimi (zip translator memory)", typeof prompt === "string" ? enc.encode(prompt) : prompt, o.onBytes);
    o = { ...o, onBytes: view.onBytes };
    this.kimi.generate(this.ids(prompt), {
      maxTokens: Math.max(1, Math.ceil(maxBytes / 2)),
      temperature: o.temperature ?? 0,
      onText: (t) => { const b = enc.encode(t); out.push(...b); o.onBytes?.(b); },
      shouldStop: () => out.length >= maxBytes || !!o.shouldStop?.(),
      loop: o.loop,
    });
    view.done(out.length);
    return Uint8Array.from(out);
  }
}

/** Flag: use the small learned networks instead of the memory (they lose most of what Kimi knows). Off by default. */
export function translatorNetworksOn(): boolean { return /^(1|on|true|yes)$/i.test(process.env.NEUROCLAW_ZIP_TRANSLATOR_NET ?? ""); }

/** The zip-loop Kimi for a model folder: the memory translator, or the small networks when that flag is on and they are there. */
export function openZipKimi(kimi: MemoryKimi, modelDir: string): ZipKimi | MemoryZipKimi {
  return translatorNetworksOn() && hasTranslators(modelDir) ? new ZipKimi(kimi, loadTranslators(modelDir)) : new MemoryZipKimi(kimi);
}

/** The files of the translators, as the release ai-<model>-zip holds them (gzipped). */
export const TRANSLATOR_FILES = ["segmenter.txt", "encoder.txt", "speller.txt", "REPORT.txt"];

/**
 * Get the translators for `modelId` from the repo's release ai-<model>-zip
 * (public, no token) into <modelDir>/zip-translator/. Returns false when the
 * release is not there yet.
 */
export async function getTranslators(modelDir: string, modelId: string, repo: string, log: (s: string) => void = () => {}): Promise<boolean> {
  if (hasTranslators(modelDir)) return true;
  const { gunzipSync } = await import("node:zlib");
  const dir = translatorDir(modelDir);
  mkdirSync(dir, { recursive: true });
  for (const f of TRANSLATOR_FILES) {
    const url = `https://github.com/${repo}/releases/download/ai-${modelId}-zip/${f}.gz`;
    const res = await fetch(url, { redirect: "follow" });
    if (!res.ok) { if (f === "REPORT.txt") continue; log(`translators not up yet (${url}: HTTP ${res.status})`); return false; }
    writeFileSync(path.join(dir, f), gunzipSync(Buffer.from(await res.arrayBuffer())));
    log(`got ${f}`);
  }
  return hasTranslators(modelDir);
}

/** A conversation as bytes in Kimi's (Moonlight's) chat form, ready for the reply. */
export function chatBytes(turns: Array<{ role: string; content: string }>): Uint8Array {
  const sys = turns.find((t) => t.role === "system")?.content ?? "You are a helpful assistant";
  let s = `<|im_system|>system<|im_middle|>${sys}<|im_end|>`;
  for (const t of turns) {
    if (t.role === "user") s += `<|im_user|>user<|im_middle|>${t.content}<|im_end|>`;
    else if (t.role === "assistant") s += `<|im_assistant|>assistant<|im_middle|>${t.content}<|im_end|>`;
  }
  return new TextEncoder().encode(`${s}<|im_assistant|>assistant<|im_middle|>`);
}
export const CHAT_END = new TextEncoder().encode("<|im_end|>");

// ---- learning, with the piece table as the teacher -------------------------------------

export interface TranslatorTraining {
  /** Text the segmenter learns splits from, and the speller learns Kimi's real states on. */
  texts: string[];
  /** Passes over Kimi's whole word table (encoder, and speller on output rows). */
  tablePasses?: number;
  /** Passes over the texts (segmenter). */
  textPasses?: number;
  /** Passes over Kimi's real states on the texts (speller). */
  statePasses?: number;
  /** Only the first N pieces of the table (most common first in a byte-pair table); default all. */
  pieces?: number;
  /** Pieces that are not real text (gaps in the table): skipped. */
  skip?: (id: number) => boolean;
  lr?: number;
  /** Most minutes each phase may take (a pass stops early when it is up); default no limit. */
  phaseMinutes?: number;
  /** Most texts Kimi runs to collect real states for the speller (each is a full run of Kimi). */
  stateTexts?: number;
  log?: (s: string) => void;
}

/** Make and teach the three translators for `kimi`. */
export function trainTranslators(kimi: KimiLike, teacher: PieceTeacher, o: TranslatorTraining, start?: Translators): Translators & { report: string[] } {
  const log = o.log ?? (() => {});
  const dim = kimi.config.dim;
  const t = start ?? { segmenter: Segmenter.create(), encoder: Encoder.create(dim), speller: Speller.create(dim) };
  const report: string[] = [];
  const say = (s: string) => { report.push(s); log(s); };
  const r = rnd(11);
  const budget = (o.phaseMinutes ?? Infinity) * 60000;
  let phaseStart = Date.now();
  const timeUp = () => Date.now() - phaseStart > budget;
  const shuffle = <T>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // 1. the segmenter: where Kimi's pieces start in real text
  const segOpt = new Adam(t.segmenter.params, o.lr ?? 3e-3);
  const textBytes = o.texts.map((text) => {
    const ids = teacher.ids(text);
    const parts = ids.map((id) => teacher.bytesOf(id));
    const bytes = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
    const starts = new Uint8Array(bytes.length);
    let at = 0;
    for (const p of parts) { starts[at] = 1; bytes.set(p, at); at += p.length; }
    return { bytes, starts, ids };
  });
  for (let pass = 0; pass < (o.textPasses ?? 3); pass++) {
    let loss = 0, n = 0;
    for (const { bytes, starts } of shuffle([...textBytes])) {
      for (let i = 1; i < bytes.length; i++) { loss += t.segmenter.learn(bytes, i, starts[i] === 1); n++; if (n % 32 === 0) segOpt.step(1 / 32); }
      if (timeUp()) break;
    }
    segOpt.step(1 / 32);
    say(`segmenter pass ${pass + 1}: ${(loss / Math.max(1, n)).toFixed(4)} loss per byte`);
    if (timeUp()) { say("segmenter: out of time"); break; }
  }
  phaseStart = Date.now();
  let right = 0, all = 0;
  for (const { bytes, starts } of textBytes) for (let i = 1; i < bytes.length; i++) { all++; if ((t.segmenter.startChance(bytes, i) > 0.5) === (starts[i] === 1)) right++; }
  say(`segmenter agrees with Kimi's splits on ${((100 * right) / Math.max(1, all)).toFixed(2)}% of bytes`);

  // 2. the encoder (bytes -> input row) and the speller (output row -> bytes), over the word table
  const count = Math.min(o.pieces ?? kimi.pieceCount, kimi.pieceCount);
  const ids = Array.from({ length: count }, (_, i) => i).filter((id) => !(o.skip?.(id)) && teacher.bytesOf(id).length > 0);
  const encOpt = new Adam(t.encoder.params, o.lr ?? 1e-3), spOpt = new Adam(t.speller.params, o.lr ?? 1e-3);
  let rowScale = 0, sampled = 0;
  for (let i = 0; i < ids.length; i += Math.max(1, Math.floor(ids.length / 4096))) { const v = kimi.inputRow(ids[i]); let q = 0; for (const x of v) q += x * x; rowScale += q; sampled++; }
  rowScale /= Math.max(1, sampled);
  say(`input rows: typical squared length ${rowScale.toFixed(4)}`);
  for (let pass = 0; pass < (o.tablePasses ?? 3); pass++) {
    let el = 0, sl = 0, n = 0;
    for (const id of shuffle([...ids])) {
      const bytes = teacher.bytesOf(id);
      el += t.encoder.learn(bytes, kimi.inputRow(id), rowScale);
      sl += t.speller.learn(kimi.outputRow(id), bytes);
      n++;
      if (n % 16 === 0) { encOpt.step(1 / 16); spOpt.step(1 / 16); if (n % 4096 === 0) log(`  table pass ${pass + 1}: ${n}/${ids.length}, encoder ${(el / n).toFixed(4)}, speller ${(sl / n).toFixed(3)}`); if (timeUp()) break; }
    }
    encOpt.step(1 / 16); spOpt.step(1 / 16);
    say(`table pass ${pass + 1}: encoder error ${(el / n).toFixed(4)} (0 = Kimi's own row), speller ${(sl / n).toFixed(3)} nats per piece, ${n} pieces`);
    if (timeUp()) { say("table: out of time"); break; }
  }
  phaseStart = Date.now();

  // 3. the speller on Kimi's real last states (what it will read when running)
  const pairs: Array<{ state: Float32Array; next: Uint8Array }> = [];
  for (const { ids: tids } of textBytes.slice(0, o.stateTexts ?? textBytes.length)) {
    if (timeUp()) { say(`real states: out of time after ${pairs.length} states`); break; }
    kimi.resetCache();
    const states = kimi.stepVectors(tids.map((id) => kimi.inputRow(id)), 0);
    kimi.resetCache();
    for (let i = 0; i + 1 < tids.length; i++) pairs.push({ state: kimi.finalNormed(states[i]), next: teacher.bytesOf(tids[i + 1]) });
  }
  for (let pass = 0; pass < (o.statePasses ?? 3); pass++) {
    let sl = 0, n = 0;
    for (const { state, next } of shuffle([...pairs])) { sl += t.speller.learn(state, next); n++; if (n % 16 === 0) spOpt.step(1 / 16); }
    spOpt.step(1 / 16);
    say(`real-state pass ${pass + 1}: speller ${(sl / Math.max(1, n)).toFixed(3)} nats per piece over ${n} states`);
  }
  return { ...t, report };
}

/**
 * The same texts scored two ways, in nats per byte: through Kimi's own
 * pieces, and through the translators (bytes only). The gap is what the
 * translators lose of what Kimi knows.
 */
export function compareWithPieces(kimi: KimiLike & { score(ids: number[]): { pieces: number; nll: number } }, teacher: PieceTeacher, t: Translators, texts: string[]): { pieces: number; zip: number } {
  let pn = 0, pb = 0, zn = 0, zb = 0;
  const zk = new ZipKimi(kimi, t);
  for (const text of texts) {
    const ids = teacher.ids(text);
    const s = kimi.score(ids);
    pn += s.nll * (ids.length - 1);
    for (let i = 1; i < ids.length; i++) pb += teacher.bytesOf(ids[i]).length;
    const z = zk.score(text);
    zn += z.natsPerByte * z.bytes;
    zb += z.bytes;
  }
  return { pieces: pn / Math.max(1, pb), zip: zn / Math.max(1, zb) };
}
