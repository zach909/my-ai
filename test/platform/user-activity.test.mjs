/**
 * "What you are doing", shared with the AI: off until switched on, told in words with each message, and never what is typed
 * or a command's private words. The desktop part uses a stand-in Xvfb display with xterm on it.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { dist, ensureBuilt, startServer, tempDir, removeDir } from './helpers.mjs';

ensureBuilt();
const { AWAY_MS, commandWords, UserActivity } = await import(dist('models && skills/core/user-activity.js'));
const { X11 } = await import(dist('models && skills/core/desktop/x11.js'));
const noScreen = ['Xvfb', 'xterm'].every((p) => spawnSync('sh', ['-c', `command -v ${p}`]).status === 0) ? false : 'Xvfb and xterm are not installed';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what) { for (let i = 0; i < 120; i++) { if (await fn()) return; await sleep(100); } assert.fail(`never happened: ${what}`); }

test('a command is told by name, never with its private words', () => {
  const says = {
    'git push https://zach:hunter2@example.com/x': 'git push',
    'git -c http.extraHeader=hunter2 push': 'git',
    'mysql -phunter2': 'mysql',
    '/usr/bin/python3 /home/zach/secret/train.py --key hunter2': 'python3 train.py',
    'python3 -c print(1)': 'python3',
    'npm run dev -- hunter2': 'npm run dev',
    'sudo apt install hunter2': 'sudo apt install',
    'sudo -u hunter2 ls': 'sudo',
    'bash ./deploy.sh hunter2': 'bash deploy.sh',
    'curl https://hunter2.example.com': 'curl',
    'git hunter2@x': 'git',
  };
  for (const [line, words] of Object.entries(says)) assert.equal(commandWords(line.split(' ')), words, line);
  assert.equal(commandWords(['npm install https://hunter2@example.com']), 'npm install', 'npm writes its line as one word');
  for (const shell of [['-bash'], ['/bin/zsh', '-i'], ['bash', '-c', 'echo hunter2'], ['']]) assert.equal(commandWords(shell), '');
});

function made() {
  const s = { now: 1e6, events: [], look: { window: null, idleMs: 0, commands: [] } };
  s.a = new UserActivity(async () => s.look, (e) => s.events.push(e), () => s.now);
  s.go = async (ms, change = {}) => { for (let t = 0; t < ms; t += 2000) { s.now += 2000; Object.assign(s.look, change); if (change.idleMs === undefined && s.idling) s.look.idleMs += 2000; await s.a.tick(); } };
  return s;
}

test('the app in use, the time in each, and what was used before the chat', async () => {
  const s = made();
  await s.go(60_000, { window: { app: 'Firefox', title: 'Bread recipes' } });
  assert.match(s.a.about(0), /^Activity: in Firefox \("Bread recipes"\) now; time in each since the last message: Firefox 58 s\.$/);
  await s.go(30_000, { window: { app: 'Writer', title: 'List' } });
  await s.go(10_000, { window: { app: 'NeuroClaw', title: 'NeuroClaw' } });
  assert.match(s.a.about(0), /before this chat in Writer \("List"\); time in each since the last message: Firefox 58 s, Writer 28 s/);
  assert.doesNotMatch(s.a.about(s.now), /time in each/, 'each message hears only what came after the last one');
  assert.deepEqual(s.events, ['Activity: went to Writer ("List")']);
});

test('private windows and password managers are told without their title', async () => {
  const s = made();
  await s.go(4000, { window: { app: 'firefox', title: 'My secret page — Mozilla Firefox Private Browsing' } });
  assert.match(s.a.about(0), /in firefox \("a private window"\) now/);
  await s.go(4000, { window: { app: 'KeePassXC', title: 'bank.kdbx' } });
  assert.match(s.a.about(0), /in KeePassXC now/);
  assert.doesNotMatch(s.a.about(0) + s.events.join(), /secret page|bank/);
});

test('away and back; the time away is not time in the app', async () => {
  const s = made();
  await s.go(20_000, { window: { app: 'Writer', title: 'List' } });
  s.idling = true;
  await s.go(AWAY_MS + 60_000);
  assert.match(s.a.about(0), /no mouse or keyboard for 3 min/);
  s.idling = false;
  await s.go(6000, { idleMs: 0 });
  assert.match(s.a.about(0), /away for 3 min, back 4 s ago/);
  assert.doesNotMatch(s.a.about(s.now), /away/);
  assert.deepEqual(s.events.map((e) => e.replace(/[\d.]+ \w+/, 'N')), ['Activity: no mouse or keyboard for N', 'Activity: back after N away']);
});

test('commands: running, ended, and forgotten with the next message; a desktop that shows nothing says so', async () => {
  const s = made();
  await s.go(2000);
  await s.go(10_000, { commands: [{ key: '1:1', what: 'npm run dev' }, { key: '2:1', what: 'git pull' }] });
  await s.go(2000, { commands: [{ key: '1:1', what: 'npm run dev' }], trouble: 'no bus' });
  assert.match(s.a.about(0), /window in use cannot be seen here \(no bus\).*in a terminal: npm run dev \(running for 10 s\), git pull \(ended 0 s ago\)/);
  assert.doesNotMatch(s.a.about(s.now), /git pull/);
});

let desk, term, srv, dir, DISPLAY;
before(async () => {
  if (noScreen) return;
  desk = spawn('Xvfb', ['-displayfd', '3', '-screen', '0', '800x600x24', '-nolisten', 'tcp', '-noreset'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe'] });
  DISPLAY = await new Promise((r) => desk.stdio[3].once('data', (b) => r(`:${String(b).trim()}`)));
  // A shell that starts a command, the way a person's terminal does.
  term = spawn('xterm', ['-T', 'My shopping list', '-e', 'bash', '-ic', 'tail -f /dev/null --pid=1 hunter2; true'], { env: { ...process.env, DISPLAY }, stdio: 'ignore' });
  dir = tempDir('nc-activity-');
  srv = await startServer({ dataDir: dir, env: { DISPLAY, WAYLAND_DISPLAY: '' } });
});
after(async () => { await srv?.stop(); term?.kill(); desk?.kill(); if (dir) removeDir(dir); });
const post = (p, body = {}) => fetch(srv.url + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const share = async () => (await fetch(srv.url + '/api/share')).json();

test('through the running app: nothing until switched on, then the real window, idle time and command; gone when stopped', { skip: noScreen }, async () => {
  assert.equal((await share()).devices.activity.on, false);
  assert.equal((await share()).aiGets, '');
  let win;
  await until(async () => (win = await X11.with(async (x) => (await x.listWindows()).find((w) => w.title === 'My shopping list'), DISPLAY)), 'the terminal is open');
  // There is no window manager here to say which window is in front, so the test says it the way one does.
  const named = Buffer.alloc(4); named.writeUInt32LE(parseInt(win.id, 16));
  await X11.with(async (x) => { await x.setProperty(x.root, '_NET_ACTIVE_WINDOW', 'WINDOW', named, 32); await x.sync(); }, DISPLAY);
  const a = await X11.with((x) => x.idleMs(), DISPLAY);
  await sleep(300);
  const b = await X11.with((x) => x.idleMs(), DISPLAY);
  assert.ok(b - a >= 250 && b - a < 3000, `the idle time counts up (${a} to ${b})`);
  await X11.with(async (x) => { await x.movePointer(50, 60); await x.sync(); }, DISPLAY);
  assert.ok(await X11.with((x) => x.idleMs(), DISPLAY) < 250, 'and starts again when the mouse moves');

  const r = await post('/api/share/start', { device: 'activity' });
  assert.equal(r.status, 200, await r.clone().text());
  await until(async () => /in XTerm \("My shopping list"\) now.*in a terminal: tail \(running for/.test((await share()).aiGets), 'the AI would be told it');
  assert.doesNotMatch((await share()).aiGets, /hunter2|dev\/null/);
  assert.match((await share()).aiGets, /never what they type/);
  await post('/api/share/stop', { device: 'activity' });
  assert.equal((await share()).aiGets, '');
});

test('Computer access can forbid it', { skip: noScreen }, async () => {
  const cap = await post('/api/access/capability', { capability: 'user.observe', level: null });
  const r = await post('/api/share/start', { device: 'activity' });
  assert.equal(cap.status, 200, await cap.text());
  assert.equal(r.status, 400);
  assert.equal((await share()).devices.activity.on, false);
});
