/**
 * NeuroClaw on an iPhone's Home Screen (docs/IPHONE.md): the tags and icon iOS reads, reachable before anyone has
 * logged in, from another device's address over plain http, and the chat page keeping clear of the home bar.
 * This is Chrome at an iPhone's size, not Safari: what only a real iPhone can show is not claimed here.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { networkInterfaces } from 'node:os';
import { Browser } from './browser.mjs';
import { startServer, browserSkip, dist, ensureBuilt, tempDir, removeDir } from './helpers.mjs';

const skip = browserSkip();
let srv, browser, home;
const lan = Object.values(networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal)?.address;

before(async () => {
  ensureBuilt();
  home = tempDir('nc-home-'); // the password is kept under the home folder, not the data folder
  srv = await startServer({ dataDir: home, ready: '/login', env: { HOME: home, NEUROCLAW_WEB_HOST: '0.0.0.0', NEUROCLAW_WEB_PASSWORD: '' } });
  if (!skip) browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); if (home) removeDir(home); });

test('before anyone has logged in, the login page has everything Add to Home Screen reads', async () => {
  const html = await (await fetch(srv.url + '/login')).text();
  assert.match(html, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png">/);
  assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes">/);
  assert.match(html, /<meta name="apple-mobile-web-app-title" content="NeuroClaw">/);
  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/);
  assert.doesNotMatch(html, /machine&#39;s console/, 'the setup text shows an apostrophe, not its code');
});

test('the icon is a real 180 px PNG with no see-through pixels', async () => {
  const r = await fetch(srv.url + '/apple-touch-icon.png');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/png');
  const png = Buffer.from(await r.arrayBuffer());
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [180, 180]);
  const { inflateSync } = await import('node:zlib');
  const parts = [];
  for (let at = 8; at < png.length;) { const n = png.readUInt32BE(at); if (png.toString('ascii', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + n)); at += n + 12; }
  const raw = inflateSync(Buffer.concat(parts));
  for (const [x, y] of [[0, 0], [179, 0], [0, 179], [179, 179], [90, 90]]) assert.equal(raw[y * (180 * 4 + 1) + 1 + x * 4 + 3], 255, `pixel ${x},${y} is solid`);
});

test('the printed addresses: the .local name first, then real networks only', async () => {
  const { lanAddresses, lanMessage } = await import(dist('interface/platform/lan-address.js'));
  const v4 = (address, internal = false) => [{ family: 'IPv4', address, internal }];
  const nets = { lo: v4('127.0.0.1', true), docker0: v4('172.17.0.1'), wlp2s0: [{ family: 'IPv6', address: 'fe80::1', internal: false }, ...v4('192.168.1.20')] };
  assert.deepEqual(lanAddresses(7861, 'My-PC.lan', nets), ['http://my-pc.local:7861', 'http://192.168.1.20:7861']);
  assert.deepEqual(lanAddresses(7861, 'pc', { lo: v4('127.0.0.1', true) }), []);
  assert.match(lanMessage(['http://a.local:1'], 'abcd'), /Setup code: abcd/);
  assert.doesNotMatch(lanMessage(['http://a.local:1'], null), /Setup code/);
});

test('at an iPhone\'s size, from another address over http: log in, land on the chat, copy works, the home bar is kept clear', { skip: skip || (!lan && 'no network address here'), timeout: 90_000 }, async () => {
  const code = /setup code:\s+(\S+)/.exec(srv.log())[1];
  const pg = await browser.newPage();
  try {
    await pg.emulate({ width: 393, height: 852, mobile: true, scale: 3 });
    await pg.goto(`http://${lan}:${srv.port}/`);
    await pg.waitFor('location.pathname === "/login" && !document.getElementById("setup-code-row").classList.contains("hidden")', 10_000);
    await pg.eval(`(() => { const set = (id, v) => { document.getElementById(id).value = v; }; set('setupCode', ${JSON.stringify(code)}); set('password', 'a long password'); set('confirm', 'a long password'); document.getElementById('go').click(); })()`);
    await pg.waitFor('location.pathname === "/" && document.readyState === "complete" && !!document.getElementById("input")', 15_000);
    assert.match(await pg.eval('document.querySelector("meta[name=viewport]").content'), /viewport-fit=cover/);
    assert.equal(await pg.eval('document.getElementById("plus-panel").hidden && document.getElementById("route-auto").offsetWidth === 0'), true, 'on a phone the options start hidden');
    assert.equal(await pg.eval('isSecureContext'), false, 'this really is the plain http case');
    assert.equal(await pg.eval('typeof navigator.clipboard.writeText'), 'function');
    const inset = await pg.eval(`[...document.styleSheets].flatMap((s) => [...s.cssRules]).some((r) => r.selectorText === '#input-area' && /safe-area-inset-bottom/.test(r.cssText))`);
    assert.equal(inset, true, 'the message box adds the home bar to its bottom padding');
  } finally { await pg.close(); }
});
