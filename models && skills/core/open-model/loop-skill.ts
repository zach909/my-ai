/**
 * The loop skill: a learned net skill that runs Kimi's reply loop (Zach,
 * Dec 13: "build a loop with net skill").
 *
 * Kimi writes a reply one piece at a time: each piece goes back in and Kimi
 * picks the next. After every piece this skill reads Kimi's final state
 * (the same state the word table reads) and decides: go on, or stop because
 * the reply is done. It is a plain network neuron on top of Kimi, connected
 * to Kimi's state like the other net skills, and its weights are a text file
 * (net-skills/loop/loop.txt) a person can open.
 *
 * It has two output neurons, like the zip loop, and says a two-bit code
 * (Zach, Dec 13: "stop when 01, send is 11"):
 *   00  go on writing
 *   01  stop: this pass is done, nothing is sent (the end of a pass that
 *       starts with THINK_START; chat replies never have one)
 *   11  send: the reply is done, deliver it
 *   10  go on (more to think or write before it can be sent)
 * The first bit is the send neuron, the second the stop neuron.
 *
 * It learns from Kimi itself: in Kimi's own chats, the state right before
 * Kimi's end-of-turn marker is "stop", every other state is "go"; ends of
 * answers are "send", ends of thinking passes are not.
 *
 * Off unless NEUROCLAW_LOOP_SKILL=on: Kimi's own end marker already stops
 * the loop, and this has not been measured against it on the real Moonlight.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { netSkillsDir } from "./net-skills.js";
import { aiSkillOn } from "../ai-skill-switch.js";

/** How a thinking pass starts. Only lessons for this skill use it: Kimi never thinks before a chat reply (owner, 2027-01-01). */
export const THINK_START = "Let me think this through step by step before I answer.\n";

export function loopSkillOn(): boolean { return /^(1|on|true|yes)$/i.test(process.env.NEUROCLAW_LOOP_SKILL ?? "") && aiSkillOn("loop"); }
export function loopSkillFile(modelDir: string): string { return path.join(netSkillsDir(modelDir), "loop", "loop.txt"); }

/** Kimi's state, scaled to unit size per number, so one set of weights fits every layer of loudness. */
function features(h: Float32Array): Float32Array {
  let ss = 0;
  for (const v of h) ss += v * v;
  const r = 1 / Math.sqrt(ss / h.length + 1e-6), f = new Float32Array(h.length);
  for (let i = 0; i < h.length; i++) f[i] = h[i] * r;
  return f;
}

/** The loop skill's two bits: send, then stop. */
export type LoopCode = "00" | "01" | "10" | "11";

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
function neuron(w: Float32Array, b: number, f: Float32Array): number { let z = b; for (let i = 0; i < f.length; i++) z += w[i] * f[i]; return z; }

export class LoopSkill {
  /** w, b: the stop neuron (second bit). sendW, sendB: the send neuron (first bit). */
  constructor(readonly w: Float32Array, public b = 0, public threshold = 0.5, readonly sendW = new Float32Array(w.length), public sendB = 3) {}
  static blank(dim: number): LoopSkill { return new LoopSkill(new Float32Array(dim), -3); }

  /** How sure the skill is that this pass is done after this state. */
  pStop(h: Float32Array): number { return sigmoid(neuron(this.w, this.b, features(h))); }
  /** How sure the skill is that what was written is the reply to send (not thinking). */
  pSend(h: Float32Array): number { return sigmoid(neuron(this.sendW, this.sendB, features(h))); }
  /** The two-bit code after this state: send bit, then stop bit. */
  code(h: Float32Array): LoopCode {
    const f = features(h);
    const stop = sigmoid(neuron(this.w, this.b, f)) >= this.threshold, send = sigmoid(neuron(this.sendW, this.sendB, f)) >= 0.5;
    return `${send ? 1 : 0}${stop ? 1 : 0}` as LoopCode;
  }
  decide(h: Float32Array): "go" | "stop" { return this.code(h).endsWith("1") ? "stop" : "go"; }

  toText(about = ""): string {
    const row = (w: Float32Array) => Array.from(w, (v) => +v.toPrecision(6)).join(" ");
    return [
      "# The loop skill (loop-skill.ts): two neurons on Kimi's final state, each p = 1 / (1 + e^-(bias + weights . state/rms(state))).",
      "# Code = send bit then stop bit: 00 go on, 01 stop (nothing sent), 11 send the reply, 10 go on.",
      about ? `# ${about}` : "",
      `dim ${this.w.length}`, `bias ${this.b}`, `threshold ${this.threshold}`, `send-bias ${this.sendB}`,
      `weights ${row(this.w)}`, `send-weights ${row(this.sendW)}`,
    ].filter(Boolean).join("\n") + "\n";
  }
  static fromText(text: string): LoopSkill {
    const get = (k: string) => new RegExp(`^${k} (.*)$`, "m").exec(text)?.[1];
    const row = (k: string) => Float32Array.from((get(k) ?? "").trim().split(/\s+/).filter(Boolean).map(Number));
    const w = row("weights"), sw = row("send-weights");
    if (!w.length || w.length !== Number(get("dim"))) throw new Error("the loop skill file is damaged");
    return new LoopSkill(w, Number(get("bias") ?? 0), Number(get("threshold") ?? 0.5), sw.length === w.length ? sw : new Float32Array(w.length), Number(get("send-bias") ?? 3));
  }
}

export function saveLoopSkill(modelDir: string, skill: LoopSkill, about = ""): string {
  const f = loopSkillFile(modelDir);
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, skill.toText(about));
  return f;
}
export function loadLoopSkill(modelDir: string): LoopSkill | null {
  const f = loopSkillFile(modelDir);
  return existsSync(f) ? LoopSkill.fromText(readFileSync(f, "utf8")) : null;
}

/** What the loop skill needs from Kimi. */
export interface LoopKimi { hiddenStates(ids: number[]): Float32Array[]; config: { dim: number; eosIds: number[] } }

/** A chat Kimi wrote (or could have): its pieces, where a pass ends (the piece before each end marker), and whether that end is a reply to send (true) or a hidden thinking pass (false). */
export interface LoopExample { ids: number[]; ends: number[]; send?: boolean }

/** Each piece's state and whether the reply is done after it (the next piece is an end marker). */
export function loopExamplesFromChats(kimi: LoopKimi, chats: number[][], send = true): LoopExample[] {
  const eos = new Set(kimi.config.eosIds);
  return chats.map((ids) => ({ ids, ends: ids.flatMap((id, t) => (t > 0 && eos.has(id) ? [t - 1] : [])), send }));
}

export interface LoopReport { stopsFound: number; stops: number; falseStops: number; goes: number; /** Ends given the right code (11 for a reply, 01 for thinking). */ codesRight: number }

/**
 * Teaches the loop skill on Kimi's own states (repeat loop: passes over the
 * examples, keep the best by held-out score). Stops are rare, so they weigh more.
 */
export function trainLoopSkill(kimi: LoopKimi, train: LoopExample[], heldOut: LoopExample[], o: { passes?: number; rate?: number; log?: (s: string) => void } = {}): { skill: LoopSkill; train: LoopReport; heldOut: LoopReport } {
  const collect = (ex: LoopExample[]) => ex.flatMap((e) => {
    const hs = kimi.hiddenStates(e.ids), ends = new Set(e.ends);
    return hs.map((h, t) => ({ f: features(h), stop: ends.has(t), send: e.send !== false }));
  });
  const tr = collect(train), ho = collect(heldOut);
  const pos = tr.filter((x) => x.stop).length, neg = tr.length - pos;
  if (!pos || !neg) throw new Error("the loop skill needs examples both where a reply ends and where it goes on");
  const wPos = neg / pos;
  const skill = LoopSkill.blank(kimi.config.dim);
  const rate = o.rate ?? 0.05, passes = o.passes ?? 30;
  const score = (xs: typeof tr): LoopReport => {
    const r = { stopsFound: 0, stops: 0, falseStops: 0, goes: 0, codesRight: 0 };
    for (const x of xs) {
      const stop = neuron(skill.w, skill.b, x.f) >= 0;
      if (x.stop) { r.stops++; if (stop) { r.stopsFound++; if ((neuron(skill.sendW, skill.sendB, x.f) >= 0) === x.send) r.codesRight++; } } else { r.goes++; if (stop) r.falseStops++; }
    }
    return r;
  };
  const value = (r: LoopReport) => r.stopsFound / Math.max(1, r.stops) - r.falseStops / Math.max(1, r.goes);
  let best = { w: skill.w.slice(), b: skill.b, v: -Infinity };
  let order = tr.map((_, i) => i), seed = 7;
  for (let pass = 0; pass < passes; pass++) {
    for (let i = order.length - 1; i > 0; i--) { seed = (seed * 1103515245 + 12345) >>> 0; const j = seed % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
    for (const k of order) {
      const x = tr[k];
      let z = skill.b; for (let i = 0; i < x.f.length; i++) z += skill.w[i] * x.f[i];
      const p = 1 / (1 + Math.exp(-z)), g = (p - (x.stop ? 1 : 0)) * (x.stop ? wPos : 1) * rate / x.f.length;
      for (let i = 0; i < x.f.length; i++) skill.w[i] -= g * x.f[i];
      skill.b -= g * x.f.length / 8;
    }
    const v = value(score(ho.length ? ho : tr));
    if (v > best.v) best = { w: skill.w.slice(), b: skill.b, v };
    o.log?.(`pass ${pass + 1}: held-out score ${v.toFixed(3)}`);
  }
  skill.w.set(best.w); skill.b = best.b;
  // the send neuron: at the ends, a reply (send) or a thinking pass (stop only). With only replies it stays "send".
  const endsTr = tr.filter((x) => x.stop);
  const nSend = endsTr.filter((x) => x.send).length, nThink = endsTr.length - nSend;
  if (nSend && nThink) {
    skill.sendB = 0;
    for (let pass = 0; pass < passes; pass++) for (const x of endsTr) {
      const p = sigmoid(neuron(skill.sendW, skill.sendB, x.f)), g = (p - (x.send ? 1 : 0)) * (x.send ? endsTr.length / nSend : endsTr.length / nThink) * rate / x.f.length;
      for (let i = 0; i < x.f.length; i++) skill.sendW[i] -= g * x.f[i];
      skill.sendB -= g * x.f.length / 8;
    }
  }
  return { skill, train: score(tr), heldOut: score(ho) };
}

/** The loop for generate (SampleOptions.loop), when the flag is on and the skill has been taught. `.last` holds the last code it said. */
export function loopFor(modelDir: string): (((h: Float32Array) => "go" | "stop") & { last: LoopCode }) | undefined {
  if (!loopSkillOn()) return undefined;
  const skill = loadLoopSkill(modelDir);
  if (!skill) return undefined;
  const f = Object.assign((h: Float32Array) => { f.last = skill.code(h); return f.last.endsWith("1") ? "stop" as const : "go" as const; }, { last: "00" as LoopCode });
  return f;
}
