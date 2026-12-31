/**
 * The Terminal page (owner, 2026-12-29): the screen (interface/terminal-screen.ts), real shells
 * (terminal-sessions.ts), who may use them, and the page in a real browser when there is one.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import http from 'node:http';
import { Browser } from './browser.mjs';
import { api, browserSkip, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

ensureBuilt();
const { TerminalScreen } = await import(dist('interface/terminal-screen.js'));
const { MAX_TERMINALS, TerminalSessions, shellEnv } = await import(dist('interface/terminal-sessions.js'));

const E = '\x1b';
const screen = (cols, rows, ...text) => { const said = []; const s = new TerminalScreen(cols, rows, (t) => said.push(t)); s.said = said; for (const t of text) s.write(t); return s; };
const key = (k, mods = {}, app = false) => TerminalScreen.key({ key: k, ctrlKey: !!mods.ctrl, altKey: !!mods.alt, shiftKey: !!mods.shift, metaKey: false }, app);

// ── the screen ──

test('text wraps, scrolls into history, and the cursor moves', () => {
  const s = screen(5, 3, 'hello', '!', '\r\nb\r\nc\r\nd');
  assert.equal(s.text(), 'b\nc\nd');
  assert.deepEqual(s.back.map((r) => r.ch.join('').trimEnd()), ['hello', '!']);
  assert.equal(screen(10, 3, 'abc', `${E}[1;2HX`, `${E}[3G${E}[K`).text(), 'aX');
  assert.equal(screen(10, 2, 'abcdef', `${E}[1;2H${E}[2P`, `${E}[1@-`).text(), 'a-def');
  assert.equal(screen(20, 2, 'a\tb', `${E}[Zc`).text(), 'a       c');
  assert.equal(screen(10, 2, '=', `${E}[4b`).text(), '=====');
});

test('sequences cut anywhere, and ones it does not know, never show', () => {
  const all = `a${E}[31mb${E}]0;my title\x07c${E}(0q${E}(Bd${E}P+q544e${E}\\e${E}[?2026h${E}[>4;2m${E}[2 q${E}#8f${E}]8;;http://x${E}\\g${E}]8;;${E}\\`;
  const s = screen(20, 2);
  for (const c of all) s.write(c);
  assert.equal(s.text(), 'abc─defg');
  assert.equal(s.title, 'my title');
  assert.equal(s.rows[0].st[1].fg, 1);
});

test('margins, inserting and deleting lines', () => {
  const five = '1\r\n2\r\n3\r\n4\r\n5';
  assert.equal(screen(5, 5, five, `${E}[2;4r${E}[4;1H\n`).text(), '1\n3\n4\n\n5');
  assert.equal(screen(5, 5, five, `${E}[2;4r${E}[2;1H${E}M`).text(), '1\n\n2\n3\n5');
  assert.equal(screen(5, 5, five, `${E}[2;1H${E}[2M`).text(), '1\n4\n5');
  assert.equal(screen(5, 5, five, `${E}[2;1H${E}[L`).text(), '1\n\n2\n3\n4');
  assert.equal(screen(5, 5, five, `${E}[2;4r${E}[4;1H\n`).back.length, 0, 'only what leaves the top of the screen is history');
});

test('the second screen gives the first one back', () => {
  const s = screen(10, 3, 'shell$ ', `${E}[?1049h${E}[Hvim`, `${E}[?25l`);
  assert.deepEqual([s.text(), s.alt, s.cursorShown], ['vim', true, false]);
  s.resize(12, 4);
  s.write(`${E}[?1049l${E}[?25hls`);
  assert.deepEqual([s.text(), s.alt, s.cursorShown, s.back.length], ['shell$ ls', false, true, 0]);
});

test('colours', () => {
  const st = (seq) => screen(5, 1, `${E}[${seq}mx`).rows[0].st[0];
  assert.equal(st('38;5;200').fg, 200);
  assert.equal(st('48;2;1;2;3').bg, 0x1010203);
  assert.equal(st('38:2::1:2:3').fg, 0x1010203);
  assert.equal(st('38:2:1:2:3').fg, 0x1010203);
  assert.deepEqual([st('1;38;5;9;4').bold, st('1;38;5;9;4').under, st('1;38;5;9;4').fg], [true, true, 9]);
  assert.deepEqual([st('97').fg, st('31;0').fg, st('7').flip], [15, -1, true]);
});

test('wide characters, accents and emoji keep the columns right', () => {
  const s = screen(6, 2, '日本e\u0301x');
  assert.deepEqual(s.rows[0].ch, ['日', '', '本', '', 'e\u0301', 'x']);
  s.write(`${E}[1;2H.`);
  assert.deepEqual(s.rows[0].ch.slice(0, 3), [' ', '.', '本'], 'half a wide character does not stay');
  assert.equal(screen(5, 2, 'abcd😀').text(), 'abcd\n😀', 'one that does not fit goes to the next line');
});

test('a new size keeps what is there', () => {
  const s = screen(10, 4, '1\r\n2\r\n3\r\n4');
  s.resize(10, 2);
  assert.deepEqual([s.text(), s.back.length, s.y], ['3\n4', 2, 1]);
  s.resize(10, 4);
  assert.deepEqual([s.text(), s.back.length, s.y], ['1\n2\n3\n4', 0, 3]);
  const top = screen(10, 4, 'x');
  top.resize(4, 2);
  assert.deepEqual([top.text(), top.back.length], ['x', 0], 'empty lines below go first');
});

test('it answers what programs ask', () => {
  assert.deepEqual(screen(10, 5, 'ab\r\ncd', `${E}[6n${E}[5n${E}[c`).said, [`${E}[2;3R`, `${E}[0n`, `${E}[?62;22c`]);
});

test('keys', () => {
  assert.equal(key('ArrowUp'), `${E}[A`);
  assert.equal(key('ArrowUp', {}, true), `${E}OA`);
  assert.equal(key('ArrowLeft', { ctrl: true }), `${E}[1;5D`);
  assert.equal(key('c', { ctrl: true }), '\x03');
  assert.equal(key('[', { ctrl: true }), E);
  assert.equal(key('b', { alt: true }), `${E}b`);
  assert.equal(key('Tab', { shift: true }), `${E}[Z`);
  assert.deepEqual([key('Enter'), key('Backspace'), key('Delete'), key('F5')], ['\r', '\x7f', `${E}[3~`, `${E}[15~`]);
  assert.deepEqual([key('a'), key('é'), key('Shift')], [null, null, null], 'ordinary text comes from the text box');
});

// ── real shells ──

const python = spawnSync('python3', ['--version']).status === 0;
const needsPty = { skip: process.platform === 'win32' ? 'Linux only' : python ? false : 'no python3' };
/** Reads until the screen shows `want`. */
async function until(t, id, want, s = screen(80, 24), from = 0) {
  const end = Date.now() + 10_000;
  while (Date.now() < end) {
    const r = await t.read(id, from, 500);
    s.write(r.data.toString('utf8')); from = r.next;
    if (want.test(s.text())) return { s, from };
    if (r.ended) break;
  }
  throw new Error(`never saw ${want}: ${s.text()}`);
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function gone(pid) { for (let i = 0; i < 80 && alive(pid); i++) await new Promise((r) => setTimeout(r, 50)); return !alive(pid); }

test('a real shell: a terminal, its size, Ctrl+C, its end, and nothing left behind', needsPty, async () => {
  const t = new TerminalSessions(['/bin/sh']);
  try {
    const { id } = t.open(70, 20);
    t.write(id, Buffer.from('echo $(tty); stty size; echo pid=$$\r'));
    let { s, from } = await until(t, id, /pid=\d+/);
    assert.match(s.text(), /\/dev\/pts\/\d+\n20 70\n/);
    const pid = Number(/pid=(\d+)/.exec(s.text())[1]);
    t.resize(id, 100, 30);
    t.write(id, Buffer.from('stty size; sleep 60; echo code=$?\r'));
    ({ s, from } = await until(t, id, /30 100/, s, from));
    await new Promise((r) => setTimeout(r, 200));
    t.write(id, Buffer.from('\x03'));
    t.write(id, Buffer.from('echo still here\r'));
    ({ s, from } = await until(t, id, /[#$] still here/, s, from));
    t.close(id);
    assert.ok(await gone(pid), 'closing ends the shell');
    await assert.rejects(t.read(id, 0), /closed/);

    const b = t.open();
    t.write(b.id, Buffer.from('exit 3\r'));
    let r = await t.read(b.id, 0, 5000);
    while (!r.ended) r = await t.read(b.id, r.next, 5000);
    assert.equal(r.exitCode, 3);
  } finally { t.closeAll(); }
});

test('a big paste arrives whole, and old output goes first when there is too much', needsPty, async () => {
  const t = new TerminalSessions(['/bin/sh']);
  try {
    const { id } = t.open();
    t.write(id, Buffer.from('stty -echo raw; head -c 300000 | sha256sum; stty sane; echo do""ne\r'));
    await new Promise((r) => setTimeout(r, 400));
    t.write(id, Buffer.alloc(300000, 'abcdefg'));
    const { s } = await until(t, id, /done/);
    assert.match(s.text(), new RegExp(spawnSync('sha256sum', { input: Buffer.alloc(300000, 'abcdefg') }).stdout.toString().slice(0, 64)));
    t.write(id, Buffer.from('seq 1 400000; echo end-$((1+1))\r'));
    let r = await t.read(id, 0, 1000);
    for (let i = 0; i < 100 && !r.data.includes('end-2'); i++) r = await t.read(id, 0, 0).then(async (x) => { await new Promise((ok) => setTimeout(ok, 100)); return x; });
    assert.ok(r.data.includes('end-2'));
    assert.ok(r.from > 0 && r.data.length < 1.3 * 1024 * 1024, String(r.data.length));
    assert.match(r.data.subarray(0, 40).toString(), /^\d+\r+\n/, 'starts on a whole line');
  } finally { t.closeAll(); }
});

test('there is a most, no Python says so, and the shell does not get NeuroClaw\'s settings', needsPty, async () => {
  const t = new TerminalSessions(['/bin/sh']);
  try {
    for (let i = 0; i < MAX_TERMINALS; i++) t.open();
    assert.throws(() => t.open(), /Close one first/);
  } finally { t.closeAll(); }
  const none = new TerminalSessions(['/bin/sh'], 'no-such-python');
  const r = await none.read(none.open().id, 0, 5000);
  assert.match(r.data.toString(), /needs Python 3/);
  assert.deepEqual(shellEnv({ HOME: '/h', NEUROCLAW_WEB_PASSWORD: 'x', npm_config_prefix: 'y', TERM: 'dumb' }), { HOME: '/h', TERM: 'xterm-256color', COLORTERM: 'truecolor' });
});

// ── the app ──

const skip = needsPty.skip || browserSkip();
let srv, browser, dataDir;
before(async () => {
  dataDir = tempDir('nc-term-');
  srv = await startServer({ dataDir, env: { CORONA_DATA_DIR: dataDir, NEUROCLAW_SETTINGS_FILE: `${dataDir}/settings.json`, SHELL: '/bin/sh', PS1: 'ready> ' } });
  if (!skip) browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); if (dataDir) removeDir(dataDir); });
const post = (body) => api(srv.url, '/api/terminal', { method: 'POST', body });

test('off until turned on, and only for this computer\'s own address', needsPty, async () => {
  assert.deepEqual((await api(srv.url, '/api/terminal')).json, { on: false, terminals: [] });
  const no = await post({ action: 'open' });
  assert.equal(no.status, 400);
  assert.match(no.json.error, /off/);
  assert.equal((await post({ action: 'on' })).json.on, true);
  const { json } = await post({ action: 'open', cols: 60, rows: 10 });
  assert.equal(json.terminal.cols, 60);

  // A web page elsewhere that points its own name at this computer.
  const { port } = new URL(srv.url);
  const status = await new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port, path: '/api/terminal', headers: { Host: `evil.example:${port}` } }, (r) => { r.resume(); resolve(r.statusCode); }).on('error', reject));
  assert.equal(status, 403);
  // A form on another page cannot send JSON.
  assert.ok((await fetch(`${srv.url}/api/terminal`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{"action":"off"}' })).status >= 400);

  const off = await post({ action: 'off' });
  assert.deepEqual(off.json, { on: false, terminals: [] }, 'turning off closes the shells');
});

test('the page: turn on, type, colours, a second one, opened again, and off', { skip }, async () => {
  const pg = await browser.newPage();
  await pg.emulate({ width: 1200, height: 760, mobile: false, scale: 1 });
  await pg.goto(srv.url + '/terminal');
  await pg.waitFor(`!document.getElementById('off').hidden`);
  await pg.click('#turnon');
  const shows = (re) => pg.waitFor(`${re}.test(document.getElementById('view').innerText)`);
  await shows(/ready>/);
  const type = async (text) => {
    await pg.eval(`document.getElementById('keys').focus(); true`);
    await pg.s.send('Input.insertText', { text });
    await pg.s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await pg.s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  };
  await type(`printf '\\033[31m<b>re%s</b>\\033[0m\\n' d`);
  await pg.waitFor(`[...document.querySelectorAll('#live span')].some((s) => s.textContent === '<b>red</b>' && s.style.color === 'rgb(255, 154, 168)')`);
  await type('seq 1 200; stty size');
  await shows(/\n200\n/);
  assert.equal(await pg.eval(`document.querySelectorAll('#back .row').length > 150`), true, 'lines above can be scrolled to');
  const [rows, cols] = (await pg.waitFor(`(/\\n(\\d+ \\d+)\\n/.exec(document.getElementById('view').innerText) || [])[1]`)).split(' ').map(Number);
  assert.ok(rows > 20 && cols > 100, `${rows} ${cols}`);
  assert.equal(await pg.eval(`document.getElementById('live').children.length`), rows, 'the shell and the page agree on the size');

  await pg.click('#new');
  await pg.waitFor(`document.querySelectorAll('#tabs .nc-btn').length === 3 && !/200/.test(document.getElementById('view').innerText)`);
  await pg.goto(srv.url + '/terminal');
  await pg.waitFor(`document.querySelectorAll('#tabs .nc-btn').length === 3`);
  await pg.click('#tabs .nc-btn');
  await shows(/<b>red<\/b>[\s\S]*\n200\n/);
  await type('exit');
  await shows(/\[ended\]/);
  await pg.click('#close');
  await pg.waitFor(`document.querySelectorAll('#tabs .nc-btn').length === 2`);
  await pg.click('#close');
  assert.equal(await pg.eval(`document.querySelectorAll('#tabs .nc-btn').length`), 2, 'one that is running asks first');
  await pg.click('#turnoff'); await pg.click('#turnoff');
  await pg.waitFor(`!document.getElementById('off').hidden`);
  assert.deepEqual(pg.errors, []);
});
