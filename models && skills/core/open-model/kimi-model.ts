/**
 * Kimi Linear (Moonshot AI's KimiLinearForCausalLM) run by this app's own
 * code, from the text weights kimi-convert.ts writes.
 *
 * What a layer does, following Moonshot's published modeling_kimi.py:
 *
 *   x += attention(rmsnorm(x))         KDA on most layers, MLA on full_attn_layers
 *   x += feed-forward(rmsnorm(x))      a dense MLP on layer 0, then islands (experts)
 *
 * KDA (Kimi Delta Attention), per head, with a state S of head_dim x head_dim:
 *   q, k, v  = silu(short causal conv(proj(x)))       kernel 4, one filter per channel
 *   q, k     = l2-normalised; q *= head_dim^-1/2
 *   decay    = -exp(A_log) * softplus(f_b(f_a(x)) + dt_bias)      one per key channel
 *   beta     = sigmoid(b_proj(x))
 *   S        = diag(exp(decay)) S;  S += beta * k (v - S^T k)^T;  o = S^T q
 *   out      = o_proj(rmsnorm(o) * o_norm * sigmoid(g_b(g_a(x))))
 *
 * MLA (no position encoding: "mla_use_nope"):
 *   q = q_proj(x) per head [nope 128 | rope 64];  c = kv_a(x) = [latent 512 | k_rot 64]
 *   k = [kv_b(rmsnorm(latent)) key half | k_rot];  v = kv_b(...) value half
 *   softmax(q.k / sqrt(192)) over earlier pieces, o_proj.
 *   Only the normed latent and k_rot are kept per piece; kv_b is folded into
 *   the query and the output, which gives the same numbers.
 *
 * Islands: the router scores every island with sigmoid(gate . x); the best
 * `num_experts_per_token` by score + e_score_correction_bias answer, weighted
 * by their scores renormalised to 1 and times routed_scaling_factor. A
 * shared expert always answers too.
 *
 * Islands are read from disk when the router picks them and kept in a
 * fixed number of slots, least recently used first out
 * (NEUROCLAW_KIMI_CACHE_MB, default 2048 with more than 12 GB of memory, else 768), so the model runs in a few GB.
 */
import { cpus, freemem, totalmem } from "node:os";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { GROUP, createKernel, type Kernel } from "./kernel.js";
import { loadNativeAddon } from "./native-addon.js";
import { MAX_LOADS, MatmulPool } from "./pool.js";
import { islandRamMB, modelThreads } from "../hardware-flags.js";
import { AttentionPool, attentionThreads, sharedFloats, toShared } from "./attention-pool.js";
import { slotCacheFits, slotParts, slotSize } from "./island-loader.js";
import { matrixShape, readMatrixInto, readVector } from "./text-weights.js";
import { sample, type GenerateResult, type SampleOptions } from "./model.js";
import { RankTable, kimiLinearChatIds } from "./kimi-tokenizer.js";
import type { ChatTurn } from "./chat-format.js";
import { loadMeaningMap, meaningSpaceOn } from "./meanings.js";
import { MAX_BATCH, generateMany, type BatchModel } from "./batch-decode.js";
import { pickGated } from "./command-io.js";
import { PacedRun, SizePacer, islandsFloor } from "./pace.js";
import { kimiNetOn, loadKimiNet, type KimiNet } from "./kimi-net.js";

/** A layer's running state for one sequence: KDA's state and short history, or MLA's latent and rope caches. */
interface KdaState { state: Float32Array; convHist: Float32Array }
interface MlaCache { lat: Float32Array; rot: Float32Array }
/** One AI's own sequence for batched writing (batch-decode.ts). */
export interface KimiSequence { kda: Array<KdaState | null>; mla: Array<MlaCache | null>; cached: number[] }

interface Mat { w: number; s: number; rows: number; cols: number }

export interface KimiLinearConfig {
  name: string;
  dim: number;
  layers: number;
  vocab: number;
  eps: number;
  ffnDim: number;
  firstDense: number;
  experts: number;
  expertsUsed: number;
  expertFfn: number;
  sharedExperts: number;
  routedScale: number;
  renormalize: boolean;
  kdaLayers: Set<number>;
  kdaHeads: number;
  kdaHeadDim: number;
  convSize: number;
  heads: number;
  qkNope: number;
  qkRope: number;
  vHead: number;
  kvLora: number;
  /** Rotary position angle base for the qk_rope part (DeepSeek V3 / Moonlight); null = no position encoding (Kimi Linear). */
  ropeTheta: number | null;
  /** Prefix of the feed-forward tensors: "block_sparse_moe" (Kimi Linear) or "mlp" (DeepSeek V3 / Moonlight). */
  moeName: string;
  /**
   * Kimi Linear's router adds the choice bias to its scores in place
   * (`scores_for_choice += bias` on a view of `scores`), so the islands'
   * weights include the bias too. DeepSeek V3 / Moonlight add it to a copy.
   */
  biasInWeight: boolean;
  eosIds: number[];
}

export function readKimiLinearConfig(dir: string): KimiLinearConfig {
  const raw = JSON.parse(readFileSync(path.join(dir, "config.json"), "utf8")) as Record<string, any>;
  const c = raw.text_config ?? raw;
  const linear = c.model_type === "kimi_linear" || (c.architectures ?? []).includes("KimiLinearForCausalLM");
  const deepseek = c.model_type === "deepseek_v3" || (c.architectures ?? []).includes("DeepseekV3ForCausalLM");
  if (!linear && !deepseek) throw new Error(`${dir} is not a Kimi Linear or Moonlight (DeepSeek V3) model`);
  if (deepseek && (c.n_group ?? 1) !== 1) throw new Error("routing in expert groups (n_group > 1) is not written yet");
  if (linear && (c.moe_router_activation_func ?? "sigmoid") !== "sigmoid") throw new Error(`router ${c.moe_router_activation_func} is not written yet`);
  if (linear && (c.num_expert_group ?? 1) !== 1) throw new Error("routing in expert groups is not written yet");
  if (c.rope_scaling) throw new Error("rope_scaling is not written yet");
  if (c.q_lora_rank) throw new Error("Kimi Linear with a q_lora_rank is not supported");
  if (c.hidden_act && c.hidden_act !== "silu") throw new Error(`activation ${c.hidden_act} is not written yet (only silu)`);
  const la = c.linear_attn_config ?? {};
  const eos = Array.isArray(c.eos_token_id) ? c.eos_token_id : [c.eos_token_id];
  return {
    name: String(raw._name_or_path || c.model_type || "Kimi Linear"),
    dim: c.hidden_size, layers: c.num_hidden_layers, vocab: c.vocab_size, eps: c.rms_norm_eps ?? 1e-5,
    ffnDim: c.intermediate_size, firstDense: c.first_k_dense_replace ?? 1,
    experts: c.num_experts ?? c.n_routed_experts, expertsUsed: c.num_experts_per_token ?? c.num_experts_per_tok, expertFfn: c.moe_intermediate_size,
    sharedExperts: c.num_shared_experts ?? c.n_shared_experts ?? 0, routedScale: c.routed_scaling_factor ?? 1,
    renormalize: deepseek ? c.norm_topk_prob !== false : c.moe_renormalize !== false,
    kdaLayers: new Set<number>((la.kda_layers ?? []).map((l: number) => l - 1)),
    kdaHeads: la.num_heads ?? 0, kdaHeadDim: la.head_dim ?? 0, convSize: la.short_conv_kernel_size ?? 4,
    heads: c.num_attention_heads, qkNope: c.qk_nope_head_dim, qkRope: c.qk_rope_head_dim, vHead: c.v_head_dim, kvLora: c.kv_lora_rank,
    ropeTheta: linear && c.mla_use_nope !== false ? null : (c.rope_theta ?? 10000),
    moeName: linear ? "block_sparse_moe" : "mlp",
    biasInWeight: linear,
    eosIds: eos.filter((e: unknown) => typeof e === "number"),
  };
}

interface KdaLayer {
  kind: "kda";
  inProj: Mat; // rows: q | k | v | f_a | g_a | b
  fB: Mat; gB: Mat; o: Mat;
  conv: Float32Array; // [3P][convSize]
  aLog: Float32Array; dtBias: Float32Array; oNorm: Float32Array;
  state: Float32Array; // [H][K][V]
  convHist: Float32Array; // [convSize-1][3P]
}

interface MlaLayer {
  kind: "mla";
  inProj: Mat; // rows: q (H*(nope+rope)) | kv_a (lora + rope)
  kvANorm: Float32Array;
  kvB: Float32Array; // [H*(nope+v)][lora] floats
  o: Mat;
  lat: Float32Array; // cached normed latents [pos][lora]
  rot: Float32Array; // cached k_rot [pos][rope]
}

interface Layer {
  attn: KdaLayer | MlaLayer;
  inNorm: Float32Array; postNorm: Float32Array;
  dense: { gateUp: Mat; down: Mat } | null;
  router: Float32Array | null; routerBias: Float32Array | null;
  shared: { gateUp: Mat; down: Mat } | null;
}

const PREFILL_CHUNK = 32;
/**
 * Pieces of a chat read together. An island is brought in once per layer for all of them, so a long message costs
 * about one pass over the islands it uses, not one pass for every 32 pieces.
 */
const READ_CHUNK = 256;

/** Kept states after a chat's instructions (saveOpening), and how many. NEUROCLAW_KIMI_OPENINGS=off reads them again every time. */
const OPENINGS_KEPT = 4;
const openingsOn = (): boolean => !/^(0|off|false|no)$/i.test((process.env.NEUROCLAW_KIMI_OPENINGS ?? "").trim());

/** Thrown out of a pass over the layers when the reply was told to stop; generate() turns it into a stopped reply. */
class ReplyStopped extends Error { constructor() { super("the reply was stopped"); } }

/** A place in the model's memory that holds one island at a time. */
interface Slot { gateUp: Mat; down: Mat; key: string; used: number }

/** A router's answer for some rows: gate neurons (one per island), and for each row the open islands in pick order with their weights. */
interface Routed { gates: Float32Array[]; order: number[][]; weights: number[][] }


const evictLru = (): boolean => /^lru$/i.test((process.env.NEUROCLAW_ISLAND_EVICT ?? "").trim());

/** Free memory the RAM tier always leaves the machine (bytes). */
const RAM_FLOOR = 1.5e9;

export class KimiLinearModel implements BatchModel<KimiSequence> {
  readonly config: KimiLinearConfig;
  readonly pieces: RankTable;
  readonly kernelKind: string;
  readonly threads: number;
  readonly maxContext: number;
  private readonly dir: string;
  private readonly kernel: Kernel;
  private readonly pool: MatmulPool;
  /** MLA attention's own threads (attention-pool.ts): the heads of every piece, spread over the cores. */
  readonly attention: AttentionPool;
  private readonly I8: Int8Array;
  private readonly F: Float32Array;
  private readonly layers: Layer[] = [];
  private readonly embed: Mat;
  private readonly output: Mat;
  private readonly outNorm: Float32Array;
  private readonly xq: number; private readonly xs: number; private readonly y: number;
  /** The fused swiglu's quantized output (native/fused.rs), read by the down matmul. */
  private readonly aq: number; private readonly as: number;
  private readonly slots: Slot[] = [];
  /** Which slot holds an island, by "layer.island". */
  private readonly slotOf = new Map<string, Slot>();
  private clock = 0;
  private ropeFreq: Float32Array | null = null;
  private cached: number[] = [];
  /** Final state of the last piece run with logits (the loop skill reads it). */
  private lastHidden: Float32Array | null = null;
  /**
   * Kimi's built-in memory (kimi-memory.ts, flag NEUROCLAW_KIMI_SNAPSHOT):
   * the model's own state after it read a short memory text, kept as a
   * snapshot. Every chat starts from that state instead of from blank, so
   * Kimi remembers without the memory being in the chat it is given.
   */
  private memory: { ids: number[]; kda: Array<{ state: Float32Array; convHist: Float32Array } | null>; mla: Array<{ lat: Float32Array; rot: Float32Array } | null> } | null = null;
  /** Islands read from disk and slot hits since loading. */
  readonly islandStats = { loads: 0, hits: 0, fromRam: 0, fromCache: 0 };
  /** Where the time went since loading, ms (prompt-latency.mjs reads it): islands from disk, islands from the RAM tier, matmuls. */
  private readonly prof = { islandDiskMs: 0, islandRamMs: 0, islandCacheMs: 0, matmulMs: 0, matmuls: 0 };
  profile(): { islandTextMs: number; islandRamMs: number; islandCacheMs: number; matmulMs: number; matmuls: number; slots: number; ramTierMB: number } {
    let ram = 0;
    for (const v of this.ram.values()) ram += v.length;
    return { islandTextMs: Math.round(this.prof.islandDiskMs), islandRamMs: Math.round(this.prof.islandRamMs), islandCacheMs: Math.round(this.prof.islandCacheMs), matmulMs: Math.round(this.prof.matmulMs), matmuls: this.prof.matmuls, slots: this.slots.length, ramTierMB: Math.round(ram / 2 ** 20) };
  }
  /**
   * Each island (expert) is a skill: it can be switched off, and then the
   * router picks among the islands still on (Zach, Dec 12: "each MoE is a
   * skill"). Switched-off islands are listed in islands/OFF.txt, one "layer.island" a line.
   */
  private readonly islandsOff = new Set<string>();
  /** Islands answering each piece while the Neurons dial shrinks the AI (pace.ts); null = as trained. */
  private islandsNow: number | null = null;
  private sizePacer: SizePacer | null = null;
  /** The pacer for this model (null when it has no routed islands to leave out). */
  pacer(): SizePacer | null {
    const k = this.config.expertsUsed;
    if (!(this.config.experts > 0 && k > 1)) return null;
    return (this.sizePacer ??= new SizePacer(k, islandsFloor(k)));
  }
  /** How many times each island was picked since loading, by "layer.island". */
  readonly islandUses = new Map<string, number>();
  /** Meaning space (flag NEUROCLAW_MEANING_SPACE, off by default): piece -> its meaning unit's head. */
  private meaningMap: Map<number, number> | null = null;
  /**
   * Islands already read once, kept as their exact bytes in ordinary memory
   * (outside the 4 GiB WebAssembly memory), so a slot miss is a copy, not a
   * file read and parse. Same numbers either way; only speed and memory use
   * change. Used when the disk has no room for the slot cache; size then: what
   * the machine has free at start less this model's own memory and 3 GB, at
   * most 12 GB. NEUROCLAW_KIMI_RAM_MB, or ram= in NEUROCLAW_HARDWARE, sets a size (0 turns it off).
   */
  private readonly ram = new Map<string, Uint8Array>();
  private ramLeft = 0;
  netSkills: Array<{ enabled: boolean; side?: "in" | "out"; apply(x: Float32Array): void }> = [];
  /**
   * The network the reply runs through (kimi-net.ts, <model>/net/net.txt): every piece walks its
   * connections in order. null with NEUROCLAW_KIMI_NET=off, and then the fixed program below runs.
   */
  net: KimiNet | null = null;
  /** Where the network came from ("built", "from net.txt", or why net.txt was not used). */
  netNote = "off";

  constructor(dir: string, opts: { threads?: number; maxContext?: number; forceJs?: boolean; cacheMB?: number } = {}) {
    this.dir = dir;
    const c = (this.config = readKimiLinearConfig(dir));
    this.pieces = RankTable.fromFolder(dir);
    const offFile = path.join(dir, "islands", "OFF.txt");
    if (existsSync(offFile)) for (const line of readFileSync(offFile, "utf8").split("\n")) if (/^\d+\.\d+$/.test(line.trim())) this.islandsOff.add(line.trim());
    if (meaningSpaceOn()) this.meaningMap = loadMeaningMap(dir);
    for (const m of ["<|im_end|>", "[EOS]"]) { const id = this.pieces.idOf(m); if (id >= 0 && !c.eosIds.includes(id)) c.eosIds.push(id); }
    if (c.ropeTheta !== null) {
      const half = c.qkRope / 2;
      this.ropeFreq = new Float32Array(half);
      for (let i = 0; i < half; i++) this.ropeFreq[i] = 1 / c.ropeTheta ** ((2 * i) / c.qkRope);
    }
    this.maxContext = opts.maxContext ?? 4096;
    const P = c.kdaHeads * c.kdaHeadDim, hk = c.kdaHeadDim;
    const qHead = c.qkNope + c.qkRope;

    let top = 0;
    const take = (bytes: number) => { const at = top; top += Math.ceil(bytes / 64) * 64; return at; };
    const mat = (rows: number, cols: number): Mat => ({ rows, cols, w: take(rows * cols), s: take((rows * cols / GROUP) * 4) });
    type Plan = { attn: { kind: "kda"; inProj: Mat; fB: Mat; gB: Mat; o: Mat } | { kind: "mla"; inProj: Mat; o: Mat }; dense: Layer["dense"]; shared: Layer["shared"] };
    const plan: Plan[] = [];
    for (let l = 0; l < c.layers; l++) {
      const attn = c.kdaLayers.has(l)
        ? { kind: "kda" as const, inProj: mat(3 * P + 2 * hk + c.kdaHeads, c.dim), fB: mat(P, hk), gB: mat(P, hk), o: mat(c.dim, P) }
        : { kind: "mla" as const, inProj: mat(c.heads * qHead + c.kvLora + c.qkRope, c.dim), o: mat(c.dim, c.heads * c.vHead) };
      const moe = l >= c.firstDense && c.experts > 0;
      const sf = c.expertFfn * c.sharedExperts;
      plan.push({
        attn,
        dense: moe ? null : { gateUp: mat(2 * c.ffnDim, c.dim), down: mat(c.dim, c.ffnDim) },
        shared: moe && sf > 0 ? { gateUp: mat(2 * sf, c.dim), down: mat(c.dim, sf) } : null,
      });
    }
    const [vocabRows] = matrixShape(dir, "embed_tokens.weight");
    this.embed = mat(vocabRows, c.dim);
    this.output = mat(...matrixShape(dir, "lm_head.weight"));
    const maxCols = Math.max(c.dim, P, c.heads * c.vHead, c.ffnDim, c.expertFfn * Math.max(1, c.sharedExperts), hk);
    const maxRows = Math.max(3 * P + 2 * hk + c.kdaHeads, c.heads * qHead + c.kvLora + c.qkRope, 2 * c.ffnDim, 2 * c.expertFfn * Math.max(1, c.sharedExperts), c.dim, P);
    const slotBytes = 2 * c.expertFfn * c.dim * 1.125 + c.dim * c.expertFfn * 1.125;
    const want = Math.floor(((opts.cacheMB ?? (Number(process.env.NEUROCLAW_KIMI_CACHE_MB) || (totalmem() > 12e9 ? 2048 : 768))) * 2 ** 20) / slotBytes);
    // One WebAssembly memory holds at most 4 GiB: the slots get what the rest leaves.
    const room = Math.floor((4 * 2 ** 30 - 64 * 2 ** 20 - top - READ_CHUNK * (maxRows * 4 + maxCols * 3) - MAX_BATCH * this.output.rows * 4) / slotBytes);
    const nslots = Math.max(c.expertsUsed + 1, Math.min(want, room));
    for (let i = 0; i < nslots; i++) this.slots.push({ gateUp: mat(2 * c.expertFfn, c.dim), down: mat(c.dim, c.expertFfn), key: "", used: 0 });
    this.xq = take(READ_CHUNK * maxCols);
    this.xs = take(READ_CHUNK * (maxCols / GROUP) * 4);
    // room for MAX_BATCH rows of scores: several AIs writing at once (batch-decode.ts) share the output matrix too
    this.y = take(Math.max(READ_CHUNK * maxRows, MAX_BATCH * this.output.rows) * 4);
    this.aq = take(READ_CHUNK * maxCols);
    this.as = take(READ_CHUNK * (maxCols / GROUP) * 4);
    // With a slot.bin for every island (island-loader.ts) the tier is not needed: the system keeps recently read files
    // in free memory by itself and hands that memory back when it runs short, and then the SSD is read. The tier's
    // memory was this process's own, so a full machine swapped it out and in again instead.
    // Without room for those files the RAM tier gets what is free once this model's own memory (top: weights, slots and buffers, allocated just
    // below) is taken, less 3 GB for everything else. Counting free memory before that allocation gave the tier the
    // model's own 3-4 GB twice, and a 16 GB machine ran out of memory part way through the first replies.
    const ramMB = islandRamMB() ?? (slotCacheFits(dir, c.layers, c.experts, slotSize(c.expertFfn, c.dim)) ? 0 : Math.min(12288, Math.max(0, (freemem() - top - 3e9) / 2 ** 20)));
    this.ramLeft = Number.isFinite(ramMB) ? Math.max(0, ramMB) * 2 ** 20 : 0;

    const threads = Math.max(1, Math.min(opts.threads ?? modelThreads() ?? Math.min(8, cpus().length || 1), 16));
    const shared = threads > 1 && typeof SharedArrayBuffer !== "undefined";
    this.kernel = createKernel(top, { forceJs: opts.forceJs, shared });
    this.kernelKind = this.kernel.kind;
    this.I8 = new Int8Array(this.kernel.memory.buffer);
    this.F = new Float32Array(this.kernel.memory.buffer);
    this.pool = new MatmulPool(this.kernel.memory, shared && this.kernel.kind !== "javascript", threads, this.kernel.kind, { dir, ffn: c.expertFfn, cols: c.dim });
    this.threads = this.pool.threads;
    this.attention = new AttentionPool(c.kdaLayers.size < c.layers ? attentionThreads(this.threads) : 1);

    const into = (m: Mat, name: string, rowOffset = 0) => {
      const [rows, cols] = matrixShape(dir, name);
      if (cols !== m.cols) throw new Error(`${name}: ${cols} columns, expected ${m.cols}`);
      readMatrixInto(dir, name, new Int8Array(this.kernel.memory.buffer, m.w + rowOffset * cols, rows * cols), new Float32Array(this.kernel.memory.buffer, m.s + (rowOffset * cols / GROUP) * 4, (rows * cols) / GROUP));
      return rows;
    };
    const vec = (name: string) => readVector(dir, name);
    /** A small matrix as plain floats (kv_b, the router). */
    const floats = (name: string): Float32Array => {
      const [rows, cols] = matrixShape(dir, name);
      const q = new Int8Array(rows * cols), s = new Float32Array((rows * cols) / GROUP);
      readMatrixInto(dir, name, q, s);
      const out = new Float32Array(rows * cols);
      for (let i = 0; i < out.length; i++) out[i] = q[i] * s[i >> 5];
      return out;
    };
    for (let l = 0; l < c.layers; l++) {
      const p = plan[l], b = `blk.${l}.`;
      let attn: Layer["attn"];
      if (p.attn.kind === "kda") {
        const a = p.attn;
        let r = 0;
        for (const n of ["q_proj", "k_proj", "v_proj", "f_a_proj", "g_a_proj", "b_proj"]) r += into(a.inProj, `${b}self_attn.${n}.weight`, r);
        into(a.fB, `${b}self_attn.f_b_proj.weight`);
        into(a.gB, `${b}self_attn.g_b_proj.weight`);
        into(a.o, `${b}self_attn.o_proj.weight`);
        const conv = new Float32Array(3 * P * c.convSize);
        ["q_conv1d", "k_conv1d", "v_conv1d"].forEach((n, i) => conv.set(vec(`${b}self_attn.${n}.weight`), i * P * c.convSize));
        attn = {
          kind: "kda", inProj: a.inProj, fB: a.fB, gB: a.gB, o: a.o, conv,
          aLog: vec(`${b}self_attn.A_log`), dtBias: vec(`${b}self_attn.dt_bias`), oNorm: vec(`${b}self_attn.o_norm.weight`),
          state: new Float32Array(c.kdaHeads * hk * hk), convHist: new Float32Array((c.convSize - 1) * 3 * P),
        };
      } else {
        const a = p.attn;
        const r = into(a.inProj, `${b}self_attn.q_proj.weight`, 0);
        into(a.inProj, `${b}self_attn.kv_a_proj_with_mqa.weight`, r);
        into(a.o, `${b}self_attn.o_proj.weight`);
        attn = { kind: "mla", inProj: a.inProj, o: a.o, kvANorm: vec(`${b}self_attn.kv_a_layernorm.weight`), kvB: toShared(floats(`${b}self_attn.kv_b_proj.weight`)), lat: new Float32Array(0), rot: new Float32Array(0) };
      }
      let dense: Layer["dense"] = null, shared: Layer["shared"] = null, router: Float32Array | null = null, routerBias: Float32Array | null = null;
      if (p.dense) {
        dense = p.dense;
        const r = into(dense.gateUp, `${b}mlp.gate_proj.weight`, 0);
        into(dense.gateUp, `${b}mlp.up_proj.weight`, r);
        into(dense.down, `${b}mlp.down_proj.weight`);
      } else {
        const moe = `${b}${c.moeName}`;
        router = floats(`${moe}.gate.weight`);
        routerBias = vec(`${moe}.gate.e_score_correction_bias`);
        if (p.shared) {
          shared = p.shared;
          const r = into(shared.gateUp, `${moe}.shared_experts.gate_proj.weight`, 0);
          into(shared.gateUp, `${moe}.shared_experts.up_proj.weight`, r);
          into(shared.down, `${moe}.shared_experts.down_proj.weight`);
        }
      }
      this.layers.push({ attn, inNorm: vec(`${b}input_layernorm.weight`), postNorm: vec(`${b}post_attention_layernorm.weight`), dense, router, routerBias, shared });
    }
    into(this.embed, "embed_tokens.weight");
    into(this.output, "lm_head.weight");
    this.outNorm = vec("norm.weight");
    if (kimiNetOn()) {
      const r = loadKimiNet(dir, { dim: c.dim, layers: c.layers, vocab: this.output.rows, experts: c.experts, expertsUsed: c.expertsUsed, firstDense: c.firstDense, kdaLayers: c.kdaLayers, sharedExperts: c.sharedExperts });
      this.net = r.net;
      this.netNote = r.note;
    }
  }

  close(): void { this.pool.close(); this.attention.close(); }
  get memoryBytes(): number { return this.kernel.memory.buffer.byteLength; }

  /** A conversation in Kimi Linear's turn format, ready for the reply. */
  chatIds(turns: ChatTurn[], bytes = false): number[] {
    return kimiLinearChatIds(this.pieces, turns, bytes);
  }

  /** How many pieces of conversation are held now (changes when anything else is read). */
  get heldPieces(): number { return this.cached.length; }
  /** How many pieces of `prompt` would have to be read: all but the beginning that is held already. */
  toRead(prompt: number[]): number {
    const from = this.memory?.ids.length ?? 0;
    let same = 0;
    while (same < prompt.length && this.cached[from + same] === prompt[same]) same++;
    return prompt.length - same;
  }

  /**
   * A short look ahead: what the person says next, read on from the conversation as it is held right after a reply.
   * Null when there is no room.
   */
  lookAhead(o: SampleOptions = {}): GenerateResult | null {
    const mark = (m: string) => this.pieces.idOf(m);
    return this.readOn([mark("<|im_end|>"), mark("<|im_user|>"), ...(o.gated?.only ? this.pieces.encodeBytes("user") : this.pieces.encode("user")), mark("<|im_middle|>")], o);
  }

  /**
   * Reads `next` on from the conversation as it is held and writes what follows, so it costs only its own few pieces.
   * Null when nothing is held or there is no room. The conversation is put back as it was afterwards:
   * KDA layers keep one running state, and without this the next message would find a state that has heard more than
   * was said, and the whole chat would be read again. (MLA layers keep a row per piece; rows past the end are not used.)
   */
  readOn(next: number[], o: SampleOptions = {}): GenerateResult | null {
    const cached = this.cached.slice();
    if (!cached.length || next.some((id) => id < 0) || cached.length + next.length + 4 + (o.maxTokens ?? 512) > this.maxContext) return null;
    const kda = this.layers.map((L) => (L.attn.kind === "kda" ? { state: L.attn.state.slice(), convHist: L.attn.convHist.slice() } : null));
    try { return this.generate([...cached.slice(this.memory?.ids.length ?? 0), ...next], o); }
    finally {
      this.cached = cached;
      this.layers.forEach((L, i) => { if (L.attn.kind === "kda") { L.attn.state.set(kda[i]!.state); L.attn.convHist.set(kda[i]!.convHist); } });
    }
  }

  // ---- small pieces ------------------------------------------------------

  private rmsnorm(out: Float32Array, x: Float32Array, w: Float32Array | null, xo = 0, oo = 0, n = w ? w.length : x.length): void {
    let ss = 0;
    for (let i = 0; i < n; i++) ss += x[xo + i] * x[xo + i];
    const inv = 1 / Math.sqrt(ss / n + this.config.eps);
    for (let i = 0; i < n; i++) out[oo + i] = x[xo + i] * inv * (w ? w[i] : 1);
  }

  private quantizeRow(v: Float32Array, t: number, cols: number, vo = 0): void {
    const I8 = this.I8, F = this.F;
    const qo = this.xq + t * cols;
    const so = (this.xs / 4) + t * (cols / GROUP);
    for (let g = 0; g < cols; g += GROUP) {
      let max = 0;
      for (let k = 0; k < GROUP; k++) { const a = Math.abs(v[vo + g + k]); if (a > max) max = a; }
      const s = max / 127;
      F[so + g / GROUP] = s;
      const inv = s > 0 ? 1 / s : 0;
      for (let k = 0; k < GROUP; k++) I8[qo + g + k] = Math.round(v[vo + g + k] * inv);
    }
  }

  private mm(m: Mat, ntok: number): void {
    const t = performance.now();
    this.pool.matmul(m.w, m.s, this.xq, this.xs, this.y, m.rows, m.cols, ntok);
    this.prof.matmulMs += performance.now() - t;
    this.prof.matmuls++;
  }

  /** Rows of the last matmul, one Float32Array per piece. */
  private outRows(m: Mat, ntok: number): Float32Array[] {
    const y0 = this.y / 4;
    return Array.from({ length: ntok }, (_, t) => this.F.slice(y0 + t * m.rows, y0 + (t + 1) * m.rows));
  }

  private swiglu(gateUp: Mat, down: Mat, inputs: Float32Array[]): Float32Array[] {
    const ffn = down.cols;
    inputs.forEach((v, t) => this.quantizeRow(v, t, v.length));
    if (this.pool.fused) {
      // One pass in Rust (native/fused.rs): gate and up rows, silu(gate)*up and its 8-bit form, with nothing written
      // back to JavaScript in between; then the down matmul reads that 8-bit form directly. Same numbers as below.
      const t0 = performance.now();
      this.pool.swiglu(gateUp.w, gateUp.s, this.xq, this.xs, ffn, gateUp.cols, inputs.length, this.aq, this.as);
      this.pool.matmul(down.w, down.s, this.aq, this.as, this.y, down.rows, down.cols, inputs.length);
      this.prof.matmulMs += performance.now() - t0;
      this.prof.matmuls += 2;
      return this.outRows(down, inputs.length);
    }
    this.mm(gateUp, inputs.length);
    const gu = this.outRows(gateUp, inputs.length);
    const act = new Float32Array(ffn);
    gu.forEach((r, t) => {
      for (let i = 0; i < ffn; i++) { const g = r[i]; act[i] = (g / (1 + Math.exp(-g))) * r[ffn + i]; }
      this.quantizeRow(act, t, ffn);
    });
    this.mm(down, inputs.length);
    return this.outRows(down, inputs.length);
  }

  /**
   * The slot to give up for a new island. Least recently used was the rule, but a piece walks the layers in order
   * and needs about layers x islands-per-piece islands (Moonlight: 26 x 6 = 156); with fewer slots than that (768 MB
   * holds 79), the island a piece used at layer l was always pushed out before the next piece came back to layer l,
   * so after the prompt nearly every island was read from disk again for every piece. Now the island the router has
   * picked least often so far goes first (ties: least recently used), so the islands it keeps coming back to stay.
   * NEUROCLAW_ISLAND_EVICT=lru brings back the old rule. Which islands sit in memory never changes the numbers.
   */
  private victim(keep: ReadonlySet<Slot>): Slot {
    let best: Slot | null = null, bestUses = Infinity;
    const lru = evictLru();
    for (const sl of this.slots) {
      if (keep.has(sl)) continue; // an island of the group being got ready now
      if (sl.key === "") return sl;
      const u = lru ? 0 : this.islandUses.get(sl.key) ?? 0;
      if (!best || u < bestUses || (u === bestUses && sl.used < best.used)) { best = sl; bestUses = u; }
    }
    if (!best) throw new Error("more islands asked for at once than there are slots");
    return best;
  }

  /**
   * Slots holding islands `es` of layer `l` (at most one per slot there is), in the same order. The ones not in a
   * slot yet are read together, every thread taking one at a time (pool.ts loadIslands).
   */
  private islandsReady(l: number, es: number[]): Slot[] {
    const keep = new Set<Slot>();
    const found = es.map((e) => { const s = this.slotOf.get(`${l}.${e}`); if (s) { keep.add(s); s.used = ++this.clock; this.islandStats.hits++; } return s ?? null; });
    const missing: Array<{ layer: number; island: number; at: { gw: number; gs: number; dw: number; ds: number }; slot: Slot; key: string }> = [];
    const ffn = this.config.expertFfn, cols = this.config.dim, buf = this.kernel.memory.buffer;
    es.forEach((e, i) => {
      if (found[i]) return;
      const key = `${l}.${e}`, slot = this.victim(keep);
      if (slot.key) this.slotOf.delete(slot.key);
      slot.key = ""; // its bytes are being replaced: nobody may find the old island here if a read fails
      slot.used = ++this.clock;
      keep.add(slot);
      found[i] = slot;
      this.islandStats.loads++;
      const at = { gw: slot.gateUp.w, gs: slot.gateUp.s, dw: slot.down.w, ds: slot.down.s };
      const kept = this.ram.get(key);
      if (kept) {
        const t = performance.now();
        let o = 0;
        for (const p of slotParts(buf, at, ffn, cols)) { p.set(kept.subarray(o, o + p.length)); o += p.length; }
        this.islandStats.fromRam++;
        this.prof.islandRamMs += performance.now() - t;
        slot.key = key;
        this.slotOf.set(key, slot);
      } else missing.push({ layer: l, island: e, at, slot, key });
    });
    if (missing.length) {
      const t = performance.now();
      const got = this.pool.loadIslands(missing);
      this.islandStats.fromCache += got.cache;
      const ms = performance.now() - t;
      this.prof.islandCacheMs += ms * got.cache / missing.length;
      this.prof.islandDiskMs += ms * got.text / missing.length;
      for (const m of missing) {
        m.slot.key = m.key;
        this.slotOf.set(m.key, m.slot);
        // Kept in the RAM tier however it was read. The tier stops growing when the machine runs short, whatever it
        // was given at the start: other programs taking memory later used to end in an out-of-memory kill.
        const size = slotSize(ffn, cols);
        if (size <= this.ramLeft && freemem() < RAM_FLOOR + size) this.ramLeft = 0;
        if (size > this.ramLeft) continue;
        const copy = new Uint8Array(size);
        let o = 0;
        for (const p of slotParts(buf, m.at, ffn, cols)) { copy.set(p, o); o += p.length; }
        this.ram.set(m.key, copy);
        this.ramLeft -= size;
      }
    }
    return found as Slot[];
  }

  private ensureMla(L: MlaCache, upTo: number): void {
    const c = this.config;
    if (L.lat.length >= upTo * c.kvLora) return;
    const size = Math.min(this.maxContext, Math.max(upTo, 256, (L.lat.length / c.kvLora) * 2));
    const lat = sharedFloats(size * c.kvLora); lat.set(L.lat);
    const rot = sharedFloats(size * c.qkRope); rot.set(L.rot);
    L.lat = lat; L.rot = rot;
  }

  private rotate(v: Float32Array, at: number, pos: number): void {
    const f = this.ropeFreq!;
    for (let i = 0; i < f.length; i++) {
      const a = pos * f[i], cs = Math.cos(a), sn = Math.sin(a);
      const x = v[at + 2 * i], y = v[at + 2 * i + 1];
      v[at + 2 * i] = x * cs - y * sn;
      v[at + 2 * i + 1] = y * cs + x * sn;
    }
  }

  private resetState(): void {
    for (const L of this.layers) if (L.attn.kind === "kda") { L.attn.state.fill(0); L.attn.convHist.fill(0); }
  }

  // ---- attention ---------------------------------------------------------

  private kda(L: KdaLayer, xs: Float32Array[], st: KdaState[] = xs.map(() => L)): Float32Array[] {
    const c = this.config, H = c.kdaHeads, K = c.kdaHeadDim, P = H * K, n = xs.length, cs = c.convSize;
    xs.forEach((x, t) => this.quantizeRow(x, t, c.dim));
    this.mm(L.inProj, n);
    const rows = this.outRows(L.inProj, n);
    // f_b(f_a(x)) and g_b(g_a(x))
    rows.forEach((r, t) => this.quantizeRow(r, t, K, 3 * P));
    this.mm(L.fB, n);
    const fRows = this.outRows(L.fB, n);
    rows.forEach((r, t) => this.quantizeRow(r, t, K, 3 * P + K));
    this.mm(L.gB, n);
    const gRows = this.outRows(L.gB, n);
    const outs: Float32Array[] = [];
    const qkv = new Float32Array(3 * P);
    const scale = 1 / Math.sqrt(K);
    for (let t = 0; t < n; t++) {
      const r = rows[t];
      // short causal convolution with silu, over the last cs inputs
      const hist = st[t].convHist;
      for (let ch = 0; ch < 3 * P; ch++) {
        const w = ch * cs;
        let s = L.conv[w + cs - 1] * r[ch];
        for (let j = 0; j < cs - 1; j++) s += L.conv[w + j] * hist[j * 3 * P + ch];
        qkv[ch] = s / (1 + Math.exp(-s));
      }
      hist.copyWithin(0, 3 * P);
      hist.set(r.subarray(0, 3 * P), (cs - 2) * 3 * P);
      const o = new Float32Array(P);
      for (let h = 0; h < H; h++) {
        const qo = h * K, ko = P + h * K, vo = 2 * P + h * K;
        let qn = 0, kn = 0;
        for (let i = 0; i < K; i++) { qn += qkv[qo + i] ** 2; kn += qkv[ko + i] ** 2; }
        const qi = scale / Math.sqrt(qn + 1e-6), ki = 1 / Math.sqrt(kn + 1e-6);
        const A = Math.exp(L.aLog[h]);
        const beta = 1 / (1 + Math.exp(-r[3 * P + 2 * K + h]));
        const S = st[t].state, so = h * K * K;
        // decay each key row of the state
        for (let i = 0; i < K; i++) {
          const z = fRows[t][h * K + i] + L.dtBias[h * K + i];
          const softplus = z > 20 ? z : Math.log1p(Math.exp(z));
          const d = Math.exp(-A * softplus);
          const row = so + i * K;
          for (let j = 0; j < K; j++) S[row + j] *= d;
        }
        // delta rule: S += beta * k (v - S^T k)^T
        const u = new Float32Array(K);
        for (let j = 0; j < K; j++) u[j] = qkv[vo + j];
        for (let i = 0; i < K; i++) {
          const kv = qkv[ko + i] * ki;
          if (kv === 0) continue;
          const row = so + i * K;
          for (let j = 0; j < K; j++) u[j] -= S[row + j] * kv;
        }
        for (let i = 0; i < K; i++) {
          const kv = qkv[ko + i] * ki * beta;
          const row = so + i * K;
          for (let j = 0; j < K; j++) S[row + j] += kv * u[j];
        }
        // o = S^T q, then gated norm
        for (let i = 0; i < K; i++) {
          const qv = qkv[qo + i] * qi;
          if (qv === 0) continue;
          const row = so + i * K;
          for (let j = 0; j < K; j++) o[qo + j] += S[row + j] * qv;
        }
        this.rmsnorm(o, o, L.oNorm, qo, qo, K);
        for (let j = 0; j < K; j++) { const g = gRows[t][h * K + j]; o[qo + j] *= 1 / (1 + Math.exp(-g)); }
      }
      outs.push(o);
    }
    outs.forEach((o, t) => this.quantizeRow(o, t, P));
    this.mm(L.o, n);
    return this.outRows(L.o, n);
  }

  private mla(L: MlaLayer, xs: Float32Array[], start: number, rowPos?: number[], caches?: MlaCache[]): Float32Array[] {
    const c = this.config, H = c.heads, nope = c.qkNope, rope = c.qkRope, vh = c.vHead, lora = c.kvLora, n = xs.length;
    const qHead = nope + rope, qDim = H * qHead;
    if (caches) caches.forEach((m, t) => this.ensureMla(m, rowPos![t] + 1));
    else this.ensureMla(L, start + n);
    xs.forEach((x, t) => this.quantizeRow(x, t, c.dim));
    this.mm(L.inProj, n);
    const rows = this.outRows(L.inProj, n);
    const scale = 1 / Math.sqrt(qHead);
    // First every piece's own latent and rope key go into its cache (they depend only on its own inProj output), then
    // the heads, which only read positions up to their own piece: the same numbers as doing piece by piece, but now
    // all (piece, head) pairs can be worked out at once, on every core (attention-pool.ts).
    const pos = new Int32Array(n), lats: Float32Array[] = [], rots: Float32Array[] = [];
    for (let t = 0; t < n; t++) {
      const r = rows[t];
      pos[t] = rowPos ? rowPos[t] : start + t;
      const M: MlaCache = caches ? caches[t] : L;
      // the helpers read the caches in place, so they live in shared memory (a restored memory snapshot does not yet)
      M.lat = toShared(M.lat); M.rot = toShared(M.rot);
      this.rmsnorm(M.lat, r, L.kvANorm, qDim, pos[t] * lora, lora);
      if (this.ropeFreq) {
        // Rotate each pair (2i, 2i+1) of the rope part by pos * freq[i]: the same
        // dot products as Moonshot's de-interleave then rotate_half.
        this.rotate(r, qDim + lora, pos[t]);
        for (let h = 0; h < H; h++) this.rotate(r, h * qHead + nope, pos[t]);
      }
      M.rot.set(r.subarray(qDim + lora, qDim + lora + rope), pos[t] * rope);
      lats.push(M.lat); rots.push(M.rot);
    }
    const outs = this.attention.mla({ H, nope, rope, vh, lora, kvB: L.kvB, pos, lat: lats, rot: rots, scale }, rows);
    outs.forEach((o, t) => this.quantizeRow(o, t, H * vh));
    this.mm(L.o, n);
    return this.outRows(L.o, n);
  }

  // ---- feed-forward --------------------------------------------------------

  private islands(l: number, L: Layer, normed: Float32Array[]): Float32Array[] {
    return this.runIslands(l, L, normed, this.route(l, L, normed));
  }

  /** The router: for each row, the open islands in the order they were picked and their gate weights (one per island). */
  private route(l: number, L: Layer, normed: Float32Array[]): Routed {
    const c = this.config, n = normed.length, E = c.experts;
    const gates: Float32Array[] = [], orders: number[][] = [], weights: number[][] = [];
    for (let t = 0; t < n; t++) {
      const x = normed[t];
      const score = new Float32Array(E);
      for (let e = 0; e < E; e++) {
        let s = 0;
        const row = e * c.dim;
        for (let i = 0; i < c.dim; i++) s += L.router![row + i] * x[i];
        score[e] = 1 / (1 + Math.exp(-s));
      }
      const order = Array.from({ length: E }, (_, e) => e).filter((e) => !this.islandsOff.has(`${l}.${e}`)).sort((a, b) => (score[b] + L.routerBias![b]) - (score[a] + L.routerBias![a])).slice(0, this.islandsNow ?? c.expertsUsed);
      const weight = (e: number) => (c.biasInWeight ? score[e] + L.routerBias![e] : score[e]);
      let sum = 0;
      for (const e of order) sum += weight(e);
      const gate = new Float32Array(E);
      const w64: number[] = [];
      for (const e of order) {
        const k = `${l}.${e}`;
        this.islandUses.set(k, (this.islandUses.get(k) ?? 0) + 1);
        const w = (c.renormalize && c.expertsUsed > 1 ? weight(e) / (sum + 1e-20) : weight(e)) * c.routedScale;
        gate[e] = w;
        w64.push(w);
      }
      gates.push(gate);
      orders.push(order);
      weights.push(w64);
    }
    return { gates, order: orders, weights };
  }

  /** The open islands of layer l answer, each weighted by its gate; then the shared island. */
  private runIslands(l: number, L: Layer, normed: Float32Array[], routed: Routed): Float32Array[] {
    const c = this.config;
    const out = normed.map(() => new Float32Array(c.dim));
    const picks = new Map<number, Array<[number, number]>>(); // island -> [piece, weight]
    // the router's own (double) weights, so the sums match the fixed program bit for bit
    routed.order.forEach((order, t) => order.forEach((e, i) => {
      if (!picks.has(e)) picks.set(e, []);
      picks.get(e)!.push([t, routed.weights[t][i]]);
    }));
    const todo = [...picks];
    // Groups of up to half the slots: each group is read from the disk at once, then its islands answer in order.
    const atOnce = Math.max(1, Math.min(MAX_LOADS, this.slots.length >> 1));
    let ready: Slot[] = [];
    for (let i = 0; i < todo.length; i++) {
      // asked before every island (a time limit may end the reply while it reads a long message): at most one island late
      this.checkStop();
      if (i % atOnce === 0) ready = this.islandsReady(l, todo.slice(i, i + atOnce).map(([e]) => e));
      const isl = ready[i % atOnce], who = todo[i][1];
      const res = this.swiglu(isl.gateUp, isl.down, who.map(([t]) => normed[t]));
      who.forEach(([t, w], i) => { const o = out[t], r = res[i]; for (let j = 0; j < c.dim; j++) o[j] += w * r[j]; });
    }
    if (L.shared) {
      const res = this.swiglu(L.shared.gateUp, L.shared.down, normed);
      res.forEach((r, t) => { const o = out[t]; for (let j = 0; j < c.dim; j++) o[j] += r[j]; });
    }
    return out;
  }

  // ---- the whole model -------------------------------------------------------

  private embedRow(id: number, out: Float32Array): void {
    const cols = this.config.dim, ng = cols / GROUP;
    const w = this.embed.w + id * cols, s = (this.embed.s / 4) + id * ng;
    for (let i = 0; i < cols; i++) out[i] = this.I8[w + i] * this.F[s + ((i / GROUP) | 0)];
  }

  private capture: Float32Array[] | null = null;
  /** How many layers Kimi has. */
  get layerCount(): number { return this.layers.length; }
  /** Layers a captured read goes through (hiddenStatesAfter's upTo); every layer otherwise. */
  private layerLimit = Infinity;

  /** Run pieces `ids` at positions start.. and return the scores for the next piece (or null). */
  private forward(ids: Array<number | Float32Array>, start: number, wantLogits: boolean): Float32Array | null {
    const r = this.forwardRows(ids, start, wantLogits ? [ids.length - 1] : [], null);
    return r.length ? r[0].logits : null;
  }

  /**
   * The layers for `ids` at positions start.. of the model's own sequence, or,
   * with `batch`, one piece from each of several sequences (batched writing,
   * batch-decode.ts): each matrix is read once for every row. Scores and
   * final state for each row in `logitRows`.
   */
  private forwardRows(ids: Array<number | Float32Array>, start: number, logitRows: number[], batch: KimiSequence[] | null): Array<{ logits: Float32Array; hidden: Float32Array }> {
    if (this.net) return this.forwardNet(this.net, ids, start, logitRows, batch);
    const c = this.config;
    const rowPos = batch ? batch.map((s) => s.cached.length) : undefined;
    // A piece id is looked up in the word table; a vector (from the zip-loop translator) goes in as it is.
    const mm = this.meaningMap;
    const xs = ids.map((id) => { if (typeof id !== "number") return Float32Array.from(id); const x = new Float32Array(c.dim); this.embedRow(mm?.get(id) ?? id, x); return x; });
    // net skills on the input side (the zip translator's "in" half): added to the rows before the first layer
    for (const skill of this.netSkills) if (skill.enabled && skill.side === "in") for (const x of xs) skill.apply(x);
    const upTo = Math.min(this.layers.length, this.layerLimit);
    for (let l = 0; l < upTo; l++) {
      const L = this.layers[l];
      const normed = xs.map((x) => { const v = new Float32Array(c.dim); this.rmsnorm(v, x, L.inNorm); return v; });
      const a = L.attn.kind === "kda"
        ? this.kda(L.attn, normed, batch ? batch.map((s) => s.kda[l]!) : undefined)
        : this.mla(L.attn, normed, start, rowPos, batch ? batch.map((s) => s.mla[l]!) : undefined);
      xs.forEach((x, t) => { const r = a[t]; for (let i = 0; i < c.dim; i++) x[i] += r[i]; });
      const normed2 = xs.map((x) => { const v = new Float32Array(c.dim); this.rmsnorm(v, x, L.postNorm); return v; });
      const f = L.dense ? this.swiglu(L.dense.gateUp, L.dense.down, normed2) : this.islands(l, L, normed2);
      xs.forEach((x, t) => { const r = f[t]; for (let i = 0; i < c.dim; i++) x[i] += r[i]; });
    }
    if (upTo < this.layers.length) { if (this.capture) for (const x of xs) this.capture.push(x.slice()); return []; }
    for (const skill of this.netSkills) if (skill.enabled && skill.side !== "in") for (const x of xs) skill.apply(x);
    if (this.capture) for (const x of xs) this.capture.push(x.slice());
    if (logitRows.length === 0) return [];
    if (logitRows.length === 1) this.lastHidden = xs[logitRows[0]];
    const v = new Float32Array(c.dim);
    logitRows.forEach((t, k) => { this.rmsnorm(v, xs[t], this.outNorm); this.quantizeRow(v, k, c.dim); });
    this.mm(this.output, logitRows.length);
    const y0 = this.y / 4, V = this.output.rows;
    return logitRows.map((t, k) => ({ logits: this.F.slice(y0 + k * V, y0 + (k + 1) * V), hidden: xs[t] }));
  }

  /**
   * The same as the fixed program above, but run as a network (kimi-net.ts): each line of the network is one
   * connection between groups of neurons, done in order. Its rows are the pieces being read (or, with `batch`,
   * one piece from each of several AIs).
   */
  private forwardNet(net: KimiNet, ids: Array<number | Float32Array>, start: number, logitRows: number[], batch: KimiSequence[] | null): Array<{ logits: Float32Array; hidden: Float32Array }> {
    const c = this.config;
    const rowPos = batch ? batch.map((s) => s.cached.length) : undefined;
    const upTo = Math.min(this.layers.length, this.layerLimit);
    const stopAt = upTo < this.layers.length ? `stream.${upTo}` : null;
    const groups = new Map<string, Float32Array[]>();
    const routed = new Map<string, Routed>();
    const need = (name: string): Float32Array[] => { const v = groups.get(name); if (!v) throw new Error(`network: ${name} has not been made yet`); return v; };
    let hiddenGroup: string | null = null;
    let logits: Float32Array[] | null = null;
    for (const line of net.lines) {
      const a = line.args, l = a.layer !== undefined ? Number(a.layer) : -1;
      const L = l >= 0 ? this.layers[l] : null;
      let rows: Float32Array[] | null = null;
      switch (line.op) {
        case "embed": {
          // A piece id is looked up in the word table; a vector (from the zip-loop translator) goes in as it is.
          const mm = this.meaningMap;
          rows = ids.map((id) => { if (typeof id !== "number") return Float32Array.from(id); const x = new Float32Array(c.dim); this.embedRow(mm?.get(id) ?? id, x); return x; });
          break;
        }
        case "skills": {
          rows = need(line.from[0]).map((x) => x.slice());
          const side = a.side === "in" ? "in" : "out";
          for (const skill of this.netSkills) if (skill.enabled && (side === "in" ? skill.side === "in" : skill.side !== "in")) for (const x of rows) skill.apply(x);
          break;
        }
        case "norm": {
          const w = a.which === "in" ? L!.inNorm : a.which === "post" ? L!.postNorm : this.outNorm;
          if (a.which === "out") hiddenGroup = line.from[0];
          rows = need(line.from[0]).map((x) => { const v = new Float32Array(c.dim); this.rmsnorm(v, x, w); return v; });
          break;
        }
        case "attention": {
          const x = need(line.from[0]);
          rows = L!.attn.kind === "kda"
            ? this.kda(L!.attn, x, batch ? batch.map((s) => s.kda[l]!) : undefined)
            : this.mla(L!.attn, x, start, rowPos, batch ? batch.map((s) => s.mla[l]!) : undefined);
          break;
        }
        case "add": {
          const first = need(line.from[0]);
          rows = first.map((x) => x.slice());
          for (const f of line.from.slice(1)) need(f).forEach((r, t) => { const x = rows![t]; for (let i = 0; i < c.dim; i++) x[i] += r[i]; });
          break;
        }
        case "dense": {
          if (!L!.dense) throw new Error(`network: layer ${l} has no dense block`);
          rows = this.swiglu(L!.dense.gateUp, L!.dense.down, need(line.from[0]));
          break;
        }
        case "route": {
          if (!L!.router) throw new Error(`network: layer ${l} has no islands`);
          const r = this.route(l, L!, need(line.from[0]));
          routed.set(line.to, r);
          rows = r.gates;
          break;
        }
        case "islands": {
          const r = routed.get(line.from[1]);
          if (!r) throw new Error(`network: ${line.from[1]} is not a router's gate`);
          rows = this.runIslands(l, L!, need(line.from[0]), r);
          break;
        }
        case "read": {
          if (logitRows.length === 0) break;
          const fin = need(line.from[0]);
          logitRows.forEach((t, k) => this.quantizeRow(fin[t], k, c.dim));
          this.mm(this.output, logitRows.length);
          const y0 = this.y / 4, V = this.output.rows;
          logits = logitRows.map((_, k) => this.F.slice(y0 + k * V, y0 + (k + 1) * V));
          break;
        }
        case "choose": break; // done by generate(), from the scores (chooseNext)
      }
      if (rows) groups.set(line.to, rows);
      if (stopAt && line.to === stopAt) { if (this.capture) for (const x of rows!) this.capture.push(x.slice()); return []; }
    }
    if (stopAt) { if (this.capture) for (const x of need(hiddenGroup ?? stopAt)) this.capture.push(x.slice()); return []; }
    const hidden = need(hiddenGroup ?? `stream.${this.layers.length}`);
    if (this.capture) for (const x of hidden) this.capture.push(x.slice());
    if (logitRows.length === 0) return [];
    if (!logits) throw new Error("network: no read line ran, so there are no word scores");
    if (logitRows.length === 1) this.lastHidden = hidden[logitRows[0]];
    const got = logits as Float32Array[];
    return logitRows.map((t, k) => ({ logits: got[k], hidden: hidden[t] }));
  }

  /** The network's choose connection: the next word from the scores (its temperature=/top_p=/top_k= win over the chat's). */
  private chooseNext(logits: Float32Array, out: number[], rng: () => number, o: SampleOptions): number {
    const line = this.net?.lines.find((x) => x.op === "choose");
    if (!line) return sample(logits, out, rng, o);
    const num = (k: string) => (line.args[k] !== undefined && Number.isFinite(Number(line.args[k])) ? Number(line.args[k]) : undefined);
    const over: Record<string, number> = {};
    for (const [k, key] of [["temperature", "temperature"], ["top_p", "topP"], ["top_k", "topK"]] as const) { const v = num(k); if (v !== undefined) over[key] = v; }
    return sample(logits, out, rng, Object.keys(over).length ? { ...o, ...over } : o);
  }

  /** Says when to give up on the reply being made (generate sets it; the model's thread sets it for a net skill being made); looked at between groups of islands, so reading a long message can be stopped too. */
  stopAsked: (() => boolean) | null = null;
  private checkStop(): void {
    if (this.stopAsked?.()) throw new ReplyStopped();
  }

  private prefill(prompt: number[]): { logits: Float32Array; reused: number } {
    // KDA keeps a running state, so there a changed history means starting again
    // (from the memory snapshot, when there is one); the same history plus
    // more pieces carries on.
    const base = this.memory?.ids ?? [];
    const ids = base.length ? [...base, ...prompt] : prompt;
    let same = 0;
    while (same < this.cached.length && same < ids.length - 1 && this.cached[same] === ids[same]) same++;
    // MLA layers keep one row per piece, so a model of only those (Moonlight) keeps the pieces that still match, and
    // only what differs is read again: agents splitting one chat share the start of their conversations.
    const rowsOnly = this.layers.every((L) => L.attn.kind === "mla");
    if ((same < this.cached.length && !rowsOnly) || same < base.length) { this.restoreMemory(); same = base.length; }
    // The kept state after the instructions is used only when it reaches further than what already matches.
    const open = this.openingLength(ids);
    if (open > same && (this.restoreOpening(ids.slice(0, open), null) || (this.islandsNow !== null && this.restoreOpening(ids.slice(0, open), this.islandsNow)))) same = open;
    this.cached = ids.slice(0, same);
    let logits: Float32Array | null = null;
    for (let i = same; i < ids.length;) {
      let end = Math.min(ids.length, i + READ_CHUNK);
      if (open && i < open && end > open) end = open; // stop at the end of the instructions, to keep that state
      const chunk = ids.slice(i, end);
      logits = this.forward(chunk, i, end >= ids.length);
      this.cached.push(...chunk);
      i = end;
      if (i === open) this.saveOpening(ids.slice(0, open), this.islandsNow);
    }
    return { logits: logits!, reused: same - base.length };
  }

  /**
   * How many pieces the conversation's opening is: the instructions (the system turn) and the marks that begin the next
   * turn, up to its first word: the same for every chat until the instructions change. 0 when there are none, or nothing
   * comes after them.
   */
  private openingLength(ids: number[]): number {
    if (!openingsOn()) return 0;
    const start = this.memory?.ids.length ?? 0;
    if (ids[start] !== this.pieces.idOf("<|im_system|>")) return 0;
    const end = ids.indexOf(this.pieces.idOf("<|im_end|>"), start);
    if (end <= start || end + 1 >= ids.length) return 0;
    const words = ids.indexOf(this.pieces.idOf("<|im_middle|>"), end) + 1;
    return words > 0 && words < ids.length ? words : end + 1;
  }

  /**
   * What the state after an opening depends on besides its pieces: a kept state made under other settings is never
   * used. `islands`: the islands a time limit left on when it was read (pace.ts), null for the whole AI. A reply
   * starts from the whole AI's reading when there is one (also a shrunk reply), else from one read at its own size.
   */
  private openingKey(ids: number[], islands: number | null = null): string {
    const skills = this.netSkills.filter((s) => s.enabled && s.side === "in").map((s) => JSON.stringify((s as { info?: unknown }).info ?? "in"));
    const h = createHash("sha256");
    h.update(JSON.stringify([this.config.name, this.config.layers, this.config.dim, [...this.islandsOff].sort(), skills, this.net?.lines ?? "fixed", this.meaningMap ? "meanings" : "", ...(islands === null ? [] : [islands]), ids]));
    return h.digest("hex").slice(0, 32);
  }

  /** The parts of the running state, layer by layer, that an opening of n pieces fills. */
  private openingParts(n: number): Float32Array[] {
    const c = this.config;
    return this.layers.flatMap((L) => {
      const a = L.attn;
      if (a.kind === "kda") return [a.state, a.convHist];
      this.ensureMla(a, n);
      return [a.lat.subarray(0, n * c.kvLora), a.rot.subarray(0, n * c.qkRope)];
    });
  }

  /**
   * Kimi's state after reading the instructions is kept in <model>/openings/, so a short message such as "hi" costs
   * its own few pieces and not the whole instructions again, also after a restart. The numbers are the exact ones
   * reading them again would give. The newest OPENINGS_KEPT stay.
   */
  private saveOpening(ids: number[], islands: number | null = null): void {
    const dir = path.join(this.dir, "openings"), file = path.join(dir, `${this.openingKey(ids, islands)}.bin`), tmp = `${file}.${process.pid}.tmp`;
    try {
      const parts = this.openingParts(ids.length).map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength));
      mkdirSync(dir, { recursive: true });
      writeFileSync(tmp, Buffer.concat(parts));
      renameSync(tmp, file);
      const kept = readdirSync(dir).filter((f) => f.endsWith(".bin")).map((f) => ({ f, t: statSync(path.join(dir, f)).mtimeMs })).sort((x, y) => y.t - x.t);
      for (const old of kept.slice(OPENINGS_KEPT)) rmSync(path.join(dir, old.f), { force: true });
    } catch {
      try { rmSync(tmp, { force: true }); } catch { /* only a shortcut: a full or read-only disk means reading them again */ }
    }
  }

  private restoreOpening(ids: number[], islands: number | null = null): boolean {
    const file = path.join(this.dir, "openings", `${this.openingKey(ids, islands)}.bin`);
    try {
      if (!existsSync(file)) return false;
      const b = readFileSync(file), parts = this.openingParts(ids.length);
      if (b.length !== parts.reduce((a, p) => a + p.byteLength, 0)) return false;
      let at = 0;
      for (const p of parts) { new Uint8Array(p.buffer, p.byteOffset, p.byteLength).set(b.subarray(at, at + p.byteLength)); at += p.byteLength; }
      const now = new Date();
      utimesSync(file, now, now); // used just now: the last to be thrown away
      return true;
    } catch { return false; }
  }

  /** Back to the memory snapshot (or to blank when there is none). */
  private restoreMemory(): void {
    const m = this.memory;
    if (!m) { this.resetCache(); return; }
    this.layers.forEach((L, i) => {
      const a = L.attn;
      if (a.kind === "kda") { a.state.set(m.kda[i]!.state); a.convHist.set(m.kda[i]!.convHist); }
      else { this.ensureMla(a, m.ids.length); a.lat.set(m.mla[i]!.lat); a.rot.set(m.mla[i]!.rot); }
    });
    this.cached = m.ids.slice();
  }

  /** Pieces Kimi's memory snapshot was made from ([] when it has none). */
  get memoryIds(): number[] { return this.memory?.ids.slice() ?? []; }

  /**
   * Reads `ids` from blank and keeps the state it ends in as Kimi's memory.
   * After this every chat, generate and prefill starts from that state;
   * score and logitsAfter still start from blank. [] forgets.
   */
  setMemory(ids: number[]): void {
    this.memory = null;
    this.resetCache();
    if (!ids.length) return;
    if (ids.length >= this.maxContext / 2) throw new Error(`memory of ${ids.length} pieces is too long for a ${this.maxContext}-piece context`);
    const c = this.config;
    for (let i = 0; i < ids.length; i += PREFILL_CHUNK) this.forward(ids.slice(i, i + PREFILL_CHUNK), i, false);
    const n = ids.length;
    this.memory = {
      ids: ids.slice(),
      kda: this.layers.map((L) => (L.attn.kind === "kda" ? { state: L.attn.state.slice(), convHist: L.attn.convHist.slice() } : null)),
      mla: this.layers.map((L) => (L.attn.kind === "mla" ? { lat: L.attn.lat.slice(0, n * c.kvLora), rot: L.attn.rot.slice(0, n * c.qkRope) } : null)),
    };
    this.cached = ids.slice();
  }

  /**
   * The memory snapshot as text: the pieces, then each layer's state as
   * base64 of its exact float32 numbers (so a reload is bit-identical).
   */
  memorySnapshotText(): string | null {
    const m = this.memory;
    if (!m) return null;
    const b64 = (f: Float32Array) => Buffer.from(f.buffer, f.byteOffset, f.byteLength).toString("base64");
    const lines = [
      "# Kimi memory snapshot: Kimi's own state after reading memory.txt (exact float32, base64).",
      `model ${this.config.name} layers ${this.layers.length} kvLora ${this.config.kvLora} rope ${this.config.qkRope}`,
      `islands-off ${[...this.islandsOff].sort().join(",") || "-"}`,
      `ids ${m.ids.join(" ")}`,
    ];
    this.layers.forEach((_, i) => {
      const k = m.kda[i], a = m.mla[i];
      if (k) lines.push(`layer ${i} kda state ${b64(k.state)}`, `layer ${i} kda conv ${b64(k.convHist)}`);
      if (a) lines.push(`layer ${i} mla lat ${b64(a.lat)}`, `layer ${i} mla rot ${b64(a.rot)}`);
    });
    return lines.join("\n") + "\n";
  }

  /** Loads a snapshot from memorySnapshotText. False (memory unchanged) when it was made by another model or other islands. */
  loadMemorySnapshot(text: string): boolean {
    const lines = text.split("\n");
    const head = `model ${this.config.name} layers ${this.layers.length} kvLora ${this.config.kvLora} rope ${this.config.qkRope}`;
    if (lines[1] !== head || lines[2] !== `islands-off ${[...this.islandsOff].sort().join(",") || "-"}` || !lines[3]?.startsWith("ids ")) return false;
    const ids = lines[3].slice(4).trim().split(" ").filter(Boolean).map(Number);
    const c = this.config, n = ids.length;
    const f32 = (s: string) => { const b = Buffer.from(s, "base64"); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
    const kda: Array<{ state: Float32Array; convHist: Float32Array } | null> = this.layers.map(() => null);
    const mla: Array<{ lat: Float32Array; rot: Float32Array } | null> = this.layers.map(() => null);
    for (const line of lines.slice(4)) {
      const m = /^layer (\d+) (kda|mla) (state|conv|lat|rot) (\S*)$/.exec(line);
      if (!m) continue;
      const i = Number(m[1]), v = f32(m[4]);
      if (m[2] === "kda") (kda[i] ??= { state: new Float32Array(0), convHist: new Float32Array(0) })[m[3] === "state" ? "state" : "convHist"] = v;
      else (mla[i] ??= { lat: new Float32Array(0), rot: new Float32Array(0) })[m[3] as "lat" | "rot"] = v;
    }
    const ok = n > 0 && this.layers.every((L, i) => L.attn.kind === "kda"
      ? kda[i]?.state.length === L.attn.state.length && kda[i]?.convHist.length === L.attn.convHist.length
      : mla[i]?.lat.length === n * c.kvLora && mla[i]?.rot.length === n * c.qkRope);
    if (!ok) return false;
    this.memory = { ids, kda, mla };
    this.resetCache();
    return true;
  }

  resetCache(): void { this.cached = []; this.resetState(); }

  // ---- for the zip-loop translator (zip-translator.ts) -------------------------

  /** Kimi's own input vector for piece `id` (its word-table row). */
  inputRow(id: number): Float32Array {
    const x = new Float32Array(this.config.dim);
    this.embedRow(id, x);
    return x;
  }

  /** Kimi's own output row for piece `id` (the direction its last layer points to for that piece). */
  outputRow(id: number): Float32Array {
    const cols = this.config.dim, ng = cols / GROUP, out = new Float32Array(cols);
    const w = this.output.w + id * cols, s = (this.output.s / 4) + id * ng;
    for (let i = 0; i < cols; i++) out[i] = this.I8[w + i] * this.F[s + ((i / GROUP) | 0)];
    return out;
  }

  /** Number of word-table rows (pieces and markers). */
  get pieceCount(): number { return this.output.rows; }

  /** The final state after Kimi's last norm, as the output head sees it. */
  finalNormed(h: Float32Array): Float32Array {
    const v = new Float32Array(this.config.dim);
    this.rmsnorm(v, h, this.outNorm);
    return v;
  }

  /**
   * Run input vectors at positions start.. carrying on from what ran before
   * (call resetCache() to start a new text) and return each one's final state.
   */
  stepVectors(vectors: Float32Array[], start: number): Float32Array[] {
    const before = this.capture;
    this.capture = [];
    try {
      for (let i = 0; i < vectors.length; i += PREFILL_CHUNK) this.forward(vectors.slice(i, i + PREFILL_CHUNK), start + i, false);
      return this.capture;
    } finally {
      this.capture = before;
    }
  }

  /** A weight matrix as plain floats, rows x cols (the way back through Kimi, kimi-backprop.ts, reads these). */
  private floatMat(m: Mat): Float32Array {
    const out = new Float32Array(m.rows * m.cols), ng = m.cols / GROUP, I8 = this.I8, F = this.F, s0 = m.s / 4;
    for (let r = 0; r < m.rows; r++) {
      const w = m.w + r * m.cols, s = s0 + r * ng, o = r * m.cols;
      for (let i = 0; i < m.cols; i++) out[o + i] = I8[w + i] * F[s + ((i / GROUP) | 0)];
    }
    return out;
  }
  /**
   * Layer l's weights as plain floats, for the way back through Kimi (kimi-backprop.ts): teaching only, never used to
   * answer. Only MLA layers (Moonlight); islands come one at a time from floatIsland.
   */
  floatLayer(l: number): { inNorm: Float32Array; postNorm: Float32Array; inProj: Float32Array; kvANorm: Float32Array; kvB: Float32Array; o: Float32Array;
    dense: { gateUp: Float32Array; down: Float32Array } | null; router: Float32Array | null; routerBias: Float32Array | null; shared: { gateUp: Float32Array; down: Float32Array } | null; ropeFreq: Float32Array | null } {
    const L = this.layers[l];
    if (L.attn.kind !== "mla") throw new Error("the way back is written for MLA layers only");
    return {
      inNorm: L.inNorm, postNorm: L.postNorm, inProj: this.floatMat(L.attn.inProj), kvANorm: L.attn.kvANorm, kvB: L.attn.kvB, o: this.floatMat(L.attn.o),
      dense: L.dense ? { gateUp: this.floatMat(L.dense.gateUp), down: this.floatMat(L.dense.down) } : null,
      router: L.router, routerBias: L.routerBias,
      shared: L.shared ? { gateUp: this.floatMat(L.shared.gateUp), down: this.floatMat(L.shared.down) } : null,
      ropeFreq: this.ropeFreq,
    };
  }
  /** Island e of layer l as plain floats (gate and up rows, then down), read in from the disk or memory tier if needed. */
  floatIsland(l: number, e: number): { gateUp: Float32Array; down: Float32Array } {
    const s = this.islandsReady(l, [e])[0];
    return { gateUp: this.floatMat(s.gateUp), down: this.floatMat(s.down) };
  }

  /**
   * For teaching and measuring the byte nets (byte-nets.ts): read `inputs` (piece ids or vectors) from blank and give,
   * for every position, its final state and the scores for what comes next. Eight rows a pass, the batch the output
   * layer has room for.
   */
  readEvery(inputs: Array<number | Float32Array>, each: (t: number, hidden: Float32Array, logits: Float32Array) => void): void {
    this.resetCache();
    try {
      for (let i = 0; i < inputs.length; i += 8) {
        const chunk = inputs.slice(i, i + 8);
        this.forwardRows(chunk, i, chunk.map((_, k) => k), null).forEach((r, k) => each(i + k, r.hidden, r.logits));
      }
    } finally { this.resetCache(); }
  }

  /** Kimi's state after a fixed opening (the chat format's start), kept so the next text with the same opening reads only its own pieces. */
  private opening: { ids: number[]; upTo: number; kda: Array<{ state: Float32Array; convHist: Float32Array } | null>; mla: Array<{ lat: Float32Array; rot: Float32Array } | null> } | null = null;

  /**
   * The final states of `rest`, read after `opening`, without reading the opening again when it is the same as last
   * time (feature-skills.ts reads every request after the same chat opening). Nearly the same numbers as hiddenStates
   * on the whole text (measured on Moonlight: 3% relative difference, cosine 0.9999, from reading in other chunks).
   * upTo: stop after that many layers and give the state there (the islands of the later layers are not read).
   */
  hiddenStatesAfter(opening: number[], rest: number[], upTo = Infinity): Float32Array[] {
    const c = this.config;
    const same = this.opening && this.opening.upTo === upTo && this.opening.ids.length === opening.length && this.opening.ids.every((v, i) => v === opening[i]);
    this.resetCache();
    this.layerLimit = upTo;
    try {
      if (!same) {
        for (let i = 0; i < opening.length; i += PREFILL_CHUNK) this.forward(opening.slice(i, i + PREFILL_CHUNK), i, false);
        const n = opening.length;
        this.opening = {
          ids: opening.slice(), upTo,
          kda: this.layers.map((L) => (L.attn.kind === "kda" ? { state: L.attn.state.slice(), convHist: L.attn.convHist.slice() } : null)),
          mla: this.layers.map((L) => (L.attn.kind === "mla" ? { lat: L.attn.lat.slice(0, n * c.kvLora), rot: L.attn.rot.slice(0, n * c.qkRope) } : null)),
        };
      } else {
        const o = this.opening!;
        this.layers.forEach((L, i) => {
          const a = L.attn;
          if (a.kind === "kda") { a.state.set(o.kda[i]!.state); a.convHist.set(o.kda[i]!.convHist); }
          else { this.ensureMla(a, o.ids.length + rest.length); a.lat.set(o.mla[i]!.lat); a.rot.set(o.mla[i]!.rot); }
        });
      }
      this.capture = [];
      for (let i = 0; i < rest.length; i += PREFILL_CHUNK) this.forward(rest.slice(i, i + PREFILL_CHUNK), opening.length + i, false);
      return this.capture;
    } finally {
      this.capture = null;
      this.layerLimit = Infinity;
      this.resetCache();
    }
  }

  /** The final state (after every layer and net skill) of each piece. */
  hiddenStates(ids: number[]): Float32Array[] {
    this.resetCache();
    this.capture = [];
    try {
      for (let i = 0; i < ids.length; i += PREFILL_CHUNK) this.forward(ids.slice(i, i + PREFILL_CHUNK), i, false);
      return this.capture;
    } finally {
      this.capture = null;
      this.resetCache();
    }
  }

  /**
   * The state after reading a whole chat prompt, as the skills that decide something about it see it. The pieces stay
   * read: writing the reply to the same prompt carries on from them. Null when `shouldStop` ended it.
   */
  stateAfter(prompt: number[], shouldStop?: () => boolean): Float32Array | null {
    const outer = this.stopAsked;
    this.stopAsked = shouldStop ?? outer;
    try {
      this.prefill(prompt);
      return this.lastHidden!.slice();
    } catch (err) {
      if (!(err instanceof ReplyStopped)) throw err;
      this.resetCache();
      return null;
    } finally { this.stopAsked = outer; }
  }

  /** Loss of `target` after final state `h`, and its gradient with respect to h (net skills train through this). */
  headLoss(h: Float32Array, target: number, wantGrad = true): { loss: number; dh: Float32Array | null } {
    return this.headLosses([h], [target], wantGrad)[0];
  }

  /** headLosses' working space, kept between calls: five megabytes a call would otherwise pile up faster than they are cleared. */
  private wordErrors: Float32Array | null = null;

  /** headLoss for many states: the same numbers, much quicker, because the word scores' matrix is read once for several of them. */
  headLosses(hs: Float32Array[], targets: number[], wantGrad = true): Array<{ loss: number; dh: Float32Array | null }> {
    if (hs.length > MAX_BATCH) return [...this.headLosses(hs.slice(0, MAX_BATCH), targets, wantGrad), ...this.headLosses(hs.slice(MAX_BATCH), targets.slice(MAX_BATCH), wantGrad)];
    const c = this.config, dim = c.dim, n = hs.length, ng = dim / GROUP;
    const normed = new Float32Array(dim);
    hs.forEach((h, t) => { this.rmsnorm(normed, h, this.outNorm); this.quantizeRow(normed, t, dim); });
    this.mm(this.output, n);
    const F = this.F, I8 = this.I8, V = this.output.rows;
    const losses: number[] = [], g = wantGrad ? (this.wordErrors ??= new Float32Array(MAX_BATCH * V)).subarray(0, n * V) : new Float32Array(0), dns = new Float32Array(wantGrad ? n * dim : 0);
    for (let t = 0; t < n; t++) {
      const y0 = this.y / 4 + t * V;
      let max = -Infinity;
      for (let i = 0; i < V; i++) if (F[y0 + i] > max) max = F[y0 + i];
      let sum = 0;
      for (let i = 0; i < V; i++) sum += Math.exp(F[y0 + i] - max);
      losses.push(-(F[y0 + targets[t]] - max - Math.log(sum)));
      if (!wantGrad) continue;
      for (let i = 0; i < V; i++) g[t * V + i] = Math.exp(F[y0 + i] - max) / sum;
      g[t * V + targets[t]] -= 1;
    }
    if (!wantGrad) return losses.map((loss) => ({ loss, dh: null }));
    // In Rust where it can run, about ten times as fast: teaching a skill spends most of its time here.
    const addRows = loadNativeAddon()?.addRows;
    if (addRows) addRows(new Uint8Array(I8.buffer), this.output.w, this.output.s, g, dns, n);
    else for (let t = 0; t < n; t++) for (let i = 0; i < V; i++) {
      const gi = g[t * V + i];
      if (Math.abs(gi) < 1e-6) continue;
      const w = this.output.w + i * dim, sOff = (this.output.s / 4) + i * ng;
      for (let q = 0, k = 0; q < ng; q++) {
        const gs = gi * F[sOff + q];
        for (const end = k + GROUP; k < end; k++) dns[t * dim + k] += gs * I8[w + k];
      }
    }
    return hs.map((h, t) => {
      const dn = dns.subarray(t * dim, (t + 1) * dim);
      let ss = 0;
      for (let k = 0; k < dim; k++) ss += h[k] * h[k];
      const r = 1 / Math.sqrt(ss / dim + c.eps);
      let dot = 0;
      for (let k = 0; k < dim; k++) dot += dn[k] * this.outNorm[k] * h[k];
      const dh = new Float32Array(dim), k3 = (r * r * r * dot) / dim;
      for (let k = 0; k < dim; k++) dh[k] = r * this.outNorm[k] * dn[k] - h[k] * k3;
      return { loss: losses[t], dh };
    });
  }

  /** Average negative log-likelihood (nats per piece) of `text`. */
  /** Whether island `e` of layer `l` is on (every island is, until switched off). */
  islandOn(l: number, e: number): boolean { return !this.islandsOff.has(`${l}.${e}`); }

  /** Switch island `e` of layer `l` on or off, here and in islands/OFF.txt. */
  setIsland(l: number, e: number, on: boolean): void {
    if (l < 0 || l >= this.layers.length || e < 0 || e >= this.config.experts) throw new Error(`there is no island ${l}.${e}`);
    if (on) this.islandsOff.delete(`${l}.${e}`); else this.islandsOff.add(`${l}.${e}`);
    mkdirSync(path.join(this.dir, "islands"), { recursive: true });
    writeFileSync(path.join(this.dir, "islands", "OFF.txt"), [...this.islandsOff].sort().join("\n") + (this.islandsOff.size ? "\n" : ""));
    // The memory snapshot was made with the old islands: read it again with the new ones.
    if (this.memory) this.setMemory(this.memory.ids); else this.resetCache();
  }

  /** Islands switched off, as "layer.island". */
  get islandsSwitchedOff(): string[] { return [...this.islandsOff].sort(); }

  score(text: string | number[]): { pieces: number; nll: number } {
    const ids = typeof text === "string" ? this.pieces.encode(text) : text;
    this.resetCache();
    let total = 0;
    for (let i = 0; i + 1 < ids.length; i++) {
      const logits = this.forward([ids[i]], i, true)!;
      let max = -Infinity;
      for (const v of logits) if (v > max) max = v;
      let sum = 0;
      for (const v of logits) sum += Math.exp(v - max);
      total += -(logits[ids[i + 1]] - max - Math.log(sum));
    }
    this.resetCache();
    return { pieces: ids.length, nll: total / Math.max(1, ids.length - 1) };
  }

  /** Scores for the piece after `ids`, run in chunks of `chunk` (tests compare chunk sizes). */
  logitsAfter(ids: number[], chunk = PREFILL_CHUNK): Float32Array {
    this.resetCache();
    let logits: Float32Array | null = null;
    for (let i = 0; i < ids.length; i += chunk) logits = this.forward(ids.slice(i, i + chunk), i, i + chunk >= ids.length);
    this.resetCache();
    return logits!;
  }

  // ---- several AIs at once (batch-decode.ts) ---------------------------------

  get startPieces(): number { return this.memory?.ids.length ?? 0; }

  /** A new sequence, starting from Kimi's memory snapshot when there is one (a copy: the snapshot stays as it is). */
  newSequence(): KimiSequence {
    const m = this.memory;
    return {
      kda: this.layers.map((L, i) => (L.attn.kind === "kda" ? { state: m ? m.kda[i]!.state.slice() : new Float32Array(L.attn.state.length), convHist: m ? m.kda[i]!.convHist.slice() : new Float32Array(L.attn.convHist.length) } : null)),
      mla: this.layers.map((L, i) => (L.attn.kind === "mla" ? { lat: m ? m.mla[i]!.lat.slice() : new Float32Array(0), rot: m ? m.mla[i]!.rot.slice() : new Float32Array(0) } : null)),
      cached: m ? m.ids.slice() : [],
    };
  }

  /** Swap `seq` in as the model's own state (by reference, nothing copied), run `fn`, swap back. */
  private withSequence<T>(seq: KimiSequence, fn: () => T): T {
    const swap = () => {
      this.layers.forEach((L, i) => {
        const a = L.attn;
        if (a.kind === "kda") { const s = seq.kda[i]!; [a.state, s.state] = [s.state, a.state]; [a.convHist, s.convHist] = [s.convHist, a.convHist]; }
        else { const s = seq.mla[i]!; [a.lat, s.lat] = [s.lat, a.lat]; [a.rot, s.rot] = [s.rot, a.rot]; }
      });
      [this.cached, seq.cached] = [seq.cached, this.cached];
    };
    swap();
    try { return fn(); } finally { swap(); }
  }

  /** Do some reading of something else, and have the chat that is held back afterwards, exactly as it was. */
  aside<T>(fn: () => T): T { return this.withSequence(this.newSequence(), fn); }

  prefillSequence(seq: KimiSequence, prompt: number[]): { logits: Float32Array; reused: number } {
    return this.withSequence(seq, () => this.prefill(prompt));
  }

  stepSequences(seqs: KimiSequence[], ids: number[]): Array<{ logits: Float32Array; hidden: Float32Array }> {
    if (seqs.length > MAX_BATCH) throw new Error(`at most ${MAX_BATCH} sequences a step`);
    const rows = this.forwardRows(ids, 0, ids.map((_, t) => t), seqs);
    seqs.forEach((s, t) => s.cached.push(ids[t]));
    return rows;
  }

  /** Several replies at once on the one loaded Kimi (batch-decode.ts); the same pieces as generate() on each alone. */
  generateMany(prompts: number[][], options: SampleOptions[] = []): GenerateResult[] {
    return generateMany(this, prompts, options, (l, r, g, o) => this.chooseNext(l, r, g, o));
  }

  generate(prompt: number[], o: SampleOptions = {}): GenerateResult {
    const maxTokens = o.maxTokens ?? 512;
    const room = this.maxContext - (this.memory?.ids.length ?? 0);
    if (prompt.length + maxTokens > room) prompt = prompt.slice(prompt.length + maxTokens - room);
    let seed = (o.seed ?? (Date.now() & 0x7fffffff)) >>> 0;
    const rng = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), seed | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const pace = new PacedRun(this.pacer(), o.paceMs ?? null, (k) => { this.islandsNow = k; }, { deadlineAt: o.deadlineAt, promptPieces: prompt.length, maxPieces: maxTokens });
    const out: number[] = [];
    let reused = 0, prefillMs = 0;
    const t0 = Date.now();
    const outer = this.stopAsked;
    this.stopAsked = o.shouldStop ?? outer;
    try {
    const read = this.prefill(prompt);
    let logits = read.logits;
    reused = read.reused;
    prefillMs = Date.now() - t0;
    pace.piece();
    let emitted = 0;
    let stoppedBy: GenerateResult["stoppedBy"] = "length";
    const t1 = Date.now();
    const eos = new Set(this.config.eosIds);
    for (let step = 0; step < maxTokens; step++) {
      if (o.shouldStop?.()) { stoppedBy = "stopped"; break; }
      const pick = (p: SampleOptions) => this.chooseNext(logits, out, rng, p);
      const next = o.gated ? pickGated(o.gated, logits, o, eos, (id) => this.pieces.decodeBytes([id]), (id) => this.pieces.isMarker(id), pick) : pick(o);
      if (eos.has(next)) { stoppedBy = "end"; break; }
      out.push(next);
      if (o.onText) {
        const bytes = this.pieces.decodeBytes(out);
        let end = bytes.length;
        while (end > 0 && (bytes[end - 1] & 0xc0) === 0x80) end--;
        if (end > 0 && bytes[end - 1] >= 0xc0) end--;
        if (end > emitted) { o.onText(bytes.toString("utf8", emitted, end)); emitted = end; }
      }
      logits = this.forward([next], this.cached.length, true)!;
      this.cached.push(next);
      pace.piece();
      // The loop skill (loop-skill.ts): a learned net skill reading Kimi's state decides when the reply is done.
      if (o.loop && this.lastHidden && o.loop(this.lastHidden, out.length) === "stop") { stoppedBy = "end"; break; }
    }
    if (stoppedBy === "end") pace.finished();
    return { text: this.pieces.decode(out), promptTokens: prompt.length, reusedTokens: reused, newTokens: out.length, prefillMs, decodeMs: Date.now() - t1, stoppedBy, pace: pace.end() };
    } catch (err) {
      if (!(err instanceof ReplyStopped)) throw err;
      // Stopped part way through the layers: the running state is half of one piece ahead, so the next chat starts clean.
      this.resetCache();
      return { text: this.pieces.decode(out), promptTokens: prompt.length, reusedTokens: reused, newTokens: out.length, prefillMs: prefillMs || Date.now() - t0, decodeMs: prefillMs ? Date.now() - t0 - prefillMs : 0, stoppedBy: "stopped", pace: pace.end() };
    } finally { this.islandsNow = null; this.stopAsked = outer; }
  }
}
