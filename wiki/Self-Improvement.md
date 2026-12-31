# Self-Improvement & Peer Sync

`node --run RSI` doesn't just start the web backend — it also starts an autonomous loop that improves the project's own trained skill networks, a direct peer-to-peer channel for sharing those improvements, and a couple of honest, boring performance/diagnostic pieces. This page documents all of it plainly, including exactly what it does and doesn't do, so nothing here is a surprise.

## RSI readiness: the harness and the thinking view

`node --run RSI` now runs the loop through **the RSI harness** (`scripts/rsi-harness.mjs`): the same cycle as below,
stage by stage (select, mutate or ask Kimi, sandbox, train, runner gate, exam gate, judge, scoreboard, publish), with
one log line per stage, every stage that runs something written as a Bun command, a dry-run mode
(`node --run rsi:once`, or `NEUROCLAW_SELF_IMPROVE_PUSH=0`), the `NEUROCLAW_SELF_IMPROVE=0` kill switch, and a hard
refusal to push to `main`/`master`. With `--agent kimi` (or `NEUROCLAW_RSI_AGENT=kimi`), Kimi proposes the
hyperparameters, bytes in and out through the zip-loop translator (`scripts/rsi-kimi.mjs`; a local tiny stub Kimi
when Moonlight is not on the machine).

Everything it does, and everything the AI does in chat, rolls into **the thinking view**: command neurons firing and
the commands they issue, Bun commands, zip archives and Zip I/O chunks as they are *before* compression, Kimi's bytes,
and the harness's stages. Open `/thinking` on the server, the Thinking panel under a chat turn's thinking bubble,
`node --run thinking` in a terminal, or `node --run chat` (shown above each reply).

How to run it, what each gate checks, and today's blockers: [docs/RSI_READINESS.md](../docs/RSI_READINESS.md).

**All five targets train in this repo's own code.** Four of them used to train through
`extension-builder/pytorch_trainer.py` (python3 + torch), which was removed (no third-party code). They now train
through `extension-builder/readout_trainer.mjs`: the same tanh readout model, the same Adam step and the same line
protocol, written with Node built-ins. A target whose trainer is missing is still left out (and named) rather than
scored a fake 0.

## The self-improvement loop (`scripts/self-improve.mjs`)

Every 30 minutes by default (configurable via `NEUROCLAW_SELF_IMPROVE_INTERVAL_MS`), the loop:

1. **Picks a target** from a fixed whitelist of this project's own skill-training scripts — currently `build-physics-chemistry-network.mjs`, `train-coding-skills.mjs`, `build-main-network.mjs` (project-source/pronunciations), `build-self-knowledge-network.mjs` (the wiki + session scripts), and `build-capability-exam-network.mjs` (see the capability exam section below). This is real training: exact hand-derived gradients and an Adam step in `extension-builder/readout_trainer.mjs` (or the mesh's own `trainDefinitions()` for the exam network) — never a simulated or fabricated result.
2. **Mutates its hyperparameters** — an evolution-strategy-style perturbation of the current best-known epochs/learning-rate/tolerance, the same algorithm family as `trainDefinitionsRandomSearch()` elsewhere in this repo.
3. **Trains the candidate in a sandbox** — a throwaway `git worktree` checked out fresh from the current commit, with its own freshly built `dist/`. The live server's own working directory is never touched.
4. **Judges the result** three ways, all required:
   - Did the candidate's real trained accuracy strictly beat the current best? (Ties don't count — "better than the original" means strictly better.)
   - Does the runner that actually executes skills still pass its own test suite (`test/smoke.mjs`) against it? A skill improvement that breaks the runner is rejected regardless of its accuracy score.
   - **Does the candidate's own sandbox pass the capability exam?** — a completely fresh, randomly-generated, cross-domain test (see below), regenerated from scratch for every single gate check, run against `EXAM_PASS_THRESHOLD` (default `0.15`, tune with `NEUROCLAW_EXAM_PASS_THRESHOLD`). This applies to *every* target's candidate, not just the exam network's own row — "when the agent tries to improve itself, it must go through that test to see if it's been improved."
5. **Rewards or punishes**: a candidate that passes all three checks becomes the new best, gets recorded in `extension-builder/self-improvement-scoreboard.json` (including its exam score and pass/fail), and gets pushed straight to `beta` (configurable via `NEUROCLAW_SELF_IMPROVE_TARGET_BRANCH`) — **directly, with no human review step** — never to this session's own active development branch, which stays untouched either way. A candidate that fails any check is discarded — the "negative feedback" is exactly that: the attempt is logged to the scoreboard's history as a punished attempt, and the loop tries again next cycle from the same last-known-good hyperparameters, nothing silently dropped.

  **`main` vs `beta`:** an earlier version of this pushed straight to `main` with no gate in front of it at all ("not beta, but to git") — now that a real capability-exam gate stands between a candidate and a reward, accepted candidates land on a dedicated `beta` branch instead. Point a second `node --run RSI` checkout at `beta` (`git checkout beta`) to run it as a live sandbox: `scripts/update-check.mjs`'s existing fast-forward auto-pull picks up every exam-gated improvement automatically, with no separate deploy step. `skill-agent.mjs` and `skill-drill-agent.mjs` follow the same rule: their branch (`NEUROCLAW_SELF_IMPROVE_BRANCH`) defaults to `beta`, `main`/`master` are refused even when named, and `NEUROCLAW_SELF_IMPROVE_PUSH=0` makes them dry runs too.

**Turn it off** entirely with `NEUROCLAW_SELF_IMPROVE=0`.

## The capability exam (`scripts/capability-exam.mjs`) — "a test that can't be cheated"

Every self-improve.mjs candidate, for every target, has to clear this exam before it's rewarded. It's designed around one constraint: it must be cheap to *generate* and *grade*, but genuinely hard to guess — "hard proofs which you know the answers to so it's really easy to check and make but really hard to solve."

- **Completely random questions, completely random order, every single time.** `generateExam()` draws fresh questions from every domain and shuffles them (a real Fisher-Yates shuffle, not a biased sort comparator) on every call — nothing is cached, seeded from a file, or reused between exam attempts.
- **Six real domains**, each its own pure generator under `scripts/exam-generators/`, every question backed by a real closed-form formula this JS runtime actually evaluates (never fabricated, never an external API call — the same "NO EXTERNAL APIS" constraint the rest of this project holds elsewhere):
  - `arithmetic.mjs` — real arithmetic facts (shared with `skill-drill-agent.mjs`'s own math drilling).
  - `chemistry.mjs` — molar mass over a real periodic-table subset ("molecules, atoms").
  - `astrophysics.mjs` — Schwarzschild radius and escape velocity with real physical constants ("really big stuff like black holes").
  - `optics.mjs` — photon energy and the thin-lens equation ("light, computation").
  - `quantum-computing.mjs` — qubit measurement probability, basis-state counts, Grover-iteration counts ("quantum science, computation, quantum computation").
  - `digital-logic.mjs` — base conversion, boolean gates, address-bus width ("chip design... computation").
- **Grading** (`gradeAnswer()`) is an exact string match or a numeric comparison within a small relative tolerance — forgiving harmless formatting differences, not wrong answers.
- **`build-capability-exam-network.mjs`** is what actually "takes" the exam. **v1** routed straight to `pytorch_trainer.py`'s flat `tanh(W . input + b)` contract — one linear layer, 32 learnable numbers total — and it genuinely could not clear the gate: real runs measured 0% held-out accuracy every time, the same known ceiling `train-coding-skills.mjs`'s own doc comment already describes for a single-readout linear transform asked to fit many *different* input/target pairs at once. **v2** ("you have the hyperdimensional thinking and the non-linear thinking, right?") routes through `HyperDimensionalEngine.trainDefinitions()` instead (`models && skills/core/onebrain.ts`, Section 4) — a real, distinct mechanism already used elsewhere in this project: each exam question clamps a *dedicated per-domain drive neuron* to the question's embedding, the *whole mesh settles* through several steps of real all-to-all, non-linear (tanh) propagation, and a *dedicated per-domain readout neuron* is delta-rule-adjusted from every other neuron's resulting state — real cross-neuron capacity (up to `(neuronCount - 1) x dimensions` learnable weights per domain), not a single linear map from the raw input. Held-out evaluation reuses the exact same `settle()` dynamics without the weight-adjustment step, on a second, disjoint, freshly-generated batch.
- The gate itself (`runCapabilityExamGate()` in `self-improve.mjs`) re-runs this whole exam fresh, inside the candidate's own sandbox, for every cycle regardless of which target is being trained.
- **How an answer is graded (since 2026-12-21).** Each readout spells its answer one character per dimension (`scripts/exam-answer-codec.mjs`); the readout is decoded back to text and graded by the exam's own `gradeAnswer()` (exact, or a number within 1%). Before, the readout was compared to `embedText(answer)` within the training tolerance, which was broken both ways: 93.7% of correct answers had an unreachable target (a component of exactly ±1.0), different answers shared one target (`"33"`, `"51"` and `"3"` hash to the same vector), and the tolerance was a hyperparameter the loop itself mutates. The questions, the grader and the 0.15 threshold are unchanged.
- **Honest current state:** v2 is genuinely more expressive than v1 (confirmed by hand: the same mechanism converges on a couple of hand-picked definitions given enough epochs), but real multi-domain training at its current default hyperparameters still measures 0% held-out accuracy — it has not yet found a convergent setting for 18 simultaneous, wildly different questions. That's not a dead end the way v1's fixed 32-parameter ceiling was: it's exactly the search problem `self-improve.mjs`'s own evolution-strategy hyperparameter mutation (`mutateHyperparams()`) exists to solve over many cycles, by trying different epoch counts, learning rates, and tolerances until one actually converges.

**Graphed** on `/app/self-improvement`: "Capability exam: pass rate & average score" — the cumulative pass rate and average score across every gated attempt, from every target.

## The goal, the RSI icon and the two graphs (top of `/app/self-improvement`)

- **RSI icon** (`interface/rsi-icon.ts`, also `GET /rsi-icon.svg?goal=60`): the AI in its box sends a wave out into a bubble that holds the better AI. The bigger the goal, the taller the wave and the bigger the bubble.
- **Goal**: the exam score you want the AI to reach (1 to 100%), with your own words for it. It sizes the icon and is the dashed line on the second graph. It does not change how the loop judges a try. Until you set one it is the exam bar every try already has to pass. Saved as `rsi-goal.json` in the data folder.
- **Better at making itself better**: of its last 20 tries at improving itself (loop cycles, skill drills, daily improvements), the share that worked. Rising means it is getting better at it. The headline compares now with the first 20 tries, once there are 40.
- **How good it is**: the average of its last 10 capability exams, each with new random questions. A crashed exam is not counted as a score.

Every try is written to `extension-builder/rsi-history.jsonl` (`scripts/rsi-history.mjs`, local, gitignored), because the scoreboard keeps only the last 20 tries of a target.

## Self-debug (`models && skills/core/self-debug.ts`, `interface/self-debug-routes.ts`)

The AI finds what goes wrong in a net, looks at the weights behind it, edits them a little, checks whether that was better or worse, and keeps going. It lives on the **Self-debug** tab of `/app/self-improvement`.

**The loop**

1. **Problems.** It runs the net's own declared (input → response) cases, plus repeated mistakes that recorded the right answer (`MistakeTracker`'s new optional `expected`). An answer is *correct* when it is the nearest of the known answers (the same test `respond()` uses) and *confident* when it is also a clear match (cosine ≥ 0.5 by default).
2. **See the weights.** `WeightEditor.view()` says which weights decide the output and what share of what the neuron hears each carries.
3. **Big input and history.** A ledger counts, per weight, how often it was a big share (≥ 25%) and whether edits to it were kept or undone. Candidates are ranked by share × the direction the error wants × how much the history trusts that weight.
4. **Edit.** Only through `WeightEditor.nudge()`: at most 0.1 per edit, refused for a frozen neuron, logged, undoable.
5. **Talk to itself.** Two voices. The debugger says what it sees and proposes; the critic re-measures with its own run and answers keep or undo. This is a structured review computed from the numbers, **not a language model**.
6. **Better or worse.** A round is kept only if the target improved, no case that was right turned wrong, and no other case got worse, judged both against the round's start and the run's start (so small harmless-looking steps cannot add up to a regression). Otherwise it is undone and checked weight by weight.
7. **Continue, and escalate.** Nudges shrink after a miss. Measured on a small net, nudging alone moves a case by about 1e-5 per round; when it stalls the loop **retrains on all cases at once** with the same engine call the Extension Builder's Train uses (`BuiltNet.trainCases()`, respects frozen neurons), and the critic judges that the same way, restoring the whole network state if it is rejected. In the first measured run this took total error 0.516 → 0.329 and made two cases clear matches, with nothing broken.
8. **Skills.** A *wrong* answer the weights cannot fix becomes a skill built with the Extension Builder (one neuron per script) and saved as `extension-builder/extensions/<name>.ext.json`, the format the server already loads at boot, so it takes effect on the next start. These files are gitignored: they can contain what someone typed. Two scripts that answer the same question differently are refused. The builder's training is reported truthfully per neuron (`trained`); it was measured **not** to converge for some sets of scripts, and a skill answers in chat by matching what was typed to a stored script either way, so convergence is reported, not required.
9. **Plugins.** After three or more skills it proposes a plugin: source generated only from a fixed template, vetted (only the two SDK imports, no I/O, no network, no `eval`), and installed **inactive** through `ExtensionManager` with provenance `self-debug`. It does nothing until the owner presses Approve.

**Safety.** It edits a net it is handed, never the live AI's own neurons. A net that is a live skill graft is only touched with `confirm: true`, and the background pass never touches one. The whole network state is captured first and restored if anything throws or the run ends with fewer right answers. One run at a time. Rounds, time, ledger (2000 weights) and saved runs (30) are all bounded.

**Routes** (owner, behind the normal gate): `GET /api/self-improvement/self-debug`, `GET .../sessions/:id`, `POST .../run`, `POST .../auto`, `POST .../plugins/:id/approve|deny`. State is kept in `<data folder>/self-debug/state.json`.

**Background pass.** Every 10 minutes (`NEUROCLAW_SELF_DEBUG_INTERVAL_MS`) it scores the nets that exist and debugs any with a weak or wrong answer. It costs a few reads when everything passes and nothing when no nets exist. Turn it off with `NEUROCLAW_SELF_DEBUG=0` or the switch on the tab.

**What it does not do.** It does not fix a thrown exception (those are listed in a run's report as things no weight can fix), and it edits only the weights into the net's output neuron.

## The skill-creation agent (`scripts/skill-agent.mjs`)

A separate autonomous agent from the self-improvement loop above — same engine, different job. Instead of tuning the hyperparameters of a fixed set of existing skill scripts, this one creates **new** skills from scratch, one research topic per cycle (45 minutes by default, `NEUROCLAW_SKILL_AGENT_INTERVAL_MS`):

1. **Research** — runs `ResearchPlugin.conductResearch()` (the same real memory/drive/web search + never-trust-one-source corroboration described in [[Plugins]]) against a topic drawn from a rotating pool (physics/chemistry/computation/AI research — explicitly no biology, matching this project's curriculum scope).
2. **Wiki** — writes up *only* the corroborated findings (2+ independent sources) as a new page under `wiki/`, explicitly disclosed as AI-generated with an honest explanation of what "verified" means. A topic that turns up nothing corroborated produces no page at all.
3. **Skill** — trains a real `@definishon` neuron from that page's actual content via genuine `torch.autograd` gradient descent.
4. **Share** — only if the skill converges *and* the runner gate (`test/smoke.mjs`) still passes, **five things** get published together to the same target branch as the self-improvement loop, and a lightweight notification (topic + slug only, never the page content) is broadcast to peers:

   | # | File | What it is |
   |---|------|------------|
   | 1 | `wiki/<slug>.md` | The sourced article — the corroborated research findings (and the skill itself is trained *from* this content) |
   | 2 | `extension-builder/extensions/<slug>.skill.json` | The compiled skill — quantized, the "binary" |
   | 3 | `extension-builder/extensions/<slug>.source.json` | The same skill, unquantized — the "source code" |
   | 4 | `test/skills/<slug>.test.ts` | An auto-generated regression test (does this artifact actually contain a real, trained neuron?) |
   | 5 | `extension-builder/drill-weights/<slug>.json` | Seeded here at zero, then kept "constantly improving" by the skill-drill agent below |

**Turn it off** with `NEUROCLAW_SKILL_AGENT=0`.

## The skill-drill agent (`scripts/skill-drill-agent.mjs`)

Artifact #5 above, made real: "an algorithm that you can run on your machine to constantly improve it... if it was a math skill, it would constantly spam it with math problems." A separate `node --run RSI` process (10 minutes by default, `NEUROCLAW_SKILL_DRILLS_INTERVAL_MS`) that:

1. **Picks a published skill** — least-recently-drilled first, rotating through whatever `skill-agent.mjs` has actually published on this machine.
2. **Classifies it** — right now exactly one concrete drill category is implemented, matching the math example above: topics that look like arithmetic/algebra/number theory get real, freshly-generated arithmetic problems (`scripts/drill-generators/arithmetic.mjs` — pure JS, no external API). Everything else falls back to a **generic** drill: a regression check that the skill still reproduces its own trained content. This project deliberately never calls out to an external LLM to invent held-out quiz material for arbitrary research topics (see "NO EXTERNAL APIS" throughout this page) — the generic fallback is the honest alternative, not a disguised version of the real thing.
3. **Measures real held-out accuracy** *before* drilling — a pure forward pass (`pytorch_trainer.py`'s `"op": "eval"`, no weight update) against a batch the current weights were never trained on.
4. **Continues training** on a second fresh batch (`"op": "train"`, resuming from the current weights via `initW`/`initB` — a genuine fine-tune, not a cold restart).
5. **Measures accuracy again** on a *third* fresh batch, never touched by steps 3 or 4.
6. **The judge**: only a strict accuracy improvement (same rule as `decideReward()` above) counts as real progress. A cycle that doesn't improve discards its weight update and keeps the previous best — but the attempt is still logged, win or not.
7. **On genuine improvement**, the updated weights are committed to `extension-builder/drill-weights/<slug>.json` and pushed straight to the same target branch as everything else — "when one model learns, they all learn": a `git pull` on any other install picks up the improved weights.

Every attempt (improved or not) is appended to the local, gitignored `extension-builder/skill-quality-history.json` — this is the data behind the **Self-Improvement dashboard** (the "Self-Improvement" nav item, `src/routes/app/self-improvement.tsx`, served from `GET /api/self-improvement/history`): one graph of real trained scores over time (`self-improve.mjs`'s own scoreboard), one graph of the cumulative pass rate of the improvement-test judge above (this agent's history). Both graphs are empty on a fresh install or with the relevant agent disabled — not an error, just nothing recorded yet.

**Turn it off** with `NEUROCLAW_SKILL_DRILLS=0`.

## Skills directly connected into live chat, not routed to a separate expert network

An architecture audit this session found a real gap: every trained skill's actual (trigger → response) content was reachable only two ways, both weak. Boot-time loading flattened it into one plain-text memory sentence per script ("When asked X, Y responds: Z"), and ordinary chat only ever consulted that memory as loosely-weighted background context for the reasoner (`ReasoningEngine`'s `recall` dependency) — a trained skill could influence a response, but never directly *be* the response, and its own trigger text was diluted by boilerplate wording around it before anything ever compared it to a live message.

This is fixed now, and deliberately *not* via a Mixture-of-Experts-style routing layer that picks between separate expert networks — that's the wrong shape for what was asked for here ("not the skill system, because the skill system connects skills directly into the rest of it, versus having a bunch of different neural networks solve different problems"). Instead:

- **`interface/web-server.ts`'s `rememberSkillScript()`** stores a trained skill's trigger (`userSays`) as the memory item's `content` — what actually gets embedded and matched — and its literal response as a new, separate `payload` field (`models && skills/core/long-term-memory.ts`), tagged `'skill-script'`. Previously the response was only recoverable by re-parsing a flattened sentence; now it's returned directly.
- **`loadSavedExtensions()`** now also loads `*.source.json` (what `skill-agent.mjs` actually publishes per skill — see the five things above) alongside the older `*.ext.json` format. Previously a skill-agent-published skill was silently never loaded into memory at boot at all.
- **`ChatBot.matchSkillMesh()`** (`src/server/bot-service.ts`) runs on every real chat message, ahead of the reasoner/hive fallback: it queries `LongTermMemory`'s real bag-of-words cosine similarity for the closest `'skill-script'` trigger, and if the match is genuinely confident (`SKILL_MATCH_THRESHOLD = 0.6` — chosen from real measured similarity scores: genuine paraphrases of a trigger scored 0.67–0.89, an unrelated query scored 0.29, against the same trigger set during development), returns that skill's trained response **verbatim**, short-circuiting the entire reasoner/hive path. Below the threshold, nothing changes — the message falls through to `plan`/`recall`/`solve` exactly as before.

This makes every skill `skill-agent.mjs` publishes (and every skill manually built/registered via the Extension Builder) something live chat can actually be directly answered by, for the first time — not just background text a heuristic reasoner might or might not use.

**"A test for the AI"**: every real chat message is itself a live trial of this. `src/lib/skill-mesh-metrics.ts` logs every attempt (matched or not, and its real similarity score) to the local, gitignored `extension-builder/skill-mesh-history.jsonl`. The Self-Improvement dashboard's third graph, **"Skill-mesh direct-answer rate"**, is the cumulative fraction of real messages a trained skill has directly answered, over time — genuinely continuous testing of whether this connection is actually working, not a one-off assertion.

## The conversation-learning agent (`scripts/conversation-learning-agent.mjs`)

The only one of these agents that learns from real usage instead of external research or existing skills — and the only one that is **never published anywhere**, structurally, not just by policy.

Every real (your message → its response) exchange gets appended locally to `extension-builder/conversation-log.jsonl` (gitignored — see [[Privacy-Policy]]). Every 20 minutes by default (`NEUROCLAW_CONVERSATION_LEARNING_INTERVAL_MS`), this agent reads that log and trains two real prediction directions via genuine gradient descent:

1. **Respond**: given your actual message, predict this agent's actual response to it.
2. **Anticipate**: given this agent's prior response, predict what you actually said next.

Both are trained from real local data, never fabricated. The result is written to a single local file (`extension-builder/extensions/conversation_learning.ext.json`, overwritten each cycle, gitignored) that the running server loads at boot like any other trained skill.

**This script has no code path capable of sending any of it anywhere**: it never calls the sandbox/publish helpers the other two agents use, never imports `peer-sync.mjs`, and only ever touches two gitignored local files. Conversation content stays on this machine by construction.

**Turn it off** with `NEUROCLAW_CONVERSATION_LEARNING=0`.

### Learning immediately, not on a 20-minute timer

The 20-minute loop above is a catch-up fallback now, not the primary path. `src/lib/conversation-learning-trigger.ts` fires a real training cycle **right after every real exchange**, called directly from `bot-service.ts` the moment a response is logged — you don't wait for the timer.

- **Fire-and-forget**: the chat response you already got back is never delayed by this. `triggerConversationLearning()` runs the cycle in the background and swallows any failure (e.g. a disk issue) rather than surfacing it to you. This cycle trains via `ExtensionBuilder.train()`'s JS delta rule — no PyTorch, no Python process, no install step — so it runs automatically out of the box; nothing here is an optional dependency to begin with.
- **Two locks, because two different processes can both try to train at once**: an in-process `learningInFlight` flag skips a trigger fired while this server's own last cycle is still running, and a real cross-process file lock (`extension-builder/conversation-learning.lock`, gitignored, `acquireLock()`/`releaseLock()` in `scripts/conversation-learning-agent.mjs`) stops the immediate trigger and the separate 20-minute background process from training at the same moment. A lock older than 10 minutes is treated as abandoned and reclaimed automatically, so a crashed process can never wedge learning shut. Either way, nothing is lost — `state.lastTrainedTurnAt` means the next cycle that *does* get the lock picks up whatever a skipped one missed.

### Personalized to you

There are no accounts and no multi-tenant separation in this project (see [[Privacy-Policy]]) — one install has exactly one conversation log. So everything this agent trains is shaped only by whoever actually talks to *this* instance, on *this* machine. That's real personalization for a single local install, not a shared/generic model: nobody else's conversations ever touch your trained state, and yours never touch anyone else's.

## Shared mesh learning (`models && skills/core/shared-mesh-sync.ts`) — opt-in

"When one person's agent learns, everyone's agent learns" — done with **weight changes, not conversations**.

**What the mesh learns from.** Everything the agent sees except the web, through one entry point, `UnifiedBrain.learnFrom(text, source)`: your messages and the agent's replies on every chat (not only the `recall` path — previously the default `solve` path never reached the mesh at all), corrections, and the prompting skills that apply to a message. A source of `"web"` is refused outright, and a reply built from a web-sourced prompting skill or the research/browser plugins (`metadata.usedWeb`) is not learned from — only your own message is. Feeding costs the same as it always has (about a second per byte on the live mesh, one-deep queue, newest wins), so under heavy use some inputs are superseded before they are streamed.

**Kept across restarts (always).** Before this, the mesh's learned weights were never saved — every restart threw its learning away. Now every install loads one committed starting network, `extension-builder/shared-mesh/base.json` (every install must start from the same weights, or neuron 5 on one machine has nothing to do with neuron 5 on another), then adds its own saved learning from the gitignored `extension-builder/shared-mesh-local/`. Saved every `NEUROCLAW_SHARED_LEARNING_INTERVAL_MS` (30 min).

**Shared (only with `NEUROCLAW_SHARED_LEARNING=1`, off by default).**
- Each sync pushes this install's own weight change — int8-quantised and gzipped, learned parameters only (no activations), for the 64-neuron block every install shares (neurons grafted by skills later stay local) — to `extension-builder/shared-mesh/deltas/<random-id>.json` on `main`. The push runs in a detached `scripts/shared-mesh-publish.mjs` process so the server never blocks on git.
- Other installs' delta files arrive through the normal git auto-pull and are merged by federated averaging: `core = base + own + Σ others / (installs + 1)`. What an install publishes is always `core − base − what it absorbed`, so nobody re-publishes anyone else's learning.
- Files from other installs are untrusted: wrong base, wrong shape, non-finite values, or steps bigger than `MAX_DELTA_ABS` are ignored.
- Only installs with push access to this repository can send; everyone who opts in can receive.

`NEUROCLAW_SHARED_MESH=0` turns the whole thing off (no base load, no local persistence). `node scripts/shared-mesh-base.mjs --force` regenerates the base — which invalidates every published delta, so only do it to start over.

## Peer sync (`scripts/peer-sync.mjs`)

GitHub is the backbone, but it's still a single point of coordination — if you want improvements to reach another running instance directly, without going through GitHub at all, peer sync does that:

- When a candidate is rewarded, the loop broadcasts the same small hyperparameter/score payload directly to any peers you've configured, over a plain TCP socket — in addition to (never instead of) the push to `main`. A peer that adopts an improvement pushes it to `main` itself and re-broadcasts it to its own peers, so it propagates through the whole mesh, not just one hop.
- Peers are configured locally, not auto-discovered: `NEUROCLAW_PEERS="host1:port1,host2:port2"` or a `extension-builder/peers.txt` file (one `host:port` per line, gitignored — deployment-specific). **Empty by default: a complete no-op until you configure at least one peer.**
- **The trust boundary is strict.** The only thing ever sent or accepted is a small JSON message: a target script name (checked against the same fixed whitelist as the local loop), three bounded numeric hyperparameters, and a score in `[0, 1]`. Nothing received from a peer is ever executed, evaluated, or written as code — a malicious or buggy peer can at most cause a future sandbox run to try different (still bounded) hyperparameters, never run arbitrary code. And a peer can never overwrite a better local result with a worse one: incoming scores are only ever adopted if they're a strict improvement over what's already there.

**Turn off the listener** with `NEUROCLAW_PEER_SYNC=0`.

## Process tuning (`scripts/process-tuning.mjs`)

Scoped deliberately to the server's own Node processes, never the host machine: libuv's threadpool size and Node's heap ceiling are sized to the machine's real CPU count and memory (instead of Node's conservative defaults), so training subprocesses and file I/O aren't artificially bottlenecked. This makes self-improvement cycles run faster on real hardware — it does not touch anything outside these processes.

## Startup diagnostics (`scripts/system-diagnostics.mjs`)

Printed once when `node --run RSI` starts: current memory pressure and the processes actually consuming it, read-only. **This is explicitly not a virus scanner** — it has no malware signature database and doesn't claim to detect anything malicious, only surfaces "this process is using an unusual amount of memory, might be worth a look." If something looks wrong, run a real antivirus/anti-malware tool. Nothing here is transmitted anywhere or modifies anything.

## Faster startup: the update check and the backend build run concurrently

Both `node --run dev` and `node --run RSI` used to run the update check (a network call — `git fetch`, up to a 15-second timeout, longer still if it auto-pulls) and the backend build (a pure CPU-bound `tsc` compile) one after the other, purely because the startup scripts called them as sequential steps — neither one actually depends on the other's result. `scripts/spawn-utils.mjs`'s `spawnAwait()` lets both scripts run them as two real concurrent child processes instead (`Promise.all(...)`), so the network call's latency is hidden behind the build instead of adding to it. The win scales with how slow or flaky your network is — on a fast connection it saves a second or two; on a slow one, it can save the whole multi-second fetch. Nothing about *what* either step does changed, only that they no longer block each other.

## See Also

- [[Privacy-Policy]] — exactly what data this leaves your machine, and when
- [[Terms]] — terms of use, including this autonomous behavior
- [[Home]] — project overview
