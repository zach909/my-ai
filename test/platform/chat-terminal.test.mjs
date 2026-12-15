/**
 * The terminal chat (interface/chat-terminal.ts): the parts that need no terminal. Needs `node scripts/build-backend.mjs`.
 *
 * Pinned: command parsing (and //text sending a message), the line editor's keys, the prompt line keeping the cursor in
 * view, wrapping and row counting with wide characters, reply formatting (code, bullets, diff), the session's send /
 * retry history, saved chats through a store, /open and /search, /fix, and the piped mode answering one line at a time.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';

const ct = await import('../../dist/interface/chat-terminal.js');
const { stripAnsi } = await import('../../dist/interface/workbench/tui.js');
const off = { on: false };

test('slash commands parse, with aliases; //text is a message', () => {
  assert.deepEqual(ct.parseSlash('/open 2'), { name: 'open', arg: '2' });
  assert.deepEqual(ct.parseSlash('/exit'), { name: 'quit', arg: '' });
  assert.deepEqual(ct.parseSlash('/history'), { name: 'chats', arg: '' });
  assert.equal(ct.parseSlash('hello'), null);
  assert.equal(ct.parseSlash('//etc/hosts is a file'), null);
  assert.deepEqual(ct.completeSlash('/se'), ['search']);
  assert.ok(ct.completeSlash('/').length === ct.SLASH.length);
});

test('the line editor: typing, moving, cutting, history, continuation', () => {
  let e = ct.newEditor(['first', 'second']);
  const type = (s) => { for (const ch of s) e = ct.edit(e, { name: 'char', ch }).editor; };
  type('helo');
  e = ct.edit(e, { name: 'left' }).editor;
  type('l');
  assert.equal(e.text, 'hello'); assert.equal(e.cursor, 4);
  e = ct.edit(e, { name: 'end' }).editor; type(' world');
  e = ct.edit(e, { name: 'w', ctrl: true }).editor;
  assert.equal(e.text, 'hello ');
  e = ct.edit(e, { name: 'up' }).editor; assert.equal(e.text, 'second');
  e = ct.edit(e, { name: 'up' }).editor; assert.equal(e.text, 'first');
  e = ct.edit(e, { name: 'down' }).editor; e = ct.edit(e, { name: 'down' }).editor;
  assert.equal(e.text, 'hello ', 'down past the newest gives back what was being typed');
  e = ct.newEditor(); type('a\\');
  const r = ct.edit(e, { name: 'enter' });
  assert.equal(r.action, 'none'); assert.equal(r.editor.text, 'a\n');
  assert.equal(ct.edit(r.editor, { name: 'enter' }).action, 'submit');
  assert.equal(ct.edit(ct.newEditor(), { name: 'd', ctrl: true }).action, 'eof');
  assert.equal(ct.edit(ct.newEditor(), { name: 'c', ctrl: true }).action, 'interrupt');
  e = ct.newEditor(); e = ct.edit(e, { name: 'paste', text: 'x\r\ny\tz\x07' }).editor;
  assert.equal(e.text, 'x\ny  z');
  e = ct.newEditor(); type('a😀'); e = ct.edit(e, { name: 'backspace' }).editor;
  assert.equal(e.text, 'a', 'backspace removes a whole emoji');
});

test('the prompt line scrolls sideways so the cursor stays on screen', () => {
  const e = { ...ct.newEditor(), text: 'x'.repeat(200), cursor: 200 };
  const { line, col } = ct.promptLine(e, 40, off);
  assert.ok(ct.widthOf(line) <= 40, stripAnsi(line));
  assert.ok(col < 40 && col > 2);
  assert.match(stripAnsi(ct.promptLine(ct.newEditor(), 40, off, 'Message NeuroClaw').line), /Message NeuroClaw/);
});

test('wrapping and row counts know wide characters', () => {
  assert.equal(ct.widthOf('ab'), 2);
  assert.equal(ct.widthOf('日本'), 4);
  for (const l of ct.wrap('the quick brown fox jumps over the lazy dog '.repeat(5), 20)) assert.ok(ct.widthOf(l) <= 20, l);
  assert.equal(ct.rowsOf('a'.repeat(80), 80), 1);
  assert.equal(ct.rowsOf('a'.repeat(81), 80), 2);
  assert.equal(ct.rowsOf('a\nb\n', 80), 3);
});

test('replies are formatted: bullets, headings, code kept unwrapped, diff', () => {
  const lines = ct.formatBody('# Title\n- one\n- two\n1. first\n```js\nconst x = 1; // a very long line that goes on and on and on and on and on and on\n```\n```diff\n+added\n-removed\n```', 40, off);
  const plain = lines.map(stripAnsi);
  assert.ok(plain.includes('  Title'));
  assert.ok(plain.includes('  • one'));
  assert.ok(plain.includes('  1. first'));
  assert.ok(plain.some(l => l.startsWith('  const x = 1;') && l.endsWith('…')), 'code is cut, not wrapped');
  assert.ok(plain.includes('  +added') && plain.includes('  -removed'));
  for (const l of plain) assert.ok(ct.widthOf(l) <= 40, l);
  const coloured = ct.formatBody('**bold** and `code`', 40, { on: true }).join('');
  assert.match(coloured, /\x1b\[1mbold/);
  for (const [, r, g, b] of coloured.matchAll(/38;2;(\d+);(\d+);(\d+)m/g)) assert.ok(Number(b) <= Math.max(Number(r), Number(g)) + 10, 'no blue');
});

function memStore() {
  const threads = new Map();
  let n = 0;
  return {
    threads,
    appendMessage(m, source, id) {
      const t = (id && threads.get(id)) || { id: id ?? `t${++n}`, source, title: m.content.slice(0, 80), messages: [], createdAt: Date.now(), updatedAt: 0 };
      t.messages.push(m); t.updatedAt = Date.now() + n; threads.set(t.id, t); return t;
    },
    loadThread: (id) => threads.get(id) ?? null,
    listThreads: () => [...threads.values()],
    search: (q) => [...threads.values()].filter(t => t.messages.some(m => m.content.includes(q))).map(thread => ({ thread, snippet: q })),
  };
}

test('a session sends with the chat so far, saves both sides, and /open carries a chat on', async () => {
  const store = memStore();
  const seen = [];
  const deps = {
    status: () => 'test',
    store,
    async send(message, history, onText) { seen.push(history.map(h => h.content)); onText('par'); onText('tial'); return { text: `echo: ${message}`, texting: { reactions: [], replyTo: null, messages: [], ideas: ['next?'] } }; },
    async correct(o, c) { return `taught ${o} -> ${c}`; },
  };
  const s = new ct.ChatSession(deps);
  const r1 = await s.send('hi', () => undefined);
  assert.equal(r1.text, 'echo: hi');
  await s.send('again', () => undefined);
  assert.deepEqual(seen[1], ['hi', 'echo: hi'], 'the second turn gets the first as history');
  assert.deepEqual(s.ideas, ['next?']);
  const [thread] = store.listThreads();
  assert.equal(thread.messages.length, 4);
  assert.match((await s.command({ name: 'fix', arg: 'better' }, off, 80)).map(stripAnsi).join('\n'), /taught echo: again -> better/);
  await s.command({ name: 'new', arg: '' }, off, 80);
  assert.equal(s.lines.length, 0);
  const listed = (await s.command({ name: 'chats', arg: '' }, off, 80)).map(stripAnsi).join('\n');
  assert.match(listed, /1 .*hi/);
  const opened = (await s.command({ name: 'open', arg: '1' }, off, 80)).map(stripAnsi).join('\n');
  assert.match(opened, /Opened "hi"/);
  assert.equal(s.lines.length, 4); assert.equal(s.threadId, thread.id);
  assert.match((await s.command({ name: 'search', arg: 'again' }, off, 80)).map(stripAnsi).join('\n'), /hi/);
  assert.match((await s.command({ name: 'nope', arg: '' }, off, 80)).map(stripAnsi).join('\n'), /No command \/nope/);
});

test('a stopped reply is left out of the chat and of Chat History', async () => {
  const store = memStore();
  const s = new ct.ChatSession({ status: () => '', store, async send() { return { text: 'unwanted' }; } });
  const r = await s.send('tell me a long story', () => undefined, { cancelled: () => true });
  assert.equal(r.ok, false);
  assert.deepEqual(s.lines.map(l => l.role), ['user']);
  assert.deepEqual(store.listThreads()[0].messages.map(m => m.content), ['tell me a long story']);
});

test('a failing turn is reported, not thrown', async () => {
  const s = new ct.ChatSession({ status: () => '', async send() { throw new Error('boom'); } });
  const r = await s.send('x', () => undefined);
  assert.equal(r.ok, false); assert.match(r.text, /boom/);
});

test('texting: reactions and a quoted reply show above the answer', () => {
  const lines = [{ role: 'user', content: 'I passed my exam', timestamp: 0 }, { role: 'assistant', content: 'Well done', timestamp: 0 }];
  const out = ct.textingLines({ reactions: [{ back: 0, emoji: '🎉' }], replyTo: 0, messages: [], ideas: [] }, lines, off).map(stripAnsi).join('\n');
  assert.match(out, /reacted 🎉 to “I passed my exam”/);
  assert.match(out, /│ I passed my exam/);
});

test('piped input: one plain reply per line, /quit stops', async () => {
  const stdin = new PassThrough(), stdout = new PassThrough();
  let written = '';
  stdout.on('data', (d) => { written += d; });
  const done = ct.runChatTerminal({ status: () => '', async send(m) { return { text: `re: ${m}` }; } }, { stdin, stdout });
  stdin.end('hello\n//slash\n/quit\nnot sent\n');
  assert.equal(await done, 0);
  assert.equal(written, 're: hello\nre: /slash\n');
});

test('SS3 arrows and ~ Home/End are understood', () => {
  assert.equal(ct.normaliseInput('\x1bOA\x1b[1~\x1b[4~'), '\x1b[A\x1b[H\x1b[F');
});
