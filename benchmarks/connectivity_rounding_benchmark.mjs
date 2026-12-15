#!/usr/bin/env node
/**
 * Does connectivity-aware rounding beat plain rounding? (owner, 2026-12-14: "when a neuron has few neurons it rounds up,
 * so a neuron with lots rounds down")
 *
 * Takes a REAL trained model (the trainer's mesh language model checkpoint, default the cloud-large run in project files)
 * and quantizes every weight matrix to N bits five ways:
 *
 *   nearest              plain rounding to the nearest level (what the quantizer does today)
 *   connectivity         the owner's rule: below-median-degree neurons ceil |w|, above-median floor |w|
 *   connectivity-graded  the same push, scaled smoothly by how far the neuron is from the median
 *   reverse              control: few-connection neurons round down, many round up
 *   random               control: same amount of up/down rounding, direction random per neuron (--seeds, default 3)
 *   shuffled             control: the graded pushes dealt to random neurons (--seeds)
 *
 * each at three push sizes (--amounts 0.5,0.25,0.1 grid levels: 0.5 = full ceil/floor, 0.1 = only near-ties move)
 *
 * and scores each on HELD-OUT data the model never trained on: the sealed test split of the three text tracks
 * (nats/byte, lower is better) and arithmetic exact-answer accuracy. Biases and layer norms stay full precision.
 *
 * Which neuron "owns" each weight:
 *   mlp.w1 / mlp.w2   the hidden neuron (its incoming / outgoing live connections)
 *   mesh.w            the target neuron of the 12-neuron mesh (degree = live neuron-to-neuron links, in + out)
 *   mesh.in / mesh.out the mesh state unit
 *   emb / pos         the byte / position row
 *
 * Run: node benchmarks/connectivity_rounding_benchmark.mjs [--model path/model.json] [--windows 24] [--bits 8,6,5,4,3]
 *      [--arith 120] [--json out.json]
 * Needs the backend build for two helpers (built on first use, like the trainer).
 */
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { writeFileSync, existsSync } from 'node:fs';
import { loadUtil } from './mesh_vs_attention.mjs';
import { MeshModel } from '../training/trainer/model.mjs';
import { builtinTextTracks, BUILTIN_TASK_TRACKS, taskExamples } from '../training/trainer/tracks.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CR = await import(pathToFileURL(resolve(ROOT, 'models && skills/core/connectivity-rounding.ts')).href);

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; };
const MODEL = arg('model', '/mnt/project-files/trainer/cloud-large/model.json');
const WINDOWS = Number(arg('windows', 24));
const BITS = String(arg('bits', '8,6,5,4,3')).split(',').map(Number);
const ARITH = Number(arg('arith', 120));
const JSON_OUT = arg('json', '');
const RANDOM_SEEDS = Array.from({ length: Number(arg('seeds', 3)) }, (_, i) => i + 1);
const AMOUNTS = String(arg('amounts', '0.5,0.25,0.1')).split(',').map(Number);

if (!existsSync(MODEL)) { console.error(`no checkpoint at ${MODEL} (pass --model)`); process.exit(1); }
const util = await loadUtil();
const model = MeshModel.load(MODEL, util);
const { d, hidden, T } = model.cfg; const { N, SD } = model.cfg.mesh;
const P = Object.fromEntries(model.m.params.map((p) => [p.name, p]));
const original = Object.fromEntries(model.m.params.map((p) => [p.name, Float64Array.from(p.w)]));

// Weight matrices and the neuron that owns each weight (W[i * dout + o]).
const MATS = [
  { name: 'mlp.w1', din: d, dout: hidden, side: 'in' },
  { name: 'mlp.w2', din: hidden, dout: d, side: 'out' },
  { name: 'mesh.in', din: d, dout: SD, side: 'in' },
  { name: 'mesh.out', din: P['mesh.out'].n / d, dout: d, side: 'out' },
  { name: 'emb', din: 256, dout: d, side: 'out' },
  { name: 'pos', din: T, dout: d, side: 'out' },
].filter((m) => P[m.name]);

function apply(bits, mode, seed, amount = 0.5) {
  for (const [name, w] of Object.entries(original)) P[name].w.set(w);
  if (bits === 0) return;
  const opts = { mode, seed, amount };
  for (const m of MATS) CR.roundDenseByConnectivity(original[m.name], m.din, m.dout, bits, { ...opts, side: m.side }, P[m.name].w);
  if (P['mesh.w']) CR.roundMeshByConnectivity(original['mesh.w'], N, SD, bits, opts, P['mesh.w'].w);
}

// Held-out data, drawn once.
const textTracks = builtinTextTracks(ROOT).map((t) => {
  const bytes = t.splits().test, n = Math.min(WINDOWS, Math.floor((bytes.length - 1) / T));
  return { id: t.id, bytes, n };
}).filter((t) => t.n > 0);
const arithTrack = BUILTIN_TASK_TRACKS.find((t) => t.id === 'arithmetic');
const arithEx = ARITH > 0 && arithTrack ? taskExamples(arithTrack, 0, 'test', ARITH, (a, b) => model.fits(a, b)) : [];

function score() {
  const out = {};
  let sum = 0, n = 0;
  for (const t of textTracks) {
    let s = 0;
    for (let w = 0; w < t.n; w++) s += model.windowLoss(t.bytes.subarray(w * T, w * T + T + 1));
    out[t.id] = s / (t.n * T); sum += s; n += t.n * T;
  }
  out.text = sum / n;
  if (arithEx.length) { let ok = 0; for (const e of arithEx) ok += (e.judge ? e.judge(model.generate(e.input, e.maxLen)) : model.exact(e.input, e.target)) ? 1 : 0; out.arithmetic = ok / arithEx.length; }
  return out;
}

const started = Date.now();
apply(0); const base = score();
console.log(`model ${MODEL} (step ${model.step}), ${textTracks.map((t) => `${t.id} ${t.n}x${T}B`).join(', ')}, arithmetic ${arithEx.length}`);
console.log(`full precision: text ${base.text.toFixed(4)} nats/byte, arithmetic ${base.arithmetic !== undefined ? (100 * base.arithmetic).toFixed(1) + '%' : '-'}`);

const MODES = String(arg('modes', 'nearest,connectivity,connectivity-graded,reverse,random,shuffled')).split(',');
const rows = [];
for (const bits of BITS) {
  for (const mode of MODES) for (const amount of (mode === 'nearest' ? [0] : AMOUNTS)) {
    const seeds = mode === 'random' || mode === 'shuffled' ? RANDOM_SEEDS : [1];
    const runs = seeds.map((seed) => { apply(bits, mode, seed, amount); return score(); });
    const mean = (k) => runs.reduce((a, r) => a + r[k], 0) / runs.length;
    const sd = runs.length > 1 ? Math.sqrt(runs.reduce((a, r) => a + (r.text - mean('text')) ** 2, 0) / (runs.length - 1)) : 0;
    const row = { bits, mode, amount, text: mean('text'), textSd: sd, textMin: Math.min(...runs.map((r) => r.text)), arithmetic: arithEx.length ? mean('arithmetic') : null,
      byTrack: Object.fromEntries(textTracks.map((t) => [t.id, mean(t.id)])), seeds: seeds.length };
    rows.push(row);
    const near = rows.find((r) => r.bits === bits && r.mode === 'nearest');
    const delta = mode === 'nearest' ? '' : `  (${row.text - near.text >= 0 ? '+' : ''}${(row.text - near.text).toFixed(4)} vs nearest)`;
    console.log(`${bits}-bit ${(mode + (amount ? ' ' + amount : '')).padEnd(24)} text ${row.text.toFixed(4)}${delta}${runs.length > 1 ? `  sd ${sd.toFixed(4)} best ${row.textMin.toFixed(4)}` : ''}  arithmetic ${row.arithmetic !== null ? (100 * row.arithmetic).toFixed(1) + '%' : '-'}`);
  }
}
apply(0);
console.log(`done in ${((Date.now() - started) / 1000).toFixed(0)} s`);
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ model: MODEL, step: model.step, windows: WINDOWS, base, rows }, null, 2));
