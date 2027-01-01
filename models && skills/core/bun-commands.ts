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

import { sharedRunClock } from "./run-clock.js";
import { think } from "./thinking-stream.js";
import { FILE_CHARS, currentTurn } from "./bun-loop.js";
import { shellGlyph } from "./shell-icons.js";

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
  /** The same number it had while it ran (begin's id), so a pop-up keeps the one line for it. */
  id?: number;
  /** The command written out as code, for the side panel (commandCode). */
  code?: CommandCode;
  /** The order it finished in: 1, 2, 3... The side panel asks only for what came after the last one it has. */
  seq?: number;
}

/** A command as code: what it is written in, the text, and how many characters were left off the end. */
export interface CommandCode { lang: "shell" | "diff" | "call"; text: string; cut: number }

export const MAX_COMMANDS = 64;
export const COMMAND_CHARS = 2000;
/** The code kept for one command (a written file is longer than the input line the pop-ups show). */
export const CODE_CHARS = 12_000;

const SECRET_KEY = /pass(word|phrase)?|token|secret|api[-_]?key|credential|auth/i;
let redactor: (text: string) => string = (t) => t;
/** The server sets this to the password keeper's redactSecrets (with tool-zip.ts's). */
export function setBunCommandRedactor(fn: (text: string) => string): void { redactor = fn; }

/** The value without what sits under a secret-looking key, and without very deep or very long lists. */
function strip(x: unknown, depth = 0): unknown {
  if (depth > 4 || x === null || typeof x !== "object") return x;
  if (Array.isArray(x)) return x.slice(0, 50).map((y) => strip(y, depth + 1));
  return Object.fromEntries(Object.entries(x as Record<string, unknown>).map(([k, y]) => [k, SECRET_KEY.test(k) ? "[left out]" : strip(y, depth + 1)]));
}

function asText(v: unknown, max = COMMAND_CHARS): string {
  let s: string;
  try { s = typeof v === "string" ? v : v === undefined ? "" : JSON.stringify(strip(v)); } catch { s = String(v); }
  return redactor(s ?? "").slice(0, max);
}

/** A value as it would be typed in code: bare keys, and text with line breaks as a backtick block. */
function asCode(v: unknown, indent = ""): string {
  if (typeof v === "string") return v.includes("\n") ? "`" + v.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${") + "`" : JSON.stringify(v);
  if (v === null || typeof v !== "object") return String(v);
  const deeper = `${indent}  `;
  const parts = Array.isArray(v)
    ? v.map((x) => asCode(x, deeper))
    : Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${asCode(x, deeper)}`);
  const [open, close] = Array.isArray(v) ? ["[", "]"] : ["{", "}"];
  if (!parts.length) return open + close;
  const line = parts.join(", ");
  if (line.length <= 72 && !line.includes("\n")) return Array.isArray(v) ? `[${line}]` : `{ ${line} }`;
  return `${open}\n${parts.map((x) => deeper + x).join(",\n")},\n${indent}${close}`;
}

const SHELL_COMMANDS = new Set(["bash", "shell", "run", "run_command", "execute"]);

/**
 * A command written out as code, for the side panel the thinking icon rolls along (interface/code-panel.ts):
 *   - a shell command as it is typed:       $ bun test
 *   - a change to a file as a diff:         --- src/a.ts, then the - and + lines
 *   - anything else as the call it is:      web_search({ query: "bun sqlite" })
 * Secrets are taken out the same way as from the rest of this log.
 */
export function commandCode(command: string, input: unknown): CommandCode {
  const name = String(command ?? "") || "command";
  let lang: CommandCode["lang"] = "call", text: string;
  try {
    const v = strip(input);
    const a = v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
    if (SHELL_COMMANDS.has(name) && typeof a.command === "string") {
      lang = "shell";
      text = `$ ${a.command.trim()}`;
    } else if (typeof a.old_text === "string" && typeof a.new_text === "string") {
      lang = "diff";
      const side = (mark: string, t: string) => (t ? t.replace(/\n$/, "").split("\n").map((l) => `${mark} ${l}`) : []);
      text = [`--- ${String(a.path ?? "")}${a.replace_all ? " (everywhere)" : ""}`, ...side("-", a.old_text), ...side("+", a.new_text)].join("\n");
    } else {
      const empty = v === undefined || v === "" || (typeof v === "object" && v !== null && !Object.keys(v).length);
      text = `${name}(${empty ? "" : asCode(v)})`;
    }
  } catch { text = `${name}(...)`; }
  text = redactor(text);
  return { lang, text: text.slice(0, CODE_CHARS), cut: Math.max(0, text.length - CODE_CHARS) };
}

/** A command that has started and not finished yet, for the thinking pop-ups (they show it as it runs). */
export interface RunningBunCommand { id: number; plugin: string; command: string; input: string; at: number; code: CommandCode }

export class BunCommandLog {
  private items: BunCommand[] = [];
  private live = new Map<number, RunningBunCommand>();
  private nextId = 1;
  private lastSeq = 0;
  /** A command starts: it shows as running until end(id) or record() is called for it. Returns its id. */
  begin(c: { plugin?: string; command: string; input?: unknown; at?: number }): number {
    const id = this.nextId++;
    this.live.set(id, {
      id,
      plugin: String(c.plugin ?? "agent").slice(0, 60),
      command: String(c.command ?? "").slice(0, 80) || "command",
      input: asText(c.input).slice(0, 300),
      at: c.at ?? Date.now(),
      code: commandCode(c.command, c.input),
    });
    // A command that never said it finished (a crash mid-step) leaves the list after ten minutes.
    const stale = Date.now() - 600_000;
    for (const [k, v] of this.live) if (v.at < stale) this.live.delete(k);
    // One more step for every run on the run clock (run-clock.ts): the pace feeds its time-left guess.
    if (this === shared) { try { sharedRunClock().step(); } catch { /* the clock never fails a command */ } }
    // The rolling thinking view (thinking-stream.ts): the command as it starts.
    if (this === shared) { const r = this.live.get(id)!; think({ kind: "command", source: "bun-commands", title: `${r.plugin}/${r.command} started`, detail: r.input, data: { id, state: "running" } }); }
    return id;
  }
  /** A started command is no longer running (record() it as well to keep what came back). */
  end(id: number | undefined): void { if (id !== undefined) this.live.delete(id); }
  /** The commands running right now, oldest first. */
  running(): RunningBunCommand[] { return [...this.live.values()]; }
  record(c: { plugin?: string; command: string; input?: unknown; output?: unknown; ok?: boolean; ms?: number | null; at?: number; id?: number }): BunCommand {
    this.end(c.id);
    const entry: BunCommand = {
      plugin: String(c.plugin ?? "agent").slice(0, 60),
      command: String(c.command ?? "").slice(0, 80) || "command",
      input: asText(c.input),
      output: asText(c.output),
      ok: c.ok !== false,
      ms: typeof c.ms === "number" && Number.isFinite(c.ms) ? Math.max(0, Math.round(c.ms)) : null,
      at: c.at ?? Date.now(),
      id: typeof c.id === "number" ? c.id : this.nextId++,
      code: commandCode(c.command, c.input),
      seq: ++this.lastSeq,
    };
    this.items.push(entry);
    // The turn it belongs to keeps it in its folders: plugins/in and plugins/out (bun-loop.ts).
    if (this === shared) currentTurn()?.command({ plugin: entry.plugin, command: entry.command, input: asText(c.input, FILE_CHARS), output: asText(c.output, FILE_CHARS), ok: entry.ok });
    if (this === shared) think({ kind: "command", source: "bun-commands", title: `${entry.plugin}/${entry.command} -> ${entry.ok ? "ok" : "failed"}${entry.ms !== null ? ` (${entry.ms} ms)` : ""}`, detail: entry.output ? `in: ${entry.input}\nout: ${entry.output}` : entry.input, data: { state: entry.ok ? "ok" : "failed", ms: entry.ms } });
    if (this.items.length > MAX_COMMANDS) this.items = this.items.slice(-MAX_COMMANDS);
    for (const fn of this.listeners) { try { fn(entry); } catch { /* a listener never fails a command */ } }
    return entry;
  }
  private readonly listeners = new Set<(c: BunCommand) => void>();
  /** Be told about every command that finishes. Returns the function that stops it. */
  onDone(fn: (c: BunCommand) => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  /** The newest `n` commands, oldest first. */
  recent(n = MAX_COMMANDS): BunCommand[] { return this.items.slice(-Math.max(0, n)); }
  /** The commands that finished after number `seq` (0: all that are kept), in the order they finished. */
  after(seq: number): BunCommand[] { return this.items.filter((c) => (c.seq ?? 0) > seq); }
  /** The number of the last command that finished; lower than a page remembers means the server started again. */
  get last(): number { return this.lastSeq; }
  get size(): number { return this.items.length; }
  clear(): void { this.items = []; this.live.clear(); }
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
  skill: "📘", agent_start: "🛫", agent_result: "🛬", agent_stop: "🛑",
  work_in_places: "📍",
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
  dispatch: "🧩", use_plugin: "🧩", make_tool: "🛠️", message: "💬", say: "💬", notify: "🔔",
  // Document/navigation commands
  "@goto": "📍", "@read": "📖", "@write": "📝", "@search": "🔍", "@list": "📁",
  // The rest of the agent tools (workbench/*), so none is left with the plain glyph
  job_output: "📟", job_stop: "🛑", sandbox_run: "🧪", research: "📚", list_extensions: "🧩", add_connector: "🔌",
  make_self_tool: "🔧", add_task: "🚩", finish_task: "🏁", list_tasks: "🗒️", plant_trigger: "⚡", remove_trigger: "🔕", list_triggers: "🗓️", wake_me: "⏰", list_wake_hooks: "🕰️", remove_wake_hook: "🔇", make_automation: "🤹", list_automations: "🗂️", app_actions: "🎛️", store_find: "🏪", store_see: "🏷️", store_use: "📥", store_stop: "📤", app_do: "👆", body: "🕺",
  kos_apps: "🪟", kos_open: "🖥️", kos_layer: "🧱", kos_plan: "🗺️", make_picture: "🖼️", make_skin: "🎨", use_skin: "🖌️",
  password_fill: "🔑", password_list: "🗝️", password_new: "🔐", music: "🎵", database: "🗄️", code: "👩‍💻", react: "😊", reply_to: "↩️", suggest_replies: "💡",
  context_status: "📊", compact_context: "🗜️", clean_context: "🧹", drop_tool_results: "🧺", save_context: "💾",
  pin_context: "📌", unpin_context: "📍", zipped_context: "🗃️", unzip_context: "📂",
  // The runtime and file commands (workbench/runtime-tools.ts)
  load_executable: "💿", initialize_engine: "🔥", parse_and_transpile: "🔣", manage_memory: "🧮", handle_system_calls: "☎️", resolve_modules: "🕸️",
  // The code tools (workbench/code-tools.ts)
  find_code: "🧭", replace_code: "🪄", rename_code: "🏷️", check_code: "🩺", project_scripts: "📜",
  open_binary_stream: "🎞️", render_viewport: "🔲", move_cursor: "🎯", scroll_page: "↕️", search_pattern: "🔦", toggle_view_mode: "🔁", overwrite_and_save: "🖊️",
  // The browser extension's tools (workbench/browser-bridge.ts)
  read_page: "📰", page_text: "📃", click: "👆", type: "⌨️", press_key: "🎹", scroll: "↕️", select_option: "🔽", fill_form: "🖊️", upload_file: "📤",
  navigate: "🧭", wait: "⏳", wait_for_person: "🙋", screenshot: "📸", list_tabs: "🗂️", open_tab: "🌐", switch_tab: "🔀", close_tab: "❎",
  extract_table: "📊", extract_links: "🔗", inspect_dom: "🔬", console_logs: "🐞", network_requests: "📶", set_viewport: "📱", compare_design: "🆚", record_gif: "🎞️", save_data: "💾",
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

/**
 * The drawn icon for a command (interface/command-icons.ts draws it): a base picture for what it works on and a
 * small badge for what it does. Every agent tool (workbench/*) has its own pair (test/platform/think-icon.test.mjs
 * checks no two share one); anything else gets the nearest picture by its name.
 */
export interface CommandGlyph { base: string; badge: string | null }
export const COMMAND_GLYPHS: Record<string, [string, string?]> = {
  // files and the shell
  // several loops in one file (workbench/loop-tools.ts)
  work_in_places: ["doc", "swap"],
  read_file: ["doc", "eye"], write_file: ["doc", "plus"], edit_file: ["pencil"], list_dir: ["folder"],
  glob: ["folder", "find"], grep: ["doc", "find"], bash: ["terminal"], job_output: ["terminal", "eye"], job_stop: ["terminal", "stop"],
  sandbox_run: ["cube", "play"],
  // the terminal and desktop plugins' tools, each with a neuron in the mesh (core/tool-neurons.ts)
  "terminal.run": ["terminal", "play"], run_background: ["terminal", "wait"], list_terminals: ["terminal", "list"], read_terminal: ["terminal", "find"],
  "terminal.write_file": ["terminal", "save"], "terminal.read_file": ["terminal", "out"], list_directory: ["folder", "list"], which: ["terminal", "choose"],
  list_mods: ["brush", "list"], read_mod: ["brush", "eye"], apply_mod: ["brush", "check"], revert_mod: ["brush", "swap"],
  probe: ["screen", "find"], list_windows: ["screen", "list"], "desktop.screenshot": ["screen", "camera"], launch_app: ["screen", "play"],
  move_window: ["screen", "swap"], close_window: ["screen", "x"], type_text: ["screen", "type"], "desktop.click": ["screen", "click"],
  // installed apps by name, and the system's own commands
  list_apps: ["box", "list"], about_app: ["box", "find"], running_apps: ["box", "eye"], open_app: ["box", "play"],
  type_in_app: ["box", "type"], click_in_app: ["box", "click"], close_app: ["box", "x"], stop_app: ["box", "stop"],
  os_command: ["terminal", "star"], os_commands: ["terminal", "code"],
  // what the AI hears and says (core/mesh-code.ts, core/writing-neurons.ts), and Kimi as a part of the network
  say: ["speaker"], hear: ["ear"], rules: ["book", "check"], result: ["reply", "check"], file: ["doc", "save"], end: ["flag", "stop"], "kimi.hear": ["ear", "star"],
  // the commands inside a document (core/command-loop.ts), each with a neuron in the mesh (plugins/command-neurons.ts)
  "command-neurons.up": ["arrowup"], "command-neurons.down": ["arrowdown"], "command-neurons.left": ["arrowleft"], "command-neurons.right": ["arrowright"],
  "command-neurons.top": ["totop"], "command-neurons.bottom": ["tobottom"], "command-neurons.find": ["magnifier"],
  "command-neurons.write": ["pencil", "plus"], "command-neurons.write_above": ["pencil", "up"], "command-neurons.type": ["pencil", "type"],
  "command-neurons.replace": ["swap"], "command-neurons.delete": ["pencil", "x"], "command-neurons.say": ["speaker", "prompt"], "command-neurons.done": ["target", "check"],
  // the web and looking things up
  web_search: ["globe", "find"], web_fetch: ["link"], research: ["book", "find"],
  // the browser: one window, and a badge for what is done in it
  browse: ["browser"], read_page: ["browser", "eye"], page_text: ["browser", "list"], find: ["browser", "find"], click: ["browser", "click"], type: ["browser", "type"],
  press_key: ["browser", "keys"], scroll: ["browser", "updown"], select_option: ["browser", "choose"], fill_form: ["browser", "form"], upload_file: ["browser", "up"],
  navigate: ["browser", "next"], wait: ["browser", "wait"], wait_for_person: ["browser", "person"], screenshot: ["browser", "camera"], list_tabs: ["browser", "tabs"],
  open_tab: ["browser", "plus"], switch_tab: ["browser", "swap"], close_tab: ["browser", "x"], extract_table: ["browser", "table"], extract_links: ["browser", "chain"],
  inspect_dom: ["browser", "code"], console_logs: ["browser", "prompt"], network_requests: ["browser", "signal"], set_viewport: ["browser", "size"],
  compare_design: ["browser", "halves"], record_gif: ["browser", "record"], save_data: ["browser", "save"],
  // planning, memory, helpers
  todo_write: ["checklist"], remember: ["brain", "plus"], recall: ["brain", "out"], agent: ["robot"],
  agent_start: ["robot", "play"], agent_result: ["robot", "eye"], agent_stop: ["robot", "stop"], skill: ["book"],
  use_plugin: ["puzzle", "play"], list_extensions: ["puzzle", "list"], add_connector: ["plug", "plus"],
  make_tool: ["wrench", "plus"], make_self_tool: ["wrench", "star"], make_prompt_skill: ["bulb", "plus"], improve_plugin: ["puzzle", "star"], make_plugin: ["puzzle", "plus"],
  // self-started tasks and quiet triggers (autonomy)
  add_task: ["flag", "plus"], finish_task: ["flag", "check"], list_tasks: ["flag", "list"],
  plant_trigger: ["bolt", "plus"], remove_trigger: ["bolt", "x"], list_triggers: ["bolt", "list"],
  wake_me: ["bell", "plus"], list_wake_hooks: ["bell", "list"], remove_wake_hook: ["bell", "x"],
  make_automation: ["bolt", "code"], list_automations: ["bolt", "play"],
  // the app's own buttons (workbench/user-tools.ts)
  app_actions: ["grid", "list"], app_do: ["grid", "click"],
  // the Store (workbench/store-tools.ts)
  store_find: ["box", "find"], store_see: ["box", "eye"], store_use: ["box", "play"], store_stop: ["box", "stop"],
  // its own body on the screen (workbench/body-tool.ts)
  body: ["person"],
  // KOS
  kos_apps: ["grid"], kos_open: ["window", "play"], kos_layer: ["window", "plus"], kos_plan: ["window", "check"], kos_cli: ["window", "list"],
  // pictures, skins, passwords, music
  make_picture: ["image", "plus"], make_skin: ["brush", "plus"], use_skin: ["brush", "play"],
  password_fill: ["key", "play"], password_list: ["key", "list"], password_new: ["key", "plus"], music: ["note"],
  // the databases
  database: ["database"],
  // the Studio
  studio: ["grid", "type"],
  // the code files
  code: ["doc", "code"],
  // chat (AI texting)
  react: ["smile"], reply_to: ["reply"], send_message: ["plane"], suggest_replies: ["bulb"],
  // the context tools
  context_status: ["stack", "eye"], compact_context: ["stack", "minus"], clean_context: ["broom"], drop_tool_results: ["stack", "x"],
  save_context: ["stack", "save"], pin_context: ["pin"], unpin_context: ["pin", "x"], zipped_context: ["zip", "eye"], unzip_context: ["zip", "out"],
  // the code tools (workbench/code-tools.ts)
  find_code: ["map", "find"], replace_code: ["pencil", "code"], rename_code: ["pencil", "swap"], check_code: ["doc", "check"], run_tests: ["flask", "play"], project_scripts: ["doc", "play"],
  // the runtime and file commands (workbench/runtime-tools.ts): a picture of its own for each
  load_executable: ["chip"], initialize_engine: ["power"], parse_and_transpile: ["convert"], manage_memory: ["ram"],
  handle_system_calls: ["syscall"], resolve_modules: ["modules"],
  open_binary_stream: ["bytes"], render_viewport: ["viewport"], move_cursor: ["target"], scroll_page: ["scroll"],
  search_pattern: ["bytefind"], toggle_view_mode: ["toggle"], overwrite_and_save: ["disk"],
  // plugins dispatch and Kimi document commands
  dispatch: ["puzzle"], message: ["chat"], "@goto": ["map"], "@read": ["doc", "eye"], "@write": ["doc", "plus"], "@search": ["doc", "find"], "@list": ["folder", "list"],
  // common Bun / project commands
  run: ["play"], test: ["flask"], build: ["hammer"], install: ["download"], download: ["download"], git_status: ["branch", "eye"], git_commit: ["branch", "check"],
  git_push: ["branch", "out"], git_diff: ["branch", "list"], notify: ["bell"], plan: ["map"], think: ["brain"],
};

/**
 * The icon to draw for a command, by name (namespaced plugin and MCP names included). With its `code`, a terminal
 * command gets the picture of the program it runs (shell-icons.ts).
 */
export function commandGlyph(name: string, code?: CommandCode): CommandGlyph {
  const raw = String(name ?? "").trim().toLowerCase();
  const program = code?.lang === "shell" ? shellGlyph(code.text.replace(/^\$ /, "")) : null;
  if (program) return program;
  const hit = COMMAND_GLYPHS[raw] ?? COMMAND_GLYPHS[normalizeCommandName(raw)];
  if (hit) return { base: hit[0], badge: hit[1] ?? null };
  const key = normalizeCommandName(raw).replace(/[- ]/g, "_");
  const badge = /delete|remove|drop|discard/.test(key) ? "x" : /add|create|new|make/.test(key) ? "plus" : /list|status|show|view/.test(key) ? "list" : /stop|kill|cancel/.test(key) ? "stop" : null;
  const base: Array<[RegExp, string]> = [
    [/password|secret|key/, "key"], [/git|commit|branch|merge|push|pull/, "branch"], [/test|spec|assert/, "flask"],
    [/build|compile|bundle/, "hammer"], [/install|download|fetch_model|get/, "download"], [/browser|browse|navigate/, "browser"], [/web|url|http/, "globe"],
    [/search|query|grep|find/, "magnifier"], [/file|read|write|edit|doc/, "doc"], [/dir|folder|tree/, "folder"],
    [/shell|bash|exec|command|run/, "terminal"], [/memory|remember|recall|brain|think/, "brain"], [/agent|delegate|hive/, "robot"],
    [/plugin|skill|tool/, "puzzle"], [/task|job/, "flag"], [/trigger|hook|watch/, "bolt"], [/message|reply|chat|send/, "chat"],
    [/picture|image|photo|draw/, "image"], [/music|sound|song|audio/, "note"], [/context|zip/, "stack"], [/setting|config|setup/, "gear"],
    [/notify|alert/, "bell"], [/kos|window|app/, "window"],
  ];
  for (const [re, b] of base) if (re.test(key)) return { base: b, badge };
  return { base: "command", badge };
}
