/** The map of reality in the running app: the page, its API, the chat commands and the shared wiki pages. The physics is tested in tests/atlas/test_reality.py. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { api, browserSkip, dist, removeDir, startServer, tempDir } from './helpers.mjs';
import { Browser } from './browser.mjs';

let srv, home;
before(async () => { home = tempDir('nc-atlas-'); srv = await startServer({ env: { NEUROCLAW_ATLAS_HOME: home, NEUROCLAW_STORE_NO_SYNC: '1' } }); });
after(async () => { await srv?.stop(); if (home) removeDir(home); });
const post = (p, body) => api(srv.url, p, { method: 'POST', body });

test('the map goes from the universe to a quark, and refuses what is not on it', async () => {
  const top = await api(srv.url, '/api/reality');
  assert.equal(top.json.count, '2000000000000');
  assert.equal(top.json.children[0].name, 'Milky Way');
  assert.equal((await api(srv.url, '/api/reality?path=earth')).json.path, 'galaxy-0/star-0/world-3');
  assert.equal((await api(srv.url, '/api/reality?path=quark')).json.inside, null);
  assert.ok((await api(srv.url, '/api/reality?go=1')).json.path.startsWith('galaxy-'));
  for (const bad of ['galaxy-2000000000000', '--home=/tmp', '-h', 'a;b', '../x']) assert.equal((await api(srv.url, `/api/reality?path=${encodeURIComponent(bad)}`)).status, 400, bad);
});

test('each run is harder than the last, and what passed can go on the shared wiki', async () => {
  assert.equal((await post('/api/reality/share', { path: 'sun' })).status, 400, 'nothing to share before a run');
  const first = await post('/api/reality/run', { path: 'sun', power: 'quick' });
  const second = await post('/api/reality/run', { path: 'sun', power: 'quick' });
  assert.deepEqual([first.json.level, second.json.level, first.json.passed], [1, 2, true]);
  assert.ok(Number(second.json.asked) > Number(first.json.asked));
  const shared = await post('/api/reality/share', { path: 'sun' });
  assert.equal(shared.json.page, 'reality-galaxy-0-star-0');
  assert.equal(shared.json.level, 2);
  assert.match(shared.json.say, /this computer only/);
  const page = await api(srv.url, '/api/wiki/reality-galaxy-0-star-0');
  assert.match(page.json.content, /Hardest run passed: level 2 of/);
  const places = (await api(srv.url, '/api/reality/places')).json;
  assert.deepEqual(places.shared, [{ path: 'galaxy-0/star-0', page: 'reality-galaxy-0-star-0', title: 'Sun', level: 2 }]);
  assert.equal(places.mine[0].best, 2);
});

test('a run carries on from a page that is further, and does not replace it', async () => {
  const content = readFileSync(path.join(srv.cwd, 'store', 'wiki', 'reality-galaxy-0-star-0.md'), 'utf8').replace('Level 2 of', 'Level 9 of');
  assert.equal((await post('/api/wiki', { name: 'reality-galaxy-0-star-0', title: 'Reality: Sun', content })).status, 201);
  assert.match((await post('/api/reality/share', { path: 'sun' })).json.say, /already further, at level 9/);
  assert.equal((await post('/api/reality/run', { path: 'sun', power: 'quick' })).json.level, 10);
});

test('the very first run of a fresh start already carries on from what other computers shared', async () => {
  const there = tempDir('nc-reality-wiki-'), here = tempDir('nc-reality-clone-');
  try {
    const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe' });
    const { DEFAULT_STORE_BRANCH } = await import(dist('models && skills/core/store-sync.js'));
    git(there, 'init', '-q', '-b', DEFAULT_STORE_BRANCH);
    mkdirSync(path.join(there, 'store/wiki'), { recursive: true });
    writeFileSync(path.join(there, 'store/wiki/reality-galaxy-0-star-0.md'), readFileSync(path.join(srv.cwd, 'store', 'wiki', 'reality-galaxy-0-star-0.md')));
    git(there, 'add', '-A'); git(there, 'commit', '-q', '-m', 'pages');
    git(here, 'init', '-q'); git(here, 'remote', 'add', 'origin', there);
    const script = `const { run } = await import(${JSON.stringify(dist('models && skills/core/reality.js'))}); console.log('level=' + (await run('sun', 'quick')).level); process.exit(0);`;
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: here, encoding: 'utf8', env: { ...process.env, NEUROCLAW_ATLAS_HOME: path.join(here, 'atlas-home') } });
    assert.match(out, /level=10/);
  } finally { removeDir(there); removeDir(here); }
});

test('two runs at once are refused, and so is a made-up power', async () => {
  const both = await Promise.all([1, 2].map(() => post('/api/reality/run', { path: 'milky way', power: 'quick' })));
  assert.deepEqual(both.map(r => r.status).sort(), [200, 409]);
  assert.equal((await post('/api/reality/run', { path: 'sun', power: 'infinite' })).status, 400);
});

test('only pages that are really about a place count', async () => {
  const { sharedPlace } = await import(dist('models && skills/core/reality.js'));
  const p = (name, description = 'Level 3 of 40 passed.') => sharedPlace({ name, title: 'Reality: x', description });
  assert.deepEqual(p('reality-universe'), { path: '', page: 'reality-universe', title: 'x', level: 3 });
  assert.equal(p('reality-galaxy-1-star-2').path, 'galaxy-1/star-2');
  assert.equal(p('reality-galaxy-1', 'Level 999 of 40 passed.').level, 400);
  assert.equal(p('reality-galaxy-1', 'no level').level, 0);
  for (const bad of ['Reality', 'reality-check', 'reality-star-1', 'reality-galaxy-1-world-2']) assert.equal(p(bad), null, bad);
});

test('the chat commands answer, and ordinary talk about reality is left alone', async () => {
  const { RealityPlugin } = await import(dist('plugins/reality.js'));
  const plugin = new RealityPlugin({ id: 'reality', name: 'Reality', type: 'api-connection', capabilities: [] });
  process.env.NEUROCLAW_ATLAS_HOME = home;
  assert.match((await plugin.onMessage('reality look earth')).result, /^Earth \(real\)[\s\S]*4\.86 x 10\^49 molecules/);
  assert.match((await plugin.onMessage('reality look nowhere')).result, /not an address/);
  assert.match((await plugin.onMessage('reality run electron')).result, /level 1 of 40/);
  for (const talk of ['reality is strange', 'what is reality', 'reality looks odd', 'look at reality']) {
    assert.equal(await plugin.onMessage(talk), null, talk);
    assert.equal(plugin.wouldAct(talk), false, talk);
  }
});

test('on the page a place opens, runs and draws, on a computer and a phone', { skip: browserSkip() }, async () => {
  const b = await Browser.launch();
  try {
    const page = await b.newPage();
    for (const view of [{ width: 1280, height: 900 }, { width: 390, height: 844, mobile: true }]) {
      await page.emulate(view);
      await page.goto(`${srv.url}/reality?path=galaxy-0`, `document.getElementById('name')?.textContent === 'Milky Way'`);
      await page.click('#run');
      await page.waitFor(`!document.getElementById('run').disabled && /level/.test(document.getElementById('said').textContent)`, 20000);
      await page.waitFor(`(() => { const c = document.getElementById('c'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n > 200; })()`);
      assert.ok(await page.eval('document.documentElement.scrollWidth <= innerWidth'), 'nothing hangs over the edge');
      await page.click('#inside button');
      await page.waitFor(`document.getElementById('name').textContent === 'Sun' && location.search === '?path=galaxy-0/star-0'`);
    }
    assert.deepEqual(page.errors, []);
  } finally { await b.close(); }
});
