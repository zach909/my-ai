/**
 * Finds, builds when needed, and loads the Rust kernels (`native/addon/lib.rs`,
 * a Node-API addon that Node and Bun both load). Phase 1 of moving the hot
 * paths from TypeScript to Rust: the 8-bit matmul. Standard-library Rust only,
 * compiled with plain `rustc` (no crates, no Cargo, nothing downloaded).
 *
 * - Built once into native/target/neuroclaw-<platform>-<arch>.node, and again
 *   whenever a source file is newer than it.
 * - No rustc, a failed build or a failed load: returns null, and the open
 *   model keeps using the WebAssembly kernel exactly as before.
 * - NEUROCLAW_NATIVE=off, or native=off in NEUROCLAW_HARDWARE (../hardware-flags.ts), never loads it. NEUROCLAW_NATIVE_ADDON=<file> loads
 *   that file instead (a prebuilt copy).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { meshThreads, nativeOff } from "../hardware-flags.js";

export interface NativeAddon {
  kind(): string;
  /** The most threads the mesh's loops may use (native/hyper.rs); missing in addons built before it. */
  setMeshThreads?(n: number): void;
  matmul(mem: Uint8Array, w: number, s: number, xq: number, xs: number, y: number, rows: number, cols: number, ntok: number, ystride: number): void;
  /** Fused gate+up+silu+quantize for rows i0..i1 (native/fused.rs); missing in addons built before it. */
  swigluQ8?(mem: Uint8Array, w: number, s: number, xq: number, xs: number, ffn: number, cols: number, ntok: number, aq: number, as: number, i0: number, i1: number): void;
  /** out += the rows of an 8-bit matrix, each weighed by its number in g, for `count` sums at once (native/grad.rs); missing in addons built before it. */
  addRows?(mem: Uint8Array, w: number, s: number, g: Float32Array, out: Float32Array, count: number): void;
}

let cached: NativeAddon | null | undefined;
let lastError = "";

/** Why the addon is not in use, when it is not (for the status line and tests). */
export function nativeAddonError(): string {
  return lastError;
}

/** The repo folder holding native/addon/lib.rs, searched upward from this file. */
export function nativeRoot(): string | null {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i++) {
    if (existsSync(path.join(dir, "native", "addon", "lib.rs"))) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

export function addonPath(root: string): string {
  return path.join(root, "native", "target", `neuroclaw-${process.platform}-${process.arch}.node`);
}

function newest(dir: string): number {
  let t = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "target") t = Math.max(t, newest(p)); }
    else if (e.name.endsWith(".rs")) t = Math.max(t, statSync(p).mtimeMs);
  }
  return t;
}

/** Compile the addon with rustc. Returns an error message, or "" on success. */
export function buildNativeAddon(root: string): string {
  const out = addonPath(root);
  mkdirSync(path.dirname(out), { recursive: true });
  // Built under a temporary name and renamed, so a second process loading at
  // the same moment never sees half a file.
  const tmp = `${out}.${process.pid}.${Date.now()}.tmp`;
  const r = spawnSync("rustc", [
    "--edition", "2021", "--crate-type", "cdylib", "--crate-name", "neuroclaw",
    "-O", "-C", "panic=abort", "-C", "strip=symbols",
    path.join(root, "native", "addon", "lib.rs"), "-o", tmp,
  ], { encoding: "utf8", timeout: 180_000 });
  if (r.error || r.status !== 0) {
    rmSync(tmp, { force: true });
    if (r.error) return `rustc not available (${r.error.message})`;
    return `rustc failed: ${(r.stderr || "").trim().split("\n").slice(-6).join(" | ")}`;
  }
  renameSync(tmp, out);
  return "";
}

/** The addon, or null (see the file comment). Loaded once per thread. */
export function loadNativeAddon(): NativeAddon | null {
  if (cached !== undefined) return cached;
  cached = null;
  const off = nativeOff();
  if (off) { lastError = `turned off (${off})`; return null; }
  // The phone's bundle has no addons (and a read-only app folder).
  if (typeof process.dlopen !== "function") { lastError = "this runtime cannot load addons"; return null; }
  try {
    cached = findBuildAndLoad();
  } catch (e) {
    // Anything at all going wrong (a read-only folder, a full disk) means the
    // TypeScript and WebAssembly code runs, never that the app fails.
    lastError = `native kernels unavailable: ${(e as Error).message}`;
    cached = null;
  }
  return cached;
}


function findBuildAndLoad(): NativeAddon | null {
  let file = process.env.NEUROCLAW_NATIVE_ADDON || "";
  if (!file) {
    const root = nativeRoot();
    if (!root) { lastError = "native/ sources not found"; return null; }
    file = addonPath(root);
    const stale = !existsSync(file) || statSync(file).mtimeMs < newest(path.join(root, "native"));
    if (stale) {
      const err = buildNativeAddon(root);
      if (err) { lastError = err; return null; }
    }
  }
  try {
    // process.dlopen is how require() loads an addon; called directly so this
    // file needs no node:module (the phone bundle has none, and no addon).
    const holder = { exports: {} as unknown };
    process.dlopen(holder as { exports: unknown } & NodeJS.Module, file);
    const addon = holder.exports as NativeAddon;
    if (typeof addon.matmul !== "function" || typeof addon.kind !== "function") throw new Error("missing exports");
    const threads = meshThreads();
    if (threads) addon.setMeshThreads?.(threads);
    lastError = "";
    return addon;
  } catch (e) {
    lastError = `could not load ${file}: ${(e as Error).message}`;
    return null;
  }
}
