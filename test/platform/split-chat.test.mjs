/**
 * One chat split between several agents (models && skills/core/split-chat.ts, interface/workbench/split-turn.ts): when
 * it happens, the parts, the shared notes, the combined answer, and what happens when an agent fails.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Browser } from './browser.mjs';
import { ensureBuilt, dist, removeDir, startServer, browserSkip } from './helpers.mjs';

ensureBuilt();
const HOME = mkdtempSync(join(tmpdir(), 'split-chat-'));
process.env.CORONA_DATA_DIR = HOME;
for (const k of ['NEUROCLAW_SPLIT_CHAT', 'NEUROCLAW_AGENT_TOOLS', 'NEUROCLAW_PARALLEL_AI', 'NEUROCLAW_SPLIT_MAX_MS']) delete process.env[k];
after(() => removeDir(HOME));
const S = await import(dist('models && skills/core/split-chat.js'));
const T = await import(dist('interface/workbench/split-turn.js'));
const { currentAi } = await import(dist('models && skills/core/ai-lane.js'));

/** A model that answers by who is asking and what was asked, and keeps what it was given. */
function scripted(answers) {
  const calls = [];
  const model = async (turns, opts) => {
    const ask = turns[turns.length - 1].content;
    calls.push({ ai: currentAi(), ask, turns, opts });
    const a = answers[currentAi() ?? 'plan'];
    const v = typeof a === 'function' ? a(ask, calls) : a;
    if (v instanceof Error) throw v;
    return v ?? '';
  };
  return { model, calls };
}
const base = { prompt: 'do it', system: 'You are NeuroClaw.', history: [{ role: 'user', content: 'hello' }, { role: 'assistant', content: 'hi' }] };

test('asking for agents is noticed however it is said, and talking about agents is not an order', () => {
  for (const [text, count] of [
    ['send two agents to find cheap flights and write my packing list', 2],
    ['Have 3 AIs look at this from different sides', 3],
    ['use several agents for this', undefined],
    ['split this between two helpers', 2],
    ['Please split this conversation, I want both answers', undefined],
    ['have one agent plan the trip and another check the budget', undefined],
    ['I need this done. Can you send a couple of agents to work on it?', 2],
    ['/split write a poem and a song', undefined],
  ]) assert.deepEqual(S.askedToSplit(text), count ? { count } : {}, text);
  for (const text of ['hi', 'how do I split a string in python?', 'How do multiple agents work together?', 'split the bill between two people',
    'what are AI agents', 'don\'t send two agents, just answer', 'write a story about an agent in London and another city', 'make me a sandwich',
    'explain how to use multiple agents in a team']) assert.equal(S.askedToSplit(text), null, text);
});

test('without the switch only an asked-for split happens; a short message never costs a plan', () => {
  const two = 'Write a poem about rain for my sister. What is the capital of France?';
  assert.equal(S.splitWish(two), null);
  assert.deepEqual(S.splitWish(two, true), { kind: 'maybe' });
  assert.deepEqual(S.splitWish(two, false, { NEUROCLAW_SPLIT_CHAT: 'auto' }), { kind: 'maybe' });
  assert.equal(S.splitWish('hi', true), null);
  assert.equal(S.splitWish('what is the weather like in Boston today, roughly?', true), null);
  assert.equal(S.splitWish('send two agents to do it', true, { NEUROCLAW_SPLIT_CHAT: 'off' }), null);
});

test('parts the person spelled out are used as they are, and nothing asked for is lost', () => {
  const p = S.partsFromText('Send two agents: one to find the best laptop under $500, and another to write an email to my boss.');
  assert.deepEqual(p.map(x => [x.role, x.task, x.after]), [['researcher', 'find the best laptop under $500', []], ['writer', 'write an email to my boss', []]]);
  assert.deepEqual(S.partsFromText('have one agent plan the trip and another check the budget').map(x => x.task), ['plan the trip', 'check the budget']);
  const list = S.partsFromText('use agents\n1. write a sort function\n2. test it\n3. find a name for the app');
  assert.deepEqual(list.map(x => x.after), [[], [1], []]);
  const grouped = S.partsFromText('use two agents\n- find a hotel\n- find a flight\n- write a list\n- write a note', 2);
  assert.equal(grouped.length, 2);
  assert.match(grouped.map(x => x.task).join(' '), /hotel.*flight.*list.*note/);
  assert.deepEqual(S.partsFromText('send two agents to plan my week'), []);
});

test('the AI\'s plan is read forgivingly and can never wait on itself', () => {
  const plan = S.parsePlan('Here is the plan:\n**1. researcher: find three facts**\n2. writer - write it up (after 1, 3)\n3. checker: check the text (after 2)\n3. checker: check the text');
  assert.deepEqual(plan.map(p => [p.name, p.after]), [['Researcher', []], ['Writer', [1]], ['Checker', [2]]]);
  // Two agents asked for, three parts planned: nothing is dropped and the order still holds.
  assert.deepEqual(S.fitParts(plan, 2).map(p => [p.role, p.task, p.after]), [['researcher', 'find three facts; and write it up', []], ['checker', 'check the text', [1]]]);
  // What the real small Kimi wrote: no "(after 1)", and a coder for a packing list.
  assert.deepEqual(S.parsePlan('1. researcher: Research sights in Boston.\n2. writer: Create an itinerary based on the research.\n3. coder: Develop a packing checklist.').map(p => [p.role, p.after]), [['researcher', []], ['writer', [1]], ['helper', []]]);
  assert.equal(S.parsePlan('1. researcher: what to do\n2. writer: what to do (after 1)'), null, 'the form handed back is not a plan');
  const shown = S.planPrompt('plan my week', { kind: 'asked' }).split('\n').filter(l => /^\d\./.test(l)).join('\n');
  assert.ok(shown); assert.equal(S.parsePlan(shown), null, 'nor is the example');
  assert.deepEqual(S.parsePlan('1. planner: organize a weekend trip\n2. researcher: find travel deals').map(p => [p.role, p.task]), [['helper', 'organize a weekend trip'], ['researcher', 'find travel deals']]);
  assert.equal(S.parsePlan('ONE'), 'one');
  assert.equal(S.parsePlan('Sure! Paris is lovely.'), null);
  assert.equal(S.tidyParts(Array.from({ length: 20 }, (_, i) => ({ task: `thing number ${i}` }))).length, S.MAX_PARTS);
  assert.deepEqual(S.fallbackParts('send two agents to plan my week').map(p => [p.role, p.after]), [['helper', []], ['checker', [1]]]);
});

test('two separate jobs: two agents, both results word for word, no extra model call', async () => {
  const { model, calls } = scripted({ Researcher: 'Laptop A is best.', Writer: 'Dear boss, ...' });
  const r = await S.splitChat({ kind: 'asked' }, { ...base, prompt: 'one agent to find a good laptop and another to write an email to my boss', model });
  assert.equal(calls.length, 2);
  assert.equal(r.plannedBy, 'person');
  assert.equal(r.joined, 'sections');
  assert.equal(r.text, '1. find a good laptop\n\nLaptop A is best.\n\n2. write an email to my boss\n\nDear boss, ...');
  // Both conversations start with the same words, so the model reads them once.
  const [a, b] = calls.map(c => c.turns.map(t => t.content).join('\n'));
  let same = 0; while (a[same] === b[same]) same++;
  assert.ok(same > base.system.length + 80, `shared start ${same}`);
  assert.equal(calls[0].turns[1].content, 'hello', 'each agent sees the conversation');
  assert.doesNotMatch(calls[0].ask, /ASK|NOTE/, 'separate jobs get the short brief');
  assert.equal(S.readReply('Rain falls.\nASK Writer: write a poem', ['Researcher']).text, 'Rain falls.', 'a question to itself is dropped');
});

test('later agents read the notes and results of earlier ones, and the last part is the answer', async () => {
  const { model, calls } = scripted({
    plan: '1. researcher: find facts about bees\n2. writer: write a short text from the facts (after 1)',
    Researcher: 'Bees dance.\nNOTE: the audience is children', Writer: 'Bees dance to talk!',
  });
  const r = await S.splitChat({ kind: 'asked', count: 2 }, { ...base, model });
  assert.equal(r.text, 'Bees dance to talk!');
  assert.equal(r.joined, 'last');
  const w = calls.find(c => c.ai === 'Writer').ask;
  assert.match(w, /\[Researcher\]\nBees dance\./);
  assert.match(w, /Researcher: the audience is children/);
  assert.doesNotMatch(r.parts[0].text, /NOTE/);
});

test('an agent can ask another one and finishes with its answer; with a checker the AI writes one answer', async () => {
  const { model } = scripted({
    plan: '1. coder: write the function\n2. checker: check the function (after 1)',
    Coder: (ask) => (/The answers:/.test(ask) ? 'def f(x): return x' : 'draft\nASK Checker: tabs or spaces?'),
    Checker: (ask) => (/asks you/.test(ask) ? 'Spaces.' : 'It is right.'),
    Combiner: 'Use def f(x): return x',
  });
  const r = await S.splitChat({ kind: 'asked' }, { ...base, model });
  assert.equal(r.parts[0].text, 'def f(x): return x');
  assert.deepEqual(r.notes, [{ from: 'Coder', to: 'Checker', text: 'asked: tabs or spaces?' }, { from: 'Checker', to: 'Coder', text: 'Spaces.' }]);
  assert.equal(r.joined, 'ai');
  assert.equal(r.text, 'Use def f(x): return x');
});

test('a failing agent is tried again, then named in the answer; what waited for it does not run; all failing gives null', async () => {
  let n = 0;
  const parts = S.tidyParts([{ role: 'helper', task: 'part a here' }, { role: 'coder', task: 'part b here' }, { role: 'writer', task: 'part c here', after: [2] }]);
  const { model, calls } = scripted({ Helper: () => (++n === 1 ? new Error('busy') : 'A done'), Coder: new Error('broken'), Writer: 'never' });
  const r = await S.runParts(parts, { ...base, model });
  assert.deepEqual(r.parts.map(p => [p.status, p.tries]), [['done', 2], ['failed', 2], ['skipped', 0]]);
  assert.match(r.text, /^A done\n\nNot done:\n- part b here \(broken\)\n- part c here \(it needed Coder's part/);
  assert.ok(!calls.some(c => c.ai === 'Writer'));
  assert.deepEqual(S.splitAgentsNow(), []);
  assert.equal(await S.runParts(parts, { ...base, model: async () => { throw new Error('x'); } }), null);
});

test('agents go together when there is room, one after another when not, and the time is shared', async () => {
  const parts = S.tidyParts([{ task: 'job number one' }, { task: 'job number two' }, { task: 'job number three' }]);
  for (const [concurrency, most] of [[1, 1], [3, 3]]) {
    let now = 0, peak = 0; const times = [];
    const r = await S.runParts(parts, { ...base, concurrency, totalMs: 60_000, model: async (_t, o) => { times.push(o.deadlineMs); peak = Math.max(peak, ++now); await new Promise(x => setTimeout(x, 20)); now--; return 'ok'; } });
    assert.equal(peak, most);
    assert.equal(r.parts.length, 3);
    assert.ok(times[0] <= 60_000 / (concurrency === 1 ? 3 : 1), String(times[0]));
  }
  const slow = await S.runParts(parts.slice(0, 2), { ...base, totalMs: 2400, model: async (_t, o) => { await new Promise(x => setTimeout(x, o.deadlineMs)); return 'half a sen'; }, concurrency: 2 });
  assert.match(slow.text, /The time ran out before these were finished:\n- job number one\n- job number two$/);
  const late = await S.runParts(parts, { ...base, totalMs: 1500, model: async () => { await new Promise(x => setTimeout(x, 1400)); return 'ok'; }, concurrency: 2 });
  assert.match(late.text, /Not done:\n- job number three \(the time for this ran out\)/);
});

test('with the Split switch the AI may still say ONE, and then nothing is split', async () => {
  const { model, calls } = scripted({ plan: 'ONE' });
  assert.equal(await S.splitChat({ kind: 'maybe' }, { ...base, model }), null);
  assert.equal(calls.length, 1);
});

test('with the tool harness: each agent uses tools through the permissions, a researcher cannot write, and none can start more', async () => {
  const { Workbench } = await import(dist('interface/workbench/workbench.js'));
  const root = mkdtempSync(join(tmpdir(), 'split-wb-'));
  writeFileSync(join(root, 'a.txt'), 'the code word is plum');
  const wb = new Workbench({ root, dataDir: HOME, approve: async () => true });
  const call = (name, args) => `<tool_call>\n${JSON.stringify({ name, arguments: args })}\n</tool_call>`;
  const tried = {};
  const model = async (turns) => {
    const ai = currentAi(), step = turns.filter(t => t.role === 'tool').length, lastTurn = turns[turns.length - 1].content;
    if (ai === 'Researcher') {
      if (step === 0) { tried.system = turns[0].content; return call('read_file', { path: 'a.txt' }); }
      if (step === 1) { tried.read = lastTurn; return call('write_file', { path: 'bad.txt', content: 'x' }); }
      if (step === 2) return call('share_note', { note: 'the word is plum' });
      return 'The word is plum.';
    }
    if (step === 0) return call('write_file', { path: 'good.txt', content: 'plum' });
    if (step === 1) return call('read_notes', {});
    tried.notes = lastTurn; return 'Wrote it.';
  };
  const r = await T.splitTurn({ wish: { kind: 'asked' }, prompt: 'use agents\n1. find the code word in a.txt\n2. build good.txt with it', system: 's', history: [], maxTokens: 100 }, { on: () => true, model: () => model, workbench: () => wb });
  assert.deepEqual(r.parts.map(p => [p.name, p.status, p.why]), [['Researcher', 'done', undefined], ['Helper', 'done', undefined]]);
  assert.match(tried.read, /plum/);
  assert.ok(existsSync(join(root, 'good.txt')));
  assert.ok(!existsSync(join(root, 'bad.txt')), 'a researcher only reads');
  assert.doesNotMatch(tried.system, /"name":"(?:agent|split_chat|ask_user|write_file)"/);
  assert.match(tried.notes, /Researcher: the word is plum/);
  assert.ok(r.parts[0].tools.includes('read_file'));
  removeDir(root);
});

test('split_chat lets the AI split a job itself, and needs two real parts', async () => {
  const { model } = scripted({ Helper: 'one', 'Helper 2': 'two' });
  const tool = T.splitTool(base, { on: () => false, model: () => model, workbench: () => null });
  const ctx = { root: '/', todos: [], runTool: async (_r, fn) => ({ ok: true, value: await fn(), notes: [], verdict: {} }) };
  assert.match(await tool.run({ parts: [{ task: 'first thing' }] }, ctx), /^\[not done\]/);
  assert.equal(await tool.run({ parts: [{ task: 'first thing' }, { task: 'second thing' }] }, ctx), '[Helper: first thing]\none\n\n[Helper 2: second thing]\ntwo');
  process.env.NEUROCLAW_SPLIT_CHAT = 'off';
  try { assert.equal(T.splitTool(base, { workbench: () => null }), null); } finally { delete process.env.NEUROCLAW_SPLIT_CHAT; }
});

test('the brain: only a turn that carries the wish is split, brain.split switches it off, an agent never splits again', async () => {
  const { NeuroclawLLM } = await import(dist('models && skills/llm.js'));
  const { runAsAi } = await import(dist('models && skills/core/ai-lane.js'));
  const llm = new NeuroclawLLM({ selfExtensionsDir: mkdtempSync(join(tmpdir(), 'split-ext-')), bundledExtensionsDir: null });
  const seen = [];
  llm.openModelReply = async (_p, o) => { seen.push(o.splitNow ?? null); return 'x'; };
  const split = { kind: 'asked' };
  await llm.generate('a b c', {});
  await llm.generate('a b c', { split });
  await runAsAi('Coder', () => llm.generate('a b c', { split }));
  llm.brainPlugins.setEnabled('brain.split', false);
  await llm.generate('a b c', { split });
  assert.deepEqual(seen, [null, split, null, null]);
});

test('the chat page: the Split box is sent and kept, and the three dots list who did what', { skip: browserSkip() }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'split-page-'));
  const srv = await startServer({ dataDir: dir, env: { HOME: dir, NEUROCLAW_OPEN_MODEL: 'off' } });
  let browser;
  try {
    browser = await Browser.launch();
    const pg = await browser.newPage();
    await pg.emulate({ width: 1280, height: 900, mobile: false, scale: 1 });
    await pg.goto(srv.url + '/');
    await pg.waitFor('window.ncChats && ncChats.current()');
    assert.equal(await pg.eval('document.getElementById("route-split").checked'), false, 'off by default');
    // The reply is made here (no model in this test); everything on the page is the real page.
    const reply = { response: '1. find a laptop\n\nLaptop A.\n\n2. write an email\n\nDear boss', details: { split: { plannedBy: 'person', joined: 'sections', ms: 3000, notes: [{ from: 'Researcher', to: '*', text: 'under $500' }],
      parts: [{ id: 1, name: 'Researcher', role: 'researcher', task: 'find a laptop', after: [], status: 'done', text: '<b>Laptop A.</b>', ms: 1200, tries: 1, tools: ['web_search'] }, { id: 2, name: 'Writer', role: 'writer', task: 'write an email', after: [], status: 'failed', text: '', why: 'it gave no answer', ms: 900, tries: 2 }] } } };
    await pg.eval(`(() => { const real = window.fetch; window.fetch = (u, o) => { if (u === '/api/chat') { window.sentBody = JSON.parse(o.body); return Promise.resolve(new Response(JSON.stringify(${JSON.stringify(reply)}), { headers: { 'content-type': 'application/json' } })); } return real(u, o); };
      document.getElementById('route-split').click(); const i = document.getElementById('input'); i.value = 'find a laptop and write an email'; document.getElementById('send-btn').click(); return true; })()`);
    await pg.waitFor('document.querySelector(".message.ai .dots-btn[title=\'How this answer was built\']")');
    assert.equal(await pg.eval('window.sentBody.split'), true);
    assert.ok(await pg.eval('document.querySelector(".message.ai:last-of-type > div").innerText.split("\\n").length > 4'), 'the parts stay on their own lines');
    assert.equal(await pg.eval('localStorage.getItem("nc-route-split")'), '1');
    await pg.eval('[...document.querySelectorAll(".dots-btn")].filter(b => b.title === "How this answer was built").pop().click(); true');
    const text = await pg.eval('document.querySelector(".split-agents").textContent');
    assert.match(text, /Split between 2 agents.*Researcher: find a laptop \(1\.2 s\).*<b>Laptop A\.<\/b>.*web_search.*Writer: write an email \(failed\).*told each other \(1\)/s);
    assert.equal(await pg.eval('document.querySelectorAll(".split-agents b").length'), 0, 'an agent\'s words are text, never markup');
    if (process.env.SPLIT_SHOT) { await pg.eval('document.querySelector(".split-agents details").open = true; const c = document.getElementById("chat-container"); c.scrollTop = c.scrollHeight; true'); await new Promise(r => setTimeout(r, 800)); await pg.screenshot(process.env.SPLIT_SHOT); }
  } finally { await browser?.close(); await srv.stop(); removeDir(dir); }
});
