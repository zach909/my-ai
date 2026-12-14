// The trainer (training/trainer): honest splits, answer-only learning, keep-or-roll-back, checkpoints, the worker pool,
// and the owner's rule that the mesh's next-message guesses never train it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadUtil } from '../../benchmarks/mesh_vs_attention.mjs';
import { MeshModel, makeConfig } from '../../training/trainer/model.mjs';
import { splitOf, taskExamples, BUILTIN_TASK_TRACKS, inboxTracks } from '../../training/trainer/tracks.mjs';
import { Trainer } from '../../training/trainer/trainer.mjs';
import { Pool } from '../../training/trainer/pool.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const util = await loadUtil();
const enc = (s) => new Uint8Array(Buffer.from(s));

test('splits are by content: the same question is always in the same split, and val/test never overlap train', () => {
  assert.equal(splitOf('arith|3+4='), splitOf('arith|3+4='));
  const arith = BUILTIN_TASK_TRACKS.find((t) => t.id === 'arithmetic');
  const fits = () => true;
  const keys = (s) => new Set(taskExamples(arith, 1, s, 40, fits).map((e) => e.key));
  const val = keys('val'), test_ = keys('test');
  for (const k of val) { assert.equal(splitOf(k), 'val'); assert.ok(!test_.has(k)); }
  for (const k of test_) assert.equal(splitOf(k), 'test');
});

test('a model learns an answer it is taught, and greedy generation reproduces it', () => {
  const m = new MeshModel(makeConfig('tiny'), 1, util);
  const q = enc('2+2='), a = enc('4');
  assert.equal(m.exact(q, a), false);
  for (let i = 0; i < 150; i++) m.trainBatch([{ input: q, target: a }], 0.01);
  assert.equal(m.exact(q, a), true);
  assert.deepEqual([...m.generate(q, 4)], [...a]);
});

test('checkpoints round-trip and a snapshot restores the weights exactly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'trainer-ckpt-'));
  try {
    const m = new MeshModel(makeConfig('tiny'), 2, util);
    m.trainBatch([{ input: enc('ab'), target: enc('c') }], 0.01);
    const snap = m.snapshot(), w0 = Float64Array.from(m.m.params[0].w);
    m.trainBatch([{ input: enc('xy'), target: enc('z') }], 0.05);
    assert.notDeepEqual(m.m.params[0].w, w0);
    m.restore(snap);
    assert.deepEqual(m.m.params[0].w, w0);
    m.save(join(dir, 'model.json'));
    const back = MeshModel.load(join(dir, 'model.json'), util);
    assert.equal(back.step, m.step);
    const f32 = (a) => Array.from(Float32Array.from(a));
    assert.deepEqual(f32(back.m.params[0].w), f32(m.m.params[0].w));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a round that does not help is rolled back and the weights are unchanged', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'trainer-roll-'));
  try {
    const tr = new Trainer({ root: ROOT, dir, util, options: { size: 'tiny', workers: 1, steps: 3, batch: 4, valN: 8, testN: 8, textWindows: 2, tracks: ['arithmetic', 'echo:speech'], minGainAcc: 2, minValN: 1 } });
    await tr.measureAll();
    const w0 = Float64Array.from(tr.model.m.params[0].w);
    const e = await tr.round();
    assert.equal(e.verdict, 'rolled back');
    assert.deepEqual(tr.model.m.params[0].w, w0);
    assert.ok(readFileSync(join(dir, 'ledger.jsonl'), 'utf8').includes('"rolled back"'));
    await tr.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the worker pool computes the same gradient step as one thread', async () => {
  const items = [{ input: enc('12+3='), target: enc('15') }, { input: enc('hello'), target: enc('olleh') }, { text: enc('x'.repeat(65)) }];
  const a = new MeshModel(makeConfig('tiny'), 3, util), b = new MeshModel(makeConfig('tiny'), 3, util);
  a.trainBatch(items, 0.01);
  const pool = new Pool(b, 2, { root: ROOT, inbox: join(tmpdir(), 'no-inbox') });
  try { await pool.trainBatch(items, 0.01); } finally { await pool.close(); }
  for (let i = 0; i < a.m.params.length; i++) for (let k = 0; k < a.m.params[i].n; k++) assert.ok(Math.abs(a.m.params[i].w[k] - b.m.params[i].w[k]) < 1e-9);
});

test('inbox files become tracks (prose and question/answer)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'trainer-inbox-'));
  try {
    writeFileSync(join(dir, 'rivers.txt'), 'The Nile is long.\n\nThe Amazon carries the most water of any river on Earth.');
    writeFileSync(join(dir, 'caps.jsonl'), '{"q":"capital of France?","a":"Paris"}\n{"q":"capital of Peru?","a":"Lima"}\n');
    const ids = inboxTracks(dir).map((t) => t.id).sort();
    assert.deepEqual(ids, ['qa:caps', 'topic:rivers']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("owner's rule: the trainer never reads the chat's next-message guesses", () => {
  const dir = join(ROOT, 'training', 'trainer');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.mjs'))) {
    const src = readFileSync(join(dir, f), 'utf8').split('\n').filter((l) => /^\s*import\b/.test(l)).join('\n');
    assert.doesNotMatch(src, /continuous-learning|next-message|self-forecast|chat-history|prediction-engine/, f);
  }
});

test('a stall halves the step size and keeps going; only a stall at the floor is a plateau', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'trainer-lr-'));
  try {
    const tr = new Trainer({ root: ROOT, dir, util, options: { size: 'tiny', workers: 1, steps: 1, batch: 2, valN: 4, testN: 4, textWindows: 1, tracks: ['arithmetic'], minGainAcc: 2, plateauAfter: 2, minLrScale: 0.5, minValN: 1 } });
    await tr.measureAll();
    await tr.round(); await tr.round();
    assert.equal(tr.state.lrScale, 0.5);
    assert.equal(tr.plateaued(), false);
    await tr.round(); await tr.round();
    assert.equal(tr.state.lrScale, 0.5);
    assert.equal(tr.plateaued(), true);
    await tr.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
