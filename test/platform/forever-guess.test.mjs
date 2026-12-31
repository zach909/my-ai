/**
 * The forever guesser (models && skills/core/forever-guess.ts) and what the agent's bash tool does with it
 * (interface/workbench/forever-jobs.ts): guess whether a command runs forever, leave one that does running as a
 * background job with a note to keep going, catch one that says "listening on" while it runs, learn from real runs,
 * and stay off unless NEUROCLAW_FOREVER_GUESS=on.
 *
 * Accuracy is measured on two held-out lists that are not in the seed (forever-guess-held.ts). List A was used to find rule bugs (so its
 * score is a little flattering); list B was written afterwards and never tuned on. Both were labelled by hand.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { dist, ensureBuilt, tempDir, removeDir } from './helpers.mjs';

const data = tempDir('fg-data-');
process.env.CORONA_DATA_DIR = data;
process.env.NEUROCLAW_MANAGED_FILE = path.join(data, 'no-managed.json');
process.env.CORONA_SAFETY_FILE = path.join(data, 'tool-safety.json');
delete process.env.NEUROCLAW_FOREVER_GUESS;
ensureBuilt();
const G = await import(dist('models && skills/core/forever-guess.js'));
const D = await import(dist('models && skills/core/forever-guess-data.js'));
// Held-out commands: written separately from the seed, none appear there.
const { HELD_OUT_A, HELD_OUT_B } = await import(dist('models && skills/core/forever-guess-held.js'));
const J = await import(dist('interface/workbench/forever-jobs.js'));
const T = await import(dist('interface/workbench/agent-tools.js'));
const X = await import(dist('interface/workbench/agent-executor.js'));

function score(list, use) {
  const g = new G.ForeverGuesser(null);
  let right = 0;
  for (const [c, y] of list) if ((g.guess(c, use).forever ? 1 : 0) === y) right++;
  return right / list.length;
}

test('held-out lists share nothing with the seed', () => {
  const seed = new Set(D.FOREVER_SEED.map(([c]) => c));
  for (const [c] of [...HELD_OUT_A, ...HELD_OUT_B]) assert.ok(!seed.has(c), `held-out command is in the seed: ${c}`);
});

test('accuracy on held-out commands: rules + net beat either alone', () => {
  const a = { rules: score(HELD_OUT_A, { history: false, net: false }), net: score(HELD_OUT_A, { rules: false, history: false }), both: score(HELD_OUT_A, {}) };
  const b = { rules: score(HELD_OUT_B, { history: false, net: false }), net: score(HELD_OUT_B, { rules: false, history: false }), both: score(HELD_OUT_B, {}) };
  const pct = (o) => Object.entries(o).map(([k, v]) => `${k} ${(v * 100).toFixed(1)}%`).join(', ');
  console.log(`  list A (${HELD_OUT_A.length}): ${pct(a)}\n  list B (${HELD_OUT_B.length}, never tuned on): ${pct(b)}`);
  assert.ok(a.both >= 0.9, `list A ${a.both}`);
  assert.ok(b.both >= 0.75, `list B ${b.both}`);
  assert.ok(a.both > a.rules && a.both > a.net && b.both >= b.rules && b.both >= b.net);
});

test('rules: pipes, bounds, loops and & are read right', () => {
  const r = (c) => G.ruleGuess(c);
  assert.equal(r('yes').forever, true);
  assert.equal(r('yes | head -n 3').forever, false);
  assert.equal(r('ping 1.1.1.1').forever, true);
  assert.equal(r('ping -c 2 1.1.1.1').forever, false);
  assert.equal(r('timeout 5 npm run dev').forever, false);
  assert.equal(r('npm run build && npm run dev').forever, true);
  assert.equal(r('npm run app -- --quiet').forever, false);
  assert.equal(r('while true; do sleep 1; done').forever, true);
  assert.equal(r('while true; do read x || break; done'), null, 'a loop that can break is not sure');
  assert.equal(r('node server.js &').forever, true, 'still writes to the call');
  assert.equal(r('node server.js > log 2>&1 &').forever, false);
  assert.equal(r('echo "a | b; c" && ls').forever, false, 'quotes are kept whole');
  assert.equal(r('node app.js'), null, 'left to history and the net');
  assert.equal(r('FOO=1 sudo -E tail -f /var/log/x').forever, true);
});

test('history beats the rules and the net once a command has really run', () => {
  const g = new G.ForeverGuesser(null);
  assert.equal(g.guess('npm run dev').forever, true);
  g.record('npm run dev', 'finished', 800);
  g.record('npm run dev', 'finished', 700);
  const after = g.guess('npm run dev');
  assert.equal(after.forever, false);
  assert.equal(after.source, 'history');
  assert.match(after.why, /ended by itself 2 of the 2/);
});

test('the net learns from real runs (retrained on the next guess) and the log survives a restart', () => {
  const file = path.join(tempDir('fg-log-'), 'runs.jsonl');
  const g = new G.ForeverGuesser(file);
  const cmd = 'zork-daemon --mode quiet --n 9';
  const before = g.guess(cmd, { rules: false, history: false }).p;
  // teach it the opposite of what it first thinks, and it changes its mind
  const truth = before < 0.5 ? 'forever' : 'finished';
  for (let i = 0; i < 4; i++) g.record(`zork-daemon --mode quiet --n ${i}`, truth, 300);
  const after = g.guess(cmd, { rules: false, history: false }).p;
  assert.equal(after >= 0.5, truth === 'forever', `${before} -> ${after}`);
  const again = new G.ForeverGuesser(file);
  assert.equal(again.history(cmd).total, 4);
  assert.equal(again.guess(cmd).source, 'history');
});

test('a command guessed to run forever is left running as a job, and the AI is told to keep going', async () => {
  process.env.NEUROCLAW_FOREVER_PEEK_MS = '600';
  const g = new G.ForeverGuesser(null);
  const t0 = Date.now();
  const r = await J.runWithForeverGuess('echo started; while true; do sleep 0.2; done', data, 60000, g);
  assert.ok(Date.now() - t0 < 5000, 'did not wait on it');
  assert.ok(r.job > 0);
  assert.match(r.text, /^started/);
  assert.match(r.text, /\[runs forever\].*Keep going with your next step.*job_output \{"job": \d+\}/s);
  assert.equal(J.getJob(r.job).running, true);
  assert.match(J.jobOutput(r.job), /still running/);
  assert.match(await J.jobStop(r.job), /Stopped job/);
  assert.equal(J.getJob(r.job).running, false);
  assert.equal(g.history('echo started; while true; do sleep 0.2; done').forever, 1);
});

test('a forever guess that ends during the look just gives the output, and is learned as wrong', async () => {
  process.env.NEUROCLAW_FOREVER_PEEK_MS = '3000';
  const g = new G.ForeverGuesser(null);
  const r = await J.runWithForeverGuess('npm run dev --definitely-not-a-script-here 2>/dev/null; echo quick', data, 60000, g);
  assert.equal(r.guess.forever, true);
  assert.equal(r.job, null);
  assert.match(r.text, /quick\n\[exit code 0\]/);
  assert.equal(g.stats().right, 0);
});

test('a command guessed to end that prints "listening on" is handed to the background, not waited on to the limit', async () => {
  process.env.NEUROCLAW_FOREVER_READY_MS = '300';
  const dir = tempDir('fg-srv-');
  writeFileSync(path.join(dir, 'thing.mjs'), "import http from 'node:http'; const s = http.createServer((q, r) => r.end('ok')); s.listen(0, () => console.log('listening on ' + s.address().port));\n");
  const g = new G.ForeverGuesser(null, [['ls', 0], ['cat thing.mjs', 0], ['npm run dev', 1], ['node thing.mjs', 0]]);
  const t0 = Date.now();
  const r = await J.runWithForeverGuess(`${JSON.stringify(process.execPath)} thing.mjs`, dir, 60000, g);
  assert.ok(Date.now() - t0 < 10000, 'not waited on to the limit');
  assert.ok(r.job > 0, r.text);
  assert.match(r.text, /listening on \d+[\s\S]*\[runs forever\] This command looks like it runs forever/);
  await J.jobStop(r.job);
  removeDir(dir);
});

test('a command guessed to end still stops at the time limit, and that is learned as forever', async () => {
  const g = new G.ForeverGuesser(null, [['ls', 0], ['npm run dev', 1], ['sh quiet.sh', 0]]);
  const r = await J.runWithForeverGuess('sleep 30 # quiet.sh', data, 1200, g);
  assert.equal(r.job, null);
  assert.match(r.text, /\[stopped after 1 s\]/);
  assert.equal(g.history('sleep 30 # quiet.sh').forever, 1);
});

test('off by default: bash waits as before and the job tools are not offered', async () => {
  delete process.env.NEUROCLAW_FOREVER_GUESS;
  assert.equal(G.foreverGuessOn(), false);
  assert.deepEqual(T.foreverJobTools(), []);
  const names = (await X.toolsFor({ name: 'build', tools: null }, null, null)).map((t) => t.name);
  assert.ok(!names.includes('job_output'));
  process.env.NEUROCLAW_FOREVER_GUESS = 'on';
  try {
    const on = (await X.toolsFor({ name: 'build', tools: null }, null, null)).map((t) => t.name);
    assert.ok(on.includes('job_output') && on.includes('job_stop'));
  } finally { delete process.env.NEUROCLAW_FOREVER_GUESS; }
});

test('the terminal plugin starts a forever command as a background terminal when switched on', async () => {
  process.env.NEUROCLAW_FOREVER_GUESS = 'on';
  process.env.NEUROCLAW_FOREVER_PEEK_MS = '500';
  try {
    const { default: Terminal } = await import(dist('plugins/terminal.js')).then((m) => ({ default: m.TerminalPlugin ?? m.default }));
    const t = new Terminal();
    const r = await t.run('tail -f /dev/null');
    assert.ok(r.background > 0, JSON.stringify(r));
    assert.match(r.note, /\[runs forever\].*read_terminal \{"pid": \d+\}/);
    spawnSync('pkill', ['-P', String(r.background)]);
    try { process.kill(r.background); } catch { /* already gone */ }
    const quick = await t.run('echo hi');
    assert.equal(quick.stdout.trim(), 'hi');
    assert.equal(quick.background, undefined);
  } finally { delete process.env.NEUROCLAW_FOREVER_GUESS; delete process.env.NEUROCLAW_FOREVER_PEEK_MS; }
});

test.after(() => removeDir(data));
