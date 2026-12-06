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
import { closeSync, createReadStream, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, statfsSync, writeFileSync, writeSync } from "node:fs";
import path from "node:path";
import { KIMI_MODELS, chooseExpertFormat, convertKimi, type ExpertFormat } from "./kimi-convert.js";

export const SMALL_KIMI_ID = "moonlight-16b";
/** The format shipped in the GitHub release: 4-bit islands, the best quality that packs into a handful of parts. */
export const RELEASE_FORMAT: ExpertFormat = "q4";
export const RELEASE_TAG = `ai-${SMALL_KIMI_ID}-${RELEASE_FORMAT}`;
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

export interface PartInfo { name: string; bytes: number; sha256: string; files: number }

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
export async function packWeights(modelDir: string, outDir: string, opts: { id?: string; format?: string; limit?: number; deleteSources?: boolean; onPart?: (file: string, info: PartInfo) => Promise<void> | void } = {}): Promise<string> {
  const id = opts.id ?? SMALL_KIMI_ID, format = opts.format ?? RELEASE_FORMAT, limit = opts.limit ?? PART_LIMIT;
  mkdirSync(outDir, { recursive: true });
  // CONVERTED.txt goes last, so a folder is only marked done once everything is in.
  const files = listFiles(modelDir).sort((a, b) => (a === "CONVERTED.txt" ? 1 : b === "CONVERTED.txt" ? -1 : 0));
  const parts: PartInfo[] = [];
  let fd = -1, size = 0, hash = createHash("sha256"), inPart: string[] = [];
  const finish = async () => {
    if (fd < 0) return;
    closeSync(fd);
    const info: PartInfo = { name: `${id}-${format}.part${String(parts.length + 1).padStart(2, "0")}.txt`, bytes: size, sha256: hash.digest("hex"), files: inPart.length };
    renameSync(path.join(outDir, "packing.tmp"), path.join(outDir, info.name));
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
  const manifest = [`neuroclaw-weights-release 1`, `model ${id}`, `format ${format}`, ...parts.map((p) => `part ${p.name} ${p.bytes} ${p.sha256} ${p.files}`)].join("\n") + "\n";
  writeFileSync(path.join(outDir, manifestName(id, format)), manifest);
  return manifest;
}

export function parseManifest(text: string): PartInfo[] {
  if (!text.startsWith("neuroclaw-weights-release 1")) throw new Error("not a weights release manifest");
  return text.split("\n").filter((l) => l.startsWith("part ")).map((l) => {
    const [, name, bytes, sha256, files] = l.split(" ");
    return { name, bytes: Number(bytes), sha256, files: Number(files) };
  });
}

/** Unpacks a stream of part bytes into `dir` as they arrive. */
class Unpacker {
  private head = "";
  private fd = -1;
  private left = 0;
  private file = "";
  private needNewline = false;
  constructor(private readonly dir: string) {}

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
  }

  end(): void {
    if (this.fd >= 0 || this.head) throw new Error("part ended in the middle of a file");
  }
}

export interface GetOptions {
  out: string;
  log?: (s: string) => void;
  /** Where the manifest and parts are: a release download URL folder or a local folder. Default: this repo's GitHub release. */
  from?: string;
  /** Skip the release and convert from Moonshot's files (or when the release is missing). */
  convert?: boolean;
  experts?: ExpertFormat | "auto";
  fetchImpl?: typeof fetch;
}

/** Get the small Kimi into `out`. Resolves with how it was got. */
export async function getSmallKimi(opts: GetOptions): Promise<{ how: "release" | "converted" | "already"; format: string }> {
  const log = opts.log ?? (() => {});
  const out = opts.out;
  if (existsSync(path.join(out, "CONVERTED.txt"))) return { how: "already", format: /experts (\w+)/.exec(readFileSync(path.join(out, "CONVERTED.txt"), "utf8"))?.[1] ?? "?" };
  const info = KIMI_MODELS[SMALL_KIMI_ID];
  // Shrink for this machine: the release is 4-bit; a disk that cannot hold it converts smaller from the source.
  const pick = chooseExpertFormat(out, info.textBytes);
  log(pick.why);
  if (!pick.format) throw new Error(pick.why);
  const wantSmaller = opts.experts && opts.experts !== "auto" ? opts.experts !== RELEASE_FORMAT : pick.format === "q2";
  if (!opts.convert && !wantSmaller) {
    try {
      await fromRelease(out, opts, log);
      return { how: "release", format: RELEASE_FORMAT };
    } catch (err) {
      if (opts.from) throw err; // a source that was asked for by name: no quiet switch to another
      log(`release not usable (${(err as Error).message}); converting from Moonshot's files instead`);
    }
  }
  const experts = opts.experts && opts.experts !== "auto" ? opts.experts : pick.format === "q8" ? "q4" : pick.format;
  const r = await convertKimi({ out, model: SMALL_KIMI_ID, experts, log });
  if (!r.done) throw new Error("conversion stopped before the end");
  return { how: "converted", format: experts };
}

async function fromRelease(out: string, opts: GetOptions, log: (s: string) => void): Promise<void> {
  const f = opts.fetchImpl ?? fetch;
  const base = opts.from ?? releaseUrl("").replace(/\/$/, "");
  const get = async (name: string): Promise<Response | Buffer> => {
    if (!/^https?:\/\//.test(base)) return readFileSync(path.join(base, name));
    const res = await f(`${base}/${name}`, { redirect: "follow" });
    if (!res.ok || !res.body) throw new Error(`${name}: HTTP ${res.status}`);
    return res;
  };
  const m = await get(manifestName());
  const parts = parseManifest(Buffer.isBuffer(m) ? m.toString("utf8") : await m.text());
  if (parts.length === 0) throw new Error("the release has no parts");
  const total = parts.reduce((a, p) => a + p.bytes, 0);
  let dir = path.resolve(out);
  while (!existsSync(dir) && path.dirname(dir) !== dir) dir = path.dirname(dir);
  const st = statfsSync(dir);
  if (Number(st.bavail) * Number(st.bsize) < total * 1.05) throw new Error(`needs ${(total / 1e9).toFixed(1)} GB free`);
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
        const un = new Unpacker(out);
        const hash = createHash("sha256");
        let n = 0, lastLog = 0;
        const eat = (c: Uint8Array) => {
          hash.update(c); un.push(c); n += c.length;
          if (n - lastLog > 200e6) { lastLog = n; log(`${p.name}: ${((done + n) / total * 100).toFixed(0)}% of ${(total / 1e9).toFixed(1)} GB (${((done + n) / 1e6 / ((Date.now() - t0) / 1000 + 1e-3)).toFixed(0)} MB/s)`); }
        };
        if (Buffer.isBuffer(res)) eat(res);
        else for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) eat(c);
        un.end();
        if (n !== p.bytes || hash.digest("hex") !== p.sha256) throw new Error(`${p.name} arrived damaged`);
        break;
      } catch (err) {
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
