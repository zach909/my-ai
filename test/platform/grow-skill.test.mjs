// Net skills that grow (models && skills/core/open-model/grow-skill.ts) and a second skill of the same name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const load = (f) => import(pathToFileURL(path.join(ROOT, 'dist', 'models && skills', 'core', 'open-model', f)).href);
const { NetSkill, makeNetSkill, makeSkillFromNotes, setNetSkillEnabled, skillNotes, listNetSkills, attachNetSkills } = await load('net-skills.js');
const G = await load('grow-skill.js');

// A stand-in base model: 6 pieces, each piece's state is its own direction, and an output layer that knows nothing.
const DIM = 16, V = 6;
const rows = Array.from({ length: V }, (_, t) => Float32Array.from({ length: DIM }, (_, i) => Math.sin((t + 1) * (i + 1) * 1.7)));
function standIn() {
  return {
    config: { dim: DIM }, netSkills: [], resets: 0,
    pieces: { encode: (t) => t.split('').map(Number), idOf: () => -1 },
    resetCache() { this.resets++; },
    hiddenStates(ids) { return ids.map((id) => { const x = rows[id].slice(); for (const s of this.netSkills) if (s.enabled) s.apply(x); return x; }); },
    headLoss(h, target, wantGrad) {
      const z = rows.map((r) => r.reduce((a, w, i) => a + w * h[i], 0) / 8), max = Math.max(...z), e = z.map((x) => Math.exp(x - max)), sum = e.reduce((a, b) => a + b, 0);
      const dh = new Float32Array(DIM);
      if (wantGrad) rows.forEach((r, v) => { const g = e[v] / sum - (v === target ? 1 : 0); for (let i = 0; i < DIM; i++) dh[i] += g * r[i] / 8; });
      return { loss: -Math.log(e[target] / sum), dh: wantGrad ? dh : null };
    },
  };
}
const next = '01234501234501234501';
const spec = { name: 'next', train: [next, next, next], heldOut: ['1234501'], general: ['00', '00'] };
const dir = () => mkdtempSync(path.join(tmpdir(), 'grow-'));

test('on unless the switch is off', () => {
  assert.equal(G.growSkillsOn({}), true);
  for (const v of ['on', '1']) assert.equal(G.growSkillsOn({ NEUROCLAW_GROW_SKILLS: v }), true);
  for (const v of ['off', '0', 'false', 'no', 'OFF']) assert.equal(G.growSkillsOn({ NEUROCLAW_GROW_SKILLS: v }), false);
  const d = dir();
  const before = process.env.NEUROCLAW_GROW_SKILLS;
  let grown, r;
  try {
    delete process.env.NEUROCLAW_GROW_SKILLS;
    grown = makeNetSkill(standIn(), d, { ...spec, name: 'grown' }, { rounds: 2, lr: 1e-2 });
    process.env.NEUROCLAW_GROW_SKILLS = 'off';
    r = makeNetSkill(standIn(), d, spec, { rounds: 2, lr: 1e-2 });
  } finally { if (before === undefined) delete process.env.NEUROCLAW_GROW_SKILLS; else process.env.NEUROCLAW_GROW_SKILLS = before; }
  assert.equal(grown.growth[0].neurons, G.GROW_FROM, 'nothing set: it grows from a few neurons');
  assert.equal(r.trained.info.hidden, 64, 'the fixed size, as before');
  assert.equal(r.growth, undefined);
  rmSync(d, { recursive: true, force: true });
});

test('neurons that are born change nothing until taught; taking all others away and keeping order works', () => {
  const s = new NetSkill({ name: 'a', enabled: true, dim: DIM, hidden: 4, baseLoss: 0, skillLoss: 0, rounds: 0, made: '', about: '' });
  for (let i = 0; i < s.w2.length; i++) s.w2[i] = Math.cos(i);
  s.g[DIM] = 1;
  const lessons = rows.map((h, target) => ({ h, target, answer: null }));
  const more = G.bornFrom(s, lessons, 4, (ls) => ls.map((l) => l.target));
  assert.equal(more.info.hidden, 8);
  const x = rows[2].slice(), y = rows[2].slice();
  s.apply(x); more.apply(y);
  for (let i = 0; i < DIM; i++) assert.ok(Math.abs(x[i] - y[i]) < 1e-6);
  // the first new neuron looks at the lesson with the biggest loss, and answers it most
  const said = lessons.map((l) => more.run(l.h).u[4]);
  assert.equal(said.indexOf(Math.max(...said)), V - 1);
  assert.deepEqual(G.withNeurons(more, [0, 1, 2, 3]).w1, s.w1);
});

test('it doubles while that pays, takes back the growth that does not, and stops', () => {
  const blank = (hidden) => new NetSkill({ name: 'a', enabled: true, dim: DIM, hidden, baseLoss: 0, skillLoss: 0, rounds: 0, made: '', about: '' });
  // The held-out loss depends on the size alone: 16 neurons are worth having, 32 are not.
  const best = { 4: 0.8, 8: 0.6, 16: 0.4, 32: 0.4 };
  let cur = blank(4);
  const r = G.growRepeat({ baseLoss: 1, startLoss: 1, heldLoss: () => best[cur.info.hidden], rounds: 18, lr: 1, patience: 2, minGain: 0, log: () => {}, get: () => cur, set: (s) => { cur = s; }, round: () => {}, grown: (s, n) => G.withNeurons(s, [...Array(s.info.hidden).keys()], Array.from({ length: n }, () => new Float32Array(DIM))) });
  assert.deepEqual(r.growth.map((g) => g.neurons), [4, 8, 16]);
  assert.equal(cur.info.hidden, 16, 'the growth that did not pay is taken back');
  assert.equal(r.finalLoss, 0.4);
  assert.ok(r.rounds.length < 18);
});

test('a growing skill learns, is pruned without losing, is saved, and the next lessons extend it', () => {
  const d = dir(), m = standIn();
  const r = makeNetSkill(m, d, { ...spec, grow: true }, { lr: 1e-2, rounds: 18 });
  assert.ok(r.kept && r.finalLoss < r.baseLoss);
  assert.match(r.skill.info.grew, /^4/);
  assert.deepEqual(listNetSkills(d).map((s) => [s.info.name, s.info.hidden, s.info.grew]), [['next', r.skill.info.hidden, r.skill.info.grew]]);
  const again = makeNetSkill(m, d, { ...spec, grow: true }, { lr: 1e-2, rounds: 18, minGain: 0 });
  assert.equal(again.growth[0].why, 'extended');
  assert.equal(again.growth[0].neurons, r.skill.info.hidden, 'it carries on from the neurons it had');
  assert.equal(m.netSkills.length, 1);
  rmSync(d, { recursive: true, force: true });
});

test('a second skill of the same name does not lean on the first, and replaces it only when it is better', () => {
  const d = dir(), m = standIn(), fixed = { ...spec, grow: false };
  const first = makeNetSkill(m, d, fixed, { lr: 1e-3, rounds: 4 });
  assert.ok(first.kept);
  const worse = makeNetSkill(m, d, fixed, { lr: 1e-5, rounds: 1, passes: 1 });
  assert.equal(worse.kept, false);
  assert.deepEqual(m.netSkills, [first.skill], 'the better one stays');
  assert.ok(Math.abs(listNetSkills(d)[0].info.skillLoss - first.finalLoss) < 1e-6);
  const better = makeNetSkill(m, d, { ...fixed, train: [...spec.train, ...spec.train] }, { lr: 1e-3, rounds: 20 });
  assert.ok(better.kept && better.finalLoss < first.finalLoss);
  assert.equal(better.baseLoss, first.baseLoss, 'measured against the model without the first one');
  assert.deepEqual(m.netSkills, [better.skill]);
  // what is on disk alone does what was measured
  const loss = () => { const ids = [1, 2, 3, 4, 5, 0, 1], hs = m.hiddenStates(ids); let t = 0; for (let i = 0; i + 1 < ids.length; i++) t += m.headLoss(hs[i], ids[i + 1], false).loss; return t / 6; };
  attachNetSkills(m, d);
  assert.ok(Math.abs(loss() - better.finalLoss) < 1e-3);
  rmSync(d, { recursive: true, force: true });
});

test('a growing skill keeps its notes beside it and goes over them again when it is extended', () => {
  const d = dir(), m = standIn();
  m.pieces.encode = (t) => [...t].map((c) => c.charCodeAt(0) % V);
  m.chatIds = (turns) => m.pieces.encode(turns[0].content);
  m.generate = (_ids, o) => ({ text: `what ${o.seed}?` });
  const o = { lr: 1e-2, rounds: 6, minGain: -10 };
  const before = process.env.NEUROCLAW_GROW_SKILLS;
  try {
    delete process.env.NEUROCLAW_GROW_SKILLS; // growing is the default
    assert.ok(makeSkillFromNotes(m, d, { name: 'pets', notes: ['the dog is Pickle'] }, o).kept);
    assert.deepEqual(skillNotes(d, 'pets'), ['the dog is Pickle']);
    setNetSkillEnabled(d, 'pets', false); setNetSkillEnabled(d, 'pets', true);
    const more = makeSkillFromNotes(m, d, { name: 'pets', notes: ['the cat is Olive', 'the dog is Pickle'] }, o);
    assert.deepEqual([...new Set(more.questions.map((q) => q.note))], ['the dog is Pickle', 'the cat is Olive']);
    assert.equal(more.growth[0].why, 'extended');
    process.env.NEUROCLAW_GROW_SKILLS = 'off';
    const plain = makeSkillFromNotes(m, d, { name: 'other', notes: ['the dog is Pickle'] }, o);
    assert.equal(plain.trained.info.hidden, 64);
    assert.deepEqual(skillNotes(d, 'other'), [], 'off: nothing is written that was not before');
  } finally { if (before === undefined) delete process.env.NEUROCLAW_GROW_SKILLS; else process.env.NEUROCLAW_GROW_SKILLS = before; }
  rmSync(d, { recursive: true, force: true });
});

test('the way back through the output layer in Rust is the sum the TypeScript loop makes', async (t) => {
  const { loadNativeAddon, nativeAddonError } = await load('native-addon.js');
  const addon = loadNativeAddon();
  if (!addon?.addRows) { t.skip(`no native addon here: ${nativeAddonError()}`); return; }
  const V = 50, D = 64, mem = new Uint8Array(64 + V * D + V * (D / 32) * 4), w = 64, s = 64 + V * D;
  const I8 = new Int8Array(mem.buffer), F = new Float32Array(mem.buffer);
  for (let i = 0; i < V * D; i++) I8[w + i] = ((i * 7919) % 255) - 127;
  for (let i = 0; i < V * 2; i++) F[s / 4 + i] = 0.01 + (i % 7) / 100;
  const g = Float32Array.from({ length: V }, (_, i) => (i % 5 ? Math.sin(i) : 1e-9));
  const out = new Float32Array(D), want = new Float32Array(D);
  for (let r = 0; r < V; r++) if (Math.abs(g[r]) >= 1e-6) for (let k = 0; k < D; k++) want[k] += g[r] * I8[w + r * D + k] * F[s / 4 + r * 2 + (k >> 5)];
  addon.addRows(mem, w, s, g, out, 1);
  for (let k = 0; k < D; k++) assert.ok(Math.abs(out[k] - want[k]) < 1e-4 * Math.max(1, Math.abs(want[k])), `${out[k]} ${want[k]}`);
  // two sums at once are the two sums
  const two = new Float32Array(D * 2), alone = new Float32Array(D), half = g.map((v) => v / 2);
  addon.addRows(mem, w, s, Float32Array.of(...g, ...half), two, 2);
  addon.addRows(mem, w, s, half, alone, 1);
  assert.deepEqual([...two], [...out, ...alone]);
  assert.throws(() => addon.addRows(mem, w, s + 64, g, out, 1), RangeError);
  assert.throws(() => addon.addRows(mem, w, s, g, new Float32Array(33), 1), RangeError);
  assert.throws(() => addon.addRows(mem, w, s, g, out, 3), RangeError);
});
