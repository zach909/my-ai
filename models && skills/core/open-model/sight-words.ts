/**
 * The net between the eyes and the AI: it turns what the eyes see into words the AI already reads.
 *
 * Kimi K3.1 Pro's eyes (sight-eyes.ts) end in K3.1's own word space, 7168 numbers for each piece of the picture. The
 * smaller Kimi that runs here is 2048 wide and has never seen a picture. So this net reads the pieces and gives a score
 * to each word it knows ("cat", "snow", "kitchen"); the best ones go into the message (sight.ts).
 *
 * It is two small matrices: summary of the picture -> `rank` numbers -> one score a word. learnWords() finds them in one
 * go, without steps, from photos and what people wrote about them (ridge regression, then cut down to `rank`).
 */

export interface Pieces { rows: number; cols: number; words: Float32Array }

/** A picture in two rows of numbers: the average piece, and how much the pieces differ from it. */
export function summary(seen: Pieces): Float32Array {
  const n = seen.rows * seen.cols, dim = seen.words.length / n, out = new Float32Array(2 * dim);
  for (let d = 0; d < dim; d++) {
    let sum = 0, apart = 0;
    for (let i = 0; i < n; i++) sum += seen.words[i * dim + d];
    const middle = sum / n;
    for (let i = 0; i < n; i++) apart += (seen.words[i * dim + d] - middle) ** 2;
    out[d] = middle;
    out[dim + d] = Math.sqrt(apart / n);
  }
  return out;
}

export interface NamedWord { word: string; score: number }

const FORMAT = "neuroclaw-sight-words 1";
const b64 = (a: Float32Array | Int8Array): string => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");
const bytes = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, "base64"));
const floats = (s: string): Float32Array => new Float32Array(bytes(s).buffer);

/** Each row as 8-bit numbers with one scale. */
function squeezeRows(m: Float32Array, rows: number, cols: number): { q: Int8Array; scales: Float32Array } {
  const q = new Int8Array(rows * cols), scales = new Float32Array(rows);
  for (let r = 0; r < rows; r++) {
    let max = 0;
    for (let c = 0; c < cols; c++) max = Math.max(max, Math.abs(m[r * cols + c]));
    scales[r] = max / 127;
    if (max > 0) for (let c = 0; c < cols; c++) q[r * cols + c] = Math.round((m[r * cols + c] * 127) / max);
  }
  return { q, scales };
}
const widen = (q: Int8Array, scales: Float32Array, cols: number): Float32Array => Float32Array.from(q, (v, i) => v * scales[(i / cols) | 0]);

export class SightWords {
  constructor(
    readonly words: string[],
    /** How often each word is said about any photo at all: the score of a picture that shows nothing. */
    readonly usual: Float32Array,
    /** The average photo's summary, taken away first. */
    readonly middle: Float32Array,
    /** [rank][middle.length] and [words][rank]. */
    readonly read: Float32Array,
    readonly say: Float32Array,
  ) {}

  get rank(): number { return this.say.length / this.words.length; }

  scores(s: Float32Array): Float32Array {
    const { middle, read, say, rank } = this, dim = middle.length;
    if (s.length !== dim) throw new Error(`a picture of ${s.length} numbers, the net reads ${dim}`);
    const mid = new Float32Array(rank);
    for (let r = 0; r < rank; r++) { let v = 0; for (let d = 0; d < dim; d++) v += (s[d] - middle[d]) * read[r * dim + d]; mid[r] = v; }
    return Float32Array.from(this.words, (_, w) => { let v = this.usual[w]; for (let r = 0; r < rank; r++) v += mid[r] * say[w * rank + r]; return v; });
  }

  /** The words for a picture, best first: those with a score of at least `least`, and at most `most` of them. */
  name(seen: Pieces, most = 12, least = 0.2): NamedWord[] {
    const s = this.scores(summary(seen));
    return this.words.map((word, i) => ({ word, score: s[i] })).filter((w) => w.score >= least).sort((a, b) => b.score - a.score).slice(0, most);
  }

  text(): string {
    const dim = this.middle.length, read = squeezeRows(this.read, this.rank, dim), say = squeezeRows(this.say, this.words.length, this.rank);
    return [FORMAT, `size ${dim} ${this.rank}`, `words ${this.words.join(" ")}`, `usual ${b64(this.usual)}`, `middle ${b64(this.middle)}`,
      `read ${b64(read.scales)} ${b64(read.q)}`, `say ${b64(say.scales)} ${b64(say.q)}`].join("\n") + "\n";
  }

  static parse(text: string): SightWords {
    const lines = text.split("\n");
    if (lines[0] !== FORMAT) throw new Error("not a sight-words net");
    const part = new Map(lines.slice(1).filter(Boolean).map((l) => { const [k, ...v] = l.split(" "); return [k, v] as const; }));
    const get = (k: string): string[] => { const v = part.get(k); if (!v) throw new Error(`the sight-words net has no ${k}`); return v; };
    const [dim, rank] = get("size").map(Number), words = get("words");
    const mat = (k: string, rows: number, cols: number): Float32Array => {
      const [s, q] = get(k), scales = floats(s), codes = new Int8Array(bytes(q).buffer);
      if (scales.length !== rows || codes.length !== rows * cols) throw new Error(`the sight-words net's ${k} has the wrong size`);
      return widen(codes, scales, cols);
    };
    const usual = floats(get("usual")[0]), middle = floats(get("middle")[0]);
    if (usual.length !== words.length || middle.length !== dim) throw new Error("the sight-words net has the wrong size");
    return new SightWords(words, usual, middle, mat("read", rank, dim), mat("say", words.length, rank));
  }
}

// ---- learning it

/** Words that say nothing about what is in a picture. */
const SMALL = new Set(("a an the of on in at to with and is are it its that this there for by from as some two one three four five six his her their he she they him them up down out into over next near while has have having had be been being off very through " +
  "other several many each who which another front top side behind sitting sits standing stands holding holds together against around image picture photo photograph view something someone all about not no or but his what where very just back bottom left right middle different various bunch group couple pair lot lots kind like using getting made make making taking looking shown showing shows seen see set sit stand can get way it's s t").split(" "));

export const wordsOf = (caption: string): string[] => [...new Set(caption.toLowerCase().match(/[a-z]+/g) ?? [])].filter((w) => w.length > 1 && !SMALL.has(w));

export interface Lesson { summary: Float32Array; captions: string[] }
export interface LearnOptions {
  /** How strongly the net is held back from learning single photos by heart. */
  hold?: number;
  rank?: number;
  /** A word is learned when at least this many photos have it. */
  photos?: number;
}

/** What the net should say: 1 for a word at least three people used about the photo (or everyone, when fewer wrote), less for one or two. */
function targets(lessons: Lesson[], photos: number): { words: string[]; y: Float32Array } {
  const said = lessons.map((l) => {
    const n = new Map<string, number>();
    for (const c of l.captions) for (const w of wordsOf(c)) n.set(w, (n.get(w) ?? 0) + 1);
    return n;
  });
  const count = new Map<string, number>();
  for (const s of said) for (const w of s.keys()) count.set(w, (count.get(w) ?? 0) + 1);
  const words = [...count].filter(([, n]) => n >= photos).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([w]) => w);
  const at = new Map(words.map((w, i) => [w, i])), y = new Float32Array(lessons.length * words.length);
  said.forEach((s, i) => { for (const [w, n] of s) { const k = at.get(w); if (k !== undefined) y[i * words.length + k] = Math.min(1, n / Math.min(3, lessons[i].captions.length)); } });
  return { words, y };
}

/** Solves (A + hold I) X = B for a symmetric A, by its square root (Cholesky). A is [n][n], B [n][m]; both are used up. */
export function solve(A: Float64Array, n: number, hold: number, B: Float64Array, m: number): Float64Array {
  for (let i = 0; i < n; i++) A[i * n + i] += hold;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i * n + j];
      for (let k = 0; k < j; k++) s -= A[i * n + k] * A[j * n + k];
      if (i === j) { if (!(s > 0)) throw new Error("these lessons cannot be solved"); A[i * n + i] = Math.sqrt(s); } else A[i * n + j] = s / A[j * n + j];
    }
  }
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < i; k++) { const f = A[i * n + k]; if (f) for (let c = 0; c < m; c++) B[i * m + c] -= f * B[k * m + c]; }
    for (let c = 0; c < m; c++) B[i * m + c] /= A[i * n + i];
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let k = i + 1; k < n; k++) { const f = A[k * n + i]; if (f) for (let c = 0; c < m; c++) B[i * m + c] -= f * B[k * m + c]; }
    for (let c = 0; c < m; c++) B[i * m + c] /= A[i * n + i];
  }
  return B;
}

/** Makes the columns of M [n][k] stand square to each other, each of length 1. */
function square(M: Float64Array, n: number, k: number): void {
  for (let c = 0; c < k; c++) {
    for (let round = 0; round < 2; round++) for (let p = 0; p < c; p++) {
      let d = 0;
      for (let i = 0; i < n; i++) d += M[i * k + c] * M[i * k + p];
      for (let i = 0; i < n; i++) M[i * k + c] -= d * M[i * k + p];
    }
    let l = 0;
    for (let i = 0; i < n; i++) l += M[i * k + c] ** 2;
    l = Math.sqrt(l) || 1;
    for (let i = 0; i < n; i++) M[i * k + c] /= l;
  }
}

export function learnWords(lessons: Lesson[], opts: LearnOptions = {}): SightWords {
  const n = lessons.length, dim = lessons[0]?.summary.length ?? 0, half = dim / 2;
  const { words, y } = targets(lessons, opts.photos ?? 5), W = words.length;
  if (!n || !W) throw new Error("nothing to learn from: no word is said about enough photos");
  const rank = Math.min(opts.rank ?? 128, n, W);

  const middle = new Float32Array(dim), usual = new Float32Array(W);
  for (const l of lessons) for (let d = 0; d < dim; d++) middle[d] += l.summary[d] / n;
  for (let i = 0; i < n; i++) for (let w = 0; w < W; w++) usual[w] += y[i * W + w] / n;
  const x = lessons.map((l) => l.summary.map((v, d) => v - middle[d]));
  // The two halves of the summary count the same, whatever their size.
  const weight = [0, half].map((from) => { let s = 0; for (const v of x) for (let d = from; d < from + half; d++) s += v[d] * v[d]; return s > 0 ? n / s / 2 : 0; });

  // How alike each two photos are, then the answer for the lessons.
  const alike = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    const a = x[i], b = x[j];
    let lo = 0, hi = 0;
    for (let d = 0; d < half; d++) { lo += a[d] * b[d]; hi += a[half + d] * b[half + d]; }
    alike[i * n + j] = alike[j * n + i] = lo * weight[0] + hi * weight[1];
  }
  const coef = solve(alike.slice(), n, opts.hold ?? 0.3, Float64Array.from(y, (v, i) => v - usual[i % W]), W);

  // Cut down to `rank`: the directions among the words that carry the most of the lessons' own scores.
  const fit = new Float64Array(n * W);
  for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) { const f = alike[i * n + k]; for (let w = 0; w < W; w++) fit[i * W + w] += f * coef[k * W + w]; }
  const dirs = new Float64Array(W * rank);
  let seed = 1;
  for (let i = 0; i < dirs.length; i++) { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; dirs[i] = seed / 0x7fffffff - 0.5; }
  square(dirs, W, rank);
  for (let round = 0; round < (rank === W ? 1 : 12); round++) {
    const up = new Float64Array(n * rank), next = new Float64Array(W * rank);
    for (let i = 0; i < n; i++) for (let w = 0; w < W; w++) { const f = fit[i * W + w]; for (let r = 0; r < rank; r++) up[i * rank + r] += f * dirs[w * rank + r]; }
    for (let i = 0; i < n; i++) for (let w = 0; w < W; w++) { const f = fit[i * W + w]; for (let r = 0; r < rank; r++) next[w * rank + r] += f * up[i * rank + r]; }
    dirs.set(next);
    square(dirs, W, rank);
  }
  const read = new Float32Array(rank * dim);
  for (let k = 0; k < n; k++) for (let r = 0; r < rank; r++) {
    let f = 0;
    for (let w = 0; w < W; w++) f += coef[k * W + w] * dirs[w * rank + r];
    const v = x[k];
    for (let d = 0; d < dim; d++) read[r * dim + d] += f * v[d] * weight[d < half ? 0 : 1];
  }
  return new SightWords(words, usual, middle, read, Float32Array.from(dirs));
}
