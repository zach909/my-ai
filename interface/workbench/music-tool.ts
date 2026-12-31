/**
 * The `music` agent tool: the trained music mesh (training/music/skill.mjs), offered to the open model as a tool.
 * Owner's request, 2026-12-15: "make a music skill that will be used", the step before a talking skill.
 *
 * The mesh writes the answer and the music rules check it; the tool's reply always says which (checked, wrong with the
 * rule answer beside it, or an unchecked guess), so the open model is never handed a wrong answer as a fact.
 *
 * Off by default: offered only with NEUROCLAW_MUSIC_SKILL=on and a trained mesh in NEUROCLAW_MUSIC_SKILL_DIR
 * (default ~/.neuroclaw/music-skill/model.json, written by `node --run train:auto -- ... --dir ~/.neuroclaw/music-skill`).
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { codeRoot, dataRoot } from '../platform/app-paths.js';
import { aiSkillOn } from '../../models && skills/core/ai-skill-switch.js';
import type { AgentTool } from './agent-tools.js';

export const musicSkillOn = (env: NodeJS.ProcessEnv = process.env): boolean => /^(1|on|true|yes)$/i.test(env.NEUROCLAW_MUSIC_SKILL ?? '');
export const musicSkillDir = (env: NodeJS.ProcessEnv = process.env): string =>
  path.resolve(env.NEUROCLAW_MUSIC_SKILL_DIR?.trim() || path.join(dataRoot(), 'music-skill'));

interface Skill { ask(q: string): { answer: string; status: 'checked' | 'wrong' | 'unchecked'; rule?: string; note?: string } }
type SkillModule = { MusicSkill: { load(dir: string): Promise<Skill> }; FORMS: Array<[string, string, string]> };

let loading: Promise<{ skill: Skill; forms: SkillModule['FORMS'] }> | null = null;
async function load(dir: string): Promise<{ skill: Skill; forms: SkillModule['FORMS'] }> {
  loading ??= (async () => {
    const mod = (await import(pathToFileURL(path.join(codeRoot(), 'training', 'music', 'skill.mjs')).href)) as SkillModule;
    return { skill: await mod.MusicSkill.load(dir), forms: mod.FORMS };
  })();
  try { return await loading; } catch (e) { loading = null; throw e; }
}

/** The reply the open model reads. */
export function describeAnswer(q: string, r: ReturnType<Skill['ask']>): string {
  if (r.status === 'checked') return `${r.answer}\n(the music mesh answered "${q}"; the music rules agree)`;
  if (r.status === 'wrong') return `The music mesh said "${r.answer}", which the music rules say is wrong. By the rules: ${r.rule}`;
  return `${r.answer || '(no answer)'}\n(the music mesh's guess; the rules cannot check this question${r.note ? `: ${r.note}` : ''})`;
}

export function musicTools(env: NodeJS.ProcessEnv = process.env, deps: { load?: typeof load } = {}): AgentTool[] {
  if (!musicSkillOn(env) || !aiSkillOn('music')) return [];
  const dir = musicSkillDir(env);
  if (!deps.load && !existsSync(path.join(dir, 'model.json'))) return [];
  const get = deps.load ?? load;
  return [{
    name: 'music', permission: 'read',
    description: 'Ask NeuroClaw\'s own trained music mesh a music question (keys, signatures, circle of fifths, scales, chords, progressions, hearing a tone, singing syllables on a tune). Use these exact forms: ' +
      '"sig of D=", "rel minor of A=", "fifth up from G=", "key with 3b=", "F# in G?", "E minor scale=", "5th of Bb=", "notes of Bm=", "IV in D=", ' +
      '"I-V-vi-IV in C=", "C G Am F to D=", "key of G Bm C D=", "after Dm in C=", "write 4 chords in G=", "sing ba-lo-mi up from 3 grow". The reply says whether the rules checked the answer.',
    parameters: { type: 'object', properties: { question: { type: 'string', description: 'One question in one of the forms above' } }, required: ['question'] },
    async run(a) {
      const q = String(a.question ?? '').trim();
      if (!q) return '[not done] No question given.';
      try {
        const { skill } = await get(dir);
        return describeAnswer(q, skill.ask(q));
      } catch (e) {
        return `[not done] The music mesh could not run: ${(e as Error).message}`;
      }
    },
  }];
}
