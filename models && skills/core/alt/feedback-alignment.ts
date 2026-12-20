/**
 * Direct Feedback Alignment (Nøkland, "Direct Feedback Alignment Provides
 * Learning in Deep Neural Networks", NeurIPS 2016, https://arxiv.org/abs/1609.01596).
 *
 * Back-propagation sends the output error to a hidden layer through the
 * transpose of the forward output weights. DFA sends it through a fixed
 * random matrix B instead, so the hidden layer's learning signal no longer
 * depends on the output weights (no weight transport, no backward pass).
 */
export class FeedbackMatrix {
  private readonly B: Float32Array;
  constructor(readonly outputs: number, readonly hidden: number, seed = 7) {
    this.B = new Float32Array(outputs * hidden);
    let a = seed >>> 0;
    const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const s = 1 / Math.sqrt(outputs);
    for (let i = 0; i < this.B.length; i++) this.B[i] = (rnd() * 2 - 1) * s;
  }
  /** delta_hidden = B^T e (before the hidden layer's own derivative). */
  project(e: ArrayLike<number>, out: Float32Array = new Float32Array(this.hidden)): Float32Array {
    out.fill(0);
    const H = this.hidden;
    for (let v = 0; v < this.outputs; v++) {
      const ev = e[v];
      if (ev === 0) continue;
      const o = v * H;
      for (let d = 0; d < H; d++) out[d] += ev * this.B[o + d];
    }
    return out;
  }
}
