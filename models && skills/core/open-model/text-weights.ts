/**
 * The open model's weights as text files, the form this app keeps them in.
 *
 * A model folder holds:
 *
 *   config.txt        one "key value" per line: sizes, rope base, marker ids
 *   tokens.txt        one piece per line, written as a JSON string
 *   merges.txt        one pair per line, highest priority first
 *   weights/<name>.txt one file per tensor (see below)
 *   SOURCE.txt        where the weights came from and their licence
 *
 * A tensor file is plain text:
 *
 *   neuroclaw-weights 1
 *   name blk.0.attn_q.weight
 *   shape 2048 1024                (rows, columns; a vector has one number)
 *   encoding q8g32 | f32
 *   scales <base64 of float32>     (q8g32 only: one scale per 32 values)
 *   values
 *   <one line per row>
 *
 * Vectors (norm weights, a few thousand numbers) are written as decimal
 * numbers you can read. Matrices are written as 8-bit integers, base64, one
 * row per line: decimal text for 600 million numbers would be several
 * gigabytes and take minutes to parse, while base64 is still text (any
 * editor, diff or grep opens it) at 4/3 the size of the bytes it holds.
 *
 * Every matrix is stored at 8 bits per weight with one float scale per 32
 * weights, the same precision the math kernel (kernel.ts) multiplies in.
 */
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import path from "node:path";
import { GROUP } from "./kernel.js";
import { readGguf, readTensorF32, elementCount, type GgufFile } from "./gguf.js";

export const FORMAT_LINE = "neuroclaw-weights 1";

export interface TensorText {
  name: string;
  shape: number[];
  encoding: "q8g32" | "f32";
}

/** Quantize `rows` rows of `cols` floats to int8 + one scale per 32 values. */
export function quantizeRows(src: Float32Array, rows: number, cols: number): { q: Int8Array; scales: Float32Array } {
  const ng = cols / GROUP;
  const q = new Int8Array(rows * cols);
  const scales = new Float32Array(rows * ng);
  for (let r = 0; r < rows; r++) {
    for (let g = 0; g < ng; g++) {
      const o = r * cols + g * GROUP;
      let max = 0;
      for (let k = 0; k < GROUP; k++) { const a = Math.abs(src[o + k]); if (a > max) max = a; }
      const s = max / 127;
      scales[r * ng + g] = s;
      const inv = s > 0 ? 1 / s : 0;
      for (let k = 0; k < GROUP; k++) q[o + k] = Math.round(src[o + k] * inv);
    }
  }
  return { q, scales };
}

function writeAll(fd: number, s: string): void {
  writeSync(fd, s);
}

/** Write one matrix tensor, reading its rows in chunks so memory stays bounded. */
export function writeMatrix(dir: string, name: string, rows: number, cols: number, rowsAt: (start: number, count: number) => Float32Array): void {
  const tmp = path.join(dir, `${name}.txt.part`);
  const fd = openSync(tmp, "w");
  try {
    const CHUNK = 2048;
    // Scales first (one line), so they are computed in a first pass.
    const allScales = new Float32Array(rows * (cols / GROUP));
    const qRows: Buffer[] = [];
    for (let start = 0; start < rows; start += CHUNK) {
      const n = Math.min(CHUNK, rows - start);
      const { q, scales } = quantizeRows(rowsAt(start, n), n, cols);
      allScales.set(scales, start * (cols / GROUP));
      qRows.push(Buffer.from(q.buffer, q.byteOffset, q.byteLength));
    }
    writeAll(fd, `${FORMAT_LINE}\nname ${name}\nshape ${rows} ${cols}\nencoding q8g32\nscales ${Buffer.from(allScales.buffer).toString("base64")}\nvalues\n`);
    for (const chunk of qRows) {
      const lines: string[] = [];
      for (let r = 0; r < chunk.length / cols; r++) lines.push(chunk.subarray(r * cols, (r + 1) * cols).toString("base64"));
      writeAll(fd, lines.join("\n") + "\n");
    }
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, path.join(dir, `${name}.txt`));
}

export function writeVector(dir: string, name: string, v: Float32Array): void {
  const lines = [FORMAT_LINE, `name ${name}`, `shape ${v.length}`, "encoding f32", "values"];
  const nums: string[] = [];
  for (const x of v) nums.push(String(x));
  lines.push(nums.join(" "));
  writeFileSync(path.join(dir, `${name}.txt`), lines.join("\n") + "\n");
}

/** What a model folder's config.txt holds. */
export interface ModelConfig {
  architecture: string;
  name: string;
  layers: number;
  dim: number;
  ffnDim: number;
  heads: number;
  kvHeads: number;
  headDim: number;
  ropeBase: number;
  normEps: number;
  vocab: number;
  contextLength: number;
  tiedOutput: boolean;
  eosIds: number[];
  markerIds: number[];
  /** "neox" pairs dimension i with i+half (Qwen); "norm" pairs 2i with 2i+1 (Llama, Granite). */
  ropeStyle: "neox" | "norm";
  /** Granite's scalings (1 when the model has none). attnScale 0 means 1/sqrt(headDim). */
  embedScale: number;
  residualScale: number;
  attnScale: number;
  logitScale: number;
  /** Mixture of experts: how many expert islands per layer (0 = a dense model) and how many answer each piece. */
  experts: number;
  expertsUsed: number;
  expertFfnDim: number;
  /** How text is cut into words before merging (tokenizer.ts): "qwen2" or "gpt2". */
  pretokenizer: string;
}

export function writeConfig(dir: string, c: ModelConfig): void {
  const lines = Object.entries(c).map(([k, v]) => `${k} ${Array.isArray(v) ? v.join(",") : v}`);
  writeFileSync(path.join(dir, "config.txt"), lines.join("\n") + "\n");
}

export function readConfig(dir: string): ModelConfig {
  const raw: Record<string, string> = {};
  for (const line of readFileSync(path.join(dir, "config.txt"), "utf8").split("\n")) {
    const i = line.indexOf(" ");
    if (i > 0) raw[line.slice(0, i)] = line.slice(i + 1).trim();
  }
  const num = (k: string) => {
    const v = Number(raw[k]);
    if (!Number.isFinite(v)) throw new Error(`config.txt: ${k} is missing or not a number`);
    return v;
  };
  const opt = (k: string, d: number) => (raw[k] !== undefined && Number.isFinite(Number(raw[k])) ? Number(raw[k]) : d);
  const list = (k: string) => (raw[k] ? raw[k].split(",").filter(Boolean).map(Number) : []);
  return {
    architecture: raw.architecture ?? "",
    name: raw.name ?? "",
    layers: num("layers"),
    dim: num("dim"),
    ffnDim: num("ffnDim"),
    heads: num("heads"),
    kvHeads: num("kvHeads"),
    headDim: num("headDim"),
    ropeBase: num("ropeBase"),
    normEps: num("normEps"),
    vocab: num("vocab"),
    contextLength: num("contextLength"),
    tiedOutput: raw.tiedOutput === "true",
    eosIds: list("eosIds"),
    markerIds: list("markerIds"),
    ropeStyle: raw.ropeStyle === "norm" ? "norm" : "neox",
    embedScale: opt("embedScale", 1),
    residualScale: opt("residualScale", 1),
    attnScale: opt("attnScale", 0),
    logitScale: opt("logitScale", 1),
    experts: opt("experts", 0),
    expertsUsed: opt("expertsUsed", 0),
    expertFfnDim: opt("expertFfnDim", 0),
    pretokenizer: raw.pretokenizer ?? "qwen2",
  };
}

/** Architectures the runner (model.ts) knows how to run. */
export const SUPPORTED_ARCHITECTURES = ["qwen3", "qwen3moe", "granitemoe", "granite", "llama"];

/** Mixture-of-experts tensors in a GGUF file: each holds every expert of one layer, stacked. */
const EXPERT_TENSORS: Array<[string, string]> = [["ffn_gate_exps", "gate"], ["ffn_up_exps", "up"], ["ffn_down_exps", "down"]];

/** The folder of one expert island: islands/blk.<layer>/expert.<index>/ */
export function islandDir(modelDir: string, layer: number, index: number): string {
  return path.join(modelDir, "islands", `blk.${layer}`, `expert.${String(index).padStart(3, "0")}`);
}

/**
 * Convert a downloaded GGUF file into a text model folder. Writes into
 * `<dir>.partial` and renames at the end, so a half-finished conversion is
 * never mistaken for a model.
 */
export function convertGgufToText(ggufPath: string, dir: string, source: string, log: (s: string) => void = () => {}): ModelConfig {
  const f: GgufFile = readGguf(ggufPath);
  const md = f.metadata;
  const arch = String(md.get("general.architecture") ?? "");
  if (!SUPPORTED_ARCHITECTURES.includes(arch)) throw new Error(`model architecture "${arch}" is not supported (supported: ${SUPPORTED_ARCHITECTURES.join(", ")})`);
  const k = (key: string) => md.get(`${arch}.${key}`);
  const tokens = md.get("tokenizer.ggml.tokens") as string[];
  const merges = md.get("tokenizer.ggml.merges") as string[];
  const types = (md.get("tokenizer.ggml.token_type") as number[]) ?? [];
  if (!Array.isArray(tokens) || !Array.isArray(merges)) throw new Error("the model file has no piece table");
  const markerIds = types.map((t, i) => (t === 3 || t === 4 ? i : -1)).filter((i) => i >= 0);
  const eos = Number(md.get("tokenizer.ggml.eos_token_id") ?? -1);
  const eosIds = [eos, tokens.indexOf("<|im_end|>"), tokens.indexOf("<|endoftext|>")].filter((v, i, a) => v >= 0 && a.indexOf(v) === i);
  const dim = Number(k("embedding_length"));
  const heads = Number(k("attention.head_count"));
  const experts = Number(k("expert_count") ?? 0);
  const firstExperts = f.tensors.get("blk.0.ffn_gate_exps.weight");
  const config: ModelConfig = {
    architecture: arch,
    name: String(md.get("general.name") ?? arch),
    layers: Number(k("block_count")),
    dim,
    ffnDim: Number(k("feed_forward_length")),
    heads,
    kvHeads: Number(k("attention.head_count_kv") ?? heads),
    headDim: Number(k("attention.key_length") ?? dim / heads),
    ropeBase: Number(k("rope.freq_base") ?? 10000),
    normEps: Number(k("attention.layer_norm_rms_epsilon") ?? 1e-6),
    vocab: tokens.length,
    contextLength: Number(k("context_length") ?? 4096),
    tiedOutput: !f.tensors.has("output.weight"),
    eosIds,
    markerIds,
    ropeStyle: arch.startsWith("qwen") ? "neox" : "norm",
    embedScale: Number(k("embedding_scale") ?? 1),
    residualScale: Number(k("residual_scale") ?? 1),
    attnScale: Number(k("attention.scale") ?? 0),
    logitScale: Number(k("logit_scale") ?? 1),
    experts,
    expertsUsed: Number(k("expert_used_count") ?? 0),
    expertFfnDim: firstExperts ? firstExperts.dims[1] : 0,
    pretokenizer: String(md.get("tokenizer.ggml.pre") ?? "gpt2"),
  };

  const partial = `${dir}.partial`;
  rmSync(partial, { recursive: true, force: true });
  mkdirSync(path.join(partial, "weights"), { recursive: true });
  writeConfig(partial, config);
  writeFileSync(path.join(partial, "tokens.txt"), tokens.map((t) => JSON.stringify(t)).join("\n") + "\n");
  writeFileSync(path.join(partial, "merges.txt"), merges.join("\n") + "\n");
  writeFileSync(path.join(partial, "SOURCE.txt"), source.trim() + "\n");

  let done = 0;
  for (const t of f.tensors.values()) {
    const exp = /^blk\.(\d+)\.(ffn_gate_exps|ffn_up_exps|ffn_down_exps)\.weight$/.exec(t.name);
    if (exp) {
      // One stacked tensor -> one file per expert island.
      const layer = Number(exp[1]);
      const part = EXPERT_TENSORS.find(([g]) => g === exp[2])![1];
      const cols = t.dims[0];
      const rowsPer = t.dims[1];
      const count = t.dims[2];
      for (let e = 0; e < count; e++) {
        const dir = islandDir(partial, layer, e);
        mkdirSync(dir, { recursive: true });
        writeMatrix(dir, part, rowsPer, cols, (start, n) => readTensorF32(f, t.name, e * rowsPer + start, n));
        if (part === "gate") writeIsland(dir, { layer, index: e, origin: `expert ${e} of ${config.name}`, bias: 0, uses: 0 });
      }
      done++;
      continue;
    }
    if (t.dims.length === 1) {
      writeVector(path.join(partial, "weights"), t.name, readTensorF32(f, t.name));
    } else {
      const cols = t.dims[0];
      const rows = elementCount(t) / cols;
      writeMatrix(path.join(partial, "weights"), t.name, rows, cols, (start, n) => readTensorF32(f, t.name, start, n));
    }
    done++;
    if (done % 25 === 0 || done === f.tensors.size) log(`converted ${done}/${f.tensors.size} tensors`);
  }
  rmSync(dir, { recursive: true, force: true });
  renameSync(partial, dir);
  return config;
}

/** What island.txt holds: where the island sits and how it is reached. */
export interface IslandInfo {
  layer: number;
  index: number;
  origin: string;
  /** Added to the router's score for this island. A grown island starts far below zero: silent until trained. */
  bias: number;
  /** How many pieces it has answered (counted by the runner, saved on request). */
  uses: number;
}

export function writeIsland(dir: string, info: IslandInfo): void {
  writeFileSync(path.join(dir, "island.txt"), Object.entries(info).map(([k, v]) => `${k} ${v}`).join("\n") + "\n");
}

export function readIsland(dir: string): IslandInfo {
  const raw: Record<string, string> = {};
  for (const line of readFileSync(path.join(dir, "island.txt"), "utf8").split("\n")) {
    const i = line.indexOf(" ");
    if (i > 0) raw[line.slice(0, i)] = line.slice(i + 1).trim();
  }
  return { layer: Number(raw.layer), index: Number(raw.index), origin: raw.origin ?? "", bias: Number(raw.bias ?? 0), uses: Number(raw.uses ?? 0) };
}

/** The header of a tensor file plus where its values start. */
function parseHeader(buf: Buffer): { header: Record<string, string>; valuesAt: number } {
  const header: Record<string, string> = {};
  let pos = 0;
  for (let i = 0; i < 16; i++) {
    const nl = buf.indexOf(10, pos);
    if (nl < 0) throw new Error("tensor file ends inside its header");
    const line = buf.toString("latin1", pos, nl);
    pos = nl + 1;
    if (i === 0) {
      if (line !== FORMAT_LINE) throw new Error(`not a ${FORMAT_LINE} file`);
      continue;
    }
    if (line === "values") return { header, valuesAt: pos };
    const sp = line.indexOf(" ");
    header[sp < 0 ? line : line.slice(0, sp)] = sp < 0 ? "" : line.slice(sp + 1);
  }
  throw new Error("tensor file header has no values line");
}

/** Read a vector tensor file. */
export function readVector(dir: string, name: string): Float32Array {
  const buf = readFileSync(path.join(dir, "weights", `${name}.txt`));
  const { header, valuesAt } = parseHeader(buf);
  if (header.encoding !== "f32") throw new Error(`${name}: expected f32, got ${header.encoding}`);
  const nums = buf.toString("latin1", valuesAt).trim().split(/\s+/).map(Number);
  const n = Number(header.shape);
  if (nums.length !== n) throw new Error(`${name}: expected ${n} numbers, read ${nums.length}`);
  return Float32Array.from(nums);
}

/** Shape of a matrix tensor file, from its header only. */
export function matrixShape(dir: string, name: string): [number, number] {
  return matrixFileShape(path.join(dir, "weights", `${name}.txt`));
}

/** Shape of a matrix tensor file at `file`. */
export function matrixFileShape(file: string): [number, number] {
  const name = path.basename(file);
  const fd = openSync(file, "r");
  try {
    const b = Buffer.alloc(512);
    const n = readSync(fd, b, 0, b.length, 0);
    const text = b.toString("latin1", 0, n);
    const m = /\nshape (\d+) (\d+)\n/.exec(text);
    if (!m) throw new Error(`${name}: not a matrix`);
    return [Number(m[1]), Number(m[2])];
  } finally {
    closeSync(fd);
  }
}

/**
 * Read a matrix tensor file straight into a target: `q` receives rows*cols
 * int8 values and `scales` rows*cols/32 floats. Returns [rows, cols].
 */
export function readMatrixInto(dir: string, name: string, q: Int8Array, scales: Float32Array): [number, number] {
  return readMatrixFileInto(path.join(dir, "weights", `${name}.txt`), q, scales);
}

/** readMatrixInto for a file anywhere (an island's gate.txt, up.txt, down.txt). */
export function readMatrixFileInto(file: string, q: Int8Array, scales: Float32Array): [number, number] {
  const name = path.basename(file);
  const buf = readFileSync(file);
  const { header, valuesAt } = parseHeader(buf);
  if (header.encoding !== "q8g32") throw new Error(`${name}: expected q8g32, got ${header.encoding}`);
  const [rows, cols] = header.shape.split(" ").map(Number);
  if (q.length < rows * cols || scales.length < (rows * cols) / GROUP) throw new Error(`${name}: target too small`);
  const sb = Buffer.from(header.scales, "base64");
  if (sb.length !== (rows * cols / GROUP) * 4) throw new Error(`${name}: scales line has the wrong length`);
  new Uint8Array(scales.buffer, scales.byteOffset, sb.length).set(sb);
  const target = Buffer.from(q.buffer, q.byteOffset, rows * cols);
  let pos = valuesAt;
  for (let r = 0; r < rows; r++) {
    let nl = buf.indexOf(10, pos);
    if (nl < 0) nl = buf.length;
    const written = target.write(buf.toString("latin1", pos, nl), r * cols, cols, "base64");
    if (written !== cols) throw new Error(`${name}: row ${r} has ${written} values, expected ${cols}`);
    pos = nl + 1;
  }
  return [rows, cols];
}

export function readTokens(dir: string): string[] {
  return readFileSync(path.join(dir, "tokens.txt"), "utf8").split("\n").filter((l) => l.length > 0).map((l) => JSON.parse(l) as string);
}

export function readMerges(dir: string): string[] {
  return readFileSync(path.join(dir, "merges.txt"), "utf8").split("\n").filter((l) => l.length > 0);
}

/** True when `dir` is a complete text model folder. */
export function isModelFolder(dir: string): boolean {
  return existsSync(path.join(dir, "config.txt")) && existsSync(path.join(dir, "tokens.txt")) && existsSync(path.join(dir, "weights")) && readdirSync(path.join(dir, "weights")).length > 0;
}
