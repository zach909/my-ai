/**
 * The other half of runtime-engine.ts: the program that runs inside the small engine it starts. One request a line
 * comes in as JSON, one answer a line goes out. It reads, converts and measures code; it never runs any of it. It ends
 * when its input closes, so it cannot outlive NeuroClaw. Node built-ins and this repo only.
 */
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createInterface } from "node:readline";
import { createRequire, isBuiltin } from "node:module";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { CodeMistake, importedNames, plainJavaScript, type Loader } from "./plain-javascript.js";
import { loadProgram } from "./program-file.js";

const MB = 1024 * 1024;
export const MAX_CODE = 5 * MB;
const MAX_HELD = 512 * MB, MAX_BLOCKS = 64, MAX_FILES = 500;
const SCRIPT = /\.([cm]?[jt]s|[jt]sx)$/i;

interface Block { id: number; what: string; bytes: number; at: number; data: Buffer }
const blocks = new Map<number, Block>();
let nextBlock = 1;
const held = (): number => [...blocks.values()].reduce((n, b) => n + b.bytes, 0);

/** What more may be held: half of the free memory at most, so the rest of the computer keeps working. */
function room(): number { return Math.max(0, Math.min(MAX_HELD - held(), Math.floor(os.freemem() / 2))); }

function keep(what: string, bytes: number, make: () => Buffer): Block {
  if (blocks.size >= MAX_BLOCKS) throw new Error(`${MAX_BLOCKS} blocks are held already; free one first.`);
  if (bytes > room()) throw new Error(`There is room for ${Math.floor(room() / MB)} MB more here, not ${Math.ceil(bytes / MB)} MB. Free a block first.`);
  const b: Block = { id: nextBlock++, what, bytes, at: Date.now(), data: make() };
  blocks.set(b.id, b);
  return b;
}
const shown = () => [...blocks.values()].map(({ data: _data, ...b }) => b);

function memory() {
  const m = process.memoryUsage();
  return { rss: m.rss, heapUsed: m.heapUsed, heapTotal: m.heapTotal, held: held(), blocks: shown(), free: os.freemem(), total: os.totalmem(), room: room() };
}

const loaderFor = (file: string): Loader => { const e = path.extname(file).slice(1).toLowerCase().replace(/^[cm](?=[jt]s$)/, ""); return (["ts", "tsx", "jsx", "js"].includes(e) ? e : "ts") as Loader; };

/** V8's bytecode for the code, made without running it: as a module, or as a script when it only reads as one. */
function bytecodeOf(js: string): Buffer {
  const Module = (vm as unknown as { SourceTextModule: new (code: string, o: object) => { createCachedData(): Buffer } }).SourceTextModule;
  try { return new Module(js, { identifier: "code" }).createCachedData(); } catch (e) {
    try { return new vm.Script(js, { filename: "code" }).createCachedData(); } catch { /* the first error says more */ }
    const line = /^code:(\d+)/.exec(String((e as Error).stack));
    throw new CodeMistake((e as Error).message, line ? Number(line[1]) : undefined);
  }
}

function readCode(file: string): string {
  if (statSync(file).size > MAX_CODE) throw new Error(`${file} is over ${MAX_CODE / MB} MB.`);
  return readFileSync(file, "utf8");
}

function transpile(a: { path?: string; code?: string; loader?: Loader }) {
  const code = a.path ? readCode(a.path) : String(a.code ?? "");
  const loader = a.loader ?? (a.path ? loaderFor(a.path) : "ts");
  const t0 = performance.now();
  const js = plainJavaScript(code, loader);
  const t1 = performance.now();
  const bytecode = bytecodeOf(js).length;
  return { loader, bytesIn: Buffer.byteLength(code), js, bytecode, transpileMs: t1 - t0, bytecodeMs: performance.now() - t1 };
}

// ── modules ──

interface Found { name: string; kind: "built-in" | "package" | "file" | "missing"; path?: string; version?: string }
/** Where a name leads from a folder. Kept until the engine stops or the file found is gone. */
const links = new Map<string, Found>();
let cacheHits = 0;

function versionOf(file: string): string | undefined {
  for (let d = path.dirname(file); d !== path.dirname(d); d = path.dirname(d)) {
    try { const p = JSON.parse(readFileSync(path.join(d, "package.json"), "utf8")); if (p.version) return String(p.version); } catch { /* further up */ }
    if (path.basename(path.dirname(d)) === "node_modules") return undefined;
  }
  return undefined;
}

const isFile = (f: string): boolean => { try { return statSync(f).isFile(); } catch { return false; } };
/** The file a name stands for, the way a TypeScript project means it: endings may be left out, and .js may mean .ts. */
function locate(name: string, dir: string): string {
  if (name.startsWith("file:")) name = new URL(name).pathname;
  if (/^\.{0,2}(\/|$)/.test(name) || path.isAbsolute(name)) {
    const at = path.resolve(dir, name), ends = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json"];
    const hit = [at, at.replace(/\.([cm]?)js(x?)$/, ".$1ts$2"), ...ends.map((e) => at + e), ...ends.map((e) => path.join(at, `index${e}`))].find(isFile);
    if (hit) return realpathSync(hit);
    throw new Error("missing");
  }
  const from = createRequire(path.join(dir, "code.js"));
  try { return from.resolve(name); } catch (e) {
    // A package for `import` only: its folder says what file that is.
    const pkg = name.split("/").slice(0, name.startsWith("@") ? 2 : 1).join("/");
    for (const place of from.resolve.paths(name) ?? []) {
      const home = path.join(place, pkg), about = path.join(home, "package.json");
      if (!existsSync(about)) continue;
      const p = JSON.parse(readFileSync(about, "utf8"));
      const pick = (x: any): string | undefined => typeof x === "string" ? x : Array.isArray(x) ? x.map(pick).find(Boolean) : x && typeof x === "object" ? pick(x.node) ?? pick(x.import) ?? pick(x.default) : undefined;
      const sub = name === pkg ? "." : `.${name.slice(pkg.length)}`;
      const file = pick(p.exports?.[sub] ?? (sub === "." && !p.exports?.["."] ? p.exports : undefined)) ?? (sub === "." ? p.module ?? p.main : undefined);
      if (file && isFile(path.join(home, file))) return realpathSync(path.join(home, file));
    }
    throw e;
  }
}

function find(name: string, dir: string): Found {
  if (isBuiltin(name)) return { name, kind: "built-in" };
  const key = `${dir}\0${name}`, known = links.get(key);
  if (known?.path) { try { statSync(known.path); cacheHits++; return known; } catch { links.delete(key); } }
  let r: Found;
  try {
    const at = locate(name, dir);
    const pkg = at.includes(`${path.sep}node_modules${path.sep}`);
    r = { name, kind: pkg ? "package" : "file", path: at, ...(pkg ? { version: versionOf(at) } : {}) };
    links.set(key, r);
  } catch { r = { name, kind: "missing" }; }
  return r;
}

/** One name, or everything a file brings in: its own files are followed (inside `root`), packages are found but not entered. */
function resolve(a: { path?: string; name?: string; from?: string; root?: string }) {
  cacheHits = 0;
  if (a.name) return { modules: [find(a.name, a.from ?? process.cwd())], files: 0, cached: cacheHits, cut: false };
  const root = realpathSync(a.root ?? path.dirname(a.path!));
  const inside = (f: string) => f === root || f.startsWith(root + path.sep);
  const modules = new Map<string, Found>(), done = new Set<string>(), queue = [a.path!];
  while (queue.length && done.size < MAX_FILES) {
    const file = queue.shift()!;
    if (done.has(file)) continue;
    done.add(file);
    let names: string[];
    try { names = importedNames(plainJavaScript(readCode(file), loaderFor(file))); }
    catch (e) { if (file === a.path) throw e; continue; } // one file that cannot be read leaves the rest
    for (const name of names) {
      const m = find(name, path.dirname(file));
      modules.set(m.path ?? m.name, m);
      if (m.kind === "file" && SCRIPT.test(m.path!) && inside(realpathSync(m.path!))) queue.push(m.path!);
    }
  }
  return { modules: [...modules.values()], files: done.size, cached: cacheHits, cut: queue.length > 0 };
}

// ── requests ──

/** Node is started with --expose-gc, which puts this there. */
async function collectGarbage(): Promise<void> {
  const gc = (globalThis as { gc?(): void }).gc;
  // Newer versions of V8 give a freed block back to the system a moment later, on another thread; the second pass waits for that.
  for (let i = 0; i < 2; i++) { gc?.(); await new Promise((done) => setTimeout(done, 20)); }
}

const OPS: Record<string, (a: any) => unknown> = {
  info: () => ({ engine: `V8 ${process.versions.v8}`, runtime: `Node ${process.versions.node}`, allocator: "V8's own, beside the system's", pid: process.pid, ...memory() }),
  load: async (a: { path: string }) => {
    const p = await loadProgram(a.path, Math.max(1, room()));
    const b = keep(`program ${a.path}`, p.bytes.length, () => p.bytes);
    return { block: b.id, bytes: b.bytes, sha256: p.sha256, ms: p.ms, info: p.info };
  },
  transpile,
  memory: () => memory(),
  // Filled, not only asked for: the system hands out memory only once it is written to.
  allocate: (a: { bytes: number; what?: string }) => { const b = keep(a.what || "block", a.bytes, () => Buffer.alloc(a.bytes, 0xaa)); return { block: b.id, ...memory() }; },
  free: async (a: { block: number }) => { if (!blocks.delete(a.block)) throw new Error(`There is no block ${a.block}.`); await collectGarbage(); return memory(); },
  collect: async () => { const before = process.memoryUsage().rss; await collectGarbage(); return { before, ...memory() }; },
  resolve,
};

const errorText = (e: unknown): string => {
  const x = e as { message?: string; line?: number; column?: number };
  return `${x?.message ?? String(e)}${x?.line ? ` (line ${x.line}${x.column ? `, column ${x.column}` : ""})` : ""}`;
};

let last: Promise<void> = Promise.resolve();
createInterface({ input: process.stdin }).on("line", (line) => {
  last = last.then(async () => {
    let id: number | null = null;
    try {
      const m = JSON.parse(line) as { id: number; op: string; args?: unknown };
      id = m.id;
      const op = Object.keys(OPS).includes(m.op) ? OPS[m.op] : null;
      if (!op) throw new Error(`no such request: ${m.op}`);
      process.stdout.write(`${JSON.stringify({ id, ok: true, value: await op(m.args ?? {}) })}\n`);
    } catch (e) { process.stdout.write(`${JSON.stringify({ id, ok: false, error: errorText(e) })}\n`); }
  });
}).on("close", () => { void last.then(() => process.exit(0)); });
