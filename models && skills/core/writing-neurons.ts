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
 *   a neuron for each command    say(`  hear(`  rules(`  result(`  file(     the whole beginning of a command at once
 *   the tools' own neurons       terminal.run( and so on: the neuron a tool has already (tool-neurons.ts). When it fires, that is
 *                                the command being written, and its input follows letter by letter.
 *
 * It is no tokenizer: the pieces are single bytes and the commands of the code itself. Nothing cuts words up, and nothing was
 * counted from texts.
 *
 *   In    one step of the mesh drives the neuron of the piece. The clock neuron goes on, off, on ..., as with bits, so "ll" is
 *         two letters.
 *   Out   the clock neuron out changes when the mesh writes something. What it writes is the piece whose neuron is strongest, if
 *         that one stands out from the rest of the network. No clock, a tie or nothing that stands out is silence; nothing is
 *         made up. The gate in mesh-code.ts still ends a run at the first byte that is no command code.
 *
 * A word a person typed can look like a command. Only a command of the code drives a command neuron; in what someone said the
 * same letters are letters. A tool's neuron is not driven by what is heard: the tool layer does that when the tool really ran.
 *
 * The neurons are wired, not taught: the mesh has as little to say with them as without. What it costs is in docs/BUN_LOOP.md.
 * Pure: no files, no network, nothing from outside this repository.
 */
import {
  ZipLoopInterface, zipLoopIdsFor, ZIP_AMBIGUOUS_MARGIN, ZIP_INPUT_STEPS, ZIP_LOOP_NO_DRIVEN, ZIP_LOOP_READ_ONLY,
  type HyperDimensionalEngine,
} from "./onebrain.js";
import { MAX_MESH_NEURONS, waveForMeaning } from "./net-skill-graft.js";
import { HEAR, SAY, readProgram } from "./open-model/command-io.js";

/** Off by default: nobody has taught these neurons yet, and they make the mesh bigger. */
export const writingNeuronsOn = (env: NodeJS.ProcessEnv = process.env): boolean => /^(1|on|true|yes)$/i.test((env.NEUROCLAW_WRITING_NEURONS ?? "").trim());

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
    [SAY, "`", "speaks to the person"], [HEAR, "`", "what the person said"], ["rules", "`", "what the app tells it"],
    ["result", "`", "what a command gave back"], ["file", "", "a file"],
  ] as const).map(([name, tick, about]): WritingPiece => ({ key: name, kind: "command", bytes: Buffer.from(`${name}(${tick}`), about })),
];

const COMMANDS = WRITING_PIECES.map((p, at) => ({ at, text: Buffer.from(p.bytes).toString("latin1"), kind: p.kind })).filter((p) => p.kind === "command");
/** The commands of code the app itself wrote whose input is one text. */
const SPEAKING: ReadonlySet<string> = new Set([SAY, HEAR, "rules", "result"]);

/** Command code as pieces: places in WRITING_PIECES, in order. Their bytes one after another are the code again. */
export function piecesOf(code: string): number[] {
  const starts: number[] = [], out: number[] = [];
  readProgram(code, SPEAKING, starts);
  const begins = new Set(starts);
  for (let i = 0; i < code.length;) {
    const command = begins.has(i) ? COMMANDS.find((c) => code.startsWith(c.text, i)) : undefined;
    if (command) { out.push(command.at); i += command.text.length; continue; }
    const letter = String.fromCodePoint(code.codePointAt(i)!);
    out.push(...Buffer.from(letter, "utf8"));
    i += letter.length;
  }
  return out;
}

const attached = new WeakMap<HyperDimensionalEngine, number[]>();

/** The writing neurons a mesh has, in the order of WRITING_PIECES; null when it has none. */
export const writingNeuronsOf = (engine: HyperDimensionalEngine): readonly number[] | null => attached.get(engine) ?? null;

/** Gives a mesh its writing neurons, once. Null when it has no room for all of them: half an alphabet is no use. */
export function attachWritingNeurons(engine: HyperDimensionalEngine): readonly number[] | null {
  const have = attached.get(engine);
  if (have) return have;
  if (engine.getNeuronCount() + WRITING_PIECES.length > MAX_MESH_NEURONS) return null;
  const ids = engine.addNeurons(WRITING_PIECES.length);
  if (ids.length !== WRITING_PIECES.length) return null;
  ids.forEach((id, i) => {
    // Each its own wave, as tool neurons have, so two pieces can be told apart in the shared pool.
    const wave = waveForMeaning(`writing ${WRITING_PIECES[i].key}: ${WRITING_PIECES[i].about}`);
    engine.setWaveSignature(id, wave.frequency, wave.phase);
    engine.setNeuronGroup(id, WRITING_GROUP);
  });
  attached.set(engine, ids);
  return ids;
}

/** Tools the mesh may write, "plugin.tool", and the neuron each has (ToolNeuronLayer.writers). */
export type ToolWriters = () => Iterable<readonly [string, number]>;

/** The Zip Loop's doorway with a neuron for every piece in the place of the two bit neurons. The clock neurons are the same. */
export class WritingDoor extends ZipLoopInterface {
  private readonly neurons: readonly number[];
  private lastPiece: { neuron: number; clock: boolean } | null = null;
  /** The bytes of a piece the mesh wrote that were not taken yet. */
  private ready: number[] = [];

  constructor(engine: HyperDimensionalEngine, neurons: readonly number[], private readonly tools: ToolWriters = () => []) {
    super(engine, zipLoopIdsFor(engine));
    this.neurons = neurons;
  }

  protected override doorwayNeurons(): number[] { return [...super.doorwayNeurons(), ...this.neurons]; }

  /** One piece in: its neuron, and the clock on or off in turn. Read-only; learnFromEvent() learns from the whole. */
  private drive(piece: number): void {
    const clock = (this.bitsSent++ & 1) === 0, neuron = this.neurons[piece], ceiling = this.engine.getPropagationSteps();
    this.lastPiece = { neuron, clock };
    this.engine.setPropagationSteps(ZIP_INPUT_STEPS);
    try { this.engine.process(this.pulseVector(), undefined, this.driven(this.lastPiece), this.memoryVale(), ZIP_LOOP_READ_ONLY); }
    finally { this.engine.setPropagationSteps(ceiling); }
  }

  private driven(p: { neuron: number; clock: boolean }): Set<number> { return new Set(p.clock ? [p.neuron, this.ids.toggleIn!] : [p.neuron]); }

  /** Command code in, one piece for each step. */
  *sendCode(code: string): Generator<number> {
    for (const piece of piecesOf(code)) { this.drive(piece); yield piece; }
  }

  override sendByte(byte: number): void {
    if (!Number.isInteger(byte) || byte < 0 || byte > 255) throw new RangeError(`WritingDoor.sendByte: expected an integer from 0 to 255, got ${String(byte)}`);
    this.drive(byte);
  }

  override sendBytes(bytes: Uint8Array | ArrayLike<number>): void {
    const all = Array.from(bytes), bad = all.findIndex((b) => !Number.isInteger(b) || b < 0 || b > 255);
    if (bad >= 0) throw new RangeError(`WritingDoor.sendBytes: byte ${bad} is ${String(all[bad])}, expected an integer from 0 to 255`);
    if (!all.length) return;
    for (const b of all) this.drive(b);
    this.learnFromEvent();
  }

  /** The message is over: learn from it once, with its last piece still there (as ZipLoopInterface.learnFromEvent does). */
  override learnFromEvent(): void {
    if (!this.lastPiece) return;
    this.bitsSent = 0;
    this.toggleOutWasHigh = false;
    this.ready = [];
    this.engine.process(this.pulseVector(), undefined, this.driven(this.lastPiece));
  }

  /**
   * The next byte, or null for a moment of silence. A moment is one step of the mesh: a piece needs no more, and every step of
   * the bigger mesh costs more than one of the small one.
   */
  override nextOutputByte(): number | null {
    if (!this.ready.length) this.ready.push(...(this.readPiece() ?? []));
    return this.ready.shift() ?? null;
  }

  /** One read tick: what it wrote, or null when the clock stood still or no neuron stood out. */
  private readPiece(): Uint8Array | null {
    const read = this.engine.process(this.idleVector(), undefined, ZIP_LOOP_NO_DRIVEN, this.memoryVale(), ZIP_LOOP_READ_ONLY);
    this.lastSettleIterations = read.settleIterations;
    const line = this.activeLine(), high = this.engine.getNeuronEnergy(this.ids.toggleOut!) > line;
    if (high === this.toggleOutWasHigh) return null;
    this.toggleOutWasHigh = high;
    let best: Uint8Array | string | null = null, most = -Infinity, second = -Infinity;
    const look = (neuron: number, writes: Uint8Array | string): void => {
      const energy = this.engine.getNeuronEnergy(neuron);
      if (energy > most) { second = most; most = energy; best = writes; } else if (energy > second) second = energy;
    };
    this.neurons.forEach((neuron, i) => look(neuron, WRITING_PIECES[i].bytes));
    for (const [name, neuron] of this.tools()) look(neuron, `${name}(`);
    if (most <= line) return null;
    if (most - second <= ZIP_AMBIGUOUS_MARGIN) { this.ambiguousCount++; return null; }
    return typeof best === "string" ? Buffer.from(best) : best;
  }
}

let warned = false;
/** The doorway chat uses into a mesh: the bit neurons, or with NEUROCLAW_WRITING_NEURONS=on a neuron for every piece. */
export function meshDoor(engine: HyperDimensionalEngine, tools?: ToolWriters): ZipLoopInterface {
  const neurons = writingNeuronsOn() ? attachWritingNeurons(engine) : null;
  if (neurons) return new WritingDoor(engine, neurons, tools);
  if (writingNeuronsOn() && !warned) { warned = true; console.warn(`The network has no room for ${WRITING_PIECES.length} writing neurons (${MAX_MESH_NEURONS} at most), so it keeps its 0 and 1.`); }
  return new ZipLoopInterface(engine, zipLoopIdsFor(engine));
}
