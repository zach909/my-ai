/**
 * The collaborate panel (interface/collab-panel.ts, docs/COLLAB_PANEL.md) in a real browser, on the real server. What
 * reaches the AI is answered by the test, so it checks what the page sends without a model. NC_SHOTS=<folder> also saves
 * screenshots there.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Browser } from './browser.mjs';
import { browserSkip, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

ensureBuilt();
const page = await import(dist('interface/collab-panel.js'));
const skip = browserSkip();
const SHOTS = process.env.NC_SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let srv, browser, dir;
before(async () => {
  if (skip) return;
  dir = tempDir('nc-collab-');
  srv = await startServer({ dataDir: dir, env: { HOME: dir, NEUROCLAW_OPEN_MODEL: 'off', NEUROCLAW_AGENT_ORGANIZE: '0' } });
  browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); if (dir) removeDir(dir); });

/** Counts what reaches the AI, and answers in its place. window.ncHold keeps an answer back until it is called. */
const SPY = `(() => {
  const real = window.fetch; window.ncAsked = [];
  window.fetch = async (u, o) => {
    const url = String(u);
    if (!/^\\/api\\/chat(\\/go|\\/ideas)?$/.test(url)) return real(u, o);
    const body = JSON.parse(o.body); ncAsked.push({ url, body });
    if (window.ncSlow) await new Promise((r) => { window.ncHold = r; });
    const name = url.endsWith('/go') ? body.people.people.find((p) => p.id === body.as).name : 'Neuroclaw';
    return new Response(JSON.stringify({ response: 'Reply from ' + name }), { headers: { 'Content-Type': 'application/json' } });
  };
})(); true`;

async function openChat(size = { width: 1280, height: 800 }) {
  const pg = await browser.newPage();
  await pg.emulate({ scale: SHOTS ? 2 : 1, ...size });
  await pg.goto(srv.url + '/');
  // Only once its chat is open: opening one writes it down as the last chat, and the next load would go back to it.
  await pg.waitFor('window.ncChats && ncChats.current()');
  await pg.eval('localStorage.clear(); true');
  await pg.goto(srv.url + '/');
  await pg.waitFor('window.ncChats && ncChats.current()');
  await pg.eval(SPY);
  assert.equal(await pg.eval('ncPeople.on()'), false, 'a new, ordinary chat');
  return pg;
}
const press = (pg, sel) => pg.eval(`document.querySelector(${JSON.stringify(sel)}).click(); true`);
const shot = async (pg, name) => { if (SHOTS) { await sleep(500); await pg.screenshot(path.join(SHOTS, name)); } };
const names = (pg) => pg.eval(`[...document.querySelectorAll('#nco-people b')].map((b) => b.textContent)`);
const addPerson = async (pg, name, kind) => {
  await press(pg, '#nco-add');
  await pg.type('#ncp-name', name);
  await press(pg, `input[name="ncp-kind"][value="${kind}"]`);
  await press(pg, '#ncp-save');
};

test('the script and style fit inside the page template and keep to the palette', () => {
  for (const t of [page.COLLAB_CLIENT_JS, page.COLLAB_CSS, page.COLLAB_HTML]) {
    assert.ok(!/[`\\]/.test(t) && !/<\/(head|body|html|script)>/i.test(t));
    assert.ok(!/#4a7dff|indigo|cyan|\bblue\b|orange|coral/i.test(t));
  }
});

test('people: added from the panel, written as, and let write, with the draft left alone', { skip, timeout: 90_000 }, async () => {
  const pg = await openChat();
  try {
    assert.equal(await pg.eval('ncCollab.isOpen()'), false, 'closed until asked for');
    await pg.click('#nc-collab-toggle');
    assert.equal(await pg.eval('document.activeElement.id'), 'nc-collab-close');
    const [chatEnds, starts] = await pg.eval(`['chat-container', 'nc-collab'].map((id, i) => document.getElementById(id).getBoundingClientRect()[i ? 'left' : 'right'])`);
    assert.ok(chatEnds <= starts + 1, `it sits beside the chat (${chatEnds}, ${starts})`);
    assert.deepEqual(await names(pg), ['You', 'Neuroclaw']);

    // Opened and cancelled, it is still an ordinary chat.
    await press(pg, '#nco-add');
    assert.ok(await pg.eval(`document.getElementById('ncp-form').offsetWidth > 0 && !!document.querySelector('#nc-collab #ncp-form')`));
    await press(pg, '#ncp-cancel');
    assert.equal(await pg.eval('ncPeople.on()'), false);

    await addPerson(pg, 'Sam', 'none');
    assert.equal(await pg.eval('ncPeople.on()'), true);
    assert.equal(await pg.eval('ncPeople.side().name'), 'Sam');
    await addPerson(pg, 'Robo', 'own');
    assert.deepEqual(await names(pg), ['You', 'Neuroclaw', 'Sam', 'Robo']);
    await addPerson(pg, 'sam', 'none');
    assert.equal(await pg.eval(`document.getElementById('ncp-err').textContent`), 'That name is taken.');
    await press(pg, '#ncp-cancel');

    await press(pg, '[data-k="asme"]');
    assert.equal(await pg.eval('ncPeople.side().id'), 'me');
    await pg.type('#input', 'Pizza or soup?'); await pg.click('#send-btn');
    await pg.waitFor(`document.querySelectorAll('.message[data-id]').length === 1`);
    assert.equal(await pg.eval('ncAsked.length'), 0);
    await pg.type('#input', 'half a thought');
    await press(pg, '[aria-label="Let Robo write"]');
    await pg.waitFor(`ncAsked.length === 1 && !document.getElementById('thinking-indicator')`);
    assert.equal(await pg.eval('ncAsked[0].body.people.people.find((p) => p.id === ncAsked[0].body.as).name'), 'Robo');
    await press(pg, '#nco-all');
    await pg.waitFor(`ncAsked.length === 3 && !document.getElementById('thinking-indicator')`);
    await shot(pg, 'people.png');

    // Stop ends the round, and nothing here empties the message box.
    await pg.eval('window.ncSlow = true');
    await press(pg, '#nco-all');
    await pg.waitFor('ncAsked.length === 4 && window.ncHold');
    await press(pg, '#nco-stop');
    await pg.eval('ncSlow = false; ncHold(); true');
    await pg.waitFor(`!document.getElementById('thinking-indicator')`);
    await sleep(200);
    assert.equal(await pg.eval('ncAsked.length'), 4, 'the second AI does not start');
    assert.equal(await pg.eval(`document.getElementById('input').value`), 'half a thought');

    // The row above the message box and the panel say the same.
    await pg.click('#ncp-toggle');
    assert.equal(await pg.eval(`document.getElementById('nco-several').checked`), false);
    await pg.click('#nc-collab-close');
    assert.ok(await pg.eval(`!!document.querySelector('#ncp-bar > #ncp-form')`), 'the form is back in its row');
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('team modes, Split and Hive: the panel and the + panel are one setting, and it goes with the message', { skip, timeout: 60_000 }, async () => {
  const pg = await openChat();
  try {
    await pg.click('#nc-collab-toggle');
    assert.equal(await pg.eval(`document.querySelectorAll('#nco-modes input').length`), 6);
    await press(pg, '#nco-split');
    assert.equal(await pg.eval(`document.getElementById('route-split').checked`), true);
    await press(pg, '#nco-mode-swarm');
    assert.equal(await pg.eval(`document.getElementById('team-mode').value`), 'swarm');
    assert.equal(await pg.eval(`document.getElementById('nco-split').disabled`), true, 'a mode decides who does what');
    await shot(pg, 'team.png');
    await pg.type('#input', 'should a beginner keep bees'); await pg.click('#send-btn');
    await pg.waitFor('ncAsked.some((a) => a.url === "/api/chat")');
    assert.match(JSON.stringify(await pg.eval('ncAsked.find((a) => a.url === "/api/chat").body')), /"mode":"swarm"/);
    await pg.waitFor(`!document.getElementById('thinking-indicator')`);
    await pg.eval(`document.getElementById('team-mode-off').click(); true`);
    assert.equal(await pg.eval(`document.getElementById('nco-mode-one').checked`), true);
    await pg.waitFor('!inFlight'); // the bubble goes a moment before the reply is finished
    await press(pg, '#nco-several');
    assert.equal(await pg.eval(`document.getElementById('nco-modes').disabled`), true);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('tools: found, picked for the next message, taken off again, and off with several people', { skip, timeout: 60_000 }, async () => {
  const pg = await openChat();
  try {
    await pg.click('#nc-collab-toggle');
    await pg.waitFor(`document.querySelectorAll('.nco-tool').length > 5`);
    assert.ok((await pg.eval(`[...document.querySelectorAll('#nco-acts button')].map((b) => b.textContent)`)).includes('File'));
    const all = await pg.eval(`document.querySelectorAll('.nco-tool').length`);
    const first = await pg.eval(`document.querySelector('.nco-tool b').textContent`);
    await pg.type('#nco-find', first);
    await pg.waitFor(`document.querySelectorAll('.nco-tool').length < ${all}`);
    // The keyboard stays on the tool that was pressed, though its row is made again.
    await pg.eval(`document.querySelector('.nco-tool').focus(); document.activeElement.click(); true`);
    assert.deepEqual(await pg.eval(`[ncContext.pending().tools, document.activeElement.getAttribute('aria-pressed')]`), [1, 'true']);
    await shot(pg, 'tools.png');
    await pg.eval('document.activeElement.click(); true');
    assert.equal(await pg.eval('ncContext.pending().tools'), 0);
    await press(pg, '.nco-tool');
    await pg.type('#input', 'try it'); await pg.click('#send-btn');
    await pg.waitFor('ncAsked.some((a) => a.url === "/api/chat")');
    assert.equal(await pg.eval('ncAsked.find((a) => a.url === "/api/chat").body.tools.length'), 1);
    assert.equal(await pg.eval(`document.querySelectorAll('.nco-tool[aria-pressed=true]').length`), 0, 'it went with that message');
    await pg.waitFor(`!document.getElementById('thinking-indicator')`);
    await pg.waitFor('!inFlight'); // the bubble goes a moment before the reply is finished
    await press(pg, '#nco-several');
    assert.equal(await pg.eval(`document.querySelectorAll('.nco-tool:enabled').length`), 0);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('it shares its place with the code panel, closes on Escape, and is remembered', { skip, timeout: 60_000 }, async () => {
  const pg = await openChat();
  const open = () => pg.eval('[ncCollab.isOpen(), ncCodePanel.isOpen()]');
  try {
    await pg.click('#nc-code-toggle');
    await pg.click('#nc-collab-toggle');
    assert.deepEqual(await open(), [true, false]);
    assert.equal(await pg.eval(`localStorage.getItem('nc_code_panel')`), 'open', 'giving way is not being closed by hand');
    await pg.goto(srv.url + '/');
    await pg.waitFor('window.ncCollab && ncCollab.isOpen()');
    assert.deepEqual(await open(), [true, false]);
    await pg.eval(`document.getElementById('nco-find').focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); true`);
    assert.deepEqual(await open(), [false, false]);
    assert.equal(await pg.eval('document.activeElement.id'), 'nc-collab-toggle');
    await pg.click('#nc-collab-toggle');
    await pg.click('#nc-code-toggle');
    assert.deepEqual(await open(), [false, true]);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('on a phone it covers the chat, fits, and makes room when a tool needs it', { skip, timeout: 60_000 }, async () => {
  const pg = await openChat({ width: 390, height: 800, mobile: true });
  try {
    await pg.click('#nc-collab-toggle');
    await pg.waitFor(`document.querySelectorAll('.nco-tool').length > 5`);
    await addPerson(pg, 'Alexandria Montgomery-Smythe', 'own');
    await sleep(500); // the chat has slid in
    const fit = await pg.eval(`(() => { const p = document.getElementById('nc-collab'), b = document.getElementById('nc-collab-body');
      return { page: innerWidth === 390 && document.documentElement.scrollWidth <= 390, panel: p.getBoundingClientRect().left >= 0 && p.getBoundingClientRect().right <= 390, inside: b.scrollWidth <= b.clientWidth,
        small: [...p.querySelectorAll('button, .nco-check, .nco-mode')].filter((e) => e.offsetParent && e.offsetHeight < 44).map((e) => e.textContent) }; })()`);
    assert.deepEqual(fit, { page: true, panel: true, inside: true, small: [] });
    await shot(pg, 'phone.png');
    await pg.eval(`[...document.querySelectorAll('#nco-acts button')].find((b) => b.textContent === 'Add context').click(); true`);
    assert.equal(await pg.eval('ncCollab.isOpen()'), false);
    assert.equal(await pg.eval('document.activeElement.id'), 'input');
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});
