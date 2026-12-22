/**
 * Kimi K3.1 Pro into this app's text weights, shrunk while it downloads.
 *
 * The published model is 96 safetensors files, 1.56 TB. This never stores
 * them: it reads each file's header, then pulls the tensors by byte range in
 * windows of a few hundred megabytes, writes each tensor as its own text file
 * and drops the bytes. Stop it at any point and run it again: a tensor whose
 * text file exists is skipped, so it carries on where it was.
 *
 * Where things go (inside `out`):
 *   config.json, tiktoken.model, tokenizer_config.json   Kimi's own text files, copied as they are
 *   weights/<name>.txt         everything except the routed experts (attention,
 *                              shared experts, router, norms, embeddings, output)
 *   islands/blk.L/expert.NNN/  each of Kimi's routed experts is one island of the
 *                              AI: gate.txt (w1), up.txt (w3), down.txt (w2),
 *                              island.txt. Its router (weights/blk.L.block_sparse_moe.gate)
 *                              wires the islands of a layer into the one output.
 *   SOURCE.txt                 where it came from
 *   CONVERTED.txt              written last, when every tensor is done
 *
 * By default the format is picked from the free disk (chooseExpertFormat). Experts are kept as "mx4" (Kimi's own 4-bit floats, copied bit for bit:
 * nothing lost, about 1.9 TB of text) or "q2" (2 bits per weight: about
 * 1.2 TB, with a real loss of quality). Everything else is 8-bit (q8g32),
 * or decimal text for vectors. The picture and video parts (vision_tower,
 * mm_projector) are left out: chat is text.
 */
import { existsSync, mkdirSync, readFileSync, statfsSync, writeFileSync } from "node:fs";
import { freemem, totalmem } from "node:os";
import path from "node:path";
import { decodeFloats, dequantMxfp4, elementCountOf, fileSource, httpSource, readSafetensorsHeader, type ByteSource, type StTensor } from "./safetensors.js";
import { islandDir, writeIsland, writeMatrixAsync, writeMx4Matrix, writeQ2Matrix, writeQ4Matrix, writeVectorFile } from "./text-weights.js";
import { GROUP } from "./kernel.js";
import { inRam } from "./island-loader.js";

export const KIMI_SOURCE = "https://huggingface.co/moonshotai/Kimi-K3.1-Pro/resolve/main/";

export type ExpertFormat = "mx4" | "q8" | "q4" | "q2";

/** The Kimi models this converter knows: where they are published and how big their text is with the experts kept each way. */
export const KIMI_MODELS = {
  "kimi-k3.1-pro": {
    title: "Kimi K3.1 Pro by Moonshot AI",
    source: KIMI_SOURCE,
    licence: "see the model card at https://huggingface.co/moonshotai/Kimi-K3.1-Pro",
    textBytes: { mx4: 2.02e12, q2: 1.22e12 } as Partial<Record<ExpertFormat, number>>,
  },
  /** Moonshot's Kimi Linear: 48B weights, 3B used per piece, 256 islands a layer, KDA + MLA layers. MIT licence. */
  "kimi-linear-48b": {
    title: "Kimi Linear 48B-A3B Instruct by Moonshot AI",
    source: "https://huggingface.co/moonshotai/Kimi-Linear-48B-A3B-Instruct/resolve/main/",
    licence: "MIT (https://huggingface.co/moonshotai/Kimi-Linear-48B-A3B-Instruct)",
    textBytes: { q8: 73.8e9, q4: 42.4e9, q2: 22.8e9 } as Partial<Record<ExpertFormat, number>>,
  },
  /** Moonshot's small Kimi: 16B weights, 3B used per piece, 64 islands a layer, Kimi's own piece table. MIT licence. */
  "moonlight-16b": {
    title: "Moonlight 16B-A3B Instruct by Moonshot AI",
    source: "https://huggingface.co/moonshotai/Moonlight-16B-A3B-Instruct/resolve/main/",
    licence: "MIT (https://huggingface.co/moonshotai/Moonlight-16B-A3B-Instruct)",
    textBytes: { q8: 24.0e9, q4: 14.4e9, q2: 8.4e9 } as Partial<Record<ExpertFormat, number>>,
  },
} as const;
export type KimiModelId = keyof typeof KIMI_MODELS;

export interface KimiConvertOptions {
  /** A folder or an http(s) URL ending in "/" that holds the published files. */
  source?: string;
  out: string;
  /** How Kimi's experts are kept. Left out (or "auto"): picked from the free disk (chooseExpertFormat). */
  experts?: ExpertFormat | "auto";
  /** Which Kimi (KIMI_MODELS); default Kimi K3.1 Pro. Sets the default source and the sizes the auto pick uses. */
  model?: KimiModelId;
  /** Only these published files (one GitHub job per file when building the release). Leaves CONVERTED.txt unwritten. */
  shards?: string[];
  /** Only these layers (for a trial run). Tensors outside any layer are always done. */
  layers?: number[];
  /** Largest window of bytes fetched at once. */
  windowBytes?: number;
  log?: (s: string) => void;
  /** Called with every ranged read, for tests and progress. */
  onRequest?: (file: string, start: number, length: number) => void;
}

/** Text bytes the whole of Kimi K3.1 Pro takes with its experts kept each way (about 2.72 trillion expert weights plus about 60 billion others at 8 bits). */
export const KIMI_TEXT_BYTES = { mx4: 2.02e12, q2: 1.22e12 } as const;

/** Memory a running Kimi needs besides its files: its own (up to 4 GB) and some for everything else. */
export const RUNNING_BYTES = 5e9;

/**
 * Pick how to keep Kimi's experts from this machine's resources: Kimi's own
 * 4-bit (nothing lost) when the disk holds it with 5% to spare, else 2-bit,
 * else null (it will not fit). What is already written counts as used.
 * Memory does not change the files; it changes speed (see the note it returns).
 */
export function chooseExpertFormat(out: string, sizes: Partial<Record<ExpertFormat, number>> = KIMI_TEXT_BYTES): { format: ExpertFormat | null; freeBytes: number; memoryBytes: number; why: string } {
  let dir = path.resolve(out);
  while (!existsSync(dir) && path.dirname(dir) !== dir) dir = path.dirname(dir);
  const fs = statfsSync(dir);
  // In memory (open-brain.ts modelStore) the files share the RAM with the running model, which needs its own.
  const ram = inRam(out);
  const freeBytes = Math.min(Number(fs.bavail) * Number(fs.bsize), ram ? Math.max(0, freemem() - RUNNING_BYTES) : Infinity);
  const memoryBytes = totalmem();
  const tb = (b: number) => (b < 0.5e12 ? `${(b / 1e9).toFixed(1)} GB${ram ? " of memory" : ""}` : `${(b / 1e12).toFixed(2)} TB`);
  const fits = (b: number) => freeBytes >= b * 1.05;
  // Best quality first: the first format whose text fits.
  const order = (["mx4", "q8", "q4", "q2"] as ExpertFormat[]).filter((f) => sizes[f]);
  const format = order.find((f) => fits(sizes[f]!)) ?? null;
  const best = order[0], smallest = order[order.length - 1];
  const bits: Record<ExpertFormat, string> = { mx4: "Kimi's own 4-bit", q8: "8-bit", q4: "4-bit", q2: "2-bit" };
  const why = format === best ? `${tb(freeBytes)} free: keeping the experts as ${bits[format]} (${tb(sizes[format]!)}), the best there is`
    : format ? `${tb(freeBytes)} free: shrinking the experts to ${bits[format]} (${tb(sizes[format]!)}); ${bits[best]} needs ${tb(sizes[best]! * 1.05)}`
    : `${tb(freeBytes)} free, but this model needs at least ${tb(sizes[smallest]! * 1.05)} even at ${bits[smallest]}`;
  return { format, freeBytes, memoryBytes, why };
}

export interface KimiConvertResult {
  tensorsWritten: number;
  tensorsSkipped: number;
  bytesFetched: number;
  done: boolean;
}

const TEXT_FILES = ["config.json", "tiktoken.model", "tokenizer_config.json", "model.safetensors.index.json"];

/** Kimi's tensor name -> where it goes. null = not part of the text model. */
export function kimiTarget(name: string): { kind: "expert"; layer: number; expert: number; part: "gate" | "up" | "down"; field: "packed" | "scale" | "weight" } | { kind: "weight"; layer: number | null; file: string } | null {
  if (/^(vision_tower|mm_projector|multi_modal_projector)\./.test(name)) return null;
  const n = name.replace(/^language_model\.model\./, "").replace(/^language_model\./, "").replace(/^model\./, "");
  const ex = /^layers\.(\d+)\.(?:block_sparse_moe|mlp)\.experts\.(\d+)\.(w1|w2|w3|gate_proj|up_proj|down_proj)\.(weight_packed|weight_scale|weight)$/.exec(n);
  if (ex) {
    const part = ex[3] === "w1" || ex[3] === "gate_proj" ? "gate" : ex[3] === "w3" || ex[3] === "up_proj" ? "up" : "down";
    const field = ex[4] === "weight_packed" ? "packed" : ex[4] === "weight_scale" ? "scale" : "weight";
    return { kind: "expert", layer: Number(ex[1]), expert: Number(ex[2]), part, field };
  }
  const lm = /^layers\.(\d+)\./.exec(n);
  return { kind: "weight", layer: lm ? Number(lm[1]) : null, file: n.replace(/^layers\.(\d+)\./, "blk.$1.") };
}

function join(source: string, file: string): string {
  return /^https?:\/\//.test(source) ? source.replace(/\/?$/, "/") + file : path.join(source, file);
}

function sourceFor(source: string, file: string, onRequest?: KimiConvertOptions["onRequest"]): ByteSource {
  const where = join(source, file);
  if (/^https?:\/\//.test(where)) return httpSource(where, { onRequest: (s, l) => onRequest?.(file, s, l) });
  const src = fileSource(where);
  return { ...src, read: (s, l) => { onRequest?.(file, s, l); return src.read(s, l); } };
}

/** One unit of output: a file written from one or two tensors. */
interface Job {
  out: string;
  tensors: StTensor[];
  write: (bytes: Map<string, Uint8Array>) => Promise<void>;
}

export async function convertKimi(opts: KimiConvertOptions): Promise<KimiConvertResult> {
  const info = KIMI_MODELS[opts.model ?? "kimi-k3.1-pro"];
  const source = opts.source ?? info.source;
  const out = opts.out;
  const log = opts.log ?? (() => {});
  // A run that already started keeps the format it started with.
  const sourceFile = path.join(out, "SOURCE.txt");
  const started = existsSync(sourceFile) ? /routed experts kept as (mx4|q8|q4|q2)/.exec(readFileSync(sourceFile, "utf8"))?.[1] as ExpertFormat | undefined : undefined;
  let expertsAs: ExpertFormat;
  if (started) expertsAs = started;
  else if (opts.experts && opts.experts !== "auto") expertsAs = opts.experts;
  else {
    const pick = chooseExpertFormat(out, info.textBytes);
    log(pick.why);
    if (!pick.format) throw new Error(pick.why);
    expertsAs = pick.format;
  }
  const windowBytes = opts.windowBytes ?? 256 * 1024 * 1024;
  const wantLayer = (l: number | null) => l === null || !opts.layers || opts.layers.includes(l);
  mkdirSync(path.join(out, "weights"), { recursive: true });

  for (const f of TEXT_FILES) {
    const dest = path.join(out, f);
    if (existsSync(dest)) continue;
    try {
      writeFileSync(dest, await sourceFor(source, f).text());
    } catch (err) {
      if (f === "model.safetensors.index.json" || f === "config.json") throw err;
      log(`could not copy ${f}: ${(err as Error).message}`);
    }
  }
  const index = JSON.parse(await sourceFor(source, "model.safetensors.index.json").text()) as { weight_map: Record<string, string> };
  if (!existsSync(path.join(out, "SOURCE.txt"))) {
    writeFileSync(path.join(out, "SOURCE.txt"), `${info.title} (licence: ${info.licence})\nread from ${source}\nrouted experts kept as ${expertsAs}\n`);
  }

  const shards = [...new Set(Object.values(index.weight_map))].sort().filter((f) => !opts.shards || opts.shards.includes(f));
  if (opts.shards && shards.length !== opts.shards.length) throw new Error(`not in the index: ${opts.shards.filter((f) => !shards.includes(f)).join(", ")}`);
  const result: KimiConvertResult = { tensorsWritten: 0, tensorsSkipped: 0, bytesFetched: 0, done: false };
  const expertsSeen = new Set<string>();

  for (const [si, shard] of shards.entries()) {
    const names = Object.entries(index.weight_map).filter(([, s]) => s === shard).map(([n]) => n);
    const jobs = planJobs(names, out, expertsAs, wantLayer, expertsSeen);
    const todo = jobs.filter((j) => !existsSync(j.out));
    result.tensorsSkipped += jobs.length - todo.length;
    if (todo.length === 0) continue;
    const src = sourceFor(source, shard, opts.onRequest);
    const header = await readSafetensorsHeader(src);
    for (const j of todo) j.tensors = j.tensors.map((t) => {
      const real = header.get(t.name);
      if (!real) throw new Error(`${shard} has no tensor ${t.name}`);
      return real;
    });
    // Read in windows of neighbouring tensors, so a few hundred small experts cost one request.
    todo.sort((a, b) => Math.min(...a.tensors.map((t) => t.start)) - Math.min(...b.tensors.map((t) => t.start)));
    let i = 0;
    while (i < todo.length) {
      const batch: Job[] = [];
      let lo = Infinity, hi = -Infinity;
      while (i < todo.length) {
        const j = todo[i];
        const jlo = Math.min(...j.tensors.map((t) => t.start)), jhi = Math.max(...j.tensors.map((t) => t.end));
        const nlo = Math.min(lo, jlo), nhi = Math.max(hi, jhi);
        // A gap of skipped tensors larger than the window ends this batch.
        if (batch.length > 0 && (nhi - nlo > windowBytes || jlo - hi > windowBytes / 4)) break;
        batch.push(j); lo = nlo; hi = nhi; i++;
        if (hi - lo > windowBytes) break; // one tensor bigger than the window: read on its own, below
      }
      const bytes = new Map<string, Uint8Array>();
      if (hi - lo <= windowBytes) {
        const buf = await src.read(lo, hi - lo);
        result.bytesFetched += hi - lo;
        for (const j of batch) for (const t of j.tensors) bytes.set(t.name, buf.subarray(t.start - lo, t.end - lo));
      } else {
        for (const j of batch) for (const t of j.tensors) bytes.set(t.name, await readLarge(src, t, windowBytes, result));
      }
      for (const j of batch) {
        await j.write(bytes);
        result.tensorsWritten++;
      }
    }
    log(`file ${si + 1}/${shards.length} (${shard}) done: ${result.tensorsWritten} written, ${(result.bytesFetched / 1e9).toFixed(1)} GB read`);
  }

  result.done = !opts.layers && !opts.shards;
  if (result.done) writeFileSync(path.join(out, "CONVERTED.txt"), `${new Date().toISOString()}\nexperts ${expertsAs}\n`);
  return result;
}

async function readLarge(src: ByteSource, t: StTensor, windowBytes: number, result: KimiConvertResult): Promise<Uint8Array> {
  const out = new Uint8Array(t.end - t.start);
  for (let at = 0; at < out.length; at += windowBytes) {
    const n = Math.min(windowBytes, out.length - at);
    out.set(await src.read(t.start + at, n), at);
    result.bytesFetched += n;
  }
  return out;
}

function planJobs(names: string[], out: string, expertsAs: ExpertFormat, wantLayer: (l: number | null) => boolean, expertsSeen: Set<string>): Job[] {
  const jobs: Job[] = [];
  const placeholder = (name: string): StTensor => ({ name, dtype: "", shape: [], start: 0, end: 0 });
  const nameSet = new Set(names);
  for (const name of names) {
    const tg = kimiTarget(name);
    if (!tg || !wantLayer(tg.layer)) continue;
    if (tg.kind === "expert") {
      if (tg.field === "scale") continue; // handled with its packed half
      const dir = islandDir(out, tg.layer, tg.expert);
      const file = path.join(dir, `${tg.part}.txt`);
      const key = `${tg.layer}.${tg.expert}`;
      if (!expertsSeen.has(key)) {
        expertsSeen.add(key);
        if (!existsSync(path.join(dir, "island.txt"))) { mkdirSync(dir, { recursive: true }); writeIsland(dir, { layer: tg.layer, index: tg.expert, uses: 0 }); }
      }
      if (tg.field === "packed") {
        const scaleName = name.replace(/weight_packed$/, "weight_scale");
        if (!nameSet.has(scaleName)) throw new Error(`${name}: its scales are in another file, which this reader does not handle`);
        jobs.push({
          out: file,
          tensors: [placeholder(name), placeholder(scaleName)],
          async write(bytes) {
            const [p, s] = this.tensors;
            const rows = p.shape[0], cols = p.shape[1] * 2;
            if (s.shape[0] !== rows || s.shape[1] * 32 !== cols) throw new Error(`${name}: scales ${s.shape} do not fit ${rows}x${cols}`);
            mkdirSync(dir, { recursive: true });
            const packed = bytes.get(p.name)!, exps = bytes.get(s.name)!;
            if (expertsAs === "mx4") writeMx4Matrix(file, tg.part, rows, cols, packed, exps);
            else if (expertsAs === "q2") writeQ2Matrix(file, tg.part, rows, cols, dequantMxfp4(packed, exps, rows, cols));
            else if (expertsAs === "q4") writeQ4Matrix(file, tg.part, rows, cols, dequantMxfp4(packed, exps, rows, cols));
            else { const v = dequantMxfp4(packed, exps, rows, cols); await writeMatrixAsync(file, tg.part, rows, cols, async (s, n) => v.subarray(s * cols, (s + n) * cols)); }
          },
        });
      } else {
        // An expert published unquantized (BF16): 2-bit or 8-bit as asked.
        jobs.push({
          out: file,
          tensors: [placeholder(name)],
          async write(bytes) {
            const [t] = this.tensors;
            const [rows, cols] = t.shape;
            mkdirSync(dir, { recursive: true });
            const v = decodeFloats(t.dtype, bytes.get(t.name)!);
            if (expertsAs === "q2" && cols % 64 === 0) writeQ2Matrix(file, tg.part, rows, cols, v);
            else if (expertsAs === "q4" && cols % 32 === 0) writeQ4Matrix(file, tg.part, rows, cols, v);
            else await writeMatrixAsync(file, tg.part, rows, cols, async (s, n) => v.subarray(s * cols, (s + n) * cols));
          },
        });
      }
      continue;
    }
    const file = path.join(out, "weights", `${tg.file}.txt`);
    jobs.push({
      out: file,
      tensors: [placeholder(name)],
      async write(bytes) {
        const [t] = this.tensors;
        const b = bytes.get(t.name)!;
        const cols = t.shape[t.shape.length - 1];
        const rows = elementCountOf(t) / cols;
        if (t.shape.length === 2 && cols % GROUP === 0 && rows > 1) {
          const width = b.length / elementCountOf(t);
          await writeMatrixAsync(file, tg.file, rows, cols, async (s, n) => decodeFloats(t.dtype, b.subarray(s * cols * width, (s + n) * cols * width)));
        } else {
          writeVectorFile(file, tg.file, t.shape, decodeFloats(t.dtype, b));
        }
      },
    });
  }
  return jobs;
}
