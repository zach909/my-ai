/**
 * One helper thread of the matrix-multiply pool (pool.ts): waits for a job on
 * the shared control block, multiplies its own slice of rows (or reads weight
 * files into the shared memory, pool.ts loadFiles), reports done.
 */
import { workerData } from "node:worker_threads";
import { CTRL, JOB, LOAD_INTS, LOAD_MAX, slice } from "./pool.js";
import { GROUP, kernelOver } from "./kernel.js";
import { readMatrixFileInto } from "./text-weights.js";

const { memory, ctrl, jobs: jobBuf, index, threads, kind } = workerData as { memory: WebAssembly.Memory; ctrl: Int32Array; jobs: SharedArrayBuffer; index: number; threads: number; kind?: string };
const jobs = new Int32Array(jobBuf, 0, LOAD_MAX * LOAD_INTS);
const paths = new Uint8Array(jobBuf, LOAD_MAX * LOAD_INTS * 4);
const dec = new TextDecoder();

/** Load job: take the next file not yet taken until none are left (pool.ts loadFiles). */
function loadFiles(): void {
  const count = ctrl[CTRL.COUNT];
  for (;;) {
    const i = Atomics.add(ctrl, CTRL.NEXT, 1);
    if (i >= count) return;
    const o = i * LOAD_INTS;
    try {
      // copied out first: a text decoder will not read a shared buffer everywhere
      const file = dec.decode(paths.slice(jobs[o], jobs[o] + jobs[o + 1]));
      const q = jobs[o + 2] >>> 0, qLen = jobs[o + 3], s = jobs[o + 4] >>> 0;
      readMatrixFileInto(file, new Int8Array(memory.buffer, q, qLen), new Float32Array(memory.buffer, s, qLen / GROUP));
      jobs[o + 5] = 1;
    } catch {
      jobs[o + 5] = 2; // the main thread reads it again and reports the real error
    }
  }
}
const matmul = kernelOver(memory, true, kind);
let seen = Atomics.load(ctrl, CTRL.GEN);
Atomics.add(ctrl, CTRL.READY, 1);
Atomics.notify(ctrl, CTRL.READY);

for (;;) {
  Atomics.wait(ctrl, CTRL.GEN, seen);
  seen = Atomics.load(ctrl, CTRL.GEN);
  if (Atomics.load(ctrl, CTRL.STOP)) break;
  if (ctrl[CTRL.KIND] === JOB.LOAD) {
    try { loadFiles(); } finally { if (Atomics.sub(ctrl, CTRL.PENDING, 1) === 1) Atomics.notify(ctrl, CTRL.PENDING); }
    continue;
  }
  const a = CTRL.ARGS;
  // Offsets are stored as int32: read them back unsigned, or a memory past 2 GiB
  // gives negative offsets (the WebAssembly kernel wraps them; the Rust one refuses).
  const w = ctrl[a] >>> 0, s = ctrl[a + 1] >>> 0, xq = ctrl[a + 2] >>> 0, xs = ctrl[a + 3] >>> 0, y = ctrl[a + 4] >>> 0;
  const rows = ctrl[a + 5], cols = ctrl[a + 6], ntok = ctrl[a + 7], ystride = ctrl[a + 8];
  const [r0, r1] = slice(rows, index, threads);
  try {
    if (r1 > r0) {
      const ng = cols / 32;
      matmul(w + r0 * cols, s + r0 * ng * 4, xq, xs, y + r0 * 4, r1 - r0, cols, ntok, ystride);
    }
  } catch (err) {
    console.error(`matmul helper thread ${index}: ${(err as Error).message}`);
  } finally {
    // Always report done: a thread that died here would leave the caller waiting forever.
    if (Atomics.sub(ctrl, CTRL.PENDING, 1) === 1) Atomics.notify(ctrl, CTRL.PENDING);
  }
}
