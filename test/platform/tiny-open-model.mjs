/**
 * A tiny random Qwen3-shaped model written as a GGUF file, for tests that need
 * the open-model runner without downloading anything. Copied from
 * open-model.test.mjs (test only), with one addition: `moe.distinct` gives
 * each expert its own random weights instead of copies of one.
 */
import { writeFileSync } from 'node:fs';
import { dist } from './helpers.mjs';

const { GGML_TYPE } = await import(dist('models && skills/core/open-model/gguf.js'));

/** Deterministic pseudo-random numbers. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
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

export function tinyModel(file, moe = null) {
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
    const stack = (m, n) => { const out = new Float32Array(m.length * n); for (let e = 0; e < n; e++) out.set(moe && moe.distinct && e > 0 ? m.map(() => (r() - 0.5) * 0.4) : m, e * m.length); return out; };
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
