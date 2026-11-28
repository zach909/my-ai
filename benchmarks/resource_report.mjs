// LEGACY, NOT COMPARABLE with benchmarks/harness.mjs (kept, not deleted; its stored results stay as they were).
// harness.mjs + lib/tiny-lm.mjs is the source of truth. This file has its own training loop, its own GRU (lib/res-lm.mjs), its own
// data split / schedule / learning-rate choice and its own cost model, so a number from here must not be put in a table next to a
// harness.mjs number. test: benchmarks/one-gru.test.mjs fails if harness.mjs ever reaches a second GRU or this banner is removed.
// LEGACY (kept, not deleted): reports for the superseded second harness; see the header of benchmarks/resource_compare.mjs.
// Tables for benchmarks/resource_compare.mjs (reads runs.jsonl records; computes nothing it did not measure or count).
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a) => a.length < 2 ? 0 : Math.sqrt(a.reduce((s, x) => s + (x - mean(a)) ** 2, 0) / (a.length - 1));
const T975 = [0, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228];
const f = (x, n = 4) => (x === undefined || x === null || Number.isNaN(x)) ? 'n/a' : x.toFixed(n);
const kb = (b) => (b / 1024).toFixed(b < 1e5 ? 1 : 0) + ' KiB';
const mb = (b) => (b / 1048576).toFixed(2) + ' MiB';
const g = (x) => (x / 1e9).toFixed(1);
const MODELS = ['attn', 'gru', 'rnn', 'mesh', 'mesh-full'];

function paired(a, b, key = 'testLoss') {
  const by = new Map(b.map((r) => [r.seed, r])); const d = a.filter((r) => by.has(r.seed)).map((r) => r[key] - by.get(r.seed)[key]);
  const n = d.length; if (n < 2) return null; const mu = mean(d), se = sd(d) / Math.sqrt(n), tc = T975[Math.min(10, n - 1)];
  return { n, mu, ci: [mu - tc * se, mu + tc * se] };
}
function verdict(a, b) { // a = mesh arm, b = comparator; negative diff = a better
  const p = paired(a, b); if (!p) return 'n/a'; const s = Math.max(sd(a.map((r) => r.testLoss)), sd(b.map((r) => r.testLoss)));
  const excl = p.ci[0] > 0 || p.ci[1] < 0, big = Math.abs(p.mu) > s;
  const dir = p.mu < 0 ? 'mesh wins' : 'mesh loses';
  const txt = !excl ? 'TIE (CI contains 0)' : big ? `${dir}, gap > seed spread` : `${dir} (CI excludes 0) but gap <= seed spread`;
  return `${txt}: diff ${p.mu >= 0 ? '+' : ''}${f(p.mu)} [${f(p.ci[0])}, ${f(p.ci[1])}]`;
}
const table = (head, rows) => { const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length))); const line = (r) => '| ' + r.map((c, i) => String(c).padEnd(w[i])).join(' | ') + ' |'; return [line(head), '|' + w.map((x) => '-'.repeat(x + 2)).join('|') + '|', ...rows.map(line)].join('\n'); };

export function report(runs, sel, lr, ctx) {
  const { BUDGET_NAMES, BUDGETS_G } = ctx, out = [];
  const P = (s = '') => out.push(s);
  const fin = runs.filter((r) => r.kind === 'final' && !r.error), abl = runs.filter((r) => r.kind === 'ablate' && !r.error);
  const errs = runs.filter((r) => r.error); if (errs.length) P(`ERRORS (${errs.length}): ` + errs.slice(0, 5).map((e) => `${e.kind}/${e.model ?? e.arm}: ${e.error}`).join('; '));
  const cell = (model, b) => fin.filter((r) => r.model === model && r.budget === b);
  const timed = (model, b) => cell(model, b).find((r) => r.serial);
  const rep = (model, b) => timed(model, b) ?? cell(model, b)[0];

  P('## 0. What was run\n');
  P(`Learning rates (validation split, mean of 2 tuning seeds, 2x budget): ${JSON.stringify(lr)}`);
  P(`Sizes chosen per budget on the validation split (seed 100, one seed per candidate):\n\n` + table(['model', ...BUDGET_NAMES], MODELS.map((m) => [m, ...BUDGET_NAMES.map((b) => sel[m]?.[b] ?? 'n/a')])));
  P(`\nBudgets (analytic training FLOPs, batch ${ctx.BATCH} x ${ctx.T} bytes): ` + BUDGET_NAMES.map((b, i) => `${b} = ${BUDGETS_G[i]} GFLOP`).join(', '));

  P('\n## 1. Training compute: realised analytic FLOPs per run vs the budget (must be within 10%)\n');
  P(table(['model', 'budget', 'size', 'steps', 'GFLOP realised', 'vs budget', 'bytes seen', 'epochs of train split', 'seeds'],
    BUDGET_NAMES.flatMap((b, i) => MODELS.filter((m) => cell(m, b).length).map((m) => { const r = rep(m, b), fl = mean(cell(m, b).map((x) => x.flopsTrain)); return [m, b, r.size, r.steps, g(fl), ((fl / (BUDGETS_G[i] * 1e9) - 1) * 100).toFixed(1) + '%', r.bytesSeen, f(r.epochs, 2), cell(m, b).length]; }))));

  P('\n## 2. Held-out loss (test split, nats/byte), 5 seeds, mean ± sd [min..max]; this is the question: which model is best at each resource level\n');
  P(table(['budget', ...MODELS], BUDGET_NAMES.map((b) => [b, ...MODELS.map((m) => { const v = cell(m, b).map((r) => r.testLoss); return v.length ? `${f(mean(v))} ± ${f(sd(v))} (n=${v.length})` : 'n/a'; })])));

  P('\n## 3. Training wall-clock (single thread pinned to core 0, nothing else running; seed 1, whole run) and cross-check against the analytic count\n');
  const GF = {};
  const rows3 = BUDGET_NAMES.flatMap((b, i) => MODELS.filter((m) => timed(m, b)).map((m) => { const r = timed(m, b), gf = r.flopsTrain / 1e9 / r.trainWallS; (GF[m] ??= []).push(gf); return [m, b, f(r.trainWallS, 1) + ' s', f(r.msPerStep, 1), f(gf, 2), f(r.ledgerWallS, 2) + ' s']; }));
  P(table(['model', 'budget', 'wall-clock', 'ms/step', 'effective GFLOP/s', 'of which Vale ledger bookkeeping'], rows3));
  P('\nCross-check (does equal analytic FLOPs mean equal time?): effective GFLOP/s per model, mean over budgets: ' + Object.entries(GF).map(([m, v]) => `${m} ${f(mean(v), 2)}`).join(', '));
  const all = Object.values(GF).flat(); if (all.length) P(`Spread across all timed runs: min ${f(Math.min(...all), 2)}, max ${f(Math.max(...all), 2)} GFLOP/s (ratio ${f(Math.max(...all) / Math.min(...all), 2)}x). A ratio near 1 would mean the FLOP count predicts time; the further from 1, the less equal FLOPs means equal time for these models (transcendentals, branches, Map bookkeeping and loop shape are not in the count).`);

  P('\n## 4. Peak memory (training and inference), including every non-weight buffer\n');
  P('Training: every typed array the model holds (weights, gradients, Adam moments, activation caches, carried state, ledger), measured by walking the model after the run (float64 as run; "f32-eq" = half, what a float32 build would need). RSS delta = process peak RSS minus RSS before the model existed (includes the V8 heap and the data).\nInference: harness forward-only footprint (float64 weights + forward caches + state) and the analytic float32 streaming footprint (weights + persistent state + one-byte scratch).\n');
  P(table(['model', 'budget', 'train peak f64', 'train f32-eq', 'RSS delta', 'infer harness f64', 'infer stream f32'],
    BUDGET_NAMES.flatMap((b) => MODELS.filter((m) => rep(m, b)).map((m) => { const r = rep(m, b); return [m, b, mb(r.memTrainBytesF64), mb(r.memTrainBytesF64 / 2), f(r.rssPeakMB - r.rssBaseMB, 0) + ' MB', mb(r.memInferBytesF64), kb(r.inferPeakBytesF32)]; }))));

  P('\n## 5. Inference cost per byte, and what must persist between bytes\n');
  P('FLOPs per byte are analytic (softmax counted, attention at the window-average context of 32.5 bytes and at the full 64-byte context). ms/byte is measured: one forward pass over the whole validation split on the same machine (single process, 3 other benchmark processes may be running only during the parallel seed runs, so the serial seed-1 run is shown).\n');
  P(table(['model', 'budget', 'FLOPs/byte avg ctx', 'FLOPs/byte full ctx', 'ms/byte (measured)', 'persistent state f32', 'of which carried/cache'],
    BUDGET_NAMES.flatMap((b) => MODELS.filter((m) => timed(m, b)).map((m) => { const r = timed(m, b); return [m, b, (r.inferFlopsAvg / 1e3).toFixed(1) + 'k', (r.inferFlopsSteady / 1e3).toFixed(1) + 'k', f(r.inferMsPerByte, 4), kb(r.persistBytesF32 + r.fixedBytesF32), kb(r.persistBytesF32)]; }))));

  P('\n## 6. Total stored state (bytes, float32 deployment): weights plus every other persistent value\n');
  P(table(['model', 'budget', 'weights (allocated)', 'weights (used)', 'persistent state', 'fixed tables', 'total stored', 'params (effective)'],
    BUDGET_NAMES.flatMap((b) => MODELS.filter((m) => rep(m, b)).map((m) => { const r = rep(m, b); return [m, b, kb(r.weightsBytesF32), kb(r.weightsEffectiveBytesF32), kb(r.persistBytesF32), kb(r.fixedBytesF32), kb(r.storedBytesF32), r.params.effective]; }))));

  P('\n## 7. Data consumed\n');
  P(table(['model', ...BUDGET_NAMES.map((b) => b + ' bytes seen (epochs)')], MODELS.filter((m) => fin.some((r) => r.model === m)).map((m) => [m, ...BUDGET_NAMES.map((b) => { const r = rep(m, b); return r ? `${r.bytesSeen} (${f(r.epochs, 2)})` : 'n/a'; })])));

  P('\n## 8. Verdict per budget: mesh vs each comparator, paired by seed (same seed = same batches), test nats/byte, 95% CI from the paired t interval\n');
  for (const mm of ['mesh', 'mesh-full']) for (const [i, b] of BUDGET_NAMES.entries()) {
    P(`- **${mm} @ ${b}** (${BUDGETS_G[i]} GFLOP):`);
    for (const o of ['attn', 'gru', 'rnn']) if (cell(mm, b).length && cell(o, b).length) P(`  - vs ${o}: ${verdict(cell(mm, b), cell(o, b))}`);
  }

  P('\n## 9. Loss against each resource (one row per model and budget; mean of 5 seeds)\n');
  P(table(['model', 'budget', 'test nats/byte', 'train GFLOP', 'train wall s (serial)', 'train peak f32-eq', 'infer FLOPs/byte avg', 'infer peak f32', 'stored state'],
    MODELS.flatMap((m) => BUDGET_NAMES.filter((b) => cell(m, b).length).map((b) => { const r = rep(m, b), t = timed(m, b); return [m, b, f(mean(cell(m, b).map((x) => x.testLoss))), g(mean(cell(m, b).map((x) => x.flopsTrain))), t ? f(t.trainWallS, 0) : 'n/a', mb(r.memTrainBytesF64 / 2), (r.inferFlopsAvg / 1e3).toFixed(1) + 'k', kb(r.inferPeakBytesF32), kb(r.storedBytesF32)]; }))));

  piSection(fin, rep, timed, P, ctx);
  ablationSection(abl, runs, P, ctx);
  console.log(out.join('\n'));
}

// ---------------------------------------------------------------- Raspberry Pi 5 constraint
function piSection(fin, rep, timed, P, ctx) {
  const { BUDGET_NAMES } = ctx;
  P('\n## 10. Raspberry Pi 5 constraint\n');
  P('ASSUMPTIONS (not measurements; the repository states no Pi target numbers): memory ceilings are float32 inference footprints (weights + persistent state + scratch); latency is host-measured ms/byte times an assumed Pi-vs-this-host factor. This host is a cloud Xeon; no Raspberry Pi was available, so no number below was measured on a Pi.\n');
  const FACTORS = [1, 2, 4];
  const candidates = fin.filter((r) => r.serial).map((r) => ({ ...r }));
  const key = (r) => `${r.model}|${r.budget}`;
  const lossOf = {}; for (const r of fin) (lossOf[key(r)] ??= []).push(r.testLoss);
  const rows = [];
  for (const ceilKiB of [256, 512, 1024, 4096]) for (const budgetMs of [0.05, 0.2, 1]) for (const fac of FACTORS) {
    const ok = candidates.filter((r) => r.inferPeakBytesF32 <= ceilKiB * 1024 && r.inferMsPerByte * fac <= budgetMs);
    const best = {}; for (const r of ok) { const l = mean(lossOf[key(r)]); if (!best[r.model] || l < best[r.model].l) best[r.model] = { l, b: r.budget }; }
    const ranked = Object.entries(best).sort((a, b) => a[1].l - b[1].l);
    rows.push([`${ceilKiB} KiB`, `${budgetMs} ms/byte`, `x${fac}`, ranked.length ? ranked.map(([m, v]) => `${m} ${f(v.l)} (${v.b})`).join(', ') : 'nothing fits']);
  }
  P(table(['memory ceiling', 'latency budget', 'assumed Pi slowdown', 'best mean test loss per model that fits (budget it was trained at)'], rows));
  P('\nDoes each model fit? (inference footprint f32 and host ms/byte, every trained configuration)\n');
  P(table(['model', 'budget', 'infer footprint', 'ms/byte host', 'fits 256 KiB', 'fits 1 MiB', 'fits 0.2 ms/byte at x2'],
    MODELS.flatMap((m) => BUDGET_NAMES.filter((b) => timed(m, b)).map((b) => { const r = timed(m, b); return [m, b, kb(r.inferPeakBytesF32), f(r.inferMsPerByte, 4), r.inferPeakBytesF32 <= 256 * 1024 ? 'yes' : 'no', r.inferPeakBytesF32 <= 1048576 ? 'yes' : 'no', r.inferMsPerByte * 2 <= 0.2 ? 'yes' : 'no']; }))));
}

function ablationSection(abl, runs, P, ctx) {
  if (!abl.length) return;
  P('\n## 11. Mesh ablation arms at the 2x budget (size M-d32-L1-N8S8, 5 seeds, steps set so each arm uses the same training FLOPs)\n');
  const arms = [...new Set(abl.map((r) => r.arm))];
  const by = (a) => abl.filter((r) => r.arm === a);
  const ref = by('full-no-moe').length ? null : null;
  const full = runs.filter((r) => r.kind === 'ablate' && r.arm === 'mesh-core' && !r.error);
  P(table(['arm', 'n', 'test nats/byte mean ± sd', 'steps', 'GFLOP', 'wall s (serial)', 'ms/byte infer', 'train peak f32-eq', 'infer FLOPs/byte avg', 'stored state'],
    arms.map((a) => { const r = by(a), t = r.find((x) => x.serial) ?? r[0]; return [a, r.length, `${f(mean(r.map((x) => x.testLoss)))} ± ${f(sd(r.map((x) => x.testLoss)))}`, t.steps, g(mean(r.map((x) => x.flopsTrain))), r.find((x) => x.serial) ? f(t.trainWallS, 0) : 'n/a', f(t.inferMsPerByte, 4), mb(t.memTrainBytesF64 / 2), (t.inferFlopsAvg / 1e3).toFixed(1) + 'k', kb(t.storedBytesF32)]; })));
  P('\nPaired differences against `mesh-core` (every mechanism off), same seeds; negative = better than mesh-core:\n');
  const core = by('mesh-core');
  for (const a of arms) { if (a === 'mesh-core') continue; const p = paired(by(a), core); if (p) P(`- ${a}: ${p.mu >= 0 ? '+' : ''}${f(p.mu)} [${f(p.ci[0])}, ${f(p.ci[1])}] ${p.ci[0] > 0 || p.ci[1] < 0 ? '(CI excludes 0)' : '(within noise)'}`); }
}
