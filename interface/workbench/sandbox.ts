/**
 * The sandbox: where the AI runs a command, a tool it made or a plugin it wrote without it being able to touch
 * anything else (Zach, Dec 19: "I want sandbox").
 *
 * A run gets a fresh, empty work folder and nothing more:
 *   - the whole computer is read-only, and the places that hold people's things (/home, /root, /mnt, /media, /run)
 *     are swapped for empty folders, so the AI's own data, the person's files, keys and the password keeper are not
 *     there at all. Only the work folder can be written.
 *   - no network: the run has its own network with nothing in it (not even the computer's own servers).
 *   - its own process list (it cannot see or signal anything else), a time limit (the whole run is killed when it
 *     ends), a CPU, memory, file size and open-file limit, and a capped output.
 *   - a plain environment: no tokens, keys or settings from NeuroClaw's own environment reach it.
 *
 * How, on Linux (std-only: this file uses Node built-ins and programs the system already has):
 *   bwrap        bubblewrap, the sandbox Flatpak uses, when it is installed;
 *   namespaces   otherwise `unshare` (util-linux, on every Linux) with a user, mount, network and process namespace,
 *                and a read-only copy of the system it changes root into (LAUNCHER below).
 * When neither works (another system, or user namespaces switched off), the sandbox says so and refuses to run,
 * instead of running the thing unprotected. NEUROCLAW_SANDBOX_WEAK=on lets it run anyway with only the clean folder,
 * environment and limits ("limits"), which is NOT isolation and is reported as such on every run.
 *
 * JavaScript (a plugin the AI wrote) runs in Node inside the sandbox, with Node's own permission model on top where
 * Node has it (--permission: no files outside the work folder, no child processes, no workers, no add-ons).
 *
 * Every run is written to <data>/sandbox/runs.jsonl (what ran, how it ended, how long), for the owner to look at.
 * Node built-ins and this repository's own modules only.
 */
import { spawn, spawnSync } from 'node:child_process';
import { whenStopped } from '../../models && skills/core/ai-lane.js';
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { dataRoot } from '../platform/app-paths.js';

export type SandboxLevel = 'bwrap' | 'namespaces' | 'limits' | 'none';

export function sandboxOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return /^(1|on|true|yes)$/i.test((env.NEUROCLAW_SANDBOX ?? '').trim());
}
const weakOk = (env: NodeJS.ProcessEnv = process.env): boolean => /^(1|on|true|yes)$/i.test((env.NEUROCLAW_SANDBOX_WEAK ?? '').trim());

/** Where the run's folders live: the work folder is mounted at this path inside the sandbox. */
export const WORK_INSIDE = '/tmp/work';

/**
 * The namespaces launcher. Runs as "root" of its own user namespace (which is the person, nothing more, outside it):
 * $1 = an empty folder to build the new root in, $2 = the work folder, $3 = how many read-only folders follow, then
 * those folders, then the command. It never runs with real root rights: unshare -r maps only the person's own id.
 */
export const LAUNCHER = String.raw`set -e
R="$1"; W="$2"; N="$3"; shift 3
P="$PATH"; PATH="/usr/sbin:/sbin:/usr/bin:/bin:$PATH"
mount --make-rprivate /
mount --rbind / "$R"
for m in $(awk '{print $5}' /proc/self/mountinfo | grep "^$R" | sort -r); do mount -o remount,bind,ro "$m" 2>/dev/null || true; done
mount -t tmpfs -o size=64m,mode=1777 tmpfs "$R/tmp"
for d in home root mnt media run srv; do if [ -d "$R/$d" ]; then mount -t tmpfs -o size=1m tmpfs "$R/$d"; fi; done
mkdir -p "$R${WORK_INSIDE}"; mount --bind "$W" "$R${WORK_INSIDE}"
i=0; while [ "$i" -lt "$N" ]; do d="$1"; shift; i=$((i+1)); mkdir -p "$R$d"; mount --bind "$d" "$R$d"; mount -o remount,bind,ro "$R$d" 2>/dev/null || true; done
mount -t proc proc "$R/proc" 2>/dev/null || true
exec chroot "$R" /usr/bin/env PATH="$P" /bin/sh -c 'cd ${WORK_INSIDE} && exec "$@"' sh "$@"`;

/** The limits, as a shell prefix (they apply to everything the run starts). */
const limitsLine = (o: { cpuSec: number; memoryMb: number; fileMb: number; noVirtLimit?: boolean }): string =>
  [`ulimit -t ${o.cpuSec}`, o.noVirtLimit ? '' : `ulimit -v ${o.memoryMb * 1024}`, `ulimit -f ${o.fileMb * 2048}`, 'ulimit -n 256', 'ulimit -c 0'].filter(Boolean).map(s => `${s} 2>/dev/null || true`).join('; ');

let detected: SandboxLevel | null = null;

/** Which way of sandboxing works on this computer (found once, by running `true` through each). */
export function sandboxLevel(env: NodeJS.ProcessEnv = process.env): SandboxLevel {
  const forced = (env.NEUROCLAW_SANDBOX_LEVEL ?? '').trim();
  if (forced === 'bwrap' || forced === 'namespaces' || forced === 'limits' || forced === 'none') return forced;
  if (detected) return detected;
  detected = 'none';
  if (process.platform === 'linux') {
    const ok = (cmd: string, args: string[]) => { try { return spawnSync(cmd, args, { stdio: 'ignore', timeout: 5000, env: { PATH: PLAIN_PATH, LANG: 'C.UTF-8' } }).status === 0; } catch { return false; } };
    const probe = mkdtempSync(path.join(runsRoot(), 'probe-'));
    try {
      if (ok('bwrap', ['--ro-bind', '/', '/', '--tmpfs', '/tmp', '--unshare-all', '--die-with-parent', '--', '/bin/true'])) detected = 'bwrap';
      else {
        mkdirSync(path.join(probe, 'root')); mkdirSync(path.join(probe, 'work'));
        if (ok('unshare', ['-rmnp', '--fork', '/bin/sh', '-c', LAUNCHER, 'sh', path.join(probe, 'root'), path.join(probe, 'work'), '0', '/bin/true'])) detected = 'namespaces';
        else detected = 'limits';
      }
    } finally { rmSync(probe, { recursive: true, force: true }); }
  }
  return detected;
}

/** Forget what was found (tests). */
export function resetSandboxLevel(): void { detected = null; nodeCache = undefined; }

/** Whether runs here are really isolated (not just limited). */
export const isolated = (level: SandboxLevel): boolean => level === 'bwrap' || level === 'namespaces';

export const runsRoot = (): string => { const d = path.join(dataRoot(), 'sandbox'); mkdirSync(d, { recursive: true }); return d; };

export interface SandboxOptions {
  /** A shell command line (run with /bin/sh -c) ... */
  command?: string;
  /** ... or a program and its arguments. */
  argv?: string[];
  /** Files to put in the work folder first: relative path -> text. */
  files?: Record<string, string>;
  /** Text given on standard input. */
  stdin?: string;
  timeoutMs?: number;
  cpuSec?: number;
  memoryMb?: number;
  /** Largest file the run may write. */
  fileMb?: number;
  /** Most output kept from each of stdout and stderr. */
  maxOutput?: number;
  /** Folders the run may read (besides the system): mounted read-only at the same place. */
  readOnly?: string[];
  /** Read back the files the run left in its work folder (text, capped). Default true. */
  collect?: boolean;
  /** What the run is for, for the runs log. */
  label?: string;
  /** Internal: Node's own heap is limited instead of the address space (V8 reserves a lot of address space). */
  node?: boolean;
  env?: NodeJS.ProcessEnv;
}

export interface SandboxResult {
  ok: boolean;
  code: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  level: SandboxLevel;
  /** Files in the work folder when it ended (text only, capped). */
  files: Record<string, string>;
  ms: number;
  /** Set when the run was refused (nothing ran). */
  refused?: string;
}

const MAX_COLLECT_FILES = 40, MAX_COLLECT_BYTES = 64 * 1024;
const PLAIN_PATH = '/usr/local/bin:/usr/bin:/bin';

function safeRel(p: string): string | null {
  const n = path.posix.normalize(String(p).replace(/\\/g, '/')).replace(/^\/+/, '');
  if (!n || n === '.' || n.startsWith('..') || n.includes('/../') || n.includes('\0')) return null;
  return n;
}

function collect(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string, rel: string) => {
    for (const name of readdirSync(d).sort()) {
      if (Object.keys(out).length >= MAX_COLLECT_FILES) return;
      const full = path.join(d, name), r = rel ? `${rel}/${name}` : name;
      // lstat, never stat: a link the run left would be followed out here, where the person's files are.
      let st; try { st = lstatSync(full); } catch { continue; }
      if (st.isDirectory()) walk(full, r);
      else if (st.isFile() && st.size <= MAX_COLLECT_BYTES) {
        const buf = readFileSync(full);
        if (!buf.includes(0)) out[r] = buf.toString('utf8');
      }
    }
  };
  try { walk(dir, ''); } catch { /* a folder the run made unreadable is left out */ }
  return out;
}

function logRun(r: SandboxResult, label: string, what: string): void {
  try {
    appendFileSync(path.join(runsRoot(), 'runs.jsonl'), JSON.stringify({ at: new Date().toISOString(), label, what: what.slice(0, 300), level: r.level, ok: r.ok, code: r.code, timedOut: r.timedOut, ms: r.ms, refused: r.refused }) + '\n');
  } catch { /* the log is best effort */ }
}

/** The last runs, newest first. */
export function recentRuns(n = 50): Array<Record<string, unknown>> {
  try {
    return readFileSync(path.join(runsRoot(), 'runs.jsonl'), 'utf8').trim().split('\n').slice(-n).reverse().map(l => { try { return JSON.parse(l); } catch { return {}; } });
  } catch { return []; }
}

/** Run something in the sandbox. Never throws: a failure is in the result. */
export async function runInSandbox(o: SandboxOptions): Promise<SandboxResult> {
  const env = o.env ?? process.env;
  const level = sandboxLevel(env);
  const t0 = Date.now();
  const argv = o.argv?.length ? o.argv.map(String) : ['/bin/sh', '-c', String(o.command ?? '')];
  const what = o.command ?? argv.join(' ');
  const label = o.label ?? 'run';
  const empty = (refused: string): SandboxResult => ({ ok: false, code: null, signal: null, stdout: '', stderr: '', timedOut: false, level, files: {}, ms: 0, refused });
  if (!o.argv?.length && !String(o.command ?? '').trim()) return empty('nothing to run');
  if (level === 'none' || (level === 'limits' && !weakOk(env))) {
    const r = empty(level === 'none'
      ? 'There is no sandbox on this computer (it needs Linux with user namespaces or bubblewrap), so it was not run.'
      : 'This computer cannot isolate a run (user namespaces are switched off and bubblewrap is not installed), so it was not run. Install bubblewrap, or set NEUROCLAW_SANDBOX_WEAK=on to run with limits only.');
    logRun(r, label, what);
    return r;
  }
  const timeoutMs = Math.max(100, Math.min(o.timeoutMs ?? 10_000, 10 * 60_000));
  const cpuSec = Math.max(1, Math.min(o.cpuSec ?? Math.ceil(timeoutMs / 1000) + 1, 600));
  const memoryMb = Math.max(32, Math.min(o.memoryMb ?? 512, 8192));
  const fileMb = Math.max(1, Math.min(o.fileMb ?? 16, 1024));
  const maxOutput = Math.max(256, Math.min(o.maxOutput ?? 64 * 1024, 4 * 1024 * 1024));

  const run = mkdtempSync(path.join(runsRoot(), 'run-'));
  const work = path.join(run, 'work'), root = path.join(run, 'root');
  mkdirSync(work); mkdirSync(root);
  for (const [rel, text] of Object.entries(o.files ?? {})) {
    const r = safeRel(rel);
    if (!r) { rmSync(run, { recursive: true, force: true }); const res = empty(`bad file name: ${rel}`); logRun(res, label, what); return res; }
    mkdirSync(path.dirname(path.join(work, r)), { recursive: true });
    writeFileSync(path.join(work, r), String(text));
  }
  const ro = [...new Set((o.readOnly ?? []).filter(d => path.isAbsolute(d) && existsSync(d)).map(d => realpathSync(d)))];
  const lim = limitsLine({ cpuSec, memoryMb, fileMb, noVirtLimit: o.node });
  const inner = ['/bin/sh', '-c', `${lim}; exec "$@"`, 'sh', ...argv];
  const childEnv: NodeJS.ProcessEnv = { PATH: [...ro.map(d => path.join(d, 'bin')), PLAIN_PATH].join(':'), HOME: level === 'limits' ? work : WORK_INSIDE, TMPDIR: level === 'limits' ? work : '/tmp', LANG: 'C.UTF-8', TERM: 'dumb', PAGER: 'cat' };
  let cmd: string, args: string[];
  if (level === 'bwrap') {
    cmd = 'bwrap';
    args = ['--ro-bind', '/', '/', '--tmpfs', '/tmp', ...['/home', '/root', '/mnt', '/media', '/run', '/srv'].flatMap(d => existsSync(d) ? ['--tmpfs', d] : []),
      '--bind', work, WORK_INSIDE, ...ro.flatMap(d => ['--ro-bind', d, d]), '--proc', '/proc', '--dev', '/dev', '--unshare-all', '--die-with-parent', '--new-session', '--chdir', WORK_INSIDE, '--', ...inner];
  } else if (level === 'namespaces') {
    cmd = 'unshare';
    args = ['-rmnp', '--fork', '--kill-child', '/bin/sh', '-c', LAUNCHER, 'sh', root, work, String(ro.length), ...ro, ...inner];
  } else {
    cmd = inner[0]; args = inner.slice(1);
  }

  const result = await new Promise<SandboxResult>((resolve) => {
    let stdout = '', stderr = '', timedOut = false, settled = false;
    const child = spawn(cmd, args, { cwd: work, env: childEnv, stdio: ['pipe', 'pipe', 'pipe'], detached: true });
    const killAll = () => { try { process.kill(-child.pid!, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* gone */ } } };
    const timer = setTimeout(() => { timedOut = true; killAll(); }, timeoutMs);
    const free = whenStopped(() => { timedOut = true; killAll(); });
    const take = (cur: string, chunk: Buffer) => (cur.length >= maxOutput ? cur : (cur + chunk.toString('utf8')).slice(0, maxOutput));
    child.stdout!.on('data', (c: Buffer) => { stdout = take(stdout, c); });
    child.stderr!.on('data', (c: Buffer) => { stderr = take(stderr, c); });
    child.stdin!.on('error', () => undefined);
    child.stdin!.end(o.stdin ?? '');
    const done = (code: number | null, signal: string | null, err?: string) => {
      if (settled) return; settled = true; clearTimeout(timer); free();
      killAll();
      resolve({ ok: !timedOut && code === 0, code, signal, stdout, stderr: err ? `${stderr}${err}` : stderr, timedOut, level, files: {}, ms: Date.now() - t0 });
    };
    child.on('error', (e) => done(null, null, String(e.message)));
    child.on('close', (code, signal) => done(code, signal));
  });
  if (o.collect !== false) result.files = collect(work);
  try { rmSync(run, { recursive: true, force: true }); } catch { /* left for the next clean */ }
  logRun(result, label, what);
  return result;
}

// ── JavaScript (plugins the AI writes) ──

let nodeCache: { bin: string; permission: string | null; prefix: string } | null | undefined;

/** A Node to run plugins with, and whether it has the permission model. Bun has none, so a real `node` is preferred. */
export function nodeForSandbox(): { bin: string; permission: string | null; prefix: string } | null {
  if (nodeCache !== undefined) return nodeCache;
  nodeCache = null;
  const cands = [process.env.NEUROCLAW_SANDBOX_NODE, /node(\.exe)?$/.test(process.execPath) ? process.execPath : '', ...PLAIN_PATH.split(':').map(d => path.join(d, 'node')), ...(process.env.PATH ?? '').split(':').map(d => path.join(d, 'node'))].filter(Boolean) as string[];
  for (const c of cands) {
    if (!existsSync(c)) continue;
    const bin = realpathSync(c);
    const flag = ['--permission', '--experimental-permission'].find(f => { try { return spawnSync(bin, [f, '-e', '0'], { stdio: 'ignore', timeout: 5000 }).status === 0; } catch { return false; } }) ?? null;
    nodeCache = { bin, permission: flag, prefix: path.dirname(path.dirname(bin)) };
    break;
  }
  return nodeCache;
}

/** The runner a plugin is loaded by: it reads the input, calls the plugin, and prints the answer after a marker. */
export const JS_MARK = '\u001eNEUROCLAW-RESULT\u001e';
const JS_RUNNER = `import { readFileSync } from 'node:fs';
const input = JSON.parse(readFileSync(0, 'utf8') || 'null');
let out;
try {
  const m = await import('./plugin.mjs');
  const f = typeof m.default === 'function' ? m.default : typeof m.run === 'function' ? m.run : null;
  if (!f) throw new Error('the plugin must export a function: export default function (input) { ... }');
  const v = await f(input);
  out = { ok: true, value: v === undefined ? null : v };
} catch (e) { out = { ok: false, error: String(e && e.stack || e).split('\\n').slice(0, 4).join('\\n') }; }
let s; try { s = JSON.stringify(out); } catch { s = JSON.stringify({ ok: false, error: 'the answer could not be turned into JSON' }); }
process.stdout.write('\\n${JS_MARK}' + s + '\\n');
`;

export interface JsRun { ok: boolean; value?: unknown; error?: string; logs: string; run: SandboxResult }

/** Run a plugin (an ES module that exports a function) on one input, in the sandbox. */
export async function runJsInSandbox(code: string, input: unknown, o: { timeoutMs?: number; memoryMb?: number; label?: string; env?: NodeJS.ProcessEnv } = {}): Promise<JsRun> {
  const node = nodeForSandbox();
  const level = sandboxLevel(o.env);
  if (!node) {
    const run: SandboxResult = { ok: false, code: null, signal: null, stdout: '', stderr: '', timedOut: false, level, files: {}, ms: 0, refused: 'There is no Node on this computer to run plugins with.' };
    return { ok: false, error: run.refused, logs: '', run };
  }
  // Without real isolation, Node's own permission model is the only wall: no Node permission model, no run.
  if (!isolated(level) && !node.permission) {
    const run: SandboxResult = { ok: false, code: null, signal: null, stdout: '', stderr: '', timedOut: false, level, files: {}, ms: 0, refused: 'This computer cannot isolate a plugin run, so it was not run.' };
    return { ok: false, error: run.refused, logs: '', run };
  }
  const memoryMb = Math.max(32, Math.min(o.memoryMb ?? 256, 4096));
  const workAt = level === 'limits' ? null : WORK_INSIDE;
  // In "limits" the work folder is not mounted elsewhere; its real path is only known inside runInSandbox, so the
  // runner is started through a shell that passes its own folder to Node's permission flags.
  const perm = node.permission ? (workAt ? [node.permission, `--allow-fs-read=${workAt}/`] : null) : [];
  const argv = perm
    ? [node.bin, ...perm, `--max-old-space-size=${memoryMb}`, 'runner.mjs']
    : ['/bin/sh', '-c', `exec "$0" ${node.permission} --allow-fs-read="$PWD/" --max-old-space-size=${memoryMb} runner.mjs`, node.bin];
  let stdin: string;
  try { stdin = JSON.stringify(input ?? null); } catch { stdin = 'null'; }
  const run = await runInSandbox({ argv, files: { 'plugin.mjs': String(code), 'runner.mjs': JS_RUNNER }, stdin, timeoutMs: o.timeoutMs ?? 5000, memoryMb: memoryMb + 128, readOnly: [node.prefix], collect: false, label: o.label ?? 'plugin', node: true, env: o.env });
  if (run.refused) return { ok: false, error: run.refused, logs: '', run };
  const at = run.stdout.lastIndexOf(JS_MARK);
  const logs = (at >= 0 ? run.stdout.slice(0, at) : run.stdout).trim().slice(0, 4000);
  if (run.timedOut) return { ok: false, error: `it ran out of time (${o.timeoutMs ?? 5000} ms)`, logs, run };
  if (at < 0) return { ok: false, error: (run.stderr.trim() || `it ended without an answer (exit ${run.code ?? run.signal})`).split('\n').slice(0, 6).join('\n'), logs, run };
  try {
    const v = JSON.parse(run.stdout.slice(at + JS_MARK.length).split('\n')[0]);
    return v.ok ? { ok: true, value: v.value, logs, run } : { ok: false, error: String(v.error ?? 'it failed'), logs, run };
  } catch { return { ok: false, error: 'its answer could not be read', logs, run }; }
}

/** One line on what the sandbox here is, for tools and pages. */
export function describeSandbox(env: NodeJS.ProcessEnv = process.env): string {
  const level = sandboxLevel(env);
  const node = nodeForSandbox();
  const base = level === 'bwrap' ? 'bubblewrap: read-only system, no home folders, no network, own processes'
    : level === 'namespaces' ? 'Linux namespaces: read-only system, no home folders, no network, own processes'
    : level === 'limits' ? (weakOk(env) ? 'limits only (NOT isolated: NEUROCLAW_SANDBOX_WEAK=on)' : 'not available (no user namespaces, no bubblewrap)')
    : 'not available on this system';
  return `${base}; plugins: ${node ? `Node ${node.permission ? 'with its permission model' : 'without a permission model'}` : 'no Node found'}`;
}

// ── the tool ──

/**
 * sandbox_run: the model runs a command or a piece of JavaScript where it cannot touch anything. Because it is
 * contained, it needs no Accept (unlike bash). Offered with NEUROCLAW_SANDBOX=on (or self-learning on).
 */
export const SANDBOX_TOOL: import('./agent-tools.js').AgentTool = {
  name: 'sandbox_run', permission: 'sandbox',
  description: 'Run a shell command, or a JavaScript module (export default function (input) {...}), in the sandbox: a fresh empty folder, read-only system, no home folders, no network, a time limit. Use it to try things out safely. Files you give are put in the folder first; files it leaves are shown.',
  parameters: { type: 'object', properties: { command: { type: 'string', description: 'A shell command line' }, js: { type: 'string', description: 'Instead of command: a JavaScript module to run' }, input: { type: 'string', description: 'For js: the input (JSON or text)' }, files: { type: 'object', description: 'File name -> text, put in the folder first' }, seconds: { type: 'number', description: 'Time limit, default 10, at most 120' } } },
  async run(a) {
    const seconds = typeof a.seconds === 'number' && a.seconds > 0 ? Math.min(120, a.seconds) : 10;
    if (typeof a.js === 'string' && a.js.trim()) {
      let input: unknown = a.input ?? null;
      if (typeof input === 'string') { try { input = JSON.parse(input); } catch { /* plain text */ } }
      const r = await runJsInSandbox(a.js, input, { timeoutMs: seconds * 1000, label: 'sandbox_run js' });
      if (r.run.refused) return `[not done] ${r.run.refused}`;
      return `${r.ok ? `Answer: ${JSON.stringify(r.value)?.slice(0, 4000)}` : `It failed: ${r.error}`}${r.logs ? `\nPrinted:\n${r.logs.slice(0, 3000)}` : ''}\n(sandbox: ${r.run.level}, ${r.run.ms} ms)`;
    }
    const command = typeof a.command === 'string' ? a.command : '';
    if (!command.trim()) return '[not done] Give a command or js to run.';
    const files: Record<string, string> = {};
    if (a.files && typeof a.files === 'object') for (const [k, v] of Object.entries(a.files as Record<string, unknown>).slice(0, 20)) files[k] = String(v ?? '').slice(0, 200_000);
    const r = await runInSandbox({ command, files, timeoutMs: seconds * 1000, label: 'sandbox_run' });
    if (r.refused) return `[not done] ${r.refused}`;
    const left = Object.entries(r.files).filter(([k, v]) => files[k] !== v).map(([k, v]) => `--- ${k}\n${v.slice(0, 1500)}`).join('\n');
    return [`Exit ${r.timedOut ? 'timed out' : r.code ?? r.signal} (sandbox: ${r.level}, ${r.ms} ms)`, r.stdout && `stdout:\n${r.stdout.slice(0, 6000)}`, r.stderr && `stderr:\n${r.stderr.slice(0, 3000)}`, left && `Files it left:\n${left.slice(0, 6000)}`].filter(Boolean).join('\n');
  },
};
