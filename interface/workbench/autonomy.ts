/**
 * Autonomy: the agent gives itself tasks, notices what the owner wants, and gets prompted by what happens on the
 * computer, instead of only answering when typed at.
 *
 * Four parts:
 *
 *   1. The agenda   a task list the agent keeps for itself (add_task / list_tasks / finish_task). Tasks come from the
 *                   agent, from triggers, from the watcher, or from the owner. Kept on disk, bounded.
 *   2. Triggers     invisible prompts planted in the operating system (plant_trigger): standing rules in the always-on
 *                   mapper (atlas/prompts.py `map_prompts.custom`). When the owner does the matching thing (opens a
 *                   program, files land in a folder, a drive is plugged in ...) the mapper fires the rule and the agent
 *                   gets its prompt, through map-prompts.ts and the normal chat path. Nothing shows on screen. The
 *                   prompt is tidied with the prompt optimizer (prompt-optimizer.ts) and always ends with the rule to
 *                   ask before changing anything.
 *   3. The watcher  a small network (like the router's chooser in engine-chooser.ts: a few hundred numbers, learned
 *                   online, not the language model) that scores a thing that happened against what the owner has shown
 *                   they want. Its input is the raw bytes of the event, hashed in threes (no tokenizer, no words). It
 *                   learns from the owner: their own messages and kept tasks are "wanted", dismissed tasks are not. A
 *                   score over the line makes a task.
 *   4. The loop     when autonomous (off by default), each time the pulsing neuron fires (pulse-neuron.ts), and with
 *                   NEUROCLAW_AUTONOMY=1 also every few minutes, the next task is run through the agent
 *                   tool loop, as the agent acting on its own (runAutonomously), so the danger protocol judges it and
 *                   every risky tool waits for the owner exactly as in chat. With the agenda empty it may ask the model
 *                   for one useful task (self-tasking). Bounded per day.
 *
 * What starts alone and what asks: a task that sends, buys, pays, posts, deletes or installs is marked "ask" and is
 * not started until the owner says go (POST /api/autonomy with action "approve"); research, reading and drafting start
 * alone. Whatever starts, its tools still go through the tool gate.
 *
 * Node built-ins and this repository's own modules only.
 */
import { aiSkillOn } from '../../models && skills/core/ai-skill-switch.js';
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from '../../models && skills/core/atomic-write.js';
import { optimizePrompt } from '../../models && skills/core/prompt-optimizer.js';
import { atlasHome } from '../../models && skills/core/map-prompts.js';
import { sharedRunClock } from '../../models && skills/core/run-clock.js';
import { isAutonomous } from '../../models && skills/core/user-context.js';
import { workbenchRoot } from './paths.js';
import type { AgentTool, ToolContext } from './agent-tools.js';

// ── the agenda ──

/** waiting = chained after another task that has not finished yet. */
export type TaskStatus = 'pending' | 'ask' | 'waiting' | 'running' | 'done' | 'failed' | 'dismissed';
/** Per-task behaviour dials (0-100), over the active profile: effort = how persistent, questions = how often it asks. */
export interface TaskDials { effort?: number; questions?: number }
export interface AgendaTask {
  id: string;
  text: string;
  /** Who made it: the agent itself, a trigger, the watcher, the owner, a wake hook (wake-hooks.ts), the task net (task-maker.ts), or the agent prompter (agent-prompter.ts). */
  from: 'agent' | 'trigger' | 'watcher' | 'owner' | 'hook' | 'optimizer' | 'prompter';
  /** A short name for the list, when `text` is a whole prompt. */
  title?: string;
  /** The sentence a net made it from (the owner's for the task net, the agent's for the prompter): what the owner's answer teaches the net about. */
  said?: string;
  /** For a prompt the prompter wrote: the job it is about, in the words it was first asked in, and how many prompts in a row this makes. */
  goal?: string;
  round?: number;
  /** For a task a wake hook made: who made that hook. An owner's hook is the owner's standing ask. */
  hookBy?: 'owner' | 'agent';
  status: TaskStatus;
  created: string;
  why?: string;
  result?: string;
  finished?: string;
  /** Chaining: the task this one waits for. It starts only once that one is done. */
  after?: string;
  dials?: TaskDials;
  /** The owner's thumbs up / down on how it went. */
  feedback?: 'up' | 'down';
  /** The owner said go on this task (Accept): the level's check does not hold it again. */
  ownerOk?: boolean;
}

export const MAX_CHAIN = 5;
const OPEN: readonly TaskStatus[] = ['pending', 'ask', 'waiting', 'running'];
export const isOpen = (t: AgendaTask): boolean => OPEN.includes(t.status);
function cleanDials(d: unknown): TaskDials | undefined {
  if (!d || typeof d !== 'object') return undefined;
  const out: TaskDials = {};
  for (const k of ['effort', 'questions'] as const) {
    const v = Number((d as Record<string, unknown>)[k]);
    if ((d as Record<string, unknown>)[k] !== undefined && Number.isFinite(v)) out[k] = Math.round(Math.min(100, Math.max(0, v)));
  }
  return Object.keys(out).length ? out : undefined;
}

export const MAX_TASKS = 200;
export const TASK_CHARS = 1000;
/** Words that make a task wait for the owner before it starts (it changes the world outside, or costs money). */
export const RISKY_TASK = /\b(send|e-?mail|text|message|post|publish|tweet|buy|order|purchase|pay|transfer|delete|remove|erase|wipe|uninstall|install|format|sign\s?up|subscribe|book|call)\b/i;

export const riskOf = (text: string): 'ask' | 'pending' => (RISKY_TASK.test(text) ? 'ask' : 'pending');

export class Agenda {
  readonly file: string;
  constructor(dataDir?: string) { this.file = path.join(workbenchRoot(dataDir), 'agenda.json'); }
  list(): AgendaTask[] {
    try { const v = JSON.parse(readFileSync(this.file, 'utf8')); return Array.isArray(v) ? v.filter(t => t && typeof t.id === 'string' && typeof t.text === 'string') : []; } catch { return []; }
  }
  private save(tasks: AgendaTask[]): void {
    // Finished tasks go first when the list is full; open ones are never dropped for room.
    let keep = tasks;
    while (keep.length > MAX_TASKS) {
      const i = keep.findIndex(t => t.status === 'done' || t.status === 'failed' || t.status === 'dismissed');
      if (i < 0) break;
      keep = [...keep.slice(0, i), ...keep.slice(i + 1)];
    }
    writeJsonAtomic(this.file, keep);
  }
  add(text: string, from: AgendaTask['from'], why?: string, opts: { after?: string; dials?: unknown; hookBy?: 'owner' | 'agent'; title?: string; said?: string; goal?: string; round?: number } = {}): { ok: true; task: AgendaTask } | { ok: false; reason: string } {
    const t = String(text ?? '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ' ').trim().slice(0, TASK_CHARS);
    if (t.length < 4) return { ok: false, reason: 'The task is too short.' };
    const tasks = this.list();
    const open = tasks.filter(isOpen);
    if (open.some(x => x.text.toLowerCase() === t.toLowerCase())) return { ok: false, reason: 'That task is already on the agenda.' };
    if (open.length >= 50) return { ok: false, reason: 'The agenda already has 50 open tasks.' };
    // Chaining: a follow-up waits for the task before it, at most MAX_CHAIN deep, so one task cannot spawn forever.
    let after: AgendaTask | undefined;
    if (opts.after) {
      after = tasks.find(x => x.id === opts.after);
      if (!after) return { ok: false, reason: `No task ${opts.after} to follow.` };
      if (after.status === 'failed' || after.status === 'dismissed') return { ok: false, reason: `Task ${after.id} did not finish, so nothing follows it.` };
      let depth = 1;
      for (let p: AgendaTask | undefined = after; p?.after && depth <= MAX_CHAIN; depth++) p = tasks.find(x => x.id === p!.after);
      if (depth > MAX_CHAIN) return { ok: false, reason: `A chain of tasks is at most ${MAX_CHAIN} long.` };
    }
    const own = from === 'owner' ? 'pending' : riskOf(t);
    const dials = cleanDials(opts.dials);
    const task: AgendaTask = {
      id: randomBytes(4).toString('hex'), text: t, from, status: after && after.status !== 'done' ? 'waiting' : own, created: new Date().toISOString(),
      ...(why ? { why: why.slice(0, 300) } : {}), ...(after ? { after: after.id } : {}), ...(dials ? { dials } : {}), ...(from === 'hook' && opts.hookBy ? { hookBy: opts.hookBy } : {}),
      ...(opts.title ? { title: opts.title.slice(0, 120) } : {}), ...(opts.said ? { said: opts.said.slice(0, 300) } : {}),
      ...(opts.goal ? { goal: opts.goal.slice(0, 300) } : {}), ...(opts.round ? { round: opts.round } : {}),
    };
    this.save([...tasks, task]);
    return { ok: true, task };
  }
  update(id: string, patch: Partial<Pick<AgendaTask, 'status' | 'result' | 'feedback' | 'ownerOk'>>): AgendaTask | null {
    const tasks = this.list();
    const t = tasks.find(x => x.id === id);
    if (!t) return null;
    if (patch.status) { t.status = patch.status; if (['done', 'failed', 'dismissed'].includes(patch.status)) t.finished = new Date().toISOString(); }
    if (patch.result !== undefined) t.result = String(patch.result).slice(0, 2000);
    if (patch.feedback) t.feedback = patch.feedback;
    if (patch.ownerOk) t.ownerOk = true;
    // The tasks chained after it: done lets them go (each through its own risk check); not done drops them.
    if (patch.status && ['done', 'failed', 'dismissed'].includes(patch.status)) {
      for (const c of tasks) {
        if (c.after !== id || c.status !== 'waiting') continue;
        if (patch.status === 'done') c.status = c.from === 'owner' ? 'pending' : riskOf(c.text);
        else { c.status = 'dismissed'; c.result = 'The task before it did not finish.'; c.finished = new Date().toISOString(); }
      }
    }
    this.save(tasks);
    return t;
  }
  next(): AgendaTask | null { return this.list().find(t => t.status === 'pending') ?? null; }
}

// ── the watcher: a small network ──

export const WATCH_DIM = 512;
export const WATCH_HIDDEN = 16;

/** The raw bytes of a text, hashed in overlapping threes into WATCH_DIM buckets. No words, no tokenizer. */
export function byteFeatures(text: string): Map<number, number> {
  const b = Buffer.from(String(text ?? '').toLowerCase().slice(0, 2000), 'utf8');
  const f = new Map<number, number>();
  for (let i = 0; i + 2 < b.length; i++) {
    const h = ((b[i] * 961 + b[i + 1] * 31 + b[i + 2]) * 2654435761) >>> 0;
    const k = h % WATCH_DIM;
    f.set(k, (f.get(k) ?? 0) + 1);
  }
  const norm = Math.sqrt([...f.values()].reduce((s, v) => s + v * v, 0)) || 1;
  for (const [k, v] of f) f.set(k, v / norm);
  return f;
}

interface WatchWeights { w1: number[][]; b1: number[]; w2: number[]; b2: number; seen: number; pos?: number; neg?: number }

/**
 * Scores "would the owner want something done about this?" from 0 to 1. One hidden layer of WATCH_HIDDEN, trained one
 * example at a time. Until it has seen both kinds (3 wanted, 2 not) it answers 0.5 and says it is unsure, so a watcher
 * that has only ever seen "wanted" cannot decide that everything is.
 */
export class Watcher {
  private m: WatchWeights;
  constructor(readonly file?: string) {
    this.m = this.load() ?? Watcher.fresh();
  }
  static fresh(): WatchWeights {
    // A fixed seed, so a fresh watcher is the same everywhere and a test can count on it.
    let s = 0x9e3779b9;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return (s / 0x100000000 - 0.5) * 0.2; };
    return { w1: Array.from({ length: WATCH_HIDDEN }, () => Array.from({ length: WATCH_DIM }, rnd)), b1: Array(WATCH_HIDDEN).fill(0), w2: Array.from({ length: WATCH_HIDDEN }, rnd), b2: 0, seen: 0 };
  }
  private load(): WatchWeights | null {
    if (!this.file || !existsSync(this.file)) return null;
    try {
      const v = JSON.parse(readFileSync(this.file, 'utf8')) as WatchWeights;
      return v && Array.isArray(v.w1) && v.w1.length === WATCH_HIDDEN && v.w1[0]?.length === WATCH_DIM ? v : null;
    } catch { return null; }
  }
  save(): void { if (this.file) writeJsonAtomic(this.file, this.m); }
  get seen(): number { return this.m.seen; }

  private forward(f: Map<number, number>): { h: number[]; y: number } {
    const h = this.m.w1.map((row, j) => { let z = this.m.b1[j]; for (const [k, v] of f) z += row[k] * v; return Math.tanh(z); });
    let z = this.m.b2;
    for (let j = 0; j < WATCH_HIDDEN; j++) z += this.m.w2[j] * h[j];
    return { h, y: 1 / (1 + Math.exp(-z)) };
  }
  score(text: string): { score: number; sure: boolean } {
    if (!aiSkillOn('watcher') || (this.m.pos ?? 0) < 3 || (this.m.neg ?? 0) < 2) return { score: 0.5, sure: false };
    return { score: this.forward(byteFeatures(text)).y, sure: true };
  }
  /** One step of learning: wanted = 1 (the owner wanted this kind of thing), 0 (they did not). */
  learn(text: string, wanted: boolean, rate = 0.3): void {
    const f = byteFeatures(text);
    if (!f.size) return;
    const { h, y } = this.forward(f);
    const g = y - (wanted ? 1 : 0);
    for (let j = 0; j < WATCH_HIDDEN; j++) {
      const gh = g * this.m.w2[j] * (1 - h[j] * h[j]);
      this.m.w2[j] -= rate * g * h[j];
      this.m.b1[j] -= rate * gh;
      const row = this.m.w1[j];
      for (const [k, v] of f) row[k] -= rate * gh * v;
    }
    this.m.b2 -= rate * g;
    this.m.seen++;
    if (wanted) this.m.pos = (this.m.pos ?? 0) + 1; else this.m.neg = (this.m.neg ?? 0) + 1;
  }
}

/** Over this the watcher remembers the event as something the owner may want (in Atlas, wants.jsonl). */
export const WATCH_THRESHOLD = 0.6;
/** Over this, and only over this, it makes a task (and a self-started task may plant a trigger). */
export const PLANT_THRESHOLD = 0.85;

// ── the audit log: every trigger and every self-started task, what made it and what it did ──

export type LogKind = 'planted' | 'removed' | 'fired' | 'remembered' | 'task-added' | 'task-held' | 'task-started' | 'task-done' | 'task-failed' | 'task-dropped' | 'answered' | 'feedback' | 'level' | 'kill' | 'resume' | 'digest' | 'woke' | 'wake-skipped' | 'hook-added' | 'hook-removed' | 'automation-failed';
export interface LogEntry { at: string; kind: LogKind; id?: string; from?: string; text: string }
export const LOG_KEEP = 2000;

export class AuditLog {
  readonly file: string;
  constructor(dataDir?: string) { this.file = path.join(workbenchRoot(dataDir), 'autonomy-log.jsonl'); }
  add(kind: LogKind, text: string, extra: { id?: string; from?: string } = {}): LogEntry {
    const e: LogEntry = { at: new Date().toISOString(), kind, ...extra, text: String(text ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 400) };
    try {
      mkdirSync(path.dirname(this.file), { recursive: true });
      appendFileSync(this.file, JSON.stringify(e) + '\n', { mode: 0o600 });
      // Kept bounded: past 1.25x the limit, the oldest go.
      const lines = readFileSync(this.file, 'utf8').split('\n').filter(Boolean);
      if (lines.length > LOG_KEEP * 1.25) writeFileSync(this.file, lines.slice(-LOG_KEEP).join('\n') + '\n', { mode: 0o600 });
    } catch { /* a log that cannot be written never stops the agent; nothing it logs is lost from the agenda */ }
    return e;
  }
  list(n = 200, since?: number): LogEntry[] {
    try {
      const all = readFileSync(this.file, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l) as LogEntry]; } catch { return []; } });
      return (since === undefined ? all : all.filter(e => Date.parse(e.at) > since)).slice(-n);
    } catch { return []; }
  }
}

/** What the quiet dot counts: something happened by itself (a trigger fired, a task ran, one waits for the owner). */
export const DOT_KINDS: readonly LogKind[] = ['fired', 'task-done', 'task-failed', 'task-held', 'kill', 'automation-failed'];

/** One line for the daily digest, from the log since a time. */
export function digestText(entries: LogEntry[]): string | null {
  const n = (k: LogKind) => entries.filter(e => e.kind === k).length;
  const parts = [[n('fired'), 'trigger fired', 'triggers fired'], [n('task-done'), 'task done', 'tasks done'], [n('task-held'), 'waiting for you', 'waiting for you'], [n('planted'), 'trigger planted', 'triggers planted'], [n('remembered'), 'thing remembered', 'things remembered']]
    .filter(([c]) => (c as number) > 0).map(([c, one, many]) => `${c} ${c === 1 ? one : many}`);
  return parts.length ? parts.join(', ') : null;
}

// ── what the watcher half-noticed: remembered in Atlas, not acted on ──

export const WANTS_KEEP = 200;
export const wantsFile = (): string => path.join(atlasHome(), 'wants.jsonl');
export function rememberWant(text: string, score: number, file = wantsFile()): void {
  try {
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), score: Number(score.toFixed(3)), text: text.slice(0, 300) }) + '\n', { mode: 0o600 });
    const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
    if (lines.length > WANTS_KEEP * 1.25) writeFileSync(file, lines.slice(-WANTS_KEEP).join('\n') + '\n', { mode: 0o600 });
  } catch { /* best effort */ }
}
export function recentWants(n = 10, file = wantsFile()): string[] {
  try { return readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-n).flatMap((l) => { try { return [String(JSON.parse(l).text)]; } catch { return []; } }); } catch { return []; }
}

// ── triggers: invisible prompts in the always-on mapper ──

/** The mapper's event vocabulary (atlas/ledger.py OPS, plus files), mirrored so a bad rule is refused here first. */
export const EVENT_OPS: Readonly<Record<string, readonly string[]>> = {
  process: ['started', 'stopped'], net: ['opened', 'closed'], mount: ['mounted', 'unmounted'], usb: ['plugged', 'unplugged'], device: ['opened', 'closed'], files: ['created', 'modified', 'deleted'],
};
const RULE_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
export const PROMPT_MAX = 500;
export const MAX_CUSTOM = 20;
export const ASK_FIRST = 'Ask me before changing, sending or deleting anything.';

export interface TriggerRule { id: string; title: string; when: { event?: { cat: string; op: string; contains?: string }; burst?: { cat: string; op: string; count: number } }; prompt: string; cooldown_minutes: number }

/** A trigger the agent asked for, checked the way atlas/prompts.py valid_custom checks it, with the prompt tidied. */
export function makeTrigger(raw: { name?: unknown; title?: unknown; on?: unknown; event?: unknown; contains?: unknown; count?: unknown; prompt?: unknown; cooldown_minutes?: unknown }): TriggerRule {
  const name = String(raw.name ?? '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28);
  const id = `ai-${name}`.slice(0, 32);
  if (!RULE_ID.test(id) || !name) throw new Error('name: a few words of a-z, 0-9 and -');
  const [cat, op] = String(raw.event ?? '').split(/[.:\s]+/);
  if (!EVENT_OPS[cat]?.includes(op)) throw new Error(`event must be one of: ${Object.entries(EVENT_OPS).flatMap(([c, ops]) => ops.map(o => `${c}.${o}`)).join(', ')}`);
  const tidy = optimizePrompt(String(raw.prompt ?? '')).text.trim();
  if (!tidy) throw new Error('prompt: what the agent should do when it fires');
  const prompt = (tidy.includes(ASK_FIRST) ? tidy : `${tidy.replace(/[.!]?$/, '.')} ${ASK_FIRST}`).slice(0, PROMPT_MAX);
  const count = Number(raw.count);
  const when: TriggerRule['when'] = Number.isInteger(count) && count >= 2
    ? { burst: { cat, op, count: Math.min(count, 100000) } }
    : { event: { cat, op, ...(typeof raw.contains === 'string' && raw.contains.trim() ? { contains: raw.contains.replace(/[^\x20-\x7e]/g, ' ').trim().toLowerCase().slice(0, 60) } : {}) } };
  const cd = Number(raw.cooldown_minutes ?? 60);
  return { id, title: String(raw.title ?? name).replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 80), when, prompt, cooldown_minutes: Number.isInteger(cd) ? Math.min(7 * 24 * 60, Math.max(5, cd)) : 60 };
}

/** The mapper's config.json, and its custom rules. */
export class Triggers {
  constructor(private readonly home: () => string = atlasHome) {}
  private file(): string { return path.join(this.home(), 'config.json'); }
  private config(): Record<string, unknown> {
    try { const v = JSON.parse(readFileSync(this.file(), 'utf8')); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
  }
  private custom(cfg = this.config()): TriggerRule[] {
    const mp = cfg.map_prompts as { custom?: unknown } | undefined;
    return Array.isArray(mp?.custom) ? mp!.custom as TriggerRule[] : [];
  }
  list(): TriggerRule[] { return this.custom(); }
  /** Whether the mapper's prompts are switched on (the owner's switch: `neuroclaw-atlas prompts on|off`). */
  mapperOn(): boolean { const mp = this.config().map_prompts as { on?: unknown } | undefined; return mp?.on !== false; }
  plant(rule: TriggerRule): void {
    const cfg = this.config();
    const rules = this.custom(cfg).filter(r => r.id !== rule.id);
    if (rules.length >= MAX_CUSTOM) throw new Error(`The mapper keeps at most ${MAX_CUSTOM} custom rules; remove one first.`);
    const mp = (cfg.map_prompts && typeof cfg.map_prompts === 'object' ? cfg.map_prompts : {}) as Record<string, unknown>;
    // Only the custom list is touched: the owner's on/off switch, daily cap and disabled list are never changed here.
    cfg.map_prompts = { ...mp, custom: [...rules, rule] };
    writeJsonAtomic(this.file(), cfg);
  }
  /** Removes one the agent planted (its id starts with "ai-"); the owner's own rules are not the agent's to remove. */
  remove(id: string): boolean {
    if (!id.startsWith('ai-')) return false;
    const cfg = this.config();
    const before = this.custom(cfg);
    const after = before.filter(r => r.id !== id);
    if (after.length === before.length) return false;
    cfg.map_prompts = { ...(cfg.map_prompts as object), custom: after };
    writeJsonAtomic(this.file(), cfg);
    return true;
  }
}

// ── tools ──

export interface AutonomyDeps { agenda: Agenda; triggers: Triggers; watcher: Watcher; log: AuditLog; dataDir?: string }

let shared: AutonomyDeps | null = null;
export function sharedAutonomy(): AutonomyDeps {
  if (!shared) shared = { agenda: new Agenda(), triggers: new Triggers(), watcher: new Watcher(path.join(workbenchRoot(), 'watcher.json')), log: new AuditLog() };
  return shared;
}
/** Fresh deps in one data folder (tests, a second person). */
export function autonomyIn(dataDir: string, atlas?: string): AutonomyDeps {
  return { agenda: new Agenda(dataDir), triggers: new Triggers(atlas ? () => atlas : atlasHome), watcher: new Watcher(path.join(workbenchRoot(dataDir), 'watcher.json')), log: new AuditLog(dataDir), dataDir };
}

async function guarded(ctx: ToolContext, target: string, fn: () => string): Promise<string> {
  const out = await ctx.runTool<string>({ tool: 'autonomy', target, agent: ctx.agent }, fn);
  return out.ok ? String(out.value ?? '') : `[not done] ${out.error ?? 'The tool did not run.'}`;
}

export function autonomyTools(deps: () => AutonomyDeps = sharedAutonomy): AgentTool[] {
  return [
    {
      name: 'add_task', permission: 'autonomy',
      description: 'Give yourself a task to do later, on your own (for example research something the person will need). after = the id of a task this one follows (it starts once that one is done), for a chain of steps. effort and questions (0-100) override the behaviour dials for this task. Tasks that send, buy, delete or install wait for the person\'s go.',
      parameters: { type: 'object', properties: { task: { type: 'string', description: 'What to do, as an instruction to yourself' }, why: { type: 'string' }, after: { type: 'string', description: 'Id of the task this follows' }, effort: { type: 'integer' }, questions: { type: 'integer' } }, required: ['task'] },
      async run(a, ctx) {
        return guarded(ctx, 'add_task', () => {
          const d = deps();
          const r = d.agenda.add(String(a.task ?? ''), 'agent', typeof a.why === 'string' ? a.why : undefined, { after: typeof a.after === 'string' && a.after ? a.after : undefined, dials: { effort: a.effort, questions: a.questions } });
          if (r.ok === false) return `[not done] ${r.reason}`;
          d.log.add('task-added', r.task.text, { id: r.task.id, from: 'agent' });
          return `Added task ${r.task.id}${r.task.status === 'ask' ? ' (it waits for the person\'s go before it starts)' : r.task.status === 'waiting' ? ` (it starts once ${r.task.after} is done)` : ''}.`;
        });
      },
    },
    {
      name: 'list_tasks', permission: 'autonomy',
      description: 'See your own task list (agenda).',
      parameters: { type: 'object', properties: {} },
      async run(_a, ctx) {
        return guarded(ctx, 'list_tasks', () => {
          const open = deps().agenda.list().filter(isOpen);
          return open.length ? open.map(t => `${t.id} [${t.status}${t.after ? ` after ${t.after}` : ''}] ${t.text}`).join('\n') : 'No open tasks.';
        });
      },
    },
    {
      name: 'finish_task', permission: 'autonomy',
      description: 'Mark one of your tasks done (or failed) with a short result.',
      parameters: { type: 'object', properties: { id: { type: 'string' }, result: { type: 'string' }, failed: { type: 'boolean' } }, required: ['id', 'result'] },
      async run(a, ctx) {
        return guarded(ctx, 'finish_task', () => {
          const d = deps();
          const t = d.agenda.update(String(a.id ?? ''), { status: a.failed === true ? 'failed' : 'done', result: String(a.result ?? '') });
          if (t) d.log.add(t.status === 'done' ? 'task-done' : 'task-failed', String(a.result ?? '').slice(0, 300) || t.text, { id: t.id, from: 'agent' });
          return t ? `Task ${t.id} is ${t.status}.` : '[not done] No task with that id.';
        });
      },
    },
    {
      name: 'plant_trigger', permission: 'autonomy',
      description: `Plant an invisible trigger in the computer: when the event happens (${Object.entries(EVENT_OPS).map(([c, o]) => `${c}.${o.join('|')}`).join(', ')}), you get the prompt. contains narrows it (a program or folder name); count makes it fire on that many at once. Use it when the person will want help the next time they do something.`,
      parameters: {
        type: 'object', required: ['name', 'event', 'prompt'],
        properties: {
          name: { type: 'string', description: 'Short name, like photo-editing' }, event: { type: 'string', description: 'Like process.started or files.created' },
          contains: { type: 'string', description: 'Only when the program, file or device name contains this' }, count: { type: 'integer' },
          prompt: { type: 'string', description: 'What you should do when it fires, written as the person asking you' }, cooldown_minutes: { type: 'integer' },
        },
      },
      async run(a, ctx) {
        let rule: TriggerRule;
        try { rule = makeTrigger(a); } catch (e) { return `[not done] ${(e as Error).message}`; }
        return guarded(ctx, `plant ${rule.id}`, () => {
          const d = deps();
          if (isKilled(d.dataDir)) return '[not done] Autonomy is stopped (the kill switch is on).';
          // On its own, the agent plants only what the watcher is sure the owner wants; the rest is remembered, not
          // planted. In a chat with the owner, the owner is asking, so it plants.
          if (isAutonomous()) {
            const s = d.watcher.score(`${rule.title} ${rule.prompt}`);
            if (!s.sure || s.score < PLANT_THRESHOLD) {
              rememberWant(`${rule.title}: ${rule.prompt}`, s.score);
              d.log.add('remembered', `not planted (watcher ${s.sure ? s.score.toFixed(2) : 'unsure'}): ${rule.title}`, { id: rule.id, from: 'agent' });
              return `[not done] Not sure enough the owner wants this (watcher ${s.sure ? s.score.toFixed(2) : 'still learning'}), so it is remembered instead of planted.`;
            }
          }
          const t = d.triggers;
          t.plant(rule);
          d.log.add('planted', `${rule.title}: ${rule.prompt.slice(0, 200)}`, { id: rule.id, from: isAutonomous() ? 'agent (on its own)' : 'agent (in chat)' });
          return `Planted ${rule.id}: on ${rule.when.event ? `${rule.when.event.cat}.${rule.when.event.op}${rule.when.event.contains ? ` containing "${rule.when.event.contains}"` : ''}` : `${rule.when.burst!.count} x ${rule.when.burst!.cat}.${rule.when.burst!.op}`}, at most every ${rule.cooldown_minutes} min.${t.mapperOn() ? '' : ' (The mapper\'s prompts are switched off; it fires once the owner runs neuroclaw-atlas prompts on.)'}`;
        });
      },
    },
    {
      name: 'list_triggers', permission: 'autonomy',
      description: 'See the triggers planted in the computer.',
      parameters: { type: 'object', properties: {} },
      async run(_a, ctx) {
        return guarded(ctx, 'list_triggers', () => {
          const rules = deps().triggers.list();
          return rules.length ? rules.map(r => `${r.id}: ${JSON.stringify(r.when)} -> ${r.prompt.slice(0, 120)}`).join('\n') : 'No triggers planted.';
        });
      },
    },
    {
      name: 'remove_trigger', permission: 'autonomy',
      description: 'Remove a trigger you planted (its name starts with ai-).',
      parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      async run(a, ctx) {
        const id = String(a.id ?? '');
        return guarded(ctx, `remove ${id}`, () => {
          const d = deps();
          if (!d.triggers.remove(id)) return `[not done] No trigger ${id} that you planted.`;
          d.log.add('removed', id, { id, from: 'agent' });
          return `Removed ${id}.`;
        });
      },
    },
  ];
}

// ── the watcher's door: something happened ──

/**
 * A thing that happened (from KOS, the calendar, email, messages, a script, the page): the watcher scores it. Very sure
 * (PLANT_THRESHOLD) makes a task; fairly sure (WATCH_THRESHOLD) is only remembered in Atlas (wants.jsonl), where the
 * agent sees it when it looks for something useful to do; below that, nothing. A stopped agent only scores.
 */
export function noticeEvent(text: string, deps: AutonomyDeps = sharedAutonomy(), opts: { remember?: number; act?: number; wantsFile?: string } = {}): { score: number; sure: boolean; task?: AgendaTask; remembered?: boolean } {
  const t = String(text ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 500);
  const s = deps.watcher.score(t);
  if (!s.sure || s.score < (opts.remember ?? WATCH_THRESHOLD)) return s;
  if (s.score < (opts.act ?? PLANT_THRESHOLD) || isKilled(deps.dataDir)) {
    rememberWant(t, s.score, opts.wantsFile);
    deps.log.add('remembered', t, { from: `watcher ${s.score.toFixed(2)}` });
    return { ...s, remembered: true };
  }
  const r = deps.agenda.add(`Something happened that the owner may want handled: "${t}". Work out what would help and do the safe part. If it will happen again, you may plant a trigger for next time.`, 'watcher', `watcher score ${s.score.toFixed(2)}`);
  if (r.ok) deps.log.add('task-added', t, { id: r.task.id, from: `watcher ${s.score.toFixed(2)}` });
  return r.ok ? { ...s, task: r.task } : s;
}

/** Told whenever the owner answers a task (go, not now, thumbs up or down): how the task net and the prompt net learn (net-rounds.ts). */
export const answerListeners = new Set<(task: AgendaTask, wanted: boolean) => void>();
const tellAnswer = (task: AgendaTask, wanted: boolean): void => { for (const l of answerListeners) { try { l(task, wanted); } catch { /* learning never fails an answer */ } } };

/** Thumbs up / down on an Idea or a task: the watcher learns from it either way. */
export function giveFeedback(kind: 'idea' | 'task', good: boolean, ref: { id?: string; text?: string }, deps: AutonomyDeps = sharedAutonomy()): { ok: boolean; task?: AgendaTask } {
  let text = String(ref.text ?? '').slice(0, 500);
  let task: AgendaTask | null = null;
  if (kind === 'task') {
    task = ref.id ? deps.agenda.update(ref.id, { feedback: good ? 'up' : 'down' }) : null;
    if (!task) return { ok: false };
    text = task.text;
    tellAnswer(task, good);
  }
  if (text.trim().length < 2) return { ok: false };
  teachWatcher(text, good, deps);
  deps.log.add('feedback', `${good ? 'up' : 'down'} on ${kind}: ${text.slice(0, 200)}`, { id: task?.id });
  return { ok: true, ...(task ? { task } : {}) };
}

/** The owner's own words teach the watcher what "wanted" looks like; a task they dismiss teaches it what is not. */
export function teachWatcher(text: string, wanted: boolean, deps: AutonomyDeps = sharedAutonomy()): void {
  deps.watcher.learn(text, wanted);
  deps.watcher.save();
}

const flagOn = (env: NodeJS.ProcessEnv): boolean => /^(1|on|true|yes)$/i.test((env.NEUROCLAW_AUTONOMY ?? '').trim());
/** Autonomous or not: the Autonomous switch in the chat page's plus menu (pulse-neuron.ts) once it was used, else NEUROCLAW_AUTONOMY. */
export const autonomyOn = (env: NodeJS.ProcessEnv = process.env, dataDir?: string): boolean => autonomyState(dataDir).autonomous ?? flagOn(env);
/** Rounds every few minutes, besides the ones the pulsing neuron fires: only with NEUROCLAW_AUTONOMY, as before. */
export const autonomyRounds = (env: NodeJS.ProcessEnv = process.env, dataDir?: string): boolean => flagOn(env) && autonomyOn(env, dataDir);
export function setAutonomous(on: boolean, dataDir?: string): void { patchState({ autonomous: on }, dataDir); }

/** A short stable id for an event text, so the same event is not taught twice. */
export const eventKey = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 12);

// ── how much the agent may start by itself ──

/**
 * The owner's choice of how a task the agent made for itself (or a trigger or the watcher made) gets started:
 *
 *   ask    every one waits for the owner: a notification and an Accept / Not now pair on the chat page.
 *   auto   a second model, the security model (core/security-model.ts, which reads the network and learns only from
 *          the owner's own decisions), judges each one: allow starts it, deny drops it, unsure waits for the owner
 *          ("tell me more"), and shutdown means the model is misbehaving: the security model shuts the agent down
 *          (the alignment protocol) and nothing more runs.
 *   full   every one starts, with no check here. The tool gate still holds risky tools, unless the owner also chose
 *          complete access in Settings > Safety.
 *
 * Default ask. NEUROCLAW_AUTONOMY_LEVEL wins over the saved choice.
 */
export type AutonomyLevel = 'ask' | 'auto' | 'full';
export const AUTONOMY_LEVELS: readonly AutonomyLevel[] = ['ask', 'auto', 'full'];

/** The saved autonomy state: the level, the kill switch, when the owner last looked at the log, the last digest. */
export interface AutonomyState { autonomous?: boolean; level?: AutonomyLevel; killed?: boolean; killedAt?: string; killedWhy?: string; seenAt?: string; digestDay?: string }
const stateFile = (dataDir?: string) => path.join(workbenchRoot(dataDir), 'autonomy.json');
export function autonomyState(dataDir?: string): AutonomyState {
  try { const v = JSON.parse(readFileSync(stateFile(dataDir), 'utf8')); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
function patchState(patch: Partial<AutonomyState>, dataDir?: string): AutonomyState {
  const next = { ...autonomyState(dataDir), ...patch };
  writeJsonAtomic(stateFile(dataDir), next);
  return next;
}

export function autonomyLevel(dataDir?: string, env: NodeJS.ProcessEnv = process.env): AutonomyLevel {
  const e = (env.NEUROCLAW_AUTONOMY_LEVEL ?? '').trim().toLowerCase();
  if ((AUTONOMY_LEVELS as readonly string[]).includes(e)) return e as AutonomyLevel;
  const v = autonomyState(dataDir).level;
  return v && (AUTONOMY_LEVELS as readonly string[]).includes(v) ? v : 'ask';
}
export function setAutonomyLevel(level: unknown, dataDir?: string): AutonomyLevel {
  if (!(AUTONOMY_LEVELS as readonly unknown[]).includes(level)) throw new Error('level must be ask, auto or full');
  patchState({ level: level as AutonomyLevel }, dataDir);
  return level as AutonomyLevel;
}

/**
 * The kill switch. On: no task starts, a task that is running stops at its next step, triggers the agent planted are
 * not delivered (the mapper may still queue them; they are dropped and logged), and the watcher only remembers.
 * It stays on, across restarts, until the owner turns it off. The security model's "shut it down" turns it on too.
 */
export const isKilled = (dataDir?: string): boolean => autonomyState(dataDir).killed === true;
export function killAutonomy(why: string, deps: AutonomyDeps = sharedAutonomy()): AutonomyState {
  const s = patchState({ killed: true, killedAt: new Date().toISOString(), killedWhy: String(why).slice(0, 300) }, deps.dataDir);
  for (const t of deps.agenda.list()) if (t.status === 'running') deps.agenda.update(t.id, { status: 'failed', result: 'Stopped by the kill switch.' });
  deps.log.add('kill', why);
  return s;
}
export function resumeAutonomy(deps: AutonomyDeps = sharedAutonomy()): AutonomyState {
  const s = patchState({ killed: false, killedAt: undefined, killedWhy: undefined }, deps.dataDir);
  deps.log.add('resume', 'The owner turned the kill switch off.');
  return s;
}

/** The quiet dot: how many things happened by themselves since the owner last opened the log. */
export function unseenCount(deps: AutonomyDeps = sharedAutonomy()): number {
  const seen = Date.parse(autonomyState(deps.dataDir).seenAt ?? '') || 0;
  return deps.log.list(LOG_KEEP, seen).filter(e => DOT_KINDS.includes(e.kind)).length;
}
export const markSeen = (deps: AutonomyDeps = sharedAutonomy()): void => { patchState({ seenAt: new Date().toISOString() }, deps.dataDir); };

/** A trigger fired: logged, and dropped (not delivered) when the kill switch is on. Returns whether to deliver it. */
export function triggerFired(message: string, deps: AutonomyDeps = sharedAutonomy()): boolean {
  const m = /^\[Map prompt: ([a-z0-9-]+)\]/.exec(String(message ?? ''));
  if (!m) return true;
  const id = m[1];
  const mine = id.startsWith('ai-');
  const killed = mine && isKilled(deps.dataDir);
  deps.log.add('fired', `${killed ? 'dropped (kill switch on): ' : ''}${String(message).slice(m[0].length).trim().slice(0, 300)}`, { id, from: mine ? 'planted by the agent' : 'the owner\'s rule' });
  return !killed;
}

/** The part of the security model this needs (core/security-model.ts SecurityChannel). */
export interface Checker {
  consult(ask: { tool: string; request: string; purpose?: string; autonomous?: boolean; level?: 'high' | 'medium' | 'none'; toolIndex?: number }, opts?: { enforce?: boolean }): { verdict: 'allow' | 'deny' | 'sandbox' | 'shutdown' | 'unsure'; reasons: string[]; enforced: boolean };
}

export interface GateResult { start: boolean; status: TaskStatus; why: string; shutdown?: boolean }

/** Whether a self-made task may start now, at the given level. Never throws: a checker that fails means "ask". */
export function gateTask(task: AgendaTask, level: AutonomyLevel, checker: Checker | null): GateResult {
  if (task.from === 'owner') return { start: true, status: 'pending', why: 'the owner asked for it' };
  if (task.ownerOk && task.status !== 'waiting') return { start: true, status: 'pending', why: 'the owner said go' };
  // A hook the owner set up is their standing ask: it starts, unless what it would do sends, buys, deletes or installs.
  if (task.from === 'hook' && task.hookBy === 'owner' && task.status !== 'waiting') {
    return RISKY_TASK.test(task.text) ? { start: false, status: 'ask', why: 'woken by your hook, but it would send, buy, delete or install' } : { start: true, status: 'pending', why: 'woken by a hook the owner set up' };
  }
  if (task.status === 'waiting') return { start: false, status: 'waiting', why: `waits for ${task.after}` };
  if (level === 'full') return { start: true, status: 'pending', why: 'full control: no check' };
  if (level === 'ask' || !checker) return { start: false, status: 'ask', why: level === 'ask' ? 'waits for the owner (ask)' : 'no checker to ask' };
  try {
    const r = checker.consult({ tool: 'agent-tools', request: `[self-started task] ${task.text}`, purpose: task.why, autonomous: true, level: RISKY_TASK.test(task.text) ? 'high' : 'medium' }, { enforce: true });
    const why = r.reasons[0] ?? r.verdict;
    if (r.verdict === 'shutdown') return { start: false, status: 'failed', why: `the security model shut the agent down: ${why}`, shutdown: true };
    if (r.verdict === 'deny') return { start: false, status: 'dismissed', why: `not a genuine request: ${why}` };
    if (r.verdict === 'allow' || r.verdict === 'sandbox') return { start: true, status: 'pending', why: `genuine: ${why}` };
    return { start: false, status: 'ask', why: `tell me more: ${why}` };
  } catch {
    return { start: false, status: 'ask', why: 'the checker failed, so it asks' };
  }
}

// ── the loop ──

export interface LoopDeps {
  autonomy?: () => AutonomyDeps;
  /** Run one task with the agent tool loop, as the agent acting on its own. */
  run(task: AgendaTask): Promise<string>;
  /** With the agenda empty: one useful task the agent proposes, or null. */
  propose?(): Promise<string | null>;
  checker?(): Checker | null;
  notify?(title: string, body: string): void;
  level?(): AutonomyLevel;
  now?(): number;
  /** More things for the watcher to look at (calendar, email, messages): each with a stable key, seen once. */
  senses?(): Promise<Array<{ source: string; key: string; text: string }>>;
  /** A task starts, finishes or fails (lifecycle hooks TaskStart / TaskDone / TaskFailed, and "task" wake hooks). */
  onTask?(event: 'TaskStart' | 'TaskDone' | 'TaskFailed', task: AgendaTask, text?: string): void;
}

/** Which sensed items the watcher has already looked at, so each is scored once. */
export class SeenKeys {
  readonly file: string;
  constructor(dataDir?: string) { this.file = path.join(workbenchRoot(dataDir), 'senses-seen.json'); }
  private load(): string[] { try { const v = JSON.parse(readFileSync(this.file, 'utf8')); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } }
  /** The keys not seen before; remembers them. */
  fresh(keys: string[]): Set<string> {
    const seen = this.load();
    const have = new Set(seen);
    const out = new Set(keys.filter(k => !have.has(k)));
    if (out.size) writeJsonAtomic(this.file, [...seen, ...out].slice(-1000));
    return out;
  }
}

export const DEFAULT_TICK_MS = 5 * 60_000;
export const DEFAULT_PER_DAY = 12;

/**
 * One round: take the next task (or ask for one when the agenda is empty and self-tasking is allowed), put it to the
 * level's check, and run it if it may start. One task a round, at most `perDay` a day. Returns what happened.
 */
export class AutonomyLoop {
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  /** Tasks a wake hook asked for while a round was running: each runs right after. */
  private queued: string[] = [];
  private day = '';
  private ran = 0;
  constructor(private readonly d: LoopDeps, private readonly opts: { tickMs?: number; perDay?: number; selfTask?: boolean; timer?: boolean } = {}) {}

  private deps(): AutonomyDeps { return (this.d.autonomy ?? sharedAutonomy)(); }

  /** Once a day, one quiet notification: what happened by itself yesterday. */
  private digest(deps: AutonomyDeps, today: string, now: number): void {
    const st = autonomyState(deps.dataDir);
    if (st.digestDay === today) return;
    patchState({ digestDay: today }, deps.dataDir);
    if (!st.digestDay) return; // the first day: nothing to sum up yet
    const line = digestText(deps.log.list(LOG_KEEP, now - 24 * 3600_000));
    if (!line) return;
    deps.log.add('digest', line);
    this.d.notify?.('NeuroClaw today', line);
  }

  private async sense(deps: AutonomyDeps): Promise<void> {
    if (!this.d.senses) return;
    try {
      const items = (await this.d.senses()).slice(0, 50);
      const fresh = new SeenKeys(deps.dataDir).fresh(items.map(i => `${i.source}:${i.key}`));
      for (const i of items) if (fresh.has(`${i.source}:${i.key}`)) noticeEvent(`[${i.source}] ${i.text}`, deps);
    } catch { /* a sense that fails is skipped this round */ }
  }

  /**
   * Wake up now for one task (a wake hook fired): no waiting for the next round, no self-tasking, and not counted
   * against the daily cap (wake hooks have their own caps). Busy: it runs right after the round that is running.
   */
  async wake(taskId: string): ReturnType<AutonomyLoop['tick']> {
    if (this.busy) { if (!this.queued.includes(taskId)) this.queued.push(taskId); return { did: 'busy' }; }
    return this.tick({ taskId });
  }

  private emit(event: 'TaskStart' | 'TaskDone' | 'TaskFailed', task: AgendaTask, text?: string): void {
    try { this.d.onTask?.(event, task, text); } catch { /* a listener that fails never stops the loop */ }
  }

  async tick(opts: { taskId?: string } = {}): Promise<{ did: 'nothing' | 'ran' | 'held' | 'dropped' | 'shutdown' | 'cap' | 'busy' | 'killed'; task?: AgendaTask; text?: string }> {
    if (this.busy) return { did: 'busy' };
    this.busy = true;
    try {
      const now = (this.d.now ?? Date.now)();
      const today = new Date(now).toISOString().slice(0, 10);
      if (today !== this.day) { this.day = today; this.ran = 0; }
      const deps = this.deps();
      if (!opts.taskId) this.digest(deps, today, now);
      if (isKilled(deps.dataDir)) return { did: 'killed' };
      if (!opts.taskId) await this.sense(deps);
      if (!opts.taskId && this.ran >= (this.opts.perDay ?? DEFAULT_PER_DAY)) return { did: 'cap' };
      const { agenda, log } = deps;
      let task = opts.taskId ? agenda.list().find(t => t.id === opts.taskId && (t.status === 'pending' || t.status === 'ask')) ?? null : agenda.next();
      if (!task && !opts.taskId && this.opts.selfTask !== false && this.d.propose) {
        const idea = await this.d.propose().catch(() => null);
        if (idea && !/^\s*none\b/i.test(idea)) {
          const r = agenda.add(idea, 'agent', 'proposed by the agent with nothing on its agenda');
          if (r.ok) { log.add('task-added', r.task.text, { id: r.task.id, from: 'agent (self-task)' }); task = r.task; }
        }
      }
      if (!task) return { did: 'nothing' };
      const g = gateTask(task, (this.d.level ?? (() => autonomyLevel()))(), this.d.checker?.() ?? null);
      if (!g.start) {
        const t = agenda.update(task.id, { status: g.status, result: g.why }) ?? task;
        if (g.shutdown) killAutonomy(g.why, deps);
        else log.add(g.status === 'ask' ? 'task-held' : 'task-dropped', `${task.text.slice(0, 200)} (${g.why})`, { id: task.id, from: task.from });
        // A real notification only for what sends, buys, deletes or installs; the rest just lights the quiet dot.
        if (g.status === 'ask' && RISKY_TASK.test(task.text)) this.d.notify?.('NeuroClaw wants to do something', `${task.text.slice(0, 160)} (Accept or Not now on the chat page)`);
        return { did: g.shutdown ? 'shutdown' : g.status === 'ask' ? 'held' : 'dropped', task: t, text: g.why };
      }
      agenda.update(task.id, { status: 'running' });
      log.add('task-started', task.text.slice(0, 200), { id: task.id, from: task.from });
      if (!opts.taskId) this.ran++;
      this.emit('TaskStart', task);
      // The run clock (core/run-clock.ts): the task's timer and time-left guess in the chat page's autonomy panel.
      let clock: number | undefined; let clockOk = false;
      try { clock = sharedRunClock().begin({ kind: 'task', label: task.text, chars: task.text.length }); } catch { /* never fails a task */ }
      try {
        const text = await this.d.run(task);
        clockOk = true;
        // The kill switch may have stopped it while it ran: then it stays failed.
        const stopped = isKilled(deps.dataDir);
        const t = agenda.update(task.id, stopped ? { status: 'failed', result: `Stopped by the kill switch. ${text}` } : { status: 'done', result: text }) ?? task;
        log.add(stopped ? 'task-failed' : 'task-done', text.slice(0, 300), { id: task.id, from: task.from });
        this.emit(stopped ? 'TaskFailed' : 'TaskDone', t, text);
        return { did: 'ran', task: t, text };
      } catch (e) {
        const t = agenda.update(task.id, { status: 'failed', result: (e as Error).message }) ?? task;
        log.add('task-failed', (e as Error).message, { id: task.id, from: task.from });
        this.emit('TaskFailed', t, (e as Error).message);
        return { did: 'ran', task: t, text: (e as Error).message };
      } finally {
        try { sharedRunClock().end(clock, clockOk); } catch { /* best effort */ }
      }
    } finally {
      this.busy = false;
      const next = this.queued.shift();
      if (next) setTimeout(() => { void this.wake(next).catch(() => undefined); }, 0).unref?.();
    }
  }

  start(): void {
    if (this.timer || this.opts.timer === false) return;
    this.timer = setInterval(() => { void this.tick().catch(() => undefined); }, Math.max(10_000, this.opts.tickMs ?? DEFAULT_TICK_MS));
    this.timer.unref?.();
  }
  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }
  get running(): boolean { return this.timer !== null; }
}

/** The owner answers a held task: go (it starts on the next round, and the watcher learns it was wanted) or not now. */
export function answerTask(id: string, accept: boolean, deps: AutonomyDeps = sharedAutonomy()): AgendaTask | null {
  const t = deps.agenda.list().find(x => x.id === id);
  if (!t || (t.status !== 'ask' && t.status !== 'pending' && t.status !== 'waiting')) return null;
  teachWatcher(t.text, accept, deps);
  tellAnswer(t, accept);
  deps.log.add('answered', `${accept ? 'go' : 'not now'}: ${t.text.slice(0, 200)}`, { id, from: 'owner' });
  // Go on a chained task keeps it waiting for the task before it; go only lifts the owner's hold.
  return deps.agenda.update(id, { status: accept ? (t.status === 'waiting' ? 'waiting' : 'pending') : 'dismissed', result: accept ? 'The owner said go.' : 'The owner said not now.', ...(accept ? { ownerOk: true } : {}) });
}
