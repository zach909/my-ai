#!/usr/bin/env node
/**
 * Do connection operations help? (owner, 2026-12-13: "not a requirement but
 * an opportunity, test it")
 *
 * Two arms train the same small NeuronMesh (same seed, same data, same number
 * of loss evaluations) by keep-or-rollback hill climbing on the training set:
 *
 *   classic  each step nudges one connection weight
 *   ops      same, but 25% of steps instead try a different operation on one
 *            connection (from a fixed pool), and 5% a different combine rule
 *            on one neuron; plain weight * activation stays available, so a
 *            connection keeps its op only if it lowered the training loss
 *
 * Scored on a held-out test set. Several tasks, several seeds. Includes a
 * plain linear task as a control, where ops have nothing to add.
 *
 * Run: node scripts/build-backend.mjs && node benchmarks/connection_ops_benchmark.mjs
 * Options: --seeds N --budget N --json path
 */
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { writeFileSync } from 'node:fs';

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; };
const SEEDS = Number(arg('seeds', 8));
const BUDGET = Number(arg('budget', 2000));
const JSON_OUT = arg('json', '');
/** Classic arm's budget; defaults to BUDGET. Set it higher to give classic the same wall time as ops (the ops path is slower per step). */
const CLASSIC_BUDGET = Number(arg('classic-budget', BUDGET));
const ONLY = arg('only', ''); // 'classic' or 'ops' to run one arm
const NODES = 6, STEPS = 4, TRAIN = 64, TEST = 256;

const dist = (p) => pathToFileURL(resolve('dist/models && skills/core', p)).href;
const { NeuronMesh } = await import(dist('onebrain.js'));

const EDGE_POOL = ['mul', 'add', 'sub', 'div', 'pow', 'square', 'cube', 'sqrt', 'abs', 'neg', 'recip', 'sin', 'cos', 'atan', 'tanh', 'sinh',
  'exp', 'ln', 'min', 'max', 'relu', 'sigmoid', 'gelu', 'softplus', 'mean_geo', 'mean_harm', 'mean_rms', 'lse', 'floor', 'nint', 'sign',
  'gt', 'lt', 'and', 'or', 'distance', 'reflect', 'mod', 'frac', 'sinc'];
const COMBINE_POOL = ['sum', 'product', 'max', 'min', 'mean', 'lse', 'rms', 'median'];

const TASKS = {
  'linear (control)': ([a, b]) => 0.6 * a - 0.4 * b,
  'product x1*x2': ([a, b]) => a * b,
  'square x1^2': ([a]) => a * a,
  'sine sin(3 x1)': ([a]) => 0.9 * Math.sin(3 * a),
  'max(x1, x2)': ([a, b]) => Math.max(a, b),
  '|x1 - x2| / 2': ([a, b]) => Math.abs(a - b) / 2,
  'sign(x1 x2) (xor)': ([a, b]) => 0.8 * Math.sign(a * b),
};

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (r) => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

function data(f, n, r) { const out = []; for (let i = 0; i < n; i++) { const x = [r() * 2 - 1, r() * 2 - 1]; out.push([x, f(x)]); } return out; }

function predict(mesh, x) {
  const input = new Map();
  for (let id = 0; id < NODES; id++) input.set(id, 0); // fresh state per sample
  input.set(0, x[0]); input.set(1, x[1]);
  return mesh.propagate(input).finalStates.get(2) ?? 0;
}
function mse(mesh, set) { let s = 0; for (const [x, y] of set) { const d = predict(mesh, x) - y; s += d * d; } return s / set.length; }

function train(arm, task, seed) {
  const r = rng(seed * 7919 + 13);
  const trainSet = data(TASKS[task], TRAIN, rng(seed));
  const testSet = data(TASKS[task], TEST, rng(seed + 1000));
  const mesh = new NeuronMesh({ nodeCount: NODES, seed, connectionOps: arm === 'ops', activationFn: 'tanh', propagationSteps: STEPS, convergenceThreshold: 0 });
  const pairs = []; for (let i = 0; i < NODES; i++) for (let j = 0; j < NODES; j++) if (i !== j) pairs.push([i, j]);
  let loss = mse(mesh, trainSet);
  const t0 = Date.now();
  const budget = arm === 'classic' ? CLASSIC_BUDGET : BUDGET;
  for (let step = 0; step < budget; step++) {
    const roll = r();
    if (arm === 'ops' && roll < 0.25) {
      const [to, from] = pairs[Math.floor(r() * pairs.length)];
      const before = mesh.getConnectionOp(to, from);
      mesh.setConnectionOp(to, from, { op: EDGE_POOL[Math.floor(r() * EDGE_POOL.length)] });
      const l = mse(mesh, trainSet);
      if (l < loss) loss = l; else mesh.setConnectionOp(to, from, before);
    } else if (arm === 'ops' && roll < 0.30) {
      const id = Math.floor(r() * NODES);
      const before = mesh.getNodeCombine(id);
      mesh.setNodeCombine(id, { op: COMBINE_POOL[Math.floor(r() * COMBINE_POOL.length)] });
      const l = mse(mesh, trainSet);
      if (l < loss) loss = l; else mesh.setNodeCombine(id, before);
    } else {
      const [a, b] = pairs[Math.floor(r() * pairs.length)];
      const w = mesh.getNode(a).connections.get(b);
      mesh.updateConnection(a, b, w + 0.3 * gauss(r));
      const l = mse(mesh, trainSet);
      if (l < loss) loss = l; else mesh.updateConnection(a, b, w);
    }
  }
  const ops = mesh.exportConnectionOps();
  return { train: loss, test: mse(mesh, testSet), ms: Date.now() - t0, opsKept: ops.edges.map((e) => e[2].op), combineKept: ops.combine.map((c) => c[1].op) };
}

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const results = {};
console.log(`connection ops benchmark: ${NODES}-neuron mesh, ${STEPS} settle steps, ${BUDGET} loss evaluations (classic ${CLASSIC_BUDGET}), ${SEEDS} seeds, ${TRAIN} train / ${TEST} test samples\n`);
console.log('task                     guess-the-mean   classic test MSE   ops test MSE   ops better on   time classic/ops');
for (const task of Object.keys(TASKS)) {
  const c = [], o = [], kept = {};
  let tc = 0, to = 0;
  for (let s = 1; s <= SEEDS; s++) {
    const skip = { test: NaN, ms: 0, opsKept: [], combineKept: [] };
    const a = ONLY === 'ops' ? skip : train('classic', task, s), b = ONLY === 'classic' ? skip : train('ops', task, s);
    c.push(a.test); o.push(b.test); tc += a.ms; to += b.ms;
    for (const k of [...b.opsKept, ...b.combineKept.map((x) => `combine:${x}`)]) kept[k] = (kept[k] ?? 0) + 1;
  }
  const wins = c.filter((v, i) => o[i] < v).length;
  const ys = data(TASKS[task], 4096, rng(99)).map((d) => d[1]); const my = ys.reduce((a, b) => a + b, 0) / ys.length; const base = ys.reduce((a, y) => a + (y - my) ** 2, 0) / ys.length;
  results[task] = { meanBaseline: base, classic: c, ops: o, wins, seeds: SEEDS, keptOps: kept, msClassic: tc, msOps: to };
  console.log(`${task.padEnd(24)} ${base.toFixed(4).padStart(14)}   ${median(c).toFixed(4).padStart(12)}   ${median(o).toFixed(4).padStart(12)}   ${`${wins}/${SEEDS} seeds`.padStart(13)}   ${(tc / 1000).toFixed(1)}s / ${(to / 1000).toFixed(1)}s`);
}
console.log('\nmost-kept ops per task:');
for (const [task, r] of Object.entries(results)) console.log(`  ${task}: ${Object.entries(r.keptOps).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} x${v}`).join(', ') || '(none)'}`);
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ config: { NODES, STEPS, BUDGET, CLASSIC_BUDGET, SEEDS, TRAIN, TEST }, results }, null, 2));
