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
