/**
 * The thinking skill: Kimi thinks before it answers (Zach, Dec 13: "it needs a
 * thinking net skill").
 *
 * Kimi already writes a whole reply, not one word: every word it picks is fed
 * back in and it picks the next, until it writes its end-of-turn marker
 * (kimi-model.ts generate). What it does not do is think first. With this
 * skill on, a reply takes two passes through the same Kimi:
 *   1. a hidden pass: Kimi writes its thinking about the conversation (at
 *      most NEUROCLAW_KIMI_THINK_BYTES, default 1200 bytes);
 *   2. the answer: Kimi sees its own thinking as a note it wrote, then
 *      answers. Only the answer is streamed to the person.
 * The thoughts are returned with the reply, so they can be read.
 *
 * Off unless NEUROCLAW_KIMI_THINK=on, because a reply takes several times as
 * long. On 48 questions with checkable answers the real Moonlight got 46 right
 * with it and 36 without (docs/NET_SKILL_PARTS.md).
 */

export function thinkingOn(): boolean { return /^(1|on|true|yes)$/i.test(process.env.NEUROCLAW_KIMI_THINK ?? ""); }

export const THINK_START = "Let me think this through step by step before I answer.\n";

/** Anything that answers a Kimi chat prompt (bytes in, bytes out): MemoryZipKimi.reply. */
type Loop = (h: Float32Array, pieces: number) => "go" | "stop";
export type Replier = (prompt: Uint8Array, o: { maxBytes?: number; onBytes?: (b: Uint8Array) => void; shouldStop?: () => boolean; temperature?: number; loop?: Loop }) => Uint8Array;

const ASSISTANT = "<|im_assistant|>assistant<|im_middle|>";

/**
 * `chat` is a whole chat prompt ending where Kimi's turn starts (chatBytes).
 * Returns the answer and the thinking behind it.
 */
export function thinkThenReply(reply: Replier, chat: Uint8Array, o: { maxBytes?: number; thinkBytes?: number; onBytes?: (b: Uint8Array) => void; shouldStop?: () => boolean; temperature?: number; loop?: Loop } = {}): { answer: Uint8Array; thoughts: string } {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const text = dec.decode(chat);
  if (!text.endsWith(ASSISTANT)) throw new Error("the chat prompt must end where Kimi's turn starts");
  const before = text.slice(0, -ASSISTANT.length);
  const thinkBytes = o.thinkBytes ?? (Number(process.env.NEUROCLAW_KIMI_THINK_BYTES) || 1200);
  // 1. the hidden pass: Kimi's turn starts with the thinking opener, so it carries on thinking
  const raw = dec.decode(reply(enc.encode(text + THINK_START), { maxBytes: thinkBytes, temperature: o.temperature, shouldStop: o.shouldStop, loop: o.loop }));
  const thoughts = raw.replace(/<\|im_end\|>[\s\S]*$/, "").trim();
  if (o.shouldStop?.()) return { answer: new Uint8Array(0), thoughts };
  // 2. the answer, with the thinking as Kimi's own note just before its turn
  const withThoughts = `${before}<|im_system|>my thinking<|im_middle|>${thoughts || "(nothing to add)"}\nNow I write the answer for the person, without repeating the thinking.<|im_end|>${ASSISTANT}`;
  const answer = reply(enc.encode(withThoughts), { maxBytes: o.maxBytes, temperature: o.temperature, onBytes: o.onBytes, shouldStop: o.shouldStop, loop: o.loop });
  return { answer, thoughts };
}
