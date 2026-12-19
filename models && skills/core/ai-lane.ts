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
