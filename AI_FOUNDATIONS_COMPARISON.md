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
