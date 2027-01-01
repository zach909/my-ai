/**
 * Tool calls into the Zip Loop (owner, 2026-12-13: "make in plugins/ tool input and response add to zip").
 *
 * Every tool the agent uses (the harness's tools, a plugin it calls, a tool server's tool) and every plugin that
 * answers a message by itself is written down here: what went in and what came back. The next time the Zip Loop
 * runs, they go into its archive in the plugins/ folder, at the same places the tool neurons use
 * (tool-neurons.ts): plugins/<plugin>/<tool>.json for the input, plugins/<plugin>/<tool>.result.json for the
 * response, plugins/error/<plugin>/<tool>.json for one that failed. So the network sees its tool use come in through
 * the one doorway, as bytes, like everything else, and can learn from it.
 *
 * Part of the agent tool harness on the Zip Loop runtime: on with it (NEUROCLAW_AGENT_TOOLS, on by default, and NEUROCLAW_ZIP_LOOP=on), see toolZipOn. What goes in is bounded (the last MAX_ENTRIES calls, each cut to
 * ENTRY_CHARS), argument values under names like password, token or secret are dropped, and the text passes through
 * the redactor the server sets (the password keeper's: a saved password never goes in).
 *
 * Node built-ins and this repository's own modules only.
 */
import { ZIP_FOLDERS } from "./zip-halt.js";
import { zipLoopOn } from "./runtime.js";

export interface ToolZipEntry {
  /** The plugin, tool server or "agent" for the harness's own tools. */
  plugin: string;
  tool: string;
  input: unknown;
  response: string;
  ok: boolean;
  at: number;
}

export const MAX_ENTRIES = 16;
export const ENTRY_CHARS = 2000;
/** The agent tool harness: on by default (owner, 2027-01-01: "Agent tools on"); NEUROCLAW_AGENT_TOOLS=0 turns it off. */
export const agentToolsOn = (env: NodeJS.ProcessEnv = process.env): boolean => !/^(0|off|false|no)$/i.test((env.NEUROCLAW_AGENT_TOOLS ?? "").trim());
/**
 * Part of the agent tool harness (owner, 2026-12-13: "make it part of harness") on the Zip Loop runtime: on whenever
 * the harness is on (NEUROCLAW_AGENT_TOOLS, on by default) AND the Zip Loop is (NEUROCLAW_ZIP_LOOP=on, runtime.ts). With Bun
 * commands, the default runtime (owner, 2026-12-18), tool calls go to the Bun command log (bun-commands.ts) as text
 * instead. NEUROCLAW_TOOL_ZIP=0 turns just this off; NEUROCLAW_TOOL_ZIP=1 turns it on without the harness or the
 * Zip Loop flag (for plugins that answer a message by themselves).
 */
export function toolZipOn(env: NodeJS.ProcessEnv = process.env): boolean {
  const own = (env.NEUROCLAW_TOOL_ZIP ?? "").trim();
  if (/^(0|off|false|no)$/i.test(own)) return false;
  if (/^(1|on|true|yes)$/i.test(own)) return true;
  return zipLoopOn(env) && agentToolsOn(env);
}

let redactor: (text: string) => string = (t) => t;
/** The server sets this to the password keeper's redactSecrets. */
export function setToolZipRedactor(fn: (text: string) => string): void { redactor = fn; }

const SECRET_KEY = /pass(word|phrase)?|token|secret|api[-_]?key|credential|auth/i;
const safeName = (s: string): string => String(s ?? "").toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "tool";

/** The input with secret-looking values dropped, as text. */
function inputText(input: unknown): string {
  const strip = (v: unknown, depth: number): unknown => {
    if (depth > 4 || v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.slice(0, 50).map((x) => strip(x, depth + 1));
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, SECRET_KEY.test(k) ? "[left out]" : strip(x, depth + 1)]));
  };
  let s: string;
  try { s = typeof input === "string" ? input : JSON.stringify(strip(input, 0)); } catch { s = String(input); }
  return redactor(s ?? "").slice(0, ENTRY_CHARS);
}

export class ToolZipLog {
  private entries: ToolZipEntry[] = [];
  record(e: Omit<ToolZipEntry, "at"> & { at?: number }): void {
    if (!toolZipOn()) return;
    this.entries.push({ ...e, plugin: safeName(e.plugin), tool: safeName(e.tool), at: e.at ?? Date.now() });
    if (this.entries.length > MAX_ENTRIES) this.entries = this.entries.slice(-MAX_ENTRIES);
  }
  get size(): number { return this.entries.length; }
  /** Everything recorded since the last drain, oldest first; the log is then empty. */
  drain(): ToolZipEntry[] { const out = this.entries; this.entries = []; return out; }
}

let shared: ToolZipLog | null = null;
export const sharedToolZip = (): ToolZipLog => (shared ??= new ToolZipLog());

/**
 * The archive files for these calls. A tool called more than once in the batch gets a number after its name for the
 * earlier calls (write_file~1.json ...), so the newest is always at the tool neurons' own place.
 */
export function toolZipFiles(entries: ToolZipEntry[]): Record<string, string> {
  const files: Record<string, string> = {};
  const seen = new Map<string, number>();
  const total = new Map<string, number>();
  for (const e of entries) total.set(`${e.plugin}/${e.tool}`, (total.get(`${e.plugin}/${e.tool}`) ?? 0) + 1);
  for (const e of entries) {
    const key = `${e.plugin}/${e.tool}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    const name = n === total.get(key) ? e.tool : `${e.tool}~${n}`;
    const response = redactor(String(e.response ?? "")).slice(0, ENTRY_CHARS);
    files[`${ZIP_FOLDERS.plugins}${e.plugin}/${name}.json`] = inputText(e.input);
    if (e.ok) files[`${ZIP_FOLDERS.plugins}${e.plugin}/${name}.result.json`] = response;
    else files[`${ZIP_FOLDERS.errors}${e.plugin}/${name}.json`] = response;
  }
  return files;
}

/** Which plugin a harness tool call belongs to: use_plugin -> that plugin, mcp__server__tool -> that server, else agent. */
export function pluginOf(tool: string, args: unknown): { plugin: string; tool: string } {
  const a = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
  if (tool === "use_plugin" && typeof a.plugin === "string") return { plugin: a.plugin, tool: typeof a.tool === "string" ? a.tool : "run" };
  const m = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/.exec(tool);
  if (m) return { plugin: `mcp-${m[1]}`, tool: m[2] };
  return { plugin: "agent", tool };
}
