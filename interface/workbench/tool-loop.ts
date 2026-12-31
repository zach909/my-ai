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
import { reportPart } from '../../plugin_manager/observe.js';
import { argsLine } from './live-turns.js';
import type { ChatTurn, ToolCall } from '../../models && skills/core/open-model/chat-format.js';
import { checkArgs, parseToolCalls, toolsPrompt } from './tool-protocol.js';
import { limitLeftMs, runStoppable, stopSignal, turnLimit } from '../../models && skills/core/ai-lane.js';
import { ToolError, type AgentTool, type ToolContext } from './agent-tools.js';
import { drawOutOn } from '../../models && skills/core/open-model/draw-out.js';
import { cleanTurns, contextBudget, contextCleanOn, reportLine } from './context-cleaner.js';
import { redactSecrets } from './passwords.js';
import { HIDDEN_MARK } from '../../models && skills/core/password-detector.js';
import { commandIoOn } from '../../models && skills/core/open-model/command-io.js';
import { harnessConfig, type HarnessConfig } from './harness-config.js';
import { commandIcon } from '../../models && skills/core/bun-commands.js';
import { sharedBunCommands } from '../../models && skills/core/bun-commands.js';
import {
  CORE_TOOLS, PARALLEL_SAFE, PLAN_FIRST_GUIDE, TOOL_SEARCH, Transcript, VERIFY_PROMPT, askedText, cycleCount, cycleNudge, cycleNudgeOn, deferredLine,
  jobTimeLimitMs, modelRetries, parallelOn, planFirstOn, repairCall, repairOn, searchTools, sleep, toolSearchOn, verifyOn,
} from './harness-max.js';

/** commands: the tools this reply may call (command-io.ts holds the model to them); none for a last answer. deadlineMs: what is left of the job's time; a model that can stop part way through a reply should stop by then. onText hears the reply as it is written. */
export type LoopModel = (turns: ChatTurn[], opts: { maxTokens: number; deadlineMs?: number; commands?: string[]; onText?: (t: string) => void }) => Promise<string>;

export interface ToolStep {
  tool: string;
  arguments: unknown;
  result: string;
  ms: number;
  ok: boolean;
}

export interface LoopEvent { type: 'model' | 'text' | 'tool' | 'tool-end' | 'answer'; step: number; tool?: string; text?: string; args?: string; ok?: boolean; ms?: number }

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
  /** Stops the job at once, also in the middle of a reply or while it waits. */
  signal?: AbortSignal;
  /** What the person added while the job runs; taken before every step and before an answer is accepted. */
  inbox?: () => string[];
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
  /**
   * The overkill harness (harness-max.ts). Each is read from its switch when left out.
   *   toolSearch  only core tools written out, the rest listed by name and loaded with tool_search
   *   verify      one more turn to check the answer against the tool results
   *   maxMs       a time limit for the job (0 = none)
   *   retries     times a model call that throws is tried again
   *   repair / parallel / cycleNudge / planFirst / transcript   see harness-max.ts
   */
  toolSearch?: boolean;
  verify?: boolean;
  maxMs?: number;
  retries?: number;
  repair?: boolean;
  parallel?: boolean;
  cycleNudge?: boolean;
  planFirst?: boolean;
  transcript?: boolean;
  /** Retry wait base in ms (doubles each time). Default 500. */
  retryMs?: number;
}

export interface LoopResult {
  text: string;
  steps: ToolStep[];
  stoppedBy: 'answer' | 'max-steps' | 'repeat' | 'stopped' | 'error' | 'ask' | 'time-limit';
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

/** The same guide when the model writes command code (core/open-model/command-io.ts). */
export const COMMAND_GUIDE = [
  'You can act, not just talk: write a command, and what it gave back comes to you as result(...). Then run more commands or answer with say.',
  'Use a command whenever the answer depends on files, the web or memory. Look before you change: read a file before editing it.',
  'Do not invent results. If a result says [not done], tell the person why or try another way.',
  'If no command fits a step and make_tool is offered, make the tool you need, then use it.',
  'When the job is finished, write only say(`...`) with the answer and what you did.',
].join('\n');

function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = Math.floor(max * 0.7), tail = max - head;
  return `${text.slice(0, head)}\n[... ${text.length - max} characters cut ...]\n${text.slice(-tail)}`;
}

const sizeOfTurns = (t: ChatTurn[]): number => t.reduce((n, x) => n + x.content.length + 8, 0);

const callKey = (c: ToolCall): string => `${c.name}:${JSON.stringify(c.arguments ?? {})}`;

/** The answers of a tool that was held back or refused rather than tried (Workbench.runTool's words). */
export const HELD = /\[not done\] (?:Needs approval:|Blocked by a hook:|Denied by |The tool gate says|The reply was stopped|It was stopped: the time limit|\S+ needs approval and none was given)/;

/** Runs one job. With `signal`, everything in it (the model's reply, a running command, a sub-agent) ends when the person stops it. */
export function runToolLoop(o: LoopOptions): Promise<LoopResult> {
  if (!o.signal) return toolLoop(o);
  const outer = stopSignal(), both = new AbortController(), stop = () => both.abort();
  const signals = outer ? [o.signal, outer] : [o.signal];
  for (const s of signals) { if (s.aborted) stop(); else s.addEventListener('abort', stop, { once: true }); }
  return runStoppable(both.signal, () => toolLoop({ ...o, signal: both.signal })).finally(() => { for (const s of signals) s.removeEventListener('abort', stop); });
}

async function toolLoop(o: LoopOptions): Promise<LoopResult> {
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
  const planFirst = o.planFirst ?? planFirstOn();
  const guide = [commandIoOn() ? COMMAND_GUIDE : AGENT_GUIDE, ...(planFirst && byName.has('todo_write') ? [PLAN_FIRST_GUIDE] : []), ...(cfg.guide ?? [])].join('\n');
  /**
   * Tool search: with a long tool list only the core tools are written out; the rest are one line each, and the model
   * loads the ones it needs with tool_search. A call to a listed tool still runs even before it is loaded.
   */
  let deferred: AgentTool[] = [];
  if ((o.toolSearch ?? toolSearchOn()) && offered.some(t => !CORE_TOOLS.has(t.name))) {
    deferred = offered.filter(t => !CORE_TOOLS.has(t.name) && t.name !== 'tool_search');
    if (!byName.has('tool_search')) { tools.push(TOOL_SEARCH); byName.set('tool_search', TOOL_SEARCH); }
    offered = [...offered.filter(t => CORE_TOOLS.has(t.name) && t.name !== 'tool_search'), byName.get('tool_search')!];
    o.ctx.loadTools = (query: string) => {
      const hits = searchTools(query, deferred);
      if (!hits.length) return `No tool matches "${query}". The tools you can load: ${deferred.map(t => t.name).join(', ') || 'none left'}.`;
      deferred = deferred.filter(t => !hits.includes(t));
      offered = [...offered, ...hits];
      resetSystem();
      return `Loaded ${hits.map(t => t.name).join(', ')}; they are written out with the other tools now:\n${hits.map(t => `- ${t.name}: ${t.description} Arguments: ${JSON.stringify(t.parameters.properties)}`).join('\n')}`;
    };
  }
  /** Notes the agent pinned (pin_context): always at the top, never cleaned or folded away. */
  const pins: string[] = [];
  const systemFor = (list: AgentTool[]) => [o.system.trim(), pins.length ? `Pinned notes (yours, kept whatever is cleaned):\n${pins.map((p, i) => `${i + 1}. ${p}`).join('\n')}` : '', list.length ? guide : '', toolsPrompt(list), deferredLine(deferred)].filter(Boolean).join('\n\n');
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
  // With draw-out.ts on, old turns are not folded into a summary: the model writes out what it holds of them itself.
  const history = o.history && contextCleanOn() ? cleanTurns(o.history, { fold: !drawOutOn() }).turns : (o.history ?? []);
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

  const retries = o.retries ?? modelRetries();
  const retryMs = o.retryMs ?? 500;
  const maxMs = o.maxMs ?? jobTimeLimitMs();
  const verify = o.verify ?? verifyOn();
  const repair = o.repair ?? repairOn();
  const parallel = o.parallel ?? parallelOn();
  const nudgeCycles = o.cycleNudge ?? cycleNudgeOn();
  const started = Date.now();
  // The time limit of the reply this job is for ("Answer in"). The last quarter of it is kept for writing the answer:
  // from then on no tool starts, and one still running is stopped.
  const limit = turnLimit();
  const toolsOver = (): boolean => typeof limit?.at === 'number' && limitLeftMs() <= (limit.at - started) / 4;
  let verified = false, nudged = false;
  const log = new Transcript(o.plugin ?? 'agent', o.transcript);
  log.add('start', { prompt: o.prompt.slice(0, 4000), tools: offered.map(t => t.name), deferred: deferred.map(t => t.name), maxSteps, maxMs });
  /** `p`, or null the moment the person stops the job. */
  const orStop = <T>(p: Promise<T>): Promise<T | null> => {
    const s = o.signal;
    if (!s) return p;
    if (s.aborted) { p.catch(() => undefined); return Promise.resolve(null); }
    return new Promise<T | null>((resolve, reject) => {
      const stop = () => resolve(null);
      s.addEventListener('abort', stop, { once: true });
      p.then(resolve, reject).finally(() => s.removeEventListener('abort', stop));
    });
  };
  const halted = (): LoopResult => done({ text: 'Stopped.', steps, stoppedBy: 'stopped', todos: o.ctx.todos });
  /** What arrived from outside since the last step: the person's words, and background agents that finished. */
  const arrivals = (): number => {
    const said = o.inbox?.() ?? [];
    for (const t of said) { turns.push({ role: 'user', content: `The person added while you work: ${t}\nTake it into account from here on; it wins over the request where they differ.` }); log.add('steer', { text: t.slice(0, 2000) }); }
    const back = o.ctx.background?.take() ?? [];
    for (const b of back) turns.push({ role: 'user', content: fit(`[background agent ${b.id} (${b.agent}) ${b.ok ? 'finished' : 'failed'}]\n${b.summary}`, 'agent_result') });
    return said.length + back.length;
  };
  const done = (r: LoopResult): LoopResult => {
    if (r.stoppedBy !== 'answer') o.ctx.background?.stopAll(); log.add('end', { stoppedBy: r.stoppedBy, text: r.text.slice(0, 4000), steps: r.steps.length, ms: Date.now() - started }); return r; };

  /** The caller ended it, or the person typed /stop (core/chat-stop.ts). */
  const stopAsked = (): boolean => o.shouldStop?.() === true || stopSignal()?.aborted === true;

  /** One model call, tried again (backing off) when it throws: a busy engine or a dropped worker is often gone a moment later. */
  const ask = async (withTools = true): Promise<string> => {
    for (let attempt = 0; ; attempt++) {
      // The job's time limit also bounds each reply: one reply of 1024 pieces could otherwise outlast the whole job.
      // The reply's own time limit holds it too, in the model itself (open-brain.ts).
      const left = maxMs > 0 ? Math.max(1000, maxMs - (Date.now() - started)) : undefined;
      const commands = withTools ? [...byName.keys()] : [];
      let written = '', told = 0;
      const watch = o.onEvent && o.signal ? { onText: (t: string) => { written += t; if (Date.now() - told > 300) { told = Date.now(); o.onEvent!({ type: 'text', step: steps.length, text: written.slice(-4000) }); } } } : {};
      try { return (await orStop(o.model(turns, { maxTokens, commands, ...(left === undefined ? {} : { deadlineMs: left }), ...watch }))) ?? ''; }
      catch (e) {
        log.add('model-error', { attempt, error: (e as Error).message });
        if (attempt >= retries || stopAsked() || limitLeftMs() <= 0 || (maxMs > 0 && Date.now() - started > maxMs)) throw e;
        await sleep(retryMs * 2 ** attempt);
      }
    }
  };

  /** Runs a tool until the tools' time is over or the reply is stopped; what it started (a shell command) ends with it. */
  const inTime = async (run: () => string | Promise<string>): Promise<string> => {
    const outer = stopSignal();
    if (!limit && !outer) return run();
    const ctl = new AbortController();
    let look: ReturnType<typeof setInterval> | undefined;
    const ended = new Promise<never>((_, reject) => {
      const check = () => {
        if (!outer?.aborted && !toolsOver()) return;
        clearInterval(look);
        const why = new ToolError(outer?.aborted ? 'The reply was stopped.' : 'It was stopped: the time limit for this answer is nearly up.');
        reject(why); // first, so this is the result and not what the ended tool still says
        ctl.abort(why);
      };
      look = setInterval(check, 100); // the limit may be moved meanwhile
    });
    try { return await Promise.race([runStoppable(ctl.signal, async () => run()), ended]); } finally { clearInterval(look); }
  };

  /** One call run: repaired, checked, run, its result cleaned. Never throws. */
  const runCall = async (call: ToolCall, step: number): Promise<{ call: ToolCall; result: string; ok: boolean; ms: number; liveId: number }> => {
    let note = '';
    if (repair) { const r = repairCall(call, byName); call = r.call; note = r.note; }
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
      // Written into a file, the stand-in for a password would take the place of the real one.
      else if ((tool.permission === 'write' || tool.permission === 'edit') && HIDDEN_MARK.test(JSON.stringify(call.arguments))) {
        result = '[not done] "[password hidden]" stands for something in that file you are not shown, and writing it would erase the real one. Change the other lines with edit_file and leave that line out of old_text and new_text.';
        ok = false;
      }
      else {
        o.onEvent?.({ type: 'tool', step, tool: tool.name, args: argsLine(call.arguments) });
        try { result = await inTime(() => tool.run(call.arguments as Record<string, unknown>, o.ctx)); ok = !result.startsWith('[not done]'); }
        catch (e) { result = e instanceof ToolError ? `[not done] ${e.message}` : `[not done] It failed: ${(e as Error).message}`; ok = false; }
      }
    }
    if (note) result = `${note}\n${result}`;
    // A saved password never reaches the model, whichever tool turned it up (passwords.ts).
    result = redactSecrets(result);
    const ms = Date.now() - t0;
    o.onEvent?.({ type: 'tool-end', step, tool: call.name, ok, ms, text: result.slice(0, 1500) });
    // A tool a rule or the person did not let run has not failed; a name the model made up is the model's mistake, not a part.
    if (tool) reportPart({ kind: 'tool', id: tool.name, ok, ms, ...(ok ? {} : { detail: result.slice(0, 600), held: HELD.test(result) }) });
    return { call, result, ok, ms, liveId };
  };

  /** A result too long for the context is cut, but kept whole (zipped) so unzip_context can bring it back. */
  const fit = (result: string, tool: string): string => {
    // What unzip_context brings back is what the agent asked to see whole; the squeeze shortens it later like any result.
    if (result.length <= resultChars || tool === 'unzip_context') return result;
    stash.push({ id: stash.length + 1, role: 'tool', label: result.replace(/\s+/g, ' ').slice(0, 100), zipped: gzipSync(Buffer.from(result, 'utf8')), chars: result.length });
    if (stash.length > 200) stash.shift();
    const id = stash[stash.length - 1].id;
    const back = byName.has('unzip_context') ? ` The whole result is zipped as piece ${id}; unzip_context ${id} brings it back.` : '';
    return `${cut(result, resultChars)}${back ? `\n[${back.trim()}]` : ''}`;
  };

  /** Out of steps or time: one last turn with no tools, so the person gets an answer rather than a half-made call. */
  const finalAnswer = async (lastText: string, why: 'max-steps' | 'time-limit'): Promise<LoopResult> => {
    // No time for another turn: what it said so far is the answer.
    if (limitLeftMs() < 500) return done({ text: lastText || 'I ran out of time before finishing.', steps, stoppedBy: 'time-limit', todos: o.ctx.todos });
    turns.push({ role: 'assistant', content: lastText });
    turns.push({ role: 'user', content: why === 'max-steps' ? `You have used all ${maxSteps} tool steps. Do not call any more tools. Answer now with what you found and what is left to do.` : `The time for this job${limit?.at == null ? ` (${Math.round(maxMs / 1000)} s)` : ''} is up. Do not call any more tools. Answer now with what you found and what is left to do.` });
    const fallback = why === 'max-steps' ? 'I ran out of tool steps before finishing.' : 'I ran out of time before finishing.';
    try {
      const last = parseToolCalls(await ask(false), byName.keys());
      return done({ text: last.text || lastText || fallback, steps, stoppedBy: why, todos: o.ctx.todos });
    } catch (e) {
      return done({ text: `${fallback} (${(e as Error).message})`, steps, stoppedBy: why, todos: o.ctx.todos });
    }
  };

  for (let step = 1; ; step++) {
    if (stopAsked()) return halted();
    arrivals();
    let reply: string;
    try {
      o.onEvent?.({ type: 'model', step });
      reply = await ask();
    } catch (e) {
      return done({ text: `The model failed: ${(e as Error).message}`, steps, stoppedBy: 'error', todos: o.ctx.todos });
    }
    if (stopAsked()) return halted();
    log.add('model', { step, reply: reply.slice(0, 8000) });
    const parsed = parseToolCalls(reply, byName.keys());
    if (!parsed.calls.length && !parsed.broken.length) {
      // Not finished yet when a background agent still works or the person just added something: that comes first.
      const outOfTime = maxMs > 0 && Date.now() - started > maxMs;
      if (step <= maxSteps && !outOfTime) {
        const bg = o.ctx.background;
        if (bg?.pending()) await orStop(bg.next(maxMs > 0 ? Math.max(0, maxMs - (Date.now() - started)) : 600_000));
        if (stopAsked()) return halted();
        const at = turns.length;
        if (arrivals()) { if (parsed.text) turns.splice(at, 0, { role: 'assistant', content: parsed.text }); continue; }
      }
      // Self-check (NEUROCLAW_AGENT_VERIFY): after using tools, one more look before the answer goes out.
      if (verify && !verified && steps.length && parsed.text && !toolsOver()) {
        verified = true;
        turns.push({ role: 'assistant', content: parsed.text });
        turns.push({ role: 'user', content: VERIFY_PROMPT });
        log.add('verify', { step });
        continue;
      }
      o.onEvent?.({ type: 'answer', step, text: parsed.text });
      return done({ text: parsed.text, steps, stoppedBy: 'answer', todos: o.ctx.todos });
    }
    if (step > maxSteps) return finalAnswer(parsed.text, 'max-steps');
    if (toolsOver() || (maxMs > 0 && Date.now() - started > maxMs)) return finalAnswer(parsed.text, 'time-limit');
    turns.push({ role: 'assistant', content: parsed.text, toolCalls: parsed.calls });
    for (const b of parsed.broken) turns.push({ role: 'tool', content: `That tool call could not be read as JSON: ${b.slice(0, 200)}. Write it as {"name": ..., "arguments": {...}}.` });
    for (const call of parsed.calls) {
      const key = callKey(call);
      recent.push(key);
      if (recent.length >= 3 && recent.slice(-3).every(k => k === key)) {
        const text = parsed.text || `I kept repeating the same step (${call.name}) without getting further, so I stopped.`;
        return done({ text, steps, stoppedBy: 'repeat', todos: o.ctx.todos });
      }
    }
    // A loop of two or three calls (A,B,A,B): pointed out once; if it goes round once more after that, stopped.
    let cycleNote = '';
    if (nudgeCycles) {
      const times = cycleCount(recent);
      if (times >= 3 && nudged) {
        const text = parsed.text || 'I kept going round the same few steps without getting further, so I stopped.';
        return done({ text, steps, stoppedBy: 'repeat', todos: o.ctx.todos });
      }
      if (times >= 2 && !nudged) { nudged = true; cycleNote = cycleNudge(times); }
    }
    // Several read-only calls in one reply run at the same time; anything that can change something runs one by one.
    const safe = (c: ToolCall) => { const t = byName.get(repair ? repairCall(c, byName).call.name : c.name); return !!t && PARALLEL_SAFE.has(t.permission); };
    const ran = parallel && parsed.calls.length > 1 && parsed.calls.every(safe)
      ? await Promise.all(parsed.calls.map(c => runCall(c, step)))
      : await (async () => { const out = []; for (const c of parsed.calls) out.push(await runCall(c, step)); return out; })();
    for (const r of ran) {
      let { result } = r;
      if (r.ok && r.call.name === 'make_tool') {
        const fresh = await takeNewTools();
        if (fresh.length) result += ` It is ready now: call ${fresh.join(', ')} in your next step.`;
      }
      // The command is written down in the Bun command log (core/bun-commands.ts), what the runtime runs by default.
      sharedBunCommands().record({ plugin: o.plugin ?? 'agent', command: r.call.name, input: r.call.arguments, output: result, ok: r.ok, ms: r.ms, id: r.liveId });
      steps.push({ tool: r.call.name, arguments: r.call.arguments, result: result.slice(0, 2000), ms: r.ms, ok: r.ok });
      log.add('tool', { step, tool: r.call.name, arguments: r.call.arguments, ok: r.ok, ms: r.ms, result: result.slice(0, 4000) });
      turns.push({ role: 'tool', content: fit(result, r.call.name) });
    }
    if (stopAsked()) return halted();
    if (toolsOver() && !stopAsked()) return finalAnswer(parsed.text, 'time-limit');
    if (cycleNote) turns.push({ role: 'user', content: cycleNote });
    // ask_user: the job ends with the question; the person's reply is the next message.
    if (o.ctx.asked) {
      const asked = o.ctx.asked;
      o.ctx.asked = undefined;
      const text = [parsed.text, askedText(asked)].filter(Boolean).join('\n\n');
      o.onEvent?.({ type: 'answer', step, text });
      return done({ text, steps, stoppedBy: 'ask', todos: o.ctx.todos });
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
