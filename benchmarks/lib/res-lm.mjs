// LEGACY, NOT COMPARABLE with benchmarks/harness.mjs (kept, not deleted; its stored results stay as they were).
// harness.mjs + lib/tiny-lm.mjs is the source of truth. This file has its own training loop, its own GRU (lib/res-lm.mjs), its own
// data split / schedule / learning-rate choice and its own cost model, so a number from here must not be put in a table next to a
// harness.mjs number. test: benchmarks/one-gru.test.mjs fails if harness.mjs ever reaches a second GRU or this banner is removed.
// LEGACY (kept, not deleted): the second GRU in this repo. benchmarks/harness.mjs uses lib/tiny-lm.mjs only; do not import this file
// from it (benchmarks/one-gru.test.mjs enforces that). Numbers from models built here are not comparable with harness.mjs numbers.
//
// Multi-layer byte-level language model for the resource-matched comparison (benchmarks/resource_compare.mjs).
//
// Same skeleton as tiny-lm.mjs (embeddings + positions, pre-LN blocks, GELU MLP, tied output head, AdamW), now with
//   L layers, and the sequence mixer of every layer chosen from:
//     attn  causal multi-head self-attention        (tiny-lm.mjs attnFwd / attnBwd)
//     gru   plain GRU, hidden size H                (this file)
//     rnn   vanilla tanh RNN, hidden size H         (this file)
//     mesh  the elastic mesh, differentiable        (tiny-lm.mjs meshFwd / meshBwd, checked against ElasticCoreBlock)
// The per-layer objects are built with tiny-lm's createLM (so the mesh, its flags and ablations are exactly the ones
// already self-checked) and the unneeded embedding / final-norm copies of layers > 0 are dropped before anything is
// counted. Node built-ins only.
import { createLM, Param, mulberry32, normal, lnFwd, lnBwd, gelu, geluD, matmul, matmulBwd, attnFwd, attnBwd, meshFwd, meshBwd,
  applyStep, lrAt, ledgerFeedbackSeq, refreshPlasticity } from './tiny-lm.mjs';
export { applyStep, lrAt, mulberry32, ledgerFeedbackSeq };

const sigm = (x) => 1 / (1 + Math.exp(-x));

// ---------------------------------------------------------------- GRU / RNN mixers
function addRecurrent(layer, fam, seed, li) {
  const { d, T } = layer.cfg, H = layer.cfg.H;
  const own = mulberry32(seed * 8191 + 29 + li * 131);
  const add = (name, n, decay) => { const p = new Param(name, n, decay); layer.params.push(p); return p; };
  const fill = (p, std) => { for (let i = 0; i < p.n; i++) p.w[i] = normal(own) * std; };
  const G = fam === 'gru' ? 3 : 1;
  layer.rWx = add(fam + '.wx', d * G * H, true); fill(layer.rWx, 1 / Math.sqrt(d));
  layer.rWh = add(fam + '.wh', H * G * H, true); fill(layer.rWh, (fam === 'gru' ? 1 : 0.7) / Math.sqrt(H));
  layer.rB = add(fam + '.b', G * H, false);
  layer.rWo = add(fam + '.wo', H * d, true); fill(layer.rWo, 0.5 / Math.sqrt(H));
  const C = layer.cache;
  Object.assign(C, { hs: new Float64Array((T + 1) * H), dhc: new Float64Array(H), dhp: new Float64Array(H), dout: new Float64Array(H) });
  if (fam === 'gru') Object.assign(C, { gz: new Float64Array(T * H), gr: new Float64Array(T * H), gn: new Float64Array(T * H), ghn: new Float64Array(T * H), da: new Float64Array(3 * H) });
  else Object.assign(C, { da: new Float64Array(H) });
}

function gruFwd(m, T) {
  const { d, H } = m.cfg, C = m.cache, Wx = m.rWx.w, Wh = m.rWh.w, b = m.rB.w, H3 = 3 * H;
  C.hs.fill(0, 0, H);
  for (let t = 0; t < T; t++) {
    const x = t * d, h0 = t * H, h1 = (t + 1) * H;
    for (let j = 0; j < H; j++) {
      let az = b[j], ar = b[H + j], an = b[2 * H + j];
      for (let i = 0; i < d; i++) { const xv = C.h1[x + i], o = i * H3; az += xv * Wx[o + j]; ar += xv * Wx[o + H + j]; an += xv * Wx[o + 2 * H + j]; }
      let hn = 0;
      for (let k = 0; k < H; k++) { const hv = C.hs[h0 + k], o = k * H3; az += hv * Wh[o + j]; ar += hv * Wh[o + H + j]; hn += hv * Wh[o + 2 * H + j]; }
      const z = sigm(az), r = sigm(ar), n = Math.tanh(an + r * hn);
      C.gz[t * H + j] = z; C.gr[t * H + j] = r; C.gn[t * H + j] = n; C.ghn[t * H + j] = hn;
      C.hs[h1 + j] = (1 - z) * n + z * C.hs[h0 + j];
    }
  }
  // output projection: mix[t] = h_t W_o
  for (let t = 0; t < T; t++) for (let o = 0; o < d; o++) { let s = 0; for (let j = 0; j < H; j++) s += C.hs[(t + 1) * H + j] * m.rWo.w[j * d + o]; C.mix[t * d + o] = s; }
}
function gruBwd(m, T) {
  const { d, H } = m.cfg, C = m.cache, Wx = m.rWx.w, Wh = m.rWh.w, H3 = 3 * H, gWx = m.rWx.g, gWh = m.rWh.g, gb = m.rB.g;
  C.dh.fill(0, 0, T * d); C.dhc.fill(0);
  for (let t = T - 1; t >= 0; t--) {
    const x = t * d, h0 = t * H, h1 = (t + 1) * H;
    for (let j = 0; j < H; j++) { let s = 0; for (let o = 0; o < d; o++) { const g = C.dmix[t * d + o]; m.rWo.g[j * d + o] += C.hs[h1 + j] * g; s += g * m.rWo.w[j * d + o]; } C.dout[j] = s + C.dhc[j]; }
    C.dhp.fill(0);
    for (let j = 0; j < H; j++) {
      const dhn_ = C.dout[j], z = C.gz[t * H + j], r = C.gr[t * H + j], n = C.gn[t * H + j], hn = C.ghn[t * H + j], hp = C.hs[h0 + j];
      const dz = dhn_ * (hp - n), dn = dhn_ * (1 - z);
      C.dhp[j] += dhn_ * z;
      const dan = dn * (1 - n * n), dr = dan * hn, dhnv = dan * r;
      C.da[j] = dz * z * (1 - z); C.da[H + j] = dr * r * (1 - r); C.da[2 * H + j] = dan;
      // recurrent matrix gradient for the n gate uses dhn (the r-scaled path), z and r use da directly
      C.dout[j] = dhnv; // reuse as dhn
    }
    for (let j = 0; j < H3; j++) gb[j] += C.da[j];
    for (let i = 0; i < d; i++) {
      const xv = C.h1[x + i], o = i * H3; let s = 0;
      for (let j = 0; j < H3; j++) { const g = C.da[j]; gWx[o + j] += xv * g; s += g * Wx[o + j]; }
      C.dh[x + i] += s;
    }
    for (let k = 0; k < H; k++) {
      const hv = C.hs[h0 + k], o = k * H3; let s = 0;
      for (let j = 0; j < H; j++) {
        const g0 = C.da[j], g1 = C.da[H + j], g2 = C.dout[j];
        gWh[o + j] += hv * g0; gWh[o + H + j] += hv * g1; gWh[o + 2 * H + j] += hv * g2;
        s += g0 * Wh[o + j] + g1 * Wh[o + H + j] + g2 * Wh[o + 2 * H + j];
      }
      C.dhp[k] += s;
    }
    C.dhc.set(C.dhp);
  }
}
function rnnFwd(m, T) {
  const { d, H } = m.cfg, C = m.cache, Wx = m.rWx.w, Wh = m.rWh.w, b = m.rB.w;
  C.hs.fill(0, 0, H);
  for (let t = 0; t < T; t++) {
    const x = t * d, h0 = t * H, h1 = (t + 1) * H;
    for (let j = 0; j < H; j++) {
      let a = b[j];
      for (let i = 0; i < d; i++) a += C.h1[x + i] * Wx[i * H + j];
      for (let k = 0; k < H; k++) a += C.hs[h0 + k] * Wh[k * H + j];
      C.hs[h1 + j] = Math.tanh(a);
    }
  }
  for (let t = 0; t < T; t++) for (let o = 0; o < d; o++) { let s = 0; for (let j = 0; j < H; j++) s += C.hs[(t + 1) * H + j] * m.rWo.w[j * d + o]; C.mix[t * d + o] = s; }
}
function rnnBwd(m, T) {
  const { d, H } = m.cfg, C = m.cache, Wx = m.rWx.w, Wh = m.rWh.w, gWx = m.rWx.g, gWh = m.rWh.g, gb = m.rB.g;
  C.dh.fill(0, 0, T * d); C.dhc.fill(0);
  for (let t = T - 1; t >= 0; t--) {
    const x = t * d, h0 = t * H, h1 = (t + 1) * H;
    for (let j = 0; j < H; j++) {
      let s = 0; for (let o = 0; o < d; o++) { const g = C.dmix[t * d + o]; m.rWo.g[j * d + o] += C.hs[h1 + j] * g; s += g * m.rWo.w[j * d + o]; }
      const y = C.hs[h1 + j]; C.da[j] = (s + C.dhc[j]) * (1 - y * y); gb[j] += C.da[j];
    }
    for (let i = 0; i < d; i++) { const xv = C.h1[x + i]; let s = 0; for (let j = 0; j < H; j++) { const g = C.da[j]; gWx[i * H + j] += xv * g; s += g * Wx[i * H + j]; } C.dh[x + i] += s; }
    for (let k = 0; k < H; k++) { const hv = C.hs[h0 + k]; let s = 0; for (let j = 0; j < H; j++) { const g = C.da[j]; gWh[k * H + j] += hv * g; s += g * Wh[k * H + j]; } C.dhp[k] = s; }
    C.dhc.set(C.dhp);
  }
}

// ---------------------------------------------------------------- model
/** cfg: { fam, d, hidden, T, L, heads, H, mesh } ; fam in attn | gru | rnn | mesh */
export function createModel(cfg, seed, util) {
  const { fam, d, hidden, T, L = 1, heads = 4, H = d, V = 256 } = cfg;
  const layers = [];
  for (let l = 0; l < L; l++) {
    const lcfg = { V, d, T, hidden, heads, mix: fam === 'attn' ? 'attn' : fam === 'mesh' ? 'mesh' : 'none', mesh: cfg.mesh, H };
    const ly = createLM(lcfg, l === 0 ? seed : seed * 1009 + l * 7919, util);
    ly.cfg.H = H; ly.cfg.fam = fam;
    if (fam === 'gru' || fam === 'rnn') addRecurrent(ly, fam, seed, l);
    if (l > 0) {
      ly.params = ly.params.filter((p) => !['emb', 'pos', 'lnf.g', 'lnf.b'].includes(p.name));
      for (const k of ['f', 'xhf', 'rsf', 'logits', 'probs', 'dl', 'dfin']) delete ly.cache[k];
      ly.E = ly.P = ly.lnfg = ly.lnfb = null;
    }
    layers.push(ly);
  }
  const params = layers.flatMap((ly) => ly.params);
  return { cfg: { ...cfg, V, L, H, heads }, layers, params, util, E: layers[0].E, P: layers[0].P, lnfg: layers[0].lnfg, lnfb: layers[0].lnfb, flat: null };
}

const mixFwd = { none: (m, T) => m.cache.mix.fill(0, 0, T * m.cfg.d), attn: attnFwd, gru: gruFwd, rnn: rnnFwd, mesh: (m, T) => meshFwd(m, T, true) };
const mixBwd = { none: (m, T) => m.cache.dh.fill(0, 0, T * m.cfg.d), attn: attnBwd, gru: gruBwd, rnn: rnnBwd, mesh: meshBwd };

/** Summed cross-entropy (nats) over T targets; with gradScale != 0 also accumulates gradients into every Param.g. */
export function seqLossML(M, toks, tgts, gradScale = 0) {
  const { V, d, T, hidden, fam, L } = M.cfg, util = M.util, lay = M.layers, L0 = lay[0].cache;
  const fwd = mixFwd[fam], bwd = mixBwd[fam];
  for (let t = 0; t < T; t++) { const e = toks[t] * d, o = t * d; for (let i = 0; i < d; i++) L0.x0[o + i] = M.E.w[e + i] + M.P.w[o + i]; }
  for (let l = 0; l < L; l++) {
    const m = lay[l], C = m.cache;
    if (l > 0) C.x0.set(lay[l - 1].cache.x2.subarray(0, T * d));
    lnFwd(C.x0, m.ln1g.w, m.ln1b.w, C.h1, C.xh1, C.rs1, T, d);
    fwd(m, T);
    for (let i = 0; i < T * d; i++) C.x1[i] = C.x0[i] + C.mix[i];
    lnFwd(C.x1, m.ln2g.w, m.ln2b.w, C.h2, C.xh2, C.rs2, T, d);
    for (let t = 0; t < T; t++) for (let j = 0; j < hidden; j++) {
      let s = m.b1.w[j]; for (let i = 0; i < d; i++) s += C.h2[t * d + i] * m.W1.w[i * hidden + j];
      C.u[t * hidden + j] = s; C.a[t * hidden + j] = gelu(s);
    }
    for (let t = 0; t < T; t++) for (let o = 0; o < d; o++) {
      let s = m.b2.w[o]; for (let j = 0; j < hidden; j++) s += C.a[t * hidden + j] * m.W2.w[j * d + o];
      C.x2[t * d + o] = C.x1[t * d + o] + s;
    }
  }
  const CL = lay[L - 1].cache;
  lnFwd(CL.x2, M.lnfg.w, M.lnfb.w, L0.f, L0.xhf, L0.rsf, T, d);
  let loss = 0; const Ew = M.E.w;
  if (gradScale) L0.dfin.fill(0, 0, T * d);
  for (let t = 0; t < T; t++) {
    const fo = t * d;
    for (let v = 0; v < V; v++) { let s = 0; const eo = v * d; for (let i = 0; i < d; i++) s += L0.f[fo + i] * Ew[eo + i]; L0.logits[v] = s; }
    util.stableSoftmax(L0.logits, L0.probs);
    loss += util.crossEntropyLoss(L0.probs, tgts[t]);
    if (gradScale) {
      for (let v = 0; v < V; v++) L0.dl[v] = (L0.probs[v] - (v === tgts[t] ? 1 : 0)) * gradScale;
      for (let v = 0; v < V; v++) { const g = L0.dl[v], eo = v * d; for (let i = 0; i < d; i++) { M.E.g[eo + i] += g * L0.f[fo + i]; L0.dfin[fo + i] += g * Ew[eo + i]; } }
    }
  }
  if (!gradScale) return loss;
  CL.dx2.fill(0, 0, T * d);
  lnBwd(L0.dfin, L0.xhf, L0.rsf, M.lnfg.w, M.lnfg.g, M.lnfb.g, CL.dx2, T, d, false);
  for (let l = L - 1; l >= 0; l--) {
    const m = lay[l], C = m.cache;
    C.du.fill(0, 0, T * hidden); C.dh.fill(0, 0, T * d);
    for (let t = 0; t < T; t++) {
      for (let o = 0; o < d; o++) m.b2.g[o] += C.dx2[t * d + o];
      for (let j = 0; j < hidden; j++) {
        let s = 0; for (let o = 0; o < d; o++) { const g = C.dx2[t * d + o]; m.W2.g[j * d + o] += C.a[t * hidden + j] * g; s += g * m.W2.w[j * d + o]; }
        C.du[t * hidden + j] = s * geluD(C.u[t * hidden + j]);
      }
      for (let j = 0; j < hidden; j++) {
        const g = C.du[t * hidden + j]; m.b1.g[j] += g;
        for (let i = 0; i < d; i++) { m.W1.g[i * hidden + j] += C.h2[t * d + i] * g; C.dh[t * d + i] += g * m.W1.w[i * hidden + j]; }
      }
    }
    C.dx1.set(C.dx2.subarray(0, T * d));
    lnBwd(C.dh, C.xh2, C.rs2, m.ln2g.w, m.ln2g.g, m.ln2b.g, C.dx1, T, d, true);
    C.dmix.set(C.dx1.subarray(0, T * d));
    C.dx0.set(C.dx1.subarray(0, T * d));
    bwd(m, T);
    lnBwd(C.dh, C.xh1, C.rs1, m.ln1g.w, m.ln1g.g, m.ln1b.g, C.dx0, T, d, true);
    if (l > 0) lay[l - 1].cache.dx2.set(C.dx0.subarray(0, T * d));
  }
  const D0 = L0.dx0;
  for (let t = 0; t < T; t++) { const e = toks[t] * d; for (let i = 0; i < d; i++) { const g = D0[t * d + i]; M.E.g[e + i] += g; M.P.g[t * d + i] += g; } }
  return loss;
}

export function countParamsML(M) {
  let alloc = 0, effective = 0;
  for (const ly of M.layers) for (const p of ly.params) {
    alloc += p.n; effective += p.n;
    if (p.name === 'mesh.w') { const { N, SD } = ly.mesh; effective -= N * SD * SD; let kept = 0; for (let i = 0; i < N * N; i++) kept += ly.mask[i]; effective -= (N * (N - 1) - kept) * SD * SD; }
  }
  return { allocated: alloc, effective };
}

/** Sum of the bytes of every distinct typed-array buffer reachable from the model (params, grads, Adam moments, caches, state). */
export function walkBytes(root, skipKeys = []) {
  const seen = new Set(), bufs = new Set(); let total = 0;
  const stack = [root];
  while (stack.length) {
    const o = stack.pop();
    if (!o || typeof o !== 'object' || seen.has(o)) continue;
    seen.add(o);
    if (ArrayBuffer.isView(o)) { if (!bufs.has(o.buffer)) { bufs.add(o.buffer); total += o.buffer.byteLength; } continue; }
    if (o.constructor && (o.constructor.name === 'ValueRangeAllocator')) { total += 64 + 80 * (o.allocations?.size ?? 0); continue; }
    for (const k of Object.keys(o)) { if (k === 'util' || skipKeys.includes(k)) continue; stack.push(o[k]); }
  }
  return total;
}
/** Bytes needed only for the forward pass with no training (params + forward caches + persistent state). */
export function walkBytesInference(M) {
  const gradLike = new Set(['g', 'm', 'v']);
  let total = 0; const bufs = new Set(), seen = new Set(); const stack = [M.layers];
  const backKeys = new Set(['dx2', 'dx1', 'dx0', 'dh', 'dmix', 'dfin', 'du', 'dl', 'dq', 'dk', 'dv', 'do', 'dS', 'tmpA', 'tmpB', 'dhc', 'dhp', 'dout', 'da', 'tmpDa', 'tmpRaw', 'tmpMean', 'tmpDz', 'flat']);
  while (stack.length) {
    const o = stack.pop();
    if (!o || typeof o !== 'object' || seen.has(o)) continue; seen.add(o);
    if (ArrayBuffer.isView(o)) { if (!bufs.has(o.buffer)) { bufs.add(o.buffer); total += o.buffer.byteLength; } continue; }
    if (o.constructor?.name === 'ValueRangeAllocator') { total += 64 + 80 * (o.allocations?.size ?? 0); continue; }
    const isParam = o instanceof Param;
    for (const k of Object.keys(o)) { if (k === 'util' || backKeys.has(k) || (isParam && gradLike.has(k))) continue; stack.push(o[k]); }
  }
  return total;
}
