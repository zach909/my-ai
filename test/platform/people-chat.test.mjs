/**
 * Several people in one chat (docs/PEOPLE_CHAT.md): who is in it, what the AI hears on /go, what is kept out of the
 * AI's reach, and the page in a real browser when there is one. In the browser part /api/chat/go is answered by the
 * test, so it checks what the page sends without a model; NC_SHOTS=<folder> also saves screenshots there.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Browser } from './browser.mjs';
import { api, browserSkip, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

ensureBuilt();
const P = await import(dist('models && skills/core/people-chat.js'));
const { ChatHistoryStore } = await import(dist('models && skills/core/chat-history-store.js'));
const { exportChats, importChats } = await import(dist('models && skills/core/chat-archive.js'));
const page = await import(dist('interface/people-chat.js'));

const PEOPLE = { on: true, side: 'p1', people: [
  { id: 'me', name: 'You', ai: 'none' }, { id: 'neuroclaw', name: 'Neuroclaw', ai: 'linked', link: 'me' },
  { id: 'p1', name: 'Sam', ai: 'none' }, { id: 'p2', name: 'Robo', ai: 'linked', link: 'p1' },
] };
const by = (id) => PEOPLE.people.find((p) => p.id === id);

test('people are rebuilt from checked parts', () => {
  assert.deepEqual(P.cleanPeople(PEOPLE), PEOPLE);
  for (const bad of [null, 'x', {}, { people: [] }, { people: [{ id: 'p1', name: 'Sam' }] }]) assert.equal(P.cleanPeople(bad), null);
  const c = P.cleanPeople({ on: 1, side: 'gone', people: [{ id: 'me', name: 'You', ai: 'own' }, { id: '../x', name: 'A' }, { id: 'a', name: ' ' }, { id: 'b', name: 'Bo', ai: 'linked', link: 'gone', evil: 1 }] });
  assert.deepEqual(c, { on: false, side: 'me', people: [{ id: 'me', name: 'You', ai: 'none' }, { id: 'b', name: 'Bo', ai: 'own' }] });
});

test('/go tells the AI the chat from its own side', () => {
  const lines = P.cleanLines([{ id: 'me', name: 'You', text: 'Pizza or soup?' }, { id: 'p2', name: 'Robo', text: 'Sam likes soup.' }, { id: 'p1', name: 'Sam', text: 'I do' }, { id: 'neuroclaw', name: 'Neuroclaw', text: 'Noted' }, { id: 'x', text: ' ' }, null]);
  const [sys, ...turns] = P.goTurns(PEOPLE, by('p2'), lines);
  assert.match(sys.content, /You are Robo, Sam's own AI/);
  assert.match(sys.content, /User \(a person\), Neuroclaw \(User's AI\), Sam \(a person\)/);
  assert.deepEqual(turns, [
    { role: 'user', content: 'User: Pizza or soup?' }, { role: 'assistant', content: 'Sam likes soup.' }, { role: 'user', content: 'Sam: I do\nNeuroclaw: Noted' },
  ]);
  const last = P.goTurns(PEOPLE, by('neuroclaw'), lines).at(-1);
  assert.equal(last.role, 'user', 'there is always something to answer, also right after its own message');
  assert.equal(P.goTurns(PEOPLE, by('p2'), []).length, 2);
  assert.equal(P.goReply('**Robo**: Soup it is.', by('p2')), 'Soup it is.');
  assert.equal(P.goReply('Robots: a list', by('p2')), 'Robots: a list');
});

test('the store keeps the people, and keeps the chat away from what the AI reads', () => {
  const dir = tempDir('nc-people-');
  const dir2 = tempDir('nc-people2-');
  try {
    const s = new ChatHistoryStore(dir);
    const msgs = [{ role: 'user', content: 'my name is Sam and I live on Mars', timestamp: 5, meta: { from: { id: 'p1', name: 'Sam', hand: true } } }];
    s.saveChat('c-1', msgs);
    assert.ok(s.listChats()[0].group, 'an ordinary chat is filed');
    s.saveChat('c-1', msgs, null, PEOPLE);
    s.saveChat('c-1', msgs); // left out: kept
    assert.deepEqual(s.openChat('c-1').people, PEOPLE);
    assert.equal(s.listChats()[0].people, 4);
    assert.equal(s.listChats()[0].group, null);
    assert.deepEqual([s.listThreads(), s.changedSince(0), s.search('Sam Mars'), s.listGroups()], [[], [], [], []]);
    // An export still has it, with who wrote what.
    const s2 = new ChatHistoryStore(dir2);
    assert.equal(importChats(s2, exportChats(s)).added, 1);
    assert.deepEqual(s2.openChat('c-1').people, PEOPLE);
    assert.deepEqual(s2.openChat('c-1').messages[0].meta.from, msgs[0].meta.from);
    // Locked: who is in it is sealed too.
    const locked = s.lockChat('c-1', 'tulip-42');
    assert.ok(!JSON.stringify(locked).includes('Sam'));
    assert.equal(s.listChats()[0].people, 0);
    s.saveChat('c-1', msgs, 'tulip-42');
    assert.deepEqual(s.openChat('c-1', 'tulip-42').people, PEOPLE);
    assert.deepEqual(s.unlockChat('c-1', 'tulip-42').people, PEOPLE);
    assert.equal(s.listThreads().length, 0);
    s.saveChat('c-1', msgs, null, null);
    assert.equal(s.listThreads().length, 1);
  } finally { removeDir(dir); removeDir(dir2); }
});

test('the page script and style fit inside the page template', () => {
  for (const t of [page.PEOPLE_CLIENT_JS, page.PEOPLE_CSS, page.PEOPLE_HTML]) {
    assert.ok(!t.includes('`') && !/<\/(head|body|html|script)>/i.test(t));
    assert.ok(!/#4a7dff|indigo|cyan|\bblue\b|orange|coral/i.test(t));
  }
});

const skip = browserSkip();
const SHOTS = process.env.NC_SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let srv, browser, dataDir;
before(async () => {
  dataDir = tempDir('nc-people-ui-');
  srv = await startServer({ dataDir, env: { HOME: dataDir, NEUROCLAW_OPEN_MODEL: 'off', NEUROCLAW_AGENT_ORGANIZE: '0' } });
  if (!skip) browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); if (dataDir) removeDir(dataDir); });

test('/api/chat/go: only an AI in the chat can write, and without the model it says so', async () => {
  const go = (body) => api(srv.url, '/api/chat/go', { method: 'POST', body });
  assert.equal((await go({ people: PEOPLE, as: 'p1', lines: [] })).status, 400);
  assert.equal((await go({ as: 'p2' })).status, 400);
  const r = await go({ people: PEOPLE, as: 'p2', lines: [{ id: 'me', name: 'You', text: 'hi' }] });
  assert.equal(r.status, 503);
  assert.match(r.json.error, /open model/);
});

/** Counts what reaches the AI, and answers /go in its place. */
const SPY = `(() => {
  const real = window.fetch; window.ncAsked = [];
  window.fetch = (u, o) => {
    const url = String(u);
    if (/^\\/api\\/chat(\\/go|\\/ideas)?$/.test(url)) {
      const body = JSON.parse(o.body); ncAsked.push({ url, body });
      const name = url.endsWith('/go') ? body.people.people.find((p) => p.id === body.as).name : 'Neuroclaw';
      return Promise.resolve(new Response(JSON.stringify({ response: 'Reply from ' + name }), { headers: { 'Content-Type': 'application/json' } }));
    }
    return real(u, o);
  };
})(); true`;

test('the chat page: add people, write from every side, and only /go asks the AI', { skip, timeout: 120_000 }, async () => {
  const pg = await browser.newPage();
  const send = async (text) => { await pg.type('#input', text); await pg.click('#send-btn'); await sleep(60); };
  const asked = () => pg.eval('ncAsked.length');
  const lastMsg = () => pg.eval(`(() => { const m = [...document.querySelectorAll('.message[data-id]')].pop(); return { by: m.querySelector('.ncp-by')?.textContent ?? null, mine: m.classList.contains('ncp-mine'), text: m.ncText() }; })()`);
  const side = () => pg.eval('ncPeople.side().name');
  const add = async (name, kind, link) => {
    await pg.click('#ncp-add');
    await pg.type('#ncp-name', name);
    await pg.eval(`document.querySelector('input[name="ncp-kind"][value="${kind}"]').click(); true`);
    if (link) await pg.eval(`(() => { const s = document.getElementById('ncp-link'); s.value = [...s.options].find((o) => o.textContent === ${JSON.stringify(link)}).value; })()`);
    await pg.click('#ncp-save');
  };
  try {
    await pg.emulate({ width: 1280, height: 800, scale: SHOTS ? 2 : 1 });
    await pg.goto(srv.url + '/');
    await pg.waitFor('window.ncChats && ncChats.current()');
    await sleep(300);
    await pg.eval(SPY);

    // An ordinary chat still answers what you send.
    await send('hello');
    await pg.waitFor('ncAsked.length === 1 && !document.getElementById("thinking-indicator")');
    assert.equal((await lastMsg()).by, null);

    await pg.click('#ncp-toggle');
    await send('Pizza or soup tonight?');
    assert.deepEqual(await lastMsg(), { by: 'You', mine: true, text: 'Pizza or soup tonight?' });
    await add('Sam', 'none');
    assert.equal(await side(), 'Sam');
    assert.equal((await lastMsg()).mine, false, 'seen from Sam, your message is somebody else\'s');
    await send('Soup, I have a cold.');
    await add('Robo', 'linked', 'Linked to Sam');
    await send('Sam should also drink tea.');
    assert.deepEqual(await lastMsg(), { by: 'Robo · Sam’s AI', mine: true, text: 'Sam should also drink tea.' });
    assert.equal(await asked(), 1, 'sending asked no AI');

    // You are the AI.
    await pg.eval(`document.querySelector('.ncp-side[data-person="neuroclaw"]').click(); true`);
    await send('I am the AI now, and I vote soup.');
    assert.deepEqual(await lastMsg(), { by: 'Neuroclaw · your AI', mine: true, text: 'I am the AI now, and I vote soup.' });
    assert.equal(await asked(), 1);
    if (SHOTS) { await sleep(500); await pg.screenshot(path.join(SHOTS, 'as-the-ai.png')); }

    // /go: the AI of the side you are on, with the whole chat; then by name, all of them, and a name nobody has.
    const goAs = () => pg.eval('ncAsked.filter((a) => a.url.endsWith("/go")).map((a) => a.body.people.people.find((p) => p.id === a.body.as).name)');
    await pg.eval(`document.querySelector('.ncp-side[data-person="me"]').click(); true`);
    await send('/go');
    await pg.waitFor('ncAsked.length === 2 && !document.getElementById("thinking-indicator")');
    assert.deepEqual(await lastMsg(), { by: 'Neuroclaw · your AI', mine: false, text: 'Reply from Neuroclaw' });
    assert.deepEqual(await pg.eval('ncAsked[1].body.lines.map((l) => l.name)'), ['You', 'Neuroclaw', 'You', 'Sam', 'Robo', 'Neuroclaw']);
    await pg.eval(`[...document.querySelectorAll('.ncp-side')].find((b) => b.textContent.includes('Sam')).click(); true`);
    await send('/go');
    await pg.waitFor('ncAsked.length === 3 && !document.getElementById("thinking-indicator")');
    await send('/go all');
    await pg.waitFor('ncAsked.length === 5 && !document.getElementById("thinking-indicator")');
    assert.deepEqual(await goAs(), ['Neuroclaw', 'Robo', 'Neuroclaw', 'Robo']);
    await send('/go nobody');
    await pg.waitFor(`document.getElementById('nc-toast').textContent.includes('Neuroclaw, Robo')`);
    assert.equal(await asked(), 5);
    await pg.type('#input', '');

    // Two fingers sideways on a touchpad, and Alt with an arrow, go one side along.
    const wheel = () => pg.s.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 700, y: 300, deltaX: -200, deltaY: 0 });
    await wheel();
    await pg.waitFor('ncPeople.side().id === "neuroclaw"');
    await pg.s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', modifiers: 1 });
    await pg.waitFor('ncPeople.side().name === "Sam"');

    // Everything is there after a reload.
    await sleep(700);
    const n = await pg.eval(`document.querySelectorAll('.message[data-id]').length`);
    await pg.goto(srv.url + '/');
    await pg.waitFor(`document.querySelectorAll('.message[data-id]').length === ${n}`);
    assert.equal(await side(), 'Sam');
    assert.equal(await pg.eval(`document.querySelectorAll('.ncp-side').length`), 4);
    assert.ok(await pg.eval(`[...document.querySelectorAll('.ncc-ghead span')].some((s) => s.textContent === 'Not grouped yet')`), 'it is in the one chat list, like any chat');

    // Removing Sam leaves Robo as an AI of its own; the messages keep the name.
    await pg.click('#ncp-edit');
    await pg.click('#ncp-remove');
    assert.equal(await side(), 'You');
    assert.equal(await pg.eval(`ncPeople.all().people.find((p) => p.name === 'Robo').ai`), 'own');
    assert.ok(await pg.eval(`[...document.querySelectorAll('.ncp-by')].some((b) => b.textContent === 'Sam')`));

    // Off again: an ordinary chat, where the AI still reads who said what.
    await pg.eval(SPY);
    await pg.click('#ncp-toggle');
    await send('who wants soup?');
    await pg.waitFor('ncAsked.length === 1 && !document.getElementById("thinking-indicator")');
    assert.ok(await pg.eval(`ncAsked[0].url === '/api/chat' && ncAsked[0].body.history.some((h) => h.content === 'Sam: Soup, I have a cold.')`));
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('on a phone: a swipe changes sides, and everything fits', { skip, timeout: 60_000 }, async () => {
  const pg = await browser.newPage();
  try {
    await pg.emulate({ width: 390, height: 844, mobile: true, scale: 2 });
    await pg.goto(srv.url + '/');
    await pg.waitFor('window.ncChats && ncChats.current()');
    await sleep(300);
    await pg.eval(`ncChats.newChat(false); document.getElementById('ncp-toggle').click(); true`);
    await pg.eval(`ncPeople.on()`);
    const swipe = async (from, to) => {
      const y = 330;
      await pg.s.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from, y }] });
      await pg.s.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: (from + to) / 2, y }] });
      await pg.s.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: to, y }] });
      await pg.s.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await swipe(300, 120);
    await pg.waitFor('ncPeople.side().id === "neuroclaw"');
    await swipe(120, 300);
    await pg.waitFor('ncPeople.side().id === "me"');
    await pg.click('#ncp-add');
    const m = await pg.eval(`({ sw: document.documentElement.scrollWidth, small: [...document.querySelectorAll('#ncp-bar button, #ncp-bar input[type=text], #ncp-toggle')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height < 43.5; }).map((e) => e.id) })`);
    assert.ok(m.sw <= 390, `the page is ${m.sw}px wide`);
    assert.deepEqual(m.small, []);
    if (SHOTS) { await sleep(400); await pg.screenshot(path.join(SHOTS, 'phone.png')); }
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});
