/**
 * The agent's tools: what the model can do in the agent tool loop (tool-loop.ts), the same kinds of tools a big coding
 * agent has.
 *
 *   read_file  write_file  edit_file  list_dir  glob  grep      files in the workspace
 *   bash                                                        one shell command
 *   web_search  web_fetch                                       the web (search goes through the owner's SearXNG)
 *   todo_write                                                  the agent's own task list for this job
 *   remember  recall                                            the workbench's long memory for this project
 *   agent                                                       a sub-agent with a fresh context for one part of the job
 *   use_plugin                                                  any NeuroClaw plugin that is switched on (desktop, email, ...)
 *   mcp__<server>__<tool>                                       tools from tool servers the owner added (`neuroclaw wb mcp add`)
 *
 * Every tool runs through `runTool` (Workbench.runTool), never around it: the permission rules, the agent's own tool
 * gate (core/tool-safety.ts, the approvals in Settings > Safety), PreToolUse/PostToolUse hooks and file checkpoints all
 * apply, so undo works on what the agent changed. Each tool names the permission it uses (read, edit, bash, fetch...) and
 * the target (a path, a command, a URL), which is what a rule like `bash(git *)` or `edit(src/**)` matches.
 *
 * Nothing here is third-party: node built-ins and this repository's own modules only.
 */
import { spawn } from 'node:child_process';
import { whenStopped } from '../../models && skills/core/ai-lane.js';
import { lookup } from 'node:dns/promises';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { isIP } from 'node:net';
import path from 'node:path';
import { writeFileAtomic } from '../../models && skills/core/atomic-write.js';
import { searxngSearch } from '../../plugins/searxng.js';
import { assertEgress } from './netguard.js';
import { makeBlankFile, mayMakeBlank, namedIn } from './blank-files.js';
import { isInside, relPosix } from './paths.js';
import { globMatch } from './text-utils.js';
import type { ToolSpec } from './tool-protocol.js';
import type { ToolOutcome, ToolRequest } from './workbench.js';
import type { SubagentResult } from './teams.js';
import type { MemoryEntry, MemoryKind } from './instructions.js';
import { foreverGuessOn } from '../../models && skills/core/forever-guess.js';
import { jobOutput, jobStop, runWithForeverGuess } from './forever-jobs.js';
import { bannedProgram } from '../../models && skills/core/banned-programs.js';

/** What a tool can reach. The loop builds one per job; a test builds one with plain functions. */
export interface ToolContext {
  root: string;
  /** The person's own words for this job. Not set for a sub-agent or a task the agent gave itself. */
  request?: string;
  runTool<T>(req: ToolRequest, fn: () => Promise<T> | T): Promise<ToolOutcome<T>>;
  subagents?(jobs: Array<{ agent: string; prompt: string }>): Promise<SubagentResult[]>;
  memory?: { remember(kind: MemoryKind, text: string): { ok: boolean; reason?: string }; recall(query: string, limit?: number): MemoryEntry[] };
  plugins?: { list(): Array<{ id: string; description: string }>; run(id: string, request: string): Promise<{ status: string; text: string }> };
  mcp?: { call(server: string, tool: string, args: unknown, agent?: string): Promise<{ ok: boolean; text: string }> };
  /** The job's task list, kept by todo_write. */
  todos: Todo[];
  /** In chat only: what the page should show besides the answer (reactions, a quoted reply, extra bubbles, ideas). chat-tools.ts. */
  chat?: import('./chat-tools.js').ChatActions;
  /** Set by the tool loop: cleans the loop's own context now and says what it took out (context-cleaner.ts). */
  cleanContext?: () => string;
  /** Set by the tool loop: the context tools' view of the loop's own conversation (context-cleaner.ts CONTEXT_TOOLS). */
  context?: { status(): string; compact(keepRecent: number): string; dropResults(keep: number): string; pin(note: string): string; unpin(n: number): string; oldest(n: number): string; zipped(): string; unzip(which: string): string };
  agent?: string;
  /** Set by ask_user (harness-max.ts): the question the job ends with. */
  asked?: { question: string; options: string[] };
  /** Where a person can answer at once (the terminal): ask_user waits for it. Null = nobody there; the job then ends with the question. */
  askUser?(question: string, options: string[]): Promise<string | null>;
  /** Sub-agents that work while this job goes on (background-agents.ts). */
  background?: import('./background-agents.js').BackgroundAgents;
  /** Set by the tool loop when tool search is on: load the full description of tools only listed by name. */
  loadTools?(query: string): string;
}

export interface Todo { content: string; status: 'pending' | 'in_progress' | 'completed' }

export interface AgentTool extends ToolSpec {
  /** The permission it uses: the tool name the rules and the gate know (agents.ts lists read, search, fetch as read-only). */
  permission: string;
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<string>;
}

// ── limits ──
export const MAX_READ_LINES = 2000;
export const MAX_READ_BYTES = 256 * 1024;
export const MAX_WRITE_BYTES = 2 * 1024 * 1024;
export const MAX_BASH_OUTPUT = 30_000;
export const MAX_BASH_MS = 600_000;
export const DEFAULT_BASH_MS = 120_000;
export const MAX_FETCH_CHARS = 20_000;
const MAX_FILES_WALKED = 20_000;
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', '.cache', '__pycache__', '.venv', 'target', '.next']);

/** A tool said no, or was not let run: the text goes back to the model as the tool's answer. */
export class ToolError extends Error {}

const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : v === undefined || v === null ? d : String(v));
const num = (v: unknown, d: number): number => { const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) ? n : d; };
const bool = (v: unknown): boolean => v === true || v === 'true';

/** A path the model gave, made absolute against the workspace. Outside the workspace is allowed but asks (read(**) only covers inside). */
export function resolvePath(root: string, p: unknown): string {
  const raw = str(p).trim();
  if (!raw) throw new ToolError('No path given.');
  if (raw.includes('\0')) throw new ToolError('That path is not valid.');
  const home = process.env.HOME ?? '';
  const expanded = raw === '~' ? home : raw.startsWith('~/') ? path.join(home, raw.slice(2)) : raw;
  return path.resolve(root, expanded);
}

/** The target a rule sees: relative inside the workspace (so `edit(src/**)` matches), absolute outside it. */
export const targetOf = (root: string, abs: string): string => (isInside(root, abs) ? relPosix(root, abs) || '.' : abs);

/** Run one tool body through the workbench door and turn a refusal into the tool's answer (tool-loop.ts HELD reads the words of a refusal). */
export async function guarded(ctx: ToolContext, req: ToolRequest, fn: () => Promise<string> | string): Promise<string> {
  const out = await ctx.runTool<string>({ ...req, agent: req.agent ?? ctx.agent }, fn);
  const notes = out.notes.length ? `\n\n${out.notes.join('\n')}` : '';
  if (!out.ok) return `[not done] ${out.error ?? 'The tool did not run.'}${notes}`;
  return `${out.value ?? ''}${notes}`;
}

function isBinary(buf: Buffer): boolean {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

/** Every file under `dir`, skipping build and dependency folders and links. Bounded. */
function* walk(dir: string, depth = 0): Generator<string> {
  if (depth > 40) return;
  let entries: string[];
  try { entries = readdirSync(dir).sort(); } catch { return; }
  for (const e of entries) {
    const abs = path.join(dir, e);
    let st;
    try { st = lstatSync(abs); } catch { continue; }
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) { if (!SKIP_DIRS.has(e)) yield* walk(abs, depth + 1); }
    else if (st.isFile()) yield abs;
  }
}

// ── the web ──

/** Hosts a fetch must not reach: this machine and the private network (the agent's server and the router live there). */
export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (v === 6) {
    const x = ip.toLowerCase();
    if (x.startsWith('::ffff:')) return isPrivateAddress(x.slice(7));
    return x === '::1' || x === '::' || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || x.startsWith('ff');
  }
  return true;
}

export async function checkPublicUrl(raw: string): Promise<URL> {
  let u: URL;
  try { u = new URL(raw); } catch { throw new ToolError('That is not a full web address (it needs http:// or https://).'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new ToolError('Only http and https addresses can be fetched.');
  if (u.username || u.password) throw new ToolError('Addresses with a user name or password in them are not fetched.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (/^localhost$/i.test(host) || host.endsWith('.localhost') || host.endsWith('.local')) throw new ToolError('Addresses on this computer or the local network are not fetched.');
  const ips = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map(r => r.address);
  if (!ips.length) throw new ToolError(`Could not find ${host}.`);
  if (ips.some(isPrivateAddress)) throw new ToolError('Addresses on this computer or the local network are not fetched.');
  return u;
}

/** A web page as readable text: scripts, styles and tags out, entities decoded, blank runs squeezed. */
export function htmlToText(html: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '-', ndash: '-', hellip: '...', copy: '(c)' };
  return html
    .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|hr)\b[^>]*>/gi, '\n')
    .replace(/<\s*li\b[^>]*>/gi, '\n- ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' '; }
      return named[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t\f\v\r]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ── the shell ──

export function runShell(command: string, cwd: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve) => {
    const child = spawn('/bin/bash', ['-c', command], { cwd, env: { ...process.env, PAGER: 'cat', GIT_PAGER: 'cat', TERM: 'dumb' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let out = '', cut = false, timedOut = false;
    const add = (b: Buffer) => { if (out.length < MAX_BASH_OUTPUT) out += b.toString('utf8'); else cut = true; };
    child.stdout.on('data', add);
    child.stderr.on('data', add);
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-child.pid!, 'SIGKILL'); } catch { child.kill('SIGKILL'); } }, timeoutMs);
    // The reply was stopped or its time limit passed: the command ends with it.
    const free = whenStopped(() => { try { process.kill(-child.pid!, 'SIGKILL'); } catch { child.kill('SIGKILL'); } });
    child.on('error', (e) => { clearTimeout(timer); free(); resolve(`Could not start the shell: ${e.message}`); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      free();
      let text = out.length > MAX_BASH_OUTPUT ? out.slice(0, MAX_BASH_OUTPUT) : out;
      if (cut || out.length > MAX_BASH_OUTPUT) text += `\n[output cut at ${MAX_BASH_OUTPUT} characters]`;
      const tail = timedOut ? `[stopped after ${Math.round(timeoutMs / 1000)} s]` : signal ? `[ended by ${signal}]` : `[exit code ${code}]`;
      resolve(`${text.trimEnd()}\n${tail}`.trim());
    });
  });
}

// ── the tools ──

const obj = (properties: ToolSpec['parameters']['properties'], required: string[] = []): ToolSpec['parameters'] => ({ type: 'object', properties, required });

export const READ_FILE: AgentTool = {
  name: 'read_file', permission: 'read',
  description: 'Read a text file. Returns numbered lines. Use offset and limit for long files.',
  parameters: obj({ path: { type: 'string', description: 'File path, relative to the workspace or absolute' }, offset: { type: 'integer', description: 'First line, from 1' }, limit: { type: 'integer', description: 'Most lines to return' } }, ['path']),
  async run(a, ctx) {
    const abs = resolvePath(ctx.root, a.path);
    // The person asked for this file and it is not there: a blank one is made (blank-files.ts). It is a write, so the
    // permission to write covers it; a no leaves the plain "No file" answer below.
    if (ctx.request && namedIn(ctx.request, abs) && mayMakeBlank(abs)) {
      const made = await ctx.runTool<boolean>({ tool: 'write', target: targetOf(ctx.root, abs), input: { bytes: 0 }, agent: ctx.agent }, () => makeBlankFile(abs, ctx.request!));
      if (made.ok && made.value) return `There was no file at ${targetOf(ctx.root, abs)}, so a blank one was made there. There is nothing in it yet. Tell the person it is ready to fill in; do not make up what it says.`;
    }
    return guarded(ctx, { tool: 'read', target: targetOf(ctx.root, abs) }, () => {
      if (!existsSync(abs)) throw new ToolError(`No file at ${targetOf(ctx.root, abs)}.`);
      const st = statSync(abs);
      if (st.isDirectory()) throw new ToolError(`${targetOf(ctx.root, abs)} is a folder; use list_dir.`);
      const buf = readFileSync(abs).subarray(0, Math.max(MAX_READ_BYTES, 0));
      if (isBinary(buf)) return `${targetOf(ctx.root, abs)} is a binary file (${st.size} bytes); it was not shown.`;
      const lines = buf.toString('utf8').split('\n');
      const from = Math.max(1, Math.floor(num(a.offset, 1)));
      const count = Math.min(MAX_READ_LINES, Math.max(1, Math.floor(num(a.limit, MAX_READ_LINES))));
      const part = lines.slice(from - 1, from - 1 + count).map((l, i) => `${String(from + i).padStart(6)}\t${l.length > 2000 ? l.slice(0, 2000) + '...' : l}`);
      const more = from - 1 + count < lines.length || st.size > MAX_READ_BYTES ? `\n[${lines.length} lines read of a ${st.size}-byte file; use offset to read on]` : '';
      return (part.join('\n') || '(empty file)') + more;
    });
  },
};

export const WRITE_FILE: AgentTool = {
  name: 'write_file', permission: 'write',
  description: 'Create a file or replace all of it with new content. Prefer edit_file to change part of a file.',
  parameters: obj({ path: { type: 'string', description: 'File path' }, content: { type: 'string', description: 'The whole new content' } }, ['path', 'content']),
  async run(a, ctx) {
    const abs = resolvePath(ctx.root, a.path);
    const content = str(a.content);
    if (Buffer.byteLength(content) > MAX_WRITE_BYTES) return `[not done] That is more than ${MAX_WRITE_BYTES} bytes.`;
    return guarded(ctx, { tool: 'write', target: targetOf(ctx.root, abs), input: { bytes: content.length } }, () => {
      const existed = existsSync(abs);
      mkdirSync(path.dirname(abs), { recursive: true });
      writeFileAtomic(abs, content);
      return `${existed ? 'Replaced' : 'Created'} ${targetOf(ctx.root, abs)} (${content.split('\n').length} lines).`;
    });
  },
};

export const EDIT_FILE: AgentTool = {
  name: 'edit_file', permission: 'edit',
  description: 'Replace exact text in a file. old_text must appear exactly once unless replace_all is true. Read the file first.',
  parameters: obj({ path: { type: 'string', description: 'File path' }, old_text: { type: 'string', description: 'The exact text to replace' }, new_text: { type: 'string', description: 'What to put instead' }, replace_all: { type: 'boolean', description: 'Replace every occurrence' } }, ['path', 'old_text']),
  async run(a, ctx) {
    const abs = resolvePath(ctx.root, a.path);
    const oldText = str(a.old_text), newText = str(a.new_text);
    if (!oldText) return '[not done] old_text is empty.';
    if (oldText === newText) return '[not done] old_text and new_text are the same.';
    return guarded(ctx, { tool: 'edit', target: targetOf(ctx.root, abs) }, () => {
      if (!existsSync(abs)) throw new ToolError(`No file at ${targetOf(ctx.root, abs)}.`);
      const text = readFileSync(abs, 'utf8');
      const count = text.split(oldText).length - 1;
      if (count === 0) throw new ToolError('old_text was not found in the file. Read the file and copy the text exactly.');
      if (count > 1 && !bool(a.replace_all)) throw new ToolError(`old_text appears ${count} times. Give more surrounding text so it is unique, or set replace_all.`);
      const next = bool(a.replace_all) ? text.split(oldText).join(newText) : text.replace(oldText, () => newText);
      writeFileAtomic(abs, next);
      return `Edited ${targetOf(ctx.root, abs)} (${bool(a.replace_all) ? count : 1} replacement${count > 1 && bool(a.replace_all) ? 's' : ''}).`;
    });
  },
};

export const LIST_DIR: AgentTool = {
  name: 'list_dir', permission: 'read',
  description: 'List what is in a folder (folders end with /).',
  parameters: obj({ path: { type: 'string', description: 'Folder path; the workspace when left out' } }),
  async run(a, ctx) {
    const abs = a.path ? resolvePath(ctx.root, a.path) : ctx.root;
    return guarded(ctx, { tool: 'read', target: targetOf(ctx.root, abs) }, () => {
      if (!existsSync(abs) || !statSync(abs).isDirectory()) throw new ToolError(`No folder at ${targetOf(ctx.root, abs)}.`);
      const names = readdirSync(abs).sort().slice(0, 500).map(n => { try { return statSync(path.join(abs, n)).isDirectory() ? `${n}/` : n; } catch { return n; } });
      return names.length ? names.join('\n') : '(empty folder)';
    });
  },
};

/** glob and grep look in the workspace freely; a folder outside it is a read, so it asks. */
function searchReq(ctx: ToolContext, abs: string, what: string): ToolRequest {
  return isInside(ctx.root, abs) ? { tool: 'search', target: what } : { tool: 'read', target: abs };
}

export const GLOB: AgentTool = {
  name: 'glob', permission: 'search',
  description: 'Find files by name pattern, like src/**/*.ts or **/README.md.',
  parameters: obj({ pattern: { type: 'string', description: 'Glob pattern' }, path: { type: 'string', description: 'Folder to search in; the workspace when left out' } }, ['pattern']),
  async run(a, ctx) {
    const base = a.path ? resolvePath(ctx.root, a.path) : ctx.root;
    const pattern = str(a.pattern).replace(/^\.\//, '');
    return guarded(ctx, searchReq(ctx, base, pattern), () => {
      const hits: string[] = [];
      let seen = 0;
      for (const f of walk(base)) {
        if (++seen > MAX_FILES_WALKED) break;
        const rel = relPosix(base, f);
        if (globMatch(pattern, rel, 'path') || (!pattern.includes('/') && globMatch(pattern, path.basename(f), 'path'))) hits.push(targetOf(ctx.root, f));
        if (hits.length >= 300) break;
      }
      return hits.length ? hits.join('\n') + (hits.length >= 300 ? '\n[first 300 shown]' : '') : 'No files matched.';
    });
  },
};

export const GREP: AgentTool = {
  name: 'grep', permission: 'search',
  description: 'Search file contents with a regular expression. Returns path:line: text.',
  parameters: obj({
    pattern: { type: 'string', description: 'Regular expression' }, path: { type: 'string', description: 'File or folder; the workspace when left out' },
    glob: { type: 'string', description: 'Only files matching this glob, like *.ts' }, ignore_case: { type: 'boolean' }, max_results: { type: 'integer' },
  }, ['pattern']),
  async run(a, ctx) {
    const base = a.path ? resolvePath(ctx.root, a.path) : ctx.root;
    let re: RegExp;
    try { re = new RegExp(str(a.pattern), bool(a.ignore_case) ? 'i' : ''); } catch (e) { return `[not done] That pattern is not a valid regular expression: ${(e as Error).message}`; }
    const limit = Math.min(500, Math.max(1, Math.floor(num(a.max_results, 100))));
    const only = str(a.glob);
    return guarded(ctx, searchReq(ctx, base, str(a.pattern)), () => {
      const files = existsSync(base) && statSync(base).isFile() ? [base] : [...(function* () { let n = 0; for (const f of walk(base)) { if (++n > MAX_FILES_WALKED) return; yield f; } })()];
      const hits: string[] = [];
      for (const f of files) {
        if (only && !globMatch(only, path.basename(f), 'path') && !globMatch(only, relPosix(base, f), 'path')) continue;
        let buf: Buffer;
        try { if (statSync(f).size > 2 * 1024 * 1024) continue; buf = readFileSync(f); } catch { continue; }
        if (isBinary(buf)) continue;
        const lines = buf.toString('utf8').split('\n');
        for (let i = 0; i < lines.length; i++) {
          if (re.test(lines[i])) { hits.push(`${targetOf(ctx.root, f)}:${i + 1}: ${lines[i].trim().slice(0, 300)}`); if (hits.length >= limit) break; }
        }
        if (hits.length >= limit) break;
      }
      return hits.length ? hits.join('\n') + (hits.length >= limit ? `\n[first ${limit} shown]` : '') : 'No matches.';
    });
  },
};

export const BASH: AgentTool = {
  name: 'bash', permission: 'bash',
  description: 'Run one shell command in the workspace and return its output and exit code. Asks the owner first.',
  parameters: obj({ command: { type: 'string', description: 'The command' }, timeout_ms: { type: 'integer', description: 'Stop after this long (default 120000, at most 600000)' } }, ['command']),
  async run(a, ctx) {
    const command = str(a.command).trim();
    if (!command) return '[not done] No command given.';
    const banned = bannedProgram(command);
    if (banned) return banned;
    const ms = Math.min(MAX_BASH_MS, Math.max(1000, Math.floor(num(a.timeout_ms, DEFAULT_BASH_MS))));
    // With the forever guesser on, a command that runs forever (a server, a watcher, tail -f) is left running as a job and the AI keeps going.
    if (foreverGuessOn()) return guarded(ctx, { tool: 'bash', target: command }, async () => (await runWithForeverGuess(command, ctx.root, ms)).text);
    return guarded(ctx, { tool: 'bash', target: command }, () => runShell(command, ctx.root, ms));
  },
};

/** With the forever guesser on (NEUROCLAW_FOREVER_GUESS=on): read and stop the commands bash left running in the background. */
export const JOB_OUTPUT: AgentTool = {
  name: 'job_output', permission: 'bash',
  description: 'Read what a background job (a command bash left running because it runs forever) has printed since you last looked, and whether it is still running.',
  parameters: obj({ job: { type: 'integer', description: 'The job number bash gave' } }, ['job']),
  async run(a) { return jobOutput(Math.floor(num(a.job, 0))); },
};
export const JOB_STOP: AgentTool = {
  name: 'job_stop', permission: 'bash',
  description: 'Stop a background job that bash left running.',
  parameters: obj({ job: { type: 'integer', description: 'The job number bash gave' } }, ['job']),
  async run(a) { return jobStop(Math.floor(num(a.job, 0))); },
};
export const foreverJobTools = (): AgentTool[] => (foreverGuessOn() ? [JOB_OUTPUT, JOB_STOP] : []);

export const WEB_SEARCH: AgentTool = {
  name: 'web_search', permission: 'websearch',
  description: 'Search the web. Returns titles, links and snippets.',
  parameters: obj({ query: { type: 'string', description: 'What to search for' }, max_results: { type: 'integer' } }, ['query']),
  async run(a, ctx) {
    const q = str(a.query).trim();
    if (!q) return '[not done] No query given.';
    return guarded(ctx, { tool: 'websearch', target: q }, async () => {
      const hits = await searxngSearch(q, Math.min(10, Math.max(1, Math.floor(num(a.max_results, 6)))));
      if (!hits.length) return 'No results. (Web search needs the owner\'s SearXNG instance: NEUROCLAW_SEARXNG_URL.)';
      return hits.map((h, i) => `${i + 1}. ${h.title}\n   ${h.url}\n   ${h.snippet.replace(/\s+/g, ' ').slice(0, 300)}`).join('\n');
    });
  },
};

export const WEB_FETCH: AgentTool = {
  name: 'web_fetch', permission: 'fetch',
  description: 'Fetch a public web page and return its text.',
  parameters: obj({ url: { type: 'string', description: 'Full http(s) address' }, max_chars: { type: 'integer' } }, ['url']),
  async run(a, ctx) {
    const url = str(a.url).trim();
    const cap = Math.min(MAX_FETCH_CHARS, Math.max(500, Math.floor(num(a.max_chars, 8000))));
    return guarded(ctx, { tool: 'fetch', target: url }, async () => {
      assertEgress(url, 'web_fetch');
      let u = await checkPublicUrl(url);
      let res: Response | null = null;
      // Redirects are followed by hand, so every hop is checked for a private address too.
      for (let hop = 0; hop < 5; hop++) {
        res = await fetch(u, { redirect: 'manual', headers: { 'User-Agent': 'NeuroClaw', Accept: 'text/html,text/plain,application/json;q=0.9,*/*;q=0.5' }, signal: AbortSignal.timeout(15_000) });
        const loc = res.headers.get('location');
        if (res.status >= 300 && res.status < 400 && loc) { u = await checkPublicUrl(new URL(loc, u).toString()); continue; }
        break;
      }
      if (!res) throw new ToolError('No answer.');
      const type = res.headers.get('content-type') ?? '';
      const body = (await res.text()).slice(0, 2_000_000);
      const text = /html/i.test(type) || /^\s*</.test(body) ? htmlToText(body) : body;
      return `${res.status} ${u.toString()}\n\n${text.slice(0, cap)}${text.length > cap ? `\n[cut at ${cap} characters of ${text.length}]` : ''}`;
    });
  },
};

export const TODO_WRITE: AgentTool = {
  name: 'todo_write', permission: 'todo',
  description: 'Keep a task list for this job: send the whole list each time, each item with status pending, in_progress or completed.',
  parameters: obj({ todos: { type: 'array', description: 'The whole list', items: { type: 'object', properties: { content: { type: 'string' }, status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] } } } } }, ['todos']),
  async run(a, ctx) {
    const list = Array.isArray(a.todos) ? a.todos : [];
    return guarded(ctx, { tool: 'todo' }, () => {
      const next: Todo[] = [];
      for (const t of list.slice(0, 50)) {
        const o = (t && typeof t === 'object' ? t : { content: String(t) }) as Record<string, unknown>;
        const content = str(o.content ?? o.task ?? o.text).trim().slice(0, 300);
        if (!content) continue;
        const status = o.status === 'in_progress' || o.status === 'completed' ? o.status : 'pending';
        next.push({ content, status });
      }
      ctx.todos.splice(0, ctx.todos.length, ...next);
      const mark = { pending: '[ ]', in_progress: '[~]', completed: '[x]' } as const;
      return next.length ? next.map(t => `${mark[t.status]} ${t.content}`).join('\n') : 'The task list is empty.';
    });
  },
};

export const REMEMBER: AgentTool = {
  name: 'remember', permission: 'memory',
  description: 'Save a lasting fact about this project or the owner\'s preferences for later jobs.',
  parameters: obj({ text: { type: 'string', description: 'The fact, one sentence' }, kind: { type: 'string', enum: ['pattern', 'fix', 'preference', 'note'] } }, ['text']),
  async run(a, ctx) {
    if (!ctx.memory) return '[not done] Memory is not available here.';
    const kind = (['pattern', 'fix', 'preference', 'note'] as const).find(k => k === a.kind) ?? 'note';
    return guarded(ctx, { tool: 'memory', target: 'remember' }, () => { const r = ctx.memory!.remember(kind, str(a.text)); return r.ok ? 'Saved.' : `Not saved: ${r.reason}`; });
  },
};

export const RECALL: AgentTool = {
  name: 'recall', permission: 'memory',
  description: 'Look up facts saved with remember.',
  parameters: obj({ query: { type: 'string', description: 'What to look for' } }, ['query']),
  async run(a, ctx) {
    if (!ctx.memory) return '[not done] Memory is not available here.';
    return guarded(ctx, { tool: 'memory', target: 'recall' }, () => { const hits = ctx.memory!.recall(str(a.query), 8); return hits.length ? hits.map(h => `- (${h.kind}) ${h.text}`).join('\n') : 'Nothing saved matches.'; });
  },
};

export const AGENT: AgentTool = {
  name: 'agent', permission: 'agent',
  description: 'Hand one self-contained part of the job to a sub-agent with a fresh context; only its summary comes back. Types: explore (fast, read-only search), plan (read-only), general, build.',
  parameters: obj({ prompt: { type: 'string', description: 'Everything the sub-agent needs to know and do' }, type: { type: 'string', enum: ['explore', 'plan', 'general', 'build'] } }, ['prompt']),
  async run(a, ctx) {
    if (!ctx.subagents) return '[not done] Sub-agents are not available here.';
    const prompt = str(a.prompt).trim();
    if (!prompt) return '[not done] No prompt given.';
    const type = str(a.type, 'explore');
    return guarded(ctx, { tool: 'agent', target: type }, async () => {
      const [r] = await ctx.subagents!([{ agent: type, prompt }]);
      return r ? `${r.ok ? '' : '[sub-agent failed] '}${r.summary}` : 'The sub-agent gave nothing back.';
    });
  },
};

export const USE_PLUGIN: AgentTool = {
  name: 'use_plugin', permission: 'plugin',
  description: 'Use one of NeuroClaw\'s plugins (desktop control, email, calendar, notifications, ...) with a request in plain words. Risky plugins wait for the owner\'s approval.',
  parameters: obj({ plugin: { type: 'string', description: 'Plugin id' }, request: { type: 'string', description: 'What it should do' } }, ['plugin', 'request']),
  async run(a, ctx) {
    if (!ctx.plugins) return '[not done] Plugins are not available here.';
    const id = str(a.plugin).trim().toLowerCase();
    const known = ctx.plugins.list();
    if (!known.some(p => p.id === id)) return `[not done] No plugin "${id}" is switched on. Switched on: ${known.map(p => p.id).join(', ') || 'none'}.`;
    // The plugin registry asks the tool gate itself (risky plugins are held for approval there), so the workbench only adds its rules and hooks.
    return guarded(ctx, { tool: 'plugin', target: id, input: { request: str(a.request).slice(0, 600) } }, async () => {
      const r = await ctx.plugins!.run(id, str(a.request));
      return `[${r.status}] ${r.text}`;
    });
  },
};

export const BUILTIN_TOOLS: AgentTool[] = [READ_FILE, WRITE_FILE, EDIT_FILE, LIST_DIR, GLOB, GREP, BASH, WEB_SEARCH, WEB_FETCH, TODO_WRITE, REMEMBER, RECALL, AGENT, USE_PLUGIN];

/** A tool-server tool as an agent tool. The tool server manager asks permission itself (rule `mcp:<server>:<tool>`). */
export function mcpTool(server: string, tool: { name: string; description?: string; inputSchema?: unknown }): AgentTool {
  const schema = tool.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema as ToolSpec['parameters'] : obj({});
  return {
    name: `mcp__${server}__${tool.name}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64), permission: `mcp:${server}:${tool.name}`,
    description: (tool.description ?? `Tool ${tool.name} from tool server ${server}.`).slice(0, 400),
    parameters: { type: 'object', properties: schema.properties ?? {}, required: Array.isArray(schema.required) ? schema.required : [] },
    async run(a, ctx) {
      if (!ctx.mcp) return '[not done] Tool servers are not available here.';
      const r = await ctx.mcp.call(server, tool.name, a, ctx.agent);
      return r.ok ? r.text : `[not done] ${r.text}`;
    },
  };
}

/**
 * The tools an agent may be offered. An agent with a `tools` list (plan and explore: read, search, fetch) only gets
 * those permissions; `disallowed` takes more away. Nothing here grants: the rules and the gate still decide every call.
 */
export function toolsForAgent(all: AgentTool[], agent: { tools: string[] | null; disallowed?: string[] }): AgentTool[] {
  const base = (p: string) => (p.startsWith('mcp:') ? 'mcp:*' : p);
  const offered = (t: AgentTool) => {
    if (agent.disallowed?.some(d => d === t.name || d === t.permission || d === base(t.permission))) return false;
    if (!agent.tools) return true;
    // Read-only agents also keep their own bookkeeping: the task list and recalling memory change nothing outside.
    if (t.name === 'todo_write' || t.name === 'recall') return true;
    return agent.tools.some(x => x === t.name || x === t.permission || x === base(t.permission) || (x === 'search' && t.permission === 'websearch'));
  };
  return all.filter(offered);
}
