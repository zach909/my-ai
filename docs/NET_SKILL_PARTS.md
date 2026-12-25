# Memory, thinking and the translators as net skills

The memory and thinking capabilities are enabled by default. Each can be disabled explicitly with its environment switch. The input and output translators are net skills: once trained and accepted on held-out examples, they are attached enabled by default and can be switched off individually.

| Skill | Where it sits | Default behavior | Disable or manage |
| --- | --- | --- | --- |
| `memory` | after the last layer, first in line | on; writes notes as neurons without training | `NEUROCLAW_MEMORY_SKILL=off` |
| `thinking` | reads the last state after your message | automatic selection when a trained skill is present | `NEUROCLAW_KIMI_THINK=off` |
| `input-translator` | after the word table, before the first layer | enabled after training is accepted | `bun scripts/open-model.mjs skill-switch input-translator off` |
| `output-translator` | after the last layer | enabled after training is accepted | `bun scripts/open-model.mjs skill-switch output-translator off` |

## Memory

`open-model/memory-skill.ts` stores a fact as its corresponding neurons in one operation; it does not train the model. Forgetting a note deletes exactly the neurons created for that note. Notes are stored under `<model>/net-skills/memory/memory.txt` and are not shared as trained skills.

## Thinking

`open-model/thinking-skill.ts` provides a learned decision about whether a thinking pass should run before answering. The capability is enabled by default, but it only makes a learned decision when a trained thinking-skill file is present. Explicit time limits continue to skip the extra pass so the response can meet the requested deadline.

## Input and output translators

`open-model/translator-skills.ts` trains two net skills. The input side maps command-shaped input toward representations Kimi learned; the output side maps model results into command-shaped output. A skill is kept only when held-out examples improve without harming ordinary text.

## Bun command loop and tokenizer boundary

The Bun command loop is the default command/tool execution path. It replaces the optional Zip Loop as the command-execution loop; it does **not** replace Kimi's model tokenizer. Kimi's transformer was trained with a fixed vocabulary and requires token IDs at its embedding and output layers. The piece table therefore remains the model's text-to-token interface. Removing it would require a different model architecture and compatible weights, not a runtime switch.

```
bun scripts/open-model.mjs memory [add "note" | forget "note" | forget-all]
bun scripts/open-model.mjs thinking-skill
bun scripts/open-model.mjs translator-skills [in|out]
bun scripts/open-model.mjs skills
bun scripts/open-model.mjs skill-switch <name> on|off
``
