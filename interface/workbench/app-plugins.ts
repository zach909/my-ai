/**
 * Where the plugins the AI makes plug into the app (Zach, Dec 22: "if anything goes wrong, the AI can just add a
 * plugin. Whatever the plugin is, the AI can make it").
 *
 * self-learn.ts makes, tests, fixes and stores them; this file calls the ones that are not tools: a step before the
 * brain, an edit after it, a page, an address, a timer. Every call runs in the sandbox (sandbox.ts: no files, no
 * network, no other programs), so a plugin can only read what it is handed and give an answer back.
 *
 * A plugin here can never take the app down: one that fails, is slow or answers nonsense is skipped, the failure is
 * kept as a new case for it, and it is switched off when its trial goes badly. The autonomy stop switch stops them all.
 */
import { reportPart } from '../../plugin_manager/observe.js';
import { isKilled } from './autonomy.js';
import { runJsInSandbox } from './sandbox.js';
import { LearnedStore, aiPluginsOn, matchScore, recordPluginUse, type AppPluginKind, type LearnedPlugin } from './self-learn.js';

const STEP_MS = 3000;
const PAGE_MS = 5000;
const MAX_PAGE = 1024 * 1024;

/** The AI's switched-on plugins of one kind. */
export function appPlugins(kind: AppPluginKind, store: LearnedStore = new LearnedStore()): LearnedPlugin[] {
  if (!aiPluginsOn() || isKilled()) return [];
  return Object.values(store.read().plugins).filter(p => (p.kind ?? 'tool') === kind && p.status !== 'off');
}

/** Runs one, counting the use. `valid` says whether its answer is of the right sort; a wrong sort is a failure. */
async function call(p: LearnedPlugin, input: unknown, valid: (v: unknown) => boolean, timeoutMs: number, store: LearnedStore): Promise<{ ok: true; value: unknown } | { ok: false; error: string }> {
  const r = await runJsInSandbox(p.code, input, { timeoutMs, label: `plugin ${p.name}` });
  const error = !r.ok ? r.error ?? 'it failed' : valid(r.value) ? null : 'its answer was not of the right kind';
  // A computer that cannot sandbox did not run it at all: that says nothing about the plugin.
  if (!r.run.refused) reportPart({ kind: 'plugin', id: p.name, ok: error === null, ms: r.run.ms ?? 0, ...(error === null ? {} : { detail: error }) });
  if (!r.run.refused) recordPluginUse(store, p.name, error === null, input, error ?? undefined);
  return error === null ? { ok: true, value: r.value } : { ok: false, error };
}

const textOrNull = (v: unknown): boolean => v === null || typeof v === 'string';

/** The first "step" plugin that answers this message, or null. */
export async function answerWithAppPlugin(message: string, store: LearnedStore = new LearnedStore()): Promise<string | null> {
  for (const p of appPlugins('step', store)) {
    if (!matchScore({ when: p.when ?? [] }, message)) continue;
    const r = await call(p, { message }, textOrNull, STEP_MS, store);
    if (r.ok && typeof r.value === 'string' && r.value.trim()) return r.value;
  }
  return null;
}

/** The reply after every "after" plugin that this message calls. */
export async function editWithAppPlugins(message: string, answer: string, store: LearnedStore = new LearnedStore()): Promise<string> {
  let out = answer;
  for (const p of appPlugins('after', store)) {
    if (!matchScore({ when: p.when ?? [] }, message)) continue;
    const r = await call(p, { message, answer: out }, textOrNull, STEP_MS, store);
    if (r.ok && typeof r.value === 'string' && r.value.trim()) out = r.value;
  }
  return out;
}

export interface AppRequest { method: string; path: string; query: Record<string, string>; body?: unknown }
export type AppResponse = { status: number; type: string; body: string };

/** Answers a request for a page or an address the AI made. */
export async function serveAppPlugin(kind: 'page' | 'api', name: string, request: AppRequest, store: LearnedStore = new LearnedStore()): Promise<AppResponse> {
  const json = (status: number, v: unknown): AppResponse => ({ status, type: 'application/json', body: JSON.stringify(v) });
  const p = appPlugins(kind, store).find(x => x.name === name);
  if (!p) return json(404, { error: 'There is no such plugin.' });
  const r = await call(p, request, v => (kind === 'page' ? typeof v === 'string' && v.length <= MAX_PAGE : v !== undefined), PAGE_MS, store);
  if (r.ok === false) return json(502, { error: `The plugin ${name} failed: ${r.error}` });
  return kind === 'page' ? { status: 200, type: 'text/html; charset=utf-8', body: String(r.value) } : json(200, r.value);
}

/**
 * The policy a page the AI made is served with. `sandbox` gives it an origin of its own, so its scripts run but cannot
 * read the app, use the person's login or call any address, NeuroClaw's own included.
 */
export const APP_PAGE_CSP = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";

const lastRun = new Map<string, number>();
let ticking = false;

/** Runs the timers that are due. A timer first runs one whole period after it is seen. */
export async function tickAppTimers(notify: (title: string, text: string) => void, now = Date.now(), store: LearnedStore = new LearnedStore()): Promise<number> {
  if (ticking) return 0;
  ticking = true;
  let ran = 0;
  try {
    for (const p of appPlugins('timer', store)) {
      const last = lastRun.get(p.name);
      if (last === undefined) { lastRun.set(p.name, now); continue; }
      if (now - last < (p.every ?? 60) * 60_000) continue;
      lastRun.set(p.name, now);
      ran++;
      const r = await call(p, { now: new Date(now).toISOString(), last: new Date(last).toISOString() }, textOrNull, PAGE_MS, store);
      if (r.ok && typeof r.value === 'string' && r.value.trim()) notify(`NeuroClaw: ${p.name.replace(/_/g, ' ')}`, r.value.slice(0, 500));
    }
  } finally { ticking = false; }
  return ran;
}
