/**
 * Alternative-component flags (docs/ALT_COMPONENTS.md).
 *
 * Each flag swaps one part NeuroClaw shares with mainstream AI systems
 * (softmax, Adam, back-propagation, cosine retrieval, 8-bit weights, ...)
 * for a published alternative. Every flag is OFF by default.
 *
 * Where a flag's value comes from, highest first:
 *   1. NEUROCLAW_ALT_<NAME>=on|off  (also 1/0, true/false, yes/no)
 *   2. NEUROCLAW_ALT_ALL=on|off     (every flag at once)
 *   3. config/alt-components.json   ("enabled")
 *   4. off
 * A parameter: NEUROCLAW_ALT_<NAME>_<PARAM>=<number>, else the config's
 * "params", else the default the caller gives.
 *
 * The config file is found by NEUROCLAW_ALT_CONFIG, or by walking up from
 * this module to the repo's config/ folder. A missing or broken file means
 * every flag is off; it never throws. The environment is read on every call
 * (cheap) so tests and the running app can flip a flag without a restart.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ALT_FLAGS = [
  "MINP_SAMPLING",
  "SINK_WINDOW_KV",
  "DYNAMIC_MOE_ROUTING",
  "LUT_SILU",
  "TERNARY_WEIGHTS",
  "SPARSEMAX",
  "DFA",
  "LION",
  "SIMHASH_RETRIEVAL",
  "DYT_NORM",
  "LINEAR_ATTENTION",
  "ALIBI_POSITIONS",
  "MATMUL_FREE",
  "VSA_EMBEDDING",
] as const;

export type AltFlag = (typeof ALT_FLAGS)[number];

interface FlagEntry { enabled?: boolean; status?: string; replaces?: string; params?: Record<string, number> }
interface AltConfig { flags: Partial<Record<AltFlag, FlagEntry>> }

let cached: { file: string | null; config: AltConfig } | null = null;

function findConfigFile(): string | null {
  const fromEnv = process.env.NEUROCLAW_ALT_CONFIG;
  if (fromEnv) return existsSync(fromEnv) ? fromEnv : null;
  let dir: string;
  try { dir = path.dirname(fileURLToPath(import.meta.url)); } catch { return null; }
  for (let i = 0; i < 8; i++) {
    const f = path.join(dir, "config", "alt-components.json");
    if (existsSync(f)) return f;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

function config(): AltConfig {
  const want = process.env.NEUROCLAW_ALT_CONFIG ?? "";
  if (cached && (want === "" || cached.file === want)) return cached.config;
  const file = findConfigFile();
  let cfg: AltConfig = { flags: {} };
  if (file) {
    try {
      const raw = JSON.parse(readFileSync(file, "utf8"));
      if (raw && typeof raw === "object" && raw.flags && typeof raw.flags === "object") cfg = { flags: raw.flags };
    } catch { /* broken file: every flag off */ }
  }
  cached = { file, config: cfg };
  return cfg;
}

/** Forget the cached config file (tests that point NEUROCLAW_ALT_CONFIG somewhere else). */
export function resetAltConfigCache(): void { cached = null; }

function parseSwitch(v: string | undefined): boolean | null {
  if (v === undefined) return null;
  const s = v.trim().toLowerCase();
  if (["1", "on", "true", "yes"].includes(s)) return true;
  if (["0", "off", "false", "no", ""].includes(s)) return false;
  return null;
}

/** Is the alternative for `flag` turned on? */
export function altOn(flag: AltFlag): boolean {
  const own = parseSwitch(process.env[`NEUROCLAW_ALT_${flag}`]);
  if (own !== null) return own;
  const all = parseSwitch(process.env.NEUROCLAW_ALT_ALL);
  if (all !== null) return all;
  return config().flags[flag]?.enabled === true;
}

/** A numeric parameter of `flag`'s alternative. */
export function altParam(flag: AltFlag, name: string, fallback: number): number {
  const env = process.env[`NEUROCLAW_ALT_${flag}_${name.replace(/([a-z])([A-Z])/g, "$1_$2").toUpperCase()}`];
  if (env !== undefined && env.trim() !== "" && Number.isFinite(Number(env))) return Number(env);
  const v = config().flags[flag]?.params?.[name];
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

/** Every flag, whether it is on, and its status from the config ("working" or "stub"). */
export function altFlags(): Array<{ flag: AltFlag; on: boolean; status: string; replaces: string }> {
  const c = config();
  return ALT_FLAGS.map((flag) => ({ flag, on: altOn(flag), status: c.flags[flag]?.status ?? "unknown", replaces: c.flags[flag]?.replaces ?? "" }));
}

const warned = new Set<string>();
/**
 * For stub flags: say once that the flag is on but the alternative is not
 * written yet, so the original runs. Returns false, so a caller can write
 * `if (altOn(F) && altStub(F, "...")) { ... }` and fall through to the original.
 */
export function altStub(flag: AltFlag, plan: string): false {
  if (!warned.has(flag)) {
    warned.add(flag);
    console.warn(`[alt-components] ${flag} is on, but it is a stub: the original runs. Plan: ${plan}`);
  }
  return false;
}
