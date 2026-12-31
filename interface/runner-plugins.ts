/**
 * The runner's own steps as loop plugins (plugin_manager/loop.ts).
 *
 * `NeuroclawRunner.generate()` is now only "make the turn, run the chain". The
 * steps below are what it used to do inline, in the same order and with the
 * same effects, so with every plugin on a reply is exactly what it was:
 *
 *   runner.listen          10  the message goes into the continuous loop's queue
 *   runner.database        14  the person's own answers: popup messages and low Neurons only (may answer)
 *   runner.picked-tools    15  the tools the person picked with + run, and answer (or the model is told to use them)
 *   runner.search-database 16  Neurons set low: the wiki, the person's notes and earlier replies, by search (may answer)
 *   runner.thorns          20  THORNS reads the intent
 *   runner.tool-plugins    30  an active tool plugin may take the message (answers "[Plugin] ...")
 *   runner.ai-steps        35  a plugin the AI made may answer (workbench/app-plugins.ts)
 *   runner.auto-route      40  auto routing: effort, where to answer, how much network (may answer)
 *   runner.chooser         50  NEUROCLAW_CHOOSER: hand a big job to a bigger computer (may answer)
 *   runner.skills          55  prompting skills the person installed that fit the message go in with it
 *   runner.live-screen     57  while the owner shares their screen or devices, what they say goes in with the message
 *   runner.voice-look      58  a question asked by voice gets a look at the computer beside it (core/voice-look.ts)
 *   runner.brain           60  the brain writes the reply (models && skills/llm.js, itself a chain) [required]
 *   runner.ai-edits   after 50  plugins the AI made may edit the reply
 *   runner.remember   after 100 the reply goes into the continuous loop's queue
 *
 * The runner's boot step (the AI's own desktop and virtual mouse/keyboard) is
 * the plugin `runner.multi-desktop`, which does its work when activated.
 *
 * Switches a person sets on /api/loop-plugins are saved in the config folder
 * (loop-plugins.json) and read by every new runner.
 */

import { hideLine } from "../models && skills/core/password-detector.js";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { NeuroclawLLM } from "../models && skills/llm.js";
import type { PluginRegistry } from "../plugin_manager/registry.js";
import type { LoopChain, LoopPlugin } from "../plugin_manager/loop.js";
import type { MultiDesktopManager } from "./multi-desktop.js";
import type { Speaker } from "../models && skills/core/neuro-lang.js";
import { chooserEnabled, routeMessage, type Route } from "../models && skills/core/engine-router.js";
import { answerWithAppPlugin, editWithAppPlugins } from "./workbench/app-plugins.js";
import { agentToolsOn, contextFor } from "./workbench/agent-executor.js";
import { pickedToolsNote } from "./chat-context.js";
import { sharedToolGate } from "../models && skills/core/tool-safety.js";
import { sharedWorkbenchService } from "./workbench/service.js";
import { ownLoopsOn } from "../models && skills/core/command-loop.js";
import { aiSkillOn } from "../models && skills/core/ai-skill-switch.js";
import { openBrain } from "../models && skills/core/open-model/open-brain.js";
import { selfKnowledge } from "../models && skills/core/open-model/self-knowledge.js";
import { sharedToolZip } from "../models && skills/core/tool-zip.js";
import { sharedBunCommands } from "../models && skills/core/bun-commands.js";
import { autoRouteForced, routeSummary, runAutoRoute, type AutoRoute, type AutoRouteContext, type AutoRouteRequest, type RouteSummary } from "../models && skills/core/auto-route.js";
import type { SplitResult, SplitWish } from "../models && skills/core/split-chat.js";
import { databaseApplies, sharedPopupDatabase } from "../models && skills/core/popup-database.js";
import { foundReply, searchDatabaseApplies, sharedSearchDatabase } from "../models && skills/core/search-database.js";
import { sharedVoiceSkill } from "./voice-skill.js";
import { sharedLiveScreen } from "../models && skills/core/live-screen.js";
import { lookAtShared } from "../models && skills/core/open-model/sight.js";
import { sharedDevices, sharingAllowed } from "../models && skills/core/shared-devices.js";
import { isAutonomous, isOwnerOrAdmin } from "../models && skills/core/user-context.js";
import { configFile } from "./platform/app-paths.js";

/** The person asked for several agents or the hive mind and the brain can do it: no tool plugin or bigger computer takes the message first. */
const forAgents = (s: RunnerTurnState): boolean => (s.opts?.split?.kind === "asked" || s.opts?.split?.inWords === true) && openBrain().ready;

const INSTALLED_SKILLS_MAX = 3;
/**
 * The installed prompting skills that apply to a message, highest priority first. The built-in ones are left out: they
 * describe steps the agent's own loop carries out ("searches long-term memory ..."), which are not something to tell a
 * model it can do. A skill with words it listens for only goes beside a message that has them (`beside`, bun-loop.ts).
 */
export async function installedSkillsFor(message: string): Promise<Array<{ name: string; title: string; description: string; beside: boolean }>> {
  try {
    const { loadRegistry } = await import("../models && skills/core/prompting-skill-store.js");
    const { PROMPTING_CATEGORIES, builtInPromptingSkills } = await import("../models && skills/core/prompting-skills.js");
    const builtIn = new Set(builtInPromptingSkills().map(k => k.name));
    const registry = loadRegistry();
    return PROMPTING_CATEGORIES.flatMap(c => registry.forStep(c, message)).filter(k => !builtIn.has(k.name))
      .sort((a, b) => b.priority - a.priority).slice(0, INSTALLED_SKILLS_MAX)
      .map(k => ({ name: k.name, title: k.title, description: k.description, beside: k.when.length > 0 }));
  } catch { return []; /* no registry, or an unreadable one: the message still gets its answer */ }
}

/** What one runner turn carries between its plugins. */
export interface RunnerTurnState {
  /** The message as sent (a workbench turn: rules, turns and request in one). */
  prompt: string;
  /** What the person actually asked. Intent and tool plugins read only this. */
  request: string;
  /** True when the turn came in parts (request, system, history). */
  parts: boolean;
  memoryContext?: string[];
  promptingSkills?: Array<{ name: string; title?: string; description?: string; beside?: boolean }>;
  neurons?: number | null;
  effort?: number | null;
  questions?: number | null;
  autoCall?: { request: AutoRouteRequest; onPlan?: (s: RouteSummary) => void; context?: AutoRouteContext } | null;
  opts?: { request?: string; system?: string; history?: Array<{ role: string; content: string }>; onText?: (t: string) => void; deadlineMs?: number; popup?: boolean; voice?: boolean; split?: SplitWish | null; onSplit?: (r: SplitResult) => void; tools?: string[]; withContext?: boolean };
  /** What each tool picked with + gave back (runner.picked-tools). */
  toolRuns?: Array<{ plugin: string; ok: boolean; text: string }>;
  /** What goes to the brain; auto routing may rewrite it. */
  sendPrompt: string;
  sendEffort?: number | null;
  sendQuestions?: number | null;
  /** The shared screen and devices in words (runner.live-screen). */
  screen?: string;
  /** What THORNS read (runner.thorns). */
  thorns?: Awaited<ReturnType<NeuroclawLLM["thinkAbout"]>>;
  /** The auto route's plan when it ran (runner.auto-route). */
  auto?: AutoRoute | null;
  /** False when the answer must not go into the continuous loop (a tool plugin's answer never did). */
  remember: boolean;
}

/** The parts of the runner its plugins use. */
export interface RunnerHost {
  llm: NeuroclawLLM;
  pluginRegistry: PluginRegistry;
  multiDesktop: () => MultiDesktopManager;
  injectInput(text: string, speaker: Speaker): void;
  emit(event: string, payload: unknown): void;
  setLastRoute(route: Route | null): void;
  lastRoute(): Route | null;
}

/** Adds the runner's built-in steps to its chain. */
export function addRunnerPlugins(chain: LoopChain<RunnerTurnState>, host: RunnerHost): void {
  const plugins: Array<Omit<LoopPlugin<RunnerTurnState>, "kind" | "chain">> = [
    {
      id: "runner.multi-desktop", name: "AI desktop", order: 0,
      description: "At start: the AI's own workspace and its virtual mouse and keyboard.",
      async activate() {
        const md = host.multiDesktop();
        try {
          const ws = await md.initAiWorkspace();
          const pointer = md.createAiVirtualPointer();
          const keyboard = md.createAiVirtualKeyboard();
          const inputReady = pointer.masterId !== undefined && keyboard.masterId !== undefined;
          host.emit("boot", {
            phase: "multi-desktop",
            message: inputReady
              ? `AI workspace ${ws}; independent virtual mouse and keyboard ready`
              : `AI workspace ${ws}; virtual input registry created, but independent XInput devices are unavailable`
          });
        } catch (e) {
          host.emit("boot", { phase: "multi-desktop", message: `Multi-desktop: ${e}` });
        }
      },
    },
    {
      id: "runner.listen", name: "Listen", order: 10,
      description: "Puts the message into the never-stopping loop's queue, marked as said by the person.",
      run(turn) { host.injectInput(turn.state.request, "user"); },
    },
    {
      id: "runner.database", name: "Popup database", order: 14,
      description: "Answers from the questions and answers the person wrote (popup-database.ts). Only for the popup and for a low Neurons dial.",
      run(turn) {
        const s = turn.state;
        if (forAgents(s) || s.opts?.tools?.length || s.opts?.withContext) return;
        const popup = s.opts?.popup === true;
        if (!popup && s.neurons == null) return;
        const db = sharedPopupDatabase();
        if (databaseApplies({ popup, neurons: s.neurons }, db.lowNeurons())) turn.answer = db.answer(s.request)?.answer ?? null;
      },
    },
    {
      id: "runner.picked-tools", name: "Picked tools", order: 15, required: true,
      description: "Tools the person picked with + in the message box: they run on the message and answer it. With the agent tool harness on, the model is told to use them instead.",
      async run(turn) {
        const s = turn.state, picked = s.opts?.tools ?? [];
        if (!picked.length) return;
        if (agentToolsOn() && openBrain().ready) { s.sendPrompt += pickedToolsNote(picked); return; }
        const runs: NonNullable<RunnerTurnState["toolRuns"]> = [], lines: string[] = [];
        for (const id of picked) {
          const plugin = id.slice(id.indexOf(":") + 1);
          const name = host.pluginRegistry.getPlugin(plugin)?.name ?? plugin;
          // A risky tool waits for a yes. The gate is named here because the terminal chat's registry only has one for apps.
          const r = id.startsWith("plugin:")
            ? await host.pluginRegistry.runTool(plugin, s.request, sharedToolGate())
            : { status: "unavailable", text: "This tool is used by the open model, which is not ready now." };
          const nothing = r.status === "ran" && r.text.trim() === s.request.trim();
          const text = nothing ? "That tool had nothing to do for this request." : r.text;
          const ok = r.status === "ran" && !nothing;
          runs.push({ plugin, ok, text });
          lines.push(`[${name}] ${text}`);
          sharedBunCommands().record({ plugin, command: "message", input: s.prompt, output: text, ok });
          sharedToolZip().record({ plugin, tool: "message", input: s.prompt, response: text, ok });
        }
        s.toolRuns = runs;
        s.remember = false;
        turn.answer = lines.join("\n\n");
      },
    },
    {
      id: "runner.search-database", name: "Search database", order: 16,
      description: "Neurons under 50: answers at once from the wiki, the person's notes and earlier replies when search is sure; else the AI answers.",
      run(turn) {
        const s = turn.state;
        // A workbench turn (parts) or one for several agents is work to do, not something to look up.
        if (!searchDatabaseApplies(s.neurons) || s.parts || forAgents(s) || s.opts?.tools?.length || s.opts?.withContext) return;
        const turns = [...(s.memoryContext ?? [])];
        if (turns[turns.length - 1] === `user: ${s.request}`) turns.pop(); // the page sends the message itself along too
        try {
          const found = sharedSearchDatabase().answer(s.request, turns);
          if (!found) return;
          s.remember = false; // nothing new was said: the loop has these words already
          turn.answer = foundReply(found);
        } catch { /* unreadable files: the AI answers */ }
      },
    },
    {
      id: "runner.thorns", name: "Intent (THORNS)", order: 20,
      description: "Reads what the message wants (intent, cross-check, plan) from the request alone.",
      async run(turn) {
        turn.state.thorns = await host.llm.thinkAbout(turn.state.request);
        host.emit("thought", turn.state.thorns);
      },
    },
    {
      id: "runner.file-jobs", name: "Jobs in a file", order: 25,
      description: "Without Kimi: \"In list.txt: delete the milk line; add salt\" is done by NeuroClaw's own network, one command loop a job.",
      async run(turn) {
        const s = turn.state, wb = ownLoopsOn() && !openBrain().ready && aiSkillOn("loop-net") ? sharedWorkbenchService().get() : null;
        if (!wb || s.parts) return;
        const { ownFileJobs } = await import("./workbench/loop-tools.js");
        const agent = "build", call = { agent: { name: agent }, runTool: (req: Parameters<typeof wb.runTool>[0], fn: () => Promise<string>) => wb.runTool({ ...req, agent }, fn), subagents: async () => [] };
        const answer = await ownFileJobs(s.request, contextFor(call as unknown as Parameters<typeof contextFor>[0], wb, wb.root));
        if (answer !== null) turn.answer = answer;
      },
    },
    {
      id: "runner.tool-plugins", name: "Tool plugins", order: 30,
      description: "An active tool plugin may answer the message itself. Skipped when the agent tool harness and the open model are on: then the model picks tools.",
      async run(turn) {
        const s = turn.state;
        if ((agentToolsOn() && openBrain().ready) || forAgents(s)) return;
        const intent = s.thorns?.intent.intent ?? "";
        const result = await host.pluginRegistry.dispatch(s.request, intent);
        if (result == null) return;
        // The plugin's input (the message) and its answer are a Bun command (core/bun-commands.ts); with the Zip Loop on
        // (NEUROCLAW_ZIP_LOOP=on) they also go into its plugins/ folder (core/tool-zip.ts).
        sharedBunCommands().record({ plugin: "dispatch", command: intent || "message", input: s.prompt, output: String(result), ok: true });
        sharedToolZip().record({ plugin: "dispatch", tool: intent || "message", input: s.prompt, response: String(result), ok: true });
        host.emit("plugin-response", { intent, result });
        s.remember = false;
        turn.answer = `[Plugin] ${result}`;
      },
    },
    {
      id: "runner.ai-steps", name: "Steps the AI made", order: 35,
      description: "A plugin the AI made to answer messages like this one may answer, in the sandbox.",
      async run(turn) {
        if (forAgents(turn.state)) return;
        const made = await answerWithAppPlugin(turn.state.request);
        if (made !== null) turn.answer = made;
      },
    },
    {
      id: "runner.auto-route", name: "Auto route", order: 40,
      description: "When auto is on: picks effort, where to answer and how much of the network to run; may answer at once.",
      async run(turn) {
        const s = turn.state;
        const call = s.autoCall;
        if (!call || !(call.request.auto || autoRouteForced()) || forAgents(s)) return;
        const auto = await runAutoRoute(s.sendPrompt, s.memoryContext ?? [], { ...call.request, auto: true }, call.context).catch(() => null);
        if (!auto) return;
        s.auto = auto;
        call.onPlan?.(routeSummary(auto.plan, auto.prompt));
        host.emit("auto-route", auto.plan);
        if (auto.answer !== null) { turn.answer = auto.answer; return; }
        s.sendPrompt = auto.prompt;
        // A dial set by hand (or by the active behaviour profile) wins over the plan's pick.
        s.sendEffort = typeof s.effort === "number" ? s.effort : auto.plan.effort.level;
        s.sendQuestions = typeof s.questions === "number" ? s.questions : auto.plan.questions.level;
      },
    },
    {
      id: "runner.chooser", name: "Chooser", order: 50,
      description: "NEUROCLAW_CHOOSER=1 and no auto route: may hand a big job to a bigger computer this device may borrow.",
      async run(turn) {
        const s = turn.state;
        if (s.auto || !chooserEnabled() || forAgents(s)) return;
        const route = await routeMessage(s.sendPrompt, s.memoryContext).catch(() => null);
        host.setLastRoute(route);
        if (route && route.answer !== null) {
          host.emit("route", route);
          turn.answer = route.answer;
        }
      },
    },
    {
      id: "runner.skills", name: "Installed prompting skills", order: 55,
      description: "Prompting skills the person installed (Store) that fit this message go into the turn's prompting-skills/ folder, at most 3.",
      async run(turn) {
        const s = turn.state;
        const have = new Set((s.promptingSkills ?? []).map(k => k.name));
        const more = (await installedSkillsFor(s.request)).filter(k => !have.has(k.name));
        if (more.length) s.promptingSkills = [...(s.promptingSkills ?? []), ...more];
      },
    },
    {
      id: "runner.live-screen", name: "Live screen and devices", order: 57,
      description: "While the owner shares their screen, microphone, camera or other devices: what they say now, and what changed, goes in beside the message. Nothing is shared until its button is pressed.",
      async run(turn) {
        // Only the owner's own chat: another account, or the AI thinking by itself, never gets their screen or devices.
        if (!sharingAllowed() || turn.state.parts || !isOwnerOrAdmin() || isAutonomous()) return;
        // With NEUROCLAW_SIGHT=on the eyes look too (open-model/sight.ts). That takes seconds, so not for an instant answer.
        const seen = turn.state.autoCall?.request?.instant === true ? { screen: "", camera: "" } : await lookAtShared({ screen: () => sharedLiveScreen().latest()?.bytes ?? null, camera: () => sharedDevices().picture() });
        turn.state.screen = [[sharedLiveScreen().tell(), seen.screen], [sharedDevices().tell(), seen.camera]].map(p => p.filter(Boolean).join("\n")).filter(Boolean).join("\n\n");
      },
    },
    {
      id: "runner.voice-look", name: "Look around for a spoken question", order: 58,
      description: "A question asked by voice gets one look at the computer beside it: a screenshot, the open windows and what the one in use says, commands running, and how the computer is doing. Only with voice on; its switch is on /popup-database.",
      async run(turn) {
        if (turn.state.opts?.voice !== true || turn.state.parts || !isOwnerOrAdmin() || isAutonomous()) return;
        const look = await sharedVoiceSkill()?.look.tell();
        if (look) turn.state.screen = [turn.state.screen, look].filter(Boolean).join("\n\n");
      },
    },
    {
      id: "runner.brain", name: "Brain", order: 60, required: true,
      description: "The brain writes the reply: the open model when it is loaded, else the Zip Loop (itself a chain of brain.* plugins).",
      async run(turn) {
        const s = turn.state;
        const localStart = Date.now();
        const finish = (ok: boolean) => (s.auto ?? host.lastRoute())?.finish(ok, Date.now() - localStart);
        try {
          const turns = s.parts ? (s.opts?.history ?? []).map(m => `${m.role === "assistant" ? "assistant" : "user"}: ${hideLine(m.role, m.content)}`) : [];
          const context = [...(s.memoryContext ?? []), ...turns];
          turn.answer = await host.llm.generate(s.sendPrompt, {
            ...(context.length ? { memoryContext: context } : {}),
            ...(s.parts && s.opts?.system?.trim() ? { system: s.opts.system } : {}),
            // What it has, so the open model can say so: the plugins switched on now, and who runs them.
            about: selfKnowledge({ plugins: host.pluginRegistry.listActivePlugins().map((p) => p?.name ?? ""), callsTools: agentToolsOn() }),
            ...(s.screen ? { screen: s.screen } : {}),
            // Prompting skills go into the Zip Loop with the prompt (llm.generate).
            ...(s.promptingSkills && s.promptingSkills.length ? { promptingSkills: s.promptingSkills } : {}),
            // Neurons (how confident to act) is its own Zip Loop input beside the prompt.
            ...(typeof s.neurons === "number" ? { neurons: s.neurons } : {}),
            // Instant: as fast as it goes, the fewest islands a piece (pace.ts).
            ...(s.autoCall?.request?.instant === true ? { instant: true } : {}),
            // The person's time limit: the open model shrinks as much as it needs and answers by then (pace.ts).
            ...(typeof s.autoCall?.request?.timeLimitAt === "number" ? { timeLimitAt: s.autoCall.request.timeLimitAt } : {}),
            // Effort (how hard to try) is the next input beside it, on its own port.
            ...(typeof s.sendEffort === "number" ? { effort: s.sendEffort } : {}),
            // Questions (how often to ask when unsure) is the third, on Port 9.
            ...(typeof s.sendQuestions === "number" ? { questions: s.sendQuestions } : {}),
            ...(s.opts?.onText ? { onText: s.opts.onText } : {}),
            ...(s.opts?.split ? { split: s.opts.split } : {}),
            ...(s.opts?.onSplit ? { onSplit: s.opts.onSplit } : {}),
            // A caller with a time budget (the hive's internal thinking): the Zip Loop stops reading at it.
            ...(typeof s.opts?.deadlineMs === "number" ? { deadlineMs: s.opts.deadlineMs } : {}),
          } as Parameters<NeuroclawLLM["generate"]>[1]);
        } catch (err) {
          finish(false);
          throw err;
        }
        finish(true);
      },
    },
    {
      id: "runner.ai-edits", name: "Edits the AI made", order: 50, phase: "after",
      description: "Plugins the AI made to edit replies to messages like this one, in the sandbox.",
      async run(turn) {
        if (turn.answer !== null) turn.answer = await editWithAppPlugins(turn.state.request, turn.answer);
      },
    },
    {
      id: "runner.remember", name: "Remember", order: 100, phase: "after",
      description: "Puts the reply into the never-stopping loop's queue, marked as said by the AI, so it learns an answer follows a question.",
      run(turn) {
        if (turn.answer !== null && turn.state.remember) host.injectInput(turn.answer, "ai");
      },
    },
  ];
  for (const p of plugins) chain.add(p);
}

// ── Saved switches ───────────────────────────────────────────────────────────

export const LOOP_PLUGINS_CONFIG = "loop-plugins.json";

/** Plugin ids a person turned off, from the config folder. Missing or unreadable file: none. */
export function readSavedLoopOff(): string[] {
  try {
    const raw = JSON.parse(readFileSync(configFile(LOOP_PLUGINS_CONFIG).read, "utf-8")) as { off?: unknown };
    return Array.isArray(raw.off) ? raw.off.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Saves the off list. Returns an error message instead of throwing. */
export function saveLoopOff(off: string[]): string | null {
  try {
    const file = configFile(LOOP_PLUGINS_CONFIG).write;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ off: [...new Set(off)].sort() }, null, 2) + "\n");
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}
