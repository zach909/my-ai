# Post-merge audit: independent replication of the mesh test plan

**Read this first: my actual pruning mechanism was not found.** I searched all local and remote branches for prune / trim / sparse / mask / fade / decay.
The only pruning-like code is `SynapseGraph.kt` on `claude/youthful-franklin-llrb97` (Android, Kotlin). The `synapse-fade` arm below is a labelled
PORT of its fade/delete rule (block level, permanent, no hub routing, no regrowth), not that code. The `magnitude` and `random` arms are generic
proxies. If the owner's mechanism is something else, none of the pruning rows speak for it.

This is a second, independent run of the Step 6 plan, made while another session ran its own (its report is `benchmarks/REPORT.md`, already on
main). Nothing here replaces that report. Where the two disagree it is said below. Every number comes from
`benchmarks/results/harness/postmerge-audit.report.txt` (output of `node benchmarks/harness.mjs --file full --phase report`, run on this tree
against `postmerge-audit.json`). The harness that produced it is kept as text in `postmerge-audit.harness.mjs.txt` (commit 27652981); main's
current `harness.mjs` is the other session's version and was not changed. Unit: held-out test nats per byte, lower is better; unigram 3.350.
Seeds 1-5, tuning seed 100 for learning rates, t-based 95% CIs; "helps/hurts" needs the CI to exclude 0 and the gap to exceed the seed sd.

## Verdict

At matched complexity_bits the mesh **loses to the GRU and RNN and beats attention**: mesh 2.357, GRU 2.134, RNN 2.151, attention 2.544 (paired
mesh - GRU +0.223 [0.186, 0.260]; mesh - attention -0.187 [-0.255, -0.120]). The same holds when baselines are sized to the mesh's forward MACs.
This agrees with the other session's report (+0.227 / -0.187).

## Top three findings

1. **The mesh's carried state does all the work, and learning the mixing matters.** Carry off: 2.727, identical to no mixing (2.727). Frozen
   random mixing: 2.671. Learned: 2.357.
2. **No mesh feature helps; MoE proxy and the all-features-on combination hurt.** MoE off: -0.079 [-0.110, -0.049]; every mechanism off:
   -0.077 [-0.116, -0.039]. Vale (off / static / learned), QIL proxy vs learned taps, input flag, extra neurons, drive: within noise or a gap
   smaller than seed sd. Learned Vale is no better than static (+0.016 vs full, gap <= sd). Wave layer on the live engine (untrained,
   closed-form readouts; a different test): retention 0.941 with it vs 0.808 without; hyperdimensional term 0.941 vs 0.929.
3. **Pruning result depends on which version of the SynapseGraph port you run.** Layer-relative activity (what the Kotlin does): 0 to 1 of 56
   blocks deleted, loss 2.3563 vs dense 2.3569, i.e. it is effectively dense and the equal-count controls (3584 entries) are also dense, so that
   comparison carries no information. Global-peak activity: 7 of 56 blocks deleted at step 459, loss +0.103 [0.090, 0.115] (HURTS); this matches
   the other session's port exactly. Generic proxies at a real count: magnitude keep 0.3 costs +0.010, random +0.050 / +0.054; keep 0.1 magnitude
   +0.056, random +0.152 / +0.125. Magnitude beats random at equal count (keep 0.3: -0.041 [-0.059, -0.023]; keep 0.1: -0.096 [-0.115, -0.077]).

## Other results

- **Quantisation (post-training, fixed parameters):** 8-bit is free for every model (<= +0.0007). 4-bit costs attn +0.167, gru +0.148,
  rnn +0.143, mesh +0.079: the mesh degrades least. At fixed complexity the order at 4-bit is gru 2.098, rnn 2.162, mesh 2.325, attn 2.645.
- **Size sweep (levels 1-5, 100 and 400 steps, 2 seeds only):** mesh beats attention at every level at 400 steps but is behind GRU/RNN from
  level 3 up (L5 400 steps: gru 2.337, rnn 2.346, mesh 2.548, attn 2.837). Power-law fits on five points are indicative only.
- **Serial timing (pinned to core 0, one run at a time, warm-up excluded, 3 seeds):** attn 52.3 ms/step, gru 45.4, rnn 46.9, mesh 55.4
  (load average at start <= 1.16). The parallel (`--jobs 3`) ms/step columns elsewhere in the report are contaminated and not used for cost.
- **Wiring checks:** mesh weights move (relative drift 3.82, frozen control 0); in the trained harness path the Vale ledger records 0 updates
  per run, so "full" there is the static-vale behaviour plus ledger accounting.

## Provenance, honestly

Runs carry their own commit and dirty flag. 51 runs came from commit 734011cb, 330 from 27652981 (the later commit changed only the
SynapseGraph port to be layer-relative, so only prune-phase arms differ). All clean trees. The container restarted once mid-run (during
ablations); the harness is resumable and the rest ran on the same commit. The run1 of the "Mesh model test plan" session was never pushed to
`claude/mesh-model-test-plan-98jykr`, so everything was rerun.

## Not tested

Skills-as-mesh-neurons (no implementation exists to switch on). Hyperdimensional term and wave layer inside the trained differentiable mesh
(only in the live-engine ablation with untrained readouts). Ablation arms reuse the full mesh's tuned learning rate rather than being tuned
individually, which can understate a feature that wants a different rate. The size sweep uses 2 seeds. Everything is ~23k parameters, one
corpus, 1500 steps; no GPU scale.

## Audit of what was merged (#1008 / #1010 / #1011, then #1012)

- #1010 as merged added opt-in hub topology only; default behaviour is bit-identical. Islands and referee were in 368fa5c6 (merged later as #1012).
- **#1012 changed default behaviour:** the referee is wired into `learn()` and curiosity, so default `learn()` is no longer what it was.
  Recommended: revert or gate it behind a flag until the owner decides (not reverted here).
- At audit time main's harness did not parse (two colliding SynapseGraph ports). Main now parses; the other session's fix was merged.
- Pre-existing failures (platform tests, training tests, vitest availability) were not introduced by these PRs. 533 third-party findings is
  the accepted baseline; this branch's files add none (`node scripts/check-no-third-party.mjs` still reports 533).

## Decisions for the owner

1. Name or branch of your real pruning mechanism (and whether it must live in the TypeScript mesh).
2. Whether to keep #1012's default `learn()` change.
3. Which SynapseGraph port version is canonical: mine is layer-relative (as the Kotlin is), main's `port-synapse` is the other session's.
4. Whether to keep this second results file or delete it as a duplicate of `REPORT.md`.
