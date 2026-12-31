/**
 * Bun command code is the only way into and out of the open model
 * (owner, 2026-12-25: "bun command code is the only out or in put from ai").
 *
 * In:   every turn the model reads is written as command code.
 *         rules(`You are NeuroClaw ...`)      what the app tells it
 *         hear(`hi`)                          what the person said
 *         say(`Hello!`)                       what it said before
 *         read_file({"path":"plan.txt"})      a command it ran before
 *         result(`buy milk`)                  what came back
 * Out:  the model writes command code and cannot write anything else. While it
 *       writes, CommandGate says which pieces keep the text a valid program of
 *       the commands it was offered; the others are not picked (pickGated).
 *       Plain text is never turned into say() afterwards: say(`...`) is what
 *       the model itself wrote.
 *
 * Text is a backtick string, so it can have lines, quotes and code in it, also
 * the `word` and ``` blocks chat models write (Ticks below says which backtick
 * ends it). Where that would not be clear, a backtick of the text gets a
 * backslash. So nothing a person or a file said can pass for a command.
 *
 * The code is read by the parser below and never given to an interpreter. A
 * command other than say() runs only through the agent tool loop
 * (interface/workbench/tool-loop.ts), with its rules, approvals and hooks.
 *
 * No tokenizer (owner, the same day): with NEUROCLAW_KIMI_BYTES=on the model
 * reads and writes one byte at a time, using only the 256 rows of its word table
 * that stand for a single byte. Nothing cuts text into words or joins bytes
 * into longer pieces; only the turn markers are not bytes.
 *
 * Command code is on by default: it answered as well as plain text on the real Kimi (docs/BUN_LOOP.md). Single bytes are
 * off, because they made the answers much worse.
 * Node built-ins and this repository's own modules only.
 */
import type { ChatTurn, ToolCall } from "./chat-format.js";
import { onlyBunLoop, otherWaysOpen, zipLoopOn } from "../runtime.js";

const on = (v: string | undefined): boolean => /^(1|on|true|yes)$/i.test((v ?? "").trim());
/**
 * Command code is how the model reads and writes by default (owner, 2026-12-26: "Use bun comamds"). The ways
 * around it work only with NEUROCLAW_ONLY_BUN_LOOP=off: then NEUROCLAW_COMMAND_IO=off goes back to plain text, and someone
 * who switched on the Zip Loop or always-think gets those, unless this is set to on: they write in ways of their own.
 */
export const commandIoOn = (env: NodeJS.ProcessEnv = process.env): boolean => {
  if (!otherWaysOpen(env)) return true;
  const set = (env.NEUROCLAW_COMMAND_IO ?? "").trim();
  return set ? on(set) : !zipLoopOn(env) && !on(env.NEUROCLAW_KIMI_THINK);
};
/**
 * NEUROCLAW_KIMI_BYTES=on: the model reads and writes single bytes, no piece table; =in or =out: only what it reads, or
 * only what it writes. Part of command code, so it needs that on.
 */
export const kimiBytesOn = (side: "in" | "out", env: NodeJS.ProcessEnv = process.env): boolean =>
  commandIoOn(env) && (onlyBunLoop(env) || on(env.NEUROCLAW_KIMI_BYTES) || (env.NEUROCLAW_KIMI_BYTES ?? "").trim().toLowerCase() === side);

/** The command that speaks to the person. Its input is one text; every other command takes an object. */
export const SAY = "say";
/** The command the person's words come in as (and the one a guess at their next message is written in). */
export const HEAR = "hear";

const call = (name: string, input: unknown): string => `${name}(${JSON.stringify(input)})`;

/**
 * Which backticks belong to a text. `word` and ``` blocks are part of it. A backtick with ")" after it that would open
 * a new `word` ends the text for sure. One that closes a `word` or stands in a block, as in "(like `this`)", is text,
 * unless the whole reply stops right there: small models leave the last backtick out. One of a block's own three never does.
 */
interface Ticks {
  /** The character before was a backslash that is not itself behind one: a backtick now is only a character. */
  slash: boolean;
  /** Backticks in a row so far. */
  run: number;
  /** Inside a `word`, and inside a ``` block. */
  word: boolean;
  block: boolean;
}
const noTicks = (): Ticks => ({ slash: false, run: 0, word: false, block: false });
/** One more character of the text. True for a backtick that counts. */
function tickStep(t: Ticks, code: number): boolean {
  if (code !== TICK || t.slash) { t.slash = code === BACKSLASH && !t.slash; t.run = 0; return false; }
  t.word = !t.word;
  if (++t.run === 3) { t.run = 0; t.word = !t.word; t.block = !t.block; }
  return true;
}
const surelyEnds = (t: Ticks): boolean => t.word && !t.block;

/** Where the text of a say that starts at `from` ends (its closing backtick), or -1. */
function textEnd(code: string, from: number): number {
  const t = noTicks();
  for (let i = from; i < code.length; i++) {
    if (tickStep(t, code.charCodeAt(i)) && t.run && code[i + 1] === ")" && (surelyEnds(t) || i + 2 === code.length)) return i;
  }
  return -1;
}
const plainText = (code: string): string => code.replace(/(\\+)`/g, (_m, b: string) => `${b.slice(0, b.length >> 1)}\``);

/** A command whose input is text, as a backtick string. */
export function speak(name: string, text: string): string {
  const safe = `${text}\``.replace(/\\+`/g, (m) => m.slice(0, -1) + m).slice(0, -1);
  // The line break stands for whatever follows: the text has to end where it ends, also in the middle of a turn.
  const clear = textEnd(`${safe}\`)\n`, 0) === safe.length;
  return `${name}(\`${clear ? safe : safe.replace(/`/g, "\\`")}\`)`;
}

/** What the model is told about the code it reads and writes. The same for every message, so its state is kept. */
export const COMMAND_RULES = [
  "// hear(`...`) is what the person said, result(`...`) is what a command gave back.",
  // Both examples are needed: with one full sentence as the only one, the real Kimi got sums wrong that it does in plain text.
  "// You write only commands. say(`text`) sends your whole answer to the person, in the form they asked for.",
  "// hear(`What is 5 + 4? Reply with only the number.`) gets say(`9`). hear(`Explain tides.`) gets say(`...`) with a full explanation.",
].join("\n");

/** The conversation as command code, in the turns the model was trained on. */
export function commandTurns(turns: ChatTurn[]): ChatTurn[] {
  const out: ChatTurn[] = [];
  const all: ChatTurn[] = turns[0]?.role === "system" ? turns : [{ role: "system", content: "" }, ...turns];
  for (const t of all) {
    if (t.role === "system") {
      out.push({ role: "system", content: [t.content.trim() ? speak("rules", t.content) : "", COMMAND_RULES].filter(Boolean).join("\n") });
    } else if (t.role === "assistant") {
      const lines = [...(t.content ? [speak(SAY, t.content)] : []), ...(t.toolCalls ?? []).map((c) => call(c.name, c.arguments ?? {}))];
      out.push({ role: "assistant", content: lines.join("\n") });
    } else {
      const line = speak(t.role === "tool" ? "result" : HEAR, t.content);
      const prev = out[out.length - 1];
      // Results that follow one another are one turn, a line each.
      if (t.role === "tool" && prev?.role === "user" && prev.content.startsWith("result(")) prev.content += `\n${line}`;
      else out.push({ role: "user", content: line });
    }
  }
  return out;
}

// ---- the gate: which text is (the start of) a program ---------------------

const LBRACE = 0x7b, RBRACE = 0x7d, LBRACK = 0x5b, RBRACK = 0x5d, QUOTE = 0x22, BACKSLASH = 0x5c, COMMA = 0x2c, COLON = 0x3a, SPACE = 0x20, TICK = 0x60, NEWLINE = 0x0a, LPAREN = 0x28, RPAREN = 0x29;
const NUMBER_PREFIX = /^-?(0|[1-9]\d*)?(?:(?<=\d)\.\d*)?(?:(?<=\d)[eE][+-]?\d*)?$/;
const NUMBER_WHOLE = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;
const WORDS = ["true", "false", "null"];
const isDigit = (b: number) => b >= 0x30 && b <= 0x39;
const isHex = (b: number) => isDigit(b) || (b >= 0x41 && b <= 0x46) || (b >= 0x61 && b <= 0x66);

/**
 * start: a command's name begins. name: inside it. arg: just after the "(".
 * value / firstItem: a value (or "]"). key / firstKey: a key (or "}"). colon, after: between them.
 * text, tick: inside a say, tick right after a backtick in it. string, escape, hex: inside quotes. number, word: inside one. close: the ")" is due. end: a whole command was written.
 */
type Mode = "start" | "name" | "arg" | "value" | "firstItem" | "key" | "firstKey" | "colon" | "after" | "text" | "tick" | "string" | "escape" | "hex" | "number" | "word" | "close" | "end";

interface GateState extends Ticks {
  mode: Mode;
  /** The name, number or word being written. */
  token: string;
  /** Open brackets, "{" and "[". */
  stack: string;
  /** The string being written is an object's key. */
  isKey: boolean;
  hexLeft: number;
  /** The command being written is say (or hear): its input is one text. */
  speaks: boolean;
  /** Something other than white space has been said in it. */
  said: boolean;
  /** The last thing said is a ":", and it is the byte before this one. */
  colon: boolean;
  colonNow: boolean;
  /** The last byte was a space between two parts (only one is allowed: a small model can write spaces for ever). */
  gap: boolean;
  /** Bytes still to come of a letter that takes more than one (é, 🙂). */
  more: number;
  /** The first byte of that letter while its second is due: some seconds are not letters at all. */
  lead: number;
  /** Commands finished so far. */
  whole: number;
  /** The say that just ended may still turn out to go on ("(like `this`) and more"). */
  open: boolean;
}

const fresh = (): GateState => ({ mode: "start", token: "", stack: "", isKey: false, hexLeft: 0, ...noTicks(), open: false, speaks: false, said: false, colon: false, colonNow: false, gap: false, more: 0, lead: 0, whole: 0 });

/** Follows a reply byte by byte and knows whether it can still become a program of the offered commands. */
export class CommandGate {
  private state = fresh();
  private readonly names: string[];

  /**
   * Only say to use. "Here is the function:" promises more, and then that has to come in the same say, so it cannot end at
   * the colon (Kimi closed it there and wrote the code after it, where it is not a command).
   */
  private readonly onlySpeaks: boolean;

  /**
   * `names`: the commands that may be written. `speaking`: those whose input is one string. `most`: commands in one reply.
   * `answers`: the text is the whole answer to a person; false for a line in a document, which may well end in a colon.
   */
  constructor(names: Iterable<string> = [SAY], private readonly speaking: ReadonlySet<string> = new Set([SAY, HEAR]), private readonly most = 16, answers = true) {
    this.names = [...new Set(names)].filter((n) => /^[A-Za-z_][\w.-]*$/.test(n));
    this.onlySpeaks = answers && this.names.every((n) => speaking.has(n));
    if (!this.names.length) throw new Error("the gate needs at least one command");
  }

  /** True when the reply may stop here: at least one command, and none half written. */
  canEnd(): boolean { return this.state.whole > 0 && (this.state.mode === "end" || this.state.mode === "start"); }

  /** What is left to write to close a say that has words in it, or null anywhere else. */
  closing(): string | null {
    const { mode, said } = this.state;
    if (!said || (mode !== "text" && mode !== "tick")) return null;
    return [...(mode === "tick" ? [")"] : []), "`)"].find((rest) => this.allows(Buffer.from(rest))) ?? null;
  }

  /** "```" and now ")": the say is meant to end here, with its own backtick left out. */
  meansClose(bytes: Uint8Array): boolean { return this.state.mode === "tick" && !this.state.run && !this.state.block && bytes[0] === RPAREN; }

  /** True when `bytes` can come next. */
  allows(bytes: Uint8Array): boolean {
    if (!bytes.length) return false;
    const s = { ...this.state };
    for (const b of bytes) if (!this.step(s, b)) return false;
    return true;
  }

  /** `bytes` came next. */
  take(bytes: Uint8Array): void {
    for (const b of bytes) if (!this.step(this.state, b)) throw new Error("not command code");
  }

  /** The commands that may come now: no say right after a say (one holds it all, and Kimi said its answer again until the limit). */
  private next(s: GateState): string[] { return s.whole && s.speaks ? this.names.filter((n) => !this.speaking.has(n)) : this.names; }

  private finish(s: GateState): boolean { s.mode = "end"; s.whole++; s.open = s.speaks && !surelyEnds(s); return true; }

  private closeValue(s: GateState): void { s.mode = s.stack ? "after" : "close"; }

  private openValue(s: GateState, b: number): boolean {
    if (b === QUOTE) { s.mode = "string"; s.isKey = false; return true; }
    if (b === LBRACE) { s.stack += "{"; s.mode = "firstKey"; return true; }
    if (b === LBRACK) { s.stack += "["; s.mode = "firstItem"; return true; }
    const c = String.fromCharCode(b);
    if (c === "-" || isDigit(b)) { s.token = c; s.mode = "number"; return true; }
    if (WORDS.some((w) => w[0] === c)) { s.token = c; s.mode = "word"; return true; }
    return false;
  }

  /** One byte. Changes `s`; false when the byte cannot come here. */
  private step(s: GateState, b: number): boolean {
    if (b === SPACE && ["value", "firstItem", "key", "firstKey", "colon", "after"].includes(s.mode)) {
      if (s.gap) return false;
      s.gap = true;
      return true;
    }
    const blank = s.gap;
    s.gap = false;
    const c = String.fromCharCode(b);
    switch (s.mode) {
      case "end":
        if (s.open) { s.whole--; s.mode = "text"; tickStep(s, RPAREN); return this.step(s, b); }
        if (b !== NEWLINE || s.whole >= this.most) return false;
        s.mode = "start";
        return true;
      case "start":
      case "name": {
        // An empty line between two commands, or after the last: Kimi often closes with "`)" and two line breaks in one piece.
        if (b === NEWLINE && s.mode === "start" && s.whole && !blank) { s.gap = true; return true; }
        const names = this.next(s);
        if (b === LPAREN && s.mode === "name" && names.includes(s.token)) {
          s.speaks = this.speaking.has(s.token);
          s.said = false;
          s.colon = s.colonNow = false;
          s.mode = "arg";
          return true;
        }
        const t = (s.mode === "start" ? "" : s.token) + c;
        if (!names.some((n) => n.startsWith(t))) return false;
        s.token = t;
        s.mode = "name";
        return true;
      }
      case "arg":
        if (s.speaks) { if (b !== TICK) return false; s.mode = "text"; Object.assign(s, noTicks()); return true; }
        if (b === RPAREN) return this.finish(s);
        return b === LBRACE && this.openValue(s, b);
      case "tick":
        // "```" and ")": the text's own closing backtick is still missing.
        if (b === RPAREN && !s.run) return false;
        if (b === RPAREN && s.colon && this.onlySpeaks) return false;
        if (b === RPAREN && (s.said || surelyEnds(s))) return s.said && this.finish(s);
        // A backtick that would open a `word` has no space, line break or "）" after it: Kimi meant ")" and wrote on for ever.
        if ((b === 0xef && (!s.run || surelyEnds(s))) || ((b === SPACE || b === NEWLINE) && surelyEnds(s))) return false;
        s.mode = "text";
        return this.step(s, b);
      case "text":
      case "string":
        if (s.more) {
          const low = s.lead === 0xe0 ? 0xa0 : s.lead === 0xf0 ? 0x90 : 0x80, high = s.lead === 0xed ? 0x9f : s.lead === 0xf4 ? 0x8f : 0xbf;
          s.lead = 0;
          if (b < low || b > high) return false;
          s.more--;
          return true;
        }
        if (b >= 0x80) {
          s.more = b >= 0xc2 && b < 0xe0 ? 1 : b >= 0xe0 && b < 0xf0 ? 2 : b >= 0xf0 && b < 0xf5 ? 3 : 0;
          if (s.mode === "text") tickStep(s, b);
          s.lead = b;
          s.said = true;
          s.colon = s.colonNow = false;
          return s.more > 0;
        }
        if (s.mode === "text") {
          if (b < 0x20 && b !== NEWLINE && b !== 0x09) return false;
          const after = s.colonNow;
          s.colonNow = b === COLON;
          if (tickStep(s, b)) { s.mode = "tick"; return !(after && this.onlySpeaks); }
          if (b > SPACE && b !== BACKSLASH) { s.said = true; s.colon = b === COLON; }
          return true;
        }
        if (b === BACKSLASH) { s.mode = "escape"; return true; }
        if (b === QUOTE) {
          if (s.isKey) s.mode = "colon"; else this.closeValue(s);
          return true;
        }
        // A line break or tab may be typed as it is.
        if (b < 0x20) return !s.isKey && (b === NEWLINE || b === 0x09);
        return true;
      case "escape":
        if (c === "u") { s.mode = "hex"; s.hexLeft = 4; return true; }
        if (!"\"\\/bfnrt".includes(c)) return false;
        s.mode = "string";
        return true;
      case "hex":
        if (!isHex(b)) return false;
        if (--s.hexLeft === 0) s.mode = "string";
        return true;
      case "firstItem":
        if (b === RBRACK) { s.stack = s.stack.slice(0, -1); this.closeValue(s); return true; }
        return this.openValue(s, b);
      case "value":
        return this.openValue(s, b);
      case "firstKey":
      case "key":
        if (b === RBRACE && s.mode === "firstKey") { s.stack = s.stack.slice(0, -1); this.closeValue(s); return true; }
        if (b !== QUOTE) return false;
        s.mode = "string";
        s.isKey = true;
        return true;
      case "colon":
        if (b !== COLON) return false;
        s.mode = "value";
        return true;
      case "number":
        if (NUMBER_PREFIX.test(s.token + c)) { s.token += c; return true; }
        if (!NUMBER_WHOLE.test(s.token)) return false;
        this.closeValue(s);
        return this.step(s, b);
      case "word":
        if (WORDS.some((w) => w.startsWith(s.token + c))) { s.token += c; return true; }
        if (!WORDS.includes(s.token)) return false;
        this.closeValue(s);
        return this.step(s, b);
      case "after": {
        const inObject = s.stack.endsWith("{");
        if (b === COMMA) { s.mode = inObject ? "key" : "value"; return true; }
        if (b !== (inObject ? RBRACE : RBRACK)) return false;
        s.stack = s.stack.slice(0, -1);
        this.closeValue(s);
        return true;
      }
      case "close":
        return b === RPAREN && this.finish(s);
    }
  }
}

// ---- picking pieces through the gate --------------------------------------

/** What a generate call needs to write through a gate. */
export interface Gated {
  gate: CommandGate;
  /** The pieces that may be used at all: the 256 single bytes with NEUROCLAW_KIMI_BYTES. Missing: every piece. */
  only?: ReadonlySet<number>;
}

/** How many of the model's own picks are tried before the scores are walked from the best down. */
const TRIES = 24;

/**
 * The next piece, picked as always among the ones the gate allows. The model's own pick is asked first; one that would
 * not be command code gets the score -Infinity and it picks again. An end marker counts only where the reply may stop;
 * a model that wants to stop in the middle of its say() closes it first (else Kimi filled the rest with noise).
 */
export function pickGated<O extends { repeatPenalty?: number }>(
  g: Gated, logits: Float32Array, o: O, eos: ReadonlySet<number>,
  bytesOf: (id: number) => Uint8Array, isMarker: (id: number) => boolean, pick: (o: O) => number,
): number {
  const ok = (id: number): boolean => {
    if (eos.has(id)) return g.gate.canEnd();
    if (isMarker(id)) return false;
    return (!g.only || g.only.has(id)) && g.gate.allows(bytesOf(id));
  };
  const bestOf = (fits: (id: number) => boolean): number => {
    let best = -1;
    for (let i = 0; i < logits.length; i++) if (logits[i] > (best < 0 ? -Infinity : logits[best]) && fits(i)) best = i;
    return best;
  };
  const took = (id: number): number => { if (!eos.has(id)) g.gate.take(bytesOf(id)); return id; };
  if (g.only) {
    // Only 256 pieces and the end can be right, so the rest are out before the pick (sampling looks at the best few).
    // Repeated letters are what bytes are made of: no penalty for them.
    for (let i = 0; i < logits.length; i++) if (!g.only.has(i) && !eos.has(i)) logits[i] = -Infinity;
    o = { ...o, repeatPenalty: 1 };
  }
  for (let t = 0; t < TRIES; t++) {
    // The repeat penalty changes the scores in place, so it is applied on the first pick only.
    const id = pick(t ? { ...o, repeatPenalty: 1 } : o);
    if (logits[id] !== -Infinity && ok(id)) return took(id);
    const rest = t === 0 && (eos.has(id) || (!isMarker(id) && g.gate.meansClose(bytesOf(id)))) ? g.gate.closing() : null;
    if (rest) {
      const close = [rest, rest[0]].map((c) => bestOf((i) => !isMarker(i) && (!g.only || g.only.has(i)) && Buffer.from(bytesOf(i)).toString("latin1") === c)).find((i) => i >= 0);
      if (close !== undefined) return took(close);
    }
    logits[id] = -Infinity;
  }
  const best = bestOf(ok);
  if (best < 0) throw new Error("no piece can carry on this command");
  return took(best);
}

// ---- reading the program ---------------------------------------------------

export interface Program {
  /** Every whole command, in order. say() and hear() have { text }. */
  calls: ToolCall[];
  /** What it says to the person: every say(), a blank line between two. A say() cut off by a limit counts as far as it got. */
  text: string;
  /** The last command was not finished (a length or time limit). */
  cut: boolean;
}

/** The end of the string that starts at text[at] (its closing quote), or -1. */
function stringEnd(text: string, at: number): number {
  for (let i = at + 1; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === '"') return i;
  }
  return -1;
}

/** Line breaks and tabs typed as they are inside strings, written the way JSON has them. */
const plainBreaks = (code: string): string => code.replace(/"(?:[^"\\]|\\[^])*"/g, (s) => s.replace(/\n/g, "\\n").replace(/\t/g, "\\t"));

/** Reads a program the gate let through. Text that is not command code gives no commands and no words. `starts` gets where each command begins, `ends` where the closing backtick of each text is. */
export function readProgram(source: string, speaking: ReadonlySet<string> = new Set([SAY, HEAR]), starts: number[] = [], ends: number[] = []): Program {
  const calls: ToolCall[] = [], said: string[] = [];
  let cut = false, i = 0;
  while (i < source.length) {
    if (/\s/.test(source[i])) { i++; continue; }
    const m = /^([A-Za-z_][\w.-]*)\(/.exec(source.slice(i));
    if (!m) { cut = true; break; }
    const name = m[1], from = i + m[0].length;
    starts.push(i);
    if (speaking.has(name)) {
      if (source[from] !== "`") { cut = true; break; }
      const end = textEnd(source, from + 1);
      if (end < 0) {
        // Cut off. An odd backtick at the very end is the closing one, with its ")" missing.
        const rest = source.slice(from + 1);
        said.push(plainText(rest.endsWith("`") && rest.split("`").length % 2 === 0 ? rest.slice(0, -1) : rest));
        cut = true;
        break;
      }
      const text = plainText(source.slice(from + 1, end + 1)).slice(0, -1);
      said.push(text);
      ends.push(end);
      calls.push({ name, arguments: { text } });
      i = end + 2;
      continue;
    }
    let end = -1, p = from;
    for (; p < source.length; p++) {
      if (source[p] === '"') { p = stringEnd(source, p); if (p < 0) break; } else if (source[p] === ")") { end = p; break; }
    }
    if (end < 0) { cut = true; break; }
    const inner = source.slice(from, end).trim();
    try { calls.push({ name, arguments: inner ? JSON.parse(plainBreaks(inner)) : {} }); } catch { cut = true; break; }
    i = end + 1;
  }
  return { calls, text: said.filter((s) => s.trim()).join("\n\n"), cut };
}

/** Hands on the words inside say(`...`) as they are written: feed it the code as it comes, it gives back the new words. */
export function sayStream(onText: (text: string) => void): (code: string) => void {
  let source = "", given = "";
  return (code) => {
    source += code;
    const p = readProgram(source);
    // Backticks and a backslash at the end may turn out to be the end of the text, so they wait for what follows.
    const now = p.cut ? p.text.replace(/[\\`]+$/, "") : p.text;
    if (now.length > given.length && now.startsWith(given)) { onText(now.slice(given.length)); given = now; }
  };
}

// ---- the commands on offer -------------------------------------------------

interface SpecLike { name: string; description: string; parameters: { properties: Record<string, { type: string; description?: string; enum?: string[] }>; required?: string[] } }

/** The commands offered, a line each, written the way they are called. Much shorter than the JSON signatures. */
export function commandList(specs: SpecLike[]): string {
  if (!specs.length) return "";
  const line = (s: SpecLike): string => {
    const need = new Set(s.parameters.required ?? []);
    const args = Object.entries(s.parameters.properties).map(([k, p]) => `"${k}"${need.has(k) ? "" : "?"}: ${p.enum ? p.enum.map((e) => JSON.stringify(e)).join("|") : p.type}`);
    return `${s.name}(${args.length ? `{${args.join(", ")}}` : ""}) // ${s.description.replace(/\s+/g, " ").trim()}`;
  };
  return ["Commands you can run besides say (a ? marks what may be left out):", ...specs.map(line)].join("\n");
}

/** Command calls as the tool loop reads them (tool-protocol.ts parseToolCalls): the words, then each call but say(). */
export function forToolLoop(text: string, calls: ToolCall[] | undefined): string {
  const others = (calls ?? []).filter((c) => c.name !== SAY).map((c) => `<tool_call>\n${JSON.stringify({ name: c.name, arguments: c.arguments ?? {} })}\n</tool_call>`);
  return [text, ...others].filter(Boolean).join("\n");
}
