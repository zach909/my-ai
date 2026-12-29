/**
 * The Binary editor (owner, 2026-12-29): the bytes on the disk (interface/workbench/binary-files.ts), who may use it,
 * and the page in a real browser.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, linkSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Browser } from './browser.mjs';
import { api, browserSkip, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

ensureBuilt();
const root = tempDir('nc-binary-');
const { BinaryFiles, readChanges } = await import(dist('interface/workbench/binary-files.js'));
const files = new BinaryFiles(path.join(root, 'undo'));
let n = 0;
const make = (bytes) => { const p = path.join(root, `f${++n}.bin`); writeFileSync(p, Buffer.from(bytes)); return p; };
const b64 = (bytes) => Buffer.from(bytes).toString('base64');
const change = (at, remove, add = []) => ({ at, remove, add: b64(add) });

test('read, and only from the file that was opened', async () => {
  const p = make([0, 1, 2, 3, 255]), i = await files.info(p);
  assert.deepEqual([i.name, i.size, i.writable, i.undo], [path.basename(p), 5, true, 0]);
  assert.deepEqual([...await files.read(p, i.stamp, 1, 99)], [1, 2, 3, 255]);
  assert.equal((await files.read(p, i.stamp, 5, 10)).length, 0);
  await assert.rejects(files.read(p, i.stamp, 6, 1), /outside/);
  writeFileSync(p, 'other!');
  await assert.rejects(files.read(p, i.stamp, 0, 1), /Something else changed/);
  await assert.rejects(files.save(p, i.stamp, [change(0, 1, [9])]), /Something else changed/);
  assert.equal(readFileSync(p, 'utf8'), 'other!');
});

test('only ordinary files, with a whole path', async () => {
  await assert.rejects(files.info(root), /folder/);
  await assert.rejects(files.info(path.join(root, 'none')), /nothing at that path/);
  await assert.rejects(files.info('f1.bin'), /whole path/);
  await assert.rejects(files.info('/x\0y'), /not a path/);
  await assert.rejects(files.info('/dev/zero'), /not an ordinary file/);
  if (spawnSync('mkfifo', [path.join(root, 'pipe')]).status === 0) await assert.rejects(files.info(path.join(root, 'pipe')), /not an ordinary file/);
});

test('same size is written in place, another size replaces the file, and each save can be taken back', async () => {
  const p = make([0, 1, 2, 3, 4, 5, 6, 7]);
  chmodSync(p, 0o751);
  const inode = statSync(p).ino;
  let i = await files.save(p, (await files.info(p)).stamp, [change(1, 1, [0xaa]), change(6, 2, [0xbb, 0xcc])]);
  assert.deepEqual([...readFileSync(p)], [0, 0xaa, 2, 3, 4, 5, 0xbb, 0xcc]);
  assert.deepEqual([statSync(p).ino, i.undo], [inode, 1]);
  i = await files.save(p, i.stamp, [change(0, 0, [9, 9]), change(2, 3), change(8, 0, [7])]);
  assert.deepEqual([...readFileSync(p)], [9, 9, 0, 0xaa, 5, 0xbb, 0xcc, 7]);
  assert.deepEqual([statSync(p).mode & 0o777, i.undo], [0o751, 2]);
  i = await files.undo(p, i.stamp);
  assert.deepEqual([...readFileSync(p)], [0, 0xaa, 2, 3, 4, 5, 0xbb, 0xcc]);
  i = await files.undo(p, i.stamp);
  assert.deepEqual([...readFileSync(p)], [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(i.undo, 0);
  await assert.rejects(files.undo(p, i.stamp), /no save to take back/);
  assert.deepEqual(readdirSync(root).filter((f) => f.includes('nc-new')), [], 'nothing is left beside the file');
  assert.equal(statSync(path.join(root, 'undo')).mode & 0o777, 0o700);
});

test('undo is gone once something else changed the file', async () => {
  const p = make([1, 2, 3]);
  await files.save(p, (await files.info(p)).stamp, [change(0, 1, [5])]);
  writeFileSync(p, Buffer.from([8, 8, 8, 8]));
  let i = await files.info(p);
  assert.equal(i.undo, 0);
  await assert.rejects(files.undo(p, i.stamp), /no save to take back/);
  i = await files.save(p, i.stamp, [change(0, 1, [1])]);
  assert.equal(i.undo, 1, 'the older save is forgotten');
});

test('a link is followed and stays a link; a file with two names keeps both', async () => {
  const p = make([1, 2, 3]), link = path.join(root, 'link'), twin = path.join(root, 'twin');
  symlinkSync(p, link);
  await files.save(link, (await files.info(link)).stamp, [change(0, 1)]);
  assert.deepEqual([...readFileSync(p)], [2, 3]);
  assert.deepEqual([...readFileSync(link)], [2, 3]);
  linkSync(p, twin);
  const i = await files.info(p);
  await assert.rejects(files.save(p, i.stamp, [change(0, 1)]), /hard link/);
  await files.save(p, i.stamp, [change(0, 1, [7])]);
  assert.deepEqual([...readFileSync(twin)], [7, 3]);
});

test('changes that do not fit are refused before anything is written', async () => {
  for (const bad of ['x', [null], [change(4, 1)], [change(-1, 0)], [change(0, -1)], [change(2, 1), change(1, 1)], [change(0, 2), change(1, 1)], [change(0.5, 0)], [{ at: 0, remove: 0, add: '*' }], [{ at: 0, remove: 0, add: 'QQ' }], [{ at: '0', remove: 0, add: '' }]]) {
    assert.throws(() => readChanges(bad, 4), /do not fit/, JSON.stringify(bad));
  }
  assert.throws(() => readChanges([{ at: 0, remove: 0, add: b64(Buffer.alloc(16 * 1024 * 1024 + 1)) }], 4), /16 MB/);
  const p = make([1, 2]), i = await files.info(p);
  await assert.rejects(files.save(p, i.stamp, []), /nothing to save/);
  const big = make([]); truncateSync(big, 17 * 1024 * 1024);
  await assert.rejects(files.save(big, (await files.info(big)).stamp, [change(0, 17 * 1024 * 1024)]), /too much to be able to undo/);
});

test('a copy is a new file, never over one that is there', async () => {
  const p = make([1, 2, 3]), i = await files.info(p), to = path.join(root, 'copy.bin');
  const c = await files.copy(p, i.stamp, [change(1, 1, [8, 8])], to);
  assert.deepEqual([c.path, ...readFileSync(to)], [to, 1, 8, 8, 3]);
  assert.deepEqual([...readFileSync(p)], [1, 2, 3]);
  await assert.rejects(files.copy(p, i.stamp, [], to), /already something/);
  await assert.rejects(files.copy(p, i.stamp, [], path.join(root, 'no', 'x')), /nothing at that path/);
});

test('find: both ways, round the end, over the edge of a part, and in what is not saved', async () => {
  const p = make([]), mb = 1024 * 1024, word = Buffer.from('needle');
  const data = Buffer.alloc(2 * mb + 100); word.copy(data, mb - 3); word.copy(data, 2 * mb + 94);
  writeFileSync(p, data);
  const { stamp } = await files.info(p);
  const find = (from, back, ch) => files.find(p, stamp, ch, word, from, back);
  assert.deepEqual([await find(0), await find(mb - 3), await find(mb - 2), await find(2 * mb + 95)], [mb - 3, mb - 3, 2 * mb + 94, mb - 3]);
  assert.deepEqual([await find(2 * mb + 93, true), await find(mb - 4, true), await find(-1, true)], [mb - 3, 2 * mb + 94, 2 * mb + 94]);
  assert.equal(await find(0, false, [change(0, 5, Buffer.from('xxneed')), change(5, 0, Buffer.from('le'))]), 2);
  assert.equal(await files.find(p, stamp, [], Buffer.from('nowhere'), 0), null);
  assert.equal(await files.find(p, stamp, [change(3, data.length - 3)], word, 0), null, 'longer than what is left');
});

test('a folder: folders first, hidden last', async () => {
  const d = path.join(root, 'dir'); mkdirSync(path.join(d, 'z'), { recursive: true });
  writeFileSync(path.join(d, 'a.bin'), 'abc'); writeFileSync(path.join(d, '.h'), ''); symlinkSync(path.join(d, 'gone'), path.join(d, 'broken'));
  const f = await files.folder(d);
  assert.deepEqual(f.entries.map((e) => [e.name, e.folder, e.size]), [['z', true, 0], ['a.bin', false, 3], ['.h', false, 0]]);
  assert.equal(f.up, root);
  assert.equal((await files.folder('/')).up, null);
});

// ── the running app ──

const skip = browserSkip();
let srv, browser, dataDir;
before(async () => {
  dataDir = tempDir('nc-binarysrv-');
  srv = await startServer({ dataDir, env: { HOME: dataDir } });
  if (!skip) browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); if (dataDir) removeDir(dataDir); removeDir(root); });

test('the routes, and an address that is not this computer\'s own is refused', async () => {
  const p = make([1, 2, 3]), q = encodeURIComponent(p);
  const i = (await api(srv.url, `/api/binary?path=${q}`)).json;
  assert.equal(i.size, 3);
  assert.equal((await api(srv.url, `/api/binary/read?path=${q}&stamp=${i.stamp}&at=1&length=1`)).json.data, b64([2]));
  assert.equal((await api(srv.url, '/api/binary', { method: 'POST', body: { action: 'save', path: p, stamp: 'old', changes: [change(0, 1, [4])] } })).status, 400);
  assert.equal((await api(srv.url, '/api/binary', { method: 'POST', body: { action: 'wipe' } })).status, 400);
  const status = await new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port: srv.port, path: `/api/binary?path=${q}`, headers: { host: `evil.example:${srv.port}` } }, (r) => { r.resume(); resolve(r.statusCode); }).on('error', reject));
  assert.equal(status, 403);
});

test('the page: read-only first, then edit, insert, undo, look over, save, take back', { skip }, async () => {
  const p = make(Array.from({ length: 40 }, (_, i) => i + 0x30)), before = readFileSync(p);
  const pg = await browser.newPage();
  await pg.emulate({ width: 1280, height: 900, mobile: false, scale: 1 });
  await pg.goto(`${srv.url}/binary?path=${encodeURIComponent(p)}`);
  const cell = (at) => pg.eval(`(document.querySelector('.h[data-at="${at}"]') || {}).textContent`);
  const click = (id) => pg.eval(`document.getElementById('${id}').click(); true`);
  const key = async (k, extra = {}) => { await pg.s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, ...extra }); await pg.s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, ...extra }); };
  const type = (text) => pg.s.send('Input.insertText', { text });
  await pg.waitFor(`(document.querySelector('.h[data-at="0"]') || {}).textContent === '30'`);
  await type('f');
  assert.match(await pg.eval(`document.getElementById('status').textContent`), /read-only/);
  assert.equal(await cell(0), '30');
  await click('edit');
  for (const c of 'ff0') await type(c);
  await pg.waitFor(`document.querySelector('.h[data-at="1"]').textContent === '01'`);
  assert.equal(await cell(0), 'FF');
  await type('0');
  await pg.click('.t[data-at="4"]'); await type('Hi');
  await pg.waitFor(`document.querySelector('.h[data-at="5"]').textContent === '69'`);
  assert.deepEqual([...readFileSync(p)], [...before], 'typing does not touch the file');
  await click('insert'); await key('End', { modifiers: 2 }); await type('!');
  await key('Home', { modifiers: 2 }); await key('Delete');
  await pg.waitFor(`document.querySelector('.h[data-at="0"]').textContent === '00'`);
  await key('z', { modifiers: 2 });
  await pg.waitFor(`document.querySelector('.h[data-at="0"]').textContent === 'FF'`);
  await key('y', { modifiers: 2 });
  await pg.waitFor(`document.querySelector('.h[data-at="0"]').textContent === '00'`);
  await click('review');
  await pg.waitFor(`/30 31/.test(document.getElementById('changes').textContent)`);
  assert.match(await pg.eval(`document.getElementById('checktitle').textContent`), /^3 changes/);
  await pg.click('#save');
  await pg.waitFor(`/^Saved 3 changes/.test(document.getElementById('status').textContent)`);
  const now = [0, ...before.subarray(2, 4), 0x48, 0x69, ...before.subarray(6), 0x21];
  assert.deepEqual([...readFileSync(p)], now);
  await pg.click('#undosave');
  await pg.waitFor(`/taken back/.test(document.getElementById('status').textContent)`);
  assert.deepEqual([...readFileSync(p)], [...before]);
  await pg.close();
});

test('the page: a file of 5 GB opens, scrolls to its end and finds what is there', { skip }, async () => {
  const p = make([]), size = 5 * 1024 ** 3;
  truncateSync(p, size);
  const { stamp } = await files.info(p);
  await files.save(p, stamp, [change(3_000_000, 4, Buffer.from('here')), change(size - 3, 3, Buffer.from('end'))]);
  const pg = await browser.newPage();
  await pg.emulate({ width: 1280, height: 900, mobile: false, scale: 1 });
  await pg.goto(`${srv.url}/binary?path=${encodeURIComponent(p)}`);
  await pg.waitFor(`(document.querySelector('.h[data-at="0"]') || {}).textContent === '00'`);
  await pg.eval(`document.getElementById('needle').value = 'here'; document.getElementById('find').requestSubmit(); true`);
  await pg.waitFor(`(document.querySelector('.h[data-at="3000000"]') || {}).textContent === '68'`);
  await pg.eval(`document.getElementById('view').scrollTop = 1e9; true`);
  await pg.waitFor(`(document.querySelector('.h[data-at="${size - 1}"]') || {}).textContent === '64'`);
  await pg.eval(`document.getElementById('where').value = '0xC0000000'; document.getElementById('go').requestSubmit(); true`);
  await pg.waitFor(`!!document.querySelector('.h.cur[data-at="${0xC0000000}"]')`);
  await pg.close();
});
