# Command loops: a neuron for every command, a seed for every loop

Off by default. `NEUROCLAW_COMMAND_LOOPS=on` switches them on.

## The idea

Owner, December 27, 2026: every command has a neuron of its own, also to go up, down and around in the document. The loop
goes from one neuron to the next to the next, round and round. Every loop has a seed that says which zip loop or run-command
loop it is, for input and output, so the AI can work in several places at once.

- **The ring.** The commands stand in a fixed order. At each one the loop asks its neuron yes or no. The first yes runs that
  command, and the loop goes on from the neuron after it. A whole round without a yes ends the loop.
- **The seed.** `run1`, `run2` ... for run-command loops, `zip1`, `zip2` ... for zip loops. It is the loop's name, not a random
  number. It stands in front of everything the loop hears and writes: ``run1.hear(`..`)``, ``run1.write(`..`)``. The gate lets
  a loop write only commands with its own seed.
- **The place.** Every seed has a cursor of its own. When one loop adds or removes a line, the cursors of the others stay on
  the line they were on.

The loops take turns, one command each. There is one model, so two loops are not faster than one after the other; what they
give is that neither waits for the other to finish.

## The commands of a document

| command | what it does |
|---|---|
| `up` `down` | one line |
| `left` `right` | one word |
| `top` `bottom` | first and last line |
| ``find(`words`)`` | to the next line with these words |
| ``write(`line`)`` ``write_above(`line`)`` | a new line under or over this one |
| ``type(`words`)`` | words at the cursor |
| `replace({"old":"..","new":".."})` | old words by new ones |
| `delete` | takes this line out |
| ``say(`text`)`` | tells the person something |
| `done` | the job is finished |

## Who says yes or no

**On Kimi** (`core/open-model/loop-neurons.ts`). Kimi reads the job, what the loop did and the document around its cursor.
Its state a third of the way up goes to 14 neurons, one a command. They hold each other down, so at most one says yes. When
the command needs words, Kimi writes them through the gate. Without taught neurons, or with "Command neurons" switched off
on the Skills page, Kimi writes the whole command itself.

Teach them on your own copy: `bun scripts/open-model.mjs loop-neurons`. The lessons are made by code
(`loop-neurons-data.ts`); the weights are saved as text in `net-skills/loops/neurons.txt` and are not in the repository.

**On the mesh** (`plugins/command-neurons.ts`, `meshBrain` in `core/command-loop.ts`). Each of the 14 commands and each of the
agent's 14 built-in commands has a neuron, and one pair hears what came back. A zip loop's seed is its lane (`zip2` is the
port lane `zip2`, with its own neurons and the folder `ports/zip2/`). These neurons are wired, not taught: an earlier try to
teach the mesh which command to fire failed (`ONEBRAIN_CHAT_AND_TOOLS.md`). Nothing in the app starts a mesh loop yet. One
that fires by itself is held for approval in Settings > Safety.

## Using it

- In chat, with the agent tools on: the AI has the tool `work_in_places`, with a file and 1 to 6 jobs. It asks the same
  permissions as reading and editing a file, writes the file once at the end, and undo puts it back.
- In a terminal: `bun scripts/open-model.mjs loops list.txt "Delete the line about milk." "Add \"salt\" at the end."`

## Results on the real Kimi

Being measured; nothing here is claimed yet.

## Where things are

`core/command-loop.ts` (ring, seeds, document, loops), `core/open-model/loop-neurons.ts` and `loop-neurons-data.ts`,
`interface/workbench/loop-tools.ts`, `plugins/command-neurons.ts`. Tests: `test/platform/command-loop.test.mjs`.
