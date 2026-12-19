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
import { gunzipSync, gzipSync } from 'node:zlib';
import type { ChatTurn, ToolCall } from '../../models && skills/core/open-model/chat-format.js';
import { checkArgs, parseToolCalls, toolsPrompt } from './tool-protocol.js';
import { ToolError, type AgentTool, type ToolContext } from './agent-tools.js';
import { cleanTurns, contextBudget, contextCleanOn, reportLine } from './context-cleaner.js';
import { redactSecrets } from './passwords.js';
import { harnessConfig, type HarnessConfig } from './harness-config.js';
import { commandIcon } from '../../models && skills/core/bun-commands.js';
import { sharedBunCommands } from '../../models && skills/core/bun-commands.js';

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
  /** Source label recorded with every tool call in the Bun command log. */
  plugin?: string;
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
  /**
   * The feature net skills (open-model/feature-skills.ts, NEUROCLAW_FEATURE_SKILLS=on): given the request and every
   * tool's name, the names of the tools to show the model. The rest stay out of its prompt (a skill that did not wake),
   * though a call to one still runs. null, or a failure, shows every tool as before.
   */
  pickTools?: (prompt: string, names: string[]) => Promise<string[] | null>;
  /** Every tool there is now; asked after make_tool worked, so a tool made during the job can be used in it. */
  refreshTools?: () => AgentTool[] | Promise<AgentTool[]>;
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
  'If no tool you have fits a step and make_tool is offered, make the tool you need, then use it.',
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
  const withNote = (t: AgentTool): AgentTool => (cfg.toolNotes?.[t.name] ? { ...t, description: `${t.description} ${cfg.toolNotes[t.name]}` } : t);
  const tools = o.tools.map(withNote);
  const byName = new Map(tools.map(t => [t.name, t]));
  let offered = tools;
  let picking = false;
  if (o.pickTools && tools.length) {
    const pick = await o.pickTools(o.prompt, tools.map(t => t.name)).catch(() => null);
    if (pick) { const keep = new Set(pick); offered = tools.filter(t => keep.has(t.name)); picking = true; }
  }
  const guide = [AGENT_GUIDE, ...(cfg.guide ?? [])].join('\n');
  /** Notes the agent pinned (pin_context): always at the top, never cleaned or folded away. */
  const pins: string[] = [];
  const systemFor = (list: AgentTool[]) => [o.system.trim(), pins.length ? `Pinned notes (yours, kept whatever is cleaned):\n${pins.map((p, i) => `${i + 1}. ${p}`).join('\n')}` : '', list.length ? guide : '', toolsPrompt(list)].filter(Boolean).join('\n\n');
  const system = systemFor(offered);
  const resetSystem = () => { turns[0] = { role: 'system', content: systemFor(offered) }; };
  /**
   * Skills chain: after each round of tool calls the feature skills read the request and what the tools just gave
   * back, and any skill that wakes brings its tools in for the next step (look it up, then write it down, then clean
   * the context ...). A tool once brought in stays.
   */
  const rePick = async (latest: string) => {
    if (!picking || !o.pickTools) return;
    const pick = await o.pickTools(`${o.prompt}\n\n${latest}`.slice(0, 2000), tools.map(t => t.name)).catch(() => null);
    if (!pick) return;
    const have = new Set(offered.map(t => t.name));
    const more = tools.filter(t => pick.includes(t.name) && !have.has(t.name));
    if (!more.length) return;
    offered = [...offered, ...more];
    resetSystem();
  };
  /** A tool the agent just made (make_tool) joins this same job at once, so it can make a missing tool and use it. */
  const takeNewTools = async () => {
    if (!o.refreshTools) return [];
    const fresh = (await Promise.resolve(o.refreshTools()).catch(() => [] as AgentTool[])).map(withNote).filter(t => !byName.has(t.name));
    for (const t of fresh) { tools.push(t); byName.set(t.name, t); }
    if (fresh.length) { offered = [...offered, ...fresh]; resetSystem(); }
    return fresh.map(t => t.name);
  };
  // The context cleaner takes out what only takes up room before the model reads the history (context-cleaner.ts).
  const history = o.history && contextCleanOn() ? cleanTurns(o.history).turns : (o.history ?? []);
  const turns: ChatTurn[] = [{ role: 'system', content: system }, ...history, { role: 'user', content: o.prompt }];
  const steps: ToolStep[] = [];
  const recent: string[] = [];
  const firstToolTurn = turns.length;

  /**
   * Live unzip: whatever is cut, folded or cleaned out of the context is not lost. The whole text is kept zipped
   * (gzip, Node's own zlib) in this job's stash, and unzip_context brings a piece back in full, live, when the job
   * needs it again.
   */
  const stash: Array<{ id: number; role: string; label: string; zipped: Buffer; chars: number }> = [];
  const keepOut = (before: ChatTurn[]) => {
    const now = new Set(turns.map(t => t.content));
    for (const t of before) {
      if (now.has(t.content) || t.content.length < 200 || stash.some(x => x.chars === t.content.length && gunzipSync(x.zipped).toString('utf8') === t.content)) continue;
      stash.push({ id: stash.length + 1, role: t.role, label: t.content.replace(/\s+/g, ' ').slice(0, 100), zipped: gzipSync(Buffer.from(t.content, 'utf8')), chars: t.content.length });
      if (stash.length > 200) stash.shift();
    }
  };
  const tracked = <T>(fn: () => T): T => { const before = turns.slice(1); const r = fn(); keepOut(before); return r; };

  /** Older tool results are shortened to a fifth so the newest ones and the request stay in the window. */
  const squeeze = () => tracked(() => {
    const toolIdx = turns.map((t, i) => (t.role === 'tool' && i >= firstToolTurn ? i : -1)).filter(i => i >= 0);
    for (const i of toolIdx.slice(0, -4)) turns[i] = { ...turns[i], content: cut(turns[i].content, Math.max(300, Math.floor(resultChars / 5))) };
  });

  // clean_context (the agent's own tool) cuts every tool result but the newest one, and folds old turns.
  o.ctx.cleanContext = () => tracked(() => {
    const head = turns.slice(0, 1), rest = turns.slice(1);
    const r = cleanTurns(rest, { keepTools: 1, toolChars: 300, budgetChars: Math.min(12_000, Math.floor(sizeOfTurns(rest) * 0.6) + 2000) });
    turns.splice(0, turns.length, ...head, ...r.turns);
    return reportLine(r.report) + (stash.length ? ` What was taken out is zipped (${stash.length} piece(s)); unzip_context brings one back.` : '');
  });
  // The other context tools (context-cleaner.ts CONTEXT_TOOLS) work on this loop's own conversation.
  o.ctx.context = {
    status: () => {
      const rest = turns.slice(1);
      const toolTurns = rest.filter(t => t.role === 'tool');
      const size = sizeOfTurns(turns), budget = contextBudget();
      return `Your context: ${size} characters (${Math.round((100 * size) / budget)}% of the ${budget} budget), ${rest.length} turns, ${toolTurns.length} tool results (${sizeOfTurns(toolTurns)} characters), ${pins.length} pinned note(s), ${offered.length} tools shown, ${stash.length} zipped piece(s) you can unzip.`;
    },
    compact: (keepRecent) => tracked(() => {
      const head = turns.slice(0, 1), rest = turns.slice(1);
      const r = cleanTurns(rest, { keepTools: 2, keepRecent: Math.max(2, Math.min(20, keepRecent)), budgetChars: Math.max(2000, Math.floor(sizeOfTurns(rest) * 0.35)) });
      turns.splice(0, turns.length, ...head, ...r.turns);
      return reportLine(r.report);
    }),
    dropResults: (keep) => tracked(() => {
      const idx = turns.map((t, i) => (t.role === 'tool' && i >= firstToolTurn ? i : -1)).filter(i => i >= 0);
      const old = idx.slice(0, Math.max(0, idx.length - Math.max(0, keep)));
      let freed = 0;
      for (const i of old) { const before = turns[i].content.length; turns[i] = { ...turns[i], content: cut(turns[i].content, 160) }; freed += before - turns[i].content.length; }
      return `Cut ${old.length} old tool result(s) down to a line each, freeing ${freed} characters. They are zipped; unzip_context brings one back.`;
    }),
    zipped: () => stash.length ? stash.map(x => `${x.id}. [${x.role}, ${x.chars} characters] ${x.label}`).join('\n') : 'Nothing has been zipped yet.',
    unzip: (which) => {
      const q = which.trim().toLowerCase();
      const n = Number(q);
      const hit = Number.isInteger(n) && n > 0 ? stash.find(x => x.id === n)
        : stash.slice().reverse().find(x => gunzipSync(x.zipped).toString('utf8').toLowerCase().includes(q));
      if (!hit) return `[not done] Nothing zipped matches "${which}". ${stash.length} piece(s) are zipped; zipped_context lists them.`;
      return `Unzipped piece ${hit.id} (${hit.chars} characters):\n${gunzipSync(hit.zipped).toString('utf8')}`;
    },
    pin: (note) => {
      if (pins.length >= 8) return '[not done] There are already 8 pinned notes; unpin one first.';
      pins.push(note.replace(/\s+/g, ' ').slice(0, 300));
      resetSystem();
      return `Pinned note ${pins.length}. It stays at the top whatever is cleaned.`;
    },
    unpin: (n) => {
      if (n < 1 || n > pins.length) return `[not done] There is no pinned note ${n}.`;
      pins.splice(n - 1, 1);
      resetSystem();
      return `Unpinned note ${n}.`;
    },
    oldest: (n) => turns.slice(1, 1 + Math.max(1, n)).map(t => `${t.role}: ${t.content.replace(/\s+/g, ' ').slice(0, 300)}`).join('\n'),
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
      // Shown as running in the thinking pop-ups (GET /api/bun-commands -> running) until it is recorded below.
      const liveId = sharedBunCommands().begin({ plugin: o.plugin ?? 'agent', command: call.name, input: call.arguments, at: t0 });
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
      if (ok && call.name === 'make_tool') {
        const fresh = await takeNewTools();
        if (fresh.length) result += ` It is ready now: call ${fresh.join(', ')} in your next step.`;
      }
      const ms = Date.now() - t0;
      // The command is written down in the Bun command log (core/bun-commands.ts), what the runtime runs by default.
      sharedBunCommands().record({ plugin: o.plugin ?? 'agent', command: call.name, input: call.arguments, output: result, ok, ms, id: liveId });
      steps.push({ tool: call.name, arguments: call.arguments, result: result.slice(0, 2000), ms, ok });
      turns.push({ role: 'tool', content: cut(result, resultChars) });
    }
    squeeze();
    await rePick(turns.slice(-parsed.calls.length || -1).map(t => t.content).join('\n').slice(-1500));
  }
}

/** One short line that says which tools a reply used, for showing beside it. Empty when none ran. */
export function toolsUsedLine(steps: ToolStep[]): string {
  if (!steps.length) return '';
  const counts = new Map<string, number>();
  for (const s of steps) counts.set(s.tool, (counts.get(s.tool) ?? 0) + 1);
  return `Tools used: ${[...counts].map(([t, n]) => (n > 1 ? `${t} x${n}` : t)).join(', ')}`;
}
