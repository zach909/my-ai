// Does the elastic mesh earn its place? A matched comparison with a TinyGPT-style attention baseline.
//
//   node benchmarks/mesh_vs_attention.mjs --selfcheck          gradient check, equivalence with the real ElasticCoreBlock, wiring controls
//   node benchmarks/mesh_vs_attention.mjs --phase 1            attention vs mesh, 5 seeds (headline result)
//   node benchmarks/mesh_vs_attention.mjs --phase 2            mechanism ablations on the mesh, 3 seeds
//   node benchmarks/mesh_vs_attention.mjs --sweep              learning-rate sweep on a seed not used for results (validation split)
//   node benchmarks/mesh_vs_attention.mjs --phase all          phases 1 and 2
//
// Options: --seeds 1,2,3  --steps N  --batch N  --lr X  --jobs N  --configs a,b  --out DIR  --dist DIR
//
// Same tokenizer (none: the 256 byte values), same data split (file-level: train / validation / test, the test
// files are never trained on), same batches for a given seed, same optimiser (AdamW, warmup + cosine, clip 1.0),
// same shared initial weights. Node built-ins only; the repo's own trainer.ts helpers do the softmax, the
// cross-entropy and the gradient clip, and the repo's own ElasticCoreBlock / ValueRangeAllocator are the
// reference the mesh code is checked against. One JSON artifact per commit.
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';
import { createLM, countParams, seqLoss, applyStep, lrAt, ledgerFeedbackSeq, mulberry32, meshForwardForCheck } from './lib/tiny-lm.mjs';
import { createHash } from 'node:crypto';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const args = process.argv.slice(2);
const has = (n) => args.includes('--' + n);
const opt = (n, f) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : f; };
const dist = resolve(ROOT, opt('dist', 'dist'));

// ---------------------------------------------------------------- configurations
const MODEL = { V: 256, d: 32, T: 64, hidden: 128, heads: 4 };
const FULL = { vale: 'ledger', flag: true, density: 1.0, moe: true, qil: true };
const OFF = { vale: 'off', flag: false, density: 1.0, moe: false, qil: false };
const mesh = (o) => ({ mix: 'mesh', mesh: o });
export const CONFIGS = {
  // phase 1
  attn: { mix: 'attn' },
  gru: { mix: 'gru' },
  mesh: mesh({}), // the mesh as the repo trains it today: static vale, input flag, neuron 0 driven, no routing, no QIL
  // floors and controls
  none: { mix: 'none' },
  'mesh-reservoir': mesh({ freeze: true }),
  'mesh-nocarry': mesh({ carry: false }),
  // phase 2: every mechanism on, then one (or two) off
  'mesh-core': mesh(OFF),
  'mesh-full': mesh(FULL),
  'full-no-vale': mesh({ ...FULL, vale: 'off' }),
  'full-static-vale': mesh({ ...FULL, vale: 'static' }),
  'full-no-qil': mesh({ ...FULL, qil: false }),
  'full-no-moe': mesh({ ...FULL, moe: false }),
  'full-no-flag': mesh({ ...FULL, flag: false }),
  'full-density-0.3': mesh({ ...FULL, density: 0.3 }),
  'full-no-vale-no-moe': mesh({ ...FULL, vale: 'off', moe: false }),
  'full-no-vale-density-0.3': mesh({ ...FULL, vale: 'off', density: 0.3 }),
  'full-no-moe-density-0.3': mesh({ ...FULL, moe: false, density: 0.3 }),
  'full-no-qil-no-vale': mesh({ ...FULL, qil: false, vale: 'off' }),
  'full-no-moe-no-qil': mesh({ ...FULL, moe: false, qil: false }),
};
const PHASE1 = ['attn', 'mesh', 'none', 'mesh-reservoir', 'mesh-nocarry'];
const PHASE2 = ['mesh-core', 'mesh-full', 'full-no-vale', 'full-static-vale', 'full-no-qil', 'full-no-moe', 'full-no-flag', 'full-density-0.3',
  'full-no-vale-no-moe', 'full-no-vale-density-0.3', 'full-no-moe-density-0.3', 'full-no-qil-no-vale', 'full-no-moe-no-qil'];

// ---------------------------------------------------------------- build + repo helpers
function ensureBuild() {
  const trainer = join(dist, 'models && skills', 'trainer.js');
  const one = join(dist, 'models && skills', 'core', 'onebrain.js');
  if (existsSync(trainer) && existsSync(one)) return;
  const tsc = existsSync(join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc')) ? [process.execPath, join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc')] : ['tsc'];
  console.error('building trainer.ts + onebrain.ts into ' + dist + ' (type errors about missing @types/node do not stop the emit)');
  try {
    execFileSync(tsc[0], [...tsc.slice(1), 'models && skills/trainer.ts', '--ignoreConfig', '--target', 'ES2020', '--module', 'ESNext', '--moduleResolution', 'bundler',
      '--skipLibCheck', '--outDir', dist, '--rootDir', '.'], { cwd: ROOT, stdio: 'pipe' });
  } catch (e) { /* tsc exits non-zero on the @types/node errors; the files below are what matters */ }
  if (!existsSync(trainer) || !existsSync(one)) throw new Error('build failed: no tsc, or the compile emitted nothing');
}
export async function loadUtil() {
  ensureBuild();
  const t = await import(pathToFileURL(join(dist, 'models && skills', 'trainer.js')).href);
  const o = await import(pathToFileURL(join(dist, 'models && skills', 'core', 'onebrain.js')).href);
  return { stableSoftmax: t.stableSoftmax, crossEntropyLoss: t.crossEntropyLoss, gradClipScale: t.gradClipScale, ElasticCoreBlock: o.ElasticCoreBlock, ValueRangeAllocator: o.ValueRangeAllocator };
}
function git(...a) { try { return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return ''; } }

// ---------------------------------------------------------------- data: file-level split of the repo's own prose
function walk(dir, out) {
  for (const n of readdirSync(dir).sort()) {
    const p = join(dir, n), s = statSync(p);
    if (s.isDirectory()) walk(p, out); else if (n.endsWith('.md')) out.push(p);
  }
}
export function loadData() {
  const files = []; walk(join(ROOT, 'docs'), files); walk(join(ROOT, 'wiki'), files);
  files.sort();
  const parts = { train: [], val: [], test: [] }, names = { train: [], val: [], test: [] };
  // NEUROCLAW_BENCH_SPLIT=v2 (BRUTAL.md, after the first sealed test was spent): the old test files (i % 10 = 0) are set aside unused,
  // a fresh test set is i % 10 = 2 (files over 100 KB stay in training so one huge file cannot take a third of it), validation is unchanged, and the rest is training. Default: the original split.
  const v2 = process.env.NEUROCLAW_BENCH_SPLIT === 'v2';
  files.forEach((f, i) => { const r = i % 10, k = v2 ? (r === 0 ? null : r === 2 && statSync(f).size <= 100000 ? 'test' : r === 1 ? 'val' : 'train') : (r === 0 ? 'test' : r === 1 ? 'val' : 'train'); if (!k) return; parts[k].push(readFileSync(f)); names[k].push(f.slice(ROOT.length + 1)); });
  const cat = (a) => new Uint8Array(Buffer.concat(a.flatMap((b) => [b, Buffer.from('\n\n')])));
  return { train: cat(parts.train), val: cat(parts.val), test: cat(parts.test), names };
}
function shingleOverlap(train, test, n = 32) {
  const seen = new Set();
  const h = (a, i) => { let x = 2166136261; for (let k = 0; k < n; k++) x = Math.imul(x ^ a[i + k], 16777619); return x >>> 0; };
  for (let i = 0; i + n <= train.length; i++) seen.add(h(train, i));
  let hit = 0, tot = 0;
  for (let i = 0; i + n <= test.length; i += n) { tot++; if (seen.has(h(test, i))) hit++; }
  return { n, windows: tot, inTrain: hit, fraction: hit / Math.max(1, tot) };
}

// ---------------------------------------------------------------- training + evaluation
export function evaluate(m, data, maxWindows = 2500) {
  const { T } = m.cfg; let sum = 0, count = 0;
  const toks = new Uint8Array(T), tg = new Uint8Array(T);
  for (let w = 0, i = 0; w < maxWindows && i + T + 1 <= data.length; w++, i += T) {
    for (let t = 0; t < T; t++) { toks[t] = data[i + t]; tg[t] = data[i + t + 1]; }
    sum += seqLoss(m, toks, tg, 0); count += T;
  }
  return sum / count;
}

export function trainRun({ cfgName, cfg, seed, steps, batch, lr, data, util, quiet = true }) {
  const m = createLM({ ...MODEL, ...cfg }, seed, util);
  const counts = countParams(m);
  const w0 = m.mW ? Float64Array.from(m.mW.w) : null;
  const rng = mulberry32(seed * 15485863 + 7);
  const { T } = m.cfg, toks = new Uint8Array(T), tg = new Uint8Array(T);
  const gs = 1 / (batch * T);
  let trainTail = [], t0 = process.hrtime.bigint(), stepNs = 0n;
  let valeAtStart = m.vale ? Array.from(m.vale) : null;
  for (let step = 0; step < steps; step++) {
    const ts = process.hrtime.bigint();
    let lossSum = 0;
    for (let b = 0; b < batch; b++) {
      const s = Math.floor(rng() * (data.train.length - T - 1));
      for (let t = 0; t < T; t++) { toks[t] = data.train[s + t]; tg[t] = data.train[s + t + 1]; }
      lossSum += seqLoss(m, toks, tg, gs, step >= steps - 50);
      if (m.ledger) ledgerFeedbackSeq(m, T);
    }
    const sum = applyStep(m, lrAt(step, steps, lr), step);
    stepNs += process.hrtime.bigint() - ts;
    const l = lossSum / (batch * T);
    if (!Number.isFinite(l)) return { cfgName, seed, error: 'non-finite loss at step ' + step };
    if (step >= steps - 50) trainTail.push(l);
    if (!quiet && step % 100 === 0) console.error(`${cfgName} seed ${seed} step ${step} loss ${l.toFixed(4)}`);
  }
  const valLoss = evaluate(m, data.val), testLoss = evaluate(m, data.test);
  let drift = null;
  if (w0) { let a = 0, b = 0; for (let i = 0; i < w0.length; i++) { a += (m.mW.w[i] - w0[i]) ** 2; b += w0[i] ** 2; } drift = Math.sqrt(a / Math.max(1e-30, b)); }
  const stats = {};
  if (m.mesh) {
    stats.gatedFraction = m.stats.ticks ? m.stats.gatedTicks / m.stats.ticks : 0;
    stats.vale = Array.from(m.vale).map((v) => +v.toFixed(4)); stats.valeAtStart = valeAtStart.map((v) => +v.toFixed(4));
    stats.plasticityMean = m.plastMean;
    if (m.ledger) { stats.ledgerUpdates = m.ledgerUpdates; stats.ledgerSum = Array.from(m.vale).reduce((a, b) => a + b, 0); }
    stats.meshWeightDrift = drift;
  }
  return {
    cfgName, seed, steps, batch, lr, params: counts.total, effectiveParams: counts.effective, blockParams: counts.block,
    trainLossLast50: trainTail.reduce((a, b) => a + b, 0) / trainTail.length,
    valLoss, testLoss, testPpl: Math.exp(testLoss), testBpb: testLoss / Math.LN2,
    msPerStep: Number(stepNs) / 1e6 / steps, trainSeconds: Number(stepNs) / 1e9,
    peakRssMB: process.resourceUsage().maxRSS / 1024, stats,
  };
}

// ---------------------------------------------------------------- statistics
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a) => a.length < 2 ? 0 : Math.sqrt(a.reduce((s, x) => s + (x - mean(a)) ** 2, 0) / (a.length - 1));
const T975 = [0, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228];
function summarize(rows, key) { const v = rows.map((r) => r[key]); return { mean: mean(v), sd: sd(v), min: Math.min(...v), max: Math.max(...v), n: v.length }; }
function paired(rowsA, rowsB, key) {
  const bySeed = new Map(rowsB.map((r) => [r.seed, r]));
  const d = rowsA.filter((r) => bySeed.has(r.seed)).map((r) => r[key] - bySeed.get(r.seed)[key]);
  const n = d.length, mu = mean(d), s = sd(d), se = s / Math.sqrt(n), tc = T975[Math.min(10, Math.max(1, n - 1))] ?? 2.0;
  return { n, meanDiff: mu, sdDiff: s, ci95: [mu - tc * se, mu + tc * se] };
}
function verdict(diff, sdA, sdB) {
  const excludes0 = diff.ci95[0] > 0 || diff.ci95[1] < 0, bigger = Math.abs(diff.meanDiff) > Math.max(sdA, sdB);
  return excludes0 && bigger ? 'exceeds noise' : excludes0 ? 'CI excludes 0 but gap <= seed sd' : 'within noise';
}

// ---------------------------------------------------------------- pool
function runWorker(cfgName, seed, o) {
  return new Promise((res) => {
    const a = [fileURLToPath(import.meta.url), '--worker', cfgName, '--seed', String(seed), '--steps', String(o.steps), '--batch', String(o.batch), '--lr', String(o.lr), '--dist', dist];
    const p = spawn(process.execPath, a, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (c) => (out += c)); p.stderr.on('data', (c) => (err += c));
    p.on('close', (code) => {
      try { res(JSON.parse(out.trim().split('\n').pop())); } catch { res({ cfgName, seed, error: `worker exit ${code}: ${err.slice(-400)}` }); }
    });
  });
}
async function pool(tasks, jobs, o, onResult = () => {}) {
  const results = []; let next = 0;
  const lane = async () => {
    while (next < tasks.length) {
      const [c, s] = tasks[next++]; const t = Date.now();
      const r = await runWorker(c, s, o); results.push(r); onResult(r);
      console.error(`[${results.length}/${tasks.length}] ${c} seed ${s}: ${r.error ? 'ERROR ' + r.error : `test ${r.testLoss.toFixed(4)} (${((Date.now() - t) / 1000).toFixed(0)}s)`}`);
    }
  };
  await Promise.all(Array.from({ length: jobs }, lane));
  return results;
}

// ---------------------------------------------------------------- self-check
async function selfcheck() {
  const util = await loadUtil(); let fails = 0;
  const ok = (name, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); if (!pass) fails++; };
  const tiny = { V: 256, d: 8, T: 6, hidden: 16, heads: 2 };
  const seqs = []; { const r = mulberry32(5); for (let i = 0; i < 2; i++) { const a = new Uint8Array(6), b = new Uint8Array(6); for (let t = 0; t < 6; t++) { a[t] = Math.floor(r() * 256); b[t] = Math.floor(r() * 256); } seqs.push([a, b]); } }
  const total = (m) => { let s = 0; for (const [a, b] of seqs) s += seqLoss(m, a, b, 0); return s; };
  const gradcheck = (name, cfg) => {
    const m = createLM({ ...tiny, ...cfg }, 11, util);
    // make everything non-trivial so no gradient is accidentally zero
    const r = mulberry32(99); for (const p of m.params) if (p.w.some((x) => x !== 0)) for (let i = 0; i < p.n; i++) if (p.w[i] !== 0 || p.name.endsWith('.b')) p.w[i] += (r() - 0.5) * 0.1;
    for (const p of m.params) p.g.fill(0);
    for (const [a, b] of seqs) seqLoss(m, a, b, 1);
    let worst = 0, worstName = '', checked = 0, zero = 0;
    for (const p of m.params) {
      const analytic = Float64Array.from(p.g);
      const idx = []; const rr = mulberry32(p.n + 3);
      while (idx.length < Math.min(14, p.n)) idx.push(Math.floor(rr() * p.n));
      for (const i of idx) {
        const w = p.w[i], e = 1e-5; p.w[i] = w + e; const hi = total(m); p.w[i] = w - e; const lo = total(m); p.w[i] = w;
        const num = (hi - lo) / (2 * e), an = analytic[i];
        const err = Math.abs(num - an) / Math.max(1e-4, Math.abs(num) + Math.abs(an)); checked++;
        if (Math.abs(num) < 1e-9 && Math.abs(an) < 1e-9) zero++;
        if (err > worst) { worst = err; worstName = `${p.name}[${i}] analytic ${an.toExponential(3)} numeric ${num.toExponential(3)}`; }
      }
    }
    ok(`gradient check: ${name}`, worst < 1e-5, `max rel err ${worst.toExponential(2)} over ${checked} entries (${zero} with ~zero gradient)${worst >= 1e-5 ? ' at ' + worstName : ''}`);
  };
  console.log('== 1. back-propagation vs finite differences (tiny model, float64) ==');
  gradcheck('attention', { mix: 'attn' });
  gradcheck('attention, 2 layers', { mix: 'attn', layers: 2 });
  gradcheck('attention, 3 layers, 4 heads (d=8, T=6)', { mix: 'attn', layers: 3, heads: 4 });
  gradcheck('no mixing', { mix: 'none' });
  gradcheck('GRU', { mix: 'gru', gruH: 8 });
  gradcheck('plain RNN', { mix: 'rnn', rnnH: 8 });
  gradcheck('mesh, learned-taps layer in place of the QIL proxy', { mix: 'mesh', mesh: { N: 4, SD: 4, qil: 'learned' } });
  gradcheck('mesh, learned vale (per-neuron sigmoid parameter, exact gradient)', { mix: 'mesh', mesh: { N: 4, SD: 4, vale: 'learned' } });
  gradcheck('mesh, trainer defaults', { mix: 'mesh', mesh: { N: 4, SD: 4 } });
  gradcheck('mesh, everything on (moe + qil + density .5 + static vale)', { mix: 'mesh', mesh: { N: 4, SD: 4, moe: true, qil: true, density: 0.5 } });
  gradcheck('mesh, self blocks + gate + inject all', { mix: 'mesh', mesh: { N: 4, SD: 4, self: true, gate: true, inject: 'all' } });
  gradcheck('mesh, per-element gate + inject all', { mix: 'mesh', mesh: { N: 4, SD: 4, gate: 'unit', inject: 'all' } });
  gradcheck('mesh, per-element state gate + inject all + self, K=3', { mix: 'mesh', mesh: { N: 4, SD: 4, gate: 'unit-state', inject: 'all', self: true, K: 3, gateInit: 0.5 } });
  gradcheck('mesh, no driven neuron, vale off, state gate, inject all', { mix: 'mesh', mesh: { N: 4, SD: 4, gate: 'unit-state', gateInit: 0.5, inject: 'all', vale: 'off', drive: 0 } });
  gradcheck('mesh, reset gate + state gate + inject all + self, K=3', { mix: 'mesh', mesh: { N: 4, SD: 4, rgate: true, gate: 'unit-state', gateInit: 0.5, inject: 'all', self: true, K: 3 } });
  gradcheck('mesh, wide input + reset gate + state gate + self, K=3', { mix: 'mesh', mesh: { N: 4, SD: 4, wide: true, rgate: true, gate: 'unit-state', gateInit: 0.5, self: true, K: 3 } });
  gradcheck('mesh, exact sparse mask N5 + reset gate + state gate + self', { mix: 'mesh', mesh: { N: 5, SD: 4, density: 0.5, maskExact: true, rgate: true, gate: 'unit-state', gateInit: 0.5, self: true, inject: 'all' } });
  gradcheck('mesh, gates read every neuron (state gate + reset gate + self), K=2', { mix: 'mesh', mesh: { N: 4, SD: 4, gateAll: true, rgate: true, gate: 'unit-state', gateInit: 0.5, self: true, inject: 'all', K: 2 } });
  gradcheck('mesh, gates read the embedding and every neuron (gateWide + gateAll + wide), K=1', { mix: 'mesh', mesh: { N: 4, SD: 4, gateWide: true, gateAll: true, wide: true, rgate: true, gate: 'unit-state', gateInit: 0.5, self: true, K: 1 } });
  gradcheck('mesh, no driven neuron + wide + gateWide + gateAll, K=1', { mix: 'mesh', mesh: { N: 4, SD: 4, drive: 0, gateWide: true, gateAll: true, wide: true, rgate: true, gate: 'unit-state', gateInit: 0.7, readout: 'concat', K: 1 } });
  gradcheck('mesh, wide input alone (fixed vale)', { mix: 'mesh', mesh: { N: 4, SD: 4, wide: true } });
  gradcheck('mesh, reset gate alone (driven neuron, flag)', { mix: 'mesh', mesh: { N: 4, SD: 4, rgate: true } });
  gradcheck('mesh, concat readout', { mix: 'mesh', mesh: { N: 4, SD: 4, readout: 'concat' } });
  gradcheck('mesh, learned input-dependent gate', { mix: 'mesh', mesh: { N: 4, SD: 4, gate: true } });
  gradcheck('mesh, input into every neuron', { mix: 'mesh', mesh: { N: 4, SD: 4, inject: 'all' } });
  gradcheck('mesh, concat + gate + inject all + moe + qil, K=3', { mix: 'mesh', mesh: { N: 4, SD: 4, readout: 'concat', gate: true, inject: 'all', moe: true, qil: true, K: 3 } });
  gradcheck('mesh, no flag, no carry, drive 3 neurons, K=3', { mix: 'mesh', mesh: { N: 4, SD: 4, flag: false, carry: false, drive: 3, K: 3, vale: 'off' } });

  console.log('\n== 2. my mesh forward == the real ElasticCoreBlock.forward ==');
  {
    const N = 8, SD = 8, d = 32, K = 2, Tn = 12;
    const real = new util.ElasticCoreBlock({ neuronCount: N, stateDim: SD, inputDim: d, outputDim: d, maxTicks: K, convergenceThreshold: 0, seed: 4242 });
    const rp = real.getParameters();
    const m = createLM({ ...MODEL, mix: 'mesh', mesh: { N, SD, K } }, 3, util);
    m.mW.w.set(rp.weights); m.mB.w.set(rp.biases); m.mIn.w.set(rp.inputProjection); m.mOut.w.set(rp.outputProjection);
    const r = mulberry32(7), C = m.cache; let worst = 0;
    for (let t = 0; t < Tn; t++) for (let i = 0; i < d; i++) C.h1[t * d + i] = (r() - 0.5) * 3;
    const vale = new Map(); for (let n = 0; n < N; n++) vale.set(n, n === 1 ? 0.9 : 0.1);
    // run the real block token by token with its persistent state, and my block over the same sequence
    const mm = m; mm.cfg.T = Tn; meshForwardForCheck(mm, Tn);
    for (let t = 0; t < Tn; t++) {
      const out = real.forward(Float32Array.from(C.h1.subarray(t * d, (t + 1) * d)), { vale, drivenNeurons: new Set([0]) }).output;
      for (let o = 0; o < d; o++) worst = Math.max(worst, Math.abs(out[o] - C.mix[t * d + o]));
    }
    mm.cfg.T = MODEL.T;
    ok('forward output equals the real block over 12 bytes (state carried, vale 0.9/0.1)', worst < 1e-5, `max abs diff ${worst.toExponential(2)} (real block is float32)`);
  }

  console.log('\n== 3. wiring controls: is each mechanism actually in the learning path? ==');
  {
    const data = loadData();
    const base = (o) => ({ ...MODEL, mix: 'mesh', mesh: o });
    const batchOf = (T, k) => { const a = new Uint8Array(T), b = new Uint8Array(T); for (let t = 0; t < T; t++) { a[t] = data.train[k * 97 + t]; b[t] = data.train[k * 97 + t + 1]; } return [a, b]; };
    const runSteps = (cfg, n = 6) => {
      const m = createLM(cfg, 21, util);
      for (let s = 0; s < n; s++) { const [a, b] = batchOf(MODEL.T, s); seqLoss(m, a, b, 1 / MODEL.T, true); applyStep(m, 3e-3, s); if (m.ledger) ledgerFeedbackSeq(m, MODEL.T); }
      return m;
    };
    const dist2 = (x, y) => { let s = 0; for (let i = 0; i < x.length; i++) s += (x[i] - y[i]) ** 2; return Math.sqrt(s); };
    const ref = runSteps(base({ ...OFF }));
    const rel = (x, y) => dist2(x.mW.w, y.mW.w) / (dist2(x.mW.w, new Float64Array(x.mW.n)) + 1e-12);
    // vale static: the neuron with vale 0.9 must move less in the update, and the forward state blend must differ
    const vs = runSteps(base({ ...OFF, vale: 'static' }));
    const rowMove = (m, m0, n) => { const N = m.mesh.N, SD = m.mesh.SD, a = n * N * SD * SD; let s = 0; for (let i = a; i < a + N * SD * SD; i++) s += Math.abs(m.mW.w[i] - m0.mW.w[i]); return s; };
    const init = createLM(base({ ...OFF }), 21, util);
    const ratioOff = rowMove(ref, init, 1) / (rowMove(ref, init, 2) + 1e-12), ratioStatic = rowMove(vs, init, 1) / (rowMove(vs, init, 2) + 1e-12);
    ok('vale (static): the 0.9-vale neuron changes its weights less than a 0.1-vale neuron', ratioStatic < 0.5 * ratioOff, `movement ratio neuron1/neuron2: off ${ratioOff.toFixed(3)}, static ${ratioStatic.toFixed(3)}`);
    ok('vale (static): weights after 6 steps differ from vale off', rel(vs, ref) > 1e-3, `relative difference ${rel(vs, ref).toExponential(2)}`);
    // vale ledger
    const lg = runSteps(base({ ...OFF, vale: 'ledger' }), 40);
    const spread = Math.max(...lg.vale) - Math.min(...lg.vale), sum = lg.vale.reduce((a, b) => a + b, 0);
    ok('vale (ledger): the real ValueRangeAllocator is driven and moves the budget (zero-sum)', lg.ledgerUpdates > 0 && spread > 1e-6 && Math.abs(sum - 1) < 1e-9, `updates ${lg.ledgerUpdates}, vale spread ${spread.toExponential(2)}, sum ${sum.toFixed(12)}`);
    // MoE
    const mo = runSteps(base({ ...OFF, moe: true }));
    const gf = mo.stats.gatedTicks / Math.max(1, mo.stats.ticks);
    ok('MoE / net-skill routing proxy: some neuron-ticks are frozen, not all', gf > 0.05 && gf < 0.95, `frozen fraction ${gf.toFixed(3)}; weights differ from routing off by ${rel(mo, ref).toExponential(2)}`);
    // QIL
    const qi = runSteps(base({ ...OFF, qil: true }));
    ok('QIL proxy: changes the readout and the weights', rel(qi, ref) > 1e-3, `relative weight difference ${rel(qi, ref).toExponential(2)}`);
    // flag
    const fl = runSteps(base({ ...OFF, flag: true }));
    ok('input-source flag: changes the weights', rel(fl, ref) > 1e-3, `relative weight difference ${rel(fl, ref).toExponential(2)}`);
    // density
    const de = runSteps(base({ ...OFF, density: 0.3 }));
    const N = de.mesh.N, SD = de.mesh.SD; let blocks = 0, nonzero = 0, leaked = 0;
    for (let t = 0; t < N; t++) for (let s = 0; s < N; s++) { if (t === s) continue; blocks++; if (de.mask[t * N + s]) nonzero++; else { const a = (t * N + s) * SD * SD; for (let i = 0; i < SD * SD; i++) if (de.mW.w[a + i] !== init.mW.w[a + i] && Math.abs(de.mW.w[a + i] - init.mW.w[a + i]) > 0.5) leaked++; } }
    ok('density 0.3: the masked fraction matches and masked blocks are not used', Math.abs(nonzero / blocks - 0.3) < 0.15 && leaked === 0, `kept ${nonzero}/${blocks} blocks`);
    // carry: does information cross positions at all?
    const probe = (carry) => {
      const m = createLM(base({ ...OFF, carry }), 21, util); const [a, b] = batchOf(MODEL.T, 3);
      m.mW.w.forEach((_, i) => { if (m.mW.w[i] !== 0) m.mW.w[i] *= 4; });
      seqLoss(m, a, b, 0); const o1 = Float64Array.from(m.cache.mix);
      const a2 = Uint8Array.from(a); a2[0] = (a2[0] + 100) & 255; seqLoss(m, a2, b, 0);
      let dif = 0; for (let i = 5 * MODEL.d; i < 6 * MODEL.d; i++) dif = Math.max(dif, Math.abs(m.cache.mix[i] - o1[i])); return dif;
    };
    const dC = probe(true), dN = probe(false);
    ok('state carry: changing byte 0 changes the mesh output at byte 5 (and not when carry is off)', dC > 1e-6 && dN === 0, `with carry ${dC.toExponential(2)}, without ${dN}`);
  }
  console.log(fails ? `\n${fails} check(s) FAILED` : '\nall checks passed');
  process.exit(fails ? 1 : 0);
}

// ---------------------------------------------------------------- main
async function main() {
  if (has('selfcheck')) return selfcheck();
  if (has('worker')) {
    const util = await loadUtil(); const name = opt('worker'); const seed = +opt('seed', 1);
    const cfg = CONFIGS[name]; if (!cfg) throw new Error('unknown config ' + name);
    const r = trainRun({ cfgName: name, cfg, seed, steps: +opt('steps', 1500), batch: +opt('batch', 8), lr: +opt('lr', 3e-3), data: loadData(), util });
    process.stdout.write(JSON.stringify(r) + '\n'); return;
  }
  const o = { steps: +opt('steps', 1500), batch: +opt('batch', 8), lr: +opt('lr', 3e-3) };
  const jobs = +opt('jobs', Math.max(1, Math.min(4, os.cpus().length)));
  const outDir = resolve(ROOT, opt('out', 'benchmarks/results/mesh_vs_attention'));
  const data = loadData();
  const phaseArg = opt('phase', has('sweep') ? 'sweep' : '1');
  let configs, seeds;
  if (phaseArg === 'sweep') { seeds = [100]; configs = []; }
  else {
    const want = opt('configs', null);
    configs = want ? want.split(',') : phaseArg === '1' ? PHASE1 : phaseArg === '2' ? ['attn', 'mesh', ...PHASE2] : [...PHASE1, ...PHASE2];
    seeds = opt('seeds', phaseArg === '1' ? '1,2,3,4,5' : '1,2,3').split(',').map(Number);
  }
  const commit = git('rev-parse', 'HEAD'), dirty = git('status', '--porcelain', '--', 'benchmarks').length > 0;
  const srcHash = createHash('sha256').update(readFileSync(join(HERE, 'lib', 'tiny-lm.mjs'))).update(readFileSync(fileURLToPath(import.meta.url))).digest('hex').slice(0, 12);
  const file = join(outDir, `${opt('artifact', commit.slice(0, 10) || 'nogit')}.json`); // --artifact NAME resumes an earlier file
  const art = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { commit, benchmarkSourceSha256: srcHash, dirtyBenchmarkFiles: dirty, node: process.version, cpu: os.cpus()[0].model, cores: os.cpus().length, runs: [], sweeps: [] };
  art.benchmarkSourceSha256 = srcHash; art.dirtyBenchmarkFiles = dirty;
  art.model = MODEL; art.data = { files: Object.fromEntries(Object.entries(data.names).map(([k, v]) => [k, v.length])), bytes: { train: data.train.length, val: data.val.length, test: data.test.length }, overlap32: shingleOverlap(data.train, data.test) };

  if (phaseArg === 'sweep') {
    const lrs = opt('lrs', '0.001,0.003,0.01').split(',').map(Number), tasks = [];
    for (const c of ['attn', 'mesh']) for (const lr of lrs) tasks.push([c, 100, lr]);
    const res = []; let i = 0;
    await Promise.all(Array.from({ length: jobs }, async () => { while (i < tasks.length) { const [c, s, lr] = tasks[i++]; const r = await runWorker(c, s, { ...o, lr }); res.push(r); console.error(`sweep ${c} lr ${lr}: val ${r.valLoss?.toFixed(4)}`); } }));
    art.sweeps = (art.sweeps || []).filter((r) => !res.some((x) => x.cfgName === r.cfgName && x.lr === r.lr && x.steps === r.steps)).concat(res.filter((r) => !r.error)).map((r) => ({ cfgName: r.cfgName, lr: r.lr, valLoss: r.valLoss, steps: r.steps }));
    console.log(`LR sweep (validation split, seed 100, not used for results; ${o.steps} steps)\nconfig  lr      val loss`);
    for (const r of art.sweeps.sort((a, b) => a.cfgName.localeCompare(b.cfgName) || a.lr - b.lr)) console.log(`${r.cfgName.padEnd(7)} ${String(r.lr).padEnd(7)} ${r.valLoss.toFixed(4)}`);
  } else {
    console.error(`configs ${configs.join(', ')}; seeds ${seeds.join(',')}; steps ${o.steps}, batch ${o.batch}, lr ${o.lr}, jobs ${jobs}`);
    const tasks = []; for (const c of configs) for (const s of seeds) tasks.push([c, s]);
    // resume: skip runs already in the artifact; save after every run so an interrupted session loses nothing
    const done = (r) => art.runs.some((x) => x.cfgName === r[0] && x.seed === r[1] && x.steps === o.steps && x.lr === o.lr && !x.error);
    const todo = tasks.filter((t) => !done(t));
    mkdirSync(outDir, { recursive: true });
    await pool(todo, jobs, o, (r) => { if (r.error) return; art.runs.push(r); writeFileSync(file, JSON.stringify(art, null, 1)); });
    report(art, configs, o);
  }
  mkdirSync(outDir, { recursive: true }); writeFileSync(file, JSON.stringify(art, null, 1));
  console.error('artifact: ' + file.slice(ROOT.length + 1));
}

function report(art, configs, o) {
  const rows = (c) => art.runs.filter((r) => r.cfgName === c && !r.error && r.steps === o.steps && r.lr === o.lr);
  const errs = art.runs.filter((r) => r.error); if (errs.length) console.log('ERRORS:', errs.map((e) => `${e.cfgName}/${e.seed}: ${e.error}`).join('; '));
  console.log(`\nheld-out = test split (${art.data.bytes.test} bytes of files never trained on), nats/byte; steps ${o.steps}, batch ${o.batch}, lr ${o.lr}`);
  console.log('config'.padEnd(26) + 'n  test loss mean ± sd [min..max]       ppl     params  block  ms/step  peak RSS MB');
  for (const c of configs) {
    const r = rows(c); if (!r.length) continue; const s = summarize(r, 'testLoss');
    console.log(`${c.padEnd(26)}${r.length}  ${s.mean.toFixed(4)} ± ${s.sd.toFixed(4)} [${s.min.toFixed(4)}..${s.max.toFixed(4)}]  ${Math.exp(s.mean).toFixed(3).padStart(7)} ${String(r[0].params).padStart(7)} ${String(r[0].blockParams).padStart(6)} ${summarize(r, 'msPerStep').mean.toFixed(1).padStart(8)} ${summarize(r, 'peakRssMB').mean.toFixed(0).padStart(8)}`);
  }
  const ref = rows('attn');
  if (ref.length) {
    console.log('\npaired difference vs attn (same seed = same batches and shared init); positive = worse than attention');
    for (const c of configs) { if (c === 'attn') continue; const r = rows(c); if (!r.length) continue; const p = paired(r, ref, 'testLoss');
      console.log(`${c.padEnd(26)}${p.meanDiff >= 0 ? '+' : ''}${p.meanDiff.toFixed(4)}  95% CI [${p.ci95[0].toFixed(4)}, ${p.ci95[1].toFixed(4)}]  ${verdict(p, summarize(r, 'testLoss').sd, summarize(ref, 'testLoss').sd)}`); }
  }
  const full = rows('mesh-full');
  if (full.length) {
    console.log('\npaired difference vs mesh-full; positive = worse than the full mesh');
    for (const c of configs) { if (c === 'mesh-full' || c === 'attn' || c === 'mesh') continue; const r = rows(c); if (!r.length) continue; const p = paired(r, full, 'testLoss');
      console.log(`${c.padEnd(26)}${p.meanDiff >= 0 ? '+' : ''}${p.meanDiff.toFixed(4)}  95% CI [${p.ci95[0].toFixed(4)}, ${p.ci95[1].toFixed(4)}]  ${verdict(p, summarize(r, 'testLoss').sd, summarize(full, 'testLoss').sd)}`); }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
