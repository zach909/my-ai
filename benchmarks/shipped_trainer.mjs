// The SHIPPED trainer path: NeuroclawTrainer (models && skills/trainer.ts) with useElasticCore, driven unmodified, scored on the
// same held-out test split as the differentiable rewrite. Nothing in the trainer is changed; this file only builds the byte
// vocabulary it needs, seeds Math.random for it, and reads out its trained weights to score them.
//
// What the shipped path is (read from trainer.ts, see resource_compare notes):
//   * input: the mean of the embeddings of the previous `contextWindow` characters (a bag, no order)
//   * the ElasticCoreBlock turns that vector into a hidden vector; its state persists from one character to the next
//   * only the output layer (vocab x hiddenDim) and the core's output projection / biases are updated, by a hand-set update, not
//     back-propagation through the mesh; the mesh weights and the embeddings are not trained against the loss
//   * predict() (what the app calls) uses the n-gram tables only; the elastic head is never consulted by predict()
// So two things are scored, and labelled separately everywhere: the elastic head (the part the trainer actually trains with the
// mesh) and predict() (what the shipped app uses for inference).
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join, resolve, dirname } from 'node:path';
import { mulberry32 } from './lib/tiny-lm.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const SHIPPED_CFG = { contextWindow: 8, hiddenDim: 48, elasticNeurons: 16, elasticStateDim: 16 };   // trainer.ts defaults except epochs

/** Analytic FLOPs for the elastic stage of trainer.ts per character per epoch (same conventions as lib/flops.mjs). */
export function shippedFlopsPerChar(c = SHIPPED_CFG, V = 260, ticks = 2) {
  const { contextWindow: ctx, hiddenDim: dim, elasticNeurons: N, elasticStateDim: SD } = c;
  const emb = 6 * dim * 10;                                            // trainEmbeddings: 6 context chars x dim x ~10 ops
  const bag = 2 * ctx * dim;                                           // mean of the context embeddings
  const inject = 2 * dim * SD + SD;                                    // core.inject (tanh of input projection) for the driven neuron
  const tick = (N - 1) * SD * (2 * SD * (N - 1) + 5) + 3 * N * SD;     // non-driven targets: N-1 blocks of SDxSD, bias, tanh, blend; + residual pass
  const read = N * SD + 2 * SD * dim + 2 * N * SD;                     // readout (mean + output projection), stateDeltas
  const head = 2 * V * dim + 5 * V + 2 * V + 5 * V * dim + V;          // logits, softmax, clip, gradient + output-weight update, biases
  const apply = 6 * (SD * dim + N * SD);                               // applyGradients on output projection + biases
  return { total: emb + bag + inject + ticks * tick + read + head + apply, infer: bag + inject + ticks * tick + read + 2 * V * dim + 5 * V };
}

export async function runShipped(spec, data) {
  const { NeuroclawTrainer } = await import(pathToFileURL(join(ROOT, 'dist', 'models && skills', 'trainer.js')).href);
  Math.random = mulberry32(spec.seed * 2654435761 + 11);                // the trainer draws its random initialisation from Math.random
  const V = 260, cfgT = { ...SHIPPED_CFG, epochs: 1, learningRate: 0.08, useElasticCore: true, ngramOrder: 8 };
  const chars = [], ids = new Map(), back = new Map();
  for (const s of ['<pad>', '<bos>', '<eos>', '<unk>']) { ids.set(s, ids.size); }
  for (let b = 0; b < 256; b++) { const ch = String.fromCharCode(b); ids.set(ch, 4 + b); }
  for (const [k, v] of ids) back.set(v, k);
  const latin = (u8) => Buffer.from(u8.buffer, u8.byteOffset, u8.length).toString('latin1');
  const start = Math.floor(mulberry32(spec.seed + 99)() * Math.max(1, data.train.length - spec.chars - 1));
  const text = latin(data.train.subarray(start, start + spec.chars));
  const test = latin(data.test.subarray(0, spec.evalBytes ?? data.test.length));
  if (global.gc) global.gc();
  const heap0 = process.memoryUsage().heapUsed, rss0 = process.memoryUsage().rss;
  const trainer = new NeuroclawTrainer(V, ids, back, cfgT);
  const t0 = process.hrtime.bigint(); await trainer.train(text); const trainS = Number(process.hrtime.bigint() - t0) / 1e9;
  if (global.gc) global.gc();
  const heapBytes = process.memoryUsage().heapUsed - heap0, rssPeakMB = process.resourceUsage().maxRSS / 1024;
  const W = trainer.weights, core = trainer.getElasticCore(), { contextWindow: ctx, hiddenDim: dim, elasticNeurons: N } = cfgT;
  let ngramEntries = 0; for (const t of W.ngramTables) ngramEntries += t.counts.size;

  // --- score 1: the elastic head, exactly the forward the trainer trains (bag of context embeddings -> core -> output layer)
  const vale = new Map(); for (let n = 0; n < N; n++) vale.set(n, n === 1 ? 0.9 : 0.1);
  const driven = new Set([0]), hid = new Float32Array(dim), logits = new Float64Array(256), emb = new Array(V);
  for (let i = 0; i < V; i++) emb[i] = W.embeddings.get(i);
  let sumH = 0, nH = 0; const te0 = process.hrtime.bigint();
  for (let i = ctx; i < test.length - 1; i++) {
    hid.fill(0);
    for (let c = 0; c < ctx; c++) { const e = emb[ids.get(test[i - ctx + c])]; for (let d = 0; d < dim; d++) hid[d] += e[d] / ctx; }
    const h = core.forward(hid, { vale, drivenNeurons: driven }).output;
    let mx = -Infinity;
    for (let v = 0; v < 256; v++) { let s = W.biases[4 + v]; const ow = W.outputWeights[4 + v]; for (let d = 0; d < dim; d++) s += h[d] * ow[d]; logits[v] = s; if (s > mx) mx = s; }
    let z = 0; for (let v = 0; v < 256; v++) z += Math.exp(logits[v] - mx);
    const tgt = test.charCodeAt(i);       // the scored target is the character at position i, as in training (hidden predicts text[i] from the ctx before it)
    sumH += -(logits[tgt] - mx - Math.log(z)); nH++;
  }
  const headNs = Number(process.hrtime.bigint() - te0);

  // --- score 2: predict(), the n-gram backoff the app actually calls (probability floored at 1e-6; share of floored bytes reported)
  let sumN = 0, nN = 0, floored = 0; const tn0 = process.hrtime.bigint();
  for (let i = ctx; i < test.length - 1; i++) {
    const p = trainer.predict(test.slice(i - 8, i));
    let tot = 0; for (let v = 4; v < V; v++) tot += p[v];
    let q = tot > 0 ? p[4 + test.charCodeAt(i)] / tot : 1 / 256; if (!(q > 1e-6)) { q = 1e-6; floored++; }
    sumN += -Math.log(q); nN++;
  }
  const ngramNs = Number(process.hrtime.bigint() - tn0);
  const fl = shippedFlopsPerChar();
  return {
    seed: spec.seed, chars: spec.chars, epochs: 1, cfgT, headLoss: sumH / nH, ngramLoss: sumN / nN, ngramFlooredFraction: floored / nN, scoredBytes: nH,
    trainWallS: trainS, flopsTrain: fl.total * (spec.chars - ctx), flopsPerChar: fl.total, bytesSeen: spec.chars,
    heapBytesAfterTrain: heapBytes, rssPeakMB, rssBaseMB: rss0 / 1048576, ngramEntries,
    weightBytesF32: (W.embeddings.size * dim + W.outputWeights.length * dim + V) * 4 + (N * N * cfgT.elasticStateDim ** 2 + N * cfgT.elasticStateDim * 2 + dim * cfgT.elasticStateDim * 2) * 4,
    persistBytesF32: (N * cfgT.elasticStateDim) * 4,
    inferFlopsPerByteHead: fl.infer, inferMsPerByteHead: headNs / 1e6 / nH, inferMsPerBytePredict: ngramNs / 1e6 / nN,
  };
}
