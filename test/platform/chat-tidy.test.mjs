/**
 * Chats that name themselves and merge themselves (core/chat-tidy.ts, chat-history-store.ts, interface/chat-list.ts).
 * The model is a stand-in here; what the real one does is in docs/CHAT_NAMES_AND_MERGING.md.
 * NC_SHOTS=<folder> also saves screenshots there.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Browser } from './browser.mjs';
import { api, ensureBuilt, dist, startServer, browserSkip, tempDir, removeDir } from './helpers.mjs';

ensureBuilt();
const T = await import(dist('models && skills/core/chat-tidy.js'));
const { ChatHistoryStore, ChatLockError } = await import(dist('models && skills/core/chat-history-store.js'));
const { exportChats, importChats } = await import(dist('models && skills/core/chat-archive.js'));

const HOUR = 3_600_000;
const later = () => Date.now() + 2 * HOUR;
const say = (...words) => words.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content, timestamp: 1000 + i, meta: { id: 'm' + i } }));
const inStore = (fn) => async () => { const dir = tempDir('nc-tidy-'); try { await fn(new ChatHistoryStore(dir), dir); } finally { removeDir(dir); } };
const texts = (t) => t.messages.map((m) => m.content);
const asked = (answer) => { const calls = []; const ask = async (system, question) => { calls.push(question); return typeof answer === 'function' ? answer(question) : answer; }; ask.calls = calls; return ask; };

test('a name is read out of the reply, and anything that is not one is refused', () => {
  for (const [reply, name] of [
    ['Sourdough proofing times', 'Sourdough proofing times'],
    ['"Sourdough Proofing Times."', 'Sourdough Proofing Times'],
    ['**Title: Weekend in the Alps**\nBecause you asked...', 'Weekend in the Alps'],
    ['The name of this chat is: Fixing the printer', 'Fixing the printer'],
    ["Sam's birthday", "Sam's birthday"],
    ['I/O port errors', 'I/O port errors'],
    ['sea-poem', 'Sea poem'], ['python_memory_csv', 'Python memory csv'], ['YouTube', 'YouTube'], ['Self-raising flour swap', 'Self-raising flour swap'],
  ]) assert.equal(T.readName(reply), name);
  for (const bad of [null, '', '...', "I'm sorry, I cannot do that", 'Sure, here is a name for you', 'New chat', 'You should let the dough rest for four to six hours at room temperature', 'x'.repeat(80)]) assert.equal(T.readName(bad), null, String(bad));
});

test('the AI names a quiet chat once, and again only after it has grown a lot', inStore(async (store) => {
  store.saveChat('c-1', say('how long should bread proof', 'Four to six hours.'));
  const ask = asked('Bread proofing time');
  assert.equal(await T.nameChats(store, ask), 0, 'not while the chat is still going');
  assert.equal(await T.nameChats(store, ask, { now: later }), 1);
  assert.equal(store.listChats()[0].title, 'Bread proofing time');
  store.saveChat('c-1', say('how long should bread proof', 'Four to six hours.', 'thanks', 'Any time.'));
  assert.equal(store.loadThread('c-1').title, 'Bread proofing time', 'the window saving the chat keeps the name');
  await T.nameChats(store, ask, { now: later });
  assert.equal(ask.calls.length, 1);
  store.saveChat('c-1', say('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'));
  await T.nameChats(store, ask, { now: later });
  assert.equal(ask.calls.length, 2);
}));

test('a typed name is never replaced; no model, a bad reply and an unanswered chat change nothing', inStore(async (store) => {
  store.saveChat('c-typed', say('one', 'two'));
  store.renameChat('c-typed', '  My   own name ');
  store.saveChat('c-open', say('still waiting for an answer'));
  store.saveChat('c-bad', say('tell me something', 'Something.'));
  assert.equal(await T.nameChats(store, async () => null, { now: later }), 0);
  assert.equal(store.loadThread('c-bad').nameAskedAt, undefined, 'without a model it is asked again later');
  const ask = asked("I'm sorry, I can't");
  await T.nameChats(store, ask, { now: later });
  await T.nameChats(store, ask, { now: later });
  assert.equal(ask.calls.length, 1, 'only the bad one was asked about, once');
  assert.equal(store.loadThread('c-bad').title, 'tell me something');
  assert.equal(store.loadThread('c-typed').title, 'My own name');
  // Named by its owner while the model was writing.
  store.saveChat('c-race', say('race', 'yes'));
  await T.nameChats(store, async () => { store.renameChat('c-race', 'Mine'); return 'The AI name'; }, { now: later });
  assert.equal(store.loadThread('c-race').title, 'Mine');
}));

test('the model is never shown a locked, hidden or several-people chat, to name or to merge', inStore(async (store, dir) => {
  const words = say('zebra stripes on the garden fence paint', 'Use white paint.');
  for (const id of ['c-lock', 'c-hide', 'c-people', 'c-lock2']) store.saveChat(id, words);
  store.saveChat('c-people', words, null, { on: true, side: 'me', people: [{ id: 'me', name: 'You', ai: 'none' }, { id: 'sam', name: 'Sam', ai: 'none' }] });
  store.lockChat('c-lock', 'tulip-42'); store.lockChat('c-lock2', 'tulip-42'); store.setHidden('c-hide', true);
  const ask = asked('same');
  await T.nameChats(store, ask, { now: later });
  assert.equal(await T.mergeAlikeChats(store, ask, { now: later }), null);
  assert.equal(ask.calls.length, 0);
  for (const id of ['c-lock', 'c-hide', 'c-people']) assert.throws(() => store.mergeChats([id, 'c-lock2']));
  // A locked chat can be named by its owner; the name is encrypted, and survives the window saving the chat.
  assert.throws(() => store.renameChat('c-lock', 'Fence secret', 'wrong-code'), ChatLockError);
  store.renameChat('c-lock', 'Fence secret', 'tulip-42');
  store.saveChat('c-lock', words, 'tulip-42');
  assert.equal(store.openChat('c-lock', 'tulip-42').title, 'Fence secret');
  assert.ok(!readdirSync(dir).some((f) => f.includes('c-lock') && /Fence|zebra/.test(readFileSync(path.join(dir, f), 'utf8'))));
}));

test('chats about the same thing become one, and come apart again exactly as they were', inStore(async (store) => {
  store.saveChat('c-a', say('my sourdough bread is too dense', 'Proof it longer.'));
  store.saveChat('c-b', say('sourdough bread still dense after longer proofing', 'Check the starter.'));
  store.saveChat('c-trip', say('plan a weekend trip to the mountains', 'Two days.'));
  const [a, b] = [store.loadThread('c-a'), store.loadThread('c-b')];
  assert.equal(await T.mergeAlikeChats(store, asked('same')), null, 'not while they are recent');
  const id = await T.mergeAlikeChats(store, asked('Same.'), { now: later });
  assert.ok(id);
  assert.deepEqual(store.listChats().map((c) => c.id).sort(), ['c-trip', id].sort());
  assert.deepEqual(texts(store.loadThread(id)), [...texts(a), ...texts(b)], 'oldest first, nothing lost');
  assert.deepEqual(store.listChats().find((c) => c.id === id).merged.map((m) => m.id), ['c-a', 'c-b']);
  // Written after the merge: stays, in a chat of its own.
  store.saveChat(id, [...store.loadThread(id).messages, { role: 'user', content: 'it worked', timestamp: Date.now() }]);
  assert.deepEqual(store.unmergeChat(id).sort(), ['c-a', 'c-b', id].sort());
  const { keepApart, ...back } = store.loadThread('c-a');
  assert.equal(keepApart, true);
  assert.deepEqual(back, a);
  assert.deepEqual(texts(store.loadThread(id)), ['it worked']);
  const ask = asked('same');
  assert.equal(await T.mergeAlikeChats(store, ask, { now: later }), null);
  assert.equal(ask.calls.length, 0, 'taken apart by a person: never merged by itself again');
  // By hand still works, and with nothing written since, taking it apart leaves only the originals.
  const again = store.mergeChats(['c-a', 'c-b']).id;
  assert.deepEqual(store.unmergeChat(again).sort(), ['c-a', 'c-b']);
  assert.equal(store.loadThread(again), null);
}));

test('a no is remembered; pinned chats and chats somebody named are left alone', inStore(async (store) => {
  store.saveChat('c-a', say('python script reads a csv file slowly', 'Use a buffer.'));
  store.saveChat('c-b', say('python script reads a csv file with wrong dates', 'Set the format.'));
  const no = asked('different, not the same');
  assert.equal(await T.mergeAlikeChats(store, no, { now: later }), null);
  assert.equal(await T.mergeAlikeChats(store, no, { now: later }), null);
  assert.equal(no.calls.length, 1);
  store.saveChat('c-c', say('python script reads a csv file and stops', 'Look at the log.'));
  store.setPinned('c-a', true); store.renameChat('c-b', 'Dates');
  assert.equal(await T.mergeAlikeChats(store, asked('same'), { now: later }), null);
}));

test('merging into a merged chat adds to it; locking seals the originals too; export and import keep them', inStore(async (store, dir) => {
  store.saveChat('c-a', say('one apple', 'A.')); store.saveChat('c-b', say('two pears', 'B.')); store.saveChat('c-c', say('three plums', 'C.'));
  const first = store.mergeChats(['c-a', 'c-b']).id;
  const all = store.mergeChats([first, 'c-c']).id;
  assert.deepEqual(store.loadThread(all).merged.map((t) => t.id), ['c-a', 'c-b', 'c-c'], 'one level, not a merge inside a merge');
  assert.deepEqual(store.listChats()[0].was, [first]);

  const other = tempDir('nc-tidy-');
  try {
    const s2 = new ChatHistoryStore(other);
    assert.equal(importChats(s2, exportChats(store)).added, 1);
    assert.deepEqual(s2.unmergeChat(all).sort(), ['c-a', 'c-b', 'c-c']);
  } finally { removeDir(other); }

  store.lockChat(all, 'tulip-42');
  assert.ok(!readdirSync(dir).some((f) => f.endsWith('.json') && /apple|pears|plums/.test(readFileSync(path.join(dir, f), 'utf8'))), 'no original is left readable');
  assert.deepEqual(store.listChats()[0].merged, []);
  assert.throws(() => store.unmergeChat(all), /Unlock/);
  store.saveChat(all, store.openChat(all, 'tulip-42').messages, 'tulip-42');
  store.unlockChat(all, 'tulip-42');
  assert.deepEqual(store.unmergeChat(all).sort(), ['c-a', 'c-b', 'c-c']);
  store.mergeChats(['c-a', 'c-b']);
  assert.equal(store.deleteAllThreads(), 2);
  assert.equal(store.listAllThreads().length, 0, 'deleting a merged chat deletes what is in it');
}));

const skip = browserSkip();
const SHOTS = process.env.NC_SHOTS || '';
let srv, browser, dataDir;
before(async () => {
  if (skip) return;
  dataDir = tempDir('nc-tidy-');
  srv = await startServer({ dataDir, env: { HOME: dataDir, NEUROCLAW_OPEN_MODEL: 'off', NEUROCLAW_AGENT_ORGANIZE: '0' } });
  browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); if (dataDir) removeDir(dataDir); });

const rowFor = (title) => `[...document.querySelectorAll('.ncc-row')].find((r) => (r.querySelector('.ncc-title')?.textContent ?? '').includes(${JSON.stringify(title)}))`;
const menu = async (pg, title, label) => {
  await pg.eval(`${rowFor(title)}.querySelector('.ncc-more').click(); true`);
  await pg.eval(`[...document.querySelectorAll('.ncc-menu button')].find((b) => b.textContent.startsWith(${JSON.stringify(label)})).click(); true`);
};
const typeName = (pg, name, key) => pg.eval(`(() => { const b = document.querySelector('.ncc-rename'); b.value = ${JSON.stringify(name)}; b.dispatchEvent(new Event('input')); ncChats.refresh(); b.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', bubbles: true })); return true; })()`);

test('in the chat list: rename, merge by hand, read it, take it apart', { skip, timeout: 120_000 }, async () => {
  assert.deepEqual((await api(srv.url, '/api/chats-auto')).json, { name: false, merge: false, changes: 0 }, 'both are off until switched on');
  for (const [id, words] of [['c-tent1', say('which tent for two people in the rain', 'One with a big porch.')], ['c-tent2', say('how do I dry a wet tent', 'Hang it up.')], ['c-cake', say('lemon cake for six', 'Bake it at 180.')]]) {
    assert.equal((await api(srv.url, '/api/chats/' + id, { method: 'PUT', body: { messages: words } })).status, 200);
  }
  assert.equal((await api(srv.url, '/api/chats/c-cake', { method: 'POST', body: { action: 'rename', name: '  ' } })).status, 409);
  const pg = await browser.newPage();
  try {
    await pg.emulate({ width: 1280, height: 800, mobile: false, scale: SHOTS ? 2 : 1 });
    await pg.goto(srv.url + '/');
    await pg.waitFor(`window.ncChats && ncChats.current() && ${rowFor('lemon cake')}`);

    await menu(pg, 'lemon cake', 'Rename');
    await typeName(pg, 'not this', 'Escape');
    await pg.waitFor(`!document.querySelector('.ncc-rename') && ${rowFor('lemon cake')}`);
    await menu(pg, 'lemon cake', 'Rename');
    await typeName(pg, "Sam's party cake", 'Enter');
    await pg.waitFor(rowFor("Sam's party cake"));

    await pg.eval(`${rowFor('which tent')}.querySelector('.ncc-open').click(); true`);
    await pg.waitFor(`ncChats.current().id === 'c-tent1'`);
    await menu(pg, 'which tent', 'Merge with');
    await pg.waitFor(`document.querySelector('.ncc-pick')`);
    if (SHOTS) await pg.screenshot(path.join(SHOTS, 'pick-a-chat.png'));
    await pg.eval(`${rowFor('dry a wet tent')}.querySelector('.ncc-open').click(); true`);
    await pg.waitFor(`document.querySelectorAll('.message').length >= 4 && /Merged from 2 chats/.test(document.getElementById('ncc-banner').textContent)`);
    assert.equal(await pg.eval(`!!${rowFor('dry a wet tent')}`), false, 'one chat in the list now');
    if (SHOTS) await pg.screenshot(path.join(SHOTS, 'merged-chat.png'));

    await pg.eval(`document.querySelector('#ncc-banner button').click(); true`);
    await pg.waitFor(`${rowFor('which tent')} && ${rowFor('dry a wet tent')} && document.getElementById('ncc-banner').hidden`);
    assert.match(await pg.eval('ncChats.current().id'), /^c-tent/);
    assert.deepEqual(pg.errors, []);

    // An incognito chat can be renamed too, and nothing of it reaches the server.
    await pg.eval(`document.getElementById('ncc-incognito').click(); true`);
    await pg.waitFor('ncChats.incognito()');
    await menu(pg, 'New chat', 'Rename');
    await typeName(pg, 'purple elephant', 'Enter');
    await pg.waitFor(rowFor('purple elephant'));
    assert.ok(!JSON.stringify((await api(srv.url, '/api/chats')).json).includes('purple elephant'));
  } finally { await pg.close(); }
});

test('Settings has both switches, and they take effect at once', { skip, timeout: 60_000 }, async () => {
  const pg = await browser.newPage();
  try {
    await pg.goto(srv.url + '/settings');
    await pg.waitFor(`document.querySelector('#autoName') && document.querySelector('#autoMerge')`);
    await pg.click('#autoName');
    for (let i = 0; i < 40 && !(await api(srv.url, '/api/chats-auto')).json.name; i++) await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual((await api(srv.url, '/api/chats-auto')).json, { name: true, merge: false, changes: 0 });
    // Without a model nothing is made up: an incognito chat gets no name.
    assert.equal((await api(srv.url, '/api/chats-auto', { method: 'POST', body: { messages: say('hello', 'Hi.') } })).json.name, null);
  } finally { await pg.close(); }
});
