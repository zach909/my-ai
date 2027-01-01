import { EventEmitter } from 'node:events';
import { applyHarness, onHarnessSwitch, roundReviewOn } from './workbench/full-harness.js';
import { roundReview, useReviewModel } from './workbench/round-review.js';
import { EncryptionManager } from './encryption.js';
import { SystemAccess } from './system-access.js';
import { MultiDesktopManager } from './multi-desktop.js';
import { ONE_BRAIN_SILENT_REPLY, type NeuroclawLLM } from "../models && skills/llm.js";
import type { NeuroPipeline, PipelineResult } from "../models && skills/core/pipeline.js";
import type { PluginRegistry } from "../plugin_manager/registry.js";
import { embedTranscript, formatTurn, type Speaker } from "../models && skills/core/neuro-lang.js";
import type { Route } from "../models && skills/core/engine-router.js";
import { watchParts } from '../src/part-watch.js';
import { chatToolTurn, openModelLoop, pluginAccessFrom } from "./workbench/agent-executor.js";
import { PluginHub } from "../plugin_manager/kinds.js";
import { LoopChain, loopOffFromEnv, setLoopLearner, type LoopTraceEntry } from "../plugin_manager/loop.js";
import { loopLearner } from "./workbench/learnables.js";
import { selfLearnOn } from "./workbench/self-learn.js";
import { addRunnerPlugins, readSavedLoopOff, type RunnerTurnState } from "./runner-plugins.js";
import { sharedWorkbenchService } from "./workbench/service.js";
import { cleanAppLines, openBrain, personTimeLeft } from "../models && skills/core/open-model/open-brain.js";
import { HEAR, SAY, commandIoOn } from "../models && skills/core/open-model/command-io.js";
import { meshCodeOn, speakParts } from "../models && skills/core/mesh-code.js";
import { pluginOf, setToolZipRedactor } from "../models && skills/core/tool-zip.js";
import { REPLY_FILE, inTurn, sharedBunLoop, type BunTurn } from "../models && skills/core/bun-loop.js";
import { limitLeftMs, personWaiting } from "../models && skills/core/ai-lane.js";
import { setBunCommandRedactor } from "../models && skills/core/bun-commands.js";
import { setThinkingRedactor } from "../models && skills/core/thinking-stream.js";
import { hideFound, hideTyped } from "../models && skills/core/password-detector.js";
import { redactSecrets } from "./workbench/passwords.js";
import type { SplitResult, SplitWish } from "../models && skills/core/split-chat.js";
import { splitTool, splitTurn } from "./workbench/split-turn.js";
import type { AutoRouteContext, AutoRouteRequest, RouteSummary } from "../models && skills/core/auto-route.js";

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
  /**
   * Give up on the Zip Loop's answer after this many milliseconds (llm.generate's own `deadlineMs`). A run cut off
   * reads as silent rather than hanging the caller. The hive's internal thinking passes it (src/index.ts
   * hiveGenerate) so a multi-agent discussion has a bounded cost.
   */
  deadlineMs?: number;
  /** Typed in the Ctrl+Alt+Space popup: the popup database may answer it (core/popup-database.ts). */
  popup?: boolean;
  /** Asked by voice, at this computer: a look around goes in beside it (core/voice-look.ts). */
  voice?: boolean;
  /** A person's message that may be split between several agents (core/split-chat.ts splitWish). Left out: never. */
  split?: SplitWish | null;
  /** Tools the person picked with + for this message (chat-context.ts): "plugin:<id>" or "tool:<name>". */
  tools?: string[];
  /** The person chose to let the AI read what looks like a password in this message ("Send it anyway"). */
  secretsOk?: boolean;
  /** The message carries things picked with @: it is about those, not something to look up elsewhere. */
  withContext?: boolean;
  /** Called when the reply came from several agents. */
  onSplit?: (r: SplitResult) => void;
  /** Called with who really wrote the reply and which plugins and tools ran for it. */
  onMade?: (made: TurnMade) => void;
  /** Called with the turn's folders (core/bun-loop.ts) once the reply is in them. */
  onFolders?: (turn: BunTurn) => void;
}

/** One plugin or tool that really ran for a reply: what went in and what came out, cut to MADE_TEXT_CHARS, saved passwords blanked. */
export interface MadeCall { plugin: string; tool: string; ok: boolean; input: string; output: string }

/**
 * Who wrote a reply. `open-model`: the downloaded model (Kimi), its name in `model`. `plugin`: a tool plugin answered and no
 * model wrote anything. `mesh`: OneBrain through the Zip Loop. `app`: a fixed sentence of the app's (nothing to say, out of
 * time). `database`: an answer the person wrote (core/popup-database.ts). `router`: auto route or the chooser answered.
 */
export interface TurnMade { writer: 'open-model' | 'search' | 'plugin' | 'mesh' | 'app' | 'router' | 'database'; model: string | null; calls: MadeCall[] }

const MADE_TEXT_CHARS = 2000;
const madeText = (v: unknown): string => {
  let s: string;
  try { s = typeof v === 'string' ? v : JSON.stringify(v ?? null) ?? ''; } catch { s = String(v); }
  return redactSecrets(s).slice(0, MADE_TEXT_CHARS);
};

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
  /**
   * The runner as a series of plugins (plugin_manager/loop.ts): every step of answering a message is a loop plugin
   * in this chain. List with `plugins.describe()`, switch with `plugins.setEnabled(id, on)`, add or replace with
   * `plugins.use(plugin)`. The brain's own steps are the chain `getLLM().brainPlugins`, in the same hub.
   */
  readonly plugins: LoopChain<RunnerTurnState>;
  /** The hub both chains live in (kind "loop"). */
  readonly hub: PluginHub;
  /** The tool plugins, for pages that list every part. */
  get registry(): PluginRegistry { return this.pluginRegistry; }
  /** Which plugins ran for the last generate(), how long each took, and which one answered. */
  lastTrace: LoopTraceEntry[] = [];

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
    // One hub for the whole runner. Switched-off plugins: NEUROCLAW_LOOP_OFF, then what a person saved.
    const off = [...loopOffFromEnv(), ...readSavedLoopOff()];
    // Self-learning (NEUROCLAW_SELF_LEARN=on): each optional step of the runner and the brain learns whether to run.
    // The one switch for the whole harness (full-harness.ts) is applied first, so what it turns on is on from here.
    applyHarness();
    const learning = () => {
      setLoopLearner(selfLearnOn() ? loopLearner() as unknown as Parameters<typeof setLoopLearner>[0] : null);
      useReviewModel(openModelLoop);
      if (roundReviewOn()) roundReview().start(); else if (roundReview().listening) roundReview().stop();
      watchParts(roundReviewOn());
    };
    learning();
    onHarnessSwitch(learning);
    this.hub = new PluginHub();
    this.plugins = new LoopChain<RunnerTurnState>(this.hub, 'runner', off);
    addRunnerPlugins(this.plugins, {
      llm,
      pluginRegistry,
      multiDesktop: () => this.multiDesktopManager,
      injectInput: (text, speaker) => this.injectInput(text, speaker),
      emit: (event, payload) => { this.emit(event, payload); },
      setLastRoute: (route) => { this.lastRoute = route; },
      lastRoute: () => this.lastRoute,
    });
    llm.useLoopHub?.(this.hub, off);
    // The agent tool harness for chat replies (NEUROCLAW_AGENT_TOOLS, on by default; interface/workbench/agent-executor.ts). Off, it answers null and nothing changes.
    // A saved password never goes into the Zip Loop with a tool call (core/tool-zip.ts), nor into the Bun command log.
    setToolZipRedactor((t) => redactSecrets(t));
    setBunCommandRedactor((t) => redactSecrets(t));
    setThinkingRedactor((t) => redactSecrets(t));
    const harness = {
      workbench: () => sharedWorkbenchService().get(),
      plugins: () => pluginAccessFrom(this.pluginRegistry),
    };
    llm.setToolLoop?.((req) => chatToolTurn(req, { ...harness, chatTools: (r) => { const t = splitTool(r, harness); return t ? [t] : []; } }));
    llm.setSplitLoop?.((req) => splitTurn(req, harness));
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
    // Its own thinking: folders of its own, forgotten when it is done, so nothing of it lands in a person's turn.
    return inTurn(sharedBunLoop().open(false), () => this.llm.generate(hideFound(prompt), {}));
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
    // What the person actually asked. A workbench turn (the terminal interface, `node --run app` without a window, the
    // workbench routes) sends one composed message: the agent's rules and the project's AGENTS.md, the last few turns,
    // then the request. Intent and plugin routing must read only the request: matched against the whole message, a
    // word in AGENTS.md ("web search through ...") sent EVERY turn to the Research plugin, so "hello" got a search
    // of the rules back. With `opts.request` the model answers the request too, given the rules and turns as such.
    const parts = !!opts?.request?.trim();
    // Every way in ends here, so passwords are hidden here too (core/password-detector.ts), whoever called.
    if (!opts?.secretsOk) prompt = parts ? hideFound(prompt) : hideTyped(prompt);
    const request = parts ? (opts!.secretsOk ? opts!.request! : hideTyped(opts!.request!)) : prompt;
    memoryContext = memoryContext?.map(hideFound);
    // What the tool harness did and where the chooser sent it are per turn: a turn must not show the last one's.
    this.llm.lastToolRun = null;
    this.llm.lastOpenModelRun = null;
    this.lastRoute = null;
    let split: SplitResult | null = null;
    const turnOpts = opts?.onMade ? { ...opts, onSplit: (r: SplitResult) => { split = r; opts.onSplit?.(r); } } : opts;
    // Every step from here on is a loop plugin (interface/runner-plugins.ts): listen, THORNS, tool plugins, auto
    // route, chooser, brain, remember. `this.plugins` lists them, turns them on and off, and takes new ones.
    // The whole turn runs in its own folders (core/bun-loop.ts): every command a step runs is written into them.
    const folders = sharedBunLoop().open(personWaiting());
    folders.asked = request;
    folders.fill({ prompt: request, promptingSkills });
    const turn = await inTurn(folders, () => this.plugins.run({
      prompt, request, parts,
      memoryContext, promptingSkills, neurons, effort, questions, autoCall, opts: turnOpts,
      sendPrompt: parts ? request : prompt,
      sendEffort: effort,
      sendQuestions: questions,
      remember: true,
    }));
    this.lastTrace = turn.trace;
    if (turn.answer === null) throw new Error('No runner plugin answered (runner.brain always does; was it replaced by one that does not?).');
    folders.write(REPLY_FILE, cleanAppLines(turn.answer));
    opts?.onFolders?.(folders);
    opts?.onMade?.(this.whoMade(turn.answeredBy, turn.answer, request, split, turn.state.toolRuns));
    return turn.answer;
  }

  /** Who wrote this turn's reply and what ran for it, read off what the steps left behind. Nothing here is guessed from the reply's words. */
  private whoMade(answeredBy: string | null, answer: string, request: string, split: SplitResult | null, picked?: Array<{ plugin: string; ok: boolean; text: string }>): TurnMade {
    if (answeredBy === 'runner.picked-tools') {
      return { writer: 'plugin', model: null, calls: (picked ?? []).map(r => ({ plugin: r.plugin, tool: 'message', ok: r.ok, input: madeText(request), output: madeText(r.text) })) };
    }
    if (answeredBy === 'runner.tool-plugins' || answeredBy === 'runner.ai-steps') {
      const plugin = answeredBy === 'runner.ai-steps' ? 'ai-made' : this.pluginRegistry.explainLastRouting().handledBy ?? 'plugin';
      return { writer: 'plugin', model: null, calls: [{ plugin, tool: 'message', ok: true, input: madeText(request), output: madeText(answer) }] };
    }
    if (answeredBy === 'runner.auto-route' || answeredBy === 'runner.chooser') return { writer: 'router', model: null, calls: [] };
    if (answeredBy === 'runner.database') return { writer: 'database', model: null, calls: [] };
    if (answeredBy === 'runner.search-database') return { writer: 'search', model: null, calls: [] };
    if (answeredBy !== 'runner.brain') return { writer: 'plugin', model: null, calls: [] };
    const tools = this.llm.lastToolRun;
    const calls = (tools?.steps ?? []).map((st): MadeCall => ({ ...pluginOf(st.tool, st.arguments), ok: st.ok, input: madeText(st.arguments), output: madeText(st.result) }));
    const run = this.llm.lastOpenModelRun;
    if (tools || split || run?.text.trim()) return { writer: 'open-model', model: run?.model ?? openBrain().getStatus().model ?? null, calls };
    return { writer: run || answer.startsWith(ONE_BRAIN_SILENT_REPLY) ? 'app' : 'mesh', model: null, calls };
  }

  /**
   * An incognito turn: the reply and nothing else. The open model answers from the message and the chat so far,
   * which live only in this request. Nothing reaches the mesh (no Zip Loop run, no learning, no injectInput), no
   * memory, no tool, no plugin and no log, so nothing about the turn is ever written to disk. The mesh is not used
   * as a fallback because every mesh turn changes and later saves its state; without the open model this throws.
   */
  async generateIncognito(message: string, history: Array<{ role: string; content: string }>, opts: { onText?: (t: string) => void } = {}): Promise<string> {
    // The time limit of the turn it runs in holds here too (open-brain.ts reads it).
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
    const system = `You are NeuroClaw, a personal AI that runs locally on its owner's own computer. You are helpful, direct and honest; if you do not know something, say so instead of guessing. ${commandIoOn() ? 'What you say is' : 'Answer in'} plain text unless the person asks for code or a format. This chat is incognito: it is kept only in memory and forgotten when it is closed.`;
    const run = await brain.chat([{ role: 'system', content: system }, ...turns, { role: 'user', content: message }], {
      maxTokens: 768,
      incognito: true,
      deadlineMs: limitLeftMs() === Infinity ? personTimeLeft() : 0,
      ...(opts.onText ? { onText: opts.onText } : {}),
    });
    return run.text.trim() || '(no reply)';
  }

  /** What the agent tool harness did for the last generate() (its tool steps and texting actions), or null. */
  lastToolRun(): NeuroclawLLM['lastToolRun'] { return this.llm.lastToolRun; }
  /** What the open model's last reply measured against the Neurons dial's time (core/open-model/pace.ts), or null. */
  lastPace(): NonNullable<NeuroclawLLM['lastOpenModelRun']>['pace'] | null { return this.llm.lastOpenModelRun?.pace ?? null; }

  async start(): Promise<void> {
    if (this.running) return;
    this.emit('boot', { phase: 'initializing', message: 'Starting Neuroclaw...' });
    this.running = true;
    this.startTime = Date.now();
    this.emit('boot', { phase: 'llm', message: `LLM: ${this.llm.getStats().neuronCount} neurons` });
    this.emit('boot', { phase: 'encryption', message: 'Encryption ready' });
    this.emit('boot', { phase: 'system-access', message: 'System access ready' });

    // Boot steps are loop plugins too (runner.multi-desktop: the AI's own desktop and virtual input devices).
    for (const f of await this.plugins.activate()) this.emit('boot', { phase: f.id, message: `${f.id}: ${f.error}` });

    this.emit('boot', { phase: 'plugins', message: `${this.pluginRegistry.getPluginCount()} plugins registered` });
    this.emit('boot', { phase: 'loop-plugins', message: `Runner: ${this.plugins.plugins().length} loop plugins (${this.plugins.offIds().length} off)` });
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
    // Boot plugins run again on the next start().
    await this.hub.deactivateAll();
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
    // Bun command code: hear(`..`) for what the person said, say(`..`) for what the AI said (core/mesh-code.ts). In the
    // embedding a reserved dimension carries who has been talking.
    const text = queued.length > 0
      ? queued.map(q => (meshCodeOn() ? speakParts(q.speaker === 'ai' ? SAY : HEAR, q.text) : formatTurn(q.speaker, q.text))).join('\n')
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
