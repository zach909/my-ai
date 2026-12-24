/**
 * Where every part of NeuroClaw says how it went.
 *
 * A loop step, a tool plugin, a server address, a start-up job, a hook: each calls `reportPart` once when it has run.
 * With nobody listening that is one array check, so parts report whether or not anything learns. The round review
 * (interface/workbench/round-review.ts) is the listener: it puts what one message used into one round and reviews it.
 *
 * `inRound` lets the reviewer hold everything one message sets off together, across every await, without the loop
 * chains knowing how. Kept free of Node APIs, like loop.ts, so it runs anywhere the runner does.
 */

export type PartKind = 'step' | 'tool' | 'plugin' | 'agent' | 'skill' | 'command' | 'route' | 'job' | 'hook' | 'server' | 'core' | 'code';

export interface PartReport {
  kind: PartKind;
  id: string;
  ok: boolean;
  ms: number;
  /** What went wrong, in the part's own words. */
  detail?: string;
  /** The stack of the error, when there was one: it names the file, and so the plugin, that failed. */
  stack?: string;
  /** It was held or refused by a rule or a person. That is not the part failing. */
  held?: boolean;
}

type Listener = (r: PartReport) => void;
const listeners = new Set<Listener>();
let round: (<T>(source: string, request: string, run: () => Promise<T>) => Promise<T>) | null = null;

/** Hear every report. Returns the way to stop listening. */
export function onPart(fn: Listener): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }

/** Say how one run of a part went. Never throws: a reviewer that fails must not break what it reviews. */
export function reportPart(r: PartReport): void {
  if (!listeners.size) return;
  for (const fn of listeners) { try { fn(r); } catch { /* the part carries on */ } }
}

/** Report a part that threw. */
export function reportError(kind: PartKind, id: string, err: unknown, ms = 0): void {
  if (!listeners.size) return;
  const e = err instanceof Error ? err : null;
  reportPart({ kind, id, ok: false, ms, detail: e ? e.message : String(err), stack: e?.stack });
}

/** The reviewer's way to hold one message together (null removes it). */
export function setRounds(fn: typeof round): void { round = fn; }

/** Run one message's work as a round. Without a reviewer it is just run. */
export function inRound<T>(source: string, request: string, run: () => Promise<T>): Promise<T> {
  return round ? round(source, request, run) : run();
}
