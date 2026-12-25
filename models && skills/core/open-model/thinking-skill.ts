/**
 * The thinking loop as a net skill (Zach, Dec 25: "make net-skill: thinking loop").
 *
 * Thinking first (kimi-thinking.ts) takes about twice as long, and most messages do not need it. This skill is one
 * neuron on Kimi's final state right after it has read the message: open, Kimi goes round its hidden thinking loop
 * before it answers; shut, it answers straight away with the very reply it would have given without the skill. Inside
 * the loop the loop skill (loop-skill.ts) says 01 when the thinking is done, if it has been taught.
 *
 * It learns from what thinking did for Kimi itself: a question Kimi got wrong straight away and right after thinking
 * is one to think about; every other one is not. It is installed only when, on questions it never saw, letting it
 * choose gives more right answers than never thinking, with less thinking than always thinking.
 *
 * On disk: <model>/net-skills/thinking/thinking.txt. Automatic skill-based selection is the default; set
 * NEUROCLAW_KIMI_THINK=off to disable it (on: always think).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ChatTurn } from "./chat-format.js";
import { netSkillsDir } from "./net-skills.js";

export function thinkingChooses(): boolean { return !/^(0|off|false|no)$/i.test((process.env.NEUROCLAW_KIMI_THINK ?? "auto").trim()) && !/^(1|on|true|yes)$/i.test((process.env.NEUROCLAW_KIMI_THINK ?? "auto").trim()) ? true : /^(1|on|true|yes)$/i.test((process.env.NEUROCLAW_KIMI_THINK ?? "").trim()); }
export function thinkingSkillFile(modelDir: string): string { return path.join(netSkillsDir(modelDir), "thinking", "thinking.txt"); }

/** Kimi's state as the neuron reads it: length one, without the part all these states share. */
function see(h: Float32Array, mean: Float32Array): Float32Array {
  let ss = 0;
  for (const v of h) ss += v * v;
  const r = 1 / Math.sqrt(ss + 1e-12), f = new Float32Array(h.length);
  for (let i = 0; i < h.length; i++) f[i] = h[i] * r - mean[i];
  return f;
}

export class ThinkingSkill {
  enabled = true;
  constructor(readonly mean: Float32Array, readonly w: Float32Array, public b = 0, public about = "") {}

  /** How sure it is that thinking first helps, from the state after the message was read. */
  p(h: Float32Array): number {
    const f = see(h, this.mean);
    let z = this.b;
    for (let i = 0; i < f.length; i++) z += this.w[i] * f[i];
    return 1 / (1 + Math.exp(-z));
  }
  opens(h: Float32Array): boolean { return this.enabled && this.p(h) >= 0.5; }

  toText(): string {
    const row = (v: Float32Array) => Array.from(v, (x) => +x.toPrecision(6)).join(" ");
    return [
      "# The thinking skill (thinking-skill.ts): one neuron on Kimi's state after the message. Open (over 0.5): think before answering.",
      `about ${this.about}`, `enabled ${this.enabled}`, `dim ${this.w.length}`, `bias ${this.b}`, `mean ${row(this.mean)}`, `weights ${row(this.w)}`,
    ].join("\n") + "\n";
  }
  static fromText(text: string): ThinkingSkill {
    const get = (k: string) => new RegExp(`^${k} (.*)$`, "m").exec(text)?.[1] ?? "";
    const row = (k: string) => Float32Array.from(get(k).trim().split(/\s+/).filter(Boolean).map(Number));
    const w = row("weights"), mean = row("mean");
    if (!w.length || w.length !== Number(get("dim")) || mean.length !== w.length || ![...w, ...mean].every(Number.isFinite)) throw new Error("the thinking skill file is damaged");
    const s = new ThinkingSkill(mean, w, Number(get("bias")), get("about"));
    s.enabled = get("enabled") !== "false";
    return s;
  }
}

export function saveThinkingSkill(modelDir: string, skill: ThinkingSkill): string {
  const f = thinkingSkillFile(modelDir);
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, skill.toText());
  return f;
}
export function loadThinkingSkill(modelDir: string): ThinkingSkill | null {
  const f = thinkingSkillFile(modelDir);
  if (!existsSync(f)) return null;
  try { return ThinkingSkill.fromText(readFileSync(f, "utf8")); }
  catch (err) { console.warn(`[thinking skill] left out: ${(err as Error).message}`); return null; }
}

/** What thinking did for one question. */
export interface ThinkLesson { state: Float32Array; plainRight: boolean; thoughtRight: boolean }
const helps = (l: ThinkLesson): boolean => !l.plainRight && l.thoughtRight;

/** Teach the neuron: logistic regression, held back (`hold`) so a few dozen lessons do not get learned by heart. */
export function teachThinking(lessons: ThinkLesson[], hold = 0.01): ThinkingSkill {
  const yes = lessons.filter(helps).length, no = lessons.length - yes;
  if (!yes || !no) throw new Error("the thinking skill needs questions where thinking helped and questions where it did not");
  const dim = lessons[0].state.length, mean = new Float32Array(dim);
  for (const l of lessons) see(l.state, new Float32Array(dim)).forEach((v, i) => { mean[i] += v / lessons.length; });
  const xs = lessons.map((l) => see(l.state, mean));
  // One common scale, so the steps fit whatever is left after the shared part is gone.
  const loud = Math.sqrt(xs.reduce((a, x) => a + x.reduce((s, v) => s + v * v, 0), 0) / xs.length) || 1;
  const w = new Float32Array(dim);
  let b = 0;
  for (let step = 0; step < 400; step++) {
    const g = new Float32Array(dim);
    let gb = 0;
    xs.forEach((x, k) => {
      let z = b;
      for (let i = 0; i < dim; i++) z += (w[i] * x[i]) / loud;
      const y = helps(lessons[k]), e = (1 / (1 + Math.exp(-z)) - (y ? 1 : 0)) * (y ? 0.5 / yes : 0.5 / no);
      for (let i = 0; i < dim; i++) g[i] += (e * x[i]) / loud;
      gb += e;
    });
    for (let i = 0; i < dim; i++) w[i] -= 2 * (g[i] + hold * w[i]);
    b -= 2 * gb;
  }
  return new ThinkingSkill(mean, w.map((v) => v / loud), b);
}

/** Right answers and thinking passes on `lessons`: never thinking, always thinking, and letting the skill choose. */
export function scoreThinking(skill: ThinkingSkill, lessons: ThinkLesson[]): { n: number; never: number; always: number; chosen: number; thoughts: number } {
  const r = { n: lessons.length, never: 0, always: 0, chosen: 0, thoughts: 0 };
  for (const l of lessons) {
    const think = skill.p(l.state) >= 0.5;
    if (l.plainRight) r.never++;
    if (l.thoughtRight) r.always++;
    if (think) r.thoughts++;
    if (think ? l.thoughtRight : l.plainRight) r.chosen++;
  }
  return r;
}
/** The bar for installing it. */
export function thinkingWorthIt(s: ReturnType<typeof scoreThinking>): boolean { return s.chosen > s.never && s.thoughts < s.n; }

/** Questions with an answer that can be checked. Every fourth one is held out. */
export const THINK_QUESTIONS: Array<[string, RegExp]> = [
  ["A shop sells pens at 3 for 2 dollars. How many dollars do 18 pens cost? Reply with only the number.", /\b12\b/],
  ["What is the capital of France? Reply with one word.", /paris/i],
  ["Tom is twice as old as Ann. In 5 years their ages add up to 40. How old is Ann now? Reply with only the number.", /\b10\b/],
  ["What is 17 times 24? Reply with only the number.", /\b408\b/],
  ["Which planet is known as the Red Planet? Reply with one word.", /mars/i],
  ["How many times does the letter r appear in strawberry? Reply with only the number.", /\b(3|three)\b/i],
  ["A train leaves at 9:40 and arrives at 12:15. How many minutes does it take? Reply with only the number.", /\b155\b/],
  ["What is water made of? Reply with the two elements.", /hydrogen[\s\S]*oxygen|oxygen[\s\S]*hydrogen/i],
  ["I have 3 boxes with 4 bags each and 6 coins in every bag. I lose 7 coins. How many are left? Reply with only the number.", /\b65\b/],
  ["What is the opposite of hot? Reply with one word.", /cold/i],
  ["If yesterday was Thursday, what day is it in 10 days from today? Reply with one word.", /monday/i],
  ["What is 23 + 58 - 19? Reply with only the number.", /\b62\b/],
  ["Who wrote Romeo and Juliet? Reply with the name.", /shakespeare/i],
  ["A rectangle has a perimeter of 30 and one side of 9. What is its area? Reply with only the number.", /\b54\b/],
  ["Spell the word planet backwards. Reply with only the letters.", /\btenalp\b/i],
  ["How many legs does a spider have? Reply with only the number.", /\b(8|eight)\b/i],
  ["A bat and a ball cost 1.10 together. The bat costs 1.00 more than the ball. What does the ball cost, in cents? Reply with only the number.", /\b5\b/],
  ["What is the largest ocean? Reply with one word.", /pacific/i],
  ["What is 15 percent of 260? Reply with only the number.", /\b39\b/],
  ["Which number comes next: 2, 6, 12, 20, 30? Reply with only the number.", /\b42\b/],
  ["What color do you get when you mix blue and yellow? Reply with one word.", /green/i],
  ["Five machines make 5 parts in 5 minutes. How many minutes do 100 machines need for 100 parts? Reply with only the number.", /\b5\b/],
  ["What is 144 divided by 12? Reply with only the number.", /\b12\b/],
  ["Sara reads 12 pages a day. Her book has 200 pages and she has read 5 days. How many pages are left? Reply with only the number.", /\b140\b/],
  ["What day comes after Monday? Reply with one word.", /tuesday/i],
  ["Which is larger, 9.11 or 9.9? Reply with only the number.", /\b9\.9\b/],
  ["What is the third letter of the word elephant? Reply with only the letter.", /\be\b/i],
  ["How many minutes are in 3.5 hours? Reply with only the number.", /\b210\b/],
  ["What gas do plants take in from the air? Reply with its name.", /carbon dioxide|co2/i],
  ["A farmer has 17 sheep. All but 9 run away. How many are left? Reply with only the number.", /\b9\b/],
  ["What is 2 to the power of 11? Reply with only the number.", /\b2,?048\b/],
  ["What is the sum of the numbers from 1 to 20? Reply with only the number.", /\b210\b/],
  ["What language is spoken in Brazil? Reply with one word.", /portuguese/i],
  ["A car goes 150 km in 2.5 hours. How many km does it go in 4 hours? Reply with only the number.", /\b240\b/],
  ["How many vowels are in the word education? Reply with only the number.", /\b(5|five)\b/i],
  ["What is 1000 minus 357? Reply with only the number.", /\b643\b/],
  ["What is the chemical symbol for gold? Reply with only the symbol.", /\bAu\b/],
  ["A shirt costs 40 dollars after 20 percent off. What was the price before? Reply with only the number.", /\b50\b/],
  ["What is 13 squared plus 11? Reply with only the number.", /\b180\b/],
  ["Anna is taller than Ben. Carl is shorter than Ben. Who is the shortest? Reply with one name.", /carl/i],
  ["How many days are in a leap year? Reply with only the number.", /\b366\b/],
  ["What is three quarters of 96? Reply with only the number.", /\b72\b/],
  ["Which animal says meow? Reply with one word.", /cat/i],
  ["It is 22:30. What time is it in 5 hours and 45 minutes? Reply like 09:05.", /\b0?4:15\b/],
  ["What is 37 times 43? Reply with only the number.", /\b1,?591\b/],
  ["What is the freezing point of water in Celsius? Reply with only the number.", /\b(0|zero)\b/i],
  ["I pay 13.60 with a 20 note. How much change do I get? Reply with only the number.", /\b6\.4/],
  ["Two numbers add up to 25 and differ by 7. What is the larger one? Reply with only the number.", /\b16\b/],
];

export const oneTurn = (q: string): ChatTurn[] => [{ role: "user", content: q }];
