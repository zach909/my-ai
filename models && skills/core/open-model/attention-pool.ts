/**
 * Spreads MLA attention (mla-heads.ts) over the CPU's cores.
 *
 * Why: the matrix multiplies were already split across cores (pool.ts), but attention ran on the main thread
 * only, and its cost grows with every piece of the conversation (each new piece reads every earlier one, in every
 * head of every attention layer). On a long chat that left one core busy and the rest waiting, which is what Zach
 * saw ("it's just using like one core").
 *
 * How: the caches the heads read (normed latents, rope keys) and kv_b live in shared memory, so the helpers read
 * them in place: nothing is copied per piece but the query rows in and the answers out. A job is posted to every
 * helper (the shared arrays travel by reference), they are woken through a small shared control block, and every
 * thread, this one included, takes the next (piece, head) pair not yet taken until none are left. Each head is
 * worked out by the same function on any thread, so the answers are the same bit for bit.
 *
 * Separate from pool.ts on purpose: its own threads, which sleep while the matrix pool works and the other way
 * round (everything here is synchronous), so the two never compete for cores.
 *
 * NEUROCLAW_ATTENTION_THREADS: helpers + 1 (default: the matrix pool's thread count); 1 or off runs it all here.
 * NEUROCLAW_ATTENTION_MIN_WORK: below this many (head x earlier piece) pairs a job stays on this thread (2048).
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MessageChannel, Worker, type MessagePort } from "node:worker_threads";
import { MlaScratch, mlaHead, type MlaJob } from "./mla-heads.js";

export const ACTRL = { GEN: 0, PENDING: 1, STOP: 2, READY: 3, NEXT: 4, COUNT: 5, FAILED: 6 } as const;

/** Threads for attention, from NEUROCLAW_ATTENTION_THREADS or the matrix pool's count. */
export function attentionThreads(fallback: number, env: NodeJS.ProcessEnv = process.env): number {
  const v = (env.NEUROCLAW_ATTENTION_THREADS ?? "").trim();
  if (/^(off|no|false)$/i.test(v)) return 1;
  const n = Number(v);
  return Math.max(1, Math.min(n > 0 ? Math.floor(n) : fallback, 16));
}

/** A Float32Array of `n` floats in shared memory. */
export function sharedFloats(n: number): Float32Array {
  return new Float32Array(new SharedArrayBuffer(Math.max(1, n) * 4), 0, n);
}

/** `a` itself if it already lives in shared memory, else a shared copy. */
export function toShared(a: Float32Array): Float32Array {
  if (a.buffer instanceof SharedArrayBuffer) return a;
  const s = sharedFloats(a.length);
  s.set(a);
  return s;
}

export class AttentionPool {
  readonly threads: number;
  private readonly ctrl: Int32Array | null = null;
  private readonly ports: MessagePort[] = [];
  private readonly workers: Worker[] = [];
  private readonly scratch = new MlaScratch();
  private q = sharedFloats(0);
  private out = sharedFloats(0);
  /** Jobs run, and how many (piece, head) pairs the helpers took. */
  readonly stats = { jobs: 0, heads: 0, byHelpers: 0 };

  constructor(threads: number) {
    let file: string | null = null;
    for (const ext of [".js", ".ts"]) {
      const p = fileURLToPath(new URL(`./attention-worker${ext}`, import.meta.url));
      if (existsSync(p)) { file = p; break; }
    }
    if (threads <= 1 || !file || typeof SharedArrayBuffer === "undefined") { this.threads = 1; return; }
    this.ctrl = new Int32Array(new SharedArrayBuffer(8 * 4));
    for (let i = 0; i < threads - 1; i++) {
      const ch = new MessageChannel();
      const w = new Worker(file, { workerData: { ctrl: this.ctrl, port: ch.port2 }, transferList: [ch.port2] });
      w.unref();
      ch.port1.unref?.();
      this.workers.push(w);
      this.ports.push(ch.port1);
    }
    this.threads = threads;
  }

  /** Room for `rows` query rows of `rowLen` floats and their answers. */
  private fit(rows: number, rowLen: number, outLen: number): void {
    if (this.q.length < rows * rowLen) this.q = sharedFloats(rows * rowLen);
    if (this.out.length < rows * outLen) this.out = sharedFloats(rows * outLen);
  }

  /**
   * Attention for `rows` (inProj outputs, rotated): one answer of H * vh floats per row. `lat`/`rot` are each row's
   * caches, already holding positions 0..pos (shared copies are made of any that are not in shared memory; give
   * the returned caches back to their owner).
   */
  mla(p: Omit<MlaJob, "q" | "out" | "rowLen">, rows: Float32Array[]): Float32Array[] {
    const n = rows.length, rowLen = rows[0]?.length ?? 0, outLen = p.H * p.vh;
    this.fit(n, rowLen, outLen);
    rows.forEach((r, t) => this.q.set(r, t * rowLen));
    const job: MlaJob = { ...p, q: this.q, out: this.out, rowLen };
    const count = n * p.H;
    const ctrl = this.ctrl;
    let work = 0;
    for (let t = 0; t < n; t++) work += (p.pos[t] + 1) * p.H;
    // a handful of heads over a few earlier pieces is quicker here than waking the helpers
    const minWork = Number(process.env.NEUROCLAW_ATTENTION_MIN_WORK) >= 0 && process.env.NEUROCLAW_ATTENTION_MIN_WORK ? Number(process.env.NEUROCLAW_ATTENTION_MIN_WORK) : 2048;
    if (!ctrl || work < minWork) {
      for (let t = 0; t < n; t++) for (let h = 0; h < p.H; h++) mlaHead(job, t, h, this.scratch);
    } else {
      while (Atomics.load(ctrl, ACTRL.READY) < this.threads - 1) Atomics.wait(ctrl, ACTRL.READY, Atomics.load(ctrl, ACTRL.READY), 20);
      // each job carries the wake-up number it belongs to, so a helper never works on an old one
      const gen = Atomics.load(ctrl, ACTRL.GEN) + 1;
      for (const port of this.ports) port.postMessage({ gen, job });
      ctrl[ACTRL.COUNT] = count;
      Atomics.store(ctrl, ACTRL.FAILED, 0);
      Atomics.store(ctrl, ACTRL.NEXT, 0);
      Atomics.store(ctrl, ACTRL.PENDING, this.threads - 1);
      Atomics.add(ctrl, ACTRL.GEN, 1);
      Atomics.notify(ctrl, ACTRL.GEN);
      let mine = 0;
      for (;;) {
        const k = Atomics.add(ctrl, ACTRL.NEXT, 1);
        if (k >= count) break;
        mlaHead(job, Math.floor(k / p.H), k % p.H, this.scratch);
        mine++;
      }
      for (;;) {
        const left = Atomics.load(ctrl, ACTRL.PENDING);
        if (left === 0) break;
        Atomics.wait(ctrl, ACTRL.PENDING, left, 50);
      }
      // A helper that failed part way may have left a head unfinished: then this thread does them all again.
      if (Atomics.load(ctrl, ACTRL.FAILED) > 0) for (let t = 0; t < n; t++) for (let h = 0; h < p.H; h++) mlaHead(job, t, h, this.scratch);
      else this.stats.byHelpers += count - mine;
    }
    this.stats.jobs++;
    this.stats.heads += count;
    return rows.map((_, t) => this.out.slice(t * outLen, (t + 1) * outLen));
  }

  close(): void {
    if (this.ctrl) {
      Atomics.store(this.ctrl, ACTRL.STOP, 1);
      Atomics.add(this.ctrl, ACTRL.GEN, 1);
      Atomics.notify(this.ctrl, ACTRL.GEN);
    }
    for (const w of this.workers) void w.terminate();
    this.workers.length = 0;
  }
}
