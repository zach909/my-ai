/**
 * Self-learning plugins, skills and net skills (Zach, Dec 19: "I want self-learning plugins and skills and net
 * skills. When I say skills, I meant prompting skills and everything else").
 *
 * The AI makes these itself, tries them in the sandbox, and keeps improving them from how they work out:
 *
 *   plugins         A plugin is a small JavaScript module it writes (export default function (input) {...}) with the
 *                   cases it must pass. make_plugin runs the cases in the sandbox (sandbox.ts: no files, no network,
 *                   no other programs); while a case fails, the model sees what went wrong and writes it again (up to
 *                   REVISIONS times). It is saved only when every case passes, and it then becomes a tool of its own
 *                   (plugin_<name>) that ALWAYS runs in the sandbox, so a plugin needs no Accept: it cannot touch
 *                   anything. Every real use counts. A use that fails becomes a new case; after IMPROVE_AFTER of them
 *                   the model rewrites it, and the new version is kept only if it passes every old case and the new
 *                   ones (otherwise the old one stays). On trial for TRIAL_USES uses: kept at TRIAL_PASS or better,
 *                   else switched off.
 *
 *   prompting       A prompting skill is a short piece of guidance with the words that call it up (how to do a kind
 *   skills          of task, what to check, what to avoid: "everything else" that is text, not code). The ones that
 *                   match a request are added to the model's instructions for it. Each use is scored by how the task
 *                   went (answered without failed steps, and the owner's thumbs). A new skill is on trial like a
 *                   plugin. A skill doing badly gets a rewrite from the model, and the rewrite is tried side by side
 *                   with the old text (they take turns on matching tasks): it replaces the old text only if it does
 *                   strictly better over AB_MIN uses each, otherwise it is thrown away. After a hard task that went
 *                   well, the model may write a new skill from it (what to remember for tasks like this).
 *
 *   net skills      Every task that went well with a learned plugin or prompting skill is kept as an example for it.
 *                   When one has NET_MIN examples (and NET_EVERY new since its last training), they are taught to the
 *                   open model as a net skill of its own (net-skills.ts makeNetSkill), which the model installs only
 *                   if it answers held-out questions better (the owner's rule), so the skill moves from being told
 *                   in the prompt to being in the network.
 *
 * Nothing here can widen what the AI may do: plugins only ever run in the sandbox, skills are text checked against the
 * same protected words as the self-editing tools (no permissions, approvals, secrets, safety or measurement), and the
 * autonomy stop switch stops all learning. The owner sees, switches off and removes everything at /api/self-learn.
 *
 * Making and running plugins is on unless NEUROCLAW_AI_PLUGINS=0 (Zach, Dec 22: "I want the AI to be able to make plugins,
 * be able to make them and install them"). The rest (skills, net skills, rewriting by itself) is off unless
 * NEUROCLAW_SELF_LEARN=on. Node built-ins and this repository's own modules only.
 */
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import path from 'node:path';
import { writeJsonAtomic } from '../../models && skills/core/atomic-write.js';
import { workbenchRoot } from './paths.js';
import { PROTECTED_WORDS } from './extensions.js';
import { isKilled } from './autonomy.js';
import { takeFilledFiles } from './blank-files.js';
import { redactSecrets } from './passwords.js';
import { runJsInSandbox, describeSandbox, type JsRun } from './sandbox.js';
import type { AgentTool } from './agent-tools.js';
import type { LoopModel, LoopResult } from './tool-loop.js';

export const REVISIONS = 3;
export const TRIAL_USES = 5;
export const TRIAL_PASS = 0.6;
export const IMPROVE_AFTER = 2;
export const AB_MIN = 4;
export const WEAK_AFTER = 5;
export const NET_MIN = 12;
export const NET_EVERY = 8;
const MAX_CODE = 20_000, MAX_CASES = 30, MAX_EXAMPLES = 60, MAX_SKILL_TEXT = 1200, MAX_GUIDES = 3;
/** Not say or hear: those are how the AI and the person speak in command code (open-model/command-io.ts). */
export const LEARN_NAME = /^(?!(?:say|hear)$)[a-z][a-z0-9_]{1,31}$/;

export function selfLearnOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return /^(1|on|true|yes)$/i.test((env.NEUROCLAW_SELF_LEARN ?? '').trim());
}

export type Status = 'trial' | 'kept' | 'off';
export interface Case { input: unknown; expect?: unknown; contains?: string; from?: 'made' | 'use' | 'owner' }
export interface Failure { input: unknown; error: string; at: string }
/**
 * What a plugin the AI makes plugs into. All of them are the same thing, a function run in the sandbox; the kind says
 * when it is called, with what, and what its answer does (app-plugins.ts):
 *   tool    the AI calls it as plugin_<name>. It may answer {"use": [{"tool", "args"}]} to have the AI's own tools run
 *           for it (each through its usual permission), and is then called again with {input, results}.
 *   step    called with {message} before the brain, for messages with its `when` words: text is the reply, null passes.
 *   after   called with {message, answer} after the brain, for those messages: text replaces the reply, null keeps it.
 *   page    a page at /x/<name>, called with {method, path, query}: its answer is the HTML.
 *   api     an address at /api/x/<name>, called with {method, path, query, body}: its answer is sent as JSON.
 *   timer   called with {now, last} every `every` minutes: text becomes a notification, null says nothing.
 */
export type AppPluginKind = 'tool' | 'step' | 'after' | 'page' | 'api' | 'timer';
export const APP_PLUGIN_KINDS: readonly AppPluginKind[] = ['tool', 'step', 'after', 'page', 'api', 'timer'];
/** Whether the AI may make plugins for itself. On unless NEUROCLAW_AI_PLUGINS=0; they always run in the sandbox. */
export function aiPluginsOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return !/^(0|off|false|no)$/i.test((env.NEUROCLAW_AI_PLUGINS ?? '').trim());
}
export interface LearnedPlugin {
  /** Absent on plugins made before there were kinds: a tool. */
  kind?: AppPluginKind;
  /** step, after: the words in a message that call it. */
  when?: string[];
  /** timer: minutes between runs. */
  every?: number;
  name: string; description: string; input: string; code: string; tests: Case[]; failures: Failure[];
  version: number; history: Array<{ version: number; at: string; why: string }>;
  status: Status; uses: number; ok: number; made: string; tries: number;
}
export interface Variant { text: string; uses: number; ok: number }
export interface PromptSkill {
  name: string; when: string[]; text: string; status: Status; uses: number; ok: number; made: string;
  /** A rewrite on trial beside the text: base counts the old text's uses since the rewrite started. */
  candidate?: Variant & { base: { uses: number; ok: number }; why: string };
  history: Array<{ at: string; why: string; text: string }>;
  missed: string[];
  /** Set when its trial went badly and one rewrite is being given a chance. */
  rewriteTried?: boolean;
}
export interface NetRecord { examples: Array<{ prompt: string; answer: string }>; sinceTrain: number; trained?: { at: string; examples: number; installed: boolean; detail: string } }
export interface Learned { plugins: Record<string, LearnedPlugin>; prompts: Record<string, PromptSkill>; net: Record<string, NetRecord>; lastTask?: { at: string; used: string[]; success: boolean; prompt: string; answer: string } }

const now = () => new Date().toISOString();
const empty = (): Learned => ({ plugins: {}, prompts: {}, net: {} });

export class LearnedStore {
  readonly file: string;
  constructor(dataDir?: string) { this.file = path.join(workbenchRoot(dataDir), 'learned.json'); }
  read(): Learned {
    try {
      const v = JSON.parse(readFileSync(this.file, 'utf8'));
      return { plugins: v.plugins ?? {}, prompts: v.prompts ?? {}, net: v.net ?? {}, ...(v.lastTask ? { lastTask: v.lastTask } : {}) };
    } catch { return empty(); }
  }
  write(l: Learned): void { writeJsonAtomic(this.file, l); }
  update<T>(fn: (l: Learned) => T): T { const l = this.read(); const out = fn(l); this.write(l); return out; }
}

// ── plugins ──

export interface CaseResult { passed: number; total: number; failures: Array<{ input: unknown; want: string; got: string }> }

const show = (v: unknown): string => { try { return JSON.stringify(v)?.slice(0, 300) ?? 'undefined'; } catch { return String(v).slice(0, 300); } };

/** Whether one run passed one case. */
export function caseHolds(c: Case, r: Pick<JsRun, 'ok' | 'value'>): boolean {
  if (!r.ok) return false;
  if ('expect' in c && c.expect !== undefined) return isDeepStrictEqual(r.value, c.expect);
  if (typeof c.contains === 'string') return show(r.value).includes(c.contains) || String(r.value).includes(c.contains);
  return true;
}

/** Run every case in the sandbox. */
export async function runCases(code: string, cases: Case[], o: { timeoutMs?: number } = {}): Promise<CaseResult> {
  const out: CaseResult = { passed: 0, total: cases.length, failures: [] };
  for (const c of cases) {
    const r = await runJsInSandbox(code, c.input, { timeoutMs: o.timeoutMs ?? 5000, label: 'plugin-test' });
    if (caseHolds(c, r)) { out.passed++; continue; }
    const want = 'expect' in c && c.expect !== undefined ? show(c.expect) : typeof c.contains === 'string' ? `something with ${JSON.stringify(c.contains)}` : 'no error';
    out.failures.push({ input: c.input, want, got: r.ok ? show(r.value) : `error: ${r.error}` });
    if (r.run.refused) break;
  }
  return out;
}

/** The code inside a model's answer: the first ```js block, or the whole answer when it has none. */
export function codeFrom(answer: string): string {
  const m = /```(?:js|javascript|mjs|ts)?\s*\n([\s\S]*?)```/i.exec(answer);
  return (m ? m[1] : answer).trim();
}

export function checkCases(raw: unknown): Case[] {
  if (!Array.isArray(raw)) throw new Error('tests: a list of cases, each {"input": ..., "expect": ...}');
  const cases = raw.slice(0, MAX_CASES).map((c): Case => {
    const o = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
    const out: Case = { input: o.input ?? null, from: 'made' };
    if ('expect' in o) out.expect = o.expect;
    if (typeof o.contains === 'string') out.contains = o.contains.slice(0, 200);
    return out;
  });
  if (cases.length < 2) throw new Error('tests: at least 2 cases');
  if (!cases.some(c => 'expect' in c || typeof c.contains === 'string')) throw new Error('tests: at least one case must say what the answer should be ("expect" or "contains")');
  return cases;
}

export const REWRITE = [
  'You write small JavaScript plugins. A plugin is one ES module that exports a function: export default function (input) { ... return answer; }.',
  'It runs in a sandbox: no files, no network, no other programs, no packages. Use only plain JavaScript (Math, JSON, String, Array, Date, RegExp, Intl...).',
  'Answer with the whole module in one ```js block and nothing else.',
].join('\n');

async function rewrite(model: LoopModel, p: { name: string; description: string; input: string; code: string; failures: CaseResult['failures']; cases: Case[] }): Promise<string | null> {
  const fails = p.failures.slice(0, 8).map(f => `- input ${show(f.input)}: wanted ${f.want}, got ${f.got}`).join('\n');
  const passes = p.cases.slice(0, 12).map(c => `- input ${show(c.input)} -> ${'expect' in c && c.expect !== undefined ? show(c.expect) : c.contains ? `contains ${JSON.stringify(c.contains)}` : 'no error'}`).join('\n');
  try {
    const answer = await model([{ role: 'system', content: REWRITE }, { role: 'user', content: `Plugin "${p.name}": ${p.description}\nInput: ${p.input || 'see the cases'}\n\nThe code now:\n\`\`\`js\n${p.code.slice(0, MAX_CODE)}\n\`\`\`\n\nIt must pass all of these:\n${passes}\n\nThese failed:\n${fails}\n\nWrite the fixed module.` }], { maxTokens: 1200 });
    const code = codeFrom(answer);
    return code && code.length <= MAX_CODE ? code : null;
  } catch { return null; }
}

export interface MakePluginResult { ok: boolean; plugin?: LearnedPlugin; attempts: number; result: CaseResult; reason?: string }

/** Make a plugin: test it in the sandbox, let the model fix what fails, save it only when every case passes. */
export async function makePlugin(spec: { name: unknown; description: unknown; code: unknown; tests: unknown; input?: unknown; kind?: unknown; when?: unknown; every?: unknown }, deps: { model?: LoopModel | null; store?: LearnedStore; known?: readonly string[]; revisions?: number } = {}): Promise<MakePluginResult> {
  const store = deps.store ?? new LearnedStore();
  const name = String(spec.name ?? '').toLowerCase();
  const fail = (reason: string): MakePluginResult => ({ ok: false, attempts: 0, result: { passed: 0, total: 0, failures: [] }, reason });
  if (!LEARN_NAME.test(name)) return fail('name: 2-32 of a-z, 0-9 and _ (starting with a letter), not say or hear');
  if (store.read().plugins[name]) return fail(`there is already a plugin called ${name} (use improve_plugin)`);
  if (deps.known?.includes(`plugin_${name}`)) return fail(`there is already a tool called plugin_${name}`);
  const description = String(spec.description ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 400);
  if (description.length < 8) return fail('description: say what the plugin does');
  const kind = String(spec.kind ?? 'tool') as AppPluginKind;
  if (!APP_PLUGIN_KINDS.includes(kind)) return fail(`kind: one of ${APP_PLUGIN_KINDS.join(', ')}`);
  const extra: Pick<LearnedPlugin, 'kind' | 'when' | 'every'> = { kind };
  if (kind === 'step' || kind === 'after') { try { extra.when = checkWhen(spec.when); } catch (e) { return fail((e as Error).message); } }
  if (kind === 'timer') {
    const every = Number(spec.every);
    if (!Number.isFinite(every) || every < 1 || every > 7 * 24 * 60) return fail('every: minutes between runs, from 1 to 10080');
    extra.every = Math.round(every);
  }
  let code = codeFrom(String(spec.code ?? ''));
  if (!code) return fail('code: the module, with export default function (input) { ... }');
  if (code.length > MAX_CODE) return fail(`code: at most ${MAX_CODE} characters`);
  let cases: Case[];
  try { cases = checkCases(spec.tests); } catch (e) { return fail((e as Error).message); }
  const input = String(spec.input ?? '').slice(0, 300);
  let result = await runCases(code, cases);
  let attempts = 1;
  const revisions = deps.revisions ?? REVISIONS;
  while (result.failures.length && deps.model && attempts <= revisions) {
    const next = await rewrite(deps.model, { name, description, input, code, failures: result.failures, cases });
    if (!next) break;
    code = next; attempts++;
    result = await runCases(code, cases);
  }
  if (result.failures.length) return { ok: false, attempts, result, reason: `${result.failures.length} of ${result.total} cases still fail` };
  const plugin: LearnedPlugin = { ...extra, name, description, input, code, tests: cases, failures: [], version: 1, history: [{ version: 1, at: now(), why: `made; passed ${result.total} cases after ${attempts} ${attempts === 1 ? 'try' : 'tries'}` }], status: 'trial', uses: 0, ok: 0, made: now(), tries: 0 };
  store.update(l => { l.plugins[name] = plugin; });
  return { ok: true, plugin, attempts, result };
}

/** Rewrite a plugin from the uses that failed; the new version is kept only if it passes every old and new case. */
export async function improvePlugin(name: string, deps: { model: LoopModel; store?: LearnedStore; note?: string }): Promise<{ improved: boolean; reason: string }> {
  const store = deps.store ?? new LearnedStore();
  const p = store.read().plugins[name];
  if (!p) return { improved: false, reason: `no plugin called ${name}` };
  const fromUses: Case[] = p.failures.map(f => ({ input: f.input, from: 'use' }));
  const cases = [...p.tests, ...fromUses].slice(-MAX_CASES);
  const now0 = await runCases(p.code, cases);
  if (!now0.failures.length && !deps.note) return { improved: false, reason: 'it already passes every case' };
  const failures = now0.failures.length ? now0.failures : [{ input: null, want: deps.note!, got: '(owner note)' }];
  let code = p.code, result = now0, attempts = 0;
  while (attempts < REVISIONS) {
    const next = await rewrite(deps.model, { ...p, description: deps.note ? `${p.description}\nNote: ${deps.note.slice(0, 300)}` : p.description, code, failures: result.failures.length ? result.failures : failures, cases });
    attempts++;
    if (!next) break;
    const r = await runCases(next, cases);
    if (!r.failures.length) { code = next; result = r; break; }
    if (r.passed > result.passed) { code = next; result = r; }
  }
  if (result.failures.length || code === p.code) {
    store.update(l => { const q = l.plugins[name]; if (q) q.tries++; });
    return { improved: false, reason: `the rewrite did not pass every case (${result.passed} of ${result.total}); the old version stays` };
  }
  store.update(l => {
    const q = l.plugins[name]; if (!q) return;
    q.code = code; q.version++; q.tests = cases.map(c => ({ ...c, from: c.from ?? 'use' })); q.failures = []; q.tries = 0;
    q.history.push({ version: q.version, at: now(), why: `rewritten after ${fromUses.length} failed uses${deps.note ? ' and an owner note' : ''}; passes ${result.total} cases` });
    q.history = q.history.slice(-20);
    // a rewrite starts a fresh trial: the old counts were for the old code
    q.uses = 0; q.ok = 0; q.status = 'trial';
  });
  return { improved: true, reason: `version ${p.version + 1} passes all ${result.total} cases` };
}

/** Count one real use of a plugin; end its trial after TRIAL_USES uses. */
export function recordPluginUse(store: LearnedStore, name: string, ok: boolean, input: unknown, error?: string): { ended?: 'kept' | 'off' } {
  return store.update(l => {
    const p = l.plugins[name];
    if (!p) return {};
    p.uses++; if (ok) p.ok++;
    if (!ok) { p.failures.push({ input, error: String(error ?? 'failed').slice(0, 300), at: now() }); p.failures = p.failures.slice(-10); }
    if (p.status === 'trial' && p.uses >= TRIAL_USES) {
      p.status = p.ok / p.uses >= TRIAL_PASS ? 'kept' : 'off';
      return { ended: p.status };
    }
    return {};
  });
}

const USE_ROUNDS = 5;
/** The tools a plugin's answer asks for, or null when it is a plain answer. */
export function toolsAsked(value: unknown): Array<{ tool: string; args: Record<string, unknown> }> | null {
  const use = value && typeof value === 'object' && !Array.isArray(value) ? (value as { use?: unknown }).use : undefined;
  if (!Array.isArray(use) || !use.length) return null;
  return use.slice(0, 10).map(u => {
    const o = (u && typeof u === 'object' ? u : {}) as { tool?: unknown; args?: unknown };
    return { tool: String(o.tool ?? ''), args: (o.args && typeof o.args === 'object' ? o.args : {}) as Record<string, unknown> };
  });
}

/** The learned plugins as tools: each one runs in the sandbox, every time. */
export function pluginTools(store: LearnedStore = new LearnedStore(), others: () => AgentTool[] = () => []): AgentTool[] {
  return Object.values(store.read().plugins).filter(p => p.status !== 'off' && (p.kind ?? 'tool') === 'tool').map((p): AgentTool => ({
    name: `plugin_${p.name}`, permission: 'sandbox',
    description: `${p.description} (a plugin the AI wrote; runs in the sandbox)`,
    parameters: { type: 'object', properties: { input: { type: 'string', description: p.input || 'The input, as JSON or plain text.' } }, required: ['input'] },
    async run(args, ctx) {
      const raw = args.input;
      let input: unknown = raw;
      if (typeof raw === 'string') { try { input = JSON.parse(raw); } catch { input = raw; } }
      const cur = store.read().plugins[p.name];
      if (!cur || cur.status === 'off') return '[not done] That plugin is switched off.';
      let r = await runJsInSandbox(cur.code, input, { label: `plugin ${p.name}` });
      // It asked for other tools: they run here, not in the sandbox, each judged by its own permission like any call.
      for (let round = 0, asked = r.ok ? toolsAsked(r.value) : null; asked; asked = r.ok ? toolsAsked(r.value) : null) {
        if (++round > USE_ROUNDS) { r = { ...r, ok: false, error: `it asked for tools more than ${USE_ROUNDS} times` }; break; }
        const results: string[] = [];
        for (const u of asked) {
          const t = others().find(x => x.name === u.tool);
          if (!t) { results.push(`[not done] There is no tool called ${u.tool}.`); continue; }
          try { results.push(String(await t.run(u.args, ctx)).slice(0, 20_000)); } catch (e) { results.push(`[not done] ${(e as Error).message}`); }
        }
        r = await runJsInSandbox(cur.code, { input, results, round }, { label: `plugin ${p.name}` });
      }
      const ended = recordPluginUse(store, p.name, r.ok, input, r.error).ended;
      const tail = ended ? `\n(Its trial ended: ${ended === 'kept' ? 'kept' : 'switched off, too many uses failed'}.)` : '';
      if (!r.ok) return `[not done] The plugin failed: ${r.error}${r.logs ? `\nIts output: ${r.logs.slice(0, 500)}` : ''}${tail}`;
      return `${typeof r.value === 'string' ? r.value : show(r.value)}${r.logs ? `\n(It printed: ${r.logs.slice(0, 500)})` : ''}${tail}`.slice(0, 8000);
    },
  }));
}

// ── prompting skills ──

export function checkSkillText(raw: unknown): string {
  const text = String(raw ?? '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ' ').trim().slice(0, MAX_SKILL_TEXT);
  if (text.length < 12) throw new Error('text: the guidance itself, at least a sentence');
  if (PROTECTED_WORDS.test(text)) throw new Error('a skill may not touch permissions, approvals, secrets, safety or the measurement');
  return text;
}

const words = (s: string): string[] => s.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2);

export function checkWhen(raw: unknown): string[] {
  const list = (Array.isArray(raw) ? raw : String(raw ?? '').split(',')).map(w => String(w).toLowerCase().trim()).filter(w => /^[a-z0-9][a-z0-9 -]{1,40}$/.test(w));
  if (!list.length) throw new Error('when: the words in a request that should call this skill up');
  return [...new Set(list)].slice(0, 12);
}

export function makePromptSkill(spec: { name: unknown; when: unknown; text: unknown }, store: LearnedStore = new LearnedStore()): PromptSkill {
  const name = String(spec.name ?? '').toLowerCase();
  if (!LEARN_NAME.test(name)) throw new Error('name: 2-32 of a-z, 0-9 and _ (starting with a letter), not say or hear');
  const when = checkWhen(spec.when);
  const text = checkSkillText(spec.text);
  return store.update(l => {
    if (l.prompts[name]) throw new Error(`there is already a skill called ${name}`);
    const s: PromptSkill = { name, when, text, status: 'trial', uses: 0, ok: 0, made: now(), history: [], missed: [] };
    l.prompts[name] = s;
    return s;
  });
}

/** How well a skill's words match a request (0 when they do not). */
export function matchScore(s: Pick<PromptSkill, 'when'>, prompt: string): number {
  const p = ` ${prompt.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  const pw = new Set(words(prompt));
  let score = 0;
  for (const w of s.when) {
    if (w.includes(' ')) { if (p.includes(` ${w.replace(/[^a-z0-9]+/g, ' ').trim()} `)) score += 2; }
    else if (pw.has(w)) score += 1;
  }
  return score;
}

export interface GuideUse { name: string; variant: 'text' | 'candidate' }
const usedFor = new Map<string, GuideUse[]>();
const key = (prompt: string) => prompt.slice(0, 500);

/** The guidance for a request: the best-matching skills, a rewrite on trial taking turns with the old text. */
export function learnedGuide(prompt: string, store: LearnedStore = new LearnedStore()): string {
  const l = store.read();
  const picked = Object.values(l.prompts).filter(s => s.status !== 'off').map(s => ({ s, score: matchScore(s, prompt) })).filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score || b.s.ok / Math.max(1, b.s.uses) - a.s.ok / Math.max(1, a.s.uses)).slice(0, MAX_GUIDES);
  if (!picked.length) { usedFor.delete(key(prompt)); return ''; }
  const uses: GuideUse[] = [];
  const lines = picked.map(({ s }) => {
    const c = s.candidate;
    const variant: GuideUse['variant'] = c && c.uses <= c.base.uses ? 'candidate' : 'text';
    uses.push({ name: s.name, variant });
    return `- ${variant === 'candidate' ? c!.text : s.text}`;
  });
  usedFor.set(key(prompt), uses);
  if (usedFor.size > 200) usedFor.delete(usedFor.keys().next().value!);
  return `Skills you learned for tasks like this one:\n${lines.join('\n')}`;
}

/** Score the skills a task used; end trials and side-by-side tests. Returns what changed, for the log. */
export function recordSkillUses(store: LearnedStore, uses: GuideUse[], success: boolean, prompt: string): string[] {
  const out: string[] = [];
  store.update(l => {
    for (const u of uses) {
      const s = l.prompts[u.name];
      if (!s) continue;
      if (!success) { s.missed.push(prompt.slice(0, 300)); s.missed = s.missed.slice(-6); }
      const c = s.candidate;
      if (u.variant === 'candidate' && c) { c.uses++; if (success) c.ok++; }
      else { s.uses++; if (success) s.ok++; if (c) { c.base.uses++; if (success) c.base.ok++; } }
      if (c && c.uses >= AB_MIN && c.base.uses >= AB_MIN) {
        const newer = c.ok / c.uses, older = c.base.ok / c.base.uses;
        if (newer > older) {
          s.history.push({ at: now(), why: `rewrite did better (${c.ok}/${c.uses} vs ${c.base.ok}/${c.base.uses}): ${c.why}`, text: s.text });
          s.history = s.history.slice(-10);
          s.text = c.text; s.uses = c.uses; s.ok = c.ok; s.missed = [];
          out.push(`the skill ${s.name} took its rewrite (${c.ok}/${c.uses} worked vs ${c.base.ok}/${c.base.uses})`);
        } else out.push(`the skill ${s.name} kept its text; the rewrite did not do better (${c.ok}/${c.uses} vs ${c.base.ok}/${c.base.uses})`);
        delete s.candidate;
      }
      if (s.status === 'trial' && s.uses >= TRIAL_USES) {
        const good = s.ok / s.uses >= TRIAL_PASS;
        // a skill that did badly gets one rewrite tried before it is switched off (learnAfter proposes it)
        if (!good && !s.rewriteTried) { s.rewriteTried = true; continue; }
        if (!good && s.candidate) continue;
        s.status = good ? 'kept' : 'off';
        out.push(`the skill ${s.name} ${s.status === 'kept' ? 'was kept' : 'was switched off'} after its trial (${s.ok} of ${s.uses} worked)`);
      }
    }
  });
  return out;
}

/** A skill that does badly gets a rewrite from the model, tried side by side with its text. */
export async function proposeRewrite(store: LearnedStore, name: string, model: LoopModel): Promise<boolean> {
  const s = store.read().prompts[name];
  if (!s || s.candidate) return false;
  try {
    const answer = await model([{ role: 'system', content: 'You improve a short piece of guidance an AI follows for a kind of task. Answer with only the new guidance, at most 5 sentences, no preamble.' }, { role: 'user', content: `The guidance (for requests about: ${s.when.join(', ')}):\n${s.text}\n\nTasks where it did not go well:\n${s.missed.map(m => `- ${m}`).join('\n') || '(none recorded)'}\n\nWrite better guidance.` }], { maxTokens: 300 });
    const text = checkSkillText(answer.replace(/^```\w*\n?|```$/g, ''));
    if (text === s.text) return false;
    store.update(l => { const q = l.prompts[name]; if (q && !q.candidate) q.candidate = { text, uses: 0, ok: 0, base: { uses: 0, ok: 0 }, why: `${q.ok} of ${q.uses} uses had worked` }; });
    return true;
  } catch { return false; }
}

export const NEW_SKILL = [
  'You just finished a hard task, and it went well. If there is one thing worth remembering for the next task like it (how to approach it, a step not to skip, a mistake to avoid), write it as a skill.',
  'Answer with one line of JSON: {"name": "short_name", "when": ["words", "in a request", "that call it up"], "text": "the guidance, 1-4 sentences"}',
  'If nothing is worth remembering, answer: NONE',
].join('\n');

async function maybeNewSkill(store: LearnedStore, model: LoopModel, prompt: string, r: LoopResult): Promise<string | null> {
  try {
    const steps = r.steps.map(s => `- ${s.tool} -> ${s.ok ? 'worked' : 'failed'}`).join('\n');
    const answer = await model([{ role: 'system', content: NEW_SKILL }, { role: 'user', content: `The task: ${prompt.slice(0, 1200)}\n\nWhat you did:\n${steps.slice(0, 3000)}\n\nYour answer: ${r.text.slice(0, 500)}` }], { maxTokens: 300 });
    if (/^\s*NONE\b/i.test(answer)) return null;
    const m = /\{[\s\S]*\}/.exec(answer);
    if (!m) return null;
    const s = makePromptSkill(JSON.parse(m[0]), store);
    return s.name;
  } catch { return null; }
}

// ── net skills ──

/** Keep a task that went well as an example for each learned thing it used. Returns the ones ready to train. */
export function recordExample(store: LearnedStore, names: string[], prompt: string, answer: string): string[] {
  const ready: string[] = [];
  store.update(l => {
    for (const n of new Set(names)) {
      const rec = l.net[n] ??= { examples: [], sinceTrain: 0 };
      rec.examples.push({ prompt: prompt.slice(0, 600), answer: answer.slice(0, 800) });
      rec.examples = rec.examples.slice(-MAX_EXAMPLES);
      rec.sinceTrain++;
      if (rec.examples.length >= NET_MIN && rec.sinceTrain >= (rec.trained ? NET_EVERY : 0)) ready.push(n);
    }
  });
  return ready;
}

export type TrainNet = (name: string, notes: string[], about: string) => Promise<{ installed: boolean; detail: string }>;

/** Teach one learned thing's examples to the open model as a net skill (installed only if held-out text gets better). */
export async function trainNet(store: LearnedStore, name: string, train: TrainNet): Promise<{ installed: boolean; detail: string }> {
  const l = store.read();
  const rec = l.net[name];
  if (!rec?.examples.length) return { installed: false, detail: 'no examples' };
  const about = l.plugins[name]?.description ?? l.prompts[name]?.text ?? name;
  const notes = rec.examples.map(e => `When asked "${e.prompt.replace(/\s+/g, ' ')}", a good answer is: ${e.answer.replace(/\s+/g, ' ')}`);
  let res: { installed: boolean; detail: string };
  try { res = await train(`learned_${name}`, notes, about.slice(0, 300)); } catch (e) { res = { installed: false, detail: (e as Error).message }; }
  store.update(x => { const r = x.net[name]; if (r) { r.sinceTrain = 0; r.trained = { at: now(), examples: rec.examples.length, installed: res.installed, detail: String(res.detail).slice(0, 300) }; } });
  return res;
}

// ── after every task ──

/** A task went well: it ended in an answer with at most one failed step. */
export const wentWell = (r: Pick<LoopResult, 'steps' | 'stoppedBy'>): boolean => r.stoppedBy === 'answer' && r.steps.filter(s => !s.ok).length <= 1;
const hard = (r: Pick<LoopResult, 'steps'>): boolean => r.steps.length >= 4;

export interface LearnAfterDeps { model?: LoopModel | null; trainNet?: TrainNet; log?: (text: string) => void; store?: LearnedStore; dataDir?: string; env?: NodeJS.ProcessEnv }

let queue: Promise<unknown> = Promise.resolve();

/** After a task through the harness: score what it used, improve what is failing, learn from what went well. One at a time. */
export function learnAfter(prompt: string, r: LoopResult, deps: LearnAfterDeps = {}): Promise<string[]> {
  const run = () => learnAfterNow(prompt, r, deps);
  const p = queue.then(run, run);
  queue = p.catch(() => undefined);
  return p;
}

async function learnAfterNow(prompt: string, r: LoopResult, deps: LearnAfterDeps): Promise<string[]> {
  if (!selfLearnOn(deps.env) || isKilled(deps.dataDir)) return [];
  const store = deps.store ?? new LearnedStore(deps.dataDir);
  const log: string[] = [];
  const say = (t: string) => { log.push(t); deps.log?.(t); };
  const success = wentWell(r);
  const guides = usedFor.get(key(prompt)) ?? [];
  usedFor.delete(key(prompt));
  for (const t of recordSkillUses(store, guides, success, prompt)) say(t);
  const pluginsUsed = [...new Set(r.steps.filter(s => s.tool.startsWith('plugin_')).map(s => s.tool.slice(7)))];
  const used = [...new Set([...guides.map(g => g.name), ...pluginsUsed])];
  store.update(l => { l.lastTask = { at: now(), used, success, prompt: prompt.slice(0, 600), answer: r.text.slice(0, 800) }; });
  const model = deps.model ?? null;
  if (model) {
    const l = store.read();
    // a plugin with failed uses is rewritten (kept only if it passes every case)
    for (const n of pluginsUsed) {
      const p = l.plugins[n];
      if (p && p.failures.length >= IMPROVE_AFTER && p.tries < 3) { const res = await improvePlugin(n, { model, store }); say(`plugin ${n}: ${res.reason}`); }
    }
    // a skill doing badly gets a rewrite on trial
    for (const g of guides) {
      const s = l.prompts[g.name];
      if (s && !s.candidate && s.uses >= WEAK_AFTER && s.ok / s.uses < TRIAL_PASS && await proposeRewrite(store, g.name, model)) say(`the skill ${g.name} got a rewrite to try beside its text`);
    }
    // a hard task that went well may leave a new skill
    if (success && hard(r) && !used.length) { const made = await maybeNewSkill(store, model, prompt, r); if (made) say(`learned a new skill from a hard task: ${made} (on trial)`); }
  }
  // a blank file the person has filled in since is an example of what that file should say (blank-files.ts)
  for (const f of takeFilledFiles(deps.dataDir)) {
    say(`learned from ${path.basename(f.path)}, which was blank and is now filled in`);
    for (const n of recordExample(store, ['files'], f.asked, redactSecrets(f.text))) {
      if (!deps.trainNet) continue;
      const res = await trainNet(store, n, deps.trainNet);
      say(`net skill for ${n}: ${res.installed ? 'installed' : 'not installed'} (${res.detail})`);
    }
  }
  // what went well becomes examples; enough of them become a net skill
  if (success && used.length) {
    for (const n of recordExample(store, used, prompt, r.text)) {
      if (!deps.trainNet) continue;
      const res = await trainNet(store, n, deps.trainNet);
      say(`net skill for ${n}: ${res.installed ? 'installed' : 'not installed'} (${res.detail})`);
    }
  }
  return log;
}

/** The owner's thumbs on the last task: a thumbs down turns a success into a failure for what it used, and back. */
export function feedback(good: boolean, store: LearnedStore = new LearnedStore()): { changed: string[] } {
  return store.update(l => {
    const t = l.lastTask;
    if (!t || t.success === good) return { changed: [] };
    const d = good ? 1 : -1;
    for (const n of t.used) {
      const s = l.prompts[n];
      if (s) { s.ok = Math.max(0, Math.min(s.uses, s.ok + d)); if (!good) { s.missed.push(t.prompt); s.missed = s.missed.slice(-6); } }
      const p = l.plugins[n];
      if (p) { p.ok = Math.max(0, Math.min(p.uses, p.ok + d)); if (!good) { p.failures.push({ input: t.prompt, error: 'the owner said this did not go well', at: now() }); p.failures = p.failures.slice(-10); } }
      const net = l.net[n];
      if (net && !good) { const i = net.examples.findIndex(e => e.prompt === t.prompt); if (i >= 0) { net.examples.splice(i, 1); net.sinceTrain = Math.max(0, net.sinceTrain - 1); } }
      if (net && good) net.examples.push({ prompt: t.prompt, answer: t.answer });
    }
    t.success = good;
    return { changed: t.used };
  });
}

/** The owner's switches: on, off, remove, for a plugin or a skill. */
export function setLearned(kind: 'plugin' | 'skill', name: string, action: 'on' | 'off' | 'remove', store: LearnedStore = new LearnedStore()): boolean {
  return store.update(l => {
    const bag = kind === 'plugin' ? l.plugins : l.prompts;
    const it = bag[name];
    if (!it) return false;
    if (action === 'remove') { delete bag[name]; delete l.net[name]; }
    else it.status = action === 'off' ? 'off' : 'kept';
    return true;
  });
}

/** What the owner's page shows. */
export function learnedSummary(store: LearnedStore = new LearnedStore()) {
  const l = store.read();
  return {
    sandbox: describeSandbox(),
    plugins: Object.values(l.plugins).map(p => ({ name: p.name, kind: p.kind ?? 'tool', ...(p.when ? { when: p.when } : {}), ...(p.every ? { every: p.every } : {}), description: p.description, status: p.status, version: p.version, uses: p.uses, ok: p.ok, cases: p.tests.length, failures: p.failures.length, history: p.history.slice(-5) })),
    skills: Object.values(l.prompts).map(s => ({ name: s.name, when: s.when, text: s.text, status: s.status, uses: s.uses, ok: s.ok, trying: s.candidate ? { text: s.candidate.text, uses: s.candidate.uses, ok: s.candidate.ok } : null })),
    net: Object.entries(l.net).map(([name, r]) => ({ name, examples: r.examples.length, sinceTrain: r.sinceTrain, trained: r.trained ?? null })),
  };
}

// ── the tools the model makes and improves them with ──

/** What a plugin is called by the one who uses it. */
export function pluginPlace(p: Pick<LearnedPlugin, 'name' | 'kind' | 'when' | 'every'>): string {
  switch (p.kind ?? 'tool') {
    case 'page': return `the page /x/${p.name}`;
    case 'api': return `the address /api/x/${p.name}`;
    case 'step': return `the plugin ${p.name}, which answers messages about ${p.when?.join(', ')}`;
    case 'after': return `the plugin ${p.name}, which edits replies about ${p.when?.join(', ')}`;
    case 'timer': return `the plugin ${p.name}, which runs every ${p.every} minutes`;
    default: return `plugin_${p.name}`;
  }
}

let learnModel: (() => LoopModel | null) | null = null;
/** The model make_plugin and improve_plugin use to fix code (set by the harness for each job). */
export function useLearnModel(m: (() => LoopModel | null) | null): void { learnModel = m; }

export function learnTools(deps: { store?: LearnedStore; known?: () => string[] } = {}): AgentTool[] {
  const store = () => deps.store ?? new LearnedStore();
  return [
    {
      name: 'make_plugin', permission: 'extend',
      description: 'Write and install a plugin for this app: a small JavaScript module, export default function (input) { ... return answer; }. When something is missing, broken or keeps going wrong, make a plugin for it. kind says where it plugs in: '
        + 'tool (default): you call it as plugin_<name>; to use your other tools it returns {"use": [{"tool": ..., "args": {...}}]} and is called again with {input, results}. '
        + 'step: gets {message} before you answer, for messages with one of its "when" words; text is the reply, null passes. '
        + 'after: gets {message, answer}; text replaces the reply, null keeps it. '
        + 'page: a page at /x/<name>, gets {method, path, query}, returns HTML. api: /api/x/<name>, gets {method, path, query, body}, returns JSON. '
        + 'timer: gets {now, last} every "every" minutes; text is shown as a notification, null is silent. '
        + 'Give at least 2 test cases [{"input": ..., "expect": ...}] or {"input": ..., "contains": ...}. It is tested in the sandbox (no files, no network), fixed until every case passes, then installed at once.',
      parameters: { type: 'object', required: ['name', 'description', 'code', 'tests'], properties: { name: { type: 'string' }, kind: { type: 'string', enum: [...APP_PLUGIN_KINDS] }, when: { type: 'array', items: { type: 'string' }, description: 'step, after: words in a message that call it' }, every: { type: 'number', description: 'timer: minutes between runs' }, description: { type: 'string', description: 'What it does and when to use it' }, input: { type: 'string', description: 'What the input is' }, code: { type: 'string', description: 'The whole module' }, tests: { type: 'array', items: { type: 'object' }, description: '[{"input": ..., "expect": ...}]' } } },
      async run(a, ctx) {
        const out = await ctx.runTool<MakePluginResult>({ tool: 'extend', target: `plugin ${String(a.name ?? '')}`, agent: ctx.agent }, () => makePlugin(a as Parameters<typeof makePlugin>[0], { model: learnModel?.() ?? null, store: store(), known: deps.known?.() }));
        if (!out.ok) return `[not done] ${out.error ?? 'It was not made.'}`;
        const r = out.value!;
        if (!r.ok) return `[not done] The plugin was not saved: ${r.reason}.${r.result.failures.length ? `\nFailing:\n${r.result.failures.slice(0, 5).map(f => `- input ${show(f.input)}: wanted ${f.want}, got ${f.got}`).join('\n')}` : ''}`;
        return `Made ${pluginPlace(r.plugin!)}: it passed all ${r.result.total} cases in the sandbox${r.attempts > 1 ? ` (fixed in ${r.attempts} tries)` : ''}. It is on trial for its first ${TRIAL_USES} uses.`;
      },
    },
    {
      name: 'improve_plugin', permission: 'extend',
      description: 'Rewrite one of your plugins: from the uses that failed, or from a note on what it should do differently. The new version is kept only if it passes every case.',
      parameters: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, note: { type: 'string' } } },
      async run(a, ctx) {
        const model = learnModel?.();
        if (!model) return '[not done] No model is ready to rewrite it.';
        const name = String(a.name ?? '').replace(/^plugin_/, '');
        const out = await ctx.runTool({ tool: 'extend', target: `improve plugin ${name}`, agent: ctx.agent }, () => improvePlugin(name, { model, store: store(), note: typeof a.note === 'string' ? a.note : undefined }));
        if (!out.ok) return `[not done] ${out.error ?? 'It was not changed.'}`;
        return out.value!.improved ? `Improved: ${out.value!.reason}.` : `[not done] ${out.value!.reason}.`;
      },
    },
    {
      name: 'switch_plugin', permission: 'extend',
      description: 'Turn a plugin you made on or off, or remove it.',
      parameters: { type: 'object', required: ['name', 'action'], properties: { name: { type: 'string' }, action: { type: 'string', enum: ['on', 'off', 'remove'] } } },
      async run(a, ctx) {
        const name = String(a.name ?? '').replace(/^plugin_/, '');
        const action = a.action === 'on' || a.action === 'off' || a.action === 'remove' ? a.action : null;
        if (!action) return '[not done] action: on, off or remove.';
        const out = await ctx.runTool({ tool: 'extend', target: `${action} plugin ${name}`, agent: ctx.agent }, () => setLearned('plugin', name, action, store()));
        if (!out.ok) return `[not done] ${out.error ?? 'It was not changed.'}`;
        return out.value ? `Done: ${name} is ${action === 'remove' ? 'removed' : action}.` : `[not done] There is no plugin called ${name}.`;
      },
    },
    {
      name: 'make_prompt_skill', permission: 'extend',
      description: 'Remember how to do a kind of task: a short piece of guidance and the words in a request that call it up. It is added to your instructions for matching tasks, scored on how they go, and rewritten if it does badly.',
      parameters: { type: 'object', required: ['name', 'when', 'text'], properties: { name: { type: 'string' }, when: { type: 'array', items: { type: 'string' } }, text: { type: 'string' } } },
      async run(a, ctx) {
        const out = await ctx.runTool({ tool: 'extend', target: `skill ${String(a.name ?? '')}`, agent: ctx.agent }, () => makePromptSkill({ name: a.name, when: a.when, text: a.text }, store()));
        return out.ok ? `Learned the skill ${out.value!.name}; it comes up for: ${out.value!.when.join(', ')}. On trial for ${TRIAL_USES} uses.` : `[not done] ${out.error ?? 'It was not saved.'}`;
      },
    },
    {
      name: 'list_learned', permission: 'extend',
      description: 'List the plugins and skills you have learned, how well each has worked, and what is being tried.',
      parameters: { type: 'object', properties: {} },
      async run() {
        const s = learnedSummary(store());
        const p = s.plugins.map(x => `- ${pluginPlace(x)} (${x.status}, v${x.version}, ${x.ok}/${x.uses} worked): ${x.description}`);
        const k = s.skills.map(x => `- skill ${x.name} (${x.status}, ${x.ok}/${x.uses} worked${x.trying ? ', a rewrite on trial' : ''}): ${x.when.join(', ')}`);
        const n = s.net.filter(x => x.trained).map(x => `- net skill learned_${x.name}: ${x.trained!.installed ? 'installed' : 'not installed'} from ${x.trained!.examples} examples`);
        return [`Sandbox: ${s.sandbox}`, ...p, ...k, ...n].join('\n') || 'Nothing learned yet.';
      },
    },
  ];
}
