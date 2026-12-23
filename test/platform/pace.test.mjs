/**
 * The time limit as response time (models && skills/core/open-model/pace.ts): the Neurons dial no longer touches
 * time (Zach, Dec 23); the person's time limit is spread over the pieces to come and the pacer keeps as many islands
 * as still keep to it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { paceTarget, paceWords, SizePacer, PacedRun, paceLine, PACE_CLIENT_JS, islandsFloor, readTime, parseTimeLimit } = await import(path.join(ROOT, 'dist', 'models && skills', 'core', 'open-model', 'pace.js'));

test('the Neurons dial no longer sets a time: only Instant (as fast as it goes) or a limit does', () => {
  assert.equal(paceTarget(), null);
  assert.equal(paceTarget(false), null);
  assert.equal(paceTarget(true), 0);
  assert.equal(paceTarget(true, { NEUROCLAW_NEURONS_SHRINK: 'off' }), null);
  assert.equal(paceWords(null), 'the whole AI, no time limit');
  assert.equal(paceWords(0), 'as fast as it goes');
  assert.equal(paceWords(75), 'about 10 words/s');
});

test('a typed time is read the same on the server and on the chat page', () => {
  const cases = { '30s': 30000, '2m': 120000, '2m 30s': 150000, '1h': 3600000, '1:30': 90000, '1:00:05': 3605000, '90': 90000, '~2m': 120000, '1.5 min': 90000, '45 seconds': 45000, '': null, 'soon': null, '2 parsecs': null, '5m!': null };
  const f = new Function(`${PACE_CLIENT_JS}; return { r: ncReadTime, w: ncPaceWords };`)();
  for (const [t, ms] of Object.entries(cases)) {
    assert.equal(readTime(t), ms, t);
    assert.equal(f.r(t), ms, `page: ${t}`);
  }
  for (const ms of [null, 0, 50, 75, 300, 1000]) assert.equal(f.w(ms), paceWords(ms));
  assert.equal(parseTimeLimit(30000), 30000);
  assert.equal(parseTimeLimit('5000'), 5000);
  assert.equal(parseTimeLimit(10), 1000, 'one second at least');
  assert.equal(parseTimeLimit(1e12), 24 * 3600e3, 'a day at most');
  for (const v of [null, undefined, 0, -5, 'x', NaN, Infinity, {}]) assert.equal(parseTimeLimit(v), null, String(v));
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

test('a time limit is spread over the pieces to come: tight shrinks, roomy stays whole, and it is never passed', () => {
  // 4 islands: 200 ms a piece; 2 (the floor): 100 ms. Replies run about 10 pieces.
  const p = new SizePacer(4, 2);
  p.observe(4, 200); p.observe(2, 100);
  p.replyPieces = 10;
  const now = Date.now();
  const roomy = new PacedRun(p, null, () => {}, { deadlineAt: () => now + 60000, maxPieces: 100 });
  assert.equal(roomy.islands, 4, '60 s for 10 pieces: the whole AI');
  const tight = new PacedRun(p, null, () => {}, { deadlineAt: () => now + 1200, maxPieces: 100 });
  assert.ok(tight.targetNow() <= 120, `${tight.targetNow()}`);
  assert.equal(tight.islands, 2, '1.2 s for 10 pieces: as small as it may go');
  const past = new PacedRun(p, null, () => {}, { deadlineAt: () => now - 1 });
  assert.equal(past.targetNow(), 0, 'out of time: as fast as it goes');
  // reading a long message counts too
  const long = new PacedRun(p, null, () => {}, { deadlineAt: () => now + 3000, promptPieces: 1000, maxPieces: 100 });
  assert.ok(long.targetNow() < 3000 / 10, 'part of the time goes to reading');
});

test('the person may change the limit while it writes: the next piece follows it', () => {
  const p = new SizePacer(4, 2);
  p.observe(4, 200); p.observe(2, 100);
  p.replyPieces = 10;
  let at = Date.now() + 60000;
  const set = [];
  const run = new PacedRun(p, null, (k) => set.push(k), { deadlineAt: () => at, maxPieces: 100 });
  run.piece(); // read the message
  assert.equal(run.islands, 4);
  at = Date.now() + 500; // the person: "answer in half a second"
  run.piece();
  assert.equal(run.islands, 2);
  at = null; // the person: no limit
  run.piece();
  assert.equal(run.islands, 4);
  const r = run.end();
  assert.equal(r.limitMs, null);
  assert.equal(set[set.length - 1], null);
});

test('a reply cut by the limit says so; one that finished in time teaches how long replies are', () => {
  const p = new SizePacer(4, 2);
  p.observe(4, 1); p.observe(2, 1);
  const cut = new PacedRun(p, null, () => {}, { deadlineAt: () => Date.now() - 10 });
  cut.piece(); cut.piece();
  const c = cut.end();
  assert.equal(c.cutAtLimit, true);
  assert.match(paceLine(c), /asked: within .*ended at the limit/);
  const before = p.replyPieces;
  const ok = new PacedRun(p, null, () => {}, { deadlineAt: () => Date.now() + 60000 });
  for (let i = 0; i < 6; i++) ok.piece();
  ok.finished();
  const o = ok.end();
  assert.equal(o.cutAtLimit, false);
  assert.ok(o.limitMs > 59000);
  assert.ok(p.replyPieces < before, 'a 5-piece reply pulls the typical length down');
  // a computer never timed, with a limit: it starts small so the first reply keeps to it
  const fresh = new SizePacer(6, 3);
  assert.equal(new PacedRun(fresh, null, () => {}, { deadlineAt: () => Date.now() + 5000 }).islands, 3);
  assert.equal(new PacedRun(fresh, null, () => {}).islands, 6, 'no limit: whole');
});
