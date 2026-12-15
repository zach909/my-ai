# training/brain/: brain chat

The owner asked on 2026-12-15 to talk to the AI with his brain and have it answer out loud. This folder is the part that
can honestly be built:

- `edf.mjs` reads EDF and EDF+ files (the format EEG recordings come in). It's written here, Node built-ins only.
- `decoder.mjs` reads 3.5 s of EEG and says which imagined movement it was (left or right hand, or hands or feet).
  Default method FBCSP (`csp.mjs`): band-pass into 8 bands, learn per band the channel mixtures whose power differs
  most between the two movements, read their log power with a shrinkage LDA. Trained on PhysioNet's motor recordings
  (109 people, ODC-By), imagined and real movements; scored only on imagined trials it never saw. `--method bandpower`
  keeps the first, weaker reader.
- **Results on all 109 people: [RESULTS.md](RESULTS.md).** Left vs right: 65% on people it never saw (chance 50%),
  76% when it waits until it is sure (it then answers about 4 tries in 10). About 4 people in 10 are clearly readable.
- `decoders/left-right.json` and `decoders/hands-feet.json` are the trained decoders (all 109 people).
- `mind-chat.mjs` is the conversation. It starts with a one-minute warm-up (imagine left, right, ...) that lines your
  head up with the 109 people. Then the AI speaks (with `spd-say` if installed), offers two replies (Ideas, or
  yes/no), and you imagine squeezing your left or right hand to pick one. The pick goes to `/api/chat` and the loop
  repeats. The EEG comes over plain UDP lines, standard input, or a replayed EDF file. Off by default, run by hand,
  never opens a browser.

```bash
node training/brain/decoder.mjs fetch                       # all 109 people, ~3.2 GB (physionet.org or its AWS copy)
node training/brain/decoder.mjs eval --task lr               # the scores in RESULTS.md (~3 min on 4 cores)
node training/brain/decoder.mjs train --task lr --out ~/.neuroclaw/eeg/decoder-lr.json
node training/brain/mind-chat.mjs --decoder training/brain/decoders/left-right.json --replay ~/.neuroclaw/eeg/eegmmidb/S007/S007R08.edf --offline --fast
node training/brain/mind-chat.mjs --decoder training/brain/decoders/left-right.json --udp 12345          # a live headset
```

**What EEG cannot do.** Scalp EEG cannot read imagined sentences. Measured here: 65% on average for two choices on
new people, from 36% to 98% depending on the person, and about 6 in 10 people are not clearly readable. So a "sentence" is
built from yes/no and two-way choices. A live headset needs its own calibration: record a few runs of left/right
imagery with your headset and train on those. A decoder trained on PhysioNet's 64-channel cap will not transfer as-is
to a 4-channel consumer band.
