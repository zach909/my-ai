/**
 * What the two background nets that prompt the AI have in common: the task maker (task-maker.ts: jobs in what the owner
 * said) and the agent prompter (agent-prompter.ts: how the agent's own work ended). Built like the mapper's prompts
 * (atlas/prompts.py), for the same reasons:
 *
 *   - On by default, and the owner's to stop: a switch in the "The AI on its own" panel, an environment setting, and
 *     the net's switch on /net-skills. The stop switch for everything (the kill switch) stops them too.
 *   - They only ask. What they make goes through the same level as any other task the AI made for itself: "ask" (the
 *     default) shows it with Accept / Not now and nothing runs before Accept. Its tools still go through the tool gate.
 *   - Bounded. At most PER_DAY a day and WAITING_MAX waiting for an answer, each; a sentence is used once, ever.
 *   - Only news. The first look records where things are and reads nothing before that; anything older than a day is
 *     dropped. A minute in which nothing changed costs a few stat() calls and writes nothing.
 *
 * They learn: Accept (or thumbs up) teaches the net that the sentence was a job, Not now (or thumbs down) that it was
 * not. A retrained net replaces the one in use only if it does at least as well on its exam.
 *
 * Node built-ins and this repository's own modules only.
 */
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from '../../models && skills/core/atomic-write.js';
import type { NetLesson, SentenceNet } from '../../models && skills/core/task-net.js';
import { answerListeners, isKilled, sharedAutonomy, type AgendaTask, type AutonomyDeps } from './autonomy.js';
import { workbenchRoot } from './paths.js';

export const PER_DAY = 6;
export const WAITING_MAX = 3;
export const QUIET_MS = 2 * 60_000;
export const STALE_MS = 24 * 3600_000;
export const TICK_MS = 60_000;
const SEEN_KEEP = 1000;
const LESSONS_KEEP = 300;

export interface RoundState { on?: boolean; cursor?: number; day?: string; today?: number; read?: number; made?: number; seen?: string[] }

export interface RoundsDeps {
  /** Put a new task to the autonomy level: held for the owner, checked, or started (AutonomyLoop.wake). */
  offer: (task: AgendaTask) => unknown;
  autonomy?: () => AutonomyDeps;
  now?: () => number;
}

export interface RoundsNet<K extends string> {
  /** Whose tasks these are on the agenda. */
  from: AgendaTask['from'];
  /** <name>-net.json holds the state, <name>-lessons.jsonl the owner's answers. */
  name: string;
  /** The environment setting and the /net-skills switch, together. */
  allowed: () => boolean;
  kinds: readonly K[];
  exam: ReadonlyArray<readonly [string, K | 'none']>;
  train: (extra: NetLesson<K>[]) => Promise<SentenceNet<K>>;
}

export abstract class NetRounds<K extends string, D extends RoundsDeps = RoundsDeps> {
  private net: SentenceNet<K> | null = null;
  private stale = false;
  private busy = false;
  private timer: NodeJS.Timeout | null = null;
  private readonly listener = (task: AgendaTask, wanted: boolean): void => this.learn(task, wanted);

  constructor(protected readonly d: D, private readonly n: RoundsNet<K>) {}

  protected deps(): AutonomyDeps { return (this.d.autonomy ?? sharedAutonomy)(); }
  protected now(): number { return (this.d.now ?? Date.now)(); }
  private file(name: string): string { return path.join(workbenchRoot(this.deps().dataDir), name); }
  protected state(): RoundState { try { const v = JSON.parse(readFileSync(this.file(`${this.n.name}-net.json`), 'utf8')); return v && typeof v === 'object' ? v : {}; } catch { return {}; } }
  protected save(s: RoundState): void { const f = this.file(`${this.n.name}-net.json`); mkdirSync(path.dirname(f), { recursive: true }); writeJsonAtomic(f, s); }

  /** The owner's switch. Turning it on starts from now: nothing from while it was off is read. */
  setOn(on: boolean): void { this.save({ ...this.state(), on, ...(on ? { cursor: this.now() } : {}) }); }
  get on(): boolean { return this.n.allowed() && this.state().on !== false; }

  status(): { on: boolean; allowed: boolean; read: number; made: number; lessons: number } {
    const s = this.state();
    return { on: this.on, allowed: this.n.allowed(), read: s.read ?? 0, made: s.made ?? 0, lessons: this.lessons().length };
  }

  // ── learning ──

  private lessons(): NetLesson<K>[] {
    try {
      return readFileSync(this.file(`${this.n.name}-lessons.jsonl`), 'utf8').split('\n').filter(Boolean).slice(-LESSONS_KEEP).flatMap((l): NetLesson<K>[] => {
        try { const v = JSON.parse(l) as { text?: unknown; label?: unknown }; return typeof v.text === 'string' && (v.label === 'none' || (this.n.kinds as readonly unknown[]).includes(v.label)) ? [[v.text, v.label as K | 'none', 3]] : []; } catch { return []; }
      });
    } catch { return []; }
  }

  /** The owner answered one of this net's tasks. */
  learn(task: AgendaTask, wanted: boolean): void {
    if (task.from !== this.n.from || !task.said) return;
    const kind = this.n.kinds.find(k => task.why?.startsWith(`${k}:`));
    if (!kind) return;
    appendFileSync(this.file(`${this.n.name}-lessons.jsonl`), JSON.stringify({ text: task.said, label: wanted ? kind : 'none', at: this.now() }) + '\n', { mode: 0o600 });
    this.stale = true;
  }

  protected async model(): Promise<SentenceNet<K>> {
    if (this.net && !this.stale) return this.net;
    this.stale = false;
    // The last answer about a sentence is the one that counts.
    const lessons = [...new Map(this.lessons().map(l => [l[0], l])).values()];
    const base = this.net ?? await this.n.train([]);
    if (lessons.length) {
      const next = await this.n.train(lessons);
      this.net = next.right(this.n.exam) >= base.right(this.n.exam) ? next : base;
    } else this.net = base;
    return this.net;
  }

  // ── one look ──

  async tick(): Promise<AgendaTask[]> {
    if (this.busy || !this.on || isKilled(this.deps().dataDir)) return [];
    this.busy = true;
    try { return await this.look(); } finally { this.busy = false; }
  }
  protected abstract look(): Promise<AgendaTask[]>;

  /** One look's room and bookkeeping. */
  protected begin(s: RoundState, now: number) {
    const { agenda, log } = this.deps();
    const today = new Date(now).toISOString().slice(0, 10);
    let count = s.day === today ? s.today ?? 0 : 0;
    let waiting = agenda.list().filter(t => t.from === this.n.from && (t.status === 'ask' || t.status === 'pending')).length;
    const seen = new Set(s.seen ?? []);
    const made: AgendaTask[] = [];
    let read = 0;
    return {
      seen,
      full: () => count >= PER_DAY || waiting >= WAITING_MAX,
      read: (key: string) => { seen.add(key); read++; },
      add: (text: string, why: string, p: number, extra: { title: string; said: string; goal?: string; round?: number }) => {
        const r = agenda.add(text, this.n.from, why, extra);
        if (!r.ok) return;
        made.push(r.task); count++; waiting++;
        log.add('task-added', extra.title, { id: r.task.id, from: `${this.n.from === 'optimizer' ? 'prompt optimizer' : 'agent prompter'} ${p.toFixed(2)}` });
      },
      end: async (cursor: number): Promise<AgendaTask[]> => {
        // The owner may have flipped the switch while the net trained: only this look's own numbers are written.
        this.save({ ...this.state(), cursor, day: today, today: count, read: (s.read ?? 0) + read, made: (s.made ?? 0) + made.length, seen: [...seen].slice(-SEEN_KEEP) });
        for (const t of made) { try { await this.d.offer(t); } catch { /* it stays on the list */ } }
        return made;
      },
    };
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
