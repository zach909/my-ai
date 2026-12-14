# The brutal benchmark: does the mesh earn its place?

Pre-registered 2026-12-04, before any evaluation-seed run of the `hard` phase finished. One question, one test, fixed pass/fail rules.

**Honesty note on timing.** This was written after the learning-rate tuning runs (validation split, seed 100, 1,500 steps) had partly
landed. Those showed GRU about 1.84 val and mesh-MoE-off about 2.08 val. The predictions below were made knowing that. No test-split number
from an evaluation seed (1-5) had been seen.

## The question

The mesh lost to the GRU by 0.227 nats/byte at about 23k parameters and 1,500 steps (`REPORT.md`). The report also said the larger models were
undertrained. The brutal version removes every excuse I could think of and asks again:

- **Bigger:** level 4, about 75k parameters, 8-bit complexity-matched (mesh 599,752 bits, GRU 602,064, RNN 600,912: within 0.4%).
- **Longer:** 6,000 steps at batch 8 (4x the earlier budget; about 3.1M training bytes, about 2.2 passes over the 1.4 MB training split).
- **Best mesh setting:** the full mesh and the mesh with MoE routing off (the only flag that clearly hurt at level 3).
- **Each model tuned:** learning rate from {0.002, 0.004, 0.008, 0.016, 0.03, 0.06}, chosen on the validation split with tuning seed 100.
  (The grid first stopped at 0.008. Both mesh variants chose 0.008, the edge of the grid, so I stopped before any evaluation run
  finished and widened it for every model, so the mesh is not held back by an untested higher rate. The mesh then chose 0.03, again the edge, so 0.06 was added too.)
- **Held out:** scored on the test split (112,609 bytes of docs/wiki files the models never trained on), nats per byte.
- **5 evaluation seeds (1-5), paired**, t-based 95% CI.

And it adds a bar that does not depend on any neural baseline: **a count table.** A byte 5-gram with Witten-Bell smoothing, built from
the same training split, scores **1.755** nats/byte on the same test split; brotli with the training split as context scores **1.724**
(`reference_points.mjs`, `REFERENCES.md`). A learned model that cannot beat a lookup table on held-out text is not yet learning more
than short-range statistics.

## Pass / fail rules (fixed now)

The mesh (its better variant by validation loss, chosen before looking at test) **passes** only if all three hold:

1. **Beats the GRU:** mesh - GRU paired test difference < 0, with the 95% CI excluding 0.
2. **Beats the RNN:** same rule against the plain RNN.
3. **Beats the count table:** mean test loss < 1.755 (the byte 5-gram).

Ties within noise count as a fail for the mesh: the burden of proof is on the new architecture. Passing 1 and 2 but not 3 is reported as
"beats recurrent baselines, still below a lookup table".

## Predictions (written before evaluation results)

| quantity | prediction | confidence |
|---|---|---|
| GRU test loss | 1.80-1.95 | 70% |
| mesh (better variant) test loss | 2.00-2.20 | 70% |
| mesh - GRU | +0.10 to +0.30 (GRU better, CI excludes 0) | 85% |
| mesh - RNN | RNN better, CI excludes 0 | 75% |
| mesh-MoE-off vs full mesh | MoE off better by 0.02-0.10 | 60% |
| any model beats the 5-gram (1.755) | no | 75% |
| **mesh passes the brutal benchmark** | **no** | **90%** |

## Commands

```
node benchmarks/reference_points.mjs
node benchmarks/harness.mjs --phase hard --jobs 4 --file hard --dist <built dist>
node benchmarks/harness.mjs --phase hard-report --file hard --dist <built dist>
```

## Results

Filled in after the runs finish, below this line, without editing anything above it.

### Results (2026-12-05, `benchmarks/results/harness/hard.json`)

Level 4, 6,000 steps, batch 8, 5 evaluation seeds, test split (112,609 bytes), nats/byte, mean ± sd:

| model | params | complexity_bits | LR (val, seed 100) | test loss | train loss (last 50 steps) |
|---|---|---|---|---|---|
| GRU | 75,258 | 602,064 | 0.004 | **1.7673 ± 0.0046** | 1.531 |
| RNN | 75,114 | 600,912 | 0.004 | 1.8042 ± 0.0061 | 1.600 |
| mesh, MoE off | 74,640 | 598,744 | 0.03 | 1.9217 ± 0.0092 | 1.733 |
| mesh (all on) | 74,640 | 599,752 | 0.03 | 1.9987 ± 0.0097 | 1.837 |
| byte 5-gram (count table, not trained) | - | - | - | 1.7554 | - |

Paired differences (negative = first is better), 95% CI:

| comparison | diff [95% CI] |
|---|---|
| mesh-MoE-off - GRU | **+0.1543 [0.1378, 0.1709]** |
| mesh-MoE-off - RNN | +0.1174 [0.1043, 0.1306] |
| mesh - GRU | +0.2314 [0.2178, 0.2450] |
| mesh - RNN | +0.1945 [0.1829, 0.2061] |
| GRU - RNN | -0.0369 [-0.0473, -0.0265] |
| mesh-MoE-off - mesh | -0.0771 [-0.0972, -0.0569] |

**Verdict: the mesh fails the brutal benchmark on all three rules.** Its better variant (MoE off, chosen by validation loss 1.82 vs 1.92)
is 0.154 nats/byte behind the GRU and 0.117 behind the plain RNN, both far outside noise, and 0.166 behind the 5-gram count table.
No model beat the count table: the GRU came closest (1.767 vs 1.755). Size and training budget did not close the gap: at level 3
the mesh trailed the GRU by 0.227 (all on); at level 4 with 4x the training it trails by 0.231 (all on) and 0.154 (MoE off).
MoE routing hurts again (0.077), the same size as at level 3.

### Predictions scored

| prediction | result | score |
|---|---|---|
| GRU 1.80-1.95 | 1.767 | wrong (better than predicted) |
| mesh (better variant) 2.00-2.20 | 1.922 | wrong (better than predicted) |
| mesh - GRU +0.10 to +0.30, CI excludes 0 | +0.154 [0.138, 0.171] | right |
| RNN beats the mesh, CI excludes 0 | +0.117 [0.104, 0.131] | right |
| MoE off better by 0.02-0.10 | 0.077 | right |
| no model beats the 5-gram | GRU 1.767 vs 1.755 | right (narrowly) |
| the mesh fails | fails all three rules | right |

## Improvement rounds and the final sealed test (pre-registered before the final run)

Six rounds at level 3 (1,500 steps), judged on the **validation split only** (up to 4 tuning seeds, LR grid per arm), each mesh variant
against a GRU matched to its own complexity_bits. Every variant is an opt-in flag in `lib/tiny-lm.mjs`, off by default and
gradient-checked; the shipped mesh maths is unchanged. Results: `results/harness/improve.json`, `--phase improve-report --round N`.

| round | what was tried (on top of MoE off) | best mesh val | its matched GRU val | outcome |
|---|---|---|---|---|
| 1 | all-neuron readout; per-neuron gate; input into every neuron; all three | 2.167 (input to every neuron) | 2.106 | input-to-every-neuron is the one clear gain (base 2.239) |
| 2 (2 seeds) | input-everywhere + per-neuron gate / self blocks | 2.185 (input-everywhere alone) | 2.109 | gate and self blocks on top did not help |
| 3 (2 seeds) | + all-neuron readout; gate starting open; 1 or 3 ticks | 2.185 (unchanged) | 2.109 | none helped |
| 4 (2 seeds) | per-value gates from the input, or from the input and the neuron's own state; + self blocks | 2.155 (state gates from 0.5 + self blocks = "S") | 2.128 | new best |
| 5 (4 seeds) | S; S without fixed vale; S without the driven neuron | 2.161 (S) | 2.122 | S stays best |
| 6 (4 seeds) | shapes of S: 4x16, 16x4, 12x6 neurons x state, 1 tick | 2.161 (S, 8x8) | 2.122 | S stays best; narrower neurons are much worse |

**Caveat on the GRU column.** The matched GRUs differ in shape per arm, and their validation loss varies by about 0.08 between
neighbouring sizes (2.04 to 2.13 for 24k to 27k parameters). S happened to be matched to one of the weaker GRU shapes; against the
typical GRU at that size its gap is closer to 0.06-0.09 than to 0.04. The final test uses the same matching rule as everything before it.

**Final sealed test (run once).** Mesh S at the level-4 width (d 64, 12 neurons x 12 state values, hidden 256, flags: inject all, state
gate from 0.5, self blocks, MoE off) against a GRU matched to its complexity_bits, both re-tuned on validation with seed 100, then
6,000 steps x 5 seeds on the test split. Command: `node benchmarks/harness.mjs --phase final --jobs 4 --file final --dist <dist>`.

**Prediction:** the GRU still wins, by 0.04 to 0.15 nats/byte with the CI excluding 0 (70%); the mesh wins (10%); a tie within noise (20%).
The mesh S also beats the earlier mesh (MoE off, 1.922) by at least 0.05 (75%). Same pass rules as above.

### Final sealed test results (2026-12-05, `benchmarks/results/harness/final.json`)

| model | params | complexity_bits | LR (val) | test loss (5 seeds) | val loss |
|---|---|---|---|---|---|
| GRU matched to S | 81,744 | 653,952 | 0.004 | **1.7959 ± 0.0019** | 1.687 |
| mesh S | 81,696 | 655,192 | 0.016 | 1.8384 ± 0.0116 | 1.722 |

mesh S - GRU: **+0.0425 [0.0281, 0.0569]**, beats seed noise. **The improved mesh still loses, and fails all three rules**
(GRU, and by extension the RNN at 1.804 and the 5-gram at 1.755).

What did improve: S scores 1.838 against 1.922 for the earlier best mesh (MoE off) on the same test split and seeds, 0.084 better,
and its gap to a size-matched GRU shrank from 0.154 to 0.043 (to 0.071 against the stronger GRU shape from the first run, 1.767).

Predictions: GRU wins by 0.04-0.15 with the CI excluding 0 (right, 0.0425); S beats the old mesh by at least 0.05 (right, 0.084).

**This test split is now spent for choosing anything.** Any further round needs a fresh held-out set that no decision has touched.

## Second sealed test (set up 2026-12-05, before any run on it)

The owner asked to keep improving until the mesh wins. Because the first test split has been used for a decision, later rounds use a
fresh split: `NEUROCLAW_BENCH_SPLIT=v2` sets the old test files aside (unused), makes files with index % 10 = 2 (under 100 KB) the new
test set (9 files, 124,832 bytes), keeps validation unchanged (92,170 bytes) and trains on the rest (1,280,416 bytes).
`NEUROCLAW_BENCH_SEAL=1` stops every run except the final phase from even evaluating the test split. The same three rules apply,
with the byte 5-gram recomputed on the new split at the end.

### Rounds 7-8 on the v2 split (validation only, test sealed, 4 tuning seeds)

| round | arm | params | mesh val | its matched GRU val | mesh - matched GRU |
|---|---|---|---|---|---|
| 7 | S | 25,056 | 2.1954 | 2.1488 | +0.047 |
| 7 | S + all-neuron readout | 26,848 | 2.1845 | 2.1315 | +0.053 |
| 7 | S without the flag dimension ("SN") | 25,056 | 2.1819 | 2.1488 | +0.033 |
| 7 | S, d 28, 9 state values | 23,316 | 2.1810 | 2.1062 | +0.075 |
| 7 | S, d 24, 10 state values | 21,992 | 2.1901 | 2.1305 | +0.060 |
| 8 | SN + reset gate (new flag `rgate`) | 26,144 | **2.1653** | 2.0848 | +0.081 |
| 8 | SN + reset gate, 7 state values | 24,496 | 2.2023 | 2.1018 | +0.101 |
| 8 | SN + reset gate, 7 neurons | 24,840 | 2.1759 | 2.1018 | +0.074 |

`rgate` is a GRU-style reset gate on what each neuron sends to the others (`r = sigmoid(b + U*input + R*own state)`, message =
`r * state`). It is off by default and gradient-checked. It gives the best mesh validation loss so far (2.165, 0.017 better than SN),
at 4% more parameters; the parameter-neutral version (7 neurons) is only 0.006 better, which is within seed noise.

**The matched-GRU confound is now bigger than every mesh change.** Neighbouring GRU shapes score from 2.085 to 2.149 on validation at
23k-26k parameters, a spread of 0.064, while all mesh changes since round 5 moved the mesh by less than 0.03. The small gaps in round 7
(+0.033) came from SN being matched to the weakest GRU shape (25,200 params, 2.149), not from the mesh catching up. Against the best
GRU at or below its size, the best mesh is behind by about **0.08 nats/byte** (2.165 vs 2.085), and that gap has not shrunk since round 4.

**Rule change for the second sealed test (stronger baseline, decided before it is run):** the GRU is the best of several GRU shapes at
or below the mesh's complexity_bits, chosen on validation, not one shape from the matching rule. A mesh win against one unlucky GRU
shape would not mean anything.

### Round 9: structural changes (v2 split, validation only, test sealed, 4 tuning seeds)

Hypothesis: the mesh loses because it reads each byte through only SD = 8 tanh values and exposes only the SD-value mean to the output,
while a GRU sees the full embedding and exposes its whole state. New opt-in flag `wide` (off by default, gradient-checked): every neuron
reads the full byte embedding through its own d x SD map at every tick. The report now also prints the best GRU of any shape trained in
rounds 7+ at or below the arm's complexity_bits.

| arm (all on SN) | params | mesh val | matched GRU val | mesh - matched GRU | best GRU at or below its bits | mesh - best GRU |
|---|---|---|---|---|---|---|
| wide | 27,104 | 2.1911 | 2.0589 | +0.132 | 2.0703 | +0.121 |
| wide, no inject-all | 26,592 | 2.1741 | 2.0703 | +0.104 | 2.0848 | +0.089 |
| reset gate + wide | 28,192 | 2.1730 | 2.0918 | +0.081 | 2.0589 | +0.114 |
| reset gate + wide + all-neuron readout | 29,984 | **2.1137** | 2.0209 | +0.093 | 2.0589 (27k; no GRU between 27k and 30k was run) | (+0.093 vs its 30k match) |

**The hypothesis is mostly wrong.** Wide input alone does not help (2.191 vs SN 2.182). The all-neuron readout gives the best mesh so
far (2.114), but a GRU given the same extra parameters improves just as much (2.021 at 30k), so the gap stays at about 0.09.

**Where this leaves the improvement loop.** Since round 4, every mesh variant, small gate or structural change, has landed 0.07 to 0.10
nats/byte behind a GRU of the same size on validation. Mesh changes buy gains that a GRU gets from the same parameters. No variant comes
close to beating the GRU on validation, so the second sealed test has **not** been run: spending it now would only confirm a known loss.

### Round 10: sparse wiring, one tick (v2 split, validation only, test sealed, 4 tuning seeds)

Hypothesis: a mesh can drop source-to-target blocks and spend the saving on more neurons, so its state grows while its mixing weights
do not; a GRU's recurrent matrix is dense. New opt-in flag `maskExact` (off by default, gradient-checked): `density` keeps exactly
round(P x density) blocks, random per seed, so every seed has the same size; complexity_bits charges log2 C(P, k) for the choice.
Base B = SN + reset gate (8 x 8, 2 ticks per byte, val 2.1653 in round 8).

| arm | params | mesh val | mesh - matched GRU | mesh - best GRU at or below its bits |
|---|---|---|---|---|
| B + all-neuron readout | 27,936 | 2.1876 | +0.089 | +0.129 |
| B, one tick per byte (K 1) | 26,144 | **2.1465** | +0.070 | **+0.066** |
| B, 12 neurons, 45% of blocks | 32,640 | 2.1690 | +0.080 | +0.110 |
| B, 16 neurons, 25% of blocks | 41,184 | 2.1630 | +0.131 | +0.131 |
| B, 16 neurons, 25% of blocks, all-neuron readout | 45,024 | 2.1505 | +0.091 | +0.130 |

**Sparse wiring does not help.** Twice the state at the same mixing weights scores about the same as the dense 8 x 8 mesh, while
the per-neuron gates make the sparse meshes bigger, so they are matched to stronger GRUs.

**One tick per byte is the best mesh yet** (2.147, 0.019 better than two ticks, at half the mesh compute) and the smallest honest gap
so far (+0.066 against the best GRU at or below its size). It is still nowhere near a win, so the second sealed test stays unspent.

### Round 11: building on one tick per byte (v2 split, validation only, test sealed, 4 tuning seeds)

Base B1 = B with one tick per byte (round 10's best).

| arm | params | mesh val | mesh - matched GRU | mesh - best GRU at or below its bits |
|---|---|---|---|---|
| B1 | 26,144 | 2.1544 | +0.067 | +0.100 |
| B1 + wide input + all-neuron readout | 29,984 | **2.0905** | +0.079 | +0.058 |
| B1, 6 neurons x 10 values | 26,204 | 2.1588 | +0.072 | +0.104 |
| B1 without self blocks | 25,632 | 2.1587 | +0.104 | +0.104 |
| B1, embedding 28 | 22,836 | 2.1850 | +0.084 | +0.084 |

**The best mesh yet is B1 + wide + concat (2.0905)**, but a GRU of the same size scores 2.011, and the best GRU at or below its size
scores 2.033. No arm in this round got closer to the GRU than the earlier rounds.

**Two cautions.** B1 is the same configuration as round 10's B-K1, yet scored 2.1544 here against 2.1465 there, so differences under
about 0.01 between arms are noise. And a GRU shape found this round (d 28, H 42, 25,662 params, 2.055) beats every earlier GRU at
that size, which widened the honest gap for the 26k meshes to about 0.10.

**After 11 rounds the gap to a same-size GRU stays at 0.06 to 0.10 nats/byte on validation**, whatever the mesh change. The second
sealed test stays unspent.

### Round 12: gates that read every neuron (v2 split, validation only, test sealed, 4 tuning seeds)

Hypothesis: the mesh's state gate and reset gate read only their own neuron's state, while a GRU's gates read the whole hidden state.
New opt-in flag `gateAll` (off by default, gradient-checked): both gates read every neuron's state. C = B1 + wide input + all-neuron
readout (round 11's best), rerun as the control; it reproduced exactly (2.0905).

| arm | params | mesh val | matched GRU val | mesh - matched GRU | best GRU at or below its bits | mesh - best GRU |
|---|---|---|---|---|---|---|
| C | 29,984 | 2.0905 | 2.0111 | +0.079 | 2.0325 | +0.058 |
| C + gateAll | 37,152 | **2.0220** | 2.0013 | +0.021 | 1.9746 | +0.047 |
| B1 + gateAll | 33,312 | 2.1004 | 1.9746 | +0.126 | 2.0144 | +0.086 |
| C + gateAll, no self blocks | 36,640 | 2.0382 | 2.0520 | **-0.014** | 1.9746 | +0.064 |

**gateAll is the biggest single mesh gain since round 1** (0.069 on C), but it costs 7,000 parameters, and a GRU with 3,700 more
parameters than C improves by about as much (1.975 at 33,708).

**The one negative gap is not a win.** C + gateAll without self blocks beats its matched GRU (shape d 32, H 52 at 36,734 params, 2.052)
by 0.014. But that GRU shape is a weak one: a smaller GRU (33,708 params) scores 1.975, which is 0.064 better than this mesh. This is
the same matched-GRU confound as round 7, and it is why the envelope column exists. Against the best GRU at or below its size, every
mesh still loses by 0.047 or more.

### Rounds 13-14: trimming gateAll, and a GRU frontier (v2 split, validation only, test sealed, 4 tuning seeds)

**Round 13** trimmed C + gateAll back toward 30k parameters (G = B1 + wide + concat + gateAll; no inject-all, no self blocks, 7 state
values, embedding 28, 7 neurons). **Round 14** trained 11 more GRU shapes between 30k and 37k parameters, because the earlier envelope had
no GRU between 30,356 and 33,708 parameters, and a mesh landing in that hole looked closer than it was. The meshes with gateAll had picked
the lowest mesh learning rate (0.008), so they were also run at 0.004. It was worse for every arm, so the grid edge did not hide a better mesh.

GRU frontier, best LR, mean of 4 tuning seeds (validation nats/byte):

| GRU params | 29,904 | 31,368 | 31,984 | 33,240 | 33,708 | 34,560 | 36,252 | 37,444 |
|---|---|---|---|---|---|---|---|---|
| best val | 2.0020 | 1.9836 | 1.9972 | 1.9865 | 1.9746 | 1.9885 | 1.9714 | 1.9533 |

Every mesh against the best GRU at or below its parameter count:

| mesh | params | val | best GRU at or below | gap |
|---|---|---|---|---|
| G, 7 neurons, no inject-all | 33,096 | 2.0556 | 1.9836 | +0.072 |
| G, 7 state values | 33,344 | 2.0522 | 1.9836 | +0.069 |
| G, embedding 28 | 33,364 | 2.0475 | 1.9836 | +0.064 |
| G, no inject-all, no self blocks | 36,128 | 2.0258 | 1.9746 | +0.051 |
| G, no inject-all | 36,640 | 2.0253 | 1.9714 | +0.054 |
| C + gateAll (round 12) | 37,152 | **2.0220** | 1.9714 | **+0.051** |

**Result.** The gap round 13 first showed (+0.033) was the hole in the GRU sizes. Against the full frontier the best mesh is 0.051 behind,
and the trimmed 33k meshes are 0.064 to 0.072 behind. GRU shapes of almost the same size still differ by up to 0.08 (2.051 vs 1.975 at
33-34k), so any future mesh "win" must be checked against this frontier, never against one matched shape.

**After 14 rounds:** the best mesh went from 2.239 (round 1 base, level 3) to 2.022, a large improvement, but the GRU improves just as
much from the same parameters. The gap to the best same-size GRU has stayed between 0.05 and 0.10 since round 4. The sealed test stays unspent.

### Round 15: gates that read the byte embedding (v2 split, validation only, test sealed, 4 tuning seeds)

Hypothesis: the mesh's gates read the 8-value injection, while a GRU's gates read the full input. New opt-in flag `gateWide` (off by
default, gradient-checked): each gate also reads the full byte embedding through its own d x (N x SD) map. G0 = round 13's G without
inject-all and self blocks (36,128 params, 2.0258). Five more GRU shapes (38k-41k) extend the frontier past the largest arm.

| mesh | params | val | best GRU at or below | gap |
|---|---|---|---|---|
| G0 (round 13) | 36,128 | 2.0258 | 1.9746 | +0.051 |
| G0 + gateWide, 7 state values | 36,144 | 2.0218 | 1.9746 | +0.047 |
| G0 + gateWide, embedding 28 | 35,924 | 2.0332 | 1.9746 | +0.059 |
| G0 + gateWide, 7 neurons | 36,232 | 2.0346 | 1.9746 | +0.060 |
| G0 + gateWide | 40,224 | **1.9895** | 1.9476 (39,456) | **+0.042** |

**At equal size gateWide does not help** (2.0218 vs 2.0258, inside the ~0.01 noise between rounds). The full-size arm is the best mesh
so far (1.9895) and the smallest gap so far (+0.042), but that gain comes from 4,000 more parameters, and the GRU frontier also keeps
falling (1.948 at 39k). After 15 rounds the mesh is 0.04 to 0.06 behind the best GRU at its size.

### Round 16: no driven neuron (v2 split, validation only, test sealed, 4 tuning seeds)

With wide input every neuron already reads the byte, so the driven neuron (its state overwritten by the input every byte) spends one
neuron of eight on a copy of the input. `drive: 0` (an existing option) frees it for memory. G1 = G0 + gateWide (round 15, 1.9895).

| mesh | params | val | best GRU at or below | gap |
|---|---|---|---|---|
| G1 (round 15) | 40,224 | 1.9895 | 1.9476 | +0.042 |
| G1, no driven neuron | 40,224 | **1.9661** | 1.9476 | **+0.019** |
| G1, no driven neuron, 7 state values | 36,144 | 2.0027 | 1.9746 | +0.028 |
| G1, gates start at 0.7 | 40,224 | 2.0125 | 1.9476 | +0.065 |
| G1, no driven neuron, gates start at 0.7 | 40,224 | 1.9990 | 1.9476 | +0.051 |

**Dropping the driven neuron is the biggest gain at equal size since round 12** (0.023 at 40k, 0.019 at 36k against round 15's
equal-size arm), and it halves the gap to the GRU frontier: +0.019 at 40k, +0.028 at 36k. Gates starting more closed (0.7) hurt.
The mesh still loses, but the gap is now about twice the ~0.01 noise between rounds, not five to ten times it.

### Round 17: what still pays in the no-driven-neuron mesh (v2 split, validation only, test sealed, 4 tuning seeds)

D = G1 with no driven neuron (round 16, 1.9661 at 40,224 params, +0.019). Each arm removes or adds one part. Five more GRU shapes
(41k-46k) extend the frontier: the best GRU there is 1.9228 at 43,980 params.

| mesh | params | val | best GRU at or below | gap |
|---|---|---|---|---|
| D (round 16) | 40,224 | **1.9661** | 1.9476 | **+0.019** |
| D without gateWide | 36,128 | 2.0017 | 1.9746 | +0.027 |
| D without the reset gate | 33,504 | 2.0084 | 1.9836 | +0.025 |
| D + self blocks | 40,736 | 1.9723 | 1.9476 | +0.025 |
| D + inject-all | 40,736 | 1.9871 | 1.9476 | +0.040 |
| D, 9 neurons | 44,600 | 1.9636 | 1.9228 | +0.041 |
| D, 9 state values | 44,704 | 1.9546 | 1.9228 | +0.032 |

**D stays the best mesh.** Without gateWide or the reset gate it is smaller and lands 0.025 to 0.027 behind the frontier, about as
close as D. Self blocks and inject-all now hurt slightly. Growing D (9 neurons or 9 state values) helps the mesh less than the same
parameters help a GRU, so the gap widens to 0.03-0.04 at 44k. The mesh still loses at every size, by 0.02 to 0.04.

### Round 18: more ticks per byte (v2 split, validation only, test sealed, 4 tuning seeds)

Ticks are the one thing a mesh can add without parameters (complexity_bits is unchanged; mesh compute grows 2-3x). D got 2 and 3 ticks
per byte. All arms chose the middle learning rate (0.016), so the grid edge is not hiding a better setting.

| mesh | params | val | best GRU at or below | gap |
|---|---|---|---|---|
| D, 1 tick (round 16) | 40,224 | **1.9661** | 1.9476 | **+0.019** |
| D, 2 ticks | 40,224 | 1.9906 | 1.9476 | +0.043 |
| D, 3 ticks | 40,224 | 2.0278 | 1.9476 | +0.080 |
| D without gateWide, 2 ticks | 36,128 | 2.0132 | 1.9746 | +0.039 |

**More ticks hurt, as in round 10**: each extra tick costs about 0.025-0.04. At 1,500 steps the mesh learns best with one mixing step
per byte, which makes it a recurrent cell like a GRU, not a settling network.

### Round 19: is D's gap real? (8 fresh seeds, validation only, test sealed)

D and the GRUs nearest its size, retrained on 8 seeds never used before (104-111) at each one's chosen learning rate, compared seed by
seed (paired, t-based 95% intervals).

| model | params | val, mean of 8 | sd |
|---|---|---|---|
| D | 40,224 | 1.9782 | 0.018 |
| GRU d 32, H 64 (best GRU at or below D's size) | 39,456 | **1.9454** | 0.014 |
| GRU d 36, H 48 | 36,252 | 1.9751 | 0.015 |
| GRU d 48, H 24 (D's matched-rule GRU) | 40,728 | 2.0547 | 0.024 |

| comparison | mean gap | 95% interval |
|---|---|---|
| D - best GRU at or below its size | **+0.033** | [+0.016, +0.050] |
| D - GRU d 36, H 48 (smaller) | +0.003 | [-0.013, +0.019] |
| D - matched-rule GRU | -0.077 | [-0.107, -0.046] |

**The gap is real.** On fresh seeds D scores 1.978, 0.012 worse than the 1.966 it showed on the tuning seeds: that is the winner's curse
from choosing the best of many arms on the same 4 seeds. The best GRU at or below D's size beats it by 0.033, with the whole interval
above zero. D only ties a GRU 10% smaller, and only beats the GRU the old matching rule would have picked, which is exactly the trap the
frontier rule exists to avoid. **No mesh has beaten the best GRU of its size. The sealed test stays unspent.**

### Round 20: initialisation (v2 split, validation only, test sealed, 4 tuning seeds)

The mesh's mixing weights start at about a third of a GRU's typical scale, and its reset gate starts 0.88 open where a GRU's starts at
0.5. New opt-in options `wScale` (multiplier on the initial mixing weights) and `rgInit` (initial reset-gate bias), defaults unchanged.

| mesh | val | gap to best GRU at or below (1.946) |
|---|---|---|
| D (round 16, same 4 seeds) | **1.9661** | +0.020 |
| D, mixing weights x2.83 | 1.9730 | +0.027 |
| D, mixing weights x1.7 | 1.9735 | +0.027 |
| D, reset gate starts at 0.5 | 1.9756 | +0.029 |
| D, both | 1.9753 | +0.029 |

**Initialisation is not what holds the mesh back**: every change is slightly worse than D's own start.

## Where this stands after 20 rounds

- The mesh improved a lot: 2.239 (round 1 base, level 3) to 1.966 on validation, through opt-in flags that are all off by default.
  The changes that mattered: input into every neuron (round 1), gates per value with the neuron's state (4), one tick per byte (10),
  gates that read every neuron (12), and no driven neuron (16).
- It has never beaten the best GRU of its size. On 8 fresh seeds the best mesh trails that GRU by 0.033 [0.016, 0.050] (round 19).
  The changes that helped most made the mesh more like a GRU: gates on every value, gates reading the whole state, one step per byte.
- The second sealed test has not been run, by the rule that it is spent only once a mesh clearly beats the GRU frontier on validation.
