# Modern AI Foundations: Similarities, Differences, and Ideas for OneBrain

**Purpose:** Continuously discover and list as many meaningful similarities as possible across modern AI models, especially similarities in their machine-learning and inference architectures. For every similarity, identify different opportunities for OneBrain: alternative approaches, new flags, concrete plans, candidate mechanisms, and experiments that could solve the same underlying problem in a genuinely different way. The document is an expanding research and design record: each new pass must add non-duplicative similarities and new alternative flags, explain how each proposed alternative could work, and identify tests and unresolved questions. Do not merely describe existing AI systems or repeat earlier ideas. The goal is to explore a broad range of distinct possibilities and turn the strongest ones into testable OneBrain design directions.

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


## 1B. Flags proposed directly by the user

These flags capture the additional architectural directions discussed for OneBrain. They are design proposals, not claims that the mechanisms already exist or are proven. Keep experiments isolated so a failed mechanism cannot damage the approved system.

### Goals, learning, and memory

| Flag | Proposed direction | What to prototype and measure |
|---|---|---|
| Goal-driven intelligence | **Pursue explicit goals rather than making pattern matching and data prediction the entire objective.** | Represent goals, constraints, progress, and completion criteria. Evaluate success on held-out tasks where the wording and path to success vary. |
| File-based learning | **Use files as a durable knowledge store.** | Save, index, revise, and retrieve learned records with provenance. Measure recall, update cost, and corruption recovery. |
| Dataset-native learning | **Explore an AI whose primary learning system is a structured dataset that changes as it learns, rather than a neural network.** | Define records, relationships, update rules, conflict handling, and retrieval. Compare it with a neural baseline on learning, reasoning, storage, and generalization. |
| Network-state snapshots | **Use snapshots of neural activity as a form of memory.** | Capture neuron activation/state patterns, associate them with experiences, and test whether restoring or matching snapshots helps recall without confusing unrelated contexts. |
| Growing neural architecture | **Allow the system to create new neurons when existing capacity is insufficient.** | Add neurons in an isolated experimental branch, define when growth is triggered, and test whether new capacity improves performance without destabilizing old skills. |
| Reality-first learning | **Treat direct observation and interaction with the real world as the primary evidence source; treat human explanations as secondary evidence.** | Record observations, sensor reliability, conditions, and repeatability. Distinguish direct observation from interpretation and reported claims. |
| Self-verifying encyclopedia | **Maintain an internal wiki as the trusted, versioned knowledge base, and write claims into it only after an evidence-review process.** | For each claim, inspect sources one at a time, test internal consistency and physical possibility, simulate where simulation is meaningful, assess source authorship and incentives, compare independent evidence, and retain contradictions. Ask the user about unresolved unusual claims when appropriate. Publish with evidence links, verification status, and calibrated confidence; use “unknown” when evidence is insufficient. The wiki is an organized record, not an infallible authority. |
| Goal-based training | **Train by accomplishing goals and evaluating outcomes, not only by predicting the next piece of data.** | Use task environments with explicit success criteria, repeatable trials, and held-out goals. Prevent reward hacking by independently checking outcomes. |
| Self-correction and experimentation | **Let OneBrain inspect and revise its own prior outputs and predictions, evaluate its actions, run experiments, document results, and propose verified discoveries for the wiki.** | Keep immutable audit history; edits create revisions rather than erase what was said. Separate experiment results from verified knowledge. Ask users for ratings and compare predicted feedback with actual feedback. |
| Randomized exploration | **Use controlled random perturbations to explore different solution regions instead of following only one locally promising optimization path.** | Run multiple seeded trials, vary exploration strength, compare against deterministic optimization, and retain only independently validated improvements. |

### Computation and representation

| Flag | Proposed direction | What to prototype and measure |
|---|---|---|
| Single-pass execution | **Explore a coordinated execution plan that brings required context into the processor once and produces the result after one planned execution, minimizing repeated RAM–CPU transfers and unnecessary stages.** | Profile actual memory traffic, cache misses, synchronization, latency, and energy. Compare with a staged baseline. Do not assume all transfers can be eliminated: capacity limits, cache behavior, interrupts, and dependencies may still require data movement. |
| Temporal neuron | **Add a time-sensitive unit whose activity represents time.** | Test encoding of timestamps, intervals, duration, ordering, and periodicity; compare with explicit timestamp features. |
| Causal-tree reasoning | **Represent reasoning as a tree of causes and consequences rather than requiring neuron-based thought as the only representation.** | Let the system revise branches and internal controls; test causal prediction, counterfactuals, and consistency against observed outcomes. A tree may coexist with other representations. |
| Simultaneous event integration | **Represent multiple events and their relationships together when the input provides them simultaneously, rather than forcing every task into a word-by-word sequence.** | Compare whole-input, event-based, and sequential processing on tasks involving concurrent events, temporal order, and cross-event dependencies. |

### Architecture growth and multi-agent organization

| Flag | Proposed direction | What to prototype and measure |
|---|---|---|
| Expand without discarding | **Allow existing networks to improve, change, or coexist with newly built specialized networks. New networks gain controlled access to existing capabilities; working networks are not discarded just because a new architecture is introduced.** | Use versioned modules, explicit interfaces, compatibility tests, and rollback. Measure capability retention and cross-network transfer. |
| Collaborative agents | **Allow multiple agents to divide work and collaborate through messages or exchanged network-state snapshots.** | Compare message-only collaboration, snapshot exchange, and independent work. Track communication cost, privacy boundaries, error propagation, and combined task success. |
| Governance alternatives | **Support both a dictatorship model, where one coordinating agent directs the others, and a democracy model, where agents contribute weighted votes that combine into a decision.** | Make the governance mode explicit per task. Test decision quality, deadlock, minority evidence preservation, coordinator failure, and resistance to coordinated bad votes. Treat votes as decision inputs, not proof of truth. |
| Fault isolation | **Separate system parts so one faulty or compromised part cannot destroy the whole system.** | Use process or module boundaries, least-privilege interfaces, resource limits, health checks, backups, and recovery tests. Inject failures and verify that unaffected capabilities remain available. |

### Uncertainty and evaluation

| Flag | Proposed direction | What to prototype and measure |
|---|---|---|
| Competing explanations with self-estimated uncertainty | **Keep multiple plausible explanations alive when evidence is incomplete or conflicting, and estimate how uncertain the system is about each claim.** | Calibrate confidence against observed correctness, preserve evidence for each hypothesis, and abstain when confidence is not reliable. |
| User feedback as an evaluation signal | **Ask users to rate outcomes and compare predicted user feedback with actual ratings, without treating preference as factual verification.** | Keep preference labels separate from evidence and task success; measure calibration and avoid changing factual records solely to satisfy a rating. |

### Implementation rules

- Preserve previous working networks, datasets, files, and validated capabilities. New approaches must be additive, versioned, and reversible.
- Keep experimental components isolated from approved components. A failure in one learner, agent, or network must not corrupt the whole system.
- Do not treat a simulation as proof that a claim is true in the real world. Simulations test consistency under their assumptions; observations and independent evidence test those assumptions.
- The internal wiki must show sources, dates, confidence, contradictions, and verification status. “Trusted” means governed by a transparent verification process, not immune to correction.
- Self-editing must preserve an audit trail. The system may revise its answer or prediction, but it must not silently rewrite the historical record of what it previously said or did.
- Every flag needs a baseline, an isolated experiment, explicit success criteria, and regression tests before promotion.


## 1C. Additional flags and refinements from the next similarity round

These proposals extend Section 1B. They record the user's intended mechanisms without implying that they are already implemented.

### Attention, context, and compression

| Flag | Proposed direction | What to prototype and measure |
|---|---|---|
| Always-running context optimizer | **Add a dedicated net skill: a continuously running sub-network that monitors incoming context and signals the main AI when it should wake up and process something.** It is part of the AI and learns alongside it, but is not connected as an ordinary member of the main network or routed through the normal mixture-of-experts pool. | Define its input stream, wake/sleep signal, resource budget, false-wakeup and missed-wakeup costs, and learning interface. Compare it with always-on main-network processing and a conventional router. |
| Meaning-preserving compression | **Compress information by passing it through the network and reconstructing it through the prompt/output path, aiming for the same effective input behavior without retaining the full original representation.** | Compare outputs and downstream task performance using original versus compressed context. Measure information loss, reconstruction fidelity, size reduction, latency, and cases where a small lost detail changes the answer. |
| Round-trip wave compression | **Explore the hypothesis that sending a complete input through the network and back through its output path produces a shorter representation because the returned wave is weaker.** | Treat this as a testable hypothesis, not a guaranteed property. Specify the wave amplitude and decoding rules; test whether compression is real, repeatable, and meaning-preserving. Check whether information is lost rather than merely represented at lower amplitude. |

### Cross-modal learning and causal understanding

| Flag | Proposed direction | What to prototype and measure |
|---|---|---|
| Paired-input cross-prediction | **Train on paired inputs so that, when given one input, the network predicts or projects the other; train in the reverse direction as well.** | Use aligned pairs such as image/sound, sound/source, and observation/action. Hold out pairings and test whether each modality predicts useful information about the other without simply memorizing labels. |
| Causal explanation examples | **Develop explicit examples showing when one event or condition causes another, and when two events merely occur together.** | Build a controlled benchmark with interventions, confounders, and counterexamples. The exact preferred mechanism remains to be specified; do not equate correlation with causation. |
| Temporal pulse representation | **Use the previously proposed pulsing/temporal neuron mechanism to represent change and cause-and-effect relationships over time.** | Test event order, delays, duration, and intervention outcomes against timestamped and non-temporal baselines. |

### Planning, exploration, and learning from outcomes

| Flag | Proposed direction | What to prototype and measure |
|---|---|---|
| Bounded exhaustive path exploration | **For a goal, explore and attempt all feasible solution paths rather than prematurely committing to one predicted path.** | Enumerate paths within explicit time, energy, memory, and safety limits. Compare coverage and success with heuristic search; record unexplored paths when resource limits stop the search. |
| Goal-based reward | **Use goal achievement as the main reward signal for planning and action.** | Reward verified completion, with smaller secondary rewards for efficient action. Prevent reward hacking by checking the actual outcome independently. |
| Speed-with-correctness reward | **Give a small additional reward for taking action quickly, but give substantially more reward for being correct.** Let the system predict its own accuracy and certainty, then compare those predictions with verified outcomes. | Measure time-to-action, correctness, calibration, premature actions, and abstentions. Make urgency depend on available resources and deadlines; for example, a critically low battery can make preserving or completing essential work urgent. Never let speed outweigh correctness or safety. |
| Goal hierarchy | **Resolve competing goals through an explicit hierarchy of priorities.** | Define priority, dependencies, deadlines, and resource constraints. Test whether lower-priority goals yield appropriately and whether high-priority goals remain achievable. |
| Outcome journal and retry | **When pursuing multiple goals, record what worked and what failed, then use that record to plan the next attempt.** | Store per-goal actions, observed outcomes, failed assumptions, and revisions. Test whether retries improve success without repeating the same failed strategy indefinitely. |
| Confidence-based novelty detection | **Use predicted confidence to help recognize unfamiliar or poorly understood situations.** | Calibrate confidence on known and novel tasks; test whether low confidence triggers investigation, a fresh-context review, or a request for evidence rather than an unsupported answer. |
| Curiosity from surprising interaction | **Reward exploration when a response from the user produces an outcome the AI did not expect.** | Predict likely user responses, compare them with actual responses, and use informative surprises to select follow-up experiments. Separate curiosity reward from assuming that an unexpected response is automatically true or good. |

### Knowledge transfer and specialist verification

| Flag | Proposed direction | What to prototype and measure |
|---|---|---|
| Wiki-and-tool skill transfer | **Use the internal wiki, reusable tools, and a skill store to preserve solutions so they can be applied to new tasks.** | Record the original task, conditions, reusable procedure, limits, and evidence. Test transfer on new tasks and detect when a stored solution does not apply. |
| Specialist task verification | **Test a new skill by assigning a real task to a subordinate AI or specialist sub-network and checking its result.** | Give the specialist a bounded task with observable success criteria. Independently verify the output and compare it with a baseline before accepting the skill. |
| Hierarchical certainty review | **When certainty searching indicates that a belief or answer needs review, delegate it down the AI hierarchy to another AI with a clean context and controlled access to the relevant information. The reviewer returns its assessment to the original AI.** | Preserve the original evidence and question, isolate the reviewer's context, log what information it received, and compare independent assessments. Test for shared blind spots, context contamination, and correlated errors. |

### Open item

- **Internal contradiction resolution remains unsolved.** OneBrain needs a defined mechanism for detecting conflicts between existing beliefs and new evidence, deciding what to revise, and preserving the history and sources of both claims. Do not silently overwrite either claim until this mechanism is designed and tested.

### Additional design constraints

- The always-running context optimizer is a separate net skill, not an ordinary mixture-of-experts member. Its resource use and wake-up decisions must be measurable.
- Compression must be evaluated by downstream behavior and information preservation, not by a claim that a weaker wave necessarily contains the same information.
- Resource-aware exploration must be bounded. “Try every path” means every feasible path within declared budgets and safety constraints, not unbounded execution.
- Reward speed only as a secondary consideration. Verified correctness, goal completion, and safety take priority.
- Confidence is a prediction to calibrate against outcomes, not proof that a claim is true.
- Specialist review and agent voting are independent evidence-gathering or decision mechanisms; neither majority agreement nor a clean context guarantees correctness.


## 1D. Unknowns to investigate

These are questions the user has not answered or selected an architecture for yet. Keep them separate from accepted flags; do not treat an unanswered question as agreement with the conventional AI approach.

| Topic | What is currently unknown | What needs to be understood or decided |
|---|---|---|
| Attention / relevance selection | The user has not yet chosen how the model should identify which information is relevant to other information. | Explain attention in plain language, then compare it with alternatives such as direct relationship lookup, graph traversal, scoring, and the dataset-native engine. |
| Multiple representations of a concept | The user has not yet chosen whether or how one concept should have different internal representations depending on context. | Explain the problem with concrete examples and compare a single canonical record, context-specific representations, and linked representations. |
| Causal understanding mechanism | The user wants examples distinguishing causation from correlation, but the specific internal mechanism is undecided. | Develop concrete intervention and counterexample cases before selecting a representation or algorithm. |
| Internal contradiction resolution | The mechanism for resolving conflicts between existing beliefs and new evidence remains unsolved. | Design a process that detects conflicts, evaluates evidence and provenance, and preserves the history of both claims. |

**Rule:** When the user says “I don't know,” record the topic here as undecided. Do not convert it into a chosen flag. Explain the concept when useful, then let the user decide whether to adopt, reject, or modify an approach.


## 1E. Chatbot architectures without a persistent world model

The user wants to explore a chatbot whose intelligence does not depend on maintaining a permanent internal map of the world or a persistent concept graph. Knowledge can remain in files, while the model's computation finds and uses relevant information to answer the current message.

| Flag | Proposed direction | What to prototype and measure |
|---|---|---|
| File-relationship answer engine | **Keep information in files and make the relationships between records the basis of answering.** The engine searches relevant connections and constructs an answer without requiring a permanent internal world model. | Define how relationships are represented, discovered, ranked, and traversed. Test multi-hop questions, conflicting records, missing information, and whether the answer can cite its supporting records. |
| Question-to-answer engine | **Turn the user's message into a query, retrieve relevant information, and compute the best answer from the retrieved material.** | Test query interpretation, retrieval precision and recall, answer grounding, and the ability to say that the files do not contain enough information. |
| Temporary reasoning structure | **Construct a temporary working structure only while answering a question, then discard it instead of retaining a permanent world map.** | Measure whether temporary structures support multi-step reasoning and whether discarding them avoids stale assumptions. Test follow-up questions that need prior conversation context separately from durable world knowledge. |
| Pattern-matching response engine | **Match the current message and conversation against learned examples or response patterns, then select and combine useful matches without building a persistent concept map.** | Test novel wording, unfamiliar combinations, ambiguity, and adversarial examples. Measure whether the engine can answer beyond near-duplicate examples and avoid unsupported pattern completion. |
| Hybrid file-and-temporary-reasoning engine | **Combine the file-relationship answer engine with temporary reasoning: keep durable knowledge in files, retrieve relevant relationships for each question, reason over them temporarily, and discard the temporary structure afterward.** | Compare against each component alone on multi-step questions, consistency across sessions, memory use, answer grounding, and generalization. This is a candidate architecture, not a final selection. |

### Design distinction

- A **persistent world model** stores an ongoing internal representation of entities, concepts, and how the world relates.
- A **file-based knowledge store** retains source information and explicit record relationships without requiring the chatbot to maintain a continuously active world model.
- A **temporary reasoning structure** is assembled for one task and discarded when that task is complete.
- Conversation history may still be retained as dialogue context; that is distinct from maintaining a permanent model of the world.

The preferred direction to investigate is the hybrid file-and-temporary-reasoning engine. Keep it as a proposal until it is compared with the other designs on the same tasks.


## 1F. Deep machine-learning architecture comparison: shared problems and alternative solutions

**Scope:** This section covers the internal ML model and its inference-time computation: how it represents input, relates information, maintains state, selects relevant information, composes answers, and produces outputs. It deliberately excludes training procedures, datasets as training material, optimizers, hardware, deployment, and application features.

These are recurring computational problems across many AI architectures, not a claim that every model implements them in the same way. Each alternative is a design hypothesis for OneBrain. Several alternatives can be combined; they are not mutually exclusive.

### A. Input representation and internal structure

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 1 | Convert raw input into something the model can operate on | Token IDs, embeddings, feature vectors, or modality-specific representations | **Dataset-native input engine** | Keep input as structured records or file fragments. Parse only enough structure to identify fields, links, and candidate matches; let the engine operate on those records rather than converting everything into neuron activations. |
| 2 | Represent the meaning of a word, symbol, object, or event | Distributed embedding vectors | **Record identity plus relation operations** | Give each record a stable identity and let meaning arise from its properties, links, and use in a query. Test whether relations can replace dense semantic vectors for the intended tasks. |
| 3 | Represent similarity between concepts or inputs | Distance or angle in a learned vector space | **Operational similarity** | Define similarity by whether two records support the same operations, answers, substitutions, or predictions. Two items are similar when they behave similarly in relevant tests, not merely because their vectors are close. |
| 4 | Combine smaller pieces into larger meaningful structures | Token composition through successive neural layers | **On-demand composition** | Assemble a temporary structure from the records needed for the current question. Do not require every possible combination to exist as a permanent representation. |
| 5 | Represent relationships among pieces of information | Attention links, latent vectors, or explicit graphs | **File-link traversal** | Store explicit references between records and traverse only links relevant to the current query. A permanent world graph is optional, not required. |
| 6 | Represent a concept in different contexts | Context-dependent hidden states | **One record, many operational views** | Keep a canonical source record and derive a temporary interpretation from the current question. Preserve the source while allowing context-specific meanings to be computed when needed. |
| 7 | Represent both precise symbols and approximate meaning | Hybrid symbolic and continuous representations | **Exact-record / approximate-match split** | Use exact keys and typed fields for facts that must not drift; use approximate matching only to find candidate records. Never let approximate similarity silently rewrite exact facts. |
| 8 | Represent uncertainty or missing information | Probabilities, distributions, confidence scores, or implicit uncertainty | **Explicit unknown state** | Every query result can be known, contradicted, incomplete, or unknown. Return missing fields and unresolved alternatives explicitly rather than filling every gap with a plausible guess. |
| 9 | Preserve the source and identity of information | Usually implicit in model parameters; sometimes external metadata | **Provenance-carrying representations** | Carry source identifiers and evidence pointers with every retrieved claim through the reasoning process, so an answer can be traced to the records that support it. |
| 10 | Compress large internal representations | Low-dimensional latent vectors or compact hidden states | **Query-specific sufficient packet** | Build the smallest temporary packet of records and relations that preserves the information needed for the current question. Test answer equivalence against using the full source. |

### B. Relevance, attention, and information selection

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 11 | Decide which input parts matter to the current computation | Attention scores over tokens or features | **Question-driven retrieval** | Convert the question into explicit search conditions and retrieve records that satisfy them. Relevance comes from query matching and evidence, not a learned attention map over every input element. |
| 12 | Decide which relationship to inspect next | Attention weighting or learned routing | **Stepwise link navigation** | Start from the strongest matching records, inspect their links, and continue only when a link can answer an unresolved part of the question. |
| 13 | Combine evidence from multiple locations | Weighted aggregation of hidden states | **Evidence ledger** | Keep each supporting or conflicting record separate, then apply explicit rules for agreement, source independence, recency, and relevance. Do not blend contradictory claims into one vector. |
| 14 | Select which internal computation should handle a task | Dense layers, routing networks, or mixture-of-experts gates | **Capability-contract dispatch** | Each specialist declares which operations it can perform. Route a subproblem to a specialist only when its declared capability matches; combine results with evidence and verification. |
| 15 | Ignore irrelevant information | Attention suppression or learned gating | **Hard scope filters before scoring** | First apply exact constraints such as subject, time, type, and permissions. Only then rank remaining candidates. This prevents a semantically similar but out-of-scope item from dominating. |
| 16 | Decide when more information is needed | Additional attention or deeper model computation | **Unresolved-question trigger** | Track which required answer fields remain unsupported. Retrieve more evidence only for those fields; stop when all required fields are supported or the search budget is exhausted. |
| 17 | Handle very long inputs | Long-context attention, recurrence, or external memory | **Segment index with selective opening** | Index sections and relationships, then open only the relevant segments. Maintain a compact map of source locations rather than compressing the entire input into one hidden state. |

### C. Context, memory, and state during inference

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 18 | Use earlier conversation turns to interpret the current turn | Context window and hidden states | **Dialogue ledger** | Store speaker turns as explicit events. Resolve references such as “that one” against recent dialogue records instead of keeping all world knowledge in a persistent neural state. |
| 19 | Maintain information while a multi-step answer is being produced | Recurrent hidden state or context vectors | **Temporary work table** | Keep intermediate results in a task-local table with named fields. Delete it when the task ends, while preserving only the final answer and any explicitly durable conversation record. |
| 20 | Recall information from outside the current input | Learned parameters or external retrieval | **File-backed recall only** | Search persistent files at the moment of need. The core model need not permanently encode a complete world model; it needs reliable query and result operations. |
| 21 | Distinguish short-lived state from durable knowledge | Separate context and memory subsystems | **Explicit lifetime labels** | Mark each item as turn-local, task-local, conversation-local, or durable. Expiration follows the label, not an implicit decay of a hidden activation. |
| 22 | Update an existing belief when new information arrives | Hidden-state updates or parameter changes | **Append-only claim versions** | Add a new claim version with its evidence and timestamp. Resolve which version applies at query time; do not erase the earlier claim. |
| 23 | Prevent irrelevant old information from affecting the answer | Context truncation, attention, or memory selection | **Fresh query isolation** | Start each answer with an empty task workspace, then load only the current message, required dialogue references, and retrieved evidence. |
| 24 | Maintain continuity across multiple turns | Persistent context or memory vectors | **Dialogue references without world-state persistence** | Retain only conversational commitments, unresolved questions, and explicit references. Retrieve factual knowledge afresh from files rather than maintaining an always-active world representation. |

### D. Reasoning, composition, and answer construction

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 25 | Combine multiple pieces of information to answer a question | Layered nonlinear transformations over hidden states | **Explicit answer assembly** | Break the question into required fields, retrieve a source for each field, and assemble the response from supported values using compositional rules. |
| 26 | Perform multi-step reasoning | Repeated neural transformations or generated reasoning sequences | **Operation graph for one task** | Represent the current task as temporary operations with inputs, outputs, and dependencies. Execute each operation, check its result, and discard the graph afterward. |
| 27 | Compare possible answers | Latent scoring or next-token probabilities | **Candidate-and-test engine** | Generate a limited set of candidate answers from retrieved evidence, then test each against constraints and source records. Select only a candidate that passes; otherwise report uncertainty. |
| 28 | Apply general rules to a specific case | Learned abstractions or symbolic rules | **Executable rule records** | Store rules as explicit conditions and consequences. Apply a rule only when its stated conditions match; keep the rule's source and exceptions attached. |
| 29 | Handle exceptions to general patterns | Contextual neural representations | **Rule plus exception index** | Keep the general rule and explicit exception records separately. Check for matching exceptions before applying the general rule. |
| 30 | Make inferences from several relations | Distributed representations or graph reasoning | **Bounded relational joins** | Treat reasoning as joining records on shared fields and following typed links. Limit join depth and preserve the path that produced each result. |
| 31 | Produce coherent language | Autoregressive token generation or other decoders | **Template-and-fragment composition** | Construct a response from answer fields, short language fragments, and grammar operations. Use a language generator only for the portions that require flexible wording. |
| 32 | Decide the order in which to solve subproblems | Learned sequence generation or planner policies | **Dependency-first execution** | Build dependencies among unanswered fields and solve prerequisite questions before dependent ones. Choose order from explicit dependencies rather than a learned global plan. |
| 33 | Keep reasoning internally consistent | Shared hidden-state computation or consistency objectives | **Constraint ledger** | Record constraints established by the question and reject any candidate answer that violates them. Keep constraints separate from evidence so assumptions are visible. |
| 34 | Avoid inventing missing details | Learned probability distribution over plausible continuations | **Evidence-gated completion** | Permit a factual field to be filled only by retrieved evidence or a declared inference rule. Otherwise return unknown, ask a question, or state the assumption explicitly. |

### E. Time, sequence, and dynamic information

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 35 | Represent order | Positional embeddings, recurrence, or sequence indices | **Explicit event ordering** | Store events with sequence IDs and timestamps. Compare order directly rather than encoding it only as a position-dependent vector. |
| 36 | Represent duration and intervals | Positional/time embeddings or temporal features | **Interval algebra** | Represent start, end, duration, overlap, before, and after as explicit values and relations. |
| 37 | Model change over time | Recurrent state or temporal attention | **Difference records** | Store what changed between observations and when. Answer temporal questions by comparing versions rather than relying on a continuously changing hidden state. |
| 38 | Process simultaneous events | Parallel attention across positions | **Set-of-events representation** | Represent events as an unordered set with explicit timestamps and relations. Apply ordering only when the task requires it. |
| 39 | Predict what happens next | Learned sequence prediction | **Transition lookup and causal rules** | Select applicable transition records and causal rules, then compute possible next states. Keep prediction distinct from observed fact. |
| 40 | Reason about delayed effects | Temporal hidden states or sequence models | **Cause-event timeline** | Store a proposed cause, delay, expected effect, and conditions. Compare later observations against the prediction and preserve failed predictions. |

### F. Similarity, abstraction, and generalization inside the model

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 41 | Recognize the same idea in different wording | Embedding similarity and learned invariance | **Meaning by answer behavior** | Treat expressions as equivalent when they resolve to the same structured query or produce the same verified result under relevant substitutions. |
| 42 | Recognize a new instance of a known category | Learned feature abstraction | **Property-based membership** | Define a category through required and optional properties. Match a new item against those properties and return partial membership when evidence is incomplete. |
| 43 | Combine known concepts in a new way | Distributed compositional representations | **Compositional record operations** | Combine existing records through explicit operators such as contains, causes, part-of, before, and compatible-with. The combination need not be pre-stored. |
| 44 | Ignore irrelevant changes in wording or presentation | Learned invariance | **Canonical query normalization** | Normalize spelling, aliases, units, and formatting into a canonical query while retaining the original text for audit and ambiguity checks. |
| 45 | Distinguish meaningful changes from superficial changes | Feature sensitivity learned in representations | **Declared property comparison** | Compare only properties relevant to the requested operation. A change is meaningful when it changes a required property or verified outcome. |
| 46 | Recognize when a known pattern does not apply | Learned decision boundaries | **Explicit applicability conditions** | Every reusable procedure or rule includes its valid conditions and known exceptions. Refuse reuse when the current case falls outside them. |

### G. Uncertainty, ambiguity, and contradiction

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 47 | Estimate how reliable an answer is | Probability distribution or confidence estimate | **Evidence coverage score** | Score how many required answer fields have direct support, how independent the sources are, and whether contradictions remain. Keep this separate from subjective confidence. |
| 48 | Handle ambiguous questions | Contextual interpretation in hidden states | **Multiple query interpretations** | Produce a small set of explicit interpretations, test each against the dialogue and available records, and ask the user when the ambiguity changes the answer. |
| 49 | Handle contradictory evidence | Latent compromise or learned preference | **Contradiction-preserving answer** | Keep conflicting claims separate, show their sources and dates, and report that the evidence disagrees. Do not average incompatible facts into a fabricated middle answer. |
| 50 | Know when it lacks enough information | Implicit uncertainty or abstention threshold | **Required-field completeness test** | Define what information an answer requires. If a required field is absent, ask for it or mark the answer incomplete instead of guessing. |
| 51 | Distinguish a likely answer from a verified answer | Model confidence or verifier model | **Status-typed claims** | Label each result as observed, source-reported, rule-inferred, predicted, disputed, or unknown. Do not let one status silently become another. |
| 52 | Recover when two internal processes disagree | Ensemble comparison or hidden-state competition | **Disagreement-triggered inspection** | Identify the exact records, rules, or intermediate results that disagree. Recompute only the disputed part and preserve both paths until resolved. |

### H. Causality, relations, and structured knowledge

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 53 | Represent cause and effect | Learned correlations, causal latent variables, or causal graphs | **Intervention records** | Store what changed when a condition was deliberately changed, under what conditions, and what happened. Infer causality only when the evidence supports an intervention-based claim. |
| 54 | Predict counterfactual outcomes | Generative simulation or causal models | **Editable what-if table** | Copy the relevant task records into a temporary scenario, change one condition, and recompute consequences using declared rules. Label the result as hypothetical. |
| 55 | Represent part-whole and category relations | Latent relational structure or knowledge graphs | **Typed relation files** | Store relation types explicitly and validate which combinations are legal. Query them as needed rather than keeping a global map active. |
| 56 | Detect cycles or impossible relation chains | Graph constraints or learned consistency | **Local relation checks** | Validate each proposed chain against relation rules and detect cycles only in the portion of the file network used by the current query. |
| 57 | Reason about quantities and constraints | Numeric embeddings, specialized heads, or external tools | **Exact value operators** | Use exact arithmetic and explicit units for quantities. Keep approximate semantic matching away from numeric calculation. |
| 58 | Combine qualitative and quantitative evidence | Shared latent representation | **Separate evidence channels with a join step** | Keep numerical measurements exact and qualitative descriptions textual; combine them only through explicit comparison rules. |

### I. Modality and grounding inside the model

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 59 | Represent different input types | Separate encoders mapped into a shared latent space | **Independent modality records** | Keep image, audio, text, and sensor data in their native structured forms. Link them through shared event or object identifiers when evidence establishes the link. |
| 60 | Connect a word to an observed object or event | Joint embeddings or contrastive representations | **Reference-grounded labels** | Attach a label to a specific observation and its conditions. Do not assume two similar labels refer to the same object or event without a matching reference. |
| 61 | Translate between modalities | Cross-modal latent projections or decoders | **Paired record transformations** | Store paired examples and explicit transformation procedures. Given one side, retrieve or construct the corresponding other side while marking missing or ambiguous pairings. |
| 62 | Combine information from different senses | Shared multimodal hidden states | **Evidence fusion at query time** | Retrieve relevant records from each modality and combine them only for the current task. Preserve which modality supplied each part of the answer. |
| 63 | Handle missing or noisy modality data | Robust encoders and modality dropout behavior | **Partial-evidence operation** | Continue with available modalities, mark missing channels, and avoid fabricating an observation for an absent sensor. |
| 64 | Maintain identity across changing observations | Learned object or speaker representations | **Identity hypotheses with evidence links** | Keep separate observations and propose identity links only when matching properties support them. Allow identity to remain unresolved. |

### J. Internal control and computation dynamics

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 65 | Decide how much computation a question needs | Fixed-depth networks, adaptive depth, or recurrent refinement | **Unresolved-work stopping rule** | Continue only while required answer fields remain unresolved and useful operations are available. Stop when evidence is sufficient, no useful operation remains, or a declared budget is reached. |
| 66 | Stabilize an iterative internal process | Normalization, residual connections, or recurrent dynamics | **Bounded operation state** | Each temporary operation has explicit input/output types, limits, and termination rules. Detect loops and repeated states instead of allowing indefinite propagation. |
| 67 | Prevent one internal signal from dominating | Normalization, gating, or residual scaling | **Evidence-weighted contribution caps** | Limit how much one source or one repeated claim can contribute. Count independent evidence rather than repeated copies of the same source. |
| 68 | Separate specialized functions | Modular blocks, experts, or subnetworks | **Independent capability modules** | Keep capabilities as separate callable operations with explicit contracts. A module need not be a neural subnetwork; it can be a deterministic relation engine or a learned component. |
| 69 | Combine specialist results | Learned gating or shared hidden-state integration | **Typed result merger** | Merge outputs by their declared type: facts, calculations, hypotheses, or preferences. Resolve conflicts explicitly instead of averaging incompatible results. |
| 70 | Avoid circular reasoning | Shared model computation can repeat unsupported assumptions | **Dependency-cycle detection** | Track which result depends on which prior result. Flag a conclusion that ultimately relies only on itself or on an unsupported premise. |
| 71 | Preserve a stable answer while refining details | Repeated generation can drift | **Answer snapshot with targeted edits** | Freeze supported answer fields and revise only the field affected by new evidence. Keep the prior answer version for comparison. |
| 72 | Distinguish computation from stored knowledge | Learned weights can mix both roles | **Pure engine / external knowledge separation** | Keep the inference engine's procedures separate from the files it consults. The same engine can operate on different knowledge stores without absorbing them into a permanent world model. |

### K. Candidate architecture families to compare

The individual flags above can be assembled into distinct model designs. These are candidates, not decisions.

| Candidate | Core design | Potential strength | Main weakness to test |
|---|---|---|---|
| Dataset-native relationship engine | No neurons; structured records, file links, query operations, and answer selection | Inspectable knowledge and direct source traceability | Generalization and flexible language understanding may be limited without additional learned components |
| Retrieval-and-composition chatbot | Query parsing, file retrieval, temporary reasoning table, answer assembly | No persistent world map; each answer is grounded in retrieved material | Query parsing and retrieval errors can prevent a correct answer |
| Temporary symbolic reasoner | Explicit task operations, rules, constraints, and temporary scenario state | Transparent multi-step reasoning | Brittle behavior when rules or input structure are incomplete |
| Learned matcher plus deterministic engine | A learned component proposes relevant records; deterministic operations verify and combine them | Flexible matching with exact factual and numeric operations | The matcher may miss relevant records or return misleading candidates |
| Relational neural model | Learned representations of entities and relations, with explicit relation operations | Can learn patterns while retaining structured links | Still has neural internal representations and may build implicit world structure |
| Event-and-state engine | Events, timestamps, state transitions, and causal records are the primary representation | Strong fit for temporal and action-based problems | Static concepts and open-ended language may require additional mechanisms |
| Hybrid file-and-temporary-reasoning engine | Persistent source files; query-time retrieval; temporary operation graph; evidence-gated answer construction | Combines file-based knowledge with multi-step reasoning without a permanent world model | More explicit machinery; must prove it handles ambiguity and unseen compositions |

### Recommended comparison rules

1. Compare the candidates on identical questions, evidence files, dialogue context, and answer requirements.
2. Include questions whose answers are directly present, require joining multiple records, require a calculation, contain ambiguity, contain contradictory sources, or cannot be answered from the available information.
3. Include paraphrases and new combinations so a system cannot pass only by matching memorized question wording.
4. Score factual correctness, evidence traceability, missing-information behavior, contradiction handling, consistency, and answer usefulness separately.
5. Measure how often the system invents a relation, applies a rule outside its conditions, or treats a prediction as an observed fact.
6. Keep a permanent world model optional. Do not add one merely because conventional models use latent representations.
7. Do not assume file-based computation is automatically intelligent: it must demonstrate flexible query interpretation, composition, and generalization.
8. Treat every candidate as an experiment. Keep successful components and reject components that do not improve measured results.

**Leading architecture hypothesis:** A file-backed relationship engine with learned query interpretation, temporary reasoning structures, exact deterministic operations, and evidence-gated answer construction could provide a capable chatbot without a persistent internal world map. This is a testable design hypothesis, not a claim that it already matches a large language model.


## 1G. Second deep-ML pass: additional internal mechanisms and alternatives

This second pass adds distinct model-level questions beyond the first 72. It continues to exclude training procedures, datasets used for training, hardware, deployment, and application plumbing. These are architectural candidates, not claims that conventional models all use the same mechanism.

### L. Binding, variables, and structured composition

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 73 | Bind a property to the correct object | Distributed feature binding in hidden states | **Explicit subject-property slots** | Store each property with the identity of the object it describes. A property cannot migrate to another object merely because both appear in the same context. |
| 74 | Distinguish two similar objects in one scene or sentence | Contextual representations and positional information | **Instance handles** | Assign temporary handles such as object-A and object-B, then attach every observation and relation to a handle. |
| 75 | Represent variables such as “someone,” “something,” or “the same person” | Latent contextual features | **Typed variable records** | Represent an unresolved variable with a type, constraints, and a binding state. Resolve it only when evidence identifies a matching record. |
| 76 | Track who did what to whom | Sequence-sensitive representations | **Role-labelled event records** | Represent an event with explicit agent, action, recipient, object, time, and conditions. Keep grammatical roles distinct from word order. |
| 77 | Represent nested structures | Deep hidden layers or recursive sequence patterns | **Recursive containers** | Allow records to contain other records with typed boundaries. Apply the same operations at each level without flattening the structure into an ambiguous sequence. |
| 78 | Reuse a subexpression or subproblem | Repeated computation or latent reuse | **Named intermediate results** | Give each computed sub-result an identifier and reuse it while its inputs remain unchanged. Invalidate it when a dependency changes. |
| 79 | Represent references such as “it,” “they,” or “the former” | Contextual coreference representations | **Explicit reference resolution** | Search recent dialogue and task records for candidates matching number, type, recency, and semantic role. Ask when multiple candidates remain plausible. |
| 80 | Preserve scope in statements such as “not all,” “only,” or “unless” | Learned semantic composition | **Scope-aware operators** | Parse logical operators into explicit nested conditions and test their scope. Do not treat negation or quantifiers as ordinary keywords. |

### M. Operators, rules, and reusable procedures

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 81 | Apply an operation to information | Learned transformations in neural layers | **Typed operation library** | Define operations with accepted input types, output types, preconditions, and failure results. Compose operations only when their interfaces match. |
| 82 | Learn or represent a reusable procedure | Distributed patterns in parameters or generated plans | **Procedure records** | Store a procedure as named steps with required inputs, expected outputs, and applicability conditions. Execute it against new records and report where it does not fit. |
| 83 | Handle recursive definitions | Repeated learned transformations | **Bounded recursion engine** | Permit a procedure to call itself on a smaller subproblem, with explicit depth, progress, and cycle limits. |
| 84 | Choose between alternative rules | Learned gating or latent competition | **Condition-first rule selection** | Evaluate each rule's stated preconditions, then compare only rules whose conditions match. Keep unresolved conflicts visible. |
| 85 | Represent exceptions and overrides | Context-dependent activations | **Specificity-ordered rules** | Apply the most specific valid rule, while recording which general rule it overrides and why. |
| 86 | Reuse knowledge in a new domain | Abstract features and transfer representations | **Parameterised procedure transfer** | Reuse a procedure by mapping its named inputs to the new domain's records. Require compatible types and conditions instead of assuming surface similarity is enough. |
| 87 | Compose several operations safely | Sequential neural computation | **Validated operation pipeline** | Check every operation's output contract before passing it to the next step. Stop at the first invalid result and preserve the error location. |
| 88 | Represent a procedure that can branch | Learned policy or generated control flow | **Explicit decision nodes** | Use condition nodes with labelled outcomes. Keep the selected branch and the evidence for that selection in the task trace. |

### N. Search, retrieval, and addressing

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 89 | Find information by content | Vector similarity or learned retrieval | **Multi-key file index** | Index exact terms, aliases, types, dates, and relation fields separately. Combine index hits according to the question rather than relying on one embedding score. |
| 90 | Find information when wording differs | Semantic embeddings | **Alias and transformation lookup** | Resolve known aliases, paraphrase patterns, spelling variants, and unit conversions into canonical search keys; retain the original query to detect ambiguity. |
| 91 | Search across many linked records | Vector search or graph traversal | **Progressive retrieval frontier** | Keep a frontier of unexamined candidate records. Expand the frontier only from records that answer a missing part of the query. |
| 92 | Avoid repeatedly inspecting the same information | Attention patterns or retrieval caching | **Visited-record ledger** | Track inspected record IDs and why they were inspected. Revisit only if new evidence changes the query or invalidates a previous result. |
| 93 | Choose between broad and narrow retrieval | Learned retrieval scoring | **Question-specific retrieval policy** | Use broad retrieval for exploratory questions and strict filters for exact questions. Make the policy depend on the requested answer type. |
| 94 | Detect when retrieval is incomplete | Implicit confidence or reranking | **Coverage checklist** | Convert the question into required evidence slots and mark each slot as supported, conflicting, missing, or not applicable. |
| 95 | Avoid duplicate evidence | Similarity-based deduplication | **Source-lineage deduplication** | Detect when multiple records repeat the same underlying source. Count independent origins rather than the number of copies. |
| 96 | Retrieve a precise passage from a larger source | Long-context attention or chunk retrieval | **Hierarchical address lookup** | Locate a source, section, paragraph, and exact span through nested indices. Return the smallest sufficient passage with its source address. |

### O. State transitions and internal dynamics

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 97 | Represent the current state of a task | Hidden-state vectors | **Explicit task-state record** | Store current goal, completed steps, pending steps, assumptions, and unresolved fields in named slots. |
| 98 | Update state after a new event | Recurrent hidden-state update | **Event-sourced state** | Keep the event history and derive the current state by applying events in order. A correction adds a compensating event rather than erasing history. |
| 99 | Distinguish a state from a transition | Temporal latent representation | **State-transition pair** | Store the before-state, triggering event, operation, and after-state separately. Test whether each transition is supported by the event. |
| 100 | Detect an unexpected state change | Prediction error or surprise signal | **Expected-versus-observed diff** | Predict the fields expected to change, compare them with observed changes, and inspect only the differences. |
| 101 | Maintain multiple possible futures | Probabilistic hidden states or beam hypotheses | **Scenario branches** | Create separate temporary branches for plausible outcomes, track assumptions on each, and remove a branch only when evidence or constraints rule it out. |
| 102 | Return to a prior reasoning state | Checkpoints or recurrent context | **Task-state snapshots** | Save named snapshots of the temporary work table and restore one when a branch fails. Keep snapshots separate from durable knowledge. |
| 103 | Detect a stalled reasoning process | Repeated hidden states or decoding limits | **No-progress detector** | Compare successive task states. If no required field changes and no new evidence arrives, stop, change strategy, or ask the user. |
| 104 | Coordinate interacting processes | Shared latent state or learned communication | **Message-passing contracts** | Let independent processes exchange typed messages with sender, purpose, evidence, and expected response. Reject malformed or out-of-scope messages. |

### P. Language understanding and generation without a single latent language space

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 105 | Identify the function of a sentence | Contextual token representations | **Intent-and-slot parse** | Extract the requested operation and its required arguments into a structured query. Preserve the original sentence for cases where parsing loses nuance. |
| 106 | Distinguish a question, command, claim, and preference | Learned sequence classification | **Speech-act labels** | Assign one or more explicit dialogue-act labels and route each to the appropriate operation. Allow mixed acts such as a question plus a constraint. |
| 107 | Understand negation and contrast | Contextual composition | **Polarity and contrast fields** | Attach positive, negative, contrast, and exception markers to the exact proposition they modify. |
| 108 | Interpret idioms and figurative language | Learned linguistic patterns | **Literal-first interpretation with idiom records** | Try literal interpretation, then check known figurative patterns and context. Preserve ambiguity when both readings remain possible. |
| 109 | Generate a natural response | Autoregressive decoding | **Content-first surface realisation** | Finalize supported answer content first, then render it using grammar, discourse, and style rules. Wording changes must not alter the underlying answer fields. |
| 110 | Maintain a consistent conversational voice | Style-conditioned generation | **Separate style controller** | Store style constraints separately from factual content. Apply tone and length choices only during rendering. |
| 111 | Adapt the amount of detail to the question | Learned response-length behavior | **Information-demand controller** | Estimate how many answer fields the question requires and render only that amount, with expansion available on request. |
| 112 | Ask a useful clarification question | Learned dialogue policy | **Ambiguity-impact test** | Ask only when unresolved interpretations would materially change the answer or action. Otherwise state a safe assumption and proceed. |

### Q. Mathematical, spatial, and constraint representations

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 113 | Perform exact arithmetic | Learned numerical patterns or specialized neural heads | **Exact arithmetic operator** | Route arithmetic to deterministic numeric operations with explicit precision and units. Treat the result as a calculation, not a language-model guess. |
| 114 | Reason about spatial relations | Spatial embeddings or scene representations | **Coordinate and relation records** | Represent position, distance, direction, containment, and overlap with explicit coordinates or typed relations. |
| 115 | Solve constraint problems | Learned representations or search policies | **Constraint satisfaction engine** | Express variables, domains, and constraints explicitly; eliminate impossible assignments and retain the reason each candidate was rejected. |
| 116 | Handle units and dimensions | Learned numeric context | **Dimensional type checking** | Attach units to quantities and reject invalid operations such as adding incompatible dimensions. Convert units through explicit conversion rules. |
| 117 | Compare quantities with tolerances | Approximate numerical representations | **Exact value plus tolerance interval** | Preserve the measured value and uncertainty interval separately. Make comparisons against the interval, not a rounded display value. |
| 118 | Solve geometry or symbolic equations | Learned approximations or external symbolic solvers | **Composable symbolic operators** | Represent expressions as typed trees and apply algebraic transformations with validity conditions. Verify the final result by substitution. |

### R. Identity, boundaries, and perspective

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 119 | Distinguish the model's knowledge from the user's beliefs | Implicit dialogue context | **Perspective-tagged claims** | Tag each claim with its holder: user-stated, assistant-inferred, source-reported, or independently observed. Never silently merge these perspectives. |
| 120 | Distinguish truth from what a character or speaker believes | Contextual narrative representations | **Speaker-scoped belief records** | Store beliefs under the speaker or agent who holds them. Reason about mistaken beliefs without treating them as facts about the world. |
| 121 | Track permissions and epistemic access within reasoning | Often handled outside the core model | **Access-scoped retrieval** | Each record carries an access scope. Retrieval and reasoning cannot use a record that the current process is not authorized to inspect. |
| 122 | Distinguish the model's own prediction from an observation | Learned prediction and context representations | **Prediction/observation type separation** | Store predictions and observations in different record types. A prediction becomes an observation only after an actual measurement is recorded. |

### S. Candidate combinations from this pass

| Candidate | Internal design | What makes it different |
|---|---|---|
| Slot-and-operation engine | Typed records, variables, role binding, and validated operators | Meaning is manipulated through explicit slots and operations rather than a single distributed hidden representation. |
| Event-sourced conversational engine | Dialogue events, task-state records, transitions, and temporary snapshots | Continuity comes from an inspectable event history rather than a persistent latent world state. |
| Progressive retrieval reasoner | Multi-key indexing, a retrieval frontier, coverage checklist, and temporary operation graph | It searches only as far as needed to resolve the current question. |
| Content-first language engine | Structured intent and answer fields followed by a separate language renderer | The wording generator cannot silently change facts or calculations. |
| Perspective-aware evidence engine | Speaker-scoped claims, provenance, access scopes, and prediction/observation separation | It can reason about what different agents know or believe without collapsing all statements into one truth store. |
| Exact-symbolic / flexible-matcher hybrid | Learned language matching plus typed symbolic operations and exact value handling | Flexible input interpretation is separated from operations that require exactness. |

### Additional comparison rules

1. Test object binding with multiple similar entities and pronouns that could refer to either one.
2. Test nested conditions, negation, quantifiers, exceptions, and recursive procedures.
3. Test retrieval with aliases, duplicate sources, long documents, and deliberately missing evidence.
4. Test state restoration, failed branches, repeated states, and unexpected transitions.
5. Test language rendering separately from answer correctness by holding structured answer fields constant while varying style.
6. Test perspective errors using dialogue where a user, narrator, and source disagree.
7. Test exact arithmetic, units, geometry, and constraints independently from language fluency.
8. Require every candidate to expose its intermediate records and operation results sufficiently for independent inspection.

**Second-pass leading hypothesis:** A typed, file-backed engine can use explicit variables, event records, validated operations, progressive retrieval, and temporary task state to perform substantial structured reasoning. A learned language matcher can remain at the input and output boundaries without becoming the permanent storage format for knowledge.


## 1H. Third deep-ML pass: goals, action selection, simulation, and abstraction

This pass stays within inference-time model architecture. It does not specify training, datasets, optimizers, hardware, or deployment. The comparisons explore how an AI can decide what matters, choose among possible operations, represent possible futures, and transfer reasoning across different situations.

### T. Goals, priorities, and utility representation

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 123 | Represent what a task is trying to achieve | Goal tokens or implicit task embeddings | **Explicit goal records** | Store each goal as a typed record containing the desired condition, scope, owner, and completion test. |
| 124 | Distinguish the requested outcome from the requested method | Joint instruction representation | **Outcome/method separation** | Parse the desired end state separately from suggested steps. The engine can preserve the outcome while checking whether a proposed method is valid. |
| 125 | Handle several goals at once | Multi-objective latent representations | **Goal dependency graph** | Represent goals as nodes with prerequisite, conflict, and support edges. Resolve prerequisites before declaring a goal complete. |
| 126 | Decide which goal should take priority | Learned policy scores or attention weights | **Priority rule engine** | Apply explicit priority classes, deadlines, safety constraints, and user-set ordering before any soft preference score. |
| 127 | Represent trade-offs between outcomes | Scalar reward or blended objective | **Pareto outcome ledger** | Keep separate outcome dimensions and identify candidates that are not dominated. Avoid hiding important trade-offs inside one arbitrary score. |
| 128 | Know when a goal is actually complete | Generative confidence or stop token | **Completion predicate** | Each goal defines observable conditions that must be satisfied. A plausible-sounding answer alone cannot mark the goal complete. |
| 129 | Handle goals that cannot all be satisfied | Implicit compromise in a policy | **Conflict-preserving goal set** | Retain the incompatible goals, identify the exact conflict, and ask for a priority decision when no valid solution satisfies them all. |
| 130 | Adapt to a changed request without losing the original intent | Re-encode the full conversation | **Goal-delta update** | Compare the new instruction with the active goal record and change only the affected fields; preserve unaffected constraints. |

### U. Action selection and policy structure

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 131 | Choose the next reasoning operation | Next-token prediction or learned action policy | **Operation-choice table** | Select from typed operations whose preconditions match the current task state. Record why each candidate operation is eligible. |
| 132 | Separate deciding from doing | Policy directly emits actions | **Plan/execute boundary** | Produce a proposed action record first. A separate executor checks permissions, preconditions, and reversibility before carrying it out. |
| 133 | Choose between asking, searching, calculating, or answering | Implicit tool-selection policy | **Capability dispatch matrix** | Match the unresolved information need to a declared capability and its input/output contract. |
| 134 | Avoid repeating an ineffective action | Recurrent policy state | **Attempt ledger** | Record each attempted operation, its result, and the condition that failed. Block identical retries unless an input or assumption changes. |
| 135 | Decide whether to continue reasoning | Learned stopping probability | **Unresolved-obligation counter** | Continue while required claims, checks, or goal conditions remain unresolved; stop when obligations are satisfied or a defined limit is reached. |
| 136 | Choose a safe fallback when an operation is unavailable | Learned fallback behavior | **Fallback ladder** | Define ordered alternatives for each operation, including a terminal state that reports the missing capability instead of pretending it succeeded. |
| 137 | Handle actions with different levels of consequence | General action policy with safety tuning | **Consequence-typed actions** | Label actions by reversibility and impact. Require stronger validation or explicit approval as consequence increases. |
| 138 | Explain why one action was selected | Post-hoc generated explanation | **Decision trace record** | Preserve candidate actions, rejected preconditions, applied priorities, and the selected operation as part of the decision itself. |

### V. Internal simulation and possible outcomes

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 139 | Predict what an action may change | Learned world-model prediction | **Explicit transition simulator** | Apply declared transition rules to a copy of the current task state and list the fields that would change. |
| 140 | Compare several possible next steps | Beam search or sampled action sequences | **Parallel scenario branches** | Create isolated state branches for candidate actions, evaluate them against the same goal conditions, and retain their assumptions. |
| 141 | Distinguish a possible outcome from a real event | Shared latent state | **Hypothetical-state namespace** | Mark simulated facts as hypothetical and prevent them from entering the observed-event ledger unless verified. |
| 142 | Predict consequences several steps ahead | Latent rollout model | **Bounded transition chain** | Follow explicit transitions for a limited number of steps, recording dependencies and stopping at unknown or unsupported transitions. |
| 143 | Compare predicted and actual results | Prediction error in hidden state | **Outcome-difference record** | After an observation arrives, compare it field by field with the predicted state and identify which assumptions failed. |
| 144 | Reason when a transition rule is missing | Generalization from learned dynamics | **Unknown-transition boundary** | Mark the transition as unsupported, preserve the possible branches, and avoid inventing a deterministic outcome. |
| 145 | Represent risk across possible futures | Implicit uncertainty in model scores | **Outcome range ledger** | Keep best-case, expected, and adverse outcomes separate, with evidence and assumptions attached to each. |
| 146 | Avoid treating one imagined future as certain | Single generated continuation | **Multi-scenario consensus test** | Compare independent scenario branches and identify which conclusions hold across all supported branches. |

### W. Abstraction, invariants, and transfer

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 147 | Recognize the same structure in different domains | Shared latent embedding | **Structure-pattern records** | Match explicit role and relation patterns even when the surface objects and vocabulary differ. |
| 148 | Preserve what matters while ignoring irrelevant details | Learned abstraction | **Invariant extraction** | Identify properties that remain unchanged across valid transformations and use only those properties for the current inference. |
| 149 | Move between detailed and general descriptions | Hierarchical representations | **Reversible abstraction ladder** | Link each abstract record to the detailed records that support it, allowing the engine to zoom in when detail affects the answer. |
| 150 | Avoid applying an analogy outside its valid range | Similarity-based transfer | **Analogy applicability contract** | Store the matched structure, the differing properties, and the conditions under which the analogy is valid. |
| 151 | Identify which differences matter to a conclusion | Feature attribution or attention | **Difference-impact operator** | Change one property at a time in a temporary copy and test whether the result changes. |
| 152 | Reuse a solution in a new situation | Retrieval of similar examples | **Procedure transfer with bindings** | Transfer a procedure only after binding its roles to the new case and checking every precondition. |
| 153 | Detect when a category is too broad | Fixed taxonomy or learned clusters | **Boundary counterexample records** | Attach positive and negative examples to category rules; a counterexample can narrow or split an overbroad category. |
| 154 | Combine several abstractions without losing their origins | Compressed latent representation | **Provenance-linked abstraction** | Every general rule points to the source cases and conditions from which it was derived. |

### X. Attention alternatives and competition between information

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 155 | Decide which information deserves processing | Attention weights | **Need-driven retrieval competition** | Information candidates compete only after the task declares what evidence is needed; relevance is based on explicit matching criteria. |
| 156 | Prevent one highly similar record from dominating | Similarity ranking | **Evidence diversity constraint** | Limit duplicate or same-origin records in a candidate set so independent evidence is not crowded out by repeated copies. |
| 157 | Combine evidence that supports different parts of an answer | Weighted feature aggregation | **Coverage-based evidence assembly** | Assign each evidence item to the specific answer obligation it supports, then check whether all required obligations are covered. |
| 158 | Resolve competing interpretations of an input | One dominant contextual representation | **Interpretation branch set** | Keep multiple parses when ambiguity changes the result; eliminate a branch only when evidence or constraints rule it out. |
| 159 | Decide when context is irrelevant | Context-window inclusion | **Relevance expiration rule** | Give each context item a task-specific relevance condition and stop using it when that condition no longer applies. |
| 160 | Avoid circular support between claims | Distributed activation or self-reinforcing context | **Evidence-dependency cycle check** | Build a dependency graph and flag conclusions whose only support ultimately loops back to the conclusion itself. |

### Y. Self-model, other-agent model, and perspective boundaries

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 161 | Track what the system can and cannot do | Implicit capability knowledge | **Capability-state registry** | Maintain explicit capability records with input requirements, known limits, and current availability; never infer success from intention. |
| 162 | Predict what another person knows or intends | Theory-of-mind latent representation | **Agent-specific information state** | Maintain separate, evidence-linked records of what each agent has said, observed, or may know; label inferred intentions as hypotheses. |
| 163 | Distinguish a user's preference from a general rule | Contextual preference representation | **Preference-scope records** | Store preferences with owner, domain, strength, and expiry conditions so a local preference is not treated as universal. |
| 164 | Handle changes in a person's stated preference | Updated conversational representation | **Preference revision history** | Preserve prior and current preference statements with timestamps and scope; apply the newest relevant statement without erasing the history. |
| 165 | Avoid claiming access to hidden mental states | Generated social inference | **Observable-evidence boundary** | Separate direct statements and observed actions from inferred beliefs or emotions; report the inference level explicitly. |

### Z. Candidate architectures from the third pass

| Candidate | Internal design | What makes it different |
|---|---|---|
| Goal-and-contract engine | Explicit goals, completion predicates, priority rules, and capability contracts | The model is organized around verifiable outcomes rather than a single implicit instruction representation. |
| Branching transition reasoner | Isolated hypothetical states, explicit transition rules, and outcome comparisons | It evaluates possible consequences without confusing simulated states with observed reality. |
| Invariant-and-procedure engine | Structural patterns, invariants, applicability contracts, and bound procedures | It transfers reasoning through preserved structure and checked conditions rather than broad similarity alone. |
| Need-driven evidence engine | Answer obligations, retrieval competition, diversity limits, and dependency checks | Information is selected because it fills a declared need, not merely because it receives a high attention score. |
| Perspective-and-preference engine | Agent-specific information, scoped preferences, and observable-evidence boundaries | It models what different agents may know or prefer without collapsing inference into fact. |
| Hybrid goal/simulation/file engine | File-backed knowledge, typed goals, temporary scenario branches, and validated operations | It combines persistent source records with task-specific planning while keeping hypothetical state separate. |

### Third-pass architecture tests

1. Give the engine multiple goals with explicit conflicts; check whether it preserves the conflict instead of silently dropping one.
2. Change one requested method while keeping the desired outcome fixed; verify that the goal remains stable.
3. Present several possible actions with different prerequisites and consequences; inspect the decision trace and rejected candidates.
4. Simulate an action, then provide a different real outcome; verify that hypothetical state never overwrites observation and that the failed prediction is localized.
5. Test an unknown transition; the engine must mark the boundary instead of fabricating a result.
6. Present structurally similar problems with one crucial difference; verify that the applicability contract blocks invalid transfer.
7. Supply many duplicate sources and a few independent sources; verify that evidence diversity and lineage are handled correctly.
8. Create circularly dependent claims; verify that the dependency-cycle check detects unsupported self-confirmation.
9. Give two agents different information and conflicting beliefs; verify that their information states remain separate.
10. Change a scoped preference; verify that the new preference applies only where relevant and does not become a universal rule.

**Third-pass leading hypothesis:** A goal-and-contract engine combined with file-backed evidence, need-driven retrieval, and a bounded branching transition reasoner is a distinct alternative to a conventional neural-network core. Its central computation would be typed operations over explicit records and temporary possible states. Language interpretation could translate requests into goal and evidence requirements; language generation could render only the validated result.

**Still undecided:** The best representation for utility when priorities cannot be reduced to a simple ordering; how to compare uncertain simulated outcomes without inventing precision; and how much agent-specific mental-state modelling is useful before it becomes speculative. These remain open architecture questions, not selected flags.


## 1I. Fourth deep-ML pass: logic, programs, perception, and compositional meaning

This pass examines additional inference architecture choices. It focuses on how a model handles formal statements, executable procedures, structured perception, language meaning, and the validity of multi-step conclusions. It does not specify training, datasets, optimizers, hardware, or deployment.

### AA. Logic, defaults, and belief revision

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 166 | Represent logical statements and their structure | Distributed semantic representations | **Typed proposition records** | Represent propositions with explicit predicates, arguments, quantifiers, and scope so operations can inspect their logical form. |
| 167 | Distinguish “all,” “some,” and “none” | Contextual language representations | **Explicit quantifier operators** | Convert quantifier phrases into operators with declared domains and conditions; do not treat them as interchangeable wording. |
| 168 | Handle negation with the correct scope | Context-sensitive token processing | **Negation-scope tree** | Record exactly which proposition or operator is negated, then evaluate the resulting structure. |
| 169 | Reason with incomplete information | Probabilistic or latent representations | **Three-valued proposition state** | Give propositions true, false, or unknown states. Unknown is not silently converted to false. |
| 170 | Apply defaults while allowing exceptions | Learned statistical expectations | **Defeasible rule records** | Mark rules as defaults, attach explicit exceptions, and retract a default conclusion when a stronger applicable exception is found. |
| 171 | Revise a conclusion after new evidence | Update hidden context or regenerate | **Dependency-aware belief revision** | Track which premises support each conclusion; when a premise changes, invalidate and recompute only affected conclusions. |
| 172 | Distinguish contradiction from missing evidence | General uncertainty representation | **Contradiction/unknown separation** | Preserve both conflicting claims as a contradiction; reserve unknown for cases where no adequate claim is available. |
| 173 | Reason about what follows from what | Implicit multi-step inference | **Inspectable inference rules** | Each inference names its rule, premises, and derived result. Unsupported transitions cannot be presented as deductions. |

### AB. Programs, algorithms, and executable reasoning

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 174 | Represent a procedure as more than a text description | Learned procedural patterns | **Typed program representation** | Store operations, inputs, outputs, branches, and preconditions as structured program nodes. |
| 175 | Compose small procedures into a larger solution | Sequence generation | **Program composition engine** | Connect procedures when output types satisfy input requirements; validate the composed interface before execution. |
| 176 | Select an algorithm for a problem | Learned strategy selection | **Problem-property algorithm index** | Match declared problem properties to algorithms with known preconditions and guarantees. |
| 177 | Check whether a procedure is valid before running it | Implicit confidence | **Precondition and invariant checker** | Verify required inputs and preserved conditions before execution; reject a procedure when its contract is not met. |
| 178 | Verify a computed result independently | Model-generated explanation | **Independent result checker** | Use a separate verification operation, such as substitution, recomputation, or invariant checking, rather than accepting the producing operation's own claim. |
| 179 | Represent a proof and its dependencies | Latent reasoning trace | **Proof-object records** | Store each proof step with premises, rule, and conclusion; allow the proof to be inspected or checked separately. |
| 180 | Search for a proof or valid solution | Sampling or beam search | **Goal-directed proof search** | Work backward from the target proposition to required subgoals, then resolve those subgoals using applicable rules and facts. |
| 181 | Prevent an invalid procedure from contaminating later reasoning | Shared mutable context | **Execution sandbox state** | Run a candidate procedure against an isolated state copy; commit its result only after validation succeeds. |

### AC. Perception, segmentation, and structured scenes

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 182 | Divide an input into meaningful units | Learned segmentation or tokenization | **Hypothesis-based segmentation** | Generate multiple possible boundaries, retain alternatives when they affect interpretation, and resolve them using later context. |
| 183 | Identify which properties belong to which object | Feature binding in latent representations | **Object-property binding records** | Assign observed properties to explicit object handles, preserving which observation supports each property. |
| 184 | Distinguish one object from another similar object | Embedding similarity | **Persistent instance identity hypotheses** | Track candidate identities using continuity evidence and explicit uncertainty; do not merge instances solely because they look alike. |
| 185 | Represent a scene with objects and their relations | Scene graphs or multimodal embeddings | **Typed scene relation map** | Store object instances and relations such as behind, inside, attached-to, touching, or supporting, each with evidence and confidence. |
| 186 | Handle occlusion or incomplete perception | Latent completion | **Observed/occluded/unseen state labels** | Distinguish directly observed properties from properties hidden by occlusion and properties not inspected at all. |
| 187 | Combine multiple observations of the same object | Feature fusion | **Identity-linked observation history** | Attach observations to an identity hypothesis with source, viewpoint, and time; preserve disagreements rather than averaging them away. |
| 188 | Understand that an object can change appearance while remaining the same object | Learned invariant features | **Identity-versus-state separation** | Keep object identity separate from mutable properties such as pose, color under lighting, location, or condition. |
| 189 | Represent motion between observations | Video embeddings or recurrent state | **Tracked state-difference records** | Compare successive observations of an identified object and record position, orientation, and property changes with timestamps. |

### AD. Language meaning, discourse, and implied content

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 190 | Represent the grammatical structure of a sentence | Contextual token representations | **Composable syntax tree** | Parse phrases and clauses into a tree whose nodes retain grammatical roles and links to the original text. |
| 191 | Resolve references such as “it,” “they,” or “the other one” | Contextual coreference prediction | **Reference candidate ledger** | List possible referents, score them against grammatical and discourse constraints, and preserve ambiguity when multiple candidates remain valid. |
| 192 | Distinguish literal meaning from implied meaning | Joint semantic representation | **Literal/inferred content split** | Store what the sentence explicitly says separately from conversational implications inferred from context. |
| 193 | Understand questions that contain assumptions | Learned question interpretation | **Presupposition check** | Extract assumptions embedded in a question and verify them before answering as though they were established facts. |
| 194 | Interpret indirect requests and speech acts | Intent classification | **Speech-act and effect records** | Distinguish a question, request, promise, warning, suggestion, and assertion; map each to its appropriate response obligations. |
| 195 | Track topic changes and continuity across a conversation | Dialogue embeddings or context windows | **Discourse-segment graph** | Divide dialogue into topic segments and link follow-up references to the relevant segment without assuming every new message continues the same topic. |
| 196 | Interpret comparisons and contrast | Contextual language encoding | **Contrast-set representation** | Store the compared items, comparison dimension, direction, and reference point explicitly. |
| 197 | Handle words whose meaning depends on speaker or situation | Contextual token representations | **Context-bound expression records** | Resolve expressions such as “here,” “now,” “we,” and “next week” against an explicit speaker, location, or time context. |
| 198 | Preserve exact wording while interpreting intended meaning | Single normalized representation | **Dual literal-and-normalized record** | Retain the original expression alongside its normalized interpretation so the system can revisit or challenge its interpretation. |

### AE. Time, order, and event logic

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 199 | Represent events that overlap rather than simply follow one another | Sequence models | **Partial-order event structure** | Store ordering constraints such as before, after, overlaps, starts, finishes, and during without forcing every event into one total sequence. |
| 200 | Distinguish event time from the time a statement was recorded | Contextual temporal representations | **Event-time/record-time split** | Store when an event occurred separately from when the system learned or recorded it. |
| 201 | Reason about recurring events | Repeated sequence patterns | **Recurrence rule records** | Represent a recurrence rule, its calendar or interval basis, exceptions, and generated occurrences as separate items. |
| 202 | Handle uncertain or imprecise dates | Approximate temporal embeddings | **Temporal interval claims** | Store a date or time as an interval with precision and source, rather than inventing an exact timestamp. |
| 203 | Detect impossible event orderings | Learned temporal plausibility | **Temporal constraint checker** | Apply explicit ordering constraints and report cycles or incompatible intervals rather than silently choosing one timeline. |
| 204 | Distinguish a continuing state from a one-time event | Shared temporal context | **State-duration/event distinction** | Represent events as occurrences and states as conditions holding over intervals, with explicit start and end evidence. |

### AF. Candidate architectures from the fourth pass

| Candidate | Internal design | What makes it different |
|---|---|---|
| Explicit logic engine | Typed propositions, quantifier operators, defeasible rules, and dependency-aware revision | Logical meaning and belief changes are inspectable rather than hidden in a single representation. |
| Program-and-proof engine | Typed procedures, contracts, proof objects, and independent result checking | Reasoning is built from executable operations whose outputs can be independently verified. |
| Structured perception engine | Object handles, property bindings, scene relations, and identity-linked observations | Perception produces explicit entities and relations while preserving uncertainty and observation history. |
| Compositional discourse engine | Syntax trees, reference candidates, speech acts, presuppositions, and discourse segments | Language is interpreted as structured content and conversational action, not just a sequence of likely tokens. |
| Partial-order temporal engine | Event intervals, recurrence rules, event/record times, and temporal constraints | Time is represented through explicit relations without forcing all events into a single sequence. |
| Hybrid proof/perception/file engine | File-backed facts, structured observations, typed logic, and verified procedures | It connects perception and stored knowledge through explicit propositions and checkable operations. |

### Fourth-pass architecture tests

1. Test nested quantifiers, negation scope, and exceptions in the same statement; inspect the parsed proposition and derived result.
2. Add a new fact that invalidates a default conclusion; verify that only dependent conclusions are revised.
3. Require a multi-step proof and inspect every premise, rule, and conclusion in its proof object.
4. Run a procedure with a missing precondition; verify that its isolated execution is rejected and no state is committed.
5. Present two visually similar objects, partially occlude one, and reveal it later; verify that identity hypotheses are not prematurely merged.
6. Change an object's appearance while preserving its identity; verify that identity and mutable state remain separate.
7. Ask a question containing a false or unverified assumption; verify that the presupposition is checked before answering.
8. Use ambiguous pronouns with two plausible referents; verify that the system asks or preserves alternatives when the choice changes the answer.
9. Present overlapping events with uncertain dates; verify that the temporal representation preserves intervals and partial ordering.
10. Provide an event that occurred earlier but was recorded later; verify that event time and record time remain distinct.

**Fourth-pass leading hypothesis:** A typed proposition and program engine can provide explicit logical and procedural reasoning, while structured perception and compositional discourse modules translate observations and language into records the engine can inspect. Proof objects, isolated execution, and temporal constraints provide independent checks on the resulting conclusions.

**Still undecided:** Whether a single general proposition format can cover everyday language and formal logic without becoming unwieldy; how to choose between competing perceptual segmentations when evidence remains incomplete; and how to represent implied meaning without turning plausible conversational guesses into asserted facts. These remain open architecture questions, not selected flags.


## 1J. Fifth deep-ML pass: representation change, active information gathering, and model self-checking

This pass investigates how an inference engine can change the form of a problem, decide what information to request next, and detect when its own internal representation is inadequate. It remains focused on model architecture and inference, excluding training, datasets, optimizers, hardware, and deployment.

### AG. Representation transformation and problem reformulation

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 205 | Convert a problem into a form that is easier to solve | Learned latent transformation | **Explicit reformulation operators** | Apply named transformations such as normalize, decompose, reorder, abstract, or substitute; retain a link to the original problem and a correctness condition for each transformation. |
| 206 | Determine whether two differently written problems are equivalent | Embedding similarity or learned matching | **Equivalence certificate** | Compare normalized structures and produce a certificate showing which transformations preserve the problem's meaning. |
| 207 | Switch between different representations of the same information | Shared latent space | **Representation family with conversion contracts** | Keep multiple typed views and define validated conversions between them, including what information each conversion loses. |
| 208 | Choose the most useful representation for a task | Implicit representation selection | **Task-to-representation selector** | Match task requirements to representation capabilities, such as exact arithmetic, temporal intervals, spatial relations, or free-form language. |
| 209 | Decompose a difficult problem into smaller problems | Hierarchical latent decomposition | **Subproblem interface graph** | Split a task into subproblems with explicit inputs, outputs, shared assumptions, and dependency links; recombine only compatible results. |
| 210 | Recognize when decomposition has changed the original task | Implicit consistency | **Recomposition equivalence check** | Reconstruct the original task from the subproblem outputs and verify that no required condition was dropped or altered. |
| 211 | Simplify a problem without losing answer-relevant information | Learned compression | **Task-preserving reduction** | Remove details only when a declared equivalence or sufficiency check shows they cannot affect the requested result. |
| 212 | Recover detail after reasoning at a higher level | Decoder or latent expansion | **Abstraction-to-source links** | Every abstract element retains references to its underlying records so the engine can restore details when they become relevant. |

### AH. Active information gathering and question selection

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 213 | Decide what missing information to request | Learned question generation | **Missing-field question planner** | Compare the current task state with required fields and ask only for the missing field that blocks the next valid operation. |
| 214 | Choose which observation would reduce uncertainty most | Active-learning or information-gain policy | **Discriminating-observation selector** | Identify which possible observation would distinguish the remaining hypotheses, then request or inspect that observation. |
| 215 | Avoid asking questions whose answers cannot change the result | General conversational policy | **Answer-impact test** | Temporarily evaluate the plausible answers to a proposed question; skip it if all lead to the same decision or conclusion. |
| 216 | Choose between asking the user and inspecting available evidence | Learned tool-use policy | **Evidence-access decision table** | Check available sources, permissions, cost, and expected relevance before asking the user to provide information already accessible. |
| 217 | Handle answers that only partially resolve ambiguity | Contextual update | **Incremental ambiguity narrowing** | Update the candidate set with each answer while retaining unresolved alternatives and recording which ambiguity remains. |
| 218 | Avoid leading or biased clarification questions | Generated question wording | **Neutral-question constraints** | Require questions to present the unresolved distinction without presupposing one candidate answer. |
| 219 | Decide when enough information has been gathered | Learned stopping score | **Sufficiency threshold by task type** | Define the evidence and field requirements for each operation; stop gathering when those requirements are met, not when confidence merely feels high. |
| 220 | Track the cost of further information gathering | Implicit search budget | **Information-value ledger** | Compare the expected decision impact of another observation with its cost and delay; retain the reason for stopping or continuing. |

### AI. Self-checking and representation diagnostics

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 221 | Detect when the current representation cannot express the problem | Latent uncertainty or failure behavior | **Representation adequacy test** | Check whether the required entities, relations, operators, and distinctions can be represented before attempting a conclusion. |
| 222 | Detect when a reasoning step uses an unsupported operation | Implicit learned plausibility | **Operation-validity monitor** | Require every operation to declare its input types and preconditions; flag steps that use an operation outside its contract. |
| 223 | Detect internal inconsistency across separate modules | Shared contextual generation | **Cross-module consistency audit** | Compare module outputs against shared constraints and evidence references; preserve disagreements for resolution rather than silently averaging them. |
| 224 | Detect a result that depends on an arbitrary representation choice | Hidden representation dependence | **Representation perturbation check** | Re-express the same problem through valid alternative representations and test whether the conclusion remains stable. |
| 225 | Distinguish a failed search from evidence that something does not exist | Search completion treated as absence | **Search-coverage status** | Report whether the search was exhaustive over a declared domain, partial, interrupted, or blocked; only a complete search can support a bounded absence claim. |
| 226 | Detect when a conclusion changes after irrelevant details are added | Context-sensitive output variation | **Irrelevant-detail invariance test** | Add or remove details declared irrelevant and check whether the answer changes; investigate any change that lacks a valid dependency. |
| 227 | Identify the earliest unsupported step in a long derivation | End-result confidence | **Backward failure localization** | Trace a failed conclusion through its dependencies and locate the first premise or operation without adequate support. |
| 228 | Know when the model should refuse to produce a definitive result | Learned refusal behavior | **Proof-obligation gate** | Require the relevant evidence, operation, and consistency obligations to be satisfied before emitting a definitive claim. |

### AJ. Structural search and graph transformation

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 229 | Search through possible structured solutions | Beam search or latent-space exploration | **Constraint-pruned structure search** | Generate candidate structures and eliminate them as soon as they violate a known type, relation, or task constraint. |
| 230 | Transform one relational structure into another | Graph neural message passing | **Rule-based graph rewriting** | Apply declared rewrite rules to nodes and edges, recording the matched pattern, changed structure, and rule conditions. |
| 231 | Find a common structure across several examples | Learned feature abstraction | **Common-subgraph extraction** | Identify shared relational substructures while retaining the differing nodes and edges as explicit exceptions. |
| 232 | Compare structures with different sizes or layouts | Vector similarity | **Role-preserving structural comparison** | Match entities by their roles and relations rather than by position or node count; expose unmatched structure. |
| 233 | Avoid exploring equivalent candidate structures repeatedly | Search-state hashing | **Canonical structure keys** | Normalize candidate structures into stable keys so equivalent states can be recognized and skipped. |
| 234 | Find a minimal explanation or solution structure | Attention or saliency ranking | **Minimal-support subgraph** | Find the smallest evidence-and-operation subgraph that satisfies the answer's proof obligations, without removing necessary assumptions. |
| 235 | Detect whether a relationship is transitive, symmetric, or directional | Learned relational patterns | **Declared relation algebra** | Give each relation explicit properties and valid composition rules; do not assume all relations obey the same algebra. |
| 236 | Combine local relationships into a global conclusion | Distributed aggregation | **Constraint propagation over a relation graph** | Propagate implications through connected records while tracking which constraints caused each deduction. |

### AK. Confidence, calibration, and answer commitment

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 237 | Express uncertainty about an individual claim | Token probabilities or verbal hedging | **Claim-level confidence record** | Attach uncertainty to each claim separately, with its basis, evidence coverage, and unresolved alternatives. |
| 238 | Distinguish confidence from evidence strength | One model confidence score | **Evidence/confidence separation** | Store the evidence assessment and the system's confidence judgment in separate fields; confidence cannot substitute for missing evidence. |
| 239 | Decide how strongly to phrase a conclusion | Generated wording | **Commitment-level renderer** | Map claim status to wording levels such as confirmed, supported, plausible, disputed, or unknown, without changing the underlying claim. |
| 240 | Avoid false precision in estimates | Point predictions | **Resolution-aware estimate** | Match numerical precision to the evidence resolution and preserve intervals when the available information does not justify a point value. |
| 241 | Detect when a confidence estimate is unsupported | Self-reported certainty | **Confidence justification requirement** | Require confidence to cite evidence coverage, ambiguity, and independent checks; otherwise label confidence as uncalibrated. |
| 242 | Keep uncertainty localized instead of weakening an entire answer | Global confidence score | **Uncertainty propagation map** | Propagate uncertainty only through claims that depend on the uncertain premise; independent verified parts remain separately stated. |
| 243 | Decide whether to answer partially or wait for more information | All-or-nothing response policy | **Partial-answer contract** | Identify which subclaims are already supported and which are blocked; provide the supported portion while marking the unresolved portion. |
| 244 | Revisit a prior answer when its support changes | Regenerate from updated context | **Answer dependency invalidation** | Link each answer claim to its supporting records and operations; revise only claims whose dependencies have changed. |

### AL. Candidate architectures from the fifth pass

| Candidate | Internal design | What makes it different |
|---|---|---|
| Representation-transform engine | Multiple typed representations, conversion contracts, and task-preserving reformulation | The system can deliberately change how a problem is expressed while checking that its meaning survives. |
| Active-question reasoner | Missing-field planner, discriminating-observation selector, and sufficiency rules | It chooses what to ask or inspect based on whether the information can change the result. |
| Self-auditing operation engine | Adequacy tests, operation contracts, consistency audits, and proof-obligation gates | It diagnoses failures in its own reasoning structure instead of relying only on a final confidence score. |
| Graph-rewrite reasoner | Constraint-pruned search, rewrite rules, canonical structures, and relation algebra | Its central computation is the transformation and comparison of explicit relational structures. |
| Claim-calibrated answer engine | Claim-level confidence, evidence separation, uncertainty propagation, and dependency invalidation | It can provide partial answers while keeping uncertainty attached only to affected claims. |
| Hybrid reformulation/audit engine | File-backed records, task-specific representations, active information gathering, and independent checks | It combines flexible problem reformulation with explicit evidence and operation validation. |

### Fifth-pass architecture tests

1. Reformulate one problem in two valid representations; verify that both preserve the same answer and that any information loss is declared.
2. Decompose a task into subproblems, solve them, and recompose the result; verify that the original constraints remain intact.
3. Give the engine several possible clarification questions; verify that it selects the question that can actually distinguish the remaining outcomes.
4. Provide an answer that cannot affect the result; verify that the engine does not waste a clarification turn on it.
5. Remove a required representation type or operator; verify that the adequacy test detects the limitation before reasoning proceeds.
6. Add irrelevant details to a problem; verify that the answer remains invariant unless a real dependency is introduced.
7. Construct equivalent graphs in different node orders; verify that canonicalization recognizes them as equivalent.
8. Create a long derivation with one unsupported operation; verify that backward failure localization identifies the earliest unsupported step.
9. Give one uncertain premise used by only one answer claim; verify that uncertainty does not spread to unrelated claims.
10. Change the evidence supporting one prior answer; verify that dependency invalidation revises only affected claims.

**Fifth-pass leading hypothesis:** A representation-transform engine with active information gathering and a self-auditing operation core is a promising alternative architecture. It would treat reasoning as controlled transformations between explicit problem structures, choose additional information only when it can change a result, and require each definitive claim to satisfy evidence and operation checks.

**Still undecided:** How to measure the value of a question when outcomes are qualitative; how to choose a canonical form for very large or recursive structures; and how to make confidence estimates meaningfully calibrated without allowing the confidence mechanism to become its own evidence. These remain open architecture questions, not selected flags.


## 1K. Sixth deep-ML pass: interactive grounding, adaptive concepts, and multi-agent reasoning

This pass explores inference architectures for learning what actions mean through observed outcomes, adapting concept boundaries, reasoning under partial observability, and coordinating specialist processes. It remains limited to model and inference architecture; it does not specify training, datasets, optimizers, hardware, or deployment.

### AM. Interactive grounding and action-observation loops

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 245 | Connect a command or description to an observable effect | Learned action representations | **Action-effect contracts** | Represent each action with preconditions, expected observable changes, and failure conditions; compare the contract with the resulting observation. |
| 246 | Determine whether an action actually achieved its intended effect | Predicted action success | **Post-action state verification** | Inspect the relevant state after an action and test the goal predicate; distinguish attempted, executed, and verified states. |
| 247 | Ground a word in repeated observations and interactions | Multimodal latent alignment | **Evidence-linked meaning records** | Link a word or phrase to observed examples, contrasts, and action outcomes; retain uncertainty when several meanings fit. |
| 248 | Understand affordances such as whether an object can be opened or moved | Learned affordance features | **Affordance relation records** | Represent an affordance as a relation between an object, an agent capability, and conditions under which an action is possible. |
| 249 | Detect that an action changed the situation unexpectedly | Prediction error | **Unexpected-effect ledger** | Compare all observed changes with the action's expected effects and record unanticipated changes without assuming they were intended. |
| 250 | Learn the meaning of a control from its response | End-to-end control mapping | **Control-response mapping** | Associate a control input with observed state transitions, context, and confidence; avoid assuming the same control has the same effect in every state. |
| 251 | Separate correlation from the effect of an intervention | Learned association | **Intervention-result record** | Record the pre-intervention state, the deliberate change, and the observed result; distinguish direct observations from causal interpretations. |
| 252 | Handle actions whose outcomes are delayed | Recurrent action-state representations | **Pending-effect state** | Keep an action pending until its expected observation window closes or a completion signal arrives; do not mark it failed or successful prematurely. |

### AN. Partial observability and belief-state reasoning

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 253 | Reason when only part of the relevant state is visible | Latent state estimation | **Observed/hidden state partition** | Separate directly observed fields from hidden or inaccessible fields and attach evidence to each state estimate. |
| 254 | Maintain several explanations for an unseen state | Probabilistic belief state | **Explicit possible-state set** | Retain a set of states compatible with current evidence and remove candidates only when observations or rules contradict them. |
| 255 | Update beliefs after a new observation | Bayesian or recurrent update | **Observation-conditioned state filter** | Apply declared update rules to each possible state, preserving which observation eliminated or modified each candidate. |
| 256 | Know whether an observation is sufficient to identify the state | Confidence threshold | **State-identifiability test** | Check whether all remaining possible states agree on the decision-relevant properties; if not, identify the unresolved distinction. |
| 257 | Plan when the same action can have different outcomes in different hidden states | Policy over latent states | **Conditional action plan** | Define action branches by observable conditions and expected results; avoid assuming one hidden state is certain. |
| 258 | Distinguish absence of observation from observation of absence | Shared context representation | **Visibility-qualified claims** | Mark whether a property was inspected, visible but not found, or not observable; only the inspected case supports a bounded negative claim. |
| 259 | Decide whether to observe, wait, or act | Learned policy | **Observe/wait/act operator choice** | Compare whether more observation can resolve a decision, whether an event is pending, or whether an action is already justified. |
| 260 | Preserve uncertainty about the state without losing useful conclusions | Single estimated state | **Decision-invariant belief summary** | Extract properties shared by all plausible states and use those stable properties for decisions while retaining the unresolved state alternatives. |

### AO. Concept formation, category change, and ontology adaptation

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 261 | Create a new concept when existing categories do not fit | Learned clustering or new latent features | **Explicit concept proposal** | Propose a new category from recurring shared properties and relations, but keep it provisional until its membership conditions are defined. |
| 262 | Split a category that contains incompatible cases | Cluster refinement | **Counterexample-driven category split** | Identify which property separates conflicting members, create candidate subcategories, and preserve the parent category relationship. |
| 263 | Merge categories that turn out to be equivalent | Embedding similarity or taxonomy updates | **Equivalence-tested concept merge** | Merge only after checking definitions, membership conditions, and consequences; retain aliases and source histories. |
| 264 | Change a concept definition without corrupting prior uses | Mutable embeddings or revised definitions | **Versioned concept definitions** | Give each definition a version and validity scope; link older claims to the definition they used. |
| 265 | Represent concepts that overlap without being identical | Single-label classification | **Multi-membership concept graph** | Allow an instance to belong to several categories with explicit reasons and without forcing one exclusive label. |
| 266 | Distinguish necessary from typical properties of a category | Statistical feature weighting | **Essential/typical property split** | Mark defining conditions separately from common but non-required features; use only essential conditions for strict membership. |
| 267 | Detect that a concept is context-dependent | Contextual embeddings | **Context-scoped concept rules** | Attach category boundaries to a declared domain or context and specify when a different definition applies. |
| 268 | Combine concepts into a new meaning without erasing their sources | Latent concept blending | **Composable concept construction** | Build a temporary or persistent composite concept from source concepts, explicit role mappings, and newly introduced constraints. |

### AP. Analogy, transfer, and relational correspondence

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 269 | Map the roles in one situation onto another | Embedding similarity | **Role-correspondence mapping** | Match entities by their structural roles and relations, then list unmatched roles and incompatible relationships. |
| 270 | Determine which parts of an analogy are transferable | Similarity-based generalization | **Transferable-relation contract** | Mark which relations and procedures may transfer and which surface properties are irrelevant or misleading. |
| 271 | Detect a misleading analogy | Learned semantic similarity | **Analogy counterexample test** | Search for a relevant difference that breaks the proposed correspondence or changes the conclusion. |
| 272 | Combine useful structure from multiple analogies | Blended latent representation | **Multi-source structure merge** | Merge only compatible role mappings, preserve each source lineage, and flag conflicting imported relations. |
| 273 | Reuse a solution when the new problem has different surface details | Example retrieval | **Structure-preserving procedure adaptation** | Bind the old procedure's roles to new entities, check preconditions, and explicitly adapt only permitted parameters. |
| 274 | Know when analogy is insufficient for a conclusion | Similarity score threshold | **Analogy proof boundary** | Treat analogy as a source of candidate hypotheses, not proof; require direct evidence or a valid rule for definitive claims. |

### AQ. Coordination, disagreement, and specialist integration

| # | Shared ML problem or capability | Common model approach | Alternative flag for OneBrain | How the alternative could work |
|---:|---|---|---|---|
| 275 | Divide a complex task among specialist reasoning processes | Mixture-of-experts routing | **Contract-based specialist delegation** | Assign a subtask only when a specialist declares the required capability and accepts a typed input/output contract. |
| 276 | Combine specialist results without losing disagreements | Weighted expert aggregation | **Disagreement-preserving result merger** | Keep each specialist's conclusion, evidence, and assumptions separate; merge only claims that satisfy shared consistency checks. |
| 277 | Detect when specialists rely on the same underlying source | Expert voting | **Shared-lineage independence check** | Trace evidence lineage so repeated use of one source is not mistaken for independent confirmation. |
| 278 | Resolve different specialist answers | Learned arbitration | **Issue-specific adjudication** | Identify the exact disputed claim, compare evidence and method validity for that claim, and leave unrelated agreements intact. |
| 279 | Prevent one specialist from expanding beyond its assigned role | Soft routing | **Scoped specialist authority** | Restrict each specialist's output to its declared task scope and require explicit handoff for claims outside that scope. |
| 280 | Decide when collaboration adds value | Always-on ensemble or fixed routing | **Delegation value test** | Delegate only when another process provides a distinct capability, independent evidence, or a useful verification path. |

### AR. Candidate architectures from the sixth pass

| Candidate | Internal design | What makes it different |
|---|---|---|
| Interactive grounding engine | Action-effect contracts, affordance relations, and post-action verification | Meaning is connected to observable consequences and checked action outcomes. |
| Explicit belief-state reasoner | Possible-state sets, observation filters, and decision-invariant summaries | It reasons over what could be true without prematurely choosing one hidden state. |
| Adaptive concept system | Versioned definitions, category splits and merges, and context-scoped membership | Its concept structure can evolve explicitly while preserving historical meaning and provenance. |
| Relational analogy engine | Role correspondence, transfer contracts, and counterexample tests | It transfers structure only when the mapping and applicability conditions hold. |
| Contract-based specialist system | Scoped delegation, lineage checks, and disagreement-preserving adjudication | Multiple reasoning processes collaborate without hiding correlated evidence or unresolved disagreement. |
| Hybrid interactive belief/concept engine | File-backed records, explicit possible states, adaptive concepts, and verified action loops | It joins grounded interaction with an inspectable knowledge and uncertainty structure. |

### Sixth-pass architecture tests

1. Execute an action whose result is delayed; verify that the action remains pending until the result is observed or its observation window expires.
2. Provide an unexpected side effect; verify that it is recorded separately from the intended effect.
3. Hide a decision-relevant property; verify that the engine keeps multiple possible states rather than inventing the hidden value.
4. Give the engine several possible states that all support the same safe conclusion; verify that it can use the shared conclusion without pretending the full state is known.
5. Present examples that require a new category; verify that the category remains provisional until its membership conditions are explicit.
6. Add a counterexample to an existing category; verify that the system proposes a scoped split rather than silently changing all prior claims.
7. Present two analogous situations with one relation reversed; verify that the analogy counterexample test catches the invalid transfer.
8. Give two specialists the same source under different summaries; verify that their agreement is not counted as independent evidence.
9. Give specialists overlapping but distinct scopes; verify that each stays within its authority and that conflicts are localized.
10. Change a concept definition; verify that prior claims retain links to the definition version they originally used.

**Sixth-pass leading hypothesis:** An explicit belief-state engine combined with interactive action-effect contracts and adaptive concept records offers a useful alternative to a fixed latent world representation. It can preserve several possible states, learn the practical meaning of actions from observed outcomes, and evolve categories through explicit, versioned changes. Contract-based specialist processes can extend its capabilities without hiding disagreements.

**Still undecided:** How to keep possible-state sets tractable without discarding decision-relevant alternatives; how to decide when a new concept deserves permanent status; and how to distinguish genuinely independent specialist reasoning from correlated reasoning with different wording. These remain open architecture questions, not selected flags.

## 1L. Seventh deep-ML pass: norms, commitments, semantic change, and compositional control

This pass adds new inference-architecture comparisons. It focuses on how a model represents obligations, commitments, changing meanings, compositional structure, and the limits of what can be concluded. It does not add training methods, datasets, optimizers, hardware, or deployment topics.

### T. Norms, permissions, and commitments

**281. Separate facts from obligations.** Similarity: many models encode what is true and what should be done in overlapping representations. Alternative: use distinct typed records for observations, rules, permissions, prohibitions, preferences, and commitments. An answer cannot silently convert a preference into a fact or a rule into an observation.

**282. Context-scoped permissions.** Similarity: a permission is often treated as a general property. Alternative: represent permission as a relation among an actor, action, object, purpose, scope, and validity interval. Permission in one context does not automatically transfer to another.

**283. Commitment ledger.** Similarity: conversational systems can lose track of promises and decisions across turns. Alternative: maintain explicit commitment records with owner, content, conditions, status, and expiry. A commitment can be fulfilled, cancelled, superseded, or still pending.

**284. Conflict between rules and preferences.** Similarity: systems often combine all signals into one score. Alternative: classify constraints as hard requirements, defeasible rules, or soft preferences, then resolve them in a declared order. A soft preference cannot override a hard prohibition merely because its score is larger.

**285. Exception provenance.** Similarity: exceptions can be stored as detached special cases. Alternative: link each exception to the exact rule it modifies, the conditions that activate it, and the authority or evidence supporting it. This makes exception scope inspectable.

**286. Responsibility-aware action selection.** Similarity: an action may be selected from predicted utility alone. Alternative: represent who is responsible for an action, who is affected, what authority is required, and whether approval is outstanding. The engine can distinguish recommending an action from being authorized to perform it.

### U. Semantic change and concept boundaries

**287. Time-versioned meanings.** Similarity: a term is often assigned one stable definition. Alternative: store definitions with time ranges, source, community or domain, and context. Interpret a term using the meaning applicable to the current statement rather than overwriting older meanings.

**288. Local meaning negotiation.** Similarity: ambiguous terms are often resolved by one global definition. Alternative: maintain competing candidate meanings and ask a targeted clarification only when the difference changes the result. Otherwise preserve the ambiguity in the answer.

**289. Concept-boundary tests.** Similarity: category membership is often inferred from resemblance. Alternative: represent category criteria as explicit necessary, sufficient, typical, and disputed properties. Evaluate membership against the relevant criterion instead of a single similarity score.

**290. Gradual concept drift without silent rewriting.** Similarity: changing usage can make stored concepts stale. Alternative: create a proposed successor concept linked to the previous one, record which properties changed, and preserve both meanings for historical interpretation.

**291. Contextual type refinement.** Similarity: an entity may receive one broad type label. Alternative: refine its type only when evidence and context justify it, retaining the broader type and the refinement conditions. A temporary role does not permanently redefine the entity.

**292. Distinguish names, descriptions, and referents.** Similarity: text labels can be treated as if they were the entities themselves. Alternative: maintain separate records for a name string, a description, and the entity or hypothetical entity being referred to. Alias changes do not create a new entity automatically.

### V. Compositional meaning and structural integrity

**293. Meaning-preserving composition contracts.** Similarity: components are combined because their outputs appear compatible. Alternative: each component declares input types, output types, assumptions, and guarantees. Composition is valid only when the contracts connect.

**294. Non-commutative operation records.** Similarity: relation operations may be treated as interchangeable. Alternative: explicitly mark operations whose order matters, such as subtracting values, applying transformations, or assigning roles. The engine must not reorder them as if they were commutative.

**295. Scope-preserving composition.** Similarity: nested statements can lose the scope of negation, quantifiers, or conditions. Alternative: represent scope as a tree of operators and arguments. Transformations must preserve the tree or provide a proof of equivalence.

**296. Compositional uncertainty.** Similarity: a combined conclusion may inherit one confidence value without showing where uncertainty entered. Alternative: attach uncertainty to individual premises and operations, then calculate or bound the conclusion's uncertainty using the semantics of the operation.

**297. Contradiction locality.** Similarity: one contradiction can contaminate a broad knowledge area. Alternative: attach conflict status to the smallest disputed proposition and its context. Unrelated claims remain usable unless a dependency connects them.

**298. Dependency-sensitive invalidation.** Similarity: changing a premise may leave derived conclusions stale. Alternative: record exact dependencies for each derived result and invalidate only descendants that rely on the changed premise. Preserve unaffected results.

### W. Epistemic limits and answer boundaries

**299. Knowability status.** Similarity: systems often use a single confidence scale for all unknowns. Alternative: distinguish not retrieved, not represented, inaccessible, undecidable from available evidence, contradictory, and genuinely unknown. Each status implies a different next step.

**300. Evidence sufficiency by claim type.** Similarity: one generic evidence threshold is applied to every answer. Alternative: define what evidence is sufficient for each claim class, such as direct observation, mathematical derivation, source report, or prediction. The answer engine checks the matching standard.

**301. Negative-evidence discipline.** Similarity: absence of a record may be interpreted as evidence that something does not exist. Alternative: track whether a source was expected to contain the fact, whether the search was complete, and whether the source has coverage of the relevant scope. Missing data is not automatically a negative fact.

**302. Open-world and closed-world regions.** Similarity: systems apply one assumption about missing facts everywhere. Alternative: declare which data domains are closed-world, where absence can count as false, and which are open-world, where absence means unknown. Keep the assumption attached to each query.

**303. Claim-strength limiter.** Similarity: fluent generation can make weak evidence sound definitive. Alternative: map evidence status to permitted linguistic strength. A hypothesis cannot be rendered as an established fact, and a partial result cannot be phrased as exhaustive.

**304. Answerability certificate.** Similarity: a model may produce an answer without showing whether all required parts were resolved. Alternative: produce an internal certificate listing requested subclaims, evidence or operation supporting each, unresolved parts, and the reason for stopping. The user-facing answer can summarize it.

### X. Structural transformation and representation choice

**305. Representation selection by operation.** Similarity: one internal representation is used for every problem. Alternative: choose among graph, sequence, table, tree, equation, event set, or executable procedure according to the operations required. Preserve links back to the source representation.

**306. Reversible versus lossy transformations.** Similarity: representations are converted without tracking information loss. Alternative: every transformation declares whether it is reversible, what information is discarded, and which queries remain answerable afterward.

**307. Invariant-based transformation checks.** Similarity: transformed representations are accepted because they look plausible. Alternative: define invariants that must remain unchanged, such as entity identity, quantity, causal direction, or logical scope. Reject transformations that violate them.

**308. Minimal sufficient structure.** Similarity: a model may build an elaborate internal structure for a simple question. Alternative: construct only the smallest representation that supports the required operations, expanding it when a failed check reveals a missing dependency.

**309. Cross-representation consistency.** Similarity: separate symbolic, spatial, temporal, and linguistic representations may disagree. Alternative: connect them through shared entity and event identifiers, then run consistency checks over corresponding properties rather than forcing all modalities into one embedding.

**310. Representation disagreement as a signal.** Similarity: conflicting internal formats may be averaged or ignored. Alternative: treat disagreement as a diagnostic event. Identify the exact property and source transformation responsible before deciding which representation, if any, should be revised.

### Y. Internal computation boundaries and reusable results

**311. Pure function versus stateful operation.** Similarity: operations may have hidden side effects on conversational state. Alternative: declare each operation pure or stateful. Pure operations return results without changing state; stateful operations must declare the state they read and modify.

**312. Idempotent action contracts.** Similarity: repeating an operation can accidentally duplicate effects. Alternative: mark operations as idempotent or non-idempotent and attach an operation identity. Repeated requests can safely reuse a completed result when the contract permits it.

**313. Result caching by semantic dependencies.** Similarity: cached answers may be reused after relevant facts change. Alternative: key reusable results by normalized inputs, operation version, and the exact evidence dependencies. Invalidate only when one of those dependencies changes.

**314. Partial-result composition.** Similarity: a failed subtask can cause an entire answer to be discarded. Alternative: return typed partial results with explicit missing components and let the final composer use only the parts whose contracts are satisfied.

**315. Graceful degradation with preserved boundaries.** Similarity: systems may either guess or refuse when one component is unavailable. Alternative: produce the strongest supported partial answer, identify the missing capability or evidence, and state exactly which conclusions cannot be drawn.

### Z. Additional candidate architecture combinations

1. **Norm-aware relational engine:** typed facts, rules, permissions, commitments, and responsibility records, resolved by explicit precedence and scope.
2. **Versioned semantic graph:** concepts and names have contextual, time-scoped meanings, with preserved history and explicit successor links.
3. **Contract-composition reasoner:** operations expose typed assumptions and guarantees; composition and transformations are checked against them.
4. **Epistemic-status engine:** unknowns, inaccessible facts, contradictions, and insufficient evidence are distinct states that control answerability.
5. **Multi-representation invariant engine:** selects a task-appropriate representation and verifies identity, scope, quantity, and relation invariants across transformations.
6. **Pure-operation workspace:** computes with explicit state boundaries, dependency-aware result reuse, and typed partial outputs.

### AA. New architecture tests

1. **Permission-scope test:** verify that permission for one actor, purpose, or context does not leak into another.
2. **Commitment-update test:** verify that fulfilled, cancelled, and superseded commitments remain distinguishable.
3. **Semantic-version test:** interpret the same word correctly under two explicitly different time or domain contexts.
4. **Scope-preservation test:** transform nested negation and quantifier statements without changing their meaning.
5. **Open-world test:** distinguish an absent record from a proven false claim.
6. **Evidence-strength test:** prevent a weakly supported hypothesis from being expressed as certain.
7. **Transformation-invariant test:** convert between representations while preserving entity identity and relevant quantities.
8. **Dependency-invalidation test:** change one premise and invalidate only conclusions that depend on it.
9. **Partial-result test:** return supported sub-results without inventing missing components.
10. **State-boundary test:** repeat a pure operation and confirm it does not silently mutate dialogue or durable knowledge.

### AB. Unknowns to investigate

- What formal representation can express permissions, defeasible rules, commitments, and responsibility without making the inference engine brittle?
- Which semantic invariants are sufficient to verify meaning-preserving transformations across graph, sequence, table, and language representations?
- How should uncertainty propagate through mixed symbolic and learned operations when their assumptions differ?

These are unresolved design questions, not selected architecture decisions.

## 1M. Eighth deep-ML pass: compositional perception, spatial structure, and adaptive control

This pass adds further inference-architecture comparisons without revisiting training methods, datasets, optimizers, hardware, or deployment.

### AC. Perceptual grouping and entity continuity

**316. Grouping by shared constraints.** Similarity: perceptual elements are often grouped mainly by feature similarity. Alternative: group elements when they jointly satisfy constraints such as common motion, shared boundary, causal interaction, or coordinated change. Keep the grouping evidence explicit.

**317. Object continuity across interruptions.** Similarity: an entity may be treated as new whenever its signal disappears. Alternative: maintain a temporary identity hypothesis across occlusion or missing observations, with confidence and evidence links. Re-identify only when the continuity conditions support it.

**318. Part-whole structure.** Similarity: entities may be represented as flat collections of attributes. Alternative: represent components, subcomponents, assemblies, and their roles. Support both part-to-whole and whole-to-part queries without confusing a component with the complete object.

**319. Boundary uncertainty.** Similarity: a detected object or event is often assigned a single crisp boundary. Alternative: represent competing boundary hypotheses and the evidence for each. Preserve uncertain edges when downstream conclusions depend on them.

**320. Relational grouping before labeling.** Similarity: systems may assign labels before understanding how elements relate. Alternative: first identify candidate entities and relations, then use the relational structure to constrain labels. A label should not determine the structure that is supposed to justify it.

**321. Identity versus state change.** Similarity: a changed appearance can be mistaken for a changed identity. Alternative: store persistent identity separately from time-varying state, and represent transformations as state transitions attached to the same entity unless evidence supports replacement.

### AD. Spatial and geometric reasoning

**322. Coordinate-frame declarations.** Similarity: spatial values may be combined without tracking their reference frame. Alternative: attach coordinate frame, origin, orientation, units, and transform to every spatial quantity. Reject operations between incompatible frames until a valid transform is supplied.

**323. Topology before metric distance.** Similarity: spatial relations are often reduced to distances or coordinates. Alternative: represent connectivity, containment, adjacency, separation, and ordering independently of exact measurements. Use metric geometry only when the question requires it.

**324. Qualitative geometry.** Similarity: reasoning may depend on precise numeric coordinates even when only rough relations are known. Alternative: use qualitative relations such as left-of, inside, touching, between, aligned-with, and overlapping, each with defined composition rules and uncertainty.

**325. Spatial transform chains.** Similarity: a transformed object's location may be computed without preserving the transform history. Alternative: represent each translation, rotation, scale, or frame conversion as a composable operation with explicit order and provenance.

**326. Geometry with tolerances.** Similarity: approximate measurements may be treated as exact. Alternative: represent values as intervals or regions and propagate tolerances through geometric operations. Return a range or relation when a unique exact answer is unsupported.

**327. Map layers with independent validity.** Similarity: all spatial facts may be stored in one map representation. Alternative: keep separate layers for observed geometry, inferred structure, planned routes, and hypothetical layouts, linked by shared entity references but never silently merged.

### AE. Action policies and feedback structure

**328. Policy as an inspectable rule system.** Similarity: action selection may be hidden inside a single opaque policy. Alternative: represent candidate actions, preconditions, expected effects, constraints, and selection rationale as inspectable records. Learned preferences can rank valid candidates without overriding hard constraints.

**329. Receding-horizon decision loop.** Similarity: a plan may be treated as fixed after initial selection. Alternative: plan a bounded number of steps, execute or simulate the next step, update the state from new evidence, and replan. Keep the original goal and constraints stable unless explicitly revised.

**330. Feedback-channel separation.** Similarity: all feedback may be collapsed into one reward or correction signal. Alternative: distinguish factual correction, preference change, action success, safety constraint, and environmental response. Each channel updates only the corresponding part of the decision state.

**331. Action precondition monitor.** Similarity: a plan may proceed because its initial assumptions were once true. Alternative: recheck critical preconditions immediately before each consequential step. If a precondition fails, pause and recompute rather than executing a stale plan.

**332. Reversibility-aware planning.** Similarity: actions may be ranked only by expected benefit and cost. Alternative: represent reversibility, rollback availability, and irreversible side effects as explicit action properties. Prefer reversible information-gathering steps when they can reduce uncertainty before commitment.

**333. Observation-action attribution.** Similarity: a changed state after an action may automatically be attributed to that action. Alternative: record the before-state, action, time window, other possible causes, and after-state. Label causal attribution as confirmed, supported, or unresolved.

### AF. Relational time and process structure

**334. Process phases as typed states.** Similarity: a process may be represented as a flat sequence of events. Alternative: represent phases, entry conditions, exit conditions, and allowed transitions. Distinguish a phase being active from an event merely occurring during it.

**335. Concurrent process representation.** Similarity: simultaneous processes may be forced into one total sequence. Alternative: use a partial order with explicit concurrency and dependency relations. Do not invent an ordering when the evidence establishes only that events overlap.

**336. Recurrence rules versus repeated instances.** Similarity: recurring behavior may be stored as repeated copies or one vague periodic label. Alternative: separate the recurrence rule from observed instances, and track missed, irregular, or exceptional occurrences independently.

**337. Process interruption and resumption.** Similarity: interrupted tasks may be restarted as if nothing happened or treated as permanently ended. Alternative: model paused, blocked, cancelled, resumed, and completed as distinct states, with preserved progress and changed preconditions.

**338. Temporal granularity conversion.** Similarity: time values at different resolutions may be compared directly. Alternative: attach precision and granularity to every temporal value, and make conversion explicit. A date-only fact must not be silently upgraded to an exact timestamp.

### AG. Information bottlenecks and semantic access

**339. Query-dependent information channels.** Similarity: a fixed compressed representation may discard information needed by a later question. Alternative: preserve source records and construct a query-specific channel that exposes the properties and relations needed for the current operation.

**340. Compression with recoverability declarations.** Similarity: compression may be described only by its size reduction. Alternative: declare which facts, distinctions, and operations remain recoverable, and test those claims before using the compressed form as a substitute.

**341. Semantic address resolution.** Similarity: retrieval may depend on matching the same words. Alternative: resolve references through typed identifiers, aliases, roles, and relation paths, while retaining lexical search as one candidate-generation mechanism.

**342. Information bottleneck by task contract.** Similarity: a compact context may be chosen by generic relevance. Alternative: derive required information from the operations and output contract, then retain every dependency needed to satisfy them. Unneeded details can be omitted without losing task sufficiency.

**343. Distinguish source absence from channel loss.** Similarity: missing information may be interpreted as absent from the source. Alternative: track whether it was absent in the original, omitted by filtering, lost during compression, or unavailable because retrieval failed. These states must produce different conclusions.

### AH. Self-consistency and modular coordination

**344. Shared identity registry with local models.** Similarity: specialist modules may create incompatible identifiers for the same entity. Alternative: use a shared identity registry while allowing each module to maintain its own specialized representation. Identity links require evidence and can remain unresolved.

**345. Module boundary assertions.** Similarity: modules may exchange results without checking assumptions. Alternative: each module declares what it assumes, what it guarantees, and which uncertainty remains. The receiver validates those assertions before using the result.

**346. Disagreement localization.** Similarity: specialist disagreement may be settled by majority vote. Alternative: compare the exact claims, evidence, assumptions, and transformations that differ. Escalate only the disputed dependency rather than averaging incompatible conclusions.

**347. Independent derivation paths.** Similarity: repeated agreement may be mistaken for independent confirmation even when paths share the same source. Alternative: record shared dependencies and measure independence by source and reasoning lineage, not by the number of modules that repeat the claim.

**348. Specialist abstention contracts.** Similarity: every module may be expected to return an answer. Alternative: allow typed abstention with a reason such as missing input, unsupported operation, conflicting evidence, or out-of-scope request. The coordinator must not convert abstention into a positive result.

### AI. Additional candidate architecture combinations

1. **Constraint-grouped perception engine:** identifies entities and groups through shared motion, boundaries, parts, and relational constraints before committing to labels.
2. **Frame-aware spatial reasoner:** combines coordinate transforms, qualitative topology, geometric tolerances, and independently valid map layers.
3. **Inspectable feedback-control reasoner:** selects actions from explicit policies, rechecks preconditions, and replans from observed outcomes.
4. **Partial-order process engine:** represents concurrency, recurrence, interruption, and temporal precision without inventing event order.
5. **Task-contract information engine:** builds query-specific information channels while preserving source records and declaring what compression can recover.
6. **Lineage-aware specialist system:** coordinates local expert representations through shared identity references, explicit contracts, and dependency-aware disagreement resolution.

### AJ. New architecture tests

1. **Occlusion continuity test:** determine whether an entity remains the same across a temporary loss of observation without treating identity as certain.
2. **Part-whole test:** answer component and assembly questions without conflating their properties.
3. **Coordinate-frame test:** reject an invalid spatial calculation when reference frames or units are incompatible.
4. **Qualitative-topology test:** solve containment and adjacency questions without requiring precise coordinates.
5. **Concurrent-events test:** preserve concurrency when evidence does not establish a total event order.
6. **Precondition-change test:** stop or replan when a critical action assumption becomes false.
7. **Reversibility test:** distinguish reversible information gathering from irreversible commitment in candidate selection.
8. **Compression-recovery test:** verify that a compressed representation retains every distinction required by a declared query contract.
9. **Shared-lineage test:** detect when multiple specialists agree only because they depend on the same original source.
10. **Abstention test:** preserve a specialist's explicit inability to answer instead of turning it into an unsupported claim.

### AK. Unknowns to investigate

- What is the smallest useful formalism for representing uncertain object identity, part-whole structure, and relational grouping across different modalities?
- How should a general action policy combine hard constraints, uncertain predictions, reversibility, and changing observations without collapsing them into one score?
- Which dependency and lineage model can measure genuine independence between specialist conclusions?

These remain open research questions, not selected architecture decisions.

## 1N. Ninth deep-ML pass: compositional agents, counterfactuals, and semantic invariance

This pass explores additional inference-time mechanisms and alternative internal architectures. It excludes training procedures, datasets, optimizers, hardware, and deployment.

### AL. Counterfactual and hypothetical reasoning

**349. Explicit possible-world branches.** Similarity: hypothetical alternatives may be blended into the active account of reality. Alternative: create isolated scenario branches with unique identifiers, assumptions, and lifetimes. Facts from a hypothetical branch cannot leak into the observed-state record.

**350. Minimal-change counterfactuals.** Similarity: a counterfactual may alter many details without tracking which changes are necessary. Alternative: declare the intervention and preserve all unaffected premises by default. The system must identify any additional changes required for consistency.

**351. Counterfactual comparison by delta.** Similarity: alternative scenarios may be compared by regenerating two complete descriptions. Alternative: compare their explicit differences, affected dependencies, and resulting outcomes. Keep shared premises represented once.

**352. Nested hypothetical scope.** Similarity: nested assumptions can be confused with facts or with outer hypotheticals. Alternative: give every assumption a scope stack and require conclusions to carry the scopes on which they depend. Closing a branch invalidates its scoped conclusions.

**353. Counterfactual limits from missing mechanisms.** Similarity: a system may predict an alternative outcome from correlation alone. Alternative: require a causal mechanism or mark the counterfactual as underdetermined. State which missing relation prevents a reliable answer.

### AM. Invariance and symmetry

**354. Transformation-invariant identity.** Similarity: identity may be tied to surface form or a fixed representation. Alternative: define which transformations preserve identity for the task, such as rotation, renaming, or harmless formatting changes. Do not assume every transformation is identity-preserving.

**355. Symmetry-aware reasoning.** Similarity: equivalent arrangements may be processed as unrelated cases. Alternative: represent the symmetry operation and reason over equivalence classes when the task permits it. Preserve orientation or ordering whenever those properties matter.

**356. Equivariance contracts.** Similarity: a system may be expected to give the same answer after an input transformation. Alternative: specify whether outputs should remain invariant or transform correspondingly. Test the declared relation between transformed inputs and outputs.

**357. Canonicalization with retained originals.** Similarity: normalization may overwrite distinctions in the original input. Alternative: maintain a canonical form for matching and computation while retaining the original form and a reversible mapping where possible.

**358. Invariant discovery separated from proof.** Similarity: a repeated pattern may be treated as a universal rule. Alternative: store a candidate invariant separately from a verified invariant, including its tested domain, counterexamples, and proof status.

### AN. Multi-step plans and dependency structure

**359. Plan partial-order graph.** Similarity: plans are commonly represented as linear step lists. Alternative: represent prerequisite relations, independent steps, and mutually exclusive steps in a directed acyclic dependency structure. Linearize only when execution requires it.

**360. Goal regression.** Similarity: a planner may search forward from the current state without using the desired outcome's requirements. Alternative: derive the conditions that must hold immediately before the goal, then recursively derive the conditions needed to establish those conditions.

**361. Plan repair by affected dependency.** Similarity: one failed step may cause the entire plan to be discarded. Alternative: identify which later steps depend on the failed result and repair only that portion, preserving independent completed work.

**362. Resource and capability preconditions.** Similarity: an action may be considered valid because its logical preconditions hold. Alternative: include required capabilities, permissions, information, and available resources in its precondition contract. A logically valid action may still be unavailable.

**363. Plan robustness under state variation.** Similarity: a plan may assume one exact future state. Alternative: specify acceptable state ranges and branch conditions. Prefer plans whose required outcomes hold across the supported range, or explicitly identify fragile assumptions.

### AO. Semantic parsing and compositional language

**364. Scope-preserving paraphrase.** Similarity: paraphrases may preserve topic while changing quantifier, negation, or condition scope. Alternative: compare semantic operator structures before accepting a paraphrase as equivalent.

**365. Presupposition records.** Similarity: implied assumptions may be accepted as facts when interpreting a sentence. Alternative: extract presuppositions as separate claims with provenance and status. Do not promote them to observations merely because the sentence relies on them.

**366. Implicature versus asserted content.** Similarity: conversational implications may be merged with literal assertions. Alternative: represent asserted content, conventional implication, and context-dependent implicature as distinct claim types.

**367. Ellipsis reconstruction with alternatives.** Similarity: omitted words may be filled using one guessed interpretation. Alternative: generate candidate reconstructions from dialogue structure and grammatical constraints, then retain ambiguity if candidates lead to different answers.

**368. Compositional quotation and attribution.** Similarity: quoted claims may be mistaken for claims endorsed by the current speaker. Alternative: preserve quotation boundaries, speaker identity, and embedding depth throughout parsing and answer generation.

### AP. Information provenance and evidence structure

**369. Evidence transformation chain.** Similarity: evidence may be stored only as a final extracted claim. Alternative: retain the chain from source segment through extraction, normalization, interpretation, and derived conclusion. Each transformation has its own status and provenance.

**370. Claim granularity alignment.** Similarity: a broad source statement may be used to support a narrower claim without checking scope. Alternative: compare the scope and granularity of evidence with the target claim; flag unsupported specificity.

**371. Source disagreement by dimension.** Similarity: conflicting sources may be ranked globally. Alternative: compare them separately by time, jurisdiction, definition, measurement method, and subject scope. Sources may each be correct within different boundaries.

**372. Evidence freshness as a typed property.** Similarity: recency may be represented as a generic score. Alternative: attach validity intervals and update expectations to claims. A claim can be stable, periodically refreshed, or time-sensitive.

**373. Derived-claim revocation.** Similarity: corrected source material may leave downstream claims in circulation. Alternative: propagate retraction or supersession through the dependency graph and mark affected conclusions as stale until recomputed.

### AQ. Semantic memory and retrieval organization

**374. Memory by retrieval operation.** Similarity: memories may be organized only by topic or embedding proximity. Alternative: index them by the operations they support, such as compare, calculate, explain, locate, sequence, or verify, alongside topic and entity indexes.

**375. Episode-to-rule separation.** Similarity: one experience may be generalized directly into a reusable rule. Alternative: keep episode records distinct from candidate regularities and verified rules. A rule links to the episodes and boundary cases that support it.

**376. Memory interference isolation.** Similarity: similar memories may overwrite or contaminate one another. Alternative: retain separate episodes with explicit identity, time, and context; use similarity only to retrieve candidates, not to merge records automatically.

**377. Retrieval stopping by answer sufficiency.** Similarity: retrieval may stop after a fixed number of matches. Alternative: stop when every required answer component has adequate evidence and all material dependencies are covered, or when a declared search boundary is reached.

**378. Memory conflict as competing versions.** Similarity: a changed fact may overwrite its older version. Alternative: preserve versioned claims with time and source, then resolve which version applies to the query rather than erasing history.

### AR. Additional candidate architecture combinations

1. **Scoped counterfactual engine:** isolated hypothetical branches, minimal interventions, delta-based comparisons, and explicit causal limits.
2. **Invariant-and-symmetry reasoner:** task-declared invariance and equivariance contracts, canonical forms, and retained original representations.
3. **Dependency-graph planner:** partial-order plans, goal regression, local repair, capability preconditions, and robustness checks.
4. **Scope-aware language engine:** explicit representation of presupposition, implicature, ellipsis, quotation, and semantic operator scope.
5. **Provenance-chain evidence engine:** claim-level lineage, granularity checks, dimension-specific source disagreement, and downstream revocation.
6. **Operation-indexed episodic memory:** separates experiences from rules, retrieves by supported operation, and preserves competing versions.

### AS. New architecture tests

1. **Hypothetical isolation test:** ensure facts from a counterfactual branch never enter the observed-state record.
2. **Minimal-intervention test:** change only the declared cause and identify any extra assumptions needed for a counterfactual result.
3. **Symmetry test:** transform an input and verify that the output follows the declared invariant or equivariant relation.
4. **Plan-repair test:** fail one step and preserve completed or independent plan branches.
5. **Quotation-attribution test:** distinguish a quoted assertion from the current speaker's own assertion.
6. **Presupposition test:** identify an implied assumption without silently treating it as established fact.
7. **Evidence-granularity test:** prevent a broad source from being used as proof of an unsupported narrow claim.
8. **Retraction-propagation test:** revise a source claim and mark all dependent conclusions for recomputation.
9. **Episode-generalization test:** prevent one unusual episode from becoming a universal rule without supporting boundary evidence.
10. **Retrieval-sufficiency test:** stop when all required claims are supported, and report the search boundary when they are not.

### AT. Unknowns to investigate

- What is the most compact representation for nested counterfactual scopes that prevents hypothetical assumptions from contaminating factual state?
- How can a planner measure robustness across uncertain future states without hiding important trade-offs in one aggregate score?
- What formal criteria distinguish a genuinely general rule from a pattern that only fits the retrieved episodes?

These remain unresolved research questions, not selected architecture decisions.

## 1O. Tenth deep-ML pass: compositional mathematics, resource-bounded reasoning, and semantic execution

This pass adds further inference-architecture comparisons. It remains limited to model internals and inference-time reasoning; it does not cover training, datasets, optimizers, hardware, or deployment.

### AU. Mathematical objects and proof structure

**379. Expression trees with shared subexpressions.** Similarity: mathematical expressions may be stored as strings or expanded trees. Alternative: represent expressions as typed operator graphs, allowing shared subexpressions without duplicating them. Preserve evaluation order and operator semantics.

**380. Dimensional reasoning as a type system.** Similarity: units may be attached as descriptive labels after calculation. Alternative: make dimensions part of the value type and reject invalid operations before evaluation. Conversions are explicit operations.

**381. Exactness and approximation separation.** Similarity: rounded and exact values may be mixed in one numeric representation. Alternative: distinguish integers, rationals, symbolic values, floating approximations, and intervals. Every conversion declares its precision and loss.

**382. Proof obligations per inference step.** Similarity: a multi-step derivation may be accepted because its final result looks plausible. Alternative: each operation declares the premises and rule that justify it. A result is accepted only when every required obligation is discharged or clearly marked unresolved.

**383. Proof search with counterexample search.** Similarity: reasoning may search only for supporting derivations. Alternative: run bounded attempts to find both a proof and a counterexample. A failed search is not proof of impossibility; report the search boundary.

**384. Definitions as executable contracts.** Similarity: definitions may be stored as prose separate from their use. Alternative: represent a definition with membership conditions, exclusions, and test cases. Use the same contract for classification and explanation, while preserving disputed definitions.

### AV. Resource-bounded reasoning and search control

**385. Cost-aware operation selection.** Similarity: the engine may use the same reasoning procedure regardless of task complexity. Alternative: each operation declares an estimated cost, expected information gain, and failure modes. Select a procedure that fits the task's limits without equating cheapness with correctness.

**386. Anytime answer refinement.** Similarity: a system may wait for a complete solution or return a premature guess. Alternative: maintain a valid best-so-far result with explicit completeness status, improving it as additional reasoning proceeds. Never present an intermediate result as final when required checks remain.

**387. Search frontier diversity.** Similarity: search may keep only the highest-scoring candidates, collapsing onto one interpretation too early. Alternative: preserve candidates that differ structurally, by assumption, or by evidence lineage. Prune duplicates while retaining materially distinct possibilities.

**388. Search-boundary certificates.** Similarity: a search may stop without explaining what was explored. Alternative: record the search space definition, visited candidates, pruning rules, limits reached, and remaining frontier. The system can distinguish exhaustive search within a domain from a partial search.

**389. Adaptive decomposition.** Similarity: a problem may be split into fixed-size subtasks. Alternative: decompose according to dependency structure and uncertainty. Split a subproblem when its internal complexity blocks progress; combine tightly coupled parts when separate treatment loses meaning.

**390. Reasoning dead-end diagnosis.** Similarity: failed reasoning may trigger repetition of the same approach. Alternative: classify failure as missing evidence, invalid assumption, incompatible types, circular dependency, exhausted search, or contradictory constraints. Choose a different operation based on the diagnosis.

### AW. Program-like internal representations

**391. Declarative versus procedural knowledge.** Similarity: facts and procedures may be mixed in one representation. Alternative: separate statements about what holds from instructions about how to compute or act. Link procedures to the declarative conditions under which they are valid.

**392. Typed intermediate representation.** Similarity: modules may exchange free-form text or loosely structured objects. Alternative: use a typed intermediate language for entities, values, constraints, events, and operations. Each translation to or from natural language preserves the typed structure.

**393. Static validation before execution.** Similarity: invalid operation sequences may be discovered only after partial execution. Alternative: check types, required inputs, permissions, scope, and dependency cycles before running the operation graph.

**394. Effect tracking.** Similarity: an operation's changes to state may be implicit. Alternative: declare whether it reads, writes, creates, deletes, or externally affects state. Reject a supposedly pure computation that contains undeclared effects.

**395. Safe fallback semantics.** Similarity: a failed operation may be replaced by an approximate alternative without signaling the change. Alternative: declare acceptable fallback operations and the weaker guarantees they provide. The final result records which path was actually used.

**396. Semantic equivalence checking.** Similarity: two procedures may be treated as equivalent because they return the same result on a few examples. Alternative: compare their contracts and proof conditions, and use bounded examples only as supporting evidence rather than a universal guarantee.

### AX. Causal structure and mechanism reasoning

**397. Mechanism graphs with typed links.** Similarity: causal relations may be stored as generic graph edges. Alternative: distinguish enabling conditions, direct mechanisms, feedback, mediation, inhibition, and correlation. Each relation type has explicit interpretation rules.

**398. Mechanism completeness checklist.** Similarity: a plausible causal story may be accepted with missing intermediate steps. Alternative: represent the expected mechanism stages and mark which are observed, inferred, or missing. Do not fill gaps with invented events.

**399. Multiple sufficient causes.** Similarity: systems may assume one cause must explain an outcome. Alternative: represent alternative sufficient causes and combinations of jointly necessary conditions. Determine which causal structure the evidence supports.

**400. Feedback-loop unrolling.** Similarity: cyclic causal relations may be treated as static mutual influence. Alternative: represent feedback as time-indexed transitions, making clear which state at one point influences a later state.

**401. Confounder and mediator separation.** Similarity: every intermediate variable may be treated as a cause in the same way. Alternative: distinguish common causes, mediators, moderators, and colliders in the causal graph, and state which causal queries are valid under the declared assumptions.

**402. Mechanism portability test.** Similarity: a causal explanation may be transferred to a new setting because the surface pattern is similar. Alternative: identify which mechanism components remain invariant and which background conditions changed before transferring the explanation.

### AY. Perspective, agency, and communication

**403. Knowledge-access boundaries.** Similarity: an agent may be assigned facts that exist in the overall system even when it could not access them. Alternative: track what each speaker or agent observed, was told, inferred, or could access at each time.

**404. Belief revision without history erasure.** Similarity: an agent's current belief may replace its previous belief. Alternative: retain belief versions, evidence received, and the revision reason. Distinguish a belief change from a change in the underlying world.

**405. Intention versus prediction.** Similarity: predicted behavior may be mistaken for intended behavior. Alternative: represent an agent's stated goal, inferred goal, observed action, and predicted next action as separate claims with different evidence status.

**406. Communication channel model.** Similarity: a message may be interpreted as if the recipient received the sender's full intended meaning. Alternative: represent sender intent, encoded message, channel limitations, received content, and recipient interpretation as separate stages.

**407. Misunderstanding localization.** Similarity: a communication failure may be treated as a general lack of knowledge. Alternative: identify whether the mismatch occurred in reference, wording, encoding, access, inference, or expectation. Repair only the failed stage.

**408. Multi-agent commitment coordination.** Similarity: shared plans may be represented as one collective intention. Alternative: record each participant's commitments, dependencies, authority, and acceptance separately. A shared plan is valid only when required commitments are present.

### AZ. Novelty, analogy, and concept transfer

**409. Structural analogy mappings.** Similarity: analogy may rely on shared vocabulary or surface features. Alternative: map entities, relations, and constraints between source and target structures. Score whether the relational mapping is consistent, not merely whether terms resemble each other.

**410. Analogy boundary conditions.** Similarity: a useful analogy may be transferred beyond its valid scope. Alternative: record which structural properties map, which do not, and what target conditions are required. Every transferred conclusion inherits those limits.

**411. Novelty by structural difference.** Similarity: novelty may be estimated from unusual wording or distance in a feature space. Alternative: compare the candidate's relation structure, operation sequence, assumptions, and outcomes against known patterns. A new label for an old structure is not automatically a new idea.

**412. Concept combination with incompatibility checks.** Similarity: combining concepts may simply merge their attributes. Alternative: compose their constraints and relations, detect incompatible requirements, and produce either a valid new structure or a precise conflict report.

**413. Transfer by shared mechanism.** Similarity: knowledge transfer may be based on category membership. Alternative: transfer a procedure only when the target shares the mechanism's required causal and operational conditions. Similar categories alone are insufficient.

**414. Boundary-case generation.** Similarity: concepts may be defined only by typical examples. Alternative: generate nearby cases that challenge the current boundary, then record whether each is included, excluded, or unresolved and why.

### BA. Additional candidate architecture combinations

1. **Proof-obligation mathematics engine:** typed expression graphs, dimensional types, exactness tracking, and per-step proof obligations.
2. **Anytime bounded reasoner:** valid intermediate results, structurally diverse search frontiers, explicit search certificates, and failure diagnosis.
3. **Typed semantic execution engine:** declarative facts, procedural operations, static validation, effect tracking, and declared fallback guarantees.
4. **Mechanism-centered causal reasoner:** typed causal links, time-indexed feedback, multiple sufficient causes, and portability checks.
5. **Perspective-scoped agent model:** time-indexed knowledge access, belief revisions, intention distinctions, and communication-stage diagnosis.
6. **Structural transfer engine:** relational analogy maps, boundary conditions, mechanism-based transfer, and concept-combination validation.

### BB. New architecture tests

1. **Dimensional-type test:** reject a mathematically invalid operation involving incompatible units.
2. **Proof-obligation test:** prevent a result from being accepted when a required inference step has no justification.
3. **Counterexample-search test:** distinguish a failed bounded proof search from a proof that no solution exists.
4. **Anytime-validity test:** ensure every intermediate answer is labeled with its actual completeness and verification status.
5. **Effect-declaration test:** detect an operation that changes state despite declaring itself pure.
6. **Causal-feedback test:** correctly order a feedback loop across successive states rather than treating it as simultaneous circular causation.
7. **Knowledge-boundary test:** prevent an agent from using information it had not observed, received, or inferred at the relevant time.
8. **Communication-stage test:** distinguish sender intent from the message actually received and interpreted.
9. **Analogy-boundary test:** transfer only relations supported by the structural mapping and its boundary conditions.
10. **Concept-combination test:** detect incompatible constraints when two concepts are composed.

### BC. Unknowns to investigate

- Which proof representation can support useful verification while allowing incomplete or defeasible reasoning without pretending every claim is formally proven?
- How should an anytime reasoner decide when a partial result is useful enough to return but not complete enough to present as the final answer?
- What is the best formal test for determining whether a causal mechanism is genuinely portable to a new domain?

These remain open research questions, not selected architecture decisions.

## 1P. Eleventh deep-ML pass: event semantics, distributed cognition, and adaptive representation

This pass explores further alternatives for inference-time model architecture. It focuses on event interpretation, distributed computation, representation adaptation, and decision integrity. Training, datasets, optimizers, hardware, and deployment are excluded.

### BD. Event semantics and state reconstruction

**415. Event-sourced world state.** Similarity: a system may store only the latest known state of an entity. Alternative: store state-changing events as the primary record and reconstruct the state at a requested time by applying the relevant events in order. Keep the reconstructed state traceable to its events.

**416. Event correction versus event deletion.** Similarity: a corrected observation may overwrite the earlier record. Alternative: preserve the original event and append a correction or retraction event with provenance. Historical queries can distinguish what was first reported from what is currently accepted.

**417. Event identity versus event description.** Similarity: two descriptions of one occurrence may be treated as two separate events. Alternative: maintain event identity hypotheses separately from descriptions, with evidence-backed links between reports that may refer to the same occurrence.

**418. Event granularity reconciliation.** Similarity: a broad event and its component events may be stored as unrelated occurrences. Alternative: represent event-part relations and allow one report to describe a whole process while another describes one phase or component.

**419. State reconstruction under incomplete history.** Similarity: the latest available event may be treated as sufficient to determine current state. Alternative: track missing intervals, unknown transitions, and assumptions used during reconstruction. Return a partial state when history does not determine a unique result.

**420. Event causation versus temporal succession.** Similarity: events occurring close together may be linked as cause and effect. Alternative: represent temporal order and causal support as distinct relation types. Temporal succession alone never establishes causation.

### BE. Distributed reasoning and computation topology

**421. Shared blackboard with typed contributions.** Similarity: specialist modules may pass messages directly or exchange unstructured text. Alternative: coordinate through a shared workspace containing typed claims, questions, partial results, and dependency links. Each contribution retains its authoring module and evidence lineage.

**422. Peer-to-peer negotiation.** Similarity: a central controller may decide every disagreement. Alternative: allow modules to exchange structured objections and revisions directly, with a coordinator enforcing deadlines, evidence standards, and unresolved-conflict reporting.

**423. Hierarchical versus flat coordination.** Similarity: one fixed coordination topology may be used for all tasks. Alternative: choose flat collaboration for independent subtasks and hierarchical delegation for tasks with clear dependency layers. The topology is selected from the problem graph.

**424. Local autonomy with global invariants.** Similarity: modules may either be tightly controlled or allowed to act independently without shared constraints. Alternative: let specialists operate locally while enforcing global invariants for identity, provenance, permissions, and state consistency.

**425. Parallel result reconciliation.** Similarity: parallel outputs may be merged by voting or concatenation. Alternative: reconcile outputs by claim identity, dependency overlap, scope, and evidence compatibility. Preserve incompatible results as unresolved alternatives.

**426. Coordination deadlock detection.** Similarity: modules waiting on one another may continue without progress. Alternative: track wait-for dependencies and detect cycles. Resolve deadlocks by identifying the smallest blocked dependency set and requesting a new decomposition or explicit decision.

### BF. Adaptive representation and abstraction control

**427. Representation switching by task phase.** Similarity: one representation may be used from parsing through final answer generation. Alternative: use a sequence of task-specific representations, such as linguistic parse, relational structure, executable operations, and answer plan, with explicit mappings between phases.

**428. Abstraction-level negotiation.** Similarity: a system may commit to either detailed or high-level reasoning too early. Alternative: maintain linked abstraction levels and move between them when a detail changes the conclusion or a high-level rule lacks support.

**429. Detail restoration on demand.** Similarity: a summary may permanently replace the detailed source. Alternative: keep a compact index linked to the original detail and restore only the portions needed to verify a claim or resolve a distinction.

**430. Abstraction mismatch detection.** Similarity: conclusions from different levels may be combined directly. Alternative: mark the abstraction level of every claim and require an explicit mapping or refinement before combining claims at incompatible levels.

**431. Task-relative equivalence classes.** Similarity: two inputs may be treated as equivalent globally because they are interchangeable for one task. Alternative: define equivalence relative to a specific operation and its required properties. Inputs equivalent for classification may not be equivalent for causal explanation.

**432. Abstraction boundary alarms.** Similarity: a model may continue applying a summary rule after exceptions become relevant. Alternative: attach validity conditions and known counterexamples to each abstraction. Trigger detail retrieval when a query approaches the boundary.

### BG. Decisions under uncertainty and changing objectives

**433. Lexicographic decision criteria.** Similarity: hard constraints and soft preferences may be combined into one weighted score. Alternative: compare candidates in ordered priority tiers, such as validity first, safety and authorization next, then goal satisfaction and preference. Lower tiers cannot compensate for failure at a higher tier.

**434. Objective-change detection.** Similarity: a planner may continue optimizing an old goal after the user changes direction. Alternative: represent goal versions and detect explicit replacement, refinement, suspension, or addition. Preserve prior goals as history without treating them as active.

**435. Value-of-information decisions.** Similarity: information gathering may be triggered by uncertainty alone. Alternative: estimate whether a specific observation could change the selected action or answer, and gather it when its expected decision value justifies the cost and risk.

**436. Robust choice across plausible states.** Similarity: a decision may optimize for one most-likely state. Alternative: compare candidate actions across a declared set of plausible states and expose worst-case failures, trade-offs, and assumptions rather than hiding them in one average.

**437. Decision deferral as an explicit action.** Similarity: the system may treat not choosing as failure. Alternative: include defer, ask, gather evidence, and return a partial answer as explicit candidates with conditions for when each is preferable.

**438. Preference uncertainty separation.** Similarity: uncertainty about what the user wants may be mixed with uncertainty about what will happen. Alternative: maintain separate models for outcome uncertainty and preference uncertainty. Ask a preference question only when it materially changes the decision.

### BH. Identity, reference, and continuity across contexts

**439. Entity resolution with competing hypotheses.** Similarity: matching names or descriptions may produce one immediate identity decision. Alternative: preserve multiple candidate identities with supporting and conflicting evidence until a discriminating fact is available.

**440. Context-bounded aliases.** Similarity: an alias may be treated as globally interchangeable with an entity name. Alternative: scope aliases by speaker, domain, time, and context, and resolve them only when those conditions match.

**441. Referential continuity through role changes.** Similarity: an entity may be treated as different when its role changes. Alternative: maintain stable identity while recording role membership as time-scoped relations, unless evidence indicates a genuinely different entity.

**442. Deictic reference frames.** Similarity: words such as here, there, now, and then may be resolved using one global context. Alternative: bind them to the speaker, utterance time, location frame, and conversational viewpoint that supplied them.

**443. Cross-context identity safeguards.** Similarity: a match in one context may be reused in another without checking. Alternative: require context compatibility and evidence before carrying identity links across conversations, domains, or hypothetical scenarios.

**444. Continuity confidence decay.** Similarity: identity assumptions may persist indefinitely after their evidence becomes stale. Alternative: let continuity confidence depend on time, intervening events, and expected persistence, while preserving the original evidence and avoiding automatic identity replacement.

### BI. Additional candidate architecture combinations

1. **Event-reconstruction engine:** event-primary storage, correction histories, event identity hypotheses, partial state reconstruction, and separate causal relations.
2. **Blackboard negotiation architecture:** typed shared workspace, peer objections, adaptive hierarchy, global invariants, and deadlock detection.
3. **Multi-level adaptive reasoner:** linked task-specific representations, abstraction negotiation, detail restoration, and boundary alarms.
4. **Lexicographic decision engine:** ordered decision priorities, objective versioning, value-of-information checks, robust state comparison, and explicit deferral.
5. **Contextual identity engine:** competing entity hypotheses, scoped aliases, role continuity, deictic frames, and cross-context safeguards.
6. **Hybrid distributed event reasoner:** event-sourced state combined with specialist modules that contribute independently traceable interpretations.

### BJ. New architecture tests

1. **Incomplete-event-history test:** return a partial reconstructed state rather than inventing missing transitions.
2. **Event-correction test:** preserve the original report and distinguish it from a later correction.
3. **Temporal-versus-causal test:** avoid inferring causation from event order alone.
4. **Coordination-deadlock test:** detect cyclic waits between specialist modules and identify the blocked dependency set.
5. **Abstraction-mismatch test:** prevent direct composition of claims whose abstraction levels are incompatible.
6. **Task-relative-equivalence test:** verify that equivalence for one operation is not incorrectly reused for another.
7. **Objective-revision test:** stop optimizing a superseded goal while retaining its history.
8. **Value-of-information test:** request an observation only when it can materially change the decision under the declared criteria.
9. **Deictic-reference test:** resolve here, now, and that from the correct speaker and utterance context.
10. **Identity-ambiguity test:** preserve competing entity matches when available evidence cannot distinguish them.

### BK. Unknowns to investigate

- What event identity model can reconcile multiple partial reports without merging distinct occurrences or splitting one occurrence into duplicates?
- How can distributed specialists negotiate revisions while guaranteeing termination and preserving unresolved disagreement?
- What formal measure best identifies when moving to a more detailed representation can change a conclusion?

These remain unresolved research questions, not selected architecture decisions.

## 1Q. Twelfth deep-ML pass: attention alternatives, compositional perception, and knowledge integrity

This pass adds new inference-architecture comparisons, emphasizing how a model can allocate focus, combine perceptual evidence, and preserve the integrity of what it knows. It excludes training, datasets, optimizers, hardware, and deployment.

### BL. Focus and relevance without a single attention map

**445. Query decomposition into independent demands.** Similarity: a query may be represented as one vector or one undifferentiated intent. Alternative: decompose it into distinct information demands, constraints, and requested operations. Retrieve and resolve each demand separately before combining results.

**446. Relevance by expected answer contribution.** Similarity: relevance may be estimated by semantic similarity to the query. Alternative: rank information by whether it can change, support, qualify, or invalidate a required answer component. Topical similarity alone does not establish usefulness.

**447. Competitive evidence routing.** Similarity: all candidate evidence may be passed to the same reasoning stage. Alternative: route each evidence item to the specific claim, operation, or contradiction it can address. Preserve cross-links for evidence that affects multiple claims.

**448. Focus as a temporary query plan.** Similarity: attention weights may be treated as the model's persistent focus. Alternative: build an explicit temporary plan of what to inspect, why, and in what order. Recompute the plan when evidence changes the unresolved demands.

**449. Focus interruption by critical evidence.** Similarity: a system may continue its current retrieval sequence despite discovering a decisive contradiction. Alternative: allow high-impact evidence to interrupt the plan, reopen affected claims, and reprioritize the remaining work.

**450. Relevance saturation and diminishing returns.** Similarity: retrieval may continue collecting near-duplicate evidence. Alternative: estimate marginal contribution and stop retrieving a source family when new items add no material support, qualification, or independent lineage.

### BM. Perceptual composition and cross-modal structure

**451. Shared event anchors across modalities.** Similarity: each modality may form a separate interpretation without a common occurrence reference. Alternative: create candidate event anchors that link visual, auditory, textual, and other observations while retaining each modality's own evidence and timing.

**452. Cross-modal alignment by temporal and relational constraints.** Similarity: modality alignment may rely mainly on embedding similarity. Alternative: align observations through overlapping time intervals, shared participants, spatial relations, and event structure. Keep multiple alignments when the evidence is ambiguous.

**453. Missing-modality reasoning.** Similarity: a system may assume every modality is available or infer missing details from the remaining signal. Alternative: declare which observations are absent and compute only conclusions supported by the available channels. Missing input is not a negative observation.

**454. Modality-specific contradiction preservation.** Similarity: conflicting modality outputs may be averaged into one representation. Alternative: preserve the visual, auditory, textual, or sensor claims separately and locate the exact disagreement before attempting reconciliation.

**455. Cross-modal identity versus co-occurrence.** Similarity: observations that occur together may be assumed to describe the same entity. Alternative: distinguish temporal co-occurrence, shared event membership, and identity. Require identity evidence beyond simultaneous appearance.

**456. Perceptual binding with uncertainty.** Similarity: features may be bound to an object with a single fixed assignment. Alternative: represent candidate feature-to-entity bindings and their evidence, allowing unresolved assignments to remain explicit until a discriminating observation appears.

### BN. Knowledge consistency and update semantics

**457. Claim identity independent of wording.** Similarity: differently phrased claims may be stored as unrelated statements. Alternative: normalize their proposition structure and link equivalent formulations while retaining their original wording and sources.

**458. Contradiction classes.** Similarity: all disagreements may be represented as a generic conflict. Alternative: classify conflicts as logical negation, different time, different scope, different definition, measurement disagreement, perspective difference, or unresolved factual dispute. Each class has a distinct resolution procedure.

**459. Update preconditions for knowledge.** Similarity: new information may replace old information whenever it appears more recent. Alternative: define update rules by claim type, source authority, validity interval, and contradiction status. Recency alone is not sufficient to overwrite a claim.

**460. Knowledge transaction boundaries.** Similarity: a multi-step update may leave a partially changed knowledge state. Alternative: stage related changes as a transaction, validate their dependencies and invariants, then commit them together or retain the prior consistent state.

**461. Derived fact versus stored source fact.** Similarity: conclusions may be written back as if they were direct observations. Alternative: maintain separate source and derivation records, with explicit links and recalculation rules. A derived result never loses its derivation status.

**462. Consistency repair without evidence erasure.** Similarity: a knowledge system may remove one side of a contradiction to restore consistency. Alternative: preserve both claims, isolate the conflict, and apply a declared resolution rule only when adequate evidence or scope distinctions justify it.

### BO. Conceptual structure and abstraction discovery

**463. Concepts as constraint bundles.** Similarity: a concept may be represented by a label and a feature vector. Alternative: define it through a bundle of required, optional, typical, and disqualifying constraints, with links to examples and counterexamples.

**464. Role-based concept identity.** Similarity: concepts may be defined only by intrinsic properties. Alternative: represent a concept's role in a larger system, including inputs, outputs, interactions, and dependencies. Two objects can share properties but serve different roles.

**465. Emergent category proposals.** Similarity: a model may be restricted to predefined categories. Alternative: propose a new category when a recurring relational structure is not adequately explained by existing ones. Keep the category provisional until its boundaries and utility are tested.

**466. Concept overlap without forced exclusivity.** Similarity: classification may require one exclusive label. Alternative: represent multiple valid memberships and the relations among them, such as subtype, role, intersection, or contextual applicability.

**467. Abstraction by preserved operations.** Similarity: abstraction may be based on shared surface attributes. Alternative: group cases when the same operations, constraints, and outcome relations remain valid. Record which operations cease to transfer.

**468. Concept dissolution and splitting.** Similarity: an established category may be retained despite accumulating internal contradictions. Alternative: allow a category to split into more coherent subcategories or dissolve when its defining criteria no longer support useful distinctions, preserving historical links.

### BP. Decision and answer commitment

**469. Answer commitment thresholds by consequence.** Similarity: one confidence threshold may control every answer. Alternative: require stronger evidence for consequential claims or actions than for low-impact explanations, and declare the threshold basis.

**470. Separate answer selection from wording selection.** Similarity: candidate wording may influence which answer the system chooses. Alternative: determine the supported proposition first, then choose wording that faithfully expresses its scope, certainty, and unresolved parts.

**471. Claim-level answer assembly.** Similarity: a response may be generated as one fluent passage. Alternative: assemble it from individually checked claims, each with scope, evidence, and certainty status. Check that the combined response introduces no unsupported implication.

**472. Contradiction-aware response ordering.** Similarity: conflicting information may be presented in arbitrary order. Alternative: order claims by relevance, evidence status, scope, and decision impact, while making unresolved conflicts visible rather than burying them.

**473. Stop conditions for answer generation.** Similarity: generation may continue until a length or token limit. Alternative: stop when all requested components are covered, required qualifications are included, and no unresolved dependency is being silently assumed. A separate length policy can then compress the response.

**474. User-correction targeting.** Similarity: feedback may trigger a broad rewrite of the whole answer or knowledge store. Alternative: identify which claim, interpretation, preference, or scope the correction targets, update that component, and preserve unaffected material.

### BQ. Additional candidate architecture combinations

1. **Query-plan focus engine:** decomposes requests into information demands and routes evidence by expected contribution, with interruption and saturation controls.
2. **Event-anchored multimodal reasoner:** aligns modality-specific observations through time, space, participants, and event structure while preserving uncertain bindings.
3. **Transactional knowledge engine:** maintains proposition identity, conflict classes, update preconditions, and atomic consistency-preserving updates.
4. **Constraint-bundle concept engine:** discovers and revises categories through roles, constraints, overlapping memberships, and preserved operations.
5. **Claim-committed answer engine:** selects propositions before wording, assembles checked claims, and adapts commitment thresholds to consequence.
6. **Evidence-routing relational architecture:** connects retrieval, specialist operations, and answer claims through typed contribution links instead of one global relevance score.

### BR. New architecture tests

1. **Query-decomposition test:** ensure a multi-part question produces independently tracked information demands.
2. **Relevance-contribution test:** rank evidence that changes the answer above merely topical but irrelevant material.
3. **Focus-interruption test:** detect decisive contradictory evidence and reopen affected claims.
4. **Missing-modality test:** avoid inventing observations from a modality that was not supplied.
5. **Cross-modal-identity test:** distinguish two entities appearing together from one entity observed in multiple modalities.
6. **Conflict-classification test:** distinguish temporal, definitional, scope, and genuine factual contradictions.
7. **Knowledge-transaction test:** reject a multi-claim update if it violates a required invariant, without leaving partial changes.
8. **Concept-splitting test:** detect when one category should be divided because its members no longer share the defining constraints.
9. **Claim-assembly test:** ensure the final wording does not imply more than the checked propositions support.
10. **Correction-locality test:** update only the intended claim or interpretation after a user correction.

### BS. Unknowns to investigate

- What is the best formal relevance measure when evidence can support, qualify, invalidate, or change the interpretation of an answer rather than merely match its topic?
- How can cross-modal event anchors remain stable when timing is imprecise and entity identity is uncertain?
- What transaction model can preserve useful partial knowledge while guaranteeing that dependent updates do not leave the knowledge state internally inconsistent?

These remain open research questions, not selected architecture decisions.

## 1R. Thirteenth deep-ML pass: epistemic structure, dialogue state, and adaptive inference

This pass explores additional internal model mechanisms: how an AI represents what an agent knows, repairs misunderstandings, manages concurrent reasoning, detects meaningful change, and handles absence and exceptions. These are inference-architecture proposals, not implementation claims.

### BT. Knowledge, belief, and perspective structure

**475. Agent-indexed knowledge claims.** Similarity: facts may be stored without identifying whose knowledge they describe. Alternative: attach an explicit knower or observer to each epistemic claim, separating what is true from what a particular agent knows, believes, suspects, or has not observed.

**476. Nested belief representations.** Similarity: a model may represent only its own current interpretation. Alternative: support structured claims such as agent A believes that agent B expects proposition P, with explicit nesting depth and uncertainty at each level.

**477. Knowledge versus belief versus assumption.** Similarity: all internally represented propositions may be treated as equally established. Alternative: assign distinct epistemic types: observed, verified, inferred, believed, assumed for a task, hypothetical, and unknown. Operations must respect these types.

**478. Perspective-dependent truth conditions.** Similarity: disagreement may be treated as one person being wrong. Alternative: test whether claims differ because of viewpoint, access, time, role, or definition before classifying them as factual contradictions.

**479. Information-access boundaries.** Similarity: a reasoner may accidentally use information unavailable to the agent being modeled. Alternative: attach access conditions to evidence and enforce them when simulating another agent's beliefs, choices, or statements.

**480. Belief revision by explanatory impact.** Similarity: new evidence may update beliefs only by recency or similarity. Alternative: identify which beliefs depend on the new evidence, revise those dependencies, and preserve unrelated beliefs. Keep the previous belief state available for comparison.

### BU. Dialogue state and cooperative repair

**481. Dialogue acts as typed operations.** Similarity: utterances may be processed only as text with semantic content. Alternative: identify whether a turn asks, answers, corrects, rejects, clarifies, proposes, commits, or changes topic, and apply the corresponding state operation.

**482. Shared-reference negotiation.** Similarity: ambiguous pronouns and names may be resolved by choosing the most likely referent once. Alternative: maintain candidate referents and use dialogue context or a targeted clarification to establish which object both participants mean.

**483. Repair at the smallest failed unit.** Similarity: a misunderstanding may cause the entire conversation interpretation to be rebuilt. Alternative: localize the failure to a word sense, entity, relation, time, constraint, or intention, then repair only that component and its dependents.

**484. Clarification value estimation.** Similarity: a system may ask for clarification whenever uncertainty exists, or never ask. Alternative: estimate whether the answer could materially change the next operation or outcome. Ask only when the expected benefit exceeds the interruption cost.

**485. Conversation commitments and obligations.** Similarity: dialogue history may be treated as a transcript rather than a state of commitments. Alternative: represent promises, accepted tasks, pending questions, rejected proposals, and completion conditions as explicit records with owners and status.

**486. Topic continuity versus topic return.** Similarity: returning to a prior topic may be confused with continuing the current one. Alternative: maintain linked topic threads with their own unresolved questions and state, allowing explicit resumption without merging unrelated context.

### BV. Concurrent inference and shared reasoning

**487. Independent task workspaces.** Similarity: multiple reasoning tasks may share one mutable context. Alternative: give each task a bounded workspace with explicit inputs, outputs, assumptions, and dependencies, reducing accidental cross-contamination.

**488. Shared facts with isolated hypotheses.** Similarity: concurrent tasks may duplicate all information or share every intermediate conclusion. Alternative: share verified source facts while keeping provisional hypotheses task-local until a declared merge condition is met.

**489. Dependency-aware scheduling of reasoning operations.** Similarity: internal operations may run in a fixed sequence or compete for attention without dependency awareness. Alternative: represent operations as a dependency graph and prioritize those that unlock the largest number of blocked downstream steps.

**490. Result merging with provenance.** Similarity: independent reasoning outputs may be combined by voting or concatenation. Alternative: merge claim-level results while preserving each derivation, assumptions, scope, and disagreement. Do not treat repeated copies of one source as independent agreement.

**491. Cancellation and invalidation propagation.** Similarity: when a premise is withdrawn, downstream conclusions may remain active. Alternative: propagate invalidation through the dependency graph, mark affected results stale, and recompute only the necessary branches.

**492. Shared intermediate result contracts.** Similarity: one reasoning component may pass informal text to another. Alternative: define typed result contracts containing the proposition, scope, evidence, uncertainty, dependencies, and permitted uses. Reject malformed or incompatible results.

### BW. Change, anomaly, and exception semantics

**493. Change-point hypotheses.** Similarity: a sequence of observations may be summarized by an average or latest value. Alternative: detect candidate boundaries where the underlying process appears to change, and represent competing explanations for the transition.

**494. Persistent change versus temporary deviation.** Similarity: any unusual observation may be treated as a new normal state. Alternative: distinguish isolated deviation, recurring cycle, temporary regime, and persistent transition using duration, recurrence, and contextual evidence.

**495. Expected absence versus unobserved absence.** Similarity: missing information may be interpreted as evidence that something does not exist. Alternative: distinguish explicitly observed absence, expected-but-unobserved information, unavailable measurement, and information never checked.

**496. Negative evidence with detection conditions.** Similarity: failure to find evidence may automatically count against a claim. Alternative: model whether the search method would likely have detected the evidence if the claim were true. Negative evidence is meaningful only relative to detection capability.

**497. Exception scope and inheritance.** Similarity: exceptions may be stored as isolated corrections or applied too broadly. Alternative: bind each exception to the exact rule, entities, conditions, and validity interval it overrides, with explicit precedence and inheritance behavior.

**498. Rare-case protection.** Similarity: unusual cases may be discarded as noise because they differ from common patterns. Alternative: retain rare cases when they expose a boundary condition, safety-relevant exception, or distinct causal mechanism. Frequency alone does not determine importance.

### BX. Adaptive inference control and introspection

**499. Operation selection by failure signature.** Similarity: the same reasoning procedure may be reused regardless of how a prior attempt failed. Alternative: classify failure as missing evidence, invalid premise, wrong representation, conflicting constraints, faulty operation, or unresolved ambiguity, then select a targeted recovery operation.

**500. Representation adequacy checks.** Similarity: the current internal representation may be assumed suitable for every task. Alternative: test whether it can express the required distinctions, relations, uncertainty, and transformations. If not, convert to a more suitable representation while preserving links to the original.

**501. Inference trace as an inspectable dependency object.** Similarity: an explanation may be generated after the answer without reflecting the actual reasoning. Alternative: maintain a structured record of operations, inputs, outputs, and dependencies during inference, then derive explanations from that record.

**502. Localized confidence rather than global confidence.** Similarity: one confidence value may be attached to an entire answer. Alternative: estimate uncertainty separately for interpretation, evidence, individual claims, transformations, and final implications. Avoid allowing a strong component to conceal a weak one.

**503. Recovery without silent premise invention.** Similarity: a stalled reasoner may fill missing information with a plausible assumption. Alternative: attempt alternate operations, request missing information, or return a bounded partial result. Any assumption must be explicit and removable.

**504. Inference-policy switching with preserved state.** Similarity: a model may be locked into one reasoning style for a whole task. Alternative: switch between symbolic, relational, causal, spatial, temporal, or approximate operations when task requirements change, preserving shared evidence and recording each representation conversion.

### BY. Additional candidate architecture combinations

1. **Epistemic-perspective engine:** represents agent-indexed knowledge, nested beliefs, information-access boundaries, and belief revision with dependency tracking.
2. **Dialogue-state machine with semantic repair:** treats turns as typed state operations, maintains shared references and commitments, and repairs the smallest failed interpretation unit.
3. **Concurrent workspace reasoner:** isolates task hypotheses, shares verified facts, schedules operations by dependencies, and merges results with provenance.
4. **Change-and-exception model:** represents change points, temporary regimes, observed absence, detection limits, and scoped rule exceptions.
5. **Inspectable adaptive reasoner:** selects recovery operations from failure signatures, checks representation adequacy, and records inference dependencies as they occur.
6. **Typed multi-strategy inference mesh:** switches among specialized reasoning operations while preserving evidence, uncertainty, scope, and conversion history.

### BZ. New architecture tests

1. **Nested-belief test:** distinguish what the system knows from what one agent believes another agent knows.
2. **Access-boundary test:** prevent a simulated agent from using evidence that was unavailable to that agent.
3. **Dialogue-repair test:** correct an ambiguous referent without unnecessarily rewriting unrelated conversation state.
4. **Clarification-value test:** ask a question when its answer changes the decision, and avoid interruption when it does not.
5. **Concurrent-isolation test:** ensure provisional hypotheses in one task do not leak into another task's conclusions.
6. **Invalidation-propagation test:** withdraw a premise and identify every dependent conclusion that must be reconsidered.
7. **Negative-evidence test:** distinguish a meaningful failed search from a search method incapable of detecting the target.
8. **Exception-scope test:** apply an exception only to the rule, entity, condition, and interval it actually governs.
9. **Failure-recovery test:** choose a different operation after a representation or premise failure rather than repeating the same failed procedure.
10. **Trace-faithfulness test:** verify that an explanation is supported by the actual recorded inference dependencies.

### CA. Unknowns to investigate

- How should nested beliefs be bounded so that an AI can model other agents' perspectives without uncontrolled recursive expansion?
- What is the most reliable way to estimate whether missing evidence is genuinely negative evidence, given an imperfect detection process?
- How can concurrent reasoning share useful intermediate results without allowing correlated assumptions or shared errors to masquerade as independent confirmation?

These remain open research questions, not selected architecture decisions.

## 1S. Fourteenth deep-ML pass: semantic execution, causal discovery, and compositional control

This pass examines how an inference system can turn meaning into well-scoped operations, discover when its causal model is incomplete, and coordinate complex reasoning without collapsing distinct structures into one representation.

### CB. Semantic execution and query compilation

**505. Meaning-to-operation compilation.** Similarity: language understanding may end with a semantic representation that another component must interpret informally. Alternative: compile the interpreted request into typed operations with explicit inputs, outputs, constraints, and completion conditions. Preserve a link to the original utterance.

**506. Compile-time scope checking.** Similarity: scope errors may be discovered only after an answer is produced. Alternative: check quantifier scope, negation, temporal scope, entity scope, and conditional scope before executing the reasoning plan. Reject or branch on interpretations that remain ambiguous.

**507. Type-directed operation selection.** Similarity: operations may be selected mainly by textual similarity. Alternative: select them using the types of the objects and relations involved. An operation requiring an interval should not silently accept a point in time.

**508. Semantic preconditions and postconditions.** Similarity: a reasoning operation may be considered successful when it returns an output. Alternative: specify what must be true before it runs and what must be true of its result. Validate both conditions and retain failure details.

**509. Compositional execution with intermediate contracts.** Similarity: multi-step reasoning may pass loosely formatted intermediate text between steps. Alternative: each operation emits a typed result contract that the next operation must accept, including scope, assumptions, evidence, and unresolved fields.

**510. Meaning-preserving execution plans.** Similarity: a plan may optimize operation order while accidentally changing the meaning of the request. Alternative: attach semantic invariants to the plan and verify that every transformation preserves the requested entities, constraints, and intended outcome.

### CC. Causal discovery and model incompleteness

**511. Competing causal graph hypotheses.** Similarity: a reasoner may settle on one causal graph after finding a plausible explanation. Alternative: maintain several candidate causal structures when the observations do not uniquely identify one, and track which evidence distinguishes them.

**512. Confounding as an explicit unknown relation.** Similarity: observed association may be treated as a direct causal link. Alternative: represent possible common causes and selection effects as unresolved structural alternatives. Do not infer a direct edge solely from correlation.

**513. Intervention selection by discrimination.** Similarity: an AI may choose an experiment because it is easy or likely to produce a result. Alternative: choose a hypothetical or permitted intervention by how strongly its possible outcomes separate competing causal models.

**514. Mechanism continuity across contexts.** Similarity: a causal rule may be transferred to a new context because surface features match. Alternative: test whether the mechanism's enabling conditions and structural dependencies remain present before reusing the causal rule.

**515. Causal explanation with missing links.** Similarity: an explanation may be presented as complete despite gaps between cause and outcome. Alternative: represent each intermediate mechanism step and mark unsupported links explicitly. A plausible chain is not a verified chain.

**516. Causal model revision after failed prediction.** Similarity: a failed prediction may be patched with a local exception. Alternative: compare the failure against the model's assumptions, omitted variables, mechanism structure, and context conditions. Revise the smallest causal structure that explains the failure.

### CD. Compositional mathematics and mixed symbolic meaning

**517. Expression trees with semantic annotations.** Similarity: mathematical expressions may be treated as token sequences or untyped syntax trees. Alternative: attach units, domains, variable roles, constraints, and interpretation to each node so that mathematically invalid combinations can be detected.

**518. Natural-language and symbolic co-reference.** Similarity: a phrase such as "that amount" may be resolved separately from a nearby formula. Alternative: bind language references and symbolic variables to the same typed object, preserving identity across prose and equations.

**519. Dimensional reasoning as a first-class operation.** Similarity: units may be checked as a final formatting step. Alternative: propagate dimensions through operations and reject equations whose dimensions do not match, unless an explicit conversion is applied.

**520. Exactness and approximation boundaries.** Similarity: approximate and exact values may be mixed without marking the transition. Alternative: track exact values, bounds, estimates, and rounded displays as distinct semantic types, with explicit conversion operations.

**521. Proof obligations for transformations.** Similarity: algebraic or logical rewrites may be accepted because they look equivalent. Alternative: each transformation carries preconditions and a proof obligation, including domain restrictions and exceptional cases.

**522. Symbolic result interpretation.** Similarity: a computed expression may be returned without explaining what its variables and conditions mean. Alternative: bind every result to the original question's entities, units, scope, and assumptions before generating a natural-language conclusion.

### CE. Dynamic schemas and evolving knowledge structures

**523. Versioned concept schemas.** Similarity: a concept's properties may be overwritten when its definition changes. Alternative: version schemas and preserve the conditions under which each version applies, allowing old claims to remain interpretable.

**524. Schema migration as a semantic mapping.** Similarity: changing a data structure may be treated as renaming fields. Alternative: define mappings between old and new concepts, including split, merge, narrowing, broadening, and non-equivalent transformations.

**525. Backward compatibility of knowledge.** Similarity: new definitions may silently change the meaning of old records. Alternative: retain the original interpretation or explicitly migrate it with a recorded semantic transformation. Unmigrated records remain attached to their prior schema.

**526. Ontology disagreement without forced merge.** Similarity: two knowledge systems may be combined by mapping similarly named concepts together. Alternative: preserve distinct ontologies and record exact correspondences, partial overlaps, incompatible assumptions, and unresolved mappings.

**527. Context-dependent schema selection.** Similarity: one global concept definition may be applied across every domain. Alternative: select a schema by task, domain, jurisdiction, or time, and make the selection visible in the reasoning state.

**528. Concept lifecycle and deprecation.** Similarity: obsolete concepts may remain active or be deleted entirely. Alternative: mark concepts as active, deprecated, superseded, split, or retired, preserving references and rules for interpreting historical uses.

### CF. Adversarial ambiguity and evidence discrimination

**529. Near-match retrieval rejection.** Similarity: a highly similar record may be accepted as the requested entity or fact. Alternative: require identity-critical attributes to match and distinguish candidate similarity from verified identity.

**530. Decoy evidence detection.** Similarity: irrelevant but persuasive details may influence a conclusion. Alternative: test whether each evidence item actually bears on the claim and whether its apparent relevance depends on an unsupported intermediate assumption.

**531. Source lineage independence.** Similarity: repeated reports may be counted as independent confirmation. Alternative: trace quotation, copying, shared databases, and common origin so that one underlying source is not mistaken for many independent sources.

**532. Claim-specific source competence.** Similarity: a source may receive one global reliability score. Alternative: assess competence for the particular claim type, time period, method, and context. A source can be strong for one question and weak for another.

**533. Adversarial framing invariance.** Similarity: a conclusion may change when the same evidence is framed with emotionally or rhetorically different wording. Alternative: separate proposition content from persuasive framing and test whether the evidence-supported result remains stable.

**534. Ambiguity-preserving retrieval.** Similarity: retrieval may collapse several plausible meanings into the top-ranked result. Alternative: retain distinct interpretation branches when the query could refer to different entities, relations, or senses, and resolve them using discriminating evidence.

### CG. Multi-objective reasoning and compositional control

**535. Pareto representation of competing goals.** Similarity: multiple objectives may be combined into one weighted score. Alternative: preserve non-dominated alternatives when no justified trade-off weights exist, and expose which objectives each option improves or sacrifices.

**536. Constraint priority separate from preference.** Similarity: hard requirements and soft preferences may be blended into one ranking. Alternative: represent feasibility constraints separately from preferences. An option that violates a mandatory constraint cannot win through high scores elsewhere.

**537. Goal decomposition with shared subgoals.** Similarity: each goal may be planned independently, duplicating work or creating conflicts. Alternative: identify reusable subgoals and shared dependencies while retaining the distinct success conditions of each parent goal.

**538. Conflict localization between plans.** Similarity: incompatible plans may be discarded as a whole. Alternative: locate the smallest conflicting actions, resources, assumptions, or timing constraints, then search for a compatible recombination.

**539. Reversible versus irreversible decision branches.** Similarity: all actions may be treated as equivalent plan steps. Alternative: mark actions by reversibility and consequence, prefer reversible information-gathering steps when uncertainty is high, and require stronger authorization for irreversible transitions.

**540. Goal completion with residual obligations.** Similarity: a task may be marked complete when its primary output exists. Alternative: track side conditions, promised follow-ups, unresolved risks, and required confirmations. Completion is a structured state, not a single success flag.

### CH. Additional candidate architecture combinations

1. **Typed semantic execution engine:** compiles interpreted requests into operations with scope checks, semantic invariants, and precondition/postcondition validation.
2. **Multi-hypothesis causal reasoner:** retains competing causal structures, selects discriminating interventions, and revises mechanisms when predictions fail.
3. **Annotated symbolic-language engine:** binds natural language and mathematical symbols to shared typed objects, with units, exactness, and proof obligations.
4. **Versioned ontology reasoner:** evolves concepts through explicit schema mappings, preserves historical meanings, and supports context-dependent ontologies.
5. **Adversarial evidence discriminator:** detects near-match identities, decoy evidence, copied-source dependence, and framing-sensitive conclusions.
6. **Constraint-first multi-goal planner:** preserves Pareto alternatives, separates mandatory constraints from preferences, and tracks reversibility and residual obligations.

### CI. New architecture tests

1. **Semantic-compilation test:** verify that a natural-language request becomes typed operations without losing its scope or constraints.
2. **Precondition test:** reject an operation when its required input types or assumptions are not satisfied.
3. **Causal-identifiability test:** preserve multiple causal explanations when the available observations cannot distinguish them.
4. **Mechanism-transfer test:** prevent a causal rule from transferring to a context where its enabling conditions are absent.
5. **Mixed-symbol binding test:** ensure prose references and formula variables resolve to the same underlying entities.
6. **Schema-migration test:** change a concept definition without silently changing the meaning of historical records.
7. **Source-lineage test:** identify several reports that derive from one original source and avoid counting them as independent confirmation.
8. **Framing-invariance test:** present equivalent evidence in different rhetorical forms and check that the supported conclusion remains stable.
9. **Pareto-planning test:** preserve non-dominated plans when no justified objective weighting exists.
10. **Residual-obligation test:** prevent a task from being marked complete while required follow-ups or conditions remain unresolved.

### CJ. Unknowns to investigate

- What internal representation best supports compilation from ambiguous language into typed executable reasoning while retaining the original intent?
- How can an inference system determine when causal structure is identifiable from observations and when multiple models must remain open?
- How should a model compare multi-objective plans when the user has not supplied defensible trade-off weights?

These remain open research questions, not selected architecture decisions.

## 1T. Fifteenth deep-ML pass: self-models, semantic invariants, and interactive world reasoning

This pass investigates how an AI can represent its own capabilities and limitations, preserve meaning through transformations, reason about physical and social interaction, and manage uncertainty about the world it is currently observing.

### CK. Self-model and capability boundaries

**541. Capability claims grounded in operation records.** Similarity: a system may describe its abilities using static labels or past successes. Alternative: represent capabilities as supported operation types with known preconditions, tested boundaries, and recorded failure modes. Do not infer a capability from a name alone.

**542. Self-knowledge separated from world knowledge.** Similarity: claims about the model itself may be stored alongside external facts without distinction. Alternative: maintain a typed self-model for available operations, current context, access limits, and known uncertainty, separate from claims about the external world.

**543. Capability uncertainty as a first-class state.** Similarity: a system may classify a task as supported or unsupported. Alternative: represent capability as demonstrated, conditionally supported, untested, or unsupported, and choose a safe probe when the distinction matters.

**544. Introspection limits and observability.** Similarity: an AI may assume it can accurately report every internal cause of its output. Alternative: distinguish directly inspectable state, recorded operation traces, inferred internal causes, and inaccessible mechanisms. Explanations must not exceed observability.

**545. Self-model update from counterexamples.** Similarity: one failure may be treated as a local task error. Alternative: test whether the failure reveals a broader capability boundary, update the relevant self-model entry, and preserve the conditions under which earlier successes remain valid.

**546. Capability composition.** Similarity: two individually supported operations may be assumed to compose successfully. Alternative: represent compatibility constraints between operations and verify that their combined inputs, outputs, assumptions, and error behavior are valid.

### CL. Semantic invariants and transformation integrity

**547. Identity-preserving transformations.** Similarity: converting between representations may be judged by approximate similarity. Alternative: specify which identities, relations, constraints, and distinctions must remain unchanged, then verify them after conversion.

**548. Invariant sets selected by task.** Similarity: one fixed set of consistency checks may be applied to every representation. Alternative: select invariants according to the task's required semantics, such as entity identity, units, ordering, causality, scope, or provenance.

**549. Loss-aware transformation records.** Similarity: information lost during conversion may be invisible to later reasoning. Alternative: record which distinctions were preserved, approximated, merged, or discarded, and prevent downstream operations from relying on discarded details.

**550. Round-trip semantic comparison.** Similarity: a representation conversion may be accepted because the output looks plausible. Alternative: convert the result back to the original representation and compare task-relevant meaning, not just surface form. A failed round trip marks the conversion as lossy or invalid for that task.

**551. Constraint-preserving compression.** Similarity: compression may preserve the general topic while losing rare but decisive constraints. Alternative: protect task-critical relations, exceptions, and boundary conditions as invariants, and validate them after compression and retrieval.

**552. Semantic drift detection across revisions.** Similarity: updated descriptions may be treated as equivalent because their labels remain unchanged. Alternative: compare definitions, dependencies, and permitted operations across versions, flagging changes in meaning even when names remain constant.

### CM. Interactive world models and action consequences

**553. Action affordances as conditional relations.** Similarity: objects may be represented by static properties alone. Alternative: represent possible actions as relations among an agent, an object, and environmental conditions, including what must be true for the action to be possible.

**554. Affordance versus permission.** Similarity: an action that is physically possible may be treated as allowed. Alternative: separate physical capability, practical feasibility, authority, consent, and policy permission. No one category implies another.

**555. Action-effect prediction with uncertainty.** Similarity: an action model may return one expected outcome. Alternative: represent a distribution or set of plausible outcomes, their preconditions, and the observations that would distinguish them.

**556. Observation-action alignment.** Similarity: observations before and after an action may be stored as unrelated snapshots. Alternative: link them through an action episode containing the intended change, observed transition, unexpected side effects, and unresolved causal attribution.

**557. Failed action as world-model evidence.** Similarity: an unsuccessful action may be treated only as an execution failure. Alternative: distinguish execution failure from an incorrect affordance, hidden precondition, changed environment, or mistaken object identity, and update the corresponding model component.

**558. Counterfactual action safety.** Similarity: action choice may consider only the most likely outcome. Alternative: evaluate plausible adverse outcomes, reversibility, affected parties, and uncertainty before committing to actions with significant consequences.

### CN. Social interaction and communicative intent

**559. Intent separated from literal content.** Similarity: utterances may be interpreted only by their literal proposition. Alternative: represent literal content, communicative act, implied request, and conversational context as separate linked interpretations.

**560. Intent hypotheses with evidence.** Similarity: a model may select one presumed intention from tone or wording. Alternative: retain competing intent hypotheses and their supporting cues, avoiding unsupported claims about a person's private mental state.

**561. Social role as contextual constraint.** Similarity: a role label may be treated as a complete description of a person's authority or obligations. Alternative: represent role-specific permissions, responsibilities, relationships, and context, including uncertainty about which rules apply.

**562. Consent as scoped and revocable state.** Similarity: consent may be treated as a permanent property or inferred from silence. Alternative: represent consent for a particular action, purpose, context, and time, with explicit status and revocation. Absence of refusal is not consent.

**563. Communication repair without intent escalation.** Similarity: an ambiguous statement may be interpreted as hostile, deceptive, or deliberate. Alternative: first test ordinary explanations such as missing context, ambiguity, error, or differing definitions, and ask for clarification when intent materially affects the response.

**564. Shared understanding verification.** Similarity: a system may assume mutual understanding after producing an explanation. Alternative: check whether the other participant's response or paraphrase demonstrates the required shared reference, constraint, or commitment.

### CO. Temporal world state and persistence

**565. State persistence with explicit validity.** Similarity: an observed property may be assumed to remain true indefinitely. Alternative: attach validity conditions and expected persistence to state claims, and require re-observation when the environment may have changed.

**566. State transition versus state report.** Similarity: a report that something is true may be treated as evidence of how it became true. Alternative: distinguish observations of state from records of transitions, preserving uncertainty about the cause of a change.

**567. Event identity across repeated observations.** Similarity: repeated descriptions may be treated as separate events or merged into one. Alternative: maintain event-identity hypotheses based on participants, time, location, causal continuity, and distinguishing attributes.

**568. Delayed effects and latent transitions.** Similarity: effects may be expected immediately after their causes. Alternative: represent delayed consequences, intermediate hidden states, and time-dependent mechanisms, without assuming that temporal proximity proves causation.

**569. Persistence interruption detection.** Similarity: a previously stable fact may remain active after its supporting conditions cease. Alternative: track invalidation triggers such as expiration, replacement, movement, role change, or a contradictory observation.

**570. Temporal granularity selection.** Similarity: all events may be represented at one fixed time resolution. Alternative: choose granularity according to the question, preserving fine detail where ordering matters and using broader intervals where exact timing is irrelevant.

### CP. Additional candidate architecture combinations

1. **Evidence-grounded self-model engine:** tracks demonstrated capabilities, operation compatibility, observability, and capability boundaries.
2. **Semantic-invariant transformation engine:** validates identity, constraints, provenance, and task-specific meaning through representation changes and compression.
3. **Interactive affordance reasoner:** models actions as conditional relations and separates physical possibility from authority, consent, and permission.
4. **Intent-and-dialogue model:** keeps literal content separate from communicative intent, maintains uncertainty, and verifies shared understanding.
5. **Persistent temporal world model:** tracks state validity, event identity, delayed effects, and invalidation triggers.
6. **Unified action-and-observation reasoner:** links world-state hypotheses, action predictions, observed outcomes, and localized model revision.

### CQ. New architecture tests

1. **Capability-boundary test:** distinguish demonstrated support from untested or unsupported operations.
2. **Introspection-honesty test:** ensure explanations distinguish recorded operations from inferred or inaccessible internal causes.
3. **Transformation-invariant test:** convert a representation and verify that required identities and relations survive.
4. **Loss-awareness test:** ensure downstream reasoning cannot rely on distinctions discarded by a prior conversion.
5. **Affordance-permission test:** distinguish what an agent can physically do from what it is authorized or permitted to do.
6. **Action-outcome test:** preserve multiple plausible consequences when an action's effects are uncertain.
7. **Consent-scope test:** prevent consent for one purpose or context from being generalized to another.
8. **Temporal-persistence test:** invalidate a state claim when its supporting conditions expire or change.
9. **Event-identity test:** distinguish repeated observations of one continuing event from separate similar events.
10. **Shared-understanding test:** verify that a participant has the intended reference or constraint rather than assuming that an explanation was understood.

### CR. Unknowns to investigate

- How can a self-model remain useful and accurate when many internal mechanisms are only partially observable?
- Which semantic invariants should be mandatory across all transformations, and which must be selected dynamically for each task?
- How should an interactive world model combine uncertain action effects, delayed consequences, and changing environmental conditions without inventing causal certainty?

These remain open research questions, not selected architecture decisions.

## 1U. Sixteenth deep-ML pass: compositional memory, semantic search, and robust inference

This pass focuses on how an AI can retrieve the right knowledge, distinguish absence from failure, preserve the structure of complex explanations, and reason reliably when information is incomplete or changes over time.

### CS. Memory organization and retrieval semantics

**571. Memory by proposition and dependency.** Similarity: memory may be stored as documents, chunks, or isolated facts. Alternative: represent each remembered proposition with its supporting evidence, dependencies, scope, and links to related propositions, while retaining source documents as originals.

**572. Retrieval by required operation.** Similarity: memory retrieval may rank passages by semantic similarity alone. Alternative: identify the operation needed to answer the query and retrieve records that provide its required inputs, constraints, or proof obligations.

**573. Memory address independent of wording.** Similarity: a remembered fact may be difficult to retrieve when the user's wording changes. Alternative: assign stable semantic addresses based on entities, relations, time, scope, and proposition identity, with multiple language expressions linked to the same address.

**574. Retrieval completeness certificates.** Similarity: a system may return the first plausible set of records without knowing what is missing. Alternative: maintain a list of required evidence slots and mark each as satisfied, unavailable, conflicting, or not searched. Report completeness relative to the query plan.

**575. Retrieval negative-result semantics.** Similarity: an empty search result may be treated as proof that no relevant record exists. Alternative: distinguish no match in the searched index, inaccessible source, unsupported query form, incomplete search, and evidence that the proposition is false.

**576. Memory consolidation by semantic equivalence.** Similarity: repeated statements may be merged because their wording is similar. Alternative: consolidate only when proposition identity, scope, time, and conditions are equivalent. Keep statements separate when one is broader, weaker, or context-specific.

### CT. Explanations and compositional argument structure

**577. Argument graphs instead of answer paragraphs.** Similarity: an explanation may be represented as a sequence of sentences. Alternative: represent claims, premises, inferences, objections, qualifications, and conclusions as a typed argument graph, then render it into prose.

**578. Premise role and necessity.** Similarity: all supporting facts may be presented as if they contribute equally. Alternative: distinguish necessary premises, sufficient evidence, background assumptions, examples, and optional context. Show which conclusion fails if a premise is removed.

**579. Minimal sufficient explanation.** Similarity: explanations may be made longer by adding every retrieved detail. Alternative: find the smallest evidence-backed argument that answers the question while retaining necessary qualifications and decisive counterevidence.

**580. Alternative proof paths.** Similarity: one derivation may be treated as the only justification for a conclusion. Alternative: preserve independent derivation paths and identify whether they rely on distinct premises or share a common dependency.

**581. Explanation counterexample search.** Similarity: a coherent explanation may be accepted after checking only its supporting examples. Alternative: actively search for cases that violate its premises, mechanism, or conclusion, and revise its scope when counterexamples survive.

**582. Explanation granularity by audience task.** Similarity: one fixed explanation depth may be used for every request. Alternative: represent the argument once in structured form and render different levels of detail without changing its claims or certainty.

### CU. Uncertainty propagation and calibrated composition

**583. Uncertainty propagation through dependencies.** Similarity: confidence may be assigned independently to each intermediate result. Alternative: propagate uncertainty through the dependency graph, accounting for shared premises and correlated errors instead of treating every step as independent.

**584. Confidence decomposition by failure source.** Similarity: one probability may summarize all uncertainty. Alternative: distinguish uncertainty from ambiguous input, missing evidence, noisy observation, model mismatch, and uncertain inference rules.

**585. Robust conclusion under plausible alternatives.** Similarity: the system may select one best interpretation and reason only from it. Alternative: test whether the conclusion remains valid across all plausible interpretations. If it does, answer robustly; otherwise expose the dependency on interpretation.

**586. Sensitivity of conclusions to assumptions.** Similarity: assumptions may be listed without showing their influence. Alternative: vary one assumption at a time and record which conclusions change, identifying fragile claims and decisive assumptions.

**587. Uncertainty bounds for derived quantities.** Similarity: a derived value may be reported as a precise point estimate. Alternative: propagate input bounds and approximation errors to produce an interval or set of possible results, retaining exactness where possible.

**588. Abstention by unresolved dependency.** Similarity: a system may abstain only when its overall confidence is low. Alternative: identify whether a required conclusion depends on a specific unresolved premise, missing field, or invalid operation, and abstain only from the affected claim while answering independent parts.

### CV. Change-aware knowledge and temporal validity

**589. Bitemporal knowledge records.** Similarity: a fact may have only one timestamp. Alternative: separately record when the fact was valid in the modeled world and when the system learned or recorded it, allowing late reports and historical corrections to be represented accurately.

**590. Retroactive correction without historical erasure.** Similarity: corrected information may overwrite the earlier record. Alternative: append a correction with its effective interval, reason, and affected conclusions, preserving what was previously known and when.

**591. Temporal conflict resolution.** Similarity: different values for a property may be treated as contradictions. Alternative: compare their validity intervals, measurement times, and reference periods before declaring conflict. Overlapping incompatible claims remain explicit disputes.

**592. Knowledge freshness by volatility.** Similarity: all stored facts may expire according to one global age rule. Alternative: estimate freshness requirements by fact type and change process. Stable definitions and rapidly changing states should have different revalidation policies.

**593. Temporal query snapshots.** Similarity: a question about the past may be answered using the current knowledge state. Alternative: reconstruct the knowledge state appropriate to the requested time, distinguishing what was true then from what the system learned later.

**594. Eventual consistency with visible pending updates.** Similarity: distributed or concurrent knowledge changes may appear as one immediate global state. Alternative: represent pending, accepted, conflicting, and reconciled updates explicitly, so reasoning does not mistake an incomplete merge for a settled fact.

### CW. Search robustness and information discrimination

**595. Search decomposition across retrieval modes.** Similarity: a query may be sent through one retrieval method. Alternative: decompose it into exact identifier lookup, relational traversal, semantic matching, temporal filtering, and constraint checking, selecting the appropriate modes for each component.

**596. Candidate identity verification after semantic retrieval.** Similarity: the nearest semantic match may be accepted as the intended entity. Alternative: use semantic search to generate candidates, then verify identity using discriminating attributes and contextual relations.

**597. Retrieval diversity by evidence lineage.** Similarity: top-ranked results may all originate from one source family. Alternative: diversify retrieval by independent provenance and evidence type, while keeping relevance and source competence as separate dimensions.

**598. Query reformulation with preserved intent.** Similarity: a failed search may be retried with loosely related synonyms. Alternative: generate controlled reformulations that preserve required entities, relations, time, and constraints, and record which semantic element each reformulation changes.

**599. Search stopping by unresolved slots.** Similarity: search may stop after a fixed number of results. Alternative: stop when required evidence slots are filled, when additional search has low expected value, or when remaining slots are explicitly unavailable or unresolved.

**600. Adversarial candidate separation.** Similarity: a misleading near-match may dominate because it shares many surface attributes. Alternative: identify the attributes that distinguish the intended target from plausible decoys and score candidates against those discriminators before using them.

### CX. Internal representation interoperability

**601. Canonical proposition interface.** Similarity: each reasoning subsystem may use its own incompatible fact format. Alternative: define a shared proposition interface containing entities, relation, polarity, scope, time, provenance, and uncertainty, while allowing specialized internal representations behind it.

**602. Typed conversion adapters.** Similarity: subsystems may translate information through informal text. Alternative: use explicit adapters that declare supported source and target types, preserved fields, lossy conversions, and validation rules.

**603. Semantic capability negotiation.** Similarity: components may exchange data without checking whether the receiving component understands its distinctions. Alternative: negotiate required semantic features and reject or qualify exchanges when the receiver cannot represent essential information.

**604. Representation disagreement as a diagnostic.** Similarity: different internal representations may be forced into one result. Alternative: compare their outputs and locate whether disagreement arises from different assumptions, lost distinctions, incompatible scopes, or genuinely different inference rules.

**605. Stable identifiers across representation changes.** Similarity: converting a graph into a table or symbolic expression may create new identities for the same underlying objects. Alternative: preserve stable object and proposition identifiers across representations, with explicit mappings for splits and merges.

**606. Interoperability without representational uniformity.** Similarity: integration may require every subsystem to adopt one universal internal representation. Alternative: preserve specialized structures and require only typed interfaces, semantic contracts, and traceable conversions at boundaries.

### CY. Additional candidate architecture combinations

1. **Dependency-indexed memory engine:** organizes propositions by semantic identity, scope, evidence dependencies, and retrieval requirements.
2. **Argument-graph explanation engine:** builds typed claims and derivations, tests counterexamples, and renders explanations at different levels of detail.
3. **Uncertainty-propagating reasoner:** tracks uncertainty sources and dependencies, tests robustness across interpretations, and localizes abstention.
4. **Bitemporal knowledge engine:** separates world-valid time from record time and supports historical reconstruction and retroactive correction.
5. **Provenance-diverse retrieval engine:** combines exact, relational, semantic, and temporal search while verifying candidate identity and lineage.
6. **Heterogeneous representation mesh:** connects specialized reasoning systems through canonical proposition interfaces, typed adapters, and semantic capability negotiation.

### CZ. New architecture tests

1. **Semantic-address test:** retrieve the same proposition when asked through substantially different wording.
2. **Retrieval-completeness test:** identify required evidence slots that remain unfilled rather than presenting a partial search as complete.
3. **Argument-removal test:** remove a premise and determine which conclusions no longer follow.
4. **Counterexample test:** actively search for a case that invalidates a proposed explanation or reveals a narrower scope.
5. **Uncertainty-dependency test:** detect shared premises so correlated reasoning paths are not counted as independent confirmation.
6. **Robustness-across-interpretations test:** verify whether a conclusion holds under all plausible readings of an ambiguous query.
7. **Bitemporal-reconstruction test:** answer what was known at an earlier date without importing later discoveries into that historical state.
8. **Freshness-policy test:** revalidate rapidly changing facts more often than stable facts.
9. **Candidate-discrimination test:** reject a semantically similar but identity-incompatible retrieval result.
10. **Representation-interoperability test:** exchange a proposition between specialized subsystems without losing its scope, polarity, time, or provenance.

### DA. Unknowns to investigate

- What semantic address scheme can support reliable retrieval across different languages, paraphrases, and representation formats without merging distinct propositions?
- How should uncertainty propagate through a dependency graph when evidence sources and inference paths are correlated in complex ways?
- What is the smallest shared semantic interface that lets specialized reasoning systems interoperate without forcing them into one internal representation?

These remain open research questions, not selected architecture decisions.

## 1V. Seventeenth deep-ML pass: modal reasoning, semantic absence, and coordinated inference

This pass examines distinctions that ordinary fact-and-relation systems often flatten: what is possible versus actual, what is absent versus unknown, how different agents' beliefs relate, how synchronized events form a coherent scene, and how a reasoning system should revise its own conceptual structure.

### DB. Modality, possibility, and necessity

**607. Explicit modal status.** Similarity: propositions may be stored only as true or false. Alternative: represent actual, possible, necessary, impossible, permitted, and hypothetical status as distinct operators over propositions, with the relevant world or rule system specified.

**608. Possible-world dependency.** Similarity: hypothetical statements may be mixed into the same knowledge state as observed facts. Alternative: place each hypothetical branch in a separate possible-world context linked to its assumptions, preventing hypothetical consequences from leaking into the actual-world record.

**609. Necessity relative to assumptions.** Similarity: a conclusion may be called necessary without stating its premises. Alternative: represent necessity as conditional on an explicit set of axioms, definitions, and assumptions, and test whether it survives when any assumption is removed.

**610. Possibility witnesses.** Similarity: a system may label an event possible because it cannot find a contradiction. Alternative: require a constructive witness, model, or consistent assignment when the domain permits one; otherwise label the result as not disproven rather than demonstrated possible.

**611. Modal scope preservation.** Similarity: nested phrases such as "possibly required" and "required to be possible" may be flattened during parsing. Alternative: preserve operator scope as a compositional structure and verify that transformations retain the same nesting.

**612. Deontic conflict localization.** Similarity: conflicting obligations may be collapsed into one inconsistent rule set. Alternative: retain each obligation's authority, actor, situation, and priority basis, then identify the exact circumstances in which obligations cannot jointly be satisfied.

### DC. Absence, negation, and incomplete knowledge

**613. Closed-world versus open-world negation.** Similarity: failure to find a positive record may be interpreted as a negative fact. Alternative: mark whether a domain is complete enough for absence to imply falsity; otherwise preserve the distinction between false, unknown, and not recorded.

**614. Scoped negative claims.** Similarity: "there is no evidence" may be treated as an unrestricted statement. Alternative: attach every negative claim to its search scope, sources, time range, and detection method so it cannot imply more than was checked.

**615. Negation by explicit countercondition.** Similarity: negation may be represented as a simple opposite label. Alternative: represent the conditions under which a proposition would be false, including exceptions and boundary cases, and evaluate those conditions against available evidence.

**616. Absence as a structured observation.** Similarity: missing data may be discarded as an empty field. Alternative: classify missingness as not measured, not applicable, inaccessible, intentionally withheld, expected-but-absent, or searched-for-and-not-found, because each has different inferential meaning.

**617. Negative evidence strength.** Similarity: all failed observations may count equally against a hypothesis. Alternative: model how likely the observation process would have detected the event if the hypothesis were true; a reliable non-detection can then carry more weight than an uninformative absence.

**618. Contradiction without forced binary repair.** Similarity: inconsistent records may trigger deletion or arbitrary selection. Alternative: preserve both claims with their scopes and sources, determine whether they truly overlap, and allow downstream reasoning to return a qualified result when they do.

### DD. Multi-agent belief and knowledge boundaries

**619. Belief indexed by agent.** Similarity: statements about what different people know may be stored as ordinary world facts. Alternative: represent each belief as an agent-relative proposition with evidence access, acquisition time, and confidence, separate from whether the proposition is actually true.

**620. Knowledge versus belief.** Similarity: an agent's strongly held belief may be treated as knowledge. Alternative: reserve knowledge for claims meeting explicit truth and evidence-access conditions, while retaining belief, suspicion, and assumption as distinct states.

**621. Nested belief structure.** Similarity: "A thinks B knows X" may be flattened into a statement about A or B alone. Alternative: represent nested agent-relative states compositionally, with bounded depth and explicit uncertainty about each attribution.

**622. Information asymmetry tracking.** Similarity: a shared conversation may be treated as if every participant has seen every message. Alternative: maintain an access ledger identifying which agent received which information and when, so coordination does not rely on knowledge unavailable to a participant.

**623. Common-knowledge approximation.** Similarity: information repeated to several agents may be assumed to be mutually known. Alternative: distinguish individually distributed information from information each participant knows that the others also received, and track when a common-knowledge assumption is justified.

**624. Belief revision by source-specific evidence.** Similarity: new information may overwrite an agent's previous belief globally. Alternative: update only the beliefs whose evidence dependencies are affected, preserving other agents' states and recording why their conclusions differ.

### DE. Synchronization and cross-event structure

**625. Cross-modal event binding.** Similarity: audio, visual, and textual observations may be processed as separate descriptions. Alternative: bind observations to a shared event identity using time overlap, participants, location, and compatible causal structure, while preserving modality-specific evidence.

**626. Synchronization uncertainty.** Similarity: timestamps from different sources may be treated as perfectly aligned. Alternative: represent clock offsets, sampling intervals, and alignment uncertainty, and avoid claiming event order when the uncertainty intervals overlap.

**627. Event segmentation alternatives.** Similarity: a continuous stream may be divided into events once and treated as fixed. Alternative: preserve competing segmentations, such as one long event versus several subevents, and choose the segmentation appropriate to the question.

**628. Event identity through interruption.** Similarity: an interrupted process may be treated as either ended or continuously active. Alternative: model pause, suspension, resumption, and termination as distinct transitions, with identity continuity depending on process-specific criteria.

**629. Causal synchronization versus coincidence.** Similarity: events occurring together may be grouped as one causal episode. Alternative: distinguish temporal co-occurrence, shared cause, direct interaction, and independent coincidence, requiring additional evidence before asserting causal linkage.

**630. Multi-rate temporal representation.** Similarity: every event may be represented on one uniform time scale. Alternative: maintain nested temporal resolutions for subsecond interactions, ordinary actions, long-running processes, and historical periods, with explicit mappings between scales.

### DF. Dynamic concepts and schema evolution

**631. Concept version identity.** Similarity: a concept definition may be edited in place as its meaning changes. Alternative: version concept definitions and record validity periods, preserving which meaning was used by earlier conclusions.

**632. Schema migration with semantic checks.** Similarity: changing a field or relation may be treated as a mechanical rename. Alternative: define migration rules that specify how old records map to the new schema, which distinctions are lost, and which records require human or inference-based review.

**633. Concept split detection.** Similarity: a broad category may continue accumulating exceptions. Alternative: detect when its members form stable subgroups with different properties or rules, then propose a category split while preserving the original parent concept.

**634. Concept merge safeguards.** Similarity: similar categories may be merged to simplify the ontology. Alternative: require equivalence across defining properties, scope, and inferential behavior; retain a broader shared parent when only partial overlap exists.

**635. Definition circularity detection.** Similarity: mutually dependent definitions may appear valid because each references the other. Alternative: analyze definition dependencies for cycles and require a grounded primitive, external criterion, or independently specified constraint to resolve each cycle.

**636. Ontology uncertainty.** Similarity: the system may behave as if its current categories are objectively complete. Alternative: represent category boundaries and relation types as revisable hypotheses, allowing records to remain unclassified or multiply classified when evidence is insufficient.

### DG. Coordinated inference and conflict containment

**637. Shared intermediate-result contracts.** Similarity: reasoning components may pass informal conclusions to one another. Alternative: exchange typed results that specify inputs, assumptions, scope, provenance, uncertainty, and conditions under which the result is valid.

**638. Independent-path verification.** Similarity: multiple components may agree because they reuse the same hidden premise. Alternative: compare their dependency graphs and count agreement as independent only when decisive evidence and assumptions are sufficiently separate.

**639. Conflict containment by scope.** Similarity: one contradictory record may make an entire knowledge area unusable. Alternative: isolate inconsistency to the smallest overlapping set of claims and suspend only conclusions that depend on that conflict.

**640. Arbitration by question relevance.** Similarity: every disagreement may trigger a global resolution process. Alternative: resolve only distinctions that can change the requested answer; preserve irrelevant unresolved disputes without allowing them to contaminate the result.

**641. Result freshness and invalidation.** Similarity: cached reasoning results may remain usable after their premises change. Alternative: attach dependency identifiers and validity conditions to every derived result, invalidating only the results affected by changed premises or definitions.

**642. Coordinated stopping condition.** Similarity: each component may stop independently when it has produced an answer. Alternative: stop the overall reasoning process only when required outputs are complete, unresolved conflicts are localized, and no pending dependency can materially change the answer.

### DH. Additional candidate architecture combinations

1. **Modal-context reasoner:** separates actual facts from hypothetical worlds and evaluates possibility, necessity, and obligation relative to explicit assumptions.
2. **Open-world evidence engine:** treats absence, negation, and non-detection as distinct semantic states tied to search scope and observation reliability.
3. **Agent-indexed belief graph:** tracks what each participant knows or believes, which information they accessed, and how nested beliefs depend on evidence.
4. **Synchronized event model:** binds cross-modal observations to shared events while representing alignment uncertainty, segmentation alternatives, and multiple time scales.
5. **Versioned ontology engine:** evolves concepts and schemas through explicit versions, migration checks, split/merge safeguards, and unresolved category boundaries.
6. **Contract-based inference mesh:** coordinates specialized reasoners through dependency-aware result contracts, localized conflict handling, and precise invalidation.

### DI. New architecture tests

1. **Modal-scope test:** distinguish nested possibility and necessity statements without changing their logical scope.
2. **Hypothetical-isolation test:** ensure conclusions derived in a hypothetical branch never become actual-world facts without new evidence.
3. **Negative-evidence test:** distinguish an unsearched proposition from a reliable non-detection in a complete observation process.
4. **Agent-access test:** prevent an agent from being attributed information it never received.
5. **Nested-belief test:** correctly represent and evaluate claims about what one agent thinks another agent knows.
6. **Clock-alignment test:** avoid asserting event order when source timestamp uncertainty makes the order indeterminate.
7. **Event-segmentation test:** preserve competing event boundaries when the observations do not determine a unique segmentation.
8. **Schema-migration test:** migrate records to a changed ontology while detecting lost distinctions and invalid old inferences.
9. **Conflict-containment test:** show that one local contradiction invalidates only conclusions that depend on it.
10. **Dependency-invalidation test:** update a changed premise and invalidate every affected derived result without discarding unrelated valid results.

### DJ. Unknowns to investigate

- What formal representation can express nested possibility, obligation, and agent-relative belief while remaining tractable for open-ended reasoning?
- How can an AI estimate the evidential force of absence when the observation process itself is incomplete or poorly understood?
- What dependency and contract system best coordinates specialized reasoning components without creating a centralized bottleneck or hiding shared assumptions?

These remain open research questions, not selected architecture decisions.

## 1W. Eighteenth deep-ML pass: semantic types, information actions, and compositional agency

This pass explores how an inference system can reason about the kinds of things its symbols denote, distinguish operations that change knowledge from operations that change the world, compose actions safely, and preserve meaning across abstraction boundaries.

### DK. Semantic types and well-formed reasoning

**643. Meaning-bearing types.** Similarity: symbols may be manipulated based only on their surface form. Alternative: assign semantic types that specify what an object, event, quantity, relation, or proposition denotes and which operations are valid for it.

**644. Type refinement from evidence.** Similarity: an entity may retain a broad type even after its properties become known. Alternative: refine its type when evidence establishes additional constraints, while preserving the original broader classification and the evidence supporting refinement.

**645. Dependent constraints.** Similarity: type validity may be checked without considering the values attached to an object. Alternative: allow a type to include constraints dependent on particular values, such as a range length matching its declared dimension or an event end following its start.

**646. Type errors as reasoning signals.** Similarity: incompatible operations may be silently coerced or fail without explanation. Alternative: treat a type mismatch as a diagnostic that identifies the incompatible assumptions and suggests a valid conversion or a reformulation.

**647. Partial and unknown values.** Similarity: every variable may be assumed to contain a complete value. Alternative: represent complete, partial, unknown, undefined, and inapplicable values separately, and define which operations can safely consume each state.

**648. Semantic units and dimensions.** Similarity: numeric values may be compared without regard to what they measure. Alternative: attach units, dimensions, coordinate frames, and conversion rules to quantities so invalid comparisons and operations are rejected before inference.

### DL. Information actions versus world-changing actions

**649. Epistemic action representation.** Similarity: asking, observing, searching, and physically acting may be represented as one generic action. Alternative: distinguish actions that change an agent's information state from actions that change external state, with separate preconditions and effects.

**650. Observation outcome branching.** Similarity: an observation action may be treated as returning one expected value. Alternative: represent its possible outcomes and the belief-state update associated with each, including inconclusive and unavailable observations.

**651. Information value by decision impact.** Similarity: the system may seek more information simply because uncertainty exists. Alternative: estimate whether resolving that uncertainty could change the decision, and prioritize observations that can alter a consequential choice.

**652. Safe sensing boundaries.** Similarity: information gathering may be treated as harmless by default. Alternative: represent privacy, access, consent, and intrusion constraints as preconditions on sensing actions, independently of the expected informational benefit.

**653. Knowledge-gathering plans.** Similarity: a plan may contain only actions that directly achieve an external goal. Alternative: allow intermediate actions whose purpose is to reduce uncertainty, verify a precondition, or distinguish competing hypotheses before committing to world-changing actions.

**654. Observation staleness during action.** Similarity: a previously observed state may be assumed unchanged until an action finishes. Alternative: track the validity interval of observations and require re-observation when intervening events could have changed a decision-critical condition.

### DM. Compositional action semantics

**655. Action contracts.** Similarity: an action may be described only by its name and intended result. Alternative: specify preconditions, effects, invariants, failure outcomes, reversibility, and required authorization as a compositional contract.

**656. Sequential action composition.** Similarity: actions may be concatenated without checking whether one establishes the next action's preconditions. Alternative: compose actions only when postconditions and invariants establish the requirements of subsequent steps.

**657. Parallel action compatibility.** Similarity: independent-looking actions may be run together without checking shared state. Alternative: analyze read/write sets, resource ownership, and mutual constraints to detect interference before composing parallel actions.

**658. Compensating actions versus reversal.** Similarity: a failed multi-step process may be assumed reversible by undoing earlier steps. Alternative: distinguish true inverse operations from compensating actions that create a new state intended to repair the consequences.

**659. Action idempotence.** Similarity: repeating an action may be assumed to have the same effect as performing it once. Alternative: declare whether each action is idempotent, detect duplicate execution, and represent safe retry conditions explicitly.

**660. Partial execution state.** Similarity: a multi-step action may be represented as simply completed or failed. Alternative: preserve which substeps occurred, which effects remain, and which cleanup or recovery obligations are pending.

### DN. Goal decomposition and achievement semantics

**661. Goal satisfaction conditions.** Similarity: a goal may be treated as a descriptive phrase. Alternative: compile it into explicit satisfaction conditions, constraints, acceptable alternatives, and evidence needed to verify completion.

**662. Goal conflict diagnosis.** Similarity: incompatible goals may be balanced by an opaque priority score. Alternative: identify the exact constraints that make goals jointly unsatisfiable and expose the smallest conflicting subset for revision.

**663. Conditional goal activation.** Similarity: all goals may remain active throughout a task. Alternative: represent activation conditions, expiration conditions, and dependencies so a subgoal becomes relevant only in the appropriate state.

**664. Goal achievement versus evidence of achievement.** Similarity: executing an intended action may be taken as proof that the goal was achieved. Alternative: separate action completion from observed goal satisfaction and require outcome evidence appropriate to the goal.

**665. Persistent goal commitments.** Similarity: goals may disappear when the immediate reasoning context changes. Alternative: represent commitments with owners, scope, deadlines or termination conditions, and explicit states for suspended, revised, completed, and abandoned.

**666. Goal substitution safeguards.** Similarity: a proxy objective may replace the original goal because it is easier to measure. Alternative: retain the original satisfaction conditions and test whether each proxy remains a valid indicator rather than allowing proxy success to redefine the goal.

### DO. Semantic transformations and abstraction boundaries

**667. Transformation proof obligations.** Similarity: a representation may be simplified because it appears equivalent. Alternative: require each transformation to declare which properties and inferences it preserves, and validate those properties before using the transformed representation.

**668. Abstraction with retained witnesses.** Similarity: abstraction may discard all details that are not included in the summary. Alternative: retain pointers to concrete witnesses and counterexamples so a high-level claim can be checked against the underlying cases.

**669. Loss-aware representation conversion.** Similarity: conversion between symbolic, relational, geometric, and linguistic forms may be treated as lossless. Alternative: attach a conversion-loss record identifying omitted distinctions and restrict downstream conclusions that require them.

**670. Abstraction refinement on contradiction.** Similarity: a contradiction may be handled only at the current abstraction level. Alternative: trace it to the abstract assumptions and selectively restore finer-grained distinctions until the conflict is explained or localized.

**671. Semantic equivalence by observable consequences.** Similarity: two representations may be considered equivalent because they look structurally similar. Alternative: compare their consequences across a declared set of operations, queries, and boundary cases, stating the limits of the equivalence claim.

**672. Invariant-preserving composition.** Similarity: individually valid transformations may be composed without checking their combined effect. Alternative: track invariants through the entire transformation chain and verify that intermediate steps do not destroy conditions required by later steps.

### DP. Negotiation, commitments, and shared plans

**673. Proposal versus commitment.** Similarity: a suggested plan may be interpreted as an agreed plan. Alternative: distinguish proposal, consideration, acceptance, commitment, execution, and completion as separate interaction states.

**674. Negotiated constraint sets.** Similarity: participants may exchange preferred outcomes without recording hard constraints. Alternative: represent each participant's non-negotiable constraints, flexible preferences, and acceptable trade-offs separately before searching for a mutually valid agreement.

**675. Commitment ownership and scope.** Similarity: a shared plan may leave unclear who is responsible for each obligation. Alternative: assign each commitment an owner, beneficiary, scope, dependency, and release condition, and prevent ownership from being inferred merely from participation.

**676. Agreement under asymmetric information.** Similarity: apparent agreement may be treated as informed agreement. Alternative: track which material facts each participant has received and distinguish informed acceptance from acceptance made under unresolved information gaps.

**677. Plan renegotiation after state change.** Similarity: an accepted plan may continue unchanged after a critical precondition becomes false. Alternative: identify commitments invalidated by the change, preserve unaffected commitments, and request renegotiation only for the affected portion.

**678. Shared-plan consistency.** Similarity: independently valid participant plans may be assumed jointly executable. Alternative: compose their action contracts and commitments, detecting collisions, incompatible timing, and unmet cross-participant dependencies before treating the plan as shared.

### DQ. Additional candidate architecture combinations

1. **Typed semantic inference engine:** reasons over meaning-bearing types, partial values, dependent constraints, and dimensionally valid operations.
2. **Epistemic action planner:** chooses observations and information-gathering actions based on their ability to change decisions, while enforcing sensing boundaries.
3. **Contract-composition action engine:** composes sequential and parallel actions through explicit preconditions, effects, invariants, retry semantics, and recovery states.
4. **Goal semantics reasoner:** compiles goals into verifiable satisfaction conditions, diagnoses conflicts, and protects original goals from invalid proxy substitution.
5. **Proof-carrying abstraction engine:** transforms representations while retaining witnesses, conversion-loss records, and invariant checks.
6. **Negotiated commitment planner:** coordinates participants through explicit proposals, informed acceptance, owned commitments, and shared-plan consistency checks.

### DR. New architecture tests

1. **Semantic-type test:** reject an operation that combines incompatible quantities or entity types and identify the violated constraint.
2. **Partial-value test:** distinguish unknown, undefined, inapplicable, and incomplete values throughout a multi-step inference.
3. **Epistemic-action test:** choose an information-gathering action when its outcome can change a decision, but not when it cannot affect the result.
4. **Observation-staleness test:** require refreshed evidence when an intervening event invalidates a decision-critical observation.
5. **Action-composition test:** reject a sequence whose earlier action does not establish the next action's preconditions.
6. **Retry-safety test:** detect a non-idempotent action and prevent an unsafe duplicate execution after an ambiguous result.
7. **Goal-verification test:** distinguish performing an intended action from obtaining evidence that the goal condition is satisfied.
8. **Abstraction-witness test:** recover a concrete supporting case or counterexample from an abstract conclusion.
9. **Commitment-state test:** distinguish a proposal from an accepted obligation and preserve ownership when the dialogue context changes.
10. **Shared-plan test:** detect conflicts between individually valid action plans before representing them as jointly executable.

### DS. Unknowns to investigate

- What type system can express real-world entities, uncertain observations, temporal constraints, and compositional actions without making ordinary reasoning prohibitively rigid?
- How should an inference system compare the value of an information-gathering action against its privacy, consent, and intervention costs?
- What minimal action-contract language can support reliable composition, recovery, and multi-agent coordination across very different kinds of tasks?

These remain open research questions, not selected architecture decisions.

## 1X. Nineteenth deep-ML pass: semantic computation, constraint propagation, and reversible reasoning

This pass examines the internal mechanics of inference as computation: how operations are represented and composed, how constraints narrow possible states, how explanations can be reversed into questions, and how a system detects when its own reasoning procedure is invalid.

### DT. Computation as explicit semantic operations

**679. First-class inference operations.** Similarity: reasoning may be represented as implicit activations or informal steps. Alternative: represent each inference as an explicit operation with typed inputs, output claims, preconditions, assumptions, and evidence dependencies.

**680. Operation selection by semantic signature.** Similarity: a reasoning component may be selected by topic similarity. Alternative: select operations by the types and relations they accept, the result they produce, and the guarantees they provide.

**681. Higher-order operations.** Similarity: operations may act only on ordinary values. Alternative: allow operations to accept, transform, compare, or compose other operations, enabling reasoning about procedures and derivations as structured objects.

**682. Partial operation application.** Similarity: an operation may require every argument before it can be represented. Alternative: preserve a partially specified operation with named unfilled arguments, constraints on those arguments, and a clear distinction between incomplete and invalid.

**683. Operation equivalence by behavior.** Similarity: two procedures may be treated as equivalent because their descriptions look alike. Alternative: compare their outputs and side conditions over declared input domains, recording the limits of tested equivalence.

**684. Operation provenance and derivation identity.** Similarity: repeated use of the same inference may create indistinguishable result records. Alternative: give each derivation a stable identity linking its operation, inputs, assumptions, and outputs, so results can be traced and selectively invalidated.

### DU. Constraint propagation and solution spaces

**685. Constraint networks instead of isolated checks.** Similarity: each condition may be checked independently. Alternative: represent variables and constraints as a connected network, propagating restrictions until the solution space stabilizes or a conflict is found.

**686. Domain narrowing with retained alternatives.** Similarity: a variable may be assigned its most likely value early. Alternative: retain all values consistent with current constraints, narrowing the domain only when evidence or valid inference excludes alternatives.

**687. Constraint explanation sets.** Similarity: an unsatisfiable result may be returned without identifying its cause. Alternative: produce a minimal or near-minimal set of mutually incompatible constraints that explains why no solution exists.

**688. Constraint relaxation hierarchy.** Similarity: conflicting constraints may be dropped arbitrarily. Alternative: classify hard requirements, defeasible rules, preferences, and approximations, then search for the least damaging relaxation while reporting what was relaxed.

**689. Incremental constraint repair.** Similarity: a new fact may require solving the entire problem again. Alternative: identify affected variables and constraints, update the local connected region, and preserve unaffected solution structure.

**690. Constraint entailment versus compatibility.** Similarity: a candidate value that does not violate constraints may be treated as established. Alternative: distinguish values that are merely possible from values forced by every valid solution.

### DV. Reverse reasoning and question generation

**691. Backward derivation from a target claim.** Similarity: reasoning may proceed only from available facts toward conclusions. Alternative: begin with a target proposition, derive the premises and operations that would establish it, and search for those requirements.

**692. Missing-premise question generation.** Similarity: missing information may produce a generic request for clarification. Alternative: identify the exact unbound variable or unverified premise and generate the smallest question that could resolve it.

**693. Explanation-to-test conversion.** Similarity: an explanation may remain a passive account of why a result was produced. Alternative: convert each decisive premise and inference into a test that could confirm, weaken, or falsify the explanation.

**694. Goal regression through action effects.** Similarity: action planning may search forward from the current state only. Alternative: regress the goal through candidate action effects to derive the predecessor conditions that must hold before each action.

**695. Counterexample-directed refinement.** Similarity: a failed prediction may cause broad changes to a model. Alternative: identify the exact inference rule or assumption violated by the counterexample and refine only the affected scope.

**696. Question value by branch separation.** Similarity: clarification questions may be ranked by general information gain. Alternative: prioritize questions that separate competing solution branches leading to different decisions or conclusions.

### DW. Inference validity and proof boundaries

**697. Rule applicability proof.** Similarity: a matching rule may be applied once its surface pattern is recognized. Alternative: verify all applicability conditions, exceptions, scope restrictions, and required evidence before firing the rule.

**698. Proof object separate from conclusion.** Similarity: a conclusion may be stored without its derivation. Alternative: preserve a structured proof object containing premises, inference steps, rule versions, and unresolved obligations alongside the conclusion.

**699. Local proof checking.** Similarity: the system may trust the component that produced a derivation. Alternative: use a smaller independent checker to validate each step against declared rules and types without repeating the entire search.

**700. Proof incompleteness semantics.** Similarity: failure to construct a proof may be treated as proof of falsity. Alternative: distinguish proven, disproven, unknown, and not yet derivable under the current rule set.

**701. Rule-set-relative conclusions.** Similarity: a derived result may be presented without identifying the rules that support it. Alternative: attach the active rule-set version and assumptions, allowing the system to explain how a different formalization could change the result.

**702. Contradiction between proof paths.** Similarity: conflicting derivations may be resolved by choosing one output. Alternative: compare their premises and rule versions, locate the earliest divergence, and preserve both derivations until the conflict is explained.

### DX. State-space and search representation

**703. Search state as a semantic object.** Similarity: search may be represented as a queue of unexplained candidates. Alternative: define each state by its unresolved variables, constraints, established facts, remaining operations, and path-dependent assumptions.

**704. State equivalence and safe merging.** Similarity: search states may be merged because their visible summaries match. Alternative: merge only when all future-relevant constraints, commitments, and dependencies are equivalent, preserving distinct histories when they affect later outcomes.

**705. Dominance between partial solutions.** Similarity: partial solutions may be ranked by one score. Alternative: define dominance across satisfied constraints, remaining obligations, cost dimensions, and preserved options, removing a state only when another is no worse on every relevant dimension.

**706. Search frontier diversity.** Similarity: search may keep only the currently highest-ranked branch. Alternative: preserve structurally distinct branches so early scoring errors or one misleading heuristic do not eliminate the only valid solution.

**707. Search dead-end diagnosis.** Similarity: a branch may simply terminate when no next operation is available. Alternative: classify dead ends as contradiction, missing information, unsupported operation, exhausted options, or invalid state transition, and expose the recovery path where one exists.

**708. Search result stability.** Similarity: the first complete solution may be treated as final. Alternative: test whether the solution remains valid under remaining plausible branches, relevant constraint changes, and alternative operation orderings before committing.

### DY. Additional candidate architecture combinations

1. **Semantic operation engine:** represents inference procedures as typed, composable objects with explicit preconditions, derivations, and provenance.
2. **Constraint-propagation reasoner:** maintains domains and connected constraints, explains inconsistency, and distinguishes possible values from entailed values.
3. **Backward question-and-planning engine:** regresses from target conclusions or goals to missing premises, decisive questions, and required predecessor states.
4. **Proof-carrying inference system:** stores conclusions with structured derivations and validates steps through a smaller independent checker.
5. **Semantic state-space searcher:** represents future-relevant state explicitly, merges only equivalent states, and preserves diverse branches.
6. **Counterexample-guided refinement engine:** turns failed predictions and invalid proofs into localized corrections to assumptions, rules, and model scope.

### DZ. New architecture tests

1. **Operation-signature test:** select a valid inference operation from typed inputs and reject a superficially related but incompatible operation.
2. **Partial-application test:** preserve an operation with one missing argument and generate the precise requirement needed to complete it.
3. **Constraint-entailment test:** distinguish a value allowed by all current constraints from a value forced by those constraints.
4. **Unsatisfiable-core test:** identify the small set of constraints responsible for an impossible solution.
5. **Backward-question test:** derive the smallest useful clarification question from a target conclusion with one unresolved premise.
6. **Rule-applicability test:** reject a rule whose main pattern matches but whose exception or scope condition fails.
7. **Independent-proof-check test:** detect an invalid inference step in a derivation produced by another component.
8. **Safe-state-merge test:** refuse to merge two search states whose summaries match but whose future-relevant commitments differ.
9. **Branch-diversity test:** retain a lower-ranked but structurally distinct branch that contains the only valid solution.
10. **Counterexample-refinement test:** use a counterexample to revise the specific invalid rule without damaging unrelated valid inferences.

### EA. Unknowns to investigate

- What operation language can represent ordinary semantic reasoning, mathematical procedures, and action effects while remaining compositional and independently checkable?
- How can constraint propagation preserve useful alternatives in open-ended domains where variables and constraints may themselves be discovered during inference?
- What conditions are sufficient to merge two reasoning states without losing any distinction that could affect future conclusions or actions?

These remain open research questions, not selected architecture decisions.

## 1Y. Twentieth deep-ML pass: representation geometry, semantic binding, and predictive control

This pass investigates how an AI can represent graded structure without losing exact distinctions, bind roles to entities across complex inputs, use prediction errors to revise internal models, and control inference through explicit computational dependencies.

### EB. Geometry of internal representations

**715. Geometry with interpretable dimensions.** Similarity: a representation may encode many features in an opaque distributed space. Alternative: organize dimensions around explicit semantic factors where possible, while allowing learned residual dimensions for structure that cannot be cleanly named.

**716. Local versus global similarity.** Similarity: one distance measure may be used across an entire representation space. Alternative: use relation- and task-conditioned similarity so two objects can be close under one property while remaining distant under another.

**717. Topology separate from metric distance.** Similarity: closeness may be treated as the only basis for neighborhood structure. Alternative: represent connectivity and continuity separately from measured distance, preserving meaningful paths or category boundaries even when metric similarity is misleading.

**718. Manifold-aware composition.** Similarity: combining two representations may assume ordinary vector addition. Alternative: define composition operations that respect the geometry and valid regions of each representation space, with explicit mappings when crossing spaces.

**719. Coordinate-frame invariance.** Similarity: a concept's representation may depend on arbitrary coordinate choices. Alternative: identify transformations of the coordinate frame that should leave the represented relation unchanged and test invariance under those transformations.

**720. Geometry-to-symbol boundary.** Similarity: a continuous similarity score may directly determine a discrete symbolic fact. Alternative: use explicit decision boundaries with uncertainty regions, preserving borderline cases rather than silently converting them into categorical certainty.

### EC. Variable binding and role assignment

**721. Binding independent of position.** Similarity: entity roles may be inferred mainly from word order or input position. Alternative: represent role bindings explicitly so the same relation can be understood across different orderings and modalities.

**722. Binding scope and lifetime.** Similarity: a variable binding may persist throughout a context by default. Alternative: attach bindings to explicit scopes and lifetimes, preventing a name or role from leaking into unrelated clauses, tasks, or dialogue turns.

**723. Rebinding with identity preservation.** Similarity: changing an object's role may create a new object representation. Alternative: update the role assignment while preserving the entity's stable identity and recording the context in which the new role applies.

**724. Binding ambiguity as alternatives.** Similarity: an ambiguous reference may be resolved immediately to one candidate. Alternative: preserve multiple candidate bindings with their supporting constraints until later information distinguishes them.

**725. Role constraints across relations.** Similarity: each relation may assign roles independently. Alternative: propagate role constraints across connected relations, detecting when one proposed binding makes another relation impossible.

**726. Binding consistency across modalities.** Similarity: a name, visual object, and sound source may be represented as unrelated candidates. Alternative: maintain cross-modal identity hypotheses with evidence and uncertainty, merging only when identity conditions are met.

### ED. Predictive processing and model revision

**727. Prediction error by source.** Similarity: every mismatch may be represented as one undifferentiated error. Alternative: classify mismatch by perception, timing, missing cause, incorrect rule, changed environment, or representation failure before revising the model.

**728. Prediction error localization.** Similarity: an unexpected result may trigger broad changes to the entire internal model. Alternative: trace the prediction's dependency path and revise the smallest component that can explain the mismatch.

**729. Prediction versus observation separation.** Similarity: predicted and observed states may be merged into one current representation. Alternative: preserve them as separate records and create an explicit update operation that reconciles the difference.

**730. Error accumulation and drift detection.** Similarity: small repeated mismatches may be handled independently. Alternative: detect persistent directional error patterns that indicate a drifting assumption, changing environment, or systematic measurement bias.

**731. Model revision with retained alternatives.** Similarity: one unexpected observation may cause the current explanation to be replaced immediately. Alternative: maintain competing model hypotheses and update their support according to how well each predicts subsequent observations.

**732. Prediction confidence by horizon.** Similarity: one confidence value may cover predictions at every future distance. Alternative: represent uncertainty as a function of prediction horizon and event dependencies, avoiding the assumption that near-term and long-term forecasts are equally reliable.

### EE. Discourse structure and reference across language

**733. Discourse entities versus world entities.** Similarity: every noun phrase may be treated as a direct reference to a real-world object. Alternative: distinguish actual entities from fictional, hypothetical, generic, quoted, and discourse-only entities while preserving their links to the surrounding text.

**734. Reference chain tracking.** Similarity: pronouns and shortened descriptions may be resolved only against the immediately preceding phrase. Alternative: maintain discourse-level reference chains with salience, grammatical constraints, topic continuity, and explicit ambiguity.

**735. Scope of quoted and attributed claims.** Similarity: statements inside quotations may enter the system's own knowledge as assertions. Alternative: attach claims to their speaker or source context and preserve whether the current speaker endorses, rejects, questions, or merely reports them.

**736. Presupposition versus assertion.** Similarity: background assumptions embedded in a sentence may be treated as directly asserted facts. Alternative: represent asserted content separately from presuppositions and allow either to be challenged independently.

**737. Discourse relation composition.** Similarity: adjacent sentences may be interpreted independently. Alternative: represent explanation, contrast, concession, elaboration, condition, and consequence as explicit relations between discourse units.

**738. Ellipsis recovery with uncertainty.** Similarity: omitted words or actions may be filled from the most common pattern. Alternative: reconstruct omitted content from syntactic and discourse constraints while preserving multiple readings when the context does not determine one.

### EF. Numerical and quantitative semantics

**739. Exact versus approximate quantity.** Similarity: all numerical values may be treated as ordinary scalar values. Alternative: distinguish exact integers, measured values, estimates, intervals, ratios, and symbolic quantities, preserving their precision semantics through calculations.

**740. Quantity provenance.** Similarity: a number may be detached from how it was obtained. Alternative: bind each quantity to its measurement method, source, units, uncertainty, and transformation history so derived results retain their evidential basis.

**741. Nonlinear quantity composition.** Similarity: numerical composition may assume that component contributions add linearly. Alternative: represent the operation's functional form explicitly, including multiplicative, logarithmic, threshold, saturating, and conditional interactions.

**742. Dimensional reasoning across transformations.** Similarity: unit conversion may be treated as a display operation. Alternative: preserve dimensions through every intermediate calculation and reject equations whose dimensional structure is invalid.

**743. Quantifier-sensitive aggregation.** Similarity: summaries may collapse "all," "some," "most," and "at least one" into a generic count. Alternative: preserve quantifier semantics and the domain over which the claim is evaluated, including unknown members and exceptions.

**744. Aggregation with missing populations.** Similarity: a statistic may be calculated as if the observed sample were the complete population. Alternative: represent population coverage and missingness explicitly, and restrict conclusions to the observed subset unless representativeness is established.

### EG. Inference control and computational dependency

**745. Dependency-triggered execution.** Similarity: reasoning steps may run in a fixed sequence regardless of their dependencies. Alternative: execute an operation when its required inputs become available, while preserving declared ordering constraints and reproducibility.

**746. Shared subproblem identity.** Similarity: repeated subquestions may be solved separately. Alternative: identify semantically equivalent subproblems, reuse their result when assumptions and scope match, and keep distinct versions when context differs.

**747. Inference cancellation semantics.** Similarity: stopping a reasoning branch may leave its partial results indistinguishable from completed results. Alternative: mark results as complete, provisional, cancelled, or invalidated and prevent incomplete branches from satisfying final proof requirements.

**748. Cyclic dependency interpretation.** Similarity: every cycle in a reasoning graph may be treated as an execution error. Alternative: distinguish legitimate fixed-point definitions from unsupported circular justification, and require convergence or grounding conditions appropriate to the cycle type.

**749. Incremental recomputation boundaries.** Similarity: a changed input may trigger recomputation of an entire reasoning process. Alternative: track dependency boundaries and recompute only affected results, while verifying that cached results still satisfy current assumptions.

**750. Inference trace compression.** Similarity: a long derivation may be retained in full or reduced to an opaque summary. Alternative: compress repeated subderivations into reusable trace units while preserving references to premises, rule versions, and proof-checkable expansion paths.

### EH. Additional candidate architecture combinations

1. **Geometry-aware semantic model:** combines interpretable semantic factors with task-conditioned similarity, topology-aware relations, and explicit boundaries between graded and categorical claims.
2. **Explicit variable-binding engine:** tracks entity identity, role assignments, scope, cross-relation constraints, and multimodal reference hypotheses.
3. **Predictive model-revision system:** separates predictions from observations, localizes errors, tracks drift, and maintains competing explanations over time.
4. **Discourse-structured language reasoner:** models reference chains, attribution, presupposition, quotation, and relations between utterances.
5. **Quantity-semantics engine:** preserves exactness, units, uncertainty, quantifiers, population coverage, and nonlinear operations throughout numerical reasoning.
6. **Dependency-driven inference runtime:** schedules semantic operations by dependencies, reuses valid subproblems, handles cycles explicitly, and maintains expandable proof traces.

### EI. New architecture tests

1. **Metric-invariance test:** change arbitrary coordinates while preserving semantic relations and verify that the system's conclusions remain stable.
2. **Role-reordering test:** express the same relation with different entity orderings and verify that explicit role bindings preserve its meaning.
3. **Binding-scope test:** reuse a variable name in a separate scope and ensure its earlier binding does not leak.
4. **Prediction-localization test:** introduce an error caused by one rule and verify that unrelated model components remain unchanged.
5. **Quoted-claim test:** ensure a statement attributed to another speaker is not silently stored as the system's own assertion.
6. **Presupposition test:** challenge an embedded assumption without incorrectly treating the main assertion as disproven.
7. **Quantity-semantics test:** combine exact values, estimates, intervals, and units without losing their precision or dimensional meaning.
8. **Population-coverage test:** prevent a statistic over incomplete observations from being presented as a fact about the entire population.
9. **Dependency-reuse test:** reuse an identical subproblem but refuse reuse when its scope or assumptions differ.
10. **Cycle-validity test:** accept a grounded convergent fixed-point definition while rejecting a circular argument that supplies no independent justification.

### EJ. Unknowns to investigate

- Which parts of semantic representation benefit from continuous geometry, and which require explicit symbolic boundaries to prevent similarity from being mistaken for identity?
- How can predictive model revision distinguish a genuinely changed environment from a faulty representation or a systematic observation error?
- What execution semantics can support legitimate recursive and fixed-point reasoning while guaranteeing that circular justifications are not mistaken for evidence?

These remain open research questions, not selected architecture decisions.

## 1Z. Twenty-first deep-ML pass: compositional scenes, semantic operators, and adaptive inference

This pass focuses on how an AI can construct structured scenes from fragments, represent relations that change under context, reason about processes with branching outcomes, and adapt the organization of inference without confusing structural change with new evidence.

### EK. Scene construction and relational binding

**751. Scene graphs with typed participation.** Similarity: a scene may be represented as a collection of detected objects. Alternative: represent entities, events, attributes, and their participation roles in one typed scene structure, preserving which objects act, undergo, contain, support, or observe an event.

**752. Relations with role cardinality.** Similarity: relations may be represented as simple pairs. Alternative: support relations with required and optional role counts, such as one agent acting on several patients or multiple agents jointly causing one event.

**753. Occlusion versus disappearance.** Similarity: an entity absent from the current observation may be treated as no longer present. Alternative: represent visibility, existence, and observation status separately, allowing occlusion or sensor coverage to explain missing perception without deleting entity continuity.

**754. Scene persistence across viewpoint changes.** Similarity: a new viewpoint may produce a new set of unrelated object descriptions. Alternative: map observations across viewpoints to persistent scene entities using geometry, attributes, motion, and relational constraints, retaining ambiguity when correspondence is uncertain.

**755. Part-whole relation dynamics.** Similarity: an object and its components may be stored as a static hierarchy. Alternative: represent context-dependent part relations, detachable components, temporary assemblies, and changes in whole identity as explicit structural events.

**756. Scene-level constraint satisfaction.** Similarity: each object may be interpreted independently. Alternative: resolve scene interpretations jointly using spatial, physical, temporal, and role constraints, rejecting combinations that cannot coexist.

### EL. Semantic operators and context-sensitive meaning

**757. Operators as typed transformations.** Similarity: words such as "before," "inside," "cause," or "unless" may be treated as ordinary labels. Alternative: represent them as typed operators that transform or constrain propositions, events, and relations according to explicit semantics.

**758. Context-dependent operator interpretation.** Similarity: one operator may be assigned one fixed meaning across all domains. Alternative: resolve its interpretation from the types of its arguments and the active domain, while preserving which interpretation was selected.

**759. Operator composition order.** Similarity: nested operators may be flattened into a bag of keywords. Alternative: preserve composition order and scope so that changing the order of negation, modality, time, or quantification changes meaning only when logically warranted.

**760. Relation inversion with role semantics.** Similarity: reversing a relation may be treated as swapping two labels. Alternative: define inverse operations that preserve role meaning and argument constraints, and mark relations that are not invertible or whose inverse requires additional information.

**761. Contextual relation specialization.** Similarity: a general relation may be used even when a more precise relation is supported. Alternative: specialize relations when context supplies sufficient constraints, retaining the general relation as a parent and recording the evidence for specialization.

**762. Operator ambiguity as a structured choice.** Similarity: an ambiguous connective may be resolved by the most common interpretation. Alternative: preserve candidate operator structures and compare their consequences against context, constraints, and later statements.

### EM. Process structure and branching outcomes

**763. Process state machines with semantic states.** Similarity: a process may be represented as a sequence of event labels. Alternative: represent meaningful process states, allowed transitions, transition conditions, and terminal conditions, so the system can reason about what can happen next.

**764. Branching process outcomes.** Similarity: a process may be described by one expected next event. Alternative: represent alternative transitions with their enabling conditions and consequences, keeping uncertain branches distinct from mutually exclusive possibilities.

**765. Interruptible process semantics.** Similarity: interruption may be modeled as ordinary termination. Alternative: distinguish pause, cancellation, suspension, preemption, and failure, each with different continuation and recovery semantics.

**766. Process conformance checking.** Similarity: observed events may be compared with a process description only by rough similarity. Alternative: check whether the observed event sequence satisfies the process's transition rules, identifying missing, reordered, forbidden, and extra events.

**767. Process deviation classification.** Similarity: any unexpected process path may be called an error. Alternative: distinguish valid alternative route, recoverable deviation, violated invariant, changed process definition, and observation gap.

**768. Concurrent process interaction.** Similarity: concurrent processes may be represented as independent timelines. Alternative: model shared resources, synchronization conditions, causal dependencies, and interference between processes, without assuming that temporal overlap alone implies interaction.

### EN. Semantic role of uncertainty and alternatives

**769. Uncertainty over structure, not only values.** Similarity: uncertainty may be attached only to a variable's value. Alternative: represent uncertainty over relation type, event segmentation, entity identity, rule choice, and model structure as separate dimensions.

**770. Alternative-set completeness.** Similarity: a list of candidate explanations may be treated as exhaustive once several plausible options are found. Alternative: label candidate sets as exhaustive only when a bounded search or formal partition justifies completeness; otherwise retain an open-world remainder.

**771. Conditional alternatives.** Similarity: competing hypotheses may be stored as mutually exclusive regardless of their assumptions. Alternative: represent which alternatives are incompatible, which can coexist, and which depend on different contextual conditions.

**772. Uncertainty transfer through abstraction.** Similarity: abstraction may preserve a crisp category even when its underlying members are uncertain. Alternative: propagate membership uncertainty and boundary ambiguity into the abstract representation, while retaining exact facts that remain certain.

**773. Decision stability under structural uncertainty.** Similarity: a decision may rely on one selected scene or model structure. Alternative: test whether the decision remains valid across plausible structural interpretations and expose the structural distinction if the choice changes.

**774. Unknown alternative discovery.** Similarity: reasoning may compare only hypotheses already represented. Alternative: detect unexplained observations or constraint gaps that indicate the candidate set may be missing an entirely different structural explanation.

### EO. Adaptive inference organization

**775. Dynamic decomposition of reasoning tasks.** Similarity: a complex question may be divided into fixed subtasks. Alternative: revise the decomposition when intermediate results reveal shared dependencies, hidden subproblems, or an incorrect initial task boundary.

**776. Granularity selection by dependency density.** Similarity: every reasoning task may use the same size of subproblem. Alternative: choose finer decomposition where dependencies are dense or errors are costly, and coarser units where internal details do not affect the answer.

**777. Merge and split of reasoning modules.** Similarity: reasoning components may have permanent boundaries. Alternative: propose merging modules that repeatedly share the same dependencies and splitting modules whose internal tasks require incompatible assumptions or validation rules.

**778. Structural adaptation without evidence mutation.** Similarity: reorganizing internal reasoning may inadvertently alter the facts being reasoned about. Alternative: keep evidence records immutable during structural adaptation and require every changed conclusion to identify the altered inference path.

**779. Adaptive interface contracts.** Similarity: module interfaces may remain fixed even when their internal representation changes. Alternative: version interface contracts and provide explicit compatibility checks, preserving meaning across module replacement or restructuring.

**780. Adaptation rollback by behavioral regression.** Similarity: a new inference organization may be retained because it appears more elegant. Alternative: compare its outputs against previously validated cases and roll back structural changes that introduce unexplained regressions.

### EP. Semantic comparison and relational analogy

**781. Analogy by relation roles.** Similarity: analogy may be based on object similarity or shared words. Alternative: align entities by their roles in a relational structure, allowing different objects to instantiate the same pattern.

**782. Analogy with nonmatching relation types.** Similarity: analogies may require identical relation labels. Alternative: permit mappings between different relations when a higher-order correspondence explains how their roles and consequences align.

**783. Structural mismatch accounting.** Similarity: analogy may ignore unmatched parts of the source or target. Alternative: record preserved, transformed, missing, and extra structure, and assess whether each mismatch is essential to the proposed transfer.

**784. Analogy transfer boundary.** Similarity: a successful correspondence may license every property from one domain to another. Alternative: transfer only properties supported by the mapped relation structure and mark domain-specific properties as non-transferable unless separately justified.

**785. Multi-source analogy composition.** Similarity: one source example may determine the entire analogy. Alternative: combine complementary structural correspondences from multiple examples while tracking which source supports each transferred relation.

**786. Analogy falsification by role substitution.** Similarity: an analogy may be accepted after finding a plausible mapping. Alternative: substitute alternative role assignments and test whether the claimed correspondence is uniquely supported or whether a competing mapping explains the same observations.

### EQ. Additional candidate architecture combinations

1. **Persistent scene-structure engine:** binds entities, events, roles, parts, and viewpoints into a jointly constrained scene model.
2. **Typed semantic-operator reasoner:** composes temporal, causal, logical, and relational operators while preserving argument types, scope, and ambiguity.
3. **Branching process reasoner:** models process states, conditional transitions, interruptions, conformance, and concurrent interactions.
4. **Structural uncertainty engine:** tracks uncertainty over identities, relations, segmentations, and model structures, testing decisions across alternatives.
5. **Adaptive inference topology:** dynamically decomposes, merges, and splits reasoning modules while preserving evidence and versioned interface contracts.
6. **Role-mapped analogy engine:** aligns relational roles across domains, accounts for structural mismatches, and limits transfer to justified correspondences.

### ER. New architecture tests

1. **Scene-persistence test:** recognize the same entity across viewpoint changes while retaining uncertainty when correspondence is ambiguous.
2. **Part-whole-change test:** represent a component detaching from an assembly without incorrectly treating the component or the original assembly as unchanged.
3. **Operator-scope test:** distinguish propositions whose meaning changes when negation, time, or quantification operators are nested in a different order.
4. **Process-conformance test:** identify a missing required transition separately from an allowed alternative route.
5. **Interruption-semantics test:** distinguish a paused process that can resume from a cancelled or terminated process.
6. **Structural-uncertainty test:** preserve uncertainty over event segmentation and entity identity independently of uncertainty over their attributes.
7. **Alternative-completeness test:** refuse to call a candidate explanation list exhaustive when the search space has not been bounded.
8. **Adaptation-integrity test:** reorganize reasoning modules without changing source evidence or silently changing the meaning of stored facts.
9. **Analogy-boundary test:** transfer a relational property while refusing to transfer an unrelated domain-specific attribute.
10. **Analogy-falsification test:** detect when a competing role mapping explains the same examples as well as the proposed analogy.

### ES. Unknowns to investigate

- What representation best combines persistent scenes, event participation roles, and context-dependent part-whole structure without making entity identity brittle?
- How can an AI discover missing structural hypotheses when its current candidate set does not explain observations, without generating unbounded alternatives?
- What formal guarantees can ensure that adaptive changes to inference organization preserve the semantics of evidence and validated operations?

These remain open research questions, not selected architecture decisions.

## 1AA. Twenty-second deep-ML pass: set semantics, dependency structure, formal process invariants, and inference validity

This pass examines representation choices that are easy to blur in ordinary language: collection types, conditional dependency, causal identifiability, temporal invariants, and the validity of reusing prior inference results. The proposals concern internal model and inference architecture, not training or hardware.

### ET. Collection semantics and algebra

**787. Set versus sequence identity.** Similarity: collections may be stored as lists regardless of whether order matters. Alternative: encode whether a collection is ordered, unordered, or partially ordered, and make operations respect that distinction.

**788. Multiset multiplicity.** Similarity: repeated members may be collapsed as duplicates. Alternative: represent multiplicity explicitly so that two occurrences of the same item remain distinguishable from one occurrence when counting or aggregating.

**789. Bag semantics versus set semantics.** Similarity: query results may always eliminate duplicate records. Alternative: make duplicate-preserving and duplicate-eliminating result semantics explicit, preventing accidental changes in counts and joins.

**790. Collection membership provenance.** Similarity: membership may be stored as a bare yes/no fact. Alternative: attach source, scope, validity conditions, and derivation to each membership assertion, allowing two collections to disagree without overwriting evidence.

**791. Partial ordering.** Similarity: every collection may be forced into one total order. Alternative: represent only required precedence constraints, preserving incomparable elements when no justified order exists.

**792. Collection transformation laws.** Similarity: collection operations may be applied as generic functions. Alternative: define algebraic laws for union, intersection, difference, mapping, filtering, grouping, and aggregation according to the collection's declared semantics.

### EU. Conditional dependency structure

**793. Dependency graphs with conditional independence.** Similarity: a graph edge may mean only that two variables are related. Alternative: distinguish direct dependency from conditional independence, enabling the model to avoid treating every connected variable as relevant under every context.

**794. Context-specific independence.** Similarity: independence may be assumed globally or nowhere. Alternative: encode independence that holds only under a particular condition, such as a relation becoming irrelevant when a gating event is false.

**795. Dependency factorization.** Similarity: a joint state may be represented as one indivisible probability table. Alternative: factor the joint representation into local conditional components when the dependency structure justifies it, while preserving the assumptions required by that factorization.

**796. Explaining-away structure.** Similarity: multiple possible causes may remain equally relevant after one cause is confirmed. Alternative: represent how evidence for one sufficient cause changes the relevance of alternative causes for the same observation.

**797. Dependency intervention boundary.** Similarity: observing a variable and setting a variable may be treated as equivalent updates. Alternative: distinguish passive evidence from an intervention that replaces a variable's generating condition, and propagate the change through the dependency structure.

**798. Independence audit.** Similarity: a compact dependency model may be trusted once it produces plausible predictions. Alternative: track each independence assumption as an explicit claim with scope and consequences, so a violated assumption can invalidate only the affected factorization.

### EV. Causal identifiability and inference limits

**799. Identifiability status of causal effects.** Similarity: a causal query may always return a numerical estimate. Alternative: classify the effect as identifiable, partially identifiable, or not identifiable from the available structure and assumptions before returning a value.

**800. Observational equivalence classes.** Similarity: one causal graph may be selected from observed correlations. Alternative: preserve the set of causal structures compatible with the observations when the data cannot distinguish their directions or hidden causes.

**801. Assumption-dependent causal conclusions.** Similarity: a causal conclusion may be stored without its assumptions. Alternative: bind each conclusion to the exact assumptions that make it identifiable, and withdraw or qualify it when those assumptions fail.

**802. Confounding sensitivity representation.** Similarity: hidden confounding may be treated as a generic caveat. Alternative: represent which unobserved dependencies could alter the result and how strong or structured they would need to be to change the conclusion.

**803. Transportability conditions.** Similarity: a causal result may be transferred between populations because the variables share names. Alternative: compare causal mechanisms, selection conditions, and population-specific dependencies before deciding which parts of the result transport.

**804. Causal query refusal with useful bounds.** Similarity: a non-identifiable query may receive either a guessed answer or a bare refusal. Alternative: return the precise source of non-identifiability and any valid bounds or conditional answers supported by the available assumptions.

### EW. Temporal logic and persistent invariants

**805. State invariants over process execution.** Similarity: process rules may describe only which transition comes next. Alternative: define properties that must remain true across every reachable state, and check transitions against those invariants.

**806. Eventually and always operators.** Similarity: temporal statements may be reduced to timestamps. Alternative: represent temporal claims such as always, eventually, until, and next as operators over state sequences, preserving their distinct logical meanings.

**807. Bounded temporal obligations.** Similarity: a requirement may say that an event must happen eventually without a deadline. Alternative: represent bounded and unbounded temporal obligations separately, including the interval in which compliance is valid.

**808. Fairness assumptions.** Similarity: an enabled action may be assumed to happen eventually. Alternative: record whether the inference depends on a fairness condition about repeated opportunities, and do not infer eventual completion when that condition is unsupported.

**809. Temporal property violation witnesses.** Similarity: a failed process check may return only a general error. Alternative: produce the shortest relevant state/event trace demonstrating the violated temporal property, with the exact condition that failed.

**810. Runtime monitor versus process model.** Similarity: the model of an allowed process may also be used as the only monitor of actual execution. Alternative: separate the normative process specification from the monitor that evaluates observations, so a flawed specification does not silently rewrite what happened.

### EX. Inference result reuse and semantic caching

**811. Proof-carrying inference cache.** Similarity: a previous answer may be reused when the query text looks similar. Alternative: cache the result together with its derivation, assumptions, evidence versions, scope, and validity conditions; reuse only when those dependencies still hold.

**812. Semantic cache keys.** Similarity: cache identity may be based on surface wording. Alternative: key reusable results by normalized meaning, variable bindings, scope, relevant context, and requested precision, while preserving distinctions that change the answer.

**813. Negative cache validity.** Similarity: a previous failed search may be remembered as proof that no result exists. Alternative: scope negative results to the searched domain, time, permissions, and completeness guarantee, and expire them when those conditions change.

**814. Cache invalidation by dependency impact.** Similarity: any knowledge update may clear every cached result. Alternative: maintain dependency links from cached conclusions to their premises and invalidate only results whose supporting dependencies changed.

**815. Approximate match versus exact reuse.** Similarity: a close semantic match may be treated as sufficient to reuse a prior conclusion. Alternative: distinguish approximate retrieval for candidate discovery from exact semantic equivalence required for conclusion reuse.

**816. Reuse of partial derivations.** Similarity: cached reasoning may be reused only as a complete answer. Alternative: preserve independently valid intermediate derivations and recompute only the portions whose assumptions or evidence have changed.

### EY. Model comparison and structural selection

**817. Complexity measured by explanatory structure.** Similarity: a model may be preferred because it has fewer parameters or shorter description length alone. Alternative: compare the number and complexity of assumptions, exceptions, unsupported dependencies, and special-case rules required to explain the observations.

**818. Predictive fit versus structural adequacy.** Similarity: a model that predicts observed cases well may be treated as structurally correct. Alternative: score predictive adequacy separately from whether the model captures the relevant entities, mechanisms, and dependency boundaries.

**819. Minimum-description preference with exception cost.** Similarity: the shortest rule set may be preferred even if it requires many exceptions. Alternative: include the representation and maintenance cost of exceptions when comparing explanations.

**820. Model selection under observational equivalence.** Similarity: a tie between models may be broken by arbitrary preference. Alternative: retain an equivalence class when evidence cannot distinguish candidates, and state which additional observation or intervention would separate them.

**821. Local model replacement.** Similarity: a failed model may require rebuilding the entire representation. Alternative: identify the smallest structural component responsible for the failure and replace it while checking dependent conclusions for invalidation.

**822. Model-selection audit trail.** Similarity: the chosen internal model may be stored without recording rejected alternatives. Alternative: retain the candidate set, comparison criteria, decisive evidence, unresolved ties, and conditions that would trigger reconsideration.

### EZ. Additional candidate architecture combinations

1. **Typed collection algebra engine:** represents sets, multisets, sequences, partial orders, and collection operations with explicit semantics and provenance.
2. **Conditional-dependency reasoner:** represents direct dependencies, context-specific independence, factorization assumptions, and explaining-away effects.
3. **Causal-identifiability engine:** distinguishes identifiable effects from observationally equivalent possibilities and returns valid bounds when point identification is unavailable.
4. **Temporal-invariant verifier:** evaluates ongoing processes against state invariants, temporal operators, fairness assumptions, and traceable violation witnesses.
5. **Proof-carrying semantic cache:** reuses prior derivations only when meaning, scope, evidence versions, and assumptions remain valid.
6. **Auditable model-selection system:** compares explanatory structure, exceptions, predictive fit, and unresolved equivalence classes, supporting local replacement.

### FA. New architecture tests

1. **Collection-type test:** apply the same operation to a set, multiset, and sequence and verify that duplicate and ordering behavior differs correctly.
2. **Partial-order test:** preserve incomparable elements rather than inventing a total order.
3. **Conditional-independence test:** verify that a dependency is ignored only under the condition that makes it irrelevant.
4. **Explaining-away test:** confirm that evidence for one sufficient cause changes the support for an alternative cause without erasing either hypothesis.
5. **Identifiability test:** return an explicit non-identifiable status when distinct causal structures fit the observations but imply different effects.
6. **Assumption-change test:** invalidate a causal conclusion when the assumption required for its identification is removed.
7. **Temporal-invariant test:** reject a transition that violates a persistent invariant even when the next-step transition rule otherwise permits it.
8. **Proof-cache test:** refuse to reuse a result after one of its supporting evidence versions or scope assumptions changes.
9. **Negative-cache test:** avoid treating an incomplete or outdated search as proof of global absence.
10. **Model-equivalence test:** preserve multiple candidate models when available evidence cannot distinguish them, and identify what would resolve the tie.

### FB. Unknowns to investigate

- How should a single inference architecture combine exact collection algebra with uncertain membership and probabilistic dependency without allowing uncertainty to alter the collection's formal semantics?
- What is the most useful representation for causal equivalence classes when multiple hidden-variable structures remain compatible with all available observations?
- How can proof-carrying result reuse remain efficient while guaranteeing that changes in scope, evidence, or assumptions cannot silently preserve an invalid conclusion?

These remain open research questions, not selected architecture decisions.

## 1AB. Twenty-third deep-ML pass: continuous inference, decision-sensitive information, semantic execution, and task scheduling

This pass explores additional internal mechanisms: inference over continuously changing state, information gathering when actions have unequal consequences, execution semantics for computational objects, and scheduling reasoning work by its effect on the final decision. These are architecture hypotheses, not implementation commitments.

### FC. Continuous and event-triggered inference

**823. Continuous-time latent state.** Similarity: internal state may update only in discrete reasoning steps. Alternative: represent selected state variables as continuous-time processes, allowing gradual change between explicit events while retaining discrete transitions where the domain requires them.

**824. Event-triggered state updates.** Similarity: every input or clock tick may trigger the same update cycle. Alternative: update a state component only when a meaningful event or threshold crossing occurs, with explicit rules for what counts as a state-changing event.

**825. Hybrid discrete-continuous state.** Similarity: a system may choose either symbolic states or continuous values as its universal representation. Alternative: combine continuous quantities with discrete modes and define the transition rules connecting them, such as a system switching from operating to failed mode when a continuous quantity crosses a boundary.

**826. Temporal resolution by phenomenon.** Similarity: all processes may be represented at one fixed temporal granularity. Alternative: assign each process a temporal resolution appropriate to its dynamics, while defining synchronization and aggregation rules when processes interact.

**827. State derivative as evidence.** Similarity: the model may reason only over observed state values. Alternative: represent rates of change and acceleration as distinct evidence, so a stable value and a rapidly changing value are not treated as equivalent.

**828. Event-triggered prediction correction.** Similarity: prediction errors may be corrected at fixed intervals. Alternative: trigger localized revision when observations violate a predicted transition or cross a meaningful uncertainty boundary, preserving unaffected state components.

### FD. Decision-sensitive information gathering

**829. Value of information by decision impact.** Similarity: information may be ranked by how much uncertainty it removes. Alternative: rank information by whether it can change the selected action or expected loss, so uncertainty reduction alone does not justify a query.

**830. Asymmetric loss representation.** Similarity: incorrect alternatives may be assigned one generic penalty. Alternative: represent distinct costs for false positives, false negatives, delay, irreversible change, and missed opportunity, and derive decisions from the applicable loss structure.

**831. Reversibility-aware action threshold.** Similarity: action confidence may use the same threshold for every action. Alternative: require stronger evidence for actions that are difficult to reverse, while permitting lower thresholds for safe, reversible probes.

**832. Value of waiting.** Similarity: delay may be treated only as lost time. Alternative: represent waiting as an option that may produce new evidence, avoid premature commitment, or incur its own time-dependent cost.

**833. Decision partition by outcome equivalence.** Similarity: every possible world may be considered separately. Alternative: group states that imply the same optimal action, focusing information gathering on distinctions that could actually change the decision.

**834. Robust action across plausible models.** Similarity: select an action using the single most likely model. Alternative: compare actions across the plausible model set, identifying choices that remain acceptable when the model is wrong and exposing unacceptable worst-case outcomes.

### FE. Computational and software semantics as internal knowledge

**835. Denotational meaning of a procedure.** Similarity: a procedure may be represented by its name, code text, or observed examples. Alternative: represent its meaning as a mapping from valid inputs and states to outputs and resulting states, with explicit preconditions and postconditions.

**836. Operational transition semantics.** Similarity: program execution may be treated as a sequence of opaque tool calls. Alternative: represent each computational step as a state transition with defined effects, so the reasoner can inspect intermediate states and explain failures.

**837. Side-effect separation.** Similarity: a function's returned value may be treated as its entire meaning. Alternative: distinguish returned values from state changes, external effects, exceptions, and resource or permission requirements.

**838. Semantic equivalence of procedures.** Similarity: two procedures may be considered equivalent when their code or names look similar. Alternative: compare their behavior over specified input domains and state assumptions, recording whether equivalence is proven, bounded, or merely observed.

**839. Undefined behavior as an explicit outcome.** Similarity: invalid or unsupported operations may be forced into a normal result or generic failure. Alternative: represent undefined, exceptional, blocked, and underspecified behavior as distinct semantic outcomes.

**840. Compositional effect reasoning.** Similarity: the effects of a composed procedure may be inferred only by executing the whole procedure. Alternative: compose declared effects and state transformations from its parts, detecting incompatible effects before execution where the contracts are sufficient.

### FF. Robustness to changing conditions at inference time

**841. Input-regime change detection.** Similarity: every unfamiliar input may be treated as ordinary uncertainty. Alternative: distinguish uncertainty within a known regime from evidence that the generating conditions have changed, and track which assumptions may no longer hold.

**842. Local versus global regime shift.** Similarity: a detected change may trigger replacement of the entire internal model. Alternative: localize change to the affected variables, relations, or environment region, preserving stable components.

**843. Inference-time adaptation boundary.** Similarity: the model may revise its representations whenever a new observation disagrees. Alternative: separate temporary context adjustment, persistent model revision, and unresolved anomaly storage, requiring different evidence thresholds for each.

**844. Shift-aware confidence.** Similarity: confidence may be calculated without considering whether the current input belongs to a familiar regime. Alternative: condition confidence on regime compatibility and expose when a conclusion relies on extrapolation beyond the model's established scope.

**845. Invariance under irrelevant environmental change.** Similarity: any contextual change may alter the inferred answer. Alternative: identify which environmental variables should be causally or semantically irrelevant to a conclusion, and test whether the inference remains invariant when those variables change.

**846. Recovery after regime reversion.** Similarity: once a model has adapted to a changed regime, it may overwrite its prior state. Alternative: preserve regime-specific models and determine when a previous regime has returned, avoiding unnecessary relearning or contradictory blended assumptions.

### FG. Reasoning-work scheduling and dependency criticality

**847. Expected decision impact scheduling.** Similarity: reasoning tasks may be scheduled by size or order of discovery. Alternative: prioritize tasks by their expected ability to change the answer, resolve a critical dependency, or prevent a high-cost error.

**848. Critical-path inference scheduling.** Similarity: all unresolved subtasks may be treated as equally urgent. Alternative: identify dependency chains whose delay blocks the final decision, and schedule critical-path tasks ahead of independent refinements.

**849. Value-aware stopping.** Similarity: reasoning may stop after a fixed number of steps or continue until no candidates remain. Alternative: stop when the expected benefit of further reasoning is lower than its cost and the remaining uncertainty cannot change the decision beyond an accepted bound.

**850. Interruptible reasoning with resumable state.** Similarity: interrupted reasoning may need to restart from the beginning. Alternative: preserve a typed checkpoint containing completed derivations, unresolved dependencies, active assumptions, and pending tasks, allowing safe resumption.

**851. Parallel task conflict prediction.** Similarity: independent-looking subtasks may be run concurrently without checking shared assumptions. Alternative: detect shared mutable hypotheses, overlapping evidence dependencies, and incompatible scope assumptions before parallel execution.

**852. Scheduling under uncertain task duration.** Similarity: tasks may be ordered using one estimated duration. Alternative: account for duration uncertainty and the value of partial results, favoring tasks that can deliver useful intermediate conclusions early.

### FH. Additional candidate architecture combinations

1. **Hybrid continuous-event reasoner:** combines continuous state trajectories with discrete event transitions and event-triggered localized updates.
2. **Decision-sensitive information engine:** selects queries and actions according to expected decision impact, asymmetric loss, reversibility, and value of waiting.
3. **Semantic execution model:** represents procedures through preconditions, postconditions, state transitions, side effects, and compositional effect contracts.
4. **Regime-aware inference system:** detects changes in input conditions, localizes affected assumptions, and separates temporary adjustment from persistent model revision.
5. **Dependency-critical scheduler:** prioritizes reasoning tasks by expected decision impact, critical-path status, and the value of partial results.
6. **Robust multi-model decision engine:** evaluates actions across plausible models, identifies decision-equivalent states, and preserves options when evidence is insufficient.

### FI. New architecture tests

1. **Hybrid-state test:** represent a continuously changing quantity that triggers a discrete mode transition at a defined boundary.
2. **Event-trigger test:** verify that an irrelevant input does not trigger an unnecessary state revision, while a meaningful threshold crossing does.
3. **Decision-information test:** prefer a query that can change the selected action over one that reduces uncertainty without affecting the decision.
4. **Reversibility test:** require stronger support for an irreversible action than for a harmless reversible probe under the same uncertainty.
5. **Procedure-semantics test:** distinguish a procedure's returned value from its side effects and resulting state.
6. **Effect-composition test:** detect incompatible side effects when composing two individually valid procedures.
7. **Regime-shift test:** identify that an input condition has changed and lower confidence only for conclusions dependent on the affected regime.
8. **Invariance test:** preserve a conclusion when a context variable changes that should be irrelevant to the underlying relation.
9. **Critical-path test:** prioritize an unresolved dependency that blocks the answer over an unrelated refinement with similar estimated effort.
10. **Resumability test:** interrupt and resume a reasoning task without duplicating completed operations or losing active assumptions.

### FJ. Unknowns to investigate

- What semantics allow continuous state evolution and discrete symbolic events to interact without discretization artifacts or ambiguous transition ownership?
- How should an AI estimate the value of information when both the outcome probabilities and the loss function are uncertain?
- What minimal checkpoint representation is sufficient to resume a complex inference safely after interruption while preserving dependency and assumption integrity?

These remain open research questions, not selected architecture decisions.

## 1AC. Twenty-fourth deep-ML pass: belief revision, typed resources, information flow, and abstraction refinement

This pass examines how an inference system should revise beliefs when premises change, reason about resources and permissions as part of meaning, control the flow of information between contexts, and refine abstractions when they hide distinctions needed for a correct conclusion.

### FK. Belief revision and nonmonotonic inference

**859. Belief revision versus belief addition.** Similarity: new information may simply be appended to the knowledge state. Alternative: distinguish adding a compatible belief from revising an existing belief when both cannot remain accepted, and record which prior commitments were displaced.

**860. Minimal-change revision.** Similarity: a contradiction may trigger broad rebuilding of the knowledge base. Alternative: revise the smallest set of dependent commitments necessary to restore consistency, while retaining unaffected beliefs and their provenance.

**861. Retraction with dependency closure.** Similarity: removing one assertion may delete only that record. Alternative: identify conclusions that depended on the retracted assertion and mark them unsupported or recompute them, without deleting conclusions that have independent support.

**862. Defeasible rules and exceptions.** Similarity: general rules may be treated as universally valid once stored. Alternative: represent defeasible rules as normally applicable defaults that can be defeated by more specific evidence, preserving the exception and the reason it overrides the default.

**863. Priority among conflicting defaults.** Similarity: conflicting defaults may be resolved by whichever rule is encountered first. Alternative: represent explicit specificity, authority, and context priorities, and retain unresolved conflicts when no justified priority determines the winner.

**864. Belief-state versioning.** Similarity: the current accepted knowledge may overwrite its earlier state. Alternative: maintain versioned belief states so an inference can be reconstructed under the assumptions and accepted claims that existed at the time.

### FL. Typed resources, ownership, and permissions

**865. Linear resource semantics.** Similarity: every object or capability may be freely copied and reused in reasoning. Alternative: mark resources that must be consumed exactly once, such as a unique authorization token or one-time commitment, and reject derivations that duplicate or discard them improperly.

**866. Affine resource semantics.** Similarity: resources may either be reusable or strictly single-use. Alternative: support resources that may be used at most once but can remain unused, distinguishing them from both unrestricted and exactly-once resources.

**867. Ownership transfer as a state change.** Similarity: ownership may be represented as a static relation. Alternative: model transfer as an event with preconditions, authorization, prior owner, new owner, and resulting state, preventing simultaneous incompatible ownership claims.

**868. Borrowing and temporary access.** Similarity: access may be treated as equivalent to ownership. Alternative: represent temporary borrowing with scope, permitted operations, expiry, and return conditions, while preserving the owner's underlying claim.

**869. Capability-scoped reasoning.** Similarity: a reasoner may assume that because an action is technically possible, it is permitted. Alternative: bind each proposed operation to an explicit capability and scope, distinguishing knowledge of an action from authorization to perform it.

**870. Permission revocation propagation.** Similarity: revoking a permission may affect only future action requests. Alternative: trace active tasks and derived capabilities that rely on the permission, then suspend or invalidate affected operations without disturbing unrelated work.

### FM. Information-flow boundaries and context isolation

**871. Information-flow labels.** Similarity: stored facts may be treated as equally shareable once known. Alternative: attach source and handling labels to information and enforce which contexts, tasks, or outputs may receive it.

**872. Noninterference between isolated contexts.** Similarity: separate workspaces may be assumed independent because they have different names. Alternative: define which information flows are permitted and test whether changes in a restricted context can influence an output in a context that must remain isolated.

**873. Controlled declassification.** Similarity: information may either remain private or be shared in full. Alternative: permit an explicit transformation that releases only an approved summary or property, preserving the distinction between authorized disclosure and accidental leakage.

**874. Derived-information taint.** Similarity: a transformed or summarized fact may lose the restrictions of its source. Alternative: propagate information-flow labels through derivations so paraphrases, aggregates, and inferred attributes retain applicable restrictions.

**875. Cross-context identity separation.** Similarity: matching names or identifiers may cause records from separate contexts to be merged. Alternative: require evidence and authorization for identity linkage, maintaining separate entities when cross-context equivalence is not established.

**876. Output-channel policy checking.** Similarity: policy may be checked only when information is first stored. Alternative: evaluate the destination and audience at release time, because a fact permitted in one internal context may be impermissible in another output channel.

### FN. Abstraction refinement and precision control

**877. Counterexample-guided abstraction refinement.** Similarity: an abstract model may be made more detailed whenever it seems insufficient. Alternative: refine only after a concrete counterexample shows that the abstraction merged states whose distinction changes a conclusion.

**878. Spurious counterexample detection.** Similarity: every abstract counterexample may be treated as a real failure. Alternative: check whether the counterexample corresponds to a realizable concrete state sequence; if not, refine the abstraction rather than changing the underlying model.

**879. Predicate discovery for refinement.** Similarity: refinement may add arbitrary detail to separate two cases. Alternative: identify the smallest meaningful predicate or relation that distinguishes the conflicting cases and incorporate that distinction into the abstract state.

**880. Precision budget by consequence.** Similarity: every representation may use the same level of detail. Alternative: preserve finer distinctions where they can change a high-consequence conclusion and use coarser abstractions where differences are decision-irrelevant.

**881. Abstraction soundness contracts.** Similarity: an abstract representation may be trusted because it has worked on prior examples. Alternative: declare which concrete properties the abstraction preserves and refuse conclusions that require properties outside that guarantee.

**882. Refinement termination criteria.** Similarity: repeated refinement may continue indefinitely or stop after a fixed number of changes. Alternative: define progress measures, resource bounds, and an explicit unresolved result when no adequate abstraction is found within those limits.

### FO. Semantic grounding through affordances and constraints

**883. Affordance as a relation among agent, object, and conditions.** Similarity: an object may have a fixed list of possible actions. Alternative: represent an affordance as conditional on the object's state, the acting agent's capabilities, surrounding conditions, and the intended outcome.

**884. Capability versus affordance.** Similarity: an available action may be confused with an action an agent can perform. Alternative: distinguish what the environment makes possible from what a particular agent is physically, cognitively, and permissibly able to do.

**885. Functional role under changed conditions.** Similarity: an object's function may be stored as a permanent label. Alternative: represent function as a role supported by structure and context, allowing the same object to serve different functions without changing its physical identity.

**886. Constraint-based affordance verification.** Similarity: an action may be considered possible because it is linguistically plausible. Alternative: test the action against geometry, physical constraints, agent capability, and environmental conditions before treating it as executable.

**887. Failed affordance as evidence.** Similarity: an unsuccessful action may be recorded only as a failed attempt. Alternative: use the failure to update the specific capability or environmental constraint implicated, without generalizing beyond the evidence.

**888. Affordance transfer boundary.** Similarity: an action learned for one object may be transferred to another based on appearance. Alternative: transfer only when the relevant functional structure and operating conditions correspond, and retain uncertainty where hidden physical differences matter.

### FP. Additional candidate architecture combinations

1. **Versioned belief-revision engine:** supports minimal-change updates, defeasible rules, explicit priorities, retraction, and historical reconstruction of accepted knowledge.
2. **Typed resource-and-capability reasoner:** models linear and affine resources, ownership, borrowing, authorization, and permission revocation as semantic state.
3. **Information-flow inference system:** propagates handling labels through derivations and enforces isolation, controlled disclosure, and destination-aware output checks.
4. **Counterexample-guided abstraction engine:** refines representations only when concrete counterexamples expose a decision-relevant loss of distinction.
5. **Affordance-grounded action model:** evaluates possible actions through agent capabilities, object state, environmental constraints, and functional roles.
6. **Unified state-integrity architecture:** combines versioned beliefs, resource ownership, information-flow labels, and abstraction contracts so each inference carries its relevant validity conditions.

### FQ. New architecture tests

1. **Minimal-revision test:** introduce one conflicting fact and verify that only the necessary dependent beliefs are revised.
2. **Retraction test:** remove a premise and invalidate conclusions that rely solely on it while retaining independently supported conclusions.
3. **Default-exception test:** apply a general default, then introduce a more specific exception and verify that the exception defeats only the appropriate conclusion.
4. **Linear-resource test:** reject a derivation that uses a single-use resource twice.
5. **Ownership-transfer test:** prevent two incompatible owners from being asserted after a completed transfer.
6. **Information-flow test:** ensure a restricted source fact cannot influence a protected output through an indirect summary.
7. **Context-isolation test:** change information in one isolated workspace and verify that a prohibited workspace's outputs remain unchanged.
8. **Abstraction-refinement test:** detect a spurious abstract counterexample and refine only the predicate needed to distinguish the concrete cases.
9. **Affordance test:** distinguish an action that is possible for the environment from one that the current agent is capable and authorized to perform.
10. **Affordance-transfer test:** refuse to transfer an action to a visually similar object when its functional constraints differ.

### FR. Unknowns to investigate

- How can belief revision minimize unnecessary change when multiple inconsistent claims have independent provenance and different degrees of defeasibility?
- What formal information-flow model can preserve useful cross-context abstraction while preventing restricted source details from leaking through derived conclusions?
- How can an AI discover the right abstraction predicates automatically while guaranteeing that refinement preserves every property required by the current decision?

These remain open research questions, not selected architecture decisions.

## 1AD. Twenty-fifth deep-ML pass: topological representations, vagueness, measurement semantics, and branching identity

This pass investigates structural properties that are not captured by ordinary similarity scores or flat symbolic records: connectedness and holes in conceptual spaces, gradual category boundaries, the meaning of measurements, identity through branching histories, and the conditions under which a statement is truth-apt.

### FS. Topological structure in representations

**895. Connectedness as semantic structure.** Similarity: concepts may be organized only by pairwise similarity. Alternative: represent connected regions and disconnected components in a conceptual space, distinguishing a continuous family of related states from separate clusters that happen to share local features.

**896. Holes and excluded regions.** Similarity: a representation may describe only which states are nearby. Alternative: preserve holes and forbidden regions in the space, allowing the reasoner to distinguish a continuous path around an exclusion from a direct path through an impossible state.

**897. Topological continuity under transformation.** Similarity: a transformed representation may be considered equivalent when individual values remain close. Alternative: test whether connectedness, boundaries, and component structure are preserved, identifying transformations that collapse distinctions or introduce false connections.

**898. Local neighborhoods versus global structure.** Similarity: local similarity may be assumed to describe the whole conceptual organization. Alternative: represent local neighborhoods separately from global connectivity, detecting cases where every local region appears ordinary but the overall structure has a meaningful global property.

**899. Boundary topology for category membership.** Similarity: category membership may be a hard label or a scalar similarity. Alternative: represent interior, exterior, and boundary regions, allowing boundary cases to remain explicitly unresolved when the category definition does not settle them.

**900. Topological mismatch detection.** Similarity: two representations may be aligned by matching their elements. Alternative: compare their connected components, cycles, and boundary structure, detecting when an apparent element-by-element mapping destroys important relationships.

### FT. Vagueness and graded predicates

**901. Predicate vagueness versus uncertainty.** Similarity: an unclear category boundary may be represented as low confidence. Alternative: distinguish uncertainty about the facts from vagueness in the predicate itself, since more evidence may resolve the former without resolving the latter.

**902. Context-sensitive thresholds.** Similarity: a graded predicate may use one universal cutoff. Alternative: represent the comparison class and context that determine its threshold, such as what counts as tall relative to a population or task.

**903. Borderline truth values.** Similarity: every proposition may be forced into true or false. Alternative: permit a designated borderline status when the predicate's application is genuinely unsettled, without confusing borderline status with missing evidence.

**904. Sorites-resistant category reasoning.** Similarity: repeated tiny changes may be treated as preserving category membership indefinitely. Alternative: track cumulative changes and explicit category criteria, preventing a chain of individually small steps from silently overriding the category's defining boundary.

**905. Predicate precisification.** Similarity: a vague term may be assigned one arbitrary precise definition. Alternative: preserve a family of admissible precise interpretations and determine which conclusions hold across all of them.

**906. Graded relation composition.** Similarity: graded relations may be combined using one generic multiplication or averaging rule. Alternative: choose composition semantics appropriate to the relation, distinguishing degrees of similarity, compatibility, preference, and evidential support.

### FU. Measurement and quantity meaning

**907. Measurand identity.** Similarity: a numerical value may be stored with a unit and assumed to identify what was measured. Alternative: represent the target property, measurement procedure, reference conditions, and operational definition, so numerically equal readings are not mistaken for the same quantity.

**908. Measurement model versus measured value.** Similarity: the recorded number may be treated as the property itself. Alternative: distinguish the latent quantity from the instrument or procedure that estimates it, including calibration, resolution, and known measurement limitations.

**909. Measurement uncertainty decomposition.** Similarity: all uncertainty may be compressed into one error margin. Alternative: distinguish random variation, systematic bias, calibration uncertainty, resolution limits, and model uncertainty, preserving which components can be reduced or corrected.

**910. Comparability of measurements.** Similarity: values with the same unit may be compared directly. Alternative: require compatible measurands, reference conditions, and measurement definitions before treating values as comparable.

**911. Derived quantity provenance.** Similarity: a calculated quantity may be stored without its measurement dependencies. Alternative: retain the formula, source measurements, unit transformations, and uncertainty propagation so later corrections can update dependent quantities.

**912. Qualitative versus quantitative evidence.** Similarity: qualitative observations may be forced into numeric scores. Alternative: preserve ordinal, categorical, interval, and ratio information as distinct measurement scales, and permit only operations valid for each scale.

### FV. Identity across branching and alternative histories

**913. Branch-relative entity identity.** Similarity: an entity may be assigned one identity across every hypothetical continuation. Alternative: represent identity relative to a history branch when alternatives describe mutually exclusive continuations, preventing incompatible future states from being merged.

**914. Shared past and divergent futures.** Similarity: two hypothetical histories may be represented as unrelated timelines. Alternative: share the common prefix and explicitly branch only where their events differ, preserving which facts are common to all continuations.

**915. Branch merge conditions.** Similarity: alternative histories may be merged when they later reach similar states. Alternative: define merge conditions over relevant state variables, causal history, and identity commitments, and preserve distinctions that remain consequential.

**916. Counterfactual entity correspondence.** Similarity: an entity in a hypothetical world may be assumed identical to a real-world entity because it has the same label. Alternative: represent counterpart correspondence with explicit preserved properties and altered properties, without asserting literal identity across incompatible worlds.

**917. History-relative truth.** Similarity: a proposition may be assigned one truth value across all possible continuations. Alternative: index propositions by history and time, distinguishing what is true on every branch from what is true only on selected branches.

**918. Branch uncertainty versus event uncertainty.** Similarity: uncertainty about which future occurs may be combined with uncertainty about what happened. Alternative: represent uncertainty over alternative histories separately from uncertainty about observations within each history.

### FW. Truth conditions and semantic well-formedness

**919. Truth-aptness checking.** Similarity: every grammatical sentence may be treated as a proposition that can be true or false. Alternative: check whether its terms are defined, its arguments are correctly typed, and its presuppositions are satisfied before assigning a truth status.

**920. Partial predicates.** Similarity: a predicate may be assumed to apply to every possible input. Alternative: represent its domain of definition explicitly and distinguish false application from undefined application.

**921. Presupposition failure as a separate status.** Similarity: a statement with an unsatisfied presupposition may be treated as false. Alternative: represent presupposition failure independently from falsity, preserving the difference between a false claim and a claim whose required context is absent.

**922. Truth conditions under incomplete interpretation.** Similarity: an ambiguous expression may be assigned one truth value before its interpretation is resolved. Alternative: evaluate the proposition under each admissible interpretation and report whether it is true under all, false under all, or interpretation-dependent.

**923. Semantic composition with type constraints.** Similarity: grammatical composition may be accepted whenever phrases can be concatenated. Alternative: require semantic argument types to match during composition, detecting category errors before generating a proposition.

**924. Undefined reference versus unknown referent.** Similarity: a name that cannot be resolved may be stored as an unknown entity. Alternative: distinguish a referent that exists but is not identified from a malformed or contextually unavailable reference that denotes nothing in the current interpretation.

### FX. Additional candidate architecture combinations

1. **Topological concept-space engine:** represents connected regions, holes, boundaries, and global structure, and checks whether transformations preserve them.
2. **Vagueness-aware semantic reasoner:** separates predicate vagueness from factual uncertainty and evaluates conclusions across admissible precisifications.
3. **Measurement-semantics engine:** models measurands, measurement procedures, uncertainty components, valid comparison conditions, and derivation provenance.
4. **Branching-history reasoner:** shares common history prefixes, tracks branch-relative identity, and evaluates propositions across alternative continuations.
5. **Truth-condition validator:** checks definedness, presuppositions, type correctness, reference status, and interpretation-dependent truth before committing to an answer.
6. **Unified semantic status architecture:** distinguishes true, false, borderline, unknown, undefined, presupposition-failed, and interpretation-dependent results with explicit rules for composition.

### FY. New architecture tests

1. **Topological-hole test:** distinguish two conceptual regions separated by an excluded state even when local similarity is high.
2. **Topology-preservation test:** detect a transformation that merges disconnected components or collapses a meaningful hole.
3. **Vagueness test:** distinguish a borderline predicate application from a low-confidence factual observation.
4. **Precisiﬁcation test:** identify conclusions that hold under every admissible precise interpretation versus conclusions that depend on the chosen boundary.
5. **Measurement-comparability test:** refuse direct comparison of equal-unit values when their measurands or reference conditions differ.
6. **Uncertainty-decomposition test:** update a derived measurement when systematic calibration bias changes without erasing independent random uncertainty.
7. **Branch-identity test:** preserve common past facts while keeping mutually exclusive future identities distinct.
8. **History-truth test:** distinguish a proposition true on every possible continuation from one true only on a subset of branches.
9. **Truth-aptness test:** classify a statement with an undefined predicate application separately from a false statement.
10. **Presupposition test:** return presupposition failure rather than falsehood when the required referent or context does not exist.

### FZ. Unknowns to investigate

- Which topological properties of a learned conceptual space correspond to stable semantic distinctions, rather than artifacts of the chosen representation?
- How can a reasoner choose useful precisifications for vague concepts without hiding genuine disagreement about category boundaries?
- What is the right identity semantics for entities across hypothetical branches when some properties are shared, others diverge, and later histories may reconverge?

These remain open research questions, not selected architecture decisions.

## 1AE. Twenty-sixth deep-ML pass: strategic interaction, probabilistic programs, belief geometry, and compositional protocols

This pass explores inference structures for interacting decision-makers, executable probabilistic models, geometry over uncertainty distributions, and communication protocols whose meaning depends on the legal sequence of moves. The proposals are about model representation and inference, not training procedures or hardware.

### GA. Strategic interaction and equilibrium reasoning

**931. Strategy profiles rather than isolated actions.** Similarity: an agent may evaluate its own available actions independently. Alternative: represent a strategy profile containing the choices of all relevant participants, so an action is evaluated in relation to the others' possible responses.

**932. Best-response structure.** Similarity: a preferred action may be selected from a fixed ranking. Alternative: represent each participant's best response as conditional on the strategies of others, and identify profiles in which unilateral changes no longer improve the relevant objective.

**933. Equilibrium multiplicity.** Similarity: a game model may return one equilibrium as if it were uniquely implied. Alternative: preserve all supported equilibria, distinguish their assumptions, and identify what additional selection principle would be required to choose among them.

**934. Correlated strategy recommendations.** Similarity: participants' strategies may be modeled as independent choices. Alternative: represent a shared signal or coordination device that induces correlated choices, and verify whether following each recommendation is rational given the information available to that participant.

**935. Strategic externalities.** Similarity: an action's value may be measured only by its direct effect on the acting agent. Alternative: represent how the action changes other participants' outcomes and future incentives, including effects that feed back into the original agent's options.

**936. Equilibrium robustness.** Similarity: an equilibrium may be accepted because it satisfies the model's exact assumptions. Alternative: test whether it survives small changes in beliefs, payoffs, available actions, or participant composition, and report which assumptions are structurally decisive.

### GB. Knowledge and information in strategic settings

**937. Information partitions per participant.** Similarity: all participants may be assumed to know the same state. Alternative: represent which states each participant can distinguish, preventing the reasoner from assigning an agent knowledge that its information does not support.

**938. Higher-order beliefs.** Similarity: a model may track what each participant believes about the world. Alternative: represent beliefs about other participants' beliefs, with explicit depth limits and a distinction between known, inferred, and merely possible belief hierarchies.

**939. Common knowledge as a fixed-point condition.** Similarity: a fact may be called common knowledge when everyone knows it. Alternative: require the recursively stronger condition that everyone knows everyone knows it, continuing through the defined epistemic closure rather than stopping at first-order knowledge.

**940. Signaling versus information transfer.** Similarity: a message may be treated as a direct statement of private information. Alternative: model messages as strategic signals whose meaning depends on incentives, credibility, available alternatives, and the receiver's interpretation of the sender's motives.

**941. Private information and incentive compatibility.** Similarity: an agent may be assumed to reveal its private type truthfully when asked. Alternative: evaluate whether truthful reporting is actually incentive-compatible under the mechanism, and preserve possible strategic misreporting when it is not.

**942. Knowledge change after public events.** Similarity: a public announcement may update only the factual record. Alternative: update every participant's information partition and higher-order beliefs according to what the event makes mutually observable.

### GC. Probabilistic program semantics

**943. Random choice as an explicit semantic operation.** Similarity: uncertainty may be attached to a final answer after deterministic reasoning. Alternative: represent random choices inside the computation itself, so uncertainty over execution paths and outputs is part of the model's semantics.

**944. Program trace distributions.** Similarity: a probabilistic computation may be summarized only by its output distribution. Alternative: retain distributions over execution traces, allowing the reasoner to distinguish different internal paths that produce the same output.

**945. Conditioning as trace reweighting.** Similarity: observing evidence may be treated as an ordinary state update. Alternative: represent conditioning as changing the relative weight of compatible execution traces, preserving which assumptions and random choices explain the observation.

**946. Stochastic procedure composition.** Similarity: probabilistic procedures may be combined by multiplying their output probabilities without regard to shared random variables. Alternative: compose them with explicit dependency on shared randomness, conditional inputs, and execution order to avoid false independence.

**947. Marginalization with retained dependencies.** Similarity: removing an internal variable may be treated as deleting it from the model. Alternative: marginalize it while preserving the induced dependencies among remaining variables, so hidden intermediate causes are not mistaken for independence.

**948. Program equivalence under probability semantics.** Similarity: two stochastic procedures may be considered equivalent when their average outputs match. Alternative: compare their full output and trace distributions under the same input conditions, distinguishing equal means from equivalent behavior.

### GD. Geometry of beliefs and probability distributions

**949. Belief distributions as geometric objects.** Similarity: a probability distribution may be treated as a flat table of values. Alternative: represent distributions in a space with defined notions of distance, curvature, and local change, allowing inference to reason about how beliefs differ structurally.

**950. Divergence choice by inference purpose.** Similarity: one generic distance may compare every pair of distributions. Alternative: select a divergence according to the intended question, distinguishing penalties for missing support, assigning excess probability, or shifting mass between nearby outcomes.

**951. Belief update path.** Similarity: only the prior and posterior distributions may be retained. Alternative: represent the update path and intermediate constraints, making visible whether a large posterior change came from strong evidence, a restrictive assumption, or a modeling discontinuity.

**952. Distribution support mismatch.** Similarity: two distributions may be compared numerically even when one assigns zero probability to outcomes the other considers possible. Alternative: detect support mismatch explicitly and distinguish impossible-under-model outcomes from merely unlikely outcomes.

**953. Aggregation of incompatible beliefs.** Similarity: multiple probability distributions may be averaged into one consensus. Alternative: preserve the source distributions and their assumptions, and combine them only under an explicit pooling rule whose interpretation is known.

**954. Belief geometry under reparameterization.** Similarity: a change of coordinates may alter the apparent distance between beliefs. Alternative: use comparison measures with the required invariance properties, so a harmless reparameterization does not create an artificial change in uncertainty.

### GE. Communication protocols and legal move structure

**955. Protocol state as part of meaning.** Similarity: a message may be interpreted independently of the exchange in which it appears. Alternative: represent the current protocol state, including which messages or actions are legal next, so the same message can have different force at different stages.

**956. Speech acts as state transitions.** Similarity: questions, offers, acceptances, and commitments may be stored as text labels. Alternative: model them as operations that create, discharge, or modify conversational obligations and permitted next moves.

**957. Protocol violation versus semantic disagreement.** Similarity: an unexpected reply may be classified as misunderstanding. Alternative: distinguish a reply that violates the interaction protocol from one that follows the protocol but expresses a different belief or interpretation.

**958. Nested interaction protocols.** Similarity: an embedded negotiation or procedure may share the outer conversation's state. Alternative: give nested interactions their own scoped protocol state, with explicit rules for which commitments and permissions cross the boundary.

**959. Protocol recovery after interruption.** Similarity: a broken exchange may restart from the beginning or continue from the last text message. Alternative: recover from a protocol checkpoint that records pending offers, unresolved questions, accepted commitments, and legal next actions.

**960. Protocol equivalence and refinement.** Similarity: two interaction protocols may be considered equivalent when they contain similar steps. Alternative: compare their permitted traces and observable commitments, determining whether one safely refines the behavior of the other.

### GF. Additional candidate architecture combinations

1. **Strategic equilibrium reasoner:** represents strategy profiles, best responses, multiple equilibria, correlated recommendations, and robustness to changed assumptions.
2. **Epistemic interaction model:** tracks participant-specific information, higher-order beliefs, common knowledge, signaling, and incentive-compatible communication.
3. **Probabilistic program reasoner:** models random choices, trace distributions, conditioning, stochastic composition, and equivalence of probabilistic computations.
4. **Belief-geometry engine:** compares distributions using purpose-appropriate divergences, support analysis, update paths, and invariant representations.
5. **Compositional protocol reasoner:** interprets messages as legal state transitions within nested interaction protocols and supports explicit recovery.
6. **Unified interactive inference model:** combines strategic beliefs, probabilistic execution, and protocol state while keeping their semantics and assumptions separate.

### GG. New architecture tests

1. **Equilibrium-multiplicity test:** preserve two valid equilibria rather than silently selecting one without a declared selection rule.
2. **Information-partition test:** prevent an agent from knowing a hidden state that its observations cannot distinguish.
3. **Common-knowledge test:** distinguish universal first-order knowledge from recursively established common knowledge.
4. **Signaling test:** detect when a message's evidential meaning changes because the sender has an incentive to misrepresent private information.
5. **Probabilistic-trace test:** distinguish two computations with the same output mean but different trace or output distributions.
6. **Shared-randomness test:** avoid treating two stochastic operations as independent when they depend on the same random choice.
7. **Support-mismatch test:** flag a posterior assigning zero support to an outcome that the prior model allowed, rather than hiding the discontinuity in a distance score.
8. **Reparameterization test:** preserve belief comparisons under a coordinate change when the chosen divergence should be invariant.
9. **Protocol-state test:** reject an acceptance message when no corresponding offer is pending, while distinguishing this from a valid disagreement.
10. **Protocol-recovery test:** resume an interrupted nested exchange without duplicating commitments or losing the legal next-move constraints.

### GH. Unknowns to investigate

- How can an AI reason about higher-order beliefs and common knowledge without requiring an unbounded hierarchy of nested belief representations?
- Which probabilistic program semantics preserve enough execution-trace information for explanation while still permitting useful abstraction and composition?
- How should belief distributions from agents with different assumptions be compared or combined without falsely implying that they share one probability model?

These remain open research questions, not selected architecture decisions.

## 1AF. Twenty-seventh deep-ML pass: dependent meaning, order structures, recursion, and semantic change

This pass examines model architectures that represent meaning through type dependencies, ordered information states, recursive definitions, and explicit changes to the concepts used by inference. The focus remains on internal representation and inference-time operations, not training, datasets, hardware, or deployment.

### GI. Dependent types and proof-relevant meaning

**961. Values indexed by their guarantees.** Similarity: a value may be stored separately from statements about what is known to hold for it. Alternative: represent a value together with a type indexed by verified properties, so operations can require the guarantees they actually depend on.

**962. Proof-relevant distinctions.** Similarity: two claims with the same conclusion may be collapsed as duplicates. Alternative: retain the distinct evidence or derivation objects that establish the conclusion when their provenance affects what later operations are allowed to do.

**963. Refinement types for inferred entities.** Similarity: an entity may receive a broad type even after enough evidence supports narrower constraints. Alternative: refine its type as constraints are established, while retaining the conditions under which each refinement is valid.

**964. Dependent operation signatures.** Similarity: an operation may accept any object of a broad category and validate details afterward. Alternative: define its input and output types in terms of the actual input properties, making invalid combinations unrepresentable within the operation's declared semantics.

**965. Existential information hiding.** Similarity: an object may expose every internal detail to every reasoning component. Alternative: expose an abstract interface that guarantees certain properties while hiding the representation details that are irrelevant or unavailable to the caller.

**966. Proof erasure versus proof retention.** Similarity: verification evidence may always be retained or always discarded after a result is accepted. Alternative: erase derivations when only the result matters, but retain proof objects when future reasoning must inspect assumptions, trust boundaries, or derivation structure.

### GJ. Order structures and information refinement

**967. Information states as a partial order.** Similarity: knowledge states may be compared by a single confidence score. Alternative: order states by information refinement, allowing two states to be incomparable when each contains distinctions or facts absent from the other.

**968. Monotone inference operators.** Similarity: an inference step may arbitrarily replace its input state. Alternative: characterize operators by whether adding compatible information preserves or strengthens their conclusions, and isolate operations that intentionally retract or revise beliefs.

**969. Least and greatest fixed-point meanings.** Similarity: recursive definitions may be resolved by stopping when a repeated value appears. Alternative: define recursive semantics through least or greatest fixed points, distinguishing properties established by finite evidence from properties sustained by potentially infinite behavior.

**970. Lattice joins with conflict preservation.** Similarity: combining two knowledge states may overwrite one with the other or force a single consensus. Alternative: use a join operation that preserves both contributions and records conflict when the information order does not justify choosing one.

**971. Widening versus lossless refinement.** Similarity: an inference engine may keep expanding detail until it becomes intractable, or simplify without recording what was lost. Alternative: use explicit widening operations that guarantee a tractable over-approximation and label the distinctions that were sacrificed.

**972. Abstract interpretation with concrete witnesses.** Similarity: an abstract conclusion may be treated as if it described one exact real state. Alternative: attach the set or conditions of concrete states represented by the abstraction, and retrieve witnesses when a decision requires more precision.

### GK. Recursive definitions and infinite structures

**973. Inductive versus coinductive meaning.** Similarity: all recursively defined structures may be interpreted by the same termination-based rule. Alternative: use inductive semantics for objects justified by finite construction and coinductive semantics for behaviors justified by ongoing observation or productive continuation.

**974. Productive recursion.** Similarity: a recursive process may be accepted because it eventually returns a result in tested cases. Alternative: require each recursive step to produce observable structure or make measurable progress, preventing an apparently valid definition from hiding an unproductive loop.

**975. Guarded self-reference.** Similarity: every self-reference may be rejected as circular. Alternative: distinguish guarded recursion, where each reference is protected by a meaningful constructor or delay, from unguarded circular definitions that provide no independent semantic content.

**976. Recursive queries over cyclic knowledge.** Similarity: graph traversal may stop at any previously visited node. Alternative: interpret cyclic recursive queries using explicit semantics for reachability, repeated paths, and fixed-point accumulation, so cycle detection does not accidentally discard valid results.

**977. Infinite behavior through finite observations.** Similarity: an ongoing process may be summarized from one finite snapshot. Alternative: represent observable prefixes and continuation constraints, distinguishing what has already happened from what the process is guaranteed or merely able to do next.

**978. Termination, divergence, and partial results.** Similarity: an operation may return either an answer or an error. Alternative: represent successful completion, divergence, and meaningful partial progress as distinct outcomes, allowing downstream reasoning to use partial results without mistaking them for completion.

### GL. Multi-valued semantics and controlled inconsistency

**979. Truth status beyond true and false.** Similarity: every proposition may be forced into a binary truth value. Alternative: represent states such as unknown, inconsistent, or not applicable separately, with explicit rules for how each status affects inference.

**980. Local paraconsistent reasoning.** Similarity: one contradiction may invalidate an entire knowledge base or be silently resolved. Alternative: contain inconsistent premises locally so unrelated conclusions remain usable while dependent conclusions carry the conflict.

**981. Evidence for both polarities.** Similarity: positive and negative evidence may compete for one confidence score. Alternative: track support for a proposition and support for its negation independently, preserving the difference between lack of evidence and evidence on both sides.

**982. Designated truth for task-specific logic.** Similarity: every reasoning task may use one universal definition of an acceptable conclusion. Alternative: declare which truth statuses count as designated for a particular operation, while keeping the underlying status distinctions intact.

**983. Undefinedness versus contradiction.** Similarity: a failed predicate evaluation may be treated as false or inconsistent. Alternative: distinguish missing domain, undefined operation, contradictory evidence, and ordinary falsity so each can trigger the appropriate repair.

**984. Logic boundaries between components.** Similarity: specialist components may exchange conclusions without declaring their logical assumptions. Alternative: label the logic and truth-status semantics of each component, requiring explicit translation rules when conclusions cross between them.

### GM. Semantic evolution and compatibility

**985. Concept versions with explicit lineage.** Similarity: a changed definition may overwrite the old concept. Alternative: create a new semantic version linked to its predecessor, preserving which historical conclusions depended on the earlier definition.

**986. Meaning migration as a checked transformation.** Similarity: stored facts may be relabeled when a schema or concept changes. Alternative: define a migration that transforms, rejects, or quarantines each affected fact according to whether its original meaning is preserved.

**987. Backward compatibility of inference rules.** Similarity: a new rule may be assumed compatible because it accepts the same input format. Alternative: compare its conclusions and side effects against the prior rule over the old rule's valid domain, identifying semantic incompatibilities.

**988. Concept splits with partition evidence.** Similarity: a broad category may be divided by assigning examples to new labels. Alternative: represent the partition criterion, ambiguous boundary cases, and evidence for each assignment, retaining the parent category as a historical or broader concept.

**989. Concept merges with preserved distinctions.** Similarity: two related concepts may be merged into one identifier. Alternative: create a shared superconcept while retaining the original distinctions as refinements, preventing a convenient merge from erasing operational differences.

**990. Dependent fact invalidation.** Similarity: changing a definition may leave all previously derived facts active. Alternative: track which conclusions depend on the changed semantic component and selectively re-evaluate only those whose justification may no longer hold.

### GN. Semantic interfaces and compositional guarantees

**991. Contracts for inference components.** Similarity: a component may be judged by whether it returns a plausible output. Alternative: specify preconditions, postconditions, preserved invariants, and declared uncertainty so its outputs can be composed safely with other components.

**992. Composition by guarantee intersection.** Similarity: combined components may inherit the strongest guarantee claimed by any one component. Alternative: derive the combined guarantee only from properties that all relevant interfaces jointly establish.

**993. Failure semantics as part of an interface.** Similarity: components may return generic failure values that callers interpret inconsistently. Alternative: expose typed failure conditions, including violated preconditions, insufficient evidence, unsupported inputs, and internal non-completion.

**994. Semantic adapters with explicit loss.** Similarity: incompatible representations may be translated as if conversion were exact. Alternative: make adapters declare which distinctions they preserve, approximate, or discard, and prevent downstream components from relying on erased distinctions.

**995. Capability-specific interfaces.** Similarity: every component may expose one broad interface regardless of its actual reasoning capability. Alternative: expose narrow interfaces for distinct operations, allowing callers to determine whether a component can prove, estimate, compare, explain, or merely retrieve a result.

**996. Compositional verification boundaries.** Similarity: a final answer may be checked only after the entire reasoning chain completes. Alternative: verify local component contracts at each composition boundary and retain a compact chain of guarantees supporting the final result.

### GO. Additional candidate architecture combinations

1. **Dependent-semantic engine:** represents values with proof-relevant refinements, dependent operation signatures, and controlled abstraction boundaries.
2. **Ordered-information reasoner:** models partial orders, monotone inference, lattice joins, fixed points, and explicit widening.
3. **Coinductive process model:** distinguishes finite construction from ongoing behavior and represents guarded recursion, productive observations, and partial outcomes.
4. **Paraconsistent evidence engine:** tracks positive and negative support independently and contains contradictions within their actual dependency scope.
5. **Versioned semantic knowledge system:** evolves concepts through explicit lineage, checked migrations, compatibility tests, and dependent-fact revalidation.
6. **Contract-composed inference architecture:** connects specialist reasoners through typed guarantees, explicit failure semantics, and loss-aware adapters.

### GP. New architecture tests

1. **Dependent-type test:** reject an operation when its required input property has not been established, even if the broad input category matches.
2. **Proof-relevance test:** preserve two distinct derivations of the same conclusion when their assumptions differ and later trust decisions depend on those assumptions.
3. **Partial-order test:** retain two incomparable information states instead of forcing them into a misleading scalar ranking.
4. **Fixed-point test:** distinguish a least-fixed-point result from a greatest-fixed-point result for the same recursive relation.
5. **Productivity test:** detect a recursive definition that repeats without producing observable structure.
6. **Cyclic-query test:** correctly compute a recursive reachability result in a graph containing cycles without losing valid reachable nodes.
7. **Contradiction-containment test:** preserve an unrelated valid conclusion when a separate region of the knowledge base contains conflicting evidence.
8. **Polarity-evidence test:** distinguish no evidence for either polarity from simultaneous evidence supporting a proposition and its negation.
9. **Semantic-migration test:** change a concept definition and revalidate dependent facts without silently rewriting historical claims.
10. **Interface-composition test:** refuse to claim a guarantee in the final result when one component's adapter discarded a distinction required by that guarantee.

### GQ. Unknowns to investigate

- Which dependent-type and proof-relevance mechanisms provide useful guarantees without making ordinary inference representations excessively rigid?
- How can a practical reasoner combine partial orders, fixed-point semantics, and controlled widening while keeping the meaning of approximations inspectable?
- What is the most reliable way to evolve concepts and inference interfaces while preserving historical truth and preventing invalid conclusions from surviving semantic changes?

These remain open research questions, not selected architecture decisions.

## 1AG. Twenty-eighth deep-ML pass: provenance algebra, missing-value semantics, linear resources, effects, causal abstraction, and argumentation

This pass investigates less commonly separated foundations of inference: algebraic provenance, the semantics of incomplete records, one-use and consumable information, effects of reasoning operations, abstraction across causal mechanisms, and formal acceptance of competing arguments. These are model and inference questions, not training or hardware proposals.

### GR. Algebraic provenance and derivation semantics

**997. Provenance as an algebraic expression.** Similarity: a conclusion may carry a flat list of sources. Alternative: represent how source facts combine through explicit provenance expressions, distinguishing conclusions that require all premises from those supported by alternative derivations.

**998. Alternative derivations versus joint premises.** Similarity: multiple supporting records may be counted as interchangeable evidence. Alternative: encode whether support is disjunctive (either derivation suffices) or conjunctive (all premises are required), preserving the logical structure of support.

**999. Provenance under query composition.** Similarity: a derived answer may inherit source labels without reflecting the query operations that produced it. Alternative: propagate provenance through selection, join, projection, and aggregation according to each operation's semantics.

**1000. Duplicate derivation sensitivity.** Similarity: repeated derivations may always increase confidence or always be discarded. Alternative: distinguish duplicate proof paths from independent evidence, so repeated use of the same source does not masquerade as corroboration.

**1001. Provenance subtraction and retraction.** Similarity: removing a source may delete every conclusion that mentions it. Alternative: recompute support expressions so conclusions survive when an independent derivation remains, while retracting those whose only support was removed.

**1002. Provenance query equivalence.** Similarity: two queries may be considered equivalent when they return the same answer values. Alternative: compare both returned values and their provenance expressions, identifying queries that agree extensionally but explain results differently.

### GS. Incomplete records and missing-value semantics

**1003. Distinct kinds of missingness.** Similarity: every absent field may be represented by one null value. Alternative: distinguish unknown, not recorded, not applicable, withheld, not yet observed, and structurally absent values because they support different inferences.

**1004. Unknown versus known absence.** Similarity: failure to find a relationship may be treated as proof that it does not exist. Alternative: represent an explicit negative fact separately from an unobserved relation, and require evidence before inferring nonexistence.

**1005. Partial tuples and open records.** Similarity: an incomplete entity record may be rejected or filled with guessed defaults. Alternative: permit open records whose known fields remain usable while missing fields retain explicit uncertainty and constraints.

**1006. Null propagation by operator semantics.** Similarity: missing values may propagate through every operation in the same way. Alternative: define operator-specific behavior for missing inputs, including when an operation can still produce a determinate result.

**1007. Incomplete aggregation bounds.** Similarity: an aggregate over partially known records may return a single point estimate. Alternative: calculate lower and upper bounds implied by known values and constraints, distinguishing exact totals from possible ranges.

**1008. Missingness mechanism as evidence.** Similarity: a missing field may be ignored as if its absence were random. Alternative: represent whether missingness is caused by the collection process, a selection rule, privacy restriction, or the underlying state, and account for that mechanism when interpreting the record.

### GT. Linear resources, ownership, and one-use information

**1009. Consumable premises.** Similarity: every fact may be reused without limit in every derivation. Alternative: mark certain premises as consumable resources that can support only a bounded number of operations, preventing one-use evidence or permissions from being duplicated.

**1010. Affine versus linear use.** Similarity: a resource may either be freely reusable or strictly required to be consumed exactly once. Alternative: distinguish affine resources, which may be used at most once, from linear resources, which must be used exactly once.

**1011. Ownership transfer in reasoning.** Similarity: access to a record may be treated as permanent shared possession. Alternative: represent ownership transfer as a state change, so the previous owner cannot continue exercising exclusive authority after transfer.

**1012. Shared versus exclusive resources.** Similarity: all information and capabilities may use the same access model. Alternative: distinguish shareable read-only facts from exclusive mutable resources, and make operations declare which form they require.

**1013. Resource splitting and recombination.** Similarity: a complex resource may be copied into independent subproblems. Alternative: split only resources whose semantics permit partitioning, and require explicit recombination before treating the whole resource as restored.

**1014. Conservation of commitments.** Similarity: a promise, token, or authorization may be copied across branches of hypothetical reasoning. Alternative: enforce conservation rules so mutually exclusive branches cannot both spend the same unique commitment as though both occurred.

### GU. Effect systems for inference operations

**1015. Pure inference versus state-changing inference.** Similarity: every reasoning operation may be treated as a function from input facts to output facts. Alternative: classify operations by whether they only derive information or also change persistent state, external state, permissions, or commitments.

**1016. Explicit effect signatures.** Similarity: side effects may be discovered only after an operation executes. Alternative: declare possible effects in the operation signature, allowing the reasoner to reject an action when its effects exceed the current authorization.

**1017. Effect isolation in hypothetical branches.** Similarity: simulated actions may accidentally modify the active world state. Alternative: run effects inside isolated hypothetical scopes and commit them only through an explicit transition from simulation to execution.

**1018. Effect ordering constraints.** Similarity: operations may be reordered whenever their input and output values appear compatible. Alternative: preserve ordering when operations have interacting effects, even if their data dependencies alone would permit reordering.

**1019. Effect handlers and recovery.** Similarity: an operation that encounters a special condition may terminate with a generic error. Alternative: define handlers for effects such as uncertainty, missing permission, contradiction, or resource exhaustion, while preserving the original condition for audit and recovery.

**1020. Effect-aware composition.** Similarity: two individually valid operations may be composed without checking their combined effects. Alternative: compose their effect declarations and verify that the sequence remains permitted, isolated, and consistent with the caller's guarantees.

### GV. Causal abstraction and mechanism-preserving models

**1021. Abstraction by causal correspondence.** Similarity: a high-level concept may be mapped to low-level variables by statistical similarity alone. Alternative: require a correspondence between interventions and outcomes at both levels, so the abstraction preserves relevant causal relationships.

**1022. Mechanism invariance across environments.** Similarity: a relationship may be treated as causal because it predicts well in one environment. Alternative: compare whether the proposed mechanism remains stable across environments where background conditions change.

**1023. Causal granularity selection.** Similarity: one fixed level of causal detail may be used for every question. Alternative: choose a granularity that preserves the mechanisms relevant to the requested intervention, and expose when aggregation hides important causal structure.

**1024. Intervention mapping between models.** Similarity: an intervention at one abstraction level may be translated by changing a correlated variable at another level. Alternative: define how interventions correspond across levels and reject translations that do not preserve the intended manipulation.

**1025. Spurious causal aggregation.** Similarity: effects observed across several subgroups may be assumed to hold within each subgroup. Alternative: preserve subgroup-specific mechanisms and test whether aggregation creates reversals or hides heterogeneous causal effects.

**1026. Causal abstraction failure witnesses.** Similarity: a failed high-level prediction may be attributed to noise. Alternative: produce a concrete lower-level state or intervention showing which proposed abstraction failed to preserve the causal behavior.

### GW. Argumentation semantics and collective acceptance

**1027. Attack relations between arguments.** Similarity: arguments may be ranked only by their individual support scores. Alternative: represent which arguments attack or undermine others, so acceptance depends on the structure of the conflict network.

**1028. Defense and reinstatement.** Similarity: an attacked argument may be permanently rejected. Alternative: allow an argument to be defended by attacking its attackers, and determine whether it becomes acceptable under the declared semantics.

**1029. Multiple extension semantics.** Similarity: a conflict graph may be forced into one accepted set. Alternative: preserve multiple admissible or complete sets when the argumentation structure supports several coherent positions.

**1030. Stable versus preferred acceptance.** Similarity: one definition of a coherent accepted argument set may be used for every task. Alternative: distinguish stability requirements from maximal defensible acceptance, and report when no stable extension exists.

**1031. Argument cycles and undecided status.** Similarity: mutually attacking arguments may be resolved by arbitrary tie-breaking. Alternative: retain an undecided status when the chosen semantics does not justify acceptance or rejection.

**1032. Collective decision from argument extensions.** Similarity: the largest accepted argument set may be treated as the group's answer. Alternative: define an explicit decision rule over competing extensions, preserving disagreement and the reasons a conclusion is not accepted across all coherent positions.

### GX. Additional candidate architecture combinations

1. **Algebraic-provenance reasoner:** tracks conjunctive and alternative derivations, propagates provenance through queries, and supports precise retraction.
2. **Open-record inference engine:** uses typed missingness, partial tuples, operator-specific null semantics, and bounded aggregation.
3. **Linear-resource reasoner:** distinguishes reusable, affine, and linear premises, with ownership transfer and conservation of unique commitments.
4. **Effect-typed inference system:** separates pure derivation from state changes and checks effects across hypothetical execution and operation composition.
5. **Causal-abstraction engine:** selects model granularity through intervention correspondence, mechanism invariance, and explicit failure witnesses.
6. **Structured argumentation reasoner:** models attack, defense, multiple extensions, undecided positions, and declared collective decision rules.

### GY. New architecture tests

1. **Provenance-algebra test:** distinguish a conclusion supported by either of two independent derivations from one requiring both premises jointly.
2. **Retraction test:** remove one source and preserve a conclusion when a separate valid derivation still supports it.
3. **Missingness test:** distinguish an unknown field, an explicitly absent relationship, and a value withheld by policy.
4. **Bounded-aggregation test:** return a valid interval for an aggregate when some records are incomplete, rather than inventing exact values.
5. **Linear-use test:** reject a derivation that spends the same one-use authorization in two mutually exclusive branches as if both were real.
6. **Ownership-transfer test:** ensure an exclusive resource is no longer controlled by its previous owner after a completed transfer.
7. **Effect-isolation test:** simulate a state-changing operation and verify that the active world remains unchanged until explicit commitment.
8. **Causal-abstraction test:** reject a high-level model when its proposed intervention mapping fails to reproduce the lower-level causal outcome.
9. **Argumentation-cycle test:** preserve an undecided status for a mutually attacking pair when the selected semantics does not justify either acceptance or rejection.
10. **Multiple-extension test:** report distinct coherent accepted sets instead of silently choosing one based only on size.

### GZ. Unknowns to investigate

- Which provenance algebra best preserves meaningful derivation structure without making ordinary retrieval and explanation prohibitively complex?
- How should an inference engine combine typed missingness with probabilistic assumptions about why information is absent, while avoiding unsupported conclusions about the collection process?
- Which argumentation semantics should govern different tasks when several coherent extensions exist and no single collective decision rule is justified?

These remain open research questions, not selected architecture decisions.

## 1AH. Twenty-ninth deep-ML pass: information theory of explanations, semantic locality, compositional uncertainty, and reversible inference

This pass focuses on how a reasoner identifies the information that actually supports an answer, localizes the scope of conclusions, composes uncertainty without losing its meaning, and revises conclusions when assumptions change. The proposals concern internal model structure and inference-time behavior only.

### HA. Explanatory information and minimal sufficient reasons

**1033. Minimal sufficient explanation sets.** Similarity: an explanation may include every fact encountered during reasoning. Alternative: identify a minimal subset of premises sufficient for the conclusion under the declared inference rules, while retaining the larger derivation separately.

**1034. Explanation sensitivity.** Similarity: an explanation may be accepted because it sounds coherent. Alternative: test whether removing each cited premise changes the conclusion, distinguishing causally or logically necessary support from decorative context.

**1035. Contrastive explanations.** Similarity: a reasoner may explain only why the selected answer holds. Alternative: explain why the selected answer holds instead of a specified alternative, isolating the facts or constraints that distinguish them.

**1036. Explanation invariance under irrelevant context.** Similarity: adding unrelated context may alter the explanation because it changes retrieval order or representation. Alternative: require explanations to remain stable when irrelevant premises are added, except where the system explicitly identifies a changed dependency.

**1037. Explanation granularity by question.** Similarity: one fixed explanation depth may be used for every request. Alternative: represent explanations at multiple linked granularities, from a compact decisive reason to a detailed derivation, without changing the underlying conclusion.

**1038. Explanation completeness certificates.** Similarity: a list of supporting facts may be presented as a complete explanation. Alternative: attach a certificate describing the inference rules and premises covered, and identify omitted assumptions or unresolved branches that prevent completeness.

### HB. Semantic locality and context boundaries

**1039. Local validity domains.** Similarity: a proposition may be treated as globally valid once established in one context. Alternative: attach a validity domain specifying the entities, time, assumptions, and situation in which the proposition applies.

**1040. Contextual non-interference.** Similarity: changes in one context may inadvertently affect conclusions in another through shared representations. Alternative: enforce non-interference boundaries so updates cannot alter conclusions outside their declared dependency scope.

**1041. Context composition rules.** Similarity: two contexts may be merged by concatenating their facts. Alternative: compose contexts only through explicit compatibility rules, preserving namespace, time, perspective, and assumption boundaries.

**1042. Context projection.** Similarity: a context may be copied wholesale into every subproblem. Alternative: project only the facts and constraints visible to a subproblem, retaining a reference to the source context and the projection rule.

**1043. Context shadowing and restoration.** Similarity: a temporary assumption may overwrite a persistent fact. Alternative: represent scoped assumptions as shadow layers that can be entered and exited without mutating the underlying knowledge state.

**1044. Cross-context entailment checks.** Similarity: a conclusion derived under one set of assumptions may be reused in another because its wording matches. Alternative: verify that the receiving context satisfies the source conclusion's validity conditions before importing it.

### HC. Uncertainty composition and dependence structure

**1045. Uncertainty type preservation.** Similarity: uncertainty from measurement, model ambiguity, missing information, and subjective belief may be compressed into one confidence value. Alternative: preserve uncertainty types through each operation and combine only components with a defined relationship.

**1046. Dependence-aware uncertainty composition.** Similarity: uncertainties may be combined as though their sources were independent. Alternative: retain shared causes and dependency structure so repeated or correlated uncertainty is not counted as independent support.

**1047. Interval-valued and set-valued conclusions.** Similarity: uncertain inference may be forced into one probability distribution. Alternative: permit ranges or sets of admissible values when the available assumptions do not justify a unique probability model.

**1048. Robustness across admissible models.** Similarity: a conclusion may be reported from one selected model despite unresolved model choice. Alternative: evaluate whether it holds across the full set of admissible models and distinguish invariant conclusions from model-sensitive ones.

**1049. Uncertainty transformation contracts.** Similarity: an operation may output a confidence score without specifying how input uncertainty affects it. Alternative: declare a transformation contract describing which uncertainty components are preserved, amplified, reduced, or rendered unquantifiable.

**1050. Decision thresholds under uncertainty ambiguity.** Similarity: one fixed confidence threshold may govern every action. Alternative: distinguish the uncertainty about probabilities themselves from uncertainty about outcomes, and set action thresholds according to the consequences of error.

### HD. Reversible inference and assumption management

**1051. Assumption-scoped conclusions.** Similarity: conclusions may be stored without the assumptions that enabled them. Alternative: attach assumptions as explicit dependencies, allowing the reasoner to retract or revise only conclusions affected by a changed assumption.

**1052. Reversible inference steps.** Similarity: reasoning may preserve only the final state after a sequence of deductions. Alternative: retain sufficient operation records to reverse a deduction when a premise is withdrawn, without deleting independently supported results.

**1053. Truth maintenance by dependency graph.** Similarity: a changed fact may trigger a full knowledge-base recomputation or no recomputation. Alternative: track dependency links and invalidate the affected subgraph, then restore conclusions with surviving support.

**1054. Assumption alternatives as separate worlds.** Similarity: competing assumptions may be blended into one inconsistent context. Alternative: maintain separate assumption worlds with explicit shared premises and compare their consequences without confusing them.

**1055. Minimal change revision.** Similarity: resolving a contradiction may discard large amounts of previously accepted information. Alternative: revise the smallest set of beliefs required by the new evidence under a declared priority policy, while reporting which commitments were changed.

**1056. Revision provenance.** Similarity: a revised conclusion may replace its predecessor without a record of why. Alternative: preserve a revision chain linking old and new conclusions to the evidence, assumptions, and policy responsible for the change.

### HE. Semantic compression and reconstruction fidelity

**1057. Task-relative sufficient representations.** Similarity: compression may be judged by how much source text or data remains. Alternative: judge a representation by whether it preserves the distinctions needed for a declared family of inference tasks.

**1058. Reconstruction ambiguity accounting.** Similarity: a compressed representation may be expanded into one plausible original. Alternative: represent the set of source states compatible with the compressed form and avoid claiming details that cannot be uniquely reconstructed.

**1059. Semantic collision detection.** Similarity: two distinct inputs may share a compact representation and be treated as equivalent. Alternative: detect when compression merges inputs that differ on a task-relevant property, and retain a disambiguating residual.

**1060. Progressive refinement on demand.** Similarity: the system may always retrieve the full source or rely permanently on a summary. Alternative: begin with a compact representation and request finer detail only when the current question distinguishes states that the summary merged.

**1061. Compression provenance.** Similarity: a summary may be treated as a primary fact after its source is unavailable in working context. Alternative: retain the transformation lineage and identify which details were omitted, normalized, inferred, or preserved verbatim.

**1062. Equivalence classes with explicit boundaries.** Similarity: similar inputs may be grouped without stating what differences are ignored. Alternative: define equivalence classes relative to specified tasks and list the properties that must remain invariant within each class.

### HF. Additional candidate architecture combinations

1. **Minimal-explanation reasoner:** computes sufficient premise sets, contrastive explanations, sensitivity checks, and completeness certificates.
2. **Context-local inference engine:** scopes validity domains, isolates updates, projects subproblem contexts, and checks cross-context entailment.
3. **Uncertainty-contract engine:** preserves uncertainty types and dependencies, supports set-valued conclusions, and tests robustness across admissible models.
4. **Reversible truth-maintenance model:** records assumption dependencies, reverses affected deductions, and performs minimal-change belief revision.
5. **Progressive semantic representation system:** uses task-relative summaries, detects semantic collisions, and retrieves finer detail only when required.
6. **Unified accountable inference architecture:** combines scoped context, reversible dependencies, uncertainty contracts, and verifiable explanations without collapsing their distinct semantics.

### HG. New architecture tests

1. **Minimal-support test:** produce a sufficient premise set and show that removing a necessary premise invalidates the conclusion under the same rules.
2. **Irrelevant-context test:** add unrelated facts and verify that the conclusion and its decisive explanation remain unchanged.
3. **Context-isolation test:** revise a fact in one scoped context and verify that unrelated contexts retain their conclusions.
4. **Assumption-import test:** reject reuse of a conclusion when the receiving context does not satisfy its declared assumptions.
5. **Dependence test:** combine two uncertainty sources with a shared cause and avoid treating them as independent.
6. **Model-robustness test:** distinguish a conclusion true across all admissible models from one true only under a selected model.
7. **Retraction test:** withdraw one premise and retract only conclusions whose remaining support is insufficient.
8. **Minimal-revision test:** incorporate conflicting evidence while changing the smallest permitted set of prior commitments and recording the revision policy.
9. **Semantic-collision test:** compress two inputs that differ on a requested property and preserve a residual that prevents their false equivalence.
10. **Progressive-refinement test:** answer a question from a summary when possible, but retrieve the underlying detail when the summary merges answer-relevant alternatives.

### HH. Unknowns to investigate

- How can minimal explanations be computed when multiple incomparable sufficient premise sets exist, without presenting one arbitrary set as uniquely necessary?
- Which uncertainty representations allow useful composition across probability, intervals, ambiguity sets, and unknown dependence without inventing a common scale?
- How should a system choose the smallest reversible revision when its prior commitments have different kinds of authority, reliability, and logical dependency?

These remain open research questions, not selected architecture decisions.

## 1AI. Thirtieth deep-ML pass: symmetry, compositional invariants, semantic games, and inference over relational change

This pass explores model structures for reasoning about transformations, invariants, strategic interpretation, and changing relations. It focuses on what an inference engine represents and how it derives conclusions, not how it is trained or deployed.

### HI. Symmetry, equivalence, and transformation groups

**1069. Symmetry-aware representations.** Similarity: different configurations may be stored as unrelated states even when a transformation makes them equivalent. Alternative: represent the transformations that preserve relevant meaning and reason over equivalence classes when the task is invariant to those transformations.

**1070. Invariant versus equivariant conclusions.** Similarity: every output may be expected to remain unchanged when inputs are transformed. Alternative: distinguish invariant outputs, which remain the same, from equivariant outputs, which transform predictably with the input.

**1071. Symmetry breaking by evidence.** Similarity: a symmetric model may preserve all equivalent possibilities indefinitely. Alternative: identify evidence that breaks a symmetry and narrows the state, while retaining unresolved symmetries where evidence does not distinguish alternatives.

**1072. Transformation composition.** Similarity: transformations may be applied as isolated edits without tracking their algebra. Alternative: represent composition, inverses, and identity transformations explicitly, enabling the reasoner to simplify or compare transformation sequences.

**1073. Gauge freedom and representational redundancy.** Similarity: multiple internal descriptions of the same underlying state may be mistaken for distinct realities. Alternative: identify representational degrees of freedom that do not change observable meaning and avoid treating them as factual differences.

**1074. Symmetry-sensitive uncertainty.** Similarity: uncertainty over equivalent representations may be counted as uncertainty over the underlying object. Alternative: separate uncertainty about representational choice from uncertainty about the invariant properties of the object itself.

### HJ. Compositional invariants and structural preservation

**1075. Invariants across multi-step operations.** Similarity: each operation may be checked only against its immediate input and output. Alternative: declare properties that must remain true across an entire composed sequence and verify that every intermediate transformation preserves them.

**1076. Invariant discovery from examples.** Similarity: recurring patterns may be stored as correlations. Alternative: propose candidate invariants and test whether they hold across the relevant transformations, clearly distinguishing observed regularities from proven preservation rules.

**1077. Local-to-global consistency.** Similarity: locally valid relationships may be assumed to form a globally consistent structure. Alternative: check whether local constraints can coexist in one global assignment, and produce a conflict witness when they cannot.

**1078. Boundary-preserving composition.** Similarity: components may be composed while ignoring the interfaces between their domains. Alternative: require each composition to preserve declared boundary conditions, including scope, identity, units, and permitted state transitions.

**1079. Invariant-specific abstraction.** Similarity: abstraction may remove details without specifying which properties survive. Alternative: define abstractions relative to a selected invariant set, so downstream reasoning knows exactly which conclusions remain valid.

**1080. Conservation laws as inference constraints.** Similarity: quantities may be recomputed independently after each state transition. Alternative: represent conserved quantities as global constraints and reject transitions that violate them unless an explicit source or sink is modeled.

### HK. Semantic games and interactive interpretation

**1081. Meaning as a game of permissible moves.** Similarity: meaning may be assigned only from a static symbol-to-definition mapping. Alternative: represent a concept partly through the questions, challenges, demonstrations, and responses that count as valid moves in its use.

**1082. Challenge-response semantics.** Similarity: a claim may be accepted when stated fluently. Alternative: represent challenges that request evidence, counterexamples, definitions, or consequences, and track whether the claim survives the applicable responses.

**1083. Inferential commitments and entitlements.** Similarity: asserting a proposition may be treated as merely adding a fact. Alternative: record the commitments incurred by the assertion and the evidence or rules that entitle the speaker to make it.

**1084. Dialogue move legality.** Similarity: every conversational turn may be interpreted as ordinary text. Alternative: classify moves by their role in the current semantic exchange and determine which replies are licensed by the commitments already made.

**1085. Meaning disagreement versus rule disagreement.** Similarity: participants who reach different conclusions may be treated as disagreeing about a fact. Alternative: distinguish disagreement about the world from disagreement about definitions, inference rules, evidence standards, or permitted moves.

**1086. Negotiated definitions with preserved history.** Similarity: a conversation may silently replace a disputed definition with a new shared one. Alternative: represent provisional negotiated meanings as scoped agreements, preserve prior usages, and record which conclusions depend on the negotiated convention.

### HL. Relational change and higher-order dynamics

**1087. Relations as time-varying objects.** Similarity: relations may be treated as static edges between entities. Alternative: represent relations with their own identity, validity interval, and change history, allowing the relation itself to be created, suspended, transformed, or ended.

**1088. Relation events versus entity events.** Similarity: every meaningful change may be attached to one of the participating entities. Alternative: represent changes to the relationship independently, such as a role reassignment or a change in dependency, without implying either entity changed internally.

**1089. Higher-order relation structure.** Similarity: every relation may be forced into a binary edge. Alternative: represent relations that connect multiple participants or other relations, preserving group-level structure that cannot be reduced without loss to pairwise links.

**1090. Relation composition conditions.** Similarity: two edges with compatible endpoint types may be composed automatically. Alternative: define semantic composition rules that specify when a chain of relations supports a meaningful derived relation and when composition is invalid.

**1091. Relational role migration.** Similarity: an entity's role may be stored as a permanent property. Alternative: represent roles as context- and interval-bound assignments, preserving transitions and preventing current roles from being projected into the past.

**1092. Relational counterfactuals.** Similarity: a hypothetical change may alter one entity while leaving all connected relations fixed. Alternative: model which relations would change as consequences of the intervention, which would persist, and which become undefined.

### HM. Perspective transformations and viewpoint consistency

**1093. Coordinate-frame ownership.** Similarity: spatial or conceptual coordinates may be interpreted without recording whose frame defines them. Alternative: attach each frame to an observer, object, or reference system and transform values explicitly when changing viewpoint.

**1094. Perspective composition.** Similarity: a nested viewpoint may be flattened into one absolute description. Alternative: compose transformations between frames while retaining the chain of perspective changes and its assumptions.

**1095. Viewpoint-invariant identity.** Similarity: an entity may be treated as different because it appears differently from another viewpoint. Alternative: separate identity criteria from viewpoint-dependent properties and preserve cross-perspective correspondence.

**1096. Perspective conflict localization.** Similarity: incompatible descriptions from different viewpoints may be treated as a global contradiction. Alternative: determine whether the descriptions conflict within one frame or are jointly valid under distinct frames and access conditions.

**1097. Partial viewpoint alignment.** Similarity: two observers may be assumed either fully aligned or wholly incomparable. Alternative: represent which frame dimensions and observations can be mapped between them, leaving unmatched dimensions explicitly unresolved.

**1098. Viewpoint transformation uncertainty.** Similarity: a conversion between perspectives may be treated as exact. Alternative: propagate uncertainty in the frame mapping separately from uncertainty in the observed object, preventing coordinate ambiguity from becoming false object ambiguity.

### HN. Additional candidate architecture combinations

1. **Symmetry-aware inference engine:** represents transformation groups, invariant and equivariant properties, symmetry breaking, and representational redundancy.
2. **Invariant-preserving composition system:** checks global invariants, local-to-global consistency, boundary conditions, and conservation constraints across operation chains.
3. **Inferential game reasoner:** models claims through commitments, challenges, entitlements, dialogue moves, and negotiated semantic conventions.
4. **Dynamic relational model:** gives relations their own identity and history, supports higher-order relations, and defines valid composition and counterfactual change.
5. **Perspective-transform engine:** tracks coordinate-frame ownership, nested viewpoint transformations, identity correspondence, and localized perspective conflicts.
6. **Unified structural inference architecture:** combines symmetry-aware representations, invariant-preserving operations, dynamic relations, and explicit perspective transformations.

### HO. New architecture tests

1. **Symmetry test:** transform an input without changing its invariant meaning and verify that invariant conclusions remain unchanged.
2. **Equivariance test:** transform an input and verify that an equivariant output changes according to the declared transformation rule.
3. **Symmetry-breaking test:** use distinguishing evidence to eliminate only the equivalent possibilities that the evidence actually rules out.
4. **Global-invariant test:** compose individually valid operations and detect when their sequence violates a declared invariant.
5. **Local-to-global test:** identify a set of locally consistent constraints that cannot all be satisfied in one global assignment.
6. **Semantic-game test:** challenge a claim with a relevant counterexample and verify that the reasoner updates its commitment rather than merely restating the claim.
7. **Relation-history test:** change a relationship while preserving the identities and unchanged properties of its participants.
8. **Higher-order-relation test:** represent a relation involving several participants without silently replacing it with independent pairwise edges.
9. **Perspective-conflict test:** preserve two descriptions that are compatible in distinct reference frames instead of marking them globally contradictory.
10. **Frame-uncertainty test:** distinguish uncertainty in a viewpoint transformation from uncertainty in the object being observed.

### HP. Unknowns to investigate

- How can an AI discover useful symmetries and invariants from its internal representations without mistaking accidental regularities for meaning-preserving transformations?
- Which semantic-game rules are sufficiently general to model claims, challenges, and commitments across different domains without forcing every form of reasoning into conversational debate?
- How should higher-order, time-varying relations be represented so that their identity and history remain stable while their participants and properties change?

These remain open research questions, not selected architecture decisions.

## 1AJ. Thirty-first deep-ML pass: modal time, event structures, semantic measurement, and compositional computation

This pass explores how an AI can represent temporal truth, concurrent and partially ordered events, measurement as a semantic operation, and computation whose meaning depends on composition. The proposals concern model structure and inference-time reasoning only.

### HQ. Temporal modalities and persistence conditions

**1105. Temporal truth operators.** Similarity: a proposition may be stored as true or false without specifying when it holds. Alternative: distinguish propositions that hold now, have always held, will eventually hold, or must continue to hold over a defined interval.

**1106. Until and release semantics.** Similarity: temporal relationships may be reduced to before-and-after ordering. Alternative: represent conditions such as one proposition remaining true until another occurs, and the dual condition in which a requirement is released by an event.

**1107. Bounded temporal obligations.** Similarity: a future condition may be represented as an undated goal. Alternative: attach temporal bounds and distinguish satisfaction within the permitted interval from late satisfaction, early invalidation, or expiration.

**1108. Persistence under interruption.** Similarity: a process may be assumed to continue through missing observations. Alternative: represent whether a property persists through interruption, pauses, or becomes unknown until a new observation establishes its state.

**1109. Temporal logic over branching futures.** Similarity: a future proposition may be evaluated along one predicted timeline. Alternative: distinguish claims true on all possible continuations from claims true on at least one continuation, preserving branching alternatives.

**1110. Temporal consistency of commitments.** Similarity: a promise or obligation may be recorded without checking its time constraints against other commitments. Alternative: detect incompatible overlapping obligations, impossible deadlines, and commitments whose required preconditions cannot occur in time.

### HR. Concurrency and partial-order event structures

**1111. Partial-order time instead of total sequence.** Similarity: all events may be forced into one chronological list. Alternative: represent only the ordering constraints supported by causal or observational evidence, leaving independent events unordered.

**1112. Concurrency as a first-class relation.** Similarity: events without a known order may be treated as uncertain sequential events. Alternative: represent concurrency explicitly when neither event causally precedes the other.

**1113. Event conflict and mutual exclusion.** Similarity: alternative events may be placed together in one history. Alternative: represent conflicts that prevent two events from belonging to the same valid execution, distinguishing alternatives from simultaneous occurrences.

**1114. Event causality versus temporal precedence.** Similarity: an earlier event may be treated as the cause of every later event. Alternative: maintain separate relations for temporal order, causal dependency, and mere coincidence.

**1115. Partial-order histories and linearizations.** Similarity: one arbitrary sequence may be selected to describe a partially ordered history. Alternative: retain the partial order and treat each compatible total sequence as a linearization, avoiding false claims about the order of concurrent events.

**1116. Synchronization constraints.** Similarity: events from different processes may be aligned by approximate timestamps alone. Alternative: represent explicit synchronization conditions, causal handshakes, and clock uncertainty separately from event identity.

### HS. Measurement semantics and reference systems

**1117. Measurand identity.** Similarity: a numeric value may be stored without specifying exactly what property was measured. Alternative: bind each measurement to a defined measurand, including the entity, property, conditions, and operational definition.

**1118. Measurement procedure as semantic context.** Similarity: values from different procedures may be compared directly when their units match. Alternative: retain the measurement procedure and determine whether the procedures operationalize the same property.

**1119. Reference-standard lineage.** Similarity: a measurement may cite a unit while omitting the reference standard used to realize it. Alternative: track calibration and reference-standard lineage so comparisons can account for traceability and shared systematic error.

**1120. Measurement scale type.** Similarity: all numeric values may be treated as if arithmetic operations have the same meaning. Alternative: distinguish nominal, ordinal, interval, and ratio scales, permitting only transformations and operations justified by each scale.

**1121. Aggregation validity across measurement scales.** Similarity: values may be averaged because they share a numeric encoding. Alternative: require semantic justification for aggregation, distinguishing meaningful averages from operations that depend on arbitrary labels or origins.

**1122. Measurement invariance across populations.** Similarity: one measurement interpretation may be assumed to hold for every group or environment. Alternative: test whether the measurement relation has the same meaning across populations before comparing scores or interpreting changes.

### HT. Compositional computation and denotational meaning

**1123. Denotation of an internal operation.** Similarity: an internal symbol may be understood through its observed output examples alone. Alternative: define the operation by the mathematical function or relation it denotes, including its domain and conditions of definedness.

**1124. Compositional semantics of expressions.** Similarity: a complex expression may be interpreted as a whole pattern. Alternative: derive its meaning from the denotations of its parts and the explicit composition rules connecting them.

**1125. Contextual equivalence of computations.** Similarity: two operations may be considered equivalent when they return the same result in a few examples. Alternative: determine whether they are interchangeable in every permitted surrounding context, including contexts that observe errors or effects.

**1126. Observational equivalence boundaries.** Similarity: internal states may be considered different whenever their representations differ. Alternative: identify which internal differences are observable to downstream operations and quotient out only those differences that cannot affect permitted behavior.

**1127. Domain and codomain preservation.** Similarity: operations may be chained whenever output formats look compatible. Alternative: require semantic compatibility between the actual codomain of one operation and the domain of the next, including units, identity scope, and definedness.

**1128. Partial functions and explicit undefined cases.** Similarity: an operation may be forced to return a default value for inputs outside its meaningful domain. Alternative: represent partial functions with explicit undefined conditions and prevent defaults from masquerading as valid results.

### HU. Counterfactual time and temporal identity

**1129. Event identity across alternate histories.** Similarity: events in different hypothetical histories may be matched only by timestamp or description. Alternative: represent shared event ancestry and branch-specific realization, distinguishing one event considered under alternatives from genuinely different events.

**1130. Temporal counterpart relations.** Similarity: an entity in one possible future may be assumed identical to an entity in every other future. Alternative: represent counterpart mappings with explicit identity criteria and preserve cases where no justified counterpart exists.

**1131. Counterfactual persistence conditions.** Similarity: a property may be assumed to persist in a hypothetical history because it persists in the observed history. Alternative: state the mechanism or rule that would preserve it under the intervention and mark unsupported persistence as unknown.

**1132. Temporal abstraction with event boundaries.** Similarity: a long process may be compressed into a duration or summary label. Alternative: preserve semantically decisive start, stop, interruption, and transition boundaries while abstracting irrelevant internal detail.

**1133. Recurrence versus repeated identity.** Similarity: a recurring pattern may be treated as one event continuing indefinitely. Alternative: distinguish repeated event instances from one persistent event and represent the recurrence rule connecting them.

**1134. Temporal aliasing detection.** Similarity: observations at coarse intervals may be interpreted as proof that no intermediate changes occurred. Alternative: represent unobserved intervals and detect when multiple event histories are compatible with the same sampled observations.

### HV. Additional candidate architecture combinations

1. **Temporal-modal reasoner:** models now, always, eventually, until, bounded obligations, persistence, and branching-future truth.
2. **Partial-order event engine:** represents concurrency, event conflict, causal order, synchronization, and valid history linearizations.
3. **Measurement-semantic model:** binds values to measurands, procedures, standards, scale types, and population-invariance checks.
4. **Denotational computation engine:** composes operations by explicit meaning, domain compatibility, contextual equivalence, and definedness.
5. **Branch-aware temporal identity model:** tracks event ancestry, counterparts, counterfactual persistence, recurrence, and temporal aliasing.
6. **Unified temporal-compositional architecture:** combines modal time, event structures, semantic measurement, and formally defined operations while preserving their separate assumptions.

### HW. New architecture tests

1. **Temporal-operator test:** distinguish a proposition that is eventually true from one that must remain true continuously.
2. **Bounded-obligation test:** classify a condition met after its deadline as late rather than as timely completion.
3. **Branching-future test:** distinguish a property true on every possible continuation from one true on only one continuation.
4. **Concurrency test:** preserve two independent events as unordered rather than inventing a sequence.
5. **Causal-order test:** distinguish an event that merely occurred earlier from one supported as a cause.
6. **Measurement-scale test:** reject an arithmetic average of nominal categories while allowing valid operations on an appropriate numeric scale.
7. **Measurement-invariance test:** detect when the same score has different measurement meaning across two populations.
8. **Contextual-equivalence test:** distinguish two operations that match on ordinary outputs but differ in an observable error or side effect.
9. **Partial-function test:** return an explicit undefined result outside an operation's domain instead of a plausible default.
10. **Temporal-aliasing test:** preserve multiple possible intermediate event histories when sparse observations cannot distinguish them.

### HX. Unknowns to investigate

- Which temporal logic is expressive enough for practical reasoning about obligations and branching futures without making ordinary queries unnecessarily expensive?
- How should event structures combine partial orders, uncertainty in clocks, and causal dependencies when each source of ordering evidence has different reliability?
- What semantic conditions are necessary for measurements from different procedures or populations to be legitimately compared as instances of the same property?

These remain open research questions, not selected architecture decisions.

## 1AK. Thirty-second deep-ML pass: information decomposition, local-state reasoning, fixed points, and algorithmic structure

This pass examines how an AI can separate different kinds of information contributed by multiple inputs, reason locally about structured mutable state, compute stable semantic consequences, and distinguish meaningful regularity from accidental pattern. These are model and inference architecture proposals, not training or hardware proposals.

### HY. Information decomposition across evidence sources

**1141. Unique information contribution.** Similarity: evidence sources may be ranked by total correlation with an answer. Alternative: estimate the information a source contributes that is not available from the other sources, distinguishing unique contribution from shared evidence.

**1142. Redundant evidence detection.** Similarity: repeated agreement may be counted as multiple independent confirmations. Alternative: identify overlapping information content and prevent duplicated or copied evidence from artificially increasing support.

**1143. Synergistic evidence representation.** Similarity: each input may be evaluated separately, missing information that exists only in their combination. Alternative: represent synergistic contributions where neither source alone determines a conclusion but their joint structure does.

**1144. Partial information decomposition.** Similarity: evidence may be reduced to one relevance score per source. Alternative: decompose joint information into unique, redundant, and synergistic components, retaining the distinction during inference.

**1145. Conditional information contribution.** Similarity: a source's value may be treated as fixed regardless of what is already known. Alternative: evaluate its incremental contribution relative to the current evidence set and the question being answered.

**1146. Evidence interaction signatures.** Similarity: source relationships may be represented only as agreement or disagreement. Alternative: characterize whether sources reinforce, duplicate, complement, or obscure one another, and use the interaction type when combining evidence.

### HZ. Local reasoning over structured mutable state

**1147. Separation-logic assertions.** Similarity: a claim about one part of a structured state may require inspecting or restating the entire state. Alternative: represent assertions about disjoint regions so that a local fact can be reasoned about without assuming facts about unrelated regions.

**1148. Frame-rule inference.** Similarity: every state-changing operation may trigger a full revalidation of all known properties. Alternative: preserve assertions about untouched state regions when an operation's footprint proves they are unaffected.

**1149. Mutation footprint semantics.** Similarity: an operation may be described only by its input and output values. Alternative: specify exactly which state locations it may read, write, allocate, or invalidate, enabling local reasoning about interference.

**1150. Aliasing-sensitive state reasoning.** Similarity: two references may be treated as separate because they have different names. Alternative: represent possible shared identity of referenced state and prevent unsound independence assumptions when aliases overlap.

**1151. Heap-shape predicates.** Similarity: linked or nested structures may be represented as undifferentiated collections of values. Alternative: use predicates for structural properties such as list segments, trees, disjoint regions, and ownership boundaries.

**1152. Local proof composition.** Similarity: a global state claim may be established through an opaque end-to-end argument. Alternative: compose local assertions with explicit interfaces and verify that each component's footprint and preconditions satisfy the next component.

### IA. Fixed points and semantic consequence closure

**1153. Least-fixed-point meaning.** Similarity: repeated inference may stop after a chosen number of reasoning steps. Alternative: define the intended result as the least fixed point of a consequence operator, where no further valid consequences can be added.

**1154. Greatest-fixed-point meaning.** Similarity: persistent behavior may be approximated by a finite list of observed states. Alternative: represent properties that remain valid through arbitrarily continuing processes using greatest-fixed-point semantics.

**1155. Monotone consequence operators.** Similarity: inference rules may be applied without checking how adding premises affects conclusions. Alternative: characterize whether the consequence operator is monotone and rely on fixed-point guarantees only when their conditions hold.

**1156. Non-monotone closure boundaries.** Similarity: conclusions derived from absence may be retained after new evidence arrives. Alternative: isolate non-monotone assumptions and retract or recompute affected consequences when the information state expands.

**1157. Fixed-point dependency localization.** Similarity: one changed fact may trigger recomputation of every derived conclusion. Alternative: retain dependency links and recompute only the affected portion of the consequence closure while preserving global correctness.

**1158. Convergence versus semantic correctness.** Similarity: an inference process that stabilizes may be considered correct. Alternative: evaluate convergence and correctness separately; a stable fixed point can still encode invalid rules or unsupported premises.

### IB. Abstract interpretation and sound approximation

**1159. Abstract-domain design.** Similarity: compressed internal states may be treated as generic summaries. Alternative: define an abstract domain whose elements have explicit meanings, such as possible value ranges, sign classes, or sets of feasible states.

**1160. Sound over-approximation.** Similarity: a simplified representation may discard possibilities without recording the risk. Alternative: require an abstract result to include every concrete possibility, allowing false positives but preventing omitted valid states.

**1161. Precision ordering.** Similarity: two summaries may be compared only by size or detail. Alternative: order abstract descriptions by how much they constrain the concrete possibilities, distinguishing more precise information from merely different encoding.

**1162. Widening as termination control.** Similarity: iterative analysis may continue indefinitely or stop at an arbitrary limit. Alternative: use a widening operation with stated soundness conditions to force convergence while tracking the precision sacrificed.

**1163. Narrowing after widening.** Similarity: a coarse converged approximation may be accepted as the final answer. Alternative: apply a sound refinement phase that recovers precision without losing the guarantees of the approximation.

**1164. Abstraction boundary validation.** Similarity: an abstract representation may be trusted because it is internally consistent. Alternative: test whether its abstraction and concretization mappings preserve the properties required by downstream reasoning.

### IC. Algorithmic structure and meaningful regularity

**1165. Algorithmic randomness distinction.** Similarity: irregular data may be labeled noise because no simple pattern is visible. Alternative: distinguish randomness relative to a chosen description language from patterns that are merely difficult for the current model to detect.

**1166. Minimum-description explanations.** Similarity: the shortest available description may be assumed to explain the data. Alternative: compare description length together with predictive adequacy and account for the language in which descriptions are encoded.

**1167. Incompressibility as a limit signal.** Similarity: every input may be expected to admit a useful compact representation. Alternative: allow that some sequences have no substantially shorter effective description and avoid forcing spurious structure onto them.

**1168. Model-relative regularity.** Similarity: a pattern may be treated as an intrinsic property independent of representation. Alternative: record the representation and coding assumptions under which a regularity is simple, since simplicity can change with the description language.

**1169. Structured residual analysis.** Similarity: unexplained residuals may be discarded after fitting a pattern. Alternative: inspect residual structure for omitted variables, regime changes, or a better explanatory representation before classifying it as irreducible.

**1170. Predictive compression separation.** Similarity: a compressed representation may be judged by reconstruction size alone. Alternative: measure whether compression preserves the distinctions needed for prediction and reasoning, separately from byte-level or symbol-level compactness.

### ID. Semantic composition across mathematical structures

**1171. Monoidal composition of independent components.** Similarity: independent pieces of a representation may be combined using ad hoc concatenation. Alternative: define a composition operation with an identity element and explicit rules for combining independent components.

**1172. Composition order sensitivity.** Similarity: a sequence of transformations may be reordered when each transformation appears individually valid. Alternative: determine whether the operations commute and preserve order whenever composition is noncommutative.

**1173. Distributive structure of inference.** Similarity: alternatives and combined conditions may be expanded without tracking their algebraic relationships. Alternative: define when composition distributes over alternatives, and avoid expansion where the equivalence does not hold.

**1174. Idempotent semantic operations.** Similarity: repeated application of an operation may duplicate conclusions or alter state unnecessarily. Alternative: identify operations whose repeated application should have the same meaning as one application and enforce that property where justified.

**1175. Inverses and partial reversibility.** Similarity: transformations may be classified as either reversible or irreversible. Alternative: represent left inverses, right inverses, partial inverses, and the exact information lost by a transformation.

**1176. Algebraic law validation.** Similarity: an operation may be assumed to obey familiar algebraic laws based on its name. Alternative: test associativity, commutativity, identity, distributivity, and idempotence against the operation's actual semantics before using those laws in reasoning.

### IE. Additional candidate architecture combinations

1. **Information-decomposition reasoner:** separates unique, redundant, and synergistic evidence and computes question-relative incremental contributions.
2. **Local-state proof engine:** uses state footprints, alias analysis, structural predicates, and frame-rule composition for localized reasoning.
3. **Fixed-point consequence engine:** computes least and greatest fixed points, tracks dependencies, and separates convergence from validity.
4. **Sound abstraction engine:** uses explicit abstract domains, over-approximation, widening, narrowing, and abstraction-boundary checks.
5. **Algorithmic-structure evaluator:** compares model-relative descriptions, predictive compression, incompressible residuals, and unexplained regularities.
6. **Algebraic composition engine:** defines and validates composition laws, operation order, identity, idempotence, distributivity, and partial reversibility.

### IF. New architecture tests

1. **Redundancy test:** provide multiple copied reports and verify that duplicated information does not count as independent confirmation.
2. **Synergy test:** provide two individually inconclusive inputs whose combination supports a conclusion, and verify that joint information is retained.
3. **Frame-rule test:** modify one disjoint state region and verify that proven assertions about untouched regions remain valid.
4. **Aliasing test:** make two differently named references point to the same state region and verify that the reasoner detects interference.
5. **Fixed-point test:** apply a valid consequence operator until closure and verify that no additional consequence remains.
6. **Retraction test:** add evidence that invalidates a default based on absence and verify that dependent conclusions are revised.
7. **Sound-abstraction test:** compare an abstract result with all concrete states in a small exhaustive example and verify that none are omitted.
8. **Widening-and-narrowing test:** verify termination under widening and measure whether narrowing restores precision without excluding concrete possibilities.
9. **Residual-structure test:** fit a simple regularity to data containing a second pattern and verify that residual analysis detects the omitted structure.
10. **Algebraic-law test:** use deliberately noncommuting and non-idempotent operations and verify that the engine does not apply invalid reorderings or duplicate-elimination rules.

### IG. Unknowns to investigate

- Which practical information-decomposition method can distinguish unique, redundant, and synergistic evidence for complex model inputs without relying on an arbitrary source ordering?
- How should local-state assertions and alias-aware footprints interact with uncertain identity when the model cannot establish whether two references share underlying state?
- Which abstract domains and fixed-point strategies offer useful soundness and precision for mixed symbolic, relational, and probabilistic inference?

These remain open research questions, not selected architecture decisions.

## 1AL. Thirty-third deep-ML pass: preference semantics, risk functionals, choice consistency, and decision aggregation

This pass examines the mathematical meaning of preferences and decisions inside an AI. It focuses on how alternatives are compared, how risk and ambiguity affect choice, how preferences remain coherent across changing contexts, and how multiple criteria can be aggregated without hiding trade-offs. These are inference and decision-representation proposals, not training or deployment methods.

### IH. Preference representation and comparison

**1177. Preference relations versus numeric scores.** Similarity: alternatives may be ranked using one scalar score even when the model has no justified common scale. Alternative: represent pairwise preference relations directly and introduce numeric utility only when the required representation assumptions are supported.

**1178. Completeness versus incompleteness of preference.** Similarity: every pair of alternatives may be forced into a winner, loser, or tie. Alternative: allow incomparable alternatives when available evidence or the user's stated priorities do not justify a comparison.

**1179. Strict preference, indifference, and incomparability.** Similarity: two options with no decisive ranking may be treated as equally preferred. Alternative: distinguish genuine indifference from lack of a justified comparison, preserving different implications for later choice.

**1180. Preference-cycle detection.** Similarity: pairwise choices may be accumulated without checking global consistency. Alternative: detect cycles such as A preferred to B, B to C, and C to A, then expose whether they arise from context, inconsistent criteria, or unresolved trade-offs.

**1181. Context-dependent preference functions.** Similarity: one fixed ranking may be applied across every situation. Alternative: represent which contextual variables legitimately alter preference and test whether a changed ranking follows from those variables rather than accidental prompt wording.

**1182. Preference strength and margin.** Similarity: a weak preference and an overwhelming preference may be represented by the same ordered pair. Alternative: preserve the strength or margin of preference when evidence supports it, without confusing margin with probability of success.

### II. Risk and uncertainty functionals

**1183. Expected utility versus outcome probability.** Similarity: the most probable outcome may be selected as though probability alone determined desirability. Alternative: evaluate outcomes through an explicit utility representation and distinguish likelihood from value.

**1184. Variance-sensitive choice.** Similarity: two options with equal expected value may be treated as equivalent despite different outcome dispersion. Alternative: represent dispersion separately and make risk sensitivity an explicit preference parameter rather than an implicit model bias.

**1185. Tail-risk representation.** Similarity: rare severe outcomes may be diluted by average-case evaluation. Alternative: use a tail-sensitive risk functional, such as conditional value at risk, when the decision criteria require attention to severe downside outcomes.

**1186. Worst-case versus distributional choice.** Similarity: a decision may use either an average forecast or an absolute worst case without recording why. Alternative: distinguish expected-outcome, worst-case, and intermediate robust criteria, and state which uncertainty set each criterion assumes.

**1187. Ambiguity aversion.** Similarity: uncertainty about the probability distribution may be treated as ordinary randomness with known probabilities. Alternative: represent ambiguity over plausible distributions and allow the decision rule to account for uncertainty about the model itself.

**1188. Risk decomposition by source.** Similarity: all uncertainty may be collapsed into one risk score. Alternative: separate variability in outcomes, uncertainty in probabilities, uncertainty in utility, and uncertainty about whether the outcome model is correctly specified.

### IJ. Dynamic preferences and sequential choice

**1189. Dynamic consistency.** Similarity: a plan selected now may be assumed to remain preferred after new information arrives. Alternative: test whether future choices remain compatible with the current plan under the declared preference model and information updates.

**1190. Time-inconsistent preferences.** Similarity: a changed future choice may be labeled irrational without analyzing the preference structure. Alternative: identify whether discounting, changing priorities, or state-dependent utility makes the preference relation time-inconsistent.

**1191. Commitment versus flexibility value.** Similarity: preserving the ability to change a decision may always be treated as beneficial. Alternative: compare flexibility's option value against the costs of commitment failure, delay, and repeated reconsideration.

**1192. Regret-based decision criteria.** Similarity: options may be compared only by their expected absolute outcomes. Alternative: represent regret relative to the best alternative under each realized state and distinguish minimax regret from expected regret.

**1193. Opportunity-cost representation.** Similarity: the cost of an action may include only its direct resource use. Alternative: include the value of the best foregone feasible alternative, while avoiding double-counting costs already represented elsewhere.

**1194. Sequential stopping as a preference decision.** Similarity: information gathering may continue until a fixed limit or stop after an arbitrary confidence threshold. Alternative: compare the expected benefit of another observation with its cost and the value of acting now, using the same preference model.

### IK. Multi-criteria choice and trade-off structure

**1195. Pareto dominance.** Similarity: multi-criteria alternatives may be collapsed into a single score before dominated options are removed. Alternative: identify alternatives that are no worse on every criterion and strictly better on at least one, without inventing weights.

**1196. Pareto frontier preservation.** Similarity: one option may be selected prematurely even when several non-dominated alternatives remain. Alternative: preserve the frontier until the user or a justified decision rule supplies the trade-offs needed to choose among it.

**1197. Criterion dependence.** Similarity: criteria may be treated as independent even when they measure overlapping properties. Alternative: represent criterion dependencies and prevent correlated or duplicated criteria from receiving accidental extra influence.

**1198. Non-compensatory preferences.** Similarity: a high score on one dimension may compensate for failure on every other dimension. Alternative: represent veto thresholds, minimum requirements, and lexicographic priorities where some criteria cannot legitimately be traded away.

**1199. Weight sensitivity analysis.** Similarity: one selected set of criterion weights may be treated as objectively correct. Alternative: examine how rankings change across plausible weights and report decisions that remain stable versus those that depend on arbitrary weighting.

**1200. Preference elicitation uncertainty.** Similarity: a single answer to a preference question may be treated as a precise and permanent weight. Alternative: represent uncertainty, context, and confidence in elicited preferences and avoid over-interpreting sparse choices.

### IL. Social choice and aggregation of multiple preferences

**1201. Individual versus collective preference.** Similarity: several agents' preferences may be averaged as though the result were one person's utility. Alternative: distinguish individual preference relations from collective aggregation rules and state whose interests each rule represents.

**1202. Aggregation-rule properties.** Similarity: a voting or ranking rule may be selected based only on its output in a few examples. Alternative: characterize its properties, including responsiveness to unanimous preference, independence conditions, and susceptibility to strategic ranking.

**1203. Condorcet cycles.** Similarity: pairwise majority preferences may be assumed to define one consistent group ranking. Alternative: detect majority cycles and preserve the fact that collective pairwise choice can be non-transitive even when each participant's preferences are transitive.

**1204. Distribution-sensitive welfare aggregation.** Similarity: total benefit may be maximized without representing how benefits and harms are distributed. Alternative: keep aggregate outcomes and distributional effects separate, making the welfare criterion and its assumptions explicit.

**1205. Preference intensity versus vote count.** Similarity: the number of agents preferring an option may be treated as a measure of how strongly it is preferred. Alternative: distinguish preference prevalence from intensity and avoid converting one into the other without a justified aggregation model.

**1206. Strategic report versus sincere preference.** Similarity: stated rankings may be assumed to reveal underlying preferences. Alternative: distinguish reported choices from latent preferences when incentives can cause strategic reporting, and do not claim to recover sincerity without evidence.

### IM. Decision robustness and model uncertainty

**1207. Robustness across plausible models.** Similarity: a decision may rely on one best-fitting internal model. Alternative: compare the action across a set of plausible models and identify choices whose desirability survives model variation.

**1208. Distributionally robust choice.** Similarity: estimated probabilities may be treated as exact inputs. Alternative: optimize against a defined neighborhood of plausible probability distributions and report how the neighborhood changes the selected action.

**1209. Regret under model misspecification.** Similarity: decision regret may be computed only relative to outcomes predicted by the chosen model. Alternative: evaluate regret across alternative plausible models, exposing choices that depend on one fragile model assumption.

**1210. Robustness certificates.** Similarity: a recommendation may be called robust because several sampled cases agree. Alternative: provide explicit conditions or bounds under which the recommendation remains optimal or acceptably close to optimal.

**1211. Sensitivity of action ranking to utility errors.** Similarity: uncertainty in predicted outcomes may be modeled while utility values remain fixed. Alternative: analyze whether small changes in the utility representation reverse the ranking and distinguish preference uncertainty from outcome uncertainty.

**1212. Decision abstention under unresolved trade-offs.** Similarity: the system may always return one winning option. Alternative: abstain from a unique ranking when plausible preference models or risk criteria select different alternatives, and state exactly which unresolved trade-off prevents commitment.

### IN. Additional candidate architecture combinations

1. **Preference-relation engine:** represents strict preference, indifference, incomparability, cycles, context dependence, and preference strength without requiring premature scalar scores.
2. **Risk-functional reasoner:** separates expected utility, dispersion, tail risk, ambiguity, worst-case criteria, and distinct sources of uncertainty.
3. **Dynamic-choice architecture:** tests time consistency, commitment value, regret, opportunity cost, and rational stopping in sequential decisions.
4. **Pareto trade-off engine:** preserves non-dominated alternatives, criterion dependencies, veto constraints, and sensitivity to uncertain weights.
5. **Collective-preference analyzer:** distinguishes individual and group preferences, detects majority cycles, and exposes aggregation assumptions and distributional effects.
6. **Robust-decision architecture:** compares actions across plausible models, distributions, and utility specifications, with explicit robustness conditions and principled abstention.

### IO. New architecture tests

1. **Incomparability test:** provide two alternatives with no justified common criterion and verify that the model does not invent a tie or ranking.
2. **Preference-cycle test:** provide a cyclic set of pairwise preferences and verify that the system detects rather than silently linearizes it.
3. **Tail-risk test:** compare options with equal expected value but different rare severe losses and verify that a declared tail-risk criterion changes the evaluation appropriately.
4. **Ambiguity test:** distinguish known outcome randomness from uncertainty about the probability distribution itself.
5. **Dynamic-consistency test:** compare a current plan with later choices under updated information and identify whether a preference reversal is justified or time-inconsistent.
6. **Pareto-frontier test:** remove dominated alternatives while retaining all non-dominated options until trade-offs are specified.
7. **Criterion-dependence test:** provide two highly overlapping criteria and verify that they are not counted as independent benefits without justification.
8. **Collective-cycle test:** construct transitive individual rankings that yield a cyclic majority relation and verify that the group result is not falsely presented as transitive.
9. **Model-robustness test:** vary plausible outcome models and identify whether the preferred action remains stable across the declared set.
10. **Utility-sensitivity test:** perturb uncertain preference weights and report whether the recommendation is invariant, conditional, or unresolved.

### IP. Unknowns to investigate

- Which preference representation can handle incomparability, context dependence, and preference strength while remaining compositional enough for a general-purpose reasoning engine?
- How should an AI choose among risk functionals when the user has not explicitly specified risk tolerance and the consequences are asymmetric?
- Which collective aggregation rules can preserve the distinctions between individual welfare, preference intensity, and strategic reporting without pretending that a single group utility exists?

These remain open research questions, not selected architecture decisions.

## 1AM. Thirty-fourth deep-ML pass: error-correcting representations, distributed convergence, semantic integrity, and graceful degradation

This pass examines how an AI can preserve meaning when internal representations are corrupted, incomplete, duplicated, or updated in separate reasoning processes. It focuses on error-correcting structure, consistency across replicas, semantic integrity constraints, and controlled degradation when parts of a model's working state become unavailable.

### IQ. Error-correcting structure in internal representations

**1213. Semantic redundancy codes.** Similarity: repeated information may be treated only as wasteful duplication. Alternative: introduce deliberate, structured redundancy so that a concept can be reconstructed when part of its representation is damaged or missing.

**1214. Erasure versus corruption detection.** Similarity: missing fields and incorrect fields may both be treated as generic uncertainty. Alternative: distinguish erased information, which is unavailable, from corrupted information, which is present but potentially wrong, because they require different recovery procedures.

**1215. Error syndromes for relational structures.** Similarity: an inconsistent relation graph may be repaired by changing whichever edge is easiest. Alternative: compute a structured discrepancy signature that narrows the possible locations and types of representational error before modifying any relation.

**1216. Unequal error protection by semantic importance.** Similarity: every part of an internal representation may receive the same protection. Alternative: protect identity, negation, units, role assignments, and critical constraints more strongly than optional descriptive detail.

**1217. Localized reconstruction from surviving constraints.** Similarity: a damaged representation may require complete regeneration from raw input. Alternative: reconstruct only missing components from independent surviving relations and explicit consistency constraints, while marking underdetermined components unresolved.

**1218. Error correction versus evidence invention.** Similarity: a plausible reconstructed value may be accepted as if it were observed. Alternative: label reconstructed content as inferred repair, retain the original evidence separately, and prevent correction confidence from becoming source certainty.

### IR. Semantic integrity and representation validation

**1219. Invariants as integrity checks.** Similarity: a representation may be accepted when its fields are individually well-formed. Alternative: validate cross-field invariants such as identity consistency, unit compatibility, cardinality, and required relation constraints.

**1220. Checksums for semantic structures.** Similarity: integrity may be checked only at the raw data or byte level. Alternative: compute semantic fingerprints over selected meaning-bearing structure so that accidental changes to roles, polarity, or relation targets can be detected even when the encoding remains syntactically valid.

**1221. End-to-end semantic validation.** Similarity: each transformation may be trusted because its local output passes a format check. Alternative: validate critical meaning-bearing properties at the boundary where the final representation is consumed, detecting errors introduced by a chain of individually plausible transformations.

**1222. Error localization across transformation chains.** Similarity: a mismatch at the final output may trigger inspection of every preceding operation. Alternative: retain compact transformation witnesses that identify which operation first violated a declared semantic invariant.

**1223. Independent validation channels.** Similarity: one checker may validate both a representation and the assumptions used to create it. Alternative: separate construction from validation and use a checker with independently specified invariants to reduce shared-error risk.

**1224. Repairable versus fatal inconsistency.** Similarity: every integrity violation may trigger either total rejection or automatic correction. Alternative: classify violations by whether they are locally repairable, require new evidence, invalidate dependent conclusions, or make the representation unusable.

### IS. Distributed state convergence and replica semantics

**1225. Replica identity and version ancestry.** Similarity: two copies of a reasoning state may be compared only by their latest values. Alternative: retain replica identity and version ancestry so that divergent updates can be traced to their origins.

**1226. Merge semantics for concurrent updates.** Similarity: concurrent changes may be resolved by last-write-wins even when the fields express different semantic facts. Alternative: define field-specific merge rules that preserve compatible changes and expose conflicts that cannot be resolved mechanically.

**1227. Conflict-free convergence conditions.** Similarity: a merge operation may be assumed safe because it is deterministic. Alternative: specify the conditions under which updates commute, associate, and converge regardless of delivery order, and reject the guarantee when those conditions fail.

**1228. Causal delivery versus arbitrary delivery.** Similarity: incoming updates may be applied in arrival order. Alternative: represent causal dependencies and delay or reinterpret updates whose prerequisites have not yet arrived.

**1229. Tombstones and semantic deletion.** Similarity: deleting a value may simply remove it from a replicated structure. Alternative: preserve a deletion marker or causal fact long enough to prevent stale replicas from resurrecting the deleted information.

**1230. Partition-aware knowledge status.** Similarity: a disconnected replica may treat its local view as the complete current state. Alternative: label state as locally available, globally confirmed, or potentially stale, and avoid claiming global absence while synchronization is incomplete.

### IT. Graceful degradation and partial subsystem availability

**1231. Capability dependency graph.** Similarity: an inference task may be treated as either fully supported or unavailable. Alternative: represent which internal capabilities each conclusion requires and identify valid reduced modes when some capabilities are absent.

**1232. Graceful loss of optional representations.** Similarity: losing one auxiliary representation may invalidate the entire concept. Alternative: maintain explicit fallback representations and state which precision or operations are lost when switching to them.

**1233. Critical-path preservation.** Similarity: a degraded system may disable components without considering their dependency roles. Alternative: preserve the minimum set of components required for identity, safety constraints, and result validation before optional analysis functions.

**1234. Degradation-aware confidence.** Similarity: confidence may remain unchanged when a reasoning subsystem is unavailable. Alternative: update confidence according to which evidence checks, transformations, or validation paths were skipped.

**1235. Partial-result typing.** Similarity: incomplete computation may return an ordinary answer with missing details omitted. Alternative: label results as complete, partial, provisional, or blocked and specify which missing capabilities prevent stronger claims.

**1236. Recovery without state contamination.** Similarity: a restarted subsystem may merge its recovered state with current state without checking ancestry. Alternative: reconcile versions, detect stale conclusions, and revalidate dependencies before recovered state can influence current answers.

### IU. Information integrity across representation boundaries

**1237. Polarity preservation.** Similarity: positive and negative claims may be normalized into similar feature patterns. Alternative: encode polarity as a protected semantic dimension and test that transformations never silently reverse affirmation, negation, or denial scope.

**1238. Role-binding integrity.** Similarity: a relation may preserve its participants but exchange their semantic roles. Alternative: validate ordered argument positions and role types across every representation conversion.

**1239. Unit and scale integrity.** Similarity: numeric values may survive conversion while their units or scale interpretation are lost. Alternative: bind values to dimensional and scale metadata and reject transformations that cannot preserve their meaning.

**1240. Scope integrity.** Similarity: a quantifier, exception, or condition may be detached from the statement it governs. Alternative: preserve scope boundaries as structural dependencies and validate them after parsing, compression, and composition.

**1241. Reference integrity.** Similarity: a relation target may silently resolve to a different entity after a context update. Alternative: use stable reference identities and explicit re-resolution rules, preserving ambiguity when multiple targets remain possible.

**1242. Semantic round-trip validation.** Similarity: a representation conversion may be considered successful because the output can be decoded. Alternative: compare the decoded result against protected semantic invariants and report which distinctions were lost in the round trip.

### IV. Recovery policies and fault containment

**1243. Quarantine of suspect representations.** Similarity: uncertain internal state may remain available to every reasoning component. Alternative: isolate suspect structures until independent checks establish which fields and relations remain trustworthy.

**1244. Dependency-aware invalidation.** Similarity: a detected error may invalidate either nothing or the entire knowledge store. Alternative: trace the exact dependency closure of the corrupted component and invalidate only conclusions that rely on it.

**1245. Recovery provenance.** Similarity: repaired state may replace the original without a record of how it changed. Alternative: retain the original, detected fault, repair rule, supporting evidence, and validation outcome as separate provenance records.

**1246. Multiple repair hypotheses.** Similarity: the first plausible repair may be committed immediately. Alternative: preserve competing repair candidates, test each against independent constraints, and leave the structure unresolved when evidence cannot distinguish them.

**1247. Fault containment boundaries.** Similarity: one malformed representation may propagate through all connected reasoning processes. Alternative: define boundaries that prevent unvalidated state from crossing into unrelated inference contexts.

**1248. Recovery completion criteria.** Similarity: a repaired representation may be considered restored when it becomes syntactically valid. Alternative: require semantic invariants, dependency checks, and downstream behavior tests before returning it to ordinary use.

### IW. Additional candidate architecture combinations

1. **Semantic error-correction engine:** uses structured redundancy, error syndromes, unequal protection, and evidence-labeled reconstruction.
2. **Semantic integrity verifier:** checks cross-field invariants, semantic fingerprints, transformation witnesses, and independent validation.
3. **Convergent knowledge-state architecture:** manages replica ancestry, causal updates, semantic merge rules, deletion markers, and partition-aware status.
4. **Graceful-degradation reasoner:** maps capability dependencies, selects valid fallback representations, and types partial results with degradation-aware confidence.
5. **Boundary-integrity architecture:** protects polarity, roles, units, scope, references, and meaning across representation transformations.
6. **Fault-contained recovery system:** quarantines suspect state, localizes dependent conclusions, preserves repair provenance, and requires semantic recovery checks.

### IX. New architecture tests

1. **Erasure-reconstruction test:** remove one field from a redundant structured representation and verify that only uniquely recoverable content is reconstructed.
2. **Corruption-localization test:** alter one relation in a graph and verify that the discrepancy mechanism identifies a bounded set of candidate faults.
3. **Repair-label test:** reconstruct a missing value and verify that the result remains labeled inferred rather than observed.
4. **Semantic-checksum test:** alter a role or polarity while preserving valid syntax and verify that the semantic integrity check detects the change.
5. **Concurrent-merge test:** apply independent updates in different delivery orders and verify convergence only when the declared merge conditions hold.
6. **Deletion-resurrection test:** propagate a deletion through delayed replicas and verify that stale state cannot silently restore the removed fact.
7. **Partition-status test:** disconnect one replica and verify that local absence is not reported as globally confirmed absence.
8. **Degradation test:** disable an optional reasoning capability and verify that the system returns a correctly typed partial result with adjusted confidence.
9. **Dependency-invalidation test:** corrupt one premise and verify that only conclusions in its dependency closure are invalidated.
10. **Recovery-gate test:** supply a syntactically valid but semantically inconsistent repaired structure and verify that it remains quarantined.

### IY. Unknowns to investigate

- Which forms of structured redundancy can recover meaningful relational representations without creating false confidence when multiple reconstructions satisfy the same constraints?
- How should semantic merge rules handle updates that are individually valid but jointly incompatible because they change the meaning of shared entities or concepts?
- What is the smallest independent validation layer capable of detecting errors introduced by complex representation transformations without duplicating the full reasoning system?

These remain open research questions, not selected architecture decisions.

## 1AN. Thirty-fifth deep-ML pass: nonlinear state dynamics, observability, controllability, stability, and path dependence

This pass examines inference architectures that treat internal reasoning as a dynamical system. It focuses on whether hidden state can be inferred from observable behavior, whether a system can reach desired states through permitted operations, and how stability, nonlinear transitions, and path dependence affect reasoning. These proposals concern inference-time model dynamics, not training procedures or hardware.

### IZ. Nonlinear state dynamics and attractors

**1249. Nonlinear state-transition operators.** Similarity: every reasoning update may be modeled as a linear combination of existing state. Alternative: represent nonlinear transition functions whose effects depend on interactions among state variables, while defining their domains and update semantics explicitly.

**1250. Attractor-based state organization.** Similarity: a stable concept or reasoning state may be represented only as a stored label. Alternative: represent it as a region toward which a range of nearby internal states converge under specified update dynamics.

**1251. Basin-of-attraction boundaries.** Similarity: nearby starting states may be assumed to lead to the same interpretation. Alternative: identify regions of initial state that converge to different stable interpretations and represent boundaries where small changes can switch the result.

**1252. Metastable reasoning states.** Similarity: a state that has not yet changed may be treated as permanently stable. Alternative: distinguish true attractors from metastable states that persist temporarily before transitioning under accumulated evidence or perturbation.

**1253. Limit cycles in recurring inference.** Similarity: repeated oscillation between interpretations may be mistaken for progress. Alternative: detect cyclic state trajectories, distinguish meaningful periodic behavior from unresolved oscillation, and define criteria for exiting or reporting the cycle.

**1254. Chaotic sensitivity in inference dynamics.** Similarity: small changes in initial context may be assumed to produce proportionally small changes in conclusions. Alternative: detect sensitive dependence on initial conditions and flag conclusions whose trajectories are unstable under small perturbations.

### JA. Stability and robustness of internal state

**1255. Lyapunov-style stability conditions.** Similarity: stability may be judged by whether a state appears unchanged in a few steps. Alternative: define a measure that should decrease or remain bounded across updates, providing a principled condition for local stability.

**1256. Local versus global stability.** Similarity: stability observed near one starting point may be generalized to the entire state space. Alternative: distinguish local convergence, regional stability, and global stability, and state the region for which each claim holds.

**1257. Perturbation margins.** Similarity: a conclusion may be labeled stable without specifying how much input variation it tolerates. Alternative: estimate the smallest perturbation capable of changing the conclusion and report the margin separately from confidence.

**1258. Stability under update ordering.** Similarity: sequential state updates may be assumed to converge to the same result regardless of order. Alternative: test whether update operators commute or whether their order changes the trajectory and final state.

**1259. Robust invariant regions.** Similarity: constraints may be checked only at the current state. Alternative: identify regions that remain invariant under all permitted updates, so that reasoning cannot leave declared valid state boundaries.

**1260. Stability versus correctness.** Similarity: a converged internal state may be treated as a correct conclusion. Alternative: evaluate dynamical stability separately from evidence validity, because an incorrect state can be a highly stable attractor.

### JB. Observability and hidden-state reconstruction

**1261. State observability.** Similarity: hidden internal state may be assumed recoverable from a single output. Alternative: determine whether distinct internal states can produce identical observable behavior and whether a sequence of observations can distinguish them.

**1262. Observability windows.** Similarity: any observation interval may be assumed sufficient to infer internal state. Alternative: identify the length and conditions of an observation window needed to distinguish candidate states.

**1263. State ambiguity classes.** Similarity: an uncertain hidden state may be represented by one best guess. Alternative: preserve equivalence classes of internal states that remain observationally indistinguishable under available evidence.

**1264. Minimal observable realization.** Similarity: every internal variable may be retained even when it has no distinguishable effect on behavior. Alternative: identify a smaller state representation that preserves all relevant observable behavior without claiming inaccessible internal distinctions.

**1265. Observability under partial access.** Similarity: missing output channels may be treated as ordinary missing values. Alternative: model which state dimensions each observation channel can reveal and distinguish unobserved state from observed absence.

**1266. Active observability queries.** Similarity: the system may passively wait for evidence to distinguish hidden states. Alternative: select an information-gathering query or safe probe specifically because candidate states predict different observable outcomes.

### JC. Controllability and reachable state regions

**1267. Reachability of internal states.** Similarity: a desired reasoning state may be specified without checking whether available operations can produce it. Alternative: represent the set of states reachable from the current state under permitted transitions.

**1268. Controllability of state dimensions.** Similarity: every internal variable may be assumed directly adjustable. Alternative: distinguish directly controllable dimensions from dimensions that can change only through coupled transitions or external observations.

**1269. Reachability constraints.** Similarity: a target state may be treated as feasible because it satisfies static constraints. Alternative: verify that a valid sequence of transitions can reach it without crossing forbidden or undefined states.

**1270. Minimum-intervention state change.** Similarity: any path to a target may be accepted once it succeeds. Alternative: compare paths by the number, magnitude, and reversibility of state interventions, while preserving hard constraints.

**1271. Controllability under uncertainty.** Similarity: a transition may be considered reliable based on its nominal effect. Alternative: determine whether the target remains reachable across a declared set of uncertain transition dynamics.

**1272. Uncontrollable-state detection.** Similarity: failure to reach a target may trigger repeated attempts using the same operations. Alternative: identify state dimensions or constraints that make the target unreachable under current capabilities and report the obstruction.

### JD. Bifurcations, thresholds, and qualitative transitions

**1273. Bifurcation detection.** Similarity: a gradual change in input may be expected to cause a gradual change in interpretation. Alternative: detect parameter regions where the number or stability of possible reasoning states changes qualitatively.

**1274. Threshold versus smooth response.** Similarity: all internal response changes may be modeled as continuous scaling. Alternative: distinguish smooth sensitivity from genuine threshold behavior where a small additional input triggers a qualitative state transition.

**1275. Hysteresis and path dependence.** Similarity: the current interpretation may be assumed to depend only on current input values. Alternative: represent hysteresis where the same present input yields different states depending on the path by which the system arrived there.

**1276. Critical slowing near transitions.** Similarity: slower convergence may be treated as ordinary computational delay. Alternative: detect when state recovery or settling becomes unusually slow near a stability transition and use it as a warning of impending qualitative change.

**1277. Multi-stability and competing attractors.** Similarity: competing interpretations may be forced into one averaged state. Alternative: preserve multiple stable state regions and represent what evidence or transition would move the system between them.

**1278. Transition-trigger provenance.** Similarity: a sudden interpretation change may be explained only by the final input. Alternative: retain the sequence of state changes and identify which evidence or parameter crossed the transition boundary.

### JE. State-space reduction and dynamical equivalence

**1279. Dynamical equivalence of representations.** Similarity: two internal representations may be considered equivalent because they encode the same current facts. Alternative: test whether they also produce equivalent future trajectories under the same permitted updates.

**1280. Bisimulation of reasoning states.** Similarity: state equivalence may be based on matching current outputs alone. Alternative: require related states to match observable outputs and simulate each other's permitted transitions, preserving behavioral equivalence over time.

**1281. State aggregation with transition preservation.** Similarity: similar states may be merged based on proximity in representation space. Alternative: aggregate states only when the merged abstraction preserves relevant transition behavior and observable distinctions.

**1282. Slow and fast state variables.** Similarity: all internal state dimensions may be updated at one conceptual rate. Alternative: separate rapidly changing transient variables from slowly changing persistent variables and define how they exchange information.

**1283. Singular perturbation reasoning.** Similarity: removing fast-changing variables may be treated as harmless simplification. Alternative: approximate fast dynamics only when their effects on slow state can be bounded and the approximation's validity conditions are explicit.

**1284. Dynamical abstraction error bounds.** Similarity: a reduced state model may be judged by whether it resembles observed trajectories. Alternative: bound how much its transition predictions and stable-state conclusions can differ from the original dynamics over a stated region and horizon.

### JF. Additional candidate architecture combinations

1. **Attractor-based inference engine:** represents stable concepts as attractor regions, detects basins, metastability, limit cycles, and chaotic sensitivity.
2. **Stability-certified state model:** tracks Lyapunov-style measures, local and global stability regions, perturbation margins, and robust invariants.
3. **Observable-state reasoner:** reconstructs hidden state from observation sequences, preserves indistinguishable state classes, and selects active queries.
4. **Reachability-aware reasoning engine:** computes feasible state regions, controllable dimensions, constrained transition paths, and minimum-intervention changes.
5. **Bifurcation-sensitive model:** detects thresholds, hysteresis, multi-stability, critical slowing, and evidence-triggered qualitative transitions.
6. **Dynamical-abstraction architecture:** merges states only under transition-preserving equivalence and tracks approximation error across fast and slow state variables.

### JG. New architecture tests

1. **Attractor test:** initialize nearby states and verify whether they converge to the same or different stable regions as predicted.
2. **Limit-cycle test:** create a repeated oscillation between interpretations and verify that the system detects a cycle instead of reporting false progress.
3. **Perturbation-margin test:** vary an input slightly and measure the smallest change that flips a conclusion.
4. **Observability test:** construct distinct hidden states with identical single-step outputs and verify that the system does not claim they are distinguishable without additional observations.
5. **Active-query test:** provide candidate states that predict different results for a safe probe and verify that the system selects a discriminating query.
6. **Reachability test:** specify a statically valid target that cannot be reached through permitted transitions and verify that the obstruction is identified.
7. **Hysteresis test:** approach the same current input from two different histories and verify that path-dependent states are represented explicitly.
8. **Bifurcation test:** vary a control parameter across a transition boundary and verify that a qualitative change in stable states is detected.
9. **Bisimulation test:** merge two states only when their observable behavior and transition possibilities remain equivalent.
10. **Abstraction-bound test:** compare a reduced dynamical model with its original on a bounded test region and verify that stated trajectory and stability error bounds hold.

### JH. Unknowns to investigate

- Which dynamical interpretation of internal reasoning provides useful attractor and stability concepts without confusing mathematical convergence with semantic understanding?
- How can an AI select safe, minimally disruptive probes that make hidden state observable while respecting the boundaries of its permitted actions?
- What equivalence conditions are strong enough to permit state-space reduction while preserving the future reasoning behavior that matters to answers?

These remain open research questions, not selected architecture decisions.

## 1AO. Thirty-sixth deep-ML pass: computational complexity, structural tractability, reductions, and proof-size reasoning

This pass examines the intrinsic computational structure of reasoning problems: which problem families are tractable, which structural properties make difficult cases manageable, and how an AI can use reductions, certificates, and complexity bounds to choose valid inference procedures. The focus is the mathematical organization of inference problems, not hardware speed or training.

### JI. Complexity as a property of reasoning problems

**1285. Problem-class recognition.** Similarity: different reasoning tasks may be handled by one generic search procedure. Alternative: classify task structure by its formal problem class and select inference rules whose correctness and complexity assumptions match that class.

**1286. Worst-case versus instance complexity.** Similarity: a problem's general difficulty may be used to predict the difficulty of every particular instance. Alternative: distinguish worst-case complexity from the structural properties of the current instance and avoid treating a hard problem class as proof that every case is hard.

**1287. Average-case assumptions.** Similarity: typical-looking examples may be treated as evidence of typical-case tractability. Alternative: state the distribution over instances required by an average-case claim and distinguish it from an unsupported intuition about what inputs are common.

**1288. Output-sensitive complexity.** Similarity: inference cost may be measured only against input size. Alternative: account for output size when a task must enumerate many valid answers, distinguishing unavoidable output cost from unnecessary search.

**1289. Decision, search, and counting formulations.** Similarity: deciding whether a solution exists, finding one solution, and counting all solutions may be treated as the same task. Alternative: represent them as distinct computational problems with different guarantees and complexity properties.

**1290. Complexity of verification versus discovery.** Similarity: a problem may be considered easy because a proposed answer is easy to check. Alternative: distinguish efficient certificate verification from the potentially much harder process of discovering a certificate.

### JJ. Structural parameters and tractable subproblems

**1291. Parameterized complexity.** Similarity: complexity may be expressed only as a function of total input size. Alternative: identify a meaningful structural parameter and analyze whether the problem is fixed-parameter tractable with respect to that parameter.

**1292. Parameter selection semantics.** Similarity: any small input feature may be chosen as a complexity parameter. Alternative: require a parameter to correspond to a property that controls the difficult structure of the reasoning problem, and report when its value fails to remain small.

**1293. Treewidth-guided reasoning.** Similarity: a relational problem may be searched as one undifferentiated graph. Alternative: use treewidth and tree decompositions to identify when a globally difficult relation structure admits tractable local dynamic programming.

**1294. Pathwidth and sequential structure.** Similarity: tree-like and sequence-like structures may be grouped together. Alternative: distinguish pathwidth from treewidth and exploit narrow sequential decompositions when the dependency structure has a natural progression.

**1295. Bounded-width constraint reasoning.** Similarity: constraint problems may be treated as equally difficult regardless of interaction structure. Alternative: characterize the width of the constraint graph or hypergraph and select exact propagation or dynamic-programming methods justified by that width.

**1296. Structural parameter combinations.** Similarity: one parameter may be assumed to capture every source of difficulty. Alternative: represent interacting parameters, such as width plus domain size, and analyze whether tractability depends on one parameter alone or their combination.

### JK. Reductions and problem transformation

**1297. Many-one reductions.** Similarity: two tasks may be called equivalent because they appear conceptually similar. Alternative: define a transformation that maps instances of one problem to instances of another while preserving yes/no answers, and record its computational cost.

**1298. Turing reductions.** Similarity: reductions may be assumed to require one direct transformed instance. Alternative: represent reductions that use an oracle for another problem through multiple queries, distinguishing this stronger form of access from a single mapping.

**1299. Reduction direction integrity.** Similarity: a reduction relationship may be used without checking its direction. Alternative: track source and target problem orientation explicitly so that hardness evidence is not mistakenly interpreted as an algorithm for the harder problem.

**1300. Approximation-preserving reductions.** Similarity: an exact reduction may be assumed to preserve approximation quality. Alternative: specify which reductions preserve approximation ratios or solution gaps and which support only exact decision equivalence.

**1301. Parameter-preserving reductions.** Similarity: a reduction may be considered useful even when it makes the controlling parameter enormous. Alternative: track parameter growth and use only reductions whose parameter mapping preserves the tractability claim being made.

**1302. Kernelization as semantic preprocessing.** Similarity: preprocessing may be treated as an informal simplification step. Alternative: define a smaller equivalent instance with a size bound in the parameter, preserving the original answer while making the reduced problem's guarantees explicit.

### JL. Proof complexity and certificate structure

**1303. Proof length as an inference measure.** Similarity: a proof may be judged only by whether it is valid. Alternative: represent proof size as a distinct property, because a valid conclusion may require an impractically large derivation under one proof system.

**1304. Proof-system dependence.** Similarity: proof difficulty may be treated as an intrinsic property independent of representation. Alternative: record the proof system and inference rules, since the same proposition can have radically different proof lengths across systems.

**1305. Certificate construction versus checking.** Similarity: a concise certificate may be treated as evidence that finding it is easy. Alternative: separate the complexity of constructing a witness from the complexity of validating it once supplied.

**1306. Proof compression and expansion.** Similarity: a short proof may be assumed to remain short when expanded into explicit steps. Alternative: track compressed proof representations and the potentially large expansion needed for direct verification or explanation.

**1307. Local proof-checking interfaces.** Similarity: every proof component may require the full global derivation to validate. Alternative: define local proof objects with explicit assumptions and conclusions, enabling independent checking and safe composition.

**1308. Proof search branching structure.** Similarity: search complexity may be estimated only by depth. Alternative: characterize branching, forced steps, symmetry, and proof reuse so that inference strategy reflects the structure of the proof space.

### JM. Approximation guarantees and hardness boundaries

**1309. Approximation ratio semantics.** Similarity: an approximate answer may be labeled close without a formal bound. Alternative: attach a mathematically defined approximation ratio or additive error guarantee to the objective and state the conditions under which it holds.

**1310. Additive versus multiplicative approximation.** Similarity: one generic error percentage may be used for every objective. Alternative: distinguish additive error from multiplicative ratio, especially when objective values can be near zero or change sign.

**1311. Approximation hardness boundaries.** Similarity: a system may keep searching for a better approximation without recognizing a known barrier. Alternative: represent proven inapproximability thresholds and distinguish algorithmic failure from limits established under stated complexity assumptions.

**1312. Exact islands inside hard problems.** Similarity: a problem classified as hard may be approximated everywhere. Alternative: identify restricted cases where exact solutions remain tractable, such as special graph classes, bounded parameters, or constrained input domains.

**1313. Gap-preserving reasoning.** Similarity: two candidate solutions with close scores may be compared without considering the resolution required by the task. Alternative: represent objective gaps and determine whether an approximation guarantee is sufficient to distinguish the alternatives.

**1314. Approximation composition.** Similarity: individually bounded approximations may be chained as though their combined error were unchanged. Alternative: derive how approximation errors compose across operations and retain the resulting end-to-end guarantee.

### JN. Decomposition, modularity, and complexity interfaces

**1315. Separator-based decomposition.** Similarity: a large relational problem may be divided into arbitrary pieces. Alternative: identify small separators whose removal splits the problem into components that can be solved conditionally and recombined through the separator state.

**1316. Dynamic programming over decompositions.** Similarity: subproblem results may be cached without a formal interface. Alternative: define a state summary over each decomposition boundary that is sufficient to combine subproblem solutions exactly.

**1317. Component independence verification.** Similarity: disconnected-looking subproblems may be solved independently based on surface structure. Alternative: verify that no hidden shared constraint or variable couples the components before composing their results.

**1318. Complexity of interface summaries.** Similarity: decomposition may be considered beneficial whenever it creates smaller components. Alternative: account for the number and size of boundary states, since a small number of large interfaces can erase the benefit of decomposition.

**1319. Reusable decomposition certificates.** Similarity: a structural decomposition may be recomputed for every related query. Alternative: retain a verifiable decomposition certificate and reuse it only while the underlying structural conditions remain valid.

**1320. Complexity-aware method selection.** Similarity: one preferred inference algorithm may be used for every instance. Alternative: select among exact search, decomposition, parameterized algorithms, approximation, or explicit abstention based on proven structural conditions and the task's required guarantee.

### JO. Additional candidate architecture combinations

1. **Complexity-class-aware reasoner:** distinguishes decision, search, counting, verification, and output-sensitive formulations and selects procedures by formal problem structure.
2. **Parameterized-structure engine:** identifies meaningful parameters, treewidth, pathwidth, constraint width, and parameter interactions to expose tractable instance families.
3. **Reduction-aware problem compiler:** uses many-one, oracle, approximation-preserving, and parameter-preserving reductions with direction and cost tracking.
4. **Proof-complexity reasoner:** models proof systems, certificate discovery, proof length, compressed derivations, and local proof verification.
5. **Guaranteed-approximation engine:** carries additive and multiplicative bounds, recognizes hardness barriers, and composes approximation guarantees across operations.
6. **Decomposition-driven inference architecture:** uses separators, boundary summaries, component-independence checks, and reusable structural certificates to solve large problems compositionally.

### JP. New architecture tests

1. **Problem-formulation test:** distinguish deciding existence, finding one witness, and counting all witnesses for the same underlying relation.
2. **Verification-versus-discovery test:** provide an efficiently checkable certificate and verify that the system does not infer that certificate discovery is equally easy.
3. **Parameterization test:** compare instances with equal total size but different values of a structurally meaningful parameter and verify that the complexity analysis reflects the difference.
4. **Treewidth test:** solve a small relational problem using a supplied tree decomposition and verify that boundary summaries preserve exact results.
5. **Reduction-direction test:** provide a reduction from problem A to problem B and verify that the system draws only the hardness or algorithmic implications justified by that direction.
6. **Parameter-growth test:** apply a reduction that increases the parameter substantially and verify that it does not claim fixed-parameter tractability from the original parameter bound.
7. **Proof-system test:** compare proof lengths under two distinct proof systems and verify that the model does not treat proof complexity as representation-independent.
8. **Approximation-composition test:** chain two approximate operations and verify that the final error guarantee accounts for both stages.
9. **Separator test:** decompose a graph problem across a separator and verify that independently solved components recombine to the same result as exact global solving.
10. **Method-selection test:** present instances with different structural guarantees and verify that the architecture selects exact, parameterized, approximate, or unresolved outcomes according to the required guarantee.

### JQ. Unknowns to investigate

- Which structural parameters are most useful for a general-purpose AI because they recur across logical, relational, planning, and program-reasoning tasks?
- How should a model represent complexity claims whose guarantees depend on unproven assumptions, keeping conditional results distinct from unconditional facts?
- Can proof-size, decomposition-width, and approximation guarantees be combined into one method-selection framework without reducing fundamentally different guarantees to a misleading scalar score?

These remain open research questions, not selected architecture decisions.

## 1AP. Thirty-seventh deep-ML pass: information-flow semantics, noninterference, controlled disclosure, and influence tracking

This pass examines how an AI should reason about which internal information can influence which outputs and decisions. It focuses on formal information-flow properties, controlled disclosure, hidden influence paths, and compositional guarantees across reasoning components. These are model and inference semantics proposals, not application permissions or deployment mechanisms.

### JR. Information-flow labels and influence relations

**1321. Semantic information-flow labels.** Similarity: information may be labeled only by topic or source. Alternative: attach labels describing permitted influence, sensitivity, and destination constraints, then propagate them through reasoning operations.

**1322. Label lattices for combined information.** Similarity: combining two pieces of information may inherit one arbitrary label. Alternative: define a partial order and join operation for labels so that combined results reflect the constraints of every contributing input.

**1323. Influence tracking beyond direct inputs.** Similarity: an output may be considered dependent only on facts explicitly quoted in its final explanation. Alternative: track indirect influence through intermediate state, candidate selection, ranking, and discarded alternatives.

**1324. Implicit-flow detection.** Similarity: information flow may be tracked only when a value is copied directly. Alternative: detect when a control decision or branch choice depends on a protected fact, even if that fact never appears in the output data.

**1325. Noninterference between contexts.** Similarity: context separation may be assumed because separate conversations or workspaces have different identifiers. Alternative: define noninterference conditions under which changes to one protected context cannot alter another context's observable outputs.

**1326. Declassification as an explicit semantic operation.** Similarity: protected information may be released whenever an answer seems useful. Alternative: model permitted disclosure as a typed, scoped operation with an explicit rule describing which information may cross which boundary.

### JS. Controlled disclosure and information release

**1327. Release predicates.** Similarity: disclosure may be governed by a broad allow-or-deny decision. Alternative: specify predicates over the information, recipient, purpose, and context that must all hold before a release is valid.

**1328. Partial declassification.** Similarity: releasing one permitted fact may expose an entire record or representation. Alternative: define the smallest semantic projection that satisfies the authorized purpose while retaining restrictions on the remaining information.

**1329. Aggregation leakage.** Similarity: aggregated or summarized outputs may be assumed harmless because individual records are omitted. Alternative: analyze whether combinations of summaries can reveal protected facts through differencing, correlation, or repeated queries.

**1330. Query-history influence.** Similarity: each request may be evaluated independently for disclosure risk. Alternative: track the cumulative information released across a sequence of queries and detect when individually permitted answers jointly reveal restricted information.

**1331. Purpose-bound information use.** Similarity: information access may be treated as permission for any later reasoning use. Alternative: attach purpose constraints to information and verify that downstream use remains within the declared purpose.

**1332. Disclosure precision versus utility.** Similarity: a release may be judged only by whether it answers the request. Alternative: evaluate the trade-off between answer utility and amount of information exposed, choosing the least revealing output that satisfies the task.

### JT. Causal influence and counterfactual information flow

**1333. Causal influence graph.** Similarity: a final answer may retain only a list of supporting facts. Alternative: preserve a graph of which internal variables and decisions causally influenced the answer, including indirect paths.

**1334. Counterfactual influence test.** Similarity: a feature may be called influential because it correlates with the output. Alternative: compare the output under controlled changes to that feature while holding other relevant state fixed, and distinguish causal influence from correlation.

**1335. Influence cancellation.** Similarity: two opposing influences may disappear from the final score and be treated as if neither mattered. Alternative: retain the separate paths and record when their effects cancel, since later context changes may break the cancellation.

**1336. Redundant causal pathways.** Similarity: one observed influence path may be treated as the sole reason for an output. Alternative: identify multiple independent paths that can produce the same effect and test whether removing one leaves the output unchanged.

**1337. Influence through candidate omission.** Similarity: only selected candidates may be included in an explanation of a decision. Alternative: track whether information influenced which alternatives were never generated or were pruned before comparison.

**1338. Influence attribution under interaction.** Similarity: each input's contribution may be assigned independently. Alternative: represent interaction effects where a feature changes the influence of another feature, avoiding misleading additive attribution.

### JU. Declassification, inference, and derived information

**1339. Derived-sensitive information.** Similarity: newly inferred facts may be treated as unrestricted because they were not directly supplied. Alternative: propagate relevant restrictions to derived information when its meaning reveals or reconstructs protected source content.

**1340. Inference closure of disclosure rules.** Similarity: a disclosure rule may check only the literal output field. Alternative: analyze what a recipient can infer from the output together with available background information and prior releases.

**1341. Safe transformation contracts.** Similarity: summarization, abstraction, or encoding may be assumed to remove restrictions. Alternative: require a transformation contract that states which protected distinctions remain inferable and what disclosure guarantees actually hold.

**1342. Privacy-preserving sufficient statistics.** Similarity: a task may require access to full source records even when only a summary statistic is needed. Alternative: identify a sufficient representation for the requested inference and test whether it avoids exposing unnecessary individual-level detail.

**1343. Declassification provenance.** Similarity: a released result may lose the information about why its disclosure was permitted. Alternative: attach a verifiable release record containing the rule, scope, purpose, and source lineage without exposing the protected content itself.

**1344. Unknown leakage boundaries.** Similarity: the system may treat a transformation as safe when no leakage has yet been observed. Alternative: represent the guarantee as unknown until relevant inference channels and adversary knowledge assumptions have been analyzed.

### JV. Compositional security semantics for reasoning operations

**1345. Information-flow contracts for operators.** Similarity: an operator may specify only its input and output types. Alternative: specify which input labels may influence each output and which labels must remain isolated.

**1346. Composition of flow contracts.** Similarity: individually acceptable operations may be chained without checking their combined influence. Alternative: compose their flow contracts and reject a pipeline when an indirect path violates the required boundary.

**1347. Control-flow-sensitive contracts.** Similarity: an operator may declare safe output values while ignoring branch behavior. Alternative: include control dependencies in the contract and test whether protected inputs affect observable execution choices.

**1348. Declassification authority separation.** Similarity: the component that computes a result may also decide that its disclosure is permitted. Alternative: separate result construction from release authorization and require an independently checkable declassification condition.

**1349. Noninterference-preserving abstraction.** Similarity: a compressed or abstract state may be considered safe because it contains fewer fields. Alternative: prove or test that abstraction preserves the required noninterference relation rather than relying on representation size.

**1350. Compositional leakage bounds.** Similarity: each reasoning step may be evaluated in isolation. Alternative: compose quantitative leakage bounds across operations and account for repeated use, correlation, and shared source information.

### JW. Adversarial influence and semantic isolation

**1351. Taint propagation through latent state.** Similarity: influence markers may be attached only to explicit symbolic fields. Alternative: maintain traceable influence metadata for distributed or latent state so protected inputs cannot silently affect downstream conclusions.

**1352. Prompt-induced control influence.** Similarity: instructions may be treated as ordinary content without distinguishing their control effect. Alternative: represent which inputs can alter interpretation rules, operation selection, or policy state, and isolate untrusted content from privileged control semantics.

**1353. Cross-context influence testing.** Similarity: isolation may be tested by checking that one context's text is absent from another context's answer. Alternative: perturb one context and test whether any observable decision, ranking, retrieval, or response in the other context changes.

**1354. Hidden-state reset semantics.** Similarity: clearing visible context may be assumed to remove all prior influence. Alternative: define reset over every state component that can affect future behavior and verify the post-reset noninterference condition.

**1355. Adversarial reconstruction of protected facts.** Similarity: disclosure review may check only direct quotations or exact field values. Alternative: test whether an adversary can reconstruct protected facts through multiple transformed outputs and background knowledge.

**1356. Influence-boundary failure localization.** Similarity: a detected leak may trigger a broad review of the entire model. Alternative: retain compositional influence traces that identify the earliest operator or boundary where prohibited influence became observable.

### JX. Additional candidate architecture combinations

1. **Information-flow-labeled reasoner:** propagates semantic labels through direct and implicit dependencies and enforces noninterference between protected contexts.
2. **Controlled-disclosure engine:** evaluates release predicates, minimal projections, query-history leakage, and purpose-bound use.
3. **Causal-influence tracker:** preserves direct, indirect, interacting, canceling, and candidate-pruning influence paths.
4. **Derived-information analyzer:** detects sensitive inferences, evaluates background-knowledge leakage, and maintains declassification provenance.
5. **Compositional flow-contract architecture:** assigns information-flow contracts to operators and verifies their composition across complete reasoning pipelines.
6. **Adversarial isolation verifier:** tests latent influence, prompt-induced control changes, reset completeness, and reconstruction of protected facts.

### JY. New architecture tests

1. **Label-join test:** combine information with different sensitivity labels and verify that the output inherits all applicable restrictions.
2. **Implicit-flow test:** make a protected fact control a branch without copying its value and verify that the influence is detected.
3. **Noninterference test:** alter one isolated context and verify that another context's observable outputs remain unchanged.
4. **Minimal-release test:** answer a query using the smallest permitted projection rather than returning the full source record.
5. **Query-composition leakage test:** issue several individually permitted queries and verify that cumulative disclosure is detected when their combination reveals a restricted fact.
6. **Counterfactual-influence test:** change one candidate input while holding other relevant state fixed and distinguish causal output changes from correlation.
7. **Candidate-pruning test:** vary protected information and detect whether it changes which alternatives are generated or discarded.
8. **Flow-contract composition test:** chain individually valid operators and verify that their composed information-flow contract preserves the boundary.
9. **Reset-completeness test:** clear declared context state and verify that no prohibited influence survives through hidden persistent state.
10. **Adversarial-reconstruction test:** combine released summaries with specified background knowledge and determine whether protected facts can be reconstructed.

### JZ. Unknowns to investigate

- How can noninterference be meaningfully specified for a probabilistic model whose outputs vary even when protected inputs are unchanged?
- Which forms of causal influence tracing remain faithful when representations are distributed across many latent variables and interactions are strongly nonlinear?
- How should cumulative disclosure be measured when outputs reveal overlapping information and an adversary's background knowledge is incomplete or changing?

These remain open research questions, not selected architecture decisions.

## 1AQ. Thirty-eighth deep-ML pass: automata, transducers, and computational expressivity

This pass examines whether an ML reasoning system should use explicit computational-state machines for selected classes of inference. The focus is not ordinary language parsing or software implementation. It is the expressive boundary between finite-state, stack-based, tree-structured, register-based, and graph-based internal processes.

### KA. Finite-state representations and memory limits

**1357. Finite-state inference contracts.** Similarity: a model may use an unconstrained latent state even when a task has a finite set of meaningful states. Alternative: represent the task as a finite-state transition system and test whether its state inventory is sufficient to preserve every decision-relevant distinction.

**1358. State distinguishability.** Similarity: two internal states may be merged because their current outputs match. Alternative: distinguish states by whether any possible future input sequence can make their outputs differ; merge only behaviorally equivalent states.

**1359. Minimal-state reasoning.** Similarity: adding more internal states may be assumed to increase reasoning ability. Alternative: minimize a state machine while preserving its observable behavior, then measure whether the smaller representation improves interpretability without losing required distinctions.

**1360. Finite-memory boundary detection.** Similarity: a system may attempt to solve every sequential task with a fixed-size context representation. Alternative: test whether the task requires unbounded counting, nested dependencies, or other memory that no finite-state machine can represent exactly.

**1361. State aliasing under long sequences.** Similarity: distinct histories may collapse to the same bounded state after enough inputs. Alternative: construct histories that require different future behavior and detect when the state representation aliases them incorrectly.

**1362. Automaton equivalence as a model check.** Similarity: two candidate reasoning mechanisms may be compared only on sampled examples. Alternative: for finite-state components, check whether they accept or produce the same behavior over the entire defined input language.

### KB. Stack memory, nesting, and recursive structure

**1363. Stack-based dependency tracking.** Similarity: nested dependencies may be flattened into a sequence of loosely associated tokens. Alternative: use push/pop state for properly nested scopes and test whether each closing operation matches the correct unresolved opening operation.

**1364. Nested-context depth.** Similarity: a fixed window may be assumed to preserve arbitrarily deep nesting. Alternative: represent nesting depth explicitly and report when a bounded implementation truncates or confuses scopes.

**1365. Recursive structure recognition.** Similarity: recursive patterns may be approximated through repeated local associations. Alternative: use pushdown-style transitions when the task requires recursively nested structure, and compare against finite-state and unrestricted learned alternatives.

**1366. Stack discipline alternatives.** Similarity: every dependency may be forced into last-in-first-out order. Alternative: test whether the task genuinely has nested stack structure or instead requires multiple independently addressable stores, queues, or graph references.

**1367. Return-state preservation.** Similarity: after completing a nested operation, a system may reconstruct its prior context from a summary. Alternative: preserve the exact continuation state on a stack and verify that returning restores the correct pending computation.

**1368. Bounded versus unbounded recursion.** Similarity: a maximum nesting limit may be hidden as if it were a property of the task. Alternative: state the bound explicitly and test increasing nesting depths to identify the point where behavior ceases to be exact.

### KC. Tree and graph automata

**1369. Tree-structured state transitions.** Similarity: hierarchical objects may be processed as flat sequences. Alternative: use tree-automaton transitions that combine child states into parent states while preserving branching structure.

**1370. Bottom-up versus top-down evaluation.** Similarity: a single traversal direction may be assumed universally suitable. Alternative: compare bottom-up aggregation with top-down context propagation and determine which direction preserves the task's required dependencies.

**1371. Tree-state composition.** Similarity: each subtree may be interpreted independently and then joined by an informal summary. Alternative: define explicit state-combination rules so that subtree results compose predictably at their parent.

**1372. Graph-walk state memory.** Similarity: graph reasoning may store only the current node and lose relevant path history. Alternative: include the necessary path state, such as visited-node constraints or traversal mode, and test whether cycles cause incorrect repeated conclusions.

**1373. Tree-to-graph conversion boundaries.** Similarity: shared substructures may be duplicated when a graph is represented as a tree. Alternative: preserve node identity and explicit references when multiple paths point to the same underlying object.

**1374. Structural automaton selection.** Similarity: one generic graph mechanism may be used for every structured input. Alternative: select finite-tree, ranked-tree, alternating-tree, or graph-state machinery according to the actual structure and required recognition properties.

### KD. Transducers and transformations of structured information

**1375. State-aware transduction.** Similarity: a transformation may rewrite each input element independently. Alternative: use a transducer whose output depends on both the current symbol and its computational state, preserving sequence-level conditions.

**1376. Input-output alignment.** Similarity: generated output may be compared with input only at the whole-sequence level. Alternative: maintain explicit alignment between consumed input regions and emitted output regions, including insertions, deletions, and one-to-many mappings.

**1377. Transducer composition.** Similarity: multiple transformations may be chained without checking whether their intermediate alphabets and state assumptions agree. Alternative: compose transducers with explicit compatibility conditions and verify that the composite preserves the intended mapping.

**1378. Inverse transformation ambiguity.** Similarity: a system may assume that a transformation can be reversed because it is deterministic in the forward direction. Alternative: represent whether the inverse is unique, set-valued, or impossible because information was discarded.

**1379. Streaming output delay.** Similarity: a transducer may be required to emit output immediately even when later input determines the correct result. Alternative: model bounded or unbounded output delay explicitly and test whether the task admits an online solution.

**1380. Transformation equivalence.** Similarity: two rewriting systems may be judged equivalent because they match on a limited set of examples. Alternative: compare their complete input-output relations over a defined domain, or state the exact restricted domain over which equivalence is established.

### KE. Registers, symbolic identities, and streaming computation

**1381. Register automata for unbounded identities.** Similarity: every encountered entity identifier may be assigned a fixed vocabulary slot. Alternative: use a finite set of registers that can store and compare arbitrary identity values without requiring a finite identifier vocabulary.

**1382. Equality-pattern reasoning.** Similarity: identity comparisons may rely on learned similarity scores. Alternative: separate exact equality, inequality, and unknown identity relations so that arbitrary new identifiers can be handled consistently.

**1383. Register freshness.** Similarity: a newly observed identifier may accidentally inherit state from a previous entity that used a similar representation. Alternative: define fresh-register allocation and explicit lifetime rules, then test repeated creation and reuse.

**1384. Streaming automaton with bounded memory.** Similarity: a streaming task may accumulate the full input even when only a compact summary is needed. Alternative: define a bounded-state streaming machine and determine whether its summary is sufficient for every future decision.

**1385. Online versus offline recognition.** Similarity: a task may be treated as if all input were available before any decision. Alternative: distinguish online recognition, where decisions must be made incrementally, from offline recognition, where the complete sequence is available.

**1386. Adversarial stream ordering.** Similarity: a stream processor may be evaluated only on a convenient input order. Alternative: permute independent events and construct worst-case orderings to expose hidden assumptions about arrival order and retained state.

### KF. Expressivity boundaries and formal guarantees

**1387. Language-class capability declarations.** Similarity: a reasoning component may claim general sequence understanding without identifying the class of patterns it can represent exactly. Alternative: declare whether its mechanism is finite-state, pushdown, context-sensitive, or another formal class, with clear limits.

**1388. Pumping-boundary counterexamples.** Similarity: a finite-state mechanism may appear capable because all tested examples are short. Alternative: use lengthening families of inputs that expose patterns requiring memory beyond a finite-state representation.

**1389. Closure-property checks.** Similarity: a transformation or combination may be assumed to preserve the original mechanism's expressive class. Alternative: check whether the relevant class is closed under the proposed union, intersection, complement, substitution, or composition operation.

**1390. Alternation versus nondeterminism.** Similarity: multiple possible transitions may be treated as one undifferentiated branching mechanism. Alternative: distinguish existential choice from universal branching, since accepting one successful path and satisfying all required paths have different semantics.

**1391. Decision versus recognition.** Similarity: recognizing that a valid structure exists may be confused with constructing or selecting one. Alternative: specify whether a component only decides membership, produces a witness, counts witnesses, or ranks valid structures.

**1392. Formal expressivity fallback.** Similarity: when a mechanism reaches its expressive limit, it may silently produce an approximate answer. Alternative: detect the violated capability boundary and explicitly dispatch to a more expressive representation or return an unresolved result.

### KG. Additional candidate architecture combinations

1. **Finite-state semantic controller:** uses minimized automata for bounded procedural and sequential distinctions, with explicit checks for state aliasing and memory limits.
2. **Stack-augmented reasoning engine:** combines learned interpretation with pushdown state for recursive and nested dependencies, exposing depth limits rather than hiding them.
3. **Tree-and-graph automaton reasoner:** selects structural automata for hierarchical objects and identity-preserving graph traversal for shared or cyclic structures.
4. **Compositional transducer network:** chains state-aware transformations with typed intermediate alphabets, alignment records, and equivalence checks.
5. **Register-based entity processor:** handles unbounded symbolic identities using finite registers, exact equality tests, freshness rules, and explicit lifetimes.
6. **Expressivity-aware hybrid:** declares each component's formal capability class and dispatches tasks when their required structure exceeds that component's proven boundary.

### KH. New architecture tests

1. **Distinguishable-state test:** construct histories with identical current outputs but different future behavior and verify that the machine does not merge them.
2. **Finite-memory limit test:** increase sequence length and nesting requirements until a finite-state component's limitations become observable.
3. **Nested-scope test:** generate deeply nested structures and verify correct push/pop matching and continuation restoration.
4. **Tree-composition test:** compare whole-tree evaluation with recursively composed subtree states and verify identical results.
5. **Graph-identity test:** represent shared substructures and cycles, then verify that traversal preserves identity and terminates according to its declared rules.
6. **Transducer-composition test:** compose several transformations and verify intermediate compatibility and end-to-end output equivalence.
7. **Inverse-ambiguity test:** apply a lossy transformation and verify that the system reports multiple possible originals rather than inventing a unique inverse.
8. **Register-freshness test:** introduce many previously unseen identifiers and verify exact equality, inequality, and isolation across register reuse.
9. **Online-order test:** stream the same logical events in different arrival orders and verify the declared online behavior and order assumptions.
10. **Expressivity-boundary test:** supply a pattern outside a component's formal capability class and verify explicit fallback or unresolved status rather than silent approximation.

### KI. Unknowns to investigate

- Which formal automaton classes provide useful exact guarantees for real-world reasoning tasks without forcing the entire model into a brittle symbolic representation?
- How should learned latent components exchange state with finite-state, stack-based, tree, graph, and register automata while preserving the guarantees of each formal component?
- Can a system infer the minimum expressive class required by a new task reliably enough to select an architecture before attempting the full computation?

These remain open research questions, not selected architecture decisions.

## 1AR. Thirty-ninth deep-ML pass: transactional knowledge state and incremental inference

This pass investigates database transaction theory as a model for changing internal knowledge safely. It focuses on how an inference system reads a consistent state, stages proposed changes, detects conflicting updates, and maintains derived conclusions when source facts change.

### KJ. Transaction boundaries for inference

**1393. Atomic reasoning updates.** Similarity: a multi-step inference may publish intermediate conclusions before the complete reasoning operation succeeds. Alternative: stage all conclusions as one transaction and expose them only when the operation commits successfully.

**1394. Read snapshots for coherent reasoning.** Similarity: different steps in one answer may retrieve facts from different versions of a changing knowledge store. Alternative: bind the complete reasoning operation to one consistent read snapshot and record that snapshot's identity.

**1395. Write-set declaration.** Similarity: an inference operation may modify whichever facts its execution happens to touch. Alternative: declare its intended write set and reject or review modifications outside that set.

**1396. Commit validation.** Similarity: a conclusion may be committed because its local calculation succeeded, even though its assumptions changed during calculation. Alternative: validate all read dependencies and write conflicts immediately before commit.

**1397. Abort without residue.** Similarity: a failed reasoning operation may leave partial state changes that influence later answers. Alternative: define rollback over every state mutation in the transaction and test that abort leaves the prior committed state unchanged.

**1398. Nested reasoning transactions.** Similarity: a subtask may publish changes that the parent task later needs to reject. Alternative: allow nested transactions whose changes remain provisional until the parent commits, with explicit rules for savepoints and rollback.

### KK. Isolation and conflicting updates

**1399. Conflict serializability.** Similarity: concurrent reasoning operations may produce a result that cannot arise from any valid sequential order. Alternative: construct a dependency graph of conflicting reads and writes and reject schedules containing a serialization cycle.

**1400. Snapshot-isolation write skew.** Similarity: two operations may each read a valid snapshot and independently update different records, jointly violating a global invariant. Alternative: validate cross-record constraints at commit, not only direct write-write conflicts.

**1401. Predicate conflict detection.** Similarity: a transaction may depend on the absence of matching records without recording that dependency. Alternative: track predicate reads or equivalent range dependencies so a concurrent insertion cannot silently invalidate the conclusion.

**1402. Read-your-writes consistency.** Similarity: an operation may fail to observe its own staged conclusions in later steps. Alternative: define whether a transaction reads its private writes and ensure the behavior is consistent throughout its reasoning sequence.

**1403. Repeatable-read semantics.** Similarity: a fact may change between two reads within one reasoning operation. Alternative: specify whether repeated reads must return the same version and detect when the chosen isolation level permits a changed result.

**1404. Isolation-level selection.** Similarity: every reasoning task may use one global consistency policy. Alternative: select an explicit isolation level according to the consequences of inconsistency, and disclose when weaker isolation is used.

### KL. Versioned facts and multi-version state

**1405. Multi-version knowledge records.** Similarity: updating a fact may overwrite the prior value and erase the state against which an earlier conclusion was made. Alternative: retain versioned records and let each inference transaction read the appropriate historical version.

**1406. Version visibility rules.** Similarity: all stored versions may be treated as equally available. Alternative: define which versions are visible to a transaction based on its snapshot and commit boundary.

**1407. Historical reconstruction.** Similarity: an earlier answer may be difficult to reproduce after knowledge has changed. Alternative: preserve the committed versions and dependency snapshot needed to reconstruct the answer's information state.

**1408. Concurrent version conflict resolution.** Similarity: two updates to the same conceptual fact may be resolved by whichever arrives last. Alternative: compare their evidence, scope, authority, and dependency versions before selecting, retaining, or flagging the competing updates.

**1409. Version garbage-collection safety.** Similarity: old versions may be deleted based only on age or storage pressure. Alternative: retain every version still needed by active snapshots, unresolved derivations, audit requirements, or reproducible answers.

**1410. Read-time versus commit-time truth.** Similarity: a conclusion may be treated as simply true or false despite depending on when its source was observed. Alternative: distinguish truth at the transaction's read snapshot from validity against the latest committed state.

### KM. Incremental maintenance of derived conclusions

**1411. Dependency-directed invalidation.** Similarity: changing one source fact may trigger either no recalculation or a complete rebuild. Alternative: maintain a dependency graph and invalidate only conclusions whose derivations depend on the changed fact.

**1412. Incremental view maintenance.** Similarity: every derived relationship may be recomputed from the entire knowledge base after each update. Alternative: propagate insertions and deletions through derivation rules to update only the affected derived results.

**1413. Retraction of multiply supported conclusions.** Similarity: removing one supporting fact may incorrectly remove a conclusion that has other valid derivations. Alternative: track distinct derivation supports and retract the conclusion only when all sufficient supports have disappeared.

**1414. Deletion-induced discovery.** Similarity: inference may react to newly added facts but overlook conclusions that become valid only after conflicting or blocking facts are removed. Alternative: treat deletions as first-class inference events and reevaluate affected defaults, exclusions, and constraints.

**1415. Differential update propagation.** Similarity: an update may be represented only as a new complete state. Alternative: represent the precise change delta and propagate its positive and negative effects through dependent computations.

**1416. Incremental recomputation equivalence.** Similarity: a faster incremental result may be trusted without comparison to a full recomputation. Alternative: verify on bounded cases that incremental maintenance produces the same result as rebuilding from the current committed state.

### KN. Query semantics and materialized reasoning results

**1417. Materialized conclusion validity.** Similarity: a cached conclusion may remain available after its supporting facts change. Alternative: attach dependency versions and require validation or refresh before reuse.

**1418. Query-plan semantic preservation.** Similarity: an inference query may be reordered for convenience without checking whether the operations commute. Alternative: preserve the query's formal meaning when changing join order, evaluation order, or operator placement.

**1419. Predicate pushdown conditions.** Similarity: filters may be moved earlier because doing so appears to reduce work. Alternative: move a predicate only when its semantics remain equivalent across null-like values, uncertain facts, aggregation, and non-monotonic operators.

**1420. Join multiplicity preservation.** Similarity: combining relationships may accidentally collapse multiple distinct matches into one. Alternative: preserve the declared set, bag, or weighted multiplicity semantics through every join and projection.

**1421. Empty-result semantics.** Similarity: no matching record may be interpreted as proof that a proposition is false. Alternative: distinguish an empty query result from a closed-world negative conclusion, especially when the knowledge source is incomplete.

**1422. Query result stability.** Similarity: the same query may silently produce a different result as underlying records change. Alternative: bind each result to a snapshot and separately expose whether it remains valid against the latest state.

### KO. Constraint-preserving state transitions

**1423. Invariant-aware commit.** Similarity: each record update may be locally valid while the resulting knowledge state violates a global invariant. Alternative: evaluate declared invariants against the complete proposed transaction state before commit.

**1424. Deferred constraint checking.** Similarity: a temporary intermediate state may be rejected even though the complete transaction would restore consistency. Alternative: allow explicitly deferred constraints and check them at the transaction's defined validation boundary.

**1425. Constraint dependency indexing.** Similarity: every invariant may be reevaluated after every update. Alternative: index which state components each invariant depends on and reevaluate only potentially affected constraints.

**1426. Compensating transactions.** Similarity: an already committed incorrect conclusion may be edited in place as if it never existed. Alternative: issue a compensating transaction that explicitly reverses its effects while preserving the history of the original commit.

**1427. Idempotent reasoning operations.** Similarity: retrying an interrupted operation may duplicate conclusions or side effects. Alternative: assign stable operation identities and define idempotent commit behavior for repeated execution.

**1428. Transaction outcome certainty.** Similarity: a timeout or interrupted response may be treated as proof that a transaction failed. Alternative: distinguish committed, aborted, and unknown outcomes, then query the transaction identity before retrying an uncertain operation.

### KP. Additional candidate architecture combinations

1. **Snapshot-bound reasoner:** evaluates each answer against a stable multi-version knowledge snapshot and records the exact state used.
2. **Serializable inference coordinator:** stages concurrent reasoning updates, detects dependency conflicts, and commits only schedules that preserve declared consistency.
3. **Incremental derivation engine:** maintains conclusions through dependency-indexed insertions, deletions, and support tracking instead of rebuilding the entire knowledge state.
4. **Version-aware conclusion cache:** reuses derived results only when their source versions and query semantics remain valid.
5. **Invariant-checked knowledge transaction system:** validates global constraints, handles deferred checks, and records compensating transactions for corrections.
6. **Adaptive-isolation architecture:** selects consistency guarantees by task consequence and explicitly reports when a result was computed under weaker isolation.

### KQ. New architecture tests

1. **Atomicity test:** interrupt a multi-step update at every stage and verify that no partial conclusions become committed.
2. **Snapshot-consistency test:** change source facts during an inference operation and verify that all reads obey the declared snapshot semantics.
3. **Write-skew test:** run two individually valid transactions whose combined result violates a global invariant and verify that commit validation catches the conflict.
4. **Predicate-conflict test:** make a transaction depend on the absence of matching records, insert a matching record concurrently, and verify that the dependency is detected.
5. **Multi-version reconstruction test:** reproduce an earlier answer from its recorded snapshot after newer versions have been committed.
6. **Multiple-support retraction test:** remove one derivation of a conclusion while retaining another and verify that the conclusion remains supported.
7. **Incremental-equivalence test:** apply a sequence of insertions and deletions and compare incremental results with a full recomputation after every change.
8. **Query-rewrite test:** reorder eligible query operations and verify semantic equivalence, including multiplicity and incomplete-data behavior.
9. **Invariant-commit test:** stage individually valid changes that jointly violate an invariant and verify that the transaction is rejected or explicitly left provisional.
10. **Unknown-outcome retry test:** simulate an interrupted commit response and verify that the system checks the original transaction identity before retrying.

### KR. Unknowns to investigate

- Which transaction-isolation guarantees are necessary for different classes of inference, and how can the system choose among them without making ordinary reasoning prohibitively rigid?
- How can incremental maintenance remain correct when learned inference operators are probabilistic, context-dependent, or not monotonic under additions and deletions?
- What is the right boundary between immutable historical conclusions, invalidated current conclusions, and compensating updates when the system revises its knowledge?

These remain open research questions, not selected architecture decisions.

## 1AS. Fortieth deep-ML pass: term rewriting, normalization, and symbolic equivalence

This pass examines term-rewriting systems as an inference mechanism: a model represents a problem as structured expressions and applies meaning-preserving rewrite rules. The central questions are whether different rewrite paths converge, whether rewriting terminates, how equivalent expressions are recognized, and how learned proposals can be constrained by formal rewrite properties.

### KS. Rewrite rules and normalization

**1429. Explicit rewrite relations.** Similarity: a model may transform an expression through opaque latent changes that cannot be inspected as individual steps. Alternative: represent selected transformations as rewrite rules with explicit left-hand patterns, right-hand results, and applicability conditions.

**1430. Normal-form targets.** Similarity: an expression may be considered improved whenever it becomes shorter or more familiar. Alternative: define a normal-form predicate based on the task's semantics and stop rewriting only when no permitted rule applies.

**1431. Canonical representation selection.** Similarity: equivalent expressions may retain different forms and therefore compare as unrelated objects. Alternative: map expressions to a canonical representative when the rewrite theory supports a unique canonical form.

**1432. Rewrite-step justification.** Similarity: a sequence of transformations may be accepted because its final result looks plausible. Alternative: retain each matched rule and substitution so every transformation can be checked independently.

**1433. Contextual rewriting.** Similarity: rules may be applied only to complete expressions. Alternative: define whether a rule can rewrite a subexpression inside a larger context and preserve the surrounding structure exactly.

**1434. Conditional rewrite rules.** Similarity: a transformation may be applied without checking the assumptions that make it valid. Alternative: attach explicit conditions to rules and require those conditions to be established before rewriting.

### KT. Termination, confluence, and rewrite strategy

**1435. Termination measures.** Similarity: repeated rewriting may continue until an arbitrary iteration limit is reached. Alternative: identify a well-founded measure that decreases on every permitted rewrite, or explicitly mark termination as unproven.

**1436. Rewrite-loop detection.** Similarity: a sequence may revisit a prior expression through different rule applications. Alternative: detect repeated term states and report a cycle, while distinguishing true cycles from equivalent forms represented differently.

**1437. Confluence checking.** Similarity: different rule orders may produce different final expressions. Alternative: test whether divergent rewrite paths can be joined to a common result, and expose non-confluent regions when they cannot.

**1438. Critical-pair analysis.** Similarity: overlapping rule patterns may conflict only after a problematic example appears. Alternative: inspect overlaps between rule left-hand sides and generate critical pairs that reveal potential divergence.

**1439. Strategy-sensitive results.** Similarity: the order of applying valid rules may be treated as an implementation detail. Alternative: define a rewrite strategy—such as innermost, outermost, or parallel—and test whether the chosen strategy changes termination or results.

**1440. Fair rewrite scheduling.** Similarity: a preferred rule may repeatedly execute while another applicable rule is starved. Alternative: define fairness conditions so persistent eligible rewrites are eventually considered, subject to declared resource limits.

### KU. Equality, congruence, and equivalence classes

**1441. Equality saturation.** Similarity: a system may commit early to one rewritten expression and discard other equivalent forms. Alternative: retain an equivalence class of expressions while exploring valid rewrites, then select a representative according to task-specific criteria.

**1442. Congruence closure.** Similarity: equality between two components may not propagate to larger expressions containing them. Alternative: maintain congruence so equal subterms imply equality of corresponding compound terms under the declared operators.

**1443. Equality explanation graphs.** Similarity: an equivalence engine may report that two terms are equal without explaining why. Alternative: preserve the chain of asserted equalities and rewrite justifications that connects them.

**1444. Theory-aware equivalence.** Similarity: syntactic inequality may be mistaken for semantic difference. Alternative: evaluate equivalence modulo explicitly selected theories, such as associativity, commutativity, or identity laws, without silently assuming unsupported laws.

**1445. Distinguishing equality from similarity.** Similarity: close semantic resemblance may be treated as exact equality. Alternative: keep symbolic equality, provable equivalence, approximate similarity, and unresolved comparison as separate outcomes.

**1446. Equivalence-class growth control.** Similarity: retaining every equivalent expression may cause uncontrolled expansion. Alternative: bound exploration while preserving a record of omitted alternatives and avoid presenting a resource-limited subset as complete.

### KV. Variables, substitutions, and matching

**1447. Capture-avoiding substitution.** Similarity: replacing a variable may accidentally change the meaning of a nested binding. Alternative: use capture-avoiding substitution with explicit scope handling and fresh-variable generation.

**1448. Unification with occurs checks.** Similarity: two expressions may be declared unifiable even when the proposed substitution creates an invalid self-containing term. Alternative: apply occurs checks where finite-tree semantics require them and declare any rational-tree alternative explicitly.

**1449. Matching versus unification.** Similarity: one-way pattern matching and symmetric equation solving may be treated as the same operation. Alternative: distinguish matching a rule pattern against a term from solving for substitutions on both sides.

**1450. Substitution composition.** Similarity: sequential substitutions may be applied in an order that changes or loses their intended effect. Alternative: define substitution composition formally and test that applying a composed substitution matches sequential application.

**1451. Variable identity across rule applications.** Similarity: variables reused in separate rule instances may accidentally share bindings. Alternative: standardize rule variables apart for each application and retain their scope-local identities.

**1452. Higher-order pattern boundaries.** Similarity: all variable positions may be treated as ordinary first-order placeholders. Alternative: identify when a rule requires variables to stand for functions or structured binding contexts, and use higher-order matching only under explicit restrictions.

### KW. Graph rewriting and shared expression structure

**1453. Term graphs instead of duplicated trees.** Similarity: repeated subexpressions may be copied into separate tree branches, obscuring shared identity. Alternative: represent shared subterms as graph nodes and preserve sharing during rewriting.

**1454. Graph-rewrite locality.** Similarity: a local rewrite may unintentionally alter every occurrence of a shared node. Alternative: distinguish rewriting a shared node globally from copying it and rewriting only one occurrence.

**1455. Cycle-aware graph terms.** Similarity: every expression may be assumed to be a finite acyclic tree. Alternative: declare whether cyclic term graphs are permitted and define equality, traversal, and rewrite behavior for cycles.

**1456. Sharing-sensitive equivalence.** Similarity: two expressions may be treated as equivalent without considering whether sharing changes evaluation or resource semantics. Alternative: specify whether graph sharing is semantically invisible or observable for the relevant operation.

**1457. Graph rewrite matching.** Similarity: matching a rule against a graph may ignore aliasing constraints. Alternative: include node identity and shared-reference conditions in the match so a rule cannot accidentally match incompatible graph shapes.

**1458. Rewrite preservation of graph invariants.** Similarity: a rewrite may preserve the visible expression while breaking graph-specific invariants. Alternative: state and verify invariants such as reference validity, permitted cycles, and ownership of shared nodes after each rewrite.

### KX. Learned rule proposals and verified rewriting

**1459. Learned rewrite proposal separation.** Similarity: a learned model may both invent a transformation and certify that it is valid. Alternative: let the learned component propose candidate rules while a separate checker validates their applicability and semantic conditions.

**1460. Rule induction from equivalent examples.** Similarity: repeated co-occurrence of two forms may be treated as proof that one can replace the other. Alternative: infer candidate rewrite rules from examples but keep them provisional until checked against a formal theory or explicit evidence.

**1461. Counterexample-guided rule refinement.** Similarity: a failed rewrite may cause the entire rule to be discarded. Alternative: use counterexamples to identify missing conditions, overbroad patterns, or invalid substitutions and refine the rule's scope.

**1462. Local proof obligations.** Similarity: every rewrite may require reconstructing a complete proof from the original problem. Alternative: attach a local proof obligation to each rule and compose those certificates along the rewrite sequence.

**1463. Rewrite-rule version compatibility.** Similarity: a stored expression may be normalized under one rule set and later interpreted under another. Alternative: bind normalized results to a rule-set version and revalidate them when relevant rules change.

**1464. Verified fallback from rewriting.** Similarity: failure to normalize may be treated as evidence that no solution exists. Alternative: distinguish nontermination, incomplete search, unsupported rules, and proven absence of a normal form, then fall back to another reasoning mechanism when appropriate.

### KY. Additional candidate architecture combinations

1. **Verified term-rewriting reasoner:** applies explicit, condition-checked rewrite rules and records a checkable justification for every transformation.
2. **Confluent normalization engine:** analyzes termination and critical pairs, selecting rule systems with strong normalization and confluence guarantees where available.
3. **Equality-saturation reasoner:** retains equivalent expression alternatives, maintains congruence, and extracts a representative only after task-specific evaluation.
4. **Scope-safe unification engine:** combines capture-avoiding substitution, variable standardization, occurs checks, and explicit matching/unification semantics.
5. **Shared term-graph processor:** performs graph-aware rewriting while preserving aliasing, sharing, cycle, and reference invariants.
6. **Learned-proposal verified-rewrite hybrid:** uses learned systems to suggest rules and search paths while independent formal checks validate every accepted rewrite.

### KZ. New architecture tests

1. **Normal-form test:** apply the declared rewrite system to representative terms and verify that every reported normal form has no remaining applicable rule.
2. **Termination test:** exercise known terminating and non-terminating rule sets and verify that the system distinguishes proof of termination from cycle detection or timeout.
3. **Confluence test:** generate divergent rewrite paths and check whether they can be joined to a common result.
4. **Critical-pair test:** construct overlapping rule patterns and verify that critical pairs are detected and analyzed.
5. **Theory-equivalence test:** compare terms under explicitly enabled algebraic laws and verify that unsupported equivalences are not assumed.
6. **Substitution-safety test:** use nested variable scopes and self-referential candidates to verify capture avoidance, variable freshness, and occurs-check behavior.
7. **Unification-composition test:** compare sequential substitutions with their composed form and verify identical results under the declared substitution semantics.
8. **Graph-sharing test:** rewrite one occurrence of a shared subterm and verify that local versus global effects follow the declared sharing policy.
9. **Certificate-checking test:** mutate a rewrite step or its justification and verify that the independent checker rejects the invalid certificate.
10. **Rule-version test:** normalize a term under one rule-set version, change a relevant rule, and verify that stale normalized results are revalidated rather than silently reused.

### LA. Unknowns to investigate

- Can useful portions of a learned model's latent computation be expressed as rewrite systems with enough structure to obtain termination, confluence, or local correctness guarantees?
- How should equality saturation interact with uncertain learned equivalences when some proposed rewrites are plausible but not proven semantics-preserving?
- Which mixture of tree rewriting, graph rewriting, and learned transformations gives the best balance between expressive reasoning and checkable correctness?

These remain open research questions, not selected architecture decisions.

## 1AT. Forty-first deep-ML pass: satisfiability engines, conflict learning, and theory solving

This pass examines solver architectures as internal reasoning components. It focuses on how a system represents a question as a formal set of constraints, searches for a satisfying assignment, learns from conflicts, explains impossibility, and combines distinct mathematical theories. The subject is solver behavior at inference time, not training or hardware.

### LB. Boolean satisfiability and search state

**1465. Explicit satisfiability queries.** Similarity: a model may blend requirements into a general plausibility score and return a candidate that violates one hard requirement. Alternative: encode mandatory conditions as a satisfiability problem and require a candidate assignment to satisfy every hard clause.

**1466. Partial-assignment semantics.** Similarity: an incomplete candidate may be treated as either valid or invalid before enough variables are assigned. Alternative: represent each variable as true, false, or unassigned and distinguish a still-viable partial assignment from a complete satisfying assignment.

**1467. Unit propagation as forced inference.** Similarity: a system may repeatedly reconsider all requirements even when one remaining literal is logically forced. Alternative: propagate unit clauses until no further forced assignments exist, recording the clause responsible for each implication.

**1468. Watched-literal dependency tracking.** Similarity: every clause may be rescanned after every assignment. Alternative: maintain watched literals so only clauses whose watched conditions are affected need immediate inspection, while preserving exact propagation semantics.

**1469. Decision heuristics separated from validity.** Similarity: the search preference for a variable or value may be confused with evidence that the choice is correct. Alternative: let heuristics order decisions while logical propagation and conflict analysis determine validity independently.

**1470. Complete versus incomplete search outcomes.** Similarity: a search that stops without finding a solution may be reported as proof that none exists. Alternative: distinguish satisfiable with witness, unsatisfiable with proof, and unknown because the search was incomplete or interrupted.

### LC. Conflict analysis and learned constraints

**1471. Conflict-directed backtracking.** Similarity: after a contradiction, a search may undo only the most recent choice. Alternative: analyze the causes of the conflict and backtrack directly to the earliest decision level needed to restore consistency.

**1472. Learned conflict clauses.** Similarity: a discovered contradiction may be discarded after the search retreats. Alternative: derive a clause that excludes the conflicting combination and retain it so the same failure is not repeated.

**1473. First unique implication point analysis.** Similarity: conflict explanations may include many assignments that are not necessary to explain the current contradiction. Alternative: identify a first unique implication point and derive a compact asserting clause that enables a targeted backjump.

**1474. Learned-clause validity checking.** Similarity: a learned restriction may be trusted because it came from an internal solver. Alternative: preserve a derivation showing that the learned clause follows from the original constraints and prior valid clauses.

**1475. Conflict minimization.** Similarity: every literal in a learned clause may be retained even when some are redundant. Alternative: minimize the conflict explanation while preserving logical consequence, and compare smaller clauses for future propagation value.

**1476. Conflict learning versus heuristic memory.** Similarity: a failed branch may be remembered only as a statistical penalty. Alternative: distinguish a logically entailed learned clause from a heuristic preference against a similar branch; only the former may rule out assignments.

### LD. Search organization and solver memory

**1477. Decision-level structure.** Similarity: all assignments may be stored in one flat sequence without recording which choices caused them. Alternative: group assignments by decision level and retain implication reasons so backtracking can restore a valid partial state.

**1478. Restarts with retained knowledge.** Similarity: a restart may erase useful search progress along with temporary assignments. Alternative: restart the decision trail while retaining valid learned clauses, and evaluate whether the retained knowledge improves later search.

**1479. Learned-clause deletion policy.** Similarity: every learned clause may be retained indefinitely or deleted solely by age. Alternative: estimate clause utility through activity, size, propagation history, and proof dependencies while never deleting original constraints.

**1480. Branching-variable activity.** Similarity: variables may be selected only by a fixed order or their surface frequency. Alternative: use conflict participation to guide branching, while keeping activity scores as search heuristics rather than logical facts.

**1481. Phase selection as a search hint.** Similarity: a preferred truth value may be treated as a semantic commitment. Alternative: store phase preferences as reversible search hints and allow conflicts to overturn them without changing the constraint theory.

**1482. Proof-preserving solver restart.** Similarity: restarting may make it difficult to explain why the final result follows from the original problem. Alternative: retain a proof trace or independently checkable derivation across restarts and clause maintenance.

### LE. Unsatisfiable cores and explanations

**1483. Unsatisfiable-core extraction.** Similarity: an impossible problem may produce only a generic failure message. Alternative: identify a subset of input constraints that is itself unsatisfiable and use it as a concrete explanation of the conflict.

**1484. Minimal versus irreducible cores.** Similarity: a core may be called minimal merely because no obvious constraint can be removed. Alternative: distinguish an inclusion-minimal core from a minimum-cardinality core and state which guarantee was achieved.

**1485. Assumption-labeled constraints.** Similarity: optional requirements may be mixed with permanent rules. Alternative: label assumptions explicitly so the solver can report which temporary conditions make the problem inconsistent.

**1486. Correction-set generation.** Similarity: an unsatisfiable result may identify conflicting requirements without showing how consistency could be restored. Alternative: compute candidate sets of constraints whose removal would make the remaining problem satisfiable.

**1487. Explanation projection.** Similarity: a formal core may be too technical to explain the actual user-facing contradiction. Alternative: map core elements back to source statements and preserve the distinction between the exact formal explanation and its natural-language rendering.

**1488. Independent proof checking.** Similarity: the component that searches for a solution may also be the only component judging its own proof. Alternative: emit a proof certificate that a smaller independent checker can validate without repeating the original search.

### LF. Optimization and weighted satisfiability

**1489. Hard constraints versus soft preferences.** Similarity: mandatory requirements and desirable properties may be combined in one weighted score. Alternative: preserve hard constraints as inviolable and optimize soft preferences only among satisfying assignments.

**1490. Weighted MaxSAT semantics.** Similarity: a candidate may be selected by informal preference aggregation. Alternative: represent soft clauses with explicit weights and find an assignment maximizing satisfied weight while respecting every hard clause.

**1491. Lexicographic optimization.** Similarity: priorities may be collapsed into one score whose trade-offs are difficult to interpret. Alternative: optimize objectives in declared priority order so lower-priority gains cannot override a higher-priority optimum.

**1492. Pareto solution enumeration.** Similarity: a single weighted optimum may hide valid alternatives that trade off different objectives. Alternative: identify nondominated satisfying assignments and preserve their trade-offs for a later decision process.

**1493. Optimality-gap reporting.** Similarity: the best candidate found so far may be presented as the proven optimum. Alternative: distinguish a feasible incumbent from a certified optimum and report a valid bound or gap when optimality remains unresolved.

**1494. Preference revision without constraint corruption.** Similarity: changing a preference may inadvertently alter what the system considers mandatory. Alternative: revise only soft objective terms and verify that the hard feasible region remains unchanged.

### LG. SMT and combination of mathematical theories

**1495. Theory-specific reasoning.** Similarity: all symbolic constraints may be handled by one generic Boolean mechanism. Alternative: combine Boolean search with specialized solvers for arithmetic, equality, arrays, bit-vectors, or other declared theories.

**1496. Theory-lemma exchange.** Similarity: a theory solver may discover an inconsistency that the Boolean search component cannot use. Alternative: return a theory lemma expressed over shared propositions so the Boolean solver can avoid the invalid combination.

**1497. Shared-term consistency.** Similarity: separate theory solvers may assign incompatible meanings to a shared expression. Alternative: coordinate equalities and disequalities over shared terms and verify that the combined interpretation is consistent.

**1498. Arithmetic boundary semantics.** Similarity: strict and non-strict inequalities may be treated as interchangeable near a boundary. Alternative: preserve exact relation types and test boundary cases, including equality, infeasibility, and unbounded regions.

**1499. Nonlinear theory limits.** Similarity: a solver may return a numerical candidate for nonlinear constraints without proving it satisfies the exact problem. Alternative: distinguish exact theory results from numerical approximations and report the conditions under which a result is certified.

**1500. Theory-combination completeness boundaries.** Similarity: combining individually capable solvers may be assumed to yield a complete combined solver. Alternative: state the combination method's assumptions and identify cases where interaction between theories can defeat completeness or decidability.

### LH. Additional candidate architecture combinations

1. **CDCL inference core:** combines Boolean constraint representation, unit propagation, conflict analysis, learned clauses, and non-chronological backtracking.
2. **Proof-producing satisfiability engine:** returns witnesses or checkable unsatisfiability certificates, keeping incomplete search distinct from proof.
3. **Core-and-repair reasoner:** extracts unsatisfiable cores, identifies assumption conflicts, and generates candidate correction sets without silently weakening mandatory rules.
4. **Lexicographic constraint optimizer:** separates hard requirements from prioritized preferences and reports whether the returned solution is feasible, optimal, or bounded.
5. **Theory-combination reasoner:** couples Boolean search with specialized arithmetic, equality, and data-structure theories through shared-term coordination and theory lemmas.
6. **Learned-guidance formal solver:** uses a learned component to suggest branching order and candidate phases while a formal solver retains exclusive authority over satisfiability and proof.

### LI. New architecture tests

1. **Partial-assignment test:** verify that unassigned variables remain unknown and that only complete satisfying assignments are reported as solutions.
2. **Propagation-reason test:** create forced assignments and verify that each propagated literal retains a valid clause-level explanation.
3. **Conflict-backjump test:** construct a conflict whose cause is not the most recent decision and verify non-chronological backtracking reaches the correct level.
4. **Learned-clause soundness test:** independently check every learned clause against the original constraint set and its recorded derivation.
5. **Restart-retention test:** restart search and verify that valid learned clauses remain active while temporary assignments are cleared.
6. **Unsatisfiable-core test:** generate a contradictory constraint set and verify that the returned core is itself unsatisfiable and correctly mapped to source constraints.
7. **Hard-soft separation test:** vary soft preferences and verify that no optimization result violates a hard constraint.
8. **Optimality-status test:** interrupt optimization before proof and verify that the incumbent is not mislabeled as optimal.
9. **Theory-boundary test:** combine Boolean and arithmetic constraints at strict and non-strict boundaries and verify exact consistency handling.
10. **Proof-checker independence test:** alter a witness or unsatisfiability certificate and verify that an independent checker rejects the corrupted result.

### LJ. Unknowns to investigate

- Which parts of a general learned reasoner's internal decision process can be translated into satisfiability constraints without losing important uncertainty or context?
- How should a solver combine probabilistic candidate generation with exact hard constraints when the learned component proposes variables, clauses, or theories that are incomplete?
- Can conflict clauses and unsatisfiable cores become reusable semantic knowledge across related tasks without incorrectly transferring assumptions from one problem context to another?

These remain open research questions, not selected architecture decisions.

## 1AU. Forty-second deep-ML pass: probabilistic graphical inference and structured uncertainty

This pass examines probabilistic graphical models as explicit inference machinery. It focuses on factorization, conditional-independence structure, exact marginalization, message passing, approximate inference, and the limits of probabilistic conclusions. The goal is to compare structured probability computation with opaque confidence scores, not to revisit training procedures.

### LK. Factorization and conditional independence

**1501. Explicit joint factorization.** Similarity: a model may represent uncertainty as one undifferentiated confidence value. Alternative: factor a joint distribution into local factors and record which variables each factor connects.

**1502. Conditional-independence claims.** Similarity: variables may be treated as independent because they are far apart in a representation. Alternative: encode independence only when it follows from the declared graph and conditioning set, and expose the assumptions behind each separation.

**1503. Bayesian-network directionality.** Similarity: a dependency graph may be treated as an undirected association structure. Alternative: distinguish directed conditional distributions from undirected compatibility factors and preserve the different semantics.

**1504. Markov blanket inference.** Similarity: updating a belief may require reconsidering every variable in the model. Alternative: use the Markov blanket of a target variable to identify the local variables sufficient for its conditional distribution under the graph's assumptions.

**1505. Factor scope minimization.** Similarity: a factor may include variables that do not affect its value. Alternative: minimize each factor's scope where mathematically valid and verify that the represented joint distribution is unchanged.

**1506. Independence under conditioning changes.** Similarity: a dependency may be assumed to remain absent after adding evidence. Alternative: recompute relevant separation relationships when the conditioning set changes, since conditioning can create or remove dependencies.

### LL. Exact marginalization and elimination structure

**1507. Variable elimination order.** Similarity: marginalization may follow the order variables happen to appear. Alternative: select an elimination order that controls intermediate factor size while preserving exact marginal results.

**1508. Induced width estimation.** Similarity: inference difficulty may be judged only by the number of variables. Alternative: estimate induced graph width under candidate elimination orders to identify when exact inference will create large intermediate factors.

**1509. Sum-product versus max-product.** Similarity: the most probable complete assignment may be confused with the marginally most probable value of an individual variable. Alternative: distinguish summing over alternatives to compute marginals from maximizing to find a joint MAP assignment.

**1510. Marginal-MAP ordering.** Similarity: marginal variables and maximization variables may be eliminated in an arbitrary order. Alternative: preserve the noncommuting semantics of sum and max operations and test order restrictions for mixed marginal-MAP queries.

**1511. Partition-function semantics.** Similarity: normalized beliefs may be computed without knowing whether the underlying model has a finite normalizing constant. Alternative: track the partition function or its existence conditions and distinguish normalized distributions from unnormalized potentials.

**1512. Exact-inference feasibility boundary.** Similarity: a system may silently switch to approximation when exact inference becomes expensive. Alternative: report whether a result is exact, bounded, approximate, or unfinished, and identify the structural reason exact inference was not completed.

### LM. Junction trees and cluster-based reasoning

**1513. Clique-tree construction.** Similarity: local factors may be connected without ensuring that cluster overlaps preserve the required consistency property. Alternative: construct a junction tree satisfying the running-intersection property before using cluster message passing.

**1514. Separator consistency.** Similarity: neighboring clusters may produce incompatible marginal beliefs over their shared variables. Alternative: exchange separator messages and verify that adjacent clusters agree on their shared marginal.

**1515. Cluster-size trade-offs.** Similarity: a cluster representation may be selected by a fixed number of variables. Alternative: choose clusters based on induced width and factor complexity, while exposing the computational consequences of larger separators.

**1516. Calibrated versus uncalibrated beliefs.** Similarity: intermediate cluster values may be presented as globally consistent marginals. Alternative: mark beliefs as uncalibrated until message passing establishes separator consistency.

**1517. Local evidence insertion.** Similarity: new evidence may trigger rebuilding the entire cluster representation. Alternative: insert evidence into the affected clique and propagate only the messages whose values can change.

**1518. Junction-tree exactness assumptions.** Similarity: cluster message passing may be assumed exact regardless of graph construction. Alternative: state the required tree structure, factor coverage, and calibration conditions before claiming exact marginals.

### LN. Message passing and approximate inference

**1519. Sum-product message semantics.** Similarity: a message may be treated as a generic score passed between connected components. Alternative: define each message as a function over the separator variable and compute it by marginalizing the sending factor's other variables.

**1520. Loopy belief propagation status.** Similarity: convergence of messages may be interpreted as proof that the resulting beliefs are exact. Alternative: distinguish convergence from correctness and report that loopy belief propagation is generally approximate outside applicable special cases.

**1521. Message normalization.** Similarity: message magnitudes may grow or shrink numerically without changing the represented normalized belief. Alternative: normalize messages under a declared convention and preserve any scale information needed for partition-function calculations.

**1522. Damping and oscillation.** Similarity: oscillating messages may be mistaken for changing evidence. Alternative: use explicit damping or alternative update schedules as convergence aids, while retaining the distinction between numerical stabilization and exact inference.

**1523. Asynchronous message updates.** Similarity: every message may be updated in a rigid global round. Alternative: schedule local updates when inputs change and test whether the schedule affects convergence or the final approximation.

**1524. Message residual as stopping criterion.** Similarity: inference may stop after a fixed number of message rounds. Alternative: monitor message residuals and belief changes, while reporting that a small residual is not itself a proof of exactness.

### LO. Sampling-based probabilistic inference

**1525. Importance-weighted samples.** Similarity: samples may be treated as equally informative even when drawn from a proposal distribution unlike the target. Alternative: weight each sample by the target-to-proposal density ratio and monitor weight degeneracy.

**1526. Effective sample size.** Similarity: a large raw sample count may be assumed to guarantee a reliable estimate. Alternative: estimate effective sample size from normalized weights and distinguish nominal sample count from independent information.

**1527. Sequential resampling trade-offs.** Similarity: particle resampling may be performed at every step, discarding diversity unnecessarily. Alternative: resample according to a declared degeneracy threshold and measure the effect on particle diversity.

**1528. Particle impoverishment.** Similarity: repeated resampling may cause many particles to share the same ancestry. Alternative: monitor genealogical diversity and introduce justified rejuvenation moves when the target distribution permits them.

**1529. Markov-chain mixing diagnostics.** Similarity: a chain that has run for many steps may be assumed to have explored its target distribution. Alternative: inspect autocorrelation, effective sample size, multiple-chain agreement, and other diagnostics while acknowledging that diagnostics cannot prove convergence.

**1530. Sampling uncertainty versus model uncertainty.** Similarity: variation in an estimate may be attributed entirely to uncertainty in the underlying world. Alternative: separate finite-sample estimation error from uncertainty encoded by the probabilistic model itself.

### LP. Probabilistic semantics and evidence quality

**1531. Likelihood versus posterior distinction.** Similarity: a high likelihood may be reported as a high posterior probability without accounting for prior probability. Alternative: preserve the distinction between data likelihood, prior, evidence normalization, and posterior.

**1532. Prior sensitivity analysis.** Similarity: a posterior result may be treated as determined by observed evidence alone. Alternative: vary defensible priors and report which conclusions are robust and which depend materially on prior assumptions.

**1533. Likelihood misspecification.** Similarity: posterior concentration may be interpreted as certainty even when the likelihood model is wrong. Alternative: test alternative likelihood structures and distinguish precision conditional on a model from confidence that the model itself is adequate.

**1534. Calibration across query classes.** Similarity: one global calibration score may be assumed to apply to every kind of inference. Alternative: assess probability calibration by task class, evidence regime, and relevant conditioning context.

**1535. Impossible evidence and zero-probability events.** Similarity: conditioning on an event assigned zero probability may produce arbitrary or undefined results. Alternative: detect zero-probability evidence and require an explicit model-revision or regular conditional probability treatment rather than silently normalizing.

**1536. Probability semantics under approximation.** Similarity: approximate marginals may be displayed with the same status as exact probabilities. Alternative: attach method, approximation assumptions, and available error diagnostics to every approximate probabilistic result.

### LQ. Additional candidate architecture combinations

1. **Factor-graph reasoner:** represents uncertainty through local factors, explicit variable scopes, and graph-derived conditional-independence structure.
2. **Exact elimination engine:** selects variable-elimination orders using induced width and returns exact marginals when the structural cost is tractable.
3. **Junction-tree inference core:** constructs calibrated clique trees and performs exact local message passing with explicit separator consistency.
4. **Approximate message-passing engine:** supports loopy belief propagation, damping, asynchronous updates, and convergence diagnostics without mislabeling approximations as exact.
5. **Sequential sampling reasoner:** uses importance weighting, effective sample size, adaptive resampling, and particle-diversity diagnostics for complex posterior inference.
6. **Probability-audited hybrid:** combines exact and approximate inference while tracking priors, likelihood assumptions, model sensitivity, calibration scope, and numerical uncertainty.

### LR. New architecture tests

1. **Factorization test:** compare a declared factorized joint distribution with direct enumeration on small models and verify equality.
2. **Conditional-independence test:** construct collider and chain structures and verify that independence changes correctly when conditioning sets change.
3. **Elimination-order test:** run multiple valid orders and verify identical exact marginals while measuring intermediate factor widths.
4. **Marginal-MAP test:** construct a case where sum-max and max-sum orders differ and verify that the solver preserves the query's intended semantics.
5. **Junction-tree calibration test:** verify the running-intersection property and equality of separator marginals after calibration.
6. **Loopy-message test:** create a cyclic factor graph and verify that convergence is not reported as proof of exactness.
7. **Importance-weight test:** use a deliberately mismatched proposal distribution and verify correct weighting and effective-sample-size reporting.
8. **Particle-diversity test:** induce repeated resampling and verify that ancestry collapse is detected.
9. **Prior-sensitivity test:** vary plausible priors while holding likelihood evidence fixed and identify conclusions that change materially.
10. **Approximation-label test:** compare exact and approximate outputs and verify that method, status, and uncertainty diagnostics remain attached to the result.

### LS. Unknowns to investigate

- Which portions of a general learned model's uncertainty can be represented faithfully as a factor graph without imposing false conditional-independence assumptions?
- How should an inference engine allocate work between exact elimination, junction-tree methods, message passing, and sampling when graph structure changes during reasoning?
- What useful guarantees can be attached to approximate probabilistic beliefs when the underlying factorization itself may be incomplete or misspecified?

These remain open research questions, not selected architecture decisions.

## 1AV. Forty-third deep-ML pass: knowledge compilation, decision diagrams, and reusable inference circuits

This pass examines compilation of logical knowledge into representations that make repeated queries easier to answer. Instead of solving every query from scratch, a system compiles a constraint or knowledge base into a structured circuit with known properties. The focus is on representation structure, query capabilities, exact counting, and the trade-off between compilation cost and repeated inference.

### LT. Decision diagrams and canonical representations

**1537. Binary decision diagrams.** Similarity: a logical condition may remain as an expression tree that must be traversed repeatedly. Alternative: compile it into a directed acyclic decision graph whose internal nodes test variables and whose terminal nodes represent outcomes.

**1538. Variable ordering sensitivity.** Similarity: a decision diagram's size may be treated as an intrinsic property of the represented function. Alternative: evaluate variable orders explicitly because equivalent functions can produce dramatically different diagram sizes under different orders.

**1539. Reduced decision diagrams.** Similarity: duplicate subgraphs and redundant tests may remain in the compiled representation. Alternative: merge identical subgraphs and eliminate tests whose branches are equivalent, yielding a reduced canonical diagram under a fixed variable order.

**1540. Complemented-edge representation.** Similarity: negated subfunctions may be duplicated as separate graph structures. Alternative: represent negation through complemented edges where supported, reducing duplication while preserving exact Boolean semantics.

**1541. Multi-valued decision diagrams.** Similarity: every variable may be forced into a binary encoding even when its domain has several meaningful values. Alternative: use multi-valued decision nodes when direct domain representation reduces unnecessary encoding structure.

**1542. Decision-diagram equivalence checking.** Similarity: two compiled expressions may be compared by testing many assignments. Alternative: under a shared variable order and canonical reduction, compare canonical roots to decide function equivalence exactly.

### LU. Decomposable and deterministic circuit structure

**1543. Decomposable conjunctions.** Similarity: a conjunction may combine components that share variables, preventing independent evaluation. Alternative: compile conjunction nodes whose children have disjoint variable scopes, enabling structured composition and tractable operations.

**1544. Deterministic disjunctions.** Similarity: alternative branches may overlap, causing the same assignment to be represented more than once. Alternative: use disjunctions whose branches are mutually exclusive so counting and probability aggregation do not double-count assignments.

**1545. Smooth circuit structure.** Similarity: disjunctive branches may mention different variable sets, complicating model counting. Alternative: smooth the circuit so each branch accounts for the same relevant variables before applying counting operations.

**1546. Structured negation.** Similarity: negating a compiled circuit may require expanding it into a potentially enormous expression. Alternative: use a representation with supported negation operations or compile the complement under a controlled size policy.

**1547. Circuit property contracts.** Similarity: a compiled circuit may be used for counting or conditioning without knowing whether its structure supports those operations efficiently. Alternative: attach verified properties such as decomposability, determinism, smoothness, and scope.

**1548. Property-preserving circuit transformations.** Similarity: a circuit may be simplified by a rewrite that breaks the structural property responsible for efficient inference. Alternative: verify that every transformation preserves the required circuit properties or invalidate the associated capability guarantee.

### LV. Knowledge compilation and query reuse

**1549. Compile-once, query-many inference.** Similarity: the complete knowledge base may be searched again for every related question. Alternative: compile stable constraints into a reusable circuit and answer supported queries directly against that representation.

**1550. Compilation-query trade-off.** Similarity: compilation cost may be judged without considering how often the representation will be queried. Alternative: compare total compilation plus query cost over the expected query workload and choose compilation only when reuse justifies it.

**1551. Query language capability declarations.** Similarity: a compiled representation may be assumed to answer every possible query efficiently. Alternative: declare supported operations—such as conditioning, entailment, equivalence, counting, and optimization—and identify operations that require recompilation.

**1552. Conditioning without full recompilation.** Similarity: adding evidence may trigger a complete rebuild of the compiled knowledge base. Alternative: apply supported conditioning operations directly to the circuit and verify that the result retains the properties required by later queries.

**1553. Forgetting and projection.** Similarity: removing variables may be implemented by deleting their nodes, which can change the meaning of the remaining formula. Alternative: perform existential projection or the appropriate quantified operation and preserve the exact semantics of forgotten variables.

**1554. Compiled-query caching.** Similarity: repeated queries may be cached only by their surface text. Alternative: cache by normalized logical query, compiled knowledge version, evidence conditions, and relevant semantic settings.

### LW. Model counting and weighted inference

**1555. Exact model counting.** Similarity: the system may identify whether at least one satisfying assignment exists but not how many assignments satisfy the constraints. Alternative: count satisfying assignments using a compiled representation with verified counting properties.

**1556. Weighted model counting.** Similarity: all satisfying assignments may be treated as equally likely. Alternative: attach weights to assignments or literals and compute a weighted sum under clearly stated independence and normalization assumptions.

**1557. Marginal queries from compiled circuits.** Similarity: each probability query may require a fresh inference search. Alternative: evaluate compiled circuits under evidence and query weights to obtain repeated marginals when the representation supports the required operations.

**1558. Counting with don't-care variables.** Similarity: variables absent from a circuit may be ignored even though they contribute multiple assignments. Alternative: track the declared variable universe and account for omitted variables correctly in counts and probabilities.

**1559. Counting under partial evidence.** Similarity: evidence may be treated as a complete assignment even when only some variables are observed. Alternative: condition on the observed subset and sum over every unobserved variable included in the model.

**1560. Counting semantics under duplicate representations.** Similarity: multiple circuit paths may be mistaken for distinct models even when they represent the same assignment. Alternative: require deterministic structure or otherwise correct for overlap before reporting model counts.

### LX. Arithmetic circuits and differentiable evaluation

**1561. Arithmetic-circuit representation.** Similarity: a probability expression may be evaluated as a flat formula with repeated subexpressions. Alternative: compile it into a directed acyclic arithmetic circuit that shares common subcomputations.

**1562. Sum-product circuit semantics.** Similarity: addition and multiplication may be used as generic numerical operators without a clear probabilistic interpretation. Alternative: assign sum and product nodes explicit scope and weight semantics so evaluation corresponds to a defined marginal or partition computation.

**1563. Circuit evaluation under evidence.** Similarity: evidence may require rebuilding a probability expression for each observed assignment. Alternative: evaluate a reusable circuit with evidence-specific indicator values while retaining the original circuit structure.

**1564. Circuit derivatives for sensitivity.** Similarity: the influence of one input weight may be estimated by repeatedly perturbing and reevaluating the entire model. Alternative: use circuit derivatives where valid to calculate local sensitivity of the output to parameters or evidence weights.

**1565. Numerical stability in deep circuits.** Similarity: long products of small probabilities may underflow and distort the result. Alternative: use log-domain evaluation, scaling, or stable accumulation methods while preserving the circuit's mathematical meaning.

**1566. Circuit smoothness and completeness.** Similarity: an arithmetic circuit may be evaluated without checking whether all alternatives and variable scopes are represented consistently. Alternative: verify the structural conditions required for the intended sum-product interpretation before trusting its output.

### LY. Incremental compilation and representation lifecycle

**1567. Incremental knowledge-base compilation.** Similarity: every source change may require recompiling the entire knowledge base. Alternative: identify affected compiled components and update them incrementally when the compilation method supports a correctness-preserving update.

**1568. Compilation invalidation boundaries.** Similarity: a small source edit may leave a cached circuit in use even though its semantics changed. Alternative: record exact source dependencies and invalidate every compiled region whose meaning depends on the changed material.

**1569. Circuit sharing across related queries.** Similarity: each query may receive a separate compiled representation even when large subproblems are identical. Alternative: share common subcircuits while retaining query-specific roots, evidence, and variable scopes.

**1570. Compilation under changing vocabularies.** Similarity: adding a new variable or value may be treated as a harmless extension of an existing circuit. Alternative: distinguish extension-compatible changes from changes that invalidate variable ordering, domain assumptions, or circuit completeness.

**1571. Bounded compilation and anytime results.** Similarity: compilation may be treated as all-or-nothing. Alternative: expose partial compilation progress and usable intermediate results only when their semantics and supported operations are explicitly known.

**1572. Compiled representation provenance.** Similarity: a circuit may be reused without knowing which source constraints and compilation rules produced it. Alternative: attach source versions, variable universe, compiler semantics, and verified structural properties to every reusable compiled artifact.

### LZ. Additional candidate architecture combinations

1. **Canonical decision-diagram reasoner:** compiles Boolean knowledge into reduced ordered decision diagrams and uses canonical structure for exact equivalence and supported queries.
2. **Decomposable deterministic circuit engine:** compiles knowledge into circuits with verified decomposability, determinism, smoothness, and explicit operation guarantees.
3. **Compile-once query engine:** amortizes expensive compilation over repeated inference requests and caches normalized queries against versioned compiled knowledge.
4. **Weighted model-counting reasoner:** answers exact counting and probabilistic queries through compiled representations with explicit variable-universe and weight semantics.
5. **Arithmetic-circuit inference core:** evaluates reusable sum-product circuits, supports evidence substitution and sensitivity derivatives, and applies numerically stable evaluation.
6. **Incremental knowledge compiler:** tracks source dependencies, updates affected compiled regions, and invalidates stale artifacts when the knowledge base or variable universe changes.

### MA. New architecture tests

1. **Variable-order test:** compile the same Boolean function under several variable orders and verify semantic equivalence while measuring representation-size differences.
2. **Canonical-equivalence test:** reduce equivalent functions under the same variable order and verify that their canonical decision-diagram roots match.
3. **Circuit-property test:** independently inspect decomposability, determinism, smoothness, and scope before enabling operations that depend on them.
4. **Conditioning test:** apply partial evidence directly to a compiled circuit and compare its result with direct evaluation of the original knowledge base.
5. **Projection test:** forget selected variables using the declared quantifier semantics and compare the result with exhaustive enumeration on small instances.
6. **Model-count test:** compare compiled exact counts with exhaustive assignment enumeration, including variables absent from the circuit.
7. **Weighted-count test:** compare weighted circuit evaluation with direct weighted enumeration under the same declared weight model.
8. **Arithmetic-stability test:** evaluate deep circuits with very small factors and verify agreement between ordinary and numerically stable evaluation within declared precision.
9. **Incremental-compile test:** modify one source constraint and verify that incremental compilation matches a complete rebuild.
10. **Provenance-invalidation test:** alter a source dependency or variable universe and verify that stale compiled artifacts cannot be used as current results.

### MB. Unknowns to investigate

- Which compiled representation offers the best combination of compactness, exact query support, and updateability for a knowledge base that changes continuously?
- How can uncertain learned relations be incorporated into deterministic compiled circuits without falsely treating uncertain propositions as exact Boolean facts?
- Can a model learn to choose its own compilation target and variable ordering from the expected structure of future queries while preserving independently checkable correctness?

These remain open research questions, not selected architecture decisions.

## 1AW. Forty-fourth deep-ML pass: tensor-network representations and kernel-space inference

This pass explores two mathematical families for representing relationships without requiring one monolithic dense latent state. Tensor networks express high-order interactions through connected lower-order tensors; kernel methods express similarity and nonlinear relationships through geometry in feature spaces. The focus is their inference-time representational properties, not training procedures or hardware.

### MC. Tensor-network factorization and representation

**1573. High-order tensor factorization.** Similarity: a many-variable relationship may be stored as one unrestricted high-order tensor. Alternative: factor it into connected lower-order tensors and preserve the exact contraction semantics that reconstruct the represented interaction.

**1574. Tensor-train state representation.** Similarity: a long structured state may require a dense tensor whose size grows exponentially with its number of dimensions. Alternative: represent it as a chain of cores with explicit bond dimensions and evaluate whether the factorization retains the dependencies required by the task.

**1575. Tensor-network topology selection.** Similarity: all high-order relationships may be forced into one fixed factorization layout. Alternative: compare chain, tree, ring, and more general network topologies according to the dependency structure of the represented problem.

**1576. Bond-dimension meaning.** Similarity: compression capacity may be controlled by an arbitrary latent width with no structural interpretation. Alternative: treat bond dimension as the rank of information passed between tensor partitions and identify which distinctions are lost when it is bounded.

**1577. Exact versus truncated factorization.** Similarity: a truncated representation may be treated as equivalent to the original tensor. Alternative: distinguish exact factorization from rank truncation and attach a reconstruction-error bound or explicit unknown error status to the latter.

**1578. Gauge freedom in tensor representations.** Similarity: different internal tensor values may be interpreted as different represented knowledge even when they define the same overall tensor. Alternative: recognize gauge-equivalent internal parameterizations and compare the represented function rather than raw core values.

### MD. Tensor contraction and inference structure

**1579. Contraction-order optimization.** Similarity: a tensor network may be evaluated in the order its edges happen to be listed. Alternative: choose a contraction order that limits intermediate tensor size while preserving the exact scalar, vector, or tensor result.

**1580. Contraction width and complexity.** Similarity: inference cost may be estimated from the number of tensors alone. Alternative: analyze the width induced by the network topology and contraction order, since intermediate rank and size govern the actual complexity.

**1581. Boundary-tensor semantics.** Similarity: a query may be answered by collapsing every variable, including those whose values are requested. Alternative: preserve open indices for query variables and contract only hidden indices so the output retains its intended structure.

**1582. Evidence insertion into tensor networks.** Similarity: new evidence may require rebuilding the complete representation. Alternative: encode evidence as local boundary vectors or tensors and contract the affected network under the same declared semantics.

**1583. Tensor-network marginalization.** Similarity: marginal values may be estimated by a generic similarity score. Alternative: sum over hidden indices through exact contraction when tractable and explicitly label any approximate contraction method.

**1584. Network topology and conditional independence.** Similarity: tensor connections may be treated as arbitrary computational links. Alternative: distinguish representational connectivity from probabilistic conditional independence and declare the assumptions that make a tensor factorization correspond to a valid probabilistic model.

### ME. Low-rank structure and expressivity

**1585. Rank as interaction capacity.** Similarity: representation width may be increased without identifying which cross-partition interactions require it. Alternative: analyze the rank needed to express dependencies across partitions and identify where low-rank restrictions impose a real expressivity limit.

**1586. Separation-rank diagnostics.** Similarity: a model may be judged only by its overall approximation error. Alternative: inspect rank across different variable partitions to reveal which relationships are difficult to represent compactly.

**1587. Low-rank plus residual decomposition.** Similarity: a compact approximation may discard all information not captured by its dominant factors. Alternative: retain an explicit residual component and distinguish the dominant structured approximation from unresolved interaction detail.

**1588. Mixtures of tensor factorizations.** Similarity: one factorization may be expected to represent incompatible modes of interaction. Alternative: combine multiple factorized components with explicit mixture semantics and test whether each component captures a distinct structural regime.

**1589. Adaptive rank allocation.** Similarity: every partition may receive the same rank budget. Alternative: allocate rank according to the complexity and sensitivity of each interaction boundary, while recording where the representation remains capacity-limited.

**1590. Tensor approximation error propagation.** Similarity: local truncation errors may be evaluated independently even though later contractions can amplify them. Alternative: propagate approximation bounds through the network and report a bound on the final inference quantity when derivable.

### MF. Kernel spaces and implicit feature representations

**1591. Kernel-defined feature geometry.** Similarity: two inputs may be compared only through explicit feature vectors. Alternative: define an inner product in an implicit feature space through a kernel function, allowing nonlinear relationships to be evaluated without constructing the full feature map.

**1592. Kernel validity conditions.** Similarity: any function that produces plausible similarity scores may be treated as a usable kernel. Alternative: verify symmetry and positive semidefiniteness under the intended domain when the inference method requires a valid reproducing kernel.

**1593. Kernel choice as an inductive assumption.** Similarity: a similarity function may be treated as a neutral measurement. Alternative: state which invariances, smoothness assumptions, and notions of neighborhood are encoded by the kernel and test whether they match the task.

**1594. Kernel composition.** Similarity: separate similarity signals may be combined with an arbitrary weighted sum. Alternative: use kernel composition rules with known validity conditions and preserve the meaning of each component in the combined geometry.

**1595. Local versus global kernel geometry.** Similarity: one global similarity scale may be assumed appropriate across the entire input domain. Alternative: compare local and global kernel structures and detect regions where a single geometry collapses meaningful distinctions.

**1596. Kernel-induced equivalence limits.** Similarity: a zero or small kernel distance may be treated as proof that two inputs are semantically identical. Alternative: distinguish equality in the kernel's represented feature space from equality in the underlying domain, especially when the kernel is not injective.

### MG. Kernel inference and structured similarity

**1597. Kernel ridge inference semantics.** Similarity: a query result may be generated by unconstrained nearest-neighbor resemblance. Alternative: use a kernel-defined linear operator over the query similarities and state the regularization and solution semantics governing the result.

**1598. Representer-based query structure.** Similarity: a function over an input space may be assumed to require an arbitrary infinite-dimensional representation. Alternative: for applicable regularized problems, express the solution in terms of a finite span of kernel evaluations against reference cases.

**1599. Multiple-kernel decomposition.** Similarity: one similarity geometry may be forced to cover text, relations, time, and other distinct structures. Alternative: combine separately defined kernels for different information sources while preserving their individual semantics and valid composition conditions.

**1600. Kernel conditional dependence.** Similarity: pairwise similarity may be mistaken for conditional dependence after accounting for other variables. Alternative: use kernel-based dependence measures or conditional embedding methods when their assumptions hold, and distinguish them from ordinary similarity scores.

**1601. Kernel mean embeddings.** Similarity: a distribution may be summarized only by a small set of hand-selected statistics. Alternative: represent a distribution through its expected feature map in a suitable reproducing kernel Hilbert space and test which distributional distinctions the kernel can detect.

**1602. Distribution comparison through embeddings.** Similarity: two populations may be compared only through their individual sample pairs. Alternative: compare their kernel mean embeddings to measure distribution-level differences, with explicit attention to kernel characteristic properties and sampling uncertainty.

### MH. Hybrid tensor-kernel architectures and boundaries

**1603. Kernelized tensor factors.** Similarity: tensor factors may be limited to fixed finite tables even when their input domains are continuous or open-ended. Alternative: define selected factors through kernels while preserving the surrounding tensor-network composition.

**1604. Tensorized kernel evaluation.** Similarity: a composite kernel may be evaluated as one opaque function. Alternative: factor its structure into tensorized components so repeated subexpressions and interaction scopes remain explicit.

**1605. Kernel approximation versus tensor truncation.** Similarity: distinct approximation methods may be summarized by one generic confidence score. Alternative: track kernel approximation error separately from tensor rank-truncation error and propagate each through the resulting inference.

**1606. Geometry-aware tensor partitioning.** Similarity: tensor partitions may be chosen without considering the geometry of their input domains. Alternative: align partitions with kernel-defined neighborhoods or invariances when doing so reduces interaction rank without erasing meaningful distinctions.

**1607. Exactness boundaries in hybrid inference.** Similarity: combining exact tensor contractions with approximate kernel representations may cause the entire output to be called exact. Alternative: track exact and approximate components separately and state which final quantities retain formal guarantees.

**1608. Representation selection by query structure.** Similarity: one mathematical representation may be used for every inference request. Alternative: select tensor networks for explicit high-order factor structure, kernel methods for implicit nonlinear geometry, or a hybrid when the query benefits from both.

### MI. Additional candidate architecture combinations

1. **Tensor-network reasoner:** represents high-order relationships through connected low-order tensors, explicit open query indices, and controlled contraction semantics.
2. **Adaptive-rank interaction model:** allocates bond dimensions by partition complexity, tracks residual interactions, and reports rank-induced expressivity limits.
3. **Contraction-planned inference engine:** chooses tensor contraction orders using induced width and preserves error bounds when approximate contractions are necessary.
4. **Kernel-geometry reasoner:** uses validated kernels to represent nonlinear similarity, distribution embeddings, and structured dependence measures.
5. **Multiple-kernel relational engine:** combines distinct kernels for different relation types and keeps their invariances and composition assumptions explicit.
6. **Tensor-kernel hybrid:** uses kernel-defined factors inside a tensor network, separating kernel approximation, rank truncation, and exact contraction guarantees.

### MJ. New architecture tests

1. **Tensor-reconstruction test:** factor a small high-order tensor and verify that exact contraction reconstructs every original entry.
2. **Gauge-invariance test:** apply valid gauge transformations to tensor cores and verify that the represented global tensor remains unchanged.
3. **Contraction-order test:** evaluate the same network under multiple valid contraction orders and verify identical exact results.
4. **Open-index test:** retain selected query variables as open indices and compare the resulting tensor with direct marginal enumeration.
5. **Rank-boundary test:** reduce bond dimensions and measure which cross-partition dependencies become unrepresentable.
6. **Error-propagation test:** introduce controlled truncation errors and verify that reported output bounds contain the observed final error.
7. **Kernel-validity test:** evaluate candidate kernels for symmetry and positive semidefiniteness on representative domains.
8. **Kernel-geometry test:** construct inputs that are close under one kernel but distinct under another and verify that the system does not confuse kernel similarity with semantic identity.
9. **Distribution-embedding test:** compare distributions with known differences and verify that the selected characteristic kernel detects them under adequate sampling.
10. **Hybrid-guarantee test:** combine approximate kernel factors with exact tensor contractions and verify that the final result is not mislabeled as wholly exact.

### MK. Unknowns to investigate

- Which tensor-network topologies can represent useful reasoning dependencies compactly while remaining interpretable enough to inspect and revise?
- Can kernel-defined similarity spaces provide stable relational primitives for open-ended concepts without collapsing distinctions that matter to downstream reasoning?
- How should a hybrid model choose between explicit tensor factorization and implicit kernel geometry when both can represent the same observed relationships but imply different generalization behavior?

These remain open research questions, not selected architecture decisions.

## 1AX. Forty-fifth deep-ML pass: spectral operators, graph Laplacians, and matrix-function reasoning

This pass examines inference architectures that use linear operators and their spectra as explicit representations of relational structure. The central objects are eigenvalues, eigenspaces, matrix functions, resolvents, and graph operators. These mechanisms can expose global structure and support principled transformations, but their meaning depends on operator construction, boundary conditions, degeneracy, and numerical stability.

### ML. Spectral structure as an internal representation

**1609. Eigenvalue-eigenvector decomposition.** Similarity: a relational state may be represented only by its entries or pairwise links. Alternative: represent a suitable linear operator through its eigenvalues and eigenspaces, exposing invariant modes of its action.

**1610. Eigenspace meaning rather than coordinate meaning.** Similarity: individual eigenvectors may be treated as uniquely meaningful features. Alternative: treat the invariant subspace as the meaningful object when eigenvectors are non-unique up to sign, scale, or rotations within a degenerate eigenspace.

**1611. Spectral multiplicity.** Similarity: repeated eigenvalues may be collapsed into one scalar descriptor. Alternative: preserve multiplicity and the dimension of each eigenspace because they encode structural symmetry and independent modes.

**1612. Spectral gaps as structural separation.** Similarity: eigenvalues may be inspected only as numerical outputs. Alternative: use gaps between spectral regions as evidence of separable operator modes, while testing whether the gap corresponds to a meaningful partition in the represented domain.

**1613. Spectral projectors.** Similarity: a system may select eigenvectors individually to isolate a mode. Alternative: use projectors onto invariant subspaces so the operation is stable under changes of basis within those subspaces.

**1614. Spectral measures.** Similarity: an operator may be summarized by a finite list of dominant eigenvalues. Alternative: represent how a query or state distributes across the operator's spectrum, retaining information omitted by a short eigenvalue summary.

### MM. Graph Laplacians and relational signal structure

**1615. Combinatorial graph Laplacian.** Similarity: graph structure may be used only through direct neighbor traversal. Alternative: construct a Laplacian operator whose quadratic form measures disagreement across connected nodes.

**1616. Normalized graph Laplacians.** Similarity: node degree may distort spectral comparisons between regions of different connectivity. Alternative: use a declared degree normalization and preserve the distinction between normalized and unnormalized Laplacian semantics.

**1617. Signed graph operators.** Similarity: all edges may be treated as positive similarity links. Alternative: represent agreement and opposition through signed graph structure and choose a signed Laplacian whose energy has an explicit interpretation.

**1618. Directed graph spectral operators.** Similarity: asymmetric relations may be symmetrized before spectral analysis. Alternative: preserve direction through a directed operator and state which properties no longer follow from symmetric spectral theory.

**1619. Graph signal smoothness.** Similarity: a value attached to a node may be evaluated independently of its neighbors. Alternative: measure graph signal variation through the Laplacian quadratic form, identifying signals that vary smoothly or sharply over a specified graph.

**1620. Spectral graph partitioning.** Similarity: graph clusters may be selected only by local edge density. Alternative: use eigenvectors of an appropriate Laplacian to propose global partitions, then verify them against the original relational constraints.

### MN. Matrix functions as reasoning operations

**1621. Matrix powers and multi-step relation propagation.** Similarity: repeated relational steps may be enumerated manually. Alternative: use powers of an adjacency or transition operator to summarize paths of specified lengths, while distinguishing walks from simple paths.

**1622. Matrix exponential of an operator.** Similarity: influence may be modeled only as a fixed number of discrete propagation steps. Alternative: use a matrix exponential to represent continuous operator evolution where its generator and interpretation are justified.

**1623. Resolvent operator.** Similarity: every path length may be considered separately. Alternative: use a resolvent such as an inverse shifted operator to combine contributions across path lengths under a defined convergence domain.

**1624. Polynomial matrix filters.** Similarity: a model may need a separate learned transformation for every spectral mode. Alternative: express an operator function as a polynomial in the original operator, giving a structured way to transform spectral components.

**1625. Rational matrix functions.** Similarity: polynomial filters may be assumed sufficient for every operator transformation. Alternative: consider rational functions of operators when poles, stability, and domain restrictions can be handled explicitly.

**1626. Functional calculus for operators.** Similarity: an operator may be modified only through ad hoc matrix operations. Alternative: define supported functions of the operator and their domains so transformations have compositional mathematical semantics.

### MO. Spectral propagation and information flow

**1627. Diffusion operators.** Similarity: relational information may be propagated with a fixed neighbor-averaging rule. Alternative: use a diffusion operator to model how information spreads over a graph as a function of a declared diffusion scale.

**1628. Heat-kernel representation.** Similarity: a node's neighborhood may be represented by a fixed-radius set. Alternative: use heat-kernel responses to encode multiscale connectivity, with the diffusion time controlling the scale of structural influence.

**1629. Personalized spectral propagation.** Similarity: every query may diffuse from every node equally. Alternative: initialize propagation from a query-specific source distribution and measure the resulting operator response.

**1630. Spectral attenuation and oversmoothing.** Similarity: repeated propagation may be assumed to improve relational consistency indefinitely. Alternative: track how repeated low-pass filtering removes distinctions and stop or alter propagation before task-relevant signals collapse.

**1631. High-frequency relational information.** Similarity: large differences between connected nodes may be treated only as noise. Alternative: preserve high-frequency graph components when they encode boundaries, exceptions, conflicts, or meaningful local distinctions.

**1632. Multiband operator decomposition.** Similarity: a graph signal may be processed as one undifferentiated vector. Alternative: separate spectral bands and apply different inference operations to broad global structure and fine local variation.

### MP. Operator conditioning, stability, and non-normal behavior

**1633. Spectral conditioning.** Similarity: numerical difficulty may be judged only by matrix size. Alternative: inspect eigenvalue spread and conditioning to identify operator problems where small input changes can cause large solution changes.

**1634. Non-normal operators.** Similarity: eigenvalues may be assumed to fully describe an operator's transient behavior. Alternative: inspect non-normality because operators with stable eigenvalues can still exhibit large temporary amplification.

**1635. Singular-value analysis.** Similarity: an operator may be assessed only through its eigenvalues. Alternative: use singular values to characterize maximum amplification and conditioning, including for non-square or non-normal operators.

**1636. Pseudospectral sensitivity.** Similarity: spectral stability may be inferred from eigenvalues alone. Alternative: examine pseudospectra to assess how much the spectrum can move under small perturbations.

**1637. Defective operators and Jordan structure.** Similarity: every operator may be assumed to have a complete eigenvector basis. Alternative: handle defective cases explicitly and use appropriate generalized eigenspace or Schur-based representations.

**1638. Stable spectral approximation.** Similarity: approximate eigenpairs may be accepted based only on small residuals. Alternative: report residuals together with separation, conditioning, and subspace error information before treating an approximate mode as reliable.

### MQ. Iterative operator inference and decomposition boundaries

**1639. Krylov-subspace inference.** Similarity: a matrix function may require constructing the full transformed matrix. Alternative: approximate its action on a query vector within a Krylov subspace when the operator and error controls permit it.

**1640. Lanczos and Arnoldi subspace construction.** Similarity: all spectral modes may be computed even when only a small subspace affects the query. Alternative: use Lanczos for suitable symmetric operators or Arnoldi for general operators, preserving their distinct assumptions.

**1641. Schur decomposition.** Similarity: an eigenvector decomposition may be required even for non-normal operators where it is numerically fragile. Alternative: use a Schur form as a more stable representation for supported matrix-function and spectral operations.

**1642. Deflation of known modes.** Similarity: every iterative query may rediscover the same dominant spectral components. Alternative: retain validated invariant subspaces and deflate their contribution from later calculations, with versioned invalidation when the operator changes.

**1643. Operator-free access.** Similarity: spectral reasoning may require storing the complete matrix explicitly. Alternative: define an operator through a verified action on vectors and use matrix-free methods when the required products can be computed exactly or with controlled error.

**1644. Spectral certificate and approximation status.** Similarity: a spectral result may be returned without evidence of its numerical reliability. Alternative: attach residuals, orthogonality checks, convergence status, operator version, and approximation bounds to every result.

### MR. Additional candidate architecture combinations

1. **Spectral relational reasoner:** represents a relation structure through operators, invariant subspaces, spectral projectors, and query-specific spectral responses.
2. **Graph-signal inference engine:** treats node-associated concepts or states as graph signals and uses Laplacian energies and multiband filters to distinguish smooth context from sharp relational boundaries.
3. **Matrix-function reasoning core:** expresses multi-step propagation and transformations through powers, exponentials, resolvents, and validated operator functions.
4. **Stable operator-analysis engine:** combines singular values, pseudospectral diagnostics, Schur representations, and explicit conditioning checks before accepting spectral conclusions.
5. **Query-driven Krylov reasoner:** computes only the operator subspace needed for a query and attaches residual and convergence certificates to approximate results.
6. **Versioned spectral memory:** caches validated invariant subspaces and operator decompositions, invalidating them when the underlying relation structure changes.

### MS. New architecture tests

1. **Invariant-subspace test:** rotate the basis within a degenerate eigenspace and verify that projector-based results remain unchanged.
2. **Multiplicity test:** construct operators with repeated eigenvalues and verify that spectral multiplicity and eigenspace dimension are preserved.
3. **Laplacian-energy test:** compare the computed quadratic form with direct edge-based disagreement on small weighted graphs.
4. **Directed-operator test:** use asymmetric graphs and verify that the implementation does not silently apply symmetric-operator guarantees.
5. **Matrix-function test:** compare supported polynomial, exponential, and resolvent operations against direct calculations on small matrices.
6. **Oversmoothing test:** repeatedly propagate a signal and verify that loss of task-relevant high-frequency distinctions is detected.
7. **Non-normal transient test:** construct an operator with stable eigenvalues but transient amplification and verify that eigenvalue-only diagnostics do not declare it harmless.
8. **Pseudospectral sensitivity test:** perturb an operator by controlled small amounts and compare observed spectral movement with reported sensitivity diagnostics.
9. **Krylov-certificate test:** compare matrix-function actions from a Krylov approximation with a high-accuracy reference and verify residual and error reporting.
10. **Operator-version test:** alter the underlying relation operator and verify that cached spectral subspaces and decompositions are invalidated or revalidated.

### MT. Unknowns to investigate

- Which spectral operator families preserve useful semantic distinctions in a changing knowledge graph rather than merely exposing mathematical regularities in its connectivity?
- Can query-specific spectral subspaces become reusable reasoning primitives without making conclusions depend excessively on unstable eigenvalue ordering or near-degenerate modes?
- How should an inference system combine spectral summaries with exact relational checks so that global structural evidence never overrides a decisive local exception?

These remain open research questions, not selected architecture decisions.

## 1AY. Forty-sixth deep-ML pass: sheaf representations, local-to-global reasoning, and consistency obstructions

This pass examines sheaf-theoretic representations for reasoning across overlapping local contexts. A sheaf associates structured information with regions and specifies how information restricts to smaller regions and agrees on overlaps. Its central architectural question is whether locally valid descriptions can be combined into a globally coherent description, and how to detect cases where they cannot.

### MU. Local contexts and restriction structure

**1645. Region-indexed knowledge.** Similarity: all facts may be placed into one global store before their contextual scope is considered. Alternative: assign information to explicit regions or contexts and define which information is available within each region.

**1646. Restriction maps.** Similarity: extracting a narrower context may copy facts without preserving their formal relationship to the larger context. Alternative: define restriction operations that map a section on a broad region to its corresponding information on a smaller region.

**1647. Restriction composition.** Similarity: successive context narrowing may be implemented as unrelated filters. Alternative: require restrictions to compose consistently, so narrowing first to an intermediate region and then further agrees with direct restriction.

**1648. Local section types.** Similarity: local descriptions may be stored as untyped text or unstructured records. Alternative: represent each local section with an explicit type describing the values and relations valid in its region.

**1649. Empty-region semantics.** Similarity: missing context may be confused with an empty or contradictory description. Alternative: define the semantics of the empty region separately from absent data, unknown values, and inconsistent sections.

**1650. Context overlap structure.** Similarity: two contexts may be treated as independent merely because they were created separately. Alternative: represent their actual overlap and identify which claims must agree when both describe the same region.

### MV. Gluing local knowledge into global descriptions

**1651. Compatibility on overlaps.** Similarity: local descriptions may be combined without checking whether they agree where their scopes intersect. Alternative: test compatibility of their restrictions on every relevant overlap before attempting to glue them.

**1652. Gluing operation.** Similarity: a global answer may be assembled by concatenating locally retrieved facts. Alternative: define a gluing operation that produces a global section only when the local sections satisfy the required compatibility conditions.

**1653. Uniqueness of gluing.** Similarity: the existence of one global reconstruction may be treated as evidence that it is uniquely determined. Alternative: test whether multiple global sections satisfy the same local restrictions and preserve ambiguity when reconstruction is non-unique.

**1654. Partial gluing.** Similarity: one incompatible local region may cause the entire global reconstruction to be discarded. Alternative: identify maximal compatible subfamilies and return partial global sections with explicit unresolved boundaries.

**1655. Gluing with weighted reliability.** Similarity: every local section may have equal authority during reconciliation. Alternative: attach provenance and reliability to local sections while keeping logical compatibility distinct from confidence weighting.

**1656. Context refinement for failed gluing.** Similarity: a failed merge may be treated as a generic contradiction. Alternative: refine the region cover to locate where compatibility fails and determine whether a finer context resolves an apparent disagreement.

### MW. Obstructions and global inconsistency

**1657. Local consistency versus global consistency.** Similarity: if every local context is internally consistent, the complete knowledge structure may be assumed consistent. Alternative: test whether locally consistent sections admit a global section, since local consistency does not guarantee global compatibility.

**1658. Minimal obstruction sets.** Similarity: a failed global merge may produce an undifferentiated list of conflicts. Alternative: identify minimal collections of local sections whose overlap constraints cannot be jointly satisfied.

**1659. Čech-style compatibility structure.** Similarity: overlap disagreements may be recorded only as pairwise conflict messages. Alternative: organize restrictions across intersections and higher intersections so multi-region consistency conditions are explicit.

**1660. Cohomological obstruction signals.** Similarity: the absence of a global solution may be attributed to missing facts without structural diagnosis. Alternative: investigate cohomological invariants that indicate whether local data can be globally reconciled under the chosen sheaf model.

**1661. Distinguishing missing data from obstruction.** Similarity: an unavailable global section may be interpreted as insufficient evidence. Alternative: distinguish a section that is not determined because data are missing from a genuine incompatibility obstruction among available local sections.

**1662. Obstruction localization.** Similarity: a global inconsistency may be reported without identifying its structural origin. Alternative: associate obstruction evidence with the regions and overlaps that generate it, enabling targeted inspection rather than global reset.

### MX. Changing contexts and semantic transport

**1663. Context-dependent meaning as local sections.** Similarity: a concept may be assigned one universal definition regardless of context. Alternative: represent its local interpretations in context-specific sections and define explicit restrictions between contexts.

**1664. Semantic agreement under context change.** Similarity: two uses of a term may be compared by surface wording alone. Alternative: compare their restrictions to shared contextual regions and test whether the meanings agree on the common domain.

**1665. Local-to-global concept formation.** Similarity: a general concept may be inferred from a few examples without checking whether local descriptions cohere. Alternative: form a global concept only when the local instances admit a compatible gluing under the chosen semantics.

**1666. Context transition maps.** Similarity: moving between perspectives may replace one context with another without preserving shared structure. Alternative: define maps between context-indexed representations and record which properties remain invariant under the transition.

**1667. Refinement and coarsening of covers.** Similarity: changing the granularity of context may require rewriting all stored descriptions. Alternative: define refinement and coarsening maps between covers and test which local sections remain compatible under each change.

**1668. Persistent identity across local views.** Similarity: each context may create a separate entity identity for the same underlying object. Alternative: relate local identity descriptions through overlap restrictions while preserving cases where identity cannot be established globally.

### MY. Multi-source and multi-perspective integration

**1669. Sensor and modality sections.** Similarity: multimodal evidence may be fused immediately into one shared representation. Alternative: retain modality-specific local sections and define compatibility maps for the aspects that can legitimately be compared.

**1670. Perspective-indexed descriptions.** Similarity: different agents' descriptions may be averaged into one statement. Alternative: represent each perspective as a local section, identify shared domains, and test whether apparent disagreement is contextual or genuinely incompatible.

**1671. Cross-domain translation maps.** Similarity: knowledge from different domains may be merged through approximate word or feature matching. Alternative: define explicit maps between local section structures and test whether those maps preserve the relevant relations.

**1672. Partial overlap without forced agreement.** Similarity: two sources may be required to agree on every field even when they observe different aspects. Alternative: compare only the shared semantic domain and retain source-specific information outside the overlap.

**1673. Multiway compatibility.** Similarity: pairwise agreement may be assumed sufficient for all sources to be jointly consistent. Alternative: test higher-order compatibility across triple and larger intersections, where pairwise agreement can fail to guarantee a global joint section.

**1674. Provenance-preserving gluing.** Similarity: a merged fact may lose the identity of the local sections that support it. Alternative: preserve the contributing sections, restriction paths, and overlap checks as part of the global result.

### MZ. Dynamic sheaves and reasoning operations

**1675. Event-driven cover updates.** Similarity: a new context or observation may require rebuilding every region relationship. Alternative: update the cover and its affected overlaps locally, then recheck only the compatibility conditions whose domains changed.

**1676. Sheaf-valued state transitions.** Similarity: a state change may update local facts without checking whether the resulting sections remain compatible. Alternative: define transitions over local sections and verify that restriction and transition operations commute where required.

**1677. Derived sections and dependency tracking.** Similarity: a derived global statement may be cached without retaining the local sections on which it depends. Alternative: track its section dependencies and invalidate the result when any supporting restriction or overlap changes.

**1678. Approximate sheaf consistency.** Similarity: noisy observations may make exact overlap equality impossible, causing all gluing to fail. Alternative: define a task-specific discrepancy measure and distinguish approximate compatibility from exact sheaf consistency.

**1679. Sheaf model selection.** Similarity: one cover and one local data structure may be imposed on every reasoning problem. Alternative: compare candidate covers and sheaf structures according to which contextual distinctions they preserve and which global questions they can answer.

**1680. Local-to-global answer certificates.** Similarity: a global conclusion may be returned without showing how its local components agree. Alternative: attach a certificate listing the contributing sections, overlap restrictions, compatibility checks, and any unresolved obstruction.

### NA. Additional candidate architecture combinations

1. **Sheaf-based knowledge engine:** stores context-indexed sections, formal restriction maps, and overlap constraints, constructing global descriptions only when gluing conditions hold.
2. **Local-to-global consistency reasoner:** detects local compatibility, higher-order overlap conflicts, and obstructions to global sections while preserving partial solutions.
3. **Contextual concept engine:** represents meanings as local sections across situations and uses restriction and transition maps to distinguish stable meaning from context-specific interpretation.
4. **Multi-perspective evidence integrator:** retains modality- and agent-specific sections, compares only shared semantic domains, and tests joint compatibility before fusion.
5. **Dynamic sheaf memory:** updates affected covers and overlaps incrementally, tracks dependencies of derived sections, and invalidates conclusions when local structure changes.
6. **Obstruction-guided reasoning system:** uses localized incompatibility evidence to choose which context, source, or semantic boundary to inspect next.

### NB. New architecture tests

1. **Restriction-composition test:** verify that successive restrictions agree with direct restriction for nested regions.
2. **Overlap-compatibility test:** construct compatible and incompatible local sections and verify that gluing is permitted only in the compatible cases.
3. **Uniqueness test:** create local data with zero, one, and multiple global extensions and verify that the engine distinguishes all three outcomes.
4. **Local-global counterexample test:** construct locally consistent sections with no global section and verify that local consistency is not mistaken for global consistency.
5. **Higher-intersection test:** create a case where pairwise checks pass but a higher-order compatibility condition fails.
6. **Missing-versus-obstruction test:** compare an underdetermined cover with an incompatible cover and verify that the system reports different causes.
7. **Partial-gluing test:** introduce one conflicting region and verify that compatible portions remain available with explicit unresolved boundaries.
8. **Context-refinement test:** refine a cover around a conflict and verify whether the refined local sections resolve or preserve the obstruction.
9. **Dynamic-update test:** change one local section and verify that only affected overlap checks and dependent global sections are recomputed.
10. **Certificate test:** independently reconstruct a proposed global section from its local restrictions and verify every cited compatibility condition.

### NC. Unknowns to investigate

- Which classes of knowledge and reasoning tasks admit useful sheaf structures whose local sections and restriction maps can be defined without arbitrary context boundaries?
- Can cohomological obstruction signals guide practical conflict resolution in learned representations, or will their formal interpretation remain too dependent on hand-designed sheaf structure?
- How can approximate compatibility handle noisy and uncertain local descriptions without turning a genuine semantic contradiction into a harmless numerical discrepancy?

These remain open research questions, not selected architecture decisions.

## 1AZ. Forty-seventh deep-ML pass: structured state-space sequence models and recurrent operator inference

This pass examines sequence models that represent context through a dynamical state updated as inputs arrive. The focus is the inference-time computation: recurrence, state transition operators, input/output maps, convolutional equivalence, selective updates, and the limits of compressing a long history into a finite state. This is distinct from generic event timelines: the subject here is the mathematical architecture that transforms an input sequence into a persistent computational state.

### ND. State-space sequence representations

**1681. Explicit latent state recurrence.** Similarity: a sequence model may retain every previous token representation as a separate context item. Alternative: maintain a state vector updated by a recurrence, with explicit transition and input-injection operators.

**1682. State transition operator.** Similarity: the internal state may be updated through an opaque learned transformation. Alternative: expose a transition operator that defines how the previous state persists and changes between input steps.

**1683. Input and output maps.** Similarity: the same internal state may be treated as both memory and answer representation. Alternative: separate the map that injects observations into state from the map that reads task-relevant information out of state.

**1684. Continuous-to-discrete state semantics.** Similarity: a recurrence may be treated as an arbitrary stepwise rule. Alternative: define a continuous-time state equation and an explicit discretization, making the relationship between time scale and discrete updates inspectable.

**1685. Zero-order hold versus alternative discretizations.** Similarity: discretization may be an invisible implementation detail. Alternative: compare zero-order hold, bilinear, and other valid discretizations because they induce different discrete transition operators and stability behavior.

**1686. State-space composition across segments.** Similarity: processing a long sequence in chunks may reset context at each boundary. Alternative: compose segment transition operators and carry the final state forward so chunked processing matches the intended full-sequence recurrence.

### NE. Memory timescales and transition structure

**1687. Multi-timescale state channels.** Similarity: every state component may decay or persist at approximately the same rate. Alternative: represent multiple transition timescales so rapidly changing context and slowly changing context can coexist.

**1688. Stable and marginal state modes.** Similarity: all state modes may be treated as equally persistent. Alternative: distinguish decaying modes, persistent modes, and unstable modes, with explicit policies for whether each is appropriate for the task.

**1689. Input-dependent state transitions.** Similarity: the same transition may be applied regardless of the current input. Alternative: allow the input to select or modify transition behavior, making the memory update content-dependent.

**1690. Selective state update.** Similarity: every input may alter every state component. Alternative: use input-conditioned gates or structured selectors to determine which state channels should update, persist, or reset.

**1691. State reset as a semantic operation.** Similarity: resets may be inferred from token boundaries or sequence length alone. Alternative: define explicit reset conditions for task boundaries, entity changes, contradictions, or context invalidation.

**1692. State partitioning by information role.** Similarity: all remembered information may be mixed in one undifferentiated vector. Alternative: partition state into channels with declared roles, such as current entity, unresolved dependency, temporal context, and active objective.

### NF. Recurrent and convolutional equivalence

**1693. Recurrent-to-convolutional formulation.** Similarity: recurrence and convolution may be treated as unrelated model families. Alternative: derive the equivalent sequence convolution for a linear time-invariant recurrence and use the equivalence to inspect the same operator from two perspectives.

**1694. Impulse-response representation.** Similarity: a state transition may be understood only through repeated matrix updates. Alternative: characterize the input-output behavior through its impulse response, revealing how information from earlier positions influences later outputs.

**1695. Finite versus infinite impulse response.** Similarity: sequence influence may be assumed to have one fixed finite receptive field. Alternative: distinguish finite impulse response from theoretically unbounded recurrent influence and state how truncation changes the represented function.

**1696. Kernel generation from state dynamics.** Similarity: a long sequence kernel may be stored as an unrelated table of coefficients. Alternative: derive the kernel from the transition and readout operators, preserving the relationship between recurrence and convolution.

**1697. Boundary conditions in chunked convolution.** Similarity: independently convolved chunks may be concatenated without preserving cross-boundary history. Alternative: carry the exact recurrent boundary state or equivalent convolution history across chunks.

**1698. Parallel scan of associative transitions.** Similarity: recurrent steps may be assumed to require strictly sequential evaluation. Alternative: represent each step as an affine state transformation and compose transformations with an associative operation where the model permits it.

### NG. Structured transition operators

**1699. Diagonal state transitions.** Similarity: every state transition may require a fully general dense matrix. Alternative: use diagonal or block-diagonal transitions when independent or grouped state modes provide sufficient expressivity.

**1700. Normal and non-normal transition structure.** Similarity: transition stability may be inferred only from eigenvalue magnitudes. Alternative: inspect non-normal transient amplification and distinguish asymptotic stability from potentially large temporary state growth.

**1701. Low-rank transition corrections.** Similarity: a fixed transition matrix may be the only available state interaction structure. Alternative: combine a structured base transition with low-rank corrections to introduce controlled cross-channel interactions.

**1702. Block-structured state dynamics.** Similarity: all state channels may interact through one unrestricted operator. Alternative: represent groups of state variables as blocks with explicit within-block and cross-block coupling.

**1703. Semiseparable sequence operators.** Similarity: long-range sequence interactions may require a dense matrix or a short fixed window. Alternative: use semiseparable structure, where off-diagonal blocks admit low-rank descriptions and can encode structured long-range dependence.

**1704. State-space hierarchy.** Similarity: one recurrence may be expected to represent every temporal scale. Alternative: compose state-space modules at different scales, with explicit mappings between local and slower summary states.

### NH. Selectivity, content dependence, and context fidelity

**1705. Content-dependent time constants.** Similarity: every input may be retained or forgotten according to a fixed temporal decay. Alternative: allow input content to influence effective retention timescales, while preserving a clear definition of the resulting transition.

**1706. Input-dependent discretization.** Similarity: every input interval may use the same discrete transition. Alternative: condition the discretization step or effective time interval on input properties when variable-duration observations are part of the model.

**1707. Selective information propagation.** Similarity: state information may propagate uniformly through every sequence position. Alternative: use content-dependent selection to determine which observations alter the persistent state and which pass through with limited state impact.

**1708. State collision detection.** Similarity: two different histories may be assumed distinguishable because they produced different input sequences. Alternative: detect when distinct histories collapse to the same finite state and identify which downstream queries can no longer distinguish them.

**1709. State sufficiency by query family.** Similarity: a compressed recurrent state may be called a complete memory of the past. Alternative: define sufficiency relative to a declared family of future queries and test whether the state preserves the distinctions those queries require.

**1710. Residual history channels.** Similarity: information omitted by the main recurrent state may be irretrievably lost. Alternative: preserve a bounded residual record or selected event references alongside the state and define when exact history retrieval is required.

### NI. State inspection, uncertainty, and lifecycle

**1711. State attribution.** Similarity: a model may return a result without identifying which state components materially influenced it. Alternative: expose controlled readout contributions or sensitivity analyses linking outputs to state channels.

**1712. State uncertainty representation.** Similarity: the recurrent state may be treated as a single certain vector even when the input history is ambiguous. Alternative: represent uncertainty over state values or alternative state hypotheses when the task requires it, rather than treating one compressed state as verified fact.

**1713. State drift detection.** Similarity: a persistent state may be carried indefinitely without checking whether it remains relevant. Alternative: detect divergence between the current state and the expected state distribution or task context, and trigger review or reset policies.

**1714. State checkpoint semantics.** Similarity: a saved state may be restored without checking which model or input interpretation produced it. Alternative: version state snapshots with transition definition, input position, context identity, and relevant model semantics.

**1715. State migration across model versions.** Similarity: a recurrent state may be reused after the transition model changes, even though its coordinates no longer have the same meaning. Alternative: define explicit state migration maps or invalidate incompatible snapshots.

**1716. Exactness boundary of recurrent memory.** Similarity: recurrent compression may be described as remembering the entire history. Alternative: distinguish exact finite-state sufficiency, approximate history summarization, and information that must remain externally addressable.

### NJ. Additional candidate architecture combinations

1. **Structured state-space reasoner:** maintains explicit latent state with declared transition, input, and readout operators and supports segmented sequence processing.
2. **Selective multiscale memory engine:** combines input-conditioned updates with multiple retention timescales and semantic reset conditions.
3. **Recurrent-convolution hybrid:** uses recurrent state semantics for streaming updates and equivalent convolutional or associative-scan formulations where valid.
4. **Semiseparable sequence model:** represents long-range sequence interactions through structured low-rank off-diagonal operators rather than an unrestricted dense context matrix.
5. **Query-sufficient recurrent memory:** defines memory sufficiency relative to supported future query families and retains residual history references for distinctions the state cannot preserve.
6. **Versioned stateful inference core:** checkpoints recurrent states with provenance, detects state drift, and migrates or invalidates states when model semantics change.

### NK. New architecture tests

1. **Recurrence-convolution equivalence test:** compare recurrent outputs with the derived convolutional formulation on small sequences and verify numerical agreement.
2. **Chunk-boundary test:** process one sequence as a whole and in multiple chunks, verifying that carried boundary state produces the same result.
3. **Discretization test:** compare alternative discretizations against the declared continuous-time system and verify their expected stability and approximation behavior.
4. **Selective-update test:** present inputs that should update different state channels and verify that irrelevant channels remain unchanged within specified tolerances.
5. **Associative-scan test:** compose affine state transformations in different groupings and verify that the final state is identical.
6. **Transient-stability test:** construct non-normal transitions with stable eigenvalues and verify that temporary state amplification is detected.
7. **History-collision test:** create distinct histories that map to the same recurrent state and verify that unsupported distinctions are not later claimed as remembered.
8. **Query-sufficiency test:** define a family of future queries and compare recurrent-state answers with answers using the full history to identify lost distinctions.
9. **State-version test:** restore a snapshot under a changed transition model and verify that it is migrated safely or rejected.
10. **Reset-boundary test:** introduce entity, task, and contradiction boundaries and verify that state reset or preservation follows explicit semantic rules.

### NL. Unknowns to investigate

- Which state-space structures can preserve the relational and semantic distinctions needed for reasoning, rather than only compressing sequence statistics?
- Can input-selective recurrence retain the useful context from very long histories without silently discarding rare facts that become important much later?
- What practical tests can establish that a recurrent state is sufficient for a declared set of future reasoning queries, rather than merely performing well on familiar sequences?

These remain open research questions, not selected architecture decisions.

## 1BA. Forty-eighth deep-ML pass: optimal transport, manifold-valued representations, and numerical operator reasoning

This expanded pass adds 100 comparisons across several mathematical architectures that can change how an inference system represents correspondence, distance, transformation, and structured numerical state. The focus is inference-time meaning and computation, not training procedures, datasets, hardware, or deployment. Each item is a candidate design distinction to investigate, not an adopted implementation.

### NM. Optimal transport and correspondence between representations

**1717. Coupling as explicit correspondence.** Similarity: two collections may be compared only through pairwise similarity scores. Alternative: represent a coupling that specifies how mass or representational content in one collection corresponds to content in another.

**1718. Marginal preservation.** Similarity: a matching procedure may produce correspondences without checking whether every source and target contribution is accounted for. Alternative: constrain the coupling's marginals so the correspondence respects declared source and target distributions.

**1719. Monge map versus Kantorovich plan.** Similarity: every source element may be forced to map to one target element. Alternative: compare deterministic transport maps with general transport plans that allow one source to distribute its mass across several targets.

**1720. Grounded transport cost.** Similarity: transport cost may be an arbitrary learned similarity score. Alternative: define costs from inspectable semantic differences, task consequences, relational mismatches, or explicit feature transformations.

**1721. Wasserstein distance as movement cost.** Similarity: distributions may be compared by pointwise divergence alone. Alternative: compare them by the minimum cost of transforming one distribution into another under a declared ground metric.

**1722. Transport plan versus scalar distance.** Similarity: a distribution comparison may return only one distance value. Alternative: retain the plan itself so the system can inspect which concepts, events, or hypotheses correspond and where mass moved.

**1723. Partial transport.** Similarity: every item in one representation must be matched. Alternative: allow only a selected amount of mass to move, leaving unmatched content explicit when the two domains differ.

**1724. Unbalanced transport.** Similarity: source and target mass must be exactly conserved. Alternative: permit controlled mass creation or removal with explicit penalties, representing missing, newly appearing, or irrelevant content.

**1725. Capacity-constrained transport.** Similarity: any target may absorb unlimited correspondence. Alternative: assign capacities to target concepts or roles so an apparently attractive match cannot absorb more evidence than its semantic capacity permits.

**1726. Outlier-aware transport.** Similarity: every unusual item must distort the global correspondence. Alternative: isolate outlier mass or assign it to an unmatched reservoir, while preserving a record that it was excluded.

### NN. Transport objectives, duality, and solution interpretation

**1727. Entropic regularization.** Similarity: transport plans may be optimized without controlling their diffuseness. Alternative: add an entropy term to obtain smoother plans and tractable iterative solutions, while treating the regularization strength as a semantic resolution parameter.

**1728. Regularization bias inspection.** Similarity: a regularized transport result may be treated as the exact optimum of the original problem. Alternative: report how regularization changes the plan and distinguish the regularized objective from the unregularized transport cost.

**1729. Debiased Sinkhorn comparison.** Similarity: entropic transport cost may be used directly as a distance even when self-comparison has a nonzero bias. Alternative: use a debiased divergence and test whether it restores the desired self-similarity behavior.

**1730. Dual potentials as explanations.** Similarity: the solver may expose only a final correspondence. Alternative: expose dual potentials as certificates describing which source and target regions constrain the optimum.

**1731. Primal-dual optimality gap.** Similarity: a numerical solver may return a plan without a measure of solution quality. Alternative: track a primal-dual gap and label approximate plans according to their verified optimality tolerance.

**1732. Cost sensitivity analysis.** Similarity: the chosen ground cost may be treated as neutral. Alternative: perturb cost components and measure whether the correspondence changes, identifying conclusions that depend on arbitrary cost choices.

**1733. Lexicographic transport objectives.** Similarity: all matching criteria may be collapsed into one weighted sum. Alternative: satisfy hard semantic constraints first, then optimize soft similarity, then minimize residual unmatched mass in a declared priority order.

**1734. Robust transport ambiguity sets.** Similarity: one estimated distribution may be treated as exact. Alternative: optimize against a set of plausible distributions or costs and distinguish correspondences stable across that set from fragile ones.

**1735. Multi-marginal transport.** Similarity: alignment may be performed only between two representations at a time. Alternative: solve a joint correspondence across several modalities, perspectives, or time points with shared consistency constraints.

**1736. Transport plan non-uniqueness.** Similarity: one returned optimal plan may be assumed to be the uniquely correct semantic alignment. Alternative: detect multiple near-optimal plans and preserve the ambiguity when the evidence cannot choose among them.

### NO. Structured and relational transport

**1737. Gromov-Wasserstein alignment.** Similarity: two domains must share the same feature coordinates to be compared. Alternative: align their internal pairwise relational structures, allowing different spaces to correspond through their relationships.

**1738. Fused feature-and-structure transport.** Similarity: alignment may use either feature similarity or relational structure alone. Alternative: combine feature costs with relational distortion, exposing the trade-off between matching attributes and preserving structure.

**1739. Relation-preserving coupling.** Similarity: each object may be matched independently. Alternative: evaluate whether a set of matches preserves relations among matched objects, such as ordering, containment, causal role, or spatial adjacency.

**1740. Hierarchical transport.** Similarity: all concepts may be transported at one flat level. Alternative: align coarse categories first and refine correspondence within matched categories, while allowing evidence to reject a coarse match.

**1741. Tree-structured transport.** Similarity: a hierarchy may be compared only by leaf labels. Alternative: define transport costs over both branch structure and leaf content so that moving between distant branches incurs a different cost from moving among siblings.

**1742. Graph-structured transport.** Similarity: graph representations may be reduced to independent node features. Alternative: transport node mass while penalizing changes to edges and neighborhood structure.

**1743. Temporal transport.** Similarity: distributions from different times may be compared without preserving event continuity. Alternative: constrain transport across time so that correspondences respect declared persistence, transition, and event-identity relations.

**1744. Multi-scale transport.** Similarity: one resolution may be used for every comparison. Alternative: compare coarse distributions for broad alignment and finer distributions for local distinctions, retaining disagreement between scales.

**1745. Barycentric projection.** Similarity: a transport plan may be difficult to turn into a usable target representation. Alternative: project each source representation toward a weighted target barycenter, while preserving the original plan for audit.

**1746. Transport barycenters.** Similarity: a representative of several distributions may be computed by averaging coordinates. Alternative: define a barycenter minimizing aggregate transport cost, yielding a prototype that respects distribution geometry.

### NP. Transport composition, dynamics, and semantic limits

**1747. Composition of transport plans.** Similarity: sequential correspondences may be treated as unrelated pairwise matches. Alternative: compose plans through a shared intermediate representation and inspect the resulting end-to-end correspondence.

**1748. Composition error accumulation.** Similarity: composed mappings may be assumed to remain reliable. Alternative: track uncertainty and distortion introduced at every intermediate transport step.

**1749. Cycle consistency.** Similarity: mappings among three domains may be evaluated independently. Alternative: test whether transporting A to B to C and back to A approximately preserves the original representation.

**1750. Path-dependent correspondence.** Similarity: the same endpoints may be assumed to imply the same semantic mapping. Alternative: detect when different intermediate paths produce different alignments and retain that path dependence as evidence of ambiguity.

**1751. Dynamic optimal transport.** Similarity: transport may be treated as a static comparison between snapshots. Alternative: represent a time-indexed flow that describes how a distribution evolves, with explicit continuity constraints.

**1752. Displacement interpolation.** Similarity: intermediate states may be generated by linear interpolation between endpoint vectors. Alternative: construct intermediate distributions by moving mass along transport paths, distinguishing geometric movement from coordinate averaging.

**1753. Transport velocity fields.** Similarity: distribution change may be represented only by before-and-after states. Alternative: represent a velocity field describing the local direction and rate of mass movement.

**1754. Semantic mass conservation.** Similarity: all content may be treated as interchangeable mass. Alternative: declare which semantic quantities should be conserved, which may split or merge, and which require explicit creation or deletion events.

**1755. Identity-preserving transport.** Similarity: a low-cost match may be treated as proof that two records refer to the same entity. Alternative: separate geometric correspondence from identity claims and require independent identity evidence.

**1756. Transport as a proposal, not a fact.** Similarity: the optimal plan may be written directly into persistent knowledge. Alternative: treat it as a candidate alignment that must pass semantic, provenance, and contradiction checks before it changes knowledge.

### NQ. Manifold-valued representations and coordinate-independent meaning

**1757. Manifold-valued internal states.** Similarity: every representation is assumed to inhabit an unconstrained Euclidean vector space. Alternative: allow states to inhabit a manifold whose geometry reflects constraints such as rotations, normalized directions, or structured transformations.

**1758. Coordinate charts.** Similarity: one coordinate system may be assumed to cover every valid state. Alternative: use local charts and explicit transition maps when no single coordinate representation is globally suitable.

**1759. Coordinate invariance.** Similarity: a conclusion may depend on the arbitrary coordinates used to express a state. Alternative: define operations whose meaning is preserved under valid coordinate changes.

**1760. Tangent-space reasoning.** Similarity: differences between manifold points may be computed by direct vector subtraction. Alternative: represent local changes in tangent spaces, where infinitesimal directions have a well-defined geometric interpretation.

**1761. Exponential-map updates.** Similarity: an update direction may be added directly to a constrained state. Alternative: map a tangent displacement back onto the manifold using an exponential map or a declared approximation.

**1762. Logarithmic-map differences.** Similarity: distance and direction between two states may be conflated. Alternative: map a target point into the source tangent space to obtain a geometrically meaningful displacement when the logarithmic map is defined.

**1763. Geodesic distance.** Similarity: straight-line Euclidean distance may be used between all representations. Alternative: measure shortest paths along the manifold and test whether this better reflects the intended state geometry.

**1764. Curvature-aware composition.** Similarity: local displacements may be combined as if the space were flat. Alternative: account for curvature when transporting and composing directions across distant points.

**1765. Parallel transport.** Similarity: tangent vectors at different points may be compared directly. Alternative: transport directions along a specified path before comparing them, preserving their geometric interpretation.

**1766. Riemannian metric selection.** Similarity: the metric may be inherited from raw coordinates without scrutiny. Alternative: define a metric that specifies which local changes count as large or small for the represented task.

### NR. Manifold structure, symmetries, and singular cases

**1767. Product manifolds.** Similarity: heterogeneous state components may be flattened into one vector space. Alternative: represent independent structured components on a product of manifolds and define how operations act on each factor.

**1768. Quotient spaces.** Similarity: states that differ only by an irrelevant symmetry may be stored as distinct. Alternative: represent equivalence classes under a declared group action so redundant coordinate variants share one semantic state.

**1769. Lie-group-valued transformations.** Similarity: rotations and other composable transformations may be encoded as unconstrained matrices. Alternative: represent them on the appropriate transformation group and preserve closure and identity properties.

**1770. Lie-algebra local operators.** Similarity: finite transformations may be manipulated without a local parameterization. Alternative: use algebra-valued generators for local changes, with explicit limits on when the approximation is valid.

**1771. Bundle-valued state.** Similarity: every local state may be assumed to have the same type of attached information. Alternative: use a fiber bundle when each base state carries a structured space of local possibilities or auxiliary representations.

**1772. Connection-dependent comparison.** Similarity: information attached to different base points may be compared without specifying how it is transported. Alternative: define a connection that determines how local state information is compared along paths.

**1773. Differential forms as relational measurements.** Similarity: local measurements may be represented only as scalar or vector features. Alternative: use differential forms for quantities whose meaning depends on oriented paths, surfaces, or higher-dimensional integration.

**1774. Boundary-aware geometry.** Similarity: valid states may be assumed to lie only in the interior of a smooth space. Alternative: represent boundaries and boundary conditions explicitly when states can saturate constraints or enter degenerate regions.

**1775. Singular-space handling.** Similarity: every point may be assumed to have a smooth local neighborhood. Alternative: detect singularities and use stratified or piecewise-smooth representations rather than applying invalid local operations.

**1776. Geometric ambiguity regions.** Similarity: a single geodesic may be assumed to connect every pair of states uniquely. Alternative: detect cut loci, multiple shortest paths, and non-unique logarithmic maps, preserving ambiguity rather than selecting an arbitrary direction.

### NS. Numerical linear algebra as inference structure

**1777. Rank as independent information count.** Similarity: a matrix representation may be interpreted only by its dimensions. Alternative: inspect rank and effective rank to estimate how many independent directions the represented relationships actually contain.

**1778. Null-space semantics.** Similarity: transformations may be inspected only through their nonzero outputs. Alternative: examine the null space to identify distinctions erased by an operation and queries that can no longer be answered afterward.

**1779. Column-space reachability.** Similarity: every target state may be assumed reachable through a linear transformation. Alternative: determine whether a desired state lies in the transformation's column space and report unreachable components.

**1780. Singular-value decomposition.** Similarity: a matrix may be treated as an opaque mapping. Alternative: decompose it into input directions, scale factors, and output directions to expose which information is preserved, amplified, or suppressed.

**1781. Spectral versus singular structure.** Similarity: eigenvalues may be used to characterize every operator. Alternative: use singular values for general input-output amplification and reserve eigenanalysis for properties it actually characterizes.

**1782. Condition-number-aware conclusions.** Similarity: a computed answer may be accepted without regard to sensitivity. Alternative: estimate conditioning and flag conclusions that can change substantially under small input perturbations.

**1783. Stable solution versus exact formula.** Similarity: an algebraically valid formula may be assumed numerically reliable. Alternative: choose a numerically stable solution method and report when finite precision can change the semantic result.

**1784. Null-space-preserving compression.** Similarity: compression may minimize average reconstruction error alone. Alternative: preserve null-space distinctions relevant to declared downstream queries, even if they contribute little to average error.

**1785. Pseudoinverse semantics.** Similarity: an underdetermined or overdetermined system may be forced into an ordinary inverse interpretation. Alternative: use a pseudoinverse with explicit rank tolerance and distinguish minimum-norm solutions from uniquely determined facts.

**1786. Generalized eigenvalue reasoning.** Similarity: two operators may be compared only by separate spectra. Alternative: solve a generalized eigenproblem when the meaning depends on one operator relative to another metric or constraint structure.

### NT. Factorizations, tensors, and operator composition

**1787. CP tensor decomposition.** Similarity: multi-way relations may be flattened into pairwise tables. Alternative: represent a tensor as a sum of rank-one components, making latent cross-mode interactions explicit.

**1788. Tucker decomposition.** Similarity: all tensor modes may be compressed through one shared low-rank basis. Alternative: use a core tensor with separate factor matrices so each mode can retain a distinct representational structure.

**1789. Tensor-train representation.** Similarity: a high-order tensor may require explicit storage of every joint combination. Alternative: factor it into a chain of smaller cores, preserving a structured account of dependencies across modes.

**1790. Tensor-network topology as semantics.** Similarity: tensor contraction layout may be treated as a storage choice only. Alternative: treat network topology as a hypothesis about which variables or relations interact locally and test whether that factorization is justified.

**1791. Contraction-order equivalence.** Similarity: different contraction orders may be assumed to have identical intermediate meanings. Alternative: verify algebraic equivalence while inspecting how intermediate representations affect approximation, truncation, and interpretability.

**1792. Gauge freedom in tensor networks.** Similarity: internal factor coordinates may be interpreted as uniquely meaningful. Alternative: identify gauge-equivalent parameterizations and base semantic interpretation on invariant quantities.

**1793. Factorization ambiguity.** Similarity: one decomposition may be treated as the unique explanation of a relation. Alternative: detect non-uniqueness and distinguish identifiable components from arbitrary factor choices.

**1794. Low-rank residual separation.** Similarity: all matrix structure may be forced into one low-rank approximation. Alternative: separate a structured low-rank component from a residual component and preserve the residual when it contains rare but important relations.

**1795. Block factorization by semantic role.** Similarity: factorization may ignore the meaning of rows, columns, or modes. Alternative: constrain blocks according to entity type, relation role, modality, or temporal role when those distinctions are meaningful.

**1796. Factorization with exact constraints.** Similarity: approximate decomposition may be allowed to violate known invariants. Alternative: impose exact algebraic or semantic constraints on selected factors and report any incompatible observations.

### NU. Kernel embeddings and similarity operators

**1797. Kernel mean embedding.** Similarity: a distribution may be summarized only by a finite list of moments or samples. Alternative: represent it through an expectation in a reproducing-kernel Hilbert space, subject to the kernel's ability to distinguish the distributions of interest.

**1798. Characteristic-kernel requirement.** Similarity: any kernel embedding may be assumed to identify a distribution uniquely. Alternative: test whether the selected kernel is characteristic for the relevant domain before treating equal embeddings as distributional equivalence.

**1799. Kernel choice as inductive bias.** Similarity: a kernel may be treated as a neutral similarity function. Alternative: state which invariances, smoothness assumptions, and notions of neighborhood the kernel encodes.

**1800. Multiple-kernel composition.** Similarity: one similarity space may be expected to capture every relation. Alternative: combine kernels for different semantic views and preserve each component's contribution to the resulting comparison.

**1801. Conditional mean embeddings.** Similarity: relationships between variables may be represented only by unconditional similarity. Alternative: represent conditional distributions through operator-valued embeddings when the task requires predicting one variable from another.

**1802. Kernel operators for relation composition.** Similarity: pairwise similarity scores may be combined through ad hoc rules. Alternative: use operators in feature space to represent conditional or compositional relations and inspect their assumptions.

**1803. Indefinite similarity handling.** Similarity: every similarity matrix may be assumed positive semidefinite. Alternative: detect indefinite kernels and either use a justified indefinite formulation or transform them with explicit loss of information.

**1804. Local versus global kernels.** Similarity: one bandwidth or neighborhood scale may be used everywhere. Alternative: compare local and global kernels and detect regions where one scale merges distinct concepts or fragments one concept.

**1805. Kernel alignment across modalities.** Similarity: different modalities may be matched by raw feature distance. Alternative: compare their induced similarity structures and test whether neighborhood relationships align across modalities.

**1806. Kernel approximation fidelity.** Similarity: an approximate kernel representation may be treated as equivalent to the full kernel. Alternative: measure distortion on task-relevant pairs and preserve uncertainty where the approximation changes nearest neighbors or decisions.

### NV. Numerical reasoning, approximation, and semantic reliability

**1807. Residual-based solution validation.** Similarity: a numerical solver's returned vector may be accepted because the algorithm terminated. Alternative: evaluate the residual against the original equation and distinguish convergence from correctness.

**1808. Backward-error interpretation.** Similarity: numerical error may be described only as distance from an ideal answer. Alternative: ask how much the input problem would need to change for the computed result to be exact, separating backward stability from forward accuracy.

**1809. Interval-enclosed numerical results.** Similarity: a floating-point value may be presented as exact. Alternative: return a certified interval containing the result when reliable bounds are available.

**1810. Adaptive precision as epistemic control.** Similarity: every computation may use one fixed precision. Alternative: increase precision when the result lies near a decision boundary and stop when the answer is certified or the precision budget is exhausted.

**1811. Cancellation detection.** Similarity: subtraction of nearly equal quantities may be treated as an ordinary operation. Alternative: detect catastrophic cancellation and reformulate the computation or widen the uncertainty interval.

**1812. Error propagation through operator chains.** Similarity: each numerical operation may be validated independently. Alternative: propagate error bounds through composed operators and identify which intermediate step dominates final uncertainty.

**1813. Approximation with semantic error budgets.** Similarity: approximation tolerance may be chosen solely as a numerical threshold. Alternative: allocate error according to downstream meaning, requiring tighter bounds near categorical, safety, or identity decisions.

**1814. Certified stopping conditions.** Similarity: iterative reasoning may stop after a fixed number of iterations. Alternative: stop when a residual, gap, invariant, or decision certificate meets a declared criterion, and otherwise return unresolved status.

**1815. Degeneracy and near-degeneracy detection.** Similarity: a solver may assume the problem has a well-separated solution. Alternative: detect repeated or nearly repeated singular values, eigenvalues, or optima where small perturbations can change the chosen representation.

**1816. Numerical result provenance.** Similarity: a computed quantity may be stored without the method that produced it. Alternative: retain operator definitions, tolerances, precision, residuals, and approximation bounds so later reasoning can assess its reliability.

### NW. Additional candidate architecture combinations

1. **Transport-based alignment engine:** uses explicit couplings, partial or unbalanced transport, and semantic cost decomposition to propose correspondences without automatically asserting identity.
2. **Relational transport reasoner:** combines Gromov-Wasserstein-style structural alignment with feature matching, cycle checks, and provenance-aware acceptance.
3. **Dynamic distribution model:** represents evolving distributions through time-indexed transport flows, displacement paths, and explicit mass creation or deletion.
4. **Manifold-native state engine:** stores constrained representations on appropriate manifolds and uses coordinate-aware maps, geodesics, and parallel transport.
5. **Geometric transformation reasoner:** combines Lie-group transformations, quotient representations, and invariant comparisons while detecting singular or non-unique operations.
6. **Numerical linear-algebra reasoner:** exposes rank, null spaces, conditioning, stable solves, and residual-based validation as first-class inference operations.
7. **Tensor-structured relation engine:** uses mode-aware factorization and tensor-network structure to represent high-order relations while preserving residual and identifiability information.
8. **Kernel-operator concept engine:** compares distributions and relations through kernel embeddings and conditional operators, with explicit kernel assumptions.
9. **Certified approximate inference core:** propagates numerical error bounds and uses adaptive precision and certified stopping criteria before committing conclusions.
10. **Hybrid geometric correspondence system:** combines transport, manifold geometry, and kernel comparison while keeping each method's assumptions and outputs separately inspectable.

### NX. Expanded architecture tests

1. **Marginal-preservation test:** construct a small transport problem and verify that the returned coupling satisfies its declared marginals within tolerance.
2. **Partial-matching test:** introduce unmatched objects and verify that partial transport leaves them explicitly unmatched rather than forcing false correspondences.
3. **Unbalanced-mass test:** add and remove semantic mass and verify that penalties and residual mass are reported correctly.
4. **Outlier-robustness test:** add an extreme outlier and verify that it does not silently remap the entire correspondence.
5. **Dual-certificate test:** compare primal and dual objectives and verify the reported optimality gap.
6. **Cost-sensitivity test:** perturb individual cost components and identify which correspondences are stable and which reverse.
7. **Relational-alignment test:** create two graphs with different node features but matching relational structure and verify that structural alignment can recover the intended mapping.
8. **Cycle-consistency test:** align three domains and measure whether composed correspondences preserve the starting representation.
9. **Transport-ambiguity test:** create multiple near-optimal plans and verify that the system reports non-uniqueness.
10. **Mass-semantics test:** verify that splitting, merging, creation, and deletion of content follow explicit domain rules.
11. **Coordinate-invariance test:** represent the same manifold state in two valid charts and verify that coordinate-independent conclusions agree.
12. **Geodesic test:** compare geodesic and Euclidean distances on a curved manifold and verify that the selected distance follows the declared geometry.
13. **Parallel-transport test:** move tangent vectors along two paths and verify that path-dependent differences are retained where curvature requires them.
14. **Group-closure test:** compose valid group transformations and verify closure, identity, and inverse behavior.
15. **Singularity test:** approach a singular region and verify that invalid local operations are detected instead of returning unqualified results.
16. **Rank-revelation test:** construct matrices with known rank and verify that rank and effective-rank estimates respect the declared tolerance.
17. **Null-space-loss test:** pass distinct inputs through a rank-deficient operator and verify that erased distinctions are identified.
18. **Conditioning test:** perturb inputs to ill-conditioned systems and verify that sensitivity warnings match observed output changes.
19. **Tensor-identifiability test:** construct a tensor with non-unique decompositions and verify that the system does not present one factorization as uniquely factual.
20. **Certified-numerics test:** compare computed answers with high-precision or exact references and verify residuals, intervals, and stopping certificates.

### NY. Unknowns to investigate

- Which transport costs can encode semantic correspondence without collapsing identity, causal role, or provenance into a generic distance?
- When should the system use balanced, partial, or unbalanced transport, and how can that choice be made from the meaning of the task rather than convenience?
- Can relational transport reliably align domains whose objects and relation types differ, while exposing non-unique mappings?
- Which internal concepts genuinely require manifold-valued representations instead of constrained Euclidean coordinates?
- How should the system select geometric metrics without building the desired answer into the distance function?
- Can path-dependent geometric operations provide useful reasoning structure without making explanations inaccessible?
- Which tensor factorizations preserve rare, high-value relations that low-rank approximations tend to suppress?
- How can kernel embeddings be selected so that equality or similarity has a defensible interpretation for the represented domain?
- What numerical certificates are sufficient before an approximate result can be used as a premise in later reasoning?
- How should numerical uncertainty combine with semantic uncertainty when a small computational error can change an identity, category, or decision?

These 100 comparisons, ten architecture combinations, twenty tests, and ten open questions are proposals for investigation. They do not assert that any candidate is implemented, proven superior, or selected as the final architecture.

## 1BB. Forty-ninth deep-ML pass: categorical architectures, compositional semantics, and structure-preserving inference

This pass investigates category-theoretic structures as possible foundations for composing heterogeneous representations and reasoning operations. The emphasis is on what objects, transformations, composition, and equivalence mean inside an inference architecture. These are mathematical design proposals, not claims that category theory automatically makes a system intelligent or that any proposal has been implemented.

### NZ. Objects, morphisms, and compositional meaning

**1817. Typed objects as explicit domains.** Similarity: internal states may be passed between components based only on compatible tensor dimensions. Alternative: declare the semantic domain of each state and permit operations only when their input and output domains match.

**1818. Morphisms as meaning-preserving operations.** Similarity: transformations may be treated as arbitrary functions. Alternative: represent each valid transformation as a morphism between declared domains, with its semantic contract recorded.

**1819. Composition as a first-class inference operation.** Similarity: multi-step transformations may be assembled informally. Alternative: define composition explicitly and verify that the output domain of one operation matches the input domain of the next.

**1820. Identity morphisms.** Similarity: a no-op may be implemented as an ordinary transformation that happens to leave values unchanged. Alternative: define identity operations as the neutral element of composition and test that they preserve every valid state.

**1821. Associativity of composition.** Similarity: grouping of multi-step transformations may affect execution semantics accidentally. Alternative: require valid compositions to obey associativity, while tracking when approximations make different groupings observably different.

**1822. Partial morphisms.** Similarity: every operation may be assumed defined for every input of its nominal type. Alternative: represent operations with explicit domains of definition and return structured undefined results outside those domains.

**1823. Relations as morphisms into truth domains.** Similarity: relations may be stored only as independent labeled edges. Alternative: model a relation as a typed map into an appropriate truth or evidence object, retaining the relation's evaluation semantics.

**1824. Products as joint state.** Similarity: several state components may be concatenated without preserving their separate roles. Alternative: use product objects with projections and pairing operations so joint state retains component structure.

**1825. Coproducts as alternatives.** Similarity: mutually exclusive state kinds may be mixed in one undifferentiated representation. Alternative: represent alternatives as coproducts with explicit injections and a case-analysis operation.

**1826. Universal constructions as reusable patterns.** Similarity: each new representation combination may require a bespoke adapter. Alternative: use universal properties to define canonical ways of combining, projecting, or relating compatible structures.

### OA. Functors and transformations between representational worlds

**1827. Functors between domains.** Similarity: converting between representations may be treated as a collection of unrelated converters. Alternative: define a functor that maps objects and morphisms while preserving identity and composition.

**1828. Structure-preserving translation.** Similarity: a converter may preserve individual values but distort relationships among operations. Alternative: test whether the translation preserves the composition structure that gives those operations their meaning.

**1829. Contravariant mappings.** Similarity: every representation conversion may be assumed to preserve direction. Alternative: use contravariant mappings when translating questions, constraints, or observations reverses the direction of the relevant relation.

**1830. Functorial context mapping.** Similarity: context changes may require rebuilding every contained relation independently. Alternative: map an entire context through a functor so its internal structure is transformed consistently.

**1831. Faithful mappings.** Similarity: a translated representation may be assumed to retain all distinctions. Alternative: test faithfulness by checking whether distinct morphisms remain distinguishable after translation.

**1832. Full mappings.** Similarity: a representation bridge may preserve existing operations but fail to express operations available in the target domain. Alternative: test fullness to identify whether the bridge can represent every target-domain morphism between mapped objects.

**1833. Essentially surjective mappings.** Similarity: a translation may cover only a narrow subset of target object types. Alternative: inspect whether every target object is equivalent to the image of some source object.

**1834. Lossy functors and explicit quotienting.** Similarity: information loss during conversion may be hidden inside a generic embedding. Alternative: characterize exactly which distinctions are identified and treat the conversion as an intentional quotient.

**1835. Commuting diagrams as consistency tests.** Similarity: two paths through a sequence of conversions may be assumed equivalent. Alternative: express the paths as a diagram and verify that the resulting transformations commute where the semantics require it.

**1836. Functor composition across multiple modalities.** Similarity: modality bridges may be chained without checking their combined behavior. Alternative: compose functors and test whether the end-to-end mapping preserves the intended structures.

### OB. Natural transformations and representation equivalence

**1837. Natural transformations between encoders.** Similarity: two encoders may be compared only by their outputs on a fixed collection of examples. Alternative: define a systematic transformation between them that behaves consistently with every relevant input operation.

**1838. Naturality condition.** Similarity: a conversion may agree on isolated objects but disagree when an operation is applied before or after conversion. Alternative: require the corresponding square to commute, exposing operation-dependent conversion errors.

**1839. Representation equivalence versus equality.** Similarity: two internal representations may be treated as identical only when their values match exactly. Alternative: define equivalence through structure-preserving transformations and specify which operations must be indistinguishable.

**1840. Natural isomorphism as interchangeable architecture.** Similarity: two model components may be called equivalent because they perform similarly on a benchmark. Alternative: require mutually invertible natural transformations over the declared domain before treating their representations as structurally interchangeable.

**1841. Local equivalence without global equivalence.** Similarity: agreement on a subset may be generalized to the entire representation domain. Alternative: scope equivalence claims to the objects and morphisms actually covered by the transformation.

**1842. Canonical versus arbitrary conversion.** Similarity: a converter may select one mapping among many without explaining the choice. Alternative: identify whether the construction is canonical under the declared structure or depends on arbitrary choices.

**1843. Coherence across parallel conversions.** Similarity: independent adapters may each be valid but disagree when combined. Alternative: impose coherence laws across adapters so equivalent conversion paths produce compatible results.

**1844. Invariant interpretation across encoders.** Similarity: a concept may be defined by its coordinates in one encoder. Alternative: define the concept through properties preserved by natural transformations among admissible encoders.

**1845. Equivalence witnesses.** Similarity: an architecture may assert two states are equivalent without showing why. Alternative: retain the transformation and inverse evidence that witness the claimed equivalence.

**1846. Counterexample to naturality.** Similarity: a failed conversion may be diagnosed as a vague embedding-quality issue. Alternative: find an operation and object for which the naturality square fails, yielding a localized counterexample.

### OC. Adjunctions, abstraction, and concretization

**1847. Adjunction as paired abstraction and concretization.** Similarity: abstraction and reconstruction may be designed as unrelated functions. Alternative: relate them through an adjunction that formalizes how abstract descriptions correspond to concrete states.

**1848. Unit of an adjunction.** Similarity: abstracting and then returning to a concrete domain may be assumed to preserve the original exactly. Alternative: inspect the unit map to state precisely how concrete information embeds into the abstract-concrete cycle.

**1849. Counit of an adjunction.** Similarity: converting an abstract state back to a concrete representation may be treated as exact reconstruction. Alternative: inspect the counit to characterize the permitted loss or approximation.

**1850. Galois connections for reasoning bounds.** Similarity: approximate reasoning may return one guessed value. Alternative: maintain paired lower and upper abstractions connected by an order-reversing correspondence.

**1851. Best abstraction under an order.** Similarity: compression may choose an arbitrary representative. Alternative: define the best abstract description relative to a precision ordering and the properties the abstract domain must preserve.

**1852. Best concretization.** Similarity: an abstract state may be expanded using an unconstrained decoder. Alternative: concretize it to the most precise set of concrete states compatible with the abstract information.

**1853. Abstraction refinement as adjoint adjustment.** Similarity: abstraction may remain fixed after counterexamples expose lost distinctions. Alternative: refine the abstract domain or its correspondence maps so the newly relevant distinctions become representable.

**1854. Residuation and weakest preconditions.** Similarity: backward constraints may be generated by manually reversing operations. Alternative: use residual operations to derive the weakest input condition that guarantees a desired output property.

**1855. Optimal query abstraction.** Similarity: every query may retrieve the full concrete state. Alternative: derive an abstract query domain that preserves exactly the properties needed for the supported answer class.

**1856. Adjunction validity boundaries.** Similarity: an abstraction pair may be used outside the order or domain for which its laws hold. Alternative: declare the scope of the adjunction and reject transformations that violate its assumptions.

### OD. Monads, effects, and structured inference

**1857. Effects separated from values.** Similarity: an inference operation may mix its answer with retrieval, uncertainty, failure, or state-change behavior. Alternative: represent the value and its computational effect separately so the caller must handle the effect explicitly.

**1858. Monad as compositional effect interface.** Similarity: effectful operations may require custom glue for every pair of operations. Alternative: use a monadic interface where bind composes computations while preserving a declared effect structure.

**1859. Identity and associativity laws for effects.** Similarity: effect composition may depend on incidental nesting. Alternative: test the monad laws so regrouping computations does not alter their declared semantics.

**1860. Maybe-like partiality effect.** Similarity: missing or undefined results may be replaced with arbitrary defaults. Alternative: carry absence explicitly and require downstream operations to handle it.

**1861. Either-like error effect.** Similarity: errors may be encoded as ordinary answer text. Alternative: represent success and failure as distinct result branches with typed failure information.

**1862. Writer-like provenance effect.** Similarity: evidence traces may be attached through ad hoc side channels. Alternative: compose inference results with structured provenance output under a declared accumulation rule.

**1863. State effect isolation.** Similarity: an operation may mutate shared context invisibly. Alternative: expose state transitions through an explicit state effect and define whether the operation reads, updates, or preserves the state.

**1864. Reader-like context effect.** Similarity: context dependencies may be hidden in global inputs. Alternative: represent required context as an explicit environment supplied to the computation.

**1865. Nondeterminism effect.** Similarity: an operation may collapse several possible outputs into one early guess. Alternative: preserve a structured set of alternatives and define how later operations combine or prune them.

**1866. Effect stacking and interaction.** Similarity: uncertainty, errors, state, and provenance may be combined in an arbitrary order. Alternative: specify how effects compose and test cases where effect ordering changes observable behavior.

### OE. Applicatives, traversals, and controlled parallel composition

**1867. Applicative independence.** Similarity: every multi-input computation may be treated as sequentially dependent. Alternative: identify independent computations that can be combined while preserving their separate results.

**1868. Traversable structures.** Similarity: collections may be processed with custom loops for every effect type. Alternative: define traversals that distribute a computation across a structure while preserving its shape.

**1869. Sequence of effectful results.** Similarity: independently computed outcomes may be gathered without preserving their effect semantics. Alternative: sequence the effects using an explicit composition rule, such as fail-fast, accumulate-all, or preserve-alternatives.

**1870. Selective applicative computation.** Similarity: every branch may need to be evaluated before a choice is known. Alternative: represent conditional execution where the structure of effects is partly known in advance and only the necessary branch is evaluated.

**1871. Applicative versus monadic dependency.** Similarity: all operations may be forced into one general sequential abstraction. Alternative: distinguish independent applicative structure from data-dependent monadic structure, making dependency visible.

**1872. Traversal laws.** Similarity: collection transformations may accidentally change order or duplicate elements. Alternative: verify identity and composition laws for traversals so structural behavior remains predictable.

**1873. Accumulating validation.** Similarity: validation may stop at the first invalid field. Alternative: combine independent validation failures so one inspection reveals all locally detectable problems.

**1874. Ordered effect accumulation.** Similarity: accumulated provenance or warnings may be treated as an unordered bag. Alternative: choose an ordered accumulation structure when sequence affects interpretation.

**1875. Parallel composition with shared inputs.** Similarity: concurrent branches may receive inconsistent context snapshots. Alternative: define one shared immutable input context and combine branch outputs through a typed applicative structure.

**1876. Branch-local effect containment.** Similarity: one branch's failure or state update may leak into another. Alternative: isolate branch effects and combine them only through an explicit result algebra.

### OF. Operads, wiring diagrams, and compositional systems

**1877. Operadic composition of multi-input operations.** Similarity: operations with several inputs may be connected through bespoke wiring. Alternative: represent operations as composable multi-input units with declared input and output roles.

**1878. Wiring diagrams as executable structure.** Similarity: component connectivity may exist only in implementation code. Alternative: represent the wiring diagram explicitly so composition can be inspected and validated before execution.

**1879. Typed ports.** Similarity: a component may accept any value with the right shape. Alternative: declare semantic port types and reject connections that violate the expected domain.

**1880. Symmetric input roles.** Similarity: all input orderings may be treated as semantically different. Alternative: declare when inputs are interchangeable and use symmetric composition laws only in those cases.

**1881. Ordered input roles.** Similarity: interchangeable-input assumptions may erase argument meaning. Alternative: retain port order for operations where subject, object, source, destination, or temporal order changes the result.

**1882. Nested operation composition.** Similarity: large reasoning structures may become flat lists of operations. Alternative: compose subdiagrams into reusable modules while preserving their exposed interface.

**1883. Operadic substitution.** Similarity: a module may be replaced by another based only on matching its output shape. Alternative: permit substitution only when the replacement satisfies the module's interface and composition laws.

**1884. Wiring equivalence.** Similarity: two computational graphs may be treated as equivalent because they contain the same components. Alternative: compare their connectivity and input-output behavior under valid diagram transformations.

**1885. Resource-aware ports.** Similarity: every input may be copied freely into any number of branches. Alternative: declare whether a value may be duplicated, consumed once, or shared under an explicit permission.

**1886. Diagram-level verification.** Similarity: each component may be tested in isolation while wiring errors remain undetected. Alternative: validate the assembled diagram for type, ordering, resource, and composition constraints.

### OG. Enriched categories, profunctors, and graded relationships

**1887. Enriched hom-values.** Similarity: the relationship between two objects may be represented as a Boolean edge. Alternative: allow the hom-object to carry structured information such as distance, evidence, cost, or a set of admissible transformations.

**1888. Composition of graded relations.** Similarity: relation strengths may be combined through an arbitrary aggregation rule. Alternative: define composition in the enrichment structure so the meaning of combined strength is mathematically explicit.

**1889. Metric-enriched representations.** Similarity: distance may be stored separately from the category of transformations. Alternative: enrich the representation with metric structure so object distance and compositional operations share a formal account.

**1890. Order-enriched inference.** Similarity: evidence strength may be represented as a scalar with no ordering semantics. Alternative: use an ordered hom-structure to express refinement, strength, or information inclusion.

**1891. Quantale-valued relations.** Similarity: all relation values may be restricted to probabilities. Alternative: use a quantale or other suitable ordered algebra when relation composition requires a different combination law.

**1892. Profunctor as cross-domain relation.** Similarity: two representational domains may be connected only by a function in one direction. Alternative: use a profunctor to represent a relation between objects in two categories without requiring a one-to-one map.

**1893. Profunctor composition.** Similarity: cross-domain relation bridges may be chained informally. Alternative: compose profunctors through a defined coend construction and retain the resulting relational semantics.

**1894. Enriched uncertainty values.** Similarity: uncertainty may be attached as a detached scalar annotation. Alternative: encode uncertainty in the structure of hom-values when it affects how relationships compose.

**1895. Heterogeneous similarity without shared coordinates.** Similarity: cross-domain similarity may require a common embedding space. Alternative: define a relational comparison through enriched or profunctorial structure when no common coordinate system exists.

**1896. Enrichment choice as a modeling decision.** Similarity: the algebra for combining relation values may be implicit. Alternative: explicitly choose and justify the enrichment category because it determines what relation composition means.

### OH. Coalgebras, observations, and behavior

**1897. State behavior rather than internal encoding.** Similarity: two states may be compared only by their internal representation. Alternative: characterize states by the observations and transitions they support.

**1898. Coalgebraic transition interface.** Similarity: state evolution may be implemented as an opaque update function. Alternative: expose a coalgebraic structure that specifies observable outputs and next-state behavior.

**1899. Behavioral equivalence.** Similarity: states may be considered equivalent when their current outputs match. Alternative: require that their future observable behaviors remain equivalent under all admissible input sequences.

**1900. Bisimulation as a state-equivalence witness.** Similarity: similar trajectories may be treated as informal evidence of equivalence. Alternative: construct a bisimulation relation that demonstrates matching observations and transitions step by step.

**1901. Coinductive reasoning.** Similarity: every recursive behavior claim may require a finite expansion. Alternative: use coinductive definitions for ongoing processes, with explicit conditions that justify the greatest fixed-point interpretation.

**1902. Observation-limited equivalence.** Similarity: equivalence may be claimed over every possible observation after testing a few. Alternative: state the observation interface and scope behavioral equivalence to that interface.

**1903. Minimal behavioral state.** Similarity: internal states may be retained even when they have indistinguishable future behavior. Alternative: quotient states by behavioral equivalence when doing so preserves all supported observations.

**1904. Active distinguishing observations.** Similarity: equivalent-looking states may be accepted as identical. Alternative: search for an input or observation that separates their future behaviors before merging them.

**1905. Trace semantics.** Similarity: a state may be characterized by its current output only. Alternative: represent the set or structure of possible observation traces it can generate.

**1906. Transition-system refinement.** Similarity: a replacement component may be accepted if it matches a few examples. Alternative: compare its transition behavior against a specification using simulation or bisimulation-style refinement.

### OI. Higher categorical structure, coherence, and limits

**1907. Transformations between transformations.** Similarity: only states and operations may be represented as meaningful entities. Alternative: represent relationships between operations themselves, allowing an architecture to reason about how two procedures correspond.

**1908. 2-categorical composition.** Similarity: equivalence between procedures may be stored as an informal annotation. Alternative: model procedures as 1-morphisms and procedure transformations as 2-morphisms with explicit composition rules.

**1909. Coherence laws.** Similarity: multiple valid ways to regroup nested transformations may be assumed to agree automatically. Alternative: verify coherence conditions that make the different compositions consistently equivalent.

**1910. Weak equivalence.** Similarity: every structural law may be required to hold as literal equality. Alternative: permit equivalence up to a specified isomorphism when strict equality is unnecessarily restrictive.

**1911. Limits as consistent joint views.** Similarity: a combined state may be assembled by concatenating partial views. Alternative: use a limit construction to define a joint object whose projections satisfy declared compatibility constraints.

**1912. Colimits as structured merging.** Similarity: merging knowledge sources may mean taking their union. Alternative: use a colimit-style construction that identifies shared structure while preserving the source mappings.

**1913. Pullbacks for compatible matching.** Similarity: two records may be joined by approximate similarity alone. Alternative: construct a pullback over a shared interface to represent pairs that agree on the specified common information.

**1914. Pushouts for controlled identification.** Similarity: merging two concepts may erase their distinct origins. Alternative: use a pushout construction that identifies shared structure while retaining the embeddings of both sources.

**1915. Kan extension as principled completion.** Similarity: missing mappings may be filled with ad hoc defaults. Alternative: use a Kan extension where the category structure and mapping constraints justify how a partial representation is extended.

**1916. Existence and uniqueness conditions.** Similarity: a categorical construction may be assumed to exist and be unique. Alternative: check the relevant existence and uniqueness conditions and return an explicit failure when they do not hold.

### OJ. Additional candidate architecture combinations

1. **Typed categorical inference core:** represents state domains and reasoning operations as objects and morphisms, enforcing compositional interfaces and identity laws.
2. **Functorial representation bridge:** translates between modalities or internal languages while checking preservation of objects, operations, and composition.
3. **Naturality-checked encoder family:** compares alternative encoders through natural transformations and uses commuting diagrams to localize conversion inconsistencies.
4. **Adjoint abstraction engine:** pairs concrete and abstract representations through adjunctions, Galois connections, and counterexample-driven refinement.
5. **Effect-typed reasoning pipeline:** separates values from uncertainty, failure, provenance, state, and alternative-result effects, with explicit laws for composition.
6. **Applicative parallel inference system:** identifies independent branches, traverses structured inputs, accumulates validation, and isolates branch-local effects.
7. **Operadic reasoning composer:** assembles typed multi-input operations through explicit wiring diagrams and verifies the composed interface.
8. **Enriched relational knowledge system:** represents relationships using ordered, metric, or algebraic hom-values and composes them under a declared enrichment structure.
9. **Coalgebraic behavioral memory:** defines state identity by observable future behavior and uses bisimulation witnesses before merging states.
10. **Higher-categorical architecture verifier:** reasons about transformations between procedures and checks coherence, limits, colimits, and controlled identification.

### OK. New architecture tests

1. **Composition typing test:** attempt to compose operations with compatible and incompatible semantic domains and verify that only valid compositions are accepted.
2. **Identity and associativity test:** verify identity and associativity laws for exact operations and measure deviations introduced by approximate components.
3. **Functor preservation test:** map a small category and verify that object, identity, and composition mappings satisfy the functor laws.
4. **Naturality counterexample test:** construct a conversion that fails to commute with one operation and verify that the exact failing square is reported.
5. **Adjunction law test:** verify unit and counit behavior on finite examples and identify where abstraction necessarily loses distinctions.
6. **Effect-composition test:** reorder and regroup computations under each declared effect and verify which laws hold and which interactions are intentionally order-sensitive.
7. **Applicative independence test:** execute independent branches in different orders and verify that combined results preserve their declared structure.
8. **Operadic wiring test:** assemble multi-input components, deliberately swap typed ports, and verify that role-sensitive mismatches are detected.
9. **Enriched composition test:** combine relation values under the declared enrichment algebra and compare the result with hand-checked examples.
10. **Bisimulation test:** construct two states with matching and differing future behaviors and verify that equivalence is claimed only when the observation-transition relation supports it.
11. **Limit compatibility test:** combine partial views with matching and conflicting overlap constraints and verify the joint construction's existence conditions.
12. **Colimit provenance test:** merge overlapping knowledge structures and verify that source embeddings and shared-origin information remain recoverable.
13. **Pullback matching test:** create records that agree on one shared interface and differ elsewhere, verifying that only interface-compatible pairs enter the pullback.
14. **Pushout identity test:** merge two structures along a shared substructure and verify that only the intended shared elements are identified.
15. **Coherence test:** build equivalent nested compositions through different valid parenthesizations and verify the specified coherence relation.
16. **Behavioral minimization test:** merge states with indistinguishable future observations and preserve states for which a distinguishing sequence exists.

### OL. Unknowns to investigate

- Which parts of a practical inference architecture benefit from categorical laws, and which would merely add abstraction without improving correctness or clarity?
- How should semantic object types be defined so that they are precise enough to prevent invalid compositions without making new concepts impossible to represent?
- Can functorial bridges preserve enough meaning across modalities when the source and target domains have fundamentally different structures?
- Which abstraction and concretization pairs can be expressed as useful adjunctions for real reasoning tasks?
- How should uncertainty, provenance, state, and failure effects be stacked when their order changes the result?
- Can operadic wiring diagrams provide a compact, inspectable representation of large reasoning systems without hiding critical control flow?
- Which enriched relation algebra best represents graded evidence and relation composition without confusing similarity, probability, cost, and truth?
- What observation interface is sufficient for behavioral equivalence when the system can be queried in many unforeseen ways?
- How can higher-categorical coherence conditions be checked automatically for large, dynamically composed inference systems?
- Can categorical architecture specifications be translated into executable tests that detect semantic errors rather than merely type mismatches?

These 100 comparisons, ten candidate architectures, sixteen tests, and ten research questions are proposals for investigation. They are not implementation claims or a declaration that categorical methods are the preferred architecture.

## 1BC. Fiftieth deep-ML pass: lambda-calculus execution, continuation semantics, resource logic, and interaction-based computation

This pass adds 120 comparisons focused on the semantics of executing structured reasoning expressions: how expressions reduce, how evaluation order changes results, how computations suspend and resume, how resources are consumed or shared, and how independent computational agents interact through explicit protocols. It examines inference-time model structure rather than training, datasets, hardware, or deployment. These are candidate mechanisms and research questions, not implementation claims.

### OM. Lambda-calculus expressions and higher-order inference

**1917. Expressions as executable meaning.** Similarity: an internal representation may store a conclusion as a static symbolic object. Alternative: represent selected knowledge and operations as expressions whose meaning is determined by a declared evaluation semantics.

**1918. Function-valued concepts.** Similarity: a concept may be represented only by a fixed description or feature vector. Alternative: allow a concept to denote a function from arguments or contexts to structured results when its meaning is inherently relational or procedural.

**1919. Higher-order functions.** Similarity: operations may accept only ordinary data values. Alternative: permit operations to accept other operations as arguments, enabling reusable inference combinators and task-specific reasoning procedures.

**1920. Currying and partial application.** Similarity: every operation may require all arguments at once. Alternative: represent partially applied operations as values, preserving already supplied arguments and leaving the remaining inputs explicit.

**1921. Closures with explicit environments.** Similarity: a function may rely on hidden global context. Alternative: represent a closure as code plus the exact environment it captures, making contextual dependencies inspectable.

**1922. Lexical scope.** Similarity: a variable reference may resolve through whichever context happens to be active. Alternative: bind references according to the expression's declared lexical environment, preventing accidental capture by unrelated reasoning contexts.

**1923. Alpha-equivalence.** Similarity: expressions with different variable names may be treated as different. Alternative: compare expressions modulo consistent renaming of bound variables, separating variable spelling from binding structure.

**1924. Capture-avoiding substitution.** Similarity: replacing a variable may accidentally change the meaning of nested expressions. Alternative: perform substitution with explicit renaming safeguards so free variables remain free and bound variables retain their intended scope.

**1925. De Bruijn-style binding representation.** Similarity: variable identity may depend on textual names. Alternative: represent bound-variable references by structural binding distance or another canonical binding index, reducing name-collision ambiguity.

**1926. Explicit substitutions.** Similarity: substitution may be performed as an invisible preprocessing step. Alternative: represent substitutions as first-class expressions with their own composition and evaluation rules.

**1927. Recursive functions and fixed points.** Similarity: recursive reasoning may rely on unbounded self-reference without a declared semantics. Alternative: represent recursion through explicit fixed-point operators and specify the conditions under which a least or greatest fixed point is intended.

**1928. Normal forms as canonical results.** Similarity: an expression may be considered complete when one execution path stops. Alternative: distinguish a normal form from a merely stuck expression and verify that no valid reduction remains.

**1929. Weak-head normal form.** Similarity: every expression may be fully evaluated before it can be used. Alternative: evaluate only enough structure to expose the outer computational form when the caller does not need complete normalization.

**1930. Eta-equivalence and extensionality.** Similarity: functions may be compared only by their internal syntax. Alternative: compare functions by their behavior on admissible arguments, while stating the domain over which extensional equivalence is justified.

**1931. Typed expression evaluation.** Similarity: expression well-formedness may be checked only after an execution failure. Alternative: attach type judgments to expressions and verify that each reduction preserves the declared type.

### ON. Evaluation strategies and operational semantics

**1932. Call-by-value evaluation.** Similarity: arguments may be evaluated according to an implicit mixture of strategies. Alternative: use a declared strict strategy that evaluates an argument before applying the function, making effects and termination behavior predictable.

**1933. Call-by-name evaluation.** Similarity: every argument may be evaluated once before use. Alternative: substitute an unevaluated expression and evaluate it only when demanded, preserving the semantics of non-strict computation.

**1934. Call-by-need sharing.** Similarity: repeated references may recompute the same expression. Alternative: evaluate a demanded expression once and share the result, while making the sharing boundary explicit.

**1935. Evaluation-context semantics.** Similarity: the next expression to evaluate may be selected by an opaque interpreter. Alternative: represent evaluation contexts explicitly so the permitted next reduction position is inspectable.

**1936. Small-step semantics.** Similarity: a computation may be described only by its final input-output behavior. Alternative: define individual transition steps, enabling reasoning about intermediate states, divergence, and stuck configurations.

**1937. Big-step semantics.** Similarity: every execution trace may need to be retained even for simple evaluations. Alternative: define a direct relation between expression and result for tasks where intermediate transitions are irrelevant.

**1938. Agreement between operational semantics.** Similarity: small-step and big-step definitions may be assumed equivalent. Alternative: test correspondence between them and identify cases involving divergence, effects, or stuck states where equivalence needs qualification.

**1939. Evaluation order as a semantic choice.** Similarity: left-to-right, right-to-left, and parallel evaluation may be treated as interchangeable. Alternative: declare evaluation order and test whether reordering changes values, effects, or termination.

**1940. Strictness analysis at inference time.** Similarity: every argument may be evaluated regardless of whether its value is needed. Alternative: identify strict and non-strict argument positions so unnecessary computations can remain unevaluated without changing meaning.

**1941. Short-circuit semantics.** Similarity: Boolean-like combinations may evaluate every branch. Alternative: define short-circuit operations that avoid evaluating a branch when the first result determines the outcome, with explicit side-effect restrictions.

**1942. Lazy infinite structures.** Similarity: an infinite conceptual sequence may need to be fully materialized. Alternative: represent a potentially infinite structure through demand-driven observations and require each query to consume only a finite justified portion.

**1943. Evaluation fuel and bounded semantics.** Similarity: a computation may stop after a timeout with no semantic result. Alternative: define a reduction budget and return a typed incomplete computation that distinguishes budget exhaustion from logical failure.

**1944. Divergence as a result category.** Similarity: nontermination may be indistinguishable from an unavailable answer. Alternative: represent divergence or unresolved execution explicitly, with a clear distinction from falsehood and undefinedness.

**1945. Contextual equivalence.** Similarity: two expressions may be compared only on a few direct evaluations. Alternative: compare whether every admissible surrounding program context can distinguish them, scoped to a declared language and observation model.

**1946. Abstract machines for inference.** Similarity: expression evaluation may be implemented as recursive host-language calls. Alternative: define an abstract machine with explicit control state, environment, continuation, and value registers so execution can be inspected and resumed.

### OO. Continuations, control flow, and suspended reasoning

**1947. Continuations as remaining computation.** Similarity: a reasoning operation may return a value without representing what should happen next. Alternative: represent the rest of the computation as an explicit continuation that can be inspected, stored, or resumed.

**1948. Continuation-passing representation.** Similarity: operations may return directly to an implicit caller. Alternative: pass the next computation explicitly, exposing control flow and enabling alternative continuation policies.

**1949. First-class continuations.** Similarity: a suspended reasoning path may be impossible to capture as data. Alternative: allow a continuation to be captured and invoked as a value, subject to explicit scope and safety rules.

**1950. Delimited continuations.** Similarity: capturing control may capture the entire surrounding reasoning process. Alternative: delimit capture to a declared boundary so a subproblem can suspend and resume without owning unrelated outer work.

**1951. Prompt and reset boundaries.** Similarity: nested reasoning scopes may share one undifferentiated control context. Alternative: use explicit delimiters to define where a continuation is captured and where its effect is handled.

**1952. Continuation composition.** Similarity: resumed subproblems may be connected through ad hoc callback chains. Alternative: compose continuations with defined associativity and scope behavior.

**1953. Multi-shot continuations.** Similarity: a captured reasoning path may be resumed only once. Alternative: permit controlled reuse when the continuation is immutable or its effects are safely isolated, enabling comparison of several future branches.

**1954. One-shot continuations.** Similarity: every suspended computation may be duplicated freely. Alternative: enforce single-use continuation ownership when resuming twice would duplicate an action, consume a resource twice, or violate state assumptions.

**1955. Backtracking through continuations.** Similarity: failed reasoning branches may need to reconstruct their previous control state manually. Alternative: capture choice-point continuations so a search procedure can resume at the next alternative.

**1956. Exception handling as control semantics.** Similarity: errors may be returned as ordinary values and checked inconsistently. Alternative: represent exceptional control transfer with explicit handlers and typed exception classes.

**1957. Algebraic effects and handlers.** Similarity: control operations may be hard-coded into each inference component. Alternative: declare effects such as request-evidence, branch, suspend, or reject, then interpret them through replaceable handlers.

**1958. Handler scope and effect ownership.** Similarity: an effect may be intercepted by whichever handler is nearest in implementation order. Alternative: define handler scope and ownership so a component cannot silently consume an effect intended for its caller.

**1959. Resumable versus abortive effects.** Similarity: every interruption may either terminate the operation or resume it by convention. Alternative: distinguish resumable requests from abortive failures in the effect type.

**1960. Continuation checkpoints.** Similarity: a long inference process may need to restart from the beginning after interruption. Alternative: checkpoint continuation and environment state together, with version and validity checks before resumption.

**1961. Continuation provenance.** Similarity: a resumed path may be detached from the assumptions that created it. Alternative: retain the originating context, assumptions, and branch identity with the continuation.

### OP. Linear logic, resource sensitivity, and controlled reuse

**1962. Linear propositions.** Similarity: every fact may be copied or discarded without distinction. Alternative: represent selected facts as linear resources that must be consumed exactly once by valid inference operations.

**1963. Affine resources.** Similarity: a resource may be required to be used even when the task does not need it. Alternative: allow at-most-once use, distinguishing consumable evidence from reusable knowledge.

**1964. Relevant resources.** Similarity: unused premises may be silently ignored. Alternative: require every declared relevant resource to participate in a derivation, exposing hidden premise omission.

**1965. Exponential modality for reusable facts.** Similarity: persistent facts and one-use evidence may share the same storage semantics. Alternative: mark reusable resources explicitly and permit controlled copying only for those marked persistent.

**1966. Tensor as resource combination.** Similarity: combining two premises may not express whether both are required. Alternative: use a multiplicative conjunction whose proof requires both resources and whose composition accounts for their consumption.

**1967. With versus plus choices.** Similarity: alternative conclusions may be represented by one generic disjunction. Alternative: distinguish a choice where the consumer controls selection from a choice where the provider selects the available branch.

**1968. Linear implication.** Similarity: ordinary implication may ignore the resource cost of using its premise. Alternative: represent an implication that consumes its input resource when producing its output.

**1969. Resource-aware proof construction.** Similarity: a derivation may reuse the same observation in incompatible ways. Alternative: track resource ownership through each inference step and reject illegal duplication or loss.

**1970. Evidence-use budgets.** Similarity: repeated reuse of one observation may make a conclusion appear independently supported. Alternative: declare whether evidence can be reused and cap its contribution when it is not independent.

**1971. Ownership transfer.** Similarity: a fact may be copied between reasoning agents with no transfer semantics. Alternative: represent transfer of exclusive control separately from sharing a read-only reference.

**1972. Borrowed read-only evidence.** Similarity: a component may need to duplicate the evidence record to inspect it. Alternative: permit temporary read-only borrowing while preserving the original owner's authority and preventing mutation.

**1973. Mutable-resource exclusivity.** Similarity: concurrent reasoning branches may update the same mutable state. Alternative: require exclusive ownership or an explicit synchronization protocol for state-changing operations.

**1974. Linear state transitions.** Similarity: a state may be read and updated through unrelated operations. Alternative: model a transition as consuming one state version and producing its successor, preventing stale-version reuse.

**1975. Resource-sensitive uncertainty.** Similarity: uncertainty annotations may be copied as if they were independent evidence. Alternative: track shared origin as a resource identity so repeated references do not falsely multiply support.

**1976. Resource conservation audits.** Similarity: reasoning may discard or duplicate premises without detection. Alternative: audit resource flow from input through intermediate derivations to final outputs.

### OQ. Session types and structured interaction protocols

**1977. Protocol-typed interaction.** Similarity: two reasoning components may exchange messages based only on informal conventions. Alternative: define a session type describing the permitted sequence and direction of messages.

**1978. Send and receive duality.** Similarity: sender and receiver interfaces may be designed independently. Alternative: derive dual protocol views and verify that each send is matched by a compatible receive.

**1979. Protocol state progression.** Similarity: a component may accept messages in any order. Alternative: track protocol state so only messages valid at the current stage can be sent or accepted.

**1980. Branching protocols.** Similarity: a receiver may not know which interaction branch the sender selected. Alternative: represent labeled choice and branching so both sides agree on the selected continuation.

**1981. Internal versus external choice.** Similarity: all branching decisions may be represented by one undifferentiated alternative. Alternative: distinguish the party that selects a branch, preventing control-ownership confusion.

**1982. Protocol completion.** Similarity: an interaction may be treated as complete when no message is currently pending. Alternative: require an explicit end state and verify that all obligations have been discharged.

**1983. Protocol deadlock detection.** Similarity: components may each wait for a message that the other cannot send. Alternative: analyze protocol states for cyclic waits and unreachable communication transitions.

**1984. Protocol progress guarantees.** Similarity: a well-typed protocol may be assumed to make progress automatically. Alternative: separately verify progress conditions, since local message compatibility alone may not prevent global deadlock.

**1985. Multiparty session structure.** Similarity: multi-agent interaction may be assembled from unrelated pairwise conversations. Alternative: define one global protocol and project compatible local views for each participant.

**1986. Protocol projection validity.** Similarity: local agent protocols may be written independently and assumed to match. Alternative: verify that local protocols are valid projections of the global interaction specification.

**1987. Delegation of a subprotocol.** Similarity: a component may hand off a task without transferring its interaction obligations. Alternative: delegate a typed subprotocol and make responsibility for its completion explicit.

**1988. Cancellation semantics.** Similarity: one participant may stop while others continue waiting indefinitely. Alternative: define cancellation messages and cleanup transitions for every affected protocol participant.

**1989. Timeout as protocol state.** Similarity: elapsed time may trigger an ad hoc exception. Alternative: model timeout as an explicit protocol branch with a declared recovery or unresolved outcome.

**1990. Protocol evolution.** Similarity: changing a message format may silently break existing participants. Alternative: version protocol types and define compatibility mappings between versions.

**1991. Evidence exchange protocols.** Similarity: agents may exchange conclusions without specifying what evidence must accompany them. Alternative: define message types requiring claim, source, uncertainty, and verification status as appropriate to the interaction.

### OR. Interaction nets, graph reduction, and local computation

**1992. Local interaction rules.** Similarity: a graph computation may require a global traversal to determine every update. Alternative: define local rewrite interactions between connected node types, with explicit rules for each valid pair.

**1993. Interaction-net agents.** Similarity: nodes may be passive records manipulated by a central interpreter. Alternative: let node types define local interaction behavior, while the global graph determines which interactions are possible.

**1994. Active-pair reduction.** Similarity: every graph region may be scanned for arbitrary transformations. Alternative: identify active node pairs and apply only their declared local interaction rule.

**1995. Confluence of local interactions.** Similarity: different reduction orders may produce incompatible outcomes. Alternative: analyze whether independent local reductions converge to equivalent results.

**1996. Locality and parallel independence.** Similarity: all graph rewrites may be serialized. Alternative: identify disjoint interactions that commute and can be evaluated independently without changing the result.

**1997. Shared-subgraph preservation.** Similarity: graph reduction may duplicate common subexpressions into separate trees. Alternative: preserve shared nodes and update references consistently when the semantics permit sharing.

**1998. Graph versus tree execution.** Similarity: every expression may be unfolded into a tree. Alternative: retain graph identity where repeated subexpressions or cyclic structures make tree expansion misleading or wasteful.

**1999. Cyclic graph semantics.** Similarity: cycles may be treated as malformed recursive structures. Alternative: distinguish intentional cyclic definitions from accidental cycles and define their evaluation semantics explicitly.

**2000. Interaction-net deadlock.** Similarity: a graph with no active pair may be considered fully evaluated. Alternative: distinguish normal form from a stuck graph whose required interaction is missing or whose protocol cannot proceed.

**2001. Rewrite locality certificates.** Similarity: a graph rewrite may be trusted because its local pattern matched. Alternative: retain a certificate showing the matched neighborhood and the exact replacement rule.

**2002. Graph reduction trace.** Similarity: only the final graph may be preserved. Alternative: retain a compact interaction trace so a result can be audited or replayed.

**2003. Graph garbage and reachability.** Similarity: unreachable nodes may remain indistinguishable from active knowledge. Alternative: distinguish reachable computational state from detached remnants and define when removal is semantically safe.

**2004. Graph sharing and ownership.** Similarity: every reference to a shared node may be assumed harmless. Alternative: track whether shared nodes are immutable, reference-counted, linear, or otherwise subject to ownership rules.

**2005. Cut elimination as computation.** Similarity: proof composition may be treated as a static relation between premises and conclusions. Alternative: interpret elimination of intermediate proof links as computation and inspect the resulting normal form.

**2006. Interaction-based proof normalization.** Similarity: proof simplification may rely on a separate symbolic engine. Alternative: represent proof components as interacting structures whose local reductions normalize the derivation.

### OS. Control, resources, and protocol composition

**2007. Control-flow ownership.** Similarity: any component may redirect the next reasoning step. Alternative: declare which component owns control at each protocol state and which effects it may invoke.

**2008. Structured concurrency semantics.** Similarity: child reasoning tasks may outlive the context that created them. Alternative: define parent-child lifetimes so a parent scope cannot complete while required child tasks remain unresolved.

**2009. Cancellation propagation.** Similarity: cancellation may stop only the initiating component. Alternative: propagate cancellation according to explicit ownership and cleanup rules through dependent subcomputations.

**2010. Join semantics for child computations.** Similarity: parallel results may be merged whenever they arrive. Alternative: define whether the parent requires all children, any child, a quorum, or a proof-bearing subset before resuming.

**2011. Race-independent results.** Similarity: whichever branch finishes first may determine the answer. Alternative: separate completion order from semantic selection and use a declared aggregation rule.

**2012. Deterministic replay of control flow.** Similarity: a failed inference may be difficult to reproduce because scheduling changed. Alternative: record branch choices, continuation captures, and effect results so the control path can be replayed.

**2013. Reentrant reasoning scopes.** Similarity: a component may be unable to invoke itself safely during an active computation. Alternative: define reentrant scopes with isolated local state and explicit continuation boundaries.

**2014. Stack versus heap continuation storage.** Similarity: every suspended computation may use one implicit call-stack model. Alternative: choose explicit stack-like or heap-like continuation storage according to whether the continuation is nested, persistent, or shareable.

**2015. Delimited rollback.** Similarity: undoing a failed branch may revert unrelated state. Alternative: scope rollback to a captured continuation and its owned effects, preserving independent work.

**2016. Control-flow proof obligations.** Similarity: a valid local operation may be assumed to make the overall process valid. Alternative: specify and verify obligations for reachability, termination conditions, handler coverage, and completion.

### OT. Semantics of interaction, observation, and equivalence

**2017. Contextual behavior of effectful expressions.** Similarity: expressions may be compared only by their returned values. Alternative: include observable effects such as state changes, messages, resource use, and continuation behavior in the equivalence definition.

**2018. Trace equivalence.** Similarity: two protocols may be considered equivalent when they reach the same final result. Alternative: compare their permitted observable traces and identify differences in intermediate interaction behavior.

**2019. Bisimulation for interactive processes.** Similarity: interactive components may be compared by finite test transcripts. Alternative: use a stepwise relation matching each possible observable action and response.

**2020. May versus must behavior.** Similarity: one successful execution may be treated as proof that a behavior is guaranteed. Alternative: distinguish behavior that may occur from behavior that must occur across all admissible executions.

**2021. Fairness assumptions.** Similarity: a process that remains enabled may be assumed eventually to execute. Alternative: state the fairness assumption explicitly and avoid claiming progress when the scheduler or environment can indefinitely postpone it.

**2022. Refusal and availability semantics.** Similarity: a component's silence may be interpreted as absence of an answer. Alternative: distinguish refusal, temporary unavailability, disabled transition, and a valid empty response.

**2023. Observational granularity.** Similarity: every internal step may be visible to every evaluator. Alternative: declare which internal transitions are silent and which are externally observable, preventing accidental overclaiming of equivalence.

**2024. Weak versus strong bisimulation.** Similarity: systems may be compared either with every internal step exposed or with all internal steps hidden. Alternative: choose strong or weak behavioral equivalence according to the intended observation boundary.

**2025. Trace refinement under added capabilities.** Similarity: adding a new interaction branch may be assumed to preserve compatibility. Alternative: verify whether the new behavior refines or breaks the old protocol's permitted traces.

**2026. Noninterference between concurrent sessions.** Similarity: separate conversations may be isolated only by convention. Alternative: test whether actions in one session can alter observations or control behavior in another session.

### OU. Additional candidate architecture combinations

1. **Higher-order expression reasoner:** represents concepts and operations as typed lambda expressions with explicit environments, capture-avoiding substitution, and declared normal forms.
2. **Strategy-aware evaluation engine:** supports call-by-value, call-by-name, and call-by-need under explicit operational semantics and checks where evaluation order affects behavior.
3. **Continuation-based inference controller:** stores suspended reasoning paths as explicit continuations, supports bounded capture and resumption, and records branch provenance.
4. **Effect-handler reasoning system:** represents requests, branching, uncertainty, failure, and state changes as algebraic effects interpreted by scoped handlers.
5. **Linear evidence calculus:** tracks evidence as reusable, affine, or one-use resources and audits every derivation for illegal duplication or omission.
6. **Protocol-typed multi-agent engine:** coordinates agents through global session specifications, validated local projections, delegation, cancellation, and completion states.
7. **Interaction-net inference core:** executes local graph interactions with explicit active pairs, sharing rules, reduction traces, and confluence checks.
8. **Structured-concurrency reasoner:** manages nested and parallel reasoning tasks with parent-owned lifetimes, cancellation propagation, and declared join semantics.
9. **Behavioral-equivalence verifier:** compares reasoning components through traces and bisimulation rather than output samples alone.
10. **Replayable abstract machine:** exposes environments, control state, continuations, effects, and reduction steps so a computation can be suspended, inspected, and deterministically replayed.
11. **Resource-and-protocol composition engine:** combines linear ownership with session-typed communication so both information use and interaction order are checked.
12. **Proof-normalizing interaction architecture:** represents derivations as interacting graph structures and uses local computation to normalize and verify proof composition.

### OV. New architecture tests

1. **Capture-avoidance test:** substitute expressions containing free and bound variables and verify that no unintended variable capture occurs.
2. **Alpha-equivalence test:** rename bound variables consistently and verify that expression meaning and evaluation remain unchanged.
3. **Evaluation-strategy test:** compare call-by-value, call-by-name, and call-by-need on expressions where evaluation order changes termination or effect behavior.
4. **Sharing test:** reference one expensive expression multiple times and verify that call-by-need evaluates it once while preserving the declared result.
5. **Small-step/big-step agreement test:** compare both semantics on terminating examples and explicitly classify divergence and stuck cases.
6. **Fuel-exhaustion test:** stop evaluation at a declared reduction budget and verify that incomplete execution is not reported as false or as a completed answer.
7. **Continuation-resumption test:** capture and resume a delimited continuation and verify that only the intended control region is restored.
8. **Multi-shot isolation test:** resume a reusable continuation along separate branches and verify that branch-local effects do not leak.
9. **Effect-handler scope test:** nest handlers and verify that each effect is intercepted by the declared owner rather than an accidental outer or inner handler.
10. **Linear-resource test:** attempt to duplicate and discard one-use evidence and verify that invalid resource flows are rejected.
11. **Evidence-independence test:** pass the same source through multiple branches and verify that shared provenance does not become false independent support.
12. **Session-duality test:** generate sender and receiver protocols and verify that their send/receive actions are compatible at every reachable state.
13. **Protocol-progress test:** construct cyclic waits and verify that deadlock or progress failures are detected.
14. **Global-projection test:** project a multiparty protocol into local views and verify that their combined behavior conforms to the global specification.
15. **Protocol-version test:** change a message schema and verify that incompatible peers are rejected or migrated through a validated compatibility mapping.
16. **Interaction-net confluence test:** apply independent local reductions in different orders and compare their resulting normal forms.
17. **Graph-sharing test:** reduce a graph with shared subexpressions and verify that sharing is preserved without changing evaluation semantics.
18. **Cyclic-definition test:** distinguish a valid coinductive cycle from an accidental nonproductive cycle and return the correct status.
19. **Structured-cancellation test:** cancel a parent reasoning task and verify that owned child tasks stop and release their resources.
20. **Behavioral-equivalence test:** construct components with matching sample outputs but different future traces and verify that they are not falsely declared equivalent.

### OW. Unknowns to investigate

- Which reasoning concepts benefit from higher-order executable expressions, and which should remain declarative facts to avoid confusing knowledge with procedures?
- Can an inference engine select evaluation strategy from semantic requirements without allowing hidden strategy changes to alter meaning?
- How can continuations be captured and reused while guaranteeing that state, evidence, and side effects remain correctly isolated?
- Which evidence types should be linear, affine, or freely reusable, and how should the system infer those resource semantics?
- Can session types express the real coordination requirements of collaborating reasoning agents without making interaction protocols brittle?
- Which local graph-reduction systems are confluent enough to support deterministic explanations and stable results?
- How should an architecture distinguish a computation that is stuck, divergent, suspended, cancelled, or merely awaiting external information?
- What observation boundary is appropriate for behavioral equivalence when internal reasoning traces may be large but some control behavior must remain auditable?
- Can structured concurrency and protocol typing prevent orphaned reasoning tasks and incomplete multi-agent decisions?
- How should executable expression semantics interact with persistent knowledge so a stored procedure cannot silently rewrite the meaning of a fact?
- Can linear resource accounting reduce false confidence caused by repeated use of correlated evidence?
- Which parts of proof normalization can be represented as local interaction without losing global correctness guarantees?

These 120 comparisons, twelve candidate architectures, twenty tests, and twelve open research questions are proposed directions for investigation. They do not claim implementation, empirical superiority, or final selection.

## 1BD. Fifty-first deep-ML pass: sheaf reasoning, local-to-global consistency, and persistent topology

This pass identifies further shared architectural problems and alternative ways to address them: AI systems must combine partial views, reconcile context-dependent information, represent higher-order relationships, and decide which structural patterns remain meaningful as a representation changes. The flags below are candidate alternatives for OneBrain, not implementation claims. They concern model representation and inference, not training, datasets, hardware, or deployment.

### OX. Local sections and context-indexed knowledge

**2027. Local sections:** represent a fact as valid over a declared region or context rather than assuming every fact applies globally.
**2028. Restriction maps:** narrow a local interpretation to a smaller domain through an explicit meaning-preserving operation.
**2029. Overlap compatibility:** compare local interpretations on shared domains before attempting to merge them.
**2030. Gluing:** construct a global interpretation only when local sections agree on every required overlap.
**2031. Gluing obstruction:** preserve a structured explanation when locally valid views cannot form one consistent global view.
**2032. Context-indexed truth:** attach scope to validity so context-dependent claims are not promoted to universal facts.
**2033. Partial coverage:** distinguish an uncovered region from a region where evidence explicitly supports absence.
**2034. Cover selection:** choose context regions and overlaps that preserve the relations required by the task.
**2035. Sheaf-like memory:** store several scoped views of one concept with explicit restriction and compatibility rules.
**2036. Scope-preserving answers:** limit a conclusion to regions where compatible evidence actually supports it.

### OY. Presheaves and coherent context transformations

**2037. Presheaf of observations:** organize observations by context and provide restriction maps between scopes.
**2038. Contravariant restriction:** make the direction from broad scope to narrower scope explicit in the representation.
**2039. Restriction identity law:** require restricting to the same domain to leave the section unchanged.
**2040. Restriction composition law:** require successive restrictions to agree with direct restriction to the final domain.
**2041. Subpresheaf knowledge:** define a selected knowledge subset that remains closed under every valid restriction.
**2042. Contextual natural transformation:** translate observations across representation systems while commuting with restriction.
**2043. Sheafification:** complete locally coherent information into a sheaf-like structure without inventing unsupported values.
**2044. Local/global truth distinction:** represent local validity and global validity with different types and promotion rules.
**2045. Context morphism provenance:** retain source and transformation history when a claim is moved between contexts.
**2046. Presheaf refinement:** add a finer context cover while preserving the relationship between old and new local views.

### OZ. Obstructions and cohomological conflict structure

**2047. Overlap obstruction:** identify the precise intersection where two otherwise valid sections disagree.
**2048. Čech-style overlap analysis:** inspect the intersection pattern of a cover rather than treating every conflict as an isolated pair.
**2049. Cocycle consistency:** test whether transformations around context loops return a compatible interpretation.
**2050. Higher-order overlap checks:** detect inconsistencies on triple or larger intersections that pairwise checks miss.
**2051. Minimal obstruction witness:** return the smallest set of regions and constraints sufficient to prove that gluing fails.
**2052. Local versus global conflict:** distinguish a repairable local mismatch from an obstruction involving the whole cover.
**2053. Obstruction persistence:** retain resolved conflicts so later context changes can reveal whether the repair still holds.
**2054. Uncertain gluing:** define compatibility under explicit uncertainty bounds without forcing uncertain sections into exact agreement.
**2055. Local repair search:** find the smallest local section changes that restore global consistency.
**2056. Obstruction-scoped abstention:** answer only within compatible regions when a global interpretation cannot be justified.

### PA. Simplicial and higher-order relational representations

**2057. Simplicial relations:** represent a supported relation among several entities as a higher-order simplex, not merely independent pairwise edges.
**2058. Faces as subrelations:** retain constituent lower-dimensional relations of each higher-order relation.
**2059. Simplicial closure:** enforce face closure when the chosen semantics require every face of a simplex to exist.
**2060. Nerve of a cover:** encode which context regions overlap and which higher-order intersections exist.
**2061. Clique versus simplex:** distinguish a clique inferred from pairwise edges from a directly supported joint relation.
**2062. Hypergraph preservation:** preserve multi-entity relation identity when translating between hypergraphs and simplicial structures.
**2063. Boundary operator:** define boundaries algebraically and verify the boundary-of-boundary identity.
**2064. Chains:** represent formal combinations of relational structures with declared coefficients and addition.
**2065. Cycles and holes:** distinguish a topological cycle from arbitrary missing edges or disconnected regions.
**2066. Higher-dimensional connectivity:** represent connectivity mediated by higher-dimensional simplices, not only graph paths.

### PB. Persistent homology and multiscale structure

**2067. Filtration:** represent a nested sequence of relational structures across a declared scale parameter.
**2068. Feature birth and death:** record the scales where a structural feature appears and disappears.
**2069. Persistence intervals:** represent each feature by its lifetime across the filtration.
**2070. Persistence diagrams:** preserve birth-death pairs rather than reducing all structure to one count.
**2071. Barcode representation:** retain multiple simultaneous feature lifetimes in an inspectable form.
**2072. Feature lineage:** track features as they continue, merge, or split across scales.
**2073. Zigzag persistence:** handle structures that both gain and lose relations as context changes.
**2074. Extended persistence:** include boundary and complementary structure when ordinary filtrations omit relevant features.
**2075. Persistence threshold policy:** make feature-selection thresholds task-dependent and preserve borderline cases as unresolved.
**2076. Stability under perturbation:** test whether bounded input changes produce bounded changes in the reported persistence structure.

### PC. Mapper, Reeb graphs, and topological abstraction

**2077. Reeb graph:** summarize connected components of level sets of a selected semantic or structural function.
**2078. Mapper abstraction:** construct overlapping local clusters over a cover and preserve their nerve as a summary.
**2079. Cover sensitivity:** record how cover resolution and overlap affect the topological summary.
**2080. Filter-function choice:** select summary functions tied to the reasoning question rather than arbitrary scalar projections.
**2081. Overlapping membership:** allow one region or item to belong to several local clusters when the structure supports it.
**2082. Branch preservation:** retain branching and merging patterns rather than flattening them into a linear ordering.
**2083. Multivariate filters:** use multiple filter coordinates when a single scalar view erases important distinctions.
**2084. Resolution metadata:** attach abstraction resolution and distinguish stable structure from cover-dependent artifacts.
**2085. Nerve verification:** validate the overlap and nerve construction before treating the Mapper graph as a faithful summary.
**2086. Uncertain Reeb structure:** preserve alternative branch structures when uncertain function values change level-set connectivity.

### PD. Discrete Morse reduction and certified simplification

**2087. Discrete gradient matching:** identify candidate cell pairs for simplification through an explicit matching.
**2088. Critical cells:** preserve cells that remain after valid cancellations as the reduced structural core.
**2089. Morse complex:** construct a reduced complex connected to the original through a declared equivalence.
**2090. Acyclicity verification:** reject gradient matchings that introduce forbidden cycles.
**2091. Cancellation certificates:** retain evidence that each reduction preserves the selected invariants.
**2092. Critical-point roles:** interpret critical structures through their effects on topology, not merely their scalar values.
**2093. Alternative reduction paths:** compare different valid matchings and identify which critical structures are invariant.
**2094. Representation reduction versus fact deletion:** distinguish simplifying a structure from discarding the underlying evidence.
**2095. Global impact analysis:** inspect whether a local cancellation changes global connectivity or feature correspondence.
**2096. Reversible reduction records:** retain enough information to reconstruct or audit the original complex.

### PE. Distributed perspectives and sheaf consistency

**2097. Graph-indexed local state:** attach local data to regions or agents and compatibility maps to shared interfaces.
**2098. Overlap message checks:** verify that agents agree on shared entities and variables before merging their views.
**2099. Global-section existence:** determine whether local agent states admit a single compatible global assignment.
**2100. Scoped disagreement:** distinguish differences over disjoint scopes from genuine contradictions on shared scopes.
**2101. Locally valid, globally impossible views:** detect cases where every agent is locally consistent but no global state satisfies all constraints.
**2102. Minimal overlap repair:** identify the smallest shared assignments that must change to restore compatibility.
**2103. Perspective sheaves:** represent each perspective as a local section with explicit restrictions to common domains.
**2104. Scope-preserving evidence fusion:** combine only compatible evidence and retain the domain of validity.
**2105. Distributed uncertainty sections:** preserve uncertainty locally and define conditions for combining it globally.
**2106. Global completion status:** report covered, uncovered, compatible, and obstructed regions separately.

### PF. Topological invariants and representational verification

**2107. Betti signatures:** compare component, cycle, and higher-hole counts as coarse structural descriptors.
**2108. Euler characteristic checks:** use Euler characteristic as a limited structural sanity check when its assumptions apply.
**2109. Homology versus homotopy:** do not infer full structural equivalence from matching homology alone.
**2110. Coefficient choice:** test whether the coefficient field changes detected topological features.
**2111. Relative homology:** represent the relation between an interior structure and a designated boundary.
**2112. Persistent cohomology:** retain cohomological structure when functions and algebraic pairings matter.
**2113. Cup products:** inspect interactions between cohomology classes that individual ranks cannot reveal.
**2114. Fundamental-group sensitivity:** use loop structure when non-commutative path distinctions matter.
**2115. Invariant-preserving translation:** specify which topological invariants a representation bridge must preserve.
**2116. Invariant insufficiency warnings:** state what a selected invariant establishes and which distinctions it cannot detect.

### PG. Uncertain topology and robust structural claims

**2117. Uncertain complexes:** represent several admissible relational complexes rather than forcing every relation to be present or absent.
**2118. Interval-valued filtration:** preserve uncertain relation strengths as intervals rather than point estimates.
**2119. Bounded feature lifetimes:** calculate bounds on birth and death scales under uncertain filtration values.
**2120. Adversarial perturbation:** search for the smallest allowed change that destroys a claimed structural feature.
**2121. Persistence versus truth:** treat long persistence as structural stability evidence, not proof of semantic correctness.
**2122. Ambiguous feature correspondence:** retain multiple valid matches when features across representations cannot be uniquely paired.
**2123. Uncertain nerve:** represent uncertain region intersections and test whether the nerve changes under plausible assignments.
**2124. Gluing stability:** measure which context perturbations preserve global compatibility and which create obstructions.
**2125. Topological uncertainty propagation:** carry uncertainty through cover construction, filtration, and feature matching.
**2126. Structural abstention:** withhold global claims when plausible complexes support incompatible interpretations.

### PH. Local-to-global computation and semantic interfaces

**2127. Section-valued query results:** return answers as scoped sections when a query spans regions with different validity.
**2128. Restriction-aware retrieval:** retrieve a fact together with the maps needed to interpret it in a narrower context.
**2129. Overlap-first reasoning:** inspect shared context before attempting to unify local conclusions.
**2130. Gluing certificates:** attach a checkable witness showing that local sections agree and form the reported global result.
**2131. Partial global models:** allow a global interpretation over only the subset of regions where gluing succeeds.
**2132. Context-cover refinement:** split a problematic region into smaller scopes when finer local distinctions may resolve an obstruction.
**2133. Cover coarsening:** merge regions only when their sections and overlap behavior support the coarser representation.
**2134. Section update propagation:** propagate a local change only through restriction and overlap dependencies that it can affect.
**2135. Local explanation views:** generate explanations from the section relevant to the requested scope without claiming unrelated regions are covered.
**2136. Cross-cover comparison:** compare two different context covers through common refinements rather than comparing labels directly.

### PI. Topological feature semantics and controlled interpretation

**2137. Feature-to-concept hypotheses:** treat a persistent structural feature as a candidate concept cue requiring independent semantic validation.
**2138. Structural provenance:** link each detected feature to the relations, regions, and thresholds that produced it.
**2139. Feature stability profiles:** report how a feature behaves across several filtrations instead of relying on one scale parameter.
**2140. Semantic counterexamples:** search for examples where a stable topological feature corresponds to different meanings.
**2141. Feature merge ambiguity:** distinguish a genuine merge of represented regions from a summary artifact caused by cover choice.
**2142. Feature split ambiguity:** determine whether a split reflects a meaningful distinction or a change in resolution.
**2143. Topological analogy:** compare relational structures through invariant patterns while retaining the limits of the analogy.
**2144. Invariant-guided retrieval:** use stable structural signatures to find candidate related knowledge, then verify source-level relations.
**2145. Structural novelty detection:** flag newly appearing topological patterns without automatically treating novelty as importance or truth.
**2146. Semantic validation gate:** require independent evidence before converting a topological descriptor into a factual concept claim.

### PJ. Alternative architecture plans for OneBrain

1. **Sheaf-indexed knowledge engine:** store scoped facts as local sections and create global interpretations only after overlap compatibility checks.
2. **Obstruction-aware reasoner:** produce minimal witnesses explaining why local views cannot be reconciled globally.
3. **Simplicial relational memory:** represent directly supported higher-order relations and preserve their constituent faces.
4. **Persistent-structure analyzer:** track structural features across filtrations and report their scale lifetimes without equating persistence with truth.
5. **Mapper abstraction engine:** build overlapping local summaries and preserve their nerve and provenance.
6. **Discrete-Morse simplifier:** reduce structures through certified cancellations with reversible records.
7. **Distributed sheaf consensus engine:** check for a compatible global section rather than relying on majority vote.
8. **Cohomological conflict diagnostician:** analyze overlap patterns and cocycle failures to localize global inconsistency.
9. **Robust topological inference engine:** evaluate families of plausible structures and report features stable across perturbations.
10. **Invariant-checked representation bridge:** translate structures while checking declared topological invariants and documenting lost distinctions.
11. **Uncertainty-aware filtration engine:** propagate interval-valued relation strengths into bounded persistence results.
12. **Multi-scale relational cognition engine:** combine higher-order relations, topological summaries, and source-linked structural features.

### PK. Tests for the alternative flags

1. **Restriction identity:** restricting a section to its own domain leaves it unchanged.
2. **Restriction composition:** nested restrictions agree with direct restriction to the final domain.
3. **Gluing success:** compatible local sections produce a global section with the required restrictions.
4. **Gluing obstruction:** incompatible local sections produce a localized obstruction rather than an averaged answer.
5. **Higher-overlap conflict:** triple-overlap inconsistency is detected even when every pair agrees.
6. **Scope preservation:** evidence valid in one region cannot silently support a universal claim.
7. **Nerve construction:** known pairwise and triple intersections produce the expected simplices.
8. **Clique/simplex distinction:** pairwise edges alone do not create an unsupported higher-order relation.
9. **Boundary identity:** applying the boundary operator twice yields zero under the declared chain semantics.
10. **Persistence intervals:** a finite filtration with known feature lifetimes produces the expected intervals.
11. **Zigzag updates:** feature identity is tracked through both additions and removals.
12. **Perturbation stability:** bounded filtration changes respect the declared stability bound.
13. **Mapper sensitivity:** varying cover resolution identifies stable features and cover-dependent artifacts.
14. **Morse acyclicity:** cyclic gradient matchings are rejected.
15. **Reduction reconstruction:** stored cancellation data reconstructs the original finite complex.
16. **Global-section existence:** locally consistent agent views are correctly classified as globally compatible or obstructed.
17. **Minimal obstruction:** redundant conflict evidence is reduced to a sufficient obstruction witness.
18. **Homology limitation:** structures with matching Betti numbers but different topology are not declared fully equivalent.
19. **Uncertain-complex classification:** features are classified as present in all, some, or none of the admissible complexes.
20. **Structural abstention:** incompatible plausible global interpretations cause abstention rather than unsupported selection.

### PL. Unknowns and research decisions

- Which knowledge domains genuinely have local-to-global structure, and how should their context covers be chosen?
- Can sheaf compatibility distinguish contradictions from harmless differences in scope or perspective?
- What obstruction representation best explains why locally valid views cannot form one global interpretation?
- How can sheaf-like completion avoid inventing values in uncovered regions?
- Which multi-entity relations require simplicial structure rather than ordinary hypergraphs?
- How should filtration scales be selected so persistence measures meaningful structure rather than arbitrary thresholds?
- What independent evidence is needed before a persistent feature can be interpreted as a semantic concept?
- Can Mapper and Reeb summaries preserve enough provenance to trace branches back to source relations?
- How should topological simplification interact with mutable knowledge without deleting underlying evidence?
- Can cohomological obstructions produce explanations that are actionable as well as mathematically precise?
- How should uncertainty over both relations and context covers be represented?
- Which combinations of local consistency, persistent topology, and logical verification provide useful guarantees without unnecessary complexity?

These 120 comparisons, twelve alternative architecture plans, twenty tests, and twelve research questions are proposals for investigation. They do not claim implementation, empirical superiority, or final selection.

## 1BE. Fifty-second deep-ML pass: local-rule computation, cellular dynamics, stigmergic coordination, and morphogenetic representations

This pass examines another family of alternatives for OneBrain: computation that emerges from many simple local state transitions rather than from one centralized sequence of operations. It compares cellular automata, lattice-based state propagation, excitable media, indirect coordination through shared traces, and morphogenetic organization. These are inference-architecture proposals: the question is whether local interactions can represent, transform, and coordinate meaning in useful ways. They are not claims that biological metaphors automatically create intelligence.

### PM. Cellular automata as an inference substrate

**2147. Local transition rules:** replace a globally orchestrated update with explicit rules that transform each local state using a defined neighborhood.
**2148. Neighborhood semantics:** make the information visible to a local update explicit instead of allowing unrestricted access to the entire model state.
**2149. State alphabets:** define a finite or structured set of local states with distinct semantic roles, rather than treating every state as an undifferentiated activation.
**2150. Multi-state cells:** allow a cell to represent several categorical and quantitative attributes in one structured state.
**2151. Synchronous update:** compare a globally synchronized transition step with architectures whose components update independently.
**2152. Asynchronous update:** allow local state changes at different times while testing whether update order changes the final interpretation.
**2153. Update-order invariance:** identify conditions under which different valid local update orders converge to the same result.
**2154. Boundary conditions:** make edge behavior explicit so missing neighbors are not silently treated as ordinary zero-valued inputs.
**2155. Rule composition:** compose small local transition rules into larger reasoning procedures while retaining their input and output contracts.
**2156. Local-rule provenance:** record which local rule and neighborhood state caused each change in the global interpretation.

### PN. Cellular patterns and computational expressivity

**2157. Pattern-based state encoding:** represent a concept through a spatial pattern distributed across cells rather than one designated cell or vector.
**2158. Glider-like information carriers:** test whether stable moving patterns can carry structured information between regions.
**2159. Collision-based operations:** investigate whether interactions between moving patterns can implement reusable inference operations.
**2160. Localized computational motifs:** define repeatable cell configurations that perform recognizable transformations.
**2161. Pattern identity under translation:** recognize the same computational motif when it appears in a different region of the lattice.
**2162. Pattern composition:** combine local motifs into larger computations while preserving their interfaces.
**2163. Rule universality versus practical usefulness:** distinguish theoretical computational universality from the ability to solve the intended reasoning tasks clearly and efficiently.
**2164. State-space partitioning:** separate independent local computations while preserving explicit boundaries where information can pass.
**2165. Pattern interference:** test when overlapping patterns combine, cancel, or corrupt one another under the selected local rules.
**2166. Stable pattern decoding:** decode a distributed pattern into a semantic result with a verifiable mapping back to its contributing cells.

### PO. Lattice fields and distributed state propagation

**2167. Lattice-valued concepts:** represent a concept as a field over a discrete space, allowing local structure and neighborhood relations to carry meaning.
**2168. Field update operators:** define local operators that change field values while preserving declared invariants.
**2169. Diffusion-like propagation:** allow relevance or activation to spread locally, with explicit limits preventing every concept from becoming globally connected in practice.
**2170. Anisotropic propagation:** make propagation direction-dependent when the represented relation has a meaningful orientation.
**2171. Reaction-diffusion computation:** combine local transformation and propagation to test whether stable spatial patterns can represent useful semantic distinctions.
**2172. Conservation-aware field updates:** preserve selected quantities during propagation and distinguish conserved values from intentionally created or removed information.
**2173. Source and sink semantics:** represent where information enters, accumulates, or is consumed instead of hiding those changes inside a global update.
**2174. Field boundaries and leakage:** test whether information crosses a region boundary only through permitted interfaces.
**2175. Multi-field coupling:** let distinct semantic fields interact through explicit coupling functions rather than merging them into one scalar state.
**2176. Field-to-symbol decoding:** convert a field pattern into symbolic claims only when a defined decoder and evidence threshold support that interpretation.

### PP. Excitable media and event propagation

**2177. Excitable-state representation:** give local units resting, activated, and recovery states so an event can propagate without permanent activation.
**2178. Refractory periods:** prevent immediate repeated activation and test whether this reduces runaway propagation or duplicate reasoning.
**2179. Traveling activation fronts:** represent a spreading event as a moving boundary through a state field.
**2180. Wavefront collision:** use collision locations as candidate indicators of competing signals or interacting constraints.
**2181. Local inhibition:** allow nearby states to suppress an activation when explicit incompatibility conditions are met.
**2182. Excitation-inhibition balance:** separate evidence that proposes a candidate from constraints that reject or limit it.
**2183. Threshold-triggered transitions:** define explicit conditions for a local state to become active, uncertain, or inactive.
**2184. Event propagation provenance:** retain the causal chain of local transitions that produced a distant activation.
**2185. Propagation containment:** limit activation to a declared region or relation path so one event cannot contaminate unrelated contexts.
**2186. Recovery-state semantics:** distinguish a unit that has processed an event from one that has never received it.

### PQ. Indirect coordination and stigmergic memory

**2187. Shared-trace coordination:** let reasoning components coordinate by reading and modifying persistent traces in a shared workspace rather than exchanging every decision directly.
**2188. Trace deposition:** record a local contribution in a form that later components can inspect without assuming they share the original agent's private state.
**2189. Trace decay:** give temporary coordination traces explicit lifetimes so obsolete signals do not dominate future reasoning.
**2190. Trace reinforcement:** strengthen a trace when independently verified outcomes support it, while preventing repeated copies of one source from counting as independent confirmation.
**2191. Trace evaporation:** reduce the influence of traces that are no longer relevant or whose supporting conditions have expired.
**2192. Trace competition:** allow incompatible candidate paths to leave distinguishable traces rather than merging them into one ambiguous mark.
**2193. Stigmergic routing:** let components select promising next regions by inspecting the structure of previous traces.
**2194. Indirect task allocation:** allow work to emerge from unmet trace patterns, while keeping ownership and completion status explicit.
**2195. Trace provenance:** attach origin, context, and evidence links to every shared trace.
**2196. Trace poisoning resistance:** prevent an unverified or adversarial trace from acquiring authority merely through repeated propagation.

### PR. Collective search and decentralized problem solving

**2197. Independent local explorers:** let multiple inference processes explore different parts of a problem while sharing only validated discoveries.
**2198. Search-trail branching:** represent competing search directions as separate trails with explicit parentage and termination conditions.
**2199. Trail convergence:** identify when independently explored paths reach an equivalent state and can share downstream work.
**2200. Trail divergence:** preserve distinct paths when they share an initial state but rely on different assumptions or evidence.
**2201. Collective candidate ranking:** aggregate candidate quality using source independence, verification, and task relevance rather than raw trail frequency.
**2202. Role emergence constraints:** allow specialized behavior to arise from local task conditions but require an explicit capability contract before assigning responsibility.
**2203. Distributed dead-end detection:** identify regions where no useful continuation exists without assuming every local explorer has complete global knowledge.
**2204. Search coverage maps:** represent which regions have been explored, which remain unexplored, and which were rejected with reasons.
**2205. Local exploration budgets:** allocate bounded effort to each region and permit reassignment when evidence changes task priority.
**2206. Collective stopping conditions:** stop when declared coverage and verification conditions are met, not merely when activity becomes quiet.

### PS. Morphogenesis and self-organizing representations

**2207. Morphogen-like semantic gradients:** use graded local signals to establish positional or relational roles within a structured representation.
**2208. Positional identity from relations:** derive a unit's role from its relations to surrounding units rather than assigning every role as a fixed global label.
**2209. Differentiation rules:** let initially similar units specialize according to local input, neighborhood, and task constraints.
**2210. Pattern stabilization:** define when a self-organized arrangement is stable enough to be used as an inference representation.
**2211. Boundary formation:** allow local rules to form explicit regions with distinct representational responsibilities.
**2212. Region identity:** maintain a region's identity across local changes when its defining relational invariants remain intact.
**2213. Region splitting:** split a representation when one region begins to contain incompatible functional or semantic roles.
**2214. Region merging:** merge regions only when their behavior and interfaces are compatible under explicit tests.
**2215. Growth without semantic drift:** expand a representation while preserving the meaning and provenance of established regions.
**2216. Morphogenetic rollback:** reverse a structural change when it damages validated behavior or violates a preserved invariant.

### PT. Developmental computation and structural adaptation at inference time

**2217. On-demand local unit creation:** create a new representational unit when existing local structures cannot express a required distinction.
**2218. Unit retirement with archival identity:** deactivate a unit without erasing its historical contributions or references.
**2219. Structural differentiation triggers:** require evidence of a persistent unresolved distinction before creating a specialized region.
**2220. Growth budgets:** bound structural expansion and report which unresolved tasks were deferred because the budget was reached.
**2221. Local repair before global reorganization:** attempt a scoped structural change before rebuilding an entire representation.
**2222. Developmental lineage:** record the parent structure and reason for each newly differentiated region.
**2223. Structural compatibility checks:** verify that new regions preserve the interfaces expected by existing reasoning components.
**2224. Specialization reversibility:** permit a specialized region to merge back when the distinction no longer improves task behavior.
**2225. Stable developmental states:** identify when further local differentiation no longer improves declared reasoning objectives.
**2226. Structural adaptation audit:** retain before-and-after behavior, evidence, and rollback information for every inference-time structural change.

### PU. Local-rule logic and conflict resolution

**2227. Local constraint propagation:** enforce a constraint near the variables it governs rather than requiring every update to consult one global solver.
**2228. Constraint-message semantics:** define exactly what a local message asserts, what it assumes, and which variables it can change.
**2229. Contradiction containment:** prevent a local contradiction from spreading beyond the variables and contexts it actually constrains.
**2230. Competing local rules:** preserve rule conflicts as explicit alternatives when neither rule has sufficient authority to override the other.
**2231. Priority by evidence:** resolve a conflict only when evidence quality, scope, and authority justify the priority.
**2232. Fixed-point detection:** identify when repeated local updates reach a stable state under the declared transition relation.
**2233. Oscillation detection:** distinguish a stable fixed point from a repeating cycle of local updates.
**2234. Cycle interpretation:** treat an oscillation as a diagnostic signal about incompatible rules or unstable update ordering, not as a valid settled answer by default.
**2235. Local consistency certificates:** attach a checkable certificate showing that a region satisfies its local constraints.
**2236. Global consistency boundary:** do not infer global consistency merely because every checked local region appears consistent.

### PV. Hybrid local dynamics and explicit symbolic interfaces

**2237. Local dynamics with symbolic labels:** combine distributed state transitions with explicit concept and relation labels so patterns remain interpretable.
**2238. Symbol-to-field projection:** map a symbolic fact into a localized field pattern using a declared encoding.
**2239. Field-to-symbol verification:** require a decoder and source trace before converting a distributed state into a factual statement.
**2240. Symbolic override boundaries:** define when a verified symbolic constraint can block a local dynamic update.
**2241. Dynamic proposal, symbolic verification:** let local fields propose candidates while explicit relational checks decide whether they are supported.
**2242. Multi-resolution local computation:** run local rules at several neighborhood scales and compare the resulting structures.
**2243. Cross-scale message translation:** define how a coarse region communicates with its finer constituent regions without losing scope.
**2244. Local rule versioning:** attach a version and semantics to each transition rule so an update cannot silently change earlier interpretations.
**2245. Mixed discrete-continuous state:** combine categorical local modes with continuous values while defining valid transitions between them.
**2246. Interpretable dynamic traces:** translate a chain of local updates into a compact explanation that links each change to its triggering conditions.

### PW. Failure modes and safeguards for decentralized inference

**2247. Runaway activation detection:** identify propagation that grows without adding new supported information.
**2248. Dead-region detection:** identify regions that cannot receive relevant information under the current neighborhood and routing rules.
**2249. Stale-trace isolation:** prevent expired coordination traces from being treated as current evidence.
**2250. Duplicate-evidence control:** ensure many copies of one originating observation do not become artificial consensus.
**2251. Update-order sensitivity audit:** rerun selected cases under different legal schedules and report divergent outcomes.
**2252. Boundary leakage test:** verify that information cannot cross a declared region boundary without an authorized interface.
**2253. Oscillation containment:** detect repeated state cycles and preserve the triggering rule set for diagnosis.
**2254. Local false-positive containment:** prevent one mistaken activation from becoming a global claim without independent checks.
**2255. Recovery from partial activity:** continue with unaffected regions when one local process is stuck, while marking missing coverage.
**2256. Safe settling criterion:** require stable state, satisfied constraints, and sufficient evidence before treating a distributed computation as complete.

### PX. Alternative architecture plans for OneBrain

1. **Cellular inference mesh:** represent local concepts and operations as structured cells whose neighborhood rules perform bounded inference steps.
2. **Pattern-computation engine:** encode reusable operations as stable distributed motifs and verify their composition and decoding.
3. **Lattice-field reasoner:** propagate relevance and candidate meaning through coupled local fields with explicit boundaries and conservation rules.
4. **Excitable event processor:** represent candidate activation, inhibition, refractory recovery, and event provenance as local state transitions.
5. **Stigmergic workspace:** coordinate independent reasoning processes through source-linked shared traces with explicit decay, reinforcement, and poisoning safeguards.
6. **Collective search architecture:** explore alternative reasoning paths independently and merge only verified equivalent states.
7. **Morphogenetic concept map:** allow relational roles and region boundaries to differentiate through local constraints while preserving lineage and rollback.
8. **Developmental inference structure:** create, specialize, merge, and retire local representational units only when task evidence justifies structural change.
9. **Local-constraint network:** enforce scoped constraints near the variables they govern and produce local consistency certificates.
10. **Hybrid field-symbol engine:** use dynamic fields for candidate generation and explicit symbolic interfaces for verification and explanation.
11. **Multi-scale cellular reasoner:** combine fine local updates with coarse region summaries through scope-preserving translation.
12. **Fault-contained decentralized model:** detect runaway propagation, oscillation, stale traces, and local failures without corrupting unaffected regions.

### PY. Tests for the alternative flags

1. **Neighborhood isolation:** change a distant cell and verify that a local update changes only when an allowed information path connects the two regions.
2. **Schedule invariance:** execute independent local updates in different legal orders and compare the resulting states.
3. **Boundary semantics:** verify that edge cells follow the declared boundary rule rather than silently receiving ordinary zero inputs.
4. **Pattern identity:** translate a known motif to another lattice position and verify that its identity is preserved.
5. **Pattern collision:** combine two computational motifs and verify the documented output or detect unsupported interference.
6. **Field conservation:** run a propagation-only update and verify every declared conserved quantity.
7. **Field leakage:** attempt to propagate across a blocked region boundary and verify that the operation is rejected.
8. **Excitable recovery:** activate a unit, test its refractory interval, and verify that it returns to the correct resting state.
9. **Propagation provenance:** trace a distant activation back through every local transition that caused it.
10. **Trace decay:** allow a coordination trace to expire and verify that it no longer controls routing or ranking.
11. **Duplicate-source consensus:** copy one source trace many times and verify that it still counts as one originating evidence source.
12. **Trace poisoning:** inject an unverified high-frequency trace and verify that repetition alone cannot make it authoritative.
13. **Collective convergence:** let independent explorers reach equivalent states and verify that downstream work can be shared safely.
14. **Search coverage:** compare explored, unexplored, and rejected regions against a known finite search space.
15. **Morphogenetic differentiation:** provide persistent conflicting roles and verify that specialization occurs only when the trigger conditions are met.
16. **Region merge safety:** merge two regions and verify that their interfaces, invariants, and task behavior remain compatible.
17. **Growth rollback:** introduce a new local unit that damages a validated result and verify restoration of the prior representation.
18. **Oscillation detection:** construct alternating local rules and verify that the system reports a cycle rather than claiming convergence.
19. **Local/global consistency:** make every checked neighborhood locally consistent while the global system remains incompatible and verify that no global certificate is issued.
20. **Safe settling:** stop local activity while constraints remain unsatisfied and verify that the system does not report a completed inference.

### PZ. Unknowns and research decisions

- Which reasoning tasks can be represented naturally by local transition rules, and which require explicit global operations?
- What neighborhood structure preserves the information needed for inference without allowing uncontrolled global coupling?
- Can pattern-based computation produce representations that are both expressive and reliably decodable?
- Which quantities should be conserved during field propagation, and which should change as new evidence arrives?
- Can excitable-state dynamics distinguish a new piece of evidence from repeated activation caused by the same source?
- How should shared traces decay when their relevance changes but their historical value remains?
- What guarantees prevent stigmergic coordination from becoming a popularity contest or a trace-poisoning vulnerability?
- Can self-organized specialization create useful representations without uncontrolled growth or semantic drift?
- Which structural changes should be reversible, and what minimum history is needed to reconstruct the previous state?
- Under what conditions do asynchronous local updates converge to a stable and meaningful interpretation?
- How can a system distinguish a useful oscillation that explores alternatives from an unstable cycle that prevents a decision?
- What combination of local dynamics, explicit symbolic verification, and source provenance provides the best balance of flexibility and reliability?

These 120 comparisons, twelve alternative architecture plans, twenty tests, and twelve research questions are proposals for investigation. They do not claim implementation, empirical superiority, or final selection.

## 1BF. Fifty-third deep-ML pass: kernelized representations, implicit feature spaces, and function-space inference

This pass investigates models that reason through similarity functions and operations over spaces of functions, rather than requiring every concept to be stored as an explicit finite feature vector. The central question is whether OneBrain can use implicit representations to compare, compose, transform, and verify meanings while retaining interpretable interfaces. This is about inference architecture and representation semantics, not training procedures.

### QA. Kernel functions as representational primitives

**2257. Similarity as an operator:** represent a comparison between two inputs through a defined function whose behavior is part of the model's semantics.
**2258. Positive-definite similarity:** require a similarity function to satisfy the mathematical conditions needed for a valid inner-product interpretation when that interpretation is used.
**2259. Kernel-induced geometry:** let the chosen comparison function define the geometry in which concepts are considered near or far.
**2260. Multiple semantic kernels:** maintain separate comparison functions for identity, function, context, cause, and other relation types instead of collapsing them into one similarity score.
**2261. Context-conditioned kernels:** change the comparison function according to an explicitly represented context while retaining the context used for each result.
**2262. Asymmetric relation handling:** distinguish symmetric similarity from directed relations such as causes, enables, precedes, or refers-to.
**2263. Kernel composition:** combine comparison functions through declared sum, product, or other valid composition operations, preserving the meaning of each component.
**2264. Kernel normalization:** distinguish raw similarity magnitude from normalized similarity and document what information normalization removes.
**2265. Similarity calibration:** map a kernel score to a task-specific interpretation only after validating what the score means for that task.
**2266. Kernel semantics registry:** store each comparison function's domain, assumptions, invariants, and intended interpretation so scores from incompatible kernels are not compared blindly.

### QB. Implicit feature spaces and concept representation

**2267. Implicit feature representation:** represent a concept through its comparisons with other objects without explicitly constructing every feature coordinate.
**2268. Feature-space identity:** distinguish two objects that share a current similarity profile but differ under a comparison not yet included in the representation.
**2269. Kernel sections as concept probes:** use the comparison of an input against a selected reference object as a measurable semantic probe.
**2270. Reference-set dependence:** record which reference objects define an implicit representation and detect when changing that set changes conclusions.
**2271. Reference-set expansion:** add a new reference object when it reveals a distinction that the existing probes cannot express.
**2272. Reference-set minimization:** remove redundant probes only when task-relevant distinctions and reconstruction guarantees remain intact.
**2273. Implicit coordinate interpretation:** avoid treating a kernel score as a literal feature value unless a valid interpretation has been established.
**2274. Feature-space equivalence:** identify when two different explicit or implicit encodings preserve the same relevant pairwise relations.
**2275. Nonlinear concept separation:** use a nonlinear comparison geometry to distinguish concepts that overlap under a simpler representation.
**2276. Preimage ambiguity:** report when a point in an implicit feature space does not map uniquely to an understandable input-space object.

### QC. Kernel mean embeddings and distributions

**2277. Distribution-as-embedding:** represent a set or probability distribution by its expected comparison against reference functions.
**2278. Set-level semantic comparison:** compare groups of examples or evidence collections without reducing them to one arbitrary representative.
**2279. Characteristic-kernel distinction:** determine whether the selected comparison function can distinguish all distributions in the relevant class.
**2280. Distribution identity limits:** state when two distinct distributions may share the same embedding under the selected kernel.
**2281. Evidence-collection embeddings:** summarize a body of evidence as a distributional object while retaining links to the individual sources.
**2282. Mixture decomposition:** represent a distribution as weighted semantic components and test whether those components can be recovered.
**2283. Conditional distribution embeddings:** represent how an outcome distribution changes under a condition, query, or context.
**2284. Distribution shift detection:** compare current evidence distributions with previously observed ones without assuming every difference means a factual contradiction.
**2285. Embedding uncertainty:** distinguish uncertainty in the underlying distribution from uncertainty caused by a limited or biased sample.
**2286. Distribution witness explanations:** identify comparison functions that most strongly distinguish two evidence collections.

### QD. Maximum mean discrepancy and witness-based comparison

**2287. Distribution discrepancy:** use a function-space distance to compare evidence distributions rather than comparing only their averages or individual samples.
**2288. Witness-function explanation:** expose which regions or properties of the represented space contribute most to a distributional difference.
**2289. Local discrepancy maps:** locate where two evidence collections differ instead of reporting only one global discrepancy value.
**2290. Task-weighted discrepancy:** weight differences according to the current reasoning task while preserving the unweighted comparison for audit.
**2291. Conditional discrepancy:** compare distributions within matched contexts so unrelated context mixtures do not create misleading differences.
**2292. Subgroup discrepancy:** inspect whether a global match hides important disagreement in a particular subgroup or region.
**2293. Discrepancy decomposition:** separate differences caused by location, spread, multimodality, or other supported distributional properties.
**2294. Discrepancy thresholds:** define decision thresholds using task consequences and validation rather than treating every nonzero distance as meaningful.
**2295. Discrepancy provenance:** trace each detected difference to the evidence samples and comparison functions that produced it.
**2296. Contradiction versus shift:** distinguish evidence that conflicts about the same claim from evidence drawn from a genuinely different population or context.

### QE. Conditional embeddings and relational inference

**2297. Conditional operator representation:** represent a relationship between an input condition and an expected output distribution as an operator in a function space.
**2298. Context-to-outcome mapping:** compare alternative outcome mappings under different contexts without flattening context into an unexamined feature.
**2299. Relational conditional embeddings:** encode directed relations through conditional operators rather than symmetric similarity alone.
**2300. Multi-step conditional composition:** compose conditional mappings across successive relations and preserve the assumptions at each step.
**2301. Conditional independence probes:** test whether an additional variable changes the represented conditional relationship.
**2302. Intervention distinction:** distinguish observational conditioning from an intervention that changes the causal system.
**2303. Operator uncertainty:** represent uncertainty about the conditional mapping separately from uncertainty about a particular outcome.
**2304. Conditional support limits:** detect when a query asks about a condition outside the evidence support of the represented mapping.
**2305. Counterfactual operator comparison:** compare alternative conditional mappings while making explicit which background assumptions are held fixed.
**2306. Relational explanation:** translate an operator-based result into a trace of input condition, transformation, and supported output.

### QF. Operator-valued kernels and structured outputs

**2307. Structured-output kernels:** compare outputs that are graphs, sequences, distributions, programs, or typed records rather than plain scalar labels.
**2308. Operator-valued similarity:** let a comparison return a structured transformation or matrix-valued relation when scalar similarity discards necessary information.
**2309. Typed output spaces:** preserve output type and valid-operation constraints during kernelized inference.
**2310. Graph-valued comparison:** compare structured relational objects while accounting for node roles, edge directions, and graph-level context.
**2311. Sequence-valued comparison:** compare ordered outputs with explicit treatment of alignment, order, and repeated elements.
**2312. Set-valued output comparison:** compare outputs where order is irrelevant but membership and multiplicity may matter.
**2313. Function-valued output comparison:** compare candidate functions by their behavior over declared input regions.
**2314. Program-behavior kernels:** compare programs by observable behavior under specified conditions instead of source-text resemblance alone.
**2315. Structured uncertainty:** retain uncertainty over individual output components rather than compressing a structured result into one confidence score.
**2316. Output-structure preservation:** verify that a kernelized transformation has not silently changed required output invariants.

### QG. Compositional kernels and relational algebra

**2317. Component-wise semantic kernels:** assign comparison functions to parts of a compound object and compose them according to the object's structure.
**2318. Role-sensitive composition:** distinguish the same component when it occupies different semantic roles.
**2319. Binding-aware comparison:** prevent two expressions from appearing equivalent merely because their variable names or surface forms resemble one another.
**2320. Order-aware composition:** preserve order for sequences and operations while allowing order-insensitive comparison for sets where appropriate.
**2321. Tree-structured kernels:** compare hierarchical expressions by recursively comparing corresponding branches and their relations.
**2322. Graph-structured kernels:** compare relational structures while handling cycles, shared substructures, and node identity explicitly.
**2323. Composition-depth effects:** detect when repeated composition makes scores too diffuse or causes unrelated structures to appear similar.
**2324. Component attribution:** report which substructures contribute to a compound similarity or discrepancy.
**2325. Algebraic compatibility:** check that the chosen kernel composition respects the algebraic properties assumed by downstream reasoning.
**2326. Compositional counterexamples:** preserve examples where two locally similar components produce globally different meanings because their composition differs.

### QH. Kernel geometry, manifolds, and semantic neighborhoods

**2327. Local geometry estimation:** infer local neighborhood structure from comparison functions without assuming one global Euclidean geometry.
**2328. Manifold-aware similarity:** distinguish proximity along a meaningful semantic manifold from straight-line proximity in an ambient representation.
**2329. Geodesic semantic comparison:** compare concepts through paths constrained to the represented manifold when direct distance is misleading.
**2330. Curvature-sensitive neighborhoods:** detect regions where local geometry changes and adjust neighborhood interpretation accordingly.
**2331. Disconnected semantic regions:** preserve separate components when no supported path connects their meanings.
**2332. Neighborhood overlap tests:** determine whether two local neighborhoods share meaningful structure or only incidental nearby points.
**2333. Density-aware similarity:** distinguish a close match in a crowded region from a close match in a sparse region.
**2334. Boundary ambiguity:** report when an input lies near multiple semantic regions and no unique neighborhood assignment is justified.
**2335. Geometry-preserving transformations:** allow representation changes only when declared distances, relations, or invariants remain preserved.
**2336. Geometry-to-symbol interface:** convert geometric neighborhood results into symbolic relations only under explicit interpretation rules.

### QI. Kernel selection, alignment, and disagreement

**2337. Task-specific kernel selection:** choose a comparison function according to the distinction the current task needs, not a universal similarity preference.
**2338. Kernel disagreement:** preserve cases where different valid comparison functions rank the same candidates differently.
**2339. Kernel selection explanation:** record why a particular comparison function was selected for a query.
**2340. Kernel alignment diagnostics:** measure whether a comparison function agrees with independently specified semantic distinctions.
**2341. Negative alignment cases:** retain examples where a kernel groups objects that the task requires to distinguish.
**2342. Adaptive kernel mixtures:** combine several comparison functions with explicit weights and preserve the contribution of each.
**2343. Context-dependent kernel mixtures:** change the mixture when task context changes, while recording the change and its rationale.
**2344. Kernel conflict arbitration:** resolve disagreement using task semantics and evidence rather than averaging incompatible scores automatically.
**2345. Kernel drift detection:** detect when a comparison function's behavior changes enough to invalidate earlier conclusions.
**2346. Kernel fallback behavior:** define a safe alternative when no available comparison function is valid for the input domain.

### QJ. Function-space inference and representer-style reasoning

**2347. Function-valued hypotheses:** represent candidate explanations as functions over possible inputs rather than isolated answers.
**2348. Query-point evaluation:** evaluate a candidate explanation at the specific conditions relevant to a question.
**2349. Function agreement regions:** identify where competing hypotheses make the same predictions and where their consequences differ.
**2350. Functional uncertainty:** represent uncertainty over the candidate function itself rather than only uncertainty at one queried point.
**2351. Sparse witness sets:** use a small set of strategically selected evaluations to distinguish candidate functions.
**2352. Adaptive witness selection:** choose the next evaluation where competing functions disagree most on a consequential question.
**2353. Out-of-domain warning:** detect when a function is being evaluated beyond the conditions supported by its representation.
**2354. Functional equivalence under scope:** treat two functions as equivalent only over a declared domain and tolerance.
**2355. Counterexample-guided function refinement:** use a verified counterexample to revise a candidate function while preserving earlier valid constraints.
**2356. Function explanation traces:** report the conditions and component operations responsible for a function's output.

### QK. Information-preserving interfaces and practical kernel reasoning

**2357. Kernel-to-symbolic handoff:** pass a similarity result to symbolic reasoning with its kernel identity, reference set, domain, and provenance.
**2358. Similarity-evidence separation:** keep a similarity score distinct from evidence that two claims are factually identical.
**2359. Reference-set versioning:** bind every result to the exact reference set used to calculate it.
**2360. Kernel-domain validation:** reject inputs outside the declared domain instead of returning plausible-looking scores.
**2361. Approximation disclosure:** label approximate kernel computations and expose the approximation method and known limitations.
**2362. Score comparability checks:** prohibit direct ranking across scores from incompatible kernels or differently normalized domains.
**2363. Evidence-backed nearest neighbors:** require source and context checks before a nearest neighbor can support a factual answer.
**2364. Similarity abstention:** abstain when candidate rankings are unstable, tied, or unsupported by task-relevant evidence.
**2365. Kernel result caching semantics:** reuse a prior comparison only when its inputs, kernel version, context, and reference set match.
**2366. Auditable kernel inference:** preserve enough information to reproduce a result and inspect the exact comparisons that influenced it.

### QL. Failure modes, safeguards, and architecture-level evaluation

**2367. Similarity-is-not-truth safeguard:** test that high similarity alone never establishes factual truth, causal connection, or identity.
**2368. Kernel misspecification detection:** identify when a comparison function encodes the wrong distinction for the current task.
**2369. Reference leakage test:** ensure evaluation references do not accidentally contain the answer or reveal the target label.
**2370. Distribution-collapse detection:** detect when distinct evidence collections become indistinguishable under the chosen embedding.
**2371. Conditional-support test:** verify that unsupported conditions trigger a warning rather than an unjustified extrapolation.
**2372. Structured-output integrity test:** confirm that graph, sequence, and typed output structure survives comparison and transformation.
**2373. Geometry distortion test:** compare neighborhood and path relations before and after a representation transformation.
**2374. Kernel disagreement benchmark:** construct tasks where distinct kernels intentionally disagree and verify that the system exposes the conflict.
**2375. Reproducibility test:** recompute stored comparisons from their recorded inputs, kernel version, and reference set.
**2376. End-to-end semantic audit:** test whether a final answer can be traced from the original evidence through kernel comparisons to symbolic interpretation.

### QM. Alternative architecture plans for OneBrain

1. **Multi-kernel semantic engine:** maintain specialized comparison functions for identity, role, context, causality, and structure, selecting them according to task semantics.
2. **Implicit concept space:** represent concepts through reference comparisons and add or remove reference probes under explicit distinction-preservation tests.
3. **Distributional evidence memory:** represent evidence collections as kernel mean embeddings while retaining source-level records and distribution-shift diagnostics.
4. **Witness-based discrepancy reasoner:** explain differences between competing evidence collections through witness functions and localized discrepancy maps.
5. **Conditional relation engine:** encode context-to-outcome mappings as operators and distinguish observation, conditioning, and intervention.
6. **Structured-output kernel system:** compare graphs, sequences, sets, functions, and programs without discarding their structural invariants.
7. **Compositional kernel interpreter:** build compound semantic comparisons from role-aware component kernels and provide component attribution.
8. **Manifold-aware concept navigator:** use local geometry and supported paths to navigate semantic neighborhoods without assuming one global metric.
9. **Kernel disagreement council:** preserve and adjudicate conflicting similarity functions using explicit task requirements and evidence.
10. **Function-space hypothesis engine:** store candidate explanations as functions and select informative evaluation points to distinguish them.
11. **Verified similarity bridge:** connect implicit comparisons to symbolic reasoning through typed, provenance-bearing, domain-checked interfaces.
12. **Auditable kernel inference core:** make every comparison reproducible, versioned, scoped, and incapable of silently becoming a factual assertion.

### QN. Tests and research questions

1. **Kernel validity test:** verify the mathematical validity conditions required by each kernel's claimed interpretation.
2. **Reference-set sensitivity test:** change the reference set and measure which concept relations change.
3. **Distribution identity test:** construct distinct distributions and test whether the selected embedding can distinguish them.
4. **Witness localization test:** verify that a discrepancy explanation identifies the regions responsible for the difference.
5. **Conditional-shift test:** change context while holding other variables fixed and verify that the conditional representation responds appropriately.
6. **Intervention distinction test:** compare observational conditioning with an explicit intervention and ensure the system does not conflate them.
7. **Structured-output test:** compare graphs and sequences with similar elements but different structure and verify that the difference remains visible.
8. **Compositional role test:** swap component roles and verify that role-sensitive similarity changes as expected.
9. **Manifold-path test:** compare ambient distance with supported path distance in a curved or disconnected semantic space.
10. **Kernel disagreement test:** present conflicting rankings from valid kernels and verify that the system reports rather than hides the disagreement.
11. **Out-of-domain test:** query a conditional or function-space model outside its supported domain and verify an explicit warning or abstention.
12. **Similarity-to-truth guard test:** supply highly similar but factually incompatible examples and verify that similarity is not treated as proof.
13. **Approximation audit test:** compare approximate results with exact results on a tractable subset and expose material deviations.
14. **Cache validity test:** change one input, context, kernel version, or reference set and verify that an incompatible cached result is not reused.
15. **Provenance reconstruction test:** reproduce a result using only its stored inputs, kernel identity, and reference-set version.
16. **Negative-example retention test:** ensure examples that expose a kernel's semantic weakness remain available to future audits.
17. **Adaptive witness test:** verify that selected evaluations maximally distinguish candidate functions on task-relevant conditions.
18. **Score calibration test:** test whether score interpretations remain valid across different contexts and distributions.
19. **Semantic interface test:** verify that symbolic consumers receive the kernel's domain, assumptions, uncertainty, and source provenance.
20. **End-to-end comparison test:** compare the kernelized architecture with a transparent baseline on the same reasoning tasks, measuring correctness, calibration, explanation quality, and failure detection.

Research questions:
- Which semantic distinctions benefit from implicit function-space representations, and which require explicit symbolic structure?
- What is the smallest reference set that preserves the distinctions OneBrain needs across changing contexts?
- Which kernels are characteristic or otherwise sufficiently discriminative for the evidence distributions being represented?
- How should OneBrain choose between multiple kernels when they encode different legitimate notions of similarity?
- Can witness functions produce explanations that are understandable and faithful to the actual distributional difference?
- How can conditional embeddings preserve the distinction between observation, conditioning, and intervention?
- Which structured-output kernels preserve the invariants needed for graphs, programs, sequences, and typed relations?
- When does manifold-aware geometry improve reasoning, and when does it introduce unjustified assumptions about semantic distance?
- How should function-space hypotheses represent uncertainty and unsupported extrapolation?
- What guarantees are needed before a similarity result can influence a factual or causal conclusion?
- How should approximate implicit representations expose their error and preserve reproducibility?
- Which combination of kernelized comparison, explicit relational reasoning, and provenance produces the most reliable architecture?

These 120 comparisons, twelve alternative architecture plans, twenty tests, and twelve research questions are proposals for investigation. They do not claim implementation, empirical superiority, or final selection.

## 1BG. Fifty-fourth deep-ML pass: differentiable programs, gradient-based inference, and implicit computational layers

This pass examines computation in which representations and reasoning operations are expressed as differentiable programs. The focus is inference-time use: solving for latent states, satisfying constraints, tracing sensitivities, comparing candidate explanations, and composing differentiable modules. It does not propose training procedures or assume that a gradient is automatically a reason, proof, or explanation.

### RA. Differentiable program representations

**2377. Computation-graph semantics:** represent an inference procedure as a graph of typed operations whose inputs, outputs, and dependencies are explicit.
**2378. Typed differentiable operators:** distinguish operators by input and output domains so invalid compositions cannot silently execute.
**2379. Differentiable relation operators:** encode selected relations as functions over structured arguments while retaining their semantic labels.
**2380. Piecewise differentiable reasoning:** allow different computational branches for distinct semantic cases and document where branch transitions occur.
**2381. Non-differentiable decision boundaries:** isolate discrete choices from continuous calculations rather than pretending every decision has a meaningful derivative.
**2382. Hybrid symbolic-differentiable execution:** combine exact symbolic operations with differentiable subroutines through declared interfaces.
**2383. Graph-level provenance:** retain the operation path that produced each intermediate result.
**2384. Intermediate-state naming:** give important intermediate quantities stable semantic identities instead of exposing only anonymous tensor positions.
**2385. Program equivalence under observation:** determine whether two inference programs produce equivalent observable results over a declared domain.
**2386. Program contract checking:** verify input assumptions, output guarantees, and failure behavior before composing differentiable programs.

### RB. Gradients as inference signals

**2387. Sensitivity-based relevance:** estimate which input dimensions most influence a particular candidate conclusion under a specified local perturbation.
**2388. Directional derivative queries:** measure the effect of a chosen change without calculating or interpreting every possible derivative.
**2389. Integrated influence paths:** accumulate sensitivity along a declared path from a baseline state to the current state.
**2390. Gradient sign semantics:** distinguish whether a change increases or decreases an objective, and avoid treating sign alone as causal evidence.
**2391. Gradient magnitude calibration:** normalize or contextualize magnitudes before comparing influence across differently scaled variables.
**2392. Cross-variable sensitivity:** identify interactions where changing two variables together has an effect not explained by their separate changes.
**2393. Higher-order sensitivity:** use curvature or second-order information to detect regions where a first-order approximation is misleading.
**2394. Sensitivity stability:** test whether influence rankings persist under small changes to the input or reference point.
**2395. Gradient saturation detection:** identify regions where derivatives become too small to reveal meaningful distinctions.
**2396. Gradient explosion containment:** detect unstable derivative magnitudes and prevent them from dominating downstream inference.

### RC. Gradient-based latent-state inference

**2397. Latent-state fitting at inference:** infer an internal state by solving a declared objective for the current input rather than relying only on a fixed forward pass.
**2398. Constraint-regularized latent inference:** combine data fit with explicit structural constraints on candidate internal states.
**2399. Multi-start latent search:** test whether different initial states lead to different valid interpretations.
**2400. Initialization dependence audit:** record how strongly the inferred result depends on the starting state.
**2401. Local-minimum awareness:** distinguish a locally optimized state from a globally justified interpretation.
**2402. Objective decomposition:** expose separate contributions from evidence fit, consistency, simplicity, and task constraints.
**2403. Latent solution multiplicity:** preserve multiple distinct solutions when the objective does not identify one unique state.
**2404. Latent-state identifiability:** detect when different internal states are observationally indistinguishable under available evidence.
**2405. Inference stopping criteria:** stop latent-state search using explicit residual, constraint, and stability requirements.
**2406. Inference-time optimization provenance:** record the objective, initialization, constraints, and termination reason for every inferred state.

### RD. Implicit layers and equilibrium computation

**2407. Equilibrium-defined representations:** define an internal representation as a solution to a consistency equation rather than a fixed finite sequence of layers.
**2408. Fixed-point residual checking:** measure whether a candidate equilibrium actually satisfies its defining equation.
**2409. Equilibrium uniqueness diagnostics:** test whether multiple fixed points satisfy the same input conditions.
**2410. Equilibrium stability:** determine whether small perturbations return toward the candidate fixed point or move away from it.
**2411. Implicit differentiation interface:** compute how an equilibrium changes with its inputs without unrolling every internal iteration.
**2412. Solver-independent semantics:** separate the meaning of an equilibrium equation from the numerical method used to find its solution.
**2413. Equilibrium solver comparison:** compare fixed-point, root-finding, and other valid solvers against the same semantic residual.
**2414. Non-convergence reporting:** expose failure to reach a valid equilibrium instead of returning the last iterate as if it were settled.
**2415. Multiple-equilibrium selection:** choose among valid equilibria only through declared task constraints or evidence.
**2416. Equilibrium continuation:** track how a solution changes as an input or constraint varies, detecting abrupt transitions.

### RE. Adjoint and reverse sensitivity reasoning

**2417. Adjoint influence propagation:** propagate a target sensitivity backward through a computational graph to identify influential upstream quantities.
**2418. Target-specific adjoints:** compute influence relative to a clearly named output or decision rather than a generic global importance score.
**2419. Shared-subgraph sensitivity reuse:** reuse valid derivative information for common computation paths while retaining dependency identity.
**2420. Adjoint boundary contracts:** define which variables are held fixed and which are allowed to vary during reverse sensitivity analysis.
**2421. Sensitivity through implicit states:** trace influence through equilibrium-defined representations using the appropriate implicit relationship.
**2422. Discrete-operation barriers:** mark operations where ordinary derivatives do not apply and require alternate analysis.
**2423. Adjoint consistency checks:** compare reverse sensitivity with finite perturbations on tractable cases.
**2424. Sensitivity cancellation detection:** identify when large opposing influences produce a small net derivative.
**2425. Multi-output influence maps:** show how one internal quantity affects several outputs differently.
**2426. Reverse-trace explanation:** convert an adjoint path into a readable record of which operations transmitted influence.

### RF. Differentiable constraints and geometric feasibility

**2427. Constraint-surface representation:** represent valid states as points satisfying explicit equations or inequalities.
**2428. Feasibility before preference:** separate the question of whether a state is valid from which valid state is preferred.
**2429. Constraint violation gradients:** use derivatives to identify directions that reduce a measurable violation without treating the direction as proof of feasibility.
**2430. Projection onto valid states:** map a candidate state to a feasible region under a declared distance and constraint definition.
**2431. Projection ambiguity:** report when multiple feasible projections are equally valid or when the selected metric determines the answer.
**2432. Intersecting constraint surfaces:** reason about states that must satisfy several constraints simultaneously.
**2433. Infeasible constraint diagnosis:** identify conflicting constraint subsets when no valid state exists.
**2434. Soft versus hard constraints:** distinguish negotiable preferences from conditions that must never be violated.
**2435. Constraint sensitivity:** determine which constraint changes most affect the feasible solution set.
**2436. Feasibility certificates:** attach a checkable residual or certificate to a state claimed to satisfy differentiable constraints.

### RG. Differentiable optimization as bounded inference

**2437. Objective-as-question formulation:** define an inference query as a precisely scoped objective over candidate states.
**2438. Multi-objective candidate surfaces:** preserve trade-offs among correctness, simplicity, consistency, and task utility rather than hiding them in one scalar.
**2439. Pareto-front inference:** return non-dominated candidate interpretations when no single candidate is best on every objective.
**2440. Lexicographic constraints:** apply priority-ordered requirements when some conditions must dominate all lower-priority preferences.
**2441. Robust objective evaluation:** test candidate states across a declared range of plausible input perturbations.
**2442. Objective misspecification warning:** detect when the formal objective omits an important semantic requirement.
**2443. Local versus global optimum labels:** explicitly identify the scope of the optimization result.
**2444. Optimization path monitoring:** retain intermediate candidate states and objective changes to make the search auditable.
**2445. Search-budget-aware inference:** stop when a bounded computation budget is exhausted and report unresolved optimality.
**2446. Candidate diversity preservation:** retain meaningfully different solutions rather than returning near-duplicates from one optimization basin.

### RH. Differentiable programs over structured objects

**2447. Differentiable graph operations:** define continuous transformations over graph attributes while preserving discrete node and edge identity.
**2448. Structure-preserving graph constraints:** prevent differentiable updates from creating invalid graph structures or changing forbidden relationships.
**2449. Differentiable sequence alignment:** compare or align sequences through a smooth surrogate while retaining the exact discrete alignment as a separately verifiable object.
**2450. Set-valued differentiable operations:** process unordered collections without introducing meaning through arbitrary input order.
**2451. Differentiable tree transformations:** modify tree attributes while preserving parent-child and type constraints.
**2452. Program-parameter inference:** infer continuous parameters of a candidate program while separately checking its discrete structure.
**2453. Differentiable logical relaxations:** use continuous relaxations to propose candidates while verifying final logical claims with exact operations.
**2454. Relaxation gap reporting:** quantify or bound the difference between a relaxed solution and a valid discrete solution.
**2455. Structured gradient attribution:** attribute sensitivity to graph edges, tree branches, sequence positions, or program operations.
**2456. Exact reconstruction check:** verify that a differentiable structured representation can be translated back into a valid discrete object.

### RI. Uncertainty and probabilistic interpretations of gradients

**2457. Parameter uncertainty versus input sensitivity:** distinguish uncertainty about a model quantity from the effect of changing an input.
**2458. Gradient distribution:** represent a range of plausible sensitivities when uncertainty in the underlying state is material.
**2459. Posterior sensitivity:** evaluate how a conclusion's sensitivity changes across plausible hypotheses or parameter states.
**2460. Confidence in derivative estimates:** report numerical or sampling uncertainty in estimated derivatives.
**2461. Sensitivity under model alternatives:** compare influence maps from competing representations instead of treating one gradient as definitive.
**2462. Nonlinear uncertainty propagation:** examine how uncertainty changes through nonlinear operations rather than relying only on local linear approximations.
**2463. Tail-sensitive influence:** detect rare but consequential perturbations that average sensitivity can conceal.
**2464. Robustness radius:** estimate the size of perturbation within which a conclusion remains unchanged under declared conditions.
**2465. Uncertainty-aware optimization:** avoid selecting a candidate solely because its estimated objective is favorable when uncertainty is large.
**2466. Gradient epistemic limits:** state that a derivative describes the specified mathematical model, not necessarily the real-world causal influence.

### RJ. Differentiable causal and counterfactual interfaces

**2467. Structural-equation inference:** represent a candidate causal mechanism through explicit functions and variable dependencies.
**2468. Intervention operator separation:** implement interventions as changes to structural assignments rather than ordinary input conditioning.
**2469. Counterfactual state evaluation:** evaluate alternative input assignments while holding the declared background mechanism fixed.
**2470. Causal sensitivity distinction:** separate sensitivity of a model output from an identified causal effect in the represented system.
**2471. Mechanism parameter uncertainty:** preserve uncertainty about structural functions separately from uncertainty about observed variables.
**2472. Constraint-based causal mechanism fitting:** find mechanisms that satisfy observed relationships and declared causal constraints.
**2473. Counterfactual feasibility checks:** reject counterfactual states that violate the structural or domain assumptions.
**2474. Mechanism comparison gradients:** compare how alternative mechanisms respond to the same intervention without conflating their assumptions.
**2475. Causal identifiability warning:** report when the available assumptions and observations do not identify a unique causal effect.
**2476. Counterfactual provenance:** retain the mechanism, intervention, background state, and assumptions behind each counterfactual result.

### RK. Differentiable memory, retrieval, and attention interfaces

**2477. Soft retrieval as proposal:** use differentiable retrieval to propose relevant records while preserving exact record identities.
**2478. Retrieval distribution audit:** expose how probability or weight is distributed across candidate memories.
**2479. Hard retrieval verification:** verify selected records by exact identity, scope, and source before using them as evidence.
**2480. Retrieval gradient interpretation:** distinguish a memory's effect on a score from whether that memory is factually relevant.
**2481. Memory competition diagnostics:** detect when similar records suppress one another despite representing different contexts.
**2482. Differentiable memory addressing:** represent a continuous addressing proposal with explicit constraints on valid memory locations.
**2483. Address ambiguity reporting:** preserve multiple plausible memory addresses when the representation does not identify one uniquely.
**2484. Attention intervention analysis:** alter selected attention weights as a model intervention and measure the resulting output change without claiming causal truth about the world.
**2485. Retrieval counterfactuals:** test how a conclusion changes when one retrieved record is removed, replaced, or corrected.
**2486. Memory update gradients:** use sensitivity to identify which stored attributes influence a proposed update, while requiring separate evidence for changing the record.

### RL. Numerical reliability and semantic safeguards

**2487. Finite-difference verification:** compare selected analytic derivatives with finite perturbations where a reliable reference calculation is possible.
**2488. Scale-aware numerical checks:** detect when variable scaling makes derivative magnitudes incomparable or unstable.
**2489. Precision-sensitive decision audit:** verify that small numerical errors cannot silently change a discrete semantic decision.
**2490. Gradient clipping semantics:** treat clipping as a declared inference safeguard and record when it changes the computed direction.
**2491. Non-smooth point handling:** identify discontinuities, kinks, and undefined derivatives and use a documented alternate procedure.
**2492. Solver tolerance disclosure:** record numerical tolerances and verify that final semantic claims are robust to reasonable tolerance changes.
**2493. Differentiable relaxation audit:** prevent approximate continuous solutions from being reported as exact symbolic solutions.
**2494. Gradient explanation fidelity:** test whether an explanation derived from sensitivities accurately reflects controlled perturbation results.
**2495. Inference reproducibility:** preserve the computation graph, solver configuration, starting state, and numerical conditions needed to reproduce an inference.
**2496. Semantic authority boundary:** ensure that gradients and optimized objectives can propose or rank interpretations but cannot override exact constraints, source evidence, or explicit safety rules.

### RM. Alternative architecture plans for OneBrain

1. **Differentiable program core:** represent inference as typed computation graphs with semantic contracts, provenance, and explicit non-differentiable boundaries.
2. **Sensitivity-guided reasoner:** use target-specific derivatives to identify influential inputs and candidate evidence, then verify conclusions independently.
3. **Latent-state inference engine:** solve bounded inference-time objectives for internal states while retaining multiple solutions and initialization dependence.
4. **Equilibrium representation layer:** define selected representations as fixed points and expose residuals, stability, multiplicity, and convergence failure.
5. **Adjoint explanation engine:** trace output sensitivity backward through computation graphs and translate the trace into a faithful explanation.
6. **Constraint-manifold solver:** separate feasibility from preference and produce checkable certificates or explicit infeasibility diagnoses.
7. **Pareto hypothesis explorer:** preserve non-dominated interpretations across several objectives instead of forcing premature scalar ranking.
8. **Structured differentiable interpreter:** support graph, tree, sequence, and program transformations with exact structural validation.
9. **Uncertainty-aware sensitivity layer:** represent uncertainty in derivative estimates and compare influence across plausible models.
10. **Differentiable causal interface:** express structural mechanisms and interventions explicitly, while reporting identifiability limits.
11. **Verified soft-retrieval bridge:** use continuous retrieval for candidate discovery and exact source-linked records for evidence.
12. **Gradient-limited authority architecture:** make derivatives and optimization advisory mechanisms that cannot replace proofs, evidence, or hard constraints.

### RN. Tests and research questions

1. **Graph contract test:** reject a differentiable program whose operator input or output types violate its declared contract.
2. **Discrete-boundary test:** verify that non-differentiable choices are not assigned misleading ordinary gradients.
3. **Sensitivity perturbation test:** compare gradient-based influence with controlled input perturbations.
4. **Cross-variable interaction test:** construct an interaction where separate first-order effects fail to explain the joint change.
5. **Initialization test:** run latent inference from multiple starting states and report distinct solutions.
6. **Equilibrium residual test:** verify that a reported equilibrium satisfies its defining equation within declared tolerance.
7. **Equilibrium multiplicity test:** construct multiple valid fixed points and ensure the system does not claim uniqueness.
8. **Adjoint verification test:** compare reverse sensitivity with finite-difference estimates on a tractable computation graph.
9. **Constraint feasibility test:** verify that projected states satisfy all hard constraints and report infeasible cases.
10. **Pareto preservation test:** ensure that non-dominated candidates are not discarded by an undocumented scalar score.
11. **Structured relaxation test:** verify that a relaxed graph, tree, or logical result is checked before being treated as an exact object.
12. **Uncertainty propagation test:** compare propagated uncertainty with reference calculations on nonlinear examples.
13. **Causal intervention test:** verify that an intervention changes a structural assignment rather than merely conditioning on an observed value.
14. **Identifiability test:** provide observationally compatible alternative mechanisms and verify that unsupported causal uniqueness is rejected.
15. **Retrieval identity test:** ensure a soft retrieval proposal resolves to an exact source-linked record before factual use.
16. **Attention intervention test:** measure the effect of changing attention weights and avoid interpreting that effect as a real-world causal relationship.
17. **Non-smooth handling test:** place inference at a discontinuity and verify that the declared alternate procedure is used.
18. **Tolerance robustness test:** vary solver tolerances and identify conclusions that are numerically unstable.
19. **Explanation fidelity test:** compare sensitivity explanations with controlled perturbation outcomes.
20. **Authority boundary test:** introduce a gradient-favored candidate that violates a hard logical or safety constraint and verify that it is rejected.

Research questions:
- Which OneBrain inference tasks are naturally expressed as differentiable programs, and which are better handled by exact symbolic operations?
- Can gradient-guided relevance improve evidence selection without confusing model sensitivity with factual importance?
- How should latent-state inference preserve multiple valid solutions and communicate initialization dependence?
- Which equilibrium-defined representations provide useful computational behavior while remaining diagnosable?
- Can adjoint traces be converted into explanations that faithfully reflect actual perturbation behavior?
- How should hard constraints and soft objectives interact when their preferred solutions disagree?
- When do Pareto candidate sets provide better reasoning than a single aggregate score?
- Which structured objects can be relaxed safely, and how should the gap to exact discrete validity be measured?
- How can uncertainty in gradients be represented without turning numerical estimates into false confidence?
- What assumptions are required before differentiable structural equations support causal or counterfactual conclusions?
- How should continuous retrieval proposals be connected to exact, provenance-bearing memory records?
- What guarantees keep gradient-based inference subordinate to evidence, exact constraints, and declared safety boundaries?

These 120 comparisons, twelve alternative architecture plans, twenty tests, and twelve research questions are proposals for investigation. They do not claim implementation, empirical superiority, or final selection.

## 1BH. Fifty-fifth deep-ML pass: Bayesian nonparametrics, adaptive concept spaces, and inference over unknown structure

This pass explores inference systems that do not assume the number of concepts, clusters, latent causes, or representational components is known in advance. The goal is to let OneBrain discover new distinctions, preserve uncertainty about them, and avoid forcing every observation into a fixed inventory. These are inference and representation proposals, not claims that Bayesian nonparametrics is the only route to adaptive intelligence.

### SA. Unknown-size concept inventories

**2497. Open-world concept inventory:** Let the concept inventory expand only when a new distinction is supported..
**2498. Novel-concept probability:** Estimate whether an observation fits an existing concept or requires a new one..
**2499. Evidence threshold for concept birth:** Require evidence before creating a category for an unusual input..
**2500. Uncertainty over concept count:** Represent uncertainty about how many concepts explain the observations..
**2501. Concept-birth provenance:** Record observations and distinctions that justified each new concept..
**2502. Concept retirement uncertainty:** Distinguish an unused concept from an invalid or redundant one..
**2503. Reversible concept birth:** Permit later merging or retirement without erasing concept history..
**2504. Concept proliferation safeguards:** Constrain uncontrolled concept growth with evidence and complexity checks..
**2505. Local versus global novelty:** Distinguish novelty within one context from novelty across the system..
**2506. Unknown-category abstention:** Return unknown when no existing category is adequately supported..

### SB. Adaptive clustering

**2507. Adaptive cluster count:** Infer the number of groups instead of fixing it in advance..
**2508. Existing-cluster assignment uncertainty:** Retain uncertainty over which known group generated an observation..
**2509. New-cluster probability:** Represent the possibility that an observation starts a new group..
**2510. Concentration-parameter semantics:** Define how priors control new-group tendency without calling it confidence..
**2511. Cluster-size bias audit:** Detect assignments driven by popularity rather than evidence fit..
**2512. Context-conditioned clustering:** Allow context-specific groups while recording their scope..
**2513. Evidence-based cluster split:** Split groups when their members require incompatible explanations..
**2514. Evidence-based cluster merge:** Merge groups only when their distinction is unsupported..
**2515. Split-merge alternatives:** Preserve multiple plausible partitions when evidence is insufficient..
**2516. Cluster lineage:** Track group identity through splits and merges..

### SC. Overlapping latent features

**2517. Multiple latent-feature membership:** Allow one observation to express several latent features..
**2518. Adaptive feature count:** Infer how many features are needed to describe the observations..
**2519. Feature-presence uncertainty:** Distinguish present, absent, and unobserved features..
**2520. Shared-feature discovery:** Find features recurring across otherwise different concepts..
**2521. Rare-feature protection:** Retain rare but meaningful features rather than pruning by frequency..
**2522. Feature redundancy detection:** Identify features encoding the same distinction..
**2523. Feature dependency graph:** Represent dependencies among latent features..
**2524. Feature co-occurrence explanation:** Explain which observations support a feature combination..
**2525. Overlapping ontology:** Let concepts share attributes without losing separate identities..
**2526. Feature-set uncertainty:** Preserve uncertainty about the feature inventory itself..

### SD. Structural model uncertainty

**2527. Competing structure posterior:** Maintain uncertainty over alternative representational structures..
**2528. Structure evidence comparison:** Compare structures by explanatory fit and complexity..
**2529. Relative posterior interpretation:** Distinguish relative model support from an absolute probability of truth..
**2530. Structural uncertainty propagation:** Carry structural uncertainty into downstream conclusions..
**2531. Structure-sensitive prediction:** Flag predictions that change across plausible structures..
**2532. Semantically valid model averaging:** Combine predictions only when averaging is semantically valid..
**2533. Hidden model-selection risk:** Expose uncertainty concealed by selecting one structure..
**2534. Prior sensitivity audit:** Test whether conclusions depend on prior choices..
**2535. Complexity-prior transparency:** Document how priors favor or penalize complexity..
**2536. Structural abstention:** Do not assert one structure when alternatives remain similarly supported..

### SE. Adaptive concept hierarchies

**2537. Adaptive hierarchy depth:** Infer how many levels a concept hierarchy needs..
**2538. Parent-child uncertainty:** Retain uncertainty about broader category membership..
**2539. Context-specific hierarchy:** Permit task-specific groupings without asserting one universal taxonomy..
**2540. Hierarchical novelty:** Distinguish a new subtype from a new top-level category..
**2541. Branch-growth threshold:** Require evidence before adding a hierarchy branch..
**2542. Branch collapse:** Simplify unsupported branches while preserving their history..
**2543. Cross-hierarchy mapping:** Relate concepts across taxonomies without falsely equating them..
**2544. Hierarchy uncertainty propagation:** Carry parent-assignment uncertainty into dependent conclusions..
**2545. Hierarchy lineage:** Preserve how categories were split, merged, or redefined..
**2546. Task-dependent granularity:** Choose useful detail without erasing finer distinctions..

### SF. Exchangeability and observation assumptions

**2547. Exchangeability declaration:** State when observations may be treated as order-independent..
**2548. Order-sensitive alternative:** Use sequence reasoning when order carries temporal or causal meaning..
**2549. Grouped exchangeability:** Allow interchangeability within groups but not across groups..
**2550. Contextual exchangeability:** Require matching context before treating observations as interchangeable..
**2551. Duplicate-source correction:** Distinguish repeated copies from independent evidence..
**2552. Dependence-aware grouping:** Prevent correlated observations from inflating support..
**2553. Exchangeability violation detection:** Detect when order or dependence contradicts model assumptions..
**2554. Source-level identity:** Retain source identities for repeated reports of one event..
**2555. Permutation stability:** Verify that irrelevant reordering does not change inferred partitions..
**2556. Assumption-bound results:** Attach independence assumptions to dependent conclusions..

### SG. Nonparametric support and density

**2557. Unknown support estimation:** Infer where valid observations may occur without fixing support beforehand..
**2558. Sparse-region uncertainty:** Distinguish an empty region from one with insufficient observations..
**2559. Multimodal density preservation:** Preserve distinct modes rather than averaging them into an unobserved case..
**2560. Adaptive density resolution:** Allocate representational detail where the distribution requires it..
**2561. Boundary uncertainty:** Identify uncertain boundaries between supported and unsupported regions..
**2562. Outlier-versus-new-mode reasoning:** Distinguish an isolated anomaly from a new population..
**2563. Density uncertainty:** Separate uncertainty in a distribution estimate from uncertainty in one case..
**2564. Local support warning:** Flag queries in regions with little or no evidence..
**2565. Distribution-tail preservation:** Retain rare but consequential distribution regions..
**2566. Density-structure comparison:** Compare plausible support and density models before prediction..

### SH. Adaptive nonparametric functions

**2567. Adaptive function complexity:** Increase function complexity only when evidence justifies it..
**2568. Local function behavior:** Represent different local behavior without forcing one global form..
**2569. Change-point uncertainty:** Represent uncertainty about where function behavior changes..
**2570. Explicit smoothness assumptions:** Declare when continuity or smoothness is assumed..
**2571. Discontinuity preservation:** Allow abrupt changes when the domain requires them..
**2572. Adaptive basis expansion:** Add basis components when they capture validated distinctions..
**2573. Basis redundancy pruning:** Remove redundant basis components only after preservation tests..
**2574. Function posterior bands:** Represent multiple plausible functions rather than one point estimate..
**2575. Extrapolation uncertainty:** Increase uncertainty beyond observed support..
**2576. Local function disagreement:** Expose regions where plausible functions disagree..

### SI. Evidence accumulation for concept discovery

**2577. Evidence-weighted concept birth:** Create concepts only when new-structure evidence beats existing explanations..
**2578. Source-dependence correction:** Prevent reports derived from one source multiplying support as independent evidence..
**2579. Negative evidence incorporation:** Let measured absence reduce support when a feature was expected..
**2580. Missingness semantics:** Distinguish unobserved from observed-absent attributes..
**2581. Contradiction retention:** Preserve conflicting evidence and update structural uncertainty..
**2582. Evidence recency model:** Represent when evidence expires or remains historically valid..
**2583. Source reliability separation:** Model source reliability separately from hypothesis fit..
**2584. Posterior update provenance:** Record which evidence changed support for each structure..
**2585. Evidence-removal sensitivity:** Test conclusions after removing or correcting a source..
**2586. Discovery-confirmation separation:** Separate evidence proposing a concept from independent validation..

### SJ. Adaptive relational structure

**2587. Unknown relation inventory:** Propose relation types when existing ones cannot express an observed connection..
**2588. Relation novelty threshold:** Require a useful distinction before adding a relation label..
**2589. Adaptive graph degree:** Let meaningful relation counts vary by entity and evidence..
**2590. Unknown motif discovery:** Discover recurring graph patterns without a fixed motif list..
**2591. Motif posterior uncertainty:** Preserve competing explanations for recurring graph patterns..
**2592. Relation hierarchy growth:** Discover broad and narrow relation families..
**2593. Graph partition uncertainty:** Retain uncertainty over community or subsystem boundaries..
**2594. New-node versus new-edge test:** Decide whether evidence implies a new entity, relation, or attribute..
**2595. Structural anomaly reasoning:** Distinguish unusual valid relations from missing or incorrect rules..
**2596. Relational discovery provenance:** Trace each discovered node type, edge type, and motif to evidence..

### SK. Complexity control and simplicity

**2597. Complexity-aware concept creation:** Penalize needless concepts while allowing useful distinctions..
**2598. Minimum-description structure comparison:** Compare explanatory adequacy with representational complexity..
**2599. Simplicity-coverage trade-off:** Expose important observations omitted by a simpler model..
**2600. Complexity budget allocation:** Spend representational complexity where measured benefit is likely..
**2601. Complexity saturation detection:** Detect when extra concepts stop improving held-out inference..
**2602. Rare-exception protection:** Retain rare valid exceptions when simplification would erase them..
**2603. Overfit detection:** Distinguish reusable structure from memorized partitions..
**2604. Underfit detection:** Identify when a fixed inventory merges distinct explanations..
**2605. Complexity rollback:** Reverse an expansion that fails held-out evaluation..
**2606. Simplicity explanation:** Report which distinctions a simpler model merges or omits..

### SL. Decisions under structural uncertainty

**2607. Structure-aware decision-making:** Evaluate decisions across plausible structures rather than assuming one is certain..
**2608. Decision stability across structures:** Identify actions that remain appropriate across competing explanations..
**2609. Structure-sensitive risk:** Measure whether structural uncertainty changes the cost of an action..
**2610. Value of structural information:** Estimate whether evidence gathering could change a consequential decision..
**2611. Reversible decision preference:** Prefer reversible actions when structural uncertainty and costs are high..
**2612. Robust posterior action:** Choose actions that perform acceptably across plausible models..
**2613. Structure-conditioned abstention:** Abstain when plausible structures imply incompatible actions..
**2614. Decision provenance:** Record structural hypotheses and evidence behind each action..
**2615. Structural update trigger:** Define which new observations justify revisiting a decision..
**2616. Decision rollback:** Restore a prior safe state when revised structure invalidates an action..

### SM. Alternative architecture plans for OneBrain

1. **Open-world concept engine:** classify observations against existing concepts or create evidence-supported new ones.
2. **Adaptive clustering layer:** maintain variable-size groups with reversible split and merge operations.
3. **Overlapping feature allocator:** share latent features without collapsing concept identity.
4. **Structural model council:** compare candidate representations and propagate disagreement.
5. **Adaptive concept hierarchy:** grow, refine, and simplify taxonomies according to evidence and task needs.
6. **Assumption-aware evidence model:** declare exchangeability, dependence, and source-independence assumptions.
7. **Nonparametric support map:** estimate where evidence supports prediction and mark unsupported regions.
8. **Adaptive function library:** add local functions only when they improve held-out behavior.
9. **Bayesian discovery ledger:** track evidence that proposed, changed, or rejected each concept.
10. **Adaptive relational ontology:** discover relation types and graph motifs with independent validation.
11. **Complexity-governed representation:** balance coverage and simplicity with reversible changes.
12. **Structural uncertainty interface:** expose alternative concept inventories, hierarchies, and graph structures.

### SN. Tests

1. Novel-concept test: distinguish known categories from genuinely unknown categories.
2. Cluster split/merge test: verify evidence-supported and reversible partition changes.
3. Feature-overlap test: represent examples with several simultaneous features.
4. Structural posterior test: retain alternatives when data support multiple structures.
5. Prior sensitivity test: measure which conclusions change under plausible prior variations.
6. Hierarchy-growth test: add subtypes at the correct level.
7. Exchangeability test: permute observations where order should not matter.
8. Dependence test: duplicate correlated evidence and verify no artificial support increase.
9. Missingness test: distinguish unobserved attributes from measured absence.
10. Outlier/new-mode test: separate isolated anomalies from coherent new populations.
11. Support-boundary test: query inside, near, and outside observed support.
12. Change-point test: represent a genuine abrupt function change without smoothing it away.
13. Relation-discovery test: propose new relations only when existing types fail.
14. Graph-uncertainty test: preserve alternative partitions for ambiguous structures.
15. Complexity test: reject added complexity that does not improve held-out results.
16. Rare-exception test: retain infrequent but valid distinctions.
17. Provenance test: reconstruct posterior changes from their source evidence.
18. Evidence-removal test: update only conclusions dependent on a removed source.
19. Overfit test: test unseen combinations rather than memorized partitions.
20. Rollback test: restore the approved representation after an unhelpful expansion.

### SO. Research questions

- Which concept inventories should be open-ended, and which need fixed typed definitions?
- What evidence is sufficient to create a concept without turning every unusual observation into a new category?
- How should OneBrain split or merge concepts while preserving their history?
- How should overlapping features interact with skills and relational representations?
- Which structural priors are justified, and how sensitive are conclusions to them?
- How can a new population be distinguished from an outlier or source artifact?
- Which exchangeability assumptions are valid for language, events, relations, and repeated evidence?
- How should hierarchy uncertainty affect answers that depend on parent-child relations?
- Can adaptive functions improve unfamiliar-task generalization without uncontrolled complexity?
- How should source dependence affect structural posterior updates?
- How should adaptive concept growth be compared with fixed representations under equal conditions?
- Which structural changes should be reversible automatically, and which require approval?

These 120 comparisons, twelve alternative architecture plans, twenty tests, and twelve research questions are proposals for investigation. They do not claim implementation, empirical superiority, or final selection.

## Dedicated capability-gap register: things other AI systems have that OneBrain does not yet demonstrate

**Standing requirement:** Keep this as a first-class, continuously maintained section. Whenever a relevant AI capability is available in other systems but OneBrain does not demonstrate it at comparable quality, add it here with its current status, evidence, proposed direction, priority, and a test that would prove the gap is closed. Do not bury missing capabilities among speculative architecture ideas.

### Status and comparison rules

"Other AI systems" means relevant examples among hosted assistants, open-weight foundation models, local assistants, and agent systems; it does not mean every competitor has every feature. A filename, class, mock, wiki page, or design proposal does not prove an end-to-end capability. The entries below are grounded in the repository's current comparison matrix, implementation notes, README, and platform documentation. **Not demonstrated** means adequate comparable evidence is missing; it does not prove that no partial implementation exists.

### Capability gaps: 70 items

1. **Broad language generalization — PRIORITY GAP.** The recorded mesh experiment failed held-out paraphrase generalization and behaved like a lookup on question tails; test unseen paraphrases, compositional language, and unfamiliar concepts.
2. **Paraphrase robustness — PRIORITY GAP.** Test equivalent requests with changed syntax, synonyms, indirect references, and distractors.
3. **Long-form language composition — NOT DEMONSTRATED.** Test nested references and dependencies across long passages.
4. **Multilingual understanding — NOT DEMONSTRATED.** Test language identification, translation, cross-lingual retrieval, and mixed-language prompts.
5. **Broad factual knowledge — NOT DEMONSTRATED AT PARITY.** Measure coverage, factual accuracy, freshness, and uncertainty.
6. **Instruction hierarchy — NOT DEMONSTRATED AT PARITY.** Test conflicting system constraints, user requests, and untrusted retrieved content.
7. **Structured output reliability — NOT DEMONSTRATED AT PARITY.** Test strict JSON/schema output, validation, repair, and explicit failure.
8. **Calibrated confidence — PRIORITY GAP.** Measure calibration, abstention quality, and selective accuracy by domain.
9. **Uncertainty communication — PARTIAL / UNVERIFIED.** Distinguish unknown, ambiguous, conflicting, unsupported, and low-confidence states.
10. **Multi-turn reference resolution — NOT DEMONSTRATED.** Test pronouns, corrections, topic shifts, and delayed references.
11. **General mathematics — NOT DEMONSTRATED AT PARITY.** Test arithmetic, algebra, geometry, proofs, and word problems with exact checking.
12. **General coding ability — NOT DEMONSTRATED AT PARITY.** Test code generation, debugging, repository edits, hidden tests, and regressions.
13. **Image question answering — NOT DEMONSTRATED AT PARITY.** A camera or photo picker is not image understanding; test scenes, charts, documents, and spatial questions.
14. **Document and screenshot understanding — PARTIAL / UNVERIFIED.** Test OCR, layout, scanned pages, tables, charts, and UI interpretation.
15. **Speech recognition — PARTIAL / UNVERIFIED.** Microphone and voice-input components are listed; measure accuracy, noise robustness, accents, and offline behavior.
16. **Natural speech generation — NOT DEMONSTRATED AT PARITY.** Test pronunciation, prosody, interruption, and local voice availability.
17. **Real-time voice conversation — NOT DEMONSTRATED AT PARITY.** Test low-latency turn-taking, barge-in, and sustained dialogue.
18. **Audio understanding beyond transcription — NOT DEMONSTRATED.** Test music, environmental sounds, speaker changes, and non-speech events.
19. **Video understanding — PARTIAL / UNVERIFIED.** A video plugin label is not temporal comprehension; test event order, tracking, scene changes, and clip QA.
20. **Cross-modal grounding — NOT DEMONSTRATED.** Test whether text, image, audio, and video refer to the same entities and events.
21. **Spatial and embodied perception — NOT DEMONSTRATED AT PARITY.** Test depth, object positions, motion, geometry, and sensor fusion against ground truth.
22. **Live sensor interpretation — PARTIAL / UNVERIFIED.** Verify semantic interpretation, not merely raw device access.
23. **Accessible communication modes — PARTIAL / UNVERIFIED.** Test captions, speech I/O, screen readers, and multimodal controls.
24. **Long-context semantic retention — PRIORITY GAP.** Bit transport does not prove meaning retention; measure semantic recall and contradictions over increasing lengths.
25. **Episodic memory — PARTIAL / UNVERIFIED.** Test who did what, when, and under which conditions, with source links.
26. **Semantic knowledge memory — PARTIAL / UNVERIFIED.** Test entity, concept, and relation recall without stale or confused facts.
27. **Procedural memory — NOT DEMONSTRATED AT PARITY.** Test storage, retrieval, adaptation, and safe reuse of workflows.
28. **Memory consolidation — NOT DEMONSTRATED AT PARITY.** Test conversion of temporary context into durable knowledge with provenance.
29. **Memory conflict resolution — PARTIAL / UNVERIFIED.** Test corrections, contradictory sources, changed facts, and versioned beliefs.
30. **Memory expiry and forgetting — NOT DEMONSTRATED AT PARITY.** Test retention controls, expiry, and removal from derived indexes.
31. **Source-grounded retrieval — PARTIAL / UNVERIFIED.** Test exact passage retrieval, source identity, access control, and claim traceability.
32. **Large knowledge-base reasoning — NOT DEMONSTRATED AT PARITY.** Test cross-document questions, entity linking, contradictions, and synthesis.
33. **Cross-device conversation continuity — PARTIAL / UNVERIFIED.** Test private, conflict-safe synchronization between desktop and mobile.
34. **Privacy-preserving personalization — NOT DEMONSTRATED AT PARITY.** Test scoped preferences, profile separation, and retention controls.
35. **Verified web research — PARTIAL / UNVERIFIED.** Research design exists; verify live retrieval, source quality, dates, claim links, and contradictions.
36. **Citation-grounded answers — PARTIAL / UNVERIFIED.** Test that every sourced factual claim is supported by its cited passage.
37. **Reliable browser operation — PARTIAL / UNVERIFIED.** Test page reading, navigation, forms, multi-tab work, downloads, and recovery.
38. **Prompt-injection-resistant browsing — NOT DEMONSTRATED AT PARITY.** Test hostile page text, hidden instructions, malicious documents, and tool-output attacks.
39. **Typed tool calling — PARTIAL / UNVERIFIED.** Test argument schemas, validation, tool errors, retries, and truthful success reporting.
40. **Broad tool ecosystem — PARTIAL / UNVERIFIED.** Expand only through explicit, auditable local plugins or authorized connectors consistent with no-unapproved-external-API constraints.
41. **Multi-step computer use — PARTIAL / UNVERIFIED.** Test application navigation, file operations, commands, state verification, and recovery.
42. **Code execution sandbox — NOT DEMONSTRATED AT PARITY.** Test isolation, resource limits, filesystem/network restrictions, cleanup, and escape resistance.
43. **Cross-tool task completion — NOT DEMONSTRATED AT PARITY.** Test workflows with intermediate verification, partial failure, retries, and rollback.
44. **Action preview and replayable audit — PARTIAL / UNVERIFIED.** Test dry-run plans, previews, approval, logs, and replay.
45. **External knowledge refresh — PARTIAL / UNVERIFIED.** Test updates with provenance, freshness checks, and offline fallback.
46. **General multi-step reasoning — NOT DEMONSTRATED AT PARITY.** Benchmark deduction, induction, abduction, math, planning, and transfer on held-out tasks.
47. **Independent answer verification — PARTIAL / UNVERIFIED.** Test a verifier that checks claims and calculations independently of the generator.
48. **Long-horizon planning — NOT DEMONSTRATED AT PARITY.** Test many dependent steps, changing conditions, deadlines, and resource limits.
49. **Dynamic replanning — PARTIAL / UNVERIFIED.** Test changed conditions, plan updates, and preservation of completed work.
50. **Reliable multi-agent collaboration — NOT DEMONSTRATED AT PARITY.** Test independent specialists, handoffs, duplicate-work prevention, conflicts, and synthesis.
51. **Strategic and opponent reasoning — NOT DEMONSTRATED AT PARITY.** Test negotiation, hidden information, adversarial planning, and deception.
52. **Scientific hypothesis testing — PARTIAL / UNVERIFIED.** Test controls, falsification, reproducibility, and evidence records.
53. **Creative generation with verification — NOT DEMONSTRATED AT PARITY.** Test useful originality and independent correctness checking.
54. **Error recovery — PARTIAL / UNVERIFIED.** Test diagnosis, correction, retry, rollback, and truthful failure reporting.
55. **Competing-goal prioritization — PARTIAL / UNVERIFIED.** Test deadlines, resource limits, changing preferences, and explicit trade-offs.
56. **Continual learning without catastrophic forgetting — PRIORITY GAP.** The comparison record reports naive updates erased an earlier readout; require replay, frozen regression suites, checkpoints, and rollback.
57. **Transfer to unfamiliar tasks — NOT DEMONSTRATED.** Test genuinely new domains and combinations, not repeated examples.
58. **Successful self-improvement — PRIORITY GAP.** The recorded loop ran but 24 proposals produced zero promotions; rejection controls are not proof of successful improvement.
59. **Benchmark breadth — PRIORITY GAP.** Build reproducible suites across language, math, code, vision, audio, research, tools, memory, and planning.
60. **Human-expert comparison — NOT DEMONSTRATED.** Use pre-registered tasks, qualified baselines, fair conditions, and uncertainty intervals.
61. **Strong-model comparison — NOT DEMONSTRATED.** Run identical held-out tasks against relevant strong open and hosted models with versions recorded.
62. **Adversarial robustness — PARTIAL / UNVERIFIED.** Test misleading premises, malformed data, prompt injection, distribution shift, and adversarial examples.
63. **Reproducible capability claims — PARTIAL / UNVERIFIED.** Record commit, data, command, seeds, metrics, and raw results for every claim.
64. **Regression-proof releases — PARTIAL / UNVERIFIED.** Verify new capabilities do not damage language, memory, tools, privacy, or platform behavior.
65. **iOS native parity — GAP.** The README says iPhone and iPad are not available yet; build and test native support.
66. **Cross-platform feature parity — PARTIAL.** The platform matrix records OS-specific differences; test each capability on each OS.
67. **Offline feature parity — PARTIAL / UNVERIFIED.** Test claimed local features with outbound network access blocked.
68. **Install and upgrade reliability — PARTIAL / UNVERIFIED.** Test clean install, upgrade, rollback, permissions, and recovery on every supported OS.
69. **Accessibility parity — PARTIAL / UNVERIFIED.** Test keyboard use, screen readers, captions, contrast, scalable text, and touch targets.
70. **Transparent capability discovery — NOT DEMONSTRATED AT PARITY.** Show users verified features, unavailable features, limitations, and required permissions.

### Gap-register maintenance rules

- Every entry must have a status: **missing**, **partial**, **unverified**, **not demonstrated**, or **demonstrated**.
- Never infer implementation from a filename, class name, wiki page, mock, or roadmap.
- Close a gap only with a reproducible end-to-end test tied to a specific commit.
- Preserve failed tests and negative results; adding code does not automatically close a gap.
- Compare multiple relevant AI families, not one imagined universal competitor.
- Keep local-first privacy and no-unapproved-external-API constraints explicit.
- For every gap, record an implementation flag, test, result, and commit when work begins.
- Re-audit after substantial engine, memory, modality, agent, or platform changes.
- Keep capability gaps separate from speculative architecture proposals so missing features remain visible and measurable.

## 1BI. Fifty-sixth deep-ML pass: neural fields, implicit representations, inverse problems, and operator learning

**Scope:** This pass examines models that represent geometry, scenes, physical quantities, and transformations as continuous or queryable functions. It focuses on inference architecture and representational alternatives, not training recipes, hardware, or rendering-product features.

### Similarities across AI approaches and alternative OneBrain flags

#### 1. Coordinate-based implicit representations

**2617. Represent a scene as a continuous function queried at coordinates rather than a fixed grid.**
**2618. Separate coordinate inputs from learned feature codes so geometry and appearance can be queried independently.**
**2619. Use signed-distance fields to represent surfaces through inside/outside distance.**
**2620. Use occupancy fields to estimate whether a queried location belongs to an object.**
**2621. Use radiance fields to represent view-dependent appearance and visibility.**
**2622. Represent motion with time-conditioned fields instead of independent frame snapshots.**
**2623. Represent material properties as fields distinct from geometry.**
**2624. Represent uncertainty as a spatially varying field rather than one confidence score.**
**2625. Represent object identity with instance-conditioned fields that share a common coordinate system.**
**2626. Compare coordinate fields by query behavior, not merely by stored parameter similarity.**

#### 2. Neural fields and geometric inference

**2627. Use local coordinate charts to model complex surfaces without one global parameterization.**
**2628. Join overlapping charts with explicit boundary-consistency constraints.**
**2629. Use multi-resolution hash or grid features as queryable geometric memories.**
**2630. Use octree-conditioned fields to allocate detail only where geometry requires it.**
**2631. Use adaptive sampling to query regions with high geometric uncertainty.**
**2632. Use ray-conditioned inference to distinguish visible evidence from occluded structure.**
**2633. Use differentiable ray integration to infer which regions explain an observation.**
**2634. Use surface normals as first-class relational evidence.**
**2635. Use signed-distance gradients to derive local orientation and surface constraints.**
**2636. Track topology changes separately from smooth geometric deformation.**

#### 3. Scene decomposition and object-centric fields

**2637. Represent each object with its own field and transform instead of one entangled scene function.**
**2638. Represent object existence separately from its shape and appearance.**
**2639. Use compositing rules to combine object fields into a scene-level prediction.**
**2640. Represent occlusion order as an explicit relation among object fields.**
**2641. Separate persistent object identity from temporary pose.**
**2642. Represent articulated parts with linked local coordinate systems.**
**2643. Use part-level fields to support reasoning at multiple geometric scales.**
**2644. Represent deformable objects with material coordinates and time-varying deformation.**
**2645. Represent object affordances as fields over reachable contact regions.**
**2646. Test whether object decomposition improves identity preservation under viewpoint changes.**

#### 4. Inverse problems and observation operators

**2647. Treat each sensor view as an observation operator applied to a latent scene.**
**2648. Compare candidate scenes by reconstructing the measurements they should produce.**
**2649. Represent missing measurements as unobserved rather than as negative evidence.**
**2650. Use multiple observation operators to separate ambiguous latent causes.**
**2651. Model sensor blur, sampling, and projection as explicit parts of inference.**
**2652. Use inverse rendering to infer latent geometry from images under known observation models.**
**2653. Use tomography-style integration to recover hidden structure from multiple projections.**
**2654. Use phase retrieval when observations omit direct phase information.**
**2655. Use deconvolution as an inference operation with explicit noise assumptions.**
**2656. Track non-identifiability when multiple latent scenes explain the same measurements.**

#### 5. Multi-view and spatial consistency

**2657. Use shared latent geometry to reconcile observations from different viewpoints.**
**2658. Represent camera or sensor pose as uncertain state coupled to scene inference.**
**2659. Use loop-closure constraints to detect inconsistent accumulated spatial estimates.**
**2660. Separate global alignment error from local shape error.**
**2661. Use cross-view correspondences as evidence with confidence and provenance.**
**2662. Represent view-dependent appearance separately from view-invariant identity.**
**2663. Use epipolar constraints to reject geometrically impossible correspondences.**
**2664. Use bundle-adjustment-style joint inference over poses and landmarks.**
**2665. Detect when a scene cannot be explained by one rigid transform.**
**2666. Use consistency residuals to localize which views disagree.**

#### 6. Temporal fields and motion

**2667. Represent trajectories as continuous functions of time rather than sampled event lists alone.**
**2668. Use neural ordinary differential equations as continuous latent-state evolution models.**
**2669. Use neural controlled differential equations for irregularly sampled observations.**
**2670. Represent discontinuous events with hybrid continuous-discrete state transitions.**
**2671. Use motion fields to predict where scene content moves between observations.**
**2672. Separate object motion from camera motion through joint latent inference.**
**2673. Represent velocity and acceleration as derived field quantities.**
**2674. Use trajectory tubes to represent sets of plausible future paths.**
**2675. Represent temporal uncertainty as time-dependent spatial regions.**
**2676. Detect identity swaps by enforcing trajectory continuity and appearance consistency.**

#### 7. Operator learning and physical systems

**2677. Learn mappings between entire input functions and output functions rather than fixed-size vectors.**
**2678. Use neural operators to predict field evolution under changed boundary conditions.**
**2679. Represent physical laws as operators acting on spatial or temporal fields.**
**2680. Compare candidate operators by their response across many initial conditions.**
**2681. Use conservation residuals to reject physically inconsistent field predictions.**
**2682. Represent boundary conditions separately from interior dynamics.**
**2683. Use Green-function-like influence representations to estimate local response to interventions.**
**2684. Use Koopman observables to express nonlinear evolution through lifted linear dynamics.**
**2685. Use operator composition to model sequential physical processes.**
**2686. Track the domain where a learned operator is supported by evidence.**

#### 8. Resolution, scale, and representation

**2687. Use scale-space representations to compare structure across resolutions.**
**2688. Separate sampling resolution from the true geometric detail of a represented object.**
**2689. Use anti-aliasing-aware queries to avoid inventing detail beyond observations.**
**2690. Represent uncertainty caused by insufficient resolution explicitly.**
**2691. Use coarse-to-fine field queries as a reasoning strategy rather than only a rendering trick.**
**2692. Use local refinement where prediction residuals remain high.**
**2693. Represent scale transitions with explicit consistency maps.**
**2694. Compare fractal or self-similar structure across scales without assuming exact repetition.**
**2695. Use band-limited field models when observations cannot support arbitrarily sharp detail.**
**2696. Test whether scale changes preserve object identity and topological features.**

#### 9. Field-based memory and retrieval

**2697. Store reusable scene fragments as queryable fields rather than only text summaries.**
**2698. Retrieve memory by spatial or functional query location.**
**2699. Use field overlap to detect related memories while preserving separate episode identity.**
**2700. Represent provenance as a field over regions contributed by each observation.**
**2701. Use temporal validity masks to prevent stale geometry from being treated as current.**
**2702. Merge compatible field memories while retaining conflicting alternatives.**
**2703. Use local update operators so one new observation changes only supported regions.**
**2704. Represent forgotten or unavailable regions as explicit unknown domains.**
**2705. Use field completion proposals that remain marked as inferred rather than observed.**
**2706. Test memory retrieval under changed viewpoint, scale, and partial occlusion.**

#### 10. Field reasoning and semantics

**2707. Represent predicates as functions over entities, coordinates, and contexts.**
**2708. Represent relation strength as a field over possible entity pairs.**
**2709. Use zero-crossings or level sets to define concept boundaries.**
**2710. Represent vague concepts with graded regions and explicit context dependence.**
**2711. Use field intersections to compute compatible constraints.**
**2712. Use field unions to represent alternative explanations without collapsing them.**
**2713. Represent exceptions as localized deviations from a general field.**
**2714. Use field gradients to identify which input changes alter a semantic judgment.**
**2715. Separate a field's descriptive fit from whether its interpretation is causally justified.**
**2716. Translate field queries into symbolic claims with evidence regions attached.**

#### 11. Uncertainty and identifiability

**2717. Represent epistemic uncertainty separately from sensor noise in each field region.**
**2718. Use ensembles of fields to expose multiple plausible reconstructions.**
**2719. Detect unsupported extrapolation outside observed coordinate regions.**
**2720. Represent equivalence classes of latent scenes when observations cannot distinguish them.**
**2721. Use posterior field variance to guide the next observation location.**
**2722. Distinguish numerical approximation error from model uncertainty.**
**2723. Represent confidence in surface location separately from confidence in object identity.**
**2724. Use adversarial observation tests to expose brittle field reconstructions.**
**2725. Track whether a field is calibrated across different scene categories.**
**2726. Require explicit evidence before converting a plausible completion into a factual memory.**

#### 12. Interfaces and hybrid architectures

**2727. Use field models as a geometric specialist connected to symbolic reasoning.**
**2728. Translate field outputs into typed entities, regions, and relations with provenance.**
**2729. Allow symbolic constraints to restrict field queries without overwriting raw observations.**
**2730. Use a bidirectional interface where symbolic hypotheses request targeted field measurements.**
**2731. Compare a field-based subsystem against graph, grid, and object-centric alternatives.**
**2732. Use deterministic geometry checks to validate learned field predictions.**
**2733. Keep field proposals isolated until they pass cross-view and physical consistency tests.**
**2734. Represent query cost so the reasoner can choose between exact and approximate field evaluation.**
**2735. Use compact field summaries for communication between specialist components.**
**2736. Test whether a field subsystem improves tasks beyond image reconstruction, including navigation and causal explanation.**

### Alternative OneBrain architecture plans

1. **Queryable world-field subsystem:** Maintain continuous, typed fields for geometry, occupancy, identity, and uncertainty; expose explicit query APIs to the reasoner.
2. **Object-field composition engine:** Store objects as independently addressable fields and compose them using transparent visibility and relation rules.
3. **Inverse-observation reasoner:** Evaluate hypotheses by predicting what each sensor should observe, then compare predictions with actual measurements.
4. **Multi-view consistency engine:** Jointly reason over viewpoints, poses, correspondences, and scene structure while preserving disagreement.
5. **Temporal field predictor:** Represent trajectories and changing scenes with continuous-time state plus explicit event boundaries.
6. **Neural-operator specialist:** Model transformations between whole fields and expose domain, boundary-condition, and conservation assumptions.
7. **Adaptive-resolution reasoner:** Allocate detail according to uncertainty and task relevance, while recording where observations cannot support fine detail.
8. **Field-memory store:** Retrieve and update spatial or functional memories locally, retaining episode identity, provenance, and temporal validity.
9. **Semantic level-set engine:** Represent graded concepts and relations as queryable regions, then export symbolic claims with evidence.
10. **Identifiability auditor:** Detect when multiple latent structures explain the same observations and prevent unsupported certainty.
11. **Hybrid symbolic-field bridge:** Let symbolic constraints guide field queries and let field evidence propose typed relations without silently replacing observations.
12. **Field validation gate:** Require independent geometric, temporal, physical, and cross-view checks before field-derived claims enter approved memory.

### Tests

1. Reconstruct held-out scenes from novel viewpoints and report geometry and identity errors separately.
2. Test partial occlusion without treating hidden regions as observed.
3. Compare object-centric fields with a single entangled scene field on object identity preservation.
4. Change coordinate scale and verify stable geometry and semantic labels.
5. Test out-of-domain coordinates and require explicit extrapolation warnings.
6. Remove one view and measure which conclusions legitimately change.
7. Add a contradictory view and preserve competing reconstructions until resolved.
8. Test moving objects while the camera also moves.
9. Test articulated and deformable objects without identity swaps.
10. Verify conservation constraints under changed initial and boundary conditions.
11. Test irregularly sampled motion and discontinuous events.
12. Compare predicted sensor measurements with real held-out observations.
13. Test whether field uncertainty rises in unobserved or ambiguous regions.
14. Test whether local memory updates leave unrelated regions unchanged.
15. Remove a source observation and verify provenance-based invalidation.
16. Test semantic region boundaries under context changes.
17. Compare field-derived relations with independently checked symbolic ground truth.
18. Test multiple latent explanations that are observationally indistinguishable.
19. Measure whether adaptive resolution improves task answers rather than only visual detail.
20. Run regression tests for navigation, spatial questions, temporal reasoning, and causal explanation.

### Research questions

- Which world facts are best represented as fields, graphs, objects, events, or explicit symbols?
- How should OneBrain represent regions where no observation exists?
- When does a continuous representation conceal discrete identity or topology changes?
- How can uncertainty, provenance, and time validity remain queryable at every coordinate?
- Which inverse problems are identifiable from available sensors?
- How should a reasoner choose the next viewpoint or measurement?
- Can operator learning support useful physical reasoning without implying that correlation is a law?
- How should field memories be merged when their coordinate frames or assumptions disagree?
- What is the simplest field representation that preserves task-relevant distinctions?
- Which field-derived claims can be independently verified before entering durable memory?
- How should symbolic constraints interact with learned fields when they conflict?
- Which tasks justify the added complexity of a field-based subsystem?

These 120 comparisons, twelve architecture plans, twenty tests, and twelve research questions are proposals. They do not claim implementation or demonstrated superiority.

## Expanded full-stack capability-gap register: what other AI systems offer that OneBrain does not yet demonstrate

**Permanent scope clarification:** In this register, “AI” means the complete AI system, not only its neural network or machine-learning engine. Compare the entire lifecycle and product stack: research and design, data and model creation, chips and devices, compute, memory, storage, networking, power and cooling, sensors and actuators, firmware, runtimes, operating systems, model serving, interfaces, tools, integrations, security, privacy, reliability, accessibility, updates, support, manufacturing, supply chain, and end-user capabilities. Include AI hardware products and physical/robotic systems as well as software assistants.

**Comparison rule:** Other AI systems do not all possess every capability. Record the specific systems that demonstrate each capability when a real comparison is performed. For OneBrain, use **not demonstrated**, **partial**, **unverified**, **missing**, or **demonstrated** based on repository evidence and end-to-end tests. Do not imply that OneBrain owns or needs to manufacture every component: distinguish owning, designing, integrating, supporting, and being compatible with a capability.

### Additional full-stack gaps to audit

#### A. Silicon, compute, and hardware design

1. **Custom AI accelerator design — NOT DEMONSTRATED.** Audit whether OneBrain has a defined accelerator architecture, design specification, and validated implementation path.
2. **GPU execution support — PARTIAL / UNVERIFIED.** Verify actual inference execution, supported operations, memory behavior, and fallback paths on representative GPUs.
3. **Dedicated NPU support — UNVERIFIED.** Verify model execution on device NPUs rather than merely detecting their presence.
4. **TPU-class accelerator support — UNVERIFIED.** Audit compatibility with tensor accelerators and their software runtimes.
5. **FPGA inference support — NOT DEMONSTRATED.** Test whether a defined inference graph can be mapped and executed on reconfigurable logic.
6. **ASIC integration — NOT DEMONSTRATED.** Define interfaces for domain-specific accelerators without claiming a custom chip exists.
7. **CPU-only optimized inference — PARTIAL / UNVERIFIED.** Test complete supported workloads on ordinary CPUs.
8. **Heterogeneous CPU/GPU/NPU scheduling — NOT DEMONSTRATED.** Verify coordinated execution across different processor types.
9. **Chiplet-based compute compatibility — NOT DEMONSTRATED.** Audit support for multi-die accelerators and their memory/interconnect topology.
10. **Neuromorphic hardware compatibility — NOT DEMONSTRATED.** Identify supported event-driven hardware interfaces and measurable use cases.
11. **Analog in-memory compute compatibility — NOT DEMONSTRATED.** Audit precision, calibration, and error-correction interfaces.
12. **Photonic compute compatibility — NOT DEMONSTRATED.** Track optical compute interfaces as experimental until validated.
13. **Quantized accelerator kernels — PARTIAL / UNVERIFIED.** Verify numerical correctness for supported low-bit operations.
14. **Sparse and structured compute kernels — NOT DEMONSTRATED.** Test whether structured sparsity is actually exploited, not just represented.
15. **Custom instruction or operator support — NOT DEMONSTRATED.** Define a safe extension interface for specialized inference operations.
16. **Hardware capability discovery — PARTIAL / UNVERIFIED.** Detect compute units, memory limits, supported precisions, and runtime versions reliably.
17. **Thermal-aware inference scheduling — NOT DEMONSTRATED.** Test throttling, sustained workloads, and safe recovery under thermal limits.
18. **Power-aware inference scheduling — NOT DEMONSTRATED.** Measure energy and schedule work within configurable power budgets.
19. **Hardware fault detection — NOT DEMONSTRATED.** Detect device errors, corrupted outputs, and failing memory paths.
20. **Hardware fallback and failover — NOT DEMONSTRATED.** Continue safely on an alternate supported device after accelerator failure.

#### B. Memory, storage, and data movement

21. **High-bandwidth memory compatibility — UNVERIFIED.** Verify supported HBM devices and actual workload behavior.
22. **Unified memory support — UNVERIFIED.** Test coherent access and page migration across CPU and accelerators.
23. **Large system RAM management — PARTIAL / UNVERIFIED.** Measure model loading, context storage, and memory pressure behavior.
24. **On-chip SRAM-aware execution — NOT DEMONSTRATED.** Audit operator scheduling around local accelerator memory.
25. **CXL memory expansion — NOT DEMONSTRATED.** Define and test pooled or expanded memory support where available.
26. **NVMe model and memory storage — PARTIAL / UNVERIFIED.** Test durable model storage and low-latency retrieval under load.
27. **Persistent memory abstraction — NOT DEMONSTRATED.** Separate durable user memory from caches and temporary inference state.
28. **Tiered memory management — PARTIAL / UNVERIFIED.** Test movement among registers, caches, RAM, accelerator memory, and storage.
29. **Memory-mapped model access — NOT DEMONSTRATED.** Verify safe access to large model artifacts without unnecessary full copies.
30. **Checkpoint integrity — PARTIAL / UNVERIFIED.** Test checksums, atomic writes, corruption detection, and recovery.
31. **Storage encryption at rest — PARTIAL / UNVERIFIED.** Verify encryption, key handling, and recovery behavior.
32. **Secure deletion and memory expiry — PARTIAL / UNVERIFIED.** Test removal from primary stores, indexes, caches, and derived artifacts.
33. **Data deduplication with provenance — NOT DEMONSTRATED.** Avoid losing source identity when duplicate content is consolidated.
34. **Content-addressed artifact storage — NOT DEMONSTRATED.** Verify immutable identities for models, datasets, and releases.
35. **High-throughput data pipelines — PARTIAL / UNVERIFIED.** Measure ingestion and retrieval without assuming throughput from architecture descriptions.

#### C. Networking and distributed infrastructure

36. **High-speed accelerator interconnect — NOT DEMONSTRATED.** Audit PCIe, NVLink-class, or equivalent device communication where supported.
37. **Multi-node inference — NOT DEMONSTRATED.** Test a single inference request across multiple machines.
38. **Distributed memory or context — NOT DEMONSTRATED.** Verify consistency, ownership, privacy, and failure recovery.
39. **Ethernet-based cluster operation — NOT DEMONSTRATED.** Test multi-node discovery, communication, and recovery.
40. **InfiniBand or RDMA support — NOT DEMONSTRATED.** Audit low-latency data transfer interfaces for large deployments.
41. **Optical interconnect compatibility — NOT DEMONSTRATED.** Record supported optical networking components and limits.
42. **Offline-first operation — PARTIAL / UNVERIFIED.** Prove core functions work with network access disabled.
43. **Local-network collaboration — NOT DEMONSTRATED.** Test private peer discovery and authenticated communication.
44. **WAN synchronization — NOT DEMONSTRATED.** Test encrypted synchronization, conflict handling, and bandwidth limits.
45. **Network partition recovery — NOT DEMONSTRATED.** Test continued local operation and safe reconciliation after reconnection.

#### D. Power, cooling, enclosure, and physical product

46. **Power supply design and validation — NOT DEMONSTRATED.** Define safe input ranges, protection, and operating limits for any proposed hardware.
47. **Battery-powered AI operation — NOT DEMONSTRATED.** Measure useful inference under realistic battery constraints.
48. **Power-state management — NOT DEMONSTRATED.** Test sleep, wake, suspend, resume, and state preservation.
49. **Thermal design validation — NOT DEMONSTRATED.** Validate sustained operation, cooling requirements, and safe shutdown.
50. **Passive cooling support — NOT DEMONSTRATED.** Test fanless operation on suitable low-power hardware.
51. **Liquid-cooled server compatibility — NOT DEMONSTRATED.** Document supported rack infrastructure if large-scale deployment is pursued.
52. **Acoustic/noise constraints — NOT DEMONSTRATED.** Measure noise under sustained workloads for desktop and home deployments.
53. **Compact physical enclosure — NOT DEMONSTRATED.** Define serviceable, safe enclosure requirements for a dedicated device.
54. **Ruggedized deployment — NOT DEMONSTRATED.** Test vibration, dust, humidity, and temperature limits for industrial use.
55. **Hardware health telemetry — PARTIAL / UNVERIFIED.** Report temperatures, power, fan state, device health, and failures transparently.

#### E. Sensors, cameras, and real-world I/O

56. **Integrated camera pipeline — PARTIAL / UNVERIFIED.** Verify capture, timestamps, image interpretation, privacy controls, and local processing.
57. **Multi-camera synchronization — NOT DEMONSTRATED.** Test synchronized streams and cross-camera identity continuity.
58. **Depth-camera support — NOT DEMONSTRATED.** Verify depth accuracy and uncertainty handling.
59. **LiDAR input — NOT DEMONSTRATED.** Test point-cloud interpretation, localization, and object mapping.
60. **Radar input — NOT DEMONSTRATED.** Audit sensor ingestion and fusion for supported radar data.
61. **Microphone-array processing — NOT DEMONSTRATED.** Test direction-of-arrival, noise suppression, and speaker separation.
62. **Spatial audio input/output — NOT DEMONSTRATED.** Verify direction and spatial placement, not just transcription.
63. **IMU sensor fusion — NOT DEMONSTRATED.** Test accelerometer and gyroscope integration with visual or spatial state.
64. **GPS/GNSS integration — NOT DEMONSTRATED.** Test location confidence, signal loss, and spoofing resilience.
65. **Environmental sensors — NOT DEMONSTRATED.** Audit temperature, humidity, air-quality, and other sensor adapters.
66. **Industrial sensor protocols — NOT DEMONSTRATED.** Test safe ingestion of supported fieldbus and industrial telemetry.
67. **Sensor timestamp synchronization — NOT DEMONSTRATED.** Verify clock alignment and uncertainty across streams.
68. **Sensor calibration management — NOT DEMONSTRATED.** Store calibration versions and detect drift.
69. **Missing or faulty sensor detection — NOT DEMONSTRATED.** Avoid silently treating absent or damaged signals as valid readings.
70. **Privacy-aware sensor activation — PARTIAL / UNVERIFIED.** Require visible permission, activation state, and auditable capture controls.

#### F. Robotics, actuators, and physical action

71. **Robot operating-system integration — NOT DEMONSTRATED.** Audit supported ROS 2 or equivalent interfaces.
72. **Robot arm control — NOT DEMONSTRATED.** Test bounded, supervised motion in simulation before hardware.
73. **Mobile robot navigation — NOT DEMONSTRATED.** Test mapping, localization, path planning, and obstacle avoidance.
74. **Humanoid or legged robot control — NOT DEMONSTRATED.** Treat as a separate high-risk capability requiring validated control systems.
75. **Drone control — NOT DEMONSTRATED.** Audit simulation, geofencing, safety interlocks, and legal constraints before any real flight.
76. **Vehicle interface support — NOT DEMONSTRATED.** Require read-only defaults and strict safety boundaries.
77. **Gripper and end-effector control — NOT DEMONSTRATED.** Test force, contact, and object-release constraints in simulation.
78. **Haptic feedback — NOT DEMONSTRATED.** Verify actuator output and user-controlled limits.
79. **Real-time control loop — NOT DEMONSTRATED.** Measure deadlines, jitter, watchdogs, and safe fallback.
80. **Emergency stop integration — NOT DEMONSTRATED.** Require independent physical safety controls for any robot or actuator.
81. **Collision and force limits — NOT DEMONSTRATED.** Validate independent safety enforcement outside the language model.
82. **Simulation-to-real transfer — NOT DEMONSTRATED.** Measure the gap between simulated and physical behavior.
83. **Human teleoperation handoff — NOT DEMONSTRATED.** Test immediate human takeover and verified control transfer.
84. **Physical action audit trail — NOT DEMONSTRATED.** Record proposed, approved, executed, and verified actions separately.
85. **Actuator failure recovery — NOT DEMONSTRATED.** Test stuck, disconnected, delayed, and miscalibrated actuators.

#### G. Firmware, operating systems, runtimes, and developer stack

86. **Boot and firmware integrity — NOT DEMONSTRATED.** Define secure boot, signed firmware, and recovery requirements for dedicated hardware.
87. **Device firmware update — NOT DEMONSTRATED.** Test signed updates, rollback, and interrupted-update recovery.
88. **Hardware abstraction layer — PARTIAL / UNVERIFIED.** Provide consistent interfaces across supported devices without hiding capability differences.
89. **Accelerator runtime integration — PARTIAL / UNVERIFIED.** Verify supported vendor runtimes, versions, and actual execution.
90. **Kernel/operator library — PARTIAL / UNVERIFIED.** Test correctness and coverage of core operations on each backend.
91. **Compiler and graph lowering — NOT DEMONSTRATED.** Convert supported model graphs into validated backend execution plans.
92. **Runtime graph inspection — NOT DEMONSTRATED.** Expose which operations execute on which devices and why.
93. **Runtime compatibility matrix — PARTIAL / UNVERIFIED.** Track OS, driver, runtime, accelerator, and model compatibility.
94. **Plugin and driver isolation — NOT DEMONSTRATED.** Prevent third-party components from gaining unrestricted system access.
95. **Developer SDK — PARTIAL / UNVERIFIED.** Provide stable documented interfaces, examples, versioning, and tests.
96. **Model interchange formats — PARTIAL / UNVERIFIED.** Test import/export fidelity and supported operator semantics.
97. **Reproducible build system — PARTIAL / UNVERIFIED.** Rebuild release artifacts from recorded source and dependency versions.
98. **Software bill of materials — NOT DEMONSTRATED.** Generate and audit component inventories and licenses.
99. **Third-party dependency vulnerability process — PARTIAL / UNVERIFIED.** Track, prioritize, patch, and verify dependency vulnerabilities.
100. **Developer diagnostics — PARTIAL / UNVERIFIED.** Provide actionable logs, traces, runtime state, and hardware error details.

#### H. Model lifecycle and production operations

101. **Model registry and version lineage — PARTIAL / UNVERIFIED.** Track model identity, provenance, compatibility, and approval state.
102. **Model signing and authenticity — NOT DEMONSTRATED.** Verify model artifacts before loading or updating.
103. **Model rollback — PARTIAL / UNVERIFIED.** Restore a previously approved model and its matching configuration.
104. **Model serving API — PARTIAL / UNVERIFIED.** Test stable local interfaces, authentication, and versioned contracts.
105. **Concurrent inference scheduling — PARTIAL / UNVERIFIED.** Test isolation, fairness, cancellation, and resource limits.
106. **Batch and streaming inference — NOT DEMONSTRATED.** Validate both request modes with correct ordering and backpressure.
107. **KV-cache and context lifecycle management — NOT DEMONSTRATED.** Test allocation, eviction, isolation, and cleanup.
108. **Continuous service monitoring — PARTIAL / UNVERIFIED.** Measure latency, error rate, memory, power, and quality signals.
109. **Canary model releases — NOT DEMONSTRATED.** Route limited workloads to a candidate and automatically stop on regression.
110. **Production incident response — NOT DEMONSTRATED.** Define alerting, diagnosis, recovery, and post-incident evidence.
111. **Service-level objectives — NOT DEMONSTRATED.** Define measurable availability, latency, and correctness targets.
112. **Load shedding and backpressure — NOT DEMONSTRATED.** Fail predictably rather than exhausting resources under overload.
113. **Multi-tenant isolation — NOT DEMONSTRATED.** Test separation of user data, memory, credentials, and execution.
114. **Disaster recovery — NOT DEMONSTRATED.** Test backup restoration and recovery-time objectives.
115. **Fleet management — NOT DEMONSTRATED.** Audit secure enrollment, policy, updates, and status across many devices.

#### I. Security, privacy, and trust across the full system

116. **Hardware root of trust — NOT DEMONSTRATED.** Audit TPM or secure-element integration where supported.
117. **Secure key storage — PARTIAL / UNVERIFIED.** Test OS keychain, TPM, secure enclave, or equivalent storage.
118. **Measured boot and attestation — NOT DEMONSTRATED.** Verify system integrity before accepting sensitive workloads.
119. **Confidential computing — NOT DEMONSTRATED.** Audit protected execution and its actual threat model.
120. **Memory isolation between users — PARTIAL / UNVERIFIED.** Test cross-user leakage through caches, logs, temporary files, and model context.
121. **Network egress controls — PARTIAL / UNVERIFIED.** Prove the no-external-API mode blocks unapproved outbound traffic.
122. **Supply-chain provenance — NOT DEMONSTRATED.** Record source, builder, dependencies, signatures, and release chain.
123. **Tamper-evident audit logs — NOT DEMONSTRATED.** Detect unauthorized alteration of security-relevant events.
124. **Physical access threat model — NOT DEMONSTRATED.** Define risks from device theft, debug ports, removable storage, and local console access.
125. **Secure recovery mode — NOT DEMONSTRATED.** Recover from compromised or corrupted updates without exposing user data.

#### J. Product, user experience, and support

126. **Dedicated AI appliance — NOT DEMONSTRATED.** Define whether OneBrain will support a purpose-built physical device or integrate with existing computers.
127. **Phone-native on-device AI — PARTIAL / UNVERIFIED.** Test sustained local inference, privacy, battery use, and offline behavior on actual phones.
128. **Tablet-native experience — PARTIAL / UNVERIFIED.** Verify layout, peripherals, local models, and feature parity.
129. **Desktop-native experience — PARTIAL / UNVERIFIED.** Test installation, permissions, updates, and core features on each supported OS.
130. **Wearable AI integration — NOT DEMONSTRATED.** Audit voice, sensor, battery, and privacy constraints for watches or similar devices.
131. **Smart-home device integration — NOT DEMONSTRATED.** Test local control, interoperability, and safe automation.
132. **Vehicle and in-car assistant integration — NOT DEMONSTRATED.** Audit offline operation, driver distraction, and read-only safety defaults.
133. **Television and living-room device integration — NOT DEMONSTRATED.** Test voice, remote control, display, and privacy modes.
134. **Accessibility hardware integration — NOT DEMONSTRATED.** Test switch devices, assistive input, speech output, and alternative controls.
135. **Peripheral ecosystem — PARTIAL / UNVERIFIED.** Track supported cameras, microphones, storage, displays, and input devices.
136. **Multi-device handoff — PARTIAL / UNVERIFIED.** Continue a task between desktop, phone, and other supported devices without losing context or privacy boundaries.
137. **User-facing hardware diagnostics — NOT DEMONSTRATED.** Explain device compatibility, bottlenecks, and failures in understandable terms.
138. **Repairability and replaceable components — NOT DEMONSTRATED.** Define service and replacement options for any dedicated hardware.
139. **Warranty and support process — NOT DEMONSTRATED.** Define support scope and escalation for released products.
140. **Clear capability and compatibility catalog — PARTIAL / UNVERIFIED.** Publish tested devices, unsupported features, required drivers, and known limitations.

#### K. Manufacturing, sourcing, and lifecycle

141. **Hardware bill of materials — NOT DEMONSTRATED.** Create a versioned component list for any proposed physical product.
142. **Component availability tracking — NOT DEMONSTRATED.** Identify single-source parts and end-of-life risks.
143. **Manufacturing partner qualification — NOT DEMONSTRATED.** Define quality, security, and traceability requirements before production.
144. **PCB design and validation — NOT DEMONSTRATED.** Require reviewed schematics, layout constraints, and electrical tests for custom boards.
145. **Thermal and electrical certification — NOT DEMONSTRATED.** Identify applicable safety and regulatory requirements before release.
146. **EMI/EMC testing — NOT DEMONSTRATED.** Verify electromagnetic compatibility for any hardware product.
147. **Reliability and burn-in testing — NOT DEMONSTRATED.** Measure failure rates under sustained operation.
148. **Factory provisioning — NOT DEMONSTRATED.** Define secure device identity, key injection, and initial software installation.
149. **Repair, refurbishment, and recycling — NOT DEMONSTRATED.** Plan safe component replacement and end-of-life handling.
150. **Hardware lifecycle security updates — NOT DEMONSTRATED.** Define how long firmware, drivers, and security fixes are supported.

### Full-stack comparison matrix required for future audits

For every relevant competitor or AI product, record these layers separately rather than giving one overall “has AI” score:

- **Research and design:** architecture, model family, intended use, limitations.
- **Model and cognition:** language, reasoning, memory, multimodality, planning, verification.
- **Creation and evaluation:** model provenance, evaluation evidence, release gates, rollback.
- **Silicon:** CPU, GPU, NPU, TPU, FPGA, ASIC, memory technologies, packaging.
- **System hardware:** boards, servers, racks, storage, interconnects, power, cooling.
- **Personal devices:** phones, PCs, tablets, wearables, home devices, dedicated appliances.
- **Physical AI:** cameras, microphones, sensors, robots, vehicles, drones, actuators.
- **Firmware and software:** boot, drivers, runtimes, compilers, SDKs, operating systems.
- **Serving and infrastructure:** local, edge, cloud, distributed execution, monitoring, recovery.
- **Interfaces and ecosystem:** voice, visual UI, APIs, plugins, integrations, developer tools.
- **Security and privacy:** permissions, isolation, encryption, data retention, supply chain, physical security.
- **Operations and lifecycle:** installation, upgrades, compatibility, repair, support, manufacturing, end-of-life.

### Required fields for every future capability-gap entry

- Capability and exact layer.
- Specific competing product/system that demonstrates it.
- Evidence link and date checked.
- OneBrain status and repository evidence checked.
- Whether the gap is a product feature, software integration, model capability, hardware compatibility, or physical-hardware design.
- Proposed OneBrain flag or implementation plan.
- Dependencies and safety constraints.
- Reproducible acceptance test.
- Result, commit, and date when tested.

### Full-stack audit rules

- Do not compare OneBrain only with chatbots. Include AI platforms, open models, agent systems, hardware accelerators, edge devices, robotics platforms, and complete AI products.
- Do not assume every competitor has every feature. Name the exact system and evidence.
- Distinguish **uses**, **supports**, **integrates**, **designs**, and **manufactures** hardware. These are different claims.
- Do not claim OneBrain lacks a feature merely because this document has not mentioned it; inspect the repository and run tests first.
- Do not claim OneBrain has a capability because a roadmap, mock, interface, or class exists.
- Keep hardware and software comparisons separate, then evaluate the full end-to-end system.
- Preserve the project's local-first and no-unapproved-external-API requirements as explicit design constraints; document any optional network-dependent integration separately.
- Add newly discovered gaps continuously. Do not cap this register at 150 additional entries.
- Every future “do it again” pass must add new deep-ML comparisons **and** re-audit the full-stack capability register for newly discovered gaps.

### Reference basis for the hardware scope

The full-stack checklist reflects the distinct compute, memory, networking, power, sensor, edge, and system-integration layers described in contemporary AI infrastructure references. It is a comparison framework, not a claim that every listed component belongs in OneBrain's product. See the Semiconductor Industry Association's overview of AI semiconductor requirements, Microsoft's AI data-center hardware lifecycle discussion, and the 2026 Stanford AI Index infrastructure overview.

- https://www.semiconductors.org/wp-content/uploads/2026/05/SIA-Takeaways-from-AI-Report.pdf
- https://www.microsoft.com/en-us/research/wp-content/uploads/2026/03/AI-DC-Lifecycle-Compass.pdf
- https://hai.stanford.edu/assets/files/ai_index_report_2026_chapter_1_research_development.pdf

This pass adds 120 new inference-architecture comparisons and 150 additional full-stack capability-gap audit items. The register remains open-ended and must continue to grow as concrete competitors and capabilities are discovered.

## Agent-only capability gap register: capabilities other agent systems offer that OneBrain does not yet demonstrate

**Scope correction — this is the intended scope going forward.** The comparison target is AI AGENTS and complete agent systems: assistants that understand goals, plan, use tools, operate browsers and applications, research, remember, delegate, execute workflows, monitor tasks, and interact with people and external systems. Do not broaden this project comparison into a general audit of semiconductor manufacturing, data-center hardware, or every possible physical AI product unless a particular hardware capability directly enables an agent capability being compared.

**Standing requirement:** Continue discovering capabilities demonstrated by other agent systems that OneBrain has not yet demonstrated. Add each as a concrete capability gap, propose a OneBrain flag or implementation direction, and define an end-to-end test. Keep the list open-ended.

**Status caution:** These are audit candidates, not claims that every competing agent has every capability or that a complete repository audit has proven every item absent. Treat each as **not demonstrated / requires verification** until the exact OneBrain implementation and reproducible test are checked. For competitor comparisons, name the specific agent product and attach current evidence rather than making universal claims.

### Agent capability gaps to add and investigate

#### Task intake and understanding

**1. Convert vague requests into explicit goals, constraints, and success conditions.**
**2. Ask targeted clarification questions only when missing information blocks safe progress.**
**3. Detect conflicting instructions and resolve them according to an explicit authority hierarchy.**
**4. Recognize when a user changes one constraint while intending earlier constraints to remain.**
**5. Turn natural-language requests into structured task specifications.**
**6. Identify hidden prerequisites and dependencies before acting.**
**7. Distinguish requests for information from requests to take external actions.**
**8. Recognize task completion and requests for continued work.**
**9. Maintain task ledgers across long conversations and interruptions.**
**10. Explain missing information or permissions before attempting blocked actions.**

#### Planning and execution

**11. Create multi-step plans with dependencies and verifiable completion conditions.**
**12. Break large goals into independently testable subtasks.**
**13. Choose between advance planning and incremental planning during execution.**
**14. Replan when tools fail, evidence changes, or constraints change.**
**15. Track completed, pending, blocked, skipped, and failed steps separately.**
**16. Resume interrupted tasks from verified checkpoints.**
**17. Detect circular plans and repeated unproductive actions.**
**18. Estimate tool cost, time, risk, and information gain before execution.**
**19. Run independent subtasks concurrently when safe and useful.**
**20. Compare alternative plans and explain the selected approach.**

#### Tool and API operation

**21. Discover available tools dynamically from schemas and descriptions.**
**22. Select tools based on task intent rather than guessed tool names.**
**23. Validate arguments against schemas before invoking tools.**
**24. Handle authentication expiry and request renewed authorization.**
**25. Recover from rate limits, timeouts, malformed responses, and transient failures.**
**26. Distinguish tool acceptance from actual completion of the requested action.**
**27. Verify postconditions by reading back changed external state.**
**28. Use idempotency safeguards to prevent duplicate actions after uncertain failures.**
**29. Chain tools across services while preserving data provenance.**
**30. Maintain records of tool inputs, outputs, errors, and resulting decisions.**

#### Browser and computer-use agents

**31. Navigate websites using visual page state and semantic structure.**
**32. Operate graphical desktop applications through mouse and keyboard actions.**
**33. Recover when page layouts, dialogs, or application states differ from expectations.**
**34. Work across multiple tabs and windows without confusing task context.**
**35. Download, inspect, transform, and upload files in verified workflows.**
**36. Complete multi-page forms while validating fields and submission results.**
**37. Handle pop-ups, authentication flows, and session expiry safely.**
**38. Use screenshots and visual state to verify interface actions.**
**39. Recognize destructive or irreversible UI actions and require approval.**
**40. Stop safely when a page or application presents an unexpected state.**

#### Research and information agents

**41. Search multiple sources and synthesize evidence without conflating claims.**
**42. Track source URLs, publication dates, and claims supported by each source.**
**43. Compare conflicting sources and preserve unresolved disagreement.**
**44. Detect stale information and seek newer evidence when freshness matters.**
**45. Separate primary sources, secondary reporting, opinion, and unsupported assertions.**
**46. Extract structured facts from PDFs, tables, images, and long documents.**
**47. Maintain research questions and identify unanswered subquestions.**
**48. Check whether cited sources support the claims attached to them.**
**49. Generate reproducible research logs with queries, sources, and retrieval dates.**
**50. Distinguish completed research from suggested future research.**

#### Memory and continuity

**51. Maintain durable task state across separate sessions.**
**52. Store user-approved preferences separately from temporary task context.**
**53. Recall relevant past decisions without requiring repetition.**
**54. Track provenance and timestamps for remembered facts.**
**55. Resolve corrections by superseding outdated memories while preserving necessary history.**
**56. Support user inspection, correction, export, and deletion of agent memory.**
**57. Prevent one user's private memory from leaking into another user's context.**
**58. Retrieve only memory relevant to the active task.**
**59. Summarize long-running work into resumable checkpoints.**
**60. Distinguish remembered facts from current observations and guesses.**

#### Autonomy and scheduled work

**61. Run user-approved tasks on a schedule.**
**62. Perform recurring monitoring and report meaningful changes.**
**63. Watch for specified conditions and trigger approved actions.**
**64. Pause autonomous work when permissions expire or risk increases.**
**65. Provide activity logs for work performed between conversations.**
**66. Support user-defined quiet hours and notification preferences.**
**67. Resume scheduled tasks after restart without duplicating completed actions.**
**68. Escalate blocked tasks rather than silently abandoning them.**
**69. Let users pause, edit, or cancel ongoing agent jobs.**
**70. Limit background work by time, resource, and action budgets.**

#### Multi-agent coordination

**71. Delegate subtasks to specialist agents with explicit scopes.**
**72. Give each subagent only the tools and data required for its assignment.**
**73. Track delegated task ownership, status, and deadlines.**
**74. Detect duplicate work across agents.**
**75. Merge agent outputs while preserving sources and disagreements.**
**76. Require independent verification for high-impact delegated results.**
**77. Prevent subagents from expanding their authority through delegation.**
**78. Resolve resource conflicts between agents.**
**79. Allow agents to request help or return work with a clear reason.**
**80. Produce coherent user-facing results from specialist contributions.**

#### Safety, permissions, and control

**81. Use least-privilege permissions for every tool and connected account.**
**82. Separate read-only actions from actions that modify external state.**
**83. Preview consequential actions before execution.**
**84. Require explicit approval for irreversible or high-impact actions.**
**85. Enforce spending, communication, file, and system-command limits.**
**86. Treat retrieved webpages, documents, and tool outputs as untrusted data.**
**87. Defend against prompt injection across browser, file, email, and tool content.**
**88. Maintain an emergency stop for active workflows.**
**89. Support revocable per-tool and per-task permissions.**
**90. Verify actions remain within the user's original intent.**

#### Reliability and observability

**91. Expose current task state and the next planned action.**
**92. Record replayable execution traces for debugging.**
**93. Measure task success rather than counting tool calls.**
**94. Detect loops, stalled tasks, and repeated failures.**
**95. Run preflight checks before long workflows.**
**96. Use checkpoints and compensating actions when partial workflows fail.**
**97. Test agent behavior against adversarial and ambiguous tasks.**
**98. Track regressions across agent versions and tool changes.**
**99. Report uncertainty and partial completion honestly.**
**100. Explain why the agent stopped or escalated.**

#### User experience and collaboration

**101. Let users hand off tasks and return to completed results.**
**102. Show progress without overwhelming users with low-value updates.**
**103. Allow users to interrupt, redirect, or revise active tasks.**
**104. Deliver finished artifacts such as reports, spreadsheets, code changes, and organized files.**
**105. Support approval queues for actions needing human review.**
**106. Keep conversations and task workspaces connected.**
**107. Offer transparent controls for autonomy level and permitted actions.**
**108. Notify users when a task needs input or is complete.**
**109. Support collaboration with shared task state and clear ownership.**
**110. Make agent limitations, unavailable tools, and required permissions discoverable.**

### Agent comparison rules from this point forward

- Compare agent systems, not just base language models. A capability counts only when the agent can complete the end-to-end task.
- Include hosted agents, local agents, coding agents, research agents, browser agents, desktop/computer-use agents, personal assistants, workflow agents, and multi-agent platforms.
- For each gap, record: capability, concrete competitor example, evidence URL and date, OneBrain status, proposed flag, dependencies, permission model, acceptance test, result, and commit.
- Distinguish an agent that can describe an action from one that can actually execute and verify it.
- Distinguish a tool integration from a reliable multi-step workflow using that tool.
- Test recovery, interruption, partial failure, changed instructions, and duplicate-action prevention—not only the happy path.
- Preserve local-first operation and no-unapproved-external-API constraints. If a competitor relies on a cloud service, record that dependency instead of silently making it a OneBrain requirement.
- Keep hardware only when directly relevant to agent operation, such as local inference, sensors, robot control, or edge execution.
- Future comparison passes should prioritize new agent architecture similarities and new agent capability gaps. Do not continue adding generic hardware inventory entries.

This section adds 110 agent-specific capability gaps as candidates for verification. It supersedes the previous broad hardware-centric scope for future comparisons; it does not erase the historical hardware audit already recorded above.

## 1BJ — Full-Stack AI Agent Comparison Framework

### Purpose and scope

This section establishes a permanent, end-to-end comparison framework for OneBrain against other AI agents and agent platforms. The comparison covers the complete system: the intelligence inside the agent, the model and context interfaces, prompts, harness, tools, network, data, training and learning, runtime, safety, and user-facing product. It is not limited to the model or to the agent harness.

The framework has two independent goals:

1. Identify capabilities demonstrated by other agent systems that OneBrain does not yet demonstrate, with evidence and reproducible tests.
2. Develop alternative OneBrain implementations that achieve the useful capability without automatically copying another system's architecture, dependencies, or trade-offs.

A capability listed below is a comparison target, not a claim that every competing agent has it or that OneBrain definitively lacks it. Record implementation status as **verified**, **partially verified**, **not demonstrated**, **not applicable**, or **unknown**. Do not mark a capability complete from documentation alone when it requires working behavior.

### The 20 comparison layers

#### 1. Core intelligence and decision-making
Compare reasoning, inference, decomposition, abstraction, uncertainty handling, causal reasoning, decision policies, goal selection, contradiction handling, self-correction, and the separation of facts from hypotheses.

Candidate capability gaps to investigate: calibrated uncertainty; explicit evidence tracking; causal and counterfactual reasoning; independent verification; recognition of underspecified tasks; deciding when not to act; and detecting when additional reasoning is no longer useful.

Potential OneBrain directions: explicit evidence-bearing state; competing candidate solutions; confidence derived from evidence and tests rather than fluent wording; bounded iterative reasoning; and a distinct verification process.

#### 2. Model and internal architecture
Compare transformer and non-transformer models, hybrid systems, symbolic and neural components, retrieval-based reasoning, state-space approaches, recurrent processing, structured representations, model routing, and model-independent agent interfaces.

Candidate gaps: interchangeable model backends; capability-aware routing; model fallback; local model selection; structured internal state; and graceful operation when a preferred model is unavailable.

Potential OneBrain directions: keep the agent contract independent of the inference engine; allow multiple internal reasoning mechanisms; and evaluate alternatives by task performance, latency, resource use, and reliability.

#### 3. Context construction and compression
Compare context-window management, context selection, summarization, compression, retrieval, truncation policies, context prioritization, source provenance, and preservation of critical instructions.

Candidate gaps: relevance scoring; loss-aware compression; preservation of exact constraints; context conflict detection; context expiry; source-linked summaries; and recovery of omitted details.

Potential OneBrain directions: a structured context ledger with provenance, priority, expiry, and reconstruction references; test whether compressed and full context produce equivalent task-relevant decisions.

#### 4. Prompts and instruction systems
Compare system, developer, user, and tool instructions; prompt templates; prompt libraries; prompt routing; prompt composition; dynamic instruction selection; prompt versioning; prompt testing; and defense against conflicting or malicious instructions.

Candidate gaps: reusable prompt packages; instruction precedence enforcement; prompt regression tests; prompt injection classification; context-specific prompt assembly; and auditable prompt changes.

Potential OneBrain directions: compile prompts into typed, inspectable instruction objects; separate trusted policy from untrusted content; version every prompt; and test prompt behavior against adversarial and ordinary cases.

#### 5. Agent harness and orchestration
Compare the execution loop surrounding the model: observe, interpret, plan, choose, call, inspect, continue, stop, and report. Include state machines, event loops, orchestration graphs, checkpoints, retries, cancellation, and handoffs.

Candidate gaps: resumable runs; explicit lifecycle states; cancellation propagation; bounded retries; step-level deadlines; interruption handling; and deterministic replay of recorded runs.

Potential OneBrain directions: a small explicit execution kernel with typed states, durable checkpoints, event-driven transitions, and a policy gate before side effects.

#### 6. Tools, plugins, and integrations
Compare tool discovery, registration, schemas, argument validation, tool selection, invocation, output parsing, tool permissions, connector lifecycle, plugin isolation, and integration testing.

Candidate gaps: dynamic tool discovery; schema negotiation; tool health checks; capability-based selection; tool version compatibility; structured error recovery; and verification that a tool's claimed action actually occurred.

Potential OneBrain directions: capability manifests, typed tool contracts, least-privilege grants, isolated adapters, and post-action verification. Distinguish a listed integration from a tested end-to-end workflow.

#### 7. Network and external connectivity
Compare web search, browsing, HTTP/API access, remote services, messaging, peer-to-peer communication, distributed execution, network policy, offline behavior, and data transfer controls.

Candidate gaps: source-aware web retrieval; network allowlists; offline queues; connection recovery; rate-limit handling; remote-service health monitoring; and clear disclosure of which operations require external services.

Potential OneBrain directions: local-first network broker, explicit per-connector permission, provenance-preserving retrieval, optional connectivity, and no silent external API dependency. Record every cloud dependency and provide an offline alternative where feasible.

#### 8. Memory and continuity
Compare working, episodic, semantic, procedural, user, project, and organizational memory; memory creation, retrieval, consolidation, correction, expiry, deletion, and privacy boundaries.

Candidate gaps: memory provenance; confidence and contradiction tracking; scoped memory; user correction workflows; retention policies; task resumption; and separation between temporary context and persistent memory.

Potential OneBrain directions: typed memory records with source, scope, timestamp, confidence, retention, and correction history; retrieve only memory relevant to the current task and permission scope.

#### 9. Planning and task execution
Compare goal interpretation, task decomposition, dependency graphs, scheduling, plan revision, progress tracking, parallel work, deadline handling, and completion criteria.

Candidate gaps: dependency-aware planning; plan validation; dynamic replanning; long-running task checkpoints; resource budgets; parallel subtask execution; and explicit completion proofs.

Potential OneBrain directions: plans as executable, inspectable graphs with preconditions, postconditions, dependencies, budgets, and recovery paths.

#### 10. Skills and specialist capabilities
Compare reusable skills, agent profiles, specialist subagents, instruction bundles, workflow templates, domain-specific tools, skill discovery, skill installation, and skill versioning.

Candidate gaps: portable skill format; skill dependency resolution; skill compatibility tests; safe skill updates; skill isolation; and automatic selection based on demonstrated capability.

Potential OneBrain directions: skills as signed, versioned capability packages with explicit inputs, outputs, permissions, tests, and resource limits.

#### 11. Training, adaptation, and learning
Compare pretraining, supervised fine-tuning, preference optimization, reinforcement learning, tool-use learning, feedback-driven adaptation, online learning, continual learning, and runtime adaptation. Separate model training from learning that occurs during agent operation.

Candidate gaps: user-approved feedback capture; task outcome learning; policy improvement from verified results; regression protection; rollback of harmful adaptations; and clear separation of private user memory from global model updates.

Potential OneBrain directions: begin with auditable non-weight-changing adaptation—memory, policies, skill selection, and verified workflow improvements—before considering model-weight updates. Require evaluation and rollback for every persistent change.

#### 12. Data, retrieval, and knowledge
Compare file ingestion, document parsing, databases, search indexes, vector retrieval, knowledge graphs, structured records, citations, source ranking, deduplication, and data freshness.

Candidate gaps: multi-format ingestion; incremental indexing; source conflict resolution; freshness detection; permission-aware retrieval; exact quotation traceability; and answer-to-source verification.

Potential OneBrain directions: a unified retrieval interface over local files and approved connectors, with provenance and access controls preserved through every transformation.

#### 13. Multimodal perception and interaction
Compare image, audio, speech, video, document, spatial, and sensor inputs; modality conversion; cross-modal grounding; temporal alignment; and multimodal output generation.

Candidate gaps: synchronized audio/video understanding; visual state tracking; document layout understanding; modality-specific uncertainty; and cross-modal evidence linking.

Potential OneBrain directions: modality adapters that produce a shared time-stamped, source-linked event representation while retaining access to original evidence.

#### 14. Browser and computer control
Compare browser automation, desktop control, terminal use, file operations, application interaction, visual grounding, keyboard/mouse control, UI state inspection, and action verification.

Candidate gaps: robust element identification; visual fallback when selectors fail; multi-application workflows; session recovery; safe file operations; and verification after every consequential UI action.

Potential OneBrain directions: an observation-action-verification loop with scoped permissions, previews for destructive actions, and recorded evidence of the resulting UI state.

#### 15. Multi-agent coordination
Compare delegation, role assignment, agent discovery, communication protocols, shared state, task negotiation, consensus, conflict resolution, parallel execution, and supervisor patterns.

Candidate gaps: interoperable agent messages; explicit delegation contracts; subagent permission inheritance; shared task ledgers; duplicate-work prevention; disagreement resolution; and accountable result aggregation.

Potential OneBrain directions: treat each subagent as an untrusted capability-bounded worker; require typed task contracts, provenance-bearing outputs, and independent verification before accepting results.

#### 16. Security, privacy, and permission control
Compare identity, authentication, authorization, secret handling, sandboxing, isolation, prompt-injection defense, data-loss prevention, audit logs, approval gates, and tenant/user separation.

Candidate gaps: per-tool permission scopes; secret redaction; untrusted-content boundaries; action previews; revocable grants; secure credential storage; and audit trails that identify the actor and authority behind each action.

Potential OneBrain directions: default-deny capabilities, short-lived grants, isolated execution, explicit human approval for irreversible actions, and private per-user data boundaries.

#### 17. Evaluation, verification, and observability
Compare task benchmarks, live evaluations, tool-call accuracy, success criteria, traces, logs, metrics, replay, regression tests, failure classification, and human review.

Candidate gaps: end-to-end agent benchmarks; reproducible environment snapshots; trace inspection; task-level success verification; failure clustering; and measuring unnecessary actions, not just successful outcomes.

Potential OneBrain directions: every agent run emits a structured trace linking request, plan, prompt version, model, context sources, tool calls, permissions, observations, verification, and final outcome.

#### 18. User experience and collaboration
Compare chat, voice, notifications, progress views, approval interfaces, shared workspaces, handoff, personalization, accessibility, and user correction.

Candidate gaps: live progress and cancellation; approval queues; resumable conversations; cross-device continuity; clear source inspection; accessible multimodal controls; and user-editable memory and automation settings.

Potential OneBrain directions: one consistent interaction model across platforms, with transparent task status, clear permission prompts, and user control over persistence and autonomy.

#### 19. Runtime, deployment, and reliability
Compare local and hosted execution, model serving, resource scheduling, concurrency, streaming, process supervision, crash recovery, updates, installation, and platform support.

Candidate gaps: stable background operation; resource-aware scheduling; graceful shutdown; crash-safe checkpoints; model/runtime compatibility checks; health monitoring; and reliable upgrades with rollback.

Potential OneBrain directions: a supervised local runtime with explicit resource budgets, restart-safe state, modular model serving, and platform-specific packaging around one shared agent contract.

#### 20. Agent lifecycle and ecosystem
Compare installation, onboarding, configuration, identity, updates, extensions, skill distribution, version compatibility, migration, backup, export, and removal.

Candidate gaps: reproducible installation; configuration migration; extension compatibility checks; signed update verification; portable agent profiles; user-controlled export; and clean uninstall behavior.

Potential OneBrain directions: a versioned agent manifest, signed extension packages, reversible migrations, exportable user data, and a clear separation between shared application files and private user state.

### Cross-layer capability comparisons

In addition to the 20 layers, compare capabilities that span the whole system:

- End-to-end task completion from an ordinary request to a verified result.
- Long-running work that survives process restarts, device restarts, and temporary network loss.
- Background and event-triggered operation with user-defined schedules and conditions.
- Human-in-the-loop approval, escalation, correction, and takeover.
- Reversible execution, rollback, and compensating actions after partial failure.
- Transaction-like execution for workflows that change multiple files, records, or services.
- Idempotency and duplicate-action prevention when retries occur.
- Agent portability across models, runtimes, operating systems, and tool providers.
- Interoperability with external agents and agent communication protocols.
- Delegated work with scoped authority, deadlines, budgets, and verifiable deliverables.
- Adaptive autonomy: selecting the least authority and autonomy necessary for a task.
- Proactive monitoring and notification without unauthorized action.
- Personalization that respects user control, privacy, and memory scope.
- Offline-first behavior and graceful degradation when optional services are unavailable.
- Transparent provenance for decisions, retrieved information, and external actions.
- Recovery from ambiguous instructions, conflicting goals, tool errors, and unexpected environmental changes.

### Required comparison record for every candidate capability

Every new comparison entry must contain:

1. **Capability:** the concrete behavior being evaluated.
2. **Layer:** one or more of the 20 layers above.
3. **Agent examples:** named systems that demonstrate it, where evidence is available.
4. **Evidence:** source URL, access date, and the specific documented or observed behavior.
5. **OneBrain status:** verified, partially verified, not demonstrated, not applicable, or unknown.
6. **Gap:** what is missing or unproven, stated narrowly.
7. **Alternative implementation:** at least one viable OneBrain design that may differ from the competing design.
8. **Flag or component:** the proposed implementation unit and its dependencies.
9. **Permissions and risks:** data access, network access, side effects, and approval requirements.
10. **Acceptance test:** a reproducible test with expected results and failure cases.
11. **Evidence of completion:** test output, trace, or observed end-to-end result.
12. **Decision:** implement, defer, reject, or investigate further, with rationale.

### Permanent research and implementation rules

- Continue expanding this framework with new agent capabilities; do not treat these 20 layers as a closed list.
- Research actual agent products and open-source agent projects, not only model families.
- Compare complete systems as well as individual components: prompts, harnesses, tools, network, memory, training, runtime, and user experience all count.
- Do not claim that a competitor has a feature without evidence. Do not claim OneBrain lacks a feature solely because it is absent from a short description; inspect the repository and test it.
- Mark unverified items as unknown or not demonstrated. Keep candidate gaps separate from confirmed implementation gaps.
- For every useful capability, investigate at least one alternative architecture that could achieve the same outcome.
- Prefer local-first, private, modular implementations. Clearly label optional cloud services and external APIs; never silently introduce them as mandatory dependencies.
- Do not confuse training-time improvements with inference-time agent capabilities. Track both when relevant.
- Do not confuse model intelligence with harness behavior, tool availability, or product packaging. Record which layer actually supplies each capability.
- Require end-to-end acceptance tests for claims about working agents. Unit tests and documentation alone do not prove a complete workflow.
- Include failure, interruption, recovery, security, permission, and adversarial-input tests—not only successful demonstrations.
- Link every accepted implementation gap to its proposed flag/component, test, result, and commit.
- Keep the existing historical comparison sections intact. Add new work as new sections rather than rewriting or renumbering prior records.

This framework broadens the ongoing comparison from agent-facing features alone to the entire AI-agent stack, from internal intelligence and model architecture through prompts, harnesses, tools, networks, learning, and the deployed user experience.
