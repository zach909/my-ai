# Performance Benchmarks

This directory contains performance benchmarks for the core neural network components.

## Running Benchmarks

### All Benchmarks
```bash
bun run bench
```

### Individual Benchmarks

#### HyperDimensional Engine
```bash
bun run bench:hyper
```
Benchmarks the hyperdimensional neural engine with configurable neuron count, dimensions, and propagation steps.

#### NeuronMesh
```bash
bun run bench:mesh
```
Benchmarks the neuron mesh propagation with all-to-all connectivity.

#### NeuronMesh — parallel (worker_threads)
```bash
bun run bench:mesh-parallel
```
Compares the same dense propagate() step run serially against
`MeshWorkerPool`, a multi-core `node:worker_threads` backend that shards
the O(n²) weighted-sum across threads via `SharedArrayBuffer` + `Atomics`
(see `mesh-worker-pool.ts` / `mesh-worker-thread.ts`, wired in through
`NeuronMesh.setParallelBackend()`). Node-only (Bun works too, since both
support `worker_threads` + shared memory); not available in a browser
bundle. Uses a 1,000–2,000 node mesh rather than `bench:mesh`'s 200,
because that's the range where the parallel win actually shows up —
below `parallelMinNodes` the coordination overhead exceeds what
parallelizing saves, which `bench:mesh`'s smaller mesh deliberately
stays under.

#### MoE Router
```bash
bun run bench:moe
```
Benchmarks the Mixture-of-Experts router with configurable expert count and dimensions.

## The benchmark harness (`harness.mjs`): one entry point for the model comparisons

`benchmarks/harness.mjs` is the single harness for comparing the elastic mesh with attention, a GRU and a plain RNN, and for
testing each mesh feature against its own off-switch. Everything runs in Node built-ins; the models are hand-written with
hand-derived gradients in `lib/tiny-lm.mjs` (one GRU, one RNN, one attention, one mesh) and checked against finite differences
by `node benchmarks/mesh_vs_attention.mjs --selfcheck` (needs a built backend: `node scripts/build-backend.mjs`).

```bash
node benchmarks/harness.mjs --phase sizes     # complexity-matched sizes, no training
node benchmarks/harness.mjs --phase exp1      # mesh vs attention vs GRU vs RNN at matched complexity_bits, 5 seeds, + controls
node benchmarks/harness.mjs --phase exp5      # the same models matched on training FLOPs
node benchmarks/harness.mjs --phase exp3      # size sweep (small scale)
node benchmarks/harness.mjs --phase exp4      # quantisation (8 / 4 bit) at fixed parameters and at fixed complexity
node benchmarks/harness.mjs --phase hard --file hard   # the hard rematch: mesh (full, MoE off) vs GRU vs RNN at level 4, 6,000 steps, 5 seeds (--hard-level, --hard-steps, --hard-lrs)
node benchmarks/reference_points.mjs                    # same-data references: gzip, brotli, byte n-grams (see REFERENCES.md)
node benchmarks/harness.mjs --phase abl       # feature ablations (Vale, QIL proxy vs learned taps, MoE, input flag, growth)
node benchmarks/harness.mjs --phase prune     # dense vs magnitude pruning vs random sparsity at the same connection count
node benchmarks/harness.mjs --phase timing    # serial single-core timing: pinned to core 0 (taskset), one run at a time, JIT warm-up excluded
node benchmarks/harness.mjs --phase flops     # cross-check of the FLOPs estimate against lib/flops.mjs (no training)
node benchmarks/harness.mjs --phase report    # tables from the stored JSON
```

**One harness, one GRU.** `resource_compare.mjs`, `resource_report.mjs` and `lib/res-lm.mjs` are the earlier, second harness with its
own GRU. They are kept (with their stored results) and marked LEGACY; their numbers must not be compared with `harness.mjs` numbers.
`node --test benchmarks/one-gru.test.mjs` fails if a second GRU appears outside the legacy files or the harness imports a legacy file.

**Provenance per run.** Every run stored by `harness.mjs` carries its own `provenance` (commit, branch, dirty flag and the dirty paths,
the `dist` build it used with its trainer's mtime, load average at start, timestamp), taken inside the worker when the run executes.
The report prints which commits the runs came from and says MIXED when they differ. The file-level `commit` only says when the file
was created. Throughput runs (`--jobs N`) and timing runs (`--phase timing`) are separate runs with separate keys; only the timing
runs are used for cost comparisons. Run timing with nothing else on the machine.

Results go to `benchmarks/results/harness/<commit>.json` (or `--file NAME`); runs are resumable, failed runs are kept with their
error. Older result files (`results/mesh_vs_attention`, `results/ablation`, `results/shipped_trainer`) are kept as they were.
`node --test benchmarks/complexity.test.mjs benchmarks/elastic_grad.test.mjs` runs the unit tests (the second one needs
`ELASTIC_DIST=<built dist>`).

`shipped_trainer_exact.mjs` tests the shipped trainer (`models && skills/trainer.ts`) with its new opt-in `exactGradients` mode
(real back-propagation through the mesh, `models && skills/core/elastic-grad.ts`) and with `predictMode` `'blend'` / `'elastic'`
so `predict()` can use the trained head. The defaults (`exactGradients: false`, `predictMode: 'ngram'`) are the shipped behaviour.

## Optimization Techniques Applied

The codebase implements several performance optimizations:

1. **Typed Arrays**: Using `Float32Array` instead of regular arrays for better memory locality and SIMD potential
2. **Loop Unrolling**: Manual 4x-8x loop unrolling in hot paths to reduce branch overhead
3. **Cache-Friendly Memory Layout**: Row-major storage for weight matrices to enable sequential memory access
4. **Pre-allocated Buffers**: Reusing scratch buffers instead of allocating on every iteration
5. **Branchless Operations**: Using ternary operators instead of `Math.abs()` for performance
6. **JIT Warmup**: Including warmup iterations to ensure optimal JIT compilation
7. **Sparse Computation Fast-paths**: Skipping zero-value multiplications in sparse operations
8. **Specialized Code Paths**: Different optimized loops for common configurations (e.g., top-K=1,2,4)

## Metrics Reported

Each benchmark reports:
- Average execution time per operation (ms)
- Operations per second (throughput)
- Configuration details
- Total iterations run

## Self-changing math exam (`bench:math`)

```bash
node scripts/build-backend.mjs
bun run bench:math                    # one exam: fresh random problems, the arithmetic mesh is taught then examined
bun run test:model-change             # run it only if the model code changed a lot since the last test
bun run watch:model                   # stay running; test whenever a big change has settled
```

The exam is randomly generated, so the AI cannot pass it by remembering it:

- **New every run.** A fresh seed picks a random 60% of the small-number facts to teach, then draws problems the AI was never taught (unseen pairs, bigger numbers, chains, worded questions, negative answers). Answers are computed exactly from the parts.
- **Never repeats.** Every problem served is kept as a hash in `.neuroclaw/mutating-tests/math.json` (git-ignored, capped at 20,000) and is never served again.
- **Changes itself.** A kind the AI passes (85%+) gets harder next run; one it fails (35% or less) gets easier. Kinds it fails are drawn more often, kinds it passes less often.
- **Checks itself.** The exact reference solver must score 100% or the exam aborts. A memoriser that knows only the taught facts must score about 0%. The report also gives the gap between taught and fresh problems.
- **Two tracks.** *Anchor* problems always use level 1 and equal weights, so the anchor score is comparable between runs and is the number to watch across model changes. *Adaptive* problems follow the current level and weights and show where the AI is weak now.
- **Easy to make, hard to solve.** 20 problems like the locks of encryption (`--hard N`), in a section of their own so the scores above keep their meaning. *factor*: two primes are multiplied, find one of them. *power*: `g` to a secret power leaves `y` when divided by `p`, find the power. Making and checking one takes a few steps; going through the numbers one by one does not find any within 1,000 tries, and the numbers grow with the level. They are far smaller than real encryption, so a good method can solve them. The solver never gets the answer. The arithmetic network only has inputs for `a + b`, `a - b` and `a * b`, so it answers none of them; a solver of your own can (it gets `parts: { n }` or `parts: { g, y, p }`).
- **Replay.** `--seed N` replays a seed; `--recipe report.json` replays a whole earlier exam and changes nothing.
- **Your own solver.** `--solver path/to/solver.mjs`, a module whose default export is `({ train, T, seed, dist }) => ({ name, solve(problem) })`. `solve` returns a number, or `null` for "no answer".

`scripts/model-change-test.mjs` is the trigger. "The model" is `asi_core/`, `models && skills/`, `model && skills manager/` and `training/`. A change is big at 20 changed lines (`--min-lines`), counting uncommitted edits, and small edits add up. It rebuilds the backend first so the exam never measures a stale `dist/`, runs the exam, saves the anchor score with the git state to `.neuroclaw/mutating-tests/history.jsonl`, and reports a regression only when the anchor score falls below the median of the last 5 runs by more than chance (about 2.5 standard errors). `bun run test` runs it too.

It is not hooked into git commits or pushes: `.githooks/` and `.claude/settings.json` are guard files only the owner may edit.

## Hubs or all-to-all (2026-12-30)

`node benchmarks/connection_ops_benchmark.mjs --compare wiring --seeds 8 --budget 10000` asks whether neurons that talk
through hubs (the owner's design, `NEUROCLAW_MESH_HUBS=on`) learn as well as neurons all wired to each other. Same
training for each (keep a random weight change if it helps), 64 examples to learn from, scored on 256 unseen ones. Middle
result of 8 seeds, lower is better:

| Task | all: 16 neurons, 120 connections | hubs: 16 neurons, 18 connections | few: 7 neurons, 21 connections | hubs better than all |
| --- | --- | --- | --- | --- |
| linear | 0.0321 | **0.0047** | 0.0049 | 7 of 8 |
| product | 0.1320 | **0.0829** | 0.1106 | 5 of 8 |
| square | 0.1510 | **0.0445** | 0.1011 | 7 of 8 |
| sine | 0.0491 | **0.0378** | 0.0414 | 6 of 8 |
| larger of two | 0.0675 | **0.0338** | 0.0486 | 7 of 8 |
| distance | 0.0932 | 0.0559 | **0.0485** | 6 of 8 |
| sign of the product (xor) | **0.2416** | 0.5360 | 0.5729 | 3 of 8 |

Hubs were better on 6 of 7 tasks, with 85% fewer connections and about half the time. On the last one, the hardest, they were much
worse. Part of the win comes from simply having fewer connections: 7 neurons with about as many connections as the hubs come
close on most tasks. These are toy tasks on a tiny mesh, not the whole AI, so hubs stay **off by default**.
With 2,000 tries and 12 seeds the picture was the same, except that sine was a tie.

## Plain or pulsed neurons (2026-12-31)

`node benchmarks/connection_ops_benchmark.mjs --compare pulses --seeds 8 --budget 10000`, the same tasks and training as
above, for `NEUROCLAW_PULSED_NEURONS=on` (16 neurons each, middle result, lower is better):

| Task | plain | pulsed | pulsed with hubs | pulsed better than plain |
| --- | --- | --- | --- | --- |
| linear | 0.0321 | **0.0103** | 0.1791 | 6 of 8 |
| product | 0.1320 | **0.0574** | 0.1064 | 5 of 8 |
| square | 0.1510 | **0.0597** | 0.1649 | 5 of 8 |
| sine | 0.0491 | **0.0415** | 0.0936 | 4 of 8 |
| larger of two | 0.0675 | **0.0537** | 0.3176 | 6 of 8 |
| distance | **0.0932** | 0.0945 | 0.1799 | 4 of 8 |
| sign of the product (xor) | **0.2416** | 0.3212 | 0.6325 | 3 of 8 |

Pulsed neurons had the better middle result on 5 of 7 tasks, but won only 33 of 56 single runs, which is not far from
chance. A pulsed neuron is read as its average over the steps, and some of the gain may come from that. **Pulsed and hubs
together were worse than plain on 6 of 7**: signals that need several hops often stop at the threshold. Both stay **off by
default**, and should not be switched on together yet.

## The connection formula (2026-12-31)

The owner's `input * weight + bias`, where other neurons move the weight and the bias and can be moved themselves
(`NEUROCLAW_CONNECTION_FORMULA=on`, `docs/connection-ops.md`). Same tasks and keep-or-roll-back training. *bias*: a bias on
every connection; *movers*: also neurons that move weight and bias, one level; *nested*: movers of movers, any depth.

**6 neurons**, `--compare formula --seeds 16 --budget 4000`, middle error, lower is better. The slower settle makes nested
training take about 6 times as long, so the last column gives plain connections 6 times the steps (`--only plain
--classic-budget 24000`), about the same time as nested:

| Task | plain | bias | movers | nested | plain, 6 times the steps |
| --- | --- | --- | --- | --- | --- |
| linear | 0.0055 | 0.0058 | 0.0013 | **0.0006** | 0.0043 |
| product | 0.0972 | 0.0642 | 0.0102 | **0.0065** | 0.0832 |
| square | 0.0979 | 0.0831 | 0.0055 | **0.0031** | 0.0953 |
| sine | 0.0417 | 0.0439 | 0.0248 | **0.0247** | 0.0419 |
| larger of two | 0.0511 | 0.0376 | 0.0048 | **0.0045** | 0.0466 |
| distance | 0.0607 | 0.0409 | **0.0035** | 0.0036 | 0.0454 |
| sign of the product (xor) | 0.6095 | 0.5773 | 0.1165 | **0.0989** | 0.5334 |

Against plain with 6 times the steps, movers won 98 of 112 single runs and nested 96. The bias alone won 54, which is
chance: the gain comes from neurons moving the numbers. Nesting deeper than one level won 65 of 112 against one level,
which is not clear yet.

**16 neurons**, `--nodes 16 --only plain,movers --seeds 6 --budget 10000`: **no gain.** Movers had the better middle result on
2 of 7 tasks and won 23 of 42 single runs, in about 2.7 times the time. With only 2,000 steps (8 seeds, all arms) movers
and nested were better on 1 of 7. A likely reason, not tested: there are far more numbers to set, and this training tries
random changes one at a time. The brain's mesh is larger still, so the formula stays **off by default**.
