# Four Goals of Intelligence Development

This roadmap defines four capability goals for **my-ai**. They are comparative development targets, not claims that intelligence is a single score.

## The four goals

1. **Terrible amateur human** — a baseline system that can perform simple tasks but is unreliable, has shallow knowledge, forgets context, and needs frequent guidance.
2. **Professional human** — a capable specialist that can reliably complete demanding work in its areas of competence, explain its reasoning, use tools, learn from feedback, and recognize its limits.
3. **Superhuman** — a system that measurably outperforms the strongest relevant human experts on clearly defined tasks, while maintaining reliability and safety.
4. **Godlike (speculative)** — a hypothetical upper-bound goal representing extraordinarily broad, deep, fast, and reliable capability. This is not a scientific category, guarantee, or assumption that a system can know everything or act without limits.

A system may reach different levels in different domains. Every claim must be tied to measurable evaluations.

## 1. Progression graph

```mermaid
flowchart TD
  A["1. Terrible amateur human"] --> B["2. Professional human"]
  B --> C["3. Superhuman"]
  C --> D["4. Godlike (speculative)"]
  A --- A1["Basic task completion"]
  A --- A2["Short context and weak recall"]
  A --- A3["Frequent mistakes"]
  B --- B1["Expert domain performance"]
  B --- B2["Reliable long-term memory"]
  B --- B3["Structured reasoning and planning"]
  C --- C1["Verified expert-level outperformance"]
  C --- C2["Rapid cross-domain transfer"]
  C --- C3["Novel discoveries and inventions"]
  C --- C4["High reliability at scale"]
  D --- D1["Broad capability across domains"]
  D --- D2["Deep causal/world models"]
  D --- D3["Exceptional scientific and engineering discovery"]
  D --- D4["Robust long-horizon planning under oversight"]
```

## 2. Capability map

The following systems contribute to progress across all four goals:

- **Learning:** acquire skills from data, examples, interaction, feedback, and experimentation.
- **Reasoning:** deduction, induction, abduction, mathematics, causal reasoning, uncertainty handling, and multi-step problem solving.
- **Memory:** working context, episodic history, semantic knowledge, procedural skills, retrieval, consolidation, and forgetting controls.
- **World model:** represent objects, agents, environments, time, physical constraints, cause and effect, and possible future states.
- **Perception:** understand text, images, audio, video, spatial information, and sensor input.
- **Communication:** understand intent, ask useful clarifying questions, explain results, and collaborate.
- **Planning and agency:** decompose goals, select tools, monitor execution, recover from failure, and request approval for consequential actions.
- **Creativity:** generate, combine, test, and refine new hypotheses, designs, explanations, and solutions.
- **Metacognition:** estimate confidence, detect uncertainty, identify limitations, and choose when to verify or ask for help.
- **Self-improvement:** inspect performance, identify weaknesses, propose changes, run isolated tests, compare versions, and retain only validated improvements.
- **Knowledge quality:** track provenance, distinguish evidence from assumptions, detect contradictions, and update stale information.
- **Efficiency:** use compute, memory, energy, and latency effectively; scale only when measured benefits justify the cost.
- **Safety and oversight:** enforce permissions, protect private data, resist manipulation, preserve audit trails, and require human approval for irreversible or high-impact actions.

## 3. Four-goal capability matrix

| Capability | Goal 1: Amateur | Goal 2: Professional | Goal 3: Superhuman | Goal 4: Godlike (speculative) |
|---|---|---|---|---|
| Learning | Learns simple patterns | Learns complex skills reliably | Learns faster and transfers better than experts on measured tasks | Extremely broad, continual learning with minimal loss |
| Reasoning | Short, brittle steps | Strong multi-step and domain reasoning | Consistently exceeds expert benchmarks | Exceptional reasoning across unfamiliar domains |
| Memory | Short and inconsistent | Persistent, searchable, organized | Large, accurate, context-sensitive recall | Broad, coherent memory with strong relevance control |
| World model | Basic associations | Useful causal and temporal models | More predictive and accurate than expert human models in tested domains | Highly general predictive models, with uncertainty represented |
| Perception | Limited modalities | Competent multimodal understanding | Outperforms experts on defined perception tasks | Robust understanding across diverse environments |
| Planning | Needs step-by-step direction | Completes complex projects | Plans better across long horizons in tested settings | Handles very long-horizon plans while respecting constraints |
| Creativity | Recombines familiar ideas | Produces useful original work | Produces discoveries or designs beyond expert baselines | Generates and validates major advances across fields |
| Self-correction | Notices obvious errors | Diagnoses and fixes many errors | Finds subtle failures and improves with validated experiments | Highly effective automated research under strict governance |
| Reliability | Frequent failures | Predictable within known limits | Better than expert baselines, including edge cases | Extremely robust; residual uncertainty remains explicit |
| Autonomy | Requires close supervision | Executes approved workflows | Handles complex delegated work within boundaries | Broad autonomy is only a hypothetical capability; oversight remains required |

## 4. Engineering architecture

```mermaid
flowchart TB
  I["Inputs: text, image, audio, video, tools"] --> P["Perception and encoding"]
  P --> W["Working context"]
  W <--> M["Persistent memory and retrieval"]
  W <--> K["Knowledge, evidence and provenance"]
  W --> R["Reasoning and world model"]
  R <--> S["Skills and specialist modules"]
  R --> PL["Planning and tool orchestration"]
  PL --> V["Execution with permissions"]
  V --> O["Observed outcomes and feedback"]
  O --> L["Learning and evaluation"]
  L --> M
  L --> S
  L --> R
  L --> Q["Versioned improvement proposals"]
  Q --> T["Isolated tests and safety checks"]
  T -->|validated and approved| R
  T -->|failed| O
  G["Policy, privacy, oversight and audit"] -. governs .-> PL
  G -. governs .-> T
```

This is a functional map, not a mandate to use a particular model family. Components should be selected through experiments and integrated into a coherent system.

## 5. Development and verification loop

```mermaid
flowchart TD
  A["Observe real task performance"] --> B["Collect failures and evidence"]
  B --> C["Identify the limiting capability"]
  C --> D["Form a specific hypothesis"]
  D --> E["Design a controlled experiment"]
  E --> F["Run baseline and candidate"]
  F --> H["Measure quality, reliability, cost and latency"]
  H --> I{"Does the candidate improve without regressions?"}
  I -->|Yes| J["Review safety and reproducibility"]
  J --> K{"Approved?"}
  K -->|Yes| L["Version and integrate"]
  K -->|No| M["Keep experimental; do not promote"]
  I -->|No| N["Record failure and revise hypothesis"]
  N --> D
  L --> A
  M --> A
```

Never let an unverified self-modification silently replace the approved system. Keep experimental versions isolated, preserve rollback capability, and require human approval for consequential changes.

## 6. Benchmarks for each goal

Use task suites with held-out tests, reproducible conditions, and strong human baselines. Report results by domain rather than collapsing everything into one score.

- **Goal 1 — Amateur baseline:** complete simple instruction-following, retrieval, arithmetic, classification, and short planning tasks; measure basic accuracy, task completion, and error rate.
- **Goal 2 — Professional:** compare against qualified practitioners on realistic domain tasks; measure correctness, completeness, time, calibration, tool use, and recovery from mistakes.
- **Goal 3 — Superhuman:** pre-register evaluations and compare against strong expert panels or established expert-level benchmarks; require statistically meaningful outperformance, replication, and no unacceptable reliability or safety regression.
- **Goal 4 — Godlike (speculative):** do not label this as achieved by a single benchmark. Track breadth, transfer to genuinely unfamiliar tasks, scientific discovery, long-horizon reliability, robustness, and efficient resource use. Treat it as an open research horizon.

For every benchmark, record: task definition, dataset provenance, contamination controls, human baseline, candidate version, sample size, confidence intervals, failure cases, compute/energy cost, and independent replication status.

## 7. Recommended implementation order

1. Establish a reproducible baseline and evaluation harness.
2. Make core task execution and tool permissions reliable.
3. Build working context and persistent memory with retrieval and provenance.
4. Improve reasoning, uncertainty estimation, and verification.
5. Build explicit world-model and causal-reasoning evaluations.
6. Add multimodal perception and cross-domain transfer tests.
7. Add planning, execution monitoring, and safe recovery.
8. Build isolated learning and self-improvement experiments.
9. Add version comparison, approval gates, audit logs, and rollback.
10. Expand capability only when measured improvements justify complexity and resource cost.

## 8. Principles

- Intelligence is multidimensional; do not treat one benchmark as proof of general intelligence.
- Separate demonstrated capability from speculation.
- Prefer measured improvements over claims, parameter counts, or architectural novelty.
- Test generalization on data and tasks not used for training or tuning.
- Track failures, uncertainty, compute cost, and safety alongside performance.
- Keep humans in control of permissions, deployment, and irreversible actions.
- A more capable system must also become more verifiable, secure, and controllable.

**Primary objective:** move through the four goals by building and testing the capabilities required at each stage—not by declaring a level achieved in advance.
