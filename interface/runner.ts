import { EventEmitter } from 'node:events';
import { EncryptionManager } from './encryption.js';
import { SystemAccess } from './system-access.js';
import { MultiDesktopManager } from './multi-desktop.js';
import type { NeuroclawLLM } from "../models && skills/llm.js";
import type { NeuroPipeline, PipelineResult } from "../models && skills/core/pipeline.js";
import type { PluginRegistry } from "../plugin_manager/registry.js";
import { embedTranscript, formatTurn, type Speaker } from "../models && skills/core/neuro-lang.js";
import { chooserEnabled, routeMessage, type Route } from "../models && skills/core/engine-router.js";
import { agentToolsOn, chatToolTurn, pluginAccessFrom } from "./workbench/agent-executor.js";
import { sharedWorkbenchService } from "./workbench/service.js";
import { openBrain } from "../models && skills/core/open-model/open-brain.js";
import { setToolZipRedactor, sharedToolZip } from "../models && skills/core/tool-zip.js";
import { setBunCommandRedactor, sharedBunCommands } from "../models && skills/core/bun-commands.js";
import { redactSecrets } from "./workbench/passwords.js";
import { autoRouteForced, routeSummary, runAutoRoute, type AutoRoute, type AutoRouteContext, type AutoRouteRequest, type RouteSummary } from "../models && skills/core/auto-route.js";

/** Auto routing for one message: the switches, and where to report what it decided (per call, so two chats never share a result). */
export interface AutoRouteCall {
  request: AutoRouteRequest;
  onPlan?: (summary: RouteSummary) => void;
  /** Islands and region scores when a clean partition is known. Without them the whole network runs. */
  context?: AutoRouteContext;
}

/**
 * A workbench turn in parts: what the person asked, the agent's rules, and the last few turns. With it, intent, plugins
 * and the model all read the request itself; the rules go to the model as rules and the turns as the conversation.
 */
export interface EngineTurn {
  request?: string;
  system?: string;
  history?: Array<{ role: string; content: string }>;
  /** Each piece of the open model's reply as it is written (the terminal chat shows it live). */
  onText?: (text: string) => void;
}

export class NeuroclawRunner extends EventEmitter {
  private llm: NeuroclawLLM;
  private pipeline: NeuroPipeline;
  private pluginRegistry: PluginRegistry;
  private encryptionManager: EncryptionManager;
  private systemAccess: SystemAccess;
  private multiDesktopManager: MultiDesktopManager;
  private running = false;
  private startTime: number | null = null;
  /** Which engine the chooser picked for the last reply and why (null when the chooser is off or a plugin answered). */
  lastRoute: Route | null = null;

  // ── Section 4.1: continuous parallel output ─────────────────────────────
  // Two independent loops communicating only through shared pipeline state
  // (the mesh/hyperdimensional engine inside this.pipeline), not a blocking
  // call/return interface: injectInput() is a fire-and-forget write to a
  // shared queue; the output loop drains it on its own schedule and keeps
  // ticking (propagate -> QIL collapse -> zip-io append, via pipeline.run())
  // whether or not anything new was queued.
  private continuousTimer: ReturnType<typeof setInterval> | null = null;
  /**
   * What has been said since the last tick, and by whom.
   *
   * The speaker is stored, not inferred later: the continuous loop used to
   * join these with a space and embed the result, so the mind that never
   * stops was thinking about an anonymous run-on sentence with no way to tell
   * a question from its own answer.
   */
  private pendingInputs: Array<{ speaker: Speaker; text: string }> = [];
  private continuousTickInFlight = false;
  private continuousEmbeddingDim = 768;
  /** How many continuousTick() runs have actually fired since start() — real, not simulated. */
  private continuousTickCount = 0;

  constructor(
    llm: NeuroclawLLM,
    pipeline: NeuroPipeline,
    pluginRegistry: PluginRegistry,
    systemAccess?: SystemAccess,
    multiDesktopManager?: MultiDesktopManager,
  ) {
    super();
    this.llm = llm;
    this.pipeline = pipeline;
    this.pluginRegistry = pluginRegistry;
    this.encryptionManager = new EncryptionManager();
    this.systemAccess = systemAccess ?? new SystemAccess({ multiDesktop: true, multiMouse: true, multiKeyboard: true });
    this.multiDesktopManager = multiDesktopManager ?? this.systemAccess.getMultiDesktop();
    // The agent tool harness for chat replies (NEUROCLAW_AGENT_TOOLS=1; interface/workbench/agent-executor.ts). Off, it answers null and nothing changes.
    // A saved password never goes into the Zip Loop with a tool call (core/tool-zip.ts), nor into the Bun command log.
    setToolZipRedactor((t) => redactSecrets(t));
    setBunCommandRedactor((t) => redactSecrets(t));
    llm.setToolLoop?.((req) => chatToolTurn(req, {
      workbench: () => sharedWorkbenchService().get(),
      plugins: () => pluginAccessFrom(this.pluginRegistry),
    }));
  }

  /**
   * Text only: the language model's own answer, with NO plugin dispatch.
   *
   * generate() gives active plugins the first chance at any prompt, so a
   * prompt that happens to name a tool's command can run that tool (email,
   * terminal, files). That is right for a person typing to the agent, and wrong
   * for the agent talking to itself: the hive's work and review prompts, the
   * agent's filing and planning questions all carry text that someone else may
   * have written (a project joined from the league), and none of it should be
   * able to reach a tool. Everything the agent only THINKS goes through here.
   */
  async generateText(prompt: string): Promise<string> {
    if (!this.running) await this.start();
    return this.llm.generate(prompt, {});
  }

  async generate(
    prompt: string,
    memoryContext?: string[],
    promptingSkills?: Array<{ name: string; title?: string; description?: string }>,
    neurons?: number | null,
    effort?: number | null,
    questions?: number | null,
    autoCall?: AutoRouteCall | null,
    opts?: EngineTurn,
  ): Promise<string> {
    if (!this.running) await this.start();
    // What the person actually asked. A workbench turn (the terminal interface, `npm run app` without a window, the
    // workbench routes) sends one composed message: the agent's rules and the project's AGENTS.md, the last few turns,
    // then the request. Intent and plugin routing must read only the request: matched against the whole message, a
    // word in AGENTS.md ("web search through ...") sent EVERY turn to the Research plugin, so "hello" got a search
    // of the rules back. With `opts.request` the model answers the request too, given the rules and turns as such.
    const request = opts?.request?.trim() ? opts.request : prompt;
    // What the tool harness did is per turn: a turn the harness does not answer must not show the last one's.
    this.llm.lastToolRun = null;

    // Section 4.1/7: every real prompt also feeds the continuous output
    // loop's own queue -- "the model never stopped and was autonomous and
    // never forgot the context as new prompts were added" is what
    // injectInput() is *for*; before this it was only ever a public method
    // nothing actually called, so the loop (once started) just ticked on
    // the mesh's own recurrent dynamics with no real user input reaching
    // it at all.
    this.injectInput(request, 'user');

    // Run THORNS analysis first to determine intent. Intent detection and
    // plugin routing always use the raw prompt, so recalled memory never
    // distorts which capability handles the request.
    const thornsOut = await this.llm.thinkAbout(request);
    this.emit('thought', thornsOut);

    // Try plugin dispatch: active plugins get first chance at the intent. Not with the agent tool harness on and the
    // model ready: then the model reads every message first and uses a plugin only when it chooses to (use_plugin),
    // so a plugin that matched a word no longer takes an ordinary message ("write a poem") away from it.
    const harness = agentToolsOn() && openBrain().ready;
    const pluginResult = harness ? null : await this.pluginRegistry.dispatch(request, thornsOut.intent.intent);
    if (pluginResult != null) {
      // The plugin's input (the message) and its answer are a Bun command (core/bun-commands.ts); with the Zip Loop on
      // (NEUROCLAW_ZIP_LOOP=on) they also go into its plugins/ folder (core/tool-zip.ts).
      sharedBunCommands().record({ plugin: 'dispatch', command: thornsOut.intent.intent || 'message', input: prompt, output: String(pluginResult), ok: true });
      sharedToolZip().record({ plugin: 'dispatch', tool: thornsOut.intent.intent || 'message', input: prompt, response: String(pluginResult), ok: true });
      this.emit('plugin-response', { intent: thornsOut.intent.intent, result: pluginResult });
      return `[Plugin] ${pluginResult}`;
    }

    // Optional chooser (NEUROCLAW_CHOOSER=1, see models && skills/core/engine-router.ts):
    // reads this device (memory, load, speed, battery) and the size of the job,
    // and may hand a big one to a bigger computer this device may borrow. If it
    // does not, or that computer fails, this device answers below exactly as
    // before, so turning it on can only add an answerer, never remove one.
    this.lastRoute = null;

    // Auto route (models && skills/core/auto-route.ts): picks effort, where to answer and how much of the network
    // to run for this one message, and applies the two switches (instant, optimize prompt). It replaces the
    // chooser below for this message rather than running beside it. A dial set by hand still wins.
    // With the turn in parts, the request is what is answered; the composed message is only the fallback.
    const parts = !!opts?.request?.trim();
    let sendPrompt = parts ? request : prompt;
    let sendEffort = effort;
    let sendQuestions = questions;
    let auto: AutoRoute | null = null;
    if (autoCall && (autoCall.request.auto || autoRouteForced())) {
      auto = await runAutoRoute(sendPrompt, memoryContext ?? [], { ...autoCall.request, auto: true }, autoCall.context).catch(() => null);
      if (auto) {
        autoCall.onPlan?.(routeSummary(auto.plan, auto.prompt));
        this.emit('auto-route', auto.plan);
        if (auto.answer !== null) {
          this.injectInput(auto.answer, 'ai');
          return auto.answer;
        }
        sendPrompt = auto.prompt;
        // A dial set by hand (or by the active behaviour profile) wins over the plan's pick.
        sendEffort = typeof effort === 'number' ? effort : auto.plan.effort.level;
        sendQuestions = typeof questions === 'number' ? questions : auto.plan.questions.level;
      }
    }
    if (!auto && chooserEnabled()) {
      const route = await routeMessage(sendPrompt, memoryContext).catch(() => null);
      this.lastRoute = route;
      if (route && route.answer !== null) {
        this.emit('route', route);
        this.injectInput(route.answer, 'ai');
        return route.answer;
      }
    }

    // Fall through to LLM generation (all 6 neural subsystems), grounded in any
    // relevant recalled conversation turns (continuous context, Section 7).
    const localStart = Date.now();
    let response: string;
    try {
      const turns = parts ? (opts?.history ?? []).map(m => `${m.role === 'assistant' ? 'assistant' : 'user'}: ${m.content}`) : [];
      const context = [...(memoryContext ?? []), ...turns];
      response = await this.llm.generate(sendPrompt, {
        ...(context.length ? { memoryContext: context } : {}),
        ...(parts && opts?.system?.trim() ? { system: opts.system } : {}),
        // Prompting skills go into the Zip Loop with the prompt (llm.generate).
        ...(promptingSkills && promptingSkills.length ? { promptingSkills } : {}),
        // Neurons (how confident to act) is its own Zip Loop input beside the prompt.
        ...(typeof neurons === 'number' ? { neurons } : {}),
        // Effort (how hard to try) is the next input beside it, on its own port.
        ...(typeof sendEffort === 'number' ? { effort: sendEffort } : {}),
        // Questions (how often to ask when unsure) is the third, on Port 9.
        ...(typeof sendQuestions === 'number' ? { questions: sendQuestions } : {}),
        ...(opts?.onText ? { onText: opts.onText } : {}),
      });
    } catch (err) {
      (auto ?? this.lastRoute)?.finish(false, Date.now() - localStart);
      throw err;
    }
    (auto ?? this.lastRoute)?.finish(true, Date.now() - localStart);
    // The loop only ever saw one side of the conversation: prompts went in and
    // the agent's own answers did not, so it could never learn that an answer
    // follows a question -- there were no answers in it.
    this.injectInput(response, 'ai');
    return response;
  }

  /**
   * An incognito turn: the reply and nothing else. The open model answers from the message and the chat so far,
   * which live only in this request. Nothing reaches the mesh (no Zip Loop run, no learning, no injectInput), no
   * memory, no tool, no plugin and no log, so nothing about the turn is ever written to disk. The mesh is not used
   * as a fallback because every mesh turn changes and later saves its state; without the open model this throws.
   */
  async generateIncognito(message: string, history: Array<{ role: string; content: string }>, opts: { onText?: (t: string) => void } = {}): Promise<string> {
    const brain = openBrain();
    if (!brain.ready) {
      const st = brain.getStatus();
      throw Object.assign(new Error(`Incognito chats are answered by the open model only, so nothing is learned or saved, and it is not ready (${st.state}${st.detail ? `: ${String(st.detail).slice(0, 120)}` : ''}). Nothing was saved.`), { status: 503 });
    }
    const turns = history
      .filter(h => (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string' && h.content.trim())
      .slice(-40)
      .map(h => ({ role: h.role as 'user' | 'assistant', content: h.content.slice(0, 8000) }));
    if (turns.length && turns[turns.length - 1].role === 'user' && turns[turns.length - 1].content.trim() === message.trim()) turns.pop();
    while (turns.length && turns[0].role === 'assistant') turns.shift();
    const system = 'You are NeuroClaw, a personal AI that runs locally on its owner\'s own computer. You are helpful, direct and honest; if you do not know something, say so instead of guessing. Answer in plain text unless the person asks for code or a format. This chat is incognito: it is kept only in memory and forgotten when it is closed.';
    const run = await brain.chat([{ role: 'system', content: system }, ...turns, { role: 'user', content: message }], {
      maxTokens: 768,
      incognito: true,
      ...(opts.onText ? { onText: opts.onText } : {}),
    });
    return run.text.trim() || '(no reply)';
  }

  /** What the agent tool harness did for the last generate() (its tool steps and texting actions), or null. */
  lastToolRun(): NeuroclawLLM['lastToolRun'] { return this.llm.lastToolRun; }

  async start(): Promise<void> {
    if (this.running) return;
    this.emit('boot', { phase: 'initializing', message: 'Starting Neuroclaw...' });
    this.running = true;
    this.startTime = Date.now();
    this.emit('boot', { phase: 'llm', message: `LLM: ${this.llm.getStats().neuronCount} neurons` });
    this.emit('boot', { phase: 'encryption', message: 'Encryption ready' });
    this.emit('boot', { phase: 'system-access', message: 'System access ready' });

    // Initialize multi-desktop and virtual input devices
    try {
      const ws = await this.multiDesktopManager.initAiWorkspace();
      this.multiDesktopManager.createAiVirtualPointer();
      this.multiDesktopManager.createAiVirtualKeyboard();
      this.emit('boot', { phase: 'multi-desktop', message: `AI workspace ${ws}, virtual input devices ready` });
    } catch (e) {
      this.emit('boot', { phase: 'multi-desktop', message: `Multi-desktop: ${e}` });
    }

    this.emit('boot', { phase: 'plugins', message: `${this.pluginRegistry.getPluginCount()} plugins registered` });
    this.emit('ready', { message: 'Neuroclaw operational' });

    // Section 4.1: the continuous output loop existed (startContinuous(),
    // continuousTick(), stopContinuous() -- the latter already called from
    // stop() below in anticipation of this) but nothing ever called
    // startContinuous() itself, so "the AI never stops" was true only of
    // the *code*, never of a running process.
    //
    // Deliberately NOT started unconditionally here, though: start() is
    // called by every NeuroclawRunner instance, including the ~65 short-lived
    // ones test/smoke.mjs constructs directly and never stops -- unconditionally
    // starting a real 200ms setInterval from every one of those left dozens of
    // live timers each still calling pipeline.run() (real mesh propagation)
    // long after their owning test had moved on, which starved later tests of
    // the event loop badly enough to hang the whole suite. The one place that
    // should genuinely run forever is the actual live web server process --
    // see WebServer.start() in interface/web-server.ts, which calls
    // startContinuous() itself, right after this start() call returns.
  }

  async stop(): Promise<void> {
    this.stopContinuous();
    this.running = false;
    this.startTime = null;
    this.emit('shutdown', { phase: 'complete', message: 'Stopped' });
  }

  /**
   * Section 4.1: non-blocking input injection. Returns immediately — never
   * waits for the output loop to pause or finish a tick. The queued text is
   * picked up by whichever tick fires next; if none is ever queued, the
   * output loop keeps running on the mesh's own recurrent dynamics alone.
   */
  injectInput(text: string, speaker: Speaker = 'user'): void {
    this.pendingInputs.push({ speaker, text });
  }

  /** Whether the continuous output loop is currently running. */
  isContinuousRunning(): boolean {
    return this.continuousTimer !== null;
  }

  /**
   * Section 4.1: starts the continuous output loop. Each tick runs
   * pipeline.run() — propagate, QIL collapse, RLM thinking-steps, live
   * correction, and a zip-io append — unconditionally, on `intervalMs`,
   * regardless of whether injectInput() queued anything new. A tick that's
   * still in flight when the timer fires again is left to finish rather
   * than overlapped (Node has one thread; overlapping would race two
   * concurrent writes into the same mesh state), so "continuous" here means
   * decoupled and non-blocking for the caller, not literally simultaneous.
   */
  startContinuous(intervalMs: number = 200): void {
    if (this.continuousTimer) return;
    this.continuousTimer = setInterval(() => {
      if (this.continuousTickInFlight) return; // previous tick still running; skip this firing
      this.continuousTickInFlight = true;
      this.continuousTick()
        .catch(err => this.emit('continuous-error', err))
        .finally(() => { this.continuousTickInFlight = false; });
    }, intervalMs);
    this.emit('continuous-start', { intervalMs });
  }

  stopContinuous(): void {
    if (!this.continuousTimer) return;
    clearInterval(this.continuousTimer);
    this.continuousTimer = null;
    this.emit('continuous-stop', {});
  }

  private async continuousTick(): Promise<PipelineResult> {
    // Drain everything queued since the last tick. New injectInput() calls
    // that land *during* this tick's own (async) run() simply go into the
    // array for the *next* drain — they are never blocked by this one.
    const queued = this.pendingInputs.splice(0, this.pendingInputs.length);
    // Written the way a conversation reads -- "AI: ..." / "User: ..." -- both
    // for the transcript the pipeline ingests and for the embedding, where a
    // reserved dimension carries who has been talking.
    const text = queued.length > 0
      ? queued.map(q => formatTurn(q.speaker, q.text)).join('\n')
      : undefined;
    const embedding = new Float32Array(this.continuousEmbeddingDim);
    if (queued.length > 0) {
      const vec = embedTranscript(queued, this.continuousEmbeddingDim);
      embedding.set(vec);
    }
    const result = await this.pipeline.run(embedding, text);
    this.continuousTickCount++;
    this.emit('continuous-tick', result);
    return result;
  }

  /**
   * Real, currently-observable state of the continuous loop and its zip-io
   * context -- for a status endpoint to report honestly, not to fabricate a
   * "still thinking" message independent of whether anything is actually
   * still queued. `contextItemsHeld` is the zip loop's own item counts
   * (Section 1.10); undefined when the pipeline hasn't allocated a zipIO
   * instance yet (lazy init -- see pipeline.ts).
   */
  getContinuousStatus() {
    const zipIO = this.pipeline.getZipIO();
    return {
      running: this.isContinuousRunning(),
      tickCount: this.continuousTickCount,
      pendingInputCount: this.pendingInputs.length,
      contextItemsHeld: zipIO
        ? {
            input: zipIO.inputLoop.getTotalContextSize(),
            output: zipIO.outputLoop.getTotalContextSize(),
          }
        : undefined,
    };
  }

  getStatus() {
    return {
      running: this.running,
      subsystems: {
        llm: true,
        plugins: this.pluginRegistry.getPluginCount() > 0,
        webServer: false,
        encryption: true,
        systemAccess: true,
        multiDesktop: true,
      },
      energy: { currentWatts: 0, averageWatts: 0, peakWatts: 0, totalKWh: 0 },
      uptime: this.startTime ? (Date.now() - this.startTime) / 1000 : 0,
      llm: this.llm.getStats(),
    };
  }

  isRunning(): boolean { return this.running; }
  getEncryptionManager(): EncryptionManager { return this.encryptionManager; }
  getSystemAccess(): SystemAccess { return this.systemAccess; }
  getMultiDesktopManager(): MultiDesktopManager { return this.multiDesktopManager; }
  getLLM(): NeuroclawLLM { return this.llm; }
  getPipeline(): NeuroPipeline { return this.pipeline; }
  getPluginRegistry(): PluginRegistry { return this.pluginRegistry; }
}
