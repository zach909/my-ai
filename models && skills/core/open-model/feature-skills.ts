/**
 * NeuroClaw's own features as net skills (Zach, Dec 16: "make NeuroClaw
 * net-skill like extension builder etc").
 *
 * Each feature of the harness (the extension builder's tools, skins, pictures
 * and connectors, the password keeper, the context cleaner, self-started
 * tasks, KOS, files, the shell, the web, memory ...) is one skill: a neuron on
 * Kimi's state with a gate. It sits shut until a request needs that feature,
 * like an island that the router does not pick. When it wakes, its tools are
 * brought in and offered to Kimi; when it stays shut, Kimi never even reads
 * them (feature-defs in feature-skills-data.ts say which tools are whose).
 * So the tool list Kimi has to read shrinks from every tool to the few the
 * request needs, and an ordinary chat message gets no tools at all.
 *
 * The skills are connected to each other: each one's answer goes, weighted,
 * into every other one's (a skin request wakes the picture skill a little,
 * because skins often use pictures), and those weights are learned with the
 * rest, so the skills grow together. They read the state Kimi's islands and
 * every installed net skill wrote, so they are connected to those too.
 *
 *   f      = [state after the last piece, mean state over the request], each rms-scaled
 *   z0_i   = w_i . f + b_i                          (skill i on its own)
 *   z_i    = z0_i + sum_j c_ij sigmoid(z0_j)        (what the other skills say)
 *   wake_i = sigmoid(z_i) >= threshold_i
 *
 * New skills grow in: a tool the AI made with the extension builder gets a
 * skill of its own (grow), which starts untaught and so always awake (its
 * tool is always offered) until the next teaching run gives it a gate.
 *
 * A skill can also wake by examples (ExampleNeurons): one neuron for each request it was shown, nothing trained. On the
 * real Moonlight that found 83 of 103 needed skills in requests never seen, the trained gates 61 (Dec 26, 29 skills).
 * Teaching tries both and keeps the better one.
 *
 * Taught by the repeat loop (`node scripts/open-model.mjs feature-skills`):
 * passes over requests, keeping the round that scores best on requests it did
 * not train on, then the whole thing is scored on requests held out from all
 * of that. Saved as readable text: net-skills/features/features.txt.
 *
 * Off unless NEUROCLAW_FEATURE_SKILLS=on: until it is shown to help on the
 * real Kimi, every tool is offered as before.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { netSkillsDir } from "./net-skills.js";
import { commandTurns } from "./command-io.js";
import { aiSkillOn } from "../ai-skill-switch.js";
import { featureDefs, type FeatureDef, type FeatureExample } from "./feature-skills-data.js";

export { FEATURES, FEATURE_EXAMPLES, RUNTIME_FEATURES, featureDefs, featureExamples, splitExamples, type FeatureDef, type FeatureExample } from "./feature-skills-data.js";

export function featureSkillsOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return /^(1|on|true|yes)$/i.test((env.NEUROCLAW_FEATURE_SKILLS ?? "").trim()) && aiSkillOn("features");
}
export function featureSkillsFile(modelDir: string): string { return path.join(netSkillsDir(modelDir), "features", "features.txt"); }

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

function rmsScaled(v: Float32Array, out: Float32Array, at: number): void {
  let ss = 0;
  for (let i = 0; i < v.length; i++) ss += v[i] * v[i];
  const r = 1 / Math.sqrt(ss / v.length + 1e-6);
  for (let i = 0; i < v.length; i++) out[at + i] = v[i] * r;
}

/** What the skills read: Kimi's state after the request's last piece and its mean state over the request. */
export function stateFeatures(states: Float32Array[]): Float32Array {
  const dim = states[0]?.length ?? 0;
  const f = new Float32Array(dim * 2);
  if (!dim) return f;
  const mean = new Float32Array(dim);
  for (const h of states) for (let i = 0; i < dim; i++) mean[i] += h[i] / states.length;
  rmsScaled(states[states.length - 1], f, 0);
  rmsScaled(mean, f, dim);
  return f;
}

/** What a model needs to give the skills: its state for each piece of a request, in its own chat format. */
export interface StateModel {
  hiddenStates(ids: number[]): Float32Array[];
  chatIds?(turns: Array<{ role: string; content: string }>): number[];
  /** Kimi: the states of `rest` after `opening`, reading the opening only once for many requests, through `upTo` layers. */
  hiddenStatesAfter?(opening: number[], rest: number[], upTo?: number): Float32Array[];
  readonly layerCount?: number;
}

/**
 * The layer the skills read Kimi's state at: a third of the way up by default (NEUROCLAW_FEATURE_LAYER sets it; 0 =
 * the final state). Deciding which feature a request needs does not take the whole model, and the islands of the
 * first third fit in memory, so a read costs a fraction of a full one.
 */
export function featureLayer(model: StateModel, env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.NEUROCLAW_FEATURE_LAYER);
  if (env.NEUROCLAW_FEATURE_LAYER !== undefined && env.NEUROCLAW_FEATURE_LAYER !== "" && Number.isInteger(n) && n >= 0) return n;
  return model.layerCount && model.hiddenStatesAfter ? Math.ceil(model.layerCount / 3) : 0;
}

const openings = new WeakMap<object, number[]>(), codeOpenings = new WeakMap<object, number[]>();
/** A request in the model's chat format: as command code, hear(`..`), or as a plain turn. */
const asked = (model: StateModel, text: string, code: boolean): number[] => {
  const turn = [{ role: "user" as const, content: text }];
  return model.chatIds!(code ? commandTurns(turn) : turn);
};
/** The pieces every request starts with in this model's chat format (the same for every message). */
function chatOpening(model: StateModel, code: boolean): number[] {
  const known = code ? codeOpenings : openings;
  let o = known.get(model);
  if (!o) {
    const a = asked(model, "a", code), b = asked(model, "b", code);
    let n = 0;
    while (n < a.length && n < b.length && a[n] === b[n]) n++;
    o = a.slice(0, n);
    known.set(model, o);
  }
  return o;
}

/**
 * The skills' input for one request: the user's message in the model's own chat format, read by the model. Only the
 * request's own pieces (and the end of its turn) count: the chat opening is the same for every message. `code` as the skills
 * were taught (FeatureSkills.code).
 */
export function requestFeatures(model: StateModel, text: string, layer = 0, code = false): Float32Array {
  if (!model.chatIds) throw new Error("this model has no chat format");
  const ids = asked(model, text, code);
  const opening = chatOpening(model, code);
  const same = opening.length < ids.length && opening.every((v, i) => ids[i] === v);
  if (same && model.hiddenStatesAfter) return stateFeatures(model.hiddenStatesAfter(opening, ids.slice(opening.length), layer > 0 ? layer : Infinity));
  const states = model.hiddenStates(ids);
  return stateFeatures(same ? states.slice(opening.length) : states);
}

/**
 * The plain baseline the skills must beat: the request's bytes, as hashed
 * counts of each three-byte run (no model at all). Taught by the same loop.
 */
export function byteFeatures(text: string, size = 2048): Float32Array {
  const b = new TextEncoder().encode(` ${text.toLowerCase()} `);
  const f = new Float32Array(size);
  for (let i = 0; i + 2 < b.length; i++) {
    let h = 2166136261;
    for (let k = 0; k < 3; k++) h = Math.imul(h ^ b[i + k], 16777619);
    f[(h >>> 0) % size] += 1;
  }
  let ss = 0;
  for (const v of f) ss += v * v;
  const r = 1 / Math.sqrt(ss / size + 1e-9);
  for (let i = 0; i < size; i++) f[i] *= r;
  return f;
}

export interface SkillRow extends FeatureDef { threshold: number; taught: boolean }

/** One example neuron: opens on requests like the one it was made from. `skills` empty: an ordinary message, which keeps the others shut. */
export interface ExampleNeuron { skills: string[]; key: Int8Array }
/**
 * The other way a skill can wake: one neuron for each example instead of one trained gate. A gate has thousands of
 * weights to learn from a handful of examples; an example neuron has none. A skill's answer is the mean of its
 * MOST_ALIKE closest neurons, and it wakes when that is OPENS_AT or more and within NEAR_BEST of the best skill's.
 * The three numbers were chosen by cross-validation on the teaching requests, never on the held-out ones.
 */
export interface ExampleNeurons { /** Where in the input the part they read starts (the mean state). */ from: number; mean: Float32Array; list: ExampleNeuron[] }
const MOST_ALIKE = 3, OPENS_AT = 0.25, NEAR_BEST = 0.06, MOST_AWAKE = 3;

/** The input as the example neurons see it: what all requests share is taken away, and only the direction counts. */
function towards(f: Float32Array, from: number, mean: Float32Array): Float32Array {
  const u = new Float32Array(mean.length);
  let ss = 0;
  for (let i = 0; i < u.length; i++) { u[i] = f[from + i] - mean[i]; ss += u[i] * u[i]; }
  const k = 1 / Math.sqrt(ss + 1e-12);
  for (let i = 0; i < u.length; i++) u[i] *= k;
  return u;
}

export function exampleNeurons(data: Array<{ f: Float32Array; skills: string[] }>, from: number): ExampleNeurons {
  const mean = new Float32Array(data[0].f.length - from);
  for (const d of data) for (let i = 0; i < mean.length; i++) mean[i] += d.f[from + i] / data.length;
  return {
    from, mean, list: data.map((d) => {
      const u = towards(d.f, from, mean);
      let max = 1e-12;
      for (const x of u) max = Math.max(max, Math.abs(x));
      return { skills: d.skills, key: Int8Array.from(u, (x) => Math.round((x / max) * 127)) };
    }),
  };
}

export class FeatureSkills {
  /** w: one row of input weights per skill; c: skill-to-skill connections (row = listener). */
  /** The layer of the model the skills read (0 = its final state). */
  layer = 0;
  /** Taught on requests as command code (since 2026-12-31). A file from before was taught on plain turns and is read so. */
  code = false;
  /** Set when the example neurons did better than the trained gates in teaching: then they decide who wakes. */
  examples: ExampleNeurons | null = null;
  constructor(public skills: SkillRow[], public inputs: number, public w: Float32Array[], public b: Float32Array, public c: Float32Array[], public source = "kimi") {}

  static blank(defs: FeatureDef[], inputs: number, source = "kimi"): FeatureSkills {
    const n = defs.length;
    return new FeatureSkills(defs.map((d) => ({ ...d, threshold: 0.5, taught: false })), inputs,
      defs.map(() => new Float32Array(inputs)), new Float32Array(n).fill(-2), defs.map(() => new Float32Array(n)), source);
  }

  get names(): string[] { return this.skills.map((s) => s.name); }

  /** Each skill's own answer before the others are heard. */
  private first(f: Float32Array): Float32Array {
    const z = new Float32Array(this.skills.length);
    for (let i = 0; i < z.length; i++) { let s = this.b[i]; const w = this.w[i]; for (let k = 0; k < this.inputs; k++) s += w[k] * f[k]; z[i] = s; }
    return z;
  }

  /** How awake each skill is (0..1) for this input; untaught skills are always fully awake. */
  probs(f: Float32Array): number[] {
    const z0 = this.first(f), p0 = Array.from(z0, sigmoid);
    return this.skills.map((s, i) => {
      if (!s.taught) return 1;
      let z = z0[i];
      for (let j = 0; j < p0.length; j++) z += this.c[i][j] * p0[j];
      return sigmoid(z);
    });
  }

  /** The skills that wake for this input. */
  wake(f: Float32Array): string[] {
    if (this.examples) return this.wakeByExamples(this.examples, f);
    const p = this.probs(f);
    return this.skills.filter((s, i) => p[i] >= s.threshold).map((s) => s.name);
  }

  private wakeByExamples(ex: ExampleNeurons, f: Float32Array): string[] {
    const u = towards(f, ex.from, ex.mean), likeness = new Map<string, number[]>();
    for (const n of ex.list) {
      let s = 0, ss = 0;
      for (let i = 0; i < u.length; i++) { s += n.key[i] * u[i]; ss += n.key[i] * n.key[i]; }
      s /= Math.sqrt(ss || 1);
      for (const name of n.skills.length ? n.skills : [""]) likeness.set(name, [...(likeness.get(name) ?? []), s]);
    }
    const answers = [...likeness].map(([name, all]) => {
      const top = all.sort((a, b) => b - a).slice(0, MOST_ALIKE);
      return { name, z: top.reduce((a, b) => a + b, 0) / top.length };
    }).sort((a, b) => b.z - a.z);
    const awake = new Set(answers.filter((a) => a.z >= OPENS_AT && a.z >= answers[0].z - NEAR_BEST).slice(0, MOST_AWAKE).map((a) => a.name));
    return this.skills.filter((s) => !s.taught || awake.has(s.name)).map((s) => s.name);
  }

  /** Add a skill (a new feature, or a tool the AI made): untaught, so awake until taught. Connected to every other with weight 0. */
  grow(def: FeatureDef): boolean {
    if (this.skills.some((s) => s.name === def.name)) return false;
    this.skills.push({ ...def, threshold: 0.5, taught: false });
    this.w.push(new Float32Array(this.inputs));
    const b = new Float32Array(this.skills.length); b.set(this.b); b[b.length - 1] = -2; this.b = b;
    this.c = this.c.map((row) => { const r = new Float32Array(this.skills.length); r.set(row); return r; });
    this.c.push(new Float32Array(this.skills.length));
    return true;
  }

  /** Every tool some skill owns. */
  ownedTools(): Set<string> { return new Set(this.skills.flatMap((s) => s.tools)); }

  /** The tools to offer: those of the skills that woke, and every tool no skill owns (always offered). */
  toolsFor(woke: string[], allTools: string[]): string[] {
    const owned = this.ownedTools(), on = new Set(this.skills.filter((s) => woke.includes(s.name)).flatMap((s) => s.tools));
    return allTools.filter((t) => !owned.has(t) || on.has(t));
  }

  toText(about = ""): string {
    const row = (v: Float32Array) => Array.from(v, (x) => +x.toPrecision(6)).join(" ");
    const lines = [
      "# NeuroClaw's features as net skills (feature-skills.ts). Each skill: wake = sigmoid(bias + weights . f + sum_j connect_j * own_j) >= threshold,",
      "# where f = Kimi's rms-scaled state after the request then its mean state, and own_j = sigmoid(bias_j + weights_j . f) of skill j.",
      about ? `# ${about}` : "",
      `inputs ${this.inputs}`, `source ${this.source}`, `layer ${this.layer}`, `reads ${this.code ? "commands" : "plain"}`, `skills ${this.skills.length}`,
    ];
    this.skills.forEach((s, i) => {
      lines.push(`skill ${s.name}`, `about ${s.about}`, `tools ${s.tools.join(" ")}`, `taught ${s.taught}`, `threshold ${+s.threshold.toFixed(4)}`, `bias ${+this.b[i].toPrecision(6)}`,
        `connect ${row(this.c[i])}`, `weights ${row(this.w[i])}`);
    });
    if (this.examples) {
      lines.push(`examples ${this.examples.list.length}`, `examples-from ${this.examples.from}`, `examples-mean ${row(this.examples.mean)}`);
      for (const n of this.examples.list) lines.push(`example ${n.skills.join("+") || "-"} ${n.key.join(" ")}`);
    }
    return lines.filter(Boolean).join("\n") + "\n";
  }

  static fromText(text: string): FeatureSkills {
    const lines = text.split("\n");
    const head = (k: string) => lines.find((l) => l.startsWith(`${k} `))?.slice(k.length + 1) ?? "";
    const inputs = Number(head("inputs")), n = Number(head("skills"));
    const nums = (s: string) => Float32Array.from(s.trim().split(/\s+/).filter(Boolean).map(Number));
    const skills: SkillRow[] = [], w: Float32Array[] = [], c: Float32Array[] = [], b: number[] = [];
    let cur: Record<string, string> | null = null;
    const flush = () => {
      if (!cur) return;
      skills.push({ name: cur.skill, about: cur.about ?? "", tools: (cur.tools ?? "").split(/\s+/).filter(Boolean), taught: cur.taught === "true", threshold: Number(cur.threshold ?? 0.5) });
      b.push(Number(cur.bias ?? -2));
      const wr = nums(cur.weights ?? ""), cr = nums(cur.connect ?? "");
      w.push(wr.length === inputs ? wr : new Float32Array(inputs));
      c.push(cr);
    };
    for (const l of lines) {
      if (l.startsWith("#") || l.startsWith("example") || !l.trim()) continue;
      const i = l.indexOf(" "), k = i < 0 ? l : l.slice(0, i), v = i < 0 ? "" : l.slice(i + 1);
      if (k === "skill") { flush(); cur = { skill: v }; } else if (cur) cur[k] = v;
    }
    flush();
    if (!inputs || skills.length !== n) throw new Error("the feature skills file is damaged");
    const fixed = c.map((r) => { const o = new Float32Array(n); o.set(r.subarray(0, n)); return o; });
    const fs = new FeatureSkills(skills, inputs, w, Float32Array.from(b), fixed, head("source") || "kimi");
    fs.layer = Number(head("layer")) || 0;
    fs.code = head("reads").trim() === "commands";
    if (head("examples")) {
      const mean = nums(head("examples-mean"));
      const list = lines.filter((l) => l.startsWith("example ")).map((l) => {
        const [, names, ...key] = l.trim().split(" ");
        return { skills: names === "-" ? [] : names.split("+"), key: Int8Array.from(key, Number) };
      });
      if (list.length !== Number(head("examples")) || list.some((n) => n.key.length !== mean.length)) throw new Error("the feature skills file is damaged");
      fs.examples = { from: Number(head("examples-from")), mean, list };
    }
    return fs;
  }
}

export function saveFeatureSkills(modelDir: string, fs: FeatureSkills, about = ""): string {
  const f = featureSkillsFile(modelDir);
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, fs.toText(about));
  return f;
}
export function loadFeatureSkills(modelDir: string): FeatureSkills | null {
  const f = featureSkillsFile(modelDir);
  return existsSync(f) ? FeatureSkills.fromText(readFileSync(f, "utf8")) : null;
}

// ---------------------------------------------------------------- teaching

export interface Labelled { f: Float32Array; skills: string[]; text?: string }

export interface FeatureReport {
  requests: number;
  /** Requests where exactly the needed skills woke. */
  exact: number;
  /** Needed skills that woke, of all needed. */
  found: number; needed: number;
  /** Skills that woke when not needed, of all chances to. */
  extra: number; chances: number;
  /** Plain messages (no feature) where every gate stayed shut. */
  quiet: number; plain: number;
  /** Per skill: needed and found, woke when not needed. */
  perSkill: Record<string, { needed: number; found: number; extra: number }>;
  /** Requests whose needed skills did not all wake (what Kimi would have lacked). */
  misses: Array<{ text: string; needed: string[]; woke: string[] }>;
}

export function scoreFeatureSkills(fs: FeatureSkills, data: Labelled[]): FeatureReport {
  const r: FeatureReport = { requests: 0, exact: 0, found: 0, needed: 0, extra: 0, chances: 0, quiet: 0, plain: 0, perSkill: {}, misses: [] };
  for (const s of fs.skills) r.perSkill[s.name] = { needed: 0, found: 0, extra: 0 };
  for (const d of data) {
    const woke = fs.wake(d.f), need = new Set(d.skills);
    r.requests++;
    if (woke.length === need.size && woke.every((w) => need.has(w))) r.exact++;
    if (!need.size) { r.plain++; if (!woke.length) r.quiet++; }
    for (const s of fs.skills) {
      const ps = r.perSkill[s.name];
      if (need.has(s.name)) { r.needed++; ps.needed++; if (woke.includes(s.name)) { r.found++; ps.found++; } }
      else { r.chances++; if (woke.includes(s.name)) { r.extra++; ps.extra++; } }
    }
    if ([...need].some((n) => !woke.includes(n))) r.misses.push({ text: d.text ?? "", needed: [...need], woke });
  }
  return r;
}

export function reportLine(r: FeatureReport): string {
  const pc = (a: number, b: number) => `${a}/${b} (${b ? Math.round((100 * a) / b) : 0}%)`;
  return `exact ${pc(r.exact, r.requests)}, needed skills woke ${pc(r.found, r.needed)}, extra wakes ${pc(r.extra, r.chances)}, plain chat left alone ${pc(r.quiet, r.plain)}`;
}

/** A single number to pick rounds by: needed skills found, plus exact requests, minus extra wakes (each extra costs more, as there are fifteen chances a request for one). */
function value(r: FeatureReport): number {
  return r.found / Math.max(1, r.needed) + r.exact / Math.max(1, r.requests) - 2 * r.extra / Math.max(1, r.chances);
}

export interface TeachOptions { /** Try example neurons as well, reading the input from here on (the mean state's half); the better way is kept. */ examplesFrom?: number; rounds?: number; passes?: number; rate?: number; l2?: number; log?: (s: string) => void; seed?: number }

/**
 * Teach every skill and the connections between them, together (they grow
 * together). `train` is split again: 4 parts teach, 1 part picks the best
 * round, so the held-out requests (scored by the caller) never steer it.
 */
export function teachFeatureSkills(defs: FeatureDef[], train: Labelled[], o: TeachOptions = {}, start?: FeatureSkills): { skills: FeatureSkills; check: FeatureReport } {
  if (!train.length) throw new Error("no requests to teach on");
  const inputs = train[0].f.length;
  const fs = start && start.inputs === inputs ? start : FeatureSkills.blank(defs, inputs);
  for (const d of defs) fs.grow(d);
  fs.examples = null; // the gates are taught and scored first
  const n = fs.skills.length;
  const fit = train.filter((_, i) => i % 5 !== 4), pick = train.filter((_, i) => i % 5 === 4);
  // Positives are rare (one or two skills of sixteen per request), so they weigh more.
  const pos = new Float32Array(n);
  for (const d of fit) for (const s of d.skills) { const i = fs.names.indexOf(s); if (i >= 0) pos[i]++; }
  const wPos = Array.from(pos, (p) => (p ? Math.min(8, (fit.length - p) / p) : 1));
  // Adam over every weight.
  const params: Float32Array[] = [...fs.w, fs.b, ...fs.c];
  const m = params.map((p) => new Float32Array(p.length)), v = params.map((p) => new Float32Array(p.length));
  let t = 0;
  const rate0 = o.rate ?? 0.01, l2 = o.l2 ?? 1e-3;
  for (const s of fs.skills) s.taught = true;
  const save = () => params.map((p) => p.slice());
  const load = (s: Float32Array[]) => params.forEach((p, i) => p.set(s[i]));
  const checkOn = pick.length ? pick : fit;
  let best = { state: save(), v: value(scoreFeatureSkills(fs, checkOn)) };
  let seed = o.seed ?? 11;
  const order = fit.map((_, i) => i);
  const batch = 16;
  let rate = rate0, misses = 0;
  for (let round = 1; round <= (o.rounds ?? 12); round++) {
    for (let pass = 0; pass < (o.passes ?? 5); pass++) {
      for (let i = order.length - 1; i > 0; i--) { seed = (seed * 1103515245 + 12345) >>> 0; const j = seed % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
      for (let s0 = 0; s0 < order.length; s0 += batch) {
        const g = params.map((p) => new Float32Array(p.length));
        const gw = g.slice(0, n), gb = g[n], gc = g.slice(n + 1);
        const part = order.slice(s0, s0 + batch);
        for (const k of part) {
          const d = fit[k], f = d.f;
          const z0 = new Float32Array(n);
          for (let i = 0; i < n; i++) { let s = fs.b[i]; const w = fs.w[i]; for (let q = 0; q < inputs; q++) s += w[q] * f[q]; z0[i] = s; }
          const p0 = Array.from(z0, sigmoid);
          const dz = new Float32Array(n);
          for (let i = 0; i < n; i++) {
            let z = z0[i];
            for (let j = 0; j < n; j++) z += fs.c[i][j] * p0[j];
            const y = d.skills.includes(fs.skills[i].name) ? 1 : 0;
            dz[i] = (sigmoid(z) - y) * (y ? wPos[i] : 1);
          }
          // back through the connections to each skill's own answer
          const dz0 = Float32Array.from(dz);
          for (let j = 0; j < n; j++) {
            let s = 0;
            for (let i = 0; i < n; i++) { if (i === j) continue; s += dz[i] * fs.c[i][j]; gc[i][j] += dz[i] * p0[j]; }
            dz0[j] += s * p0[j] * (1 - p0[j]);
          }
          for (let i = 0; i < n; i++) { gb[i] += dz0[i]; const gr = gw[i]; for (let q = 0; q < inputs; q++) gr[q] += dz0[i] * f[q]; }
        }
        for (let i = 0; i < n; i++) gc[i][i] = 0;
        t++;
        const c1 = 1 - 0.9 ** t, c2 = 1 - 0.999 ** t;
        params.forEach((p, pi) => {
          const gg = g[pi], mm = m[pi], vv = v[pi], decay = pi === n ? 0 : l2;
          for (let q = 0; q < p.length; q++) {
            const gq = gg[q] / part.length + decay * p[q];
            mm[q] = 0.9 * mm[q] + 0.1 * gq;
            vv[q] = 0.999 * vv[q] + 0.001 * gq * gq;
            p[q] -= (rate * (mm[q] / c1)) / (Math.sqrt(vv[q] / c2) + 1e-8);
          }
        });
        for (let i = 0; i < n; i++) fs.c[i][i] = 0;
      }
    }
    const sc = scoreFeatureSkills(fs, checkOn), val = value(sc);
    const kept = val > best.v;
    o.log?.(`round ${round}: check ${reportLine(sc)} ${kept ? "kept" : "rolled back"}`);
    if (kept) { best = { state: save(), v: val }; misses = 0; }
    else { load(best.state); rate /= 2; if (++misses >= 3) break; }
  }
  load(best.state);
  // Each skill's threshold: the lowest that keeps its extra wakes on the teaching requests rare,
  // because a missing tool hurts more than an extra one offered.
  fs.skills.forEach((s, i) => {
    let bestT = 0.5, bestV = -Infinity;
    for (const th of [0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7]) {
      let tp = 0, fn = 0, fp = 0;
      for (const d of fit) {
        const p = fs.probs(d.f)[i] >= th, y = d.skills.includes(s.name);
        if (y && p) tp++; else if (y) fn++; else if (p) fp++;
      }
      const f2 = (5 * tp) / Math.max(1, 5 * tp + 4 * fn + fp);
      if (f2 > bestV + 1e-9) { bestV = f2; bestT = th; }
    }
    s.threshold = bestT;
  });
  const gates = scoreFeatureSkills(fs, checkOn);
  if (o.examplesFrom === undefined) return { skills: fs, check: gates };
  fs.examples = exampleNeurons(fit, o.examplesFrom);
  const examples = scoreFeatureSkills(fs, checkOn), better = value(examples) > value(gates);
  o.log?.(`one neuron an example: check ${reportLine(examples)}; trained gates: ${reportLine(gates)}; ${better ? "the example neurons are" : "the gates are"} kept`);
  // Nothing is trained in them, so the requests they were checked on join them.
  fs.examples = better ? exampleNeurons(train, o.examplesFrom) : null;
  return { skills: fs, check: better ? examples : gates };
}

/** The skills on top of a model, when the flag is on and they have been taught: which tools to offer for a request. */
export function featurePickerFor(modelDir: string): ((model: StateModel, text: string) => string[]) | null {
  if (!featureSkillsOn()) return null;
  const fs = loadFeatureSkills(modelDir);
  if (!fs || fs.source !== "kimi") return null;
  return (model, text) => fs.wake(requestFeatures(model, text, fs.layer, fs.code));
}

/** Default definitions plus any made tools, as skills. */
export function defsWithMadeTools(made: Array<{ name: string; description: string }>): FeatureDef[] {
  return [...featureDefs(), ...made.map((t) => ({ name: `made-${t.name.replace(/_/g, "-")}`, tools: [t.name], about: `a tool the AI made: ${t.description.slice(0, 120)}` }))];
}

/** A made tool's own examples: its description, and anything the caller adds (requests the model wrote, the task it came from). */
export function madeToolExamples(made: Array<{ name: string; description: string; examples?: string[] }>): FeatureExample[] {
  return made.flatMap((t) => [t.description, ...(t.examples ?? [])].filter(Boolean).map((text) => ({ text, skills: [`made-${t.name.replace(/_/g, "-")}`] })));
}
