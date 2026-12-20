/**
 * The RSI harness (scripts/rsi-harness.mjs), the thinking stream it writes to (core/thinking-stream.ts), the hooks
 * that feed that stream from the real code (Bun command log, zip archives and Zip I/O chunks before compression,
 * Kimi's bytes through the zip translator), and Kimi as the harness's agent (scripts/rsi-kimi.mjs) on the tiny
 * stub Kimi. Node's built-in runner; needs `node scripts/build-backend.mjs` first (ensureBuilt does it).
 *
 * The cycle test runs self-improve.mjs's real runOneCycle and the harness's real stage plumbing, with the three
 * stage runners (train, runner gate, exam) replaced by fast stand-ins, because the real ones take 20+ minutes
 * (the smoke suite alone). A real cycle is `node scripts/rsi-harness.mjs --once` (see docs/RSI_READINESS.md).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, dist, ensureBuilt, tempDir } from './helpers.mjs';

ensureBuilt();
const work = tempDir('nc-rsi-');
process.env.CORONA_DATA_DIR = path.join(work, 'data');
process.env.NEUROCLAW_THINKING_OUT = path.join(work, 'data', 'thinking', 'rsi.jsonl');
process.env.NEUROCLAW_SELF_IMPROVE_PUSH = '0';
delete process.env.NEUROCLAW_RSI_KIMI_MODEL;

const ts = await import(dist('models && skills/core/thinking-stream.js'));

test('the thinking stream keeps the newest events, tells listeners, and leaves secrets out', () => {
  const s = new ts.ThinkingStream();
  const seen = [];
  const off = s.subscribe((e) => seen.push(e));
  s.emit({ kind: 'command', source: 't', title: 'one', detail: '{"password":"hunter2","path":"a.txt"}' });
  s.emit({ kind: 'note', source: 't', title: 'two' });
  off();
  s.emit({ kind: 'note', source: 't', title: 'three' });
  assert.equal(seen.length, 2);
  assert.deepEqual(s.since(1).map((e) => e.title), ['two', 'three']);
  assert.ok(!s.since(0)[0].detail.includes('hunter2'), 'a password value never lands in the stream');
  assert.ok(s.since(0)[0].detail.includes('a.txt'));
  for (let i = 0; i < ts.MAX_EVENTS + 20; i++) s.emit({ kind: 'note', source: 't', title: `n${i}` });
  assert.equal(s.since(0).length, ts.MAX_EVENTS, 'bounded');
});

test('another process\'s events arrive through the file the server follows', () => {
  const file = path.join(work, 'follow.jsonl');
  const writer = new ts.ThinkingStream();
  writer.appendTo(file);
  const reader = new ts.ThinkingStream();
  reader.follow(file, 50, 0);
  writer.emit({ kind: 'rsi-stage', source: 'rsi-harness', title: 'select: target x', pid: 1 }); // as another process
  writer.emit({ kind: 'rsi-stage', source: 'rsi-harness', title: 'judge: punished', pid: 1 });
  writer.emit({ kind: 'note', source: 'self', title: 'its own event is not read back' });
  reader.pollFollowed();
  assert.deepEqual(reader.since(0).map((e) => e.title), ['select: target x', 'judge: punished']);
  reader.unfollow(file);
});

test('the real code feeds the stream: zip archives before gzip, Zip I/O chunks, Bun commands', async () => {
  const { packZip } = await import(dist('models && skills/core/zip-halt.js'));
  const { InfiniteZipLoop } = await import(dist('models && skills/core/zip-io.js'));
  const { sharedBunCommands } = await import(dist('models && skills/core/bun-commands.js'));
  const shared = ts.sharedThinking();
  const from = shared.lastSeq;
  packZip({ files: { 'input/message.txt': 'hello mesh, plain before compression' } });
  await new InfiniteZipLoop(4, false).zipInput('a chunk the loop will gzip');
  const log = sharedBunCommands();
  const id = log.begin({ plugin: 'agent', command: 'read_file', input: { path: 'a.txt' } });
  log.record({ id, plugin: 'agent', command: 'read_file', input: { path: 'a.txt' }, output: 'contents', ok: true, ms: 3 });
  const evs = shared.since(from);
  const zip = evs.find((e) => e.kind === 'zip-raw' && e.source === 'zip-halt');
  assert.ok(zip && zip.detail.includes('hello mesh, plain before compression'), 'the archive\'s files as they are before gzip');
  assert.ok(evs.some((e) => e.kind === 'zip-raw' && e.source === 'zip-io' && e.detail.includes('a chunk the loop will gzip')));
  assert.ok(evs.some((e) => e.kind === 'command' && /agent\/read_file started/.test(e.title)));
  assert.ok(evs.some((e) => e.kind === 'command' && /agent\/read_file -> ok/.test(e.title)));
});

test('one full harness cycle: every stage in order, recorded on the scoreboard, nothing pushed', async () => {
  const { runHarness } = await import('../../scripts/rsi-harness.mjs');
  const si = await import('../../scripts/self-improve.mjs');
  const scoreboard = path.join(work, 'scoreboard.json');
  const stages = [];
  const shared = ts.sharedThinking();
  const from = shared.lastSeq;
  const results = await runHarness(
    { once: true, cycles: 1, dryRun: true, agent: 'es', interval: 0, scoreboard, target: si.CAPABILITY_EXAM_TARGET, json: false },
    {
      rand: () => 0.5,
      deps: {
        sandbox: async (fn) => { mkdirSync(path.join(work, 'wt'), { recursive: true }); return fn(path.join(work, 'wt')); },
        train: () => ({ ok: true, summary: { examScore: 0.5, trainingOk: true } }),
        runnerGate: () => ({ ok: true, passed: 42 }),
        examGate: () => { throw new Error('the exam target reuses its own score'); },
      },
    },
  );
  assert.equal(results.length, 1);
  const r = results[0];
  assert.equal(r.target, si.CAPABILITY_EXAM_TARGET);
  assert.equal(r.rewarded, true, 'beats 0, runner ok, exam 0.5 >= threshold');
  assert.equal(r.pushed, false, 'dry run: not pushed');
  const board = JSON.parse(readFileSync(scoreboard, 'utf8'));
  assert.equal(board.targets[si.CAPABILITY_EXAM_TARGET].bestScore, 0.5);
  for (const e of shared.since(from)) if (e.kind === 'rsi-stage' && e.data?.stage) stages.push(e.data.stage);
  for (const s of ['select', 'mutate', 'sandbox', 'train', 'gate:runner', 'gate:exam', 'judge', 'scoreboard', 'publish']) assert.ok(stages.includes(s), `stage ${s} was streamed`);
  assert.ok(stages.indexOf('select') < stages.indexOf('judge') && stages.indexOf('judge') < stages.indexOf('publish'));
  const file = readFileSync(process.env.NEUROCLAW_THINKING_OUT, 'utf8');
  assert.match(file, /"kind":"rsi-stage"/, 'mirrored to the file the server follows');
  assert.match(file, /rsi\/train|"title":"rsi\/train/, 'the stage runners are Bun commands');
});

test('the gates still bite: a failed exam or runner is punished, never rewarded', async () => {
  const si = await import('../../scripts/self-improve.mjs');
  const sandbox = async (fn) => fn(work);
  const target = si.TARGETS.find((t) => t.script === 'extension-builder/build-physics-chemistry-network.mjs');
  const base = { scoreboardPath: path.join(work, 'gates.json'), rand: () => 0.1, push: false, targets: [target] };
  const exam = await si.runOneCycle({ ...base, deps: { sandbox, train: () => ({ ok: true, summary: { curriculumCount: 4, trainedCount: 4 } }), runnerGate: () => ({ ok: true, passed: 1 }), examGate: () => ({ ok: true, examScore: 0 }) } });
  assert.equal(exam.rewarded, false);
  assert.match(exam.reason, /capability exam failed/);
  const runner = await si.runOneCycle({ ...base, deps: { sandbox, train: () => ({ ok: true, summary: { curriculumCount: 4, trainedCount: 4 } }), runnerGate: () => ({ ok: false, reason: '1 smoke test(s) failed' }), examGate: () => ({ ok: true, examScore: 0.9 }) } });
  assert.equal(runner.rewarded, false);
  assert.match(runner.reason, /runner regression/);
});

test('safety: the kill switch, main/master refused, targets without a trainer left out', async () => {
  const si = await import('../../scripts/self-improve.mjs');
  const { runHarness } = await import('../../scripts/rsi-harness.mjs');
  const { availableTargets, unavailableTargets } = await import('../../scripts/self-improve-targets.mjs');
  process.env.NEUROCLAW_SELF_IMPROVE = '0';
  try { assert.deepEqual(await runHarness({ once: true, cycles: 1, dryRun: true, agent: 'es' }), []); } finally { delete process.env.NEUROCLAW_SELF_IMPROVE; }
  assert.deepEqual(si.PROTECTED_BRANCHES, ['main', 'master']);
  assert.notEqual(si.TARGET_BRANCH, 'main');
  const none = () => false;
  assert.ok(availableTargets(ROOT, none).every((t) => !t.needs?.length), 'a target whose trainer is missing is not picked');
  assert.ok(unavailableTargets(ROOT, none).length >= 1);
  assert.ok(availableTargets(ROOT, existsSync).some((t) => t.script === si.CAPABILITY_EXAM_TARGET), 'the capability exam network trains in this repo\'s own code');
  assert.deepEqual(si.clampHyperparams({ epochs: 1e9, learningRate: 100, tolerance: 0 }), { epochs: 20000, learningRate: 5, tolerance: 1e-6 });
});

test('Kimi as the agent: bytes in and out through the zip-loop translator, a Bun command, shown in the thinking stream (tiny stub Kimi)', async () => {
  const { openKimiAgent, parseProposal } = await import('../../scripts/rsi-kimi.mjs');
  const { loadCore } = await import('../../scripts/rsi-harness.mjs');
  assert.deepEqual(parseProposal('sure: epochs=1200 learningRate=0.02 tolerance=0.0005').hyperparams, { epochs: 1200, learningRate: 0.02, tolerance: 0.0005 });
  assert.match(parseProposal('no numbers here').why, /no usable epochs, learningRate, tolerance/);
  const agent = await openKimiAgent({ load: loadCore, dataRoot: process.env.CORONA_DATA_DIR });
  try {
    assert.equal(agent.kind, 'tiny-stub', 'Moonlight is not downloaded from here');
    const shared = ts.sharedThinking();
    const from = shared.lastSeq;
    const out = await agent.propose({ target: 'extension-builder/build-capability-exam-network.mjs', entry: { bestScore: 0, bestHyperparams: { epochs: 1500, learningRate: 0.05, tolerance: 1e-3 }, history: [] } });
    assert.equal(out.by, 'kimi (tiny-stub)');
    assert.equal(typeof out.raw, 'string');
    assert.ok(out.hyperparams || out.why, 'either a readable proposal or the reason it is not one -- never a guess');
    const evs = shared.since(from);
    const kin = evs.find((e) => e.kind === 'kimi-in');
    assert.ok(kin && kin.detail.includes('epochs=<integer>'), 'the prompt went in as bytes and shows in the stream');
    assert.ok(evs.some((e) => e.kind === 'kimi-out' && e.data?.done), 'Kimi\'s reply came back as bytes');
    assert.ok(evs.some((e) => e.kind === 'command' && /rsi\/kimi_propose/.test(e.title)), 'the proposal is a Bun command');
  } finally { agent.close(); }
});

test.after(() => { rmSync(work, { recursive: true, force: true }); });
