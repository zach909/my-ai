# Predictions (written before the Stage 2 and Stage 3 results were run)

Written 2026-11-28, committed before `benchmarks/harness.mjs --phase exp1|exp5|exp3|exp4|abl|prune` was run. Compared with the
measured results in `benchmarks/REPORT.md`. A prediction is only scored against what the stored result files say.

**What I had already seen when writing this (so these are not blind):**
- Stage 1 (trainer) tuning runs: at 6,000 characters the exact-gradient head scored 3.385 nats/char against 3.345 for the unigram
  (one seed); on 60,000 characters the validation loss of the head came down to 3.21-3.33 depending on step size.
- `benchmarks/results/mesh_vs_attention/bdba84a4b7.json` holds only a learning-rate sweep (no `runs`): at the best step size the mesh
  reached validation loss ~2.29 and attention ~2.61 at 1,500 steps (different, not complexity-matched sizes).
- `test/core/ARCHITECTURE-EXPERIMENTS.md` verdicts for E01-E16.
Nothing else from Stage 2-3 had been read. No stored `runs` exist for exp1/exp3/exp4/exp5, the feature ablations or pruning.

Unit: held-out (test split) nats per byte, lower is better. "Within noise" = the paired 95% CI over seeds includes 0 or the gap
is smaller than the seed standard deviation (the harness's `verdict`).

## Stage 2: core comparison (level 3, 1,500 steps, 5 seeds, matched complexity_bits at 8-bit)

| Quantity | Prediction | Confidence |
|---|---|---|
| attn test loss | 2.5 (range 2.3-2.8) | medium |
| GRU test loss | 2.3 (2.1-2.6) | medium |
| RNN test loss | 2.4 (2.2-2.7); worse than GRU by 0.02-0.1 | medium |
| mesh test loss | 2.35 (2.1-2.6) | medium |
| no-mixing floor | 2.9 (2.6-3.3), the worst row | high that it is worst |
| mesh vs attention | mesh better by 0.1-0.3, beats seed noise | 70% |
| **mesh vs GRU** | **within noise or GRU better; P(mesh beats GRU beyond seed noise) = 25%** | the decisive control |
| mesh vs RNN | within noise | 55% |
| mesh-nocarry | much worse than mesh, close to no-mixing (carried state is the sequence channel) | 85% |
| frozen mixing weights | between nocarry and mesh, closer to mesh (a reservoir keeps most of the benefit) | 60% |
| matched compute (exp5) | GRU/RNN/attention gain from the extra size; mesh-vs-GRU verdict does not flip to "mesh beats GRU" | 75% |
| per-mechanism complexity | complexity_bits equals parameters x precision to within 1% (structure adds well under 1% of bits) | 90% |
| 8-bit post-training quantisation | +0.01 or less for every model | 85% |
| 4-bit (per-64-group) | every model degrades by 0.05-0.4; ranking least to most: mesh, GRU, RNN, attention | 35% for this exact order |
| size sweep (small scale) | every model improves with size; mesh gains flatten first (mixing params grow as N^2 SD^2 but state is tiny) | 60% |

## Stage 3: features against their own off-switch (full = all mechanisms on; 5 seeds)

| Feature | Prediction | Confidence |
|---|---|---|
| Vale (ledger / static vs off) | within noise; wiring checks (selfcheck) pass, so it is wired, not that it helps | 70% |
| QIL proxy (fixed phases) vs off | within noise | 65% |
| QIL proxy vs a learned 3-tap layer of the same size | learned layer equal or better by < 0.01 | 60% |
| MoE routing proxy vs off | within noise | 65% |
| input-source flag vs off | within noise | 60% |
| grow-N10 (2 extra neurons, the skills-as-neurons proxy) | small gain 0.01-0.03; beats noise | 50% |
| drive-3 (more driven neurons) | within noise | 60% |
| all mechanisms vs all off | within noise | 55% |
| Hyperdimensional term (closed-form ablation, `ablation.mjs`) | no effect on retention (|diff| < 0.02) | 70% |
| Wave layer (closed-form ablation) | direction of the earlier retention claim (0.94 vs 0.81) reproduces; size unknown | 60% |

## Pruning (keep 30% and 10% of source-to-target entries; magnitude after half the steps vs random at the same count)

| Question | Prediction | Confidence |
|---|---|---|
| keep 0.3, magnitude vs dense | within noise | 60% |
| keep 0.3, random-init vs dense | worse by 0.02-0.06 | 55% |
| keep 0.1, random-init vs dense | hurts, beats noise | 75% |
| magnitude vs random-at (same schedule, same count) | within noise or magnitude better by < 0.02 (the key control) | 60% |

## Stage 1 (trainer with exact gradients, 60,000 characters, 3 epochs, 5 seeds)

| Question | Prediction | Confidence |
|---|---|---|
| exact head vs unigram | better by about 0.1-0.15 nats/char | 70% |
| shipped hand-set head vs unigram | within +/-0.02 (it barely moves) | 80% |
| predict() n-gram vs blend | blend better than n-gram alone | 85% |
| blend vs blend-with-unigram control | at least 70% of the blend's gain also appears with the unigram control | 55% |

---

# Addendum: arms added by the consolidation session (written 2026-11-28, committed before any of these arms was run)

**What I had seen when writing this (not blind):** a 40-step smoke run of the harness (all models within 0.06 of each other at 3.33-3.41, i.e.
nothing learned yet, uninformative); the gradient/equivalence/wiring selfcheck (all pass, including "vale is in the learning path");
and, from debugging the SynapseGraph port on 120-600 steps, the activity profile of the mesh: the driven neuron sits at its maximum
and the other seven neurons sit at 0.05-0.15 of it (0.7-1.0 once normalised within their own layer). No loss numbers from these arms.

| Quantity | Prediction | Confidence |
|---|---|---|
| attention capacity sweep (widths 16-40, heads 1-8, complexity matched) | best variant by validation loss is within noise of the baseline attention (|diff| < 0.02) | 60% |
| attention head count (1, 2, 4, 8 at d=32) | no effect beyond noise (heads add no parameters) | 65% |
| mesh vs best attention variant | same verdict as mesh vs baseline attention (the capacity sweep does not change who wins) | 75% |
| best LR vs budget | best rate at 3,000 steps is <= the best rate at 150 steps for every model | 70% |
| regret of the 150-step rate at 3,000 steps | < 0.02 validation nats for every model | 55% |
| Vale: uniform 0.5 vs full (ledger) | within noise | 60% |
| Vale: hot neuron moved from 1 to 5 (static) vs hot at 1 | within noise (the hard-coded index is arbitrary; if so the static-Vale ablation is not testing anything specific to neuron 1) | 70% |
| Vale: static vs off | within noise | 55% |
| SynapseGraph port, layer-relative activity (primary arm) | deletes 2-20 of the 56 blocks in 1,500 steps | 60% |
| port vs dense (test loss) | within noise | 65% |
| port vs magnitude / random pruning at the same final block count | within noise | 70% |
| port, literal global-peak activity | collapses: fewer than 10 blocks kept at the end and test loss moves toward the no-mixing floor | 85% |
| port without Hebbian strengthening vs with | within noise | 60% |
| cost, serial single core, level 3 | mesh trains slower per step than GRU and RNN by more than 20% | 70% |
| analytic FLOPs vs measured time | analytic FLOP ratios predict the measured time ratios between models to within 40% | 50% |
| persistent inference state | mesh needs ~8x less than attention at T=64 (520 vs 4,096 f32 elements) | 95% (it is arithmetic) |
| complexity_bits vs parameter count | equal to parameters x precision to within 1%; the structure terms are well under 1% | 90% |
