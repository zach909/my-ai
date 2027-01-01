/**
 * "@", "+" and "/" in the message box: each opens a list.
 *
 * Typing @ (or pressing the @ button) opens a list of things the message can carry with it: a file of the workspace, a
 * file attached earlier, a wiki page, an earlier chat, or one message of it. Typing + opens the list of tools; the tools
 * picked are the ones used for that message (loop plugin runner.picked-tools). What is picked waits above the box, as
 * attached files do, and goes with the next message. Typing / at the start of a message lists the commands the chat
 * understands (SLASH_COMMANDS); picking one only writes it in the box, and sending it is still up to the person.
 *
 * The page only ever sends names (kind and id). The text is read here, when the message is answered, and only from places
 * the lists offer: hidden and locked chats, chats with made-up people, files outside the workspace and key files are never
 * listed, and never read when asked for by name either.
 *
 * Node built-ins only.
 */
import { closeSync, openSync, readSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { BasePlugin } from '../plugin_manager/sdk.js';
import type { ChatHistoryStore, ChatThread } from '../models && skills/core/chat-history-store.js';
import { listWikiPages, readWikiPage } from '../models && skills/core/wiki-store.js';
import { S, Studio } from '../models && skills/core/studio.js';
import { splitMode } from '../models && skills/core/split-chat.js';
import { TEAM_MODES, teamModesOn } from '../models && skills/core/team-modes.js';
import { dataDir, isOwnerOrAdmin } from '../models && skills/core/user-context.js';
import { isBatchId, looksLikeText, uploadTarget, uploadsRoot } from './uploads.js';
import { confine } from './workbench/paths.js';
import { defaultWorkspace } from './workbench/service.js';
import { listFiles } from './workbench/tui.js';

export type ContextKind = 'file' | 'wiki' | 'chat' | 'message' | 'studio';
/** One thing to read with a message, as the page names it. */
export interface ContextRef { kind: ContextKind; id: string; label: string }
export interface ContextItem extends ContextRef { hint: string }
export interface ToolItem { id: string; label: string; hint: string }

/** At most this many things, and this many tools, go with one message. */
export const CONTEXT_MAX = 12;
export const TOOLS_MAX = 4;
/** Each thing is cut to this many characters, and all of a message's things together to CONTEXT_TOTAL_CHARS. */
export const CONTEXT_ITEM_CHARS = 32_000;
export const CONTEXT_TOTAL_CHARS = 96_000;

const KINDS: ContextKind[] = ['file', 'wiki', 'chat', 'message', 'studio'];
/** Keys and passwords are not something to hand to a chat by a slip of the finger. */
const SECRET = /(^|\/)(\.env(\..*)?|id_(rsa|dsa|ecdsa|ed25519)|[^/]*\.(pem|key|p12|pfx|keystore|jks))$/i;

const clean = (v: unknown, max: number): string => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);

/** What the page sent, checked: known kinds, no repeats, bounded. */
export function parseContextRefs(raw: unknown): ContextRef[] {
  const out: ContextRef[] = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    const kind = (r as ContextRef | null)?.kind, id = (r as ContextRef | null)?.id;
    if (!KINDS.includes(kind as ContextKind) || typeof id !== 'string' || !id || id.length > 1000) continue;
    if (out.some(o => o.kind === kind && o.id === id)) continue;
    out.push({ kind: kind as ContextKind, id, label: clean((r as ContextRef).label, 120) || clean(id, 120) });
    if (out.length >= CONTEXT_MAX) break;
  }
  return out;
}

/** The tool ids the page sent: "plugin:<id>" or "tool:<name>". */
export function parsePickedTools(raw: unknown): string[] {
  const ids = (Array.isArray(raw) ? raw : []).map(t => (t as ToolItem | null)?.id).filter((id): id is string => typeof id === 'string' && /^(plugin|tool):[\w.:-]{1,120}$/.test(id));
  return [...new Set(ids)].slice(0, TOOLS_MAX);
}

/** How well `query` fits a name (and, for less, the text beside it). 0 is not at all; every word has to be somewhere. */
export function fit(query: string, name: string, beside = ''): number {
  const q = query.trim().toLowerCase(), n = name.toLowerCase(), b = beside.toLowerCase();
  if (!q) return 1;
  if (n === q) return 6;
  if (n.startsWith(q)) return 5;
  const words = q.split(/\s+/);
  if (words.every(w => n.split(/[^\p{L}\p{N}]+/u).some(p => p.startsWith(w)))) return 4;
  if (words.every(w => n.includes(w))) return 3;
  return words.every(w => n.includes(w) || b.includes(w)) ? 1 : 0;
}

let listed: { root: string; at: number; files: string[] } | null = null;
function workspaceFiles(root: string): string[] {
  if (!listed || listed.root !== root || Date.now() - listed.at > 10_000) {
    // A link that leads out of the folder is not read later, so it is not offered either.
    const files = listFiles(root).filter(f => !SECRET.test(f) && confine(root, f) !== null);
    files.sort((a, b) => a.split('/').length - b.split('/').length);
    listed = { root, at: Date.now(), files };
  }
  return listed.files;
}

/** Files attached to earlier messages, newest first: "<batch>/<path>". */
function attachedBefore(dir: string, max = 200): string[] {
  const root = uploadsRoot(dir), out: string[] = [];
  const walk = (at: string, rel: string): void => {
    for (const e of readdirSync(at, { withFileTypes: true })) {
      if (out.length >= max) return;
      if (e.isDirectory()) walk(path.join(at, e.name), `${rel}/${e.name}`); else if (e.isFile() && !SECRET.test(e.name)) out.push(`${rel}/${e.name}`);
    }
  };
  try {
    const batches = readdirSync(root).filter(isBatchId).map(b => ({ b, at: statSync(path.join(root, b)).mtimeMs })).sort((a, b) => b.at - a.at);
    for (const { b } of batches) if (out.length < max) walk(path.join(root, b), b);
  } catch { /* nothing attached yet */ }
  return out;
}

const day = (t: number): string => new Date(t).toISOString().slice(0, 10);
const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();
const sayer = (role: string): string => (role === 'user' ? 'You' : 'AI');

export interface ContextPlaces { chats: Pick<ChatHistoryStore, 'listThreads' | 'loadThread'>; workspace?: string; data?: string }
/** The project folder is the owner's; anyone else gets only what is their own, and the shared wiki. */
const workspaceOf = (p: ContextPlaces): string | null => (isOwnerOrAdmin() ? p.workspace ?? defaultWorkspace() : null);

/** What @ offers for these letters, best group first. `current` is the chat on screen, whose words the AI has anyway. */
export function contextItems(query: string, places: ContextPlaces, current = ''): ContextItem[] {
  const q = clean(query, 80);
  type Scored = ContextItem & { score: number };
  const best = (items: Scored[], n: number): Scored[] => items.filter(i => i.score > 0).sort((a, b) => b.score - a.score).slice(0, n);
  const root = workspaceOf(places);
  const files = best([
    ...attachedBefore(places.data ?? dataDir()).map((f): Scored => {
      const rel = f.slice(f.indexOf('/') + 1);
      return { kind: 'file', id: `u:${f}`, label: path.posix.basename(rel), hint: 'attached earlier', score: fit(q, path.posix.basename(rel), rel) };
    }),
    ...(root ? workspaceFiles(root) : []).map((f): Scored => ({ kind: 'file', id: `w:${f}`, label: path.posix.basename(f), hint: f, score: fit(q, path.posix.basename(f), f) })),
  ], q ? 6 : 4);
  const wiki = best(listWikiPages().map((p): Scored => ({ kind: 'wiki', id: p.name, label: p.title || p.name, hint: oneLine(p.description ?? '').slice(0, 120), score: Math.max(fit(q, p.title || p.name), fit(q, p.name, p.description ?? '')) })), q ? 5 : 3);
  const threads = places.chats.listThreads().filter(t => t.messages.length).sort((a, b) => b.updatedAt - a.updatedAt);
  const chats = best(threads.filter(t => t.id !== current).map((t): Scored => ({ kind: 'chat', id: t.id, label: t.title, hint: `${t.messages.length} message${t.messages.length === 1 ? '' : 's'}, ${day(t.updatedAt)}`, score: fit(q, t.title) })), q ? 5 : 6);
  const messages: Scored[] = [];
  const low = q.toLowerCase();
  if (low.length >= 3) {
    for (const t of threads) {
      for (let i = t.messages.length - 1; i >= 0 && messages.length < 4; i--) {
        const m = t.messages[i], text = oneLine(m.content), at = text.toLowerCase().indexOf(low);
        if (at < 0) continue;
        const from = Math.max(0, at - 24);
        messages.push({ kind: 'message', id: `${t.id}:${m.timestamp}`, label: (from ? '…' : '') + text.slice(from, from + 70), hint: `${sayer(m.role)} in ${t.title}, ${day(m.timestamp)}`, score: 0.5 });
      }
      if (messages.length >= 4) break;
    }
  }
  const studio = best(new Studio().list().map((p): Scored => ({ kind: 'studio', id: p.id, label: p.name, hint: S.KINDS[p.kind].name, score: fit(q, p.name, S.KINDS[p.kind].name) })), q ? 5 : 4);
  return [files, studio, wiki, chats, messages].filter(g => g.length).sort((a, b) => b[0].score - a[0].score).flat().map(({ score: _score, ...item }) => item);
}

const human = (n: number): string => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

interface Read { text: string; cut?: 'start' | 'end' }

function readFileRef(id: string, places: ContextPlaces): Read | string {
  if (SECRET.test(id.slice(2))) return 'not given: it looks like a key or password file';
  let file: string | null = null;
  if (id.startsWith('u:')) {
    const at = id.indexOf('/');
    file = at > 0 ? uploadTarget(places.data ?? dataDir(), id.slice(2, at), id.slice(at + 1)) : null;
  } else if (id.startsWith('w:')) {
    const root = workspaceOf(places);
    file = root ? confine(root, id.slice(2)) : null;
  }
  if (!file) return 'not found';
  try {
    const st = statSync(file);
    if (!st.isFile()) return 'not a file';
    // Four bytes a character at most, and four more so a letter cut in half is past the end.
    const buf = Buffer.alloc(Math.min(st.size, CONTEXT_ITEM_CHARS * 4 + 4));
    const fd = openSync(file, 'r');
    try { readSync(fd, buf, 0, buf.length, 0); } finally { closeSync(fd); }
    const whole = buf.length === st.size;
    if (whole ? !looksLikeText(buf) : buf.includes(0)) return `not text (${human(st.size)}), so only its name is here`;
    const text = buf.toString('utf8');
    return { text: text.slice(0, CONTEXT_ITEM_CHARS), ...(!whole || text.length > CONTEXT_ITEM_CHARS ? { cut: 'end' as const } : {}) };
  } catch { return 'not found'; }
}

/** A chat the AI may read, or null: listThreads() leaves out hidden and locked chats and ones with made-up people. */
const readable = (t: ChatThread | null): ChatThread | null => (t && !t.hidden && !t.locked && !t.people ? t : null);

function readRef(ref: ContextRef, places: ContextPlaces): Read | string {
  try {
    if (ref.kind === 'file') return readFileRef(ref.id, places);
    if (ref.kind === 'studio') {
      const store = new Studio(), p = store.get(ref.id);
      return { text: store.readOut(p) };
    }
    if (ref.kind === 'wiki') {
      const page = readWikiPage(ref.id);
      return page ? { text: page.content } : 'not found';
    }
    if (ref.kind === 'chat') {
      const t = readable(places.chats.loadThread(ref.id));
      return t ? { text: t.messages.map(m => `${sayer(m.role)}: ${m.content}`).join('\n'), cut: 'start' } : 'not found';
    }
    const at = ref.id.lastIndexOf(':');
    const t = readable(places.chats.loadThread(ref.id.slice(0, at)));
    const m = t?.messages.find(x => String(x.timestamp) === ref.id.slice(at + 1));
    return m ? { text: `${sayer(m.role)}: ${m.content}` } : 'not found';
  } catch { return 'not found'; }
}

const KIND_NAME: Record<ContextKind, string> = { file: 'File', wiki: 'Wiki page', chat: 'Earlier chat', message: 'Earlier message', studio: 'From the Studio' };

/** The text added to a message for what was picked with @. A long chat keeps its end, anything else its start. */
export function buildContextNote(raw: unknown, places: ContextPlaces): string {
  const refs = parseContextRefs(raw);
  if (!refs.length) return '';
  const lines: string[] = [];
  let left = CONTEXT_TOTAL_CHARS;
  for (const ref of refs) {
    const name = `${KIND_NAME[ref.kind]}: ${ref.kind === 'file' ? ref.id.replace(/^w:|^u:[a-f0-9]+\//, '') : ref.label}`;
    const got = readRef(ref, places);
    if (typeof got === 'string') { lines.push(`- ${name}: ${got}`); continue; }
    const room = Math.min(CONTEXT_ITEM_CHARS, left);
    if (room <= 0) { lines.push(`- ${name}: left out, the message is full`); continue; }
    const over = got.text.length > room;
    const text = !over ? got.text : got.cut === 'start' ? got.text.slice(-room) : got.text.slice(0, room);
    left -= text.length;
    const note = got.cut === 'start' ? (over ? ' (only the newest part)' : '') : over || got.cut ? ' (only the first part)' : '';
    lines.push(`--- ${name}${note} ---`, text, `--- end ${name} ---`);
  }
  return `\n\n[Added with @]\n${lines.join('\n')}`;
}

// ── + tools ──

interface Registry {
  listActivePlugins(): Array<{ id: string; name?: string; description?: string }>;
  getPluginInstance(id: string): BasePlugin | undefined;
}

/** The tools + offers: every switched-on plugin that answers a request, and the AI's own tools while it has them. */
export function toolItems(query: string, registry: Registry, own: Array<{ name: string; description: string }> = []): ToolItem[] {
  const q = clean(query, 80);
  const all: ToolItem[] = [
    // A plugin with no message handler of its own only hands the message back (sdk.ts), so there is nothing to pick.
    ...registry.listActivePlugins().filter(p => { const i = registry.getPluginInstance(p.id); return !!i && i.onMessage !== BasePlugin.prototype.onMessage; })
      .map(p => ({ id: `plugin:${p.id}`, label: p.name || p.id, hint: oneLine(p.description ?? '').slice(0, 140) })),
    ...own.filter(t => t.name !== 'use_plugin').map(t => ({ id: `tool:${t.name}`, label: t.name, hint: oneLine(t.description).slice(0, 140) })),
  ];
  return all.map(t => ({ t, s: fit(q, t.label, `${t.id} ${t.hint}`) })).filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s || a.t.label.localeCompare(b.t.label)).slice(0, q ? 12 : 60).map(x => x.t);
}

// ── / commands ──

/** `where`: any chat, only one with you and the AI (not one with several people), or only while the hive's tools are on. */
export interface SlashCommand { name: string; args?: string; /** It does nothing without words after it. */ needsWords?: boolean; hint: string; where: 'any' | 'one' | 'hive' }

/** What / offers. Only commands something already reads: people-chat.ts, hive-tools-bar.ts, split-chat.ts and team-modes.ts. */
export const slashCommands = (env: NodeJS.ProcessEnv = process.env): SlashCommand[] => [
  { name: 'stop', hint: 'End the answer being written', where: 'any' },
  { name: 'go', args: 'name or all', hint: 'Make an AI write the next message', where: 'any' },
  ...(splitMode(env) === 'off' ? [] : [{ name: 'split', args: 'message', needsWords: true, hint: 'Give each part of the message to its own agent', where: 'one' as const }]),
  ...(teamModesOn(env) ? TEAM_MODES.map(m => ({ name: m.id, args: 'message', needsWords: true, hint: m.what, where: 'one' as const })) : []),
  { name: 'suggest', hint: 'Each mind of the hive suggests a message you could send', where: 'hive' },
  { name: 'vote', args: 'question: this | that', hint: 'The hive votes on its suggestions, or on your own choices', where: 'hive' },
  { name: 'submit', args: 'number', hint: 'Send the suggestion that is picked, or the one with that number', where: 'hive' },
];

/** What the model is told when it picks and runs the tools itself (NEUROCLAW_AGENT_TOOLS). */
export function pickedToolsNote(ids: string[]): string {
  const names = ids.map(id => (id.startsWith('plugin:') ? `use_plugin with the plugin "${id.slice(7)}"` : id.slice(5)));
  return `\n\n[The person picked ${ids.length === 1 ? 'this tool' : 'these tools'} for this message. Use ${ids.length === 1 ? 'it' : 'them'} before you answer: ${names.join('; ')}]`;
}

/**
 * The page side. It never uses a backslash that is not doubled or a template placeholder: it is placed inside the page's
 * own template string.
 *
 * toggle(sign, item) adds or removes one without the list (collab-panel.ts), has(sign, item) says whether it waits.
 * ncContext.install({ input, area, chatId, send, say, can, modelOff }) puts the list and the tray in place. can(where) says whether
 * a command works in the chat on screen, modelOff() whether Kimi is off. press(sign) opens a list as if the sign was typed.
 * pending() says what waits, take() hands it over and empties the tray: { context: [...], tools: [...] }.
 */
export const CONTEXT_CLIENT_JS = `
var ncContext = (function () {
  var MAX = { '@': ${CONTEXT_MAX}, '+': ${TOOLS_MAX} };
  var KIND = { file: 'File', wiki: 'Wiki', chat: 'Chat', message: 'Message', studio: 'Studio' };
  var GROUP = { file: 'Files', wiki: 'Wiki pages', chat: 'Earlier chats', message: 'Messages', studio: 'Your Studio' };
  // @ or + at the start of a word, then what is typed after it. "me@home", "C++" and "2 + 2" are ordinary text.
  var COMMANDS = ${JSON.stringify(slashCommands())};
  // A command is only read at the start of a message, so "and/or" and "/home/me" open nothing.
  var COMMAND = new RegExp('^\\\\s*/([a-z-]*)$', 'i');
  var LABEL = { '@': 'Add context', '+': 'Pick a tool', '/': 'Pick a command' };
  var TOKEN = new RegExp('(^|\\\\s)([@+])((?:[^\\\\s@+0-9][^@+\\\\n]{0,40})?)$');
  var picked = { '@': [], '+': [] };
  var o, box, tray, items = [], at = -1, open = null, shut = null, timer = 0, asked = 0, waiting = false, enter = false;

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function token() {
    if (o.input.selectionStart !== o.input.selectionEnd) return null;
    var head = o.input.value.slice(0, o.input.selectionStart), after = o.input.value.charAt(head.length), c = COMMAND.exec(head), m = TOKEN.exec(head);
    if (c) return after.trim() ? null : { sign: '/', q: c[1].toLowerCase(), from: head.length - c[1].length - 1, to: head.length };
    return m ? { sign: m[2], q: m[3], from: head.length - m[3].length - 1, to: head.length } : null;
  }
  function close() {
    clearTimeout(timer); asked++; waiting = enter = false; open = null; items = []; at = -1;
    box.hidden = true; box.textContent = '';
    o.input.setAttribute('aria-expanded', 'false'); o.input.removeAttribute('aria-activedescendant');
  }
  function mark(i, scroll) {
    at = i;
    box.querySelectorAll('[role=option]').forEach(function (r, n) {
      r.setAttribute('aria-selected', String(n === i));
      if (n === i && scroll) r.scrollIntoView({ block: 'nearest' });
    });
    if (i >= 0) o.input.setAttribute('aria-activedescendant', 'nc-ctx-' + i); else o.input.removeAttribute('aria-activedescendant');
  }
  function place() {
    var r = o.input.getBoundingClientRect(), wide = Math.min(460, window.innerWidth - 24);
    box.style.width = wide + 'px';
    box.style.left = Math.max(12, Math.min(r.left, window.innerWidth - wide - 12)) + 'px';
    box.style.bottom = (window.innerHeight - r.top + 8) + 'px';
    box.style.maxHeight = Math.max(120, Math.min(360, r.top - 20)) + 'px';
  }
  function draw() {
    box.textContent = '';
    if (!items.length && open.q) { box.hidden = true; o.input.setAttribute('aria-expanded', 'false'); mark(-1); return; }
    box.setAttribute('aria-label', LABEL[open.sign]);
    if (!items.length) box.appendChild(el('div', 'nc-ctx-group', open.sign === '@' ? 'Nothing to add yet' : 'No tools are switched on'));
    var group = null;
    items.forEach(function (it, i) {
      var g = open.sign === '+' ? 'Tools for this message' : open.sign === '/' ? 'Commands' + (o.modelOff() ? '. All but /stop need Kimi, which is off' : '') : GROUP[it.kind];
      if (g !== group) { group = g; box.appendChild(el('div', 'nc-ctx-group', g)); }
      var row = el('div', 'nc-ctx-row');
      row.id = 'nc-ctx-' + i; row.setAttribute('role', 'option');
      row.appendChild(el('span', 'nc-ctx-name', it.label));
      if (it.hint && it.hint !== it.label) row.appendChild(el('span', 'nc-ctx-hint', it.hint));
      row.addEventListener('click', function () { pick(i); });
      box.appendChild(row);
    });
    box.hidden = false; box.scrollTop = 0; place();
    o.input.setAttribute('aria-expanded', 'true');
    // Enter picks only when it is plain that a name is being typed. After a bare sign or a space it still sends.
    // Nor does it pick a command that is typed out and ready to go: "/stop" and Enter stops.
    var ready = open.sign === '/' && items.some(function (it) { return it.name === open.q && !it.needsWords; });
    mark(items.length && open.q && open.q.indexOf(' ') < 0 && !ready ? 0 : -1);
  }
  function commands(q) {
    return COMMANDS.filter(function (c) { return c.name.indexOf(q) === 0 && o.can(c.where); }).map(function (c) {
      return { id: c.name, name: c.name, needsWords: c.needsWords, label: '/' + c.name + (c.args ? ' ' + c.args : ''), hint: c.hint };
    });
  }
  async function look() {
    var t = open, mine = ++asked, got = [];
    try {
      var r = await fetch((t.sign === '@' ? '/api/chat/context?chat=' + encodeURIComponent(o.chatId() || '') + '&q=' : '/api/chat/tools?q=') + encodeURIComponent(t.q));
      if (r.ok) got = (await r.json()).items || [];
    } catch (e) { /* no server: nothing to pick */ }
    if (mine !== asked) return;
    var sent = enter; waiting = enter = false;
    items = got.filter(function (it) { return !has(t.sign, it); });
    draw();
    if (sent) { if (at >= 0) pick(at); else { close(); o.send(); } }
  }
  function has(sign, it) { return picked[sign].some(function (p) { return p.id === it.id && p.kind === it.kind; }); }
  function refresh() {
    var t = token();
    if (!t) { shut = null; if (open) close(); return; }
    if (shut === t.sign + t.from) return;
    if (open && open.sign === t.sign && open.from === t.from && open.q === t.q) { open.to = t.to; return; }
    clearTimeout(timer);
    open = t;
    // The commands are here already, so there is nothing to wait for.
    if (t.sign === '/') { asked++; waiting = enter = false; items = commands(t.q); if (items.length || !t.q) draw(); else close(); return; }
    waiting = true; timer = setTimeout(look, 90);
  }
  function room(sign) {
    if (picked[sign].length < MAX[sign]) return true;
    o.say('At most ' + MAX[sign] + (sign === '@' ? ' things' : ' tools') + ' go with one message.');
    return false;
  }
  function toggle(sign, it) {
    if (has(sign, it)) picked[sign] = picked[sign].filter(function (p) { return p.id !== it.id || p.kind !== it.kind; });
    else if (room(sign)) picked[sign].push(it);
    chips();
  }
  function pick(i) {
    var it = items[i], t = token() || open;
    if (!it || !t) return;
    if (t.sign === '/') {
      var rest = o.input.value.slice(t.to), head = o.input.value.slice(0, t.from) + '/' + it.name + ' ';
      o.input.value = head + rest.replace(/^ /, '');
      o.input.setSelectionRange(head.length, head.length);
      close();
      o.input.focus();
      o.input.dispatchEvent(new Event('input'));
      return;
    }
    if (!room(t.sign)) return;
    picked[t.sign].push(it);
    var v = o.input.value;
    o.input.value = v.slice(0, t.from) + v.slice(t.to);
    o.input.setSelectionRange(t.from, t.from);
    close(); chips();
    o.input.focus();
    o.input.dispatchEvent(new Event('input'));
  }
  function chips() {
    tray.textContent = '';
    ['@', '+'].forEach(function (sign) {
      picked[sign].forEach(function (it) {
        var chip = el('span', 'upload-chip'), name = (sign === '@' ? KIND[it.kind] : 'Tool') + ': ' + it.label;
        chip.appendChild(el('span', 'nc-ctx-chip', name));
        var x = el('button', '', '\\u00d7');
        x.type = 'button'; x.setAttribute('aria-label', 'Remove ' + name);
        x.onclick = function () { picked[sign] = picked[sign].filter(function (p) { return p !== it; }); chips(); o.input.focus(); };
        chip.appendChild(x); tray.appendChild(chip);
      });
    });
    tray.hidden = !tray.firstChild;
    if (window.ncCollab) ncCollab.draw();
  }
  function keys(e) {
    if (!open || e.isComposing) return;
    var stop = function () { e.preventDefault(); e.stopImmediatePropagation(); };
    if (e.key === 'Escape') { shut = open.sign + open.from; close(); stop(); return; }
    // Typed faster than the list came: Enter waits for it.
    if (e.key === 'Enter' && !e.shiftKey && waiting && open.q && open.q.indexOf(' ') < 0) { enter = true; stop(); return; }
    if (box.hidden || !items.length) return;
    if (e.key === 'ArrowDown') { mark((at + 1) % items.length, true); stop(); }
    else if (e.key === 'ArrowUp') { mark(at <= 0 ? items.length - 1 : at - 1, true); stop(); }
    else if (e.key === 'Tab' && !e.shiftKey) { pick(at < 0 ? 0 : at); stop(); }
    else if (e.key === 'Enter' && !e.shiftKey && at >= 0) { pick(at); stop(); }
  }
  /** Context and Tools behind the plus button (chat-plus.ts): the sign goes in at the caret, as if typed. */
  function press(sign) {
    var i = o.input, a = i.selectionStart, head = i.value.slice(0, a);
    var t = token();
    if (t && t.sign === sign && !t.q) { i.focus(); shut = null; open = null; refresh(); return; }
    var add = (head && !/[ ]$/.test(head) && head.slice(-1) !== String.fromCharCode(10) ? ' ' : '') + sign;
    i.value = head + add + i.value.slice(i.selectionEnd);
    i.setSelectionRange(a + add.length, a + add.length);
    i.focus();
    i.dispatchEvent(new Event('input'));
  }
  function install(opts) {
    o = opts;
    box = el('div'); box.id = 'nc-ctx'; box.hidden = true; box.setAttribute('role', 'listbox');
    // The keyboard of a phone stays up: the box keeps the focus while the list is tapped.
    box.addEventListener('mousedown', function (e) { e.preventDefault(); });
    document.body.appendChild(box);
    tray = el('div'); tray.id = 'nc-ctx-tray'; tray.hidden = true; tray.setAttribute('aria-live', 'polite');
    o.area.parentNode.insertBefore(tray, o.area);
    o.input.setAttribute('aria-controls', 'nc-ctx'); o.input.setAttribute('aria-autocomplete', 'list'); o.input.setAttribute('aria-expanded', 'false');
    o.input.setAttribute('role', 'combobox');
    o.input.addEventListener('keydown', keys, true);
    o.input.addEventListener('input', refresh);
    o.input.addEventListener('click', refresh);
    o.input.addEventListener('keyup', function (e) { if (/^(Arrow(Left|Right)|Home|End)$/.test(e.key)) refresh(); });
    o.input.addEventListener('blur', function () { if (open) close(); });
    window.addEventListener('resize', function () { if (!box.hidden) place(); });
  }
  function take() { var t = { context: picked['@'], tools: picked['+'] }; picked = { '@': [], '+': [] }; chips(); if (open) close(); return t; }
  function line(e) {
    var parts = [];
    if (e.context && e.context.length) parts.push('With: ' + e.context.map(function (c) { return c.label; }).join(', '));
    if (e.tools && e.tools.length) parts.push('Tools: ' + e.tools.map(function (t) { return t.label; }).join(', '));
    return parts.join(' · ');
  }
  return { install: install, press: press, take: take, line: line, toggle: toggle, has: has, pending: function () { return { context: picked['@'].length, tools: picked['+'].length }; } };
})();
`;

export const CONTEXT_CSS = `
  #nc-ctx-tray {
    position: relative; z-index: 1;
    display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
    padding: 8px 24px 0;
    background: rgba(20, 23, 28, 0.4);
    backdrop-filter: blur(30px);
    font-size: 12px;
  }
  #nc-ctx-tray[hidden], #nc-ctx[hidden] { display: none; }
  .nc-ctx-chip { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 260px; }
  #nc-ctx {
    position: fixed; z-index: 60; box-sizing: border-box; overflow-y: auto; padding: 8px;
    background: rgba(20, 20, 20, 0.94); color: var(--text);
    border: 1px solid var(--border); border-radius: 24px;
    backdrop-filter: blur(26px) saturate(1.5);
    box-shadow: 0 18px 60px rgba(0,0,0,0.5), 0 0 24px rgba(185,185,185,0.12), inset 0 1px 0 rgba(255,255,255,0.12);
  }
  .nc-ctx-group { padding: 8px 14px 4px; font-size: 12px; opacity: 0.62; }
  .nc-ctx-row {
    display: flex; flex-direction: column; justify-content: center; gap: 2px;
    min-height: 44px; box-sizing: border-box; padding: 6px 14px; border-radius: 18px; cursor: pointer; font-size: 14px;
  }
  .nc-ctx-row:hover { background: rgba(240,240,240,0.07); }
  .nc-ctx-row[aria-selected=true] { background: rgba(185,185,185,0.24); }
  .nc-ctx-name, .nc-ctx-hint { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nc-ctx-hint { font-size: 12px; opacity: 0.62; }
  @media (max-width: 600px) { #nc-ctx-tray { padding: 8px 16px 0; } }
`;
