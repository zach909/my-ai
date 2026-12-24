/**
 * kind: "loop" -- the AI runner as a series of plugins.
 *
 * Answering a message used to be two long hard-coded functions: the runner's
 * `generate()` (interface/runner.ts: hear it, read the intent, let a tool
 * plugin take it, route it, write the reply, remember it) and the brain's
 * `generate()` (models && skills/llm.js: THORNS, embedding, the mesh pass, RLM,
 * the open model or the Zip Loop, value feedback, review, memory). Every step of
 * both is now a `LoopPlugin` in the one `PluginHub`, and a `LoopChain` runs
 * them in order. A step can be listed, turned off, replaced by another plugin
 * with the same id, or joined by a new one at any position, without editing
 * either function.
 *
 * How a chain runs one turn:
 *   1. "step" plugins run in `order` until one of them sets `turn.answer`.
 *      The rest of the steps are skipped (a tool plugin that answered means
 *      no model call, exactly as before).
 *   2. "after" plugins then all run, in order, and may read or change the
 *      answer (the brain's confidence line, memory grounding, ...).
 *   A plugin that throws stops the chain and the error goes to the caller,
 *   the same as an exception in the old inline code.
 *
 * Off switches: `NEUROCLAW_LOOP_OFF=id,id` (read when a chain is made) and
 * `setEnabled()` at run time. A `required` plugin (the one that always writes a
 * reply) cannot be turned off, so a chain can never answer nothing because of a
 * switch. Kept free of Node APIs so it runs anywhere the runner does.
 */

import type { HubPlugin, PluginHub } from "./kinds.js";
import { inRound, reportError, reportPart } from "./observe.js";

export type LoopPhase = "step" | "after";

/** One turn going through a chain: the chain's own state, plus the answer once a plugin gives one. */
export interface LoopTurn<S> {
  /** What the chain's plugins share: the message, the dials, what earlier steps found. */
  readonly state: S;
  /** The reply. Setting it during the "step" phase ends that phase. */
  answer: string | null;
  /** Which plugin set the answer first. */
  answeredBy: string | null;
  /** Each plugin that ran, how long it took, and whether it answered. */
  readonly trace: LoopTraceEntry[];
}

export interface LoopTraceEntry {
  id: string;
  ms: number;
  answered?: boolean;
}

export interface LoopPlugin<S = any> extends HubPlugin {
  readonly kind: "loop";
  /** Which chain this plugin belongs to ("runner", "brain", ...). One hub can hold several chains. */
  readonly chain: string;
  /** Position in the chain: lower runs first. Built-in steps are spaced by 10 so a new plugin can go between two. */
  readonly order: number;
  /** "step" (default) or "after". */
  readonly phase?: LoopPhase;
  /** One line a person can read: what this step does. */
  readonly description: string;
  /** The step that always writes a reply. Cannot be turned off. */
  readonly required?: boolean;
  /** Does the step's work for one turn. Absent for a plugin that only does work on activate (a boot step). */
  run?(turn: LoopTurn<S>): Promise<void> | void;
}

export interface LoopPluginInfo {
  id: string;
  name: string;
  chain: string;
  order: number;
  phase: LoopPhase;
  description: string;
  required: boolean;
  enabled: boolean;
}

/** The ids in NEUROCLAW_LOOP_OFF, e.g. "runner.chooser,brain.review". */
export function loopOffFromEnv(value: string | undefined = typeof process !== "undefined" ? process.env?.NEUROCLAW_LOOP_OFF : undefined): string[] {
  return String(value ?? "").split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
}

/**
 * A learner that may switch optional steps off for one turn, to find out whether the AI does better without them
 * (interface/workbench/learnables.ts, NEUROCLAW_SELF_LEARN=on). It only ever sees steps that are switched on and not
 * required: a step a person turned off stays off, and the step that writes the reply always runs.
 */
export interface LoopLearner {
  begin(chain: string): unknown;
  /** Whether this optional, switched-on step runs this turn. */
  use(token: unknown, id: string, description: string): boolean;
  end(token: unknown, turn: LoopTurn<unknown> | null, error?: unknown): void;
}
let learner: LoopLearner | null = null;
/** Install (or remove, with null) the learner every chain asks. */
export function setLoopLearner(l: LoopLearner | null): void { learner = l; }

export function isLoopPlugin(p: HubPlugin): p is LoopPlugin {
  return p.kind === "loop" && typeof (p as LoopPlugin).chain === "string";
}

export class LoopChain<S> {
  private readonly off = new Set<string>();

  constructor(readonly hub: PluginHub, readonly chain: string, off: Iterable<string> = loopOffFromEnv()) {
    for (const id of off) this.off.add(id);
  }

  /** Add a plugin to this chain. A plugin with the same id replaces the old one. */
  async use(plugin: Omit<LoopPlugin<S>, "kind" | "chain"> & { kind?: "loop"; chain?: string }): Promise<LoopPlugin<S>> {
    const full = { ...plugin, kind: "loop", chain: this.chain } as LoopPlugin<S>;
    if (this.hub.get("loop", full.id)) await this.hub.unregister("loop", full.id);
    return this.hub.register(full);
  }

  /** Same as use(), for building a chain in a constructor: replacing needs the async path, adding does not. */
  add(plugin: Omit<LoopPlugin<S>, "kind" | "chain">): LoopPlugin<S> {
    return this.hub.register({ ...plugin, kind: "loop", chain: this.chain } as LoopPlugin<S>);
  }

  async remove(id: string): Promise<boolean> {
    const p = this.hub.get("loop", id);
    if (!p || !isLoopPlugin(p) || p.chain !== this.chain) return false;
    if (p.required) throw new Error(`"${id}" writes the reply and cannot be removed; replace it with use() instead.`);
    return this.hub.unregister("loop", id);
  }

  /** This chain's plugins, in the order they run (steps, then after-steps). */
  plugins(): LoopPlugin<S>[] {
    const mine = this.hub.list("loop").filter(isLoopPlugin).filter(p => p.chain === this.chain) as LoopPlugin<S>[];
    const rank = (p: LoopPlugin<S>) => (p.phase === "after" ? 1 : 0);
    return mine.sort((a, b) => rank(a) - rank(b) || a.order - b.order || a.id.localeCompare(b.id));
  }

  isEnabled(id: string): boolean {
    const p = this.hub.get("loop", id) as LoopPlugin<S> | undefined;
    if (p?.required) return true;
    return !this.off.has(id);
  }

  /** Turn a plugin on or off. Returns false (and changes nothing) for a required plugin turned off or an unknown id. */
  setEnabled(id: string, on: boolean): boolean {
    const p = this.hub.get("loop", id) as LoopPlugin<S> | undefined;
    if (!p || !isLoopPlugin(p) || p.chain !== this.chain) return false;
    if (!on && p.required) return false;
    if (on) this.off.delete(id);
    else this.off.add(id);
    return true;
  }

  /** Ids of this chain's plugins that are switched off. */
  offIds(): string[] {
    const mine = new Set(this.plugins().map(p => p.id));
    return [...this.off].filter(id => mine.has(id));
  }

  describe(): LoopPluginInfo[] {
    return this.plugins().map(p => ({
      id: p.id,
      name: p.name,
      chain: p.chain,
      order: p.order,
      phase: p.phase ?? "step",
      description: p.description,
      required: !!p.required,
      enabled: this.isEnabled(p.id),
    }));
  }

  /** Activates every enabled plugin of this chain (boot steps do their work here). Failures are returned, not thrown. */
  async activate(): Promise<{ id: string; error: string }[]> {
    const failures: { id: string; error: string }[] = [];
    for (const p of this.plugins()) {
      if (!this.isEnabled(p.id)) continue;
      try {
        await this.hub.activate("loop", p.id);
      } catch (err) {
        failures.push({ id: p.id, error: err instanceof Error ? err.message : String(err) });
      }
    }
    return failures;
  }

  /** Runs one turn through the chain. */
  async run(state: S): Promise<LoopTurn<S>> {
    // One message is one round for the reviewer (observe.ts); a chain inside another chain joins the round already open.
    const asked = (state as { request?: unknown; prompt?: unknown } | null) ?? {};
    return inRound(this.chain, String(asked.request ?? asked.prompt ?? ""), () => this.runSteps(state));
  }

  private async runSteps(state: S): Promise<LoopTurn<S>> {
    const turn: LoopTurn<S> = { state, answer: null, answeredBy: null, trace: [] };
    const l = learner;
    const token = l ? l.begin(this.chain) : null;
    try {
      for (const p of this.plugins()) {
        if (!p.run || !this.isEnabled(p.id)) continue;
        const after = p.phase === "after";
        if (!after && turn.answer !== null) continue;
        if (l && !p.required && !l.use(token, p.id, p.description)) continue;
        const hadAnswer = turn.answer !== null;
        const t0 = Date.now();
        try { await p.run(turn); } catch (err) { reportError("step", p.id, err, Date.now() - t0); throw err; }
        reportPart({ kind: "step", id: p.id, ok: true, ms: Date.now() - t0 });
        const answered = !hadAnswer && turn.answer !== null;
        if (answered && turn.answeredBy === null) turn.answeredBy = p.id;
        turn.trace.push({ id: p.id, ms: Date.now() - t0, ...(answered ? { answered: true } : {}) });
      }
    } catch (err) {
      if (l) l.end(token, null, err);
      throw err;
    }
    if (l) l.end(token, turn as LoopTurn<unknown>);
    return turn;
  }
}
