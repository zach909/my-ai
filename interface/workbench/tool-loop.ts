/**
 * The agent tool loop: the model picks a tool, sees what it gave back, and keeps going until it answers.
 *
 *   system (rules + the tools) + history + request
 *     -> model writes a reply
 *     -> no tool calls in it?  that is the answer, done
 *     -> otherwise run each call (through Workbench.runTool, so rules, approvals, hooks and checkpoints apply),
 *        add the calls and their results to the conversation, and ask the model again
 *
 * It stops for one of four reasons, and always says which: the model answered, the step limit was reached (the model is
 * then asked once more to answer with what it has, with no tools), the same call came three times in a row (a small model
 * stuck in a loop), or the model failed. Results going back to the model are cut to a size its context can hold, and
 * older results are shortened first, so a long job does not push the request out of the window.
 *
 * The model is a function, so the loop has no engine of its own and a test can drive it with scripted replies.
 */
import type { ChatTurn, ToolCall } from '../../models && skills/core/open-model/chat-format.js';
import { checkArgs, parseToolCalls, toolsPrompt } from './tool-protocol.js';
import { ToolError, type AgentTool, type ToolContext } from './agent-tools.js';
import { cleanTurns, contextCleanOn, reportLine } from './context-cleaner.js';
import { redactSecrets } from './passwords.js';
import { harnessConfig, type HarnessConfig } from './harness-config.js';

export type LoopModel = (turns: ChatTurn[], opts: { maxTokens: number }) => Promise<string>;

export interface ToolStep {
  tool: string;
  arguments: unknown;
  result: string;
  ms: number;
  ok: boolean;
}

export interface LoopEvent { type: 'model' | 'tool' | 'answer'; step: number; tool?: string; text?: string }

export interface LoopOptions {
  model: LoopModel;
  /** The agent's rules: who it is, the project's instructions, memory. The tool list is added after it. */
  system: string;
  history?: ChatTurn[];
  prompt: string;
  tools: AgentTool[];
  ctx: ToolContext;
  /** Most rounds of tool calls before it must answer. Default 12 (NEUROCLAW_AGENT_MAX_STEPS). */
  maxSteps?: number;
  /** Most characters of one tool result the model sees. Default 6000 (NEUROCLAW_AGENT_RESULT_CHARS). */
  resultChars?: number;
  /** Pieces the model may write per reply. */
  maxTokens?: number;
  onEvent?: (e: LoopEvent) => void;
  /** Return true to stop between steps (a cancelled request). */
  shouldStop?: () => boolean;
  /** The self-improved settings (harness-config.ts); default the approved ones on disk. */
  config?: HarnessConfig;
}

export interface LoopResult {
  text: string;
  steps: ToolStep[];
  stoppedBy: 'answer' | 'max-steps' | 'repeat' | 'stopped' | 'error';
  todos: ToolContext['todos'];
  /** In chat: what the page shows besides the answer (chat-tools.ts). */
  chat?: import('./chat-tools.js').ChatActions;
}

const envInt = (name: string, d: number, lo: number, hi: number): number => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.min(hi, Math.max(lo, Math.round(n))) : d;
};

export const AGENT_GUIDE = [
  'You can use tools to act, not just talk. To use one, reply with a tool call; you will get its result and can then call more tools or answer.',
  'Use a tool whenever the answer depends on files, commands, the web or memory. Look before you change: read a file before editing it.',
  'Do not invent results. If a tool says [not done], tell the person why or try another way.',
  'When the job is finished, answer the person in plain words without any tool call, and say what you did.',
].join('\n');

function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = Math.floor(max * 0.7), tail = max - head;
  return `${text.slice(0, head)}\n[... ${text.length - max} characters cut ...]\n${text.slice(-tail)}`;
}

const sizeOfTurns = (t: ChatTurn[]): number => t.reduce((n, x) => n + x.content.length + 8, 0);

const callKey = (c: ToolCall): string => `${c.name}:${JSON.stringify(c.arguments ?? {})}`;

export async function runToolLoop(o: LoopOptions): Promise<LoopResult> {
  const cfg = o.config ?? harnessConfig();
  const maxSteps = o.maxSteps ?? cfg.maxSteps ?? envInt('NEUROCLAW_AGENT_MAX_STEPS', 12, 1, 100);
  const resultChars = o.resultChars ?? cfg.resultChars ?? envInt('NEUROCLAW_AGENT_RESULT_CHARS', 6000, 500, 100_000);
  const maxTokens = o.maxTokens ?? 1024;
  // A tool note the harness learned (self-improvement) goes at the end of that tool's description.
  const tools = o.tools.map(t => (cfg.toolNotes?.[t.name] ? { ...t, description: `${t.description} ${cfg.toolNotes[t.name]}` } : t));
  const byName = new Map(tools.map(t => [t.name, t]));
  const guide = [AGENT_GUIDE, ...(cfg.guide ?? [])].join('\n');
  const system = [o.system.trim(), tools.length ? guide : '', toolsPrompt(tools)].filter(Boolean).join('\n\n');
  // The context cleaner takes out what only takes up room before the model reads the history (context-cleaner.ts).
  const history = o.history && contextCleanOn() ? cleanTurns(o.history).turns : (o.history ?? []);
  const turns: ChatTurn[] = [{ role: 'system', content: system }, ...history, { role: 'user', content: o.prompt }];
  const steps: ToolStep[] = [];
  const recent: string[] = [];
  const firstToolTurn = turns.length;

  /** Older tool results are shortened to a fifth so the newest ones and the request stay in the window. */
  const squeeze = () => {
    const toolIdx = turns.map((t, i) => (t.role === 'tool' && i >= firstToolTurn ? i : -1)).filter(i => i >= 0);
    for (const i of toolIdx.slice(0, -4)) turns[i] = { ...turns[i], content: cut(turns[i].content, Math.max(300, Math.floor(resultChars / 5))) };
  };

  // clean_context (the agent's own tool) cuts every tool result but the newest one, and folds old turns.
  o.ctx.cleanContext = () => {
    const head = turns.slice(0, 1), rest = turns.slice(1);
    const r = cleanTurns(rest, { keepTools: 1, toolChars: 300, budgetChars: Math.min(12_000, Math.floor(sizeOfTurns(rest) * 0.6) + 2000) });
    turns.splice(0, turns.length, ...head, ...r.turns);
    return reportLine(r.report);
  };

  for (let step = 1; ; step++) {
    if (o.shouldStop?.()) return { text: 'Stopped.', steps, stoppedBy: 'stopped', todos: o.ctx.todos };
    let reply: string;
    try {
      o.onEvent?.({ type: 'model', step });
      reply = await o.model(turns, { maxTokens });
    } catch (e) {
      return { text: `The model failed: ${(e as Error).message}`, steps, stoppedBy: 'error', todos: o.ctx.todos };
    }
    const parsed = parseToolCalls(reply, byName.keys());
    if (!parsed.calls.length && !parsed.broken.length) {
      o.onEvent?.({ type: 'answer', step, text: parsed.text });
      return { text: parsed.text, steps, stoppedBy: 'answer', todos: o.ctx.todos };
    }
    if (step > maxSteps) {
      // Out of steps: one last turn with no tools, so the person gets an answer rather than a half-made call.
      turns.push({ role: 'assistant', content: parsed.text });
      turns.push({ role: 'user', content: `You have used all ${maxSteps} tool steps. Do not call any more tools. Answer now with what you found and what is left to do.` });
      try {
        const last = parseToolCalls(await o.model(turns, { maxTokens }), byName.keys());
        return { text: last.text || parsed.text || 'I ran out of tool steps before finishing.', steps, stoppedBy: 'max-steps', todos: o.ctx.todos };
      } catch (e) {
        return { text: `I ran out of tool steps before finishing. (${(e as Error).message})`, steps, stoppedBy: 'max-steps', todos: o.ctx.todos };
      }
    }
    turns.push({ role: 'assistant', content: parsed.text, toolCalls: parsed.calls });
    for (const b of parsed.broken) turns.push({ role: 'tool', content: `That tool call could not be read as JSON: ${b.slice(0, 200)}. Write it as {"name": ..., "arguments": {...}}.` });
    for (const call of parsed.calls) {
      const key = callKey(call);
      recent.push(key);
      if (recent.length >= 3 && recent.slice(-3).every(k => k === key)) {
        const text = parsed.text || `I kept repeating the same step (${call.name}) without getting further, so I stopped.`;
        return { text, steps, stoppedBy: 'repeat', todos: o.ctx.todos };
      }
      const tool = byName.get(call.name);
      const t0 = Date.now();
      let result: string, ok = true;
      if (!tool) {
        result = `There is no tool called "${call.name}". The tools are: ${[...byName.keys()].join(', ')}.`;
        ok = false;
      } else {
        const problem = checkArgs(tool, call.arguments);
        if (problem) { result = `Wrong arguments for ${tool.name}: ${problem}`; ok = false; }
        else {
          o.onEvent?.({ type: 'tool', step, tool: tool.name });
          try { result = await tool.run(call.arguments as Record<string, unknown>, o.ctx); ok = !result.startsWith('[not done]'); }
          catch (e) { result = e instanceof ToolError ? `[not done] ${e.message}` : `[not done] It failed: ${(e as Error).message}`; ok = false; }
        }
      }
      // A saved password never reaches the model, whichever tool turned it up (passwords.ts).
      result = redactSecrets(result);
      steps.push({ tool: call.name, arguments: call.arguments, result: result.slice(0, 2000), ms: Date.now() - t0, ok });
      turns.push({ role: 'tool', content: cut(result, resultChars) });
    }
    squeeze();
  }
}

/** One short line that says which tools a reply used, for showing beside it. Empty when none ran. */
export function toolsUsedLine(steps: ToolStep[]): string {
  if (!steps.length) return '';
  const counts = new Map<string, number>();
  for (const s of steps) counts.set(s.tool, (counts.get(s.tool) ?? 0) + 1);
  return `Tools used: ${[...counts].map(([t, n]) => (n > 1 ? `${t} x${n}` : t)).join(', ')}`;
}
