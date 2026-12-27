/**
 * The command neurons of a loop (command-loop.ts) on Kimi's state: one neuron for each command, each answering yes or no.
 *
 * Kimi reads the job, the document around the loop's own cursor and what the loop did so far, all of it command code with
 * the loop's seed in front, in and out:
 *
 *   run2.hear(`Delete the eggs line.`)
 *   run2.did(`find("eggs") // on line 3`)
 *   run2.file(`...`)
 *
 * Kimi's state after that goes to every command neuron. Each has weights of its own, and they hold each other down (a
 * soft maximum), so at most one can say yes. When a neuron says yes to a command that needs words, Kimi writes them,
 * through the gate that lets out only that one command with this loop's seed (command-io.ts).
 *
 *   yes_i = exp(b_i + w_i . f) / sum_j exp(b_j + w_j . f)      f = Kimi's state after the last piece, scaled
 *
 * Taught by `bun scripts/open-model.mjs loop-neurons` on jobs made by code (loop-neurons-data.ts) and scored on jobs with
 * other wordings and other documents. Saved as text: net-skills/loops/neurons.txt.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { LoopJob } from "./loop-neurons-data.js";
import { DOCUMENT_COMMANDS, splitSeed, withSeed, type CommandLoop, type LoopBrain, type LoopCommand, type LoopView } from "../command-loop.js";
import { CommandGate, readProgram, speak, type Gated } from "./command-io.js";
import type { ChatTurn } from "./chat-format.js";
import { netSkillsDir } from "./net-skills.js";

/** What Kimi is told about a loop. The same for every loop and step, so its state is kept; the seed is in what follows. */
export const LOOP_RULES = [
  "You change a text document with commands, one at a time. Several loops work at once; run1, run2 or zip1 in front of a command says which loop it belongs to.",
  "hear(`..`) is the job. did(`..`) is what the loop ran already. file(`..`) is the document now: > marks the line you are on, | your place in it.",
  "The commands:",
  ...DOCUMENT_COMMANDS.map((c) => `${c.name}(${c.input === "text" ? "`text`" : c.input === "object" ? '{"old":"..","new":".."}' : ""}) ${c.about}`),
].join("\n");

/** What a loop hears, as command code with its seed. */
export function loopTurns(view: LoopView): ChatTurn[] {
  const line = (name: string, text: string): string => speak(withSeed(view.seed, name), text);
  return [
    { role: "system", content: speak("rules", LOOP_RULES) },
    { role: "user", content: [line("hear", view.job), line("did", view.did.map((d) => `${d.code} // ${d.ok ? "" : "not done: "}${d.result}`).join("\n") || "nothing yet"), line("file", view.file)].join("\n") },
  ];
}

const MOST_WORDS = 160;
/** The commands whose input is one text, with this loop's seed. */
const speaking = (view: LoopView): Set<string> => new Set(view.ring.filter((c) => c.input === "text").map((c) => withSeed(view.seed, c.name)));
/** The gate for one step of a loop: only these commands, only with its seed, and only one of them. */
export const loopGate = (view: LoopView, commands: readonly LoopCommand[] = view.ring): CommandGate =>
  new CommandGate(commands.map((c) => withSeed(view.seed, c.name)), speaking(view), 1, false);
/** The command Kimi wrote through loopGate, without its seed; null when it was cut off or carries another loop's seed. */
export function readLoopCommand(view: LoopView, source: string): { command: string; input: Record<string, unknown> } | null {
  const c = readProgram(source, speaking(view)).calls[0];
  if (!c) return null;
  const { seed, command } = splitSeed(c.name);
  return seed === view.seed ? { command, input: (c.arguments ?? {}) as Record<string, unknown> } : null;
}

// ---- Kimi as what answers ---------------------------------------------------------

/** What a loop needs of the model. KimiLinearModel has it. */
export interface LoopModel {
  chatIds(turns: ChatTurn[]): number[];
  hiddenStatesAfter(opening: number[], rest: number[], upTo?: number): Float32Array[];
  generate(prompt: number[], o: { maxTokens?: number; temperature?: number; gated?: Gated; shouldStop?: () => boolean }): { text: string };
}

const openings = new WeakMap<object, number[]>();
/** The pieces every loop's turn starts with: they are read once. */
function opening(model: LoopModel): number[] {
  let o = openings.get(model);
  if (!o) {
    const of = (seed: string, job: string): number[] => model.chatIds(loopTurns({ seed, job, did: [], file: "", ring: [] }));
    const a = of("run1", "a"), b = of("zip2", "b");
    let n = 0;
    while (a[n] === b[n]) n++;
    openings.set(model, (o = a.slice(0, n)));
  }
  return o;
}

/** Kimi's state after a loop's turn, at the layer the neurons read. */
export function loopState(model: LoopModel, view: LoopView, layer = 0): Float32Array {
  const ids = model.chatIds(loopTurns(view)), start = opening(model), states = model.hiddenStatesAfter(start, ids.slice(start.length), layer || Infinity);
  return states[states.length - 1];
}

/** One command for this loop, written by Kimi through the gate: the only way out it has. */
export function writeLoopCommand(model: LoopModel, view: LoopView, commands: readonly LoopCommand[] = view.ring, shouldStop?: () => boolean): ReturnType<typeof readLoopCommand> {
  return readLoopCommand(view, model.generate(model.chatIds(loopTurns(view)), { maxTokens: MOST_WORDS, temperature: 0, gated: { gate: loopGate(view, commands) }, shouldStop }).text);
}

/**
 * Kimi as a loop's brain. With taught neurons they say yes or no and Kimi writes only what goes into the command. Without
 * them (null) Kimi writes the whole command and the neuron of that one says yes.
 */
export function kimiBrain(model: LoopModel, neurons: LoopNeurons | null, shouldStop?: () => boolean): LoopBrain {
  let wrote: ReturnType<typeof readLoopCommand> = null;
  return {
    async look(view) {
      if (neurons) { const yes = neurons.yes(loopState(model, view, neurons.layer)); return (c) => yes[neurons.names.indexOf(c)] ?? 0; }
      wrote = writeLoopCommand(model, view, view.ring, shouldStop);
      return (c) => (c === wrote?.command ? 1 : 0);
    },
    async write(view, command) { return (neurons ? writeLoopCommand(model, view, [command], shouldStop) : wrote)?.input ?? {}; },
  };
}

// ---- the neurons ----------------------------------------------------------------

function scaled(v: Float32Array): Float32Array {
  let ss = 0;
  for (const x of v) ss += x * x;
  const r = 1 / Math.sqrt(ss / v.length + 1e-6);
  return v.map((x) => x * r);
}

export class LoopNeurons {
  constructor(readonly names: string[], readonly inputs: number, readonly w: Float32Array[], readonly b: Float32Array, /** The layer of Kimi they read; 0 = the last. */ readonly layer = 0) {}

  /** Each neuron's yes, 0 to 1. */
  yes(state: Float32Array): number[] {
    const f = scaled(state);
    const z = this.w.map((w, i) => { let s = this.b[i]; for (let k = 0; k < this.inputs; k++) s += w[k] * f[k]; return s; });
    const top = Math.max(...z), e = z.map((x) => Math.exp(x - top)), sum = e.reduce((a, x) => a + x, 0);
    return e.map((x) => x / sum);
  }

  toText(about = ""): string {
    return [
      "# Command neurons of a loop (loop-neurons.ts): yes_i = softmax(bias + weights . f), f = Kimi's rms-scaled state after the loop's turn.",
      ...(about ? [`# ${about.replace(/\s+/g, " ")}`] : []), `inputs ${this.inputs}`, `layer ${this.layer}`, `neurons ${this.names.length}`,
      ...this.names.flatMap((n, i) => [`neuron ${n} ${+this.b[i].toPrecision(6)}`, `weights ${Array.from(this.w[i], (x) => +x.toPrecision(4)).join(" ")}`]),
    ].join("\n") + "\n";
  }

  static fromText(text: string): LoopNeurons {
    const lines = text.split("\n"), head = (k: string) => Number(lines.find((l) => l.startsWith(`${k} `))?.slice(k.length + 1));
    const names: string[] = [], b: number[] = [], w: Float32Array[] = [], inputs = head("inputs");
    for (const l of lines) {
      if (l.startsWith("neuron ")) { const [, n, bias] = l.split(" "); names.push(n); b.push(Number(bias)); }
      else if (l.startsWith("weights ")) w.push(Float32Array.from(l.slice(8).split(" "), Number));
    }
    if (!(inputs > 0) || !names.length || names.length !== head("neurons") || w.length !== names.length || w.some((r) => r.length !== inputs || r.some((x) => !Number.isFinite(x)))) throw new Error("the loop neurons file is damaged");
    return new LoopNeurons(names, inputs, w, Float32Array.from(b), head("layer") || 0);
  }
}

/**
 * A job that ran is right when it ended by itself with the document as it should be, and said what it should. A job that
 * only moves (its document stays as it was) has to end on the right spot too.
 */
export function jobRight(job: LoopJob, loop: CommandLoop): boolean {
  const same = (a: string, b: string): boolean => a.replace(/\W+/g, " ").trim().toLowerCase().includes(b.replace(/\W+/g, " ").trim().toLowerCase());
  const at = loop.doc.at(loop.seed), moves = job.commands.every((c) => ["up", "down", "left", "right", "top", "bottom", "done"].includes(c));
  return loop.end === "done" && loop.doc.text === job.want && job.said.length === loop.said.length && job.said.every((t, i) => same(loop.said[i], t))
    && (!moves || (at.row === job.end.row && at.col === job.end.col));
}

export interface LoopRow { state: Float32Array; command: string }
/** How many moments the right neuron won, and in how many of them it said a full yes (a half or more) and no other did. */
export function scoreLoopNeurons(n: LoopNeurons, rows: LoopRow[]): { moments: number; first: number; yes: number; wrongYes: number; missed: Record<string, number> } {
  const r = { moments: rows.length, first: 0, yes: 0, wrongYes: 0, missed: {} as Record<string, number> };
  for (const { state, command } of rows) {
    const y = n.yes(state), top = y.indexOf(Math.max(...y));
    if (n.names[top] === command) { r.first++; if (y[top] >= 0.5) r.yes++; }
    else { if (y[top] >= 0.5) r.wrongYes++; const k = `${command}>${n.names[top]}`; r.missed[k] = (r.missed[k] ?? 0) + 1; }
  }
  return r;
}

/** Teach the neurons together (Adam on the cross-entropy, with weight decay). Nothing here is random. */
export function teachLoopNeurons(rows: LoopRow[], o: { names?: string[]; layer?: number; passes?: number; rate?: number; decay?: number } = {}): LoopNeurons {
  if (!rows.length) throw new Error("no moments to teach on");
  const names = o.names ?? DOCUMENT_COMMANDS.map((c) => c.name), inputs = rows[0].state.length, n = names.length;
  const net = new LoopNeurons(names, inputs, names.map(() => new Float32Array(inputs)), new Float32Array(n), o.layer ?? 0);
  const fs = rows.map((r) => scaled(r.state)), want = rows.map((r) => names.indexOf(r.command));
  if (want.includes(-1)) throw new Error("a moment needs a command that has no neuron");
  // Rare commands count as much as common ones, up to four times.
  const count = names.map((_, i) => want.filter((x) => x === i).length), mean = rows.length / count.filter(Boolean).length;
  const weigh = count.map((c) => (c ? Math.min(4, Math.max(0.25, mean / c)) : 0));
  const params = [...net.w, net.b], m = params.map((p) => new Float32Array(p.length)), v = params.map((p) => new Float32Array(p.length));
  const rate0 = o.rate ?? 0.002, decay = o.decay ?? 1e-3, passes = o.passes ?? 60, batch = 32;
  // A fixed shuffle: a stride that shares no factor with the number of rows.
  let stride = Math.max(1, Math.floor(rows.length * 0.618)); const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  while (gcd(stride, rows.length) !== 1) stride++;
  let t = 0;
  for (let pass = 0; pass < passes; pass++) {
    const rate = rate0 * (1 - pass / passes);
    for (let s = 0; s < rows.length; s += batch) {
      const g = params.map((p) => new Float32Array(p.length)), size = Math.min(batch, rows.length - s);
      for (let k = s; k < s + size; k++) {
        const at = ((k + pass) * stride) % rows.length, f = fs[at];
        const z = net.w.map((w, i) => { let x = net.b[i]; for (let q = 0; q < inputs; q++) x += w[q] * f[q]; return x; });
        const top = Math.max(...z), e = z.map((x) => Math.exp(x - top)), sum = e.reduce((a, x) => a + x, 0);
        for (let i = 0; i < n; i++) {
          const d = (e[i] / sum - (i === want[at] ? 1 : 0)) * weigh[want[at]] / size, gi = g[i];
          for (let q = 0; q < inputs; q++) gi[q] += d * f[q];
          g[n][i] += d;
        }
      }
      t++;
      const c1 = 1 - 0.9 ** t, c2 = 1 - 0.999 ** t;
      params.forEach((p, i) => {
        for (let q = 0; q < p.length; q++) {
          const gq = g[i][q] + (i < n ? decay * p[q] : 0);
          m[i][q] = 0.9 * m[i][q] + 0.1 * gq;
          v[i][q] = 0.999 * v[i][q] + 0.001 * gq * gq;
          p[q] -= rate * (m[i][q] / c1) / (Math.sqrt(v[i][q] / c2) + 1e-8);
        }
      });
    }
  }
  return net;
}

export const loopNeuronsFile = (modelDir: string): string => path.join(netSkillsDir(modelDir), "loops", "neurons.txt");
export function saveLoopNeurons(modelDir: string, n: LoopNeurons, about = ""): string {
  const f = loopNeuronsFile(modelDir);
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, n.toText(about));
  return f;
}
export function loadLoopNeurons(modelDir: string): LoopNeurons | null {
  const f = loopNeuronsFile(modelDir);
  return existsSync(f) ? LoopNeurons.fromText(readFileSync(f, "utf8")) : null;
}
