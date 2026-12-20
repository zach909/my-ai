/**
 * Lion optimizer (Chen et al., "Symbolic Discovery of Optimization
 * Algorithms", NeurIPS 2023, https://arxiv.org/abs/2302.06675).
 *
 * update = sign(beta1 * m + (1 - beta1) * g);  m = beta2 * m + (1 - beta2) * g.
 * One moment instead of Adam's two (half the optimizer memory), and every
 * update has the same size per weight. The paper notes Lion wants a 3-10x
 * smaller learning rate than Adam; `lrScale` carries that.
 * Same interface as AdamDirection (core/elastic-grad.ts): next(g, scale).
 */
export class LionDirection {
  private m: Float64Array;
  constructor(n: number, private beta1 = 0.9, private beta2 = 0.99, readonly lrScale = 0.1) { this.m = new Float64Array(n); }
  next(g: ArrayLike<number>, scale = 1): Float32Array {
    const out = new Float32Array(this.m.length);
    const b1 = this.beta1, b2 = this.beta2, k = this.lrScale;
    for (let i = 0; i < out.length; i++) {
      const gi = g[i] * scale;
      const c = b1 * this.m[i] + (1 - b1) * gi;
      out[i] = c > 0 ? k : c < 0 ? -k : 0;
      this.m[i] = b2 * this.m[i] + (1 - b2) * gi;
    }
    return out;
  }
  /** Optimizer state in floats (Adam keeps 2n). */
  stateSize(): number { return this.m.length; }
}
