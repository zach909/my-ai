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
