# training/senses/: the EEG plan (senses to speech)

The owner's plan (2026-12-15), as a staged course for the mesh, plus the two skills he asked for with it: an EEG
interpreter that reads the mesh's own activity, and sleep cues. **Everything here is off by default** and changes no
existing run.

```bash
node --run train:auto -- --senses --tracks 'senses*' --size large --steps 600 --no-stop --minutes 120 --dir runs/senses
node training/senses/curriculum.mjs --level 0-6 --n 4          # look at examples of every level
node training/senses/eeg.mjs --dir runs/senses                  # what each neuron of the trained mesh does -> eeg.json
node training/senses/eeg.mjs --size large --fresh --dir runs/senses   # the same on an untrained mesh (eeg-fresh.json)
node training/senses/eeg.mjs --dir runs/senses --read "tongue 08100?" # read one live recording with the saved interpreter
node training/senses/sleep.mjs --seeds 5                        # the sleep-cue experiment
node --test test/training/senses.test.mjs
```

Use `--steps 600` when training this track alone. With the default 60 steps a round, a single track gains less than the
keep threshold per round and the trainer stops at a plateau after about 300 steps.

## The curriculum (`curriculum.mjs`)

The mesh reads raw bytes and has no camera, tongue or microphone, so every sense is written as plain digits:

| Level | Stage | What it learns | Example |
|---|---|---|---|
| 0 | color | name a pixel (red, green, blue off or on make the 8 screen colors), mix two lights like a screen, predict the next pixel of a fade | `color 928?` → `magenta`, `next 135 246 357` → `468` |
| 1 | shade | name a gray (black to white), darken or lighten a pixel, predict a black-to-white ramp | `darken 382 by 2` → `160` |
| 2 | taste | the five tastes (sweet, salty, sour, bitter, umami) as five receptor digits: name the strongest, predict how it fades bite by bite | `tongue 08100?` → `salty` |
| 3 | loop | colors, shades and tastes mixed, until **every** one is mastered on its own | |
| 4 | sound | 16 samples of a wave: hear its pitch (1 low to 4 high) and loudness (1 soft to 4 loud), continue the wave, predict the next note of a tune | `hear 5797…` → `pitch 2 loud 2` |
| 5 | speech | 27 speech sounds, each with a 3-digit frame of how the mouth makes it: hear (frames to sounds), say (sounds to frames), and predict the next sound of someone talking (judged by the sound rules, since more than one is right) | `say kam` → `016 062 121` |
| 6 | sing | sing syllables on a tune: each gets a pitch and a loudness (up, down or flat; loud, soft, growing or fading) | `sing ba-lo up from 3 grow` → `ba32 lo44` |

From level 1 on every earlier stage stays in the mix in equal shares (a first run that taught shades alone forgot its colors: 97% down to 3%), and a level only counts as mastered when every
stage in it is at 95% on held-out examples (not the average). The owner listed "smells" with the tastes; the five he
named are tastes, so that stage is called taste. His follow-up gave the order as colors, shades, sound, speech; the
tastes stage from the first message is kept between shades and sound.

## The EEG interpreter (`eeg.mjs`)

"What each piece of your brain does, and a smaller skill within that skill to interpret each piece."

1. Record every neuron's state while the mesh reads a sense.
2. **Whole-brain reader**: a small softmax reader that tells, from all neurons, which sense and which task is coming in,
   and what is sensed (which color, gray, taste or tone).
3. **One small reader per neuron** (the smaller skill inside it): the same reader on one neuron only.
4. **Silence test**: each neuron is switched off in turn and the mesh is scored again per stage.
5. A plain sentence per neuron from 3 and 4. All scores are on recordings the readers never learned from, next to chance.

Which sense is coming in is easy to read even from an untrained mesh, because each question starts with its own word.
The tests that mean something are what is sensed, the silence test, and the comparison with the untrained mesh.

## Sleep cues (`sleep.mjs`)

Targeted memory reactivation, the mesh's version. Before bed, 12 pictures (four screen-color pixels) are each shown with
their own tone. During the night the mesh keeps learning other things (which wears memories down), and for half the
pairs only the tone is played: the mesh recalls a picture by itself and practises its own recall, never seeing the
picture again. A quiet night with no tones is the control. In the morning, recall is tested for every pair. An EEG
reader trained on the mesh LOOKING at random pictures is pointed at its activity while it only HEARS a tone, to see
whether the sound brings the picture back. Not wired into the app's dreaming.
