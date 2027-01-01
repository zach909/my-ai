/**
 * One switch for the whole agent harness.
 *
 * The harness is many parts, each behind its own switch and each off by default. Nobody finds six switches, so this is
 * the one that turns them on together:
 *
 *   NEUROCLAW_AGENT_TOOLS   the tool loop itself                   NEUROCLAW_HARNESS_MAX   every extra tool and safeguard
 *   NEUROCLAW_FULL_TOOLS    skills, background agents              NEUROCLAW_SANDBOX       a sealed place to run code
 *   NEUROCLAW_SELF_LEARN    learning from how tasks go             NEUROCLAW_ROUND_REVIEW  the review after every round
 *
 * On the page /agent, with `/harness on`, or NEUROCLAW_HARNESS=full in the environment (which wins over the page).
 * OFF BY DEFAULT, like each of its parts: a model given tools can use one where a plain answer was wanted, and no
 * measurement yet shows that all of it together makes the answers better.
 *
 * A switch the owner set themselves is never touched, on or off. None of the parts loosens a permission: risky tools
 * still wait for a person.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from '../../models && skills/core/atomic-write.js';
import { agentToolsOn } from '../../models && skills/core/tool-zip.js';
import { harnessMaxOn } from './harness-max.js';
import { workbenchRoot } from './paths.js';

export const PARTS: Array<{ env: string; value: string; what: string }> = [
  { env: 'NEUROCLAW_AGENT_TOOLS', value: '1', what: 'Uses tools: files, commands, the web, memory, plugins' },
  { env: 'NEUROCLAW_HARNESS_MAX', value: 'on', what: 'Extra tools, a plan first, a check of the answer, a time limit' },
  { env: 'NEUROCLAW_FULL_TOOLS', value: 'on', what: 'Skill folders, and agents that work in the background' },
  { env: 'NEUROCLAW_SANDBOX', value: 'on', what: 'A sealed place to run code in' },
  { env: 'NEUROCLAW_SELF_LEARN', value: 'on', what: 'Learns from how tasks go, and keeps only what did better' },
  { env: 'NEUROCLAW_ROUND_REVIEW', value: 'on', what: 'Reviews every round: what each part did, and what to change' },
];

const isOn = (v: string | undefined): boolean => /^(1|on|true|yes|full|max)$/i.test((v ?? '').trim());
const isOff = (v: string | undefined): boolean => /^(0|off|false|no)$/i.test((v ?? '').trim());

/** Skill folders and background agents: with the rest of the extras unless set by itself. */
export function fullToolsOn(env: NodeJS.ProcessEnv = process.env): boolean {
  const v = env.NEUROCLAW_FULL_TOOLS;
  return isOn(v) || (!isOff(v) && harnessMaxOn(env));
}
/** The review after every round. */
export const roundReviewOn = (env: NodeJS.ProcessEnv = process.env): boolean => isOn(env.NEUROCLAW_ROUND_REVIEW);

const file = (dataDir?: string): string => path.join(workbenchRoot(dataDir), 'full-harness.json');

/** What the switches this module set were, so off takes back only those. */
const applied = new Set<string>();
const listeners = new Set<(on: boolean) => void>();
/** Hear the switch move while the app runs (the runner starts and stops the learner). */
export function onHarnessSwitch(fn: (on: boolean) => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }

export function savedHarness(dataDir?: string): boolean {
  try { return JSON.parse(readFileSync(file(dataDir), 'utf8')).on === true; } catch { return false; }
}

/** Bring the switches in line with what is wanted. Called when the runner starts and when the switch is moved. */
export function applyHarness(env: NodeJS.ProcessEnv = process.env, dataDir?: string): boolean {
  const forced = env.NEUROCLAW_HARNESS?.trim();
  const on = forced ? isOn(forced) : savedHarness(dataDir);
  for (const p of PARTS) {
    if (on && (env[p.env] ?? '').trim() === '') { env[p.env] = p.value; applied.add(p.env); }
    else if (!on && applied.has(p.env)) { delete env[p.env]; applied.delete(p.env); }
  }
  return on;
}

export function setHarness(on: boolean, env: NodeJS.ProcessEnv = process.env, dataDir?: string): { ok: boolean; on: boolean; reason?: string } {
  if (env.NEUROCLAW_HARNESS?.trim()) return { ok: false, on: isOn(env.NEUROCLAW_HARNESS), reason: 'NEUROCLAW_HARNESS is set where the app was started, and that wins. Take it out to use this switch.' };
  writeJsonAtomic(file(dataDir), { on });
  const now = applyHarness(env, dataDir);
  for (const fn of listeners) { try { fn(now); } catch { /* the switch has moved either way */ } }
  return { ok: true, on: now };
}

export function harnessState(env: NodeJS.ProcessEnv = process.env, dataDir?: string) {
  const forced = env.NEUROCLAW_HARNESS?.trim();
  return {
    on: forced ? isOn(forced) : savedHarness(dataDir), forced: !!forced,
    parts: PARTS.map(p => ({ env: p.env, what: p.what, on: p.env === 'NEUROCLAW_AGENT_TOOLS' ? agentToolsOn(env) : p.env === 'NEUROCLAW_FULL_TOOLS' ? fullToolsOn(env) : isOn(env[p.env]), own: (env[p.env] ?? '').trim() !== '' && !applied.has(p.env) })),
  };
}
