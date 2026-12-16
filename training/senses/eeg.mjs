/**
 * The EEG interpreter: a skill that reads the mesh's own activity, the way an EEG reads a brain, and says what each piece
 * of it does. Owner's request, 2026-12-15: "try the EEG interpreter skill first, what each piece of your brain does, and
 * then make a smaller skill within that skill to interpret each piece of the brain".
 *
 * What it does, with nothing guessed:
 *   1. Record. Show the mesh a sense (a color, a gray, a taste, a sound, speech, a song to sing) and record every
 *      neuron's state while it reads it: the state after the last byte, and the mean size of its activity over the
 *      whole question ("power", like an EEG channel's power).
 *   2. The whole-brain reader. A small softmax reader learns, from all neurons together, which sense the mesh is
 *      handling. It is scored on recordings it never learned from, against chance.
 *   3. One small reader per piece (the "smaller skill within the skill"). The same kind of reader, but it only sees
 *      ONE neuron. Its held-out score says how much that neuron alone knows about which sense is coming in, and which
 *      task within it.
 *   4. Silence test. Each neuron is switched off in turn (no input, no output) and the mesh is scored again on every
 *      stage. What breaks without it is what that piece is FOR, not only what it lights up for.
 *   5. A plain-words label per piece from 3 and 4, e.g. "neuron 5: carries taste (reader 81%), needed for sound
 *      (-22 points when silenced)".
 *
 * The result is a file (eeg.json): the whole-brain reader, every per-piece reader, and the labels. interpret() uses it to
 * read a live recording: "this looks like taste (0.93); neuron 5 says taste, neuron 2 says color, ...".
 *
 * CLI:
 *   node training/senses/eeg.mjs --dir .neuroclaw/senses                  read a trained trainer checkpoint, write eeg.json there
 *   node training/senses/eeg.mjs --size small --fresh                     the same on an untrained mesh (the "before" picture)
 *   node training/senses/eeg.mjs --dir D --read "color 900?"              read one live recording with the saved interpreter
 * Options: --level 0-6 (which stages to show; default all six senses), --per 60 (recordings per task), --no-silence
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { seqLoss } from '../../benchmarks/lib/tiny-lm.mjs';
import { SEP } from '../trainer/model.mjs';
import { STAGES, makeStageExample, rng } from './curriculum.mjs';
import { splitOf } from '../trainer/tracks.mjs';

const enc = (s) => new Uint8Array(Buffer.from(String(s), 'utf8'));

// ---------------------------------------------------------------- 1. record
/** Run the question through the mesh and return per-neuron features: [last state (SD) | mean |state| (SD)] for each
 *  neuron, laid out neuron by neuron (N x 2SD). */
export function record(model, input) {
  const m = model.m, { N, SD, K } = m.mesh, NS = N * SD, n = Math.min(input.length + 1, model.T);
  model.toks.fill(0); model.toks.set(input.subarray(0, n - 1), 0); model.toks[n - 1] = SEP;
  model.tgts.fill(0); model.wts.fill(0);
  seqLoss(m, model.toks, model.tgts, 0, false, model.wts, n);
  const S = m.cache.S, f = new Float64Array(N * 2 * SD);
  for (let t = 0; t < n; t++) {
    const fin = S.subarray((t * (K + 1) + K) * NS, (t * (K + 1) + K + 1) * NS);
    for (let nn = 0; nn < N; nn++) for (let i = 0; i < SD; i++) {
      f[nn * 2 * SD + SD + i] += Math.abs(fin[nn * SD + i]) / n;
      if (t === n - 1) f[nn * 2 * SD + i] = fin[nn * SD + i];
    }
  }
  return f;
}

/** Naming tasks whose answer says WHAT was sensed (which color, gray, taste, tone). */
export const CONTENT_TASKS = ['color.name', 'shade.name', 'taste.name', 'sound.hear'];

const pieceOf = (f, nn, SD) => f.subarray(nn * 2 * SD, (nn + 1) * 2 * SD);

// ---------------------------------------------------------------- 2/3. a small softmax reader
/** Multinomial logistic regression on standardised features, full-batch gradient descent with a little L2. */
export function fitReader(X, y, classes, { epochs = 300, lr = 0.5, l2 = 1e-3 } = {}) {
  const D = X[0].length, C = classes, n = X.length;
  const mu = new Float64Array(D), sd = new Float64Array(D);
  for (const x of X) for (let j = 0; j < D; j++) mu[j] += x[j] / n;
  for (const x of X) for (let j = 0; j < D; j++) sd[j] += (x[j] - mu[j]) ** 2 / n;
  for (let j = 0; j < D; j++) sd[j] = Math.sqrt(sd[j]) || 1;
  const Z = X.map((x) => Float64Array.from(x, (v, j) => (v - mu[j]) / sd[j]));
  const W = new Float64Array(C * D), b = new Float64Array(C), gW = new Float64Array(C * D), gb = new Float64Array(C), p = new Float64Array(C);
  for (let e = 0; e < epochs; e++) {
    gW.fill(0); gb.fill(0);
    for (let i = 0; i < n; i++) {
      probs(W, b, Z[i], C, D, p);
      for (let c = 0; c < C; c++) { const g = (p[c] - (y[i] === c ? 1 : 0)) / n; gb[c] += g; for (let j = 0; j < D; j++) gW[c * D + j] += g * Z[i][j]; }
    }
    for (let k = 0; k < W.length; k++) W[k] -= lr * (gW[k] + l2 * W[k]);
    for (let c = 0; c < C; c++) b[c] -= lr * gb[c];
  }
  return { C, D, mu: [...mu], sd: [...sd], W: [...W], b: [...b] };
}
function probs(W, b, z, C, D, p) {
  let mx = -Infinity;
  for (let c = 0; c < C; c++) { let s = b[c]; for (let j = 0; j < D; j++) s += W[c * D + j] * z[j]; p[c] = s; if (s > mx) mx = s; }
  let t = 0; for (let c = 0; c < C; c++) { p[c] = Math.exp(p[c] - mx); t += p[c]; }
  for (let c = 0; c < C; c++) p[c] /= t;
  return p;
}
export function readWith(r, x) {
  const z = Float64Array.from(x, (v, j) => (v - r.mu[j]) / r.sd[j]), p = new Float64Array(r.C);
  probs(r.W, r.b, z, r.C, r.D, p);
  return p;
}
const argmax = (p) => p.reduce((bi, v, i) => (v > p[bi] ? i : bi), 0);
const accuracy = (r, X, y) => X.length ? X.reduce((a, x, i) => a + (argmax(readWith(r, x)) === y[i] ? 1 : 0), 0) / X.length : NaN;

// ---------------------------------------------------------------- 4. silence one neuron
/** Run `fn` with neuron `nn` switched off: nothing reaches it, nothing leaves it, no bias, not driven by the input. */
export function silenced(model, nn, fn) {
  const m = model.m, { N, SD } = m.mesh;
  const mask = Uint8Array.from(m.mask), bias = Float64Array.from(m.mB.w.subarray(nn * SD, (nn + 1) * SD));
  const driven = m.driven.slice(), isDriven = Uint8Array.from(m.isDriven);
  for (let s = 0; s < N; s++) { m.mask[nn * N + s] = 0; m.mask[s * N + nn] = 0; }
  m.mB.w.fill(0, nn * SD, (nn + 1) * SD);
  m.driven = m.driven.filter((x) => x !== nn); m.isDriven[nn] = 0;
  const dense = m.denseW; m.denseW = undefined;      // any cached dense copy of the weights would ignore the new mask
  try { return fn(); } finally {
    m.mask.set(mask); m.mB.w.set(bias, nn * SD); m.driven = driven; m.isDriven.set(isDriven); m.denseW = dense;
  }
}

/** Score the mesh on held-out examples, per stage (exact answer, or the stage's own judge). */
export function scoreStages(model, examples) {
  const per = {};
  for (const e of examples) {
    const right = e.judge ? e.judge(Buffer.from(model.generate(e.input, e.maxLen)).toString('utf8')) : model.exact(e.input, e.target);
    const x = (per[e.stage] ??= [0, 0]); x[0] += right ? 1 : 0; x[1]++;
  }
  return Object.fromEntries(Object.entries(per).map(([k, [a, b]]) => [k, a / b]));
}

// ---------------------------------------------------------------- the whole skill
/** Draw labelled recordings: `per` examples of every task of every stage, split by content hash (train vs held out). */
export function collect(stages, per, seed = 1) {
  const out = { train: [], held: [] }, seen = new Set();
  for (const stage of stages) {
    const r = rng(seed * 104729 + STAGES.indexOf(stage)), counts = {};
    for (let tries = 0; tries < per * 200; tries++) {
      const ex = makeStageExample(stage, r);
      if (seen.has(ex.q)) continue; seen.add(ex.q);
      const c = (counts[ex.task] ??= { train: 0, held: 0 }), held = splitOf(`senses|${ex.q}`) !== 'train';
      if (held ? c.held >= Math.ceil(per / 3) : c.train >= per) continue;
      (held ? out.held : out.train).push({ stage, task: ex.task, answer: ex.a, input: enc(ex.q), target: enc(ex.a), maxLen: ex.a.length + 8,
        judge: ex.judge ?? null });
      held ? c.held++ : c.train++;
      if (Object.keys(counts).length >= 1 && Object.values(counts).every((v) => v.train >= per && v.held >= Math.ceil(per / 3)) && tries > per * 20) break;
    }
  }
  return out;
}

export function buildInterpreter(model, { stages = STAGES, per = 60, seed = 1, silence = true, log = () => {} } = {}) {
  const { N, SD } = model.m.mesh;
  const data = collect(stages, per, seed);
  const tasks = [...new Set([...data.train, ...data.held].map((e) => e.task))].sort();
  const sIdx = (e) => stages.indexOf(e.stage), tIdx = (e) => tasks.indexOf(e.task);
  log(`recording ${data.train.length} + ${data.held.length} (held out) sense examples on ${N} neurons`);
  const recT = data.train.map((e) => record(model, e.input)), recH = data.held.map((e) => record(model, e.input));
  const yT = data.train.map(sIdx), yH = data.held.map(sIdx), tT = data.train.map(tIdx), tH = data.held.map(tIdx);
  const chanceStage = Math.max(...stages.map((_, c) => yH.filter((v) => v === c).length)) / yH.length;
  const chanceTask = Math.max(...tasks.map((_, c) => tH.filter((v) => v === c).length)) / tH.length;

  const whole = fitReader(recT, yT, stages.length);
  const wholeTask = fitReader(recT, tT, tasks.length);
  const result = {
    format: 'neuroclaw-eeg-interpreter', version: 1, made: new Date().toISOString(), neurons: N, stateDim: SD, stages, tasks,
    params: model.params(), modelStep: model.step,
    whole: { reader: whole, taskReader: wholeTask, stageAcc: accuracy(whole, recH, yH), taskAcc: accuracy(wholeTask, recH, tH) },
    chance: { stage: chanceStage, task: chanceTask }, heldOut: recH.length, pieces: [],
  };
  log(`whole-brain reader: which sense ${(result.whole.stageAcc * 100).toFixed(0)}% (chance ${(chanceStage * 100).toFixed(0)}%), which task ${(result.whole.taskAcc * 100).toFixed(0)}% (chance ${(chanceTask * 100).toFixed(0)}%)`);

  // What is sensed, not only which sense: for the naming tasks, can a reader tell WHICH color, gray, taste or tone it is?
  // (Which sense is easy to read even from an untrained mesh, because each question starts with its own word; the
  // content inside a sense is the harder test, and the before/after-training comparison is the honest one.)
  const groups = CONTENT_TASKS.filter((t) => tasks.includes(t)).map((task) => {
    const iT = data.train.map((e, i) => (e.task === task ? i : -1)).filter((i) => i >= 0);
    const iH = data.held.map((e, i) => (e.task === task ? i : -1)).filter((i) => i >= 0);
    const labels = [...new Set([...iT.map((i) => data.train[i].answer), ...iH.map((i) => data.held[i].answer)])].sort();
    const chance = iH.length ? Math.max(...labels.map((l) => iH.filter((i) => data.held[i].answer === l).length)) / iH.length : NaN;
    return { task, iT, iH, labels, yT: iT.map((i) => labels.indexOf(data.train[i].answer)), yH: iH.map((i) => labels.indexOf(data.held[i].answer)), chance };
  }).filter((g) => g.iT.length >= 8 && g.iH.length >= 4 && g.labels.length > 1);
  const contentScore = (pick) => Object.fromEntries(groups.map((g) => {
    const r = fitReader(g.iT.map((i) => pick(recT[i])), g.yT, g.labels.length, { epochs: 200 });
    return [g.task, { acc: +accuracy(r, g.iH.map((i) => pick(recH[i])), g.yH).toFixed(3), chance: +g.chance.toFixed(3), heldOut: g.iH.length }];
  }));
  result.whole.content = contentScore((f) => f);
  log(`whole-brain reader, what is sensed: ${Object.entries(result.whole.content).map(([t, c]) => `${t} ${pct(c.acc)} (chance ${pct(c.chance)})`).join(', ')}`);

  const base = silence ? scoreStages(model, data.held) : null;
  result.baseScores = base;
  for (let nn = 0; nn < N; nn++) {
    const XT = recT.map((f) => pieceOf(f, nn, SD)), XH = recH.map((f) => pieceOf(f, nn, SD));
    const reader = fitReader(XT, yT, stages.length), taskReader = fitReader(XT, tT, tasks.length);
    // power by stage: mean |activity| of this neuron while each sense comes in, relative to its overall mean
    const pw = stages.map((s) => { const xs = recH.filter((_, i) => data.held[i].stage === s); return xs.reduce((a, f) => a + mean(pieceOf(f, nn, SD).subarray(SD)), 0) / Math.max(1, xs.length); });
    const pAll = mean(pw) || 1;
    const piece = {
      neuron: nn, driven: model.m.isDriven[nn] === 1, reader, taskReader,
      stageAcc: accuracy(reader, XH, yH), taskAcc: accuracy(taskReader, XH, tH),
      power: Object.fromEntries(stages.map((s, i) => [s, +(pw[i] / pAll).toFixed(3)])),
      content: contentScore((f) => pieceOf(f, nn, SD)),
    };
    // what the piece's own reader gets right per stage (which senses this neuron can tell apart)
    piece.readsBest = stages.map((s, c) => { const idx = yH.map((v, i) => (v === c ? i : -1)).filter((i) => i >= 0); return [s, idx.length ? idx.filter((i) => argmax(readWith(reader, XH[i])) === c).length / idx.length : 0]; })
      .sort((a, b) => b[1] - a[1]);
    if (silence) {
      const after = silenced(model, nn, () => scoreStages(model, data.held));
      piece.silencedDrop = Object.fromEntries(stages.map((s) => [s, +((base[s] ?? 0) - (after[s] ?? 0)).toFixed(3)]));
    }
    piece.label = labelPiece(piece, result);
    result.pieces.push(piece);
    log(piece.label);
  }
  return result;
}

const mean = (a) => { let s = 0; for (const v of a) s += v; return a.length ? s / a.length : 0; };
const pct = (x) => `${Math.round(x * 100)}%`;

/** One plain sentence per piece from its own reader and the silence test. */
export function labelPiece(p, r) {
  const bits = [];
  if (p.driven) bits.push('takes the input in');
  const knows = p.stageAcc - r.chance.stage;
  const best = p.readsBest.filter(([, a]) => a >= 0.6).map(([s]) => s);
  if (knows > 0.1 && best.length) bits.push(`tells ${best.slice(0, 3).join(', ')} apart (its reader ${pct(p.stageAcc)} vs chance ${pct(r.chance.stage)})`);
  else bits.push(`its own reader is near chance (${pct(p.stageAcc)} vs ${pct(r.chance.stage)}): no clear sense of its own`);
  if (p.silencedDrop) {
    const need = Object.entries(p.silencedDrop).filter(([, d]) => d >= 0.05).sort((a, b) => b[1] - a[1]);
    if (need.length) bits.push(`needed for ${need.map(([s, d]) => `${s} (-${Math.round(d * 100)} pts when silenced)`).join(', ')}`);
    else bits.push('silencing it costs no stage 5 points or more');
  }
  const content = Object.entries(p.content ?? {}).filter(([, c]) => c.acc - c.chance >= 0.15).map(([t, c]) => `${t} ${pct(c.acc)} vs ${pct(c.chance)}`);
  if (content.length) bits.push(`knows what is sensed in ${content.join(', ')}`);
  const loud = Object.entries(p.power).sort((a, b) => b[1] - a[1])[0];
  if (loud && loud[1] > 1.1) bits.push(`most active for ${loud[0]}`);
  return `neuron ${p.neuron}: ${bits.join('; ')}`;
}

/** Read one live recording with a saved interpreter: the whole-brain guess and what each piece says. */
export function interpret(model, eeg, question) {
  const f = record(model, enc(question)), { stateDim: SD } = eeg;
  const p = readWith(eeg.whole.reader, f), tp = readWith(eeg.whole.taskReader, f);
  const pieces = eeg.pieces.map((pc) => { const q = readWith(pc.reader, pieceOf(f, pc.neuron, SD)), c = argmax(q); return { neuron: pc.neuron, says: eeg.stages[c], sure: +q[c].toFixed(3), trusted: pc.stageAcc - eeg.chance.stage > 0.1 }; });
  return { sense: eeg.stages[argmax(p)], sure: +p[argmax(p)].toFixed(3), task: eeg.tasks[argmax(tp)], pieces };
}

export function summary(r) {
  const lines = [
    `EEG interpreter: ${r.neurons} neurons, ${r.params.toLocaleString()} parameters, ${r.modelStep} training steps, ${r.heldOut} held-out recordings`,
    `whole-brain reader: which sense ${pct(r.whole.stageAcc)} (chance ${pct(r.chance.stage)}), which task ${pct(r.whole.taskAcc)} (chance ${pct(r.chance.task)})`,
  ];
  if (r.whole.content) lines.push(`what is sensed (whole brain): ${Object.entries(r.whole.content).map(([t, c]) => `${t} ${pct(c.acc)} (chance ${pct(c.chance)}, ${c.heldOut} held out)`).join(', ')}`);
  if (r.baseScores) lines.push(`the mesh itself on these held-out examples: ${Object.entries(r.baseScores).map(([s, a]) => `${s} ${pct(a)}`).join(', ')}`);
  for (const p of r.pieces) lines.push(p.label);
  return lines.join('\n');
}

// ---------------------------------------------------------------- CLI
if (import.meta.url === `file://${process.argv[1]}`) {
  const { MeshModel, makeConfig } = await import('../trainer/model.mjs');
  const { loadUtil } = await import('../../benchmarks/mesh_vs_attention.mjs');
  const args = process.argv.slice(2);
  const opt = (k, f) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : f; };
  const has = (k) => args.includes('--' + k);
  const util = await loadUtil();
  const dir = opt('dir');
  const model = !has('fresh') && dir && existsSync(join(dir, 'model.json')) ? MeshModel.load(join(dir, 'model.json'), util)
    : new MeshModel(makeConfig(opt('size', 'small')), Number(opt('seed', 1)), util);
  const out = opt('out', dir ? join(dir, has('fresh') ? 'eeg-fresh.json' : 'eeg.json') : null);
  if (opt('read')) {
    const eeg = JSON.parse(readFileSync(out, 'utf8'));
    console.log(JSON.stringify(interpret(model, eeg, opt('read')), null, 1));
  } else {
    const { LEVEL_STAGES } = await import('./curriculum.mjs');
    const lv = opt('level') === undefined ? null : Number(String(opt('level')).split('-').at(-1));
    const stages = lv === null ? STAGES : LEVEL_STAGES[lv];
    const r = buildInterpreter(model, { stages, per: Number(opt('per', 60)), silence: !has('no-silence'), log: (s) => console.log(s) });
    if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify(r)); console.log(`\nsaved the interpreter to ${out}`); }
    if (has('json')) console.log(JSON.stringify({ ...r, pieces: r.pieces.map(({ reader, taskReader, ...p }) => p), whole: { stageAcc: r.whole.stageAcc, taskAcc: r.whole.taskAcc } }, null, 1));
  }
}
