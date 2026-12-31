/**
 * After every round, a look back: what ran, what went wrong, and what to do differently next time. For every part of
 * NeuroClaw, not only the agent's tools.
 *
 * A ROUND is one message and everything it set off. Every part says how it went (plugin_manager/observe.ts): each step of
 * the runner and the brain, tools, plugins, sub-agents, skills, hooks, tool servers, the AI's own parts (memory, planner,
 * critic ...), server addresses, start-up jobs, and errors that were caught somewhere and logged. When the round is over:
 *
 *   1. The numbers for each part are brought up to date: how often it ran, how often that worked, how long it takes. This is
 *      arithmetic, no model.
 *   2. Something went wrong with a part the AI USES (a tool, plugin, agent or skill): that is something to learn. The
 *      model writes one short note on how to use the part better (or, with no model, the error itself becomes the note),
 *      and the note goes on trial at once. It is judged like everything the AI learns (learnables.ts): side by side with
 *      going without it, and kept only if jobs went strictly better. Nothing is kept for being new.
 *   3. Something went wrong in a part that is CODE (a step, an address, a job, a hook), or the same failure came back in
 *      a second round: a note cannot mend that, so it becomes an open problem, with the file and the plugin it is
 *      in where the error says so. `/fix <number>`, or the button on the page, has the agent mend it, every edit still
 *      asking first. A problem closes itself once its part has worked CLEAR_AFTER times since without it.
 *
 * What a rule or a person held back has not failed, and a job the person stopped teaches nothing. A thumbs down on a
 * reply makes its round a bad one and asks for a line of guidance.
 *
 * On with NEUROCLAW_ROUND_REVIEW=on (part of the full harness, full-harness.ts); off, nothing listens. Kept in
 * <data>/workbench: rounds.jsonl (the last MAX_ROUNDS) and round-review.json. Requests are kept short, with anything
 * that looks like a password or key blanked, and only the owner's: what other accounts ask is not written down.
 * Incognito chats do not come through here at all.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { CATALOGUE, ownersOf } from '../../plugin_manager/catalogue.js';
import { onPart, setRounds, type PartKind, type PartReport } from '../../plugin_manager/observe.js';
import { runBehind } from '../../models && skills/core/ai-lane.js';
import { writeFileAtomic, writeJsonAtomic } from '../../models && skills/core/atomic-write.js';
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { learnables, learnablesSummary, proposeNow, registerLearnable, toolNoteLearnable } from './learnables.js';
import { partId, partLearnable, type NotedKind } from './part-notes.js';
import { redactSecrets as hidePasswords } from './passwords.js';
import { workbenchRoot } from './paths.js';
import { redactSecrets as hideKeys } from './text-utils.js';
import type { LoopModel } from './tool-loop.js';

export const MAX_ROUNDS = 300;
export const CLEAR_AFTER = 5;
export const SLOW_TIMES = 3;
export const SLOW_MS = 2000;
export const LESSONS_PER_ROUND = 2;
const MAX_ISSUES = 200, MAX_PARTS = 3000, MAX_TRIED = 1000;

/** Parts the AI uses, whose use it can learn. Everything else is code, mended by changing it. */
const USED: ReadonlySet<PartKind> = new Set(['tool', 'plugin', 'agent', 'skill']);
/** The error itself says exactly what is allowed. */
const EXACT = /\bmust be one of\b/;
/** A failure of one of these is a problem the first time. A part of the AI may refuse a single call it was given wrong, so it waits for a second round. */
const AT_ONCE: ReadonlySet<PartKind> = new Set(['step', 'route', 'job', 'hook', 'server', 'command', 'code']);

export interface PartStat { kind: PartKind; id: string; uses: number; ok: number; held: number; ms: number; lastAt: number; lastError?: string }
export interface Problem { part: string; detail: string; sig: string; file?: string; owner?: string }
export interface Lesson { part: string; learnable: string; text: string; from: 'model' | 'error'; on: boolean }
export interface Round {
  id: string; at: number; source: string; request: string; ms: number;
  verdict: 'good' | 'problems' | 'bad';
  parts: Array<{ part: string; n: number; failed: number; ms: number }>;
  problems: Problem[];
  slow: string[];
  lessons: Lesson[];
  rated?: boolean;
}
export interface Issue extends Problem { id: string; open: boolean; rounds: number; firstAt: number; lastAt: number; okSince: number; closed?: string }
interface Saved { parts: Record<string, PartStat>; issues: Issue[]; tried: string[]; next: number }

interface Open { id: string; at: number; source: string; request: string; mine: boolean; parts: Map<string, { n: number; failed: number; ms: number; slow: boolean }>; problems: Problem[]; seen: Set<string> }

const clean = (t: string, max: number): string => hideKeys(hidePasswords(t)).replace(/\s+/g, ' ').trim().slice(0, max);
const keyOf = (kind: string, id: string): string => `${kind}:${id}`;

/** One failure's fingerprint: the same thing going wrong twice has the same one, whatever the numbers and paths in it. */
export function signature(part: string, detail: string): string {
  return `${part}|${detail.toLowerCase().replace(/(["'`]).{1,80}?\1/g, '_').replace(/(?:[a-z]:)?[\\/][\w./\\ &-]+/g, '/').replace(/\b[0-9a-f]{6,}\b|\d+/g, '#').replace(/\s+/g, ' ').slice(0, 140)}`;
}

/** The first file of this app in an error's stack, as it is called in the repository. */
export function fileOf(stack: string | undefined): string | undefined {
  for (const l of (stack ?? '').split('\n')) {
    const m = /((?:interface|plugin_manager|plugins|src|scripts|asi_core|models(?: |%20)&&(?: |%20)skills)\/[^:()]+?)\.(js|mjs|cjs|ts):(\d+)/.exec(l);
    if (!m || /plugin_manager\/(?:observe|loop|host)$/.test(m[1])) continue;
    const base = m[1].replace(/%20/g, ' ');
    // What runs is compiled; the catalogue names the source.
    const source = [`${base}.ts`, `${base}.${m[2]}`].find(f => ownersOf(f).length > 0) ?? `${base}.${m[2]}`;
    return `${source}`;
  }
  return undefined;
}

export interface ReviewOptions {
  dataDir?: string;
  /** The model that words a lesson; null when none is ready (the error's own words are used). */
  model?: () => LoopModel | null;
  /** Whether what this message asked may be written down. */
  mine?: () => boolean;
}

export class RoundReview {
  private readonly dir: string;
  private readonly als = new AsyncLocalStorage<Open>();
  private saved: Saved;
  private recent: Round[];
  private queue: Promise<void> = Promise.resolve();
  private waiting = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private off: Array<() => void> = [];
  private n = 0;
  private lines = 0;

  constructor(private o: ReviewOptions = {}) {
    this.dir = workbenchRoot(o.dataDir);
    this.saved = this.load();
    this.recent = this.loadRounds();
  }

  private load(): Saved {
    try {
      const v = JSON.parse(readFileSync(path.join(this.dir, 'round-review.json'), 'utf8'));
      return { parts: v.parts ?? {}, issues: Array.isArray(v.issues) ? v.issues : [], tried: Array.isArray(v.tried) ? v.tried : [], next: Number(v.next) || 1 };
    } catch { return { parts: {}, issues: [], tried: [], next: 1 }; }
  }
  private loadRounds(): Round[] {
    const by = new Map<string, Round>();
    try { for (const l of readFileSync(path.join(this.dir, 'rounds.jsonl'), 'utf8').split('\n')) { if (!l) continue; try { const r = JSON.parse(l) as Round; if (r.id) by.set(r.id, r); this.lines++; } catch { /* a torn line */ } } } catch { /* none yet */ }
    return [...by.values()].slice(-MAX_ROUNDS);
  }

  // ── listening ──

  get listening(): boolean { return this.off.length > 0; }

  start(): void {
    if (this.listening) return;
    this.off.push(onPart(r => this.hear(r)));
    setRounds((source, request, run) => this.round(source, request, run));
    this.off.push(() => setRounds(null));
    const flush = () => this.flush();
    process.once('exit', flush);
    this.off.push(() => process.off('exit', flush));
  }
  stop(): void { for (const f of this.off.splice(0)) f(); this.flush(); }

  /** One message's work. A chain inside it (the brain in the runner, a sub-agent in a job) belongs to the same round. */
  private async round<T>(source: string, request: string, run: () => Promise<T>): Promise<T> {
    if (this.als.getStore()) return run();
    const mine = (this.o.mine ?? isOwnerOrAdmin)();
    const open: Open = { id: `${Date.now().toString(36)}${(this.n++ % 1296).toString(36).padStart(2, '0')}`, at: Date.now(), source, request: mine ? clean(request, 160) : '', mine, parts: new Map(), problems: [], seen: new Set() };
    try { return await this.als.run(open, run); }
    catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      if (!open.problems.length) this.problem(open, keyOf('step', source), e.message, e.stack);
      throw err;
    } finally { this.finish(open); }
  }

  private hear(r: PartReport): void {
    const key = keyOf(r.kind, r.id);
    const st = this.saved.parts[key] ??= { kind: r.kind, id: r.id, uses: 0, ok: 0, held: 0, ms: 0, lastAt: 0 };
    st.lastAt = Date.now();
    this.touch();
    if (r.held) { st.held++; return; }
    const open = this.als.getStore();
    // The same error on its way up through the parts around it is one failure, of the part it started in.
    const carried = !r.ok && !!open && !!r.stack && open.seen.has(r.stack);
    if (carried) return;
    const average = st.ok ? st.ms / st.ok : 0;
    const slow = r.ok && st.ok >= 5 && r.ms > SLOW_MS && r.ms > average * SLOW_TIMES;
    st.uses++;
    if (r.ok) { st.ok++; st.ms += Math.max(0, r.ms); } else st.lastError = clean(r.detail ?? 'It failed.', 300);
    if (r.ok) for (const i of this.saved.issues) if (i.open && i.part === key && ++i.okSince >= CLEAR_AFTER) { i.open = false; i.closed = `worked ${CLEAR_AFTER} times since`; }
    if (open) {
      const p = open.parts.get(key) ?? { n: 0, failed: 0, ms: 0, slow: false };
      p.n++; p.ms += Math.max(0, r.ms); if (!r.ok) p.failed++; p.slow ||= slow;
      open.parts.set(key, p);
      if (r.stack && !r.ok) open.seen.add(r.stack);
    }
    if (!r.ok) {
      if (open) this.problem(open, key, r.detail ?? 'It failed.', r.stack);
      else this.issue(this.describe(key, r.detail ?? 'It failed.', r.stack), AT_ONCE.has(r.kind));
    }
  }

  private describe(part: string, detail: string, stack?: string): Problem {
    const file = fileOf(stack), owner = file ? ownersOf(file)[0]?.id : undefined;
    const d = clean(detail, 400);
    return { part, detail: d, sig: signature(part, d), ...(file ? { file } : {}), ...(owner ? { owner } : {}) };
  }
  private problem(open: Open, part: string, detail: string, stack?: string): void {
    const p = this.describe(part, detail, stack);
    if (!open.problems.some(x => x.sig === p.sig) && open.problems.length < 20) open.problems.push(p);
  }

  // ── the review ──

  private finish(open: Open): void {
    if (!open.parts.size && !open.problems.length) return;
    const round: Round = {
      id: open.id, at: open.at, source: open.source, request: open.request, ms: Date.now() - open.at,
      verdict: open.problems.length ? 'problems' : 'good',
      parts: [...open.parts].map(([part, p]) => ({ part, n: p.n, failed: p.failed, ms: p.ms })).sort((a, b) => b.ms - a.ms).slice(0, 60),
      problems: open.problems, slow: [...open.parts].filter(([, p]) => p.slow).map(([k]) => k), lessons: [],
    };
    this.recent.push(round);
    if (this.recent.length > MAX_ROUNDS) this.recent.shift();
    for (const p of round.problems) this.issue(p, AT_ONCE.has(p.part.split(':')[0] as PartKind));
    this.write(round);
    // Another account's round is counted, but nothing it said is given to the model or learned from.
    if (round.problems.length && open.mine) this.later(() => this.learnFrom(round));
  }

  /** Some failures are open at once; one of use is a lesson first, and a problem only when it comes back. */
  private issue(p: Problem, now: boolean): void {
    const at = Date.now();
    const had = this.saved.issues.find(i => i.sig === p.sig);
    if (had) { had.rounds++; had.lastAt = at; had.okSince = 0; had.detail = p.detail; if (now || had.rounds >= 2) { had.open = true; delete had.closed; } }
    else {
      this.saved.issues.push({ ...p, id: String(this.saved.next++), open: now, rounds: 1, firstAt: at, lastAt: at, okSince: 0 });
      if (this.saved.issues.length > MAX_ISSUES) { const i = this.saved.issues.findIndex(x => !x.open); this.saved.issues.splice(Math.max(0, i), 1); }
    }
    this.touch();
  }

  /** The model is asked behind everything else, one thing at a time, and never for more than a few rounds back. */
  private later(fn: () => Promise<void>): void {
    if (this.waiting >= 5) return;
    this.waiting++;
    this.queue = this.queue.then(() => runBehind(() => this.als.exit(fn))).catch(() => undefined).finally(() => { this.waiting--; });
  }
  /** Until what is waiting has been looked at (tests, and leaving). */
  settled(): Promise<void> { return this.queue; }

  private async learnFrom(round: Round): Promise<void> {
    const lessons = round.problems.filter(p => USED.has(p.part.split(':')[0] as PartKind)).slice(0, LESSONS_PER_ROUND);
    for (const p of lessons) {
      // One try per failure: a note that did not help is not written again for the same thing. If it comes back it is a problem.
      if (this.saved.tried.includes(p.sig)) continue;
      const id = this.learnableFor(p.part);
      if (!id) continue;
      this.saved.tried.push(p.sig);
      this.saved.tried = this.saved.tried.slice(-MAX_TRIED);
      const now = String(learnablesSummary().items.find(i => i.id === id)?.value ?? '');
      const said = await this.word(p, round.request, now);
      const lesson: Lesson = { part: p.part, learnable: id, text: said.text, from: said.from, on: proposeNow(id, said.text, `round ${round.id}: ${p.detail.slice(0, 120)}`) };
      round.lessons.push(lesson);
      this.touch();
      this.write(round);
    }
  }

  private learnableFor(part: string): string | null {
    const at = part.indexOf(':');
    const kind = part.slice(0, at), name = part.slice(at + 1);
    const id = kind === 'tool' ? `harness:note:${name}` : partId(kind as NotedKind, name);
    if (!learnables().some(l => l.id === id)) {
      try { registerLearnable(kind === 'tool' ? toolNoteLearnable(name, '') : partLearnable(kind as NotedKind, name)); } catch { return null; }
    }
    return id;
  }

  private async word(p: Problem, request: string, now: string): Promise<{ text: string; from: Lesson['from'] }> {
    const own = { text: `${now ? `${now} ` : ''}It has failed with: ${p.detail.replace(/^\(Call read as [^\n]*?\.\)\s*/, '').replace(/^\[not done\]\s*/, '').slice(0, 110)} Check for that first.`, from: 'error' as const };
    const model = this.o.model?.() ?? null;
    // The tool itself says which arguments it takes. A model putting that in its own words can get it wrong (it did: "use the action read").
    if (!model || EXACT.test(p.detail)) return own;
    try {
      const out = await model([
        { role: 'system', content: 'You review how an AI agent used one of its parts, and write ONE short note (at most 25 words) that would keep the same thing from going wrong again. Say what to do, not what happened. Make it a rule for the next jobs too: leave out the names of files, people and values from this one. Answer with only the note.' },
        { role: 'user', content: `The part: ${p.part}\nWhat was asked: ${request || '(not kept)'}\nWhat went wrong: ${p.detail}\nThe note now: ${now || '(none)'}` },
      ], { maxTokens: 120 });
      const t = clean(out.replace(/^```\w*\n?|```\s*$/g, '').replace(/^(?:note|answer)\s*:\s*/i, '').replace(/^["']|["']$/g, ''), 200);
      return t.length >= 8 ? { text: t, from: 'model' } : own;
    } catch { return own; }
  }

  /** The person's thumbs on the last reply. A thumbs down asks for a line of guidance, on trial like everything else. */
  feedback(good: boolean): Round | null {
    const r = this.recent.filter(x => Date.now() - x.at - x.ms < 30 * 60_000).pop();
    if (!r || r.rated === good) return r ?? null;
    r.rated = good;
    r.verdict = good ? (r.problems.length ? 'problems' : 'good') : 'bad';
    this.write(r);
    if (!good && r.request) {
      this.later(async () => {
        const model = this.o.model?.() ?? null;
        const cur = learnablesSummary().items.find(i => i.id === 'harness:guide');
        if (!model || !cur || !Array.isArray(cur.value)) return;
        const out = await model([
          { role: 'system', content: 'A person gave an AI agent\'s reply a thumbs down. Write ONE short line of guidance (at most 25 words) that would likely have made it better. Answer with only that line.' },
          { role: 'user', content: `What was asked: ${r.request}\nWhat it used: ${r.parts.filter(p => p.part.startsWith('tool:')).map(p => p.part.slice(5)).join(', ') || 'nothing'}\nWhat went wrong on the way: ${r.problems.map(p => p.detail).join('; ') || 'nothing it noticed'}\nIts guidance now:\n${(cur.value as string[]).map(l => `- ${l}`).join('\n') || '(none)'}` },
        ], { maxTokens: 120 });
        const text = clean(out, 240);
        if (text.length < 8) return;
        r.lessons.push({ part: 'agent:build', learnable: 'harness:guide', text, from: 'model', on: proposeNow('harness:guide', [...(cur.value as string[]), text].slice(-12), `a thumbs down on round ${r.id}`) });
        this.write(r);
      });
    }
    return r;
  }

  // ── reading it ──

  rounds(n = 50): Round[] { return this.recent.slice(-n).reverse(); }
  issues(): Issue[] { return [...this.saved.issues].sort((a, b) => Number(b.open) - Number(a.open) || b.lastAt - a.lastAt); }
  closeIssue(id: string): boolean {
    const i = this.saved.issues.find(x => x.id === id && x.open);
    if (!i) return false;
    i.open = false; i.closed = 'closed by you'; i.rounds = 0;
    this.touch();
    return true;
  }
  parts(): Array<PartStat & { avgMs: number }> {
    return Object.values(this.saved.parts).map(p => ({ ...p, avgMs: p.ok ? Math.round(p.ms / p.ok) : 0 })).sort((a, b) => b.lastAt - a.lastAt);
  }
  /** Every plugin the app is made of, with the open problems in its files. */
  plugins(): Array<{ id: string; what: string; open: number }> {
    const open = new Map<string, number>();
    for (const i of this.saved.issues) if (i.open && i.owner) open.set(i.owner, (open.get(i.owner) ?? 0) + 1);
    return CATALOGUE.map(p => ({ id: p.id, what: p.what, open: open.get(p.id) ?? 0 }));
  }

  fixPrompt(i: Issue): string {
    return [
      `Something in this app keeps going wrong. Find out why and fix the cause.`,
      `Part: ${i.part}`, `What went wrong: ${i.detail}`, `Seen in ${i.rounds} round${i.rounds === 1 ? '' : 's'}.`,
      i.file ? `The error came from ${i.file}${i.owner ? ` (plugin ${i.owner})` : ''}. Start there.` : 'Find the code of that part first.',
      'Read the code before changing it, make the smallest change that fixes the cause (never hide the error), and run the check or test that covers it. If the cause is not in this folder, say what it is and change nothing.',
    ].join('\n');
  }

  /** In words, for /learned. */
  tell(): string {
    if (!this.listening && !this.recent.length) return 'The round review is off. /harness on turns it on with the rest.';
    const r = this.recent, parts = this.parts(), items = learnablesSummary().items;
    const kept = items.filter(i => i.history.length), trying = items.filter(i => i.trying), open = this.issues().filter(i => i.open);
    const show = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v)).slice(0, 160);
    return [
      `${r.length} rounds reviewed, ${r.filter(x => x.verdict === 'good').length} without a problem. ${parts.length} parts have been seen at work.`,
      trying.length ? `On trial:\n${trying.map(i => `${i.id}: ${show(i.trying!.value)} (${i.trying!.ok} of ${i.trying!.uses} worked so far)`).join('\n')}` : 'Nothing is on trial.',
      kept.length ? `Kept, because it did better:\n${kept.map(i => `${i.id}: ${show(i.value)}`).join('\n')}` : 'Nothing has earned its place yet.',
      open.length ? `Open problems:\n${open.slice(0, 10).map(i => `#${i.id} ${i.part}: ${i.detail.slice(0, 160)}`).join('\n')}\n/fix <number> has the agent mend one.` : 'No open problems.',
    ].join('\n\n');
  }

  // ── keeping it ──

  private write(r: Round): void {
    try {
      mkdirSync(this.dir, { recursive: true });
      const file = path.join(this.dir, 'rounds.jsonl');
      // A round is written again when something is added to it; the last line with its id counts.
      if (++this.lines > MAX_ROUNDS * 3) { writeFileAtomic(file, `${this.recent.map(x => JSON.stringify(x)).join('\n')}\n`); this.lines = this.recent.length; }
      else appendFileSync(file, `${JSON.stringify(r)}\n`);
    } catch { /* a full disk never breaks a turn */ }
  }
  private touch(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), 2000);
    (this.timer as { unref?: () => void }).unref?.();
  }
  flush(): void {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; } else return;
    const keys = Object.keys(this.saved.parts);
    if (keys.length > MAX_PARTS) for (const k of keys.sort((a, b) => this.saved.parts[a].lastAt - this.saved.parts[b].lastAt).slice(0, keys.length - MAX_PARTS)) delete this.saved.parts[k];
    try { mkdirSync(this.dir, { recursive: true }); writeJsonAtomic(path.join(this.dir, 'round-review.json'), this.saved); } catch { /* tried again with the next report */ }
  }
}

let shared: RoundReview | null = null;
let modelFor: () => LoopModel | null = () => null;
/** The one review of this app. It listens only once started (the runner does that, with the switch). */
export const roundReview = (): RoundReview => (shared ??= new RoundReview({ model: () => modelFor() }));
export function useReviewModel(m: () => LoopModel | null): void { modelFor = m; }
