/**
 * The RSI icon, the goal and the two graphs on the Self-improvement page (interface/rsi-icon.ts,
 * interface/rsi-progress.ts, scripts/rsi-history.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dist, ensureBuilt } from './helpers.mjs';
import { recordRsiTry } from '../../scripts/rsi-history.mjs';
import { runOneCycle } from '../../scripts/self-improve.mjs';

ensureBuilt();
const { rsiIconSvg } = await import(dist('interface/rsi-icon.js'));
const P = await import(dist('interface/rsi-progress.js'));

const empty = { scoreboard: { targets: {} }, drills: { skills: {} }, attempts: [] };
const at = (i) => new Date(Date.UTC(2026, 10, 1) + i * 60000).toISOString();
const line = (i, kept, exam) => ({ at: at(i), kind: 'experiment', name: 't', kept, ...(exam === undefined ? {} : { exam }) });
const temp = (t) => { const d = mkdtempSync(path.join(tmpdir(), 'rsi-')); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };

test('a bigger goal draws a bigger bubble and a taller wave, inside the picture', () => {
  const measure = (goal) => {
    const svg = rsiIconSvg(goal);
    const [, cx, r] = svg.match(/nc-rsi-bubble"><circle cx="([\d.]+)" cy="50" r="([\d.]+)"/).map(Number);
    const ys = [...svg.match(/nc-rsi-wave" d="([^"]+)"/)[1].matchAll(/[ML][-\d.]+ ([-\d.]+)/g)].map((m) => Number(m[1]));
    assert.ok(cx + r <= 200 && 50 + r <= 100 && cx - r > 52, `the bubble fits and clears the box at ${goal}`);
    return { r, wave: Math.max(...ys) - Math.min(...ys) };
  };
  const sizes = [0, 25, 50, 75, 100].map(measure);
  for (let i = 1; i < sizes.length; i++) {
    assert.ok(sizes[i].r > sizes[i - 1].r);
    assert.ok(sizes[i].wave > sizes[i - 1].wave);
  }
  assert.equal(rsiIconSvg(500), rsiIconSvg(100));
  assert.ok(!rsiIconSvg(50).includes("'"), 'it can sit in a single-quoted string');
});

test('the icon function works on its own, as the page sends it to the browser', () => {
  assert.equal(new Function(`return (${rsiIconSvg.toString()})(40, 200)`)(), rsiIconSvg(40, 200));
});

test('no tries: no numbers and no points', () => {
  const p = P.rsiProgress(P.rsiTries(empty, [], []));
  assert.deepEqual(p.better, { window: 20, tries: 0, kept: 0, start: null, now: null, change: null, triesToCompare: 40, points: [] });
  assert.deepEqual(p.good, { window: 10, exams: 0, now: null, points: [] });
});

test('better at making itself better: the share of the last 20 tries that worked, against the first 20', () => {
  const log = Array.from({ length: 40 }, (_, i) => line(i, i < 20 ? i % 10 === 0 : i % 2 === 0)); // 2 of 20, then 10 of 20
  const p = P.rsiProgress(P.rsiTries(empty, log, [])).better;
  assert.equal(p.start, 10);
  assert.equal(p.now, 50);
  assert.equal(p.change, 40);
  assert.equal(p.points.length, 21);
  const early = P.rsiProgress(P.rsiTries(empty, log.slice(0, 30), [])).better;
  assert.equal(early.change, null, 'windows that overlap are not compared');
  assert.equal(early.triesToCompare, 10);
});

test('how good it is: the average of the last 10 exams', () => {
  const log = Array.from({ length: 12 }, (_, i) => line(i, false, i < 2 ? 0 : 0.5));
  const p = P.rsiProgress(P.rsiTries(empty, [...log, line(20, false)], [])).good;
  assert.equal(p.exams, 12);
  assert.equal(p.now, 50);
  assert.equal(p.points[0].percent, 0);
});

test('a try in both the log and the old ledgers counts once, and old tries are judged by the old rule', () => {
  const ledgers = {
    scoreboard: { targets: { t: { history: [
      { at: at(0), ok: true, score: 0.5, runnerOk: true },
      { at: at(1), ok: true, score: 0.5, runnerOk: true, examScore: 0.2, examPassed: true },
      { at: at(2), ok: true, score: 0.9, runnerOk: true, examScore: 0, examPassed: false, examFailureReason: 'crashed' },
      { at: at(3), ok: true, score: 0.8, runnerOk: true, examScore: 0.3, examPassed: true, rewarded: true },
    ] } } },
    drills: { skills: { math: { history: [{ at: at(4), ok: true, improved: true }, { at: at(5), ok: false }] } } },
    attempts: [],
  };
  const tries = P.rsiTries(ledgers, [line(3, true, 0.3)], [{ date: '2026-12-23', page: 'MoE.md', kept: true }, { date: '2026-12-24T06', page: 'A.md', kept: false }, { date: 'nonsense' }]);
  assert.deepEqual(tries.map((t) => t.kept), [true, false, false, true, true, false, true, false]);
  assert.deepEqual(tries.map((t) => t.exam), [undefined, 0.2, undefined, 0.3, undefined, undefined, undefined, undefined]);
});

test('long histories are thinned but keep both ends', () => {
  const log = Array.from({ length: 3000 }, (_, i) => line(i, false, 0.1));
  const { points } = P.rsiProgress(P.rsiTries(empty, log, [])).good;
  assert.equal(points.length, 240);
  assert.equal(points[0].n, 1);
  assert.equal(points.at(-1).n, 3000);
});

test('the goal: the exam bar until one is set, then what was saved; bad ones are refused', (t) => {
  const file = path.join(temp(t), 'deep', 'rsi-goal.json');
  assert.deepEqual(P.readGoal(file, 15), { text: '', target: 15, set: false });
  assert.equal(P.examBar({ NEUROCLAW_EXAM_PASS_THRESHOLD: '0.4' }), 40);
  assert.equal(P.examBar({}), 15);
  for (const bad of [null, {}, { target: 0 }, { target: 101 }, { target: 5.5 }, { target: '50' }, { target: 50, text: 'x'.repeat(201) }, { target: 50, text: 3 }]) assert.equal(P.saveGoal(file, bad), null);
  assert.deepEqual(P.saveGoal(file, { target: 60, text: ' pass everything ' }), { text: 'pass everything', target: 60, set: true });
  assert.deepEqual(P.readGoal(file), { text: 'pass everything', target: 60, set: true });
});

test('the history file: one line a try, cut to the newest lines when it gets big', (t) => {
  const board = path.join(temp(t), 'board.json');
  for (let i = 0; i < 30; i++) recordRsiTry(board, line(i, false), { maxBytes: 1000, keepLines: 5 });
  const rows = P.readJsonLines(path.join(path.dirname(board), 'rsi-history.jsonl'));
  assert.ok(rows.length < 30);
  assert.equal(rows.at(-1).at, at(29));
  assert.deepEqual(P.jsonLines('{"a":1}\n{"b":'), [{ a: 1 }]);
});

test('a real cycle writes its try to the history, kept or not', async (t) => {
  const scoreboardPath = path.join(temp(t), 'board.json');
  const run = (examScore) => runOneCycle({
    scoreboardPath, push: false, rand: () => 0.5,
    targets: [{ script: 'fake.mjs', metric: (s) => s.score }],
    deps: { sandbox: (fn) => fn('/nowhere'), train: () => ({ ok: true, summary: { score: 0.5 } }), runnerGate: () => ({ ok: true, passed: 1 }), examGate: () => ({ ok: true, examScore }) },
  });
  assert.equal((await run(0.01)).rewarded, false);
  // A real try takes minutes. Two in one millisecond would count as the same one.
  await new Promise((r) => setTimeout(r, 5));
  await new Promise((r) => setTimeout(r, 5)); // a real try takes minutes; two in one millisecond would count as one
  assert.equal((await run(0.4)).rewarded, true);
  const rows = P.readJsonLines(path.join(path.dirname(scoreboardPath), 'rsi-history.jsonl'));
  assert.deepEqual(rows.map((r) => [r.name, r.kept, r.exam]), [['fake.mjs', false, 0.01], ['fake.mjs', true, 0.4]]);
  const board = JSON.parse(readFileSync(scoreboardPath, 'utf8'));
  assert.deepEqual(P.rsiTries({ ...empty, scoreboard: board }, rows, []).length, 2);
});
