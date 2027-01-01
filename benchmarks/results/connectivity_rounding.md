# Connectivity-aware rounding: results (2026-12-14)

Owner's idea: "when a neuron has few neurons it rounds up, so a neuron with lots rounds down".
Run: `node benchmarks/connectivity_rounding_benchmark.mjs --model <ckpt> --windows 60 --bits 6,5,4 --amounts 0.25,0.1 --seeds 8`
on the two trained trainer checkpoints (cloud-large 78k params, cloud-small 24k). Score: held-out (sealed test split)
nats/byte over 3 text tracks x 60 windows; lower is better. Controls use 8 seeds (mean shown).
The full 0.5 push (pure ceil/floor) was run once at 8..3 bits on the large model and lost everywhere (+0.02 at 8-bit,
+4.3 at 4-bit), so the sweep below uses smaller pushes. Raw rows: `connectivity_rounding_{large,small}.json`.

| model | bits | nearest | owner rule 0.1 | graded 0.25 | graded 0.1 | shuffled 0.25 (control) | reverse 0.1 |
|---|---|---|---|---|---|---|---|
| large | 6 | 2.132 | 2.121 | 2.123 | 2.127 | 2.125 | 2.121 |
| large | 5 | 2.299 | 2.390 | 2.327 | **2.283** | 2.359 | 2.409 |
| large | 4 | 3.780 | 3.595 | **3.506** | 3.642 | 3.853 | 6.003 |
| small | 6 | **2.449** | 2.454 | 2.450 | 2.454 | 2.450 | 2.460 |
| small | 5 | 2.570 | **2.557** | 2.572 | 2.572 | 2.564 | 2.575 |
| small | 4 | 2.933 | 3.053 | 2.957 | 2.934 | **2.879** | 3.104 |

Full precision: large 2.060, small 2.432.

Verdict: not a validated win. It was off for that reason until 2027-01-01, when the owner chose to turn it on by default
(`NEUROCLAW_CONNECTIVITY_ROUNDING=off` for plain rounding). No new measurement came with that change.
- At 6 bits (the only width here that stays close to full precision) every variant is within about 0.01 of nearest,
  and so are the controls: noise.
- The one large gain (large model, 4 bits, graded 0.25: 3.51 vs 3.78, better than all 8 shuffled seeds) does not
  repeat on the small model (2.96 vs 2.93, shuffled control better), and at 4 bits both models are far from full
  precision anyway.
- The owner's direction does beat the opposite one (reverse) almost everywhere, so connectivity does say something
  about which way is less harmful; it just does not beat plain nearest rounding reliably.
