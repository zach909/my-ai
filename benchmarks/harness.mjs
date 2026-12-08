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
//   node benchmarks/harness.mjs --phase cap       attention capacity sweep at fixed complexity_bits (shape trade-offs; layered variants after the attention-layers merge)
//   node benchmarks/harness.mjs --phase lrshift   learning-rate-vs-budget check (does the tuned LR still win at other step budgets?)
//   node benchmarks/harness.mjs --phase timing-runs  same serial timing as spec runs through runAll (one at a time, taskset core 0); never part of 'all'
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
import { createLM, seqLoss, applyStep, lrAt, ledgerFeedbackSeq, mulberry32, allocatedBytes } from './lib/tiny-lm.mjs';
import { trainStepFlops, inferFlopsPerByte, inferFlopsAvgWindow, inferStateElems } from './lib/flops.mjs';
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
const LRS = QUICK ? [0.003, 0.01] : [0.002, 0.004, 0.008, 0.016, 0.03];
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
  // PORT OF SynapseGraph (Android, branch claude/youthful-franklin-llrb97, SynapseGraph.kt), fade/delete rule only. SynapseGraph.kt is the
  // owner's pruning mechanism (owner, 2026-12-04); this is a port of its minimal logic onto the mesh, not the Kotlin itself. A "connection" is a source->target block of the mesh.
  // Each step: a connection whose two ends are both active (activity >= HIGH, activity = mean |final state| of the neuron over the last
  // sequence, relative to the busiest neuron of its layer, as SynapseGraph.activity()) is confirmed and left to the optimiser (SynapseGraph strengthens it by Hebb); every other
  // connection loses DECAY of its weight; one whose mean |weight| falls below PRUNE_REL of its initial value is deleted for good
  // (SynapseGraph: PRUNE_BELOW 0.02 / INITIAL_WEIGHT 0.2 = 0.1). Neurons are never deleted. Not ported: hub routing, low-rank
  // compression, growth of new connections (so deletion is permanent here; SynapseGraph can regrow).
  const SG_HIGH = 0.5, SG_DECAY = 0.005, SG_PRUNE_REL = 0.1;
  let sf = null;
  if (pr && pr.mode === 'synapse-fade') {
    const { N, SD } = m.mesh, blk = SD * SD; sf = { N, SD, blk, activity: pr.activity === 'global' ? 'global' : 'layer', alive: new Uint8Array(N * N), init: new Float64Array(N * N), faded: 0, confirmed: 0, deleted: 0, deletedAtStep: [] };
    pmask = new Uint8Array(m.mW.n);
    for (let t = 0; t < N; t++) for (let u = 0; u < N; u++) if (t !== u) { const b = (t * N + u) * blk; let s = 0; for (let i = 0; i < blk; i++) s += Math.abs(m.mW.w[b + i]); sf.alive[t * N + u] = 1; sf.init[t * N + u] = s / blk; pmask.fill(1, b, b + blk); }
    m.maskBlocks = N * (N - 1); m.elemKept = m.maskBlocks * blk;
  }
  const sgStep = (step) => {
    const { N, SD, blk } = sf, K = m.mesh.K, NS = N * SD, T = m.cfg.T, S = m.cache.S, act = new Float64Array(N); let peak = 0;
    for (let n = 0; n < N; n++) { let s = 0; for (let t = 0; t < T; t++) { const o = (t * (K + 1) + K) * NS + n * SD; for (let i = 0; i < SD; i++) s += Math.abs(S[o + i]); } act[n] = s / (T * SD); if (act[n] > peak) peak = act[n]; }
    if (sf.activity === 'global') { if (peak > 0) for (let n = 0; n < N; n++) act[n] /= peak; } // variant, NOT SynapseGraph's rule: relative to the busiest neuron of ALL
    else { // canonical (owner decision 2026-12-04): layer-relative, as SynapseGraph.activity(): inputs (driven neurons) = 1, the rest relative to the busiest of their own layer
      let hp = 0; for (let n = 0; n < N; n++) if (!m.isDriven[n] && act[n] > hp) hp = act[n];
      for (let n = 0; n < N; n++) act[n] = m.isDriven[n] ? 1 : (hp > 0 ? act[n] / hp : 0); }
    let alive = 0;
    for (let t = 0; t < N; t++) for (let u = 0; u < N; u++) { const c = t * N + u; if (!sf.alive[c]) continue;
      if (act[t] >= SG_HIGH && act[u] >= SG_HIGH) sf.confirmed++;
      else { const b = c * blk; for (let i = 0; i < blk; i++) m.mW.w[b + i] *= 1 - SG_DECAY; sf.faded++; }
      const b = c * blk; let s = 0; for (let i = 0; i < blk; i++) s += Math.abs(m.mW.w[b + i]);
      if (s / blk < SG_PRUNE_REL * sf.init[c]) { sf.alive[c] = 0; sf.deleted++; sf.deletedAtStep.push(step); pmask.fill(0, b, b + blk); } else alive++; }
    m.maskBlocks = alive; m.elemKept = alive * blk;
  };
  // PORT of SynapseGraph.kt (Android/app engine, unmerged PR #961), NOT the original: fade / delete / regrow on the mesh's neuron-to-neuron
  // connections (one scalar strength per source->target block; the Kotlin constants are used unchanged). Per training step:
  //   activity of a neuron = mean |final state| over the window, relative to the busiest neuron (Kotlin: relative to the busiest of its layer)
  //   both ends >= HIGH : strength += HEBB*a*b       otherwise : strength *= (1 - DECAY)       strength < PRUNE_BELOW : connection deleted
  //   a deleted pair that is strongly active together FORM_AFTER times (counted within FORM_WINDOW steps) is regrown at INITIAL strength.
  // The block's weights are multiplied by (new strength / old strength), so the gradient-trained weights fade with it (as the Kotlin weights do).
  // NOT ported: the hub compression of a pretrained dense graph (this mesh has no dense pretrained graph), MAX_LEAF_DEGREE, and the
  // excitatory/inhibitory sign rule (a regrown block is a fresh random block). The graph starts dense (the mesh's own wiring).
  const sy = spec.synapse || null; let sg = null;
  const SYN = { HIGH: 0.5, FORM_AFTER: 3, FORM_WINDOW: 200, INITIAL: 0.2, PRUNE_BELOW: 0.02, HEBB: sy ? (sy.hebb ?? 0.05) : 0, DECAY: 0.005, WMAX: 2 };
  if (sy) { const { N } = m.mesh; sg = { w: new Float64Array(N * N), tally: new Int32Array(N * N), last: new Int32Array(N * N), formed: 0, pruned: 0, trace: [], rng: mulberry32(spec.seed * 4241 + 9) };
    for (let i = 0; i < N * N; i++) if (m.mask[i]) sg.w[i] = SYN.INITIAL; }
  const synapseStep = (step) => {
    const { N, SD, K } = m.mesh, NS = N * SD, C = m.cache, W = m.mW, act = new Float64Array(N);
    for (let t = 0; t < T; t++) { const f = C.S.subarray((t * (K + 1) + K) * NS, (t * (K + 1) + K + 1) * NS); for (let n = 0; n < N; n++) for (let i = 0; i < SD; i++) act[n] += Math.abs(f[n * SD + i]); }
    if (sy.norm === 'global') { let peak = 0; for (let n = 0; n < N; n++) peak = Math.max(peak, act[n]); if (peak > 0) for (let n = 0; n < N; n++) act[n] /= peak; }
    else { // 'layer' (default; Kotlin: inputs have activity 1, hubs and outputs are relative to the busiest neuron of THEIR layer): driven neurons = input layer, the rest = one hidden layer
      let peak = 0; for (let n = 0; n < N; n++) if (!m.isDriven[n]) peak = Math.max(peak, act[n]);
      for (let n = 0; n < N; n++) act[n] = m.isDriven[n] ? 1 : (peak > 0 ? act[n] / peak : 0); }
    const scale = Math.sqrt(1 / Math.max(1, N * SD));
    for (let tg = 0; tg < N; tg++) {
      if (m.isDriven[tg]) continue; // a driven neuron never runs its mixing, so its incoming connections do nothing; leave them
      for (let s = 0; s < N; s++) { if (s === tg) continue; const i = tg * N + s, a = act[s], b = act[tg], both = a >= SYN.HIGH && b >= SYN.HIGH, base = i * SD * SD;
        if (m.mask[i]) {
          const w0 = sg.w[i], w1 = both ? Math.min(SYN.WMAX, w0 + SYN.HEBB * a * b) : w0 * (1 - SYN.DECAY);
          if (w1 < SYN.PRUNE_BELOW) { m.mask[i] = 0; sg.w[i] = 0; sg.pruned++; for (let k = 0; k < SD * SD; k++) { W.w[base + k] = 0; W.m[base + k] = 0; W.v[base + k] = 0; } }
          else { sg.w[i] = w1; const r = w1 / w0; if (r !== 1) for (let k = 0; k < SD * SD; k++) W.w[base + k] *= r; }
        } else if (both) {
          if (step - sg.last[i] > SYN.FORM_WINDOW) sg.tally[i] = 0; sg.last[i] = step; sg.tally[i]++;
          if (sg.tally[i] >= SYN.FORM_AFTER) { m.mask[i] = 1; sg.w[i] = SYN.INITIAL; sg.tally[i] = 0; sg.formed++; for (let k = 0; k < SD * SD; k++) { W.w[base + k] = (sg.rng() * 2 - 1) * scale; W.m[base + k] = 0; W.v[base + k] = 0; } }
        }
      }
    }
    if ((step + 1) % 100 === 0) { let kept = 0; for (let i = 0; i < N * N; i++) kept += m.mask[i]; sg.trace.push({ step: step + 1, kept, formed: sg.formed, pruned: sg.pruned }); }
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
    if (sf) sgStep(step);
    if (pmask) applyMask();
    if (sg) synapseStep(step);
    stepNs += process.hrtime.bigint() - ts;
    const dt = process.hrtime.bigint() - ts; stepNs += dt; if (step >= WARM) warmNs += dt;
    const l = ls / (spec.batch * T);
    if (!Number.isFinite(l)) return { ...spec, error: 'non-finite loss at step ' + step };
    if (step >= spec.steps - 50) tail.push(l);
    if (ckpt.has(step + 1)) curve.push({ step: step + 1, trainFlops: flopsPerStep * (step + 1), valLoss: evaluate(m, data.val, 60) });
  }
  const WV = 300, WT = 800; // held-out windows of T bytes (same for every model and level): 51,200 test bytes
  // NEUROCLAW_BENCH_SEAL=1: the test split is not even evaluated except in the final phase, so no round can peek at it
  const sealed = process.env.NEUROCLAW_BENCH_SEAL === '1' && !String(spec.tag).startsWith('final');
  const valLoss = evaluate(m, data.val, WV), testLoss = sealed ? NaN : evaluate(m, data.test, WT);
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
    ...spec, params: m.params.reduce((s, p) => s + (p.name === 'mesh.w' ? (m.mesh.self ? m.mesh.N : m.mesh.N - 1) * m.mesh.N * m.mesh.SD * m.mesh.SD : p.n), 0),
    complexityBits: cx.bits, complexityBitsExcludingFrozenRandom: cxEx.bits, perMechanism: cx.perMechanism, symmetryBitsIgnored: cx.symmetryBitsIgnored,
    valLoss, testLoss, uniLoss, heldOutBytes: ub, effectiveBits: effective_complexity(testLoss, uniLoss, ub), trainLossLast50: tail.reduce((x, y) => x + y, 0) / tail.length,
    msPerStep: Number(stepNs) / 1e6 / spec.steps, warmupSteps: WARM, msPerStepAfterWarmup: Number(warmNs) / 1e6 / Math.max(1, spec.steps - WARM), flopsPerStepEstimated: flopsPerStep, totalTrainFlopsEstimated: flopsPerStep * spec.steps,
    latencyMsPerByte, peakRssMB: process.resourceUsage().maxRSS / 1024, ptqTestLoss: ptq, packedBytes: disk, curve,
    keptConnections: m.elemKept ?? null, keptBlocks: m.maskBlocks ?? null, totalConnections: m.mesh ? m.mesh.N * (m.mesh.N - 1) * m.mesh.SD * m.mesh.SD : null,
    synapseFade: sf ? { faded: sf.faded, confirmed: sf.confirmed, deleted: sf.deleted, deletedAtStep: sf.deletedAtStep } : null, meshWeightDrift: drift, gatedFraction: m.stats && m.stats.ticks ? m.stats.gatedTicks / m.stats.ticks : null,
    keptConnections: m.elemKept ?? null, synapse: sg ? { formed: sg.formed, pruned: sg.pruned, keptBlocks: m.mask.reduce((x, y) => x + y, 0), trace: sg.trace } : null, meshWeightDrift: drift, gatedFraction: m.stats && m.stats.ticks ? m.stats.gatedTicks / m.stats.ticks : null,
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
// a run is 'dirty' if any tracked or new source file outside benchmarks/results differs from the commit it records
function isDirty() { return git('status', '--porcelain', '--untracked-files=normal').split('\n').some((l) => l.trim() && !/benchmarks\/(results\/|REPORT\.md)/.test(l)); }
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
    r.commit = commit; r.dirty = isDirty(); r.finishedAt = new Date().toISOString();
    art.runs = art.runs.filter((x) => key(x) !== key(s)); art.runs.push(r); save(art);
    console.error(`[${++done}/${todo.length}] ${s.tag} ${s.name} seed ${s.seed} lr ${s.lr}: ${r.error ? 'ERROR ' + r.error : (r.testLoss == null || Number.isNaN(r.testLoss) ? 'test sealed' : 'test ' + r.testLoss.toFixed(4)) + ' val ' + r.valLoss.toFixed(4)} (${((Date.now() - t) / 1000).toFixed(0)}s)`); } }));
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
    'vale-uniform': w({ vale: 'uniform' }), 'vale-static-hot5': w({ vale: 'static', valeHot: 5 }),
    'grow-N10': w({ N: m.N + 2 }), 'drive-3': w({ drive: 3 }),
  }; };
/** The hard rematch: the plan's decisive control (mesh vs GRU) at level 4 (about 4x the level-3 size) and 4x the training budget,
 *  with the mesh's best flag setting from the level-3 ablations (MoE off) next to the full mesh. LRs tuned on validation with seed 100;
 *  evaluation seeds are SEEDS. Attention is left out (it lost at level 3 and does not decide anything). */
const HARD_LV = +opt('hard-level', 4), HARD_STEPS = +opt('hard-steps', 6000), HARD_TUNE_STEPS = +opt('hard-tune-steps', 1500);
function hardModels() {
  const mc = LADDER[HARD_LV - 1], s = modelSet(mc, PREC);
  return { mesh: mc, 'mesh-moe-off': ABL(mc)['moe-off'], gru: s.models.gru, rnn: s.models.rnn };
}
async function phaseHard(art) {
  const M = hardModels(), lrs = opt('hard-lrs', '0.002,0.004,0.008,0.016,0.03,0.06').split(',').map(Number), specs = [];
  for (const [n, cfg] of Object.entries(M)) for (const lr of lrs) specs.push(specOf('hardlr', n, cfg, 100, lr, PREC, HARD_TUNE_STEPS, BATCH));
  await runAll(art, specs);
  for (const [n, cfg] of Object.entries(M)) {
    const rs = art.runs.filter((r) => r.tag === 'hardlr' && r.name === n && !r.error && JSON.stringify(r.cfg) === JSON.stringify(cfg)).sort((a, b) => a.valLoss - b.valLoss);
    art.lrChoice[`hard:L${HARD_LV}:${n}:p${PREC}`] = rs[0].lr;
    console.log(`LR hard L${HARD_LV} ${n}: ` + [...rs].sort((a, b) => a.lr - b.lr).map((r) => `${r.lr}->${r.valLoss.toFixed(4)}`).join('  ') + `  chosen ${rs[0].lr}`);
  }
  save(art); specs.length = 0;
  for (const seed of SEEDS) for (const [n, cfg] of Object.entries(M)) specs.push(specOf('hard', n, cfg, seed, art.lrChoice[`hard:L${HARD_LV}:${n}:p${PREC}`], PREC, HARD_STEPS, BATCH));
  await runAll(art, specs);
  reportHard(art);
}
function reportHard(art) {
  const M = hardModels(), R = (n) => art.runs.filter((r) => r.tag === 'hard' && r.name === n && !r.error && JSON.stringify(r.cfg) === JSON.stringify(M[n])).sort((a, b) => a.seed - b.seed);
  console.log(`\n=== HARD REMATCH: level ${HARD_LV}, ${HARD_STEPS} steps, batch ${BATCH}, ${PREC}-bit complexity match — test nats/byte ===`);
  for (const n of Object.keys(M)) { const rs = R(n); if (!rs.length) continue; const x = rs.map((r) => r.testLoss);
    console.log(`${n.padEnd(14)} n=${rs.length}  params ${rs[0].params}  bits ${rs[0].complexityBits}  lr ${rs[0].lr}  test ${mean(x).toFixed(4)} ± ${sd(x).toFixed(4)}  train(last50) ${mean(rs.map((r) => r.trainLossLast50)).toFixed(4)}`); }
  for (const [a, b] of [['mesh', 'gru'], ['mesh-moe-off', 'gru'], ['mesh', 'rnn'], ['mesh-moe-off', 'rnn'], ['gru', 'rnn'], ['mesh-moe-off', 'mesh']]) {
    const A = R(a), B = R(b), seeds = A.map((r) => r.seed).filter((s) => B.some((r) => r.seed === s));
    if (seeds.length < 2) continue; const pa = seeds.map((s) => A.find((r) => r.seed === s)), pb = seeds.map((s) => B.find((r) => r.seed === s));
    const p = paired(pa, pb, (r) => r.testLoss);
    console.log(`  ${a} - ${b}: ${p.mean.toFixed(4)} [${p.ci.map((v) => v.toFixed(4)).join(', ')}] (n=${seeds.length})  ${verdict(p, sd(pa.map((r) => r.testLoss)), sd(pb.map((r) => r.testLoss)))}`);
  }
}
/** Improvement rounds (BRUTAL.md): opt-in mesh flags screened on the VALIDATION split only (tuning seed 100, LR grid per arm),
 *  each against a GRU matched to that arm's own complexity_bits. The test split is never read to choose anything here. */
const ROUNDS = {
  1: (mc) => { const b = ABL(mc)['moe-off'], w = (x) => ({ ...b, mesh: { ...b.mesh, ...x } });
    return { base: b, concat: w({ readout: 'concat' }), gate: w({ gate: true }), 'inject-all': w({ inject: 'all' }), 'concat+gate+inject': w({ readout: 'concat', gate: true, inject: 'all' }) }; },
  // round 2: inject-all was the only clear gain in round 1; add the gate and self blocks on top of it (2 tuning seeds to cut noise)
  2: (mc) => { const b = ABL(mc)['moe-off'], w = (x) => ({ ...b, mesh: { ...b.mesh, ...x } });
    return { ia: w({ inject: 'all' }), 'ia+gate': w({ inject: 'all', gate: true }), 'ia+self': w({ inject: 'all', self: true }), 'ia+gate+self': w({ inject: 'all', gate: true, self: true }), self: w({ self: true }) }; },
  // round 3: on top of inject-all: every neuron to the output, a gate that starts open to memory, fewer or more settle ticks
  3: (mc) => { const b = ABL(mc)['moe-off'], w = (x) => ({ ...b, mesh: { ...b.mesh, inject: 'all', ...x } });
    return { ia: w({}), 'ia+concat': w({ readout: 'concat' }), 'ia+gate0.8': w({ gate: true, gateInit: 0.8 }), 'ia+K1': w({ K: 1 }), 'ia+K3': w({ K: 3 }) }; },
  // round 4: per-element gates (one per state value, like a GRU's update gate), from the input only or also from the neuron's own state
  4: (mc) => { const b = ABL(mc)['moe-off'], w = (x) => ({ ...b, mesh: { ...b.mesh, inject: 'all', ...x } });
    return { ia: w({}), 'ia+ugate': w({ gate: 'unit' }), 'ia+sgate': w({ gate: 'unit-state' }), 'ia+sgate0.5': w({ gate: 'unit-state', gateInit: 0.5 }), 'ia+sgate0.5+self': w({ gate: 'unit-state', gateInit: 0.5, self: true }) }; },
  // round 5 (4 tuning seeds): the best of round 4 (S = inject all + state gate from 0.5 + self blocks) without the fixed vale
  // (vale also scales each neuron's learning rate: 0.1 for the hot neuron) and without the overwritten driven neuron
  5: (mc) => { const b = ABL(mc)['moe-off'], S = { inject: 'all', gate: 'unit-state', gateInit: 0.5, self: true }, w = (x) => ({ ...b, mesh: { ...b.mesh, ...x } });
    return { ia: w({ inject: 'all' }), S: w(S), 'S+vale-off': w({ ...S, vale: 'off' }), 'S+drive0': w({ ...S, drive: 0 }), 'S+vale-off+drive0': w({ ...S, vale: 'off', drive: 0 }) }; },
  // round 6 (4 tuning seeds): shape of S at about the same budget: fewer wide neurons, more narrow ones, one settle tick
  6: (mc) => { const S = { inject: 'all', gate: 'unit-state', gateInit: 0.5, self: true, moe: false }, f = (N, SD, x = {}) => meshCfg(mc.d, N, SD, mc.hidden, { ...S, ...x });
    return { S: f(mc.mesh.N, mc.mesh.SD), 'S+K1': f(mc.mesh.N, mc.mesh.SD, { K: 1 }), 'S-N4-SD16': f(4, 16), 'S-N16-SD4': f(16, 4), 'S-N12-SD6': f(12, 6) }; },
  // round 7 (fresh split v2, test sealed): S with all neurons read out, without the input flag dimension, and S shapes that move
  // budget from the embedding/MLP into the mesh (smaller d, wider state)
  7: (mc) => { const S = { inject: 'all', gate: 'unit-state', gateInit: 0.5, self: true, moe: false }, f = (d, N, SD, h, x = {}) => meshCfg(d, N, SD, h, { ...S, ...x });
    return { S: f(32, 8, 8, 128), 'S+concat': f(32, 8, 8, 128, { readout: 'concat' }), 'S+noflag': f(32, 8, 8, 128, { flag: false }), 'S-d28-SD9': f(28, 8, 9, 112), 'S-d24-SD10': f(24, 8, 10, 96) }; },
    // Round 8: base = S+noflag (best of round 7). Opt-in GRU-style reset gate on what each neuron sends (rgate).
    8: (mc) => { const S = { inject: 'all', gate: 'unit-state', gateInit: 0.5, self: true, moe: false, flag: false }, f = (d, N, SD, h, x = {}) => meshCfg(d, N, SD, h, { ...S, ...x });
      return { SN: f(32, 8, 8, 128), 'SN+rgate': f(32, 8, 8, 128, { rgate: true }), 'SN+rgate-SD7': f(32, 8, 7, 128, { rgate: true }), 'SN+rgate-N7': f(32, 7, 8, 128, { rgate: true }) }; },
    // Round 9 (structural): the mesh reads the byte through SD = 8 tanh values and is read out through the SD-value mean; the GRU sees and
    // exposes its whole state. `wide`: every neuron reads the full embedding through its own d x SD map; concat: every neuron reaches the output.
    9: (mc) => { const S = { inject: 'all', gate: 'unit-state', gateInit: 0.5, self: true, moe: false, flag: false }, f = (d, N, SD, h, x = {}) => meshCfg(d, N, SD, h, { ...S, ...x });
      return { 'SN+wide': f(32, 8, 8, 128, { wide: true }), 'SN+wide-noall': f(32, 8, 8, 128, { wide: true, inject: 'drive' }), 'SN+rgate+wide': f(32, 8, 8, 128, { rgate: true, wide: true }),
        'SN+rgate+wide+concat': f(32, 8, 8, 128, { rgate: true, wide: true, readout: 'concat' }) }; },
    // Round 10 (mesh-only lever): sparse wiring. A mesh can drop source->target blocks (density, a random mask fixed per seed whose
    // choice is charged log2 C(P,k) bits) and spend the saving on more neurons, so the state grows while the mixing weights do not.
    // A GRU's recurrent matrix is dense by construction. Base B = SN + reset gate. Also one tick per byte, and B with every neuron read out.
    10: (mc) => { const S = { inject: 'all', gate: 'unit-state', gateInit: 0.5, self: true, moe: false, flag: false, rgate: true }, f = (d, N, SD, h, x = {}) => meshCfg(d, N, SD, h, { ...S, ...x });
      return { 'B+concat': f(32, 8, 8, 128, { readout: 'concat' }), 'B-K1': f(32, 8, 8, 128, { K: 1 }), 'B-N12-dens45': f(32, 12, 8, 128, { density: 0.45, maskExact: true }),
        'B-N16-dens25': f(32, 16, 8, 128, { density: 0.25, maskExact: true }), 'B-N16-dens25+concat': f(32, 16, 8, 128, { density: 0.25, maskExact: true, readout: 'concat' }) }; },
    // Round 11: build on one tick per byte (round 10's best). The freed compute goes to wider neurons; also K1 with wide input + all-neuron
    // readout (round 9's best combination at two ticks), and K1 without the self blocks.
    11: (mc) => { const S = { inject: 'all', gate: 'unit-state', gateInit: 0.5, self: true, moe: false, flag: false, rgate: true, K: 1 }, f = (d, N, SD, h, x = {}) => meshCfg(d, N, SD, h, { ...S, ...x });
      return { 'B1': f(32, 8, 8, 128), 'B1+wide+concat': f(32, 8, 8, 128, { wide: true, readout: 'concat' }), 'B1-SD10-N6': f(32, 6, 10, 128),
        'B1-noself': f(32, 8, 8, 128, { self: false }), 'B1-d28': f(28, 8, 8, 112) }; },
    // Round 12: the mesh's gates read only the neuron's own state; a GRU's gates read the whole hidden state. gateAll lets the state gate
    // and the reset gate read every neuron. C = B1 + wide + concat (round 11's best), rerun here as the control.
    12: (mc) => { const S = { inject: 'all', gate: 'unit-state', gateInit: 0.5, self: true, moe: false, flag: false, rgate: true, K: 1 }, f = (d, N, SD, h, x = {}) => meshCfg(d, N, SD, h, { ...S, ...x });
      return { C: f(32, 8, 8, 128, { wide: true, readout: 'concat' }), 'C+gateAll': f(32, 8, 8, 128, { wide: true, readout: 'concat', gateAll: true }),
        'B1+gateAll': f(32, 8, 8, 128, { gateAll: true }), 'C+gateAll-noself': f(32, 8, 8, 128, { wide: true, readout: 'concat', gateAll: true, self: false }) }; },
    // Round 13: gateAll pays for itself only if the parameters it adds come from somewhere else. Trim C + gateAll back toward 30k:
    // no inject-all (wide input already feeds every neuron), no self blocks, fewer state values, a smaller embedding.
    13: (mc) => { const S = { gate: 'unit-state', gateInit: 0.5, moe: false, flag: false, rgate: true, K: 1, wide: true, readout: 'concat', gateAll: true }, f = (d, N, SD, h, x = {}) => meshCfg(d, N, SD, h, { ...S, ...x });
      return { 'G-noall': f(32, 8, 8, 128, { inject: 'drive', self: true }), 'G-noall-noself': f(32, 8, 8, 128, { inject: 'drive', self: false }),
        'G-SD7': f(32, 8, 7, 128, { inject: 'all', self: true }), 'G-d28': f(28, 8, 8, 112, { inject: 'all', self: true }), 'G-N7-noall': f(32, 7, 8, 128, { inject: 'drive', self: true }) }; },
    // Round 14: GRU frontier. Matched GRUs of nearly equal size differ by up to 0.08 on validation, so a mesh can look like a winner just
    // by landing next to a weak GRU shape. Train 11 more GRU shapes from 30k to 37k parameters; the envelope column then compares every
    // mesh with the best GRU at or below its size. The mesh arms are the round 13 meshes again (stored, deterministic, not retrained).
    14: (mc) => { const S = { gate: 'unit-state', gateInit: 0.5, moe: false, flag: false, rgate: true, K: 1, wide: true, readout: 'concat', gateAll: true }, f = (d, N, SD, h, x = {}) => meshCfg(d, N, SD, h, { ...S, ...x });
      const g0 = modelSet(f(32, 8, 8, 128, { inject: 'drive', self: true }), PREC).models.gru, G = (d, hidden, gruH) => ({ ...g0, d, hidden, gruH });
      const out = {}; for (const [d, h, H] of [[32, 96, 48], [32, 64, 56], [36, 108, 44], [32, 128, 48], [40, 80, 44], [28, 112, 60], [32, 96, 56], [36, 144, 44], [32, 128, 56], [36, 144, 48], [32, 128, 60]]) out[`gru${d}-${h}-${H}`] = G(d, h, H);
      return out; },
    // Round 15: the mesh's gates read the 8-value injection, a GRU's gates read the full input. gateWide adds a d x (N*SD) map from the
    // byte embedding to each gate. G0 = round 13's G without inject-all and self blocks (36,128 params, val 2.0258). Three arms shrink
    // G0 + gateWide back to G0's size; five more GRU shapes (38k-41k) extend the frontier past the largest arm.
    15: (mc) => { const S = { gate: 'unit-state', gateInit: 0.5, moe: false, flag: false, rgate: true, K: 1, wide: true, readout: 'concat', gateAll: true, inject: 'drive', self: false, gateWide: true }, f = (d, N, SD, h, x = {}) => meshCfg(d, N, SD, h, { ...S, ...x });
      const g0 = modelSet(f(32, 8, 8, 128), PREC).models.gru, G = (d, hidden, gruH) => ({ ...g0, d, hidden, gruH });
      const out = { 'G0+gw': f(32, 8, 8, 128), 'G0+gw-d28': f(28, 8, 8, 112), 'G0+gw-SD7': f(32, 8, 7, 128), 'G0+gw-N7': f(32, 7, 8, 128) };
      for (const [d, h, H] of [[36, 144, 52], [40, 80, 56], [32, 128, 64], [36, 144, 56], [40, 160, 48]]) out[`gru${d}-${h}-${H}`] = G(d, h, H);
      return out; },
    // Round 16: with wide input every neuron already reads the byte, so the driven neuron (its state overwritten by the input each byte)
    // only spends 1 of 8 neurons on a copy of the input. drive 0 frees it for memory. Also gates that start more closed to change (0.7).
    16: (mc) => { const S = { gate: 'unit-state', gateInit: 0.5, moe: false, flag: false, rgate: true, K: 1, wide: true, readout: 'concat', gateAll: true, inject: 'drive', self: false, gateWide: true }, f = (d, N, SD, h, x = {}) => meshCfg(d, N, SD, h, { ...S, ...x });
      return { 'G1-drive0': f(32, 8, 8, 128, { drive: 0 }), 'G1-drive0-SD7': f(32, 8, 7, 128, { drive: 0 }), 'G1-gi0.7': f(32, 8, 8, 128, { gateInit: 0.7 }), 'G1-drive0-gi0.7': f(32, 8, 8, 128, { drive: 0, gateInit: 0.7 }) }; },
    // Round 17: build on D = G1 with no driven neuron (round 16's best, 1.9661). Which parts still pay: gateWide, the reset gate; and
    // do self blocks, inject-all, 9 neurons or 9 state values help? Five more GRU shapes (41k-46k) extend the frontier past the largest arm.
    17: (mc) => { const S = { gate: 'unit-state', gateInit: 0.5, moe: false, flag: false, rgate: true, K: 1, wide: true, readout: 'concat', gateAll: true, inject: 'drive', self: false, gateWide: true, drive: 0 }, f = (d, N, SD, h, x = {}) => meshCfg(d, N, SD, h, { ...S, ...x });
      const g0 = modelSet(f(32, 8, 8, 128), PREC).models.gru, G = (d, hidden, gruH) => ({ ...g0, d, hidden, gruH });
      const out = { 'D-nogw': f(32, 8, 8, 128, { gateWide: false }), 'D-norgate': f(32, 8, 8, 128, { rgate: false }), 'D+self': f(32, 8, 8, 128, { self: true }),
        'D+injall': f(32, 8, 8, 128, { inject: 'all' }), 'D-N9': f(32, 9, 8, 128), 'D-SD9': f(32, 8, 9, 128) };
      for (const [d, h, H] of [[32, 128, 68], [36, 144, 60], [32, 128, 72], [36, 144, 64], [40, 160, 56]]) out[`gru${d}-${h}-${H}`] = G(d, h, H);
      return out; },
    // Round 18: ticks are the one thing a mesh can add without parameters. One tick per byte won in round 10, but that mesh still had the
    // driven neuron and own-state gates. D (no driven neuron, gates reading every neuron) gets 2 and 3 ticks per byte, same parameters,
    // 2-3x the mesh compute (complexity_bits matches the GRU; compute does not, and BRUTAL.md says so).
    18: (mc) => { const S = { gate: 'unit-state', gateInit: 0.5, moe: false, flag: false, rgate: true, K: 1, wide: true, readout: 'concat', gateAll: true, inject: 'drive', self: false, gateWide: true, drive: 0 }, f = (d, N, SD, h, x = {}) => meshCfg(d, N, SD, h, { ...S, ...x });
      return { 'D-K2': f(32, 8, 8, 128, { K: 2 }), 'D-K3': f(32, 8, 8, 128, { K: 3 }), 'D-nogw-K2': f(32, 8, 8, 128, { K: 2, gateWide: false }) }; },
    // Round 19 (precision check, run with --tune-seeds 104-111 and each arm's chosen LR): is D's +0.019 gap to the nearest GRUs real?
    // D and the two best GRUs at or below its size, 8 fresh seeds each, compared per seed.
    19: (mc) => { const S = { gate: 'unit-state', gateInit: 0.5, moe: false, flag: false, rgate: true, K: 1, wide: true, readout: 'concat', gateAll: true, inject: 'drive', self: false, gateWide: true, drive: 0 }, f = (d, N, SD, h, x = {}) => meshCfg(d, N, SD, h, { ...S, ...x });
      const g0 = modelSet(f(32, 8, 8, 128), PREC).models.gru, G = (d, hidden, gruH) => ({ ...g0, d, hidden, gruH });
      return { D: f(32, 8, 8, 128), 'gru32-128-64': G(32, 128, 64), 'gru36-144-48': G(36, 144, 48) }; },
    // Round 20: initialisation. The mesh's mixing weights start at about 1/3 of a GRU's typical scale (weightScale 1/sqrt(N*SD), then the
    // sum is divided by sqrt(N)), and its reset gate starts at 0.88 open where a GRU's starts at 0.5. wScale and rgInit change only the start.
    20: (mc) => { const S = { gate: 'unit-state', gateInit: 0.5, moe: false, flag: false, rgate: true, K: 1, wide: true, readout: 'concat', gateAll: true, inject: 'drive', self: false, gateWide: true, drive: 0 }, f = (d, N, SD, h, x = {}) => meshCfg(d, N, SD, h, { ...S, ...x });
      return { 'D-w2.8': f(32, 8, 8, 128, { wScale: 2.83 }), 'D-rg0': f(32, 8, 8, 128, { rgInit: 0 }), 'D-w2.8-rg0': f(32, 8, 8, 128, { wScale: 2.83, rgInit: 0 }), 'D-w1.7': f(32, 8, 8, 128, { wScale: 1.7 }) }; },
};
const TUNE_SEEDS = opt('tune-seeds', '100').split(',').map(Number);
function roundArms() {
  const r = +opt('round', 1), lv = +opt('improve-level', 3), mc = LADDER[lv - 1], meshArms = ROUNDS[r](mc), arms = {};
  const gname = {}; // GRUs with the same shape are trained once and shared between arms
  for (const [n, cfg] of Object.entries(meshArms)) { if (cfg.mix === 'gru') { arms[`gru:d${cfg.d}h${cfg.hidden}H${cfg.gruH}`] = cfg; continue; } // extra GRU shapes (envelope only)
    arms['mesh:' + n] = cfg; const g = modelSet(cfg, PREC).models.gru, gn = r >= 3 ? `gru:d${g.d}h${g.hidden}H${g.gruH}` : 'gru@' + n; arms[gn] = g; gname[n] = gn; }
  return { r, lv, arms, gname, meshNames: Object.keys(meshArms).filter((n) => meshArms[n].mix !== 'gru') };
}
async function phaseImprove(art) {
  const { r, arms } = roundArms(), specs = [];
  const mLR = opt('mesh-lrs', '0.008,0.016,0.03').split(',').map(Number), gLR = opt('gru-lrs', '0.004,0.008,0.016').split(',').map(Number);
  for (const [n, cfg] of Object.entries(arms)) for (const lr of n.startsWith('gru') ? gLR : mLR) for (const sd of TUNE_SEEDS) specs.push(specOf('improve' + r, n, cfg, sd, lr, PREC, STEPS, BATCH));
  await runAll(art, specs);
  reportImprove(art);
}
function reportImprove(art) {
  const { r, lv, arms, gname, meshNames } = roundArms();
  const best = (n) => { // per LR, mean validation loss over the tuning seeds present; best LR wins
    const rs = art.runs.filter((x) => x.tag === 'improve' + r && x.name === n && !x.error && JSON.stringify(x.cfg) === JSON.stringify(arms[n]));
    const by = new Map(); for (const x of rs) { if (!by.has(x.lr)) by.set(x.lr, []); by.get(x.lr).push(x); }
    let out = null; for (const [lr, xs] of by) { const v = mean(xs.map((x) => x.valLoss)); if (!out || v < out.valLoss) out = { ...xs[0], lr, valLoss: v, nSeeds: xs.length }; }
    return out; };
  console.log(`\n=== IMPROVEMENT ROUND ${r}: level ${lv}, ${STEPS} steps, VALIDATION loss (mean over tuning seeds ${TUNE_SEEDS.join(',')}, best LR per arm); test split not used ===`);
  // Envelope (BRUTAL.md, rounds 7-8 caveat): the best GRU of ANY shape trained in rounds 7+ on this file with the same settings, at or below the arm's bits.
  const gAll = []; for (let rr = 7; rr <= 99; rr++) { for (const x of art.runs) if (x.tag === 'improve' + rr && x.name.startsWith('gru:') && !x.error) gAll.push(x); }
  const gBest = new Map(); for (const x of gAll) { const k = x.name + '@' + x.lr; if (!gBest.has(k)) gBest.set(k, []); gBest.get(k).push(x); }
  const env = (bits) => { let o = null; for (const xs of gBest.values()) { if (xs.length < TUNE_SEEDS.length || xs[0].complexityBits > bits) continue; const v = mean(xs.map((x) => x.valLoss)); if (!o || v < o.v) o = { v, n: xs[0].name, p: xs[0].params }; } return o; };
  for (const n of meshNames) { const a = best('mesh:' + n), g = best(gname[n]); if (!a || !g) continue; const e = r >= 7 ? env(a.complexityBits) : null;
    console.log(`${n.padEnd(20)} mesh val ${a.valLoss.toFixed(4)} (lr ${a.lr}, ${a.params} params, ${a.complexityBits} bits) | matched GRU val ${g.valLoss.toFixed(4)} (lr ${g.lr}, ${g.params} params) | mesh - GRU ${(a.valLoss - g.valLoss >= 0 ? '+' : '')}${(a.valLoss - g.valLoss).toFixed(4)}`);
    if (e) console.log(`${''.padEnd(20)} best GRU at or below these bits: ${e.n} (${e.p} params) val ${e.v.toFixed(4)} | mesh - best GRU ${(a.valLoss - e.v >= 0 ? '+' : '')}${(a.valLoss - e.v).toFixed(4)}`); }
}
/** The final sealed test (BRUTAL.md): the improved mesh chosen on validation, at the brutal settings (level-4 width, HARD_STEPS, 5 seeds),
 *  against a GRU matched to ITS complexity_bits, both re-tuned on validation with seed 100. Run once. */
function finalModels() {
  const mc = LADDER[HARD_LV - 1], fl = JSON.parse(opt('final-flags', '{"inject":"all","gate":"unit-state","gateInit":0.5,"self":true,"moe":false}'));
  const N = +opt('final-N', mc.mesh.N), SD = +opt('final-SD', mc.mesh.SD), mesh = meshCfg(mc.d, N, SD, mc.hidden, fl);
  return { 'mesh-final': mesh, 'gru-final': modelSet(mesh, PREC).models.gru };
}
async function phaseFinal(art) {
  const M = finalModels(), specs = [], grids = { 'mesh-final': opt('final-mesh-lrs', '0.008,0.016,0.03'), 'gru-final': opt('final-gru-lrs', '0.002,0.004,0.008') };
  for (const [n, cfg] of Object.entries(M)) for (const lr of grids[n].split(',').map(Number)) specs.push(specOf('finallr', n, cfg, 100, lr, PREC, HARD_TUNE_STEPS, BATCH));
  await runAll(art, specs);
  for (const [n, cfg] of Object.entries(M)) {
    const rs = art.runs.filter((r) => r.tag === 'finallr' && r.name === n && !r.error && JSON.stringify(r.cfg) === JSON.stringify(cfg)).sort((a, b) => a.valLoss - b.valLoss);
    art.lrChoice[`final:${n}`] = rs[0].lr;
    console.log(`LR final ${n}: ` + [...rs].sort((a, b) => a.lr - b.lr).map((r) => `${r.lr}->${r.valLoss.toFixed(4)}`).join('  ') + `  chosen ${rs[0].lr}`);
  }
  save(art); specs.length = 0;
  for (const seed of SEEDS) for (const [n, cfg] of Object.entries(M)) specs.push(specOf('final', n, cfg, seed, art.lrChoice[`final:${n}`], PREC, HARD_STEPS, BATCH));
  await runAll(art, specs);
  reportFinal(art);
}
function reportFinal(art) {
  const M = finalModels(), R = (n) => art.runs.filter((r) => r.tag === 'final' && r.name === n && !r.error && JSON.stringify(r.cfg) === JSON.stringify(M[n])).sort((a, b) => a.seed - b.seed);
  console.log(`\n=== FINAL SEALED TEST: level-${HARD_LV} width, ${HARD_STEPS} steps — test nats/byte ===`);
  for (const n of Object.keys(M)) { const rs = R(n); if (!rs.length) continue; const x = rs.map((r) => r.testLoss);
    console.log(`${n.padEnd(12)} n=${rs.length}  params ${rs[0].params}  bits ${rs[0].complexityBits}  lr ${rs[0].lr}  test ${mean(x).toFixed(4)} ± ${sd(x).toFixed(4)}  val ${mean(rs.map((r) => r.valLoss)).toFixed(4)}`); }
  const A = R('mesh-final'), B = R('gru-final'); if (A.length > 1 && B.length > 1) { const p = paired(A, B, (r) => r.testLoss);
    console.log(`  mesh-final - gru-final: ${p.mean.toFixed(4)} [${p.ci.map((v) => v.toFixed(4)).join(', ')}] (n=${p.n})  ${verdict(p, sd(A.map((r) => r.testLoss)), sd(B.map((r) => r.testLoss)))}`); }
}
async function phaseAbl(art) {
  const lr = lrFor(art, 'L3:mesh:p' + PREC), specs = [];
  for (const seed of SEEDS) for (const [n, cfg] of Object.entries(ABL(MESH_L3))) specs.push(specOf('abl', n, cfg, seed, lr, PREC));
  await runAll(art, specs);
}
const SG = 'synapse-fade'; // arm name of the SynapseGraph port (see the worker): the owner's mechanism, ported; layer-relative activity like the Kotlin
const SGG = 'synapse-fade-global'; // variant, NOT SynapseGraph's rule: activity relative to the global peak. Runs stored before 2026-12-04 named 'synapse-fade' used this rule.
async function phasePrune(art) {
  const lr = lrFor(art, 'L3:mesh:p' + PREC), specs = [];
  for (const seed of SEEDS) {
    specs.push(specOf('prune', 'dense', MESH_L3, seed, lr, PREC));
    for (const keep of [0.3, 0.1]) for (const mode of ['magnitude', 'random-at', 'random-init'])
      specs.push({ ...specOf('prune', `${mode}@${keep}`, MESH_L3, seed, lr, PREC), prune: { mode, keep, at: 0.5 } });
    specs.push({ ...specOf('prune', SG, MESH_L3, seed, lr, PREC), prune: { mode: 'synapse-fade', activity: 'layer' } });
    specs.push({ ...specOf('prune', SGG, MESH_L3, seed, lr, PREC), prune: { mode: 'synapse-fade', activity: 'global' } });
    specs.push({ ...specOf('prune', 'port-synapse', MESH_L3, seed, lr, PREC), synapse: {} });                    // PORT of SynapseGraph.kt, constants unchanged
    specs.push({ ...specOf('prune', 'port-synapse-nohebb', MESH_L3, seed, lr, PREC), synapse: { hebb: 0 } });
    specs.push({ ...specOf('prune', 'port-synapse-globalpeak', MESH_L3, seed, lr, PREC), synapse: { norm: 'global' } }); // activity relative to the single busiest neuron (the driven one): literal, and it empties the mesh   // same port with the Hebbian strengthening off (fade/delete/regrow only)
  }
  await runAll(art, specs);
  // equal-count controls: once the SynapseGraph port has run, magnitude and random sparsity keep EXACTLY the number of weights it ended with, per seed
  const eq = [];
  for (const seed of SEEDS) { const sgr = art.runs.find((r) => r.tag === 'prune' && r.name === SG && r.seed === seed && !r.error); if (!sgr) continue;
    for (const mode of ['magnitude', 'random-at', 'random-init']) eq.push({ ...specOf('prune', `${mode}@sg`, MESH_L3, seed, lr, PREC), prune: { mode, keepCount: sgr.keptConnections, at: 0.5 } }); }
  await runAll(art, eq);
  // equal-final-connection-count proxies for the port arms: same kept blocks as that seed's port run, chosen by magnitude / at random after half the steps
  const N = MESH_L3.mesh.N, specs2 = [];
  for (const arm of ['port-synapse', 'port-synapse-nohebb', 'port-synapse-globalpeak']) for (const seed of SEEDS) {
    const r = art.runs.find((x) => x.tag === 'prune' && x.name === arm && x.seed === seed && !x.error); if (!r || !r.synapse) continue;
    const keep = r.synapse.keptBlocks / (N * (N - 1));
    for (const mode of ['magnitude', 'random-at']) specs2.push({ ...specOf('prune', `${mode}@=${arm}`, MESH_L3, seed, lr, PREC), prune: { mode, keep, at: 0.5 } });
  }
  await runAll(art, specs2);
}

// ---------------------------------------------------------------- capacity-fair attention, LR-shift check, serial timing
const gridNeighbours = (lr) => { const i = LRS.indexOf(lr); const j = i < 0 ? 1 : i; return LRS.slice(Math.max(0, j - 1), Math.min(LRS.length, j + 2)); };
/** Attention at a given width and head count, hidden size solved so complexity_bits matches the mesh (heads add no parameters, so width is what trades capacity). */
function attnVariant(d, heads, bits, precision, layers = 1) {
  const { V, T } = BASE, others = V * d + T * d + 7 * d + 4 * d * d + (layers - 1) * (4 * d * d + 5 * d), hidden = Math.round((bits / precision - others) / ((2 * d + 1) * layers) / 4) * 4;
  return hidden < 4 ? null : { ...BASE, d, hidden, heads, mix: 'attn', ...(layers > 1 ? { layers } : {}) };
}
// [width d, heads, layers]; layers > 1 = stacked full pre-LN attention blocks (lib/tiny-lm.mjs `layers`, gradient-checked in attn-layers.test.mjs)
const CAP_VARIANTS = { 'attn-d32-h1': [32, 1], 'attn-d32-h2': [32, 2], 'attn-d32-h8': [32, 8], 'attn-d24-h4': [24, 4], 'attn-d40-h4': [40, 4], 'attn-d16-h2': [16, 2],
  'attn-d32-L2-h4': [32, 4, 2], 'attn-d24-L2-h4': [24, 4, 2], 'attn-d24-L3-h4': [24, 4, 3], 'attn-d16-L4-h2': [16, 2, 4] };
async function phaseCap(art) {
  const bits = bitsOf(MESH_L3, PREC, UTIL), cfgs = {};
  for (const [n, [d, h, L]] of Object.entries(CAP_VARIANTS)) { const c = attnVariant(d, h, bits, PREC, L); if (c) cfgs[n] = c; }
  art.capSizes = Object.fromEntries(Object.entries(cfgs).map(([n, c]) => [n, { cfg: c, bits: bitsOf(c, PREC, UTIL) }]));
  const grid = gridNeighbours(lrFor(art, 'L3:attn:p' + PREC)), lrSpecs = [];
  for (const [n, c] of Object.entries(cfgs)) for (const lr of grid) lrSpecs.push(specOf('lrcap', n, c, 100, lr, PREC));
  await runAll(art, lrSpecs);
  for (const [n, c] of Object.entries(cfgs)) { const rs = art.runs.filter((r) => r.tag === 'lrcap' && r.name === n && !r.error && JSON.stringify(r.cfg) === JSON.stringify(c)).sort((a, b) => a.valLoss - b.valLoss); art.lrChoice['cap:' + n] = rs[0]?.lr ?? lrFor(art, 'L3:attn:p' + PREC); }
  save(art);
  const specs = []; for (const seed of SEEDS) for (const [n, c] of Object.entries(cfgs)) specs.push(specOf('cap', n, c, seed, art.lrChoice['cap:' + n], PREC));
  await runAll(art, specs);
}
/** Does the best learning rate move with the step budget? Same seed (100), same grid, validation split. */
async function phaseLRShift(art) {
  const s = modelSet(MESH_L3, PREC), specs = [], long = QUICK ? 60 : 3000;
  for (const [n, cfg] of Object.entries(s.models)) {
    for (const steps of (QUICK ? [20, 40] : [150, 500])) for (const lr of LRS) specs.push(specOf('lrs', n, cfg, 100, lr, PREC, steps, BATCH));
    for (const lr of gridNeighbours(lrFor(art, `L3:${n}:p${PREC}`))) specs.push(specOf('lrs', n, cfg, 100, lr, PREC, long, BATCH));
  }
  await runAll(art, specs);
}

// Serial single-core timing: one model at a time, pinned to one core, JIT warm-up excluded, repeated; refuses to run if the machine is not idle.
const analyticCfg = (c) => ({ fam: c.mix, d: c.d, hidden: c.hidden, T: c.T, L: c.layers ?? 1, heads: c.heads, V: c.V, H: c.mix === 'gru' ? c.gruH : c.rnnH, mesh: c.mesh });
async function timingWorker(spec) {
  const util = await loadUtil(), data = loadData();
  if (global.gc) global.gc();
  const rss0 = process.memoryUsage().rss;
  const m = createLM(spec.cfg, spec.seed, util), T = m.cfg.T, rng = mulberry32(spec.seed * 15485863 + 7), toks = new Uint8Array(T), tg = new Uint8Array(T), gs = 1 / (spec.batch * T);
  const oneStep = (step) => { for (let b = 0; b < spec.batch; b++) { const s0 = Math.floor(rng() * (data.train.length - T - 1)); for (let t = 0; t < T; t++) { toks[t] = data.train[s0 + t]; tg[t] = data.train[s0 + t + 1]; }
    seqLoss(m, toks, tg, gs, false); if (m.ledger) ledgerFeedbackSeq(m, T); } applyStep(m, lrAt(step, 1000, spec.lr), step); };
  for (let i = 0; i < spec.warm; i++) oneStep(i);                                   // JIT warm-up: not timed
  const trainMs = [];
  for (let r = 0; r < spec.reps; r++) { if (global.gc) global.gc(); const t0 = process.hrtime.bigint(); for (let k = 0; k < spec.steps; k++) oneStep(spec.warm + r * spec.steps + k); trainMs.push(Number(process.hrtime.bigint() - t0) / 1e6 / spec.steps); }
  const a = new Uint8Array(T), b = new Uint8Array(T), win = (k) => { for (let t = 0; t < T; t++) { a[t] = data.test[k * 97 + t]; b[t] = data.test[k * 97 + t + 1]; } seqLoss(m, a, b, 0); };
  for (let k = 0; k < 15; k++) win(k);                                              // inference warm-up
  const inferMs = [];
  for (let r = 0; r < spec.reps; r++) { if (global.gc) global.gc(); const t0 = process.hrtime.bigint(); for (let k = 0; k < 40; k++) win(k); inferMs.push(Number(process.hrtime.bigint() - t0) / 1e6 / (40 * T)); }
  const kept = m.mask ? m.mask.reduce((x, y) => x + y, 0) : null, fc = analyticCfg(spec.cfg), o = { meanSources: kept === null ? undefined : kept / spec.cfg.mesh.N, paramCounts: m.params.map((p) => ({ n: p.n, decay: p.decay, plast: !!p.plast, frozen: !!p.frozen })) };
  const tf = trainStepFlops(fc, spec.batch, o), st = inferStateElems(fc), al = allocatedBytes(m);
  const weightsElems = m.params.reduce((s, p) => s + (p.name === 'mesh.w' ? m.mesh.N * (m.mesh.N - 1) * m.mesh.SD * m.mesh.SD : p.n), 0);
  return { ...spec, trainMsPerStep: trainMs, inferMsPerByte: inferMs, trainFlopsPerStepAnalytic: tf.total, trainFlopsParts: { mixer: tf.mixer * spec.batch, ledger: tf.ledger * spec.batch, optimiser: tf.optimiser, perSeq: tf.perSeq },
    inferFlopsPerByteWindowAvg: inferFlopsAvgWindow(fc, o), inferFlopsPerByteSteady: inferFlopsPerByte(fc, T, o), persistentStateBytesF32: st.persist * 4, fixedStateBytesF32: st.fixed * 4, scratchBytesF32: st.scratch * 4,
    weightBytesAtPrecision: weightsElems * spec.precision / 8, params: weightsElems, allocated: al, rssBaselineMB: rss0 / 1048576, peakRssMB: process.resourceUsage().maxRSS / 1024, pid: process.pid, cpuAffinity: process.env.TIMING_CORE ?? null };
}
function cpuBusyFraction(ms = 3000) {
  const rd = () => { const l = readFileSync('/proc/stat', 'utf8').split('\n')[0].split(/\s+/).slice(1).map(Number); return { idle: l[3] + (l[4] || 0), tot: l.reduce((x, y) => x + y, 0) }; };
  const a = rd();
  return new Promise((res) => setTimeout(() => { const b = rd(); res(1 - (b.idle - a.idle) / Math.max(1, b.tot - a.tot)); }, ms));
}
async function phaseTiming(art) {
  const busy = await cpuBusyFraction();
  if (busy > 0.05 && !has('force-busy')) { console.error(`REFUSING to time: machine is ${(busy * 100).toFixed(0)}% busy (other jobs running). Timing needs an idle machine.`); process.exitCode = 3; return; }
  const s = modelSet(MESH_L3, PREC), A = ABL(MESH_L3), models = { ...s.models, 'mesh-all-off': A['all-off'], 'mesh-no-moe': A['moe-off'], 'mesh-no-qil': A['qil-off'], 'mesh-vale-off': A['vale-off'], 'mesh-grow-N10': A['grow-N10'], 'no-mixing': CONTROLS(MESH_L3)['no-mixing'] };
  if (art.exp5Sizes) for (const [k, v] of Object.entries(art.exp5Sizes)) models[k + '@compute'] = v.cfg;
  if (art.capSizes) for (const n of ['attn-d32-L2-h4', 'attn-d24-L3-h4']) if (art.capSizes[n]) models[n] = art.capSizes[n].cfg;
  const core = opt('core', String(os.cpus().length - 1)); art.timing = art.timing || [];
  for (const [name, cfg] of Object.entries(models)) {
    const spec = { name, cfg, seed: 1, batch: BATCH, lr: 0.004, precision: PREC, warm: QUICK ? 3 : 15, steps: QUICK ? 4 : 20, reps: QUICK ? 2 : 5 };
    const r = await new Promise((res) => { const p = spawn('taskset', ['-c', core, process.execPath, '--expose-gc', fileURLToPath(import.meta.url), '--worker-timing', Buffer.from(JSON.stringify(spec)).toString('base64'), '--dist', resolve(ROOT, opt('dist', 'dist'))], { cwd: ROOT, env: { ...process.env, TIMING_CORE: core }, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '', err = ''; p.stdout.on('data', (c) => (out += c)); p.stderr.on('data', (c) => (err += c)); p.on('close', (code) => { try { res(JSON.parse(out.trim().split('\n').pop())); } catch { res({ ...spec, error: `exit ${code}: ${err.slice(-300)}` }); } }); });
    r.commit = commit; r.dirty = isDirty(); r.machineBusyBefore = busy; r.finishedAt = new Date().toISOString();
    art.timing = art.timing.filter((x) => x.name !== name); art.timing.push(r); save(art);
    console.error(`timing ${name}: ${r.error ?? (median(r.trainMsPerStep).toFixed(1) + ' ms/step, ' + median(r.inferMsPerByte).toFixed(4) + ' ms/byte')}`);
  }
}
const median = (a) => { const b = a.slice().sort((x, y) => x - y), n = b.length; return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2; };
/** Serial single-core timing (ported from resource_compare.mjs `timing`): one run at a time, pinned to core 0, nothing else of ours running.
 *  Kept apart from the parallel throughput runs (tag `timing`, spec.serial = true, a different run key). Losses from these runs are not used
 *  for comparisons; only msPerStepAfterWarmup / latency. Run it with nothing else on the machine: each run records loadavg1 at its start. */
async function phaseTimingRuns(art) {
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
    console.log('NOTE: the owner\'s pruning mechanism is SynapseGraph.kt (Android, claude/youthful-franklin-llrb97; owner, 2026-12-04). `synapse-fade` is a PORT of its fade/delete rule with its layer-relative activity; `synapse-fade-global` is a variant with global-peak activity, not the Kotlin rule; magnitude / random arms are generic proxies. @sg arms keep exactly the SynapseGraph port\'s final weight count, per seed.');
    for (const n of ['dense', SG, SGG, ...['magnitude', 'random-at', 'random-init'].map((m) => `${m}@sg`), ...[0.3, 0.1].flatMap((k) => ['magnitude', 'random-at', 'random-init'].map((m) => `${m}@${k}`))]) { const r = PR(n); if (!r.length) continue; const base = PR('dense'); const p = n === 'dense' ? null : paired(r, base, (x) => x.testLoss);
      console.log(`${n.padEnd(24)} ${r.length}  ${String(r[0].keptConnections ?? 'all').padStart(11)}  ${String(r[0].complexityBits).padStart(10)}  ${mean(r.map((x) => x.testLoss)).toFixed(4)} ± ${sd(r.map((x) => x.testLoss)).toFixed(4)}   ${p ? `${p.mean >= 0 ? '+' : ''}${p.mean.toFixed(4)} [${p.ci.map((x) => x.toFixed(4)).join(', ')}]  ${verdict(p, sd(r.map((x) => x.testLoss)), sd(base.map((x) => x.testLoss)))}` : '(reference)'}`); }
    for (const c of ['magnitude@sg', 'random-at@sg', 'random-init@sg']) { const a = PR(SG), b = PR(c); if (!a.length || !b.length) continue; const p = paired(a, b, (x) => x.testLoss);
      console.log(`  same count as the SynapseGraph port: ${SG} - ${c}: ${p.mean.toFixed(4)} [${p.ci.map((x) => x.toFixed(4)).join(', ')}]  ${verdict(p, sd(a.map((x) => x.testLoss)), sd(b.map((x) => x.testLoss)))}`); }
    const sgr = PR(SG); if (sgr.length) console.log(`  ${SG}: final kept blocks ${sgr.map((r) => r.keptBlocks).join('/')} of 56; deleted ${sgr.map((r) => r.synapseFade.deleted).join('/')}; first deletion at step ${sgr.map((r) => Math.min(...(r.synapseFade.deletedAtStep.length ? r.synapseFade.deletedAtStep : [NaN]))).join('/')}; dense cost is paid until each block is deleted`);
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

function reportExtra(art) {
  const R = (tag, name, extra = () => true) => art.runs.filter((r) => r.tag === tag && r.name === name && !r.error && extra(r));
  const ok = art.runs.filter((r) => !r.error), bad = art.runs.length - ok.length;
  const byCommit = {}; for (const r of art.runs) { const k = (r.commit || 'unrecorded').slice(0, 10) + (r.dirty ? '+dirty' : ''); byCommit[k] = (byCommit[k] || 0) + 1; }
  console.log(`\n=== Provenance: ${art.runs.length} runs stored (${bad} failed), per-run commit (+dirty = source differed from that commit): ${JSON.stringify(byCommit)} ===`);

  // ---- attention at several widths / head counts
  const caps = Object.keys(art.capSizes || {});
  if (caps.length) {
    console.log('\n=== Attention capacity sweep (complexity_bits matched to the mesh; 1 to 4 stacked layers) — test nats/byte, 5 seeds ===');
    console.log('variant          n  params  bits     lr     val loss mean   test loss mean ± sd [95% CI]        paired vs mesh [95% CI]');
    const rows = [['attn', R('exp1', 'attn')], ...caps.map((n) => [n, R('cap', n)])], meshR = R('exp1', 'mesh');
    for (const [n, r] of rows) { if (!r.length) continue; const p = meshR.length ? paired(r, meshR, (x) => x.testLoss) : null;
      console.log(`${n.padEnd(16)} ${r.length}  ${String(r[0].params).padStart(6)}  ${String(r[0].complexityBits).padStart(7)}  ${String(r[0].lr).padEnd(6)} ${mean(r.map((x) => x.valLoss)).toFixed(4)}          ${ms(r.map((x) => x.testLoss))}   ${p ? `${p.mean.toFixed(4)} [${p.ci.map((x) => x.toFixed(4)).join(', ')}]` : ''}`); }
    const cand = rows.filter(([, r]) => r.length); if (cand.length && meshR.length) { const best = cand.slice().sort((a, b) => mean(a[1].map((x) => x.valLoss)) - mean(b[1].map((x) => x.valLoss)))[0], p = paired(meshR, best[1], (x) => x.testLoss);
      console.log(`  best attention by VALIDATION loss: ${best[0]}; mesh - ${best[0]}: ${p.mean.toFixed(4)} [${p.ci.map((x) => x.toFixed(4)).join(', ')}] n=${p.n}  ${verdict(p, sd(meshR.map((x) => x.testLoss)), sd(best[1].map((x) => x.testLoss)))}`); }
  }

  // ---- LR vs budget
  const lrs = art.runs.filter((r) => (r.tag === 'lrs' || r.tag === 'lr') && !r.error && r.seed === 100 && r.batch === BATCH);
  if (lrs.some((r) => r.tag === 'lrs')) {
    console.log('\n=== Does the best learning rate move with the step budget? (seed 100, validation loss; best rate per budget) ===');
    for (const n of ['attn', 'gru', 'rnn', 'mesh']) { const c = modelSet(MESH_L3, PREC).models[n], mine = lrs.filter((r) => r.name === n && JSON.stringify(r.cfg) === JSON.stringify(c)), budgets = [...new Set(mine.map((r) => r.steps))].sort((a, b) => a - b);
      const line = budgets.map((b) => { const rs = mine.filter((r) => r.steps === b).sort((x, y) => x.valLoss - y.valLoss); return `${b} steps: best ${rs[0].lr} (${rs[0].valLoss.toFixed(4)}; tried ${rs.map((r) => r.lr).sort((x, y) => x - y).join('/')})`; });
      const long = budgets[budgets.length - 1], rsL = mine.filter((r) => r.steps === long), shortBest = mine.filter((r) => r.steps === budgets[0]).sort((x, y) => x.valLoss - y.valLoss)[0].lr, atShort = rsL.find((r) => r.lr === shortBest);
      console.log(`  ${n.padEnd(5)} ${line.join(' | ')}` + (atShort ? `  | regret at ${long} steps of using the ${budgets[0]}-step rate: ${(atShort.valLoss - Math.min(...rsL.map((r) => r.valLoss))).toFixed(4)}` : `  | the ${budgets[0]}-step rate (${shortBest}) was outside the ${long}-step grid`)); }
  }

  // ---- the SynapseGraph port
  const dense = R('prune', 'dense');
  if (dense.length && R('prune', 'port-synapse').length) {
    console.log('\n=== PORT of SynapseGraph.kt (fade / delete / regrow) vs dense, and vs magnitude / random at the SAME final connection count (blocks, same seed) ===');
    console.log('arm                                n  kept blocks (of 56)  formed  pruned  complexity_bits  test loss mean ± sd         paired vs dense [95% CI]');
    for (const n of ['dense', ...['port-synapse', 'port-synapse-nohebb', 'port-synapse-globalpeak'].flatMap((a) => [a, `magnitude@=${a}`, `random-at@=${a}`])]) { const r = R('prune', n); if (!r.length) continue; const p = n === 'dense' ? null : paired(r, dense, (x) => x.testLoss);
      const kb = r.map((x) => x.synapse ? x.synapse.keptBlocks : (x.keptConnections ?? 56 * 64) / 64);
      console.log(`${n.padEnd(34)} ${r.length}  ${mean(kb).toFixed(1).padStart(6)}               ${r[0].synapse ? mean(r.map((x) => x.synapse.formed)).toFixed(0).padStart(5) : '    -'}   ${r[0].synapse ? mean(r.map((x) => x.synapse.pruned)).toFixed(0).padStart(5) : '    -'}   ${String(Math.round(mean(r.map((x) => x.complexityBits)))).padStart(9)}        ${mean(r.map((x) => x.testLoss)).toFixed(4)} ± ${sd(r.map((x) => x.testLoss)).toFixed(4)}   ${p ? `${p.mean.toFixed(4)} [${p.ci.map((x) => x.toFixed(4)).join(', ')}] ${verdict(p, sd(dense.map((x) => x.testLoss)), sd(r.map((x) => x.testLoss)))}` : ''}`); }
    for (const arm of ['port-synapse', 'port-synapse-nohebb', 'port-synapse-globalpeak']) for (const c of ['magnitude', 'random-at']) { const a = R('prune', arm), b = R('prune', `${c}@=${arm}`); if (!a.length || !b.length) continue; const p = paired(a, b, (x) => x.testLoss);
      console.log(`  ${arm} - ${c} at the same count: ${p.mean.toFixed(4)} [${p.ci.map((x) => x.toFixed(4)).join(', ')}] n=${p.n}  ${verdict(p, sd(a.map((x) => x.testLoss)), sd(b.map((x) => x.testLoss)))}`); }
    const tr = R('prune', 'port-synapse')[0]?.synapse?.trace; if (tr) console.log('  port-synapse kept-block trace (seed ' + R('prune', 'port-synapse')[0].seed + '): ' + tr.map((t) => `${t.step}:${t.kept}`).join(' '));
    const tr2 = R('prune', 'port-synapse-nohebb')[0]?.synapse?.trace; if (tr2) console.log('  port-synapse-nohebb kept-block trace: ' + tr2.map((t) => `${t.step}:${t.kept}`).join(' '));
  }

  // ---- serial single-core timing
  if (art.timing && art.timing.length) {
    console.log('\n=== Serial single-core cost (one process at a time, pinned core, JIT warm-up excluded; median of reps [min, max]) ===');
    console.log('model                 params   train ms/step [min,max]   train MFLOP/step (analytic)  eff. GFLOP/s   infer us/byte  infer KFLOP/byte (window avg / full ctx)  peak RSS MB (base)  alloc MB w/opt/act/other   persistent state B (f32) + fixed');
    for (const r of art.timing) { if (r.error) { console.log(`${r.name.padEnd(21)} ERROR ${r.error}`); continue; }
      const t = r.trainMsPerStep, i = r.inferMsPerByte, al = r.allocated, mb = (x) => (x / 1048576).toFixed(1);
      console.log(`${r.name.padEnd(21)} ${String(r.params).padStart(6)}   ${median(t).toFixed(1).padStart(7)} [${Math.min(...t).toFixed(1)}, ${Math.max(...t).toFixed(1)}]     ${(r.trainFlopsPerStepAnalytic / 1e6).toFixed(1).padStart(9)}                 ${(r.trainFlopsPerStepAnalytic / (median(t) * 1e6)).toFixed(2).padStart(6)}        ${(median(i) * 1000).toFixed(1).padStart(7)}        ${(r.inferFlopsPerByteWindowAvg / 1e3).toFixed(1).padStart(7)} / ${(r.inferFlopsPerByteSteady / 1e3).toFixed(1).padStart(7)}              ${r.peakRssMB.toFixed(0)} (${r.rssBaselineMB.toFixed(0)})          ${mb(al.weights)}/${mb(al.optimiser)}/${mb(al.activations)}/${mb(al.other)}        ${r.persistentStateBytesF32} + ${r.fixedStateBytesF32}`); }
    const tm = (n) => art.timing.find((r) => r.name === n && !r.error);
    for (const [a, b] of [['mesh', 'attn'], ['mesh', 'gru'], ['mesh', 'rnn'], ['mesh-all-off', 'mesh']]) { const x = tm(a), y = tm(b); if (x && y) console.log(`  ${a} / ${b}: train time x${(median(x.trainMsPerStep) / median(y.trainMsPerStep)).toFixed(2)}, analytic FLOPs x${(x.trainFlopsPerStepAnalytic / y.trainFlopsPerStepAnalytic).toFixed(2)}, infer time x${(median(x.inferMsPerByte) / median(y.inferMsPerByte)).toFixed(2)}`); }
    console.log(`  timing provenance: ${[...new Set(art.timing.map((r) => (r.commit || '').slice(0, 10) + (r.dirty ? '+dirty' : '') + ' core ' + r.cpuAffinity + ' busy-before ' + (r.machineBusyBefore * 100).toFixed(1) + '%'))].join('; ')}`);
  }
}

// ---------------------------------------------------------------- main
async function main() {
  if (has('worker-timing')) { const spec = JSON.parse(Buffer.from(opt('worker-timing'), 'base64').toString()); process.stdout.write(JSON.stringify(await timingWorker(spec)) + '\n'); return; }
  if (has('worker')) { const spec = JSON.parse(Buffer.from(opt('worker'), 'base64').toString()); const r = await worker(spec); r.provenance = provenance(); process.stdout.write(JSON.stringify(r) + '\n'); return; }
  const ph = opt('phase', 'report');
  if (ph === 'flops') { UTIL = await loadUtil(); await phaseFlops(); return; }
  UTIL = await loadUtil(); selfcheck(UTIL);
  const art = load();
  if (ph === 'sizes' || ph === 'all') await phaseSizes(art);
  if (ph === 'lr') await phaseLR(art, [3]);
  if (ph === 'exp1' || ph === 'all') await phaseExp1(art);
  if (ph === 'exp3' || ph === 'all') await phaseExp3(art);
  if (ph === 'exp4' || ph === 'all') await phaseExp4(art);
  if (ph === 'exp5' || ph === 'all') await phaseExp5(art);
  if (ph === 'abl' || ph === 'all') await phaseAbl(art);
  if (ph === 'prune' || ph === 'all') await phasePrune(art);
  if (ph === 'cap' || ph === 'all') await phaseCap(art);
  if (ph === 'lrshift' || ph === 'all') await phaseLRShift(art);
  if (ph === 'improve') await phaseImprove(art);   // never part of 'all'
  if (ph === 'improve-report') reportImprove(art);
  if (ph === 'final') await phaseFinal(art);   // never part of 'all'; run once
  if (ph === 'final-report') reportFinal(art);
  if (ph === 'hard') await phaseHard(art);   // never part of 'all'
  if (ph === 'hard-report') reportHard(art);
  if (ph === 'timing') await phaseTiming(art);   // never part of 'all': it must run alone
  if (ph === 'timing-runs') await phaseTimingRuns(art);   // the spec-based variant (tag 'timing' runs through runAll, one at a time); also never part of 'all'
  save(art);
  if (ph === 'report' || ph === 'all' || /^(exp[1345]|abl|prune|cap|lrshift|timing|timing-runs)$/.test(ph)) { report(art); reportExtra(art); }
  console.error('artifact: ' + file.slice(ROOT.length + 1));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
