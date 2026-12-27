/**
 * Several AIs writing at once on ONE loaded model (Zach, Dec 18: "make multi
 * AI run in parallel").
 *
 * Before this, every AI on a hive asked the same model and the model answered
 * them one after another: the hive "worked in parallel" only on paper. Here
 * each AI keeps its own sequence (its own key/value cache or running state),
 * and every step the next piece of EVERY AI goes through the layers together:
 * each weight matrix is read once per step and used for all of them, instead
 * of once per AI. On a CPU that is limited by how fast it reads memory, that
 * is most of the cost, so several AIs cost little more than one. The weights
 * are never copied: the AIs share the one model in memory.
 *
 * The numbers are the same as running each AI alone (each row of a matrix
 * product is computed on its own), so with the same seed every AI writes
 * exactly what it would have written by itself.
 */
import type { GenerateResult, SampleOptions } from "./model.js";
import { pickGated } from "./command-io.js";

/** At most this many AIs share one step; more wait for the next group. */
export const MAX_BATCH = 8;

/** What a model gives the batch loop. Both runners (model.ts, kimi-model.ts) implement it. */
export interface BatchModel<S> {
  readonly maxContext: number;
  readonly config: { eosIds: number[] };
  readonly pieces: { decode(ids: number[]): string; decodeBytes(ids: number[]): Buffer; isMarker(id: number): boolean };
  /** Pieces that every sequence starts with already read (Kimi's memory snapshot); 0 when none. */
  readonly startPieces: number;
  /** A new sequence: blank, or from the model's memory snapshot. */
  newSequence(): S;
  /** Read `prompt` into `seq` (the model's own cache is left as it was). */
  prefillSequence(seq: S, prompt: number[]): { logits: Float32Array; reused: number };
  /** One more piece for each sequence, all through the layers together. */
  stepSequences(seqs: S[], ids: number[]): Array<{ logits: Float32Array; hidden: Float32Array }>;
}

/** Same generator as the single-AI runners use, so a seed gives the same reply. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Continue every prompt until its end marker, its length limit or its
 * shouldStop(), sharing each step. Results come back in the order given.
 */
export function generateMany<S>(
  model: BatchModel<S>,
  prompts: number[][],
  options: SampleOptions[],
  sample: (logits: Float32Array, recent: number[], rng: () => number, o: SampleOptions) => number,
): GenerateResult[] {
  const eos = new Set(model.config.eosIds);
  const room = model.maxContext - model.startPieces;
  const items = prompts.map((p, i) => {
    const o = options[i] ?? {};
    const maxTokens = o.maxTokens ?? 512;
    const prompt = p.length + maxTokens > room ? p.slice(p.length + maxTokens - room) : p;
    return {
      o, maxTokens, prompt,
      rng: mulberry32(o.seed ?? (Date.now() & 0x7fffffff)),
      seq: null as S | null, logits: null as Float32Array | null, reused: 0,
      out: [] as number[], emitted: 0, done: false,
      stoppedBy: "length" as GenerateResult["stoppedBy"],
      prefillMs: 0, decodeStart: 0, decodeMs: 0,
    };
  });
  // Reading each prompt already goes 32 pieces at a time, so prompts are read one AI after another.
  for (const it of items) {
    const t0 = Date.now();
    it.seq = model.newSequence();
    const r = model.prefillSequence(it.seq, it.prompt);
    it.logits = r.logits;
    it.reused = r.reused;
    it.prefillMs = Date.now() - t0;
  }
  // writing starts for every AI together, once every prompt is read
  const writeStart = Date.now();
  for (const it of items) it.decodeStart = writeStart;
  const finish = (it: (typeof items)[number], why: GenerateResult["stoppedBy"]) => {
    it.done = true;
    it.stoppedBy = why;
    it.decodeMs = Date.now() - it.decodeStart;
  };
  for (;;) {
    const going: Array<{ it: (typeof items)[number]; next: number }> = [];
    for (const it of items) {
      if (it.done) continue;
      if (it.out.length >= it.maxTokens) { finish(it, "length"); continue; }
      if (it.o.shouldStop?.()) { finish(it, "stopped"); continue; }
      const pick = (p: SampleOptions) => sample(it.logits!, it.out, it.rng, p);
      const next = it.o.gated ? pickGated(it.o.gated, it.logits!, it.o, eos, (id) => model.pieces.decodeBytes([id]), (id) => model.pieces.isMarker(id), pick) : pick(it.o);
      if (eos.has(next)) { finish(it, "end"); continue; }
      it.out.push(next);
      if (it.o.onText) {
        // hand out only whole characters
        const bytes = model.pieces.decodeBytes(it.out);
        let end = bytes.length;
        while (end > 0 && (bytes[end - 1] & 0xc0) === 0x80) end--;
        if (end > 0 && bytes[end - 1] >= 0xc0) end--;
        if (end > it.emitted) { it.o.onText(bytes.toString("utf8", it.emitted, end)); it.emitted = end; }
      }
      going.push({ it, next });
    }
    if (going.length === 0) break;
    for (let g = 0; g < going.length; g += MAX_BATCH) {
      const group = going.slice(g, g + MAX_BATCH);
      const rows = model.stepSequences(group.map((x) => x.it.seq!), group.map((x) => x.next));
      group.forEach(({ it }, k) => {
        it.logits = rows[k].logits;
        // The loop skill (loop-skill.ts): a learned neuron on the AI's own state says when its reply is done.
        if (it.o.loop && it.o.loop(rows[k].hidden, it.out.length) === "stop") finish(it, "end");
      });
    }
  }
  return items.map((it) => ({
    text: model.pieces.decode(it.out),
    promptTokens: it.prompt.length,
    reusedTokens: it.reused,
    newTokens: it.out.length,
    prefillMs: it.prefillMs,
    decodeMs: it.decodeMs,
    stoppedBy: it.stoppedBy,
  }));
}
