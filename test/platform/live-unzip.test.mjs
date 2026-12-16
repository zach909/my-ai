/**
 * Live unzip (models && skills/core/live-unzip.ts): the reply archive is read while it is being written, a byte or a
 * few at a time, files come out as soon as they have arrived, writing a path again is an edit, and text replies can
 * edit what they already said.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { dist, ensureBuilt, tempDir, ROOT } from './helpers.mjs';

ensureBuilt();
const LU = await import(dist('models && skills/core/live-unzip.js'));
const ZH = await import(dist('models && skills/core/zip-halt.js'));

test('files come out while the archive is still being written, in order, and match the finished archive', () => {
  const tree = { files: { 'answer/text.txt': 'Paris is the capital of France. '.repeat(40), 'notes/a "quoted" line\n.txt': 'tab\there é ✓', 'plugins/stop': '' }, binary: { 'image/x.png': Buffer.from([1, 2, 3, 250]).toString('base64') } };
  const bytes = ZH.packZip(tree);
  const live = new LU.LiveUnzip();
  const seen = [];
  for (let i = 0; i < bytes.length; i += 7) for (const e of live.push(bytes.subarray(i, i + 7))) seen.push([e.type, e.path, Math.floor((i / bytes.length) * 100)]);
  assert.ok(live.complete);
  assert.deepEqual(live.tree(), ZH.unpackZip(bytes));
  assert.deepEqual(seen.map((s) => s[1]), ['answer/text.txt', 'notes/a "quoted" line\n.txt', 'plugins/stop', 'image/x.png']);
  // the first file was readable well before the last byte
  assert.ok(seen[0][2] < 90, `first file at ${seen[0][2]}%`);
  // unpackZip (the old way) has nothing until the end
  assert.equal(ZH.unpackZip(bytes.subarray(0, Math.floor(bytes.length * 0.9))), null);
});

test('the stop call is seen before the stream ends', () => {
  const payload = JSON.stringify({ files: { 'plugins/stop': '', 'zz/rest.txt': 'x'.repeat(4000) } });
  const bytes = gzipSync(Buffer.from(payload));
  const live = new LU.LiveUnzip();
  let at = -1;
  for (let i = 0; i < bytes.length; i++) { live.push(bytes.subarray(i, i + 1)); if (live.stopAsked && at < 0) at = i; }
  assert.ok(at >= 0 && at < bytes.length - 10, `stop seen at byte ${at} of ${bytes.length}`);
});

test('writing a path again is an edit, with what it said before', () => {
  const bytes = gzipSync(Buffer.from('{"files":{"answer.txt":"Lyon is the capital","answer.txt":"Paris is the capital"}}'));
  const live = new LU.LiveUnzip();
  const ev = [];
  for (let i = 0; i < bytes.length; i += 3) ev.push(...live.push(bytes.subarray(i, i + 3)));
  assert.deepEqual(ev.map((e) => e.type), ['file', 'edit']);
  assert.equal(ev[1].before, 'Lyon is the capital');
  assert.equal(live.files.get('answer.txt'), 'Paris is the capital');
  assert.deepEqual(live.tree().files, JSON.parse('{"answer.txt":"Paris is the capital"}'));
});

test('a stream that is not an archive is reported, never thrown', () => {
  const live = new LU.LiveUnzip();
  assert.deepEqual(live.push(Buffer.from('this is not gzip at all, just some text bytes that keep going and going and going')), []);
  assert.ok(live.broken);
  const notJson = new LU.LiveUnzip();
  notJson.push(gzipSync(Buffer.from('[1,2,3]')));
  assert.ok(notJson.broken);
});

test('a text reply edits what it already said: replace, delete, undo', () => {
  const r = new LU.LiveReply();
  const ev = [];
  for (const piece of ['The capital of France is Ly', 'on.\nIt is big', '.\n@replace Lyon => Paris\nOne more line\n@undo\n@delete 9\nEnd']) ev.push(...r.push(piece));
  ev.push(...r.end());
  assert.equal(r.text, 'The capital of France is Paris.\nIt is big.\nEnd');
  assert.ok(ev.some((e) => e.type === 'write' && e.text.endsWith('Ly')), 'shown while still being written');
  assert.ok(ev.some((e) => e.type === 'edit' && e.command === '@replace Lyon => Paris' && !e.error));
  assert.ok(ev.some((e) => e.type === 'edit' && e.error === 'there is no line 9'));
  assert.equal(LU.applyReplyEdits('a b\n@replace b => c'), 'a c');
  assert.equal(LU.applyReplyEdits('no commands here'), 'no commands here');
});

test('the Bun reader script follows a reply as it is written', () => {
  const dir = tempDir('zip-live-');
  const f = path.join(dir, 'reply.gz');
  writeFileSync(f, ZH.packZip({ files: { 'answer.txt': 'hello', 'plugins/stop': '' } }));
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/zip-live.mjs'), f], { encoding: 'utf8', timeout: 20_000 });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /\+ answer\.txt\nhello/);
  assert.match(r.stdout, /the reply is complete: 2 file/);
  const t = path.join(dir, 'reply.txt');
  writeFileSync(t, 'Hi Bob\n@replace Bob => Zach\n');
  const r2 = spawnSync(process.execPath, [path.join(ROOT, 'scripts/zip-live.mjs'), '--reply', '--quiet', '300', t], { encoding: 'utf8', timeout: 20_000 });
  assert.equal(r2.status, 0, r2.stderr);
  assert.match(r2.stdout, /edited: @replace Bob => Zach\]\s*\nHi Zach/);
});

test('a Zip Loop run hands out each file of the reply while the network is still writing', () => {
  const reply = ZH.packZip({ files: { 'answer.txt': 'Paris', 'plugins/stop': '', 'zz/more.txt': 'y'.repeat(3000) } });
  let k = 0;
  const doorway = { sendBytes() {}, nextOutputByte: () => (k < reply.length ? reply[k++] : null) };
  const seen = [];
  const r = ZH.runUntilStopped(doorway, { files: { 'q.txt': 'capital of France?' } }, { ...ZH.DEFAULT_HALT, onLive: (e) => seen.push([e.path, k]) });
  assert.equal(r.reason, 'stopped-itself');
  assert.equal(seen[0][0], 'answer.txt');
  assert.ok(seen[0][1] < reply.length, 'read before the reply ended');
  assert.deepEqual(seen.map((s) => s[0]), ['answer.txt', 'plugins/stop', 'zz/more.txt']);
});
