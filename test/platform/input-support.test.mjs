/**
 * Keyboard, mouse and touchscreen all work in the app's chat, with real input events (Chrome's
 * Input.dispatchKeyEvent / dispatchMouseEvent / dispatchTouchEvent), not element.click(). These are the three
 * controls the app's AppStream metainfo declares in <supports> (scripts/release/packaging.mjs), so software
 * centres show them as supported; this test is what backs that claim. Needs Chrome or Chromium (see browserSkip).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Browser } from './browser.mjs';
import { startServer, browserSkip, tempDir, removeDir } from './helpers.mjs';
import { metainfo } from '../../scripts/release/packaging.mjs';

const skip = browserSkip();
let srv, browser, dataDir;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  if (skip) return;
  dataDir = tempDir('nc-input-');
  srv = await startServer({ dataDir, env: { NEUROCLAW_BLOCK_FILE: dataDir + '/blocked-people.json', CORONA_PRIVILEGE_BROKER_FILE: dataDir + '/broker.json', NEUROCLAW_SUDO_AUDIT_FILE: dataDir + '/sudo-audit.log' } });
  browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); if (dataDir) removeDir(dataDir); });

const KEYS = {
  Enter: { code: 'Enter', keyCode: 13, text: '\r' },
  Tab: { code: 'Tab', keyCode: 9 },
  Escape: { code: 'Escape', keyCode: 27 },
};
/** One real key press: keydown (with its text, so typing a character inserts it) and keyup. */
async function press(pg, key, modifiers = 0) {
  const k = KEYS[key] ?? { code: `Key${key.toUpperCase()}`, keyCode: key.toUpperCase().charCodeAt(0), text: key };
  const base = { key, code: k.code, windowsVirtualKeyCode: k.keyCode, modifiers };
  await pg.s.send('Input.dispatchKeyEvent', { type: k.text && !(modifiers & 8) ? 'keyDown' : 'rawKeyDown', ...base, ...(k.text ? { text: k.text, unmodifiedText: k.text } : {}) });
  await pg.s.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}
async function typeKeys(pg, text) { for (const ch of text) await press(pg, ch); }

async function centre(pg, selector) {
  // The chat scrolls smoothly, so the spot is read once the page has stopped moving: a person taps what they see, not
  // where it was when the scroll began. Matters as soon as a reply is tall enough for the chat to scroll.
  await pg.eval(`(async () => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return; e.scrollIntoView({block:'center'}); let last = NaN, still = 0; for (let i = 0; i < 120 && still < 5; i++) { await new Promise((r) => requestAnimationFrame(r)); const y = e.getBoundingClientRect().y; still = Math.abs(y - last) < 0.5 ? still + 1 : 0; last = y; } })()`);
  const box = await pg.eval(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; e.scrollIntoView({block:'center'}); const r = e.getBoundingClientRect(); return {x:r.x+r.width/2, y:r.y+r.height/2, w:r.width, h:r.height}; })()`);
  if (!box) throw new Error(`no element for ${selector}`);
  return box;
}
/** A real finger tap: touchStart and touchEnd at the element's centre. */
async function tap(pg, selector) {
  const { x, y, w, h } = await centre(pg, selector);
  const hit = await pg.eval(`(() => { const e = document.elementFromPoint(${x}, ${y}); const t = document.querySelector(${JSON.stringify(selector)}); return !!e && (e === t || t.contains(e)); })()`);
  if (!hit) throw new Error(`${selector} is covered or off-screen at (${Math.round(x)}, ${Math.round(y)})`);
  await pg.s.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, radiusX: 4, radiusY: 4, force: 1, id: 1 }] });
  await sleep(40);
  await pg.s.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  return { w, h };
}
async function hover(pg, selector) {
  const { x, y } = await centre(pg, selector);
  await pg.s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
}

const userCount = `document.querySelectorAll('#chat-container .message.user').length`;
const lastUserText = `(document.querySelector('#chat-container .message.user:last-of-type') || [...document.querySelectorAll('#chat-container .message.user')].pop())?.textContent || ''`;
const toolsVisible = (sel) => `getComputedStyle(document.querySelector(${JSON.stringify(sel)} + ' > .nc-tools')).visibility === 'visible'`;

async function openHome(size) {
  const pg = await browser.newPage();
  await pg.emulate(size);
  await pg.goto(srv.url + '/');
  // Each test starts from an empty chat: the page keeps its history between visits.
  await pg.eval(`localStorage.clear(); sessionStorage.clear(); true`);
  await pg.goto(srv.url + '/');
  await pg.waitFor('document.querySelector("#input") && document.querySelector("#send-btn")');
  await sleep(400);
  return pg;
}

test('the metainfo declares keyboard, mouse (pointing) and touch support', () => {
  const xml = metainfo({ version: '1.0.0', date: '2026-12-09' });
  const supports = xml.match(/<supports>([\s\S]*?)<\/supports>/);
  assert.ok(supports, 'a <supports> block');
  for (const control of ['keyboard', 'pointing', 'touch']) assert.match(supports[1], new RegExp(`<control>${control}</control>`), control);
  assert.doesNotMatch(xml, /<requires>[\s\S]*<control>/, 'no control is required on its own');
});

test('keyboard: the message box has focus, typed keys land in it, Enter sends, Shift+Enter does not, Tab moves on with a visible focus ring', { skip, timeout: 60_000 }, async () => {
  const pg = await openHome({ width: 1280, height: 800, mobile: false });
  try {
    await pg.eval(`document.querySelector('#input').focus()`);
    assert.equal(await pg.eval(`document.activeElement.id`), 'input');
    const before = await pg.eval(userCount);
    await typeKeys(pg, 'hi');
    await press(pg, 'Enter', 8); // Shift+Enter: a new line, not a send
    assert.equal(await pg.eval(userCount), before, 'Shift+Enter did not send');
    assert.match(await pg.eval(`document.querySelector('#input').value`), /^hi\n?$/);
    await pg.eval(`document.querySelector('#input').value = ''`);
    await typeKeys(pg, 'keys');
    assert.equal(await pg.eval(`document.querySelector('#input').value`), 'keys');
    await press(pg, 'Enter');
    await pg.waitFor(`${userCount} > ${before}`);
    assert.match(await pg.eval(lastUserText), /keys/);
    assert.equal(await pg.eval(`document.querySelector('#input').value`), '', 'the box is cleared after sending');

    // Tab leaves the box for another control, and that control shows a focus ring.
    await pg.eval(`document.querySelector('#input').focus()`);
    await press(pg, 'Tab');
    const focused = await pg.eval(`(() => { const e = document.activeElement; const cs = getComputedStyle(e); return { tag: e.tagName, id: e.id, outline: cs.outlineStyle, shadow: cs.boxShadow }; })()`);
    assert.notEqual(focused.id, 'input', 'Tab moved focus');
    assert.notEqual(focused.tag, 'BODY', 'Tab reached a control, not nowhere');
    assert.ok(focused.outline !== 'none' || focused.shadow !== 'none', `the focused ${focused.tag}#${focused.id} shows where focus is`);

    // A message's action bar is reachable from the keyboard too (focus inside the message opens it).
    await pg.eval(`document.querySelector('#chat-container .message.user').focus()`);
    assert.equal(await pg.eval(`document.activeElement.classList.contains('message')`), true, 'a message is a Tab stop');
    await pg.waitFor(toolsVisible('#chat-container .message.user'), 5000);
    await sleep(250);
    await press(pg, 'Tab');
    assert.equal(await pg.eval(`!!document.activeElement.closest('.nc-tools')`), true, 'the next Tab goes into the action bar');
    await press(pg, 'Enter');
    await pg.waitFor(`document.querySelector('#chat-container .message.user .nc-reactions').children.length > 0`);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('mouse: a click on Send sends, and hovering a message shows its actions', { skip, timeout: 60_000 }, async () => {
  const pg = await openHome({ width: 1280, height: 800, mobile: false });
  try {
    const before = await pg.eval(userCount);
    await pg.type('#input', 'clicked');
    await pg.click('#send-btn');
    await pg.waitFor(`${userCount} > ${before}`);
    assert.match(await pg.eval(lastUserText), /clicked/);
    // A message just sent still moves (about 45 px, and again when the answer comes), so the mouse follows it like a hand does.
    const shown = toolsVisible('#chat-container .message.user');
    for (const end = Date.now() + 5000; !(await pg.eval(shown)) && Date.now() < end;) { await hover(pg, '#chat-container .message.user .nc-body'); await sleep(100); }
    assert.equal(await pg.eval(shown), true, 'hovering a message shows its actions');
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('touchscreen: taps focus the box and send, a tap on a message opens its actions, and touch targets are big enough', { skip, timeout: 150_000 }, async () => {
  const pg = await openHome({ width: 390, height: 844, mobile: true, scale: 3 });
  try {
    assert.equal(await pg.eval(`'ontouchstart' in window || navigator.maxTouchPoints > 0`), true, 'the page sees a touchscreen');
    await tap(pg, '#input');
    assert.equal(await pg.eval(`document.activeElement.id`), 'input', 'a tap focuses the message box');
    await pg.s.send('Input.insertText', { text: 'tapped' });
    const before = await pg.eval(userCount);
    const send = await tap(pg, '#send-btn');
    await pg.waitFor(`${userCount} > ${before}`);
    assert.match(await pg.eval(lastUserText), /tapped/);
    assert.ok(send.w >= 24 && send.h >= 24, `Send is at least 24x24 CSS px for a finger (${send.w}x${send.h})`);
    // Let the reply land first, so the page is not moving under the finger.
    await pg.waitFor(`!document.getElementById('thinking-indicator')`, 100_000);
    await sleep(300);

    // No hover on a touchscreen: a tap on the message opens its bar, and the bar's buttons work by tap.
    await tap(pg, '#chat-container .message.user .nc-body');
    await pg.waitFor(toolsVisible('#chat-container .message.user'), 5000);
    await sleep(250); // the bar's springy entrance, so the finger lands where the button ends up
    await tap(pg, '#chat-container .message.user .nc-tools button.nc-quick');
    await pg.waitFor(`document.querySelector('#chat-container .message.user .nc-reactions').children.length > 0`);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('Settings > Safety: block someone with the keyboard, see them listed, unblock them by tap', { skip, timeout: 60_000 }, async () => {
  const pg = await browser.newPage();
  try {
    await pg.emulate({ width: 390, height: 844, mobile: true, scale: 3 });
    await pg.goto(srv.url + '/settings#safety');
    await pg.waitFor('document.querySelector("#block-name")', 15000);
    await tap(pg, '#block-name');
    await pg.s.send('Input.insertText', { text: 'Troll' });
    await press(pg, 'Enter');
    await pg.waitFor(`[...document.querySelectorAll('#blocked-list .label')].some((e) => e.textContent === 'Troll')`);
    const saved = await (await fetch(srv.url + '/api/safety/blocked')).json();
    assert.deepEqual(saved.blocked.map((p) => p.name), ['Troll']);
    await tap(pg, '#blocked-list button[aria-label="Unblock Troll"]');
    await pg.waitFor(`document.querySelector('#blocked-empty')`);
    assert.deepEqual((await (await fetch(srv.url + '/api/safety/blocked')).json()).blocked, []);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('Settings > Computer access: allow an administrator (sudo) command, refuse a shell trick, remove it again', { skip, timeout: 60_000 }, async () => {
  const pg = await browser.newPage();
  try {
    await pg.emulate({ width: 1280, height: 800, mobile: false });
    await pg.goto(srv.url + '/settings#access');
    await pg.waitFor('document.querySelector("#admin-command")', 15000);
    await pg.type('#admin-command', '/usr/bin/apt-get update; rm -rf /');
    await pg.click('#admin-add');
    await pg.waitFor(`document.querySelector('#status').textContent.includes('specially')`);
    await pg.type('#admin-command', '/usr/bin/apt-get update');
    await press(pg, 'Enter');
    await pg.waitFor(`[...document.querySelectorAll('#admin-list code')].some((e) => e.textContent === '/usr/bin/apt-get update')`);
    assert.deepEqual((await (await fetch(srv.url + '/api/linux-privilege-broker')).json()).allowedCommands, ['/usr/bin/apt-get update']);
    await pg.click('#admin-list button[aria-label="Remove /usr/bin/apt-get update"]');
    await pg.waitFor(`document.querySelector('#admin-empty')`);
    assert.deepEqual(pg.errors.filter((e) => !/400/.test(e)), []);
  } finally { await pg.close(); }
});
