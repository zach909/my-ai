/**
 * One helper thread of the matrix-multiply pool (pool.ts): waits for a job on
 * the shared control block, multiplies its own slice of rows, reports done.
 */
import { workerData } from "node:worker_threads";
import { kernelOver } from "./kernel.js";
import { CTRL, slice } from "./pool.js";

const { memory, ctrl, index, threads, kind } = workerData as { memory: WebAssembly.Memory; ctrl: Int32Array; index: number; threads: number; kind?: string };
const matmul = kernelOver(memory, true, kind);
let seen = Atomics.load(ctrl, CTRL.GEN);
Atomics.add(ctrl, CTRL.READY, 1);
Atomics.notify(ctrl, CTRL.READY);

for (;;) {
  Atomics.wait(ctrl, CTRL.GEN, seen);
  seen = Atomics.load(ctrl, CTRL.GEN);
  if (Atomics.load(ctrl, CTRL.STOP)) break;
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
