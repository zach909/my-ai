// node --test benchmarks/elastic_grad.test.mjs        (needs a built backend: ELASTIC_DIST=<dist dir>, default ./dist)
// Checks models && skills/core/elastic-grad.ts, the exact forward/backward over ElasticCoreBlock's live parameters:
//   1. its forward equals the real ElasticCoreBlock.forward over a carried-state sequence
//   2. its gradients equal central finite differences for every parameter group and for the input
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mulberry32, normal } from './lib/tiny-lm.mjs';

const dist = resolve(process.env.ELASTIC_DIST || 'dist');
const core = await import(pathToFileURL(join(dist, 'models && skills', 'core', 'onebrain.js')).href);
const grad = await import(pathToFileURL(join(dist, 'models && skills', 'core', 'elastic-grad.js')).href);

const N = 4, SD = 4, D = 6, T = 5;
const mk = () => new core.ElasticCoreBlock({ neuronCount: N, stateDim: SD, inputDim: D, outputDim: D, maxTicks: 2, convergenceThreshold: 0, seed: 7 });
const rng = mulberry32(3);
const H = Float64Array.from({ length: T * D }, () => normal(rng) * 0.8);
const R = Float64Array.from({ length: T * D }, () => normal(rng));

test('forward equals the real ElasticCoreBlock over a carried-state sequence', () => {
  const block = mk(), g = new grad.ElasticSeqGrad(block);
  const out = g.forward(H, T);
  const vale = new Map(); for (let n = 0; n < N; n++) vale.set(n, n === 1 ? 0.9 : 0.1);
  const real = mk(); let maxDiff = 0;
  for (let t = 0; t < T; t++) {
    const o = real.forward(Float32Array.from(H.subarray(t * D, (t + 1) * D)), { vale, drivenNeurons: new Set([0]) }).output;
    for (let i = 0; i < D; i++) maxDiff = Math.max(maxDiff, Math.abs(o[i] - out[t * D + i]));
  }
  assert.ok(maxDiff < 1e-5, 'max abs diff ' + maxDiff);
});

test('gradients equal central finite differences (every group, plus the input)', () => {
  const block = mk(), g = new grad.ElasticSeqGrad(block);
  const loss = () => { const o = g.forward(H, T); let s = 0; for (let i = 0; i < o.length; i++) s += o[i] * R[i]; return s; };
  g.forward(H, T);
  const { grads, dHin } = g.backward(R, T);
  const p = block.getParameters();
  const eps = 1e-3; let worst = 0, checked = 0;
  for (const k of ['weights', 'biases', 'inputProjection', 'outputProjection']) {
    const arr = p[k];
    for (let i = 0; i < arr.length; i += (k === 'weights' ? 7 : 1)) {
      if (k === 'weights' && Math.floor(i / (SD * SD)) % N === Math.floor(i / (N * SD * SD))) continue;   // self-connections are never used
      const o = arr[i];
      // float32 parameters: use an eps that is exactly representable after the round trip
      arr[i] = o + eps; const hi = loss(); const a = arr[i] - o;
      arr[i] = o - eps; const lo = loss(); const b = o - arr[i];
      arr[i] = o;
      const fd = (hi - lo) / (a + b), an = grads[k][i];
      const err = Math.abs(fd - an) / Math.max(1e-3, Math.abs(fd), Math.abs(an));
      worst = Math.max(worst, err); checked++;
    }
  }
  assert.ok(checked > 80);
  assert.ok(worst < 2e-3, 'worst relative error ' + worst + ' over ' + checked + ' entries');
  let worstH = 0;
  for (let i = 0; i < H.length; i++) {
    const o = H[i];
    H[i] = o + 1e-6; const hi = loss(); H[i] = o - 1e-6; const lo = loss(); H[i] = o;
    const fd = (hi - lo) / 2e-6; worstH = Math.max(worstH, Math.abs(fd - dHin[i]) / Math.max(1e-3, Math.abs(fd), Math.abs(dHin[i])));
  }
  assert.ok(worstH < 1e-4, 'input gradient worst relative error ' + worstH);
});
