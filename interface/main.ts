#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NeuroclawLLM } from "../models && skills/llm.js";
import { NeuroPipeline } from "../models && skills/core/pipeline.js";
import { PluginRegistry } from "../plugin_manager/registry.js";
import type { SkillDefinition } from "../plugin_manager/types.js";
import { createPluginInstance, pluginExtensions } from "../plugins/index.js";
import { HOLD_SCORE, sharedToolGate } from "../models && skills/core/tool-safety.js";
import type { CallHistoryPlugin } from "../plugins/call-history.js";
import type { PhoneCallsPlugin } from "../plugins/phone-calls.js";
import { SystemAccess } from "./system-access.js";
import { CapabilitiesRegistry } from "./capabilities.js";
import { CLI } from "./cli.js";
import { NeuroclawRunner } from "./runner.js";
import { runForPerson } from "../models && skills/core/ai-lane.js";
import { WebServer } from "./web-server.js";
import { splitWish } from "../models && skills/core/split-chat.js";
import { modeWish } from "../models && skills/core/team-modes.js";
import { PluginHub, type HubPlugin } from "../plugin_manager/kinds.js";
import { aiHandsOn } from "../models && skills/core/ai-hands.js";
import { NetSkillMesh } from "../models && skills/core/net-skill-mesh.js";

// Initialize the learning system at startup (loads published net-skills)
async function initializeLearningSystem() {
  try {
    const LearningLoader = await import('../scripts/learning-loader.mjs');
    const result = await LearningLoader.initializeLearningSystem();
    if (result.ok) {
      console.log(`[learning] Loaded ${result.summary.domainCount} domain net-skills (${result.summary.totalNeurons} neurons, ${result.summary.totalSamples} samples).`);
    } else {
      console.warn(`[learning] Failed to initialize: ${result.error}`);
    }
    return result;
  } catch (err) {
    console.warn('[learning] Could not load learning system:', (err as Error).message);
    return { ok: false, loadedSkills: {}, meshSkills: {}, summary: { domainsLoaded: [], domainCount: 0, totalNeurons: 0, totalSamples: 0, skills: {} } };
  }
}

/**
 * Composition root. cli.ts, runner.ts and web-server.ts only export classes —
 * before this file existed nothing instantiated them, so `npm start`, the
 * `prometheus` bin, and server.py's `web` spawn all loaded a class definition
 * and exited without launching anything. This wires the dependency graph once
 * and starts either the interactive CLI or the HTTP backend.
 */
/**
 * Instantiate and activate a real implementation for every plugin/skill in
 * the extension catalog (plugins/index.ts's `pluginExtensions`) and register
 * it into the registry `bootstrap()` only pre-seeded with placeholder
 * definitions.
 *
 * Before this existed, `interface/main.ts` — the actual composition root for
 * `npm start`, `npm run dev`/`npm run server`, and the `web` mode
 * interface/server.py's /api/plugins proxies to — only ever called
 * `pluginRegistry.bootstrap()`. That populates `definitions`/`skills` (so
 * `plugins`/`skills` listings and status counts show real names/counts) but
 * never touches the `plugins` instance map, so `PluginRegistry.dispatch()`
 * (called on every CLI/web message — see cli.ts and runner.ts) always found
 * `this.plugins.get(pluginId)` empty and fell through to `null`. Every real
 * plugin implementation under plugins/*.ts (location, camera, file-system,
 * self-heal, the plugin-maker/skill-maker extensions, ...) was therefore
 * dead code in the actually-running app, reachable only from tests and from
 * `src/index.ts`'s `NeuroclawSystem`, which nothing instantiates outside its
 * own test file. This mirrors the correct wiring `NeuroclawSystem.initialize()`
 * already does, so both composition roots register the same real plugins the
 * same way.
 */
async function registerRealPlugins(pluginRegistry: PluginRegistry): Promise<void> {
  for (const [key, def] of Object.entries(pluginExtensions)) {
    const skillDef: SkillDefinition | undefined =
      def.type === "skill-expert"
        ? {
            id: def.id,
            name: def.name,
            description: `${def.name} net skill`,
            expertIndex: pluginRegistry.getSkillCount(),
            specialization: def.capabilities[0] ?? def.id,
            selfAuthored: false,
          }
        : undefined;
    try {
      const instance = createPluginInstance(def.name, def, skillDef, pluginRegistry.getSkillMesh().getMesh());
      pluginRegistry.register(def, instance);
      if (skillDef) pluginRegistry.registerSkill(skillDef, def.id);
    } catch (e) {
      console.warn(`Failed to instantiate extension "${key}":`, e);
    }
  }

  // The terminal chat has no way to say yes, so there only the apps plugin has a gate: nothing it does to an app happens
  // unasked. The web chat replaces this with the full gate (startWeb).
  if (pluginExtensions.apps) {
    pluginRegistry.setGate({
      check: (id, input, _score, acts) => (id === "apps" ? sharedToolGate().check(id, input, HOLD_SCORE, acts ?? true) : { allow: true }),
      checkAsync: async (id, input, _score, acts) => (id === "apps" ? sharedToolGate().checkAsync(id, input, HOLD_SCORE, acts ?? true) : { allow: true }),
    });
  }
  // This registry has no approval gate of its own, so chat would reach risky tools without asking. What the apps plugin does
  // to an app asks first, and so do the AI's own mouse and keyboard once they are switched on. Every other plugin is let
  // through here exactly as before. One gate for both: setGate() replaces the one before it.
  const asks = (id: string) => id === "apps" || (id === "multi-input" && aiHandsOn());
  pluginRegistry.setGate({
    check: (id, input, _score, acts) => (asks(id) ? sharedToolGate().check(id, input, HOLD_SCORE, acts ?? true) : { allow: true }),
    checkAsync: async (id, input, _score, acts) => (asks(id) ? sharedToolGate().checkAsync(id, input, HOLD_SCORE, acts ?? true) : { allow: true }),
  });

  // call-history reads from phone-calls' log rather than keeping its own
  // separate copy; wire that dependency once both plugins exist.
  const callHistoryInstance = pluginRegistry.getPluginInstance("call-history") as CallHistoryPlugin | undefined;
  const phoneCallsInstance = pluginRegistry.getPluginInstance("phone-calls") as PhoneCallsPlugin | undefined;
  if (callHistoryInstance && phoneCallsInstance) {
    callHistoryInstance.setSource(phoneCallsInstance);
  }

  for (const id of Object.keys(pluginExtensions)) {
    try {
      await pluginRegistry.activate(id);
    } catch (e) {
      console.warn(`Failed to activate plugin "${id}":`, e);
    }
  }
}

export async function buildCore() {
  const llm = new NeuroclawLLM();
  const pipeline = new NeuroPipeline();
  // One brain here too: back the plugin skill mesh with the language brain's own
  // mesh so this boot path doesn't rebuild the fracture src/index.ts closes --
  // plugin neurons and language neurons belong to the same all-to-all network.
  const pluginRegistry = new PluginRegistry(new NetSkillMesh(2, llm.mesh));
  // bootstrap() only seeds placeholder PluginDefinitions/SkillDefinitions
  // (id/name pairs, no BasePlugin instance) from the static catalogs in
  // plugin_manager/registry-data.ts, purely so `plugins`/`skills` listings
  // and status counts have something to show before real registration runs.
  await pluginRegistry.bootstrap();
  await registerRealPlugins(pluginRegistry);
  const systemAccess = new SystemAccess({ multiDesktop: true, multiMouse: true, multiKeyboard: true });
  // Detects live capabilities and (if scripts/install.sh has run) loads this
  // machine's storage/OS/BIOS/driver profile for personalization -- see
  // CapabilitiesRegistry.getPersonalizationPrompt().
  const capabilities = new CapabilitiesRegistry();
  return { llm, pipeline, pluginRegistry, systemAccess, capabilities };
}

export async function bootstrap(): Promise<CLI> {
  const { llm, pipeline, pluginRegistry, systemAccess, capabilities } = await buildCore();
  return new CLI(llm, pipeline, pluginRegistry, systemAccess, systemAccess.getMultiDesktop(), capabilities);
}

/**
 * Start the HTTP backend the Python bridge (interface/server.py) proxies to.
 * This is what makes "collapse Python/TS duplication through server.py" real:
 * server.py delegates /api/chat and /api/status here instead of falling back
 * to its own canned responses.
 */
export async function startWeb(port: number, options: { listen?: boolean } = {}): Promise<WebServer> {
  const { llm, pipeline, pluginRegistry, systemAccess } = await buildCore();
  // The chat reaches its tools through this registry, so it has the same gate as the agent's own: a risky tool waits
  // for a yes in Settings before it runs (owner, 2026-12-29).
  pluginRegistry.setGate(sharedToolGate());
  const runner = new NeuroclawRunner(llm, pipeline, pluginRegistry, systemAccess, systemAccess.getMultiDesktop());
  const web = new WebServer(runner);

  // Initialize learning system: load published net-skills at startup
  await initializeLearningSystem();

  // Loopback-only unless NEUROCLAW_WEB_HOST opts into remote access, in
  // which case NEUROCLAW_WEB_PASSWORD is required -- see WebServer.start()'s
  // doc comment for why an unauthenticated remote bind is refused outright.
  const host = options.listen === false ? '127.0.0.1' : process.env.NEUROCLAW_WEB_HOST || '127.0.0.1';
  await web.start(port, host, options.listen === false ? undefined : process.env.NEUROCLAW_WEB_PASSWORD, options);
  return web;
}

/**
 * The desktop app's engine: the same server, with no port. The app window's requests arrive as lines on stdin and
 * the answers go out on stdout (interface/platform/embedded-transport.ts). Everything else that would print to
 * stdout is sent to stderr first, so nothing can get into the protocol by accident. Closing stdin ends the engine.
 */
export async function startEmbedded(input: NodeJS.ReadableStream = process.stdin, output: NodeJS.WritableStream = process.stdout): Promise<WebServer> {
  // Keep the real stdout write for the protocol before anything else can be pointed away from it.
  const realWrite = output.write.bind(output) as (chunk: string, cb?: (e?: Error | null) => void) => boolean;
  const { Writable } = await import('node:stream');
  const protocol = new Writable({ write(chunk, _enc, cb) { realWrite(chunk.toString('utf8'), cb); } });
  const toStderr = (...a: unknown[]): void => { process.stderr.write(`${a.map(String).join(' ')}\n`); };
  console.log = toStderr; console.info = toStderr; console.debug = toStderr;
  if (output === process.stdout) process.stdout.write = process.stderr.write.bind(process.stderr) as typeof process.stdout.write;
  const web = await startWeb(0, { listen: false });
  const { attachEmbedded } = await import('./platform/embedded-transport.js');
  attachEmbedded({
    serve: (c) => web.serveEmbedded(c),
    input: input as import('node:stream').Readable,
    output: protocol,
    onClose: () => { web.stop().catch(() => undefined).finally(() => process.exit(0)); },
  });
  return web;
}

/** True when this module is the process entry point (not merely imported). */
function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

/**
 * The workbench commands: `run` (one prompt, one answer), `tui` (the terminal interface) and `wb` (sessions, checkpoints, tool servers,
 * bundles, usage). The engine is only started for the two that need it; `wb` works on files and starts nothing.
 */
async function startWorkbench(mode: 'run' | 'tui' | 'wb', argv: string[]): Promise<number> {
  const { Workbench } = await import('./workbench/workbench.js');
  const { workbenchCli } = await import('./workbench/cli.js');
  const { defaultWorkspace, engineExecutor, toolGateVerdict } = await import('./workbench/service.js');
  const needsEngine = mode === 'run' || mode === 'tui';
  const { agentToolsOn, pluginAccessFrom, toolLoopExecutor } = await import('./workbench/agent-executor.js');
  let engine: { act(m: string, turn?: import('./runner.js').EngineTurn): Promise<string>; text(m: string): Promise<string> } | null = null;
  let plugins: ReturnType<typeof pluginAccessFrom> | null = null;
  if (needsEngine) {
    const { llm, pipeline, pluginRegistry, systemAccess } = await buildCore();
    const runner = new NeuroclawRunner(llm, pipeline, pluginRegistry, systemAccess, systemAccess.getMultiDesktop());
    engine = { act: (m, turn) => runForPerson(() => runner.generate(m, undefined, undefined, undefined, undefined, undefined, undefined, turn)), text: (m) => runner.generateText(m) };
    plugins = pluginAccessFrom(pluginRegistry);
    // The open model writes the replies, here exactly as in the window. This path never loaded it unless the agent tool
    // harness was on, so the terminal interface (what `npm run app` falls back to with no window) always answered from
    // the untrained mesh: "one brain has nothing trained to say here yet". Weights already on disk are loaded before
    // the first turn; in the terminal interface, weights still to download come in the background (quietly: the terminal interface owns the
    // screen) and replies use the model once it is ready. NEUROCLAW_OPEN_MODEL=off still turns it off.
    {
      const { openBrain } = await import('../models && skills/core/open-model/open-brain.js');
      const log = (line: string) => process.stderr.write(`[open model] ${line}\n`);
      const loaded = await openBrain().prepare({ allowDownload: false, log }).catch(() => false);
      if (!loaded && openBrain().getStatus().state !== 'off') {
        // Never wait here for a download: the model is gigabytes, and the first prompt sat behind it (all night on a slow
        // line). It comes in the background, with its progress on stderr; replies use it once it is ready.
        if (agentToolsOn()) { log('not on this computer yet: getting it in the background; replies come from the mesh until it is ready'); void openBrain().prepare({ log }).catch(() => false); }
        else if (mode === 'tui') { log('not on this computer yet: getting it in the background; replies come from the mesh until it is ready'); void openBrain().prepare({}).catch(() => false); }
      }
    }
  }
  const approveRef: { fn: ((req: { tool: string; target?: string }, why: string) => Promise<boolean>) | null } = { fn: null };
  let wbRef: InstanceType<typeof Workbench> | null = null;
  const wb = new Workbench({
    root: defaultWorkspace(), executor: toolLoopExecutor(engineExecutor(() => engine), { workbench: () => wbRef, plugins: () => plugins }), gate: toolGateVerdict,
    approve: async (req, why) => (approveRef.fn ? approveRef.fn(req, why) : false),
  });
  wbRef = wb;
  const io = { out: (s: string) => { process.stdout.write(s); }, err: (s: string) => { process.stderr.write(s); } };
  try {
    const args = mode === 'tui' ? ['tui'] : mode === 'run' ? ['run', ...argv] : ['wb', ...argv];
    return await workbenchCli(args, wb, io, async () => (await import('./workbench/tui.js')).runTui(wb, { stdin: process.stdin, stdout: process.stdout }, { approveRef }));
  } finally { wb.close(); }
}

/**
 * `chat`: the terminal chat (interface/chat-terminal.ts). The same AI as the window's chat, built the same way and asked
 * the same way as POST /api/chat (a learned task first, then the runner with the chat so far), with the reply shown
 * while the open model writes it. Chats go into the same Chat History as the window's. No window, no port, no browser.
 */
async function startChat(): Promise<number> {
  const { runChatTerminal } = await import('./chat-terminal.js');
  const tty = !!process.stdin.isTTY && !!process.stdout.isTTY;
  // `npm run app` with no window and no terminal either (a desktop entry on a machine with no display): there is no one
  // to chat with, so say so instead of starting the engine to read an empty stdin. Piped input started by hand still works.
  if (!process.stdin.isTTY && process.env.NEUROCLAW_TERMINAL_FALLBACK === '1') {
    process.stderr.write('The terminal interface needs a terminal: run `bun run chat` in one.\n');
    return 1;
  }
  // Starting the engine prints a lot; in a terminal it goes to the chat's log file, not over the chat.
  const { homedir } = await import('node:os');
  const path = await import('node:path');
  const { appendFileSync, mkdirSync } = await import('node:fs');
  const logFile = path.join(homedir(), '.neuroclaw', 'logs', 'terminal-chat.log');
  const realOut = process.stdout.write, realErr = process.stderr.write;
  if (tty) {
    try { mkdirSync(path.dirname(logFile), { recursive: true }); } catch { /* best effort */ }
    process.stdout.write('NeuroClaw is starting...');
    const quiet = ((chunk: unknown, ...rest: unknown[]) => { try { appendFileSync(logFile, typeof chunk === 'string' || Buffer.isBuffer(chunk) ? chunk : String(chunk)); } catch { /* best effort */ } const cb = rest.find(r => typeof r === 'function') as (() => void) | undefined; cb?.(); return true; }) as typeof process.stdout.write;
    process.stdout.write = quiet; process.stderr.write = quiet;
  }
  const { openBrain } = await import('../models && skills/core/open-model/open-brain.js');
  const { zipLoopOn } = await import('../models && skills/core/runtime.js');
  const { ideasFor } = await import('./workbench/chat-tools.js');
  const { openModelLoop } = await import('./workbench/agent-executor.js');
  const { ChatHistoryStore } = await import('../models && skills/core/chat-history-store.js');
  let runner: NeuroclawRunner;
  const notices: Array<(t: string) => void> = [];
  let pendingNotice = '';
  const notify = (t: string) => { if (notices.length) notices.forEach(n => n(t)); else pendingNotice = t; };
  try {
    const { llm, pipeline, pluginRegistry, systemAccess } = await buildCore();
    runner = new NeuroclawRunner(llm, pipeline, pluginRegistry, systemAccess, systemAccess.getMultiDesktop());
    // The open model writes the replies, as in the window. Weights on disk load before the first message; weights still
    // to download come in the background, and the chat says when they are ready. NEUROCLAW_OPEN_MODEL=off turns it off.
    const log = (line: string) => process.stderr.write(`[open model] ${line}\n`);
    const loaded = await openBrain().prepare({ allowDownload: false, log }).catch(() => false);
    if (!loaded && openBrain().getStatus().state !== 'off') {
      void openBrain().prepare({ log }).then(ok => notify(ok ? `The open model (${openBrain().getStatus().model}) is ready: it writes the replies from now on.` : `The open model could not load: ${openBrain().getStatus().detail}. The mesh keeps answering.`), () => undefined);
    }
  } finally {
    if (tty) { process.stdout.write = realOut; process.stderr.write = realErr; process.stdout.write('\r\x1b[2K'); }
  }
  let store: InstanceType<typeof ChatHistoryStore> | null = null;
  try { store = new ChatHistoryStore(); } catch { store = null; }
  const status = (): string => {
    const st = openBrain().getStatus();
    // Bun commands are the default runtime; the Zip Loop only with NEUROCLAW_ZIP_LOOP=on (core/runtime.ts). Either way
    // the mesh writes the reply through its doorway while the open model is not ready.
    const via = zipLoopOn() ? 'the Zip Loop' : 'Bun commands';
    if (openBrain().ready) return `Replies come from the open model (${st.model}) on ${via}; the mesh runs on every message too.`;
    if (st.state === 'off') return 'Replies come from your own network only. It has not learned to hold a conversation yet; Settings > General > AI model switches to Kimi.';
    return `Replies come from the mesh until the open model is ready (${st.state}${st.detail ? `: ${String(st.detail).slice(0, 80)}` : ''}); then on ${via}.`;
  };
  const code = await runChatTerminal({
    status,
    store: store as unknown as import('./chat-terminal.js').ChatStoreLike,
    logFile,
    watch: (n) => { notices.push(n); if (pendingNotice) { n(pendingNotice); pendingNotice = ''; } },
    async send(message, history, onText) {
      // "learn how to X", or a task it already learned: answered by the method that held up, as in the window.
      try {
        const { getNeuroclawSystem } = await import('../src/index.js');
        const task = await (await getNeuroclawSystem()).taskTurn(message);
        if (task) return { text: task.text };
      } catch { /* never fail the chat for it */ }
      const text = await runForPerson(() => runner.generate(message, history.map(h => `${h.role}: ${h.content}`), undefined, null, null, null, null, { onText, split: modeWish(message) ?? splitWish(message) }));
      const run = runner.lastToolRun();
      const chat = run?.chat;
      return { text, texting: chat && (chat.reactions.length || chat.replyTo !== null || chat.messages.length || chat.ideas.length) ? chat : null };
    },
    async ideas(history) {
      const model = openModelLoop();
      if (!model) return [];
      return ideasFor(model, history.slice(-8).map(h => ({ role: h.role, content: h.content.slice(0, 1000) })));
    },
    async correct(original, corrected, prompt) {
      const { getNeuroclawSystem } = await import('../src/index.js');
      const r = await (await getNeuroclawSystem()).recordCorrection({ original, corrected, prompt: prompt || undefined });
      return r.applied ? `Taught. ${r.forgot ? `Forgot ${r.forgot} wrong answer${r.forgot === 1 ? '' : 's'}; ` : ''}the better answer is remembered.` : `Not taught: ${r.reason ?? 'no change'}.`;
    },
  });
  await runner.stop().catch(() => undefined);
  return code;
}

/** One way to start NeuroClaw: `node dist/interface/main.js <mode>`. */
export interface ModePlugin extends HubPlugin {
  readonly kind: 'command';
  readonly description: string;
  /** `argv` is what follows the mode. Does its own exiting, as each mode always did. */
  start(argv: string[]): void;
}

const exitWith = (work: Promise<number>, failed: string): void => {
  work.then(code => process.exit(code), err => { console.error(failed, err); process.exit(1); });
};

const workbenchMode = (mode: 'run' | 'tui' | 'wb', description: string): ModePlugin => ({
  id: `mode.${mode}`, name: mode, kind: 'command', description,
  start: argv => exitWith(startWorkbench(mode, argv), 'The workbench failed:'),
});

/** Every way to start the app, one plugin each. `cli` is what runs when no mode, or an unknown one, is given. */
export const modePlugins: ModePlugin[] = [
  { id: 'mode.chat', name: 'chat', kind: 'command', description: 'The terminal chat.', start: () => exitWith(startChat(), 'The chat failed:') },
  workbenchMode('run', 'One prompt, one answer.'),
  workbenchMode('tui', 'The terminal interface.'),
  workbenchMode('wb', 'Sessions, checkpoints, tool servers, bundles and usage.'),
  {
    id: 'mode.embedded', name: 'embedded', kind: 'command', description: 'The app window\'s engine: no port, requests on stdin.',
    start: () => { startEmbedded().catch(err => { console.error('Failed to start the engine:', err); process.exit(1); }); },
  },
  {
    id: 'mode.web', name: 'web', kind: 'command', description: 'The HTTP server.',
    start: ([portArg]) => {
      const port = Number(portArg) || 7861;
      const host = process.env.NEUROCLAW_WEB_HOST || '127.0.0.1';
      startWeb(port)
        .then(async (web) => {
          console.log(`Neuroclaw HTTP backend listening on http://${host}:${port}`);
          if (host !== '0.0.0.0' && host !== '::') return;
          // Last of all, so the address and the code are not scrolled away by the start-up lines.
          const { lanAddresses, lanMessage } = await import('./platform/lan-address.js');
          console.log(lanMessage(lanAddresses(port), web.setupOnly ? web.remoteAccess.firstTimeSetupCode : null));
        })
        .catch(err => {
          // EADDRINUSE is common and self-explanatory once you know the
          // cause: `npm run dev` and `npm run server` both default to the
          // same backend port (7861), so leaving one running and starting
          // the other collides -- a real report from running exactly that.
          // The raw Node stack trace this used to print didn't say why;
          // this does.
          if (err && err.code === 'EADDRINUSE') {
            console.error(
              `Failed to start web backend: port ${port} is already in use.\n` +
              `This usually means another Neuroclaw backend is already running -- ` +
              `check for an existing 'bun run dev' or 'bun run RSI' in another ` +
              `terminal, or pass a different port: node dist/interface/main.js web <port>.`
            );
          } else {
            console.error('Failed to start web backend:', err);
          }
          process.exit(1);
        });
    },
  },
  {
    id: 'mode.cli', name: 'cli', kind: 'command', description: 'The command line.',
    start: () => { bootstrap().then(cli => cli.startInteractive()).catch(err => { console.error('Failed to start Neuroclaw:', err); process.exit(1); }); },
  },
];

if (isEntryPoint()) {
  const [mode, ...argv] = process.argv.slice(2);
  const modes = new PluginHub();
  for (const m of modePlugins) modes.register(m);
  modes.resolve<ModePlugin>('command', modes.get('command', `mode.${mode}`) ? `mode.${mode}` : 'mode.cli').start(argv);
}
