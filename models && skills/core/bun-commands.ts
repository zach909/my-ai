/**
 * The Bun command log: every command the AI ran, written down as text (runtime.ts, the default runtime).
 *
 * With the Zip Loop on, a tool call's input and response went into the zip archive's plugins/ folder
 * (tool-zip.ts) to be fed to the mesh bit by bit. With Bun commands (the default) they are plain text records
 * here instead: which command, with what input, what came back, whether it worked and how long it took. The
 * last MAX_COMMANDS stay in memory for status displays (thinking icons, turn details, GET /api/bun-commands).
 *
 * Secret-looking argument values are dropped and the text passes through the same redactor as tool-zip.ts
 * (the password keeper's), so a saved password never lands here either.
 *
 * Node built-ins and this repository's own modules only.
 */

export interface BunCommand {
  /** Where the command belongs: "agent" for the harness's own tools, a plugin, or mcp-<server>. */
  plugin: string;
  /** The command's name (a harness tool, a plugin's tool, a document command). */
  command: string;
  /** Its input, as text. */
  input: string;
  /** What came back, as text. */
  output: string;
  ok: boolean;
  /** Milliseconds it took, when known. */
  ms: number | null;
  at: number;
}

export const MAX_COMMANDS = 64;
export const COMMAND_CHARS = 2000;

const SECRET_KEY = /pass(word|phrase)?|token|secret|api[-_]?key|credential|auth/i;
let redactor: (text: string) => string = (t) => t;
/** The server sets this to the password keeper's redactSecrets (with tool-zip.ts's). */
export function setBunCommandRedactor(fn: (text: string) => string): void { redactor = fn; }

function asText(v: unknown): string {
  const strip = (x: unknown, depth: number): unknown => {
    if (depth > 4 || x === null || typeof x !== "object") return x;
    if (Array.isArray(x)) return x.slice(0, 50).map((y) => strip(y, depth + 1));
    return Object.fromEntries(Object.entries(x as Record<string, unknown>).map(([k, y]) => [k, SECRET_KEY.test(k) ? "[left out]" : strip(y, depth + 1)]));
  };
  let s: string;
  try { s = typeof v === "string" ? v : v === undefined ? "" : JSON.stringify(strip(v, 0)); } catch { s = String(v); }
  return redactor(s ?? "").slice(0, COMMAND_CHARS);
}

export class BunCommandLog {
  private items: BunCommand[] = [];
  record(c: { plugin?: string; command: string; input?: unknown; output?: unknown; ok?: boolean; ms?: number | null; at?: number }): BunCommand {
    const entry: BunCommand = {
      plugin: String(c.plugin ?? "agent").slice(0, 60),
      command: String(c.command ?? "").slice(0, 80) || "command",
      input: asText(c.input),
      output: asText(c.output),
      ok: c.ok !== false,
      ms: typeof c.ms === "number" && Number.isFinite(c.ms) ? Math.max(0, Math.round(c.ms)) : null,
      at: c.at ?? Date.now(),
    };
    this.items.push(entry);
    if (this.items.length > MAX_COMMANDS) this.items = this.items.slice(-MAX_COMMANDS);
    return entry;
  }
  /** The newest `n` commands, oldest first. */
  recent(n = MAX_COMMANDS): BunCommand[] { return this.items.slice(-Math.max(0, n)); }
  get size(): number { return this.items.length; }
  clear(): void { this.items = []; }
}

let shared: BunCommandLog | null = null;
export const sharedBunCommands = (): BunCommandLog => (shared ??= new BunCommandLog());

/**
 * The icon shown beside a Bun command: one picture per kind of command, so a status display can be read at a glance.
 * The names cover the harness's own tools (workbench/agent-tools.ts), plugin dispatch and Kimi document commands;
 * anything not listed gets the plain command glyph. Node built-ins and this repository's own modules only.
 */
export const COMMAND_ICONS: Record<string, string> = {
  // Reading, navigation and discovery
  read_file: "📖", read_files: "📚", open_file: "📖", list_dir: "📁", list_files: "🗂️",
  glob: "🔎", grep: "🔍", search: "🔍", find: "🧭", inspect: "🔬", explore: "🧭",
  // Writing and file changes
  write_file: "📝", create_file: "📄", edit_file: "✏️", patch_file: "🩹", apply_patch: "🩹",
  delete_file: "🗑️", move_file: "📦", copy_file: "📑", rename_file: "🏷️",
  // Execution, tests and builds
  bash: "⌨️", shell: "⌨️", run: "▶️", execute: "▶️", run_command: "▶️",
  test: "🧪", run_tests: "🧪", lint: "🧹", typecheck: "🔎", check: "✅",
  build: "🏗️", compile: "⚙️", install: "📥", launch: "🚀", stop: "⏹️", restart: "🔄",
  // Git and repository operations
  git_status: "🌿", git_diff: "🧾", git_log: "📜", git_branch: "🌱",
  git_commit: "📌", git_push: "⬆️", git_pull: "⬇️", git_merge: "🔀",
  commit: "📌", push: "⬆️", pull: "⬇️", create_pull_request: "🔀",
  // Web and external information
  web_search: "🌐", web_fetch: "🔗", browse: "🧭", fetch: "📡", download: "📥", upload: "📤",
  // Planning, reasoning, memory and collaboration
  todo_write: "📋", plan: "🗺️", think: "🧠", reason: "💭",
  remember: "🧠", recall: "💭", agent: "🤖", delegate: "👥",
  dispatch: "🧩", use_plugin: "🧩", make_tool: "🛠️", message: "💬", notify: "🔔",
  // Document/navigation commands
  "@goto": "📍", "@read": "📖", "@write": "📝", "@search": "🔍", "@list": "📁",
};
const DEFAULT_COMMAND_ICON = "❯";

/** Normalize tool names from plugin and MCP namespaces before choosing an icon. */
function normalizeCommandName(name: string): string {
  return String(name ?? "").trim().toLowerCase().replace(/\\/g, "/").split(/[/.]/).filter(Boolean).pop() ?? "";
}

/** The icon for one command name, including namespaced plugin/MCP tools. */
export function commandIcon(name: string): string {
  const raw = String(name ?? "").trim().toLowerCase();
  const direct = COMMAND_ICONS[raw] ?? COMMAND_ICONS[normalizeCommandName(raw)];
  if (direct) return direct;

  // Semantic fallback for tools whose provider-specific names are not in the table.
  const key = normalizeCommandName(raw).replace(/[- ]/g, "_");
  if (/read|open|view|show|fetch_file/.test(key)) return "📖";
  if (/write|create|save|add|append/.test(key)) return "📝";
  if (/edit|update|patch|modify/.test(key)) return "✏️";
  if (/delete|remove|discard/.test(key)) return "🗑️";
  if (/search|query|grep|find/.test(key)) return "🔍";
  if (/list|browse|tree|directory/.test(key)) return "📁";
  if (/test|spec|assert/.test(key)) return "🧪";
  if (/build|compile|bundle/.test(key)) return "🏗️";
  if (/install|setup|configure/.test(key)) return "⚙️";
  if (/git|commit|push|pull|branch|merge|pr_/.test(key)) return "🌿";
  if (/web|browser|url|http|navigate/.test(key)) return "🌐";
  if (/agent|delegate|task/.test(key)) return "🤖";
  if (/memory|remember|recall/.test(key)) return "🧠";
  if (/message|comment|notify|send/.test(key)) return "💬";
  return DEFAULT_COMMAND_ICON;
}

/** One readable line per command, with its icon up front, e.g. `📖 agent/read_file {"path":"a.txt"} -> ok (12 ms)`. */
export function commandLine(c: BunCommand): string {
  const input = c.input.length > 120 ? `${c.input.slice(0, 117)}...` : c.input;
  return `${commandIcon(c.command)} ${c.plugin}/${c.command}${input ? ` ${input}` : ""} -> ${c.ok ? "ok" : "failed"}${c.ms !== null ? ` (${c.ms} ms)` : ""}`;
}
