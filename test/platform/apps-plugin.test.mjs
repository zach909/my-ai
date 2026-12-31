/**
 * The apps plugin: launcher files read as the desktop's menu reads them, command lines without a shell, off until it is
 * switched on, every step held for a yes, and (with Xvfb and xterm here) a real app opened, typed in and closed while a
 * window it did not open stays out of reach.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { api, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

ensureBuilt();
const { appsPluginOn, commandFor, exactly, findApp, installedApps, openTarget, splitExec } = await import(dist('models && skills/core/installed-apps.js'));
const { AppsPlugin } = await import(dist('plugins/apps.js'));
const { AccessManager } = await import(dist('models && skills/core/access-manager.js'));
const { DesktopControl } = await import(dist('models && skills/core/desktop-control.js'));

const have = (cmd) => spawnSync('sh', ['-c', `command -v ${cmd}`]).status === 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 10_000) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await wait(100); } }

const entry = (name, exec, more = '') => `[Desktop Entry]\nType=Application\nName=${name}\nExec=${exec}\n${more}`;
function folder(files) {
  const dir = tempDir('nc-apps-');
  for (const [f, body] of Object.entries(files)) { mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); writeFileSync(path.join(dir, f), body); }
  return dir;
}
const DEF = { id: 'apps', name: 'Apps', type: 'api-connection', capabilities: [] };
const ALL = [['app.launch', 'execute'], ['window.manage', 'interact'], ['keyboard.control', 'interact'], ['mouse.control', 'interact'], ['user.observe', 'observe'], ['system.info', 'observe'], ['process.manage', 'system']]
  .map(([capability, level]) => ({ capability, level }));

test('the list is what the menu shows: hidden, foreign and missing programs left out, the person\'s own file first', () => {
  const mine = folder({ 'calc.desktop': entry('My Calc', 'mycalc') });
  const system = folder({
    'calc.desktop': entry('Calc', 'calc'),
    'org.example.Files.desktop': entry('Files', 'files %U', 'Comment[ca]=Mira fitxers\nComment=Look at files\nActions=new;bad;\n[Desktop Action new]\nName=New Window\nExec=files --new\n'),
    'hidden.desktop': entry('Hidden', 'x', 'NoDisplay=true\n'), 'removed.desktop': entry('Removed', 'x', 'Hidden=true\n'),
    'kde-only.desktop': entry('KDE only', 'x', 'OnlyShowIn=KDE;\n'), 'gone.desktop': entry('Gone', 'x', 'TryExec=/no/such/program\n'),
    'link.desktop': '[Desktop Entry]\nType=Link\nName=Link\nURL=https://example.com\n',
    'sub/deep.desktop': entry('Deep', 'deep'), 'broken.desktop': 'not a launcher',
  });
  try {
    const apps = installedApps([mine, system, '/no/such/folder'], { XDG_CURRENT_DESKTOP: 'GNOME', PATH: '' });
    assert.deepEqual(apps.map((a) => [a.id, a.name]), [['sub-deep', 'Deep'], ['org.example.Files', 'Files'], ['calc', 'My Calc']]);
    assert.equal(apps[1].about, 'Look at files', 'a translation that comes first is not taken for it');
    assert.deepEqual(apps[1].actions, [{ name: 'New Window', exec: 'files --new' }]);
    assert.equal(findApp('org.example.files', apps).name, 'Files');
    assert.equal(exactly('mycalc', apps)[0].name, 'My Calc', 'by its program');
    assert.throws(() => findApp('Photoshop', apps), /No app called/);
    assert.throws(() => findApp('e', apps), /Several apps/, 'never a guess between two');
  } finally { removeDir(mine); removeDir(system); }
});

test('command lines: quotes and placeholders by the standard, and a file name is one word whatever is in it', () => {
  const app = (exec, more = {}) => ({ id: 'a', name: 'My App', about: '', exec, icon: 'pic', file: '/x/a.desktop', terminal: false, actions: [], ...more });
  assert.deepEqual(splitExec('"/opt/My App/run" --a "b \\"c\\" \\$d" e'), ['/opt/My App/run', '--a', 'b "c" $d', 'e']);
  assert.throws(() => splitExec('"open'), /never ends/);
  assert.deepEqual(commandFor(app('run %i --name %c %% %U')), { command: 'run', args: ['--icon', 'pic', '--name', 'My App', '%'] });
  const nasty = '/tmp/a; rm -rf "$HOME" %f.txt';
  assert.deepEqual(commandFor(app('run --file=%f'), undefined, nasty).args, [`--file=${nasty}`]);
  assert.deepEqual(commandFor(app('run %u'), undefined, '/tmp/a b.txt').args, ['file:///tmp/a%20b.txt']);
  assert.deepEqual(commandFor(app('run %u'), undefined, 'https://example.com/x').args, ['https://example.com/x']);
  assert.throws(() => commandFor(app('run %f'), undefined, 'https://example.com/x'), /web addresses/);
  assert.throws(() => commandFor(app('run'), undefined, '/tmp/a'), /does not say it can open files/);
  assert.throws(() => openTarget('--delete-everything'), /whole path/);
  assert.throws(() => openTarget('/no/such/file'), /no file/);
});

test('off unless switched on, by the setting or the variable, and then the plugin does not exist', () => {
  const dir = tempDir();
  try {
    const file = path.join(dir, 'settings.json');
    const env = (x = {}) => ({ NEUROCLAW_SETTINGS_FILE: file, ...x });
    assert.equal(appsPluginOn(env()), false);
    writeFileSync(file, JSON.stringify({ plugins: { apps: true } }));
    assert.equal(appsPluginOn(env()), true);
    assert.equal(appsPluginOn(env({ NEUROCLAW_APPS: 'off' })), false, 'the variable wins');
    const listed = (NEUROCLAW_APPS) => spawnSync(process.execPath, ['--input-type=module', '-e', `const p = await import(${JSON.stringify(dist('plugins/index.js'))}); console.log('apps' in p.pluginExtensions)`], { encoding: 'utf8', env: { ...process.env, CORONA_DATA_DIR: dir, NEUROCLAW_APPS } }).stdout.trim();
    assert.equal(listed('off'), 'false');
    assert.equal(listed('on'), 'true');
  } finally { removeDir(dir); }
});

test('which messages it takes, which ones ask first, and what is refused before anyone is asked', async () => {
  const dir = folder({ 'calc.desktop': entry('Calculator', 'calc'), 'with.desktop': entry('Gone with Wind', 'gww'), 'top.desktop': entry('Top', 'top', 'Terminal=true\n') });
  try {
    const make = (grants) => new AppsPlugin(DEF, { access: new AccessManager(grants), apps: () => installedApps([dir], {}) });
    const p = make(ALL);
    for (const m of ['open Calculator', 'please open the calculator app', 'launch calculator', 'apps open calc', 'close Calculator', 'open Gone with Wind', 'apps type Calculator: 1+1', 'apps click Calculator 10 20', 'apps stop Calculator', 'open Calculator with /etc/hostname']) assert.equal(p.wouldAct(m), true, m);
    for (const m of ['apps', 'apps list', 'apps find calc', 'apps about Calculator', 'apps running', 'list my apps']) { assert.equal(p.wouldAct(m), false, m); assert.ok(await p.onMessage(m), m); }
    for (const m of ['open the garage door', 'open notes.txt', 'close the window', 'hello', 'what is an app', `open Calculator with /${'x'.repeat(700)}`]) { assert.equal(p.wouldAct(m), false, m); assert.equal(await p.onMessage(m), null, m); }
    assert.equal(p.wouldAct('apps open Photoshop'), false);
    assert.match(await p.onMessage('apps open Photoshop'), /No app called "Photoshop"/);
    const none = make([]);
    assert.equal(none.wouldAct('open Calculator'), false, 'nobody is asked to approve what the Access page refuses');
    assert.match(await none.onMessage('open Calculator'), /"app\.launch" is not granted[\s\S]*Settings > Computer access/);
    assert.match(await none.onMessage('apps list'), /system\.info/);
    assert.match(await p.onMessage('close Calculator'), /did not|I have no Calculator open/i);
  } finally { removeDir(dir); }
});

test('a real app: opened, typed in and closed; a window it did not open is left alone', { skip: !(have('Xvfb') && have('xterm')) && 'needs Xvfb and xterm' }, async () => {
  const dir = tempDir('nc-apps-x-'), out = path.join(dir, 'typed.txt');
  const num = 150 + (process.pid % 50), before = { DISPLAY: process.env.DISPLAY, WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY };
  const x = spawn('Xvfb', [`:${num}`, '-screen', '0', '800x600x24', '-nolisten', 'tcp', '-noreset'], { stdio: 'ignore' });
  let theirs;
  try {
    assert.ok(await until(() => existsSync(`/tmp/.X11-unix/X${num}`)));
    process.env.DISPLAY = `:${num}`; delete process.env.WAYLAND_DISPLAY;
    // Named so that nothing but the process tells the two windows apart.
    const script = path.join(dir, 'notes'); writeFileSync(script, `#!/bin/sh\nexec xterm -T Notes -e sh -c 'read line; echo "$line" > "${out}"; sleep 60'\n`); chmodSync(script, 0o755);
    writeFileSync(path.join(dir, 'notes.desktop'), entry('Notes', `"${script}" %f`));
    writeFileSync(path.join(dir, 'quick.desktop'), entry('Quick', 'true'));
    theirs = spawn('xterm', ['-T', 'Notes'], { stdio: 'ignore', detached: true });
    const access = new AccessManager(ALL), control = new DesktopControl(access);
    const p = new AppsPlugin(DEF, { access, control, apps: () => installedApps([dir], process.env) });
    assert.ok(await until(async () => (await control.listWindows().catch(() => [])).length === 1));
    assert.match(await p.onMessage('close Notes'), /I have no Notes open/);
    assert.equal(await p.onMessage('open Notes'), 'Opened Notes.');
    const windows = await until(async () => { const w = await control.listWindows(); return w.length === 2 && w; });
    assert.equal(windows.filter((w) => w.agentOwned).length, 1, 'only the one it opened');
    assert.notEqual(windows.find((w) => w.agentOwned).pid, theirs.pid);
    assert.match(await p.onMessage('apps running'), /^Notes: "Notes" \(window 0x/);
    assert.match(await p.onMessage('apps click Notes 20 20'), /^Clicked Notes at 20, 20/);
    assert.match(await p.onMessage('apps click Notes 5000 20'), /outside window/);
    assert.equal(await p.onMessage('apps type Notes: Hello Zach 42\\n'), 'Typed 14 characters into Notes.');
    assert.ok(await until(() => existsSync(out) && readFileSync(out, 'utf8')));
    assert.equal(readFileSync(out, 'utf8').trim(), 'Hello Zach 42');
    await assert.rejects(control.closeWindow(windows.find((w) => !w.agentOwned).id), /belongs to the user/);
    assert.match(await p.onMessage('apps stop Notes'), /^Ended Notes/);
    assert.equal(await p.onMessage('open Notes'), 'Opened Notes.');
    assert.ok(await until(async () => (await control.listWindows()).length === 2));
    assert.equal(await p.onMessage('close Notes'), 'Closed Notes.');
    assert.equal(theirs.exitCode, null, 'theirs is still running');
    assert.match(await p.onMessage('open Quick'), /ended right away/, 'no claim that it opened');
    assert.match(await p.onMessage('open Quick with /etc/hostname'), /does not say it can open files/);
  } finally {
    for (const [k, v] of Object.entries(before)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    theirs?.kill(); x.kill(); removeDir(dir);
  }
});

test('in the real server: the chat holds "open X" for a yes, and approving it opens the app', async () => {
  const dataDir = tempDir('nc-apps-srv-'), share = tempDir('nc-apps-share-'), mark = path.join(share, 'opened');
  mkdirSync(path.join(share, 'applications'));
  const script = path.join(share, 'marker'); writeFileSync(script, `#!/bin/sh\necho yes > "${mark}"\nsleep 20\n`); chmodSync(script, 0o755);
  writeFileSync(path.join(share, 'applications', 'marker.desktop'), entry('Marker', `"${script}"`));
  // Opening needs a session to exist; this one is never connected to.
  const srv = await startServer({ dataDir, env: { NEUROCLAW_APPS: 'on', XDG_DATA_HOME: share, DISPLAY: ':987', NEUROCLAW_OPEN_MODEL: 'off' } });
  try {
    const chat = (message) => api(srv.url, '/api/chat', { method: 'POST', body: { message } });
    assert.match((await chat('open Marker')).text, /app\.launch.*not granted/);
    assert.equal((await api(srv.url, '/api/access/capability', { method: 'POST', body: { capability: 'app.launch', level: 'execute' } })).status, 200);
    assert.match((await chat('open Marker')).text, /Waiting for your permission/);
    assert.equal(existsSync(mark), false, 'nothing opened yet');
    const s = (await api(srv.url, '/api/safety')).json;
    const pending = (s.approvals ?? s.pending).find((a) => a.toolId === 'apps');
    assert.equal(pending.request, 'open Marker');
    const yes = await api(srv.url, `/api/safety/approvals/${pending.id}/approve`, { method: 'POST', body: {} });
    assert.equal(yes.status, 200, yes.text);
    assert.match(yes.text, /Opened Marker/);
    assert.ok(await until(() => existsSync(mark)));
  } finally { await srv.stop(); removeDir(dataDir); removeDir(share); }
});
