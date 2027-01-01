// Connectivity-aware rounding (models && skills/core/connectivity-rounding.ts): few connections round up, many round down.
// Imports the TypeScript source directly (Node 22.18+ strips types on its own).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CR = await import(pathToFileURL(resolve(ROOT, 'models && skills/core/connectivity-rounding.ts')).href);

test('on unless the flag switches it off', () => {
  assert.equal(CR.connectivityRoundingFromEnv({}), 'connectivity');
  assert.equal(CR.connectivityRoundingFromEnv({ NEUROCLAW_CONNECTIVITY_ROUNDING: 'nearest' }), null);
  assert.equal(CR.connectivityRoundingFromEnv({ NEUROCLAW_CONNECTIVITY_ROUNDING: 'off' }), null);
  assert.equal(CR.connectivityRoundingFromEnv({ NEUROCLAW_CONNECTIVITY_ROUNDING: 'on' }), 'connectivity');
  assert.equal(CR.connectivityRoundingFromEnv({ NEUROCLAW_CONNECTIVITY_ROUNDING: 'graded' }), 'connectivity-graded');
});

test('few connections -> up, many -> down, median -> nearest', () => {
  const off = CR.roundingOffsets([1, 5, 9]);
  assert.deepEqual(Array.from(off), [0.5, 0, -0.5]);
  const rev = CR.roundingOffsets([1, 5, 9], { mode: 'reverse' });
  assert.deepEqual(Array.from(rev), [-0.5, 0, 0.5]);
  assert.deepEqual(Array.from(CR.roundingOffsets([1, 5, 9], { mode: 'nearest' })), [0, 0, 0]);
  const g = CR.roundingOffsets([1, 5, 9], { mode: 'connectivity-graded', amount: 0.25 });
  assert.ok(g[0] > 0 && g[0] <= 0.25 && g[1] === 0 && g[2] < 0 && g[2] >= -0.25);
});

test('roundLevel: up is away from zero, down toward zero, exact levels stay', () => {
  assert.equal(CR.roundLevel(1.2, 1, 0.5, 7), 2);
  assert.equal(CR.roundLevel(-1.2, 1, 0.5, 7), -2);
  assert.equal(CR.roundLevel(1.8, 1, -0.5, 7), 1);
  assert.equal(CR.roundLevel(-1.8, 1, -0.5, 7), -1);
  assert.equal(CR.roundLevel(2, 1, 0.5, 7), 2);
  assert.equal(CR.roundLevel(2, 1, -0.5, 7), 2);
  assert.equal(CR.roundLevel(1.4, 1, 0, 7), 1);
  assert.equal(CR.roundLevel(1.35, 1, 0.1, 7), 1);
  assert.equal(CR.roundLevel(1.45, 1, 0.1, 7), 2);   // near-tie pushed up
  assert.equal(CR.roundLevel(99, 1, 0.5, 7), 7);     // clamped
});

test('dense layer: the sparse output neuron rounds up, the hub rounds down', () => {
  // 3 inputs -> 3 outputs, W[i*3+o]. Output 0 has one live input, output 2 has three.
  const W = [0.41, 0.42, 0.43,
             0.00, 0.42, 0.43,
             0.00, 0.00, 0.43];
  const bits = 3; // levels 0..3, scale = 0.43/3
  const { scale } = CR.symmetricScale(W, bits);
  const near = W.map((w) => Math.round(w / scale) * scale);
  const out = CR.roundDenseByConnectivity(W, 3, 3, bits);
  assert.ok(out[0] >= near[0] - 1e-12 && out[0] >= W[0] - 1e-12, 'few connections: rounded up');
  assert.ok(out[2] <= W[2] + 1e-12, 'many connections: rounded down');
  const plain = CR.roundDenseByConnectivity(W, 3, 3, bits, { mode: 'nearest' });
  plain.forEach((v, k) => assert.ok(Math.abs(v - near[k]) < 1e-12));
});

test('graph and edge lists: a link between two leaves rounds up, between two hubs rounds down', () => {
  // hubs 1 and 2 are linked to each other and to everything; leaves 3 and 4 are linked to each other and the hubs.
  const edges = [[1, 2], [1, 3], [1, 4], [1, 5], [2, 3], [2, 4], [2, 5], [3, 4]].map(([a, b]) => ({ fromId: a, toId: b, weight: 0.33 }));
  edges.push({ fromId: 1, toId: 6, weight: 1 }, { fromId: 2, toId: 6, weight: 1 }, { fromId: 5, toId: 6, weight: 1 });
  const r = CR.roundEdgesByConnectivity(edges, 3, {});
  const s = 1 / 3; // scale: max 1 over 3 levels; 0.33 is just under level 1
  assert.ok(Math.abs(r[0] - 0) < 1e-12, 'hub-hub 0.33 floors to 0');
  const leafLink = r[7]; // 3-4: degree 3 each, below the median degree
  assert.ok(Math.abs(leafLink - s) < 1e-12, 'leaf-leaf 0.33 ceils to one level');
});

test('mesh block degrees: a neuron whose blocks are all near zero has the lowest degree', () => {
  const N = 3, SD = 2, W = new Float64Array(N * N * SD * SD).fill(0.5);
  for (let s = 0; s < N; s++) for (let k = 0; k < SD * SD; k++) W[(0 * N + s) * SD * SD + k] = 0.01; // into neuron 0
  for (let t = 0; t < N; t++) for (let k = 0; k < SD * SD; k++) W[(t * N + 0) * SD * SD + k] = 0.01; // out of neuron 0
  const deg = CR.meshBlockDegrees(W, N, SD);
  assert.ok(deg[0] < deg[1] && deg[0] < deg[2]);
});
