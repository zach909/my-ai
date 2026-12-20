# Modern AI Foundations: Similarities, Differences, and Ideas for OneBrain

**Purpose:** Map the foundations shared by modern AI systems, distinguish their major architectural choices, and turn the comparison into testable ideas for NeuroClaw and OneBrain.

This is an engineering comparison, not a claim that every AI system uses every technique. ChatGPT-style large language models are representative transformer-based systems; other systems use different architectures. OneBrain is treated here according to the repository's stated design: a local-first byte-input neural mesh with hyperdimensional state, Vale budgeting, skill regions, memory, and local tools. A feature described in this document is not considered implemented merely because it appears here.

## 1. Shared foundations

| Foundation | What modern AI systems share | Why it matters to OneBrain |
|---|---|---|
| Numerical representation | Information is converted into numerical states that a machine can process. | OneBrain's byte and hyperdimensional representations serve this same basic purpose through a different encoding. |
| Learned parameters | Systems use adjustable values or stored learned structures to capture regularities from data. | OneBrain's weights, vectors, graphs, and Vale state need measurable learning rules and checkpoints. |
| Training from examples | Capabilities are acquired by exposing a system to examples, tasks, feedback, or environments. | Build a repeatable training pipeline with provenance, held-out data, and reproducible runs. |
| Distributed computation | Large workloads are divided across operations, devices, batches, or workers. | Keep parallel training and inference measurable, while preserving deterministic small-device operation. |
| Context processing | A system must combine current input with relevant preceding information. | Test whether the mesh retains the right context, for how long, and at what memory cost. |
| Generalization | Useful systems must handle inputs beyond memorized training examples. | Measure transfer to new wording, domains, formats, and combinations of known concepts. |
| Optimization | Learning requires a rule for changing parameters to reduce errors or improve a target score. | Compare OneBrain's plasticity and Vale updates against controlled baselines. |
| Feedback | Systems improve through labels, preference signals, rewards, corrections, or measured outcomes. | Keep user feedback distinct from factual verification and automated reward signals. |
| Inference | A trained system must turn new input into an output under runtime constraints. | Benchmark answer quality, latency, memory, energy, and failure rates on target hardware. |
| Evaluation | Capabilities must be tested with repeatable tasks and metrics. | Use fixed benchmark sets and regression tests before accepting a new engine version. |
| Safety constraints | Capable systems need limits on actions, data access, and unsafe outputs. | Preserve local permissions, approval gates, audit logs, and reversible experiments. |
| Data quality | Model behavior depends heavily on the accuracy, coverage, balance, and provenance of its data. | Track source, license, date, quality, and transformations for every training dataset. |


## 1A. Flags: a different option for every similarity

A **similarity** identifies a problem or capability that modern AI systems share. A **flag** deliberately chooses a different way to solve it in OneBrain. An **idea** turns that alternative into a concrete design or experiment. A flag is a proposal until it is implemented and passes its tests.

| Similarity | Flag: a different option for OneBrain | Idea to develop and test |
|---|---|---|
| 1. Numerical representation | **Represent meaning as relationships and state, not only as token or byte sequences.** | Build a concept-and-relation representation that links byte patterns to learned concepts, context, and source evidence. Compare it with the current byte-only path on unseen language tasks. |
| 2. Learned parameters | **Use a living, structured knowledge state instead of relying only on a fixed mass of weights.** | Combine mesh weights with explicit concept, relationship, and memory records. Measure whether updates are easier to inspect, reverse, and retain without damaging prior skills. |
| 3. Training from examples | **Learn through active experiments and questions, not only passive exposure to large datasets.** | Let OneBrain identify uncertain concepts, request or select informative examples, run controlled learning trials, and record what changed. Compare data efficiency against random example selection. |
| 4. Distributed computation | **Use event-driven, sparse activity over a connected architecture rather than activating every computation equally.** | Keep the conceptual mesh connected while scheduling only relevant regions and messages. Benchmark energy, latency, and task quality; do not silently replace the intended topology with an unrelated sparse network. |
| 5. Context processing | **Maintain a continuously updated state with explicit context boundaries instead of depending on a single fixed context window.** | Prototype a Zip Loop working context with timestamped input/output events, expiration rules, and links to durable memory. Test long tasks, interruptions, and context recovery. |
| 6. Generalization | **Build reusable causal and relational models rather than relying mainly on statistical pattern completion.** | Train on relationships and action/outcome examples, then test on new combinations and counterfactual cases that were not present in training. |
| 7. Optimization | **Use value-conserving, stability-aware plasticity instead of making every update solely a global loss-minimization step.** | Formalize Vale updates with bounded local changes, conservation checks, and rollback. Compare learning speed, stability, and forgetting against a gradient-based baseline. |
| 8. Feedback | **Separate user preference, factual evidence, and real-world outcome signals instead of blending them into one reward.** | Maintain distinct feedback channels with provenance and confidence. Test whether the system can accept a style correction without changing factual beliefs. |
| 9. Inference | **Use iterative settling and adaptive computation rather than always generating a fixed sequence of tokens.** | Let mesh activity continue until a measurable stop condition is reached, with strict tick and resource limits. Compare answer quality and latency against fixed-step inference. |
| 10. Evaluation | **Use external, task-grounded verification rather than trusting the model's own confidence or self-judgment.** | Create independent evaluators for code, arithmetic, source support, and tool outcomes. Track false acceptance and false rejection rates. |
| 11. Safety constraints | **Make permissions and reversible actions part of the execution architecture, not merely a final response filter.** | Require every tool to declare permissions and impact; add approval gates, audit trails, sandboxing, and rollback tests for consequential actions. |
| 12. Data quality | **Treat knowledge as sourced, versioned claims rather than absorbing every training statement as unquestioned truth.** | Store source, date, license, confidence, and conflicting evidence with each claim. Add freshness checks and tests for misinformation and stale facts. |

### How to read the flags

- **Similarity** = the shared requirement both kinds of AI must address.
- **Flag** = OneBrain's intentionally different architectural choice.
- **Idea** = a buildable mechanism or experiment that makes the flag real.
- **Test** = evidence required before claiming the alternative works.

The goal is not to make OneBrain different for the sake of difference. Each flag should offer a measurable advantage such as better local efficiency, inspectability, continual learning, memory reliability, compositional reasoning, or safer tool use. If it does not beat a simple baseline on its stated goal, revise or reject it.


## 2. Major architectural differences

### Transformer-based language models

Typical large language models commonly use:
- A tokenizer that maps text into token IDs.
- Learned token embeddings and positional information.
- Transformer blocks with attention and feed-forward computation.
- Large-scale pretraining, commonly using next-token prediction.
- Fine-tuning and preference or instruction training to shape responses.
- A decoding procedure that selects output tokens from model scores.
- Optional external systems for retrieval, tools, memory, and multimodal input.

The transformer is the neural architecture. Retrieval, tools, long-term memory, moderation, and user interfaces are often separate systems around it rather than properties of attention itself.

### OneBrain / NeuroClaw direction

The repository describes a different route:
- Direct byte-oriented input rather than a conventional text-token vocabulary.
- Hyperdimensional vectors and a mesh of interacting internal states.
- Vale budgeting and plasticity rules.
- Skill regions for specialized behavior.
- Associative memory and local model state.
- A local-first runtime and permission-controlled tools.

These are design distinctions, not proof of equivalent capability. A byte input path does not automatically provide language understanding; a dense mesh does not automatically provide better reasoning; a memory store does not automatically provide reliable recall. Each claim needs a task, baseline, and measured result.

### Key differences to preserve in experiments

| Question | Transformer baseline | OneBrain experiment |
|---|---|---|
| Input encoding | Subword or other tokenizer IDs | UTF-8 bytes and hyperdimensional encoding |
| Main computation | Attention and feed-forward blocks | Mesh propagation and state interaction |
| Context | Attention over a context window, often supplemented by external memory | Persistent or transient mesh state plus associative memory |
| Specialization | Dense model, routed experts, or external tools | Skill regions and expert groups |
| Learning | Gradient-based optimization and later alignment stages | Vale/plasticity updates and the training mechanisms implemented in OneBrain |
| Output | Token probability distribution followed by decoding | The actual OneBrain output/scoring and decoding path |
| Deployment | Often server/GPU infrastructure for frontier models | Local-first execution with explicit device budgets |

## 3. Ideas worth testing

The ideas below are proposals. They should be implemented only after a baseline test demonstrates a real weakness.

### A. Learning and optimization

1. **Baseline tournament:** Train the same small task with the current OneBrain learner, a simple gradient-based baseline, and a fixed non-learning baseline. Compare accuracy, convergence, memory, and runtime.
2. **Plasticity ablation:** Disable Vale adaptation, then disable other plasticity mechanisms one at a time. Measure which mechanism actually contributes.
3. **Learning-rate controller:** Adjust update size from measured prediction error and stability, with hard bounds and a reproducible schedule.
4. **Replay buffer:** Retain a balanced sample of earlier tasks so new learning can be tested for catastrophic forgetting.
5. **Curriculum scheduler:** Increase task difficulty only after the model reaches a defined success threshold; retain a fixed evaluation set that is never trained on.
6. **Checkpoint selection:** Keep the best validated checkpoint, not simply the newest checkpoint.
7. **Data provenance ledger:** Store source, license, timestamp, preprocessing steps, and evaluation split for every dataset.

### B. Representation and reasoning

8. **Byte-versus-token benchmark:** Compare byte input, a compact learned tokenizer, and a conventional tokenizer on identical tasks and compute budgets.
9. **Compositional generalization tests:** Train on individual concepts and test unseen combinations to distinguish rule learning from memorization.
10. **State observability:** Record interpretable summaries of active dimensions, mesh regions, and state changes for each reasoning step.
11. **Reasoning trace validation:** Require intermediate claims to be checkable against input evidence or a testable operation; do not treat a long trace as proof.
12. **Uncertainty calibration:** Measure whether confidence corresponds to actual correctness. Add abstention when confidence is poorly calibrated.
13. **Contradiction handling:** Store conflicting claims with their sources and dates instead of silently overwriting one with another.
14. **Hypothesis competition:** Generate a small set of candidate explanations, score them against evidence, and retain the simplest explanation that survives tests.

### C. Memory and context

15. **Working-versus-long-term memory:** Separate temporary conversation state from durable facts, learned skills, and episodic records.
16. **Memory admission test:** Store information only when it is useful, novel, sufficiently supported, and permitted.
17. **Memory decay and refresh:** Recheck time-sensitive facts and mark stale records instead of presenting them as current.
18. **Recall benchmark:** Test exact recall, paraphrased recall, distractor resistance, and whether the system can say it does not know.
19. **Source-linked memory:** Keep a pointer to the original evidence for every factual memory.
20. **Context compression test:** Compare compressed context with the uncompressed source and measure what facts, relations, and uncertainty were lost.

### D. Skills, tools, and environment

21. **Skill contracts:** Give every skill a declared purpose, inputs, outputs, permissions, resource limits, and tests.
22. **Skill routing benchmark:** Compare automatic routing with a fixed router and a human-selected expert. Track wrong-route cost as well as accuracy.
23. **Tool-use sandbox:** Run generated code and external actions in a restricted environment with time, filesystem, and network limits.
24. **Plan-execute-verify loop:** Require tool actions to return observable results; verify the result before reporting success.
25. **Browser observation/action separation:** Separate reading a page from clicking or submitting. Require explicit permission for consequential actions.
26. **Failure recovery:** Add bounded retries, rollback where possible, and a clear record of what changed.
27. **Local-first connectors:** Prefer local files, local services, and user-authorized integrations; disclose when a task requires network access.

### E. Multimodal learning

28. **Modality-specific encoders:** Keep image, audio, and sensor encoders separate initially, then test how their representations connect to shared concepts.
29. **Cross-modal grounding:** Train on aligned examples such as sound plus source, image plus description, and action plus observed result.
30. **Temporal memory:** Preserve event order and duration for audio, video, and interactive tasks.
31. **Sensor uncertainty:** Track sensor quality and missing data; do not turn an uncertain observation into a certain fact.
32. **Progressive curriculum:** Begin with one modality and simple labels, then add combinations only after each stage passes held-out tests.

### F. Reliability, alignment, and evaluation

33. **Independent verifier:** Use a separate checking process for calculations, citations, code tests, and high-impact tool actions.
34. **Permission-first action policy:** Classify actions by impact. Require user approval for irreversible, external, financial, account, or destructive actions.
35. **Adversarial test suite:** Test prompt injection, malicious files, misleading instructions, corrupted memory, and tool-result spoofing.
36. **Capability scorecard:** Report task success, calibration, robustness, latency, memory, energy, and safety violations separately.
37. **Regression gate:** Reject a change if it improves one benchmark while causing an unacceptable regression in another.
38. **Human correction loop:** Record corrections with consent and provenance; test whether the correction generalizes before changing shared model state.
39. **Versioned experiments:** Keep experimental weights and skills separate from approved releases, with reproducible configurations and rollback.
40. **No self-certification:** The system being evaluated must not be the sole judge of whether its own result is correct.

## 4. Suggested experiment order

| Order | Experiment | Pass condition |
|---:|---|---|
| 1 | Establish fixed baseline tasks and resource measurements | Results reproduce across repeated runs. |
| 2 | Byte-versus-token input comparison | Same task, data, and compute budget; report quality and cost. |
| 3 | Vale/plasticity ablations | Each retained mechanism has a measurable contribution. |
| 4 | Compositional generalization | Performance holds on unseen combinations, not just training examples. |
| 5 | Memory and forgetting tests | New learning does not erase earlier validated capabilities beyond an agreed limit. |
| 6 | Skill routing and tool verification | Wrong routing and unverified actions are measured and bounded. |
| 7 | Uncertainty and independent verification | The system abstains or escalates when evidence is insufficient. |
| 8 | Multimodal grounding | Cross-modal tasks beat modality-only controls on held-out data. |
| 9 | Local-device optimization | Quality remains within a defined tolerance while resource use falls. |
| 10 | Integrated system evaluation | The complete system passes regression, security, and capability gates. |

## 5. Required measurement rules

- Compare systems on the same task, data split, and resource budget whenever possible.
- Keep training, validation, and test data separate. Never tune on the final test set.
- Report sample counts and uncertainty, not only a single score.
- Include simple baselines; a complex new mechanism must beat them.
- Measure wall-clock time, peak memory, storage, and energy where hardware permits.
- Record failed runs and negative results.
- Do not infer intelligence from parameter count, mesh density, model size, benchmark cherry-picking, or fluent explanations.
- Treat a proposed mechanism as experimental until independent tests support it.
- Keep safety and permission tests as release blockers, not optional quality metrics.

## 6. Highest-value direction

The most valuable next step is not to add every proposed mechanism. It is to build a reliable experiment harness that can tell which mechanisms work.

Priority:
1. Establish reproducible baselines.
2. Measure byte encoding, mesh propagation, and Vale learning independently.
3. Test generalization and forgetting.
4. Make memory source-linked and uncertainty-aware.
5. Verify tool actions independently and enforce permission gates.
6. Add multimodal learning only after the single-modality pipeline is measurable.
7. Promote an experiment into the approved engine only when it passes the regression gate.

**Core principle:** A different architecture is an opportunity to test a different hypothesis, not evidence of superiority. OneBrain should earn each claimed capability through reproducible results.
