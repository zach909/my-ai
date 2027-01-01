/**
 * Every AI in the repo as a net skill (core/ai-skills.ts, core/open-model/ai-connect.ts): the list is complete, the
 * switches reach the place each AI is used, a connection is learned from an AI's answers and kept only when the answers
 * are what helps, and a skill with nothing to say leaves Kimi's reply exactly as it was.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, api, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

const data = tempDir('aiskills-');
process.env.CORONA_DATA_DIR = data;
process.env.NEUROCLAW_YES_NO_FILE = path.join(data, 'yes-no.json');
delete process.env.NEUROCLAW_MUSIC_SKILL_DIR;
ensureBuilt();
const core = (f) => import(dist(`models && skills/core/${f}.js`));
const A = await core('ai-skills');
const S = await core('ai-skill-switch');
const C = await core('open-model/ai-connect');
const N = await core('open-model/net-skills');
const { ForeverGuesser } = await core('forever-guess');
test.after(() => removeDir(data));

/** Files that adjust weights but are not an AI of the app, each with why. Anything else that learns needs an entry in AI_SKILLS. */
const NOT_AN_AI = {
  'asi_core/': 'the older Python copy of the mesh',
  'model && skills manager/': 'the older Python copy of the mesh',
  'benchmarks/': 'rivals the mesh is measured against',
  'mobile/brain/bundle/': 'a built copy of files that are listed',
  'scripts/': 'one-off tools and lesson texts',
  'extension-builder/builder.js': 'hands the training to readout_trainer.mjs',
  'models && skills/core/connection-ops/': 'math operations and their slopes, no weights',
  'models && skills/core/math-engine.ts': 'does sums',
};

test('every file that trains a network is in the list, and every listed file exists', () => {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0')
    .filter((f) => /\.(ts|js|mjs|cjs|py)$/.test(f) && !/^(test|docs)\/|\.d\.ts$/.test(f) && existsSync(path.join(ROOT, f)));
  // a weight moved by a learning rate, or an Adam step
  const learns = /[-+]= *-?(this\.)?(lr|rate|eta|step|alpha|learningRate)\b *\*|mHat|class Adam/;
  const listed = new Set(A.AI_SKILLS.flatMap((s) => s.code));
  const found = files.filter((f) => learns.test(readFileSync(path.join(ROOT, f), 'utf8')));
  assert.ok(found.length > 10, 'the search finds the known ones');
  assert.deepEqual(found.filter((f) => !listed.has(f) && !Object.keys(NOT_AN_AI).some((x) => f.startsWith(x))), []);
  for (const f of listed) assert.ok(existsSync(path.join(ROOT, f)), f);
  assert.equal(new Set(A.AI_SKILLS.map((s) => s.name)).size, A.AI_SKILLS.length);
});

test('the byte ear and mouth are on unless their setting is off; the others with a setting wait for it', () => {
  const find = (n) => A.listAiSkills().find((s) => s.name === n);
  const was = process.env.NEUROCLAW_KIMI_BYTE_NETS;
  try {
    delete process.env.NEUROCLAW_KIMI_BYTE_NETS;
    assert.equal(find('byte-nets').state, 'on');
    process.env.NEUROCLAW_KIMI_BYTE_NETS = 'off';
    assert.equal(find('byte-nets').state, 'asleep');
    assert.match(find('byte-nets').note, /Not used while NEUROCLAW_KIMI_BYTE_NETS=off/);
  } finally { if (was === undefined) delete process.env.NEUROCLAW_KIMI_BYTE_NETS; else process.env.NEUROCLAW_KIMI_BYTE_NETS = was; }
  assert.equal(find('sight').state, 'asleep');
});

test('switches: on by default, off and on again; Kimi, the mesh and the mind reader cannot be switched here', () => {
  assert.deepEqual(S.aiSkillsOff(), []);
  assert.ok(A.switchAiSkill('chooser', false).ok);
  assert.equal(S.aiSkillOn('chooser'), false);
  assert.equal(A.listAiSkills().find((s) => s.name === 'chooser').state, 'off');
  assert.ok(A.switchAiSkill('chooser', true).ok);
  assert.equal(S.aiSkillOn('chooser'), true);
  for (const n of ['kimi', 'mesh', 'mind-reader', 'walker', 'nobody']) {
    const r = A.switchAiSkill(n, false);
    assert.equal(r.ok, false, n);
    assert.ok(r.why, n);
    assert.equal(S.aiSkillOn(n), true);
  }
});

test('every AI with a switch asks for it by name where it is used', () => {
  const src = execFileSync('git', ['grep', '--untracked', '-hoE', "aiSkillOn\\([\"'][a-z-]+[\"']\\)", '--', 'interface', 'models && skills', 'src'], { cwd: ROOT, encoding: 'utf8' });
  const asked = new Set([...src.matchAll(/["']([a-z-]+)["']/g)].map((m) => m[1]));
  for (const s of A.AI_SKILLS.filter((x) => x.off)) assert.ok(asked.has(s.name), `${s.name} has a switch that nothing reads`);
});

test('switched off, the forever guesser falls back to its rules and gives Kimi no answer', async () => {
  const g = new ForeverGuesser(null);
  const cmd = 'frobnicate --watch-everything';
  assert.equal(g.guess(cmd, { history: false }).source, 'net');
  assert.ok((await A.readAiSkills(`Does \`${cmd}\` end?`, ['forever'])).forever);
  A.switchAiSkill('forever', false);
  assert.notEqual(g.guess(cmd, { history: false }).source, 'net');
  assert.deepEqual(await A.readAiSkills(`Does \`${cmd}\` end?`, ['forever']), {});
  A.switchAiSkill('forever', true);
  assert.deepEqual(await A.readAiSkills('How are you today?', ['forever', 'yes-no', 'music']), {}, 'not their business');
});

// ── the connection, on a small stand-in for Kimi: a fixed random state per prompt and a fixed random head ──

const DIM = 32, VOCAB = 300;
let seed = 5;
const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32 - 0.5; };
const EMB = Array.from({ length: VOCAB }, () => Float32Array.from({ length: DIM }, () => rand() * 2));
const HEAD = Array.from({ length: VOCAB }, () => Float32Array.from({ length: DIM }, () => rand() * 0.3));
const standIn = () => ({
  config: { dim: DIM, contextLength: 4096 }, netSkills: [], resetCache() {},
  pieces: { encode: (t) => [...Buffer.from(t)], idOf: () => -1 },
  chatIds: (turns) => [...Buffer.from(turns.map((t) => t.content).join('\n') + '\n')],
  hiddenStates(ids) {
    const s = new Float32Array(DIM);
    return ids.map((id) => { for (let i = 0; i < DIM; i++) s[i] = Math.tanh(0.6 * s[i] + EMB[id][i]); return s.slice(); });
  },
  headLoss(h, target, grad) {
    const z = HEAD.map((r) => r.reduce((a, v, i) => a + v * h[i], 0));
    const m = Math.max(...z), e = z.map((v) => Math.exp(v - m)), sum = e.reduce((a, b) => a + b, 0);
    let dh = null;
    if (grad) { dh = new Float32Array(DIM); e.forEach((v, k) => { const g = v / sum - (k === target ? 1 : 0); for (let i = 0; i < DIM; i++) dh[i] += g * HEAD[k][i]; }); }
    return { loss: -Math.log(e[target] / sum), dh };
  },
});
/** Lessons whose right reply only the AI knows. `useful` false: the AI's answers are coin flips. */
const lessons = (useful) => Array.from({ length: 56 }, (_, i) => {
  const yes = rand() > 0, told = useful ? yes : rand() > 0;
  return { ask: `item ${Math.floor((rand() + 0.5) * 1e6)}?`, say: yes ? 'y' : 'n', not: yes ? 'n' : 'y', answer: [told ? 0.9 : -0.9], aiRight: told === yes, use: i < 36 ? 'learn' : i < 52 ? 'held' : 'leave' };
});
const HOW = { rounds: 8, passes: 6, lr: 1e-2 };

test('a connection is kept when the AI knows what Kimi does not, survives a restart, and is silent without an answer', async () => {
  const dir = path.join(data, 'model-a');
  mkdirSync(dir, { recursive: true });
  const m = standIn();
  const r = await C.connectAiSkill(m, dir, 'forever', { lessons: lessons(true), ...HOW });
  assert.equal(r.kept, true);
  assert.ok(r.finalLoss < r.baseLoss);
  assert.equal(r.right.of, 16);
  assert.equal(r.right.together, 16, JSON.stringify(r.right));
  assert.ok(r.right.kimi < 16);
  assert.deepEqual(C.connectedAiSkills(dir), ['forever']);

  const fresh = standIn();
  N.attachNetSkills(fresh, dir);
  const [skill] = fresh.netSkills;
  assert.equal(skill.info.own, 1);
  const x = m.hiddenStates([...Buffer.from('anything\n')]).at(-1);
  const same = x.slice(); skill.apply(same);
  assert.deepEqual(same, x, 'nothing to say: bit for bit the same');
  C.hearAiSkills(fresh, { forever: [0.9] });
  const moved = x.slice(); skill.apply(moved);
  assert.notDeepEqual(moved, x);
  C.hearAiSkills(fresh, { music: [0.9] });
  const shut = x.slice(); skill.apply(shut);
  assert.deepEqual(shut, x, "another AI's answer does not open it");
  assert.ok(N.setNetSkillEnabled(dir, 'ai forever', false));
  assert.deepEqual(C.connectedAiSkills(dir), []);
});

test('an AI that only flips coins is not connected, and nothing is left behind', async () => {
  const dir = path.join(data, 'model-b');
  mkdirSync(dir, { recursive: true });
  const m = standIn();
  const r = await C.connectAiSkill(m, dir, 'forever', { lessons: lessons(false), ...HOW });
  assert.equal(r.kept, false);
  assert.deepEqual(C.connectedAiSkills(dir), []);
  assert.deepEqual(m.netSkills, []);
  assert.deepEqual(N.listNetSkills(dir), []);
  await assert.rejects(C.connectAiSkill(m, dir, 'forever', { lessons: lessons(true).slice(0, 5) }), /not learned enough/);
});

test('forever lessons: the lists to learn from and to check with share no command, and both replies occur', async () => {
  const all = await A.aiSkill('forever').lessons();
  const cmd = (l) => A.commandIn(l.ask);
  const learn = new Set(all.filter((l) => l.use === 'learn').map(cmd)), held = all.filter((l) => l.use === 'held');
  assert.ok(learn.size > 50 && held.length > 50);
  assert.deepEqual(held.filter((l) => learn.has(cmd(l))), []);
  assert.deepEqual([...new Set(held.map((l) => l.say))].sort(), ['ends', 'runs']);
});

test('the page, the list and the switch in the real server; a switched off yes/no refuses', async () => {
  const s = await startServer({ env: { NEUROCLAW_OPEN_MODEL: 'off' } });
  try {
    const page = await api(s.url, '/net-skills');
    assert.equal(page.status, 200);
    assert.match(page.text, /Net skills/);
    // "Make net skill icon" (Zach, Dec 26): the three states are three drawings, and every place that lists them has it
    const I = await import(dist('interface/net-skill-icon.js'));
    assert.equal(new Set(['on', 'connected', 'off'].map((x) => I.netSkillIcon(28, x).replace(/data-state="\w+"/, ''))).size, 3);
    for (const x of ['on', 'connected', 'off']) assert.ok(page.text.includes(I.netSkillIcon(28, x)), x);
    assert.ok((await api(s.url, '/app/settings')).text.includes(I.netSkillIcon(20)), 'settings, More');
    const list = await api(s.url, '/api/ai-skills');
    assert.equal(list.json.skills.length, A.AI_SKILLS.length);
    assert.equal((await api(s.url, '/api/ai-skills', { method: 'POST', body: { name: 'mind-reader', enabled: false } })).status, 409);
    assert.equal((await api(s.url, '/api/ai-skills', { method: 'POST', body: { name: 'x', enabled: false } })).status, 404);
    assert.equal((await api(s.url, '/api/ai-skills', { method: 'POST', body: { name: 'walker', connect: true } })).status, 409);
    assert.equal((await api(s.url, '/api/ai-skills', { method: 'POST', body: { name: 'forever', connect: true } })).status, 503, 'no Kimi here');
    const off = await api(s.url, '/api/ai-skills', { method: 'POST', body: { name: 'yes-no', enabled: false } });
    assert.equal(off.json.skills.find((x) => x.name === 'yes-no').state, 'off');
    assert.equal((await api(s.url, '/api/yes-no/ask', { method: 'POST', body: { question: 'is it a dog', text: 'woof' } })).status, 409);
    assert.match(readFileSync(path.join(s.dataDir, 'ai-skills', 'off.txt'), 'utf8'), /^yes-no$/m);
  } finally { await s.stop(); }
});
