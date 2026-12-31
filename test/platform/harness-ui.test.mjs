/**
 * The chat page's half of the agent harness (interface/harness-ui.ts): the quiet dot and its log panel with the level
 * and the stop switch, a task waiting with Accept / Not now, behaviour profiles, Ideas chips, and the AI's texting
 * (its reactions, its quoted reply, extra messages). Needs Chrome or Chromium (see browserSkip).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Browser } from './browser.mjs';
import { startServer, browserSkip, tempDir, removeDir, api } from './helpers.mjs';

const skip = browserSkip();
let srv, browser, dataDir;

before(async () => {
  if (skip) return;
  dataDir = tempDir('nc-harness-ui-');
  // One task the agent made for itself that waits for the owner, and one it finished.
  mkdirSync(path.join(dataDir, 'workbench'), { recursive: true });
  const now = new Date().toISOString();
  writeFileSync(path.join(dataDir, 'workbench', 'agenda.json'), JSON.stringify([
    { id: 'aaaa1111', text: 'Email the plumber about Tuesday', from: 'agent', status: 'ask', created: now },
    { id: 'bbbb2222', text: 'Read up on solar panels', from: 'agent', status: 'done', created: now, result: 'Found three guides.' },
  ]));
  srv = await startServer({ dataDir, env: { NEUROCLAW_ATLAS_HOME: path.join(dataDir, 'atlas') } });
  browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); if (dataDir) removeDir(dataDir); });

test('the dot, the log panel, the level, the stop switch and a waiting task', { skip }, async () => {
  const pg = await browser.newPage();
  await pg.goto(srv.url + '/');
  await pg.eval('localStorage.clear()');
  await pg.goto(srv.url + '/');
  await pg.waitFor('!document.getElementById("nc-dot").hidden');
  // The waiting task shows with Accept / Not now.
  await pg.waitFor('document.querySelectorAll("#nc-asks .ask").length === 1');
  assert.match(await pg.eval('document.getElementById("nc-asks").textContent'), /Email the plumber.*Accept.*Not now/);
  // The panel opens from the dot and lists the done task with thumbs.
  await pg.eval('document.getElementById("nc-dot").click()');
  await pg.waitFor('!document.getElementById("nc-auto-panel").hidden && /How did it go/.test(document.getElementById("nc-auto-log").textContent)');
  // Level: auto.
  await pg.eval('document.querySelector("[data-level=auto]").click()');
  await pg.waitFor('document.querySelector("[data-level=auto]").getAttribute("aria-pressed") === "true"');
  assert.equal((await api(srv.url, '/api/autonomy')).json.level, 'auto');
  // Thumbs up on the done task.
  await pg.eval('[...document.querySelectorAll("#nc-auto-log button")].find(b => b.textContent === "👍").click()');
  await pg.waitFor('!/How did it go/.test(document.getElementById("nc-auto-log").textContent)');
  const tasks = (await api(srv.url, '/api/autonomy')).json.tasks;
  assert.equal(tasks.find((t) => t.id === 'bbbb2222').feedback, 'up');
  // Stop everything, then back on.
  await pg.eval('document.getElementById("nc-kill").click()');
  await pg.waitFor('/Stopped/.test(document.getElementById("nc-auto-state").textContent)');
  assert.equal((await api(srv.url, '/api/autonomy')).json.killed, true);
  await pg.waitFor('document.getElementById("nc-kill").textContent === "Turn back on"');
  await pg.eval('document.getElementById("nc-kill").click()');
  await pg.waitFor('document.getElementById("nc-kill").textContent === "Stop everything"');
  // Not now on the waiting task.
  await pg.eval('[...document.querySelectorAll("#nc-asks button")].find(b => b.textContent === "Not now").click()');
  await pg.waitFor('document.getElementById("nc-asks").hidden');
  const log = (await api(srv.url, '/api/autonomy?log=1')).json.log.map((e) => e.kind);
  for (const k of ['kill', 'resume', 'answered', 'feedback']) assert.ok(log.includes(k), `log has ${k}: ${log}`);
  assert.deepEqual(pg.errors, []);
});

test('profiles fill the picker and a chosen one sets the Questions dial', { skip }, async () => {
  const pg = await browser.newPage();
  await pg.goto(srv.url + '/');
  await pg.waitFor('document.querySelectorAll("#dial-profile option").length >= 3');
  await pg.eval('(() => { const s = document.getElementById("dial-profile"); s.value = "chill"; s.dispatchEvent(new Event("change")); })()');
  await pg.waitFor('document.getElementById("questions").value === "60"');
  assert.equal(await pg.eval('ncHarness.effort()'), 40);
  assert.equal((await api(srv.url, '/api/dials/profiles')).json.chosen, 'chill');
  await pg.eval('(() => { const s = document.getElementById("dial-profile"); s.value = ""; s.dispatchEvent(new Event("change")); })()');
  for (let i = 0; i < 40 && (await api(srv.url, '/api/dials/profiles')).json.chosen !== null; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal((await api(srv.url, '/api/dials/profiles')).json.chosen, null);
  assert.deepEqual(pg.errors, []);
});

test('texting: extra messages, a quoted reply, its reactions, and Ideas chips', { skip }, async () => {
  const pg = await browser.newPage();
  await pg.goto(srv.url + '/');
  await pg.eval('localStorage.clear()');
  await pg.goto(srv.url + '/');
  // Until the chat list has loaded, the page still swaps in its first chat, which would clear these messages.
  await pg.waitFor('window.ncHarness && window.ncChats && ncChats.current()');
  await pg.eval(`(() => {
    const u = { role: 'user', content: 'my cat knocked the plant over', time: '', at: Date.now(), id: newId() };
    chatHistory.push(u); addMessage('user', u.content, u.time, u);
    const tx = { reactions: [{ back: 0, emoji: '😂' }], replyTo: 0, messages: ['Oh no!'], ideas: ['Is the plant ok?', 'Show me a photo', 'Cats do that'] };
    ncHarness.extraMessages(tx);
    const e = { role: 'assistant', content: 'Is the pot broken?', time: '', at: Date.now(), id: newId() };
    const rt = ncHarness.replyFor(tx, u); if (rt) e.replyTo = rt;
    chatHistory.push(e); addMessage('ai', e.content, e.time, e);
    ncHarness.afterReply(tx, u);
  })()`);
  assert.equal(await pg.eval('document.querySelectorAll("#chat-container .message.ai").length >= 2'), true);
  assert.equal(await pg.eval('document.querySelector("#chat-container .message.user .nc-reaction.nc-ai").textContent'), '😂');
  assert.match(await pg.eval('[...document.querySelectorAll("#chat-container .message.ai")].pop().textContent'), /my cat knocked/);
  assert.equal(await pg.eval('document.querySelectorAll("#nc-ideas-list .nc-idea").length'), 3);
  await pg.eval('document.querySelector("#nc-ideas-list .nc-idea button").click()');
  assert.equal(await pg.eval('document.getElementById("input").value'), 'Is the plant ok?');
  assert.deepEqual(pg.errors, []);
});

test('the panel tabs: passwords (encrypted, never shown) and what the AI made, and a skin on every page', { skip }, async () => {
  const pg = await browser.newPage();
  await pg.goto(srv.url + '/');
  await pg.waitFor('!document.getElementById("nc-dot").hidden');
  await pg.eval('document.getElementById("nc-dot").click()');
  await pg.waitFor('!document.getElementById("nc-auto-panel").hidden');
  await pg.eval('document.querySelector("[data-tab=pw]").click()');
  await pg.waitFor('document.getElementById("nc-pw-unlock").textContent === "Create"');
  await pg.eval('document.getElementById("nc-pw-pass").value = "a long test passphrase"; document.getElementById("nc-pw-unlock").click()');
  await pg.waitFor('!document.getElementById("nc-pw-open").hidden');
  await pg.eval('document.getElementById("nc-pw-site").value = "https://github.com/login"; document.getElementById("nc-pw-user").value = "zed"; document.getElementById("nc-pw-word").value = "Hunter2-but-longer"; document.getElementById("nc-pw-add").click()');
  await pg.waitFor('/github\\.com\\s+zed/.test(document.getElementById("nc-pw-list").textContent)');
  assert.ok(!(await pg.eval('document.body.innerHTML')).includes('Hunter2-but-longer'));
  assert.ok(!readFileSync(path.join(dataDir, 'passwords.vault')).toString('latin1').includes('Hunter2'));
  await pg.eval('document.querySelector("[data-tab=made]").click()');
  await pg.waitFor('/Nothing made yet/.test(document.getElementById("nc-made").textContent)');
  // A skin switched on shows on the next page load.
  writeFileSync(path.join(dataDir, 'workbench', 'extensions.json'), JSON.stringify({ skin: 'forest', items: [{ kind: 'skin', name: 'forest', status: 'on', by: 'agent', created: '', spec: { name: 'forest', bg: '#0e140f', bg2: '#16201a', accent: '#9fd49a', accentSoft: '#cfe8c9', ink: '#eef5ec' } }] }));
  await pg.goto(srv.url + '/');
  await pg.waitFor('!!document.getElementById("nc-skin")');
  assert.equal(await pg.eval('getComputedStyle(document.documentElement).getPropertyValue("--primary").trim()'), '#9fd49a');
  assert.deepEqual(pg.errors, []);
});
