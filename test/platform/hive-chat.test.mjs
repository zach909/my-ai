/**
 * The hive mind in a chat (models && skills/core/hive-chat.ts): when it is asked for, the minds answering alone, the
 * majority, the one reply, and the chat page's Hive box.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Browser } from './browser.mjs';
import { ensureBuilt, dist, removeDir, startServer, browserSkip } from './helpers.mjs';

ensureBuilt();
const HOME = mkdtempSync(join(tmpdir(), 'hive-chat-'));
process.env.CORONA_DATA_DIR = HOME;
for (const k of ['NEUROCLAW_HIVE_MIND', 'NEUROCLAW_SPLIT_CHAT', 'NEUROCLAW_AGENT_TOOLS', 'NEUROCLAW_PARALLEL_AI', 'NEUROCLAW_SPLIT_MAX_MS']) delete process.env[k];
after(() => removeDir(HOME));
const H = await import(dist('models && skills/core/hive-chat.js'));
const S = await import(dist('models && skills/core/split-chat.js'));
const T = await import(dist('interface/workbench/split-turn.js'));
const { currentAi } = await import(dist('models && skills/core/ai-lane.js'));

/** A model whose minds answer with `answers[name]`; `Hive` is the one that writes a reply from all of them. */
function minds(answers) {
  const calls = [];
  const model = async (turns, opts) => {
    const v = answers[currentAi()];
    calls.push({ ai: currentAi(), ask: turns[turns.length - 1].content, opts });
    if (v instanceof Error) throw v;
    return v ?? '';
  };
  return { model, calls };
}
const base = { prompt: 'ask the hive mind what is 17 times 23', system: 'You are NeuroClaw.', history: [] };

test('asking for the hive mind is noticed however it is said; talking about one, and the older hive commands, are not', () => {
  for (const [text, question, count] of [
    ['ask the hive mind which laptop to buy', 'which laptop to buy'],
    ['Hive mind: is this fair?', 'is this fair?'],
    ['/hive what is 17 x 23', 'what is 17 x 23'],
    ['/hivemind what is 17 x 23', 'what is 17 x 23'],
    ['Can you ask a hive mind of five to name my cat', 'name my cat', 5],
    ['use the hivemind to plan my week', 'plan my week'],
    ['ask the hive: tea or coffee?', 'tea or coffee?'],
    ['What does the hive mind think about tea?', 'What does the hive mind think about tea?'],
    ['answer this with the hive mind', 'answer this with the hive mind'],
    ['ask a hive mind of 2 to pick', 'pick', 3],
  ]) assert.deepEqual(H.askedForHive(text), { question, ...(count ? { count } : {}) }, text);
  for (const text of ['what is a hive mind?', 'how do I use the hive mind?', 'write a story about a hive mind', 'write a story about bees with a hive mind',
    'don\'t use the hive mind', 'hive team', 'hive ask coder: write a sort', 'hive summon team alpha: plan it', 'hive draft bees\n## One\n/hivemind writer\nbrief',
    '/hives', 'my bee hive has mites', 'hi']) assert.equal(H.askedForHive(text), null, text);
});

test('the person\'s words come before the boxes, a short message is left alone, and off is off', () => {
  assert.deepEqual(H.chatWish('ask the hive mind something', { split: true }), { kind: 'hive', inWords: true });
  assert.deepEqual(H.chatWish('send two agents to plan my trip', { hive: true }), { kind: 'asked', count: 2 });
  assert.deepEqual(H.chatWish('which of these is the better one?', { hive: true }), { kind: 'hive' });
  assert.equal(H.chatWish('hi there', { hive: true }), null);
  // What was picked on the page comes before the hive that goes to questions by itself; asking for it in words comes before a pick.
  assert.deepEqual(H.chatWish('which of these is the better one?', { hive: true, mode: 'boost' }), { kind: 'asked', mode: 'boost' });
  assert.deepEqual(H.chatWish('ask the hive mind which one is better', { mode: 'boost' }), { kind: 'hive', inWords: true });
  assert.deepEqual(H.chatWish('/swarm which of these is the better one?', { hive: true }), { kind: 'asked', mode: 'swarm' });
  assert.equal(H.chatWish('which of these is the better one?'), null);
  assert.equal(H.chatWish('ask the hive mind something', { hive: true }, { NEUROCLAW_HIVE_MIND: 'off' }), null);
});

test('only questions go to the hive by themselves', () => {
  for (const q of ['What is 17 times 23, plus 48?', 'how many legs do three spiders have', 'I have 3 apples and eat one. How many are left?',
    'if I have 3 apples and eat one how many are left', 'who wrote the book dracula', 'Is a tomato a fruit?', 'Can you tell me what the capital of Peru is?',
    'what is the best way to write a poem', 'Hey, what’s the tallest mountain in Africa?', 'do you know how many bones a shark has?', 'A bat and a ball cost $1.10. The bat costs $1 more. What does the ball cost?',
    'why is the sky blue at noon', 'Should I learn Rust or Go first?']) assert.ok(H.isQuestion(q), q);
  for (const t of ['hi', 'hey how are you doing', "what's up with you today?", 'How is it going today?', 'what are you doing right now?', 'Who are you and what do you like?', 'thanks, that is great',
    'write a poem about bees', 'Can you write me a poem about bees?', 'Write a poem about bees. Can it rhyme?', 'could you open the settings page?', 'please make it shorter, ok?', 'can you help me clean my room?',
    'what a nice day it is', 'what I want is a poem', 'when I get home remind me to eat', 'I know how much it costs', 'tell me a story about a dragon', 'I had a long day at work', 'how many?', 'I want you to draw a cat',
    'what does this do?\n```js\nx()\n```']) assert.ok(!H.isQuestion(t), t);
});

test('a time limit too short for three minds leaves the question to one AI', () => {
  const chat = (ms, mode) => ({ kind: 'chat', ms, ok: true, ...(mode ? { mode } : {}) });
  const plain = [chat(10_000), chat(12_000), chat(14_000)];
  assert.equal(H.hiveFits(null, [], 0), true, 'no limit');
  assert.equal(H.hiveFits(60_000, [], 0), false, 'nothing known yet');
  assert.equal(H.hiveFits(60_000, plain, 0), true);
  assert.equal(H.hiveFits(40_000, plain, 0), false);
  assert.equal(H.hiveFits(60_000, [...plain, chat(90_000, 'hive'), chat(90_000, 'hive'), chat(90_000, 'hive')], 0), false, 'its own times count first');
});

test('the first mind is heard while it writes, without the label, and a stop ends the others', async () => {
  const { runStoppable } = await import(dist('models && skills/core/ai-lane.js'));
  const say = (pieces, stop) => {
    const seen = [], asked = [], ctl = new AbortController();
    const model = async (_t, o) => { asked.push(currentAi()); for (const p of pieces) o.onText?.(p); if (stop) ctl.abort(); return pieces.join(''); };
    return runStoppable(ctl.signal, () => H.hiveChat({ kind: 'hive' }, { ...base, model, onText: t => seen.push(t) })).then(() => ({ text: seen.join(''), asked, seen }));
  };
  const a = await say(['It is ', '391', '.\n', 'AN', 'SWER', ': 3', '91']);
  assert.equal(a.text.trim(), 'It is 391.');
  assert.ok(a.seen.length >= 2, 'in pieces');
  assert.equal((await say(['It is easy.\n\nANSWER: ', 'Paris'])).text, 'It is easy.\n\nParis');
  assert.equal((await say(['ANSWER: Paris'])).text, 'Paris');
  assert.equal((await say(['A cat. An answer', ' came.'])).text, 'A cat. An answer came.');
  assert.deepEqual((await say(['It is 391.'], true)).asked, ['Reasoner'], 'nobody else starts');
});

test('the short answer is taken off the reply, and answers that say the same are counted as the same', () => {
  assert.deepEqual(H.readAnswer('17 x 23 is 391.\n\n**ANSWER:** 391'), { text: '17 x 23 is 391.', answer: '391' });
  assert.deepEqual(H.readAnswer('ANSWER: Paris'), { text: 'Paris', answer: 'Paris' });
  assert.deepEqual(H.readAnswer('9 sheep are left.'), { text: '9 sheep are left.', answer: '9 sheep are left.' });
  assert.equal(H.readAnswer('Roses are red,\nviolets are not,\nthe rest I forgot.').answer, null);
  for (const [a, b] of [['391', 'It is 391.'], ['Paris', 'Paris, France'], ['$0.05', '0.05 dollars'], ['1,000', '1000'], ['Yes', 'yes, it is'], ['9 sheep', '9']]) assert.ok(H.sameAnswer(a, b), `${a} / ${b}`);
  for (const [a, b] of [['fair', 'not fair'], ['2', '6'], ['Sally has 2 sisters', 'Sally has 6 sisters'], ['laptop A', 'laptop B'], ['5 minutes', '5 hours'], ['', ''], ['3.5', '35']]) assert.ok(!H.sameAnswer(a, b), `${a} / ${b}`);
  // What the real small Kimi wrote (Dec 23): the label left empty, no label at all, and an answer the text before it leads up to.
  assert.deepEqual(H.readAnswer('17 times 23, plus 48 is 451. ANSWER:'), { text: '17 times 23, plus 48 is 451.', answer: '17 times 23, plus 48 is 451.' });
  assert.equal(H.readAnswer('To solve the problem, first multiply 17 by 23.\n\n17 * 23 = 391\n\nThen add 48 to the result.\n\n391 + 48 = 439\n\nThe final answer is 439.').answer, 'The final answer is 439.');
  assert.equal(H.readAnswer('The trick here is the wording: "all but 9." So, the correct answer is:\n\nANSWER: 9 sheep are left.').text, 'The trick here is the wording: "all but 9." So, the correct answer is:\n\n9 sheep are left.');
  assert.equal(H.readAnswer('Let x be the cost of the ball. The bat costs one dollar more than that.\n\nSo x + (x + 1.00) =').answer, null, 'cut off');
  assert.equal(H.readAnswer('Let x be the cost of the ball, and x + 1 the cost of the bat, in dollars.\n\nSo, the cost').answer, null, 'cut off in the middle of its conclusion');
  assert.deepEqual(H.agreeing(['439', 'The final answer is 439.', '17 times 23, plus 48 is 451.']), [0, 1]);
  assert.deepEqual(H.agreeing(['5 minutes', null, '100 machines make 100 widgets in 5 minutes.']), [0, 2]);
  assert.ok(H.sameAnswer('No', 'No, it is not fair') && !H.sameAnswer('Yes', 'No'));
  assert.deepEqual(H.agreeing(['2', '6', 'It is 2']), [0, 2]);
  assert.deepEqual(H.agreeing(['2', '6', '1']), []);
  assert.deepEqual(H.agreeing(['2', null, null]), [], 'one that said is not a majority of three');
});

test('three minds answer alone, and what two of them reached is the reply, word for word, with no more calls', async () => {
  const { model, calls } = minds({ Reasoner: '381\nANSWER: 381', Skeptic: 'It is 391.\n17 x 23.\nANSWER: 391', Simplifier: '391' });
  const r = await H.hiveChat({ kind: 'hive' }, { ...base, model });
  assert.equal(r.text, 'It is 391.\n17 x 23.');
  assert.deepEqual([r.joined, r.hive.agreed, calls.length], ['vote', [2, 3], 3]);
  for (const c of calls) {
    assert.doesNotMatch(c.ask, /391|381/, 'nobody sees another\'s answer');
    assert.match(c.ask, /^what is 17 times 23\n/, 'the mind gets the question, not the asking for a hive');
  }
  assert.deepEqual(S.splitAgentsNow(), [], 'nobody is left at work');
});

test('no majority: one reply is written from all the answers, or the first stands when that fails', async () => {
  const answers = { Reasoner: 'A', Skeptic: 'B', Simplifier: 'C', Hive: 'written' };
  const { model, calls } = minds(answers);
  const r = await H.hiveChat({ kind: 'hive' }, { ...base, model });
  assert.deepEqual([r.text, r.joined, r.hive.agreed], ['written', 'ai', []]);
  assert.match(calls.at(-1).ask, /\[Answer 1\]\nA\n\n\[Answer 2\]\nB\n\n\[Answer 3\]\nC/);
  assert.equal((await H.hiveChat({ kind: 'hive' }, { ...base, model: minds({ ...answers, Hive: '' }).model })).text, 'A');
});

test('a mind that fails is left out; none answering gives null', async () => {
  const r = await H.hiveChat({ kind: 'hive' }, { ...base, model: minds({ Reasoner: new Error('busy'), Skeptic: 'B', Simplifier: 'B' }).model });
  assert.deepEqual(r.parts.map(p => p.status), ['failed', 'done', 'done']);
  assert.deepEqual([r.text, r.hive.agreed], ['B', [2, 3]]);
  assert.equal((await H.hiveChat({ kind: 'hive' }, { ...base, model: minds({ Simplifier: 'C' }).model })).text, 'C');
  assert.equal(await H.hiveChat({ kind: 'hive' }, { ...base, model: async () => { throw new Error('x'); } }), null);
});

test('the minds go together when there is room and share the time; the chat hook runs them', async () => {
  for (const [concurrency, most] of [[1, 1], [3, 3]]) {
    let now = 0, top = 0; const limits = [];
    const model = async (_t, o) => { limits.push(o.deadlineMs); now++; top = Math.max(top, now); await new Promise(r => setTimeout(r, 20)); now--; return currentAi(); };
    await H.hiveChat({ kind: 'hive' }, { ...base, model, concurrency, totalMs: 60_000 });
    assert.equal(top, most);
    assert.ok(limits[0] <= 60_000 / (concurrency === 1 ? 4 : 2), `first share ${limits[0]}`);
  }
  const { model } = minds({ Reasoner: 'x', Skeptic: 'x', Simplifier: 'x' });
  const r = await T.splitTurn({ wish: { kind: 'hive' }, prompt: base.prompt, system: 's', history: [], maxTokens: 50 }, { on: () => false, model: () => model, workbench: () => null });
  assert.equal(r.text, 'x');
});

test('the chat page: the Hive box is sent and kept, and the three dots show the minds and what they said', { skip: browserSkip() }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hive-page-'));
  const srv = await startServer({ dataDir: dir, env: { HOME: dir, NEUROCLAW_OPEN_MODEL: 'off' } });
  let browser;
  try {
    browser = await Browser.launch();
    const pg = await browser.newPage();
    await pg.emulate({ width: 1280, height: 900, mobile: false, scale: process.env.HIVE_SHOT ? 2 : 1 });
    await pg.goto(srv.url + '/');
    await pg.waitFor('window.ncChats && ncChats.current()');
    assert.equal(await pg.eval('document.getElementById("route-hive").checked'), true, 'on by default');
    // The reply is made here (no model in this test); everything on the page is the real page.
    const { model } = minds({ Reasoner: '17 x 23 = 17 x 20 + 17 x 3 = 391\nANSWER: 391', Skeptic: '<b>391</b>\nANSWER: 391', Simplifier: '381' });
    const { text, ...split } = await H.hiveChat({ kind: 'hive' }, { ...base, model });
    await pg.eval(`(() => { const real = window.fetch; window.fetch = (u, o) => { if (u === '/api/chat') { window.sentBody = JSON.parse(o.body); return Promise.resolve(new Response(JSON.stringify(${JSON.stringify({ response: text, details: { split } })}), { headers: { 'content-type': 'application/json' } })); } return real(u, o); };
      const i = document.getElementById('input'); i.value = 'what is 17 times 23'; document.getElementById('send-btn').click(); return true; })()`);
    await pg.waitFor('document.querySelector(".message.ai .dots-btn[title=\'How this answer was built\']")');
    assert.equal(await pg.eval('window.sentBody.hive'), true);
    // Switched off, it stays off, on the next visit too; a team mode leaves it nothing to do.
    await pg.eval('document.getElementById("route-hive").click(); true');
    assert.equal(await pg.eval('localStorage.getItem("nc-route-hive")'), '0');
    await pg.eval(`(() => { const s = document.getElementById('team-mode'); s.value = 'boost'; s.dispatchEvent(new Event('change')); return true; })()`);
    assert.equal(await pg.eval('document.getElementById("route-hive").disabled'), true);
    await pg.eval('[...document.querySelectorAll(".dots-btn")].filter(b => b.title === "How this answer was built").pop().click(); true');
    const shown = await pg.eval('document.querySelector(".split-agents").textContent');
    assert.match(shown, /Hive mind: 3 minds.*2 of 3 reached the same answer on their own.*Skeptic.*<b>391<\/b>.*Reasoner: 391.*Simplifier: 381/s);
    assert.equal(await pg.eval('document.querySelectorAll(".split-agents b").length'), 0, 'a mind\'s words are text, never markup');
    if (process.env.HIVE_SHOT) { await pg.eval('const c = document.getElementById("chat-container"); c.scrollTop = c.scrollHeight; true'); await new Promise(r => setTimeout(r, 800)); await pg.screenshot(process.env.HIVE_SHOT); }
  } finally { await browser?.close(); await srv.stop(); removeDir(dir); }
});
