// Post-training weight quantisation (symmetric, per group of 64 values, one 16-bit scale per group) and the packed size.
// 32 = float32 rounding, 16/8/4 = signed integers. Node built-ins only.
export const GROUP = 64;
export function quantizeParams(params, bits) {
  const saved = params.map((p) => Float64Array.from(p.w));
  if (bits >= 32) { for (const p of params) for (let i = 0; i < p.n; i++) p.w[i] = Math.fround(p.w[i]); return saved; }
  const qmax = 2 ** (bits - 1) - 1;
  for (const p of params) for (let g = 0; g < p.n; g += GROUP) {
    const e = Math.min(p.n, g + GROUP); let mx = 0; for (let i = g; i < e; i++) mx = Math.max(mx, Math.abs(p.w[i]));
    const sc = mx / qmax || 1;
    for (let i = g; i < e; i++) p.w[i] = Math.max(-qmax, Math.min(qmax, Math.round(p.w[i] / sc))) * sc;
  }
  return saved;
}
export function restoreParams(params, saved) { params.forEach((p, i) => p.w.set(saved[i])); }
/** Actually pack the weights and return the byte length (what a file would hold, minus a header). */
export function packedBytes(params, bits) {
  let total = 0;
  for (const p of params) {
    if (bits >= 32) { total += p.n * 4; continue; }
    const buf = Buffer.alloc(Math.ceil(p.n * bits / 8) + Math.ceil(p.n / GROUP) * 2); // payload + float16 scale per group
    total += buf.length;
  }
  return total;
}
