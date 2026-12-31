/**
 * The context cleaner: like a RAM cleaner for the conversation the model reads. Before every agent turn, and whenever
 * the agent asks (clean_context), it takes out what only takes up room:
 *
 *   - empty turns, and a turn that repeats the one before it word for word (a resend, a double answer)
 *   - the model's own thinking (<think>...</think>) and the "Tools used: ..." lines added for the page
 *   - long old tool results, cut down to their start and end (the newest few are left whole)
 *   - when it is still over the budget, the oldest turns are folded into one short summary (compaction.ts, which keeps
 *     the most telling lines, the files touched, and never the first message or the newest turns)
 *
 * Counting is in characters, not tokens (no tokenizer). NEUROCLAW_CONTEXT_CLEAN=0 turns it off;
 * NEUROCLAW_CONTEXT_BUDGET sets the size it keeps the history under (default 24000 characters).
 *
 * Node built-ins and this repository's own modules only.
 */
import type { ChatTurn } from '../../models && skills/core/open-model/chat-format.js';
import { compact, type Message } from './compaction.js';
import type { AgentTool } from './agent-tools.js';

export interface CleanReport { before: number; after: number; dropped: number; cut: number; folded: number }

export const contextCleanOn = (env: NodeJS.ProcessEnv = process.env): boolean => !/^(0|off|false|no)$/i.test((env.NEUROCLAW_CONTEXT_CLEAN ?? '').trim());
export function contextBudget(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.NEUROCLAW_CONTEXT_BUDGET);
  return Number.isFinite(n) && n >= 2000 ? Math.min(n, 1_000_000) : 24_000;
}

const sizeOf = (t: ChatTurn[]): number => t.reduce((n, x) => n + x.content.length + 8, 0);
const THINK = /<think>[\s\S]*?<\/think>\s*/g;
const TOOLS_LINE = /\n*^Tools used: [^\n]*$/gm;

function cutMiddle(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = Math.floor(max * 0.6), tail = max - head;
  return `${text.slice(0, head)}\n[... ${text.length - max} characters cleaned out ...]\n${text.slice(-tail)}`;
}

/** The cleaned turns and what was taken out. The input is not changed. */
export function cleanTurns(turns: ChatTurn[], opts: { budgetChars?: number; keepTools?: number; toolChars?: number; keepRecent?: number; /** false: nothing is folded into a summary. */ fold?: boolean } = {}): { turns: ChatTurn[]; report: CleanReport } {
  const before = sizeOf(turns);
  const budget = opts.budgetChars ?? contextBudget();
  let dropped = 0, cut = 0;
  const out: ChatTurn[] = [];
  for (const t of turns) {
    let content = t.content;
    if (t.role === 'assistant') content = content.replace(THINK, '').replace(TOOLS_LINE, '').trim();
    if (!content.trim() && !t.toolCalls?.length) { dropped++; continue; }
    const prev = out[out.length - 1];
    if (prev && prev.role === t.role && prev.content === content && !t.toolCalls?.length) { dropped++; continue; }
    out.push(content === t.content ? t : { ...t, content });
  }
  const toolIdx = out.map((t, i) => (t.role === 'tool' ? i : -1)).filter(i => i >= 0);
  const toolChars = opts.toolChars ?? 600;
  for (const i of toolIdx.slice(0, -(opts.keepTools ?? 3) || undefined)) {
    if (out[i].content.length > toolChars) { out[i] = { ...out[i], content: cutMiddle(out[i].content, toolChars) }; cut++; }
  }
  let folded = 0;
  let final = out;
  if (opts.fold !== false && sizeOf(out) > budget) {
    // A turn that carries tool calls is not handed to the summary: its calls need their answers next to them.
    const msgs: Message[] = out.map(t => ({ role: t.role, content: t.content, ...(t.toolCalls?.length ? { pinned: true } : {}) }));
    const r = compact(msgs, { budgetChars: budget, threshold: 1, keepRecent: opts.keepRecent ?? 6, summaryChars: Math.floor(budget / 6) });
    if (r.compacted) {
      folded = r.replaced;
      let k = 0;
      final = r.messages.map((m) => {
        if (m.summary) return { role: 'system' as const, content: m.content };
        // Kept messages come back in order; find each one's original turn so tool calls stay attached.
        while (k < out.length && out[k].content !== m.content) k++;
        return k < out.length ? out[k++] : { role: m.role as ChatTurn['role'], content: m.content };
      });
    }
  }
  return { turns: final, report: { before, after: sizeOf(final), dropped, cut, folded } };
}

export const reportLine = (r: CleanReport): string =>
  `Cleaned the context: ${r.before} -> ${r.after} characters (${r.dropped} repeated or empty turn(s) out, ${r.cut} old tool result(s) cut, ${r.folded} old turn(s) folded into a summary).`;

/** The agent's own "free up room" button: cleans its working context now (the tool loop provides it). */
export const CLEAN_CONTEXT: AgentTool = {
  name: 'clean_context', permission: 'context',
  description: 'Free up room in your working memory: old tool results are cut to their start and end and old turns are folded into a short summary. Use it when the job is long and the early details no longer matter.',
  parameters: { type: 'object', properties: {} },
  async run(_a, ctx) { return ctx.cleanContext ? ctx.cleanContext() : '[not done] There is nothing to clean here.'; },
};

const ctxTool = (name: string, description: string, properties: Record<string, { type: string; description?: string }>, required: string[], run: (a: Record<string, unknown>, c: NonNullable<import('./agent-tools.js').ToolContext['context']>) => string): AgentTool => ({
  name, permission: 'context', description,
  parameters: { type: 'object', properties, ...(required.length ? { required } : {}) },
  async run(a, ctx) { return ctx.context ? run(a, ctx.context) : '[not done] There is no working context here.'; },
});

/**
 * The context tools (Zach, Dec 16: "make context tools", "make live unzip"): the agent looks after its own working
 * memory while it works. Each works on the tool loop's own conversation; nothing leaves the job except what
 * save_context puts in long-term memory. What is cut or folded is kept zipped and can be unzipped live.
 */
export const CONTEXT_TOOLS: AgentTool[] = [
  ctxTool('context_status', 'How full your working context is: its size against the budget, the turns, the tool results, pinned notes and zipped pieces.', {}, [], (_a, c) => c.status()),
  ctxTool('compact_context', 'Fold the older part of this conversation into a short summary, keeping the newest turns whole (keep_recent, default 6). The full text is zipped, not lost.', { keep_recent: { type: 'integer' } }, [], (a, c) => c.compact(Number(a.keep_recent) || 6)),
  ctxTool('drop_tool_results', 'Cut old tool results down to one line each, keeping the newest few whole (keep, default 2). The full results are zipped, not lost.', { keep: { type: 'integer' } }, [], (a, c) => c.dropResults(Number.isFinite(Number(a.keep)) ? Number(a.keep) : 2)),
  ctxTool('pin_context', 'Pin a short note (a goal, a fact, a decision) so it stays at the top of your context whatever is cleaned. At most 8.', { note: { type: 'string' } }, ['note'], (a, c) => c.pin(String(a.note ?? ''))),
  ctxTool('unpin_context', 'Take away pinned note number n.', { n: { type: 'integer' } }, ['n'], (a, c) => c.unpin(Number(a.n))),
  ctxTool('zipped_context', 'List the pieces of this job that were cut or folded away and are kept zipped.', {}, [], (_a, c) => c.zipped()),
  ctxTool('unzip_context', 'Bring back, in full, a piece that was cut or folded away: give its number from zipped_context, or words it contains.', { which: { type: 'string' } }, ['which'], (a, c) => c.unzip(String(a.which ?? ''))),
  {
    name: 'save_context', permission: 'memory',
    description: 'Save what matters from this conversation into your long-term memory before it is cleaned away: give the note to keep. It is there in later conversations too (recall finds it).',
    parameters: { type: 'object', properties: { note: { type: 'string' } }, required: ['note'] },
    async run(a, ctx) {
      if (!ctx.memory) return '[not done] Long-term memory is not reachable here.';
      const r = ctx.memory.remember('note', String(a.note ?? '').slice(0, 2000));
      return r.ok ? 'Saved to long-term memory.' : `[not done] ${r.reason ?? 'It could not be saved.'}`;
    },
  },
];
