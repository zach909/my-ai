/**
 * Texting like a person, and Ideas: the chat-only tools of the agent tool harness.
 *
 *   react            put an emoji reaction on a message (the one it is answering, or an earlier one)
 *   reply_to         make the answer a quoted reply to a message, the way a person swipes to reply
 *   send_message     send a separate message before the answer (several bubbles instead of one block)
 *   suggest_replies  offer the person a few things they might say next (Ideas), shown as chips they can tap
 *
 * Nothing here acts on the computer. Each tool only records what the page should show (ChatActions), the page draws it
 * with the chat kit's own reactions, quotes and bubbles, and the person can still undo or ignore all of it.
 *
 * Messages are named by how far back they are, counted on the page the person sees: 0 is the message being answered,
 * 1 the one before it, and so on. The model sees the conversation in that order, so "1" is simply "your last reply".
 *
 * Ideas on request (POST /api/chat/ideas, the Ideas button) come from `ideasFor`: one short extra turn of the same
 * model asked for three next messages. It costs one model call, so it runs only when the person asks for it or turns
 * on "Ideas after every reply" on the page.
 */
import type { ChatTurn } from '../../models && skills/core/open-model/chat-format.js';
import type { AgentTool, ToolContext } from './agent-tools.js';
import { looseJson } from './tool-protocol.js';

export interface ChatActions {
  reactions: Array<{ back: number; emoji: string }>;
  /** The answer quotes this message (how far back). */
  replyTo: number | null;
  /** Extra messages sent before the answer, in order. */
  messages: string[];
  /** Ideas: what the person might say next. */
  ideas: string[];
}

export const newChatActions = (): ChatActions => ({ reactions: [], replyTo: null, messages: [], ideas: [] });
export const hasChatActions = (c: ChatActions | undefined | null): boolean => !!c && (c.reactions.length > 0 || c.replyTo !== null || c.messages.length > 0 || c.ideas.length > 0);

export const MAX_BACK = 50;
export const MAX_EXTRA_MESSAGES = 5;
export const MAX_IDEAS = 4;
export const IDEA_CHARS = 120;

/** One emoji (with its joiners and variation marks), nothing else. */
export function oneEmoji(s: unknown): string | null {
  const t = typeof s === 'string' ? s.trim() : '';
  if (!t || t.length > 16) return null;
  return /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:[\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}\u{20E3}]|\p{Extended_Pictographic}|\p{Regional_Indicator})*$/u.test(t) ? t : null;
}

const back = (v: unknown, d = 0): number | null => {
  const n = typeof v === 'number' ? v : v === undefined ? d : Number(v);
  return Number.isInteger(n) && n >= 0 && n <= MAX_BACK ? n : null;
};

/** An idea made safe to show as a chip: one line, short, no control characters. */
export function cleanIdea(s: unknown): string {
  return String(s ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[-*\d.)\s"]+|"$/g, '').slice(0, IDEA_CHARS).trim();
}

function chat(ctx: ToolContext): ChatActions | null { return ctx.chat ?? null; }

export const REACT: AgentTool = {
  name: 'react', permission: 'chat',
  description: 'React to a message with one emoji, like a person would. message: how far back (0 = the message you are answering).',
  parameters: { type: 'object', properties: { emoji: { type: 'string', description: 'One emoji, like 👍 or 😂' }, message: { type: 'integer', description: 'How far back, 0 = the one you are answering' } }, required: ['emoji'] },
  async run(a, ctx) {
    const c = chat(ctx);
    if (!c) return '[not done] Reactions only work in chat.';
    const emoji = oneEmoji(a.emoji), b = back(a.message);
    if (!emoji) return '[not done] emoji must be one emoji.';
    if (b === null) return `[not done] message must be a whole number from 0 to ${MAX_BACK}.`;
    if (!c.reactions.some(r => r.back === b && r.emoji === emoji) && c.reactions.length < 6) c.reactions.push({ back: b, emoji });
    return `Reacted ${emoji}.`;
  },
};

export const REPLY_TO: AgentTool = {
  name: 'reply_to', permission: 'chat',
  description: 'Make your answer a quoted reply to an earlier message. message: how far back (1 = your previous message, 2 = the person\'s message before that ...).',
  parameters: { type: 'object', properties: { message: { type: 'integer', description: 'How far back' } }, required: ['message'] },
  async run(a, ctx) {
    const c = chat(ctx);
    if (!c) return '[not done] Replies only work in chat.';
    const b = back(a.message);
    if (b === null) return `[not done] message must be a whole number from 0 to ${MAX_BACK}.`;
    c.replyTo = b;
    return 'Your answer will quote that message.';
  },
};

export const SEND_MESSAGE: AgentTool = {
  name: 'send_message', permission: 'chat',
  description: 'Send a separate short message now, before your answer (like texting in several bubbles).',
  parameters: { type: 'object', properties: { text: { type: 'string', description: 'The message' } }, required: ['text'] },
  async run(a, ctx) {
    const c = chat(ctx);
    if (!c) return '[not done] Messages only work in chat.';
    const text = String(a.text ?? '').trim().slice(0, 4000);
    if (!text) return '[not done] The message is empty.';
    if (c.messages.length >= MAX_EXTRA_MESSAGES) return `[not done] At most ${MAX_EXTRA_MESSAGES} extra messages a turn.`;
    c.messages.push(text);
    return 'Sent.';
  },
};

export const SUGGEST_REPLIES: AgentTool = {
  name: 'suggest_replies', permission: 'chat',
  description: `Offer the person up to ${MAX_IDEAS} short things they might want to say next; they can tap one to use it.`,
  parameters: { type: 'object', properties: { ideas: { type: 'array', description: 'Short messages written as the person would say them', items: { type: 'string' } } }, required: ['ideas'] },
  async run(a, ctx) {
    const c = chat(ctx);
    if (!c) return '[not done] Ideas only work in chat.';
    const list = (Array.isArray(a.ideas) ? a.ideas : []).map(cleanIdea).filter(Boolean);
    c.ideas = [...new Set(list)].slice(0, MAX_IDEAS);
    return c.ideas.length ? 'The person will see these ideas.' : '[not done] No usable ideas.';
  },
};

export const CHAT_TOOLS: AgentTool[] = [REACT, REPLY_TO, SEND_MESSAGE, SUGGEST_REPLIES];

export const TEXTING_GUIDE = 'You are texting with the person. You can react to a message with an emoji, reply to a specific message, send a short message before your answer, and suggest replies they might send next. Use these the way a friend texting would: sparingly, when they add something.';

/** Ideas from a model reply: a JSON list, or one idea a line. */
export function parseIdeas(reply: string): string[] {
  const v = looseJson(reply.replace(/^[^[{]*/, ''));
  const raw = Array.isArray(v) ? v : v && typeof v === 'object' && Array.isArray((v as { ideas?: unknown }).ideas) ? (v as { ideas: unknown[] }).ideas : reply.split('\n');
  return [...new Set(raw.map(cleanIdea).filter(x => x.length >= 2))].slice(0, MAX_IDEAS);
}

/** Three things the person might say next, from one short turn of the model. */
export async function ideasFor(model: (turns: ChatTurn[], o: { maxTokens: number }) => Promise<string>, history: ChatTurn[]): Promise<string[]> {
  const convo = history.slice(-8).map(t => `${t.role === 'user' ? 'Person' : 'AI'}: ${t.content.replace(/\s+/g, ' ').slice(0, 400)}`).join('\n');
  const reply = await model([
    { role: 'system', content: 'You suggest what a person might want to say next in their chat with their AI. Write exactly 3 short messages in the person\'s own voice (under 12 words each): a follow-up question, a next step, and something new they might want. Answer with a JSON list of 3 strings and nothing else.' },
    { role: 'user', content: `The chat so far:\n${convo || '(nothing yet)'}\n\nThree next messages, as a JSON list:` },
  ], { maxTokens: 160 });
  return parseIdeas(reply);
}
