/**
 * The voice net skill: a small neural network that knows a handful of short phrases in one person's voice.
 *
 * It is not speech to text (AGENTS.md: no Whisper, no recogniser). It cannot write down words nobody taught it. It learns the
 * phrases it is taught, from a few recordings of each, and answers one question about a sound: which of my phrases was
 * that, or none of them? "Hey assistant" opening the popup is one of those phrases.
 *
 *   Segmenter    microphone samples in, whole utterances out (a sound with quiet on both sides, 0.2 to 2.5 s)
 *   soundPrint   an utterance as a picture: loudness in 24 pitch bands every 10 ms (own FFT). This is what is kept;
 *                the recording itself is not, and speech cannot be played back from it.
 *   train        a two-layer network, taught on stretched, shifted and noisy copies of the recordings. One output is
 *                "none of these", taught on scrambled, reversed and half phrases and on sounds the person marked wrong.
 *   recognise    the network names a phrase, and a second check must agree: the sound has to be about as close to one of
 *                that phrase's own recordings as those recordings are to each other. A network alone is happy to be
 *                sure about sounds it never met; the check is what keeps the television from opening the popup.
 *
 * Pure functions and one small class, no files, no microphone. Nothing third-party.
 */

export const SAMPLE_RATE = 16_000;
const FRAME = 400; const HOP = 160; const FFT = 512;
const BANDS = 24;
/** The utterance squeezed or stretched to this many steps before the network reads it. */
const STEPS = 20;
const INPUTS = STEPS * BANDS + 1;
const HIDDEN = 32;
/** Recordings a phrase needs before the network is taught it. */
export const MIN_RECORDINGS = 3;
export const MAX_RECORDINGS = 8;
/** How sure the network has to be. */
const SURE = 0.75;

/** One row of BANDS numbers per 10 ms. */
export type SoundPrint = number[][];
export interface VoicePhrase { id: string; prints: SoundPrint[] }
export interface VoiceNet { ids: string[]; inputs: number; hidden: number; w1: number[]; b1: number[]; w2: number[]; b2: number[]; /** Per phrase: how far a sound may be from the closest recording. */ reach: number[] }
export interface Heard { id: string | null; confidence: number }

/** Small repeatable random numbers, so the same recordings always teach the same network. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ── Sound to picture ─────────────────────────────────────────────────────────

const HANN = Float64Array.from({ length: FRAME }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1)));

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; const u = im[i]; im[i] = im[j]; im[j] = u; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let k = 0; k < len / 2; k++) {
      const c = Math.cos(ang * k); const s = Math.sin(ang * k);
      for (let i = k; i < n; i += len) {
        const j = i + len / 2;
        const xr = re[j] * c - im[j] * s; const xi = re[j] * s + im[j] * c;
        re[j] = re[i] - xr; im[j] = im[i] - xi; re[i] += xr; im[i] += xi;
      }
    }
  }
}

const mel = (hz: number): number => 2595 * Math.log10(1 + hz / 700);
const unmel = (m: number): number => 700 * (10 ** (m / 2595) - 1);
/** Triangular pitch bands from 100 to 7000 Hz, spaced as hearing spaces them. */
const BAND_EDGES = Array.from({ length: BANDS + 2 }, (_, i) => (unmel(mel(100) + ((mel(7000) - mel(100)) * i) / (BANDS + 1)) * FFT) / SAMPLE_RATE);

/** The picture of one utterance (samples from -1 to 1). Its own average level is taken out, so loud and quiet look alike. */
export function soundPrint(samples: Float32Array): SoundPrint {
  const rows: SoundPrint = [];
  const re = new Float64Array(FFT); const im = new Float64Array(FFT);
  for (let at = 0; at + FRAME <= samples.length; at += HOP) {
    re.fill(0); im.fill(0);
    for (let i = 0; i < FRAME; i++) re[i] = (samples[at + i] - 0.95 * (at + i > 0 ? samples[at + i - 1] : 0)) * HANN[i];
    fft(re, im);
    const row: number[] = [];
    for (let b = 0; b < BANDS; b++) {
      const lo = BAND_EDGES[b]; const mid = BAND_EDGES[b + 1]; const hi = BAND_EDGES[b + 2];
      let e = 0;
      for (let k = Math.max(1, Math.floor(lo)); k <= Math.ceil(hi); k++) {
        const w = k < mid ? (k - lo) / (mid - lo) : (hi - k) / (hi - mid);
        if (w > 0) e += w * (re[k] * re[k] + im[k] * im[k]);
      }
      row.push(Math.log(e + 1e-7));
    }
    rows.push(row);
  }
  return level(rows);
}

/** Cuts the quietest part off at a floor below the loudest, then centres and scales the whole picture. */
function level(rows: SoundPrint): SoundPrint {
  let top = -Infinity;
  for (const r of rows) for (const v of r) if (v > top) top = v;
  let sum = 0; let n = 0;
  const cut = rows.map(r => r.map(v => { const x = Math.max(v, top - 9); sum += x; n++; return x; }));
  const mean = sum / Math.max(1, n);
  return cut.map(r => r.map(v => Math.round(((v - mean) / 2.5) * 1000) / 1000));
}

// ── Finding utterances in a stream ───────────────────────────────────────────

/** Feed it microphone samples; it calls back with each finished utterance. */
export class Segmenter {
  private rest = new Float32Array(0);
  private floor = -1;
  private before: Float32Array[] = [];
  private open: Float32Array[] | null = null;
  private loud = 0; private quiet = 0;
  /** How far the loudest sound since the last look stood out from the room, 0 to 1. Nothing but talk-like sound counts. */
  peak = 0;

  constructor(private readonly onUtterance: (samples: Float32Array) => void) {}

  push(chunk: Float32Array): void {
    const all = new Float32Array(this.rest.length + chunk.length);
    all.set(this.rest); all.set(chunk, this.rest.length);
    let at = 0;
    for (; at + HOP <= all.length; at += HOP) this.tick(all.slice(at, at + HOP));
    this.rest = all.slice(at);
  }

  private tick(part: Float32Array): void {
    let e = 0;
    for (const v of part) e += v * v;
    const db = 10 * Math.log10(e / HOP + 1e-9);
    // The room's own level: down at once, up slowly (about 3 dB a second), so a fan does not count as speech for long.
    this.floor = this.floor === -1 ? Math.min(db, -30) : db < this.floor ? this.floor * 0.7 + db * 0.3 : this.floor + 0.03;
    const isLoud = db > Math.max(this.floor + 9, -62);
    if (isLoud && (this.open || this.loud >= 3)) this.peak = Math.max(this.peak, Math.min(1, 0.3 + (db - this.floor - 9) / 40));
    if (!this.open) {
      this.before.push(part);
      if (this.before.length > 14) this.before.shift();
      this.loud = isLoud ? this.loud + 1 : 0;
      if (this.loud >= 4) { this.open = this.before; this.before = []; this.quiet = 0; this.loud = 0; }
      return;
    }
    this.open.push(part);
    this.quiet = isLoud ? 0 : this.quiet + 1;
    if (this.quiet < 40) { if (this.open.length > 1500) this.open.splice(0, 750); return; }
    const parts = this.open.slice(0, this.open.length - 32);
    this.open = null; this.quiet = 0;
    if (parts.length < 20 || parts.length > 250) return; // a click, or talk that was not one short phrase
    const out = new Float32Array(parts.length * HOP);
    parts.forEach((p, i) => out.set(p, i * HOP));
    this.onUtterance(out);
  }
}

// ── The network ──────────────────────────────────────────────────────────────

/** `rows` read at `n` evenly spread moments. */
function resample(rows: SoundPrint, n: number, path: (t: number) => number = t => t): SoundPrint {
  const last = rows.length - 1;
  return Array.from({ length: n }, (_, i) => {
    const x = Math.min(last, Math.max(0, path(n === 1 ? 0 : i / (n - 1)) * last));
    const a = Math.floor(x); const f = x - a; const p = rows[a]; const q = rows[Math.min(last, a + 1)];
    return p.map((v, b) => v * (1 - f) + q[b] * f);
  });
}

function inputOf(rows: SoundPrint): Float64Array {
  const x = new Float64Array(INPUTS);
  resample(rows, STEPS).forEach((r, i) => r.forEach((v, b) => { x[i * BANDS + b] = v; }));
  x[INPUTS - 1] = Math.log(Math.max(1, rows.length) / 60);
  return x;
}

/** The same phrase as if said again: other speed, uneven pace, slightly other voice, some noise. */
function sayAgain(rows: SoundPrint, r: () => number): SoundPrint {
  const speed = 0.82 + r() * 0.4; const bend = (r() - 0.5) * 0.16; const from = r() * 0.05; const to = 1 - r() * 0.05;
  const shift = (r() - 0.5) * 1.6; const tilt = (r() - 0.5) * 0.4; const noise = r() * 0.18; const gain = (r() - 0.5) * 0.2;
  const warped = resample(rows, Math.max(8, Math.round(rows.length * speed)), t => from + (to - from) * (t + bend * Math.sin(Math.PI * t)));
  return warped.map(row => row.map((_, b) => {
    const x = Math.min(BANDS - 1, Math.max(0, b + shift)); const a = Math.floor(x); const f = x - a;
    return row[a] * (1 - f) + row[Math.min(BANDS - 1, a + 1)] * f + tilt * (b / BANDS - 0.5) + gain + (r() + r() - 1) * noise;
  }));
}

/** Something that is made of the same sounds but is none of the phrases. */
function notAPhrase(prints: SoundPrint[], r: () => number): SoundPrint {
  const pick = () => prints[Math.floor(r() * prints.length)];
  const a = pick(); const b = pick(); const half = (p: SoundPrint) => Math.max(4, Math.floor(p.length * (0.35 + r() * 0.2)));
  switch (Math.floor(r() * 6)) {
    case 0: return [...a].reverse();
    case 1: return a.slice(0, half(a));
    case 2: return a.slice(-half(a));
    case 3: return [...a.slice(half(a)), ...a.slice(0, half(a))];
    case 4: return [...a.slice(-half(a)), ...b.slice(0, half(b)), ...a.slice(0, half(a))];
    default: { // any sound: smooth random bands
      const n = 20 + Math.floor(r() * 90); const w = Array.from({ length: 4 }, () => [r() * 6, r() * 6, r() * 6.28]);
      return Array.from({ length: n }, (_, i) => Array.from({ length: BANDS }, (_, k) => w.reduce((s, [u, v, p]) => s + 0.5 * Math.sin((u * i) / n * 6.28 + (v * k) / BANDS * 6.28 + p), 0)));
    }
  }
}

/** How different two sounds are once the pace is lined up (dynamic time warping), per step. */
export function distance(a: SoundPrint, b: SoundPrint): number {
  const n = a.length; const m = b.length;
  if (!n || !m || n > m * 2.2 || m > n * 2.2) return Infinity;
  let prev = new Float64Array(m + 1).fill(Infinity); prev[0] = 0;
  const wide = Math.max(Math.abs(n - m) + 5, Math.ceil(Math.max(n, m) * 0.25));
  for (let i = 1; i <= n; i++) {
    const cur = new Float64Array(m + 1).fill(Infinity);
    const mid = Math.round((i * m) / n);
    for (let j = Math.max(1, mid - wide); j <= Math.min(m, mid + wide); j++) {
      let d = 0;
      for (let k = 0; k < BANDS; k++) { const x = a[i - 1][k] - b[j - 1][k]; d += x * x; }
      cur[j] = Math.sqrt(d / BANDS) + Math.min(prev[j], cur[j - 1], prev[j - 1]);
    }
    prev = cur;
  }
  return prev[m] / Math.max(n, m);
}

function run(net: VoiceNet, x: Float64Array, h: Float64Array): Float64Array {
  for (let j = 0; j < net.hidden; j++) {
    let s = net.b1[j]; const o = j * net.inputs;
    for (let i = 0; i < net.inputs; i++) s += net.w1[o + i] * x[i];
    h[j] = Math.tanh(s);
  }
  const out = new Float64Array(net.b2.length);
  let top = -Infinity;
  for (let k = 0; k < out.length; k++) {
    let s = net.b2[k]; const o = k * net.hidden;
    for (let j = 0; j < net.hidden; j++) s += net.w2[o + j] * h[j];
    out[k] = s; if (s > top) top = s;
  }
  let sum = 0;
  for (let k = 0; k < out.length; k++) { out[k] = Math.exp(out[k] - top); sum += out[k]; }
  for (let k = 0; k < out.length; k++) out[k] /= sum;
  return out;
}

/**
 * Teaches a new network every phrase that has enough recordings. Null when there is none. `others` are sounds that must
 * not count as any phrase. Gives the event loop a turn now and then, so the app stays responsive while it learns.
 */
export async function train(phrases: VoicePhrase[], others: SoundPrint[] = []): Promise<VoiceNet | null> {
  const known = phrases.filter(p => p.prints.length >= MIN_RECORDINGS);
  if (!known.length) return null;
  const r = random(20261223);
  const all = known.flatMap(p => p.prints);
  const examples: Array<{ x: Float64Array; y: number }> = [];
  known.forEach((p, y) => { for (let i = 0; i < 90; i++) examples.push({ x: inputOf(sayAgain(p.prints[i % p.prints.length], r)), y }); });
  const none = known.length;
  for (let i = 0; i < 150 + 50 * known.length; i++) examples.push({ x: inputOf(sayAgain(notAPhrase(all, r), r)), y: none });
  for (const o of others) for (let i = 0; i < 12; i++) examples.push({ x: inputOf(sayAgain(o, r)), y: none });

  const outs = known.length + 1;
  const init = (n: number, s: number) => Array.from({ length: n }, () => (r() - 0.5) * 2 * s);
  const net: VoiceNet = { ids: known.map(p => p.id), inputs: INPUTS, hidden: HIDDEN, w1: init(INPUTS * HIDDEN, 0.05), b1: init(HIDDEN, 0.05), w2: init(HIDDEN * outs, 0.2), b2: init(outs, 0.01), reach: [] };
  const h = new Float64Array(HIDDEN); const g = new Float64Array(HIDDEN);
  const passes = 14;
  let done = 0;
  for (let pass = 0; pass < passes; pass++) {
    for (let i = examples.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = examples[i]; examples[i] = examples[j]; examples[j] = t; }
    const rate = 0.012 * (1 - pass / passes) + 0.001;
    for (const { x, y } of examples) {
      const p = run(net, x, h);
      g.fill(0);
      for (let k = 0; k < outs; k++) {
        const e = p[k] - (k === y ? 1 : 0); const o = k * HIDDEN;
        for (let j = 0; j < HIDDEN; j++) { g[j] += e * net.w2[o + j]; net.w2[o + j] -= rate * e * h[j]; }
        net.b2[k] -= rate * e;
      }
      for (let j = 0; j < HIDDEN; j++) {
        const e = rate * g[j] * (1 - h[j] * h[j]); const o = j * INPUTS;
        if (Math.abs(e) < 1e-9) continue;
        for (let i = 0; i < INPUTS; i++) net.w1[o + i] -= e * x[i];
        net.b1[j] -= e;
      }
      if (++done % 200 === 0) await new Promise<void>(res => { setImmediate(res); });
    }
  }
  // How far apart the person's own recordings of a phrase are, with some room: a sound further than that is not it.
  net.reach = known.map(p => {
    const nearest = p.prints.map((a, i) => Math.min(...p.prints.filter((_, j) => j !== i).map(b => distance(a, b)))).filter(Number.isFinite);
    return Math.min(0.75, Math.max(0.2, ...nearest) * 1.35);
  });
  const round = (v: number) => Math.round(v * 1e5) / 1e5;
  net.w1 = net.w1.map(round); net.b1 = net.b1.map(round); net.w2 = net.w2.map(round); net.b2 = net.b2.map(round);
  return net;
}

/** Which phrase a sound is, or null. `others`: sounds the person marked as not a phrase. */
export function recognise(net: VoiceNet, phrases: VoicePhrase[], print: SoundPrint, others: SoundPrint[] = []): Heard {
  if (print.length < 8) return { id: null, confidence: 0 };
  const p = run(net, inputOf(print), new Float64Array(net.hidden));
  let best = 0;
  for (let k = 1; k < p.length; k++) if (p[k] > p[best]) best = k;
  const confidence = Math.round(p[best] * 100) / 100;
  if (best === net.ids.length || p[best] < SURE) return { id: null, confidence };
  const near = (id: string) => Math.min(Infinity, ...(phrases.find(x => x.id === id)?.prints ?? []).map(x => distance(x, print)));
  const mine = near(net.ids[best]);
  if (mine > net.reach[best]) return { id: null, confidence };
  // Closer to another phrase's recordings than to its own: the two checks disagree, so it is neither.
  if (net.ids.some((id, k) => k !== best && near(id) < mine)) return { id: null, confidence };
  if (others.some(o => distance(o, print) < mine)) return { id: null, confidence };
  return { id: net.ids[best], confidence };
}
