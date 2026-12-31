# Every AI as a net skill

Besides Kimi, the repo holds many small AIs that each learned one thing. `models && skills/core/ai-skills.ts` is the one
list of them, and each is a net skill:

- **A switch.** Off, the place that uses the AI does what it did without it. The names that are off are kept in
  `<data folder>/ai-skills/off.txt`. With no file everything is on, as before.
- **A gate.** An AI that has nothing to say about a message stays shut, and Kimi's reply is the same bit for bit.
- **A connection to Kimi.** The AI's answer goes into Kimi's last state through a small added network
  (`open-model/ai-connect.ts`). It is taught from the AI's own lessons and installed only when, on lessons it never saw,
  Kimi's replies get better, they get worse again when the AI's real answer is taken out, and messages about something
  else keep their replies. Nothing is connected until you ask for it.

Not switched here: Kimi and the mesh (skills are added to them), the mind reader (it guards the AI, and its verdict never
goes to the AI it watches), and AIs that only run from their own command.

## Using it

- The page `/net-skills` (Settings, More): every AI, its switch, and Connect where there are lessons.
  The icon beside each (`interface/net-skill-icon.ts`) says how it is: a lit neuron is on, a hollow one is off or not
  used yet, and a line running out of it means it is connected to Kimi.
- `node scripts/open-model.mjs ai-skills [<name> on|off]`
- `node scripts/open-model.mjs ai-connect <name>`
- `GET /api/ai-skills`; `POST /api/ai-skills` with `{ name, enabled }` or `{ name, connect: true }`

The forever guesser, the yes/no questions (once you taught some) and the music mesh (once trained) have lessons. An AI
that hears something a message does not hold passes its answer with `OpenBrain.chat(turns, { answers: { name: [...] } })`.

## Measured

Moonlight 16B (the small Kimi, q4 islands), forever guesser, 167 lessons, asked about 94 commands neither had seen
("does this end by itself or keep running?"), 2026-12-24:

| | right of 94 | held-out loss |
| --- | --- | --- |
| Kimi alone | 61 | 0.921 |
| Kimi with the guesser connected | 79 | 0.268 |
| the same, with the guesser's answer taken out | | 0.288 |
| the guesser alone | 78 | |

So it is kept, but most of the gain is Kimi learning the question from the lessons; the guesser's own share is small. A
first try was refused: Kimi copied the guesser, mistakes included (0.469 with its answer, 0.270 without). Each lesson is
now also learned with an answer that says nothing, chosen on lessons only. The rounds stop on the same 94 commands, so
expect a little less on new ones. The other connections have not been measured. Reading a lesson takes about 9 seconds on
4 cores, so connecting the guesser takes about 45 minutes.

## Adding an AI

Give it an entry in `AI_SKILLS`, ask `aiSkillOn(name)` where it is used, and add `read` and `lessons` if it can answer a
chat message. `test/platform/ai-skills.test.mjs` fails when a file that trains a network has no entry.
