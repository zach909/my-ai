/**
 * The terminal chat: the app's chat, in a terminal. `node --run chat`, `node dist/interface/main.js chat`, and what
 * `node --run app` opens when no window can (no display, no WebKitGTK, over SSH). No browser, no port, no window.
 *
 * It talks to the same AI as the window's chat, the same way (interface/main.ts `startChat` builds the same core and
 * calls the same runner as POST /api/chat): the open model writes the reply when it is loaded, on Bun commands (the
 * default runtime; the Zip Loop with NEUROCLAW_ZIP_LOOP=on, core/runtime.ts), the mesh when it is not, and every
 * message still goes through the mesh. Chats are saved in the same Chat History as the window, so a
 * chat started here shows up there and the other way round (/chats, /open).
 *
 * It writes to the terminal's normal scrollback, not a full-screen view: scrolling, selecting and copying are the
 * terminal's own, it works over SSH and in any terminal, and what was said stays on screen after /quit.
 *
 *   Enter sends · `\` at the end of a line, then Enter, starts a new line · ↑/↓ earlier messages · Tab completes a
 *   /command, or with an empty line puts the next idea in · Ctrl+C stops a reply (twice on an empty line quits) ·
 *   Ctrl+D on an empty line quits · Ctrl+L clears the screen · Ctrl+A/E start/end · Ctrl+U/K cut before/after ·
 *   Ctrl+W cut a word. Commands: see SLASH below or /help.
 *
 * Piped input (`echo hi | node --run chat`) gets plain replies, one per line read, with no colour and no prompt.
 *
 * Colours are the project's palette (silver on dark, green and pink; no blue, no orange); NO_COLOR turns them off.
 * Everything but the loop at the bottom (formatting, the line editor, wrapping, command parsing) is a pure function, so
 * test/platform/chat-terminal.test.mjs tests it without a terminal.
 */
import { keepTyped } from './workbench/passwords.js';
import { hideTyped } from '../models && skills/core/password-detector.js';
import { createInterface } from 'node:readline';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { highlight, parseKeys, stripAnsi, type Key } from './workbench/tui.js';
import { TEAM_MODES, askedForMode, isTeamMode } from '../models && skills/core/team-modes.js';
import { formatSpan, sharedRunClock } from '../models && skills/core/run-clock.js';
import { sharedThinking, thinkingLine } from '../models && skills/core/thinking-stream.js';

// ── Types ──
export interface ChatLine { role: 'user' | 'assistant'; content: string; timestamp: number }
export interface Texting { reactions: Array<{ back: number; emoji: string }>; replyTo: number | null; messages: string[]; ideas: string[] }
export interface ChatThreadLike { id: string; title: string; messages: ChatLine[]; updatedAt: number; source?: string }
/** What the chat needs from Chat History (models && skills/core/chat-history-store.ts has exactly these). */
export interface ChatStoreLike {
  appendMessage(m: ChatLine, source: 'chat', threadId?: string): ChatThreadLike;
  loadThread(id: string): ChatThreadLike | null;
  listThreads(): ChatThreadLike[];
  search(q: string, o?: { limit?: number; source?: 'chat' }): Array<{ thread: ChatThreadLike; snippet: string }>;
}
export interface ChatDeps {
  /** One turn: the message and the chat before it. `onText` gets each piece of the reply while it is written. */
  send(message: string, history: ChatLine[], onText: (t: string) => void): Promise<{ text: string; texting?: Texting | null }>;
  /** Three things the person might say next, or [] (needs the open model). */
  ideas?(history: ChatLine[]): Promise<string[]>;
  /** Teach a better answer for the last reply (POST /api/chat/correct does the same). Returns what happened, in words. */
  correct?(original: string, corrected: string, prompt: string): Promise<string>;
  /** One line: what writes the replies right now. */
  status(): string;
  /** Called once with a function that prints a notice (the open model finished loading, say). */
  watch?(notify: (text: string) => void): void;
  store?: ChatStoreLike | null;
  /** Where console output from the engine goes while the chat owns the terminal. */
  logFile?: string;
}

// ── Colours ──
const RESET = '\x1b[0m', BOLD = '\x1b[1m', DIM = '\x1b[2m', ITALIC = '\x1b[3m';
const fg = (r: number, g: number, b: number) => `\x1b[38;2;${r};${g};${b}m`;
const PAL = { silver: fg(214, 214, 214), bright: fg(240, 240, 240), deep: fg(160, 160, 160), green: fg(143, 227, 168), pink: fg(255, 154, 168) };
export interface Paint { on: boolean }
const paint = (p: Paint, codes: string, s: string) => (p.on ? `${codes}${s}${RESET}` : s);

// ── Widths ──
/** Terminal cells one code point takes: 0 for joiners and marks, 2 for wide (CJK, most emoji), else 1. */
export function cellsOf(cp: number): number {
  if (cp === 0x200d || (cp >= 0x300 && cp <= 0x36f) || (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0x1f3fb && cp <= 0x1f3ff)) return 0;
  if ((cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff)
    || (cp >= 0xfe30 && cp <= 0xfe4f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x1f300 && cp <= 0x1faff)
    || (cp >= 0x20000 && cp <= 0x3fffd)) return 2;
  return 1;
}
export function widthOf(s: string): number {
  let w = 0;
  for (const ch of stripAnsi(s)) w += cellsOf(ch.codePointAt(0)!);
  return w;
}

/** Break one line of plain text into pieces of at most `width` cells, at spaces when it can. */
export function wrap(text: string, width: number): string[] {
  const w = Math.max(10, Math.floor(width) || 80);
  if (widthOf(text) <= w) return [text];
  const out: string[] = [];
  let line = '', lineW = 0, lastSpace = -1;
  for (const ch of text) {
    const c = cellsOf(ch.codePointAt(0)!);
    if (lineW + c > w) {
      if (lastSpace > 0 && lastSpace > line.length / 3) {
        out.push(line.slice(0, lastSpace));
        line = line.slice(lastSpace + 1);
      } else { out.push(line); line = ''; }
      lineW = widthOf(line); lastSpace = line.lastIndexOf(' ');
    }
    if (ch === ' ') lastSpace = line.length;
    line += ch; lineW += c;
  }
  out.push(line);
  return out;
}

/** How many terminal rows `text` takes when written from column 0 of a terminal `width` cells wide (it wraps itself). */
export function rowsOf(text: string, width: number): number {
  const w = Math.max(1, width);
  return text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(widthOf(l) / w)), 0);
}

// ── Formatting a message ──
const INDENT = '  ';
/** Inline marks: **bold**, `code`, *italic*. Left as they are with colour off, except the markers of bold. */
function inline(s: string, p: Paint): string {
  if (!p.on) return s.replace(/\*\*([^*]+)\*\*/g, '$1');
  return s
    .replace(/`([^`]+)`/g, (_m, c) => `${PAL.bright}${c}${RESET}`)
    .replace(/\*\*([^*]+)\*\*/g, (_m, c) => `${BOLD}${c}${RESET}`)
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=$|[\s).,!?:;])/g, (_m, a, c) => `${a}${ITALIC}${c}${RESET}`);
}

/**
 * A message's text as terminal lines, indented under its name: paragraphs wrapped at spaces, `# headings` bold,
 * `- bullets` as •, numbered lists kept, ``` code fences ``` highlighted and never wrapped (cut at the edge), and
 * `diff` fences with + green and - pink.
 */
export function formatBody(text: string, width: number, p: Paint): string[] {
  const w = Math.max(20, width) - INDENT.length;
  const out: string[] = [];
  let fence: string | null = null;
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const raw = fence === null ? line.replace(/\s+$/, '') : line;
    const f = /^\s*```\s*([\w+-]*)/.exec(raw);
    if (f) {
      fence = fence === null ? (f[1] || 'text') : null;
      out.push(INDENT + paint(p, DIM, fence !== null ? `── ${f[1] || 'code'} ${'─'.repeat(Math.max(0, Math.min(w, 40) - 4 - (f[1] || 'code').length))}` : '─'.repeat(Math.min(w, 40))));
      continue;
    }
    if (fence !== null) {
      const shown = cutTo(raw.replace(/\t/g, '  '), w);
      out.push(INDENT + (fence === 'diff'
        ? (shown.startsWith('+') ? paint(p, PAL.green, shown) : shown.startsWith('-') ? paint(p, PAL.pink, shown) : paint(p, DIM, shown))
        : p.on ? highlight(shown, fence) : shown));
      continue;
    }
    if (!raw.trim()) { out.push(''); continue; }
    const h = /^(#{1,6})\s+(.*)$/.exec(raw);
    if (h) { for (const piece of wrap(h[2], w)) out.push(INDENT + paint(p, BOLD, piece)); continue; }
    const b = /^(\s*)[-*+]\s+(.*)$/.exec(raw);
    if (b) {
      const pad = ' '.repeat(Math.min(8, b[1].length));
      wrap(b[2], w - pad.length - 2).forEach((piece, i) => out.push(INDENT + pad + (i === 0 ? '• ' : '  ') + inline(piece, p)));
      continue;
    }
    const n = /^(\s*)(\d+[.)])\s+(.*)$/.exec(raw);
    if (n) {
      const lead = ' '.repeat(Math.min(8, n[1].length)) + n[2] + ' ';
      wrap(n[3], w - lead.length).forEach((piece, i) => out.push(INDENT + (i === 0 ? lead : ' '.repeat(lead.length)) + inline(piece, p)));
      continue;
    }
    if (/^\s*>\s?/.test(raw)) { for (const piece of wrap(raw.replace(/^\s*>\s?/, ''), w - 2)) out.push(INDENT + paint(p, DIM, '│ ' + piece)); continue; }
    for (const piece of wrap(raw, w)) out.push(INDENT + inline(piece, p));
  }
  return out;
}
function cutTo(s: string, w: number): string {
  if (widthOf(s) <= w) return s;
  let out = '', n = 0;
  for (const ch of s) { const c = cellsOf(ch.codePointAt(0)!); if (n + c > w - 1) break; out += ch; n += c; }
  return out + '…';
}

export const clock = (t: number): string => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
/** "you  14:02" / "neuroclaw  14:02", the line above a message. */
export function nameLine(role: ChatLine['role'], t: number, p: Paint, extra = ''): string {
  const name = role === 'user' ? paint(p, BOLD + PAL.silver, 'you') : paint(p, BOLD + PAL.green, 'neuroclaw');
  return `${name}  ${paint(p, DIM, clock(t))}${extra}`;
}
export function formatMessage(m: ChatLine, width: number, p: Paint): string[] {
  return [nameLine(m.role, m.timestamp, p), ...formatBody(m.content, width, p), ''];
}

export function ago(t: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/** A chat as Markdown, for /save. */
export function chatMarkdown(lines: ChatLine[], title: string): string {
  const head = `# ${title || 'NeuroClaw chat'}\n\n`;
  return head + lines.map(m => `**${m.role === 'user' ? 'You' : 'NeuroClaw'}** · ${new Date(m.timestamp).toISOString().slice(0, 16).replace('T', ' ')}\n\n${m.content}\n`).join('\n');
}

// ── Commands ──
/** The rolling thinking view in the terminal (core/thinking-stream.ts). On unless NEUROCLAW_THINKING_VIEW=off; /thinking toggles it. */
let thinkingView = !/^(0|off|false|no)$/i.test(process.env.NEUROCLAW_THINKING_VIEW ?? '');

export const SLASH: Array<{ name: string; args?: string; help: string }> = [
  { name: 'help', help: 'this list' },
  { name: 'new', help: 'start a new chat' },
  { name: 'chats', help: 'your recent chats (the same list as the window\'s Chat History)' },
  { name: 'open', args: 'N', help: 'carry on chat N from /chats or /search' },
  { name: 'search', args: 'words', help: 'find words in your saved chats' },
  { name: 'retry', help: 'ask again for a new answer to your last message' },
  { name: 'fix', args: 'better answer', help: 'teach the AI what the last answer should have been' },
  { name: 'ideas', args: '[on|off]', help: 'three things you might say next (Tab puts one in); on = after every reply' },
  ...TEAM_MODES.map(m => ({ name: m.id, args: 'message', help: m.what })),
  { name: 'save', args: '[file]', help: 'save this chat as a Markdown file (default: your home folder)' },
  { name: 'status', help: 'what is writing the replies' },
  { name: 'thinking', args: '[on|off]', help: 'roll the AI\'s thinking above the reply: command neurons, commands, zip content before compression, Kimi\'s bytes' },
  { name: 'clear', help: 'clear the screen' },
  { name: 'quit', help: 'leave (also /exit, Ctrl+D)' },
];

/** "/open 2" -> { name: 'open', arg: '2' }. Null for a message: anything not starting with one /, and "//..." sends "/...". */
export function parseSlash(text: string): { name: string; arg: string } | null {
  const t = text.trim();
  // A team mode is part of the message (core/team-modes.ts reads it).
  if (!t.startsWith('/') || t.startsWith('//') || askedForMode(t)?.rest) return null;
  const m = /^\/(\S*)\s*([\s\S]*)$/.exec(t)!;
  const name = m[1].toLowerCase();
  const alias: Record<string, string> = { exit: 'quit', q: 'quit', h: 'help', '?': 'help', history: 'chats', find: 'search', again: 'retry', correct: 'fix', cls: 'clear', idea: 'ideas', export: 'save' };
  return { name: alias[name] ?? name, arg: m[2].trim() };
}

/** Tab on "/se" -> the commands that start that way. */
export const completeSlash = (input: string): string[] => {
  const m = /^\/(\S*)$/.exec(input);
  return m ? SLASH.map(c => c.name).filter(n => n.startsWith(m[1].toLowerCase())) : [];
};

export function helpText(p: Paint): string[] {
  const w = Math.max(...SLASH.map(c => c.name.length + (c.args ? c.args.length + 1 : 0)));
  return [
    ...SLASH.map(c => `${INDENT}${paint(p, PAL.silver, ('/' + c.name + (c.args ? ' ' + c.args : '')).padEnd(w + 2))} ${paint(p, DIM, c.help)}`),
    '',
    `${INDENT}${paint(p, DIM, 'Enter sends · \\ then Enter for a new line · ↑/↓ earlier messages · Tab completes a command or puts in an idea')}`,
    `${INDENT}${paint(p, DIM, 'Ctrl+C stops a reply, twice on an empty line quits · Ctrl+L clears · //text sends a message that starts with /')}`,
  ];
}

// ── The line editor ──
export interface Editor { text: string; cursor: number; history: string[]; at: number; draft: string }
export const newEditor = (history: string[] = []): Editor => ({ text: '', cursor: 0, history, at: history.length, draft: '' });
export type EditorAction = 'none' | 'submit' | 'eof' | 'interrupt' | 'tab' | 'clear';

const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}_]/u.test(c);
/** One key into the editor. Pure: returns the new editor and what the key asks the loop to do. */
export function edit(e: Editor, k: Key): { editor: Editor; action: EditorAction } {
  const n: Editor = { ...e };
  const insert = (s: string) => { n.text = n.text.slice(0, n.cursor) + s + n.text.slice(n.cursor); n.cursor += s.length; };
  if (k.ctrl) {
    switch (k.name) {
      case 'c': return { editor: n, action: 'interrupt' };
      case 'd': if (!n.text) return { editor: n, action: 'eof' }; n.text = n.text.slice(0, n.cursor) + n.text.slice(n.cursor + 1); break;
      case 'a': n.cursor = 0; break;
      case 'e': n.cursor = n.text.length; break;
      case 'b': n.cursor = Math.max(0, n.cursor - 1); break;
      case 'f': n.cursor = Math.min(n.text.length, n.cursor + 1); break;
      case 'u': n.text = n.text.slice(n.cursor); n.cursor = 0; break;
      case 'k': n.text = n.text.slice(0, n.cursor); break;
      case 'w': {
        let i = n.cursor;
        while (i > 0 && !isWordChar(n.text[i - 1])) i--;
        while (i > 0 && isWordChar(n.text[i - 1])) i--;
        n.text = n.text.slice(0, i) + n.text.slice(n.cursor); n.cursor = i; break;
      }
      case 'l': return { editor: n, action: 'clear' };
      case 'p': return edit(e, { name: 'up' });
      case 'n': return edit(e, { name: 'down' });
    }
    return { editor: n, action: 'none' };
  }
  switch (k.name) {
    case 'enter':
      // A line ending in "\" carries on: the backslash becomes a new line.
      if (n.text.endsWith('\\') && n.cursor === n.text.length) { n.text = n.text.slice(0, -1) + '\n'; n.cursor = n.text.length; return { editor: n, action: 'none' }; }
      return { editor: n, action: 'submit' };
    case 'char': if (k.ch) insert(k.ch); break;
    case 'paste': if (k.text) insert(k.text.replace(/\r\n?/g, '\n').replace(/\t/g, '  ').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')); break;
    case 'backspace': if (n.cursor > 0) { const step = surrogateBefore(n.text, n.cursor); n.text = n.text.slice(0, n.cursor - step) + n.text.slice(n.cursor); n.cursor -= step; } break;
    case 'delete': if (n.cursor < n.text.length) n.text = n.text.slice(0, n.cursor) + n.text.slice(n.cursor + surrogateAt(n.text, n.cursor)); break;
    case 'left': n.cursor = Math.max(0, n.cursor - surrogateBefore(n.text, n.cursor)); break;
    case 'right': n.cursor = Math.min(n.text.length, n.cursor + surrogateAt(n.text, n.cursor)); break;
    case 'home': n.cursor = 0; break;
    case 'end': n.cursor = n.text.length; break;
    case 'up':
      if (n.at > 0) { if (n.at === n.history.length) n.draft = n.text; n.at--; n.text = n.history[n.at]; n.cursor = n.text.length; }
      break;
    case 'down':
      if (n.at < n.history.length) { n.at++; n.text = n.at === n.history.length ? n.draft : n.history[n.at]; n.cursor = n.text.length; }
      break;
    case 'tab': return { editor: n, action: 'tab' };
  }
  return { editor: n, action: 'none' };
}
const surrogateBefore = (s: string, i: number) => (i >= 2 && /[\udc00-\udfff]/.test(s[i - 1]) && /[\ud800-\udbff]/.test(s[i - 2]) ? 2 : 1);
const surrogateAt = (s: string, i: number) => (/[\ud800-\udbff]/.test(s[i] ?? '') ? 2 : 1);

/**
 * The prompt line for the editor, and the column the cursor goes in. The line never wraps: a long message scrolls
 * sideways so the cursor stays in view, and new lines show as ↵.
 */
export function promptLine(e: Editor, width: number, p: Paint, hint = ''): { line: string; col: number } {
  const mark = paint(p, PAL.silver + BOLD, '›') + ' ';
  const room = Math.max(10, width - 3);
  const shown = e.text.replace(/\n/g, '↵');
  if (!shown && hint) return { line: mark + paint(p, DIM, cutTo(hint, room)), col: 2 };
  const before = shown.slice(0, e.cursor);
  let start = 0;
  // Slide the window right until the cursor fits, keeping a little room after it.
  while (widthOf(before.slice(start)) > room - 4 && start < before.length) start++;
  let visible = shown.slice(start);
  if (widthOf(visible) > room) visible = cutTo(visible, room);
  return { line: mark + (start > 0 ? paint(p, DIM, '…') + visible.slice(1) : visible), col: 2 + widthOf(before.slice(start)) };
}

/** Normalise key sequences parseKeys does not know: SS3 arrows (ESC O A, sent by many terminals over SSH) and the ~ forms of Home/End. */
export function normaliseInput(chunk: string): string {
  return chunk.replace(/\x1bO([ABCDHF])/g, '\x1b[$1').replace(/\x1b\[[17]~/g, '\x1b[H').replace(/\x1b\[[48]~/g, '\x1b[F');
}

// ── The loop ──
export interface ChatIO { stdin: NodeJS.ReadStream; stdout: NodeJS.WriteStream }

/** Run the chat until the person leaves. Returns the exit code. */
export async function runChatTerminal(deps: ChatDeps, io: ChatIO = { stdin: process.stdin, stdout: process.stdout }): Promise<number> {
  const tty = !!io.stdin.isTTY && !!io.stdout.isTTY;
  return tty ? runInteractive(deps, io) : runPiped(deps, io);
}

/** Piped: each line read is a message (or a /command); replies go out as plain text. */
async function runPiped(deps: ChatDeps, io: ChatIO): Promise<number> {
  const p: Paint = { on: false };
  const chat = new ChatSession(deps);
  const rl = createInterface({ input: io.stdin, terminal: false });
  for await (const raw of rl) {
    const line = raw.trim();
    if (!line) continue;
    const cmd = parseSlash(line);
    if (cmd?.name === 'quit') break;
    if (cmd) { for (const l of await chat.command(cmd, p, 80)) io.stdout.write(stripAnsi(l) + '\n'); continue; }
    const r = await chat.send(line.replace(/^\/\//, '/'), () => undefined);
    io.stdout.write(r.text + '\n');
  }
  return 0;
}

/** The chat's state and what it does, apart from the terminal: shared by the interactive and the piped loop. */
export class ChatSession {
  lines: ChatLine[] = [];
  threadId: string | undefined;
  ideas: string[] = [];
  ideaAt = 0;
  ideasAuto = false;
  listing: string[] = [];
  private storeFailed = false;
  constructor(readonly deps: ChatDeps) {}

  private save(m: ChatLine): void {
    const s = this.deps.store;
    if (!s || this.storeFailed) return;
    try { this.threadId = s.appendMessage(m, 'chat', this.threadId).id; } catch { this.storeFailed = true; }
  }

  /** One turn. The person's message is kept and saved first; the reply after it. */
  async send(text: string, onText: (t: string) => void, opts: { keepUser?: boolean; cancelled?: () => boolean } = {}): Promise<{ text: string; texting?: Texting | null; ok: boolean }> {
    keepTyped(text); // into the password keeper
    text = hideTyped(text); // before it is shown again, saved or read by the AI
    const history = this.lines.slice(-12);
    if (!opts.keepUser) { const u: ChatLine = { role: 'user', content: text, timestamp: Date.now() }; this.lines.push(u); this.save(u); }
    try {
      const r = await this.deps.send(text, opts.keepUser ? history.slice(0, -1) : history, onText);
      const reply = (r.text ?? '').trim() || '(no reply)';
      // A reply the person stopped is left out of the chat and of Chat History: they did not want it.
      if (opts.cancelled?.()) return { text: reply, ok: false };
      const a: ChatLine = { role: 'assistant', content: reply, timestamp: Date.now() };
      this.lines.push(a); this.save(a);
      this.ideas = r.texting?.ideas?.length ? r.texting.ideas.slice(0, 4) : []; this.ideaAt = 0;
      return { text: reply, texting: r.texting, ok: true };
    } catch (err) {
      return { text: `Something went wrong: ${err instanceof Error ? err.message : String(err)}`, ok: false };
    }
  }

  async fetchIdeas(): Promise<string[]> {
    if (!this.deps.ideas) return [];
    try { this.ideas = (await this.deps.ideas(this.lines.slice(-8))).slice(0, 4); } catch { this.ideas = []; }
    this.ideaAt = 0;
    return this.ideas;
  }

  /** A /command. Returns the lines to show. (retry is handled by the loop, which has to show the reply.) */
  async command(c: { name: string; arg: string }, p: Paint, width: number): Promise<string[]> {
    const s = this.deps.store;
    const note = (t: string) => `${INDENT}${paint(p, DIM, t)}`;
    switch (c.name) {
      case 'help': return helpText(p);
      case 'thinking': {
        thinkingView = c.arg ? /^(on|yes|1)$/i.test(c.arg) : !thinkingView;
        return [note(`The thinking view is ${thinkingView ? 'on: it rolls above each reply while the AI works' : 'off'}.`)];
      }
      case 'status': return [note(this.deps.status()), note(s ? (this.threadId ? 'This chat is saved in Chat History.' : 'Chats are saved in Chat History.') : 'Chats are not being saved.')];
      case 'new': this.lines = []; this.threadId = undefined; this.ideas = []; return [note('New chat.')];
      case 'chats': case 'search': {
        if (!s) return [note('Chat History is not available here.')];
        let found: Array<{ thread: ChatThreadLike; snippet?: string }>;
        if (c.name === 'search') {
          if (!c.arg) return [note('Search for what? /search words')];
          found = s.search(c.arg, { limit: 10, source: 'chat' });
        } else {
          found = s.listThreads().filter(t => (t.source ?? 'chat') === 'chat' && t.messages?.length).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 12).map(thread => ({ thread }));
        }
        this.listing = found.map(f => f.thread.id);
        if (!found.length) return [note(c.name === 'search' ? `Nothing found for "${c.arg}".` : 'No saved chats yet.')];
        return [
          ...found.map((f, i) => `${INDENT}${paint(p, PAL.silver, String(i + 1).padStart(2))}  ${paint(p, DIM, ago(f.thread.updatedAt).padEnd(9))} ${cutTo(f.thread.title || '(untitled)', Math.max(20, width - 20))}${f.snippet && c.name === 'search' ? `\n${INDENT}      ${paint(p, DIM, cutTo(f.snippet.replace(/\s+/g, ' '), Math.max(20, width - 10)))}` : ''}`),
          note('/open N carries on a chat.'),
        ];
      }
      case 'open': {
        if (!s) return [note('Chat History is not available here.')];
        const i = Number(c.arg);
        const id = Number.isInteger(i) && i >= 1 && i <= this.listing.length ? this.listing[i - 1] : c.arg;
        let t: ChatThreadLike | null = null;
        try { t = id ? s.loadThread(id) : null; } catch { t = null; }
        if (!t) return [note(this.listing.length ? `No chat ${c.arg || ''}. Pick a number from the list.` : 'Use /chats or /search first, then /open N.')];
        this.lines = (t.messages ?? []).filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string');
        this.threadId = t.id; this.ideas = [];
        const shown = this.lines.slice(-6);
        return [
          note(`Opened "${cutTo(t.title || '(untitled)', 60)}"${this.lines.length > shown.length ? ` (${this.lines.length - shown.length} earlier messages not shown)` : ''}.`), '',
          ...shown.flatMap(m => formatMessage(m, width, p)),
        ];
      }
      case 'fix': {
        const last = [...this.lines].reverse().find(m => m.role === 'assistant');
        const asked = [...this.lines].reverse().find(m => m.role === 'user');
        if (!last) return [note('There is no answer to fix yet.')];
        if (!c.arg) return [note('Write the better answer after it: /fix the right answer')];
        if (!this.deps.correct) return [note('Corrections are not available here.')];
        try { return [note(await this.deps.correct(last.content, c.arg, asked?.content ?? ''))]; } catch (e) { return [note(`Not taught: ${(e as Error).message}`)]; }
      }
      case 'ideas': {
        if (c.arg === 'on' || c.arg === 'off') { this.ideasAuto = c.arg === 'on'; return [note(this.ideasAuto ? 'Ideas after every reply: on.' : 'Ideas after every reply: off.')]; }
        if (!this.deps.ideas) return [note('Ideas are not available here.')];
        const ideas = await this.fetchIdeas();
        return ideas.length ? ideasLines(ideas, p) : [note('No ideas: they need the open model, and it is not ready yet.')];
      }
      case 'save': {
        if (!this.lines.length) return [note('Nothing to save yet.')];
        const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
        const file = c.arg ? path.resolve(c.arg.replace(/^~(?=\/|$)/, homedir())) : path.join(homedir(), `neuroclaw-chat-${stamp}.md`);
        try { writeFileSync(file, chatMarkdown(this.lines, this.lines.find(m => m.role === 'user')?.content.slice(0, 80) ?? ''), 'utf8'); return [note(`Saved to ${file}`)]; }
        catch (e) { return [note(`Could not save: ${(e as Error).message}`)]; }
      }
      default: return [note(isTeamMode(c.name) ? `Write your message after it: /${c.name} ...` : `No command /${c.name}. /help lists them.`)];
    }
  }
}

export function ideasLines(ideas: string[], p: Paint): string[] {
  return [`${INDENT}${paint(p, DIM, 'ideas (Tab puts one in):')}`, ...ideas.map((x, i) => `${INDENT}${paint(p, PAL.silver, `${i + 1}.`)} ${paint(p, DIM, x)}`)];
}

/** What the agent did besides answering (the tool harness's texting tools), as lines before its answer. */
export function textingLines(t: Texting | null | undefined, lines: ChatLine[], p: Paint): string[] {
  if (!t) return [];
  const out: string[] = [];
  // `back` counts from the newest message before the reply: 0 is the person's message just sent.
  const at = (back: number) => lines[lines.length - 2 - back];
  for (const r of t.reactions) { const m = at(r.back); if (m) out.push(`${INDENT}${paint(p, DIM, `reacted ${r.emoji} to “${cutTo(m.content.replace(/\s+/g, ' '), 40)}”`)}`); }
  if (t.replyTo !== null) { const m = at(t.replyTo); if (m) out.push(`${INDENT}${paint(p, DIM, `│ ${cutTo(m.content.replace(/\s+/g, ' '), 60)}`)}`); }
  return out;
}

async function runInteractive(deps: ChatDeps, io: ChatIO): Promise<number> {
  const p: Paint = { on: !process.env.NO_COLOR && process.env.TERM !== 'dumb' };
  const out = io.stdout.write.bind(io.stdout) as (s: string) => boolean;
  const width = () => Math.max(20, io.stdout.columns || 80);
  const height = () => Math.max(5, io.stdout.rows || 24);
  const chat = new ChatSession(deps);

  // While the chat owns the terminal, anything else that prints (engine logs, warnings) goes to a log file instead of
  // landing in the middle of the line being typed.
  const logFile = deps.logFile ?? path.join(homedir(), '.neuroclaw', 'logs', 'terminal-chat.log');
  try { mkdirSync(path.dirname(logFile), { recursive: true }); } catch { /* logging is best effort */ }
  const toLog = (chunk: unknown) => { try { appendFileSync(logFile, typeof chunk === 'string' ? chunk : Buffer.isBuffer(chunk) ? chunk : String(chunk)); } catch { /* never fail the chat for a log line */ } return true; };
  const realOut = process.stdout.write, realErr = process.stderr.write;
  const quietWrite = ((chunk: unknown, ...rest: unknown[]) => { toLog(chunk); const cb = rest.find(r => typeof r === 'function') as (() => void) | undefined; cb?.(); return true; }) as typeof process.stdout.write;
  process.stdout.write = quietWrite; process.stderr.write = quietWrite;

  let editor = newEditor();
  let busy = false;
  let stop: (() => void) | null = null;
  /** Messages sent while a reply is written: they are answered after it, in order. */
  let waiting = 0;
  const waitingNote = () => (waiting ? ` · ${waiting} waiting` : '');
  let armedQuit = false;
  const pendingNotices: string[] = [];
  let finished = false;
  let finish: (code: number) => void = () => undefined;

  const hint = () => (chat.ideas.length ? `Tab: ${chat.ideas[chat.ideaAt % chat.ideas.length]}` : chat.lines.length ? '' : 'Message NeuroClaw   (/help for commands)');
  const drawPrompt = () => {
    if (busy || finished) return;
    const { line, col } = promptLine(editor, width(), p, hint());
    out(`\r\x1b[2K${line}\r${col > 0 ? `\x1b[${col}C` : ''}`);
  };
  /** Print lines above the prompt (the prompt is redrawn under them). */
  const print = (lines: string[]) => { out(`\r\x1b[2K${lines.join('\n')}\n`); drawPrompt(); };
  const notify = (text: string) => { if (busy) pendingNotices.push(text); else print([`${INDENT}${paint(p, DIM, text)}`]); };
  const banner = () => [
    `${paint(p, BOLD + PAL.silver, 'NeuroClaw')} ${paint(p, DIM, 'chat')}`,
    `${INDENT}${paint(p, DIM, deps.status())}`,
    `${INDENT}${paint(p, DIM, 'Enter sends, also while it is answering · /help for commands · Ctrl+C stops a reply · /quit leaves')}`,
    '',
  ];

  /** Send one message (or ask again) and show the reply as it is written. */
  const turn = async (text: string, again = false) => {
    busy = true; armedQuit = false;
    if (!again) out(`\r\x1b[2K${formatMessage({ role: 'user', content: text, timestamp: Date.now() }, width(), p).join('\n')}\n`);
    else out('\r\x1b[2K');
    const started = Date.now();
    let streamed = '';
    let dots = 0;
    const label = nameLine('assistant', started, p);
    // The thinking icon: a dot walking inside a speech bubble (the same picture as `node scripts/open-model.mjs chat`,
    // scripts/think-icon.mjs), then the run clock (core/run-clock.ts): the time so far, rolling up from seconds to
    // minutes, hours, days, weeks and months, and a guess of how much longer.
    const THINK = ['(·  )', '( · )', '(  ·)', '( · )'];
    const clock = sharedRunClock();
    const run = clock.begin({ kind: 'chat', label: text.slice(0, 80), chars: text.length, at: started });
    out(`${label}  ${paint(p, DIM, `${THINK[0]} thinking`)}`);
    let guess = '';
    let guessed = 0;
    const spin = setInterval(() => {
      if (streamed) return;
      dots = (dots + 1) % THINK.length;
      const ms = Date.now() - started;
      // The guess is worked out about once a second, not on every frame.
      if (ms >= 5000 && Date.now() - guessed > 1000) {
        guessed = Date.now();
        const live = clock.running().find(r => r.id === run);
        guess = live ? ` · ~${formatSpan(live.guess.remainingMs, { round: 'minutes' })} left` : '';
      }
      out(`\r\x1b[2K${label}  ${paint(p, DIM, `${THINK[dots]} thinking${ms >= 3000 ? ` ${formatSpan(ms)}${guess}` : ''}${waitingNote()}`)}`);
    }, 180);
    // The thinking view: each step the AI takes rolls in above the spinner, dimmed, until the reply starts.
    let shownSteps = 0;
    const offThinking = thinkingView ? sharedThinking().subscribe((e) => {
      if (streamed || shownSteps >= 200) return;
      shownSteps++;
      const first = (e.detail ?? '').split('\n').find((l) => l.trim()) ?? '';
      const more = first ? `  ${first.length > 100 ? `${first.slice(0, 99)}…` : first}` : '';
      out(`\r\x1b[2K${INDENT}${paint(p, DIM, `${thinkingLine(e)}${more}`.slice(0, Math.max(20, width() - INDENT.length)))}\n${label}  ${paint(p, DIM, `${THINK[dots]} thinking`)}`);
    }) : null;
    let cancelled = false;
    const gotText = (t: string) => {
      if (cancelled || !t) return;
      if (!streamed) out(`\r\x1b[2K${label}\n${INDENT}`);
      streamed += t;
      out(t.replace(/\r/g, '').replace(/\n/g, `\n${INDENT}`));
    };
    const work = chat.send(text, gotText, { keepUser: again, cancelled: () => cancelled });
    const r = await new Promise<{ text: string; texting?: Texting | null; ok: boolean } | null>(res => {
      stop = () => { cancelled = true; res(null); };
      work.then(res, (e) => res({ text: String(e), ok: false }));
    });
    clearInterval(spin);
    offThinking?.();
    clock.end(run, !!r && r.ok);
    stop = null;
    if (!r) {
      // The model cannot be interrupted mid-answer: it finishes in the background (the next message waits for it), and
      // what it writes is left out of the chat.
      out(`${streamed ? '\n' : `\r\x1b[2K${label}\n`}${INDENT}${paint(p, DIM, '(stopped: this answer is left out of the chat)')}\n\n`);
    } else {
      const body = r.ok ? formatBody(r.text, width(), p) : [`${INDENT}${paint(p, PAL.pink, r.text)}`];
      const extra = textingLines(r.texting, chat.lines, p);
      const bubbles = (r.texting?.messages ?? []).flatMap(m => [...formatBody(m, width(), p), '']);
      if (streamed) {
        // Swap the live text for the formatted reply, when the live text is still on screen to swap.
        const rows = rowsOf(INDENT + streamed.replace(/\r/g, '').replace(/\n/g, `\n${INDENT}`), width());
        if (rows < height() - 1) out(`\r${rows > 1 ? `\x1b[${rows - 1}A` : ''}\x1b[J${[...extra, ...bubbles, ...body].join('\n')}\n\n`);
        else out(`\n${streamed.trim() === r.text.trim() ? '' : `${[...extra, ...bubbles, ...body].join('\n')}\n`}\n`);
      } else {
        out(`\r\x1b[2K${label}\n${[...extra, ...bubbles, ...body].join('\n')}\n\n`);
      }
      if (r.ok && chat.ideasAuto && !chat.ideas.length) {
        out(`${INDENT}${paint(p, DIM, 'ideas...')}`);
        await chat.fetchIdeas();
        out('\r\x1b[2K');
      }
      if (chat.ideas.length) out(`${ideasLines(chat.ideas, p).join('\n')}\n\n`);
    }
    busy = false;
    while (pendingNotices.length) out(`${INDENT}${paint(p, DIM, pendingNotices.shift()!)}\n`);
    drawPrompt();
  };

  const submit = async () => {
    const text = editor.text.trim();
    const typed = editor.text;
    editor = newEditor(typed.trim() && editor.history[editor.history.length - 1] !== typed ? [...editor.history, typed].slice(-200) : editor.history);
    if (!text) { drawPrompt(); return; }
    if (/^(?:quit|exit)$/i.test(text)) return finish(0);
    const cmd = parseSlash(text);
    if (!cmd) return turn(text.replace(/^\/\//, '/'));
    out(`\r\x1b[2K${paint(p, DIM, '› ' + text)}\n`);
    if (cmd.name === 'quit') return finish(0);
    if (cmd.name === 'clear') { out('\x1b[2J\x1b[3J\x1b[H'); print(banner()); return; }
    if (cmd.name === 'retry') {
      const lastUser = [...chat.lines].reverse().find(m => m.role === 'user');
      if (!lastUser) { print([`${INDENT}${paint(p, DIM, 'Nothing to ask again yet.')}`]); return; }
      if (chat.lines[chat.lines.length - 1]?.role === 'assistant') chat.lines.pop();
      out(`${formatMessage(lastUser, width(), p).join('\n')}\n`);
      return turn(lastUser.content, true);
    }
    busy = true;
    // Most commands are instant; /ideas asks the model, so show that something is happening.
    let n = 0;
    const spin = setInterval(() => { n = (n + 1) % 4; out(`\r\x1b[2K${INDENT}${paint(p, DIM, `working${'.'.repeat(n)}`)}`); }, 400);
    const shown = await chat.command(cmd, p, width()).catch((e: Error) => [`${INDENT}${paint(p, PAL.pink, e.message)}`]);
    clearInterval(spin);
    busy = false;
    print([...shown, '']);
  };

  const onKey = async (k: Key) => {
    if (busy) {
      // Typing while a reply is written is kept for afterwards (not drawn); Ctrl+C or Esc stops the reply.
      if ((k.ctrl && k.name === 'c') || k.name === 'escape') { stop?.(); return; }
      const r = edit(editor, k);
      if (r.action === 'none') editor = r.editor;
      return;
    }
    if (k.name === 'escape') return;
    const r = edit(editor, k);
    if (r.action !== 'interrupt') armedQuit = false;
    switch (r.action) {
      case 'interrupt':
        if (editor.text) { editor = { ...editor, text: '', cursor: 0 }; drawPrompt(); return; }
        if (armedQuit) return finish(0);
        armedQuit = true; print([`${INDENT}${paint(p, DIM, 'Press Ctrl+C again to quit.')}`]); return;
      case 'eof': return finish(0);
      case 'clear': out('\x1b[2J\x1b[3J\x1b[H'); print(banner()); return;
      case 'tab': {
        const opts = completeSlash(editor.text);
        if (opts.length === 1) editor = { ...editor, text: `/${opts[0]} `, cursor: opts[0].length + 2 };
        else if (opts.length > 1) print([`${INDENT}${paint(p, DIM, opts.map(o => '/' + o).join('  '))}`]);
        else if (!editor.text && chat.ideas.length) { const idea = chat.ideas[chat.ideaAt % chat.ideas.length]; chat.ideaAt++; editor = { ...editor, text: idea, cursor: idea.length }; }
        else if (editor.text && chat.ideas.includes(editor.text)) { const idea = chat.ideas[chat.ideaAt % chat.ideas.length]; chat.ideaAt++; editor = { ...editor, text: idea, cursor: idea.length }; }
        drawPrompt(); return;
      }
      case 'submit': editor = r.editor; out('\r\x1b[2K'); await submit(); return;
      default: editor = r.editor; drawPrompt();
    }
  };

  // Earlier messages for ↑, from the saved chats: the most recent things the person typed.
  try {
    const recent = (deps.store?.listThreads() ?? []).sort((a, b) => a.updatedAt - b.updatedAt).slice(-20)
      .flatMap(t => (t.messages ?? []).filter(m => m.role === 'user').map(m => m.content)).filter(s => s.length < 2000).slice(-100);
    editor = newEditor(recent);
  } catch { /* history is a convenience */ }

  out('\x1b[?2004h');   // bracketed paste: a pasted block is one insert, not many Enters
  io.stdin.setRawMode(true); io.stdin.resume(); io.stdin.setEncoding('utf8');
  out(banner().join('\n') + '\n');
  drawPrompt();
  deps.watch?.(notify);

  return new Promise<number>(resolve => {
    let chain: Promise<void> = Promise.resolve();
    const onData = (chunk: string) => {
      let keys = parseKeys(normaliseInput(chunk));
      // Ctrl+C / Esc must reach a reply in progress at once, not wait behind it in the queue; and having stopped the
      // reply, it is used up (queued, it would then clear what was typed ahead, or arm quitting).
      const isStop = (k: Key) => (k.ctrl && k.name === 'c') || k.name === 'escape';
      if (busy && keys.some(isStop)) { stop?.(); keys = keys.filter(k => !isStop(k)); }
      // What is typed while a reply is written stays in this line until the reply is done, and Enter sends it then.
      const sent = busy ? keys.map(k => edit(newEditor(), k).action === 'submit') : [];
      waiting += sent.filter(Boolean).length;
      chain = chain.then(async () => { for (const [i, k] of keys.entries()) { if (finished) return; if (sent[i]) waiting--; await onKey(k); } }).catch(() => undefined);
    };
    const onResize = () => drawPrompt();
    const onSignal = () => finish(0);
    finish = (code: number) => {
      if (finished) return;
      finished = true;
      io.stdin.off('data', onData); io.stdout.off('resize', onResize);
      process.off('SIGTERM', onSignal); process.off('SIGHUP', onSignal);
      try { io.stdin.setRawMode(false); } catch { /* the terminal may be gone (SSH dropped) */ }
      io.stdin.pause();
      out(`\r\x1b[2K\x1b[?2004l${paint(p, DIM, chat.threadId ? 'Bye. This chat is in Chat History.' : 'Bye.')}\n`);
      process.stdout.write = realOut; process.stderr.write = realErr;
      resolve(code);
    };
    io.stdin.on('data', onData); io.stdout.on('resize', onResize);
    process.on('SIGTERM', onSignal); process.on('SIGHUP', onSignal);
  });
}
