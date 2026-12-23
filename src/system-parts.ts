/**
 * The AI's own parts, one plugin each (kind "core"): its brain, memory, planner, hive, critic, curiosity and the rest.
 *
 * These used to be 65 statements in NeuroclawSystem's constructor and the body of initialize(). Now the system runs this list
 * in order; what each part does has not changed. A part can be:
 *   - seen: `system.parts` is a PluginHub, and GET /api/plugin-host lists them;
 *   - replaced before the system is made: `replaceSystemPart({ ...part, build(sys) { sys.empathy = new MyEmpathy(); } })`;
 *   - added: the same call with a new id, and an order between two others;
 *   - turned off with NEUROCLAW_PARTS_OFF=system.auto-map,... unless it is `required` (another part uses it).
 */
import { join } from "node:path";
import { NeuroclawLLM } from "../models && skills/llm.js";
import { NeuroPipeline } from "../models && skills/core/pipeline.js";
import { PluginRegistry } from "../plugin_manager/registry.js";
import { NetSkillMesh } from "../models && skills/core/net-skill-mesh.js";
import { NeuroclawRunner } from "../interface/runner.js";
import { AlignmentVeto } from "../models && skills/core/alignment-veto.js";
import { ZipIOSystem, PromptMeshFeed } from "../models && skills/core/zip-io.js";
import { ContinuousLearner } from "../models && skills/core/continuous-learning.js";
import { SharedMeshSync, DEFAULT_SYNC_INTERVAL_MS } from "../models && skills/core/shared-mesh-sync.js";
import { sharedToolGate } from "../models && skills/core/tool-safety.js";
import { EmpathyEngine } from "../models && skills/core/empathy.js";
import { HiveMind } from "../models && skills/core/hive-mind.js";
import { LongTermMemory } from "../models && skills/core/long-term-memory.js";
import { PlanTracker } from "../models && skills/core/plan-tracker.js";
import { SelfHealer } from "../models && skills/core/self-healer.js";
import { ContextCompressor } from "../models && skills/core/context-compressor.js";
import { IntentRouter } from "../models && skills/core/intent-router.js";
import { PromptingSkill } from "../models && skills/core/prompting-skill.js";
import { PromptLibrary } from "../models && skills/core/prompt-library.js";
import { WorkingMemory } from "../models && skills/core/working-memory.js";
import { SelfMonitor } from "../models && skills/core/self-monitor.js";
import { MistakeTracker } from "../models && skills/core/mistake-tracker.js";
import { ActionLog } from "../models && skills/core/action-log.js";
import { KnowledgeGraph } from "../models && skills/core/knowledge-graph.js";
import { WorldModel } from "../models && skills/core/world-model.js";
import { MathEngine } from "../models && skills/core/math-engine.js";
import { Critic } from "../models && skills/core/critic.js";
import { SkillLibrary } from "../models && skills/core/skill-library.js";
import { PluginLibrary } from "../models && skills/core/plugin-library.js";
import { ReasoningEngine } from "../models && skills/core/reasoning-engine.js";
import { KnowledgeTransfer } from "../models && skills/core/knowledge-transfer.js";
import { SelfModel } from "../models && skills/core/self-model.js";
import { SelfImprovement } from "../models && skills/core/self-improvement.js";
import { AutonomousLearner } from "../models && skills/core/autonomous-learner.js";
import { CuriosityDrive } from "../models && skills/core/curiosity.js";
import { Researcher } from "../models && skills/core/researcher.js";
import { publishPromptingSkill } from "../models && skills/core/prompting-skill-store.js";
import { researchChain, setResearchRunner, type ChainDeps } from "../models && skills/core/research-chain.js";
import { Referee, type EvidenceSource } from "../models && skills/core/referee.js";
import { searxngSearch } from "../plugins/searxng.js";
import { PredictionEngine } from "../models && skills/core/prediction-engine.js";
import { DoorwayRegistry } from "../models && skills/core/doorways.js";
import { PortLanes } from "../models && skills/core/port-lanes.js";
import { ReplayStore } from "../models && skills/core/context-replay.js";
import { SkillAccuracyLedger } from "../models && skills/core/net-skill-accuracy.js";
import { DiscoveryEngine } from "../models && skills/core/discovery-engine.js";
import { ArchitectureMapper } from "../models && skills/core/architecture-mapper.js";
import { PerformanceMonitor } from "../models && skills/core/performance-monitor.js";
import { CallHistoryPlugin } from "../plugins/call-history.js";
import { PhoneCallsPlugin } from "../plugins/phone-calls.js";
import { createPluginInstance, pluginExtensions } from "../plugins/index.js";
import { LinuxPermissionToolsPlugin } from "../plugins/linux-permission-plugin.js";
import { rootAccessRequest, manageService, helperStatus, loadBrokerSettings, runAdminCommand } from "../models && skills/core/linux-privilege-broker.js";
import { flatpakPermissionsAdapter, loadSandboxFile } from "../models && skills/core/linux-sandbox-store.js";
import { linuxSandboxEnabled, parseSandboxFlags } from "../plugins/linux-sandbox.js";
import { ACCESS_INSPECTION_PERMISSIONS, accessInspectionAdapters, processCapabilities } from "../models && skills/core/linux-access-inspect.js";
import type { SkillDefinition } from "../plugin_manager/types.js";
import { classifyDomain, domainToCapability, type NeuroclawSystem } from "./index.js";
import type { HubPlugin } from "../plugin_manager/kinds.js";

export interface SystemPart extends HubPlugin {
  readonly kind: "core";
  readonly order: number;
  readonly description: string;
  /** Another part uses it, so it cannot be turned off (it can be replaced). */
  readonly required?: boolean;
  /** Makes the part and puts it on the system, in the constructor. */
  build?(s: NeuroclawSystem): void;
  /** Work done once, in initialize(), after every part exists. */
  start?(s: NeuroclawSystem): Promise<void>;
}

const changed = new Map<string, SystemPart>();

/** Replace a part (same id) or add one (new id) in every system made from now on. Returns a function that undoes it. */
export function replaceSystemPart(part: SystemPart): () => void {
  changed.set(part.id, part);
  return () => { if (changed.get(part.id) === part) changed.delete(part.id); };
}

/** The parts of one phase, in the order they run, with replacements in and the switched-off ones out. */
export function systemParts(phase: "build" | "start", off: string = process.env.NEUROCLAW_PARTS_OFF ?? ""): SystemPart[] {
  const skip = new Set(off.split(/[\s,]+/).filter(Boolean));
  const own = phase === "build" ? BUILD_PARTS : START_PARTS;
  const list = own.map(p => changed.get(p.id) ?? p);
  for (const p of changed.values()) if (p[phase] && !list.includes(p)) list.push(p);
  return list.filter(p => p[phase] && (p.required || !skip.has(p.id))).sort((a, b) => a.order - b.order);
}
/** Built in this order by NeuroclawSystem's constructor. */
export const BUILD_PARTS: SystemPart[] = [
  {
    id: "system.pipeline", name: "pipeline", kind: "core", order: 10,
    description: "The neural pipeline, with the one engine everything shares.",
    required: true,
    build(sys) {
      // Section 1.10/§7: NeuroPipeline owns a second, independent ZipIOSystem
      // for its own run() ingest/emit (see restorePersistedState() below) —
      // give it the same opt-in persistence this.zipIO gets, under a distinct
      // subdirectory so the two instances' checkpoint files (input-loop.json/
      // output-loop.json) never collide with each other.
      sys.pipeline = new NeuroPipeline({
        zipPersistDir: sys.zipPersistDir ? join(sys.zipPersistDir, "pipeline") : undefined,
      });
    },
  },
  {
    id: "system.llm", name: "llm", kind: "core", order: 20,
    description: "The brain that writes replies, on the pipeline's engine.",
    required: true,
    build(sys) {
      // "onebrain delete backup llm": built (and thus forced to construct its
      // real HyperDimensionalEngine) BEFORE this.llm, and that same engine is
      // handed straight into NeuroclawLLM below -- see UnifiedBrainConfig's
      // hyperEngine doc comment. Before this, this.llm built its own private
      // engine and this.pipeline built a second, unrelated one: the engine
      // that actually answers a chat reply (processQuery -> runner.generate ->
      // this.llm) was never the one the Zip Loop doorway, continuous learning,
      // and every net skill graft below (all of which reach the mesh only
      // through this.pipeline) were reading and training. ensureBrain(), not
      // the lazy default: the whole point is that this.llm's engine must be
      // real and already built, not a stand-in constructed only on first run().
      const sharedEngine = sys.pipeline.ensureBrain();
      sys.llm = new NeuroclawLLM({}, sharedEngine);
    },
  },
  {
    id: "system.tool-plugins", name: "tool-plugins", kind: "core", order: 30,
    description: "The registry of tool plugins, on the same mesh, with the tool gate in front.",
    required: true,
    build(sys) {
      // ONE brain, not one per subsystem. PluginRegistry defaults to building
      // its own MixtureOfExperts (and therefore its own NeuronMesh), which left
      // every plugin's neurons wired all-to-all among *themselves* but severed
      // from the language brain's neurons -- two disconnected networks in one
      // agent. Handing it a skill mesh backed by UnifiedBrain's own mesh puts plugin
      // neurons in the same all-to-all mesh as everything else, so a plugin
      // firing genuinely propagates into the rest of the network.
      sys.pluginRegistry = new PluginRegistry(new NetSkillMesh(2, sys.llm.mesh));
      // Risky tools (terminal, email, files, camera, ...) ask first instead of just going.
      sys.pluginRegistry.setGate(sharedToolGate());
    },
  },
  {
    id: "system.skill-ledger", name: "skill-ledger", kind: "core", order: 40,
    description: "How well each net skill has predicted, shared by every router.",
    required: true,
    build(sys) {
      // One ledger for all three routers (the language brain's, the pipeline's
      // and the plugin registry's), so a skill switched off for predicting badly
      // is off everywhere, and what was learned survives a restart.
      sys.skillLedger = new SkillAccuracyLedger();
      sys.skillLedger.persistTo(
        process.env.NEUROCLAW_SKILL_ACCURACY_FILE ?? join(process.cwd(), "extension-builder", "net-skill-accuracy.json"),
      );
      sys.llm.skillRouter.setLedger(sys.skillLedger);
      sys.pluginRegistry.getSkillMesh().getRouter().setLedger(sys.skillLedger);
      sys.pipeline.setSkillLedger(sys.skillLedger);
    },
  },
  {
    id: "system.veto", name: "veto", kind: "core", order: 50,
    description: "The alignment veto.",
    required: true,
    build(sys) {
      sys.veto = new AlignmentVeto();
    },
  },
  {
    id: "system.zip-io", name: "zip-io", kind: "core", order: 60,
    description: "The working-context Zip buffers.",
    required: true,
    build(sys) {
      sys.zipIO = new ZipIOSystem(sys.contextCapacityGB, sys.zipPersistDir ?? undefined);
    },
  },
  {
    id: "system.prompt-feed", name: "prompt-feed", kind: "core", order: 70,
    description: "Everything said goes through the mesh's doorway.",
    required: true,
    build(sys) {
      // A doorway is made per feed rather than held: the pipeline builds its
      // engine lazily, and addNeurons() can grow the mesh underneath us, so a
      // doorway cached at construction would point at an engine that no longer
      // exists.
      sys.promptFeed = new PromptMeshFeed(() => sys.zipDoorway());
    },
  },
  {
    id: "system.continuous-learner", name: "continuous-learner", kind: "core", order: 80,
    description: "Predicts what is said next and learns from the gap.",
    required: true,
    build(sys) {
      // Shares promptFeed's own DoorwayLock rather than a fresh one: this and
      // promptFeed are the two callers that drive the SAME engine's doorway,
      // and a lock only each one holds separately would not stop them from
      // running at the same time as each other.
      sys.continuousLearner = new ContinuousLearner(sys.promptFeed.lock());
    },
  },
  {
    id: "system.doorways", name: "doorways", kind: "core", order: 90,
    description: "Doorways into the mesh besides the Zip Loop, with the avatar's voice and face.",
    required: true,
    build(sys) {
      // Every other doorway shares that same lock: they all drive the one engine.
      sys.doorways = new DoorwayRegistry(() => sys.pipeline.getHyperEngine() ?? null, sys.promptFeed.lock());
      // The two the avatar uses (interface/avatar.ts). Sound goes in and comes out as the
      // raw bytes it is; pictures the mesh makes come out as raw pixels. Nothing is transcribed.
      sys.doorways.declare({ name: "voice", kind: "audio", direction: "both", source: "avatar" });
      sys.doorways.declare({ name: "face", kind: "image", direction: "out", source: "avatar" });
    },
  },
  {
    id: "system.ports", name: "ports", kind: "core", order: 100,
    description: "Port skills' lanes.",
    required: true,
    build(sys) {
      // Lanes drive the same engine too, so they share the same lock.
      sys.ports = new PortLanes(() => sys.pipeline.getHyperEngine() ?? null, sys.promptFeed.lock());
    },
  },
  {
    id: "system.context-replay", name: "context-replay", kind: "core", order: 110,
    description: "Short prompts that bring an old conversation back.",
    required: true,
    build(sys) {
      sys.contextReplay = new ReplayStore(
        process.env.NEUROCLAW_CONTEXT_REPLAY_FILE ?? join(process.cwd(), "extension-builder", "context-replay.json"),
      );
    },
  },
  {
    id: "system.shared-mesh", name: "shared-mesh", kind: "core", order: 120,
    description: "Keeps what the mesh learned, and shares it when the owner opted in.",
    required: true,
    build(sys) {
      // The mesh's learning, kept across restarts and (opt-in,
      // NEUROCLAW_SHARED_LEARNING=1) shared with other installs as weight
      // changes -- see shared-mesh-sync.ts. Booted here, before anything grafts
      // neurons in, so every install starts from the same committed base.
      sys.sharedMesh = new SharedMeshSync(() => sys.pipeline.getHyperEngine(), sys.promptFeed.lock(), { root: process.cwd() });
      if (process.env.NEUROCLAW_SHARED_MESH !== "0" && !process.env.VITEST) {
        sys.sharedMesh.boot();
        const interval = Number(process.env.NEUROCLAW_SHARED_LEARNING_INTERVAL_MS) || DEFAULT_SYNC_INTERVAL_MS;
        (setInterval(() => void sys.sharedMesh.tick(), interval) as { unref?: () => void }).unref?.();
      }
    },
  },
  {
    id: "system.empathy", name: "empathy", kind: "core", order: 130,
    description: "Reads the mood of a message.",
    required: true,
    build(sys) {
      sys.empathy = new EmpathyEngine();
    },
  },
  {
    id: "system.runner", name: "runner", kind: "core", order: 140,
    description: "The AI runner.",
    required: true,
    build(sys) {
      sys.runner = new NeuroclawRunner(sys.llm, sys.pipeline, sys.pluginRegistry);
    },
  },
  {
    id: "system.hive", name: "hive", kind: "core", order: 150,
    description: "The hive mind.",
    required: true,
    build(sys) {
      // Hive Mind (Section 13): each agent's mind is the real neural runner, so
      // multi-agent collaboration runs through the same pipeline as a single query.
      sys.hive = new HiveMind({ defaultThink: (prompt) => sys.hiveGenerate(prompt) });
    },
  },
  {
    id: "system.memory", name: "memory", kind: "core", order: 160,
    description: "Long-term memory.",
    required: true,
    build(sys) {
      // Long-term memory (Section 7): a persistent, relevance-retrievable store,
      // complementary to the ZipIO working-context buffer.
      sys.memory = new LongTermMemory();
    },
  },
  {
    id: "system.plan", name: "plan", kind: "core", order: 170,
    description: "The plan tracker.",
    required: true,
    build(sys) {
      // Plan tracker (Section 10): structured objective/step record that keeps
      // autonomous execution aligned and prevents repeating completed steps.
      sys.plan = new PlanTracker();
    },
  },
  {
    id: "system.healer", name: "healer", kind: "core", order: 180,
    description: "The self-healer.",
    required: true,
    build(sys) {
      // Self-healer (Section 24): component registry with testable detect →
      // repair → revert-to-known-good → report recovery.
      sys.healer = new SelfHealer();
    },
  },
  {
    id: "system.compressor", name: "compressor", kind: "core", order: 190,
    description: "The context compressor.",
    required: true,
    build(sys) {
      // Context compressor (Section 7): semantic (not just byte-level) compaction
      // of long conversation context into a salient summary.
      sys.compressor = new ContextCompressor();
    },
  },
  {
    id: "system.router", name: "router", kind: "core", order: 200,
    description: "Decides which ability a message needs.",
    required: true,
    build(sys) {
      // Capability router (Section 6): decides which high-level capability a
      // query activates (recall / summarize / heal / generate).
      sys.router = new IntentRouter();
    },
  },
  {
    id: "system.prompting", name: "prompting", kind: "core", order: 210,
    description: "The prompting skill.",
    required: true,
    build(sys) {
      // Prompting skill (Section 10): understands/improves prompts and records
      // the resulting goal onto the shared PlanTracker (Section 24) -- reuses
      // router/plan/empathy above rather than keeping a parallel private state.
      sys.prompting = new PromptingSkill(sys.router, sys.plan, sys.empathy);
    },
  },
  {
    id: "system.prompt-library", name: "prompt-library", kind: "core", order: 220,
    description: "Saved prompts.",
    required: true,
    build(sys) {
      sys.promptLibrary = new PromptLibrary();
    },
  },
  {
    id: "system.working-memory", name: "working-memory", kind: "core", order: 230,
    description: "Scratch memory for the task at hand.",
    required: true,
    build(sys) {
      // Working memory (Section 3): task-scoped scratch state (inputs, active
      // reasoning, temporary calculations, intermediate results). Goal/
      // constraints/plan are never duplicated here -- always read through to
      // this.plan, the single source of truth Section 24 owns.
      sys.workingMemory = new WorkingMemory(sys.plan);
    },
  },
  {
    id: "system.monitor", name: "monitor", kind: "core", order: 240,
    description: "The self-monitor.",
    required: true,
    build(sys) {
      // AGI / ASI capability layer. These are wired together — the reasoner draws
      // available info from memory, avoids known mistakes, delegates subproblems
      // to the hive, and reads competence from the self-model — so intelligence
      // emerges from their interaction (ASI §12), not from any one in isolation.
      sys.monitor = new SelfMonitor();
    },
  },
  {
    id: "system.mistakes", name: "mistakes", kind: "core", order: 250,
    description: "Remembers mistakes.",
    required: true,
    build(sys) {
      sys.mistakes = new MistakeTracker();
    },
  },
  {
    id: "system.actions", name: "actions", kind: "core", order: 260,
    description: "The action log, with approvals.",
    required: true,
    build(sys) {
      sys.actions = new ActionLog();
    },
  },
  {
    id: "system.knowledge", name: "knowledge", kind: "core", order: 270,
    description: "The knowledge graph.",
    required: true,
    build(sys) {
      sys.knowledge = new KnowledgeGraph();
    },
  },
  {
    id: "system.world-model", name: "world-model", kind: "core", order: 280,
    description: "The world model over the knowledge graph.",
    required: true,
    build(sys) {
      // World model (Section 4): spec-aligned entity/causal/temporal vocabulary
      // over the same KnowledgeGraph -- not a second, duplicate graph.
      sys.worldModel = new WorldModel(sys.knowledge);
    },
  },
  {
    id: "system.math", name: "math", kind: "core", order: 290,
    description: "Exact arithmetic.",
    required: true,
    build(sys) {
      // Math engine (Section 13): deterministic verification of numeric
      // reasoning steps, independent of neural prediction.
      sys.math = new MathEngine();
    },
  },
  {
    id: "system.critic", name: "critic", kind: "core", order: 300,
    description: "Reviews an answer independently.",
    required: true,
    build(sys) {
      // Critic (Section 23): independently reviews a claim rather than trusting
      // the reasoner's own `verified` flag as the only check -- reuses the same
      // KnowledgeGraph/MathEngine/MistakeTracker instances above instead of
      // duplicating their logic.
      sys.critic = new Critic({ knowledge: sys.knowledge, math: sys.math, mistakes: sys.mistakes });
    },
  },
  {
    id: "system.skill-library", name: "skill-library", kind: "core", order: 310,
    description: "Skills written to disk.",
    required: true,
    build(sys) {
      // Skill library: search/load skills SkillMakerExtension has already
      // written to disk (generated/skills + skills-wiki), so a skill one
      // instance built is discoverable and loadable by another instead of
      // being recreated from scratch.
      sys.skillLibrary = new SkillLibrary();
    },
  },
  {
    id: "system.plugin-library", name: "plugin-library", kind: "core", order: 320,
    description: "The shared plugin library.",
    required: true,
    build(sys) {
      sys.pluginLibrary = new PluginLibrary();
    },
  },
  {
    id: "system.transfer", name: "transfer", kind: "core", order: 330,
    description: "Carries what was learned from one subject to another.",
    required: true,
    build(sys) {
      sys.transfer = new KnowledgeTransfer();
    },
  },
  {
    id: "system.self-model", name: "self-model", kind: "core", order: 340,
    description: "What the AI knows about its own competence.",
    required: true,
    build(sys) {
      sys.selfModel = new SelfModel();
    },
  },
  {
    id: "system.improvement", name: "improvement", kind: "core", order: 350,
    description: "Self-improvement.",
    required: true,
    build(sys) {
      sys.improvement = new SelfImprovement();
    },
  },
  {
    id: "system.reasoner", name: "reasoner", kind: "core", order: 360,
    description: "The reasoning engine.",
    required: true,
    build(sys) {
      // The reasoner has no forced stages (see reasoning-engine.ts and train.md):
      // it recalls what memory holds and hands the problem to the hive, with the
      // neural runner as the fallback when no hive agent matches.
      sys.reasoner = new ReasoningEngine({
        recall: (q) => sys.memory.retrieve(q, { topK: 5 }).map(h => h.item.content),
        solveSub: async (sub) => {
          sys.ensureDefaultTeam();
          // §16/§23 default-deny: only enforce a capability requirement for
          // domains that actually have one among the default team's granted
          // capabilities — see domainToCapability().
          const requireCapability = domainToCapability(classifyDomain(sub));
          const routed = await sys.hive.delegate(sub, requireCapability ? { requireCapability } : undefined);
          if (routed) {
            sys.lastDelegations.set(sub, routed.agent.id);
            // ASI §8/§13: publish the result to the shared blackboard so other
            // agents can see what was already produced.
            routed.agent.share(sub, routed.output);
          }
          return routed ? routed.output : sys.runner.generate(sub);
        },
      });
    },
  },
  {
    id: "system.learner", name: "learner", kind: "core", order: 370,
    description: "Decides what to do with new information.",
    required: true,
    build(sys) {
      // Autonomous learning (ASI §3): decides store/update/conflict-preserve/
      // recommend-skill/recommend-extension for new information, on the same
      // knowledge graph the reasoner and solve() read from.
      sys.learner = new AutonomousLearner(sys.knowledge);
    },
  },
  {
    id: "system.referee", name: "referee", kind: "core", order: 380,
    description: "The independent check on what is true.",
    required: true,
    build(sys) {
      // The referee's outside evidence is the owner's SearXNG, and only when the owner turned the referee's web
      // check on: a claim is sent to that search service as a query, so it is off by default. Its other witness is
      // what the AI already holds (half a vote, never enough alone).
      const refereeSources: EvidenceSource[] = [];
      if (process.env.NEUROCLAW_REFEREE_WEB === "1") {
        refereeSources.push(async (claim) => (await searxngSearch(claim, 6))
          .map(h => ({ origin: h.url, text: `${h.title}. ${h.snippet}`, kind: "web" as const })));
      }
      sys.referee = new Referee({ knowledge: sys.knowledge, math: sys.math, mistakes: sys.mistakes, sources: refereeSources });
    },
  },
  {
    id: "system.predictor", name: "predictor", kind: "core", order: 390,
    description: "Predicts an outcome before acting.",
    required: true,
    build(sys) {
      // Prediction & simulation (ASI §10): predict-before-act / compare-after,
      // wired into processQuery below and feeding SelfMonitor as a learning signal.
      sys.predictor = new PredictionEngine();
    },
  },
  {
    id: "system.discovery", name: "discovery", kind: "core", order: 400,
    description: "Makes and tests hypotheses.",
    required: true,
    build(sys) {
      // Scientific & creative discovery (ASI §11): hypothesis generation/testing
      // and creative concept combination over the same knowledge graph.
      sys.discovery = new DiscoveryEngine(sys.knowledge);
    },
  },
  {
    id: "system.curiosity", name: "curiosity", kind: "core", order: 410,
    description: "The drive to find out what it does not know.",
    required: true,
    build(sys) {
      // Curiosity: nothing above learns unless it is handed something. This is
      // the part that goes and looks. It explores through the same learner as
      // every other fact, only ever READS (memory, and the owner's own SearXNG if
      // NEUROCLAW_CURIOSITY_WEB=1), and each topic first passes the veto.
      sys.curiosity = new CuriosityDrive(sys.knowledge, sys.learner, {
        explore: (topic) => sys.curiosityExplore(topic),
        allow: (topic) => {
          const verdict = sys.veto.evaluate({
            id: `curiosity:${Date.now()}`,
            name: `look into ${topic}`,
            capabilities: [process.env.NEUROCLAW_CURIOSITY_WEB === "1" ? "network-read" : "memory-read"],
            reversible: true,
            externalEffect: false,
          });
          // Nobody is there to confirm anything, so "needs confirmation" means no.
          return verdict.allowed && !verdict.requiresConfirmation;
        },
      });
    },
  },
  {
    id: "system.researcher", name: "researcher", kind: "core", order: 420,
    description: "The scientist.",
    required: true,
    build(sys) {
      // The researcher: curiosity says what to find out, this finds it out with a method. It reads only (memory, the
      // knowledge graph, and the owner's SearXNG when a run is allowed the web), learns only what held up on held-out
      // evidence and only when the run may learn, and passes the same veto as curiosity before it starts.
      sys.researcher = new Researcher({
        gather: (query, { web }) => sys.researchGather(query, web),
        knowledge: sys.knowledge,
        math: sys.math,
        learn: (statement, reliability) => sys.learn(statement, { reliability }),
        wonder: (topic, source, strength) => sys.curiosity.wonder(topic, source, strength),
        allow: (question) => {
          const verdict = sys.veto.evaluate({
            id: `research:${Date.now()}`,
            name: `investigate ${question.slice(0, 80)}`,
            capabilities: ["network-read"],
            reversible: true,
            externalEffect: false,
          });
          return verdict.allowed && !verdict.requiresConfirmation;
        },
      });
      if (!process.env.VITEST) sys.restoreResearcher();
    },
  },
  {
    id: "system.research-chain", name: "research-chain", kind: "core", order: 430,
    description: "Looks a question up through the AI's own tools before answering.",
    build(sys) {
      // The research skill (open-model/research-skill.ts, NEUROCLAW_RESEARCH_SKILL=on): when Kimi's research neuron opens
      // on a question, this researcher looks it up (memory, and the owner's SearXNG) before Kimi answers. Nothing learned.
      // It chains the AI's own tools (research-chain.ts): a skill it already has, else learn the task (report + skill),
      // else investigate; the Store and wiki are read before the internet.
      const chainDeps: ChainDeps = {
        skillFor: (m) => sys.taskSkills.match(m),
        learnTask: (task) => sys.taskSkills.learn(task, { web: true }),
        investigate: async (q) => (await sys.investigate(q, { web: true, learn: false, askedBy: "person" }))?.investigation ?? null,
        getInvestigation: (id) => sys.researcher.get(id) ?? null,
        publish: (r) => publishPromptingSkill({
          name: r.skill!.name, category: "perception", title: `How to ${r.task}`.slice(0, 200),
          description: `Learned by researching "${r.task}". ${r.steps.map((st, i) => `${i + 1}) ${st.text}`).join(" ")}`.slice(0, 2000),
          author: "neuroclaw (task research)", when: r.skill!.when, priority: 5, source: "topics", query: "{goal}",
        }),
      };
      sys.llm.setResearchHook?.((question) => researchChain(question, chainDeps));
      // The same chain as the agent harness's "research" tool, for Kimi to call mid-task.
      setResearchRunner((question) => researchChain(question, chainDeps));
    },
  },
  {
    id: "system.background-learning", name: "background-learning", kind: "core", order: 440,
    description: "Rechecks held claims and follows curiosity on a timer.",
    build(sys) {
      if (!process.env.VITEST) {
        // The referee's shelf is kept on disk, so a claim held for checking survives a restart, and it is judged
        // again on a timer: what has since been corroborated is learned, what is now refuted is dropped.
        sys.restoreQuarantine();
        sys.quarantine.onChange = () => sys.saveQuarantine();
        const recheckEvery = Number(process.env.NEUROCLAW_REFEREE_RECHECK_MS ?? 60 * 60_000);
        if (recheckEvery > 0) (setInterval(() => void sys.releaseHeldClaims().catch(() => 0), recheckEvery) as { unref?: () => void }).unref?.();
        sys.restoreCuriosity();
        if (process.env.NEUROCLAW_CURIOSITY !== "0") {
          const every = Number(process.env.NEUROCLAW_CURIOSITY_INTERVAL_MS) || 5 * 60_000;
          (setInterval(() => void sys.curiosityTick(), every) as { unref?: () => void }).unref?.();
        }
      }
    },
  },
  {
    id: "system.architecture", name: "architecture", kind: "core", order: 450,
    description: "The map of the AI's own parts, and how fast each is.",
    required: true,
    build(sys) {
      // Self-improvement framework Phase 1/3 (306-step plan): both classes were
      // fully built and unit-tested (`test/core/system-tests.test.ts`) but never
      // instantiated from `NeuroclawSystem` at all — SELF_IMPROVEMENT_PROGRESS.md
      // itself lists "integrate new components into main pipeline" as the
      // immediate next priority, never done. `registerArchitecture()` below maps
      // the real subsystems this constructor just wired together; `trackCall()`
      // (used by the public entry points) feeds genuine measured latency/CPU/
      // memory/error data back into both, so bottleneck/waste/health reporting
      // reflects real observed behavior instead of static registration alone.
      sys.architecture = new ArchitectureMapper();
      sys.performance = new PerformanceMonitor();
      sys.registerArchitecture();
      // Map Maker: the map is always on. Map once now, then refresh in the
      // background; the refresh does nothing when no call has been measured since
      // the last one, so an idle app spends no CPU (and no battery) on it.
      sys.autoMapTick();
    },
  },
  {
    id: "system.auto-map", name: "auto-map", kind: "core", order: 460,
    description: "Refreshes that map in the background.",
    build(sys) {
      if (!process.env.VITEST && process.env.NEUROCLAW_AUTOMAP !== "0") {
        const every = Number(process.env.NEUROCLAW_AUTOMAP_INTERVAL_MS) || 60_000;
        (setInterval(() => sys.autoMapTick(), every) as { unref?: () => void }).unref?.();
      }
    },
  },
];

/** Run in this order by NeuroclawSystem.initialize(). */
export const START_PARTS: SystemPart[] = [
  {
    id: "system.tool-plugin-catalogue", name: "tool-plugin-catalogue", kind: "core", order: 10,
    description: "Puts every tool plugin into the registry.",
    required: true,
    async start(sys) {
      await sys.pluginRegistry.bootstrap();
      // Register a real implementation for every extension in the catalog.
      // Skill-type experts (coding, image, video, game, universal-language)
      // also get a SkillDefinition so they register as net-skill regions in the mesh.
      for (const [key, def] of Object.entries(pluginExtensions)) {
        const skillDef: SkillDefinition | undefined =
          def.type === "skill-expert"
            ? {
                id: def.id,
                name: def.name,
                description: `${def.name} net skill`,
                expertIndex: sys.pluginRegistry.getSkillCount(),
                specialization: def.capabilities[0] ?? def.id,
                selfAuthored: false,
              }
            : undefined;
        try {
          const instance = createPluginInstance(def.name, def, skillDef, sys.pluginRegistry.getSkillMesh().getMesh());
          sys.pluginRegistry.register(def, instance);
          if (skillDef) sys.pluginRegistry.registerSkill(skillDef, def.id);
        } catch (e) {
          console.warn(`Failed to instantiate extension "${key}":`, e);
        }
      }
    },
  },
  {
    id: "system.tool-neurons", name: "tool-neurons", kind: "core", order: 20,
    description: "One neuron per tool.",
    async start(sys) {
      sys.attachToolNeurons();
    },
  },
  {
    id: "system.call-history-link", name: "call-history-link", kind: "core", order: 30,
    description: "Call history reads the phone plugin's log.",
    async start(sys) {
      // Wire dependencies
      const callHistoryInstance = sys.pluginRegistry.getPluginInstance("call-history") as CallHistoryPlugin | undefined;
      const phoneCallsInstance = sys.pluginRegistry.getPluginInstance("phone-calls") as PhoneCallsPlugin | undefined;
      if (callHistoryInstance && phoneCallsInstance) {
        callHistoryInstance.setSource(phoneCallsInstance);
      }
    },
  },
  {
    id: "system.linux-permissions", name: "linux-permissions", kind: "core", order: 40,
    description: "The Linux permission tools' grants, approvals and adapters.",
    required: true,
    async start(sys) {
      // Give the Linux permission tools their real host: a grant store the user
      // controls in Settings, and native adapters that only run through pkexec
      // (the OS's own authentication prompt -- see models && skills/core/
      // linux-privilege-broker.ts). Without this, every one of those tools fails
      // closed with "host is not configured"; most still do, honestly, because
      // only the systemd-service actions have a real adapter behind them.
      const linuxPermissionTools = sys.pluginRegistry.getPluginInstance("linux-permission-tools") as LinuxPermissionToolsPlugin | undefined;
      if (linuxPermissionTools) {
        // Flatpak-style sandbox (plugins/linux-sandbox.ts), off by default:
        // NEUROCLAW_LINUX_SANDBOX=1 checks every call against the extension's
        // sandbox in linux-sandbox.json and lets the AI read (never widen) it
        // through linux_flatpak_permissions. The person changes it with
        // `node scripts/linux-sandbox.mjs`.
        const sandboxOn = linuxSandboxEnabled();
        const flatpakAdapter = flatpakPermissionsAdapter();
        const sandboxState = sandboxOn ? loadSandboxFile() : null;
        for (const problem of sandboxState?.problems ?? []) console.warn(`[linux-sandbox] ${problem}`);
        // NeuroClaw needs no special rights: say so loudly if it was started as root, SUID, or with capabilities.
        if (sandboxOn && process.platform === "linux") {
          try {
            const own = processCapabilities();
            if (own.realUid !== own.effectiveUid) console.warn(`[linux-sandbox] Running with another user's rights (real uid ${own.realUid}, effective ${own.effectiveUid}). NeuroClaw must never be SUID.`);
            if (own.effective.length) console.warn(`[linux-sandbox] Running with ${own.effective.length} capabilities (${own.effective.slice(0, 4).join(", ")}${own.effective.length > 4 ? ", ..." : ""}). Run it as your own user; it needs none.`);
          } catch { /* no /proc: nothing to say */ }
        }
        linuxPermissionTools.configure({
          isGranted: (_extensionId, permission) => {
            if (!loadBrokerSettings().enabled) return false;
            if (permission === "linux-root-access-request" || permission === "linux-polkit-elevation" || permission === "linux-sudo-admin" || permission === "linux-privileged-helper-manage") return true;
            if (permission === "linux-flatpak-permissions") return sandboxOn;
            // Looking at Linux access control (modes, ACLs, attributes, capabilities, SELinux/AppArmor)
            // is read-only and comes with the same switch; file paths still need the sandbox's filesystem grant.
            if (ACCESS_INSPECTION_PERMISSIONS.includes(permission)) return sandboxOn;
            return false;
          },
          sandbox: sandboxOn ? {
            // Read fresh on each call so a change made with the script applies without a restart.
            permissionsFor: (extensionId) => {
              const flags = loadSandboxFile().extensions[extensionId];
              return flags ? parseSandboxFlags(flags) : null;
            },
            get portals() { return loadSandboxFile().portals; },
            // No portal dialog exists yet: an unanswered portal is refused for
            // this call, and the refusal says how to allow it.
            askPortal: async (appId, portal) => {
              console.warn(`[linux-sandbox] ${appId} asked for portal:${portal}; allow it with: node scripts/linux-sandbox.mjs allow-portal ${appId} ${portal}`);
              return "deny-once";
            },
          } : undefined,
          // pkexec shows its own authentication dialog for every call these
          // adapters make; that dialog IS the approval. Nothing here collects
          // a password or widens access beyond what the adapter itself does.
          requestApproval: async () => true,
          adapters: {
            ...(sandboxOn ? accessInspectionAdapters() : {}),
            "linux-root-access-request": async (args) => rootAccessRequest(String(args.operation ?? ""), String(args.target ?? "")),
            "linux-polkit-elevation": async (args) => manageService(String(args.action ?? "status"), String(args.target ?? "")),
            // "run": one administrator command the person allowed in Settings > Access, after the OS asks
            // them for their password (pkexec, or sudo -A with their askpass). Anything else: a systemd unit.
            "linux-sudo-admin": async (args) => String(args.action ?? "") === "run"
              ? runAdminCommand(String(args.target ?? ""))
              : manageService(String(args.action ?? "status"), String(args.target ?? "")),
            "linux-privileged-helper-manage": async (args) => {
              const action = String(args.action ?? "status");
              if (action !== "status") return { ok: false, error: `"${action}" is not implemented. This app does not install, update, or remove a privileged helper automatically -- add the service you need to the allowlist in Settings > Access instead.` };
              return helperStatus();
            },
            "linux-flatpak-permissions": async (args) => {
              // The AI may look, never widen its own sandbox: changes come from the person.
              const action = String(args.action ?? "reference");
              if (!["reference", "check", "show", "portals"].includes(action)) {
                return { ok: false, error: `"${action}" changes permissions, which only the person can do: node scripts/linux-sandbox.mjs ${action} <id> <flags...>` };
              }
              return flatpakAdapter(args);
            },
          },
        });
      }
    },
  },
  {
    id: "system.activate-tool-plugins", name: "activate-tool-plugins", kind: "core", order: 50,
    description: "Turns every tool plugin on.",
    required: true,
    async start(sys) {
      // Activate all plugins
      console.log("Activating registered extensions & net skills...");
      for (const id of Object.keys(pluginExtensions)) {
        try {
          await sys.pluginRegistry.activate(id);
        } catch (e) {
          console.warn(`Failed to activate plugin "${id}":`, e);
        }
      }
    },
  },
  {
    id: "system.healer-components", name: "healer-components", kind: "core", order: 60,
    description: "What the self-healer watches, and the known-good snapshot.",
    required: true,
    async start(sys) {
      // Self-healing (Section 24): register recoverable components with real
      // health checks. The plugin registry can be re-activated if it goes dark;
      // the hive's trust budget invariant is monitored. Capture a known-good
      // baseline for revert-to-known-good.
      sys.healer.register({
        name: "plugin-registry",
        // ASI §24: PluginRegistry.healthCheck() -- which calls each active
        // plugin's own onHealthCheck() (every plugin has a real one; the
        // BasePlugin default reports whether it's still active, and several
        // plugins override it with a genuinely richer check) -- existed and
        // was unit-tested but had no real call site anywhere. The check
        // registered here used only a coarse proxy (activePlugins.length > 0),
        // so a plugin that stayed "active" while actually unhealthy (its own
        // onHealthCheck() failing) would never be detected or repaired.
        check: async () => {
          if (sys.pluginRegistry.listActivePlugins().length === 0) return false;
          const results = await sys.pluginRegistry.healthCheck();
          return Array.from(results.values()).every(ok => ok);
        },
        repair: async () => {
          for (const id of Object.keys(pluginExtensions)) {
            try { await sys.pluginRegistry.activate(id); } catch { /* skip individual failures */ }
          }
        },
      });
      // ASI §24: this component had only a `check` -- no `repair`/`snapshot`/
      // `restore` -- so `heal()`'s fallback tiers could never run for it:
      // `snapshotAll()` below is a guaranteed no-op without a `snapshot` fn, and
      // `heal()`'s restore branch only fires `if (c.restore && snapshots.has(name))`.
      // A drifted trust budget was therefore guaranteed to be reported
      // "unrecoverable" on first detection, with zero attempt at recovery, even
      // though the fix already existed: `HiveMind.repairTrustInvariant()`
      // rescales every agent back onto the fixed budget, and `HiveAgent.snapshot()`
      // ({id, role, specialization, trust}) was fully implemented with no call
      // sites anywhere. Wiring both closes the gap additively -- no existing
      // behavior changes, `check` is untouched.
      sys.healer.register({
        name: "hive-trust-invariant",
        check: () => sys.hive.list().length === 0 || Math.abs(sys.hive.totalTrustValue() - 100) < 1e-3,
        repair: () => sys.hive.repairTrustInvariant(),
        snapshot: () => sys.hive.list().map(a => a.snapshot()),
        restore: (snap: unknown) => {
          for (const s of snap as Array<{ id: string; trust: number }>) {
            const a = sys.hive.get(s.id);
            if (a) a.trust = s.trust;
          }
        },
      });
      sys.healer.snapshotAll();
    },
  },
  {
    id: "system.restore-context", name: "restore-context", kind: "core", order: 70,
    description: "Brings the working context back when a folder was given for it.",
    required: true,
    async start(sys) {
      // Section 1.10 / §7: reload previously-checkpointed working context, so a
      // caller that opted into durable ZipIO persistence (`config.persistDir`)
      // actually gets it back across restarts, rather than `ZipIOSystem.restore()`
      // existing and being periodically checkpointed *into* by `zipInput()` but
      // never once read back by anything. No-ops safely if no checkpoint exists
      // yet (first run) — `restore()` already catches a missing/unreadable file
      // per loop. Gated on `zipPersistDir` rather than always running: with no
      // explicit path, `ZipIOSystem`'s default is a fresh random temp file per
      // instance, and restoring from that would just be a no-op anyway — this
      // guard makes the intent explicit rather than relying on that side effect.
      if (sys.zipPersistDir) {
        await sys.zipIO.restore();
        // NeuroPipeline's own, separate ZipIOSystem has the identical
        // restore-on-startup gap: `restorePersistedState()` was built and
        // documented ("call once after construction/reset and before the
        // first run()") but nothing ever called it — found by checking every
        // other subsystem for the same asymmetry just fixed above.
        await sys.pipeline.restorePersistedState();
      }
    },
  },
];
