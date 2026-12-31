/**
 * Drawing the conversation back out of the network, instead of compacting it.
 *
 * Owner, 2026-12-22: "run the prompt into the model and reverse it so it comes back out", what comes out replaces the
 * context. 2026-12-27: "when inputs go to the network, I want them to be drawn back out when it's more efficient to do
 * that, and then send that what comes out into the network again later instead of doing that as a compaction."
 *
 *   1. The conversation goes into Kimi as always, and right after a reply Kimi still holds all of it.
 *   2. When that is cheaper than keeping the long version (`worthDrawing`), Kimi writes out what it holds, reading on
 *      from there: nothing is read again (KimiLinearModel.readOn). It happens in the background, stops the moment a
 *      person writes, and leaves the conversation held exactly as it was.
 *   3. From the next message on, what came out goes in where the old turns were. The newest turns stay word for word.
 *
 * The compaction it stands in for (interface/workbench/compaction.ts) never asks the network: it counts words and
 * keeps the lines that score best. The plain chat does not even do that: it forgets everything past 12 turns.
 *
 * Nothing is lost for good: the chat itself still has every word, and a new drawing covers the old turns again. What
 * was drawn out is kept in memory only (never on disk, never for an incognito chat), so a deleted chat leaves nothing
 * behind here. After a restart it is drawn again.
 *
 * Off unless NEUROCLAW_DRAW_OUT=on: it changes what Kimi is told about the older part of a chat. Measured on the real
 * Kimi in docs/DRAW_OUT.md. Node built-ins and this repository's own modules only.
 */
import { createHash } from "node:crypto";
import type { ChatTurn } from "./chat-format.js";

export const drawOutOn = (env: NodeJS.ProcessEnv = process.env): boolean => /^(1|on|true|yes)$/i.test((env.NEUROCLAW_DRAW_OUT ?? "").trim());

/** The newest turns that always go in word for word (two messages and their replies). */
export const KEEP_TURNS = 4;
/** Longest thing drawn out, in pieces. One that does not end by itself within this is thrown away: its end is missing. */
export const DRAWN_PIECES = 400;
/** How many messages ahead the sum in `worthDrawing` looks. */
export const HORIZON = 8;
/** Drawings kept, over all chats. The oldest go first. */
const MOST_DRAWINGS = 64;

/**
 * What Kimi is asked while it holds the conversation. The wording decides what comes out (docs/DRAW_OUT.md): asked for
 * notes it wrote 55 pieces and left out half of what it was told, asked for a list it said the chat again word for word.
 */
export const DRAW_ASK = [
  "Before we go on, tell me back everything you know from this conversation: who and what is involved, every number, date, name and place I gave, what I want and do not want and why, and what we decided.",
  "Use full sentences. Where something changed, tell only how it is now.",
].join(" ");
/** What stands in front of what came out when it goes back in. Shorter than the question that made it. */
export const DRAWN_ASK = "What do you know from our conversation so far?";

/** Words that say nothing about whether a message was understood. */
const SMALL = new Set("about actually again also because been being between cannot could does doing done down each fine from give good great have here into just like make many more most much need okay only other over please really should some sounds still such sure tell than thank thanks that their them then there these they thing things think this those through very want well were what when where which while will with would write yes your".split(" "));
const COUNT = "zero one two three four five six seven eight nine ten eleven twelve".split(" ");
/** The numbers in a text, "nine" as 9. */
const numbersIn = (t: string): string[] => [...(t.match(/\d+/g) ?? []), ...(t.toLowerCase().match(/[a-z]+/g) ?? []).map((w) => COUNT.indexOf(w)).filter((i) => i > 1).map(String)];
const stem = (w: string): string => w.toLowerCase().slice(0, 5);

/**
 * The messages of the person that did not come out: a number or a name of theirs is missing in `text`, or most of what
 * they said is. They go back in word for word beside it. A small model leaves things out of whatever it writes (on the
 * real Kimi: an allergy, a bad knee), and a missing fact is worse than a few pieces more. Checked against the chat
 * itself every time, so drawing out a second time does not lose what the first one kept.
 */
export function leftOut(turns: ChatTurn[], text: string): string[] {
  const all = text.match(/[\p{L}\p{N}_]+/gu) ?? [], has = new Set(all.map(stem)), whole = new Set(all.map((w) => w.toLowerCase())), numbers = new Set(numbersIn(text));
  return turns.filter((t) => t.role === "user" && t.content.trim() && t.content.length <= 400).filter((t) => {
    const said = t.content;
    if (numbersIn(said).some((n) => !numbers.has(n))) return true;
    // A name: a capital letter that does not begin a sentence.
    const names = [...said.matchAll(/(?<=[\p{Ll}\p{N},;:"'()] ?["'(]?)\b\p{Lu}[\p{L}]{2,}|\b\w+_\w+\b/gu)].map((m) => m[0]);
    if (names.some((n) => !whole.has(n.toLowerCase()))) return true;
    if (said.trim().endsWith("?")) return false;
    const long: string[] = said.match(/\p{L}{4,}/gu) ?? [];
    const words = [...new Set(long.filter((w) => !SMALL.has(w.toLowerCase())).map(stem))];
    // One word is enough where they say what they do not want or cannot have.
    const least = /\b(no|not|never|cannot|without|hate|hates)\b|n't\b/i.test(said) ? 1 : 2;
    return words.length >= least && words.filter((w) => has.has(w)).length < words.length / 2;
  }).map((t) => t.content.trim());
}
/** What goes in instead of the old turns: what came out, and what the person said that did not. */
export function wholeDrawing(turns: ChatTurn[], text: string): string {
  const missing = leftOut(turns, text);
  return missing.length ? `${text}\n\nYou also said, in this order:\n${missing.map((m) => `- ${m}`).join("\n")}` : text;
}

export interface Speeds {
  /** Milliseconds to read one piece, and to write one. */
  readMs: number;
  writeMs: number;
}
export interface Weigh extends Speeds {
  /** Pieces of the old turns as they go in now, and of everything else that goes in (instructions, newest turns). */
  old: number;
  rest: number;
  /** Pieces the conversation grows by with each message and its reply. */
  growth: number;
  /** Pieces that fit. */
  room: number;
  /** The share of this chat's messages, 0 to 1, that had to read the old turns again (another chat came in between, ...). */
  rereads: number;
  /** Pieces what comes out will be, about. */
  drawn: number;
}

/**
 * Is it cheaper to draw the old turns out than to keep them? Both sides are milliseconds of work over the next HORIZON
 * messages.
 *   Keeping: the old turns are read again whenever the conversation is not held any more. Once it stops fitting, its
 *            front is cut off at every message, so every message reads all that is left again.
 *   Drawing: what comes out is written once, and read once with the newest turns after it. Later rereads are of the
 *            short version.
 */
export function worthDrawing(w: Weigh): { worth: boolean; keepMs: number; drawMs: number } {
  let kept = 0, short = w.drawn * w.writeMs + (w.drawn + w.rest) * w.readMs;
  for (let i = 1; i <= HORIZON; i++) {
    const all = w.old + w.rest + i * w.growth;
    kept += (all > w.room ? 1 : w.rereads) * Math.min(w.old, w.room) * w.readMs;
    short += w.rereads * w.drawn * w.readMs;
  }
  return { worth: w.old > w.drawn && short < kept, keepMs: Math.round(kept), drawMs: Math.round(short) };
}

interface Drawing { covers: number; text: string }

const add = (key: string, t: ChatTurn): string => createHash("sha256").update(JSON.stringify([key, t.role, t.content.trim(), t.toolCalls ?? []])).digest("base64");
const split = (turns: ChatTurn[]): { head: ChatTurn[]; rest: ChatTurn[] } => {
  const n = turns[0]?.role === "system" ? 1 : 0;
  return { head: turns.slice(0, n), rest: turns.slice(n) };
};
const asTurns = (text: string): ChatTurn[] => [{ role: "user", content: DRAWN_ASK }, { role: "assistant", content: text }];

/**
 * How many of a chat's turns (without the instructions) are old enough to be drawn out: all but the newest KEEP_TURNS,
 * ending after a reply so that what is left starts with the person. 0 when there are none.
 */
export function oldTurns(rest: ChatTurn[]): number {
  let n = rest.length - KEEP_TURNS;
  while (n > 0 && !(rest[n - 1].role === "assistant" && !rest[n - 1].toolCalls?.length && rest[n]?.role === "user")) n--;
  return Math.max(0, n);
}

/** What was drawn out, by the exact turns it stands for: another chat, or an edited message, does not find it. */
export class DrawnOut {
  private readonly kept = new Map<string, Drawing>();

  /** `turns` with their oldest part replaced by what was drawn out of it, when there is such a drawing. */
  apply(turns: ChatTurn[]): { turns: ChatTurn[]; covers: number; text: string } {
    const { head, rest } = split(turns);
    let key = "", at = "", best: Drawing | null = null;
    for (let i = 0; i < rest.length - 1; i++) {
      key = add(key, rest[i]);
      const d = this.kept.get(key);
      if (d && d.covers === i + 1) { best = d; at = key; }
    }
    if (!best) return { turns, covers: 0, text: "" };
    this.kept.delete(at); // used just now: the last to be thrown away
    this.kept.set(at, best);
    return { turns: [...head, ...asTurns(best.text), ...rest.slice(best.covers)], covers: best.covers, text: best.text };
  }

  /** Keeps `text` as what came out of the first `covers` turns (without the instructions). */
  keep(turns: ChatTurn[], covers: number, text: string): void {
    const { rest } = split(turns);
    let key = "";
    for (let i = 0; i < covers; i++) key = add(key, rest[i]);
    this.kept.delete(key);
    this.kept.set(key, { covers, text });
    while (this.kept.size > MOST_DRAWINGS) this.kept.delete(this.kept.keys().next().value!);
  }

  get size(): number { return this.kept.size; }
}

/**
 * The turns with the oldest ones left out until they fit in `room` pieces: what happens when nothing could be drawn out
 * in time. Whole exchanges go, never the instructions, what was drawn out (`drawn`), or the newest message.
 */
export function fitTurns(turns: ChatTurn[], room: number, pieces: (t: ChatTurn[]) => number, drawn = false): ChatTurn[] {
  const { head, rest } = split(turns);
  const first = drawn ? [...head, ...rest.slice(0, 2)] : head;
  let left = drawn ? rest.slice(2) : rest;
  while (left.length > 1 && pieces([...first, ...left]) > room) {
    const next = left.findIndex((t, i) => i > 0 && t.role === "user");
    left = next > 0 ? left.slice(next) : left.slice(-1);
  }
  return [...first, ...left];
}
