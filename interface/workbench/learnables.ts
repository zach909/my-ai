/**
 * Self-learning for everything (Zach, Dec 19: "Self-learning everything, not just skills. Plugins, everything").
 *
 * self-learn.ts teaches the AI its own plugins, prompting skills and net skills. This is the same loop for every other
 * part of NeuroClaw that has a value it could learn: any part registers a LEARNABLE (a dial, a made tool's text, a
 * loop step being on or off, a setting) and reads its value with learned(id) while a task runs. Then:
 *
 *   1. Every task is scored the same way (it ended in an answer with at most one failed step, or the owner's thumbs),
 *      with a cost (how many tool steps it took). Each learnable the task read gets the score.
 *   2. When a learnable is doing badly (or every EXPLORE_EVERY uses, to look for something better), its own propose()
 *      suggests a new value from what went wrong: a rule (more steps after running out of steps), or the model
 *      rewriting a text from the failures.
 *   3. The new value is tried SIDE BY SIDE with the current one: they take turns on the tasks that read it. After
 *      AB_MIN tasks each, the new value is kept only if it did strictly better (more tasks worked, or as many with a
 *      COST_GAIN smaller cost). Otherwise it is thrown away and the current value stays. Nothing is ever kept because
 *      it is new.
 *
 * Built in (registered by learnBuiltins): the tool loop's step limit for tasks the owner did not set one for, and
 * every template tool the AI made (its text). Every tool and every plugin is also learned as a ROUTE: which tool or
 * plugin worked for which kind of request (by the request's words), which turns into a line of guidance once there
 * is enough evidence (ROUTE_MIN uses, mostly working or mostly failing).
 *
 * A learnable's value is checked by its own check() every time it changes; text is held to the same protected words
 * as every self-editing tool, so no learnable can touch permissions, approvals, secrets, safety or the measurement.
 * The owner can freeze any learnable (it then keeps its value and is not tried) or reset it, at /api/self-learn.
 *
 * Off unless NEUROCLAW_SELF_LEARN=on (learned() then returns the fallback, untouched). Node built-ins and this
 * repository's own modules only.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from '../../models && skills/core/atomic-write.js';
import { workbenchRoot } from './paths.js';
import { PROTECTED_WORDS } from './extensions.js';
import type { LoopModel, LoopResult } from './tool-loop.js';

export const AB_MIN = 4;
export const WEAK_AFTER = 5;
export const WEAK_RATE = 0.8;
export const EXPLORE_EVERY = 20;
export const COST_GAIN = 0.8;
export const ROUTE_MIN = 3;
const MAX_FAILS = 8;

const on = (env: NodeJS.ProcessEnv = process.env) => /^(1|on|true|yes)$/i.test((env.NEUROCLAW_SELF_LEARN ?? '').trim());

export interface Evidence<T> { value: T; uses: number; ok: number; cost: number; fails: Array<{ prompt: string; detail: string }> }
export interface Learnable<T = unknown> {
  id: string;
  /** What kind of part it is (dial, tool, loop-step, setting ...), for the owner's page. */
  kind: string;
  about: string;
  initial: T;
  /** The value cleaned, or a throw when it is not allowed. */
  check(v: unknown): T;
  /** A new value to try, from what went wrong; null for none. */
  propose?(ev: Evidence<T>, model: LoopModel | null): Promise<T | null> | T | null;
  /** False when only whether tasks worked counts, not how many steps they took (default true). */
  costMatters?: boolean;
  /** Called when the kept value changes (to save it where the part keeps it). */
  onKeep?(v: T): void;
}

interface Counts { uses: number; ok: number; cost: number }
export interface LearnState {
  value: unknown; uses: number; ok: number; cost: number; frozen?: boolean; sinceDecision: number;
  candidate?: { value: unknown; uses: number; ok: number; cost: number; base: Counts; why: string };
  fails: Array<{ prompt: string; detail: string }>;
  history: Array<{ at: string; from: unknown; to: unknown; why: string }>;
}
export interface RouteStat { uses: number; ok: number }
export interface LearnFile { items: Record<string, LearnState>; routes: Record<string, Record<string, RouteStat>>; last?: { used: Array<[string, 'value' | 'candidate']>; success: boolean; cost: number } }

export class LearnableStore {
  readonly file: string;
  constructor(dataDir?: string) { this.file = path.join(workbenchRoot(dataDir), 'learnables.json'); }
  read(): LearnFile { try { const v = JSON.parse(readFileSync(this.file, 'utf8')); return { items: v.items ?? {}, routes: v.routes ?? {}, ...(v.last ? { last: v.last } : {}) }; } catch { return { items: {}, routes: {} }; } }
  update<T>(fn: (f: LearnFile) => T): T { const f = this.read(); const out = fn(f); writeJsonAtomic(this.file, f); return out; }
}

const registry = new Map<string, Learnable>();
export function registerLearnable<T>(l: Learnable<T>): void { registry.set(l.id, l as Learnable); }
export function unregisterLearnable(id: string): void { registry.delete(id); }
export const learnables = (): Learnable[] => [...registry.values()];

// ── the task scope: which learnables a task read, and which value each got ──

interface Scope { prompt: string; used: Map<string, 'value' | 'candidate'> }
const scope = new AsyncLocalStorage<Scope>();
let storeFor: () => LearnableStore = () => new LearnableStore();
/** Tests point the learnables at their own folder. */
export function useLearnableStore(make: () => LearnableStore): void { storeFor = make; }

/** Run one task with learning: every learned() read inside it is scored by how the task goes. */
export function learnScope<T>(prompt: string, fn: () => T): { result: T; used: () => Map<string, 'value' | 'candidate'> } {
  const s: Scope = { prompt, used: new Map() };
  return { result: scope.run(s, fn), used: () => s.used };
}

/** The value one task gets: the kept one, or the one on trial when it is its turn. Records the choice in `used`. */
function pick<T>(l: Learnable<T>, used: Map<string, 'value' | 'candidate'> | undefined): T {
  const st = storeFor().read().items[l.id];
  let value: T = l.initial, which: 'value' | 'candidate' = 'value';
  try {
    if (st && !st.frozen && st.candidate && st.candidate.uses <= st.candidate.base.uses) { value = l.check(st.candidate.value); which = 'candidate'; }
    else if (st) value = l.check(st.value);
  } catch { value = l.initial; which = 'value'; }
  used?.set(l.id, which);
  return value;
}

/** A learnable's value for this task: the kept one, or the one on trial when it is its turn. The fallback when learning is off. */
export function learned<T>(id: string, fallback: T, env?: NodeJS.ProcessEnv): T {
  const l = registry.get(id) as Learnable<T> | undefined;
  if (!on(env) || !l) return fallback;
  return pick(l, scope.getStore()?.used);
}

// ── after a task ──

/** One kind of request, by its words (for routes). */
export const requestWords = (prompt: string): string[] => [...new Set(prompt.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 3 && !STOP.has(w)))].slice(0, 12);
const STOP = new Set(['this', 'that', 'with', 'from', 'what', 'when', 'have', 'there', 'their', 'about', 'please', 'could', 'would', 'should', 'make', 'into', 'your', 'them', 'then', 'than', 'they', 'will', 'just', 'also', 'some', 'like', 'want']);

/** The route a tool step counts for: the tool, or the plugin use_plugin called. */
export const routeOf = (s: { tool: string; arguments: unknown }): string => s.tool === 'use_plugin' && s.arguments && typeof (s.arguments as Record<string, unknown>).plugin === 'string' ? `plugin:${String((s.arguments as Record<string, unknown>).plugin).toLowerCase()}` : s.tool;

const better = (a: Counts, b: Counts, costMatters = true): boolean => {
  const ra = a.ok / Math.max(1, a.uses), rb = b.ok / Math.max(1, b.uses);
  if (ra !== rb || !costMatters) return ra > rb;
  return a.cost / Math.max(1, a.uses) < COST_GAIN * (b.cost / Math.max(1, b.uses));
};

/** Score one task for every learnable it read, decide side-by-side trials, and look for new values. Returns log lines. */
export async function settle(prompt: string, used: Map<string, 'value' | 'candidate'>, r: Pick<LoopResult, 'steps' | 'stoppedBy'>, success: boolean, model: LoopModel | null, env?: NodeJS.ProcessEnv): Promise<string[]> {
  if (!on(env)) return [];
  const store = storeFor();
  const out: string[] = [];
  const cost = r.steps.length;
  const detail = `ended by ${r.stoppedBy} after ${r.steps.length} steps (${r.steps.filter(s => !s.ok).length} failed)`;
  const toPropose: string[] = [];
  store.update(f => {
    // routes: every tool and plugin, by the request's words
    const words = requestWords(prompt);
    const perRoute = new Map<string, boolean>();
    for (const s of r.steps) { const route = routeOf(s); perRoute.set(route, (perRoute.get(route) ?? true) && s.ok); }
    for (const [route, stepsOk] of perRoute) {
      const byWord = f.routes[route] ??= {};
      for (const w of words) { const st = byWord[w] ??= { uses: 0, ok: 0 }; st.uses++; if (stepsOk && success) st.ok++; }
      if (Object.keys(byWord).length > 400) for (const k of Object.keys(byWord).sort((a, b) => byWord[a].uses - byWord[b].uses).slice(0, 100)) delete byWord[k];
    }
    f.last = { used: [...used.entries()], success, cost };
    for (const [id, which] of used) {
      const l = registry.get(id);
      if (!l) continue;
      const st = f.items[id] ??= { value: l.initial, uses: 0, ok: 0, cost: 0, sinceDecision: 0, fails: [], history: [] };
      if (st.frozen) continue;
      if (!success) { st.fails.push({ prompt: prompt.slice(0, 300), detail }); st.fails = st.fails.slice(-MAX_FAILS); }
      const c = st.candidate;
      if (which === 'candidate' && c) { c.uses++; c.cost += cost; if (success) c.ok++; }
      else { st.uses++; st.cost += cost; if (success) st.ok++; st.sinceDecision++; if (c) { c.base.uses++; c.base.cost += cost; if (success) c.base.ok++; } }
      if (c && c.uses >= AB_MIN && c.base.uses >= AB_MIN) {
        if (better(c, c.base, l.costMatters !== false)) {
          st.history.push({ at: new Date().toISOString(), from: st.value, to: c.value, why: `${c.why}; did better (${c.ok}/${c.uses} vs ${c.base.ok}/${c.base.uses})` });
          st.history = st.history.slice(-10);
          st.value = c.value; st.uses = c.uses; st.ok = c.ok; st.cost = c.cost; st.fails = [];
          try { l.onKeep?.(l.check(c.value)); } catch { /* the part keeps its own copy best effort */ }
          out.push(`${l.kind} ${id}: kept the new value (${c.ok}/${c.uses} worked vs ${c.base.ok}/${c.base.uses})`);
        } else out.push(`${l.kind} ${id}: kept its value; the new one did not do better (${c.ok}/${c.uses} vs ${c.base.ok}/${c.base.uses})`);
        delete st.candidate;
        st.sinceDecision = 0;
      }
      const weak = st.sinceDecision >= WEAK_AFTER && st.ok / Math.max(1, st.uses) < WEAK_RATE;
      if (!st.candidate && l.propose && (weak || st.sinceDecision >= EXPLORE_EVERY)) toPropose.push(id);
    }
  });
  for (const id of toPropose) {
    const l = registry.get(id)!;
    const st = store.read().items[id];
    if (!st || st.candidate) continue;
    let value: unknown = null;
    try {
      const cur = l.check(st.value);
      const v = await l.propose!({ value: cur, uses: st.uses, ok: st.ok, cost: st.cost, fails: st.fails }, model);
      if (v !== null && v !== undefined) { value = l.check(v); if (JSON.stringify(value) === JSON.stringify(cur)) value = null; }
    } catch { value = null; }
    if (value === null) { store.update(f => { const s = f.items[id]; if (s) s.sinceDecision = 0; }); continue; }
    const why = st.sinceDecision >= EXPLORE_EVERY && st.ok / Math.max(1, st.uses) >= WEAK_RATE ? 'looking for better' : `${st.ok} of ${st.uses} had worked`;
    store.update(f => { const s = f.items[id]; if (s && !s.candidate) s.candidate = { value, uses: 0, ok: 0, cost: 0, base: { uses: 0, ok: 0, cost: 0 }, why }; });
    out.push(`${l.kind} ${id}: trying a new value beside the current one (${why})`);
  }
  return out;
}

/** The ids with saved evidence, also those whose part has not registered itself since the app started. */
export function storedLearnables(): string[] { return Object.keys(storeFor().read().items); }

/**
 * Put a value on trial now, instead of after WEAK_AFTER weak tasks: what the round review (round-review.ts) learned from
 * one round. The trial itself is the same as every other: side by side with the current value, AB_MIN tasks each,
 * kept only if strictly better. False when there is already a trial, the owner froze it, or the value is not allowed.
 */
export function proposeNow(id: string, value: unknown, why: string, env?: NodeJS.ProcessEnv): boolean {
  const l = registry.get(id);
  if (!on(env) || !l) return false;
  let next: unknown;
  try { next = l.check(value); } catch { return false; }
  return storeFor().update(f => {
    const st = f.items[id] ??= { value: l.initial, uses: 0, ok: 0, cost: 0, sinceDecision: 0, fails: [], history: [] };
    if (st.frozen || st.candidate || JSON.stringify(st.value) === JSON.stringify(next)) return false;
    st.candidate = { value: next, uses: 0, ok: 0, cost: 0, base: { uses: 0, ok: 0, cost: 0 }, why: why.slice(0, 200) };
    return true;
  });
}

/** Lines of guidance from the routes: tools and plugins that worked, or kept failing, for requests like this one. */
export function routeGuide(prompt: string, store: LearnableStore = storeFor()): string {
  const words = requestWords(prompt);
  if (!words.length) return '';
  const f = store.read();
  const good: string[] = [], bad: string[] = [];
  for (const [route, byWord] of Object.entries(f.routes)) {
    let uses = 0, ok = 0, most = 0;
    for (const w of words) { const s = byWord[w]; if (s) { uses += s.uses; ok += s.ok; most = Math.max(most, s.uses); } }
    if (most < ROUTE_MIN) continue;
    const rate = ok / uses;
    const name = route.startsWith('plugin:') ? `use_plugin with "${route.slice(7)}"` : route;
    if (rate >= 0.8) good.push(`${name} (${Math.round(rate * 100)}% worked)`);
    else if (rate <= 0.25) bad.push(`${name} (${Math.round(rate * 100)}% worked)`);
  }
  if (!good.length && !bad.length) return '';
  return [good.length ? `For requests like this, these have worked: ${good.slice(0, 4).join(', ')}.` : '', bad.length ? `These have usually not worked for requests like this: ${bad.slice(0, 4).join(', ')}.` : ''].filter(Boolean).join(' ');
}

// ── built-in learnables ──

export const clampInt = (lo: number, hi: number) => (v: unknown): number => { const n = Math.round(Number(v)); if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`a whole number from ${lo} to ${hi}`); return n; };

export function checkText(v: unknown, max = 4000): string {
  const t = String(v ?? '');
  if (!t.trim() || t.length > max) throw new Error('text: not empty, not too long');
  if (PROTECTED_WORDS.test(t)) throw new Error('may not touch permissions, approvals, secrets, safety or the measurement');
  return t;
}

/** The tool loop's step limit (for tasks the owner did not set one for): more steps after tasks ran out of them. */
export function stepsLearnable(initial: number): Learnable<number> {
  const check = clampInt(4, 40);
  return {
    id: 'dial:max_steps', kind: 'dial', about: 'How many tool steps a task may take before it must answer', initial: check(initial), check,
    propose(ev) {
      const ranOut = ev.fails.filter(f => /ended by max-steps|ended by repeat/.test(f.detail)).length;
      if (ranOut >= 2) return Math.min(40, ev.value + 4);
      if (ev.ok / Math.max(1, ev.uses) >= WEAK_RATE && ev.cost / Math.max(1, ev.uses) < ev.value / 3) return Math.max(4, ev.value - 2);
      return null;
    },
  };
}

/** A template tool the AI made: its text, rewritten by the model from the tasks it did not help. */
export function templateLearnable(name: string, template: string, args: string[]): Learnable<string> {
  const places = (t: string) => [...t.matchAll(/\{\{\s*([a-z][a-z0-9_]{0,31})\s*\}\}/g)].map(m => m[1]);
  const check = (v: unknown): string => { const t = checkText(v); for (const p of places(t)) if (!args.includes(p)) throw new Error(`uses {{${p}}}, which is not an argument`); return t; };
  return {
    id: `tool:${name}`, kind: 'tool', about: `The text of the tool ${name} the AI made`, initial: check(template), check,
    async propose(ev, model) {
      if (!model || !ev.fails.length) return null;
      const a = await model([{ role: 'system', content: 'You improve the text template of a tool. Keep every {{argument}} place that is needed; use only these arguments: ' + args.join(', ') + '. Answer with only the new template.' }, { role: 'user', content: `The template:\n${ev.value}\n\nTasks where it did not help:\n${ev.fails.map(f => `- ${f.prompt} (${f.detail})`).join('\n')}` }], { maxTokens: 600 });
      return a.replace(/^```\w*\n?|```\s*$/g, '').trim() || null;
    },
  };
}

/** The owner's thumbs on the last task: moves one success for every learnable it read (routes are left as they were). */
export function learnablesFeedback(good: boolean, store: LearnableStore = storeFor()): string[] {
  return store.update(f => {
    const t = f.last;
    if (!t || t.success === good) return [];
    const d = good ? 1 : -1;
    for (const [id, which] of t.used) {
      const st = f.items[id];
      if (!st) continue;
      const c = which === 'candidate' ? st.candidate : null;
      if (c) c.ok = Math.max(0, Math.min(c.uses, c.ok + d));
      else { st.ok = Math.max(0, Math.min(st.uses, st.ok + d)); if (st.candidate) st.candidate.base.ok = Math.max(0, Math.min(st.candidate.base.uses, st.candidate.base.ok + d)); }
    }
    t.success = good;
    return t.used.map(([id]) => id);
  });
}

/** A made template tool's text filled with its arguments (the same rule as extensions.ts). */
export const fillTemplate = (tpl: string, args: Record<string, unknown>): string => tpl.replace(/\{\{\s*([a-z][a-z0-9_]{0,31})\s*\}\}/g, (_m, k: string) => String(args[k] ?? ''));

// ── loop steps (plugin_manager/loop.ts): each optional step of the runner and the brain learns whether to run ──

/**
 * A loop step as a learnable: on (as the owner left it) or off for a turn. Only turns with a real verdict count: a turn
 * that threw or wrote no reply is a failure at once; any other turn counts only when the owner rates the reply (a
 * thumbs up or down reaction, or POST /api/self-learn feedback). An unrated turn teaches nothing, so a slow step is
 * never dropped just for being slow: switching a step off is kept only if rated replies got strictly better without it.
 */
export function loopStepLearnable(id: string, description: string): Learnable<boolean> {
  return {
    id: `loop:${id}`, kind: 'loop step', about: description.slice(0, 200), initial: true, costMatters: false,
    check: (v) => { if (typeof v !== 'boolean') throw new Error('on or off'); return v; },
    propose: (ev) => !ev.value,
  };
}

interface LoopToken { chain: string; used: Map<string, 'value' | 'candidate'> }
const pendingTurns: Array<{ chain: string; used: Map<string, 'value' | 'candidate'>; at: number }> = [];
export const RATE_WITHIN_MS = 30 * 60_000;

/** The learner every loop chain asks (installed by the runner with NEUROCLAW_SELF_LEARN=on). */
export function loopLearner(env?: NodeJS.ProcessEnv): LoopLearnerShape {
  return {
    begin: (chain) => ({ chain, used: new Map() } as LoopToken),
    use(token, id, description) {
      if (!on(env)) return true;
      const lid = `loop:${id}`;
      if (!registry.has(lid)) registerLearnable(loopStepLearnable(id, description));
      return pick(registry.get(lid) as Learnable<boolean>, (token as LoopToken).used);
    },
    end(token, turn, error) {
      const t = token as LoopToken;
      if (!on(env) || !t.used.size) return;
      const failed = !!error || !turn || !String(turn.answer ?? '').trim();
      if (failed) { void settle(`(${t.chain} turn)`, t.used, { steps: [], stoppedBy: 'error' }, false, null, env).catch(() => undefined); return; }
      pendingTurns.push({ chain: t.chain, used: t.used, at: Date.now() });
      while (pendingTurns.length > 8) pendingTurns.shift();
    },
  };
}
/** The shape plugin_manager/loop.ts asks for (kept structural so this file does not load the plugin manager). */
export interface LoopLearnerShape { begin(chain: string): unknown; use(token: unknown, id: string, description: string): boolean; end(token: unknown, turn: { answer: string | null } | null, error?: unknown): void }

/** The owner rated the last reply: the loop turns that wrote it (the runner's and the brain's) are scored. */
export async function loopFeedback(good: boolean, env?: NodeJS.ProcessEnv): Promise<string[]> {
  const now = Date.now();
  const turns = pendingTurns.splice(0).filter(t => now - t.at <= RATE_WITHIN_MS);
  const lastAt = turns.length ? turns[turns.length - 1].at : 0;
  const out: string[] = [];
  for (const t of turns.filter(x => lastAt - x.at < 60_000)) out.push(...await settle(`(${t.chain} turn)`, t.used, { steps: [], stoppedBy: good ? 'answer' : 'error' }, good, null, env));
  return out;
}

// ── the agent tool harness itself (Zach: "self learning harness") ──

const GUIDE_LINE_MAX = 240, GUIDE_LINES_MAX = 12, NOTE_MAX = 200;
const oneLine = (v: unknown, max: number): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const ask = async (model: LoopModel, system: string, user: string): Promise<string> => (await model([{ role: 'system', content: system }, { role: 'user', content: user }], { maxTokens: 200 })).replace(/^```\w*\n?|```\s*$/g, '').trim();
const failList = (ev: Evidence<unknown>) => ev.fails.map(f => `- ${f.prompt} (${f.detail})`).join('\n') || '(none recorded)';

/** The harness's own extra guidance lines (after the agent guide): the model adds a line from the tasks that failed. */
export function guideLearnable(initial: string[]): Learnable<string[]> {
  const check = (v: unknown): string[] => {
    if (!Array.isArray(v)) throw new Error('a list of lines');
    const lines = v.map(x => oneLine(x, GUIDE_LINE_MAX)).filter(Boolean).slice(0, GUIDE_LINES_MAX);
    for (const l of lines) if (PROTECTED_WORDS.test(l)) throw new Error('may not touch permissions, approvals, secrets, safety or the measurement');
    return lines;
  };
  return {
    id: 'harness:guide', kind: 'harness', about: 'Extra lines of guidance the agent follows after its own guide', initial: check(initial), check,
    async propose(ev, model) {
      if (!model || !ev.fails.length) return null;
      const line = oneLine(await ask(model, 'You improve how an AI agent works. From the tasks that went wrong, write ONE short line of guidance (at most 30 words) that would have helped. Answer with only that line.', `Its guidance now:\n${ev.value.map(l => `- ${l}`).join('\n') || '(none)'}\n\nTasks that went wrong:\n${failList(ev)}`), GUIDE_LINE_MAX);
      return line ? [...ev.value, line].slice(-GUIDE_LINES_MAX) : null;
    },
  };
}

/** A note on one tool's description (how to call it well): written by the model after tasks where the tool failed. */
export function toolNoteLearnable(tool: string, initial: string): Learnable<string> {
  const check = (v: unknown): string => { const t = oneLine(v, NOTE_MAX); if (t && PROTECTED_WORDS.test(t)) throw new Error('may not touch permissions, approvals, secrets, safety or the measurement'); return t; };
  return {
    id: `harness:note:${tool}`, kind: 'harness', about: `A note on how to use the tool ${tool}`, initial: check(initial), check,
    async propose(ev, model) {
      if (!model || !ev.fails.length) return null;
      return oneLine(await ask(model, `Write ONE short note (at most 25 words) to add to the description of the tool "${tool}" so an AI agent calls it correctly. Answer with only the note.`, `The note now: ${ev.value || '(none)'}\n\nTasks where it went wrong:\n${failList(ev)}`), NOTE_MAX) || null;
    },
  };
}

/** How much of one tool result the model sees: more when tasks fail, less when they go well (cheaper). */
export function resultCharsLearnable(initial: number): Learnable<number> {
  const check = clampInt(1000, 40_000);
  return {
    id: 'harness:result_chars', kind: 'harness', about: 'How many characters of one tool result the model reads', initial: check(initial), check,
    propose: (ev) => ev.ok / Math.max(1, ev.uses) < WEAK_RATE ? Math.min(40_000, ev.value * 2) : Math.max(1000, Math.round(ev.value / 2)),
  };
}

/** Whether the feature net skills pick which tools to show, or every tool is shown. */
export function pickToolsLearnable(): Learnable<boolean> {
  return { id: 'harness:pick_tools', kind: 'harness', about: 'Show only the tools the feature skills woke (on) or every tool (off)', initial: true, check: (v) => { if (typeof v !== 'boolean') throw new Error('on or off'); return v; }, propose: (ev) => !ev.value };
}

/** The owner's switches for a learnable: freeze (keep its value, try nothing), unfreeze, reset (back to its first value). */
export function setLearnable(id: string, action: 'freeze' | 'unfreeze' | 'reset', store: LearnableStore = storeFor()): boolean {
  return store.update(f => {
    const st = f.items[id];
    if (!st) return false;
    if (action === 'reset') { const l = registry.get(id); delete f.items[id]; if (l) try { l.onKeep?.(l.initial); } catch { /* best effort */ } return true; }
    st.frozen = action === 'freeze';
    if (st.frozen) delete st.candidate;
    return true;
  });
}

export function learnablesSummary(store: LearnableStore = storeFor()) {
  const f = store.read();
  const items = learnables().map(l => {
    const st = f.items[l.id];
    return { id: l.id, kind: l.kind, about: l.about, value: st?.value ?? l.initial, uses: st?.uses ?? 0, ok: st?.ok ?? 0, frozen: !!st?.frozen, trying: st?.candidate ? { value: st.candidate.value, uses: st.candidate.uses, ok: st.candidate.ok, why: st.candidate.why } : null, history: st?.history.slice(-5) ?? [] };
  });
  const routes = Object.entries(f.routes).map(([route, byWord]) => {
    const all = Object.values(byWord).reduce((a, s) => ({ uses: a.uses + s.uses, ok: a.ok + s.ok }), { uses: 0, ok: 0 });
    return { route, words: Object.keys(byWord).length, ...all };
  }).sort((a, b) => b.uses - a.uses).slice(0, 60);
  return { items, routes };
}
