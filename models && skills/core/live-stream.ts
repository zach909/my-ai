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

/** The turn the model gets. What was seen and heard goes in as information, the way it does beside a message. */
export function liveTurns(events: LiveEvent[], shares: string, history: Array<{ role: string; content: string }>, now = Date.now()): Array<{ role: "system" | "user" | "assistant"; content: string }> {
  const turns = history.filter(h => (h.role === "user" || h.role === "assistant") && h.content.trim()).slice(-12).map(h => ({ role: h.role as "user" | "assistant", content: h.content.slice(0, 4000) }));
  while (turns.length && turns[0].role === "assistant") turns.shift();
  return [
    { role: "system", content: "You are NeuroClaw, a personal AI on its owner's own computer. The owner shares their screen or devices with you live, and you may speak up by yourself. You are helpful, direct and brief." },
    ...turns,
    { role: "user", content: `${shares}\n\nJust now:\n${events.slice(-12).map(e => `- ${Math.max(0, Math.round((now - e.at) / 1000))} s ago: ${e.text}`).join("\n")}\n\nI did not write this message: it was sent because something I share changed. If there is something useful to tell me about it, say it in one or two sentences. If not, answer only: OK` },
  ];
}

/** The model had nothing to say. */
export const nothingToSay = (text: string): boolean => /^\W*(ok(ay)?\W*)?$/i.test(text.trim());
