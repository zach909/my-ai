# The AI runner as plugins

Every step NeuroClaw takes to answer a message is a **loop plugin** (`plugin_manager/loop.ts`, kind `"loop"` in the one
`PluginHub`). Nothing about a reply is hard-coded in one long function any more: the runner and the brain are each a
chain of plugins, run in order.

## The two chains

**`runner`** (`interface/runner-plugins.ts`, used by `NeuroclawRunner.generate()`):

| order | id | what it does |
|---|---|---|
| 0 | `runner.multi-desktop` | at start: the AI's own workspace and virtual mouse and keyboard |
| 10 | `runner.listen` | the message goes into the never-stopping loop's queue |
| 14 | `runner.database` | the popup database may answer: popup messages and a low Neurons dial only ([POPUP.md](POPUP.md)) |
| 15 | `runner.picked-tools` | the tools the person picked with + in the message box run and answer; with the agent tools on, the model is told to use them ([CHAT_CONTEXT.md](CHAT_CONTEXT.md)) |
| 16 | `runner.search-database` | Neurons under 50: the wiki, your notes and earlier replies, by search; may answer ([SEARCH_DATABASE.md](SEARCH_DATABASE.md)) |
| 20 | `runner.thorns` | THORNS reads the intent from the request |
| 25 | `runner.file-jobs` | without Kimi and with `NEUROCLAW_COMMAND_LOOPS=on`: "In list.txt: delete the milk line" is done by the own network (`COMMAND_LOOPS.md`) |
| 30 | `runner.tool-plugins` | an active tool plugin may answer (`[Plugin] ...`) |
| 35 | `runner.ai-steps` | a plugin the AI made for messages like this one may answer ([AI_PLUGINS.md](AI_PLUGINS.md)) |
| 40 | `runner.auto-route` | auto routing: effort, where to answer, how much network; may answer |
| 50 | `runner.chooser` | `NEUROCLAW_CHOOSER=1`: a bigger computer may answer |
| 55 | `runner.skills` | prompting skills the person installed that fit the message go in with it, at most 3 |
| 60 | `runner.brain` | the brain writes the reply (required) |
| after 50 | `runner.ai-edits` | plugins the AI made for messages like this one may edit the reply |
| after 100 | `runner.remember` | the reply goes into the loop's queue as the AI's turn |

**`brain`** (`addBrainPlugins` in `models && skills/llm.js`, used by `NeuroclawLLM.generate()`):

| order | id | what it does |
|---|---|---|
| 10 | `brain.thorns` | intent, cross-check, simulation, plan |
| 20 | `brain.embed` | the prompt's last byte as the input vector |
| 30 | `brain.think` | one UnifiedBrain pass (net skills, mesh, hyperdimensional, quantum) |
| 40 | `brain.rlm-pick` | RLM picks an action |
| 45 | `brain.split` | several agents asked for, or the Split switch on: the open model answers as agents that each do a part (docs/SPLIT_CHAT.md); or a team mode was picked (docs/TEAM_MODES.md); or the hive mind answers (docs/HIVE_MIND.md) |
| 50 | `brain.open-model` | the open model writes the reply when loaded; may answer |
| 60 | `brain.zip-loop` | else OneBrain's Zip Loop writes it (required) |
| after 100 | `brain.zip-watch` | open model answered: the Zip Loop still sees prompt and tool calls |
| after 110 | `brain.value` | zero-sum value feedback |
| after 120 | `brain.rlm-train` | RLM experience replay |
| after 130 | `brain.review` | second THORNS read when unsure |
| after 140 | `brain.confidence` | `Confidence: N%` under the reply |
| after 150 | `brain.memory` | every 5th reply becomes a memory extension in OneBrain |
| after 160 | `brain.grounding` | the related memory used, under the reply |
| after 170 | `brain.predict` | the open model guesses the person's next message in the background ([BUN_LOOP.md](BUN_LOOP.md)) |
| after 175 | `brain.draw-out` | with `NEUROCLAW_DRAW_OUT=on`, the open model writes out the old part of a long chat, and that goes in instead of it ([DRAW_OUT.md](DRAW_OUT.md)) |

A runner's brain chain lives in the runner's hub, so `runner.hub.list("loop")` is the whole AI.

## How a turn runs

1. "Step" plugins run in order until one sets `turn.answer`; the remaining steps are skipped.
2. "After" plugins then all run and may read or change the answer.
3. A plugin that throws stops the turn and the error reaches the caller, as before.

`runner.lastTrace` and `llm.lastBrainTrace` say which plugins ran, how long each took and which one answered.

With every plugin on, replies are byte-for-byte what the code wrote before it was split into plugins (checked with a
seeded run of ten runner turns and two direct brain turns against `main`).

## Switching steps

- `GET /api/loop-plugins`: both chains, in order, with `enabled`, and the last traces.
- `POST /api/loop-plugins {"id": "brain.review", "on": false}`: owner or admin; saved in `config/loop-plugins.json`
  under the data folder and read by every new runner.
- `NEUROCLAW_LOOP_OFF=brain.review,runner.chooser` at start.
- `runner.brain` and `brain.zip-loop` are `required`: they always write a reply, so they cannot be turned off or
  removed (they can be replaced).

## Adding or replacing a step

```js
// A new step between THORNS and the tool plugins:
runner.plugins.add({ id: "my.greeter", name: "Greeter", order: 25, description: "answers hi",
  run(turn) { if (/^hi\b/i.test(turn.state.request)) turn.answer = "hi!"; } });

// Replace a step by its id (await: the old one is unregistered first):
await runner.getLLM().brainPlugins.use({ id: "brain.confidence", name: "Confidence", order: 140, phase: "after",
  description: "percent only", run(turn) { turn.answer += ` (${Math.round((turn.state.perf ?? 0) * 100)}%)`; } });
```

Built-in steps are spaced by 10 so a new one can go between any two.

## What the open model is told about its plugins

On every turn `runner.brain` tells the open model (Kimi) which plugins are switched on, that the app runs them before a
message reaches it, and not to claim it ran one (`models && skills/core/open-model/self-knowledge.ts`). With the agent tool
harness on (`NEUROCLAW_AGENT_TOOLS`, on by default) it is told to call `use_plugin` instead. The text only changes when a plugin is
switched on or off, so Kimi reads it once and keeps it with its instructions. `NEUROCLAW_SELF_KNOWLEDGE=off` leaves it out.

The translator is part of Kimi, not a plugin, and has no plugin slot: plugins sit in the chains above.
