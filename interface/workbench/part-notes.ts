/**
 * What was learned about using one part: a plugin, a sub-agent or a skill. One short note each, added to the place where
 * the model reads about that part, and learned like every other value (learnables.ts): a note is tried side by side with
 * no note, scored only in jobs that really used the part, and kept only when those jobs went better.
 *
 * (Tools have had such notes since self-learning began: `harness:note:<tool>`. Their rule is unchanged.)
 */
import { learnables, learned, registerLearnable, storedLearnables, toolNoteLearnable, type Learnable } from './learnables.js';

export type NotedKind = 'plugin' | 'agent' | 'skill';
export const partId = (kind: NotedKind, id: string): string => `part:${kind}:${id}`;
export const isPartId = (id: string): boolean => id.startsWith('part:');

export function partLearnable(kind: NotedKind, id: string): Learnable<string> {
  const base = toolNoteLearnable(id, '');
  return { ...base, id: partId(kind, id), kind, about: `A note on how to use the ${kind} ${id}` };
}

/** The note for this job, or nothing. Only parts something went wrong with have one. */
export function partNote(kind: NotedKind, id: string): string {
  const lid = partId(kind, id);
  if (!learnables().some(l => l.id === lid)) {
    // Learned before the app was last started: its state is on disk, so it is a learnable again.
    if (!storedLearnables().includes(lid)) return '';
    registerLearnable(partLearnable(kind, id));
  }
  return learned(lid, '');
}

/** The parts of one kind that have a note, or one on trial. */
export function partsWithNotes(kind: NotedKind): string[] {
  const head = `part:${kind}:`;
  return [...new Set([...storedLearnables(), ...learnables().map(l => l.id)])].filter(id => id.startsWith(head)).map(id => id.slice(head.length));
}

/** The parts a job really used, from its tool calls: the only ones whose notes it scores. */
export function partsUsed(steps: Array<{ tool: string; arguments: unknown }>, agent?: string): Set<string> {
  const out = new Set<string>();
  if (agent) out.add(partId('agent', agent));
  for (const s of steps) {
    const a = (s.arguments && typeof s.arguments === 'object' ? s.arguments : {}) as Record<string, unknown>;
    if (s.tool === 'use_plugin' && typeof a.plugin === 'string') out.add(partId('plugin', a.plugin.trim().toLowerCase()));
    if (s.tool === 'skill' && typeof a.name === 'string') out.add(partId('skill', a.name.trim().toLowerCase()));
  }
  return out;
}

/** What a job read, without the notes of parts it was shown but did not use. */
export function scoredBy<T>(used: Map<string, T>, steps: Array<{ tool: string; arguments: unknown }>, agent?: string): Map<string, T> {
  const parts = partsUsed(steps, agent);
  return new Map([...used].filter(([id]) => !isPartId(id) || parts.has(id)));
}
