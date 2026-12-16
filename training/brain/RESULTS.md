# Brain chat on real EEG: results (2026-12-15)

Data: PhysioNet EEG Motor Movement/Imagery (eegmmidb 1.0.0, Schalk et al. 2004, ODC-By 1.0), all 109 people,
64 channels at 160 Hz. Downloaded with `decoder.mjs fetch` (physionet.org, or PhysioNet's own AWS Open Data copy).
Every score is on **imagined** trials the decoder never trained on. Chance is 50% for both two-way tasks.
"Clearly above chance" = the person's score beats 50% by two standard errors of a coin over their 45 trials (>= 65%).

## Left hand vs right hand (what mind chat uses)

| decoder | test | mean per person | people clearly above chance |
|---|---|---|---|
| first one (band power, 2 s, softmax) | each person alone | 56.6% | 28 / 109 |
| first one | people it never saw (27) | 50.1% | (chance) |
| **FBCSP** (this change) | each person alone, 2 runs -> 3rd | 60.8% | 30 / 109 |
| **FBCSP** | people it never saw (all 109, 4 groups) | **65.3%** (median 62.2%) | 45 / 109 |
| **FBCSP** | everyone else + the person's own 2 runs -> 3rd | **66.2%** (median 64.4%) | 51 / 109 |

**When it waits until it is sure** (people it never saw): sure >= 0.6: 70.1% right on 69% of tries; >= 0.7: 76.0% on 41%;
>= 0.8: 81.6% on 20%. Mind chat uses 0.7 by default and asks again otherwise.

**Replay through mind chat** (a decoder trained on people 11-109 only, replaying every imagined left/right run of people
1-10, 30 recordings, 450 cues): it answered 133 times (30%) and was right 108 times (**81%**). It is very uneven: person 7
got 38 of 38, while persons 3, 5 and 9 together got 10 of 26 (worse than a coin).

## Both fists vs both feet

| decoder | test | mean per person | clearly above chance |
|---|---|---|---|
| first one | each person alone | 59.0% | 29 / 109 |
| first one | people it never saw | 51.2% | (chance) |
| **FBCSP** | each person alone | **69.0%** | 63 / 109 |
| **FBCSP** | people it never saw | 65.8% | 49 / 109 |
| **FBCSP** | everyone else + own 2 runs | 68.3% | 59 / 109 |

When sure >= 0.7 (never seen): 74.3% right on 50% of tries.

## Rest vs left vs right (not useful)

Rest makes up half the windows, so always saying "rest" already scores 50%. The first decoder: 49.0% alone, 37.3% on
new people. FBCSP: about 57% alone and 54% on new people. Not good enough to steer a conversation; not used.

## What changed (all own code, Node built-ins only)

`csp.mjs`: zero-phase band-pass (biquads), per-band covariances, Jacobi eigen-decomposition, Euclidean alignment,
CSP, shrinkage LDA. `decoder.mjs`: 21 motor-strip channels, 3.5 s from 0.5 s after the cue, 8 bands (4-40 Hz),
2 CSP pairs per band, and the real-movement runs added as training data only. `--method bandpower` keeps the old one.
`mind-chat.mjs`: a one-minute warm-up (imagine left, right, ...) to line a new head up with the 109 (labels unused),
sure >= 0.7 before acting, 5 tries.

## Honest limits

- About 6 in 10 people are not clearly readable with this setup, even after training on their own runs.
- "People it never saw" still lines each person up with their own unlabelled trials, which live use gets from the
  warm-up; without that the same decoder is close to chance on a new head.
- Published deep-learning results on this dataset are higher (from memory, not checked here: around 80% for two
  classes); that needs a convolutional net, which would be the next step if this is worth more work.
- These decoders are for a 64-channel research cap (they read FC/C/CP 1-6 and z). A headset with fewer or other
  channels needs its own training: record a few runs of left/right imagery with it and run `decoder.mjs train` on those.

Trained decoders (all 109 people): `decoders/left-right.json`, `decoders/hands-feet.json` (~17 KB each, numbers only;
trained on PhysioNet eegmmidb, ODC-By 1.0: Schalk et al., IEEE TBME 51(6):1034-1043, 2004; Goldberger et al., PhysioNet).
