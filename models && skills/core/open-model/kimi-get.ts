/**
 * Getting the small Kimi (Moonlight 16B-A3B) in one step, from this
 * repository's own GitHub release.
 *
 * GitHub holds the weights as release files, not in git: a release file can
 * be up to 2 GB, so the text weights are packed into parts a little under
 * that (packWeights). Each part is plain text too: a line
 *
 *   file <path inside the model folder> <bytes>
 *
 * then that many bytes of the file, then a newline; again for the next file.
 * A manifest lists the parts with their sizes and SHA-256, so a part that
 * arrives damaged is fetched again.
 *
 * getSmallKimi() reads the manifest, streams each part and unpacks it as it
 * arrives (nothing is stored twice), and remembers finished parts, so a
 * stopped download carries on. If the release is not there it falls back to
 * converting straight from Moonshot's published files (kimi-convert.ts),
 * shrinking the islands to what the disk holds.
 */
import { createHash } from "node:crypto";
import { createGunzip, createGzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { createWriteStream } from "node:fs";
import { closeSync, createReadStream, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, statfsSync, writeFileSync, writeSync } from "node:fs";
import path from "node:path";
import { requantizeMatrixFile } from "./text-weights.js";
import { KIMI_MODELS, chooseExpertFormat, convertKimi, type ExpertFormat, type KimiModelId } from "./kimi-convert.js";

export const SMALL_KIMI_ID = "moonlight-16b";
/** The format shipped in the GitHub release: 4-bit islands, the best quality that packs into a handful of parts. */
export const RELEASE_FORMAT: ExpertFormat = "q4";
export const RELEASE_TAG = releaseTag(SMALL_KIMI_ID);

/**
 * The formats each Kimi's GitHub releases hold, best first: one full-precision
 * set (K3.1 Pro: its own 4-bit, bit for bit; Moonlight: 8-bit islands; Kimi Linear: 4-bit, so a GitHub runner can hold it to check it).
 * `get` shrinks the islands to what the machine holds while downloading.
 * (Moonlight's first release was 4-bit; it stays as a second choice.)
 */
export const RELEASE_FORMATS: Partial<Record<KimiModelId, ExpertFormat[]>> = { "kimi-k3.1-pro": ["mx4"], "kimi-linear-48b": ["q4"], "moonlight-16b": ["q8", "q4"] };

/**
 * Kimi K3.1 Pro's own layers are not run by this app yet (open-brain.ts KIMI_RUNS),
 * so plain `get` does not pick it; `get --model kimi-k3.1-pro` downloads it anyway.
 */
export const KIMI_PRO_RUNS = false;

/** The Kimis `get` can fetch, best first (the first whose release fits the disk is taken). */
export const GET_MODELS: KimiModelId[] = [...(KIMI_PRO_RUNS ? ["kimi-k3.1-pro" as const] : []), "kimi-linear-48b", "moonlight-16b"];

export function releaseTag(id: string, format: string = RELEASE_FORMAT): string {
  return `ai-${id}-${format}`;
}
export const PART_LIMIT = 1.9e9;

export function weightsRepo(): string {
  return process.env.NEUROCLAW_WEIGHTS_REPO || "zach909/my-ai";
}

export function releaseUrl(file: string, tag = RELEASE_TAG): string {
  return `https://github.com/${weightsRepo()}/releases/download/${tag}/${file}`;
}

export function manifestName(id: string = SMALL_KIMI_ID, format: string = RELEASE_FORMAT): string {
  return `${id}-${format}.manifest.txt`;
}

export interface PartInfo { name: string; bytes: number; sha256: string; files: number; /** Bytes before zipping (zipped parts). */ unzipped?: number }

function listFiles(dir: string, rel = ""): string[] {
  const out: string[] = [];
  for (const e of readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...listFiles(dir, r));
    else if (e.isFile() && !e.name.endsWith(".part") && e.name !== "GOT.txt") out.push(r);
  }
  return out;
}

/**
 * Pack a converted model folder into release parts in `outDir`. `onPart` is
 * called as each part is finished (the release workflow uploads it and may
 * delete it, and with `deleteSources` the files packed into it, to keep the
 * disk small). Returns the manifest text, also written to outDir.
 */
export async function packWeights(modelDir: string, outDir: string, opts: { id?: string; format?: string; limit?: number; deleteSources?: boolean; onPart?: (file: string, info: PartInfo) => Promise<void> | void; /** Goes between the format and ".partNN" (".s07" for shard 7). */ tag?: string; /** Prefix for part names in the manifest ("<release tag>/" when parts are spread over releases). */ where?: string; skipManifest?: boolean; /** Zip each part (gzip, built into Node and Bun): name ends .txt.gz. Default true. */ gzip?: boolean; /** Pack only files whose path passes. */ only?: (rel: string) => boolean } = {}): Promise<string> {
  const id = opts.id ?? SMALL_KIMI_ID, format = opts.format ?? RELEASE_FORMAT, limit = opts.limit ?? PART_LIMIT;
  const tag = opts.tag ?? "";
  mkdirSync(outDir, { recursive: true });
  // CONVERTED.txt goes last, so a folder is only marked done once everything is in.
  // Left out: what this computer made for itself (unpacked islands, states kept after reading someone's instructions).
  const own = (f: string) => path.basename(f) === "slot.bin" || f.split(/[\\/]/)[0] === "openings";
  const files = listFiles(modelDir).filter((f) => !own(f) && (!opts.only || opts.only(f))).sort((a, b) => (a === "CONVERTED.txt" ? 1 : b === "CONVERTED.txt" ? -1 : 0));
  const parts: PartInfo[] = [];
  let fd = -1, size = 0, hash = createHash("sha256"), inPart: string[] = [];
  const zip = opts.gzip !== false;
  const finish = async () => {
    if (fd < 0) return;
    closeSync(fd);
    const name = `${id}-${format}${tag}.part${String(parts.length + 1).padStart(2, "0")}.txt${zip ? ".gz" : ""}`;
    const info: PartInfo = { name, bytes: size, sha256: hash.digest("hex"), files: inPart.length };
    if (zip) {
      // Zip the finished part; the manifest records the zipped bytes and their hash.
      const tmp = path.join(outDir, "packing.tmp");
      await pipeline(createReadStream(tmp), createGzip({ level: 6 }), createWriteStream(path.join(outDir, name)));
      rmSync(tmp);
      const zh = createHash("sha256");
      for await (const c of createReadStream(path.join(outDir, name))) zh.update(c as Buffer);
      info.bytes = statSync(path.join(outDir, name)).size;
      info.sha256 = zh.digest("hex");
      info.unzipped = size;
    } else renameSync(path.join(outDir, "packing.tmp"), path.join(outDir, info.name));
    parts.push(info);
    if (opts.deleteSources) for (const f of inPart) rmSync(path.join(modelDir, f), { force: true });
    await opts.onPart?.(path.join(outDir, info.name), info);
    fd = -1; size = 0; hash = createHash("sha256"); inPart = [];
  };
  const put = (b: Buffer) => { writeSync(fd, b); hash.update(b); size += b.length; };
  for (const f of files) {
    const bytes = statSync(path.join(modelDir, f)).size;
    const head = Buffer.from(`file ${f} ${bytes}\n`);
    if (fd >= 0 && size + head.length + bytes + 1 > limit) await finish();
    if (fd < 0) fd = openSync(path.join(outDir, "packing.tmp"), "w");
    put(head);
    for await (const chunk of createReadStream(path.join(modelDir, f), { highWaterMark: 8 << 20 })) put(chunk as Buffer);
    put(Buffer.from("\n"));
    inPart.push(f);
  }
  await finish();
  const manifest = [`neuroclaw-weights-release 1`, `model ${id}`, `format ${format}`, ...parts.map((p) => `part ${opts.where ?? ""}${p.name} ${p.bytes} ${p.sha256} ${p.files}${p.unzipped ? ` ${p.unzipped}` : ""}`)].join("\n") + "\n";
  if (!opts.skipManifest) writeFileSync(path.join(outDir, manifestName(id, format)), manifest);
  return manifest;
}

export function parseManifest(text: string): PartInfo[] {
  if (!text.startsWith("neuroclaw-weights-release 1")) throw new Error("not a weights release manifest");
  return text.split("\n").filter((l) => l.startsWith("part ")).map((l) => {
    const [, name, bytes, sha256, files, unzipped] = l.split(" ");
    return { name, bytes: Number(bytes), sha256, files: Number(files), ...(unzipped ? { unzipped: Number(unzipped) } : {}) };
  });
}

/** Unpacks a stream of part bytes into `dir` as they arrive. */
class Unpacker {
  private head = "";
  private fd = -1;
  private left = 0;
  private file = "";
  private needNewline = false;
  constructor(private readonly dir: string, private readonly onFile?: (file: string) => void) {}

  push(chunk: Uint8Array): void {
    let at = 0;
    while (at < chunk.length) {
      if (this.needNewline) {
        if (chunk[at] !== 10) throw new Error(`${this.file}: damaged part (no newline after the file)`);
        this.needNewline = false; at++;
        continue;
      }
      if (this.fd >= 0) {
        const n = Math.min(this.left, chunk.length - at);
        writeSync(this.fd, chunk, at, n);
        this.left -= n; at += n;
        if (this.left === 0) this.close();
        continue;
      }
      const nl = chunk.indexOf(10, at);
      if (nl < 0) { this.head += Buffer.from(chunk.subarray(at)).toString("utf8"); return; }
      this.head += Buffer.from(chunk.subarray(at, nl)).toString("utf8");
      at = nl + 1;
      const m = /^file (.+) (\d+)$/.exec(this.head);
      this.head = "";
      if (!m) throw new Error("damaged part (bad file line)");
      const rel = m[1];
      if (rel.split("/").some((s) => s === ".." || s === "") || path.isAbsolute(rel)) throw new Error(`refusing path ${rel}`);
      this.file = path.join(this.dir, rel);
      mkdirSync(path.dirname(this.file), { recursive: true });
      this.fd = openSync(`${this.file}.part`, "w");
      this.left = Number(m[2]);
      if (this.left === 0) this.close();
    }
  }

  private close(): void {
    closeSync(this.fd);
    this.fd = -1;
    renameSync(`${this.file}.part`, this.file);
    this.needNewline = true;
    this.onFile?.(this.file);
  }

  end(): void {
    if (this.fd >= 0 || this.head) throw new Error("part ended in the middle of a file");
  }
}

export interface GetOptions {
  out: string;
  /** Which Kimi (default: the small one). */
  model?: KimiModelId;
  log?: (s: string) => void;
  /** Where the manifest and parts are: a release download URL folder or a local folder. Default: this repo's GitHub release. */
  from?: string;
  /** true: skip the release and convert from Moonshot's files. false: release only. Left out: release, else convert. */
  convert?: boolean;
  experts?: ExpertFormat | "auto";
  fetchImpl?: typeof fetch;
}

/** Get the small Kimi into `out`. Resolves with how it was got. */
export async function getSmallKimi(opts: GetOptions): Promise<{ how: "release" | "converted" | "already"; format: string }> {
  const log = opts.log ?? (() => {});
  const out = opts.out;
  if (existsSync(path.join(out, "CONVERTED.txt"))) return { how: "already", format: /experts (\w+)/.exec(readFileSync(path.join(out, "CONVERTED.txt"), "utf8"))?.[1] ?? "?" };
  const id = opts.model ?? SMALL_KIMI_ID;
  const info = KIMI_MODELS[id];
  // Shrink for this machine: the best of the model's release formats that the disk holds;
  // when none fits, convert smaller from Moonshot's own files.
  const pick = chooseExpertFormat(out, info.textBytes);
  log(pick.why);
  if (!pick.format) throw new Error(pick.why);
  // One release per model, at the best precision; the downloading machine shrinks the islands as they arrive.
  const released = RELEASE_FORMATS[id] ?? [RELEASE_FORMAT];
  const asked = opts.experts && opts.experts !== "auto" ? opts.experts : null;
  const target = asked ?? pick.format;
  const rank: ExpertFormat[] = ["mx4", "q8", "q4", "q2"];
  // Releases to try: the target itself, then the more precise ones, shrunk on arrival.
  const candidates = released.filter((f) => rank.indexOf(f) <= rank.indexOf(target)).sort((a, b) => (a === target ? -1 : b === target ? 1 : rank.indexOf(b) - rank.indexOf(a)));
  if (opts.convert !== true && candidates.length) {
    let lastErr: unknown = null;
    for (const relFormat of candidates) {
      const shrinkTo = relFormat !== target && (target === "q4" || target === "q2") ? target : null;
      try {
        if (shrinkTo) log(`downloading the ${relFormat} release and shrinking the islands to ${shrinkTo} as they arrive`);
        await fromRelease(out, id, opts, log, relFormat, shrinkTo, shrinkTo ? info.textBytes[shrinkTo] : 0);
        if (shrinkTo) writeFileSync(path.join(out, "CONVERTED.txt"), readFileSync(path.join(out, "CONVERTED.txt"), "utf8").replace(/experts \w+/, `experts ${shrinkTo}`));
        return { how: "release", format: shrinkTo ?? relFormat };
      } catch (err) {
        lastErr = err;
        log(`${relFormat} release not usable (${(err as Error).message})`);
      }
    }
    if (opts.from || opts.convert === false) throw lastErr; // a source asked for by name, or no converting: no quiet switch
    log("converting from Moonshot's files instead");
  } else if (opts.convert === false) throw new Error(`no release of ${id} fits this disk`);
  const experts = opts.experts && opts.experts !== "auto" ? opts.experts : pick.format === "q8" ? "q4" : pick.format;
  const r = await convertKimi({ out, model: id, experts, log });
  if (!r.done) throw new Error("conversion stopped before the end");
  return { how: "converted", format: experts };
}

/**
 * How long a download may go without a single byte before it is dropped and tried again, ms:
 * NEUROCLAW_DOWNLOAD_STALL_MS, default 60 s. A connection that stops sending without closing used to hang the first
 * prompt for ever (the reply waits for the model, and the model waited for the download).
 */
export function downloadStallMs(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.NEUROCLAW_DOWNLOAD_STALL_MS);
  return env.NEUROCLAW_DOWNLOAD_STALL_MS && Number.isFinite(n) && n >= 1000 ? n : 60_000;
}

/** An AbortController that fires when `poke` has not been called for `ms`; `stop` clears it. */
export function stallTimer(ms: number): { signal: AbortSignal; poke: () => void; stop: () => void } {
  const ac = new AbortController();
  let t: ReturnType<typeof setTimeout> | null = null;
  const poke = () => {
    if (t) clearTimeout(t);
    t = setTimeout(() => ac.abort(new Error(`no data for ${Math.round(ms / 1000)} s`)), ms);
    (t as { unref?: () => void }).unref?.();
  };
  poke();
  return { signal: ac.signal, poke, stop: () => { if (t) clearTimeout(t); t = null; } };
}

async function fromRelease(out: string, id: string, opts: GetOptions, log: (s: string) => void, format: string = RELEASE_FORMAT, shrinkTo: "q4" | "q2" | null = null, needBytes = 0): Promise<void> {
  const f = opts.fetchImpl ?? fetch;
  const base = opts.from ?? releaseUrl("", releaseTag(id, format)).replace(/\/$/, "");
  let stall: ReturnType<typeof stallTimer> | null = null;
  const get = async (name: string): Promise<Response | Buffer> => {
    if (!/^https?:\/\//.test(base)) return readFileSync(path.join(base, name));
    // "tag/file": a part kept in another release of the same repo (one release holds at most 1000 files)
    const url = name.includes("/") ? `${base.replace(/\/[^/]+$/, "")}/${name}` : `${base}/${name}`;
    stall?.stop();
    stall = stallTimer(downloadStallMs());
    const res = await f(url, { redirect: "follow", signal: stall.signal });
    if (!res.ok || !res.body) throw new Error(`${name}: HTTP ${res.status}`);
    return res;
  };
  const m = await get(manifestName(id, format));
  const parts = parseManifest(Buffer.isBuffer(m) ? m.toString("utf8") : await m.text());
  if (parts.length === 0) throw new Error("the release has no parts");
  const total = parts.reduce((a, p) => a + p.bytes, 0);
  let dir = path.resolve(out);
  while (!existsSync(dir) && path.dirname(dir) !== dir) dir = path.dirname(dir);
  const st = statfsSync(dir);
  const need = needBytes || (parts.reduce((a, p) => a + (p.unzipped ?? p.bytes), 0));
  if (Number(st.bavail) * Number(st.bsize) < need * 1.05) throw new Error(`needs ${(need / 1e9).toFixed(1)} GB free`);
  mkdirSync(out, { recursive: true });
  const gotFile = path.join(out, "GOT.txt");
  const got = new Set(existsSync(gotFile) ? readFileSync(gotFile, "utf8").split("\n").filter(Boolean) : []);
  let done = parts.filter((p) => got.has(p.sha256)).reduce((a, p) => a + p.bytes, 0);
  const t0 = Date.now();
  for (const p of parts) {
    if (got.has(p.sha256)) continue;
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await get(p.name);
        const un = new Unpacker(out, shrinkTo ? (file) => {
          // Quantize on download: islands get the size this machine holds as they land.
          if (/[\\/]islands[\\/]/.test(file) && /(gate|up|down)\.txt$/.test(file)) requantizeMatrixFile(file, shrinkTo);
        } : undefined);
        const hash = createHash("sha256");
        let n = 0, lastLog = 0;
        // A zipped part is unzipped as it arrives (streamed, so memory stays small).
        const body: AsyncIterable<Uint8Array> | Iterable<Uint8Array> = Buffer.isBuffer(res) ? [res] : (res.body as unknown as AsyncIterable<Uint8Array>);
        async function* counted() {
          for await (const c of body) {
            stall?.poke();
            hash.update(c); n += c.length;
            if (n - lastLog > 200e6) { lastLog = n; log(`${p.name}: ${((done + n) / total * 100).toFixed(0)}% of ${(total / 1e9).toFixed(1)} GB (${((done + n) / 1e6 / ((Date.now() - t0) / 1000 + 1e-3)).toFixed(0)} MB/s)`); }
            yield c;
          }
        }
        const sink = async (src: AsyncIterable<Uint8Array>) => { for await (const c of src) un.push(c); };
        try {
          if (p.name.endsWith(".gz")) await pipeline(counted, createGunzip(), sink);
          else await sink(counted());
        } catch (err) {
          throw new Error(`${p.name} arrived damaged (${(err as Error).message})`);
        }
        stall?.stop();
        un.end();
        if (n !== p.bytes || hash.digest("hex") !== p.sha256) throw new Error(`${p.name} arrived damaged`);
        break;
      } catch (err) {
        stall?.stop();
        if (attempt >= 4) throw err;
        log(`${(err as Error).message}; trying again (${attempt}/3)`);
        await new Promise((r) => setTimeout(r, 2000 * attempt));
      }
    }
    got.add(p.sha256);
    writeFileSync(gotFile, [...got].join("\n") + "\n");
    done += p.bytes;
    log(`${p.name} done (${(done / 1e9).toFixed(1)} of ${(total / 1e9).toFixed(1)} GB)`);
  }
  if (!existsSync(path.join(out, "CONVERTED.txt"))) throw new Error("the release did not hold a finished model");
}

/**
 * Get the best Kimi this machine holds: for each of GET_MODELS in turn, take
 * its GitHub release when the disk holds it at 4 bits. The last one (the
 * small Kimi) is got whatever happens, shrunk if it must be.
 * `root` is the folder the models live in (one folder per model).
 */
export async function getBestKimi(root: string, opts: Omit<GetOptions, "out" | "model"> & { /** A models folder in memory, used when the disk has no room for any Kimi. */ ramRoot?: string } = {}): Promise<{ model: KimiModelId; how: string; format: string; dir: string }> {
  const log = opts.log ?? (() => {});
  if (opts.ramRoot) {
    const { ramRoot, ...rest } = opts;
    const small = GET_MODELS[GET_MODELS.length - 1];
    const here = GET_MODELS.some((id) => existsSync(path.join(root, id, "CONVERTED.txt")));
    if (!here && !chooseExpertFormat(path.join(root, small), KIMI_MODELS[small].textBytes).format) {
      const mem = chooseExpertFormat(path.join(ramRoot, small), KIMI_MODELS[small].textBytes);
      if (mem.format || existsSync(path.join(ramRoot, small, "CONVERTED.txt"))) {
        log("no room on the disk: downloading Kimi into memory for this run only");
        return getBestKimi(ramRoot, rest);
      }
      log(`no room on the disk, and in memory: ${mem.why}`);
    }
  }
  for (const id of GET_MODELS) {
    const dir = path.join(root, id);
    const last = id === GET_MODELS[GET_MODELS.length - 1];
    if (!last) {
      if (existsSync(path.join(dir, "CONVERTED.txt"))) return { model: id, how: "already", format: "?", dir };
      const pick = chooseExpertFormat(dir, KIMI_MODELS[id].textBytes);
      if (pick.format !== "q8" && pick.format !== "q4") { log(`${KIMI_MODELS[id].title}: ${pick.why}; trying a smaller Kimi`); continue; }
    }
    try {
      const r = await getSmallKimi({ ...opts, out: dir, model: id, convert: last ? opts.convert : false });
      return { model: id, ...r, dir };
    } catch (err) {
      if (last) throw err;
      log(`${KIMI_MODELS[id].title}: ${(err as Error).message}; trying a smaller Kimi`);
    }
  }
  throw new Error("no Kimi could be got");
}
