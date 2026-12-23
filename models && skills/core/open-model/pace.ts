/**
 * The Neurons dial shrinks the running AI, measured in response time (Zach, Dec 19: "make neurons be able to shrink
 * running ai", "make fast go fast", "by time not resource or accuracy", "cuts to ai but measures it in response time").
 *
 * The dial does not pick a size. It picks how fast the reply must come: a time per piece (a piece is about three
 * quarters of a word). While the AI writes, a pacer times every piece and lets as many of each layer's islands (the
 * model's experts) answer as still keeps to that time: when a piece took too long, fewer islands answer the next one;
 * when there is time to spare, more come back. The islands the router likes best always stay, so a shrunk AI is the
 * same AI with its weakest helpers left out, never a different model. Every reply reports what it measured: time to
 * the first word, words per second, the whole reply's time and how many islands answered.
 *
 *   dial 50-100 (and the dial never touched)   the whole AI, no time limit: the same replies as before
 *   dial 0-49                                  a time per piece: 50 ms at 0 (20 pieces/s) up to about 1 s at 49
 *   Instant                                    as fast as it goes: the fewest islands every piece (half, see islandsFloor)
 *
 * A model without islands (a dense model such as Qwen3-0.6B) cannot shrink this way; it says so and runs whole.
 * NEUROCLAW_NEURONS_SHRINK=off turns it off everywhere (the dial is then confidence only, as before).
 */

/**
 * The fewest islands a piece the AI may shrink to: half of what it was trained with, rounded up. Measured on real
 * Moonlight (6 islands a piece; 4 checked questions, greedy, 4 cloud cores, Dec 22): 6 islands 4/4 right at 0.07
 * words/s; 3 islands 4/4 right at about 0.17 words/s; 2 islands got "12 times 12" wrong; 1 island 0/4, garbled text
 * (though 6x faster). Below half it stops being the same AI, so the dial stops there.
 */
export function islandsFloor(trained: number): number {
  return Math.max(1, Math.ceil(trained / 2));
}

/** At and above this the dial asks for the whole AI. */
export const PACE_WHOLE_FROM = 50;
/** The time per piece at dial 0, and at dial 49 (log-spaced between). */
export const PACE_FASTEST_MS = 50;
export const PACE_SLOWEST_MS = 1000;

export function shrinkOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return !/^(0|off|false|no)$/i.test((env.NEUROCLAW_NEURONS_SHRINK ?? "").trim());
}

/**
 * The time per piece the dial asks for, in ms: null = the whole AI (no limit), 0 = as fast as it goes (Instant).
 * `neurons` is the dial (0-100) or null when it was never set.
 */
export function paceTarget(neurons: number | null | undefined, instant = false, env: NodeJS.ProcessEnv = process.env): number | null {
  if (!shrinkOn(env)) return null;
  if (instant) return 0;
  if (typeof neurons !== "number" || !Number.isFinite(neurons) || neurons >= PACE_WHOLE_FROM) return null;
  const f = Math.max(0, neurons) / PACE_WHOLE_FROM;
  return Math.round(PACE_FASTEST_MS * Math.pow(PACE_SLOWEST_MS / PACE_FASTEST_MS, f));
}

/** The target in words: "whole AI", "as fast as it goes", "about 4.5 words/s". A piece is about 0.75 words. */
export function paceWords(targetMs: number | null): string {
  if (targetMs === null) return "the whole AI, no time limit";
  if (targetMs <= 0) return "as fast as it goes";
  const wps = (1000 / targetMs) * 0.75;
  return `about ${wps >= 10 ? Math.round(wps) : wps.toFixed(1)} words/s`;
}

/** What a reply measured: kept with the reply and shown in the chat. */
export interface PaceReport {
  /** The time per piece asked for (null = whole AI, 0 = as fast as it goes). */
  targetMs: number | null;
  /** Islands per piece the model was trained with, and the fewest it may drop to. */
  islandsFull: number;
  islandsMin: number;
  /** Islands per piece, on average over the reply's pieces. */
  islandsAvg: number;
  /** Time to the first word (reading the message + the first piece), ms. */
  firstPieceMs: number;
  /** Writing time per piece after the first, ms (0 when there was only one). */
  msPerPiece: number;
  /** Words per second while writing (about 0.75 words a piece). */
  wordsPerSecond: number;
  /** The whole reply, ms. */
  totalMs: number;
  /** False when the model has no islands to leave out (it ran whole). */
  canShrink: boolean;
}

/**
 * Picks the islands per piece for a time target, from what it has measured on this computer. One per loaded
 * model, so what it learns about this machine's speed carries from one reply to the next.
 */
export class SizePacer {
  /** Smoothed ms per piece for each island count tried. */
  private readonly speed = new Map<number, number>();

  constructor(readonly full: number, readonly min: number) {}

  /** What it has measured: islands -> ms per piece. */
  table(): Array<{ islands: number; ms: number }> {
    return [...this.speed.entries()].sort((a, b) => a[0] - b[0]).map(([islands, ms]) => ({ islands, ms: Math.round(ms * 10) / 10 }));
  }

  /** The predicted ms per piece with k islands: measured, else a straight line through what was measured. */
  predict(k: number): number | null {
    const m = this.speed.get(k);
    if (m !== undefined) return m;
    const pts = this.table();
    if (pts.length === 0) return null;
    if (pts.length === 1) return pts[0].ms * (1 + k) / (1 + pts[0].islands); // shared work + k islands
    const lo = pts[0], hi = pts[pts.length - 1];
    const slope = (hi.ms - lo.ms) / Math.max(1, hi.islands - lo.islands);
    return Math.max(0.1, lo.ms + slope * (k - lo.islands));
  }

  /** The most islands whose predicted time keeps to `target` (the fewest when none does, all when unknown). */
  pick(target: number | null): number {
    if (target === null) return this.full;
    if (target <= 0) return this.min;
    for (let k = this.full; k > this.min; k--) {
      const p = this.predict(k);
      if (p === null) return this.full; // nothing measured yet: start whole, the first pieces teach it
      if (p <= target) return k;
    }
    return this.min;
  }

  /** One piece took `ms` with k islands. */
  observe(k: number, ms: number): void {
    const old = this.speed.get(k);
    this.speed.set(k, old === undefined ? ms : old * 0.7 + ms * 0.3);
  }

  /**
   * After a piece: the count for the next one. Over the target by more than a tenth, one fewer (or straight to the
   * predicted fit); comfortably under, one more if the prediction says it fits.
   */
  next(k: number, target: number | null, lastMs: number): number {
    if (target === null) return this.full;
    if (target <= 0) return this.min;
    if (lastMs > target * 1.1 && k > this.min) return Math.min(k - 1, Math.max(this.min, this.pick(target)));
    if (lastMs < target * 0.8 && k < this.full) {
      const p = this.predict(k + 1);
      if (p !== null && p <= target) return k + 1;
    }
    return k;
  }
}

/**
 * Times one reply's writing for a model that can shrink: `setIslands(k)` before each piece, `piece()` after it.
 * The report is filled in as it goes.
 */
export class PacedRun {
  private k: number;
  private pieces = 0;
  private islandSum = 0;
  private readonly t0 = Date.now();
  private last = Date.now();
  private firstAt = 0;

  constructor(private readonly pacer: SizePacer | null, readonly targetMs: number | null, private readonly setIslands: (k: number | null) => void) {
    this.k = pacer ? pacer.pick(targetMs) : 0;
    if (pacer && targetMs !== null) setIslands(this.k);
  }

  /** Islands answering the coming piece. */
  get islands(): number { return this.pacer ? this.k : 0; }

  /** A piece is done (the prefill's piece is the first). */
  piece(): void {
    const now = Date.now();
    const ms = now - this.last;
    this.last = now;
    this.pieces++;
    this.islandSum += this.islands;
    if (this.pieces === 1) { this.firstAt = now; return; } // the first includes reading the message: not a speed sample
    if (!this.pacer || this.targetMs === null) { if (this.pacer) this.pacer.observe(this.k, ms); return; }
    this.pacer.observe(this.k, ms);
    const n = this.pacer.next(this.k, this.targetMs, ms);
    if (n !== this.k) { this.k = n; this.setIslands(n); }
  }

  /** The whole AI again (always called, also when the reply failed). */
  end(): PaceReport {
    if (this.pacer) this.setIslands(null);
    const now = Date.now();
    const writing = this.pieces > 1 ? (now - this.firstAt) / (this.pieces - 1) : 0;
    return {
      targetMs: this.targetMs,
      islandsFull: this.pacer?.full ?? 0,
      islandsMin: this.pacer?.min ?? 0,
      islandsAvg: this.pieces ? Math.round((this.islandSum / this.pieces) * 10) / 10 : (this.pacer?.full ?? 0),
      firstPieceMs: this.firstAt ? this.firstAt - this.t0 : now - this.t0,
      msPerPiece: Math.round(writing * 10) / 10,
      wordsPerSecond: writing > 0 ? Math.round((1000 / writing) * 0.75 * 100) / 100 : 0,
      totalMs: now - this.t0,
      canShrink: !!this.pacer,
    };
  }
}

/** One line for the chat's "how this answer was built" panel. */
export function paceLine(r: PaceReport): string {
  const s = (ms: number) => (ms >= 10000 ? `${Math.round(ms / 1000)} s` : `${(ms / 1000).toFixed(1)} s`);
  const islands = r.canShrink ? `, ${r.islandsAvg} of ${r.islandsFull} islands a piece` : ", whole AI (this model has no islands to leave out)";
  return `${s(r.totalMs)} in all, first word after ${s(r.firstPieceMs)}, ${r.wordsPerSecond} words/s (asked: ${paceWords(r.targetMs)})${islands}`;
}

/**
 * The same dial-to-time rule for the chat page (no imports there): ncPaceTarget(neurons, instant) and
 * ncPaceWords(ms), built from the constants above so the page and the model never disagree.
 */
export const PACE_CLIENT_JS = `
function ncPaceTarget(neurons, instant) {
  if (instant) return 0;
  if (typeof neurons !== 'number' || !isFinite(neurons) || neurons >= ${PACE_WHOLE_FROM}) return null;
  return Math.round(${PACE_FASTEST_MS} * Math.pow(${PACE_SLOWEST_MS / PACE_FASTEST_MS}, Math.max(0, neurons) / ${PACE_WHOLE_FROM}));
}
function ncPaceWords(ms) {
  if (ms === null || ms === undefined) return 'the whole AI, no time limit';
  if (ms <= 0) return 'as fast as it goes';
  var wps = (1000 / ms) * 0.75;
  return 'about ' + (wps >= 10 ? Math.round(wps) : wps.toFixed(1)) + ' words/s';
}
`;
