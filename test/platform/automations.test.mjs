/**
 * TypeScript automations (interface/workbench/automations.ts): real .ts files run by a real Bun and a real Node, set
 * off by real wake hooks. The AI is a stand-in; everything else is what runs for people.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

const data = tempDir('autos-data-');
process.env.CORONA_DATA_DIR = data;
process.env.NEUROCLAW_ATLAS_HOME = path.join(data, 'atlas');
for (const k of ['NEUROCLAW_WAKE_HOOKS', 'NEUROCLAW_AUTOMATIONS', 'NEUROCLAW_AUTONOMY_LEVEL']) delete process.env[k];
ensureBuilt();
const W = await import(dist('interface/workbench/wake-hooks.js'));
const A = await import(dist('interface/workbench/autonomy.js'));
const T = await import(dist('interface/workbench/automations.js'));
after(() => removeDir(data));

let n = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 10_000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`waited too long for ${fn}`); await sleep(30); } };
function rig(extra = {}) {
  const dir = path.join(data, `case-${++n}`); mkdirSync(dir, { recursive: true });
  const deps = A.autonomyIn(dir, path.join(dir, 'atlas'));
  const clock = { t: Date.now() }, did = { asked: [], tasks: [], shown: [], woke: [] };
  let autos = null;
  const hub = new W.WakeHub({ dataDir: dir, autonomy: () => deps, now: () => clock.t, wake: (t) => { did.woke.push(t); }, automation: (...a) => autos.fired(...a) });
  autos = new T.Automations({
    hub: () => hub, dataDir: dir, autonomy: () => deps,
    doors: { ask: async (p) => { did.asked.push(p); return `answer to ${p}`; }, task: (t) => { did.tasks.push(t); }, notify: (a, b) => { did.shown.push([a, b]); } },
    ...extra,
  });
  return { dir, deps, clock, did, hub, autos };
}
const every = (body, more = '') => `import type { Event, NeuroClaw } from './neuroclaw';
export const when = { kind: 'every', minutes: 5 };
${more}
export default async function (event: Event, nc: NeuroClaw): Promise<void> { ${body} }
`;

for (const name of ['bun', 'node']) {
  const rt = T.runtimeFor(name);
  test(`${name}: a real TypeScript file runs, with nc.ask, notify, task, sh and state`, { skip: rt ? false : `no ${name} that reads TypeScript here` }, async () => {
    const r = rig({ runtime: () => rt });
    r.autos.save('all', every(`
      const n: number = (nc.state.n ?? 0) + 1; nc.state.n = n;
      console.log('run', n, Mood.Good, event.why);
      process.stdout.write('no newline');
      await nc.notify('Hi', await nc.ask('a question'));
      await nc.task('do the thing');
      const ls = await nc.sh('echo out; exit 3');
      console.log(JSON.stringify(ls));`, 'enum Mood { Good = "good" }'));
    const one = await r.autos.runNow('all');
    assert.equal(one.error, undefined);
    assert.match(one.output, /run 1 good you pressed Run now/);
    assert.match(one.output, /no newline/);
    assert.match(one.output, /\{"ok":false,"code":3,"stdout":"out\\n","stderr":""\}/);
    assert.match((await r.autos.runNow('all')).output, /run 2/, 'state is kept between runs');
    assert.deepEqual(r.did.shown[0], ['Hi', 'answer to a question']);
    assert.equal(r.did.tasks[0], 'do the thing');
    const bad = every('').replace('export const when', 'throw new Error("broken on purpose"); export const when');
    r.autos.save('bad', bad);
    assert.match((await r.autos.runNow('bad')).error, /broken on purpose/);
    assert.deepEqual(readdirSync(path.join(r.autos.dir, 'running')), [], 'nothing is left behind');
  });
}

test('off until the owner turns it on; then the trigger runs it without waking the AI; a change stops it', async () => {
  const r = rig();
  const mark = path.join(r.dir, 'mark');
  const code = every(`const fs = await import('node:fs'); fs.appendFileSync(${JSON.stringify(mark)}, event.kind + '\\n');`, `import { appendFileSync } from 'node:fs'; appendFileSync(${JSON.stringify(`${mark}-loaded`)}, 'x');`);
  assert.deepEqual(r.autos.save('tick', code), { name: 'tick', problem: null });
  assert.equal(existsSync(`${mark}-loaded`), false, 'saving runs nothing');
  r.clock.t += 3600_000; await r.hub.tick();
  assert.equal(r.autos.runs().length, 0);

  const on = await r.autos.turnOn('tick');
  assert.equal(on.on, true); assert.equal(on.kind, 'every'); assert.ok(on.next);
  assert.equal(existsSync(mark), false, 'turning on does not run the function');
  r.clock.t += 6 * 60_000;
  assert.equal((await r.hub.tick())[0].fired, true);
  await until(() => r.autos.runs('tick').length === 1);
  assert.equal(readFileSync(mark, 'utf8'), 'every\n');
  assert.equal(r.did.woke.length, 0); assert.equal(r.deps.agenda.list().length, 0);

  appendFileSync(path.join(r.autos.dir, 'tick.ts'), '\n// changed by something else\n');
  assert.equal(r.autos.list()[0].changed, true); assert.equal(r.autos.list()[0].on, false);
  r.clock.t += 6 * 60_000;
  assert.match((await r.hub.tick())[0].why, /changed since you turned it on/);
  await sleep(100); assert.equal(r.autos.runs('tick').length, 1);
  await r.autos.turnOn('tick');
  r.clock.t += 6 * 60_000; await r.hub.tick();
  await until(() => r.autos.runs('tick').length === 2);
  assert.equal(r.hub.list().length, 1, 'turning on again replaces the trigger');
  r.autos.turnOff('tick');
  r.clock.t += 6 * 60_000; assert.equal((await r.hub.tick()).length, 0);
  assert.equal(r.autos.remove('tick'), true);
  assert.equal(r.hub.list().length, 0); assert.equal(r.autos.list().length, 0);
  assert.equal(readdirSync(path.join(r.autos.dir, 'removed')).length, 1, 'the file is kept');
});

test('files: every file that lands is handled, one run at a time; the starter sorts downloads', async () => {
  const r = rig();
  const box = path.join(r.dir, 'Downloads'); mkdirSync(box);
  const starter = T.STARTERS.find((s) => s.id === 'tidy-downloads').code;
  r.autos.save('tidy', starter.replace("'~/Downloads'", JSON.stringify(box)));
  r.hub.start();
  try {
    await r.autos.turnOn('tidy');
    writeFileSync(path.join(box, 'a.png'), 'a'); writeFileSync(path.join(box, 'b.pdf'), 'b'); writeFileSync(path.join(box, 'c.xyz'), 'c');
    await until(() => existsSync(path.join(box, 'Pictures', 'a.png')) && existsSync(path.join(box, 'Documents', 'b.pdf')));
    assert.ok(existsSync(path.join(box, 'c.xyz')), 'an unknown type is left alone');
    await until(() => r.autos.list()[0].running === false);
    assert.ok(r.autos.runs().every((x) => x.ok), JSON.stringify(r.autos.runs()));
  } finally { r.hub.stop(); }
});

test('every starter reads as TypeScript and can be turned on', async () => {
  const r = rig();
  for (const s of T.STARTERS) {
    const code = s.code.replace("'~/Downloads'", JSON.stringify(r.dir));
    assert.equal(r.autos.save(s.id, code).problem, null, s.id);
    assert.equal((await r.autos.turnOn(s.id)).on, true, s.id);
  }
});

test('the time limit, the kill switch, a crash and a missing trigger', async () => {
  const r = rig({ minuteMs: 500 });
  r.autos.save('slow', every('await new Promise((r) => setTimeout(r, 60_000));', 'export const minutes = 1;'));
  await r.autos.turnOn('slow');
  const t0 = Date.now();
  assert.match((await r.autos.runNow('slow')).error, /ran longer than 1 minute,/);
  assert.ok(Date.now() - t0 < 8000);

  const k = rig();
  k.autos.save('slow', every('console.log("began"); await new Promise((r) => setTimeout(r, 60_000));'));
  const run = k.autos.runNow('slow');
  await sleep(700); A.killAutonomy('test', k.deps);
  assert.match((await run).error, /kill switch/);
  await assert.rejects(k.autos.runNow('slow'), /kill switch/);
  A.resumeAutonomy(k.deps);
  k.autos.save('exit', every('process.exit(4);'));
  assert.match((await k.autos.runNow('exit')).error, /ended early \(exit 4\)/);
  assert.ok(k.deps.log.list().some((e) => e.kind === 'automation-failed'));
  k.autos.save('nothing', 'export default function () {}');
  await assert.rejects(k.autos.turnOn('nothing'), /export const when/);
  k.autos.save('odd', "export const when = { kind: 'teleport' }; export default function () {}");
  await assert.rejects(k.autos.turnOn('odd'), /kind must be one of/);
  assert.equal(k.hub.list().length, 0);
});

test('one that keeps setting itself off is turned off', async () => {
  const r = rig();
  r.autos.save('loop', every(''));
  await r.autos.turnOn('loop');
  let last;
  for (let i = 0; i < 101; i++) last = r.hub.fire('run-loop', 'again');
  assert.equal(last.fired, false);
  assert.equal(r.autos.list()[0].on, false);
  r.autos.stop();
});

test('its environment is plain, and packages are never fetched', async () => {
  process.env.MY_SECRET_TOKEN = 'do-not-leak';
  const r = rig();
  r.autos.save('env', every('console.log("token:", process.env.MY_SECRET_TOKEN);'));
  assert.match((await r.autos.runNow('env')).output, /token: undefined/);
  delete process.env.MY_SECRET_TOKEN;
  r.autos.save('pkg', every('await import(["left", "pad"].join("-"));'));
  assert.match((await r.autos.runNow('pkg')).error, /left-pad/);
});

test('names, links and the AI: it writes, only the owner turns on', async () => {
  const r = rig();
  for (const bad of ['../x', 'a/b', '', 'A b']) assert.throws(() => r.autos.save(bad, every('')), /name/);
  const outside = path.join(r.dir, 'outside.ts'); writeFileSync(outside, 'keep');
  mkdirSync(r.autos.dir, { recursive: true }); symlinkSync(outside, path.join(r.autos.dir, 'link.ts'));
  assert.equal(r.autos.read('link'), null);
  r.autos.save('link', every('')); assert.equal(readFileSync(outside, 'utf8'), 'keep', 'a link is replaced, not followed');

  const tools = T.automationTools(() => r.autos);
  const ctx = { root: data, todos: [], runTool: async (_r, fn) => ({ ok: true, value: await fn(), notes: [] }) };
  const make = tools.find((t) => t.name === 'make_automation');
  assert.match(await make.run({ name: 'Tidy up!', code: every('') }, ctx), /Saved ai-tidy-up\. It is off until the owner/);
  assert.match(await make.run({ name: 'Tidy up', code: 'const x: = 3' }, ctx), /does not read as TypeScript/);
  assert.match(await tools.find((t) => t.name === 'list_automations').run({}, ctx), /ai-tidy-up \[off\]/);
  assert.deepEqual(tools.map((t) => t.name), ['make_automation', 'list_automations'], 'no tool turns one on');
  assert.equal(r.hub.list().length, 0);
});

test('NEUROCLAW_AUTOMATIONS=0 switches them off', async () => {
  const r = rig({ env: { NEUROCLAW_AUTOMATIONS: '0' } });
  r.autos.save('x', every(''));
  await assert.rejects(r.autos.turnOn('x'), /switched off/);
});

test('the running app: save, turn on, run, and a webhook that sets one off', async () => {
  const srv = await startServer({ env: { NEUROCLAW_WAKE_HOOKS: '1', NODE_TEST_CONTEXT: '', NEUROCLAW_OPEN_MODEL: 'off', NEUROCLAW_MAP_PROMPTS: '0', NEUROCLAW_TRAY: '0' } });
  try {
    const j = (p, body) => fetch(srv.url + p, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}).then(async (r) => ({ status: r.status, body: await r.json() }));
    const first = await j('/api/automations');
    assert.equal(first.body.on, true); assert.equal(first.body.starters.length, T.STARTERS.length);
    const code = "export const when = { kind: 'webhook' };\nexport default async (event: { detail: string }) => { console.log('got', event.detail); };\n";
    assert.equal((await j('/api/automations', { action: 'save', name: 'Build done', code })).body.name, 'build-done');
    const on = await j('/api/automations', { action: 'on', name: 'build-done' });
    assert.equal(on.body.automation?.on, true, JSON.stringify(on.body));
    const { token, url } = (await j('/api/wake-hooks', { action: 'token', id: on.body.automation.webhook })).body;
    const hit = await fetch(srv.url + url, { method: 'POST', headers: { 'X-Wake-Token': token }, body: 'build 7 passed' });
    assert.equal(hit.status, 202);
    const last = await until(async () => (await j('/api/automations')).body.automations[0].last);
    assert.equal(last.output, 'got build 7 passed'); assert.equal(last.ok, true);
    assert.equal((await j('/api/automations', { action: 'run', name: 'build-done' })).body.run.ok, true);
    assert.equal((await j('/api/automations', { action: 'on', name: 'missing' })).status, 400);
  } finally { await srv.stop(); }
});
