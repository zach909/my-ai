/**
 * Learning a task (models && skills/core/task-skill.ts): research how it is done, report, install the skill.
 * Node's built-in runner against the real compiled modules (needs `node scripts/build-backend.mjs` first). The only
 * stand-in is SearXNG: a little local HTTP server with fixed pages, so nothing touches the network. No browser.
 *
 * Pinned:
 *  - the task is what was asked, without the asking ("learn how to ...?"),
 *  - a skill is installed only when something held up on held-out sources, and only what held up is in it,
 *  - nothing held up -> nothing installed, and the report says why (including "the web was not reachable"),
 *  - the net skill graft happens only when the caller asks for it,
 *  - researching the same task again replaces the old skill; uninstall removes the skill and its note,
 *  - the real server runs it over /api/task-skills and chat ("learn how to ..."), and the next time the task comes
 *    up in chat the installed skill answers with the method it researched.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { dist, startServer, freePort, api } from './helpers.mjs';

const { TaskSkills, normalizeTask, skillNameFor, howToTask } = await import(dist('models && skills/core/task-skill.js'));

function hyp(id, statement, outcome, confidence = 0.8, origins = ['https://a.example.org/x']) {
  return {
    id, statement, from: 'evidence', suggestedBy: [], prediction: 0.5, outcome, verdict: 'supported', confidence, rounds: 1,
    for: 2, against: 0, decisive: origins.map(origin => ({ origin, stance: 'agrees', sentence: statement })), experiments: [], reasons: [], surprise: 0, learned: false,
  };
}

function inv(hypotheses, { sources = ['https://a.example.org/x'], skipped } = {}) {
  return {
    id: 'inv-1', question: 'q', topic: 't', askedBy: 'person', startedAt: 1, finishedAt: 2, web: true, queries: ['q1', 'q2'], observations: 4,
    hypotheses, conclusion: 'done', answer: null, openQuestions: [], learned: [], sources, limits: ['cue words'], writeUp: '# w', ...(skipped ? { skipped } : {}),
  };
}

function build(result) {
  const calls = { notes: new Map(), installed: new Map(), asked: [] };
  const t = new TaskSkills({
    investigate: async (question, opts) => { calls.asked.push({ question, opts }); return typeof result === 'function' ? result() : result; },
    notes: { write: (p, c, s) => { calls.notes.set(p, { c, s }); }, remove: (p) => (calls.notes.delete(p) ? 1 : 0) },
    installSkill: (raw) => { calls.installed.set(raw.name, raw); return raw; },
    uninstallSkill: (name) => calls.installed.delete(name),
    now: () => Date.UTC(2026, 11, 5, 12),
  });
  return { t, calls };
}

test('the task is what was asked, without the asking', () => {
  assert.equal(normalizeTask('learn how to back up my home folder?'), 'back up my home folder');
  assert.equal(normalizeTask('Task: convert a video to mp4'), 'convert a video to mp4');
  assert.equal(normalizeTask('please research how to boil water.'), 'boil water');
  assert.equal(normalizeTask('   '), '');
  assert.equal(skillNameFor('back up my home folder'), 'task-back-home-folder');
  assert.match(skillNameFor('???'), /^task-task$/);
});

test('a how-to question about a task is recognised; a short or ordinary message is not', () => {
  assert.equal(howToTask('How do I back up my home folder?'), 'back up my home folder');
  assert.equal(howToTask('how to convert a video to mp4'), 'convert a video to mp4');
  assert.equal(howToTask('how do I look?'), '', 'one word is not a task');
  assert.equal(howToTask('what is the capital of France?'), '');
  assert.equal(howToTask('tell me how to boil water'), '', 'only a message that asks how, from the start');
});

test('something held up: report, method note and skill, with only what held up in them', async () => {
  const { t, calls } = build(inv([
    hyp('H1', 'Water boils at 100 degrees Celsius at sea level.', 'supported', 0.9, ['https://a.example.org/x', 'https://f.example.edu/lab']),
    hyp('H2', 'Water boils at 90 degrees Celsius at sea level.', 'refuted'),
    hyp('H3', 'Salt makes water boil much faster.', 'inconclusive'),
  ]));
  const r = await t.learn('learn how to boil water?');
  assert.equal(calls.asked[0].question, 'How to boil water?');
  assert.deepEqual(calls.asked[0].opts, { web: true, learn: false }, 'reading something once is not learning it');
  assert.equal(r.status, 'installed');
  assert.deepEqual(r.steps.map(s => s.text), ['Water boils at 100 degrees Celsius at sea level.']);
  assert.deepEqual(r.steps[0].sources, ['https://a.example.org/x', 'https://f.example.edu/lab']);
  assert.deepEqual(r.refuted, ['Water boils at 90 degrees Celsius at sea level.']);
  assert.deepEqual(r.unconfirmed, ['Salt makes water boil much faster.']);
  assert.equal(r.web.reached, true);

  const skill = calls.installed.get('task-boil-water');
  assert.ok(skill, 'the prompting skill is installed');
  assert.equal(skill.category, 'perception');
  assert.equal(skill.source, 'topics');
  assert.deepEqual(skill.when, ['boil water']);
  const note = calls.notes.get('skills/task-boil-water');
  assert.match(note.c, /100 degrees/);
  assert.doesNotMatch(note.c, /90 degrees|Salt/, 'what did not hold up is not in the skill');
  assert.ok(note.s.length <= 300);
  assert.match(r.markdown, /## What held up/);
  assert.match(r.markdown, /## Found false/);
  assert.match(r.markdown, /Net skill graft: not done/);
  assert.equal(r.graft, null);
});

test('nothing held up: nothing installed, and the report says why', async () => {
  const offline = build(inv([hyp('H1', 'Maybe this.', 'inconclusive')], { sources: ['mem-1'] }));
  const a = await offline.t.learn('task: tune a guitar');
  assert.equal(a.status, 'not-installed');
  assert.equal(offline.calls.installed.size, 0);
  assert.equal(offline.calls.notes.size, 0);
  assert.equal(a.web.reached, false);
  assert.match(a.reason, /web was not reachable/);
  assert.match(a.markdown, /Not installed/);

  const busy = build(null);
  assert.match((await busy.t.learn('tune a guitar')).reason, /busy/);
  const refused = build(inv([], { skipped: 'that is not something to research' }));
  assert.match((await refused.t.learn('tune a guitar')).reason, /did not run/);
  await assert.rejects(() => busy.t.learn('learn how to   '), TypeError);
});

test('the graft happens only when asked, and the same task again replaces the old skill; uninstall removes it', async () => {
  const { t, calls } = build(() => inv([hyp('H1', 'Turn the peg until the note matches.', 'supported')]));
  const grafts = [];
  const first = await t.learn('tune a guitar', { graft: async (name, neurons) => { grafts.push({ name, neurons }); return { added: 1 }; } });
  assert.equal(grafts.length, 1);
  assert.equal(grafts[0].neurons[0].scripts[0].userSays, 'how do I tune a guitar');
  assert.deepEqual(first.graft, { added: 1 });

  const second = await t.learn('tune a guitar');
  assert.equal(grafts.length, 1, 'no graft unless asked');
  assert.equal(t.get(first.id).status, 'uninstalled');
  assert.match(t.get(first.id).reason, /replaced/);
  assert.equal(t.uninstall(first.id), null, 'a replaced report has nothing left to uninstall');
  assert.ok(calls.installed.has('task-tune-guitar'));

  assert.equal(t.uninstall(second.id).status, 'uninstalled');
  assert.equal(calls.installed.size, 0);
  assert.equal(calls.notes.size, 0);

  const copy = build(null).t;
  copy.restore(JSON.parse(JSON.stringify(t.toJSON())));
  assert.equal(copy.list().length, 2);
});

test('the real server: /api/task-skills researches, reports, installs, and chat uses the skill next time', async () => {
  const pages = [
    ['https://a.example.org/water', 'Water boils at 100 degrees Celsius at sea level. It freezes at 0 degrees.'],
    ['https://b.example.com/physics', 'At sea level, water boils at 100 degrees Celsius.'],
    ['https://c.example.net/kitchen', 'Pure water boils at 100 degrees Celsius at sea level pressure.'],
    ['https://f.example.edu/lab', 'Measured at sea level, water boils at 100 degrees Celsius.'],
    ['https://g.example.gov/standards', 'The boiling point of water at sea level is 100 degrees Celsius; water boils at that temperature.'],
  ];
  // The first searches find three pages; later ones find fresh pages, so each finding is tested on sources that
  // did not suggest it (held-out evidence, as the researcher insists).
  let hits = 0;
  const searx = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    const shown = hits++ < 2 ? pages.slice(0, 3) : pages.slice(3);
    res.end(JSON.stringify({ results: shown.map(([url, content]) => ({ title: 'page', url, content })) }));
  });
  const sport = await freePort();
  await new Promise(r => searx.listen(sport, '127.0.0.1', r));
  const server = await startServer({ env: { NEUROCLAW_SEARXNG_URL: `http://127.0.0.1:${sport}` } });
  try {
    const page = await fetch(`${server.url}/learn-task`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Learn a task/);

    const bad = await api(server.url, '/api/task-skills', { method: 'POST', body: { task: '  ' } });
    assert.equal(bad.status, 400);

    const post = await api(server.url, '/api/task-skills', { method: 'POST', body: { task: 'learn how to boil water at sea level' } });
    assert.equal(post.status, 200, post.text);
    const rep = post.json;
    assert.equal(rep.task, 'boil water at sea level');
    assert.equal(rep.web.reached, true);
    assert.equal(rep.status, 'installed', rep.markdown);
    assert.ok(rep.steps.length >= 1);
    assert.ok(rep.steps.every(s => !/90 degrees/.test(s.text)));
    assert.equal(rep.graft, null, 'no graft unless asked');
    assert.ok(rep.file && existsSync(rep.file), 'the report was saved');
    assert.equal(path.dirname(rep.file), path.join(server.dataDir, 'task-skills'));
    assert.match(readFileSync(rep.file, 'utf8'), /## What held up/);
    const skillFile = path.join(server.cwd, 'extension-builder', 'extensions', 'prompting', `${rep.skill.name}.json`);
    assert.ok(existsSync(skillFile), 'the prompting skill is installed on this machine');
    assert.ok(existsSync(path.join(server.dataDir, 'memory-topics', 'skills', `${rep.skill.name}.md`)), 'the method is filed in memory');

    const list = await api(server.url, '/api/task-skills');
    assert.equal(list.json.reports[0].id, rep.id);
    assert.equal(list.json.reports[0].markdown, undefined, 'the list is light; the report is one GET away');
    assert.equal((await api(server.url, `/api/task-skills?id=${rep.id}`)).json.markdown, rep.markdown);

    // The next time the task comes up, the installed skill answers with the method it researched.
    const chat = await api(server.url, '/api/chat', { method: 'POST', body: { message: 'how do I boil water at sea level?' } });
    assert.equal(chat.status, 200, chat.text);
    assert.match(chat.json.response, /100 degrees/);

    // Chat can hand it a task too.
    const viaChat = await api(server.url, '/api/chat', { method: 'POST', body: { message: 'learn how to boil water at sea level' } });
    assert.equal(viaChat.status, 200, viaChat.text);
    assert.match(viaChat.json.response, /\/learn-task\?id=task-/);

    const reports = (await api(server.url, '/api/task-skills')).json.reports;
    assert.equal(reports.length, 2);
    // The chat run saw only the later pages, so it may or may not have held up; either way one skill is installed.
    const latest = reports.find(r => r.status === 'installed');
    assert.ok(latest);
    assert.equal(reports.filter(r => r.status === 'installed').length, 1);
    const del = await api(server.url, `/api/task-skills?id=${latest.id}`, { method: 'DELETE' });
    assert.equal(del.status, 200, del.text);
    assert.equal(del.json.status, 'uninstalled');
    assert.ok(!existsSync(skillFile), 'uninstalled');
    assert.equal((await api(server.url, `/api/task-skills?id=${latest.id}`, { method: 'DELETE' })).status, 404);
  } finally {
    await server.stop();
    searx.close();
  }
});

test('learning on its own: off by default; when switched on, a how-to question about a new task is researched and answered', async () => {
  const pages = [
    ['https://a.example.org/water', 'Water boils at 100 degrees Celsius at sea level.'],
    ['https://b.example.com/physics', 'At sea level, water boils at 100 degrees Celsius.'],
    ['https://c.example.net/kitchen', 'Pure water boils at 100 degrees Celsius at sea level pressure.'],
    ['https://f.example.edu/lab', 'Measured at sea level, water boils at 100 degrees Celsius.'],
    ['https://g.example.gov/standards', 'The boiling point of water at sea level is 100 degrees Celsius; water boils at that temperature.'],
  ];
  let hits = 0;
  const searx = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    const shown = hits++ < 2 ? pages.slice(0, 3) : pages.slice(3);
    res.end(JSON.stringify({ results: shown.map(([url, content]) => ({ title: 'page', url, content })) }));
  });
  const sport = await freePort();
  await new Promise(r => searx.listen(sport, '127.0.0.1', r));
  const server = await startServer({ env: { NEUROCLAW_SEARXNG_URL: `http://127.0.0.1:${sport}` } });
  try {
    assert.equal((await api(server.url, '/api/task-skills/settings')).json.autoLearn, false, 'off by default');
    await api(server.url, '/api/chat', { method: 'POST', body: { message: 'how do I boil water at sea level?' } });
    assert.equal(hits, 0, 'switched off: a how-to question searches nothing');
    assert.equal((await api(server.url, '/api/task-skills')).json.reports.length, 0);

    assert.equal((await api(server.url, '/api/task-skills/settings', { method: 'PUT', body: { autoLearn: 'yes' } })).status, 400);
    const on = await api(server.url, '/api/task-skills/settings', { method: 'PUT', body: { autoLearn: true } });
    assert.equal(on.status, 200, on.text);
    assert.equal(on.json.autoLearn, true);
    assert.ok(existsSync(path.join(server.dataDir, 'config', 'task-skills.json')), 'the switch is kept in the data folder');

    const chat = await api(server.url, '/api/chat', { method: 'POST', body: { message: 'how do I boil water at sea level?' } });
    assert.equal(chat.status, 200, chat.text);
    assert.match(chat.json.response, /installed the skill task-boil-water-sea-level/);
    assert.match(chat.json.response, /100 degrees/);
    const reports = (await api(server.url, '/api/task-skills')).json.reports;
    assert.equal(reports.length, 1);
    assert.equal(reports[0].status, 'installed');

    // Asked again, the installed skill answers; no new research.
    const before = hits;
    const again = await api(server.url, '/api/chat', { method: 'POST', body: { message: 'how do I boil water at sea level?' } });
    assert.match(again.json.response, /from the skill I installed/);
    assert.equal(hits, before);
  } finally {
    await server.stop();
    searx.close();
  }
});
