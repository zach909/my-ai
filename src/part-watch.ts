/**
 * Lets every part of the AI (system-parts.ts: memory, planner, critic, curiosity, hive ...) say how its work went, for
 * the review after every round (interface/workbench/round-review.ts), without any of them knowing about it.
 *
 * While watching is on, the methods of each part's objects are wrapped on the object itself: the call is passed on
 * unchanged, what it returns or throws is passed back unchanged, and one line goes to plugin_manager/observe.ts. Only calls
 * from outside a part count, not a part calling its own methods. Off (the default), nothing is wrapped at all.
 *
 * The runner, the language model and the pipeline are left out: their steps report one by one (plugin_manager/loop.ts).
 */
import { reportError, reportPart } from "../plugin_manager/observe.js";

/** Node and Bun both have it; the compiler is set to a library from before it. */
declare class WeakRef<T extends object> { constructor(target: T); deref(): T | undefined }

const STEPS_REPORT = new Set(["runner", "llm", "pipeline"]);
interface Watched { part: string; object: object; own: string[] }

let watching = false;
/** Held weakly: a system nobody uses any more is not kept alive by being watched. */
let known: Array<{ part: string; ref: WeakRef<object>; own: string[] }> = [];

function methodsOf(object: object): string[] {
  const names = new Set<string>();
  for (let p = Object.getPrototypeOf(object); p && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
    for (const [name, d] of Object.entries(Object.getOwnPropertyDescriptors(p))) if (name !== "constructor" && !name.startsWith("_") && typeof d.value === "function") names.add(name);
  }
  return [...names];
}

function wrap(w: Watched): void {
  let inside = false;
  for (const name of methodsOf(w.object)) {
    // What was put on the object itself (a replaced method) is its own business.
    if (Object.prototype.hasOwnProperty.call(w.object, name) || !Object.isExtensible(w.object)) continue;
    const was = (w.object as Record<string, (...a: unknown[]) => unknown>)[name];
    const watched = function (this: unknown, ...args: unknown[]): unknown {
      if (inside) return was.apply(this, args);
      const t0 = Date.now();
      inside = true;
      let out: unknown;
      try { out = was.apply(this, args); }
      catch (err) { reportError("core", w.part, err, Date.now() - t0); throw err; }
      finally { inside = false; }
      if (out instanceof Promise) out.then(() => reportPart({ kind: "core", id: w.part, ok: true, ms: Date.now() - t0 }), (err: unknown) => reportError("core", w.part, err, Date.now() - t0));
      else reportPart({ kind: "core", id: w.part, ok: true, ms: Date.now() - t0 });
      return out;
    };
    Object.defineProperty(w.object, name, { value: watched, configurable: true, writable: true, enumerable: false });
    w.own.push(name);
  }
}

/** The objects one part put on the system. Called as the system is built. */
export function partBuilt(part: string, objects: unknown[]): void {
  if (STEPS_REPORT.has(part)) return;
  for (const object of objects) {
    if (!object || typeof object !== "object" || [Object.prototype, null, Array.prototype, Map.prototype, Set.prototype].includes(Object.getPrototypeOf(object))) continue;
    if (known.some(k => k.ref.deref() === object)) continue;
    const entry = { part, ref: new WeakRef(object), own: [] as string[] };
    known.push(entry);
    if (watching) wrap({ part, object, own: entry.own });
  }
}

/** Start or stop watching, for the parts there are and those still to be built. */
export function watchParts(on: boolean): void {
  known = known.filter(k => k.ref.deref());
  if (on === watching) return;
  watching = on;
  for (const k of known) {
    const object = k.ref.deref();
    if (!object) continue;
    if (on) wrap({ part: k.part, object, own: k.own });
    else for (const name of k.own.splice(0)) delete (object as Record<string, unknown>)[name];
  }
}

/** The names of the parts that can be watched. */
export const watchableParts = (): string[] => [...new Set(known.filter(k => k.ref.deref()).map(k => k.part))];
