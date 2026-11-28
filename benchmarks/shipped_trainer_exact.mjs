// Does the SHIPPED trainer learn when it is given real gradients? (models && skills/trainer.ts, flag exactGradients)
//
//   node benchmarks/shipped_trainer_exact.mjs [--chars 6000] [--epochs 2] [--test-chars 3000] [--seeds 1,2,3,4,5] [--dist dist] [--out DIR]
//
// Per seed (Math.random seeded: the trainer draws its head initialisation from it), same train text and the same held-out
// text for every arm:
//   unigram        add-one unigram fitted on the training text
//   shipped-head   useElasticCore with the hand-set update (the shipped default)
//   exact-head     useElasticCore + exactGradients: the elastic head, scored on its own
//   ngram          predict() with predictMode 'ngram' (the shipped default)
//   blend          predict() with predictMode 'blend' (n-gram + trained head)
//   elastic        predict() with predictMode 'elastic'
//   blend-unigram  CONTROL: (1 - w) * n-gram + w * unigram, same weight w as blend (any smooth distribution fixes the n-gram's
//                  zero-probability cases, so this is what 'blend' has to beat to show the trained head adds something)
// Also reported: how many mesh parameters changed (the shipped path changes none of the mesh weights).
// Nats per character on the held-out text; lower is better. Node built-ins only.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { loadData } from './mesh_vs_attention.mjs';
import { mulberry32 } from './lib/tiny-lm.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : f; };
const dist = resolve(ROOT, opt('dist', 'dist'));
const NCH = +opt('chars', 6000), EPOCHS = +opt('epochs', 2), NTEST = +opt('test-chars', 3000);
const LR = +opt('lr', 0.01), WIN = +opt('window', 32);
const seeds = opt('seeds', '1,2,3,4,5').split(',').map(Number);
const outDir = resolve(ROOT, opt('out', 'benchmarks/results/shipped_trainer'));
const trainerJs = join(dist, 'models && skills', 'trainer.js');
if (!existsSync(trainerJs)) throw new Error('build first (node scripts/build-backend.mjs) or pass --dist');
const { NeuroclawTrainer } = await import(pathToFileURL(trainerJs).href);
const { ElasticCoreBlock } = await import(pathToFileURL(join(dist, 'models && skills', 'core', 'onebrain.js')).href);

const data = loadData();
const ascii = (u8, n) => { let s = ''; for (let i = 0; i < u8.length && s.length < n; i++) { const b = u8[i]; if (b === 10 || (b >= 32 && b < 127)) s += String.fromCharCode(b); } return s; };
const trainText = ascii(data.train.subarray(200000), NCH), testText = ascii(data.test, NTEST);
const chars = [...new Set(trainText + testText)].sort();
const charToId = new Map(chars.map((c, i) => [c, i + 4])), idToChar = new Map(chars.map((c, i) => [i + 4, c]));
const V = chars.length + 4;
const base = { contextWindow: 8, learningRate: 0.08, epochs: EPOCHS, ngramOrder: 4, hiddenDim: 48, useElasticCore: true, elasticNeurons: 16, elasticStateDim: 16 };
const ctx = base.contextWindow;

const scoreHead = (tr) => {   // elastic head scored on its own (probabilities from predictElastic, floored)
  let sum = 0, n = 0;
  for (let i = ctx; i < testText.length - 1; i++) {
    const p = tr.predictElastic(testText.slice(Math.max(0, i - 64), i));
    sum += -Math.log(Math.max(1e-10, p[charToId.get(testText[i])])); n++;
  }
  return sum / n;
};
const scorePredict = (tr, fn = (c) => tr.predict(c)) => {
  let sum = 0, n = 0;
  for (let i = ctx; i < testText.length - 1; i++) {
    const p = fn(testText.slice(Math.max(0, i - 64), i)); let tot = 0; for (let v = 4; v < V; v++) tot += p[v];
    const q = tot > 0 ? p[charToId.get(testText[i])] / tot : 1 / (V - 4);
    sum += -Math.log(Math.max(1e-6, q)); n++;
  }
  return sum / n;
};
const changed = (tr) => {
  const ref = new ElasticCoreBlock({ neuronCount: base.elasticNeurons, stateDim: base.elasticStateDim, inputDim: base.hiddenDim, outputDim: base.hiddenDim, maxTicks: 2, convergenceThreshold: 0, seed: 1337 });
  const a = tr.getElasticCore().getParameters(), b = ref.getParameters(), r = {};
  for (const k of ['weights', 'biases', 'inputProjection', 'outputProjection']) { let l1 = 0, c = 0, bs = 0; for (let i = 0; i < a[k].length; i++) { const d = Math.abs(a[k][i] - b[k][i]); l1 += d; bs += Math.abs(b[k][i]); if (d > 0) c++; } r[k] = { count: a[k].length, changedEntries: c, relativeChangeL1: +(l1 / Math.max(1e-30, bs)).toFixed(4) }; }
  return r;
};

const cnt = new Float64Array(V).fill(1); for (const ch of trainText) cnt[charToId.get(ch)]++;
const tot = cnt.reduce((x, y) => x + y, 0);
let uni = 0, un = 0; for (let i = ctx; i < testText.length - 1; i++) { uni += -Math.log(cnt[charToId.get(testText[i])] / tot); un++; }

const runs = [];
for (const seed of seeds) {
  const row = { seed, unigram: uni / un };
  for (const arm of ['shipped', 'exact']) {
    Math.random = mulberry32(seed * 2654435761 + 11);
    const tr = new NeuroclawTrainer(V, charToId, idToChar, { ...base, exactGradients: arm === 'exact', exactLearningRate: LR, elasticWindow: WIN, predictMode: 'ngram' });
    const t0 = Date.now(); await tr.train(trainText); const secs = (Date.now() - t0) / 1000;
    row[arm + 'Head'] = scoreHead(tr); row[arm + 'TrainSeconds'] = secs; row[arm + 'Params'] = changed(tr); row[arm + 'TrainLoss'] = tr.getTrainingLoss();
    if (arm === 'exact') {
      tr.config.predictMode = 'ngram'; row.ngram = scorePredict(tr);
      tr.config.predictMode = 'blend'; row.blend = scorePredict(tr);
      tr.config.predictMode = 'elastic'; row.elastic = scorePredict(tr);
      tr.config.predictMode = 'ngram';
      const w = tr.config.elasticBlend, uniP = Float32Array.from({ length: V }, (_, v) => (v >= 4 ? cnt[v] / tot : 0));
      row.blendUnigram = scorePredict(tr, (c) => { const q = tr.predict(c); for (let v = 0; v < V; v++) q[v] = (1 - w) * q[v] + w * uniP[v]; return q; });
    }
  }
  console.log(JSON.stringify({ seed, unigram: +row.unigram.toFixed(4), shippedHead: +row.shippedHead.toFixed(4), exactHead: +row.exactHead.toFixed(4), ngram: +row.ngram.toFixed(4), blend: +row.blend.toFixed(4), blendUnigram: +row.blendUnigram.toFixed(4), elastic: +row.elastic.toFixed(4), exactSeconds: +row.exactTrainSeconds.toFixed(1) }));
  runs.push(row);
}
const out = {
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(),
  dirty: execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).trim().length > 0,
  node: process.version, config: { ...base, exactLearningRate: LR, elasticWindow: WIN, elasticBlend: 0.5 }, trainChars: trainText.length, testChars: testText.length, scoredPositions: un, seeds, runs,
};
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'exact_' + out.commit.slice(0, 10) + '.json'), JSON.stringify(out, null, 1));
