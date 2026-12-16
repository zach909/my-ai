// The senses curriculum (training/senses): its examples follow their own rules, every stage fits the trainer's window,
// the track stays off unless asked for, a level counts as mastered only when every stage in it is, and the EEG
// interpreter and the sleep-cue experiment run end to end on a tiny mesh.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  makeExample, makeStageExample, rng, LEVELS, LEVEL_STAGES, STAGES, COLOR_NAMES, SOUNDS, wave, legalNext, judgeNextSound,
  stagesMastered,
} from '../../training/senses/curriculum.mjs';
import { builtinTaskTracks, senses } from '../../training/trainer/tracks.mjs';

test('the screen colors: red, green and blue off or on make the eight colors', () => {
  assert.equal(COLOR_NAMES['100'], 'red'); assert.equal(COLOR_NAMES['010'], 'green'); assert.equal(COLOR_NAMES['001'], 'blue');
  assert.equal(COLOR_NAMES['110'], 'yellow'); assert.equal(COLOR_NAMES['111'], 'white'); assert.equal(COLOR_NAMES['000'], 'black');
  const r = rng(3);
  for (let i = 0; i < 2000; i++) {
    const e = makeStageExample('color', r);
    if (e.task === 'color.mix') {
      const [a, b] = e.q.slice(4).split('+');
      assert.equal(e.a, [...a].map((x, k) => String(Math.min(9, +x + +b[k]))).join(''));
    }
    if (e.task === 'color.next') {
      const ps = e.q.split(' ').slice(1);
      for (let c = 0; c < 3; c++) assert.equal(+e.a[c] - +ps[2][c], +ps[1][c] - +ps[0][c]);
    }
  }
});

test('27 speech sounds, each with its own frame, and the talking judge accepts every stored answer', () => {
  assert.equal(Object.keys(SOUNDS).length, 27);
  assert.equal(new Set(Object.values(SOUNDS)).size, 27);
  assert.ok(legalNext('').has('b') && !legalNext('').has('a'), 'a word starts with a consonant');
  assert.ok(legalNext('b').has('a') && !legalNext('b').has('d'), 'a vowel follows the first consonant');
  const r = rng(5);
  for (let i = 0; i < 3000; i++) { const e = makeStageExample('speech', r); if (e.judge) assert.ok(e.judge(e.a), e.q); }
  assert.equal(judgeNextSound('ba', 'aa'), false);
});

test('waves: higher pitch has more crossings, louder is taller', () => {
  const span = (w) => Math.max(...w) - Math.min(...w);
  assert.ok(span(wave(1, 4)) > span(wave(1, 1)));
  const crossings = (w) => w.slice(1).filter((v, i) => (v - 5) * (w[i] - 5) < 0 || (v === 5 && w[i] !== 5)).length;
  assert.ok(crossings(wave(4, 3)) > crossings(wave(1, 3)));
});

test('every level fits the small window, and later levels keep every earlier stage', () => {
  for (let lv = 0; lv < LEVELS; lv++) {
    const r = rng(lv), seen = new Set();
    for (let i = 0; i < 1500; i++) { const e = makeExample(lv, r, i); seen.add(e.stage); assert.ok(e.q.length + e.a.length + 2 <= 97, e.q); }
    assert.deepEqual([...seen].sort(), [...LEVEL_STAGES[lv]].sort());
  }
  assert.deepEqual(LEVEL_STAGES[3], ['color', 'shade', 'taste']);
  assert.deepEqual(LEVEL_STAGES.at(-1), STAGES);
});

test('a level is mastered only when every stage in it is', () => {
  assert.equal(stagesMastered({ 'color.name': [10, 10], 'shade.ramp': [10, 10], 'taste.name': [5, 10] }, 3, 0.95), false);
  assert.equal(stagesMastered({ 'color.name': [10, 10], 'shade.ramp': [10, 10] }, 3, 0.95), false, 'a missing stage is not mastered');
  assert.equal(stagesMastered({ 'color.name': [20, 20], 'shade.ramp': [19, 20], 'taste.name': [20, 20] }, 3, 0.95), true);
});

test('the track is off unless NEUROCLAW_SENSES is on', () => {
  const before = process.env.NEUROCLAW_SENSES;
  delete process.env.NEUROCLAW_SENSES;
  assert.ok(!builtinTaskTracks().some((t) => t.id === 'senses:curriculum'));
  process.env.NEUROCLAW_SENSES = 'on';
  assert.ok(builtinTaskTracks().some((t) => t.id === 'senses:curriculum'));
  if (before === undefined) delete process.env.NEUROCLAW_SENSES; else process.env.NEUROCLAW_SENSES = before;
  const g = senses.gen(0, 1);
  for (let i = 0; i < 50; i++) { const e = g(i); assert.ok(e.input.length && e.target.length && e.key.startsWith('senses|')); }
});

test('the EEG interpreter and the sleep-cue experiment run on a tiny mesh', async () => {
  const { loadUtil } = await import('../../benchmarks/mesh_vs_attention.mjs');
  const { MeshModel, makeConfig } = await import('../../training/trainer/model.mjs');
  const { buildInterpreter, interpret, silenced, record } = await import('../../training/senses/eeg.mjs');
  const { experiment } = await import('../../training/senses/sleep.mjs');
  const util = await loadUtil();
  const model = new MeshModel(makeConfig('tiny'), 1, util);
  const eeg = buildInterpreter(model, { stages: ['color', 'taste'], per: 8, silence: true });
  assert.equal(eeg.pieces.length, model.m.mesh.N);
  for (const p of eeg.pieces) assert.match(p.label, /^neuron \d+: /);
  const read = interpret(model, eeg, 'color 900?');
  assert.ok(['color', 'taste'].includes(read.sense));
  // silencing restores the mesh exactly
  const a = record(model, Buffer.from('tongue 08100?'));
  silenced(model, 2, () => record(model, Buffer.from('tongue 08100?')));
  assert.deepEqual([...record(model, Buffer.from('tongue 08100?'))], [...a]);
  const s = await experiment({ util, size: 'tiny', seeds: 1, pairs: 4, learn: 4, night: 4, batch: 4 });
  assert.ok(Number.isFinite(s.effect) && Number.isFinite(s.eeg.chance));
});

test('the music skill: the rules check the mesh, and a wrong answer comes back with the rule answer', async () => {
  const { ruleFor, MusicSkill, exam, FORMS } = await import('../../training/music/skill.mjs');
  assert.equal(ruleFor('rel minor of A=').a, 'F#m');
  assert.equal(ruleFor('sing ba-lo-mi up from 3 grow').a, 'ba32 lo44 mi56');
  assert.equal(ruleFor('hear ' + wave(2, 3, 5).join('')).a, 'pitch 2 loud 3');
  assert.equal(ruleFor('what is love'), null);
  for (const [, q, a] of FORMS) { const r = ruleFor(q); if (r) assert.ok(r.judge(a), `${q} -> ${a}`); }
  const { loadUtil } = await import('../../benchmarks/mesh_vs_attention.mjs');
  const { MeshModel, makeConfig } = await import('../../training/trainer/model.mjs');
  const skill = new MusicSkill(new MeshModel(makeConfig('tiny'), 1, await loadUtil()));
  const r = skill.ask('rel minor of A=');
  assert.ok(r.status === 'checked' || (r.status === 'wrong' && r.rule === 'F#m'));
  assert.equal(skill.ask('what is love').status, 'unchecked');
  const rows = exam(skill, { per: 2 });
  assert.ok(Object.keys(rows).length > 5);
});
