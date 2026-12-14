// Use every CPU core: worker threads share the model's weights (SharedArrayBuffer, no copying) and each one works out
// the gradient of its share of a batch, or scores its share of an evaluation. The main thread adds the gradients up and
// takes the optimiser step, so there is still exactly one set of weights and one optimiser. Node built-ins only.
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

const WORKER = fileURLToPath(new URL('./pool-worker.mjs', import.meta.url));

export class Pool {
  /** @param model MeshModel on the main thread  @param n worker count  @param init {root, inbox, dist} for the workers */
  constructor(model, n, init) {
    this.model = model; this.n = n;
    const buffers = model.shareWeights();
    this.total = model.m.params.reduce((a, p) => a + p.n, 0);
    this.slabs = Array.from({ length: n }, () => new Float64Array(new SharedArrayBuffer(this.total * 8)));
    this.workers = []; this.pending = new Map(); this.seq = 0;
    for (let i = 0; i < n; i++) {
      const w = new Worker(WORKER, { workerData: { ...init, cfg: model.cfg, seed: model.seed, buffers, slab: this.slabs[i].buffer } });
      w.on('message', (msg) => { const p = this.pending.get(msg.id); if (!p) return; this.pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error)) : p.resolve(msg.result); });
      w.on('error', (e) => { for (const p of this.pending.values()) p.reject(e); this.pending.clear(); });
      this.workers.push(w);
    }
  }

  call(i, msg) {
    return new Promise((resolve, reject) => { const id = ++this.seq; this.pending.set(id, { resolve, reject }); this.workers[i].postMessage({ ...msg, id }); });
  }

  /** One optimiser step over a batch, the gradient computed in parallel. Mean loss per scored byte. */
  async trainBatch(items, lr, inputWeight = 0) {
    const scored = this.model.scored(items, inputWeight);
    if (!scored) return NaN;
    // Balance by cost (bytes run), longest first onto the least-loaded worker: a text window costs ~10x a short question.
    const parts = Array.from({ length: this.n }, () => []), load = new Float64Array(this.n);
    const cost = (it) => it.text ? this.model.T : it.input.length + it.target.length + 1;
    for (const it of [...items].sort((a, b) => cost(b) - cost(a))) { let w = 0; for (let i = 1; i < this.n; i++) if (load[i] < load[w]) w = i; parts[w].push(it); load[w] += cost(it); }
    const losses = await Promise.all(parts.map((p, i) => p.length ? this.call(i, { type: 'grad', items: p, gs: 1 / scored, inputWeight }) : 0));
    const used = parts.map((p) => p.length > 0);
    let o = 0;
    for (const p of this.model.m.params) {
      const g = p.g;
      for (let i = 0; i < this.n; i++) if (used[i]) { const s = this.slabs[i]; for (let k = 0; k < p.n; k++) g[k] += s[o + k]; }
      o += p.n;
    }
    this.model.step_(lr);
    return losses.reduce((a, b) => a + b, 0) / scored;
  }

  /** Score many evaluation jobs ({ track, level, split, from, to, windows? }) spread over the workers. */
  async evaluate(jobs) {
    const out = new Array(jobs.length);
    let next = 0;
    await Promise.all(this.workers.map(async (_, i) => {
      while (next < jobs.length) { const k = next++; out[k] = await this.call(i, { type: 'eval', job: jobs[k] }); }
    }));
    return out;
  }

  /** Workers rebuild their tracks (after the inbox changed). */
  async reload() { await Promise.all(this.workers.map((_, i) => this.call(i, { type: 'reload' }))); }

  async close() { await Promise.all(this.workers.map((w) => w.terminate())); }
}
