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
import { kernelOver, nativeSwiglu, type MatmulFn, type SwigluFn } from "./kernel.js";

// control block layout (Int32)
export const CTRL = { GEN: 0, PENDING: 1, STOP: 2, READY: 3, ARGS: 4, OP: 13 } as const; // ARGS: w s xq xs y rows cols ntok ystride (matmul) | w s xq xs ffn cols ntok aq as (swiglu)
/** What a job is: OP 0 a matmul, 1 the fused swiglu. */
export const OP = { MATMUL: 0, SWIGLU: 1 } as const;
export const CTRL_LEN = 16;

export class MatmulPool {
  readonly threads: number;
  private readonly ctrl: Int32Array | null;
  private readonly workers: Worker[] = [];
  private readonly local: MatmulFn;
  private readonly localSwiglu: SwigluFn | null;
  /** True when the fused swiglu (native/fused.rs) runs here: the model then uses swiglu() instead of two matmuls and the JavaScript between them. */
  readonly fused: boolean;

  /** `kind` is the kernel the model chose (kernel.ts); every helper thread uses the same one. */
  constructor(memory: WebAssembly.Memory, shared: boolean, threads: number, kind = "wasm-simd") {
    this.local = kernelOver(memory, shared, kind);
    this.localSwiglu = kind.startsWith("native") ? nativeSwiglu(memory) : null;
    this.fused = this.localSwiglu !== null;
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
    ctrl[CTRL.OP] = OP.MATMUL;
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

  /**
   * The fused island half: act = silu(gate . x) * (up . x) for each of ffn rows, quantized in groups of 32 into
   * aq/as (ntok rows of ffn). `w`/`s` hold the gate rows then the up rows. Split across threads by whole groups
   * of rows, each thread quantizing its own groups. Only when `fused` is true.
   */
  swiglu(w: number, s: number, xq: number, xs: number, ffn: number, cols: number, ntok: number, aq: number, as: number): void {
    const run = this.localSwiglu;
    if (!run) throw new Error("the fused swiglu is not available here");
    const ctrl = this.ctrl;
    if (!ctrl || ffn < 64 * this.threads) { run(w, s, xq, xs, ffn, cols, ntok, aq, as, 0, ffn); return; }
    while (Atomics.load(ctrl, CTRL.READY) < this.threads - 1) Atomics.wait(ctrl, CTRL.READY, Atomics.load(ctrl, CTRL.READY), 20);
    const args = [w, s, xq, xs, ffn, cols, ntok, aq, as];
    for (let i = 0; i < args.length; i++) ctrl[CTRL.ARGS + i] = args[i];
    ctrl[CTRL.OP] = OP.SWIGLU;
    Atomics.store(ctrl, CTRL.PENDING, this.threads - 1);
    Atomics.add(ctrl, CTRL.GEN, 1);
    Atomics.notify(ctrl, CTRL.GEN);
    const [i0, i1] = groupSlice(ffn, 0, this.threads);
    if (i1 > i0) run(w, s, xq, xs, ffn, cols, ntok, aq, as, i0, i1);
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

/** Rows [start, end) of thread `i` of `n` for the fused swiglu, in whole groups of 32 (a thread quantizes its own groups). */
export function groupSlice(rows: number, i: number, n: number): [number, number] {
  const per = Math.ceil(rows / n / 32) * 32;
  const a = Math.min(rows, i * per);
  return [a, Math.min(rows, a + per)];
}

/** Rows [start, end) of thread `i` of `n`, in whole multiples of 16. */
export function slice(rows: number, i: number, n: number): [number, number] {
  const per = Math.ceil(rows / n / 16) * 16;
  const a = Math.min(rows, i * per);
  return [a, Math.min(rows, a + per)];
}
