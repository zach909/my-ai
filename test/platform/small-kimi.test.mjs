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
import { cpSync, existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, readdirSync, statSync, symlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dist } from './helpers.mjs';

const { convertKimi, kimiTarget } = await import(dist('models && skills/core/open-model/kimi-convert.js'));
const { KimiLinearModel } = await import(dist('models && skills/core/open-model/kimi-model.js'));
const { RankTable, kimiLinearChatIds } = await import(dist('models && skills/core/open-model/kimi-tokenizer.js'));
const { packWeights, parseManifest, getSmallKimi } = await import(dist('models && skills/core/open-model/kimi-get.js'));
const { writeQ4Matrix, readMatrixFileInto, matrixFileEncoding } = await import(dist('models && skills/core/open-model/text-weights.js'));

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
    // another conversation with the same start keeps that start and writes what it writes from blank
    const other = [...ids.slice(0, ids.length - 2), ids[0], ids[1], ids[2]];
    model.generate(ids, { maxTokens: 4, temperature: 0 });
    const second = model.generate(other, { maxTokens: 6, temperature: 0 });
    assert.ok(second.reusedTokens >= ids.length - 2, `reused ${second.reusedTokens}`);
    const blank = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 });
    try { const f = blank.generate(other, { maxTokens: 6, temperature: 0 }); assert.equal(f.reusedTokens, 0); assert.equal(second.text, f.text); } finally { blank.close(); }
  } finally { model.close(); }
});

test('attention spread over helper threads gives exactly the same numbers as on one thread (attention-pool.ts)', async () => {
  const dir = path.join(work, 'q8');
  const r = rng(11);
  const long = Array.from({ length: 180 }, () => Math.floor(r() * 280));
  const run = (threads) => {
    process.env.NEUROCLAW_ATTENTION_THREADS = String(threads);
    process.env.NEUROCLAW_ATTENTION_MIN_WORK = '1';
    const m = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 });
    try {
      const a = m.logitsAfter(long, 32), b = m.logitsAfter(long, 7);
      const g = m.generate(long.slice(0, 120), { maxTokens: 6, temperature: 0 });
      return { a, b, ids: g.ids ?? g.text, threads: m.attention.threads, stats: { ...m.attention.stats } };
    } finally { m.close(); delete process.env.NEUROCLAW_ATTENTION_THREADS; delete process.env.NEUROCLAW_ATTENTION_MIN_WORK; }
  };
  const one = run(1), four = run(4);
  assert.equal(one.threads, 1);
  assert.equal(four.threads, 4);
  assert.ok(four.stats.byHelpers > 0, `the helpers did some heads: ${JSON.stringify(four.stats)}`);
  assert.deepEqual(Array.from(four.a), Array.from(one.a));
  assert.deepEqual(Array.from(four.b), Array.from(one.b));
  assert.deepEqual(four.ids, one.ids);
});

test('islands kept in ordinary memory give exactly the same numbers as islands read from their files', async () => {
  const dir = path.join(work, 'q8');
  const run = (ramMB) => {
    process.env.NEUROCLAW_KIMI_RAM_MB = String(ramMB);
    const m = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 });
    try { const a = m.logitsAfter(ids), b = m.logitsAfter(ids); return { a, b, stats: { ...m.islandStats } }; } finally { m.close(); delete process.env.NEUROCLAW_KIMI_RAM_MB; }
  };
  const off = run(0), on = run(64);
  assert.equal(off.stats.fromRam, 0);
  assert.ok(on.stats.fromRam > 0, JSON.stringify(on.stats));
  assert.deepEqual(Array.from(on.a), Array.from(off.a));
  assert.deepEqual(Array.from(on.b), Array.from(off.b));
});

test('islands read by every thread at once give exactly the same numbers as one thread reading them one by one', async () => {
  const dir = path.join(work, 'q8');
  const cached = () => readdirSync(path.join(dir, 'islands'), { recursive: true }).filter((f) => String(f).endsWith('slot.bin'));
  const run = (threads) => { const m = new KimiLinearModel(dir, { threads, cacheMB: 0 }); try { return Array.from(m.logitsAfter(ids)); } finally { m.close(); } };
  for (const f of cached()) rmSync(path.join(dir, 'islands', String(f)));
  process.env.NEUROCLAW_ISLAND_CACHE_FREE_GB = '0.000001';
  try {
    const alone = run(1);
    for (const f of cached()) rmSync(path.join(dir, 'islands', String(f)));
    assert.deepEqual(run(3), alone, 'read from the text files');
    assert.ok(cached().length > 0, 'kept unpacked for next time');
    assert.deepEqual(run(3), alone, 'read from the unpacked copies');
  } finally { delete process.env.NEUROCLAW_ISLAND_CACHE_FREE_GB; }
});

test('a model kept in memory (no SSD) gives the same numbers and makes no second copy of its islands', { skip: !existsSync('/dev/shm') }, async () => {
  const dir = path.join(work, 'q8'), ram = mkdtempSync('/dev/shm/nc-test-');
  const run = (d) => { const m = new KimiLinearModel(d, { threads: 2, cacheMB: 0 }); try { return Array.from(m.logitsAfter(ids)); } finally { m.close(); } };
  process.env.NEUROCLAW_ISLAND_CACHE_FREE_GB = '0.000001';
  try {
    cpSync(dir, ram, { recursive: true, filter: (f) => !f.endsWith('slot.bin') });
    assert.deepEqual(run(ram), run(dir));
    assert.ok(!readdirSync(ram, { recursive: true }).some((f) => String(f).endsWith('slot.bin')));
  } finally { delete process.env.NEUROCLAW_ISLAND_CACHE_FREE_GB; rmSync(ram, { recursive: true, force: true }); }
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
  const manifest = await packWeights(dir, parts, { limit: 60000, format: 'q8' });
  assert.ok(parseManifest(manifest).every((p) => p.name.endsWith('.txt.gz') && p.unzipped > p.bytes), 'parts are zipped');
  const list = parseManifest(manifest);
  assert.ok(list.length > 2, `${list.length} parts`);
  for (const p of list) assert.ok(p.unzipped <= 60000 || p.files === 1);
  const out = path.join(work, 'got');
  const r = await getSmallKimi({ out, from: parts });
  assert.equal(r.how, 'release');
  const files = (d, rel = '') => readdirSync(path.join(d, rel), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(d, path.join(rel, e.name)) : [path.join(rel, e.name)]).filter((f) => f !== 'GOT.txt' && !f.endsWith('slot.bin')).sort(); // slot.bin: this computer's own unpacked copies, never packed
  assert.ok(!readdirSync(out, { recursive: true }).some((f) => String(f).endsWith('slot.bin')));
  assert.deepEqual(files(out), files(dir));
  for (const f of files(dir)) assert.ok(readFileSync(path.join(out, f)).equals(readFileSync(path.join(dir, f))), f);
  assert.equal((await getSmallKimi({ out, from: parts })).how, 'already');
  // quantize on download: the same parts, islands shrunk to 4 bits as they land, and the model still runs
  const small = path.join(work, 'got-q4');
  assert.deepEqual(await getSmallKimi({ out: small, from: parts, experts: 'q4' }), { how: 'release', format: 'q4' });
  assert.equal(matrixFileEncoding(path.join(small, 'islands/blk.1/expert.000/gate.txt')), 'q4g32');
  assert.equal(matrixFileEncoding(path.join(dir, 'islands/blk.1/expert.000/gate.txt')), 'q8g32');
  assert.match(readFileSync(path.join(small, 'CONVERTED.txt'), 'utf8'), /experts q4/);
  const m4 = new KimiLinearModel(small, { threads: 1 });
  try { const c = corr(reference(W, ids), m4.logitsAfter(ids)); assert.ok(c > 0.99, `correlation ${c}`); } finally { m4.close(); }
  // a damaged part
  const bad = path.join(work, 'bad');
  mkdirSync(bad);
  for (const f of readdirSync(parts)) writeFileSync(path.join(bad, f), readFileSync(path.join(parts, f)));
  const p1 = path.join(bad, list[0].name), b = readFileSync(p1); b[b.length - 5] ^= 1; writeFileSync(p1, b);
  const out2 = path.join(work, 'got2');
  await assert.rejects(() => getSmallKimi({ out: out2, from: bad }), /damaged/);
});


// ---- Kimi Linear (KDA + MLA without position encoding), checked the same way ----

const CL = {
  architectures: ['KimiLinearForCausalLM'], model_type: 'kimi_linear',
  hidden_size: 64, num_hidden_layers: 4, vocab_size: 300, rms_norm_eps: 1e-5, intermediate_size: 64,
  first_k_dense_replace: 1, num_experts: 4, num_experts_per_token: 2, moe_intermediate_size: 32, num_shared_experts: 1,
  routed_scaling_factor: 2.446, moe_renormalize: true, moe_router_activation_func: 'sigmoid', num_expert_group: 1, topk_group: 1,
  num_attention_heads: 2, num_key_value_heads: 2, q_lora_rank: null, qk_nope_head_dim: 32, qk_rope_head_dim: 16, v_head_dim: 32, kv_lora_rank: 32,
  mla_use_nope: true, rope_theta: 10000, rope_scaling: null, hidden_act: 'silu', tie_word_embeddings: false, eos_token_id: 290,
  linear_attn_config: { kda_layers: [1, 2, 4], full_attn_layers: [3], num_heads: 2, head_dim: 32, short_conv_kernel_size: 4 },
};

function buildLinear(seed = 11) {
  const r = rng(seed), W = {};
  const m = (name, shape, scale = 0.25, base = 0) => { // 0.6: with larger random weights four layers deep, the 8-bit rounding of
  // activations is amplified like chaos and no runner of 8-bit numbers matches floats.
  scale *= base ? 1 : 0.6; const n = shape.reduce((a, b) => a * b, 1); W[name] = { shape, v: bf16Round(Array.from({ length: n }, () => base + (r() * 2 - 1) * scale)) }; };
  const d = CL.hidden_size, H = CL.num_attention_heads, qh = CL.qk_nope_head_dim + CL.qk_rope_head_dim;
  const KH = CL.linear_attn_config.num_heads, K = CL.linear_attn_config.head_dim, P = KH * K;
  m('model.embed_tokens.weight', [CL.vocab_size, d], 1);
  for (let l = 0; l < CL.num_hidden_layers; l++) {
    const b = `model.layers.${l}.`;
    m(`${b}input_layernorm.weight`, [d], 0.2, 1); m(`${b}post_attention_layernorm.weight`, [d], 0.2, 1);
    if (CL.linear_attn_config.kda_layers.includes(l + 1)) {
      const a = `${b}self_attn.`;
      m(`${a}q_proj.weight`, [P, d]); m(`${a}k_proj.weight`, [P, d]); m(`${a}v_proj.weight`, [P, d]);
      m(`${a}q_conv1d.weight`, [P, 1, 4], 0.6); m(`${a}k_conv1d.weight`, [P, 1, 4], 0.6); m(`${a}v_conv1d.weight`, [P, 1, 4], 0.6);
      m(`${a}A_log`, [1, 1, KH, 1], 0.5, 0.5); m(`${a}dt_bias`, [P], 0.5);
      m(`${a}f_a_proj.weight`, [K, d]); m(`${a}f_b_proj.weight`, [P, K]);
      m(`${a}b_proj.weight`, [KH, d]); m(`${a}g_a_proj.weight`, [K, d]); m(`${a}g_b_proj.weight`, [P, K]);
      m(`${a}o_norm.weight`, [K], 0.2, 1); m(`${a}o_proj.weight`, [d, P]);
    } else {
      const a = `${b}self_attn.`;
      m(`${a}q_proj.weight`, [H * qh, d]); m(`${a}kv_a_proj_with_mqa.weight`, [CL.kv_lora_rank + CL.qk_rope_head_dim, d]);
      m(`${a}kv_a_layernorm.weight`, [CL.kv_lora_rank], 0.2, 1);
      m(`${a}kv_b_proj.weight`, [H * (CL.qk_nope_head_dim + CL.v_head_dim), CL.kv_lora_rank]); m(`${a}o_proj.weight`, [d, H * CL.v_head_dim]);
    }
    if (l < CL.first_k_dense_replace) {
      m(`${b}mlp.gate_proj.weight`, [CL.intermediate_size, d]); m(`${b}mlp.up_proj.weight`, [CL.intermediate_size, d]); m(`${b}mlp.down_proj.weight`, [d, CL.intermediate_size]);
    } else {
      const x = `${b}block_sparse_moe.`;
      m(`${x}gate.weight`, [CL.num_experts, d], 0.5); m(`${x}gate.e_score_correction_bias`, [CL.num_experts], 0.1);
      for (let e = 0; e < CL.num_experts; e++) { m(`${x}experts.${e}.w1.weight`, [32, d]); m(`${x}experts.${e}.w3.weight`, [32, d]); m(`${x}experts.${e}.w2.weight`, [d, 32]); }
      m(`${x}shared_experts.gate_proj.weight`, [32, d]); m(`${x}shared_experts.up_proj.weight`, [32, d]); m(`${x}shared_experts.down_proj.weight`, [d, 32]);
    }
  }
  m('model.norm.weight', [d], 0.2, 1);
  m('lm_head.weight', [CL.vocab_size, d], 0.5);
  return W;
}

/** Moonshot's Kimi Linear forward pass in plain floats (modeling_kimi.py with fla's naive_recurrent_kda). */
function referenceLinear(W, ids) {
  const d = CL.hidden_size, eps = CL.rms_norm_eps;
  const mv = (name, x) => { const { shape, v } = W[name]; const rows = shape[0], cols = shape[1]; const y = new Float32Array(rows); for (let i = 0; i < rows; i++) { let s = 0; for (let j = 0; j < cols; j++) s += v[i * cols + j] * x[j]; y[i] = s; } return y; };
  const norm = (x, w) => { let ss = 0; for (const a of x) ss += a * a; const inv = 1 / Math.sqrt(ss / x.length + eps); return Float32Array.from(x, (a, i) => a * inv * (w ? W[w].v[i] : 1)); };
  const silu = (a) => a / (1 + Math.exp(-a)), sig = (a) => 1 / (1 + Math.exp(-a)), softplus = (a) => Math.log1p(Math.exp(a));
  const mlp = (p, x, g = 'gate_proj', u = 'up_proj', dn = 'down_proj') => { const gg = mv(`${p}${g}.weight`, x), uu = mv(`${p}${u}.weight`, x); return mv(`${p}${dn}.weight`, gg.map((a, i) => silu(a) * uu[i])); };
  const KH = CL.linear_attn_config.num_heads, K = CL.linear_attn_config.head_dim, P = KH * K, T = ids.length;
  let xs = ids.map((id) => W['model.embed_tokens.weight'].v.slice(id * d, (id + 1) * d));
  for (let l = 0; l < CL.num_hidden_layers; l++) {
    const b = `model.layers.${l}.`, a = `${b}self_attn.`;
    const hs = xs.map((x) => norm(x, `${b}input_layernorm.weight`));
    let outs;
    if (CL.linear_attn_config.kda_layers.includes(l + 1)) {
      const conv = (name, seq) => seq.map((_, t) => Float32Array.from({ length: P }, (_, c) => {
        let s = 0;
        for (let j = 0; j < 4; j++) { const tt = t - 3 + j; if (tt >= 0) s += W[name].v[c * 4 + j] * seq[tt][c]; }
        return silu(s);
      }));
      const q = conv(`${a}q_conv1d.weight`, hs.map((h) => mv(`${a}q_proj.weight`, h)));
      const k = conv(`${a}k_conv1d.weight`, hs.map((h) => mv(`${a}k_proj.weight`, h)));
      const v = conv(`${a}v_conv1d.weight`, hs.map((h) => mv(`${a}v_proj.weight`, h)));
      const S = Array.from({ length: KH }, () => Array.from({ length: K }, () => new Float64Array(K)));
      outs = hs.map((h, t) => {
        const g = mv(`${a}f_b_proj.weight`, mv(`${a}f_a_proj.weight`, h)).map((z, i) => -Math.exp(W[`${a}A_log`].v[Math.floor(i / K)]) * softplus(z + W[`${a}dt_bias`].v[i]));
        const beta = mv(`${a}b_proj.weight`, h).map(sig);
        const gate = mv(`${a}g_b_proj.weight`, mv(`${a}g_a_proj.weight`, h));
        const o = new Float32Array(P);
        for (let hh = 0; hh < KH; hh++) {
          const l2 = (x) => { let s = 0; for (const z of x) s += z * z; return x.map((z) => z / Math.sqrt(s + 1e-6)); };
          const qi = l2(q[t].slice(hh * K, (hh + 1) * K)).map((z) => z / Math.sqrt(K)), ki = l2(k[t].slice(hh * K, (hh + 1) * K)), vi = v[t].slice(hh * K, (hh + 1) * K);
          const Sh = S[hh];
          for (let i = 0; i < K; i++) for (let j = 0; j < K; j++) Sh[i][j] *= Math.exp(g[hh * K + i]);
          const kS = new Float64Array(K);
          for (let i = 0; i < K; i++) for (let j = 0; j < K; j++) kS[j] += ki[i] * Sh[i][j];
          for (let i = 0; i < K; i++) for (let j = 0; j < K; j++) Sh[i][j] += beta[hh] * ki[i] * (vi[j] - kS[j]);
          const oh = new Float32Array(K);
          for (let i = 0; i < K; i++) for (let j = 0; j < K; j++) oh[j] += qi[i] * Sh[i][j];
          const n = norm(oh, `${a}o_norm.weight`);
          for (let j = 0; j < K; j++) o[hh * K + j] = n[j] * sig(gate[hh * K + j]);
        }
        return mv(`${a}o_proj.weight`, o);
      });
    } else {
      const H = CL.num_attention_heads, nope = CL.qk_nope_head_dim, rope = CL.qk_rope_head_dim, vh = CL.v_head_dim, lora = CL.kv_lora_rank, qh = nope + rope;
      const Q = hs.map((h) => mv(`${a}q_proj.weight`, h));
      const KV = hs.map((h) => { const c = mv(`${a}kv_a_proj_with_mqa.weight`, h); return { kv: mv(`${a}kv_b_proj.weight`, norm(c.slice(0, lora), `${a}kv_a_layernorm.weight`)), rot: c.slice(lora) }; });
      outs = Q.map((q, t) => {
        const o = new Float32Array(H * vh);
        for (let hh = 0; hh < H; hh++) {
          const sc = [];
          for (let s = 0; s <= t; s++) {
            let z = 0;
            for (let i = 0; i < nope; i++) z += q[hh * qh + i] * KV[s].kv[hh * (nope + vh) + i];
            for (let i = 0; i < rope; i++) z += q[hh * qh + nope + i] * KV[s].rot[i];
            sc.push(z / Math.sqrt(qh));
          }
          const mx = Math.max(...sc), ex = sc.map((z) => Math.exp(z - mx)), sum = ex.reduce((p, c) => p + c, 0);
          for (let s = 0; s <= t; s++) for (let i = 0; i < vh; i++) o[hh * vh + i] += (ex[s] / sum) * KV[s].kv[hh * (nope + vh) + nope + i];
        }
        return mv(`${a}o_proj.weight`, o);
      });
    }
    xs = xs.map((x, t) => x.map((z, i) => z + outs[t][i]));
    xs = xs.map((x) => {
      const h = norm(x, `${b}post_attention_layernorm.weight`);
      let f;
      if (l < CL.first_k_dense_replace) f = mlp(`${b}mlp.`, h);
      else {
        const x2 = `${b}block_sparse_moe.`;
        // scores_for_choice += bias happens in place on scores, so the weights carry the bias too
        const score = mv(`${x2}gate.weight`, h).map((z, e) => sig(z) + W[`${x2}gate.e_score_correction_bias`].v[e]);
        const top = [...score.keys()].sort((p, c) => score[c] - score[p]).slice(0, CL.num_experts_per_token);
        const den = top.reduce((p, e) => p + score[e], 0) + 1e-20;
        f = mlp(`${x2}shared_experts.`, h);
        for (const e of top) { const y = mlp(`${x2}experts.${e}.`, h, 'w1', 'w3', 'w2'), w = (score[e] / den) * CL.routed_scaling_factor; f = f.map((p, i) => p + w * y[i]); }
      }
      return x.map((z, i) => z + f[i]);
    });
  }
  return mv('lm_head.weight', norm(xs[T - 1], 'model.norm.weight'));
}

test("Kimi Linear's runner (KDA and MLA layers) gives the same scores as Moonshot's float forward pass, in any chunk size", async () => {
  const WL = buildLinear();
  const srcL = path.join(work, 'published-linear');
  const saved = { ...C };
  Object.keys(C).forEach((k) => delete C[k]); Object.assign(C, CL);
  try { publish(srcL, WL); } finally { Object.keys(C).forEach((k) => delete C[k]); Object.assign(C, saved); }
  const dir = path.join(work, 'linear');
  const r = await convertKimi({ source: srcL, out: dir, model: 'kimi-linear-48b', experts: 'q8' });
  assert.ok(r.done);
  const want = referenceLinear(WL, ids);
  const model = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 });
  try {
    const got32 = model.logitsAfter(ids, 32), got1 = model.logitsAfter(ids, 1), got5 = model.logitsAfter(ids, 5);
    const c = corr(want, got32);
    assert.ok(c > 0.999, `correlation ${c}`);
    assert.equal(argmax(got32), argmax(want));
    for (let i = 0; i < want.length; i++) assert.ok(Math.abs(got1[i] - got32[i]) < 1e-3 && Math.abs(got5[i] - got32[i]) < 1e-3, `chunking changes piece ${i}`);
  } finally { model.close(); }
});

test('a shared skill is numbers only, refused when changed or harmful, installed when it passes this computer’s check', async () => {
  const { packSharedSkill, readSharedSkill, installSharedSkill } = await import(dist('models && skills/core/open-model/shared-learning.js'));
  const { NetSkill, listNetSkills } = await import(dist('models && skills/core/open-model/net-skills.js'));
  const dir = path.join(work, 'q8');
  const model = new KimiLinearModel(dir, { threads: 1 });
  try {
    const dim = model.config.dim;
    const quiet = new NetSkill({ name: 'about you', enabled: true, dim, hidden: 8, baseLoss: 2, skillLoss: 1, rounds: 3, made: 'x', about: 'my dog Rex lives at 12 Elm St' });
    const { name, text } = packSharedSkill(quiet, 'moonlight-16b');
    assert.match(name, /^skill-[0-9a-f]{16}\.txt$/);
    assert.ok(!/Rex|Elm|about you/.test(text), 'no words from the chat travel');
    assert.equal(readSharedSkill(text, { modelId: 'moonlight-16b', dim }).skill.w1.length, 8 * dim);
    assert.throws(() => readSharedSkill(text.replace(/^(w1 .)./m, (m, a) => a + (m.endsWith('A') ? 'B' : 'A'))), /hash/);
    assert.throws(() => readSharedSkill(text + 'note hello\n'), /unexpected/);
    assert.throws(() => readSharedSkill(text, { modelId: 'kimi-linear-48b' }), /made on/);
    // a harmful skill: its gate wide open and a huge push on every piece
    const loud = new NetSkill({ name: 'bad', enabled: true, dim, hidden: 8, baseLoss: 2, skillLoss: 1, rounds: 1, made: 'x', about: '' }, 5);
    // pushes every piece hard toward one unused piece (299), so plain text scores far worse
    const row = W['lm_head.weight'].v.slice(299 * dim, 300 * dim), nw = W['model.norm.weight'].v;
    loud.g[dim] = 20; loud.b1.fill(5);
    for (let i = 0; i < dim; i++) for (let j = 0; j < 8; j++) loud.w2[i * 8 + j] = 5 * row[i] / nw[i];
    const bad = installSharedSkill(model, dir, 'moonlight-16b', packSharedSkill(loud, 'moonlight-16b').text);
    assert.equal(bad.installed, false, bad.why);
    assert.match(bad.why, /worse/);
    // a harmless one (W2 = 0, adds nothing) passes and is installed
    const ok = installSharedSkill(model, dir, 'moonlight-16b', text);
    assert.equal(ok.installed, true, ok.why);
    assert.ok(listNetSkills(dir).some((s) => s.info.name.startsWith('shared-')));
    assert.equal(installSharedSkill(model, dir, 'moonlight-16b', text).why, 'already installed');
  } finally { model.close(); }
});

test.after(() => rmSync(work, { recursive: true, force: true }));

test('every kernel gives the same answer for weights past 2 GiB (where the real Moonlight puts its islands)', async () => {
  const { createKernel } = await import(dist('models && skills/core/open-model/kernel.js'));
  const rows = 8, cols = 64, ntok = 2, base = 2 ** 31 + 4096;
  const got = {};
  for (const mode of ['wasm', 'js']) {
    const k = createKernel(base + 64 * 1024, { wasm: true, forceJs: mode === 'js' });
    const F = new Float32Array(k.memory.buffer), I8 = new Int8Array(k.memory.buffer);
    const w = base, s = w + rows * cols, xq = s + (rows * cols / 32) * 4, xs = xq + ntok * cols, y = xs + (ntok * cols / 32) * 4;
    for (let i = 0; i < rows * cols; i++) I8[w + i] = ((i * 37) % 255) - 127;
    for (let i = 0; i < rows * cols / 32; i++) F[s / 4 + i] = 0.01 * (i + 1);
    for (let i = 0; i < ntok * cols; i++) I8[xq + i] = ((i * 11) % 200) - 100;
    for (let i = 0; i < ntok * cols / 32; i++) F[xs / 4 + i] = 0.02 * (i + 1);
    k.matmul(w, s, xq, xs, y, rows, cols, ntok, rows);
    got[mode] = Array.from(F.subarray(y / 4, y / 4 + rows * ntok));
  }
  assert.ok(got.js.some((v) => v !== 0), 'the plain JavaScript kernel wrote nothing past 2 GiB');
  for (let i = 0; i < got.js.length; i++) assert.ok(Math.abs(got.js[i] - got.wasm[i]) <= 1e-3 * Math.max(1, Math.abs(got.wasm[i])), `value ${i}: ${got.js[i]} vs ${got.wasm[i]}`);
});

test('the thread pool gives the same answer past 2 GiB with every kernel (it hung there with the Rust one)', async () => {
  const { createKernel } = await import(dist('models && skills/core/open-model/kernel.js'));
  const { MatmulPool } = await import(dist('models && skills/core/open-model/pool.js'));
  const rows = 512, cols = 64, base = 2 ** 31 + 65536;
  const got = {};
  for (const mode of ['native', 'wasm']) {
    const k = createKernel(base + 2 ** 20, { shared: true, wasm: mode === 'wasm' });
    const pool = new MatmulPool(k.memory, true, 4, k.kind);
    const F = new Float32Array(k.memory.buffer), I8 = new Int8Array(k.memory.buffer);
    const w = base, s = w + rows * cols, xq = s + (rows * cols / 32) * 4, xs = xq + cols, y = xs + (cols / 32) * 4;
    for (let i = 0; i < rows * cols; i++) I8[w + i] = ((i * 37) % 255) - 127;
    for (let i = 0; i < rows * cols / 32; i++) F[s / 4 + i] = 0.01 * ((i % 7) + 1);
    for (let i = 0; i < cols; i++) I8[xq + i] = ((i * 11) % 200) - 100;
    for (let i = 0; i < cols / 32; i++) F[xs / 4 + i] = 0.02 * (i + 1);
    pool.matmul(w, s, xq, xs, y, rows, cols, 1);
    got[mode] = Array.from(F.subarray(y / 4, y / 4 + rows));
    pool.close();
  }
  assert.ok(got.wasm.some((v) => v !== 0));
  assert.deepEqual(got.native, got.wasm);
});

test('helpers woken with no new job do not leave the thread pool waiting forever', () => {
  // Run apart, with a time limit: before the fix this never came back.
  const script = `
    import { Worker } from 'node:worker_threads';
    const { MatmulPool, CTRL } = await import(${JSON.stringify(dist('models && skills/core/open-model/pool.js'))});
    const pool = new MatmulPool(new WebAssembly.Memory({ initial: 64, maximum: 64, shared: true }), true, 4, 'wasm-simd');
    new Worker("const { workerData: c } = require('node:worker_threads'); for (;;) { Atomics.notify(c, " + CTRL.GEN + "); for (let i = 0; i < 2000; i++); }", { eval: true, workerData: pool.ctrl });
    await new Promise((r) => setTimeout(r, 200));
    for (let i = 0; i < 5000; i++) pool.matmul(0, 1 << 20, 1 << 21, (1 << 21) + 4096, 3 << 20, 512, 256, 1);
    console.log('finished');
    process.exit(0);`;
  const file = path.join(work, 'wake.mjs');
  writeFileSync(file, script);
  const r = spawnSync(process.execPath, [file], { encoding: 'utf8', timeout: 90_000 });
  assert.equal(r.stdout.trim(), 'finished', r.stderr);
});

test('Kimi on the zip loop: bytes in, bytes out, translators learned from the piece table and saved as text', async () => {
  const zt = await import(dist('models && skills/core/open-model/zip-translator.js'));
  const dir = path.join(work, 'q8');
  const model = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 });
  const table = RankTable.fromFolder(dir);
  const teacher = { ids: (t) => table.encode(t), bytesOf: (id) => new Uint8Array(table.decodeBytes([id])) };
  const texts = ['the cat sat on the mat', 'there is a thing in the hall', 'one, two, three: then the end.', 'reading the rest of the theory', 'an hour later the rain came in'];
  const t = zt.trainTranslators(model, teacher, { texts, tablePasses: 40, textPasses: 40, statePasses: 20, lr: 3e-3 });
  const agree = Number(/on ([\d.]+)% of bytes/.exec(t.report.join('\n'))[1]);
  assert.ok(agree > 90, t.report.join('\n'));
  const lastTable = t.report.filter((l) => l.startsWith('table pass')).at(-1);
  assert.ok(Number(/encoder error ([\d.]+)/.exec(lastTable)[1]) < 0.5, lastTable);
  const cmp = zt.compareWithPieces(model, teacher, t, texts);
  if (process.env.SHOW_ZIP) console.log(t.report.join('\n'), cmp);
  assert.ok(Number.isFinite(cmp.pieces) && Number.isFinite(cmp.zip), JSON.stringify(cmp));
  // saved as text, loaded back: the same numbers
  zt.saveTranslators(dir, t, 'test\n');
  assert.ok(zt.hasTranslators(dir));
  const back = zt.loadTranslators(dir);
  const a = new zt.ZipKimi(model, t).score(texts[0]), b = new zt.ZipKimi(model, back).score(texts[0]);
  assert.equal(a.natsPerByte, b.natsPerByte);
  // bytes in, bytes out: no piece id leaves the translators
  const streamed = [];
  const out = new zt.ZipKimi(model, back).reply('the cat', { maxBytes: 12, onBytes: (b) => streamed.push(...b) });
  assert.ok(out instanceof Uint8Array && out.length > 0 && out.length <= 12 + 32);
  assert.deepEqual(Uint8Array.from(streamed), out, 'the loop streams exactly the bytes it returns');
  // the same neurons written as Bun code (flag NEUROCLAW_NEURON_CODE): one line per neuron, every number back exactly
  const files = zt.writeNeuronCode(dir);
  const code = readFileSync(files[1], 'utf8');
  assert.match(code, /^neuron\("enc\.W1", 0, [^,]+, \[/m);
  assert.match(code, /^code\("enc\.emb", 0, \[/m);
  const fromCode = zt.loadTranslators(dir); // prefers the .neurons.ts files now
  for (const part of ['segmenter', 'encoder', 'speller']) {
    for (let i = 0; i < back[part].params.length; i++) assert.deepEqual(fromCode[part].params[i].v, back[part].params[i].v, `${part} ${back[part].params[i].name}`);
  }
  // and the file is a real module: importing it gives the same layers
  const mod = await import(files[0]);
  assert.equal(mod.layers['seg.W1'].w.length, back.segmenter.W1.rows);
  assert.equal(Math.fround(mod.layers['seg.W1'].b[3]), back.segmenter.b1.v[3]);
  // the flag: saving with it on writes only code, off writes only lines
  process.env.NEUROCLAW_NEURON_CODE = 'on';
  try { zt.saveTranslators(dir, fromCode); } finally { delete process.env.NEUROCLAW_NEURON_CODE; }
  assert.ok(!readdirSync(zt.translatorDir(dir)).some((f) => /^(segmenter|encoder|speller)\.txt$/.test(f)));
  zt.saveTranslators(dir, fromCode);
  assert.ok(!readdirSync(zt.translatorDir(dir)).some((f) => f.endsWith('.neurons.ts')));
  // the translator is part of Kimi on the Zip Loop: off on the default runtime (Bun commands), on with
  // NEUROCLAW_ZIP_LOOP=on unless NEUROCLAW_ZIP_TRANSLATOR=off; the small networks only with their flag
  const oldZipLoop = process.env.NEUROCLAW_ZIP_LOOP;
  delete process.env.NEUROCLAW_ZIP_LOOP;
  try {
    assert.equal(zt.translatorOn(dir), false, 'Bun commands: Kimi gets its pieces directly');
    process.env.NEUROCLAW_ZIP_TRANSLATOR = 'on';
    assert.equal(zt.translatorOn(dir), true, 'its own switch still turns it on');
    delete process.env.NEUROCLAW_ZIP_TRANSLATOR;
    process.env.NEUROCLAW_ONLY_BUN_LOOP = 'off'; process.env.NEUROCLAW_ZIP_LOOP = 'on';
    assert.equal(zt.translatorOn(dir), true);
    process.env.NEUROCLAW_ZIP_TRANSLATOR = 'off';
    assert.equal(zt.translatorOn(dir), false);
  } finally {
    delete process.env.NEUROCLAW_ZIP_TRANSLATOR;
    if (oldZipLoop === undefined) delete process.env.NEUROCLAW_ZIP_LOOP; else process.env.NEUROCLAW_ZIP_LOOP = oldZipLoop;
  }

  // the translator with a memory: bytes in, bytes out, and exactly what Kimi knows
  const mem = zt.openZipKimi(model, dir);
  assert.ok(mem instanceof zt.MemoryZipKimi);
  const text = texts[1];
  const ids = table.encode(text);
  let bytes = 0;
  for (let i = 1; i < ids.length; i++) bytes += table.decodeBytes([ids[i]]).length;
  const s = model.score(ids);
  assert.equal(mem.score(text).natsPerByte, (s.nll * (ids.length - 1)) / bytes, 'the same score as Kimi through its pieces');
  const chat = zt.chatBytes([{ role: 'user', content: 'the cat' }]);
  assert.deepEqual(mem.ids(chat), kimiLinearChatIds(table, [{ role: 'user', content: 'the cat' }]), 'the same chat pieces as Kimi');
  const said = [];
  const r = mem.reply(chat, { maxBytes: 16, onBytes: (b) => said.push(...b) });
  assert.deepEqual(Uint8Array.from(said), r, 'it streams exactly the bytes it returns');
  const g = model.generate(mem.ids(chat), { maxTokens: 8, temperature: 0 });
  const want = new TextEncoder().encode(g.text);
  assert.deepEqual(r.subarray(0, Math.min(r.length, want.length)), want.subarray(0, Math.min(r.length, want.length)), 'the same answer as Kimi with its pieces');

  // net skills on the input side run before Kimi's first layer: one with weights and an open gate changes what Kimi reads
  const ns = await import(dist('models && skills/core/open-model/net-skills.js'));
  const before = model.logitsAfter(ids);
  const inSkill = new ns.NetSkill({ name: 'test-in', enabled: true, dim: model.config.dim, hidden: 8, baseLoss: 0, skillLoss: 0, rounds: 0, made: '', about: '', side: 'in' });
  inSkill.g[model.config.dim] = 8;
  for (let i = 0; i < inSkill.w2.length; i++) inSkill.w2[i] = ((i % 7) - 3) * 0.05;
  model.netSkills = [inSkill];
  model.resetCache();
  assert.notDeepEqual(Array.from(model.logitsAfter(ids)), Array.from(before), 'in-skill changes');
  model.netSkills = [];
  model.resetCache();
  assert.deepEqual(Array.from(model.logitsAfter(ids)), Array.from(before));

  // each island is a skill: switch one off and the router picks among the rest; on again, exactly as before
  const usesBefore = new Map(model.islandUses);
  model.logitsAfter(ids);
  const used = [...model.islandUses.entries()].map(([k, v]) => [k, v - (usesBefore.get(k) ?? 0)]).sort((x, y) => y[1] - x[1])[0][0].split('.').map(Number);
  model.setIsland(used[0], used[1], false);
  assert.deepEqual(model.islandsSwitchedOff, [`${used[0]}.${used[1]}`]);
  assert.match(readFileSync(path.join(dir, 'islands', 'OFF.txt'), 'utf8'), new RegExp(`^${used[0]}\\.${used[1]}$`, 'm'));
  const uses0 = model.islandUses.get(`${used[0]}.${used[1]}`);
  const without = model.logitsAfter(ids);
  assert.equal(model.islandUses.get(`${used[0]}.${used[1]}`), uses0, 'a switched-off island is never picked');
  assert.notDeepEqual(Array.from(without), Array.from(before), 'island off changes');
  const reopened = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 });
  assert.deepEqual(reopened.islandsSwitchedOff, [`${used[0]}.${used[1]}`], 'kept on disk');
  reopened.close();
  model.setIsland(used[0], used[1], true);
  assert.deepEqual(Array.from(model.logitsAfter(ids)), Array.from(before));

  // the meaning space: pieces with the same meaning joined, written as a file anyone can read
  const mn = await import(dist('models && skills/core/open-model/meanings.js'));
  assert.equal(mn.meaningOf(' The'), 'the');
  assert.equal(mn.meaningOf('   '), null);
  const units = mn.buildMeanings(table, (id) => model.inputRow(id));
  const f = mn.writeMeanings(dir, table, units);
  const map = mn.loadMeaningMap(dir);
  for (const u of units) for (const id of u.members.slice(1)) assert.equal(map.get(id), u.members[0]);
  assert.match(readFileSync(f, 'utf8'), /^# Kimi's meaning space/);
  if (units.length) {
    const u = units[0];
    process.env.NEUROCLAW_MEANING_SPACE = 'on';
    let heard;
    try { const m2 = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 }); heard = m2.logitsAfter([u.members[1]]); m2.close(); } finally { delete process.env.NEUROCLAW_MEANING_SPACE; }
    assert.deepEqual(Array.from(heard), Array.from(model.logitsAfter([u.members[0]])), 'with the flag on, a piece is heard as its meaning');
  }
  model.close();
});

test('Kimi writes a document it can move around in, saved as a plain file', async () => {
  const { KimiDocument, writeDocument } = await import(dist('models && skills/core/open-model/kimi-document.js'));
  const file = path.join(work, 'doc', 'plan.md');
  const d = new KimiDocument(file);
  let r = d.apply('# Plan\nwater the beans\nwater the beans\n@write pick tomatoes');
  assert.deepEqual(d.lines, ['# Plan', 'water the beans', 'water the beans', 'pick tomatoes']);
  r = d.apply('@goto 3\n@delete\n@find Plan\n@replace Plan => Garden plan\n@goto 2\n@write buy seeds\n@goto 99\n@frobnicate');
  assert.deepEqual(d.lines, ['# Garden plan', 'buy seeds', 'water the beans', 'pick tomatoes']);
  assert.equal(r.errors.length, 2, r.errors.join('; '));
  assert.match(d.view(), />> cursor/);
  d.save();
  assert.equal(readFileSync(file, 'utf8'), '# Garden plan\nbuy seeds\nwater the beans\npick tomatoes\n');
  // the loop: a writer that answers with commands; the file is saved after every step
  const replies = ['# Notes\nfirst line', '@goto 2\n@write a line in between\n@done'];
  const seen = [];
  const out = writeDocument({ reply: (sys, user) => { seen.push(user); return replies.shift() ?? '@done'; } }, path.join(work, 'doc', 'notes.md'), 'notes');
  assert.ok(out.done);
  assert.equal(out.steps, 2);
  assert.equal(readFileSync(path.join(work, 'doc', 'notes.md'), 'utf8'), '# Notes\na line in between\nfirst line\n');
  assert.match(seen[1], /  2 first line/, 'Kimi sees the document with line numbers');
});

test("Kimi's built-in memory: a snapshot of its own state, not context; exact after a reload", async () => {
  const km = await import(dist('models && skills/core/open-model/kimi-memory.js'));
  const dir = path.join(work, 'linear'); // KDA and MLA layers: both kinds of state are kept
  const model = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 });
  const mem = [5, 40, 77, 12, 9, 130, 61, 3, 88, 21], prompt = [17, 44, 102, 8];
  const greedy = (m, ids) => m.generate(ids, { maxTokens: 6, temperature: 0, seed: 1 }).text;
  const scoreBefore = model.score([...prompt, 1, 2]).nll;
  const withContext = greedy(model, [...mem, ...prompt]);
  const blank = greedy(model, prompt);
  assert.notEqual(blank, withContext, 'the memory changes what Kimi says');
  model.setMemory(mem);
  assert.deepEqual(model.memoryIds, mem);
  const r1 = model.generate(prompt, { maxTokens: 6, temperature: 0, seed: 1 });
  assert.equal(r1.text, withContext, 'remembering = as if the memory had been read first, without it being in the prompt');
  assert.equal(r1.promptTokens, prompt.length);
  assert.equal(greedy(model, prompt), withContext, 'every chat starts again from the snapshot');
  assert.equal(model.score([...prompt, 1, 2]).nll, scoreBefore, 'scoring still starts from blank');
  assert.equal(greedy(model, prompt), withContext, 'and the snapshot survives a score');
  // saved as text and loaded into a fresh model: the same numbers exactly
  const snap = model.memorySnapshotText();
  assert.match(snap, /^# Kimi memory snapshot/);
  assert.match(snap, /layer 1 kda state /); assert.match(snap, /layer 2 mla lat /);
  const m2 = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 });
  assert.ok(m2.loadMemorySnapshot(snap));
  assert.equal(m2.memorySnapshotText(), snap);
  assert.equal(greedy(m2, prompt), withContext);
  assert.equal(m2.loadMemorySnapshot(snap.replace(/^model .*$/m, 'model other')), false, 'a snapshot from another model is refused');
  m2.setMemory([]);
  assert.deepEqual(m2.memoryIds, []);
  m2.close();
  // the flag-gated notes: memory.txt a person can read, snapshot.txt beside it
  process.env.NEUROCLAW_KIMI_SNAPSHOT = 'off';
  assert.equal(km.rememberExchange(model, dir, 'my dog is called Rex', 'Nice name!'), null, 'off when told so');
  delete process.env.NEUROCLAW_KIMI_SNAPSHOT;
  assert.equal(km.kimiMemoryOn(), true, 'on by default');
  process.env.NEUROCLAW_KIMI_SNAPSHOT_PIECES = '120';
  try {
    km.forgetMemory(model, dir);
    const a = km.rememberExchange(model, dir, 'my dog is called Rex', 'Nice name!');
    assert.ok(a.pieces > 0 && a.pieces <= 120);
    const txt = readFileSync(path.join(dir, 'memory', 'memory.txt'), 'utf8');
    assert.match(txt, /They said: my dog is called Rex \| I said: Nice name!/);
    for (let i = 0; i < 6; i++) km.rememberExchange(model, dir, `note number ${i} about the garden and the beans`, 'ok');
    const notes = km.readNotes(dir);
    assert.ok(notes.length < 7 && /note number 5/.test(notes.at(-1)), 'oldest notes drop out to keep it small');
    assert.ok(model.memoryIds.length <= 120);
    const m3 = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 });
    assert.equal(km.openKimiMemory(m3, dir), model.memoryIds.length);
    assert.deepEqual(m3.memoryIds, model.memoryIds);
    assert.equal(greedy(m3, prompt), greedy(model, prompt), 'after a restart Kimi is in the same remembered state');
    // an island switched off: the snapshot is read again with the islands now on
    m3.setIsland(1, 0, false);
    assert.deepEqual(m3.memoryIds, model.memoryIds);
    m3.setIsland(1, 0, true);
    m3.close();
    km.forgetMemory(model, dir);
    assert.deepEqual(model.memoryIds, []);
  } finally { delete process.env.NEUROCLAW_KIMI_SNAPSHOT; delete process.env.NEUROCLAW_KIMI_SNAPSHOT_PIECES; }
  model.close();
});

test('Kimi writes a whole reply in a loop (each word fed back in)', async () => {
  // the loop: on the real runner, many pieces come out, one after another, each fed back in
  const model = new KimiLinearModel(path.join(work, 'linear'), { threads: 1, cacheMB: 0 });
  const steps = [];
  const r = model.generate([17, 44, 102, 8], { maxTokens: 10, temperature: 0, onText: (t) => steps.push(t) });
  assert.ok(r.newTokens > 1 || r.stoppedBy === 'end', `only ${r.newTokens} piece(s), stopped by ${r.stoppedBy}`);
  model.close();
});

test('the loop skill: a learned neuron on Kimi’s state decides when the reply is done; saved as text', async () => {
  const ls = await import(dist('models && skills/core/open-model/loop-skill.js'));
  const dir = path.join(work, 'linear');
  const model = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 });
  const eos = model.config.eosIds[0];
  // generate runs the loop and asks the skill after every piece
  const asked = [];
  const r = model.generate([17, 44, 102, 8], { maxTokens: 10, temperature: 0, loop: (h, n) => { asked.push(n); return n >= 3 ? 'stop' : 'go'; } });
  if (r.stoppedBy === 'end' && r.newTokens < 3) assert.ok(true); else { assert.equal(r.newTokens, 3); assert.deepEqual(asked, [1, 2, 3]); assert.equal(r.stoppedBy, 'end'); }
  // taught on chats that end the same way: it finds the ends and does not stop elsewhere
  const g = rng(5), pick = () => 5 + Math.floor(g() * 200);
  const chats = Array.from({ length: 16 }, () => [...Array.from({ length: 6 + Math.floor(g() * 6) }, pick), 251, eos]);
  // thinking passes end their own way: stop (01), not send (11)
  const thinks = Array.from({ length: 16 }, () => [...Array.from({ length: 6 + Math.floor(g() * 6) }, pick), 252, eos]);
  const ex = ls.loopExamplesFromChats(model, chats, true), exT = ls.loopExamplesFromChats(model, thinks, false);
  assert.deepEqual(ex[0].ends, [chats[0].length - 2]);
  const t = ls.trainLoopSkill(model, [...ex.slice(0, 12), ...exT.slice(0, 12)], [...ex.slice(12), ...exT.slice(12)], { passes: 40 });
  assert.ok(t.heldOut.stopsFound >= 6, `ends found ${t.heldOut.stopsFound}/${t.heldOut.stops}`);
  assert.ok(t.heldOut.falseStops / t.heldOut.goes <= 0.1, `false stops ${t.heldOut.falseStops}/${t.heldOut.goes}`);
  assert.ok(t.heldOut.codesRight >= t.heldOut.stopsFound - 1, `right codes ${t.heldOut.codesRight}/${t.heldOut.stopsFound}`);
  const endOf = (ids) => model.hiddenStates(ids)[ids.length - 2];
  assert.equal(t.skill.code(endOf(chats[14])), '11', 'the end of a reply: send');
  assert.equal(t.skill.code(endOf(thinks[14])), '01', 'the end of thinking: stop, nothing sent');
  assert.equal(t.skill.code(model.hiddenStates(chats[14])[2]).at(-1), '0', 'mid-reply: go on');
  const f = ls.saveLoopSkill(dir, t.skill, 'test');
  assert.match(readFileSync(f, 'utf8'), /^# The loop skill/);
  const back = ls.loadLoopSkill(dir);
  const h = model.hiddenStates(chats[13])[chats[13].length - 2];
  assert.ok(Math.abs(back.pStop(h) - t.skill.pStop(h)) < 1e-4, 'reloads the same');
  assert.equal(ls.loopFor(dir), undefined, 'off by default');
  process.env.NEUROCLAW_LOOP_SKILL = 'on';
  try { const lf = ls.loopFor(dir); assert.equal(lf(endOf(chats[14])), 'stop'); assert.equal(lf.last, '11'); } finally { delete process.env.NEUROCLAW_LOOP_SKILL; }
  rmSync(path.dirname(f), { recursive: true, force: true });
  model.close();
});

test('the research skill: a neuron on Kimi’s state says when to look a question up; findings go to Kimi with sources', async () => {
  const rs = await import(dist('models && skills/core/open-model/research-skill.js'));
  const dir = path.join(work, 'linear');
  const model = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 });
  // Kimi reads the question as a user turn; the tiny model hears each letter as a piece.
  const kimi = {
    config: model.config,
    hiddenStates: (ids) => model.hiddenStates(ids),
    chatIds: (turns) => [292, ...Array.from(turns[0].content, (c) => 5 + (c.charCodeAt(0) % 200)), 290, 293, 295],
  };
  const g = rng(9), word = () => Array.from({ length: 3 + Math.floor(g() * 4) }, () => String.fromCharCode(97 + Math.floor(g() * 26))).join('');
  // questions that need looking up say "today" somewhere; the rest do not
  const make = (n) => Array.from({ length: n }, (_, i) => { const look = i % 2 === 0; const ws = [word(), word(), word()]; if (look) ws.splice(Math.floor(g() * 3), 0, 'today'); return { q: ws.join(' '), look }; });
  const r = rs.trainResearchSkill(kimi, make(48), make(24), { passes: 60 });
  assert.ok(rs.balanced(r.heldOut) >= 0.75, `held out balanced ${rs.balanced(r.heldOut)}`);
  assert.ok(['last', 'mean'].includes(r.skill.at));
  assert.equal(r.heldOut.n, 24);
  const f = rs.saveResearchSkill(dir, r.skill, 'test');
  assert.match(readFileSync(f, 'utf8'), /^# The research skill/);
  const back = rs.loadResearchSkill(dir);
  const { states, from } = rs.questionStates(kimi, 'abc today xyz');
  assert.equal(from, 1, 'the question starts after the user marker');
  assert.ok(Math.abs(back.p(states, from) - r.skill.p(states, from)) < 1e-4, 'reloads the same');
  assert.equal(rs.researchSkillOn(), false, 'off by default');
  // read on many computers, taught on one: a read question survives a line of text exactly
  const sets = { train: [{ q: 'abc today xyz', look: true }], held: [] };
  const line = rs.readQuestionLine('train', 0, rs.readQuestion(kimi, sets.train[0]));
  const parsed = rs.parseReadQuestionLines(`log noise ${line} more`, sets);
  assert.deepEqual(Array.from(parsed.train[0].last), Array.from(rs.readQuestion(kimi, sets.train[0]).last));
  assert.throws(() => rs.parseReadQuestionLines(line, { train: [{ q: 'x', look: false }], held: [] }), /does not match/);
  // what the researcher found, as Kimi's note: held-up statements with numbered sources
  const note = rs.findingsNote({
    question: 'q', answer: 'Ice floats because it is less dense than water.', conclusion: 'supported',
    sources: ['https://a.example', 'mem:1'],
    hypotheses: [
      { statement: 'Ice is less dense than water.', outcome: 'supported', suggestedBy: ['https://a.example'], decisive: [{ origin: 'mem:1', sentence: 's' }] },
      { statement: 'Ice is denser than water.', outcome: 'refuted', suggestedBy: [], decisive: [{ origin: 'mem:1', sentence: 's' }] },
    ],
  });
  assert.match(note, /held up: Ice is less dense than water\. \[1\]\[2\]/);
  assert.match(note, /refuted: Ice is denser than water\. \[2\]/);
  assert.match(note, /\[1\] https:\/\/a\.example\n\[2\] mem:1/);
  assert.match(rs.findingsNote({ question: 'q', answer: null, conclusion: 'inconclusive', sources: [], hypotheses: [] }), /could not find it rather than guessing/);
  assert.deepEqual(rs.growNotes({ hypotheses: [{ statement: 'Ice is less dense than water.', outcome: 'supported' }, { statement: 'x', outcome: 'refuted' }] }), ['Ice is less dense than water.']);
  // the built-in teaching set: both kinds, held-out questions not in training
  assert.ok(rs.RESEARCH_TRAIN.filter((x) => x.look).length >= 50 && rs.RESEARCH_TRAIN.filter((x) => !x.look).length >= 50);
  const seen = new Set(rs.RESEARCH_TRAIN.map((x) => x.q));
  assert.ok(rs.RESEARCH_HELD.every((x) => !seen.has(x.q)));
  rmSync(path.dirname(f), { recursive: true, force: true });
  model.close();
});

test('several AIs writing at once on one Kimi write exactly what each writes alone, from its memory too (batch-decode.ts)', async () => {
  const prompts = [ids, ids.slice(0, 5), [12, 99, 200], ids.slice(3)];
  const greedy = prompts.map(() => ({ maxTokens: 6, temperature: 0 }));
  const sampled = prompts.map((_, i) => ({ maxTokens: 5, temperature: 0.9, seed: 3 + i }));
  for (const dir of [path.join(work, 'q8'), path.join(work, 'linear')]) {
    const m = new KimiLinearModel(dir, { threads: 2, cacheMB: 0 });
    try {
      for (const memory of [[], [5, 61, 18, 40]]) {
        m.setMemory(memory);
        for (const opts of [greedy, sampled]) {
          const alone = prompts.map((p, i) => m.generate(p, opts[i]));
          const many = m.generateMany(prompts, opts);
          assert.deepEqual(many.map((r) => r.text), alone.map((r) => r.text), `${path.basename(dir)} memory ${memory.length}`);
        }
      }
      m.setMemory([]);
    } finally { m.close(); }
  }
});

test('a time limit shrinks the running Kimi: fewer islands a piece, then whole again (pace.ts)', async () => {
  const dir = path.join(work, 'q8');
  const model = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 });
  try {
    const whole = model.generate(ids, { maxTokens: 5, temperature: 0, seed: 1 });
    // no time asked: the same reply as before, measured
    const same = model.generate(ids, { maxTokens: 5, temperature: 0, seed: 1, paceMs: null });
    assert.equal(same.text, whole.text);
    assert.equal(same.pace.islandsFull, 2);
    assert.equal(same.pace.islandsAvg, 2);
    assert.equal(same.pace.targetMs, null);
    assert.ok(same.pace.canShrink);
    assert.ok(same.pace.totalMs >= 0 && same.pace.firstPieceMs >= 0);
    // as fast as it goes: one island a piece
    const fast = model.generate(ids, { maxTokens: 5, temperature: 0, seed: 1, paceMs: 0 });
    assert.equal(fast.pace.islandsAvg, 1);
    assert.equal(fast.pace.targetMs, 0);
    // a shrunk reply really runs another (smaller) network: its scores differ from the whole one
    let fewer = 0;
    const realIslands = model['islands'].bind(model);
    model['islandsNow'] = 1;
    const shrunk = model.logitsAfter(ids);
    model['islandsNow'] = null;
    const full = model.logitsAfter(ids);
    for (let i = 0; i < full.length; i++) if (Math.abs(full[i] - shrunk[i]) > 1e-6) fewer++;
    assert.ok(fewer > 0, 'one island a piece changes the scores');
    assert.ok(realIslands);
    // and afterwards it is whole again
    const again = model.generate(ids, { maxTokens: 5, temperature: 0, seed: 1 });
    assert.equal(again.text, whole.text);
    assert.equal(again.pace.islandsAvg, 2);
    // a time limit already past: it stops at once (the caller's shouldStop ends it at the limit) and says so
    const due = Date.now() - 1;
    const late = model.generate(ids, { maxTokens: 50, temperature: 0, seed: 1, deadlineAt: () => due, shouldStop: () => Date.now() >= due });
    assert.equal(late.newTokens, 0);
    assert.equal(late.pace.cutAtLimit, true);
    // a roomy limit: the whole reply, the same words
    const roomy = model.generate(ids, { maxTokens: 5, temperature: 0, seed: 1, deadlineAt: () => Date.now() + 600000 });
    assert.equal(roomy.text, whole.text);
  } finally { model.close(); }
});

const { buildKimiNet, netToText, netFromText } = await import(dist('models && skills/core/open-model/kimi-net.js'));

/** A model with the reply path run as a network (net.txt) or as the fixed program (NEUROCLAW_KIMI_NET=off). */
function loadAs(dir, net, opts = {}) {
  const before = process.env.NEUROCLAW_KIMI_NET;
  process.env.NEUROCLAW_KIMI_NET = net ? 'on' : 'off';
  try { return new KimiLinearModel(dir, { threads: 1, cacheMB: 0, ...opts }); }
  finally { if (before === undefined) delete process.env.NEUROCLAW_KIMI_NET; else process.env.NEUROCLAW_KIMI_NET = before; }
}

test('Kimi run as a network (net.txt) writes exactly what the fixed program wrote, bit for bit, on both model kinds', async () => {
  for (const dir of [path.join(work, 'q8'), path.join(work, 'linear')]) {
    rmSync(path.join(dir, 'net'), { recursive: true, force: true });
    const asNet = loadAs(dir, true), fixed = loadAs(dir, false);
    try {
      assert.ok(asNet.net && !fixed.net);
      assert.equal(asNet.netNote, 'built');
      assert.ok(readFileSync(path.join(dir, 'net', 'net.txt'), 'utf8').includes('words <= read final'), 'the network is written out to open');
      for (const chunk of [32, 5, 1]) assert.deepEqual(Array.from(asNet.logitsAfter(ids, chunk)), Array.from(fixed.logitsAfter(ids, chunk)), `${path.basename(dir)} chunk ${chunk}`);
      assert.deepEqual(asNet.score(ids), fixed.score(ids));
      assert.deepEqual(asNet.hiddenStates(ids.slice(0, 6)).map((h) => Array.from(h)), fixed.hiddenStates(ids.slice(0, 6)).map((h) => Array.from(h)));
      assert.deepEqual(asNet.hiddenStatesAfter(ids.slice(0, 4), ids.slice(4), 2).map((h) => Array.from(h)), fixed.hiddenStatesAfter(ids.slice(0, 4), ids.slice(4), 2).map((h) => Array.from(h)), 'stopping after 2 layers');
      for (const o of [{ maxTokens: 8, temperature: 0 }, { maxTokens: 8, temperature: 0.9, seed: 11 }]) {
        const a = asNet.generate(ids, o), b = fixed.generate(ids, o);
        assert.equal(a.text, b.text);
        assert.equal(a.newTokens, b.newTokens);
      }
      const prompts = [ids, ids.slice(2, 7)], opts = prompts.map((_, i) => ({ maxTokens: 5, temperature: 0.8, seed: 5 + i }));
      assert.deepEqual(asNet.generateMany(prompts, opts).map((r) => r.text), fixed.generateMany(prompts, opts).map((r) => r.text), 'several AIs at once');
      asNet.setMemory([5, 61, 18]); fixed.setMemory([5, 61, 18]);
      assert.equal(asNet.generate(ids, { maxTokens: 6, temperature: 0 }).text, fixed.generate(ids, { maxTokens: 6, temperature: 0 }).text, 'from the memory snapshot');
    } finally { asNet.close(); fixed.close(); }
  }
});

test('the network file is what the AI runs: an edit changes how it talks, a broken file falls back to the built one', async () => {
  const dir = path.join(work, 'q8'), file = path.join(dir, 'net', 'net.txt');
  rmSync(path.join(dir, 'net'), { recursive: true, force: true });
  const built = loadAs(dir, true);
  const base = Array.from(built.logitsAfter(ids));
  built.close();
  const text = readFileSync(file, 'utf8');
  const shape = { dim: C.hidden_size, layers: C.num_hidden_layers, vocab: C.vocab_size, experts: C.n_routed_experts, expertsUsed: C.num_experts_per_tok, firstDense: 1, kdaLayers: new Set(), sharedExperts: 1 };
  assert.equal(netToText(netFromText(text, shape)), text, 'reads back as written');
  assert.equal(netToText(buildKimiNet(shape)), text);
  // skip layer 2's islands: its stream is just what came out of attention
  writeFileSync(file, text.replace('stream.3 <= add mid.2 ff.2', 'stream.3 <= add mid.2'));
  const edited = loadAs(dir, true);
  try {
    assert.equal(edited.netNote, 'from net.txt');
    assert.notDeepEqual(Array.from(edited.logitsAfter(ids)), base, 'the edit changed the scores');
  } finally { edited.close(); }
  // greedy choose line wins over the chat's temperature
  writeFileSync(file, text.replace('word <= choose words', 'word <= choose words temperature=0'));
  const greedy = loadAs(dir, true), fixed = loadAs(dir, false);
  try {
    assert.equal(greedy.generate(ids, { maxTokens: 6, temperature: 1.5, seed: 9 }).text, fixed.generate(ids, { maxTokens: 6, temperature: 0 }).text);
  } finally { greedy.close(); fixed.close(); }
  for (const broken of [text.replace('mid.0 <= add stream.0 att.0', 'mid.0 <= add stream.0 att.9'), text.replace('words <= read final', ''), text + 'x <= dense ffin.1 layer=1\n']) {
    writeFileSync(file, broken);
    const m = loadAs(dir, true);
    try {
      assert.match(m.netNote, /net\.txt not used/);
      assert.deepEqual(Array.from(m.logitsAfter(ids)), base, 'runs the built network');
    } finally { m.close(); }
  }
  rmSync(path.join(dir, 'net'), { recursive: true, force: true });
});

test('Kimi keeps its state after reading the instructions: a new chat and a restart read only the message, to the same reply', async () => {
  for (const kind of ['q8', 'linear']) {
    const dir = path.join(work, kind), seen = path.join(dir, 'openings');
    rmSync(seen, { recursive: true, force: true });
    const m0 = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 });
    const chat = (text) => kimiLinearChatIds(m0.pieces, [{ role: 'system', content: 'be kind and short in the answer' }, { role: 'user', content: text }]);
    const [a, b] = [chat('the inner one'), chat('another')];
    m0.close();
    const reply = (list) => {
      const m = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 });
      try { return list.map((q) => m.generate(q, { maxTokens: 6, temperature: 0 })); } finally { m.close(); }
    };
    process.env.NEUROCLAW_KIMI_OPENINGS = 'off';
    const want = [reply([a])[0], reply([b])[0]];
    delete process.env.NEUROCLAW_KIMI_OPENINGS;
    assert.ok(!existsSync(seen), 'off writes nothing');
    const [first, second] = reply([a, b]);
    assert.equal(first.reusedTokens, 0);
    assert.ok(second.reusedTokens > 5, 'a second chat with the same instructions starts after them');
    const again = reply([a])[0];
    assert.equal(again.reusedTokens, second.reusedTokens, 'also after a restart');
    assert.deepEqual([first.text, second.text, again.text], [want[0].text, want[1].text, want[0].text]);
    assert.equal(readdirSync(seen).length, 1);
    // a damaged file is read around, not trusted
    writeFileSync(path.join(seen, readdirSync(seen)[0]), 'x');
    assert.equal(reply([a])[0].text, want[0].text);
  }
});

test('chats that share a start read it once: the longest of what still matches and the kept instructions, with a memory too', async () => {
  for (const kind of ['q8', 'linear']) {
    const dir = path.join(work, kind);
    rmSync(path.join(dir, 'openings'), { recursive: true, force: true });
    const m = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 });
    const say = (q, max = 6) => m.generate(q, { maxTokens: max, temperature: 0 });
    const chat = (system, text) => kimiLinearChatIds(m.pieces, [{ role: 'system', content: system }, { role: 'user', content: text }]);
    const shared = (x, y) => { let n = 0; while (n < x.length && x[n] === y[n]) n++; return n; };
    const one = chat('be kind and short in the answer', 'the inner one and the other: do the first part');
    const two = chat('be kind and short in the answer', 'the inner one and the other: now the second');
    const elsewhere = chat('be long and dry', 'the inner one');
    const opening = one.indexOf(m.pieces.idOf('<|im_middle|>'), one.indexOf(m.pieces.idOf('<|im_end|>'))) + 1;
    const start = shared(one, two);
    assert.ok(start > opening && shared(one, elsewhere) < opening, 'the chats share what this test needs');
    try {
      for (const memory of [[], [17, 44, 102, 8]]) {
        process.env.NEUROCLAW_KIMI_OPENINGS = 'off';
        const want = [one, two].map((q) => { m.setMemory(memory); return say(q).text; });
        delete process.env.NEUROCLAW_KIMI_OPENINGS;
        m.setMemory(memory);
        assert.equal(say(one).reusedTokens, 0);
        // two agents of one split chat: a model of MLA layers keeps all they share, a running state (KDA) goes back to the instructions
        const second = say(two);
        assert.equal(second.reusedTokens, kind === 'q8' ? start : opening);
        assert.equal(second.text, want[1]);
        // after a chat with other instructions, the kept ones are used and not only the few pieces that match
        say(elsewhere);
        const back = say(one);
        assert.equal(back.reusedTokens, opening);
        assert.equal(back.text, want[0]);
      }
    } finally { delete process.env.NEUROCLAW_KIMI_OPENINGS; m.close(); }
  }
});

test('a reply told to stop stops while it is still reading the message, and the next one is clean', async () => {
  const m = new KimiLinearModel(path.join(work, 'linear'), { threads: 1, cacheMB: 0 });
  try {
    const want = m.generate(ids, { maxTokens: 5, temperature: 0 }).text;
    let asked = 0;
    const r = m.generate([...ids].reverse(), { maxTokens: 5, temperature: 0, shouldStop: () => ++asked > 1 });
    assert.equal(r.stoppedBy, 'stopped');
    assert.equal(r.newTokens, 0, 'stopped before its first word');
    assert.equal(m.generate(ids, { maxTokens: 5, temperature: 0 }).text, want);
  } finally { m.close(); }
});

test('looking ahead for the next message costs only its own words and leaves the chat exactly as it was, on both model kinds', async () => {
  for (const kind of ['q8', 'linear']) {
    rmSync(path.join(work, kind, 'openings'), { recursive: true, force: true });
    const m = new KimiLinearModel(path.join(work, kind), { threads: 1, cacheMB: 0 });
    const plain = new KimiLinearModel(path.join(work, kind), { threads: 1, cacheMB: 0 });
    try {
      const o = { maxTokens: 6, temperature: 0 };
      const talk = kimiLinearChatIds(m.pieces, [{ role: 'user', content: 'the inner one' }]);
      assert.equal(m.generate(talk, o).text, plain.generate(talk, o).text);
      const pieces = m.heldPieces;
      const guess = m.lookAhead(o);
      assert.ok(guess.reusedTokens >= pieces - 1, `${kind}: the chat was read again (${guess.reusedTokens} of ${pieces})`);
      assert.equal(m.heldPieces, pieces);
      // What was said, the reply as it is held, and a new message: the same as if nobody had looked ahead.
      const more = [...m.cached, m.pieces.idOf('<|im_end|>'), m.pieces.idOf('<|im_user|>'), ...m.pieces.encode('user'), m.pieces.idOf('<|im_middle|>'), ...m.pieces.encode('another')];
      const a = m.generate(more, o), b = plain.generate(more, o);
      assert.equal(a.reusedTokens, b.reusedTokens, `${kind}: as much is reused as without it`);
      assert.equal(a.text, b.text);
      assert.deepEqual(Array.from(m.logitsAfter(more)), Array.from(plain.logitsAfter(more)));
    } finally { m.close(); plain.close(); }
  }
});

test('drawing a chat back out: reading on from what is held leaves it as it was, and a reply is the same when nothing came out', async () => {
  for (const kind of ['q8', 'linear']) {
    const m = new KimiLinearModel(path.join(work, kind), { threads: 1, cacheMB: 0 });
    try {
      assert.equal(m.readOn([1, 2], { maxTokens: 4 }), null, 'nothing is held');
      const o = { maxTokens: 6, temperature: 0 }, talk = kimiLinearChatIds(m.pieces, [{ role: 'user', content: 'the inner one' }]);
      m.generate(talk, o);
      const held = m.cached.slice(), next = [m.pieces.idOf('<|im_end|>'), ...m.pieces.encode('notes')];
      const r = m.readOn(next, o);
      assert.equal(r.promptTokens - r.reusedTokens, next.length, `${kind}: only the question was read`);
      assert.deepEqual(m.cached, held);
      assert.deepEqual([m.toRead([...held, 1, 2]), m.toRead([1]), m.toRead(held)], [2, 1, 0]);
      assert.equal(m.readOn(next, { maxTokens: m.maxContext }), null, 'no room');
    } finally { m.close(); }
  }
  const { OpenBrain } = await import(dist('models && skills/core/open-model/open-brain.js'));
  const home = path.join(work, 'draw-home'), saved = process.env.CORONA_DATA_DIR;
  mkdirSync(path.join(home, 'open-models'), { recursive: true });
  symlinkSync(path.join(work, 'q8'), path.join(home, 'open-models', 'moonlight-16b'));
  mkdirSync(path.join(home, 'config'));
  writeFileSync(path.join(home, 'config', 'settings.json'), '{"model":{"brain":"kimi"}}');
  Object.assign(process.env, { CORONA_DATA_DIR: home, NEUROCLAW_SHARED_SKILLS: 'off' });
  const turns = Array.from({ length: 9 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `turn ${i}` }));
  const said = {}, prompts = {};
  try {
    for (const on of ['off', 'on']) {
      process.env.NEUROCLAW_DRAW_OUT = on;
      const brain = new OpenBrain();
      try {
        assert.ok(await brain.prepare({ allowDownload: false }), brain.getStatus().detail);
        // With little time a long chat is not read whole: only the newest turns that can be read in half of it.
        prompts[on] = (await brain.chat(turns, { maxTokens: 4, temperature: 0, deadlineMs: 2000 })).promptTokens;
        const r = await brain.chat(turns, { maxTokens: 12, temperature: 0 });
        assert.equal(await brain.drawOut(r.text), null); // random weights write no notes, and off there is nothing to do
        said[on] = [r.text, (await brain.chat([...turns, { role: 'assistant', content: r.text }, { role: 'user', content: 'more' }], { maxTokens: 12, temperature: 0 })).text];
      } finally { await brain.close(); }
    }
    assert.deepEqual(said.on, said.off);
    assert.ok(prompts.on < prompts.off, JSON.stringify(prompts));
  } finally {
    for (const k of ['NEUROCLAW_DRAW_OUT', 'NEUROCLAW_SHARED_SKILLS']) delete process.env[k];
    if (saved === undefined) delete process.env.CORONA_DATA_DIR; else process.env.CORONA_DATA_DIR = saved;
  }
});

test('command code is the only way out, whatever Kimi would rather write: one AI, several at once, looking ahead, and in single bytes', async () => {
  const { CommandGate, commandTurns, readProgram } = await import(dist('models && skills/core/open-model/command-io.js'));
  for (const kind of ['q8', 'linear']) {
    const m = new KimiLinearModel(path.join(work, kind), { threads: 1, cacheMB: 0 });
    try {
      const turns = commandTurns([{ role: 'system', content: 'Be kind.' }, { role: 'user', content: 'hi é' }]);
      const only = new Set(m.pieces.bytePieces);
      assert.equal(only.size, 256);
      const spelled = m.chatIds(turns, true);
      assert.ok(spelled.every((id) => only.has(id) || m.pieces.isMarker(id)), 'every character goes in as its bytes');
      assert.equal(m.pieces.decode(spelled), m.pieces.decode(m.chatIds(turns)), 'the same text either way');
      const isCode = (text, names) => {
        const g = new CommandGate(names);
        g.take(Buffer.from(text, 'utf8'));
        const p = readProgram(text);
        assert.equal(p.cut, !g.canEnd() , text);
        return p;
      };
      // Random weights would write noise; through the gate it can only be the start of a program.
      for (const bytes of [false, true]) for (let seed = 1; seed <= 6; seed++) {
        const names = ['say', 'read_file'];
        const r = m.generate(m.chatIds(turns, bytes), { maxTokens: 120, temperature: seed % 2 ? 0.9 : 0, topK: 40, seed, gated: { gate: new CommandGate(names), ...(bytes ? { only } : {}) } });
        assert.ok(r.text.length > 0);
        isCode(r.text, names);
        // (a letter cut in half by the length limit reads back as a mark of another length)
        if (bytes && !r.text.endsWith('\ufffd')) assert.equal(r.newTokens, Buffer.byteLength(r.text), 'one piece a byte');
        assert.ok(!r.text.slice(0, -1).includes('\ufffd'), 'whole letters only');
      }
      const many = m.generateMany([m.chatIds(turns), m.chatIds(turns)], [1, 2].map((seed) => ({ maxTokens: 30, seed, gated: { gate: new CommandGate(['say']) } })));
      for (const r of many) assert.ok(isCode(r.text, ['say']) && r.text.startsWith('say(`'.slice(0, r.text.length)));
      m.generate(m.chatIds(turns), { maxTokens: 6, temperature: 0, gated: { gate: new CommandGate(['say']) } });
      const guess = m.lookAhead({ maxTokens: 12, temperature: 0, gated: { gate: new CommandGate(['hear']) } });
      assert.ok(guess.text.startsWith('hear(`'), guess.text);
    } finally { m.close(); }
  }
});

test('the app\'s own path with NEUROCLAW_COMMAND_IO=on: the reply, the words shown while it writes, and the turn all come from the code', async () => {
  const { OpenBrain } = await import(dist('models && skills/core/open-model/open-brain.js'));
  const { runForPerson } = await import(dist('models && skills/core/ai-lane.js'));
  const { CommandGate, readProgram } = await import(dist('models && skills/core/open-model/command-io.js'));
  const L = await import(dist('models && skills/core/bun-loop.js'));
  const { sharedBunCommands } = await import(dist('models && skills/core/bun-commands.js'));
  const turns = [{ role: 'user', content: 'hi' }];
  const home = path.join(work, 'home'), saved = process.env.CORONA_DATA_DIR;
  mkdirSync(path.join(home, 'open-models'), { recursive: true });
  symlinkSync(path.join(work, 'q8'), path.join(home, 'open-models', 'moonlight-16b'));
  process.env.CORONA_DATA_DIR = home;
  // Kimi chosen in Settings: without that only the own network answers.
  mkdirSync(path.join(home, 'config'));
  writeFileSync(path.join(home, 'config', 'settings.json'), '{"model":{"brain":"kimi"}}');
  for (const [bytes, parallel] of [['off', '0'], ['on', '0'], ['off', '1']]) {
    process.env.NEUROCLAW_COMMAND_IO = 'on'; process.env.NEUROCLAW_KIMI_BYTES = bytes; process.env.NEUROCLAW_PARALLEL_AI = parallel; process.env.NEUROCLAW_SHARED_SKILLS = 'off';
    const brain = new OpenBrain();
    try {
      assert.ok(await brain.prepare({ allowDownload: false }), brain.getStatus().detail);
      sharedBunCommands().clear();
      const turn = L.sharedBunLoop().open();
      let shown = '';
      const r = await runForPerson(() => L.inTurn(turn, () => brain.chat(turns, { maxTokens: 40, temperature: 0.8, topK: 40, seed: 3, onText: (t) => { shown += t; } })));
      new CommandGate(['say']).take(Buffer.from(r.source, 'utf8'));
      assert.ok(r.source.startsWith('say(`'));
      const p = readProgram(r.source);
      assert.equal(r.text, p.text.trim());
      assert.ok(shown && r.text.startsWith(shown.trim()) && r.text.length - shown.trim().length <= 2, 'shown as it was written (a last letter of several bytes waits for the next piece)');
      assert.equal(turn.read(L.CODE_FILE), r.source);
      assert.deepEqual(sharedBunCommands().recent().map((c) => c.command), p.calls.map(() => 'say'));
    } finally {
      await brain.close();
      for (const k of ['NEUROCLAW_COMMAND_IO', 'NEUROCLAW_KIMI_BYTES', 'NEUROCLAW_PARALLEL_AI', 'NEUROCLAW_SHARED_SKILLS']) delete process.env[k];
    }
  }
  // With live edits on, how to edit is part of what it reads, in command code too.
  const read = {};
  for (const live of ['off', 'on']) {
    process.env.NEUROCLAW_LIVE_EDIT = live; process.env.NEUROCLAW_SHARED_SKILLS = 'off';
    const brain = new OpenBrain();
    try {
      assert.ok(await brain.prepare({ allowDownload: false }));
      read[live] = (await brain.chat(turns, { maxTokens: 6, temperature: 0 })).promptTokens;
    } finally { await brain.close(); delete process.env.NEUROCLAW_LIVE_EDIT; delete process.env.NEUROCLAW_SHARED_SKILLS; }
  }
  assert.ok(read.on > read.off + 50, `${read.off} pieces without, ${read.on} with`);
  if (saved === undefined) delete process.env.CORONA_DATA_DIR; else process.env.CORONA_DATA_DIR = saved;
});

// ── memory and the translators as net skills (memory-skill.ts, translator-skills.ts) ──

const chatOf = (model, q, a) => { const ask = model.chatIds([{ role: 'user', content: q }]); return { ask, ids: [...ask, ...model.pieces.encode(a), model.config.eosIds[0]] }; };

test('the memory skill: a note opens on what the message is about, everything else is untouched, and it is forgotten exactly', async () => {
  const M = await import(dist('models && skills/core/open-model/memory-skill.js'));
  const dir = path.join(work, 'memory-model');
  mkdirSync(dir, { recursive: true });
  const model = new KimiLinearModel(path.join(work, 'linear'), { threads: 1, cacheMB: 0 });
  // The tiny Kimi has random weights and cannot write questions, so its writing is played; its states are its own.
  const note = 'Your dog is called Rex.', asks = ['What is my dog called?', 'How did you know my dog is Rex?', 'What is the name of my dog?', 'dogs?'];
  let turn = 0;
  // It writes its questions in command code (say) when it is asked through the memory's door, and plain otherwise.
  const read = [];
  const kimi = {
    config: model.config, layerCount: model.layerCount, pieces: model.pieces, chatIds: (t) => { read.push(t.at(-1).content); return model.chatIds(t); }, aside: (f) => model.aside(f),
    hiddenStatesAfter: (...a) => model.hiddenStatesAfter(...a), generate: (_p, o) => { const q = asks[turn++ % asks.length]; return { text: o?.gated ? `say(\`${q}\`)` : q, stoppedBy: 'end' }; },
  };
  assert.deepEqual(M.questionsFor(kimi, note, { questions: 3 }), [asks[0], asks[2]], 'a question that already says it, or is not about the person, is left out');
  const memory = new M.MemorySkill(model.config.dim);
  assert.deepEqual(memory.recall(kimi, asks[0]), [], 'an empty memory never opens');
  assert.equal(M.remember(kimi, dir, memory, note, { questions: 2 }), 3, 'one neuron for the note and one for each question');
  read.length = 0;
  assert.deepEqual(memory.recall(kimi, asks[0]), [note]);
  assert.deepEqual(read, [`hear(\`${asks[0]}\`)`, 'hear(``)'], 'it reads the message as a command');
  assert.deepEqual(memory.recall(kimi, 'x'.repeat(5000)), [], 'a long text is not a question about the person');

  // Shut, the chat is the very same one; open, only the last message has the note next to it.
  const turns = [{ role: 'user', content: 'one' }, { role: 'assistant', content: 'two' }, { role: 'user', content: 'three' }];
  assert.equal(M.remindOf(turns, []), turns);
  const heard = M.remindOf(turns, [note]);
  assert.deepEqual(heard.slice(0, 2), turns.slice(0, 2));
  assert.ok(heard[2].content.includes(`- ${note}`) && heard[2].content.endsWith('\n\nthree'));

  // Looking something up in the memory leaves the chat that is held as it was, on a running-state (KDA) model too.
  const ids = model.chatIds(turns);
  const plain = model.generate(ids, { maxTokens: 6, temperature: 0 });
  const pieces = model.heldPieces;
  memory.recall(kimi, asks[0]);
  assert.equal(model.heldPieces, pieces);
  const on = [...ids, ...model.pieces.encode(plain.text), 17, 44];
  const after = model.generate(on, { maxTokens: 6, temperature: 0 }).text;
  model.resetCache();
  assert.equal(after, model.generate(on, { maxTokens: 6, temperature: 0 }).text);

  // From its file, the same; switched off or forgotten, nothing opens.
  const back = M.loadMemorySkill(dir, model.config.dim);
  assert.deepEqual(back.recall(kimi, asks[0]), [note]);
  assert.equal(statSync(M.memorySkillFile(dir)).mode & 0o777, 0o600, 'only the person can read it');
  back.enabled = false;
  assert.deepEqual(back.recall(kimi, asks[0]), []);
  back.enabled = true;
  assert.ok(back.forget(note));
  assert.deepEqual(back.recall(kimi, asks[0]), []);
  assert.throws(() => M.MemorySkill.fromText('version 2\ndim 64\nnote 2026-12-25 a\nneuron AAAA\n'), /line 4/);

  // A memory written before that goes on being read as plain turns: its neurons fit nothing else.
  assert.equal(back.code, true);
  const before = M.MemorySkill.fromText(back.toText().replace('reads commands\n', ''));
  assert.equal(before.code, false);
  assert.equal(M.MemorySkill.fromText(before.toText()).code, false);

  // A file of the first version keeps its notes, and the next note gives them neurons.
  const old = M.MemorySkill.fromText(`dim ${model.config.dim}\nenabled true\nmean AAAA\nnote 2026-12-25 ${note}\nneuron 0.45 3 AAAA\n`);
  assert.deepEqual([old.notes.length, old.neurons, old.recall(kimi, asks[0]).length], [1, 0, 0]);
  M.remember(kimi, dir, old, 'You like tea.', { questions: 1 });
  assert.ok(old.recall(kimi, asks[0]).includes(note));
  M.forgetAll(dir);
  assert.equal(M.loadMemorySkill(dir, model.config.dim), null);
  assert.equal(M.memorySkillOn(), true, 'on by default');
  process.env.NEUROCLAW_MEMORY_SKILL = 'off';
  try { assert.equal(M.memorySkillOn(), false, 'can be switched off'); } finally { delete process.env.NEUROCLAW_MEMORY_SKILL; }
  model.close();
});

test('a chat in the app is reminded of what the memory skill opened, and an incognito one is not', async () => {
  const M = await import(dist('models && skills/core/open-model/memory-skill.js'));
  const { Worker } = await import('node:worker_threads');
  const dir = path.join(work, 'memory-app');
  cpSync(path.join(work, 'linear'), dir, { recursive: true });
  const asked = 'What is my dog called?', note = 'Your dog is called Rex.';
  const model = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 });
  const memory = new M.MemorySkill(model.config.dim);
  M.remember({
    config: model.config, layerCount: model.layerCount, pieces: model.pieces, chatIds: (t) => model.chatIds(t), aside: (f) => model.aside(f),
    hiddenStatesAfter: (...a) => model.hiddenStatesAfter(...a), generate: () => ({ text: `say(\`${asked}\`)`, stoppedBy: 'end' }),
  }, dir, memory, note, { questions: 1 });
  const turns = [{ role: 'user', content: asked }];
  const { commandTurns } = await import(dist('models && skills/core/open-model/command-io.js'));
  const inCommands = (t) => model.chatIds(commandTurns(t)).length;
  const plain = inCommands(turns), reminded = inCommands(M.remindOf(turns, [note]));
  assert.ok(reminded > plain);
  model.close();

  // The worker the app itself runs Kimi in (open-brain.ts), so what sits between the chat and the skill is tested too.
  const worker = new Worker(new URL(dist('models && skills/core/open-model/brain-worker.js')), { workerData: { cancel: new Int32Array(new SharedArrayBuffer(4)) } });
  const answer = (msg, type) => new Promise((resolve, reject) => {
    const hear = (m) => { if (m.type === type || m.type === 'error') { worker.off('message', hear); m.type === 'error' ? reject(new Error(m.message)) : resolve(m); } };
    worker.on('message', hear);
    worker.postMessage(msg);
  });
  try {
    await answer({ type: 'load', dir, threads: 1 }, 'loaded');
    const pieces = async (id, options) => (await answer({ type: 'chat', id, turns, options: { maxTokens: 2, temperature: 0, ...options } }, 'done')).result.promptTokens;
    assert.equal(await pieces(1, {}), plain, "the app's own questions are not reminded");
    assert.equal(await pieces(2, { asked }), reminded);
    assert.equal(await pieces(3, { asked, incognito: true }), plain);
  } finally { await worker.terminate(); }
});

test("Kimi's memory snapshot is on in the app, and keeps only what was said in a chat that may be kept", async () => {
  const { Worker } = await import('node:worker_threads');
  const dir = path.join(work, 'snapshot-app'), file = path.join(dir, 'memory', 'memory.txt');
  cpSync(path.join(work, 'linear'), dir, { recursive: true });
  rmSync(path.join(dir, 'memory'), { recursive: true, force: true });
  const worker = new Worker(new URL(dist('models && skills/core/open-model/brain-worker.js')), { workerData: { cancel: new Int32Array(new SharedArrayBuffer(4)) } });
  const answer = (msg, type) => new Promise((resolve, reject) => {
    const hear = (m) => { if (m.type === type || m.type === 'error') { worker.off('message', hear); m.type === 'error' ? reject(new Error(m.message)) : resolve(m); } };
    worker.on('message', hear);
    worker.postMessage(msg);
  });
  // The list of skills is answered only once the note after the reply is written.
  const chat = async (id, content, options) => {
    await answer({ type: 'chat', id, turns: [{ role: 'user', content }], options: { maxTokens: 2, temperature: 0, ...options } }, 'done');
    await answer({ type: 'netskills', id: id + 100 }, 'done');
  };
  try {
    await answer({ type: 'load', dir, threads: 1 }, 'loaded');
    await chat(1, 'secret', { asked: 'secret', incognito: true });
    // Ideas and the hive's tools on an incognito chat: a question of the app's own, with the chat inside it.
    await chat(2, 'The chat so far: Person: secret', {});
    assert.ok(!existsSync(file), 'nothing of an incognito chat is written down');
    await chat(3, 'my dog is Rex', { asked: 'my dog is Rex' });
    assert.match(readFileSync(file, 'utf8'), /They said: my dog is Rex/);
    assert.doesNotMatch(readFileSync(file, 'utf8'), /secret/);
  } finally { await worker.terminate(); }
});

test('the thinking skill: one neuron learns which questions thinking helps with, and is installed only when that pays', async () => {
  const T = await import(dist('models && skills/core/open-model/thinking-skill.js'));
  const dir = path.join(work, 'linear');
  const model = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 });
  const g = rng(3), word = () => String.fromCharCode(97 + Math.floor(g() * 26));
  const lessons = Array.from({ length: 40 }, (_, i) => {
    const hard = i % 2 === 0, q = `${word()}${word()} ${hard ? '17 x 24 =' : 'hello the'}`;
    return { q, state: model.stateAfter(model.chatIds(T.oneTurn(q))), plainRight: !hard, thoughtRight: true };
  });
  const skill = T.teachThinking(lessons.slice(0, 28));
  const s = T.scoreThinking(skill, lessons.slice(28));
  assert.deepEqual([s.never, s.chosen, s.thoughts], [6, 12, 6]);
  assert.ok(T.thinkingWorthIt(s));
  assert.equal(T.thinkingWorthIt({ n: 12, never: 9, always: 9, chosen: 9, thoughts: 3 }), false, 'no more right answers: not installed');
  assert.throws(() => T.teachThinking(lessons.filter((l) => l.plainRight)), /helped/);
  T.saveThinkingSkill(dir, skill);
  const back = T.loadThinkingSkill(dir);
  for (const l of lessons) assert.equal(back.opens(l.state), skill.opens(l.state));
  // Reading the message for the skill does not change the reply that follows.
  const ids = model.chatIds(T.oneTurn(lessons[1].q));
  model.resetCache();
test('Kimi never thinks before it answers: the old switch and a thinking skill left in the model folder do nothing', async () => {
  const { Worker } = await import('node:worker_threads');
  const dir = path.join(work, 'no-thinking');
  cpSync(path.join(work, 'linear'), dir, { recursive: true });
  const dim = JSON.parse(readFileSync(path.join(dir, 'config.json'), 'utf8')).hidden_size;
  const ask = async (think) => {
    const env = { ...process.env, NEUROCLAW_ONLY_BUN_LOOP: 'off', NEUROCLAW_COMMAND_IO: 'off' };
    delete env.NEUROCLAW_KIMI_THINK;
    if (think) env.NEUROCLAW_KIMI_THINK = think;
    const worker = new Worker(new URL(dist('models && skills/core/open-model/brain-worker.js')), { env, workerData: { cancel: new Int32Array(new SharedArrayBuffer(4)) } });
    const answer = (msg, type) => new Promise((resolve, reject) => {
      const hear = (m) => { if (m.type === type || m.type === 'error') { worker.off('message', hear); m.type === 'error' ? reject(new Error(m.message)) : resolve(m); } };
      worker.on('message', hear);
      worker.postMessage(msg);
    });
    try {
      await answer({ type: 'load', dir, threads: 1 }, 'loaded');
      const { result } = await answer({ type: 'chat', id: 1, turns: [{ role: 'user', content: 'hi' }], options: { maxTokens: 4, temperature: 0 } }, 'done');
      assert.equal('thoughts' in result, false);
      return [result.text, result.promptTokens, result.newTokens];
    } finally { await worker.terminate(); }
  };
  const plain = await ask();
  assert.ok(plain[1] > 0, 'the plain path, which counts the pieces it read');
  // The neuron that used to choose, wide open.
  const zeros = Array(dim).fill(0).join(' ');
  mkdirSync(path.join(dir, 'net-skills', 'thinking'), { recursive: true });
  writeFileSync(path.join(dir, 'net-skills', 'thinking', 'thinking.txt'), `about old\nenabled true\ndim ${dim}\nbias 50\nmean ${zeros}\nweights ${zeros}\n`);
  for (const think of [undefined, 'auto', 'on']) assert.deepEqual(await ask(think), plain, String(think));
});

test('reading a message for a skill does not change the reply that follows', () => {
  const model = new KimiLinearModel(path.join(work, 'linear'), { threads: 1, cacheMB: 0 });
  const ids = model.chatIds([{ role: 'user', content: 'hello the' }]);
  const plain = model.generate(ids, { maxTokens: 8, temperature: 0 }).text;
  model.resetCache();
  model.stateAfter(ids);
  assert.equal(model.generate(ids, { maxTokens: 8, temperature: 0 }).text, plain);
  assert.equal(model.stateAfter(model.chatIds([{ role: 'user', content: 'another question' }]), () => true), null, 'stopped while reading');
  assert.equal(model.generate(ids, { maxTokens: 8, temperature: 0 }).text, plain);
  model.close();
});

test('the translators are net skills on Kimi’s two sides: shut without a command, installed only when unseen lessons get better', async () => {
  const X = await import(dist('models && skills/core/open-model/translator-skills.js'));
  const ns = await import(dist('models && skills/core/open-model/net-skills.js'));
  const dir = path.join(work, 'translator-model');
  cpSync(path.join(work, 'linear'), dir, { recursive: true });
  const model = new KimiLinearModel(dir, { threads: 1, cacheMB: 0 });
  assert.equal(X.heard('a "b"'), 'hear(`a "b"`)');
  assert.equal(X.said('use `ls` \\'), 'say(`use \\`ls\\` \\\\`)', 'nothing in the text can close it');
  // An input neuron moves its own piece all the way to the other one, and leaves the rest alone bit for bit.
  const [h, r] = ['(', 'u'].map((c) => model.pieces.encode(c)[0]);
  const skill = X.movesToSkill(model, [{ from: h, to: r, much: 1 }]);
  const x = model.inputRow(h), want = model.inputRow(r);
  skill.apply(x);
  assert.ok(x.every((v, i) => Math.abs(v - want[i]) < 0.02), 'the piece became the other one');
  const z = model.inputRow(model.pieces.encode('z')[0]), z0 = z.slice();
  skill.apply(z);
  assert.deepEqual(z, z0);

  const lessons = ['ab', 'cd', 'ef', 'gh', 'ij', 'kl', 'mn', 'op'].map((ask) => ({ ask, reply: 'on it' }));
  const plainIds = model.chatIds([{ role: 'user', content: 'ab' }]);
  const o = X.teachOutputTranslator(model, dir, lessons, { rounds: 4, passes: 6, lr: 0.01 });
  assert.ok(o.kept, 'the output side learned to answer in a command');
  assert.ok(o.finalLoss < o.baseLoss);
  assert.equal(ns.listNetSkills(dir).length, 1);
  const i = X.teachInputTranslator(model, dir, lessons, { guesses: 12 });
  assert.ok(i.learnLoss <= i.learnBase, 'a guess that is worse is taken back');
  assert.equal(i.kept, ns.listNetSkills(dir).some((s) => s.info.name === X.INPUT_TRANSLATOR && s.side === 'in'), 'on disk only when it was kept');
  assert.equal(model.netSkills.length, i.kept ? 2 : 1);
  // An untouched model beside it: with both switched off the scores are the same.
  for (const s of ns.listNetSkills(dir)) ns.setNetSkillEnabled(dir, s.info.name, false);
  ns.attachNetSkills(model, dir);
  const clean = new KimiLinearModel(path.join(work, 'linear'), { threads: 1, cacheMB: 0 });
  assert.deepEqual(Array.from(model.logitsAfter(plainIds)), Array.from(clean.logitsAfter(plainIds)));
  clean.close();
  model.close();
});
