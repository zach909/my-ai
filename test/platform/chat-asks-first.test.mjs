/**
 * A risky tool typed as an ordinary chat message waits for a yes, and ordinary talk does not.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { startServer, tempDir, api } from './helpers.mjs';

const say = async (url, message) => String((await api(url, '/api/chat', { method: 'POST', body: { message } })).json?.response ?? '');
const waiting = async url => (await api(url, '/api/safety')).json.approvals.filter(a => (a.status ?? 'pending') === 'pending');

test('a risky command typed in chat waits, and runs after the yes', async () => {
  const dir = tempDir('asks-');
  const s = await startServer({ dataDir: dir, env: { HOME: dir, NEUROCLAW_OPEN_MODEL: 'off' } });
  try {
    assert.match(await say(s.url, `run touch ${dir}/made`), /Waiting for your permission\] Terminal/);
    assert.equal(existsSync(`${dir}/made`), false, 'nothing ran before the yes');
    const [asked] = await waiting(s.url);
    assert.ok(asked, 'it is in Settings to approve');
    const yes = await api(s.url, `/api/safety/approvals/${asked.id}/approve`, { method: 'POST', body: {} });
    assert.equal(yes.status, 200);
    assert.equal(existsSync(`${dir}/made`), true, 'the yes ran it');
  } finally { await s.stop(); }
});

test('a request too long to keep whole is refused, never kept cut short', async () => {
  const dir = tempDir('asks-');
  const s = await startServer({ dataDir: dir, env: { HOME: dir, NEUROCLAW_OPEN_MODEL: 'off' } });
  try {
    const said = await say(s.url, `run touch ${dir}/made # ${'x'.repeat(700)}`);
    assert.match(said, /Not run\] .*600 characters/);
    assert.equal(existsSync(`${dir}/made`), false);
    assert.equal((await waiting(s.url)).length, 0);
  } finally { await s.stop(); }
});

test('ordinary talk that only mentions a tool is answered, not held', async () => {
  const dir = tempDir('asks-');
  const s = await startServer({ dataDir: dir, env: { HOME: dir, NEUROCLAW_OPEN_MODEL: 'off' } });
  try {
    for (const m of ['how do I write a good email to my boss?', 'what is a camera lens', 'read a book', 'open the door', 'heal my broken heart', 'I sent a message to my friend', 'list three fruits']) {
      assert.doesNotMatch(await say(s.url, m), /Waiting for your permission|Not run/, m);
    }
    assert.equal((await waiting(s.url)).length, 0);
  } finally { await s.stop(); }
});
