#!/usr/bin/env node
/**
 * Teach and measure Kimi's byte ear and byte mouth (models && skills/core/open-model/byte-nets.ts), the networks that
 * take the place of Kimi's word table so that it reads and writes only single bytes.
 *
 *   node scripts/byte-nets.mjs read <work folder> [--pieces 120000]   Kimi reads text with its word table (the teacher)
 *        and every position's final state and the spread of its next guess turned into bytes go to <work>/mouth-*.bin
 *   node scripts/byte-nets.mjs teach-send <work> [--minutes 20]        the send neuron, from where the word table cuts
 *   node scripts/byte-nets.mjs teach-ear <work> [--minutes 60]         the ear, from the word table's input rows
 *   node scripts/byte-nets.mjs teach-mouth <work> [--minutes 120]      the mouth, from what `read` wrote
 *   node scripts/byte-nets.mjs teach-ear-deep <work> [--depth 1]       the ear again, through Kimi's first layers (kimi-backprop.ts)
 *   node scripts/byte-nets.mjs measure <work> --ear-only [--ear-file f] [--tail 20]   only the ear, also on the teaching text's last paragraphs
 *   node scripts/byte-nets.mjs measure <work> [--texts 6]              nats per byte four ways on held-out text
 *   node scripts/byte-nets.mjs ask [--bytes] "question" ...            answers with the word table, or with --bytes through the nets
 *   node scripts/byte-nets.mjs bench [--bytes]                         the fixed questions (6 easy, 12 ordinary, 12 sums)
 *
 * Teaching text: training_data/open_corpus (Wikipedia, Gutenberg) and docs/. The files named in HELD below are never
 * taught on; `measure` reads them. Uses the built copy in dist/ (node scripts/build-backend.mjs). Node only.
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = path.join(ROOT, 'dist', 'models && skills', 'core', 'open-model');
if (!existsSync(path.join(base, 'byte-nets.js'))) { console.error('Build first: node scripts/build-backend.mjs'); process.exit(1); }
const load = (name) => import(new URL(`file://${path.join(base, name + '.js')}`).href);
process.env.NEUROCLAW_OPEN_MODEL ??= 'kimi-best';
const B = await load('byte-nets');
const [cmd = 'help', ...rest] = process.argv.slice(2);
const flag = (name, dflt) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : dflt; };
const has = (name) => rest.includes(name);
const work = rest[0] && !rest[0].startsWith('--') ? path.resolve(rest[0]) : null;
const log = (s) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`);

const CORPUS = path.join(ROOT, 'training_data', 'open_corpus');
/** Never taught on: measured on. */
const HELD = new Set(['Photosynthesis.txt', 'Roman_Empire.txt', 'Volcano.txt']);

function textFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /\.(txt|md)$/.test(f)).map((f) => path.join(dir, f)).filter((f) => statSync(f).isFile());
}
function corpus({ held = false } = {}) {
  const files = [...textFiles(path.join(CORPUS, 'wikipedia_full')), ...textFiles(path.join(CORPUS, 'wikipedia')), ...textFiles(path.join(CORPUS, 'gutenberg')), ...textFiles(path.join(ROOT, 'docs'))];
  return files.filter((f) => HELD.has(path.basename(f)) === held).map((f) => ({ name: path.basename(f), text: readFileSync(f, 'utf8').replace(/\r/g, '') }));
}
/** Paragraphs of at most `max` characters, in a fixed shuffled order. */
function paragraphs(docs, max = 1200) {
  const out = [];
  for (const d of docs) for (const p of d.text.split(/\n\s*\n/)) { const t = p.trim(); if (t.length >= 40) out.push(t.slice(0, max)); }
  const r = B.rnd(7);
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
const PROMPTS = ['Tell me about this.', 'Write a paragraph.', 'Continue.', 'Explain it to me.', 'What do you know about this topic?', 'Write some text.'];

async function kimi() {
  const { chosenModel } = await load('open-brain');
  const choice = chosenModel();
  if (!choice) { console.error('No Kimi here: node scripts/open-model.mjs get'); process.exit(1); }
  const { KimiLinearModel } = await load('kimi-model');
  return { model: new KimiLinearModel(choice.dir, {}), dir: choice.dir };
}
function teacherOf(model) {
  const t = model.pieces;
  return { size: t.size, bytesOf: (id) => new Uint8Array(t.decodeBytes([id])), isMarker: (id) => t.isMarker(id), idOf: (m) => t.idOf(m) };
}
const markerIds = (model) => Object.fromEntries(B.MARKERS.map((m) => [m, model.pieces.idOf(m)]));

/** A user turn and an assistant turn of `text`, as piece ids, with where the assistant's text starts. */
function chatPieces(model, user, text) {
  const ids = model.pieces;
  const M = markerIds(model);
  const out = [M['<|im_system|>'], ...ids.encode('system'), M['<|im_middle|>'], ...ids.encode('You are a helpful assistant'), M['<|im_end|>'],
    M['<|im_user|>'], ...ids.encode('user'), M['<|im_middle|>'], ...ids.encode(user), M['<|im_end|>'],
    M['<|im_assistant|>'], ...ids.encode('assistant'), M['<|im_middle|>']];
  const from = out.length;
  out.push(...ids.encode(text), M['<|im_end|>']);
  return { ids: out, from };
}


/** The lessons of one batch shared out over helper threads (byte-nets-worker.mjs); the weights are shared memory. */
function helpers(kind, dim, net, threads = Number(flag('--threads', availableParallelism()))) {
  const shapes = net.params.map((p) => [p.name, p.rows, p.cols]);
  const values = net.params.map((p) => { const sab = new SharedArrayBuffer(p.v.byteLength); new Float32Array(sab).set(p.v); return sab; });
  net.params.forEach((p, i) => { p.v = new Float32Array(values[i]); });
  const ws = Array.from({ length: threads }, () => {
    const grads = net.params.map((p) => new SharedArrayBuffer(p.v.byteLength));
    return { w: new Worker(path.join(ROOT, 'scripts', 'byte-nets-worker.mjs'), { workerData: { kind, dim, shapes, values, grads } }), g: grads.map((s) => new Float32Array(s)) };
  });
  return {
    async run(lessons) {
      const parts = ws.map((_, k) => lessons.filter((_, i) => i % ws.length === k));
      const res = await Promise.all(ws.map((x, k) => new Promise((ok) => { x.w.once('message', ok); x.w.postMessage(parts[k]); })));
      net.params.forEach((p, i) => { for (const x of ws) { const g = x.g[i]; for (let j = 0; j < g.length; j++) p.g[j] += g[j]; g.fill(0); } });
      return res.reduce((a, r) => ({ loss: a.loss + r.loss, steps: a.steps + r.steps }), { loss: 0, steps: 0 });
    },
    close() { for (const x of ws) x.w.terminate(); },
  };
}

// ---- mouth examples on disk --------------------------------------------------------------------
function writeExample(file, ex) {
  const dim = ex.state.length, n = ex.prev.length;
  let size = 4 * dim + 1;
  for (const w of ex.want) size += 2 + 1 + w.length * 6;
  const buf = Buffer.alloc(size);
  let o = 0;
  Buffer.from(ex.state.buffer, ex.state.byteOffset, ex.state.byteLength).copy(buf, o); o += 4 * dim;
  buf.writeUInt8(n, o++);
  for (let t = 0; t < n; t++) {
    buf.writeUInt16LE(ex.prev[t], o); o += 2;
    buf.writeUInt8(ex.want[t].length, o++);
    for (const [k, q] of ex.want[t]) { buf.writeUInt16LE(k, o); o += 2; buf.writeFloatLE(q, o); o += 4; }
  }
  appendFileSync(file, buf);
}
function readExamples(file, dim) {
  const buf = readFileSync(file), out = [];
  let o = 0;
  while (o < buf.length) {
    const state = new Float32Array(dim);
    new Uint8Array(state.buffer).set(buf.subarray(o, o + 4 * dim)); o += 4 * dim;
    const n = buf.readUInt8(o++), prev = [], want = [];
    for (let t = 0; t < n; t++) {
      prev.push(buf.readUInt16LE(o)); o += 2;
      const k = buf.readUInt8(o++), w = [];
      for (let j = 0; j < k; j++) { w.push([buf.readUInt16LE(o), buf.readFloatLE(o + 2)]); o += 6; }
      want.push(w);
    }
    out.push({ state, prev, want });
  }
  return out;
}

if (cmd === 'read') {
  if (!work) throw new Error('usage: read <work folder>');
  mkdirSync(work, { recursive: true });
  const { model } = await kimi();
  const order = new B.ByteOrder(teacherOf(model));
  const want = Number(flag('--pieces', 120000));
  const paras = paragraphs(corpus()), shard = path.join(work, `mouth-${process.pid}.bin`);
  const t0 = Date.now();
  let done = 0, states = 0, agree = 0;
  for (let i = Number(flag('--skip', 0)); i < paras.length && done < want; i++) {
    const { ids, from } = chatPieces(model, PROMPTS[i % PROMPTS.length], paras[i].slice(0, 700));
    model.readEvery(ids, (t, hidden, logits) => {
      if (t < from - 1 || t + 1 >= ids.length) return;
      const probs = B.softmax(logits), state = model.finalNormed(hidden), next = ids[t + 1];
      const own = order.steps(probs, null);
      const truth = next === order.endTurn ? null : order.bytes[next];
      writeExample(shard, { state, prev: own.prev, want: own.want });
      states++;
      if (truth && Buffer.compare(Buffer.from(own.wrote), Buffer.from(truth)) !== 0) { const tr = order.steps(probs, truth); writeExample(shard, { state, prev: tr.prev, want: tr.want }); states++; }
      else agree++;
    });
    done += ids.length;
    if (i % 5 === 0) log(`read ${done} pieces, ${states} lessons (${((Date.now() - t0) / 1000 / done).toFixed(2)} s a piece); Kimi's own top bytes = the text's next piece ${agree}`);
  }
  log(`done: ${done} pieces, ${states} lessons in ${shard}`);
  model.close?.();
  process.exit(0);
}

if (cmd === 'teach-send') {
  if (!work) throw new Error('usage: teach-send <work>');
  const { model, dir } = await kimi();
  const paras = paragraphs(corpus(), 600);
  const lessons = paras.map((p) => { const ids = model.pieces.encode(p), bytes = Buffer.from(p, 'utf8'), ends = new Set(); let at = 0; for (const id of ids) { at += model.pieces.decodeBytes([id]).length; ends.add(at); } return { bytes, ends }; });
  const held = lessons.splice(0, 300);
  const send = B.SendNeuron.create(), opt = new B.Adam(send.params, 2e-3);
  const until = Date.now() + Number(flag('--minutes', 20)) * 60000, r = B.rnd(3);
  let step = 0, loss = 0, n = 0;
  const check = () => { let right = 0, all = 0; for (const l of held) for (let i = 0; i < l.bytes.length; i++) { all++; if ((send.fire(l.bytes, i) > 0.5) === l.ends.has(i + 1)) right++; } return right / all; };
  while (Date.now() < until) {
    const l = lessons[Math.floor(r() * lessons.length)];
    for (let i = 0; i < l.bytes.length; i++) { loss += send.learn(l.bytes, i, l.ends.has(i + 1)); n++; }
    opt.step(1 / l.bytes.length);
    if (++step % 500 === 0) { log(`send step ${step}: loss ${(loss / n).toFixed(4)}`); loss = 0; n = 0; }
  }
  const acc = check();
  log(`send neuron: ${(acc * 100).toFixed(2)}% of held-out bytes cut where the word table cuts`);
  B.saveByteNets(dir, { send });
  writeFileSync(path.join(work, 'send.txt'), `held-out bytes cut like the word table: ${(acc * 100).toFixed(2)}%\n`);
  process.exit(0);
}

if (cmd === 'teach-ear') {
  if (!work) throw new Error('usage: teach-ear <work>');
  const { model, dir } = await kimi();
  const dim = model.config.dim, t = model.pieces;
  // how often each piece is read in the teaching text: common pieces matter most
  const count = new Map();
  for (const p of paragraphs(corpus())) for (const id of t.encode(p)) count.set(id, (count.get(id) ?? 0) + 1);
  const ids = [];
  for (let id = 0; id < t.size; id++) if (!t.isMarker(id) && (id < Number(flag('--top', 60000)) || count.has(id))) ids.push(id);
  const weight = (id) => 0.25 + Math.log1p(count.get(id) ?? 0);
  const rows = new Map(ids.map((id) => [id, model.inputRow(id)]));
  let ss = 0;
  for (const v of rows.values()) for (const a of v) ss += a * a;
  const scale = ss / (rows.size * dim);
  log(`ear: ${ids.length} pieces, typical square size ${scale.toExponential(3)}`);
  const ps = has('--continue') ? B.loadParams(path.join(B.byteNetsDir(dir), 'ear.txt')) : undefined;
  const ear = B.Ear.create(dim, Number(flag('--hidden', 512)), Number(flag('--wide', 1536)), 48, 12, ps);
  for (const m of B.MARKERS) ear.setMarker(m, model.inputRow(t.idOf(m)));
  const learn = ear.params.filter((p) => p.name !== 'ear.marks'), opt = new B.Adam(learn, Number(flag('--lr', 1e-3)));
  // sample pieces by weight
  const cum = []; let tot = 0; for (const id of ids) { tot += weight(id); cum.push(tot); }
  const r = B.rnd(5), pick = () => { const x = r() * tot; let a = 0, z = cum.length - 1; while (a < z) { const m = (a + z) >> 1; if (cum[m] < x) a = m + 1; else z = m; } return ids[a]; };
  const textCos = () => { // cosine to the true row, averaged over pieces as they appear in text
    let s = 0, w = 0;
    for (const [id, c] of count) { if (c < 2) continue; const y = ear.hear(new Uint8Array(t.decodeBytes([id]))), x = rows.get(id); let d = 0, a = 0, b = 0; for (let i = 0; i < dim; i++) { d += x[i] * y[i]; a += x[i] * x[i]; b += y[i] * y[i]; } s += c * d / Math.sqrt(a * b + 1e-12); w += c; }
    return s / w;
  };
  const until = Date.now() + Number(flag('--minutes', 60)) * 60000, BATCH = Number(flag('--batch', 64));
  let step = 0, loss = 0, n = 0;
  const pool = helpers('ear', dim, ear);
  while (Date.now() < until) {
    const batch = Array.from({ length: BATCH }, () => { const id = pick(); return { chunk: new Uint8Array(t.decodeBytes([id])), target: rows.get(id), weight: 1, scale }; });
    const res = await pool.run(batch); loss += res.loss; n += res.steps;
    opt.step(1 / BATCH);
    if (++step % 200 === 0) log(`ear step ${step}: error ${(loss / n).toFixed(4)} (1 = no better than nothing)`);
    if (step % 200 === 0) { loss = 0; n = 0; }
    if (step % 2000 === 0) { B.saveByteNets(dir, { ear }); log(`ear: cosine to the true row, as text reads them: ${textCos().toFixed(4)}`); }
  }
  B.saveByteNets(dir, { ear });
  const c = textCos();
  log(`ear: cosine to the true row, as text reads them: ${c.toFixed(4)}`);
  writeFileSync(path.join(work, 'ear.txt'), `cosine to the word table's row, weighted as text reads them: ${c.toFixed(4)}\n`);
  process.exit(0);
}

if (cmd === 'teach-mouth') {
  if (!work) throw new Error('usage: teach-mouth <work>');
  const { chosenModel } = await load('open-brain');
  const dir = chosenModel().dir;
  const dim = Number(flag('--dim', 2048));
  const all = readdirSync(work).filter((f) => /^mouth-.*\.bin$/.test(f)).flatMap((f) => readExamples(path.join(work, f), dim));
  const held = all.splice(0, Math.min(2000, Math.floor(all.length / 10)));
  log(`mouth: ${all.length} lessons, ${held.length} held out`);
  const ps = has('--continue') ? B.loadParams(path.join(B.byteNetsDir(dir), 'mouth.txt')) : undefined;
  const mouth = B.Mouth.create(dim, Number(flag('--proj', 640)), Number(flag('--hidden', 640)), 48, 13, ps);
  const opt = new B.Adam(mouth.params, Number(flag('--lr', 1e-3)));
  const entropy = (exs) => { let h = 0, s = 0; for (const e of exs) for (const w of e.want) { s++; for (const [, q] of w) if (q > 0) h -= q * Math.log(q); } return h / s; };
  const heldNats = () => { let nats = 0, steps = 0; for (const e of held) { const r = mouth.learn(e, 0); nats += r.nats; steps += r.steps; } for (const p of mouth.params) p.g.fill(0); return nats / steps; };
  log(`floor (Kimi's own spread): ${entropy(held).toFixed(4)} nats a step`);
  const until = Date.now() + Number(flag('--minutes', 120)) * 60000, BATCH = Number(flag('--batch', 64)), r = B.rnd(9);
  let step = 0, nats = 0, steps = 0, best = Infinity;
  const pool = helpers('mouth', dim, mouth);
  while (Date.now() < until) {
    const res = await pool.run(Array.from({ length: BATCH }, () => all[Math.floor(r() * all.length)])); nats += res.loss; steps += res.steps;
    opt.step(1 / BATCH);
    if (++step % 200 === 0) { log(`mouth step ${step}: ${(nats / steps).toFixed(4)} nats a step`); nats = 0; steps = 0; }
    if (step % 2000 === 0) { const h = heldNats(); log(`mouth held out: ${h.toFixed(4)} nats a step`); if (h < best) { best = h; B.saveByteNets(dir, { mouth }); } }
  }
  const h = heldNats();
  if (h < best) { best = h; B.saveByteNets(dir, { mouth }); }
  log(`mouth: held out ${best.toFixed(4)} nats a step, floor ${entropy(held).toFixed(4)}`);
  writeFileSync(path.join(work, 'mouth.txt'), `held-out cross-entropy ${best.toFixed(4)} nats a step; Kimi's own spread ${entropy(held).toFixed(4)}\n`);
  process.exit(0);
}


if (cmd === 'teach-ear-deep') {
  // The way back through Kimi's first layers (kimi-backprop.ts): teach the ear so that Kimi's state after those layers
  // is the same with the ear's vectors as with the word table's rows. test/platform/kimi-backprop-real.test.mjs checks
  // those layers against the real model.
  const { model, dir } = await kimi();
  const { KimiBack } = await load('kimi-backprop');
  const depth = Number(flag('--depth', 1)), kb = new KimiBack(model, depth), t = model.pieces, dim = model.config.dim;
  const isMarker = (id) => t.isMarker(id), markerOf = (id) => B.MARKERS.find((m) => t.idOf(m) === id);
  const rowsOf = (ids) => ids.map((id) => model.inputRow(id));
  const ear = B.Ear.create(dim, 512, 1536, 48, 12, B.loadParams(path.join(B.byteNetsDir(dir), 'ear.txt')));
  for (const m of B.MARKERS) ear.setMarker(m, model.inputRow(t.idOf(m)));
  const learn = ear.params.filter((p) => p.name !== 'ear.marks'), opt = new B.Adam(learn, Number(flag('--lr', 3e-4)));
  const paras = paragraphs(corpus()), maxLen = Number(flag('--len', 48)), until = Date.now() + Number(flag('--minutes', 60)) * 60000;
  let step = 0, lossSum = 0, rowSum = 0, n = 0;
  for (let i = Number(flag('--skip', 0)); Date.now() < until; i = (i + 1) % paras.length) {
    const { ids } = chatPieces(model, PROMPTS[i % PROMPTS.length], paras[i].slice(0, 400));
    const seq = ids.slice(0, maxLen), target = kb.forward(rowsOf(seq)).out;
    let scale = 0; for (const v of target) for (const a of v) scale += a * a; scale /= seq.length * dim;
    const bytes = seq.map((id) => (isMarker(id) ? null : new Uint8Array(t.decodeBytes([id]))));
    const xs = seq.map((id, k) => (bytes[k] ? ear.hear(bytes[k]) : ear.marker(markerOf(id))));
    const { out, caches } = kb.forward(xs);
    let loss = 0;
    const k2 = 2 / (seq.length * dim * scale);
    const dOut = out.map((v, p) => v.map((a, j) => { const d = a - target[p][j]; loss += d * d; return k2 * d; }));
    const dx = kb.backward(caches, dOut);
    // how far the ear's vectors are from the rows, to see the two aims side by side
    let rowErr = 0, rowN = 0;
    seq.forEach((id, p) => { if (!bytes[p]) return; ear.learnFrom(bytes[p], dx[p]); const row = model.inputRow(id); let e = 0, s2 = 0; for (let j = 0; j < dim; j++) { e += (xs[p][j] - row[j]) ** 2; s2 += row[j] * row[j]; } rowErr += e / s2; rowN++; });
    opt.step(1);
    lossSum += loss / (seq.length * dim * scale); rowSum += rowErr / rowN; n++;
    if (++step % 10 === 0) { log(`deep ear step ${step}: state error after layer ${depth} ${(lossSum / n).toFixed(4)}, row error ${(rowSum / n).toFixed(4)}`); lossSum = 0; rowSum = 0; n = 0; }
    if (step % 100 === 0) B.saveByteNets(dir, { ear });
  }
  B.saveByteNets(dir, { ear });
  log('deep ear saved');
  process.exit(0);
}

/** Nats for bytes `b` (then end of chunk) from the mouth after `state`. */
function mouthNats(mouth, state, b) {
  const w = mouth.writer(state);
  let nats = 0;
  for (let i = 0; i <= b.length; i++) { const p = w.next(); const k = i < b.length ? b[i] : B.END_CHUNK; nats -= Math.log(Math.max(1e-12, p[k])); if (i < b.length) w.wrote(b[i]); }
  return nats;
}

if (cmd === 'measure') {
  const { model, dir } = await kimi();
  const nets = B.loadByteNets(dir, model.config.dim);
  const order = new B.ByteOrder(teacherOf(model));
  if (flag('--ear-file')) nets.ear = B.Ear.create(model.config.dim, 512, 1536, 48, 12, B.loadParams(flag('--ear-file')));
  for (const m of B.MARKERS) nets.ear.setMarker(m, model.inputRow(model.pieces.idOf(m)));
  // --tail N: also the last N paragraphs of the teaching text, which no teaching run reaches (they go from the front)
  const tail = Number(flag('--tail', 0)), all = paragraphs(corpus(), 500);
  const texts = [...paragraphs(corpus({ held: true }), 500).slice(0, Number(flag('--texts', 6))), ...(tail ? all.slice(-tail) : [])];
  const earOnly = has('--ear-only');
  const sum = { pieces: 0, earIn: 0, mouthOut: 0, both: 0, bytes: 0, cutRight: 0, cutAll: 0 };
  for (const text of texts) {
    const { ids, from } = chatPieces(model, 'Tell me about this.', text);
    const content = ids.slice(from, -1), bytes = Buffer.from(text, 'utf8');
    sum.bytes += bytes.length;
    // 1. the word table both ways, 4. the word table in, the mouth out
    model.readEvery(ids, (t, hidden, logits) => {
      if (t < from - 1 || t >= ids.length - 2) return;
      const next = ids[t + 1], p = B.softmax(logits);
      sum.pieces -= Math.log(Math.max(1e-12, p[next]));
      if (!earOnly) sum.mouthOut += mouthNats(nets.mouth, model.finalNormed(hidden), order.bytes[next]);
    });
    // 2. the ear in (the word table's cuts), the word table out
    const opening = ids.slice(0, from).map((id) => (model.pieces.isMarker(id) ? nets.ear.marker(B.MARKERS.find((m) => model.pieces.idOf(m) === id)) : nets.ear.hear(new Uint8Array(model.pieces.decodeBytes([id])))));
    const inEar = [...opening, ...content.map((id) => nets.ear.hear(new Uint8Array(model.pieces.decodeBytes([id]))))];
    model.readEvery(inEar, (t, hidden, logits) => {
      if (t < from - 1 || t >= inEar.length - 1) return;
      const p = B.softmax(logits);
      sum.earIn -= Math.log(Math.max(1e-12, p[content[t - from + 1]]));
    });
    // 3. bytes only: the send neuron cuts, the ear hears, the mouth writes
    if (earOnly) { log(`text ${texts.indexOf(text) + 1}/${texts.length} read`); continue; }
    const cuts = nets.send.cut(bytes), chunks = [];
    let at = 0; for (const e of cuts) { chunks.push(bytes.subarray(at, e)); at = e; }
    const real = new Set(); at = 0; for (const id of content) { at += model.pieces.decodeBytes([id]).length; real.add(at); }
    for (let i = 1; i <= bytes.length; i++) { sum.cutAll++; if (cuts.includes(i) === real.has(i)) sum.cutRight++; }
    const bk = new B.ByteKimi(model, nets);
    const allIn = [...bk.vectors(B.chatHeard([{ role: 'user', content: 'Tell me about this.' }])), ...chunks.map((c) => nets.ear.hear(c))];
    const start = allIn.length - chunks.length;
    model.readEvery(allIn, (t, hidden) => {
      if (t < start - 1 || t >= allIn.length - 1) return;
      sum.both += mouthNats(nets.mouth, model.finalNormed(hidden), chunks[t - start + 1]);
    });
    log(`text ${texts.indexOf(text) + 1}/${texts.length} read`);
  }
  const per = (x) => (x / sum.bytes).toFixed(4);
  const report = [
    `held-out text: ${texts.length} paragraphs, ${sum.bytes} bytes (nats per byte, lower is better)`,
    `  word table in and out (today):        ${per(sum.pieces)}`,
    `  ear in (word table's cuts), table out: ${per(sum.earIn)}`,
    `  table in, mouth out:                   ${per(sum.mouthOut)}`,
    `  bytes only (send neuron, ear, mouth):  ${per(sum.both)}`,
    `  send neuron cuts where the table cuts: ${(100 * sum.cutRight / sum.cutAll).toFixed(2)}% of bytes`,
  ].join('\n');
  console.log(report);
  if (work) writeFileSync(path.join(work, 'measure.txt'), report + '\n');
  process.exit(0);
}

const BENCH = {
  easy: ['What is the capital of France?', 'What is the capital of Australia?', 'What color is the sky on a clear day?', 'How many legs does a spider have?', 'What is the opposite of hot?', 'Who wrote Romeo and Juliet?'],
  ordinary: ['Name three primary colors.', 'What does a thermometer measure?', 'Give one tip for sleeping better.', 'What is photosynthesis, in one sentence?', 'Translate "thank you" into Spanish.', 'What is the largest planet in our solar system?',
    'Why do we have seasons, in one sentence?', 'What is the boiling point of water in Celsius?', 'Name a mammal that can fly.', 'What is H2O?', 'Suggest a name for a pet goldfish.', 'How many days are in a leap year?'],
  sums: [[7, 8], [12, 9], [25, 17], [6, 7, '*'], [9, 9, '*'], [100, 37, '-'], [48, 12, '/'], [13, 29], [15, 4, '*'], [81, 9, '/'], [56, 44], [1000, 1, '-']].map(([a, b, op = '+']) => ({ q: `What is ${a} ${op} ${b}? Reply with only the number.`, a: String(op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : a / b) })),
};

async function answerer(bytes) {
  const { model, dir } = await kimi();
  if (bytes) {
    const bk = new B.ByteKimi(model, B.loadByteNets(dir, model.config.dim));
    return (q, max = 120) => bk.reply([{ role: 'user', content: q }], { maxBytes: max * 4 });
  }
  const end = model.pieces.idOf('<|im_end|>');
  return (q, max = 120) => {
    const ids = chatPieces(model, q, '').ids.slice(0, -1);
    const out = [], logits0 = model.logitsAfter(ids);
    // greedy with the word table, pieces fed back one at a time
    let logits = logits0, all = ids.slice();
    for (let i = 0; i < max; i++) { let best = 0; for (let k = 1; k < logits.length; k++) if (logits[k] > logits[best]) best = k; if (best === end) break; out.push(best); all.push(best); logits = model.logitsAfter(all); }
    return model.pieces.decode(out);
  };
}

if (cmd === 'ask') {
  const qs = rest.filter((a) => !a.startsWith('--'));
  const say = await answerer(has('--bytes'));
  for (const q of qs) { const t0 = Date.now(); const a = say(q); console.log(`Q: ${q}\nA: ${a}\n   (${((Date.now() - t0) / 1000).toFixed(1)} s)`); }
  process.exit(0);
}

if (cmd === 'bench') {
  const say = await answerer(has('--bytes'));
  const lines = [];
  for (const [kind, qs] of Object.entries(BENCH)) for (const item of qs) {
    const q = typeof item === 'string' ? item : item.q, t0 = Date.now();
    const a = say(q, kind === 'sums' ? 12 : 60);
    const line = { kind, q, a, s: (Date.now() - t0) / 1000, ...(typeof item === 'string' ? {} : { right: a.trim().replace(/\.$/, '') === item.a }) };
    lines.push(line);
    console.log(JSON.stringify(line));
  }
  const out = flag('--out');
  if (out) writeFileSync(out, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  process.exit(0);
}

console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(2, 17).join('\n'));
