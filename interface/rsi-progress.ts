/**
 * The two RSI graphs and the goal on the Self-improvement page (Zach, 2026-12-29: "Add one graph for how much better
 * it is at making itself better, and one thing about how good it is").
 *
 *   Better at making itself better: of its last WINDOW tries at improving itself, the share that really did (the try
 *     passed every check and was kept). Rising means it is getting better at it; the first window is the start.
 *   How good it is: the average of its last EXAM_WINDOW capability exams (scripts/capability-exam.mjs, new random
 *     questions every time), in percent. An exam that crashed is not a score and is left out.
 *   Goal: the exam score the person wants it to reach, with their own words for it. It sizes the RSI icon's wave and
 *     bubble and is the dashed line on the second graph. It does not change how the loop judges a try. Until someone
 *     sets one it is the bar the loop already has to pass.
 *
 * Tries come from extension-builder/rsi-history.jsonl (every try, scripts/rsi-history.mjs), the scoreboard and the
 * drill history (tries from before that file existed), and daily-improvement/log.jsonl. Nothing is made up.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Ledgers } from './self-improvement-data.js';

export const WINDOW = 20;
export const EXAM_WINDOW = 10;
const MAX_POINTS = 240;

export interface RsiTry { at: string; kind: 'experiment' | 'drill' | 'daily'; name: string; kept: boolean; exam?: number }
export interface RsiPoint { n: number; at: string; percent: number }
export interface RsiGoal { text: string; target: number; set: boolean }

interface OldAttempt { at?: unknown; ok?: unknown; score?: unknown; runnerOk?: unknown; rewarded?: unknown; improved?: unknown; examScore?: unknown; examPassed?: unknown; examFailureReason?: unknown }

const isScore = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
const isDate = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v));
const round1 = (n: number): number => Math.round(n * 10) / 10;

/** A JSON-lines text as objects; a broken line (a write cut short) is skipped. */
export function jsonLines(text: string): Array<Record<string, unknown>> {
  return text.split('\n').flatMap((line) => {
    if (!line.trim()) return [];
    try {
      const v: unknown = JSON.parse(line);
      return v && typeof v === 'object' ? [v as Record<string, unknown>] : [];
    } catch { return []; }
  });
}

/** Every try at improving itself, oldest first, each counted once. */
export function rsiTries(ledgers: Ledgers, log: Array<Record<string, unknown>>, daily: Array<Record<string, unknown>>): RsiTry[] {
  const tries = new Map<string, RsiTry>();
  const add = (t: RsiTry) => { const key = `${t.kind}|${t.name}|${t.at}`; if (!tries.has(key)) tries.set(key, t); };
  for (const e of log) {
    if (!isDate(e.at) || (e.kind !== 'experiment' && e.kind !== 'drill') || typeof e.name !== 'string') continue;
    add({ at: e.at, kind: e.kind, name: e.name, kept: e.kept === true, ...(isScore(e.exam) ? { exam: e.exam } : {}) });
  }
  for (const [name, target] of Object.entries(ledgers.scoreboard.targets ?? {})) {
    let best = 0; // older attempts did not write down whether they were kept: replay the judge's rule
    for (const a of (Array.isArray(target?.history) ? target.history : []) as OldAttempt[]) {
      const passed = a.ok === true && a.runnerOk === true && a.examPassed !== false && isScore(a.score) && a.score > best;
      const kept = typeof a.rewarded === 'boolean' ? a.rewarded : passed;
      if (kept && isScore(a.score)) best = Math.max(best, a.score);
      if (isDate(a.at)) add({ at: a.at, kind: 'experiment', name, kept, ...(isScore(a.examScore) && !a.examFailureReason ? { exam: a.examScore } : {}) });
    }
  }
  for (const [name, skill] of Object.entries(ledgers.drills.skills ?? {})) {
    for (const a of (Array.isArray(skill?.history) ? skill.history : []) as OldAttempt[]) {
      if (isDate(a.at)) add({ at: a.at, kind: 'drill', name, kept: a.ok === true && a.improved === true });
    }
  }
  for (const d of daily) {
    // "2026-12-23", or a 6-hour slot such as "2026-12-23T06" (slotOf in scripts/daily-improve.mjs).
    const at = typeof d.date === 'string' && /T\d\d$/.test(d.date) ? `${d.date}:00:00Z` : d.date;
    if (isDate(at)) add({ at, kind: 'daily', name: String(d.page ?? 'daily improvement'), kept: d.kept === true });
  }
  return [...tries.values()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/** At most MAX_POINTS of them, evenly picked, the first and last always among them. */
function thin(points: RsiPoint[]): RsiPoint[] {
  if (points.length <= MAX_POINTS) return points;
  return Array.from({ length: MAX_POINTS }, (_, i) => points[Math.round((i * (points.length - 1)) / (MAX_POINTS - 1))]);
}

export function rsiProgress(tries: RsiTry[]) {
  const kept: RsiPoint[] = [];
  let inWindow = 0;
  tries.forEach((t, i) => {
    if (t.kept) inWindow++;
    if (i >= WINDOW && tries[i - WINDOW].kept) inWindow--;
    if (i >= WINDOW - 1) kept.push({ n: i + 1, at: t.at, percent: round1((inWindow / WINDOW) * 100) });
  });
  const exams = tries.filter((t): t is RsiTry & { exam: number } => t.exam !== undefined);
  const good = exams.map((t, i): RsiPoint => {
    const last = exams.slice(Math.max(0, i + 1 - EXAM_WINDOW), i + 1);
    return { n: i + 1, at: t.at, percent: round1((last.reduce((s, x) => s + x.exam, 0) / last.length) * 100) };
  });
  const start = kept[0]?.percent ?? null;
  const now = kept[kept.length - 1]?.percent ?? null;
  return {
    better: {
      window: WINDOW,
      tries: tries.length,
      kept: tries.filter((t) => t.kept).length,
      start,
      now,
      // Two windows that share no try, or there is nothing to compare yet.
      change: start !== null && now !== null && tries.length >= 2 * WINDOW ? round1(now - start) : null,
      triesToCompare: Math.max(0, 2 * WINDOW - tries.length),
      points: thin(kept),
    },
    good: { window: EXAM_WINDOW, exams: exams.length, now: good[good.length - 1]?.percent ?? null, points: thin(good) },
  };
}

/** The bar a try's exam already has to pass, in percent (EXAM_PASS_THRESHOLD in scripts/self-improve.mjs). */
export function examBar(env: Record<string, string | undefined> = process.env): number {
  const bar = Number(env.NEUROCLAW_EXAM_PASS_THRESHOLD) || 0.15;
  return Math.min(100, Math.max(1, Math.round(bar * 100)));
}

export function readGoal(file: string, bar = examBar()): RsiGoal {
  try {
    const g = JSON.parse(readFileSync(file, 'utf8')) as { text?: unknown; target?: unknown };
    if (typeof g.target === 'number' && g.target >= 1 && g.target <= 100) return { text: typeof g.text === 'string' ? g.text : '', target: g.target, set: true };
  } catch { /* none set yet */ }
  return { text: '', target: bar, set: false };
}

/** Saves the goal; null when it is not a whole number from 1 to 100 with at most 200 characters of words. */
export function saveGoal(file: string, input: { text?: unknown; target?: unknown } | null | undefined): RsiGoal | null {
  const target = input?.target;
  const text = input?.text ?? '';
  if (typeof target !== 'number' || !Number.isInteger(target) || target < 1 || target > 100) return null;
  if (typeof text !== 'string' || text.length > 200) return null;
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ text: text.trim(), target })}\n`, 'utf8');
  return { text: text.trim(), target, set: true };
}

/** A repo file's JSON lines, or none when it is not there. */
export function readJsonLines(file: string): Array<Record<string, unknown>> {
  try { return existsSync(file) ? jsonLines(readFileSync(file, 'utf8')) : []; } catch { return []; }
}
