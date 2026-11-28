// Analytic cost model for the resource-matched comparison. Everything here is a formula over the model shape, written
// by reading the loops in tiny-lm.mjs / res-lm.mjs line by line (comments say which loop). Nothing is measured here.
//
// Conventions (stated once, applied to every model):
//   multiply-add            = 2 FLOPs
//   add, sub, mul, compare  = 1 FLOP
//   div, sqrt, exp, tanh    = 1 FLOP each (real hardware spends 5-20x more cycles on these, so models heavy in
//                             tanh / exp / div (GRU, RNN, softmax, mesh) are UNDERCOUNTED relative to matmul-heavy ones;
//                             the wall-clock cross-check in resource_compare.mjs exists to expose that)
//   memory copies, fills, typed-array views, Map lookups = 0 FLOPs (their time shows up only in the timer)
//   the Vale ledger's arithmetic is counted (as "ledger" ops) but its Map/Array bookkeeping time is not.
//
// cfg = { fam, d, hidden, T, L, heads, H, V, mesh } as in res-lm.mjs. Counts are per sequence of T bytes unless stated.
import { MESH_DEFAULTS } from './tiny-lm.mjs';

export const BYTES_F64 = 8, BYTES_F32 = 4;
const resolveMesh = (cfg) => ({ ...MESH_DEFAULTS, ...(cfg.mesh || {}) });

/** Mean number of active source blocks per non-driven target (ElasticCoreBlock: always N-1; density < 1 keeps a fraction). */
export function meanSources(cfg, kept = null) {
  const me = resolveMesh(cfg), N = me.N, nd = Math.min(me.drive, N);
  const total = kept ?? Math.round(N * (N - 1) * me.density);
  // driven targets do not execute; assume the kept blocks are spread evenly over targets
  return (total / N);
}

const lnF = (d) => 9 * d + 4;     // layer-norm forward per token (mean, var, rstd, normalise, scale, shift)
const lnB = (d) => 13 * d + 2;    // layer-norm backward per token
const geluF = 9, geluB = 18;      // per element
const ledgerOps = (N, SD) => 7 * N * N + 3 * N + 3 * SD * N + 0.1 * N; // per byte: delta + N x updateNeuronValue + decay

/** Mixer cost per sequence, forward / backward / inference-per-token. */
export function mixerFlops(cfg, o = {}) {
  const { fam, d, T, heads = 4, H = d } = cfg, P = T * (T + 1) / 2;
  if (fam === 'none') return { fwd: 0, bwd: 0, tok: () => 0 };
  if (fam === 'attn') return {
    fwd: 8 * T * d * d + P * (4 * d + 6 * heads),
    bwd: 16 * T * d * d + P * (8 * d + 5 * heads),
    // one new byte, c = number of positions it attends over (itself included)
    tok: (c) => 8 * d * d + c * (4 * d + 6 * heads),
  };
  if (fam === 'gru') return {
    fwd: T * (8 * d * H + 6 * H * H + 15 * H), bwd: T * (16 * d * H + 12 * H * H + 22 * H),
    tok: () => 8 * d * H + 6 * H * H + 15 * H,
  };
  if (fam === 'rnn') return {
    fwd: T * (4 * d * H + 2 * H * H + H), bwd: T * (8 * d * H + 4 * H * H + 5 * H),
    tok: () => 4 * d * H + 2 * H * H + H,
  };
  if (fam === 'mesh') {
    const me = resolveMesh(cfg), { N, SD, K } = me, nd = Math.min(me.drive, N), c = o.meanSources ?? meanSources(cfg);
    // executed target-ticks per byte: K * (N - driven) minus the ones the router froze (measured, o.gatedPerByte)
    const exec = K * (N - nd) - (o.gatedPerByte ?? 0);
    const inject = 2 * d * SD + SD;                                        // tanh(h1 . W_in): one vector, copied into driven neurons
    const route = me.moe ? 6 * d + 6 + N : 0;                              // meshRoute: norm, two signature dots, compare
    const tickF = SD * (2 * SD * c + 7);                                   // per executed target-tick: sum of c SDxSD blocks, bias, tanh, vale blend
    const readF = 2 * N * SD + 2 * SD * d + (me.qil ? 12 * d + 7 : 0);     // mean over neurons, output projection, QIL phasors
    const tickB = SD * (9 + 4 * SD * c);                                   // per executed target-tick backward
    const readB = 4 * SD * d + 2 * N * SD + (me.qil ? 16 * d : 0) + N * SD // out-proj, mean, QIL, carry add
      + nd * (4 * d * SD + 3 * SD);                                        // injection backward (per driven neuron)
    const ledger = me.vale === 'ledger' ? ledgerOps(N, SD) : 0;
    return {
      fwd: T * (inject + route + exec * tickF + readF), bwd: T * (exec * tickB + readB),
      ledgerPerByte: ledger, ledgerPerSeq: T * ledger, routePerByte: route, tickPerByte: exec * tickF, injectPerByte: inject, readPerByte: readF,
      tok: () => inject + route + exec * tickF + readF,
    };
  }
  throw new Error('unknown family ' + fam);
}

/** Training FLOPs for ONE optimiser step of `batch` sequences, split by part. */
export function trainStepFlops(cfg, batch, o = {}) {
  const { d, hidden, T, L = 1, V = 256, fam } = cfg, mx = mixerFlops(cfg, o);
  const perLayerFwd = T * (lnF(d) + lnF(d) + 2 * d + 2 * d * hidden + hidden * geluF + 2 * hidden * d) + mx.fwd;
  const perLayerBwd = T * (lnB(d) + lnB(d) + 8 * d * hidden + 20 * hidden + d) + mx.bwd;
  const emb = T * d + 2 * T * d;
  const head = T * (lnF(d) + 2 * V * d + 5 * V + 1 + 2 * V + 4 * V * d + lnB(d));
  const fwdBwdSeq = emb + L * (perLayerFwd + perLayerBwd) + head;
  const ledger = (mx.ledgerPerSeq ?? 0) * L;
  const params = o.paramCounts; // [{n, decay, plast, frozen}]
  let opt = 0; if (params) for (const p of params) if (!p.frozen) opt += p.n * (19 + (p.decay ? 3 : 0) + (p.plast ? 1 : 0));
  return { perSeq: fwdBwdSeq, mixer: L * (mx.fwd + mx.bwd), ledger, optimiser: opt, total: batch * (fwdBwdSeq + ledger) + opt };
}

/** Inference FLOPs per byte (forward only, softmax included, CE excluded). c = attention context length. */
export function inferFlopsPerByte(cfg, c, o = {}) {
  const { d, hidden, L = 1, V = 256 } = cfg, mx = mixerFlops(cfg, o);
  const perLayer = lnF(d) + lnF(d) + 2 * d + 4 * d * hidden + hidden * geluF + mx.tok(c) + (mx.ledgerPerByte ?? 0);
  return d + L * perLayer + lnF(d) + 2 * V * d + 5 * V;
}
/** Average over the positions of a T-byte window (what the evaluation forward pass does) and the steady state at a full window. */
export function inferFlopsAvgWindow(cfg, o = {}) { let s = 0; for (let c = 1; c <= cfg.T; c++) s += inferFlopsPerByte(cfg, c, o); return s / cfg.T; }

/** Elements (not bytes) a streaming float32 implementation must keep between two bytes, and its scratch for one byte. */
export function inferStateElems(cfg) {
  const { fam, d, hidden, T, L = 1, V = 256, heads = 4, H = d } = cfg;
  let persist = 0, fixed = 0, scratch = 2 * d + 2 * hidden + 2 * V + d; // x, h, MLP u/a, logits, probs
  if (fam === 'attn') { persist = L * 2 * T * d; scratch += 4 * d + heads * T; }
  else if (fam === 'gru') { persist = L * H; scratch += 8 * H; }
  else if (fam === 'rnn') { persist = L * H; scratch += 2 * H; }
  else if (fam === 'mesh') {
    const me = resolveMesh(cfg), { N, SD, K } = me; persist = L * N * SD;
    if (me.vale !== 'off') persist += L * N;                  // vale per neuron (static values or ledger points)
    if (me.vale === 'ledger') persist += L * 2;               // ledger step counter + total
    fixed = L * (N * N / 4 /* mask bytes as f32 elems */ + (me.moe ? 2 * d + N / 4 : 0) + (me.qil ? 11 * d : 0));
    scratch += 2 * N * SD + 3 * SD + d + (K + 1) * 0;
  }
  return { persist, fixed, scratch };
}
