/**
 * SimHash / sign random projections (Charikar, "Similarity Estimation
 * Techniques from Rounding Algorithms", STOC 2002,
 * https://doi.org/10.1145/509907.509965).
 *
 * Each vector becomes `bits` bits: bit i = sign(r_i . x) for fixed random
 * hyperplanes r_i. Pr[bit differs] = angle / pi, so the cosine is estimated
 * from the Hamming distance h as cos(pi * h / bits), using only XOR and
 * popcount at query time. Signatures are 32x smaller than float vectors.
 */
export class SimHasher {
  private readonly planes: Float32Array;
  readonly words: number;
  constructor(readonly dim: number, readonly bits = 256, seed = 11) {
    this.bits = Math.max(32, Math.ceil(bits / 32) * 32);
    this.words = this.bits / 32;
    this.planes = new Float32Array(this.bits * dim);
    let a = seed >>> 0;
    const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    // Gaussian hyperplanes (Box-Muller), as the scheme requires a spherically symmetric direction.
    for (let i = 0; i < this.planes.length; i++) {
      const u = Math.max(rnd(), 1e-12), v = rnd();
      this.planes[i] = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    }
  }
  /** Signature of a sparse vector (indices into dim, values). */
  signSparse(indices: ArrayLike<number>, values: ArrayLike<number>): Uint32Array {
    const sig = new Uint32Array(this.words);
    for (let b = 0; b < this.bits; b++) {
      const o = b * this.dim;
      let s = 0;
      for (let k = 0; k < indices.length; k++) s += this.planes[o + indices[k]] * values[k];
      if (s >= 0) sig[b >>> 5] |= 1 << (b & 31);
    }
    return sig;
  }
  /** Estimated cosine from two signatures. */
  similarity(a: Uint32Array, b: Uint32Array): number {
    let h = 0;
    for (let i = 0; i < a.length; i++) h += popcount(a[i] ^ b[i]);
    return Math.cos((Math.PI * h) / this.bits);
  }
  /** Below this estimated cosine, a match is indistinguishable from two unrelated vectors (~3 standard deviations). */
  noiseFloor(): number {
    return Math.sin((Math.PI * 3 * 0.5) / Math.sqrt(this.bits));
  }
}

function popcount(x: number): number {
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24);
}
