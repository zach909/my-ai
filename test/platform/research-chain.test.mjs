/**
 * The research skill's chain of tools (models && skills/core/research-chain.ts): a skill it has, else learn the
 * task (report + skill, published only when the owner turned that on), else investigate; the Store and wiki are
 * read before the internet. Needs the built dist/ (node scripts/build-backend.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dist } from './helpers.mjs';

const rc = await import(dist('models && skills/core/research-chain.js'));

const report = (over = {}) => ({
  id: 'task-1', task: 'back up my home folder', question: 'How to back up my home folder?', createdAt: 0, investigationId: 'inv-1',
  status: 'installed', reason: '', web: { asked: true, reached: true }, queries: [],
  steps: [{ text: 'Copy the home folder with rsync -a to a second disk.', sources: ['https://a.example', 'wiki:backups'], confidence: 0.8 }],
  unconfirmed: [], refuted: [], skill: { name: 'task-back-home-folder', notePath: 'skills/task-back-home-folder', when: ['back up my home folder'] }, graft: null, markdown: '',
  ...over,
});
const deps = (log, over = {}) => ({
  skillFor: () => null,
  learnTask: async (t) => { log.push(`learn ${t}`); return report(); },
  investigate: async (q) => { log.push(`investigate ${q}`); return { id: 'inv-2', question: q, topic: 'x', answer: null, conclusion: 'inconclusive', sources: [], hypotheses: [] }; },
  getInvestigation: () => null,
  publish: async () => { log.push('publish'); },
  ...over,
});

test('a skill it already has is used, with no research', async () => {
  const log = [];
  const r = await rc.researchChain('how do I back up my home folder?', deps(log, { skillFor: () => report() }));
  assert.equal(r.did, 'used-skill');
  assert.deepEqual(log, []);
  assert.match(r.findings.answer, /rsync/);
  assert.equal(r.findings.hypotheses[0].outcome, 'supported');
});

test('a "how do I" gap learns the task (report + skill); publishing only when turned on', async () => {
  const log = [];
  const r = await rc.researchChain('How do I back up my home folder?', deps(log));
  assert.equal(r.did, 'learned-task');
  assert.deepEqual(log, ['learn back up my home folder']);
  assert.equal(r.published, false, 'not shared unless the owner turned publishing on');
  process.env.NEUROCLAW_RESEARCH_PUBLISH = 'on';
  try {
    const log2 = [];
    const r2 = await rc.researchChain('How do I back up my home folder?', deps(log2));
    assert.equal(r2.published, true);
    assert.deepEqual(log2, ['learn back up my home folder', 'publish']);
  } finally { delete process.env.NEUROCLAW_RESEARCH_PUBLISH; }
});

test('anything else is investigated', async () => {
  const log = [];
  const r = await rc.researchChain('What is the weather in Berlin tomorrow?', deps(log));
  assert.equal(r.did, 'researched');
  assert.deepEqual(log, ['investigate What is the weather in Berlin tomorrow?']);
});

test('the Store and wiki are read first; the internet only when they do not cover the question', () => {
  const docs = [
    { origin: 'store:prompting/backup', text: 'Backup helper. Back up a home folder to a second disk with rsync.' },
    { origin: 'wiki:backups', text: 'Backups. How to back up the home folder and restore it.' },
    { origin: 'wiki:cats', text: 'Cats sleep a lot.' },
  ];
  const ev = rc.localEvidence('how do I back up my home folder', docs);
  assert.deepEqual(ev.map((e) => e.origin).sort(), ['store:prompting/backup', 'wiki:backups']);
  assert.equal(ev[0].kind, 'kb');
  assert.equal(rc.localIsEnough('how do I back up my home folder', ev), true, 'covered: no web search needed');
  assert.equal(rc.localIsEnough('what is the price of gold today', ev), false);
  assert.deepEqual(rc.localEvidence('what is the price of gold today', docs), []);
});

test('the research skill taught on the real Moonlight ships with the app and loads for that model only', async () => {
  const rs = await import(dist('models && skills/core/open-model/research-skill.js'));
  const skill = rs.loadResearchSkill('/nowhere/open-models/moonlight-16b');
  assert.ok(skill, 'found the taught file');
  assert.equal(skill.w.length, 2048, "Moonlight's width");
  assert.equal(skill.at, 'last');
  assert.equal(rs.loadResearchSkill('/nowhere/open-models/some-other-model'), null);
});
