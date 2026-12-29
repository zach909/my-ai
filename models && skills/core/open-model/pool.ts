/**
 * Splits each matrix multiply across the CPU's cores.
 *
 * The weights live in one shared WebAssembly memory. Every helper thread
 * (pool-worker.ts) builds the same kernel over that memory and waits on a
 * small shared control block; the calling thread writes the job, wakes them,
 * does its own share of the rows, and waits until all are done. Synchronous
 * on purpose: the model code reads like ordinary sequential math.
 *
 * The same threads also read islands from the disk (OP.LOAD, island-loader.ts), each taking the next one on a list.
 *
 * With one thread (or where threads are not available) it simply calls the
 * kernel directly.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { loadIslandInto, type SlotAt } from "./island-loader.js";
import { kernelOver, nativeSwiglu, type MatmulFn, type SwigluFn } from "./kernel.js";

// control block layout (Int32)
export const CTRL = { GEN: 0, PENDING: 1, STOP: 2, READY: 3, ARGS: 4, OP: 13 } as const; // ARGS: w s xq xs y rows cols ntok ystride (matmul) | w s xq xs ffn cols ntok aq as (swiglu)
/** What a job is: OP 0 a matmul, 1 the fused swiglu. */
export const OP = { MATMUL: 0, SWIGLU: 1, LOAD: 2 } as const;
export const CTRL_LEN = 16;
/**
 * The islands to read in one LOAD job (Int32): NEXT is the row the next free thread takes, then one row per island:
 * layer, island, the slot's four byte offsets (unsigned), and what became of it (LOADED).
 */
export const JOB = { NEXT: 0, FIRST: 1, SIZE: 7 } as const;
export const LOADED = { NO: 0, CACHE: 1, TEXT: 2, FAILED: -1 } as const;
export const MAX_LOADS = 512;

/** What a helper thread needs to read islands: the model's folder and an island's two sizes. */
export interface IslandSource { dir: string; ffn: number; cols: number }

/** Takes rows from the job list until none are left (every thread runs this at once). */
export function runLoads(jobs: Int32Array, count: number, buf: ArrayBufferLike, src: IslandSource): void {
  for (;;) {
    const i = Atomics.add(jobs, JOB.NEXT, 1);
    if (i >= count) return;
    const o = JOB.FIRST + i * JOB.SIZE;
    try {
      const from = loadIslandInto(src.dir, jobs[o], jobs[o + 1], buf, { gw: jobs[o + 2] >>> 0, gs: jobs[o + 3] >>> 0, dw: jobs[o + 4] >>> 0, ds: jobs[o + 5] >>> 0 }, src.ffn, src.cols);
      jobs[o + 6] = from === "cache" ? LOADED.CACHE : LOADED.TEXT;
    } catch { jobs[o + 6] = LOADED.FAILED; }
  }
}

/**
 * A helper thread's sleep until the next job: returns the new job number. A thread can wake with no new job there
 * (the system may do that at any time); doing the old job again would report "done" twice and leave the main thread
 * waiting forever, so it goes back to sleep instead.
 */
export function waitForJob(ctrl: Int32Array, gen: number, seen: number): number {
  let now = Atomics.load(ctrl, gen);
  while (now === seen) { Atomics.wait(ctrl, gen, seen); now = Atomics.load(ctrl, gen); }
  return now;
}

/** The main thread's wait until every helper is done. A wake-up can get lost, so the helpers are woken again every 50 ms (one that is working does not notice). */
export function waitForHelpers(ctrl: Int32Array, pending: number, gen: number): void {
  for (;;) {
    const left = Atomics.load(ctrl, pending);
    if (left <= 0) return;
    if (Atomics.wait(ctrl, pending, left, 50) === "timed-out") Atomics.notify(ctrl, gen);
  }
}

export class MatmulPool {
  readonly threads: number;
  private readonly ctrl: Int32Array | null;
  private jobs: Int32Array | null = null;
  private readonly workers: Worker[] = [];
  private readonly local: MatmulFn;
  private readonly localSwiglu: SwigluFn | null;
  /** True when the fused swiglu (native/fused.rs) runs here: the model then uses swiglu() instead of two matmuls and the JavaScript between them. */
  readonly fused: boolean;

  /** `kind` is the kernel the model chose (kernel.ts); every helper thread uses the same one. */
  constructor(private readonly memory: WebAssembly.Memory, shared: boolean, threads: number, kind = "wasm-simd", private readonly source: IslandSource | null = null) {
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
    this.jobs = new Int32Array(new SharedArrayBuffer((JOB.FIRST + MAX_LOADS * JOB.SIZE) * 4));
    for (let i = 0; i < threads - 1; i++) {
      const w = new Worker(workerFile, { workerData: { memory, ctrl: this.ctrl, jobs: this.jobs, source, index: i + 1, threads, kind } });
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
    waitForHelpers(ctrl, CTRL.PENDING, CTRL.GEN);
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
    waitForHelpers(ctrl, CTRL.PENDING, CTRL.GEN);
  }

  /**
   * Reads islands from the disk into their slots, all threads at once. Returns how many came from slot.bin and how
   * many from text; throws when one could not be read.
   */
  loadIslands(list: Array<{ layer: number; island: number; at: SlotAt }>): { cache: number; text: number } {
    const src = this.source, got = { cache: 0, text: 0 };
    if (!src) throw new Error("this pool was made without a model folder");
    const ctrl = this.ctrl, jobs = this.jobs;
    if (!ctrl || !jobs || list.length < 2) {
      for (const j of list) got[loadIslandInto(src.dir, j.layer, j.island, this.memory.buffer, j.at, src.ffn, src.cols)]++;
      return got;
    }
    for (let from = 0; from < list.length; from += MAX_LOADS) {
      const part = list.slice(from, from + MAX_LOADS);
      part.forEach((j, i) => jobs.set([j.layer, j.island, j.at.gw, j.at.gs, j.at.dw, j.at.ds, LOADED.NO], JOB.FIRST + i * JOB.SIZE));
      while (Atomics.load(ctrl, CTRL.READY) < this.threads - 1) Atomics.wait(ctrl, CTRL.READY, Atomics.load(ctrl, CTRL.READY), 20);
      Atomics.store(jobs, JOB.NEXT, 0);
      ctrl[CTRL.ARGS] = part.length;
      ctrl[CTRL.OP] = OP.LOAD;
      Atomics.store(ctrl, CTRL.PENDING, this.threads - 1);
      Atomics.add(ctrl, CTRL.GEN, 1);
      Atomics.notify(ctrl, CTRL.GEN);
      runLoads(jobs, part.length, this.memory.buffer, src);
      waitForHelpers(ctrl, CTRL.PENDING, CTRL.GEN);
      part.forEach((j, i) => {
        const how = jobs[JOB.FIRST + i * JOB.SIZE + 6];
        if (how === LOADED.CACHE) got.cache++;
        else if (how === LOADED.TEXT) got.text++;
        // read it again here, so the reason comes out as an ordinary error
        else got[loadIslandInto(src.dir, j.layer, j.island, this.memory.buffer, j.at, src.ffn, src.cols)]++;
      });
    }
    return got;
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
