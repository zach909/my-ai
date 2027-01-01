/**
 * Net skills and the repeat training loop.
 *
 * A net skill is a block of added-on neurons: a plain small network that sits
 * after the last layer of the base model (Kimi, or the stand-in), reads the
 * state the islands and every earlier net skill wrote, and adds its own
 * answer. It has a gate it learns: for text it does not help with, the gate
 * closes and the skill is skipped, so the base model answers exactly as it
 * did. A skill can also be switched off by hand.
 *
 *   x  ->  a = norm(x)
 *          gate = sigmoid(g . a + gb)          (skipped below 0.02)
 *          x += gate * W2 silu(W1 a + b1)
 *
 * A new skill starts with W2 = 0, so installing it changes nothing until it
 * has been trained.
 *
 * A skill sits on one side of the model: "out" (the usual: after the last
 * layer, before the word scores) or "in" (right after the input rows, before
 * the first layer). Both are in the model's own dimension, and each reads
 * what the islands and the skills before it wrote, so skills connect to each
 * other and grow together.
 *
 * Training is the repeat loop: a round of passes over the training text, then
 * a score on held-out text the round never saw. A round that scores better is
 * kept; one that does not is rolled back and the next round steps more
 * gently. At the end the skill is installed only if it beats the model
 * without it on the held-out text; otherwise it is thrown away (the owner's
 * rule: what makes the AI worse stays off). The same loop trains the base
 * model's own islands of the last layer one at a time (trainIsland).
 *
 * Gradients reach a skill or an island only through the output layer, which
 * is why both live at the end of the model: training an island deep inside
 * would need the whole model run backwards, which is not done here.
 *
 * One of the repo's own small AIs can be a net skill too (core/ai-skills.ts,
 * ai-connect.ts): then the skill reads that AI's answer next to Kimi's state
 * (`own` more inputs), and it is shut whenever the AI has nothing to say about
 * the message, so replies that do not concern it are untouched bit for bit.
 *
 * On disk: <model>/net-skills/<name>/skill.txt (name, on/off, sizes, scores)
 * and w1.txt, b1.txt, w2.txt, gate.txt as decimal text.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { OpenModel } from "./model.js";
import { chatIds, type ChatTurn } from "./chat-format.js";
import { writeMatrix, FORMAT_LINE } from "./text-weights.js";
import { GROW_FROM, GROW_PATIENCE, GROW_ROUNDS, bornAnywhere, bornFrom, growRepeat, growSkillsOn, pruneIdle, type GrowEvent, type Lesson } from "./grow-skill.js";

const GATE_OFF = 0.02;
const NOTES_FILE = "notes.txt";

/** A conversation in the model's own turn format (Kimi models carry their own). */
export function turnIds(model: OpenModel, turns: ChatTurn[]): number[] {
  const own = (model as unknown as { chatIds?: (t: ChatTurn[]) => number[] }).chatIds;
  return own ? own.call(model, turns) : chatIds(model.pieces, turns);
}

/**
 * Ordinary text a skill must leave alone. Half of it is trained on (where the
 * skill should learn to close its gate), half is held out: a skill that makes
 * any of it worse than the model without it is not installed.
 */
export const GENERAL_TEXT = [
  "The capital of France is Paris, and it is known for the Eiffel Tower.",
  "Water boils at one hundred degrees Celsius at sea level.",
  "She opened the window to let some fresh air into the room.",
  "To make tea, boil the water and pour it over the leaves.",
  "The train to the city leaves every twenty minutes.",
  "Seven times eight is fifty-six.",
  "He wrote a short letter to his grandmother last week.",
  "The sun rises in the east and sets in the west.",
  "A function returns a value to the code that called it.",
  "Plants turn sunlight, water and air into sugar.",
  "Please remember to bring an umbrella if it rains.",
  "The library closes at six o'clock on Saturdays.",
  "Mount Everest is the highest mountain above sea level.",
  "The meeting was moved from Monday to Wednesday morning.",
  "Cats often sleep for more than twelve hours a day.",
  "Add the flour slowly and keep stirring until it is smooth.",
  "The river flows through three countries before it reaches the sea.",
  "Light travels faster than sound.",
  "They planted tomatoes and beans in the garden this spring.",
  "Save your work often so you do not lose it.",
];

export interface NetSkillInfo {
  name: string;
  enabled: boolean;
  dim: number;
  hidden: number;
  /** Held-out loss (nats per piece) without and with the skill when it was installed. */
  baseLoss: number;
  skillLoss: number;
  rounds: number;
  made: string;
  /** What it was made for, in words. */
  about: string;
  /** Where it sits: after the input rows ("in") or after the last layer ("out", the default). */
  side?: "in" | "out";
  /** For one of the repo's own AIs: how many answer neurons it has, read beside Kimi's state. 0 or missing: an ordinary skill. */
  own?: number;
  /** How it grew, when it was grown (grow-skill.ts): the neurons it had after each change, "4 8 16 11". */
  grew?: string;
  /** For one of the repo's own AIs: held-out loss with its answer replaced by its average one (what the skill does without the AI). */
  flatLoss?: number;
}

export class NetSkill {
  info: NetSkillInfo;
  /** What the AI behind this skill says about the message being answered; null (nothing to say) keeps the skill shut. */
  answer: ArrayLike<number> | null = null;
  w1: Float32Array; b1: Float32Array; w2: Float32Array;
  /** The gate: one weight per input, then its bias. */
  g: Float32Array;
  /** How often its gate opened since loading. */
  opened = 0;

  constructor(info: NetSkillInfo, seed = 1) {
    this.info = info;
    const { dim, hidden } = info;
    const ins = this.inputs;
    this.w1 = new Float32Array(hidden * ins);
    this.b1 = new Float32Array(hidden);
    this.w2 = new Float32Array(dim * hidden);
    this.g = new Float32Array(ins + 1);
    this.g[ins] = -2; // starts mostly closed: training opens it where it helps
    let a = seed >>> 0;
    const rand = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296 - 0.5; };
    const sc = 2 / Math.sqrt(dim);
    for (let i = 0; i < this.w1.length; i++) this.w1[i] = rand() * sc;
  }

  get enabled(): boolean { return this.info.enabled; }
  /** How many numbers it reads: Kimi's state, then the answer of the AI behind it, if there is one. */
  get inputs(): number { return this.info.dim + (this.info.own ?? 0); }
  /** An AI's skill with no answer to read: it adds nothing. */
  private get silent(): boolean { return !!this.info.own && this.answer?.length !== this.info.own; }
  get side(): "in" | "out" { return this.info.side ?? "out"; }

  private normed(x: Float32Array): Float32Array {
    let ss = 0;
    for (let i = 0; i < x.length; i++) ss += x[i] * x[i];
    const inv = 1 / Math.sqrt(ss / x.length + 1e-6);
    const a = new Float32Array(this.inputs);
    for (let i = 0; i < x.length; i++) a[i] = x[i] * inv;
    // The AI's few answer neurons are made as loud as Kimi's whole state, or thousands of numbers would drown them.
    const own = this.info.own ?? 0;
    if (own && this.answer) {
      const loud = Math.sqrt(x.length / own);
      for (let i = 0; i < own; i++) a[x.length + i] = Math.max(-3, Math.min(3, this.answer[i])) * loud;
    }
    return a;
  }

  /** Everything the forward pass computes, kept for training. */
  run(x: Float32Array): { a: Float32Array; u: Float32Array; r: Float32Array; o: Float32Array; gate: number } {
    const { dim, hidden } = this.info;
    const a = this.normed(x), ins = this.inputs;
    let z = this.g[ins];
    for (let i = 0; i < ins; i++) z += this.g[i] * a[i];
    const gate = 1 / (1 + Math.exp(-z));
    const u = new Float32Array(hidden), r = new Float32Array(hidden), o = new Float32Array(dim);
    for (let j = 0; j < hidden; j++) {
      let s = this.b1[j];
      const row = j * ins;
      for (let i = 0; i < ins; i++) s += this.w1[row + i] * a[i];
      u[j] = s;
      r[j] = s / (1 + Math.exp(-s));
    }
    for (let i = 0; i < dim; i++) {
      let s = 0;
      const row = i * hidden;
      for (let j = 0; j < hidden; j++) s += this.w2[row + j] * r[j];
      o[i] = s;
    }
    return { a, u, r, o, gate };
  }

  /** Add this skill's answer into x (in place). */
  apply(x: Float32Array): void {
    if (this.silent) return;
    const { dim } = this.info;
    const a = this.normed(x), ins = this.inputs;
    let z = this.g[ins];
    for (let i = 0; i < ins; i++) z += this.g[i] * a[i];
    const gate = 1 / (1 + Math.exp(-z));
    if (gate < GATE_OFF) return;
    this.opened++;
    const f = this.run(x);
    for (let i = 0; i < dim; i++) x[i] += gate * f.o[i];
  }

  params(): Float32Array[] { return [this.w1, this.b1, this.w2, this.g]; }

  snapshot(): Float32Array[] { return this.params().map((v) => v.slice()); }
  restore(s: Float32Array[]): void { this.params().forEach((v, i) => v.set(s[i])); }
}

export function netSkillsDir(modelDir: string): string {
  return path.join(modelDir, "net-skills");
}

function safeName(name: string): string {
  const n = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  if (!n) throw new Error("a net skill needs a name");
  return n;
}

function vecText(name: string, shape: number[], v: Float32Array): string {
  return [FORMAT_LINE, `name ${name}`, `shape ${shape.join(" ")}`, "encoding f32", "values", Array.from(v, String).join(" ")].join("\n") + "\n";
}

function readVec(file: string): Float32Array {
  const text = readFileSync(file, "utf8");
  const at = text.indexOf("\nvalues\n");
  if (!text.startsWith(FORMAT_LINE) || at < 0) throw new Error(`${file}: not a weights file`);
  return Float32Array.from(text.slice(at + 8).trim().split(/\s+/).map(Number));
}

export function saveNetSkill(modelDir: string, skill: NetSkill): string {
  const dir = path.join(netSkillsDir(modelDir), safeName(skill.info.name));
  const tmp = `${dir}.part`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const { dim, hidden } = skill.info, ins = skill.inputs;
  writeFileSync(path.join(tmp, "skill.txt"), Object.entries(skill.info).map(([k, v]) => `${k} ${String(v).replace(/\n/g, " ")}`).join("\n") + "\n");
  writeFileSync(path.join(tmp, "w1.txt"), vecText("w1", [hidden, ins], skill.w1));
  writeFileSync(path.join(tmp, "b1.txt"), vecText("b1", [hidden], skill.b1));
  writeFileSync(path.join(tmp, "w2.txt"), vecText("w2", [dim, hidden], skill.w2));
  writeFileSync(path.join(tmp, "gate.txt"), vecText("gate", [ins + 1], skill.g));
  // Saved again (switched off, say): the notes a growing skill learned from stay with it.
  if (existsSync(path.join(dir, NOTES_FILE))) writeFileSync(path.join(tmp, NOTES_FILE), readFileSync(path.join(dir, NOTES_FILE)));
  rmSync(dir, { recursive: true, force: true });
  renameSync(tmp, dir);
  return dir;
}

export function loadNetSkill(dir: string): NetSkill {
  const raw: Record<string, string> = {};
  for (const line of readFileSync(path.join(dir, "skill.txt"), "utf8").split("\n")) {
    const i = line.indexOf(" ");
    if (i > 0) raw[line.slice(0, i)] = line.slice(i + 1);
  }
  const info: NetSkillInfo = {
    name: raw.name, enabled: raw.enabled !== "false", dim: Number(raw.dim), hidden: Number(raw.hidden),
    baseLoss: Number(raw.baseLoss), skillLoss: Number(raw.skillLoss), rounds: Number(raw.rounds ?? 0), made: raw.made ?? "", about: raw.about ?? "",
    side: raw.side === "in" ? "in" : "out",
    ...(raw.grew ? { grew: raw.grew } : {}),
    ...(Number(raw.own) > 0 ? { own: Number(raw.own), flatLoss: Number(raw.flatLoss) } : {}),
  };
  const s = new NetSkill(info);
  s.w1.set(readVec(path.join(dir, "w1.txt")));
  s.b1.set(readVec(path.join(dir, "b1.txt")));
  s.w2.set(readVec(path.join(dir, "w2.txt")));
  s.g.set(readVec(path.join(dir, "gate.txt")));
  return s;
}

/** Every net skill installed in a model folder, in the order they were made. */
export function listNetSkills(modelDir: string): NetSkill[] {
  const root = netSkillsDir(modelDir);
  if (!existsSync(root)) return [];
  return readdirSync(root).filter((n) => !n.endsWith(".part") && existsSync(path.join(root, n, "skill.txt")))
    .map((n) => loadNetSkill(path.join(root, n)))
    .sort((a, b) => a.info.made.localeCompare(b.info.made));
}

/** Attach the installed net skills to a running model. */
export function attachNetSkills(model: OpenModel, modelDir: string): NetSkill[] {
  const skills = listNetSkills(modelDir).filter((s) => s.info.dim === model.config.dim);
  model.netSkills = skills;
  model.resetCache();
  return skills;
}

/** Switch a skill on or off (kept on disk either way). */
export function setNetSkillEnabled(modelDir: string, name: string, enabled: boolean): boolean {
  const dir = path.join(netSkillsDir(modelDir), safeName(name));
  if (!existsSync(dir)) return false;
  const s = loadNetSkill(dir);
  s.info.enabled = enabled;
  saveNetSkill(modelDir, s);
  return true;
}

/** What a growing skill was taught so far, one note a line. */
export function skillNotes(modelDir: string, name: string): string[] {
  const file = path.join(netSkillsDir(modelDir), safeName(name), NOTES_FILE);
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((l) => l.trim()) : [];
}

export function removeNetSkill(modelDir: string, name: string): boolean {
  const dir = path.join(netSkillsDir(modelDir), safeName(name));
  if (!existsSync(dir)) return false;
  rmSync(dir, { recursive: true, force: true });
  return true;
}

// ---------------------------------------------------------------- training

/** Adam, one state per parameter array. */
export class Adam {
  private m: Float32Array[]; private v: Float32Array[]; private t = 0;
  constructor(params: Float32Array[], public lr: number) {
    this.m = params.map((p) => new Float32Array(p.length));
    this.v = params.map((p) => new Float32Array(p.length));
  }
  step(params: Float32Array[], grads: Float32Array[]): void {
    this.t++;
    const b1 = 0.9, b2 = 0.999, eps = 1e-8;
    const c1 = 1 - b1 ** this.t, c2 = 1 - b2 ** this.t;
    params.forEach((p, k) => {
      const g = grads[k], m = this.m[k], v = this.v[k];
      for (let i = 0; i < p.length; i++) {
        m[i] = b1 * m[i] + (1 - b1) * g[i];
        v[i] = b2 * v[i] + (1 - b2) * g[i] * g[i];
        p[i] -= (this.lr * (m[i] / c1)) / (Math.sqrt(v[i] / c2) + eps);
      }
    });
  }
}

export interface RepeatOptions {
  rounds?: number;
  passes?: number;
  lr?: number;
  /** Positions per step. */
  batch?: number;
  /** Stop after this many rounds in a row that did not help. */
  patience?: number;
  /** Install only when held-out loss drops by at least this much (nats per piece). */
  minGain?: number;
  log?: (s: string) => void;
  shouldStop?: () => boolean;
  /** Growing only: where new neurons look, anywhere (the default) or at what the skill gets most wrong (to compare with). */
  born?: "wrong" | "random";
  /** How to get the states of some pieces; the model reads them unless this says otherwise (states read before, say). */
  states?: (ids: number[]) => Float32Array[];
}

export interface RepeatResult {
  kept: boolean;
  baseLoss: number;
  finalLoss: number;
  rounds: Array<{ round: number; loss: number; kept: boolean }>;
  /** What growing did (grow-skill.ts), when it was on. */
  growth?: GrowEvent[];
}

/**
 * A training example: plain text, or piece ids (a chat turn) where only the
 * pieces from `from` on are learned (the answer, not the question). `answer`:
 * what the AI behind the skill says about it.
 */
export type Example = string | { ids: number[]; from: number; answer?: ArrayLike<number> };

function examples(model: OpenModel, items: Example[]): Array<{ ids: number[]; from: number; answer?: ArrayLike<number> }> {
  return items.map((t) => (typeof t === "string" ? { ids: model.pieces.encode(t), from: 1 } : t)).filter((e) => e.ids.length >= 2);
}

/** Positions of `items`: the state before the skill and the piece that follows. */
function positions(model: OpenModel, items: Example[], read = (ids: number[]) => model.hiddenStates(ids)): Array<{ h: Float32Array; target: number; answer: ArrayLike<number> | null }> {
  const out: Array<{ h: Float32Array; target: number; answer: ArrayLike<number> | null }> = [];
  for (const { ids, from, answer } of examples(model, items)) {
    const hs = read(ids);
    for (let i = Math.max(0, from - 1); i + 1 < ids.length; i++) out.push({ h: hs[i], target: ids[i + 1], answer: answer ?? null });
  }
  return out;
}

/** The output layer's loss for many states: together where the model can (Kimi), else one by one. */
function headLosses(model: OpenModel, xs: Float32Array[], targets: number[], grad: boolean): ReturnType<OpenModel["headLoss"]>[] {
  const many = (model as unknown as { headLosses?: (h: Float32Array[], t: number[], g: boolean) => ReturnType<OpenModel["headLoss"]>[] }).headLosses;
  return many ? many.call(model, xs, targets, grad) : xs.map((x, i) => model.headLoss(x, targets[i], grad));
}

function shuffle<T>(a: T[], seed: number): T[] {
  let s = seed >>> 0;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Make a net skill from training text, train it in the repeat loop and
 * install it only if it beats the model without it on `heldOut`.
 *
 * A skill of the same name is taken off while the new one learns (the new one
 * takes its place on disk, so it may not lean on it) and stays unless the new
 * one beats it too. With `grow` (on unless NEUROCLAW_GROW_SKILLS=off) the skill starts
 * from a few neurons, or from the installed skill of that name, and grows only
 * where it stops getting better: see grow-skill.ts.
 */
export function makeNetSkill(model: OpenModel, modelDir: string, spec: { name: string; about?: string; train: Example[]; heldOut: Example[]; hidden?: number; general?: Example[]; own?: number; grow?: boolean }, o: RepeatOptions = {}): RepeatResult & { skill: NetSkill | null; dir: string | null; /** What was trained, kept or not. */ trained: NetSkill } {
  const all = model.netSkills as NetSkill[];
  const isOld = (s: NetSkill) => !!s.info && safeName(s.info.name) === safeName(spec.name) && s.side === "out";
  const old = all.find(isOld) ?? null;
  if (old) {
    model.netSkills = all.filter((s) => !isOld(s));
    model.resetCache();
    try {
      const r = makeSkill(model, modelDir, spec, o, old);
      if (!r.kept) model.netSkills = all;
      return r;
    } catch (err) { model.netSkills = all; throw err; } finally { model.resetCache(); }
  }
  return makeSkill(model, modelDir, spec, o, null);
}

function makeSkill(model: OpenModel, modelDir: string, spec: Parameters<typeof makeNetSkill>[2], o: RepeatOptions, old: NetSkill | null): ReturnType<typeof makeNetSkill> {
  const log = o.log ?? (() => {});
  const dim = model.config.dim;
  const grow = spec.grow ?? growSkillsOn();
  // Growing carries on from the installed skill when it reads the same numbers.
  const from = grow && old && old.info.dim === dim && (old.info.own ?? 0) === (spec.own ?? 0) ? old : null;
  let skill = new NetSkill({ name: spec.name, enabled: true, dim, hidden: from ? from.info.hidden : spec.hidden ?? (grow ? GROW_FROM : 64), baseLoss: 0, skillLoss: 0, rounds: 0, made: new Date().toISOString(), about: spec.about ?? "", ...(spec.own ? { own: spec.own } : {}) });
  const ins = skill.inputs;
  // The states the skill will read: after the islands and every skill already installed.
  const general = spec.general ?? GENERAL_TEXT;
  const generalTrain = positions(model, general.filter((_, i) => i % 2 === 0), o.states);
  const generalCount = generalTrain.length;
  const train = [...positions(model, spec.train, o.states), ...generalTrain];
  const held = positions(model, spec.heldOut, o.states);
  const heldGeneral = positions(model, general.filter((_, i) => i % 2 === 1), o.states);
  if (train.length === 0 || held.length === 0) throw new Error("a net skill needs training text and held-out text");
  const lossesOn = (ps: readonly Lesson[], by: NetSkill = skill) => {
    const xs = ps.map((p) => { const x = p.h.slice(); by.answer = p.answer; by.apply(x); return x; });
    return headLosses(model, xs, ps.map((p) => p.target), false).map((r) => r.loss);
  };
  const lossOn = (ps: typeof held, by: NetSkill = skill) => lossesOn(ps, by).reduce((a, b) => a + b, 0) / Math.max(1, ps.length);
  // The skill's own text decides; ordinary text may not get worse (a round
  // that makes it worse by more than 0.02 nats per piece counts as no better).
  let generalBase = 0;
  const heldLoss = () => {
    const own = lossOn(held);
    const gen = lossOn(heldGeneral);
    return gen > generalBase + 0.02 ? Infinity : own;
  };
  generalBase = lossOn(heldGeneral);
  const step = (batch: typeof train, opt: Adam) => {
    const grads = skill.params().map((p) => new Float32Array(p.length));
    const { hidden } = skill.info;
    const [gw1, gb1, gw2, gg] = grads;
    const runs = batch.map((p) => { skill.answer = p.answer; return skill.run(p.h); });
    const back = headLosses(model, batch.map((p, b) => p.h.map((v, i) => v + runs[b].gate * runs[b].o[i])), batch.map((p) => p.target), true);
    for (const [b, f] of runs.entries()) {
      const { dh } = back[b];
      // back through x += gate * o
      let dGate = 0;
      for (let i = 0; i < dim; i++) dGate += dh![i] * f.o[i];
      const dz = dGate * f.gate * (1 - f.gate);
      for (let i = 0; i < ins; i++) gg[i] += dz * f.a[i];
      gg[ins] += dz;
      const dr = new Float32Array(hidden);
      for (let i = 0; i < dim; i++) {
        const d = f.gate * dh![i];
        if (d === 0) continue;
        const row = i * hidden;
        for (let j = 0; j < hidden; j++) { gw2[row + j] += d * f.r[j]; dr[j] += d * skill.w2[row + j]; }
      }
      for (let j = 0; j < hidden; j++) {
        const sg = 1 / (1 + Math.exp(-f.u[j]));
        const du = dr[j] * sg * (1 + f.u[j] * (1 - sg));
        if (du === 0) continue;
        gb1[j] += du;
        const row = j * ins;
        for (let i = 0; i < ins; i++) gw1[row + i] += du * f.a[i];
      }
    }
    const inv = 1 / batch.length;
    for (const g of grads) for (let i = 0; i < g.length; i++) g[i] *= inv;
    opt.step(skill.params(), grads);
  };
  // The model without this skill, measured the same way (W2 = 0 adds nothing).
  const baseLoss = heldLoss();
  // The installed skill of this name, measured on the same text: what the new one has to beat as well.
  const oldLoss = old?.enabled ? lossOn(held, old) : Infinity;
  if (old?.enabled) { old.answer = null; log(`the "${spec.name}" that is installed scores ${oldLoss.toFixed(4)} here, the model without it ${baseLoss.toFixed(4)}`); }
  const passes = (count: number) => (lr: number, round: number) => {
    const opt = new Adam(skill.params(), lr);
    const batch = o.batch ?? 16;
    for (let pass = 0; pass < count; pass++) {
      const order = shuffle(train.slice(), round * 31 + pass);
      for (let i = 0; i < order.length; i += batch) step(order.slice(i, i + batch), opt);
    }
  };
  let result: RepeatResult;
  if (grow) {
    if (from) skill.restore(from.snapshot());
    // The same number of passes over the lessons as the plain loop gets, checked after each one.
    const rounds = o.rounds ?? GROW_ROUNDS;
    const ownLessons = train.slice(0, train.length - generalCount);
    result = growRepeat({
      baseLoss, startLoss: from ? heldLoss() : baseLoss, heldLoss, rounds, lr: o.lr ?? 1e-3, patience: o.patience ?? GROW_PATIENCE, minGain: o.minGain ?? 1e-3, shouldStop: o.shouldStop, log,
      get: () => skill, set: (s) => { skill = s; }, round: passes(o.passes ?? 1),
      grown: (s, count) => o.born !== "wrong" ? bornAnywhere(s, count) : bornFrom(s, ownLessons, count, (ps) => lossesOn(ps, s)),
    });
    if (result.kept) {
      const pruned = pruneIdle(skill, ownLessons, (s) => { const was = skill; skill = s; const l = heldLoss(); skill = was; return l; }, result.finalLoss);
      if (pruned.skill !== skill) {
        log(`pruned ${skill.info.hidden} -> ${pruned.skill.info.hidden} neurons: held-out ${result.finalLoss.toFixed(4)} -> ${pruned.loss.toFixed(4)}`);
        skill = pruned.skill;
        result.finalLoss = pruned.loss;
        result.growth!.push({ round: result.rounds.length, neurons: skill.info.hidden, why: "pruned" });
      }
    }
    skill.info.grew = [from?.info.grew ?? "", ...result.growth!.map((g) => g.neurons)].join(" ").trim();
  } else {
    result = repeat(baseLoss, heldLoss, () => skill.snapshot(), (s) => skill.restore(s), passes(o.passes ?? 3), o, log);
  }
  let oldStays = false;
  if (result.kept && old && !(result.finalLoss < oldLoss - (o.minGain ?? 1e-3))) {
    result.kept = false;
    oldStays = true;
    log(`it does not beat the "${spec.name}" that is installed (${oldLoss.toFixed(4)}): that one stays`);
  }
  skill.info.baseLoss = baseLoss;
  skill.info.skillLoss = result.finalLoss;
  skill.info.rounds = result.rounds.length;
  if (spec.own && result.kept) {
    // The AI has to be what helps: with its answer replaced by the average one, the skill must do worse.
    const mean = new Float32Array(spec.own);
    const said = train.filter((p) => p.answer);
    for (const p of said) for (let i = 0; i < mean.length; i++) mean[i] += p.answer![i] / said.length;
    skill.info.flatLoss = lossOn(held.map((p) => ({ ...p, answer: mean })));
    log(`with the AI's answer taken out: ${skill.info.flatLoss.toFixed(4)}`);
    if (!(result.finalLoss < skill.info.flatLoss - (o.minGain ?? 1e-3))) result.kept = false;
  }
  skill.answer = null;
  if (!result.kept) {
    if (!oldStays) log(`net skill "${spec.name}" did not beat the model without it${spec.own ? ", or not because of the AI behind it" : ""} (${baseLoss.toFixed(4)} -> ${result.finalLoss.toFixed(4)}): not installed`);
    return { ...result, skill: null, dir: null, trained: skill };
  }
  const dir = saveNetSkill(modelDir, skill);
  model.netSkills = [...model.netSkills, skill];
  model.resetCache();
  log(`net skill "${spec.name}" installed: held-out ${baseLoss.toFixed(4)} -> ${result.finalLoss.toFixed(4)} nats per piece`);
  return { ...result, skill, dir, trained: skill };
}

/** The repeat loop itself: rounds of training, each kept only if held-out loss went down. */
function repeat<S>(baseLoss: number, heldLoss: () => number, save: () => S, load: (s: S) => void, round: (lr: number, round: number) => void, o: RepeatOptions, log: (s: string) => void): RepeatResult {
  let best = baseLoss, bestState = save(), lr = o.lr ?? 1e-3, misses = 0;
  const rounds: RepeatResult["rounds"] = [];
  for (let r = 1; r <= (o.rounds ?? 6); r++) {
    if (o.shouldStop?.()) break;
    round(lr, r);
    const loss = heldLoss();
    const kept = loss < best;
    rounds.push({ round: r, loss, kept });
    log(`round ${r}: held-out ${loss.toFixed(4)} (best ${best.toFixed(4)}) ${kept ? "kept" : "rolled back"}`);
    if (kept) { best = loss; bestState = save(); misses = 0; }
    else { load(bestState); lr /= 2; if (++misses >= (o.patience ?? 2)) break; }
  }
  load(bestState);
  const kept = best < baseLoss - (o.minGain ?? 1e-3);
  return { kept, baseLoss, finalLoss: best, rounds };
}

/**
 * Train one of the base model's own islands (in the last layer) on `train`,
 * in the repeat loop, keeping it only if `heldOut` scores better. Only its
 * down matrix (what it writes into the shared output) changes. The new
 * values are saved to the island's down.txt when kept.
 */
export function trainIsland(model: OpenModel, index: number, spec: { train: Example[]; heldOut: Example[] }, o: RepeatOptions = {}): RepeatResult & { uses: number } {
  const log = o.log ?? (() => {});
  const skills = model.netSkills;
  model.netSkills = []; // the base model is trained on its own
  try {
    const down = model.islandDown(index);
    const { rows, cols } = down;
    const W = down.values.slice();
    const original = down.values.slice();
    // Where the island answers in the training text.
    const trainRows: Array<{ h: Float32Array; target: number; weight: number; act: Float32Array }> = [];
    for (const { ids, from } of examples(model, spec.train)) {
      const cap = model.captureIsland(index, ids);
      for (const r of cap.rows) if (r.pos + 1 < ids.length && r.pos + 1 >= from) trainRows.push({ h: cap.states[r.pos], target: ids[r.pos + 1], weight: r.weight, act: r.act });
    }
    const heldIds = examples(model, spec.heldOut);
    const heldLoss = () => {
      let total = 0, n = 0;
      for (const { ids, from } of heldIds) {
        const hs = model.hiddenStates(ids);
        for (let i = Math.max(0, from - 1); i + 1 < ids.length; i++) { total += model.headLoss(hs[i], ids[i + 1], false).loss; n++; }
      }
      return total / Math.max(1, n);
    };
    const baseLoss = heldLoss();
    if (trainRows.length === 0) {
      log(`island ${index} does not answer anywhere in the training text: nothing to train`);
      return { kept: false, baseLoss, finalLoss: baseLoss, rounds: [], uses: 0 };
    }
    // The island's change moves the final state by weight * dDown * act; the
    // state the training rows recorded already holds the island's current answer.
    const result = repeat(baseLoss, () => { model.setIslandDown(index, W); return heldLoss(); }, () => W.slice(), (s) => { W.set(s); model.setIslandDown(index, W); }, (lr, round) => {
      const opt = new Adam([W], lr);
      const batch = o.batch ?? 16;
      for (let pass = 0; pass < (o.passes ?? 3); pass++) {
        const order = shuffle(trainRows.slice(), round * 17 + pass);
        for (let i = 0; i < order.length; i += batch) {
          const g = new Float32Array(W.length);
          const part = order.slice(i, i + batch);
          for (const p of part) {
            // the state with this island's current values instead of the ones it was recorded with
            const x = p.h.slice();
            for (let rr = 0; rr < rows; rr++) {
              let d = 0;
              for (let k = 0; k < cols; k++) d += (W[rr * cols + k] - original[rr * cols + k]) * p.act[k];
              x[rr] += p.weight * d;
            }
            const { dh } = model.headLoss(x, p.target, true);
            for (let rr = 0; rr < rows; rr++) {
              const d = p.weight * dh![rr] / part.length;
              if (d === 0) continue;
              for (let k = 0; k < cols; k++) g[rr * cols + k] += d * p.act[k];
            }
          }
          opt.step([W], [g]);
        }
      }
    }, o, log);
    if (result.kept) {
      writeMatrix(path.dirname(down.file), "down", rows, cols, (start, n) => W.subarray(start * cols, (start + n) * cols));
      log(`island ${index} trained and saved: held-out ${baseLoss.toFixed(4)} -> ${result.finalLoss.toFixed(4)}`);
    } else {
      model.setIslandDown(index, original);
      log(`island ${index} did not get better: left as it was`);
    }
    return { ...result, uses: trainRows.length };
  } finally {
    model.netSkills = skills;
    model.resetCache();
  }
}


/**
 * The model makes its own net skill from notes (facts it was told, a task's
 * findings): for each note it writes questions the note answers, builds chat
 * turns where the note is the answer, trains a skill on them in the repeat
 * loop and installs it only if it answers held-out questions better.
 * One question per note is held out; the rest, and the notes themselves,
 * are trained on.
 *
 * Growing (grow-skill.ts), a skill keeps its notes beside it in notes.txt, on
 * this computer only: when it is extended with new ones it goes over the old
 * ones too, or it would forget them.
 */
export function makeSkillFromNotes(model: OpenModel, modelDir: string, spec: { name: string; about?: string; notes: string[]; questionsPerNote?: number; hidden?: number }, o: RepeatOptions = {}): ReturnType<typeof makeNetSkill> & { questions: Array<{ note: string; question: string }> } {
  const log = o.log ?? (() => {});
  const per = Math.max(2, spec.questionsPerNote ?? 3);
  const end = model.pieces.idOf("<|im_end|>");
  const train: Example[] = [], held: Example[] = [];
  const questions: Array<{ note: string; question: string }> = [];
  const saved = model.netSkills;
  const grow = growSkillsOn();
  const notes = grow ? [...new Set([...skillNotes(modelDir, spec.name), ...spec.notes.map((n) => n.replace(/\s*\n\s*/g, " ").trim())])].filter(Boolean) : spec.notes;
  model.netSkills = saved.filter((s) => s.enabled);
  for (const note of notes) {
    const asked = new Set<string>();
    for (let k = 0; k < per * 2 && asked.size < per; k++) {
      const ids = turnIds(model, [{ role: "user", content: `Write one short question, asked by the person this is about, that this sentence answers. Reply with only the question.\n\n${note}` }]);
      const q = model.generate(ids, { maxTokens: 40, temperature: k === 0 ? 0 : 0.8, seed: k + 1 }).text.split("\n")[0].trim();
      if (q.length > 3 && q.endsWith("?")) asked.add(q);
    }
    const list = [...asked];
    if (list.length === 0) list.push(`What do you know about this: ${note.split(" ").slice(0, 4).join(" ")}?`);
    list.forEach((q, i) => {
      questions.push({ note, question: q });
      const prompt = turnIds(model, [{ role: "user", content: q }]);
      const ex = { ids: [...prompt, ...model.pieces.encode(note), ...(end >= 0 ? [end] : [])], from: prompt.length };
      (i === 0 && list.length > 1 ? held : train).push(ex);
    });
    train.push(note);
  }
  model.netSkills = saved;
  model.resetCache();
  log(`wrote ${questions.length} questions for ${notes.length} notes`);
  const made = makeNetSkill(model, modelDir, { name: spec.name, about: spec.about, train, heldOut: held, hidden: spec.hidden }, o);
  if (grow && made.dir) writeFileSync(path.join(made.dir, NOTES_FILE), notes.join("\n") + "\n");
  return { ...made, questions };
}
