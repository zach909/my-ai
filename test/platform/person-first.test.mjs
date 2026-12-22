/**
 * A person's message is answered first and on time (Zach, Dec 22: "hi" took 12 hours):
 *   - it goes ahead of background work, which steps aside and starts again (OpenBrain.enqueue)
 *   - its time limit counts from when it was sent, waiting included
 *   - where the model is downloaded to: SSD, memory, or memory when the SSD is full (NEUROCLAW_MODEL_STORE)
 * Needs `node scripts/build-backend.mjs`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dist } from './helpers.mjs';

const { OpenBrain, modelStore, modelsRoot, ramRoot, personTimeLeft } = await import(dist('models && skills/core/open-model/open-brain.js'));
const { runForPerson, personWaiting } = await import(dist('models && skills/core/ai-lane.js'));
const { chooseExpertFormat } = await import(dist('models && skills/core/open-model/kimi-convert.js'));

/** An OpenBrain whose model thread is this script: each job takes `ms`, and stops when told to, as the worker does. */
function fakeBrain(ms = 40) {
  const b = new OpenBrain();
  b.status = { state: 'ready', model: 'test', detail: 'ready' };
  const log = [];
  b.call = async (msg) => {
    const id = b.nextId++, what = msg.type === 'chat' ? msg.turns.at(-1).content : msg.type;
    log.push(`start ${what}`);
    for (let t = 0; t < ms; t += 5) {
      await new Promise((r) => setTimeout(r, 5));
      if (Atomics.load(b.cancel, 0) === id) { log.push(`stop ${what}`); return { text: '', stoppedBy: 'stopped' }; }
    }
    log.push(`end ${what}`);
    return { text: `re: ${what}`, stoppedBy: 'end', options: msg.options };
  };
  return { b, log };
}
const say = (content) => [{ role: 'user', content }];

test('a person goes ahead of background work: the running job steps aside, then starts again and still gets its answer', async () => {
  const { b, log } = fakeBrain();
  const jobs = [b.chat(say('hive 1')), b.chat(say('hive 2'))];
  await new Promise((r) => setTimeout(r, 12));
  const hi = await runForPerson(() => b.chat(say('hi')));
  assert.equal(hi.text, 're: hi');
  assert.deepEqual(log, ['start hive 1', 'stop hive 1', 'start hi', 'end hi']);
  assert.deepEqual((await Promise.all(jobs)).map((r) => r.text), ['re: hive 1', 're: hive 2']);
});

test('one person does not stop another, and a job made to step aside again and again is left to finish', async () => {
  const { b, log } = fakeBrain(20);
  const both = await Promise.all([runForPerson(() => b.chat(say('a'))), runForPerson(() => b.chat(say('b')))]);
  assert.deepEqual(both.map((r) => r.text), ['re: a', 're: b']);
  assert.deepEqual(log, ['start a', 'end a', 'start b', 'end b']);
  const job = b.chat(say('long'));
  for (let i = 0; i < 8; i++) { await new Promise((r) => setTimeout(r, 7)); await runForPerson(() => b.chat(say(`q${i}`))); }
  assert.equal((await job).text, 're: long');
  assert.equal(log.filter((l) => l === 'stop long').length <= 5, true);
});

test('a net skill grown from a person\'s message is still background work', async () => {
  const { b, log } = fakeBrain();
  const skill = runForPerson(() => b.makeNetSkill('notes', ['one', 'two']));
  await new Promise((r) => setTimeout(r, 12));
  await runForPerson(() => b.chat(say('hi')));
  assert.deepEqual(log.slice(0, 4), ['start netskill-make', 'stop netskill-make', 'start hi', 'end hi']);
  await skill;
});

test('the time limit of a person\'s reply counts from when they asked', async () => {
  assert.equal(personTimeLeft(), undefined);
  assert.equal(personWaiting(), false);
  await runForPerson(async () => {
    const a = personTimeLeft();
    assert.ok(a <= 5 * 60_000 - 15_000 && a > 4 * 60_000, `${a}`);
    await new Promise((r) => setTimeout(r, 60));
    assert.ok(runForPerson(() => personTimeLeft()) <= a - 50, 'a step inside the turn does not start the clock again');
  });
  const { b } = fakeBrain(60);
  const asked = Date.now();
  const [, second] = await runForPerson(() => Promise.all([b.chat(say('a')), b.chat(say('b'), { deadlineMs: 5000 })]));
  assert.ok(second.options.deadline <= asked + 5030, 'waiting its turn is part of the time');
});

test('where the model goes: the SSD by default, memory when chosen, and refused when memory cannot hold it', () => {
  const keep = { c: process.env.CORONA_DATA_DIR, s: process.env.NEUROCLAW_MODEL_STORE };
  const dir = mkdtempSync(path.join(tmpdir(), 'nc-store-'));
  try {
    process.env.CORONA_DATA_DIR = dir;
    assert.equal(modelStore({}), 'auto');
    assert.equal(modelStore({ NEUROCLAW_MODEL_STORE: 'RAM' }), 'ram');
    assert.equal(modelStore({ NEUROCLAW_MODEL_STORE: 'floppy' }), 'auto');
    mkdirSync(path.join(dir, 'config'));
    writeFileSync(path.join(dir, 'config', 'settings.json'), JSON.stringify({ model: { store: 'ram' } }));
    assert.equal(modelStore({}), 'ram', 'the choice on the Settings page');
    assert.equal(modelStore({ NEUROCLAW_MODEL_STORE: 'ssd' }), 'ssd', 'the flag wins');
    process.env.NEUROCLAW_MODEL_STORE = 'ram';
    assert.equal(modelsRoot(), ramRoot());
    assert.match(ramRoot(), /^\/dev\/shm\//);
    process.env.NEUROCLAW_MODEL_STORE = 'auto';
    assert.notEqual(modelsRoot(), ramRoot());
    const big = chooseExpertFormat(path.join(ramRoot(), 'too-big'), { q2: 9e14, q4: 9e14, q8: 9e14, mx4: 9e14 });
    assert.equal(big.format, null);
  } finally {
    for (const [k, v] of [['CORONA_DATA_DIR', keep.c], ['NEUROCLAW_MODEL_STORE', keep.s]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    rmSync(dir, { recursive: true, force: true });
  }
});
