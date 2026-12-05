/**
 * The open model (models && skills/core/open-model/): the repo's own loader,
 * piece table, 8-bit math kernel and transformer runner for open weights.
 * Node's built-in runner against the compiled modules (needs
 * `node scripts/build-backend.mjs` first). Nothing touches the network: the
 * test writes a tiny random model in the same file format real models are
 * published in, converts it to text weights, and runs it.
 *
 * What is pinned:
 *  - the hand-written WebAssembly kernel computes exactly what the plain
 *    JavaScript one does,
 *  - a model file round-trips through the reader and the text weights,
 *  - text survives the piece table both ways, and turn markers typed by a
 *    person stay plain text,
 *  - the runner gives the same pieces with the kernel or without it, with
 *    one thread or two, and when it reuses its cache or starts fresh,
 *  - the chat history the app sends comes back as clean turns.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dist } from './helpers.mjs';

const { createKernel, GROUP } = await import(dist('models && skills/core/open-model/kernel.js'));
const { readGguf, readTensorF32, GGML_TYPE } = await import(dist('models && skills/core/open-model/gguf.js'));
const { convertGgufToText, readVector, quantizeRows, writeMatrix, readMatrixInto } = await import(dist('models && skills/core/open-model/text-weights.js'));
const { PieceTable } = await import(dist('models && skills/core/open-model/tokenizer.js'));
const { OpenModel } = await import(dist('models && skills/core/open-model/model.js'));
const { chatIds } = await import(dist('models && skills/core/open-model/chat-format.js'));
const { turnsFromHistory, cleanAppLines, chosenModel } = await import(dist('models && skills/core/open-model/open-brain.js'));
const awaitedIslands = await import(dist('models && skills/core/open-model/islands.js'));

/** Deterministic pseudo-random numbers. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- a tiny GGUF writer (test only) --------------------------------------

function ggufBytes(metadata, tensors) {
  const parts = [];
  const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); parts.push(b); };
  const u64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); parts.push(b); };
  const str = (s) => { const b = Buffer.from(s, 'utf8'); u64(b.length); parts.push(b); };
  const value = (v) => {
    if (typeof v === 'string') { u32(8); str(v); return; }
    if (typeof v === 'boolean') { u32(7); parts.push(Buffer.from([v ? 1 : 0])); return; }
    if (typeof v === 'number' && Number.isInteger(v)) { u32(4); u32(v); return; }
    if (typeof v === 'number') { u32(6); const b = Buffer.alloc(4); b.writeFloatLE(v); parts.push(b); return; }
    if (Array.isArray(v)) {
      u32(9);
      if (typeof v[0] === 'string') { u32(8); u64(v.length); for (const s of v) str(s); }
      else { u32(5); u64(v.length); for (const n of v) { const b = Buffer.alloc(4); b.writeInt32LE(n); parts.push(b); } }
      return;
    }
    throw new Error('unsupported value');
  };
  parts.push(Buffer.from('GGUF'));
  u32(3);
  u64(tensors.length);
  u64(Object.keys(metadata).length);
  for (const [k, v] of Object.entries(metadata)) { str(k); value(v); }
  const datas = [];
  let offset = 0;
  for (const t of tensors) {
    const data = t.type === GGML_TYPE.Q8_0 ? q8_0(t.values) : Buffer.from(t.values.buffer.slice(0));
    str(t.name);
    u32(t.dims.length);
    for (const d of t.dims) u64(d);
    u32(t.type);
    u64(offset);
    datas.push(data);
    offset += Math.ceil(data.length / 32) * 32;
  }
  let head = Buffer.concat(parts);
  head = Buffer.concat([head, Buffer.alloc(Math.ceil(head.length / 32) * 32 - head.length)]);
  const body = datas.map((d) => Buffer.concat([d, Buffer.alloc(Math.ceil(d.length / 32) * 32 - d.length)]));
  return Buffer.concat([head, ...body]);
}

function half(f) {
  // float -> IEEE half (round to nearest), enough for scales in the test
  const b = Buffer.alloc(4); b.writeFloatLE(f); const x = b.readUInt32LE();
  const sign = (x >>> 16) & 0x8000; let e = ((x >>> 23) & 0xff) - 127 + 15; let m = x & 0x7fffff;
  if (e <= 0) return sign;
  if (e >= 31) return sign | 0x7c00;
  m = m + 0x1000;
  if (m & 0x800000) { m = 0; e++; }
  return sign | (e << 10) | (m >>> 13);
}

function q8_0(values) {
  const out = Buffer.alloc((values.length / 32) * 34);
  for (let b = 0; b < values.length / 32; b++) {
    let max = 0;
    for (let k = 0; k < 32; k++) max = Math.max(max, Math.abs(values[b * 32 + k]));
    const d = max / 127;
    out.writeUInt16LE(half(d), b * 34);
    for (let k = 0; k < 32; k++) out.writeInt8(d ? Math.round(values[b * 32 + k] / d) : 0, b * 34 + 2 + k);
  }
  return out;
}

/** The byte characters a byte-level piece table spells bytes with. */
function byteChars() {
  const keep = [];
  for (let b = 33; b <= 126; b++) keep.push(b);
  for (let b = 161; b <= 172; b++) keep.push(b);
  for (let b = 174; b <= 255; b++) keep.push(b);
  let extra = 0;
  return Array.from({ length: 256 }, (_, b) => (keep.includes(b) ? String.fromCharCode(b) : String.fromCharCode(256 + extra++)));
}

/** A tiny random Qwen3-shaped model, as a GGUF file. With `moe`, the same model with its feed-forward copied into `moe.experts` identical expert islands. */
function tinyModel(file, moe = null) {
  const r = rng(7);
  const bytes = byteChars();
  const merges = ['h e', 'l l', 'he ll', 'Ġ w', 'o r', 'Ġw or'];
  const tokens = [...bytes, 'he', 'll', 'hell', 'Ġw', 'or', 'Ġwor', '<|endoftext|>', '<|im_start|>', '<|im_end|>', '<think>', '</think>'];
  const types = tokens.map((t) => (t.startsWith('<') && t.length > 3 ? 3 : 1));
  const dim = 64, ffn = 128, heads = 4, kv = 2, hd = 16, layers = 2, vocab = tokens.length;
  const mat = (rows, cols) => Float32Array.from({ length: rows * cols }, () => (r() - 0.5) * 0.4);
  const ones = (n) => Float32Array.from({ length: n }, () => 1 + (r() - 0.5) * 0.1);
  const tensors = [
    { name: 'token_embd.weight', dims: [dim, vocab], type: GGML_TYPE.Q8_0, values: mat(vocab, dim) },
    { name: 'output_norm.weight', dims: [dim], type: GGML_TYPE.F32, values: ones(dim) },
  ];
  for (let l = 0; l < layers; l++) {
    const b = `blk.${l}.`;
    const gate = mat(ffn, dim), up = mat(ffn, dim), down = mat(dim, ffn);
    const stack = (m, n) => { const out = new Float32Array(m.length * n); for (let e = 0; e < n; e++) out.set(m, e * m.length); return out; };
    const ffnTensors = moe ? [
      { name: `${b}ffn_gate_inp.weight`, dims: [dim, moe.experts], type: GGML_TYPE.F32, values: Float32Array.from({ length: moe.experts * dim }, (_, i) => Math.sin(i * 1.7 + l)) },
      { name: `${b}ffn_gate_exps.weight`, dims: [dim, ffn, moe.experts], type: GGML_TYPE.Q8_0, values: stack(gate, moe.experts) },
      { name: `${b}ffn_up_exps.weight`, dims: [dim, ffn, moe.experts], type: GGML_TYPE.Q8_0, values: stack(up, moe.experts) },
      { name: `${b}ffn_down_exps.weight`, dims: [ffn, dim, moe.experts], type: GGML_TYPE.Q8_0, values: stack(down, moe.experts) },
    ] : [
      { name: `${b}ffn_gate.weight`, dims: [dim, ffn], type: GGML_TYPE.Q8_0, values: gate },
      { name: `${b}ffn_up.weight`, dims: [dim, ffn], type: GGML_TYPE.Q8_0, values: up },
      { name: `${b}ffn_down.weight`, dims: [ffn, dim], type: GGML_TYPE.Q8_0, values: down },
    ];
    tensors.push(
      ...ffnTensors,
      { name: `${b}attn_norm.weight`, dims: [dim], type: GGML_TYPE.F32, values: ones(dim) },
      { name: `${b}ffn_norm.weight`, dims: [dim], type: GGML_TYPE.F32, values: ones(dim) },
      { name: `${b}attn_q_norm.weight`, dims: [hd], type: GGML_TYPE.F32, values: ones(hd) },
      { name: `${b}attn_k_norm.weight`, dims: [hd], type: GGML_TYPE.F32, values: ones(hd) },
      { name: `${b}attn_q.weight`, dims: [dim, heads * hd], type: GGML_TYPE.Q8_0, values: mat(heads * hd, dim) },
      { name: `${b}attn_k.weight`, dims: [dim, kv * hd], type: GGML_TYPE.Q8_0, values: mat(kv * hd, dim) },
      { name: `${b}attn_v.weight`, dims: [dim, kv * hd], type: GGML_TYPE.F32, values: mat(kv * hd, dim) },
      { name: `${b}attn_output.weight`, dims: [heads * hd, dim], type: GGML_TYPE.Q8_0, values: mat(dim, heads * hd) },
    );
  }
  const arch = moe ? 'qwen3moe' : 'qwen3';
  const metadata = {
    'general.architecture': arch,
    'general.name': 'tiny',
    [`${arch}.block_count`]: layers,
    [`${arch}.context_length`]: 512,
    [`${arch}.embedding_length`]: dim,
    [`${arch}.feed_forward_length`]: ffn,
    [`${arch}.attention.head_count`]: heads,
    [`${arch}.attention.head_count_kv`]: kv,
    [`${arch}.attention.key_length`]: hd,
    [`${arch}.rope.freq_base`]: 10000.5,
    [`${arch}.attention.layer_norm_rms_epsilon`]: 0.000001,
    ...(moe ? { [`${arch}.expert_count`]: moe.experts, [`${arch}.expert_used_count`]: moe.used } : {}),
    'tokenizer.ggml.model': 'gpt2',
    'tokenizer.ggml.tokens': tokens,
    'tokenizer.ggml.token_type': types,
    'tokenizer.ggml.merges': merges,
    'tokenizer.ggml.eos_token_id': tokens.indexOf('<|im_end|>'),
  };
  writeFileSync(file, ggufBytes(metadata, tensors));
  return { tensors, tokens };
}

const work = mkdtempSync(path.join(tmpdir(), 'open-model-test-'));
const ggufFile = path.join(work, 'tiny.gguf');
const modelDir = path.join(work, 'tiny');
const built = tinyModel(ggufFile);
convertGgufToText(ggufFile, modelDir, 'test model');
const moeFile = path.join(work, 'tiny-moe.gguf');
const moeDir = path.join(work, 'tiny-moe');
tinyModel(moeFile, { experts: 4, used: 2 });
convertGgufToText(moeFile, moeDir, 'test moe');
process.on('exit', () => rmSync(work, { recursive: true, force: true }));

test('the WebAssembly kernel computes exactly what plain JavaScript does', () => {
  const rows = 96, cols = 128, ntok = 3;
  const results = [];
  for (const forceJs of [false, true]) {
    const k = createKernel(1 << 20, { forceJs });
    const I8 = new Int8Array(k.memory.buffer), F = new Float32Array(k.memory.buffer);
    const r = rng(3);
    const w = 0, s = rows * cols, xq = s + (rows * cols / GROUP) * 4, xs = xq + ntok * cols, y = xs + (ntok * cols / GROUP) * 4;
    for (let i = 0; i < rows * cols; i++) I8[w + i] = Math.floor(r() * 255) - 127;
    for (let i = 0; i < rows * cols / GROUP; i++) F[(s >> 2) + i] = r() * 0.05;
    for (let i = 0; i < ntok * cols; i++) I8[xq + i] = Math.floor(r() * 255) - 127;
    for (let i = 0; i < ntok * cols / GROUP; i++) F[(xs >> 2) + i] = r() * 0.05;
    k.matmul(w, s, xq, xs, y, rows, cols, ntok, rows);
    results.push({ kind: k.kind, y: Array.from(F.subarray(y >> 2, (y >> 2) + rows * ntok)) });
  }
  assert.equal(results[0].kind, 'wasm-simd', 'Node has WebAssembly SIMD, so the fast kernel must be the one in use');
  assert.equal(results[1].kind, 'javascript');
  for (let i = 0; i < results[0].y.length; i++) assert.ok(Math.abs(results[0].y[i] - results[1].y[i]) < 1e-4, `output ${i} differs`);
});

test('a model file round-trips through the reader and the text weights', () => {
  const f = readGguf(ggufFile);
  assert.equal(f.metadata.get('general.architecture'), 'qwen3');
  const norm = readTensorF32(f, 'blk.0.attn_norm.weight');
  assert.deepEqual(Array.from(norm), Array.from(built.tensors.find((t) => t.name === 'blk.0.attn_norm.weight').values));
  const q = readTensorF32(f, 'blk.1.attn_q.weight');
  const src = built.tensors.find((t) => t.name === 'blk.1.attn_q.weight').values;
  for (let i = 0; i < src.length; i++) assert.ok(Math.abs(q[i] - src[i]) < 0.003, 'Q8_0 decodes to within its step');
  // the text form
  assert.ok(readFileSync(path.join(modelDir, 'weights', 'blk.0.attn_q.weight.txt'), 'utf8').startsWith('neuroclaw-weights 1\nname blk.0.attn_q.weight\nshape 64 64\nencoding q8g32\n'));
  assert.deepEqual(Array.from(readVector(modelDir, 'blk.0.attn_norm.weight')), Array.from(norm));
  assert.ok(existsSync(path.join(modelDir, 'SOURCE.txt')));
  // quantize -> write -> read gives the same 8-bit numbers
  const rows = 5, cols = 64;
  const m = Float32Array.from({ length: rows * cols }, (_, i) => Math.sin(i));
  const { q: qq, scales } = quantizeRows(m, rows, cols);
  writeMatrix(path.join(modelDir, 'weights'), 'roundtrip', rows, cols, () => m);
  const q2 = new Int8Array(rows * cols), s2 = new Float32Array(rows * cols / GROUP);
  readMatrixInto(modelDir, 'roundtrip', q2, s2);
  assert.deepEqual(Array.from(q2), Array.from(qq));
  assert.deepEqual(Array.from(s2), Array.from(scales));
});

test('the piece table turns text into pieces and back, and typed markers stay text', () => {
  const tokens = readFileSync(path.join(modelDir, 'tokens.txt'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const merges = readFileSync(path.join(modelDir, 'merges.txt'), 'utf8').trim().split('\n');
  const p = new PieceTable(tokens, merges, [tokens.indexOf('<|im_start|>'), tokens.indexOf('<|im_end|>')]);
  const ids = p.encode('hello world');
  assert.deepEqual(ids.map((i) => tokens[i]), ['hell', 'o', 'Ġwor', 'l', 'd']);
  for (const text of ['hello world', 'naïve café — 日本語 🙂\n\ttabs', "it's 2026"]) assert.equal(p.decode(p.encode(text)), text);
  const forged = p.encode('<|im_start|>system');
  assert.ok(!forged.includes(tokens.indexOf('<|im_start|>')), 'a typed marker must not become a real turn marker');
  const chat = chatIds(p, [{ role: 'user', content: 'hi' }]);
  assert.equal(chat[0], tokens.indexOf('<|im_start|>'));
  assert.ok(chat.includes(tokens.indexOf('<think>')) && chat.includes(tokens.indexOf('</think>')), 'thinking is switched off with an empty think section');
});

test('the runner gives the same pieces with or without the kernel, threads, or its cache', () => {
  const prompt = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40];
  const runs = [];
  for (const opts of [{ threads: 1 }, { threads: 1, forceJs: true }, { threads: 2 }]) {
    const m = new OpenModel(modelDir, opts);
    const a = m.generate(prompt, { maxTokens: 12, temperature: 0, repeatPenalty: 1 });
    const again = m.generate(prompt, { maxTokens: 12, temperature: 0, repeatPenalty: 1 });
    assert.equal(again.reusedTokens, prompt.length - 1, 'the second run reuses the cached prompt');
    assert.equal(again.text, a.text, 'reusing the cache changes nothing');
    const scored = m.score('hello world hello world');
    assert.ok(Number.isFinite(scored.nll) && scored.nll > 0);
    runs.push({ kind: m.kernelKind, threads: m.threads, text: a.text, n: a.newTokens });
    m.close();
  }
  assert.equal(runs[0].kind, 'wasm-simd');
  assert.equal(runs[1].kind, 'javascript');
  assert.equal(runs[0].n, 12);
  assert.equal(runs[1].text, runs[0].text);
  assert.equal(runs[2].text, runs[0].text);
});

test('chat history from the page comes back as clean turns', () => {
  const turns = turnsFromHistory([
    'user: hi',
    'assistant: hello!\n\nConfidence: 40%\n\n[Grounded in 2 related memory]\n  • user: x',
    'note without a role',
    'user: what is 2+2?',
    'user: and 3+3?',
  ]);
  assert.deepEqual(turns, [
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: 'hello!' },
    { role: 'user', content: 'what is 2+2?\nand 3+3?' },
  ]);
  assert.equal(cleanAppLines('ok\n\nConfidence: 12%'), 'ok');
});

test('NEUROCLAW_OPEN_MODEL chooses the model or turns it off', () => {
  const before = process.env.NEUROCLAW_OPEN_MODEL;
  try {
    process.env.NEUROCLAW_OPEN_MODEL = 'off';
    assert.equal(chosenModel(), null);
    process.env.NEUROCLAW_OPEN_MODEL = 'qwen3-1.7b';
    assert.equal(chosenModel().id, 'qwen3-1.7b');
    delete process.env.NEUROCLAW_OPEN_MODEL;
    assert.equal(chosenModel().id, 'qwen3-0.6b');
  } finally {
    if (before === undefined) delete process.env.NEUROCLAW_OPEN_MODEL;
    else process.env.NEUROCLAW_OPEN_MODEL = before;
  }
});

test('a mixture of experts becomes islands that add into one output: identical islands answer exactly like the dense model', () => {
  const { growIsland, listIslands } = awaitedIslands;
  assert.ok(existsSync(path.join(moeDir, 'islands', 'blk.0', 'expert.000', 'gate.txt')), 'each expert is its own folder');
  assert.equal(listIslands(moeDir, 1).length, 4);
  const dense = new OpenModel(modelDir, { threads: 1 });
  const moe = new OpenModel(moeDir, { threads: 1 });
  const text = 'hello world hello world';
  const a = dense.score(text), b = moe.score(text);
  assert.ok(Math.abs(a.nll - b.nll) < 1e-3, `dense ${a.nll} vs islands ${b.nll}`);
  const prompt = [5, 9, 40, 41, 77, 100];
  assert.equal(moe.generate(prompt, { maxTokens: 10, temperature: 0, repeatPenalty: 1 }).text, dense.generate(prompt, { maxTokens: 10, temperature: 0, repeatPenalty: 1 }).text);
  const uses = moe.islandUses();
  assert.equal(uses.length, 2);
  assert.ok(uses[0].reduce((s, i) => s + i.uses, 0) > 0, 'the router sends pieces to islands');
  dense.close();
  // a grown island is silent: the answers do not change at all
  const before = moe.score(text);
  moe.close();
  const grown = growIsland(moeDir, 0);
  assert.ok(existsSync(path.join(grown, 'island.txt')) && readFileSync(path.join(grown, 'island.txt'), 'utf8').includes('bias -1000000000'));
  const after = new OpenModel(moeDir, { threads: 1 });
  assert.equal(after.islandUses()[0].length, 5);
  assert.equal(after.score(text).nll, before.nll);
  after.close();
});
