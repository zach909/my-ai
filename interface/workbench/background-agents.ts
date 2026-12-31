/**
 * Sub-agents that work while the main agent goes on: agent_start hands a part of the job over and returns at once,
 * agent_result reads or waits for one, agent_stop drops one.
 *
 * What a finished agent found joins the job by itself before the main agent's next step (tool-loop.ts), and the main
 * agent's answer waits for agents that are still working, so nothing started is forgotten. When the job ends any
 * other way (stopped, out of steps or time) the agents still working are dropped with it.
 *
 * At most MAX_AGENTS per job, and they cannot start background agents of their own. Each is an ordinary sub-agent
 * (Workbench.subagents): a fresh context, its own agent's limits, every tool judged again. On one computer they share
 * one model, so starting several gets more parts looked at, not more words a second.
 */
import { guarded, type AgentTool, type ToolContext } from './agent-tools.js';
import type { SubagentResult } from './teams.js';

export const MAX_AGENTS = 8;

export interface BackgroundResult { id: number; agent: string; ok: boolean; summary: string; ms: number }
interface Entry { id: number; agent: string; prompt: string; startedAt: number; result: BackgroundResult | null; taken: boolean; dropped: boolean }

export class BackgroundAgents {
  private list: Entry[] = [];
  private wake = new Set<() => void>();
  constructor(private run: (jobs: Array<{ agent: string; prompt: string }>) => Promise<SubagentResult[]>) {}

  start(agent: string, prompt: string): number {
    if (this.list.length >= MAX_AGENTS) throw new Error(`at most ${MAX_AGENTS} background agents per job`);
    const e: Entry = { id: this.list.length + 1, agent, prompt, startedAt: Date.now(), result: null, taken: false, dropped: false };
    this.list.push(e);
    const finish = (ok: boolean, summary: string) => {
      if (e.result) return;
      e.result = { id: e.id, agent, ok, summary, ms: Date.now() - e.startedAt };
      for (const w of [...this.wake]) w();
    };
    void this.run([{ agent, prompt }]).then(([r]) => finish(!!r?.ok, r?.summary || 'It gave nothing back.'), (err: Error) => finish(false, err.message));
    return e.id;
  }

  private live = (): Entry[] => this.list.filter(e => !e.dropped);
  /** How many still work. */
  pending(): number { return this.live().filter(e => !e.result).length; }
  /** The finished ones nobody has read yet; each is given once. */
  take(): BackgroundResult[] {
    const ready = this.live().filter(e => e.result && !e.taken);
    for (const e of ready) e.taken = true;
    return ready.map(e => e.result!);
  }
  /** Waits until one more finishes, at most `ms`. */
  next(ms: number): Promise<void> {
    if (!this.pending() || this.live().some(e => e.result && !e.taken)) return Promise.resolve();
    return new Promise(resolve => {
      const done = () => { clearTimeout(t); this.wake.delete(done); resolve(); };
      const t = setTimeout(done, ms);
      this.wake.add(done);
    });
  }
  async result(id: number, waitMs: number): Promise<string> {
    const e = this.list.find(x => x.id === id);
    if (!e || e.dropped) return `[not done] No background agent ${id}. ${this.describe()}`;
    const until = Date.now() + waitMs;
    while (!e.result && !e.dropped && Date.now() < until) {
      await new Promise<void>(resolve => {
        const done = () => { clearTimeout(t); this.wake.delete(done); resolve(); };
        const t = setTimeout(done, Math.max(1, until - Date.now()));
        this.wake.add(done);
      });
    }
    if (!e.result) return `Agent ${id} is still working (${Math.round((Date.now() - e.startedAt) / 1000)} s). Go on with something else; what it finds comes to you when it is done.`;
    e.taken = true;
    return `${e.result.ok ? '' : '[sub-agent failed] '}${e.result.summary}`;
  }
  /** Drop one: what it finds is not used. Its current step finishes on its own. */
  stop(id: number): boolean {
    const e = this.list.find(x => x.id === id && !x.dropped && !x.result);
    if (!e) return false;
    e.dropped = true;
    for (const w of [...this.wake]) w();
    return true;
  }
  stopAll(): void { for (const e of this.live()) if (!e.result) this.stop(e.id); }
  describe(): string {
    return this.list.length ? `Agents: ${this.list.map(e => `${e.id} ${e.agent} (${e.dropped ? 'dropped' : e.result ? (e.result.ok ? 'done' : 'failed') : 'working'})`).join(', ')}.` : 'None was started.';
  }
}

const TYPES = ['explore', 'plan', 'general', 'build'];
const num = (v: unknown, d: number): number => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const need = (ctx: ToolContext): BackgroundAgents | null => ctx.background ?? null;

export const BACKGROUND_TOOLS: AgentTool[] = [
  {
    name: 'agent_start', permission: 'agent',
    description: 'Start a sub-agent on one part of the job and go on at once; what it finds comes to you when it is done. Types: explore (read-only search), plan (read-only), general, build.',
    parameters: { type: 'object', required: ['prompt'], properties: { prompt: { type: 'string', description: 'Everything the sub-agent needs to know and do' }, type: { type: 'string', enum: TYPES } } },
    async run(a, ctx) {
      const bg = need(ctx);
      if (!bg) return '[not done] Background agents are not available here.';
      const prompt = String(a.prompt ?? '').trim();
      if (!prompt) return '[not done] No prompt given.';
      const type = String(a.type ?? 'explore').toLowerCase();
      return guarded(ctx, { tool: 'agent', target: type }, () => `Started background agent ${bg.start(type, prompt)} (${type}). Go on with the rest of the job.`);
    },
  },
  {
    name: 'agent_result', permission: 'agent',
    description: 'Read what a background agent found, waiting for it for some seconds if asked.',
    parameters: { type: 'object', required: ['id'], properties: { id: { type: 'integer' }, wait_seconds: { type: 'number', description: 'Up to 120. Default 0.' } } },
    async run(a, ctx) {
      const bg = need(ctx);
      return bg ? bg.result(Math.floor(num(a.id, 0)), Math.max(0, Math.min(120, num(a.wait_seconds, 0))) * 1000) : '[not done] Background agents are not available here.';
    },
  },
  {
    name: 'agent_stop', permission: 'agent',
    description: 'Drop a background agent whose result is no longer needed.',
    parameters: { type: 'object', required: ['id'], properties: { id: { type: 'integer' } } },
    async run(a, ctx) {
      const id = Math.floor(num(a.id, 0));
      return need(ctx)?.stop(id) ? `Dropped agent ${id}.` : `[not done] No background agent ${id} is working.`;
    },
  },
];
