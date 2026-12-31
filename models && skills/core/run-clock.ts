/**
 * The run clock: how long the AI has been at something, and a guess of how much longer it will take.
 *
 * Zach (Dec 19, voice): "add time that goes into minutes and hours, days, weeks, months, add prediction of how much
 * longer". A chat turn that runs for two hours used to show only "7200s" in the thinking pop-up and no sense of
 * progress. Every long job now starts a run here (a chat turn: POST /api/chat and the terminal chat; an autonomy
 * task), counts the commands it runs as steps, and is written down when it ends. GET /api/run-clock answers with the
 * runs going on, each with its elapsed time and the guess; the pop-ups show "1h 12m · about 25m left".
 *
 * The time format rolls up: 45s, 3m 05s, 2h 05m, 3d 4h, 2w 3d, 4mo 2w, 1y 3mo (formatSpan).
 *
 * The guess (estimateRemaining), in order:
 *   1. History. Past runs of the same kind that already lasted longer than this one has so far, weighted by how much
 *      they look like it (message length, effort dial, how recent). The guess is the weighted median of how much
 *      longer they went on, with the 25th to 75th percentile as the range. Runs that ended sooner than now say
 *      nothing about the time left, which is why only the longer ones count (the time left, given it is still going).
 *   2. Steps. When the run has done some commands and the similar past runs say how many commands they did in all,
 *      the pace so far (time per command) times the commands still to go is a second guess; the two are combined
 *      (geometric mean), so a run that is going faster or slower than usual moves the guess.
 *   3. The rule, when there is not enough history (the first runs, or a run that has gone on longer than every run
 *      like it): it will most likely go on about as long again as it has so far, between a third and three times
 *      that (Gott's Lindy rule: with no other knowledge, now is a random moment of the run's life).
 *
 * History lives in <data dir>/run-clock/runs.jsonl (the last 2000 runs). NEUROCLAW_RUN_CLOCK=0 stops writing it (the
 * timer still shows, with the rule's guess). Node built-ins and this repository's own modules only.
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { dataRoot } from "../../interface/platform/app-paths.js";

const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR, WEEK = 7 * DAY, MONTH = 30 * DAY, YEAR = 365 * DAY;
const UNITS: ReadonlyArray<readonly [string, number]> = [["y", YEAR], ["mo", MONTH], ["w", WEEK], ["d", DAY], ["h", HOUR], ["m", MIN], ["s", SEC]];

/**
 * A duration as a person reads it, rolling up through seconds, minutes, hours, days, weeks, months and years:
 * 45s, 3m 05s, 2h 05m, 3d 4h, 2w 3d, 4mo 2w, 1y 3mo. Two units at most; the second is padded where it is a clock
 * reading (minutes and seconds). With { round: "minutes" } nothing finer than a minute shows once it is a minute
 * or more (for a guess, where seconds would be false precision).
 */
export function formatSpan(ms: number, opts: { round?: "minutes" } = {}): string {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  if (ms < MIN) return `${Math.floor(ms / SEC)}s`;
  if (opts.round === "minutes") ms = Math.round(ms / MIN) * MIN;
  const i = UNITS.findIndex(([, size]) => ms >= size);
  const [big, bigSize] = UNITS[i];
  const n = Math.floor(ms / bigSize);
  const next = UNITS[i + 1];
  if (!next || (opts.round === "minutes" && next[0] === "s")) return `${n}${big}`;
  const r = Math.floor((ms - n * bigSize) / next[1]);
  if (r === 0 && opts.round === "minutes") return `${n}${big}`;
  const pad = next[0] === "m" || next[0] === "s" ? String(r).padStart(2, "0") : String(r);
  return `${n}${big} ${pad}${next[0]}`;
}

/** The same duration in words, for a tooltip or a screen reader: "1 hour 12 minutes". */
export function spanWords(ms: number): string {
  const names: Record<string, string> = { y: "year", mo: "month", w: "week", d: "day", h: "hour", m: "minute", s: "second" };
  return formatSpan(ms).split(" ").map((part) => {
    const m = /^(\d+)([a-z]+)$/.exec(part);
    if (!m) return part;
    const n = Number(m[1]);
    return `${n} ${names[m[2]]}${n === 1 ? "" : "s"}`;
  }).join(" ");
}

export type RunKind = "chat" | "task" | string;

/** One finished run, as written to runs.jsonl. */
export interface RunRecord {
  kind: RunKind;
  /** How long it took, in milliseconds. */
  ms: number;
  /** The length of what was asked (characters). */
  chars: number;
  /** The effort / Persistence dial, when the turn had one. */
  effort: string | null;
  /** Commands it ran (agent tools, plugins). */
  steps: number;
  ok: boolean;
  /** When it ended (ms since 1970). */
  at: number;
  /** The team mode that made the reply (core/team-modes.ts), several replies in one: only compared with its own kind. */
  mode?: string;
}

export interface RunGuess {
  /** The most likely time still to go (ms). */
  remainingMs: number;
  /** The likely range of the time still to go: half of runs like it fell in here. */
  lowMs: number;
  highMs: number;
  /** "history": from past runs like it (and its pace); "rule": about as long again, with too little history. */
  basis: "history" | "rule";
  /** How many past runs the guess drew on (0 for the rule). */
  n: number;
}

export interface LiveRun {
  id: number;
  kind: RunKind;
  label: string;
  startedAt: number;
  chars: number;
  effort: string | null;
  steps: number;
  mode?: string;
}

/** A weighted quantile: q in [0, 1] of values with weights. */
function wQuantile(pairs: Array<[number, number]>, q: number): number {
  const s = [...pairs].sort((a, b) => a[0] - b[0]);
  const total = s.reduce((t, [, w]) => t + w, 0);
  let acc = 0;
  for (const [v, w] of s) { acc += w; if (acc >= q * total) return v; }
  return s.length ? s[s.length - 1][0] : 0;
}

/** How much a past run looks like this one, 0..1: message length, effort dial, and how recent it is. */
function likeness(r: RunRecord, run: { chars: number; effort: string | null }, now: number): number {
  const len = Math.exp(-Math.abs(Math.log((r.chars + 20) / (run.chars + 20))));
  const effort = (r.effort ?? null) === (run.effort ?? null) ? 1 : 0.5;
  const age = Math.max(0, now - r.at);
  const recent = Math.pow(0.5, age / (30 * DAY));
  return len * effort * (0.25 + 0.75 * recent) * (r.ok ? 1 : 0.6);
}

/** The rule's guess: about as long again as it has run, between a third and three times that. */
export function ruleGuess(elapsedMs: number, typicalMs = 0): RunGuess {
  // Early on, "as long again" says almost nothing: lean on what such runs usually take, when that is known.
  const t = Math.max(elapsedMs, 1000);
  const mid = Math.max(t, typicalMs - elapsedMs > 0 ? Math.min(typicalMs - elapsedMs, 3 * t) : 0);
  return { remainingMs: Math.round(mid), lowMs: Math.round(t / 3), highMs: Math.round(Math.max(3 * t, mid)), basis: "rule", n: 0 };
}

/**
 * The time still to go for a run that has gone on for elapsedMs, from past runs (see the file's header). Pure:
 * history in, guess out.
 */
export function estimateRemaining(
  history: readonly RunRecord[],
  run: { kind: RunKind; elapsedMs: number; chars?: number; effort?: string | null; steps?: number; mode?: string },
  now = Date.now(),
): RunGuess {
  const t = Math.max(0, run.elapsedMs);
  const me = { chars: run.chars ?? 0, effort: run.effort ?? null };
  history = history.filter((r) => (r.mode ?? null) === (run.mode ?? null));
  const same = history.filter((r) => r.kind === run.kind);
  // Too few of its own kind: the others count too, at a quarter weight.
  const pool = same.length >= 5 ? same.map((r) => [r, 1] as const) : history.map((r) => [r, r.kind === run.kind ? 1 : 0.25] as const);
  const weighted = pool.map(([r, k]) => [r, k * likeness(r, me, now)] as const).filter(([, w]) => w > 0.02);
  const typical = weighted.length ? wQuantile(weighted.map(([r, w]) => [r.ms, w]), 0.5) : 0;
  const longer = weighted.filter(([r]) => r.ms > t);
  const wSum = longer.reduce((s, [, w]) => s + w, 0);
  const wSq = longer.reduce((s, [, w]) => s + w * w, 0);
  const nEff = wSq > 0 ? (wSum * wSum) / wSq : 0;
  if (nEff < 3) return ruleGuess(t, typical);
  const left: Array<[number, number]> = longer.map(([r, w]) => [r.ms - t, w]);
  let mid = wQuantile(left, 0.5);
  let low = wQuantile(left, 0.25);
  let high = wQuantile(left, 0.75);
  // The pace: commands done so far against how many such runs did in all.
  const k = run.steps ?? 0;
  if (k >= 2 && t > 0) {
    const stepsOf = longer.filter(([r]) => r.steps > 0).map(([r, w]) => [r.steps, w] as [number, number]);
    if (stepsOf.length >= 3) {
      const total = wQuantile(stepsOf, 0.5);
      if (total > k) {
        const byPace = (t / k) * (total - k);
        const blended = Math.sqrt(Math.max(1, mid) * Math.max(1, byPace));
        const f = blended / Math.max(1, mid);
        mid = blended; low *= f; high *= f;
      }
    }
  }
  return { remainingMs: Math.round(mid), lowMs: Math.round(Math.min(low, mid)), highMs: Math.round(Math.max(high, mid)), basis: "history", n: longer.length };
}

const KEEP = 2000;

/** The live runs and the history of finished ones. One per process (sharedRunClock). */
export class RunClock {
  private live = new Map<number, LiveRun>();
  private nextId = 1;
  private history: RunRecord[] | null = null;
  constructor(private readonly file: string | null) {}

  /** A run starts. Returns its id, for end(). */
  begin(r: { kind: RunKind; label?: string; chars?: number; effort?: unknown; at?: number; mode?: string }): number {
    const id = this.nextId++;
    const effort = r.effort === undefined || r.effort === null || r.effort === "" ? null : String(r.effort).slice(0, 20);
    this.live.set(id, { id, kind: String(r.kind).slice(0, 30), label: String(r.label ?? "").slice(0, 120), startedAt: r.at ?? Date.now(), chars: Math.max(0, Math.round(r.chars ?? 0)), effort, steps: 0, ...(r.mode ? { mode: r.mode } : {}) });
    return id;
  }
  /** Every live run did one more command (bun-commands.ts calls this as each command starts). */
  step(): void { for (const r of this.live.values()) r.steps++; }
  /** A run ended: it leaves the live list and is written down (unless it was too short to matter). `mode` null: it began as a team mode's, but one AI answered. */
  end(id: number | undefined, ok = true, at = Date.now(), mode?: null): RunRecord | null {
    if (id === undefined) return null;
    const r = this.live.get(id);
    if (!r) return null;
    this.live.delete(id);
    const rec: RunRecord = { kind: r.kind, ms: Math.max(0, at - r.startedAt), chars: r.chars, effort: r.effort, steps: r.steps, ok, at, ...(r.mode && mode !== null ? { mode: r.mode } : {}) };
    this.add(rec);
    return rec;
  }
  /** Ends a run without writing it down: the AI did not run, so its time says nothing about the next one. */
  forget(id: number | undefined): void { if (id !== undefined) this.live.delete(id); }
  /** Adds a finished run to the history (and the file). */
  add(rec: RunRecord): void {
    const h = this.load();
    h.push(rec);
    if (h.length > KEEP) h.splice(0, h.length - KEEP);
    if (!this.file || process.env.NEUROCLAW_RUN_CLOCK === "0") return;
    try {
      mkdirSync(path.dirname(this.file), { recursive: true });
      appendFileSync(this.file, `${JSON.stringify(rec)}\n`);
      // Keep the file to the last KEEP runs (rewritten now and then, not on every run).
      if (h.length === KEEP && Math.random() < 0.02) writeFileSync(this.file, h.map((x) => JSON.stringify(x)).join("\n") + "\n");
    } catch { /* the history is a nicety: never fail a run for it */ }
  }
  /** The runs going on right now, oldest first, each with its elapsed time and guess. */
  running(now = Date.now()): Array<LiveRun & { elapsedMs: number; guess: RunGuess }> {
    const h = this.load();
    // A run that never said it ended (a crash) leaves the list after 90 days.
    for (const [k, v] of this.live) if (now - v.startedAt > 90 * DAY) this.live.delete(k);
    return [...this.live.values()].map((r) => {
      const elapsedMs = Math.max(0, now - r.startedAt);
      return { ...r, elapsedMs, guess: estimateRemaining(h, { kind: r.kind, elapsedMs, chars: r.chars, effort: r.effort, steps: r.steps, mode: r.mode }, now) };
    });
  }
  /** The finished runs this clock knows (oldest first). */
  past(): readonly RunRecord[] { return this.load(); }
  private load(): RunRecord[] {
    if (this.history) return this.history;
    this.history = [];
    if (this.file && existsSync(this.file)) {
      try {
        for (const line of readFileSync(this.file, "utf8").split("\n")) {
          if (!line.trim()) continue;
          try {
            const r = JSON.parse(line) as RunRecord;
            if (r && typeof r.ms === "number" && typeof r.kind === "string") this.history.push({ ...r, chars: r.chars ?? 0, effort: r.effort ?? null, steps: r.steps ?? 0, ok: r.ok !== false, at: r.at ?? 0 });
          } catch { /* a torn line */ }
        }
        if (this.history.length > KEEP) this.history = this.history.slice(-KEEP);
      } catch { /* unreadable: start empty */ }
    }
    return this.history;
  }
}

let shared: RunClock | null = null;
export function sharedRunClock(): RunClock {
  if (shared) return shared;
  let file: string | null = null;
  try { file = path.join(dataRoot(), "run-clock", "runs.jsonl"); } catch { file = null; }
  return (shared = new RunClock(file));
}
