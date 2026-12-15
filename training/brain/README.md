# training/brain/: brain chat

The owner asked on 2026-12-15 to talk to the AI with his brain and have it answer out loud. This folder is the part that
can honestly be built:

- `edf.mjs` reads EDF and EDF+ files (the format EEG recordings come in). It's written here, Node built-ins only.
- `decoder.mjs` is a small net that reads 2 s of EEG and says which imagined movement it was (left or right hand,
  hands or feet, or rest). It uses log mu and beta band power on every channel and a softmax reader. It is trained and
  scored on PhysioNet's motor-imagery recordings (109 people, ODC-By). It reports scores within each person (train on
  two runs, test on the third) and across people (people it never saw), always next to chance.
- `mind-chat.mjs` is the conversation. The AI speaks (with `spd-say` if installed), offers two replies (Ideas, or
  yes/no), and you imagine squeezing your left or right hand to pick one. The pick goes to `/api/chat` and the loop
  repeats. The EEG comes over plain UDP lines, standard input, or a replayed EDF file. Off by default, run by hand,
  never opens a browser.

```bash
node training/brain/decoder.mjs fetch --subjects 1-20                           # needs physionet.org reachable
node training/brain/decoder.mjs train --subjects 1-20 --task lr --out ~/.neuroclaw/eeg/decoder-lr.json
node training/brain/mind-chat.mjs --decoder ~/.neuroclaw/eeg/decoder-lr.json --replay ~/.neuroclaw/eeg/eegmmidb/S020/S020R12.edf --offline
node training/brain/mind-chat.mjs --decoder ~/.neuroclaw/eeg/decoder-lr.json --udp 12345                    # a live headset
```

**What EEG cannot do.** Scalp EEG cannot read imagined sentences. Reported motor-imagery accuracy on this kind of data
is typically somewhere between chance and about 80% for two classes, and it varies a lot from person to person (that
range is from memory, not checked here). Some people do not get above chance at all. So a "sentence" is
built from yes/no and two-way choices. A live headset needs its own calibration: record a few runs of left/right
imagery with your headset and train on those. A decoder trained on PhysioNet's 64-channel cap will not transfer as-is
to a 4-channel consumer band.
