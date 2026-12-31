/**
 * What the person shares, as a live stream into the AI: every change on the shared screen and devices, the moment it
 * happens, in one line of events (owner, 2026-12-29: "Add live stream inputs").
 *
 * Without this the AI hears of a share only beside the next message. With "Answer by itself" switched on in the chat, the
 * page asks here after new events, and the AI may say something about them without a message.
 *
 * Off until switched on, and off again when the page is closed: on a small computer each answer costs minutes. An answer
 * is written by the open model alone. No tool, no plugin, no memory and no file is in reach of it, because the words come
 * from a screen or a room and nobody is asking for anything. At most PER_HOUR answers an hour.
 */
import { sharedLiveScreen } from "./live-screen.js";
import { sharedDevices } from "./shared-devices.js";

export interface LiveEvent { id: number; at: number; text: string }
const KEPT = 200;
/** Answers by itself in an hour, for all pages together. */
export const PER_HOUR = 30;

export class LiveStream {
  private events: LiveEvent[] = [];
  private next = 1;
  private answers: number[] = [];

  constructor(private readonly now: () => number = Date.now) {}

  push(text: string): void {
    this.events.push({ id: this.next++, at: this.now(), text: text.slice(0, 240) });
    if (this.events.length > KEPT) this.events.shift();
  }
  last(): number { return this.next - 1; }
  after(id: number): LiveEvent[] { return this.events.filter(e => e.id > id); }
  /** Nothing of a share outlives it. */
  clear(): void { this.events = []; }

  /** Counts an answer. False when this hour's are used up. */
  mayAnswer(): boolean {
    this.answers = this.answers.filter(t => this.now() - t < 3_600_000);
    if (this.answers.length >= PER_HOUR) return false;
    this.answers.push(this.now());
    return true;
  }
}

let shared: LiveStream | null = null;
export function sharedLiveStream(): LiveStream {
  if (!shared) {
    const s = shared = new LiveStream();
    const drop = () => { if (!sharedLiveScreen().sharing() && !sharedDevices().anyOn()) s.clear(); };
    sharedLiveScreen().onEvent = text => s.push(`Screen: ${text}`);
    sharedDevices().onEvent = text => s.push(text);
    sharedLiveScreen().onEnd = sharedDevices().onEnd = drop;
  }
  return shared;
}

/** How a live turn ends. The same words in the examples, so that a small model sees what is meant. */
const ask = (lines: string[]) => `This was sent by itself, I did not write it. Just now:\n${lines.map(l => `- ${l}`).join("\n")}\n\nAnything I should know? If not, answer only: OK`;
/** Told only in words, the small Kimi answered OK to a full disk and to failed tests. Shown these, it speaks up (measured 2026-12-29). */
const EXAMPLES: Array<[string, string]> = [
  ["2 s ago: Screen: opened Files: Downloads", "OK"],
  ['1 s ago: Screen: new on screen: "Battery at 5 percent"', "Your battery is at 5 percent. Plug it in soon."],
  ["3 s ago: Microphone: a sound started, loud", "OK"],
  ["2 s ago: Screen: opened Printer: 2 pages could not be printed", "Two pages did not print. Check the printer's paper and try again."],
];

/** The turns the model gets. What was seen and heard goes in as information, the way it does beside a message. */
export function liveTurns(events: LiveEvent[], shares: string, history: Array<{ role: string; content: string }>, now = Date.now()): Array<{ role: "system" | "user" | "assistant"; content: string }> {
  // As text in the last turn: as turns of their own they came between the examples and the question, and it answered OK to
  // the failed tests it had been asked to watch for.
  const chat = history.filter(h => (h.role === "user" || h.role === "assistant") && h.content.trim()).slice(-6).map(h => `${h.role === "user" ? "Me" : "You"}: ${h.content.trim().slice(0, 600)}`);
  return [
    { role: "system", content: "You are NeuroClaw, a personal AI on its owner's own computer. The owner shares their screen or devices with you live, and you may speak up by yourself: about problems, warnings, results, and what they asked you to watch for. You are helpful, direct and brief." },
    ...EXAMPLES.flatMap(([seen, said]) => [{ role: "user" as const, content: ask([seen]) }, { role: "assistant" as const, content: said }]),
    { role: "user", content: `${shares}\n\n${chat.length ? `Our chat before this:\n${chat.join("\n")}\n\n` : ""}${ask(events.slice(-12).map(e => `${Math.max(0, Math.round((now - e.at) / 1000))} s ago: ${e.text}`))}` },
  ];
}

/** The model had nothing to say. */
export const nothingToSay = (text: string): boolean => /^\W*(ok(ay)?\W*)?$/i.test(text.trim());
