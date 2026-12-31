/**
 * The browser extension's side of the server (interface/workbench/browser-bridge.ts has the how and why).
 *
 *   GET  /api/browser/status                    { connected, clients, model, jobs }   is an extension connected, is the AI ready
 *   POST /api/browser/bridge/poll               { client, version, browser, wait_ms }  the extension asks for work (long poll)
 *   POST /api/browser/bridge/result             { id, ok, text, data? }               its answer to one command
 *   POST /api/browser/run                       { prompt, speed?, tab_id?, source? }  start a job: the AI works in the browser
 *   GET  /api/browser/jobs                      the recent jobs;  GET /api/browser/jobs/<id>?since=<ms>  one job, new events only
 *   POST /api/browser/jobs/<id>/stop            stop a job
 *   POST /api/browser/tool                      { tool, args }   one browser tool directly (the CLI, the MCP server, editors)
 *   GET  /api/browser/tools                     what the tools are (for the MCP server's tool list)
 *
 * Owner or admin only, like the workbench: these drive the person's own browser, where they are signed in.
 * POST bodies must be JSON (parseBody), so a web page cannot post here; and the server sends no CORS header, so a web
 * page cannot read the answers. The extension can, because it has permission for this server's address.
 */
import { hideFound } from '../models && skills/core/password-detector.js';
import type * as http from 'node:http';
import { openBrain } from '../models && skills/core/open-model/open-brain.js';
import { forToolLoop } from '../models && skills/core/open-model/command-io.js';
import { isOwnerOrAdmin } from '../models && skills/core/user-context.js';
import { BROWSER_TOOL_DEFS, BrowserJobs, SPEEDS, browserTools, jobView, sharedBrowserBridge, type BrowserJob } from './workbench/browser-bridge.js';
import { BUILTIN_TOOLS, type AgentTool } from './workbench/agent-tools.js';
import { contextFor } from './workbench/agent-executor.js';
import { isKilled } from './workbench/autonomy.js';
import { runToolLoop } from './workbench/tool-loop.js';
import type { EngineCall, Workbench } from './workbench/workbench.js';
import type { LoopModel } from './workbench/tool-loop.js';

export interface BrowserRouteContext {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  pathname: string;
  method: string;
  url: URL;
  parseBody(req: http.IncomingMessage, maxBytes?: number): Promise<unknown>;
  sendJson(res: http.ServerResponse, data: unknown, status?: number): void;
  workbench(): Workbench;
}

export const isBrowserRoute = (p: string): boolean => p === '/api/browser' || p.startsWith('/api/browser/');

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const str = (v: unknown, max = 20_000): string => (typeof v === 'string' ? v.slice(0, max) : '');

/** The open model at one speed: deep turns its thinking skill on for the job. */
function modelFor(speed: BrowserJob['speed']): LoopModel | { notReady: string } {
  const brain = openBrain();
  if (!brain.ready) {
    const st = brain.getStatus();
    return { notReady: `Your AI is not ready yet (${st.state}${st.detail ? `: ${st.detail}` : ''}). Load it in Settings, or run node scripts/open-model.mjs get.` };
  }
  const think = SPEEDS[speed].think;
  return async (turns, opts) => {
    const r = await brain.chat(turns.map(t => ({ ...t, content: hideFound(t.content) })), { maxTokens: opts.maxTokens, think, ...(opts.commands ? { commands: opts.commands } : {}) });
    return forToolLoop(r.text, r.calls);
  };
}

/** The harness tools a browser job gets beside the browser ones: its task list, memory and scratchpad. */
const EXTRA = new Set(['todo_write', 'remember', 'recall']);

let jobs: BrowserJobs | null = null;
function sharedJobs(workbench: () => Workbench): BrowserJobs {
  return (jobs ??= new BrowserJobs({
    model: modelFor,
    runLoop: runToolLoop,
    killed: () => { try { return isKilled(); } catch { return false; } },
    extraTools: () => BUILTIN_TOOLS.filter(t => EXTRA.has(t.name)) as AgentTool[],
    context: () => {
      const wb = workbench();
      const agent = wb.agents().find(a => a.name === 'general') ?? wb.agents().find(a => a.name === 'build')!;
      const call = {
        agent,
        runTool: ((r, fn) => wb.runTool({ ...r, agent: r.agent ?? agent.name }, fn)) as EngineCall['runTool'],
        subagents: (list: Array<{ agent: string; prompt: string }>) => wb.subagents(list, 0),
      };
      return contextFor(call, wb, wb.root, null);
    },
  }));
}

export async function handleBrowserRoutes(c: BrowserRouteContext): Promise<boolean> {
  const { pathname: p, method, res } = c;
  if (!isBrowserRoute(p)) return false;
  const send = (d: unknown, s = 200) => { c.sendJson(res, d, s); return true; };
  if (!isOwnerOrAdmin()) return send({ error: 'Only the owner or an admin can use the browser extension\'s AI.' }, 403);
  const bridge = sharedBrowserBridge();
  const all = sharedJobs(() => c.workbench());

  if (method === 'GET') {
    if (p === '/api/browser/status') {
      const st = openBrain().getStatus();
      return send({
        connected: bridge.isConnected(), clients: bridge.connected(),
        model: { ready: openBrain().ready, state: st.state, name: st.model, detail: st.detail },
        speeds: Object.keys(SPEEDS),
        running: all.list().filter(j => j.status === 'running').map(j => j.id),
      });
    }
    if (p === '/api/browser/tools') return send({ tools: BROWSER_TOOL_DEFS.map(d => ({ name: d.name, description: d.description, properties: d.properties, required: d.required ?? [] })) });
    if (p === '/api/browser/jobs') return send({ jobs: all.list().map(j => ({ id: j.id, prompt: j.prompt.slice(0, 200), status: j.status, source: j.source, speed: j.speed, startedAt: j.startedAt, endedAt: j.endedAt })) });
    const jm = /^\/api\/browser\/jobs\/([a-f0-9-]{6,40})$/.exec(p);
    if (jm) { const j = all.get(jm[1]); return j ? send(jobView(j, Number(c.url.searchParams.get('since')) || 0)) : send({ error: 'No such job.' }, 404); }
    return send({ error: 'No such browser route.' }, 404);
  }

  if (method !== 'POST') return send({ error: 'Method not allowed.' }, 405);
  // Not caught: parseBody refuses a body that is not JSON (415), which is what keeps web pages out.
  // Results can carry a GIF or a screenshot, so they get more room than the rest.
  const body = obj(await c.parseBody(c.req, p === '/api/browser/bridge/result' ? 40 * 1024 * 1024 : p === '/api/browser/tool' ? 20 * 1024 * 1024 : 256 * 1024));

  if (p === '/api/browser/bridge/poll') {
    const commands = await bridge.poll(str(body.client, 64), { version: str(body.version, 20), browser: str(body.browser, 60) }, Number(body.wait_ms) || 0);
    return send({ commands });
  }
  if (p === '/api/browser/bridge/result') {
    const ok = bridge.answer(str(body.id, 64), { ok: body.ok === true, text: str(body.text, 200_000), data: body.data });
    return send({ ok }, ok ? 200 : 410);
  }
  if (p === '/api/browser/run') {
    const source = (['panel', 'schedule', 'shortcut', 'cli', 'mcp'] as const).find(x => x === body.source) ?? 'panel';
    const r = all.start({ prompt: str(body.prompt), speed: body.speed, tabId: body.tab_id, source });
    return 'error' in r ? send(r, 409) : send(jobView(r));
  }
  const sm = /^\/api\/browser\/jobs\/([a-f0-9-]{6,40})\/stop$/.exec(p);
  if (sm) return send({ stopped: all.stop(sm[1]) });
  if (p === '/api/browser/tool') {
    const name = str(body.tool, 40);
    const tool = browserTools(bridge).find(t => t.name === name);
    if (!tool) return send({ error: `No browser tool called "${name}". GET /api/browser/tools lists them.` }, 404);
    const wb = c.workbench();
    const ctx = contextFor({
      agent: wb.agents().find(a => a.name === 'general') ?? wb.agents().find(a => a.name === 'build')!,
      runTool: ((r, fn) => wb.runTool(r, fn)) as EngineCall['runTool'],
      subagents: (list: Array<{ agent: string; prompt: string }>) => wb.subagents(list, 0),
    }, wb, wb.root, null);
    const text = await tool.run(obj(body.args), ctx);
    return send({ ok: !text.startsWith('[not done]'), text });
  }
  return send({ error: 'No such browser route.' }, 404);
}
