/**
 * Lookup-table activation (the LUT approach of Yu et al., "NN-LUT: Neural
 * Approximation of Non-Linear Operations for Efficient Transformer
 * Inference", 2022, https://arxiv.org/abs/2112.02191, in its simplest
 * form: a uniform table with linear interpolation instead of a small trained
 * network turned into a table).
 *
 * SiLU(x) = x / (1 + e^-x) is read from a table over [-range, range];
 * outside it the exact formula runs (rare). No Math.exp in the hot loop.
 */
export class LutSilu {
  private readonly table: Float32Array;
  private readonly lo: number;
  private readonly hi: number;
  private readonly step: number;
  private readonly inv: number;
  constructor(range = 8, entries = 4096) {
    this.lo = -Math.abs(range); this.hi = Math.abs(range);
    const n = Math.max(16, Math.floor(entries));
    this.step = (this.hi - this.lo) / (n - 1);
    this.inv = 1 / this.step;
    this.table = new Float32Array(n + 1);
    for (let i = 0; i < n; i++) { const x = this.lo + i * this.step; this.table[i] = x / (1 + Math.exp(-x)); }
    this.table[n] = this.table[n - 1];
  }
  at(x: number): number {
    if (x <= this.lo || x >= this.hi || x !== x) return x / (1 + Math.exp(-x));
    const f = (x - this.lo) * this.inv;
    const i = f | 0;
    const t = f - i;
    return this.table[i] + t * (this.table[i + 1] - this.table[i]);
  }
}

const cache = new Map<string, LutSilu>();
export function lutSilu(range: number, entries: number): LutSilu {
  const k = `${range}:${entries}`;
  let l = cache.get(k);
  if (!l) { l = new LutSilu(range, entries); cache.set(k, l); }
  return l;
}
