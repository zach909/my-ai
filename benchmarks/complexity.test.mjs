// node --test benchmarks/complexity.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { complexity_bits, complexityFromItems, log2Choose, effective_complexity } from './lib/complexity.mjs';
import { createLM, countParams } from './lib/tiny-lm.mjs';

test('N weights at b bits = N*b exactly (generic items)', () => {
  for (const b of [4, 8, 16, 32]) for (const n of [1, 7, 1000, 123457]) assert.equal(complexityFromItems([{ mechanism: 'w', kind: 'numeric', count: n }], b).bits, n * b);
});
test('adding a discrete structure adds exactly its log2 count', () => {
  const base = [{ mechanism: 'w', kind: 'numeric', count: 100 }];
  assert.equal(complexityFromItems([...base, { mechanism: 'x', kind: 'discrete', options: 8 }], 8).bits, 800 + 3);
  assert.equal(complexityFromItems([...base, { mechanism: 'x', kind: 'discrete', options: 5 }, { mechanism: 'y', kind: 'discrete', options: 2 }], 16).bits, 1600 + Math.log2(5) + 1);
  assert.equal(log2Choose(56, 21) > 40, true);
  assert.ok(Math.abs(log2Choose(10, 3) - Math.log2(120)) < 1e-12);
});
test('real models: attention, GRU, plain mesh have no structural bits -> exactly params*b', () => {
  for (const cfg of [{ mix: 'attn' }, { mix: 'gru' }, { mix: 'none' }, { mix: 'mesh' }]) {
    const m = createLM({ d: 16, T: 8, hidden: 32, heads: 2, ...cfg }, 1, {});
    for (const b of [4, 8, 16, 32]) assert.equal(complexity_bits(m, b).bits, countParams(m).total * b, cfg.mix);
  }
});
test('mesh connection mask adds exactly log2 C(P,k) and removes dead weights', () => {
  const full = createLM({ d: 16, T: 8, hidden: 32, mix: 'mesh', mesh: {} }, 1, {});
  const sp = createLM({ d: 16, T: 8, hidden: 32, mix: 'mesh', mesh: { density: 0.5 } }, 1, {});
  const { N, SD } = sp.mesh; let k = 0; for (let i = 0; i < N * N; i++) k += sp.mask[i];
  const b = 8, dead = (N * (N - 1) - k) * SD * SD;
  assert.equal(complexity_bits(sp, b).bits, complexity_bits(full, b).bits - dead * b + log2Choose(N * (N - 1), k));
});
test('Vale ledger adds exactly (N-1)*b; static vale, flag, driven neuron add 0', () => {
  const mk = (o) => createLM({ d: 16, T: 8, hidden: 32, mix: 'mesh', mesh: o }, 1, { ValueRangeAllocator: class { constructor() {} initializeNeurons() {} getValeFractions() { return new Map(); } } });
  const b = 8, base = complexity_bits(mk({ vale: 'off' }), b).bits;
  assert.equal(complexity_bits(mk({ vale: 'static' }), b).bits, base);
  assert.equal(complexity_bits(mk({ vale: 'off', flag: false, drive: 3 }), b).bits, base);
  assert.equal(complexity_bits(mk({ vale: 'ledger' }), b).bits, base + 7 * b);
});
test('frozen-random items: counted by default, excluded on request', () => {
  const m = createLM({ d: 16, T: 8, hidden: 32, mix: 'mesh', mesh: { moe: true, qil: true } }, 1, {});
  const plain = createLM({ d: 16, T: 8, hidden: 32, mix: 'mesh', mesh: {} }, 1, {});
  assert.equal(complexity_bits(m, 8).bits, complexity_bits(plain, 8).bits + (2 * 15 + 3 * 16) * 8);
  assert.equal(complexity_bits(m, 8, { frozenRandom: 'exclude' }).bits, complexity_bits(plain, 8).bits);
});
test('effective complexity', () => {
  assert.ok(Math.abs(effective_complexity(2.0, 3.0, 1000) - 1000 / Math.LN2) < 1e-9);
});
