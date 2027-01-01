/**
 * One chat split between several agents, joined to the open model and the tools (core/split-chat.ts does the splitting).
 *
 * With the agent tool harness off, each agent is one reply from the open model. With it on (NEUROCLAW_AGENT_TOOLS, on by default) each
 * agent runs the ordinary tool loop with the tools its role needs: a researcher, writer or checker can only look things
 * up; a coder or helper can also change files and run commands. Every call still goes through the workbench's own
 * permissions, approvals, hooks and checkpoints, exactly as a tool call in an ordinary reply. Agents cannot start more
 * agents or stop to question the person.
 *
 * The five team modes (core/team-modes.ts) come through the same door, with the same model, tools and undo.
 */
import type { ChatTurn } from '../../models && skills/core/open-model/chat-format.js';
import { parallelAiOn } from '../../models && skills/core/open-model/open-brain.js';
import { hiveChat, hiveMindOn } from '../../models && skills/core/hive-chat.js';
import { MAX_PARTS, ROLES, runParts, splitChat, splitMode, tidyParts, type Role, type SplitOptions, type SplitResult, type SplitWish, type SplitWorker, type Team } from '../../models && skills/core/split-chat.js';
import { teamModeChat, teamModesOn } from '../../models && skills/core/team-modes.js';
import { agentToolsOn, contextFor, openModelLoop, toolsFor, type HarnessDeps, type PluginAccess } from './agent-executor.js';
import { guarded, type AgentTool } from './agent-tools.js';
import { runToolLoop, type LoopModel } from './tool-loop.js';
import { findAgent } from './agents.js';
import type { EngineCall, Workbench } from './workbench.js';

export interface SplitRequest { wish: SplitWish; system: string; history: ChatTurn[]; prompt: string; maxTokens: number; deadlineMs?: number; onText?: (t: string) => void }

/** What an agent may not do: start more agents, or stop to ask the person. */
const NOT_FOR_AGENTS = new Set(['agent', 'split_chat', 'ask_user']);
/** The workbench agent whose permissions a role gets. */
const permissionsFor = (role: Role): string => (role === 'coder' || role === 'helper' ? 'build' : 'plan');

/** The tools agents talk to each other with. */
export function teamTools(me: string, team: Team): AgentTool[] {
  const others = team.names.filter(n => n !== me);
  return [
    { name: 'share_note', permission: 'chat', description: 'Tell every other agent something they should know.',
      parameters: { type: 'object', properties: { note: { type: 'string' } }, required: ['note'] },
      async run(a) { team.board.add(me, '*', String(a.note ?? '')); return 'Shared.'; } },
    { name: 'read_notes', permission: 'chat', description: 'Read what the other agents have shared so far.',
      parameters: { type: 'object', properties: {} },
      async run() { return team.board.for(me).map(n => `- ${n.from}: ${n.text}`).join('\n') || 'Nothing shared yet.'; } },
    { name: 'ask_agent', permission: 'chat', description: `Ask another agent a question and get its answer. Agents: ${others.join(', ')}.`,
      parameters: { type: 'object', properties: { agent: { type: 'string', enum: others }, question: { type: 'string' } }, required: ['agent', 'question'] },
      async run(a) {
        const to = others.find(n => n.toLowerCase() === String(a.agent ?? '').toLowerCase());
        if (!to) return `[not done] There is no agent called "${String(a.agent ?? '')}".`;
        return await team.ask(me, to, String(a.question ?? '')) || '[not done] It had no answer.';
      } },
  ];
}

/** An agent's part done with the tool loop. */
export function toolWorker(model: LoopModel, wb: Workbench, plugins: PluginAccess | null): SplitWorker {
  return async (part, turns, opts, team) => {
    const agent = findAgent(wb.agents(), permissionsFor(part.role))!;
    const call = {
      agent,
      runTool: ((r, fn) => wb.runTool({ ...r, agent: r.agent ?? agent.name }, fn)) as EngineCall['runTool'],
      subagents: async () => [],
    };
    const tools = [...(await toolsFor(agent, wb, plugins)).filter(t => !NOT_FOR_AGENTS.has(t.name)), ...(team.names.length > 1 ? teamTools(part.name, team) : [])];
    const r = await runToolLoop({
      plugin: `agents/${part.name.toLowerCase()}`, model, tools, ctx: contextFor(call, wb, wb.root, plugins),
      system: `${turns[0].content}\n\nWorkspace folder: ${wb.root}`, history: turns.slice(1, -1), prompt: turns[turns.length - 1].content,
      maxTokens: Math.max(1024, opts.maxTokens), ...(opts.deadlineMs !== undefined ? { maxMs: opts.deadlineMs } : {}),
    });
    if (r.stoppedBy === 'error') throw new Error(r.text);
    return { text: r.text, tools: [...new Set(r.steps.map(s => s.tool))] };
  };
}

function setup(deps: HarnessDeps): { model: LoopModel; work?: SplitWorker; concurrency: number; wb: Workbench | null } | null {
  const model = (deps.model ?? openModelLoop)();
  if (!model) return null;
  const wb = (deps.on ?? agentToolsOn)() ? deps.workbench() : null;
  return {
    model, wb,
    ...(wb ? { work: toolWorker(model, wb, deps.plugins?.() ?? null) } : {}),
    // Batched writing, or tools (one agent waits on a page or a command while another writes): several at once.
    // Otherwise they take turns on the one model, and each reads the notes of the ones before it.
    concurrency: parallelAiOn() ? MAX_PARTS : wb ? 3 : 1,
  };
}

/** The chat hook (llm.js openModelReply): the whole message split, or null to answer it the ordinary way. */
export async function splitTurn(req: SplitRequest, deps: HarnessDeps): Promise<SplitResult | null> {
  // A team mode and the hive mind have switches of their own, already part of the wish on the way in; read again here so `off` holds everywhere.
  const { mode, kind } = req.wish;
  const on = mode ? teamModesOn() : kind === 'hive' ? hiveMindOn() : splitMode() !== 'off';
  const s = on ? setup(deps) : null;
  if (!s) return null;
  // One checkpoint for the reply, as an ordinary one has, so undo puts back what every agent changed.
  const opened = !!s.wb && !s.wb.checkpoints.open;
  if (opened) s.wb!.checkpoints.begin(`chat: ${req.prompt.replace(/\s+/g, ' ').slice(0, 60)}`);
  try {
    return await (mode ? teamModeChat : kind === 'hive' ? hiveChat : splitChat)(req.wish, {
      prompt: req.prompt, system: req.system, history: req.history, model: s.model, work: s.work, concurrency: s.concurrency, maxTokens: req.maxTokens,
      ...(req.deadlineMs !== undefined ? { totalMs: req.deadlineMs } : {}), ...(req.onText ? { onText: req.onText } : {}),
    });
  } finally { if (opened) s.wb!.checkpoints.end(); }
}

/** The tool the AI splits a job with by itself, in the middle of a reply. Null when splitting is switched off. */
export function splitTool(base: Pick<SplitOptions, 'prompt' | 'system' | 'history' | 'maxTokens'>, deps: HarnessDeps, onSplit?: (r: SplitResult) => void): AgentTool | null {
  if (splitMode() === 'off') return null;
  return {
    name: 'split_chat', permission: 'agent',
    description: `Split the work between 2 to ${MAX_PARTS} agents that each do a different part and share notes; you get all their results. Use it when the request holds separate jobs. after: numbers of earlier parts a part needs first.`,
    parameters: { type: 'object', properties: { parts: { type: 'array', items: { type: 'object', properties: { role: { type: 'string', enum: [...ROLES] }, task: { type: 'string' }, after: { type: 'array', items: { type: 'integer' } } }, required: ['task'] } } }, required: ['parts'] },
    async run(a, ctx) {
      const parts = tidyParts(Array.isArray(a.parts) ? a.parts : []);
      if (parts.length < 2) return '[not done] Give at least two different parts, each with a task.';
      return guarded(ctx, { tool: 'agent', target: 'split' }, async () => {
        const s = setup(deps);
        const r = s && await runParts(parts, { ...base, model: s.model, work: s.work, concurrency: s.concurrency });
        if (!r) return '[not done] None of the agents finished.';
        onSplit?.(r);
        return r.parts.map(p => `[${p.name}: ${p.task}]\n${p.status === 'done' ? p.text : `not done: ${p.why}`}`).join('\n\n');
      });
    },
  };
}
