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
import { GROUP, kernelOver, type MatmulFn } from "./kernel.js";
import { readMatrixFileInto } from "./text-weights.js";

// control block layout (Int32)
export const CTRL = { GEN: 0, PENDING: 1, STOP: 2, READY: 3, ARGS: 4, KIND: 13, NEXT: 14, COUNT: 15 } as const; // ARGS: w s xq xs y rows cols ntok ystride
export const CTRL_LEN = 16;
/** What a wake-up asks the helpers to do (ctrl[KIND]). */
export const JOB = { MATMUL: 0, LOAD: 1 } as const;
/**
 * The load job list, shared with every helper: per task five int32s
 * (path start, path length, q offset, q length, s offset) then a status
 * (0 waiting, 1 done, 2 failed), and the paths as UTF-8 bytes after the table.
 */
export const LOAD_MAX = 512;
export const LOAD_INTS = 6;
export const LOAD_PATH_BYTES = LOAD_MAX * 320;
export interface LoadTask { file: string; q: number; qLen: number; s: number }

export class MatmulPool {
  readonly threads: number;
  private readonly ctrl: Int32Array | null;
  private readonly workers: Worker[] = [];
  private readonly local: MatmulFn;
  private readonly memory: WebAssembly.Memory;
  private readonly jobs: Int32Array | null;
  private readonly paths: Uint8Array | null;
  /** How the last load job went: tasks done by this thread and by the helpers. */
  readonly loadStats = { jobs: 0, tasks: 0, byHelpers: 0 };

  /** `kind` is the kernel the model chose (kernel.ts); every helper thread uses the same one. */
  constructor(memory: WebAssembly.Memory, shared: boolean, threads: number, kind = "wasm-simd") {
    this.local = kernelOver(memory, shared, kind);
    this.memory = memory;
    let workerFile: string | null = null;
    for (const ext of [".js", ".ts"]) {
      const p = fileURLToPath(new URL(`./pool-worker${ext}`, import.meta.url));
      if (existsSync(p)) { workerFile = p; break; }
    }
    if (!shared || threads <= 1 || !workerFile) {
      this.threads = 1;
      this.ctrl = null;
      this.jobs = null;
      this.paths = null;
      return;
    }
    this.ctrl = new Int32Array(new SharedArrayBuffer(CTRL_LEN * 4));
    const jobBuf = new SharedArrayBuffer(LOAD_MAX * LOAD_INTS * 4 + LOAD_PATH_BYTES);
    this.jobs = new Int32Array(jobBuf, 0, LOAD_MAX * LOAD_INTS);
    this.paths = new Uint8Array(jobBuf, LOAD_MAX * LOAD_INTS * 4);
    for (let i = 0; i < threads - 1; i++) {
      const w = new Worker(workerFile, { workerData: { memory, ctrl: this.ctrl, jobs: jobBuf, index: i + 1, threads, kind } });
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
    ctrl[CTRL.KIND] = JOB.MATMUL;
    this.wake(ctrl);
    // this thread takes slice 0
    const [r0, r1] = slice(rows, 0, this.threads);
    const ng = cols / 32;
    this.local(w + r0 * cols, s + r0 * ng * 4, xq, xs, y + r0 * 4, r1 - r0, cols, ntok, rows);
    this.join(ctrl);
  }

  /**
   * Reads weight files (text-weights.ts readMatrixFileInto: read, base64, 4-bit to 8-bit) straight into the
   * shared memory, every thread taking the next file not yet taken until none are left. This is what used to
   * keep Kimi on one core: an island (expert) that is not in memory is three files, and the router picks
   * several a layer, each read and unpacked one after the other on the main thread while the other cores waited.
   * Same bytes as reading them one by one. Without helper threads, or for one file, it reads them here.
   */
  loadFiles(tasks: LoadTask[]): void {
    const ctrl = this.ctrl, jobs = this.jobs, paths = this.paths;
    const here = (t: LoadTask) => readMatrixFileInto(t.file, new Int8Array(this.memory.buffer, t.q, t.qLen), new Float32Array(this.memory.buffer, t.s, t.qLen / GROUP));
    if (!ctrl || !jobs || !paths || tasks.length < 2) { for (const t of tasks) here(t); return; }
    for (let from = 0; from < tasks.length; from += LOAD_MAX) {
      const part = tasks.slice(from, from + LOAD_MAX);
      const enc = new TextEncoder();
      let at = 0, fits = part.length;
      for (let i = 0; i < part.length; i++) {
        const b = enc.encode(part[i].file);
        if (at + b.length > paths.length) { fits = i; break; }
        paths.set(b, at);
        const o = i * LOAD_INTS, t = part[i];
        jobs[o] = at; jobs[o + 1] = b.length; jobs[o + 2] = t.q; jobs[o + 3] = t.qLen; jobs[o + 4] = t.s; jobs[o + 5] = 0;
        at += b.length;
      }
      while (Atomics.load(ctrl, CTRL.READY) < this.threads - 1) Atomics.wait(ctrl, CTRL.READY, Atomics.load(ctrl, CTRL.READY), 20);
      ctrl[CTRL.KIND] = JOB.LOAD;
      ctrl[CTRL.COUNT] = fits;
      Atomics.store(ctrl, CTRL.NEXT, 0);
      this.wake(ctrl);
      let mine = 0;
      for (;;) {
        const i = Atomics.add(ctrl, CTRL.NEXT, 1);
        if (i >= fits) break;
        here(part[i]);
        jobs[i * LOAD_INTS + 5] = 1;
        mine++;
      }
      this.join(ctrl);
      // A file a helper could not read is read again here, so a real error is thrown with its own message.
      for (let i = 0; i < fits; i++) if (jobs[i * LOAD_INTS + 5] !== 1) here(part[i]);
      for (let i = fits; i < part.length; i++) here(part[i]);
      this.loadStats.jobs++;
      this.loadStats.tasks += part.length;
      this.loadStats.byHelpers += fits - mine;
    }
  }

  private wake(ctrl: Int32Array): void {
    Atomics.store(ctrl, CTRL.PENDING, this.threads - 1);
    Atomics.add(ctrl, CTRL.GEN, 1);
    Atomics.notify(ctrl, CTRL.GEN);
  }

  private join(ctrl: Int32Array): void {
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
