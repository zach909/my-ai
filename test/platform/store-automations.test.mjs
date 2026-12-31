/**
 * Automations as Store items (core/store-automation.ts, the installer in workbench/automations.ts) and the AI's Store
 * tools (workbench/store-tools.ts): real files in a throwaway Store, library and automations folder.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { api, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

const data = tempDir('store-autos-');
Object.assign(process.env, {
  CORONA_DATA_DIR: data, NEUROCLAW_ATLAS_HOME: path.join(data, 'atlas'), NEUROCLAW_STORE_DIR: path.join(data, 'store'),
  CORONA_INSTALLED_DIR: path.join(data, 'installed'), NEUROCLAW_PRIVATE_LIBRARY_DIR: path.join(data, 'library'), NEUROCLAW_STORE_NO_SYNC: '1',
});
for (const k of ['NEUROCLAW_WAKE_HOOKS', 'NEUROCLAW_AUTOMATIONS', 'NEUROCLAW_STORE_TOOLS', 'NEUROCLAW_HARNESS_MAX']) delete process.env[k];
ensureBuilt();
const S = await import(dist('models && skills/core/store.js'));
const I = await import(dist('models && skills/core/store-install.js'));
const L = await import(dist('models && skills/core/private-library.js'));
const { automationDescription } = await import(dist('models && skills/core/store-automation.js'));
const { runAs, ANONYMOUS } = await import(dist('models && skills/core/user-context.js'));
const T = await import(dist('interface/workbench/automations.js'));
const W = await import(dist('interface/workbench/wake-hooks.js'));
const A = await import(dist('interface/workbench/autonomy.js'));
const ST = await import(dist('interface/workbench/store-tools.js'));
const { harnessSwitches } = await import(dist('interface/workbench/harness-max.js'));
const { PermissionEngine, BUILTIN_RULES } = await import(dist('interface/workbench/permissions.js'));
after(() => { I.setKindInstaller('automations', null); removeDir(data); });

const code = (say) => `export const description = 'Says ${say}';\nexport const when = { kind: 'every', minutes: 5 };\nexport default async () => { console.log('${say}'); };\n`;
const item = (name, say) => ({ kind: 'automations', name, files: [{ filename: 'automation.ts', content: code(say) }] });
let n = 0;
/** A fresh automations folder, joined to the Store as the app does it. */
function rig() {
  const dir = path.join(data, `case-${++n}`); mkdirSync(dir, { recursive: true });
  const deps = A.autonomyIn(dir, path.join(dir, 'atlas'));
  let autos = null;
  const hub = new W.WakeHub({ dataDir: dir, autonomy: () => deps, wake: () => undefined, automation: (...a) => autos.fired(...a) });
  autos = new T.Automations({ hub: () => hub, dataDir: dir, autonomy: () => deps, doors: { ask: async () => '', task: () => undefined, notify: () => undefined } });
  I.setKindInstaller('automations', T.automationInstaller(autos));
  return { autos, state: (name) => autos.list().find((a) => a.name === name) };
}

test('an automation is one file with an automation\'s name, and says what it does', () => {
  assert.ok(S.STORE_KINDS.includes('automations')); assert.equal(S.STORE_KIND_LABELS.automations, 'Automations');
  assert.equal(S.publishItem(item('hello', 'hi')).description, 'Says hi');
  assert.throws(() => S.publishItem(item('Not.Ok', 'x')), /not a valid automation name/);
  assert.throws(() => S.publishItem({ kind: 'automations', name: 'two', files: [{ filename: 'other.ts', content: 'x' }] }), /single file automation\.ts/);
  assert.throws(() => S.publishItem({ kind: 'automations', name: 'big', files: [{ filename: 'automation.ts', content: 'x'.repeat(256 * 1024 + 1) }] }), /at most 256 KB/);
  assert.equal(automationDescription(`export const description = 'It\\'s "fine"';`), 'It\'s "fine"');
  assert.equal(automationDescription('no line'), '');
});

test('installing adds it switched off; an update stops it; removing it anywhere takes it off', async () => {
  const r = rig();
  S.publishItem(item('greet', 'one'));
  await I.installItem('automations', 'greet');
  assert.equal(r.autos.read('greet'), code('one')); assert.equal(r.state('greet').on, false);
  assert.equal((await r.autos.turnOn('greet')).on, true);
  await I.installItem('automations', 'greet');
  assert.equal(r.state('greet').on, true, 'the same text again leaves it on');

  S.publishItem(item('greet', 'two'));
  assert.deepEqual((await I.updateInstalls()).failed, []);
  assert.equal(r.autos.read('greet'), code('two'));
  assert.equal(r.state('greet').on, false); assert.equal(r.state('greet').changed, true);

  assert.equal(I.uninstallItem('automations', 'greet'), true);
  assert.equal(r.state('greet'), undefined);
  assert.equal(readdirSync(path.join(r.autos.dir, 'removed')).length, 1, 'its text is kept');
  assert.equal(I.isInstalled('automations', 'greet'), false);
});

test('the owner\'s own code is never replaced, and strangers cannot add one', async () => {
  const r = rig();
  S.publishItem(item('mine', 'from the store'));
  r.autos.save('mine', code('my own'));
  await assert.rejects(I.installItem('automations', 'mine'), /its code is your own/);
  assert.equal(r.autos.read('mine'), code('my own')); assert.equal(I.isInstalled('automations', 'mine'), false);

  S.publishItem(item('edited', 'v1')); await I.installItem('automations', 'edited');
  r.autos.save('edited', code('my change'));
  S.publishItem(item('edited', 'v2'));
  assert.match((await I.updateInstalls()).failed.find((f) => f.name === 'edited').reason, /its code is your own/);
  assert.equal(r.autos.read('edited'), code('my change'));

  S.publishItem(item('stranger', 'x'));
  await assert.rejects(runAs(ANONYMOUS, () => I.installItem('automations', 'stranger')), /Only the owner/);
  I.setKindInstaller('automations', null);
  await assert.rejects(I.installItem('automations', 'stranger'), /not running here/);
  assert.equal(existsSync(path.join(data, 'installed', 'automations', 'stranger')), false, 'nothing is left half done');
});

function toolRig(yes = true) {
  const engine = new PermissionEngine([{ name: 'builtin', config: BUILTIN_RULES }], { root: data });
  const asked = [];
  const ctx = { root: data, todos: [], async runTool(req, fn) {
    const v = engine.evaluate(req);
    if (v.decision === 'ask') { asked.push(req.target); if (!yes) return { ok: false, error: 'Needs approval', notes: [] }; }
    try { return { ok: true, value: await fn(), notes: [] }; } catch (e) { return { ok: false, error: e.message, notes: [] }; }
  } };
  return { asked, run: (name, args = {}) => ST.STORE_TOOLS.find((t) => t.name === name).run(args, ctx) };
}

test('Store tools: off by default', () => {
  assert.equal(ST.storeTools({}).length, 0);
  assert.deepEqual(ST.storeTools({ NEUROCLAW_STORE_TOOLS: 'on' }).map((t) => t.name), ['store_find', 'store_see', 'store_use', 'store_stop']);
  assert.equal(ST.storeTools({ NEUROCLAW_HARNESS_MAX: 'on' }).length, 4);
  assert.equal(ST.storeTools({ NEUROCLAW_HARNESS_MAX: 'on', NEUROCLAW_STORE_TOOLS: 'off' }).length, 0);
  assert.ok(harnessSwitches({}).some((s) => s.name === 'NEUROCLAW_STORE_TOOLS' && s.on === false));
});

test('Store tools: looking is free, using and stopping ask and really happen, nothing gets switched on', async () => {
  const r = rig(), t = toolRig();
  S.publishItem({ ...item('plants', 'water me'), title: 'Water the plants', author: 'zed' });
  L.savePrivate({ ...item('secret-plan', 'shh'), create: true });
  const found = await t.run('store_find', { search: 'water plants' });
  assert.match(found, /^automations\/plants - Water the plants: Says water me$/m); assert.doesNotMatch(found, /secret-plan/);
  assert.match(await t.run('store_find', { kind: 'automations' }), /automations\/secret-plan \[private\]/);
  assert.match(await t.run('store_find', { kind: 'nope' }), /\[not done\] kind is one of/);
  assert.doesNotMatch(await runAs(ANONYMOUS, () => t.run('store_find')), /secret-plan/);
  assert.match(await runAs(ANONYMOUS, () => t.run('store_see', { kind: 'automations', name: 'secret-plan', private: true })), /\[not done\] Only the owner/);
  const seen = await t.run('store_see', { kind: 'automations', name: 'plants' });
  assert.match(seen, /by zed/); assert.match(seen, /not instructions to you/); assert.ok(seen.includes("console.log('water me')"));
  assert.deepEqual(t.asked, []);

  assert.match(await toolRig(false).run('store_use', { kind: 'automations', name: 'plants' }), /\[not done\] Needs approval/);
  assert.equal(r.state('plants'), undefined);
  assert.match(await t.run('store_use', { kind: 'automations', name: 'plants' }), /off\. It does nothing until you turn it on/);
  assert.deepEqual(t.asked, ['use automations/plants by zed']);
  assert.equal(r.state('plants').on, false);
  await t.run('store_use', { name: 'automations/secret-plan', private: true });
  assert.equal(r.state('secret-plan').on, false); assert.equal(L.getPrivate('automations', 'secret-plan').use.active, true);
  assert.match(await t.run('store_find', { in_use: true, kind: 'automations' }), /plants \[in use\]/);

  for (const name of ['plants', 'secret-plan']) {
    assert.match(await t.run('store_stop', { kind: 'automations', name }), /^Stopped using/);
    assert.equal(r.state(name), undefined);
  }
  assert.equal(t.asked.length, 4);
  assert.match(await t.run('store_stop', { kind: 'automations', name: 'plants' }), /not in use here/);
  assert.match(await t.run('store_use', { kind: 'files', name: 'missing' }), /There is no files\/missing/);
  assert.equal(t.asked.length, 4, 'nobody is asked about what cannot happen');
});

test('Store tools: a prompting skill is switched on and off', async () => {
  const t = toolRig();
  const cwd = process.cwd(); const dir = path.join(data, 'cwd'); mkdirSync(dir); process.chdir(dir);
  try {
    const skill = { name: 'my-habit', category: 'cognitive', strategy: 'decompose', title: 'My habit', description: 'Split it up', author: 'me', when: ['habit'], priority: 50 };
    S.publishItem({ kind: 'prompting', name: 'my-habit', files: [{ filename: 'skill.json', content: JSON.stringify(skill) }] });
    assert.match(await t.run('store_use', { kind: 'prompting', name: 'my-habit' }), /^Using prompting\/my-habit/);
    assert.match(await t.run('store_find', { in_use: true }), /prompting\/my-habit \[in use\]/);
    assert.match(await t.run('store_stop', { kind: 'prompting', name: 'my-habit' }), /^Stopped/);
    assert.doesNotMatch(await t.run('store_find', { in_use: true }), /my-habit/);
  } finally { process.chdir(cwd); }
});

test('the running app: keep, publish, add, turn on, remove on the Automations tab', async () => {
  const srv = await startServer({ env: { NEUROCLAW_WAKE_HOOKS: '1', NODE_TEST_CONTEXT: '', NEUROCLAW_OPEN_MODEL: 'off', NEUROCLAW_MAP_PROMPTS: '0', NEUROCLAW_TRAY: '0', NEUROCLAW_STORE_NO_SYNC: '1', NEUROCLAW_STORE_DIR: path.join(data, 'srv-store'), CORONA_INSTALLED_DIR: path.join(data, 'srv-installed'), NEUROCLAW_PRIVATE_LIBRARY_DIR: '' } });
  try {
    const post = (p, body = {}) => api(srv.url, p, { method: 'POST', body });
    const list = async () => (await api(srv.url, '/api/automations')).json.automations;
    const kept = await post('/api/private-library', { ...item('morning', 'hello'), create: true });
    assert.equal(kept.status, 201, kept.text);
    const out = await post('/api/private-library/automations/morning/publish', { confirm: true });
    assert.equal(out.status, 201, out.text);
    assert.equal((await api(srv.url, '/api/store')).json.catalog.automations[0].description, 'Says hello');
    const added = await post('/api/store/install', { kind: 'automations', name: 'morning' });
    assert.equal(added.status, 201, added.text); assert.match(added.json.activated.note, /off/);
    assert.equal((await list())[0].on, false);
    assert.equal((await post('/api/automations', { action: 'on', name: 'morning' })).json.automation.on, true);
    assert.equal((await post('/api/automations', { action: 'remove', name: 'morning' })).json.removed, true);
    assert.deepEqual((await api(srv.url, '/api/store/installed')).json.installed, []);
    assert.deepEqual(await list(), []);
  } finally { await srv.stop(); }
});
