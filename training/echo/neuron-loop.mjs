/**
 * A loop of connected neurons, the shape in the owner's diagram:  input -> neurons -> output, and the output wired
 * back round into the input.   Written from scratch (plain JS numbers, nothing imported except our own seeded Rng).
 * No tokenizer: a byte goes in as one of 256 inputs, a byte comes out as one of 256 outputs.
 *
 *   byte --(in)--> [ `size` neurons ] --(out)--> byte said
 *                        ^                          |
 *                        +---- said, one-hot -------+      (feedback)
 *
 * The feedback is ONE-HOT (owner's rule): 256 "said" neurons, every one 0 except the single one for the byte it
 * just said, which is 1. So the loop knows exactly what it said, and says each thing once: one byte out per byte
 * in. That `said` vector is the whole context. `snapshot()` copies the weights and `said`; `restore()` puts them
 * back, so a loop restored from a snapshot taken at rest has all 256 said-neurons at 0, no context.
 *
 * Learning: one plain delta-rule step per byte (cross-entropy on the output). Deliberately tiny; it can learn
 * "say back what you just saw" and little more. See README.
 */
import { Rng } from '../simulation/random.mjs';

export class NeuronLoop {
  constructor({ size = 48, seed = 1, rate = 0.2 } = {}) {
    this.size = size;
    this.rate = rate;
    const rng = new Rng(seed | 0);
    const r = (s) => (rng.next() - 0.5) * s;
    this.win = Float64Array.from({ length: 256 * size }, () => r(0.5)); // byte in -> neurons
    this.wsaid = Float64Array.from({ length: 256 * size }, () => r(0.1)); // said (one-hot) -> neurons: the feedback
    this.wout = Float64Array.from({ length: size * 256 }, () => r(0.1)); // neurons -> byte out
    this.said = new Float64Array(256); // one-hot: all 0 at rest, exactly one 1 after it has said something
  }

  /** The one byte the loop last said, or -1 at rest. */
  lastSaid() {
    return this.said.indexOf(1);
  }

  /** Forget what was said (no context), keeping what has been learned. */
  rest() {
    this.said.fill(0);
  }

  /** Say one byte `v` (set the one-hot). */
  _say(v) {
    this.said.fill(0);
    this.said[v] = 1;
  }

  /** One byte round the loop given which byte was said before (-1 = nothing). Returns activity and output probabilities. */
  _step(byte, saidIdx) {
    const n = this.size;
    const h = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      let s = this.win[byte * n + j];
      if (saidIdx >= 0) s += this.wsaid[saidIdx * n + j]; // one-hot: only the one said-neuron contributes
      h[j] = Math.tanh(s);
    }
    const p = new Float64Array(256);
    let max = -Infinity;
    for (let o = 0; o < 256; o++) {
      let s = 0;
      for (let j = 0; j < n; j++) s += this.wout[j * 256 + o] * h[j];
      p[o] = s;
      if (s > max) max = s;
    }
    let z = 0;
    for (let o = 0; o < 256; o++) z += p[o] = Math.exp(p[o] - max);
    for (let o = 0; o < 256; o++) p[o] /= z;
    return { h, p };
  }

  _learn(byte, saidIdx, target) {
    const n = this.size;
    const { h, p } = this._step(byte, saidIdx);
    const dh = new Float64Array(n);
    for (let o = 0; o < 256; o++) {
      const g = p[o] - (o === target ? 1 : 0);
      if (Math.abs(g) < 1e-9) continue;
      for (let j = 0; j < n; j++) {
        dh[j] += g * this.wout[j * 256 + o];
        this.wout[j * 256 + o] -= this.rate * g * h[j];
      }
    }
    for (let j = 0; j < n; j++) {
      const d = dh[j] * (1 - h[j] * h[j]);
      this.win[byte * n + j] -= this.rate * d;
      if (saidIdx >= 0) this.wsaid[saidIdx * n + j] -= this.rate * d;
    }
  }

  /** Train on echo samples ({input}): for each byte the answer is that same byte. Each sample starts from rest. */
  train(samples, { epochs = 1 } = {}) {
    for (let e = 0; e < epochs; e++) {
      for (const s of samples) {
        let said = -1;
        for (let i = 0; i < s.input.length; i++) {
          const b = s.input[i];
          this._learn(b, said, b); // every byte, header included, is echoed back
          said = b; // teacher forcing: what it should have said is what it is told it said
        }
      }
    }
    this.rest();
  }

  /** The model interface used by loop.mjs: bytes in, the repeated payload out, one byte out per byte in. */
  asModel({ headLen = 3 } = {}) {
    const self = this;
    const model = async (input) => {
      const out = [];
      for (let i = 0; i < input.length; i++) {
        const { p } = self._step(input[i], self.lastSaid());
        let best = 0;
        for (let o = 1; o < 256; o++) if (p[o] > p[best]) best = o;
        self._say(best); // the feedback: one-hot of what it just said
        if (i >= headLen) out.push(best);
      }
      return Uint8Array.from(out);
    };
    model.snapshot = () => ({ win: self.win.slice(), wsaid: self.wsaid.slice(), wout: self.wout.slice(), said: self.said.slice() });
    model.restore = (snap) => {
      self.win.set(snap.win);
      self.wsaid.set(snap.wsaid);
      self.wout.set(snap.wout);
      self.said.set(snap.said);
    };
    return model;
  }
}
