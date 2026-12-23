# AI Comparison and Innovation Matrix

This page compares **my-ai** with common capabilities and design patterns found across other AI systems. "Other AI" is not one product or architecture: commercial assistants, open-weight language models, local models, and agent frameworks differ from one another. Each row therefore describes a comparison class, not a claim that every competing system has the feature.

The matrix is an engineering inventory, not a leaderboard. It separates what exists in this repository from what is only designed, proposed, or demonstrated by experiments.

## Status key

- **Implemented** — relevant code or documentation exists in the repository.
- **Tested** — a test or script exercises the behaviour.
- **Demonstrated** — a measured experiment shows the claimed useful result.
- **Designed / proposed** — documented as an intended design, not proof of a working feature.
- **Unverified** — needs a current code audit or reproducible test.
- **Not demonstrated** — an experiment did not establish the claimed capability.

## Comparison matrix

| Area / component | Common with other AI systems | What is different or distinctive in my-ai | my-ai status / evidence | Change flag | New idea / experiment |
|---|---|---|---|---|---|
| User conversation | Accepts prompts and returns responses | Agent is intended to route work through skills and the OneBrain engine | Implemented; verify end-to-end quality | 🟨 REVIEW | Add a conversation trace that shows which skill, memory, evidence, and model produced each part of an answer. |
| Neural / model engine | Uses learned numerical representations and weighted computation | OneBrain explores a neural mesh with wave-state processing rather than relying only on a conventional transformer core | Mesh and wave code exist; wave benefit demonstrated on retention/recall tasks, not general language intelligence | 🟨 EXPERIMENT | Compare mesh, transformer, and hybrid engines on the same held-out tasks, hardware, energy, and latency. |
| Connectivity | Neural systems connect processing units through weighted links | The project explores dense/all-connected mesh configurations and configurable variants | Dense mesh implemented; experiments found sparse variants can perform similarly on some tasks | 🟥 REVISIT CLAIM | Make connectivity a measured configuration, not a fixed assumption; retain dense mode as a benchmark. |
| Hyperdimensional state | Other systems use embeddings, vectors, hidden states, or multi-head representations | my-ai documents multi-dimensional neuron state and hyperdimensional processing | Implemented in parts; ablation found no measurable benefit from the hyperdimensional term on current tasks | 🟨 EXPERIMENT | Design a task that specifically requires the extra dimensions; keep the mechanism only if held-out results improve. |
| Wave processing | Other systems propagate activations or recurrent state | Wave layer is a named part of the mesh design | Ablation showed better bit retention and taught-pair recall with the wave layer | 🟩 KEEP + TEST | Add longer-context, noisy-input, and language generalisation benchmarks. |
| Interference / complex values | Some AI research uses complex-valued networks or probabilistic sampling | my-ai explores amplitude and phase interaction | Mathematical implementation/research; no evidence of quantum computation or quantum advantage | 🟨 CLARIFY | Label classical complex-valued operations precisely and benchmark against real-valued controls. |
| Language understanding | Most modern assistants generalise across wording and context | my-ai aims to build meaning through its own mesh, NeuroLang, and learned skills | Current mesh experiment did not generalise to held-out paraphrases; it behaved like a lookup on the question tail | 🟥 PRIORITY GAP | Train contrastive paraphrase groups; test unseen wording, compositional questions, and unfamiliar concepts on a frozen test set. |
| Reasoning | Other assistants use model reasoning, tools, search, or specialised solvers | my-ai has reasoning and evidence-oriented agent components and a custom neural-language direction | Components exist; broad reasoning quality needs task-by-task evaluation | 🟨 MEASURE | Require a structured reasoning record: premises, evidence, inference, alternatives, and conclusion. Score against held-out problems. |
| Research and web search | Many assistants can search the web and summarise sources | my-ai aims to combine search, browser operation, evidence checking, and research reports | Research-agent design documented; verify each live integration | 🟨 VERIFY | Add source provenance, retrieval date, claim-to-source links, and contradiction detection to every report. |
| Browser interaction | Browser agents can inspect pages and interact with controls | my-ai documents a browser AI extension with page reading, multi-tab work, and automation | Feature documentation exists; verify each action against live browser tests | 🟨 VERIFY | Add a dry-run plan, per-site permission scopes, action preview, and a replayable audit log. |
| Tool use / plugins | AI systems call tools, APIs, and external services | my-ai separates plugins (service connections) from skills (specialist capabilities) | Implemented in architecture; permission controls and regression tests exist | 🟩 KEEP + AUDIT | Give every tool a typed contract, risk classification, least-privilege grant, and explicit approval for consequential actions. |
| Skills / specialists | Other systems use tools, agents, modules, or mixture-of-experts routing | my-ai treats skills as expert groups that can be built and routed through its MoE system | Builder, skill, and routing components exist; evaluate specialist accuracy | 🟨 MEASURE | Let each skill publish its benchmark, supported inputs, limits, version, and confidence calibration. |
| Memory | AI systems use conversation history, retrieval, vector stores, or summaries | my-ai has memory, wiki, store, and knowledge-graph directions | Multiple storage and wiki components exist; retention and recall vary by subsystem | 🟨 VERIFY | Separate episodic, semantic, procedural, and source memory; attach provenance and expiry to each item. |
| Continual learning | Some systems fine-tune, update adapters, or store feedback | my-ai explores live mesh learning and rehearsal | Experiment found naive updates erased an earlier readout; rehearsal restored the tested items | 🟥 PRIORITY GAP | Use replay buffers, versioned checkpoints, regression gates, and rollback before accepting any online learning update. |
| Self-improvement | Some agents propose code or parameter changes and run evaluations | my-ai has an improvement-loop design with frozen evaluator and protected areas | Loop infrastructure ran; 24 proposals yielded zero promotions. This demonstrates rejection controls, not successful self-improvement | 🟥 PRIORITY GAP | Add behaviour-changing proposals, independent held-out evaluators, reproducible seeds, and human approval for protected changes. |
| Multimodal input/output | Many assistants handle text, images, audio, and sometimes video | my-ai aims for parallel input/output and extensible sensory skills | Architecture direction exists; verify modality-by-modality implementation | 🟨 VERIFY | Build a modality matrix with input, output, latency, accuracy, privacy, and offline tests for each supported type. |
| Context handling | Systems use context windows, retrieval, summaries, or recurrent state | my-ai explores Zip I/O loops and mesh state for carrying information | Bit transport tests pass; longer semantic context and language generalisation are not established | 🟥 PRIORITY GAP | Measure exact retention and semantic recall over long conversations, interruptions, and competing tasks. |
| Local / offline operation | Local models can run without cloud inference; hosted assistants often depend on servers | my-ai targets private, local, cross-platform operation | Local architecture is a goal; verify every feature's actual network dependencies | 🟨 VERIFY | Add an offline test mode that blocks outbound network access and reports any feature that stops working. |
| Privacy and security | AI systems need data controls, permissions, and secure storage | my-ai emphasises local data and explicit approval gates for consequential tools | Security gates and tests exist; research notes remaining approval-gate coverage and unbounded request-body paths | 🟥 AUDIT | Run threat modelling, secret scanning, permission-boundary tests, and network-egress tests on every release. |
| Cross-platform support | Many AI apps support web, desktop, and mobile | my-ai targets Linux, Windows, macOS, and Android/iOS experiences | Platform support is documented; parity and installation reliability need platform test evidence | 🟨 VERIFY | Use one release checklist per OS with clean install, upgrade, permissions, offline launch, and recovery tests. |
| Performance / efficiency | All AI systems trade quality against latency, memory, and compute | my-ai targets small-device execution and optimised mesh processing | One 336-neuron benchmark measured about 19% faster processing for the tested engine path; not an end-to-end conversation benchmark | 🟨 OPTIMISE | Benchmark end-to-end tasks on Raspberry Pi-class hardware, including RAM, power, latency, and quality. |
| Evaluation | Mature AI development uses benchmarks, held-out tests, and regression suites | my-ai has experiment scripts, ablations, and an improvement evaluator | Useful evaluation infrastructure exists; some repo test runs and broad capability claims remain unverified | 🟩 EXPAND | Create a single scorecard with frozen datasets, baselines, confidence intervals, seeds, and release-to-release regressions. |
| Transparency / explainability | Some systems provide citations, traces, or tool logs | my-ai aims for NeuroLang definitions, evidence records, and a readable wiki | Documentation and evidence-oriented components exist; user-facing trace completeness needs testing | 🟨 BUILD | Add an inspectable "why this answer" view with source, skill, memory, tool, and uncertainty records. |

## Foundational AI stack: what modern AI stands on

This inventory goes below visible assistant features into the foundations that make contemporary AI systems possible. It covers common approaches, not universal requirements: no single model uses every item, and alternatives exist at nearly every layer. A row marked **common** means widely used in one or more major families of AI systems, not mandatory for all systems.

| Foundation / dependency | Common modern-AI approach | Assumption or limitation to challenge | my-ai relationship / comparison | Change flag | New idea for my-ai |
|---|---|---|---|---|---|
| Numerical computation | Floating-point tensor operations on CPUs, GPUs, or accelerators | More parameters and operations automatically mean more intelligence | Mesh uses numerical state and weighted operations; efficiency and capability must be measured separately | 🟨 MEASURE | Compare quality per joule, byte of RAM, and second—not parameter count alone. |
| Linear algebra | Matrix multiplication, vector products, tensor contractions | Most useful computation can be expressed efficiently as large dense tensor operations | Mesh uses connection-weight operations; compare its actual cost and quality with matrix/tensor baselines | 🟨 BENCHMARK | Build interchangeable kernels and run identical tasks through each. |
| Neural-network layers | Stacks, residual paths, recurrent cells, attention blocks, or other graphs | Layer depth is the natural way to organize all learned computation | my-ai explores a connected mesh rather than only a conventional layer stack | 🟨 COMPARE | Test mesh-only, layered-only, and hybrid systems under equal compute budgets. |
| Transformer architecture | Attention-based sequence processing is a dominant foundation for general-purpose language models | Attention is either universally necessary or can be replaced without losing capability | my-ai's mesh is an alternative research direction; no general replacement has been demonstrated | 🟥 DO NOT CLAIM REPLACEMENT | Define a capability parity suite before claiming the mesh replaces a transformer. |
| Attention | Query-key-value weighting selects relevant token information | Similarity-weighted attention reliably identifies meaning or truth | Not the same mechanism as the mesh's wave/connection processing | 🟨 EXPERIMENT | Test learned routing and wave-based selection against attention on long-range dependency tasks. |
| Softmax | Converts scores or logits into a normalized distribution; used in attention and many output heads | A normalized probability-like score is calibrated confidence or truth | Do not assume a mesh output is equivalent to a softmax probability | 🟨 CLARIFY | Separate raw activation, ranking score, calibrated probability, and verified truth in every API. |
| Tokenization | Text is split into tokens, often subwords or bytes, before model processing | Token boundaries are a neutral representation of language; token statistics equal meaning | my-ai retains tokenizer/data-loader foundations in its training direction and also explores NeuroLang | 🟨 COMPARE | Evaluate byte, character, subword, and learned concept encodings on spelling, multilingual, and compositional tests. |
| Embeddings | Tokens, passages, or entities map to learned vectors | Geometric proximity is a reliable proxy for semantic equivalence | my-ai has encoding and multidimensional-state work; semantic quality needs held-out evidence | 🟨 MEASURE | Add adversarial near-neighbor tests and measure false semantic matches. |
| Positional information | Position embeddings, rotary encodings, recurrence, or explicit sequence order | A fixed positional scheme captures every relevant temporal relation | Mesh and Zip Loop use their own state/order mechanisms | 🟨 COMPARE | Test order reversal, long-distance references, and variable-length sequences. |
| Training data | Large text, code, image, audio, video, and structured datasets | More data is always better; dataset scale guarantees coverage or quality | my-ai aims for downloadable datasets and source-tracked research data | 🟥 AUDIT | Maintain a dataset registry with origin, license, date, language, deduplication, contamination checks, and exclusions. |
| Data repositories and model repositories | Hugging Face, Git repositories, dataset hubs, package registries, object stores, and vendor-hosted model catalogs | A public repository is trustworthy, safe, reproducible, licensed for any use, and compatible | my-ai can consume public datasets and code, but must not treat repository presence as validation | 🟥 VERIFY PROVENANCE | Create an allowlisted source index; pin revisions and hashes; scan archives, scripts, weights, licenses, and dependencies before import. |
| Data quality | Filtering, deduplication, normalization, synthetic-data generation, and human curation | Filtering removes bad data without removing useful minority or rare examples | my-ai research pipeline needs source and quality metadata | 🟨 BUILD | Track every transformation and compare model behaviour before and after each filter. |
| Data contamination | Benchmark overlap detection and held-out splits | A benchmark score reflects generalization rather than memorized exposure | Relevant to every my-ai benchmark | 🟥 BLOCK LEAKAGE | Use private or newly generated test sets, deduplicate across splits, and publish contamination checks. |
| Objective / loss function | Next-token prediction, masked prediction, contrastive loss, supervised labels, preference objectives | Optimizing a proxy objective necessarily produces the desired real-world capability | my-ai has learning and readout experiments; objective choice must be task-specific | 🟨 EXPERIMENT | Maintain a task-to-objective map and test whether lower loss predicts better held-out behaviour. |
| Backpropagation | Gradients propagate error through differentiable computation | Gradient descent is the only viable way to learn useful representations | my-ai explores local/online updates as well as conventional training foundations | 🟨 COMPARE | Compare backprop, local rules, evolutionary search, and hybrid learning on matched tasks and budgets. |
| Optimizers | Adam/AdamW, SGD, momentum, schedules, weight decay | A familiar optimizer and default hyperparameters are suitable for every architecture | AdamW and a training loop are retained in the project's training foundations | 🟩 KEEP + TEST | Keep optimizer choice configurable and log learning-rate, gradient, and stability diagnostics. |
| Learning rate and schedules | Warmup, decay, cosine schedules, adaptive rates | One global learning rate is stable across all parameters and phases | my-ai explores value-budget/adaptive learning ideas | 🟨 TEST | Compare fixed, per-group, and value-conditioned learning rates with drift and stability metrics. |
| Batch training | Mini-batches, shuffling, gradient accumulation, distributed batches | Batch averages preserve rare examples and sequence-level structure | Training pipeline needs explicit batch semantics | 🟨 MEASURE | Track rare-case performance and compare batch sizes under equal token/compute budgets. |
| Fine-tuning and adapters | Supervised fine-tuning, LoRA/adapters, instruction tuning | Fine-tuning safely adds a skill without damaging prior skills | my-ai's continual-learning tests already expose interference | 🟥 PRIORITY GAP | Require rehearsal, regression suites, versioned checkpoints, and rollback for every learned update. |
| Preference optimization | Human rankings, reward models, DPO/RLHF-like methods | Human preference labels represent correctness, truth, or all users' values | my-ai's alignment direction is human oversight and informed-user veto, not proof of correctness | 🟨 SEPARATE VALUES FROM FACTS | Keep factual evaluation, preference satisfaction, and safety approval as separate scores. |
| Reinforcement learning | Rewards, policies, exploration, environment feedback | A reward function fully captures the intended goal; agents won't exploit gaps | my-ai's improvement loop needs task-specific evaluators and protected actions | 🟥 TEST REWARD HACKING | Add adversarial reward-hacking tests and independent human review. |
| Sampling and decoding | Greedy, temperature, top-k, top-p, beam search, constrained decoding | Fluent sampling indicates knowledge; deterministic output means certainty | my-ai has sampling-based inference foundations | 🟨 CLARIFY | Report decoding settings and separate output variability from answer confidence. |
| Quantization | INT8, INT4, mixed precision, pruning, distillation, low-rank compression | Smaller models preserve all important behaviours | my-ai targets small-device execution and quantization-aware training | 🟨 MEASURE | Run task-level quality, calibration, memory, speed, and energy tests before and after compression. |
| Distillation | A smaller model learns from a larger model's outputs or hidden states | Teacher outputs are correct and transfer without teacher errors | Potential route for compact my-ai skills | 🟨 EXPERIMENT | Distill only verified examples and measure whether errors are copied or amplified. |
| Retrieval-augmented generation (RAG) | Retrieve passages or records and supply them as context | Retrieved text is relevant, current, authoritative, and faithfully represented | my-ai aims for research memory, source search, and evidence-grounded reports | 🟨 BUILD | Require claim-level citations, source quality ranking, date checks, and contradiction handling. |
| Vector databases | Store embeddings for approximate nearest-neighbour retrieval | Vector similarity is enough to retrieve the right evidence | Could support my-ai memory, but should not replace structured facts or provenance | 🟨 COMPARE | Hybrid retrieval: lexical + vector + graph + exact filters; evaluate each independently. |
| Knowledge graphs | Entities and relations represent structured facts | A graph's edges are complete, correct, and current | my-ai has relationship-graph and concept-registry components | 🟩 KEEP + VERIFY | Attach source, timestamp, confidence, and contradiction state to every edge. |
| External search | Search engines and APIs retrieve current web pages | Search ranking equals source authority or truth | Research agent aims to search and investigate rather than rely on memorized answers | 🟨 AUDIT | Cross-check independent sources and distinguish primary evidence from copied reporting. |
| Tool calling / function schemas | Models emit structured tool requests that an orchestrator executes | A syntactically valid call is safe, authorized, and appropriate | my-ai has plugins, skills, and approval gates | 🟥 SECURITY CRITICAL | Enforce schemas, capability grants, per-call approval, argument limits, and fail-closed behaviour. |
| Agent orchestration | Planner/executor loops, multi-agent delegation, state machines | More agents or longer loops automatically improve outcomes | my-ai separates specialist skills and agent functions | 🟨 MEASURE | Compare single-agent and multi-agent runs on success, cost, latency, and failure propagation. |
| Prompt engineering | System prompts, templates, examples, and context instructions | A prompt can reliably override model limitations or security boundaries | my-ai uses prompt skills and Zip Loop input paths | 🟨 HARDEN | Treat prompts as untrusted input; test prompt injection and instruction/data separation. |
| Context windows | Fixed token windows, truncation, summaries, retrieval | A large context window means all details are attended to and remembered | my-ai explores Zip Loop and persistent memory mechanisms | 🟥 MEASURE SEMANTIC RETENTION | Test recall by position, distraction, compression, and long-session carryover. |
| Memory stores | Conversation logs, summaries, vector stores, databases, caches | Stored data is accurate, relevant, properly scoped, and safe to reuse | my-ai has multiple memory/storage directions | 🟨 GOVERN | Separate episodic, semantic, procedural, and source memory; support expiry, correction, deletion, and provenance. |
| Runtime and inference serving | Model servers, batching, KV caches, schedulers, streaming, GPU kernels | Server throughput predicts an individual user's end-to-end experience | my-ai includes local runtime and application paths | 🟨 BENCHMARK | Measure cold start, first-token latency, total completion, concurrency, RAM, and failure recovery. |
| Hardware accelerators | GPUs, TPUs, NPUs, CPUs, SIMD, specialized memory | Accelerator availability is guaranteed or required for useful AI | my-ai targets CPU-capable and small-device operation | 🟩 KEEP + TEST | Make CPU-only operation a release gate; add optional acceleration without changing semantics. |
| Distributed computing | Data/model/pipeline parallelism, clusters, remote inference | Distribution is free of network, synchronization, privacy, and availability costs | my-ai prioritizes local/private execution but may support optional remote workers | 🟨 OPTIONAL | Define a local-first boundary and make every remote computation explicit and auditable. |
| Operating system and runtime | Linux/Windows/macOS, language runtimes, drivers, containers, native libraries | A dependency that works on one developer machine works everywhere | my-ai is cross-platform and has encountered install/build differences | 🟥 RELEASE GAP | Test clean install, upgrade, offline launch, permissions, and recovery on each supported OS. |
| Package managers and dependencies | npm/pnpm, Python packages, system packages, native libraries | Latest or transitive dependencies are safe, compatible, and reproducible | my-ai uses package and native build dependencies | 🟥 SUPPLY-CHAIN AUDIT | Pin lockfiles, verify provenance and hashes, scan vulnerabilities, and test clean reproducible installs. |
| APIs and cloud services | Hosted model endpoints, search, telemetry, storage, identity, billing | Network access, vendor availability, pricing, and terms remain stable | my-ai's stated direction is local/private and no required external AI API | 🟥 ENFORCE LOCAL MODE | Add network-denied integration tests and disclose optional external calls feature by feature. |
| Databases and persistence | SQL/NoSQL stores, object storage, files, caches | Persistence automatically provides consistency, privacy, backup, and recoverability | my-ai uses local stores and file-backed components | 🟨 HARDEN | Test corruption recovery, migrations, encryption, backups, ownership, and per-user isolation. |
| Caching | Prompt, response, embedding, and KV caches | Cached results remain valid after source, permission, or model changes | Useful for local efficiency but must respect identity and freshness | 🟨 SAFE CACHE | Key caches by model/version, user scope, permissions, and source revision; expire stale evidence. |
| Networking and messaging | HTTP, WebSocket, queues, event buses, streaming | Messages arrive once, in order, and without partial failure | my-ai has parallel I/O and local service communication | 🟨 TEST | Add idempotency, backpressure, bounded queues, timeout, retry, and ordering tests. |
| Observability | Logs, metrics, traces, crash reports | Logs reveal enough to debug without leaking private data | my-ai needs inspectable agent and mesh traces | 🟨 BUILD | Add privacy-filtered traces linking inputs, retrieval, model version, tools, decisions, and outputs. |
| Evaluation benchmarks | Public suites, internal tests, human grading, model-graded tests | A benchmark score equals general intelligence or real-world usefulness | my-ai has benchmark scripts and documented negative results | 🟥 EXPAND | Use multiple independent task families, hidden tests, human review, confidence intervals, and contamination checks. |
| Model-as-judge evaluation | A second model scores answers or compares outputs | The judge is unbiased, consistent, and stronger than the system being judged | Not a substitute for my-ai's frozen independent evaluator | 🟨 LIMIT | Calibrate judges against human labels; use deterministic tests and external review for high-impact claims. |
| Safety and alignment | Policy filters, classifiers, reward models, access controls, human review | A safety layer catches every harmful action or makes a model aligned | my-ai uses explicit gates for consequential operations; coverage must be audited | 🟥 AUDIT | Threat-model the whole path from request to adapter; test bypasses, confused-deputy cases, and rollback. |
| Interpretability | Feature attribution, probes, activation inspection, traces | A plausible explanation faithfully describes the internal cause | NeuroLang and traces aim to make state and decisions inspectable | 🟨 VALIDATE | Compare explanations with controlled interventions; label inferred explanations as hypotheses. |
| Calibration and uncertainty | Confidence scores, abstention thresholds, ensembles | Confidence is calibrated across new domains and distribution shifts | my-ai has abstention-oriented tool selection and unknown handling | 🟩 KEEP + TEST | Measure reliability diagrams, selective accuracy, and out-of-distribution abstention. |
| Privacy and identity | Accounts, access control, encryption, retention settings | Local execution alone guarantees privacy | my-ai targets per-user private data and local operation | 🟥 SECURITY CRITICAL | Verify file permissions, secret handling, account isolation, encryption, deletion, and network egress. |
| Licensing and governance | Dataset, code, and model licenses; consent and policy controls | Downloadable means legally reusable and ethically suitable | my-ai's free-data goal must include license and provenance checks | 🟥 REQUIRE REVIEW | Track license compatibility, attribution, consent restrictions, and model-use terms before training. |
| Energy and environmental cost | GPU-hours, power, cooling, hardware lifecycle | Capability gains justify any compute cost or resource use | Small-device efficiency is a core my-ai goal | 🟨 MEASURE | Publish quality-per-watt and quality-per-Wh results across representative hardware. |
| Product claims and demos | Benchmarks, launch demos, feature lists, model cards | A demo proves robust, general, repeatable capability | my-ai documentation must not overstate prototypes or experiments | 🟥 EVIDENCE GATE | Every public capability claim must link to code, test, benchmark, limitations, and tested version. |

### Foundational assumptions that must never be silently accepted

1. **Scale equals intelligence.** Parameter count, dataset size, context length, and compute are inputs—not proof of capability.
2. **Prediction equals understanding.** Next-token prediction can produce useful behaviour, but its objective alone does not prove grounded understanding.
3. **Fluency equals truth.** A confident, coherent answer can still be false.
4. **Similarity equals meaning.** Embedding proximity, keyword overlap, or attention weight is not proof that two things mean the same thing.
5. **Retrieval equals verification.** Finding a source does not establish that it is accurate, independent, current, or relevant.
6. **A benchmark equals general intelligence.** Scores measure performance on a defined distribution and can be contaminated or overfit.
7. **A tool call equals agency.** A model proposing an action is not the same as safely executing it with authorization.
8. **Memory equals learning.** Saving a transcript or vector does not necessarily change the model's underlying ability.
9. **Fine-tuning equals improvement.** Updates can cause forgetting, regressions, or reward hacking.
10. **More agents equal better reasoning.** Delegation can add cost, inconsistency, and failure propagation.
11. **Local equals private.** Local software can still leak through logs, telemetry, permissions, plugins, or network calls.
12. **Open weights equal open science.** Weights alone do not disclose training data, code, recipe, evaluation, or license rights.
13. **An explanation equals interpretability.** A generated rationale may be a post-hoc story rather than a faithful causal account.
14. **A probability equals calibrated confidence.** Softmax and other normalized scores require calibration tests and do not represent truth.
15. **A safety policy equals safety.** Safety depends on the complete system, tool boundary, permissions, deployment, and adversarial testing.
16. **A successful demo equals production readiness.** Reliability requires repeatable tests, recovery, security, and supported-platform validation.

### New architecture directions to investigate

These are proposals, not claims that the features already exist or will necessarily outperform established methods.

| Idea | Core proposal | Why investigate it | First experiment | Success condition |
|---|---|---|---|---|
| Evidence-carrying cognition | Store each answer as claims connected to sources, observations, deductions, and uncertainty | Prevent unsupported statements from blending with verified facts | Answer a mixed set of sourced, unsourced, and contradictory questions | Every factual claim is traceable; unsupported claims are flagged or withheld |
| Dual-path reasoning | Run a fast local path and a slower verification path only when uncertainty or impact warrants it | Keep routine work efficient while escalating difficult cases | Route tasks by calibrated uncertainty and consequence | Better selective accuracy without unacceptable latency |
| Typed concept substrate | Represent entities, relations, quantities, time, negation, and uncertainty explicitly alongside neural state | Reduce dependence on surface wording and token overlap | Test compositional questions and unseen paraphrases | Beat lexical and current-mesh baselines on frozen held-out tests |
| Memory with proof and expiry | Each memory stores provenance, confidence, scope, timestamp, expiry, and correction history | Prevent stale or mistaken memories from becoming permanent facts | Inject conflicting and outdated facts, then query them | Correctly prefer current reliable evidence and expose unresolved conflicts |
| Reversible learning | Train candidate versions in isolation, replay prior knowledge, and promote only after regression gates | Address catastrophic forgetting and unsafe online changes | Re-run the continual-learning benchmark with rehearsal and rollback | New-task gain with no prior-task regression on hidden tests |
| Mechanism selection by ablation | Treat every architectural feature as optional until its contribution is measured | Avoid keeping complexity because it sounds novel | Automated ablation across representative tasks and hardware | Keep only mechanisms with repeatable benefit or necessary safety value |
| Local-first capability graph | Map every feature to required files, services, network access, permissions, and hardware | Make offline/privacy promises testable | Run all features with outbound networking blocked | Every feature reports whether it works locally and why a dependency is unavailable |
| Self-auditing tool boundary | Tool proposals pass typed schemas, capability checks, policy checks, and per-action approval | Prevent prompt injection and model output from directly becoming authority | Fuzz tool arguments and attempt indirect prompt-injection routes | No unauthorized consequential action executes; every refusal is logged |
| Independent reality checks | Use deterministic code, external primary sources, and human review rather than relying only on another model | Reduce correlated model-judge errors | Compare model-only judging with independent checks | Lower false acceptance rate on deliberately misleading cases |
| Compute-budgeted intelligence | Allocate memory, inference ticks, retrieval, and verification according to task difficulty and risk | Target useful capability on Raspberry Pi-class hardware | Compare fixed budget against adaptive budget on the same tasks | Equal or better quality with lower average energy and memory |
| Cross-representation learning | Train the same concept across text, structured data, diagrams, audio, and actions where available | Test whether a concept representation transfers between modalities | Hold out one representation during training and test transfer | Measurable transfer beyond modality-specific baselines |
| Contradiction-first research | Search specifically for evidence that could disprove a working hypothesis | Reduce confirmation bias in research reports | Give the research agent contested claims and require counter-evidence | Reports surface material counter-evidence and revise conclusions correctly |

### Repository, dataset, and dependency intake checklist

Before my-ai imports or executes anything from a repository, model hub, dataset hub, package registry, or downloaded archive:

- Record canonical project/source URL, owner, immutable revision, release date, and retrieval date.
- Verify cryptographic hashes and signatures when available.
- Inspect license, model card, dataset card, attribution, consent, and usage restrictions.
- Identify executable install scripts, build hooks, native binaries, and transitive dependencies.
- Scan archives for path traversal, unexpected files, secrets, and unsafe payloads.
- Parse data in a restricted environment; never execute dataset content as code.
- Check for duplicates, benchmark contamination, poisoning indicators, and personal data.
- Record preprocessing, filtering, transformations, and train/validation/test membership.
- Keep downloaded artifacts quarantined until review passes.
- Make every imported component removable and reproducible from a pinned manifest.

### Evidence rule for this section

A foundation is not a weakness merely because another architecture uses it. A distinctive design is not an advantage merely because it is different. For every row, compare a clear baseline, identical task and resource budgets, held-out data, safety constraints, and reproducible results. Mark claims as implemented, tested, demonstrated, proposed, or unverified. Do not call a modern AI system a liar when the issue is a known limitation, an uncertain claim, a misleading presentation, or a deliberate false statement; identify which one the evidence supports.

## Change flag workflow

Every matrix row has a **Change flag**. It is a proposal marker, not permission to modify code automatically.

| Flag | Meaning | Required next step |
|---|---|---|
| 🟩 KEEP + TEST | Preserve the current approach while expanding validation | Add tests and retain only if results remain positive |
| 🟨 REVIEW / VERIFY / EXPERIMENT | Evidence is incomplete or the design needs comparison | Write a hypothesis, baseline, controlled experiment, and pass/fail threshold |
| 🟥 PRIORITY GAP / REVISIT CLAIM / AUDIT | A limitation, failed result, or security concern needs attention | Create a tracked task; do not describe the capability as solved |

### New-idea proposal fields

For every proposed change, record:

| Field | What to write |
|---|---|
| Component | Exact matrix row or code subsystem |
| Current behaviour | What the code demonstrably does now |
| Shared baseline | How comparable AI systems commonly solve the same problem |
| Difference to preserve | What is genuinely useful or distinctive in my-ai |
| New idea | The proposed replacement, addition, or experiment |
| Hypothesis | The measurable result expected and why |
| Test | Dataset, baseline, hardware, seeds, and held-out cases |
| Acceptance threshold | Numeric pass condition defined before running |
| Risks | Quality, privacy, security, latency, memory, and maintenance effects |
| Decision | Keep, revise, reject, or request human approval |
| Evidence | Links to code, tests, benchmark output, and decision record |

## Rules for keeping the comparison honest

1. Do not claim that all other AI systems share one architecture or capability.
2. Do not mark a feature as working merely because a wiki page, interface, type, or placeholder exists.
3. Distinguish implemented, tested, and demonstrated.
4. Compare against named systems and fixed versions when a product-specific comparison is requested.
5. Use the same tasks, data splits, hardware, and evaluation rules for competing approaches.
6. Never promote a new design because it sounds more advanced. Promote it only after it beats the baseline without breaking safety or regression checks.
7. Preserve human approval for consequential actions and protected system changes.

## Research basis

The current repository's mesh experiment report is the source for the measured statements in this page: [Mesh research results](../docs/MESH_RESEARCH_RESULTS.md). In particular, it reports no held-out paraphrase generalisation in the tested mesh setup, a measurable wave-layer benefit for retention/recall, continual-learning interference, and a self-improvement run with zero accepted proposals. These findings apply to those experiments; they are not universal conclusions about every possible future version of my-ai.

---

*This matrix is a living engineering document. Update its status only when code, tests, or reproducible benchmark evidence changes.*
