// Does the SHIPPED trainer ("models && skills/trainer.ts", useElasticCore: true) update the elastic mesh's mixing weights?
//
//   node benchmarks/shipped_trainer_elastic.mjs [--chars 6000] [--epochs 2] [--test-chars 3000] [--dist dist]
//
// Method: ElasticCoreBlock is deterministic in its seed. The trainer builds its block with seed 1337, so a second block
// built with the same config is the exact initial state. After NeuroclawTrainer.train() the trainer's live block is
// compared with that reference, parameter group by parameter group. Then the trained pipeline (embeddings -> block ->
// output weights) is scored on held-out text and compared with the unigram baseline. Node built-ins only; the repo's own
// compiled trainer.js / onebrain.js are the code under test (nothing is modified).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { loadData } from './mesh_vs_attention.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : f; };
const dist = resolve(ROOT, opt('dist', 'dist'));
const NCH = +opt('chars', 6000), EPOCHS = +opt('epochs', 2), NTEST = +opt('test-chars', 3000);

const trainerJs = join(dist, 'models && skills', 'trainer.js');
if (!existsSync(trainerJs)) throw new Error('build first: node benchmarks/mesh_vs_attention.mjs --selfcheck builds dist/ (or node scripts/build-backend.mjs)');
const { NeuroclawTrainer } = await import(pathToFileURL(trainerJs).href);
const { ElasticCoreBlock } = await import(pathToFileURL(join(dist, 'models && skills', 'core', 'onebrain.js')).href);

// ASCII-only text so the trainer's char vocabulary and the byte data coincide
const data = loadData();
const ascii = (u8, n) => { let s = ''; for (let i = 0; i < u8.length && s.length < n; i++) { const b = u8[i]; if (b === 10 || (b >= 32 && b < 127)) s += String.fromCharCode(b); } return s; };
const trainText = ascii(data.train.subarray(200000), NCH), testText = ascii(data.test, NTEST);
const chars = [...new Set(trainText + testText)].sort();
const charToId = new Map(chars.map((c, i) => [c, i + 4])), idToChar = new Map(chars.map((c, i) => [i + 4, c]));
const vocab = chars.length + 4;
const cfg = { contextWindow: 8, learningRate: 0.08, epochs: EPOCHS, ngramOrder: 4, hiddenDim: 48, useElasticCore: true, elasticNeurons: 16, elasticStateDim: 16 };

const tr = new NeuroclawTrainer(vocab, charToId, idToChar, cfg);
const t0 = Date.now();
await tr.train(trainText);
const trainSeconds = (Date.now() - t0) / 1000;
const core = tr.getElasticCore();

// exact initial state: same config and seed as trainer.ts (maxTicks 2, convergenceThreshold 0, seed 1337)
const ref = new ElasticCoreBlock({ neuronCount: cfg.elasticNeurons, stateDim: cfg.elasticStateDim, inputDim: cfg.hiddenDim, outputDim: cfg.hiddenDim, maxTicks: 2, convergenceThreshold: 0, seed: 1337 });
const a = core.getParameters(), b = ref.getParameters();
const groups = {};
for (const k of ['weights', 'biases', 'inputProjection', 'outputProjection']) {
  let l1 = 0, changed = 0, base = 0;
  for (let i = 0; i < a[k].length; i++) { const d = Math.abs(a[k][i] - b[k][i]); l1 += d; base += Math.abs(b[k][i]); if (d > 0) changed++; }
  groups[k] = { count: a[k].length, changedEntries: changed, relativeChangeL1: l1 / Math.max(1e-30, base) };
}

// held-out score of the trained pipeline, the same forward pass trainer.ts uses while training
const W = tr.weights, ctx = cfg.contextWindow, dim = cfg.hiddenDim;
const vale = new Map(); for (let n = 0; n < cfg.elasticNeurons; n++) vale.set(n, n === 1 ? 0.9 : 0.1);
const logp = (text) => {
  let sum = 0, n = 0;
  for (let i = ctx; i < text.length - 1; i++) {
    const hin = new Float32Array(dim);
    for (let c = 0; c < ctx; c++) { const emb = W.embeddings.get(charToId.get(text[i - ctx + c]) ?? 3); if (emb) for (let d = 0; d < dim; d++) hin[d] += emb[d] / ctx; }
    const h = core.forward(hin, { vale, drivenNeurons: new Set([0]) }).output;
    let mx = -Infinity; const lg = new Float64Array(vocab);
    for (let v = 0; v < vocab; v++) { let s = W.biases[v]; const ow = W.outputWeights[v]; for (let d = 0; d < dim; d++) s += h[d] * ow[d]; lg[v] = s; if (s > mx) mx = s; }
    let z = 0; for (let v = 0; v < vocab; v++) z += Math.exp(lg[v] - mx);
    sum += -(lg[charToId.get(text[i]) ?? 3] - mx - Math.log(z)); n++;
  }
  return { nats: sum / n, n };
};
const heldElastic = logp(testText), trainElastic = logp(trainText.slice(0, NTEST));
// unigram baseline (fit on the training text, add-one) on the same target positions
const cnt = new Float64Array(vocab).fill(1); for (const ch of trainText) cnt[charToId.get(ch)]++;
const tot = cnt.reduce((x, y) => x + y, 0);
let uni = 0, un = 0; for (let i = ctx; i < testText.length - 1; i++) { const id = charToId.get(testText[i]); uni += -Math.log(cnt[id] / tot); un++; }
const out = {
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(),
  config: cfg, trainChars: trainText.length, testChars: testText.length, trainSeconds,
  parameterGroups: groups,
  heldOutNatsPerChar: { shippedElasticPath: heldElastic.nats, unigram: uni / un, trainSliceReplay: trainElastic.nats },
  trainerReportedTrainingLoss: tr.getTrainingLoss(), samplesProcessed: tr.getSamplesProcessed(),
};
console.log(JSON.stringify(out, null, 1));
const dir = join(ROOT, 'benchmarks', 'results', 'shipped_trainer'); mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, out.commit.slice(0, 10) + '.json'), JSON.stringify(out, null, 1));
