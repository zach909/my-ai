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
