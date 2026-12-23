#!/usr/bin/env node
/**
 * bench-kernel.mjs -- time the open model's 8-bit matmul per kernel (Rust,
 * WebAssembly, JavaScript) on the matrix shapes of one decoded piece of
 * Qwen3-0.6B (28 layers + the output matrix), random weights, no files.
 * Needs `node scripts/build-backend.mjs` first.
 *
 *   node scripts/bench-kernel.mjs [--threads 4] [--tokens 1] [--js]
 *   node scripts/bench-kernel.mjs --fused [--threads 4] [--tokens 1] [--reps 20]
 *     the islands' feed-forward (Moonlight 16B shapes: one island, the shared island, layer 0's dense block) run
 *     both ways: the separate steps (gate+up matmul, silu and 8-bit in JavaScript, down matmul) and the fused Rust
 *     pass (native/fused.rs: gate+up+silu+8-bit in one go, then down). Per shape: ms, effective GB/s of weights
 *     read, and whether the outputs are the same bytes.
 */
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => import(pathToFileURL(path.join(ROOT, 'dist', 'models && skills/core/open-model', p)).href);
const { createKernel } = await mod('kernel.js');
const { MatmulPool } = await mod('pool.js');

const arg = (name, d) => { const i = process.argv.indexOf(name); return i > 0 ? Number(process.argv[i + 1]) : d; };
const threads = arg('--threads', 4);
const ntok = arg('--tokens', 1);

if (process.argv.includes('--fused')) {
  const reps = arg('--reps', 20);
  // [name, ffn, cols, how many distinct copies (so the weights are not all sitting in the cache)]
  const shapes = [['island (1408 x 2048)', 1408, 2048, 6], ['shared island (2816 x 2048)', 2816, 2048, 2], ['dense layer 0 (11264 x 2048)', 11264, 2048, 1]];
  for (const [label, ffn, cols, copies] of shapes) {
    let top = 0;
    const take = (b) => { const at = top; top += Math.ceil(b / 64) * 64; return at; };
    const mats = Array.from({ length: copies }, () => ({ gu: take(2 * ffn * cols), gus: take(2 * ffn * cols / 8), dn: take(cols * ffn), dns: take(cols * ffn / 8) }));
    const xq = take(ntok * cols), xs = take(ntok * cols / 8), y = take(ntok * 2 * ffn * 4), aq = take(ntok * ffn), as = take(ntok * ffn / 8);
    const kernel = createKernel(top, { shared: threads > 1 });
    if (!kernel.kind.startsWith('native')) { console.log(`no Rust addon (${kernel.kind}); the fused pass needs it`); process.exit(1); }
    const I8 = new Int8Array(kernel.memory.buffer), F = new Float32Array(kernel.memory.buffer);
    let seed = 1;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    for (const m of mats) {
      for (let i = 0; i < 2 * ffn * cols; i++) I8[m.gu + i] = (rnd() * 255 | 0) - 127;
      for (let i = 0; i < cols * ffn; i++) I8[m.dn + i] = (rnd() * 255 | 0) - 127;
      for (let i = 0; i < 2 * ffn * cols / 32; i++) F[m.gus / 4 + i] = 0.002 + rnd() * 0.002;
      for (let i = 0; i < cols * ffn / 32; i++) F[m.dns / 4 + i] = 0.002 + rnd() * 0.002;
    }
    for (let i = 0; i < ntok * cols; i++) I8[xq + i] = (rnd() * 255 | 0) - 127;
    for (let i = 0; i < ntok * cols / 32; i++) F[xs / 4 + i] = 0.01;
    const pool = new MatmulPool(kernel.memory, threads > 1, threads, kernel.kind);
    const act = new Float32Array(ffn);
    // the separate steps, as kimi-model.ts runs them without the fused pass
    const separate = (m) => {
      pool.matmul(m.gu, m.gus, xq, xs, y, 2 * ffn, cols, ntok);
      for (let t = 0; t < ntok; t++) {
        const r = F.subarray(y / 4 + t * 2 * ffn, y / 4 + (t + 1) * 2 * ffn);
        for (let i = 0; i < ffn; i++) { const g = r[i]; act[i] = (g / (1 + Math.exp(-g))) * r[ffn + i]; }
        for (let g = 0; g < ffn; g += 32) {
          let max = 0;
          for (let k = 0; k < 32; k++) { const a = Math.abs(act[g + k]); if (a > max) max = a; }
          const sc = max / 127; F[as / 4 + t * ffn / 32 + g / 32] = sc;
          const inv = sc > 0 ? 1 / sc : 0;
          for (let k = 0; k < 32; k++) I8[aq + t * ffn + g + k] = Math.round(act[g + k] * inv);
        }
      }
      pool.matmul(m.dn, m.dns, aq, as, y, cols, ffn, ntok);
    };
    const fusedRun = (m) => { pool.swiglu(m.gu, m.gus, xq, xs, ffn, cols, ntok, aq, as); pool.matmul(m.dn, m.dns, aq, as, y, cols, ffn, ntok); };
    // best of 7 trials, the two ways taking turns, so other work on the machine hurts both alike and least
    const once = (fn) => { const t0 = performance.now(); for (let r = 0; r < reps; r++) for (const m of mats) fn(m); return (performance.now() - t0) / (reps * copies); };
    const best = { sep: Infinity, fused: Infinity };
    for (const m of mats) { separate(m); fusedRun(m); }
    for (let trial = 0; trial < 7; trial++) { best.sep = Math.min(best.sep, once(separate)); best.fused = Math.min(best.fused, once(fusedRun)); }
    separate(mats[0]); const a = F.slice(y / 4, y / 4 + ntok * cols);
    fusedRun(mats[0]); const b = F.slice(y / 4, y / 4 + ntok * cols);
    let same = 0; for (let i = 0; i < a.length; i++) if (a[i] === b[i]) same++;
    const msSep = best.sep, msFused = best.fused;
    const bytes = 3 * ffn * cols * 1.125; // 8-bit weights + one f32 scale per 32
    console.log(`${label.padEnd(30)} ${kernel.kind} ${pool.threads}t ${ntok}tok: separate ${msSep.toFixed(2)} ms (${(bytes / msSep / 1e6).toFixed(1)} GB/s), fused ${msFused.toFixed(2)} ms (${(bytes / msFused / 1e6).toFixed(1)} GB/s), x${(msSep / msFused).toFixed(2)}; outputs ${same}/${a.length} identical`);
    pool.close();
  }
  process.exit(0);
}
// [rows, cols] of each matmul for one piece: per layer qkv, o, gate+up, down; then the output layer.
const layer = [[4096, 1024], [1024, 2048], [6144, 1024], [1024, 3072]];
const shapes = [...Array.from({ length: 28 }, () => layer).flat(), [151936, 1024]];
const weights = shapes.reduce((n, [r, c]) => n + r * c, 0);

// one matrix per distinct shape is enough to time it, but the weights must not
// all sit in the cache, so give every matmul of the piece its own memory.
const kinds = [{ label: 'rust', opts: {} }, { label: 'wasm', opts: { wasm: true } }];
if (process.argv.includes('--js')) kinds.push({ label: 'javascript', opts: { forceJs: true } });

let top = 0;
const take = (b) => { const at = top; top += Math.ceil(b / 64) * 64; return at; };
const mats = shapes.map(([rows, cols]) => ({ rows, cols, w: take(rows * cols), s: take(rows * cols / 8) }));
const xq = take(ntok * 3072), xs = take(ntok * 3072 / 8), y = take(ntok * 151936 * 4);

for (const k of kinds) {
  const kernel = createKernel(top, { ...k.opts, shared: threads > 1 });
  const I8 = new Int8Array(kernel.memory.buffer);
  const F = new Float32Array(kernel.memory.buffer);
  for (let i = 0; i < top; i += 4096) I8[i] = (i * 7) % 255 - 127; // touch every page
  for (let i = xq; i < xq + ntok * 3072; i++) I8[i] = (i % 200) - 100;
  for (let i = xs >> 2; i < (xs >> 2) + ntok * 96; i++) F[i] = 0.01;
  const pool = new MatmulPool(kernel.memory, threads > 1 && kernel.kind !== 'javascript', threads, kernel.kind);
  const piece = () => { for (const m of mats) pool.matmul(m.w, m.s, xq, xs, y, m.rows, m.cols, ntok); };
  piece(); piece();
  const runs = kernel.kind === 'javascript' ? 2 : 10;
  const t0 = performance.now();
  for (let i = 0; i < runs; i++) piece();
  const ms = (performance.now() - t0) / runs;
  console.log(`${kernel.kind.padEnd(12)} ${pool.threads} thread(s), ${ntok} token(s): ${ms.toFixed(1)} ms per pass, ` +
    `${(1000 / ms * ntok).toFixed(1)} pieces/s from the matmuls alone, ${(weights * ntok / ms / 1e6).toFixed(1)} G multiply-adds/s`);
  pool.close();
}
