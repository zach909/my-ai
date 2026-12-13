/**
 * Behaviour-dial profiles: named sets of the chat page's dials (effort = how persistent the agent is, questions = how
 * often it stops to ask, neurons = how confident it acts) that switch by themselves by the time of day, or by the app
 * in use when the caller knows it (a trigger that fired for a program, an event from KOS).
 *
 *   work    weekdays 9-17: keeps going, few questions
 *   chill   evenings 18-23: lighter effort, asks more
 *
 * The owner can change, add or remove profiles (POST /api/dials/profiles), and pick one by hand on the chat page,
 * which wins over the clock until they pick "Auto" again. A task can carry its own dials (autonomy.ts TaskDials),
 * which win over the profile for that task only.
 *
 * Stored in <workbench>/dial-profiles.json. Node built-ins and this repository's own modules only.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from '../../models && skills/core/atomic-write.js';
import { workbenchRoot } from './paths.js';

export interface DialProfile {
  name: string;
  effort: number;
  questions: number;
  neurons?: number;
  /** [from, to) in local hours, 0-24; from > to wraps past midnight. */
  hours?: [number, number];
  /** 0 = Sunday ... 6 = Saturday. Missing = every day. */
  days?: number[];
  /** Lower-case parts of program names: active when the app in use contains one. Wins over hours. */
  apps?: string[];
}

export interface ProfilesFile { profiles: DialProfile[]; /** The owner's pick; null or missing = by the clock. */ chosen?: string | null }

export const DEFAULT_PROFILES: DialProfile[] = [
  { name: 'work', effort: 75, questions: 25, hours: [9, 17], days: [1, 2, 3, 4, 5] },
  { name: 'chill', effort: 40, questions: 60, hours: [18, 23] },
];
export const MAX_PROFILES = 12;

const clamp = (v: unknown, lo = 0, hi = 100): number | undefined => {
  const n = Number(v);
  return v === undefined || v === null || !Number.isFinite(n) ? undefined : Math.round(Math.min(hi, Math.max(lo, n)));
};

/** One profile, checked; throws with what is wrong. */
export function cleanProfile(raw: unknown): DialProfile {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = String(r.name ?? '').toLowerCase().replace(/[^a-z0-9 -]+/g, '').trim().slice(0, 24);
  if (!name) throw new Error('A profile needs a name.');
  const effort = clamp(r.effort), questions = clamp(r.questions);
  if (effort === undefined || questions === undefined) throw new Error(`Profile ${name}: effort and questions are 0-100.`);
  const p: DialProfile = { name, effort, questions };
  const neurons = clamp(r.neurons);
  if (neurons !== undefined) p.neurons = neurons;
  if (Array.isArray(r.hours) && r.hours.length === 2) {
    const a = clamp(r.hours[0], 0, 24), b = clamp(r.hours[1], 0, 24);
    if (a !== undefined && b !== undefined && a !== b) p.hours = [a, b];
  }
  if (Array.isArray(r.days)) { const d = [...new Set(r.days.map(x => clamp(x, 0, 6)).filter((x): x is number => x !== undefined))]; if (d.length) p.days = d.sort(); }
  if (Array.isArray(r.apps)) { const a = r.apps.map(x => String(x).toLowerCase().replace(/[^\x20-\x7e]/g, '').trim().slice(0, 40)).filter(Boolean).slice(0, 10); if (a.length) p.apps = a; }
  return p;
}

const fileOf = (dataDir?: string) => path.join(workbenchRoot(dataDir), 'dial-profiles.json');

export function loadProfiles(dataDir?: string): ProfilesFile {
  try {
    const v = JSON.parse(readFileSync(fileOf(dataDir), 'utf8')) as ProfilesFile;
    const profiles = Array.isArray(v.profiles) ? v.profiles.flatMap((p) => { try { return [cleanProfile(p)]; } catch { return []; } }) : DEFAULT_PROFILES;
    return { profiles, chosen: typeof v.chosen === 'string' && profiles.some(p => p.name === v.chosen) ? v.chosen : null };
  } catch { return { profiles: DEFAULT_PROFILES.map(p => ({ ...p })), chosen: null }; }
}

export function saveProfiles(next: { profiles?: unknown; chosen?: unknown }, dataDir?: string): ProfilesFile {
  const cur = loadProfiles(dataDir);
  let profiles = cur.profiles;
  if (next.profiles !== undefined) {
    if (!Array.isArray(next.profiles)) throw new Error('profiles must be a list');
    profiles = next.profiles.slice(0, MAX_PROFILES).map(cleanProfile);
    if (new Set(profiles.map(p => p.name)).size !== profiles.length) throw new Error('Two profiles have the same name.');
  }
  let chosen = cur.chosen ?? null;
  if (next.chosen !== undefined) chosen = next.chosen === null || next.chosen === '' || next.chosen === 'auto' ? null : String(next.chosen);
  if (chosen && !profiles.some(p => p.name === chosen)) throw new Error(`No profile called ${chosen}.`);
  const out = { profiles, chosen };
  writeJsonAtomic(fileOf(dataDir), out);
  return out;
}

function inHours(h: number, [a, b]: [number, number]): boolean { return a < b ? h >= a && h < b : h >= a || h < b; }

/**
 * The profile in force now: the owner's pick; else one whose apps match the app in use; else one whose hours (and
 * days) hold now; else none (the page's own dials are used).
 */
export function activeProfile(file: ProfilesFile, at: Date = new Date(), app?: string | null): { profile: DialProfile | null; why: string } {
  if (file.chosen) { const p = file.profiles.find(x => x.name === file.chosen); if (p) return { profile: p, why: 'chosen by you' }; }
  const a = (app ?? '').toLowerCase();
  if (a) { const p = file.profiles.find(x => x.apps?.some(s => a.includes(s))); if (p) return { profile: p, why: `you are in ${app}` }; }
  const h = at.getHours() + at.getMinutes() / 60, d = at.getDay();
  const p = file.profiles.find(x => x.hours && inHours(h, x.hours) && (!x.days || x.days.includes(d)));
  return p ? { profile: p, why: `${String(p.hours![0]).padStart(2, '0')}:00-${String(p.hours![1]).padStart(2, '0')}:00` } : { profile: null, why: 'no profile for now' };
}

/** The dials for one piece of work: its own override first, then the profile, then the page's (or nothing). */
export function dialsFor(own: { effort?: number; questions?: number } | undefined, profile: DialProfile | null, page?: { effort?: number | null; questions?: number | null }): { effort?: number; questions?: number } {
  return {
    effort: own?.effort ?? profile?.effort ?? (page?.effort ?? undefined),
    questions: own?.questions ?? profile?.questions ?? (page?.questions ?? undefined),
  };
}
