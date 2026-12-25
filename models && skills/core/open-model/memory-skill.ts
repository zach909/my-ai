/**
 * Memory as a net skill (Zach, Dec 25: "make net-skill: memory").
 *
 * Each thing Kimi should remember becomes a few neurons of its own on Kimi's final state, in Kimi's own dimension
 * like every net skill:
 *
 *   key    the state Kimi is in where the remembered words belong
 *   value  the direction in Kimi's output layer of the piece that comes next there
 *
 * When Kimi's state looks like a key, that neuron opens and pushes the state toward its piece; once the first word is
 * out, the next state looks like the next key, and the memory carries on by itself. Nothing looks like a key: every
 * neuron is shut and Kimi's numbers are the same, bit for bit.
 *
 * Nothing is trained. A memory is written once (Kimi asks itself questions the note answers, answers them with the
 * note in front of it, and the states it has WITHOUT the note become the keys), and forgetting a note deletes exactly
 * its neurons. How alike is alike enough is set per neuron: more alike than any state of ordinary talk is to it.
 *
 * On disk: <model>/net-skills/memory/memory.txt, one line per neuron under the note it belongs to. The notes can be
 * read there. They are the person's own words: this skill is never shared (shared-learning.ts sends only trained
 * net skills, by name).
 *
 * On by default. Set NEUROCLAW_MEMORY_SKILL=off to disable it. The other memory, kimi-memory.ts, keeps a snapshot
 * of Kimi's state after reading its notes; that one costs context, this one does not.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ChatTurn } from "./chat-format.js";
import { GENERAL_TEXT, netSkillsDir } from "./net-skills.js";

export function memorySkillOn(): boolean { return !/^(0|off|false|no)$/i.test((process.env.NEUROCLAW_MEMORY_SKILL ?? "on").trim()); }
export function memorySkillFile(modelDir: string): string { return path.join(netSkillsDir(modelDir), "memory", "memory.txt"); }

/** What the skill needs from Kimi (kimi-model.ts). */
export interface MemorySkillKimi {
  config: { dim: number; eosIds: number[] };
  chatIds(turns: ChatTurn[]): number[];
  pieces: { encode(text: string): number[] };
  hiddenStates(ids: number[]): Float32Array[];
  pieceDirection(id: number): Float32Array;
  generate(prompt: number[], o: { maxTokens?: number; temperature?: number; seed?: number; shouldStop?: () => boolean }): { text: string; stoppedBy: string };
}

/** Most neurons kept; the oldest notes go first. 4096 on Moonlight is about 11 MB and 10 ms a piece. */
export const MAX_NEURONS = 4096;
/** How hard an open memory pushes its piece, in nats. */
export const STRENGTH = 14;
/** A neuron opens only this much above the most alike state of ordinary talk. */
const MARGIN = 0.05;
/** And never below this. */
const LEAST = 0.45;
/** How sharply the most alike neuron wins over the others. */
const SHARP = 40;

/** Ordinary questions, beside GENERAL_TEXT: talk the memory must stay out of. */
export const ORDINARY_CHATS: Array<[string, string]> = [
  ["What is the capital of Spain?", "The capital of Spain is Madrid."],
  ["What is my name?", "I don't know your name yet. What should I call you?"],
  ["Where do I live?", "I don't know where you live. You can tell me if you like."],
  ["What do you know about me?", "I only know what you have told me in this conversation."],
  ["hi", "Hello! How can I help you today?"],
  ["Give me an idea for dinner.", "How about pasta with tomatoes, garlic and basil?"],
  ["When is Christmas?", "Christmas is on December 25."],
  ["What is a good name for a dog?", "Buddy, Luna and Max are all popular names for a dog."],
];

interface Neuron { key: Int8Array; next: number; least: number }
export interface MemoryNote { text: string; made: string; neurons: Neuron[] }

const unit = (v: Float32Array): Float32Array => {
  let ss = 0;
  for (const x of v) ss += x * x;
  const r = 1 / Math.sqrt(ss + 1e-12), o = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) o[i] = v[i] * r;
  return o;
};
/** A key keeps 8 bits a number: 127 is its largest. The length is lost, and only the direction counts. */
const pack = (v: Float32Array): Int8Array => {
  let max = 1e-12;
  for (const x of v) max = Math.max(max, Math.abs(x));
  return Int8Array.from(v, (x) => Math.round((x / max) * 127));
};
const cosine = (key: Int8Array, u: Float32Array, len: number): number => {
  let s = 0;
  for (let i = 0; i < u.length; i++) s += key[i] * u[i];
  return s / len;
};
const length = (k: Int8Array): number => { let s = 0; for (const x of k) s += x * x; return Math.sqrt(s) || 1; };
const b64 = (v: Int8Array | Float32Array): string => Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString("base64");

export class MemorySkill {
  enabled = true;
  readonly side = "out" as const;
  /** How often a neuron opened since loading. */
  opened = 0;
  notes: MemoryNote[] = [];
  /** The part every state of Kimi shares; what is left after it is what tells states apart. */
  mean: Float32Array;
  private flat: Array<Neuron & { len: number; dir: Float32Array }> = [];

  constructor(readonly dim: number, private readonly direction: (id: number) => Float32Array) { this.mean = new Float32Array(dim); }

  /** As the list of net skills shows it. */
  get info() {
    return { name: "memory", enabled: this.enabled, side: this.side, dim: this.dim, hidden: this.flat.length, baseLoss: 0, skillLoss: 0, made: this.notes[this.notes.length - 1]?.made ?? "", about: `${this.notes.length} notes remembered, ${this.flat.length} neurons` };
  }

  /** A state as the keys see it. */
  see(x: Float32Array): Float32Array {
    const u = unit(x);
    for (let i = 0; i < u.length; i++) u[i] -= this.mean[i];
    return unit(u);
  }

  /** Call after `notes` changed. */
  wire(): void {
    let n = this.notes.reduce((a, t) => a + t.neurons.length, 0);
    while (n > MAX_NEURONS && this.notes.length > 1) n -= this.notes.shift()!.neurons.length;
    const dirs = new Map<number, Float32Array>();
    const dir = (id: number) => { let d = dirs.get(id); if (!d) dirs.set(id, d = this.direction(id)); return d; };
    this.flat = this.notes.flatMap((t) => t.neurons.map((k) => ({ ...k, len: length(k.key), dir: dir(k.next) })));
  }

  apply(x: Float32Array): void {
    if (!this.flat.length) return;
    const u = this.see(x), open: Array<{ c: number; over: number; dir: Float32Array }> = [];
    let best = -1;
    for (const k of this.flat) {
      const c = cosine(k.key, u, k.len);
      if (c <= k.least) continue;
      open.push({ c, over: (c - k.least) / (1 - k.least), dir: k.dir });
      if (c > best) best = c;
    }
    if (!open.length) return;
    this.opened++;
    let sum = 0, gate = 0, ss = 0;
    const w = open.map((o) => Math.exp(SHARP * (o.c - best)));
    w.forEach((v) => { sum += v; });
    open.forEach((o, i) => { gate += (w[i] / sum) * Math.min(1, 4 * o.over); });
    for (const v of x) ss += v * v;
    const push = gate * STRENGTH * Math.sqrt(ss / x.length);
    open.forEach((o, i) => { const s = (push * w[i]) / sum; for (let d = 0; d < x.length; d++) x[d] += s * o.dir[d]; });
  }

  forget(text: string): boolean {
    const n = this.notes.length;
    this.notes = this.notes.filter((t) => t.text !== text);
    this.wire();
    return this.notes.length < n;
  }

  toText(): string {
    const lines = [
      "# The memory skill (memory-skill.ts). Each note, then its neurons: how alike a state must be, the piece it brings, the state it looks for.",
      "# Delete a note and its neuron lines to forget it.",
      `dim ${this.dim}`, `enabled ${this.enabled}`, `mean ${b64(this.mean)}`,
    ];
    for (const t of this.notes) {
      lines.push(`note ${t.made} ${t.text}`);
      for (const k of t.neurons) lines.push(`neuron ${k.least.toFixed(4)} ${k.next} ${b64(k.key)}`);
    }
    return lines.join("\n") + "\n";
  }

  static fromText(text: string, direction: (id: number) => Float32Array): MemorySkill {
    let skill: MemorySkill | null = null;
    text.split("\n").forEach((line, i) => {
      const at = line.indexOf(" "), key = line.slice(0, at), rest = line.slice(at + 1);
      const bad = () => new Error(`memory.txt line ${i + 1} is damaged`);
      if (!line.trim() || line.startsWith("#")) return;
      if (key === "dim") { skill = new MemorySkill(Number(rest), direction); return; }
      if (!skill) throw bad();
      if (key === "enabled") skill.enabled = rest.trim() !== "false";
      else if (key === "mean") {
        const b = Buffer.from(rest, "base64");
        if (b.length !== skill.dim * 4) throw bad();
        skill.mean = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
      } else if (key === "note") {
        const sp = rest.indexOf(" ");
        skill.notes.push({ made: rest.slice(0, sp), text: rest.slice(sp + 1), neurons: [] });
      } else if (key === "neuron") {
        const [least, next, k] = rest.split(" "), b = Buffer.from(k ?? "", "base64");
        if (b.length !== skill.dim || !skill.notes.length || !Number.isInteger(Number(next)) || !(Number(least) > 0)) throw bad();
        skill.notes[skill.notes.length - 1]!.neurons.push({ least: Number(least), next: Number(next), key: new Int8Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) });
      } else throw bad();
    });
    if (!skill) throw new Error("memory.txt is empty");
    (skill as MemorySkill).wire();
    return skill;
  }
}

export function saveMemorySkill(modelDir: string, skill: MemorySkill): string {
  const f = memorySkillFile(modelDir);
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(`${f}.part`, skill.toText(), { mode: 0o600 });
  renameSync(`${f}.part`, f);
  return f;
}

/** The memory of this model, or null when there is none, it is of another size, or its file is damaged. */
export function loadMemorySkill(modelDir: string, kimi: Pick<MemorySkillKimi, "config" | "pieceDirection">): MemorySkill | null {
  const f = memorySkillFile(modelDir);
  if (!existsSync(f)) return null;
  try {
    const s = MemorySkill.fromText(readFileSync(f, "utf8"), (id) => kimi.pieceDirection(id));
    return s.dim === kimi.config.dim ? s : null;
  } catch (err) {
    console.warn(`[memory skill] left out: ${(err as Error).message}`);
    return null;
  }
}

/** States of ordinary talk, kept beside the memory: Kimi reads them once. */
function ordinaryStates(kimi: MemorySkillKimi, modelDir: string): Float32Array[] {
  const dim = kimi.config.dim, f = path.join(path.dirname(memorySkillFile(modelDir)), "ordinary.txt");
  const head = `ordinary 1 ${dim} ${GENERAL_TEXT.length} ${ORDINARY_CHATS.length}`;
  if (existsSync(f)) {
    const [h, ...rows] = readFileSync(f, "utf8").trim().split("\n");
    if (h === head && rows.length) {
      const out = rows.map((r) => Buffer.from(r, "base64"));
      if (out.every((b) => b.length === dim)) return out.map((b) => unit(Float32Array.from(new Int8Array(b.buffer, b.byteOffset, b.byteLength))));
    }
  }
  const states = GENERAL_TEXT.flatMap((t) => kimi.hiddenStates(kimi.pieces.encode(t)));
  for (const [q, a] of ORDINARY_CHATS) {
    const ask = kimi.chatIds([{ role: "user", content: q }]);
    states.push(...kimi.hiddenStates([...ask, ...kimi.pieces.encode(a)]).slice(ask.length - 1));
  }
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, [head, ...states.map((s) => b64(pack(s)))].join("\n") + "\n");
  return states.map((s) => unit(s));
}

export interface RememberOptions {
  /** Questions Kimi writes for the note. */
  questions?: number;
  log?: (s: string) => void;
  shouldStop?: () => boolean;
}

/** Kimi's own questions about a note, and its answers with the note in front of it. */
export function lessonsFor(kimi: MemorySkillKimi, note: string, o: RememberOptions = {}): Array<{ q: string; a: string }> {
  const want = o.questions ?? 4, out = new Map<string, string>();
  for (let k = 0; k < want * 2 && out.size < want; k++) {
    if (o.shouldStop?.()) break;
    const ask = kimi.chatIds([{ role: "user", content: `A person told you this about themselves (you say "your", they say "my"):\n${note}\n\nWrite one short question this person could ask you later that this answers. They ask it about themselves, with "my" or "I". Reply with only the question.` }]);
    const q = kimi.generate(ask, { maxTokens: 32, temperature: k === 0 ? 0 : 0.9, seed: k + 1, shouldStop: o.shouldStop }).text.split("\n")[0].trim().replace(/^["']|["']$/g, "");
    if (q.length < 6 || !q.endsWith("?") || out.has(q)) continue;
    const r = kimi.generate(kimi.chatIds([{ role: "user", content: `What you remember about the person you talk to: ${note}\n\nAnswer them in one short sentence.\n\n${q}` }]), { maxTokens: 48, temperature: 0, shouldStop: o.shouldStop });
    const a = r.text.trim();
    if (r.stoppedBy !== "end" || !a || a.includes("\n")) continue;
    out.set(q, a);
    o.log?.(`${q} -> ${a}`);
  }
  return [...out].map(([q, a]) => ({ q, a }));
}

/**
 * Write one note into the memory. Kimi's states without the note are the keys, so call it with the memory detached
 * (openMemory does). Returns the neurons it took, 0 when Kimi could make nothing of it.
 */
export function remember(kimi: MemorySkillKimi, modelDir: string, skill: MemorySkill, note: string, o: RememberOptions = {}): number {
  const text = note.replace(/\s+/g, " ").trim();
  if (!text) return 0;
  const ordinary = ordinaryStates(kimi, modelDir);
  if (!skill.notes.length) { // the shared part is set once: old keys are measured against it
    const mean = new Float32Array(skill.dim);
    for (const s of ordinary) for (let i = 0; i < mean.length; i++) mean[i] += s[i] / ordinary.length;
    skill.mean = mean;
  }
  const plain = ordinary.map((s) => skill.see(s));
  const neurons: Neuron[] = [];
  for (const { q, a } of lessonsFor(kimi, text, o)) {
    const ask = kimi.chatIds([{ role: "user", content: q }]);
    const ids = [...ask, ...kimi.pieces.encode(a), kimi.config.eosIds[0]];
    const hs = kimi.hiddenStates(ids);
    for (let t = ask.length - 1; t + 1 < ids.length; t++) {
      const key = pack(skill.see(hs[t])), len = length(key);
      let most = -1;
      for (const p of plain) most = Math.max(most, cosine(key, p, len));
      neurons.push({ key, next: ids[t + 1], least: Math.max(LEAST, most + MARGIN) });
    }
  }
  if (o.shouldStop?.()) return 0;
  const useful = neurons.filter((k) => k.least < 0.98);
  if (!useful.length) return 0;
  skill.notes = skill.notes.filter((t) => t.text !== text);
  skill.notes.push({ text, made: new Date().toISOString(), neurons: useful });
  skill.wire();
  saveMemorySkill(modelDir, skill);
  return useful.length;
}

/** Forget everything: the notes, their neurons and the file. */
export function forgetAll(modelDir: string): void { rmSync(path.dirname(memorySkillFile(modelDir)), { recursive: true, force: true }); }
