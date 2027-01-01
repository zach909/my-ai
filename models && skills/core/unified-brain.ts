/**
 * UnifiedBrain -- the single module that *is* the model.
 *
 * Composes exactly the neural substrate the spec describes as one thing:
 *   - Value system (ValueRangeAllocator): zero-sum elastic plasticity budget.
 *   - Net-skill routing (NetSkillRouter): which skill regions run, chosen by
 *     what each region means -- no separate gating network.
 *   - Nonlinear mesh (NeuronMesh): neurons linked through hubs (NEUROCLAW_MESH_HUBS=off:
 *     every neuron connected to every other), moving away from linear computing.
 *   - Hyperdimensional thinking (HyperDimensionalEngine): multi-ball-state
 *     memory and novelty detection.
 *   - Quantum net (QuantumNeuralNet): simulated quantum interference --
 *     connections between neurons are the "entanglement", input magnitude is
 *     wave height, and interference/consensus can shift the collapsed value.
 *     Always on -- "add quantum interference always on" -- every think()
 *     runs this stage; there is no off switch any more (see
 *     setQuantumEnabled()'s own doc comment).
 *   - Quantum backend (quantum-pqc.ts): the stage above can run on either
 *     the wave-interference net ("waves") or parameterised quantum circuits
 *     ("pqc", the default). setQuantumBackend() switches between them; the
 *     stage itself stays on either way.
 *   - Zip I/O (ZipIOSystem/InfiniteZipLoop): binary in, binary out, as a loop
 *     that wraps back to the start once its window fills.
 *   - An autonomous run loop that keeps going instead of stopping after one
 *     exchange, plus a self-triggerable save-and-stop.
 *
 * Deliberately excluded: extension-builder and model quantization. Those are
 * a separate concern (see extension-builder/builder.js and
 * models && skills/core/quantizer.ts) -- this file only imports the six
 * subsystems above.
 */

import { ValueRangeAllocator, type ValueRangeConfig } from './value-range.js';
import { NetSkillRouter } from './net-skill-router.js';
import { NeuronMesh, meshWiringFromEnv, pulsedFromEnv, connectionFormulaFromEnv, type MeshConfig, type MeshTopology } from './onebrain.js';
import { HyperDimensionalEngine, type HyperConfig, type HyperNeuron } from './onebrain.js';
import { QuantumNeuralNet, type QuantumState } from './onebrain.js';
import { ZipIOSystem } from './zip-io.js';
import { wordsOf } from './mesh-code.js';
import { QuantumLayer, resolvePqcConfig, pqcLimits, DEFAULT_PQC_CONFIG, type PqcConfig } from './quantum-pqc.js';
import { pluginExtensions } from '../../plugins/index.js';
import { PROGRAMMING_SKILLS } from '../programming-skills.js';

export type QuantumBackend = 'pqc' | 'waves';

export interface UnifiedBrainConfig {
  embeddingDim: number;
  hiddenDim: number;
  /** Unused for expert count: registerExperts() registers one real, named expert per plugin/skill category instead (see moe.ts/pipeline.ts). Kept only for config-object backward compatibility. */
  numExperts: number;
  meshNodes: number;
  hyperDimensions: number;
  /** Defaults to meshNodes/2 if omitted. */
  hyperNeurons?: number;
  ballStates?: number;
  valuePoints: number;
  /**
   * Unused -- kept only so existing callers that still pass this field
   * don't break. Quantum interference is always on now (see
   * UnifiedBrain.think()); there is nothing left to configure here.
   */
  quantumEnabled?: boolean;
  /**
   * Which engine runs the quantum stage: "pqc" (parameterised quantum
   * circuits, quantum-pqc.ts; the default) or "waves" (the wave-interference
   * QuantumNeuralNet in onebrain.ts). The NEUROCLAW_QUANTUM_BACKEND env var
   * ("waves" or "pqc") overrides the default at start-up.
   */
  quantumBackend?: QuantumBackend;
  /** Flag: allow the older wave-interference backend. Off by default; the quantum circuit is the default engine. */
  quantumWaves?: boolean;
  /** Settings for the "pqc" backend (qubits per block, depth, shots, noise ...). */
  pqc?: Partial<PqcConfig>;
  /** Where InfiniteZipLoop spills its ring buffer / checkpoints to disk. */
  persistDir?: string;
  /**
   * "onebrain delete backup llm" -- share ONE HyperDimensionalEngine instead
   * of this class quietly building a second, private one. Before this,
   * NeuroclawLLM (which answers every real chat reply) and NeuroPipeline
   * (which backs the Zip Loop doorway, continuous learning, and every net
   * skill graft) each ran their OWN separate hyperdimensional engine --
   * genuinely two brains, only one of which the user ever actually talked
   * to, while everything else (net skills installed mid-conversation,
   * continuous-learning predictions, the raw Zip Loop) silently trained and
   * read a different one. Passing the live engine in here (see
   * NeuroclawSystem's constructor) makes both halves of the same running
   * agent share one real, stateful, continuously-learning substrate.
   * Omitted, this class falls back to building its own (unit tests /
   * standalone NeuroclawLLM usage elsewhere still work unchanged).
   */
  hyperEngine?: HyperDimensionalEngine;
}

const DEFAULT_CONFIG: UnifiedBrainConfig = {
  embeddingDim: 64,
  hiddenDim: 128,
  numExperts: 4,
  meshNodes: 32,
  hyperDimensions: 64,
  valuePoints: 10000,
  quantumEnabled: true, // vestigial -- see the field's own doc comment
  quantumBackend: 'pqc',
};

export interface ThinkResult {
  /** The raw numeric hidden state after mesh -> hyperdimensional (-> quantum, if enabled). */
  hiddenState: Float32Array;
  meshOutput: Map<number, number>;
  noveltyScore: number;
  quantumActive: boolean;
  quantumConsensus: number;
  /** How strongly each selected skill region matched this tick (sums to 1), keyed by region id. */
  expertContributions: Map<string, number>;
  /** Skill region ids net-skill routing selected this tick, best first. */
  activeExperts: string[];
}

export interface BrainSnapshot {
  savedAt: number;
  mesh: MeshTopology;
  hyperNeurons: HyperNeuron[];
  quantum: Array<{ id: string; state: QuantumState }>;
  valeDistribution: { totalPoints: number; neuronAllocations: { id: string; valuePoints: number; learningRate: number }[] };
}

export class UnifiedBrain {
  private config: UnifiedBrainConfig;
  private vale: ValueRangeAllocator;
  private skills: NetSkillRouter;
  private mesh: NeuronMesh;
  private hyper: HyperDimensionalEngine;
  private quantum: QuantumNeuralNet;
  private quantumBackend: QuantumBackend;
  private pqcSettings: PqcConfig;
  /** Built on first use so a brain that runs on "waves" pays nothing for it. */
  private pqc: QuantumLayer | null = null;
  private zipIO: ZipIOSystem;
  private stopRequested = false;
  private running = false;

  // Registration order -> plugin/skill id, for introspection. Mirrors the
  // registration in pipeline.ts's ensureSubsystems().
  private expertPluginMap: Map<number, string> = new Map();

  constructor(config: Partial<UnifiedBrainConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };

    const valeConfig: ValueRangeConfig = {
      enabled: true,
      totalPoints: this.config.valuePoints,
      minLearningRate: 0.0001,
      maxLearningRate: 0.01,
      redistributionInterval: 100,
      decayFactor: 0.01,
    };
    this.vale = new ValueRangeAllocator(valeConfig);

    // Net-skill routing: plugins and skill categories are regions chosen by
    // meaning (net-skill-router.ts), not experts picked by a random gate.
    this.skills = new NetSkillRouter(2, this.config.embeddingDim);
    this.registerExperts();

    this.mesh = new NeuronMesh({
      nodeCount: this.config.meshNodes,
      connectionDensity: 1.0, // only used with NEUROCLAW_MESH_HUBS=off: every neuron connected to every other neuron
      wiring: meshWiringFromEnv(),
      pulsed: pulsedFromEnv(),
      connectionFormula: connectionFormulaFromEnv(),
      activationFn: 'swish',
    } as Partial<MeshConfig>);

    // Shared, not owned: when the caller hands in the live NeuroPipeline's
    // own engine (see hyperEngine's doc comment above), this class never
    // constructs a second one -- see this.think()'s own note about reading
    // dimensions from the engine itself rather than this.config, so an
    // injected engine of a different size is never silently mismatched.
    this.hyper = config.hyperEngine ?? new HyperDimensionalEngine({
      neuronCount: this.config.hyperNeurons ?? Math.max(8, Math.floor(this.config.meshNodes / 2)),
      dimensions: this.config.hyperDimensions,
      ballStates: this.config.ballStates ?? 4,
      // The same full equation pipeline.ts runs -- see the comment there for
      // why these are set explicitly rather than left at the engine's inert
      // defaults. Both real construction sites, or the structure is still only
      // half reachable.
      hyperGain: 1,
      hyperAdd: 1,
      hyperWaveGain: 1,
      hyperWaveAdd: 1,
      waveGain: 0.1,
      connectionBias: true,
    } as Partial<HyperConfig>);

    this.quantum = new QuantumNeuralNet();
    const envBackend = process.env.NEUROCLAW_QUANTUM_BACKEND?.trim().toLowerCase();
    const asked = envBackend === 'waves' || envBackend === 'pqc'
      ? envBackend
      : (this.config.quantumBackend ?? 'pqc');
    // The wave net is behind a flag (NEUROCLAW_QUANTUM_WAVES=1 or
    // config.quantumWaves). Without it the quantum circuit is the only engine.
    this.quantumBackend = asked === 'waves' && !this.wavesAllowed() ? 'pqc' : asked;
    this.pqcSettings = resolvePqcConfig(this.config.pqc ?? {});

    this.zipIO = new ZipIOSystem(50000, this.config.persistDir);
  }

  /**
   * One routable region per plugin (Section 26) and one per distinct
   * programming-skill category (Section 2.2) -- the same set pipeline.ts
   * routes between. Skills are grouped by expertType: 500+ individual skill
   * entries are lookup records, not independent regions.
   */
  private registerExperts(): void {
    this.expertPluginMap.clear();
    const add = (id: string, name: string, meaning: string) => {
      this.expertPluginMap.set(this.expertPluginMap.size, id);
      this.skills.register({ id, name, meaning });
    };
    for (const def of Object.values(pluginExtensions)) {
      add(def.id, def.name, `${def.capabilities.join(' ')} ${def.type}`);
    }
    const skillExpertTypes = new Set(PROGRAMMING_SKILLS.map(s => s.expertType));
    for (const expertType of skillExpertTypes) {
      add(`skill_${expertType}`, `${expertType} skills`, expertType);
    }
  }

  /** Registration order -> plugin/skill id, for callers that want to list the routable regions. */
  getExpertPluginMap(): Map<number, string> {
    return new Map(this.expertPluginMap);
  }

  /**
   * "add quantum interference always on" -- quantum interference now runs on
   * every think(), unconditionally. This is kept, as a no-op, only so
   * existing callers (the Settings page's toggle, /api/settings/brain,
   * llm.js) don't break; it no longer turns anything off.
   */
  setQuantumEnabled(_enabled: boolean): void {
    // Deliberately does nothing -- see this method's own doc comment.
  }

  isQuantumEnabled(): boolean {
    return true;
  }

  /** True when the wave-interference net may be selected (the flag). */
  wavesAllowed(): boolean {
    return process.env.NEUROCLAW_QUANTUM_WAVES === '1' || this.config.quantumWaves === true;
  }

  /** Which engine runs the quantum stage right now. */
  getQuantumBackend(): QuantumBackend { return this.quantumBackend; }

  /**
   * Switch the quantum stage between "pqc" and "waves". Takes effect on the
   * next think(); the stage itself is always on. Throws on anything else.
   */
  setQuantumBackend(backend: QuantumBackend): void {
    if (backend !== 'pqc' && backend !== 'waves') {
      throw new Error(`quantum backend must be "pqc" or "waves", got ${String(backend)}`);
    }
    if (backend === 'waves' && !this.wavesAllowed()) {
      throw new Error('the "waves" quantum backend is behind a flag: set NEUROCLAW_QUANTUM_WAVES=1 (or config.quantumWaves)');
    }
    this.quantumBackend = backend;
  }

  /**
   * Change the "pqc" settings. Validated before anything changes; the circuits
   * are rebuilt (fresh parameters) on the next think().
   */
  configurePqc(changes: Partial<PqcConfig>): PqcConfig {
    this.pqcSettings = resolvePqcConfig(changes, this.pqcSettings);
    this.pqc = null;
    return { ...this.pqcSettings };
  }

  /** Backend, settings, circuit counts and the physical limits, for the settings API. */
  quantumStatus(): { backend: QuantumBackend; pqc: PqcConfig; circuits: ReturnType<QuantumLayer['status']> | null; limits: Record<string, string> } {
    return {
      backend: this.quantumBackend,
      pqc: { ...this.pqcSettings },
      circuits: this.pqc ? this.pqc.status() : null,
      limits: pqcLimits(),
    };
  }

  getVale(): ValueRangeAllocator { return this.vale; }
  getSkillRouter(): NetSkillRouter { return this.skills; }
  getMesh(): NeuronMesh { return this.mesh; }
  getHyper(): HyperDimensionalEngine { return this.hyper; }
  getQuantum(): QuantumNeuralNet { return this.quantum; }
  getZipIO(): ZipIOSystem { return this.zipIO; }

  /**
   * One real forward pass, binary in / binary out via the zip loop:
   * net-skill routing -> nonlinear all-connected mesh -> hyperdimensional
   * processing -> (optional) quantum interference. Returns the resulting
   * hidden state and signals; callers (NeuroclawLLM) decode that hidden
   * state into tokens rather than this file owning any text/token concerns.
   */
  async think(inputBytes: Buffer, embedding: Float32Array): Promise<ThinkResult> {
    await this.zipIO.ingest(inputBytes.toString('base64'));

    // Which skill regions this input is about: by the text when the bytes
    // are text, otherwise by the embedding.
    // The bytes are command code (hear(`..`), mesh-code.ts); the skills are chosen by the words in it.
    const text = wordsOf(inputBytes.toString('utf-8'));
    const selection = this.skills.select(text.trim() ? text : embedding);
    const activeExperts = selection.ids;
    // Each selected region's share of the match, so applyValueFeedback's
    // zero-sum updates reward the named capability that actually fit.
    const expertContributions = new Map<string, number>();
    const total = Array.from(selection.scores.values()).reduce((a, b) => a + Math.max(0, b), 0);
    for (const [id, score] of selection.scores) {
      expertContributions.set(id, total > 0 ? Math.max(0, score) / total : 0);
    }

    const meshInputs = new Map<string, number>();
    for (let i = 0; i < Math.min(embedding.length, this.config.meshNodes); i++) {
      meshInputs.set(`neuron_${i}`, embedding[i] ?? 0);
    }
    const valeFractionsById = this.vale.getValeFractions();
    const valeFractions = new Map<number, number>();
    for (const [id, frac] of valeFractionsById) {
      const numeric = Number(id.replace('neuron_', ''));
      if (!Number.isNaN(numeric)) valeFractions.set(numeric, frac);
    }
    const meshResult = this.mesh.propagate(meshInputs, valeFractions);

    // this.hyper.getDimensions(), not this.config.hyperDimensions: when the
    // engine was injected (see hyperEngine's doc comment above) it may have
    // been built with a different size than this instance's own config --
    // sizing off the config in that case would silently feed process() a
    // vector of the wrong length for the actual shared engine.
    const hyperDims = this.hyper.getDimensions();
    const meshArray: number[] = [];
    for (const [, v] of meshResult.finalStates) {
      if (meshArray.length < hyperDims) meshArray.push(v);
    }
    while (meshArray.length < hyperDims) meshArray.push(0);
    const hyperOutput = activeExperts.length > 0
      ? this.hyper.process(meshArray, undefined, undefined, undefined, { activeGroups: new Set(activeExperts) })
      : this.hyper.process(meshArray);

    // "add quantum interference always on" -- this stage always runs now,
    // unconditionally (there used to be an `if (this.config.quantumEnabled)`
    // gate here; see UnifiedBrainConfig.quantumEnabled's own doc comment for
    // why that field is now vestigial).
    let quantumActive = false;
    let quantumConsensus = 0;
    let hiddenSource = meshArray;
    if (this.quantumBackend === 'pqc') {
      // Parameterised quantum circuits: the first 16 mesh values are encoded
      // as rotation angles, evolved, entangled and measured; each qubit's
      // P(1) becomes one hidden value. Consensus is how decisively the qubits
      // measured (mean |2p - 1|: 0 = every qubit a coin flip, 1 = all certain).
      const width = Math.min(meshArray.length, 16);
      if (width > 0) {
        if (!this.pqc || this.pqc.width !== width) this.pqc = new QuantumLayer(width, this.pqcSettings);
        const out = this.pqc.forward(meshArray.slice(0, width));
        let decisive = 0;
        for (const p of out) decisive += Math.abs(2 * p - 1);
        quantumConsensus = decisive / out.length;
        hiddenSource = out;
        quantumActive = true;
      }
    } else {
      const quantumNeurons: string[] = [];
      for (let i = 0; i < Math.min(meshArray.length, 16); i++) {
        const neuronId = `q_${i}`;
        this.quantum.addNeuron(neuronId, meshArray[i]);
        this.quantum.createSuperposition(neuronId, [meshArray[i], hyperOutput.outputVector[i] ?? 0]);
        quantumNeurons.push(neuronId);
      }
      if (quantumNeurons.length > 0) {
        quantumConsensus = this.quantum.phaseConsensus(quantumNeurons);
        let target = quantumNeurons[0];
        let bestHeight = -Infinity;
        for (const id of quantumNeurons) {
          const state = this.quantum.getState(id);
          if (state && state.height > bestHeight) { bestHeight = state.height; target = id; }
        }
        this.quantum.groverAmplify(quantumNeurons, target);
        hiddenSource = quantumNeurons.map(id => this.quantum.collapse(id));
        quantumActive = true;
      }
    }

    const hiddenState = new Float32Array(hiddenSource.length);
    for (let i = 0; i < hiddenSource.length; i++) hiddenState[i] = hiddenSource[i];

    const outputBytes = Buffer.from(hiddenState.buffer.slice(0, hiddenState.byteLength));
    await this.zipIO.emit(outputBytes.toString('base64'));

    return {
      hiddenState,
      meshOutput: meshResult.finalStates,
      noveltyScore: hyperOutput.noveltyScore ?? 0,
      quantumActive,
      quantumConsensus,
      expertContributions,
      activeExperts,
    };
  }

  /** Zero-sum value feedback: reward the experts/neurons that contributed, then decay. */
  applyValueFeedback(performance: number, expertContributions: Map<string, number>): void {
    for (const [expertId, weight] of expertContributions) {
      this.vale.updateNeuronValue(expertId, performance * weight);
    }
    this.vale.applyDecay();
  }

  /**
   * Runs continuously -- pulls the next input, thinks, emits the output --
   * until stopped. Never returns on its own just because one exchange
   * finished; that's the "not autonomous" gap this closes. Stops only when
   * `shouldStop()` (an external caller) or the network's own
   * requestStop()/saveAndStop() call flips the internal flag.
   */
  async runAutonomous(
    nextInput: () => Promise<{ bytes: Buffer; embedding: Float32Array } | null>,
    onOutput: (result: ThinkResult) => void | Promise<void>,
    shouldStop: () => boolean = () => false,
    idleDelayMs = 25,
  ): Promise<void> {
    this.stopRequested = false;
    this.running = true;
    try {
      while (!this.stopRequested && !shouldStop()) {
        const input = await nextInput();
        if (input === null) {
          await new Promise((resolve) => setTimeout(resolve, idleDelayMs));
          continue; // no input yet -- keep looping, do not stop
        }
        const result = await this.think(input.bytes, input.embedding);
        await onOutput(result);
      }
    } finally {
      this.running = false;
    }
  }

  isRunning(): boolean {
    return this.running;
  }

  /** Callable by anything the network itself can invoke (a tool, a plugin) to end the autonomous loop. */
  requestStop(): void {
    this.stopRequested = true;
  }

  /**
   * The network's own way of persisting itself and turning off: snapshot the
   * current input/activation state of every neuron, then stop the
   * autonomous loop. Distinct from extension-builder saves -- this is the
   * live brain's own state, not a packaged extension.
   */
  async saveAndStop(persist?: (snapshot: BrainSnapshot) => Promise<void>): Promise<BrainSnapshot> {
    const snapshot = this.save();
    if (persist) await persist(snapshot);
    this.requestStop();
    return snapshot;
  }

  /** Serializes the input state of every neuron (mesh, hyperdimensional, quantum) plus the value distribution. */
  save(): BrainSnapshot {
    const dist = this.vale.getDistribution();
    return {
      savedAt: Date.now(),
      mesh: this.mesh.getTopology(),
      hyperNeurons: this.hyper.getNeuronStates(),
      // Always on now (see UnifiedBrainConfig.quantumEnabled's doc comment),
      // so this is no longer conditional.
      quantum: this.mesh.getTopology().nodes
        .map((_, i) => `q_${i}`)
        .map((id) => ({ id, state: this.quantum.getState(id) }))
        .filter((q): q is { id: string; state: QuantumState } => q.state !== null),
      valeDistribution: {
        totalPoints: dist.totalPoints,
        neuronAllocations: dist.neuronAllocations.map((a) => ({ id: a.id, valuePoints: a.valuePoints, learningRate: a.learningRate })),
      },
    };
  }

  reset(): void {
    this.stopRequested = false;
  }
}
