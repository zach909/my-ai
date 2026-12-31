/**
 * TypeScript automations: small programs that run by themselves when something happens (docs/AUTOMATIONS.md).
 *
 * One automation is one .ts file in <data>/workbench/automations. It says when it runs and what it does:
 *
 *   import type { Event, NeuroClaw } from './neuroclaw';
 *   export const when = { kind: 'daily', time: '08:00' };
 *   export default async function (event: Event, nc: NeuroClaw) { await nc.notify('Good morning', 'Time to start.'); }
 *
 * `when` is any wake hook (wake-hooks.ts has the 19 kinds). A wake hook wakes the AI with a prompt; an automation runs
 * its own code instead, at once and without the AI, and asks the AI only where the code calls nc.ask or nc.task.
 *
 * Safety:
 *   - A file does nothing until the owner turns it on. Turning it on keeps a fingerprint of that exact text: when the
 *     file changes (by the owner, the AI or anything else) it stops running until the owner turns it on again.
 *   - The AI can write one (make_automation) and never turn one on. What it writes is not run to check it.
 *   - Once on, it is the owner's own program with the owner's own rights: files, commands, the network. It gets a plain
 *     environment (no keys or settings from NeuroClaw's own) and a time limit, and runs one at a time.
 *   - The kill switch stops the running ones and keeps the rest from starting. NEUROCLAW_AUTOMATIONS=0 turns all off.
 *   - One that starts over 100 times in a minute (it sets itself off) is turned off.
 *
 * Runs in Bun, or in Node where Bun is missing. No packages are ever fetched. Node built-ins and this repository's own
 * modules only.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeJsonAtomic } from '../../models && skills/core/atomic-write.js';
import { AUTOMATION_FILE, AUTOMATION_MAX, AUTOMATION_NAME } from '../../models && skills/core/store-automation.js';
import { StoreInstallError, type KindInstaller } from '../../models && skills/core/store-install.js';
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { isKilled, sharedAutonomy, type AutonomyDeps } from './autonomy.js';
import { workbenchRoot } from './paths.js';
import { wakeHooksOn, type WakeHook, type WakeHub } from './wake-hooks.js';
import type { AgentTool, ToolContext } from './agent-tools.js';

export const automationsOn = (env: NodeJS.ProcessEnv = process.env): boolean => wakeHooksOn(env) && !/^(0|off|false|no)$/i.test((env.NEUROCLAW_AUTOMATIONS ?? '').trim());

export const NAME = AUTOMATION_NAME;
export const CODE_MAX = AUTOMATION_MAX;
const OUTPUT_MAX = 16 * 1024;
const RUNS_KEEP = 300;
const QUEUE_MAX = 50;
const LOOP_STARTS = 100;
const ASK_MAX_MS = 60 * 60_000;
const DEFAULT_MINUTES = 5;
const MAX_MINUTES = 24 * 60;
const MARK = '\u001eNEUROCLAW-AUTOMATION\u001e';
const SAFE_ENV = ['PATH', 'HOME', 'USER', 'LANG', 'LC_ALL', 'TMPDIR', 'TZ', 'SHELL', 'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'XDG_RUNTIME_DIR', 'XDG_CURRENT_DESKTOP', 'DBUS_SESSION_BUS_ADDRESS'];

export const fingerprint = (code: string): string => createHash('sha256').update(code).digest('hex');
/** "Tidy my Downloads!" -> "tidy-my-downloads" */
export const nameFrom = (text: unknown): string => String(text ?? '').toLowerCase().replace(/\.ts$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 30).replace(/-+$/, '');

/** Written next to the automations, so an editor knows what `event` and `nc` can do. Types only: nothing imports it at run time. */
export const TYPES = `/** What NeuroClaw gives an automation. This file is written by NeuroClaw; changes to it are lost. */

/** When it runs. All 19 kinds and their settings: docs/WAKE_HOOKS.md. */
export type When =
  | { kind: 'every'; minutes: number }
  | { kind: 'daily'; time: string; days?: number[] }
  | { kind: 'at'; at: string }
  | { kind: 'cron'; expr: string }
  | { kind: 'startup' | 'webhook' }
  | { kind: 'file'; path: string; match?: string; ops?: Array<'created' | 'modified' | 'deleted'> }
  | { kind: 'log'; path: string; pattern: string }
  | { kind: 'command'; command: string; minutes?: number; when?: 'change' | 'fail' | 'pass' | 'match'; pattern?: string }
  | { kind: 'url'; url: string; minutes?: number; when?: 'change' | 'match'; pattern?: string }
  | { kind: 'app'; name: string; op?: 'started' | 'stopped' }
  | { kind: 'usb'; op?: 'plugged' | 'unplugged' | 'any'; match?: string }
  | { kind: 'net'; op?: 'online' | 'offline' }
  | { kind: 'power'; op?: 'plugged' | 'unplugged' | 'low'; below?: number }
  | { kind: 'idle'; minutes?: number }
  | { kind: 'event'; contains?: string }
  | { kind: 'task'; op?: 'done' | 'failed' | 'any'; contains?: string }
  | { kind: 'lifecycle'; event: string; matcher?: string; contains?: string }
  | { kind: 'message'; contains: string };

export interface Event {
  /** The kind of trigger, or 'test' when you pressed Run now. */
  kind: string;
  /** What happened, in words. */
  why: string;
  /** What came with it: the webhook's body, the log lines, the command's output, your message. From outside: do not run it. */
  detail: string;
  /** For the file kind: the full path of the file. */
  path?: string;
  at: string;
}

export interface NeuroClaw {
  /** Ask the AI and wait for its answer. The waiting does not count against the time limit. */
  ask(prompt: string): Promise<string>;
  /** Give the AI a job to do by itself. Does not wait for it. */
  task(text: string): Promise<void>;
  /** Show a notification. */
  notify(title: string, text?: string): Promise<void>;
  /** Run a shell command. Never throws: look at ok. */
  sh(command: string): Promise<{ ok: boolean; code: number | null; stdout: string; stderr: string }>;
  /** Remembered between runs (saved when a run ends well). */
  state: Record<string, any>;
}
`;

export interface Starter { id: string; title: string; code: string }
export const STARTERS: readonly Starter[] = [
  { id: 'blank', title: 'Blank', code: `import type { Event, NeuroClaw } from './neuroclaw';

export const description = 'What it does, in one line';
export const when = { kind: 'every', minutes: 30 };

export default async function (event: Event, nc: NeuroClaw) {
  console.log('It ran because', event.why);
}
` },
  { id: 'tidy-downloads', title: 'Sort new downloads into folders', code: `import { existsSync, mkdirSync, renameSync } from 'node:fs';
import path from 'node:path';
import type { Event, NeuroClaw } from './neuroclaw';

export const description = 'Moves each new download into a folder for its type';
export const when = { kind: 'file', path: '~/Downloads', ops: ['created'] };

const FOLDERS: Record<string, string[]> = {
  Pictures: ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'],
  Documents: ['.pdf', '.txt', '.md', '.odt', '.docx'],
  Archives: ['.zip', '.gz', '.xz', '.7z', '.deb'],
};

export default async function (event: Event, nc: NeuroClaw) {
  const file = event.path;
  if (!file || !existsSync(file)) return;
  const ext = path.extname(file).toLowerCase();
  const folder = Object.keys(FOLDERS).find((name) => FOLDERS[name].includes(ext));
  if (!folder) return;
  const to = path.join(path.dirname(file), folder, path.basename(file));
  if (existsSync(to)) { console.log('Already there, left alone:', to); return; }
  mkdirSync(path.dirname(to), { recursive: true });
  renameSync(file, to);
  console.log('Moved to', to);
}
` },
  { id: 'morning-plan', title: 'Morning message from the AI', code: `import type { Event, NeuroClaw } from './neuroclaw';

export const description = 'Every morning the AI writes one line to start the day';
export const when = { kind: 'daily', time: '08:00' };

export default async function (event: Event, nc: NeuroClaw) {
  const line = await nc.ask('Write one short, friendly line to start my day.');
  await nc.notify('Good morning', line);
}
` },
  { id: 'disk-space', title: 'Warn when the disk is nearly full', code: `import type { Event, NeuroClaw } from './neuroclaw';

export const description = 'Looks every hour and warns once when the disk gets nearly full';
export const when = { kind: 'every', minutes: 60 };

const LIMIT = 90;

export default async function (event: Event, nc: NeuroClaw) {
  const df = await nc.sh('df --output=pcent / | tail -1');
  const used = Number(df.stdout.replace('%', '').trim());
  console.log('Disk used:', used + '%');
  if (used >= LIMIT && !nc.state.warned) await nc.notify('Disk nearly full', used + '% is used.');
  nc.state.warned = used >= LIMIT;
}
` },
];

/** Runs beside the automation in its own process: reads the start message, calls the code, passes nc's calls back. */
const RUNNER = `import { exec } from 'node:child_process';
import { homedir } from 'node:os';
import { createInterface } from 'node:readline';
const MARK = ${JSON.stringify(MARK)};
const line = (m) => '\\n' + MARK + JSON.stringify(m) + '\\n';
const waiting = new Map();
let next = 1, begin;
const start = new Promise((r) => { begin = r; });
createInterface({ input: process.stdin }).on('line', (l) => {
  const m = JSON.parse(l);
  if (m.start) return begin(m.start);
  const w = waiting.get(m.id);
  waiting.delete(m.id);
  if (w) m.error ? w.no(new Error(m.error)) : w.yes(m.value);
});
const call = (name, ...args) => new Promise((yes, no) => { const id = next++; waiting.set(id, { yes, no }); process.stdout.write(line({ id, call: name, args: args.map(String) })); });
const end = (m) => process.stdout.write(line(m), () => process.exit(0));
const s = await start;
try {
  process.chdir(homedir());
  const m = await import('./automation.ts');
  if (typeof m.default !== 'function') throw new Error('It has no "export default async function (event, nc) { ... }".');
  if (s.describe) end({ end: true, value: { when: m.when, minutes: m.minutes, description: m.description } });
  else {
    const nc = {
      ask: (p) => call('ask', p),
      task: (t) => call('task', t).then(() => undefined),
      notify: (t, b = '') => call('notify', t, b).then(() => undefined),
      sh: (c) => new Promise((yes) => exec(String(c), { maxBuffer: 16 * 1024 * 1024 }, (e, stdout, stderr) => yes({ ok: !e, code: e ? (typeof e.code === 'number' ? e.code : null) : 0, stdout, stderr }))),
      state: s.state,
    };
    await m.default(s.event, nc);
    end({ end: true, state: nc.state });
  }
} catch (e) { end({ end: true, error: String((e && e.stack) || e).split('\\n').slice(0, 6).join('\\n') }); }
`;

// ── what runs it ──

export interface Runtime { bin: string; args: string[]; name: 'bun' | 'node' }
let bunBin: string | null | undefined;
function findBun(): string | null {
  if (bunBin !== undefined) return bunBin;
  if (process.versions.bun) return (bunBin = process.execPath);
  const places = ['bun', path.join(process.env.BUN_INSTALL || path.join(os.homedir(), '.bun'), 'bin', 'bun')];
  return (bunBin = places.find(p => spawnSync(p, ['--version'], { stdio: 'ignore', windowsHide: true }).status === 0) ?? null);
}
let nodeRt: Runtime | null | undefined;
/** A Node that reads TypeScript by itself (22.7 and newer), or null. */
function findNode(): Runtime | null {
  if (nodeRt !== undefined) return nodeRt;
  const args = ['--experimental-transform-types', '--disable-warning=ExperimentalWarning'];
  const bins = [process.versions.bun ? '' : process.execPath, 'node'].filter(Boolean);
  const bin = bins.find(b => spawnSync(b, [...args, '-e', '0'], { stdio: 'ignore', windowsHide: true }).status === 0);
  return (nodeRt = bin ? { bin, args, name: 'node' } : null);
}
/** Bun first (this app's runtime), with fetching packages switched off; Node when there is no Bun. */
export function runtimeFor(prefer?: 'bun' | 'node'): Runtime | null {
  const bun = prefer === 'node' ? null : findBun();
  return bun ? { bin: bun, args: ['--no-install'], name: 'bun' } : prefer === 'bun' ? null : findNode();
}

/**
 * Does it read as TypeScript? Null when it does (or when there is no Node to ask: turning it on finds out then).
 * Only Node's --check is used, because it reads the file without running any of it.
 */
export function syntaxProblem(code: string): string | null {
  const node = findNode();
  if (!node) return null;
  const dir = mkdtempSync(path.join(os.tmpdir(), 'nc-automation-'));
  try {
    writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
    const file = path.join(dir, 'automation.ts');
    writeFileSync(file, code);
    const r = spawnSync(node.bin, [...node.args, '--check', file], { encoding: 'utf8', timeout: 15_000, env: plainEnv() });
    if (r.status === 0 || r.error) return null;
    return String(r.stderr).split('\n').filter(l => l.trim() && !/^\s+at |^Node\.js/.test(l)).map(l => l.replace(file, 'line').replace('file://', '')).slice(0, 5).join('\n') || 'It does not read as TypeScript.';
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

function plainEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const k of SAFE_ENV) if (process.env[k] !== undefined) env[k] = process.env[k];
  return env;
}

// ── the store and the runs ──

export interface AutomationEvent { kind: string; why: string; detail: string; path?: string; at: string }
export interface RunRecord { name: string; at: string; why: string; ok: boolean; ms: number; output: string; error?: string }
export interface AutomationView {
  name: string; on: boolean; changed: boolean; byAI: boolean; running: boolean;
  description?: string; kind?: string; next?: string | null; webhook?: string; last?: RunRecord;
}
export interface AutomationDoors {
  ask(prompt: string): Promise<string>;
  task(text: string, name: string): void;
  notify(title: string, text: string): void;
}
export interface AutomationsOptions {
  hub: () => WakeHub | null;
  doors: AutomationDoors;
  dataDir?: string;
  autonomy?: () => AutonomyDeps;
  runtime?: () => Runtime | null;
  env?: NodeJS.ProcessEnv;
  /** Tests: how long one minute of the time limit is. */
  minuteMs?: number;
}
interface Ended { error?: string; value?: { when?: unknown; minutes?: unknown; description?: unknown }; state?: unknown; output: string; ms: number }

export class Automations {
  readonly dir: string;
  private queues = new Map<string, Array<() => Promise<unknown>>>();
  private busy = new Set<string>();
  private starts = new Map<string, number[]>();
  private stops = new Set<(why: string) => void>();

  constructor(private readonly o: AutomationsOptions) { this.dir = path.join(workbenchRoot(o.dataDir), 'automations'); }

  private deps(): AutonomyDeps { return (this.o.autonomy ?? sharedAutonomy)(); }
  private file(name: string): string {
    if (!NAME.test(name)) throw new Error('name: small letters, numbers and -, at most 30');
    return path.join(this.dir, `${name}.ts`);
  }
  private folder(): void {
    mkdirSync(this.dir, { recursive: true });
    const types = path.join(this.dir, 'neuroclaw.d.ts');
    if (!existsSync(types) || readFileSync(types, 'utf8') !== TYPES) writeFileSync(types, TYPES);
  }
  private hookOf(name: string): WakeHook | null { return this.o.hub()?.list().find(h => h.automation?.name === name) ?? null; }

  /** The text of one, or null. Only a plain file counts: a link could point anywhere. */
  read(name: string): string | null {
    const f = this.file(name);
    try { const st = lstatSync(f); return st.isFile() && st.size <= CODE_MAX ? readFileSync(f, 'utf8') : null; } catch { return null; }
  }

  list(): AutomationView[] {
    let files: string[] = [];
    try { files = readdirSync(this.dir).filter(f => f.endsWith('.ts') && !f.endsWith('.d.ts')).map(f => f.slice(0, -3)).filter(n => NAME.test(n)).sort(); } catch { /* none yet */ }
    const last = new Map<string, RunRecord>();
    for (const r of this.runs()) last.set(r.name, r);
    return files.flatMap(name => {
      const code = this.read(name);
      if (code === null) return [];
      const h = this.hookOf(name);
      const changed = !!h && h.automation!.sha !== fingerprint(code);
      return [{
        name, on: !!h && h.on && !changed, changed, byAI: name.startsWith('ai-'), running: this.busy.has(name),
        ...(h ? { description: h.name, kind: h.kind, next: h.nextAt && h.on && !changed ? new Date(h.nextAt).toISOString() : null } : {}),
        ...(h?.kind === 'webhook' ? { webhook: h.id } : {}),
        ...(last.has(name) ? { last: last.get(name) } : {}),
      }];
    });
  }

  /** Write one. It stays off, or stops being on, until the owner turns it on. */
  save(name: string, code: string, by: 'owner' | 'agent' = 'owner'): { name: string; problem: string | null } {
    const n = by === 'agent' && !name.startsWith('ai-') ? nameFrom(`ai-${name}`) : name;
    const f = this.file(n);
    if (typeof code !== 'string' || !code.trim()) throw new Error('code: the TypeScript of the automation');
    if (Buffer.byteLength(code) > CODE_MAX) throw new Error('code: at most 256 KB');
    this.folder();
    // Written beside it and moved over it, so a link put at this name is replaced, not followed.
    const tmp = path.join(this.dir, `.${n}.${process.pid}.tmp`);
    writeFileSync(tmp, code, { mode: 0o600 });
    renameSync(tmp, f);
    return { name: n, problem: syntaxProblem(code) };
  }

  /** The owner turns it on: its `when` is read (this runs the top of the file once) and its trigger is set. */
  async turnOn(name: string): Promise<AutomationView> {
    if (!automationsOn(this.o.env)) throw new Error('Automations are switched off (NEUROCLAW_AUTOMATIONS=0 or NEUROCLAW_WAKE_HOOKS=0).');
    const hub = this.o.hub();
    if (!hub) throw new Error('The app is still starting. Try again in a moment.');
    const code = this.read(name);
    if (code === null) throw new Error(`There is no automation called ${name}.`);
    if (isKilled(this.deps().dataDir)) throw new Error('The kill switch is on. Press Resume first.');
    const r = await this.launch(name, code, null, 0.5);
    if (r.error) throw new Error(r.error);
    const { when, minutes, description } = r.value ?? {};
    if (!when || typeof when !== 'object') throw new Error('It has no "export const when = { kind: ... }", so nothing would start it.');
    const limit = minutes === undefined ? DEFAULT_MINUTES : Number(minutes);
    if (!(limit > 0 && limit <= MAX_MINUTES)) throw new Error(`minutes: how long one run may take, up to ${MAX_MINUTES}`);
    hub.setAutomation({ name, sha: fingerprint(code), minutes: limit }, when as Record<string, unknown>, typeof description === 'string' && description.trim() ? description : name);
    return this.list().find(a => a.name === name)!;
  }
  turnOff(name: string): boolean {
    const h = this.hookOf(name);
    return !!h && !!this.o.hub()?.set(h.id, { on: false });
  }
  /** Taken out of the list; the file is kept in the "removed" folder. */
  remove(name: string): boolean {
    const f = this.file(name), h = this.hookOf(name);
    if (h) this.o.hub()?.remove(h.id, 'owner');
    if (!existsSync(f)) return false;
    mkdirSync(path.join(this.dir, 'removed'), { recursive: true });
    renameSync(f, path.join(this.dir, 'removed', `${name}-${Date.now()}.ts`));
    return true;
  }

  /** Its trigger fired (WakeHub calls this). Says why it did not start, or null when it did. */
  fired(h: WakeHook, why: string, detail: string, done: () => void): string | null {
    const refuse = (reason: string): string => { done(); return reason; };
    const a = h.automation!;
    if (!automationsOn(this.o.env)) return refuse('automations are off (NEUROCLAW_AUTOMATIONS=0)');
    const code = NAME.test(a.name) ? this.read(a.name) : null;
    if (code === null) return refuse('its file is gone');
    if (fingerprint(code) !== a.sha) return refuse('its file changed since you turned it on; turn it on again');
    const now = Date.now();
    const starts = [...(this.starts.get(a.name) ?? []).filter(t => now - t < 60_000), now];
    this.starts.set(a.name, starts);
    if (starts.length > LOOP_STARTS) {
      this.starts.delete(a.name);
      this.turnOff(a.name);
      this.deps().log.add('automation-failed', `${a.name}: started over ${LOOP_STARTS} times in a minute, so it was turned off. It may be setting itself off.`, { id: h.id });
      return refuse('it kept setting itself off, so it was turned off');
    }
    const event: AutomationEvent = { kind: h.kind, why, detail, at: new Date(now).toISOString(), ...(h.kind === 'file' && detail ? { path: detail } : {}) };
    if (!this.enqueue(a.name, () => this.run(a.name, code, event, a.minutes).finally(done))) return refuse(`${QUEUE_MAX} runs of it are already waiting`);
    return null;
  }

  /** The owner pressed Run now: runs the text that is on, or turns nothing on and runs it once as it is. */
  async runNow(name: string): Promise<RunRecord> {
    const code = this.read(name);
    if (code === null) throw new Error(`There is no automation called ${name}.`);
    if (!automationsOn(this.o.env)) throw new Error('Automations are switched off (NEUROCLAW_AUTOMATIONS=0 or NEUROCLAW_WAKE_HOOKS=0).');
    if (isKilled(this.deps().dataDir)) throw new Error('The kill switch is on. Press Resume first.');
    return new Promise((resolve, reject) => {
      const event: AutomationEvent = { kind: 'test', why: 'you pressed Run now', detail: '', at: new Date().toISOString() };
      if (!this.enqueue(name, () => this.run(name, code, event, this.hookOf(name)?.automation?.minutes ?? DEFAULT_MINUTES).then(resolve, reject))) reject(new Error(`${QUEUE_MAX} runs of it are already waiting.`));
    });
  }

  /** One at a time for each automation; different ones run side by side. */
  private enqueue(name: string, job: () => Promise<unknown>): boolean {
    const q = this.queues.get(name) ?? [];
    if (q.length >= QUEUE_MAX) return false;
    q.push(job);
    this.queues.set(name, q);
    if (!this.busy.has(name)) void this.drain(name, q);
    return true;
  }
  private async drain(name: string, q: Array<() => Promise<unknown>>): Promise<void> {
    this.busy.add(name);
    for (let job = q.shift(); job; job = q.shift()) { try { await job(); } catch { /* recorded by the run */ } }
    this.busy.delete(name);
  }

  private async run(name: string, code: string, event: AutomationEvent, minutes: number): Promise<RunRecord> {
    const r: Ended = isKilled(this.deps().dataDir) ? { error: 'The kill switch is on.', output: '', ms: 0 } : await this.launch(name, code, event, minutes);
    if (!r.error && r.state && typeof r.state === 'object') {
      try { writeJsonAtomic(this.stateFile(name), r.state); } catch (e) { r.error = `It ran, but what it wanted to remember was not saved: ${(e as Error).message}`; }
    }
    const rec: RunRecord = { name, at: event.at, why: event.why.slice(0, 300), ok: !r.error, ms: r.ms, output: r.output, ...(r.error ? { error: r.error.slice(0, 2000) } : {}) };
    try {
      this.folder();
      const f = path.join(this.dir, 'runs.jsonl');
      appendFileSync(f, JSON.stringify(rec) + '\n', { mode: 0o600 });
      const lines = readFileSync(f, 'utf8').split('\n').filter(Boolean);
      if (lines.length > RUNS_KEEP * 1.25) writeFileSync(f, lines.slice(-RUNS_KEEP).join('\n') + '\n', { mode: 0o600 });
    } catch { /* the list of runs is best effort */ }
    if (r.error) this.deps().log.add('automation-failed', `${name}: ${r.error}`, { id: name });
    return rec;
  }

  private stateFile(name: string): string { return path.join(this.dir, 'state', `${name}.json`); }
  private state(name: string): Record<string, unknown> {
    try { const v = JSON.parse(readFileSync(this.stateFile(name), 'utf8')); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
  }
  runs(name?: string): RunRecord[] {
    try {
      const all = readFileSync(path.join(this.dir, 'runs.jsonl'), 'utf8').split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l) as RunRecord]; } catch { return []; } });
      return name ? all.filter(r => r.name === name) : all;
    } catch { return []; }
  }

  /** Start its process with this exact text and wait for the end. No event: only read what it says about itself. */
  private launch(name: string, code: string, event: AutomationEvent | null, minutes: number): Promise<Ended> {
    const t0 = Date.now();
    const rt = (this.o.runtime ?? runtimeFor)();
    if (!rt) return Promise.resolve({ error: 'Bun was not found on this computer, and automations run in it.', output: '', ms: 0 });
    const parent = path.join(this.dir, 'running');
    let dir: string;
    try {
      mkdirSync(parent, { recursive: true });
      dir = mkdtempSync(path.join(parent, `${name}-`));
      writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
      writeFileSync(path.join(dir, 'automation.ts'), code);
      writeFileSync(path.join(dir, 'runner.mjs'), RUNNER);
    } catch (e) { return Promise.resolve({ error: `It could not be started: ${(e as Error).message}`, output: '', ms: 0 }); }

    return new Promise(resolve => {
      let output = '', partial = '', asking = 0, used = 0, over = false;
      const limit = minutes * (this.o.minuteMs ?? 60_000);
      const child = spawn(rt.bin, [...rt.args, 'runner.mjs'], { cwd: dir, env: plainEnv(), stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32', windowsHide: true });
      const killAll = (): void => { try { if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL'); else child.kill('SIGKILL'); } catch { /* gone */ } };
      const finish = (r: Omit<Ended, 'output' | 'ms'>): void => {
        if (over) return;
        over = true;
        clearInterval(timer);
        this.stops.delete(stop);
        rmSync(dir, { recursive: true, force: true });
        const text = output.trim();
        resolve({ ...r, output: text.length > OUTPUT_MAX ? `...${text.slice(-OUTPUT_MAX)}` : text, ms: Date.now() - t0 });
      };
      const stop = (why: string): void => { killAll(); finish({ error: why }); };
      this.stops.add(stop);
      const step = Math.min(500, Math.max(20, limit / 4));
      let killLook = 0;
      const timer = setInterval(() => {
        if (!asking) used += step;
        if (used > limit) return stop(`It ran longer than ${minutes} minute${minutes === 1 ? '' : 's'}, so it was stopped. For a longer limit: export const minutes = 30;`);
        if ((killLook += step) >= 1000) { killLook = 0; if (isKilled(this.deps().dataDir)) stop('Stopped by the kill switch.'); }
      }, step);
      const reply = (m: unknown): void => { if (!over) child.stdin.write(JSON.stringify(m) + '\n'); };
      const onLine = (l: string): void => {
        if (!l.startsWith(MARK)) { if (l) output = (output + l + '\n').slice(-2 * OUTPUT_MAX); return; }
        let m: { id?: number; call?: string; args?: string[]; end?: boolean } & Omit<Ended, 'output' | 'ms'>;
        try { m = JSON.parse(l.slice(MARK.length)); } catch { return; }
        if (m.end) return finish({ error: m.error, value: m.value, state: m.state });
        asking++;
        void this.door(name, String(m.call), m.args ?? [], !event)
          .then(value => reply({ id: m.id, value }), e => reply({ id: m.id, error: String((e as Error)?.message ?? e) }))
          .finally(() => { asking--; });
      };
      child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
      child.stdout.on('data', (d: string) => { const lines = (partial + d).split('\n'); partial = lines.pop() ?? ''; lines.forEach(onLine); });
      child.stderr.on('data', (d: string) => { output = (output + d).slice(-2 * OUTPUT_MAX); });
      child.stdin.on('error', () => undefined);
      child.on('error', e => finish({ error: `It could not be started: ${e.message}` }));
      // A program it left running keeps the pipes open, so the end of the process is what counts, not of the pipes.
      child.on('exit', (c, sig) => setTimeout(() => finish({ error: `It ended early (${sig ?? `exit ${c}`}).` }), 200));
      child.stdin.write(JSON.stringify({ start: event ? { event, state: this.state(name) } : { describe: true } }) + '\n');
    });
  }

  /** What nc.ask, nc.task and nc.notify reach. */
  private async door(name: string, call: string, args: string[], describing: boolean): Promise<unknown> {
    if (describing) throw new Error('nc works only inside the function.');
    if (isKilled(this.deps().dataDir)) throw new Error('The kill switch is on.');
    const text = (args[0] ?? '').trim();
    switch (call) {
      case 'ask': {
        if (!text) throw new Error('nc.ask needs a question.');
        let t: NodeJS.Timeout | undefined;
        try {
          return await Promise.race([this.o.doors.ask(text.slice(0, 32_000)), new Promise<never>((_, no) => { t = setTimeout(() => no(new Error('The AI did not answer within an hour.')), ASK_MAX_MS); })]);
        } finally { clearTimeout(t); }
      }
      case 'task': if (text.length < 4) throw new Error('nc.task needs a job.'); this.o.doors.task(text.slice(0, 4000), name); return null;
      case 'notify': this.o.doors.notify((text || name).slice(0, 100), (args[1] ?? '').slice(0, 1000)); return null;
      default: throw new Error(`There is no nc.${call}.`);
    }
  }

  /** The app is closing: stop what runs. */
  stop(): void { for (const s of [...this.stops]) s('The app was closed.'); for (const q of this.queues.values()) q.length = 0; }
}

let shared: Automations | null = null;
/** The one store of this process (the server makes it when it starts). */
export function sharedAutomations(o?: AutomationsOptions): Automations | null {
  if (!shared && o) shared = new Automations(o);
  return shared;
}

/**
 * What the Store does with one (store-install.ts): put it in the list, off, or take it out. Never over code the owner
 * wrote or changed: only the text the Store itself put there is replaced.
 */
export function automationInstaller(autos: Automations): KindInstaller {
  return {
    check(item, previous) {
      if (!isOwnerOrAdmin()) throw new StoreInstallError('Only the owner or an admin can add automations.');
      if (!NAME.test(item.name)) throw new StoreInstallError(`"${item.name}" is not a valid automation name.`);
      if (!item.files.some(f => f.filename === AUTOMATION_FILE)) throw new StoreInstallError(`"${item.name}" has no ${AUTOMATION_FILE}, so it is not an automation.`);
      const here = autos.read(item.name);
      if (here === null) return;
      const known = [...item.files, ...(previous?.files ?? [])].filter(f => f.filename === AUTOMATION_FILE).map(f => f.sha256);
      if (!known.includes(fingerprint(here))) {
        throw new StoreInstallError(`You already have an automation called ${item.name}, and its code is your own. Save it under another name or remove it first, so it is not lost.`);
      }
    },
    put(name, files) {
      const code = files.get(AUTOMATION_FILE)?.toString('utf8');
      if (code === undefined) throw new StoreInstallError(`${AUTOMATION_FILE} could not be downloaded.`);
      // The same text stays as it is, so one that is on stays on.
      if (autos.read(name) !== code) autos.save(name, code);
    },
    remove(name) {
      if (!isOwnerOrAdmin()) throw new StoreInstallError('Only the owner or an admin can remove automations.');
      autos.remove(name);
    },
  };
}

// ── the AI's own tools ──

async function guarded(ctx: ToolContext, target: string, fn: () => string): Promise<string> {
  const safe = (): string => { try { return fn(); } catch (e) { return `[not done] ${(e as Error).message}`; } };
  const out = await ctx.runTool<string>({ tool: 'automations', target, agent: ctx.agent }, safe);
  return out.ok ? String(out.value ?? '') : `[not done] ${out.error ?? 'The tool did not run.'}`;
}

export function automationTools(get: () => Automations | null = () => shared): AgentTool[] {
  const need = (): Automations => { const a = get(); if (!a) throw new Error('Automations are not running in this app.'); return a; };
  return [
    {
      name: 'make_automation', permission: 'autonomy',
      description: 'Write an automation: a small TypeScript program that runs by itself when something happens, without you. Use it for a job that is the same every time (use wake_me when the job needs your judgement). It stays off until the owner turns it on. The code: import type { Event, NeuroClaw } from \'./neuroclaw\'; export const description = \'one line\'; export const when = { kind: \'daily\', time: \'08:00\' }; (the kinds and settings of wake_me) export default async function (event: Event, nc: NeuroClaw) { ... }. event has kind, why, detail, and path for files. nc has ask(prompt), task(text), notify(title, text), sh(command) and state (kept between runs). Node built-ins only, no packages.',
      parameters: { type: 'object', properties: { name: { type: 'string', description: 'Short name, like tidy-downloads' }, code: { type: 'string', description: 'The whole TypeScript file' } }, required: ['name', 'code'] },
      async run(a, ctx) {
        return guarded(ctx, `make_automation ${String(a.name)}`, () => {
          const r = need().save(nameFrom(a.name), String(a.code ?? ''), 'agent');
          return r.problem ? `Saved ${r.name}, but it does not read as TypeScript yet. Fix it and save it again:\n${r.problem}` : `Saved ${r.name}. It is off until the owner turns it on (the quiet dot, Automations).`;
        });
      },
    },
    {
      name: 'list_automations', permission: 'autonomy',
      description: 'See the automations: which are on, when they run next, and how the last run went.',
      parameters: { type: 'object', properties: {} },
      async run(_a, ctx) {
        return guarded(ctx, 'list_automations', () => need().list().map(v => `${v.name} [${v.on ? `on, ${v.kind}` : v.changed ? 'changed, waits for the owner' : 'off'}]${v.next ? ` next ${new Date(v.next).toLocaleString()}` : ''}${v.last ? ` last run ${v.last.ok ? 'worked' : `failed: ${v.last.error?.split('\n')[0]}`}` : ''}`).join('\n') || 'No automations.');
      },
    },
  ];
}
