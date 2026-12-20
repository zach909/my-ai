/**
 * rsi-kimi.mjs -- Kimi as the RSI harness's agent, through the Bun zip loop (owner, 2026-12-20: "I want Kimi to work
 * within the infrastructure and go through the Bun loop").
 *
 * What it does in a cycle (scripts/rsi-harness.mjs --agent kimi):
 *   1. The harness hands it the target, the best hyperparameters so far and the last attempts.
 *   2. That is written as a Kimi chat (zip-translator.ts chatBytes) and goes in as BYTES through the zip-loop
 *      translator (openZipKimi: MemoryZipKimi, or the small translator networks with NEUROCLAW_ZIP_TRANSLATOR_NET=on).
 *      Kimi's answer comes back as bytes. Both directions show in the thinking view (kimi-in / kimi-out events,
 *      emitted by zip-translator.ts itself).
 *   3. The proposal is a Bun command (bun-commands.ts, the default runtime): `rsi/kimi_propose`, with the prompt as
 *      its input and Kimi's answer as its output, so it shows in the command log and the thinking view.
 *   4. The answer is read for `epochs=`, `learningRate=`/`lr=` and `tolerance=`. Anything missing or unreadable is
 *      NOT invented: the harness says so and falls back to the ES mutation (self-improve.mjs). Every proposal is
 *      clamped to the mutation's own bounds and still has to pass all three gates.
 *
 * Which Kimi: the real small Kimi (Moonlight 16B-A3B) when it is already on this machine (<data folder>/open-models/
 * moonlight-16b with CONVERTED.txt, or NEUROCLAW_RSI_KIMI_MODEL=<folder>). It is never downloaded from here: the
 * harness stays local-only (get it yourself with `bun scripts/open-model.mjs get`). Without it, a TINY stub Kimi is
 * built locally -- the same random-weight DeepSeek-V3-shaped model test/platform/small-kimi.test.mjs builds, converted
 * by this repo's own converter -- so the wiring runs end to end. The stub's words are noise: it exercises the bytes
 * in/out, the command log and the thinking view, and its proposals will almost always be unreadable (so the cycle
 * falls back to the mutation, and says so). That is reported, not hidden.
 *
 * Local only: no network, no API, no third-party code. Node built-ins and this repo's own modules.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** Seeded random numbers (the same generator the small-kimi test uses). */
function rng(seed) {
  let s = seed >>> 0
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
function bf16Round(f) { const u = new Uint32Array(Float32Array.from(f).buffer); for (let i = 0; i < u.length; i++) u[i] &= 0xffff0000; return new Float32Array(u.buffer) }
function bf16Bytes(f) { const u = new Uint32Array(Float32Array.from(f).buffer), out = new Uint16Array(u.length); for (let i = 0; i < u.length; i++) out[i] = u[i] >>> 16; return new Uint8Array(out.buffer) }
function safetensors(file, tensors) {
  const header = {}
  let at = 0
  for (const t of tensors) { header[t.name] = { dtype: t.dtype, shape: t.shape, data_offsets: [at, at + t.bytes.length] }; at += t.bytes.length }
  const json = Buffer.from(JSON.stringify(header))
  const len = Buffer.alloc(8); len.writeBigUInt64LE(BigInt(json.length))
  writeFileSync(file, Buffer.concat([len, json, ...tensors.map((t) => Buffer.from(t.bytes.buffer, t.bytes.byteOffset, t.bytes.byteLength))]))
}

const STUB_CONFIG = {
  architectures: ['DeepseekV3ForCausalLM'], model_type: 'deepseek_v3',
  hidden_size: 64, num_hidden_layers: 3, vocab_size: 300, rms_norm_eps: 1e-5, intermediate_size: 64,
  first_k_dense_replace: 1, n_routed_experts: 4, num_experts_per_tok: 2, moe_intermediate_size: 32, n_shared_experts: 1,
  routed_scaling_factor: 2.446, norm_topk_prob: true, scoring_func: 'sigmoid', topk_method: 'noaux_tc', n_group: 1, topk_group: 1,
  num_attention_heads: 2, q_lora_rank: null, qk_nope_head_dim: 32, qk_rope_head_dim: 16, v_head_dim: 32, kv_lora_rank: 32,
  rope_theta: 50000, rope_scaling: null, hidden_act: 'silu', tie_word_embeddings: false, eos_token_id: 290, bos_token_id: 291,
}
const STUB_MARKERS = { '<|im_end|>': 290, '[BOS]': 291, '<|im_user|>': 292, '<|im_assistant|>': 293, '<|im_system|>': 294, '<|im_middle|>': 295 }

/** Write the tiny random Kimi the way Moonshot publishes Moonlight (safetensors + index + piece table). */
function publishStub(dir, seed = 7) {
  const C = STUB_CONFIG, r = rng(seed), W = {}
  const m = (name, rows, cols, scale = 0.25) => { W[name] = { shape: [rows, cols], v: bf16Round(Array.from({ length: rows * cols }, () => (r() * 2 - 1) * scale)) } }
  const v = (name, n, base = 1, spread = 0.2) => { W[name] = { shape: [n], v: bf16Round(Array.from({ length: n }, () => base + (r() * 2 - 1) * spread)) } }
  const d = C.hidden_size, H = C.num_attention_heads, qh = C.qk_nope_head_dim + C.qk_rope_head_dim
  m('model.embed_tokens.weight', C.vocab_size, d, 1)
  for (let l = 0; l < C.num_hidden_layers; l++) {
    const b = `model.layers.${l}.`
    v(`${b}input_layernorm.weight`, d); v(`${b}post_attention_layernorm.weight`, d)
    m(`${b}self_attn.q_proj.weight`, H * qh, d)
    m(`${b}self_attn.kv_a_proj_with_mqa.weight`, C.kv_lora_rank + C.qk_rope_head_dim, d)
    v(`${b}self_attn.kv_a_layernorm.weight`, C.kv_lora_rank)
    m(`${b}self_attn.kv_b_proj.weight`, H * (C.qk_nope_head_dim + C.v_head_dim), C.kv_lora_rank)
    m(`${b}self_attn.o_proj.weight`, d, H * C.v_head_dim)
    if (l < C.first_k_dense_replace) {
      m(`${b}mlp.gate_proj.weight`, C.intermediate_size, d); m(`${b}mlp.up_proj.weight`, C.intermediate_size, d); m(`${b}mlp.down_proj.weight`, d, C.intermediate_size)
    } else {
      m(`${b}mlp.gate.weight`, C.n_routed_experts, d, 0.5)
      v(`${b}mlp.gate.e_score_correction_bias`, C.n_routed_experts, 0, 0.1)
      for (let e = 0; e < C.n_routed_experts; e++) {
        const x = `${b}mlp.experts.${e}.`
        m(`${x}gate_proj.weight`, C.moe_intermediate_size, d); m(`${x}up_proj.weight`, C.moe_intermediate_size, d); m(`${x}down_proj.weight`, d, C.moe_intermediate_size)
      }
      const s = `${b}mlp.shared_experts.`, sf = C.moe_intermediate_size * C.n_shared_experts
      m(`${s}gate_proj.weight`, sf, d); m(`${s}up_proj.weight`, sf, d); m(`${s}down_proj.weight`, d, sf)
    }
  }
  v('model.norm.weight', d)
  m('lm_head.weight', C.vocab_size, d, 0.5)
  mkdirSync(dir, { recursive: true })
  const names = Object.keys(W), half = Math.ceil(names.length / 2)
  const files = { 'model-1-of-2.safetensors': names.slice(0, half), 'model-2-of-2.safetensors': names.slice(half) }
  const weight_map = {}
  for (const [file, ns] of Object.entries(files)) {
    safetensors(path.join(dir, file), ns.map((n) => ({ name: n, dtype: 'BF16', shape: W[n].shape, bytes: bf16Bytes(W[n].v) })))
    for (const n of ns) weight_map[n] = file
  }
  writeFileSync(path.join(dir, 'model.safetensors.index.json'), JSON.stringify({ weight_map }))
  writeFileSync(path.join(dir, 'config.json'), JSON.stringify(C))
  const lines = []
  for (let i = 0; i < 256; i++) lines.push(`${Buffer.from([i]).toString('base64')} ${i}`)
  for (const s of ['th', 'he', 'the', ' t', 'in', 'er', ' the', 'an', 're', 'on']) lines.push(`${Buffer.from(s).toString('base64')} ${lines.length}`)
  writeFileSync(path.join(dir, 'tiktoken.model'), lines.join('\n') + '\n')
  const added = {}
  for (const [t, id] of Object.entries(STUB_MARKERS)) added[id] = { content: t, special: true }
  writeFileSync(path.join(dir, 'tokenizer_config.json'), JSON.stringify({ added_tokens_decoder: added }))
}

/** Read a hyperparameter proposal out of Kimi's words. Returns { hyperparams } or { why } -- never a guess. */
export function parseProposal(text) {
  const num = (re) => { const m = re.exec(text); return m ? Number(m[1]) : NaN }
  const epochs = num(/epochs?\s*[=:]\s*([0-9]+(?:\.[0-9]+)?(?:e[+-]?[0-9]+)?)/i)
  const learningRate = num(/(?:learning[_ ]?rate|lr)\s*[=:]\s*([0-9]*\.?[0-9]+(?:e[+-]?[0-9]+)?)/i)
  const tolerance = num(/tol(?:erance)?\s*[=:]\s*([0-9]*\.?[0-9]+(?:e[+-]?[0-9]+)?)/i)
  const missing = [['epochs', epochs], ['learningRate', learningRate], ['tolerance', tolerance]].filter(([, v]) => !(Number.isFinite(v) && v > 0)).map(([k]) => k)
  if (missing.length) return { why: `Kimi's answer had no usable ${missing.join(', ')}` }
  return { hyperparams: { epochs, learningRate, tolerance } }
}

/** The words Kimi reads: what the loop is tuning and what happened so far. */
export function proposalPrompt({ target, entry }) {
  const recent = (entry.history ?? []).slice(-5).map((h) => `epochs=${h.candidate?.epochs} learningRate=${Number(h.candidate?.learningRate).toPrecision(3)} tolerance=${Number(h.candidate?.tolerance).toPrecision(3)} -> score ${h.score ?? 'failed'}${h.examScore !== undefined ? `, exam ${h.examScore}` : ''}`).join('\n')
  return [
    `You tune the training hyperparameters of ${target}, a training script in this project.`,
    `Best so far (score ${entry.bestScore}): epochs=${entry.bestHyperparams.epochs} learningRate=${entry.bestHyperparams.learningRate} tolerance=${entry.bestHyperparams.tolerance}.`,
    recent ? `Last attempts:\n${recent}` : 'No attempts yet.',
    'Propose the next attempt. Answer with exactly one line in this form and nothing else:',
    'epochs=<integer> learningRate=<number> tolerance=<number>',
  ].join('\n')
}

/**
 * Open Kimi for the harness. `load(name)` imports a module of `models && skills/core/<name>` (TS source under Bun,
 * dist/ under Node), the same way scripts/zip-kimi.mjs does, so this shares one thinking stream and one Bun command
 * log with the harness. Returns { kind, dir, propose(ctx), close() }.
 */
export async function openKimiAgent({ load, dataRoot, log = () => {} }) {
  const { modelsRoot } = await load('open-model/open-brain')
  const { KimiLinearModel } = await load('open-model/kimi-model')
  const zt = await load('open-model/zip-translator')
  const { sharedBunCommands } = await load('bun-commands')

  let dir = process.env.NEUROCLAW_RSI_KIMI_MODEL || path.join(modelsRoot(), 'moonlight-16b')
  let kind = 'moonlight-16b'
  if (!existsSync(path.join(dir, 'CONVERTED.txt'))) {
    // Never downloaded from here (local only). The tiny stub keeps the wiring honest and testable.
    kind = 'tiny-stub'
    dir = path.join(dataRoot, 'rsi', 'kimi-stub', 'model')
    if (!existsSync(path.join(dir, 'CONVERTED.txt')) && !existsSync(path.join(dir, 'config.json'))) {
      log('Moonlight is not on this machine (get it with `bun scripts/open-model.mjs get`); building the tiny stub Kimi locally (random weights: its words are noise)')
      const { convertKimi } = await load('open-model/kimi-convert')
      const src = path.join(dataRoot, 'rsi', 'kimi-stub', 'published')
      publishStub(src)
      const r = await convertKimi({ source: src, out: dir, model: 'moonlight-16b', experts: 'q8' })
      if (!r.done) throw new Error('could not convert the tiny stub Kimi')
    }
  }
  const model = kind === 'tiny-stub' ? new KimiLinearModel(dir, { threads: 1, cacheMB: 0 }) : new KimiLinearModel(dir)
  const zip = zt.openZipKimi(model, dir)
  log(`Kimi agent ready: ${kind} (${dir}), bytes in and out through the zip-loop translator (${zip.constructor.name})`)

  return {
    kind,
    dir,
    async propose(ctx) {
      const prompt = proposalPrompt(ctx)
      const log2 = sharedBunCommands()
      const id = log2.begin({ plugin: 'rsi', command: 'kimi_propose', input: { target: ctx.target, prompt } })
      const t0 = Date.now()
      try {
        const bytes = zip.reply(zt.chatBytes([{ role: 'system', content: 'You are the tuning agent of a self-improvement loop.' }, { role: 'user', content: prompt }]), { maxBytes: Number(process.env.NEUROCLAW_RSI_KIMI_BYTES) || 160, stop: [zt.CHAT_END] })
        const text = Buffer.from(bytes).toString('utf8')
        const parsed = parseProposal(text)
        log2.record({ id, plugin: 'rsi', command: 'kimi_propose', input: { target: ctx.target }, output: { kimi: text, ...(parsed.hyperparams ? { hyperparams: parsed.hyperparams } : { unusable: parsed.why }) }, ok: !!parsed.hyperparams, ms: Date.now() - t0 })
        return { ...parsed, by: `kimi (${kind})`, raw: text }
      } catch (err) {
        log2.record({ id, plugin: 'rsi', command: 'kimi_propose', input: { target: ctx.target }, output: String(err?.message ?? err), ok: false, ms: Date.now() - t0 })
        throw err
      }
    },
    close() { try { model.close() } catch { /* closed */ } },
  }
}
