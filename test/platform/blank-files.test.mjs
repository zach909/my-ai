/** Blank files: a file the person asks for that is not there is made empty, and learned from once it is filled in. */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { dist, ensureBuilt, tempDir, removeDir } from './helpers.mjs';

const data = tempDir('blank-data-');
process.env.CORONA_DATA_DIR = data;
process.env.NEUROCLAW_MANAGED_FILE = path.join(data, 'no-managed.json');
delete process.env.NEUROCLAW_BLANK_FILES;
ensureBuilt();
const W = (n) => import(dist(`interface/workbench/${n}.js`));
const B = await W('blank-files'), T = await W('agent-tools'), X = await W('agent-executor'), S = await W('self-learn');
const { Workbench } = await W('workbench');
const { FileSystemPlugin } = await import(dist('plugins/file-system.js'));
const { runAutonomously } = await import(dist('models && skills/core/user-context.js'));
after(() => removeDir(data));

function plugin() {
  const root = tempDir('blank-root-');
  const p = new FileSystemPlugin({ id: 'file-system', name: 'File System', version: '1.0.0', description: '' });
  p.setRootDir(root);
  return { p, root };
}
const isBlank = (f) => existsSync(f) && readFileSync(f, 'utf8') === '';

test('asking for a missing file makes a blank one, and says so', async () => {
  const { p, root } = plugin();
  assert.match(await p.onMessage('read the file called plans/week.md.'), /There was no plans\/week\.md, so I made a blank one/);
  assert.ok(isBlank(path.join(root, 'plans/week.md')));
  assert.match(await p.onMessage('send me notes.txt'), /made a blank one\. Sending notes\.txt for download\. \[\[ATTACH:/);
  assert.ok(isBlank(path.join(root, 'notes.txt')));
});

test('a file that is there is never touched', async () => {
  const { p, root } = plugin();
  writeFileSync(path.join(root, 'a.txt'), 'keep me');
  assert.equal(await p.onMessage('read a.txt'), '[FileSystem] a.txt: keep me');
  assert.equal(readFileSync(path.join(root, 'a.txt'), 'utf8'), 'keep me');
  symlinkSync(path.join(root, 'nowhere.txt'), path.join(root, 'link.txt'));
  await p.onMessage('read link.txt');
  assert.ok(!existsSync(path.join(root, 'nowhere.txt')), 'a broken link is not written through');
});

test('ordinary sentences, videos, links and paths outside the folder make nothing', async () => {
  const { p, root } = plugin();
  const { readdirSync } = await import('node:fs');
  for (const m of ['read the news', 'send film.mp4', 'read https://example.com/a.txt', 'read example.com', 'read ../out.txt', 'read ~/x.txt', 'read /tmp/blank-files-never.txt']) await p.onMessage(m);
  assert.deepEqual(readdirSync(root), []);
  assert.ok(!existsSync(path.join(root, '..', 'out.txt')));
});

test('nothing is made when switched off, when the agent acts by itself, or when the words are the model\'s', async () => {
  const { p, root } = plugin();
  process.env.NEUROCLAW_BLANK_FILES = '0';
  try { assert.equal(await p.onMessage('read a.txt'), '[FileSystem] Cannot read a.txt'); } finally { delete process.env.NEUROCLAW_BLANK_FILES; }
  await runAutonomously(() => p.onMessage('read a.txt'));
  const access = X.pluginAccessFrom({ listActivePlugins: () => [], runTool: async (_id, input) => ({ status: 'ran', text: await p.onMessage(input) }) });
  assert.match((await access.run('file-system', 'read a.txt')).text, /Cannot read/);
  assert.ok(!existsSync(path.join(root, 'a.txt')));
});

test('the harness: read_file makes the file the person named, not one the model guessed, and undo takes it away', async () => {
  const root = tempDir('blank-proj-');
  let yes = true;
  const asked = [];
  const wb = new Workbench({ root, dataDir: tempDir('blank-wb-'), approve: async (req) => { asked.push(req.tool); return yes; } });
  const ctx = { ...X.contextFor({ agent: { name: 'build' }, runTool: (r, fn) => wb.runTool({ ...r, agent: r.agent ?? 'build' }, fn), subagents: async () => [] }, wb, root), request: 'What does my shopping.txt say?' };
  assert.match(await T.READ_FILE.run({ path: 'guess.txt' }, ctx), /No file at guess\.txt/);
  assert.match(await T.READ_FILE.run({ path: 'my-shopping.txt' }, ctx), /No file at/, 'a longer name is another file');
  assert.match(await T.READ_FILE.run({ path: 'shopping.txt' }, { ...ctx, request: undefined }), /No file at/, 'a sub-agent has no request');
  assert.deepEqual(asked, []);
  yes = false;
  assert.match(await T.READ_FILE.run({ path: 'shopping.txt' }, ctx), /No file at shopping\.txt/, 'a no is a no');
  yes = true;
  assert.match(await T.READ_FILE.run({ path: 'shopping.txt' }, ctx), /a blank one was made there/);
  assert.deepEqual(asked, ['write', 'write'], 'making it goes through the write permission');
  assert.ok(isBlank(path.join(root, 'shopping.txt')));
  wb.checkpoints.end();
  wb.checkpoints.undo();
  assert.ok(!existsSync(path.join(root, 'shopping.txt')));
  wb.close();
});

test('a filled-in file becomes one training example; empty, deleted and secret ones do not', async () => {
  const dir = tempDir('blank-learn-'), files = tempDir('blank-files-');
  const make = (n) => { const f = path.join(files, n); assert.ok(B.makeBlankFile(f, `read ${n}`, dir)); return f; };
  const done = make('recipe.txt'); make('empty.txt'); const secret = make('secrets.txt');
  const gone = make('gone.txt');
  removeDir(gone);
  const env = { NEUROCLAW_SELF_LEARN: 'on' };
  const reply = { text: 'ok', steps: [], stoppedBy: 'answer' };
  const store = new S.LearnedStore(dir);
  await S.learnAfter('hello', reply, { env, dataDir: dir, store });
  assert.equal(store.read().net.files, undefined, 'an empty file teaches nothing');
  writeFileSync(done, 'Two eggs and flour.'); writeFileSync(secret, 'abc');
  await S.learnAfter('hello', reply, { env: {}, dataDir: dir, store });
  assert.equal(store.read().net.files, undefined, 'nothing is learned with self-learning off');
  const log = await S.learnAfter('hello', reply, { env, dataDir: dir, store });
  await S.learnAfter('hello', reply, { env, dataDir: dir, store });
  assert.deepEqual(store.read().net.files.examples, [{ prompt: 'read recipe.txt', answer: 'Two eggs and flour.' }]);
  assert.match(log.join('\n'), /learned from recipe\.txt/);
  assert.deepEqual(B.blankFiles(dir).map(b => path.basename(b.path)), ['empty.txt']);
});

test('twelve filled-in files are taught to the model as a net skill', async () => {
  const dir = tempDir('blank-net-'), files = tempDir('blank-many-');
  mkdirSync(files, { recursive: true });
  for (let i = 0; i < S.NET_MIN; i++) { const f = path.join(files, `n${i}.txt`); B.makeBlankFile(f, `read n${i}.txt`, dir); writeFileSync(f, `line ${i}`); }
  const taught = [];
  await S.learnAfter('hello', { text: 'ok', steps: [], stoppedBy: 'answer' }, { env: { NEUROCLAW_SELF_LEARN: 'on' }, dataDir: dir, store: new S.LearnedStore(dir), trainNet: async (name, notes) => { taught.push([name, notes.length]); return { installed: true, detail: 'test' }; } });
  assert.deepEqual(taught, [['learned_files', S.NET_MIN]]);
});

test('the blank file is of the kind asked for, and is a real one', async () => {
  const { p, root } = plugin();
  const { decodePng, decodeBmp } = await import(dist('models && skills/core/format-image.js'));
  const { readZip } = await import(dist('models && skills/core/zip-archive.js'));
  const get = async (n) => { assert.match(await p.onMessage(`send me ${n}`), /made a blank one\. Sending/, n); return readFileSync(path.join(root, n)); };
  for (const img of [decodePng(await get('photo.png')), decodeBmp(await get('photo.bmp'))]) assert.ok(img.width === 1024 && img.rgb.every(v => v === 255), 'white');
  const starts = { 'a.jpg': 'ffd8ff', 'a.gif': '474946383961', 'a.pdf': '255044462d', 'a.wav': '52494646', 'a.rtf': '7b5c727466', 'a.svg': '3c737667' };
  for (const [n, hex] of Object.entries(starts)) assert.ok((await get(n)).toString('hex').startsWith(hex), n);
  const parts = { 'a.docx': 'word/document.xml', 'a.xlsx': 'xl/worksheets/sheet1.xml', 'a.pptx': 'ppt/slides/slide1.xml', 'a.odt': 'content.xml', 'a.ods': 'content.xml', 'a.odp': 'content.xml' };
  for (const [n, part] of Object.entries(parts)) assert.ok(readZip(await get(n)).some(e => e.name === part), n);
  for (const n of ['a.odt', 'a.ods', 'a.odp']) assert.equal(readFileSync(path.join(root, n)).toString('latin1', 30, 46), 'mimetypeapplicat', `${n} names its kind, uncompressed`);
  assert.equal(readZip(await get('a.zip')).length, 0);
  assert.ok(!B.blankFiles().some(b => b.path === path.join(root, 'photo.png')), 'a picture is not kept as something to learn words from');
});
