/**
 * The Rust kernels against references written out step by step in JavaScript:
 *   - the 8-bit matmul (AVX2 on x86-64, sdot on ARM, plain elsewhere) bit for bit against f32 math done with
 *     Math.fround in the kernel's own order;
 *   - the fused swiglu (gate + up + silu + 8-bit, native/fused.rs) against the separate steps the model ran before
 *     (matmul, then silu and quantizeRow in JavaScript): the same bytes;
 * Needs `node scripts/build-backend.mjs`; skipped where the addon cannot be built (no rustc).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mod = (p) => import(pathToFileURL(path.join(ROOT, 'dist', 'models && skills/core/open-model', p)).href);
const { loadNativeAddon, nativeAddonError } = await mod('native-addon.js');
const addon = loadNativeAddon();
const skip = addon ? false : `Rust addon not available (${nativeAddonError()})`;

let seed = 12345;
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const f = Math.fround;

function setup(rows, cols, ntok, extra = 0) {
  const ng = cols / 32;
  let top = 0;
  const take = (b) => { const at = top; top += Math.ceil(b / 64) * 64; return at; };
  const w = take(rows * cols), s = take(rows * ng * 4), xq = take(ntok * cols), xs = take(ntok * ng * 4), y = take(ntok * rows * 4);
  const ex = take(extra);
  const mem = new Uint8Array(top);
  const I8 = new Int8Array(mem.buffer), F = new Float32Array(mem.buffer);
  for (let i = 0; i < rows * cols; i++) I8[w + i] = Math.floor(rnd() * 256) - 128; // -128 included
  for (let i = 0; i < ntok * cols; i++) I8[xq + i] = Math.floor(rnd() * 255) - 127;
  for (let i = 0; i < rows * ng; i++) F[s / 4 + i] = rnd() * 0.02;
  for (let i = 0; i < ntok * ng; i++) F[xs / 4 + i] = rnd() * 0.05;
  return { mem, I8, F, w, s, xq, xs, y, ex, ng };
}

/** The kernel's arithmetic, one f32 rounding per step, in its order. */
function refRow(I8, F, w, s, xq, xs, r, t, cols) {
  const ng = cols / 32;
  let acc = 0;
  for (let g = 0; g < ng; g++) {
    let sum = 0;
    for (let k = 0; k < 32; k++) sum += I8[w + r * cols + g * 32 + k] * I8[xq + t * cols + g * 32 + k];
    acc = f(acc + f(f(f(sum) * F[s / 4 + r * ng + g]) * F[xs / 4 + t * ng + g]));
  }
  return acc;
}

test('8-bit matmul: Rust kernel bit for bit against the f32 reference', { skip }, () => {
  for (const [rows, cols, ntok] of [[1, 32, 1], [7, 64, 3], [64, 256, 4], [33, 1024, 1], [130, 2048, 5]]) {
    const m = setup(rows, cols, ntok);
    addon.matmul(m.mem, m.w, m.s, m.xq, m.xs, m.y, rows, cols, ntok, rows);
    for (let t = 0; t < ntok; t++) for (let r = 0; r < rows; r++) {
      const want = refRow(m.I8, m.F, m.w, m.s, m.xq, m.xs, r, t, cols);
      assert.equal(m.F[m.y / 4 + t * rows + r], want, `${addon.kind()} rows ${rows} cols ${cols} ntok ${ntok} at t=${t} r=${r}`);
    }
  }
});

test('fused swiglu: the same 8-bit activations as matmul + silu + quantizeRow', { skip: skip || (typeof addon?.swigluQ8 !== 'function' && 'addon has no swigluQ8') }, () => {
  for (const [ffn, cols, ntok] of [[32, 64, 1], [96, 256, 3], [1408, 2048, 2]]) {
    const m = setup(2 * ffn, cols, ntok, ntok * ffn + ntok * (ffn / 32) * 4 + 64);
    const aq = m.ex, as = m.ex + Math.ceil(ntok * ffn / 64) * 64;
    // separate steps (what kimi-model.ts swiglu does without the fused kernel)
    addon.matmul(m.mem, m.w, m.s, m.xq, m.xs, m.y, 2 * ffn, cols, ntok, 2 * ffn);
    const wantQ = new Int8Array(ntok * ffn), wantS = new Float32Array(ntok * ffn / 32);
    const act = new Float32Array(ffn);
    for (let t = 0; t < ntok; t++) {
      const r = m.F.subarray(m.y / 4 + t * 2 * ffn, m.y / 4 + (t + 1) * 2 * ffn);
      for (let i = 0; i < ffn; i++) { const g = r[i]; act[i] = (g / (1 + Math.exp(-g))) * r[ffn + i]; }
      for (let g = 0; g < ffn; g += 32) {
        let max = 0;
        for (let k = 0; k < 32; k++) { const a = Math.abs(act[g + k]); if (a > max) max = a; }
        const sc = max / 127;
        wantS[t * ffn / 32 + g / 32] = sc;
        const inv = sc > 0 ? 1 / sc : 0;
        for (let k = 0; k < 32; k++) wantQ[t * ffn + g + k] = Math.round(act[g + k] * inv);
      }
    }
    // fused, in two slices as two threads would run it
    const half = Math.floor(ffn / 64) * 32;
    addon.swigluQ8(m.mem, m.w, m.s, m.xq, m.xs, ffn, cols, ntok, aq, as, 0, half);
    addon.swigluQ8(m.mem, m.w, m.s, m.xq, m.xs, ffn, cols, ntok, aq, as, half, ffn);
    const gotQ = new Int8Array(m.mem.buffer, aq, ntok * ffn), gotS = new Float32Array(m.mem.buffer, as, ntok * ffn / 32);
    let diff = 0;
    for (let i = 0; i < wantQ.length; i++) if (gotQ[i] !== wantQ[i]) diff++;
    for (let i = 0; i < wantS.length; i++) if (gotS[i] !== wantS[i]) diff++;
    // The only allowed source of difference is the system exp vs Math.exp in the last bit: in practice none.
    assert.ok(diff <= Math.ceil(wantQ.length / 100000), `ffn ${ffn}: ${diff} of ${wantQ.length + wantS.length} values differ`);
  }
});

test('fused swiglu refuses ranges outside the memory or not in groups of 32', { skip: skip || (typeof addon?.swigluQ8 !== 'function' && 'addon has no swigluQ8') }, () => {
  const mem = new Uint8Array(4096);
  assert.throws(() => addon.swigluQ8(mem, 0, 0, 0, 0, 32, 64, 1, 0, 0, 0, 16), /groups of 32|outside/);
  assert.throws(() => addon.swigluQ8(mem, 0, 0, 0, 0, 1024, 1024, 1, 0, 0, 0, 1024), /outside/);
});
