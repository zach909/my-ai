/**
 * The 3D look (interface/depth.ts) in a real browser: on by default, off gives back the flat page, messages stand on
 * their sides and lean away once scrolled up, the one being read is flat, and nothing moves with reduced motion.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Browser } from './browser.mjs';
import { startServer, api, browserSkip, tempDir, removeDir } from './helpers.mjs';

const skip = browserSkip();
let srv, browser, dataDir;
before(async () => { if (skip) return; dataDir = tempDir('nc-3d-'); srv = await startServer({ dataDir }); browser = await Browser.launch(); });
after(async () => { await browser?.close(); await srv?.stop(); if (dataDir) removeDir(dataDir); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FILL = `for (let i = 0; i < 14; i++) addMessage(i % 2 ? 'ai' : 'user', 'Message number ' + i + ' with a few words in it');`;
const back = (which) => `parseFloat(${which}.style.getPropertyValue('--nc-back')) || 0`;
async function openChat() {
  const pg = await browser.newPage();
  await pg.emulate({ width: 1280, height: 800, mobile: false, scale: 1 });
  await pg.goto(srv.url + '/');
  await pg.waitFor('document.readyState === "complete" && !!window.ncDepth');
  await pg.eval(FILL + `document.getElementById('chat-container').style.scrollBehavior = 'auto'; document.getElementById('chat-container').scrollTop = 500;`);
  await sleep(1000);
  return pg;
}

test('the chat is 3D by default: replies and your messages face each other, and scrolled-up ones lean away', { skip, timeout: 60_000 }, async () => {
  const pg = await openChat();
  try {
    const m = await pg.eval(`(() => {
      const all = [...document.querySelectorAll('.message')], chat = document.getElementById('chat-container').getBoundingClientRect();
      const seen = all.filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > chat.top + 10 && r.top < chat.bottom - 10; });
      const side = (c) => new DOMMatrix(getComputedStyle(all.filter((e) => e.classList.contains(c)).pop()).transform).m13;
      return { on: document.documentElement.classList.contains('nc-3d'), ai: side('ai'), user: side('user'), first: ${back('seen[0]')}, last: ${back('seen[seen.length - 1]')},
        wide: document.documentElement.scrollWidth - innerWidth };
    })()`);
    assert.equal(m.on, true);
    assert.ok(m.ai * m.user < 0, `the two sides turn opposite ways (${m.ai}, ${m.user})`);
    assert.ok(m.first > 5, `the top message leans away (${m.first})`);
    assert.equal(m.last, 0, 'the newest one does not');
    assert.ok(m.wide <= 0, 'nothing is pushed off the screen');
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('the emoji panel still opens beside its button on the tilted desk', { skip, timeout: 60_000 }, async () => {
  const pg = await openChat();
  try {
    await pg.eval(`document.querySelector('.nc-emoji-btn').click()`);
    await sleep(500);
    const r = await pg.eval(`(() => { const p = document.querySelector('.nc-emoji-panel').getBoundingClientRect(), b = document.querySelector('.nc-emoji-btn').getBoundingClientRect();
      return { gap: b.top - p.bottom, in: p.top >= 0 && p.left >= 0 && p.right <= innerWidth && p.bottom <= innerHeight }; })()`);
    assert.ok(r.in, 'on the screen');
    assert.ok(r.gap > -10 && r.gap < 60, `above its button (${r.gap}px)`);
  } finally { await pg.close(); }
});

test('reduced motion keeps the look and drops the movement; the switch turns all of it off', { skip, timeout: 60_000 }, async () => {
  const put = async (appearance) => { const r = await api(srv.url, '/api/app-settings', { method: 'POST', body: { appearance } }); assert.ok(r.ok, r.text); };
  await put({ reduceMotion: 'on' });
  let pg = await openChat();
  try {
    assert.equal(await pg.eval(`document.documentElement.className.includes('nc-3d-still')`), true);
    assert.equal(await pg.eval(`Math.max(...[...document.querySelectorAll('.message')].map((e) => ${back('e')}))`), 0, 'nothing leans with the scroll');
  } finally { await pg.close(); }
  await put({ reduceMotion: 'system', depth: false });
  pg = await openChat();
  try {
    await pg.waitFor(`!document.documentElement.classList.contains('nc-3d')`, 5000);
    assert.equal(await pg.eval(`[...document.querySelectorAll('.message, #header, #input-area')].every((e) => getComputedStyle(e).transform === 'none')`), true, 'flat again');
  } finally { await pg.close(); }
});
