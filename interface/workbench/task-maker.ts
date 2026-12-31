/**
 * The task maker: the prompt optimizer as a net skill that runs by itself in the background, the way the always-on
 * mapper does (atlas/prompts.py). It reads what the owner said in their chats, finds the jobs left open ("I still need
 * to find out which bike to get"), writes each one as a clear prompt, and puts it on the AI's task list.
 *
 *   saved chats --(new sentences)--> the task net (core/task-net.ts) --(a written task)--> the agenda (autonomy.ts)
 *
 * On by default, only asks, bounded, and only reads news: the rules it shares with the agent prompter are in
 * net-rounds.ts. Its own:
 *
 *   - Out of the way. It waits until no chat has changed for QUIET_MS, so it never competes with a reply.
 *   - Private. Incognito chats are never saved, so it cannot see them; hidden and locked chats are skipped, and so is a
 *     message that looks like it holds a password or key. Nothing leaves the computer.
 *
 * Off: the switch in the panel, or NEUROCLAW_TASK_NET=0.
 *
 * Node built-ins and this repository's own modules only.
 */
import type { ChatThread } from '../../models && skills/core/chat-history-store.js';
import { looksLikeSecret } from '../../models && skills/core/engine-chooser.js';
import { aiSkillOn } from '../../models && skills/core/ai-skill-switch.js';
import { JOB_KINDS, TaskNet, sentencesOf, writeTask, type JobKind } from '../../models && skills/core/task-net.js';
import { TASK_EXAM } from '../../models && skills/core/task-net-data.js';
import { eventKey, type AgendaTask } from './autonomy.js';
import { NetRounds, QUIET_MS, STALE_MS, TICK_MS, type RoundsDeps } from './net-rounds.js';

export { PER_DAY, QUIET_MS, STALE_MS, TICK_MS, WAITING_MAX } from './net-rounds.js';
/** Someone who never stops chatting is still read, this long after they said it. */
export const WAIT_MAX_MS = 30 * 60_000;

export const taskNetAllowed = (env: NodeJS.ProcessEnv = process.env): boolean => !/^(0|off|false|no)$/i.test((env.NEUROCLAW_TASK_NET ?? '').trim());

/** Where the owner's words come from: core/chat-history-store.ts ChatHistoryStore. */
export interface ChatSourceStore { lastChange(): number; changedSince(since: number): ChatThread[] }

export class TaskMaker extends NetRounds<JobKind, RoundsDeps & { chats: () => ChatSourceStore }> {
  constructor(d: RoundsDeps & { chats: () => ChatSourceStore }) {
    super(d, { from: 'optimizer', name: 'task', allowed: () => taskNetAllowed() && aiSkillOn('tasks'), kinds: JOB_KINDS, exam: TASK_EXAM, train: extra => TaskNet.trained(extra) });
  }

  protected async look(): Promise<AgendaTask[]> {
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

    const net = await this.model();
    const round = this.begin(s, now);
    let cursor = s.cursor;

    messages: for (const m of said) {
      const lines = m.text.startsWith('[') || looksLikeSecret(m.text) ? [] : sentencesOf(m.text);
      for (let i = 0; i < lines.length; i++) {
        const key = eventKey(lines[i].toLowerCase());
        if (round.seen.has(key)) continue;
        const g = net.guess(lines[i]);
        if (g.job) {
          // Full for now: this message waits for a later look (until it is a day old).
          if (round.full()) break messages;
          const w = writeTask(lines[i], g.kind, i > 0 ? lines[i - 1] : looksLikeSecret(m.before) ? '' : m.before);
          round.add(w.text, `${g.kind}: from what you said (${Math.round(g.p * 100)}% sure)`, g.p, { title: w.title, said: lines[i] });
        }
        round.read(key);
      }
      cursor = m.at;
    }
    if (cursor === said[said.length - 1].at) cursor = Math.max(cursor, now - changed >= QUIET_MS ? changed : cursor);
    return round.end(cursor);
  }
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
