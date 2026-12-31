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
 * With --compare wiring it asks another question in the same way (owner,
 * 2026-12-30: "Communication goes through hubs"): plain connections only, and
 * the arms differ in how the neurons are wired:
 *
 *   all   16 neurons, every one wired to every other (120 connections)
 *   hubs  16 neurons through 4 hubs (18 connections)
 *   few    7 neurons, every one wired to every other (21 connections): about
 *          as many connections as hubs, spent on fewer neurons
 *
 * --compare pulses does the same for pulsed neurons (NEUROCLAW_PULSED_NEURONS):
 * plain, pulsed, and pulsed with hubs, 16 neurons each.
 *
 * --compare formula does the same for the owner's connection formula
 * (NEUROCLAW_CONNECTION_FORMULA), --nodes neurons each (6). Each arm also has what the
 * one before it has, and spends half of its steps on it:
 *
 *   plain   weights only
 *   bias    + a bias on every connection
 *   movers  + other neurons that move the weight and the bias, one level
 *   nested  + neurons that move those numbers in turn, any depth
 *           (--only plain,nested runs just those; --classic-budget N gives the
 *           plain arm more steps, for the same time as the slower arms)
 *
 * Run: node scripts/build-backend.mjs && node benchmarks/connection_ops_benchmark.mjs
 * Options: --compare wiring --seeds N --budget N --json path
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

/** Hubs or all-to-all: one arm on one task. The inputs and the output are the last neurons, so in the hub arm none of them is a hub. */
const WIRING = { all: { nodes: 16, wiring: 'all' }, hubs: { nodes: 16, wiring: 'hubs' }, few: { nodes: 7, wiring: 'all' } };
const PULSES = { plain: { nodes: 16, wiring: 'all' }, pulsed: { nodes: 16, wiring: 'all', pulsed: true }, 'hubs+pulsed': { nodes: 16, wiring: 'hubs', pulsed: true } };
function trainWiring(arm, task, seed) {
  const { nodes, wiring, pulsed } = { ...WIRING, ...PULSES }[arm], r = rng(seed * 7919 + 13);
  const trainSet = data(TASKS[task], TRAIN, rng(seed)), testSet = data(TASKS[task], TEST, rng(seed + 1000));
  const mesh = new NeuronMesh({ nodeCount: nodes, wiring, pulsed, seed, connectionOps: false, activationFn: 'tanh', propagationSteps: 6, convergenceThreshold: 0 });
  const links = mesh.getTopology().edges.map(([a, b]) => [a, b]);
  const start = new Map(Array.from({ length: nodes }, (_, id) => [id, 0]));
  const err = (set) => { let s = 0; for (const [x, y] of set) { start.set(nodes - 1, x[0]); start.set(nodes - 2, x[1]); mesh.clearHeld(); const d = (mesh.propagate(start).finalStates.get(nodes - 3) ?? 0) - y; s += d * d; } return s / set.length; };
  let loss = err(trainSet); const t0 = Date.now();
  for (let step = 0; step < BUDGET; step++) {
    const [a, b] = links[Math.floor(r() * links.length)], w = mesh.getNode(a).connections.get(b);
    mesh.updateConnection(a, b, w + 0.3 * gauss(r));
    const l = err(trainSet);
    if (l < loss) loss = l; else mesh.updateConnection(a, b, w);
  }
  return { train: loss, test: err(testSet), ms: Date.now() - t0, links: links.length };
}

/** The connection formula: weights as above, and from the 'bias' arm on, half of the steps change a formula instead. */
const FORMULAS = { plain: 0, bias: 1, movers: 2, nested: 3 };
function changedFormula(old, level, links, r) {
  const f = old ?? { bias: 0 };
  if (level === 1 || r() < 0.25) { f.bias = (f.bias ?? 0) + 0.3 * gauss(r); return f; }
  const list = r() < 0.5 ? (f.weightBy ??= []) : (f.biasBy ??= []), spots = [list], movers = [];
  for (let i = 0; i < spots.length; i++) for (const m of spots[i]) { movers.push(m); if (level === 3) spots.push(m.by ??= []); }
  if (movers.length && r() < 0.5) movers[Math.floor(r() * movers.length)].times += 0.3 * gauss(r);
  else spots[Math.floor(r() * spots.length)].push({ from: links[Math.floor(r() * links.length)], times: 0.3 * gauss(r) });
  return f;
}
function trainFormula(arm, task, seed) {
  const level = FORMULAS[arm], nodes = Number(arg('nodes', 6)), r = rng(seed * 7919 + 13);
  const trainSet = data(TASKS[task], TRAIN, rng(seed)), testSet = data(TASKS[task], TEST, rng(seed + 1000));
  const mesh = new NeuronMesh({ nodeCount: nodes, seed, connectionOps: false, connectionFormula: level > 0, activationFn: 'tanh', propagationSteps: 6, convergenceThreshold: 0 });
  const links = mesh.getTopology().edges.map(([a, b]) => [a, b]);
  const start = new Map(Array.from({ length: nodes }, (_, id) => [id, 0]));
  const err = (set) => { let s = 0; for (const [x, y] of set) { start.set(nodes - 1, x[0]); start.set(nodes - 2, x[1]); const d = (mesh.propagate(start).finalStates.get(nodes - 3) ?? 0) - y; s += d * d; } return s / set.length; };
  let loss = err(trainSet); const t0 = Date.now();
  for (let step = 0; step < (arm === 'plain' ? CLASSIC_BUDGET : BUDGET); step++) {
    let [a, b] = links[Math.floor(r() * links.length)], undo;
    if (level && r() < 0.5) {
      if (r() < 0.5) [a, b] = [b, a]; // a formula belongs to one direction
      const old = mesh.getConnectionFormula(a, b);
      mesh.setConnectionFormula(a, b, changedFormula(mesh.getConnectionFormula(a, b), level, [...mesh.getNode(a).connections.keys()], r));
      undo = () => mesh.setConnectionFormula(a, b, old);
    } else {
      const w = mesh.getNode(a).connections.get(b);
      mesh.updateConnection(a, b, w + 0.3 * gauss(r));
      undo = () => mesh.updateConnection(a, b, w);
    }
    const l = err(trainSet);
    if (l < loss) loss = l; else undo();
  }
  let depth = 0; const look = (list, d) => { for (const m of list ?? []) { depth = Math.max(depth, d); look(m.by, d + 1); } };
  for (const [, , f] of mesh.exportConnectionFormulas()) { look(f.weightBy, 1); look(f.biasBy, 1); }
  return { train: loss, test: err(testSet), ms: Date.now() - t0, depth };
}

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const results = {};
if (arg('compare', '') === 'formula') {
  const only = arg('task', ''), arms = Object.keys(FORMULAS).filter((a) => !ONLY || ONLY.split(',').includes(a));
  console.log(`the connection formula: ${arg('nodes', 6)} neurons, ${BUDGET} loss evaluations (plain ${CLASSIC_BUDGET}), ${SEEDS} seeds, median error on ${TEST} unseen samples (lower is better)\n`);
  console.log(`task                    ${arms.map((a) => a.padStart(9)).join('')}   better than plain: ${arms.filter((a) => a !== 'plain').join('/')}   nested better than movers   depth   ms ${arms.join('/')}`);
  for (const task of Object.keys(TASKS).filter((t) => t.includes(only))) {
    const runs = Object.fromEntries(arms.map((a) => [a, Array.from({ length: SEEDS }, (_, i) => trainFormula(a, task, i + 1))]));
    const wins = (a, b) => !runs[a] || !runs[b] ? '-' : runs[a].filter((x, i) => x.test < runs[b][i].test).length;
    results[task] = runs;
    console.log(`${task.padEnd(24)}${arms.map((a) => median(runs[a].map((x) => x.test)).toFixed(4).padStart(9)).join('')}   ${arms.filter((a) => a !== 'plain').map((a) => wins(a, 'plain')).join('/')} of ${SEEDS}   ${wins('nested', 'movers')} of ${SEEDS}   ${runs.nested ? median(runs.nested.map((x) => x.depth)) : '-'}   ${arms.map((a) => Math.round(median(runs[a].map((x) => x.ms)))).join('/')}`);
  }
  if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ config: { BUDGET, SEEDS, TRAIN, TEST, FORMULAS, nodes: Number(arg('nodes', 6)) }, results }, null, 2));
  process.exit(0);
}
if (arg('compare', '') === 'pulses') {
  const only = arg('task', ''), arms = Object.keys(PULSES);
  console.log(`plain or pulsed neurons: ${BUDGET} loss evaluations, ${SEEDS} seeds, median error on ${TEST} unseen samples (lower is better)\n`);
  console.log(`task                    ${arms.map((a) => a.padStart(13)).join('')}   pulsed better than plain`);
  for (const task of Object.keys(TASKS).filter((t) => t.includes(only))) {
    const runs = Object.fromEntries(arms.map((a) => [a, Array.from({ length: SEEDS }, (_, i) => trainWiring(a, task, i + 1).test)]));
    results[task] = runs;
    console.log(`${task.padEnd(24)}${arms.map((a) => median(runs[a]).toFixed(4).padStart(13)).join('')}   ${runs.pulsed.filter((x, i) => x < runs.plain[i]).length}/${SEEDS} seeds`);
  }
  if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ config: { BUDGET, SEEDS, TRAIN, TEST, PULSES }, results }, null, 2));
  process.exit(0);
}
if (arg('compare', '') === 'wiring') {
  const only = arg('task', ''), arms = Object.keys(WIRING);
  console.log(`hubs or all-to-all: ${BUDGET} loss evaluations, ${SEEDS} seeds, 6 settle steps, median error on ${TEST} unseen samples (lower is better)\n`);
  console.log(`task                    ${arms.map((a) => a.padStart(9)).join('')}   hubs better than all   than few   ms ${arms.join('/')}`);
  for (const task of Object.keys(TASKS).filter((t) => t.includes(only))) {
    const runs = Object.fromEntries(arms.map((a) => [a, Array.from({ length: SEEDS }, (_, i) => trainWiring(a, task, i + 1))]));
    const wins = (a) => runs.hubs.filter((h, i) => h.test < runs[a][i].test).length;
    results[task] = runs;
    console.log(`${task.padEnd(24)}${arms.map((a) => median(runs[a].map((x) => x.test)).toFixed(4).padStart(9)).join('')}   ${`${wins('all')}/${SEEDS} seeds`.padStart(20)}   ${`${wins('few')}/${SEEDS}`.padStart(8)}   ${arms.map((a) => Math.round(median(runs[a].map((x) => x.ms)))).join('/')}`);
  }
  if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ config: { BUDGET, SEEDS, TRAIN, TEST, WIRING }, results }, null, 2));
  process.exit(0);
}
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
