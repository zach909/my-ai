/**
 * One chat (interface/chat-list.ts): one kind of chat with groups the AI makes, pins, hidden chats, locked chats and
 * incognito chats kept only in the page's memory. Checked in a real browser when Chrome or Chromium is installed.
 * NC_SHOTS=<folder> also saves screenshots there.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { Browser } from './browser.mjs';
import { ensureBuilt, dist, startServer, browserSkip, tempDir, removeDir } from './helpers.mjs';

ensureBuilt();
const L = await import(dist('interface/chat-list.js'));

test('the chat list script and style fit inside the page template: no closing tag, no backtick, no blue or orange', () => {
  for (const [name, text] of Object.entries({ CHAT_LIST_CLIENT_JS: L.CHAT_LIST_CLIENT_JS, CHAT_LIST_CSS: L.CHAT_LIST_CSS, CHAT_LIST_HTML: L.CHAT_LIST_HTML })) {
    assert.ok(!/<\/(head|body|html)>/i.test(text), `${name} contains a closing page tag`);
    assert.ok(!text.includes('`'), `${name} contains a backtick`);
    assert.ok(!/#4a7dff|indigo|cyan|\bblue\b|orange|coral/i.test(text), `${name} uses blue or orange`);
  }
  assert.equal(typeof new Function(`${L.CHAT_LIST_CLIENT_JS}\nreturn ncChats;`), 'function');
});

test('chat icons: unique, drawn on the 24 grid, one break each, and titles find a fitting one', async () => {
  const I = await import(dist('interface/chat-icons.js'));
  const all = [...I.CHAT_ICONS, ...I.FIXED_CHAT_ICONS];
  assert.equal(new Set(all.map((i) => i.id)).size, all.length, 'ids are unique');
  assert.equal(new Set(all.map((i) => JSON.stringify([i.body, i.lines]))).size, all.length, 'no drawing is used twice');
  for (const i of all) {
    assert.ok(i.body.length + (i.lines ?? []).length > 0, `${i.id} has a drawing`);
    assert.ok(i.dot.every((n) => n >= 2 && n <= 22), `${i.id} has its dot inside the grid`);
  }
  assert.equal(I.isChatIcon('teapot'), true);
  for (const bad of ['vault', 'mask', 'nope', '', null, 7]) assert.equal(I.isChatIcon(bad), false, `${bad} cannot be picked`);
  const icons = new Function('window', `${I.CHAT_ICONS_CLIENT_JS}\nreturn window.ncChatIcons;`)({});
  assert.equal(icons.forTitle('my sourdough bread is too dense'), 'loaf');
  assert.equal(icons.forTitle('Cooking for six'), 'pan');
  assert.equal(icons.forTitle('why is my python script slow'), 'chip', 'a topic beats a question word');
  assert.equal(icons.forTitle('zzz', 'Guitar chords'), 'guitar', 'the group name helps when the title does not');
  assert.equal(icons.forTitle('qwerty'), 'chat');
  // Two icons on one page never share a mask, or hiding one would unmask the other.
  const ids = [icons.svg('die', 20), icons.svg('die', 20)].map((s) => /mask id="([^"]+)"/.exec(s)[1]);
  assert.notEqual(ids[0], ids[1]);
});

const skip = browserSkip();
const SHOTS = process.env.NC_SHOTS || '';
let srv, browser, dataDir;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chatFiles = () => {
  const dir = path.join(dataDir, '.neuroclaw', 'chat-history');
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => readFileSync(path.join(dir, f), 'utf8')) : [];
};

before(async () => {
  if (skip) return;
  dataDir = tempDir('nc-chatlist-');
  // HOME too: the owner's chats live under ~/.neuroclaw, and a test must never write into the real one.
  srv = await startServer({ dataDir, env: { HOME: dataDir, NEUROCLAW_OPEN_MODEL: 'off', NEUROCLAW_AGENT_ORGANIZE: '0' } });
  browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); if (dataDir) removeDir(dataDir); });

const seed = (id, words) => `fetch('/api/chats/${id}', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: ${JSON.stringify(words)}.map((w, i) => ({ role: i % 2 ? 'assistant' : 'user', content: w, timestamp: Date.now() - (10 - i) * 60000, meta: { id: '${id}-' + i } })) }) }).then((r) => r.status)`;
const rowFor = (title) => `[...document.querySelectorAll('.ncc-row')].find((r) => r.querySelector('.ncc-title').textContent.includes(${JSON.stringify(title)}))`;
const groupOf = (title) => `(() => { const r = ${rowFor(title)}; return r ? r.closest('.ncc-group').querySelector('.ncc-ghead span').textContent : null; })()`;
async function menu(pg, title, label) {
  await pg.eval(`${rowFor(title)}.querySelector('.ncc-more').click(); true`);
  await pg.eval(`[...document.querySelectorAll('.ncc-menu button')].find((b) => b.textContent === ${JSON.stringify(label)}).click(); true`);
}
async function typeCode(pg, a, b) {
  await pg.waitFor('!document.getElementById("ncc-code").hidden');
  await pg.eval(`document.getElementById('ncc-code-1').value = ${JSON.stringify(a)}; document.getElementById('ncc-code-2').value = ${JSON.stringify(b ?? a)}; document.getElementById('ncc-code-ok').click(); true`);
}

test('one chat list: AI groups, pin, hide, lock with an encrypted file, incognito in memory only', { skip, timeout: 120_000 }, async () => {
  const pg = await browser.newPage();
  try {
    await pg.emulate({ width: 1280, height: 800, mobile: false, scale: 1 });
    await pg.goto(srv.url + '/');
    await pg.waitFor('window.ncChats && ncChats.current()');
    for (const [id, words] of [
      ['c-bread1', ['how long should sourdough bread proof', 'Four to six hours at room temperature.']],
      ['c-bread2', ['my sourdough bread is too dense', 'Give the dough more time to proof.']],
      ['c-trip', ['plan a weekend trip to the mountains', 'Here is a two day plan.']],
      ['c-gift', ['ideas for a surprise birthday gift for Sam', 'A day out, a book, or a plant.']],
      ['c-bank', ['my bank pin is 9137 zebra, remind me later', 'Noted.']],
    ]) assert.equal(await pg.eval(seed(id, words)), 200);
    await pg.eval('ncChats.refresh()');
    await pg.waitFor(`${rowFor('sourdough bread is too dense')}`);

    // The AI filed both bread chats into one group, named from what they are about.
    const breadGroup = await pg.eval(groupOf('sourdough bread is too dense'));
    assert.equal(await pg.eval(groupOf('how long should sourdough')), breadGroup, 'the two bread chats share a group');
    assert.ok(breadGroup && breadGroup !== 'Not grouped yet', `a real group: ${breadGroup}`);

    // Every chat has an icon that fits its title; picking another one is kept by the server.
    const iconOf = (title) => pg.eval(`${rowFor(title)}.querySelector('.ncc-icon svg').dataset.icon`);
    assert.equal(await iconOf('sourdough bread is too dense'), 'loaf');
    assert.equal(await iconOf('surprise birthday gift'), 'candle');
    await pg.eval(`${rowFor('plan a weekend trip')}.querySelector('.ncc-icon').click(); true`);
    await pg.waitFor('!document.getElementById("ncc-icons").hidden');
    if (SHOTS) { await sleep(300); await pg.screenshot(path.join(SHOTS, 'chat-icon-picker.png')); }
    await pg.eval(`document.getElementById('nci-find').value = 'camp'; document.getElementById('nci-find').dispatchEvent(new Event('input')); true`);
    await pg.eval(`document.querySelector('.nci-pick[data-icon="tent"]').click(); true`);
    await pg.waitFor(`document.getElementById('ncc-icons').hidden && ${rowFor('plan a weekend trip')}.querySelector('.ncc-icon svg').dataset.icon === 'tent'`);
    assert.ok(chatFiles().some((f) => f.includes('"icon":"tent"')), 'saved with the chat');
    assert.equal(await pg.eval(`fetch('/api/chats/c-trip', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'icon', icon: '<svg>' }) }).then((r) => r.status)`), 400);

    // Pin.
    await menu(pg, 'plan a weekend trip', 'Pin');
    await pg.waitFor(`${JSON.stringify('Pinned')} === ${groupOf('plan a weekend trip')}`);

    // Open a chat: its messages show.
    await pg.eval(`${rowFor('sourdough bread is too dense')}.querySelector('.ncc-open').click(); true`);
    await pg.waitFor(`document.querySelector('.message[data-id="c-bread2-1"]')`);
    if (SHOTS) await pg.screenshot(path.join(SHOTS, 'one-chat-list.png'));

    // Hide: gone from the list; Show hidden chats brings it back under Hidden.
    await menu(pg, 'surprise birthday gift', 'Hide');
    await pg.waitFor(`!${rowFor('surprise birthday gift')}`);
    await pg.click('#ncc-show-hidden');
    await pg.waitFor(`'Hidden' === ${groupOf('surprise birthday gift')}`);
    await pg.click('#ncc-show-hidden');
    await pg.waitFor(`!${rowFor('surprise birthday gift')}`);

    // Lock: choose a code; the file on disk no longer holds the words.
    await menu(pg, 'my bank pin', 'Lock');
    await typeCode(pg, 'tulip-42');
    await pg.waitFor(`'Locked' === ${groupOf('Locked chat')}`);
    assert.equal(await iconOf('Locked chat'), 'vault', 'a locked chat does not hint at its topic');
    assert.ok(!chatFiles().some((f) => f.includes('zebra') || f.includes('9137')), 'the locked chat is encrypted on disk');
    // Lock again forgets the code; opening the chat asks for it, refuses a wrong one, opens with the right one.
    await pg.click('#ncc-forget-code');
    await pg.eval(`${rowFor('Locked chat')}.querySelector('.ncc-open').click(); true`);
    await typeCode(pg, 'wrong-code');
    await sleep(500);
    assert.equal(await pg.eval(`!!document.querySelector('.message[data-id="c-bank-0"]')`), false, 'a wrong code opens nothing');
    await pg.eval(`${rowFor('Locked chat')}.querySelector('.ncc-open').click(); true`);
    await typeCode(pg, 'tulip-42');
    await pg.waitFor(`document.querySelector('.message[data-id="c-bank-0"]')`);
    assert.equal(await pg.eval('document.getElementById("ncc-banner").hidden'), false, 'says it is locked');
    // Hidden chats now need the code too (one is set); this page has it in memory.
    await pg.click('#ncc-show-hidden');
    await pg.waitFor(`'Hidden' === ${groupOf('surprise birthday gift')}`);
    if (SHOTS) await pg.screenshot(path.join(SHOTS, 'one-chat-locked-hidden.png'));
    await pg.click('#ncc-show-hidden');

    // Incognito: memory only. Nothing goes to the server or to storage, not even the draft.
    const before = chatFiles().length;
    await pg.eval(`document.getElementById('ncc-incognito').click(); true`);
    await pg.waitFor('document.body.classList.contains("ncc-incognito") && !document.getElementById("ncc-banner").hidden');
    await pg.eval(`document.getElementById('input').value = 'incognito secret: purple elephant'; document.getElementById('input').dispatchEvent(new Event('input')); true`);
    assert.equal(await pg.eval(`localStorage.getItem('nc_draft')`), null, 'no draft kept');
    await pg.click('#send-btn');
    await pg.waitFor(`[...document.querySelectorAll('.message')].some((m) => /Incognito chats are answered by the open model only/.test(m.textContent))`, 20_000);
    await sleep(800);
    assert.equal(chatFiles().length, before, 'no chat file was written');
    assert.ok(!chatFiles().some((f) => f.includes('purple elephant')));
    assert.equal(await pg.eval(`JSON.stringify({ ...localStorage }).includes('purple elephant')`), false, 'nothing in storage');
    assert.equal(await pg.eval(groupOf('incognito secret')), 'Incognito · memory only');
    if (SHOTS) await pg.screenshot(path.join(SHOTS, 'one-chat-incognito.png'));
    // A reload forgets it.
    await pg.goto(srv.url + '/');
    await pg.waitFor('window.ncChats && ncChats.current()');
    await sleep(500);
    assert.equal(await pg.eval(`!!${rowFor('incognito secret')}`), false, 'gone after a reload');
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('an incognito chat is deleted 24 hours after it was made, a saved chat is not, and nothing of it was written', { skip, timeout: 120_000 }, async () => {
  const pg = await browser.newPage();
  try {
    await pg.goto(srv.url + '/');
    await pg.waitFor('window.ncChats && ncChats.current()');
    assert.equal(await pg.eval(seed('c-kept', ['the saved chat about kites', 'Kites it is.'])), 200);
    await pg.eval(`ncChats.refresh(); window.realNow = Date.now; window.ahead = (ms) => { Date.now = () => realNow() + ms; }; window.asked = [];
      const f = window.fetch; window.fetch = (u, o) => { asked.push(String(u) + ' ' + ((o && o.body) || '')); return f(u, o); }; true`);
    const look = `document.dispatchEvent(new Event('visibilitychange')); true`;
    // One incognito chat left behind in the list, and a newer one on screen.
    await pg.eval(`ncChats.newChat(true); chatHistory.push({ role: 'user', content: 'zebra one', id: 'z1' }, { role: 'assistant', content: 'zebra answer', id: 'z2' }); renderAll(); save(); true`);
    // Correcting an answer there is not written to memory.
    await pg.eval(`[...document.querySelectorAll('.message')].find((m) => m.textContent.includes('zebra answer')).querySelector('.edit-btn, [aria-label^="Edit"]').click(); true`);
    await pg.eval(`document.querySelector('.edit-area').value = 'zebra corrected'; document.querySelector('.edit-actions button').click(); true`);
    assert.equal(await pg.eval('chatHistory[1].content'), 'zebra corrected');
    await pg.eval(`ahead(3600e3); ncChats.newChat(true); chatHistory.push({ role: 'user', content: 'zebra two', id: 'z3' }); renderAll(); save(); true`);

    await pg.eval(`ahead(24 * 3600e3 - 60e3); ${look}`);
    assert.equal(await pg.eval(`!!${rowFor('zebra one')} && !!${rowFor('zebra two')}`), true, 'both are there a minute before');
    // Nobody touches the page: its own check finds the first one, and the second, an hour younger, stays.
    await pg.eval(`ahead(24 * 3600e3 + 1000); true`);
    await pg.waitFor(`!${rowFor('zebra one')}`, 25_000);
    assert.equal(await pg.eval(`!!${rowFor('zebra two')}`), true);
    // The one on screen waits while words are being typed, then goes, with what was left in the box.
    await pg.eval(`ahead(25 * 3600e3 + 5000); document.getElementById('input').value = 'zebra draft'; document.getElementById('input').dispatchEvent(new Event('input')); ${look}`);
    assert.equal(await pg.eval(`!!${rowFor('zebra two')}`), true, 'not in the middle of typing');
    await pg.eval(`ahead(25 * 3600e3 + 90e3); ${look}`);
    assert.equal(await pg.eval(`!!${rowFor('zebra two')}`), false);
    assert.equal(await pg.eval(`document.getElementById('input').value + chatHistory.length`), '0');
    assert.equal(await pg.eval(`document.getElementById('chat-container').textContent.includes('zebra')`), false, 'off the screen');
    assert.equal(await pg.eval('ncChats.incognito()'), true, 'a new, empty incognito chat takes its place');

    await pg.waitFor(rowFor('kites'));
    assert.equal(await pg.eval(`asked.some((a) => a.includes('zebra'))`), false, 'nothing of it was sent to be kept');
    assert.ok(!chatFiles().some((f) => f.includes('zebra')));
    assert.equal(await pg.eval(`JSON.stringify({ ...localStorage }).includes('zebra')`), false);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});
