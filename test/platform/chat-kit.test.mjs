/**
 * Text chat basics (interface/chat-kit.ts): the emoji picker on the chat page and in the Ctrl+Alt+Space popup,
 * reactions, replies, copy, edit and delete with undo, dates, read receipts, search and links. The data and the
 * page scripts are checked without a browser; the behaviour is checked in a real one when Chrome or Chromium is
 * installed (see browserSkip).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Browser } from './browser.mjs';
import { ensureBuilt, dist, startServer, browserSkip, tempDir, removeDir } from './helpers.mjs';

ensureBuilt();
const K = await import(dist('interface/chat-kit.js'));
const { pillPage } = await import(dist('interface/pill-page.js'));

test('the emoji list is ours, has no repeats, and every emoji has words to find it by', () => {
  const seen = new Set();
  let total = 0;
  for (const c of K.EMOJI_CATEGORIES) {
    assert.ok(c.id && c.icon && c.label, 'category has an id, a tab icon and a label');
    assert.ok(c.items.length >= 30, `${c.label} has a useful number of emoji`);
    for (const [emoji, words] of c.items) {
      assert.ok(!seen.has(emoji), `${emoji} appears twice`);
      seen.add(emoji);
      assert.ok(/^[a-z0-9 -]+$/.test(words), `${emoji} has plain search words: ${words}`);
      total++;
    }
  }
  assert.ok(total >= 300, `a full picker, not a handful (${total})`);
  for (const q of K.QUICK_REACTIONS) assert.ok(seen.has(q), `quick reaction ${q} is in the picker too`);
  assert.ok(seen.has('🙂') && seen.has('😀') && seen.has('😂'), 'the smileys are there');
});

test('the page script and style fit inside a page template: no closing page tag, no backtick, no blue', () => {
  for (const [name, text] of [['CHAT_KIT_CLIENT_JS', K.CHAT_KIT_CLIENT_JS], ['CHAT_KIT_CSS', K.CHAT_KIT_CSS]]) {
    assert.ok(!/<\/(head|body|html)>/i.test(text), `${name} contains a closing page tag`);
    assert.ok(!text.includes('`'), `${name} contains a backtick`);
    assert.ok(!/#4a7dff|indigo|cyan|\bblue\b/i.test(text), `${name} uses blue`);
  }
  // It parses as a script and makes ncChat.
  assert.equal(typeof new Function(`${K.CHAT_KIT_CLIENT_JS}\nreturn ncChat;`), 'function');
});

test('the popup page carries the emoji button script', () => {
  const html = pillPage();
  assert.ok(html.includes('var ncChat'), 'chat kit is in the popup');
  assert.ok(html.includes('ncChat.emojiButton(ask'), 'the button is wired to the ask box');
});

const skip = browserSkip();
let srv, browser, dataDir;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DESKTOP = { width: 1280, height: 800, mobile: false, scale: 1 };

before(async () => {
  if (skip) return;
  dataDir = tempDir('nc-chatkit-');
  // HOME too: the owner's chats live under ~/.neuroclaw, and a test must never write into the real one.
  srv = await startServer({ dataDir, env: { HOME: dataDir } });
  browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); if (dataDir) removeDir(dataDir); });

async function openChat(history) {
  const pg = await browser.newPage();
  await pg.emulate(DESKTOP);
  await pg.goto(srv.url + '/');
  await pg.waitFor('window.ncChats && ncChats.current()');
  await new Promise((r) => setTimeout(r, 300));
  await pg.eval(`localStorage.clear(); localStorage.setItem('nc_hist', ${JSON.stringify(JSON.stringify(history))}); true`);
  await pg.goto(srv.url + '/');
  await pg.waitFor('document.querySelector(".nc-emoji-btn")');
  // The chat list takes the old saved chat into the server once and opens it.
  await pg.waitFor('window.ncChats && ncChats.current()');
  if (history.length) await pg.waitFor(`document.querySelector('.message[data-id="${history[0].id}"]')`);
  return pg;
}

/** What the server keeps for the chat on screen (after the list's short save delay), as the page's own entries. */
function stored(pg, pick) {
  return pg.eval(`(async () => {
    await new Promise((r) => setTimeout(r, 700));
    const j = await (await fetch('/api/chats/' + encodeURIComponent(ncChats.current().id))).json();
    const list = j.chat.messages.map((m) => Object.assign({}, m.meta, { role: m.role, content: m.content }));
    return ${pick};
  })()`);
}

const DAY = 24 * 3600 * 1000;
const HISTORY = [
  { role: 'user', content: 'hello there, see https://example.org/page.', time: '9:00:00 AM', at: Date.now() - DAY, id: 'm1', status: 'read' },
  { role: 'assistant', content: 'Hi! How can I help?', time: '9:00:01 AM', at: Date.now() - DAY + 1000, id: 'm2' },
  { role: 'user', content: 'tell me about whales', time: '9:01:00 AM', at: Date.now(), id: 'm3', status: 'read' },
  { role: 'assistant', content: 'Whales are big.', time: '9:01:02 AM', at: Date.now() + 1000, id: 'm4' },
];

test('emoji: the button opens the picker, a click puts the emoji at the caret, search finds by name, Escape closes', { skip, timeout: 60_000 }, async () => {
  const pg = await openChat([]);
  try {
    await pg.eval(`(() => { const i = document.getElementById('input'); i.value = 'hi '; i.setSelectionRange(3, 3); true; })()`);
    await pg.click('.nc-emoji-btn');
    await pg.waitFor('!document.querySelector(".nc-emoji-panel").hidden');
    assert.ok(await pg.eval('document.querySelectorAll(".nc-emoji-cells button").length') >= 300);
    await pg.eval(`[...document.querySelectorAll('.nc-emoji-cells button')].find((b) => b.textContent === '😂').click(); true`);
    assert.equal(await pg.eval('document.getElementById("input").value'), 'hi 😂');
    assert.equal(await pg.eval('document.querySelector(".nc-emoji-panel").hidden'), false, 'stays open for another');
    await pg.eval(`(() => { const s = document.querySelector('.nc-emoji-search'); s.value = 'heart'; s.dispatchEvent(new Event('input')); true; })()`);
    const found = await pg.eval(`[...document.querySelectorAll('.nc-emoji-cells button')].map((b) => b.textContent)`);
    assert.ok(found.includes('❤️') && found.includes('😍') && !found.includes('🐶'), 'search narrows to hearts');
    await pg.eval(`document.querySelector('.nc-emoji-search').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`);
    assert.equal(await pg.eval('document.querySelector(".nc-emoji-panel").hidden'), true);
    assert.equal(await pg.eval(`JSON.parse(localStorage.getItem('nc_emoji_recent'))[0]`), '😂', 'remembered as recently used');
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('messages: dates between days, links, react, reply with a quote, edit your own, delete with undo, search', { skip, timeout: 60_000 }, async () => {
  const pg = await openChat(HISTORY);
  try {
    assert.deepEqual(await pg.eval(`[...document.querySelectorAll('.nc-day')].map((d) => d.textContent)`), ['Yesterday', 'Today']);
    assert.equal(await pg.eval(`document.querySelector('.message[data-id="m1"] a.nc-link').getAttribute('href')`), 'https://example.org/page', 'the full stop is not part of the link');
    assert.ok((await pg.eval(`document.querySelector('.message[data-id="m1"] .nc-receipt').textContent`)).includes('Read'));

    // React, then take it back.
    await pg.eval(`document.querySelector('.message[data-id="m4"] .nc-tools .nc-quick').click(); true`);
    assert.equal(await pg.eval(`document.querySelector('.message[data-id="m4"] .nc-reaction').textContent`), '👍');
    assert.deepEqual(await stored(pg, 'list[3].reactions'), ['👍'], 'kept with the chat');
    await pg.eval(`document.querySelector('.message[data-id="m4"] .nc-reaction').click(); true`);
    assert.equal(await pg.eval(`document.querySelectorAll('.message[data-id="m4"] .nc-reaction').length`), 0);

    // Reply puts a quote above the box.
    await pg.eval(`[...document.querySelectorAll('.message[data-id="m4"] .nc-tools button')].find((b) => b.textContent === 'Reply').click(); true`);
    assert.equal(await pg.eval('document.getElementById("nc-replying").hidden'), false);
    assert.ok((await pg.eval('document.getElementById("nc-replying").textContent')).includes('Whales are big.'));

    // Edit your own message.
    await pg.eval(`[...document.querySelectorAll('.message[data-id="m3"] .nc-tools button')].find((b) => b.textContent === 'Edit').click(); true`);
    await pg.eval(`(() => { const a = document.querySelector('.message[data-id="m3"] .edit-area'); a.value = 'tell me about dolphins'; [...document.querySelectorAll('.message[data-id="m3"] .edit-actions button')][0].click(); true; })()`);
    assert.equal(await pg.eval(`document.querySelector('.message[data-id="m3"] .nc-body').textContent`), 'tell me about dolphins');
    assert.equal(await stored(pg, 'list[2].content'), 'tell me about dolphins');
    assert.ok(await pg.eval(`!!document.querySelector('.message[data-id="m3"] .edited-tag')`));

    // Search hides what does not match and marks what does.
    await pg.click('#search-btn');
    await pg.eval(`(() => { const s = document.getElementById('nc-search-input'); s.value = 'dolphin'; s.dispatchEvent(new Event('input')); true; })()`);
    assert.equal(await pg.eval(`document.querySelectorAll('.message:not(.nc-search-miss)').length`), 1);
    assert.equal(await pg.eval(`document.querySelector('mark.nc-hit').textContent`), 'dolphin');
    await pg.click('#nc-search-close');
    assert.equal(await pg.eval(`document.querySelectorAll('.nc-search-miss, mark.nc-hit').length`), 0);

    // Delete, then undo.
    await pg.eval(`[...document.querySelectorAll('.message[data-id="m2"] .nc-tools button')].find((b) => b.textContent === 'Delete').click(); true`);
    assert.equal(await pg.eval(`document.querySelectorAll('.message[data-id="m2"]').length`), 0);
    assert.equal(await stored(pg, 'list.length'), 3);
    await pg.eval(`document.querySelector('#nc-toast button').click(); true`);
    assert.equal(await pg.eval(`document.querySelectorAll('.message[data-id="m2"]').length`), 1);
    assert.equal(await stored(pg, 'list[1].id'), 'm2', 'back in its place');
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('the box: Shift+Enter is a new line, the draft survives a reload', { skip, timeout: 60_000 }, async () => {
  const pg = await openChat([]);
  try {
    await pg.click('#input');
    await pg.type('#input', 'line one');
    await pg.eval(`document.getElementById('input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true })); true`);
    assert.equal(await pg.eval('document.querySelectorAll(".message.user").length'), 0, 'Shift+Enter does not send');
    await pg.goto(srv.url + '/');
    await pg.waitFor('document.querySelector(".nc-emoji-btn")');
    assert.equal(await pg.eval('document.getElementById("input").value'), 'line one');
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('popup: the emoji button fits the little window, a pick lands in the box, Escape closes only the picker', { skip, timeout: 60_000 }, async () => {
  const pg = await browser.newPage();
  try {
    await pg.emulate({ width: 340, height: 210, mobile: false, scale: 1 });
    await pg.goto(srv.url + '/pill');
    await pg.waitFor('document.querySelector("#more")');
    await pg.type('#ask', ' '); await pg.click('#more');
    await pg.eval(`[...document.querySelectorAll('#list button')].find((b) => /^Emoji/.test(b.textContent)).click(); true`);
    await pg.waitFor('!document.querySelector(".nc-emoji-panel").hidden');
    const box = await pg.eval(`(() => { const r = document.querySelector('.nc-emoji-panel').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })()`);
    assert.ok(box[0] >= 0 && box[1] >= 0 && box[2] <= 340 && box[3] <= 210, `the picker stays inside the window: ${box}`);
    await pg.eval(`[...document.querySelectorAll('.nc-emoji-cells button')].find((b) => b.textContent === '🙂').click(); true`);
    assert.equal(await pg.eval('document.getElementById("ask").value.trim()'), '🙂');
    await pg.eval(`document.querySelector('.nc-emoji-search').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`);
    await sleep(400);
    assert.equal(await pg.eval('document.querySelector(".nc-emoji-panel").hidden'), true);
    assert.equal(await pg.eval('document.getElementById("stage").classList.contains("bye")'), false, 'the popup is still open');
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});
