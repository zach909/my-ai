/**
 * The app updating itself (scripts/self-update.mjs), on throwaway git repositories: a small stand-in app with the same
 * layout, a real "GitHub" next to it, real fetches, fast-forwards and rollbacks. The real engine is tried once too.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, ensureBuilt, tempDir, removeDir } from './helpers.mjs';
import { applyReady, handOver, prepare, readStatus, rollBack, selfUpdateOn, tryEngine } from '../../scripts/self-update.mjs';

const dirs = [];
after(() => { for (const d of dirs) removeDir(d); });
const PORT = 7990; // nothing answers here
const works = async () => '';

function git(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}
const put = (root, file, text) => { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); writeFileSync(path.join(root, file), text); };
const read = (root, file) => readFileSync(path.join(root, file), 'utf8');

/** A "GitHub", someone who pushes to it, and the person's copy running version 1. */
function setUp() {
  const base = tempDir('nc-self-update-');
  dirs.push(base);
  const [hub, dev, app, dataDir] = ['hub.git', 'dev', 'app', 'data'].map((n) => path.join(base, n));
  mkdirSync(dataDir);
  git(base, 'init', '-q', '--bare', '-b', 'main', hub);
  git(base, 'clone', '-q', hub, dev);
  git(dev, 'checkout', '-q', '-B', 'main');
  put(dev, '.gitignore', 'dist/\n');
  put(dev, 'app.js', 'one');
  put(dev, 'wiki/page.md', 'a page');
  put(dev, 'scripts/build-backend.mjs', "import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';\nif (readFileSync('app.js', 'utf8').includes('BROKEN')) process.exit(1);\nmkdirSync('dist', { recursive: true });\ncopyFileSync('app.js', 'dist/app.js');\n");
  git(dev, 'add', '-A'); git(dev, 'commit', '-qm', 'one'); git(dev, 'push', '-q', 'origin', 'main');
  git(base, 'clone', '-q', hub, app);
  put(app, 'dist/app.js', 'one');
  const release = (text, file = 'app.js') => { put(dev, file, text); git(dev, 'add', '-A'); git(dev, 'commit', '-qm', text); git(dev, 'push', '-q', 'origin', 'main'); return git(dev, 'rev-parse', 'HEAD'); };
  return { app, dataDir, release, o: { root: app, dataDir, port: PORT, env: {}, check: works }, head: () => git(app, 'rev-parse', 'HEAD') };
}

test('a new version is prepared without touching the running one, and goes in at the next start', async () => {
  const t = setUp();
  assert.equal((await prepare(t.o)).state, 'current');
  assert.equal(await applyReady(t.o), false, 'nothing to switch to');
  const before = t.head();
  const two = t.release('two');
  const s = await prepare(t.o);
  assert.equal(s.state, 'ready');
  assert.match(s.message, /1 change\)/);
  assert.equal(t.head(), before);
  assert.equal(read(t.app, 'dist/app.js'), 'one', 'the running build is not touched');
  assert.equal(await applyReady(t.o), true);
  assert.equal(t.head(), two);
  assert.equal(read(t.app, 'app.js'), 'two');
  assert.equal(read(t.app, 'dist/app.js'), 'two');
  assert.equal(readStatus(t.dataDir).state, 'updated');
  assert.equal(await applyReady(t.o), false, 'only once');
  assert.equal(git(t.app, 'status', '--porcelain'), '', 'nothing left behind in the checkout');
});

test('a version that does not build, or whose engine does not start, never goes in; the next one does', async () => {
  const t = setUp();
  t.release('BROKEN');
  assert.match((await prepare(t.o)).message, /does not build/);
  assert.equal(await applyReady(t.o), false);
  t.release('starts badly');
  const failing = { ...t.o, check: async () => 'its engine stopped' };
  assert.match((await prepare(failing)).message, /its engine stopped/);
  let tried = 0;
  assert.equal((await prepare({ ...t.o, check: async () => { tried++; return ''; } })).state, 'problem');
  assert.equal(tried, 0, 'the same version is not tried again');
  assert.equal(await applyReady(t.o), false);
  assert.equal(read(t.app, 'dist/app.js'), 'one');
  t.release('three');
  assert.equal((await prepare(t.o)).state, 'ready');
  assert.equal(await applyReady(t.o), true);
  assert.equal(read(t.app, 'dist/app.js'), 'three');
});

test('what the person changed stays: other files are kept, the same file stops the update', async () => {
  const t = setUp();
  put(t.app, 'wiki/page.md', 'my own words');
  t.release('two');
  await prepare(t.o);
  assert.equal(await applyReady(t.o), true);
  assert.equal(read(t.app, 'wiki/page.md'), 'my own words');
  const at = t.head();
  t.release('their words', 'wiki/page.md');
  await prepare(t.o);
  assert.equal(await applyReady(t.o), false);
  assert.equal(t.head(), at);
  assert.equal(read(t.app, 'wiki/page.md'), 'my own words');
  assert.equal(read(t.app, 'dist/app.js'), 'two');
  assert.match(readStatus(t.dataDir).message, /files you have also changed/);
});

test('code the person changed is in the new build too; if the two do not build together, it goes back', async () => {
  const t = setUp();
  put(t.app, 'app.js', 'mine');
  t.release('other', 'other.md');
  await prepare(t.o);
  assert.equal(await applyReady(t.o), true);
  assert.equal(read(t.app, 'dist/app.js'), 'mine');
  put(t.app, 'app.js', 'BROKEN mine');
  const at = t.head();
  t.release('more', 'other.md');
  await prepare(t.o);
  assert.equal(await applyReady(t.o), false);
  assert.equal(t.head(), at);
  assert.equal(read(t.app, 'app.js'), 'BROKEN mine');
  assert.equal(read(t.app, 'dist/app.js'), 'mine');
});

test('own commits and other branches are left alone', async () => {
  const t = setUp();
  t.release('two');
  put(t.app, 'mine.md', 'x'); git(t.app, 'add', '-A'); git(t.app, 'commit', '-qm', 'mine');
  assert.match((await prepare(t.o)).message, /commits of its own/);
  git(t.app, 'checkout', '-q', '-b', 'work');
  assert.match((await prepare(t.o)).message, /"work"/);
  assert.equal(await applyReady(t.o), false);
});

test('it waits while NeuroClaw is running, and a version pulled by hand is never replaced by an older one', async () => {
  const t = setUp();
  t.release('two');
  await prepare(t.o);
  writeFileSync(path.join(t.dataDir, 'launcher.json'), JSON.stringify({ launcherPid: process.pid }));
  assert.equal(await applyReady(t.o), false);
  assert.equal(read(t.app, 'app.js'), 'one');
  writeFileSync(path.join(t.dataDir, 'launcher.json'), JSON.stringify({ launcherPid: 2 ** 30 }));
  t.release('three');
  git(t.app, 'pull', '-q', '--ff-only');
  put(t.app, 'dist/app.js', 'three');
  assert.equal(await applyReady(t.o), false);
  assert.equal(read(t.app, 'dist/app.js'), 'three');
});

test('the switch survives being cut off after git moved but before the build did', async () => {
  const t = setUp();
  const one = t.head();
  const two = t.release('two');
  await prepare(t.o);
  const ready = path.join(t.app, '.git', 'neuroclaw-update', 'ready.json');
  writeFileSync(ready, JSON.stringify({ ...JSON.parse(readFileSync(ready, 'utf8')), from: one }));
  git(t.app, 'merge', '-q', '--ff-only', two);
  assert.equal(await applyReady(t.o), true);
  assert.equal(read(t.app, 'dist/app.js'), 'two');
  assert.equal(rollBack(t.o), true, 'and it still knows the way back');
  assert.equal(t.head(), one);
  assert.equal(read(t.app, 'dist/app.js'), 'one');
});

test('a new version that does not come up is taken off again, the old one starts, and it is not tried twice', async () => {
  const t = setUp();
  const one = t.head();
  // The stand-in launcher: version two exits with 75, as the real one does when a just-updated engine dies.
  put(t.app, 'start.mjs', "import { appendFileSync, readFileSync } from 'node:fs';\nconst v = readFileSync('app.js', 'utf8');\nappendFileSync('ran.txt', `${v} `);\nprocess.exit(v === 'two' && process.env.NEUROCLAW_JUST_UPDATED ? 75 : 3);\n");
  t.release('two');
  await prepare(t.o);
  assert.equal(await applyReady(t.o), true);
  const cwd = process.cwd();
  process.chdir(t.app);
  try { assert.equal(await handOver({ ...t.o, script: path.join(t.app, 'start.mjs') }), 3, 'the old version\'s own exit code'); } finally { process.chdir(cwd); }
  assert.equal(read(t.app, 'ran.txt'), 'two one ');
  assert.equal(t.head(), one);
  assert.equal(read(t.app, 'dist/app.js'), 'one');
  assert.match(readStatus(t.dataDir).message, /taken off again/);
  assert.equal((await prepare(t.o)).state, 'problem');
  assert.equal(await applyReady(t.o), false);
});

test('it can be switched off, in Settings or with NEUROCLAW_SELF_UPDATE=0', async () => {
  const t = setUp();
  assert.equal(selfUpdateOn(t.dataDir, {}), true);
  assert.equal(selfUpdateOn(t.dataDir, { NEUROCLAW_SELF_UPDATE: '0' }), false);
  t.release('two');
  await prepare(t.o);
  put(t.dataDir, 'config/settings.json', JSON.stringify({ updates: { automatic: false } }));
  assert.equal(selfUpdateOn(t.dataDir, {}), false);
  assert.equal(await applyReady(t.o), false);
  assert.equal(read(t.app, 'app.js'), 'one');
});

test('the check before an update really starts the engine and opens the home page', async () => {
  ensureBuilt();
  assert.equal(await tryEngine(ROOT), '');
  const broken = tempDir('nc-self-update-broken-');
  dirs.push(broken);
  put(broken, 'package.json', '{"type":"module"}');
  put(broken, 'dist/interface/platform/embedded-transport.js', readFileSync(path.join(ROOT, 'dist/interface/platform/embedded-transport.js'), 'utf8'));
  put(broken, 'dist/interface/main.js', 'throw new Error("no such part");');
  assert.match(await tryEngine(broken), /stopped while starting.*no such part/s);
  assert.ok(existsSync(broken));
});
