# Kimi without its word table: byte ear and byte mouth

Owner's rule (2026-12-31): the AI talks only in Bun command loops, with no tokenizer and single bytes. Kimi was trained
on word pieces, so with Kimi on the rule did not hold. This is a try at replacing Kimi's word table at both ends with
networks of neurons, with Kimi's layers left as they are. It is **on by default since 2027-01-01, by the owner's choice,
although it does not come close to the word table yet: with it, Kimi's chat replies are garbled or empty.**
`NEUROCLAW_KIMI_BYTE_NETS=off`, or the "Byte ear and mouth" switch on `/net-skills`, goes back to the word table.

It works only where the taught nets are: `send.txt`, `ear.txt` and `mouth.txt` in `<model>/byte-nets/`. They are not in
this repository or in its releases. Without all three files Kimi uses its word table as before.

## How it works

- **Send neuron.** After each byte it says whether a chunk ends there. It sees 16 bytes back and 8 ahead.
- **Ear.** A recurrent net reads a chunk's bytes one at a time and gives one vector of the size Kimi's first layer reads.
  The five chat markers are five vectors of the ear.
- **Mouth.** A recurrent net reads Kimi's last state (after its last norm) and writes one byte at a time, each byte seeing
  the bytes before it, until its end-of-chunk or end-of-turn neuron fires. What it writes goes back in through the ear.
- **Teacher.** The word table is used only while teaching: where Kimi's training cut text (send neuron), which vector
  each piece had (ear), and the whole spread of Kimi's next guess turned into bytes (mouth: the chance of a byte is the
  sum of the chances of every piece that starts with it).

Code: `models && skills/core/open-model/byte-nets.ts`, `scripts/byte-nets.mjs` (`read`, `teach-send`, `teach-ear`,
`teach-mouth`, `measure`, `ask`, `bench`), tests in `test/platform/byte-nets.test.mjs`. Weights are text in
`<model>/byte-nets/`.

The Dec 9 translators (`zip-translator.ts`) failed partly from their design: the speller guessed all 32 letters at
once, and the encoder added its letters up without order. Both are recurrent here.

## Measured (real Moonlight 16B, 2027-01-01, 4 cloud cores)

Taught for about 3 hours: send neuron 15 minutes, ear 60 minutes (74,620 pieces), mouth 45 minutes on 10,142 lessons
(all Kimi could read in the time, at 0.4 to 0.8 s a piece).

| | Result |
| --- | --- |
| Send neuron cuts where the word table cuts | 97.65% of unseen bytes |
| Ear's vectors against the word table's | cosine 0.44 (1 = the same) |
| Mouth on unseen states | 1.78 nats a step; Kimi's own spread is 0.39; 0.88 on the lessons it was taught (too few lessons) |

Nats per byte on unseen text (504 bytes, lower is better):

| | nats per byte |
| --- | --- |
| Word table in and out (today) | **0.45** |
| Ear in (the word table's cuts), word table out | 2.15 |
| Word table in, mouth out | 2.74 |
| Bytes only (send neuron, ear, mouth) | 4.09 |

"What is the capital of France?" and "How many legs does a spider have?" through bytes only: empty answers (the mouth
ends the turn at once).

### Second round (option B, 2027-01-01): more lessons for the mouth

Kimi read about 4 more hours of text: 48,000 mouth lessons instead of 10,000. The mouth was taught 90 more minutes and
stopped when it stopped getting better on unseen states.

| | First round | Second round |
| --- | --- | --- |
| Mouth on unseen states (Kimi's own spread 0.49) | 1.78 nats a step | 1.48 |
| Word table in, mouth out (nats per byte; word table 0.45) | 2.74 | 2.23 |
| Bytes only (nats per byte) | 4.09 | 3.46 |

"What is the capital of France?" through bytes only: "AAthis". More lessons help the mouth, slowly (five times the
lessons took a fifth off its error), and the ear (2.15 on its own) is now what holds bytes-only back most.

### In the app (2027-01-01, the nets of the second round)

In the running app the chat shows no answer, not even a garbled one. The reply has to be command code
(``say(`Paris`)``), and the mouth ended its turn without writing a byte:

| Asked in the app | Nets on | Nets off |
| --- | --- | --- |
| What is the capital of France? | "one brain has nothing trained to say here yet." after 56 s | "Paris" after 42 s |
| The same, hi, and How many legs does a spider have?, in an incognito chat | "(no reply)" to all three, 18 to 33 s each | "The capital of France is Paris." (only this one asked) |

## What it would take

- **The mouth is short of lessons**, not of design: 0.88 on taught states, 1.78 on new ones. Kimi reads about 5,000
  pieces an hour here, because the teacher needs Kimi's scores for all 163,840 pieces at every position. Some 20 times more
  lessons is days of reading on this machine.
- **The ear levelled off at cosine 0.44.** Much of each piece's vector is not in its letters. Teaching it only against
  the vectors does not get further; it would need to learn from what Kimi does with its vectors (gradients through
  Kimi's layers), which this framework has no code for, and which would be about one piece a second on a CPU.
- Retraining Kimi's own layers on bytes would remove the problem at the root, but needs GPUs for weeks.

With the nets on, the rule "no tokenizer" holds for Kimi's chat replies too, at the price of their sense. Where the nets
are missing or switched off, Kimi still uses its word table.
