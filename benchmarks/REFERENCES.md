# Reference points for the mesh benchmarks

Written 2026-12-04. The harness reports held-out **nats per byte** (lower is better). Bits per byte = nats / 0.6931.
Two kinds of reference are below: ones measured here on the same data, and published ones on other data. Only the first kind is
directly comparable.

## 1. Same data, same split (directly comparable)

`node benchmarks/reference_points.mjs` (Node built-ins only; results in `benchmarks/results/reference/points.json`).
Data: `loadData()` as of 2026-12-04, train 1,405,248 bytes, test 112,609 bytes (test sha256 prefix `a87ecd0b0f9472fb`).
The docs/wiki corpus has grown since the 2026-11-29 runs (their test split was 51,200 bytes), so compare these with runs made on this data
(the `hard` phase), not with the older `full.json` numbers.

| reference | nats/byte | bits/byte | notes |
|---|---|---|---|
| uniform over 256 bytes | 5.545 | 8.000 | |
| byte unigram (order 0) | 3.333 | 4.808 | |
| byte 2-gram | 2.700 | 3.895 | Witten-Bell interpolation, counts from train |
| byte 3-gram | 2.199 | 3.173 | |
| gzip -9, test alone | 2.196 | 3.168 | |
| gzip -9, train as context | 2.143 | 3.092 | deflate sees only a 32 KiB window |
| brotli q11, test alone | 1.885 | 2.719 | brotli ships a built-in English dictionary |
| byte 4-gram | 1.856 | 2.677 | |
| brotli q11 (16 MiB window), train as context | 1.724 | 2.487 | |
| **byte 5-gram** | **1.755** | **2.532** | best n-gram order here; 6 and 7 overfit (1.805, 1.896) |

**What this says.** At level 3 (about 23k parameters, 1,500 steps) every trained model in `REPORT.md` sat between the byte 3-gram and gzip
(GRU 2.13, mesh 2.36 on the older split). A plain count table of 5-byte contexts beats all of them by a wide margin. These tiny models are
far below what the data supports; the rematch (`--phase hard`) tests whether more size and training close that gap.

## 2. Published results (other data, other scale: context only)

These are on Wikipedia (enwik8, text8) or Shakespeare, with 10^2 to 10^4 times more parameters and far more training. They show where the
ceiling is, not how the mesh ranks.

| system | data | params | result | source |
|---|---|---|---|---|
| gzip -9 | enwik8 | - | 2.92 bits/byte (36,445,248 bytes) | [Large Text Compression Benchmark](https://mattmahoney.net/dc/text.html) |
| bzip2 -9 | enwik8 | - | 2.32 bits/byte | same |
| xz (preset 9e, 1 GiB dict) | enwik8 | - | 1.98 bits/byte | same |
| LSTM, 2000 units | enwik8 | 18M | 1.461 bpc | [Merity et al. 2018, table 3](https://arxiv.org/pdf/1803.08240) |
| 3-layer LSTM (AWD-style) | enwik8 | 47M | 1.232 bpc | same |
| mLSTM | enwik8 | 46M | 1.24 bits/byte | [Al-Rfou et al. 2018, table 3](https://arxiv.org/html/1808.04444) |
| T12 transformer | enwik8 | 44M | 1.11 bits/byte | same |
| T64 transformer | enwik8 | 235M | 1.06 bits/byte | same |
| nncp v3.2 (LSTM/transformer compressor) | enwik8 | - | 1.19 bits/byte (14,915,298 bytes) | [Large Text Compression Benchmark](https://mattmahoney.net/dc/text.html) |
| cmix v21 | enwik8 | - | 1.17 bits/byte (14,623,723 bytes) | same |
| nanoGPT, 4 layers, 128 wide, CPU, 2,000 iters | Shakespeare chars | about 0.8M (my estimate from its config) | 1.88 nats/char val | [nanoGPT README](https://github.com/karpathy/nanoGPT) |
| nanoGPT, 6 layers, 384 wide, A100, about 3 min | Shakespeare chars | about 10.7M (my estimate from its config) | 1.47 nats/char val | same |

**Reading across.** At large scale on Wikipedia, recurrent models (LSTM) and transformers both reach about 1.1 to 1.3 bits/byte, and the
best transformers win. At the scale the harness can run in pure JavaScript, the ranking is GRU < RNN < mesh < attention (REPORT.md); the
published work says attention's disadvantage at tiny size is expected and does not carry over to large models. Nothing published tests this
mesh, so there is no outside number for it.
