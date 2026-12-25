/**
 * The agent prompter: an AI that prompts the AI, running by itself all the time, the way the always-on mapper does. Each
 * of the three background askers looks at something else:
 *
 *   the mapper       (atlas/prompts.py)   what the computer does
 *   the task maker   (task-maker.ts)      what the owner says
 *   the prompter     (this file)          how the agent's own work ended
 *
 *   finished tasks, agent sessions, chat replies --(the last sentences)--> the prompt net (core/prompt-net.ts)
 *     --(continue / fix / check, a written prompt)--> the agenda (autonomy.ts)
 *
 * On by default, only asks, bounded, and only reads news: those rules are in net-rounds.ts. Its own:
 *
 *   - It cannot go round for ever. A job gets at most ROUNDS_MAX prompts in a row, and one that fails again with the
 *     same error gets no more.
 *   - It keeps out of the way. Work is looked at once it is QUIET_MS old. A chat is left alone when the owner wrote
 *     last, and so is work that ended with a question to the owner or that already has a follow-up task.
 *   - What the agent wrote may repeat a web page or a file, so the prompt holds it only as a quoted string.
 *   - Private, like the task maker: no incognito, hidden or locked chat, nothing that looks like it holds a password.
 *
 * Off: the switch in the panel, or NEUROCLAW_AGENT_PROMPTER=0.
 *
 * Node built-ins and this repository's own modules only.
 */
import { looksLikeSecret } from '../../models && skills/core/engine-chooser.js';
import { aiSkillOn } from '../../models && skills/core/ai-skill-switch.js';
import { PROMPT_KINDS, PromptNet, readEnding, writeAgentPrompt, type Ending, type PromptKind } from '../../models && skills/core/prompt-net.js';
import { PROMPT_EXAM } from '../../models && skills/core/prompt-net-data.js';
import { eventKey, isOpen, type AgendaTask } from './autonomy.js';
import { NetRounds, QUIET_MS, STALE_MS, TICK_MS, type RoundsDeps } from './net-rounds.js';
import type { SessionStore } from './sessions.js';
import type { ChatSourceStore } from './task-maker.js';

export const ROUNDS_MAX = 3;

export const prompterAllowed = (env: NodeJS.ProcessEnv = process.env): boolean => !/^(0|off|false|no)$/i.test((env.NEUROCLAW_AGENT_PROMPTER ?? '').trim());

/** A piece of work the agent stopped working on. */
interface Work {
  /** Names it for good, so it is looked at once. */
  key: string;
  at: number;
  /** The job, in the words it was asked in. */
  goal: string;
  /** What the agent wrote last, or the error it failed with. */
  text: string;
  failed: boolean;
  /** How many prompts in a row led to it. */
  round: number;
  /** The error or sentence the prompt before this one was about. */
  before?: string;
  where: string;
}

/** Failures that say nothing about the work: the app stopped it, or could not start it. */
const NOT_THE_WORK = /open model is not ready|kill switch|the task before it did not finish/i;

export class AgentPrompter extends NetRounds<PromptKind, RoundsDeps & { chats: () => ChatSourceStore; sessions: () => Pick<SessionStore, 'changedSince'> | null }> {
  /** The chat files' newest change when they were last read through: until that moves, none is opened again. */
  private chatsRead = -1;

  constructor(d: RoundsDeps & { chats: () => ChatSourceStore; sessions: () => Pick<SessionStore, 'changedSince'> | null }) {
    super(d, { from: 'prompter', name: 'prompt', allowed: () => prompterAllowed() && aiSkillOn('prompter'), kinds: PROMPT_KINDS, exam: PROMPT_EXAM, train: extra => PromptNet.trained(extra) });
  }

  private works(since: number): Work[] {
    const tasks = this.deps().agenda.list();
    const chained = new Set(tasks.filter(t => t.after && isOpen(t)).map(t => t.after));
    const out: Work[] = tasks.filter(t => (t.status === 'done' || t.status === 'failed') && t.feedback !== 'down' && !chained.has(t.id) && Date.parse(t.finished ?? '') > since)
      .map(t => ({ key: `task:${t.id}`, at: Date.parse(t.finished!), goal: t.goal ?? t.said ?? t.text, text: t.result ?? '', failed: t.status === 'failed', round: t.round ?? 0, before: t.from === 'prompter' ? t.said : undefined, where: 'a task' }));
    const talk = (id: string, where: string, at: number, messages: Array<{ role: string; content: string }>) => {
      const last = messages[messages.length - 1];
      if (last?.role !== 'assistant' || typeof last.content !== 'string') return;
      const asked = messages.filter(m => m.role === 'user' && typeof m.content === 'string').pop()?.content ?? '';
      // "[Map prompt: ...]" and the like: nobody asked for it in words.
      if (!asked.trim() || asked.startsWith('[')) return;
      out.push({ key: `${where}:${id}:${messages.length}`, at, goal: asked, text: last.content, failed: false, round: 0, where });
    };
    const chats = this.d.chats();
    if (chats.lastChange() !== this.chatsRead) for (const c of chats.changedSince(since)) talk(c.id, 'a chat', c.updatedAt, c.messages.filter(m => m && typeof m === 'object'));
    for (const s of this.d.sessions()?.changedSince(since) ?? []) talk(s.header.id, 'an agent session', s.at, s.messages.filter(m => m.role !== 'system'));
    return out.sort((a, b) => a.at - b.at);
  }

  private ending(net: PromptNet, w: Work): Ending | null {
    if (w.round >= ROUNDS_MAX || looksLikeSecret(w.goal) || looksLikeSecret(w.text)) return null;
    if (!w.failed) return readEnding(net, w.text);
    const said = w.text.replace(/\s+/g, ' ').trim().slice(0, 300);
    return !said || NOT_THE_WORK.test(said) || said === w.before ? null : { kind: 'fix', said, p: 1 };
  }

  protected async look(): Promise<AgendaTask[]> {
    const now = this.now();
    const s = this.state();
    if (s.cursor === undefined) { this.save({ ...s, cursor: now }); return []; }
    const changed = this.d.chats().lastChange();
    const works = this.works(s.cursor).filter(w => w.at > s.cursor!);
    if (!works.length) { this.chatsRead = changed; return []; }
    const ripe = works.filter(w => w.at <= now - QUIET_MS && w.at > now - STALE_MS);
    if (!ripe.length) return [];

    const net = await this.model();
    const round = this.begin(s, now);
    let left: Work | undefined = works.find(w => w.at > now - QUIET_MS);
    for (const w of ripe) {
      const key = eventKey(w.key);
      if (round.seen.has(key)) continue;
      const e = this.ending(net, w);
      if (e) {
        // Full for now: this and the rest wait for a later look (until they are a day old).
        if (round.full()) { left = w; break; }
        const p = writeAgentPrompt(e.kind, w.goal, e.said, w.round + 1, ROUNDS_MAX);
        // A failure is a fact, not the net's guess, so an answer to it teaches the net nothing.
        const why = w.failed ? `failed: how ${w.where} ended` : `${e.kind}: how ${w.where} ended (${Math.round(e.p * 100)}% sure)`;
        round.add(p.text, why, e.p, { title: p.title, said: e.said, goal: w.goal, round: w.round + 1 });
      }
      round.read(key);
    }
    if (!left) this.chatsRead = changed;
    return round.end(left ? Math.max(s.cursor, left.at - 1) : works[works.length - 1].at);
  }
}

let shared: AgentPrompter | null = null;
/** The app's agent prompter, made and started by the server. */
export function startAgentPrompter(d: ConstructorParameters<typeof AgentPrompter>[0], each?: (run: () => Promise<void>) => Promise<unknown>): AgentPrompter {
  if (!shared) shared = new AgentPrompter(d);
  shared.start(each, Number(process.env.NEUROCLAW_AGENT_PROMPTER_TICK_MS) || TICK_MS);
  return shared;
}
export const agentPrompter = (): AgentPrompter | null => shared;
