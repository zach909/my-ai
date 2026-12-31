# Memory, thinking and the translators as net skills

The memory and thinking capabilities are enabled by default. Each can be disabled explicitly with its environment switch. The input and output translators are net skills: once trained and accepted on held-out examples, they are attached enabled by default and can be switched off individually.

| Skill | Where it sits | Default behavior | Disable or manage |
| --- | --- | --- | --- |
| `memory` | reads the state a third of the way up; reminds Kimi beside the message | on; writes notes as neurons without training | `NEUROCLAW_MEMORY_SKILL=off` |
| `thinking` | reads the last state after your message | automatic selection when a trained skill is present | `NEUROCLAW_KIMI_THINK=off` |
| `input-translator` | after the word table, before the first layer | enabled after training is accepted | `node scripts/open-model.mjs skill-switch input-translator off` |
| `output-translator` | after the last layer | enabled after training is accepted | `node scripts/open-model.mjs skill-switch output-translator off` |

## Memory

`open-model/memory-skill.ts` writes a fact as neurons in one go; it does not train the model. Each note gets one neuron for itself and one for each question it answers. They read Kimi's state a third of the way up (layer 9 of Moonlight's 27), about 0.7 seconds a message. When a message is about a note, its neuron opens and Kimi is reminded of that note beside the message, at most two at a time. Kimi decides whether the note answers the question. With every neuron shut, the reply is the one Kimi gives without a memory. Forgetting a note deletes exactly its neurons. Notes are stored under `<model>/net-skills/memory/memory.txt` and are not shared as trained skills.

Measured on the real Moonlight 16B, December 26: facts told once, then asked for in different words.

| | First version | Now |
| --- | --- | --- |
| Facts recalled | 1 of 8 | 11 of 16 |
| The first 8 facts (the layer and the opening were chosen on these) | 1 of 8 | 7 of 8 |
| The last 8 facts (never looked at before) | not asked | 4 of 8 |

The five it missed had their note shut, for example "should I order the steak?" for a vegetarian. Kimi then answered as if it had never been told, and for one it made up a story (how the scar happened).

Of 12 messages about something else, 4 opened no note. The other 8 opened one or two that were not needed. No reply gave a remembered fact as the answer to the wrong question, but two mentioned one without need ("teal is a great" kitchen color), and it made up a cat name ("Whiskers") that is in no note. The first version pushed the remembered words into Kimi's last state, and called the cat by the dog's name.

## Thinking

`open-model/thinking-skill.ts` provides a learned decision about whether a thinking pass should run before answering. The capability is enabled by default, but it only makes a learned decision when a trained thinking-skill file is present. Explicit time limits continue to skip the extra pass so the response can meet the requested deadline.

Measured on the real Moonlight 16B, December 26, 48 questions with checkable answers:

| | Right answers | Questions thought about |
| --- | --- | --- |
| Straight away | 36 of 48 | 0 |
| Always thinking first | 46 of 48 | 48 |
| The neuron choosing (each question scored by a neuron that never saw it) | 38 of 48 | 12 |

Thinking put 11 answers right (arithmetic and small puzzles) and one wrong. The neuron did not learn when it is needed: letting it open more often gained about what picking questions at random would. So no thinking skill ships, and by default Kimi still answers straight away. `NEUROCLAW_KIMI_THINK=on` thinks before every reply. It writes up to 1200 more characters first, so a reply takes several times as long.

## Input and output translators

`open-model/translator-skills.ts` trains two net skills. The input side maps command-shaped input toward representations Kimi learned; the output side maps model results into command-shaped output. A skill is kept only when held-out examples improve without harming ordinary text.

Measured on the real Moonlight 16B, December 26, 16 questions it never saw, asked as hear(`...`):

| | Answered as say(`...`) | Right answers |
| --- | --- | --- |
| Without the output translator | 0 of 16 | 16 of 16 |
| With it (taught on 24 lessons, about 15 minutes in the cloud) | 14 of 16 | 16 of 16 |

Asked plainly, Kimi still answers plainly and right 16 of 16 times with it; 9 of the 16 replies are the same to the letter, the others are worded a little differently.

The input translator was not taught. Kimi already gives the right answer to every question that comes in as a command, so there was nothing for it to win. `translator-skills out` teaches only the output side.

## Bun command loop and tokenizer boundary

The Bun command loop is the default command/tool execution path. It replaces the optional Zip Loop as the command-execution loop; it does **not** replace Kimi's model tokenizer. Kimi's transformer was trained with a fixed vocabulary and requires token IDs at its embedding and output layers. The piece table therefore remains the model's text-to-token interface. Removing it would require a different model architecture and compatible weights, not a runtime switch.

```
node scripts/open-model.mjs memory [add "note" | forget "note" | forget-all]
node scripts/open-model.mjs thinking-skill
node scripts/open-model.mjs translator-skills [in|out]
node scripts/open-model.mjs skills
node scripts/open-model.mjs skill-switch <name> on|off
``
