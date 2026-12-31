/**
 * The command code side panel on the chat page (interface/code-panel.ts): "a side panel for the bun command code,
 * what the AI thinking icon rolls along" (Zach, Dec 23). Commands written out as code, the address that sends each
 * one once, and in a real browser: it opens on a turn's first command, the icon rolls line by line, closed by hand
 * stays closed.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Browser } from './browser.mjs';
import { ensureBuilt, dist, startServer, api, browserSkip, tempDir, removeDir } from './helpers.mjs';

ensureBuilt();
const BC = await import(dist('models && skills/core/bun-commands.js'));
const P = await import(dist('interface/code-panel.js'));

test('a command is written out as the code it is: a shell line, a diff, or a call', () => {
  assert.deepEqual(BC.commandCode('bash', { command: 'bun test\nls' }), { lang: 'shell', text: '$ bun test\nls', cut: 0 });
  assert.deepEqual(BC.commandCode('edit_file', { path: 'a.ts', old_text: 'let a = 1;\nlet b;\n', new_text: 'const a = 1;' }),
    { lang: 'diff', text: '--- a.ts\n- let a = 1;\n- let b;\n+ const a = 1;', cut: 0 });
  assert.equal(BC.commandCode('web_search', { query: 'bun "sqlite"', n: 3 }).text, 'web_search({ query: "bun \\"sqlite\\"", n: 3 })');
  assert.equal(BC.commandCode('write_file', { path: 'a.ts', content: 'x\n`${y}`\n' }).text, 'write_file({\n  path: "a.ts",\n  content: `x\n\\`\\${y}\\`\n`,\n})');
  assert.equal(BC.commandCode('list_tasks', {}).text, 'list_tasks()');
  assert.equal(BC.commandCode('message', 'hello').text, 'message("hello")');
});

test('secrets stay out of the code, and very long code says how much was left off', () => {
  const c = BC.commandCode('add_connector', { url: 'https://x.org', api_key: 'sk-123' });
  assert.ok(!c.text.includes('sk-123') && c.text.includes('[left out]'), c.text);
  BC.setBunCommandRedactor((t) => t.replaceAll('hunter2', '***'));
  try {
    assert.equal(BC.commandCode('bash', { command: 'login hunter2' }).text, '$ login ***');
    assert.equal(BC.commandCode('edit_file', { path: 'a', old_text: 'x', new_text: 'hunter2' }).text.includes('hunter2'), false);
  } finally { BC.setBunCommandRedactor((t) => t); }
  const long = BC.commandCode('write_file', { path: 'a', content: 'z'.repeat(BC.CODE_CHARS + 500) });
  assert.equal(long.text.length, BC.CODE_CHARS);
  assert.ok(long.cut > 500);
});

test('the log hands out only the commands that finished after the last one asked for', () => {
  const log = new BC.BunCommandLog();
  const slow = log.begin({ command: 'bash', input: { command: 'sleep 9' } });
  assert.equal(log.running()[0].code.text, '$ sleep 9');
  log.record({ command: 'grep' });
  assert.deepEqual(log.after(0).map((c) => c.command), ['grep']);
  const seen = log.last;
  log.record({ command: 'bash', id: slow }); // began first, finished last
  assert.deepEqual(log.after(seen).map((c) => c.id), [slow]);
  assert.deepEqual(log.after(log.last), []);
});

test('the panel fits inside the page template: it parses, no backtick, no closing page tag, no blue or orange', () => {
  for (const text of [P.CODE_PANEL_CLIENT_JS, P.CODE_PANEL_CSS, P.CODE_PANEL_HTML, P.CODE_PANEL_HEADER_HTML]) {
    assert.ok(!text.includes('`'));
    assert.ok(!/<\/(head|body|html|script)>/i.test(text));
    assert.ok(!/#4a7dff|indigo|cyan|\bblue\b|orange|coral/i.test(text));
  }
  assert.doesNotMatch(P.CODE_PANEL_CLIENT_JS, /innerHTML/, 'a command is text, never page code');
  new Function(P.CODE_PANEL_CLIENT_JS);
});

// In a real browser, against the real server. A small file loaded beside the server lets the test write into the
// server's own command log, the way the AI's tool loop does.
const skip = browserSkip();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let srv, browser, dir;
const log = (method, arg) => fetch(`${srv.url.replace(/:\d+$/, '')}:${srv.logPort}/`, { method: 'POST', body: JSON.stringify([method, arg]) }).then((r) => r.json());

before(async () => {
  if (skip) return;
  dir = tempDir('nc-codepanel-');
  const portFile = path.join(dir, 'port');
  const helper = path.join(dir, 'log-helper.mjs');
  writeFileSync(helper, `
    import http from 'node:http';
    import { writeFileSync } from 'node:fs';
    const { sharedBunCommands } = await import(${JSON.stringify(dist('models && skills/core/bun-commands.js'))});
    http.createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => {
      const [m, a] = JSON.parse(b); res.end(JSON.stringify(sharedBunCommands()[m](a) ?? null)); }); })
      .listen(0, '127.0.0.1', function () { writeFileSync(${JSON.stringify(portFile)}, String(this.address().port)); }).unref();
  `);
  srv = await startServer({ dataDir: dir, env: { HOME: dir, NODE_OPTIONS: `--import=${pathToFileURL(helper).href}` } });
  srv.logPort = Number((await import('node:fs')).readFileSync(portFile, 'utf8'));
  browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); if (dir) removeDir(dir); });

async function openChat(width = 1280) {
  const pg = await browser.newPage();
  await pg.emulate({ width, height: 800, mobile: width < 600, scale: 1 });
  await pg.goto(srv.url + '/');
  await pg.eval('localStorage.clear(); true');
  await pg.goto(srv.url + '/');
  await pg.waitFor('window.ncChats && ncChats.current()');
  return pg;
}

test('GET /api/bun-commands: code only when asked for, and each finished command once', { skip, timeout: 60_000 }, async () => {
  await log('record', { command: 'glob', input: { pattern: '*.ts' }, output: 'a.ts', ms: 3 });
  const plain = (await api(srv.url, '/api/bun-commands?n=64')).json;
  assert.equal(plain.commands.at(-1).command, 'glob');
  assert.equal('code' in plain.commands.at(-1), false, 'the small pop-ups do not carry whole files');
  const one = (await api(srv.url, '/api/bun-commands?code=1&after=0')).json;
  assert.equal(one.commands.at(-1).code.text, 'glob({ pattern: "*.ts" })');
  assert.deepEqual((await api(srv.url, `/api/bun-commands?code=1&after=${one.last}`)).json.commands, []);
  assert.ok((await api(srv.url, '/api/bun-commands?code=1&after=99999')).json.commands.length, 'a number from before a restart gets everything');
});

test('the first command of a turn opens the panel, the icon rolls along its code line by line, the result follows', { skip, timeout: 60_000 }, async () => {
  const pg = await openChat();
  try {
    assert.equal(await pg.eval('ncCodePanel.isOpen()'), false);
    // The panel counts a command from up to a second before the turn as part of it, so let the test above's get older.
    await sleep(1200);
    await pg.eval('addThinking(); true');
    await sleep(1000);
    assert.equal(await pg.eval('ncCodePanel.isOpen()'), false, 'nothing ran, nothing opens');
    const id = await log('begin', { command: 'edit_file', input: { path: 'a.ts', old_text: 'one\ntwo\nthree', new_text: '<img src=x onerror=alert(1)>\nfive\nsix' } });
    await pg.waitFor('ncCodePanel.isOpen() && document.querySelector("#nc-code .nc-code-item.is-running")');
    // Lines wait hidden, then come in one after another behind the icon.
    const at = () => pg.eval(`document.querySelectorAll('#nc-code .is-running .nc-line:not(.nc-line-wait)').length`);
    await pg.waitFor(`document.querySelector('#nc-code-list > .nc-roll-cursor.is-shoot')`);
    const early = await at();
    assert.ok(early < 7, `${early} lines on show at once`);
    await pg.waitFor(`document.querySelectorAll('#nc-code .is-running .nc-line-wait').length === 0`);
    assert.equal(await at(), 7);
    assert.equal(await pg.eval(`document.querySelectorAll('#nc-code img').length`), 0, 'code is shown, not run');
    assert.ok(await pg.eval(`document.querySelector('#nc-code .is-running .is-add').textContent.includes('<img')`));
    assert.equal(await pg.eval(`document.activeElement.closest('#nc-code')`), null, 'opening by itself does not take the keyboard');
    const [chatEnds, panelStarts] = await pg.eval(`['chat-container', 'nc-code'].map((id, i) => document.getElementById(id).getBoundingClientRect()[i ? 'left' : 'right'])`);
    assert.ok(chatEnds <= panelStarts + 1, `it sits beside the chat (the chat ends at ${chatEnds}, the panel starts at ${panelStarts})`);
    await log('record', { command: 'edit_file', input: { path: 'a.ts', old_text: 'one', new_text: 'two' }, output: 'Changed a.ts', ms: 12, id });
    await pg.waitFor(`document.querySelector('#nc-code .nc-code-item:last-child .nc-code-out')`);
    assert.equal(await pg.eval(`document.querySelectorAll('#nc-code .is-running').length`), 0);
    assert.match(await pg.eval(`document.querySelector('#nc-code .nc-code-item:last-child .nc-code-state').textContent`), /12 ms/);
    await pg.eval('removeThinking(); true');
    await pg.waitFor(`!document.querySelector('#nc-code .nc-roll-cursor')`);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('closed by hand it stays closed; the Code button opens it with what ran before; a long file is folded', { skip, timeout: 60_000 }, async () => {
  const pg = await openChat();
  try {
    await pg.click('#nc-code-toggle');
    await pg.waitFor(`document.querySelectorAll('#nc-code .nc-code-item').length > 0`);
    await pg.click('#nc-code-close');
    assert.equal(await pg.eval('ncCodePanel.isOpen()'), false);
    await pg.eval('addThinking(); true');
    await log('record', { command: 'write_file', input: { path: 'big.ts', content: Array.from({ length: 200 }, (_, i) => `line ${i}`).join('\n') }, output: 'ok' });
    await sleep(1800);
    assert.equal(await pg.eval('ncCodePanel.isOpen()'), false);
    await pg.eval('removeThinking(); true');
    await pg.click('#nc-code-toggle');
    await pg.waitFor(`document.querySelector('#nc-code .nc-code-more')`);
    const shown = `[...document.querySelectorAll('#nc-code .nc-code-item:last-child .nc-code-text div')].filter((d) => !d.children.length && d.offsetParent).length`;
    assert.equal(await pg.eval(shown), 40);
    await pg.eval(`document.querySelector('#nc-code .nc-code-more').click(); true`);
    assert.ok(await pg.eval(shown) > 200);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('on a phone it never opens by itself, and opened it fits the screen', { skip, timeout: 60_000 }, async () => {
  const pg = await openChat(390);
  try {
    await pg.eval('addThinking(); true');
    await log('record', { command: 'glob', input: { pattern: '*' } });
    await sleep(1800);
    assert.equal(await pg.eval('ncCodePanel.isOpen()'), false);
    await pg.eval('ncCodePanel.open(); true');
    await pg.waitFor(`document.querySelectorAll('#nc-code .nc-code-item').length > 0`);
    assert.ok(await pg.eval(`document.documentElement.scrollWidth <= innerWidth && document.getElementById('nc-code').offsetWidth <= innerWidth`));
    assert.ok(await pg.eval(`[...document.querySelectorAll('#nc-code button')].filter((b) => b.offsetParent).every((b) => b.offsetHeight >= 44)`), 'buttons can be tapped');
  } finally { await pg.close(); }
});
