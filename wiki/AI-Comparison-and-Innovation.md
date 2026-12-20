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
