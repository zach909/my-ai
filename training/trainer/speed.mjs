#!/usr/bin/env node
// How fast the trainer is: training examples per second and a full validation pass, on a fixed mix of tracks.
//   node training/trainer/speed.mjs [--size small] [--steps 30] [--workers N]
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Trainer } from './trainer.mjs';
import { loadUtil } from '../../benchmarks/mesh_vs_attention.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : f; };
const steps = +opt('steps', 30), size = opt('size', 'small'), batch = +opt('batch', 8), workers = opt('workers') === undefined ? undefined : +opt('workers');
const dir = mkdtempSync(join(tmpdir(), 'trainer-speed-'));
const util = await loadUtil();
const tr = new Trainer({ root: ROOT, dir, util, options: { size, batch, workers } });
try {
  await tr.ready?.();
  const pick = (id) => tr.tracks.find((t) => t.id === id);
  const mix = ['echo:text', 'echo:coding', 'arithmetic', 'text:books'].map(pick);
  const streams = new Map(), batches = [];
  for (let s = 0; s < steps; s++) batches.push(mix.flatMap((t) => tr.batchFor(t, streams, Math.ceil(batch / 4))).slice(0, batch));
  const n = batches.reduce((a, b) => a + b.length, 0);
  for (let i = 0; i < 3; i++) await tr.trainBatch(batches[i]);   // JIT warm-up
  let t0 = process.hrtime.bigint();
  for (const b of batches) await tr.trainBatch(b);
  const trainS = Number(process.hrtime.bigint() - t0) / 1e9;
  t0 = process.hrtime.bigint();
  await tr.measureAll();
  const evalS = Number(process.hrtime.bigint() - t0) / 1e9;
  console.log(JSON.stringify({ size, batch, workers: tr.workerCount ?? 1, trainExamplesPerSec: +(n / trainS).toFixed(1), msPerStep: +(1000 * trainS / steps).toFixed(1), fullValidationSeconds: +evalS.toFixed(2) }));
} finally { await tr.close?.(); rmSync(dir, { recursive: true, force: true }); }
