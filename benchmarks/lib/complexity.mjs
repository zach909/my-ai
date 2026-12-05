// complexity_bits(model, precision): log2 of the number of distinct networks you could get by randomising everything.
//
//   free numeric value            -> precision_bits each
//   discrete structural choice    -> log2(number of options)
//   constants / hard-wired / frozen-and-not-random -> 0
//
// Assumptions (stated so they can be changed, not hidden):
//  * A frozen buffer that is DRAWN AT RANDOM per seed (mesh routing signatures, QIL phases, a frozen-mixing control)
//    is part of "the space of networks you could get by randomising everything", so it counts by default
//    (opts.frozenRandom = 'count'). Pass 'exclude' to drop them (reads "anything frozen does not count" literally).
//  * Dead entries do not count: weight blocks removed by the connection mask are not free values; the mask itself
//    costs log2 C(P, k) bits (which k of the P possible source->target pairs exist).
//  * Hard-coded wiring costs 0: the 'static' vale (neuron 1 = 0.9, rest 0.1), the input-source flag, which neuron is
//    driven (neuron 0), the two-region MoE grouping, K settle ticks, the diagonal-free block layout.
//  * Vale 'ledger' (real ValueRangeAllocator / asi_core ValeSystem): one real number per neuron under a zero-sum
//    constraint -> (N-1) free values at precision_bits. (Its box constraints would lower this; ignored = upper bound.)
//  * Hub assignments / routing tables: no "hub" mechanism exists in this repo (grep onebrain.ts, asi_core/). The
//    nearest things (MoE grouping, router signatures) are counted as above.
//  * Symmetry (permuting hidden units gives the same function) is NOT divided out: the metric is defined on
//    configurations, not functions. `symmetryBitsIgnored` reports the size of that overcount for information.

export function log2Choose(n, k) {
  // log2 C(n, k) via log-gamma free summation (exact enough for n up to ~1e6)
  if (k < 0 || k > n) return 0;
  k = Math.min(k, n - k);
  let s = 0;
  for (let i = 1; i <= k; i++) s += Math.log2(n - k + i) - Math.log2(i);
  return s;
}
const log2Fact = (n) => { let s = 0; for (let i = 2; i <= n; i++) s += Math.log2(i); return s; };

/** Mechanism a parameter belongs to, by name (names come from benchmarks/lib/tiny-lm.mjs). */
export function mechanismOf(name) {
  if (name === 'emb' || name === 'pos') return 'embeddings+positions';
  if (name.startsWith('ln')) return 'layer norms';
  if (name.startsWith('mlp')) return 'MLP';
  if (name.startsWith('attn.')) return 'attention mixer';
  if (name.startsWith('gru.')) return 'GRU mixer';
  if (name.startsWith('rnn.')) return 'RNN mixer';
  if (name === 'qil.taps') return 'QIL layer taps (learned)';
  if (name === 'mesh.w') return 'mesh: mixing weights';
  if (name === 'mesh.b') return 'mesh: biases';
  if (name === 'mesh.vale') return 'mesh: learned vale';
  if (name === 'mesh.in' || name === 'mesh.out') return 'mesh: input/output projections';
  return 'other: ' + name;
}

/** Generic form: items are { mechanism, kind: 'numeric'|'discrete', count?, options?, note? }. */
export function complexityFromItems(items, precision) {
  const per = {}; let total = 0;
  for (const it of items) {
    const bits = it.kind === 'numeric' ? it.count * precision : it.bits !== undefined ? it.bits : Math.log2(it.options);
    per[it.mechanism] = (per[it.mechanism] || 0) + bits; total += bits;
  }
  return { bits: total, perMechanism: per };
}

/** Items for a tiny-lm model object (createLM result). */
export function itemsOfModel(m, opts = {}) {
  const frozenRandom = opts.frozenRandom || 'count';
  const items = [];
  for (const p of m.params) {
    let n = p.n;
    if (p.name === 'mesh.w') { // diagonal blocks are hard-wired zero; masked blocks are dead
      const { N, SD } = m.mesh; let kept = 0; for (let t = 0; t < N * N; t++) kept += m.mask[t];
      n = m.elemKept !== undefined ? m.elemKept : kept * SD * SD;
    }
    const mech = mechanismOf(p.name);
    if (p.frozen && frozenRandom === 'exclude') { items.push({ mechanism: mech, kind: 'numeric', count: 0, note: 'frozen, excluded' }); continue; }
    items.push({ mechanism: mech, kind: 'numeric', count: n });
  }
  if (m.mesh) {
    const { N, SD, d } = { ...m.mesh, d: m.cfg.d };
    const P = N * (N - 1); let kept = 0; for (let i = 0; i < N * N; i++) kept += m.mask[i];
    if (m.maskBlocks !== undefined) items.push({ mechanism: 'mesh: connection mask (which blocks exist; structured, SynapseGraph port)', kind: 'discrete', bits: log2Choose(P, m.maskBlocks) });
    else if (m.elemKept !== undefined) items.push({ mechanism: 'mesh: connection mask (which entries exist)', kind: 'discrete', bits: log2Choose(P * SD * SD, m.elemKept) });
    else if (kept < P) items.push({ mechanism: 'mesh: connection mask (which pairs exist)', kind: 'discrete', bits: log2Choose(P, kept) });
    if (m.mesh.vale === 'ledger') items.push({ mechanism: 'Vale ledger (zero-sum values)', kind: 'numeric', count: N - 1 });
    if (m.mesh.moe && frozenRandom === 'count') items.push({ mechanism: 'MoE router signatures (frozen random)', kind: 'numeric', count: 2 * (d - 1) });
    if (m.mesh.qil && m.mesh.qil !== 'learned' && frozenRandom === 'count') items.push({ mechanism: 'QIL proxy phases (frozen random)', kind: 'numeric', count: 3 * d });
  }
  return items;
}

export function complexity_bits(model, precision, opts = {}) {
  const r = complexityFromItems(itemsOfModel(model, opts), precision);
  let sym = 0;
  if (model.mesh) sym = log2Fact(model.mesh.N - 1); // neurons 1..N-1 are interchangeable only if vale/driven/group do not tell them apart: upper bound
  if (model.cfg.mix === 'attn') sym = log2Fact(model.cfg.heads);
  if (model.cfg.mix === 'gru') sym = log2Fact(model.cfg.gruH);
  if (model.cfg.mix === 'rnn') sym = log2Fact(model.cfg.rnnH);
  return { precision, bits: r.bits, perMechanism: r.perMechanism, symmetryBitsIgnored: sym };
}

/** Held-out bits the model captures vs a trivial unigram model: (unigramLoss - modelLoss) * bytes / ln 2. */
export function effective_complexity(modelNatsPerByte, unigramNatsPerByte, heldOutBytes) {
  return (unigramNatsPerByte - modelNatsPerByte) * heldOutBytes / Math.LN2;
}
