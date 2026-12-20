#!/usr/bin/env node
/**
 * Alternative components, on vs off (docs/ALT_COMPONENTS.md).
 *
 *   node scripts/build-backend.mjs
 *   node benchmarks/alt_components.mjs [trainer|elastic|mlp|memory|model|all]
 *
 * Every number is measured on this machine when it runs; nothing is copied
 * from a paper. What each part measures:
 *   trainer  held-out next-character loss of the trainer's hidden-layer path,
 *            softmax+backprop vs SPARSEMAX vs DFA (3 runs each: its weights
 *            start from Math.random, so runs differ)
 *   elastic  held-out loss of the exact elastic path, Adam vs LION
 *   mlp      the same alternatives on a small character model written in this
 *            file, which does learn (the trainer's own paths above barely move
 *            off the character-frequency guess; see the docs)
 *   memory   long-term memory retrieval, cosine vs SIMHASH_RETRIEVAL: agreement
 *            with cosine's best hit, and time per query
 *   model    the open-model runner on a tiny RANDOM model (no real weights
 *            here): LUT_SILU speed and error, SINK_WINDOW_KV time and how far
 *            its scores move, DYNAMIC_MOE_ROUTING experts per piece,
 *            TERNARY_WEIGHTS weight error and top-1 agreement, MINP_SAMPLING
 *            candidate counts. Quality on a random model says little about a
 *            real one; the docs say so next to each number.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = (rel) => pathToFileURL(path.join(ROOT, 'dist', rel)).href;
for (const k of Object.keys(process.env)) if (k.startsWith('NEUROCLAW_ALT_')) delete process.env[k];
const which = process.argv[2] ?? 'all';
const out = {};

function setEnv(vars) {
  for (const k of Object.keys(process.env)) if (k.startsWith('NEUROCLAW_ALT_')) delete process.env[k];
  Object.assign(process.env, vars);
}
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };
/** Held-out loss of the plain character-frequency guess (what a model that learned nothing but counts scores). */
function unigramLoss(train, held) {
  const c = new Map(); for (const ch of train) c.set(ch, (c.get(ch) ?? 0) + 1);
  const V = new Set(train + held).size; let l = 0;
  for (const ch of held) l += -Math.log(((c.get(ch) ?? 0) + 1) / (train.length + V));
  return l / held.length;
}
const fmt = (a, d = 3) => `${mean(a).toFixed(d)} ± ${sd(a).toFixed(d)}`;

/** English text for the trainer: the repo's own README and AGENTS prose, letters and spaces only. */
function corpusText(n) {
  const raw = (readFileSync(path.join(ROOT, 'README.md'), 'utf8') + ' ' + readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8')).toLowerCase();
  return raw.replace(/[^a-z .,]/g, ' ').replace(/\s+/g, ' ').slice(0, n);
}
function vocabOf(text) {
  const chars = [...new Set(text)];
  const charToId = new Map(), idToChar = new Map();
  chars.forEach((c, i) => { charToId.set(c, i + 4); idToChar.set(i + 4, c); });
  return { size: chars.length + 4, charToId, idToChar };
}

if (which === 'trainer' || which === 'all') {
  const { NeuroclawTrainer } = await import(dist('models && skills/trainer.js'));
  const text = corpusText(6000), cut = Math.floor(text.length * 0.8);
  const train = text.slice(0, cut), held = text.slice(cut);
  const v = vocabOf(text);
  const res = {};
  for (const [name, vars] of Object.entries({ backprop_softmax: {}, SPARSEMAX: { NEUROCLAW_ALT_SPARSEMAX: 'on' }, DFA: { NEUROCLAW_ALT_DFA: 'on' } })) {
    const losses = [], times = [];
    for (let r = 0; r < 3; r++) {
      setEnv(vars);
      const t = new NeuroclawTrainer(v.size, v.charToId, v.idToChar, { epochs: 3, hiddenDim: 48, ngramOrder: 3 });
      const t0 = performance.now();
      await t.train(train);
      times.push((performance.now() - t0) / 1000);
      losses.push(t.hiddenLayerLoss(held));
    }
    res[name] = { heldOutLossNats: fmt(losses), trainSeconds: fmt(times, 2), runs: losses.map((x) => +x.toFixed(4)) };
  }
  res.unigramBaselineNats = +unigramLoss(train, held).toFixed(3);
  res.note = `train ${train.length} chars, held-out ${held.length} chars, vocab ${v.size}, uniform-guess loss ${Math.log(v.size - 4).toFixed(3)} nats`;
  out.trainer = res;
  console.log('trainer', JSON.stringify(res, null, 1));
}

if (which === 'elastic' || which === 'all') {
  const { NeuroclawTrainer } = await import(dist('models && skills/trainer.js'));
  const text = corpusText(5000), cut = Math.floor(text.length * 0.8);
  const train = text.slice(0, cut), held = text.slice(cut);
  const v = vocabOf(text);
  const res = {};
  const lrs = { Adam: [{}, 0.01], 'LION (lrScale 0.1, default)': [{ NEUROCLAW_ALT_LION: 'on' }, 0.01], 'LION (lrScale 0.3)': [{ NEUROCLAW_ALT_LION: 'on', NEUROCLAW_ALT_LION_LR_SCALE: '0.3' }, 0.01] };
  for (const [name, [vars, lr]] of Object.entries(lrs)) {
    const losses = [], times = [];
    for (let r = 0; r < 2; r++) {
      setEnv(vars);
      const t = new NeuroclawTrainer(v.size, v.charToId, v.idToChar, { epochs: 4, hiddenDim: 24, ngramOrder: 3, useElasticCore: true, exactGradients: true, exactLearningRate: lr, elasticNeurons: 12, elasticStateDim: 6, elasticWindow: 16, predictMode: 'elastic' });
      const t0 = performance.now();
      await t.train(train);
      times.push((performance.now() - t0) / 1000);
      let ce = 0, n = 0;
      for (let i = 24; i < held.length; i += 3) {
        const p = t.predict(held.slice(0, i));
        ce += -Math.log(Math.max(p[v.charToId.get(held[i]) ?? 3], 1e-10)); n++;
      }
      losses.push(ce / n);
    }
    res[name] = { heldOutLossNats: fmt(losses), trainSeconds: fmt(times, 2), optimizerStateFloatsPerWeight: name === 'Adam' ? 2 : 1 };
  }
  res.unigramBaselineNats = +unigramLoss(train, held).toFixed(3);
  res.note = `exact elastic path, train ${train.length} chars, held-out ${held.length} chars (every 3rd position), same base learning rate 0.01; Lion's step is lrScale (0.1) x that`;
  out.elastic = res;
  console.log('elastic', JSON.stringify(res, null, 1));
}

if (which === 'mlp' || which === 'all') {
  // A plain one-hidden-layer character model (last 3 characters one-hot -> 64 ReLU -> next character), written here,
  // so each alternative is compared on a network that does learn. Same data, same seeds, only the swapped part differs.
  const { sparsemax } = await import(dist('models && skills/core/alt/sparsemax.js'));
  const { FeedbackMatrix } = await import(dist('models && skills/core/alt/feedback-alignment.js'));
  const { LionDirection } = await import(dist('models && skills/core/alt/lion.js'));
  const { AdamDirection } = await import(dist('models && skills/core/elastic-grad.js'));
  const text = corpusText(12000), cut = Math.floor(text.length * 0.8);
  const chars = [...new Set(text)], V = chars.length, id = new Map(chars.map((c, i) => [c, i]));
  const CTX = 3, IN = CTX * V, H = 64;
  const seq = [...text].map((c) => id.get(c));
  function trainEval({ out = 'softmax', back = 'backprop', opt = 'sgd', seed = 1, epochs = 4 }) {
    let a = seed >>> 0; const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const W1 = Float64Array.from({ length: IN * H }, () => (rnd() - 0.5) * 2 * Math.sqrt(1 / CTX)), b1 = new Float64Array(H);
    const W2 = Float64Array.from({ length: H * V }, () => (rnd() - 0.5) * 2 * Math.sqrt(1 / H)), b2 = new Float64Array(V);
    const B = back === 'dfa' ? new FeedbackMatrix(V, H, seed + 100) : null;
    const mk = (n) => opt === 'adam' ? new AdamDirection(n) : opt === 'lion' ? new LionDirection(n, 0.9, 0.99, 1) : null;
    const o = { W1: mk(IN * H), b1: mk(H), W2: mk(H * V), b2: mk(V) };
    const lr = opt === 'sgd' ? 0.05 : opt === 'adam' ? 0.003 : 0.0003;
    const h = new Float64Array(H), z = new Float32Array(V), dh = new Float32Array(H);
    const forward = (t) => {
      h.set(b1);
      for (let c = 0; c < CTX; c++) { const row = (c * V + seq[t - CTX + c]) * H; for (let j = 0; j < H; j++) h[j] += W1[row + j]; }
      for (let j = 0; j < H; j++) if (h[j] < 0) h[j] = 0;
      for (let v = 0; v < V; v++) { let s = b2[v]; for (let j = 0; j < H; j++) s += h[j] * W2[j * V + v]; z[v] = s; }
    };
    const softmax = (z) => { let m = -Infinity; for (const x of z) m = Math.max(m, x); const e = Array.from(z, (x) => Math.exp(x - m)); const s = e.reduce((p, q) => p + q, 0); return e.map((x) => x / s); };
    const t0 = performance.now();
    for (let ep = 0; ep < epochs; ep++) {
      for (let t = CTX; t < cut; t++) {
        forward(t);
        const p = out === 'sparsemax' ? Array.from(sparsemax(z)) : softmax(z);
        const g = p.slice(); g[seq[t]] -= 1;
        if (B) B.project(g, dh);
        else for (let j = 0; j < H; j++) { let s = 0; for (let v = 0; v < V; v++) s += g[v] * W2[j * V + v]; dh[j] = s; }
        for (let j = 0; j < H; j++) if (h[j] <= 0) dh[j] = 0;
        // gradients (dense for W2/b2, only the active input rows for W1)
        const gW2 = new Float64Array(H * V); for (let j = 0; j < H; j++) if (h[j] > 0) for (let v = 0; v < V; v++) gW2[j * V + v] = h[j] * g[v];
        const rows = []; for (let c = 0; c < CTX; c++) rows.push((c * V + seq[t - CTX + c]) * H);
        if (opt === 'sgd') {
          for (let i = 0; i < gW2.length; i++) W2[i] -= lr * gW2[i];
          for (let v = 0; v < V; v++) b2[v] -= lr * g[v];
          for (const r of rows) for (let j = 0; j < H; j++) W1[r + j] -= lr * dh[j];
          for (let j = 0; j < H; j++) b1[j] -= lr * dh[j];
        } else {
          const gW1 = new Float64Array(IN * H); for (const r of rows) for (let j = 0; j < H; j++) gW1[r + j] += dh[j];
          const d1 = o.W1.next(gW1), d2 = o.W2.next(gW2), db1 = o.b1.next(dh), db2 = o.b2.next(g);
          for (let i = 0; i < d1.length; i++) W1[i] -= lr * d1[i];
          for (let i = 0; i < d2.length; i++) W2[i] -= lr * d2[i];
          for (let j = 0; j < H; j++) b1[j] -= lr * db1[j];
          for (let v = 0; v < V; v++) b2[v] -= lr * db2[v];
        }
      }
    }
    const secs = (performance.now() - t0) / 1000;
    let ce = 0, right = 0, n = 0;
    for (let t = cut + CTX; t < seq.length; t++) {
      forward(t);
      let best = 0; for (let v = 1; v < V; v++) if (z[v] > z[best]) best = v;
      if (best === seq[t]) right++;
      if (out === 'softmax') ce += -Math.log(Math.max(softmax(z)[seq[t]], 1e-12));
      n++;
    }
    return { acc: right / n, ce: out === 'softmax' ? ce / n : NaN, secs };
  }
  const variants = {
    'backprop + softmax + SGD (baseline)': {},
    'DFA + softmax + SGD': { back: 'dfa' },
    'backprop + SPARSEMAX + SGD': { out: 'sparsemax' },
    'backprop + softmax + Adam': { opt: 'adam', epochs: 2 },
    'backprop + softmax + LION': { opt: 'lion', epochs: 2 },
  };
  const res = {};
  for (const [name, v] of Object.entries(variants)) {
    const rs = [1, 2, 3].map((seed) => trainEval({ ...v, seed }));
    res[name] = { heldOutTop1: fmt(rs.map((r) => r.acc)), heldOutLossNats: v.out === 'sparsemax' ? 'n/a (sparsemax gives zeros)' : fmt(rs.map((r) => r.ce)), trainSeconds: fmt(rs.map((r) => r.secs), 2) };
  }
  res.unigramBaselineNats = +unigramLoss(text.slice(0, cut), text.slice(cut)).toFixed(3);
  res.note = `3 seeds each; ${cut} training chars, ${text.length - cut} held-out, ${V} characters; SGD runs 4 epochs, Adam and Lion 2 (lr: SGD 0.05, Adam 0.003, Lion 0.0003)`;
  out.mlp = res;
  console.log('mlp', JSON.stringify(res, null, 1));
}

if (which === 'memory' || which === 'all') {
  const { LongTermMemory } = await import(dist('models && skills/core/long-term-memory.js'));
  const lines = (readFileSync(path.join(ROOT, 'README.md'), 'utf8') + '\n' + readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8'))
    .split(/[.\n]/).map((s) => s.replace(/[^A-Za-z ]/g, ' ').replace(/\s+/g, ' ').trim()).filter((s) => s.split(' ').length >= 6);
  const docs = [...new Set(lines)].slice(0, 600);
  // queries: each of 150 memories with every other word dropped
  const queries = docs.filter((_, i) => i % 4 === 0).map((d) => ({ q: d.split(' ').filter((_, i) => i % 2 === 0).join(' '), want: d }));
  const res = {};
  let cosineTop = null;
  for (const [name, vars] of Object.entries({ cosine: {}, simhash256: { NEUROCLAW_ALT_SIMHASH_RETRIEVAL: 'on', NEUROCLAW_ALT_SIMHASH_RETRIEVAL_BITS: '256' }, simhash1024: { NEUROCLAW_ALT_SIMHASH_RETRIEVAL: 'on', NEUROCLAW_ALT_SIMHASH_RETRIEVAL_BITS: '1024' } })) {
    setEnv(vars);
    const m = new LongTermMemory({ dim: 512, capacity: 5000 });
    for (const d of docs) m.remember(d);
    m.retrieve('warm up the signature cache', { topK: 5 });
    for (const d of docs) m.retrieve(d, { topK: 1 }); // build every signature once, outside the timing
    let right = 0, empty = 0, agree = 0;
    const tops = [];
    const t0 = performance.now();
    for (const { q, want } of queries) {
      const hits = m.retrieve(q, { topK: 5, importanceWeight: 0, recencyWeight: 0 });
      tops.push(hits[0]?.item.content ?? null);
      if (!hits.length) empty++;
      if (hits[0]?.item.content === want) right++;
    }
    const ms = (performance.now() - t0) / queries.length;
    // false hits: 100 queries of made-up words that appear in no memory
    let r = 5, falseHits = 0;
    const word = () => Array.from({ length: 7 }, () => { r = (r * 1103515245 + 12345) % 2147483648; return String.fromCharCode(113 + (r % 10)); }).join('');
    for (let i = 0; i < 100; i++) if (m.retrieve(`${word()} ${word()} ${word()} ${word()}`, { topK: 5 }).length) falseHits++;
    if (!cosineTop) cosineTop = tops;
    else agree = tops.filter((t, i) => t === cosineTop[i]).length;
    res[name] = { recallAt1: +(right / queries.length).toFixed(3), sameTopAsCosine: name === 'cosine' ? 1 : +(agree / queries.length).toFixed(3), emptyResults: empty, queriesOfUnknownWordsWithAHit: `${falseHits}/100`, msPerQuery: +ms.toFixed(3) };
  }
  res.note = `${docs.length} memories (sentences of README.md + AGENTS.md), ${queries.length} queries (a memory with every other word dropped), dim 512`;
  out.memory = res;
  console.log('memory', JSON.stringify(res, null, 1));
}

if (which === 'model' || which === 'all') {
  const { tinyModel } = await import(pathToFileURL(path.join(ROOT, 'test/platform/tiny-open-model.mjs')).href);
  const { convertGgufToText } = await import(dist('models && skills/core/open-model/text-weights.js'));
  const { OpenModel } = await import(dist('models && skills/core/open-model/model.js'));
  const { LutSilu } = await import(dist('models && skills/core/alt/lut.js'));
  const { minPCandidates } = await import(dist('models && skills/core/alt/min-p.js'));
  const work = mkdtempSync(path.join(tmpdir(), 'alt-bench-'));
  const res = {};
  try {
    const dense = path.join(work, 'dense'), moe = path.join(work, 'moe');
    tinyModel(path.join(work, 'd.gguf')); convertGgufToText(path.join(work, 'd.gguf'), dense, 'bench');
    tinyModel(path.join(work, 'm.gguf'), { experts: 8, used: 2, distinct: true }); convertGgufToText(path.join(work, 'm.gguf'), moe, 'bench');
    const ids = Array.from({ length: 400 }, (_, i) => (i * 37 + 11) % 256);
    /** Per-position logits for `ids` (teacher forcing), and the time it took. */
    const logitsFor = (dir, vars, n = ids.length) => {
      // three runs, the median time (the first run of a process also pays for JIT warm-up)
      const runs = [0, 1, 2].map(() => logitsOnce(dir, vars, n));
      const ms = runs.map((r) => r.ms).sort((a, b) => a - b)[1];
      return { ...runs[2], ms };
    };
    const logitsOnce = (dir, vars, n) => {
      setEnv(vars);
      const m = new OpenModel(dir, { threads: 1, maxContext: 512 });
      try {
        const rows = []; const t0 = performance.now();
        m.resetCache();
        for (let i = 0; i < n; i++) rows.push(m['forward']([ids[i]], i, true).slice());
        return { rows, ms: performance.now() - t0, model: m };
      } finally { m.close(); }
    };
    const argmax = (a) => { let b = 0; for (let i = 1; i < a.length; i++) if (a[i] > a[b]) b = i; return b; };
    const agreeTop1 = (A, B) => A.filter((r, i) => argmax(r) === argmax(B[i])).length / A.length;
    const maxAbs = (A, B) => { let w = 0; A.forEach((r, i) => r.forEach((v, j) => { w = Math.max(w, Math.abs(v - B[i][j])); })); return w; };

    // LUT_SILU: speed and error of the activation itself
    const lut = new LutSilu(8, 4096); const xs = Float32Array.from({ length: 2_000_000 }, (_, i) => Math.sin(i) * 6);
    let s = 0, t0 = performance.now(); for (let r = 0; r < 3; r++) for (const x of xs) s += x / (1 + Math.exp(-x)); const exactMs = performance.now() - t0;
    t0 = performance.now(); for (let r = 0; r < 3; r++) for (const x of xs) s += lut.at(x); const lutMs = performance.now() - t0;
    let worst = 0; for (let x = -8; x < 8; x += 0.001) worst = Math.max(worst, Math.abs(lut.at(x) - x / (1 + Math.exp(-x))));
    logitsOnce(dense, {}, 50); logitsOnce(moe, {}, 50); // warm-up
    const base = logitsFor(dense, {});
    const lutRun = logitsFor(dense, { NEUROCLAW_ALT_LUT_SILU: 'on' });
    res.LUT_SILU = { activationSpeedup: +(exactMs / lutMs).toFixed(2), maxActivationError: worst.toExponential(2), top1AgreementTinyModel: agreeTop1(lutRun.rows, base.rows), maxLogitChange: maxAbs(lutRun.rows, base.rows).toExponential(2), wholeModelMs: { exact: Math.round(base.ms), lut: Math.round(lutRun.ms) } };
    if (!(s > 0)) throw new Error('unreachable: keeps the activation loops from being optimised away');

    // SINK_WINDOW_KV over a 400-piece context
    const win = logitsFor(dense, { NEUROCLAW_ALT_SINK_WINDOW_KV: 'on', NEUROCLAW_ALT_SINK_WINDOW_KV_SINKS: '4', NEUROCLAW_ALT_SINK_WINDOW_KV_WINDOW: '64' });
    res.SINK_WINDOW_KV = { sinks: 4, window: 64, contextPieces: ids.length, msFull: Math.round(base.ms), msWindow: Math.round(win.ms), top1AgreementTinyModel: +agreeTop1(win.rows, base.rows).toFixed(3), identicalWhileContextFits: agreeTop1(win.rows.slice(0, 68), base.rows.slice(0, 68)) === 1 && maxAbs(win.rows.slice(0, 68), base.rows.slice(0, 68)) === 0 };

    // TERNARY_WEIGHTS
    const ter = logitsFor(dense, { NEUROCLAW_ALT_TERNARY_WEIGHTS: 'on' }, 100);
    const ternaryModelStats = ter.model.ternaryStats;
    res.TERNARY_WEIGHTS = { zeroShare: +(ternaryModelStats.zeros / ternaryModelStats.total).toFixed(3), top1AgreementTinyRandomModel: +agreeTop1(ter.rows, base.rows.slice(0, 100)).toFixed(3), memoryBytesChange: 0 };

    // DYNAMIC_MOE_ROUTING
    const moeBase = logitsFor(moe, {}, 120), moeDyn = logitsFor(moe, { NEUROCLAW_ALT_DYNAMIC_MOE_ROUTING: 'on' }, 120);
    res.DYNAMIC_MOE_ROUTING = { p: 0.6, expertsPerPieceTopK: +(moeBase.model.routedExperts / moeBase.model.routedPieces).toFixed(3), expertsPerPieceDynamic: +(moeDyn.model.routedExperts / moeDyn.model.routedPieces).toFixed(3), top1AgreementTinyRandomModel: +agreeTop1(moeDyn.rows, moeBase.rows).toFixed(3), ms: { topK: Math.round(moeBase.ms), dynamic: Math.round(moeDyn.ms) } };

    // MINP_SAMPLING: how many candidates each rule keeps on the tiny model's scores (T = 0.7)
    const counts = base.rows.slice(0, 100).map((r) => minPCandidates(r, 0.7, 0.05));
    res.MINP_SAMPLING = { minP: 0.05, candidatesMean: +mean(counts).toFixed(1), candidatesMin: Math.min(...counts), candidatesMax: Math.max(...counts), topKDefault: 20, note: 'random model, so the distribution is flat-ish; no quality claim' };
  } finally { rmSync(work, { recursive: true, force: true }); }
  out.model = res;
  console.log('model', JSON.stringify(res, null, 1));
}

setEnv({});
if (process.env.ALT_BENCH_JSON) console.log(JSON.stringify(out));
