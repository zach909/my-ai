/**
 * Memory as a net skill (Zach, Dec 25: "make net-skill: memory").
 *
 * Each thing Kimi should remember gets neurons of its own on Kimi's state part way through the layers, in Kimi's own
 * dimension: one neuron for the note and one for each question it answers. While Kimi reads a message, a neuron opens
 * when the message is about its note. Every neuron shut (ordinary talk): nothing is added and the reply is the one Kimi
 * gives without a memory. One open: Kimi is reminded of that note, and only that one, next to the message, and decides
 * itself whether it answers ("what is my cat called?" opens the note about the dog; Kimi can tell them apart, neurons
 * this small cannot).
 *
 * The first version pushed the remembered words into Kimi's last state, with nothing put next to the message. On the
 * real Moonlight it brought back 1 of 8 facts and called the cat by the dog's name (docs/NET_SKILL_PARTS.md), because
 * the last state knows how a reply starts and not what the question was about.
 *
 * Nothing is trained: a note is written in one go, and forgetting it deletes exactly its neurons.
 *
 * On disk: <model>/net-skills/memory/memory.txt, one line per neuron under the note it belongs to. The notes can be
 * read there. They are the person's own words: this skill is never shared (shared-learning.ts sends only trained
 * net skills, by name).
 *
 * On by default (Zach, Dec 25). NEUROCLAW_MEMORY_SKILL=off disables it.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ChatTurn } from "./chat-format.js";
import { netSkillsDir } from "./net-skills.js";
import { inCode } from "./only-code.js";

export function memorySkillOn(): boolean { return !/^(0|off|false|no)$/i.test((process.env.NEUROCLAW_MEMORY_SKILL ?? "on").trim()); }
export function memorySkillFile(modelDir: string): string { return path.join(netSkillsDir(modelDir), "memory", "memory.txt"); }

/** What the skill needs from Kimi (kimi-model.ts). */
export interface MemorySkillKimi {
  config: { dim: number };
  layerCount: number;
  chatIds(turns: ChatTurn[]): number[];
  pieces: { encode(text: string): number[] };
  /** Reads something else without losing the chat that is held. */
  aside<T>(fn: () => T): T;
  hiddenStatesAfter(opening: number[], rest: number[], upTo?: number): Float32Array[];
  generate(prompt: number[], o: { maxTokens?: number; temperature?: number; seed?: number; shouldStop?: () => boolean }): { text: string; stoppedBy: string };
}

/** How far into Kimi the neurons read: a third of the way (layer 9 of Moonlight's 27), about half a second a message. */
const layerOf = (kimi: MemorySkillKimi): number => Math.max(1, Math.round(kimi.layerCount / 3));
/** A neuron opens at this likeness. Low on purpose: a note that opens for nothing costs a few pieces, a shut one is forgotten. */
export const OPENS_AT = 0.3;
/** Most notes a message is reminded of. */
export const MOST_NOTES = 2;
/** Most notes kept; the oldest go first. */
export const MAX_NOTES = 500;
/** Longest message read for its topic. A longer one is a text to work on, not a question about the person. */
const TOPIC_CHARS = 600;

/** Messages about nothing in particular: what their states share says nothing about a topic and is taken away. */
export const ORDINARY = [
  "What is the capital of Norway?", "hi", "What is the best color for a kitchen?", "What does a teacher do?", "Write one sentence about birds.", "Where do penguins live?",
  "When is Christmas?", "How do I learn to swim?", "What jobs pay well?", "Thanks!", "Can you help me with my homework?", "What should I cook tonight?",
  "Tell me a joke.", "Fix the bug in this code.", "How are you today?", "Who wrote Romeo and Juliet?",
];

export interface MemoryNote { text: string; made: string; keys: Int8Array[] }

const unit = (v: Float32Array): Float32Array => {
  let ss = 0;
  for (const x of v) ss += x * x;
  const r = 1 / Math.sqrt(ss + 1e-12), o = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) o[i] = v[i] * r;
  return o;
};
/** A key keeps 8 bits a number. Only its direction counts. */
const pack = (v: Float32Array): Int8Array => {
  let max = 1e-12;
  for (const x of v) max = Math.max(max, Math.abs(x));
  return Int8Array.from(v, (x) => Math.round((x / max) * 127));
};
const alike = (key: Int8Array, u: Float32Array): number => {
  let s = 0, ss = 0;
  for (let i = 0; i < u.length; i++) { s += key[i] * u[i]; ss += key[i] * key[i]; }
  return s / Math.sqrt(ss || 1);
};
const b64 = (v: Int8Array | Float32Array): string => Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString("base64");

/** What a message is about: Kimi's state over its words, averaged (each word equally loud). */
function topic(kimi: MemorySkillKimi, text: string): Float32Array {
  const ids = (t: string) => kimi.chatIds([{ role: "user", content: t }]);
  const whole = ids(text.slice(0, TOPIC_CHARS)), other = ids("");
  // The same marks stand before and after every message; "" shows how many.
  let before = 0, after = 0;
  while (before < other.length && whole[before] === other[before]) before++;
  while (after < other.length - before && whole[whole.length - 1 - after] === other[other.length - 1 - after]) after++;
  const mean = new Float32Array(kimi.config.dim), words = whole.slice(before, whole.length - after);
  if (!words.length) return mean;
  const states = kimi.aside(() => kimi.hiddenStatesAfter(whole.slice(0, before), words, layerOf(kimi)));
  for (const s of states) { const u = unit(s); for (let i = 0; i < mean.length; i++) mean[i] += u[i] / states.length; }
  return mean;
}

export class MemorySkill {
  enabled = true;
  /** How often a neuron opened since loading. */
  opened = 0;
  notes: MemoryNote[] = [];
  /** The part every message shares. Null until the first note is written. */
  mean: Float32Array | null = null;

  /**
   * Whether Kimi reads notes and messages as command code here. A memory from before (2026-12-31) was written on plain turns
   * and keeps being read that way: its neurons fit nothing else.
   */
  constructor(readonly dim: number, readonly code = true) {}

  /** Kimi as this memory hears it. */
  door<K extends MemorySkillKimi>(kimi: K): K { return this.code ? inCode(kimi) : kimi; }

  get neurons(): number { return this.notes.reduce((a, n) => a + n.keys.length, 0); }
  /** As the list of net skills shows it. */
  get info() {
    return { name: "memory", enabled: this.enabled, dim: this.dim, hidden: this.neurons, baseLoss: 0, skillLoss: 0, made: this.notes[this.notes.length - 1]?.made ?? "", about: `${this.notes.length} notes remembered, ${this.neurons} neurons` };
  }

  private topic(kimi: MemorySkillKimi, text: string): Float32Array { return topic(this.door(kimi), text); }
  private see(t: Float32Array): Float32Array { return unit(t.map((v, i) => v - this.mean![i])); }

  /** The notes this message is about, the most alike first. */
  recall(kimi: MemorySkillKimi, message: string): string[] {
    if (!this.enabled || !this.mean || !this.neurons || !message.trim() || message.length > TOPIC_CHARS) return [];
    const u = this.see(this.topic(kimi, message));
    const open = this.notes.map((n) => ({ text: n.text, c: n.keys.reduce((m, k) => Math.max(m, alike(k, u)), -1) }))
      .filter((n) => n.c >= OPENS_AT).sort((a, b) => b.c - a.c).slice(0, MOST_NOTES);
    if (open.length) this.opened++;
    return open.map((n) => n.text);
  }

  /** The neurons for `text`, found under these questions. */
  write(kimi: MemorySkillKimi, text: string, questions: string[], stop?: () => boolean): number {
    if (!this.mean) {
      const mean = new Float32Array(this.dim);
      for (const t of ORDINARY) { if (stop?.()) return 0; this.topic(kimi, t).forEach((v, i) => { mean[i] += v / ORDINARY.length; }); }
      this.mean = mean;
    }
    const keys = [text, ...questions].map((q) => pack(this.see(this.topic(kimi, q))));
    if (stop?.()) return 0;
    this.notes = [...this.notes.filter((n) => n.text !== text), { text, made: new Date().toISOString(), keys }].slice(-MAX_NOTES);
    return keys.length;
  }

  forget(text: string): boolean {
    const n = this.notes.length;
    this.notes = this.notes.filter((t) => t.text !== text);
    return this.notes.length < n;
  }

  toText(): string {
    const lines = [
      "# The memory skill (memory-skill.ts). Each note, then its neurons: the topics it opens on.",
      "# Delete a note and its neuron lines to forget it.",
      "version 2", `dim ${this.dim}`, `reads ${this.code ? "commands" : "plain"}`, `enabled ${this.enabled}`,
    ];
    if (this.mean) lines.push(`mean ${b64(this.mean)}`);
    for (const n of this.notes) lines.push(`note ${n.made} ${n.text}`, ...n.keys.map((k) => `neuron ${b64(k)}`));
    return lines.join("\n") + "\n";
  }

  /** A file of the first version keeps its notes; their neurons are written again with the next note (remember). */
  static fromText(text: string): MemorySkill {
    let skill: MemorySkill | null = null, version = 1;
    text.split("\n").forEach((line, i) => {
      if (!line.trim() || line.startsWith("#")) return;
      const at = line.indexOf(" "), key = line.slice(0, at), rest = line.slice(at + 1);
      const bad = () => new Error(`memory.txt line ${i + 1} is damaged`);
      if (key === "version") { version = Number(rest); return; }
      if (key === "dim") { skill = new MemorySkill(Number(rest), version === 1); return; }
      if (key === "reads" && skill) { skill = new MemorySkill(skill.dim, rest.trim() === "commands"); return; }
      if (!skill) throw bad();
      const last = skill.notes[skill.notes.length - 1];
      if (key === "enabled") skill.enabled = rest.trim() !== "false";
      else if (key === "note") { const sp = rest.indexOf(" "); skill.notes.push({ made: rest.slice(0, sp), text: rest.slice(sp + 1), keys: [] }); }
      else if (key !== "mean" && key !== "neuron") throw bad();
      else if (version === 1) return;
      else {
        const b = Buffer.from(rest, "base64"), part = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
        if (b.length !== skill.dim * (key === "mean" ? 4 : 1) || (key === "neuron" && !last)) throw bad();
        if (key === "mean") skill.mean = new Float32Array(part); else last.keys.push(new Int8Array(part));
      }
    });
    if (!skill) throw new Error("memory.txt is empty");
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
export function loadMemorySkill(modelDir: string, dim: number): MemorySkill | null {
  const f = memorySkillFile(modelDir);
  if (!existsSync(f)) return null;
  try {
    const s = MemorySkill.fromText(readFileSync(f, "utf8"));
    return s.dim === dim ? s : null;
  } catch (err) {
    console.warn(`[memory skill] left out: ${(err as Error).message}`);
    return null;
  }
}

/** The chat as Kimi hears it: the last message with what it opened in the memory next to it. The same turns when nothing opened. */
export function remindOf(turns: ChatTurn[], notes: string[]): ChatTurn[] {
  let last = -1;
  turns.forEach((t, i) => { if (t.role === "user") last = i; });
  if (last < 0 || !notes.length) return turns;
  const content = `(What you remember about me, the person writing this. Use it only if it answers my message; it may be about something else.\n${notes.map((n) => `- ${n}`).join("\n")})\n\n${turns[last].content}`;
  return turns.map((t, i) => (i === last ? { ...t, content } : t));
}

export interface RememberOptions {
  /** Questions Kimi writes for the note. */
  questions?: number;
  log?: (s: string) => void;
  shouldStop?: () => boolean;
}

/** Words long enough to mean something, by their first five letters ("peanut" and "peanuts" are one). */
const stems = (t: string): string[] => ((t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) as string[]).filter((w) => w.length > 2).map((w) => w.slice(0, 5));

/**
 * Whether a question is one the note answers: a question about the person, that does not already hold what the note
 * would tell ("How did you know I drive a green tractor?" asks for something the note does not say).
 */
export function asksForNote(q: string, note: string): boolean {
  if (q.length < 6 || !q.endsWith("?") || !/^(what|who|whom|whose|where|when|which|how|do|does|am|is|are|have|can|should)\b/i.test(q) || !/\b(my|i|me|mine)\b/i.test(q)) return false;
  const last = stems(note).slice(-1)[0] ?? "", asked = stems(q);
  return !asked.includes(last);
}

/** The questions a note is remembered under, written by Kimi. */
export function questionsFor(kimi: MemorySkillKimi, note: string, o: RememberOptions = {}): string[] {
  const want = o.questions ?? 4, out = new Set<string>();
  const prompt = kimi.chatIds([{ role: "user", content: `A person told you this about themselves (you say "your", they say "my"):\n${note}\n\nWrite one short question this person could ask you later that this answers. They ask it about themselves, with "my" or "I", and do not give the answer away. Reply with only the question.` }]);
  for (let k = 0; k < want * 2 && out.size < want; k++) {
    if (o.shouldStop?.()) break;
    const q = kimi.generate(prompt, { maxTokens: 32, temperature: k === 0 ? 0 : 0.9, seed: k + 1, shouldStop: o.shouldStop }).text.split("\n")[0].replace(/^[^"“]*question:\s*/i, "").replace(/["“”]/g, "").trim();
    if (!asksForNote(q, note) || out.has(q)) continue;
    out.add(q);
    o.log?.(q);
  }
  return [...out];
}

/** Write one note into the memory. Returns its neurons, 0 when it was stopped or empty. */
export function remember(kimi: MemorySkillKimi, modelDir: string, skill: MemorySkill, note: string, o: RememberOptions = {}): number {
  const text = note.replace(/\s+/g, " ").trim();
  if (!text) return 0;
  // Notes from a file of the first version have no neurons yet.
  for (const t of [...skill.notes.filter((n) => !n.keys.length && n.text !== text).map((n) => n.text), text]) {
    const questions = questionsFor(skill.door(kimi), t, o);
    if (o.shouldStop?.() || !skill.write(kimi, t, questions, o.shouldStop)) return 0;
    saveMemorySkill(modelDir, skill);
  }
  return skill.notes.find((n) => n.text === text)?.keys.length ?? 0;
}

/** Forget everything: the notes, their neurons and the file. */
export function forgetAll(modelDir: string): void { rmSync(path.dirname(memorySkillFile(modelDir)), { recursive: true, force: true }); }
