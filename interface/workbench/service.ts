/**
 * The workbench as the server runs it: one instance, a workspace folder that is safe to watch, and the engine behind the executor.
 */
import { splitWish } from '../../models && skills/core/split-chat.js';
import { modeWish } from '../../models && skills/core/team-modes.js';
import { existsSync, mkdirSync } from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { homedir } from 'node:os';
import path from 'node:path';
import { dataRoot } from '../platform/app-paths.js';
import { Workbench, type EngineCall, type Executor } from './workbench.js';
import { installGateBridge, type GateLike } from './gate-bridge.js';
import { needsApproval, loadSafety, normalizeToolId, sharedToolGate } from '../../models && skills/core/tool-safety.js';
import { gateApprover, toolLoopExecutor, type PluginAccess } from './agent-executor.js';
import type { ToolRequest } from './workbench.js';
import type { Decision } from './permissions.js';
import type { EngineTurn } from '../runner.js';

/**
 * The folder the workbench treats as the project. Never a filesystem root or the home folder itself (every write under it
 * would be checkpointed). NEUROCLAW_WORKSPACE wins; then the working folder if it looks like a project; otherwise a
 * `workspace` folder inside the app's data folder.
 */
export function defaultWorkspace(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): string {
  const looksLikeProject = (d: string) => ['.git', 'package.json', '.neuroclaw', 'pyproject.toml', 'Cargo.toml', 'go.mod'].some(f => existsSync(path.join(d, f)));
  const bad = (d: string) => path.dirname(d) === d || path.resolve(d) === path.resolve(homedir());
  const fromEnv = env.NEUROCLAW_WORKSPACE?.trim();
  if (fromEnv && existsSync(fromEnv) && !bad(path.resolve(fromEnv))) return path.resolve(fromEnv);
  if (!bad(cwd) && looksLikeProject(cwd)) return path.resolve(cwd);
  const fallback = path.join(dataRoot(), 'workspace');
  mkdirSync(fallback, { recursive: true });
  return fallback;
}

/** Hands a turn's text to the engine. A read-only agent gets the text-only path, so it cannot use a tool at all. */
export interface Engine {
  /** `turn` is `message` in parts (the request, the rules, the last turns), so routing and the model read the request itself. */
  act(message: string, turn?: EngineTurn): Promise<string>;
  text(message: string): Promise<string>;
  /** NeuroClaw's plugins, for the agent tool harness's use_plugin tool (agent-executor.ts). */
  plugins?: PluginAccess;
}

const SYSTEM_CAP = 2000;
export const NO_TOOLS_NOTE = 'You have no tools in this conversation: you cannot read or change files or run commands. Never say you did. '
  + 'Answer what the person says; when they ask for a change, say what you would change and how.';
const HISTORY_MSGS = 6;
const HISTORY_CHARS = 500;

/** The one message the mesh reads: the agent's rules, the last few turns, then the request. Bounded, because the doorway reads bits and length costs time. */
export function composeMessage(call: Pick<EngineCall, 'system' | 'history' | 'prompt'>): string {
  const parts: string[] = [];
  if (call.system.trim()) parts.push(call.system.trim().slice(0, SYSTEM_CAP));
  const tail = call.history.slice(-HISTORY_MSGS).map(m => `${m.role}: ${m.content.replace(/\s+/g, ' ').slice(0, HISTORY_CHARS)}`);
  if (tail.length) parts.push(tail.join('\n'));
  parts.push(call.prompt);
  return parts.join('\n\n');
}

export const READ_ONLY = (tools: string[] | null): boolean => !!tools && !tools.some(t => ['edit', 'write', 'delete', 'bash', 'mcp:*', 'agent'].includes(t));

export function engineExecutor(engine: () => Engine | null): Executor {
  return async (call) => {
    const e = engine();
    if (!e) throw new Error('The engine is not reachable from here.');
    const message = composeMessage(call);
    if (READ_ONLY(call.agent.tools)) return e.text(message);
    // This path has no tools (the agent tool harness, NEUROCLAW_AGENT_TOOLS=1, is the one with tools), so the model is
    // told so: given "make the change and verify it" and no tools, it answered "hello" with a change it never made.
    const system = [NO_TOOLS_NOTE, call.system.trim().slice(0, SYSTEM_CAP)].filter(Boolean).join('\n\n');
    const history = call.history.filter(m => m.role === 'user' || m.role === 'assistant').slice(-HISTORY_MSGS)
      .map(m => ({ role: m.role, content: m.content.replace(/\s+/g, ' ').slice(0, HISTORY_CHARS) }));
    // A person's own turn (it has a session; a sub-agent's does not) may ask for several agents (core/split-chat.ts) or a team mode (core/team-modes.ts).
    const split = call.session ? modeWish(call.prompt) ?? splitWish(call.prompt) : null;
    return e.act(message, { request: call.prompt, system, history, ...(split ? { split } : {}) });
  };
}

/** The workbench's view of the agent's own tool gate, for runTool: the stricter of the two verdicts applies. */
const GATE_ID: Record<string, string> = { bash: 'terminal', edit: 'file-system', write: 'file-system', delete: 'file-system', fetch: 'browser' };
export function toolGateVerdict(req: ToolRequest): Decision {
  const id = GATE_ID[req.tool];
  if (!id) return 'allow';
  try { return needsApproval(normalizeToolId(id), loadSafety()) ? 'ask' : 'allow'; } catch { return 'ask'; }
}

export class WorkbenchService {
  private wb: Workbench | null = null;
  private als = new AsyncLocalStorage<Engine>();
  private unbridge: (() => void) | null = null;

  /** The instance, created on first use so a server that never uses it pays nothing. */
  get(): Workbench {
    if (!this.wb) {
      // With NEUROCLAW_AGENT_TOOLS=1 a turn runs the agent tool loop on the open model (agent-executor.ts); otherwise, or
      // while the model is not ready, the engine answers as before. Held tools wait in the agent's own tool gate.
      const fallback = engineExecutor(() => this.als.getStore() ?? null);
      this.wb = new Workbench({
        root: defaultWorkspace(), gate: toolGateVerdict, approve: gateApprover(() => sharedToolGate()),
        executor: toolLoopExecutor(fallback, { workbench: () => this.wb, plugins: () => this.als.getStore()?.plugins ?? this.plugins }),
      });
    }
    return this.wb;
  }

  within<T>(engine: Engine, fn: () => Promise<T>): Promise<T> { return this.als.run(engine, fn); }

  /** Plugins for turns that come from outside a request (the chat hook). */
  private plugins: PluginAccess | null = null;
  usePlugins(p: PluginAccess | null): void { this.plugins = p; }

  /** Add the workbench's refusals to the agent's tool gate. Safe to call once; only ever adds refusals. */
  bridge(gate: GateLike): void { this.unbridge?.(); this.unbridge = installGateBridge(this.get(), gate); }

  close(): void { this.unbridge?.(); this.unbridge = null; this.wb?.close(); this.wb = null; }
}

let shared: WorkbenchService | null = null;
/** The one workbench service the server uses (the routes, and the chat's tool harness). */
export function sharedWorkbenchService(): WorkbenchService {
  if (!shared) shared = new WorkbenchService();
  return shared;
}
