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
 *   encoding q8g32 | mx4g32 | q4g32 | q2g64 | f32
 *   scales <base64>                (matrices only, see below)
 *   values
 *   <one line per row>
 *
 * Vectors (norm weights, a few thousand numbers) are written as decimal
 * numbers you can read. Matrices are written as 8-bit integers, base64, one
 * row per line: decimal text for 600 million numbers would be several
 * gigabytes and take minutes to parse, while base64 is still text (any
 * editor, diff or grep opens it) at 4/3 the size of the bytes it holds.
 *
 * Matrix encodings:
 *   q8g32   8-bit integers, one float32 scale per 32 (what the kernel multiplies in)
 *   mx4g32  4-bit floats, two per byte (even column in the low half), one
 *           power-of-two exponent byte per 32: Kimi's experts exactly as
 *           published, so nothing is lost. Loads into 8 bits exactly.
 *   q2g64   2-bit codes, four per byte (first column in the lowest bits),
 *           one float16 step and float16 minimum per 64: value = min + code*step.
 *           For when the disk cannot hold 4 bits.
 *   q4g32   4-bit codes, two per byte (first column in the low half), one
 *           float16 step and float16 minimum per 32: value = min + code*step.
 * mx4g32, q4g32 and q2g64 are turned into q8g32 when loaded (readMatrixFileInto).
 */
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import path from "node:path";
import { GROUP } from "./kernel.js";
import { readGguf, readTensorF32, elementCount, type GgufFile } from "./gguf.js";
import { FP4_VALUES, floatToHalf, halfToFloat } from "./safetensors.js";

export const FORMAT_LINE = "neuroclaw-weights 1";

export interface TensorText {
  name: string;
  shape: number[];
  encoding: "q8g32" | "mx4g32" | "q4g32" | "q2g64" | "f32";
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
  /** Mixture of experts: how many experts per layer (0 = a dense model) and how many answer each piece. */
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

/** The folder of one island (one of the model's experts): islands/blk.<layer>/expert.<index>/ */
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
      // One stacked tensor -> one island folder per expert, so islands can be read from disk one at a time.
      const layer = Number(exp[1]);
      const part = EXPERT_TENSORS.find(([g]) => g === exp[2])![1];
      const cols = t.dims[0];
      const rowsPer = t.dims[1];
      const count = t.dims[2];
      for (let e = 0; e < count; e++) {
        const dir = islandDir(partial, layer, e);
        mkdirSync(dir, { recursive: true });
        writeMatrix(dir, part, rowsPer, cols, (start, n) => readTensorF32(f, t.name, e * rowsPer + start, n));
        if (part === "gate") writeIsland(dir, { layer, index: e, uses: 0 });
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

/** What island.txt holds: which expert of the published model this island is, and how often it has answered. */
export interface IslandInfo {
  layer: number;
  index: number;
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
  return { layer: Number(raw.layer), index: Number(raw.index), uses: Number(raw.uses ?? 0) };
}

/** The header of a tensor file plus where its values start. */
/**
 * With `ranges`, a header line whose key is listed there is not turned into a string: its value's byte range
 * goes in ranges instead (the scales line of an island file is half a megabyte, read again every time the island is).
 */
function parseHeader(buf: Buffer, ranges?: Record<string, [number, number]>): { header: Record<string, string>; valuesAt: number } {
  const header: Record<string, string> = {};
  let pos = 0;
  for (let i = 0; i < 16; i++) {
    const nl = buf.indexOf(10, pos);
    if (nl < 0) throw new Error("tensor file ends inside its header");
    if (ranges && i > 0) {
      const sp = buf.indexOf(32, pos);
      if (sp > 0 && sp < nl) {
        const key = buf.toString("latin1", pos, sp);
        if (key in ranges) { ranges[key] = [sp + 1, nl]; pos = nl + 1; continue; }
      }
    }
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
  const n = header.shape.split(" ").reduce((a, b) => a * Number(b), 1);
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

/** readMatrixInto for a file anywhere (an expert's gate.txt, up.txt, down.txt). */
export function readMatrixFileInto(file: string, q: Int8Array, scales: Float32Array): [number, number] {
  const name = path.basename(file);
  const buf = readFileReused(file);
  const ranges: Record<string, [number, number]> = { scales: [-1, -1] };
  const { header, valuesAt } = parseHeader(buf, ranges);
  const enc = header.encoding;
  if (enc !== "q8g32" && enc !== "mx4g32" && enc !== "q2g64" && enc !== "q4g32") throw new Error(`${name}: expected a matrix, got ${enc}`);
  const [rows, cols] = header.shape.split(" ").map(Number);
  if (q.length < rows * cols || scales.length < (rows * cols) / GROUP) throw new Error(`${name}: target too small`);
  const sb = decodeScales(buf, ranges.scales);
  const rowBytes = enc === "q8g32" ? cols : enc === "mx4g32" || enc === "q4g32" ? cols / 2 : cols / 4;
  const wantScales = enc === "q8g32" ? (rows * cols / GROUP) * 4 : enc === "mx4g32" ? rows * cols / 32 : enc === "q4g32" ? (rows * cols / 32) * 4 : (rows * cols / 64) * 4;
  if (sb.length !== wantScales) throw new Error(`${name}: scales line has the wrong length`);
  const raw = enc === "q8g32" ? Buffer.from(q.buffer, q.byteOffset, rows * cols) : scratchBytes(rows * rowBytes);
  let pos = valuesAt;
  for (let r = 0; r < rows; r++) {
    let nl = buf.indexOf(10, pos);
    if (nl < 0) nl = buf.length;
    // straight from the file's bytes into place, no string a row (the old way left gigabytes of garbage behind)
    let written = decodeBase64Into(buf, pos, nl, raw, r * rowBytes, rowBytes);
    if (written < 0) written = raw.write(buf.toString("latin1", pos, nl), r * rowBytes, rowBytes, "base64");
    if (written !== rowBytes) throw new Error(`${name}: row ${r} has ${written} bytes, expected ${rowBytes}`);
    pos = nl + 1;
  }
  if (enc === "q8g32") {
    new Uint8Array(scales.buffer, scales.byteOffset, sb.length).set(sb);
  } else if (enc === "mx4g32") {
    // Every 4-bit float doubled is a whole number from -12 to 12, so this is exact.
    for (let g = 0; g < (rows * cols) / 32; g++) {
      const e = sb[g];
      scales[g] = e === 255 ? 0 : 2 ** (e - 128);
      for (let k = 0; k < 16; k++) {
        const b = raw[g * 16 + k];
        q[g * 32 + 2 * k] = 2 * FP4_VALUES[b & 15];
        q[g * 32 + 2 * k + 1] = 2 * FP4_VALUES[b >> 4];
      }
    }
  } else {
    // Each group of 32 holds at most 16 (4-bit) or 4 (2-bit) different codes, so each code's 8-bit value is worked
    // out once a group from a small table, not once a weight. Same numbers as before: a value is min + step * code
    // rounded to 32 bits, which only rises (or only falls) with the code, so the largest size in the group is at its
    // smallest or largest code. Islands are read like this every time one comes into memory, so it sets Kimi's speed.
    const dv = new DataView(sb.buffer, sb.byteOffset, sb.length);
    const four = enc === "q4g32";
    const half = halfTable();
    const codes = new Uint8Array(32);
    const table = new Int8Array(16);
    for (let g = 0; g < (rows * cols) / 32; g++) {
      const big = four ? g : g >> 1;
      const step = half[dv.getUint16(big * 4, true)], min = half[dv.getUint16(big * 4 + 2, true)];
      let lo = 15, hi = 0;
      if (four) {
        const at = g * 16;
        for (let k = 0; k < 16; k++) {
          const b = raw[at + k], c0 = b & 15, c1 = b >> 4;
          codes[2 * k] = c0; codes[2 * k + 1] = c1;
          if (c0 < lo) lo = c0; if (c0 > hi) hi = c0;
          if (c1 < lo) lo = c1; if (c1 > hi) hi = c1;
        }
      } else {
        for (let k = 0; k < 32; k++) {
          const i = g * 32 + k, c = (raw[i >> 2] >> ((i & 3) * 2)) & 3;
          codes[k] = c;
          if (c < lo) lo = c; if (c > hi) hi = c;
        }
      }
      const max = Math.max(Math.abs(Math.fround(min + step * lo)), Math.abs(Math.fround(min + step * hi)));
      const s = max / 127;
      scales[g] = s;
      const inv = s > 0 ? 1 / s : 0;
      for (let c = lo; c <= hi; c++) table[c] = Math.round(Math.fround(min + step * c) * inv);
      const at = g * 32;
      for (let k = 0; k < 32; k++) q[at + k] = table[codes[k]];
    }
  }
  return [rows, cols];
}

// One read buffer and one unpacking buffer per thread, reused for every file: islands are read again and again while
// the AI writes, and a fresh buffer each time was garbage the collector got to late (gigabytes on a 14 GB machine).
let fileBuf = Buffer.alloc(0);
let scratch = Buffer.alloc(0);

/** The whole file, in this thread's reused buffer (valid until the next call). */
function readFileReused(file: string): Buffer {
  const fd = openSync(file, "r");
  try {
    const size = fstatSync(fd).size;
    // a big one-off file (the word table, read once at start) is not kept around afterwards
    if (size > 64 * 2 ** 20) return readFileSync(file);
    if (fileBuf.length < size) fileBuf = Buffer.allocUnsafe(Math.max(size, Math.floor(fileBuf.length * 1.25)));
    let got = 0;
    while (got < size) {
      const n = readSync(fd, fileBuf, got, size - got, got);
      if (n <= 0) break;
      got += n;
    }
    return fileBuf.subarray(0, got);
  } finally {
    closeSync(fd);
  }
}

let scaleScratch = Buffer.alloc(0);
/** The scales line, decoded into this thread's reused buffer (or the old way, if it is unusual). */
function decodeScales(buf: Buffer, [from, to]: [number, number]): Buffer {
  if (from < 0) return Buffer.alloc(0);
  const most = Math.ceil(((to - from) * 3) / 4);
  if (scaleScratch.length < most) scaleScratch = Buffer.allocUnsafe(Math.max(most, Math.floor(scaleScratch.length * 1.25)));
  const n = decodeBase64Into(buf, from, to, scaleScratch, 0, most);
  return n >= 0 ? scaleScratch.subarray(0, n) : Buffer.from(buf.toString("latin1", from, to), "base64");
}

function scratchBytes(n: number): Buffer {
  if (n > 64 * 2 ** 20) return Buffer.alloc(n);
  if (scratch.length < n) scratch = Buffer.allocUnsafe(Math.max(n, Math.floor(scratch.length * 1.25)));
  return scratch;
}

const B64 = (() => {
  const t = new Int16Array(256).fill(-1);
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (let i = 0; i < 64; i++) t[abc.charCodeAt(i)] = i;
  t["-".charCodeAt(0)] = 62; t["_".charCodeAt(0)] = 63; // the URL-safe letters, which Buffer's decoder also takes
  return t;
})();

/**
 * Base64 bytes src[from, to) decoded into out at `at`, at most `max` bytes. The byte count, or -1 for anything
 * unusual (a character outside the alphabet, padding in the middle), and then the caller decodes that row the old
 * way, so the result is always what Buffer's own decoder gives.
 */
export function decodeBase64Into(src: Uint8Array, from: number, to: number, out: Uint8Array, at: number, max: number): number {
  let end = to;
  if (end > from && src[end - 1] === 13) end--; // a Windows line end
  while (end > from && src[end - 1] === 61) end--; // "=" padding
  const n = end - from;
  if (n % 4 === 1) return -1;
  const bytes = Math.floor((n * 3) / 4);
  if (bytes > max) return -1;
  let o = at, i = from;
  for (const stop = from + n - (n % 4); i < stop; i += 4) {
    const a = B64[src[i]], b = B64[src[i + 1]], c = B64[src[i + 2]], d = B64[src[i + 3]];
    if ((a | b | c | d) < 0) return -1;
    const v = (a << 18) | (b << 12) | (c << 6) | d;
    out[o++] = v >> 16; out[o++] = (v >> 8) & 255; out[o++] = v & 255;
  }
  const left = n % 4;
  if (left) {
    const a = B64[src[i]], b = B64[src[i + 1]], c = left === 3 ? B64[src[i + 2]] : 0;
    if ((a | b | c) < 0) return -1;
    const v = (a << 18) | (b << 12) | (c << 6);
    out[o++] = v >> 16;
    if (left === 3) out[o++] = (v >> 8) & 255;
  }
  return o - at;
}

let halves: Float64Array | null = null;
/** Every 16-bit float, worked out once (halfToFloat for each of the 65536 bit patterns). */
function halfTable(): Float64Array {
  if (!halves) { halves = new Float64Array(65536); for (let h = 0; h < 65536; h++) halves[h] = halfToFloat(h); }
  return halves;
}

/** Write a matrix file whose rows are already encoded: `rowsRaw` holds rows*rowBytes bytes. */
function writeEncodedMatrix(file: string, name: string, rows: number, cols: number, encoding: string, scales: Uint8Array, rowsRaw: Uint8Array): void {
  const rowBytes = rowsRaw.length / rows;
  const tmp = `${file}.part`;
  const fd = openSync(tmp, "w");
  try {
    writeAll(fd, `${FORMAT_LINE}\nname ${name}\nshape ${rows} ${cols}\nencoding ${encoding}\nscales ${Buffer.from(scales.buffer, scales.byteOffset, scales.byteLength).toString("base64")}\nvalues\n`);
    const raw = Buffer.from(rowsRaw.buffer, rowsRaw.byteOffset, rowsRaw.byteLength);
    const BATCH = 256;
    for (let r = 0; r < rows; r += BATCH) {
      const lines: string[] = [];
      for (let i = r; i < Math.min(rows, r + BATCH); i++) lines.push(raw.toString("base64", i * rowBytes, (i + 1) * rowBytes));
      writeAll(fd, lines.join("\n") + "\n");
    }
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, file);
}

/** Store 4-bit floats exactly as published: `packed` is rows*cols/2 bytes, `exps` one exponent byte per 32. */
export function writeMx4Matrix(file: string, name: string, rows: number, cols: number, packed: Uint8Array, exps: Uint8Array): void {
  if (cols % 32 !== 0 || packed.length !== (rows * cols) / 2 || exps.length !== (rows * cols) / 32) throw new Error(`${name}: not MXFP4 of shape ${rows}x${cols}`);
  writeEncodedMatrix(file, name, rows, cols, "mx4g32", exps, packed);
}

/** Quantize floats to 2 bits per weight with a step and a minimum per 64, and write them. */
export function writeQ2Matrix(file: string, name: string, rows: number, cols: number, src: Float32Array): void {
  writeCodedMatrix(file, name, rows, cols, src, 2, 64, "q2g64");
}

/** Quantize floats to 4 bits per weight with a step and a minimum per 32, and write them. */
export function writeQ4Matrix(file: string, name: string, rows: number, cols: number, src: Float32Array): void {
  writeCodedMatrix(file, name, rows, cols, src, 4, 32, "q4g32");
}

function writeCodedMatrix(file: string, name: string, rows: number, cols: number, src: Float32Array, bits: 2 | 4, size: number, encoding: string): void {
  if (cols % size !== 0) throw new Error(`${name}: ${bits}-bit needs a multiple of ${size} columns, got ${cols}`);
  const top = (1 << bits) - 1, per = 8 / bits;
  const groups = (rows * cols) / size;
  const raw = new Uint8Array((rows * cols) / per);
  const meta = new Uint8Array(groups * 4);
  const dv = new DataView(meta.buffer);
  for (let g = 0; g < groups; g++) {
    const o = g * size;
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < size; k++) { const v = src[o + k]; if (v < lo) lo = v; if (v > hi) hi = v; }
    let min = lo, step = (hi - lo) / top;
    // A few rounds of: pick codes, then the best step and minimum for those codes (least squares).
    for (let round = 0; round < 4; round++) {
      const inv = step > 0 ? 1 / step : 0;
      let n = 0, sc = 0, scc = 0, sv = 0, svc = 0;
      for (let k = 0; k < size; k++) {
        const v = src[o + k];
        const c = Math.max(0, Math.min(top, Math.round((v - min) * inv)));
        n++; sc += c; scc += c * c; sv += v; svc += v * c;
      }
      const det = n * scc - sc * sc;
      if (det <= 0) break;
      step = (n * svc - sc * sv) / det;
      min = (sv - step * sc) / n;
      if (!(step > 0)) { step = (hi - lo) / top; min = lo; break; }
    }
    const hs = floatToHalf(step), hm = floatToHalf(min);
    dv.setUint16(g * 4, hs, true);
    dv.setUint16(g * 4 + 2, hm, true);
    const s = halfToFloat(hs), m = halfToFloat(hm);
    const inv = s > 0 ? 1 / s : 0;
    for (let k = 0; k < size; k++) {
      const c = Math.max(0, Math.min(top, Math.round((src[o + k] - m) * inv)));
      const i = o + k;
      raw[(i / per) | 0] |= c << ((i % per) * bits);
    }
  }
  writeEncodedMatrix(file, name, rows, cols, encoding, meta, raw);
}

/**
 * writeMatrix for rows that arrive over time (a download): rows are read in
 * chunks through `rowsAt`, quantized to q8g32 and kept until the scales line
 * can be written. Memory is one byte per weight of this matrix.
 */
export async function writeMatrixAsync(file: string, name: string, rows: number, cols: number, rowsAt: (start: number, count: number) => Promise<Float32Array>, chunkRows = 2048): Promise<void> {
  const q = new Int8Array(rows * cols);
  const scales = new Float32Array((rows * cols) / GROUP);
  for (let start = 0; start < rows; start += chunkRows) {
    const n = Math.min(chunkRows, rows - start);
    const part = quantizeRows(await rowsAt(start, n), n, cols);
    q.set(part.q, start * cols);
    scales.set(part.scales, (start * cols) / GROUP);
  }
  writeEncodedMatrix(file, name, rows, cols, "q8g32", new Uint8Array(scales.buffer), new Uint8Array(q.buffer));
}

/** A vector (or any small tensor) as decimal text, keeping its full shape. */
export function writeVectorFile(file: string, name: string, shape: number[], v: Float32Array): void {
  const nums: string[] = [];
  for (const x of v) nums.push(String(x));
  writeFileSync(`${file}.part`, [FORMAT_LINE, `name ${name}`, `shape ${shape.join(" ")}`, "encoding f32", "values", nums.join(" ")].join("\n") + "\n");
  renameSync(`${file}.part`, file);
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

/** The encoding a matrix file is written in (reads only its header). */
export function matrixFileEncoding(file: string): string {
  const fd = openSync(file, "r");
  try {
    const head = Buffer.alloc(256);
    const n = readSync(fd, head, 0, head.length, 0);
    return /\nencoding (\S+)/.exec(head.toString("latin1", 0, n))?.[1] ?? "";
  } finally {
    closeSync(fd);
  }
}

/**
 * Shrink a matrix file in place to 4 or 2 bits (quantize on download: a
 * machine with a small disk keeps each island smaller as it arrives).
 * A file already at that encoding, or one whose columns do not fit the
 * groups, is left as it is. Returns true when it was rewritten.
 */
export function requantizeMatrixFile(file: string, to: "q4" | "q2"): boolean {
  const enc = matrixFileEncoding(file);
  const want = to === "q4" ? "q4g32" : "q2g64";
  if (enc === want || enc === "f32" || !enc) return false;
  if (to === "q4" && enc === "q2g64") return false; // never grow
  const [rows, cols] = matrixFileShape(file);
  if (cols % (to === "q4" ? 32 : 64) !== 0) return false;
  const q = new Int8Array(rows * cols), s = new Float32Array((rows * cols) / GROUP);
  readMatrixFileInto(file, q, s);
  const v = new Float32Array(rows * cols);
  for (let i = 0; i < v.length; i++) v[i] = q[i] * s[i >> 5];
  const name = path.basename(file, ".txt");
  if (to === "q4") writeQ4Matrix(file, name, rows, cols, v);
  else writeQ2Matrix(file, name, rows, cols, v);
  return true;
}
