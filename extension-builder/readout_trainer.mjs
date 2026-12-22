#!/usr/bin/env node
/**
 * readout_trainer.mjs -- the readout trainer, in this repo's own code (Node built-ins only).
 *
 * extension-builder/pytorch_trainer.py trained the skill networks' readouts with torch.autograd + torch.optim.Adam.
 * It was removed (torch is third-party; AGENTS.md: no third-party code), and with it four self-improve targets
 * (build-physics-chemistry-network, train-coding-skills, build-main-network, build-self-knowledge-network) could not
 * train at all. This is the same model and the same line protocol, written out by hand:
 *
 *   model   "perdim" (default): out[j] = tanh(W[r][j] * in[j] + b[r][j])
 *           "dot":              out[j] = tanh(sum_k W[r][k] * in[k] + b[r][j])
 *   loss    sum over samples of mean over dims of (out - target)^2      (what pytorch_trainer.py minimised)
 *   step    Adam (beta1 0.9, beta2 0.999, eps 1e-8, torch's defaults), full batch, W and b start at zero (or initW/initB)
 *   stop    when every sample's loss is below `tolerance`, measured before the step, or after `epochs`
 *
 * Gradients are exact (derived by hand: d/dz of tanh is 1 - tanh^2), not estimated. Deterministic: same spec, same
 * result.
 *
 * Protocol (unchanged from pytorch_trainer.py, so callers only change the command): one JSON spec per line on stdin,
 * one JSON result per line on stdout, in order, until stdin closes.
 *   {"op":"train","dims":16,"numReadouts":3,"epochs":1000,"learningRate":0.05,"tolerance":0.001,
 *    "samples":[{"readout":0,"input":[...],"target":[...]}],"mode":"perdim","initW":[[...]],"initB":[[...]]}
 *   -> {"ok":true,"backend":"readout_trainer.mjs","epochsRun":842,"converged":true,"sampleLosses":[...],
 *       "sampleConverged":[...],"W":[[...]],"b":[[...]]}
 *   {"op":"eval", ...same fields..., "W":[[...]], "b":[[...]]}
 *   -> {"ok":true,"backend":"readout_trainer.mjs","sampleLosses":[...],"sampleConverged":[...],"accuracy":0.83}
 *
 * Usage: node extension-builder/readout_trainer.mjs   (or import { trainOne, evalOne })
 */

import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

export const BACKEND = 'readout_trainer.mjs'

function modeOf(spec) {
  const m = String(spec.mode ?? 'perdim')
  if (m !== 'perdim' && m !== 'dot') throw new Error(`unknown mode "${m}" -- expected "perdim" or "dot"`)
  return m
}

function initWeights(numReadouts, dims, spec) {
  if (spec.initW != null && spec.initB != null) {
    const okShape = (m) => Array.isArray(m) && m.length === numReadouts && m.every((row) => Array.isArray(row) && row.length === dims)
    if (!okShape(spec.initW) || !okShape(spec.initB)) {
      throw new Error(`initW/initB shape does not match numReadouts=${numReadouts}, dims=${dims}`)
    }
    return { W: spec.initW.map((r) => Float64Array.from(r, Number)), b: spec.initB.map((r) => Float64Array.from(r, Number)) }
  }
  return {
    W: Array.from({ length: numReadouts }, () => new Float64Array(dims)),
    b: Array.from({ length: numReadouts }, () => new Float64Array(dims)),
  }
}

/** Forward pass for one sample into `out`; the same function train and eval use, so eval scores the trained model. */
function forward(Wr, br, input, dims, mode, out) {
  if (mode === 'dot') {
    let s = 0
    for (let k = 0; k < dims; k++) s += Wr[k] * (input[k] ?? 0)
    for (let j = 0; j < dims; j++) out[j] = Math.tanh(s + br[j])
  } else {
    for (let j = 0; j < dims; j++) out[j] = Math.tanh(Wr[j] * (input[j] ?? 0) + br[j])
  }
}

function checkReadouts(samples, numReadouts) {
  for (const s of samples) {
    if (!Number.isInteger(s.readout) || s.readout < 0 || s.readout >= numReadouts) {
      throw new Error(`sample references readout ${s.readout} but there are only ${numReadouts} readouts`)
    }
  }
}

export function trainOne(spec) {
  const mode = modeOf(spec)
  const dims = Number.parseInt(spec.dims ?? 16, 10)
  const numReadouts = Number.parseInt(spec.numReadouts ?? 0, 10)
  const epochs = Number.parseInt(spec.epochs ?? 1000, 10)
  const lr = Number(spec.learningRate ?? 0.05)
  const tolerance = Number(spec.tolerance ?? 1e-3)
  const samples = Array.isArray(spec.samples) ? spec.samples : []
  if (numReadouts === 0 || samples.length === 0) {
    return { ok: true, backend: BACKEND, epochsRun: 0, converged: true, sampleLosses: [], sampleConverged: [], W: [], b: [] }
  }
  checkReadouts(samples, numReadouts)

  const { W, b } = initWeights(numReadouts, dims, spec)
  const zeros = () => Array.from({ length: numReadouts }, () => new Float64Array(dims))
  const gW = zeros(), gb = zeros(), mW = zeros(), vW = zeros(), mb = zeros(), vb = zeros()
  const beta1 = 0.9, beta2 = 0.999, eps = 1e-8
  const pred = new Float64Array(dims)
  const dz = new Float64Array(dims)
  let losses = samples.map(() => Infinity)
  let epochsRun = 0

  for (let epoch = 0; epoch < epochs; epoch++) {
    epochsRun = epoch + 1
    for (let r = 0; r < numReadouts; r++) { gW[r].fill(0); gb[r].fill(0) }
    losses = new Array(samples.length)
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i]
      const r = s.readout
      forward(W[r], b[r], s.input, dims, mode, pred)
      let sse = 0
      let dzSum = 0
      for (let j = 0; j < dims; j++) {
        const err = pred[j] - (s.target[j] ?? 0)
        sse += err * err
        // loss_i = mean_j err^2  ->  d loss_i / d pred_j = 2 err / dims;  d pred / d z = 1 - pred^2
        dz[j] = (2 * err / dims) * (1 - pred[j] * pred[j])
        dzSum += dz[j]
      }
      losses[i] = sse / dims
      if (mode === 'dot') {
        for (let k = 0; k < dims; k++) gW[r][k] += dzSum * (s.input[k] ?? 0)
      } else {
        for (let j = 0; j < dims; j++) gW[r][j] += dz[j] * (s.input[j] ?? 0)
      }
      for (let j = 0; j < dims; j++) gb[r][j] += dz[j]
    }
    if (losses.every((l) => l < tolerance)) break
    // Adam step on every parameter (torch.optim.Adam, default betas/eps, no weight decay).
    const c1 = 1 - Math.pow(beta1, epoch + 1)
    const c2 = 1 - Math.pow(beta2, epoch + 1)
    for (let r = 0; r < numReadouts; r++) {
      for (let j = 0; j < dims; j++) {
        mW[r][j] = beta1 * mW[r][j] + (1 - beta1) * gW[r][j]
        vW[r][j] = beta2 * vW[r][j] + (1 - beta2) * gW[r][j] * gW[r][j]
        W[r][j] -= lr * (mW[r][j] / c1) / (Math.sqrt(vW[r][j] / c2) + eps)
        mb[r][j] = beta1 * mb[r][j] + (1 - beta1) * gb[r][j]
        vb[r][j] = beta2 * vb[r][j] + (1 - beta2) * gb[r][j] * gb[r][j]
        b[r][j] -= lr * (mb[r][j] / c1) / (Math.sqrt(vb[r][j] / c2) + eps)
      }
    }
  }

  const sampleConverged = losses.map((l) => l < tolerance)
  return {
    ok: true,
    backend: BACKEND,
    epochsRun,
    converged: sampleConverged.every(Boolean),
    sampleLosses: losses,
    sampleConverged,
    W: W.map((r) => Array.from(r)),
    b: b.map((r) => Array.from(r)),
  }
}

export function evalOne(spec) {
  const mode = modeOf(spec)
  const dims = Number.parseInt(spec.dims ?? 16, 10)
  const tolerance = Number(spec.tolerance ?? 1e-3)
  const samples = Array.isArray(spec.samples) ? spec.samples : []
  if (spec.W == null || spec.b == null) return { ok: false, error: 'eval requires W and b (a previously trained weight set)' }
  if (samples.length === 0) return { ok: true, backend: BACKEND, sampleLosses: [], sampleConverged: [], accuracy: 1.0 }
  checkReadouts(samples, spec.W.length)
  const pred = new Float64Array(dims)
  const sampleLosses = samples.map((s) => {
    forward(spec.W[s.readout], spec.b[s.readout], s.input, dims, mode, pred)
    let sse = 0
    for (let j = 0; j < dims; j++) { const e = pred[j] - (s.target[j] ?? 0); sse += e * e }
    return sse / dims
  })
  const sampleConverged = sampleLosses.map((l) => l < tolerance)
  return { ok: true, backend: BACKEND, sampleLosses, sampleConverged, accuracy: sampleConverged.filter(Boolean).length / sampleConverged.length }
}

export function handle(spec) {
  const op = spec?.op ?? 'train'
  try {
    if (op === 'train') return trainOne(spec)
    if (op === 'eval') return evalOne(spec)
    return { ok: false, error: `unknown op "${op}" (expected "train" or "eval")` }
  } catch (e) {
    return { ok: false, error: `${op} failed: ${e?.message ?? e}` }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
  rl.on('line', (line) => {
    const text = line.trim()
    if (!text) return
    let spec
    try { spec = JSON.parse(text) } catch (e) {
      process.stdout.write(JSON.stringify({ ok: false, error: `invalid JSON on stdin: ${e.message}` }) + '\n')
      return
    }
    process.stdout.write(JSON.stringify(handle(spec)) + '\n')
  })
}
