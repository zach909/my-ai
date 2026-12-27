/**
 * The other half of runtime-engine.ts: the program that runs inside the small Bun engine it starts. One request a line
 * comes in as JSON, one answer a line goes out. It reads, converts and measures code; it never runs any of it. It ends
 * when its input closes, so it cannot outlive NeuroClaw. Bun and Node built-ins and this repo only.
 */
import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { isBuiltin } from "node:module";
import os from "node:os";
import path from "node:path";
import { loadProgram } from "./program-file.js";

/** The parts of Bun used here (the repo has no types for Bun, and takes none in). */
interface BunApi {
  version: string;
  resolveSync(name: string, from: string): string;
  gc(force: boolean): void;
  Transpiler: new (o: object) => { transformSync(code: string): string; scanImports(code: string): Array<{ path: string; kind: string }> };
  build(o: object): Promise<{ success: boolean; logs: unknown[]; outputs: Array<{ kind: string; size: number; arrayBuffer(): Promise<ArrayBuffer> }> }>;
}
const bun = (globalThis as unknown as { Bun: BunApi }).Bun;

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

const loaderFor = (file: string): string => { const e = path.extname(file).slice(1).toLowerCase().replace(/^[cm](?=[jt]s$)/, ""); return ["ts", "tsx", "jsx", "js"].includes(e) ? e : "ts"; };

/** Macros are off everywhere: a macro is code that would run while it is being converted. */
const transpiler = (loader: string) => new bun.Transpiler({ loader, target: "bun", macro: false });

function readCode(file: string): string {
  if (statSync(file).size > MAX_CODE) throw new Error(`${file} is over ${MAX_CODE / MB} MB.`);
  return readFileSync(file, "utf8");
}

async function transpile(a: { path?: string; code?: string; loader?: string }) {
  const code = a.path ? readCode(a.path) : String(a.code ?? "");
  const loader = a.loader ?? (a.path ? loaderFor(a.path) : "ts");
  const t0 = performance.now();
  const js = transpiler(loader).transformSync(code);
  const t1 = performance.now();
  // The bytecode is made from the converted text, which holds no macros, with every import left alone.
  const dir = mkdtempSync(path.join(os.tmpdir(), "nc-bytecode-"));
  try {
    const entry = path.join(dir, "code.js");
    writeFileSync(entry, js);
    const r = await bun.build({ entrypoints: [entry], target: "bun", format: "cjs", bytecode: true, external: ["*"], throw: false });
    const out = r.outputs.find((o) => o.kind === "bytecode");
    if (!r.success || !out) throw new Error(`The code was converted but no bytecode came out: ${r.logs.map(String).join("; ") || "no reason given"}`);
    return { loader, bytesIn: Buffer.byteLength(code), js, bytecode: out.size, transpileMs: t1 - t0, bytecodeMs: performance.now() - t1 };
  } finally { rmSync(dir, { recursive: true, force: true }); }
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

function find(name: string, dir: string): Found {
  if (isBuiltin(name) || name === "bun" || name.startsWith("bun:")) return { name, kind: "built-in" };
  const key = `${dir}\0${name}`, known = links.get(key);
  if (known?.path) { try { statSync(known.path); cacheHits++; return known; } catch { links.delete(key); } }
  let r: Found;
  try {
    const at = bun.resolveSync(name, dir);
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
    try { names = transpiler(loaderFor(file)).scanImports(readCode(file)).map((i) => i.path); }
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

const OPS: Record<string, (a: any) => unknown> = {
  info: () => ({ engine: "JavaScriptCore", runtime: `Bun ${bun.version}`, webkit: process.versions.webkit, allocator: `mimalloc ${String(process.versions.mimalloc ?? "").slice(0, 12)}`, pid: process.pid, ...memory() }),
  load: async (a: { path: string }) => {
    const p = await loadProgram(a.path, Math.max(1, room()));
    const b = keep(`program ${a.path}`, p.bytes.length, () => p.bytes);
    return { block: b.id, bytes: b.bytes, sha256: p.sha256, ms: p.ms, info: p.info };
  },
  transpile,
  memory: () => memory(),
  // Filled, not only asked for: the system hands out memory only once it is written to.
  allocate: (a: { bytes: number; what?: string }) => { const b = keep(a.what || "block", a.bytes, () => Buffer.alloc(a.bytes, 0xaa)); return { block: b.id, ...memory() }; },
  free: (a: { block: number }) => { if (!blocks.delete(a.block)) throw new Error(`There is no block ${a.block}.`); bun.gc(true); return memory(); },
  collect: () => { const before = process.memoryUsage().rss; bun.gc(true); return { before, ...memory() }; },
  resolve,
};

const errorText = (e: unknown): string => {
  const x = e as { message?: string; line?: number; column?: number; errors?: Array<{ message?: string; position?: { line: number; column: number } }>; position?: { line: number; column: number } };
  const first = x?.errors?.[0] ?? x, at = first?.position;
  return `${first?.message ?? String(e)}${at ? ` (line ${at.line}, column ${at.column})` : ""}`;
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
