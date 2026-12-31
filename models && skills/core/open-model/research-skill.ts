/**
 * The research skill: a net skill that knows when to look something up
 * (Zach, Dec 16: "Make research net-skill").
 *
 * The researcher (../researcher.ts) already investigates a question like a
 * scientist: it gathers what memory and, when allowed, the owner's SearXNG
 * say, puts rival answers on trial on held-out evidence, and writes up what
 * held, with sources. What it did not have is a place inside the AI: nothing
 * in Kimi decided "I don't have this, I should look it up", so research only
 * ran when someone typed "investigate ...".
 *
 * This skill is that decision. It is a plain network neuron on Kimi's own
 * state after Kimi has read the question (the same final state the word table
 * reads), like the loop skill:
 *
 *   p(look it up) = 1 / (1 + e^-(bias + weights . state/rms(state)))
 *
 * Idle until it is needed: for a greeting, a poem, a sum or the capital of
 * France it stays shut and Kimi answers on its own. When it opens, the
 * researcher runs on the question, and what it found (answer, the statements
 * that held up, and numbered sources) goes to Kimi as a note before it
 * answers, so Kimi answers from the findings and cites them. With
 * NEUROCLAW_RESEARCH_GROW=on the findings that held up also grow a net skill
 * of their own (net-skills.ts makeSkillFromNotes, installed only if it answers
 * held-out questions better), so what it looked up becomes part of the AI.
 *
 * Its weights are text a person can open: net-skills/research/research.txt.
 * It is taught on Kimi's states for questions that need looking up (news,
 * prices, schedules, the latest version, figures about one particular thing,
 * "find me sources") and ones Kimi can answer itself (talk, writing, maths,
 * code, common knowledge, advice), and checked on a held-out set written on
 * different subjects. The same data also trains a plain bag-of-words neuron,
 * so the report says whether reading Kimi's state beats reading the words.
 *
 * Off unless NEUROCLAW_RESEARCH_SKILL=on: every opening costs a research run
 * (seconds to minutes, and web searches when the owner allows them), and it
 * has not been measured whether Kimi's answers get better with the findings.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { netSkillsDir } from "./net-skills.js";
import { aiSkillOn } from "../ai-skill-switch.js";
import type { ChatTurn } from "./chat-format.js";
import { keyTerms } from "../researcher.js";

export function researchSkillOn(): boolean { return /^(1|on|true|yes)$/i.test(process.env.NEUROCLAW_RESEARCH_SKILL ?? "") && aiSkillOn("research"); }
export function researchGrowOn(): boolean { return /^(1|on|true|yes)$/i.test(process.env.NEUROCLAW_RESEARCH_GROW ?? ""); }
export function researchSkillFile(modelDir: string): string { return path.join(netSkillsDir(modelDir), "research", "research.txt"); }

/** Which of Kimi's states it reads: the one after the whole question ("last"), or the average over the question ("mean"). */
export type ReadAt = "last" | "mean";

function unit(h: Float32Array): Float32Array {
  let ss = 0;
  for (const v of h) ss += v * v;
  const r = 1 / Math.sqrt(ss / h.length + 1e-6), f = new Float32Array(h.length);
  for (let i = 0; i < h.length; i++) f[i] = h[i] * r;
  return f;
}

/** The skill's input from Kimi's states over the question prompt. `from` = first state of the question itself. */
export function researchFeatures(states: Float32Array[], at: ReadAt, from = 0): Float32Array {
  if (!states.length) throw new Error("no states");
  if (at === "last") return unit(states[states.length - 1]);
  const dim = states[0].length, sum = new Float32Array(dim);
  const part = states.slice(Math.min(from, states.length - 1));
  for (const s of part) { const u = unit(s); for (let i = 0; i < dim; i++) sum[i] += u[i]; }
  for (let i = 0; i < dim; i++) sum[i] /= part.length;
  return unit(sum);
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
function dot(w: Float32Array, b: number, f: Float32Array): number { let z = b; for (let i = 0; i < f.length; i++) z += w[i] * f[i]; return z; }

export class ResearchSkill {
  constructor(readonly w: Float32Array, public b = 0, public at: ReadAt = "last", public threshold = 0.5) {}

  /** How sure it is that this question needs looking up. */
  p(states: Float32Array[], from = 0): number { return sigmoid(dot(this.w, this.b, researchFeatures(states, this.at, from))); }
  fires(states: Float32Array[], from = 0): boolean { return this.p(states, from) >= this.threshold; }

  toText(about = ""): string {
    return [
      "# The research skill (research-skill.ts): one neuron on Kimi's state after reading the question.",
      "# p(look it up) = 1 / (1 + e^-(bias + weights . state/rms(state))); opens at p >= threshold, then the researcher runs.",
      about ? `# ${about.replace(/\n/g, " ")}` : "",
      `dim ${this.w.length}`, `read-at ${this.at}`, `bias ${this.b}`, `threshold ${this.threshold}`,
      `weights ${Array.from(this.w, (v) => +v.toPrecision(6)).join(" ")}`,
    ].filter(Boolean).join("\n") + "\n";
  }
  static fromText(text: string): ResearchSkill {
    const get = (k: string) => new RegExp(`^${k} (.*)$`, "m").exec(text)?.[1];
    const w = Float32Array.from((get("weights") ?? "").trim().split(/\s+/).filter(Boolean).map(Number));
    if (!w.length || w.length !== Number(get("dim"))) throw new Error("the research skill file is damaged");
    return new ResearchSkill(w, Number(get("bias") ?? 0), get("read-at") === "mean" ? "mean" : "last", Number(get("threshold") ?? 0.5));
  }
}

export function saveResearchSkill(modelDir: string, skill: ResearchSkill, about = ""): string {
  const f = researchSkillFile(modelDir);
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, skill.toText(about));
  return f;
}

/**
 * The skill as taught in this repo on the real Moonlight 16B (kimi-research-skill.yml, Dec 16): used for that model
 * until one is taught on the computer itself. A Kimi of another size has none until it is taught.
 */
export function taughtResearchFile(modelDir: string): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const id = path.basename(modelDir);
  for (const dir of [path.join(here, "taught"), path.join(here, "..", "..", "..", "..", "models && skills", "core", "open-model", "taught")]) {
    const f = path.join(dir, `research-${id}.txt`);
    if (existsSync(f)) return f;
  }
  return null;
}

let cached: { file: string; mtime: number; skill: ResearchSkill } | null = null;
export function loadResearchSkill(modelDir: string): ResearchSkill | null {
  let f = researchSkillFile(modelDir);
  if (!existsSync(f)) f = taughtResearchFile(modelDir) ?? "";
  if (!f) return null;
  const mtime = statSync(f).mtimeMs;
  if (cached && cached.file === f && cached.mtime === mtime) return cached.skill;
  const skill = ResearchSkill.fromText(readFileSync(f, "utf8"));
  cached = { file: f, mtime, skill };
  return skill;
}

/** What the skill needs from Kimi. */
export interface ResearchKimi { hiddenStates(ids: number[]): Float32Array[]; chatIds(turns: ChatTurn[]): number[]; config: { dim: number } }

/**
 * Kimi's states for a question, read the way the skill reads them in a chat:
 * the question alone as a user turn, up to where Kimi's answer would start.
 * `from` is where the question's own pieces begin (for "mean").
 */
export function questionStates(kimi: ResearchKimi, question: string): { states: Float32Array[]; from: number } {
  const ids = kimi.chatIds([{ role: "user", content: question }]);
  const head = kimi.chatIds([{ role: "user", content: "" }]);
  let from = 0;
  while (from < head.length && head[from] === ids[from]) from++;
  return { states: kimi.hiddenStates(ids), from };
}

/** One question and whether it needs looking up. */
export interface Labeled { q: string; look: boolean }

export interface ResearchReport {
  n: number; right: number; looks: number; looksFound: number; answers: number; falseLooks: number;
}
export const accuracy = (r: ResearchReport) => r.right / Math.max(1, r.n);
/** Balanced: the average of the two recalls, so always saying one thing scores 0.5. */
export const balanced = (r: ResearchReport) => 0.5 * (r.looksFound / Math.max(1, r.looks) + (r.answers - r.falseLooks) / Math.max(1, r.answers));

function report(xs: Array<{ look: boolean }>, said: boolean[]): ResearchReport {
  const r = { n: xs.length, right: 0, looks: 0, looksFound: 0, answers: 0, falseLooks: 0 };
  xs.forEach((x, i) => {
    if (said[i] === x.look) r.right++;
    if (x.look) { r.looks++; if (said[i]) r.looksFound++; } else { r.answers++; if (said[i]) r.falseLooks++; }
  });
  return r;
}

/**
 * A logistic neuron on fixed inputs, chosen by a validation split (never by
 * the held-out set): passes over `fit`, keeping the weights that score best on
 * `val`. Both classes weigh the same. L2 keeps a 2,048-weight neuron from
 * memorising 150 questions.
 */
function fitNeuron(fit: Array<{ f: Float32Array; look: boolean }>, val: Array<{ f: Float32Array; look: boolean }>, o: { passes?: number; rate?: number; l2?: number; seed?: number } = {}): { w: Float32Array; b: number; val: number } {
  const dim = fit[0].f.length;
  const w = new Float32Array(dim);
  let b = 0;
  const pos = fit.filter((x) => x.look).length, neg = fit.length - pos;
  const wPos = fit.length / (2 * Math.max(1, pos)), wNeg = fit.length / (2 * Math.max(1, neg));
  const rate = o.rate ?? 0.5, l2 = o.l2 ?? 1e-3, passes = o.passes ?? 200;
  const score = () => balanced(report(val, val.map((x) => dot(w, b, x.f) >= 0)));
  let best = { w: w.slice(), b, v: -Infinity };
  const order = fit.map((_, i) => i);
  let seed = o.seed ?? 11;
  for (let pass = 0; pass < passes; pass++) {
    for (let i = order.length - 1; i > 0; i--) { seed = (seed * 1103515245 + 12345) >>> 0; const j = seed % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
    const lr = rate / (1 + pass / 50);
    for (const k of order) {
      const x = fit[k];
      const g = (sigmoid(dot(w, b, x.f)) - (x.look ? 1 : 0)) * (x.look ? wPos : wNeg);
      const s = lr / dim;
      for (let i = 0; i < dim; i++) w[i] -= s * (g * x.f[i] + l2 * w[i] * dim);
      b -= lr * g * 0.1;
    }
    const v = score();
    if (v > best.v) best = { w: w.slice(), b, v };
  }
  return { w: best.w, b: best.b, val: best.v };
}

/** Bag-of-words input (the researcher's own key terms, hashed): the baseline that reads only the words. */
function wordFeatures(q: string, dim = 1024): Float32Array {
  const f = new Float32Array(dim);
  const lower = q.toLowerCase();
  const words = [...keyTerms(q), ...lower.split(/[^a-z0-9]+/).filter(Boolean).map((w) => `w:${w}`)];
  for (const w of words) {
    let h = 2166136261;
    for (let i = 0; i < w.length; i++) { h ^= w.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    f[h % dim] += 1;
  }
  return unit(f);
}

export interface ResearchTraining {
  skill: ResearchSkill;
  /** Validation score (balanced) of each way of reading Kimi, and of the words-only baseline. */
  val: { last: number; mean: number; words: number };
  heldOut: ResearchReport;
  /** The words-only neuron on the same held-out set. */
  wordsHeldOut: ResearchReport;
  train: ResearchReport;
  /** Held-out questions it got wrong. */
  misses: Array<{ q: string; look: boolean; p: number }>;
}

/**
 * Teach the skill on Kimi's states. One question in four of `train` is the
 * validation split that picks the passes and the way of reading Kimi; `heldOut`
 * is only scored, at the end.
 */
export function trainResearchSkill(kimi: ResearchKimi, train: Labeled[], heldOut: Labeled[], o: { passes?: number; log?: (s: string) => void } = {}): ResearchTraining {
  const log = o.log ?? (() => {});
  const read = (xs: Labeled[]) => xs.map((x, i) => {
    const f = readQuestion(kimi, x);
    if ((i + 1) % 20 === 0) log(`read ${i + 1}/${xs.length} questions`);
    return f;
  });
  return trainResearchSkillOn(read(train), read(heldOut), o);
}

/** A question with what Kimi made of it: its last state and its mean state, each scaled to unit size. */
export interface ReadQuestion extends Labeled { last: Float32Array; mean: Float32Array }

export function readQuestion(kimi: ResearchKimi, x: Labeled): ReadQuestion {
  const { states, from } = questionStates(kimi, x.q);
  return { ...x, last: researchFeatures(states, "last"), mean: researchFeatures(states, "mean", from) };
}

/** One read question as a line of text (so the reading can run on many computers and the teaching on one). */
export function readQuestionLine(set: "train" | "held", index: number, r: ReadQuestion): string {
  const b64 = (v: Float32Array) => Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString("base64");
  return `RQ ${set} ${index} ${r.look ? 1 : 0} ${b64(r.last)} ${b64(r.mean)}`;
}
export function parseReadQuestionLines(text: string, sets: { train: Labeled[]; held: Labeled[] }): { train: ReadQuestion[]; held: ReadQuestion[] } {
  const out = { train: [] as Array<ReadQuestion | undefined>, held: [] as Array<ReadQuestion | undefined> };
  const vec = (b: string) => { const buf = Buffer.from(b, "base64"); return new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)); };
  for (const m of text.matchAll(/RQ (train|held) (\d+) ([01]) ([A-Za-z0-9+/=]+) ([A-Za-z0-9+/=]+)/g)) {
    const set = m[1] as "train" | "held", i = Number(m[2]), q = sets[set][i];
    if (!q || q.look !== (m[3] === "1")) throw new Error(`line ${set} ${i} does not match the teaching set`);
    out[set][i] = { ...q, last: vec(m[4]), mean: vec(m[5]) };
  }
  return { train: out.train.filter((x): x is ReadQuestion => !!x), held: out.held.filter((x): x is ReadQuestion => !!x) };
}

/** Teach on questions Kimi has already read. */
export function trainResearchSkillOn(train: ReadQuestion[], heldOut: ReadQuestion[], o: { passes?: number; log?: (s: string) => void } = {}): ResearchTraining {
  const log = o.log ?? (() => {});
  const withWords = (xs: ReadQuestion[]) => xs.map((x) => ({ ...x, words: wordFeatures(x.q) }));
  const tr = withWords(train), ho = withWords(heldOut);
  if (!tr.some((x) => x.look) || !tr.some((x) => !x.look)) throw new Error("the research skill needs questions both that need looking up and that do not");
  // One in four of each kind is the validation split (the set alternates kinds, so a plain every-fourth would hold one kind only).
  const rank = new Map<object, number>();
  for (const kind of [true, false]) tr.filter((x) => x.look === kind).forEach((x, i) => rank.set(x, i));
  const isVal = (x: object) => (rank.get(x) ?? 0) % 4 === 3;
  const fit = tr.filter((x) => !isVal(x)), val = tr.filter((x) => isVal(x));
  const pick = (k: "last" | "mean" | "words") => fitNeuron(fit.map((x) => ({ f: x[k], look: x.look })), val.map((x) => ({ f: x[k], look: x.look })), { passes: o.passes });
  const last = pick("last"), mean = pick("mean"), words = pick("words");
  log(`validation (balanced): Kimi's last state ${last.val.toFixed(3)}, Kimi's mean state ${mean.val.toFixed(3)}, words only ${words.val.toFixed(3)}`);
  const at: ReadAt = mean.val > last.val ? "mean" : "last";
  const chosen = at === "mean" ? mean : last;
  const skill = new ResearchSkill(chosen.w, chosen.b, at);
  const said = (xs: typeof ho) => xs.map((x) => dot(skill.w, skill.b, x[at]) >= 0);
  const heldSaid = said(ho);
  return {
    skill,
    val: { last: last.val, mean: mean.val, words: words.val },
    heldOut: report(ho, heldSaid),
    wordsHeldOut: report(ho, ho.map((x) => dot(words.w, words.b, x.words) >= 0)),
    train: report(tr, said(tr)),
    misses: ho.flatMap((x, i) => (heldSaid[i] === x.look ? [] : [{ q: x.q, look: x.look, p: sigmoid(dot(skill.w, skill.b, x[at])) }])),
  };
}

// ------------------------------------------------------------ in the chat

/** The parts of an investigation (researcher.ts Investigation) the note uses. */
export interface Findings {
  question: string;
  answer: string | null;
  conclusion: string;
  sources: string[];
  hypotheses: Array<{ statement: string; outcome: string; suggestedBy: string[]; decisive: Array<{ origin: string; sentence: string }> }>;
}

/**
 * What the research found, as a note for Kimi before it answers: the answer,
 * the statements that held up and the evidence, each with a numbered source,
 * and how to use them. Nothing found is said plainly, so Kimi does not make it up.
 */
export function findingsNote(f: Findings, maxChars = 2400): string {
  const sources: string[] = [];
  const cite = (origin: string) => { let i = sources.indexOf(origin); if (i < 0) { sources.push(origin); i = sources.length - 1; } return `[${i + 1}]`; };
  const lines: string[] = [];
  const held = f.hypotheses.filter((h) => h.outcome === "supported");
  const disputed = f.hypotheses.filter((h) => h.outcome === "disputed" || h.outcome === "refuted");
  for (const h of held) lines.push(`- held up: ${h.statement} ${[...new Set([...h.suggestedBy, ...h.decisive.map((d) => d.origin)])].slice(0, 3).map(cite).join("")}`);
  for (const h of disputed) lines.push(`- ${h.outcome}: ${h.statement} ${h.decisive.slice(0, 2).map((d) => cite(d.origin)).join("")}`);
  const body = lines.length
    ? `${f.answer ? `Best answer found: ${f.answer}\n` : ""}${lines.join("\n")}`
    : `Nothing that held up was found for this question${f.conclusion ? ` (${f.conclusion})` : ""}. Say you could not find it rather than guessing.`;
  const src = sources.length ? `\nSources:\n${sources.map((s, i) => `[${i + 1}] ${s}`).join("\n")}` : "";
  const note = `I looked this up before answering (my research skill). What I found:\n${body}${src}\nAnswer from these findings, cite them like [1], and say what is uncertain.`;
  return note.length > maxChars ? `${note.slice(0, maxChars - 1)}…` : note;
}

/** The statements that held up, as notes a net skill can grow from. */
export function growNotes(f: Findings): string[] {
  return f.hypotheses.filter((h) => h.outcome === "supported").map((h) => h.statement.trim()).filter((s) => s.length > 8).slice(0, 12);
}

// ------------------------------------------------------------ the teaching set

const look = (qs: string[]): Labeled[] => qs.map((q) => ({ q, look: true }));
const answer = (qs: string[]): Labeled[] => qs.map((q) => ({ q, look: false }));
/** Interleave the two kinds so every split holds both. */
const mix = (a: Labeled[], b: Labeled[]) => a.flatMap((x, i) => (b[i] ? [x, b[i]] : [x])).concat(b.slice(a.length));

/** Questions to teach it on. */
export const RESEARCH_TRAIN: Labeled[] = mix(look([
  "What is the weather going to be like in Chicago this weekend?",
  "Who won the football match last night?",
  "What is the current price of bitcoin?",
  "What is the latest version of Node.js?",
  "Find me three recent papers on protein folding.",
  "What are the opening hours of the British Museum today?",
  "How much does a Tesla Model 3 cost right now?",
  "What happened in the news today?",
  "When does the next SpaceX launch happen?",
  "What is the exchange rate from euros to yen today?",
  "Who is the current prime minister of Japan?",
  "What did the Federal Reserve decide at its last meeting?",
  "Are there any train strikes in the UK this week?",
  "What are the reviews like for the newest iPhone?",
  "Find a source for the claim that octopuses dream.",
  "How many people live in Lagos according to the latest estimate?",
  "What is the population of the town of Ely in Cambridgeshire?",
  "Which restaurants near me are open late?",
  "What were Nvidia's earnings last quarter?",
  "Is the Golden Gate Bridge closed today?",
  "What is the release date of the next Zelda game?",
  "Look up the side effects listed for the drug semaglutide.",
  "What are the latest changes in the Rust 2024 edition?",
  "Who is leading in the polls for the next French election?",
  "How tall is the Burj Khalifa's newest rival tower under construction?",
  "What is the phone number of the city library in Leeds?",
  "Check whether the Python package requests has a security advisory.",
  "What is the record temperature measured in Death Valley, with a source?",
  "What are flight prices from London to New York next month?",
  "Search for studies on how much sleep teenagers need.",
  "Which team is top of the Premier League table right now?",
  "What did the CEO of OpenAI say this week?",
  "How many stars does the GitHub repo for Bun have?",
  "What is the median house price in Austin, Texas now?",
  "What is the air quality in Delhi today?",
  "Has the bug in the latest Chrome update been fixed yet?",
  "What does the 2025 WHO report say about malaria deaths?",
  "Find the original source of the quote 'be the change you wish to see'.",
  "What is the stock price of Apple?",
  "What are the visa requirements for a US citizen visiting Vietnam this year?",
  "Who was elected mayor of Toronto most recently?",
  "How many cases of measles were reported in the US this year?",
  "Is there a recall on any baby car seats right now?",
  "What new features did Linux kernel 6.12 bring?",
  "Look up the nutrition facts for a Big Mac.",
  "What time does the sun set in Oslo tomorrow?",
  "Who won the Nobel Prize in Chemistry this year?",
  "Find benchmarks comparing the Ryzen 5 5675U with the Intel i5-1235U.",
  "What are people saying online about the new Windows update?",
  "What is the traffic like on the M25 right now?",
  "How much did the film Oppenheimer earn at the box office in total?",
  "Give me citations for the health effects of intermittent fasting.",
  "What is the current interest rate of the Bank of England?",
  "Which countries have joined NATO most recently?",
  "What is the ticket price for the Louvre this year?",
  "Find the documentation page for the fetch API's AbortSignal.timeout.",
  "What is the inflation rate in Argentina this month?",
  "Who is playing at Glastonbury next summer?",
  "What does the latest IPCC report say about sea level rise?",
  "How many employees does the company Stripe have?",
]), answer([
  "Hello, how are you?",
  "Write a short poem about autumn leaves.",
  "What is 17 times 23?",
  "What is the capital of France?",
  "Explain what a variable is in programming.",
  "Can you help me write a polite email declining an invitation?",
  "Translate 'good morning' into Spanish.",
  "Tell me a joke about cats.",
  "What is the opposite of generous?",
  "Write a Python function that reverses a string.",
  "How do I make a cup of tea?",
  "Summarise this: the meeting moved to Friday because the room was booked.",
  "What does photosynthesis do?",
  "Give me three ideas for a birthday present for my sister.",
  "Why is the sky blue?",
  "Thanks, that was helpful!",
  "What is a prime number?",
  "Rewrite this sentence to sound more formal: gonna be late, sorry.",
  "How many sides does a hexagon have?",
  "I feel a bit stressed today. Any advice?",
  "Who wrote Romeo and Juliet?",
  "What is 15% of 80?",
  "Explain recursion with a simple example.",
  "Name the planets of the solar system.",
  "What rhymes with orange?",
  "Write a haiku about the sea.",
  "Convert 5 kilometres to miles.",
  "What is the difference between a list and a tuple in Python?",
  "Good night!",
  "How do you say thank you in French?",
  "What is the boiling point of water at sea level?",
  "Suggest a name for my new puppy.",
  "Help me plan a simple workout for beginners.",
  "What does DNA stand for?",
  "Write a bash command to count lines in a file.",
  "Is a tomato a fruit or a vegetable?",
  "What is the square root of 144?",
  "Tell me a bedtime story about a dragon.",
  "How does a for loop work?",
  "What colour do you get when you mix blue and yellow?",
  "Can you proofread this: their going to the park tomorow.",
  "What is gravity?",
  "Give me a recipe idea using eggs and spinach.",
  "Who painted the Mona Lisa?",
  "What is the plural of mouse?",
  "Explain the difference between weather and climate.",
  "What's your name?",
  "How many minutes are in a day?",
  "Write a limerick about a programmer.",
  "What is an adjective?",
  "Help me name a function that checks if a number is even.",
  "Why do we have seasons?",
  "List five fruits that are red.",
  "What is 2 to the power of 10?",
  "Describe a sunset in two sentences.",
  "How do I center a div in CSS?",
  "What is the largest ocean on Earth?",
  "Can you explain what a noun is?",
  "Make this shorter: I am writing to let you know that I will not be able to attend.",
  "What is the freezing point of water in Fahrenheit?",
]));

/** Held out: written separately, on other subjects, only scored. */
export const RESEARCH_HELD: Labeled[] = mix(look([
  "What is the weather forecast for Berlin tomorrow?",
  "Who won the Tour de France this year?",
  "How much is an ounce of gold worth today?",
  "What is the newest release of the Bun runtime?",
  "Find recent research on microplastics in drinking water.",
  "Is the Eiffel Tower open on Monday?",
  "What does a new Raspberry Pi 5 cost at the moment?",
  "What are the top headlines right now?",
  "When is the next solar eclipse visible from Spain?",
  "What is today's dollar to rupee exchange rate?",
  "Who is the current president of Brazil?",
  "Did the European Central Bank raise rates this month?",
  "Are the Paris metro lines running normally today?",
  "What do critics think of the latest Christopher Nolan film?",
  "Find a reliable source on how long it takes plastic bags to decompose.",
  "What is the population of Reykjavik now?",
  "Which cafes in my area have wifi?",
  "What revenue did Microsoft report last quarter?",
  "Is the A1 motorway closed near Hamburg?",
  "When does the new season of my favourite show come out?",
  "Look up the recommended dose of ibuprofen for adults on the label.",
  "What changed in the latest TypeScript release?",
  "Who is ahead in the latest German polls?",
  "Get the contact email for the Debian security team.",
  "Has the vulnerability in OpenSSH been patched in Debian yet?",
  "Find a source for the fastest recorded speed of a cheetah.",
  "How much are train tickets from Paris to Lyon next Friday?",
  "Search for evidence on whether standing desks improve health.",
  "Who scored in yesterday's Champions League game?",
  "What is the current unemployment rate in Canada?",
  "How many downloads does the npm package left-pad get per week?",
  "What are rents like in Lisbon this year?",
  "What is the pollen count in London today?",
  "Is GitHub down right now?",
  "What did the latest Lancet study find about air pollution?",
  "Look up the original paper that introduced the transformer, with its authors.",
  "How many people attended the last Olympics opening ceremony?",
  "What are the entry rules for bringing a dog to Australia now?",
  "What is the latest firmware for the Steam Deck?",
  "Which airlines fly direct from Dublin to Boston?",
]), answer([
  "Hey there!",
  "Write four lines about a rainy Sunday.",
  "What is 48 divided by 6?",
  "What is the capital of Italy?",
  "Explain what a function is in JavaScript.",
  "Help me write a thank-you note to my teacher.",
  "How do you say cheese in German?",
  "Tell me something funny about dogs.",
  "What's another word for happy?",
  "Write a JavaScript function that adds two numbers.",
  "How do I boil an egg?",
  "Summarise: the bus was late so I walked to work.",
  "What does the heart do?",
  "Give me ideas for a rainy day indoors.",
  "Why do leaves change colour?",
  "Thank you so much!",
  "What is an even number?",
  "Make this sound friendlier: send the report now.",
  "How many legs does an insect have?",
  "I can't sleep. What should I try?",
  "Who wrote Pride and Prejudice?",
  "What is a quarter of 200?",
  "Explain what an array is.",
  "Name three primary colours.",
  "What rhymes with cat?",
  "Write a two-line poem about coffee.",
  "How many grams are in a kilogram?",
  "What is the difference between let and const?",
  "See you tomorrow!",
  "How do you say hello in Italian?",
  "What is the chemical symbol for water?",
  "Suggest a name for a goldfish.",
  "Give me a simple stretching routine.",
  "What does CPU stand for?",
  "Write a shell command to list all files including hidden ones.",
  "Is a whale a fish?",
  "What is 9 squared?",
  "Tell me a short story about a brave mouse.",
  "How does an if statement work?",
  "What colour is a ripe banana?",
]));
