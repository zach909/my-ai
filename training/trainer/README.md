# training/trainer/: the trainer

It trains the mesh by itself, working on whatever the mesh is worst at. It keeps only changes that measurably help on data
the mesh has never seen.

```bash
node --run train:auto -- --minutes 60                     # train for an hour (Ctrl+C is safe: every round is saved)
node --run train:auto -- --size large --minutes 720       # the PC run: a bigger mesh for 12 hours
node --run train:auto -- status                           # sealed-test report, nothing trained
node --run train:auto tracks                           # what it can learn and the level of each skill
node --run train:auto add notes/rivers.txt             # hand it a topic to learn (see "The inbox")
node training/trainer/speed.mjs --batch 32             # how fast this machine trains
```

State lives in `.neuroclaw/trainer/` (or `--dir`): `model.json` (the last kept weights), `state.json`, `ledger.jsonl`
(one line per round: what was tried, the numbers before and after, kept or rolled back, and why) and `inbox/`.

## The model

It is the elastic mesh language model from the benchmark harness (`benchmarks/lib/tiny-lm.mjs`, `mix: 'mesh'`). It reads
raw bytes, so there is no tokenizer. It is trained with exact gradients that are checked against finite differences, and
its routing and QIL proxies are on. Sizes: `small` has about 24k parameters, and `large` is several times bigger.
Examples are packed as `question SEP answer END`. Only the answer is scored, and the mesh has to learn to stop.

## One round

1. **Pick a skill.** The trainer picks the weakest one that is still improving. Priority is `gap × (0.25 + recent
   progress) × boredom`, with a bonus for skills it has never tried. A skill that keeps failing loses half its interest
   each time. This is the curiosity "noisy TV" rule: the trainer moves on instead of staring at something it cannot
   learn yet.
2. **Train.** Each batch is mostly the chosen skill. The rest replays the other skills, so learning one thing does not
   quietly erase another.
3. **Measure.** Every skill is scored on its validation split.
4. **Keep or undo.** The new weights are kept when the chosen skill improves by at least the minimum gain, as long as:
   - no other skill gets worse by more than its tolerance (or by two standard errors of its score, whichever is
     larger), or
   - the other skills together gained more than the small slip cost, and no skill lost 3 tolerances or more.

   Otherwise the weights, the Adam moments and the step counter are restored exactly.
5. **Climb.** When a skill reaches 95% on validation, its next level unlocks.

After 12 rounds in a row with nothing kept, it reports a **plateau** and stops (`--no-stop` keeps going). More rounds of
the same thing will not help after that point. A bigger model or new material will.

## Honest numbers

Every skill splits its examples three ways by a hash of their content, so the same question can never be in two splits:

- **train:** what the mesh learns from.
- **val:** what the trainer uses to decide whether to keep a change. These scores are slightly optimistic, because the
  trainer chose the changes that raised them.
- **test:** sealed. It is only reported and never used to decide anything. `status` shows the test score at the start
  and now.

## The skills

| Track | What | Scored by |
|---|---|---|
| `echo:<domain>` ×10 | the echo curriculum (`training/echo`): repeat exactly, next symbol, legal set, finish, label. It climbs the levels | exact answer, or the domain's own rule judge for `next` and `finish` |
| `arithmetic` | `37+45=` → `82`, from 1 digit up to 4 digits | exact answer |
| `music:theory` | the music randomizer (`training/music`): key signatures, circle of fifths, relative minors, notes in a key, scales, chords, progressions. 4 levels | exact answer, or the rules themselves for open questions (what key, what chord may come next, write a progression) |
| `senses:curriculum` | off unless `--senses` (or `NEUROCLAW_SENSES=on`): the EEG plan (`training/senses`): colors, shades, tastes, the loop, sound, speech sounds, singing. 7 levels; a level is mastered only when every stage in it is | exact answer, or the speech sound rules for the next sound |
| `text:repo-docs` | the project's own `docs/` and `wiki/` | nats per byte |
| `text:encyclopedia` | `training_data/open_corpus/wikipedia_full` | nats per byte |
| `text:books` | a slice of each book in `training_data/open_corpus/gutenberg` | nats per byte |
| `topic:<name>`, `qa:<name>` | whatever is in the inbox | nats per byte / exact answer |

## The inbox

The inbox is how the researcher (or a person) hands the trainer something to learn. Drop a file in
`<dir>/inbox/` and it becomes a skill on the next run:

- `<name>.txt` or `.md`: prose about a topic.
- `<name>.jsonl`: one `{ "q": ..., "a": ... }` per line.
- `<name>.json`: `{ "topic", "source", "text", "qa": [{ "q", "a" }] }`.

Only text goes in, and the trainer never fetches anything itself.

## Speed

Training runs on every CPU core (`pool.mjs`). Worker threads read the weights from shared memory and compute the
gradient for their share of each batch. The main thread adds the gradients up and takes the one optimiser step.
Evaluation is split into jobs across the same workers.

A short example runs only its own length, not a whole window, and positions that are not scored skip the output layer.
The MLP loops in `tiny-lm.mjs` read the weights row by row. Their results are bit-identical to before (checked on the
mesh, GRU and attention models), so benchmark numbers do not move.

Measured on a 4-core cloud machine (`speed.mjs`, `small`):

| | examples/s |
|---|---|
| first version, 1 thread, batch 8 | 95 |
| shorter examples + row-major MLP, 1 thread | 264 |
| 4 threads, batch 8 | 583 |
| 4 threads, batch 32 | 900 |

## Rules kept

- Node built-ins only, no packages, no tokenizer.
- Nothing here reads the chat or the mesh's next-message guesses (the owner's rule: that comparison never trains the
  mesh weights). `test/training/trainer.test.mjs` checks the imports.

## What this does not do yet

The app's chat replies come from the OneBrain zip-loop mesh (`models && skills/llm.js`), not from this model. Connecting
the trained weights to the reply path is separate work.
