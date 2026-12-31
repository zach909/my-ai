/**
 * The mesh reads and writes Bun command code, like every other AI here.
 *
 * Owner, 2026-12-30: "All communications must come in or out from the bun code loop. No other ways. No tokenizer."
 *
 * The open model did already (open-model/command-io.ts). The mesh did not: a message went in as a gzip archive and a
 * reply had to come back as one. Now the same code goes through the mesh's two bit neurons, one bit at a time:
 *
 *   In    rules(`Confidence: ...`)      the skills and dials for this message, when there are any
 *         hear(`hi`)                    what the person said, one command for each paragraph
 *         terminal.run({..})            a tool that ran, and
 *         result(`..`)                  what came back
 *         mic.hear({"bytes":".."})      sound, a picture or any other raw bytes, base64 (doorways, port lanes)
 *         file({"path":"..","text":".."})   a file (bytes instead of text when it is not text)
 *   Out   say(`Hello!`)                 what it tells the person
 *         speaker.say({"bytes":".."})   sound or a picture it makes
 *         terminal.run({"command":..})  a tool's input, for a tool neuron that said yes
 *
 * With NEUROCLAW_WRITING_NEURONS=on it goes through a neuron for every letter and command instead (writing-neurons.ts).
 *
 * The bytes are the text's own UTF-8 bytes. Nothing cuts them into words and nothing packs them.
 *
 * Out is strict, and nothing is made up: the mesh has only a 0 and a 1 to say, so unlike with Kimi there is no second
 * best to take. The first byte that cannot be command code ends the run, and what was not a whole command is not shown.
 *
 * The old way is behind NEUROCLAW_ZIP_LOOP=on. Pure: no files, no network, nothing from outside this repository.
 */
import type { BitDoorway, ZipTree } from "./zip-halt.js";
import { ZIP_FOLDERS } from "./zip-halt.js";
import { CommandGate, HEAR, SAY, readProgram, sayStream, speak } from "./open-model/command-io.js";
import type { ToolCall } from "./open-model/chat-format.js";
import { otherWaysOpen, zipLoopOn } from "./runtime.js";

/** The mesh talks in command code. Off with the Zip Loop, or with NEUROCLAW_COMMAND_IO=off (the same switch Kimi has). */
export const meshCodeOn = (env: NodeJS.ProcessEnv = process.env): boolean =>
  !otherWaysOpen(env) || (!zipLoopOn(env) && !/^(0|off|false|no)$/i.test((env.NEUROCLAW_COMMAND_IO ?? "").trim()));

/**
 * Text broken down into commands: one for each paragraph, in order (owner: an input becomes Bun, "then breaks it down into
 * commands ... one command at a time"). wordsOf() gives the text back. An empty line ends a paragraph; several empty lines in a row may come back as fewer.
 */
export const speakParts = (name: string, text: string): string =>
  text.split("\n\n").filter((t) => t.trim()).map((t) => speak(name, t)).join("\n") || speak(name, text);

/** What one message is for the mesh. `files` is the turn as llm.js lays it out: the prompt, and a file for each skill and dial. */
export function meshCode(files: Record<string, string>): string {
  const rules: string[] = [], heard: string[] = [];
  for (const [path, text] of Object.entries(files)) if (text.trim()) (path.startsWith(ZIP_FOLDERS.prompt) ? heard : rules).push(text);
  return [...(rules.length ? [speak("rules", rules.join("\n"))] : []), ...heard.map((t) => speakParts(HEAR, t))].join("\n");
}

/** A command that ran and what came of it, the way the mesh hears it. */
export const resultCode = (command: string, input: unknown, result: string): string =>
  `${command}(${JSON.stringify(input ?? {})})\n${speak("result", result)}`;

/** The words in command code, without the commands around them; text that is not command code is given back as it is. */
export function wordsOf(text: string): string {
  if (!/^(hear|say)\(`/.test(text)) return text;
  const p = readProgram(text);
  return p.calls.length && !p.cut ? p.text : text;
}

// ---- things that are not words: files, sound, pictures ----------------------

/** The command a file travels in, both ways. */
export const FILE = "file";
/** The folders of an archive that tell the AI how to go about a message, next to the message itself. */
const GUIDANCE = [ZIP_FOLDERS.promptingSkills, ZIP_FOLDERS.neurons, ZIP_FOLDERS.effort, ZIP_FOLDERS.questions];

/** The command of one doorway or lane: mic.hear, speaker.say. A name that starts with a digit gets a _ in front, as code needs. */
export const doorCommand = (name: string, verb: typeof HEAR | typeof SAY): string => `${/^[a-z]/i.test(name) ? "" : "_"}${name}.${verb}`;

/** Raw bytes as one command. Base64 stands for the bytes one to one: nothing cuts them into anything. */
export const bytesCode = (command: string, bytes: Uint8Array): string => `${command}({"bytes":"${Buffer.from(bytes).toString("base64")}"})`;

/** Files as command code: the prompt is what the person said, skills and dials are rules, every other file is a file(). */
export function treeCode(tree: ZipTree): string {
  const turn: Record<string, string> = {}, files: string[] = [];
  for (const [path, text] of Object.entries(tree.files).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (path.startsWith(ZIP_FOLDERS.prompt) || GUIDANCE.some((f) => path.startsWith(f))) turn[path] = text;
    else files.push(`${FILE}(${JSON.stringify({ path, text })})`);
  }
  for (const [path, bytes] of Object.entries(tree.binary ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) files.push(`${FILE}(${JSON.stringify({ path, bytes })})`);
  // The message comes last, after what it is about.
  return [...files, meshCode(turn)].filter(Boolean).join("\n");
}

/**
 * What the AI wrote as files: its file() commands, a tool's input, and what it said as output/reply.md. Null for nothing.
 * A tool's input comes only from the tool's own command, never from a file() that names the plugins folder.
 */
export function codeTree(calls: ToolCall[], said = ""): ZipTree | null {
  const files: Record<string, string> = { ...callsAsTree(calls)?.files }, binary: Record<string, string> = {};
  for (const c of calls) {
    const { path, text, bytes } = (c.arguments ?? {}) as Record<string, unknown>;
    if (c.name !== FILE || typeof path !== "string" || !path || path.startsWith(ZIP_FOLDERS.plugins)) continue;
    if (typeof text === "string") files[path] = text;
    else if (typeof bytes === "string") binary[path] = bytes;
  }
  if (said) files[`${ZIP_FOLDERS.output}reply.md`] = said;
  if (Object.keys(binary).length) return { files, binary };
  return Object.keys(files).length ? { files } : null;
}

const BODY = /^[A-Za-z0-9+/]$/;

/**
 * Reads the bytes out of name({"bytes":".."}) while they arrive, one byte of code at a time, so sound can be played before
 * the command is finished. Several such commands may follow one another. Anything else is not taken.
 */
export class BytesReader {
  private readonly open: string;
  private static readonly CLOSE = '"})';
  private part: "open" | "body" | "close" | "between" = "open";
  private at = 0;
  private four = "";
  private ready: number[] = [];

  constructor(command: string) { this.open = `${command}({"bytes":"`; }

  /** Bytes that arrived and were not taken yet. */
  get waiting(): number { return this.ready.length; }

  /** The next byte of code. False when it cannot be here; the reader then starts over. */
  push(byte: number): boolean {
    const c = String.fromCharCode(byte);
    if (this.part === "between") { this.part = "open"; this.at = 0; if (c === "\n") return true; }
    if (this.part === "open") {
      if (c !== this.open[this.at]) return this.fail();
      if (++this.at === this.open.length) { this.part = "body"; this.four = ""; }
      return true;
    }
    if (this.part === "body" && !(c === '"' && !this.four)) {
      // "=" only fills up the last four, after two or three real ones, and then the text is over.
      const fits = c === "=" ? this.four.length === 3 || this.four.length === 2 : BODY.test(c) && !this.four.includes("=");
      if (!fits) return this.fail();
      this.four += c;
      if (this.four.length === 4) {
        this.ready.push(...Buffer.from(this.four, "base64"));
        if (c === "=") { this.part = "close"; this.at = 0; }
        this.four = "";
      }
      return true;
    }
    if (this.part === "body") { this.part = "close"; this.at = 0; }
    if (c !== BytesReader.CLOSE[this.at]) return this.fail();
    if (++this.at === BytesReader.CLOSE.length) this.part = "between";
    return true;
  }

  /** Up to `count` of the bytes that arrived. */
  take(count: number): Uint8Array { return Uint8Array.from(this.ready.splice(0, count)); }

  /** The most code to read for `count` bytes, so empty commands one after another cannot go on for ever. */
  most(count: number): number { return 2 * this.open.length + 16 + 2 * count; }

  private fail(): false { this.part = "open"; this.at = 0; this.four = ""; return false; }
}

/** Command calls as the tree the tool neurons take a tool's input from (tool-neurons.ts toolCallPath). Null without any. */
export function callsAsTree(calls: ToolCall[]): ZipTree | null {
  const files: Record<string, string> = {};
  for (const c of calls) {
    const dot = c.name.indexOf(".");
    if (dot > 0) files[`${ZIP_FOLDERS.plugins}${c.name.slice(0, dot)}/${c.name.slice(dot + 1)}.json`] = JSON.stringify(c.arguments ?? {});
  }
  return Object.keys(files).length ? { files } : null;
}

export interface MeshRun {
  /** The code it wrote, up to the last byte that fitted. */
  source: string;
  /** Its whole commands. */
  calls: ToolCall[];
  /** What it says to the person; "" when it said nothing. */
  text: string;
  /** ended: it stopped by itself. not-code: a byte that is no command code. limit: too many bytes, or out of time. */
  end: "ended" | "not-code" | "limit";
}

export interface MeshRunOptions {
  /** Bytes in and out together, at most. */
  maxBytes: number;
  /** The commands it may write besides say: "plugin.tool". */
  commands?: string[];
  /** When it has to be over (ms since 1970). */
  deadline?: number;
  /** Gets the words of its say() while they come out. */
  onText?: (text: string) => void;
}

/** Bytes it may always write, however long the message was. */
const LEAST_OUT = 8;
/** Moments without a byte, after it wrote something, that count as the end on a doorway without a clock. */
const QUIET = 8;

/** Where the mesh's output is read. Null is a moment of silence. */
const nextByte = (door: Pick<BitDoorway, "nextOutputByte">): number | null => door.nextOutputByte();
const pause = () => new Promise<void>((r) => setImmediate(r));

/** Puts `code` into the mesh, a byte (or a piece) at a time, and lets it learn from the whole. Gives back how many bytes that were. */
async function hear(door: BitDoorway, code: string, late: () => boolean = () => false): Promise<number> {
  const bytes = Buffer.from(code, "utf8");
  if (door.sendCode && door.learnFromEvent) {
    // A neuron for every piece (writing-neurons.ts): one step of the mesh for each letter and each command.
    for (const pieces = door.sendCode(code); !late() && !pieces.next().done;) await pause();
    if (!late()) door.learnFromEvent();
  } else if (door.sendByte && door.learnFromEvent) {
    for (const b of bytes) { if (late()) break; door.sendByte(b); await pause(); }
    if (!late()) door.learnFromEvent();
  } else door.sendBytes(bytes);
  await pause();
  return bytes.length;
}

/**
 * What the mesh's output neurons do after hearing `code`, command or not, at most `count` bytes. Only to compare two inputs with
 * each other (prompt-memory.ts): nothing here is a reply, and nothing may show or run it.
 */
export async function reactionTo(door: BitDoorway, code: string, count: number): Promise<Uint8Array> {
  await hear(door, code);
  const out: number[] = [];
  for (let quiet = 0; out.length < count && quiet < QUIET;) {
    const b = nextByte(door);
    if (b === null) { if (door.sendClocked) break; quiet++; } else { quiet = 0; out.push(b); }
    await pause();
  }
  return Uint8Array.from(out);
}

/** Reads a doorway's say({"bytes":".."}) commands until `count` bytes came, it is silent, or it sends something else. `through` is every byte of code that came out. */
export function readBytesCode(door: Pick<BitDoorway, "nextOutputByte">, reader: BytesReader, count: number): { bytes: Uint8Array; through: Uint8Array } {
  const through: number[] = [];
  for (let left = reader.most(count); left > 0 && reader.waiting < count; left--) {
    const b = nextByte(door);
    if (b === null) break;
    through.push(b);
    if (!reader.push(b)) break;
  }
  return { bytes: reader.take(count), through: Uint8Array.from(through) };
}

/** Puts `code` into the mesh and reads the command code it answers with. Other work of the app gets a turn after every byte. */
export async function runMeshCode(door: BitDoorway, code: string, o: MeshRunOptions): Promise<MeshRun> {
  const late = () => o.deadline !== undefined && Date.now() >= o.deadline;
  const sent = await hear(door, code, late);

  const gate = new CommandGate([SAY, ...(o.commands ?? [])]), out: number[] = [];
  const live = o.onText ? sayStream(o.onText) : null, letters = new TextDecoder();
  let end: MeshRun["end"] = "limit", quiet = 0;
  for (let left = Math.max(LEAST_OUT, o.maxBytes - sent); left > 0 && !late(); left--) {
    const b = nextByte(door);
    if (b === null) {
      // Before its first byte a silent mesh has not answered yet; after it, silence is the end.
      if (out.length && (door.sendClocked || ++quiet >= QUIET)) { end = "ended"; break; }
    } else {
      quiet = 0;
      const one = Uint8Array.of(b);
      if (!gate.allows(one)) { end = gate.canEnd() ? "ended" : "not-code"; break; }
      gate.take(one);
      out.push(b);
      live?.(letters.decode(one, { stream: true }));
    }
    await pause();
  }
  const source = Buffer.from(out).toString("utf8"), p = readProgram(source);
  // A say cut off by the limit counts as far as it got (as with Kimi). One that turned into noise does not.
  const text = end === "limit" ? p.text : p.calls.filter((c) => c.name === SAY).map((c) => (c.arguments as { text: string }).text).join("\n\n");
  return { source, calls: p.calls, text: text.trim(), end };
}
