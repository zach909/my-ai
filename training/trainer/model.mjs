// The model the trainer trains: the elastic mesh language model, byte level (no tokenizer), with exact gradients.
//
// It is the same mesh as the benchmark harness (benchmarks/lib/tiny-lm.mjs, the `mix: 'mesh'` model whose gradients are
// checked against finite differences), so a number the trainer reports means the same thing as a number in
// benchmarks/REPORT.md. This file only adds what a trainer needs on top: examples packed as "question SEP answer END",
// an answer-only loss, greedy answers, checkpoints on disk and in-memory snapshots for rollback.
//
// Node built-ins only. The two helper functions it needs from the app (stableSoftmax, crossEntropyLoss, gradClipScale)
// come from the built backend, exactly as in the harness (benchmarks/mesh_vs_attention.mjs loadUtil()).
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import { createLM, seqLoss, applyStep, mulberry32, countParams } from '../../benchmarks/lib/tiny-lm.mjs';

export const SEP = 0x1e;   // between the question and the answer
export const END = 0x1f;   // after the answer: the model has to learn to stop
export const PAD = 0x00;

/** Sizes. `small` runs anywhere in minutes; `large` is for the PC (about 9x the work per step). */
export const PRESETS = {
  tiny: { d: 16, T: 64, hidden: 32, heads: 4, mesh: { N: 4, SD: 4, K: 2 } },           // tests only
  small: { d: 32, T: 96, hidden: 128, heads: 4, mesh: { N: 8, SD: 8, K: 2 } },
  large: { d: 64, T: 128, hidden: 256, heads: 4, mesh: { N: 12, SD: 12, K: 2 } },
  xl: { d: 96, T: 96, hidden: 384, heads: 4, mesh: { N: 16, SD: 16, K: 2 } },           // a bigger mesh for short-answer skills (music)
};

/** The mesh as the app's trainer runs it (static vale, input flag, neuron 0 driven) with the routing and QIL proxies on.
 *  The vale ledger is off because its running state is not a parameter and could not be checkpointed faithfully. */
const MESH_FEATURES = { vale: 'static', flag: true, density: 1.0, moe: true, qil: true };

export function makeConfig(preset = 'small') {
  const p = PRESETS[preset];
  if (!p) throw new Error(`unknown model size "${preset}" (have: ${Object.keys(PRESETS).join(', ')})`);
  return { V: 256, d: p.d, T: p.T, hidden: p.hidden, heads: p.heads, mix: 'mesh', mesh: { ...MESH_FEATURES, ...p.mesh } };
}

export class MeshModel {
  constructor(cfg, seed, util) {
    this.cfg = cfg; this.seed = seed; this.util = util;
    this.m = createLM(cfg, seed, util);
    this.T = this.m.cfg.T;
    this.step = 0;
    this.m.argmaxOut = new Int32Array(this.T);
    this.toks = new Uint8Array(this.T); this.tgts = new Uint8Array(this.T); this.wts = new Float64Array(this.T);
  }

  params() { return countParams(this.m).effective; }

  /**
   * Pack an example: question SEP answer END, from position 0. Only its own length is run (`this.len`), so a short example
   * costs a few positions, not a whole window. Returns false when it does not fit. `inputWeight` scores the question too.
   */
  packExample(input, target, inputWeight = 0) {
    const L = input.length + target.length + 2;
    if (L > this.T + 1) return false;
    const n = L - 1, a = input.length;
    for (let t = 0; t < n; t++) {
      this.toks[t] = t < a ? input[t] : t === a ? SEP : target[t - a - 1];
      const nx = t + 1;
      this.tgts[t] = nx < a ? input[nx] : nx === a ? SEP : nx <= a + target.length ? target[nx - a - 1] : END;
      this.wts[t] = t >= a ? 1 : inputWeight;
    }
    for (let t = n; t < this.T; t++) this.wts[t] = 0;
    this.ansFrom = a; this.len = n;
    return true;
  }

  /** Pack T+1 bytes of plain text (every position scored). */
  packText(bytes) {
    for (let t = 0; t < this.T; t++) { this.toks[t] = bytes[t]; this.tgts[t] = bytes[t + 1]; }
    this.wts.fill(1); this.len = this.T;
  }

  fits(input, target) { return input.length + target.length + 2 <= this.T + 1; }

  /** Bytes a batch scores (its gradient is averaged over these). Items that do not fit are left out. */
  scored(items, inputWeight = 0) {
    let n = 0;
    for (const it of items) {
      if (it.text) n += this.T;
      else if (this.fits(it.input, it.target)) n += it.target.length + 1 + inputWeight * it.input.length;
    }
    return n;
  }

  /** Add the gradient of `items` (scaled by gs) into the parameters' .g. Returns the summed loss. */
  accumulate(items, gs, inputWeight = 0) {
    let loss = 0;
    for (const it of items) {
      if (it.text) this.packText(it.text);
      else if (!this.packExample(it.input, it.target, inputWeight)) continue;
      loss += seqLoss(this.m, this.toks, this.tgts, gs, false, this.wts, this.len);
    }
    return loss;
  }

  /** One AdamW step with whatever gradient has been accumulated. */
  step_(lr) { applyStep(this.m, lr, this.step++); }

  /** One optimiser step over a batch on this thread. Each item is { input, target } or { text } (T+1 bytes). Mean loss per scored byte. */
  trainBatch(items, lr, inputWeight = 0) {
    const scored = this.scored(items, inputWeight);
    if (!scored) return NaN;
    const loss = this.accumulate(items, 1 / scored, inputWeight);
    this.step_(lr);
    return loss / scored;
  }

  /** Move every weight array into shared memory, so worker threads read the same weights with no copying. */
  shareWeights() {
    for (const p of this.m.params) {
      if (p.w.buffer instanceof SharedArrayBuffer) continue;
      const w = new Float64Array(new SharedArrayBuffer(p.n * 8)); w.set(p.w); p.w = w;
    }
    return this.m.params.map((p) => p.w.buffer);
  }
  /** Worker side: read the weights from the main thread's shared buffers. */
  useSharedWeights(buffers) { this.m.params.forEach((p, i) => { p.w = new Float64Array(buffers[i]); }); }

  /** Summed loss (nats) of one window of T+1 bytes of text. */
  windowLoss(win) {
    this.packText(win);
    return seqLoss(this.m, this.toks, this.tgts, 0, false, this.wts, this.T);
  }

  /**
   * Is the greedy answer exactly `target` (and does the model stop after it)? One forward pass: with the right prefix fed in,
   * greedy decoding reproduces the target exactly when the most likely byte is right at every answer position.
   */
  exact(input, target) {
    if (!this.packExample(input, target)) return false;
    seqLoss(this.m, this.toks, this.tgts, 0, false, this.wts, this.len);
    for (let t = this.ansFrom; t < this.len; t++) if (this.m.argmaxOut[t] !== this.tgts[t]) return false;
    return true;
  }

  /** Answer-only loss for one example (nats per answer byte), for tracks scored by loss. */
  answerLoss(input, target) {
    if (!this.packExample(input, target)) return NaN;
    return seqLoss(this.m, this.toks, this.tgts, 0, false, this.wts, this.len) / (target.length + 1);
  }

  /** Greedy answer, byte by byte, until END or `maxLen` bytes. */
  generate(input, maxLen = 32) {
    const T = this.T, out = [];
    for (let k = 0; k < maxLen; k++) {
      const n = input.length + 1 + out.length;
      if (n > T) break;
      this.toks.set(input, 0); this.toks[input.length] = SEP; this.toks.set(out, input.length + 1);
      this.wts.fill(0); this.wts[n - 1] = 1; this.tgts.fill(0);   // only the last position needs its prediction
      seqLoss(this.m, this.toks, this.tgts, 0, false, this.wts, n);
      const b = this.m.argmaxOut[n - 1];
      if (b === END) break;
      out.push(b);
    }
    return Uint8Array.from(out);
  }

  /** In-memory copy of everything a rollback has to restore (weights, Adam moments, step). */
  snapshot() {
    return { step: this.step, p: this.m.params.map((p) => [Float64Array.from(p.w), Float64Array.from(p.m), Float64Array.from(p.v)]) };
  }
  restore(s) {
    this.step = s.step;
    this.m.params.forEach((p, i) => { p.w.set(s.p[i][0]); p.m.set(s.p[i][1]); p.v.set(s.p[i][2]); p.g.fill(0); });
  }

  /** Write a checkpoint atomically (write then rename), so a crash never leaves half a model. */
  save(file) {
    const enc = (a) => Buffer.from(Float32Array.from(a).buffer).toString('base64');
    const body = { format: 'neuroclaw-trainer-mesh', version: 1, cfg: this.cfg, seed: this.seed, step: this.step,
      params: Object.fromEntries(this.m.params.map((p) => [p.name, { w: enc(p.w), m: enc(p.m), v: enc(p.v) }])) };
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file + '.tmp', JSON.stringify(body)); renameSync(file + '.tmp', file);
  }
  static load(file, util) {
    const body = JSON.parse(readFileSync(file, 'utf8'));
    if (body.format !== 'neuroclaw-trainer-mesh') throw new Error(`${file} is not a trainer checkpoint`);
    const mm = new MeshModel(body.cfg, body.seed, util);
    const dec = (s) => new Float32Array(new Uint8Array(Buffer.from(s, 'base64')).buffer);
    for (const p of mm.m.params) {
      const e = body.params[p.name]; if (!e) throw new Error(`checkpoint has no ${p.name}`);
      p.w.set(dec(e.w)); p.m.set(dec(e.m)); p.v.set(dec(e.v));
    }
    mm.step = body.step;
    return mm;
  }
}

export { mulberry32 };
