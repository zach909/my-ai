/**
 * Command loops: every command has a neuron of its own, a loop goes from one neuron to the next to the next, and every
 * loop has a seed that says which loop it is.
 *
 * Owner, 2026-12-27: "each one of the commands has a neuron, and then it has neurons to go up and down and around in the
 * document ... it could just go from one to the next to the next, and it goes in a loop ... I want each one to have a
 * seed. What the seed does is it tells the computer which zip loop you're doing, or run command loop ... for input and
 * output ... it allows the AI to work in multiple places at once if you add multiple loops."
 *
 *   The ring   The commands stand in a fixed order. At each one the loop asks its neuron: yes or no. The first yes runs
 *              that command, and the loop goes on from the neuron after it. A whole turn without a yes ends the loop.
 *   The seed   run1, run2 ... for run-command loops, zip1, zip2 ... for zip loops. It stands in front of everything the
 *              loop hears and writes: run1.hear(`..`), run1.write(`..`). It is the loop's name, not a random number.
 *   The place  Every seed has its own cursor. Loops may work in the same document: when one adds or removes a line, the
 *              other cursors stay on the line they were on.
 *
 * The loops take turns, one command each, so none waits for another to finish. There is one model, so this is not faster
 * than one loop after the other. What decides yes or no is a LoopBrain: the neurons on Kimi's state (open-model/
 * loop-neurons.ts) or the command neurons of the mesh (meshBrain below).
 *
 * On for jobs in a file on the own network (ownLoopsOn); Kimi's and the mesh's loops wait for NEUROCLAW_COMMAND_LOOPS=on. Pure: no files, no network, nothing from outside this repository.
 */
import { meshCodeOn } from "./mesh-code.js";
import { CommandGate, readProgram, speak } from "./open-model/command-io.js";
import { packZip, unpackZip, ZIP_FOLDERS, type ZipTree } from "./zip-halt.js";

/**
 * NeuroClaw's own network does "In list.txt: delete the milk line" in command loops by itself (loop-net.ts). On, since the
 * owner's "only in Bun loops" (2026-12-31): it does the wordings it was taught right (docs/COMMAND_LOOPS.md) and stops at the
 * rest. NEUROCLAW_COMMAND_LOOPS=off switches it off; =on adds the parts nobody measured on whole jobs, below.
 */
export const ownLoopsOn = (env: NodeJS.ProcessEnv = process.env): boolean => !/^(0|off|false|no)$/i.test((env.NEUROCLAW_COMMAND_LOOPS ?? "").trim());

/** The same loops on Kimi (work_in_places) and a neuron in the mesh for every command. Off by default. */
export const commandLoopsOn = (env: NodeJS.ProcessEnv = process.env): boolean => /^(1|on|true|yes)$/i.test((env.NEUROCLAW_COMMAND_LOOPS ?? "").trim());

// ---- the seed ---------------------------------------------------------------

export interface Seed { kind: "run" | "zip"; n: number }
const SEED = /^(run|zip)([1-9]\d{0,3})$/;

export const seedName = (s: Seed): string => `${s.kind}${s.n}`;
export function parseSeed(text: string): Seed | null {
  const m = SEED.exec(text);
  return m ? { kind: m[1] as Seed["kind"], n: Number(m[2]) } : null;
}
/** A command as the loop with this seed writes it: run2.write. */
export const withSeed = (seed: Seed | string, command: string): string => `${typeof seed === "string" ? seed : seedName(seed)}.${command}`;
/** "run2.write" as the loop it belongs to and the command; a command without a seed has none. */
export function splitSeed(name: string): { seed: string | null; command: string } {
  const at = name.indexOf(".");
  return at > 0 && parseSeed(name.slice(0, at)) ? { seed: name.slice(0, at), command: name.slice(at + 1) } : { seed: null, command: name };
}

// ---- the document ------------------------------------------------------------

/** Where a loop is: the line, and the character in it. Row 0 in an empty document. */
export interface Place { row: number; col: number }

/** Text lines that several loops work in at once, each at its own place. */
export class SharedDocument {
  readonly lines: string[];
  private readonly places = new Map<string, Place>();

  constructor(text = "") {
    this.lines = text === "" ? [] : text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  }

  get text(): string { return this.lines.length ? `${this.lines.join("\n")}\n` : ""; }

  /** The place of a loop; a new one starts on the first line. */
  at(seed: string): Place {
    let p = this.places.get(seed);
    if (!p) this.places.set(seed, (p = { row: 0, col: 0 }));
    return p;
  }

  leave(seed: string): void { this.places.delete(seed); }

  move(seed: string, row: number, col = 0): void {
    const p = this.at(seed);
    p.row = Math.max(0, Math.min(row, this.lines.length - 1));
    p.col = Math.max(0, Math.min(col, (this.lines[p.row] ?? "").length));
  }

  /** New lines before line `row`. Every place at or below it moves down with its line. */
  insert(row: number, text: string[]): void {
    const wasEmpty = this.lines.length === 0;
    this.lines.splice(row, 0, ...text);
    if (!wasEmpty) for (const p of this.places.values()) if (p.row >= row) p.row += text.length;
  }

  /** Takes a line out. Places below it move up with their line; a place on it goes to the line that took its spot. */
  remove(row: number): void {
    this.lines.splice(row, 1);
    for (const p of this.places.values()) {
      if (p.row > row) p.row--;
      else if (p.row === row) p.col = 0;
      p.row = Math.max(0, Math.min(p.row, this.lines.length - 1));
    }
  }

  /** `cut` characters of a line at `col` become `text`. Places further on in the line move with their letter. */
  splice(row: number, col: number, cut: number, text: string): void {
    const line = this.lines[row] ?? "";
    this.lines[row] = line.slice(0, col) + text + line.slice(col + cut);
    for (const p of this.places.values()) {
      if (p.row !== row || p.col < col) continue;
      p.col = p.col >= col + cut ? p.col + text.length - cut : col;
    }
  }

  /** The lines around a loop's place, numbered, its own line marked ">" and the spot in it "|". */
  view(seed: string, max = 24): string {
    if (!this.lines.length) return "(empty)";
    const p = this.at(seed);
    const from = Math.max(0, Math.min(p.row - (max >> 1), this.lines.length - max)), to = Math.min(this.lines.length, from + max);
    const out = from > 0 ? [`  ... ${from} more above`] : [];
    for (let i = from; i < to; i++) {
      const l = this.lines[i];
      out.push(i === p.row ? `> ${i + 1} ${l.slice(0, p.col)}|${l.slice(p.col)}` : `  ${i + 1} ${l}`);
    }
    if (to < this.lines.length) out.push(`  ... ${this.lines.length - to} more below`);
    return out.join("\n");
  }
}

// ---- the commands -------------------------------------------------------------

/** What a loop's command works on. */
export interface LoopPlace { seed: string; doc: SharedDocument; said: string[] }

/** One command, and so one neuron in the ring. */
export interface LoopCommand {
  name: string;
  about: string;
  /** none: the neuron alone is the command. text: one text goes with it. object: named values do. */
  input: "none" | "text" | "object";
  /** What came of it, or an Error with why it could not be done. */
  run(place: LoopPlace, input: Record<string, unknown>): string | Promise<string>;
}

const words = /\S+/g;
const text = (input: Record<string, unknown>, key = "text"): string => (typeof input[key] === "string" ? input[key] as string : "");
const onLine = ({ doc, seed }: LoopPlace): string => (doc.lines.length ? `on line ${doc.at(seed).row + 1}` : "the document is empty");
const newLines = (input: Record<string, unknown>): string[] => {
  if (typeof input.text !== "string") throw new Error("the words are missing");
  return input.text.replace(/\r\n/g, "\n").replace(/^\n+|\n+$/g, "").split("\n");
};
function vertical(by: number) {
  return (c: LoopPlace): string => {
    const row = c.doc.at(c.seed).row + by;
    if (row < 0) throw new Error("already on the first line");
    if (row >= c.doc.lines.length) throw new Error("already on the last line");
    c.doc.move(c.seed, row);
    return onLine(c);
  };
}

/** The end of this loop. */
export const DONE = "done";

/** The commands of a document loop, in the order the loop goes round them. */
export const DOCUMENT_COMMANDS: readonly LoopCommand[] = [
  { name: "up", about: "one line up", input: "none", run: vertical(-1) },
  { name: "down", about: "one line down", input: "none", run: vertical(1) },
  {
    name: "left", about: "one word to the left", input: "none", run: (c) => {
      const p = c.doc.at(c.seed), before = [...(c.doc.lines[p.row] ?? "").matchAll(words)].filter((m) => m.index < p.col).pop();
      if (!before) throw new Error("already at the start of the line");
      p.col = before.index;
      return `before "${before[0]}"`;
    },
  },
  {
    name: "right", about: "one word to the right", input: "none", run: (c) => {
      const p = c.doc.at(c.seed), line = c.doc.lines[p.row] ?? "";
      if (p.col >= line.length) throw new Error("already at the end of the line");
      const next = [...line.matchAll(words)].find((m) => m.index > p.col);
      p.col = next ? next.index : line.length;
      return next ? `before "${next[0]}"` : "at the end of the line";
    },
  },
  { name: "top", about: "to the first line", input: "none", run: (c) => { c.doc.move(c.seed, 0); return onLine(c); } },
  { name: "bottom", about: "to the last line", input: "none", run: (c) => { c.doc.move(c.seed, c.doc.lines.length - 1); return onLine(c); } },
  {
    name: "find", about: "to the next line with these words", input: "text", run: (c, input) => {
      const want = text(input).trim().toLowerCase(), n = c.doc.lines.length, from = c.doc.at(c.seed).row;
      if (!want) throw new Error("find needs the words to look for");
      for (let k = 1; k <= n; k++) {
        const row = (from + k) % n, col = c.doc.lines[row].toLowerCase().indexOf(want);
        if (col >= 0) { c.doc.move(c.seed, row, col); return onLine(c); }
      }
      throw new Error("those words are not in the document");
    },
  },
  {
    name: "write", about: "a new line under this one", input: "text", run: (c, input) => {
      const add = newLines(input), row = c.doc.lines.length ? c.doc.at(c.seed).row + 1 : 0;
      c.doc.insert(row, add);
      c.doc.move(c.seed, row + add.length - 1);
      return onLine(c);
    },
  },
  {
    name: "write_above", about: "a new line over this one", input: "text", run: (c, input) => {
      const add = newLines(input), row = c.doc.at(c.seed).row;
      c.doc.insert(row, add);
      c.doc.move(c.seed, row + add.length - 1);
      return onLine(c);
    },
  },
  {
    name: "type", about: "words at the | in this line", input: "text", run: (c, input) => {
      const add = text(input).replace(/\s*\n\s*/g, " ");
      if (!add) throw new Error("type needs the words");
      if (!c.doc.lines.length) c.doc.insert(0, [""]);
      const p = c.doc.at(c.seed);
      c.doc.splice(p.row, p.col, 0, add);
      return onLine(c);
    },
  },
  {
    name: "replace", about: "old words by new ones", input: "object", run: (c, input) => {
      const old = text(input, "old"), to = text(input, "new"), n = c.doc.lines.length, from = c.doc.at(c.seed).row;
      if (!old) throw new Error('replace needs {"old": "...", "new": "..."}');
      for (let k = 0; k < n; k++) {
        const row = (from + k) % n, col = c.doc.lines[row].indexOf(old);
        if (col < 0) continue;
        c.doc.splice(row, col, old.length, to.replace(/\s*\n\s*/g, " "));
        c.doc.move(c.seed, row, col);
        return onLine(c);
      }
      throw new Error("those words are not in the document");
    },
  },
  {
    name: "delete", about: "take this line out", input: "none", run: (c) => {
      if (!c.doc.lines.length) throw new Error("the document is empty");
      const { row } = c.doc.at(c.seed), gone = c.doc.lines[row];
      c.doc.remove(row);
      return `took out "${gone.slice(0, 60)}"`;
    },
  },
  { name: "say", about: "tell the person something", input: "text", run: (c, input) => { if (!text(input).trim()) throw new Error("say needs the words"); c.said.push(text(input)); return "said"; } },
  { name: DONE, about: "the job is finished", input: "none", run: () => "finished" },
];

// ---- the loop ------------------------------------------------------------------

/** What a loop knows when it asks its neurons. */
export interface LoopView {
  seed: string;
  job: string;
  /** The commands it ran, as code without the seed, and what came of each. */
  did: Array<{ code: string; ok: boolean; result: string }>;
  /** The part of the document around its place. */
  file: string;
  /** The line it is on. */
  line: string;
  ring: readonly LoopCommand[];
}

/** What answers yes or no at each neuron, and writes what goes into a command. */
export interface LoopBrain {
  /** Reads how things stand once; the answer gives each neuron's yes, 0 to 1 (a half or more is yes). */
  look(view: LoopView): Promise<(command: string) => number>;
  /** The input for a command whose neuron said yes. */
  write(view: LoopView, command: LoopCommand): Promise<Record<string, unknown>>;
}

export interface LoopStep {
  seed: string;
  /** The neurons that were asked, in order. The last one said yes, unless none did. */
  asked: Array<{ command: string; yes: number }>;
  ran: string | null;
  input: Record<string, unknown>;
  ok: boolean;
  result: string;
}

/** Why a loop ended: it said so, no neuron said yes, too many commands, the same failure again, or it was stopped. */
export type LoopEnd = "done" | "quiet" | "limit" | "stuck" | "stopped";

export const YES = 0.5;
export const MAX_STEPS = 24;

const code = (c: LoopCommand, input: Record<string, unknown>): string =>
  c.input === "none" ? `${c.name}()` : `${c.name}(${JSON.stringify(c.input === "text" ? text(input) : input)})`;

export class CommandLoop {
  readonly seed: string;
  readonly did: LoopView["did"] = [];
  readonly said: string[] = [];
  end: LoopEnd | null = null;
  /** The neuron the loop is at. */
  private at = 0;

  constructor(seed: Seed, readonly job: string, readonly doc: SharedDocument, private readonly brain: LoopBrain,
    readonly ring: readonly LoopCommand[] = DOCUMENT_COMMANDS, private readonly maxSteps = MAX_STEPS) {
    if (!ring.length) throw new Error("a loop needs at least one command");
    if (new Set(ring.map((c) => c.name)).size !== ring.length) throw new Error("every command in a loop needs its own name");
    this.seed = seedName(seed);
    doc.at(this.seed);
  }

  view(): LoopView { return { seed: this.seed, job: this.job, did: this.did, file: this.doc.view(this.seed), line: this.doc.lines[this.doc.at(this.seed).row] ?? "", ring: this.ring }; }

  /** From neuron to neuron until one says yes, and that command. */
  async step(): Promise<LoopStep> {
    if (this.end) throw new Error(`loop ${this.seed} has ended (${this.end})`);
    const view = this.view(), yes = await this.brain.look(view);
    const step: LoopStep = { seed: this.seed, asked: [], ran: null, input: {}, ok: true, result: "" };
    let fired: LoopCommand | null = null;
    for (let k = 0; k < this.ring.length && !fired; k++) {
      const c = this.ring[this.at];
      this.at = (this.at + 1) % this.ring.length;
      const y = yes(c.name);
      step.asked.push({ command: c.name, yes: y });
      if (y >= YES) fired = c;
    }
    if (!fired) { this.end = "quiet"; step.result = "no neuron said yes"; return step; }
    step.ran = fired.name;
    if (fired.input !== "none") step.input = await this.brain.write(view, fired);
    try { step.result = await fired.run({ seed: this.seed, doc: this.doc, said: this.said }, step.input); }
    catch (err) { step.ok = false; step.result = err instanceof Error ? err.message : String(err); }
    const now = { code: code(fired, step.input), ok: step.ok, result: step.result }, before = this.did[this.did.length - 1];
    this.did.push(now);
    if (fired.name === DONE) this.end = "done";
    else if (!now.ok && before && !before.ok && before.code === now.code) this.end = "stuck";
    else if (this.did.length >= this.maxSteps) this.end = "limit";
    return step;
  }
}

/** Several loops, one command each in turn, until all have ended. */
export class CommandLoops {
  private readonly loops = new Map<string, CommandLoop>();

  add(loop: CommandLoop): CommandLoop {
    if (this.loops.has(loop.seed)) throw new Error(`there is already a loop ${loop.seed}`);
    this.loops.set(loop.seed, loop);
    return loop;
  }

  /** The loop a seeded command belongs to: that is what the seed is for. */
  of(command: string): CommandLoop | null { const { seed } = splitSeed(command); return seed ? this.loops.get(seed) ?? null : null; }

  get all(): CommandLoop[] { return [...this.loops.values()]; }

  async run(o: { onStep?: (step: LoopStep, loop: CommandLoop) => void | Promise<void>; shouldStop?: () => boolean } = {}): Promise<CommandLoop[]> {
    for (let live = this.all.filter((l) => !l.end); live.length; live = live.filter((l) => !l.end)) {
      for (const loop of live) {
        if (o.shouldStop?.()) { for (const l of this.all) l.end ??= "stopped"; return this.all; }
        const step = await loop.step();
        await o.onStep?.(step, loop);
      }
    }
    return this.all;
  }
}

// ---- what a loop hears and writes, as command code -------------------------------

/** The three things a loop hears, with its seed. */
export function heard(seed: string, job: string, did: string, file: string): string {
  return [["hear", job], ["did", did], ["file", file]].map(([name, text]) => speak(withSeed(seed, name), text)).join("\n");
}

/** How things stand for a loop, as command code with its seed. */
export const loopCode = (view: LoopView): string =>
  heard(view.seed, view.job, view.did.map((d) => `${d.code} // ${d.ok ? "" : "not done: "}${d.result}`).join("\n") || "nothing yet", view.file);

/** The commands whose input is one text, with this loop's seed. */
const speaking = (view: LoopView): Set<string> => new Set(view.ring.filter((c) => c.input === "text").map((c) => withSeed(view.seed, c.name)));
/** The gate for one step of a loop: only these commands, only with its seed, and only one of them. */
export const loopGate = (view: LoopView, commands: readonly LoopCommand[] = view.ring): CommandGate =>
  new CommandGate(commands.map((c) => withSeed(view.seed, c.name)), speaking(view), 1, false);
/** The command written through loopGate, without its seed; null when it was cut off or carries another loop's seed. */
export function readLoopCommand(view: LoopView, source: string): { command: string; input: Record<string, unknown> } | null {
  const c = readProgram(source, speaking(view)).calls[0];
  if (!c) return null;
  const { seed, command } = splitSeed(c.name);
  return seed === view.seed ? { command, input: (c.arguments ?? {}) as Record<string, unknown> } : null;
}

// ---- a loop on the mesh ----------------------------------------------------------

/** The plugin the mesh's command neurons belong to (plugins/command-neurons.ts). */
export const COMMAND_NEURONS = "command-neurons";

/** What a zip loop needs of the mesh: PortLanes (port-lanes.ts) and ToolNeuronLayer (tool-neurons.ts) satisfy it. */
export interface MeshParts {
  lanes: {
    sendCode(name: string, code: string): Promise<unknown>; receiveCode(name: string, gate: CommandGate, max: number): Promise<string>;
    send(name: string, bytes: Uint8Array): Promise<unknown>; receive(name: string, count: number): Promise<Uint8Array>;
  };
  neurons: { decide(): { options: Array<{ plugin: string; tool: string; score: number }> } };
}

/**
 * The mesh as what answers. The seed is the lane: zip2 is heard and answers on neurons of its own. It hears the same code
 * as Kimi does, zip2.hear(`..`) and so on, and after that each command neuron says yes when it fires. What goes into a
 * command is what the lane then writes, zip2.write(`..`). On the Zip Loop runtime (NEUROCLAW_ZIP_LOOP=on) both travel as an
 * archive with the folder ports/zip2/.
 *
 * The neurons are wired, not taught. An earlier try to teach the mesh which of them to fire failed
 * (docs/ONEBRAIN_CHAT_AND_TOOLS.md), so on a mesh as it is a loop is quiet or does something senseless.
 */
export function meshBrain(mesh: MeshParts, maxBytes = 1024): LoopBrain {
  const folder = (seed: string): string => `${ZIP_FOLDERS.ports}${seed}/`;
  return {
    async look(view) {
      if (meshCodeOn()) await mesh.lanes.sendCode(view.seed, loopCode(view));
      else {
        const files = { "hear.txt": view.job, "did.txt": view.did.map((d) => `${d.code} // ${d.result}`).join("\n"), "file.txt": view.file };
        const tree: ZipTree = { files: Object.fromEntries(Object.entries(files).map(([n, t]) => [folder(view.seed) + n, t])) };
        await mesh.lanes.send(view.seed, packZip(tree));
      }
      const yes = new Map(mesh.neurons.decide().options.filter((o) => o.plugin === COMMAND_NEURONS).map((o) => [o.tool, o.score]));
      return (command) => yes.get(command) ?? 0;
    },
    async write(view, command) {
      if (meshCodeOn()) return readLoopCommand(view, await mesh.lanes.receiveCode(view.seed, loopGate(view, [command]), maxBytes))?.input ?? {};
      try {
        const out = unpackZip(await mesh.lanes.receive(view.seed, maxBytes)), input = JSON.parse(out.files[`${folder(view.seed)}${command.name}.json`]) as unknown;
        return input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
      } catch { return {}; }
    },
  };
}
