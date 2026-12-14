// A byte-level language model with a swappable sequence-mixing block, written by hand with
// Float64Array and Node built-ins only (no packages, no tokenizer: the vocabulary is the 256 byte values).
//
//   mix = 'attn'  causal multi-head self-attention (the TinyGPT baseline)
//   mix = 'mesh'  the elastic mesh: the same maths as ElasticCoreBlock.forward in
//                 "models && skills/core/onebrain.ts", made differentiable (back-propagation through
//                 the settle ticks and through the state that carries from one byte to the next)
//   mix = 'gru'   a GRU layer (hidden size cfg.gruH) in the same residual slot, with BPTT (h0 = 0 per sequence)
//   mix = 'rnn'   a plain tanh RNN layer (hidden size cfg.rnnH) in the same residual slot, with BPTT (h0 = 0 per sequence)
//   mix = 'none'  no mixing at all (floor: each byte is predicted from itself only)
//
// Everything else is identical between variants: embeddings, positions, layer norms, MLP, tied output head,
// the optimiser, the schedule, the batches (same seed -> same batches) and the shared initial weights.
//
// ElasticCoreBlock has no backward pass and takes one vector per call, so it cannot be trained as shipped.
// `meshForwardSeq` reproduces its forward pass exactly (checked against the real class by
// `node benchmarks/mesh_vs_attention.mjs --selfcheck`) and `meshBackwardSeq` is the hand-derived gradient
// (checked against finite differences by the same command).

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function normal(rng) {
  let u = 0;
  while (u === 0) u = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

export class Param {
  constructor(name, n, decay) {
    this.name = name; this.n = n; this.decay = decay;
    this.w = new Float64Array(n); this.g = new Float64Array(n);
    this.m = new Float64Array(n); this.v = new Float64Array(n);
    this.plast = null; // per-element update multiplier (Vale plasticity), or null for 1
    this.frozen = false;
  }
}

/** Default mesh options = what the trainer's elastic path already does (static vale, input flag, neuron 0 driven). */
export const MESH_DEFAULTS = {
  N: 8, SD: 8, K: 2,
  vale: 'static',   // 'off' | 'static' (trainer.ts: neuron 1 = 0.9, rest 0.1; valeHot picks the neuron) | 'uniform' (all valeUniform, default 0.5) | 'ledger' (real ValueRangeAllocator)
  flag: true,       // input-source flag dimension (inputFlagDim 0) written into driven neurons
  density: 1.0,     // fraction of source->target blocks kept (ElasticCoreBlock itself is always 1.0)
  moe: false,       // net-skill / MoE routing proxy: activeGroups holds the state of the unselected group
  qil: false,       // QIL proxy: differentiable phasor interference on the mesh readout
  carry: true,      // state carries from one byte to the next (the mesh's only sequence channel)
  drive: 1,         // number of externally driven neurons (ElasticCoreBlock default: neuron 0 only)
  freeze: false,    // control: keep the mesh's own all-to-all weights at their initial values
  // Opt-in variants for the improvement rounds (benchmarks/BRUTAL.md). Defaults keep the shipped maths exactly.
  readout: 'mean',  // 'mean' (ElasticCoreBlock: average over neurons, SD values reach the output) | 'concat' (every neuron's state reaches the output)
  gate: false,      // 'unit': one gate per state element (input-dependent); 'unit-state': also from the neuron's own state at each tick (GRU-style). true: each non-driven neuron's retain fraction is sigmoid(b_n + u_n . injection) per byte, learned, instead of the fixed vale
  rgate: false,     // true: GRU-style reset gate; each neuron's state is scaled per value by sigmoid(b + U.inj + R.own state) before other neurons read it
  self: false,      // true: a neuron's own previous state also feeds its update (ElasticCoreBlock has no self blocks)
  wScale: 1,        // multiplier on the initial mixing weights (1 = ElasticCoreBlock's weightScale)
  rgInit: 2,        // initial reset-gate bias (2: starts mostly open, sigmoid(2) = 0.88; 0 starts at 0.5 like a GRU)
  gateWide: false,  // true: the state gate and the reset gate also read the full byte embedding through their own d x (N*SD) maps
  gateAll: false,   // true: the state gate (gate 'unit-state') and the reset gate read every neuron's state, not only the neuron's own
  maskExact: false, // true: density keeps exactly round(P * density) blocks (random per seed) instead of each block independently
  wide: false,      // true: every neuron also reads the full byte embedding (d values) through its own learned d x SD map, at every tick, instead of only the SD-value injection
  inject: 'drive',  // 'drive' (input overwrites the driven neurons only) | 'all' (also added, through a learned SDxSD map per neuron, to every neuron's update at every tick)
};

export function createLM(cfg, seed, util = {}) {
  const { V = 256, d = 32, T = 64, hidden = 128, heads = 4, mix = 'attn', gruH = d, rnnH = d, layers = 1 } = cfg;
  if (layers !== 1 && mix !== 'attn') throw new Error('layers > 1 is implemented for attention only');
  const mesh = mix === 'mesh' ? { ...MESH_DEFAULTS, ...(cfg.mesh || {}) } : null;
  const shared = mulberry32(seed * 7919 + 1);   // shared parts: identical for every variant at a given seed
  const own = mulberry32(seed * 104729 + 17);   // block-specific parts
  const params = [];
  const add = (name, n, decay) => { const p = new Param(name, n, decay); params.push(p); return p; };
  const fill = (p, rng, std) => { for (let i = 0; i < p.n; i++) p.w[i] = normal(rng) * std; };

  const E = add('emb', V * d, false); fill(E, shared, 0.02);
  const P = add('pos', T * d, false); fill(P, shared, 0.02);
  const ln1g = add('ln1.g', d, false), ln1b = add('ln1.b', d, false);
  const ln2g = add('ln2.g', d, false), ln2b = add('ln2.b', d, false);
  const lnfg = add('lnf.g', d, false), lnfb = add('lnf.b', d, false);
  ln1g.w.fill(1); ln2g.w.fill(1); lnfg.w.fill(1);
  const W1 = add('mlp.w1', d * hidden, true), b1 = add('mlp.b1', hidden, false);
  const W2 = add('mlp.w2', hidden * d, true), b2 = add('mlp.b2', d, false);
  fill(W1, shared, 1 / Math.sqrt(d)); fill(W2, shared, 0.5 / Math.sqrt(hidden));

  const m = { cfg: { V, d, T, hidden, heads, mix, gruH, rnnH, layers }, mesh, params, E, P, ln1g, ln1b, ln2g, ln2b, lnfg, lnfb, W1, b1, W2, b2, util };
  if (mix === 'attn') {
    m.Wq = add('attn.wq', d * d, true); m.Wk = add('attn.wk', d * d, true);
    m.Wv = add('attn.wv', d * d, true); m.Wo = add('attn.wo', d * d, true);
    for (const p of [m.Wq, m.Wk, m.Wv]) fill(p, own, 1 / Math.sqrt(d));
    fill(m.Wo, own, 0.5 / Math.sqrt(d));
  } else if (mix === 'gru') {
    const H = gruH;
    m.gWx = add('gru.wx', d * 3 * H, true); m.gUh = add('gru.uh', H * 3 * H, true); m.gB = add('gru.b', 3 * H, false); m.gWo = add('gru.wo', H * d, true);
    fill(m.gWx, own, 1 / Math.sqrt(d)); fill(m.gUh, own, 1 / Math.sqrt(H)); fill(m.gWo, own, 0.5 / Math.sqrt(H));
  } else if (mix === 'rnn') {
    const H = rnnH;
    m.rWx = add('rnn.wx', d * H, true); m.rUh = add('rnn.uh', H * H, true); m.rB = add('rnn.b', H, false); m.rWo = add('rnn.wo', H * d, true);
    fill(m.rWx, own, 1 / Math.sqrt(d)); fill(m.rUh, own, 0.5 / Math.sqrt(H)); fill(m.rWo, own, 0.5 / Math.sqrt(H));
  } else if (mix === 'mesh') {
    const { N, SD } = mesh;
    m.mW = add('mesh.w', N * N * SD * SD, true);   // [target][source][outDim][inDim] as in ElasticCoreBlock
    m.mB = add('mesh.b', N * SD, false);
    m.mIn = add('mesh.in', d * SD, true);          // input projection  [inputDim][stateDim]
    m.mOut = add('mesh.out', (mesh.readout === 'concat' ? N * SD : SD) * d, true); // output projection [stateDim (or neuron*stateDim)][outputDim]
    if (mesh.vale === 'learned') m.valeP = add('mesh.vale', N, false); // per-neuron vale logit, trained by exact gradient (sigmoid -> vale)
    const scale = Math.sqrt(1 / Math.max(1, N * SD)); // ElasticCoreBlock's default weightScale
    for (let i = 0; i < m.mB.n; i++) m.mB.w[i] = (own() * 2 - 1) * 0.05;
    for (let t = 0; t < N; t++) for (let s = 0; s < N; s++) {
      if (t === s && !mesh.self) continue;
      const base = (t * N + s) * SD * SD;
      for (let i = 0; i < SD * SD; i++) m.mW.w[base + i] = (own() * 2 - 1) * scale * (mesh.wScale ?? 1);
    }
    for (let i = 0; i < m.mIn.n; i++) m.mIn.w[i] = (own() * 2 - 1) * scale;
    for (let i = 0; i < m.mOut.n; i++) m.mOut.w[i] = (own() * 2 - 1) * scale;
    // density mask over ordered (target, source) pairs, fixed per seed
    m.mask = new Uint8Array(N * N);
    const mr = mulberry32(seed * 31337 + 5);
    for (let t = 0; t < N; t++) for (let s = 0; s < N; s++) m.mask[t * N + s] = (t !== s || mesh.self) && (mesh.density >= 1 || mr() < mesh.density) ? 1 : 0;
    if (mesh.maskExact && mesh.density < 1) { // opt-in: exactly round(P * density) blocks, chosen at random per seed, so every seed has the same size
      const pairs = []; for (let t = 0; t < N; t++) for (let s = 0; s < N; s++) if (t !== s || mesh.self) pairs.push(t * N + s);
      for (let i = pairs.length - 1; i > 0; i--) { const j = Math.floor(mr() * (i + 1)); [pairs[i], pairs[j]] = [pairs[j], pairs[i]]; }
      m.mask.fill(0); const k = Math.round(pairs.length * mesh.density); for (let i = 0; i < k; i++) m.mask[pairs[i]] = 1; }
    // vale
    m.vale = new Float64Array(N);
    m.driven = []; for (let i = 0; i < Math.min(mesh.drive, N); i++) m.driven.push(i);
    m.isDriven = new Uint8Array(N); for (const i of m.driven) m.isDriven[i] = 1;
    if (mesh.vale === 'static') for (let n = 0; n < N; n++) m.vale[n] = n === 1 ? 0.9 : 0.1; // trainer.ts
    if (mesh.vale === 'learned') for (let n = 0; n < N; n++) { const v0 = n === 1 ? 0.9 : 0.1; m.vale[n] = v0; m.valeP.w[n] = Math.log(v0 / (1 - v0)); } // starts at the trainer's static values
    if (mesh.vale === 'static') for (let n = 0; n < N; n++) m.vale[n] = n === (mesh.valeHot ?? 1) ? 0.9 : 0.1; // trainer.ts (valeHot moves the 0.9 neuron: a control for 'is the hard-coding arbitrary?')
    if (mesh.vale === 'uniform') m.vale.fill(mesh.valeUniform ?? 0.5); // control: every neuron the same (no budget structure)
    if (mesh.vale === 'ledger') {
      if (!util.ValueRangeAllocator) throw new Error('vale=ledger needs util.ValueRangeAllocator (the real class)');
      m.ledger = new util.ValueRangeAllocator({ enabled: true, totalPoints: N * 10, minLearningRate: 0.0001, maxLearningRate: 0.01, redistributionInterval: 100, decayFactor: 0.01 }) // pipeline.ts config;
      m.ledger.initializeNeurons(Array.from({ length: N }, (_, n) => ({ id: 'n' + n })));
      m.ledgerUpdates = 0;
      syncLedger(m);
    }
    // MoE / net-skill routing proxy: two regions, fixed signatures, top-1, ungated below MIN_SCORE (net-skill-router.ts)
    m.group = new Uint8Array(N); for (let n = 0; n < N; n++) m.group[n] = n < N / 2 ? 0 : 1;
    const sr = mulberry32(seed * 977 + 3);
    m.sig = [new Float64Array(d), new Float64Array(d)];
    for (const s of m.sig) { let nn = 0; for (let i = 0; i < d; i++) { s[i] = normal(sr); nn += s[i] * s[i]; } nn = Math.sqrt(nn); for (let i = 0; i < d; i++) s[i] /= nn; }
    // QIL proxy: fixed phases for the 3 candidates per output (own value and both neighbours)
    const qr = mulberry32(seed * 6151 + 9);
    m.qa = new Float64Array(d * 3); m.qCos = new Float64Array(d * 3); m.qSin = new Float64Array(d * 3);
    m.qaK = new Float64Array(d); m.qbK = new Float64Array(d);
    for (let i = 0; i < d; i++) for (let j = 0; j < 3; j++) {
      const ph = qr() * 2 * Math.PI, k = ((i + j - 1) % d + d) % d;
      m.qCos[i * 3 + j] = Math.cos(ph); m.qSin[i * 3 + j] = Math.sin(ph); m.qa[i * 3 + j] = Math.cos(ph) / 3;
      m.qaK[k] += Math.cos(ph); m.qbK[k] += Math.sin(ph);
    }
    if (mesh.qil === 'learned') {   // plain learned layer of the same size as the QIL proxy: 3 free taps per output, started at the proxy's values
      m.qL = add('qil.taps', d * 3, false); for (let i = 0; i < d * 3; i++) m.qL.w[i] = m.qa[i];
    }
    if (mesh.gate === 'unit' || mesh.gate === 'unit-state') {   // per-element retain gate, sigmoid(b + U.inj [+ R.own state])
      m.guB = add('mesh.ugate.b', N * SD, false); m.guU = add('mesh.ugate.u', N * SD * SD, true);
      for (let n = 0; n < N; n++) { const v0 = Math.min(0.95, Math.max(0.05, mesh.gateInit ?? m.vale[n])); m.guB.w.fill(Math.log(v0 / (1 - v0)), n * SD, (n + 1) * SD); }
      for (let i = 0; i < m.guU.n; i++) m.guU.w[i] = (own() * 2 - 1) * scale;
      if (mesh.gate === 'unit-state') { const ga = mesh.gateAll, n = ga ? N * SD * N * SD : N * SD * SD, sc = ga ? scale / Math.sqrt(N) : scale; m.guR = add('mesh.ugate.r', n, true); for (let i = 0; i < m.guR.n; i++) m.guR.w[i] = (own() * 2 - 1) * sc; }
    } else if (mesh.gate) {   // learned, input-dependent retain gate; starts at the vale it replaces (clipped to [0.05, 0.95])
      m.gtB = add('mesh.gate.b', N, false); m.gtU = add('mesh.gate.u', N * SD, true);
      for (let n = 0; n < N; n++) { const v0 = Math.min(0.95, Math.max(0.05, mesh.gateInit ?? m.vale[n])); m.gtB.w[n] = Math.log(v0 / (1 - v0)); } // gateInit: start every gate at this retain fraction instead
      for (let i = 0; i < m.gtU.n; i++) m.gtU.w[i] = (own() * 2 - 1) * scale;
    }
    if (mesh.rgate) { m.rgB = add('mesh.rgate.b', N * SD, false); m.rgU = add('mesh.rgate.u', N * SD * SD, true); m.rgR = add('mesh.rgate.r', mesh.gateAll ? N * SD * N * SD : N * SD * SD, true);
      m.rgB.w.fill(mesh.rgInit ?? 2); for (const p of [m.rgU, m.rgR]) { const sc = p === m.rgR && mesh.gateAll ? scale / Math.sqrt(N) : scale; for (let i = 0; i < p.n; i++) p.w[i] = (own() * 2 - 1) * sc; } } // starts mostly open (sigmoid(2) = 0.88)
    if (mesh.inject === 'all') { m.mInA = add('mesh.in.all', N * SD * SD, true); for (let i = 0; i < m.mInA.n; i++) m.mInA.w[i] = (own() * 2 - 1) * scale; }
    if (mesh.gateWide) { const sc = 1 / Math.sqrt(d); // gates also read the full byte embedding (d values), as a GRU's gates do
      if (m.guB) { m.guX = add('mesh.ugate.x', d * N * SD, true); for (let i = 0; i < m.guX.n; i++) m.guX.w[i] = (own() * 2 - 1) * sc; }
      if (m.rgB) { m.rgX = add('mesh.rgate.x', d * N * SD, true); for (let i = 0; i < m.rgX.n; i++) m.rgX.w[i] = (own() * 2 - 1) * sc; } }
    if (mesh.wide) { m.mInW = add('mesh.in.wide', d * N * SD, true); const sc = 1 / Math.sqrt(d); for (let i = 0; i < m.mInW.n; i++) m.mInW.w[i] = (own() * 2 - 1) * sc; }
    if (mesh.freeze) m.mW.frozen = true;
    m.stats = { gatedTicks: 0, ticks: 0, bytes: 0, valeMean: 0 };
    refreshPlasticity(m);
  }
  // caches
  const C = m.cache = {
    x0: new Float64Array(T * d), h1: new Float64Array(T * d), xh1: new Float64Array(T * d), rs1: new Float64Array(T),
    mix: new Float64Array(T * d), x1: new Float64Array(T * d), h2: new Float64Array(T * d), xh2: new Float64Array(T * d), rs2: new Float64Array(T),
    u: new Float64Array(T * hidden), a: new Float64Array(T * hidden), x2: new Float64Array(T * d), f: new Float64Array(T * d), xhf: new Float64Array(T * d), rsf: new Float64Array(T),
    dx2: new Float64Array(T * d), dx1: new Float64Array(T * d), dx0: new Float64Array(T * d), dh: new Float64Array(T * d), dmix: new Float64Array(T * d),
    dfin: new Float64Array(T * d), du: new Float64Array(T * hidden), logits: new Float64Array(V), probs: new Float64Array(V), dl: new Float64Array(V),
  };
  if (mix === 'attn') {
    Object.assign(C, { q: new Float64Array(T * d), k: new Float64Array(T * d), v: new Float64Array(T * d), o: new Float64Array(T * d), att: new Float64Array(heads * T * T),
      dq: new Float64Array(T * d), dk: new Float64Array(T * d), dv: new Float64Array(T * d), do: new Float64Array(T * d) });
  } else if (mix === 'gru') {
    const H = gruH;
    Object.assign(C, { gA: new Float64Array(T * 3 * H), gR: new Float64Array(T * H), gZ: new Float64Array(T * H), gN: new Float64Array(T * H), gUn: new Float64Array(T * H),
      gH: new Float64Array((T + 1) * H), gDh: new Float64Array(H), gDnext: new Float64Array(H), gDa: new Float64Array(3 * H), gDu: new Float64Array(3 * H), gDhout: new Float64Array(H) });
  } else if (mix === 'rnn') {
    const H = rnnH;
    Object.assign(C, { rH: new Float64Array((T + 1) * H), rDh: new Float64Array(H), rDnext: new Float64Array(H), rDp: new Float64Array(H) });
  } else if (mix === 'mesh') {
    const { N, SD, K } = mesh;
    Object.assign(C, { S: new Float64Array(T * (K + 1) * N * SD), Y: new Float64Array(T * K * N * SD), inj: new Float64Array(T * SD), mean: new Float64Array(T * SD),
      frozen: new Uint8Array(T * N), raw: new Float64Array(T * d), qz: new Float64Array(T * 2), dS: new Float64Array(T * N * SD), tmpA: new Float64Array(N * SD), tmpB: new Float64Array(N * SD),
      gv: new Float64Array(T * N), dgv: new Float64Array(N), dinj: new Float64Array(SD), G: (mesh.gate === 'unit' || mesh.gate === 'unit-state') ? new Float64Array(T * K * N * SD) : null,
      R: mesh.rgate ? new Float64Array(T * K * N * SD) : null, src: new Float64Array(N * SD), dsrc: new Float64Array(N * SD),
      P: mesh.wide ? new Float64Array(T * N * SD) : null, dP: mesh.wide ? new Float64Array(N * SD) : null,
      GX: new Float64Array(T * N * SD), RX: new Float64Array(T * N * SD), dGX: new Float64Array(N * SD), dRX: new Float64Array(N * SD) });
  }
  // Extra attention layers (layers > 1, attention only): full pre-LN blocks (LN, attention, residual, LN, MLP, residual) stacked AFTER
  // the first block and before the final LN + tied head. Created last, from the same `own` stream, so layers = 1 is bit-identical to before.
  if (mix === 'attn' && layers > 1) {
    m.extra = [];
    for (let i = 2; i <= layers; i++) {
      const L = `l${i}`, blk = { C: {} };
      blk.ln1g = add(`ln.${L}.1g`, d, false); blk.ln1b = add(`ln.${L}.1b`, d, false); blk.ln2g = add(`ln.${L}.2g`, d, false); blk.ln2b = add(`ln.${L}.2b`, d, false);
      blk.ln1g.w.fill(1); blk.ln2g.w.fill(1);
      blk.Wq = add(`attn.${L}.wq`, d * d, true); blk.Wk = add(`attn.${L}.wk`, d * d, true); blk.Wv = add(`attn.${L}.wv`, d * d, true); blk.Wo = add(`attn.${L}.wo`, d * d, true);
      for (const p of [blk.Wq, blk.Wk, blk.Wv]) fill(p, own, 1 / Math.sqrt(d));
      fill(blk.Wo, own, 0.5 / Math.sqrt(d));
      blk.W1 = add(`mlp.${L}.w1`, d * hidden, true); blk.b1 = add(`mlp.${L}.b1`, hidden, false); blk.W2 = add(`mlp.${L}.w2`, hidden * d, true); blk.b2 = add(`mlp.${L}.b2`, d, false);
      fill(blk.W1, own, 1 / Math.sqrt(d)); fill(blk.W2, own, 0.5 / Math.sqrt(hidden));
      const f = (n) => new Float64Array(n), Cb = blk.C;
      for (const k of ['h1', 'xh1', 'mix', 'x1', 'h2', 'xh2', 'out', 'dout', 'dx1', 'dh', 'dmix', 'q', 'k', 'v', 'o', 'dq', 'dk', 'dv', 'do']) Cb[k] = f(T * d);
      for (const k of ['rs1', 'rs2']) Cb[k] = f(T);
      for (const k of ['u', 'a', 'du']) Cb[k] = f(T * hidden);
      Cb.att = f(heads * T * T);
      m.extra.push(blk);
    }
  }
  return m;
}

export function countParams(m) {
  let total = 0, effective = 0;
  const detail = {};
  for (const p of m.params) {
    let n = p.n, eff = p.n;
    if (p.name === 'mesh.w') {
      const { N, SD } = m.mesh; n = (m.mesh.self ? N * N : N * (N - 1)) * SD * SD;
      let kept = 0; for (let i = 0; i < N * N; i++) kept += m.mask[i]; eff = m.elemKept !== undefined ? m.elemKept : kept * SD * SD;
    }
    total += n; effective += eff; detail[p.name] = n;
  }
  const block = m.cfg.mix === 'attn' ? 4 * m.cfg.d * m.cfg.d
    : m.cfg.mix === 'gru' ? (() => { const { d, gruH: H } = m.cfg; return d * 3 * H + H * 3 * H + 3 * H + H * d; })()
    : m.cfg.mix === 'rnn' ? (() => { const { d, rnnH: H } = m.cfg; return d * H + H * H + H + H * d; })()
    : m.cfg.mix === 'mesh' ? (() => { const { N, SD } = m.mesh; return (m.mesh.self ? N * N : N * (N - 1)) * SD * SD + N * SD + m.cfg.d * SD * 2; })() : 0;
  return { total, effective, block, detail };
}

export function refreshPlasticity(m) {
  if (!m.mesh) return;
  const { N, SD } = m.mesh; const d = m.cfg.d;
  const pl = new Float64Array(N); let mean = 0;
  for (let n = 0; n < N; n++) { pl[n] = 1 - Math.min(1, Math.max(0, m.vale[n])); mean += pl[n] / N; }
  const mkW = m.mW.plast || (m.mW.plast = new Float64Array(m.mW.n));
  for (let t = 0; t < N; t++) mkW.fill(pl[t], t * N * SD * SD, (t + 1) * N * SD * SD);
  const mkB = m.mB.plast || (m.mB.plast = new Float64Array(m.mB.n));
  for (let n = 0; n < N; n++) mkB.fill(pl[n], n * SD, (n + 1) * SD);
  m.mOut.plast = m.mOut.plast || new Float64Array(m.mOut.n); m.mOut.plast.fill(mean);
  m.plastMean = mean;
}
export function syncLedger(m) {
  const fr = m.ledger.getValeFractions();
  for (let n = 0; n < m.mesh.N; n++) m.vale[n] = fr.get('n' + n) ?? 0;
}

// ---------- building blocks ----------
export function lnFwd(x, g, b, y, xhat, rstd, T, d) {
  for (let t = 0; t < T; t++) {
    const o = t * d; let mu = 0;
    for (let i = 0; i < d; i++) mu += x[o + i];
    mu /= d; let va = 0;
    for (let i = 0; i < d; i++) { const c = x[o + i] - mu; va += c * c; }
    const rs = 1 / Math.sqrt(va / d + 1e-5); rstd[t] = rs;
    for (let i = 0; i < d; i++) { const xh = (x[o + i] - mu) * rs; xhat[o + i] = xh; y[o + i] = xh * g[i] + b[i]; }
  }
}
export function lnBwd(dy, xhat, rstd, g, dg, db, dx, T, d, accumulate) {
  for (let t = 0; t < T; t++) {
    const o = t * d; let s1 = 0, s2 = 0;
    for (let i = 0; i < d; i++) { const dxh = dy[o + i] * g[i]; s1 += dxh; s2 += dxh * xhat[o + i]; dg[i] += dy[o + i] * xhat[o + i]; db[i] += dy[o + i]; }
    s1 /= d; s2 /= d;
    for (let i = 0; i < d; i++) {
      const v = rstd[t] * (dy[o + i] * g[i] - s1 - xhat[o + i] * s2);
      if (accumulate) dx[o + i] += v; else dx[o + i] = v;
    }
  }
}
const GK = 0.7978845608028654;
export function gelu(x) { const u = GK * (x + 0.044715 * x * x * x); return 0.5 * x * (1 + Math.tanh(u)); }
export function geluD(x) { const u = GK * (x + 0.044715 * x * x * x), th = Math.tanh(u); return 0.5 * (1 + th) + 0.5 * x * (1 - th * th) * GK * (1 + 3 * 0.044715 * x * x); }

// y[t][o] = sum_i x[t][i] * W[i][o]
export function matmul(x, W, y, T, din, dout) {
  for (let t = 0; t < T; t++) {
    const xo = t * din, yo = t * dout;
    for (let o = 0; o < dout; o++) y[yo + o] = 0;
    for (let i = 0; i < din; i++) { const xv = x[xo + i], wo = i * dout; for (let o = 0; o < dout; o++) y[yo + o] += xv * W[wo + o]; }
  }
}
// dW += x^T dy ; dx (+)= dy W^T
export function matmulBwd(x, W, dy, dW, dx, T, din, dout, accumulate) {
  for (let t = 0; t < T; t++) {
    const xo = t * din, yo = t * dout;
    for (let i = 0; i < din; i++) {
      const xv = x[xo + i], wo = i * dout; let s = 0;
      for (let o = 0; o < dout; o++) { const g = dy[yo + o]; dW[wo + o] += xv * g; s += g * W[wo + o]; }
      if (dx) { if (accumulate) dx[xo + i] += s; else dx[xo + i] = s; }
    }
  }
}

// ---------- attention block ----------
export function attnFwd(m, T) { attnFwdX(m.cfg, m, m.cache, T); }
/** Attention over the rows in C.h1 with the weights held by W ({Wq,Wk,Wv,Wo}); writes C.mix. */
export function attnFwdX(cfg, W, C, T) {
  const { d, heads } = cfg, hd = d / heads, sc = 1 / Math.sqrt(hd);
  matmul(C.h1, W.Wq.w, C.q, T, d, d); matmul(C.h1, W.Wk.w, C.k, T, d, d); matmul(C.h1, W.Wv.w, C.v, T, d, d);
  C.o.fill(0, 0, T * d);
  for (let h = 0; h < heads; h++) for (let i = 0; i < T; i++) {
    const ab = (h * T + i) * T; let mx = -Infinity;
    for (let j = 0; j <= i; j++) {
      let s = 0; for (let c = 0; c < hd; c++) s += C.q[i * d + h * hd + c] * C.k[j * d + h * hd + c];
      s *= sc; C.att[ab + j] = s; if (s > mx) mx = s;
    }
    let sum = 0; for (let j = 0; j <= i; j++) { const e = Math.exp(C.att[ab + j] - mx); C.att[ab + j] = e; sum += e; }
    for (let j = 0; j <= i; j++) {
      const a = C.att[ab + j] / sum; C.att[ab + j] = a;
      for (let c = 0; c < hd; c++) C.o[i * d + h * hd + c] += a * C.v[j * d + h * hd + c];
    }
  }
  matmul(C.o, W.Wo.w, C.mix, T, d, d);
}
export function attnBwd(m, T) { attnBwdX(m.cfg, m, m.cache, T); }
export function attnBwdX(cfg, W, C, T) {
  const { d, heads } = cfg, hd = d / heads, sc = 1 / Math.sqrt(hd);
  C.do.fill(0, 0, T * d); C.dq.fill(0, 0, T * d); C.dk.fill(0, 0, T * d); C.dv.fill(0, 0, T * d);
  matmulBwd(C.o, W.Wo.w, C.dmix, W.Wo.g, C.do, T, d, d, false);
  for (let h = 0; h < heads; h++) for (let i = 0; i < T; i++) {
    const ab = (h * T + i) * T; let dot = 0;
    const da = C.tmpDa || (C.tmpDa = new Float64Array(T));
    for (let j = 0; j <= i; j++) {
      let s = 0; for (let c = 0; c < hd; c++) s += C.do[i * d + h * hd + c] * C.v[j * d + h * hd + c];
      da[j] = s; dot += C.att[ab + j] * s;
      for (let c = 0; c < hd; c++) C.dv[j * d + h * hd + c] += C.att[ab + j] * C.do[i * d + h * hd + c];
    }
    for (let j = 0; j <= i; j++) {
      const ds = C.att[ab + j] * (da[j] - dot) * sc;
      for (let c = 0; c < hd; c++) { C.dq[i * d + h * hd + c] += ds * C.k[j * d + h * hd + c]; C.dk[j * d + h * hd + c] += ds * C.q[i * d + h * hd + c]; }
    }
  }
  C.dh.fill(0, 0, T * d);
  matmulBwd(C.h1, W.Wq.w, C.dq, W.Wq.g, C.dh, T, d, d, true);
  matmulBwd(C.h1, W.Wk.w, C.dk, W.Wk.g, C.dh, T, d, d, true);
  matmulBwd(C.h1, W.Wv.w, C.dv, W.Wv.g, C.dh, T, d, d, true);
}

// ---------- GRU block ----------
const sig = (x) => 1 / (1 + Math.exp(-x));
function gruFwd(m, T) {
  const { d, gruH: H } = m.cfg, C = m.cache, Wx = m.gWx.w, Uh = m.gUh.w, B = m.gB.w, Wo = m.gWo.w, H3 = 3 * H;
  C.gH.fill(0, 0, H);
  for (let t = 0; t < T; t++) {
    const a = C.gA.subarray(t * H3, (t + 1) * H3);
    for (let j = 0; j < H3; j++) a[j] = B[j];
    for (let i = 0; i < d; i++) { const x = C.h1[t * d + i], wo = i * H3; for (let j = 0; j < H3; j++) a[j] += x * Wx[wo + j]; }
    const u = C.gDu; u.fill(0);
    for (let i = 0; i < H; i++) { const hv = C.gH[t * H + i], wo = i * H3; for (let j = 0; j < H3; j++) u[j] += hv * Uh[wo + j]; }
    for (let j = 0; j < H; j++) {
      const r = sig(a[j] + u[j]), z = sig(a[H + j] + u[H + j]), un = u[2 * H + j], n = Math.tanh(a[2 * H + j] + r * un);
      C.gR[t * H + j] = r; C.gZ[t * H + j] = z; C.gN[t * H + j] = n; C.gUn[t * H + j] = un;
      C.gH[(t + 1) * H + j] = (1 - z) * n + z * C.gH[t * H + j];
    }
  }
  for (let t = 0; t < T; t++) for (let o = 0; o < d; o++) { let s = 0; for (let i = 0; i < H; i++) s += C.gH[(t + 1) * H + i] * Wo[i * d + o]; C.mix[t * d + o] = s; }
}
function gruBwd(m, T) {
  const { d, gruH: H } = m.cfg, C = m.cache, Wx = m.gWx.w, Uh = m.gUh.w, Wo = m.gWo.w, H3 = 3 * H;
  C.dh.fill(0, 0, T * d); C.gDnext.fill(0);
  for (let t = T - 1; t >= 0; t--) {
    const dm = C.dmix.subarray(t * d, (t + 1) * d), dh = C.gDh;
    for (let i = 0; i < H; i++) {
      let s = 0; for (let o = 0; o < d; o++) { m.gWo.g[i * d + o] += C.gH[(t + 1) * H + i] * dm[o]; s += dm[o] * Wo[i * d + o]; }
      dh[i] = s + C.gDnext[i];
    }
    const da = C.gDa, du = C.gDu; C.gDnext.fill(0);
    for (let j = 0; j < H; j++) {
      const r = C.gR[t * H + j], z = C.gZ[t * H + j], n = C.gN[t * H + j], un = C.gUn[t * H + j], hp = C.gH[t * H + j], g = dh[j];
      const dn = g * (1 - z), dz = g * (hp - n), dpn = dn * (1 - n * n), dr = dpn * un;
      C.gDnext[j] += g * z;
      da[j] = dr * r * (1 - r); da[H + j] = dz * z * (1 - z); da[2 * H + j] = dpn;
      du[j] = da[j]; du[H + j] = da[H + j]; du[2 * H + j] = dpn * r;
    }
    for (let j = 0; j < H3; j++) m.gB.g[j] += da[j];
    for (let i = 0; i < d; i++) { const x = C.h1[t * d + i], wo = i * H3; let s = 0; for (let j = 0; j < H3; j++) { m.gWx.g[wo + j] += x * da[j]; s += da[j] * Wx[wo + j]; } C.dh[t * d + i] += s; }
    for (let i = 0; i < H; i++) { const hv = C.gH[t * H + i], wo = i * H3; let s = 0; for (let j = 0; j < H3; j++) { m.gUh.g[wo + j] += hv * du[j]; s += du[j] * Uh[wo + j]; } C.gDnext[i] += s; }
  }
}

function rnnFwd(m, T) {
  const { d, rnnH: H } = m.cfg, C = m.cache, Wx = m.rWx.w, Uh = m.rUh.w, B = m.rB.w, Wo = m.rWo.w;
  C.rH.fill(0, 0, H);
  for (let t = 0; t < T; t++) {
    const a = C.rDp; for (let j = 0; j < H; j++) a[j] = B[j];
    for (let i = 0; i < d; i++) { const x = C.h1[t * d + i], wo = i * H; for (let j = 0; j < H; j++) a[j] += x * Wx[wo + j]; }
    for (let i = 0; i < H; i++) { const hv = C.rH[t * H + i], wo = i * H; for (let j = 0; j < H; j++) a[j] += hv * Uh[wo + j]; }
    for (let j = 0; j < H; j++) C.rH[(t + 1) * H + j] = Math.tanh(a[j]);
  }
  for (let t = 0; t < T; t++) for (let o = 0; o < d; o++) { let s = 0; for (let i = 0; i < H; i++) s += C.rH[(t + 1) * H + i] * Wo[i * d + o]; C.mix[t * d + o] = s; }
}
function rnnBwd(m, T) {
  const { d, rnnH: H } = m.cfg, C = m.cache, Wx = m.rWx.w, Uh = m.rUh.w, Wo = m.rWo.w;
  C.dh.fill(0, 0, T * d); C.rDnext.fill(0);
  for (let t = T - 1; t >= 0; t--) {
    const dm = C.dmix.subarray(t * d, (t + 1) * d), dp = C.rDp;
    for (let i = 0; i < H; i++) {
      let s = 0; for (let o = 0; o < d; o++) { m.rWo.g[i * d + o] += C.rH[(t + 1) * H + i] * dm[o]; s += dm[o] * Wo[i * d + o]; }
      const hh = C.rH[(t + 1) * H + i]; dp[i] = (s + C.rDnext[i]) * (1 - hh * hh);
    }
    C.rDnext.fill(0);
    for (let j = 0; j < H; j++) m.rB.g[j] += dp[j];
    for (let i = 0; i < d; i++) { const x = C.h1[t * d + i], wo = i * H; let s = 0; for (let j = 0; j < H; j++) { m.rWx.g[wo + j] += x * dp[j]; s += dp[j] * Wx[wo + j]; } C.dh[t * d + i] += s; }
    for (let i = 0; i < H; i++) { const hv = C.rH[t * H + i], wo = i * H; let s = 0; for (let j = 0; j < H; j++) { m.rUh.g[wo + j] += hv * dp[j]; s += dp[j] * Uh[wo + j]; } C.rDnext[i] += s; }
  }
}

// ---------- elastic mesh block ----------
function meshRoute(m, hrow, t) {
  // net-skill router: cosine of the input against each region's fixed signature, top-1, ungated below MIN_SCORE.
  const { N } = m.mesh, d = m.cfg.d, C = m.cache; let nrm = 0;
  for (let i = 0; i < d; i++) nrm += hrow[i] * hrow[i];
  nrm = Math.sqrt(nrm) + 1e-12;
  let best = -2, bi = 0;
  for (let g = 0; g < 2; g++) { let s = 0; for (let i = 0; i < d; i++) s += hrow[i] * m.sig[g][i]; s /= nrm; if (s > best) { best = s; bi = g; } }
  const gated = best >= 0.08;
  for (let n = 0; n < N; n++) C.frozen[t * N + n] = (gated && !m.isDriven[n] && m.group[n] !== bi) ? 1 : 0;
  return gated;
}

export function meshFwd(m, T, wantStats) {
  const { N, SD, K, flag, carry } = m.mesh, d = m.cfg.d, C = m.cache, invN = 1 / Math.sqrt(Math.max(1, N));
  const NS = N * SD, W = m.mW.w, B = m.mB.w, vale = m.vale, mask = m.mask;
  if (m.valeP) for (let n = 0; n < N; n++) vale[n] = 1 / (1 + Math.exp(-m.valeP.w[n])); // learned vale: follow the parameter
  for (let t = 0; t < T; t++) {
    const hrow = C.h1.subarray(t * d, (t + 1) * d);
    const s0 = C.S.subarray((t * (K + 1)) * NS, (t * (K + 1) + 1) * NS);
    if (t > 0 && carry) s0.set(C.S.subarray(((t - 1) * (K + 1) + K) * NS, ((t - 1) * (K + 1) + K + 1) * NS)); else s0.fill(0);
    if (flag) for (let n = 0; n < N; n++) s0[n * SD] = 0;
    // inject
    const inj = C.inj.subarray(t * SD, (t + 1) * SD);
    for (let od = 0; od < SD; od++) { let s = 0; for (let i = 0; i < d; i++) s += hrow[i] * m.mIn.w[i * SD + od]; inj[od] = Math.tanh(s); }
    for (const n of m.driven) { for (let od = 0; od < SD; od++) s0[n * SD + od] = inj[od]; if (flag) s0[n * SD] = 1; }
    if (m.gtB) for (let n = 0; n < N; n++) { let z = m.gtB.w[n]; for (let i = 0; i < SD; i++) z += inj[i] * m.gtU.w[n * SD + i]; C.gv[t * N + n] = 1 / (1 + Math.exp(-z)); }
    for (const [X, buf] of [[m.guX, C.GX], [m.rgX, C.RX]]) if (X) { const Q = buf.subarray(t * NS, (t + 1) * NS), w = X.w; Q.fill(0); for (let i = 0; i < d; i++) { const h = hrow[i], bo = i * NS; for (let g = 0; g < NS; g++) Q[g] += h * w[bo + g]; } }
    if (m.mInW) { const P = C.P.subarray(t * NS, (t + 1) * NS), w = m.mInW.w; P.fill(0); for (let i = 0; i < d; i++) { const h = hrow[i], bo = i * NS; for (let g = 0; g < NS; g++) P[g] += h * w[bo + g]; } }
    let gated = false;
    if (m.mesh.moe) gated = meshRoute(m, hrow, t); else C.frozen.fill(0, t * N, (t + 1) * N);
    if (wantStats) { m.stats.bytes++; m.stats.ticks += N * K; for (let n = 0; n < N; n++) if (C.frozen[t * N + n]) m.stats.gatedTicks += K; }
    for (let k = 0; k < K; k++) {
      const cur = C.S.subarray((t * (K + 1) + k) * NS, (t * (K + 1) + k + 1) * NS);
      const nxt = C.S.subarray((t * (K + 1) + k + 1) * NS, (t * (K + 1) + k + 2) * NS);
      const Y = C.Y.subarray((t * K + k) * NS, (t * K + k + 1) * NS);
      let src = cur;
      if (m.rgB) { src = C.src; const Rk = C.R.subarray((t * K + k) * NS, (t * K + k + 1) * NS);
        for (let n = 0; n < N; n++) for (let i = 0; i < SD; i++) { const gi = n * SD + i, bo = gi * SD; let z = m.rgB.w[gi] + (m.rgX ? C.RX[t * NS + gi] : 0);
          if (m.mesh.gateAll) { for (let j = 0; j < SD; j++) z += inj[j] * m.rgU.w[bo + j]; const ro = gi * NS; for (let j = 0; j < NS; j++) z += cur[j] * m.rgR.w[ro + j]; }
          else for (let j = 0; j < SD; j++) z += inj[j] * m.rgU.w[bo + j] + cur[n * SD + j] * m.rgR.w[bo + j];
          const r = 1 / (1 + Math.exp(-z)); Rk[gi] = r; src[gi] = r * cur[gi]; } }
      for (let tg = 0; tg < N; tg++) {
        const off = tg * SD;
        if (m.isDriven[tg] || C.frozen[t * N + tg]) { for (let i = 0; i < SD; i++) nxt[off + i] = cur[off + i]; continue; }
        const v = m.gtB ? C.gv[t * N + tg] : vale[tg];
        for (let od = 0; od < SD; od++) {
          let sum = 0;
          if (m.mInA) { const wa = m.mInA.w, bo = (tg * SD + od) * SD; let a = 0; for (let id = 0; id < SD; id++) a += inj[id] * wa[bo + id]; sum += a * Math.sqrt(N); } // scaled so that sum * invN adds the projection at unit weight
          if (m.mInW) sum += C.P[t * NS + off + od] * Math.sqrt(N);
          for (let s = 0; s < N; s++) {
            if (!mask[tg * N + s]) continue;
            const wo = ((tg * N + s) * SD + od) * SD, so = s * SD;
            for (let id = 0; id < SD; id++) sum += src[so + id] * W[wo + id];
          }
          const y = Math.tanh(B[off + od] + sum * invN); Y[off + od] = y;
          if (m.guB) { const gi = tg * SD + od, bo = gi * SD; let z = m.guB.w[gi] + (m.guX ? C.GX[t * NS + gi] : 0); for (let id = 0; id < SD; id++) z += inj[id] * m.guU.w[bo + id]; if (m.guR) { if (m.mesh.gateAll) { const ro = gi * NS; for (let j = 0; j < NS; j++) z += cur[j] * m.guR.w[ro + j]; } else for (let id = 0; id < SD; id++) z += cur[off + id] * m.guR.w[bo + id]; }
            const vu = 1 / (1 + Math.exp(-z)); C.G[(t * K + k) * NS + gi] = vu; nxt[off + od] = vu * cur[off + od] + (1 - vu) * y; continue; }
          nxt[off + od] = v * cur[off + od] + (1 - v) * y;
        }
      }
      if (flag) for (const n of m.driven) nxt[n * SD] = 1;
    }
    // readout: mean over neurons (or every neuron, readout 'concat'), then output projection
    const fin = C.S.subarray((t * (K + 1) + K) * NS, (t * (K + 1) + K + 1) * NS);
    const raw = C.raw.subarray(t * d, (t + 1) * d);
    if (m.mesh.readout === 'concat') {
      for (let o = 0; o < d; o++) { let s = 0; for (let i = 0; i < NS; i++) s += fin[i] * m.mOut.w[i * d + o]; raw[o] = s; }
    } else {
      const mean = C.mean.subarray(t * SD, (t + 1) * SD); mean.fill(0);
      for (let n = 0; n < N; n++) for (let i = 0; i < SD; i++) mean[i] += fin[n * SD + i] / N;
      for (let o = 0; o < d; o++) { let s = 0; for (let i = 0; i < SD; i++) s += mean[i] * m.mOut.w[i * d + o]; raw[o] = s; }
    }
    const out = C.mix.subarray(t * d, (t + 1) * d);
    if (m.mesh.qil === 'learned') {
      const qa = m.qL.w;
      for (let i = 0; i < d; i++) {
        let s = raw[i];
        for (let j = 0; j < 3; j++) s += qa[i * 3 + j] * raw[((i + j - 1) % d + d) % d];
        out[i] = s;
      }
    } else if (m.mesh.qil) {
      let zr = 0, zi = 0;
      for (let k2 = 0; k2 < d; k2++) { zr += m.qaK[k2] * raw[k2]; zi += m.qbK[k2] * raw[k2]; }
      const mag = Math.sqrt(zr * zr + zi * zi + 1e-12); C.qz[t * 2] = zr; C.qz[t * 2 + 1] = zi;
      const cons = 0.1 * mag / d;
      for (let i = 0; i < d; i++) {
        let s = raw[i];
        for (let j = 0; j < 3; j++) s += m.qa[i * 3 + j] * raw[((i + j - 1) % d + d) % d];
        out[i] = s + cons;
      }
    } else for (let i = 0; i < d; i++) out[i] = raw[i];
  }
}

export function meshBwd(m, T) {
  const { N, SD, K, flag, carry } = m.mesh, d = m.cfg.d, C = m.cache, invN = 1 / Math.sqrt(Math.max(1, N));
  const NS = N * SD, W = m.mW.w, vale = m.vale, mask = m.mask, gW = m.mW.g, gB = m.mB.g;
  const dS = C.dS; dS.fill(0, 0, T * NS);
  const dcur = C.tmpA, dnext = C.tmpB;
  C.dh.fill(0, 0, T * d);
  const draw = C.tmpRaw || (C.tmpRaw = new Float64Array(d));
  const dmean = C.tmpMean || (C.tmpMean = new Float64Array(SD));
  const dz = C.tmpDz || (C.tmpDz = new Float64Array(SD));
  for (let t = T - 1; t >= 0; t--) {
    const dm = C.dmix.subarray(t * d, (t + 1) * d);
    // QIL backward
    if (m.mesh.qil === 'learned') {
      const qa = m.qL.w, gq = m.qL.g;
      draw.set(dm);
      for (let i = 0; i < d; i++) for (let j = 0; j < 3; j++) {
        const k2 = ((i + j - 1) % d + d) % d;
        draw[k2] += qa[i * 3 + j] * dm[i]; gq[i * 3 + j] += dm[i] * C.raw[t * d + k2];
      }
    } else if (m.mesh.qil) {
      let sdo = 0; for (let i = 0; i < d; i++) sdo += dm[i];
      const zr = C.qz[t * 2], zi = C.qz[t * 2 + 1], mag = Math.sqrt(zr * zr + zi * zi + 1e-12);
      draw.set(dm);
      for (let i = 0; i < d; i++) for (let j = 0; j < 3; j++) draw[((i + j - 1) % d + d) % d] += m.qa[i * 3 + j] * dm[i];
      for (let k2 = 0; k2 < d; k2++) draw[k2] += sdo * 0.1 / d * (zr * m.qaK[k2] + zi * m.qbK[k2]) / mag;
    } else draw.set(dm);
    // output projection and mean (or concat)
    const dst = dS.subarray(t * NS, (t + 1) * NS); // gradient on the final state of position t (carry from t+1 already added)
    if (m.mesh.readout === 'concat') {
      const fin = C.S.subarray((t * (K + 1) + K) * NS, (t * (K + 1) + K + 1) * NS);
      for (let i = 0; i < NS; i++) { let s = 0; for (let o = 0; o < d; o++) { m.mOut.g[i * d + o] += fin[i] * draw[o]; s += draw[o] * m.mOut.w[i * d + o]; } dst[i] += s; }
    } else {
      const mean = C.mean.subarray(t * SD, (t + 1) * SD);
      for (let i = 0; i < SD; i++) {
        let s = 0; for (let o = 0; o < d; o++) { m.mOut.g[i * d + o] += mean[i] * draw[o]; s += draw[o] * m.mOut.w[i * d + o]; }
        dmean[i] = s;
      }
      for (let n = 0; n < N; n++) for (let i = 0; i < SD; i++) dst[n * SD + i] += dmean[i] / N;
    }
    dnext.set(dst);
    const inj = C.inj.subarray(t * SD, (t + 1) * SD), dinj = C.dinj; dinj.fill(0); C.dgv.fill(0); if (m.mInW) C.dP.fill(0); C.dGX.fill(0); C.dRX.fill(0);
    for (let k = K - 1; k >= 0; k--) {
      const cur = C.S.subarray((t * (K + 1) + k) * NS, (t * (K + 1) + k + 1) * NS);
      const Y = C.Y.subarray((t * K + k) * NS, (t * K + k + 1) * NS);
      if (flag) for (const n of m.driven) dnext[n * SD] = 0;
      dcur.fill(0);
      let src = cur, dsrc = dcur, Rk = null;
      if (m.rgB) { Rk = C.R.subarray((t * K + k) * NS, (t * K + k + 1) * NS); src = C.src; dsrc = C.dsrc; dsrc.fill(0); for (let i = 0; i < NS; i++) src[i] = Rk[i] * cur[i]; }
      for (let tg = 0; tg < N; tg++) {
        const off = tg * SD;
        if (m.isDriven[tg] || C.frozen[t * N + tg]) { for (let i = 0; i < SD; i++) dcur[off + i] += dnext[off + i]; continue; }
        const v = m.gtB ? C.gv[t * N + tg] : vale[tg]; let gv = 0;
        for (let od = 0; od < SD; od++) {
          const g = dnext[off + od];
          if (m.guB) { // per-element gate: replaces v for this element
            const gi = off + od, bo = gi * SD, vu = C.G[(t * K + k) * NS + gi], y = Y[gi];
            dcur[gi] += vu * g;
            const dz = g * (cur[gi] - y) * vu * (1 - vu);
            m.guB.g[gi] += dz; if (m.guX) C.dGX[gi] += dz;
            for (let id = 0; id < SD; id++) { m.guU.g[bo + id] += dz * inj[id]; dinj[id] += dz * m.guU.w[bo + id]; }
            if (m.guR) { if (m.mesh.gateAll) { const ro = gi * NS; for (let j = 0; j < NS; j++) { m.guR.g[ro + j] += dz * cur[j]; dcur[j] += dz * m.guR.w[ro + j]; } } else for (let id = 0; id < SD; id++) { m.guR.g[bo + id] += dz * cur[off + id]; dcur[off + id] += dz * m.guR.w[bo + id]; } }
            const dpre = (1 - vu) * (1 - y * y) * g; gB[gi] += dpre; const dd = dpre * invN;
            if (m.mInW) C.dP[gi] += dd * Math.sqrt(N);
            if (m.mInA) { const wa = m.mInA.w, ga = m.mInA.g, ba = gi * SD, da = dd * Math.sqrt(N); for (let id = 0; id < SD; id++) { ga[ba + id] += da * inj[id]; dinj[id] += da * wa[ba + id]; } }
            for (let s2 = 0; s2 < N; s2++) {
              if (!mask[tg * N + s2]) continue;
              const wo = ((tg * N + s2) * SD + od) * SD, so = s2 * SD;
              for (let id = 0; id < SD; id++) { gW[wo + id] += dd * src[so + id]; dsrc[so + id] += dd * W[wo + id]; }
            }
            continue;
          }
          dcur[off + od] += v * g;
          const y = Y[off + od], dpre = (1 - v) * (1 - y * y) * g;
          gv += g * (cur[off + od] - y); // d(v*cur + (1-v)*y)/dv
          gB[off + od] += dpre;
          const dd = dpre * invN;
          if (m.mInW) C.dP[off + od] += dd * Math.sqrt(N);
          if (m.mInA) { const wa = m.mInA.w, ga = m.mInA.g, bo = (tg * SD + od) * SD, da = dd * Math.sqrt(N); for (let id = 0; id < SD; id++) { ga[bo + id] += da * inj[id]; dinj[id] += da * wa[bo + id]; } }
          for (let s = 0; s < N; s++) {
            if (!mask[tg * N + s]) continue;
            const wo = ((tg * N + s) * SD + od) * SD, so = s * SD;
            for (let id = 0; id < SD; id++) { gW[wo + id] += dd * src[so + id]; dsrc[so + id] += dd * W[wo + id]; }
          }
        }
        if (m.valeP && !m.gtB) m.valeP.g[tg] += gv * v * (1 - v); // through the sigmoid
        if (m.gtB) C.dgv[tg] += gv;
      }
      if (m.rgB) for (let n = 0; n < N; n++) for (let i = 0; i < SD; i++) { // reset gate backward: src = r * cur, r = sigmoid(b + U.inj + R.own)
        const gi = n * SD + i, bo = gi * SD, r = Rk[gi], g = dsrc[gi];
        dcur[gi] += g * r; const dz = g * cur[gi] * r * (1 - r);
        m.rgB.g[gi] += dz; if (m.rgX) C.dRX[gi] += dz;
        if (m.mesh.gateAll) { for (let j = 0; j < SD; j++) { m.rgU.g[bo + j] += dz * inj[j]; dinj[j] += dz * m.rgU.w[bo + j]; } const ro = gi * NS; for (let j = 0; j < NS; j++) { m.rgR.g[ro + j] += dz * cur[j]; dcur[j] += dz * m.rgR.w[ro + j]; } }
        else for (let j = 0; j < SD; j++) { m.rgU.g[bo + j] += dz * inj[j]; dinj[j] += dz * m.rgU.w[bo + j]; m.rgR.g[bo + j] += dz * cur[n * SD + j]; dcur[n * SD + j] += dz * m.rgR.w[bo + j]; }
      }
      dnext.set(dcur);
    }
    // dnext is now the gradient on s0 (state after flag-clear and injection)
    if (m.gtB) for (let n = 0; n < N; n++) { const v = C.gv[t * N + n], dl = C.dgv[n] * v * (1 - v); m.gtB.g[n] += dl; for (let i = 0; i < SD; i++) { m.gtU.g[n * SD + i] += dl * inj[i]; dinj[i] += dl * m.gtU.w[n * SD + i]; } }
    for (const n of m.driven) {
      for (let od = 0; od < SD; od++) {
        if (!(flag && od === 0)) dinj[od] += dnext[n * SD + od];
        dnext[n * SD + od] = 0; // overwritten by the injection: nothing flows to the carried state
      }
    }
    {
      for (let od = 0; od < SD; od++) { const y = inj[od]; dz[od] = dinj[od] * (1 - y * y); }
      const hrow = C.h1.subarray(t * d, (t + 1) * d), dhrow = C.dh.subarray(t * d, (t + 1) * d);
      for (let i = 0; i < d; i++) {
        let s = 0;
        for (let od = 0; od < SD; od++) { m.mIn.g[i * SD + od] += hrow[i] * dz[od]; s += dz[od] * m.mIn.w[i * SD + od]; }
        dhrow[i] += s;
      }
      for (const [X, dQ] of [[m.guX, C.dGX], [m.rgX, C.dRX]]) if (X) { const w = X.w, gw = X.g; for (let i = 0; i < d; i++) { const h = hrow[i], bo = i * NS; let s2 = 0; for (let g = 0; g < NS; g++) { gw[bo + g] += h * dQ[g]; s2 += dQ[g] * w[bo + g]; } dhrow[i] += s2; } }
      if (m.mInW) { const w = m.mInW.w, gw = m.mInW.g, dP = C.dP; for (let i = 0; i < d; i++) { const h = hrow[i], bo = i * NS; let s2 = 0; for (let g = 0; g < NS; g++) { gw[bo + g] += h * dP[g]; s2 += dP[g] * w[bo + g]; } dhrow[i] += s2; } }
    }
    if (flag) for (let n = 0; n < N; n++) dnext[n * SD] = 0; // cleared before use: nothing flows to the carried state
    if (t > 0 && carry) { const prev = dS.subarray((t - 1) * NS, t * NS); for (let i = 0; i < NS; i++) prev[i] += dnext[i]; }
    if (m.mesh.moe) {} // routing is a hard gate: no gradient to the signatures
  }
}

// ---------- forward / backward over one sequence ----------
// toks: Uint8Array length T (inputs), tgts: Uint8Array length T. Returns summed cross-entropy over the T targets.
// If `gradScale` is a number, gradients are accumulated into each Param.g scaled by it.
/** One extra pre-LN attention block: out = x1 + MLP(LN2(x1)), x1 = xin + attn(LN1(xin)). Mirrors the first block in seqLoss line for line. */
function blkFwd(m, blk, xin, T) {
  const { d, hidden } = m.cfg, C = blk.C;
  lnFwd(xin, blk.ln1g.w, blk.ln1b.w, C.h1, C.xh1, C.rs1, T, d);
  attnFwdX(m.cfg, blk, C, T);
  for (let i = 0; i < T * d; i++) C.x1[i] = xin[i] + C.mix[i];
  lnFwd(C.x1, blk.ln2g.w, blk.ln2b.w, C.h2, C.xh2, C.rs2, T, d);
  for (let t = 0; t < T; t++) for (let j = 0; j < hidden; j++) {
    let s = blk.b1.w[j]; for (let i = 0; i < d; i++) s += C.h2[t * d + i] * blk.W1.w[i * hidden + j];
    C.u[t * hidden + j] = s; C.a[t * hidden + j] = gelu(s);
  }
  for (let t = 0; t < T; t++) for (let o = 0; o < d; o++) {
    let s = blk.b2.w[o]; for (let j = 0; j < hidden; j++) s += C.a[t * hidden + j] * blk.W2.w[j * d + o];
    C.out[t * d + o] = C.x1[t * d + o] + s;
  }
}
/** Backward of blkFwd: dout = gradient of the loss w.r.t. out; writes the gradient w.r.t. xin into dxin (assigned, not accumulated). */
function blkBwd(m, blk, dout, dxin, T) {
  const { d, hidden } = m.cfg, C = blk.C;
  C.du.fill(0, 0, T * hidden); C.dh.fill(0, 0, T * d);
  for (let t = 0; t < T; t++) {
    for (let o = 0; o < d; o++) blk.b2.g[o] += dout[t * d + o];
    for (let j = 0; j < hidden; j++) {
      let s = 0; for (let o = 0; o < d; o++) { const g = dout[t * d + o]; blk.W2.g[j * d + o] += C.a[t * hidden + j] * g; s += g * blk.W2.w[j * d + o]; }
      C.du[t * hidden + j] = s * geluD(C.u[t * hidden + j]);
    }
    for (let j = 0; j < hidden; j++) {
      const g = C.du[t * hidden + j]; blk.b1.g[j] += g;
      for (let i = 0; i < d; i++) { blk.W1.g[i * hidden + j] += C.h2[t * d + i] * g; C.dh[t * d + i] += g * blk.W1.w[i * hidden + j]; }
    }
  }
  C.dx1.set(dout.subarray(0, T * d));
  lnBwd(C.dh, C.xh2, C.rs2, blk.ln2g.w, blk.ln2g.g, blk.ln2b.g, C.dx1, T, d, true);
  C.dmix.set(C.dx1.subarray(0, T * d)); dxin.set(C.dx1.subarray(0, T * d));
  attnBwdX(m.cfg, blk, C, T);
  lnBwd(C.dh, C.xh1, C.rs1, blk.ln1g.w, blk.ln1g.g, blk.ln1b.g, dxin, T, d, true);
}

/** `weights` (optional, length T): per-position loss weight, e.g. 0 for positions whose target is padding or the question
 *  (training/trainer only scores the answer). Omitted = every position counts 1, exactly as before. */
export function seqLoss(m, toks, tgts, gradScale = 0, wantStats = false, weights = null, len = 0) {
  // `len` (optional): run only the first `len` positions (a short example need not pay for a full window). 0 = the full T.
  const { V, d, hidden, mix } = m.cfg, T = len || m.cfg.T, C = m.cache, util = m.util;
  for (let t = 0; t < T; t++) { const e = toks[t] * d, pp = t * d, o = t * d; for (let i = 0; i < d; i++) C.x0[o + i] = m.E.w[e + i] + m.P.w[pp + i]; }
  lnFwd(C.x0, m.ln1g.w, m.ln1b.w, C.h1, C.xh1, C.rs1, T, d);
  if (mix === 'attn') attnFwd(m, T); else if (mix === 'gru') gruFwd(m, T); else if (mix === 'rnn') rnnFwd(m, T); else if (mix === 'mesh') meshFwd(m, T, wantStats); else C.mix.fill(0, 0, T * d);
  for (let i = 0; i < T * d; i++) C.x1[i] = C.x0[i] + C.mix[i];
  lnFwd(C.x1, m.ln2g.w, m.ln2b.w, C.h2, C.xh2, C.rs2, T, d);
  // Row-major loops (contiguous weight reads). Each sum still adds its terms in the same order as the plain i/j loops,
  // so the results are bit-identical to before, only faster.
  const W1w = m.W1.w, W2w = m.W2.w, b1w = m.b1.w, b2w = m.b2.w;
  for (let t = 0; t < T; t++) {
    const u = C.u.subarray(t * hidden, (t + 1) * hidden), h = t * d;
    u.set(b1w);
    for (let i = 0; i < d; i++) { const hv = C.h2[h + i], wo = i * hidden; for (let j = 0; j < hidden; j++) u[j] += hv * W1w[wo + j]; }
    for (let j = 0; j < hidden; j++) C.a[t * hidden + j] = gelu(u[j]);
    const acc = C.x2.subarray(t * d, (t + 1) * d), a = t * hidden;
    acc.set(b2w);
    for (let j = 0; j < hidden; j++) { const av = C.a[a + j], wo = j * d; for (let o = 0; o < d; o++) acc[o] += av * W2w[wo + o]; }
    for (let o = 0; o < d; o++) acc[o] = C.x1[h + o] + acc[o];
  }
  let top = C.x2;
  if (m.extra) for (const blk of m.extra) { blkFwd(m, blk, top, T); top = blk.C.out; }
  lnFwd(top, m.lnfg.w, m.lnfb.w, C.f, C.xhf, C.rsf, T, d);
  let loss = 0;
  const Ew = m.E.w;
  if (gradScale) { C.dfin.fill(0, 0, T * d); }
  for (let t = 0; t < T; t++) {
    const fo = t * d;
    if (weights && weights[t] === 0) continue;   // an unscored position needs no logits (its gradient is zero)
    for (let v = 0; v < V; v++) { let s = 0; const eo = v * d; for (let i = 0; i < d; i++) s += C.f[fo + i] * Ew[eo + i]; C.logits[v] = s; }
    util.stableSoftmax(C.logits, C.probs);
    if (m.argmaxOut) { let b = 0; for (let v = 1; v < V; v++) if (C.logits[v] > C.logits[b]) b = v; m.argmaxOut[t] = b; }   // optional read-out (training/trainer)
    const wt = weights ? weights[t] : 1;
    loss += wt * util.crossEntropyLoss(C.probs, tgts[t]);
    if (gradScale) {
      for (let v = 0; v < V; v++) C.dl[v] = (C.probs[v] - (v === tgts[t] ? 1 : 0)) * gradScale * wt;
      for (let v = 0; v < V; v++) {
        const g = C.dl[v], eo = v * d;
        for (let i = 0; i < d; i++) { m.E.g[eo + i] += g * C.f[fo + i]; C.dfin[fo + i] += g * Ew[eo + i]; }
      }
    }
  }
  if (!gradScale) return loss;
  // backward
  if (m.extra) {
    const E = m.extra, last = E[E.length - 1].C.dout; last.fill(0, 0, T * d);
    lnBwd(C.dfin, C.xhf, C.rsf, m.lnfg.w, m.lnfg.g, m.lnfb.g, last, T, d, false);
    for (let i = E.length - 1; i >= 0; i--) blkBwd(m, E[i], E[i].C.dout, i === 0 ? C.dx2 : E[i - 1].C.dout, T);
  } else {
    C.dx2.fill(0, 0, T * d);
    lnBwd(C.dfin, C.xhf, C.rsf, m.lnfg.w, m.lnfg.g, m.lnfb.g, C.dx2, T, d, false);
  }
  // MLP: x2 = x1 + a W2 + b2
  C.du.fill(0, 0, T * hidden); C.dh.fill(0, 0, T * d);
  for (let t = 0; t < T; t++) {
    for (let o = 0; o < d; o++) m.b2.g[o] += C.dx2[t * d + o];
    for (let j = 0; j < hidden; j++) {
      let s = 0; for (let o = 0; o < d; o++) { const g = C.dx2[t * d + o]; m.W2.g[j * d + o] += C.a[t * hidden + j] * g; s += g * m.W2.w[j * d + o]; }
      C.du[t * hidden + j] = s * geluD(C.u[t * hidden + j]);
    }
    for (let j = 0; j < hidden; j++) m.b1.g[j] += C.du[t * hidden + j];
    { const du = C.du, W1w = m.W1.w, W1g = m.W1.g, a = t * hidden;   // same addition order as the j-outer loop, row-major access
      for (let i = 0; i < d; i++) {
        const hv = C.h2[t * d + i], wo = i * hidden; let s = C.dh[t * d + i];
        for (let j = 0; j < hidden; j++) { const g = du[a + j]; W1g[wo + j] += hv * g; s += g * W1w[wo + j]; }
        C.dh[t * d + i] = s;
      } }
  }
  C.dx1.set(C.dx2.subarray(0, T * d));
  lnBwd(C.dh, C.xh2, C.rs2, m.ln2g.w, m.ln2g.g, m.ln2b.g, C.dx1, T, d, true);
  // mixing block: x1 = x0 + mix(LN1(x0))
  C.dmix.set(C.dx1.subarray(0, T * d));
  C.dx0.set(C.dx1.subarray(0, T * d));
  if (mix !== 'none') {
    if (mix === 'attn') attnBwd(m, T); else if (mix === 'gru') gruBwd(m, T); else if (mix === 'rnn') rnnBwd(m, T); else meshBwd(m, T);
    lnBwd(C.dh, C.xh1, C.rs1, m.ln1g.w, m.ln1g.g, m.ln1b.g, C.dx0, T, d, true);
  }
  for (let t = 0; t < T; t++) { const e = toks[t] * d; for (let i = 0; i < d; i++) { const g = C.dx0[t * d + i]; m.E.g[e + i] += g; m.P.g[t * d + i] += g; } }
  return loss;
}

// ---------- optimiser: AdamW, linear warmup + cosine decay ----------
export function lrAt(step, steps, peak, warmup = 50, floor = 0.1) {
  if (step < warmup) return peak * (step + 1) / warmup;
  const p = (step - warmup) / Math.max(1, steps - warmup);
  return peak * (floor + (1 - floor) * 0.5 * (1 + Math.cos(Math.PI * p)));
}

export function applyStep(m, lr, step, { beta1 = 0.9, beta2 = 0.95, eps = 1e-8, wd = 0.01, clip = 1.0 } = {}) {
  let total = 0; for (const p of m.params) if (!p.frozen) total += p.n;
  const flat = m.flat && m.flat.length === total ? m.flat : (m.flat = new Float64Array(total));
  let o = 0; for (const p of m.params) if (!p.frozen) { flat.set(p.g, o); o += p.n; }
  const scale = m.util.gradClipScale(flat, clip);
  const b1c = 1 - Math.pow(beta1, step + 1), b2c = 1 - Math.pow(beta2, step + 1);
  const summary = { l1: 0 };
  for (const p of m.params) {
    if (p.frozen) { p.g.fill(0); continue; }
    const { w, g, mm, vv } = { w: p.w, g: p.g, mm: p.m, vv: p.v }, pl = p.plast;
    for (let i = 0; i < p.n; i++) {
      const gi = g[i] * scale;
      mm[i] = beta1 * mm[i] + (1 - beta1) * gi; vv[i] = beta2 * vv[i] + (1 - beta2) * gi * gi;
      let upd = lr * (mm[i] / b1c) / (Math.sqrt(vv[i] / b2c) + eps);
      if (p.decay) upd += lr * wd * w[i];
      if (pl) upd *= pl[i];
      w[i] -= upd; summary.l1 += Math.abs(upd);
      g[i] = 0;
    }
  }
  return summary;
}

/** Vale ledger feedback, exactly the rule the repo's pipeline uses (pipeline.ts feedbackToValueBudget): after every
 *  forward pass (here: every byte) each neuron's state movement (the engine's `stateDeltas`: L1 change of its state
 *  vector during the settle) is taken from its value points, `updateNeuronValue(id, -delta)`, then `applyDecay()`.
 *  The allocator is the real ValueRangeAllocator (same config as pipeline.ts). Its distribution then sets the vale
 *  fractions (state blend) and the plasticity (1 - vale) used by the next sequence. */
export function ledgerFeedbackSeq(m, T) {
  if (!m.ledger) return;
  const { N, SD, K } = m.mesh, NS = N * SD, C = m.cache;
  for (let t = 0; t < T; t++) {
    const a = C.S.subarray((t * (K + 1)) * NS, (t * (K + 1) + 1) * NS), b = C.S.subarray((t * (K + 1) + K) * NS, (t * (K + 1) + K + 1) * NS);
    for (let n = 0; n < N; n++) {
      let delta = 0; for (let i = 0; i < SD; i++) delta += Math.abs(b[n * SD + i] - a[n * SD + i]);
      m.ledger.updateNeuronValue('n' + n, -delta); m.ledgerUpdates++;
    }
    m.ledger.applyDecay();
  }
  syncLedger(m); refreshPlasticity(m);
}

/** Run only the mesh block over the rows already in cache.h1 (used by the equivalence check against ElasticCoreBlock). */
export function meshForwardForCheck(m, T) { meshFwd(m, T, false); }

/** Bytes of every typed array a model holds, by role (a measurement of what this implementation allocates, not an estimate).
 *  weights = param.w; optimiser = grads + Adam moments; activations = the per-window caches. */
export function allocatedBytes(m) {
  let weights = 0, optimiser = 0, activations = 0, other = 0;
  for (const p of m.params) { weights += p.w.byteLength; optimiser += p.g.byteLength + p.m.byteLength + p.v.byteLength + (p.plast ? p.plast.byteLength : 0); }
  for (const a of Object.values(m.cache)) if (ArrayBuffer.isView(a)) activations += a.byteLength;
  if (m.extra) for (const blk of m.extra) for (const a of Object.values(blk.C)) if (ArrayBuffer.isView(a)) activations += a.byteLength;
  for (const k of ['mask', 'vale', 'group', 'isDriven', 'qa', 'qCos', 'qSin', 'qaK', 'qbK', 'flat']) if (m[k]) other += m[k].byteLength;
  if (m.sig) for (const s of m.sig) other += s.byteLength;
  return { weights, optimiser, activations, other, total: weights + optimiser + activations + other };
}
