/**
 * The time limit shrinks the running AI, measured in response time (Zach, Dec 19: "make neurons be able to shrink
 * running ai", "make fast go fast", "by time not resource or accuracy", "cuts to ai but measures it in response
 * time"; Dec 23: "make Neurons slider not mess with time, make the time prediction editable so ai must respond in
 * that time").
 *
 * The Neurons dial is confidence only again. Time is its own setting: the predicted answer time is shown, and the
 * person may type their own ("30s", "2m", "1h"), before sending or while the AI is writing. The reply must come in
 * that time. While the AI writes, a pacer spreads the time left over the pieces still to come (a piece is about three
 * quarters of a word) and lets as many of each layer's islands (the model's experts) answer as keeps to it: when a
 * piece took too long, fewer islands answer the next one; when there is time to spare, more come back. The islands
 * the router likes best always stay, so a shrunk AI is the same AI with its weakest helpers left out, never a
 * different model. At the limit the reply ends, with what it has written: the limit is kept, also when even the
 * smallest AI could not finish in it. Every reply reports what it measured.
 *
 *   no limit                the whole AI, the same replies as before
 *   a limit                 as much of the AI as fits the time left, never past the limit
 *   Instant                 as fast as it goes: the fewest islands every piece (half, see islandsFloor)
 *
 * A model without islands (a dense model such as Qwen3-0.6B) cannot shrink this way; it still stops at the limit.
 * NEUROCLAW_NEURONS_SHRINK=off turns shrinking off everywhere (the limit then only ends the reply).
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

/** The longest limit that may be set (a day), and the shortest (one second). */
export const LIMIT_MAX_MS = 24 * 3600e3;
export const LIMIT_MIN_MS = 1000;

export function shrinkOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return !/^(0|off|false|no)$/i.test((env.NEUROCLAW_NEURONS_SHRINK ?? "").trim());
}

/** The time per piece to keep to without a limit: null = the whole AI, 0 = as fast as it goes (Instant). */
export function paceTarget(instant = false, env: NodeJS.ProcessEnv = process.env): number | null {
  if (!shrinkOn(env)) return null;
  return instant ? 0 : null;
}

/** A time limit from a request: whole ms between LIMIT_MIN_MS and LIMIT_MAX_MS, or null (none). */
export function parseTimeLimit(v: unknown): number | null {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return null;
  return Math.round(Math.min(LIMIT_MAX_MS, Math.max(LIMIT_MIN_MS, n)));
}

/** A typed time ("30s", "2m 30s", "1h", "1:30", "90" = seconds) in ms, or null when it is not a time. */
export function readTime(text: string): number | null {
  const t = String(text ?? "").trim().toLowerCase().replace(/^~/, "");
  if (!t) return null;
  if (/^\d+(\.\d+)?$/.test(t)) return Math.round(Number(t) * 1000);
  const clock = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(t);
  if (clock) return ((clock[3] !== undefined ? Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]) : Number(clock[1]) * 60 + Number(clock[2]))) * 1000;
  const unit: Record<string, number> = { ms: 1, s: 1e3, sec: 1e3, secs: 1e3, second: 1e3, seconds: 1e3, m: 6e4, min: 6e4, mins: 6e4, minute: 6e4, minutes: 6e4, h: 36e5, hr: 36e5, hrs: 36e5, hour: 36e5, hours: 36e5, d: 864e5, day: 864e5, days: 864e5 };
  let ms = 0, rest = t;
  const re = /^\s*(\d+(?:\.\d+)?)\s*([a-z]+)\s*,?/;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rest))) {
    const k = unit[m[2]];
    if (k === undefined) return null;
    ms += Number(m[1]) * k;
    rest = rest.slice(m[0].length);
  }
  return rest.trim() === "" && ms > 0 ? Math.round(ms) : null;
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
  /** The time per piece asked for without a limit (null = whole AI, 0 = as fast as it goes). */
  targetMs: number | null;
  /** The reply's time limit as it stood at the end (from when it started writing), ms; null = none. */
  limitMs: number | null;
  /** True when the reply was ended by the limit, not by being done. */
  cutAtLimit: boolean;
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

  /** How long replies have been, in pieces (smoothed), for spreading a time limit over the pieces to come. */
  replyPieces = 120;
  /** Reading one message piece, against writing one reply piece (smoothed; reading is much faster per piece). */
  readRatio = 0.1;

  constructor(readonly full: number, readonly min: number) {}

  /** Nothing measured yet on this computer. */
  get fresh(): boolean { return this.speed.size === 0; }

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

/** What a timed run needs besides the pacer. */
export interface PaceLimit {
  /** When the reply must be done (ms since 1970), read before every piece: the person may change it while it writes. */
  deadlineAt?: () => number | null;
  /** Pieces in the message to read, and the most the reply may write. */
  promptPieces?: number;
  maxPieces?: number;
}

/**
 * Times one reply's writing: `setIslands(k)` before each piece, `piece()` after it. With a time limit the time per
 * piece is the time left spread over the pieces still to come, worked out again before every piece. The report is
 * filled in as it goes.
 */
export class PacedRun {
  private k: number;
  private pieces = 0;
  private islandSum = 0;
  private readonly t0 = Date.now();
  private last = Date.now();
  private firstAt = 0;
  private done = false;
  private readonly deadlineAt: () => number | null;
  private readonly promptPieces: number;
  private readonly maxPieces: number;

  constructor(private readonly pacer: SizePacer | null, readonly targetMs: number | null, private readonly setIslands: (k: number | null) => void, limit: PaceLimit = {}) {
    this.deadlineAt = limit.deadlineAt ?? (() => null);
    this.promptPieces = Math.max(0, limit.promptPieces ?? 0);
    this.maxPieces = Math.max(1, limit.maxPieces ?? 512);
    const t = this.targetNow();
    // A limit on a computer not yet timed: start at the fewest islands, so the first reply keeps to it; the pacer
    // brings islands back as soon as it sees there is time to spare.
    this.k = !pacer ? 0 : t !== null && pacer.fresh && this.deadlineAt() !== null ? pacer.min : pacer.pick(t);
    if (pacer && t !== null) setIslands(this.k);
  }

  /** Islands answering the coming piece. */
  get islands(): number { return this.pacer ? this.k : 0; }

  /** The ms per piece to keep to now: the fixed target, or the time left over the pieces to come, the smaller. */
  targetNow(): number | null {
    const at = this.deadlineAt();
    if (at === null) return this.targetMs;
    const left = at - Date.now();
    if (left <= 0) return 0;
    const written = Math.max(0, this.pieces - 1);
    const typical = Math.min(this.maxPieces, Math.max(8, Math.round(this.pacer?.replyPieces ?? 120)));
    const toWrite = Math.max(1, Math.min(this.maxPieces, Math.max(typical, Math.ceil(written * 1.25))) - written);
    const toGo = this.pieces === 0 ? toWrite + this.promptPieces * (this.pacer?.readRatio ?? 0.1) : toWrite;
    const per = left / Math.max(1, toGo);
    return this.targetMs === null ? per : Math.min(this.targetMs, per);
  }

  /** A piece is done (the prefill's piece is the first). */
  piece(): void {
    const now = Date.now();
    const ms = now - this.last;
    this.last = now;
    this.pieces++;
    this.islandSum += this.islands;
    if (this.pieces === 1) {
      // the first includes reading the message: not a writing-speed sample, but it teaches the reading speed
      this.firstAt = now;
      const per = this.pacer?.predict(this.k);
      if (this.pacer && per && this.promptPieces > 0) this.pacer.readRatio = this.pacer.readRatio * 0.7 + Math.min(2, (ms / this.promptPieces) / per) * 0.3;
    } else if (this.pacer) this.pacer.observe(this.k, ms);
    if (!this.pacer) return;
    const target = this.targetNow();
    if (target === null) { if (this.k !== this.pacer.full) { this.k = this.pacer.full; this.setIslands(null); } return; }
    // the last piece's time, or what this size is known to take when that is more (the limit may just have been cut)
    const seen = Math.max(ms, this.pacer.predict(this.k) ?? 0);
    const n = this.pieces === 1 ? this.pacer.pick(target) : this.pacer.next(this.k, target, seen);
    if (n !== this.k || this.pieces === 1) { this.k = n; this.setIslands(n); }
  }

  /** The reply ended because it was done (not cut): its length teaches how long replies are. */
  finished(): void { this.done = true; }

  /** The whole AI again (always called, also when the reply failed). */
  end(): PaceReport {
    if (this.pacer) this.setIslands(null);
    const now = Date.now();
    const at = this.deadlineAt();
    if (this.pacer && this.done && this.pieces > 1) this.pacer.replyPieces = this.pacer.replyPieces * 0.7 + (this.pieces - 1) * 0.3;
    const writing = this.pieces > 1 ? (now - this.firstAt) / (this.pieces - 1) : 0;
    return {
      targetMs: this.targetMs,
      limitMs: at === null ? null : Math.max(0, at - this.t0),
      cutAtLimit: at !== null && !this.done && now >= at - 5,
      islandsFull: this.pacer?.full ?? 0,
      islandsMin: this.pacer?.min ?? 0,
      // stopped while still reading the message: the islands it was reading with
      islandsAvg: this.pieces ? Math.round((this.islandSum / this.pieces) * 10) / 10 : this.islands,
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
  const asked = r.limitMs !== null ? `within ${s(r.limitMs)}${r.cutAtLimit ? ", ended at the limit" : ""}` : paceWords(r.targetMs);
  return `${s(r.totalMs)} in all, first word after ${s(r.firstPieceMs)}, ${r.wordsPerSecond} words/s (asked: ${asked})${islands}`;
}

/**
 * The same time reading for the chat page (no imports there): ncReadTime("2m 30s") -> ms or null, and
 * ncPaceWords(ms). ncReadTime is readTime above, written for the browser.
 */
export const PACE_CLIENT_JS = `
var ncReadTime = ${readTime.toString()};
function ncPaceWords(ms) {
  if (ms === null || ms === undefined) return 'the whole AI, no time limit';
  if (ms <= 0) return 'as fast as it goes';
  var wps = (1000 / ms) * 0.75;
  return 'about ' + (wps >= 10 ? Math.round(wps) : wps.toFixed(1)) + ' words/s';
}
`;
