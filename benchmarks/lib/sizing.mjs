// Size the baselines to a target complexity_bits (the mesh is the reference and is NOT tuned), and estimate FLOPs.
import { createLM } from './tiny-lm.mjs';
import { complexity_bits } from './complexity.mjs';

export const BASE = { V: 256, T: 64 };
export const MESH_ALL_ON = { vale: 'ledger', flag: true, density: 1.0, moe: true, qil: true };

export function meshCfg(d, N, SD, hidden, extra = {}) { return { ...BASE, d, hidden, heads: 4, mix: 'mesh', mesh: { ...MESH_ALL_ON, N, SD, ...extra } }; }
export function bitsOf(cfg, precision, util) { const m = createLM(cfg, 1, util); return complexity_bits(m, precision).bits; }

/** Closed-form complexity_bits for the configs used here (same rules as complexity.mjs); verified equal to complexity_bits(createLM()) by sizing.selfcheck(). */
export function analyticBits(cfg, precision) {
  const { V, T, d, hidden } = cfg; let n = V * d + T * d + 6 * d + 2 * d * hidden + hidden + d, extra = 0;
  if (cfg.mix === 'attn') n += 4 * d * d + ((cfg.layers || 1) - 1) * (4 * d * d + 5 * d + (2 * d + 1) * hidden);
  else if (cfg.mix === 'gru') { const H = cfg.gruH; n += d * 3 * H + H * 3 * H + 3 * H + H * d; }
  else if (cfg.mix === 'rnn') { const H = cfg.rnnH; n += d * H + H * H + H + H * d; }
  else if (cfg.mix === 'mesh') { const { N, SD } = cfg.mesh; n += N * (N - 1) * SD * SD + N * SD + 2 * d * SD; if (cfg.mesh.vale === 'ledger') n += N - 1; if (cfg.mesh.moe) n += 2 * (d - 1); if (cfg.mesh.qil) n += 3 * d;
    if (cfg.mesh.readout === 'concat') n += (N - 1) * SD * d; if (cfg.mesh.gate === 'unit') n += N * SD + N * SD * SD; else if (cfg.mesh.gate === 'unit-state') n += N * SD + 2 * N * SD * SD; else if (cfg.mesh.gate) n += N + N * SD; if (cfg.mesh.inject === 'all') n += N * SD * SD; if (cfg.mesh.self) n += N * SD * SD; if (cfg.mesh.rgate) n += N * SD + 2 * N * SD * SD; if (cfg.mesh.wide) n += d * N * SD; if (cfg.mesh.gateWide) { if (cfg.mesh.gate === 'unit' || cfg.mesh.gate === 'unit-state') n += d * N * SD; if (cfg.mesh.rgate) n += d * N * SD; } if (cfg.mesh.gateAll) { const extra = N * SD * N * SD - N * SD * SD; if (cfg.mesh.gate === 'unit-state') n += extra; if (cfg.mesh.rgate) n += extra; } }
  return (n + extra) * precision;
}
export function selfcheck(util) {
  for (const c of [meshCfg(16, 6, 6, 64), { ...BASE, d: 20, hidden: 44, heads: 4, mix: 'attn' }, { ...BASE, d: 20, hidden: 44, heads: 4, mix: 'attn', layers: 3 }, { ...BASE, d: 20, hidden: 40, heads: 4, mix: 'gru', gruH: 12 }])
    if (analyticBits(c, 8) !== bitsOf(c, 8, util)) throw new Error('analyticBits != complexity_bits for ' + JSON.stringify(c));
}

/** Tune the baseline family to `targetBits` (closest). attn: d multiple of heads, hidden free. gru: d and gruH free. */
export function matchBaseline(kind, targetBits, precision, util, anchorD = 32, tol = 0.01) {
  const pool = [];
  for (let d = 4; d <= 400; d += 4) {
    if ((BASE.V + BASE.T + 6) * d * precision > targetBits) break;
    if (kind === 'attn') for (let h = 2 * d; h <= 6 * d; h += 4) pool.push({ ...BASE, d, hidden: h, heads: 4, mix: 'attn' });
    else if (kind === 'rnn') for (let H = Math.max(4, d >> 1); H <= 3 * d; H += 4) for (const h of [2 * d, 4 * d]) pool.push({ ...BASE, d, hidden: h, heads: 4, mix: 'rnn', rnnH: H });
    else for (let H = Math.max(4, d >> 1); H <= 2 * d; H += 4) for (const h of [2 * d, 4 * d]) pool.push({ ...BASE, d, hidden: h, heads: 4, mix: 'gru', gruH: H });
  }
  const scored = pool.map((cfg) => { const bits = analyticBits(cfg, precision); return { cfg, err: Math.abs(bits - targetBits) / targetBits,
    // prefer standard shapes (hidden = 4d, GRU width = d, d near the mesh's d) among candidates that already match
    pref: Math.abs(Math.log((cfg.hidden) / (4 * cfg.d))) + (cfg.gruH ? Math.abs(Math.log(cfg.gruH / cfg.d)) : 0) + (cfg.rnnH ? Math.abs(Math.log(cfg.rnnH / cfg.d)) : 0) + 0.5 * Math.abs(Math.log(cfg.d / anchorD)) }; });
  const ok = scored.filter((x) => x.err <= tol).sort((x, y) => x.pref - y.pref);
  const best = ok.length ? ok[0] : scored.sort((x, y) => x.err - y.err)[0];
  best.bits = bitsOf(best.cfg, precision, util); best.err = Math.abs(best.bits - targetBits) / targetBits; return best;
}

/** Forward multiply-accumulates per window (T bytes); training FLOPs ~ 2 * 3 * MACs (fwd + ~2x for bwd). Estimate, not a measurement. */
export function macsPerWindow(cfg) {
  const { V, T, d, hidden } = cfg; let m = V * d * T + 2 * d * hidden * T;
  if (cfg.mix === 'attn') m += 4 * d * d * T + d * T * T + ((cfg.layers || 1) - 1) * (T * (4 * d * d + 2 * d * hidden) + d * T * T);
  else if (cfg.mix === 'gru') { const H = cfg.gruH; m += T * (d * 3 * H + H * 3 * H + H * d); }
  else if (cfg.mix === 'rnn') { const H = cfg.rnnH; m += T * (d * H + H * H + H * d); }
  else if (cfg.mix === 'mesh') {
    const { N, SD, K = 2, density = 1 } = cfg.mesh; const kept = Math.round((cfg.mesh.self ? N * N : N * (N - 1)) * density);
    m += T * (2 * d * SD + K * kept * SD * SD);
    if (cfg.mesh.readout === 'concat') m += T * (N - 1) * SD * d;
    if (cfg.mesh.gate === 'unit') m += T * K * N * SD * SD; else if (cfg.mesh.gate === 'unit-state') m += T * K * 2 * N * SD * SD; else if (cfg.mesh.gate) m += T * N * SD;
    if (cfg.mesh.inject === 'all') m += T * K * N * SD * SD;
    if (cfg.mesh.rgate) m += T * K * 2 * N * SD * SD;
    if (cfg.mesh.wide) m += T * d * N * SD + T * K * N * SD;
  }
  return m;
}
export const trainFlopsPerStep = (cfg, batch) => 6 * macsPerWindow(cfg) * batch;

/** Tune the baseline family to a target training cost (forward MACs per window), closest, same standard-shape preference.
 *  This is the "matched compute" counterpart of matchBaseline (which matches complexity_bits). */
export function matchBaselineFlops(kind, targetMacs, anchorD = 32, tol = 0.02) {
  const pool = [];
  for (let d = 4; d <= 400; d += 4) {
    if (kind === 'attn') for (let h = 2 * d; h <= 6 * d; h += 4) pool.push({ ...BASE, d, hidden: h, heads: 4, mix: 'attn' });
    else if (kind === 'rnn') for (let H = Math.max(4, d >> 1); H <= 3 * d; H += 4) for (const h of [2 * d, 4 * d]) pool.push({ ...BASE, d, hidden: h, heads: 4, mix: 'rnn', rnnH: H });
    else for (let H = Math.max(4, d >> 1); H <= 2 * d; H += 4) for (const h of [2 * d, 4 * d]) pool.push({ ...BASE, d, hidden: h, heads: 4, mix: 'gru', gruH: H });
  }
  const scored = pool.map((cfg) => ({ cfg, err: Math.abs(macsPerWindow(cfg) - targetMacs) / targetMacs,
    pref: Math.abs(Math.log(cfg.hidden / (4 * cfg.d))) + (cfg.gruH ? Math.abs(Math.log(cfg.gruH / cfg.d)) : 0) + (cfg.rnnH ? Math.abs(Math.log(cfg.rnnH / cfg.d)) : 0) + 0.5 * Math.abs(Math.log(cfg.d / anchorD)) }));
  const ok = scored.filter((x) => x.err <= tol).sort((x, y) => x.pref - y.pref);
  return ok.length ? ok[0] : scored.sort((x, y) => x.err - y.err)[0];
}
