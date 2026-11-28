// LEGACY, NOT COMPARABLE with benchmarks/harness.mjs (kept, not deleted; its stored results stay as they were).
// harness.mjs + lib/tiny-lm.mjs is the source of truth. This file has its own training loop, its own GRU (lib/res-lm.mjs), its own
// data split / schedule / learning-rate choice and its own cost model, so a number from here must not be put in a table next to a
// harness.mjs number. test: benchmarks/one-gru.test.mjs fails if harness.mjs ever reaches a second GRU or this banner is removed.
// LEGACY (kept, not deleted): superseded by benchmarks/harness.mjs, which is the one harness (one GRU, per-run commit + dirty flag,
// serial timing via `--phase timing`, cost cross-check via `--phase flops`). This file has its own GRU (lib/res-lm.mjs) and its
// own training loop and data handling, so NUMBERS FROM IT MUST NOT BE COMPARED WITH harness.mjs RESULTS. It records no commit per run.
// Existing results under benchmarks/results/resource_compare/ stay where they are.
//
// Mesh vs attention vs GRU vs RNN, compared BY RESOURCES (training FLOPs, wall-clock, memory, inference cost, state), not parameters.
//
//   node benchmarks/resource_compare.mjs selfcheck              gradient checks (multi-layer attn / gru / rnn / mesh) + cost-model sanity
//   node benchmarks/resource_compare.mjs plan                   per budget and candidate: FLOPs/step, steps, bytes seen (no training)
//   node benchmarks/resource_compare.mjs lrsweep                learning rate per model on the VALIDATION split (seed 100)
//   node benchmarks/resource_compare.mjs select                 pick each model's size per budget on VALIDATION (seed 100)
//   node benchmarks/resource_compare.mjs timing                 serial, pinned to one core, nothing else running: seed 1 of every final run
//   node benchmarks/resource_compare.mjs seeds                  seeds 2-5 of every final run (parallel; loss only, no wall-clock claims)
//   node benchmarks/resource_compare.mjs ablate [--serial]      mesh ablation arms at the 2x budget
//   node benchmarks/resource_compare.mjs shipped                the shipped trainer path (NeuroclawTrainer), same data, same held-out split
//   node benchmarks/resource_compare.mjs report                 tables
//
// Options: --jobs N  --dir DIR  --budgets 12,24,48,96 (GFLOP)  --batch 4
// Everything appends JSON lines to DIR/runs.jsonl; the report only reads that file. Node built-ins only.
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { loadUtil, loadData } from './mesh_vs_attention.mjs';
import { createModel, seqLossML, applyStep, lrAt, mulberry32, ledgerFeedbackSeq, countParamsML, walkBytes, walkBytesInference } from './lib/res-lm.mjs';
import { trainStepFlops, inferFlopsAvgWindow, inferFlopsPerByte, inferStateElems, BYTES_F32, BYTES_F64 } from './lib/flops.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, '..');
const args = process.argv.slice(2), cmd = args[0];
const opt = (n, f) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : f; };
const has = (n) => args.includes('--' + n);
const DIR = resolve(ROOT, opt('dir', 'benchmarks/results/resource_compare'));
const RUNS = join(DIR, 'runs.jsonl');
const BATCH = +opt('batch', 4);
const BUDGETS_G = opt('budgets', '12,24,48,96').split(',').map(Number);          // GFLOP of training compute
const BUDGET_NAMES = BUDGETS_G.map((_, i) => ['1x', '2x', '4x', '8x'][i] ?? `b${i}`);
const TUNE_SEED = 100, LR_SEEDS = [100, 101], FINAL_SEEDS = [1, 2, 3, 4, 5];
const T = 64;

// ---------------------------------------------------------------- the candidate sizes (capacity ladder per model)
const FULL = { vale: 'ledger', flag: true, density: 1.0, moe: true, qil: true };
const OFF = { vale: 'off', flag: false, density: 1.0, moe: false, qil: false };
const sk = (d) => ({ d, hidden: 4 * d, T, V: 256 });
export const SIZES = {
  attn: {
    'A-d32-L1-h2': { fam: 'attn', ...sk(32), L: 1, heads: 2 }, 'A-d32-L1-h4': { fam: 'attn', ...sk(32), L: 1, heads: 4 },
    'A-d32-L2-h2': { fam: 'attn', ...sk(32), L: 2, heads: 2 }, 'A-d32-L2-h4': { fam: 'attn', ...sk(32), L: 2, heads: 4 },
    'A-d48-L1-h4': { fam: 'attn', ...sk(48), L: 1, heads: 4 }, 'A-d48-L2-h4': { fam: 'attn', ...sk(48), L: 2, heads: 4 },
  },
  gru: {
    'G-d32-L1-H32': { fam: 'gru', ...sk(32), L: 1, H: 32 }, 'G-d32-L1-H64': { fam: 'gru', ...sk(32), L: 1, H: 64 },
    'G-d32-L2-H32': { fam: 'gru', ...sk(32), L: 2, H: 32 }, 'G-d48-L1-H64': { fam: 'gru', ...sk(48), L: 1, H: 64 },
  },
  rnn: {
    'R-d32-L1-H32': { fam: 'rnn', ...sk(32), L: 1, H: 32 }, 'R-d32-L1-H64': { fam: 'rnn', ...sk(32), L: 1, H: 64 },
    'R-d32-L2-H32': { fam: 'rnn', ...sk(32), L: 2, H: 32 }, 'R-d48-L1-H64': { fam: 'rnn', ...sk(48), L: 1, H: 64 },
  },
  mesh: {
    'M-d32-L1-N8S8': { fam: 'mesh', ...sk(32), L: 1, mesh: { N: 8, SD: 8 } }, 'M-d32-L1-N12S8': { fam: 'mesh', ...sk(32), L: 1, mesh: { N: 12, SD: 8 } },
    'M-d32-L1-N8S12': { fam: 'mesh', ...sk(32), L: 1, mesh: { N: 8, SD: 12 } }, 'M-d32-L2-N8S8': { fam: 'mesh', ...sk(32), L: 2, mesh: { N: 8, SD: 8 } },
  },
};
// models compared at every budget. 'mesh' = the mesh as the repo trains it (static vale, flag, neuron 0 driven); 'mesh-full' = every mechanism on.
export const MODELS = {
  attn: { family: 'attn', flags: null }, gru: { family: 'gru', flags: null }, rnn: { family: 'rnn', flags: null },
  mesh: { family: 'mesh', flags: {} }, 'mesh-full': { family: 'mesh', flags: FULL, sizeFrom: 'mesh' },
};
const ABLATIONS = {
  none: { fam: 'none' },
  'mesh-reservoir': { flags: { freeze: true } }, 'mesh-nocarry': { flags: { carry: false } },
  'mesh-core': { flags: OFF }, 'full-no-vale': { flags: { ...FULL, vale: 'off' } }, 'full-static-vale': { flags: { ...FULL, vale: 'static' } },
  'full-no-qil': { flags: { ...FULL, qil: false } }, 'full-no-moe': { flags: { ...FULL, moe: false } }, 'full-no-flag': { flags: { ...FULL, flag: false } },
  'full-density-0.3': { flags: { ...FULL, density: 0.3 } }, 'full-no-vale-no-moe': { flags: { ...FULL, vale: 'off', moe: false } },
  'full-no-vale-density-0.3': { flags: { ...FULL, vale: 'off', density: 0.3 } }, 'full-no-moe-density-0.3': { flags: { ...FULL, moe: false, density: 0.3 } },
  'full-no-qil-no-vale': { flags: { ...FULL, qil: false, vale: 'off' } }, 'full-no-moe-no-qil': { flags: { ...FULL, moe: false, qil: false } },
};
const ABLATION_BASE_SIZE = 'M-d32-L1-N8S8';
export function cfgFor(model, sizeName) {
  const m = MODELS[model]; const base = SIZES[m.family][sizeName];
  return m.flags ? { ...base, mesh: { ...base.mesh, ...m.flags } } : { ...base };
}
function ablationCfg(name) {
  const a = ABLATIONS[name], base = SIZES.mesh[ABLATION_BASE_SIZE];
  if (a.fam === 'none') return { fam: 'none', ...sk(32), L: 1 };
  return { ...base, mesh: { ...base.mesh, ...a.flags } };
}

// ---------------------------------------------------------------- state files
const readRuns = () => existsSync(RUNS) ? readFileSync(RUNS, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
const append = (r) => { mkdirSync(DIR, { recursive: true }); appendFileSync(RUNS, JSON.stringify(r) + '\n'); };
const SELECT = join(DIR, 'selection.json'), LRS = join(DIR, 'lr.json');
const readJson = (p, f) => existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : f;

// ---------------------------------------------------------------- cost model glue
function paramInfo(M) { return M.params.map((p) => ({ n: p.n, decay: p.decay, plast: !!p.plast, frozen: !!p.frozen })); }
function meshInfo(M) {
  const ly = M.layers[0]; if (!ly.mesh) return {};
  const { N } = ly.mesh; let s = 0, c = 0;
  for (let t = 0; t < N; t++) { if (ly.isDriven[t]) continue; c++; for (let x = 0; x < N; x++) s += ly.mask[t * N + x]; }
  return { meanSources: s / Math.max(1, c) };
}
/** FLOPs per optimiser step for a fresh model of this config (used for planning; gate fraction from `gated`). */
function planFlops(cfg, gated = 0) {
  const M = createModel(cfg, 1, UTIL);
  return trainStepFlops(cfg, BATCH, { paramCounts: paramInfo(M), gatedPerByte: gated, ...meshInfo(M) });
}
let UTIL = null;
function gatePerByte(M) { const ly = M.layers[0]; if (!ly.mesh || !ly.stats.bytes) return 0; return ly.stats.gatedTicks / ly.stats.bytes; }

// ---------------------------------------------------------------- one training run (the worker)
function evaluate(M, d, maxWindows = 1e9) {
  let sum = 0, n = 0; const tk = new Uint8Array(T), tg = new Uint8Array(T);
  for (let w = 0, i = 0; w < maxWindows && i + T + 1 <= d.length; w++, i += T) { for (let t = 0; t < T; t++) { tk[t] = d[i + t]; tg[t] = d[i + t + 1]; } sum += seqLossML(M, tk, tg, 0); n += T; }
  return { loss: sum / n, bytes: n };
}
function runOne(spec, data) {
  const { cfg, seed, steps, batch, lr, serial } = spec;
  const rssBase = process.memoryUsage().rss;
  const M = createModel(cfg, seed, UTIL);
  const rng = mulberry32(seed * 15485863 + 7), tk = new Uint8Array(T), tg = new Uint8Array(T), gs = 1 / (batch * T);
  const tail = []; let ledgerNs = 0n, stepNs = 0n;
  const tStart = process.hrtime.bigint();
  for (let step = 0; step < steps; step++) {
    const ts = process.hrtime.bigint(); let lossSum = 0;
    for (let b = 0; b < batch; b++) {
      const s = Math.floor(rng() * (data.train.length - T - 1));
      for (let t = 0; t < T; t++) { tk[t] = data.train[s + t]; tg[t] = data.train[s + t + 1]; }
      lossSum += seqLossML(M, tk, tg, gs);
      for (const ly of M.layers) if (ly.ledger) { const t0 = process.hrtime.bigint(); ledgerFeedbackSeq(ly, T); ledgerNs += process.hrtime.bigint() - t0; }
    }
    applyStep(M, lrAt(step, steps, lr), step);
    stepNs += process.hrtime.bigint() - ts;
    const l = lossSum / (batch * T);
    if (!Number.isFinite(l)) return { error: 'non-finite loss at step ' + step };
    if (step >= steps - 50) tail.push(l);
  }
  const trainWallS = Number(process.hrtime.bigint() - tStart) / 1e9;
  const gated = gatePerByte(M);                                     // snapshot before evaluation adds bytes
  const memTrain = walkBytes(M);
  const pc = countParamsML(M), pinfo = paramInfo(M), mi = meshInfo(M);
  const fl = trainStepFlops(cfg, batch, { paramCounts: pinfo, gatedPerByte: gated, ...mi });
  const o = { gatedPerByte: gated, ...mi };
  // inference: one forward pass over the validation split, timed (this is the evaluation forward: windows of T bytes, state reset per window)
  const t0 = process.hrtime.bigint(); const val = evaluate(M, data.val); const inferNs = Number(process.hrtime.bigint() - t0);
  const test = evaluate(M, data.test);
  const st = inferStateElems(cfg);
  const rec = {
    cfg, seed, steps, batch, lr, serial: !!serial, params: pc,
    valLoss: val.loss, testLoss: test.loss, trainLossLast50: tail.reduce((a, b) => a + b, 0) / tail.length,
    bytesSeen: steps * batch * T, epochs: steps * batch * T / data.train.length, valBytes: val.bytes, testBytes: test.bytes,
    flopsTrain: fl.total * steps, flopsPerStep: fl.total, flopsParts: { fwdBwdPerSeq: fl.perSeq, mixer: fl.mixer, ledger: fl.ledger, optimiserPerStep: fl.optimiser },
    gatedPerByte: gated, trainWallS, msPerStep: Number(stepNs) / 1e6 / steps, ledgerWallS: Number(ledgerNs) / 1e9,
    memTrainBytesF64: memTrain, memInferBytesF64: walkBytesInference(M), rssBaseMB: rssBase / 1048576, rssPeakMB: process.resourceUsage().maxRSS / 1024,
    inferMsPerByte: inferNs / 1e6 / val.bytes, inferFlopsAvg: inferFlopsAvgWindow(cfg, o), inferFlopsSteady: inferFlopsPerByte(cfg, T, o),
    weightsBytesF32: pc.allocated * BYTES_F32, weightsEffectiveBytesF32: pc.effective * BYTES_F32,
    persistBytesF32: st.persist * BYTES_F32, fixedBytesF32: st.fixed * BYTES_F32, scratchBytesF32: st.scratch * BYTES_F32,
  };
  rec.storedBytesF32 = rec.weightsBytesF32 + rec.persistBytesF32 + rec.fixedBytesF32;
  rec.inferPeakBytesF32 = rec.storedBytesF32 + rec.scratchBytesF32;
  if (cfg.fam === 'mesh') { const ly = M.layers[0]; rec.meshStats = { vale: Array.from(ly.vale).map((v) => +v.toFixed(4)), ledgerUpdates: ly.ledgerUpdates ?? 0 }; }
  return rec;
}

// ---------------------------------------------------------------- pool
function workerSpawn(spec, pin) {
  return new Promise((res) => {
    const a = ['--expose-gc', fileURLToPath(import.meta.url), spec.shipped ? 'shipped-worker' : 'worker', Buffer.from(JSON.stringify(spec)).toString('base64')];
    const [bin, argv] = pin ? ['taskset', ['-c', '0', process.execPath, ...a]] : [process.execPath, a];
    const p = spawn(bin, argv, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = ''; p.stdout.on('data', (c) => (out += c)); p.stderr.on('data', (c) => (err += c));
    p.on('close', (code) => { try { res(JSON.parse(out.trim().split('\n').pop())); } catch { res({ error: `worker exit ${code}: ${err.slice(-300)}` }); } });
  });
}
async function pool(specs, jobs, pin = false) {
  let next = 0, done = 0;
  const lane = async () => {
    while (next < specs.length) {
      const sp = specs[next++], t = Date.now(); const r = await workerSpawn(sp, pin);
      const rec = { ...sp.tag, ...r, steps: r.steps ?? sp.steps, seed: sp.seed, serial: !!pin };
      append(rec); done++;
      if (sp.shipped) { console.error(`[${done}/${specs.length}] shipped ${sp.tag.budget} seed ${sp.seed}: ${r.error ? 'ERROR ' + r.error : `head ${r.headLoss.toFixed(4)} ngram ${r.ngramLoss.toFixed(4)} train ${r.trainWallS.toFixed(0)}s (${((Date.now() - t) / 1000).toFixed(0)}s)`}`); continue; }
      console.error(`[${done}/${specs.length}] ${sp.tag.kind} ${sp.tag.model ?? sp.tag.arm} ${sp.tag.size ?? ''} ${sp.tag.budget ?? ''} seed ${sp.seed} lr ${sp.lr}: ${r.error ? 'ERROR ' + r.error : `val ${r.valLoss.toFixed(4)} test ${r.testLoss.toFixed(4)} flops ${(r.flopsTrain / 1e9).toFixed(1)}G wall ${r.trainWallS.toFixed(0)}s (${((Date.now() - t) / 1000).toFixed(0)}s)`}`);
    }
  };
  await Promise.all(Array.from({ length: jobs }, lane));
}

// ---------------------------------------------------------------- planning: steps so that training FLOPs match the budget
async function gateProbe(cfg, data) {
  if (!(cfg.fam === 'mesh' && cfg.mesh.moe)) return 0;
  const M = createModel(cfg, 1, UTIL), rng = mulberry32(5), tk = new Uint8Array(T), tg = new Uint8Array(T);
  for (let step = 0; step < 40; step++) { for (let b = 0; b < BATCH; b++) { const s = Math.floor(rng() * (data.train.length - T - 1)); for (let t = 0; t < T; t++) { tk[t] = data.train[s + t]; tg[t] = data.train[s + t + 1]; } seqLossML(M, tk, tg, 1 / (BATCH * T)); for (const ly of M.layers) if (ly.ledger) ledgerFeedbackSeq(ly, T); } applyStep(M, lrAt(step, 40, 3e-3), step); }
  return gatePerByte(M);
}
async function stepsFor(cfg, budgetG, data) {
  const g = await gateProbe(cfg, data), f = planFlops(cfg, g).total;
  const steps = Math.round(budgetG * 1e9 / f);
  return { steps, feasible: steps >= 100, flopsPerStep: f, gated: g };   // under 100 steps the 50-step warmup dominates: such a size is not offered at that budget
}

// ---------------------------------------------------------------- commands
async function main() {
  UTIL = await loadUtil(); const data = loadData();
  const jobs = +opt('jobs', Math.max(1, Math.min(3, os.cpus().length - 1)));
  if (cmd === 'selfcheck') return selfcheck(data);
  if (cmd === 'plan') {
    const sel = readJson(SELECT, {});
    console.log(`batch ${BATCH} x ${T} bytes; budgets ${BUDGETS_G.join(', ')} GFLOP\nmodel      size              GFLOP/step-ish  ` + BUDGET_NAMES.map((b) => `steps@${b}`.padEnd(11)).join(''));
    for (const [model, m] of Object.entries(MODELS)) for (const size of Object.keys(SIZES[m.family])) {
      const cfg = cfgFor(model, size); const f = planFlops(cfg, await gateProbe(cfg, data));
      const row = BUDGETS_G.map((b) => { const st = Math.round(b * 1e9 / f.total); return (st >= 100 ? String(st) : 'n/a').padEnd(11); }).join('');
      console.log(`${model.padEnd(10)} ${size.padEnd(17)} ${(f.total / 1e6).toFixed(1).padStart(8)} MFLOP  ${row}`);
    }
    return;
  }
  if (cmd === 'lrsweep') {
    const grid = opt('lrs', '0.002,0.005,0.01,0.02,0.04,0.08').split(',').map(Number), bi = 1, specs = [];
    const base = { attn: 'A-d32-L1-h4', gru: 'G-d32-L1-H64', rnn: 'R-d32-L1-H64', mesh: 'M-d32-L1-N8S8', 'mesh-full': 'M-d32-L1-N8S8' };
    for (const model of Object.keys(MODELS)) {
      const cfg = cfgFor(model, base[model]), { steps } = await stepsFor(cfg, BUDGETS_G[bi], data);
      for (const lr of grid) for (const seed of LR_SEEDS) specs.push({ cfg, seed, steps, batch: BATCH, lr, tag: { kind: 'lrsweep', model, size: base[model], budget: BUDGET_NAMES[bi] } });
    }
    await pool(specs, jobs);
    summarizeLR(); return;
  }
  if (cmd === 'select') {
    const lr = readJson(LRS, null); if (!lr) throw new Error('run lrsweep first');
    const specs = [], bi = [...BUDGETS_G.keys()];
    for (const b of bi) for (const model of ['attn', 'gru', 'rnn', 'mesh']) for (const size of Object.keys(SIZES[MODELS[model].family])) {
      const cfg = cfgFor(model, size), { steps, feasible } = await stepsFor(cfg, BUDGETS_G[b], data);
      if (!feasible) continue;
      specs.push({ cfg, seed: TUNE_SEED, steps, batch: BATCH, lr: lr[model], tag: { kind: 'select', model, size, budget: BUDGET_NAMES[b] } });
    }
    const done = new Set(readRuns().filter((r) => r.kind === 'select' && !r.error).map((r) => `${r.model}|${r.size}|${r.budget}`));
    await pool(specs.filter((s) => !done.has(`${s.tag.model}|${s.tag.size}|${s.tag.budget}`)), jobs);
    const best = {};
    for (const r of readRuns().filter((r) => r.kind === 'select' && !r.error)) { const k = `${r.model}|${r.budget}`; if (!best[k] || r.valLoss < best[k].valLoss) best[k] = { size: r.size, valLoss: r.valLoss }; }
    const out = {}; for (const [k, v] of Object.entries(best)) { const [model, budget] = k.split('|'); (out[model] ??= {})[budget] = v.size; }
    for (const b of BUDGET_NAMES) out['mesh-full'] = { ...(out['mesh-full'] || {}), [b]: out.mesh[b] };
    writeFileSync(SELECT, JSON.stringify(out, null, 1)); console.log('selection (validation split):', JSON.stringify(out, null, 1)); return;
  }
  if (cmd === 'timing' || cmd === 'seeds') {
    const sel = readJson(SELECT, null), lr = readJson(LRS, null); if (!sel || !lr) throw new Error('run lrsweep and select first');
    const seeds = cmd === 'timing' ? [1] : FINAL_SEEDS.filter((s) => s !== 1), specs = [];
    for (const [bi, b] of BUDGET_NAMES.entries()) for (const model of Object.keys(MODELS)) for (const seed of seeds) {
      const size = sel[model][b], cfg = cfgFor(model, size), { steps } = await stepsFor(cfg, BUDGETS_G[bi], data);
      specs.push({ cfg, seed, steps, batch: BATCH, lr: lr[model], serial: cmd === 'timing', tag: { kind: 'final', model, size, budget: b, budgetFlops: BUDGETS_G[bi] * 1e9 } });
    }
    const done = new Set(readRuns().filter((r) => r.kind === 'final' && !r.error).map((r) => `${r.model}|${r.budget}|${r.seed}`));
    const todo = specs.filter((s) => !done.has(`${s.tag.model}|${s.tag.budget}|${s.seed}`));
    console.error(`${todo.length} runs; ${cmd === 'timing' ? 'serial, pinned to core 0, nothing else running' : jobs + ' parallel'}`);
    await pool(todo, cmd === 'timing' ? 1 : jobs, cmd === 'timing'); return;
  }
  if (cmd === 'ablate') {
    const lr = readJson(LRS, null); if (!lr) throw new Error('run lrsweep first');
    const bi = 1, specs = [], seeds = has('serial') ? [1] : FINAL_SEEDS.filter((s) => s !== 1);
    for (const arm of Object.keys(ABLATIONS)) for (const seed of seeds) {
      const cfg = ablationCfg(arm), { steps } = await stepsFor(cfg, BUDGETS_G[bi], data);
      specs.push({ cfg, seed, steps, batch: BATCH, lr: lr[ABLATIONS[arm].fam === 'none' ? 'attn' : (arm.startsWith('full') || arm === 'mesh-core' ? 'mesh-full' : 'mesh')], serial: has('serial'), tag: { kind: 'ablate', arm, size: ABLATION_BASE_SIZE, budget: BUDGET_NAMES[bi], budgetFlops: BUDGETS_G[bi] * 1e9 } });
    }
    const done = new Set(readRuns().filter((r) => r.kind === 'ablate' && !r.error).map((r) => `${r.arm}|${r.seed}`));
    await pool(specs.filter((s) => !done.has(`${s.tag.arm}|${s.seed}`)), has('serial') ? 1 : jobs, has('serial')); return;
  }
  if (cmd === 'shipped') {
    const { shippedFlopsPerChar } = await import('./shipped_trainer.mjs'), fpc = shippedFlopsPerChar().total, serial = has('serial'), specs = [];
    const seeds = serial ? [1] : FINAL_SEEDS.filter((s) => s !== 1);
    for (const [bi, b] of BUDGET_NAMES.entries()) for (const seed of seeds) specs.push({ shipped: true, seed, chars: Math.round(BUDGETS_G[bi] * 1e9 / fpc) + 8, evalBytes: +opt('evalbytes', 0) || undefined, tag: { kind: 'shipped', budget: b, budgetFlops: BUDGETS_G[bi] * 1e9 } });
    const done = new Set(readRuns().filter((r) => r.kind === 'shipped' && !r.error).map((r) => `${r.budget}|${r.seed}`));
    const todo = specs.filter((s) => !done.has(`${s.tag.budget}|${s.seed}`)); console.error(`${todo.length} shipped-path runs`);
    await pool(todo, serial ? 1 : jobs, serial); return;
  }
  if (cmd === 'shipped-worker') {
    const spec = JSON.parse(Buffer.from(args[1], 'base64').toString()); const { runShipped } = await import('./shipped_trainer.mjs');
    process.stdout.write(JSON.stringify(await runShipped(spec, data)) + '\n'); return;
  }
  if (cmd === 'worker') {
    const spec = JSON.parse(Buffer.from(args[1], 'base64').toString()); process.stdout.write(JSON.stringify(runOne(spec, data)) + '\n'); return;
  }
  if (cmd === 'report') { const { report } = await import('./resource_report.mjs'); return report(readRuns(), readJson(SELECT, {}), readJson(LRS, {}), { BUDGET_NAMES, BUDGETS_G, BATCH, T, DIR }); }
  console.error('unknown command; see the header of this file'); process.exit(2);
}

function summarizeLR() {
  const rs = readRuns().filter((r) => r.kind === 'lrsweep' && !r.error), best = {}, agg = {};
  for (const r of rs) { const k = `${r.model}|${r.lr}`; (agg[k] ??= { model: r.model, lr: r.lr, v: [] }).v.push(r.valLoss); }
  console.log(`LR sweep (validation split, seeds ${LR_SEEDS.join('+')}, mean val loss, 2x budget)`); console.log('model       lr       val loss  (per seed)');
  for (const a of Object.values(agg).sort((x, y) => x.model.localeCompare(y.model) || x.lr - y.lr)) {
    const m = a.v.reduce((x, y) => x + y, 0) / a.v.length; console.log(`${a.model.padEnd(11)} ${String(a.lr).padEnd(8)} ${m.toFixed(4)}    ${a.v.map((v) => v.toFixed(4)).join(' ')}`);
    if (!best[a.model] || m < best[a.model].v) best[a.model] = { lr: a.lr, v: m };
  }
  const lr = Object.fromEntries(Object.entries(best).map(([k, v]) => [k, v.lr])); writeFileSync(LRS, JSON.stringify(lr, null, 1)); console.log('chosen:', JSON.stringify(lr));
}

// ---------------------------------------------------------------- self-check
async function selfcheck(data) {
  const { createModel: cm, seqLossML: sl } = await import('./lib/res-lm.mjs');
  let fails = 0; const ok = (n, p, d = '') => { console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${d ? '  ' + d : ''}`); if (!p) fails++; };
  const seqs = []; { const r = mulberry32(5); for (let i = 0; i < 2; i++) { const a = new Uint8Array(6), b = new Uint8Array(6); for (let t = 0; t < 6; t++) { a[t] = Math.floor(r() * 256); b[t] = Math.floor(r() * 256); } seqs.push([a, b]); } }
  console.log('== 1. back-propagation vs finite differences (tiny models, float64) ==');
  const tiny = { d: 8, hidden: 16, T: 6 };
  const cases = { 'attention L=2, 2 heads': { fam: 'attn', ...tiny, L: 2, heads: 2 }, 'GRU L=1': { fam: 'gru', ...tiny, L: 1, H: 6 }, 'GRU L=2': { fam: 'gru', ...tiny, L: 2, H: 5 },
    'vanilla RNN L=2': { fam: 'rnn', ...tiny, L: 2, H: 6 }, 'no mixer': { fam: 'none', ...tiny, L: 1 }, 'mesh L=2 (trainer defaults)': { fam: 'mesh', ...tiny, L: 2, mesh: { N: 4, SD: 4 } },
    'mesh L=1 everything on': { fam: 'mesh', ...tiny, L: 1, mesh: { N: 4, SD: 4, moe: true, qil: true, density: 0.5, vale: 'static' } } };
  for (const [name, cfg] of Object.entries(cases)) {
    const m = cm(cfg, 11, UTIL), r = mulberry32(99);
    for (const p of m.params) if (p.w.some((x) => x !== 0)) for (let i = 0; i < p.n; i++) if (p.w[i] !== 0 || p.name.endsWith('.b')) p.w[i] += (r() - 0.5) * 0.1;
    const total = () => { let s = 0; for (const [a, b] of seqs) s += sl(m, a, b, 0); return s; };
    for (const p of m.params) p.g.fill(0); for (const [a, b] of seqs) sl(m, a, b, 1);
    let worst = 0, wn = '', checked = 0;
    for (const p of m.params) { const an = Float64Array.from(p.g), rr = mulberry32(p.n + 3); for (let k = 0; k < Math.min(14, p.n); k++) { const i = Math.floor(rr() * p.n), w = p.w[i], e = 1e-5; p.w[i] = w + e; const hi = total(); p.w[i] = w - e; const lo = total(); p.w[i] = w; const num = (hi - lo) / (2 * e); const err = Math.abs(num - an[i]) / Math.max(1e-4, Math.abs(num) + Math.abs(an[i])); checked++; if (err > worst) { worst = err; wn = `${p.name}[${i}]`; } } }
    ok(`gradient check: ${name}`, worst < 1e-5, `max rel err ${worst.toExponential(2)} over ${checked} entries${worst >= 1e-5 ? ' at ' + wn : ''}`);
  }
  console.log('\n== 2. new multi-layer code == the old single-layer code (same weights, same bytes, same loss) ==');
  {
    const { createLM, seqLoss } = await import('./lib/tiny-lm.mjs');
    for (const [name, mix, cfg] of [['attention', 'attn', { fam: 'attn', d: 32, hidden: 128, T, L: 1, heads: 4 }], ['mesh (trainer defaults)', 'mesh', { fam: 'mesh', d: 32, hidden: 128, T, L: 1, mesh: {} }]]) {
      const old = createLM({ V: 256, d: 32, T, hidden: 128, heads: 4, mix }, 3, UTIL), neu = cm(cfg, 3, UTIL);
      const a = new Uint8Array(T), b = new Uint8Array(T); for (let t = 0; t < T; t++) { a[t] = data.train[1000 + t]; b[t] = data.train[1001 + t]; }
      const lo = seqLoss(old, a, b, 0), ln = sl(neu, a, b, 0);
      ok(`${name}: loss at initialisation identical`, Math.abs(lo - ln) < 1e-9, `old ${lo.toFixed(9)} new ${ln.toFixed(9)}`);
    }
  }
  console.log('\n== 3. cost model: memory walk and parameter counts agree with first principles ==');
  {
    const M = cm({ fam: 'attn', d: 32, hidden: 128, T, L: 1, heads: 4 }, 1, UTIL);
    const want = 256 * 32 + 64 * 32 + 6 * 32 + 32 * 128 + 128 + 128 * 32 + 32 + 4 * 32 * 32;
    ok('attention d32 L1 parameter count', countParamsML(M).allocated === want, `${countParamsML(M).allocated} vs ${want}`);
    const g = cm({ fam: 'gru', d: 32, hidden: 128, T, L: 1, H: 64 }, 1, UTIL);
    ok('GRU d32 H64 parameter count', countParamsML(g).allocated === want - 4 * 32 * 32 + (32 * 192 + 64 * 192 + 192 + 64 * 32), `${countParamsML(g).allocated}`);
    const f1 = trainStepFlops({ fam: 'attn', d: 32, hidden: 128, T, L: 1, heads: 4 }, 1, {}).perSeq, f2 = trainStepFlops({ fam: 'attn', d: 32, hidden: 128, T, L: 2, heads: 4 }, 1, {}).perSeq;
    ok('adding an attention layer adds exactly one layer of FLOPs (2 layers - 1 layer, twice, equals 3 layers - 1 layer)', Math.abs((trainStepFlops({ fam: 'attn', d: 32, hidden: 128, T, L: 3, heads: 4 }, 1, {}).perSeq - f1) - 2 * (f2 - f1)) < 1, '');
  }
  console.log(fails ? `\n${fails} check(s) FAILED` : '\nall checks passed'); process.exit(fails ? 1 : 0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
