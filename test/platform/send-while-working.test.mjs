/**
 * Sending while the AI works (interface/chat-page.ts, pill-page.ts): the box stays open, what is sent waits its turn,
 * one request is out at a time, and every answer is under the message it answers. The page is driven in a real browser;
 * the test holds each answer back until it says so.
 */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Browser } from './browser.mjs';
import { browserSkip, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

ensureBuilt();
const skip = browserSkip();
const SHOTS = process.env.NC_SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let srv, browser, dataDir;
before(async () => {
  if (skip) return;
  dataDir = tempDir('nc-while-');
  srv = await startServer({ dataDir, env: { HOME: dataDir, NEUROCLAW_OPEN_MODEL: 'off', NEUROCLAW_AGENT_ORGANIZE: '0' } });
  browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); if (dataDir) removeDir(dataDir); });

/** Holds every chat request until answer(text) or fail(); ncOut is how many are out at once, ncMost the most there were. */
const HOLD = `(() => {
  const real = window.fetch; window.ncAsked = []; window.ncOut = 0; window.ncMost = 0; let held = [];
  window.fetch = (u, o) => {
    if (!/^\\/api\\/chat(\\/go)?$/.test(String(u))) return real(u, o);
    ncAsked.push(JSON.parse(o.body)); ncOut++; ncMost = Math.max(ncMost, ncOut);
    return new Promise((ok, no) => held.push({ ok, no }));
  };
  window.answer = (text) => { ncOut--; held.shift().ok(new Response(JSON.stringify({ response: text }), { headers: { 'Content-Type': 'application/json' } })); };
  window.fail = () => { ncOut--; held.shift().no(new TypeError('offline')); };
})(); true`;
const open = async (size = { width: 1280, height: 800 }) => {
  const pg = await browser.newPage();
  await pg.emulate({ ...size, scale: SHOTS ? 2 : 1 });
  await pg.goto(srv.url + '/');
  await pg.waitFor('window.ncChats && ncChats.current()');
  await sleep(300);
  await pg.eval('ncChats.newChat(false); true');
  await pg.eval(HOLD);
  const send = async (text) => { await pg.type('#input', text); await pg.click('#send-btn'); await sleep(60); };
  /** The chat from top to bottom, with "..." where the AI is thinking. */
  const rows = () => pg.eval(`[...document.querySelectorAll('.message[data-id], #thinking-indicator, .message.error')].map((d) => d.id ? '...' : d.ncText())`);
  const receipts = () => pg.eval(`[...document.querySelectorAll('.nc-receipt')].map((d) => d.textContent)`);
  const asked = (n) => pg.waitFor(`ncAsked.length === ${n}`);
  return { pg, send, rows, receipts, asked };
};

test('messages sent while it works wait their turn, and each answer is under its message', { skip, timeout: 60_000 }, async () => {
  const { pg, send, rows, receipts, asked } = await open();
  try {
    await send('one');
    assert.equal(await pg.eval('document.getElementById("input").disabled || document.getElementById("send-btn").disabled'), false);
    await send('two');
    await send('three');
    assert.equal(await pg.eval('document.getElementById("input").value'), '');
    assert.deepEqual(await rows(), ['one', '...', 'two', 'three']);
    assert.deepEqual(await receipts(), ['✓ Sent', 'Waiting its turn', 'Waiting its turn']);
    if (SHOTS) { await sleep(500); await pg.screenshot(path.join(SHOTS, 'waiting.png')); }

    // Something half typed stays in the box, with the keyboard, when an answer arrives.
    await pg.type('#input', 'half a tho');
    await pg.eval('answer("first answer"); true');
    await asked(2);
    assert.deepEqual(await rows(), ['one', 'first answer', 'two', '...', 'three']);
    assert.equal(await pg.eval('document.getElementById("input").value'), 'half a tho');
    assert.equal(await pg.eval('document.activeElement.id'), 'input');
    // The second turn knows the first answer, and not the message still waiting.
    assert.equal(await pg.eval('ncAsked[1].message'), 'two');
    assert.deepEqual(await pg.eval('ncAsked[1].history.map((h) => h.role + ": " + h.content)'), ['user: one', 'assistant: first answer', 'user: two']);

    await pg.eval('answer("second answer"); true');
    await asked(3);
    await pg.eval('answer("third answer"); true');
    await pg.waitFor('!document.getElementById("thinking-indicator")');
    const done = ['one', 'first answer', 'two', 'second answer', 'three', 'third answer'];
    assert.deepEqual(await rows(), done);
    assert.deepEqual(await receipts(), ['✓✓ Read', '✓✓ Read', '✓✓ Read']);
    assert.equal(await pg.eval('ncMost'), 1, 'one request at a time');
    if (SHOTS) { await sleep(500); await pg.screenshot(path.join(SHOTS, 'answered.png')); }

    // Saved in that order.
    await sleep(700);
    await pg.goto(srv.url + '/');
    await pg.waitFor(`document.querySelectorAll('.message[data-id]').length === 6`);
    assert.deepEqual(await rows(), done);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('a waiting message can be edited and deleted, and a failed one does not stop the rest', { skip, timeout: 60_000 }, async () => {
  const { pg, send, rows, receipts, asked } = await open();
  const tool = (text, name) => pg.eval(`(() => { const d = [...document.querySelectorAll('.message.user')].find((m) => m.ncText() === ${JSON.stringify(text)}); [...d.querySelectorAll('.nc-tools button')].find((b) => b.textContent === '${name}').click(); return true; })()`);
  try {
    await send('one'); await send('two'); await send('three'); await send('four');
    await tool('three', 'Delete');
    assert.deepEqual(await rows(), ['one', '...', 'two', 'four'], 'still thinking in its place');

    // While it is being edited its turn does not start; saved, it goes with the new words.
    await tool('two', 'Edit');
    await pg.eval('fail(); true');
    await pg.waitFor('!document.getElementById("thinking-indicator")');
    await sleep(100);
    assert.equal(await pg.eval('ncAsked.length'), 1);
    assert.equal(await pg.eval('document.activeElement.className'), 'edit-area', 'the keyboard stays in the edit');
    await send('five'); // does not jump the line
    assert.equal(await pg.eval('ncAsked.length'), 1);
    await pg.eval(`(() => { const a = document.querySelector('.edit-area'); a.value = 'two, better'; a.nextSibling.firstChild.click(); return true; })()`);
    await asked(2);
    assert.equal(await pg.eval('ncAsked[1].message'), 'two, better');
    assert.deepEqual(await rows(), ['one', 'Error: Unable to reach server', 'two, better', '...', 'four', 'five']);
    assert.equal((await receipts())[0].replace('Retry', ''), 'Not delivered');

    // Retry joins the end of the line.
    await pg.eval(`document.querySelector('.nc-retry').click(); true`);
    await sleep(60);
    assert.deepEqual(await rows(), ['two, better', '...', 'four', 'five', 'one']);
    for (const [n, t] of [[3, 'a'], [4, 'b'], [5, 'c']]) { await pg.eval(`answer('${t}'); true`); await asked(n); }
    await pg.eval(`answer('d'); true`);
    await pg.waitFor('!document.getElementById("thinking-indicator")');
    assert.deepEqual(await rows(), ['two, better', 'a', 'four', 'b', 'five', 'c', 'one', 'd']);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('files go with the message they were attached to', { skip, timeout: 60_000 }, async () => {
  const { pg, send, asked } = await open();
  const attach = (name) => pg.eval(`ncUploads.addFiles([new File(['x'], '${name}')]); true`);
  try {
    await attach('a.txt'); await send('look at a');
    await asked(1);
    await attach('b.txt'); await send('look at b');
    await send('no file');
    assert.equal(await pg.eval('ncUploads.pending()'), 0);
    await pg.eval('answer("1"); true'); await asked(2);
    await pg.eval('answer("2"); true'); await asked(3);
    await pg.eval('answer("3"); true');
    assert.deepEqual(await pg.eval('ncAsked.map((a) => a.attachments ? a.attachments.files : null)'), [['a.txt'], ['b.txt'], null]);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('closing the page with messages waiting: they are kept, and sent only when you press Retry', { skip, timeout: 60_000 }, async () => {
  const { pg, send, receipts } = await open();
  try {
    await send('one'); await send('two');
    await sleep(700);
    await pg.goto(srv.url + '/');
    await pg.waitFor(`document.querySelectorAll('.message[data-id]').length === 2`);
    assert.deepEqual(await receipts(), ['✓ Sent', 'Not delivered']);
    assert.equal(await pg.eval(`!!document.querySelector('.nc-retry')`), true);
  } finally { await pg.close(); }
});

test('several people: you can write and change sides while an AI writes, and the next AI reads it', { skip, timeout: 60_000 }, async () => {
  const { pg, send, rows, asked } = await open();
  try {
    await pg.click('#ncp-toggle');
    await send('hello'); await send('/go'); await asked(1);
    await send('one more thing');
    await pg.eval(`document.querySelector('.ncp-side[data-person="neuroclaw"]').click(); true`);
    assert.equal(await pg.eval('ncPeople.side().id'), 'neuroclaw');
    await send('/go');
    assert.deepEqual(await rows(), ['hello', '...', 'one more thing']);
    await pg.eval('answer("reply 1"); true'); await asked(2);
    assert.deepEqual(await pg.eval('ncAsked[1].lines.map((l) => l.text)'), ['hello', 'reply 1', 'one more thing']);
    await pg.eval('answer("reply 2"); true');
    await pg.waitFor('!document.getElementById("thinking-indicator")');
    assert.deepEqual(await rows(), ['hello', 'reply 1', 'one more thing', 'reply 2']);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('the popup takes the next question while it thinks', { skip, timeout: 60_000 }, async () => {
  const pg = await browser.newPage();
  const enter = async (text) => { await pg.type('#ask', text); await pg.eval(`document.getElementById('ask').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); true`); };
  try {
    await pg.goto(srv.url + '/pill');
    await pg.waitFor('document.getElementById("ask")');
    await pg.eval(HOLD);
    await enter('one'); await enter('two'); await enter('three');
    assert.equal(await pg.eval('document.getElementById("waiting").textContent'), '2 waiting');
    assert.equal(await pg.eval('ncAsked.length'), 1);
    for (const n of [2, 3]) { await pg.eval('answer("ok"); true'); await pg.waitFor(`ncAsked.length === ${n}`); }
    assert.deepEqual(await pg.eval('ncAsked.map((a) => a.message)'), ['one', 'two', 'three']);
    assert.equal(await pg.eval('ncMost'), 1);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

/** A server that writes a word at a time and is heard at once: /api/chat stays open until /api/chat/hear or finish(). */
const LIVE = `(() => {
  const real = window.fetch; window.ncAsked = []; window.ncHears = 0; window.ncYes = true; let turn = null, streams = {};
  const json = (v) => new Response(JSON.stringify(v), { headers: { 'Content-Type': 'application/json' } });
  const RealES = window.EventSource;
  window.EventSource = function (u) { const m = /chat\\/live\\?turn=(.*)$/.exec(u); if (!m) return new RealES(u); streams[m[1]] = this; this.close = () => {}; };
  window.write = (text) => { const t = turn; t.text = text; streams[t.id].onmessage({ data: JSON.stringify({ text }) }); };
  window.finish = (text) => { const t = turn; turn = null; t.ok(json({ response: text })); };
  window.fetch = (u, o) => {
    if (u === '/api/chat/hear') {
      ncHears++; const t = turn;
      if (!ncYes || !t || JSON.parse(o.body).turn !== t.id) return Promise.resolve(json({ heard: false }));
      turn = null; t.ok(json({ response: t.text, stopped: true })); return Promise.resolve(json({ heard: true }));
    }
    if (u !== '/api/chat') return real(u, o);
    const b = JSON.parse(o.body); ncAsked.push(b);
    return new Promise((ok) => { turn = { id: b.turn, ok, text: '' }; });
  };
})(); true`;

test('the reply is shown live, and a message sent meanwhile is read at once', { skip, timeout: 60_000 }, async () => {
  const { pg, send, rows, receipts, asked } = await open();
  const live = () => pg.eval(`(document.querySelector('.nc-live') || {}).textContent`);
  try {
    await pg.eval(LIVE);
    await send('tell me about foxes'); await asked(1);
    assert.equal(await pg.eval(`document.querySelector('.nc-live').hidden`), true);
    await pg.eval('write("Foxes are <b>small"); true');
    assert.equal(await live(), 'Foxes are <b>small', 'as text, never as a page');
    if (SHOTS) { await sleep(900); await pg.screenshot(path.join(SHOTS, 'live.png')); }
    await send('I meant wolves'); await asked(2);
    assert.deepEqual(await rows(), ['tell me about foxes', 'Foxes are <b>small', 'I meant wolves', '...']);
    assert.deepEqual(await receipts(), ['✓✓ Read', '✓ Sent']);
    assert.equal(await pg.eval('ncAsked[0].goOn === undefined && ncAsked[1].goOn === true'), true);
    assert.deepEqual(await pg.eval('ncAsked[1].history.map((h) => h.content)'), ['tell me about foxes', 'Foxes are <b>small', 'I meant wolves']);

    // Nothing written yet: the next message is read together with this one.
    await send('grey ones'); await asked(3);
    assert.deepEqual(await rows(), ['tell me about foxes', 'Foxes are <b>small', 'I meant wolves', 'grey ones', '...']);

    // Doing something that is not cut off: read right after it.
    await pg.eval('ncYes = false; true');
    await send('and bears'); await sleep(100);
    assert.equal(await pg.eval('ncAsked.length'), 3);
    await pg.eval('finish("Grey wolves live in packs."); true'); await asked(4);
    assert.equal(await pg.eval('ncAsked[3].goOn'), undefined);
    await pg.eval('finish("Bears live alone."); true');
    await pg.waitFor('!document.getElementById("thinking-indicator")');
    assert.deepEqual(await rows(), ['tell me about foxes', 'Foxes are <b>small', 'I meant wolves', 'grey ones', 'Grey wolves live in packs.', 'and bears', 'Bears live alone.']);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});
