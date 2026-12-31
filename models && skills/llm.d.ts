import { ExtensionBuilder } from "../extension-builder/builder.js";
import { ExtensionManager } from "../extension_system/manager.js";
import { NetSkillRouter } from "./core/net-skill-router.js";
import { NeuronMesh } from "./core/onebrain.js";
import { HyperDimensionalEngine } from "./core/onebrain.js";
import { ValueRangeAllocator } from "./core/value-range.js";
import { UnifiedBrain, type BrainSnapshot } from "./core/unified-brain.js";
import { NeuroclawTrainer } from "./trainer.js";
export interface LLMConfig {
    embeddingDim: number;
    hiddenDim: number;
    numExperts: number;
    meshNodes: number;
    hyperNeurons: number;
    hyperDimensions: number;
    ballStates: number;
    thinkSteps: number;
    valuePoints: number;
    contextLength: number;
    /** Unused -- quantum interference is always on now; see setQuantumEnabled()'s doc comment. */
    quantumEnabled?: boolean;
    /** Directory where self-authored extensions are persisted. */
    selfExtensionsDir?: string;
    /** Repo-bundled self-extensions loaded at build(); null disables. Defaults to `models && skills/`. */
    bundledExtensionsDir?: string | null;
}
export interface GenerateOptions {
    maxTokens: number;
    temperature: number;
    /** Relevant prior conversation turns to ground the response in (Section 7). */
    memoryContext: string[];
    /** What the open model has (its live plugins, core/open-model/self-knowledge.ts), told to it in its system prompt. */
    about: string;
    /** Extra rules for the open model's system prompt (a workbench turn's agent rules and project instructions). */
    system: string;
    /**
     * Prompting skills that apply to this prompt. Each is streamed through the
     * Zip Loop with the prompt, as prompting-skills/<name>/SKILL.txt.
     */
    promptingSkills: Array<{ name: string; title?: string; description?: string }>;
    /**
     * Neurons: how confident to act, 0-100 (core/neurons.ts). Sent through the
     * Zip Loop as neurons/confidence.txt; nothing is sent when unset.
     */
    neurons: number;
    /**
     * Instant: answer as fast as it goes. The open model then runs with the
     * fewest islands a piece (core/open-model/pace.ts).
     */
    instant: boolean;
    /**
     * The person's time limit: when the answer must be done (ms since 1970). The open model shrinks as much as it
     * needs to answer by then and ends the reply at it (core/open-model/pace.ts).
     */
    timeLimitAt: number;
    /**
     * Effort: how hard to try and how long to keep going, 0-100 (core/effort.ts). Sent through the
     * Zip Loop as effort/effort.txt (Port 8); nothing is sent when unset.
     */
    effort: number;
    /**
     * Questions: how often to ask when unsure, 0-100 (core/questions.ts). Sent through the
     * Zip Loop as questions/questions.txt (Port 9); nothing is sent when unset.
     */
    questions: number;
    /**
     * false: never let the open model (core/open-model/open-brain.ts) write
     * this reply; the Zip Loop answers. Default: the open model answers when
     * it is loaded.
     */
    useOpenModel: boolean;
    /**
     * Give up on OneBrain's answer after this many milliseconds. A run cut off
     * reads as silent (ONE_BRAIN_SILENT_REPLY) rather than hanging the caller.
     */
    deadlineMs: number;
    /**
     * Called with each piece of the open model's reply as it is written (the
     * terminal chat shows it live). Not called when the Zip Loop or a plugin
     * answers. The returned string is the reply; the pieces are only a preview.
     */
    onText: (text: string) => void;
    /** A person's message that may be split between several agents (core/split-chat.ts splitWish). Left out: never split. */
    split: import("./core/split-chat.js").SplitWish;
    /** Called when the reply came from several agents, with each one's part. */
    onSplit: (r: import("./core/split-chat.js").SplitResult) => void;
}
/** What generate() says when OneBrain wrote nothing. */
export declare const ONE_BRAIN_SILENT_REPLY = "one brain has nothing trained to say here yet.";
export declare const OUT_OF_TIME_REPLY: string;
/** What one brain turn carries between its loop plugins. Later steps fill in what earlier ones found. */
export interface BrainTurnState {
    prompt: string;
    options: Partial<GenerateOptions>;
    thorns?: import("./core/thorns.js").ThornsOutput;
    embedding?: Float32Array;
    thinkResult?: { hiddenState: ArrayLike<number>; expertContributions: unknown };
    stateVec?: Float32Array;
    rlmDecision?: { action: number; thinkingSteps: unknown };
    perf?: number;
    openReply?: string | null;
    [key: string]: unknown;
}
export declare class NeuroclawLLM {
    private config;
    private builder;
    private trainer;
    private quantizer;
    private brain;
    private rlmTrainer;
    private thornsEngine;
    private projectId;
    private built;
    private trained;
    private context;
    private selfExtensions;
    private selfExtensionsDir;
    private extensionManager;
    private generationCount;
    private autonomousStopRequested;
    /**
     * `hyperEngine`, when passed, is the ONE real HyperDimensionalEngine
     * this instance computes through instead of building a private second
     * one -- see unified-brain.ts's UnifiedBrainConfig.hyperEngine.
     */
    constructor(config?: Partial<LLMConfig>, hyperEngine?: HyperDimensionalEngine | null);
    get valueAllocator(): ValueRangeAllocator;
    get skillRouter(): NetSkillRouter;
    get mesh(): NeuronMesh;
    get hyperEngine(): HyperDimensionalEngine;
    setQuantumEnabled(enabled: boolean): void;
    isQuantumEnabled(): boolean;
    /** Which engine runs the quantum stage: "pqc" (quantum circuits, default) or "waves" (wave interference). */
    getQuantumBackend(): 'pqc' | 'waves';
    /** Throws unless `backend` is "pqc" or "waves". Takes effect on the next think(). */
    setQuantumBackend(backend: 'pqc' | 'waves'): void;
    /** Validated before anything changes; throws on a bad value. Rebuilds the circuits. */
    configurePqc(changes: Record<string, unknown>): Record<string, unknown>;
    quantumStatus(): { backend: 'pqc' | 'waves'; pqc: Record<string, unknown>; circuits: Record<string, unknown> | null; limits: Record<string, string> };
    build(code?: string): Promise<void>;
    buildFromCode(code: string): Promise<void>;
    trainOnText(text: string): Promise<void>;
    /** Teach the prose predictor new text WITHOUT erasing prior lessons (trainOnText rebuilds from scratch and erases). */
    learnText(text: string): Promise<void>;
    /** Characters of accumulated teaching material behind the prose predictor. */
    getLearnedCorpusSize(): number;
    generate(prompt: string, options?: Partial<GenerateOptions>): Promise<string>;
    /** The brain as a series of loop plugins (chain "brain"): list, switch, add or replace its steps. */
    readonly brainPlugins: import("../plugin_manager/loop.js").LoopChain<BrainTurnState>;
    /** Moves the brain's chain into another hub (the runner's), keeping added plugins; `off` switches plugins off by id. */
    useLoopHub(hub: import("../plugin_manager/kinds.js").PluginHub, off?: string[]): void;
    /** Which brain plugins ran for the last generate(), how long each took, and which one answered. */
    lastBrainTrace: import("../plugin_manager/loop.js").LoopTraceEntry[];
    /** The Zip Loop input archive for a prompt (prompt, prompting skills, dials, tool calls since the last run). Drains the tool-call queue. */
    zipFilesFor(prompt: string, options?: Partial<GenerateOptions>): { zipFiles: Record<string, string>; toolFiles: Record<string, string> | null };
    runAutonomous(
        nextPrompt: () => Promise<string | null | undefined>,
        onOutput: (output: string) => void | Promise<void>,
        shouldStop?: () => boolean,
        idleDelayMs?: number,
    ): Promise<void>;
    requestAutonomousStop(): void;
    saveAndStop(): Promise<BrainSnapshot>;
    private createSelfExtension;
    /** The open model's reply, or null when it is not ready or fails. */
    openModelReply(prompt: string, options?: Partial<GenerateOptions>): Promise<string | null>;
    thinkAbout(prompt: string): Promise<import("./core/thorns.js").ThornsOutput>;
    loadModel(model: {
        id?: string;
        name?: string;
        config?: Record<string, unknown>;
        weights?: Record<string, number[]>;
    }): Promise<void>;
    unloadModel(): void;
    getActiveModel(): {
        id: string;
        neurons: number;
        experts: number;
    } | null;
    reloadSelfExtensions(dir?: string): number;
    registerLoadedSelfExtensions(): Promise<void>;
    /** Fold learned edges into OneBrain, persist it, and register a new registry version. */
    foldIntoOneBrain(edges: { from: number; to: number; weight: number }[], sourceIds?: string[]): Promise<unknown>;
    registerOneBrainVersion(serialized: string, sourceIds?: string[]): Promise<void>;
    /** Merge leftover standalone self_ext_N models in selfExtensionsDir into OneBrain; returns how many. */
    migrateSelfExtensionsIntoOneBrain(): Promise<number>;
    /** Graft OneBrain's neurons onto the live mesh (hyperEngine) and write its weights as mesh connections. */
    syncOneBrainToMesh(): { added: number; updated: number; skipped?: string };
    oneBrainMeshIds: Map<string, number>;
    /** Paths of the files the last generate() streamed through the Zip Loop. */
    lastZipLoopFiles: string[];
    /** The Zip Loop's output archive from the last generate(), or null. */
    lastZipLoopOutput: import("./core/zip-halt.js").ZipTree | null;
    /** The commands the mesh may write besides say ("plugin.tool"). */
    meshCommands: () => string[];
    meshWriters: () => Array<[string, number]>;
    kimiPart: import("./core/kimi-part.js").KimiPart | null;
    /** The last chat reply's agent tool run, or null when the tool harness did not answer. */
    lastToolRun: import("../interface/workbench/tool-loop.js").LoopResult | null;
    toolLoop: ((req: { system: string; history: import("./core/open-model/chat-format.js").ChatTurn[]; prompt: string; maxTokens: number; effort?: number | null; questions?: number | null }) => Promise<{ text: string; result: import("../interface/workbench/tool-loop.js").LoopResult } | null>) | null;
    setToolLoop(fn: NeuroclawLLM["toolLoop"]): void;
    /** Several agents on one message (core/split-chat.ts). Null from it: the ordinary reply answers. */
    splitLoop: ((req: { wish: import("./core/split-chat.js").SplitWish; system: string; history: import("./core/open-model/chat-format.js").ChatTurn[]; prompt: string; maxTokens: number; deadlineMs?: number }) => Promise<import("./core/split-chat.js").SplitResult | null>) | null;
    setSplitLoop(fn: NeuroclawLLM["splitLoop"]): void;
    researchHook: ((question: string) => Promise<import("./core/research-chain.js").ChainResult | null>) | null;
    lastResearch: { p: number; opened: boolean; did?: import("./core/research-chain.js").ChainResult["did"]; report?: { id: string; status: string; skill: string | null; published: boolean }; investigation: { id: string; question: string; conclusion: string; sources: string[] } | null } | null;
    setResearchHook(fn: NeuroclawLLM["researchHook"]): void;
    /** What the open model did for the last generate(), or null when the Zip Loop answered. */
    lastOpenModelRun: (import("./core/open-model/open-brain.js").ChatResult & { model: string | null }) | null;
    recallFromSelfExtensions(prompt: string, topK?: number): {
        outputs: { token: number; char: string; score: number }[];
        extensions: { id: string; activation: number }[];
    };
    quantize(): Promise<string | null>;
    save(): string | null;
    searchNeurons(query: string): import("../extension-builder/builder.js").NeuronData[];
    netSearch(query: string): {
        results: string[];
        confidence: number;
    }[];
    netSearchGenerate(query: string, topK?: number): {
        neuron: any;
        matches: { id: string; name: string; score: number }[];
    } | null;
    typeOutput(neuronId: string, inputValue: number): string;
    getStats(): {
        built: boolean;
        trained: boolean;
        trainingLoss: number;
        samplesProcessed: number;
        neuronCount: number;
        connectionCount: number;
        layerCount: number;
        expertCount: number;
        skillUsage: import("./core/net-skill-router.js").NetSkillUsage[];
        valueDistribution: {
            totalPoints: number;
            neuronCount: number;
        };
        hyperPatternsSeen: number;
        rlmBufferSize: number;
        rlmExplorationRate: number;
        selfExtensionCount: number;
        generationCount: number;
        contextLength: number;
    };
    getHyperHistory(): {
        hash: string;
        count: number;
        lastSeen: number;
        step: number;
    }[];
    traceNeuron(neuronId: number, dim: number, topK?: number): any;
    demoteFailingNeurons(failureId: string): void;
    getBuilder(): ExtensionBuilder;
    getExtensionManager(): ExtensionManager;
    getTrainer(): NeuroclawTrainer;
    getSkillRouter(): NetSkillRouter;
    isBuilt(): boolean;
}
