/**
 * The agent tool harness joined to the open model: what makes the workbench (and, with the switch on, the chat) an agent
 * that uses tools instead of a model that only talks.
 *
 * Switched on with NEUROCLAW_AGENT_TOOLS=1. It is off by default (AGENTS.md: a change that might make the AI worse waits
 * behind an off-by-default switch until it is shown to help): a small model offered tools can call one when a plain
 * answer was wanted, and every tool step costs a model turn. With it off, everything works exactly as before.
 *
 * With it on:
 *   - workbench turns (`neuroclaw run`, the terminal interface, POST /api/workbench/run) and sub-agents run the tool loop
 *     (tool-loop.ts) on the open model whenever the model is ready; until then the old engine answers.
 *   - chat (POST /api/chat) runs the same loop for the open model's reply (llm.js openModelReply), with the mesh still
 *     running around it, and the plugins no longer grab ordinary messages before the model sees them: they are one
 *     tool (use_plugin) the model chooses, so "write a poem" is not taken by a plugin that matched a word.
 *
 * Risky tools (bash, writing and editing files, fetching pages, reading outside the workspace, tool servers) wait for the
 * owner. In the server the wait is an approval in the agent's own tool gate, the same list as every other held tool
 * (Settings > Safety), with the gate's danger protocol, security model and judge in front of it; in the terminal it is a
 * question on the screen. Nobody answering within NEUROCLAW_AGENT_APPROVAL_WAIT_MS (default 5 minutes) is a no, and the
 * model is told so.
 */
import { openBrain } from '../../models && skills/core/open-model/open-brain.js';
import type { ChatTurn } from '../../models && skills/core/open-model/chat-format.js';
import { HOLD_SCORE, type ToolGate } from '../../models && skills/core/tool-safety.js';
import { BUILTIN_TOOLS, mcpTool, toolsForAgent, type AgentTool, type ToolContext } from './agent-tools.js';
import { runToolLoop, toolsUsedLine, type LoopModel, type LoopResult } from './tool-loop.js';
import type { EngineCall, Executor, ToolRequest, Workbench } from './workbench.js';
import type { AgentDef } from './agents.js';

export function agentToolsOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return /^(1|on|true|yes)$/i.test((env.NEUROCLAW_AGENT_TOOLS ?? '').trim());
}

export const approvalWaitMs = (env: NodeJS.ProcessEnv = process.env): number => {
  const n = Number(env.NEUROCLAW_AGENT_APPROVAL_WAIT_MS);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 60 * 60 * 1000) : 5 * 60 * 1000;
};

/** NeuroClaw's plugins, as the use_plugin tool reaches them. */
export interface PluginAccess { list(): Array<{ id: string; description: string }>; run(id: string, request: string): Promise<{ status: string; text: string }> }

/** The open model as the loop's model, or null while it is not ready. */
export function openModelLoop(): LoopModel | null {
  const brain = openBrain();
  if (!brain.ready) return null;
  return async (turns, opts) => (await brain.chat(turns, { maxTokens: opts.maxTokens })).text;
}

/** The workbench tool name -> the agent tool gate's id (core/tool-safety.ts RISKY_TOOLS). */
export function gateIdFor(tool: string): string {
  if (tool === 'bash' || tool === 'shell') return 'terminal';
  if (tool === 'edit' || tool === 'write' || tool === 'delete' || tool === 'read') return 'file-system';
  if (tool === 'fetch' || tool === 'web') return 'browser';
  return 'agent-tools';
}

/**
 * The workbench's `approve`, answered by the agent's tool gate: the call is put in the gate's approval list (marked
 * inline, so approving it runs nothing there: the waiting loop runs it) and this waits for a person, the judge or the
 * security model to decide. A gate that does not hold the tool (complete access, or asking switched off for it) is a yes.
 */
export function gateApprover(gate: () => Pick<ToolGate, 'checkAsync' | 'get' | 'waitFor'>, waitMs: () => number = approvalWaitMs) {
  return async (req: ToolRequest, why: string): Promise<boolean> => {
    const g = gate();
    const what = `${req.tool}${req.target ? `: ${req.target}` : ''}`;
    const request = `[agent tool] ${what}${why ? ` (${why})` : ''}`.slice(0, 600);
    const d = await g.checkAsync(gateIdFor(req.tool), request, HOLD_SCORE, true, { inline: true });
    if (d.allow === true) return true;
    const id = (d as { approvalId: string }).approvalId;
    if (!id) return false;
    const now = g.get(id)?.status;
    if (now === 'approved') return true;
    if (now !== 'pending') return false;
    return (await g.waitFor(id, waitMs())) === 'approved';
  };
}

/** Every tool for one job: the built-in ones, use_plugin when plugins are reachable, and the tool servers' tools. */
export async function toolsFor(agent: AgentDef, wb: Workbench | null, plugins?: PluginAccess | null): Promise<AgentTool[]> {
  let all = BUILTIN_TOOLS.filter(t => t.name !== 'use_plugin' || !!plugins);
  if (wb && wb.mcp.configs().some(c => !c.problem)) {
    try { const { tools } = await wb.mcp.tools(); all = [...all, ...tools.slice(0, 40).map(t => mcpTool(t.server, t))]; } catch { /* a tool server that will not start leaves the rest */ }
  }
  return toolsForAgent(all, agent);
}

export function contextFor(call: Pick<EngineCall, 'runTool' | 'subagents' | 'agent'>, wb: Workbench | null, root: string, plugins?: PluginAccess | null): ToolContext {
  return {
    root, todos: [], agent: call.agent.name,
    runTool: (req, fn) => call.runTool(req, fn),
    subagents: (jobs) => call.subagents(jobs),
    memory: wb ? { remember: (k, t) => wb.memory.remember(k, t), recall: (q, n) => wb.memory.recall(q, n) } : undefined,
    plugins: plugins ?? undefined,
    mcp: wb ? { call: (s, t, a, ag) => wb.mcp.call(s, t, a, ag) } : undefined,
  };
}

/** The workbench history as the model's turns. */
const historyTurns = (call: Pick<EngineCall, 'history'>): ChatTurn[] =>
  call.history.filter(m => m.role === 'user' || m.role === 'assistant' || m.summary).slice(-12).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.summary ? `(Summary of earlier conversation) ${m.content}` : m.content }));

export interface HarnessDeps {
  workbench(): Workbench | null;
  plugins?(): PluginAccess | null;
  /** The model; the open model by default. Null while it is not ready (the fallback answers). */
  model?(): LoopModel | null;
  on?(): boolean;
}

/** The workbench's executor with the harness in front: the tool loop when switched on and the model is ready, the old engine otherwise. */
export function toolLoopExecutor(fallback: Executor, deps: HarnessDeps): Executor {
  return async (call) => {
    const model = (deps.on ?? agentToolsOn)() ? (deps.model ?? openModelLoop)() : null;
    if (!model) return fallback(call);
    const wb = deps.workbench();
    const plugins = deps.plugins?.() ?? null;
    const tools = await toolsFor(call.agent, wb, plugins);
    const r = await runToolLoop({
      model, system: call.system, history: historyTurns(call), prompt: call.prompt, tools,
      ctx: contextFor(call, wb, wb?.root ?? process.cwd(), plugins),
      maxTokens: call.route.effort === 'high' ? 1536 : call.route.effort === 'low' ? 512 : 1024,
    });
    return withToolsLine(r);
  };
}

export function withToolsLine(r: LoopResult): string {
  const line = toolsUsedLine(r.steps);
  return line ? `${r.text}\n\n(${line})` : r.text;
}

/**
 * One chat reply through the harness (the hook llm.js openModelReply calls). Returns null when the harness is off or the
 * model is not ready, and the chat answers as it always did.
 */
export async function chatToolTurn(
  req: { system: string; history: ChatTurn[]; prompt: string; maxTokens: number },
  deps: HarnessDeps,
): Promise<{ text: string; result: LoopResult } | null> {
  if (!(deps.on ?? agentToolsOn)()) return null;
  const model = (deps.model ?? openModelLoop)();
  const wb = deps.workbench();
  if (!model || !wb) return null;
  const agent = wb.agents().find(a => a.name === 'build')!;
  const plugins = deps.plugins?.() ?? null;
  const call = {
    agent,
    runTool: ((r, fn) => wb.runTool({ ...r, agent: r.agent ?? agent.name }, fn)) as EngineCall['runTool'],
    subagents: (jobs: Array<{ agent: string; prompt: string }>) => wb.subagents(jobs, 0),
  };
  const tools = await toolsFor(agent, wb, plugins);
  const system = [req.system, wb.instructions.render(wb.instructions.load(wb.root)), `Workspace folder: ${wb.root}`].filter(Boolean).join('\n\n');
  // One checkpoint for the reply, as a workbench turn has, so undo puts back everything this reply changed.
  const opened = !wb.checkpoints.open;
  if (opened) wb.checkpoints.begin(`chat: ${req.prompt.replace(/\s+/g, ' ').slice(0, 60)}`);
  try {
    const result = await runToolLoop({ model, system, history: req.history, prompt: req.prompt, tools, ctx: contextFor(call, wb, wb.root, plugins), maxTokens: req.maxTokens });
    return { text: withToolsLine(result), result };
  } finally {
    if (opened) wb.checkpoints.end();
  }
}

/** The plugin registry as use_plugin reaches it: the switched-on plugins, each call through the registry's own gate. */
export function pluginAccessFrom(registry: {
  listActivePlugins(): Array<{ id: string; description?: string; name?: string }>;
  runTool(id: string, input: string): Promise<{ status: string; text: string }>;
}): PluginAccess {
  return {
    list: () => registry.listActivePlugins().map(p => ({ id: p.id, description: String(p.description ?? p.name ?? '').slice(0, 120) })),
    run: (id, request) => registry.runTool(id, request),
  };
}
