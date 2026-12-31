/**
 * "@", "+" and "/" in the message box (interface/chat-context.ts): / lists the commands the chat reads; @ lists files, wiki pages, earlier chats and messages, and
 * what is picked is read when the message is answered; + lists the tools, and the ones picked run on that message. The
 * page is driven in a real browser against the real server.
 */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Browser } from './browser.mjs';
import { api, browserSkip, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

ensureBuilt();
const skip = browserSkip();
const SHOTS = process.env.NC_SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let srv, browser, dataDir, work;
const chat = (id, messages) => api(srv.url, `/api/chats/${id}`, { method: 'PUT', body: { messages } });
const items = async (q, current = '') => (await api(srv.url, `/api/chat/context?q=${encodeURIComponent(q)}&chat=${current}`)).json.items;

before(async () => {
  dataDir = tempDir('nc-ctx-'); work = tempDir('nc-ctx-work-');
  mkdirSync(path.join(work, 'garden'));
  writeFileSync(path.join(work, 'garden', 'tomatoes.md'), 'Water the tomatoes on Tuesday.\n');
  writeFileSync(path.join(work, 'garden', 'big.txt'), 'first line\n' + 'x'.repeat(200_000) + '\nlast line');
  writeFileSync(path.join(work, 'garden', 'picture.bin'), Buffer.from([1, 0, 2, 0]));
  writeFileSync(path.join(work, '.env'), 'PASSWORD=hunter2');
  writeFileSync(path.join(dataDir, 'outside.txt'), 'outside words');
  symlinkSync(path.join(dataDir, 'outside.txt'), path.join(work, 'link.txt'));
  srv = await startServer({ dataDir, env: { HOME: dataDir, NEUROCLAW_WORKSPACE: work, NEUROCLAW_OPEN_MODEL: 'off', NEUROCLAW_AGENT_ORGANIZE: '0', NEUROCLAW_STORE_NO_SYNC: '1' } });
  await chat('trip', [{ role: 'user', content: 'Plan a trip to Lisbon', timestamp: 1000 }, { role: 'assistant', content: 'Fly on the ninth of May', timestamp: 2000 }]);
  await api(srv.url, '/api/wiki', { method: 'POST', body: { name: 'Bees', title: 'Bees', content: '# Bees\n\nKeep bees in the shade.\n' } });
  if (!skip) browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); for (const d of [dataDir, work]) if (d) removeDir(d); });

test('@ finds files, wiki pages, chats and messages, and never key files', async () => {
  const file = (await items('tomato'))[0];
  assert.deepEqual([file.kind, file.id, file.label, file.hint], ['file', 'w:garden/tomatoes.md', 'tomatoes.md', 'garden/tomatoes.md']);
  assert.equal((await items('lisbon'))[0].id, 'trip');
  const message = (await items('ninth')).find((i) => i.kind === 'message');
  assert.equal(message.id, 'trip:2000');
  assert.deepEqual((await items('bees')).map((i) => [i.kind, i.id]), [['wiki', 'Bees']]);
  assert.deepEqual([...new Set((await items('')).map((i) => i.kind))].sort(), ['chat', 'file', 'wiki']);
  assert.ok(!(await items('', 'trip')).some((i) => i.id === 'trip'), 'the chat on screen is not offered to itself');
  assert.deepEqual(await items('link.txt'), [], 'a link out of the workspace is not offered');
  assert.deepEqual((await items('.env')).filter((i) => i.kind === 'file'), []);
});

test('a hidden chat is neither listed nor read', async () => {
  await chat('secret', [{ role: 'user', content: 'Zebra surprise party', timestamp: 5 }]);
  await api(srv.url, '/api/chats/secret', { method: 'POST', body: { action: 'hide' } });
  assert.deepEqual(await items('zebra'), []);
  const { buildContextNote } = await import(dist('interface/chat-context.js'));
  const { ChatHistoryStore } = await import(dist('models && skills/core/chat-history-store.js'));
  const store = new ChatHistoryStore(tempDir('nc-ctx-store-'));
  store.saveChat('h', [{ role: 'user', content: 'Zebra surprise party', timestamp: 5 }]);
  const places = { chats: store, workspace: work, data: dataDir };
  const refs = [{ kind: 'chat', id: 'h', label: 'h' }, { kind: 'message', id: 'h:5', label: 'h' }];
  assert.equal(buildContextNote(refs, places).match(/Zebra/g).length, 2);
  store.setHidden('h', true);
  assert.doesNotMatch(buildContextNote(refs, places), /Zebra/);
});

test('what was picked is read from its place, cut to size, and nothing outside the workspace is', async () => {
  const { buildContextNote, parseContextRefs, CONTEXT_ITEM_CHARS } = await import(dist('interface/chat-context.js'));
  const { ChatHistoryStore } = await import(dist('models && skills/core/chat-history-store.js'));
  const places = { chats: new ChatHistoryStore(tempDir('nc-ctx-store-')), workspace: work, data: dataDir };
  const note = (...ids) => buildContextNote(ids.map((id) => ({ kind: 'file', id, label: 'x' })), places);
  assert.match(note('w:garden/tomatoes.md'), /--- File: garden\/tomatoes\.md ---\nWater the tomatoes on Tuesday\./);
  const big = note('w:garden/big.txt');
  assert.match(big, /only the first part/);
  assert.ok(big.length < CONTEXT_ITEM_CHARS + 300 && !big.includes('last line'));
  assert.match(note('w:garden/picture.bin'), /not text/);
  for (const bad of ['w:../outside.txt', 'w:link.txt', `w:${path.join(dataDir, 'outside.txt')}`, 'u:../outside.txt', 'w:.env', 'nothing']) assert.doesNotMatch(note(bad), /outside words|hunter2/, bad);
  // A long chat keeps its newest part.
  places.chats.saveChat('long', [{ role: 'user', content: 'OLDEST ' + 'y'.repeat(CONTEXT_ITEM_CHARS), timestamp: 1 }, { role: 'assistant', content: 'NEWEST', timestamp: 2 }]);
  const long = buildContextNote([{ kind: 'chat', id: 'long', label: 'Long' }], places);
  assert.ok(long.includes('NEWEST') && !long.includes('OLDEST') && long.includes('only the newest part'));
  assert.equal(buildContextNote('junk', places), '');
  assert.equal(parseContextRefs([{ kind: 'secret', id: 'a' }, { kind: 'file' }, null]).length, 0);
});

test('+ lists the tools that answer a request, and the picked one runs', async () => {
  const tools = (await api(srv.url, '/api/chat/tools?q=')).json.items;
  assert.ok(tools.length > 5);
  assert.ok(tools.some((t) => t.id === 'plugin:file-system'), JSON.stringify(tools.map((t) => t.id)));
  const r = await api(srv.url, '/api/chat', { method: 'POST', body: { message: 'good morning', tools: [{ id: 'plugin:file-system' }], neurons: 10 } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.details.madeBy.writer, 'plugin');
  assert.deepEqual(r.json.details.toolCalls.map((c) => c.plugin), ['file-system']);
  const off = await api(srv.url, '/api/chat', { method: 'POST', body: { message: 'good morning', tools: [{ id: 'plugin:nope' }] } });
  assert.match(off.json.response, /not switched on/);
  const incognito = await api(srv.url, '/api/chat', { method: 'POST', body: { message: 'hi', incognito: true, tools: [{ id: 'plugin:file-system' }] } });
  assert.equal(incognito.status, 400);
});

test('a risky tool picked with + waits for a yes, and runs once it has one', async () => {
  const made = path.join(dataDir, 'made-by-tool');
  const ask = (message, context) => api(srv.url, '/api/chat', { method: 'POST', body: { message, context, tools: [{ id: 'plugin:terminal' }] } });
  const r = await ask(`run touch ${made}`);
  assert.match(r.json.response, /Waiting for your permission/);
  assert.equal(existsSync(made), false, 'nothing ran yet');
  const pending = (await api(srv.url, '/api/safety')).json.approvals.filter((a) => a.status === 'pending');
  assert.deepEqual(pending.map((a) => a.toolId), ['terminal']);
  const long = await ask(`run touch ${made}`, [{ kind: 'file', id: 'w:garden/big.txt', label: 'big.txt' }]);
  assert.match(long.json.response, /Not run\] .*600 characters/, 'an approval would run only the start of it');
  const yes = await api(srv.url, `/api/safety/approvals/${pending[0].id}/approve`, { method: 'POST', body: {} });
  assert.equal(yes.status, 200, yes.text);
  assert.equal(existsSync(made), true, yes.text);
});

const HOLD = `(() => { const real = window.fetch; window.ncAsked = [];
  window.fetch = (u, o) => { if (String(u) !== '/api/chat') return real(u, o); ncAsked.push(JSON.parse(o.body));
    return Promise.resolve(new Response(JSON.stringify({ response: 'ok' }), { headers: { 'Content-Type': 'application/json' } })); }; })(); true`;
const open = async (size) => {
  const pg = await browser.newPage();
  await pg.emulate({ ...size, scale: SHOTS ? 2 : 1 });
  await pg.goto(srv.url + '/');
  await pg.waitFor('window.ncChats && ncChats.current()');
  await sleep(300);
  await pg.eval('ncChats.newChat(false); true');
  await pg.eval(`(() => { const i = document.getElementById('input'); i.value = ''; i.dispatchEvent(new Event('input')); return true; })()`);
  await pg.eval(HOLD);
  const key = async (name, code) => { for (const type of ['keyDown', 'keyUp']) await pg.s.send('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: code, ...(name === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) }); await sleep(60); };
  const rows = () => pg.eval(`[...document.querySelectorAll('.nc-ctx-name')].map((e) => e.textContent)`);
  const chips = () => pg.eval(`[...document.querySelectorAll('.nc-ctx-chip')].map((e) => e.textContent)`);
  const value = () => pg.eval(`document.getElementById('input').value`);
  const listed = () => pg.waitFor(`!document.getElementById('nc-ctx').hidden`);
  return { pg, key, rows, chips, value, listed };
};
const shot = async (pg, name) => { if (SHOTS) { await sleep(500); await pg.screenshot(path.join(SHOTS, name)); } };

test('typing @ and + picks with the keyboard, and it all goes with that one message', { skip, timeout: 60_000 }, async () => {
  const { pg, key, rows, chips, value, listed } = await open({ width: 1280, height: 800 });
  try {
    await pg.type('#input', 'when do I water @toma');
    await listed();
    assert.equal((await rows())[0], 'tomatoes.md');
    await shot(pg, 'at.png');
    await key('Enter', 13);
    assert.deepEqual(await chips(), ['File: tomatoes.md']);
    assert.equal(await value(), 'when do I water ');
    assert.equal(await pg.eval('ncAsked.length'), 0, 'Enter picked, it did not send');

    await pg.type('#input', 'when do I water +file');
    await listed();
    await shot(pg, 'plus.png');
    await key('Enter', 13);
    assert.equal((await chips()).length, 2);
    await key('Enter', 13);
    await pg.waitFor('ncAsked.length === 1');
    const sent = await pg.eval('ncAsked[0]');
    assert.deepEqual(sent.context.map((c) => [c.kind, c.id]), [['file', 'w:garden/tomatoes.md']]);
    assert.equal(sent.tools.length, 1);
    assert.equal(sent.message.trim(), 'when do I water');
    assert.deepEqual(await chips(), []);
    assert.match(await pg.eval(`document.querySelector('.message.user .ncp-files').textContent`), /^With: tomatoes\.md · Tools: /);
    await shot(pg, 'sent.png');

    await pg.type('#input', 'thanks'); await key('Enter', 13);
    await pg.waitFor('ncAsked.length === 2');
    assert.equal(await pg.eval('ncAsked[1].context === undefined && ncAsked[1].tools === undefined'), true);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('ordinary text with @ or + is left alone, and Escape closes the list', { skip, timeout: 60_000 }, async () => {
  const { pg, key, rows, value, listed } = await open({ width: 1280, height: 800 });
  try {
    for (const [i, text] of ['mail me@home', 'I like C++', 'what is 2 + 2', 'agreed +1', 'what is 2 +', 'ask @nobodyknows'].entries()) {
      await pg.type('#input', text); await sleep(i % 2 ? 0 : 250); await key('Enter', 13);
      await pg.waitFor(`ncAsked.length === ${i + 1}`);
      assert.equal(await pg.eval(`ncAsked[${i}].message`), text);
      await pg.waitFor(`!document.getElementById('thinking-indicator')`);
    }
    await pg.type('#input', '@'); await listed();
    assert.ok((await rows()).length > 1);
    await key('Escape', 27);
    assert.equal(await pg.eval(`document.getElementById('nc-ctx').hidden`), true);
    assert.equal(await value(), '@');
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('typing / lists the commands, and picking one writes it without sending', { skip, timeout: 60_000 }, async () => {
  const { pg, key, rows, value, listed } = await open({ width: 1280, height: 800 });
  const hidden = () => pg.eval(`document.getElementById('nc-ctx').hidden`);
  try {
    await pg.waitFor('window.ncHive && ncHive.on()');
    await pg.type('#input', '/'); await listed();
    assert.deepEqual((await rows()).map((r) => r.split(' ')[0]), ['/stop', '/go', '/split', '/subagents', '/boost', '/workflows', '/swarm', '/teamwork', '/suggest', '/vote', '/submit']);
    await shot(pg, 'slash.png');
    await pg.type('#input', '/sw'); await listed();
    assert.deepEqual(await rows(), ['/swarm message']);
    await key('Enter', 13);
    assert.equal(await value(), '/swarm ');
    assert.equal(await hidden(), true);
    assert.equal(await pg.eval('ncAsked.length'), 0, 'Enter picked, it did not send');
    await pg.type('#input', '/swarm name three birds'); await key('Enter', 13);
    await pg.waitFor('ncAsked.length === 1');
    assert.equal(await pg.eval('ncAsked[0].message'), '/swarm name three birds');
    // Typed out, Enter runs it at once: here there is nothing to stop, and the box empties.
    await pg.type('#input', '/stop'); await key('Enter', 13);
    assert.equal(await value(), '');
    // Ordinary text with a slash opens nothing.
    for (const text of ['/home/zach', 'this and/or that', 'see /go', '/nosuch', '1/2']) { await pg.type('#input', text); await sleep(150); assert.equal(await hidden(), true, text); }
    // A tap picks too, and what stands behind the caret stays.
    await pg.type('#input', '/te two birds');
    await pg.eval(`(() => { const i = document.getElementById('input'); i.setSelectionRange(3, 3); i.click(); return true; })()`);
    await listed(); await pg.click('#nc-ctx-0');
    assert.equal(await value(), '/teamwork two birds');
    // With several people in the chat only /stop and /go do anything.
    await pg.click('#ncp-toggle');
    await pg.waitFor('ncPeople.on()');
    await pg.type('#input', '/'); await listed();
    assert.deepEqual((await rows()).map((r) => r.split(' ')[0]), ['/stop', '/go']);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('/ offers no command that is switched off', async () => {
  const { slashCommands } = await import(dist('interface/chat-context.js'));
  const names = (env) => slashCommands(env).map((c) => c.name);
  assert.ok(names({}).includes('split') && names({}).includes('swarm'));
  assert.deepEqual(names({ NEUROCLAW_SPLIT_CHAT: 'off', NEUROCLAW_TEAM_MODES: 'off' }), ['stop', 'go', 'suggest', 'vote', 'submit']);
});

test('on a phone Context and Tools behind + open the lists and a tap picks', { skip, timeout: 60_000 }, async () => {
  const { pg, chips, value, listed } = await open({ width: 390, height: 800, mobile: true });
  try {
    await pg.click('#plus-btn');
    await pg.click('#plus-at');
    await listed();
    const r = await pg.eval(`(() => { const b = document.getElementById('nc-ctx').getBoundingClientRect(); return [b.left >= 0, b.right <= innerWidth, b.top >= 0, document.querySelector('.nc-ctx-row').getBoundingClientRect().height >= 44, document.documentElement.scrollWidth <= innerWidth]; })()`);
    assert.deepEqual(r, [true, true, true, true, true]);
    await shot(pg, 'phone.png');
    await pg.click('#nc-ctx-0');
    assert.equal((await chips()).length, 1);
    assert.equal(await value(), '');
    await pg.click('#plus-btn');
    await pg.click('#plus-pick');
    await listed();
    await pg.click('#nc-ctx-0');
    assert.equal((await chips()).length, 2);
    await pg.click('#nc-ctx-tray button');
    assert.equal((await chips()).length, 1);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});
