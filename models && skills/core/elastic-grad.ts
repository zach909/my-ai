// Exact forward and backward pass for ElasticCoreBlock, over a window of consecutive inputs.
//
// ElasticCoreBlock itself has no backward pass. This module reads the block's LIVE parameter arrays
// (getParameters()) and does the maths in float64 with the block's own layout, so the gradients it returns can be
// applied with the block's own applyGradients() (which keeps the vale scaling in the learning path).
//
// What it computes (the same as ElasticCoreBlock.forward with the trainer's settings: neuron 0 driven, input flag on
// state dim 0, `ticks` settle ticks, no quantisation, no groups):
//   inject  : z = tanh(h_t . inputProjection)                       written into the driven neuron, flag dim = 1
//   settle  : for each tick, every non-driven neuron n:
//                s'[n] = v[n] * s[n] + (1 - v[n]) * tanh(bias[n] + (sum_{m != n} W[n][m] s[m]) / sqrt(N))
//   read    : mean over neurons of the final state, times outputProjection
//   carry   : the final state of step t is the starting state of step t+1 (zero at the start of a window)
// Back-propagation goes through every tick and through the carried state across the whole window.
// It is checked against finite differences in test/core/elastic-grad.test.ts.
import type { ElasticCoreBlock } from './elastic-core.js';

export interface ElasticGrads {
  weights: Float64Array;
  biases: Float64Array;
  inputProjection: Float64Array;
  outputProjection: Float64Array;
}

export interface ElasticGradOptions {
  /** Settle ticks per step. The trainer builds its block with maxTicks 2. */
  ticks?: number;
  /** Per-neuron vale (0..1): how much of its own state a neuron keeps each tick. Default: neuron 1 = 0.9, the rest 0.1 (trainer.ts). */
  vale?: ArrayLike<number>;
  /** Index of the driven neuron. Default 0. */
  driven?: number;
}

export class ElasticSeqGrad {
  readonly N: number; readonly SD: number; readonly dIn: number; readonly dOut: number; readonly K: number;
  readonly vale: Float64Array; readonly driven: number;
  private readonly W: Float32Array; private readonly B: Float32Array;
  private readonly Win: Float32Array; private readonly Wout: Float32Array;
  private cap = 0;
  private S = new Float64Array(0); private Y = new Float64Array(0);
  private inj = new Float64Array(0); private mean = new Float64Array(0); private hin = new Float64Array(0);

  constructor(core: ElasticCoreBlock, opts: ElasticGradOptions = {}) {
    const p = core.getParameters();
    this.N = p.shapes.weights[0]; this.SD = p.shapes.weights[2];
    this.dIn = p.shapes.inputProjection[0]; this.dOut = p.shapes.outputProjection[1];
    this.K = opts.ticks ?? 2; this.driven = opts.driven ?? 0;
    this.W = p.weights; this.B = p.biases; this.Win = p.inputProjection; this.Wout = p.outputProjection;
    this.vale = new Float64Array(this.N);
    for (let n = 0; n < this.N; n++) this.vale[n] = opts.vale ? Math.min(1, Math.max(0, opts.vale[n] ?? 0)) : (n === 1 ? 0.9 : 0.1);
  }

  private ensure(T: number): void {
    if (T <= this.cap) return;
    const { N, SD, K, dIn } = this; const NS = N * SD;
    this.cap = T;
    this.S = new Float64Array(T * (K + 1) * NS); this.Y = new Float64Array(T * K * NS);
    this.inj = new Float64Array(T * SD); this.mean = new Float64Array(T * SD); this.hin = new Float64Array(T * dIn);
  }

  /** hin: T x dIn row-major. Returns T x dOut, from a zero starting state. */
  forward(hin: ArrayLike<number>, T: number): Float64Array {
    this.ensure(T);
    const { N, SD, K, dIn, dOut, driven } = this; const NS = N * SD, invN = 1 / Math.sqrt(Math.max(1, N));
    const { S, Y, inj, mean, W, B, Win, Wout, vale } = this;
    for (let i = 0; i < T * dIn; i++) this.hin[i] = hin[i]!;
    const out = new Float64Array(T * dOut);
    for (let t = 0; t < T; t++) {
      const s0 = (t * (K + 1)) * NS;
      if (t > 0) for (let i = 0; i < NS; i++) S[s0 + i] = S[((t - 1) * (K + 1) + K) * NS + i]!; else for (let i = 0; i < NS; i++) S[s0 + i] = 0;
      for (let n = 0; n < N; n++) S[s0 + n * SD] = 0;
      for (let od = 0; od < SD; od++) { let s = 0; for (let i = 0; i < dIn; i++) s += this.hin[t * dIn + i]! * Win[i * SD + od]!; inj[t * SD + od] = Math.tanh(s); }
      for (let od = 0; od < SD; od++) S[s0 + driven * SD + od] = inj[t * SD + od]!;
      S[s0 + driven * SD] = 1;
      for (let k = 0; k < K; k++) {
        const cur = (t * (K + 1) + k) * NS, nxt = (t * (K + 1) + k + 1) * NS, yo = (t * K + k) * NS;
        for (let tg = 0; tg < N; tg++) {
          const off = tg * SD;
          if (tg === driven) { for (let i = 0; i < SD; i++) S[nxt + off + i] = S[cur + off + i]!; continue; }
          const v = vale[tg]!;
          for (let od = 0; od < SD; od++) {
            let sum = 0;
            for (let s = 0; s < N; s++) {
              if (s === tg) continue;
              const wo = ((tg * N + s) * SD + od) * SD, so = cur + s * SD;
              for (let id = 0; id < SD; id++) sum += S[so + id]! * W[wo + id]!;
            }
            const y = Math.tanh(B[off + od]! + sum * invN); Y[yo + off + od] = y;
            S[nxt + off + od] = v * S[cur + off + od]! + (1 - v) * y;
          }
        }
        S[nxt + driven * SD] = 1;
      }
      const fin = (t * (K + 1) + K) * NS;
      for (let i = 0; i < SD; i++) mean[t * SD + i] = 0;
      for (let n = 0; n < N; n++) for (let i = 0; i < SD; i++) mean[t * SD + i] += S[fin + n * SD + i]! / N;
      for (let o = 0; o < dOut; o++) { let s = 0; for (let i = 0; i < SD; i++) s += mean[t * SD + i]! * Wout[i * dOut + o]!; out[t * dOut + o] = s; }
    }
    return out;
  }

  /** dOut: T x dOut gradient of the loss on the outputs of the last forward(). Returns parameter gradients and the gradient on hin. */
  backward(dOutG: ArrayLike<number>, T: number): { grads: ElasticGrads; dHin: Float64Array } {
    const { N, SD, K, dIn, dOut, driven } = this; const NS = N * SD, invN = 1 / Math.sqrt(Math.max(1, N));
    const { S, Y, inj, mean, W, Win, Wout, vale } = this;
    const gW = new Float64Array(W.length), gB = new Float64Array(this.B.length), gIn = new Float64Array(Win.length), gOut = new Float64Array(Wout.length);
    const dHin = new Float64Array(T * dIn);
    const dS = new Float64Array(T * NS), dcur = new Float64Array(NS), dnext = new Float64Array(NS), dmean = new Float64Array(SD), dz = new Float64Array(SD);
    for (let t = T - 1; t >= 0; t--) {
      for (let i = 0; i < SD; i++) {
        let s = 0;
        for (let o = 0; o < dOut; o++) { const g = dOutG[t * dOut + o]!; gOut[i * dOut + o] += mean[t * SD + i]! * g; s += g * Wout[i * dOut + o]!; }
        dmean[i] = s;
      }
      for (let n = 0; n < N; n++) for (let i = 0; i < SD; i++) dS[t * NS + n * SD + i] += dmean[i]! / N;
      for (let i = 0; i < NS; i++) dnext[i] = dS[t * NS + i]!;
      for (let k = K - 1; k >= 0; k--) {
        const cur = (t * (K + 1) + k) * NS, yo = (t * K + k) * NS;
        dnext[driven * SD] = 0;
        dcur.fill(0);
        for (let tg = 0; tg < N; tg++) {
          const off = tg * SD;
          if (tg === driven) { for (let i = 0; i < SD; i++) dcur[off + i] += dnext[off + i]!; continue; }
          const v = vale[tg]!;
          for (let od = 0; od < SD; od++) {
            const g = dnext[off + od]!;
            dcur[off + od] += v * g;
            const y = Y[yo + off + od]!, dpre = (1 - v) * (1 - y * y) * g;
            gB[off + od] += dpre;
            const dd = dpre * invN;
            for (let s = 0; s < N; s++) {
              if (s === tg) continue;
              const wo = ((tg * N + s) * SD + od) * SD, so = cur + s * SD;
              for (let id = 0; id < SD; id++) { gW[wo + id] += dd * S[so + id]!; dcur[s * SD + id] += dd * W[wo + id]!; }
            }
          }
        }
        for (let i = 0; i < NS; i++) dnext[i] = dcur[i]!;
      }
      // dnext is the gradient on the starting state after flag-clear and injection
      for (let od = 0; od < SD; od++) {
        const injected = od !== 0;
        const g = injected ? dnext[driven * SD + od]! : 0, y = inj[t * SD + od]!;
        dz[od] = injected ? g * (1 - y * y) : 0;
        dnext[driven * SD + od] = 0;
      }
      for (let i = 0; i < dIn; i++) {
        let s = 0;
        for (let od = 0; od < SD; od++) { gIn[i * SD + od] += this.hin[t * dIn + i]! * dz[od]!; s += dz[od]! * Win[i * SD + od]!; }
        dHin[t * dIn + i] += s;
      }
      for (let n = 0; n < N; n++) dnext[n * SD] = 0;
      if (t > 0) for (let i = 0; i < NS; i++) dS[(t - 1) * NS + i] += dnext[i]!;
    }
    return { grads: { weights: gW, biases: gB, inputProjection: gIn, outputProjection: gOut }, dHin };
  }
}

/** Adam direction for one parameter array: returns mhat / (sqrt(vhat) + eps) as Float32Array and advances the moments. */
export class AdamDirection {
  private m: Float64Array; private v: Float64Array; private step = 0;
  constructor(n: number, private beta1 = 0.9, private beta2 = 0.95, private eps = 1e-8) { this.m = new Float64Array(n); this.v = new Float64Array(n); }
  next(g: ArrayLike<number>, scale = 1): Float32Array {
    this.step++;
    const out = new Float32Array(this.m.length);
    const c1 = 1 - Math.pow(this.beta1, this.step), c2 = 1 - Math.pow(this.beta2, this.step);
    for (let i = 0; i < out.length; i++) {
      const gi = g[i]! * scale;
      this.m[i] = this.beta1 * this.m[i]! + (1 - this.beta1) * gi;
      this.v[i] = this.beta2 * this.v[i]! + (1 - this.beta2) * gi * gi;
      out[i] = (this.m[i]! / c1) / (Math.sqrt(this.v[i]! / c2) + this.eps);
    }
    return out;
  }
}
