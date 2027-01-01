/**
 * The "overkill" harness (Zach, Dec 19: "full harness, and overkill for everything harness"): every tool and loop
 * safeguard the big coding agents have that NeuroClaw's harness did not have yet.
 *
 * Two kinds of thing live here.
 *
 * 1. Loop safeguards that only ever turn a failure into a success, so they are ON whenever the harness is on (each has
 *    its own off switch). tool-loop.ts uses them:
 *      call repair     NEUROCLAW_TOOL_REPAIR=off      a small model's "ReadFile" / "shell" / {"file_path": ...} / "5" for 5
 *                                                     is read as read_file / bash / {"path": ...} / 5 instead of failing
 *      parallel reads  NEUROCLAW_TOOL_PARALLEL=off    several read-only calls in one reply run at the same time
 *      model retries   NEUROCLAW_AGENT_RETRIES=0      a model call that throws is tried again (2 more times, backing off)
 *      cycle nudge     NEUROCLAW_CYCLE_NUDGE=off      A,B,A,B... is pointed out once, and stopped if it goes on
 *      full results    (always)                       a result cut to fit is kept whole, zipped, for unzip_context
 *
 * 2. More tools and more behaviour that cost prompt room or model turns, so they are OFF by default (AGENTS.md rule:
 *    only a shown win becomes default). NEUROCLAW_HARNESS_MAX=on turns all of them on at once; each also has its own
 *    switch:
 *      NEUROCLAW_MAX_TOOLS     the tools below
 *      NEUROCLAW_CODE_TOOLS    find, replace, rename, check and test code (code-tools.ts)
 *      NEUROCLAW_STORE_TOOLS   find, read and use what is in the Store and the private library (store-tools.ts)
 *      NEUROCLAW_TOOL_SEARCH   only the core tools are written out in the prompt; the rest are listed by name and the
 *                              model loads the ones it needs with tool_search (what keeps a long tool list small)
 *      NEUROCLAW_AGENT_VERIFY  after tool use, one more turn to check the answer against the tool results first
 *      NEUROCLAW_AGENT_PLAN_FIRST  the model is told to write its steps with todo_write before it starts
 *      NEUROCLAW_AGENT_TRANSCRIPT  every job written step by step to <data>/harness/transcripts/*.jsonl
 *      NEUROCLAW_AGENT_MAX_MS  a time limit for one job (like the step limit: it then answers with what it has)
 *
 *    The tools:
 *      multi_edit    several exact replacements in one file, all or none
 *      apply_patch   a unified diff or a "*** Begin Patch" patch over several files, checked whole before anything is written
 *      notebook_edit replace, insert or delete one cell of a Jupyter notebook
 *      git           read-only git (status, diff, log, show, blame, ls-files, grep ...), no shell
 *      http_request  any HTTP method with headers and a body, public addresses only (it asks, like web_fetch)
 *      download_file a public URL saved into the workspace (asks twice: the fetch and the write)
 *      calc          exact arithmetic (whole numbers of any size, exact fractions, functions); small models cannot add
 *      now           the date and time, in any time zone
 *      think         a scratchpad: write reasoning down without doing anything
 *      wait          wait some seconds (for a background job, a server starting)
 *      ask_user      stop and ask the person one question, with choices; the job ends with the question
 *      tool_search   load the full description of tools that are only listed by name
 *
 * Every tool goes through the workbench door (runTool), like the others: rules, the tool gate, hooks, checkpoints.
 * Node built-ins and this repository only.
 */
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { agentToolsOn } from '../../models && skills/core/tool-zip.js';
import { writeFileAtomic } from '../../models && skills/core/atomic-write.js';
import { dataRoot } from '../platform/app-paths.js';
import { assertEgress } from './netguard.js';
import { checkPublicUrl, guarded, resolvePath, targetOf, ToolError, MAX_WRITE_BYTES, type AgentTool, type ToolContext } from './agent-tools.js';
import type { ToolCall } from '../../models && skills/core/open-model/chat-format.js';
import type { ParamSchema, ToolSpec } from './tool-protocol.js';

// ── switches ──

const flag = (name: string, d: boolean, env: NodeJS.ProcessEnv = process.env): boolean => {
  const v = (env[name] ?? '').trim();
  if (/^(1|on|true|yes)$/i.test(v)) return true;
  if (/^(0|off|false|no)$/i.test(v)) return false;
  return d;
};
export const harnessMaxOn = (env: NodeJS.ProcessEnv = process.env): boolean => flag('NEUROCLAW_HARNESS_MAX', false, env);
const maxed = (name: string, env: NodeJS.ProcessEnv = process.env) => flag(name, harnessMaxOn(env), env);
export const maxToolsOn = (env: NodeJS.ProcessEnv = process.env) => maxed('NEUROCLAW_MAX_TOOLS', env);
export const toolSearchOn = (env: NodeJS.ProcessEnv = process.env) => maxed('NEUROCLAW_TOOL_SEARCH', env);
export const verifyOn = (env: NodeJS.ProcessEnv = process.env) => maxed('NEUROCLAW_AGENT_VERIFY', env);
export const planFirstOn = (env: NodeJS.ProcessEnv = process.env) => maxed('NEUROCLAW_AGENT_PLAN_FIRST', env);
export const transcriptOn = (env: NodeJS.ProcessEnv = process.env) => maxed('NEUROCLAW_AGENT_TRANSCRIPT', env);
export const repairOn = (env: NodeJS.ProcessEnv = process.env) => flag('NEUROCLAW_TOOL_REPAIR', true, env);
export const parallelOn = (env: NodeJS.ProcessEnv = process.env) => flag('NEUROCLAW_TOOL_PARALLEL', true, env);
export const cycleNudgeOn = (env: NodeJS.ProcessEnv = process.env) => flag('NEUROCLAW_CYCLE_NUDGE', true, env);
export function modelRetries(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.NEUROCLAW_AGENT_RETRIES);
  return env.NEUROCLAW_AGENT_RETRIES !== undefined && Number.isFinite(n) ? Math.max(0, Math.min(5, Math.round(n))) : 2;
}
/**
 * A time limit for one job in ms (0 = none, only when asked for with NEUROCLAW_AGENT_MAX_MS=0). With nothing set:
 * 15 minutes with the max switch on, else 10 minutes. There used to be no limit at all by default, and on a CPU
 * writing a piece a second or slower, 12 tool steps of up to 1024 pieces each ran all night on one prompt.
 */
export const DEFAULT_JOB_MS = 10 * 60_000;
export function jobTimeLimitMs(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.NEUROCLAW_AGENT_MAX_MS);
  if (env.NEUROCLAW_AGENT_MAX_MS !== undefined && env.NEUROCLAW_AGENT_MAX_MS !== '' && Number.isFinite(n) && n >= 0) return Math.min(n, 24 * 3600_000);
  return harnessMaxOn(env) ? 15 * 60_000 : DEFAULT_JOB_MS;
}

/** Every switch of the harness and whether it is on now (GET /api/workbench/harness). */
export function harnessSwitches(env: NodeJS.ProcessEnv = process.env): Array<{ name: string; on: boolean | number; what: string }> {
  return [
    { name: 'NEUROCLAW_AGENT_TOOLS', on: agentToolsOn(env), what: 'the agent tool harness itself' },
    { name: 'NEUROCLAW_HARNESS_MAX', on: harnessMaxOn(env), what: 'every extra below at once' },
    { name: 'NEUROCLAW_MAX_TOOLS', on: maxToolsOn(env), what: 'multi_edit, apply_patch, notebook_edit, git, http_request, download_file, calc, now, think, wait, ask_user' },
    { name: 'NEUROCLAW_CODE_TOOLS', on: maxed('NEUROCLAW_CODE_TOOLS', env), what: 'find_code, replace_code, rename_code, check_code, run_tests, project_scripts (code-tools.ts)' },
    { name: 'NEUROCLAW_STORE_TOOLS', on: maxed('NEUROCLAW_STORE_TOOLS', env), what: 'store_find, store_see, store_use, store_stop (store-tools.ts)' },
    { name: 'NEUROCLAW_TOOL_SEARCH', on: toolSearchOn(env), what: 'only core tools written out; the rest loaded with tool_search' },
    { name: 'NEUROCLAW_AGENT_VERIFY', on: verifyOn(env), what: 'check the answer against the tool results before giving it' },
    { name: 'NEUROCLAW_AGENT_PLAN_FIRST', on: planFirstOn(env), what: 'write the steps with todo_write first' },
    { name: 'NEUROCLAW_AGENT_TRANSCRIPT', on: transcriptOn(env), what: 'every job written to <data>/harness/transcripts' },
    { name: 'NEUROCLAW_AGENT_MAX_MS', on: jobTimeLimitMs(env), what: 'time limit for one job, ms (0 = none)' },
    { name: 'NEUROCLAW_TOOL_REPAIR', on: repairOn(env), what: 'fix misspelt tool names and argument names' },
    { name: 'NEUROCLAW_TOOL_PARALLEL', on: parallelOn(env), what: 'run several read-only calls at once' },
    { name: 'NEUROCLAW_AGENT_RETRIES', on: modelRetries(env), what: 'times a failed model call is retried' },
    { name: 'NEUROCLAW_CYCLE_NUDGE', on: cycleNudgeOn(env), what: 'point out and stop A,B,A,B loops' },
  ];
}

// ── call repair ──

/** What a small model often calls a tool instead of its real name. */
const NAME_ALIASES: Record<string, string> = {
  read: 'read_file', readfile: 'read_file', cat: 'read_file', open_file: 'read_file', view: 'read_file', view_file: 'read_file', get_file: 'read_file', file_read: 'read_file',
  write: 'write_file', create_file: 'write_file', save_file: 'write_file', file_write: 'write_file', writefile: 'write_file',
  edit: 'edit_file', str_replace: 'edit_file', replace: 'edit_file', replace_in_file: 'edit_file', str_replace_editor: 'edit_file', file_edit: 'edit_file', editfile: 'edit_file',
  ls: 'list_dir', list: 'list_dir', list_files: 'list_dir', list_directory: 'list_dir', dir: 'list_dir', listdir: 'list_dir',
  find: 'glob', find_files: 'glob', search_files: 'glob', file_search: 'glob',
  search: 'grep', rg: 'grep', ripgrep: 'grep', search_code: 'grep', grep_search: 'grep', code_search: 'grep',
  shell: 'bash', run: 'bash', exec: 'bash', execute: 'bash', terminal: 'bash', run_command: 'bash', command: 'bash', sh: 'bash', run_shell: 'bash', run_terminal_cmd: 'bash',
  google: 'web_search', websearch: 'web_search', search_web: 'web_search', internet_search: 'web_search', browser_search: 'web_search',
  fetch: 'web_fetch', browse: 'web_fetch', open_url: 'web_fetch', webfetch: 'web_fetch', get_url: 'web_fetch', read_url: 'web_fetch',
  todo: 'todo_write', todowrite: 'todo_write', todos: 'todo_write', update_todos: 'todo_write', task_list: 'todo_write',
  task: 'agent', subagent: 'agent', sub_agent: 'agent', delegate: 'agent', dispatch_agent: 'agent',
  memory: 'recall', search_memory: 'recall', save_memory: 'remember', memorize: 'remember', store_memory: 'remember',
  calculator: 'calc', calculate: 'calc', math: 'calc', compute: 'calc', evaluate: 'calc',
  ask: 'ask_user', question: 'ask_user', ask_question: 'ask_user', ask_human: 'ask_user', clarify: 'ask_user',
  time: 'now', date: 'now', datetime: 'now', current_time: 'now', get_time: 'now',
  patch: 'apply_patch', applypatch: 'apply_patch', diff: 'apply_patch', multiedit: 'multi_edit', edits: 'multi_edit',
  sleep: 'wait', pause: 'wait', thinking: 'think', reason: 'think', scratchpad: 'think', http: 'http_request', curl: 'http_request', request: 'http_request', api_call: 'http_request',
  download: 'download_file', wget: 'download_file', plugin: 'use_plugin', find_tool: 'tool_search', search_tools: 'tool_search', load_tools: 'tool_search',
  outline: 'find_code', symbols: 'find_code', find_symbol: 'find_code', find_definition: 'find_code', find_references: 'find_code', repo_map: 'find_code',
  replace_symbol: 'replace_code', replace_function: 'replace_code', edit_function: 'replace_code', rename_symbol: 'rename_code', rename_function: 'rename_code',
  typecheck: 'check_code', type_check: 'check_code', lint: 'check_code', diagnostics: 'check_code', get_errors: 'check_code', test: 'run_tests', tests: 'run_tests', run_test: 'run_tests',
  npm: 'project_scripts', npm_run: 'project_scripts', npx: 'project_scripts', run_script: 'project_scripts', scripts: 'project_scripts', list_scripts: 'project_scripts',
};

/** What a small model often calls an argument instead of its real name. Used only when the tool has the real name. */
const ARG_ALIASES: Record<string, string[]> = {
  path: ['file_path', 'filepath', 'file', 'filename', 'file_name', 'target_file', 'dir', 'directory', 'folder', 'notebook_path', 'notebook'],
  command: ['cmd', 'commands', 'shell_command', 'script', 'bash_command', 'code'],
  old_text: ['old_string', 'old_str', 'old', 'search', 'find', 'original', 'from', 'target'],
  new_text: ['new_string', 'new_str', 'new', 'replacement', 'replace', 'to', 'with'],
  name: ['symbol', 'symbol_name', 'function', 'function_name', 'old_name', 'identifier'],
  new_name: ['new', 'to', 'rename_to', 'newname'],
  code: ['new_code', 'content', 'new_text', 'body', 'source'],
  content: ['contents', 'text', 'data', 'body', 'file_text', 'file_content'],
  url: ['link', 'href', 'uri', 'address', 'website'],
  query: ['q', 'search', 'search_query', 'keywords', 'term', 'question'],
  pattern: ['regex', 'glob_pattern', 'search', 'query', 'expr'],
  prompt: ['task', 'description', 'instructions', 'message'],
  expression: ['expr', 'formula', 'equation', 'input', 'math'],
  question: ['prompt', 'text', 'ask', 'message', 'query'],
  thought: ['thoughts', 'text', 'reasoning', 'note', 'content'],
  patch: ['diff', 'unified_diff', 'changes', 'input'],
  seconds: ['secs', 'duration', 'time', 'delay'],
  time_zone: ['timezone', 'tz', 'zone'],
  todos: ['tasks', 'items', 'list'],
};

const normName = (s: string): string => s.trim().replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().replace(/[\s\-.]+/g, '_').replace(/^functions?_/, '').replace(/^tools?_/, '');

function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 3) return 99;
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[b.length];
}

/** The real tool a misspelt name means, or null when no single tool is clearly meant. */
export function repairName(name: string, known: Iterable<string>): string | null {
  const names = [...known];
  if (names.includes(name)) return name;
  const n = normName(name);
  const exact = names.find(k => normName(k) === n || k.replace(/_/g, '') === n.replace(/_/g, ''));
  if (exact) return exact;
  const alias = NAME_ALIASES[n] ?? NAME_ALIASES[n.replace(/_/g, '')];
  if (alias && names.includes(alias)) return alias;
  // A tool server's tool, called without its mcp__<server>__ prefix.
  const mcp = names.filter(k => k.startsWith('mcp__') && normName(k.split('__').pop() ?? '') === n);
  if (mcp.length === 1) return mcp[0];
  if (n.length < 4) return null;
  let best: string | null = null, bestD = 99, tie = false;
  for (const k of names) {
    const dd = editDistance(n, normName(k));
    if (dd < bestD) { best = k; bestD = dd; tie = false; } else if (dd === bestD) tie = true;
  }
  return best && !tie && bestD <= (n.length >= 8 ? 2 : 1) ? best : null;
}

/** Arguments the way the tool wants them: JSON in a string parsed, alias names renamed, "5" made 5, a bare value given its one name. */
export function repairArgs(spec: Pick<ToolSpec, 'parameters'>, args: unknown): { args: Record<string, unknown>; changed: string[] } {
  const props = spec.parameters.properties ?? {};
  const changed: string[] = [];
  let a: unknown = args;
  if (typeof a === 'string') {
    const t = a.trim();
    if (/^[{[]/.test(t)) { try { a = JSON.parse(t); changed.push('arguments were JSON text'); } catch { /* left as it is */ } }
  }
  if (a === undefined || a === null) a = {};
  if (typeof a !== 'object' || Array.isArray(a)) {
    const need = spec.parameters.required ?? [];
    const only = need.length === 1 ? need[0] : Object.keys(props).length === 1 ? Object.keys(props)[0] : null;
    if (!only) return { args: {}, changed };
    changed.push(`a bare value was read as "${only}"`);
    a = { [only]: a };
  }
  const out: Record<string, unknown> = { ...(a as Record<string, unknown>) };
  // Text the reader could not parse as JSON arrives as {"value": ...}: give it to the tool's one required argument.
  const keys = Object.keys(out);
  if (keys.length === 1 && keys[0] === 'value' && !('value' in props)) {
    const need = spec.parameters.required ?? [];
    if (need.length === 1) { out[need[0]] = out.value; delete out.value; changed.push(`the text was read as "${need[0]}"`); }
  }
  for (const [real, aliases] of Object.entries(ARG_ALIASES)) {
    if (!(real in props) || out[real] !== undefined) continue;
    const hit = aliases.find(x => out[x] !== undefined && !(x in props));
    if (hit) { out[real] = out[hit]; delete out[hit]; changed.push(`"${hit}" read as "${real}"`); }
  }
  // Case and dash slips: "Path", "old-text".
  for (const k of Object.keys(out)) {
    if (k in props) continue;
    const m = Object.keys(props).find(p => normName(p) === normName(k) && out[p] === undefined);
    if (m) { out[m] = out[k]; delete out[k]; changed.push(`"${k}" read as "${m}"`); }
  }
  for (const [k, v] of Object.entries(out)) {
    const p = props[k];
    if (!p) continue;
    if ((p.type === 'integer' || p.type === 'number') && typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) { out[k] = Number(v); }
    else if (p.type === 'boolean' && typeof v === 'string' && /^(true|false|yes|no|1|0)$/i.test(v.trim())) { out[k] = /^(true|yes|1)$/i.test(v.trim()); }
    else if ((p.type === 'array' || p.type === 'object') && typeof v === 'string' && /^\s*[[{]/.test(v)) { try { out[k] = JSON.parse(v); changed.push(`"${k}" was JSON text`); } catch { /* left */ } }
    else if (p.type === 'array' && v !== undefined && v !== null && !Array.isArray(v) && typeof v !== 'object') { out[k] = [v]; changed.push(`"${k}" made a list`); }
    else if (p.type === 'string' && (typeof v === 'number' || typeof v === 'boolean')) { out[k] = String(v); }
  }
  return { args: out, changed };
}

/** One call, repaired against the tools there are. `note` says what was read differently, for the model to learn from. */
export function repairCall(call: ToolCall, tools: Map<string, Pick<ToolSpec, 'parameters'>>): { call: ToolCall; note: string } {
  const notes: string[] = [];
  let name = call.name;
  if (!tools.has(name)) {
    const fixed = repairName(name, tools.keys());
    if (fixed) { notes.push(`"${name}" read as ${fixed}`); name = fixed; }
  }
  const spec = tools.get(name);
  if (!spec) return { call, note: '' };
  const r = repairArgs(spec, call.arguments);
  notes.push(...r.changed);
  return { call: { ...call, name, arguments: r.args }, note: notes.length ? `(Call read as ${name}: ${notes.join('; ')}.)` : '' };
}

// ── loop helpers ──

/** Permissions whose tools change nothing, so several can run at the same time. */
export const PARALLEL_SAFE = new Set(['read', 'search', 'websearch', 'think', 'calc', 'time', 'git']);

/**
 * A loop with a period of 2 or 3 calls (A,B,A,B or A,B,C,A,B,C) at the end of `keys`: how many times it has come in a
 * row, or 0. A single call repeated is the loop's own exact-repeat check, not this.
 */
export function cycleCount(keys: string[]): number {
  for (const p of [2, 3]) {
    if (keys.length < 2 * p) continue;
    const pat = keys.slice(-p);
    if (new Set(pat).size < 2) continue;
    let times = 0;
    for (let end = keys.length; end - p >= 0; end -= p) {
      const chunk = keys.slice(end - p, end);
      if (chunk.every((k, i) => k === pat[i])) times++; else break;
    }
    if (times >= 2) return times;
  }
  return 0;
}

export const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** A job's transcript: one JSON line per event, in <data>/harness/transcripts/. Writing never breaks a job. */
export class Transcript {
  readonly file: string | null;
  constructor(label: string, on = transcriptOn()) {
    if (!on) { this.file = null; return; }
    let file: string | null = null;
    try {
      const dir = path.join(dataRoot(), 'harness', 'transcripts');
      mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      file = path.join(dir, `${stamp}-${label.replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || 'agent'}-${Math.random().toString(36).slice(2, 8)}.jsonl`);
    } catch { file = null; }
    this.file = file;
  }
  add(type: string, data: Record<string, unknown>): void {
    if (!this.file) return;
    try { appendFileSync(this.file, JSON.stringify({ at: new Date().toISOString(), type, ...data }) + '\n'); } catch { /* best effort */ }
  }
}

/** Tools always written out in full when tool search is on; the rest are listed by name only. */
export const CORE_TOOLS = new Set(['read_file', 'write_file', 'edit_file', 'list_dir', 'glob', 'grep', 'bash', 'web_search', 'web_fetch', 'todo_write', 'remember', 'recall', 'agent', 'use_plugin', 'ask_user', 'think', 'tool_search', 'research']);

/** The line that lists the tools that are not written out, for the system turn. */
export function deferredLine(tools: Array<Pick<ToolSpec, 'name' | 'description'>>): string {
  if (!tools.length) return '';
  return `More tools exist that are not written out above. To use one, first call tool_search with its name or what you need; its full description is then added. They are:\n${tools.map(t => `- ${t.name}: ${t.description.split(/(?<=\.)\s/)[0].slice(0, 90)}`).join('\n')}`;
}

/** Tools that match a tool_search query: by exact names (comma-separated) or by words in the name and description. */
export function searchTools<T extends Pick<ToolSpec, 'name' | 'description'>>(query: string, tools: T[], limit = 6): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const names = q.split(/[,\s]+/).filter(Boolean);
  const byName = tools.filter(t => names.includes(t.name.toLowerCase()));
  if (byName.length) return byName.slice(0, limit);
  const words = q.split(/\W+/).filter(w => w.length > 2);
  return tools
    .map(t => { const hay = `${t.name.replace(/_/g, ' ')} ${t.description}`.toLowerCase(); return { t, s: words.reduce((n, w) => n + (hay.includes(w) ? (t.name.includes(w) ? 3 : 1) : 0), 0) }; })
    .filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, limit).map(x => x.t);
}

export const VERIFY_PROMPT = 'Before you finish: check the answer you just wrote against what the tools actually returned. If something in it is wrong, unchecked or unfinished, fix it now (you may call tools). If it is right, reply with the final answer only, no tool call.';
export const PLAN_FIRST_GUIDE = 'For a job with more than one step, start by writing your steps with todo_write, then keep the list up to date as you go.';
export const cycleNudge = (n: number) => `[harness] You have gone round the same ${n > 0 ? 'few calls' : 'calls'} again and again without getting further. Do something different: read what the results said, try another tool or another argument, or answer with what you have.`;

// ── the tools ──

const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : v === undefined || v === null ? d : String(v));
const num = (v: unknown, d: number): number => { const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) ? n : d; };
const bool = (v: unknown): boolean => v === true || v === 'true';
const obj = (properties: ParamSchema['properties'], required: string[] = []): ParamSchema => ({ type: 'object', properties, required });

/** Several replacements in one text, in order; each must be found (exactly once unless replace_all). Throws on the first that fails. */
export function applyEdits(text: string, edits: Array<{ old_text: string; new_text: string; replace_all?: boolean }>): { text: string; count: number } {
  let out = text, count = 0;
  edits.forEach((e, i) => {
    if (!e.old_text) throw new ToolError(`Edit ${i + 1}: old_text is empty.`);
    if (e.old_text === e.new_text) throw new ToolError(`Edit ${i + 1}: old_text and new_text are the same.`);
    const n = out.split(e.old_text).length - 1;
    if (n === 0) throw new ToolError(`Edit ${i + 1}: old_text was not found${i ? ' (after the edits before it)' : ''}. Nothing was changed.`);
    if (n > 1 && !e.replace_all) throw new ToolError(`Edit ${i + 1}: old_text appears ${n} times; give more text so it is unique, or set replace_all. Nothing was changed.`);
    out = e.replace_all ? out.split(e.old_text).join(e.new_text) : out.replace(e.old_text, () => e.new_text);
    count += e.replace_all ? n : 1;
  });
  return { text: out, count };
}

export const MULTI_EDIT: AgentTool = {
  name: 'multi_edit', permission: 'edit',
  description: 'Make several exact replacements in one file at once. They apply in order, and if any one fails nothing is changed. Read the file first.',
  parameters: obj({
    path: { type: 'string', description: 'File path' },
    edits: { type: 'array', description: 'The replacements, in order', items: { type: 'object', properties: { old_text: { type: 'string' }, new_text: { type: 'string' }, replace_all: { type: 'boolean' } } } },
  }, ['path', 'edits']),
  async run(a, ctx) {
    const abs = resolvePath(ctx.root, a.path);
    const list = (Array.isArray(a.edits) ? a.edits : []).slice(0, 100).map(e => {
      const o = (e && typeof e === 'object' ? e : {}) as Record<string, unknown>;
      return { old_text: str(o.old_text ?? o.old_string ?? o.old), new_text: str(o.new_text ?? o.new_string ?? o.new), replace_all: bool(o.replace_all) };
    });
    if (!list.length) return '[not done] No edits given.';
    return guarded(ctx, { tool: 'edit', target: targetOf(ctx.root, abs) }, () => {
      if (!existsSync(abs)) throw new ToolError(`No file at ${targetOf(ctx.root, abs)}.`);
      const r = applyEdits(readFileSync(abs, 'utf8'), list);
      writeFileAtomic(abs, r.text);
      return `Edited ${targetOf(ctx.root, abs)}: ${list.length} edit(s), ${r.count} replacement(s).`;
    });
  },
};

// apply_patch

export interface PatchOp { kind: 'update' | 'add' | 'delete'; path: string; moveTo?: string; hunks: Array<{ old: string[]; new: string[]; hint?: number }>; content?: string }

/** Read a patch: a unified diff (git diff, diff -u) or the "*** Begin Patch" format. Throws on a patch it cannot read. */
export function parsePatch(patch: string): PatchOp[] {
  const lines = patch.replace(/\r\n/g, '\n').split('\n');
  const ops: PatchOp[] = [];
  if (lines.some(l => /^\*\*\* (Begin Patch|Update File:|Add File:|Delete File:)/.test(l))) {
    let cur: PatchOp | null = null;
    let hunk: { old: string[]; new: string[] } | null = null;
    const close = () => { if (cur && hunk && (hunk.old.length || hunk.new.length)) cur.hunks.push(hunk); hunk = null; };
    for (const l of lines) {
      let m: RegExpMatchArray | null;
      if (/^\*\*\* (Begin|End) Patch/.test(l) || l === '*** End of File') { continue; }
      if ((m = l.match(/^\*\*\* (Update|Add|Delete) File: (.+)$/))) {
        close();
        cur = { kind: m[1] === 'Update' ? 'update' : m[1] === 'Add' ? 'add' : 'delete', path: m[2].trim(), hunks: [], content: m[1] === 'Add' ? '' : undefined };
        ops.push(cur);
        continue;
      }
      if (!cur) continue;
      if ((m = l.match(/^\*\*\* Move to: (.+)$/))) { cur.moveTo = m[1].trim(); continue; }
      if (cur.kind === 'add') { if (l.startsWith('+')) cur.content += `${cur.content ? '\n' : ''}${l.slice(1)}`; continue; }
      if (l.startsWith('@@')) { close(); hunk = { old: [], new: [] }; continue; }
      if (cur.kind !== 'update') continue;
      if (!hunk) hunk = { old: [], new: [] };
      if (l.startsWith('+')) hunk.new.push(l.slice(1));
      else if (l.startsWith('-')) hunk.old.push(l.slice(1));
      else if (l.startsWith(' ') || l === '') { hunk.old.push(l.slice(1)); hunk.new.push(l.slice(1)); }
    }
    close();
    for (const op of ops) if (op.kind === 'add' && op.content !== undefined && !op.content.endsWith('\n')) op.content += '\n';
  } else {
    const strip = (p: string) => { const t = p.trim().split('\t')[0]; return t === '/dev/null' ? t : t.replace(/^[ab]\//, ''); };
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].startsWith('--- ') || !lines[i + 1]?.startsWith('+++ ')) continue;
      const from = strip(lines[i].slice(4)), to = strip(lines[i + 1].slice(4));
      i += 2;
      const op: PatchOp = from === '/dev/null' ? { kind: 'add', path: to, hunks: [] } : to === '/dev/null' ? { kind: 'delete', path: from, hunks: [] } : { kind: 'update', path: from, moveTo: to !== from ? to : undefined, hunks: [] };
      for (; i < lines.length && !(lines[i].startsWith('--- ') && lines[i + 1]?.startsWith('+++ ')) && !lines[i].startsWith('diff --git'); i++) {
        const m = lines[i].match(/^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/);
        if (m) { op.hunks.push({ old: [], new: [], hint: Number(m[1]) }); continue; }
        const h = op.hunks[op.hunks.length - 1];
        if (!h) continue;
        const l = lines[i];
        if (l.startsWith('\\')) continue;
        if (l.startsWith('+')) h.new.push(l.slice(1));
        else if (l.startsWith('-')) h.old.push(l.slice(1));
        else if (l.startsWith(' ') || (l === '' && i < lines.length - 1)) { h.old.push(l.slice(1)); h.new.push(l.slice(1)); }
      }
      i--;
      if (op.kind === 'add') { const lines2 = op.hunks.flatMap(h => h.new); op.content = lines2.join('\n') + '\n'; }
      ops.push(op);
    }
  }
  if (!ops.length) throw new ToolError('No file changes found in that patch. Write it as a unified diff (--- a/file, +++ b/file, @@ hunks) or as *** Begin Patch / *** Update File: path.');
  return ops;
}

/** One file's text with a patch's hunks applied. Each hunk is found by its old lines (nearest to its line number first; then ignoring trailing spaces). */
export function applyHunks(text: string, hunks: PatchOp['hunks'], label = 'the file'): string {
  const lines = text.split('\n');
  let from = 0;
  hunks.forEach((h, n) => {
    const find = (eq: (a: string, b: string) => boolean): number => {
      if (!h.old.length) return h.hint ? Math.min(lines.length, Math.max(0, h.hint - 1)) : lines.length;
      const hits: number[] = [];
      for (let i = from; i + h.old.length <= lines.length; i++) if (h.old.every((l, k) => eq(lines[i + k], l))) hits.push(i);
      if (!hits.length) return -1;
      const want = (h.hint ?? 1) - 1;
      return hits.sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0];
    };
    let at = find((a, b) => a === b);
    if (at < 0) at = find((a, b) => a.trimEnd() === b.trimEnd());
    if (at < 0) at = find((a, b) => a.trim() === b.trim());
    if (at < 0) throw new ToolError(`Hunk ${n + 1} for ${label} does not match the file (its old lines were not found). Read the file and make the patch again. Nothing was changed.`);
    lines.splice(at, h.old.length, ...h.new);
    from = at + h.new.length;
  });
  return lines.join('\n');
}

export const APPLY_PATCH: AgentTool = {
  name: 'apply_patch', permission: 'edit',
  description: 'Change one or more files with a patch: a unified diff (--- a/x, +++ b/x, @@ hunks) or "*** Begin Patch" with *** Update File / *** Add File / *** Delete File. The whole patch is checked before anything is written.',
  parameters: obj({ patch: { type: 'string', description: 'The patch text' } }, ['patch']),
  async run(a, ctx) {
    let ops: PatchOp[];
    try { ops = parsePatch(str(a.patch)); } catch (e) { return `[not done] ${(e as Error).message}`; }
    if (ops.length > 50) return '[not done] That patch changes more than 50 files.';
    // Check every file first, so a patch that does not fit changes nothing.
    const plan: Array<{ op: PatchOp; abs: string; dest: string; text?: string }> = [];
    for (const op of ops) {
      const abs = resolvePath(ctx.root, op.path);
      const dest = op.moveTo ? resolvePath(ctx.root, op.moveTo) : abs;
      if (op.kind === 'add') {
        if (existsSync(abs)) return `[not done] ${targetOf(ctx.root, abs)} already exists; patch it as an update instead. Nothing was changed.`;
        if (Buffer.byteLength(op.content ?? '') > MAX_WRITE_BYTES) return `[not done] ${op.path} is too big.`;
        plan.push({ op, abs, dest, text: op.content ?? '' });
      } else {
        if (!existsSync(abs) || statSync(abs).isDirectory()) return `[not done] No file at ${targetOf(ctx.root, abs)}. Nothing was changed.`;
        if (op.kind === 'delete') { plan.push({ op, abs, dest }); continue; }
        try { plan.push({ op, abs, dest, text: applyHunks(readFileSync(abs, 'utf8'), op.hunks, targetOf(ctx.root, abs)) }); }
        catch (e) { return `[not done] ${(e as Error).message}`; }
      }
    }
    const done: string[] = [];
    for (const p of plan) {
      const t = targetOf(ctx.root, p.abs), d = targetOf(ctx.root, p.dest);
      const r = p.op.kind === 'delete'
        ? await guarded(ctx, { tool: 'delete', target: t }, () => { unlinkSync(p.abs); return `deleted ${t}`; })
        : p.op.kind === 'add'
          ? await guarded(ctx, { tool: 'write', target: t }, () => { mkdirSync(path.dirname(p.abs), { recursive: true }); writeFileAtomic(p.abs, p.text!); return `added ${t}`; })
          : await guarded(ctx, { tool: 'edit', target: d === t ? t : d }, () => {
            mkdirSync(path.dirname(p.dest), { recursive: true });
            writeFileAtomic(p.dest, p.text!);
            if (p.dest !== p.abs) unlinkSync(p.abs);
            return d === t ? `updated ${t} (${p.op.hunks.length} hunk(s))` : `moved ${t} to ${d} and updated it`;
          });
      if (r.startsWith('[not done]')) return `${r}${done.length ? `\nAlready applied before this: ${done.join('; ')}. (Undo reverts them.)` : ''}`;
      done.push(r.split('\n')[0]);
    }
    return `Patch applied: ${done.join('; ')}.`;
  },
};

export const NOTEBOOK_EDIT: AgentTool = {
  name: 'notebook_edit', permission: 'edit',
  description: 'Change one cell of a Jupyter notebook (.ipynb): replace its source, insert a new cell before it, or delete it. Cells are counted from 0.',
  parameters: obj({
    path: { type: 'string', description: 'Notebook path' }, cell: { type: 'integer', description: 'Cell number, from 0 (for insert: the new cell goes here; the end when left out)' },
    source: { type: 'string', description: 'The new source' }, mode: { type: 'string', enum: ['replace', 'insert', 'delete'] }, cell_type: { type: 'string', enum: ['code', 'markdown'] },
  }, ['path']),
  async run(a, ctx) {
    const abs = resolvePath(ctx.root, a.path);
    const mode = (['replace', 'insert', 'delete'] as const).find(m => m === a.mode) ?? 'replace';
    return guarded(ctx, { tool: 'edit', target: targetOf(ctx.root, abs) }, () => {
      if (!existsSync(abs)) throw new ToolError(`No notebook at ${targetOf(ctx.root, abs)}.`);
      let nb: { cells?: Array<Record<string, unknown>> };
      try { nb = JSON.parse(readFileSync(abs, 'utf8')); } catch { throw new ToolError('That file is not a notebook (not JSON).'); }
      if (!Array.isArray(nb.cells)) throw new ToolError('That notebook has no cells list.');
      const cells = nb.cells;
      const i = Math.floor(num(a.cell, mode === 'insert' ? cells.length : -1));
      const src = str(a.source).split(/(?<=\n)/);
      if (mode === 'insert') {
        if (i < 0 || i > cells.length) throw new ToolError(`Cell ${i} is out of range (0 to ${cells.length}).`);
        const type = a.cell_type === 'markdown' ? 'markdown' : 'code';
        cells.splice(i, 0, type === 'code' ? { cell_type: 'code', metadata: {}, source: src, outputs: [], execution_count: null } : { cell_type: 'markdown', metadata: {}, source: src });
      } else {
        if (i < 0 || i >= cells.length) throw new ToolError(`Cell ${i} is out of range (0 to ${cells.length - 1}).`);
        if (mode === 'delete') cells.splice(i, 1);
        else {
          cells[i].source = src;
          if (a.cell_type === 'markdown' || a.cell_type === 'code') cells[i].cell_type = a.cell_type;
          if (cells[i].cell_type === 'code') { cells[i].outputs = []; cells[i].execution_count = null; }
          else { delete cells[i].outputs; delete cells[i].execution_count; }
        }
      }
      writeFileAtomic(abs, JSON.stringify(nb, null, 1) + '\n');
      return `${mode === 'insert' ? 'Inserted' : mode === 'delete' ? 'Deleted' : 'Replaced'} cell ${i} of ${targetOf(ctx.root, abs)} (${cells.length} cells now).`;
    });
  },
};

// git, read-only

const GIT_READ = new Set(['status', 'diff', 'log', 'show', 'blame', 'ls-files', 'grep', 'rev-parse', 'describe', 'shortlog', 'branch', 'tag', 'remote', 'reflog', 'ls-tree', 'cat-file', 'stash']);
const GIT_BAD_ARG = /^(--output|--exec|--upload-pack|--receive-pack|--ext-diff|--textconv|--git-dir|--work-tree|--namespace|--config|-c$|-o$|--open-files-in-pager|-O)/;

/** Split a command line into words (quotes kept together); no shell is involved. */
export function splitArgs(s: string): string[] {
  const out: string[] = [];
  let cur = '', inWord = false, q: '"' | "'" | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === q) q = null;
      else if (c === '\\' && q === '"' && i + 1 < s.length) cur += s[++i];
      else cur += c;
    } else if (c === '"' || c === "'") { q = c; inWord = true; }
    else if (/\s/.test(c)) { if (inWord) out.push(cur); cur = ''; inWord = false; }
    else if (c === '\\' && i + 1 < s.length) { cur += s[++i]; inWord = true; }
    else { cur += c; inWord = true; }
  }
  if (inWord) out.push(cur);
  return out;
}

/** Whether a git command only reads. Returns why not, or null. */
export function gitReadOnlyProblem(words: string[]): string | null {
  const [sub, ...rest] = words;
  if (!sub || !GIT_READ.has(sub)) return `Only read-only git is allowed here (${[...GIT_READ].join(', ')}); use bash for anything that changes the repository.`;
  const bad = rest.find(w => GIT_BAD_ARG.test(w));
  if (bad) return `The option ${bad} is not allowed in read-only git.`;
  const pos = rest.filter(w => !w.startsWith('-'));
  if ((sub === 'branch' || sub === 'tag') && pos.length && !rest.some(w => /^(-l|--list|--contains|--merged|--no-merged|--points-at)$/.test(w))) return `git ${sub} with a name would create one; only listing is allowed here.`;
  if (sub === 'branch' && rest.some(w => /^-(d|D|m|M|c|C|f)$|^--(delete|move|copy|force|set-upstream|unset-upstream|edit-description)/.test(w))) return 'That would change branches.';
  if (sub === 'tag' && rest.some(w => /^-(d|a|s|f|m)$|^--(delete|annotate|sign|force)/.test(w))) return 'That would change tags.';
  if (sub === 'remote' && pos.length && !['show', 'get-url'].includes(pos[0])) return 'Only git remote, remote -v, remote show and remote get-url are allowed here.';
  if (sub === 'stash' && pos.length && !['list', 'show'].includes(pos[0])) return 'Only git stash list and git stash show are allowed here.';
  if (sub === 'stash' && !pos.length) return 'Plain git stash would change the working tree; use git stash list.';
  if (sub === 'reflog' && pos.length && !['show'].includes(pos[0]) && !pos[0].includes('@') && !/^[\w./-]+$/.test(pos[0])) return 'Only reading the reflog is allowed here.';
  if (sub === 'reflog' && pos.length && ['expire', 'delete'].includes(pos[0])) return 'Only reading the reflog is allowed here.';
  return null;
}

export const GIT: AgentTool = {
  name: 'git', permission: 'git',
  description: 'Read-only git in the workspace, without a shell: status, diff, log, show, blame, ls-files, grep, branch (list) and the like. Example args: "log --oneline -10".',
  parameters: obj({ args: { type: 'string', description: 'What follows "git", e.g. "diff HEAD~1 -- src"' } }, ['args']),
  async run(a, ctx) {
    const words = splitArgs(str(a.args).replace(/^\s*git\s+/, ''));
    const problem = gitReadOnlyProblem(words);
    if (problem) return `[not done] ${problem}`;
    const sub = words[0];
    const extra = ['diff', 'show', 'log'].includes(sub) ? ['--no-ext-diff', '--no-textconv'] : [];
    return guarded(ctx, { tool: 'git', target: `git ${words.join(' ')}`.slice(0, 300) }, () => new Promise<string>((resolve) => {
      const child = spawn('git', ['--no-pager', '-c', 'core.pager=cat', '-c', 'core.fsmonitor=false', '-c', 'diff.external=', sub, ...extra, ...words.slice(1)], { cwd: ctx.root, env: { ...process.env, GIT_PAGER: 'cat', PAGER: 'cat', GIT_EXTERNAL_DIFF: '', GIT_TERMINAL_PROMPT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      const add = (b: Buffer) => { if (out.length < 40_000) out += b.toString('utf8'); };
      child.stdout.on('data', add); child.stderr.on('data', add);
      const timer = setTimeout(() => child.kill('SIGKILL'), 30_000);
      child.on('error', (e) => { clearTimeout(timer); resolve(`[not done] git could not start: ${e.message}`); });
      child.on('close', (code) => { clearTimeout(timer); resolve(`${out.length >= 40_000 ? out.slice(0, 40_000) + '\n[output cut]' : out.trimEnd() || '(no output)'}${code ? `\n[exit code ${code}]` : ''}`); });
    }));
  },
};

// the web

const DROP_HEADERS = /^(host|content-length|connection|transfer-encoding|upgrade|proxy-.*|te|trailer|keep-alive)$/i;

async function publicFetch(url: string, init: RequestInit, purpose: string): Promise<{ res: Response; url: URL }> {
  assertEgress(url, purpose);
  let u = await checkPublicUrl(url);
  let res: Response | null = null;
  let method = init.method ?? 'GET', body = init.body;
  for (let hop = 0; hop < 5; hop++) {
    res = await fetch(u, { ...init, method, body, redirect: 'manual', signal: AbortSignal.timeout(30_000) });
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      u = await checkPublicUrl(new URL(loc, u).toString());
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) { method = 'GET'; body = undefined; }
      continue;
    }
    break;
  }
  if (!res) throw new ToolError('No answer.');
  return { res, url: u };
}

export const HTTP_REQUEST: AgentTool = {
  name: 'http_request', permission: 'fetch',
  description: 'Send an HTTP request (GET, POST, PUT, PATCH, DELETE, HEAD) to a public address, with headers and a body, and get the status, headers and body back. For APIs. Asks the owner first.',
  parameters: obj({
    url: { type: 'string', description: 'Full http(s) address' }, method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'] },
    headers: { type: 'object', description: 'Request headers' }, body: { type: 'string', description: 'Request body (send JSON as text)' }, max_chars: { type: 'integer' },
  }, ['url']),
  async run(a, ctx) {
    const url = str(a.url).trim();
    const method = str(a.method, 'GET').toUpperCase();
    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(method)) return `[not done] ${method} is not a method this tool sends.`;
    const body = a.body === undefined || a.body === null ? undefined : typeof a.body === 'string' ? a.body : JSON.stringify(a.body);
    if (body && (method === 'GET' || method === 'HEAD')) return `[not done] A ${method} request has no body.`;
    if (body && body.length > 1_000_000) return '[not done] The body is over 1 MB.';
    const headers: Record<string, string> = { 'User-Agent': 'NeuroClaw' };
    for (const [k, v] of Object.entries(a.headers && typeof a.headers === 'object' ? a.headers as Record<string, unknown> : {})) {
      if (!DROP_HEADERS.test(k) && /^[\w-]+$/.test(k)) headers[k] = str(v).replace(/[\r\n]/g, ' ').slice(0, 4000);
    }
    if (body && !Object.keys(headers).some(k => k.toLowerCase() === 'content-type')) headers['Content-Type'] = /^\s*[[{]/.test(body) ? 'application/json' : 'text/plain';
    const cap = Math.min(50_000, Math.max(200, Math.floor(num(a.max_chars, 8000))));
    return guarded(ctx, { tool: 'fetch', target: url, input: { method } }, async () => {
      const { res, url: u } = await publicFetch(url, { method, headers, body }, 'http_request');
      const keep = ['content-type', 'content-length', 'location', 'retry-after', 'x-ratelimit-remaining', 'etag', 'last-modified'];
      const hs = keep.map(k => [k, res.headers.get(k)] as const).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n');
      let text = method === 'HEAD' ? '' : (await res.text()).slice(0, 2_000_000);
      if (/json/i.test(res.headers.get('content-type') ?? '')) { try { text = JSON.stringify(JSON.parse(text), null, 2); } catch { /* as sent */ } }
      return `${res.status} ${res.statusText} ${method} ${u.toString()}\n${hs}\n\n${text.slice(0, cap)}${text.length > cap ? `\n[cut at ${cap} characters of ${text.length}]` : ''}`.trim();
    });
  },
};

export const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;

export const DOWNLOAD_FILE: AgentTool = {
  name: 'download_file', permission: 'fetch',
  description: 'Download a file from a public address into the workspace (up to 50 MB). Asks the owner first.',
  parameters: obj({ url: { type: 'string', description: 'Full http(s) address' }, path: { type: 'string', description: 'Where to save it' } }, ['url', 'path']),
  async run(a, ctx) {
    const url = str(a.url).trim();
    const abs = resolvePath(ctx.root, a.path);
    let data: Buffer | null = null, type = '';
    const got = await guarded(ctx, { tool: 'fetch', target: url }, async () => {
      const { res } = await publicFetch(url, { headers: { 'User-Agent': 'NeuroClaw' } }, 'download_file');
      if (!res.ok) throw new ToolError(`The server answered ${res.status} ${res.statusText}.`);
      const len = Number(res.headers.get('content-length'));
      if (Number.isFinite(len) && len > MAX_DOWNLOAD_BYTES) throw new ToolError(`That file is ${len} bytes, over the 50 MB limit.`);
      const parts: Buffer[] = []; let size = 0;
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        size += chunk.length;
        if (size > MAX_DOWNLOAD_BYTES) throw new ToolError('That file is over the 50 MB limit.');
        parts.push(Buffer.from(chunk));
      }
      data = Buffer.concat(parts); type = res.headers.get('content-type') ?? '';
      return 'fetched';
    });
    if (got.startsWith('[not done]')) return got;
    const buf = data as Buffer | null;
    if (!buf) return '[not done] Nothing was downloaded.';
    return guarded(ctx, { tool: 'write', target: targetOf(ctx.root, abs), input: { bytes: buf.length } }, () => {
      const existed = existsSync(abs);
      mkdirSync(path.dirname(abs), { recursive: true });
      writeFileAtomic(abs, buf);
      return `${existed ? 'Replaced' : 'Saved'} ${targetOf(ctx.root, abs)} (${buf.length} bytes${type ? `, ${type.split(';')[0]}` : ''}).`;
    });
  },
};

// calc: exact arithmetic

type Q = { n: bigint; d: bigint };
type Val = { q: Q } | { f: number };
const gcd = (a: bigint, b: bigint): bigint => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; };
const mkQ = (n: bigint, d: bigint): Q => { if (d === 0n) throw new ToolError('Division by zero.'); if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d) || 1n; return { n: n / g, d: d / g }; };
const toF = (v: Val): number => ('f' in v ? v.f : Number(v.q.n) / Number(v.q.d));
const isInt = (v: Val): v is { q: Q } => 'q' in v && v.q.d === 1n;

/** Exact where it can be: whole numbers of any size and fractions stay exact; functions and roots give decimals. No eval. */
export function calculate(expr: string): string {
  const src = expr.replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/,(?=\d{3}\b)/g, '');
  const toks = src.match(/\d+(?:\.\d+)?(?:e[+-]?\d+)?|\.\d+|\*\*|\/\/|[A-Za-z_]\w*|[-+*/%^()!,]|\S/gi) ?? [];
  let i = 0;
  const peek = () => toks[i];
  const take = (t?: string) => { const x = toks[i]; if (t && x !== t) throw new ToolError(`Expected "${t}" but found "${x ?? 'the end'}".`); i++; return x; };
  const consts: Record<string, number> = { pi: Math.PI, e: Math.E, tau: 2 * Math.PI, phi: (1 + Math.sqrt(5)) / 2, inf: Infinity };
  const fns: Record<string, (...x: number[]) => number> = {
    sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2,
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, ln: Math.log, log: Math.log10, log10: Math.log10, log2: Math.log2, exp: Math.exp, floor: Math.floor, ceil: Math.ceil,
    round: Math.round, trunc: Math.trunc, sign: Math.sign, min: Math.min, max: Math.max, pow: Math.pow, hypot: Math.hypot, deg: (x) => (x * 180) / Math.PI, rad: (x) => (x * Math.PI) / 180,
  };
  const num2 = (s: string): Val => {
    if (/^\d+$/.test(s)) return { q: { n: BigInt(s), d: 1n } };
    const m = s.match(/^(\d*)\.(\d+)$/);
    if (m) return { q: mkQ(BigInt((m[1] || '0') + m[2]), 10n ** BigInt(m[2].length)) };
    return { f: Number(s) };
  };
  const bin = (op: string, a: Val, b: Val): Val => {
    if ('q' in a && 'q' in b) {
      const x = a.q, y = b.q;
      if (op === '+') return { q: mkQ(x.n * y.d + y.n * x.d, x.d * y.d) };
      if (op === '-') return { q: mkQ(x.n * y.d - y.n * x.d, x.d * y.d) };
      if (op === '*') return { q: mkQ(x.n * y.n, x.d * y.d) };
      if (op === '/') return { q: mkQ(x.n * y.d, x.d * y.n) };
      if (op === '//') return { q: { n: (() => { const r = mkQ(x.n * y.d, x.d * y.n); const f = r.n / r.d; return r.n < 0n && f * r.d !== r.n ? f - 1n : f; })(), d: 1n } };
      if (op === '%' && x.d === 1n && y.d === 1n) { if (y.n === 0n) throw new ToolError('Division by zero.'); const r = x.n % y.n; return { q: { n: r < 0n !== y.n < 0n && r !== 0n ? r + y.n : r, d: 1n } }; }
      if (op === '^' && y.d === 1n && (y.n >= 0n ? y.n <= 100_000n : y.n >= -100_000n)) {
        const e = y.n < 0n ? -y.n : y.n;
        if ((x.n.toString().length + x.d.toString().length) * Number(e) > 2_000_000) throw new ToolError('That number is too big to write out.');
        const p = { n: x.n ** e, d: x.d ** e };
        return { q: y.n < 0n ? mkQ(p.d, p.n) : p };
      }
    }
    const fa = toF(a), fb = toF(b);
    const r = op === '+' ? fa + fb : op === '-' ? fa - fb : op === '*' ? fa * fb : op === '/' ? fa / fb : op === '//' ? Math.floor(fa / fb) : op === '%' ? ((fa % fb) + fb) % fb : Math.pow(fa, fb);
    return { f: r };
  };
  const expr0 = (): Val => {
    let v = term();
    while (peek() === '+' || peek() === '-') { const op = take()!; v = bin(op, v, term()); }
    return v;
  };
  const term = (): Val => {
    let v = unary();
    for (;;) {
      const t = peek();
      if (t === '*' || t === '/' || t === '%' || t === '//') { take(); v = bin(t, v, unary()); }
      else if (t === '(' || (t && /^[A-Za-z_\d.]/.test(t))) v = bin('*', v, unary()); // 2pi, 3(4+1)
      else return v;
    }
  };
  const unary = (): Val => {
    if (peek() === '-') { take(); return bin('-', { q: { n: 0n, d: 1n } }, unary()); }
    if (peek() === '+') { take(); return unary(); }
    return power();
  };
  const power = (): Val => {
    const base = postfix();
    if (peek() === '^' || peek() === '**') { take(); return bin('^', base, unary()); }
    return base;
  };
  const postfix = (): Val => {
    let v = primary();
    while (peek() === '!') {
      take();
      if (!isInt(v) || v.q.n < 0n || v.q.n > 5000n) throw new ToolError('Factorial needs a whole number from 0 to 5000.');
      let r = 1n; for (let k = 2n; k <= v.q.n; k++) r *= k;
      v = { q: { n: r, d: 1n } };
    }
    return v;
  };
  const primary = (): Val => {
    const t = take();
    if (t === undefined) throw new ToolError('The expression ended too early.');
    if (t === '(') { const v = expr0(); take(')'); return v; }
    if (/^[\d.]/.test(t)) return num2(t);
    if (/^[A-Za-z_]/.test(t)) {
      const name = t.toLowerCase();
      if (peek() === '(' && fns[name]) {
        take('(');
        const args: Val[] = [];
        if (peek() !== ')') { args.push(expr0()); while (peek() === ',') { take(); args.push(expr0()); } }
        take(')');
        if (name === 'abs' && args.length === 1 && 'q' in args[0]) return { q: mkQ(args[0].q.n < 0n ? -args[0].q.n : args[0].q.n, args[0].q.d) };
        if ((name === 'floor' || name === 'ceil' || name === 'round' || name === 'trunc') && args.length === 1 && 'q' in args[0]) {
          const { n, d } = args[0].q; const fl = n >= 0n ? n / d : -((-n + d - 1n) / d);
          const ce = fl * d === n ? fl : fl + 1n;
          const r = name === 'floor' ? fl : name === 'ceil' ? ce : name === 'trunc' ? (n >= 0n ? fl : ce) : (2n * (n - fl * d) >= d ? ce : fl);
          return { q: { n: r, d: 1n } };
        }
        return { f: fns[name](...args.map(toF)) };
      }
      if (name in consts) return { f: consts[name] };
      throw new ToolError(`Unknown name "${t}". Functions: ${Object.keys(fns).join(', ')}. Constants: ${Object.keys(consts).join(', ')}.`);
    }
    throw new ToolError(`Unexpected "${t}".`);
  };
  if (!toks.length) throw new ToolError('No expression given.');
  if (toks.length > 2000) throw new ToolError('That expression is too long.');
  const v = expr0();
  if (i < toks.length) throw new ToolError(`Unexpected "${toks[i]}" at the end.`);
  if ('f' in v) return Number.isInteger(v.f) && Math.abs(v.f) < 1e21 ? String(v.f) : String(Number(v.f.toPrecision(15)));
  if (v.q.d === 1n) return v.q.n.toString();
  const dec = Number(v.q.n) / Number(v.q.d);
  // A decimal that ends (1/8 = 0.125) is written exactly; one that repeats is the fraction and about its value.
  let d = v.q.d; while (d % 2n === 0n) d /= 2n; while (d % 5n === 0n) d /= 5n;
  if (d === 1n) { const digits = Math.max(v.q.d.toString(2).length, v.q.d.toString(5).length); const s = (v.q.n * 10n ** BigInt(digits) / v.q.d).toString().replace('-', '').padStart(digits + 1, '0'); const out = `${v.q.n < 0n ? '-' : ''}${s.slice(0, -digits)}.${s.slice(-digits)}`.replace(/\.?0+$/, ''); return out; }
  return `${v.q.n}/${v.q.d} (about ${Number(dec.toPrecision(15))})`;
}

export const CALC: AgentTool = {
  name: 'calc', permission: 'calc',
  description: 'Work out arithmetic exactly instead of guessing: + - * / // % ^ !, brackets, sqrt, sin, log, ln, min, max, pi, e ... Whole numbers of any size and fractions stay exact.',
  parameters: obj({ expression: { type: 'string', description: 'e.g. "2^100", "1/3 + 1/6", "sqrt(2) * 10", "17! / 15!"' } }, ['expression']),
  async run(a, ctx) {
    const e = str(a.expression).trim();
    return guarded(ctx, { tool: 'calc', target: e.slice(0, 200) }, () => `${e} = ${calculate(e)}`);
  },
};

export const NOW: AgentTool = {
  name: 'now', permission: 'time',
  description: 'The current date and time, in this computer\'s time zone or one you name (like Europe/Paris).',
  parameters: obj({ time_zone: { type: 'string', description: 'IANA time zone; this computer\'s when left out' } }),
  async run(a, ctx) {
    const tz = str(a.time_zone).trim() || undefined;
    return guarded(ctx, { tool: 'time', target: tz ?? 'local' }, () => {
      const d = new Date();
      let local: string;
      try { local = new Intl.DateTimeFormat('en-GB', { timeZone: tz, dateStyle: 'full', timeStyle: 'long' }).format(d); }
      catch { throw new ToolError(`"${tz}" is not a time zone name (try Europe/London or America/New_York).`); }
      const zone = tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
      return `${local} (${zone})\nISO: ${d.toISOString()}\nUnix seconds: ${Math.floor(d.getTime() / 1000)}`;
    });
  },
};

export const THINK: AgentTool = {
  name: 'think', permission: 'think',
  description: 'Write down your reasoning, a plan or what you noticed, without doing anything. Use it before a hard step or after a surprising result.',
  parameters: obj({ thought: { type: 'string', description: 'Your thinking' } }, ['thought']),
  async run(a, ctx) { return guarded(ctx, { tool: 'think' }, () => `Noted (${str(a.thought).length} characters). Go on.`); },
};

export const WAIT: AgentTool = {
  name: 'wait', permission: 'think',
  description: 'Wait some seconds (at most 300) before the next step, e.g. for a server to start or a background job to get further.',
  parameters: obj({ seconds: { type: 'number', description: 'How long' } }, ['seconds']),
  async run(a, ctx) {
    const s = Math.min(300, Math.max(0, num(a.seconds, 1)));
    return guarded(ctx, { tool: 'think', target: `wait ${s}` }, async () => { await sleep(s * 1000); return `Waited ${s} s.`; });
  },
};

export const ASK_USER: AgentTool = {
  name: 'ask_user', permission: 'think',
  description: 'Stop and ask the person one question when you cannot go on without their answer (a choice only they can make). Give choices when you can. The job ends with your question; their reply comes as the next message.',
  parameters: obj({ question: { type: 'string', description: 'The question' }, options: { type: 'array', description: 'Choices to offer (2 to 6)', items: { type: 'string' } } }, ['question']),
  async run(a, ctx) {
    const question = str(a.question).trim().slice(0, 1000);
    if (!question) return '[not done] No question given.';
    const options = (Array.isArray(a.options) ? a.options : []).map(o => str(o).trim().slice(0, 200)).filter(Boolean).slice(0, 6);
    return guarded(ctx, { tool: 'think', target: 'ask_user' }, async () => {
      if (ctx.askUser) {
        const answer = await ctx.askUser(question, options);
        if (answer !== null) return `The person answered: ${answer}`;
      }
      ctx.asked = { question, options };
      return 'Your question is shown to the person. Stop here: do not call more tools; the job ends now.';
    });
  },
};

export const TOOL_SEARCH: AgentTool = {
  name: 'tool_search', permission: 'think',
  description: 'Load the full description of tools that are only listed by name, so you can call them. Give their names (comma-separated) or say what you need.',
  parameters: obj({ query: { type: 'string', description: 'Tool names, or what you want to do' } }, ['query']),
  async run(a, ctx) {
    if (!ctx.loadTools) return '[not done] Every tool is already written out.';
    return guarded(ctx, { tool: 'think', target: 'tool_search' }, () => ctx.loadTools!(str(a.query)));
  },
};

/** The extra tools (NEUROCLAW_MAX_TOOLS, or NEUROCLAW_HARNESS_MAX). tool_search joins by itself when tool search is on. */
export const MAX_TOOLS: AgentTool[] = [MULTI_EDIT, APPLY_PATCH, NOTEBOOK_EDIT, GIT, HTTP_REQUEST, DOWNLOAD_FILE, CALC, NOW, THINK, WAIT, ASK_USER];
export const maxTools = (env: NodeJS.ProcessEnv = process.env): AgentTool[] => (maxToolsOn(env) ? MAX_TOOLS : []);

/** The question ask_user left, as the job's reply. */
export const askedText = (asked: NonNullable<ToolContext['asked']>): string =>
  asked.options.length ? `${asked.question}\n\n${asked.options.map((o, i) => `${i + 1}. ${o}`).join('\n')}` : asked.question;
