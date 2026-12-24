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

/** Run `fn` as work nobody waits for, also when it starts from a person's own turn (what follows on a reply). */
export function runBehind<T>(fn: () => T): T {
  return waiting.exit(fn);
}
