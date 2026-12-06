/**
 * The small Kimi (Moonlight 16B-A3B, DeepSeek V3 layers): a tiny model of the
 * same shape, written as Moonshot publishes it (safetensors, bf16), converted
 * by kimi-convert.ts, run by kimi-model.ts, and checked against a plain float
 * forward pass written the way Moonshot's modeling_deepseek.py does it
 * (keys and values made from the latent, rope by de-interleave then
 * rotate_half). Also: packing into GitHub release parts and getting them back.
 *
 * Needs the built dist/ (node scripts/build-backend.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dist } from './helpers.mjs';

const { convertKimi, kimiTarget } = await import(dist('models && skills/core/open-model/kimi-convert.js'));
const { KimiLinearModel } = await import(dist('models && skills/core/open-model/kimi-model.js'));
const { RankTable, kimiLinearChatIds } = await import(dist('models && skills/core/open-model/kimi-tokenizer.js'));
const { packWeights, parseManifest, getSmallKimi } = await import(dist('models && skills/core/open-model/kimi-get.js'));
const { writeQ4Matrix, readMatrixFileInto } = await import(dist('models && skills/core/open-model/text-weights.js'));

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function bf16Round(f) {
  const u = new Uint32Array(Float32Array.from(f).buffer);
  for (let i = 0; i < u.length; i++) u[i] &= 0xffff0000;
  return new Float32Array(u.buffer);
}
function bf16Bytes(f) {
  const u = new Uint32Array(Float32Array.from(f).buffer), out = new Uint16Array(u.length);
  for (let i = 0; i < u.length; i++) out[i] = u[i] >>> 16;
  return new Uint8Array(out.buffer);
}
function safetensors(file, tensors) {
  const header = {};
  let at = 0;
  for (const t of tensors) { header[t.name] = { dtype: t.dtype, shape: t.shape, data_offsets: [at, at + t.bytes.length] }; at += t.bytes.length; }
  const json = Buffer.from(JSON.stringify(header));
  const len = Buffer.alloc(8); len.writeBigUInt64LE(BigInt(json.length));
  writeFileSync(file, Buffer.concat([len, json, ...tensors.map((t) => Buffer.from(t.bytes.buffer, t.bytes.byteOffset, t.bytes.byteLength))]));
}

const C = {
  architectures: ['DeepseekV3ForCausalLM'], model_type: 'deepseek_v3',
  hidden_size: 64, num_hidden_layers: 3, vocab_size: 300, rms_norm_eps: 1e-5, intermediate_size: 64,
  first_k_dense_replace: 1, n_routed_experts: 4, num_experts_per_tok: 2, moe_intermediate_size: 32, n_shared_experts: 1,
  routed_scaling_factor: 2.446, norm_topk_prob: true, scoring_func: 'sigmoid', topk_method: 'noaux_tc', n_group: 1, topk_group: 1,
  num_attention_heads: 2, q_lora_rank: null, qk_nope_head_dim: 32, qk_rope_head_dim: 16, v_head_dim: 32, kv_lora_rank: 32,
  rope_theta: 50000, rope_scaling: null, hidden_act: 'silu', tie_word_embeddings: false, eos_token_id: 290, bos_token_id: 291,
};
const MARKERS = { '<|im_end|>': 290, '[BOS]': 291, '<|im_user|>': 292, '<|im_assistant|>': 293, '<|im_system|>': 294, '<|im_middle|>': 295 };

/** Moonshot's tensors for the tiny model, as floats (rounded to bf16 like the files). */
function buildWeights(seed = 7) {
  const r = rng(seed), W = {};
  const m = (name, rows, cols, scale = 0.25) => { W[name] = { shape: [rows, cols], v: bf16Round(Array.from({ length: rows * cols }, () => (r() * 2 - 1) * scale)) }; };
  const v = (name, n, base = 1, spread = 0.2) => { W[name] = { shape: [n], v: bf16Round(Array.from({ length: n }, () => base + (r() * 2 - 1) * spread)) }; };
  const d = C.hidden_size, H = C.num_attention_heads, qh = C.qk_nope_head_dim + C.qk_rope_head_dim;
  m('model.embed_tokens.weight', C.vocab_size, d, 1);
  for (let l = 0; l < C.num_hidden_layers; l++) {
    const b = `model.layers.${l}.`;
    v(`${b}input_layernorm.weight`, d); v(`${b}post_attention_layernorm.weight`, d);
    m(`${b}self_attn.q_proj.weight`, H * qh, d);
    m(`${b}self_attn.kv_a_proj_with_mqa.weight`, C.kv_lora_rank + C.qk_rope_head_dim, d);
    v(`${b}self_attn.kv_a_layernorm.weight`, C.kv_lora_rank);
    m(`${b}self_attn.kv_b_proj.weight`, H * (C.qk_nope_head_dim + C.v_head_dim), C.kv_lora_rank);
    m(`${b}self_attn.o_proj.weight`, d, H * C.v_head_dim);
    if (l < C.first_k_dense_replace) {
      m(`${b}mlp.gate_proj.weight`, C.intermediate_size, d); m(`${b}mlp.up_proj.weight`, C.intermediate_size, d); m(`${b}mlp.down_proj.weight`, d, C.intermediate_size);
    } else {
      m(`${b}mlp.gate.weight`, C.n_routed_experts, d, 0.5);
      v(`${b}mlp.gate.e_score_correction_bias`, C.n_routed_experts, 0, 0.1);
      for (let e = 0; e < C.n_routed_experts; e++) {
        const x = `${b}mlp.experts.${e}.`;
        m(`${x}gate_proj.weight`, C.moe_intermediate_size, d); m(`${x}up_proj.weight`, C.moe_intermediate_size, d); m(`${x}down_proj.weight`, d, C.moe_intermediate_size);
      }
      const s = `${b}mlp.shared_experts.`, sf = C.moe_intermediate_size * C.n_shared_experts;
      m(`${s}gate_proj.weight`, sf, d); m(`${s}up_proj.weight`, sf, d); m(`${s}down_proj.weight`, d, sf);
    }
  }
  v('model.norm.weight', d);
  m('lm_head.weight', C.vocab_size, d, 0.5);
  return W;
}

/** Write the tiny model the way Moonshot publishes Moonlight: two safetensors files and their index. */
function publish(dir, W) {
  mkdirSync(dir, { recursive: true });
  const names = Object.keys(W);
  const half = Math.ceil(names.length / 2);
  const files = { 'model-1-of-2.safetensors': names.slice(0, half), 'model-2-of-2.safetensors': names.slice(half) };
  const weight_map = {};
  for (const [file, ns] of Object.entries(files)) {
    safetensors(path.join(dir, file), ns.map((n) => ({ name: n, dtype: 'BF16', shape: W[n].shape, bytes: bf16Bytes(W[n].v) })));
    for (const n of ns) weight_map[n] = file;
  }
  writeFileSync(path.join(dir, 'model.safetensors.index.json'), JSON.stringify({ weight_map }));
  writeFileSync(path.join(dir, 'config.json'), JSON.stringify(C));
  const lines = [];
  for (let b = 0; b < 256; b++) lines.push(`${Buffer.from([b]).toString('base64')} ${b}`);
  for (const s of ['th', 'he', 'the', ' t', 'in', 'er', ' the', 'an', 're', 'on']) lines.push(`${Buffer.from(s).toString('base64')} ${lines.length}`);
  writeFileSync(path.join(dir, 'tiktoken.model'), lines.join('\n') + '\n');
  const added = {};
  for (const [t, id] of Object.entries(MARKERS)) added[id] = { content: t, special: true };
  writeFileSync(path.join(dir, 'tokenizer_config.json'), JSON.stringify({ added_tokens_decoder: added }));
}

/** Moonshot's forward pass in plain floats, for every position; returns the last position's scores. */
function reference(W, ids) {
  const d = C.hidden_size, H = C.num_attention_heads, nope = C.qk_nope_head_dim, rope = C.qk_rope_head_dim, vh = C.v_head_dim, lora = C.kv_lora_rank, qh = nope + rope;
  const mv = (name, x) => { const { shape: [rows, cols], v } = W[name]; const y = new Float32Array(rows); for (let i = 0; i < rows; i++) { let s = 0; for (let j = 0; j < cols; j++) s += v[i * cols + j] * x[j]; y[i] = s; } return y; };
  const norm = (x, w) => { let ss = 0; for (const a of x) ss += a * a; const inv = 1 / Math.sqrt(ss / x.length + C.rms_norm_eps); return x.map((a, i) => a * inv * (w ? W[w].v[i] : 1)); };
  const silu = (a) => a / (1 + Math.exp(-a));
  const mlp = (p, x) => { const g = mv(`${p}gate_proj.weight`, x), u = mv(`${p}up_proj.weight`, x); return mv(`${p}down_proj.weight`, g.map((a, i) => silu(a) * u[i])); };
  // rope: de-interleave, then x*cos + rotate_half(x)*sin with emb = cat(freqs, freqs)
  const inv = Array.from({ length: rope / 2 }, (_, i) => 1 / C.rope_theta ** ((2 * i) / rope));
  const applyRope = (x, pos) => {
    const de = new Float32Array(rope);
    for (let i = 0; i < rope / 2; i++) { de[i] = x[2 * i]; de[rope / 2 + i] = x[2 * i + 1]; }
    const out = new Float32Array(rope);
    for (let i = 0; i < rope; i++) {
      const f = inv[i % (rope / 2)] * pos;
      const rot = i < rope / 2 ? -de[i + rope / 2] : de[i - rope / 2];
      out[i] = de[i] * Math.cos(f) + rot * Math.sin(f);
    }
    return out;
  };
  let xs = ids.map((id) => W['model.embed_tokens.weight'].v.slice(id * d, (id + 1) * d));
  for (let l = 0; l < C.num_hidden_layers; l++) {
    const b = `model.layers.${l}.`;
    const hs = xs.map((x) => norm(x, `${b}input_layernorm.weight`));
    const Q = [], K = [], V = [];
    hs.forEach((h, t) => {
      const q = mv(`${b}self_attn.q_proj.weight`, h), ckv = mv(`${b}self_attn.kv_a_proj_with_mqa.weight`, h);
      const kpe = applyRope(ckv.slice(lora), t);
      const kv = mv(`${b}self_attn.kv_b_proj.weight`, norm(ckv.slice(0, lora), `${b}self_attn.kv_a_layernorm.weight`));
      Q.push([]); K.push([]); V.push([]);
      for (let h2 = 0; h2 < H; h2++) {
        Q[t].push([...q.slice(h2 * qh, h2 * qh + nope), ...applyRope(q.slice(h2 * qh + nope, (h2 + 1) * qh), t)]);
        K[t].push([...kv.slice(h2 * (nope + vh), h2 * (nope + vh) + nope), ...kpe]);
        V[t].push(kv.slice(h2 * (nope + vh) + nope, (h2 + 1) * (nope + vh)));
      }
    });
    xs = xs.map((x, t) => {
      const o = new Float32Array(H * vh);
      for (let h2 = 0; h2 < H; h2++) {
        const sc = [];
        for (let s = 0; s <= t; s++) { let a = 0; for (let i = 0; i < qh; i++) a += Q[t][h2][i] * K[s][h2][i]; sc.push(a / Math.sqrt(qh)); }
        const mx = Math.max(...sc), ex = sc.map((a) => Math.exp(a - mx)), sum = ex.reduce((a, c) => a + c, 0);
        for (let s = 0; s <= t; s++) for (let i = 0; i < vh; i++) o[h2 * vh + i] += (ex[s] / sum) * V[s][h2][i];
      }
      const a = mv(`${b}self_attn.o_proj.weight`, o);
      return x.map((v, i) => v + a[i]);
    });
    xs = xs.map((x) => {
      const h = norm(x, `${b}post_attention_layernorm.weight`);
      let f;
      if (l < C.first_k_dense_replace) f = mlp(`${b}mlp.`, h);
      else {
        const score = mv(`${b}mlp.gate.weight`, h).map((a) => 1 / (1 + Math.exp(-a)));
        const bias = W[`${b}mlp.gate.e_score_correction_bias`].v;
        const top = [...score.keys()].sort((a2, c) => score[c] + bias[c] - (score[a2] + bias[a2])).slice(0, C.num_experts_per_tok);
        const den = top.reduce((a2, e) => a2 + score[e], 0) + 1e-20;
        f = mlp(`${b}mlp.shared_experts.`, h);
        for (const e of top) { const y = mlp(`${b}mlp.experts.${e}.`, h), w = (score[e] / den) * C.routed_scaling_factor; f = f.map((a2, i) => a2 + w * y[i]); }
      }
      return x.map((v, i) => v + f[i]);
    });
  }
  return mv('lm_head.weight', norm(xs[xs.length - 1], 'model.norm.weight'));
}

function corr(a, b) {
  const n = a.length, ma = a.reduce((s, x) => s + x, 0) / n, mb = b.reduce((s, x) => s + x, 0) / n;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return ab / Math.sqrt(aa * bb);
}
const argmax = (a) => a.reduce((best, v, i) => (v > a[best] ? i : best), 0);

const work = mkdtempSync(path.join(tmpdir(), 'small-kimi-test-'));
const W = buildWeights();
const src = path.join(work, 'published');
publish(src, W);
const ids = [3, 100, 257, 40, 7, 290, 12, 99, 200, 5, 61, 18];

test("Moonlight's tensor names map to islands and weights", () => {
  assert.deepEqual(kimiTarget('model.layers.4.mlp.experts.17.gate_proj.weight'), { kind: 'expert', layer: 4, expert: 17, part: 'gate', field: 'weight' });
  assert.deepEqual(kimiTarget('model.layers.4.mlp.experts.17.down_proj.weight'), { kind: 'expert', layer: 4, expert: 17, part: 'down', field: 'weight' });
  assert.deepEqual(kimiTarget('model.layers.4.mlp.shared_experts.up_proj.weight'), { kind: 'weight', layer: 4, file: 'blk.4.mlp.shared_experts.up_proj.weight' });
});

test('4-bit islands keep each weight within half a step of the original', () => {
  const r = rng(3), rows = 8, cols = 64, v = Float32Array.from({ length: rows * cols }, () => r() * 2 - 1);
  const f = path.join(work, 'q4.txt');
  writeQ4Matrix(f, 'x', rows, cols, v);
  const q = new Int8Array(rows * cols), s = new Float32Array(rows * cols / 32);
  readMatrixFileInto(f, q, s);
  let worst = 0;
  for (let i = 0; i < v.length; i++) worst = Math.max(worst, Math.abs(q[i] * s[i >> 5] - v[i]));
  assert.ok(worst < 2 / 15 / 2 + 2 / 127, `worst error ${worst}`);
});

test("the small Kimi's runner gives the same scores as Moonshot's float forward pass, in any chunk size", async () => {
  const dir = path.join(work, 'q8');
  const r = await convertKimi({ source: src, out: dir, model: 'moonlight-16b', experts: 'q8' });
  assert.ok(r.done);
  assert.match(readFileSync(path.join(dir, 'SOURCE.txt'), 'utf8'), /Moonlight 16B-A3B Instruct.*MIT/);
  assert.equal(readdirSync(path.join(dir, 'islands')).length, 2, 'two MoE layers of islands');
  const want = reference(W, ids);
  const model = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 });
  try {
    const got1 = model.logitsAfter(ids, 1), got32 = model.logitsAfter(ids, 32), got5 = model.logitsAfter(ids, 5);
    assert.ok(corr(want, got32) > 0.999, `correlation ${corr(want, got32)}`);
    assert.equal(argmax(got32), argmax(want));
    for (let i = 0; i < want.length; i++) {
      assert.ok(Math.abs(got1[i] - got32[i]) < 1e-3 && Math.abs(got5[i] - got32[i]) < 1e-3, `chunking changes piece ${i}`);
    }
    assert.ok(model.islandStats.loads > 0);
    // generation carries on from the cache exactly like a fresh prefill
    const g = model.generate(ids, { maxTokens: 4, temperature: 0 });
    const ids2 = [...ids];
    for (let i = 0; i < g.newTokens; i++) { const l = model.logitsAfter(ids2); ids2.push(argmax(l)); }
    assert.equal(g.text, model.pieces.decode(ids2.slice(ids.length).filter((id) => id < 290)).slice(0, g.text.length));
  } finally { model.close(); }
});

test("4-bit islands stay close to Moonshot's scores", async () => {
  const dir = path.join(work, 'q4');
  await convertKimi({ source: src, out: dir, model: 'moonlight-16b', experts: 'q4' });
  const model = new KimiLinearModel(dir, { threads: 1 });
  try { const c = corr(reference(W, ids), model.logitsAfter(ids)); assert.ok(c > 0.99, `correlation ${c}`); } finally { model.close(); }
});

test("Moonlight's turn format", () => {
  const t = RankTable.fromFolder(src);
  assert.equal(t.decode(kimiLinearChatIds(t, [{ role: 'user', content: 'hi there' }])),
    '<|im_system|>system<|im_middle|>You are a helpful assistant<|im_end|><|im_user|>user<|im_middle|>hi there<|im_end|><|im_assistant|>assistant<|im_middle|>');
});

test('packed into release parts and got back, the model folder is identical; a damaged part is refused', async () => {
  const dir = path.join(work, 'q8');
  const parts = path.join(work, 'parts');
  const manifest = await packWeights(dir, parts, { limit: 60000 });
  const list = parseManifest(manifest);
  assert.ok(list.length > 2, `${list.length} parts`);
  for (const p of list) assert.ok(p.bytes <= 60000 || p.files === 1);
  const out = path.join(work, 'got');
  const r = await getSmallKimi({ out, from: parts });
  assert.equal(r.how, 'release');
  const files = (d, rel = '') => readdirSync(path.join(d, rel), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(d, path.join(rel, e.name)) : [path.join(rel, e.name)]).filter((f) => f !== 'GOT.txt').sort();
  assert.deepEqual(files(out), files(dir));
  for (const f of files(dir)) assert.ok(readFileSync(path.join(out, f)).equals(readFileSync(path.join(dir, f))), f);
  assert.equal((await getSmallKimi({ out, from: parts })).how, 'already');
  // a damaged part
  const bad = path.join(work, 'bad');
  mkdirSync(bad);
  for (const f of readdirSync(parts)) writeFileSync(path.join(bad, f), readFileSync(path.join(parts, f)));
  const p1 = path.join(bad, list[0].name), b = readFileSync(p1); b[b.length - 5] ^= 1; writeFileSync(p1, b);
  const out2 = path.join(work, 'got2');
  await assert.rejects(() => getSmallKimi({ out: out2, from: bad }), /damaged/);
});

test.after(() => rmSync(work, { recursive: true, force: true }));
