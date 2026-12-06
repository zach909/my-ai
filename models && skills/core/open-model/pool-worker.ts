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
  const w = ctrl[a], s = ctrl[a + 1], xq = ctrl[a + 2], xs = ctrl[a + 3], y = ctrl[a + 4];
  const rows = ctrl[a + 5], cols = ctrl[a + 6], ntok = ctrl[a + 7], ystride = ctrl[a + 8];
  const [r0, r1] = slice(rows, index, threads);
  if (r1 > r0) {
    const ng = cols / 32;
    matmul(w + r0 * cols, s + r0 * ng * 4, xq, xs, y + r0 * 4, r1 - r0, cols, ntok, ystride);
  }
  if (Atomics.sub(ctrl, CTRL.PENDING, 1) === 1) Atomics.notify(ctrl, CTRL.PENDING);
}
