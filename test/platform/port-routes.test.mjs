/**
 * Port skills over HTTP, on the real server: install more skills, get more ports, and use several lanes at once.
 * No mocks; the same routes the AI and the pages call.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, api } from './helpers.mjs';

let srv;
before(async () => { srv = await startServer(); });
after(async () => { await srv?.stop(); });

const b64 = (n, seed = 1) => Buffer.from(Uint8Array.from({ length: n }, (_, i) => (i * 37 + seed) & 255)).toString('base64');
const post = (path, body) => api(srv.url, path, { method: 'POST', body });

test('the AI starts with nine ports and no lanes', async () => {
  const r = await api(srv.url, '/api/ports');
  assert.equal(r.status, 200);
  assert.equal(r.json.ports.length, 9);
  assert.deepEqual(r.json.lanes, []);
});

test('installing a port skill needs a yes, then adds six ports (10-15); the next adds 16-21; repeating adds nothing', async () => {
  const no = await post('/api/ports/install', { name: 'mic' });
  assert.equal(no.status, 400);
  assert.match(no.json.error, /confirm/);
  assert.equal((await api(srv.url, '/api/ports')).json.lanes.length, 0, 'nothing was added without the yes');

  const a = await post('/api/ports/install', { name: 'mic', confirm: true });
  assert.equal(a.status, 200, a.text);
  assert.deepEqual(a.json.lane.ports.map(p => p.port), [10, 11, 12, 13, 14, 15]);
  assert.equal(a.json.lane.place, 'ports/mic/');
  const b = await post('/api/ports/install', { name: 'speaker', confirm: true });
  assert.deepEqual(b.json.lane.ports.map(p => p.port), [16, 17, 18, 19, 20, 21]);
  const again = await post('/api/ports/install', { name: 'mic', confirm: true });
  assert.equal(again.json.alreadyInstalled, true);
  assert.equal((await api(srv.url, '/api/ports')).json.lanes.length, 2);

  const bad = await post('/api/ports/install', { name: '../x', confirm: true });
  assert.equal(bad.status, 400);
  assert.match(bad.json.reason, /lane name/);
});

test('lanes send and read at the same time, and a short message does not wait behind a long one', async () => {
  const r = await post('/api/ports/run', { work: [
    { lane: 'mic', data: b64(16), receive: 2 },
    { lane: 'speaker', data: b64(2) },
    { lane: 'ghost', data: b64(1) },
  ] });
  assert.equal(r.status, 200, r.text);
  const by = Object.fromEntries(r.json.results.map(x => [x.lane, x]));
  assert.equal(by.mic.sent, 16);
  assert.equal(by.speaker.sent, 2);
  assert.match(by.ghost.error, /no lane "ghost"/);
  assert.ok(r.json.pump.widestRound >= 2, 'both lanes were in the same round');
  const lanes = (await api(srv.url, '/api/ports')).json.lanes;
  assert.equal(lanes.find(l => l.name === 'mic').bytesIn, 16);
});

test('a run and a doorway talk in Bun commands: files go in as code and noise does not come out', async () => {
  const r = await post('/api/zip-loop/run', { files: { 'a.txt': 'b' }, prompt: 'c', maxTicks: 1 });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.bytesIn, 'file({"path":"a.txt","text":"b"})\nhear(`c`)'.length);
  assert.deepEqual(r.json.contents, ['a.txt', 'prompt/prompt.txt']);
  assert.ok(['ended', 'not-code', 'limit'].includes(r.json.reason));
  assert.equal(r.json.complete, r.json.reason === 'ended');
  assert.equal(typeof r.json.code, 'string');
  assert.ok(r.json.savedNeurons > 0);

  const door = (await api(srv.url, '/api/doorways')).json.doorways.find(d => d.direction === 'both');
  assert.ok(door, 'a doorway that comes with the app');
  assert.equal((await post('/api/doorways/send', { name: door.name, data: b64(2) })).json.bytes, 2);
  assert.equal((await post('/api/doorways/receive', { name: door.name, bytes: 4 })).json.bytes, 0, 'an untaught mesh says no command, so nothing');
});

test('single send and receive answer, and bad bodies are refused with a reason', async () => {
  const s = await post('/api/ports/send', { lane: 'speaker', data: b64(3) });
  assert.equal(s.status, 200); assert.equal(s.json.bytes, 3);
  const r = await post('/api/ports/receive', { lane: 'speaker', bytes: 4 });
  assert.equal(r.status, 200); assert.ok(r.json.bytes <= 4);
  assert.equal((await post('/api/ports/send', { lane: 'speaker' })).status, 400);
  assert.equal((await post('/api/ports/send', { lane: 'nope', data: b64(1) })).status, 400);
  assert.equal((await post('/api/ports/receive', { lane: 'speaker', bytes: 0 })).status, 400);
  assert.equal((await post('/api/ports/run', { work: 'x' })).status, 400);
});
