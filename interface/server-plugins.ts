/**
 * The HTTP server's route groups, as plugins.
 *
 * Each group (platform, accounts, hosted, corona, memory topics, prompt memory, safety, weights, agent, commons) used to be
 * wired into web-server.ts by hand: an `if (isXRoute(path))` block, one per group, each building its own context.
 * Now each is a KernelPlugin (plugin_manager/host.ts) that owns its routes. The server builds one
 * ServerRouteContext per request and offers it to whichever plugins are running; a plugin that is turned off
 * answers nothing, and the paths it kept open past the password gate close with it.
 *
 * The handlers themselves are unchanged. A plugin only maps the server's context onto the context its handler
 * already took.
 *
 * Guarded (only the owner can turn them off, see plugin_manager/host.ts): accounts (the login door), safety and
 * agent (the controls for what the agent may do, its sandbox, danger level and alignment protocol), and the
 * plugin list itself.
 */
import type { EngineTurn } from './runner.js';
import type { WebServer } from './web-server.js';
import { bootPlugins } from './boot-plugins.js';
import { routePlugins } from './route-plugins/index.js';
import { isPwaRoute } from './ambient.js';
import type * as http from 'node:http';
import { reportError, reportPart } from '../plugin_manager/observe.js';
import { statusForError } from './server-kit.js';
import { readFileSync } from 'node:fs';
import { PluginHost, type KernelPlugin, type PluginEnabledStore, type PluginActor } from '../plugin_manager/host.js';
import { configFile } from './platform/app-paths.js';
import { handlePlatformRoutes, isPlatformRoute } from './platform/routes.js';
import { handleAccountsRoutes, isAccountsRoute, isAccountsPublicRoute } from './accounts-routes.js';
import { handleHostedRoutes, isHostedRoute } from './hosted-routes.js';
import { handleCoronaRoutes, isCoronaApiRoute } from './corona-routes.js';
import { handleMemoryTopicsRoutes, isMemoryTopicsRoute } from './memory-topics-routes.js';
import { handlePromptMemoryRoutes, isPromptMemoryRoute } from './prompt-memory-routes.js';
import { handleSafetyRoutes, isSafetyRoute } from './safety-routes.js';
import { handleWeightsRoutes, isWeightsRoute } from './weights-routes.js';
import { handleSelfDebugRoutes, isSelfDebugRoute, selfDebugService } from './self-debug-routes.js';
import { handleAgentRoutes, isAgentRoute } from './agent-routes.js';
import { handleCommonsRoutes, type CommonsContext } from './commons-routes.js';
import { handleWorkbenchRoutes, isSharePath, isWorkbenchRoute } from './workbench/routes.js';
import { sharedWorkbenchService } from './workbench/service.js';
import { handleEditorRoutes, isEditorRoute } from './editor-routes.js';
import { handleBrowserRoutes, isBrowserRoute } from './browser-routes.js';
import { handleLabRoutes, isLabRoute } from './lab-routes.js';
import { handlePrivateLibraryRoutes, isPrivateLibraryRoute } from './private-library-routes.js';
import { getAccounts, USER_COOKIE } from '../models && skills/core/accounts.js';
import { isComputerAdministrator } from '../models && skills/core/computer-admin.js';
import { sharedToolGate } from '../models && skills/core/tool-safety.js';
import { readCookie } from '../models && skills/core/remote-access.js';
import { isAutonomous, isOwnerOrAdmin } from '../models && skills/core/user-context.js';
import { writeJsonAtomic } from '../models && skills/core/atomic-write.js';

/** What the server hands every route plugin for one request. */
export interface ServerRouteContext {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  pathname: string;
  method: string;
  url: URL;
  parseBody(req: http.IncomingMessage, maxBytes?: number): Promise<unknown>;
  sendJson(res: http.ServerResponse, data: unknown, status?: number): void;
  /** True when the request came from the computer the server runs on. */
  fromThisMachine(req: http.IncomingMessage): boolean;
  /** Whether a setup code is the one printed on the server's console. */
  setupCodeOk(code: unknown): boolean;
  /** Called once the first account exists. */
  onSetup(): void;
  /** The agent's normal path, with its tools. */
  chat(message: string): Promise<string>;
  /** Text only, never a tool; held while the agent is alive. */
  text(message: string): Promise<string>;
  /** The normal path with its tools, held while the agent is alive. `turn` = `message` in parts (runner.ts EngineTurn). */
  act(message: string, turn?: EngineTurn): Promise<string>;
  running(): boolean;
  uptime(): number;
  /** The server itself: what the route plugins in route-plugins/ work with. */
  server: WebServer;
  chatHistory: CommonsContext['chats'];
  learnFromFiling(text: string): void;
}

export type ServerPlugin = KernelPlugin<ServerRouteContext>;
type Plugin = ServerPlugin;

const base = (c: ServerRouteContext) => ({
  req: c.req, res: c.res, pathname: c.pathname, method: c.method,
  parseBody: c.parseBody, sendJson: c.sendJson,
});

/** The last few errors the app caught, as lines. The self-debug report lists them; no weight can fix an exception. */
function recentErrorLines(): string[] {
  try {
    // Loaded lazily and synchronously-safe: the log is a plain in-memory list.
    const mod = errorLogModule;
    return mod ? mod.getRecentErrors(5).map(e => `${new Date(e.timestamp).toISOString()} ${e.source}: ${e.message}`) : [];
  } catch { return []; }
}
let errorLogModule: typeof import('../src/lib/error-log.js') | null = null;
void import('../src/lib/error-log.js').then(m => { errorLogModule = m; }, () => undefined);

const liveSystem = async () => (await import('../src/index.js')).getNeuroclawSystem();
const liveAccess = async () => (await import('../models && skills/core/access-settings.js')).sharedAccessManager();

const platform: Plugin = {
  id: 'platform-routes',
  description: 'Settings, app info, updates, the AI OS and the installable-app files.',
  order: 10,
  routes: [{
    match: (p) => isPlatformRoute(p),
    // The installable app's own files.
    isPublic: (p, m) => isPwaRoute(p, m),
    handle: (c) => handlePlatformRoutes({
      ...base(c),
      isAdmin: () => isOwnerOrAdmin(),
      fromThisMachine: () => c.fromThisMachine(c.req),
    }),
  }],
  start: () => undefined,
};

const accounts: Plugin = {
  id: 'accounts-routes',
  description: 'Accounts and logging in.',
  guarded: true,
  order: 20,
  routes: [{
    match: (p) => isAccountsRoute(p),
    isPublic: (p, m) => isAccountsPublicRoute(p, m),
    handle: (c) => handleAccountsRoutes({
      ...base(c),
      accounts: getAccounts(),
      fromThisMachine: (r) => c.fromThisMachine(r),
      computerAdmin: () => isComputerAdministrator(),
      setupCodeOk: (code) => c.setupCodeOk(code),
      onSetup: () => c.onSetup(),
      token: (r) => readCookie(r.headers.cookie, USER_COOKIE),
    }),
  }],
  start: () => undefined,
};

const hosted: Plugin = {
  id: 'hosted-routes',
  description: 'Hosted mode: an account\'s tokens for the full AI on this computer.',
  requires: ['accounts-routes'],
  order: 30,
  routes: [{
    match: (p) => isHostedRoute(p),
    handle: (c) => handleHostedRoutes(base(c)),
  }],
  start: () => undefined,
};

const corona: Plugin = {
  id: 'corona-routes',
  description: 'Apps, compute sharing and the data donor, plus the token-checked /api/corona/v1 API.',
  order: 40,
  routes: [{
    match: (p) => p.startsWith('/api/corona-apps') || p.startsWith('/api/compute') || p.startsWith('/api/donor') || isCoronaApiRoute(p),
    // Apps and borrowers carry a bearer token; corona-routes.ts checks it on every request.
    isPublic: (p) => isCoronaApiRoute(p),
    handle: (c) => handleCoronaRoutes({
      ...base(c),
      chat: (m) => c.chat(m),
      // What guests get: text only, never a tool.
      text: (m) => c.text(m),
      status: () => ({ running: c.running(), uptime: Math.floor(c.uptime()) }),
    }),
  }],
  start: () => undefined,
};

const memoryTopics: Plugin = {
  id: 'memory-topics-routes',
  description: 'The folder-tree memory the agent files into.',
  order: 50,
  routes: [{
    match: (p) => isMemoryTopicsRoute(p),
    handle: (c) => handleMemoryTopicsRoutes({ ...base(c), url: c.url }),
  }],
  start: () => undefined,
};

const promptMemory: Plugin = {
  id: 'prompt-memory-routes',
  description: 'Small stand-in archives that make the mesh say what a big one does.',
  order: 55,
  routes: [{
    match: (p) => isPromptMemoryRoute(p),
    handle: (c) => handlePromptMemoryRoutes({
      ...base(c),
      url: c.url,
      // The live mesh, held for the whole search: every trial drives the same doorway chat and learning use.
      withRunner: async (work) => {
        const { PromptMemoryError, doorwayRunner } = await import('../models && skills/core/prompt-memory.js');
        const { ZipLoopInterface, zipLoopIdsFor } = await import('../models && skills/core/onebrain.js');
        const system = await liveSystem();
        system.pipeline.ensureReady();
        const engine = system.pipeline.getHyperEngine();
        if (!engine) throw new PromptMemoryError('The network has not run yet, so there is no mesh to try archives on. Ask it something first.', 409);
        return system.promptFeed.lock().run(() => work(doorwayRunner({
          doorway: new ZipLoopInterface(engine, zipLoopIdsFor(engine)),
          capture: () => engine.captureNetworkState(),
          restore: (snapshot) => engine.restoreNetworkState(snapshot as Parameters<typeof engine.restoreNetworkState>[0]),
        })));
      },
      fingerprint: async () => {
        try {
          const { meshFingerprint } = await import('../models && skills/core/prompt-memory.js');
          const engine = (await liveSystem()).pipeline.getHyperEngine();
          return engine ? meshFingerprint(engine.captureNetworkState()) : null;
        } catch { return null; }
      },
    }),
  }],
  start: () => undefined,
};

const safety: Plugin = {
  id: 'safety-routes',
  description: 'Risky tools, approvals, complete access and auto-continue.',
  guarded: true,
  order: 60,
  routes: [{
    match: (p) => isSafetyRoute(p),
    handle: (c) => handleSafetyRoutes({
      ...base(c),
      gate: sharedToolGate(),
      access: liveAccess,
      runApproved: async (toolId, request) => (await liveSystem()).pluginRegistry.runApproved(toolId, request),
    }),
  }],
  start: () => undefined,
};

const weights: Plugin = {
  id: 'weights-routes',
  description: 'Net maker, net skill maker, weight editor and compiler.',
  order: 70,
  routes: [{
    match: (p) => isWeightsRoute(p),
    handle: (c) => handleWeightsRoutes({
      ...base(c),
      base: async () => (await liveSystem()).pipeline.ensureBrain() ?? null,
    }),
  }],
  start: () => undefined,
};

const selfDebug: Plugin = {
  id: 'self-debug-routes',
  description: 'Self-debug: the AI finds what goes wrong in a net, edits its weights a little, checks, and keeps going. Part of self-improvement.',
  requires: ['weights-routes'],
  order: 75,
  routes: [{
    match: (p) => isSelfDebugRoute(p),
    handle: (c) => handleSelfDebugRoutes({
      ...base(c),
      mistakes: async () => (await liveSystem()).mistakes.all(),
      errors: recentErrorLines,
    }),
  }],
  // The background pass: every ten minutes (NEUROCLAW_SELF_DEBUG_INTERVAL_MS), look at the nets that exist.
  // Off with NEUROCLAW_SELF_DEBUG=0 or the switch on the Self-improvement page. Costs nothing with no nets.
  start: () => { selfDebugService().startLoop(recentErrorLines); },
  stop: () => { selfDebugService().stopLoop(); },
};

const agent: Plugin = {
  id: 'agent-routes',
  description: 'The agent: sandbox, danger level and alignment protocol.',
  guarded: true,
  order: 80,
  routes: [{
    match: (p) => isAgentRoute(p),
    handle: (c) => handleAgentRoutes({ ...base(c), access: liveAccess }),
  }],
  start: () => undefined,
};

const commons: Plugin = {
  id: 'commons-routes',
  description: 'Points, projects and the hive.',
  order: 90,
  routes: [{
    match: (p) => p === '/api/commons' || p.startsWith('/api/commons/'),
    handle: (c) => handleCommonsRoutes({
      ...base(c),
      // Text only, never a tool.
      chat: (m) => c.text(m),
      act: (m) => c.act(m),
      status: () => ({ running: c.running() }),
      chats: c.chatHistory,
      learn: (text) => c.learnFromFiling(text),
      learner: async () => {
        try { return (await liveSystem()).hiveLearner(); } catch { return null; }
      },
    }),
  }],
  start: () => undefined,
};

/** The workbench: coding-agent features (modes, hooks, checkpoints, sessions, tool servers) over HTTP. One instance, made on first use. */
const workbenchService = sharedWorkbenchService();

const workbench: Plugin = {
  id: 'workbench-routes',
  description: 'The workbench: agent modes, slash commands, hooks, checkpoints, sessions, sub-agents and tool servers.',
  guarded: true,
  order: 95,
  routes: [{
    match: (p) => isWorkbenchRoute(p) || isSharePath(p),
    // A shared transcript opens with its link alone; the token is the key, expires and can be revoked.
    isPublic: (p, m) => m === 'GET' && isSharePath(p),
    handle: (c) => handleWorkbenchRoutes({
      ...base(c),
      url: c.url,
      isAdmin: () => isOwnerOrAdmin(),
      workbench: () => workbenchService.get(),
      within: (fn) => workbenchService.within({ act: (m, turn) => c.act(m, turn), text: (m) => c.text(m) }, fn),
    }),
  }],
  // The agent's own tools pass the workbench's rules and PreToolUse hooks as well, on top of the gate that was there.
  start: () => { workbenchService.bridge(sharedToolGate()); },
  stop: () => { workbenchService.close(); },
};

/** The browser extension's AI: jobs in the person's browser, and the bridge the extension polls (browser-routes.ts). */
const browser: Plugin = {
  id: 'browser-routes',
  description: 'The browser extension: your AI reads and works in your browser, with approvals in the extension\'s side panel.',
  order: 95,
  routes: [{
    match: (p) => isBrowserRoute(p),
    handle: (c) => handleBrowserRoutes({ ...base(c), url: c.url, workbench: () => workbenchService.get() }),
  }],
  start: () => undefined,
};

const editor: Plugin = {
  id: 'editor-routes',
  description: 'The editor: open, change and double-check the text files the agent can edit, with a diff and a read-back after every save.',
  guarded: true,
  order: 95,
  routes: [{
    match: (p) => isEditorRoute(p),
    handle: (c) => handleEditorRoutes({ ...base(c), chat: (m) => c.text(m), status: () => ({ running: c.running() }) }),
  }],
  start: () => undefined,
};

const lab: Plugin = {
  id: 'lab-routes',
  description: 'The virtual laboratory: a sealed, simulated bench where an AI investigates a world with hidden constants. Desktop only.',
  order: 96,
  routes: [{
    match: (p) => isLabRoute(p),
    handle: (c) => handleLabRoutes(base(c)),
  }],
  start: () => undefined,
};

const privateLibrary: Plugin = {
  id: 'private-library-routes',
  description: 'The private library: everything the Store can hold, kept on this computer and published only when asked.',
  order: 97,
  routes: [{
    match: (p) => isPrivateLibraryRoute(p),
    handle: (c) => handlePrivateLibraryRoutes(base(c)),
  }],
  start: () => undefined,
};

/** Who is asking, for the guard: a person at the owner's controls, or the agent on its own. */
function actorOf(): PluginActor {
  return isAutonomous() ? 'agent' : 'owner';
}

/** The plugin list itself: see what is installed, turn plugins off and on. Owner or admin only. */
function listPlugin(host: PluginHost<ServerRouteContext>): Plugin {
  const prefix = '/api/plugin-host';
  return {
    id: 'plugin-host-routes',
    description: 'The list of plugins, and turning them off and on.',
    guarded: true,
    order: 5,
    routes: [{
      match: (p) => p === prefix || p.startsWith(`${prefix}/`),
      handle: async (c) => {
        const { pathname, method, res } = c;
        if (!isOwnerOrAdmin()) { c.sendJson(res, { error: 'Only the owner or an admin can do that.' }, 403); return true; }
        if (pathname === prefix && method === 'GET') {
          c.sendJson(res, { plugins: host.status(), ...(await otherPlugins()) });
          return true;
        }
        const m = /^\/api\/plugin-host\/([a-z0-9-]{1,64})\/(enable|disable)$/.exec(pathname);
        if (m && method === 'POST') {
          const [, id, verb] = m;
          // This route is how a plugin is turned back on; turning it off would leave no way to do that here.
          if (verb === 'disable' && id === 'plugin-host-routes') {
            c.sendJson(res, { ok: false, reason: '"plugin-host-routes" is how plugins are turned back on, so it cannot be turned off here.' }, 409);
            return true;
          }
          const result = verb === 'enable' ? await host.enable(id) : await host.disable(id, actorOf());
          c.sendJson(res, result, result.ok ? 200 : 409);
          return true;
        }
        c.sendJson(res, { error: 'No such plugin route.' }, 404);
        return true;
      },
    }],
    start: () => undefined,
  };
}

/**
 * The plugins the host does not run itself: every part of the AI (system-parts.ts), every terminal command, and the
 * catalogue, where each file of the repository belongs to one plugin. Loaded when asked for: together they are the app.
 */
async function otherPlugins(): Promise<{ parts: object[]; commands: object[]; catalogue: object[] }> {
  const [{ BUILD_PARTS, START_PARTS, systemParts }, { cliCommands }, { CATALOGUE }] = await Promise.all([
    import('../src/system-parts.js'), import('./cli.js'), import('../plugin_manager/catalogue.js'),
  ]);
  const on = new Set([...systemParts('build'), ...systemParts('start')].map(p => p.id));
  const known = new Map([...BUILD_PARTS, ...START_PARTS, ...systemParts('build'), ...systemParts('start')].map(p => [p.id, p]));
  return {
    parts: [...known.values()].map(p => ({ id: p.id, name: p.name, description: p.description, required: p.required === true, enabled: on.has(p.id) })),
    commands: cliCommands.map(p => ({ id: p.id, name: p.name })),
    catalogue: CATALOGUE.map(p => ({ id: p.id, what: p.what, off: p.off ?? null })),
  };
}

/** Which plugins are off, kept with the other small config files. */
export function fileEnabledStore(override?: string): PluginEnabledStore {
  const file = configFile('plugins.json', override);
  return {
    load() {
      try {
        const parsed = JSON.parse(readFileSync(file.read, 'utf8'));
        const out: Record<string, boolean> = {};
        if (parsed && typeof parsed === 'object') {
          for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) if (typeof v === 'boolean') out[k] = v;
        }
        return out;
      } catch { return {}; }
    },
    save(enabled) { writeJsonAtomic(file.write, enabled); },
  };
}

/** The server's plugin host, with every route plugin registered and not yet started. */
export function createServerHost(store: PluginEnabledStore = fileEnabledStore(), log?: (m: string) => void, server?: WebServer): PluginHost<ServerRouteContext> {
  const host = new PluginHost<ServerRouteContext>(store, log);
  for (const p of [listPlugin(host), platform, accounts, hosted, corona, memoryTopics, promptMemory, safety, weights, selfDebug, agent, privateLibrary, commons, workbench, editor, lab, browser, ...routePlugins, ...(server ? bootPlugins(server) : [])]) host.register(p);
  // How every address and start-up job went, for the round review (plugin_manager/observe.ts).
  host.onRoute(r => { if (r.error === undefined) reportPart({ kind: 'route', id: r.id, ok: true, ms: r.ms }); else if (statusForError(r.error) >= 500) reportError('route', r.id, r.error, r.ms); });
  host.onEvent(e => { if (e.state === 'failed') reportError('job', e.id, e.error ?? 'did not start'); else if (e.state === 'running') reportPart({ kind: 'job', id: e.id, ok: true, ms: 0 }); });
  return host;
}
