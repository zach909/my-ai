#!/usr/bin/env node
/**
 * bench-kernel.mjs -- time the open model's 8-bit matmul per kernel (Rust,
 * WebAssembly, JavaScript) on the matrix shapes of one decoded piece of
 * Qwen3-0.6B (28 layers + the output matrix), random weights, no files.
 * Needs `node scripts/build-backend.mjs` first.
 *
 *   node scripts/bench-kernel.mjs [--threads 4] [--tokens 1] [--js]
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
