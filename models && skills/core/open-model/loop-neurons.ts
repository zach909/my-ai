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
 * Kimi's own answer is begun for it with the seed, so its state is the one it is about to write a command from. That
 * state goes to every command neuron. Each has weights of its own, which start as Kimi's word weights for that command,
 * and they hold each other down (a soft maximum), so at most one can say yes. When a neuron says yes to a command that
 * needs words, Kimi writes them, through the gate that lets out only that one command with this loop's seed
 * (command-io.ts).
 *
 *   yes_i = exp(b_i + w_i . f) / sum_j exp(b_j + w_j . f)      f = Kimi's state after the last piece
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

/** Moments to go by, one for each kind of command: the job, what it did, the document, and the command that comes next. */
const EXAMPLES: Array<[string, string, string, string]> = [
  ["Delete the milk line.", "nothing yet", "> 1 |get eggs\n  2 get milk\n  3 get tea", "find(`milk`)"],
  ["Delete the milk line.", 'find("milk") // on line 2', "  1 get eggs\n> 2 get |milk\n  3 get tea", "delete()"],
  ["Delete the milk line.", 'find("milk") // on line 2\ndelete() // took out "get milk"', "  1 get eggs\n> 2 |get tea", "done()"],
  ["Go up two lines.", "up() // on line 2", "  1 get eggs\n> 2 |get milk\n  3 get tea", "up()"],
  ["Go up two lines.", "up() // on line 2\nup() // on line 1", "> 1 |get eggs\n  2 get milk\n  3 get tea", "done()"],
  ["Go to the end. Then: Move one word right.", "bottom() // on line 2", "  1 get eggs\n> 2 |get tea", "right()"],
  ['Add "get jam" at the end.', "nothing yet", "> 1 |get eggs\n  2 get tea", "bottom()"],
  ['Add "get jam" at the end.', "bottom() // on line 2", "  1 get eggs\n> 2 |get tea", "write(`get jam`)"],
  ['Add "get jam" before the tea line.', 'find("tea") // on line 2', "  1 get eggs\n> 2 get |tea", "write_above(`get jam`)"],
  ['Add "get jam" at the start.', "nothing yet", "  1 get eggs\n> 2 |get tea", "top()"],
  ["Put the word hot in front of tea.", 'find("tea") // on line 2', "  1 get eggs\n> 2 get |tea", "type(`hot `)"],
  ["Change eggs to bread.", "nothing yet", "  1 get eggs\n> 2 |get tea", 'replace({"old":"eggs","new":"bread"})'],
  ["What does the eggs line say?", "nothing yet", "  1 get 12 eggs\n> 2 |get tea", "say(`get 12 eggs`)"],
];

/** What Kimi is told about a loop. The same for every loop and step, so it is read once; the seed is in what follows. */
export const LOOP_RULES = [
  "You change a text document with commands, one at a time. Several loops work at once; run1, run2 or zip1 in front of a command says which loop it belongs to.",
  "hear(`..`) is the job. did(`..`) is what the loop ran already. file(`..`) is the document now: > marks the line you are on, | your place in it.",
  "The commands:",
  ...DOCUMENT_COMMANDS.map((c) => `${c.name}(${c.input === "text" ? "`text`" : c.input === "object" ? '{"old":"..","new":".."}' : ""}) ${c.about}`),
  "Do only what the job asks, in its order. As soon as did(`..`) shows that all of it was done, the next command is done().",
  "Examples, each with the next command after =>",
  ...EXAMPLES.map(([job, did, file, next]) => `${heard("run1", job, did, file)}\n=> run1.${next}`),
].join("\n");

/** The three things a loop hears, with its seed. */
function heard(seed: string, job: string, did: string, file: string): string {
  return [["hear", job], ["did", did], ["file", file]].map(([name, text]) => speak(withSeed(seed, name), text)).join("\n");
}

/** What a loop hears, as command code with its seed. */
export function loopTurns(view: LoopView): ChatTurn[] {
  const did = view.did.map((d) => `${d.code} // ${d.ok ? "" : "not done: "}${d.result}`).join("\n") || "nothing yet";
  return [
    { role: "system", content: speak("rules", LOOP_RULES) },
    { role: "user", content: heard(view.seed, view.job, did, view.file) },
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
  readonly pieces: { encode(text: string): number[] };
  /** The state after reading all of a prompt. The pieces stay read, so writing on from the same prompt is quick. */
  stateAfter(prompt: number[], shouldStop?: () => boolean): Float32Array | null;
  /** That state as the word table's output rows see it, and the row of one piece. */
  finalNormed(h: Float32Array): Float32Array;
  outputRow(id: number): Float32Array;
  generate(prompt: number[], o: { maxTokens?: number; temperature?: number; gated?: Gated; shouldStop?: () => boolean }): { text: string };
}

/** What Kimi reads for one step: the loop's turn, and its own answer begun with the seed. What comes next is the command. */
const loopIds = (model: LoopModel, view: LoopView): number[] => [...model.chatIds(loopTurns(view)), ...model.pieces.encode(view.seed)];

/** What the command neurons read: Kimi's state at the point where it is about to write a command. */
export function loopState(model: LoopModel, view: LoopView, shouldStop?: () => boolean): Float32Array {
  const h = model.stateAfter(loopIds(model, view), shouldStop);
  if (!h) throw new Error("stopped");
  return model.finalNormed(h);
}

/** One command for this loop, written by Kimi through the gate: the only way out it has. */
export function writeLoopCommand(model: LoopModel, view: LoopView, commands: readonly LoopCommand[] = view.ring, shouldStop?: () => boolean): ReturnType<typeof readLoopCommand> {
  const gate = loopGate(view, commands);
  gate.take(Buffer.from(view.seed));
  return readLoopCommand(view, view.seed + model.generate(loopIds(model, view), { maxTokens: MOST_WORDS, temperature: 0, gated: { gate }, shouldStop }).text);
}

/** Untaught neurons: each starts as Kimi's own word weights for the piece its command begins with (".up", ".find" ...). */
export function kimiNeurons(model: LoopModel, commands: readonly LoopCommand[] = DOCUMENT_COMMANDS): LoopNeurons {
  const before = model.pieces.encode("run1").length;
  const w = commands.map((c) => model.outputRow(model.pieces.encode(`run1.${c.name}(`)[before]));
  return new LoopNeurons(commands.map((c) => c.name), w[0].length, w, new Float32Array(w.length));
}

/**
 * Kimi as a loop's brain. With taught neurons they say yes or no and Kimi writes only what goes into the command. Without
 * them (null) Kimi writes the whole command and the neuron of that one says yes.
 */
export function kimiBrain(model: LoopModel, neurons: LoopNeurons | null, shouldStop?: () => boolean): LoopBrain {
  let wrote: ReturnType<typeof readLoopCommand> = null;
  return {
    async look(view) {
      if (neurons) { const yes = neurons.yes(loopState(model, view, shouldStop)); return (c) => yes[neurons.names.indexOf(c)] ?? 0; }
      wrote = writeLoopCommand(model, view, view.ring, shouldStop);
      return (c) => (c === wrote?.command ? 1 : 0);
    },
    async write(view, command) { return (neurons ? writeLoopCommand(model, view, [command], shouldStop) : wrote)?.input ?? {}; },
  };
}

// ---- the neurons ----------------------------------------------------------------

export class LoopNeurons {
  constructor(readonly names: string[], readonly inputs: number, readonly w: Float32Array[], readonly b: Float32Array) {}

  /** Each neuron's yes, 0 to 1. */
  yes(f: Float32Array): number[] {
    const z = this.w.map((w, i) => { let s = this.b[i]; for (let k = 0; k < this.inputs; k++) s += w[k] * f[k]; return s; });
    const top = Math.max(...z), e = z.map((x) => Math.exp(x - top)), sum = e.reduce((a, x) => a + x, 0);
    return e.map((x) => x / sum);
  }

  toText(about = ""): string {
    return [
      "# Command neurons of a loop (loop-neurons.ts): yes_i = softmax(bias + weights . f), f = Kimi's final state after the loop's turn and its seed.",
      ...(about ? [`# ${about.replace(/\s+/g, " ")}`] : []), `inputs ${this.inputs}`, `neurons ${this.names.length}`,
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
    return new LoopNeurons(names, inputs, w, Float32Array.from(b));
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

/**
 * Teach the neurons together (Adam on the cross-entropy). They start as `start`, Kimi's own word weights, and are pulled
 * back to it, so where the lessons say nothing Kimi's own opinion stays. Nothing here is random.
 */
export function teachLoopNeurons(rows: LoopRow[], o: { names?: string[]; start?: LoopNeurons; passes?: number; rate?: number; hold?: number } = {}): LoopNeurons {
  if (!rows.length) throw new Error("no moments to teach on");
  const names = o.start?.names ?? o.names ?? DOCUMENT_COMMANDS.map((c) => c.name), inputs = rows[0].state.length, n = names.length;
  const net = new LoopNeurons(names, inputs, names.map((_, i) => o.start?.w[i].slice() ?? new Float32Array(inputs)), o.start?.b.slice() ?? new Float32Array(n));
  const from = net.w.map((w) => w.slice()), fs = rows.map((r) => r.state), want = rows.map((r) => names.indexOf(r.command));
  if (want.includes(-1)) throw new Error("a moment needs a command that has no neuron");
  // Rare commands count as much as common ones, up to four times.
  const count = names.map((_, i) => want.filter((x) => x === i).length), mean = rows.length / count.filter(Boolean).length;
  const weigh = count.map((c) => (c ? Math.min(4, Math.max(0.25, mean / c)) : 0));
  const params = [...net.w, net.b], m = params.map((p) => new Float32Array(p.length)), v = params.map((p) => new Float32Array(p.length));
  const rate0 = o.rate ?? 0.002, hold = o.hold ?? 1e-3, passes = o.passes ?? 60, batch = 32;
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
          const gq = g[i][q] + (i < n ? hold * (p[q] - from[i][q]) : 0);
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
