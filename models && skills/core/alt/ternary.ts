/**
 * Ternary {-1, 0, +1} weights (Ma et al., "The Era of 1-bit LLMs: All Large
 * Language Models are in 1.58 Bits", 2024, https://arxiv.org/abs/2402.17764).
 *
 * BitNet b1.58's absmean rule: W~ = RoundClip(W / (mean|W| + eps), -1, 1),
 * with mean|W| kept as the scale. Here it is applied per group of GROUP
 * weights on the repo's existing 8-bit format (int8 values + one float scale
 * per group), so the result is still a valid 8-bit matrix and the same
 * kernel runs it unchanged.
 *
 * Honest limits: BitNet trains with this rule from the start; applying it to
 * weights trained in full precision loses quality (measured in the docs).
 * Memory and speed are unchanged until a packed 2-bit, add-only kernel
 * exists (the MATMUL_FREE stub).
 */
export function ternarizeGroups(q: Int8Array, scales: Float32Array, group: number): { zeros: number; total: number } {
  const groups = Math.floor(q.length / group);
  let zeros = 0;
  for (let g = 0; g < groups; g++) {
    const o = g * group;
    let sum = 0;
    for (let i = 0; i < group; i++) sum += Math.abs(q[o + i]);
    const mean = sum / group;
    if (mean === 0) { zeros += group; continue; }
    for (let i = 0; i < group; i++) {
      const t = Math.max(-1, Math.min(1, Math.round(q[o + i] / mean)));
      q[o + i] = t;
      if (t === 0) zeros++;
    }
    scales[g] = scales[g] * mean;
  }
  return { zeros, total: groups * group };
}

/** The same rule on plain float weights, one scale per row (for the mesh / tests). */
export function ternarizeFloat(w: Float32Array): { t: Int8Array; scale: number } {
  let sum = 0;
  for (let i = 0; i < w.length; i++) sum += Math.abs(w[i]);
  const scale = w.length ? sum / w.length : 0;
  const t = new Int8Array(w.length);
  if (scale > 0) for (let i = 0; i < w.length; i++) t[i] = Math.max(-1, Math.min(1, Math.round(w[i] / scale)));
  return { t, scale };
}
