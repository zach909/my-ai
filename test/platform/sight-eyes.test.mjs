/**
 * The eyes (Kimi K3.1 Pro's picture part, own code): tiny eyes of the same shape, published the way Moonshot does
 * (safetensors, bf16), fetched by sight-convert.ts, run by sight-eyes.ts, and checked against the same steps written
 * plainly in floats. Also the JPEG reader and the picture shrinking, the net that finds words for what they see
 * (sight-words.ts, sight-learn.ts) and what goes into a chat message (sight.ts).
 *
 * Needs the built dist/ (node scripts/build-backend.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dist } from './helpers.mjs';

const { Eyes, erf, readEyesConfig, stretchPlaces } = await import(dist('models && skills/core/open-model/sight-eyes.js'));
const { getEyes, eyesConfigFrom, eyesReady, eyesTarget } = await import(dist('models && skills/core/open-model/sight-convert.js'));
const { fitSize, resize, toPatches } = await import(dist('models && skills/core/open-model/sight-picture.js'));
const { SightWords, learnWords, solve, wordsOf } = await import(dist('models && skills/core/open-model/sight-words.js'));
const { learnSight, scoreWords } = await import(dist('models && skills/core/open-model/sight-learn.js'));
const Sight = await import(dist('models && skills/core/open-model/sight.js'));
const { writeAiSwitch } = await import(dist('models && skills/core/ai-skill-switch.js'));
const { encodePngBytes } = await import(dist('models && skills/core/format-image.js'));
const { decodeJpeg } = await import(dist('models && skills/core/format-jpeg.js'));

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const T = { layers: 2, dim: 32, heads: 2, attn: 64, ffn: 96, grid: 6, out: 64 };
const RAW = { vision_config: {
  patch_size: 14, activation_func: 'gelu_pytorch_tanh', attn_bias: false, linear_bias: false, patch_embed_proj_bias: false, merge_type: 'sd2_tpool', mlp_type: 'mlp2',
  mm_projector_type: 'patchmergerv2', projector_hidden_act: 'gelu', norm_type: 'rmsnorm', pos_emb_interpolation_mode: 'bilinear', pos_emb_type: 'divided_fixed', merge_kernel_size: [2, 2],
  vt_num_hidden_layers: T.layers, vt_hidden_size: T.dim, vt_num_attention_heads: T.heads, qkv_hidden_size: T.attn, vt_intermediate_size: T.ffn,
  init_pos_emb_height: T.grid, init_pos_emb_width: T.grid, text_hidden_size: T.out, projector_ln_eps: 1e-5,
} };

function tinyTensors() {
  const r = rng(7), t = {};
  const add = (name, shape, scale = 0.3, base = 0) => {
    const v = Float32Array.from({ length: shape.reduce((a, b) => a * b, 1) }, () => base + (r() - 0.5) * scale);
    const u = new Uint32Array(v.buffer);
    for (let i = 0; i < u.length; i++) u[i] &= 0xffff0000; // what bf16 can hold
    t[name] = { shape, v };
  };
  add('vision_tower.patch_embed.proj.weight', [T.dim, 3, 14, 14], 0.1);
  add('vision_tower.patch_embed.pos_emb.weight', [T.grid, T.grid, T.dim], 1);
  for (let l = 0; l < T.layers; l++) {
    const b = `vision_tower.encoder.blocks.${l}.`;
    add(`${b}norm0.weight`, [T.dim], 0.4, 1); add(`${b}norm1.weight`, [T.dim], 0.4, 1);
    add(`${b}wqkv.weight`, [3 * T.attn, T.dim]); add(`${b}wo.weight`, [T.dim, T.attn]);
    add(`${b}mlp.fc0.weight`, [T.ffn, T.dim]); add(`${b}mlp.fc1.weight`, [T.dim, T.ffn]);
  }
  add('vision_tower.encoder.final_layernorm.weight', [T.dim], 0.4, 1);
  add('mm_projector.proj.0.weight', [4 * T.dim, 4 * T.dim]); add('mm_projector.proj.2.weight', [T.out, 4 * T.dim]); add('mm_projector.post_norm.weight', [T.out], 0.4, 1);
  return t;
}
function publish(file, tensors) {
  const header = {}, parts = [];
  let at = 0;
  for (const [name, { shape, v }] of Object.entries(tensors)) {
    const b = Buffer.alloc(v.length * 2), u = new Uint32Array(v.buffer);
    for (let i = 0; i < v.length; i++) b.writeUInt16LE(u[i] >>> 16, i * 2);
    header[name] = { dtype: 'BF16', shape, data_offsets: [at, at + b.length] };
    at += b.length; parts.push(b);
  }
  const h = Buffer.from(JSON.stringify(header)), n = Buffer.alloc(8);
  n.writeBigUInt64LE(BigInt(h.length));
  writeFileSync(file, Buffer.concat([n, h, ...parts]));
}

// ---- the same steps, plainly
const mul = (m, rows, cols, x) => { const y = new Float64Array(rows); for (let r = 0; r < rows; r++) { let s = 0; for (let c = 0; c < cols; c++) s += m[r * cols + c] * x[c]; y[r] = s; } return y; };
const rms = (x, g, eps) => { const k = 1 / Math.sqrt(x.reduce((a, b) => a + b * b, 0) / x.length + eps); return Float64Array.from(x, (v, i) => v * k * g[i]); };
function plain(t, p) {
  const w = (n) => t[n].v, n = p.rows * p.cols, hd = T.attn / T.heads;
  const places = stretchPlaces(w('vision_tower.patch_embed.pos_emb.weight'), T.grid, T.grid, T.dim, p.rows, p.cols);
  let xs = Array.from({ length: n }, (_, i) => mul(w('vision_tower.patch_embed.proj.weight'), T.dim, 588, p.values.subarray(i * 588, (i + 1) * 588)).map((v, k) => v + places[i * T.dim + k]));
  const rot = (v, i) => { // pairs turned by across, down, across, down
    const out = Float64Array.from(v), x = i % p.cols, y = Math.floor(i / p.cols);
    for (let f = 0; f < hd / 4; f++) for (const [k, pos] of [[4 * f, x], [4 * f + 2, y]]) {
      const a = pos * 10000 ** (-4 * f / hd), re = v[k], im = v[k + 1];
      out[k] = re * Math.cos(a) - im * Math.sin(a); out[k + 1] = re * Math.sin(a) + im * Math.cos(a);
    }
    return out;
  };
  for (let l = 0; l < T.layers; l++) {
    const b = `vision_tower.encoder.blocks.${l}.`;
    const qkv = xs.map((x) => mul(w(`${b}wqkv.weight`), 3 * T.attn, T.dim, rms(x, w(`${b}norm0.weight`), 2 ** -23)));
    const mixed = xs.map(() => new Float64Array(T.attn));
    for (let h = 0; h < T.heads; h++) {
      const q = qkv.map((v, i) => rot(v.subarray(h * hd, (h + 1) * hd), i)), k = qkv.map((v, i) => rot(v.subarray(T.attn + h * hd, T.attn + (h + 1) * hd), i));
      for (let i = 0; i < n; i++) {
        const s = k.map((kk) => kk.reduce((a, v, j) => a + v * q[i][j], 0) / Math.sqrt(hd)), max = Math.max(...s), e = s.map((v) => Math.exp(v - max)), sum = e.reduce((a, v) => a + v, 0);
        for (let j = 0; j < n; j++) for (let d = 0; d < hd; d++) mixed[i][h * hd + d] += (e[j] / sum) * qkv[j][2 * T.attn + h * hd + d];
      }
    }
    xs = xs.map((x, i) => { const a = mul(w(`${b}wo.weight`), T.dim, T.attn, mixed[i]); return x.map((v, k) => v + a[k]); });
    xs = xs.map((x) => {
      const u = mul(w(`${b}mlp.fc0.weight`), T.ffn, T.dim, rms(x, w(`${b}norm1.weight`), 2 ** -23)).map((v) => 0.5 * v * (1 + Math.tanh(Math.sqrt(2 / Math.PI) * (v + 0.044715 * v ** 3))));
      const f = mul(w(`${b}mlp.fc1.weight`), T.dim, T.ffn, u);
      return x.map((v, k) => v + f[k]);
    });
  }
  xs = xs.map((x) => rms(x, w('vision_tower.encoder.final_layernorm.weight'), 2 ** -23));
  const words = [];
  for (let y = 0; y < p.rows; y += 2) for (let x = 0; x < p.cols; x += 2) {
    const j = [0, 1, p.cols, p.cols + 1].flatMap((d) => [...xs[y * p.cols + x + d]]);
    const m = mul(w('mm_projector.proj.0.weight'), 4 * T.dim, 4 * T.dim, j).map((v) => 0.5 * v * (1 + erf(v / Math.SQRT2)));
    words.push(...rms(mul(w('mm_projector.proj.2.weight'), T.out, 4 * T.dim, m), w('mm_projector.post_norm.weight'), 1e-5));
  }
  return words;
}

const picture = (width, height) => {
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const o = (y * width + x) * 3; rgb[o] = (x * 5) & 255; rgb[o + 1] = (y * 7) & 255; rgb[o + 2] = (x * y) & 255; }
  return { width, height, rgb };
};

test('the eyes give the same as the plain steps, on one thread and on several', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'eyes-'));
  try {
    const t = tinyTensors(), names = Object.keys(t), out = path.join(dir, 'out');
    const pick = (f) => Object.fromEntries(names.filter(f).map((n) => [n, t[n]]));
    publish(path.join(dir, 'a.safetensors'), { ...pick((n) => n.startsWith('mm_')), 'language_model.lm_head.weight': { shape: [2, 2], v: new Float32Array(4) } });
    publish(path.join(dir, 'b.safetensors'), pick((n) => n.startsWith('vision_')));
    writeFileSync(path.join(dir, 'config.json'), JSON.stringify(RAW));
    await assert.rejects(getEyes({ out, source: dir, files: ['a.safetensors'] }), /not complete/);
    assert.equal(eyesReady(out), false);
    const got = await getEyes({ out, source: dir, files: ['a.safetensors', 'b.safetensors'] });
    assert.equal(got.kept, 3, 'a second run keeps what the first one wrote');
    assert.equal(got.written, names.length - 3);
    assert.equal(readEyesConfig(out).attn, T.attn);
    assert.equal(existsSync(path.join(out, 'weights', 'language_model.lm_head.weight.txt')), false);

    const p = toPatches(picture(100, 70), 1000);
    assert.deepEqual([p.rows, p.cols], [6, 8]);
    const want = plain(t, p);
    for (const opts of [{ threads: 1 }, { threads: 4 }, { threads: 1, forceJs: true }]) {
      const eyes = new Eyes(out, 64, opts);
      try {
        const s = eyes.see(p);
        assert.deepEqual([s.rows, s.cols, s.words.length], [3, 4, want.length]);
        let err = 0, all = 0;
        for (let i = 0; i < want.length; i++) { err += (s.words[i] - want[i]) ** 2; all += want[i] ** 2; }
        assert.ok(Math.sqrt(err / all) < 0.03, `${eyes.kernelKind}: off by ${(100 * Math.sqrt(err / all)).toFixed(2)}%`);
        assert.throws(() => eyes.see({ rows: 10, cols: 10, values: new Float32Array(100 * 588) }), /more than the 64/);
      } finally { eyes.close(); }
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('only the parts and settings this code knows are taken', () => {
  assert.equal(eyesTarget('language_model.model.layers.3.self_attn.o_proj.weight'), null);
  assert.equal(eyesTarget('vision_tower.encoder.blocks.12.wo.weight'), 'blk.12.o');
  assert.throws(() => eyesTarget('vision_tower.something.new'), /does not know/);
  assert.throws(() => eyesConfigFrom({ vision_config: { ...RAW.vision_config, norm_type: 'layernorm' } }), /not written yet/);
  assert.throws(() => eyesConfigFrom({}), /no picture part/);
});

test('erf, shrinking and patches', () => {
  for (const [x, want] of [[0, 0], [0.5, 0.5204998778], [1, 0.8427007929], [2.4, 0.9993114861], [2.6, 0.9997639656], [-1, -0.8427007929]]) assert.ok(Math.abs(erf(x) - want) < 1e-9, `erf(${x})`);
  assert.deepEqual(fitSize(100, 70, 1000), { width: 100, height: 70 });
  const f = fitSize(4000, 3000, 1024);
  assert.ok(Math.floor(f.width / 14) * Math.floor(f.height / 14) <= 1024);
  const flat = resize({ width: 50, height: 40, rgb: new Uint8Array(6000).fill(77) }, 13, 9);
  assert.ok(flat.rgb.every((v) => v === 77));
  const p = toPatches({ width: 20, height: 20, rgb: new Uint8Array(1200).fill(255) }, 100);
  assert.deepEqual([p.rows, p.cols], [2, 2]);
  assert.equal(p.values[0], 1);
  assert.equal(p.values[p.values.length - 1], -1, 'outside the picture is black');
});

// 40 x 24: red and blue above, green and a grey ramp below. Written once by an ordinary picture program.
const JPEGS = {
  plain: '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAYACgDAREAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDySvy8/vAKAMLxR/y7f8C/pX9L+DP/ADMP+4X/ALkP5o8Zv+Zf/wBxf/cZhV/Sx/NIUAe5f8Kz/wCol/5A/wDsq/zB+uf3fxP1n/iZD/qU/wDlf/7iH/Cs/wDqJf8AkD/7Kj65/d/EP+JkP+pT/wCV/wD7iZmsfCX7fPax/wBq7Pvc/Z8+n+3X7R4ccWf2F9b/AHHPz8n2rWtz/wB19zws04+/4iXyf7L9X+r3+37Tm9pb+7C1uTzvfpbXd0T9lb+2dv8AxU/k5/6h+7/2qK/aP+Il/wDUH/5U/wDtDwf7K/v/AIf8E9A0T/gn/wD2zt/4rzyc/wDUH3f+1xR/xEv/AKg//Kn/ANoH9lf3/wAP+CZtfw6fzMFAFaf/AI/bX/gX9K+64Y/5ff8Abv8A7cfrnAH/ADFf9uf+3Hq/gj/lnX3J+uH0B4I/5Z0Af//Z',
  progressive: '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wgARCAAYACgDASIAAhEBAxEB/8QAGQABAQADAQAAAAAAAAAAAAAAAAYDBAcF/8QAGAEAAwEBAAAAAAAAAAAAAAAABQYHBAj/2gAMAwEAAhADEAAAAZF7hSocroWG9YJ3AuvGATrDnKdY6sa6L0Aby/8A/8QAHxAAAQMDBQAAAAAAAAAAAAAAAAMEEAETFQUGBxIy/9oACAEBAAEFAodTjDGC2k96o7VvCPH96a+2QyP/xAAoEQAAAwYDCQAAAAAAAAAAAAABAgUAAwQQETESExYhNEFRVIGisdL/2gAIAQMBAT8B1mhdR4n+WVX7tSjDxcIOIhqUG1gAOO27ZDzlJJ3Inf2Mv//EACURAAACBwkAAAAAAAAAAAAAAAEDAAIEBRARQRMVNFJTYaHR8P/aAAgBAgEBPwG0VRwvVjIdxRZi8hCdBzDsl9MGpwPUGHDq+rD/xAAfEAABAgcBAQAAAAAAAAAAAAAAAQIQETM0g6HhE6L/2gAIAQEABj8Cg2NTRU0NT1+S5lj6X8sPYtEEP//EABsQAAEFAQEAAAAAAAAAAAAAAAAQITHB8PGx/9oACAEBAAE/IUsXPZnsh5OONLwaWl+1a//aAAwDAQACAAMAAAAQ+V8+e8//xAAcEQEAAgEFAAAAAAAAAAAAAAABESEAIDFB0fD/2gAIAQMBAT8QxTicIMpSgCAlhtJWeyd6Cv/EABsRAAEEAwAAAAAAAAAAAAAAAAEAEDGxEUFh/9oACAECAQE/EOtqYioyyTRCC+Vizf/EAB0QAAAGAwEAAAAAAAAAAAAAAAAQMWGB8CAhUXH/2gAIAQEAAT8QKqMSKTNtwX6okPRRJ3PDr//Z',
  turned: '/9j/4AAQSkZJRgABAQAAAQABAAD/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAYACgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDySiu4/wCFZ/8AUS/8gf8A2VH/AArP/qJf+QP/ALKvyb6xS7/mf0N/xGbgT/oYf+Uq3/ys8q8Uf8u3/Av6VhV6/rHwl+3z2sf9q7Pvc/Z8+n+3W7on7K39s7f+Kn8nP/UP3f8AtUV/X/AXFWT4HhzC4fEV+Wcee65ZvepJ9ItbM/njivHYfiXOa+bZTL2lCpy8srON+WEYvSSUlaSa1S2utDwOivrzRP8Agn//AGzt/wCK88nP/UH3f+1xRX6B/rrkH/QR/wCSz/8AkT5L6hif5fxX+Zm0UUV/nMfzqVp/+P21/wCBf0r1fwR/yzoor9WyP/kX0/n/AOlM/orhP/kS0P8At7/0uR9AeCP+WdFFFe6fXH//2Q==',
  print: '/9j/7gAOQWRvYmUAZAAAAAAA/9sAQwAbEhQXFBEbFxYXHhwbIChCKyglJShROj0wQmBVZWRfVV1baniZgWpxkHNbXYW1hpCeo6utq2eAvMm6pseZqKuk/8AAFAgAGAAoBEMRAE0RAFkRAEsRAP/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/aAA4EQwBNAFkASwAAPwDbrFrFrpqKKKKxfEn/AC7/APAv6U+PvW34b/5eP+A/1orEp9bVFFFFFbf/AAkP/Tr/AORP/rVpf2F/08/+Of8A1643y/eij/hIf+nX/wAif/Wo/sL/AKef/HP/AK9Hl+9FQXNx/axQbPJ8rPfdnP5elRy6V5BUedu3f7OP61paNN9mMo27t23vjHWimppG7/lvj/gH/wBelTTN3/LbH/Af/r1sJdbv4MfjRVhNA3f8vWP+2f8A9erCaHu/5eMf8A/+vU6Hd7UVi1pVyNFFFFFXdM+8/wCH9aq333o/x/pVqw+834UVsQ0Q1qw0Vehq9DV6Giv/2Q==',
};
test('JPEG: ordinary, progressive, turned by the camera; print colours and broken files refused', () => {
  const read = (k) => decodeJpeg(Buffer.from(JPEGS[k], 'base64'));
  const near = (img, x, y, want) => { const o = (y * img.width + x) * 3; for (let c = 0; c < 3; c++) assert.ok(Math.abs(img.rgb[o + c] - want[c]) < 12, `${x},${y}: ${img.rgb.slice(o, o + 3)}, expected ${want}`); };
  for (const k of ['plain', 'progressive']) {
    const img = read(k);
    assert.deepEqual([img.width, img.height], [40, 24]);
    near(img, 5, 4, [220, 40, 40]); near(img, 33, 4, [40, 60, 220]); near(img, 5, 19, [40, 200, 60]); near(img, 34, 19, [204, 204, 204]);
  }
  const t = read('turned');
  assert.deepEqual([t.width, t.height], [24, 40]);
  near(t, 4, 4, [40, 200, 60]); near(t, 20, 4, [220, 40, 40]); near(t, 20, 35, [40, 60, 220]);
  assert.throws(() => read('print'), /print colours/);
  assert.throws(() => decodeJpeg(Buffer.from('hello there')), /signature/);
  assert.throws(() => decodeJpeg(Buffer.from(JPEGS.plain, 'base64').subarray(0, 60)), /cut off|no picture/);
});

test('the words net: exact sums, names what it learned on photos it never saw, and reads back from text', () => {
  // [[4,2],[2,3]] + 1 on the diagonal, times [1,2] = [9,10]
  assert.deepEqual([...solve(Float64Array.from([4, 2, 2, 3]), 2, 1, Float64Array.from([9, 10]), 1)].map((v) => +v.toFixed(9)), [1, 2]);
  assert.deepEqual(wordsOf('A cat sitting on the red couch, a CAT'), ['cat', 'red', 'couch']);
  const r = rng(3), dim = 40, things = ['cat', 'snow', 'train', 'pizza'], marks = things.map(() => Float32Array.from({ length: dim }, () => r() - 0.5));
  const photo = (i) => { const has = [i % 4, (i * 7 + (i >> 2)) % 4]; return { has, summary: Float32Array.from({ length: dim }, (_, d) => 5 + marks[has[0]][d] + marks[has[1]][d] + 0.3 * (r() - 0.5)), captions: has.map((h) => `a ${things[h]} on the road`) }; };
  const net = learnWords(Array.from({ length: 80 }, (_, i) => photo(i)), { rank: 5 });
  assert.deepEqual([...net.words].sort(), ['cat', 'pizza', 'road', 'snow', 'train']);
  const back = SightWords.parse(net.text());
  for (let i = 100; i < 120; i++) {
    const p = photo(i), s = back.scores(p.summary), said = net.words.filter((_, w) => s[w] > 0.25).sort();
    assert.deepEqual(said, [...new Set([...p.has.map((h) => things[h]), 'road'])].sort());
    net.scores(p.summary).forEach((v, w) => assert.ok(Math.abs(v - s[w]) < 0.03));
  }
  assert.ok(scoreWords(net, [photo(5)]).found === 1);
  assert.throws(() => SightWords.parse('something else'), /not a sight-words net/);
});

test('pictures to words to a chat message, with the switch off and on', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sight-')), eyes = path.join(dir, 'eyes'), pics = path.join(dir, 'pics');
  const before = { ...process.env };
  try {
    process.env.CORONA_DATA_DIR = dir;
    process.env.NEUROCLAW_EYES_DIR = eyes;
    delete process.env.NEUROCLAW_SIGHT;
    publish(path.join(dir, 'a.safetensors'), tinyTensors());
    writeFileSync(path.join(dir, 'config.json'), JSON.stringify(RAW));
    await getEyes({ out: eyes, source: dir, files: ['a.safetensors'] });
    mkdirSync(pics);
    const r = rng(9), colours = { red: [220, 30, 30], green: [30, 200, 40], blue: [40, 50, 220] }, names = Object.keys(colours);
    const paint = (name) => { const [w, h] = [60 + Math.floor(r() * 60), 60 + Math.floor(r() * 60)]; return encodePngBytes({ width: w, height: h, rgb: Uint8Array.from({ length: w * h * 3 }, (_, i) => Math.max(0, Math.min(255, colours[name][i % 3] + 40 * (r() - 0.5)))) }); };
    const images = [], annotations = [];
    for (let i = 0; i < 40; i++) {
      writeFileSync(path.join(pics, `${i}.png`), paint(names[i % 3]));
      images.push({ id: i, file_name: `${i}.png` });
      annotations.push({ image_id: i, caption: `a ${names[i % 3]} wall` });
    }
    writeFileSync(path.join(dir, 'captions.json'), JSON.stringify({ images, annotations }));
    const { score } = await learnSight({ eyes, pictures: pics, captions: path.join(dir, 'captions.json'), out: path.join(eyes, 'sight-words.txt') });
    assert.equal(score.photos, 4);
    assert.equal(score.found, 1);

    const files = [];
    for (const n of names) { const file = path.join(dir, `new ${n}`); writeFileSync(file, paint(n)); files.push({ name: `${n}?.png`, file }); }
    writeFileSync(path.join(dir, 'notes.txt'), 'plain text');
    files.push({ name: 'notes.txt', file: path.join(dir, 'notes.txt') });
    assert.equal(Sight.sightOn(), false);
    assert.equal(await Sight.lookAt(files), '', 'off unless asked for');
    const none = { screen: '', camera: '' };
    assert.deepEqual(await Sight.lookAtShared({ screen: () => readFileSync(files[0].file), camera: () => null }), none);
    process.env.NEUROCLAW_SIGHT = 'on';
    const note = await Sight.lookAt(files), lines = note.trim().split('\n');
    assert.equal(lines.length, 3, 'the text file is not looked at');
    names.forEach((n, i) => { for (const m of names) assert.equal(/surely see: ([^.]*)/.exec(lines[i])[1].split(', ').includes(m), m === n, lines[i]); });

    // the shared screen and camera: only what is shared, and nothing once it stops
    const red = readFileSync(files[0].file), blue = readFileSync(files[2].file);
    assert.deepEqual(await Sight.lookAtShared({ screen: () => null, camera: () => null }), none);
    const both = await Sight.lookAtShared({ screen: () => red, camera: () => blue });
    assert.match(both.screen, /looked at the picture on the screen\. They surely see: [^.]*red/);
    assert.match(both.camera, /looked at the camera's picture\. They surely see: [^.]*blue/);
    let looks = 0;
    const green = readFileSync(files[1].file);
    assert.deepEqual(await Sight.lookAtShared({ screen: () => (looks++ ? null : green), camera: () => null }), none, 'sharing stopped while the eyes looked');

    const broken = path.join(dir, 'broken.jpg');
    writeFileSync(broken, Buffer.from(JPEGS.plain, 'base64').subarray(0, 60));
    assert.match(await Sight.lookAt([{ name: 'broken.jpg', file: broken }]), /could not look at broken\.jpg/);
    writeAiSwitch('sight', false);
    assert.equal(await Sight.lookAt(files), '');
    writeAiSwitch('sight', true);
    process.env.NEUROCLAW_EYES_DIR = path.join(dir, 'none');
    assert.equal(await Sight.lookAt(files), '', 'no eyes on the disk');
  } finally {
    await Sight.closeEyes();
    for (const k of ['CORONA_DATA_DIR', 'NEUROCLAW_EYES_DIR', 'NEUROCLAW_SIGHT']) if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k];
    rmSync(dir, { recursive: true, force: true });
  }
});
