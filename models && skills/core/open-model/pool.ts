/**
 * Splits each matrix multiply across the CPU's cores.
 *
 * The weights live in one shared WebAssembly memory. Every helper thread
 * (pool-worker.ts) builds the same kernel over that memory and waits on a
 * small shared control block; the calling thread writes the job, wakes them,
 * does its own share of the rows, and waits until all are done. Synchronous
 * on purpose: the model code reads like ordinary sequential math.
 *
 * With one thread (or where threads are not available) it simply calls the
 * kernel directly.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { kernelOver, type MatmulFn } from "./kernel.js";

// control block layout (Int32)
export const CTRL = { GEN: 0, PENDING: 1, STOP: 2, READY: 3, ARGS: 4 } as const; // ARGS: w s xq xs y rows cols ntok ystride
export const CTRL_LEN = 16;

export class MatmulPool {
  readonly threads: number;
  private readonly ctrl: Int32Array | null;
  private readonly workers: Worker[] = [];
  private readonly local: MatmulFn;

  /** `kind` is the kernel the model chose (kernel.ts); every helper thread uses the same one. */
  constructor(memory: WebAssembly.Memory, shared: boolean, threads: number, kind = "wasm-simd") {
    this.local = kernelOver(memory, shared, kind);
    let workerFile: string | null = null;
    for (const ext of [".js", ".ts"]) {
      const p = fileURLToPath(new URL(`./pool-worker${ext}`, import.meta.url));
      if (existsSync(p)) { workerFile = p; break; }
    }
    if (!shared || threads <= 1 || !workerFile) {
      this.threads = 1;
      this.ctrl = null;
      return;
    }
    this.ctrl = new Int32Array(new SharedArrayBuffer(CTRL_LEN * 4));
    for (let i = 0; i < threads - 1; i++) {
      const w = new Worker(workerFile, { workerData: { memory, ctrl: this.ctrl, index: i + 1, threads, kind } });
      w.unref();
      this.workers.push(w);
    }
    this.threads = threads;
  }

  /** y[t][r] for rows [0, rows), split across threads by row. */
  matmul(w: number, s: number, xq: number, xs: number, y: number, rows: number, cols: number, ntok: number): void {
    const ctrl = this.ctrl;
    if (!ctrl || rows < 64 * this.threads) {
      this.local(w, s, xq, xs, y, rows, cols, ntok, rows);
      return;
    }
    // A helper that has not started yet would miss the wake-up below.
    while (Atomics.load(ctrl, CTRL.READY) < this.threads - 1) Atomics.wait(ctrl, CTRL.READY, Atomics.load(ctrl, CTRL.READY), 20);
    const args = [w, s, xq, xs, y, rows, cols, ntok, rows];
    for (let i = 0; i < args.length; i++) ctrl[CTRL.ARGS + i] = args[i];
    Atomics.store(ctrl, CTRL.PENDING, this.threads - 1);
    Atomics.add(ctrl, CTRL.GEN, 1);
    Atomics.notify(ctrl, CTRL.GEN);
    // this thread takes slice 0
    const [r0, r1] = slice(rows, 0, this.threads);
    const ng = cols / 32;
    this.local(w + r0 * cols, s + r0 * ng * 4, xq, xs, y + r0 * 4, r1 - r0, cols, ntok, rows);
    for (;;) {
      const p = Atomics.load(ctrl, CTRL.PENDING);
      if (p === 0) break;
      Atomics.wait(ctrl, CTRL.PENDING, p, 50);
    }
  }

  close(): void {
    if (this.ctrl) {
      Atomics.store(this.ctrl, CTRL.STOP, 1);
      Atomics.add(this.ctrl, CTRL.GEN, 1);
      Atomics.notify(this.ctrl, CTRL.GEN);
    }
    for (const w of this.workers) void w.terminate();
    this.workers.length = 0;
  }
}

/** Rows [start, end) of thread `i` of `n`, in whole multiples of 16. */
export function slice(rows: number, i: number, n: number): [number, number] {
  const per = Math.ceil(rows / n / 16) * 16;
  const a = Math.min(rows, i * per);
  return [a, Math.min(rows, a + per)];
}
