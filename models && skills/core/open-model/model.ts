/**
 * Runs an open-weights transformer (the Qwen3 family) from its text weights.
 *
 * Every step is written here: the 8-bit matrix multiplies go to kernel.ts
 * (split across cores by pool.ts), and the rest (RMS norm, rotary positions,
 * grouped-query attention with a key/value cache, the SwiGLU feed-forward,
 * sampling) is plain TypeScript below.
 *
 * Layer by layer, for each token:
 *   h  = x + Attention(RMSNorm(x))      q, k normalised per head, rotated by position
 *   x' = h + Down(SiLU(Gate(RMSNorm(h))) * Up(RMSNorm(h)))
 * then the final norm and the output matrix give one score per piece.
 */
import { cpus } from "node:os";
import path from "node:path";
import { GROUP, createKernel, type Kernel } from "./kernel.js";
import { MatmulPool } from "./pool.js";
import { modelThreads } from "../hardware-flags.js";
import { PieceTable } from "./tokenizer.js";
import { existsSync, readdirSync } from "node:fs";
import { matrixFileShape, matrixShape, readConfig, readIsland, readMatrixFileInto, readMatrixInto, readMerges, readTokens, readVector, quantizeRows, writeIsland, type IslandInfo, type ModelConfig } from "./text-weights.js";

import { MAX_BATCH, generateMany, type BatchModel } from "./batch-decode.js";
import { pickGated, type Gated } from "./command-io.js";
import { PacedRun, SizePacer, islandsFloor, type PaceReport } from "./pace.js";
import { altOn, altParam, altStub } from "../alt-components.js";
import { sampleMinP } from "../alt/min-p.js";
import { attendedPositions } from "../alt/sink-window.js";
import { routeTopP } from "../alt/dynamic-routing.js";
import { lutSilu } from "../alt/lut.js";
import { ternarizeGroups } from "../alt/ternary.js";
import { STUB_PLANS } from "../alt/stubs.js";

interface Mat { w: number; s: number; rows: number; cols: number }
/** Where one sequence keeps a layer's keys and values (a Layer is one: the model's own sequence). */
interface KvHolder { kCache: Float32Array; vCache: Float32Array }
/** One AI's own sequence for batched writing (batch-decode.ts): its cache per layer and its pieces. */
export interface OpenSequence { layers: KvHolder[]; cached: number[] }
/** One island (one of the model's experts): its gate+up and down matrices and its folder. */
interface Island { dir: string; info: IslandInfo; gateUp: Mat; down: Mat; uses: number }
interface Layer extends KvHolder {
  attnNorm: Float32Array; ffnNorm: Float32Array; qNorm: Float32Array | null; kNorm: Float32Array | null;
  qkv: Mat; o: Mat;
  /** Dense models: one feed-forward block. */
  gateUp: Mat | null; down: Mat | null;
  /** Mixture-of-experts models: the router (one row per island) and the islands, one per expert. */
  router: Mat | null; islands: Island[];
}

/** Architectures model.ts runs. */
export const RUNNABLE = ["qwen3", "qwen3moe", "granitemoe", "granite", "llama"];

export interface SampleOptions {
  maxTokens?: number;
  /** The reply is command code: only pieces the gate allows are picked (command-io.ts). */
  gated?: Gated;
  temperature?: number;
  topK?: number;
  topP?: number;
  /** MINP_SAMPLING: keep pieces at least this share of the best piece's probability (used only when the flag is on). */
  minP?: number;
  /** Penalise pieces already in the reply (1 = off). */
  repeatPenalty?: number;
  seed?: number;
  /** Called with each new piece of text as it is produced. */
  onText?: (text: string) => void;
  /** Return true to stop early (a deadline, a cancelled request). */
  shouldStop?: () => boolean;
  /** The loop skill: after each piece, given the model's final state, "go" on or "stop" (Kimi runner only). */
  loop?: (hidden: Float32Array, pieces: number) => "go" | "stop";
  /**
   * A fixed time per piece (pace.ts; Instant asks 0): ms per piece to keep to, shrinking the AI (fewer islands a piece) as much
   * as that needs. null or missing = the whole AI; 0 = as fast as it goes.
   */
  paceMs?: number | null;
  /**
   * The reply's time limit (pace.ts): when it must be done, ms since 1970, or null for none. Read before every
   * piece, so a limit changed while it writes counts at once. The AI shrinks as much as keeping to it needs; the
   * caller's shouldStop ends the reply at it.
   */
  deadlineAt?: () => number | null;
}

export interface GenerateResult {
  text: string;
  promptTokens: number;
  reusedTokens: number;
  newTokens: number;
  prefillMs: number;
  decodeMs: number;
  stoppedBy: "end" | "length" | "stopped";
  /** What the reply measured: time to the first word, words per second, islands a piece (pace.ts). */
  pace?: PaceReport;
}

const PREFILL_CHUNK = 32;

export class OpenModel implements BatchModel<OpenSequence> {
  readonly config: ModelConfig;
  readonly pieces: PieceTable;
  readonly kernelKind: string;
  readonly threads: number;
  readonly maxContext: number;
  private readonly kernel: Kernel;
  private readonly pool: MatmulPool;
  private readonly I8: Int8Array;
  private readonly F: Float32Array;
  private readonly layers: Layer[] = [];
  private readonly embed: Mat;
  private readonly output: Mat;
  private readonly outNorm: Float32Array;
  private readonly xq: number; private readonly xs: number; private readonly y: number;
  private readonly ropeInv: Float32Array;
  /** Pieces whose keys and values are in the cache, in order. */
  private cached: number[] = [];

  /**
   * Load a text model folder. `threads` defaults to the CPU count (at most 8);
   * `maxContext` bounds the key/value cache (memory: layers x 2 x kvDim x 4 bytes per piece).
   */
  constructor(dir: string, opts: { threads?: number; maxContext?: number; forceJs?: boolean; wasm?: boolean } = {}) {
    const c = (this.config = readConfig(dir));
    if (!RUNNABLE.includes(c.architecture)) throw new Error(`architecture ${c.architecture} is not supported`);
    this.pieces = new PieceTable(readTokens(dir), readMerges(dir), c.markerIds, c.pretokenizer);
    const moe = c.experts > 0;
    const effn = c.expertFfnDim;
    this.maxContext = Math.min(opts.maxContext ?? 4096, c.contextLength);
    const qDim = c.heads * c.headDim;
    const kvDim = c.kvHeads * c.headDim;

    // Lay everything out in one memory.
    let top = 0;
    const take = (bytes: number) => { const at = top; top += Math.ceil(bytes / 64) * 64; return at; };
    const mat = (rows: number, cols: number): Mat => ({ rows, cols, w: take(rows * cols), s: take((rows * cols / GROUP) * 4) });
    const plan: Array<{ qkv: Mat; o: Mat; gateUp: Mat | null; down: Mat | null; router: Mat | null; islands: Island[] }> = [];
    for (let l = 0; l < c.layers; l++) {
      const islands: Island[] = [];
      if (moe) {
        const root = path.join(dir, "islands", `blk.${l}`);
        const names = existsSync(root) ? readdirSync(root).filter((n) => n.startsWith("expert.")).sort() : [];
        for (const n of names) {
          const idir = path.join(root, n);
          islands.push({ dir: idir, info: readIsland(idir), gateUp: mat(2 * effn, c.dim), down: mat(c.dim, effn), uses: 0 });
        }
        if (islands.length === 0) throw new Error(`layer ${l} has no islands`);
      }
      plan.push({
        qkv: mat(qDim + 2 * kvDim, c.dim), o: mat(c.dim, qDim),
        gateUp: moe ? null : mat(2 * c.ffnDim, c.dim), down: moe ? null : mat(c.dim, c.ffnDim),
        router: moe ? mat(c.experts, c.dim) : null, islands,
      });
    }
    const [vocabRows] = matrixShape(dir, "token_embd.weight");
    const embed = mat(vocabRows, c.dim);
    const output = c.tiedOutput ? embed : mat(...matrixShape(dir, "output.weight"));
    const maxCols = Math.max(c.dim, qDim, c.ffnDim, effn);
    const maxRows = Math.max(qDim + 2 * kvDim, 2 * c.ffnDim, 2 * effn, c.dim, c.experts);
    this.xq = take(PREFILL_CHUNK * maxCols);
    this.xs = take(PREFILL_CHUNK * (maxCols / GROUP) * 4);
    // room for MAX_BATCH rows of scores, so several AIs writing at once (batch-decode.ts) share the output matrix too
    this.y = take(Math.max(PREFILL_CHUNK * maxRows, MAX_BATCH * output.rows) * 4);

    const threads = Math.max(1, Math.min(opts.threads ?? modelThreads() ?? Math.min(8, cpus().length || 1), 16));
    const shared = threads > 1 && typeof SharedArrayBuffer !== "undefined";
    this.kernel = createKernel(top, { forceJs: opts.forceJs, wasm: opts.wasm, shared });
    this.kernelKind = this.kernel.kind;
    this.I8 = new Int8Array(this.kernel.memory.buffer);
    this.F = new Float32Array(this.kernel.memory.buffer);
    this.pool = new MatmulPool(this.kernel.memory, shared && this.kernel.kind !== "javascript", threads, this.kernel.kind);
    this.threads = this.pool.threads;

    // Fill it from the text files.
    const load = (m: Mat, name: string, rowOffset = 0) => {
      const [rows, cols] = matrixShape(dir, name);
      if (cols !== m.cols) throw new Error(`${name}: ${cols} columns, expected ${m.cols}`);
      const ng = cols / GROUP;
      readMatrixInto(dir, name,
        new Int8Array(this.kernel.memory.buffer, m.w + rowOffset * cols, rows * cols),
        new Float32Array(this.kernel.memory.buffer, m.s + rowOffset * ng * 4, rows * ng));
      return rows;
    };
    const loadFile = (m: Mat, file: string, rowOffset = 0) => {
      const [rows, cols] = matrixFileShape(file);
      if (cols !== m.cols) throw new Error(`${file}: ${cols} columns, expected ${m.cols}`);
      const ng = cols / GROUP;
      readMatrixFileInto(file,
        new Int8Array(this.kernel.memory.buffer, m.w + rowOffset * cols, rows * cols),
        new Float32Array(this.kernel.memory.buffer, m.s + rowOffset * ng * 4, rows * ng));
    };
    const vec = (name: string) => readVector(dir, name);
    const has = (name: string) => { try { readVector(dir, name); return true; } catch { return false; } };
    for (let l = 0; l < c.layers; l++) {
      const p = plan[l];
      const b = `blk.${l}.`;
      load(p.qkv, `${b}attn_q.weight`, 0);
      load(p.qkv, `${b}attn_k.weight`, qDim);
      load(p.qkv, `${b}attn_v.weight`, qDim + kvDim);
      load(p.o, `${b}attn_output.weight`);
      if (p.gateUp && p.down) {
        load(p.gateUp, `${b}ffn_gate.weight`, 0);
        load(p.gateUp, `${b}ffn_up.weight`, c.ffnDim);
        load(p.down, `${b}ffn_down.weight`);
      } else {
        load(p.router!, `${b}ffn_gate_inp.weight`);
        for (const isl of p.islands) {
          loadFile(isl.gateUp, path.join(isl.dir, "gate.txt"), 0);
          loadFile(isl.gateUp, path.join(isl.dir, "up.txt"), effn);
          loadFile(isl.down, path.join(isl.dir, "down.txt"));
        }
      }
      this.layers.push({
        ...p,
        attnNorm: vec(`${b}attn_norm.weight`),
        ffnNorm: vec(`${b}ffn_norm.weight`),
        qNorm: has(`${b}attn_q_norm.weight`) ? vec(`${b}attn_q_norm.weight`) : null,
        kNorm: has(`${b}attn_k_norm.weight`) ? vec(`${b}attn_k_norm.weight`) : null,
        kCache: new Float32Array(0),
        vCache: new Float32Array(0),
      });
    }
    load(embed, "token_embd.weight");
    if (!c.tiedOutput) load(output, "output.weight");
    this.embed = embed;
    this.output = output;
    this.outNorm = vec("output_norm.weight");
    if (moe && c.expertsUsed < 1) throw new Error("mixture-of-experts model without an expert count per piece");
    this.ropeInv = new Float32Array(c.headDim / 2);
    for (let i = 0; i < c.headDim / 2; i++) this.ropeInv[i] = Math.pow(c.ropeBase, (-2 * i) / c.headDim);
    // Alternative components (config/alt-components.json, docs/ALT_COMPONENTS.md); all off by default.
    if (altOn("TERNARY_WEIGHTS")) this.ternaryStats = this.ternarize();
    if (altOn("DYT_NORM")) altStub("DYT_NORM", STUB_PLANS.DYT_NORM);
    if (altOn("LINEAR_ATTENTION")) altStub("LINEAR_ATTENTION", STUB_PLANS.LINEAR_ATTENTION);
    if (altOn("ALIBI_POSITIONS")) altStub("ALIBI_POSITIONS", STUB_PLANS.ALIBI_POSITIONS);
    if (altOn("MATMUL_FREE")) altStub("MATMUL_FREE", STUB_PLANS.MATMUL_FREE);
    if (altOn("VSA_EMBEDDING")) altStub("VSA_EMBEDDING", STUB_PLANS.VSA_EMBEDDING);
  }

  /** TERNARY_WEIGHTS: how many weights became 0 out of how many were made ternary (null when off). */
  ternaryStats: { zeros: number; total: number } | null = null;

  /**
   * TERNARY_WEIGHTS (BitNet b1.58 absmean rule, alt/ternary.ts): every layer's
   * attention, feed-forward and island matrices become {-1,0,+1} per group, in
   * place, in the same 8-bit format. The word table, output layer and router
   * stay 8-bit, as BitNet keeps them in higher precision.
   */
  private ternarize(): { zeros: number; total: number } {
    let zeros = 0, total = 0;
    const one = (m: Mat | null) => {
      if (!m) return;
      const n = m.rows * m.cols;
      const r = ternarizeGroups(new Int8Array(this.kernel.memory.buffer, m.w, n), new Float32Array(this.kernel.memory.buffer, m.s, n / GROUP), GROUP);
      zeros += r.zeros; total += r.total;
    };
    for (const L of this.layers) {
      one(L.qkv); one(L.o); one(L.gateUp); one(L.down);
      for (const isl of L.islands) { one(isl.gateUp); one(isl.down); }
    }
    return { zeros, total };
  }

  /** How often each expert answered, per layer. */
  islandUses(): Array<Array<{ index: number; uses: number }>> {
    return this.layers.map((L) => L.islands.map((i) => ({ index: i.info.index, uses: i.info.uses + i.uses })));
  }

  /** Write the use counts into each island.txt. */
  saveIslandUses(): void {
    for (const L of this.layers) for (const i of L.islands) {
      i.info = { ...i.info, uses: i.info.uses + i.uses };
      i.uses = 0;
      writeIsland(i.dir, i.info);
    }
  }

  close(): void {
    this.pool.close();
  }

  /** Bytes the weights and buffers take. */
  get memoryBytes(): number {
    return this.kernel.memory.buffer.byteLength;
  }

  // ---- pieces of the math -------------------------------------------------

  private rmsnorm(out: Float32Array, x: Float32Array, w: Float32Array, xo = 0, oo = 0, n = w.length): void {
    let ss = 0;
    for (let i = 0; i < n; i++) ss += x[xo + i] * x[xo + i];
    const inv = 1 / Math.sqrt(ss / n + this.config.normEps);
    for (let i = 0; i < n; i++) out[oo + i] = x[xo + i] * inv * w[i];
  }

  /** Quantize `v` (length cols) into activation row t. */
  private quantizeRow(v: Float32Array, t: number, cols: number): void {
    const I8 = this.I8, F = this.F;
    const qo = this.xq + t * cols;
    const so = (this.xs >> 2) + t * (cols / GROUP);
    for (let g = 0; g < cols; g += GROUP) {
      let max = 0;
      for (let k = 0; k < GROUP; k++) { const a = Math.abs(v[g + k]); if (a > max) max = a; }
      const s = max / 127;
      F[so + g / GROUP] = s;
      const inv = s > 0 ? 1 / s : 0;
      for (let k = 0; k < GROUP; k++) I8[qo + g + k] = Math.round(v[g + k] * inv);
    }
  }

  private mm(m: Mat, ntok: number): void {
    this.pool.matmul(m.w, m.s, this.xq, this.xs, this.y, m.rows, m.cols, ntok);
  }

  private embedRow(id: number, out: Float32Array): void {
    const cols = this.config.dim;
    const ng = cols / GROUP;
    const w = this.embed.w + id * cols;
    const s = (this.embed.s >> 2) + id * ng;
    for (let i = 0; i < cols; i++) out[i] = this.I8[w + i] * this.F[s + ((i / GROUP) | 0)];
  }

  private ensureCache(upTo: number): void {
    for (const L of this.layers) this.ensureHolder(L, upTo);
  }

  private ensureHolder(L: KvHolder, upTo: number): void {
    const kvDim = this.config.kvHeads * this.config.headDim;
    const need = upTo * kvDim;
    if (L.kCache.length >= need) return;
    const size = Math.min(this.maxContext * kvDim, Math.max(need, L.kCache.length * 2, 256 * kvDim));
    const k = new Float32Array(size); k.set(L.kCache); L.kCache = k;
    const v = new Float32Array(size); v.set(L.vCache); L.vCache = v;
  }

  private rope(v: Float32Array, off: number, pos: number): void {
    const half = this.config.headDim / 2;
    if (this.config.ropeStyle === "norm") {
      for (let i = 0; i < half; i++) {
        const a = pos * this.ropeInv[i];
        const cos = Math.cos(a), sin = Math.sin(a);
        const x0 = v[off + 2 * i], x1 = v[off + 2 * i + 1];
        v[off + 2 * i] = x0 * cos - x1 * sin;
        v[off + 2 * i + 1] = x0 * sin + x1 * cos;
      }
      return;
    }
    for (let i = 0; i < half; i++) {
      const a = pos * this.ropeInv[i];
      const cos = Math.cos(a), sin = Math.sin(a);
      const x0 = v[off + i], x1 = v[off + i + half];
      v[off + i] = x0 * cos - x1 * sin;
      v[off + i + half] = x1 * cos + x0 * sin;
    }
  }

  /**
   * Run `ids` at positions start.. through every layer, filling the cache.
   * Returns the scores for the piece after the last one when `wantLogits`.
   */
  private forward(ids: number[], start: number, wantLogits: boolean): Float32Array | null {
    this.ensureCache(start + ids.length);
    const rows = this.forwardRows(ids, ids.map((_, t) => start + t), (l) => this.layers[l], wantLogits ? [ids.length - 1] : []);
    return wantLogits ? rows[0].logits : null;
  }

  /**
   * The layers for `ids`, piece t at position pos[t] with its keys and values
   * in kv(layer, t): one sequence (prefill) or one piece from each of several
   * (batched writing). Each matrix is read once for all the rows. Returns the
   * scores and final state for each row listed in `logitRows`.
   */
  private forwardRows(ids: number[], pos: number[], kv: (layer: number, t: number) => KvHolder, logitRows: number[]): Array<{ logits: Float32Array; hidden: Float32Array }> {
    const c = this.config;
    const n = ids.length;
    const dim = c.dim, hd = c.headDim, qDim = c.heads * hd, kvDim = c.kvHeads * hd, ffn = c.ffnDim;
    const group = c.heads / c.kvHeads;
    const scale = c.attnScale > 0 ? c.attnScale : 1 / Math.sqrt(hd);
    const rs = c.residualScale;
    const xs: Float32Array[] = ids.map((id) => {
      const x = new Float32Array(dim);
      this.embedRow(id, x);
      if (c.embedScale !== 1) for (let i = 0; i < dim; i++) x[i] *= c.embedScale;
      return x;
    });
    for (const skill of this.netSkills) if (skill.enabled && skill.side === "in") for (const x of xs) skill.apply(x);
    const tmp = new Float32Array(Math.max(dim, qDim, ffn));
    const att = new Float32Array(qDim);
    const scores = new Float32Array(Math.max(...pos) + 1);
    const attPos = new Int32Array(Math.max(...pos) + 1);
    const sinkWindow = altOn("SINK_WINDOW_KV") ? { sinks: altParam("SINK_WINDOW_KV", "sinks", 4), window: altParam("SINK_WINDOW_KV", "window", 1024) } : null;
    const lut = altOn("LUT_SILU") ? lutSilu(altParam("LUT_SILU", "range", 8), altParam("LUT_SILU", "entries", 4096)) : null;
    const qkvRow = new Float32Array(qDim + 2 * kvDim);
    const F = this.F;
    const y0 = this.y >> 2;

    for (let li = 0; li < this.layers.length; li++) {
      const L = this.layers[li];
      for (let t = 0; t < n; t++) { this.rmsnorm(tmp, xs[t], L.attnNorm); this.quantizeRow(tmp, t, dim); }
      this.mm(L.qkv, n);
      for (let t = 0; t < n; t++) {
        const p = pos[t];
        const { kCache, vCache } = kv(li, t);
        const rowAt = y0 + t * L.qkv.rows;
        for (let i = 0; i < qkvRow.length; i++) qkvRow[i] = F[rowAt + i];
        for (let h = 0; h < c.heads; h++) {
          if (L.qNorm) this.rmsnorm(qkvRow, qkvRow, L.qNorm, h * hd, h * hd, hd);
          this.rope(qkvRow, h * hd, p);
        }
        for (let h = 0; h < c.kvHeads; h++) {
          if (L.kNorm) this.rmsnorm(qkvRow, qkvRow, L.kNorm, qDim + h * hd, qDim + h * hd, hd);
          this.rope(qkvRow, qDim + h * hd, p);
        }
        kCache.set(qkvRow.subarray(qDim, qDim + kvDim), p * kvDim);
        vCache.set(qkvRow.subarray(qDim + kvDim, qDim + 2 * kvDim), p * kvDim);
        // attention over positions 0..pos (SINK_WINDOW_KV: only the first `sinks` and the last `window` of them)
        att.fill(0);
        const nAtt = sinkWindow ? attendedPositions(p, sinkWindow.sinks, sinkWindow.window, attPos) : p + 1;
        if (!sinkWindow) for (let j = 0; j <= p; j++) attPos[j] = j;
        for (let h = 0; h < c.heads; h++) {
          const kvo = ((h / group) | 0) * hd;
          const qo = h * hd;
          let max = -Infinity;
          for (let a = 0; a < nAtt; a++) {
            const ko = attPos[a] * kvDim + kvo;
            let d = 0;
            for (let i = 0; i < hd; i++) d += qkvRow[qo + i] * kCache[ko + i];
            d *= scale;
            scores[a] = d;
            if (d > max) max = d;
          }
          let sum = 0;
          for (let a = 0; a < nAtt; a++) { const e = Math.exp(scores[a] - max); scores[a] = e; sum += e; }
          const inv = 1 / sum;
          for (let a = 0; a < nAtt; a++) {
            const w = scores[a] * inv;
            const vo = attPos[a] * kvDim + kvo;
            for (let i = 0; i < hd; i++) att[qo + i] += w * vCache[vo + i];
          }
        }
        this.quantizeRow(att, t, qDim);
      }
      this.mm(L.o, n);
      for (let t = 0; t < n; t++) { const x = xs[t]; const r = y0 + t * dim; for (let i = 0; i < dim; i++) x[i] += rs * F[r + i]; }
      if (L.gateUp && L.down) {
        for (let t = 0; t < n; t++) { this.rmsnorm(tmp, xs[t], L.ffnNorm); this.quantizeRow(tmp, t, dim); }
        this.mm(L.gateUp, n);
        for (let t = 0; t < n; t++) {
          const r = y0 + t * 2 * ffn;
          if (lut) for (let i = 0; i < ffn; i++) tmp[i] = lut.at(F[r + i]) * F[r + ffn + i];
          else for (let i = 0; i < ffn; i++) {
            const g = F[r + i];
            tmp[i] = (g / (1 + Math.exp(-g))) * F[r + ffn + i];
          }
          this.quantizeRow(tmp, t, ffn);
        }
        this.mm(L.down, n);
        for (let t = 0; t < n; t++) { const x = xs[t]; const r = y0 + t * dim; for (let i = 0; i < dim; i++) x[i] += rs * F[r + i]; }
      } else {
        this.islandsForward(L, xs, rs, pos, li === this.layers.length - 1);
      }
    }
    // Net skills: added-on networks after the last layer. Each reads what the
    // islands and the skills before it wrote, and adds its own answer.
    for (const skill of this.netSkills) if (skill.enabled && skill.side !== "in") for (const x of xs) skill.apply(x);
    if (this.capture) for (const x of xs) this.capture.push(x.slice());
    if (logitRows.length <= 1) this.lastHidden = xs[n - 1];
    if (logitRows.length === 0) return [];
    logitRows.forEach((t, k) => {
      this.rmsnorm(tmp, xs[t], this.outNorm);
      if (logitRows.length === 1) this.lastNormed = tmp.slice(0, dim);
      this.quantizeRow(tmp, k, dim);
    });
    this.mm(this.output, logitRows.length);
    const V = this.output.rows;
    return logitRows.map((t, k) => {
      const logits = F.slice(y0 + k * V, y0 + (k + 1) * V);
      if (c.logitScale !== 1) for (let i = 0; i < logits.length; i++) logits[i] /= c.logitScale;
      return { logits, hidden: xs[t] };
    });
  }

  /** Added-on networks that run after the last layer (net-skills.ts). Off ones are skipped. */
  netSkills: Array<{ enabled: boolean; side?: "in" | "out"; apply(x: Float32Array): void }> = [];
  private capture: Float32Array[] | null = null;
  private islandCapture: { index: number; rows: Array<{ pos: number; weight: number; act: Float32Array }> } | null = null;

  /** The state after the last layer and every net skill, for each piece of `ids`. */
  hiddenStates(ids: number[]): Float32Array[] {
    this.cached = [];
    this.capture = [];
    try {
      for (let i = 0; i < ids.length; i += PREFILL_CHUNK) this.forward(ids.slice(i, i + PREFILL_CHUNK), i, false);
      return this.capture;
    } finally {
      this.capture = null;
      this.cached = [];
    }
  }

  /**
   * Loss of predicting `target` from the final state `h`, and (with
   * wantGrad) how the loss changes with h, back through the output layer
   * and its norm. The output layer itself stays as it is. Output rows whose
   * probability is under one in a million are left out of the gradient.
   */
  headLoss(h: Float32Array, target: number, wantGrad = true): { loss: number; dh: Float32Array | null } {
    const c = this.config, dim = c.dim, F = this.F, I8 = this.I8, y0 = this.y >> 2;
    const normed = new Float32Array(dim);
    this.rmsnorm(normed, h, this.outNorm);
    this.quantizeRow(normed, 0, dim);
    this.mm(this.output, 1);
    const V = this.output.rows, inv = 1 / c.logitScale;
    let max = -Infinity;
    for (let i = 0; i < V; i++) { const v = F[y0 + i] * inv; if (v > max) max = v; }
    let sum = 0;
    for (let i = 0; i < V; i++) sum += Math.exp(F[y0 + i] * inv - max);
    const loss = -(F[y0 + target] * inv - max - Math.log(sum));
    if (!wantGrad) return { loss, dh: null };
    const dn = new Float32Array(dim);
    const ng = dim / GROUP;
    for (let i = 0; i < V; i++) {
      let g = Math.exp(F[y0 + i] * inv - max) / sum;
      if (i === target) g -= 1;
      if (Math.abs(g) < 1e-6) continue;
      g *= inv;
      const w = this.output.w + i * dim, sOff = (this.output.s >> 2) + i * ng;
      for (let k = 0; k < dim; k++) dn[k] += g * I8[w + k] * F[sOff + ((k / GROUP) | 0)];
    }
    // back through the final RMSNorm
    let ss = 0;
    for (let k = 0; k < dim; k++) ss += h[k] * h[k];
    const r = 1 / Math.sqrt(ss / dim + c.normEps);
    let dot = 0;
    for (let k = 0; k < dim; k++) dot += dn[k] * this.outNorm[k] * h[k];
    const dh = new Float32Array(dim);
    const k3 = (r * r * r * dot) / dim;
    for (let k = 0; k < dim; k++) dh[k] = r * this.outNorm[k] * dn[k] - h[k] * k3;
    return { loss, dh };
  }

  /** DYNAMIC_MOE_ROUTING: experts used and (piece, layer) routings made since load, for measuring. */
  routedExperts = 0;
  routedPieces = 0;

  /** Islands of the last layer, by index. */
  lastLayerIslands(): number[] {
    return this.layers[this.layers.length - 1].islands.map((i) => i.info.index);
  }

  /**
   * Run `ids` and record every piece that island `index` of the last layer
   * answered: its position, its share of the layer's output, and its inner
   * activation (what its down matrix multiplies).
   */
  captureIsland(index: number, ids: number[]): { states: Float32Array[]; rows: Array<{ pos: number; weight: number; act: Float32Array }> } {
    this.islandCapture = { index, rows: [] };
    try {
      const states = this.hiddenStates(ids);
      return { states, rows: this.islandCapture.rows };
    } finally {
      this.islandCapture = null;
    }
  }

  private lastIsland(index: number): Island {
    const isl = this.layers[this.layers.length - 1].islands.find((i) => i.info.index === index);
    if (!isl) throw new Error(`the last layer has no island ${index}`);
    return isl;
  }

  /** Island `index` of the last layer: its down matrix as floats (rows = model width). */
  islandDown(index: number): { rows: number; cols: number; values: Float32Array; file: string } {
    const isl = this.lastIsland(index);
    const { rows, cols } = isl.down;
    const values = new Float32Array(rows * cols);
    const ng = cols / GROUP;
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) values[r * cols + k] = this.I8[isl.down.w + r * cols + k] * this.F[(isl.down.s >> 2) + r * ng + ((k / GROUP) | 0)];
    return { rows, cols, values, file: path.join(isl.dir, "down.txt") };
  }

  /** Put new values into island `index`'s down matrix (8-bit, as it is kept). */
  setIslandDown(index: number, values: Float32Array): void {
    const isl = this.lastIsland(index);
    const { q, scales } = quantizeRows(values, isl.down.rows, isl.down.cols);
    this.I8.set(q, isl.down.w);
    this.F.set(scales, isl.down.s >> 2);
    this.cached = [];
  }

  /** Forget the cache (after weights change). */
  resetCache(): void {
    this.cached = [];
  }

  /** The last piece's state after every layer (before the final norm), and after the final norm. */
  lastHidden: Float32Array | null = null;
  lastNormed: Float32Array | null = null;

  /**
   * The mixture-of-experts feed-forward: each piece is scored by the router,
   * its best `expertsUsed` experts answer, and their answers are added into
   * the same output, weighted by the router's softmax over the chosen ones.
   */
  private islandsForward(L: Layer, xs: Float32Array[], rs: number, pos: number[], last = false): void {
    const c = this.config;
    const n = xs.length, dim = c.dim, effn = c.expertFfnDim, k = Math.max(1, this.islandsNow ?? c.expertsUsed);
    const F = this.F, y0 = this.y >> 2;
    const normed = xs.map((x) => { const v = new Float32Array(dim); this.rmsnorm(v, x, L.ffnNorm); return v; });
    // route
    for (let t = 0; t < n; t++) this.quantizeRow(normed[t], t, dim);
    this.mm(L.router!, n);
    const routerRows = L.router!.rows;
    const chosen: Array<Array<[number, number]>> = []; // per piece: [expert, weight]
    const dynP = altOn("DYNAMIC_MOE_ROUTING") ? altParam("DYNAMIC_MOE_ROUTING", "p", 0.6) : null;
    for (let t = 0; t < n; t++) {
      const scores = L.islands.map((e) => F[y0 + t * routerRows + e.info.index]);
      if (dynP !== null) { const r = routeTopP(scores, dynP, k); this.routedExperts += r.length; this.routedPieces++; chosen.push(r); continue; }
      const order = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a]).slice(0, Math.min(k, scores.length));
      const max = scores[order[0]];
      const e = order.map((i) => Math.exp(scores[i] - max));
      const sum = e.reduce((a, b) => a + b, 0);
      chosen.push(order.map((i, j) => [i, e[j] / sum]));
      this.routedExperts += order.length; this.routedPieces++;
    }
    const out = xs.map(() => new Float32Array(dim));
    const act = new Float32Array(effn);
    for (let i = 0; i < L.islands.length; i++) {
      const who: Array<[number, number]> = [];
      for (let t = 0; t < n; t++) for (const [isl, w] of chosen[t]) if (isl === i) who.push([t, w]);
      if (who.length === 0) continue;
      const isl = L.islands[i];
      isl.uses += who.length;
      who.forEach(([t], row) => this.quantizeRow(normed[t], row, dim));
      this.mm(isl.gateUp, who.length);
      const acts: Float32Array[] = [];
      for (let row = 0; row < who.length; row++) {
        const r = y0 + row * 2 * effn;
        for (let j = 0; j < effn; j++) { const g = F[r + j]; act[j] = (g / (1 + Math.exp(-g))) * F[r + effn + j]; }
        acts.push(act.slice());
      }
      if (last && this.islandCapture && this.islandCapture.index === isl.info.index) {
        for (let row = 0; row < who.length; row++) this.islandCapture.rows.push({ pos: pos[who[row][0]], weight: who[row][1] * rs, act: acts[row] });
      }
      acts.forEach((a, row) => this.quantizeRow(a, row, effn));
      this.mm(isl.down, who.length);
      for (let row = 0; row < who.length; row++) {
        const [t, w] = who[row];
        const r = y0 + row * dim;
        const o = out[t];
        for (let j = 0; j < dim; j++) o[j] += w * F[r + j];
      }
    }
    for (let t = 0; t < n; t++) { const x = xs[t], o = out[t]; for (let j = 0; j < dim; j++) x[j] += rs * o[j]; }
  }

  /** Islands answering each piece while the Neurons dial shrinks the AI (pace.ts); null = as trained. */
  private islandsNow: number | null = null;
  private sizePacer: SizePacer | null = null;
  /** The pacer for this model, or null for a dense model (nothing to leave out). */
  pacer(): SizePacer | null {
    const k = this.config.expertsUsed;
    if (!(this.config.experts > 0 && k > 1)) return null;
    return (this.sizePacer ??= new SizePacer(k, islandsFloor(k)));
  }

  /**
   * Make sure the cache holds exactly `ids` and return the scores for the
   * next piece. Pieces already cached from the last call are reused, so a
   * conversation only pays for what is new each turn.
   */
  private prefill(ids: number[]): { logits: Float32Array; reused: number } {
    let same = 0;
    while (same < this.cached.length && same < ids.length - 1 && this.cached[same] === ids[same]) same++;
    this.cached = ids.slice(0, same);
    let logits: Float32Array | null = null;
    for (let i = same; i < ids.length; i += PREFILL_CHUNK) {
      const chunk = ids.slice(i, Math.min(ids.length, i + PREFILL_CHUNK));
      const last = i + chunk.length >= ids.length;
      logits = this.forward(chunk, i, last);
      this.cached.push(...chunk);
    }
    return { logits: logits!, reused: same };
  }

  /** Average negative log-likelihood (nats per piece) of `text`: a check that the weights are read right. */
  score(text: string): { pieces: number; nll: number } {
    const ids = this.pieces.encode(text);
    this.cached = [];
    let total = 0;
    for (let i = 0; i < ids.length - 1; i++) {
      const logits = this.forward([ids[i]], i, true)!;
      let max = -Infinity;
      for (const v of logits) if (v > max) max = v;
      let sum = 0;
      for (const v of logits) sum += Math.exp(v - max);
      total += -(logits[ids[i + 1]] - max - Math.log(sum));
    }
    this.cached = [];
    return { pieces: ids.length, nll: total / Math.max(1, ids.length - 1) };
  }

  // ---- several AIs at once (batch-decode.ts) ---------------------------------

  readonly startPieces = 0;

  newSequence(): OpenSequence {
    return { layers: this.layers.map(() => ({ kCache: new Float32Array(0), vCache: new Float32Array(0) })), cached: [] };
  }

  /** Swap `seq` in as the model's own sequence (by reference, nothing copied), run `fn`, swap back. */
  private withSequence<T>(seq: OpenSequence, fn: () => T): T {
    const swap = () => {
      this.layers.forEach((L, i) => {
        const h = seq.layers[i];
        [L.kCache, h.kCache] = [h.kCache, L.kCache];
        [L.vCache, h.vCache] = [h.vCache, L.vCache];
      });
      [this.cached, seq.cached] = [seq.cached, this.cached];
    };
    swap();
    try { return fn(); } finally { swap(); }
  }

  prefillSequence(seq: OpenSequence, prompt: number[]): { logits: Float32Array; reused: number } {
    return this.withSequence(seq, () => this.prefill(prompt));
  }

  stepSequences(seqs: OpenSequence[], ids: number[]): Array<{ logits: Float32Array; hidden: Float32Array }> {
    if (seqs.length > MAX_BATCH) throw new Error(`at most ${MAX_BATCH} sequences a step`);
    const pos = seqs.map((s) => s.cached.length);
    seqs.forEach((s, t) => { for (const h of s.layers) this.ensureHolder(h, pos[t] + 1); });
    const rows = this.forwardRows(ids, pos, (l, t) => seqs[t].layers[l], ids.map((_, t) => t));
    seqs.forEach((s, t) => s.cached.push(ids[t]));
    return rows;
  }

  /**
   * Several replies at once on the one loaded model: each prompt gets its own
   * cache, and every step all of them go through the weights together. Same
   * pieces as generate() on each prompt alone (with the same seeds).
   */
  generateMany(prompts: number[][], options: SampleOptions[] = []): GenerateResult[] {
    return generateMany(this, prompts, options, sample);
  }

  /** How many pieces of conversation are held now (changes when anything else is read). */
  get heldPieces(): number { return this.cached.length; }

  /** What the person says next, read on from the conversation held right after a reply (kimi-model.ts lookAhead). */
  lookAhead(o: SampleOptions = {}): GenerateResult | null {
    const start = this.pieces.idOf("<|im_start|>"), end = this.pieces.idOf("<|im_end|>"), cached = this.cached.slice();
    if (!cached.length || start < 0 || end < 0) return null;
    const next = [...cached, end, ...this.pieces.encode("\n"), start, ...(o.gated?.only ? this.pieces.encodeBytes("user\n") : this.pieces.encode("user\n"))];
    if (next.length + (o.maxTokens ?? 512) > this.maxContext) return null;
    try { return this.generate(next, o); } finally { this.cached = cached; }
  }

  /** Continue from the piece ids `prompt` until an end marker, the length limit or shouldStop(). */
  generate(prompt: number[], o: SampleOptions = {}): GenerateResult {
    const maxTokens = o.maxTokens ?? 512;
    if (prompt.length + maxTokens > this.maxContext) {
      // keep the most recent part that fits (the caller keeps the system part short)
      prompt = prompt.slice(prompt.length + maxTokens - this.maxContext);
    }
    const rng = mulberry32(o.seed ?? (Date.now() & 0x7fffffff));
    const pace = new PacedRun(this.pacer(), o.paceMs ?? null, (k) => { this.islandsNow = k; }, { deadlineAt: o.deadlineAt, promptPieces: prompt.length, maxPieces: maxTokens });
    try {
    const t0 = Date.now();
    let { logits, reused } = this.prefill(prompt);
    const prefillMs = Date.now() - t0;
    pace.piece();
    const out: number[] = [];
    let emitted = 0;
    let stoppedBy: GenerateResult["stoppedBy"] = "length";
    const t1 = Date.now();
    const eos = new Set(this.config.eosIds);
    for (let step = 0; step < maxTokens; step++) {
      if (o.shouldStop?.()) { stoppedBy = "stopped"; break; }
      const pick = (p: SampleOptions) => sample(logits, out, rng, p);
      const next = o.gated ? pickGated(o.gated, logits, o, eos, (id) => this.pieces.decodeBytes([id]), (id) => this.pieces.isMarker(id), pick) : pick(o);
      if (eos.has(next)) { stoppedBy = "end"; break; }
      out.push(next);
      if (o.onText) {
        // hand out only whole characters
        const bytes = this.pieces.decodeBytes(out);
        let end = bytes.length;
        while (end > 0 && (bytes[end - 1] & 0xc0) === 0x80) end--;
        if (end > 0 && bytes[end - 1] >= 0xc0) end--;
        if (end > emitted) { o.onText(bytes.toString("utf8", emitted, end)); emitted = end; }
      }
      logits = this.forward([next], this.cached.length, true)!;
      this.cached.push(next);
      pace.piece();
    }
    if (stoppedBy === "end") pace.finished();
    return {
      text: this.pieces.decode(out),
      promptTokens: prompt.length,
      reusedTokens: reused,
      newTokens: out.length,
      prefillMs,
      decodeMs: Date.now() - t1,
      stoppedBy,
      pace: pace.end(),
    };
    } finally { this.islandsNow = null; }
  }
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pick the next piece: repeat penalty, temperature, top-k, top-p. Temperature 0 picks the best. */
export function sample(logits: Float32Array, recent: number[], rng: () => number, o: SampleOptions): number {
  const penalty = o.repeatPenalty ?? 1.05;
  if (penalty !== 1) {
    for (const id of new Set(recent.slice(-256))) logits[id] = logits[id] > 0 ? logits[id] / penalty : logits[id] * penalty;
  }
  const temp = o.temperature ?? 0.7;
  if (temp > 0 && altOn("MINP_SAMPLING")) return sampleMinP(logits, temp, o.minP ?? altParam("MINP_SAMPLING", "minP", 0.05), rng);
  if (temp <= 0) {
    let best = 0;
    for (let i = 1; i < logits.length; i++) if (logits[i] > logits[best]) best = i;
    return best;
  }
  const k = Math.max(1, Math.min(o.topK ?? 20, logits.length));
  // top-k by partial selection
  const idx: number[] = [];
  for (let i = 0; i < logits.length; i++) {
    if (idx.length < k) { idx.push(i); if (idx.length === k) idx.sort((a, b) => logits[b] - logits[a]); continue; }
    if (logits[i] > logits[idx[k - 1]]) {
      let j = k - 1;
      while (j > 0 && logits[idx[j - 1]] < logits[i]) { idx[j] = idx[j - 1]; j--; }
      idx[j] = i;
    }
  }
  if (idx.length < k) idx.sort((a, b) => logits[b] - logits[a]);
  const max = logits[idx[0]];
  const p = idx.map((i) => Math.exp((logits[i] - max) / temp));
  const total = p.reduce((a, b) => a + b, 0);
  const topP = o.topP ?? 0.8;
  let cum = 0;
  let cut = p.length;
  for (let i = 0; i < p.length; i++) { cum += p[i] / total; if (cum >= topP) { cut = i + 1; break; } }
  const kept = p.slice(0, cut);
  const keptTotal = kept.reduce((a, b) => a + b, 0);
  let r = rng() * keptTotal;
  for (let i = 0; i < kept.length; i++) { r -= kept[i]; if (r <= 0) return idx[i]; }
  return idx[kept.length - 1];
}
