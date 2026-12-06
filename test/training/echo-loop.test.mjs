/**
 * Tests for the echo loop (training/echo/loop.mjs): context phase, then snapshot phase, on a loop of neurons.
 * Node's built-in runner:  node --test "test/training/*.test.mjs"
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const E = '../../training/echo/';
const { byId } = await import(E + 'domains.mjs');
const { makeSample } = await import(E + 'echo.mjs');
const { echoLoopPhase, runEchoLoops } = await import(E + 'loop.mjs');
const { NeuronLoop } = await import(E + 'neuron-loop.mjs');

const music = byId('music');
const trainSet = (d, level, n) => Array.from({ length: n }, (_, i) => makeSample(d, 'echo', level, 100, i));

test('a model that repeats from the bytes in front of it passes both phases', async () => {
  const model = async (input) => input.slice(3);
  const r = await runEchoLoops(model, { domains: [music], level: 0, n: 8, passes: 5 });
  assert.equal(r.blockedAt, null);
  assert.equal(r.report[0].status, 'passed');
});

test('a model that cannot repeat is blocked at the context phase and never reaches the snapshot phase', async () => {
  const r = await runEchoLoops(async () => Uint8Array.of(0), { domains: [music], level: 0, n: 4, passes: 3 });
  assert.equal(r.blockedAt, 'music');
  assert.equal(r.report[0].snapshot, null);
  assert.match(r.report[0].status, /with context/);
});

test('a model that only works while it remembers is caught by the snapshot phase', async () => {
  // It copies the bytes it saw on the FIRST call (its "context") and ignores what it is shown afterwards.
  const mk = () => {
    let memory = null;
    const m = async (input, history) => {
      if (history.length === 0 && memory === null) memory = Array.from(input.slice(3));
      return Uint8Array.from(memory ?? input.slice(3));
    };
    m.snapshot = () => ({ memory });
    m.restore = (s) => { memory = s.memory; };
    return m;
  };
  const m = mk();
  const ctx = await echoLoopPhase(m, music, 0, { phase: 'context', n: 1, passes: 4 });
  assert.equal(ctx.pass, true, 'with context it looks perfect');
  const m2 = mk();
  // Warm it on tune 0, then ask for tune 1 from a snapshot of the warm state: it repeats tune 0, which is wrong.
  await m2(makeSample(music, 'echo', 0, 1, 0).input, []);
  const snap = await echoLoopPhase(m2, music, 0, { phase: 'snapshot', n: 3, passes: 2 });
  assert.equal(snap.pass, false);
});

test('a stateless model without snapshot/restore is labelled stateless in the snapshot phase', async () => {
  const r = await echoLoopPhase(async (i) => i.slice(3), music, 0, { phase: 'snapshot', n: 2, passes: 2 });
  assert.equal(r.stateless, true);
});

test('a loop of neurons learns to repeat; its feedback is one-hot; restore() wipes its context', async () => {
  const net = new NeuronLoop({ size: 32, seed: 3, rate: 0.2 });
  net.train(trainSet(music, 0, 40), { epochs: 12 });
  const model = net.asModel();
  const snap = model.snapshot();
  assert.ok(net.said.every((v) => v === 0), 'at rest every said-neuron is 0');
  const s = makeSample(music, 'echo', 0, 5, 0);
  const out = await model(s.input, []);
  assert.equal(out.length, s.target.length, 'it says each byte once: one out per byte in');
  assert.equal(net.said.filter((v) => v === 1).length, 1, 'exactly one said-neuron is 1');
  assert.equal(net.said.filter((v) => v === 0).length, 255, 'all the others are 0');
  assert.equal(net.lastSaid(), out[out.length - 1], 'the one that is 1 is the last byte it said');
  model.restore(snap);
  assert.ok(net.said.every((v) => v === 0), 'restore() leaves no context');
  const r = await runEchoLoops(model, { domains: [music], level: 0, seed: 7, n: 8, passes: 4 });
  assert.equal(r.blockedAt, null, JSON.stringify(r.report));
});

test('the extension builder runs the echo layer first: context, then snapshot', async (t) => {
  let ExtensionBuilder;
  // builder.js imports the compiled core (models && skills/core/*.js), which only exists in dist/: load the built copy.
  const built = new URL('../../dist/extension-builder/builder.js', import.meta.url);
  if (!existsSync(built)) { t.skip('backend not built (run node scripts/build-backend.mjs)'); return; }
  ({ ExtensionBuilder } = await import(built.href));
  const b = new ExtensionBuilder();
  const p = b.createProject('echo-first', 'first layer');
  assert.equal(b.getEchoLayer(p.id), null);
  const r = await b.trainEchoLayer(p.id, { domains: ['neurolang', 'coding'], level: 0, n: 6, passes: 4 });
  assert.ok(r, 'returns a result');
  assert.deepEqual(r.domains, ['neurolang', 'coding']);
  for (const row of r.report) assert.ok(row.context, 'every domain was tried with context first');
  assert.equal(b.getEchoLayer(p.id), r);
  assert.equal(await b.trainEchoLayer('nope'), null);
});
