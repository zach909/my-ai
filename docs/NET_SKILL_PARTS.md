# Memory, thinking and the translators as net skills

Four parts of the AI are net skills: small layers of neurons in Kimi's own dimension that read Kimi's state, stay shut
until they are needed, and can be switched off. None of them is on by default. The results are in the last section.

| Skill | Where it sits | How it learns | Turn it on |
| --- | --- | --- | --- |
| `memory` | after the last layer, first in line | written in one go, no training | `NEUROCLAW_MEMORY_SKILL=on` |
| `thinking` | reads the last state after your message | from questions thinking helped Kimi with | teach it, then `NEUROCLAW_KIMI_THINK=auto` |
| `input-translator` | after the word table, before the first layer | guess and check | teach it; it is installed if it helps |
| `output-translator` | after the last layer | gradient, like every net skill | teach it; it is installed if it helps |

They connect the way all net skills do: each reads the state the ones before it wrote. The memory goes first, so the
output translator can put into a command what the memory brought back.

**Memory** (`open-model/memory-skill.ts`). A fact you tell the AI ("my dog is called Pickle") becomes neurons: the state
Kimi is in where the words belong, and the piece that comes next. Kimi writes questions the fact answers, and answers
them with the fact in view; its states *without* the fact are the keys. Each neuron opens only on a state more alike than
any state of ordinary talk is. Forgetting a note deletes exactly its neurons. The file is
`<model>/net-skills/memory/memory.txt`. It holds your own words, only you can read it, and it is never shared. While it is
on, facts go here instead of into trained "told" skills.

**Thinking loop** (`open-model/thinking-skill.ts`). One neuron decides whether Kimi thinks before it answers. When it
stays shut the reply is the one Kimi gives today. With a time limit set, it does not think.

**Translators** (`open-model/translator-skills.ts`). In: `hear("hi")` turned toward what Kimi learned to read. Out: Kimi
answers `say("Hello!")` when it was spoken to in a command, and plainly when it was not. There is no new tokenizer.

```
bun scripts/open-model.mjs memory [add "note" | forget "note" | forget-all]
bun scripts/open-model.mjs thinking-skill
bun scripts/open-model.mjs translator-skills [in|out]
bun scripts/open-model.mjs skills
bun scripts/open-model.mjs skill-switch <name> on|off
```
