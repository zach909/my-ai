// The run clock (models && skills/core/run-clock.ts): the timer that rolls up from seconds to months, the time-left
// guess, and where it shows (the chat bubble, the quick-ask popup, the terminal chat, the autonomy panel). Also: the
// popup never turns into a browser (its pill asks for the main window instead of loading the app inside the popup).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dist = (p) => path.join(ROOT, 'dist', p);
const { formatSpan, spanWords, estimateRemaining, ruleGuess, RunClock } = await import(dist('models && skills/core/run-clock.js'));
const { CHAT_KIT_CLIENT_JS } = await import(dist('interface/chat-kit.js'));
const { pillPage } = await import(dist('interface/pill-page.js'));

const S = 1000, M = 60 * S, H = 60 * M, D = 24 * H;

test('the time rolls up from seconds to minutes, hours, days, weeks, months and years', () => {
  assert.equal(formatSpan(0), '0s');
  assert.equal(formatSpan(45 * S), '45s');
  assert.equal(formatSpan(3 * M + 5 * S), '3m 05s');
  assert.equal(formatSpan(2 * H + 5 * M + 9 * S), '2h 05m');
  assert.equal(formatSpan(3 * D + 4 * H), '3d 4h');
  assert.equal(formatSpan(17 * D), '2w 3d');
  assert.equal(formatSpan(4 * 30 * D + 15 * D), '4mo 2w');
  assert.equal(formatSpan(365 * D + 95 * D), '1y 3mo');
  assert.equal(formatSpan(2 * H, { round: 'minutes' }), '2h');
  assert.equal(formatSpan(90 * S + 400, { round: 'minutes' }), '2m');
  assert.equal(spanWords(H + 12 * M), '1 hour 12 minutes');
  assert.equal(formatSpan(-5), '0s');
});

test('the page shows the same times as the server (ncSpan = formatSpan)', () => {
  const ctx = { document: {}, window: {}, localStorage: {}, navigator: {}, setTimeout, clearTimeout, setInterval, clearInterval, console };
  vm.createContext(ctx);
  vm.runInContext(CHAT_KIT_CLIENT_JS, ctx);
  for (let i = 0; i < 3000; i++) {
    const ms = Math.floor(Math.exp(Math.random() * Math.log(5 * 365 * D)));
    assert.equal(ctx.ncSpan(ms), formatSpan(ms), `ms ${ms}`);
    assert.equal(ctx.ncSpan(ms, 'minutes'), formatSpan(ms, { round: 'minutes' }), `ms ${ms} (minutes)`);
  }
  assert.equal(ctx.ncSpanWords(2 * D + 3 * H), spanWords(2 * D + 3 * H));
});

test('with no history the guess is "about as long again", between a third and three times', () => {
  const g = estimateRemaining([], { kind: 'chat', elapsedMs: 30 * M });
  assert.equal(g.basis, 'rule');
  assert.equal(g.remainingMs, 30 * M);
  assert.equal(g.lowMs, 10 * M);
  assert.equal(g.highMs, 90 * M);
  assert.deepEqual(ruleGuess(30 * M), g);
});

const rec = (ms, extra = {}) => ({ kind: 'chat', ms, chars: 100, effort: null, steps: 0, ok: true, at: Date.now(), ...extra });

test('the guess comes from past runs that went on longer than this one has so far', () => {
  // Past runs: 10 that took 2 minutes and 10 that took 2 hours.
  const h = [...Array(10)].map(() => rec(2 * M)).concat([...Array(10)].map(() => rec(2 * H)));
  // 5 minutes in, the short ones are ruled out: the guess is the rest of the long ones.
  const g = estimateRemaining(h, { kind: 'chat', elapsedMs: 5 * M, chars: 100 });
  assert.equal(g.basis, 'history');
  assert.equal(g.n, 10);
  assert.equal(g.remainingMs, 2 * H - 5 * M);
  // Longer than every run like it: back to the rule.
  assert.equal(estimateRemaining(h, { kind: 'chat', elapsedMs: 3 * H, chars: 100 }).basis, 'rule');
});

test('runs like this one count more (length of the ask, effort dial)', () => {
  const h = [...Array(8)].map(() => rec(10 * M, { chars: 20 })).concat([...Array(8)].map(() => rec(60 * M, { chars: 4000 })));
  const short = estimateRemaining(h, { kind: 'chat', elapsedMs: 30 * S, chars: 20 }).remainingMs;
  const long = estimateRemaining(h, { kind: 'chat', elapsedMs: 30 * S, chars: 4000 }).remainingMs;
  assert.ok(short < 15 * M, `short ask: ${formatSpan(short)}`);
  assert.ok(long > 40 * M, `long ask: ${formatSpan(long)}`);
});

test('the pace (commands done so far) moves the guess', () => {
  const h = [...Array(10)].map(() => rec(60 * M, { steps: 20 }));
  const normal = estimateRemaining(h, { kind: 'chat', elapsedMs: 30 * M, steps: 10 }).remainingMs;
  const slow = estimateRemaining(h, { kind: 'chat', elapsedMs: 30 * M, steps: 2 }).remainingMs;
  const fast = estimateRemaining(h, { kind: 'chat', elapsedMs: 30 * M, steps: 18 }).remainingMs;
  assert.ok(Math.abs(normal - 30 * M) < M, formatSpan(normal));
  assert.ok(slow > normal && fast < normal, `${formatSpan(fast)} < ${formatSpan(normal)} < ${formatSpan(slow)}`);
});

test('on held-out runs the guess beats "as long again" once it has history', () => {
  // Run lengths from three kinds of ask (short, medium, long), log-normal around each; the ask's length says which.
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const kinds = [[40, 20 * S], [400, 4 * M], [3000, 50 * M]];
  const make = () => { const [chars, mid] = kinds[Math.floor(rnd() * 3)]; return rec(Math.round(mid * Math.exp(0.5 * gauss())), { chars: Math.round(chars * (0.7 + 0.6 * rnd())) }); };
  const train = [...Array(300)].map(make);
  const test = [...Array(300)].map(make);
  let errGuess = 0, errRule = 0, n = 0;
  for (const r of test) {
    for (const f of [0.1, 0.3, 0.6]) {
      const t = r.ms * f;
      const truth = r.ms - t;
      errGuess += Math.abs(Math.log(estimateRemaining(train, { kind: 'chat', elapsedMs: t, chars: r.chars }).remainingMs / truth));
      errRule += Math.abs(Math.log(ruleGuess(t).remainingMs / truth));
      n++;
    }
  }
  // Mean factor off (e^error): the guess must be clearly closer than the rule.
  const fg = Math.exp(errGuess / n), fr = Math.exp(errRule / n);
  assert.ok(fg < fr * 0.75, `guess off by x${fg.toFixed(2)}, rule by x${fr.toFixed(2)}`);
});

test('the clock writes finished runs down and reads them back; live runs count their steps', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'run-clock-'));
  try {
    const file = path.join(dir, 'runs.jsonl');
    const c = new RunClock(file);
    const id = c.begin({ kind: 'task', label: 'x', chars: 10, at: Date.now() - 5 * M });
    c.step(); c.step();
    const live = c.running();
    assert.equal(live.length, 1);
    assert.equal(live[0].steps, 2);
    assert.ok(live[0].elapsedMs >= 5 * M);
    const r = c.end(id, true);
    assert.equal(r.steps, 2);
    assert.equal(c.running().length, 0);
    const again = new RunClock(file);
    assert.equal(again.past().length, 1);
    assert.equal(again.past()[0].kind, 'task');
    assert.match(readFileSync(file, 'utf8'), /"kind":"task"/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the timer shows in the chat bubble, the popup, the terminal chat and the autonomy panel', () => {
  assert.match(CHAT_KIT_CLIENT_JS, /function ncRunTimer\(/);
  assert.match(pillPage(), /ncRunTimer\(Date\.now\(\), \{ kind: 'chat' \}\)/);
  const web = readFileSync(path.join(ROOT, 'interface', 'web-server.ts'), 'utf8');
  assert.match(web, /ncRunTimer\(started, \{ kind: 'chat', editable: true \}\)/);
  // its time can be changed while it answers (pace.ts): a click on it, then POST /api/time-limit
  assert.match(CHAT_KIT_CLIENT_JS, /\/api\/time-limit/);
  assert.match(web, /pathname === '\/api\/time-limit'/);
  assert.match(web, /pathname === '\/api\/run-clock'/);
  const web = readFileSync(path.join(ROOT, 'interface', 'chat-page.ts'), 'utf8');
  assert.match(web, /ncRunTimer\(started, \{ kind: 'chat' \}\)/);
  assert.match(readFileSync(path.join(ROOT, 'interface', 'route-plugins', 'status.ts'), 'utf8'), /pathname === '\/api\/run-clock'/);
  assert.match(readFileSync(path.join(ROOT, 'interface', 'harness-ui.ts'), 'utf8'), /ncRunTimer\(0, \{ kind: 'task' \}\)/);
  assert.match(readFileSync(path.join(ROOT, 'interface', 'chat-terminal.ts'), 'utf8'), /formatSpan\(ms\)/);
});

test('the popup has no browser in it: the pill asks for the main window, nothing opens inside it', () => {
  const page = pillPage();
  assert.doesNotMatch(page, /window\.open\(/);
  assert.match(page, /\/api\/open-app/);
  assert.match(page, /contextmenu/);
  const gtk = readFileSync(path.join(ROOT, 'native', 'host', 'gtk.rs'), 'utf8');
  assert.match(gtk, /page_window_allows\(&s\.page, &uri\)/);
  assert.match(gtk, /"context-menu"/);
});
