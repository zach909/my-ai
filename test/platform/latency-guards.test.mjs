/**
 * Every prompt ends: the defaults that stop one prompt from running all night.
 *   - one reply: NEUROCLAW_REPLY_TIMEOUT_MS (default 5 minutes)
 *   - one agent job (tool loop): NEUROCLAW_AGENT_MAX_MS (default 10 minutes), which also bounds each reply in it
 *   - a download: NEUROCLAW_DOWNLOAD_STALL_MS without data (default 60 s), then it is tried again
 *   - a document (kimi-doc): no new step after its deadline
 * Needs `node scripts/build-backend.mjs`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const om = (p) => import(pathToFileURL(path.join(ROOT, 'dist', 'models && skills/core/open-model', p)).href);
const wb = (p) => import(pathToFileURL(path.join(ROOT, 'dist', 'interface/workbench', p)).href);

test('a reply has a time limit by default, and 0 turns it off', async () => {
  const { replyTimeoutMs } = await om('open-brain.js');
  assert.equal(replyTimeoutMs({}), 5 * 60_000);
  assert.equal(replyTimeoutMs({ NEUROCLAW_REPLY_TIMEOUT_MS: '0' }), 0);
  assert.equal(replyTimeoutMs({ NEUROCLAW_REPLY_TIMEOUT_MS: '1500' }), 1500);
  assert.equal(replyTimeoutMs({ NEUROCLAW_REPLY_TIMEOUT_MS: 'soon' }), 5 * 60_000);
});

test('an agent job has a time limit by default', async () => {
  const H = await wb('harness-max.js');
  assert.equal(H.jobTimeLimitMs({}), 10 * 60_000);
  assert.equal(H.jobTimeLimitMs({ NEUROCLAW_AGENT_MAX_MS: '0' }), 0);
});

test('the tool loop hands each reply what is left of the job time, and stops at the limit', async () => {
  const { runToolLoop } = await wb('tool-loop.js');
  const seen = [];
  let calls = 0;
  // A model that always asks for a tool: without a limit this would run every step.
  const model = async (_turns, opts) => {
    seen.push(opts.deadlineMs);
    calls++;
    await new Promise((r) => setTimeout(r, 150));
    return calls < 50 ? '<tool_call>{"name":"noop","arguments":{}}</tool_call>' : 'done';
  };
  const tools = [{ name: 'noop', description: 'does nothing', parameters: { type: 'object', properties: {} }, run: async () => 'ok' }];
  const dir = mkdtempSync(path.join(tmpdir(), 'nc-loop-'));
  try {
    const r = await runToolLoop({ model, system: 'test', prompt: 'go', tools, ctx: { root: dir }, maxSteps: 40, maxMs: 1200, transcript: false });
    assert.ok(seen.length >= 1 && seen.every((d) => typeof d === 'number' && d <= 1200), `deadlines given: ${seen}`);
    assert.ok(calls < 40, `stopped by the time limit after ${calls} calls`);
    assert.ok(['time-limit', 'max-steps', 'answer', 'error'].includes(r.stoppedBy) || r.text, `ended: ${r.stoppedBy}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a download that stops sending is dropped after the stall time', async () => {
  const { stallTimer, downloadStallMs } = await om('kimi-get.js');
  assert.equal(downloadStallMs({}), 60_000);
  assert.equal(downloadStallMs({ NEUROCLAW_DOWNLOAD_STALL_MS: '5000' }), 5000);
  const t = stallTimer(1000);
  await new Promise((r) => setTimeout(r, 600)); t.poke();
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(t.signal.aborted, false, 'data within the window keeps it alive');
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(t.signal.aborted, true, 'no data for the whole window ends it');
  t.stop();
});

test('a document stops starting steps after its deadline', async () => {
  const { writeDocument } = await om('kimi-document.js');
  const dir = mkdtempSync(path.join(tmpdir(), 'nc-doc-'));
  try {
    let replies = 0;
    const writer = { reply: () => { replies++; return '@write a line'; } };
    const r = writeDocument(writer, path.join(dir, 'd.txt'), 'test', { maxSteps: 100, deadline: Date.now() - 1 });
    assert.equal(replies, 0);
    assert.equal(r.timedOut, true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
