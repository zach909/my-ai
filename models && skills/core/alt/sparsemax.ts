/**
 * Sparsemax (Martins & Astudillo, "From Softmax to Sparsemax: A Sparse Model
 * of Attention and Multi-Label Classification", ICML 2016,
 * https://arxiv.org/abs/1602.02068).
 *
 * The Euclidean projection of the scores onto the probability simplex:
 * p_i = max(0, z_i - tau). Unlike softmax it gives exact zeros. Its own loss
 * (the sparsemax loss) has gradient p - onehot(target), the same form as
 * softmax + cross-entropy, so a trainer swaps it in without changing its
 * update code.
 */
export function sparsemax(z: ArrayLike<number>, out: Float32Array = new Float32Array(z.length)): Float32Array {
  const n = z.length;
  if (n === 0) return out;
  const s: number[] = [];
  for (let i = 0; i < n; i++) { const v = z[i]; s.push(Number.isFinite(v) ? v : -1e9); }
  const sorted = s.slice().sort((a, b) => b - a);
  let cum = 0, k = 0, cumK = 0;
  for (let j = 0; j < n; j++) {
    cum += sorted[j];
    if (1 + (j + 1) * sorted[j] > cum) { k = j + 1; cumK = cum; }
  }
  const tau = (cumK - 1) / k;
  for (let i = 0; i < n; i++) out[i] = Math.max(0, s[i] - tau);
  return out;
}

/** The sparsemax loss for one target (Martins & Astudillo, eq. 18). Never negative. */
export function sparsemaxLoss(z: ArrayLike<number>, p: ArrayLike<number>, target: number): number {
  let tau = 0, found = false;
  for (let i = 0; i < p.length; i++) if (p[i] > 0) { tau = z[i] - p[i]; found = true; break; }
  if (!found) return 0;
  let sum = 0;
  for (let i = 0; i < p.length; i++) if (p[i] > 0) sum += z[i] * z[i] - tau * tau;
  return Math.max(0, 0.5 * sum + 0.5 - z[target]);
}
