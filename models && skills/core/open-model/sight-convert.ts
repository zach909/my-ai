/**
 * Gets only the eyes out of Kimi K3.1 Pro: the picture part (vision_tower) and its joiner (mm_projector), about 0.9 GB
 * of the 1.5 TB Moonshot publishes, read by byte range and written as this project's own text weights for
 * sight-eyes.ts. No other part of the model is fetched, and no code is.
 */
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { GROUP } from "./kernel.js";
import { KIMI_SOURCE } from "./kimi-convert.js";
import { decodeFloats, elementCountOf, fileSource, httpSource, readSafetensorsHeader, type ByteSource, type StTensor } from "./safetensors.js";
import { EYES_FILE, writeEyesConfig, type EyesConfig } from "./sight-eyes.js";
import { MERGE, PATCH } from "./sight-picture.js";
import { writeMatrixAsync, writeVectorFile } from "./text-weights.js";

/** The published files that hold the joiner and the eyes. */
export const EYE_FILES = ["model-00095-of-000096.safetensors", "model-00096-of-000096.safetensors"];

/** Kimi's name for a tensor -> ours; null = not part of the eyes. */
export function eyesTarget(name: string): string | null {
  const flat: Record<string, string> = {
    "vision_tower.patch_embed.proj.weight": "patch", "vision_tower.patch_embed.pos_emb.weight": "places", "vision_tower.encoder.final_layernorm.weight": "norm",
    "mm_projector.proj.0.weight": "join.0", "mm_projector.proj.2.weight": "join.1", "mm_projector.post_norm.weight": "join.norm",
  };
  if (flat[name]) return flat[name];
  const m = /^vision_tower\.encoder\.blocks\.(\d+)\.(norm0|norm1|wqkv|wo|mlp\.fc0|mlp\.fc1)\.weight$/.exec(name);
  if (m) return `blk.${m[1]}.${{ norm0: "norm0", norm1: "norm1", wqkv: "qkv", wo: "o", "mlp.fc0": "up", "mlp.fc1": "down" }[m[2]]}`;
  if (/^(vision_tower|mm_projector)\./.test(name)) throw new Error(`${name}: a part of the eyes this code does not know`);
  return null;
}

/** The sizes, from the model's config.json. Anything the eyes' code does differently is refused, not guessed. */
export function eyesConfigFrom(raw: Record<string, any>): EyesConfig {
  const v = raw.vision_config;
  if (!v) throw new Error("this model has no picture part");
  const want: Record<string, unknown> = { patch_size: PATCH, activation_func: "gelu_pytorch_tanh", attn_bias: false, linear_bias: false, patch_embed_proj_bias: false, merge_type: "sd2_tpool", mlp_type: "mlp2", mm_projector_type: "patchmergerv2", projector_hidden_act: "gelu", norm_type: "rmsnorm", pos_emb_interpolation_mode: "bilinear", pos_emb_type: "divided_fixed" };
  for (const [k, w] of Object.entries(want)) if (v[k] !== w) throw new Error(`eyes with ${k} = ${v[k]} are not written yet`);
  if (JSON.stringify(v.merge_kernel_size) !== JSON.stringify([MERGE, MERGE])) throw new Error("eyes that do not join 2 x 2 patches are not written yet");
  return { layers: v.vt_num_hidden_layers, dim: v.vt_hidden_size, heads: v.vt_num_attention_heads, attn: v.qkv_hidden_size, ffn: v.vt_intermediate_size, gridRows: v.init_pos_emb_height, gridCols: v.init_pos_emb_width, out: v.text_hidden_size, outEps: v.projector_ln_eps };
}

/** Most bytes asked for at once. */
const WINDOW = 256 * 1024 * 1024;

export interface GetEyesOptions { out: string; source?: string; files?: string[]; log?: (s: string) => void }

export const eyesReady = (dir: string): boolean => existsSync(path.join(dir, EYES_FILE));

/** Fetches and writes the eyes. Carries on where a stopped run left off; eyes.txt goes in last. */
export async function getEyes(opts: GetEyesOptions): Promise<{ written: number; kept: number; bytes: number }> {
  const source = opts.source ?? KIMI_SOURCE, log = opts.log ?? (() => {});
  const open = (f: string): ByteSource => (/^https?:\/\//.test(source) ? httpSource(source.replace(/\/?$/, "/") + f) : fileSource(path.join(source, f)));
  const config = eyesConfigFrom(JSON.parse(await open("config.json").text()));
  const weights = path.join(opts.out, "weights");
  mkdirSync(weights, { recursive: true });
  const result = { written: 0, kept: 0, bytes: 0 }, seen = new Set<string>();
  for (const f of opts.files ?? EYE_FILES) {
    const src = open(f);
    const todo: Array<{ t: StTensor; name: string; file: string }> = [];
    for (const t of (await readSafetensorsHeader(src)).values()) {
      const name = eyesTarget(t.name);
      if (!name) continue;
      seen.add(name);
      const file = path.join(weights, `${name}.txt`);
      if (existsSync(file)) result.kept++;
      else todo.push({ t, name, file });
    }
    if (!todo.length) continue;
    // Neighbours are read together: a request for each of the 170 parts is more than the server likes.
    todo.sort((a, b) => a.t.start - b.t.start);
    for (let i = 0; i < todo.length;) {
      const from = todo[i].t.start;
      let end = i + 1;
      while (end < todo.length && todo[end].t.end - from <= WINDOW) end++;
      const bytes = await src.read(from, todo[end - 1].t.end - from);
      result.bytes += bytes.length;
      for (; i < end; i++) {
        const { t, name, file } = todo[i];
        await writeOne(file, name, t, decodeFloats(t.dtype, bytes.subarray(t.start - from, t.end - from)));
        result.written++;
      }
      log(`${result.written} parts of the eyes written, ${(result.bytes / 1e6).toFixed(0)} MB read`);
    }
  }
  const parts = ["qkv", "o", "up", "down", "norm0", "norm1"];
  const missing = ["patch", "places", "norm", "join.0", "join.1", "join.norm", ...Array.from({ length: config.layers }, (_, l) => parts.map((p) => `blk.${l}.${p}`)).flat()].filter((n) => !seen.has(n));
  if (missing.length) throw new Error(`the eyes are not complete: no ${missing.slice(0, 5).join(", ")}`);
  writeFileSync(path.join(opts.out, "SOURCE.txt"), `The picture part of Kimi K3.1 Pro by Moonshot AI (licence: see the model card at https://huggingface.co/moonshotai/Kimi-K3.1-Pro)\nread from ${source}\n`);
  writeEyesConfig(opts.out, config);
  return result;
}

async function writeOne(file: string, name: string, t: StTensor, v: Float32Array): Promise<void> {
  if (/norm|places/.test(name)) return writeVectorFile(file, name, t.shape, v);
  const rows = t.shape[0], cols = elementCountOf(t) / rows, wide = Math.ceil(cols / GROUP) * GROUP;
  await writeMatrixAsync(`${file}.new`, name, rows, wide, async (start, n) => {
    if (wide === cols) return v.subarray(start * cols, (start + n) * cols);
    const out = new Float32Array(n * wide); // a patch has 588 values; the kernel works in groups of 32
    for (let r = 0; r < n; r++) out.set(v.subarray((start + r) * cols, (start + r + 1) * cols), r * wide);
    return out;
  });
  renameSync(`${file}.new`, file);
}
