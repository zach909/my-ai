// THE benchmark harness (one entry point, one data split, one GRU, one training loop, one result file).
// Replaces benchmarks/complexity_matched.mjs (renamed, history kept). mesh_vs_attention.mjs stays as the library of
// record (data loader, evaluate, the gradient / equivalence / wiring self-check) and for the results it already stored.
//
//   node benchmarks/harness.mjs --phase sizes     ladder of complexity-matched sizes (no training)
//   node benchmarks/harness.mjs --phase lr        learning-rate sweeps on the validation split (seed 100)
//   node benchmarks/harness.mjs --phase exp1      mesh vs attention vs GRU vs RNN (matched complexity_bits) + controls (5 seeds)
//   node benchmarks/harness.mjs --phase exp5      the same models matched on training FLOPs instead of complexity_bits
//   node benchmarks/harness.mjs --phase exp3      size sweep (small scale; --levels 1,2,3 --budgets 100,400)
//   node benchmarks/harness.mjs --phase exp4      fixed-complexity quantisation runs (fixed-params comes free from exp1)
//   node benchmarks/harness.mjs --phase abl       feature ablations: each mechanism against its own off-switch
//   node benchmarks/harness.mjs --phase prune     dense vs magnitude pruning vs random sparsity at the same connection count
//   node benchmarks/harness.mjs --phase timing    serial single-core timing (pinned to core 0, one run at a time, warm-up excluded; --timing-seeds 3)
//   node benchmarks/harness.mjs --phase flops     cross-check of the FLOPs estimate against lib/flops.mjs (no training)
//   node benchmarks/harness.mjs --phase report    tables from the stored JSON
//
// Provenance: every stored run carries its own `provenance` ({commit, branch, dirty, dirtyPaths, dist, distTrainerMtime, loadavg1, at}),
// taken inside the worker when the run executes. The file-level `commit` / `dirtyBenchmarkFiles` only describe when the file was created.
// The report prints the commits the runs came from and says MIXED when they differ. One GRU: lib/tiny-lm.mjs (benchmarks/one-gru.test.mjs).
//   node benchmarks/harness.mjs --phase all       everything, in order
//
// Options: --precision 8  --seeds 1,2,3,4,5  --steps 1500  --batch 8  --jobs 4  --file NAME  --quick (tiny budgets, smoke tests)
// Same data split, batches per seed, optimiser (AdamW, warmup+cosine, clip 1), schedule and step budget for every model.
// LR is chosen per model on the VALIDATION split at a seed not used for results; held-out = the test split.
// Results: benchmarks/results/harness/<commit>.json, or <NAME>.json with --file (runs are appended / replaced by spec).
// Every number is from a run stored in that file; nothing is deleted, failed runs are kept with their error.
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { createLM, seqLoss, applyStep, lrAt, ledgerFeedbackSeq, mulberry32 } from './lib/tiny-lm.mjs';
import { complexity_bits, effective_complexity } from './lib/complexity.mjs';
import { meshCfg, matchBaseline, matchBaselineFlops, analyticBits, bitsOf, trainFlopsPerStep, macsPerWindow, selfcheck, BASE, MESH_ALL_ON } from './lib/sizing.mjs';
import { quantizeParams, restoreParams, packedBytes } from './lib/quant.mjs';
import { loadData, loadUtil, evaluate } from './mesh_vs_attention.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, '..');
const args = process.argv.slice(2);
const has = (n) => args.includes('--' + n);
const opt = (n, f) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : f; };
const QUICK = has('quick');
const PREC = +opt('precision', 8);
const SEEDS = opt('seeds', '1,2,3,4,5').split(',').map(Number);
const STEPS = +opt('steps', QUICK ? 40 : 1500), BATCH = +opt('batch', QUICK ? 4 : 8);
const JOBS = +opt('jobs', Math.min(4, os.cpus().length));
const LRS = QUICK ? [0.003, 0.01] : [0.001, 0.003, 0.01, 0.02];
const PRECISIONS = [4, 8, 16, 32];
const OUT = resolve(ROOT, opt('out', 'benchmarks/results/harness'));
const FILE = opt('file', null);

// ---------------------------------------------------------------- worker: one training run
async function worker(spec) {
  const util = await loadUtil(), data = loadData();
  const m = createLM(spec.cfg, spec.seed, util), T = m.cfg.T;
  const rng = mulberry32(spec.seed * 15485863 + 7), toks = new Uint8Array(T), tg = new Uint8Array(T), gs = 1 / (spec.batch * T);
  const flopsPerStep = trainFlopsPerStep(spec.cfg, spec.batch);
  const w0 = m.mW ? Float64Array.from(m.mW.w) : null;
  const ckpt = new Set(); for (let i = 1; i <= 8; i++) ckpt.add(Math.max(1, Math.round(spec.steps * i / 8)));
  // JIT warm-up is excluded from the timing figure msPerStepAfterWarmup: the first WARM steps are timed (msPerStep keeps them) but not averaged in.
  const WARM = Math.min(25, Math.floor(spec.steps / 4));
  const curve = []; let stepNs = 0n, warmNs = 0n, tail = [];
  // pruning (spec.prune = { mode: 'magnitude' | 'random-at' | 'random-init', keep, at }): element-level mask over the mesh's
  // source->target weights; masked entries (and their Adam moments) are zeroed and stay zero. Same kept count for every mode.
  const pr = spec.prune || null; let pmask = null;
  const applyMask = () => { const w = m.mW.w, mm = m.mW.m, vv = m.mW.v; for (let i = 0; i < w.length; i++) if (!pmask[i]) { w[i] = 0; mm[i] = 0; vv[i] = 0; } };
  const doPrune = (mode) => {
    const { N, SD } = m.mesh, blk = SD * SD, cand = [];
    for (let t = 0; t < N; t++) for (let u = 0; u < N; u++) if (t !== u) { const b = (t * N + u) * blk; for (let i = 0; i < blk; i++) cand.push(b + i); }
    const k = pr.keepCount ?? Math.round(pr.keep * cand.length); let order; // keepCount: exact kept-weight count (equal to the SynapseGraph port's final count)
    if (mode === 'magnitude') order = cand.slice().sort((a, b) => Math.abs(m.mW.w[b]) - Math.abs(m.mW.w[a]));
    else { const r = mulberry32(spec.seed * 7717 + 3); order = cand.slice(); for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; } }
    pmask = new Uint8Array(m.mW.n); for (let i = 0; i < k; i++) pmask[order[i]] = 1;
    m.elemKept = k; applyMask();
  };
  const pruneStep = pr && pr.mode !== 'synapse-fade' ? (pr.mode === 'random-init' ? 0 : Math.round((pr.at ?? 0.5) * spec.steps)) : -1;
  // PORT OF SynapseGraph (Android, branch claude/youthful-franklin-llrb97, SynapseGraph.kt), fade/delete rule only. NOT the owner's own
  // code: a port of its minimal logic onto the mesh, labelled as such everywhere. A "connection" is a source->target block of the mesh.
  // Each step: a connection whose two ends are both active (activity >= HIGH, activity = mean |final state| of the neuron over the last
  // sequence, relative to the busiest neuron) is confirmed and left to the optimiser (SynapseGraph strengthens it by Hebb); every other
  // connection loses DECAY of its weight; one whose mean |weight| falls below PRUNE_REL of its initial value is deleted for good
  // (SynapseGraph: PRUNE_BELOW 0.02 / INITIAL_WEIGHT 0.2 = 0.1). Neurons are never deleted. Not ported: hub routing, low-rank
  // compression, growth of new connections (so deletion is permanent here; SynapseGraph can regrow).
  const SG_HIGH = 0.5, SG_DECAY = 0.005, SG_PRUNE_REL = 0.1;
  let sg = null;
  if (pr && pr.mode === 'synapse-fade') {
    const { N, SD } = m.mesh, blk = SD * SD; sg = { N, SD, blk, activity: pr.activity === 'global' ? 'global' : 'layer', alive: new Uint8Array(N * N), init: new Float64Array(N * N), faded: 0, confirmed: 0, deleted: 0, deletedAtStep: [] };
    pmask = new Uint8Array(m.mW.n);
    for (let t = 0; t < N; t++) for (let u = 0; u < N; u++) if (t !== u) { const b = (t * N + u) * blk; let s = 0; for (let i = 0; i < blk; i++) s += Math.abs(m.mW.w[b + i]); sg.alive[t * N + u] = 1; sg.init[t * N + u] = s / blk; pmask.fill(1, b, b + blk); }
    m.maskBlocks = N * (N - 1); m.elemKept = m.maskBlocks * blk;
  }
  const sgStep = (step) => {
    const { N, SD, blk } = sg, K = m.mesh.K, NS = N * SD, T = m.cfg.T, S = m.cache.S, act = new Float64Array(N); let peak = 0;
    for (let n = 0; n < N; n++) { let s = 0; for (let t = 0; t < T; t++) { const o = (t * (K + 1) + K) * NS + n * SD; for (let i = 0; i < SD; i++) s += Math.abs(S[o + i]); } act[n] = s / (T * SD); if (act[n] > peak) peak = act[n]; }
    if (sg.activity === 'global') { if (peak > 0) for (let n = 0; n < N; n++) act[n] /= peak; } // literal variant: relative to the busiest neuron of ALL
    else { // layer-relative, as SynapseGraph.activity(): inputs (the driven neurons) = 1, the others relative to the busiest of their own layer
      let hp = 0; for (let n = 0; n < N; n++) if (!m.isDriven[n] && act[n] > hp) hp = act[n];
      for (let n = 0; n < N; n++) act[n] = m.isDriven[n] ? 1 : (hp > 0 ? act[n] / hp : 0); }
    let alive = 0;
    for (let t = 0; t < N; t++) for (let u = 0; u < N; u++) { const c = t * N + u; if (!sg.alive[c]) continue;
      if (act[t] >= SG_HIGH && act[u] >= SG_HIGH) sg.confirmed++;
      else { const b = c * blk; for (let i = 0; i < blk; i++) m.mW.w[b + i] *= 1 - SG_DECAY; sg.faded++; }
      const b = c * blk; let s = 0; for (let i = 0; i < blk; i++) s += Math.abs(m.mW.w[b + i]);
      if (s / blk < SG_PRUNE_REL * sg.init[c]) { sg.alive[c] = 0; sg.deleted++; sg.deletedAtStep.push(step); pmask.fill(0, b, b + blk); } else alive++; }
    m.maskBlocks = alive; m.elemKept = alive * blk;
  };
  for (let step = 0; step < spec.steps; step++) {
    if (pr && step === pruneStep) doPrune(pr.mode === 'magnitude' ? 'magnitude' : 'random');
    const ts = process.hrtime.bigint(); let ls = 0;
    for (let b = 0; b < spec.batch; b++) {
      const s = Math.floor(rng() * (data.train.length - T - 1));
      for (let t = 0; t < T; t++) { toks[t] = data.train[s + t]; tg[t] = data.train[s + t + 1]; }
      ls += seqLoss(m, toks, tg, gs, step >= spec.steps - 50);
      if (m.ledger) ledgerFeedbackSeq(m, T);
    }
    applyStep(m, lrAt(step, spec.steps, spec.lr), step);
    if (sg) sgStep(step);
    if (pmask) applyMask();
    const dt = process.hrtime.bigint() - ts; stepNs += dt; if (step >= WARM) warmNs += dt;
    const l = ls / (spec.batch * T);
    if (!Number.isFinite(l)) return { ...spec, error: 'non-finite loss at step ' + step };
    if (step >= spec.steps - 50) tail.push(l);
    if (ckpt.has(step + 1)) curve.push({ step: step + 1, trainFlops: flopsPerStep * (step + 1), valLoss: evaluate(m, data.val, 60) });
  }
  const WV = 300, WT = 800; // held-out windows of T bytes (same for every model and level): 51,200 test bytes
  const valLoss = evaluate(m, data.val, WV), testLoss = evaluate(m, data.test, WT);
  // unigram baseline on exactly the same held-out targets
  const cnt = new Float64Array(256).fill(1); for (let i = 0; i < data.train.length; i++) cnt[data.train[i]]++;
  const tot = cnt.reduce((a, b) => a + b, 0); let us = 0, ub = 0;
  for (let w = 0, i = 0; w < WT && i + T + 1 <= data.test.length; w++, i += T) for (let t = 0; t < T; t++) { us += -Math.log(cnt[data.test[i + t + 1]] / tot); ub++; }
  const uniLoss = us / ub;
  // inference latency: forward over a T-byte window, per byte (no KV cache / incremental decode in this implementation)
  const lw = 30, a = new Uint8Array(T), bq = new Uint8Array(T);
  for (let k = 0; k < 3; k++) seqLoss(m, a, bq, 0);
  const t0 = process.hrtime.bigint();
  for (let k = 0; k < lw; k++) { for (let t = 0; t < T; t++) { a[t] = data.test[k * 97 + t]; bq[t] = data.test[k * 97 + t + 1]; } seqLoss(m, a, bq, 0); }
  const latencyMsPerByte = Number(process.hrtime.bigint() - t0) / 1e6 / (lw * T);
  // post-training quantisation of every weight tensor, then held-out loss
  const ptq = {}, disk = {};
  for (const bits of PRECISIONS) {
    if (spec.tag !== 'exp1' && spec.tag !== 'exp4') break;
    const saved = quantizeParams(m.params, bits); ptq[bits] = evaluate(m, data.test, WT); restoreParams(m.params, saved);
    disk[bits] = packedBytes(m.params.map((p) => ({ n: p.name === 'mesh.w' ? p.n : p.n })), bits);
  }
  const cx = complexity_bits(m, spec.precision), cxEx = complexity_bits(m, spec.precision, { frozenRandom: 'exclude' });
  let drift = null;
  if (w0) { let x = 0, y = 0; for (let i = 0; i < w0.length; i++) { x += (m.mW.w[i] - w0[i]) ** 2; y += w0[i] ** 2; } drift = Math.sqrt(x / Math.max(1e-30, y)); }
  return {
    ...spec, params: m.params.reduce((s, p) => s + (p.name === 'mesh.w' ? m.mesh.N * (m.mesh.N - 1) * m.mesh.SD * m.mesh.SD : p.n), 0),
    complexityBits: cx.bits, complexityBitsExcludingFrozenRandom: cxEx.bits, perMechanism: cx.perMechanism, symmetryBitsIgnored: cx.symmetryBitsIgnored,
    valLoss, testLoss, uniLoss, heldOutBytes: ub, effectiveBits: effective_complexity(testLoss, uniLoss, ub), trainLossLast50: tail.reduce((x, y) => x + y, 0) / tail.length,
    msPerStep: Number(stepNs) / 1e6 / spec.steps, warmupSteps: WARM, msPerStepAfterWarmup: Number(warmNs) / 1e6 / Math.max(1, spec.steps - WARM), flopsPerStepEstimated: flopsPerStep, totalTrainFlopsEstimated: flopsPerStep * spec.steps,
    latencyMsPerByte, peakRssMB: process.resourceUsage().maxRSS / 1024, ptqTestLoss: ptq, packedBytes: disk, curve,
    keptConnections: m.elemKept ?? null, keptBlocks: m.maskBlocks ?? null, totalConnections: m.mesh ? m.mesh.N * (m.mesh.N - 1) * m.mesh.SD * m.mesh.SD : null,
    synapseFade: sg ? { faded: sg.faded, confirmed: sg.confirmed, deleted: sg.deleted, deletedAtStep: sg.deletedAtStep } : null, meshWeightDrift: drift, gatedFraction: m.stats && m.stats.ticks ? m.stats.gatedTicks / m.stats.ticks : null,
  };
}

// ---------------------------------------------------------------- pool + storage
const key = (s) => JSON.stringify([s.tag, s.name, s.cfg, s.seed, s.steps, s.batch, s.lr, s.precision, !!s.serial]);
// Serial runs (spec.serial, phase `timing`) are pinned to core 0 with taskset (util-linux, a system tool) and run one at a time.
// If taskset is missing the run is NOT silently treated as pinned: the record says pinned:false.
let TASKSET = null; const canPin = () => (TASKSET ??= (() => { try { execFileSync('taskset', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })());
function runOne(spec) {
  return new Promise((res) => {
    const a = [fileURLToPath(import.meta.url), '--worker', Buffer.from(JSON.stringify(spec)).toString('base64'), '--dist', resolve(ROOT, opt('dist', 'dist'))];
    const pin = !!spec.serial && canPin();
    const p = pin ? spawn('taskset', ['-c', '0', process.execPath, ...a], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }) : spawn(process.execPath, a, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = ''; p.stdout.on('data', (c) => (out += c)); p.stderr.on('data', (c) => (err += c));
    p.on('close', (code) => { let r; try { r = JSON.parse(out.trim().split('\n').pop()); } catch { r = { ...spec, error: `worker exit ${code}: ${err.slice(-300)}` }; }
      if (spec.serial) r.pinnedToCore0 = pin; res(r); });
  });
}
function git(...a) { try { return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return ''; } }
/** Provenance of ONE run, taken inside the worker at the moment it runs (not once per result file). `dirty` = any uncommitted or
 *  untracked change outside benchmarks/results; dirtyPaths lists up to 20 of them. distTrainerMtime tells which build the run used
 *  (dist/ is gitignored, so its commit is unknowable; the mtime lets a reader compare it with the commit date). */
function provenance() {
  const st = git('status', '--porcelain', '--', '.', ':(exclude)benchmarks/results').split('\n').filter(Boolean);
  const dist = resolve(ROOT, opt('dist', 'dist')); let distTrainerMtime = null;
  try { distTrainerMtime = statSync(join(dist, 'models && skills', 'trainer.js')).mtime.toISOString(); } catch { /* no dist */ }
  // codeCommit = the last commit that changed anything outside benchmarks/results. Pushing result files moves HEAD but not the code,
  // so the MIXED check compares codeCommit (falling back to commit for runs stored before this field existed).
  return { commit: git('rev-parse', 'HEAD'), codeCommit: git('log', '-1', '--format=%H', '--', '.', ':(exclude)benchmarks/results'), branch: git('rev-parse', '--abbrev-ref', 'HEAD'), dirty: st.length > 0, dirtyPaths: st.slice(0, 20), dist, distTrainerMtime,
    loadavg1: os.loadavg()[0], at: new Date().toISOString() };
}
const commit = git('rev-parse', 'HEAD'), file = join(OUT, (FILE || (commit.slice(0, 10) || 'nogit')) + (QUICK ? '.quick' : '') + '.json');
function load() {
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  return { commit, node: process.version, cpu: os.cpus()[0].model, cores: os.cpus().length, jobs: JOBS, runs: [], lrChoice: {}, ladder: [] };
}
function save(art) { mkdirSync(OUT, { recursive: true }); art.dirtyBenchmarkFiles = git('status', '--porcelain', '--', 'benchmarks').length > 0;
  art.sourceSha256 = createHash('sha256').update(['harness.mjs', 'lib/complexity.mjs', 'lib/sizing.mjs', 'lib/quant.mjs', 'lib/tiny-lm.mjs'].map((f) => readFileSync(join(HERE, f))).join('')).digest('hex').slice(0, 12);
  writeFileSync(file, JSON.stringify(art)); }
async function runAll(art, specs, jobs = JOBS) {
  const have = new Map(art.runs.map((r) => [key(r), r])), todo = specs.filter((s) => !have.has(key(s)) || have.get(key(s)).error);
  console.error(`${specs.length} runs, ${specs.length - todo.length} already stored, ${todo.length} to run (jobs ${jobs})`);
  todo.sort((a, b) => trainFlopsPerStep(b.cfg, b.batch) * b.steps - trainFlopsPerStep(a.cfg, a.batch) * a.steps); // longest first
  let i = 0, done = 0;
  await Promise.all(Array.from({ length: jobs }, async () => { while (i < todo.length) { const s = todo[i++], t = Date.now(), r = await runOne(s);
    art.runs = art.runs.filter((x) => key(x) !== key(s)); art.runs.push(r); save(art);
    console.error(`[${++done}/${todo.length}] ${s.tag} ${s.name} seed ${s.seed} lr ${s.lr}: ${r.error ? 'ERROR ' + r.error : 'test ' + r.testLoss.toFixed(4) + ' val ' + r.valLoss.toFixed(4)} (${((Date.now() - t) / 1000).toFixed(0)}s)`); } }));
}

// ---------------------------------------------------------------- ladders and model sets
let UTIL; // needed only to build ValueRangeAllocator for sizing; sizing never trains
const MESH_L3 = meshCfg(32, 8, 8, 128);
const LADDER = [meshCfg(8, 4, 4, 32), meshCfg(16, 6, 6, 64), MESH_L3, meshCfg(64, 12, 12, 256), meshCfg(96, 16, 16, 384), meshCfg(128, 20, 20, 512)];
function modelSet(meshConfig, precision, name = '') {
  const bits = bitsOf(meshConfig, precision, UTIL);
  const a = matchBaseline('attn', bits, precision, UTIL, meshConfig.d), g = matchBaseline('gru', bits, precision, UTIL, meshConfig.d), r = matchBaseline('rnn', bits, precision, UTIL, meshConfig.d);
  return { bits, models: { attn: a.cfg, gru: g.cfg, rnn: r.cfg, mesh: meshConfig }, err: { attn: a.err, gru: g.err, rnn: r.err } };
}
const specOf = (tag, name, cfg, seed, lr, precision, steps = STEPS, batch = BATCH) => ({ tag, name, cfg, seed, steps, batch, lr, precision });
const lrFor = (art, id) => art.lrChoice[id] ?? 0.003;

// ---------------------------------------------------------------- phases
async function phaseSizes(art) {
  console.log(`matched sizes at ${PREC}-bit (mesh = reference, baselines tuned; tolerance 5%)`);
  art.ladder = [];
  for (const [i, mc] of LADDER.entries()) {
    const s = modelSet(mc, PREC); art.ladder.push({ level: i + 1, precision: PREC, bits: s.bits, models: s.models, err: s.err });
    const f = (c) => c.mix === 'mesh' ? `mesh d${c.d} N${c.mesh.N} SD${c.mesh.SD} h${c.hidden}` : c.mix === 'attn' ? `attn d${c.d} h${c.hidden}` : c.mix === 'rnn' ? `rnn d${c.d} h${c.hidden} H${c.rnnH}` : `gru d${c.d} h${c.hidden} H${c.gruH}`;
    console.log(`L${i + 1}  bits ${s.bits}  | ${f(s.models.mesh)} | ${f(s.models.attn)} (${(s.err.attn * 100).toFixed(2)}%) | ${f(s.models.gru)} (${(s.err.gru * 100).toFixed(2)}%) | ${f(s.models.rnn)} (${(s.err.rnn * 100).toFixed(2)}%) | train MFLOP/step@b${BATCH}: ${['mesh', 'attn', 'gru', 'rnn'].map((k) => (trainFlopsPerStep(s.models[k], BATCH) / 1e6).toFixed(0)).join('/')}`);
    if (Math.max(s.err.attn, s.err.gru, s.err.rnn) > 0.05) console.log('   WARNING: baseline not within 5%');
  }
}

async function phaseLR(art, levels = [3]) {
  const specs = [];
  for (const lv of levels) { const s = modelSet(LADDER[lv - 1], PREC);
    for (const [n, cfg] of Object.entries(s.models)) for (const lr of LRS) specs.push(specOf('lr', n, cfg, 100, lr, PREC, lv === 3 ? STEPS : Math.min(STEPS, 150), lv === 3 ? BATCH : 4)); }
  await runAll(art, specs);
  for (const lv of levels) for (const n of ['attn', 'gru', 'rnn', 'mesh']) {
    const rs = art.runs.filter((r) => r.tag === 'lr' && r.name === n && !r.error && JSON.stringify(r.cfg) === JSON.stringify(modelSet(LADDER[lv - 1], PREC).models[n]));
    if (!rs.length) continue; rs.sort((a, b) => a.valLoss - b.valLoss); art.lrChoice[`L${lv}:${n}:p${PREC}`] = rs[0].lr;
    console.log(`LR L${lv} ${n}: ` + rs.sort((a, b) => a.lr - b.lr).map((r) => `${r.lr}->${r.valLoss.toFixed(4)}`).join('  ') + `  chosen ${art.lrChoice[`L${lv}:${n}:p${PREC}`]}`);
  }
  save(art);
}

const CONTROLS = (mc) => ({
  'mesh-nocarry': { ...mc, mesh: { ...mc.mesh, carry: false } },
  'mesh-frozen-mixing': { ...mc, mesh: { ...mc.mesh, freeze: true } },
  'no-mixing': { ...BASE, d: mc.d, hidden: mc.hidden, heads: 4, mix: 'none' },
});
async function phaseExp1(art) {
  await phaseLR(art, [3]);
  const s = modelSet(MESH_L3, PREC), specs = [];
  for (const seed of SEEDS) {
    for (const [n, cfg] of Object.entries(s.models)) specs.push(specOf('exp1', n, cfg, seed, lrFor(art, `L3:${n}:p${PREC}`), PREC));
    for (const [n, cfg] of Object.entries(CONTROLS(MESH_L3))) specs.push(specOf('exp1', n, cfg, seed, lrFor(art, `L3:mesh:p${PREC}`), PREC));
  }
  await runAll(art, specs);
}

const TARGETS = { 2: [100, 400, 1600], 3: [100, 400, 1600], 1: [100, 400, 1600], 4: [100, 400], 5: [100, 400], 6: [100, 400] };
async function phaseExp3(art) {
  const lrGrid = QUICK ? [0.003, 0.01] : [0.002, 0.006, 0.015];
  const levels = opt('levels', '1,2,3,4,5,6').split(',').map(Number), specs = [], BUD = opt('budgets', null);
  for (const lv of levels) { const s = modelSet(LADDER[lv - 1], PREC);
    for (const [n, cfg] of Object.entries(s.models)) for (const lr of lrGrid) specs.push(specOf('lr3', n, cfg, 100, lr, PREC, QUICK ? 20 : 150, 4)); }
  await runAll(art, specs);
  for (const lv of levels) for (const n of ['attn', 'gru', 'rnn', 'mesh']) {
    const c = modelSet(LADDER[lv - 1], PREC).models[n];
    const rs = art.runs.filter((r) => r.tag === 'lr3' && r.name === n && !r.error && JSON.stringify(r.cfg) === JSON.stringify(c)).sort((a, b) => a.valLoss - b.valLoss);
    art.lrChoice[`sweep:L${lv}:${n}:p${PREC}`] = rs[0]?.lr ?? 0.006;
  }
  save(art); specs.length = 0;
  for (const lv of levels) { const s = modelSet(LADDER[lv - 1], PREC);
    for (const steps of (QUICK ? [20, 40] : BUD ? BUD.split(',').map(Number) : TARGETS[lv])) for (const seed of [1, 2]) for (const [n, cfg] of Object.entries(s.models))
      specs.push({ ...specOf('exp3', n, cfg, seed, art.lrChoice[`sweep:L${lv}:${n}:p${PREC}`], PREC, steps, 4), level: lv }); }
  await runAll(art, specs);
}

async function phaseExp4(art) {
  const C = bitsOf(MESH_L3, 8, UTIL), specs = [];
  const sizesFile = [];
  for (const b of PRECISIONS) {
    if (b === 8) continue;
    // mesh size in the (d, N=SD, hidden=4d) family whose bits at precision b are closest to the fixed complexity C
    let best = null;
    for (let d = 4; d <= 160; d += 4) for (let N = 3; N <= 24; N++) { const c = meshCfg(d, N, N, 4 * d), err = Math.abs(analyticBits(c, b) - C) / C;
      const pref = Math.abs(Math.log(N / (d / 4))) * 0.01; if (!best || err + pref < best.err + best.pref) best = { c, err, pref }; }
    const s = modelSet(best.c, b); sizesFile.push({ precision: b, fixedComplexityBits: C, meshBitsAchieved: s.bits, err: s.err });
    for (const seed of SEEDS.slice(0, 3)) for (const [n, cfg] of Object.entries(s.models)) specs.push({ ...specOf('exp4', n, cfg, seed, lrFor(art, `L3:${n}:p8`), b), fixedC: C });
  }
  art.exp4Sizes = sizesFile;
  await runAll(art, specs);
}

// ---------------------------------------------------------------- matched compute, feature ablations, pruning
const verdict = (p, sdA, sdB) => { const ex = p.ci[0] > 0 || p.ci[1] < 0, big = Math.abs(p.mean) > Math.max(sdA, sdB); return ex && big ? (p.mean < 0 ? 'HELPS (beats seed noise)' : 'HURTS (beats seed noise)') : ex ? 'CI excludes 0 but gap <= seed sd' : 'within noise'; };

/** Baselines sized to the mesh's training cost (forward MACs per window) instead of its complexity_bits. */
async function phaseExp5(art) {
  const macs = macsPerWindow(MESH_L3), models = {};
  for (const k of ['attn', 'gru', 'rnn']) { const r = matchBaselineFlops(k, macs, MESH_L3.d); models[k] = r.cfg; }
  art.exp5Sizes = Object.fromEntries(Object.entries(models).map(([k, c]) => [k, { cfg: c, macsPerWindow: macsPerWindow(c), targetMacsPerWindow: macs, bits: bitsOf(c, PREC, UTIL) }]));
  const lrSpecs = []; for (const [n, cfg] of Object.entries(models)) for (const lr of LRS) lrSpecs.push(specOf('lr5', n, cfg, 100, lr, PREC));
  await runAll(art, lrSpecs);
  for (const n of Object.keys(models)) { const rs = art.runs.filter((r) => r.tag === 'lr5' && r.name === n && !r.error && JSON.stringify(r.cfg) === JSON.stringify(models[n])).sort((a, b) => a.valLoss - b.valLoss); art.lrChoice['L3F:' + n] = rs[0]?.lr ?? 0.003; }
  save(art);
  const specs = []; for (const seed of SEEDS) for (const [n, cfg] of Object.entries(models)) specs.push(specOf('exp5', n, cfg, seed, art.lrChoice['L3F:' + n], PREC));
  await runAll(art, specs);
}

const ABL = (mc) => { const m = mc.mesh, w = (o) => ({ ...mc, mesh: { ...m, ...o } });
  return {
    'full': mc,
    'all-off': w({ vale: 'off', flag: false, moe: false, qil: false }),
    'vale-off': w({ vale: 'off' }), 'vale-static': w({ vale: 'static' }), 'vale-learned': w({ vale: 'learned' }),
    'qil-off': w({ qil: false }), 'qil-learned': w({ qil: 'learned' }),
    'moe-off': w({ moe: false }), 'flag-off': w({ flag: false }),
    'grow-N10': w({ N: m.N + 2 }), 'drive-3': w({ drive: 3 }),
  }; };
async function phaseAbl(art) {
  const lr = lrFor(art, 'L3:mesh:p' + PREC), specs = [];
  for (const seed of SEEDS) for (const [n, cfg] of Object.entries(ABL(MESH_L3))) specs.push(specOf('abl', n, cfg, seed, lr, PREC));
  await runAll(art, specs);
}
const SGG = 'synapse-fade-global'; // variant: activity relative to the global peak (not SynapseGraph's rule); expected to collapse
const SG = 'synapse-fade'; // arm name of the SynapseGraph port (see the worker); a port, not the owner's own mechanism
async function phasePrune(art) {
  const lr = lrFor(art, 'L3:mesh:p' + PREC), specs = [];
  for (const seed of SEEDS) {
    specs.push(specOf('prune', 'dense', MESH_L3, seed, lr, PREC));
    for (const keep of [0.3, 0.1]) for (const mode of ['magnitude', 'random-at', 'random-init'])
      specs.push({ ...specOf('prune', `${mode}@${keep}`, MESH_L3, seed, lr, PREC), prune: { mode, keep, at: 0.5 } });
    specs.push({ ...specOf('prune', SG, MESH_L3, seed, lr, PREC), prune: { mode: 'synapse-fade', activity: 'layer' } });
    specs.push({ ...specOf('prune', SGG, MESH_L3, seed, lr, PREC), prune: { mode: 'synapse-fade', activity: 'global' } });
  }
  await runAll(art, specs);
  // equal-count controls: once the SynapseGraph port has run, magnitude and random sparsity keep EXACTLY the number of weights it ended with, per seed
  const eq = [];
  for (const seed of SEEDS) { const sgr = art.runs.find((r) => r.tag === 'prune' && r.name === SG && r.seed === seed && !r.error); if (!sgr) continue;
    for (const mode of ['magnitude', 'random-at', 'random-init']) eq.push({ ...specOf('prune', `${mode}@sg`, MESH_L3, seed, lr, PREC), prune: { mode, keepCount: sgr.keptConnections, at: 0.5 } }); }
  await runAll(art, eq);
}

/** Serial single-core timing (ported from resource_compare.mjs `timing`): one run at a time, pinned to core 0, nothing else of ours running.
 *  Kept apart from the parallel throughput runs (tag `timing`, spec.serial = true, a different run key). Losses from these runs are not used
 *  for comparisons; only msPerStepAfterWarmup / latency. Run it with nothing else on the machine: each run records loadavg1 at its start. */
async function phaseTiming(art) {
  const s = modelSet(MESH_L3, PREC), specs = [];
  if (!Object.keys(art.lrChoice).some((k) => k.startsWith('L3:'))) console.error('WARNING: no tuned learning rates stored (run --phase lr first); timing does not depend on lr, but the stored losses will not be comparable.');
  for (const seed of SEEDS.slice(0, +opt('timing-seeds', 3))) for (const [n, cfg] of Object.entries(s.models)) specs.push({ ...specOf('timing', n, cfg, seed, lrFor(art, `L3:${n}:p${PREC}`), PREC), serial: true });
  await runAll(art, specs, 1);
}

/** Cross-check of the harness's cost estimate (6 x forward MACs x batch) against the finer analytic model in lib/flops.mjs. No training, no GRU of its own. */
async function phaseFlops(art) {
  const { trainStepFlops } = await import('./lib/flops.mjs');
  const fam = (c) => ({ cfg: { fam: c.mix, d: c.d, hidden: c.hidden, T: c.T ?? BASE.T, L: 1, heads: c.heads ?? 4, H: c.gruH ?? c.rnnH ?? c.d, V: BASE.V, mesh: c.mesh } });
  console.log(`training FLOPs per step at batch ${BATCH}: harness estimate (6 x MACs) vs lib/flops.mjs analytic model (different conventions; neither is a measurement)`);
  console.log('level model  complexity_bits   6xMACs        flops.mjs     ratio');
  for (const [i, mc] of LADDER.entries()) { const s = modelSet(mc, PREC);
    for (const [n, c] of Object.entries(s.models)) { const e = trainFlopsPerStep(c, BATCH), a = trainStepFlops(fam(c).cfg, BATCH).total;
      console.log(`L${i + 1}    ${n.padEnd(5)} ${String(s.bits).padStart(10)}   ${e.toExponential(2)}   ${a.toExponential(2)}   ${(a / e).toFixed(2)}`); } }
}

// ---------------------------------------------------------------- statistics + report
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a) => a.length < 2 ? 0 : Math.sqrt(a.reduce((s, x) => s + (x - mean(a)) ** 2, 0) / (a.length - 1));
const T975 = [0, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228];
const ci = (a) => { const h = (T975[Math.min(10, a.length - 1)] || 2) * sd(a) / Math.sqrt(a.length); return [mean(a) - h, mean(a) + h]; };
const ms = (a, k = 4) => `${mean(a).toFixed(k)} ± ${sd(a).toFixed(k)} [${ci(a).map((x) => x.toFixed(k)).join(', ')}]`;
function paired(rA, rB, f) { const mB = new Map(rB.map((r) => [r.seed, r])); const d = rA.filter((r) => mB.has(r.seed)).map((r) => f(r) - f(mB.get(r.seed))); return { n: d.length, mean: mean(d), ci: d.length > 1 ? ci(d) : [NaN, NaN] }; }
function fitPower(xs, ys) { // L = A * C^-alpha by least squares in log-log; and L = E + A C^-alpha with E grid-searched
  const lx = xs.map(Math.log); const fit = (yy) => { const n = xs.length, mx = mean(lx), my = mean(yy); let sxy = 0, sxx = 0; lx.forEach((x, i) => { sxy += (x - mx) * (yy[i] - my); sxx += (x - mx) ** 2; });
    const b = sxy / sxx, a = my - b * mx; const res = lx.reduce((s, x, i) => s + (yy[i] - (a + b * x)) ** 2, 0); return { alpha: -b, A: Math.exp(a), res }; };
  const pure = fit(ys.map(Math.log)); let best = null;
  for (let k = 0; k < 200; k++) { const E = Math.min(...ys) * 0.999 * k / 199; const f = fit(ys.map((y) => Math.log(y - E))); const r = f.res; if (!best || r < best.res) best = { ...f, E }; }
  return { pure, offset: best };
}

function report(art) {
  const R = (tag, name, extra = () => true) => art.runs.filter((r) => r.tag === tag && r.name === name && !r.error && extra(r));
  const L3 = (n) => R('exp1', n);
  // provenance: every run carries the commit and dirty flag it ran on; say so plainly when they differ
  const prov = new Map(); for (const r of art.runs) { const p = r.provenance; const k = p ? `${(p.codeCommit || p.commit).slice(0, 10)}${p.dirty ? ' (dirty)' : ' (clean)'}` : 'no provenance (older run)'; prov.set(k, (prov.get(k) ?? 0) + 1); }
  console.log(`runs by the commit they ran on: ${[...prov].map(([k, n]) => `${k} x${n}`).join(', ') || 'none'}${prov.size > 1 ? '  <-- MIXED: results come from more than one commit / tree state' : ''}`);
  console.log(
`\n=== Experiment 1 + controls (${PREC}-bit, level 3, steps ${STEPS}) — held-out = test split (800 windows = 51,200 bytes), nats/byte ===`);
  console.log('model'.padEnd(20) + 'n  params  complexity_bits  test loss mean ± sd [95% CI]                 ms/step  peakMB  effective bits (held-out)');
  for (const n of ['attn', 'gru', 'rnn', 'mesh', 'mesh-nocarry', 'mesh-frozen-mixing', 'no-mixing']) { const r = L3(n); if (!r.length) continue;
    console.log(`${n.padEnd(20)}${r.length}  ${String(r[0].params).padStart(6)}  ${String(r[0].complexityBits).padStart(10)}      ${ms(r.map((x) => x.testLoss))}   ${mean(r.map((x) => x.msPerStep)).toFixed(0).padStart(6)}  ${mean(r.map((x) => x.peakRssMB)).toFixed(0).padStart(5)}  ${mean(r.map((x) => x.effectiveBits)).toFixed(0)}  (unigram ${mean(r.map((x) => x.uniLoss)).toFixed(4)})`); }
  console.log('\nper-mechanism complexity bits (mesh, all on):'); const mr = L3('mesh')[0]; if (mr) for (const [k, v] of Object.entries(mr.perMechanism)) console.log(`  ${k.padEnd(44)} ${String(Math.round(v)).padStart(9)}  ${(100 * v / mr.complexityBits).toFixed(3)}%`);
  for (const n of ['attn', 'gru', 'rnn']) { const r = L3(n)[0]; if (r) { console.log(`per-mechanism (${n}):`); for (const [k, v] of Object.entries(r.perMechanism)) console.log(`  ${k.padEnd(44)} ${String(Math.round(v)).padStart(9)}  ${(100 * v / r.complexityBits).toFixed(3)}%`); } }
  console.log('\npaired test-loss differences (same seed = same batches); negative = first is better');
  for (const [a, b] of [['mesh', 'attn'], ['mesh', 'gru'], ['mesh', 'rnn'], ['gru', 'attn'], ['gru', 'rnn'], ['mesh', 'mesh-nocarry'], ['mesh', 'mesh-frozen-mixing'], ['mesh', 'no-mixing']]) { if (!L3(a).length || !L3(b).length) continue; const p = paired(L3(a), L3(b), (r) => r.testLoss);
    console.log(`  ${a} - ${b}: ${p.mean.toFixed(4)}  95% CI [${p.ci.map((x) => x.toFixed(4)).join(', ')}]  n=${p.n}  ${p.ci[0] > 0 || p.ci[1] < 0 ? 'CI excludes 0' : 'within noise'}`); }
  const dr = L3('mesh').map((r) => r.meshWeightDrift), fr = L3('mesh-frozen-mixing').map((r) => r.meshWeightDrift);
  if (dr.length) console.log(`wiring: mesh mixing-weight relative drift ${mean(dr).toExponential(2)} (learned), frozen control ${fr.length ? mean(fr).toExponential(2) : 'n/a'}; router gated fraction ${mean(L3('mesh').map((r) => r.gatedFraction ?? 0)).toFixed(3)}`);

  console.log('\n=== Experiment 2: resource cost at matched size ===');
  console.log('model   trainFLOPs(est)  ms/step  inference ms/byte  peakMB  | packed MB-equivalent bytes at 4/8/16/32 bit');
  for (const n of ['attn', 'gru', 'rnn', 'mesh']) { const r = L3(n); if (!r.length) continue;
    console.log(`${n.padEnd(7)} ${r[0].totalTrainFlopsEstimated.toExponential(2)}      ${mean(r.map((x) => x.msPerStep)).toFixed(1).padStart(6)}  ${mean(r.map((x) => x.latencyMsPerByte)).toFixed(4).padStart(10)}        ${mean(r.map((x) => x.peakRssMB)).toFixed(0).padStart(4)}   | ${PRECISIONS.map((b) => r[0].packedBytes[b]).join(' / ')}`); }
  console.log('held-out (val subset) loss vs cumulative training FLOPs, mean over seeds:');
  for (const n of ['attn', 'gru', 'rnn', 'mesh']) { const r = L3(n); if (!r.length) continue; console.log(`  ${n.padEnd(5)} ` + r[0].curve.map((c, i) => `${c.trainFlops.toExponential(1)}:${mean(r.map((x) => x.curve[i].valLoss)).toFixed(3)}`).join('  ')); }


  // ---- matched compute
  if (art.exp5Sizes) {
    console.log('\n=== Matched COMPUTE (baselines sized to the mesh\'s forward MACs per window; same seeds, data and schedule) — test nats/byte ===');
    console.log('model  n  params  complexity_bits  MACs/window   test loss mean ± sd [95% CI]');
    for (const n of ['mesh', 'attn', 'gru', 'rnn']) { const r = n === 'mesh' ? L3('mesh') : R('exp5', n); if (!r.length) continue;
      console.log(`${n.padEnd(6)} ${r.length}  ${String(r[0].params).padStart(6)}  ${String(r[0].complexityBits).padStart(10)}  ${String(n === 'mesh' ? Math.round(macsPerWindow(MESH_L3)) : Math.round(art.exp5Sizes[n].macsPerWindow)).padStart(11)}   ${ms(r.map((x) => x.testLoss))}`); }
    for (const n of ['attn', 'gru', 'rnn']) { const a = L3('mesh'), b = R('exp5', n); if (!a.length || !b.length) continue; const p = paired(a, b, (r) => r.testLoss);
      console.log(`  mesh - ${n}@compute: ${p.mean.toFixed(4)}  95% CI [${p.ci.map((x) => x.toFixed(4)).join(', ')}]  n=${p.n}  ${verdict(p, sd(a.map((x) => x.testLoss)), sd(b.map((x) => x.testLoss)))}`); }
  }
  // ---- feature ablations
  const AB = (n) => R('abl', n);
  if (AB('full').length) {
    console.log('\n=== Feature ablations: each variant vs the full mesh (all mechanisms on), same seeds; negative = variant better ===');
    console.log('variant        n  params  complexity_bits  test loss mean ± sd     paired diff vs full [95% CI]   verdict');
    for (const n of Object.keys(ABL(MESH_L3))) { const r = AB(n); if (!r.length) continue; const base = AB('full'); const p = n === 'full' ? null : paired(r, base, (x) => x.testLoss);
      console.log(`${n.padEnd(14)} ${r.length}  ${String(r[0].params).padStart(6)}  ${String(r[0].complexityBits).padStart(10)}  ${mean(r.map((x) => x.testLoss)).toFixed(4)} ± ${sd(r.map((x) => x.testLoss)).toFixed(4)}   ${p ? `${p.mean >= 0 ? '+' : ''}${p.mean.toFixed(4)} [${p.ci.map((x) => x.toFixed(4)).join(', ')}]  ${verdict(p, sd(r.map((x) => x.testLoss)), sd(base.map((x) => x.testLoss)))}` : '(reference)'}`); }
    const pa = AB('all-off'); if (pa.length) { const p = paired(AB('full'), pa, (x) => x.testLoss); console.log(`  full - all-off (every mechanism together): ${p.mean.toFixed(4)} [${p.ci.map((x) => x.toFixed(4)).join(', ')}]  ${verdict(p, sd(AB('full').map((x) => x.testLoss)), sd(pa.map((x) => x.testLoss)))}`); }
    const q = AB('qil-learned'), q0 = AB('qil-off'), qf = AB('full');
    if (q.length && q0.length) { const p = paired(qf, q, (x) => x.testLoss); console.log(`  QIL proxy (fixed phases) - learned taps of the same size: ${p.mean.toFixed(4)} [${p.ci.map((x) => x.toFixed(4)).join(', ')}]  ${verdict(p, sd(qf.map((x) => x.testLoss)), sd(q.map((x) => x.testLoss)))}`); }
    const vf = AB('vale-off'); if (vf.length) console.log(`  Vale wiring: ledger updates per run ${mean(AB('full').map((r) => r.stats?.ledgerUpdates ?? 0)).toFixed(0)}; mesh weight drift full ${mean(AB('full').map((r) => r.meshWeightDrift)).toExponential(2)} vs vale-off ${mean(vf.map((r) => r.meshWeightDrift)).toExponential(2)}`);
  }
  // ---- pruning
  const PR = (n) => R('prune', n);
  if (PR('dense').length) {
    console.log('\n=== Pruning: dense vs magnitude pruning vs random sparsity at the SAME kept connection count, same seeds ===');
    console.log('arm                      n  kept entries  complexity_bits  test loss mean ± sd      paired diff vs dense [95% CI]   verdict');
    console.log('NOTE: the owner\'s own pruning mechanism was not found in the repo. `synapse-fade` is a labelled PORT of the fade/delete rule of SynapseGraph (Android, claude/youthful-franklin-llrb97), not that code; magnitude / random arms are generic proxies. @sg arms keep exactly the SynapseGraph port\'s final weight count, per seed.');
    for (const n of ['dense', SG, SGG, ...['magnitude', 'random-at', 'random-init'].map((m) => `${m}@sg`), ...[0.3, 0.1].flatMap((k) => ['magnitude', 'random-at', 'random-init'].map((m) => `${m}@${k}`))]) { const r = PR(n); if (!r.length) continue; const base = PR('dense'); const p = n === 'dense' ? null : paired(r, base, (x) => x.testLoss);
      console.log(`${n.padEnd(24)} ${r.length}  ${String(r[0].keptConnections ?? 'all').padStart(11)}  ${String(r[0].complexityBits).padStart(10)}  ${mean(r.map((x) => x.testLoss)).toFixed(4)} ± ${sd(r.map((x) => x.testLoss)).toFixed(4)}   ${p ? `${p.mean >= 0 ? '+' : ''}${p.mean.toFixed(4)} [${p.ci.map((x) => x.toFixed(4)).join(', ')}]  ${verdict(p, sd(r.map((x) => x.testLoss)), sd(base.map((x) => x.testLoss)))}` : '(reference)'}`); }
    for (const c of ['magnitude@sg', 'random-at@sg', 'random-init@sg']) { const a = PR(SG), b = PR(c); if (!a.length || !b.length) continue; const p = paired(a, b, (x) => x.testLoss);
      console.log(`  same count as the SynapseGraph port: ${SG} - ${c}: ${p.mean.toFixed(4)} [${p.ci.map((x) => x.toFixed(4)).join(', ')}]  ${verdict(p, sd(a.map((x) => x.testLoss)), sd(b.map((x) => x.testLoss)))}`); }
    for (const nm of [SG, SGG]) { const sgr = PR(nm); if (sgr.length) console.log(`  ${nm}: final kept blocks ${sgr.map((r) => r.keptBlocks).join('/')} of 56; deleted ${sgr.map((r) => r.synapseFade.deleted).join('/')}; first deletion at step ${sgr.map((r) => Math.min(...(r.synapseFade.deletedAtStep.length ? r.synapseFade.deletedAtStep : [NaN]))).join('/')}; dense cost is paid until each block is deleted`); }
    console.log('magnitude pruning vs the random controls at the same count (negative = magnitude better):');
    for (const k of [0.3, 0.1]) for (const c of ['random-at', 'random-init']) { const a = PR(`magnitude@${k}`), b = PR(`${c}@${k}`); if (!a.length || !b.length) continue; const p = paired(a, b, (x) => x.testLoss);
      console.log(`  keep ${k}: magnitude - ${c}: ${p.mean.toFixed(4)} [${p.ci.map((x) => x.toFixed(4)).join(', ')}]  ${verdict(p, sd(a.map((x) => x.testLoss)), sd(b.map((x) => x.testLoss)))}`); }
  }
  const TM = (n) => R('timing', n);
  if (TM('mesh').length) {
    console.log('\n=== Serial single-core timing (pinned to core 0, one run at a time, JIT warm-up excluded) ===');
    console.log('model   n  ms/step after warm-up mean ± sd   inference ms/byte   pinned  max loadavg1 at start');
    for (const n of ['attn', 'gru', 'rnn', 'mesh']) { const r = TM(n); if (!r.length) continue;
      console.log(`${n.padEnd(7)} ${r.length}  ${mean(r.map((x) => x.msPerStepAfterWarmup)).toFixed(2)} ± ${sd(r.map((x) => x.msPerStepAfterWarmup)).toFixed(2)}            ${mean(r.map((x) => x.latencyMsPerByte)).toFixed(4)}            ${r.every((x) => x.pinnedToCore0) ? 'yes' : 'NO'}      ${Math.max(...r.map((x) => x.provenance?.loadavg1 ?? NaN)).toFixed(2)}`); }
  }
  console.log('\n=== Experiment 3: size sweep (test loss, mean of 2 seeds) ===');
  const lv = [...new Set(art.runs.filter((r) => r.tag === 'exp3').map((r) => r.level))].sort();
  const pts = { attn: [], gru: [], rnn: [], mesh: [] };
  for (const l of lv) { for (const n of ['attn', 'gru', 'rnn', 'mesh']) for (const steps of [...new Set(art.runs.filter((r) => r.tag === 'exp3' && r.level === l).map((r) => r.steps))].sort((a, b) => a - b)) {
    const r = R('exp3', n, (x) => x.level === l && x.steps === steps); if (r.length) pts[n].push({ l, steps, bits: r[0].complexityBits, loss: mean(r.map((x) => x.testLoss)), flops: r[0].totalTrainFlopsEstimated, params: r[0].params }); } }
  console.log('level model  steps  params  complexity_bits  train FLOPs   test loss');
  for (const n of Object.keys(pts)) for (const p of pts[n]) console.log(`L${p.l}    ${n.padEnd(5)} ${String(p.steps).padStart(5)} ${String(p.params).padStart(7)} ${String(p.bits).padStart(10)}  ${p.flops.toExponential(2)}  ${p.loss.toFixed(4)}`);
  const fixedSteps = QUICK ? 40 : 400, fits = {};
  for (const n of Object.keys(pts)) { const q = pts[n].filter((p) => p.steps === fixedSteps).sort((a, b) => a.bits - b.bits); if (q.length >= 3) { fits[n] = fitPower(q.map((p) => p.bits), q.map((p) => p.loss)); console.log(`fixed budget (${fixedSteps} steps) ${n}: pure power law alpha ${fits[n].pure.alpha.toFixed(4)} (A ${fits[n].pure.A.toFixed(3)}, resid ${fits[n].pure.res.toExponential(2)}); with offset E=${fits[n].offset.E.toFixed(3)} alpha ${fits[n].offset.alpha.toFixed(4)} (resid ${fits[n].offset.res.toExponential(2)})`); } }
  if (fits.mesh && fits.attn) { const f = (n, C) => fits[n].pure.A * C ** -fits[n].pure.alpha; const xs = Array.from({ length: 400 }, (_, i) => Math.exp(Math.log(1e4) + i * (Math.log(1e9) - Math.log(1e4)) / 399));
    for (const o of ['attn', 'gru', 'rnn']) if (fits[o]) { const cr = xs.filter((C, i) => i && (f('mesh', C) - f(o, C)) * (f('mesh', xs[i - 1]) - f(o, xs[i - 1])) < 0); console.log(`pure-power-law crossing mesh vs ${o} (fitted, extrapolated beyond data if outside ${Math.min(...pts.mesh.map((p) => p.bits))}..${Math.max(...pts.mesh.map((p) => p.bits))} bits): ${cr.length ? cr.map((c) => c.toExponential(2)).join(', ') : 'none in 1e4..1e9 bits'}`); } }
  console.log('compute frontier: best test loss at train FLOPs <= C (over all levels and budgets)');
  const allF = [...new Set(Object.values(pts).flat().map((p) => p.flops))].sort((a, b) => a - b);
  for (const C of allF) console.log(`  C=${C.toExponential(2)}  ` + Object.keys(pts).map((n) => { const c = pts[n].filter((p) => p.flops <= C * 1.0001).sort((a, b) => a.loss - b.loss)[0]; return c ? `${n} ${c.loss.toFixed(4)} (L${c.l},${c.steps}st)` : `${n} -`; }).join('   '));

  console.log('\n=== Experiment 4: quantisation (post-training, per-64 group symmetric) — test loss ===');
  console.log('fixed PARAMETERS (the 8-bit matched models, quantised after training); loss mean over seeds, and increase vs 32-bit:');
  for (const n of ['attn', 'gru', 'rnn', 'mesh']) { const r = L3(n); if (!r.length) continue; const b32 = mean(r.map((x) => x.ptqTestLoss[32]));
    console.log(`  ${n.padEnd(5)} ` + PRECISIONS.slice().reverse().map((b) => `${b}b ${mean(r.map((x) => x.ptqTestLoss[b])).toFixed(4)} (${(mean(r.map((x) => x.ptqTestLoss[b])) - b32 >= 0 ? '+' : '') + (mean(r.map((x) => x.ptqTestLoss[b])) - b32).toFixed(4)})`).join('   ')); }
  console.log('fixed COMPLEXITY (same complexity_bits as level 3 at 8-bit; params = C/b; model trained at fp then quantised to b; 8-bit = exp1):');
  for (const b of [32, 16, 8, 4]) for (const n of ['attn', 'gru', 'rnn', 'mesh']) { const r = b === 8 ? L3(n) : R('exp4', n, (x) => x.precision === b); if (!r.length) continue;
    console.log(`  ${String(b).padStart(2)}b ${n.padEnd(5)} n=${r.length} params ${r[0].params} bits ${r[0].complexityBits}  fp-test ${mean(r.map((x) => x.ptqTestLoss[32])).toFixed(4)}  quantised-to-${b} test ${ms(r.map((x) => x.ptqTestLoss[b]))}`); }
}

// ---------------------------------------------------------------- main
async function main() {
  if (has('worker')) { const spec = JSON.parse(Buffer.from(opt('worker'), 'base64').toString()); const r = await worker(spec); r.provenance = provenance(); process.stdout.write(JSON.stringify(r) + '\n'); return; }
  const ph = opt('phase', 'report');
  if (ph === 'flops') { UTIL = await loadUtil(); await phaseFlops(); return; }
  UTIL = await loadUtil(); selfcheck(UTIL);
  const art = load();
  if (ph === 'timing') await phaseTiming(art);
  if (ph === 'sizes' || ph === 'all') await phaseSizes(art);
  if (ph === 'lr') await phaseLR(art, [3]);
  if (ph === 'exp1' || ph === 'all') await phaseExp1(art);
  if (ph === 'exp3' || ph === 'all') await phaseExp3(art);
  if (ph === 'exp4' || ph === 'all') await phaseExp4(art);
  if (ph === 'exp5' || ph === 'all') await phaseExp5(art);
  if (ph === 'abl' || ph === 'all') await phaseAbl(art);
  if (ph === 'prune' || ph === 'all') await phasePrune(art);
  save(art);
  if (ph === 'report' || ph === 'all' || /^(exp[1345]|abl|prune|timing)$/.test(ph)) report(art);
  console.error('artifact: ' + file.slice(ROOT.length + 1));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
