/**
 * The Code plugin (owner, 2026-12-29): the files and the runs (interface/workbench/code-files.ts), the chat commands
 * (plugins/code.ts), the agent tool, the routes, and the page and the chat's Run code button in a real browser.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Browser } from './browser.mjs';
import { api, browserSkip, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

ensureBuilt();
const root = tempDir('nc-code-');
process.env.CORONA_DATA_DIR = path.join(root, 'data');
delete process.env.NEUROCLAW_CODE_RUN;
const { CodeFiles, codeName, runCode, runSwitch, setRunSwitch, unfence } = await import(dist('interface/workbench/code-files.js'));
const { isolated, sandboxLevel } = await import(dist('interface/workbench/sandbox.js'));
const { CodePlugin } = await import(dist('plugins/code.js'));
const { codeTools } = await import(dist('interface/workbench/code-tool.js'));

const ON = { ...process.env, NEUROCLAW_CODE_RUN: 'on' };
const noBox = isolated(sandboxLevel()) ? false : 'this computer has no sandbox';
const python = spawnSync('python3', ['-c', '1']).status === 0;
let n = 0;
const fresh = () => new CodeFiles(path.join(root, String(++n)));

test('files: save, undo, delete, bring back, and names that stay in the folder', () => {
  const f = fresh();
  assert.deepEqual([f.list(), f.deleted()], [[], []]);
  f.save('a.py', 'one'); f.save('a.py', 'two'); f.save('a.py', 'two');
  assert.deepEqual(f.list().map((x) => [x.name, x.language, x.undo]), [['a.py', 'python', 2]], 'saving the same text again is no change');
  f.undo('a.py');
  assert.equal(f.read('a.py'), 'one');
  f.remove('a.py');
  assert.deepEqual([f.list(), f.deleted()], [[], ['a.py']]);
  f.undo('a.py');
  assert.equal(f.read('a.py'), 'one');
  f.undo('a.py');
  assert.deepEqual([f.list(), f.deleted()], [[], []], 'undoing the first save removes the file');
  assert.throws(() => f.undo('a.py'), /nothing to undo/);
  f.save('b.txt', 'x');
  assert.throws(() => f.save('b.txt', 'y', null), /already a file/);
  assert.throws(() => f.save('b.txt', 'y', 'old'), /changed somewhere else/);
  assert.equal(f.save('b.txt', 'y', 'x'), 'b.txt');
  for (const bad of ['../x.py', 'a/b.py', '.undo', '.x.py', 'x', '', 'a..py', '-rf.py', `${'x'.repeat(80)}.py`]) assert.throws(() => codeName(bad), /file name/, bad);
  assert.throws(() => f.save('big.txt', 'x'.repeat(256 * 1024 + 1)), /too big/);
});

test('running is off until it is turned on, and the environment wins over the switch', async () => {
  assert.deepEqual(runSwitch({}), { on: false, fixed: false });
  await assert.rejects(runCode({ language: 'python', text: 'print(1)' }, { files: fresh() }), /switched off/);
  setRunSwitch(true);
  assert.equal(runSwitch({}).on, true);
  assert.deepEqual(runSwitch({ NEUROCLAW_CODE_RUN: 'off' }), { on: false, fixed: true });
  setRunSwitch(false);
  assert.equal(runSwitch({}).on, false);
});

test('each language runs, with input and with the other files', { skip: noBox }, async () => {
  const files = fresh();
  const run = (what) => runCode(what, { files, env: ON });
  files.save('helper.js', 'exports.twice = (x) => x * 2;');
  files.save('main.js', "console.log(require('./helper.js').twice(21));");
  assert.equal((await run({ name: 'main.js' })).stdout, '42\n');
  files.save('kind.ts', 'interface A { n: number }\nconst a: A = { n: 7 };\nconsole.log(a.n);');
  assert.equal((await run({ name: 'kind.ts' })).stdout, '7\n');
  const sh = await run({ language: 'shell', text: 'read name; echo "hi $name"; echo made > out.txt', input: 'Zach\n' });
  assert.deepEqual([sh.stdout, sh.made], ['hi Zach\n', { 'out.txt': 'made\n' }]);
  assert.equal(files.list().some((f) => f.name === 'out.txt'), false, 'what a run makes is not kept by itself');
  if (python) {
    files.save('tools.py', 'def hi(n):\n    return "hi " + n\n');
    assert.equal((await run({ language: 'python', text: 'from tools import hi\nprint(hi(input()))', input: 'Zach' })).stdout, 'hi Zach\n');
    const bad = await run({ language: 'py', text: 'print("a")\n1/0' });
    assert.equal(bad.ok, false); assert.equal(bad.stdout, 'a\n'); assert.match(bad.stderr, /ZeroDivisionError/);
  }
  await assert.rejects(run({ name: 'notes.txt', text: 'x' }), /not something to run/);
  await assert.rejects(run({ name: 'page.html', text: '<b>x</b>' }), /shown, not run/);
});

test('a run reaches nothing of the person, is stopped in time, and cannot hand a file out through a link', { skip: noBox }, async () => {
  const secret = path.join(root, 'secret.txt'); writeFileSync(secret, 'do not read me');
  mkdirSync(path.join(root, 'folder'), { recursive: true }); writeFileSync(path.join(root, 'folder', 'in.txt'), 'nor me');
  const files = fresh();
  const run = (text, o) => runCode({ language: 'shell', text }, { files, env: ON, ...o });
  assert.doesNotMatch((await run(`cat '${secret}'; ls /home /root`)).stdout, /do not read/);
  const linked = await run(`ln -s '${secret}' a.txt; ln -s '${path.join(root, 'folder')}' b; echo fine > c.txt`);
  assert.deepEqual(linked.made, { 'c.txt': 'fine\n' });
  assert.equal((await run('while :; do :; done', { timeoutMs: 700 })).timedOut, true);
});

test('code in a fence', () => {
  assert.deepEqual(unfence('```python\nprint(1)\n```'), { text: 'print(1)', language: 'python' });
  assert.deepEqual(unfence('\n  a\n'), { text: '  a\n', language: null });
});

test('the chat commands, and ordinary talk about code is left alone', async () => {
  const p = new CodePlugin({ id: 'code', name: 'Code', type: 'api-connection', capabilities: [] });
  const say = (t) => p.onMessage(t);
  for (const t of ['code plugin', 'code', 'code review my function', 'code run faster: any tips?', 'code save the day: how?', 'write code to run hello.py', 'code run hello.py is broken', 'code list of ideas']) {
    assert.equal(await say(t), null, t);
    assert.equal(p.wouldAct(t), false, t);
  }
  assert.match(await say('code list'), /no code files yet[\s\S]*switched off/);
  assert.match(await say('code save hello.py:\n```python\nprint("hi")\n```'), /Saved hello\.py/);
  assert.equal(await say('code show hello.py'), 'print("hi")\n');
  assert.match(await say('code run hello.py'), /switched off/);
  assert.match(await say('code delete hello.py'), /code undo hello\.py/);
  assert.match(await say('code show hello.py'), /no file called/);
  assert.match(await say('code undo hello.py'), /Took back/);
  assert.match(await say('code help'), /\/code/);
  if (!noBox) {
    setRunSwitch(true);
    try { assert.equal(await say('code run shell: echo one; echo two'), 'one\ntwo'); } finally { setRunSwitch(false); }
  }
});

test('the agent tool', async () => {
  const files = fresh();
  const [tool] = codeTools({ files: () => files });
  const seen = [];
  const ctx = { runTool: async (req, fn) => { seen.push(req.target); return { ok: true, value: await fn(), notes: [] }; } };
  const run = (a) => tool.run(a, ctx);
  assert.equal(await run({ action: 'save', name: 'x.sh', code: 'echo hi' }), 'Saved x.sh.');
  assert.equal(await run({ action: 'read', name: 'x.sh' }), 'echo hi');
  assert.match(await run({ action: 'run', name: 'x.sh' }), /^\[not done\] Running code is switched off/);
  assert.match(await run({ action: 'save', name: '../x.sh', code: 'a' }), /^\[not done\]/);
  assert.match(await run({ action: 'run' }), /^\[not done\]/);
  assert.match(await run({ action: 'switch', on: true }), /^\[not done\]/);
  assert.equal(seen[0], 'save x.sh');
});

// ── the running app ──

const skip = browserSkip();
let srv, browser, dataDir;
before(async () => {
  dataDir = tempDir('nc-codesrv-');
  srv = await startServer({ dataDir, env: { HOME: dataDir } });
  if (!skip) browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); if (dataDir) removeDir(dataDir); removeDir(root); });
const post = (body) => api(srv.url, '/api/code', { method: 'POST', body });

test('the routes, and a chat message reaches the plugin', async () => {
  assert.equal((await post({ action: 'save', name: 'a.sh', text: 'echo one' })).status, 200);
  assert.equal((await api(srv.url, '/api/code?name=a.sh')).json.text, 'echo one');
  assert.equal((await api(srv.url, '/api/code?name=../config/code.json')).status, 400);
  assert.equal((await post({ action: 'save', name: 'a.sh', text: 'x', was: 'other' })).status, 400);
  assert.match((await post({ action: 'run', name: 'a.sh' })).json.error, /switched off/);
  assert.deepEqual(readdirSync(path.join(dataDir, 'code')).sort(), ['.undo', 'a.sh']);
  const r = await api(srv.url, '/api/chat', { method: 'POST', body: { message: 'code show a.sh' } });
  assert.match(JSON.stringify(r.json), /echo one/);
});

test('the page: make a file, write, turn running on, run, keep, undo; and a web page is shown', { skip }, async () => {
  const pg = await browser.newPage();
  await pg.emulate({ width: 1280, height: 900, mobile: false, scale: 1 });
  await pg.goto(srv.url + '/code');
  await pg.waitFor(`document.getElementById('name').textContent === 'a.sh'`);
  const click = (id) => pg.eval(`document.getElementById('${id}').click(); true`);
  const make = (name) => pg.eval(`document.getElementById('newname').value = '${name}'; document.getElementById('newfile').requestSubmit(); true`);
  const write = (text) => pg.eval(`(() => { const t = document.getElementById('text'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input')); return true; })()`);
  await make('b.sh');
  await pg.waitFor(`document.getElementById('name').textContent === 'b.sh'`);
  await write('# <b>note</b>\necho "it <i>ran</i>"; echo x > new.txt');
  assert.equal(await pg.eval(`document.getElementById('paint').querySelector('.c').textContent + document.getElementById('gutter').textContent`), '# <b>note</b>1\n2\n');
  assert.equal(await pg.eval(`document.getElementById('name').textContent`), 'b.sh (not saved)');
  await click('run');
  assert.match(await pg.eval(`document.getElementById('out').textContent`), /switched off/);
  if (!noBox) {
    await pg.eval(`document.querySelector('#out button').click(); true`);
    await pg.waitFor(`/^Finished/.test(document.getElementById('how').textContent)`);
    assert.equal(await pg.eval(`document.querySelector('#out .out').textContent`), 'it <i>ran</i>\n');
    await pg.eval(`document.querySelector('#out button').click(); true`);
    await pg.waitFor(`[...document.querySelectorAll('#files button')].some((b) => b.textContent === 'new.txt')`);
  }
  await click('save');
  await pg.waitFor(`document.getElementById('name').textContent === 'b.sh'`);
  await click('undo');
  await pg.waitFor(`document.getElementById('text').value === ''`);
  await make('p.html');
  await pg.waitFor(`document.getElementById('name').textContent === 'p.html'`);
  await write('<h1>Hello</h1>'); await click('run');
  assert.equal(await pg.eval(`document.querySelector('#out iframe').getAttribute('sandbox')`), 'allow-scripts');
  await pg.eval(`[...document.querySelectorAll('#files button')].find((b) => b.textContent === 'a.sh').click(); true`);
  await pg.waitFor(`document.getElementById('name').textContent === 'a.sh'`);
  assert.equal((await api(srv.url, '/api/code?name=p.html')).json.text, '<h1>Hello</h1>', 'going to another file saves this one');
});

test('the chat finds the code in a reply, and hands it to the page', { skip }, async () => {
  const pg = await browser.newPage();
  await pg.goto(srv.url + '/');
  await pg.waitFor(`typeof ncCode === 'object'`);
  const reply = 'Try:\n```sh\necho hello\n```\nand\n```visual\n<b>x</b>\n```\nor\n```\nplain\n```\n```py\nprint(1)\n```';
  assert.deepEqual(await pg.eval(`ncCode.blocks(${JSON.stringify(reply)}).map((b) => b.ending + ':' + b.text)`), ['sh:echo hello\n', 'py:print(1)\n']);
  await pg.eval(`document.body.appendChild(ncCode.panel(${JSON.stringify(reply)})).id = 'try'; [...document.querySelectorAll('#try button')].find((b) => b.textContent === 'Run').click(); true`);
  await pg.waitFor(`/${noBox ? 'switched off' : 'hello'}/.test(document.querySelector('#try pre[aria-live]').textContent)`);
  await pg.eval(`[...document.querySelectorAll('#try button')].find((b) => /^Open/.test(b.textContent)).click(); true`);
  await pg.waitFor(`document.getElementById('name') && document.getElementById('name').textContent === 'from-chat.sh'`);
  assert.equal(await pg.eval(`document.getElementById('text').value`), 'echo hello\n');
});
