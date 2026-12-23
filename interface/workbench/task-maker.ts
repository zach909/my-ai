/**
 * The task maker: the prompt optimizer as a net skill that runs by itself in the background, the way the always-on
 * mapper does (atlas/prompts.py). It reads what the owner said in their chats, finds the jobs left open ("I still need
 * to find out which bike to get"), writes each one as a clear prompt, and puts it on the AI's task list.
 *
 *   saved chats --(new sentences)--> the task net (core/task-net.ts) --(a written task)--> the agenda (autonomy.ts)
 *
 * Built like the mapper's prompts, for the same reasons:
 *
 *   - On by default, and the owner's to stop: the switch in the "The AI on its own" panel, or NEUROCLAW_TASK_NET=0.
 *     The stop switch for everything (the kill switch) stops it too.
 *   - It only asks. A task goes through the same level as any other the AI made for itself: "ask" (the default) shows
 *     it with Accept / Not now and nothing runs before Accept. Its tools still go through the tool gate.
 *   - Bounded. At most PER_DAY tasks a day and WAITING_MAX waiting for an answer; a sentence makes a task once, ever.
 *   - Only news. The first look records where the chats are and reads nothing before that; anything older than a day is
 *     dropped. A minute in which no chat changed costs one stat a chat file and writes nothing.
 *   - Out of the way. It waits until no chat has changed for QUIET_MS, so it never competes with a reply.
 *   - Private. Incognito chats are never saved, so it cannot see them; hidden and locked chats are skipped, and so is a
 *     message that looks like it holds a password or key. Nothing leaves the computer.
 *
 * It learns: Accept (or thumbs up) teaches the net that the sentence was a job, Not now (or thumbs down) that it was
 * not. A retrained net replaces the one in use only if it does at least as well on TASK_EXAM.
 *
 * Node built-ins and this repository's own modules only.
 */
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from '../../models && skills/core/atomic-write.js';
import type { ChatThread } from '../../models && skills/core/chat-history-store.js';
import { looksLikeSecret } from '../../models && skills/core/engine-chooser.js';
import { aiSkillOn } from '../../models && skills/core/ai-skill-switch.js';
import { JOB_KINDS, TaskNet, sentencesOf, writeTask, type JobKind, type Label, type Lesson } from '../../models && skills/core/task-net.js';
import { TASK_EXAM } from '../../models && skills/core/task-net-data.js';
import { answerListeners, eventKey, isKilled, sharedAutonomy, type AgendaTask, type AutonomyDeps } from './autonomy.js';
import { workbenchRoot } from './paths.js';

export const PER_DAY = 6;
export const WAITING_MAX = 3;
export const QUIET_MS = 2 * 60_000;
/** Someone who never stops chatting is still read, this long after they said it. */
export const WAIT_MAX_MS = 30 * 60_000;
export const STALE_MS = 24 * 3600_000;
export const TICK_MS = 60_000;
const SEEN_KEEP = 1000;
const LESSONS_KEEP = 300;

export const taskNetAllowed = (env: NodeJS.ProcessEnv = process.env): boolean => !/^(0|off|false|no)$/i.test((env.NEUROCLAW_TASK_NET ?? '').trim());

/** Where the owner's words come from: core/chat-history-store.ts ChatHistoryStore. */
export interface ChatSourceStore { lastChange(): number; changedSince(since: number): ChatThread[] }

interface MakerState { on?: boolean; cursor?: number; day?: string; today?: number; read?: number; made?: number; seen?: string[] }

export class TaskMaker {
  private net: TaskNet | null = null;
  private stale = false;
  private busy = false;
  private timer: NodeJS.Timeout | null = null;
  private readonly listener = (task: AgendaTask, wanted: boolean): void => this.learn(task, wanted);

  constructor(private readonly d: {
    chats: () => ChatSourceStore;
    /** Put a new task to the autonomy level: held for the owner, checked, or started (AutonomyLoop.wake). */
    offer: (task: AgendaTask) => unknown;
    autonomy?: () => AutonomyDeps;
    now?: () => number;
  }) {}

  private deps(): AutonomyDeps { return (this.d.autonomy ?? sharedAutonomy)(); }
  private now(): number { return (this.d.now ?? Date.now)(); }
  private file(name: string): string { return path.join(workbenchRoot(this.deps().dataDir), name); }
  private state(): MakerState { try { const v = JSON.parse(readFileSync(this.file('task-net.json'), 'utf8')); return v && typeof v === 'object' ? v : {}; } catch { return {}; } }
  private save(s: MakerState): void { mkdirSync(path.dirname(this.file('task-net.json')), { recursive: true }); writeJsonAtomic(this.file('task-net.json'), s); }

  /** The owner's switch. Turning it on starts from now: nothing said while it was off is read. */
  setOn(on: boolean): void { this.save({ ...this.state(), on, ...(on ? { cursor: this.now() } : {}) }); }
  get on(): boolean { return taskNetAllowed() && aiSkillOn('tasks') && this.state().on !== false; }

  status(): { on: boolean; allowed: boolean; read: number; made: number; lessons: number } {
    const s = this.state();
    return { on: this.on, allowed: taskNetAllowed() && aiSkillOn('tasks'), read: s.read ?? 0, made: s.made ?? 0, lessons: this.lessons().length };
  }

  // ── learning ──

  private lessons(): Lesson[] {
    try {
      return readFileSync(this.file('task-lessons.jsonl'), 'utf8').split('\n').filter(Boolean).slice(-LESSONS_KEEP).flatMap((l): Lesson[] => {
        try { const v = JSON.parse(l) as { text?: unknown; label?: unknown }; return typeof v.text === 'string' && (v.label === 'none' || (JOB_KINDS as readonly unknown[]).includes(v.label)) ? [[v.text, v.label as Label, 3]] : []; } catch { return []; }
      });
    } catch { return []; }
  }

  /** The owner answered one of this net's tasks. */
  learn(task: AgendaTask, wanted: boolean): void {
    if (task.from !== 'optimizer' || !task.said) return;
    const kind = JOB_KINDS.find(k => task.why?.startsWith(`${k}:`));
    if (!kind) return;
    appendFileSync(this.file('task-lessons.jsonl'), JSON.stringify({ text: task.said, label: wanted ? kind : 'none', at: this.now() }) + '\n', { mode: 0o600 });
    this.stale = true;
  }

  private async model(): Promise<TaskNet> {
    if (this.net && !this.stale) return this.net;
    this.stale = false;
    // The last answer about a sentence is the one that counts.
    const lessons = [...new Map(this.lessons().map(l => [l[0], l])).values()];
    const base = this.net ?? await TaskNet.trained();
    if (lessons.length) {
      const next = await TaskNet.trained(lessons);
      this.net = next.right(TASK_EXAM) >= base.right(TASK_EXAM) ? next : base;
    } else this.net = base;
    return this.net;
  }

  // ── one look ──

  async tick(): Promise<AgendaTask[]> {
    if (this.busy || !this.on || isKilled(this.deps().dataDir)) return [];
    this.busy = true;
    try { return await this.look(); } finally { this.busy = false; }
  }

  private async look(): Promise<AgendaTask[]> {
    const now = this.now();
    const s = this.state();
    if (s.cursor === undefined) { this.save({ ...s, cursor: now }); return []; }
    const chats = this.d.chats();
    const changed = chats.lastChange();
    if (changed <= s.cursor) return [];

    const since = Math.max(s.cursor, now - STALE_MS);
    const said = chats.changedSince(s.cursor).flatMap(t => {
      const mine = t.messages.filter(m => m.role === 'user' && typeof m.content === 'string');
      return mine.map((m, i) => ({ at: Number(m.timestamp) || 0, text: m.content, before: mine[i - 1]?.content ?? '' }));
    }).filter(m => m.at > since && m.at <= now).sort((a, b) => a.at - b.at);
    if (!said.length) {
      // A reply, a pin or a rename. Moved on only once it is quiet, in case the message itself is still being saved.
      if (now - changed >= QUIET_MS) this.save({ ...s, cursor: changed });
      return [];
    }
    if (now - changed < QUIET_MS && now - said[0].at < WAIT_MAX_MS) return [];

    const { agenda, log } = this.deps();
    const today = new Date(now).toISOString().slice(0, 10);
    let count = s.day === today ? s.today ?? 0 : 0;
    let waiting = agenda.list().filter(t => t.from === 'optimizer' && (t.status === 'ask' || t.status === 'pending')).length;
    const seen = new Set(s.seen ?? []);
    const net = await this.model();
    const made: AgendaTask[] = [];
    let cursor = s.cursor, read = 0;

    messages: for (const m of said) {
      const lines = m.text.startsWith('[') || looksLikeSecret(m.text) ? [] : sentencesOf(m.text);
      for (let i = 0; i < lines.length; i++) {
        const key = eventKey(lines[i].toLowerCase());
        if (seen.has(key)) continue;
        const g = net.guess(lines[i]);
        if (g.job) {
          // Full for now: this message waits for a later look (until it is a day old).
          if (count >= PER_DAY || waiting >= WAITING_MAX) break messages;
          const w = writeTask(lines[i], g.kind, i > 0 ? lines[i - 1] : looksLikeSecret(m.before) ? '' : m.before);
          const r = agenda.add(w.text, 'optimizer', `${g.kind}: from what you said (${Math.round(g.p * 100)}% sure)`, { title: w.title, said: lines[i] });
          if (r.ok) {
            made.push(r.task); count++; waiting++;
            log.add('task-added', w.title, { id: r.task.id, from: `prompt optimizer ${g.p.toFixed(2)}` });
          }
        }
        seen.add(key); read++;
      }
      cursor = m.at;
    }
    if (cursor === said[said.length - 1].at) cursor = Math.max(cursor, now - changed >= QUIET_MS ? changed : cursor);
    // The owner may have flipped the switch while the net trained: only this look's own numbers are written.
    this.save({ ...this.state(), cursor, day: today, today: count, read: (s.read ?? 0) + read, made: (s.made ?? 0) + made.length, seen: [...seen].slice(-SEEN_KEEP) });
    for (const t of made) { try { await this.d.offer(t); } catch { /* it stays on the list */ } }
    return made;
  }

  start(each: (run: () => Promise<void>) => Promise<unknown> = run => run(), tickMs = TICK_MS): void {
    if (this.timer) return;
    answerListeners.add(this.listener);
    const look = () => { void each(async () => { await this.tick(); }).catch(() => undefined); };
    look();
    this.timer = setInterval(look, tickMs);
    this.timer.unref?.();
  }
  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = null; answerListeners.delete(this.listener); }
}

let shared: TaskMaker | null = null;
/** The app's task maker, made and started by the server. */
export function startTaskMaker(d: ConstructorParameters<typeof TaskMaker>[0], each?: (run: () => Promise<void>) => Promise<unknown>): TaskMaker {
  if (!shared) shared = new TaskMaker(d);
  shared.start(each, Number(process.env.NEUROCLAW_TASK_NET_TICK_MS) || TICK_MS);
  return shared;
}
export const taskMaker = (): TaskMaker | null => shared;
export type { JobKind };
