// Stacked attention in lib/tiny-lm.mjs (cfg.layers, attention only). Needs a built backend (node scripts/build-backend.mjs).
//   node --test benchmarks/attn-layers.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLM, seqLoss, applyStep, mulberry32 } from './lib/tiny-lm.mjs';
import { loadUtil } from './mesh_vs_attention.mjs';
import { analyticBits, bitsOf, macsPerWindow, selfcheck, BASE } from './lib/sizing.mjs';
import { complexity_bits } from './lib/complexity.mjs';

const util = await loadUtil();
const tiny = { V: 256, d: 8, T: 6, hidden: 16, heads: 2, mix: 'attn' };
const seqs = (() => { const r = mulberry32(5), out = []; for (let i = 0; i < 2; i++) { const a = new Uint8Array(6), b = new Uint8Array(6); for (let t = 0; t < 6; t++) { a[t] = Math.floor(r() * 256); b[t] = Math.floor(r() * 256); } out.push([a, b]); } return out; })();

test('layers = 1 (and layers unset) reproduce the pre-port losses bit for bit (forward and 3 optimiser steps)', () => {
  // values measured on the code BEFORE the port (benchmarks/lib/tiny-lm.mjs at 01f68c33)
  const PIN = [66.35031577921691, 66.58269200522876, 66.10355046567447, 66.28721273077737];
  for (const extra of [{}, { layers: 1 }]) {
    const m = createLM({ V: 256, d: 16, T: 12, hidden: 32, heads: 2, mix: 'attn', ...extra }, 7, util), r = mulberry32(3), a = new Uint8Array(12), b = new Uint8Array(12), got = [];
    for (let step = 0; step < 4; step++) { for (let t = 0; t < 12; t++) { a[t] = Math.floor(r() * 256); b[t] = Math.floor(r() * 256); } got.push(seqLoss(m, a, b, 1 / 12)); applyStep(m, 0.01, step); }
    assert.deepEqual(got, PIN);
  }
});

for (const [layers, heads] of [[2, 2], [3, 4], [4, 1]]) test(`finite differences agree with back-propagation, ${layers} layers, ${heads} heads (every parameter group sampled)`, () => {
  const m = createLM({ ...tiny, layers, heads }, 11, util), r = mulberry32(99);
  for (const p of m.params) for (let i = 0; i < p.n; i++) p.w[i] += (r() - 0.5) * 0.1;
  const total = () => seqs.reduce((s, [a, b]) => s + seqLoss(m, a, b, 0), 0);
  for (const p of m.params) p.g.fill(0);
  for (const [a, b] of seqs) seqLoss(m, a, b, 1);
  let worst = 0, groups = new Set();
  for (const p of m.params) {
    const an = Float64Array.from(p.g), rr = mulberry32(p.n + 3);
    for (let k = 0; k < Math.min(10, p.n); k++) { const i = Math.floor(rr() * p.n), w = p.w[i], e = 1e-5; p.w[i] = w + e; const hi = total(); p.w[i] = w - e; const lo = total(); p.w[i] = w;
      const num = (hi - lo) / (2 * e); worst = Math.max(worst, Math.abs(num - an[i]) / (5e-9 + 2e-5 * (Math.abs(num) + Math.abs(an[i])) / 2)); groups.add(p.name); }
  }
  // tolerance = 5e-9 absolute (central-difference round-off on a loss of ~50 at eps 1e-5) + 2e-5 relative; worst is the normalised error, must be <= 1
  assert.ok(worst <= 1, `worst normalised error ${worst}`);
  for (let l = 2; l <= layers; l++) for (const n of [`attn.l${l}.wq`, `attn.l${l}.wo`, `mlp.l${l}.w1`, `mlp.l${l}.b2`, `ln.l${l}.1g`, `ln.l${l}.2b`]) assert.ok(groups.has(n), `${n} was not checked`);
});

test('extra layers actually change the function and every extra parameter receives gradient', () => {
  const m1 = createLM({ ...tiny, layers: 1 }, 11, util), m3 = createLM({ ...tiny, layers: 3 }, 11, util);
  assert.notEqual(seqLoss(m1, ...seqs[0], 0), seqLoss(m3, ...seqs[0], 0));
  for (const [a, b] of seqs) seqLoss(m3, a, b, 1);
  for (const p of m3.params) if (/\.l[23]\./.test(p.name)) assert.ok(p.g.some((x) => x !== 0), `${p.name} got no gradient`);
});

test('complexity accounting and cost model include the extra layers', () => {
  selfcheck(util); // includes a 3-layer attention config
  for (const layers of [2, 3, 4]) {
    const cfg = { ...BASE, d: 24, hidden: 60, heads: 4, mix: 'attn', layers };
    assert.equal(analyticBits(cfg, 8), bitsOf(cfg, 8, util));
    assert.equal(complexity_bits(createLM(cfg, 1, util), 8).bits, analyticBits(cfg, 8));
  }
  const one = { ...BASE, d: 24, hidden: 60, heads: 4, mix: 'attn' };
  assert.ok(macsPerWindow({ ...one, layers: 3 }) > 2 * macsPerWindow(one) - 1);
});

test('layers > 1 is refused for the other mixers (attention stacking only)', () => {
  for (const mix of ['gru', 'rnn']) assert.throws(() => createLM({ ...tiny, mix, layers: 2 }, 1, util), /attention only/);
  assert.throws(() => createLM({ ...tiny, mix: 'mesh', mesh: { N: 4, SD: 4 }, layers: 2 }, 1, util), /attention only/);
});
