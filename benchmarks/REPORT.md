# Mesh model test plan: final report

Written 2026-11-29 from the stored files in `benchmarks/results/` (nothing here is quoted from memory; every number is in
`benchmarks/results/harness/full.json` unless another file is named). Predictions were written first, in `benchmarks/PREDICTIONS.md`,
and are scored against these results in section 9.

**Unit.** Held-out (test split, 51,200 bytes) nats per byte, lower is better. The unigram baseline is 3.350.
**Statistics.** Per-seed paired differences, seeds 1-5, t-based 95% CI (n=5, t=2.776). A verdict of "helps/hurts" needs the CI to
exclude 0 AND the gap to exceed the seed standard deviation; otherwise it is "within noise" (or "CI excludes 0 but gap <= seed sd").
Learning rates were tuned on the validation split with tuning seed 100; evaluation seeds are 1-5 and never used for tuning.
**Scale.** Everything is a ~23k-parameter, byte-level model, 1,500 training steps, batch 8, on one text corpus (`loadData`). This is
small-scale; real scaling needs a GPU and is not done here.

## 0. Headline

1. **The mesh does not beat the GRU control. It loses by 0.227 nats/byte [0.187, 0.268] at matched complexity_bits, and by 0.217 at matched compute.**
   It also loses to the plain RNN (0.207). It beats attention (by 0.187 [0.120, 0.255]; 0.150 [0.046, 0.253] against the best
   of 10 attention variants chosen on validation), but attention is the weakest trained model here.
2. **The mesh's carried state is what does the work.** With the carry switched off it is exactly the no-mixing floor (2.727 vs 2.727).
   Freezing the mixing weights at their random start gets 2.671, almost all of the way back to the floor. Learning the mixing matters.
3. **Of the mesh features, none helps; one hurts clearly.** The MoE routing proxy hurts (turning it off improves the loss by 0.079
   [0.049, 0.110]); all mechanisms together are worse than all off by 0.077. Vale, QIL (proxy), the input flag and extra neurons are within noise or
   marginal. The closed-form wave layer does improve retention (0.941 vs 0.808), but that is a different, untrained-mesh readout test.
4. **Pruning**: the owner's mechanism is SynapseGraph.kt (Android; owner, 2026-12-04), tested here as a port (see 6). Ported faithfully,
   with activity relative to each neuron's own layer as the Kotlin does it, it deletes 0 to 1 of 56 blocks and is within noise of dense
   (-0.0006), so at this scale it neither helps nor hurts because it barely prunes. A variant that measures activity against the single busiest
   neuron (not the Kotlin rule) deletes 7 blocks and hurts (+0.103). At keep 0.3 and 0.1, magnitude beats random at the same count by 0.04 and 0.10.

## 1. What was run, from which commits (provenance)

The results are MIXED: they come from more than one commit. The harness records provenance per run.

| Commit | Runs | Notes |
|---|---|---|
| `734011cb` | 16 | Early learning-rate tuning runs (kept; the grid differs, see assumptions). |
| `5d54683e1f` (and the post-merge commits the report lists, `5faa0dd`, `ed0de2d`, `729d879`, `006e47d`, `a2abf72`, `768db9d`, `500d085`) | ~578 | Phase results; each phase's commit only differs from the previous by `benchmarks/results/`. |
| `3626d206` (after the attention-layers merge) | 32 | The 12 new layered-attention runs and the 20 remaining cap runs. |

- **Harness changed since the stored runs?** Yes: the harness was repaired (main's `harness.mjs` did not parse: duplicate declarations, two
  `phaseTiming` functions, an interleaved `runAll`, a doubled dispatch) and then merged with the attention-layers branch.
  - Reproduction check 1: the stored mesh lr=0.01 seed=100 run was rerun after the repair; the result was bit-identical (stored and rerun file names `repro_stored.json` / `repro_out.json` in the session scratch; the numbers matched exactly).
  - Reproduction check 2 (after the merge of `claude/elastic-mesh-attn-layers`, commit `c41336a9`): the stored single-layer run `attn-d32-h1`, seed 100, lr 0.002, was rerun on commit `3626d206`. `valLoss` 2.681794903133522, `testLoss` 2.611935425320011, `trainLossLast50` 2.6356735006690672, `params` 23140, `complexityBits` 185120 and every point of the validation curve are exactly equal to the stored values.
- `claude/elastic-mesh-attn-layers` was already merged into `main` (PR #1019) on 2026-11-28; the remote branch is gone, but its commit is in the repo and was merged here as `3626d206`. The merge was clean (3 auto-merged files).
- **PR numbering.** The earlier PRs #1013 and #1015 from this same branch were already merged into `main` (on 2026-11-28) before this resumed run began; they were not merged by this run. #1012 is likewise already merged. This run's later commits are on the same branch and were therefore opened as a new draft PR (see the final message).

## 2. Core comparison (level 3, 8-bit, 1,500 steps, 5 seeds, matched complexity_bits)

| model | params | complexity_bits | test loss mean ± sd [95% CI] | ms/step (4 parallel jobs: throughput only) |
|---|---|---|---|---|
| GRU | 22,918 | 183,344 | **2.1299 ± 0.0091** [2.1187, 2.1412] | 143 |
| RNN | 22,984 | 183,872 | 2.1505 ± 0.0163 [2.1302, 2.1707] | 131 |
| mesh (all on) | 22,944 | 184,872 | 2.3569 ± 0.0285 [2.3215, 2.3924] | 156 |
| attention | 22,880 | 183,040 | 2.5441 ± 0.0639 [2.4647, 2.6234] | 161 |
| mesh, no carry | 22,944 | 184,872 | 2.7269 ± 0.0044 | 156 |
| mesh, frozen mixing weights | 22,944 | 184,872 | 2.6714 ± 0.0336 | 157 |
| no mixing (floor) | 18,784 | 150,272 | 2.7266 ± 0.0046 | 111 |

Paired differences (negative = first is better):

| comparison | diff [95% CI] | verdict |
|---|---|---|
| mesh - attention | -0.1871 [-0.2548, -0.1195] | mesh helps |
| mesh - GRU | **+0.2270** [0.1865, 0.2675] | mesh hurts (beats seed noise) |
| mesh - RNN | +0.2065 [0.1598, 0.2531] | mesh hurts |
| GRU - RNN | -0.0205 [-0.0299, -0.0111] | GRU slightly better |
| mesh - mesh-no-carry | -0.3700 [-0.4004, -0.3395] | carry helps a lot |
| mesh - mesh-frozen-mixing | -0.3145 [-0.3694, -0.2596] | learned mixing helps a lot |

**Matched compute** (baselines resized to the mesh's forward MACs per window, 1.52-1.55 M): mesh 2.3569, attention 2.5091, GRU 2.1396, RNN 2.1424.
mesh - attention -0.152 [-0.226, -0.079] helps; mesh - GRU +0.217 [0.184, 0.251] hurts; mesh - RNN +0.215 [0.183, 0.246] hurts.

**Complexity accounting.** complexity_bits is within 1% of parameters x precision for every model (mesh: 184,872 vs 183,552, +0.72%; GRU exactly
equal). Structure adds 0.03% (Vale ledger), 0.27% (MoE signatures), 0.42% (QIL phases). Command (all tables below):
`node benchmarks/harness.mjs --phase report --file full --dist <built dist>`.

**Learning curves (held-out loss against cumulative training FLOPs, mean over seeds)**: at every budget the GRU and RNN are ahead of the mesh,
which is ahead of attention; see `full.json` / the report phase output.

## 3. Quantisation (post-training, per-64 group, symmetric)

Loss increase against each model's own fp baseline, fixed parameters (the 8-bit matched models, quantised after training, 5 seeds):

| model | 16-bit | 8-bit | 4-bit |
|---|---|---|---|
| attention | 0.0000 | +0.0007 | +0.1673 |
| GRU | 0.0000 | +0.0002 | +0.1133 |
| RNN | 0.0000 | +0.0003 | +0.1426 |
| mesh | 0.0000 | -0.0001 | **+0.0787** |

The mesh degrades least at 4 bits. A second view holds complexity_bits fixed (parameters = C/b, trained at fp then quantised; 3 seeds for 4/16/32, 5 for 8):
at 4-bit, with the number of parameters doubled: GRU 2.099, RNN 2.162, mesh 2.325, attention 2.645, so the ranking does not change.

## 4. Size sweep (small-scale; real scaling needs a GPU, not done here)

Levels 1-6 (3.4k to 330k parameters), 100/400/1,600 steps, **2 seeds only**. Learning rates in this sweep come from a shared sweep table
(`sweep:*` in `lrChoice`), not tuned per model at every level. Fitted pure power laws at a fixed 400-step budget (exponent alpha): GRU 0.055, RNN 0.046,
mesh 0.034, attention 0.016. The GRU improves fastest with size; the only extrapolated crossing between mesh and GRU is at 3.9e4 bits, i.e. the GRU
is ahead at every size we measured above that. Models at the largest levels are undertrained at 400 steps, so these exponents describe the budget, not
the models' limits. No claim about large scale is supported.

## 5. Feature ablations (flags only; each variant against the full mesh, same seeds)

Negative = variant better than the full mesh, so "variant better" means the feature being switched off hurt nothing or helped.

| variant | test loss | diff vs full [95% CI] | what it says about the feature |
|---|---|---|---|
| full (all on) | 2.3569 ± 0.0285 | reference | |
| all-off | 2.2798 ± 0.0066 | -0.0771 [-0.1156, -0.0386] | all mechanisms together **hurt** |
| moe-off | 2.2778 ± 0.0087 | -0.0791 [-0.1095, -0.0488] | **MoE routing proxy hurts** (beats seed noise) |
| vale-off | 2.3539 ± 0.0155 | -0.0031 [-0.0230, 0.0169] | Vale ledger: neutral |
| vale-static | 2.3706 ± 0.0251 | +0.0137 [0.0060, 0.0214] | static Vale slightly worse than ledger, gap <= seed sd: neutral |
| vale-learned | 2.3725 ± 0.0212 | +0.0156 [0.0049, 0.0263] | learned Vale slightly worse, gap <= seed sd: neutral |
| vale-uniform (0.5) | 2.4094 ± 0.0168 | +0.0525 [0.0336, 0.0713] | uniform Vale hurts: the Vale structure is better than a flat value |
| vale-static-hot5 | 2.3700 ± 0.0232 | +0.0131 [-0.0042, 0.0304] | moving the hot neuron from 1 to 5 changes nothing |
| qil-off | 2.3387 ± 0.0260 | -0.0183 [-0.0670, 0.0304] | QIL proxy: neutral |
| qil-learned (3 learned taps) | 2.3457 ± 0.0291 | -0.0112 [-0.0190, -0.0034] | learned layer of the same size slightly better, gap <= seed sd |
| flag-off | 2.3549 ± 0.0172 | -0.0020 [-0.0251, 0.0211] | input-source flag: neutral |
| grow-N10 (2 extra neurons, skills-as-neurons proxy) | 2.3293 ± 0.0159 | -0.0276 [-0.0654, 0.0102] | direction good, not beyond noise |
| drive-3 | 2.4242 ± 0.0786 | +0.0673 [-0.0194, 0.1539] | noise (large seed spread) |

**Vale is wired into learning**: the selfcheck "vale is in the learning path" passes, and mesh weight drift differs between full and vale-off
(3.82 vs 3.74). It is wired, but switching it off does not change the loss beyond noise. Note the report line "ledger updates per run 0": the ledger was not updated during these runs, so "ledger" and "static" Vale are nearly the same arm here.

**Closed-form ablation (`benchmarks/ablation.mjs`, 5 seeds, new folder `benchmarks/results/ablation-5seed/`; the earlier 3-seed summary is kept).** The mesh is *not trained*; readouts are fitted in closed form. Means ± sd over 5 seeds (not paired):

| variant | retention (mean accuracy) | recall of taught pairs | unseen next-message loss (constant guess 0.388, lower better) |
|---|---|---|---|
| full | 0.941 ± 0.007 | 0.944 | 0.377 |
| no-wave | 0.808 ± 0.015 | 0.767 | 0.356 |
| no-hyper-term | 0.929 ± 0.008 | 0.956 | 0.377 |
| plain (all off) | 0.798 ± 0.018 | 0.744 | 0.358 |
| density-0.5 / 0.1 | 0.899 / 0.826 | 0.900 / 0.733 | 0.383 / 0.349 |

- **Wave layer**: the earlier 3-seed claim reproduces and is large (retention 0.941 vs 0.808; recall 0.944 vs 0.767). Verdict: **helps memory retention in this closed-form test**, beats seed noise by a wide margin. It is the *differentiable proxy / untrained* setting only; it does not show the trained-mesh benefit (section 5 shows the trained mesh gets nothing from QIL).
 On unseen next-message loss, no-wave is slightly better (0.356 vs 0.377), so the wave layer does not help prediction in that test.
- **Hyperdimensional term**: retention 0.929 vs 0.941 without it (a gap of about 1.5 seed sd), recall slightly higher without it. Verdict: **neutral, at most a small help**; the earlier "no effect" claim is approximately right but not exactly (a 0.012 retention difference exists). I do not have evidence to recommend cutting it; I also do not have evidence that it earns its cost.
- The `ms/bit` column in that run was taken with other jobs running; it is not a valid timing.

## 6. Pruning (dense vs the project's pruning vs random sparsity at the same final connection count)

**The owner's pruning mechanism is SynapseGraph.kt** (Android, branch `claude/youthful-franklin-llrb97`; the owner confirmed this on 2026-12-04). It is Kotlin only, so the TypeScript arms below are ports of it, plus generic proxies:

- `synapse-fade` (**canonical**): a port of SynapseGraph.kt's fade/delete rule on the mesh's 56 connection blocks, with the Kotlin's layer-relative activity (inputs count as 1, every other neuron relative to the busiest of its own layer, `SynapseGraph.activity()`).
- `synapse-fade-global`: the same rule with activity relative to the single busiest neuron. **Not** the Kotlin rule. In `full.json`, runs stored before 2026-12-04 under the name `synapse-fade` used this rule, and the `@sg` controls in that file match its count; the layer-relative rows below come from the replication run (`postmerge-audit.json`, section 15).
- `port-synapse`, `-nohebb`, `-globalpeak`: a second port with regrow, without Hebbian strengthening, and with the literal global-peak activity.
- `magnitude`, `random-at` (random mask applied at the same step), `random-init` (random mask from the start), each at the same final count.

| arm | kept | test loss | diff vs dense [95% CI] | verdict |
|---|---|---|---|---|
| dense | all | 2.3569 | | |
| synapse-fade (canonical, layer-relative; replication run) | 55.6/56 blocks (0-1 deleted) | 2.3563 | -0.0006 [-0.0096, 0.0084] | within noise; barely prunes |
| synapse-fade-global (not the Kotlin rule) | 49/56 blocks (3136 entries) | 2.4594 | +0.1025 [0.0898, 0.1151] | hurts |
| magnitude @ same count as -global | 3136 | 2.3576 | +0.0007 | within noise |
| random-at @ same count as -global | 3136 | 2.3596 | +0.0027 | within noise |
| random-init @ same count as -global | 3136 | 2.3660 | +0.0091 | within noise |
| magnitude keep 0.3 | 1075 | 2.3666 | +0.0097 [0.0061, 0.0132] | gap <= seed sd: neutral |
| random-at keep 0.3 | 1075 | 2.4073 | +0.0504 | hurts |
| random-init keep 0.3 | 1075 | 2.4107 | +0.0537 | hurts |
| magnitude keep 0.1 | 358 | 2.4129 | +0.0559 | hurts |
| random-at keep 0.1 | 358 | 2.5090 | +0.1521 | hurts |
| random-init keep 0.1 | 358 | 2.4820 | +0.1251 | hurts |
| port-synapse (regrow, Hebb) | 56/56 | 2.4166 | +0.0597 [0.0125, 0.1069] | hurts; **deleted nothing** |
| port-synapse-nohebb | 50.8/56 | 2.3567 | -0.0002 | within noise |
| port-synapse-globalpeak | 7/56 | 2.7281 | +0.3712 | collapses toward the no-mixing floor |

Key controls: **magnitude beats random at the same count** (keep 0.3: -0.041 [-0.059, -0.023]; keep 0.1: -0.096 [-0.115, -0.077]), so choosing *which*
connections to keep matters at high sparsity. The global-peak variant chooses badly: `synapse-fade-global` is 0.102 [0.090, 0.113] worse than a magnitude mask with the same count,
though it removes only 7 blocks (first deletion at step 459, all 5 seeds identical). At 3,136 entries (a mild 13% prune) any sensible mask is free.
The canonical layer-relative port keeps almost everything (deleted 0/1/1/0/0 blocks over seeds 1-5), so its equal-count controls are also effectively dense
and that comparison carries no information: at 1,500 steps on this mesh, SynapseGraph's rule is too mild to test whether its choice of connections is good.

## 7. Resource cost (serial, single core, run alone)

One process at a time, pinned to core 3 (`taskset`), JIT warm-up excluded, median of 5 reps, machine 0.0% busy before the run (`--phase timing`, commit `00d8faf4`, no other job running).

| model | train ms/step [min, max] | analytic MFLOP/step | inference us/byte | persistent state (f32 bytes) |
|---|---|---|---|---|
| no-mixing | 42.3 [41.3, 47.3] | 54.7 | 36.3 | 0 |
| RNN | 52.1 [49.7, 64.9] | 67.7 | 40.6 | 160 |
| GRU | 55.5 [48.7, 58.4] | 68.4 | 42.6 | 136 |
| attention | 59.3 [57.7, 60.4] | 74.5 | 46.3 | 16,384 |
| mesh | 65.0 [61.0, 73.9] | 77.7 | 57.1 | 296 + 1,736 fixed |
| mesh-grow-N10 | 76.2 [70.2, 78.3] | 90.8 | 51.8 | 368 + 1,774 |
| attention d32 2 layers | 174.2 | 81.5 | 121.8 | 32,768 |
| attention d24 3 layers | 229.4 | 87.4 | 163.9 | 36,864 |

The mesh trains 1.10x slower per step than attention, 1.17x slower than the GRU, 1.25x slower than the RNN (analytic FLOPs 1.04x, 1.14x, 1.15x). Its state is about
8x smaller than attention's (2,032 vs 16,384 bytes). Stacked attention layers are far slower per step here (about 3-4x) and not better (section 8).
Ranges overlap between several models (single machine, 5 reps), so small differences (GRU vs RNN vs attention) are not resolved.

## 8. Attention capacity sweep and learning-rate checks

Attention variants at the mesh's complexity_bits (width, heads, 1-4 stacked layers; 5 seeds, per-variant tuned LR):
baseline attn (d32, 4 heads) 2.544; d32 1 head 2.681; 2 heads 2.577; 8 heads 2.509; d24-h4 2.507 (best by validation); d40-h4 2.531; d16-h2 2.523; 2 layers 2.543 / 2.587; 3 layers 2.560; 4 layers 2.580.
Best by validation (d24-h4) vs the mesh: mesh is 0.150 better [0.046, 0.253]. **Neither width nor depth rescues attention at this size**; head count matters more than expected
(1 head is 0.14 worse than 4). More layers did not help (and cost 3-4x time).

**Does the best LR move with the step budget?** (seed 100, validation). Best rate at 150 steps vs 3,000: attention 0.008 / 0.008; GRU 0.016 / 0.008; RNN 0.016 / 0.004; mesh 0.016 / 0.008.
The 3,000-step best is never above the 150-step best. The regret of using the 150-step rate at 3,000 steps: attention 0.000, GRU 0.016, mesh not measurable and RNN not measurable (the 150-step rate is outside the 3,000-step grid, which only tried 3 rates).

## 9. Predictions scored (from `PREDICTIONS.md`, written first)

| Prediction | Result | Score |
|---|---|---|
| attn 2.5 (2.3-2.8) | 2.544 | right |
| GRU 2.3 (2.1-2.6) | 2.130 | slightly better than the range |
| RNN 2.4 (2.2-2.7) | 2.151 | better than the range |
| mesh 2.35 | 2.357 | right |
| no-mixing worst row, ~2.9 | 2.727, tied with mesh-no-carry | worst by a tie; level lower than guessed |
| mesh beats attention by 0.1-0.3 | 0.187 | right |
| mesh vs GRU: GRU better or tied (P(mesh wins) 25%) | GRU better by 0.227 | right |
| mesh vs RNN within noise | RNN better by 0.207 | **wrong** |
| mesh-nocarry near no-mixing | identical | right |
| frozen mixing close to mesh | 2.671, close to nocarry | **wrong** |
| matched compute does not flip the GRU verdict | does not flip | right |
| complexity_bits within 1% of params x precision | 0.7% | right |
| 8-bit costs <= +0.01 | <= +0.0007 | right |
| 4-bit degradation 0.05-0.4, order mesh < GRU < RNN < attention | 0.079 / 0.113 / 0.143 / 0.167 | right (exact order) |
| size sweep: mesh gains flatten first | attention flattens first (alpha 0.016), mesh is in the middle | **wrong** |
| Vale, input flag, QIL-vs-off, drive-3 within noise | all within noise or <= seed sd | right |
| QIL proxy vs learned taps: learned better by < 0.01 | learned better by 0.011, gap <= seed sd | about right |
| MoE vs off: within noise | MoE **hurts** by 0.079 | **wrong** |
| grow-N10 small gain beating noise | gain 0.028, not beyond noise | direction right, size not significant |
| all mechanisms vs all off within noise | all-off better by 0.077 | **wrong** (driven by MoE) |
| HD term: no effect (<0.02) | 0.012 retention | right (small effect) |
| wave layer: direction reproduces | 0.941 vs 0.808 | right |
| pruning: magnitude keep 0.3 within noise of dense | +0.010, gap <= sd | right |
| random-init keep 0.3 worse by 0.02-0.06 / keep 0.1 hurts | +0.054 / +0.125 | right |
| magnitude vs random-at within noise or < 0.02 | magnitude better by 0.041 (0.3) and 0.096 (0.1) | **wrong** |
| port (activity-relative) deletes 2-20 blocks | fade port 7; the regrow port with Hebb 0, without Hebb 5 | right for 2 of 3 variants |
| port vs dense within noise | fade +0.103 hurts; regrow+Hebb +0.060 hurts | **wrong** |
| port vs magnitude/random at the same count within noise | fade is 0.10 worse | **wrong** |
| global-peak port collapses (<10 blocks) | 7 blocks, loss 2.728 | right |
| port without Hebb same as with | -0.060 apart (Hebb hurts) | **wrong** |
| attention capacity best within noise of baseline | d24-h4 -0.037, within sd | right |
| head count has no effect | 1 head is 0.14 worse; 8 heads 0.04 better | **wrong** |
| best LR at 3,000 <= at 150 steps | true for all four | right |
| regret of 150-step rate < 0.02 | attn 0.000, GRU 0.016 | right where measured |
| mesh slower than GRU/RNN by >20% | 1.17x GRU, 1.25x RNN | half right |
| analytic FLOP ratios predict time ratios within 40% | 1.04 vs 1.10, 1.14 vs 1.17, 1.15 vs 1.25 | right |
| persistent state ~8x less than attention | 8.1x | right |
| Stage 1: exact head beats unigram by 0.10-0.15 | 0.092 [0.068, 0.116] | slightly smaller |
| shipped hand-set head within +/-0.02 of unigram | -0.0055 | right |
| blend better than n-gram alone | blend is 0.021 **worse** [0.013, 0.029] | **wrong** |

## 10. Stage 1: shipped trainer with exact gradients (60,000 characters, 3 epochs, 5 seeds; `benchmarks/results/shipped_trainer/exact_ec239a9841.json`)

The shipped trainer (`NeuroclawTrainer`) changes none of the mesh weights or input projection with its hand-set update (0 changed entries; only biases and the output
projection move, by 11% and 3%). With `exactGradients` on, all four parameter groups change. The head on its own scores 3.222 vs the unigram 3.314: -0.092 [-0.116, -0.068].
The shipped hand-set head scores 3.308 (-0.0055 vs the unigram, i.e. nothing).
**But `predict()` stays n-gram dominated: the n-gram alone scores 2.404, far better than any head; the blend of n-gram and trained head scores 2.425, 0.021 [0.013, 0.029] worse than the n-gram alone,
and 0.023 better than the same blend with the unigram as the control.** So the head learns something real (more than a unigram) but adds nothing on top of the n-gram tables. Defaults are unchanged (`exactGradients` false, `predictMode` 'ngram').
Exact gradients are checked against finite differences (`benchmarks/elastic_grad.test.mjs`).

## 11. Verdict per feature

| Feature | Verdict | Beats seed noise? | Notes |
|---|---|---|---|
| Mesh (carried state + learned mixing) vs attention | **helps** | yes (0.187 [0.120, 0.255]) | at this size, byte-level, complexity-matched |
| Mesh vs GRU / RNN | **hurts** | yes (0.227 / 0.207) | the decisive control; mesh does not survive it |
| Carried state | **helps** a lot | yes (0.370) | without it the mesh equals no mixing |
| Vale | neutral | no | wired into learning, not shown to help; a flat 0.5 value hurts (+0.053) |
| QIL proxy (fixed phases) | neutral | no | learned taps of the same size do 0.011 better, gap <= sd |
| MoE routing proxy | **hurts** | yes (0.079) | switching it off is the largest single improvement |
| Input-source flag | neutral | no | |
| Extra neurons (skills-as-neurons proxy) | neutral to small help | no (-0.028 [-0.065, 0.010]) | costs 17% more train time |
| Wave layer (closed-form, untrained mesh) | **helps retention** | yes (0.941 vs 0.808) | not shown for the trained mesh |
| Hyperdimensional term (closed-form) | neutral / at most small help | borderline (0.012) | |
| Pruning: magnitude, same count | neutral at 0.3, hurts at 0.1 | | beats random at the same count |
| Pruning: the SynapseGraph port (layer-relative, canonical) | neutral; barely prunes | no (-0.0006) | the global-peak variant hurts (+0.103) |
| Exact-gradient trainer head | learns, adds nothing to `predict()` | yes vs unigram | n-gram dominates |

**Recommendation (the owner decides):** consider taking the MoE routing proxy out of the default path (it costs 0.08 nats/byte and does not pay for itself in this test);
do not read the mesh-vs-attention win as evidence against recurrent baselines; keep Vale/QIL/flags as flags (nothing to cut or keep on this evidence).

## 12. What is proven and what is not

**Supported by the stored results:** the ordering GRU < RNN < mesh < attention at this scale and these budgets; the carry/learned-mixing dependence; MoE and the all-on stack hurting; the quantisation ordering; the pruning controls; the n-gram dominance of `predict()`; bit-exact reproducibility of two stored runs after the repairs and the merge.
**Not shown:** anything about scale beyond ~330k parameters or beyond a few thousand steps; any effect of Vale, QIL, the input flag or skills-as-neurons; that the mesh fails or succeeds on tasks other than byte-level language modelling of this one corpus; that SynapseGraph.kt in the Android engine behaves like its TypeScript port, or that its rule prunes meaningfully at longer training; the sampling QIL (only the differentiable proxy is tested); results for a larger or different tokenisation (there is none by design).

## 13. Assumptions and limits (all of them I know of)

1. One text corpus, one split, byte-level, 1,500 steps, batch 8, window 64. No other data.
2. The mesh is a hand-written float64 model in `benchmarks/lib/tiny-lm.mjs`, not the shipped `ElasticCoreBlock` itself; the Stage-1 trainer test uses the real block. How faithfully the proxy matches the shipped block is checked only by the equivalence checks in `--selfcheck`.
3. MoE, QIL, and skills-as-neurons are **proxies** (routing by frozen random signatures, fixed or learned phase taps, extra neurons). The real QIL samples randomly and was not tested.
4. The learning-rate grid for the stored `lr` runs (from `734011cb`) differs from main's grid; the union is used. Tuned per model on validation with seed 100, evaluation seeds 1-5. Several size-sweep rates come from a shared table, not per-model tuning.
5. Some parts used fewer seeds than 5: size sweep (2), quantisation at 4/16/32-bit with fixed complexity (3). They are labelled where reported.
6. The 4-parallel-job `ms/step` numbers are throughput only; only section 7 is a timing result.
7. The results are MIXED across commits (section 1); each run records its own.
8. The closed-form ablation's own `ms/bit` was not run alone and should not be used.
9. Ledger-Vale updates per run were 0 in these runs, so "ledger" and "static" Vale are nearly the same arm.
10. The pruning ports follow SynapseGraph.kt's constants but not its hub routing, low-rank compression or regrowth (except the second port, which adds regrow).
11. No third-party code was added. `node scripts/check-no-third-party.mjs` reports the accepted 533-finding baseline, none from the files changed here.
12. `tsc` and `npm install` are not available in this environment; the backend was compiled with the global `tsc` into a scratch folder (type errors from missing Node typings only; emit works). vitest was not run; Node's built-in test runner was.
13. The outside-review package (step 14) is not posted anywhere, and needs the owner's yes.

## 14. Commands

```
node scripts/build-backend.mjs            # or the scratch-dist build described in assumption 12
node benchmarks/mesh_vs_attention.mjs --selfcheck
node --test benchmarks/*.test.mjs         # ELASTIC_DIST=<dist> for elastic_grad.test.mjs; 23 tests pass
for ph in lr exp1 exp5 exp3 exp4 cap abl prune lrshift; do node benchmarks/harness.mjs --phase $ph --jobs 4 --file full --dist <dist>; done
node benchmarks/harness.mjs --phase timing --file full --dist <dist>      # alone, last, pinned core
node benchmarks/harness.mjs --phase report --file full --dist <dist>
node benchmarks/ablation.mjs --dist <dist> --seeds 1,2,3,4,5 --out benchmarks/results/ablation-5seed --jobs 4
node benchmarks/shipped_trainer_exact.mjs --chars 60000 --epochs 3 --test-chars 3000 --seeds 1,2,3,4,5 --dist <dist>
```

## 15. Independent replication (post-merge audit, 2026-12-04)

A second session ran the whole plan again from scratch, separately from the run above (formerly `REPORT-postmerge-audit.md`, PR #1030).
Raw runs: `benchmarks/results/harness/postmerge-audit.json`; its report output: `benchmarks/results/harness/postmerge-audit.report.txt`.
It was produced by the harness at commit `27652981` (in this file's git history); main's `harness.mjs` now carries the same
layer-relative `synapse-fade` arm and the `synapse-fade-global` variant. 51 runs come from `734011cb` and 330 from `27652981`; that commit
changed only the pruning port, so only prune-phase arms differ. All trees were clean.

**It agrees with this report.** At matched complexity_bits: mesh 2.357, GRU 2.134, RNN 2.151, attention 2.544; paired mesh - GRU
+0.223 [0.186, 0.260] (here: +0.227), mesh - attention -0.187 [-0.255, -0.120] (here: -0.187). Carry off = no mixing (2.727), frozen
mixing 2.671. MoE off -0.079, all mechanisms off -0.077; learned Vale is no better than static. 8-bit is free; at 4-bit the mesh degrades
least (+0.079 vs GRU +0.148, RNN +0.143, attention +0.167). Size sweep: the mesh beats attention at every level and trails GRU/RNN from
level 3 up. Serial timing (core 0, 3 seeds): attention 52.3 ms/step, GRU 45.4, RNN 46.9, mesh 55.4. The live-engine ablation
(wave layer 0.941 vs 0.808) reproduced to the last digit; its duplicate folder was dropped and `results/ablation-5seed/` is the copy kept.

**Where it adds something:** the pruning port. The replication ran SynapseGraph's rule with the Kotlin's layer-relative activity, which
this report's first run did not; that is the canonical `synapse-fade` row in section 6.

**Audit of the merges it checked (#1008, #1010, #1011, #1012).** #1010 added opt-in hub topology only; default behaviour is bit-identical.
#1012 wired the referee into the default `learn()` and curiosity, which changes default behaviour; that was approved by the owner on
2026-11-28 (`Ideas.md`) and stays. Known limit: the referee's quarantine shelf is in memory only and nothing calls `releaseHeldClaims()`
yet, so held claims are lost on restart. Pre-existing test failures (platform, training, vitest availability) were not introduced by these
PRs. The third-party check stays at the accepted 533-finding baseline.

**Not tested by either run:** skills-as-mesh-neurons (no implementation exists), the hyperdimensional term and wave layer inside the trained
mesh, per-arm learning-rate tuning for ablations, more than one corpus, anything at GPU scale.

