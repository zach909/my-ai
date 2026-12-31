# Alternative components

NeuroClaw's own mesh (OneBrain, the Zip Loop, hyperdimensional vectors) is unusual, but the parts around it, and the open model it runs for chat replies (Qwen3, Kimi/Moonlight), use the same building blocks as every mainstream AI system. This page lists those shared parts, where each one lives in this repo, the published alternative picked for it, and the flag that swaps it in.

**Every flag is off by default. With all flags off, nothing changes.** The tests pin that (see "Tests").

## Turning a flag on

| Where | How |
|---|---|
| Config file | `config/alt-components.json`: set `"enabled": true` on a flag. `"params"` holds its settings. |
| Environment (wins over the file) | `NEUROCLAW_ALT_<NAME>=on` or `off` (also `1/0`, `true/false`, `yes/no`). `NEUROCLAW_ALT_ALL=on` turns every flag on; a flag's own variable still wins. |
| One parameter | `NEUROCLAW_ALT_<NAME>_<PARAM>=<number>`, camelCase written as SNAKE: `NEUROCLAW_ALT_MINP_SAMPLING_MIN_P=0.1`, `NEUROCLAW_ALT_LION_LR_SCALE=0.3`. |
| Another config file | `NEUROCLAW_ALT_CONFIG=/path/to/file.json` |
| TypeScript | `altOn("LION")`, `altParam("LION", "lrScale", 0.1)`, `altFlags()` in `models && skills/core/alt-components.ts` |
| Python | `alt_on("LION")`, `alt_param(...)` in `asi_core/alt_components.py` (standard library; same rules) |

A missing or broken config file means every flag is off; nothing throws. A stub flag that is turned on logs one line saying the original still runs, with its plan.

Rust: no flag reaches the Rust code yet. The only Rust part a flag touches would be `native/q8.rs` (MATMUL_FREE, a stub), and `rustc` was not available where this was built, so no untested Rust was added.

## The table

"Measured" numbers come from `node benchmarks/alt_components.mjs` on this branch (2 CPU cores, Node 22). Each says what it was measured on. Open-model numbers are on a **tiny random model** (no real weights were available where this was built), so they show the alternative runs and what it costs, not how a real model's answers change.

| Shared part | Where it lives | Replacement | Source | Flag | Status | Measured effect |
|---|---|---|---|---|---|---|
| Sampling: temperature + top-k + top-p | `open-model/model.ts` `sample()` (also used by `kimi-model.ts` and `batch-decode.ts`) | Min-p sampling: keep pieces with probability >= minP x the best one's | Nguyen et al., ICLR 2025, https://arxiv.org/abs/2407.01082 | `MINP_SAMPLING` (minP 0.05) | working | Candidate pool adapts to confidence: 16 to 151 pieces (mean 79) on the tiny model at T 0.7, vs a fixed 20 for top-k. No quality claim (random model). One pass, no sort. |
| Attention over the whole KV cache | `open-model/model.ts` `forwardRows()` (Qwen path) | Attention sinks + sliding window (StreamingLLM) | Xiao et al., ICLR 2024, https://arxiv.org/abs/2309.17453 | `SINK_WINDOW_KV` (sinks 4, window 1024) | working (compute only) | Exact while the context fits in sinks+window (pinned by a test). At 400 pieces with window 64 it computes 31% of the attention scores (24,922 of 80,200, counted). Whole-model time on the tiny model did not change (78 vs 85 ms): its attention is too small to matter. Top-1 agreement with full attention on the random model: 0.375. The cache itself still grows, and keys keep their original positions (see "Limits"). |
| Mixture-of-experts top-k routing | `open-model/model.ts` `islandsForward()` | Dynamic top-p routing: experts best-first until their probability reaches p | Huang et al., 2024, https://arxiv.org/abs/2403.07652 | `DYNAMIC_MOE_ROUTING` (p 0.6) | working | 1.67 experts a piece vs 2 (tiny 8-expert model, k 2): 17% fewer expert runs. Top-1 agreement with top-k: 0.65 on random weights. The paper trains the router for this rule; here the router was trained for top-k. Kimi's own router (`kimi-model.ts`, sigmoid) is not wired. |
| SiLU activation (SwiGLU) | `open-model/model.ts` feed-forward; also `kimi-model.ts`, `net-skills.ts` | Lookup table with linear interpolation | Yu et al., NN-LUT, 2022, https://arxiv.org/abs/2112.02191 | `LUT_SILU` (range 8, 4096 entries) | working | Max error 9.5e-7. The activation alone runs 1.29x faster (2M values). Same greedy reply and same top-1 piece at all 400 positions on the tiny model. Only the Qwen path is wired. |
| 8-bit weights (group int8 + scale) | `open-model/text-weights.ts` `quantizeRows`, `kernel.ts`, `native/q8.rs`, `config/quantization.json` | Ternary {-1, 0, +1} weights, absmean rule (BitNet b1.58) | Ma et al., 2024, https://arxiv.org/abs/2402.17764 | `TERNARY_WEIGHTS` | working (experimental) | Applied after training, per group of 32, in the same 8-bit format, so the same kernel runs it: 24.5% of weights become 0. Top-1 agreement with 8-bit on the random model: 0.12, i.e. it changes answers a lot. BitNet trains with this rule from the start; post-training ternary is not expected to keep quality. No memory or speed gain yet (needs MATMUL_FREE). Word table, output layer and router stay 8-bit. |
| Softmax output + cross-entropy | `trainer.ts` `stableSoftmax` in `trainHiddenLayer` | Sparsemax (and its loss, whose gradient is p - onehot) | Martins & Astudillo, ICML 2016, https://arxiv.org/abs/1602.02068 | `SPARSEMAX` | working | On a small character model that learns (bench `mlp`, 3 seeds): held-out top-1 **0.399 ± 0.004 vs 0.387 ± 0.006** for softmax. In the trainer's own hidden-layer path it makes no useful difference (see "What the trainer numbers show"). |
| Back-propagation (error sent back through the transposed output weights) | `trainer.ts` `trainHiddenLayer`; also `elastic-grad.ts` `ElasticSeqGrad`, `model.ts` `headLoss`, `net-skills.ts`, `feature-skills.ts` | Direct Feedback Alignment: a fixed random matrix carries the error to the hidden layer | Nøkland, NeurIPS 2016, https://arxiv.org/abs/1609.01596 (also considered: Hinton's forward-forward, https://arxiv.org/abs/2212.13345) | `DFA` | working (trainer hidden layer only) | Bench `mlp`: held-out top-1 **0.374 ± 0.008 vs 0.387 ± 0.006**, loss 2.429 vs 2.381 nats: slightly worse than backprop, as the paper reports for small nets, with no weight transport. The exact elastic path (`elastic-grad.ts`) still uses backprop. |
| Adam optimizer | `core/elastic-grad.ts` `AdamDirection` (used by `trainer.ts` `trainElasticCoreExact`); also own Adams in `net-skills.ts`, `feature-skills.ts` | Lion (sign of an interpolated momentum, one state per weight) | Chen et al., NeurIPS 2023, https://arxiv.org/abs/2302.06675 | `LION` (beta1 0.9, beta2 0.99, lrScale 0.1) | working (elastic exact path only) | Half the optimizer state (1 float per weight vs 2). Bench `mlp` (2 epochs each): held-out top-1 **0.379 vs 0.344** for Adam, loss 2.657 vs 2.924. Exact elastic path: **worse**, 2.948 (lrScale 0.1) / 2.929 (lrScale 0.3) vs 2.855 nats for Adam (unigram guess 2.979). Learning rates were not tuned per optimizer. |
| Cosine-similarity retrieval | `core/long-term-memory.ts` `retrieve()`; also `net-search.ts`, `knowledge-graph.ts`, `asi_core/hyperdim_thinking.py` | SimHash: random-hyperplane bit signatures, cosine estimated from Hamming distance | Charikar, STOC 2002, https://doi.org/10.1145/509907.509965 | `SIMHASH_RETRIEVAL` (256 bits) | working (long-term memory only) | 507 memories, 127 queries (a memory with every other word dropped): recall@1 **0.961 (256 bits) / 0.984 (1024 bits) vs 0.961** for cosine; same best hit as cosine 95% / 97%; **0.085 / 0.164 ms per query vs 0.232 ms**. Signatures are 32 bytes (256 bits) per memory. |
| RMSNorm | `open-model/model.ts` `rmsnorm`, `kimi-model.ts` | Dynamic Tanh, DyT(x) = gamma tanh(alpha x) + beta | Zhu, Chen, He, LeCun, Liu, CVPR 2025, https://arxiv.org/abs/2503.10622 | `DYT_NORM` | stub | Falls back to RMSNorm (test pins identical output). |
| Softmax attention (Qwen path) | `open-model/model.ts` `forwardRows()`; MLA layers in `kimi-model.ts` | Linear-time recurrent attention (RWKV); Kimi's KDA layers already are one | Peng et al., 2023, https://arxiv.org/abs/2305.13048 | `LINEAR_ATTENTION` | stub | Falls back. |
| Rotary positions (RoPE) | `open-model/model.ts` `rope()`, `kimi-model.ts` (MLA rope) | ALiBi linear distance bias | Press, Smith, Lewis, ICLR 2022, https://arxiv.org/abs/2108.12409 | `ALIBI_POSITIONS` | stub | Falls back. |
| Dense matrix multiply | `open-model/kernel.ts` (WebAssembly SIMD), `native/q8.rs`, `pool.ts` | Ternary add/subtract-only layers | Zhu et al., Scalable MatMul-free LM, https://arxiv.org/abs/2406.02528 | `MATMUL_FREE` | stub | Falls back. |
| Learned embedding table + piece table (open model only) | `open-model/model.ts` `embedRow`, `tokenizer.ts`, `kimi-tokenizer.ts` | Holographic / VSA binding of raw bytes | Plate, IEEE TNN 1995, https://doi.org/10.1109/72.377968 | `VSA_EMBEDDING` | stub | Falls back. The mesh already reads raw bytes with no tokenizer (AGENTS.md); only the open model has a table. |
| tanh activations in the mesh | `core/onebrain.ts`, `core/elastic-grad.ts`, `core/mesh-worker-thread.ts`, `asi_core/neural_core.py`, `native/hyper.rs` | (same LUT idea as LUT_SILU) | as LUT_SILU | none yet | not flagged | The mesh's tanh is spread over a 9,400-line file; left for a follow-up. |

Bench sections: `trainer`, `elastic`, `mlp`, `memory`, `model` (`node benchmarks/alt_components.mjs <section>`; `all` runs every one).

## What the trainer numbers show

`node benchmarks/alt_components.mjs trainer` trains the trainer's own hidden-layer path (`trainHiddenLayer`) on 4,800 characters of the repo's README and AGENTS prose and scores 1,200 held-out characters. Backprop + softmax and DFA both land at **2.947 nats**, the same as just counting character frequencies (**2.945**). The hidden layer is not learning anything: `trainEmbeddings` pulls every character's embedding toward its neighbours until they are nearly identical, so the hidden layer sees the same input for every context and only the output biases learn. With nothing reaching the hidden layer, there is nothing for DFA to change. SPARSEMAX scores 3.449 there, but that number is softmax cross-entropy on biases trained for sparsemax, which is not a fair scale for it.

So the trainer wiring is proved to run (tests) but its effect is measured on the `mlp` section: a plain one-hidden-layer character model written in the benchmark that does learn (2.38 nats vs 2.95 for frequencies), using the same `alt/` modules. Fixing the trainer's embedding collapse is a separate issue and was not touched.

## Limits, said plainly

- **Open-model effects are on random weights.** No real model weights were present where this was built (the Moonlight download in the workspace belonged to other work and was not used). Agreement numbers above show how far each alternative moves a random model, not answer quality. Re-run `model` against a real model before trusting any of them for chat.
- **Pretrained weights limit what can be swapped.** Qwen and Kimi were trained with RMSNorm, softmax attention, RoPE and their own embedding table. Replacing those at inference breaks the model, which is why DYT_NORM, LINEAR_ATTENTION, ALIBI_POSITIONS and VSA_EMBEDDING are stubs: each needs training or distillation, not a code switch. The working open-model flags are the ones that are compatible with existing weights (sampling, attention span, routing, activation table) plus one experimental one (ternary).
- **SINK_WINDOW_KV bounds compute, not memory.** The cache still holds every piece up to `maxContext`, and keys keep their original rotary positions. StreamingLLM also renumbers positions inside the cache, which is what lets a model run past its trained length; that is not done.
- **TERNARY_WEIGHTS saves nothing yet.** Values are ternary but stored and multiplied as int8. The saving needs a packed 2-bit, add-only kernel (MATMUL_FREE).
- **Kimi path coverage.** MINP_SAMPLING reaches Kimi (it shares `sample()`). The other open-model flags are wired in `model.ts` (the Qwen/Granite/Llama runner) only.

## Stub plans (TODO)

- **DYT_NORM**: add DyT to the mesh's own trainable blocks (elastic core) and net skills; for the open model, fit alpha per layer by distilling from the RMSNorm model, then check held-out loss.
- **LINEAR_ATTENTION**: distil each Qwen softmax-attention layer into a gated linear recurrence (a headDim x headDim state per head, like Kimi's KDA) and compare held-out loss.
- **ALIBI_POSITIONS**: use ALiBi in any attention the mesh trains itself; not usable on rotary-trained weights.
- **MATMUL_FREE**: pack TERNARY_WEIGHTS output 4 weights a byte and write an add/subtract-only kernel in `kernel.ts` (WebAssembly) and `native/q8.rs`; measure speed and memory against the int8 kernel.
- **VSA_EMBEDDING**: nothing to do for the open model (its table is part of its weights); the mesh already reads raw bytes.

## Files

- `config/alt-components.json`: the flags, all off, with their parameters.
- `models && skills/core/alt-components.ts`: typed getter (`altOn`, `altParam`, `altFlags`, `altStub`).
- `models && skills/core/alt/`: one file per alternative (`min-p.ts`, `sink-window.ts`, `dynamic-routing.ts`, `lut.ts`, `ternary.ts`, `sparsemax.ts`, `feedback-alignment.ts`, `lion.ts`, `simhash.ts`) and `stubs.ts` (the plans).
- Wired in: `models && skills/core/open-model/model.ts`, `models && skills/trainer.ts` (also adds `hiddenLayerLoss()` for measuring), `models && skills/core/long-term-memory.ts`.
- `asi_core/alt_components.py` + `asi_core/test_alt_components.py`: the Python reader.
- `test/platform/alt-components.test.mjs` (+ `test/platform/tiny-open-model.mjs`, the tiny GGUF model writer from `open-model.test.mjs`, with distinct experts as an option).
- `benchmarks/alt_components.mjs`: the measurements above.

Everything is written with Node built-ins, the Python standard library and this repo's own modules; no package was added (`node --run check:third-party` reports the same count before and after).

## Tests

```
node scripts/build-backend.mjs
node --test test/platform/alt-components.test.mjs     # 20 tests
python3 -m unittest asi_core.test_alt_components      # 4 tests
```

They check that every flag is off by default; the environment and the config file switch flags and parameters; each alternative's own math (min-p cut, sink + window positions, top-p routing, the SiLU table's error, ternary values, sparsemax and its loss, Lion's update, DFA's fixed projection, SimHash's estimate); that the open model, the trainer and long-term memory run and give valid output with each flag on and off; that a window longer than the context and the SiLU table reproduce the original reply; and that stub flags turned on give exactly the original reply.
