/**
 * The five team modes (models && skills/core/team-modes.ts): when one is used, what each one asks the model, what the
 * person gets when an agent fails or time runs out, the expected times, and the picker on the chat page.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Browser } from './browser.mjs';
import { ensureBuilt, dist, removeDir, startServer, browserSkip } from './helpers.mjs';

ensureBuilt();
const HOME = mkdtempSync(join(tmpdir(), 'team-modes-'));
process.env.CORONA_DATA_DIR = HOME;
for (const k of ['NEUROCLAW_TEAM_MODES', 'NEUROCLAW_TEAM_MODES_MAX_MS', 'NEUROCLAW_SPLIT_CHAT', 'NEUROCLAW_AGENT_TOOLS', 'NEUROCLAW_PARALLEL_AI']) delete process.env[k];
after(() => removeDir(HOME));
const M = await import(dist('models && skills/core/team-modes.js'));
const S = await import(dist('models && skills/core/split-chat.js'));
const T = await import(dist('interface/workbench/split-turn.js'));
const { currentAi, runStoppable } = await import(dist('models && skills/core/ai-lane.js'));

const base = { system: 'You are NeuroClaw.', history: [{ role: 'user', content: 'hello' }, { role: 'assistant', content: 'hi' }] };
/** A model that answers by who is asking. An answer may be a function of what was asked. */
function scripted(answers) {
  const calls = [];
  const model = async (turns, opts) => {
    const ask = turns[turns.length - 1].content, ai = currentAi();
    calls.push({ ai, ask, turns, opts });
    const a = answers[ai] ?? answers.any;
    const v = typeof a === 'function' ? a(ask) : a;
    if (v instanceof Error) throw v;
    return v ?? '';
  };
  return { model, calls };
}
const go = (mode, prompt, answers, more = {}) => { const s = scripted(answers); return M.teamModeChat({ kind: 'asked', mode }, { ...base, prompt, model: s.model, ...more }).then(r => ({ r, calls: s.calls })); };

test('a mode is used when picked or asked for, and never for other messages', () => {
  for (const id of ['subagents', 'boost', 'workflows', 'swarm', 'teamwork']) {
    assert.deepEqual(M.modeWish(`/${id} plan my trip`), { kind: 'asked', mode: id });
    assert.deepEqual(M.modeWish('plan a trip to Rome', id), { kind: 'asked', mode: id });
  }
  assert.deepEqual(M.askedForMode('/workflow a -> b'), { mode: 'workflows', rest: 'a -> b' });
  assert.deepEqual(M.askedForMode('use swarm mode to find names'), { mode: 'swarm', rest: 'find names' });
  assert.deepEqual(M.askedForMode('In team-work mode, plan my week'), { mode: 'teamwork', rest: 'plan my week' });
  for (const t of ['plan a trip to Rome', 'use boost to parse this json', 'write about a swarm of bees', '/boosters are fun', '/swarm', 'how does swarm mode work?']) assert.equal(M.modeWish(t), null, t);
  assert.equal(M.modeWish('hi', 'swarm'), null, 'a greeting does not cost a swarm');
  assert.equal(M.modeWish('plan a trip to Rome', 'nonsense'), null);
  assert.equal(M.modeWish('/swarm plan a trip', 'swarm', { NEUROCLAW_TEAM_MODES: 'off' }), null);
});

test('Subagents: helpers start fresh, without the chat, and the main AI writes the answer', async () => {
  const { r, calls } = await go('subagents', 'plan a party', { Planner: '1. researcher: find a place\n2. writer: write the invitation (after 1)', Researcher: 'The barn.', Writer: 'Come to the barn!', 'Main AI': 'The barn it is. Come!' });
  assert.equal(r.text, 'The barn it is. Come!');
  assert.deepEqual(calls.map(c => c.ai), ['Planner', 'Researcher', 'Writer', 'Main AI']);
  assert.ok(!calls[1].turns.some(t => t.content === 'hello'), 'a helper does not get the chat');
  assert.ok(calls[3].turns.some(t => t.content === 'hello'), 'the main AI does');
  assert.match(calls[2].ask, /\[Researcher: find a place\]\nThe barn\./);
  assert.deepEqual(r.mode, { id: 'subagents', name: 'Subagents', replies: 4 });
  assert.deepEqual(r.parts.map(p => p.name), ['Researcher', 'Writer', 'Main AI'], 'the plan is not listed');
  // What the real small Kimi planned: the last part has nothing to do.
  const filler = await go('subagents', 'plan a party', { any: 'x', Planner: '1. researcher: find a place\n2. helper: assist with any additional tasks or questions that arise\n3. writer: write a card (after 1)' });
  assert.deepEqual(filler.r.parts.map(p => p.task), ['find a place', 'write a card', 'write the answer from the results']);
  assert.match(filler.calls[2].ask, /What you build on:\n\[Researcher/);
  // Neither does a last step that stops after one line, as the real small Kimi did.
  const thin = await go('subagents', 'plan a party', { Planner: '1. researcher: find a place\n2. writer: write a card', Researcher: 'The barn. '.repeat(60), Writer: 'Come!', 'Main AI': 'Sure, let us plan!' });
  assert.match(thin.r.text, /^1\. find a place\n\nThe barn\..*2\. write a card\n\nCome!$/s);
  assert.equal(thin.r.joined, 'sections');
  // The real small Kimi: a reply that only says the job again is no work.
  const ask = 'Help me plan a small birthday party for my 7 year old at home, with a budget of $100.';
  const echo = 'Plan a small birthday party for your 7-year-old at home with a budget of $100.';
  assert.ok(M.echoes(echo, ask)); assert.ok(!M.echoes('A treasure hunt in the garden, $20 of cake, and paper crowns for a party at home.', ask));
  const parrot = await go('subagents', ask, { any: echo });
  assert.equal(parrot.r, null, 'nobody did anything: the ordinary way answers');
  const woke = await go('subagents', ask, { Planner: '1. researcher: find a place\n2. writer: write a card', any: 'A long table in the garden.', 'Main AI': (a) => (/only says the job again/.test(a) ? 'Hold it in the garden.' : echo) });
  assert.equal(woke.r.text, 'Hold it in the garden.');
  // The real small Kimi went on into the garden example of the instructions; those lines are nobody's job.
  const garden = '1. researcher: list running injuries\n2. writer: make a running plan\n3. researcher: Find vegetables that grow in shade\n4. writer: Write a planting calendar for them (after 3)\n5. helper: recommend garden tools';
  assert.deepEqual(S.parsePlan(garden, 'help me start running').map(p => p.task), ['list running injuries', 'make a running plan']);
  assert.equal(S.parsePlan(garden, 'help me with my garden').length, 5);
  // The last step failing loses nothing.
  const lost = await go('subagents', 'plan a party', { Planner: '1. researcher: find a place\n2. writer: write a card', Researcher: 'The barn.', Writer: 'Come!', 'Main AI': new Error('busy') });
  assert.match(lost.r.text, /The barn\..*Come!.*Not done:\n- write the answer from the results \(busy\)/s);
});

test('Boost: starts from the ordinary answer, tries again without seeing it, and settles between the two', async () => {
  const same = await go('boost', 'what is 2 and 2', { 'First try': 'It is 4.', 'Second try': 'it is **4**' });
  assert.equal(same.r.text, 'It is 4.');
  assert.deepEqual(same.calls[0].turns, [{ role: 'system', content: base.system }, ...base.history, { role: 'user', content: 'what is 2 and 2' }], 'asked exactly as an ordinary reply is');
  assert.equal(same.r.mode.replies, 2, 'the same answer twice needs no third reply');
  const mended = await go('boost', 'what is 2 and 2', { 'First try': '5', 'Second try': '4', 'Finished answer': 'Four.' });
  assert.equal(mended.r.text, 'Four.');
  assert.ok(!mended.calls[1].turns.some(t => t.content.includes('5')), 'the second try does not see the first');
  assert.match(mended.calls[2].ask, /\[Answer 1\]\n5.*\[Answer 2\]\n4/s);
  const broke = await go('boost', 'what is 2 and 2', { 'First try': '4', 'Second try': 'four', 'Finished answer': new Error('busy') });
  assert.match(broke.r.text, /^4\n\nNot done:/, 'the first answer stands');
  // The real small Kimi: a reply that stops before its answer is told to go on, and never replaces a finished one.
  const promise = "The film starts at 7:40. Let's break this down step by step.";
  const stuck = await go('boost', 'when does it end', { 'First try': 'At 10:15 pm.', any: promise });
  assert.equal(stuck.r.text, 'At 10:15 pm.');
  assert.deepEqual(stuck.calls.map(c => c.ai), ['First try', 'Second try', 'Second try', 'Finished answer', 'Finished answer']);
  assert.match(stuck.calls[2].ask, /Go on from there/);
  assert.equal(stuck.calls[2].turns.at(-2).content, promise);
  for (const t of [promise, 'We will count them:', "Here it is.\n\nLet's add these two results together."]) assert.ok(M.unfinished(t), t);
  for (const t of ['At 10:15 pm.', "Let's add them: 40 and 2. That makes 42.", 'Yes', '```js\nlet s = 1;\n```']) assert.ok(!M.unfinished(t), t);
  process.env.NEUROCLAW_REPLY_TIMEOUT_MS = '40';
  try {
    const slow = await go('boost', 'what is its area', { 'First try': 'It is 108.', 'Second try': '108, I think.', 'Finished answer': () => new Promise(done => setTimeout(done, 60, 'We can simplify it to 6w + 2')) }, { totalMs: 0 });
    assert.match(slow.r.text, /^It is 108\.\n\nThe time ran out/, 'half an answer does not replace a whole one');
  } finally { delete process.env.NEUROCLAW_REPLY_TIMEOUT_MS; }
  const half = await go('boost', 'what is 2 and 2', { 'First try': new Error('busy'), 'Second try': '4' });
  assert.match(half.r.text, /^4\n\nNot done:/);
});

test('Workflows: your own steps in order, or a ready-made set, and a failed step stops what needs it', async () => {
  const own = await go('workflows', 'find facts about bees -> write a poem from them -> give it a title', { 'Step 1': 'Bees dance.', 'Step 2': 'O bees', 'Step 3': 'Dance' });
  assert.deepEqual(own.calls.map(c => c.ai), ['Step 1', 'Step 2', 'Step 3']);
  assert.match(own.calls[2].ask, /Bees dance\..*O bees/s);
  assert.match(own.r.text, /1\. find facts about bees\n\nBees dance\..*3\. give it a title\n\nDance/s);
  assert.equal(own.r.plannedBy, 'person');
  const set = await go('workflows', 'write a python script that sorts files', { Plan: 'p', Write: 'w', Test: 't', Finish: 'the code' });
  assert.equal(set.r.text, 'the code');
  const fail = await go('workflows', 'write a python script that sorts files', { Plan: 'the plan', Write: new Error('broken') });
  assert.deepEqual(fail.r.parts.map(p => p.status), ['done', 'failed', 'skipped', 'skipped']);
  assert.match(fail.r.text, /^the plan\n\nNot done:/);
  for (const [text, first] of [['should I buy or rent', 'Options'], ['write a letter to my aunt', 'Outline'], ['explain black holes', 'Questions'], ['sort my week out please', 'Understand']]) {
    assert.equal(M.WORKFLOWS.find(w => w.when.test(text)).steps[0].name, first, text);
  }
});

test('Swarm: one agent for each item of a list, or for each side the AI lists, never more than 8', async () => {
  const list = await go('swarm', 'give the capital of each\n- France\n- Peru\n- Japan', { 'Bee 1': 'Paris', 'Bee 2': 'Lima', 'Bee 3': 'Tokyo' });
  assert.equal(list.r.text, '1. France\n\nParis\n\n2. Peru\n\nLima\n\n3. Japan\n\nTokyo');
  assert.equal(list.calls.length, 3, 'nothing extra to pay for');
  const many = await go('swarm', `translate each\n${Array.from({ length: 20 }, (_, i) => `- word number ${i}`).join('\n')}`, { any: 'x' });
  assert.equal(many.calls.length, 8);
  assert.ok(Array.from({ length: 20 }, (_, i) => many.calls.some(c => c.ask.split('at most 5 sentences:').pop().match(new RegExp(`number ${i}\\b`)))).every(Boolean), 'every item is given to somebody');
  const sides = await go('swarm', 'is it smart to keep bees', { Scout: '1. cost\n2. stings\n3. honey', Queen: 'Yes.', any: 'a note' });
  assert.equal(sides.r.text, 'Yes.');
  assert.deepEqual(sides.r.parts.map(p => p.name), ['Bee 1', 'Bee 2', 'Bee 3', 'Queen']);
  const unread = await go('swarm', 'is it smart to keep bees', { Scout: 'Bees are great.', Queen: 'Yes.', any: 'a note' });
  assert.equal(unread.r.parts.length, 7, 'a list that cannot be read is replaced');
  let now = 0, peak = 0;
  await M.teamModeChat({ kind: 'asked', mode: 'swarm' }, { ...base, prompt: '- one a\n- two b\n- three c\n- four d', concurrency: 3, model: async () => { peak = Math.max(peak, ++now); await new Promise(x => setTimeout(x, 15)); now--; return 'x'; } });
  assert.equal(peak, 3);
});

test('Teamwork: each member reads the others and keeps or improves their own part', async () => {
  const { r, calls } = await go('teamwork', 'plan a party', {
    Planner: '1. researcher: find a place\n2. writer: write the invitation',
    Researcher: ask => (/Now that you have read/.test(ask) ? 'KEEP' : 'The barn, at 5.'),
    Writer: ask => (/Now that you have read/.test(ask) ? 'Come to the barn at 5!' : 'Come at 6!'),
    any: ask => (/Now that you have read/.test(ask) ? (/You are Researcher/.test(ask) ? 'KEEP' : 'Come to the barn at 5!') : ''),
    Team: 'Barn, 5.',
  });
  assert.equal(r.text, 'Barn, 5.');
  assert.equal(r.mode.replies, 6);
  const last = calls.find(c => c.ai === 'Team').ask;
  assert.match(last, /The barn, at 5\..*Come to the barn at 5!/s);
  assert.doesNotMatch(last, /KEEP|Come at 6/);
  assert.equal(r.notes.length, 2);
  assert.ok(calls.find(c => c.ai === 'Writer, second look').ask.includes('The barn, at 5.'));
});

test('time is shared, a stop ends it, and nobody working is left on show', async () => {
  const s = await go('boost', 'a long question here', { any: 'x' }, { totalMs: 90_000 });
  assert.ok(s.calls[0].opts.deadlineMs <= 30_000);
  const none = await go('workflows', 'explain black holes', { any: new Error('x') });
  assert.equal(none.r, null, 'nothing done: the ordinary way answers');
  const stop = new AbortController(); let n = 0;
  const r = await runStoppable(stop.signal, () => M.teamModeChat({ kind: 'asked', mode: 'teamwork' }, { ...base, prompt: 'plan my week', model: async () => { n++; stop.abort(new Error('stop')); return '1. helper: a job\n2. helper: b job'; } }));
  assert.equal(r, null); assert.equal(n, 1);
  assert.deepEqual(S.splitAgentsNow(), []);
  assert.equal(M.modesMaxMs({}), 30 * 60_000); assert.equal(M.modesMaxMs({ NEUROCLAW_TEAM_MODES_MAX_MS: '0' }), 0);
});

test('it runs through the chat hook, also with Split switched off, and off means off', async () => {
  const { model } = scripted({ any: 'yes' });
  const req = { wish: { kind: 'asked', mode: 'boost' }, prompt: '/boost is it so', system: 's', history: [], maxTokens: 100 };
  const deps = { on: () => false, model: () => model, workbench: () => null };
  process.env.NEUROCLAW_SPLIT_CHAT = 'off';
  try { assert.equal((await T.splitTurn(req, deps)).text, 'yes'); } finally { delete process.env.NEUROCLAW_SPLIT_CHAT; }
  process.env.NEUROCLAW_TEAM_MODES = 'off';
  try { assert.equal(await T.splitTurn(req, deps), null); } finally { delete process.env.NEUROCLAW_TEAM_MODES; }
  assert.equal(await T.splitTurn(req, { ...deps, model: () => null }), null, 'no open model');
});

test('the expected time: from this mode\'s own runs, else an ordinary reply\'s, and neither spoils the other', async () => {
  const { RunClock } = await import(dist('models && skills/core/run-clock.js'));
  assert.equal(M.modeTimes([]).swarm.ms, null);
  const clock = new RunClock(null);
  const run = (ms, mode, end) => clock.end(clock.begin({ kind: 'chat', at: 1000, ...(mode ? { mode } : {}) }), true, 1000 + ms, end);
  for (let i = 0; i < 5; i++) run(10_000);
  assert.deepEqual(M.modeTimes(clock.past()).boost, { ms: 25_000, from: 'ordinary', replies: [2, 3] });
  for (let i = 0; i < 3; i++) run(70_000, 'boost');
  assert.equal(M.modeTimes(clock.past()).boost.ms, 70_000);
  assert.equal(M.modeTimes(clock.past()).teamwork.ms, 70_000, 'seven ordinary replies');
  assert.equal(run(9000, 'boost', null).mode, undefined, 'one AI answered after all');
});

test('the terminal chat sends a mode as a message', async () => {
  const { parseSlash } = await import(dist('interface/chat-terminal.js'));
  assert.equal(parseSlash('/swarm find names'), null);
  assert.deepEqual(parseSlash('/swarm'), { name: 'swarm', arg: '' });
  assert.deepEqual(parseSlash('/chats 2'), { name: 'chats', arg: '2' });
});

test('the chat page: off at first, the picked mode is sent, explained and kept, and the three dots say what it did', { skip: browserSkip() }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'team-page-'));
  const srv = await startServer({ dataDir: dir, env: { HOME: dir, NEUROCLAW_OPEN_MODEL: 'off' } });
  let browser;
  try {
    browser = await Browser.launch();
    const pg = await browser.newPage();
    await pg.emulate({ width: 1280, height: 900, mobile: false, scale: process.env.MODES_SHOT ? 2 : 1 });
    await pg.goto(srv.url + '/');
    await pg.waitFor('window.ncChats && ncChats.current() && window.ncTeamMode');
    assert.equal(await pg.eval('document.getElementById("team-mode").value'), '');
    assert.equal(await pg.eval('document.getElementById("team-mode-note").offsetHeight'), 0);
    assert.equal(await pg.eval('document.querySelectorAll("#team-mode option").length'), 6);
    // Really sent to the server, which has no model here: one AI answers and the page says the mode was not used.
    assert.match(await pg.eval(`(async () => { await ncTeamMode.refresh(); const p = document.getElementById('team-mode'); p.value = 'swarm'; p.dispatchEvent(new Event('change')); return document.getElementById('team-mode-note').innerText; })()`), /needs Kimi, which is off/);
    const real = await pg.eval(`fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'plan a trip to Rome', mode: 'swarm' }) }).then(r => r.json()).then(d => d.details && d.details.modeNotUsed)`);
    assert.equal(real, 'swarm');
    const reply = { response: 'Bees are smart.', details: { split: { mode: { id: 'swarm', name: 'Swarm', replies: 4 }, plannedBy: 'ai', joined: 'ai', ms: 3000, notes: [], parts: [{ id: 1, name: 'Bee 1', role: 'researcher', task: 'cost', after: [], status: 'done', text: '<b>cheap</b>', ms: 1200, tries: 1 }] } } };
    await pg.eval(`(() => { const real = window.fetch; window.fetch = (u, o) => { const j = (x) => Promise.resolve(new Response(JSON.stringify(x), { headers: { 'content-type': 'application/json' } }));
      if (u === '/api/chat') { window.sentBody = JSON.parse(o.body); return j(${JSON.stringify(reply)}); }
      if (u === '/api/run-clock?modes=1') return j({ modes: { swarm: { ms: 420000, from: 'ordinary', replies: [3, 10] } } });
      return real(u, o); }; return ncTeamMode.refresh().then(() => true); })()`);
    const pick = v => pg.eval(`(() => { const p = document.getElementById('team-mode'); p.value = '${v}'; p.dispatchEvent(new Event('change')); return true; })()`);
    await pick('swarm');
    assert.match(await pg.eval('document.getElementById("team-mode-note").innerText'), /Swarm is on\..*8 small quick agents.*At least 7m: it writes 3 to 10 answers/s);
    assert.equal(await pg.eval('document.getElementById("route-split").disabled'), true);
    await pg.eval('document.getElementById("route-optimize").click(); true');
    assert.equal(await pg.eval('document.getElementById("route-split").disabled'), true, 'another box does not bring Split back');
    if (process.env.MODES_SHOT) { await new Promise(r => setTimeout(r, 800)); await pg.screenshot(process.env.MODES_SHOT); }
    await pg.eval(`(() => { const i = document.getElementById('input'); i.value = 'is it smart to keep bees'; document.getElementById('send-btn').click(); return true; })()`);
    await pg.waitFor('document.querySelector(".message.ai .dots-btn[title=\'How this answer was built\']")');
    assert.equal(await pg.eval('window.sentBody.mode'), 'swarm');
    await pg.eval('[...document.querySelectorAll(".dots-btn")].filter(b => b.title === "How this answer was built").pop().click(); true');
    assert.match(await pg.eval('document.querySelector(".split-agents").textContent'), /Swarm: the AI wrote 4 replies for this.*Bee 1: cost.*<b>cheap<\/b>/s);
    assert.equal(await pg.eval('localStorage.getItem("nc-team-mode")'), 'swarm');
    await pg.eval('document.getElementById("route-instant").click(); true');
    assert.equal(await pg.eval('ncTeamMode.now()'), undefined, 'not with Instant');
    assert.equal(await pg.eval('document.getElementById("team-mode-note").offsetHeight'), 0);
    await pg.eval('document.getElementById("route-instant").click(); document.getElementById("team-mode-off").click(); true');
    assert.equal(await pg.eval('ncTeamMode.now()'), undefined);
    assert.equal(await pg.eval('document.getElementById("route-split").disabled'), false);
    // On a phone nothing sticks out of the side.
    await pick('teamwork');
    await pg.emulate({ width: 390, height: 844, mobile: true, scale: process.env.MODES_SHOT ? 3 : 1 });
    await new Promise(r => setTimeout(r, 300));
    assert.ok(await pg.eval('document.documentElement.scrollWidth <= 390 && document.getElementById("team-mode").getBoundingClientRect().right <= 390'));
    if (process.env.MODES_SHOT) await pg.screenshot(process.env.MODES_SHOT.replace('.png', '-phone.png'));
  } finally { await browser?.close(); await srv.stop(); removeDir(dir); }
});
