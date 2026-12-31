/**
 * The command neurons of a loop (command-loop.ts) on NeuroClaw's own network. No Kimi, no tokens: what goes in is the raw
 * bytes of what the loop hears, what comes out is one of the loop's Bun commands.
 *
 * Owner, 2026-12-27: "use only your own network"; "it uses each one of the commands has a neuron".
 *
 *   Reading    Two meshes of neurons go over the bytes, one from the front and one from the back. Every neuron holds a few
 *              values, reads the byte and the other neurons, and has gates that say how much it keeps and how much it lets
 *              in. So every byte ends up with a state that knows what stands before and after it.
 *   Looking    A few eyes look over all those states, each for something of its own, and hand what they saw to a small
 *              layer of thinking neurons.
 *   Commands   One neuron for each command, and one for "unsure". They hold each other down (a soft maximum), so at most
 *              one says yes. When that is "unsure", or none, the loop stops and nothing more is changed.
 *   Words      The network never makes words up. For each command that needs words two neurons, "from here" and "to here",
 *              point at them in the job, or for `say` in the line the loop is on, and those bytes are copied.
 *
 * Every number is learned from lessons made by code (loop-net-lessons.ts, scripts/loop-net.mjs), with the gradient below.
 * Saved as text. Pure: no files and nothing from outside this repository.
 */
import { DOCUMENT_COMMANDS, withSeed, type LoopBrain, type LoopView } from "./command-loop.js";

/** Where the taught network is kept, from the repository's root. */
export const OWN_NET = "models && skills/core/loop-net.txt";

/** The words a command needs: its name, which value of its input they are, and what is pointed into. */
export const LOOP_WORDS = [
  { command: "find", key: "text", in: "job" }, { command: "write", key: "text", in: "job" }, { command: "write_above", key: "text", in: "job" },
  { command: "type", key: "text", in: "job" }, { command: "replace", key: "old", in: "job" }, { command: "replace", key: "new", in: "job" },
  { command: "say", key: "text", in: "line" },
] as const;

// ---- what goes in ------------------------------------------------------------------

/** The neuron that wins when the network does not know what is asked. It is no command, so the loop stops. */
export const UNSURE = "unsure";

const MOST_JOB = 600, MOST_DID = 400, MOST_LINE = 300;
/** At most `most` bytes, from the front or from the back, never half a letter. */
function cut(b: Buffer, most: number, back = false): Buffer {
  if (b.length <= most) return b;
  const half = (x: number): boolean => (x & 0xc0) === 0x80;
  if (back) { let s = b.length - most; while (half(b[s])) s++; return b.subarray(s); }
  let e = most; while (half(b[e])) e--;
  return b.subarray(0, e);
}

export interface LoopBytes { bytes: Uint8Array; job: [number, number]; line: [number, number] }
/** What the loop hears as bytes, its seed in front, and where in them the job and the line it is on stand. */
export function loopBytes(view: Pick<LoopView, "seed" | "job" | "did" | "line">): LoopBytes {
  const parts: Buffer[] = [];
  let at = 0;
  const put = (b: Buffer): [number, number] => { parts.push(b); at += b.length; return [at - b.length, at]; };
  const hear = (name: string, b: Buffer): [number, number] => { put(Buffer.from(`${withSeed(view.seed, name)}(\``)); const r = put(b); put(Buffer.from("`)\n")); return r; };
  const job = hear("hear", cut(Buffer.from(view.job), MOST_JOB));
  hear("did", cut(Buffer.from(view.did.map((d) => `${d.code}${d.ok ? "" : " // not done"}`).join("\n")), MOST_DID, true));
  const line = hear("line", cut(Buffer.from(view.line), MOST_LINE));
  return { bytes: Buffer.concat(parts), job, line };
}

// ---- the network -------------------------------------------------------------------

export interface LoopNetShape { /** Values that say what a byte is. */ byte: number; neurons: number; values: number; eyes: number; think: number; point: number }
const SHAPE: LoopNetShape = { byte: 24, neurons: 12, values: 8, eyes: 6, think: 48, point: 32 };

/** One lesson: what is heard, the command that is right, and where its words stand. */
export interface LoopLesson extends LoopBytes { command: string; /** For each of LOOP_WORDS this command needs: the first and the last byte. */ words: Array<{ slot: number; from: number; to: number }> }

const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));
/** Scores to shares that add up to one, in place, over [from, to). Returns nothing outside it. */
function share(z: Float32Array, from: number, to: number): void {
  let top = -Infinity, sum = 0;
  for (let t = from; t < to; t++) if (z[t] > top) top = z[t];
  for (let t = from; t < to; t++) sum += z[t] = Math.exp(z[t] - top);
  for (let t = from; t < to; t++) z[t] /= sum;
}

/** Sum of a[i + k] * b[j + k]. Four at a time, which is about twice as quick. `n` may be anything. */
function dot(a: Float32Array, i: number, b: Float32Array, j: number, n: number): number {
  let p = 0, q = 0, r = 0, s = 0, k = 0;
  for (; k + 3 < n; k += 4) { p += a[i + k] * b[j + k]; q += a[i + k + 1] * b[j + k + 1]; r += a[i + k + 2] * b[j + k + 2]; s += a[i + k + 3] * b[j + k + 3]; }
  for (; k < n; k++) p += a[i + k] * b[j + k];
  return p + q + r + s;
}
/** a[i + k] += d * b[j + k]. */
function add(a: Float32Array, i: number, d: number, b: Float32Array, j: number, n: number): void {
  let k = 0;
  for (; k + 3 < n; k += 4) { a[i + k] += d * b[j + k]; a[i + k + 1] += d * b[j + k + 1]; a[i + k + 2] += d * b[j + k + 2]; a[i + k + 3] += d * b[j + k + 3]; }
  for (; k < n; k++) a[i + k] += d * b[j + k];
}

/**
 * The two sums nearly all the time goes into, and where the numbers they work on are kept. Plain here; teaching brings
 * quicker ones (loop-net-kernel.ts) that do the same.
 */
export interface LoopMath {
  /** Room for n zeros, until `again` is called. */
  make(n: number): Float32Array;
  again(): void;
  /** y[r] = the sum over n of w[r][k] * x[k]. */
  pull(w: Float32Array, wi: number, x: Float32Array, xi: number, y: Float32Array, yi: number, rows: number, n: number): void;
  /** The way back through it: g[r][k] += d[r] * x[k], and back[k] += the sum over r of d[r] * w[r][k]. */
  push(g: Float32Array, w: Float32Array, wi: number, d: Float32Array, di: number, x: Float32Array, xi: number, back: Float32Array, bi: number, rows: number, n: number): void;
}
export const plainMath: LoopMath = {
  make: (n) => new Float32Array(n), again: () => {},
  pull(w, wi, x, xi, y, yi, rows, n) { for (let r = 0; r < rows; r++) y[yi + r] = dot(w, wi + r * n, x, xi, n); },
  push(g, w, wi, d, di, x, xi, back, bi, rows, n) { for (let r = 0; r < rows; r++) { add(g, wi + r * n, d[di + r], x, xi, n); add(back, bi, d[di + r], w, wi + r * n, n); } },
};

/** One reading mesh's weights inside the one long list: what a byte says to it, and what its neurons say to each other. */
interface Reader { from: number; own: number; bias: number }

export class LoopNet {
  readonly names: string[];
  readonly shape: LoopNetShape;
  /** All weights in one list, so threads can share it and one Adam step covers it. */
  readonly w: Float32Array;
  private readonly math: LoopMath;
  private readonly at: { bytes: number; readers: [Reader, Reader]; eyes: number; think: number; thinkB: number; yes: number; yesB: number; see: number; hint: number; seeB: number; from: number; to: number };

  constructor(o: { names?: readonly string[]; shape?: Partial<LoopNetShape>; w?: Float32Array; math?: LoopMath } = {}) {
    this.math = o.math ?? plainMath;
    this.names = [...(o.names ?? DOCUMENT_COMMANDS.map((c) => c.name)), ...(o.names ? [] : [UNSURE])];
    this.shape = { ...SHAPE, ...o.shape };
    const { byte, neurons, values, eyes, think, point } = this.shape, H = neurons * values, C = this.names.length, S = LOOP_WORDS.length;
    let n = 0;
    const take = (k: number): number => { n += k; return n - k; };
    // Three things for every value: how much to keep, how much to let in, and the new value.
    const reader = (): Reader => ({ from: take(3 * H * byte), own: take(3 * H * H), bias: take(3 * H) });
    this.at = {
      bytes: take(256 * byte), readers: [reader(), reader()], eyes: take(eyes * 2 * H), think: take(think * eyes * 2 * H), thinkB: take(think), yes: take(C * think), yesB: take(C),
      see: take(point * 2 * H), hint: take(point * think), seeB: take(point), from: take(S * point), to: take(S * point),
    };
    this.w = o.w ?? new Float32Array(n);
    if (this.w.length !== n) throw new Error("the loop network's weights do not fit its shape");
  }

  /** Small random weights to begin learning from. */
  begin(random: () => number): this {
    const { byte, neurons, values, eyes, think, point } = this.shape, H = neurons * values, a = this.at;
    const fill = (at: number, n: number, size: number): void => { for (let i = 0; i < n; i++) this.w[at + i] = (random() * 2 - 1) * size; };
    // Letters no lesson has stay at zero, so they say nothing instead of something random.
    fill(a.bytes + 10 * byte, byte, 1); fill(a.bytes + 32 * byte, 95 * byte, 1);
    for (const r of a.readers) {
      fill(r.from, 3 * H * byte, 1 / Math.sqrt(byte)); fill(r.own, 3 * H * H, 1.2 / Math.sqrt(H));
      for (let i = 0; i < H; i++) this.w[r.bias + i] = 1 + 2 * random(); // At first a neuron keeps most of what it holds.
    }
    fill(a.eyes, eyes * 2 * H, 0.2); fill(a.think, think * eyes * 2 * H, 1 / Math.sqrt(eyes * 2 * H)); fill(a.yes, this.names.length * think, 0.1);
    fill(a.see, point * 2 * H, 1 / Math.sqrt(2 * H)); fill(a.hint, point * think, 1 / Math.sqrt(think)); fill(a.from, 2 * LOOP_WORDS.length * point, 0.1);
    this.own(this.w);
    return this;
  }

  /** A neuron does not read itself through its new value's weights: what it holds it keeps through its gate. */
  private own(list: Float32Array): void {
    const { neurons, values } = this.shape, H = neurons * values;
    for (const r of this.at.readers) for (let i = 0; i < H; i++) {
      const n = Math.floor(i / values) * values, row = r.own + (2 * H + i) * H;
      list.fill(0, row + n, row + n + values);
    }
  }

  /** One mesh over the bytes. `keep` holds what the way back needs. */
  private read(r: Reader, bytes: Uint8Array, back: boolean): { s: Float32Array; g: Float32Array } {
    const { byte, neurons, values } = this.shape, H = neurons * values, T = bytes.length, w = this.w, said = this.math.make(3 * H);
    // s: the state before byte 0 and after every byte, in reading order. g: keep, let in, new value for every byte.
    const s = this.math.make((T + 1) * H), g = this.math.make(T * 3 * H), open = this.math.make(H);
    for (let k = 0; k < T; k++) {
      const what = this.at.bytes + bytes[back ? T - 1 - k : k] * byte, p = k * H, q = k * 3 * H;
      this.math.pull(w, r.from, w, what, said, 0, 3 * H, byte);
      this.math.pull(w, r.own, s, p, g, q, 2 * H, H);
      for (let i = 0; i < 2 * H; i++) g[q + i] = sigmoid(w[r.bias + i] + said[i] + g[q + i]);
      for (let j = 0; j < H; j++) open[j] = g[q + H + j] * s[p + j];
      this.math.pull(w, r.own + 2 * H * H, open, 0, g, q + 2 * H, H, H);
      for (let i = 0; i < H; i++) {
        const v = Math.tanh(w[r.bias + 2 * H + i] + said[2 * H + i] + g[q + 2 * H + i]), z = g[q + i];
        g[q + 2 * H + i] = v;
        s[p + H + i] = z * s[p + i] + (1 - z) * v;
      }
    }
    return { s, g };
  }

  private forward(b: LoopBytes): Pass {
    const { neurons, values, eyes, think } = this.shape, H = neurons * values, D = 2 * H, T = b.bytes.length, w = this.w, a = this.at;
    const reads = [this.read(a.readers[0], b.bytes, false), this.read(a.readers[1], b.bytes, true)] as const;
    const c = this.math.make(T * D);
    for (let t = 0; t < T; t++) {
      c.set(reads[0].s.subarray((t + 1) * H, (t + 2) * H), t * D);
      c.set(reads[1].s.subarray((T - t) * H, (T - t + 1) * H), t * D + H);
    }
    const looks = this.math.make(eyes * T), saw = this.math.make(eyes * D);
    for (let e = 0; e < eyes; e++) {
      const z = looks.subarray(e * T, (e + 1) * T);
      this.math.pull(c, 0, w, a.eyes + e * D, z, 0, T, D);
      share(z, 0, T);
      for (let t = 0; t < T; t++) add(saw, e * D, z[t], c, t * D, D);
    }
    const h = this.math.make(think), yes = new Float32Array(this.names.length);
    this.math.pull(w, a.think, saw, 0, h, 0, think, eyes * D);
    for (let i = 0; i < think; i++) h[i] = Math.tanh(w[a.thinkB + i] + h[i]);
    for (let i = 0; i < yes.length; i++) yes[i] = w[a.yesB + i] + dot(w, a.yes + i * think, h, 0, think);
    share(yes, 0, yes.length);
    return { T, reads, c, looks, saw, h, yes, see: null };
  }

  /** What the "from here" and "to here" neurons see at every byte. */
  private look(p: Pass): Float32Array {
    if (p.see) return p.see;
    const { neurons, values, think, point } = this.shape, D = 2 * neurons * values, w = this.w, a = this.at, see = this.math.make(p.T * point), hint = this.math.make(point);
    this.math.pull(w, a.hint, p.h, 0, hint, 0, point, think);
    for (let t = 0; t < p.T; t++) {
      this.math.pull(w, a.see, p.c, t * D, see, t * point, point, D);
      for (let i = 0; i < point; i++) see[t * point + i] = Math.tanh(w[a.seeB + i] + hint[i] + see[t * point + i]);
    }
    return (p.see = see);
  }

  private pointer(p: Pass, weights: number, slot: number, [from, to]: [number, number]): Float32Array {
    const { point } = this.shape, see = this.look(p), z = new Float32Array(p.T), row = weights + slot * point;
    for (let t = from; t < to; t++) z[t] = dot(this.w, row, see, t * point, point);
    share(z, from, to);
    return z;
  }

  /** Each command neuron's yes, 0 to 1, and the words for a command that needs them. */
  answer(b: LoopBytes): { yes: Float32Array; words(command: string): Record<string, string> } {
    this.math.again();
    const p = this.forward(b);
    return {
      yes: p.yes,
      words: (command) => {
        const out: Record<string, string> = {};
        LOOP_WORDS.forEach((s, slot) => {
          if (s.command !== command) return;
          const range = b[s.in];
          if (range[1] <= range[0]) { out[s.key] = ""; return; }
          const a = this.pointer(p, this.at.from, slot, range), z = this.pointer(p, this.at.to, slot, range);
          // The best pair with the end not before the start.
          let best = -1, from = range[0], to = range[0], top = range[0];
          for (let t = range[0]; t < range[1]; t++) { if (a[t] > a[top]) top = t; if (a[top] * z[t] > best) { best = a[top] * z[t]; from = top; to = t; } }
          while (from > range[0] && (b.bytes[from] & 0xc0) === 0x80) from--;
          while (to + 1 < range[1] && (b.bytes[to + 1] & 0xc0) === 0x80) to++;
          out[s.key] = Buffer.from(b.bytes.subarray(from, to + 1)).toString();
        });
        return out;
      },
    };
  }

  /** How wrong one lesson was; `g` (as long as `w`) gets what every weight has to do with it added. */
  learn(l: LoopLesson, g: Float32Array): number {
    const { neurons, values, eyes, think, point } = this.shape, H = neurons * values, D = 2 * H, w = this.w, a = this.at;
    this.math.again();
    const p = this.forward(l), T = p.T;
    const want = this.names.indexOf(l.command);
    if (want < 0) throw new Error(`no neuron for ${l.command}`);
    let loss = -Math.log(p.yes[want] + 1e-9);
    const dc = this.math.make(T * D), dh = this.math.make(think);
    for (let i = 0; i < p.yes.length; i++) {
      const d = p.yes[i] - (i === want ? 1 : 0);
      g[a.yesB + i] += d;
      for (let j = 0; j < think; j++) { g[a.yes + i * think + j] += d * p.h[j]; dh[j] += d * w[a.yes + i * think + j]; }
    }
    if (l.words.length) {
      const see = this.look(p), ds = this.math.make(T * point), sum = this.math.make(point);
      for (const { slot, from, to } of l.words) for (const [weights, right] of [[a.from, from], [a.to, to]] as const) {
        const range = l[LOOP_WORDS[slot].in], z = this.pointer(p, weights, slot, range), row = weights + slot * point;
        loss -= Math.log(z[right] + 1e-9);
        for (let t = range[0]; t < range[1]; t++) {
          const d = z[t] - (t === right ? 1 : 0);
          for (let i = 0; i < point; i++) { g[row + i] += d * see[t * point + i]; ds[t * point + i] += d * w[row + i]; }
        }
      }
      for (let t = 0; t < T; t++) {
        let any = false;
        for (let i = 0; i < point; i++) { const k = t * point + i; ds[k] *= 1 - see[k] * see[k]; sum[i] += ds[k]; any ||= ds[k] !== 0; }
        if (any) this.math.push(g, w, a.see, ds, t * point, p.c, t * D, dc, t * D, point, D);
      }
      for (let i = 0; i < point; i++) g[a.seeB + i] += sum[i];
      this.math.push(g, w, a.hint, sum, 0, p.h, 0, dh, 0, point, think);
    }
    const dsaw = this.math.make(eyes * D);
    for (let i = 0; i < think; i++) { dh[i] *= 1 - p.h[i] * p.h[i]; g[a.thinkB + i] += dh[i]; }
    this.math.push(g, w, a.think, dh, 0, p.saw, 0, dsaw, 0, think, eyes * D);
    for (let e = 0; e < eyes; e++) {
      const at = new Float32Array(T); let mean = 0;
      for (let t = 0; t < T; t++) { at[t] = dot(dsaw, e * D, p.c, t * D, D); mean += at[t] * p.looks[e * T + t]; }
      for (let t = 0; t < T; t++) {
        const v = p.looks[e * T + t], d = v * (at[t] - mean);
        add(g, a.eyes + e * D, d, p.c, t * D, D); add(dc, t * D, d, w, a.eyes + e * D, D); add(dc, t * D, v, dsaw, e * D, D);
      }
    }
    this.back(a.readers[0], l.bytes, false, p.reads[0], dc, g);
    this.back(a.readers[1], l.bytes, true, p.reads[1], dc, g);
    return loss;
  }

  /** The way back through one reading mesh. */
  private back(r: Reader, bytes: Uint8Array, back: boolean, { s, g: v }: { s: Float32Array; g: Float32Array }, dc: Float32Array, g: Float32Array): void {
    const { byte, neurons, values } = this.shape, H = neurons * values, D = 2 * H, T = bytes.length, w = this.w;
    let ds = this.math.make(H), before = this.math.make(H);
    const open = this.math.make(H), dopen = this.math.make(H), da = this.math.make(3 * H);
    for (let k = T - 1; k >= 0; k--) {
      const t = back ? T - 1 - k : k, p = k * H, q = k * 3 * H, what = this.at.bytes + bytes[t] * byte, side = t * D + (back ? H : 0);
      before.fill(0); dopen.fill(0);
      for (let i = 0; i < H; i++) {
        const d = ds[i] + dc[side + i], z = v[q + i], n = v[q + 2 * H + i];
        before[i] += d * z;
        da[i] = d * (s[p + i] - n) * z * (1 - z);
        da[2 * H + i] = d * (1 - z) * (1 - n * n);
      }
      for (let j = 0; j < H; j++) open[j] = v[q + H + j] * s[p + j];
      this.math.push(g, w, r.own + 2 * H * H, da, 2 * H, open, 0, dopen, 0, H, H);
      for (let j = 0; j < H; j++) { const o = v[q + H + j]; before[j] += dopen[j] * o; da[H + j] = dopen[j] * s[p + j] * o * (1 - o); }
      this.math.push(g, w, r.own, da, 0, s, p, before, 0, 2 * H, H);
      for (let i = 0; i < 3 * H; i++) g[r.bias + i] += da[i];
      this.math.push(g, w, r.from, da, 0, w, what, g, what, 3 * H, byte);
      [ds, before] = [before, ds];
    }
  }

  /** One step of learning (Adam) with the summed `g` of `count` lessons; `g` is emptied. */
  step(g: Float32Array, count: number, o: { m: Float32Array; v: Float32Array; t: number; rate: number }): void {
    this.own(g);
    let size = 0;
    for (let i = 0; i < g.length; i++) { g[i] /= count; size += g[i] * g[i]; }
    const less = Math.min(1, 1 / (Math.sqrt(size) + 1e-9)), a = 1 - 0.9 ** o.t, b = 1 - 0.999 ** o.t;
    for (let i = 0; i < g.length; i++) {
      const x = g[i] * less;
      o.m[i] = 0.9 * o.m[i] + 0.1 * x; o.v[i] = 0.999 * o.v[i] + 0.001 * x * x;
      this.w[i] -= o.rate * (o.m[i] / a) / (Math.sqrt(o.v[i] / b) + 1e-8);
    }
    g.fill(0);
  }

  toText(about = ""): string {
    const rows: string[] = [];
    for (let i = 0; i < this.w.length; i += 256) rows.push(Array.from(this.w.subarray(i, i + 256), (x) => +x.toPrecision(3)).join(" "));
    return [
      "# NeuroClaw's own network for command loops (loop-net.ts): raw bytes in, one neuron for each command out.",
      ...(about ? [`# ${about.replace(/\s+/g, " ")}`] : []), `commands ${this.names.join(" ")}`,
      `shape ${Object.entries(this.shape).map(([k, n]) => `${k}=${n}`).join(" ")}`, `weights ${this.w.length}`, ...rows,
    ].join("\n") + "\n";
  }

  static fromText(text: string): LoopNet {
    const lines = text.split("\n").filter((l) => l && !l.startsWith("#")), head = (k: string): string => lines.find((l) => l.startsWith(`${k} `))?.slice(k.length + 1) ?? "";
    const shape = Object.fromEntries(head("shape").split(" ").map((p) => { const [k, n] = p.split("="); return [k, Number(n)]; })) as unknown as LoopNetShape;
    const w = Float32Array.from(lines.slice(3).join(" ").split(" "), Number);
    if (w.length !== Number(head("weights")) || Object.keys(SHAPE).some((k) => !(shape[k as keyof LoopNetShape] > 0)) || w.some((x) => !Number.isFinite(x))) throw new Error("the loop network's file is damaged");
    return new LoopNet({ names: head("commands").split(" "), shape, w });
  }
}

interface Pass { T: number; reads: readonly [{ s: Float32Array; g: Float32Array }, { s: Float32Array; g: Float32Array }]; c: Float32Array; looks: Float32Array; saw: Float32Array; h: Float32Array; yes: Float32Array; see: Float32Array | null }

/**
 * How sure a command's neuron has to be before it counts as a yes. At a half, the network taught on many wordings did more
 * things that were not asked than the one before it; at nine tenths it does fewer, and stops instead (docs/COMMAND_LOOPS.md).
 */
export const SURE = 0.9;

/** NeuroClaw's own network as what answers in a loop. */
export function ownBrain(net: LoopNet): LoopBrain {
  return {
    // When a command could not be done, what follows would land in the wrong place, so no neuron says yes.
    async look(view) { if (view.did.length && !view.did[view.did.length - 1].ok) return () => 0; const { yes } = net.answer(loopBytes(view)); return (c) => { const y = yes[net.names.indexOf(c)] ?? 0; return y >= SURE ? y : 0; }; },
    async write(view, command) {
      const words = net.answer(loopBytes(view)).words(command.name);
      // `type` puts words in front of the one the loop is at, so a space goes between them.
      return command.name === "type" ? { text: `${words.text} ` } : words;
    },
  };
}
