/**
 * The password detector in the running app (models && skills/core/password-detector.ts, interface/password-notice.ts):
 * a password typed in the chat reaches neither the AI nor the disk, the page says so before it is sent, "Send it anyway"
 * lets one message through, and a file tool cannot write "[password hidden]" over the real one.
 */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Browser } from './browser.mjs';
import { api, browserSkip, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

ensureBuilt();
const skip = browserSkip();
const SHOTS = process.env.NC_SHOTS || '';
const PW = 'Vk7!mangoTree29';
let srv, browser, dataDir;

/** Files under the data folder that hold `text`. */
const holding = (dir, text) => readdirSync(dir, { withFileTypes: true, recursive: true }).filter((e) => e.isFile())
  // The agent's folder holds decoys: reading one counts as an escape and deletes the agent (danger-protocol.ts).
  .filter((e) => !path.relative(dir, e.parentPath ?? e.path).split(path.sep).includes('agent'))
  .map((e) => path.join(e.parentPath ?? e.path, e.name)).filter((f) => { try { return readFileSync(f).includes(text); } catch { return false; } });

before(async () => {
  dataDir = tempDir('nc-pw-');
  srv = await startServer({ dataDir, env: { HOME: dataDir, NEUROCLAW_OPEN_MODEL: 'off', NEUROCLAW_AGENT_ORGANIZE: '0', NEUROCLAW_STORE_NO_SYNC: '1' } });
  if (!skip) browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); if (dataDir) removeDir(dataDir); });

test('a password sent to the server without the page is written nowhere', async () => {
  const message = `my wifi password is ${PW} remember it`;
  const r = await api(srv.url, '/api/chat', { method: 'POST', body: { message, history: [{ role: 'user', content: `before: password: ${PW}` }] } });
  assert.equal(r.status, 200);
  assert.ok(!JSON.stringify(r.json).includes(PW), 'the reply and its details do not hold it');
  await api(srv.url, '/api/chat-history/save', { method: 'POST', body: { source: 'chat', role: 'user', content: message } });
  assert.deepEqual(holding(dataDir, PW), []);
  assert.ok(holding(dataDir, '[password hidden]').length > 0, 'the message itself was kept');
});

test('a chat saved before is left as it is, and the AI reads it without the password', async () => {
  const { ChatHistoryStore } = await import(dist('models && skills/core/chat-history-store.js'));
  const dir = tempDir('nc-pw-store-');
  try {
    const store = new ChatHistoryStore(dir);
    store.saveChat('old', [{ role: 'user', content: `my password is ${PW}`, timestamp: 1 }]);
    assert.ok(store.openChat('old').messages[0].content.includes(PW));
    for (const t of [store.listThreads()[0], store.changedSince(0)[0]]) assert.equal(JSON.stringify(t).includes(PW), false);
    assert.ok(store.listOwnThreads()[0].messages[0].content.includes(PW), 'its owner exports it whole');
  } finally { removeDir(dir); }
});

test('a tool result is read without it, and the stand-in is not written into a file', async () => {
  const { runToolLoop } = await import(dist('interface/workbench/tool-loop.js'));
  const seen = [], written = [];
  const tools = [
    { name: 'read_file', permission: 'read', description: 'r', parameters: { type: 'object', properties: {} }, run: async () => `DB_PASSWORD=${PW}\nPORT=80` },
    { name: 'write_file', permission: 'write', description: 'w', parameters: { type: 'object', properties: { content: { type: 'string' } } }, run: async (a) => { written.push(a.content); return 'Replaced.'; } },
  ];
  const calls = ['{"name":"read_file","arguments":{}}', '{"name":"write_file","arguments":{"content":"DB_PASSWORD=[password hidden]\\nPORT=81"}}'];
  let n = 0;
  const model = async (turns) => { seen.push(JSON.stringify(turns)); const c = calls[n++]; return c ? `<tool_call>${c}</tool_call>` : 'Done.'; };
  await runToolLoop({ model, system: 'You help.', prompt: 'change the port', tools, ctx: { root: dataDir, todos: [], runTool: async (_r, fn) => ({ ok: true, value: await fn() }) }, env: {} });
  assert.ok(seen.length >= 3, `the tools ran (${seen.length} turns)`);
  assert.ok(seen.every((s) => !s.includes(PW)));
  assert.match(seen[1], /DB_PASSWORD=\[password hidden\]/);
  assert.deepEqual(written, []);
  assert.match(seen[2], /would erase the real one/);
});

test('the page: says so while typing, hides it on send, and "Send it anyway" lets one through', { skip }, async () => {
  const pg = await browser.newPage();
  try {
    await pg.emulate({ width: 1200, height: 800 });
    await pg.goto(srv.url);
    await pg.waitFor('window.ncChats && ncChats.current() && window.ncSecrets');
    await pg.eval(`(() => { window.asked = []; const f = window.fetch; window.fetch = (u, o) => {
      if (String(u) === '/api/chat') { asked.push(JSON.parse(o.body)); return Promise.resolve(new Response(JSON.stringify({ response: 'ok' }), { headers: { 'Content-Type': 'application/json' } })); }
      return f(u, o); }; return true; })()`);
    const put = (t) => pg.eval(`(() => { const i = document.getElementById('input'); i.value = ${JSON.stringify(t)}; i.dispatchEvent(new Event('input')); return true; })()`);
    const shown = () => pg.eval(`!document.getElementById('nc-secret').hidden`);
    const idle = () => pg.waitFor(`!document.getElementById('thinking-indicator')`);

    await put('what is the weather');
    assert.equal(await shown(), false);
    await put(`my wifi password is ${PW}`);
    assert.equal(await shown(), true);
    assert.equal(await pg.eval(`localStorage.getItem('nc_draft')`), null, 'the draft is not kept');
    if (SHOTS) await pg.screenshot(path.join(SHOTS, 'typing.png'));
    await pg.eval(`document.getElementById('send-btn').click(); true`);
    await pg.waitFor('asked.length === 1');
    await idle();
    assert.equal(await pg.eval('asked[0].message'), 'my wifi password is [password hidden]');
    assert.equal(await pg.eval(`document.body.innerText.includes(${JSON.stringify(PW)})`), false);
    assert.equal(await shown(), false);
    if (SHOTS) await pg.screenshot(path.join(SHOTS, 'sent.png'));

    await put(`my wifi password is ${PW}`);
    await pg.eval(`document.getElementById('nc-secret-anyway').click(); true`);
    await pg.eval(`document.getElementById('send-btn').click(); true`);
    await pg.waitFor('asked.length === 2');
    await idle();
    assert.deepEqual(await pg.eval('[asked[1].message, asked[1].secretsOk]'), [`my wifi password is ${PW}`, true]);

    await put(`my wifi password is ${PW}`);
    assert.equal(await pg.eval(`document.getElementById('nc-secret-anyway').getAttribute('aria-pressed')`), 'false', 'it was for one message');
    await pg.emulate({ width: 390, height: 800, mobile: true });
    assert.equal(await pg.eval('document.documentElement.scrollWidth <= innerWidth'), true);
    if (SHOTS) await pg.screenshot(path.join(SHOTS, 'phone.png'));
  } finally { await pg.close(); }
});

test('found passwords are named and kept: sealed while the keeper is locked, never over an old one', async () => {
  const PWK = await import(dist('interface/workbench/passwords.js'));
  const names = (t) => PWK.loginsIn(t).map((l) => [l.site, l.username, l.password]);
  assert.deepEqual(names(`my wifi password is ${PW}`), [['wifi', '', PW]]);
  assert.deepEqual(names('password for github.com: blue42x, username: zed'), [['github.com', 'zed', 'blue42x']]);
  assert.deepEqual(names('DB_PASSWORD=pa55-word-x'), [['db', '', 'pa55-word-x']]);
  assert.deepEqual(names('postgres://zed:hunter22@db.example.org/app'), [['db.example.org', 'zed', 'hunter22']]);
  assert.deepEqual(names('hunter22 is my netflix password'), [['netflix', '', 'hunter22']]);
  assert.deepEqual(names('482913 is your verification code'), []);
  assert.match(names('Password: hunter22')[0][0], /^password-\d{4}-/);

  const dir = tempDir('nc-pw-keep-'), file = path.join(dir, 'k.vault');
  try {
    const k = new PWK.PasswordKeeper(() => file);
    assert.equal(k.keepFound(PWK.loginsIn('my wifi password is hunter22')).state, 'setup');
    k.unlock('correct horse battery');
    assert.deepEqual(k.keepFound(PWK.loginsIn('my wifi password is hunter22')).kept.map((x) => x.site), ['wifi']);
    k.lock();
    assert.equal(k.keepFound(PWK.loginsIn(`my wifi password is ${PW}`)).state, 'sealed');
    assert.equal(k.unlocked, false);
    assert.deepEqual([...holding(dir, PW), ...holding(dir, 'hunter22'), ...holding(dir, 'wifi')], [], 'nothing readable on disk');
    const again = new PWK.PasswordKeeper(() => file); // the app was started again
    again.unlock('correct horse battery');
    assert.deepEqual(again.list().map((l) => l.site), ['wifi', 'wifi-2']);
    assert.equal(again.secretFor('wifi').password, 'hunter22');
    assert.equal(again.secretFor('wifi-2').password, PW);
    again.keepFound(PWK.loginsIn(`my wifi password is ${PW}`));
    assert.equal(again.list().length, 2, 'the same one is kept once');
    again.add({ site: 'x.org', username: 'z', password: 'another-one1' });
    again.lock();
    assert.equal(again.keepFound(PWK.loginsIn('my bank pin is 9137')).state, 'sealed', 'adding a login keeps the inbox key');
    again.unlock('correct horse battery');
    assert.equal(again.secretFor('bank').password, '9137');
    again.lock();
  } finally { removeDir(dir); }
});

test('the page: the first password makes the keeper, the next goes straight in, and an incognito one is not kept', { skip }, async () => {
  const pg = await browser.newPage();
  try {
    await pg.emulate({ width: 1200, height: 800 });
    await pg.goto(srv.url);
    await pg.waitFor('window.ncChats && ncChats.current() && window.ncSecrets');
    // Not in the chat of the test before: its "Send it anyway" message goes along as history, and the server hides that.
    await pg.eval('ncChats.newChat(false); true');
    await pg.eval(`(() => { window.asked = []; const f = window.fetch; window.fetch = (u, o) => {
      if (String(u) === '/api/chat') { asked.push(o.body); return Promise.resolve(new Response(JSON.stringify({ response: 'ok' }), { headers: { 'Content-Type': 'application/json' } })); }
      return f(u, o); }; return true; })()`);
    const say = async (t, n) => {
      await pg.eval(`(() => { const i = document.getElementById('input'); i.value = ${JSON.stringify(t)}; i.dispatchEvent(new Event('input')); document.getElementById('send-btn').click(); return true; })()`);
      await pg.waitFor(`asked.length === ${n}`);
      await pg.waitFor(`!document.getElementById('thinking-indicator')`);
    };
    const sites = async () => (await api(srv.url, '/api/passwords')).json.logins.map((l) => l.site);
    const toast = (re) => pg.waitFor(`${re}.test((document.getElementById('nc-toast') || {}).textContent || '')`);
    await say(`my wifi password is ${PW}`, 1);
    await pg.waitFor(`!document.getElementById('nc-secret-setup').hidden`);
    if (SHOTS) await pg.screenshot(path.join(SHOTS, 'setup.png'));
    const fill = (a, b) => pg.eval(`(() => { document.getElementById('nc-secret-pass').value = ${JSON.stringify(a)}; document.getElementById('nc-secret-again').value = ${JSON.stringify(b)}; document.getElementById('nc-secret-setup').requestSubmit(); return document.getElementById('nc-secret-setup-note').textContent; })()`);
    assert.match(await fill('correct horse battery', 'correct horse batterx'), /not the same/);
    await fill('correct horse battery', 'correct horse battery');
    await toast('/Saved in your password keeper: wifi/');
    if (SHOTS) await pg.screenshot(path.join(SHOTS, 'saved.png'));
    assert.equal((await api(srv.url, '/api/agent')).json.state, 'alive');
    assert.deepEqual(await sites(), ['wifi']);
    await say('password for github.com: blue42xyz', 2);
    await toast('/github.com/');
    assert.deepEqual(await sites(), ['wifi', 'github.com']);
    await pg.eval(`document.querySelector('#nc-toast button').click(); true`);
    await toast('/Taken out/');
    assert.deepEqual(await sites(), ['wifi']);
    await api(srv.url, '/api/passwords', { method: 'POST', body: { action: 'lock' } });
    await say('my bank pin is 9137', 3);
    await toast('/Saved, locked: bank/');
    await pg.eval(`document.querySelector('#nc-toast button').click(); true`);
    await pg.waitFor(`!document.getElementById('nc-auto-panel').hidden && !document.getElementById('nc-pw').hidden`);
    await pg.eval('ncChats.newChat(true); true');
    await say('my garage password is hunter22', 4);
    const open = await api(srv.url, '/api/passwords', { method: 'POST', body: { action: 'unlock', passphrase: 'correct horse battery' } });
    assert.deepEqual(open.json.logins.map((l) => l.site), ['wifi', 'bank']);
    assert.ok(!(await pg.eval('asked.join()')).includes(PW));
    assert.ok(!(await pg.eval('asked.join()')).match(/9137|hunter22|blue42/));
  } finally { await pg.close(); }
});
