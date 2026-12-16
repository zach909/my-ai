/**
 * The harness settings that self-improvement may change (self-improve.ts), and nothing else: extra lines of guidance
 * for the agent, a note added to a tool's description, the step limit and how much of a tool result it sees.
 * Permissions, approvals, the tool gate, the tools themselves and the measurement are not in here, so no improvement
 * can touch them. Kept in <workbench>/harness-config.json with every version, so any change can be undone.
 *
 * Node built-ins and this repository's own modules only.
 */
import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from '../../models && skills/core/atomic-write.js';
import { workbenchRoot } from './paths.js';

export interface HarnessConfig {
  /** Extra lines after the agent guide. */
  guide?: string[];
  /** A short note added to one tool's description, by tool name. */
  toolNotes?: Record<string, string>;
  maxSteps?: number;
  resultChars?: number;
}
export interface HarnessConfigFile { approved: HarnessConfig; versions: Array<{ at: string; why: string; config: HarnessConfig }> }

export const MAX_GUIDE_LINES = 12;
export const GUIDE_CHARS = 240;
export const NOTE_CHARS = 200;
export const CONFIG_KEYS = ['guide', 'toolNotes', 'maxSteps', 'resultChars'] as const;

const clean = (s: unknown, max: number): string => String(s ?? '').replace(/[\x00-\x1f\x7f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** A config checked and bounded; unknown keys are dropped. */
export function cleanConfig(raw: unknown): HarnessConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: HarnessConfig = {};
  if (Array.isArray(r.guide)) { const g = [...new Set(r.guide.map(x => clean(x, GUIDE_CHARS)).filter(x => x.length >= 8))].slice(0, MAX_GUIDE_LINES); if (g.length) out.guide = g; }
  if (r.toolNotes && typeof r.toolNotes === 'object') {
    const n: Record<string, string> = {};
    for (const [k, v] of Object.entries(r.toolNotes as Record<string, unknown>).slice(0, 40)) if (/^[a-z][a-z0-9_]{0,40}$/.test(k) && clean(v, NOTE_CHARS).length >= 4) n[k] = clean(v, NOTE_CHARS);
    if (Object.keys(n).length) out.toolNotes = n;
  }
  const ms = Number(r.maxSteps); if (Number.isInteger(ms) && ms >= 2 && ms <= 40) out.maxSteps = ms;
  const rc = Number(r.resultChars); if (Number.isInteger(rc) && rc >= 1000 && rc <= 30_000) out.resultChars = rc;
  return out;
}

const fileOf = (dataDir?: string) => path.join(workbenchRoot(dataDir), 'harness-config.json');
let cache: { file: string; mtime: number; value: HarnessConfigFile } | null = null;

export function loadHarnessConfig(dataDir?: string): HarnessConfigFile {
  const file = fileOf(dataDir);
  try {
    const mtime = statSync(file).mtimeMs;
    if (cache && cache.file === file && cache.mtime === mtime) return cache.value;
    const v = JSON.parse(readFileSync(file, 'utf8')) as HarnessConfigFile;
    const value = { approved: cleanConfig(v.approved), versions: Array.isArray(v.versions) ? v.versions.slice(-50) : [] };
    cache = { file, mtime, value };
    return value;
  } catch { return { approved: {}, versions: [] }; }
}
/** The approved settings the agent runs with. NEUROCLAW_HARNESS_CONFIG=off runs with none. */
export const harnessConfig = (dataDir?: string): HarnessConfig => (/^(0|off)$/i.test(process.env.NEUROCLAW_HARNESS_CONFIG ?? '') ? {} : loadHarnessConfig(dataDir).approved);

export function saveHarnessConfig(config: HarnessConfig, why: string, dataDir?: string): HarnessConfigFile {
  const cur = loadHarnessConfig(dataDir);
  const approved = cleanConfig(config);
  const value = { approved, versions: [...cur.versions, { at: new Date().toISOString(), why: clean(why, 300), config: cur.approved }].slice(-50) };
  writeJsonAtomic(fileOf(dataDir), value);
  cache = null;
  return value;
}
/** Back to the version before the last change. */
export function undoHarnessConfig(dataDir?: string): HarnessConfig | null {
  const cur = loadHarnessConfig(dataDir);
  const last = cur.versions[cur.versions.length - 1];
  if (!last) return null;
  writeJsonAtomic(fileOf(dataDir), { approved: last.config, versions: cur.versions.slice(0, -1) });
  cache = null;
  return last.config;
}

// ── changes waiting to be measured ──

/**
 * A change to the harness that a self-editing tool asked for (extensions.ts kind "self"). It is never applied here:
 * the self-improvement loop (self-improve.ts) measures queued changes first and keeps one only if it passes more jobs.
 */
export interface QueuedChange { kind: 'guide' | 'tool_note'; text: string; tool?: string; why?: string; by: string; at: string }
export const MAX_QUEUED = 50;
const queueOf = (dataDir?: string) => path.join(workbenchRoot(dataDir), 'self-proposals.jsonl');
export function queuedChanges(dataDir?: string): QueuedChange[] {
  try { return readFileSync(queueOf(dataDir), 'utf8').split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l) as QueuedChange]; } catch { return []; } }); } catch { return []; }
}
export function queueChange(c: Omit<QueuedChange, 'at'>, dataDir?: string): number {
  const all = queuedChanges(dataDir);
  if (all.length >= MAX_QUEUED) throw new Error(`${MAX_QUEUED} changes are already waiting to be measured`);
  mkdirSync(path.dirname(queueOf(dataDir)), { recursive: true });
  appendFileSync(queueOf(dataDir), JSON.stringify({ ...c, at: new Date().toISOString() }) + '\n');
  return all.length + 1;
}
/** The oldest waiting change, taken off the queue. */
export function takeQueuedChange(dataDir?: string): QueuedChange | null {
  const all = queuedChanges(dataDir);
  if (!all.length) return null;
  mkdirSync(path.dirname(queueOf(dataDir)), { recursive: true });
  writeFileSync(queueOf(dataDir), all.slice(1).map(c => JSON.stringify(c)).join('\n') + (all.length > 1 ? '\n' : ''));
  return all[0];
}
