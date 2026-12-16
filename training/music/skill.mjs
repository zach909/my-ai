/**
 * The music skill: the trained mesh answering music questions, with the rules checking every answer it can.
 * Owner's request, 2026-12-15: "use the music thing to make a music skill that will be used. Then in the future make a
 * language, talking skill" (train.md and docs/TRAINING_CURRICULUM.md put music first and speech after it).
 *
 * What answers: the mesh trained by the trainer on `music:theory` (training/music) and the sound and sing stages of the
 * senses curriculum (training/senses). Nothing else writes the answer. What checks: the rules the questions were made
 * from (theory.mjs, curriculum.mjs). Every reply says which of three things happened:
 *   checked   the rules agree with the mesh
 *   wrong     the rules disagree; the rule answer is given next to the mesh's, so the caller is never handed a wrong
 *             answer as if it were right
 *   unchecked the question is not one the rules can check (a progression it has never been asked to judge, or a form the
 *             mesh was not trained on); the mesh's answer is marked as a guess
 *
 * The question forms are the ones it was trained on (FORMS). The agent tool `music` (interface/workbench/music-tool.ts)
 * hands the open model these forms and calls ask().
 *
 *   node training/music/skill.mjs --dir DIR "rel minor of A="       ask once
 *   node training/music/skill.mjs --dir DIR --exam                   the sealed held-out exam, per form
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { makeExample, rng, LEVELS } from './generate.mjs';
import { makeStageExample, wave, rng as sensesRng } from '../senses/curriculum.mjs';
import { splitOf } from '../trainer/tracks.mjs';

/** The forms the skill was trained on, for the caller (the agent tool shows these to the open model). */
export const FORMS = [
  ['key signature', 'sig of D=', '2# F# C#'],
  ['relative minor / major', 'rel minor of A=', 'F#m'],
  ['circle of fifths', 'fifth up from G=', 'D'],
  ['key from a signature', 'key with 3b=', 'Eb Cm'],
  ['is a note in a key', 'F# in G?', 'yes'],
  ['scales', 'E minor scale=', 'E F# G A B C D'],
  ['nth note of a key', '5th of Bb=', 'F'],
  ['triad notes', 'notes of Bm=', 'B D F#'],
  ['chord on a numeral', 'IV in D=', 'G'],
  ['play a progression', 'I-V-vi-IV in C=', 'C G Am F'],
  ['transpose', 'C G Am F to D=', 'D A Bm G'],
  ['what key', 'key of G Bm C D=', 'G'],
  ['what chord may come next', 'after Dm in C=', 'G'],
  ['write a progression', 'write 4 chords in G=', 'G C D G'],
  ['hear a tone (16 samples 0-9)', 'hear 5797531353579753', 'pitch 2 loud 2'],
  ['sing syllables on a tune', 'sing ba-lo-mi up from 3 grow', 'ba32 lo44 mi56'],
];

let index = null;
/** Every question the rules can check, by its text: drawn from the generators (the spaces of levels 0-2 are small enough
 *  to cover; progressions are checked by their judges when the same question comes up). */
export function rulesIndex(draws = 60_000) {
  if (index) return index;
  index = new Map();
  for (let lv = 0; lv < LEVELS; lv++) { const r = rng(4242 + lv); for (let i = 0; i < draws; i++) { const ex = makeExample(lv, r); if (!index.has(ex.q)) index.set(ex.q, ex); } }
  return index;
}

/** The rule answer for a question, or null. Sound and singing are worked out directly. */
export function ruleFor(q) {
  const s = String(q).trim();
  let m = /^hear ([0-9]{16})$/.exec(s);
  if (m) {
    for (let p = 1; p <= 4; p++) for (let l = 1; l <= 4; l++) for (let ph = 0; ph < 16; ph++) if (wave(p, l, ph).join('') === m[1]) {
      const a = `pitch ${p} loud ${l}`; return { a, judge: (t) => t.trim() === a };
    }
    return null;
  }
  m = /^sing ([a-zA-Z-]+) (up|down|flat) from (\d) (loud|soft|grow|fade)$/.exec(s);
  if (m) {
    const syl = m[1].split('-'), dir = { up: 1, down: -1, flat: 0 }[m[2]], from = +m[3];
    const [v0, dv] = { loud: [8, 0], soft: [2, 0], grow: [2, 2], fade: [8, -2] }[m[4]];
    if (from + dir * (syl.length - 1) < 0 || from + dir * (syl.length - 1) > 9) return null;
    const a = syl.map((x, i) => `${x}${from + i * dir}${Math.max(0, Math.min(9, v0 + i * dv))}`).join(' ');
    return { a, judge: (t) => t.trim() === a };
  }
  const ex = rulesIndex().get(s);
  return ex ? { a: ex.a, judge: ex.judge } : null;
}

export class MusicSkill {
  constructor(model) { this.model = model; }
  static async load(dir, util) {
    const { MeshModel } = await import('../trainer/model.mjs');
    const file = join(dir, 'model.json');
    if (!existsSync(file)) throw new Error(`no trained music mesh at ${file} (train one: see training/music/README.md)`);
    if (!util) util = await (await import('../../benchmarks/mesh_vs_attention.mjs')).loadUtil();
    return new MusicSkill(MeshModel.load(file, util));
  }
  /** The mesh answers; the rules check. { answer, status: 'checked'|'wrong'|'unchecked', rule? } */
  ask(question) {
    const q = String(question ?? '').trim().slice(0, 200);
    const input = new Uint8Array(Buffer.from(q, 'utf8'));
    if (!q || input.length + 2 > this.model.T) return { answer: '', status: 'unchecked', note: 'question too long for the mesh window' };
    const answer = Buffer.from(this.model.generate(input, Math.min(48, this.model.T - input.length - 1))).toString('utf8').trim();
    const rule = ruleFor(q);
    if (!rule) return { answer, status: 'unchecked' };
    return rule.judge(answer) ? { answer, status: 'checked' } : { answer, status: 'wrong', rule: rule.a };
  }
}

/** The honest exam: held-out (sealed test split) questions the mesh never trained on, per form. */
export function exam(skill, { per = 40, seed = 9 } = {}) {
  const rows = {};
  const add = (task, q) => {
    if (splitOf(`${task.startsWith('sing') || task.startsWith('sound') ? 'senses' : 'music'}|${q}`) !== 'test') return false;
    const r = skill.ask(q), x = (rows[task] ??= { right: 0, n: 0 });
    x.n++; if (r.status === 'checked') x.right++;
    return true;
  };
  for (let lv = 0; lv < LEVELS; lv++) {
    const r = rng(seed * 31 + lv), counts = {};
    for (let i = 0; i < per * 400 && Object.values(counts).reduce((a, b) => a + b, 0) < per * 6; i++) {
      const ex = makeExample(lv, r);
      if ((counts[ex.task] ?? 0) >= per) continue;
      if (add(ex.task, ex.q)) counts[ex.task] = (counts[ex.task] ?? 0) + 1;
    }
  }
  const r = sensesRng(seed);
  for (let i = 0, k = 0; i < per * 400 && k < per * 2; i++) {
    const ex = makeStageExample(i % 2 ? 'sing' : 'sound', r);
    if (ex.task !== 'sing.sing' && ex.task !== 'sound.hear') continue;
    if (add(ex.task, ex.q)) k++;
  }
  return rows;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (k, f) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : f; };
  const dir = opt('dir', '.neuroclaw/trainer');
  const skill = await MusicSkill.load(dir);
  if (args.includes('--exam')) {
    const rows = exam(skill, { per: Number(opt('per', 40)) });
    let R = 0, N = 0;
    for (const [t, x] of Object.entries(rows).sort()) { R += x.right; N += x.n; console.log(`${t.padEnd(16)} ${String(Math.round(100 * x.right / x.n)).padStart(3)}%  (${x.right}/${x.n})`); }
    console.log(`all              ${Math.round(100 * R / N)}%  (${R}/${N}), held-out questions only`);
  } else {
    const q = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--dir' && args[i - 1] !== '--per').join(' ');
    console.log(JSON.stringify(skill.ask(q)));
  }
}
