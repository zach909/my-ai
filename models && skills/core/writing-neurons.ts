/**
 * Writing neurons: a neuron for every piece there is to write, not only one for 0 and one for 1.
 *
 * Owner, 2026-12-31: "I what more Nerons one for every peace of thing to write not just zero and one".
 *
 * Without this the mesh hears and writes command code (mesh-code.ts) through two bit neurons, so one letter is eight steps and
 * no neuron stands for anything a person would know. With NEUROCLAW_WRITING_NEURONS=on it gets
 *
 *   a neuron for each byte       a, B, 7, "?", space, new line ... A letter like é is two bytes, so two neurons one after the
 *                                other, and an emoji is four. All 256 are there, so there is nothing it cannot write.
 *   a neuron for each command    say(`  hear(`  rules(`  result(`  file(     the whole beginning of a command at once, and one
 *                                for its end, `). They take the places of the 0, the 1 and the clock, in and out: six for six.
 *   the tools' own neurons       terminal.run( and so on: the neuron a tool has already (tool-neurons.ts). When it fires, that is
 *                                the command being written, and its input follows letter by letter. What the tool gave back
 *                                comes in the same way, so a tool (and Kimi) needs no 0 and 1 of its own either.
 *
 * Owner, the same day: "Replace 3 neron with zip comand neurons". A zip command is a Bun command: Bun here is a kind of zip.
 *
 * It is no tokenizer: the pieces are single bytes and the commands of the code itself. Nothing cuts words up, and nothing was
 * counted from texts.
 *
 *   In    one step of the mesh drives the neuron of the piece. Between two of the same there is a step with nothing, so "ll" is
 *         two letters.
 *   Out   the mesh writes a piece when its neuron becomes the strongest, if it stands out from the rest of the network and is
 *         three times as strong as the next one. One that stays the strongest is still the same letter; for "ll" it lets go in
 *         between. What is still loud from hearing is not an answer. Anything less clear is silence; nothing is made up. The
 *         gate in mesh-code.ts still ends a run at the first byte that is no command code.
 *
 * A word a person typed can look like a command. Only a command of the code drives a command neuron; in what someone said the
 * same letters are letters. A tool's neuron is not driven by what is heard: the tool layer does that when the tool really ran.
 *
 * The neurons are wired, not taught: the mesh has as little to say with them as without. What it costs is in docs/BUN_LOOP.md.
 * Pure: no files, no network, nothing from outside this repository.
 */
import {
  ZipLoopInterface, zipLoopIdsFor, ZIP_INPUT_STEPS, ZIP_LOOP_NO_DRIVEN, ZIP_LOOP_READ_ONLY,
  type HyperDimensionalEngine,
} from "./onebrain.js";
import { MAX_MESH_NEURONS, waveForMeaning } from "./net-skill-graft.js";
import { meshCodeOn } from "./mesh-code.js";
import { HEAR, SAY, readProgram } from "./open-model/command-io.js";

/** Off by default: nobody has taught these neurons yet, and they make the mesh bigger. Only for command code: the old Zip Loop's archives stay bits. */
export const writingNeuronsOn = (env: NodeJS.ProcessEnv = process.env): boolean => meshCodeOn(env) && /^(1|on|true|yes)$/i.test((env.NEUROCLAW_WRITING_NEURONS ?? "").trim());

/** The group these neurons carry in the mesh. */
export const WRITING_GROUP = "writing";

export interface WritingPiece {
  /** "a", "byte-195", "say": the neuron's own name. */
  key: string;
  kind: "sign" | "byte" | "command";
  /** What it writes. */
  bytes: Uint8Array;
  /** What it is, for a person. */
  about: string;
}

const SIGN_NAMES: Record<number, string> = { 0x09: "tab", 0x0a: "new line", 0x20: "space" };

function bytePiece(b: number): WritingPiece {
  const bytes = Uint8Array.of(b), char = String.fromCharCode(b);
  if (SIGN_NAMES[b]) return { key: SIGN_NAMES[b].replace(" ", "-"), kind: "sign", bytes, about: SIGN_NAMES[b] };
  if (b > 0x20 && b < 0x7f) return { key: char, kind: "sign", bytes, about: /[a-z]/.test(char) ? `small ${char}` : /[A-Z]/.test(char) ? `capital ${char}` : char };
  const about = b < 0x20 || b === 0x7f ? "a control sign"
    : b < 0xc0 ? "a further part of a letter such as é"
      : b === 0xc0 || b === 0xc1 || b > 0xf4 ? "only in things that are not text"
        : `the first part of a letter in ${b < 0xe0 ? "two parts, such as é" : b < 0xf0 ? "three parts, such as €" : "four parts, such as an emoji"}`;
  return { key: `byte-${b}`, kind: "byte", bytes, about };
}

/** The pieces that are not a tool: the 256 bytes first, so a byte's place in the list is the byte, then the commands. */
export const WRITING_PIECES: readonly WritingPiece[] = [
  ...Array.from({ length: 256 }, (_, b) => bytePiece(b)),
  ...([
    [SAY, "say(`", "speaks to the person"], [HEAR, "hear(`", "what the person said"], ["rules", "rules(`", "what the app tells it"],
    ["result", "result(`", "what a command gave back"], ["file", "file(", "a file"], ["end", "`)", "the end of a command"],
  ] as const).map(([key, text, about]): WritingPiece => ({ key, kind: "command", bytes: Buffer.from(text), about })),
];
/** How many are bytes; the command neurons come after them. */
const BYTES = 256;

const COMMANDS = WRITING_PIECES.map((p, at) => ({ at, text: Buffer.from(p.bytes).toString("latin1"), kind: p.kind })).filter((p) => p.kind === "command");
const END = COMMANDS.pop()!;
/** The commands of code the app itself wrote whose input is one text. */
const SPEAKING: ReadonlySet<string> = new Set([SAY, HEAR, "rules", "result"]);

/** Command code as pieces: places in WRITING_PIECES, in order. Their bytes one after another are the code again. */
export function piecesOf(code: string): number[] {
  const starts: number[] = [], ends: number[] = [], out: number[] = [];
  readProgram(code, SPEAKING, starts, ends);
  const begins = new Set(starts), closes = new Set(ends);
  for (let i = 0; i < code.length;) {
    const command = closes.has(i) ? END : begins.has(i) ? COMMANDS.find((c) => code.startsWith(c.text, i)) : undefined;
    if (command) { out.push(command.at); i += command.text.length; continue; }
    const letter = String.fromCodePoint(code.codePointAt(i)!);
    out.push(...Buffer.from(letter, "utf8"));
    i += letter.length;
  }
  return out;
}

/** How many steps of the mesh it takes to hear these: one for each, and one between two of the same. */
export const stepsOf = (pieces: readonly number[]): number => pieces.length + pieces.filter((p, i) => i > 0 && p === pieces[i - 1]).length;

/**
 * How many times as strong as the next one a neuron must be to write. An untaught network is never quite still, and one of its
 * 262 neurons is always first. Measured in the app, 12 messages of about 230 steps: first is 1.1 times the second as a rule, over 3
 * in 2 of the messages, 4.9 at most. One such piece is refused by the gate unless it happens to be a command, and three steps without
 * a next one end the run, so what is left over is nothing a person sees.
 */
const CLEAR = 3;

const attached = new WeakMap<HyperDimensionalEngine, number[]>();

/** The writing neurons a mesh has, in the order of WRITING_PIECES; null when it has none. */
export const writingNeuronsOf = (engine: HyperDimensionalEngine): readonly number[] | null => attached.get(engine) ?? null;

/** The places the 0, the 1 and the clock had, in and out. The command neurons take them. */
const commandPlaces = (engine: HyperDimensionalEngine): number[] => Object.values(zipLoopIdsFor(engine)) as number[];

/** Each its own wave, as tool neurons have, so two pieces can be told apart in the shared pool. */
function giveWave(engine: HyperDimensionalEngine, id: number, piece: WritingPiece): void {
  const wave = waveForMeaning(`writing ${piece.key}: ${piece.about}`);
  engine.setWaveSignature(id, wave.frequency, wave.phase);
}

/**
 * Gives a mesh its writing neurons, once. The six command neurons are the ones that were 0, 1 and clock, so only the bytes are
 * new. Null when it has no room for all of them: half an alphabet is no use.
 */
export function attachWritingNeurons(engine: HyperDimensionalEngine): readonly number[] | null {
  const have = attached.get(engine);
  if (have) return have;
  const places = commandPlaces(engine);
  if (engine.getNeuronCount() <= Math.max(...places) || engine.getNeuronCount() + BYTES > MAX_MESH_NEURONS) return null;
  const bytes = engine.addNeurons(BYTES);
  if (bytes.length !== BYTES) return null;
  const ids = [...bytes, ...places];
  ids.forEach((id, i) => { giveWave(engine, id, WRITING_PIECES[i]); engine.setNeuronGroup(id, WRITING_GROUP); });
  attached.set(engine, ids);
  return ids;
}

/** Tools the mesh may write, "plugin.tool", and the neuron each has (ToolNeuronLayer.writers). */
export type ToolWriters = () => Iterable<readonly [string, number]>;

/** The network's doorway with a neuron for every piece. The 0, the 1 and the clock are gone: their places are command neurons. */
export class WritingDoor extends ZipLoopInterface {
  private readonly neurons: readonly number[];
  /** The neuron driven last. */
  private last: number | null = null;
  /** The neuron that was strongest the moment before, heard or written. */
  private loud: number | null = null;
  /** The bytes of a piece the mesh wrote that were not taken yet. */
  private ready: number[] = [];
  private wrote = false;

  constructor(engine: HyperDimensionalEngine, neurons: readonly number[], private readonly tools: ToolWriters = () => []) {
    super(engine, zipLoopIdsFor(engine));
    this.neurons = neurons;
    // The bit doorway this is built on just gave these six the waves of a 0, a 1 and a clock.
    for (let i = BYTES; i < neurons.length; i++) giveWave(engine, neurons[i], WRITING_PIECES[i]);
  }

  protected override doorwayNeurons(): number[] { return [...this.neurons]; }

  /** One neuron in, for one step, after a step with nothing when it is the same one again. Read-only; learnFromEvent() learns from the whole. */
  private drive(neuron: number): void {
    const ceiling = this.engine.getPropagationSteps();
    this.engine.setPropagationSteps(ZIP_INPUT_STEPS);
    try {
      if (neuron === this.last) this.idleTick();
      this.engine.process(this.pulseVector(), undefined, new Set([neuron]), this.memoryVale(), ZIP_LOOP_READ_ONLY);
    } finally { this.engine.setPropagationSteps(ceiling); }
    this.last = neuron;
  }

  /**
   * Command code in, one piece for each step. With `tool` the code begins with that tool's command, and the tool's own neuron
   * is the first step in the place of the letters of its name.
   */
  *sendCode(code: string, tool?: { key: string; neuron: number }): Generator<void> {
    let pieces = piecesOf(code);
    if (tool && code.startsWith(`${tool.key}(`)) { pieces = pieces.slice(tool.key.length + 1); this.drive(tool.neuron); yield; }
    for (const piece of pieces) { this.drive(this.neurons[piece]); yield; }
  }

  override sendByte(byte: number): void {
    if (!Number.isInteger(byte) || byte < 0 || byte > 255) throw new RangeError(`WritingDoor.sendByte: expected an integer from 0 to 255, got ${String(byte)}`);
    this.drive(this.neurons[byte]);
  }

  override sendBytes(bytes: Uint8Array | ArrayLike<number>): void {
    const all = Array.from(bytes), bad = all.findIndex((b) => !Number.isInteger(b) || b < 0 || b > 255);
    if (bad >= 0) throw new RangeError(`WritingDoor.sendBytes: byte ${bad} is ${String(all[bad])}, expected an integer from 0 to 255`);
    if (!all.length) return;
    for (const b of all) this.drive(this.neurons[b]);
    this.learnFromEvent();
  }

  override sendBit(): void { throw new Error("This network has no 0 and 1: it hears whole letters and commands (writing-neurons.ts)."); }
  override receiveBits(): Array<0 | 1> { throw new Error("This network has no 0 and 1: it writes whole letters and commands (writing-neurons.ts)."); }

  /** The message is over: learn from it once, with its last piece still there (as ZipLoopInterface.learnFromEvent does). */
  override learnFromEvent(): void {
    if (this.last === null) return;
    this.loud = this.last;
    this.ready = [];
    this.wrote = false;
    this.engine.process(this.pulseVector(), undefined, new Set([this.last]));
  }

  /**
   * The next byte, or null for a moment of silence. Before the mesh has written anything a moment is one step. After that it is
   * up to three, because between two of the same letter there is a step with nothing.
   */
  override nextOutputByte(): number | null {
    for (let steps = this.wrote ? 3 : 1; steps > 0 && !this.ready.length; steps--) this.ready.push(...(this.readPiece() ?? []));
    if (this.ready.length) this.wrote = true;
    return this.ready.shift() ?? null;
  }

  /** One read step: what it wrote, or null when no neuron stands out or it is still the one from before. */
  private readPiece(): Uint8Array | null {
    const read = this.engine.process(this.idleVector(), undefined, ZIP_LOOP_NO_DRIVEN, this.memoryVale(), ZIP_LOOP_READ_ONLY);
    this.lastSettleIterations = read.settleIterations;
    let best: Uint8Array | string = "", strongest: number | null = null, most = -Infinity, second = -Infinity;
    const look = (neuron: number, writes: Uint8Array | string): void => {
      const energy = this.engine.getNeuronEnergy(neuron);
      if (energy > most) { second = most; most = energy; best = writes; strongest = neuron; } else if (energy > second) second = energy;
    };
    this.neurons.forEach((neuron, i) => look(neuron, WRITING_PIECES[i].bytes));
    for (const [name, neuron] of this.tools()) look(neuron, `${name}(`);
    if (most <= this.activeLine()) { this.loud = null; return null; }
    if (strongest === this.loud) return null;
    this.loud = null;
    if (most < second * CLEAR) { this.ambiguousCount++; return null; }
    this.loud = strongest;
    return typeof best === "string" ? Buffer.from(best) : best;
  }
}

let warned = false;
/** The doorway chat uses into a mesh: the bit neurons, or with NEUROCLAW_WRITING_NEURONS=on a neuron for every piece. */
export function meshDoor(engine: HyperDimensionalEngine, tools?: ToolWriters): ZipLoopInterface {
  const neurons = writingNeuronsOn() ? attachWritingNeurons(engine) : null;
  if (neurons) return new WritingDoor(engine, neurons, tools);
  if (writingNeuronsOn() && !warned) { warned = true; console.warn(`The network has no room for ${BYTES} more neurons (${MAX_MESH_NEURONS} at most), so it keeps its 0 and 1.`); }
  return new ZipLoopInterface(engine, zipLoopIdsFor(engine));
}
