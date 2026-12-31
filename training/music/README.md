# training/music/: the music randomizer

Endless examples that follow the rules of music, so the AI learns the rules instead of memorising songs. Built from the
owner's hand-drawn circle of fifths (majors outside with their sharps and flats, relative minors inside).

- `theory.mjs`: the rules, computed (nothing typed in by hand): the 15 keys of the circle, key signatures (sharps in the
  order F C G D A E B, flats B E A D G C F), relative minors (6th of the major), scales spelled one letter each (F#
  major has E#, Gb major has Cb), triads and their quality, the seven chords of a key (major, natural and harmonic
  minor), harmonic function (tonic, predominant, dominant) and which chord may follow which.
- `generate.mjs`: the randomizer. Every example is `{ q, a, why }`, plus a rule judge where more than one answer is right.

| Level | Questions |
|---|---|
| 0 | `sig of D=` → `2# F# C#`, `key with 3b=` → `Eb Cm`, `rel minor of A=` → `F#m`, `fifth up from Bb=` → `F`, `F in D?` → `no` |
| 1 | `E major scale=`, `C minor scale=`, `A harm minor=`, `5th of Bbm=` |
| 2 | `notes of F#m=`, `V in Am harm=` → `E`, `Em in G=` → `vi` |
| 3 | `I-vi-IV-V in D=`, transpose a progression, `key of G C D=` (G or Em both right), `after V in C=` (C or Am), `write 4 chords in A=` (judged by the rules) |

It is the trainer's `music:theory` track (`node --run train:auto -- --tracks 'music*'`). To hand it to any other model, or
the trainer's inbox, write it out as `{q, a, why}` lines:

```bash
node training/music/generate.mjs --n 2000 --level 0-3 --seed 7 --out music.jsonl
```

Melody rules (steps, leaps, cadences) are the echo curriculum's music domain (`training/echo/music.mjs`); this folder
does the keys, chords and progressions that one leaves out.

## The music skill (`skill.mjs`, 2026-12-15)

The trained mesh answering music questions, so the music training is used and not only measured. The owner asked for
it as the step before a talking skill. The mesh writes every answer, and the rules check it. Each reply is one of three:
`checked` (the rules agree), `wrong` (the rule answer comes back next to the mesh's answer), or `unchecked` (a guess
the rules cannot check).

```bash
node --run train:auto -- --senses --tracks 'senses*,music:theory' --size large --steps 600 --no-stop --dir ~/.neuroclaw/music-skill
node training/music/skill.mjs --dir ~/.neuroclaw/music-skill "rel minor of A="    # {"answer":"F#m","status":"checked"}
node training/music/skill.mjs --dir ~/.neuroclaw/music-skill --exam               # held-out (sealed test) questions, per form
```

In the app it is the agent tool `music` (`interface/workbench/music-tool.ts`). The open model can call it while it
answers. It is off by default: set `NEUROCLAW_MUSIC_SKILL=on`, and the tool appears only when a trained mesh exists in
`NEUROCLAW_MUSIC_SKILL_DIR` (default `~/.neuroclaw/music-skill`).
