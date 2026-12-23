/**
 * The daily improvement job (scripts/daily-improve.mjs, scripts/daily-publish.mjs): the split is fixed, the page
 * rotates, the bar is strict, and nothing is ever aimed at main.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { splitOf, paragraphs, pickPage, examVerdict, MIN_GAIN, slotOf } = await import(path.join(ROOT, 'scripts', 'daily-improve.mjs'));
const { dayBranch } = await import(path.join(ROOT, 'scripts', 'daily-publish.mjs'));

test('paragraphs split the same way every time, about 70/15/15', () => {
  const ps = Array.from({ length: 2000 }, (_, i) => `paragraph number ${i} about something the AI should learn here`);
  const count = { train: 0, check: 0, exam: 0 };
  for (const p of ps) { assert.equal(splitOf(p), splitOf(p)); count[splitOf(p)]++; }
  assert.ok(count.train > 1250 && count.train < 1550, JSON.stringify(count));
  assert.ok(count.check > 200 && count.exam > 200, JSON.stringify(count));
  assert.deepEqual(paragraphs('short\n\nThis paragraph is long enough to be kept as a lesson.\n\n\n  Another long enough paragraph here, kept too.  '), ['This paragraph is long enough to be kept as a lesson.', 'Another long enough paragraph here, kept too.']);
});

test('the page rotates by day and skips pages already learned', () => {
  const pages = ['A.md', 'B.md', 'C.md'];
  const seen = new Set(['2026-12-24', '2026-12-25', '2026-12-26'].map((d) => pickPage(pages, [], d)));
  assert.equal(seen.size, 3, 'three days, three pages');
  for (let d = 1; d <= 9; d++) assert.notEqual(pickPage(pages, ['B.md'], `2027-01-0${d}`), 'B.md');
  assert.equal(pickPage(pages, pages, '2026-12-24'), null);
});

test('the bar: a real gain beyond noise, never a tie or a lucky few pieces', () => {
  const base = Array.from({ length: 400 }, (_, i) => 2 + Math.sin(i));
  assert.equal(examVerdict(base, base).passes, false, 'no change is not an improvement');
  assert.equal(examVerdict(base, base.map((x) => x - MIN_GAIN / 2)).passes, false, 'below the least gain');
  assert.equal(examVerdict(base, base.map((x) => x - 0.05)).passes, true, 'a clear, even gain');
  // a big average driven by noise: half much better, half much worse
  const noisy = base.map((x, i) => x + (i % 2 ? 1.5 : -1.52));
  assert.equal(examVerdict(base, noisy).passes, false, 'noise is not a gain');
  assert.equal(examVerdict([2], [1]).passes, false, 'one piece proves nothing');
});

test('kept days go to a daily branch, beta and a pull request: never to main', () => {
  assert.equal(dayBranch('2026-12-24'), 'daily/2026-12-24');
  assert.throws(() => dayBranch('main'));
  const pub = readFileSync(path.join(ROOT, 'scripts', 'daily-publish.mjs'), 'utf8');
  assert.doesNotMatch(pub, /refs\/heads\/main|HEAD:main/);
  const wf = readFileSync(path.join(ROOT, '.github', 'workflows', 'daily-improvement.yml'), 'utf8');
  for (const m of wf.matchAll(/uses:\s*(\S+)/g)) assert.match(m[1], /^actions\/(checkout|upload-artifact)@/, 'only the allowed actions');
});

test('one run per 6 hours: four slots a day, each with its own page and branch', () => {
  assert.equal(slotOf(new Date('2026-12-24T05:59:00Z')), '2026-12-24T00');
  assert.equal(slotOf(new Date('2026-12-24T06:00:00Z')), '2026-12-24T06');
  assert.equal(slotOf(new Date('2026-12-24T23:10:00Z')), '2026-12-24T18');
  const pages = ['A.md', 'B.md', 'C.md', 'D.md', 'E.md'];
  const day = ['T00', 'T06', 'T12', 'T18'].map((h) => pickPage(pages, [], `2026-12-24${h}`));
  assert.equal(new Set(day).size, 4, 'four runs in a day try four pages');
  assert.equal(dayBranch('2026-12-24T06'), 'daily/2026-12-24T06');
  assert.throws(() => dayBranch('2026-12-24T06; rm'));
});
