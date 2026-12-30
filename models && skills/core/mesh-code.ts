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
 *   Out   say(`Hello!`)                 what it tells the person
 *         terminal.run({"command":..})  a tool's input, for a tool neuron that said yes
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
import { CommandGate, HEAR, SAY, readProgram, speak } from "./open-model/command-io.js";
import type { ToolCall } from "./open-model/chat-format.js";
import { onlyBunLoop, zipLoopOn } from "./runtime.js";

/** The mesh talks in command code. Off with the Zip Loop, or with NEUROCLAW_COMMAND_IO=off (the same switch Kimi has). */
export const meshCodeOn = (env: NodeJS.ProcessEnv = process.env): boolean =>
  onlyBunLoop(env) || (!zipLoopOn(env) && !/^(0|off|false|no)$/i.test((env.NEUROCLAW_COMMAND_IO ?? "").trim()));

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
}

/** Bytes it may always write, however long the message was. */
const LEAST_OUT = 8;
/** Moments without a byte, after it wrote something, that count as the end on a doorway without a clock. */
const QUIET = 8;

/** Puts `code` into the mesh and reads the command code it answers with. Other work of the app gets a turn after every byte. */
export async function runMeshCode(door: BitDoorway, code: string, o: MeshRunOptions): Promise<MeshRun> {
  const pause = () => new Promise<void>((r) => setImmediate(r));
  const late = () => o.deadline !== undefined && Date.now() >= o.deadline;
  const bytes = Buffer.from(code, "utf8");
  if (door.sendByte && door.learnFromEvent) {
    for (const b of bytes) { if (late()) break; door.sendByte(b); await pause(); }
    if (!late()) door.learnFromEvent();
  } else door.sendBytes(bytes);
  await pause();

  const gate = new CommandGate([SAY, ...(o.commands ?? [])]), out: number[] = [];
  let end: MeshRun["end"] = "limit", quiet = 0;
  for (let left = Math.max(LEAST_OUT, o.maxBytes - bytes.length); left > 0 && !late(); left--) {
    const b = door.nextOutputByte();
    if (b === null) {
      // Before its first byte a silent mesh has not answered yet; after it, silence is the end.
      if (out.length && (door.sendClocked || ++quiet >= QUIET)) { end = "ended"; break; }
    } else {
      quiet = 0;
      const one = Uint8Array.of(b);
      if (!gate.allows(one)) { end = gate.canEnd() ? "ended" : "not-code"; break; }
      gate.take(one);
      out.push(b);
    }
    await pause();
  }
  const source = Buffer.from(out).toString("utf8"), p = readProgram(source);
  // A say cut off by the limit counts as far as it got (as with Kimi). One that turned into noise does not.
  const text = end === "limit" ? p.text : p.calls.filter((c) => c.name === SAY).map((c) => (c.arguments as { text: string }).text).join("\n\n");
  return { source, calls: p.calls, text: text.trim(), end };
}
