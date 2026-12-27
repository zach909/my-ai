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
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dist } from './helpers.mjs';

const { createKernel, GROUP } = await import(dist('models && skills/core/open-model/kernel.js'));
const { loadNativeAddon, nativeAddonError } = await import(dist('models && skills/core/open-model/native-addon.js'));
// The Rust kernel is built with rustc the first time it is needed; without rustc the WebAssembly one stands in.
const NATIVE = loadNativeAddon() ? loadNativeAddon().kind() : null;
if (!NATIVE) console.log(`# Rust kernel not in use: ${nativeAddonError()}`);
const { readGguf, readTensorF32, GGML_TYPE } = await import(dist('models && skills/core/open-model/gguf.js'));
const { convertGgufToText, readVector, quantizeRows, writeMatrix, readMatrixInto } = await import(dist('models && skills/core/open-model/text-weights.js'));
const { PieceTable } = await import(dist('models && skills/core/open-model/tokenizer.js'));
const { OpenModel } = await import(dist('models && skills/core/open-model/model.js'));
const { chatIds } = await import(dist('models && skills/core/open-model/chat-format.js'));
const { turnsFromHistory, cleanAppLines, chosenModel } = await import(dist('models && skills/core/open-model/open-brain.js'));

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

/** A tiny random Qwen3-shaped model, as a GGUF file. With `moe`, the same model with its feed-forward copied into `moe.experts` identical experts. */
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

test('the Rust and WebAssembly kernels compute exactly what plain JavaScript does', () => {
  const rows = 97, cols = 128, ntok = 3;
  const results = [];
  for (const opts of [{ wasm: true }, { forceJs: true }, {}]) {
    const k = createKernel(1 << 20, opts);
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
  // The default is the Rust kernel when it built, and it matches WebAssembly bit for bit.
  assert.equal(results[2].kind, NATIVE ?? 'wasm-simd');
  assert.deepEqual(results[2].y, results[0].y, 'the Rust kernel gives exactly the WebAssembly results');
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
  for (const opts of [{ threads: 1, wasm: true }, { threads: 1, forceJs: true }, { threads: 2, wasm: true }, { threads: 1 }, { threads: 3 }]) {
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
  // the default kernel (Rust when it built), alone and split across helper threads
  assert.equal(runs[3].kind, NATIVE ?? 'wasm-simd');
  assert.equal(runs[3].text, runs[0].text);
  assert.equal(runs[4].text, runs[0].text);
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

test('nothing configured: only the own network answers; Settings or NEUROCLAW_OPEN_MODEL choose Kimi', () => {
  const before = process.env.NEUROCLAW_OPEN_MODEL, dataBefore = process.env.CORONA_DATA_DIR, data = mkdtempSync(path.join(tmpdir(), 'nc-brain-'));
  const settings = (text) => { mkdirSync(path.join(data, 'config'), { recursive: true }); writeFileSync(path.join(data, 'config', 'settings.json'), text); };
  try {
    process.env.CORONA_DATA_DIR = data;
    process.env.NEUROCLAW_OPEN_MODEL = 'off';
    assert.equal(chosenModel(), null);
    process.env.NEUROCLAW_OPEN_MODEL = 'qwen3-1.7b';
    assert.equal(chosenModel().id, 'qwen3-1.7b');
    delete process.env.NEUROCLAW_OPEN_MODEL;
    assert.equal(chosenModel(), null);
    settings('{"model":{"brain":"own"}}'); assert.equal(chosenModel(), null);
    settings('{ broken'); assert.equal(chosenModel(), null);
    settings('{"model":{"brain":"kimi"}}'); assert.equal(chosenModel().id, 'kimi-best');
    process.env.NEUROCLAW_OPEN_MODEL = 'off';
    assert.equal(chosenModel(), null, 'the flag wins');
  } finally {
    if (dataBefore === undefined) delete process.env.CORONA_DATA_DIR;
    else process.env.CORONA_DATA_DIR = dataBefore;
    rmSync(data, { recursive: true, force: true });
    if (before === undefined) delete process.env.NEUROCLAW_OPEN_MODEL;
    else process.env.NEUROCLAW_OPEN_MODEL = before;
  }
});

test('each expert becomes an island in its own folder, and identical islands answer exactly like the dense model', () => {
  assert.ok(existsSync(path.join(moeDir, 'islands', 'blk.0', 'expert.000', 'gate.txt')), 'each expert is its own island folder');
  assert.ok(existsSync(path.join(moeDir, 'islands', 'blk.1', 'expert.003', 'island.txt')));
  const dense = new OpenModel(modelDir, { threads: 1 });
  const moe = new OpenModel(moeDir, { threads: 1 });
  const text = 'hello world hello world';
  const a = dense.score(text), b = moe.score(text);
  assert.ok(Math.abs(a.nll - b.nll) < 1e-3, `dense ${a.nll} vs experts ${b.nll}`);
  const prompt = [5, 9, 40, 41, 77, 100];
  assert.equal(moe.generate(prompt, { maxTokens: 10, temperature: 0, repeatPenalty: 1 }).text, dense.generate(prompt, { maxTokens: 10, temperature: 0, repeatPenalty: 1 }).text);
  const uses = moe.islandUses();
  assert.equal(uses.length, 2);
  assert.equal(uses[0].length, 4);
  assert.ok(uses[0].reduce((s, i) => s + i.uses, 0) > 0, 'the router sends pieces to islands');
  dense.close();
  moe.close();
});

// ---- Kimi: read safetensors by byte range while downloading, shrink as it arrives ----

const { readSafetensorsHeader, fileSource, dequantMxfp4, floatToHalf, halfToFloat, FP4_VALUES } = await import(dist('models && skills/core/open-model/safetensors.js'));
const { convertKimi, kimiTarget } = await import(dist('models && skills/core/open-model/kimi-convert.js'));
const { readMatrixFileInto } = await import(dist('models && skills/core/open-model/text-weights.js'));

/** A safetensors file from [{name, dtype, shape, bytes}]. */
function safetensors(file, tensors) {
  const header = {};
  let at = 0;
  for (const t of tensors) { header[t.name] = { dtype: t.dtype, shape: t.shape, data_offsets: [at, at + t.bytes.length] }; at += t.bytes.length; }
  const json = Buffer.from(JSON.stringify(header));
  const len = Buffer.alloc(8); len.writeBigUInt64LE(BigInt(json.length));
  writeFileSync(file, Buffer.concat([len, json, ...tensors.map((t) => Buffer.from(t.bytes.buffer, t.bytes.byteOffset, t.bytes.byteLength))]));
}
function bf16(values) {
  const f = Float32Array.from(values), u = new Uint32Array(f.buffer), out = new Uint16Array(f.length);
  for (let i = 0; i < f.length; i++) out[i] = u[i] >>> 16;
  return new Uint8Array(out.buffer);
}
function mxfp4(rows, cols, rand) {
  const packed = new Uint8Array(rows * cols / 2), scales = new Uint8Array(rows * cols / 32);
  for (let i = 0; i < packed.length; i++) packed[i] = Math.floor(rand() * 256);
  for (let i = 0; i < scales.length; i++) scales[i] = 120 + Math.floor(rand() * 6);
  return { packed, scales };
}

test('float16 and 4-bit float helpers are exact where they should be', () => {
  for (const x of [0, 1, -2.5, 65504, 3.140625, 2 ** -24]) assert.equal(halfToFloat(floatToHalf(x)), x);
  assert.ok(Math.abs(halfToFloat(floatToHalf(0.0001)) - 0.0001) < 1e-7);
  assert.equal(halfToFloat(floatToHalf(1.5)), 1.5);
  assert.equal(halfToFloat(floatToHalf(-0.375)), -0.375);
  const v = dequantMxfp4(Uint8Array.from([0x21, 0xf9]), Uint8Array.from([128]), 1, 32);
  assert.deepEqual([...v.slice(0, 4)], [1, 2, -1, -12]); // low half first; 2^(128-127)=2
});

test('Kimi converter: pulls tensors by byte range over HTTP, keeps experts as islands, and carries on after a stop', async () => {
  const { createServer } = await import('node:http');
  const root = mkdtempSync(path.join(tmpdir(), 'kimi-src-'));
  const out = mkdtempSync(path.join(tmpdir(), 'kimi-out-'));
  const rand = rng(7);
  const R = 64, C = 128;
  const g0 = mxfp4(R, C, rand), u0 = mxfp4(R, C, rand), d0 = mxfp4(C, R, rand), g1 = mxfp4(R, C, rand);
  const qproj = Array.from({ length: 96 * 64 }, () => rand() - 0.5);
  const P = 'language_model.model.layers';
  safetensors(path.join(root, 'model-00001-of-00002.safetensors'), [
    { name: 'language_model.model.embed_tokens.weight', dtype: 'BF16', shape: [96, 64], bytes: bf16(qproj) },
    { name: `${P}.0.self_attn.q_proj.weight`, dtype: 'BF16', shape: [96, 64], bytes: bf16(qproj) },
    { name: `${P}.0.input_layernorm.weight`, dtype: 'F32', shape: [64], bytes: new Uint8Array(Float32Array.from({ length: 64 }, (_, i) => i / 8).buffer) },
    { name: `${P}.0.self_attn.q_conv1d.weight`, dtype: 'BF16', shape: [8, 1, 4], bytes: bf16(Array.from({ length: 32 }, (_, i) => i - 16)) },
    { name: 'vision_tower.patch.weight', dtype: 'BF16', shape: [4, 4], bytes: bf16(new Array(16).fill(1)) },
  ]);
  safetensors(path.join(root, 'model-00002-of-00002.safetensors'), [
    { name: `${P}.1.block_sparse_moe.experts.0.w1.weight_packed`, dtype: 'U8', shape: [R, C / 2], bytes: g0.packed },
    { name: `${P}.1.block_sparse_moe.experts.0.w1.weight_scale`, dtype: 'U8', shape: [R, C / 32], bytes: g0.scales },
    { name: `${P}.1.block_sparse_moe.experts.0.w3.weight_packed`, dtype: 'U8', shape: [R, C / 2], bytes: u0.packed },
    { name: `${P}.1.block_sparse_moe.experts.0.w3.weight_scale`, dtype: 'U8', shape: [R, C / 32], bytes: u0.scales },
    { name: `${P}.1.block_sparse_moe.experts.0.w2.weight_packed`, dtype: 'U8', shape: [C, R / 2], bytes: d0.packed },
    { name: `${P}.1.block_sparse_moe.experts.0.w2.weight_scale`, dtype: 'U8', shape: [C, R / 32], bytes: d0.scales },
    { name: `${P}.1.block_sparse_moe.experts.1.w1.weight_packed`, dtype: 'U8', shape: [R, C / 2], bytes: g1.packed },
    { name: `${P}.1.block_sparse_moe.experts.1.w1.weight_scale`, dtype: 'U8', shape: [R, C / 32], bytes: g1.scales },
  ]);
  const weightMap = {};
  for (const f of ['model-00001-of-00002.safetensors', 'model-00002-of-00002.safetensors']) {
    for (const n of (await readSafetensorsHeader(fileSource(path.join(root, f)))).keys()) weightMap[n] = f;
  }
  writeFileSync(path.join(root, 'model.safetensors.index.json'), JSON.stringify({ weight_map: weightMap }));
  writeFileSync(path.join(root, 'config.json'), '{"model_type":"kimi_k31"}');
  writeFileSync(path.join(root, 'tiktoken.model'), 'IQ== 0\n');

  // A server that answers byte ranges, like the one the weights are published on.
  let ranged = 0, whole = 0;
  const server = createServer((req, res) => {
    const file = path.join(root, decodeURIComponent(req.url.slice(1)));
    if (!existsSync(file)) { res.writeHead(404); res.end(); return; }
    const data = readFileSync(file);
    const m = /bytes=(\d+)-(\d+)/.exec(req.headers.range ?? '');
    if (m) { ranged++; const a = Number(m[1]), b = Math.min(Number(m[2]), data.length - 1); res.writeHead(206, { 'content-length': b - a + 1 }); res.end(data.subarray(a, b + 1)); }
    else { whole++; res.writeHead(200); res.end(data); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const source = `http://127.0.0.1:${server.address().port}/`;
  try {
    assert.equal(kimiTarget('vision_tower.patch.weight'), null);
    assert.deepEqual(kimiTarget(`${P}.3.block_sparse_moe.experts.12.w2.weight_scale`), { kind: 'expert', layer: 3, expert: 12, part: 'down', field: 'scale' });

    // A trial run of layer 1 only, then everything: the second run does not fetch layer 1 again.
    const first = await convertKimi({ source, out, layers: [1], experts: 'mx4' });
    assert.equal(first.done, false);
    assert.equal(first.tensorsWritten, 5); // the embedding (outside any layer), gate/up/down of island 0, gate of island 1
    const isl0 = path.join(out, 'islands', 'blk.1', 'expert.000');
    assert.ok(existsSync(path.join(isl0, 'island.txt')));

    // mx4 keeps Kimi's numbers bit for bit.
    const q = new Int8Array(R * C), s = new Float32Array(R * C / 32);
    readMatrixFileInto(path.join(isl0, 'gate.txt'), q, s);
    const want = dequantMxfp4(g0.packed, g0.scales, R, C);
    for (let i = 0; i < want.length; i++) assert.ok(q[i] * s[i >> 5] === want[i], `value ${i}`);

    const requestsBefore = ranged;
    const second = await convertKimi({ source, out });
    assert.equal(second.done, true);
    assert.ok(existsSync(path.join(out, 'CONVERTED.txt')));
    assert.equal(second.tensorsSkipped, 5, 'what is already written is not fetched again');
    assert.ok(!existsSync(path.join(out, 'weights', 'patch.weight.txt')) && !existsSync(path.join(out, 'weights', 'vision_tower.patch.weight.txt')), 'the picture parts are left out');
    // Only the first file was read this time (its header, then one window of tensors).
    assert.ok(ranged - requestsBefore <= 3, `${ranged - requestsBefore} range requests`);
    assert.equal(readVector(out, 'blk.0.input_layernorm.weight')[8], 1);
    assert.equal(readVector(out, 'blk.0.self_attn.q_conv1d.weight').length, 32);
    const qp = new Int8Array(96 * 64), qs = new Float32Array(96 * 2);
    readMatrixInto(out, 'blk.0.self_attn.q_proj.weight', qp, qs);
    for (let i = 0; i < qp.length; i++) assert.ok(Math.abs(qp[i] * qs[i >> 5] - qproj[i]) < 0.01);
    assert.ok(readFileSync(path.join(out, 'tiktoken.model'), 'utf8').startsWith('IQ=='), 'the piece table is copied as text');

    // 2-bit islands: smaller, and close to Kimi's numbers.
    const out2 = mkdtempSync(path.join(tmpdir(), 'kimi-q2-'));
    await convertKimi({ source, out: out2, experts: 'q2', layers: [1] });
    const gate2 = path.join(out2, 'islands', 'blk.1', 'expert.000', 'gate.txt');
    readMatrixFileInto(gate2, q, s);
    let err = 0, ref = 0;
    for (let i = 0; i < want.length; i++) { err += (q[i] * s[i >> 5] - want[i]) ** 2; ref += want[i] ** 2; }
    assert.ok(err / ref < 0.25, `2-bit relative error ${err / ref}`);
    assert.ok(readFileSync(gate2).length < readFileSync(path.join(isl0, 'gate.txt')).length * 0.8, '2-bit files are smaller');
    rmSync(out2, { recursive: true, force: true });
  } finally {
    server.close();
    rmSync(root, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  }
});

// ---- Net skills and the repeat loop ----

const { makeNetSkill, listNetSkills, attachNetSkills, setNetSkillEnabled, trainIsland, NetSkill } = await import(dist('models && skills/core/open-model/net-skills.js'));

test('the output layer gradient matches a numerical one', () => {
  const m = new OpenModel(modelDir, { threads: 1, forceJs: true });
  const ids = m.pieces.encode('hello world hello');
  const h = m.hiddenStates(ids)[1];
  const { loss, dh } = m.headLoss(h, ids[2], true);
  const k = 3, eps = 1e-2;
  const hp = h.slice(); hp[k] += eps;
  const hm = h.slice(); hm[k] -= eps;
  const num = (m.headLoss(hp, ids[2], false).loss - m.headLoss(hm, ids[2], false).loss) / (2 * eps);
  assert.ok(Number.isFinite(loss));
  assert.ok(Math.abs(num - dh[k]) < 0.05 * Math.max(1, Math.abs(num)), `numerical ${num} vs ${dh[k]}`);
  m.close();
});

test('a new net skill changes nothing until trained; the repeat loop installs it only when held-out text gets better', () => {
  const m = new OpenModel(modelDir, { threads: 1 });
  const text = 'world hello world';
  const before = m.score(text).nll;
  m.netSkills = [new NetSkill({ name: 'blank', enabled: true, dim: m.config.dim, hidden: 8, baseLoss: 0, skillLoss: 0, rounds: 0, made: '', about: '' })];
  assert.equal(m.score(text).nll, before, 'an untrained skill adds nothing');
  m.netSkills = [];

  const train = Array.from({ length: 6 }, () => 'hello world hello world hello world');
  const r = makeNetSkill(m, modelDir, { name: 'Hello World', train, heldOut: ['hello world hello world'], general: ['world world', 'hello'], hidden: 16 }, { rounds: 4, passes: 3, lr: 1e-2, minGain: 0 });
  assert.ok(r.rounds.length > 0);
  if (r.kept) {
    assert.ok(r.finalLoss < r.baseLoss);
    assert.deepEqual(listNetSkills(modelDir).map((s) => s.info.name), ['Hello World']);
    // switched off: the model answers exactly as before
    assert.ok(setNetSkillEnabled(modelDir, 'Hello World', false));
    attachNetSkills(m, modelDir);
    assert.equal(m.score(text).nll, before);
  } else {
    assert.equal(listNetSkills(modelDir).length, 0, 'a skill that did not help is not installed');
  }
  m.close();
});

test('an island of the last layer trains on its own and is kept only if held-out text gets better', () => {
  const m = new OpenModel(moeDir, { threads: 1 });
  const uses = m.islandUses();
  const last = uses[uses.length - 1];
  const busiest = [...last].sort((a, b) => b.uses - a.uses)[0]?.index ?? m.lastLayerIslands()[0];
  const train = Array.from({ length: 4 }, () => 'hello world hello world hello world');
  const downFile = path.join(moeDir, 'islands', `blk.${uses.length - 1}`, `expert.${String(busiest).padStart(3, '0')}`, 'down.txt');
  const before = readFileSync(downFile, 'utf8');
  const r = trainIsland(m, busiest, { train, heldOut: ['hello world hello world'] }, { rounds: 3, passes: 2, lr: 5e-3, minGain: 0 });
  assert.ok(r.uses > 0, 'the island answered somewhere in the training text');
  if (r.kept) assert.notEqual(readFileSync(downFile, 'utf8'), before, 'a kept island is saved');
  else assert.equal(readFileSync(downFile, 'utf8'), before, 'an island that did not get better is left as it was');
  m.close();
});

test('things the person says about themselves become notes for a net skill; questions and requests do not', async () => {
  const { noteFromMessage } = await import(dist('models && skills/core/open-model/open-brain.js'));
  assert.equal(noteFromMessage('My dog is called Pickle'), 'Your dog is called Pickle.');
  assert.equal(noteFromMessage('Remember that I live in Brighton'), 'You live in Brighton.');
  assert.equal(noteFromMessage('What is my dog called?'), null);
  assert.equal(noteFromMessage('Write me a poem about my cat'), null);
  assert.equal(noteFromMessage('The sky is blue'), null);
});

test("Kimi's piece table: its word pattern, merges by rank, and K3's message format", async () => {
  const { RankTable, kimiChatIds, KIMI_SPLIT } = await import(dist('models && skills/core/open-model/kimi-tokenizer.js'));
  assert.deepEqual([..."Hello world's 12345 你好世界 ok!!\n\n  x".matchAll(KIMI_SPLIT)].map((m) => m[0]),
    ['Hello', " world's", ' ', '123', '45', ' ', '你好世界', ' ok', '!!\n\n', ' ', ' x']);
  const lines = [];
  for (let b = 0; b < 256; b++) lines.push(`${Buffer.from([b]).toString('base64')} ${b}`);
  for (const s of ['he', 'll', 'hell', 'hello', ' w', 'or', ' wor']) lines.push(`${Buffer.from(s).toString('base64')} ${lines.length}`);
  const t = new RankTable(lines.join('\n'), { '<|open|>': 300, '<|close|>': 301, '<|sep|>': 302, '<|end_of_msg|>': 303 });
  const ids = t.encode('hello world <|open|>');
  assert.deepEqual(ids.slice(0, 4), [259, 262, 108, 100], 'hello, " wor", l, d');
  assert.ok(!ids.includes(300), 'a typed marker stays plain text');
  assert.equal(t.decode(ids), 'hello world <|open|>');
  assert.equal(t.decode(kimiChatIds(t, [{ role: 'user', content: 'hello' }])),
    '<|open|>message role="user"<|sep|>hello<|close|>message<|sep|><|end_of_msg|><|open|>message role="assistant"<|sep|><|open|>response<|sep|>');
});

test('Kimi: the expert format is picked from the free disk, a started run keeps its format, and a downloaded Kimi is the chosen AI', async () => {
  const { chooseExpertFormat, convertKimi: convert } = await import(dist('models && skills/core/open-model/kimi-convert.js'));
  const { chosenModel: choose, OpenBrain, KIMI_ID, KIMI_RUNS } = await import(dist('models && skills/core/open-model/open-brain.js'));
  const pick = chooseExpertFormat(tmpdir());
  assert.ok(pick.freeBytes > 0 && pick.memoryBytes > 0);
  assert.equal(pick.format, pick.freeBytes >= 2.02e12 * 1.05 ? 'mx4' : pick.freeBytes >= 1.22e12 * 1.05 ? 'q2' : null);
  assert.ok(pick.why.includes('TB'));
  // a run that started as q2 stays q2 even when asked for auto
  const out = mkdtempSync(path.join(tmpdir(), 'kimi-resume-'));
  writeFileSync(path.join(out, 'SOURCE.txt'), 'routed experts kept as q2\n');
  await assert.rejects(convert({ source: path.join(out, 'nowhere'), out }), /ENOENT|no such file/);
  rmSync(out, { recursive: true, force: true });

  const before = { data: process.env.CORONA_DATA_DIR, model: process.env.NEUROCLAW_OPEN_MODEL };
  const data = mkdtempSync(path.join(tmpdir(), 'nc-data-'));
  try {
    process.env.CORONA_DATA_DIR = data;
    delete process.env.NEUROCLAW_OPEN_MODEL;
    mkdirSync(path.join(data, 'config'));
    writeFileSync(path.join(data, 'config', 'settings.json'), '{"model":{"brain":"kimi"}}');
    assert.equal(choose().id, 'kimi-best', 'no Kimi yet: the best Kimi this computer holds is got (never Qwen)');
    assert.equal(new OpenBrain().getStatus().model, 'kimi-best');
    const kdir = path.join(data, 'open-models', KIMI_ID);
    mkdirSync(kdir, { recursive: true });
    writeFileSync(path.join(kdir, 'CONVERTED.txt'), 'done\n');
    assert.equal(choose().id, KIMI_RUNS ? KIMI_ID : 'kimi-best', 'K3.1 Pro downloaded: the AI once its layers run');
    process.env.NEUROCLAW_OPEN_MODEL = 'kimi';
    const status = new OpenBrain().getStatus();
    assert.equal(status.kimi.downloaded, true);
    if (!KIMI_RUNS) { assert.match(status.kimi.note, /best Kimi that runs answers/); assert.equal(status.model, 'kimi-best'); }
    delete process.env.NEUROCLAW_OPEN_MODEL;
    const mdir = path.join(data, 'open-models', 'moonlight-16b');
    mkdirSync(mdir, { recursive: true });
    writeFileSync(path.join(mdir, 'CONVERTED.txt'), 'done\n');
    assert.equal(choose().id, 'moonlight-16b', 'a Kimi that is here is the AI');
    process.env.NEUROCLAW_OPEN_MODEL = 'qwen3-1.7b';
    assert.equal(choose().id, 'qwen3-1.7b', 'a model named by hand still wins');
  } finally {
    for (const [k, v] of [['CORONA_DATA_DIR', before.data], ['NEUROCLAW_OPEN_MODEL', before.model]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    rmSync(data, { recursive: true, force: true });
  }
});

test('several AIs writing at once on one model write exactly what each writes alone (batch-decode.ts)', () => {
  const prompts = [[1, 2, 3, 4, 5], [9, 40, 41, 77, 100, 3, 3, 8, 12, 60, 61], [7], [5, 9, 40, 41, 77, 100]];
  for (const [dir, threads] of [[modelDir, 1], [modelDir, 3], [moeDir, 2]]) {
    const m = new OpenModel(dir, { threads });
    try {
      const greedy = prompts.map(() => ({ maxTokens: 9, temperature: 0 }));
      const sampled = prompts.map((_, i) => ({ maxTokens: 7, temperature: 0.9, seed: 11 + i }));
      for (const opts of [greedy, sampled]) {
        const alone = prompts.map((p, i) => m.generate(p, opts[i]));
        m.resetCache();
        const many = m.generateMany(prompts, opts);
        assert.deepEqual(many.map((r) => r.text), alone.map((r) => r.text), `${dir} threads ${threads}`);
        assert.deepEqual(many.map((r) => r.newTokens), alone.map((r) => r.newTokens));
      }
      // the model's own conversation cache is left as it was
      const p = prompts[1];
      m.generate(p, { maxTokens: 3, temperature: 0 });
      m.generateMany([prompts[0], prompts[2]], [{ maxTokens: 3, temperature: 0 }, { maxTokens: 3, temperature: 0 }]);
      assert.equal(m.generate(p, { maxTokens: 3, temperature: 0 }).reusedTokens, p.length - 1);
      // more AIs than one step holds still all get their reply
      const ten = Array.from({ length: 10 }, (_, i) => [i + 1, i + 2, i + 3]);
      const r = m.generateMany(ten, ten.map(() => ({ maxTokens: 4, temperature: 0 })));
      assert.equal(r.length, 10);
      assert.equal(r[9].text, m.generate(ten[9], { maxTokens: 4, temperature: 0 }).text);
    } finally { m.close(); }
  }
});

test('with NEUROCLAW_PARALLEL_AI=on, hive agents asking at once are written together by the model thread, each reply the same as alone', async () => {
  const { OpenBrain } = await import(dist('models && skills/core/open-model/open-brain.js'));
  const { runAsAi } = await import(dist('models && skills/core/ai-lane.js'));
  const saved = { model: process.env.NEUROCLAW_OPEN_MODEL, par: process.env.NEUROCLAW_PARALLEL_AI, shared: process.env.NEUROCLAW_SHARED_SKILLS };
  process.env.NEUROCLAW_OPEN_MODEL = modelDir;
  process.env.NEUROCLAW_SHARED_SKILLS = 'off';
  const asks = ['hello', 'how are you today', 'a', 'tell me about the sea'].map((q) => [{ role: 'user', content: q }]);
  const o = { maxTokens: 8, temperature: 0, seed: 1 };
  try {
    delete process.env.NEUROCLAW_PARALLEL_AI;
    const one = new OpenBrain();
    assert.ok(await one.prepare({ allowDownload: false }), JSON.stringify(one.getStatus()));
    const alone = [];
    for (const t of asks) alone.push((await one.chat(t, o)).text);
    process.env.NEUROCLAW_PARALLEL_AI = 'on';
    const seen = [];
    const many = await Promise.all(asks.map((t, i) => runAsAi(`agent ${i}`, () => one.chat(t, { ...o, onText: () => seen.push(one.activity()) }))));
    assert.deepEqual(many.map((r) => r.text), alone);
    assert.ok(many.every((r) => r.together === 4), `written together: ${many.map((r) => r.together)}`);
    const names = new Set(seen.flat().map((a) => a.ai));
    assert.ok(names.has('agent 0') && names.has('agent 3'), `who was writing: ${[...names]}`);
    assert.deepEqual(one.activity(), [], 'nobody is writing once all are done');
    await one.close();
  } finally {
    for (const [k, v] of [['NEUROCLAW_OPEN_MODEL', saved.model], ['NEUROCLAW_PARALLEL_AI', saved.par], ['NEUROCLAW_SHARED_SKILLS', saved.shared]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});
