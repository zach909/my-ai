/**
 * Connectivity-aware rounding (Zach, Dec 14): "when a neuron has few neurons it rounds up, so a neuron with lots rounds
 * down".
 *
 * When weights are rounded to a grid (quantization: 8, 4, 3 bits...), plain rounding sends every value to its nearest
 * grid level, whoever owns it. This rule instead lets each neuron's connectivity pick the direction:
 *
 *   - a neuron with FEW connections rounds its weights UP   (away from zero: they keep or gain strength)
 *   - a neuron with MANY connections rounds its weights DOWN (toward zero: they lose a little strength)
 *   - a neuron at the median rounds to nearest, as before
 *
 * "How connected" is measured per neuron (its degree) and compared to the median neuron of the same layer/mesh, so the
 * rule is relative: in any network half the neurons count as "few" and half as "many".
 *
 * Two strengths:
 *   - 'connectivity'        hard: below median -> ceil of |w|, above median -> floor of |w|, median -> nearest
 *   - 'connectivity-graded' soft: the rounding threshold moves smoothly with how far the neuron is from the median,
 *                           so only neurons far from the median get the full push.
 * And two controls the benchmark uses to check that the connectivity signal is what matters:
 *   - 'reverse'  the opposite rule (few round down, many round up)
 *   - 'random'   each neuron gets a random direction (same amount of up/down rounding, no connectivity)
 *   - 'shuffled' the graded offsets dealt out to the wrong neurons (same pushes, connectivity link cut)
 *
 * Pure math, no Node built-ins (this file is imported by onebrain.ts, which must stay browser-safe).
 *
 * On by default (owner, 2027-01-01) for the places that read the flag: NEUROCLAW_CONNECTIVITY_ROUNDING=off goes back to
 * plain rounding, =graded is the soft strength. That is his choice, not a win: it did not beat plain rounding in
 * benchmarks/connectivity_rounding_benchmark.mjs (see that file's report).
 */

export type RoundingMode = 'nearest' | 'connectivity' | 'connectivity-graded' | 'reverse' | 'random' | 'shuffled';

export const ROUNDING_MODES: readonly RoundingMode[] = ['nearest', 'connectivity', 'connectivity-graded', 'reverse', 'random', 'shuffled'];

export interface ConnectivityRoundingOptions {
  /** How the rounding direction is chosen. Default 'connectivity'. */
  mode?: RoundingMode;
  /** For 'connectivity-graded': how fast the push saturates. 1 = a neuron with half or double the median degree gets
   *  about a 0.23 / 0.38 level shift (tanh). Default 1. */
  strength?: number;
  /** Largest shift of the rounding threshold, in grid levels, 0..0.5. 0.5 = a full ceil/floor (every weight moves);
   *  0.1 = only weights within 0.1 of the halfway point change direction. Default 0.5. */
  amount?: number;
  /** Seed for 'random'. Default 1. */
  seed?: number;
}

/** Read the feature flag: 'connectivity' unless it says otherwise, null when it is switched off. */
export function connectivityRoundingFromEnv(env?: Record<string, string | undefined>): RoundingMode | null {
  const e = env ?? (typeof process !== 'undefined' && process.env ? process.env : {});
  const v = String(e.NEUROCLAW_CONNECTIVITY_ROUNDING ?? '').trim().toLowerCase();
  if (v === 'off' || v === '0' || v === 'false' || v === 'no' || v === 'nearest') return null;
  if (v === 'graded' || v === 'connectivity-graded') return 'connectivity-graded';
  return 'connectivity';
}

function median(xs: ArrayLike<number>): number {
  const a = Array.from(xs).filter(Number.isFinite).sort((p, q) => p - q);
  if (!a.length) return 0;
  const h = a.length >> 1;
  return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The rounding offset of every neuron, in grid levels, from its degree: +0.5 = always round |w| up (ceil),
 * -0.5 = always round |w| down (floor), 0 = nearest. Exactly 0.5 in size means "hard" ceil/floor.
 */
export function roundingOffsets(degrees: ArrayLike<number>, opts: ConnectivityRoundingOptions = {}): Float64Array {
  const mode = opts.mode ?? 'connectivity';
  const n = degrees.length, out = new Float64Array(n);
  if (mode === 'nearest') return out;
  const med = median(degrees);
  const A = Math.min(0.5, Math.max(0, opts.amount ?? 0.5));
  if (mode === 'random') {
    // Same split as the real rule (neurons off the median get a hard push), but the direction ignores connectivity.
    const rand = mulberry32(opts.seed ?? 1);
    for (let i = 0; i < n; i++) out[i] = degrees[i] === med ? 0 : (rand() < 0.5 ? A : -A);
    return out;
  }
  const sign = mode === 'reverse' ? -1 : 1;
  if (mode === 'shuffled') {
    const g = roundingOffsets(degrees, { ...opts, mode: 'connectivity-graded' }), rand = mulberry32(opts.seed ?? 1);
    for (let i = g.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = g[i]; g[i] = g[j]; g[j] = t; }
    return g;
  }
  if (mode === 'connectivity-graded') {
    const k = opts.strength ?? 1, denom = Math.max(Math.abs(med), 1e-12);
    // Positive when the neuron has fewer connections than the median -> round up.
    for (let i = 0; i < n; i++) out[i] = sign * A * Math.tanh(k * (med - degrees[i]) / denom);
    return out;
  }
  for (let i = 0; i < n; i++) out[i] = degrees[i] < med ? A * sign : degrees[i] > med ? -A * sign : 0;
  return out;
}

/**
 * Round one value |x|/scale to a level with an offset in [-0.5, 0.5]. +0.5 is a true ceil and -0.5 a true floor (so an
 * exact grid value stays where it is), anything between moves the 0.5 threshold of nearest rounding.
 */
export function roundLevel(x: number, scale: number, offset: number, maxLevel: number): number {
  if (!(scale > 0) || !Number.isFinite(x)) return 0;
  const a = Math.abs(x) / scale;
  let q: number;
  if (offset >= 0.5) q = Math.ceil(a - 1e-12);
  else if (offset <= -0.5) q = Math.floor(a + 1e-12);
  else q = Math.floor(a + 0.5 + offset);
  if (q > maxLevel) q = maxLevel;
  return x < 0 ? -q : q;
}

/** Symmetric per-tensor scale for `bits` (same convention as BackgroundQuantizer: qMax = 2^(bits-1) - 1). */
export function symmetricScale(values: ArrayLike<number>, bits: number): { scale: number; maxLevel: number } {
  const maxLevel = Math.max(1, Math.pow(2, Math.max(2, Math.floor(bits)) - 1) - 1);
  let mx = 0;
  for (let i = 0; i < values.length; i++) { const a = Math.abs(values[i]); if (a > mx && Number.isFinite(a)) mx = a; }
  return { scale: mx > 0 ? mx / maxLevel : 0, maxLevel };
}

/**
 * Degrees of the neurons of a dense layer W[i * dout + o] (input i -> output neuron o), counted as the connections that
 * are really there at this precision: weights whose nearest level is not zero.
 *   side 'in'  : output neuron o's incoming live connections      (length dout)
 *   side 'out' : input neuron i's outgoing live connections        (length din)
 * Ties are broken by summed |w| so that a dense layer, where every count can be equal, still has an order.
 */
export function denseDegrees(W: ArrayLike<number>, din: number, dout: number, scale: number, side: 'in' | 'out' = 'in'): Float64Array {
  const deg = new Float64Array(side === 'in' ? dout : din), mass = new Float64Array(deg.length);
  const live = scale > 0 ? scale * 0.5 : 0;
  for (let i = 0; i < din; i++) {
    const row = i * dout;
    for (let o = 0; o < dout; o++) {
      const a = Math.abs(W[row + o]), k = side === 'in' ? o : i;
      if (a >= live && a > 0) deg[k] += 1;
      mass[k] += a;
    }
  }
  return withTieBreak(deg, mass);
}

/**
 * Degrees of the N neurons of an elastic-core mesh weight W[target][source][outDim][inDim] (N*N blocks of SD*SD).
 * A neuron-to-neuron connection counts when its block is a real connection: its RMS weight is at least `liveFraction`
 * of the average block's. Degree = incoming + outgoing live connections (self-loops excluded).
 */
export function meshBlockDegrees(W: ArrayLike<number>, N: number, SD: number, liveFraction = 0.5): Float64Array {
  const B = SD * SD, norm = new Float64Array(N * N);
  let total = 0, count = 0;
  for (let t = 0; t < N; t++) for (let s = 0; s < N; s++) {
    if (t === s) continue;
    const base = (t * N + s) * B; let q = 0;
    for (let k = 0; k < B; k++) q += W[base + k] * W[base + k];
    norm[t * N + s] = Math.sqrt(q / B); total += norm[t * N + s]; count++;
  }
  const mean = count ? total / count : 0, deg = new Float64Array(N), mass = new Float64Array(N);
  for (let t = 0; t < N; t++) for (let s = 0; s < N; s++) {
    if (t === s) continue;
    const v = norm[t * N + s];
    if (v >= liveFraction * mean && v > 0) { deg[t] += 1; deg[s] += 1; }
    mass[t] += v; mass[s] += v;
  }
  return withTieBreak(deg, mass);
}

/** degree + a fraction (< 1) that orders neurons with the same count by their total weight. */
function withTieBreak(deg: Float64Array, mass: Float64Array): Float64Array {
  let mx = 0;
  for (let i = 0; i < mass.length; i++) if (mass[i] > mx) mx = mass[i];
  const out = new Float64Array(deg.length);
  for (let i = 0; i < deg.length; i++) out[i] = deg[i] + (mx > 0 ? 0.999 * mass[i] / mx : 0);
  return out;
}

/** Quantize then dequantize a dense layer W[i * dout + o], rounding each weight by its owner's connectivity. */
export function roundDenseByConnectivity(
  W: ArrayLike<number>, din: number, dout: number, bits: number,
  opts: ConnectivityRoundingOptions & { side?: 'in' | 'out' } = {},
  out?: Float64Array | Float32Array,
): Float64Array | Float32Array {
  const res = out ?? new Float64Array(din * dout);
  const { scale, maxLevel } = symmetricScale(W, bits);
  const side = opts.side ?? 'in';
  const off = roundingOffsets(denseDegrees(W, din, dout, scale, side), opts);
  for (let i = 0; i < din; i++) {
    const row = i * dout;
    for (let o = 0; o < dout; o++) res[row + o] = roundLevel(W[row + o], scale, off[side === 'in' ? o : i], maxLevel) * scale;
  }
  return res;
}

/** Quantize then dequantize an elastic-core mesh weight [target][source][outDim][inDim], owner = the target neuron. */
export function roundMeshByConnectivity(
  W: ArrayLike<number>, N: number, SD: number, bits: number, opts: ConnectivityRoundingOptions = {},
  out?: Float64Array | Float32Array,
): Float64Array | Float32Array {
  const res = out ?? new Float64Array(W.length);
  const { scale, maxLevel } = symmetricScale(W, bits);
  const off = roundingOffsets(meshBlockDegrees(W, N, SD), opts);
  const per = N * SD * SD;
  for (let t = 0; t < N; t++) for (let k = 0; k < per; k++) {
    const idx = t * per + k;
    res[idx] = roundLevel(W[idx], scale, off[t], maxLevel) * scale;
  }
  return res;
}

/**
 * Round an undirected weighted graph (the NeuronMesh: node -> (neighbour -> weight)). Degree = number of connections.
 * A connection is shared by two neurons, so its offset is the mean of both ends' offsets: two sparse neurons round their
 * link up, two hubs round theirs down, a hub-to-leaf link lands near nearest.
 * Returns the new weight of every connection keyed "a,b" with a < b.
 */
export function roundGraphByConnectivity(
  adjacency: Map<number, Map<number, number>>, bits: number, opts: ConnectivityRoundingOptions = {},
): Map<string, number> {
  const ids = [...adjacency.keys()], pos = new Map(ids.map((id, i) => [id, i]));
  const all: number[] = [];
  for (const [a, nb] of adjacency) for (const [b, w] of nb) if (a < b) all.push(w);
  const { scale, maxLevel } = symmetricScale(all, bits);
  const deg = new Float64Array(ids.length);
  ids.forEach((id, i) => { deg[i] = adjacency.get(id)!.size; });
  const off = roundingOffsets(deg, opts);
  const res = new Map<string, number>();
  for (const [a, nb] of adjacency) for (const [b, w] of nb) {
    if (a >= b) continue;
    const o = (off[pos.get(a)!] + off[pos.get(b) ?? pos.get(a)!]) / 2;
    res.set(`${a},${b}`, roundLevel(w, scale, o, maxLevel) * scale);
  }
  return res;
}

/**
 * Round a list of directed connections (the extension builder's project graph: neurons joined by from -> to links).
 * Degree of a neuron = how many connections touch it (in + out). Each connection uses the mean offset of its two ends,
 * as in roundGraphByConnectivity. One symmetric scale for all the weights. Returns the rounded weights, same order.
 */
export function roundEdgesByConnectivity(
  edges: ReadonlyArray<{ fromId: string | number; toId: string | number; weight: number }>, bits: number,
  opts: ConnectivityRoundingOptions = {},
): number[] {
  const index = new Map<string | number, number>(), count: number[] = [];
  const at = (id: string | number) => { let i = index.get(id); if (i === undefined) { i = count.length; index.set(id, i); count.push(0); } return i; };
  const ends = edges.map((e) => { const a = at(e.fromId), b = at(e.toId); count[a]++; if (b !== a) count[b]++; return [a, b]; });
  const off = roundingOffsets(count, opts);
  const { scale, maxLevel } = symmetricScale(edges.map((e) => e.weight), bits);
  return edges.map((e, k) => roundLevel(e.weight, scale, (off[ends[k][0]] + off[ends[k][1]]) / 2, maxLevel) * scale);
}
