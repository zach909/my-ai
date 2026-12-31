# Command loops: a neuron for every command, a seed for every loop

Jobs in a text file on your own network are on by default (since December 31, 2026). `NEUROCLAW_COMMAND_LOOPS=off` switches them
off, and `=on` adds the loops on Kimi and the command neurons in the mesh, which nobody measured on whole jobs yet.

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

**On your own network** (`core/loop-net.ts`), the default since "use only your own network" (December 27, 2026). No Kimi and
no tokens: the raw bytes of the job, of what the loop did and of the line it is on go in. Two small meshes read them, one from
the front and one from the back. There is a neuron for each command and one more for "unsure". They hold each other down, so
at most one says yes. The network does not make words up: for a command that needs words, two neurons point at where they
begin and end in the job, and those bytes are copied. When "unsure" wins, when none says yes, or when a command could not be
done, the loop stops.

It has 141,000 weights, kept as text in `core/loop-net.txt`. A step takes about 10 ms. Its lessons are made by code from this
repository's wiki (`core/loop-net-lessons.ts`). Teach it further with `bun scripts/loop-net.mjs teach --minutes 30`, score it
with `bun scripts/loop-net.mjs measure`.

**On Kimi** (`core/open-model/loop-neurons.ts`), when Kimi is chosen in Settings. Kimi reads the job, what the loop did and the
document around its cursor, and its own answer is begun with the loop's seed. Its state at that point goes to 14 neurons, one a
command, which start as Kimi's own word weights for that command. When the command needs words, Kimi writes them through the
gate. Without taught neurons, or with "Command neurons" switched off on the Skills page, Kimi writes the whole command itself.
Teach them on your own copy: `bun scripts/open-model.mjs loop-neurons`; the weights are saved in `net-skills/loops/neurons.txt`
and are not in the repository.

**On the mesh** (`plugins/command-neurons.ts`, `meshBrain` in `core/command-loop.ts`). Each of the 14 commands and each of the
agent's 14 built-in commands has a neuron, and one pair hears what came back. A zip loop's seed is its lane (`zip2` is the
port lane `zip2`, with its own neurons). What it reads and writes there is command code; with `NEUROCLAW_ZIP_LOOP=on` (and `NEUROCLAW_ONLY_BUN_LOOP=off`) it is a
small zip, in the folder `ports/zip2/`. These neurons are wired, not taught: an earlier try to
teach the mesh which command to fire failed (`ONEBRAIN_CHAT_AND_TOOLS.md`). Nothing in the app starts a mesh loop yet. One
that fires by itself is held for approval in Settings > Safety.

## Using it

- In chat, on your own network, without any switch: `In list.txt: delete the milk line; add "buy bread" at the end`. Each job, one on a line or
  parted by `;`, gets a loop and a seed of its own. The file is looked for in the workspace. You are asked once before it is
  written, and undo puts it back.
- With `NEUROCLAW_COMMAND_LOOPS=on`, Kimi and the agent tools on, Kimi has the tool `work_in_places`, with a file and 1 to 6 jobs. Same permissions.
- In a terminal, without the switch: `bun scripts/loop-net.mjs list.txt "Delete the line about milk." "Add \"salt\" at the end."`,
  or `bun scripts/open-model.mjs loops ...` for Kimi.

## Results

Measured December 27, 2026. A job is right when the whole document, what was said and, for moves, the cursor end up exactly
as they should.

**Your own network**, whole jobs from start to end:

| | right |
|---|---|
| wordings it was taught, documents and words it never saw | 987 of 1000 (3 more stopped unsure, 10 did something else) |
| wordings it was never taught (`Erase`, `Append`, `Climb` ...) | 9 of 91 (80 more stopped unsure, 2 did something else) |

So it does not guess what a word means that no lesson has: it stops. More wordings are added in `core/loop-net-lessons.ts`. A
first network, taught on fewer wordings and without the "unsure" neuron, got 11 of the 91 and did something wrong in most of the
others. Taught for 40 minutes on 4 cores, about a million lessons.

It knows only what its lessons say: small jobs in one text file, in English. It does not hold a conversation.

**Neurons on the real Kimi** (Moonlight 16B), single moments of jobs with wordings and documents never taught:

| | the right neuron first | a wrong yes |
|---|---|---|
| Kimi's state a third of the way up, 324 lessons | 126 of 292 | 39 with longer teaching |
| Kimi's state where it is about to write, not taught | 11 of 26 | 8 |
| the same, taught on 112 lessons | 21 of 26 | 2 |

The last two rows are from the first 26 moments only: the reading was stopped there when Kimi was switched off as the default.
So they are a rough guide. They also cannot be set beside the table above, which counts whole jobs of several moments. Letting
Kimi write every command itself was not measured on whole jobs.

## Where things are

`core/command-loop.ts` (ring, seeds, document, loops), `core/loop-net.ts`, `loop-net-lessons.ts` and `loop-net-kernel.ts` (your
own network, its lessons, quicker sums for teaching), `scripts/loop-net.mjs`, `core/open-model/loop-neurons.ts` and `loop-neurons-data.ts`,
`interface/workbench/loop-tools.ts`, `plugins/command-neurons.ts`. Tests: `test/platform/command-loop.test.mjs`,
`test/platform/loop-net.test.mjs`.
