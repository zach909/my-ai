import { ElasticCoreBlock } from './core/elastic-core.js';
import { ElasticSeqGrad, AdamDirection } from './core/elastic-grad.js';
import { altOn, altParam } from './core/alt-components.js';
import { sparsemax } from './core/alt/sparsemax.js';
import { FeedbackMatrix } from './core/alt/feedback-alignment.js';
import { LionDirection } from './core/alt/lion.js';

export interface TrainingConfig {
  contextWindow: number;
  learningRate: number;
  epochs: number;
  ngramOrder: number;
  hiddenDim: number;
  useElasticCore: boolean;
  elasticNeurons: number;
  elasticStateDim: number;
  /**
   * Opt-in (default false): train the elastic path with exact gradients (back-propagation through the settle ticks, the
   * carried state and the embeddings) instead of the hand-set update. Off = the shipped behaviour, unchanged.
   */
  exactGradients: boolean;
  /** Adam step size for exactGradients. */
  exactLearningRate: number;
  /** Characters per back-propagation window for exactGradients (the mesh state starts at zero at each window). */
  elasticWindow: number;
  /**
   * What predict() uses. 'ngram' (default, the shipped behaviour): the n-gram tables only. 'elastic': the trained
   * elastic head only. 'blend': (1 - elasticBlend) * n-gram + elasticBlend * elastic head.
   */
  predictMode: 'ngram' | 'elastic' | 'blend';
  elasticBlend: number;
}

export interface NGramTable {
  counts: Map<string, Map<number, number>>;
  totals: Map<string, number>;
}

export interface TrainedWeights {
  embeddings: Map<number, Float32Array>;
  hiddenWeights: Float32Array[];
  outputWeights: Float32Array[];
  biases: Float32Array;
  ngramTables: NGramTable[];
  unigramFrequencies: Float32Array;
  trained: boolean;
  trainingLoss: number;
  samplesProcessed: number;
}

const DEFAULT_TRAINING_CONFIG: TrainingConfig = {
  contextWindow: 8,
  learningRate: 0.08,
  epochs: 3,
  ngramOrder: 8,
  hiddenDim: 48,
  useElasticCore: false,
  elasticNeurons: 16,
  elasticStateDim: 16,
  exactGradients: false,
  exactLearningRate: 0.01,
  elasticWindow: 16,
  predictMode: 'ngram',
  elasticBlend: 0.5,
};

/**
 * Numerically stable softmax. Subtracts the largest finite logit, treats a
 * non-finite logit as -100 (effectively zero probability), and falls back to
 * a uniform distribution when nothing usable is left. Always returns a valid
 * probability vector. Writes into `out` when given, so hot loops can reuse a buffer.
 */
export function stableSoftmax(
  logits: ArrayLike<number>,
  out: Float32Array = new Float32Array(logits.length),
): Float32Array {
  const n = logits.length;
  let max = -Infinity;
  for (let i = 0; i < n; i++) {
    const l = logits[i]!;
    if (Number.isFinite(l) && l > max) max = l;
  }
  if (!Number.isFinite(max)) {
    // No usable logit at all: exact uniform, not a normalised pile of float32 denormals.
    out.fill(n > 0 ? 1 / n : 0);
    return out;
  }
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const l = logits[i]!;
    const e = Math.exp((Number.isFinite(l) ? l : -100) - max);
    out[i] = e;
    sum += e;
  }
  if (!(sum > 0) || !Number.isFinite(sum)) {
    out.fill(n > 0 ? 1 / n : 0);
  } else {
    for (let i = 0; i < n; i++) out[i] = out[i]! / sum;
  }
  return out;
}

/** Cross-entropy of one target class, floored so a zero probability never gives Infinity. */
export function crossEntropyLoss(probs: ArrayLike<number>, targetId: number): number {
  const p = probs[targetId]!;
  return -Math.log(Number.isFinite(p) ? Math.max(p, 1e-10) : 1e-10);
}

/** Scale factor (<= 1) that brings a gradient's L2 norm down to `maxNorm`. */
export function gradClipScale(grad: ArrayLike<number>, maxNorm = 10): number {
  let sq = 0;
  for (let i = 0; i < grad.length; i++) sq += grad[i]! * grad[i]!;
  const norm = Math.sqrt(sq);
  return norm > maxNorm ? maxNorm / norm : 1;
}

const TRAINING_CORPUS = "the quick brown fox jumps over the lazy dog the cat sat on the mat hello world this is a test of the emergency broadcast system the rain in spain falls mainly on the plain it was the best of times it was the worst of times to be or not to be that is the question all that glitters is not gold a journey of a thousand miles begins with a single step knowledge is power time is money the early bird catches the worm practice makes perfect actions speak louder than words the pen is mightier than the sword when in rome do as the romans do necessity is the mother of invention a picture is worth a thousand words where there is smoke there is fire if you want something done right do it yourself the squeaky wheel gets the grease birds of a feather flock together dont count your chickens before they hatch every cloud has a silver lining two heads are better than one the grass is always greener on the other side";

/** How many inner-loop iterations run before yielding to the event loop once. */
const YIELD_EVERY_CHARS = 2000;

/** Cap on learnText()'s accumulated corpus. Each training pass is O(corpus length), so an uncapped corpus makes every successive lesson slower than the last; oldest text is dropped first. */
const MAX_ACCUMULATED_CORPUS_CHARS = 200_000;
/** Cooperative yield: hands control back to Node so other pending work (an HTTP request, a CLI prompt) can run before the next batch of training iterations. */
function yieldToEventLoop(): Promise<void> {
  return new Promise(resolve => setImmediate(resolve));
}

export class NeuroclawTrainer {
  private config: TrainingConfig;
  private weights: TrainedWeights;
  private vocabSize: number;
  private charToId: Map<string, number>;
  private idToChar: Map<number, string>;
  private elasticCore: ElasticCoreBlock | null = null;
  private elasticGrad: ElasticSeqGrad | null = null;
  /**
   * Everything this trainer has ever been taught, concatenated.
   *
   * train() rebuilds every table from scratch (buildNGramTables() opens with
   * `this.weights.ngramTables = []`), so calling it twice does not teach the
   * model two things -- the second call ERASES the first. That makes
   * incremental teaching impossible by construction: the model can only ever
   * know the most recent text it was trained on. Retaining the corpus here
   * lets learnText() below retrain over everything accumulated so far, so
   * teaching genuinely adds capability instead of overwriting it.
   */
  private corpus = "";
  /**
   * Serializes train() calls. Now that training yields to the event loop
   * mid-run (see YIELD_EVERY_CHARS), a second call arriving while one is
   * still in flight could otherwise interleave with it on the same
   * `this.weights` object -- e.g. one call's buildNGramTables() resetting
   * `ngramTables` while another call's loop is still populating the array
   * it captured before the reset -- corrupting the shared model state.
   */
  private trainingLock: Promise<void> = Promise.resolve();

  constructor(vocabSize: number, charToId: Map<string, number>, idToChar: Map<number, string>, config: Partial<TrainingConfig> = {}) {
    this.config = { ...DEFAULT_TRAINING_CONFIG, ...config };
    this.vocabSize = vocabSize;
    this.charToId = charToId;
    this.idToChar = idToChar;

    const uniform = 1.0 / (vocabSize - 4);
    this.weights = {
      embeddings: new Map(),
      hiddenWeights: [],
      outputWeights: [],
      biases: new Float32Array(vocabSize),
      ngramTables: [],
      unigramFrequencies: new Float32Array(vocabSize).fill(uniform),
      trained: false,
      trainingLoss: Infinity,
      samplesProcessed: 0,
    };
  }

  /**
   * Train on `text` (or the small built-in bootstrap corpus if omitted).
   * `text` is caller-supplied and unbounded in length (POST /api/train, CLI
   * `train <text>`) -- the n-gram/embedding/hidden-layer stages below are
   * O(epochs * text.length * ...) with no cap, so this yields to the event
   * loop periodically (YIELD_EVERY_CHARS) rather than monopolizing the
   * single Node thread for the whole call, which previously froze every
   * other request on the process for as long as training ran (confirmed
   * live: a 100KB POST body froze /api/status for 15+ seconds; the 1MB
   * request-body limit alone would allow ~2 minutes of total freeze).
   */
  /**
   * Teach the model something new WITHOUT discarding what it already knows.
   *
   * train() alone cannot do this -- it rebuilds all tables from the single
   * string it is handed, so each call erases the last. This appends to the
   * retained corpus and retrains over the accumulation, which is what makes
   * "tell it a fact, then ask about that fact" actually work.
   *
   * The accumulated corpus is capped (oldest text dropped first) because
   * every training pass is O(corpus length) -- an uncapped corpus would make
   * each successive lesson slower than the last until teaching became
   * unusably slow. Dropping the oldest text is a real, deliberate forgetting
   * policy, not an unbounded-memory pretence.
   */
  async learnText(text: string): Promise<void> {
    const addition = String(text ?? "").trim();
    if (!addition) return;
    // Seed from the bootstrap corpus on the first lesson so basic word
    // statistics survive, rather than the model knowing only this one fact.
    const base = this.corpus || TRAINING_CORPUS;
    let merged = `${base} ${addition}`;
    if (merged.length > MAX_ACCUMULATED_CORPUS_CHARS) {
      merged = merged.slice(merged.length - MAX_ACCUMULATED_CORPUS_CHARS);
    }
    this.corpus = merged;
    return this.train(merged);
  }

  /** Total characters this trainer has accumulated across every learnText() call. */
  getCorpusSize(): number {
    return this.corpus.length;
  }

  async train(text?: string): Promise<void> {
    const run = async () => {
      const corpus = text ?? TRAINING_CORPUS;
      await this.buildNGramTables(corpus);
      await this.trainEmbeddings(corpus);
      if (this.config.useElasticCore) await (this.config.exactGradients ? this.trainElasticCoreExact(corpus) : this.trainElasticCoreLayer(corpus));
      else await this.trainHiddenLayer(corpus);
      this.weights.trained = true;
    };
    // Chain onto the lock regardless of whether the previous run succeeded
    // or failed, so one failed training call never wedges every call after
    // it; each caller still awaits exactly its own run's completion/error.
    const thisRun = this.trainingLock.then(run, run);
    this.trainingLock = thisRun.then(() => undefined, () => undefined);
    return thisRun;
  }

  private async buildNGramTables(text: string): Promise<void> {
    this.weights.ngramTables = [];

    const unigramCounts = new Float32Array(this.vocabSize);
    let totalChars = 0;

    for (let order = 1; order <= this.config.ngramOrder; order++) {
      const table: NGramTable = {
        counts: new Map(),
        totals: new Map(),
      };

      for (let i = 0; i < text.length - order; i++) {
        if (i > 0 && i % YIELD_EVERY_CHARS === 0) await yieldToEventLoop();
        const context = text.slice(i, i + order);
        const nextId = this.charToId.get(text[i + order] ?? "") ?? 3;

        if (order === 1) {
          unigramCounts[nextId] = (unigramCounts[nextId] ?? 0) + 1;
          totalChars++;
        }

        if (!table.counts.has(context)) {
          table.counts.set(context, new Map());
          table.totals.set(context, 0);
        }

        const charCounts = table.counts.get(context)!;
        charCounts.set(nextId, (charCounts.get(nextId) ?? 0) + 1);
        table.totals.set(context, (table.totals.get(context) ?? 0) + 1);
      }

      this.weights.ngramTables.push(table);
    }

    if (totalChars > 0) {
      for (let v = 0; v < this.vocabSize; v++) {
        this.weights.unigramFrequencies[v] = (unigramCounts[v] ?? 0) / totalChars;
      }
    }
  }

  private async trainEmbeddings(text: string): Promise<void> {
    const dim = this.config.hiddenDim;

    for (let i = 0; i < this.vocabSize; i++) {
      const emb = new Float32Array(dim);
      for (let j = 0; j < dim; j++) {
        emb[j] = (Math.random() - 0.5) * 0.1;
      }
      this.weights.embeddings.set(i, emb);
    }

    const windowSize = 3;
    for (let epoch = 0; epoch < this.config.epochs; epoch++) {
      for (let i = windowSize; i < text.length - windowSize; i++) {
        if (i > 0 && i % YIELD_EVERY_CHARS === 0) await yieldToEventLoop();
        const centerId = this.charToId.get(text[i] ?? "") ?? 3;
        const centerEmb = this.weights.embeddings.get(centerId)!;

        for (let w = -windowSize; w <= windowSize; w++) {
          if (w === 0) continue;
          const ctxId = this.charToId.get(text[i + w] ?? "") ?? 3;
          const ctxEmb = this.weights.embeddings.get(ctxId)!;

          const lr = this.config.learningRate / (1 + epoch);
          for (let d = 0; d < dim; d++) {
            const diff = (ctxEmb[d]! - centerEmb[d]!) * lr * 0.1;
            const cUpdate = isFinite(diff) ? diff : 0;
            const eUpdate = -diff * 0.5;
            centerEmb[d] = centerEmb[d]! + cUpdate;
            ctxEmb[d] = ctxEmb[d]! + (isFinite(eUpdate) ? eUpdate : 0);
          }
        }
        this.weights.samplesProcessed++;
      }
    }
  }

  private async trainHiddenLayer(text: string): Promise<void> {
    const dim = this.config.hiddenDim;
    const ctx = this.config.contextWindow;

    this.weights.hiddenWeights = [];
    for (let i = 0; i < ctx; i++) {
      const w = new Float32Array(dim);
      for (let j = 0; j < dim; j++) {
        w[j] = (Math.random() - 0.5) * Math.sqrt(2.0 / (ctx * dim));
      }
      this.weights.hiddenWeights.push(w);
    }

    this.weights.outputWeights = [];
    for (let i = 0; i < this.vocabSize; i++) {
      const w = new Float32Array(dim);
      for (let j = 0; j < dim; j++) {
        w[j] = (Math.random() - 0.5) * Math.sqrt(2.0 / dim);
      }
      this.weights.outputWeights.push(w);
    }

    this.weights.biases = new Float32Array(this.vocabSize);

    let totalLoss = 0;
    let count = 0;
    // Alternative components (config/alt-components.json, docs/ALT_COMPONENTS.md); both off by default.
    const useSparsemax = altOn('SPARSEMAX');
    const dfa = altOn('DFA') ? new FeedbackMatrix(this.vocabSize, dim, altParam('DFA', 'seed', 7)) : null;
    const dfaOut = new Float32Array(dim);
    const spBuf = new Float32Array(this.vocabSize);

    for (let epoch = 0; epoch < this.config.epochs; epoch++) {
      const lr = this.config.learningRate / (1 + epoch * 0.5);

      for (let i = ctx; i < text.length - 1; i++) {
        if (i > ctx && i % YIELD_EVERY_CHARS === 0) await yieldToEventLoop();
        const contextIds: number[] = [];
        for (let c = 0; c < ctx; c++) {
          contextIds.push(this.charToId.get(text[i - ctx + c] ?? "") ?? 3);
        }
        const targetId = this.charToId.get(text[i] ?? "") ?? 3;

        const hidden = new Float32Array(dim);
        for (let c = 0; c < ctx; c++) {
          const emb = this.weights.embeddings.get(contextIds[c]!);
          const w = this.weights.hiddenWeights[c];
          if (emb && w) {
            for (let d = 0; d < dim; d++) {
              hidden[d] = hidden[d]! + emb[d]! * w[d]!;
            }
          }
        }

        for (let d = 0; d < dim; d++) {
          hidden[d] = Math.max(0, hidden[d]!);
        }

        const logits = new Float32Array(this.vocabSize);
        for (let v = 0; v < this.vocabSize; v++) {
          const ow = this.weights.outputWeights[v];
          if (ow) {
            let dot = this.weights.biases[v]!;
            for (let d = 0; d < dim; d++) {
              dot += hidden[d]! * ow[d]!;
            }
            logits[v] = dot;
          }
        }

        const probs = stableSoftmax(logits);
        // The reported loss is always softmax cross-entropy, so runs with and without SPARSEMAX compare on one scale.
        totalLoss += crossEntropyLoss(probs, targetId);
        count++;
        // SPARSEMAX: the sparsemax loss's gradient is sparsemax(z) - onehot, the same shape as softmax + cross-entropy.
        const outP = useSparsemax ? sparsemax(logits, spBuf) : probs;

        const gradOutput = new Float32Array(this.vocabSize);
        for (let v = 0; v < this.vocabSize; v++) {
          gradOutput[v] = isFinite(outP[v]!) ? outP[v]! : 0;
        }
        gradOutput[targetId] = gradOutput[targetId]! - 1;

        const gradScale = gradClipScale(gradOutput);

        for (let v = 0; v < this.vocabSize; v++) {
          const ow = this.weights.outputWeights[v];
          if (ow) {
            for (let d = 0; d < dim; d++) {
              const update = lr * gradOutput[v]! * hidden[d]! * gradScale;
              if (isFinite(update)) ow[d] = ow[d]! - update;
            }
          }
          const bUpdate = lr * gradOutput[v]! * gradScale;
          if (isFinite(bUpdate)) this.weights.biases[v] = this.weights.biases[v]! - bUpdate;
        }

        const gradHidden = new Float32Array(dim);
        // DFA: the error reaches the hidden layer through a fixed random matrix, not back through the output weights.
        if (dfa) dfa.project(gradOutput, dfaOut);
        for (let d = 0; d < dim; d++) {
          if (hidden[d]! <= 0) continue;
          let grad = 0;
          if (dfa) grad = dfaOut[d]!;
          else for (let v = 0; v < this.vocabSize; v++) {
            const ow = this.weights.outputWeights[v];
            if (ow) grad += gradOutput[v]! * ow[d]!;
          }
          gradHidden[d] = isFinite(grad) ? Math.max(-10, Math.min(10, grad)) : 0;
        }

        for (let c = 0; c < ctx; c++) {
          const emb = this.weights.embeddings.get(contextIds[c]!);
          const w = this.weights.hiddenWeights[c];
          if (emb && w) {
            for (let d = 0; d < dim; d++) {
              const wUpdate = lr * gradHidden[d]! * emb[d]! * gradScale;
              if (isFinite(wUpdate)) w[d] = w[d]! - wUpdate;
              const eUpdate = lr * 0.1 * gradHidden[d]! * w[d]! * gradScale;
              if (isFinite(eUpdate)) emb[d] = emb[d]! - eUpdate;
            }
          }
        }
      }
    }

    this.weights.trainingLoss = count > 0 ? totalLoss / count : 0;
  }

  private async trainElasticCoreLayer(text: string): Promise<void> {
    const dim = this.config.hiddenDim;
    const ctx = this.config.contextWindow;
    this.elasticCore = new ElasticCoreBlock({
      neuronCount: this.config.elasticNeurons,
      stateDim: this.config.elasticStateDim,
      inputDim: dim,
      outputDim: dim,
      maxTicks: 2,
      convergenceThreshold: 0,
      seed: 1337,
    });

    this.weights.outputWeights = [];
    for (let i = 0; i < this.vocabSize; i++) {
      const w = new Float32Array(dim);
      for (let j = 0; j < dim; j++) w[j] = (Math.random() - 0.5) * Math.sqrt(2.0 / dim);
      this.weights.outputWeights.push(w);
    }
    this.weights.hiddenWeights = [];
    this.weights.biases = new Float32Array(this.vocabSize);

    let totalLoss = 0, count = 0;
    for (let epoch = 0; epoch < this.config.epochs; epoch++) {
      const lr = this.config.learningRate / (1 + epoch * 0.5);
      for (let i = ctx; i < text.length - 1; i++) {
        if (i > ctx && i % YIELD_EVERY_CHARS === 0) await yieldToEventLoop();
        const hiddenIn = new Float32Array(dim);
        for (let c = 0; c < ctx; c++) {
          const id = this.charToId.get(text[i - ctx + c] ?? '') ?? 3;
          const emb = this.weights.embeddings.get(id);
          if (emb) for (let d = 0; d < dim; d++) hiddenIn[d] += emb[d] / ctx;
        }
        const targetId = this.charToId.get(text[i] ?? '') ?? 3;
        const vale = new Map<number, number>();
        for (let n = 0; n < this.config.elasticNeurons; n++) vale.set(n, n === 1 ? 0.9 : 0.1);
        const hidden = this.elasticCore.forward(hiddenIn, { vale, drivenNeurons: new Set([0]) }).output;

        const logits = new Float32Array(this.vocabSize);
        for (let v = 0; v < this.vocabSize; v++) {
          let dot = this.weights.biases[v];
          const ow = this.weights.outputWeights[v];
          for (let d = 0; d < dim; d++) dot += hidden[d] * ow[d];
          logits[v] = dot;
        }
        const probs = stableSoftmax(logits);
        totalLoss += crossEntropyLoss(probs, targetId);
        count++;

        const gradOutput = new Float32Array(this.vocabSize);
        for (let v = 0; v < this.vocabSize; v++) gradOutput[v] = probs[v];
        gradOutput[targetId] -= 1;
        // Same clip the dense path uses; without it one bad step can blow up the elastic core.
        const gradScale = gradClipScale(gradOutput);
        if (gradScale < 1) for (let v = 0; v < this.vocabSize; v++) gradOutput[v] *= gradScale;

        const gradHidden = new Float32Array(dim);
        for (let v = 0; v < this.vocabSize; v++) {
          const ow = this.weights.outputWeights[v];
          for (let d = 0; d < dim; d++) {
            gradHidden[d] += gradOutput[v] * ow[d];
            ow[d] -= lr * gradOutput[v] * hidden[d];
          }
          this.weights.biases[v] -= lr * gradOutput[v];
        }

        const params = this.elasticCore.getParameters();
        const outputProjection = new Float32Array(params.outputProjection.length);
        for (let idx = 0; idx < outputProjection.length; idx++) outputProjection[idx] = gradHidden[idx % dim] / params.outputProjection.length;
        const biases = new Float32Array(params.biases.length);
        for (let idx = 0; idx < biases.length; idx++) biases[idx] = gradHidden[idx % dim] / params.biases.length;
        this.elasticCore.applyGradients({ outputProjection, biases }, { learningRate: lr, vale });
        this.weights.samplesProcessed++;
      }
    }
    this.weights.trainingLoss = count > 0 ? totalLoss / count : 0;
  }

  /** Mean of the embeddings of the `ctx` characters before position i (the same input the shipped path feeds the core). */
  private bagInput(text: string, i: number, out: Float64Array, off: number): void {
    const dim = this.config.hiddenDim, ctx = this.config.contextWindow;
    for (let d = 0; d < dim; d++) out[off + d] = 0;
    for (let c = 0; c < ctx; c++) {
      const emb = this.weights.embeddings.get(this.charToId.get(text[i - ctx + c] ?? '') ?? 3);
      if (emb) for (let d = 0; d < dim; d++) out[off + d] += emb[d]! / ctx;
    }
  }

  /**
   * Elastic path with exact gradients: the loss gradient is back-propagated through the output layer, the mesh (every
   * settle tick and the state carried across the window) and the bag of context embeddings, and every one of them is
   * updated (Adam). Mesh updates go through ElasticCoreBlock.applyGradients, so the vale scaling stays in the path.
   */
  private async trainElasticCoreExact(text: string): Promise<void> {
    const dim = this.config.hiddenDim, ctx = this.config.contextWindow, V = this.vocabSize;
    const Wn = Math.max(2, this.config.elasticWindow);
    this.elasticCore = new ElasticCoreBlock({
      neuronCount: this.config.elasticNeurons, stateDim: this.config.elasticStateDim,
      inputDim: dim, outputDim: dim, maxTicks: 2, convergenceThreshold: 0, seed: 1337,
    });
    const core = this.elasticCore;
    this.elasticGrad = new ElasticSeqGrad(core, { ticks: 2 });
    const eg = this.elasticGrad;
    this.weights.outputWeights = [];
    for (let i = 0; i < V; i++) {
      const w = new Float32Array(dim);
      for (let j = 0; j < dim; j++) w[j] = (Math.random() - 0.5) * Math.sqrt(2.0 / dim);
      this.weights.outputWeights.push(w);
    }
    this.weights.hiddenWeights = [];
    this.weights.biases = new Float32Array(V);
    const vale = new Map<number, number>();
    for (let n = 0; n < this.config.elasticNeurons; n++) vale.set(n, n === 1 ? 0.9 : 0.1);
    const P = core.getParameters();
    // LION (alt-components): Lion instead of Adam, same next(g, scale) interface; off by default.
    const lion = altOn('LION');
    const dir = (n: number): { next(g: ArrayLike<number>, scale?: number): Float32Array } => lion
      ? new LionDirection(n, altParam('LION', 'beta1', 0.9), altParam('LION', 'beta2', 0.99), altParam('LION', 'lrScale', 0.1))
      : new AdamDirection(n);
    const adam = {
      weights: dir(P.weights.length), biases: dir(P.biases.length),
      inputProjection: dir(P.inputProjection.length), outputProjection: dir(P.outputProjection.length),
      head: dir(V * dim), headBias: dir(V),
    };
    const embAdam = new Map<number, { next(g: ArrayLike<number>, scale?: number): Float32Array }>();
    const windows = Math.max(1, Math.ceil((text.length - 1 - ctx) / Wn));
    const totalSteps = windows * this.config.epochs;
    let step = 0, totalLoss = 0, count = 0;
    const hin = new Float64Array(Wn * dim), logits = new Float32Array(V);
    for (let epoch = 0; epoch < this.config.epochs; epoch++) {
      for (let start = ctx; start < text.length - 1; start += Wn) {
        if (step % 50 === 49) await yieldToEventLoop();
        const T = Math.min(Wn, text.length - 1 - start);
        if (T < 1) break;
        for (let t = 0; t < T; t++) this.bagInput(text, start + t, hin, t * dim);
        const hid = eg.forward(hin, T);
        const gHead = new Float64Array(V * dim), gBias = new Float64Array(V), dHid = new Float64Array(T * dim);
        for (let t = 0; t < T; t++) {
          const target = this.charToId.get(text[start + t] ?? '') ?? 3;
          for (let v = 0; v < V; v++) {
            let dot = this.weights.biases[v]!; const ow = this.weights.outputWeights[v]!;
            for (let d = 0; d < dim; d++) dot += hid[t * dim + d]! * ow[d]!;
            logits[v] = dot;
          }
          const probs = stableSoftmax(logits);
          totalLoss += crossEntropyLoss(probs, target); count++;
          for (let v = 0; v < V; v++) {
            const g = (probs[v]! - (v === target ? 1 : 0)) / T;
            gBias[v] += g;
            const ow = this.weights.outputWeights[v]!;
            for (let d = 0; d < dim; d++) { gHead[v * dim + d] += g * hid[t * dim + d]!; dHid[t * dim + d] += g * ow[d]!; }
          }
        }
        const { grads, dHin } = eg.backward(dHid, T);
        // embedding gradients: each context character gets 1/ctx of the input gradient of every position it feeds
        const gEmb = new Map<number, Float64Array>();
        for (let t = 0; t < T; t++) for (let c = 0; c < ctx; c++) {
          const id = this.charToId.get(text[start + t - ctx + c] ?? '') ?? 3;
          if (!this.weights.embeddings.get(id)) continue;
          let ge = gEmb.get(id); if (!ge) { ge = new Float64Array(dim); gEmb.set(id, ge); }
          for (let d = 0; d < dim; d++) ge[d] += dHin[t * dim + d]! / ctx;
        }
        // global gradient clip (norm 1.0)
        let sq = 0;
        for (const a of [grads.weights, grads.biases, grads.inputProjection, grads.outputProjection, gHead, gBias]) for (let i = 0; i < a.length; i++) sq += a[i]! * a[i]!;
        for (const a of gEmb.values()) for (let i = 0; i < a.length; i++) sq += a[i]! * a[i]!;
        const clip = Math.sqrt(sq) > 1 ? 1 / Math.sqrt(sq) : 1;
        const lr = this.config.exactLearningRate * (1 - 0.9 * Math.min(1, step / totalSteps));
        core.applyGradients({
          weights: adam.weights.next(grads.weights, clip), biases: adam.biases.next(grads.biases, clip),
          inputProjection: adam.inputProjection.next(grads.inputProjection, clip), outputProjection: adam.outputProjection.next(grads.outputProjection, clip),
        }, { learningRate: lr, vale });
        const dh = adam.head.next(gHead, clip), db = adam.headBias.next(gBias, clip);
        for (let v = 0; v < V; v++) {
          const ow = this.weights.outputWeights[v]!;
          for (let d = 0; d < dim; d++) ow[d] -= lr * dh[v * dim + d]!;
          this.weights.biases[v] -= lr * db[v]!;
        }
        for (const [id, ge] of gEmb) {
          let ad = embAdam.get(id); if (!ad) { ad = dir(dim); embAdam.set(id, ad); }
          const de = ad.next(ge, clip), emb = this.weights.embeddings.get(id)!;
          for (let d = 0; d < dim; d++) emb[d] -= lr * de[d]!;
        }
        this.weights.samplesProcessed += T; step++;
      }
    }
    this.weights.trainingLoss = count > 0 ? totalLoss / count : 0;
  }

  /**
   * Next-character distribution from the trained elastic head: the mesh is run over the last `elasticWindow` positions
   * of the context (from a zero state, as in exact training) and the last hidden vector goes through the output layer.
   * Returns null when there is no trained head or too little context.
   */
  predictElastic(contextChars: string): Float32Array | null {
    const core = this.elasticCore, ctx = this.config.contextWindow, dim = this.config.hiddenDim;
    if (!core || this.weights.outputWeights.length !== this.vocabSize || contextChars.length < ctx) return null;
    const eg = this.elasticGrad ?? (this.elasticGrad = new ElasticSeqGrad(core, { ticks: 2 }));
    const L = contextChars.length, T = Math.min(Math.max(2, this.config.elasticWindow), L - ctx + 1);
    const hin = new Float64Array(T * dim);
    for (let t = 0; t < T; t++) this.bagInput(contextChars, L - T + 1 + t, hin, t * dim);
    const hid = eg.forward(hin, T);
    const logits = new Float32Array(this.vocabSize);
    for (let v = 0; v < this.vocabSize; v++) {
      let dot = this.weights.biases[v]!; const ow = this.weights.outputWeights[v]!;
      for (let d = 0; d < dim; d++) dot += hid[(T - 1) * dim + d]! * ow[d]!;
      logits[v] = dot;
    }
    return stableSoftmax(logits);
  }

  predict(contextChars: string): Float32Array {
    const mode = this.config.predictMode;
    if (mode === 'elastic' || mode === 'blend') {
      const e = this.predictElastic(contextChars);
      if (e) {
        if (mode === 'elastic') return e;
        const n = this.predictNgram(contextChars), lam = Math.min(1, Math.max(0, this.config.elasticBlend));
        for (let v = 0; v < e.length; v++) n[v] = (1 - lam) * n[v]! + lam * e[v]!;
        return n;
      }
    }
    return this.predictNgram(contextChars);
  }

  private predictNgram(contextChars: string): Float32Array {
    const probs = new Float32Array(this.vocabSize);
    const unigram = this.weights.unigramFrequencies;

    let totalWeight = 0;
    let matched = false;

    for (let order = this.config.ngramOrder; order >= 1; order--) {
      const tableIdx = order - 1;
      const table = this.weights.ngramTables[tableIdx];
      if (!table) continue;

      const ctx = contextChars.slice(-order);
      const counts = table.counts.get(ctx);
      const total = table.totals.get(ctx);

      if (counts && total && total > 0) {
        const weight = order * order;
        for (const [charId, count] of counts) {
          probs[charId] = (probs[charId] ?? 0) + (count / total) * weight;
        }
        totalWeight += weight;
        matched = true;
      }
    }

    if (!matched) {
      let unigramSum = 0;
      for (let v = 4; v < this.vocabSize; v++) {
        probs[v] = unigram[v] ?? 0;
        unigramSum += probs[v]!;
      }
      if (unigramSum > 0) {
        for (let v = 0; v < this.vocabSize; v++) {
          probs[v] = (probs[v] ?? 0) / unigramSum;
        }
      }
      return probs;
    }

    const blendFactor = 0.05;
    for (let v = 4; v < this.vocabSize; v++) {
      probs[v] = (probs[v] ?? 0) + unigram[v]! * blendFactor * totalWeight;
    }
    totalWeight += blendFactor * totalWeight;

    if (totalWeight > 0) {
      for (let v = 0; v < this.vocabSize; v++) {
        probs[v] = (probs[v] ?? 0) / totalWeight;
      }
    }

    return probs;
  }

  /**
   * Mean next-character cross-entropy (nats) of the hidden-layer path on `text` (for measuring, e.g. held-out text);
   * NaN when that path is not trained.
   */
  hiddenLayerLoss(text: string): number {
    const dim = this.config.hiddenDim, ctx = this.config.contextWindow;
    if (this.weights.hiddenWeights.length !== ctx || this.weights.outputWeights.length !== this.vocabSize) return NaN;
    let total = 0, n = 0;
    const logits = new Float32Array(this.vocabSize), hidden = new Float32Array(dim);
    for (let i = ctx; i < text.length - 1; i++) {
      hidden.fill(0);
      for (let c = 0; c < ctx; c++) {
        const emb = this.weights.embeddings.get(this.charToId.get(text[i - ctx + c] ?? '') ?? 3), w = this.weights.hiddenWeights[c];
        if (emb && w) for (let d = 0; d < dim; d++) hidden[d] += emb[d]! * w[d]!;
      }
      for (let d = 0; d < dim; d++) hidden[d] = Math.max(0, hidden[d]!);
      for (let v = 0; v < this.vocabSize; v++) {
        let dot = this.weights.biases[v]!; const ow = this.weights.outputWeights[v]!;
        for (let d = 0; d < dim; d++) dot += hidden[d]! * ow[d]!;
        logits[v] = dot;
      }
      total += crossEntropyLoss(stableSoftmax(logits), this.charToId.get(text[i] ?? '') ?? 3); n++;
    }
    return n ? total / n : NaN;
  }

  getEmbedding(tokenId: number): Float32Array | null {
    return this.weights.embeddings.get(tokenId) ?? null;
  }

  isTrained(): boolean {
    return this.weights.trained;
  }

  getTrainingLoss(): number {
    return this.weights.trainingLoss;
  }

  getSamplesProcessed(): number {
    return this.weights.samplesProcessed;
  }

  getElasticCore(): ElasticCoreBlock | null {
    return this.elasticCore;
  }
}
