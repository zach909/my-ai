/**
 * The AI makes itself better after hard tasks (Zach, Dec 16: "The ai should edit it self every hard task to make
 * extensions and plugins to and hive mind and ... To continue it make it self better").
 *
 *   1. After a task the tool loop found hard (many steps, failed steps, or it ran out of steps or went round in a
 *      circle), the AI looks back at it once with only the extension builder's tools: if a new tool (or connector)
 *      would have made it easier, or would make the next task like it easier, it makes one. Nothing is forced: it
 *      may answer that nothing would help.
 *   2. A tool it makes this way grows a net skill of its own (feature-skills.ts), first awake for everything and
 *      taught a gate at the next teaching run, with the task it came from as its first example.
 *   3. It is on trial: after its first TRIAL_USES uses it is kept only if at least TRIAL_PASS of them worked;
 *      otherwise it is switched off (the owner's rule: what makes the AI worse does not stay on).
 *   4. A kept tool (and skins and pictures) goes to the hive: <data>/hive/extensions/, the board every hive agent
 *      and every other NeuroClaw that shares the folder reads. What comes in from the hive waits for the owner's
 *      Accept. Shell, fetch, chain tools and connectors are never shared: they run things, so they stay on the
 *      computer that made them, behind its own Accept.
 *   5. It keeps going: every IMPROVE_EVERY hard tasks it runs a round of the measured self-improvement loop
 *      (self-improve.ts) on its own harness settings. Started by the AI, a win is only proposed to the owner, unless
 *      NEUROCLAW_SELF_EXTEND=full, where a measured win is kept.
 *
 * The existing gates still apply to everything: make_tool goes through the agent's tool gate, a shell, fetch or chain
 * tool waits for the owner's Accept before it can run, a connector too, and the autonomy stop switch stops all of it.
 *
 * Off unless NEUROCLAW_SELF_EXTEND=on (or full). Node built-ins and this repository's own modules only.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from '../../models && skills/core/atomic-write.js';
import { dataRoot } from '../platform/app-paths.js';
import { workbenchRoot } from './paths.js';
import { runToolLoop, type LoopModel, type LoopResult } from './tool-loop.js';
import { NAME, checkSkin, checkToolSpec, cleanSvg, extensionTools, type Extension, type Extensions } from './extensions.js';
import { isKilled } from './autonomy.js';
import type { AgentTool, ToolContext } from './agent-tools.js';

export const TRIAL_USES = 5;
export const TRIAL_PASS = 0.6;
export const IMPROVE_EVERY = 5;

export function selfExtendMode(env: NodeJS.ProcessEnv = process.env): 'off' | 'on' | 'full' {
  const v = (env.NEUROCLAW_SELF_EXTEND ?? '').trim().toLowerCase();
  return v === 'full' ? 'full' : /^(1|on|true|yes)$/.test(v) ? 'on' : 'off';
}

/** A hard task: one that took many steps, had steps fail, or did not end in a plain answer. */
export function isHardTask(r: Pick<LoopResult, 'steps' | 'stoppedBy'>): boolean {
  if (r.stoppedBy === 'max-steps' || r.stoppedBy === 'repeat' || r.stoppedBy === 'time-limit') return true;
  const failed = r.steps.filter(s => !s.ok).length;
  return r.steps.length >= 6 || failed >= 2;
}

export interface Trial { task: string; made: string; uses: number; ok: number; status: 'trial' | 'kept' | 'dropped'; shared?: boolean }
interface Ledger { hardTasks: number; trials: Record<string, Trial>; improveRuns: number }

export class SelfExtendLedger {
  readonly file: string;
  constructor(dataDir?: string) { this.file = path.join(workbenchRoot(dataDir), 'self-extend.json'); }
  read(): Ledger {
    try { const v = JSON.parse(readFileSync(this.file, 'utf8')); return { hardTasks: Number(v.hardTasks) || 0, trials: v.trials && typeof v.trials === 'object' ? v.trials : {}, improveRuns: Number(v.improveRuns) || 0 }; }
    catch { return { hardTasks: 0, trials: {}, improveRuns: 0 }; }
  }
  write(l: Ledger): void { writeJsonAtomic(this.file, l); }
}

export const REFLECT = [
  'You just finished a task that was hard for you. Look back at it once.',
  'If a new tool would have made it easier, or would make the next task like it easier, make that tool now with make_tool: a template tool for text you keep writing the same way, a shell tool for a command you keep running, a chain tool for tools you keep calling in the same order. Or propose a connector with add_connector if a tool server would help.',
  'If what went wrong was how you worked (not a missing tool), make a self-editing tool with make_self_tool instead: calling it later asks for a line of guidance or a tool note, which is measured and kept only if it helps.',
  'Make at most one thing, give it a clear name and a description that says when to use it, and say in "why" which task it is for. Do not remake something that is already there (list_extensions shows what is).',
  'If nothing would really help, make nothing and answer: NONE.',
].join('\n');

export interface AfterTaskDeps {
  model: LoopModel;
  ext: Extensions;
  ctx: ToolContext;
  /** Tool names already taken. */
  known: () => string[];
  /** A tool the AI made grows a feature skill of its own (the open model's feature-skills.ts). */
  grow?: (tool: { name: string; description: string; examples: string[] }) => Promise<void> | void;
  /** The measured self-improvement loop (self-improve.ts improveHarness), started every IMPROVE_EVERY hard tasks. */
  improve?: (byOwner: boolean) => Promise<unknown>;
  log?: (kind: string, text: string) => void;
  dataDir?: string;
  env?: NodeJS.ProcessEnv;
}

export interface AfterTaskResult { hard: boolean; made: string[]; trialsEnded: Array<{ name: string; kept: boolean }>; improved: boolean }

/** Counts the uses of tools on trial and ends a trial after TRIAL_USES uses: kept and shared, or switched off. */
export function recordUses(r: Pick<LoopResult, 'steps'>, deps: { ext: Extensions; dataDir?: string; hiveDir?: string; log?: (kind: string, text: string) => void }): Array<{ name: string; kept: boolean }> {
  const ledger = new SelfExtendLedger(deps.dataDir);
  const l = ledger.read();
  const ended: Array<{ name: string; kept: boolean }> = [];
  for (const s of r.steps) {
    const t = l.trials[s.tool];
    if (!t || t.status !== 'trial') continue;
    t.uses++;
    if (s.ok) t.ok++;
    if (t.uses >= TRIAL_USES) {
      const kept = t.ok / t.uses >= TRIAL_PASS;
      t.status = kept ? 'kept' : 'dropped';
      if (!kept) deps.ext.set('tool', s.tool, 'off');
      else {
        const e = deps.ext.list().find(x => x.kind === 'tool' && x.name === s.tool);
        if (e) t.shared = shareToHive(e, deps.ext, deps.hiveDir);
      }
      deps.log?.('planted', `${kept ? 'kept' : 'switched off'} the tool ${s.tool} it made: ${t.ok} of ${t.uses} uses worked${kept && t.shared ? '; shared with the hive' : ''}`);
      ended.push({ name: s.tool, kept });
    }
  }
  ledger.write(l);
  return ended;
}

/** After every task through the harness: trials counted; after a hard one, a look back that may make a tool; and every few, self-improvement. */
export async function afterTask(prompt: string, r: LoopResult, deps: AfterTaskDeps): Promise<AfterTaskResult> {
  const mode = selfExtendMode(deps.env);
  const out: AfterTaskResult = { hard: false, made: [], trialsEnded: [], improved: false };
  if (mode === 'off' || isKilled(deps.dataDir)) return out;
  out.trialsEnded = recordUses(r, { ext: deps.ext, dataDir: deps.dataDir, log: deps.log });
  if (!isHardTask(r)) return out;
  out.hard = true;
  const ledger = new SelfExtendLedger(deps.dataDir);
  const l = ledger.read();
  l.hardTasks++;
  ledger.write(l);
  const before = new Set(deps.ext.list().map(e => `${e.kind}:${e.name}`));
  const tools: AgentTool[] = extensionTools({ ext: () => deps.ext, known: deps.known, log: deps.log }).filter(t => ['make_tool', 'make_self_tool', 'add_connector', 'list_extensions'].includes(t.name));
  const done = r.steps.map(s => `- ${s.tool} ${JSON.stringify(s.arguments ?? {}).slice(0, 160)} -> ${s.ok ? 'worked' : 'failed'}: ${s.result.replace(/\s+/g, ' ').slice(0, 160)}`).join('\n');
  await runToolLoop({
    model: deps.model, tools, ctx: deps.ctx, maxSteps: 3, maxTokens: 700, system: REFLECT,
    prompt: `The task: ${prompt.slice(0, 1500)}\n\nWhat you did (${r.steps.length} steps, ended by: ${r.stoppedBy}):\n${done.slice(0, 5000) || '(no steps)'}\n\nYour answer was: ${r.text.slice(0, 600)}`,
  }).catch(() => null);
  const after = deps.ext.list().filter(e => !before.has(`${e.kind}:${e.name}`));
  const l2 = ledger.read();
  for (const e of after) {
    out.made.push(`${e.kind} ${e.name}`);
    if (e.kind !== 'tool') continue;
    l2.trials[e.name] = { task: prompt.slice(0, 300), made: new Date().toISOString(), uses: 0, ok: 0, status: 'trial' };
    try { await deps.grow?.({ name: e.name, description: String(e.spec.description ?? ''), examples: [prompt.slice(0, 500)] }); } catch { /* the skill grows at the next teaching run instead */ }
    deps.log?.('planted', `after a hard task it made the tool ${e.name} (${String(e.spec.kind)}); on trial for ${TRIAL_USES} uses`);
  }
  ledger.write(l2);
  if (deps.improve && l2.hardTasks % IMPROVE_EVERY === 0) {
    l2.improveRuns++;
    ledger.write(l2);
    try { await deps.improve(mode === 'full'); out.improved = true; } catch { /* a failed round changes nothing */ }
  }
  return out;
}

// ── the hive's board of things the AI made ──

export const hiveExtensionsDir = (dir?: string): string => dir ?? path.join(dataRoot(), 'hive', 'extensions');

/** Only what cannot run anything is shared: template tools, skins and pictures, each checked again. */
export function shareable(e: Extension): boolean {
  if (e.kind === 'tool') return (e.spec as { kind?: string }).kind === 'template';
  return e.kind === 'skin' || e.kind === 'picture';
}

/** Put one thing on the hive's board. Returns whether it was shared. */
export function shareToHive(e: Extension, ext: Extensions, dir?: string): boolean {
  if (!shareable(e) || e.status !== 'on') return false;
  const d = hiveExtensionsDir(dir);
  mkdirSync(d, { recursive: true });
  const svg = e.kind === 'picture' ? ext.picture(e.name) : null;
  if (e.kind === 'picture' && !svg) return false;
  writeJsonAtomic(path.join(d, `${e.kind}-${e.name}.json`), { kind: e.kind, name: e.name, spec: e.spec, ...(svg ? { svg } : {}), by: e.by, shared: new Date().toISOString() });
  return true;
}

/** Take in what the hive shared: each checked here, and each waits for the owner's Accept. */
export function receiveFromHive(ext: Extensions, dir?: string, known: readonly string[] = []): { added: string[]; refused: string[] } {
  const d = hiveExtensionsDir(dir);
  const out = { added: [] as string[], refused: [] as string[] };
  if (!existsSync(d)) return out;
  const have = new Set(ext.list().map(e => `${e.kind}:${e.name}`));
  for (const f of readdirSync(d).filter(n => n.endsWith('.json')).sort()) {
    try {
      const v = JSON.parse(readFileSync(path.join(d, f), 'utf8'));
      const key = `${v.kind}:${v.name}`;
      if (have.has(key)) continue;
      if (v.kind === 'tool') {
        const spec = checkToolSpec({ ...v.spec, name: v.name }, known);
        if (spec.kind !== 'template') throw new Error('only template tools travel');
        ext.add({ kind: 'tool', name: spec.name, status: 'pending', spec: spec as unknown as Record<string, unknown>, by: 'hive', why: 'shared by the hive' });
      } else if (v.kind === 'skin') {
        const s = checkSkin({ ...v.spec, name: v.name });
        ext.add({ kind: 'skin', name: s.name, status: 'pending', spec: s as unknown as Record<string, unknown>, by: 'hive', why: 'shared by the hive' });
      } else if (v.kind === 'picture') {
        if (!NAME.test(String(v.name))) throw new Error('bad picture name');
        const svg = cleanSvg(v.svg);
        ext.savePicture(String(v.name), svg);
        ext.add({ kind: 'picture', name: String(v.name), status: 'pending', spec: { bytes: svg.length }, by: 'hive', why: 'shared by the hive' });
      } else throw new Error('not something the hive shares');
      out.added.push(key);
      have.add(key);
    } catch { out.refused.push(f); }
  }
  return out;
}
