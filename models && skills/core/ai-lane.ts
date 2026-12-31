/**
 * Which AI a piece of work is for. A hive agent's thinking runs inside
 * runAsAi(name, ...), and everything it awaits on the way to the open model
 * (the mesh, llm.js, open-brain.ts) can ask currentAi() without the name being
 * passed through every call. open-brain.ts uses it to gather the AIs that are
 * thinking at the same time into one batch (batch-decode.ts) and to say who is
 * writing right now (one thinking shape per AI).
 */
import { AsyncLocalStorage } from "node:async_hooks";

const lane = new AsyncLocalStorage<string>();

/** Run `fn` as the AI called `name`. */
export function runAsAi<T>(name: string, fn: () => T): T {
  return lane.run(name, fn);
}

/** The AI this work is for, or null for an ordinary chat turn. */
export function currentAi(): string | null {
  return lane.getStore() ?? null;
}

/** When the person asked, in ms since 1970. */
const waiting = new AsyncLocalStorage<number>();

/**
 * Run `fn` as an answer a person is sitting and waiting for (the chat page, the terminal chat, the pop-up).
 * open-brain.ts puts what it asks of the open model ahead of background work (hives, experts, the scheduler,
 * net skills being made), which steps aside and starts again afterwards.
 */
export function runForPerson<T>(fn: () => T): T {
  return waiting.run(waiting.getStore() ?? Date.now(), fn);
}

/** True while a person is waiting for this work. */
export function personWaiting(): boolean {
  return waiting.getStore() !== undefined;
}

/** How long the person has been waiting so far, in ms (0 when nobody is). */
export function personWaitedMs(): number {
  const since = waiting.getStore();
  return since === undefined ? 0 : Date.now() - since;
}

/** Run `fn` as work nobody waits for, also when it starts from a person's own turn (what follows on a reply): that turn's stop and time limit are not its own. */
export function runBehind<T>(fn: () => T): T {
  return limiting.run(undefined, () => stopping.exit(() => waiting.exit(fn)));
}

const stopping = new AsyncLocalStorage<AbortSignal>();

/** Run `fn` as work the person can stop (chat-stop.ts). Everything it awaits can ask stopSignal(). */
export function runStoppable<T>(signal: AbortSignal, fn: () => T): T {
  return stopping.run(signal, fn);
}

/** Aborted once the person stopped the reply this work is for; undefined for work nobody can stop. */
export function stopSignal(): AbortSignal | undefined {
  return stopping.getStore();
}

/** Calls `fn` once when the work running now is stopped (by the person, or at its time limit). Returns what to call when that no longer matters. */
export function whenStopped(fn: () => void): () => void {
  const signal = stopping.getStore();
  if (!signal) return () => undefined;
  if (signal.aborted) { fn(); return () => undefined; }
  signal.addEventListener("abort", fn, { once: true });
  return () => signal.removeEventListener("abort", fn);
}

/** The time limit of one turn ("Answer in" on the chat page). It may be moved while the turn runs. */
export interface TurnLimit {
  /** When the answer must be there (ms since 1970), or null: no limit. */
  readonly at: number | null;
  set(at: number | null): void;
  /** The whole answer is written: it is what the person gets when the limit passes while the turn is being rounded off. */
  answered(text: string): void;
}

const limiting = new AsyncLocalStorage<TurnLimit | undefined>();

/** Run `fn` as part of a turn with a time limit. Everything it awaits can ask turnLimit(). */
export function runWithLimit<T>(limit: TurnLimit, fn: () => T): T {
  return limiting.run(limit, fn);
}

/** The time limit of the turn this work is for; undefined for work that is no part of a turn. */
export function turnLimit(): TurnLimit | undefined {
  return limiting.getStore();
}

/** Time left before the turn's limit, in ms (below 0 once it passed). Infinity without a limit. */
export function limitLeftMs(): number {
  const at = limiting.getStore()?.at;
  return typeof at === "number" ? at - Date.now() : Infinity;
}

/** Run `fn` as learning a turn set off, not as part of its answer: it is not cut short by the answer's time limit. */
export function outsideLimit<T>(fn: () => T): T {
  return limiting.run(undefined, fn);
}
