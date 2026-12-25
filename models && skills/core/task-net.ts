/**
 * The task net: the prompt optimizer as a small network. It reads one sentence a person said and answers with yes/no
 * neurons: is a job left open here, and is it one to research, draft, check, build or plan. For a job, `writeTask` then
 * turns the sentence into a clear prompt for the AI, starting from the clean-up in prompt-optimizer.ts.
 *
 *   "ugh I still need to figure out which bike to get"
 *     -> job, research
 *     -> "Research this for me: which bike to get. Look it up, compare ... What I said: "I still need to ..." ..."
 *
 * The input is the raw bytes of the sentence hashed in overlapping runs of three, five and seven (no words, no tokenizer), like the forever
 * guesser (forever-guess.ts) and the autonomy watcher. One hidden layer, six yes/no neurons, trained on this computer
 * from TASK_SEED and from what the owner accepts and dismisses. It costs well under a millisecond a sentence and never
 * touches the big model, so it can run in the background all the time (interface/workbench/task-maker.ts).
 *
 * It is a guess. What it makes is only a suggestion on the task list, quoted from the person's own words; nothing is
 * added to what they asked for beyond how to go about it.
 *
 * Pure: no file or network access.
 */
import { optimizePrompt } from "./prompt-optimizer.js";
import { JOB_KINDS, TASK_SEED, type JobKind, type Label } from "./task-net-data.js";

export { JOB_KINDS, type JobKind, type Label };

export const TASK_DIM = 8192;
export const TASK_HIDDEN = 24;
/** The "is a job left open" neuron has to be at least this sure. High on purpose: a wrong suggestion costs attention. */
export const JOB_SURE = 0.8;
/** The sentence as the net reads it: tidied, lower case, numbers as 0, padded so its first and last bytes count. */
function netText(s: string): string {
  return `^ ${s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\d+/g, "0").replace(/\s+/g, " ").trim().slice(0, 400)} $`;
}

/** Byte runs of three, five and seven hashed into TASK_DIM buckets; the first 24 also count on their own, since how a sentence starts says most. */
export function taskFeatures(s: string): Map<number, number> {
  const b = Buffer.from(netText(s), "utf8");
  const f = new Map<number, number>();
  const put = (h: number) => { const k = (Math.imul(h ^ (h >>> 15), 2654435761) >>> 0) % TASK_DIM; f.set(k, (f.get(k) ?? 0) + 1); };
  for (const n of [3, 5, 7]) {
    for (let i = 0; i + n <= b.length; i++) {
      let h = n;
      for (let j = 0; j < n; j++) h = (Math.imul(h, 31) + b[i + j]) >>> 0;
      put(h);
      if (i < 24) put((h + 0x9e3779b9) >>> 0);
    }
  }
  const norm = Math.sqrt([...f.values()].reduce((a, v) => a + v * v, 0)) || 1;
  for (const [k, v] of f) f.set(k, v / norm);
  return f;
}

export interface NetGuess<K extends string> { job: boolean; kind: K; /** How sure it is that a job is left open, 0 to 1. */ p: number }
export type JobGuess = NetGuess<JobKind>;
export type NetLesson<K extends string> = [text: string, label: K | "none", weight?: number];
export type Lesson = NetLesson<JobKind>;

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-z));

/** One yes/no neuron for "is a job left open", and one for each kind of job. The task net's, and the prompt net's (prompt-net.ts). */
export class SentenceNet<K extends string> {
  private readonly w1: Float64Array[];
  private readonly b1 = new Float64Array(TASK_HIDDEN);
  private readonly w2: Float64Array[];
  private readonly b2: Float64Array;
  private readonly outs: number;

  constructor(readonly kinds: readonly K[], seed = 0x7a5c, private readonly sure = JOB_SURE) {
    this.outs = 1 + kinds.length;
    this.b2 = new Float64Array(this.outs);
    // A fixed seed: the same lessons give the same net everywhere.
    let s = seed >>> 0;
    const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return (s / 0x100000000 - 0.5) * 0.3; };
    this.w1 = Array.from({ length: TASK_HIDDEN }, () => Float64Array.from({ length: TASK_DIM }, rnd));
    this.w2 = Array.from({ length: this.outs }, () => Float64Array.from({ length: TASK_HIDDEN }, rnd));
  }

  private forward(f: Map<number, number>): { h: Float64Array; y: Float64Array } {
    const h = new Float64Array(TASK_HIDDEN), y = new Float64Array(this.outs);
    for (let j = 0; j < TASK_HIDDEN; j++) { let z = this.b1[j]; const row = this.w1[j]; for (const [k, v] of f) z += row[k] * v; h[j] = Math.tanh(z); }
    for (let o = 0; o < this.outs; o++) { let z = this.b2[o]; for (let j = 0; j < TASK_HIDDEN; j++) z += this.w2[o][j] * h[j]; y[o] = sigmoid(z); }
    return { h, y };
  }

  private step(f: Map<number, number>, label: K | "none", rate: number): void {
    const { h, y } = this.forward(f);
    const g = new Float64Array(this.outs);
    g[0] = y[0] - (label === "none" ? 0 : 1);
    // The kind neurons learn only from jobs: "none" says nothing about which kind it would have been.
    if (label !== "none") this.kinds.forEach((k, i) => { g[i + 1] = y[i + 1] - (k === label ? 1 : 0); });
    for (let j = 0; j < TASK_HIDDEN; j++) {
      let back = 0;
      for (let o = 0; o < this.outs; o++) back += g[o] * this.w2[o][j];
      const gh = back * (1 - h[j] * h[j]);
      for (let o = 0; o < this.outs; o++) this.w2[o][j] -= rate * g[o] * h[j];
      this.b1[j] -= rate * gh;
      const row = this.w1[j];
      for (const [k, v] of f) row[k] -= rate * gh * v;
    }
    for (let o = 0; o < this.outs; o++) this.b2[o] -= rate * g[o];
  }

  guess(text: string): NetGuess<K> {
    // A question is answered right there; it leaves nothing open.
    if (/\?\s*$/.test(text)) return { job: false, kind: this.kinds[0], p: 0 };
    const { y } = this.forward(taskFeatures(text));
    let best = 0;
    for (let i = 1; i < this.kinds.length; i++) if (y[i + 1] > y[best + 1]) best = i;
    return { job: y[0] >= this.sure, kind: this.kinds[best], p: y[0] };
  }

  /** How many of these it gets right: job or not, and the kind of job. */
  right(items: ReadonlyArray<readonly [string, K | "none", number?]>): number {
    return items.filter(([t, l]) => { const g = this.guess(t); return l === "none" ? !g.job : g.job && g.kind === l; }).length;
  }

  /** Learns these lessons. Gives way to other work every 40 sentences, so a running server never stalls on it. */
  async train(lessons: ReadonlyArray<NetLesson<K>>, rounds = 25): Promise<this> {
    const items = lessons.map(([t, l, w]) => ({ f: taskFeatures(t), l, w: w ?? 1 }));
    const order = items.map((_, i) => i);
    let s = 0x2545f491;
    for (let e = 0; e < rounds; e++) {
      for (let i = order.length - 1; i > 0; i--) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; const j = s % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
      const rate = 0.4 * (1 - e / (rounds + 5));
      for (let n = 0; n < order.length; n++) {
        const it = items[order[n]];
        for (let r = 0; r < it.w; r++) this.step(it.f, it.l, rate);
        if (n % 40 === 39) await new Promise<void>((done) => setImmediate(done));
      }
    }
    return this;
  }
}

export class TaskNet extends SentenceNet<JobKind> {
  constructor(seed?: number) { super(JOB_KINDS, seed); }
  /** A net trained on the seed and these extra lessons. */
  static trained(extra: Lesson[] = [], rounds = 25): Promise<TaskNet> {
    return new TaskNet().train([...TASK_SEED as Lesson[], ...extra], rounds);
  }
}

// ── from a message to a task ──

/** The sentences of a message that a person said themselves: code, quotes, links and very long pastes are left out. */
export function sentencesOf(message: string): string[] {
  const prose = String(message ?? "").replace(/(```|~~~)[^]*?(\1|$)/g, "\n").replace(/^\s*>.*$/gm, "").replace(/^(?: {4,}|\t).*$/gm, "");
  if (prose.length > 6000) return []; // a pasted document, not someone talking
  return prose.split(/(?<=[.!?])\s+|\n+/).map((s) => s.replace(/^\s*[-*\u2022]\s+/, "").replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= 10 && s.length <= 300 && /[a-z]{3}/i.test(s) && !/https?:\/\//i.test(s));
}

/** The way into the job, taken off so that the job itself is left ("I still need to figure out X" -> "X"). */
const LEAD = /^(?:(?:and|but|also|so|oh|ugh|btw|by the way|anyway|then|maybe|later|someday|eventually|tomorrow|tonight|at some point|one of these days|one day|next week|this week)[, ]+)*(?:todo:?\s+|remind me (?:to|about)\s+|don't let me forget\s+|(?:(?:i|we)(?:'ve|'d| have)?\s+)?(?:(?:still|really|also|just|probably|definitely|never|been)\s+)*(?:need to|have to|got to|gotta|should|want to|would like to|like to|must|keep meaning to|keep forgetting to|wondering|got around to)\s+(?:(?:still|really|probably|also|just)\s+)*)/i;
const VERBS: Record<JobKind, RegExp> = {
  research: /^(?:get around to )?(?:find(?:ing)? out|figur(?:e|ed|ing) out|look(?:ing)? into|look(?:ing)? up|research(?:ing)?|learn(?: about)?|read(?: up)?(?: about| on)?|know|understand|compare)\s+/i,
  draft: /$^/, check: /^(?:double[- ]check|check|verify|confirm|make sure)(?: that| if| whether)?\s+/i, build: /$^/, plan: /^plan\s+/i,
};

/** The job on its own, in the person's words; the whole sentence when taking the lead-in off would leave too little. */
export function coreOf(sentence: string, kind: JobKind): string {
  const tidy = optimizePrompt(sentence).text.trim().replace(/[.!?\s]+$/, "");
  const noLead = tidy.replace(LEAD, "");
  if (noLead === tidy) return tidy;
  const core = noLead.replace(VERBS[kind], "").trim();
  return (core.match(/\S+/g) ?? []).length >= 2 ? core : tidy;
}

const HOW: Record<JobKind, { ask: string; how: string }> = {
  research: { ask: "Research this for me", how: "Look it up, compare what you find, and give me a short answer that says where each fact came from." },
  draft: { ask: "Write a first draft of this for me", how: "Use what you know about me and what I said. Leave a clear gap where you are missing a fact instead of making one up." },
  check: { ask: "Check this for me", how: "Really look instead of guessing, then tell me what you checked and what you found. If something is wrong, propose the fix." },
  build: { ask: "Work on this for me", how: "Find out how things are now first, do the smallest version that works, try it, and tell me what is left." },
  plan: { ask: "Plan this for me", how: "Give me a few short steps, first things first, and list what you need to know from me." },
};
const POINTS_BACK = /\b(it|this|that|them|these|those|there)\b/i;

export interface WrittenTask { title: string; text: string; kind: JobKind }

/**
 * The prompt the AI gets. The ask is the person's own words; the rest only says how to go about it. When the sentence
 * points at something said before ("fix it later"), what was said before is quoted, so the task makes sense on its own.
 */
export function writeTask(sentence: string, kind: JobKind, before = ""): WrittenTask {
  const core = coreOf(sentence, kind);
  const { ask, how } = HOW[kind];
  const said = JSON.stringify(sentence.replace(/\s+/g, " ").trim().slice(0, 300));
  const earlier = POINTS_BACK.test(core) && before.trim() ? ` Just before that I said: ${JSON.stringify(before.replace(/\s+/g, " ").trim().slice(0, 240))}.` : "";
  return {
    kind, title: `${ask.replace(/ this for me$| of this for me$| for me$/, "")}: ${core}`.slice(0, 120),
    text: `${ask}: ${core}. ${how} What I said: ${said}.${earlier} Ask me before changing or sending anything.`,
  };
}
