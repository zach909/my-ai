/**
 * Quantum neural network (QNN) backend for the OneBrain quantum stage.
 *
 * A switchable alternative to the wave-interference net (QuantumNeuralNet in
 * onebrain.ts). Same idea as asi_core/quantum_net.py, written again here in
 * TypeScript: parameterised quantum circuits (PQCs) on an exact state-vector
 * simulator. No imports, no libraries; everything is in this file.
 *
 * One forward pass of a block:
 *   1. State preparation: each input becomes a rotation angle (`angle`,
 *      `reupload`) or the state's own amplitudes (`amplitude`).
 *   2. Unitary evolution: trainable RY/RZ rotations (the "weights") followed by
 *      a ring of two-qubit gates (CZ by default, CNOT optional) that entangles.
 *   3. Interference: complex amplitudes add, so paths reinforce or cancel.
 *   4. Measurement: exact Born-rule probabilities (`shots` = 0) or `shots`
 *      sampled bitstrings. Each qubit reads out as P(qubit = 1) in [0, 1].
 *
 * Training uses the parameter-shift rule, so no activation is cached or copied
 * (no-cloning). Non-linearity comes from the encoding (sin/cos of the angle),
 * data re-uploading and measurement; there is no ReLU. `noise` models
 * depolarising decoherence; `barrenPlateauProbe` measures gradient variance.
 *
 * Cost: simulating n qubits is O(2^n) per gate, so layers wider than
 * `maxQubits` are split into independent blocks (default 6 qubits).
 */

export type PqcEncoding = 'angle' | 'reupload' | 'amplitude';
export type PqcEntangler = 'cz' | 'cnot';

export interface PqcConfig {
  /** Simulator width per block; wider layers are split. 1..12. */
  maxQubits: number;
  /** Variational layers per block. */
  depth: number;
  encoding: PqcEncoding;
  entangler: PqcEntangler;
  /** 0 = exact expectation values, >0 = sampled bitstrings. */
  shots: number;
  /** Depolarising probability per qubit per gate layer (0..1). */
  noise: number;
  /** Noisy runs averaged when noise > 0. */
  trajectories: number;
  /** Std-dev of the initial angles; small = near identity = fewer plateaus. */
  initScale: number;
  /** Input value -> rotation angle. */
  angleScale: number;
  seed: number;
}

export const DEFAULT_PQC_CONFIG: PqcConfig = {
  maxQubits: 6,
  depth: 2,
  encoding: 'reupload',
  entangler: 'cz',
  shots: 0,
  noise: 0,
  trajectories: 8,
  initScale: 0.1,
  angleScale: 1,
  seed: 1,
};

const ENCODINGS: PqcEncoding[] = ['angle', 'reupload', 'amplitude'];
const ENTANGLERS: PqcEntangler[] = ['cz', 'cnot'];

/** Merge `changes` over `base` and validate. Throws on any bad value; changes nothing. */
export function resolvePqcConfig(changes: Partial<PqcConfig> = {}, base: PqcConfig = DEFAULT_PQC_CONFIG): PqcConfig {
  const known = new Set(Object.keys(DEFAULT_PQC_CONFIG));
  for (const key of Object.keys(changes)) {
    if (!known.has(key)) throw new Error(`unknown quantum setting: ${key}`);
  }
  const c: PqcConfig = { ...base, ...changes };
  if (!ENCODINGS.includes(c.encoding)) throw new Error(`encoding must be one of ${ENCODINGS.join(', ')}`);
  if (!ENTANGLERS.includes(c.entangler)) throw new Error(`entangler must be one of ${ENTANGLERS.join(', ')}`);
  if (!Number.isInteger(c.maxQubits) || c.maxQubits < 1 || c.maxQubits > 12) {
    throw new Error('maxQubits must be an integer from 1 to 12 (the simulator is O(2^n))');
  }
  if (!Number.isInteger(c.depth) || c.depth < 1) throw new Error('depth must be an integer >= 1');
  if (!Number.isInteger(c.shots) || c.shots < 0) throw new Error('shots must be an integer >= 0');
  if (!(c.noise >= 0 && c.noise <= 1)) throw new Error('noise must be between 0 and 1');
  if (!Number.isInteger(c.trajectories) || c.trajectories < 1) throw new Error('trajectories must be an integer >= 1');
  for (const key of ['initScale', 'angleScale'] as const) {
    if (!Number.isFinite(c[key])) throw new Error(`${key} must be a finite number`);
  }
  if (!Number.isFinite(c.seed)) throw new Error('seed must be a finite number');
  return c;
}

// --------------------------------------------------------------------------
// Small seeded generator (xorshift32) so a seeded brain is reproducible.
// --------------------------------------------------------------------------

class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = (Math.floor(seed) >>> 0) || 0x9e3779b9;
    for (let i = 0; i < 4; i++) this.next();
  }
  /** Uniform in [0, 1). */
  next(): number {
    let x = this.s;
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    this.s = x;
    return x / 4294967296;
  }
  gauss(sigma: number): number {
    const u = Math.max(this.next(), 1e-12);
    return sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.next());
  }
}

// --------------------------------------------------------------------------
// State-vector simulator: amplitudes live in two Float64Arrays (re, im).
// --------------------------------------------------------------------------

interface State { re: Float64Array; im: Float64Array; }
/** A 2x2 complex matrix as [aRe, aIm, bRe, bIm, cRe, cIm, dRe, dIm]. */
type Gate = [number, number, number, number, number, number, number, number];

function zeroState(n: number): State {
  const size = 1 << n;
  const re = new Float64Array(size);
  re[0] = 1;
  return { re, im: new Float64Array(size) };
}

function apply1q(s: State, n: number, q: number, m: Gate): void {
  const bit = 1 << q;
  const size = 1 << n;
  const { re, im } = s;
  for (let i = 0; i < size; i++) {
    if (i & bit) continue;
    const j = i | bit;
    const lr = re[i], li = im[i], hr = re[j], hi = im[j];
    re[i] = m[0] * lr - m[1] * li + m[2] * hr - m[3] * hi;
    im[i] = m[0] * li + m[1] * lr + m[2] * hi + m[3] * hr;
    re[j] = m[4] * lr - m[5] * li + m[6] * hr - m[7] * hi;
    im[j] = m[4] * li + m[5] * lr + m[6] * hi + m[7] * hr;
  }
}

function applyCnot(s: State, n: number, control: number, target: number): void {
  const cbit = 1 << control, tbit = 1 << target;
  const size = 1 << n;
  for (let i = 0; i < size; i++) {
    if ((i & cbit) && !(i & tbit)) {
      const j = i | tbit;
      const r = s.re[i], m = s.im[i];
      s.re[i] = s.re[j]; s.im[i] = s.im[j];
      s.re[j] = r; s.im[j] = m;
    }
  }
}

/** Controlled-Z: flips the sign where both qubits are 1. Leaves Z-basis probabilities alone. */
function applyCz(s: State, n: number, a: number, b: number): void {
  const mask = (1 << a) | (1 << b);
  const size = 1 << n;
  for (let i = 0; i < size; i++) {
    if ((i & mask) === mask) { s.re[i] = -s.re[i]; s.im[i] = -s.im[i]; }
  }
}

const rx = (t: number): Gate => { const c = Math.cos(t / 2), k = Math.sin(t / 2); return [c, 0, 0, -k, 0, -k, c, 0]; };
const ry = (t: number): Gate => { const c = Math.cos(t / 2), k = Math.sin(t / 2); return [c, 0, -k, 0, k, 0, c, 0]; };
const rz = (t: number): Gate => { const c = Math.cos(t / 2), k = Math.sin(t / 2); return [c, -k, 0, 0, 0, 0, c, k]; };
const PAULI_X: Gate = [0, 0, 1, 0, 1, 0, 0, 0];
const PAULI_Y: Gate = [0, 0, 0, -1, 0, 1, 0, 0];
const PAULI_Z: Gate = [1, 0, 0, 0, 0, 0, -1, 0];
const PAULIS: Gate[] = [PAULI_X, PAULI_Y, PAULI_Z];

/** Load `x` as the amplitudes of an n-qubit state (zero-padded, L2-normalised). */
export function amplitudeEncode(x: ArrayLike<number>, n: number): State {
  const size = 1 << n;
  if (x.length > size) throw new Error(`${x.length} values do not fit in ${n} qubits (max ${size})`);
  let norm = 0;
  for (let i = 0; i < x.length; i++) norm += x[i] * x[i];
  norm = Math.sqrt(norm);
  if (norm === 0) return zeroState(n);
  const s: State = { re: new Float64Array(size), im: new Float64Array(size) };
  for (let i = 0; i < x.length; i++) s.re[i] = x[i] / norm;
  return s;
}

// --------------------------------------------------------------------------
// One parameterised quantum circuit
// --------------------------------------------------------------------------

/** params[layer][qubit] = [ry, rz] */
export type PqcParams = number[][][];

export class QuantumBlock {
  readonly n: number;
  readonly config: PqcConfig;
  params: PqcParams;
  circuitRuns = 0;
  private rng: Rng;

  constructor(n: number, config: PqcConfig, rng?: Rng) {
    if (!Number.isInteger(n) || n < 1) throw new Error('n must be an integer >= 1');
    this.n = n;
    this.config = resolvePqcConfig({}, config);
    this.rng = rng ?? new Rng(config.seed);
    this.params = [];
    for (let l = 0; l < this.config.depth; l++) {
      const row: number[][] = [];
      for (let q = 0; q < n; q++) row.push([this.rng.gauss(this.config.initScale), this.rng.gauss(this.config.initScale)]);
      this.params.push(row);
    }
  }

  private evolve(x: ArrayLike<number>, params: PqcParams, noisy: boolean): State {
    const { n, config: cfg } = this;
    const s = cfg.encoding === 'amplitude' ? amplitudeEncode(x, n) : zeroState(n);
    const ring = cfg.entangler === 'cz' ? applyCz : applyCnot;
    for (let layer = 0; layer < cfg.depth; layer++) {
      // The pi/2 offset centres the readout at 0.5 for x = 0, like a sigmoid neuron.
      if (cfg.encoding === 'reupload' || (cfg.encoding === 'angle' && layer === 0)) {
        for (let q = 0; q < n; q++) {
          const v = q < x.length ? x[q] : 0;
          apply1q(s, n, q, rx(cfg.angleScale * v + Math.PI / 2));
        }
      }
      for (let q = 0; q < n; q++) {
        apply1q(s, n, q, ry(params[layer][q][0]));
        apply1q(s, n, q, rz(params[layer][q][1]));
      }
      if (n > 1) for (let q = 0; q < n; q++) ring(s, n, q, (q + 1) % n);
      if (noisy) {
        for (let q = 0; q < n; q++) {
          if (this.rng.next() < cfg.noise) apply1q(s, n, q, PAULIS[Math.floor(this.rng.next() * 3)]);
        }
      }
    }
    return s;
  }

  /** Basis-state probabilities (averaged over noisy trajectories, then sampled if shots > 0). */
  private probabilities(x: ArrayLike<number>, params: PqcParams): Float64Array {
    const cfg = this.config;
    const noisy = cfg.noise > 0;
    const runs = noisy ? cfg.trajectories : 1;
    this.circuitRuns += runs;
    const size = 1 << this.n;
    const probs = new Float64Array(size);
    for (let r = 0; r < runs; r++) {
      const s = this.evolve(x, params, noisy);
      for (let i = 0; i < size; i++) probs[i] += (s.re[i] * s.re[i] + s.im[i] * s.im[i]) / runs;
    }
    return cfg.shots > 0 ? this.sample(probs, cfg.shots) : probs;
  }

  /** Collapse the wavefunction `shots` times; return empirical frequencies. */
  private sample(probs: Float64Array, shots: number): Float64Array {
    const cdf = new Float64Array(probs.length);
    let acc = 0;
    for (let i = 0; i < probs.length; i++) { acc += probs[i]; cdf[i] = acc; }
    const total = acc || 1;
    const counts = new Float64Array(probs.length);
    for (let k = 0; k < shots; k++) {
      const r = this.rng.next() * total;
      let lo = 0, hi = cdf.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cdf[mid] < r) lo = mid + 1; else hi = mid;
      }
      counts[lo] += 1;
    }
    for (let i = 0; i < counts.length; i++) counts[i] /= shots;
    return counts;
  }

  private readout(probs: Float64Array): number[] {
    const out = new Array<number>(this.n).fill(0);
    for (let i = 0; i < probs.length; i++) {
      const p = probs[i];
      if (p === 0) continue;
      for (let q = 0; q < this.n; q++) if ((i >> q) & 1) out[q] += p;
    }
    return out;
  }

  /** One activation in [0, 1] per qubit. */
  forward(x: ArrayLike<number>): number[] {
    return this.readout(this.probabilities(x, this.params));
  }

  /** Probability of every n-bit string (index = bitstring, qubit 0 = lowest bit). */
  distribution(x: ArrayLike<number>): Float64Array {
    return this.probabilities(x, this.params);
  }

  /**
   * dL/dtheta for every angle given dL/d(output) = `upstream`, by the
   * parameter-shift rule: two extra runs per angle at +/- pi/2. Nothing from
   * the forward pass is reused.
   */
  gradients(x: ArrayLike<number>, upstream: ArrayLike<number>): PqcParams {
    const out: PqcParams = [];
    for (let l = 0; l < this.config.depth; l++) {
      const row: number[][] = [];
      for (let q = 0; q < this.n; q++) {
        const pair: number[] = [0, 0];
        for (let k = 0; k < 2; k++) {
          const saved = this.params[l][q][k];
          this.params[l][q][k] = saved + Math.PI / 2;
          const plus = this.forward(x);
          this.params[l][q][k] = saved - Math.PI / 2;
          const minus = this.forward(x);
          this.params[l][q][k] = saved;
          let g = 0;
          for (let i = 0; i < this.n; i++) g += (upstream[i] ?? 0) * (plus[i] - minus[i]) / 2;
          pair[k] = g;
        }
        row.push(pair);
      }
      out.push(row);
    }
    return out;
  }

  applyGradients(grads: PqcParams, lr: number): void {
    for (let l = 0; l < this.config.depth; l++) {
      for (let q = 0; q < this.n; q++) {
        for (let k = 0; k < 2; k++) this.params[l][q][k] -= lr * grads[l][q][k];
      }
    }
  }

  /** Fit outputs to targets by mean-squared error. Returns the loss per epoch. */
  train(data: Array<[ArrayLike<number>, ArrayLike<number>]>, epochs = 20, lr = 0.2): number[] {
    const history: number[] = [];
    for (let e = 0; e < epochs; e++) {
      let total = 0;
      for (const [x, y] of data) {
        const out = this.forward(x);
        const diff = out.map((o, i) => o - (y[i] ?? 0));
        total += diff.reduce((a, d) => a + d * d, 0) / diff.length;
        this.applyGradients(this.gradients(x, diff.map(d => (2 * d) / diff.length)), lr);
      }
      history.push(total / Math.max(1, data.length));
    }
    return history;
  }

  toJSON(): { n: number; params: PqcParams } {
    return { n: this.n, params: this.params.map(l => l.map(p => [...p])) };
  }

  load(data: { n: number; params: PqcParams }): void {
    if (data.n !== this.n) throw new Error('saved circuit has a different qubit count');
    if (data.params.length !== this.config.depth) throw new Error('saved circuit has a different depth');
    this.params = data.params.map(l => l.map(p => [Number(p[0]), Number(p[1])]));
  }
}

// --------------------------------------------------------------------------
// A layer of any width
// --------------------------------------------------------------------------

export class QuantumLayer {
  readonly width: number;
  readonly config: PqcConfig;
  readonly blocks: QuantumBlock[] = [];

  constructor(width: number, config: Partial<PqcConfig> = {}) {
    if (!Number.isInteger(width) || width < 1) throw new Error('width must be an integer >= 1');
    this.width = width;
    this.config = resolvePqcConfig(config);
    const rng = new Rng(this.config.seed);
    for (let left = width; left > 0;) {
      const size = Math.min(this.config.maxQubits, left);
      this.blocks.push(new QuantumBlock(size, this.config, rng));
      left -= size;
    }
  }

  forward(values: ArrayLike<number>): number[] {
    if (values.length !== this.width) throw new Error(`expected ${this.width} values, got ${values.length}`);
    const out: number[] = [];
    let pos = 0;
    for (const block of this.blocks) {
      const slice: number[] = [];
      for (let i = 0; i < block.n; i++) slice.push(values[pos + i]);
      out.push(...block.forward(slice));
      pos += block.n;
    }
    return out;
  }

  get circuitRuns(): number {
    return this.blocks.reduce((a, b) => a + b.circuitRuns, 0);
  }

  status(): { width: number; blocks: number; qubits: number; circuitRuns: number; config: PqcConfig } {
    return {
      width: this.width,
      blocks: this.blocks.length,
      qubits: this.blocks.reduce((a, b) => a + b.n, 0),
      circuitRuns: this.circuitRuns,
      config: { ...this.config },
    };
  }
}

// --------------------------------------------------------------------------
// Diagnostics
// --------------------------------------------------------------------------

/**
 * Variance of one gradient component over random initialisations, per width.
 * Variance that shrinks fast as qubits grow is a barren plateau. `global` reads
 * P(all qubits = 1), the worse case; `local` reads one qubit.
 */
export function barrenPlateauProbe(
  qubitCounts: number[] = [2, 4, 6, 8],
  depth = 4,
  samples = 20,
  cost: 'local' | 'global' = 'local',
  seed = 0,
): Array<{ qubits: number; gradientVariance: number; cost: string; depth: number }> {
  const rng = new Rng(seed);
  return qubitCounts.map(n => {
    const cfg = resolvePqcConfig({ maxQubits: Math.max(1, n), depth, encoding: 'angle' });
    const grads: number[] = [];
    for (let s = 0; s < samples; s++) {
      const block = new QuantumBlock(n, cfg, rng);
      for (const layer of block.params) for (const pair of layer) { pair[0] = rng.next() * 2 * Math.PI; pair[1] = rng.next() * 2 * Math.PI; }
      const x = new Array<number>(n).fill(0);
      const f = (): number => {
        const probs = block['probabilities'](x, block.params);
        return cost === 'global' ? probs[probs.length - 1] : block['readout'](probs)[0];
      };
      const saved = block.params[0][0][0];
      block.params[0][0][0] = saved + Math.PI / 2;
      const plus = f();
      block.params[0][0][0] = saved - Math.PI / 2;
      const minus = f();
      block.params[0][0][0] = saved;
      grads.push((plus - minus) / 2);
    }
    const mean = grads.reduce((a, g) => a + g, 0) / grads.length;
    const variance = grads.reduce((a, g) => a + (g - mean) ** 2, 0) / grads.length;
    return { qubits: n, gradientVariance: variance, cost, depth };
  });
}

/** The hard physical limits and what this backend does about each (for status APIs). */
export function pqcLimits(): Record<string, string> {
  return {
    linearity: 'No ReLU. Non-linearity comes from angle encoding, data re-uploading and measurement.',
    noCloning: 'Activations are never cached. Gradients use the parameter-shift rule (two extra runs per angle).',
    barrenPlateaus: 'Near-identity init, shallow depth, local readout. Measure with barrenPlateauProbe().',
    decoherence: "Set 'noise' to model depolarising error per gate layer; deeper circuits degrade first.",
    simulationCost: 'O(2^n) per gate on a classical CPU; wide layers are split into blocks of maxQubits.',
  };
}
