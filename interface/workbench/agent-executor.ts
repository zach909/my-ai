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
import { outsideLimit, stopSignal } from '../../models && skills/core/ai-lane.js';
import { forToolLoop } from '../../models && skills/core/open-model/command-io.js';
import type { ChatTurn } from '../../models && skills/core/open-model/chat-format.js';
import { HOLD_SCORE, type ToolGate } from '../../models && skills/core/tool-safety.js';
import { BUILTIN_TOOLS, foreverJobTools, mcpTool, toolsForAgent, type AgentTool, type ToolContext } from './agent-tools.js';
import { kosTools } from './kos-tools.js';
import { CHAT_TOOLS, TEXTING_GUIDE, newChatActions, type ChatActions } from './chat-tools.js';
import { AutonomyLoop, autonomyOn, autonomyTools, isKilled, recentWants, sharedAutonomy, type AgendaTask, type Checker } from './autonomy.js';
import { automationTools, sharedAutomations } from './automations.js';
import { sharedWakeHub, wakeHookTools, wakeHooksOn } from './wake-hooks.js';
import { activeProfile, dialsFor, loadProfiles } from './dial-profiles.js';
import { withoutBlankFiles } from './blank-files.js';
import { CLEAN_CONTEXT, CONTEXT_TOOLS } from './context-cleaner.js';
import { passwordTools } from './passwords.js';
import { musicTools } from './music-tool.js';
import { codeTools as codeLookupTools } from './code-tools.js';
import { runtimeTools } from './runtime-tools.js';
import { databaseTools } from './database-tool.js';
import { studioTools } from './studio-tool.js';
import { codeTools } from './code-tool.js';
import { userTools } from './user-tools.js';
import { storeTools } from './store-tools.js';
import { bodyTools } from './body-tool.js';
import { commandLoopsOn } from '../../models && skills/core/command-loop.js';
import { loopTools } from './loop-tools.js';
import { extensionTools, sharedExtensions } from './extensions.js';
import { runAutonomously } from '../../models && skills/core/user-context.js';
import { researchRunner } from '../../models && skills/core/research-chain.js';
import { findingsNote } from '../../models && skills/core/open-model/research-skill.js';
import { runToolLoop, toolsUsedLine, type LoopModel, type LoopResult } from './tool-loop.js';
import { featureSkillsOn } from '../../models && skills/core/open-model/feature-skills.js';
import { afterTask, selfExtendMode } from './self-extend.js';
import { improveHarness } from './self-improve.js';
import { SANDBOX_TOOL, sandboxOn } from './sandbox.js';
import { aiPluginsOn, learnAfter, learnTools, learnedGuide, pluginTools, selfLearnOn, useLearnModel, wentWell } from './self-learn.js';
import { fillTemplate, guideLearnable, learnScope, learnables, learned, pickToolsLearnable, registerLearnable, resultCharsLearnable, routeGuide, settle, stepsLearnable, templateLearnable, toolNoteLearnable } from './learnables.js';
import type { HarnessConfig } from './harness-config.js';
import { harnessConfig } from './harness-config.js';
import { maxTools } from './harness-max.js';
import { browserTools, browserToolsInHarness, sharedBrowserBridge } from './browser-bridge.js';
import type { EngineCall, Executor, ToolRequest, Workbench } from './workbench.js';
import type { AgentDef } from './agents.js';
import { reportPart } from '../../plugin_manager/observe.js';
import { BACKGROUND_TOOLS, BackgroundAgents } from './background-agents.js';
import { fullToolsOn } from './full-harness.js';
import type { LivePart } from './live-turns.js';
import type { LoopEvent } from './tool-loop.js';
import { partNote, partsWithNotes, scoredBy } from './part-notes.js';
import { skillFiles, skillFileTools } from './skill-files.js';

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
  return async (turns, opts) => {
    const r = await brain.chat(turns, { maxTokens: opts.maxTokens, ...(opts.commands ? { commands: opts.commands } : {}), ...(typeof opts.deadlineMs === 'number' ? { deadlineMs: opts.deadlineMs } : {}), ...(opts.onText ? { onText: opts.onText } : {}) });
    return forToolLoop(r.text, r.calls);
  };
}

/**
 * The feature net skills as the loop's tool picker (NEUROCLAW_FEATURE_SKILLS=on): each NeuroClaw feature is a skill on
 * the open model's state that wakes only when a request needs it, and only woken features' tools are shown.
 */
export function openModelPicker(): ((prompt: string, names: string[]) => Promise<string[] | null>) | undefined {
  if (!featureSkillsOn()) return undefined;
  return async (prompt, names) => (await openBrain().featureTools(prompt, names))?.tools ?? null;
}

/**
 * After a task through the harness (NEUROCLAW_SELF_EXTEND=on): the AI's tools on trial are counted, a hard task gets
 * a look back that may make a tool (which grows its own feature skill), and every few hard tasks the measured
 * self-improvement loop runs (self-extend.ts). Runs after the reply is sent; a failure never reaches the person.
 */
export function selfExtendAfter(prompt: string, r: LoopResult, model: LoopModel, ctx: ToolContext, known: () => string[]): void {
  if (selfExtendMode() === 'off') return;
  const log = (_k: string, text: string) => { try { sharedAutonomy().log.add('planted', text, { from: 'agent' }); } catch { /* best effort */ } };
  // Learning, not part of the answer: the answer's time limit does not cut it short.
  void outsideLimit(() => afterTask(prompt, r, {
    model, ctx, ext: sharedExtensions(), known, log,
    grow: async (tool) => { await openBrain().growFeatureSkill(tool); },
    improve: (byOwner) => improveHarness({ model, rounds: 1, byOwner, onLog: (line) => log('planted', `self-improvement: ${line}`) }),
  })).catch(() => undefined);
}

/**
 * After a task (NEUROCLAW_SELF_LEARN=on): the learned skills and plugins it used are scored, failing plugins are
 * rewritten and retested in the sandbox, weak skills get a rewrite tried side by side, and what went well becomes
 * examples that grow a net skill on the open model (self-learn.ts). Runs after the reply is sent.
 */
export function selfLearnAfter(prompt: string, r: LoopResult, model: LoopModel, used?: Map<string, 'value' | 'candidate'>): void {
  if (!selfLearnOn()) return;
  const log = (text: string) => { try { sharedAutonomy().log.add('planted', `self-learning: ${text}`, { from: 'agent' }); } catch { /* best effort */ } };
  // everything else that learns (learnables.ts): dials, made tools, and which tools and plugins work for what
  learnNotesFrom(r);
  // Outside the answer's time limit, as above.
  void outsideLimit(() => settle(prompt, used ?? new Map(), r, wentWell(r), model)).then(lines => lines.forEach(log)).catch(() => undefined);
  void outsideLimit(() => learnAfter(prompt, r, {
    model, log,
    trainNet: async (name, notes, about) => {
      const res = await openBrain().makeNetSkill(name, notes, about);
      return { installed: res.installed, detail: `held-out loss ${res.baseLoss.toFixed(3)} -> ${res.finalLoss.toFixed(3)}` };
    },
  })).catch(() => undefined);
}

/**
 * The built-in learnables (learnables.ts): the tool loop's step limit, and the text of every template tool the AI
 * made (each such tool reads its learned text when it runs).
 */
export function learnBuiltins(): void {
  const envSteps = Number(process.env.NEUROCLAW_AGENT_MAX_STEPS);
  registerLearnable(stepsLearnable(harnessConfig().maxSteps ?? (Number.isFinite(envSteps) && envSteps >= 4 && envSteps <= 40 ? Math.round(envSteps) : 12)));
}

/**
 * The harness itself, learned (Zach: "self learning harness"): its extra guidance lines, a note on each tool that has
 * failed, how much of a tool result the model reads, and whether the feature skills pick the tools. Read inside the
 * task's learn scope, so each is scored by how the task goes. Permissions, approvals, hooks, the autonomy level and
 * its checker are NOT learnable: they are the owner's safety settings, and the protected words keep any learned text
 * from touching them.
 */
export function learnedHarness(): { config: HarnessConfig | undefined; pick: boolean } {
  if (!selfLearnOn()) return { config: undefined, pick: true };
  const cfg = harnessConfig();
  registerLearnable(guideLearnable(cfg.guide ?? []));
  const envChars = Number(process.env.NEUROCLAW_AGENT_RESULT_CHARS);
  registerLearnable(resultCharsLearnable(cfg.resultChars ?? (Number.isFinite(envChars) && envChars >= 1000 && envChars <= 40_000 ? envChars : 6000)));
  registerLearnable(pickToolsLearnable());
  const notes: Record<string, string> = { ...(cfg.toolNotes ?? {}) };
  for (const l of learnables()) if (l.id.startsWith('harness:note:')) { const tool = l.id.slice(13); const n = learned(l.id, notes[tool] ?? ''); if (n) notes[tool] = n; else delete notes[tool]; }
  return {
    config: { ...cfg, guide: learned('harness:guide', cfg.guide ?? []), toolNotes: notes, resultChars: learned('harness:result_chars', cfg.resultChars ?? 6000) },
    // only learned where there is a picker (the feature skills switched on): otherwise there is nothing to choose
    pick: openModelPicker() ? learned('harness:pick_tools', true) : true,
  };
}

/** After a task, a tool that failed in it gets a note it can learn (tried from the next task on). */
export function learnNotesFrom(r: LoopResult): void {
  if (!selfLearnOn()) return;
  const notes = harnessConfig().toolNotes ?? {};
  for (const st of r.steps) if (!st.ok && !learnables().some(l => l.id === `harness:note:${st.tool}`)) { try { registerLearnable(toolNoteLearnable(st.tool, notes[st.tool] ?? '')); } catch { /* a protected note stays as it is */ } }
}

/** A made template tool that reads its learned text. */
function learningTemplateTool(t: AgentTool, spec: { name: string; template?: string; args?: Record<string, string> }): AgentTool {
  try { registerLearnable(templateLearnable(spec.name, String(spec.template ?? ''), Object.keys(spec.args ?? {}))); } catch { return t; }
  return { ...t, async run(a) { return fillTemplate(learned(`tool:${spec.name}`, String(spec.template ?? '')), a); } };
}

/** The steps limit for a task the owner did not set one for: learned when self-learning is on. */
const learnedSteps = (given: number | undefined): number | undefined => given ?? (selfLearnOn() ? learned('dial:max_steps', undefined as unknown as number) : undefined);

/** The system text with the learned skills that fit this request. */
export function withLearnedGuide(system: string, prompt: string): string {
  if (!selfLearnOn()) return system;
  const g = [learnedGuide(prompt), routeGuide(prompt)].filter(Boolean).join('\n');
  return g ? `${system}\n\n${g}` : system;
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
    // A yes that comes after the reply was stopped or its time ran out runs nothing any more.
    return (await g.waitFor(id, waitMs())) === 'approved' && stopSignal()?.aborted !== true;
  };
}

/**
 * Look something up the way the research skill does (research-chain.ts): a skill it already has, else learn the task
 * (report + skill), else investigate; the Store and wiki before the internet. Offered only when the system set it up.
 */
export const RESEARCH_TOOL: AgentTool = {
  name: 'research', permission: 'research',
  description: 'Look something up you do not know: uses a skill you already have for it, else researches it (the Store, then the wiki, then memory, then the internet) and, for a how-to, writes a report and makes a skill. Returns what held up, with numbered sources.',
  parameters: { type: 'object', properties: { question: { type: 'string', description: 'The question, in full.' } }, required: ['question'] },
  async run(args) {
    const run = researchRunner();
    const q = typeof args.question === 'string' ? args.question.trim() : '';
    if (!run) return '[not done] Research is not available here.';
    if (!q) return '[not done] Give the question to look up.';
    const r = await run(q.slice(0, 500));
    if (!r || !r.findings) return 'Nothing was found (the researcher may be busy with another question).';
    const made = r.report?.status === 'installed' ? `\nMade the skill "${r.report.skill?.name}" (report /learn-task?id=${r.report.id})${r.published ? ', shared in the Store' : ''}.` : '';
    return `${r.did === 'used-skill' ? 'Used a skill I already had.\n' : ''}${findingsNote(r.findings)}${made}`;
  },
};

/** The tools for making plugins, on their own when the rest of self-learning is off. */
const PLUGIN_TOOLS = ['make_plugin', 'improve_plugin', 'switch_plugin', 'list_learned'];

/** Every tool for one job: the built-in ones, use_plugin when plugins are reachable, and the tool servers' tools. */
export async function toolsFor(agent: AgentDef, wb: Workbench | null, plugins?: PluginAccess | null): Promise<AgentTool[]> {
  // KOS: its apps and AI OS layers need the plugins (they run through the tool gate); plans and the read-only command line do not.
  const kos = kosTools().filter(t => !!plugins || t.name === 'kos_plan' || t.name === 'kos_cli');
  // Self-tasks and triggers only with autonomy switched on (NEUROCLAW_AUTONOMY=1), which is off by default.
  let all = [...BUILTIN_TOOLS.filter(t => t.name !== 'use_plugin' || !!plugins), ...kos, ...(autonomyOn() ? autonomyTools() : []), ...(wakeHooksOn() && sharedWakeHub() ? wakeHookTools() : []), ...(sharedAutomations() ? automationTools() : []), CLEAN_CONTEXT, ...CONTEXT_TOOLS, ...passwordTools(), ...musicTools(), ...(plugins?.list().some(p => p.id === 'database') ? databaseTools() : []), ...(plugins?.list().some(p => p.id === 'studio') ? studioTools() : []), ...(plugins?.list().some(p => p.id === 'code') ? codeTools() : []), ...(researchRunner() ? [RESEARCH_TOOL] : []), ...foreverJobTools(), ...maxTools(), ...codeLookupTools(), ...runtimeTools(), ...userTools(), ...storeTools(), ...(commandLoopsOn() && openBrain().ready ? loopTools(() => openBrain().loopBrain()) : []), ...(fullToolsOn() ? [...(wb ? skillFileTools(() => skillFiles(wb.root)) : []), ...BACKGROUND_TOOLS] : []), ...(browserToolsInHarness() && sharedBrowserBridge().isConnected() ? browserTools() : [])];
  let all = [...BUILTIN_TOOLS.filter(t => t.name !== 'use_plugin' || !!plugins), ...kos, ...(autonomyOn() ? autonomyTools() : []), ...(wakeHooksOn() && sharedWakeHub() ? wakeHookTools() : []), ...(sharedAutomations() ? automationTools() : []), CLEAN_CONTEXT, ...CONTEXT_TOOLS, ...passwordTools(), ...musicTools(), ...(plugins?.list().some(p => p.id === 'database') ? databaseTools() : []), ...(plugins?.list().some(p => p.id === 'code') ? codeTools() : []), ...(researchRunner() ? [RESEARCH_TOOL] : []), ...foreverJobTools(), ...maxTools(), ...codeLookupTools(), ...runtimeTools(), ...userTools(), ...storeTools(), ...bodyTools(), ...(commandLoopsOn() && openBrain().ready ? loopTools(() => openBrain().loopBrain()) : []), ...(fullToolsOn() ? [...(wb ? skillFileTools(() => skillFiles(wb.root)) : []), ...BACKGROUND_TOOLS] : []), ...(browserToolsInHarness() && sharedBrowserBridge().isConnected() ? browserTools() : [])];
  if (wb && wb.mcp.configs().some(c => !c.problem)) {
    try { const { tools } = await wb.mcp.tools(); all = [...all, ...tools.slice(0, 40).map(t => mcpTool(t.server, t))]; } catch { /* a tool server that will not start leaves the rest */ }
  }
  // The expandable part (extensions.ts): the tools for making things, and the tools the AI made that are switched on.
  // A made chain calls the tools above, each judged as itself.
  const base = all;
  const ext = sharedExtensions();
  const make = extensionTools({ known: () => base.map(t => t.name), log: (_k, text) => { try { sharedAutonomy().log.add('planted', text, { from: 'agent' }); } catch { /* the log is best effort */ } } });
  const learning = selfLearnOn();
  if (learning) learnBuiltins();
  const specs = new Map(ext.list().filter(e => e.kind === 'tool').map(e => [e.name, e.spec as { name: string; kind?: string; template?: string; args?: Record<string, string> }]));
  const made = ext.tools(() => base).filter(t => !base.some(b => b.name === t.name)).map(t => {
    const sp = specs.get(t.name);
    return learning && sp?.kind === 'template' ? learningTemplateTool(t, { ...sp, name: t.name }) : t;
  });
  all = [...base, ...make, ...made];
  // The sandbox (sandbox.ts) and what the AI learns itself (self-learn.ts): its plugins always run in the sandbox.
  if (sandboxOn() || selfLearnOn()) all = [...all, SANDBOX_TOOL];
  if (selfLearnOn()) {
    const taken = all.map(t => t.name);
    all = [...all, ...learnTools({ known: () => taken }), ...pluginTools(undefined, () => base).filter(t => !taken.includes(t.name))];
  } else if (aiPluginsOn()) {
    // Without the rest of self-learning, the AI can still make, change and use plugins of every kind (app-plugins.ts).
    const taken = all.map(t => t.name);
    const making = learnTools({ known: () => taken }).filter(t => PLUGIN_TOOLS.includes(t.name));
    all = [...all, ...making, ...pluginTools(undefined, () => base).filter(t => !taken.includes(t.name))];
  }
  return toolsForAgent(all, agent);
}

/** The loop's side of a live turn: what it says as it works, the person's stop, and what they add. */
function liveLoop(live: LivePart | undefined) {
  if (!live) return {};
  live.listen();
  return { signal: live.signal, inbox: () => live.inbox(), onEvent: (e: LoopEvent) => live.emit(e) };
}

/** What was learned about single plugins, where the model reads about use_plugin. Read inside the job's learn scope. */
function withPluginNotes(tools: AgentTool[]): AgentTool[] {
  if (!selfLearnOn() || !tools.some(t => t.name === 'use_plugin')) return tools;
  const notes = partsWithNotes('plugin').map(id => ({ id, note: partNote('plugin', id) })).filter(x => x.note).slice(0, 12);
  return notes.length ? tools.map(t => (t.name === 'use_plugin' ? { ...t, description: `${t.description} ${notes.map(n => `About ${n.id}: ${n.note}`).join(' ')}` } : t)) : tools;
}

/** A job that ended without an answer is the agent not managing it, which is for the round review to look at. */
function reportJob(agent: string, r: LoopResult, t0: number): void {
  const ok = r.stoppedBy === 'answer' || r.stoppedBy === 'ask';
  reportPart({ kind: 'agent', id: agent, ok, ms: Date.now() - t0, ...(ok ? {} : { detail: r.stoppedBy === 'error' ? r.text : `ended by ${r.stoppedBy} after ${r.steps.length} steps`, held: r.stoppedBy === 'stopped' }) });
}

export function contextFor(call: Pick<EngineCall, 'runTool' | 'subagents' | 'agent' | 'live'>, wb: Workbench | null, root: string, plugins?: PluginAccess | null): ToolContext {
  return {
    root, todos: [], agent: call.agent.name,
    runTool: (req, fn) => call.runTool(req, fn),
    subagents: (jobs) => call.subagents(jobs),
    ...(fullToolsOn() ? { background: new BackgroundAgents((jobs) => call.subagents(jobs)) } : {}),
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
  /** More tools for a chat reply, made for that reply (the runner adds split_chat, split-turn.ts). */
  chatTools?(req: { system: string; history: ChatTurn[]; prompt: string; maxTokens: number }): AgentTool[];
}

/** The workbench's executor with the harness in front: the tool loop when switched on and the model is ready, the old engine otherwise. */
export function toolLoopExecutor(fallback: Executor, deps: HarnessDeps): Executor {
  return async (call) => {
    const model = (deps.on ?? agentToolsOn)() ? (deps.model ?? openModelLoop)() : null;
    if (!model) return fallback(call);
    const wb = deps.workbench();
    const plugins = deps.plugins?.() ?? null;
    const tools = await toolsFor(call.agent, wb, plugins);
    // A sub-agent has no session: its prompt is the model's words, not the person's.
    const ctx: ToolContext = { ...contextFor(call, wb, wb?.root ?? process.cwd(), plugins), ...(call.session ? { request: call.prompt } : {}) };
    useLearnModel(() => model);
    const t0 = Date.now();
    const run = learnScope(call.prompt, () => { const h = learnedHarness(); const note = partNote('agent', call.agent.name); return runToolLoop({
      ...liveLoop(call.live),
      model, system: withLearnedGuide(note ? `${call.system}\n\nLearned from earlier jobs: ${note}` : call.system, call.prompt), history: historyTurns(call), prompt: call.prompt, tools: withPluginNotes(tools), ctx, pickTools: h.pick ? openModelPicker() : undefined, config: h.config,
      maxTokens: call.route.effort === 'high' ? 1536 : call.route.effort === 'low' ? 512 : 1024, maxSteps: learnedSteps(undefined),
    }); });
    const r = await run.result;
    reportJob(call.agent.name, r, t0);
    // A job the person stopped says nothing about whether it was going well, so nothing is learned from it.
    if (r.stoppedBy === 'stopped') return withToolsLine(r);
    selfExtendAfter(call.prompt, r, model, ctx, () => tools.map(t => t.name));
    selfLearnAfter(call.prompt, r, model, scoredBy(run.used(), r.steps, call.agent.name));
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
/**
 * The chat page's dials, in the harness: effort is how persistent the agent is (how many tool steps it may take before
 * it must answer, 4 at 0 up to 24 at 100), questions is how readily it stops to ask instead of guessing.
 */
export function stepsForEffort(effort: unknown): number | undefined {
  return typeof effort === 'number' && Number.isFinite(effort) ? Math.round(4 + Math.min(100, Math.max(0, effort)) / 5) : undefined;
}
export function questionsGuide(questions: unknown): string {
  if (typeof questions !== 'number' || !Number.isFinite(questions)) return '';
  if (questions >= 67) return 'When the request is unclear or a step is risky, stop and ask the person a short question before going on.';
  if (questions <= 33) return 'Do not stop to ask questions: make a sensible choice, do the work, and say what you assumed.';
  return 'Ask a question only when you really cannot tell what the person wants.';
}

export async function chatToolTurn(
  req: { system: string; history: ChatTurn[]; prompt: string; maxTokens: number; effort?: number | null; questions?: number | null },
  deps: HarnessDeps,
): Promise<{ text: string; result: LoopResult & { chat: ChatActions } } | null> {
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
  const tools = [...await toolsFor(agent, wb, plugins), ...(deps.chatTools?.(req) ?? []), ...CHAT_TOOLS];
  useLearnModel(() => model);
  const system = [withLearnedGuide(req.system, req.prompt), TEXTING_GUIDE, questionsGuide(req.questions), wb.instructions.render(wb.instructions.load(wb.root)), `Workspace folder: ${wb.root}`].filter(Boolean).join('\n\n');
  const chat = newChatActions();
  const t0 = Date.now();
  // One checkpoint for the reply, as a workbench turn has, so undo puts back everything this reply changed.
  const opened = !wb.checkpoints.open;
  if (opened) wb.checkpoints.begin(`chat: ${req.prompt.replace(/\s+/g, ' ').slice(0, 60)}`);
  try {
    const ctx = { ...contextFor(call, wb, wb.root, plugins), request: req.prompt, chat };
    const run = learnScope(req.prompt, () => { const h = learnedHarness(); return runToolLoop({ model, system, history: req.history, prompt: req.prompt, tools: withPluginNotes(tools), ctx, maxTokens: req.maxTokens, maxSteps: learnedSteps(stepsForEffort(req.effort)), pickTools: h.pick ? openModelPicker() : undefined, config: h.config }); });
    const result = await run.result;
    reportJob(agent.name, result, t0);
    selfExtendAfter(req.prompt, result, model, ctx, () => tools.map(t => t.name));
    selfLearnAfter(req.prompt, result, model, scoredBy(run.used(), result.steps));
    // The texting tools are not "work", so they are left out of the tools-used line.
    const work = { ...result, steps: result.steps.filter(st => !CHAT_TOOLS.some(t => t.name === st.tool)) };
    return { text: withToolsLine(work), result: { ...result, chat } };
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
    // The request is the model's wording, so a file it names is not one the person asked for.
    run: (id, request) => withoutBlankFiles(() => registry.runTool(id, request)),
  };
}

// ── autonomy: running a task the agent gave itself ──

/** One agenda task through the tool loop, as the agent acting on its own (the danger protocol judges it so). */
export async function runAgendaTask(task: AgendaTask, deps: HarnessDeps): Promise<string> {
  const model = (deps.model ?? openModelLoop)();
  const wb = deps.workbench();
  if (!model || !wb) throw new Error('The open model is not ready, so the task waits.');
  const agent = wb.agents().find(a => a.name === 'general') ?? wb.agents().find(a => a.name === 'build')!;
  const plugins = deps.plugins?.() ?? null;
  const call = {
    agent,
    runTool: ((r, fn) => wb.runTool({ ...r, agent: r.agent ?? agent.name }, fn)) as EngineCall['runTool'],
    subagents: (jobs: Array<{ agent: string; prompt: string }>) => wb.subagents(jobs, 0),
  };
  // The task's own dials win, then the profile in force now (work, chill ...).
  const dials = dialsFor(task.dials, activeProfile(loadProfiles()).profile);
  return runAutonomously(async () => {
    const tools = await toolsFor(agent, wb, plugins);
    const opened = !wb.checkpoints.open;
    if (opened) wb.checkpoints.begin(`task: ${task.text.slice(0, 60)}`);
    try {
      const ctx = contextFor(call, wb, wb.root, plugins);
      const r = await runToolLoop({
        model, tools, ctx, prompt: task.text, pickTools: openModelPicker(),
        maxSteps: stepsForEffort(dials.effort),
        // The kill switch stops a running task at its next step.
        shouldStop: () => isKilled(),
        system: [agent.prompt, 'You are working on a task from your own agenda, with nobody watching. Do the safe part; anything that sends, buys, deletes or installs must wait for the owner. If the task has clear next steps, add them as follow-up tasks with add_task and after set to this task\'s id (' + task.id + '). When done, say in two or three sentences what you did and found.', questionsGuide(dials.questions), wb.instructions.render(wb.instructions.load(wb.root))].filter(Boolean).join('\n\n'),
      });
      selfExtendAfter(task.text, r, model, ctx, () => tools.map(t => t.name));
      return withToolsLine(r);
    } finally { if (opened) wb.checkpoints.end(); }
  });
}

/** With nothing on the agenda: one useful task, from what the agent remembers about the owner, or null. */
export async function proposeAgendaTask(deps: HarnessDeps): Promise<string | null> {
  const model = (deps.model ?? openModelLoop)();
  const wb = deps.workbench();
  if (!model || !wb) return null;
  const memory = wb.memory.all().slice(-12).map(m => `- ${m.text}`).join('\n');
  const done = sharedAutonomy().agenda.list().slice(-8).map(t => `- [${t.status}${t.feedback ? `, owner said ${t.feedback === 'up' ? 'good' : 'not useful'}` : ''}] ${t.text}`).join('\n');
  const wants = recentWants(8).map(w => `- ${w}`).join('\n');
  const reply = await model([
    { role: 'system', content: 'You pick ONE small, useful, safe task to do next for your owner, on your own: research, checking, tidying notes, preparing a draft. Never anything that sends, buys, deletes or installs. Answer with the task as one instruction to yourself, or NONE if nothing is worth doing.' },
    { role: 'user', content: `What you remember about the owner and their work:\n${memory || '(nothing yet)'}\n\nThings that happened that the owner may want (noticed, not acted on):\n${wants || '(none)'}\n\nRecent tasks:\n${done || '(none)'}\n\nOne task, or NONE:` },
  ], { maxTokens: 80 });
  const t = reply.replace(/^["'\s-]+|["'\s]+$/g, '').split('\n')[0].slice(0, 300);
  return t && !/^none\b/i.test(t) ? t : null;
}

let loop: AutonomyLoop | null = null;
/** Start the autonomy loop (the server does this when NEUROCLAW_AUTONOMY=1). One loop per process. */
/**
 * More for the watcher to look at, from NeuroClaw's own calendar and email plugins (local files, nothing leaves the
 * computer): the next day's events and unread mail subjects. Screen and sound are not read.
 */
export function pluginSenses(instance: (id: string) => unknown, now: () => number = Date.now): () => Promise<Array<{ source: string; key: string; text: string }>> {
  return async () => {
    const out: Array<{ source: string; key: string; text: string }> = [];
    const cal = instance('calendar') as { list?: (from?: number, to?: number) => Promise<Array<{ id: string; title: string; startTime: number; location?: string }>> } | undefined;
    if (cal?.list) {
      const t = now();
      for (const e of (await cal.list(t, t + 24 * 3600_000).catch(() => [])).slice(0, 20)) out.push({ source: 'calendar', key: `${e.id}@${e.startTime}`, text: `${e.title} at ${new Date(e.startTime).toISOString().slice(0, 16).replace('T', ' ')}${e.location ? ` in ${e.location}` : ''}` });
    }
    const mail = instance('email') as { inbox?: () => Promise<Array<{ id: string; from: string; subject: string; read: boolean }>> } | undefined;
    if (mail?.inbox) {
      for (const m of (await mail.inbox().catch(() => [])).filter(m => !m.read).slice(-20)) out.push({ source: 'email', key: m.id, text: `mail from ${m.from}: ${m.subject}` });
    }
    return out;
  };
}

/**
 * Start the autonomy loop. With `timer: false` (autonomy off, wake hooks on) it never runs a round by itself: it only
 * runs what a wake hook wakes it for (loop.wake) and what the owner accepts.
 */
export function startAutonomy(deps: HarnessDeps & { checker?: () => Checker | null; notify?: (title: string, body: string) => void; senses?: () => Promise<Array<{ source: string; key: string; text: string }>> }, opts: { tickMs?: number; perDay?: number; timer?: boolean } = {}): AutonomyLoop {
  if (loop) { if (opts.timer !== false) loop.start(); return loop; }
  const n = (k: string, d: number) => { const v = Number(process.env[k]); return Number.isFinite(v) && v > 0 ? v : d; };
  loop = new AutonomyLoop({
    run: (t) => runAgendaTask(t, deps), propose: () => proposeAgendaTask(deps), checker: deps.checker, notify: deps.notify, senses: deps.senses,
    // TaskStart / TaskDone / TaskFailed: the owner's lifecycle hooks (hooks.json) and the "task" wake hooks.
    onTask: (event, task, text) => {
      void deps.workbench()?.runHook({ event, target: task.id, prompt: task.text.slice(0, 2000), output: text?.slice(0, 4000) }).catch(() => undefined);
      if (event !== 'TaskStart') sharedWakeHub()?.taskFinished(task, event === 'TaskFailed');
    },
  }, { tickMs: opts.tickMs ?? n('NEUROCLAW_AUTONOMY_TICK_MS', 5 * 60_000), perDay: opts.perDay ?? n('NEUROCLAW_AUTONOMY_PER_DAY', 12), selfTask: process.env.NEUROCLAW_AUTONOMY_SELF_TASK !== '0', timer: opts.timer });
  loop.start();
  return loop;
}
export const autonomyLoop = (): AutonomyLoop | null => loop;
