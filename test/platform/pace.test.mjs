/**
 * The Neurons dial as response time (models && skills/core/open-model/pace.ts): the dial picks a time per piece and
 * the pacer keeps as many islands as still keep to it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { paceTarget, paceWords, SizePacer, PacedRun, paceLine, PACE_CLIENT_JS, islandsFloor } = await import(path.join(ROOT, 'dist', 'models && skills', 'core', 'open-model', 'pace.js'));

test('the dial maps to a time: whole AI from 50 up, faster the lower it goes, Instant as fast as it goes', () => {
  assert.equal(paceTarget(null), null);
  assert.equal(paceTarget(50), null);
  assert.equal(paceTarget(100), null);
  assert.equal(paceTarget(0), 50);
  assert.equal(paceTarget(100, true), 0);
  assert.equal(paceTarget(null, true), 0);
  const a = paceTarget(10), b = paceTarget(25), c = paceTarget(49);
  assert.ok(50 < a && a < b && b < c && c <= 1000, `${a} ${b} ${c}`);
  assert.equal(paceTarget(10, false, { NEUROCLAW_NEURONS_SHRINK: 'off' }), null);
  assert.equal(paceTarget(10, true, { NEUROCLAW_NEURONS_SHRINK: 'off' }), null);
  assert.equal(paceWords(null), 'the whole AI, no time limit');
  assert.equal(paceWords(0), 'as fast as it goes');
  assert.equal(paceWords(75), 'about 10 words/s');
});

test('the chat page reads the dial with the same rule', () => {
  const f = new Function(`${PACE_CLIENT_JS}; return { t: ncPaceTarget, w: ncPaceWords };`)();
  for (const v of [0, 5, 10, 20, 25, 33, 40, 49, 50, 80, 100]) assert.equal(f.t(v, false), paceTarget(v), `dial ${v}`);
  assert.equal(f.t(70, true), 0);
  for (const ms of [null, 0, 50, 75, 300, 1000]) assert.equal(f.w(ms), paceWords(ms));
});

test('the pacer keeps the most islands that keep to the time, learning the speed as it goes', () => {
  const p = new SizePacer(6, 1);
  assert.equal(p.pick(null), 6);
  assert.equal(p.pick(0), 1);
  assert.equal(p.pick(100), 6, 'nothing measured yet: start whole');
  // 6 islands take 140 ms a piece, 1 island takes 40 ms: a straight line between
  p.observe(6, 140); p.observe(1, 40);
  assert.equal(p.predict(3), 80);
  assert.equal(p.pick(100), 4);
  assert.equal(p.pick(30), 1, 'too fast for any size: the fewest');
  assert.equal(p.pick(1000), 6);
  // over the time: drop; comfortably under: back up one when it fits
  assert.equal(p.next(6, 100, 140), 4);
  assert.equal(p.next(4, 100, 60), 4, "5 islands would take 120 ms: stays");
  assert.equal(p.next(4, 125, 60), 5);
  assert.equal(p.next(5, 100, 95), 5);
});

test('a paced run sets the islands before each piece and hands the whole AI back at the end', () => {
  const p = new SizePacer(4, 1);
  p.observe(4, 200); p.observe(1, 50);
  const set = [];
  const run = new PacedRun(p, 120, (k) => set.push(k));
  assert.equal(set[0], 2);
  run.piece(); run.piece(); run.piece();
  const r = run.end();
  assert.equal(set[set.length - 1], null);
  assert.equal(r.islandsFull, 4);
  assert.ok(r.islandsAvg >= 1 && r.islandsAvg <= 4);
  assert.equal(r.targetMs, 120);
  assert.match(paceLine(r), /first word after .* words\/s \(asked: about 6\.3 words\/s\), .* of 4 islands a piece/);
  const dense = new PacedRun(null, 120, () => assert.fail('a dense model is never shrunk'));
  dense.piece();
  const d = dense.end();
  assert.equal(d.canShrink, false);
});

test('the AI never shrinks below half its islands (below that real Moonlight answered wrong or garbled)', () => {
  assert.equal(islandsFloor(6), 3);
  assert.equal(islandsFloor(8), 4);
  assert.equal(islandsFloor(2), 1);
  assert.equal(islandsFloor(1), 1);
});
