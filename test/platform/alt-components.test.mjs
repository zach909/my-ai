/**
 * Alternative-component flags (config/alt-components.json, docs/ALT_COMPONENTS.md).
 * Node's built-in runner against the compiled modules (needs
 * `node scripts/build-backend.mjs` first). Nothing touches the network.
 *
 * What is pinned:
 *  - every flag is off by default, and the environment turns each on or off,
 *  - each alternative's own math is right (min-p cut, sparsemax, Lion, DFA,
 *    SimHash, the SiLU table, ternary weights, top-p routing, sink + window),
 *  - with each flag on and off, the open model, the trainer and long-term
 *    memory run and give valid output,
 *  - a flag left off changes nothing, and a stub flag turned on falls back to
 *    the original exactly.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dist } from './helpers.mjs';
import { tinyModel, rng } from './tiny-open-model.mjs';

const alt = await import(dist('models && skills/core/alt-components.js'));
const { sampleMinP, minPCandidates } = await import(dist('models && skills/core/alt/min-p.js'));
const { attendedPositions } = await import(dist('models && skills/core/alt/sink-window.js'));
const { routeTopP } = await import(dist('models && skills/core/alt/dynamic-routing.js'));
const { LutSilu } = await import(dist('models && skills/core/alt/lut.js'));
const { ternarizeGroups, ternarizeFloat } = await import(dist('models && skills/core/alt/ternary.js'));
const { sparsemax, sparsemaxLoss } = await import(dist('models && skills/core/alt/sparsemax.js'));
const { LionDirection } = await import(dist('models && skills/core/alt/lion.js'));
const { FeedbackMatrix } = await import(dist('models && skills/core/alt/feedback-alignment.js'));
const { SimHasher } = await import(dist('models && skills/core/alt/simhash.js'));
const { convertGgufToText } = await import(dist('models && skills/core/open-model/text-weights.js'));
const { OpenModel, sample } = await import(dist('models && skills/core/open-model/model.js'));
const { NeuroclawTrainer } = await import(dist('models && skills/trainer.js'));
const { LongTermMemory } = await import(dist('models && skills/core/long-term-memory.js'));

/** Run `fn` with these NEUROCLAW_ALT_* variables set, then put the environment back. */
function withEnv(vars, fn) {
  const before = {};
  for (const k of Object.keys(vars)) { before[k] = process.env[k]; process.env[k] = vars[k]; }
  try { return fn(); } finally {
    for (const k of Object.keys(vars)) { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; }
  }
}
async function withEnvAsync(vars, fn) {
  const before = {};
  for (const k of Object.keys(vars)) { before[k] = process.env[k]; process.env[k] = vars[k]; }
  try { return await fn(); } finally {
    for (const k of Object.keys(vars)) { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; }
  }
}
// No stray flag from the shell running the tests.
for (const k of Object.keys(process.env)) if (k.startsWith('NEUROCLAW_ALT_')) delete process.env[k];

const work = mkdtempSync(path.join(tmpdir(), 'alt-components-test-'));
process.on('exit', () => rmSync(work, { recursive: true, force: true }));
const denseDir = path.join(work, 'tiny');
tinyModel(path.join(work, 'tiny.gguf'));
convertGgufToText(path.join(work, 'tiny.gguf'), denseDir, 'test model');
const moeDir = path.join(work, 'tiny-moe');
tinyModel(path.join(work, 'tiny-moe.gguf'), { experts: 4, used: 2, distinct: true });
convertGgufToText(path.join(work, 'tiny-moe.gguf'), moeDir, 'test moe');
const PROMPT = [104, 101, 108, 108, 111, 32, 119, 111, 114, 108, 100, 32, 116, 104, 105, 115, 32, 105, 115]; // byte pieces of the tiny table

function run(dir, opts = { maxTokens: 12, temperature: 0, repeatPenalty: 1 }, vars = {}) {
  return withEnv(vars, () => {
    const m = new OpenModel(dir, { threads: 1 });
    try {
      const r = m.generate(PROMPT, opts);
      return { text: r.text, newTokens: r.newTokens, ternary: m.ternaryStats, routed: m.routedExperts / Math.max(1, m.routedPieces), lastNormed: m.lastNormed };
    } finally { m.close(); }
  });
}
function validRun(r) {
  assert.equal(typeof r.text, 'string');
  assert.ok(r.newTokens > 0, 'it wrote at least one piece');
  if (r.lastNormed) for (const v of r.lastNormed) assert.ok(Number.isFinite(v), 'final state is finite');
}

// ---- the flags themselves --------------------------------------------------

test('every flag is off by default and the shipped config agrees', () => {
  alt.resetAltConfigCache();
  for (const f of alt.altFlags()) {
    assert.equal(f.on, false, `${f.flag} must be off by default`);
    assert.ok(f.status === 'stub' || f.status.startsWith('working'), `${f.flag} has a status`);
  }
  assert.equal(alt.altFlags().length, alt.ALT_FLAGS.length);
});

test('the environment turns flags on and off, one at a time or all at once, and sets parameters', () => {
  withEnv({ NEUROCLAW_ALT_LION: 'on' }, () => { assert.equal(alt.altOn('LION'), true); assert.equal(alt.altOn('DFA'), false); });
  withEnv({ NEUROCLAW_ALT_ALL: '1', NEUROCLAW_ALT_DFA: 'off' }, () => { assert.equal(alt.altOn('LION'), true); assert.equal(alt.altOn('DFA'), false); });
  withEnv({ NEUROCLAW_ALT_MINP_SAMPLING_MIN_P: '0.2' }, () => assert.equal(alt.altParam('MINP_SAMPLING', 'minP', 0.05), 0.2));
  assert.equal(alt.altParam('MINP_SAMPLING', 'minP', 0.05), 0.05);
});

test('a config file can turn a flag on, and a broken one leaves every flag off', () => {
  const good = path.join(work, 'good.json'), bad = path.join(work, 'bad.json');
  writeFileSync(good, JSON.stringify({ flags: { SPARSEMAX: { enabled: true, params: { x: 3 } } } }));
  writeFileSync(bad, '{ not json');
  withEnv({ NEUROCLAW_ALT_CONFIG: good }, () => { alt.resetAltConfigCache(); assert.equal(alt.altOn('SPARSEMAX'), true); assert.equal(alt.altParam('SPARSEMAX', 'x', 0), 3); });
  withEnv({ NEUROCLAW_ALT_CONFIG: bad }, () => { alt.resetAltConfigCache(); assert.equal(alt.altOn('SPARSEMAX'), false); });
  alt.resetAltConfigCache();
});

// ---- each alternative's math -------------------------------------------------

test('min-p keeps pieces within minP of the best and samples only from them', () => {
  const logits = Float32Array.from([5, 4.9, 1, 0, -3]);
  // p_i/p_max >= 0.5 at T=1 keeps logits >= 5 + ln 0.5 = 4.31: pieces 0 and 1
  assert.equal(minPCandidates(logits, 1, 0.5), 2);
  const r = rng(1);
  for (let i = 0; i < 200; i++) assert.ok([0, 1].includes(sampleMinP(logits, 1, 0.5, r)));
  assert.equal(sampleMinP(logits, 1, 1, r), 0, 'minP = 1 is greedy');
  withEnv({ NEUROCLAW_ALT_MINP_SAMPLING: 'on' }, () => {
    for (let i = 0; i < 50; i++) assert.ok([0, 1].includes(sample(logits.slice(), [], r, { temperature: 1, minP: 0.5, repeatPenalty: 1 })));
  });
});

test('sinks + window attend to the first sinks and the last window positions only', () => {
  const out = new Int32Array(100);
  assert.deepEqual(Array.from(out.subarray(0, attendedPositions(5, 2, 4, out))), [0, 1, 2, 3, 4, 5], 'short context: everything');
  assert.deepEqual(Array.from(out.subarray(0, attendedPositions(20, 2, 4, out))), [0, 1, 17, 18, 19, 20]);
});

test('top-p routing takes experts until p, at least one and at most k, weights summing to 1', () => {
  const sharp = routeTopP([10, 0, 0, 0], 0.6, 2);
  assert.equal(sharp.length, 1);
  assert.equal(sharp[0][0], 0);
  const flat = routeTopP([1, 1, 1, 1], 0.6, 2);
  assert.equal(flat.length, 2);
  assert.ok(Math.abs(flat.reduce((a, [, w]) => a + w, 0) - 1) < 1e-9);
});

test('the SiLU table matches SiLU to 1e-4 everywhere', () => {
  const l = new LutSilu(8, 4096);
  let worst = 0;
  for (let x = -12; x <= 12; x += 0.0137) worst = Math.max(worst, Math.abs(l.at(x) - x / (1 + Math.exp(-x))));
  assert.ok(worst < 1e-4, `max error ${worst}`);
});

test('ternary weights are -1, 0 or +1 with the absmean as the new scale', () => {
  const q = Int8Array.from({ length: 64 }, (_, i) => ((i * 37) % 255) - 127);
  const s = Float32Array.from([0.01, 0.02]);
  const { total } = ternarizeGroups(q, s, 32);
  assert.equal(total, 64);
  for (const v of q) assert.ok(v === -1 || v === 0 || v === 1);
  assert.ok(s[0] > 0.01 && s[1] > 0.02, 'scale grew by the mean |q|');
  const { t, scale } = ternarizeFloat(Float32Array.from([0.5, -0.5, 0.01, 2]));
  assert.deepEqual(Array.from(t), [1, -1, 0, 1]);
  assert.ok(Math.abs(scale - 0.7525) < 1e-6);
});

test('sparsemax is a probability vector with exact zeros, and its loss is never negative', () => {
  const z = [3, 1, 0.2, -1];
  const p = sparsemax(z);
  assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 1e-6);
  assert.ok(p.every((v) => v >= 0));
  assert.ok(p.filter((v) => v === 0).length >= 2, 'spread scores give exact zeros');
  assert.deepEqual(Array.from(sparsemax([0, 0])), [0.5, 0.5]);
  for (let t = 0; t < 4; t++) assert.ok(sparsemaxLoss(z, p, t) >= 0);
  assert.equal(sparsemaxLoss([10, 0], sparsemax([10, 0]), 0), 0, 'a confident right answer costs nothing');
});

test('Lion gives a sign update of size lrScale and keeps one moment', () => {
  const l = new LionDirection(3, 0.9, 0.99, 0.1);
  const d = l.next([2, -3, 0]);
  assert.deepEqual(Array.from(d).map((v) => +v.toFixed(6)), [0.1, -0.1, 0]);
  assert.equal(l.stateSize(), 3);
});

test('DFA projects the error through a fixed matrix, the same every time', () => {
  const B = new FeedbackMatrix(5, 3, 7), B2 = new FeedbackMatrix(5, 3, 7);
  const e = [0.1, -0.2, 0, 0.3, 0.05];
  assert.deepEqual(Array.from(B.project(e)), Array.from(B2.project(e)));
  assert.ok(Array.from(B.project(e)).some((v) => v !== 0));
});

test('SimHash estimates the cosine from bits: same vector 1, unrelated near 0', () => {
  const h = new SimHasher(512, 1024, 3);
  const a = h.signSparse([1, 7, 90], [1, 1, -1]);
  const b = h.signSparse([1, 7, 90], [1, 1, -1]);
  const c = h.signSparse([200, 300, 400], [1, -1, 1]);
  assert.equal(h.similarity(a, b), 1);
  assert.ok(Math.abs(h.similarity(a, c)) < h.noiseFloor() + 0.05);
});

// ---- on and off in the real code paths --------------------------------------

test('open model: with every flag off the reply is unchanged, and a large window is exact', () => {
  const off = run(denseDir);
  validRun(off);
  const bigWindow = run(denseDir, undefined, { NEUROCLAW_ALT_SINK_WINDOW_KV: 'on', NEUROCLAW_ALT_SINK_WINDOW_KV_WINDOW: '4096' });
  assert.equal(bigWindow.text, off.text, 'a window longer than the context attends to everything, exactly as before');
});

test('open model: each working flag on still writes a valid reply', () => {
  const cases = {
    MINP_SAMPLING: [{ maxTokens: 12, temperature: 0.8, repeatPenalty: 1, seed: 3 }, { NEUROCLAW_ALT_MINP_SAMPLING: 'on' }],
    SINK_WINDOW_KV: [undefined, { NEUROCLAW_ALT_SINK_WINDOW_KV: 'on', NEUROCLAW_ALT_SINK_WINDOW_KV_SINKS: '2', NEUROCLAW_ALT_SINK_WINDOW_KV_WINDOW: '4' }],
    LUT_SILU: [undefined, { NEUROCLAW_ALT_LUT_SILU: 'on' }],
    TERNARY_WEIGHTS: [undefined, { NEUROCLAW_ALT_TERNARY_WEIGHTS: 'on' }],
  };
  for (const [flag, [opts, vars]] of Object.entries(cases)) {
    const r = run(denseDir, opts, vars);
    validRun(r);
    if (flag === 'TERNARY_WEIGHTS') assert.ok(r.ternary && r.ternary.total > 0 && r.ternary.zeros > 0, 'weights were made ternary');
  }
});

test('open model: the SiLU table gives the same greedy reply as exact SiLU on the tiny model', () => {
  assert.equal(run(denseDir, undefined, { NEUROCLAW_ALT_LUT_SILU: 'on' }).text, run(denseDir).text);
});

test('open model: dynamic routing uses at most k experts per piece and writes a valid reply', () => {
  const off = run(moeDir);
  const on = run(moeDir, undefined, { NEUROCLAW_ALT_DYNAMIC_MOE_ROUTING: 'on' });
  validRun(off); validRun(on);
  assert.equal(off.routed, 2, 'top-k always uses k = 2');
  assert.ok(on.routed >= 1 && on.routed <= 2, `dynamic routing used ${on.routed} experts a piece`);
});

test('open model: stub flags fall back to the original exactly', () => {
  const off = run(moeDir);
  const stubs = run(moeDir, undefined, { NEUROCLAW_ALT_DYT_NORM: 'on', NEUROCLAW_ALT_LINEAR_ATTENTION: 'on', NEUROCLAW_ALT_ALIBI_POSITIONS: 'on', NEUROCLAW_ALT_MATMUL_FREE: 'on', NEUROCLAW_ALT_VSA_EMBEDDING: 'on' });
  assert.equal(stubs.text, off.text);
});

// ---- trainer ---------------------------------------------------------------

const CORPUS = 'the quick brown fox jumps over the lazy dog the cat sat on the mat hello world this is a test of the system '.repeat(2);
function vocab() {
  const chars = [...new Set(CORPUS)];
  const charToId = new Map(), idToChar = new Map();
  chars.forEach((c, i) => { charToId.set(c, i + 4); idToChar.set(i + 4, c); });
  return { size: chars.length + 4, charToId, idToChar };
}

test('trainer hidden layer: SPARSEMAX and DFA on and off all train to a finite loss', async () => {
  const v = vocab();
  for (const vars of [{}, { NEUROCLAW_ALT_SPARSEMAX: 'on' }, { NEUROCLAW_ALT_DFA: 'on' }, { NEUROCLAW_ALT_SPARSEMAX: 'on', NEUROCLAW_ALT_DFA: 'on' }]) {
    await withEnvAsync(vars, async () => {
      const t = new NeuroclawTrainer(v.size, v.charToId, v.idToChar, { epochs: 1, hiddenDim: 16, ngramOrder: 3 });
      await t.train(CORPUS);
      assert.ok(Number.isFinite(t.getTrainingLoss()), `loss with ${JSON.stringify(vars)}`);
      assert.ok(Number.isFinite(t.hiddenLayerLoss(CORPUS)));
    });
  }
});

test('trainer exact elastic path: LION on and off both train and predict a probability vector', async () => {
  const v = vocab();
  for (const vars of [{}, { NEUROCLAW_ALT_LION: 'on' }]) {
    await withEnvAsync(vars, async () => {
      const t = new NeuroclawTrainer(v.size, v.charToId, v.idToChar, { epochs: 1, hiddenDim: 16, ngramOrder: 3, useElasticCore: true, exactGradients: true, elasticNeurons: 8, elasticStateDim: 4, elasticWindow: 8, predictMode: 'elastic' });
      await t.train(CORPUS);
      assert.ok(Number.isFinite(t.getTrainingLoss()));
      const p = t.predict('the quick brown ');
      assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 1e-3);
    });
  }
});

// ---- long-term memory --------------------------------------------------------

test('long-term memory: SimHash retrieval on and off both find the matching memory first', () => {
  for (const vars of [{}, { NEUROCLAW_ALT_SIMHASH_RETRIEVAL: 'on', NEUROCLAW_ALT_SIMHASH_RETRIEVAL_BITS: '1024' }]) {
    withEnv(vars, () => {
      const m = new LongTermMemory({ dim: 512 });
      m.remember('the user likes green tea in the morning');
      m.remember('the build server lives in the basement rack');
      m.remember('rust kernels are built with plain rustc');
      const hits = m.retrieve('what tea does the user like in the morning');
      assert.ok(hits.length >= 1, `found something with ${JSON.stringify(vars)}`);
      assert.match(hits[0].item.content, /green tea/);
      for (const h of hits) assert.ok(Number.isFinite(h.score) && h.similarity > 0);
    });
  }
});
