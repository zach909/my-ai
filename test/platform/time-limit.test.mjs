/**
 * "Answer in" holds everything a turn runs (core/chat-stop.ts, ai-lane.ts turnLimit): the model, the tool loop, its
 * commands, the guess at the next message and whatever does not end by itself. Learning is not part of the answer.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { api, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

ensureBuilt();
const { OpenBrain } = await import(dist('models && skills/core/open-model/open-brain.js'));
const { limitLeftMs, outsideLimit, runForPerson, stopSignal } = await import(dist('models && skills/core/ai-lane.js'));
const { beginTurn, moveTurnLimit, newestTurnLimit, ChatOutOfTime, LIMIT_GRACE_MS } = await import(dist('models && skills/core/chat-stop.js'));
const { runToolLoop } = await import(dist('interface/workbench/tool-loop.js'));
const { runShell } = await import(dist('interface/workbench/agent-tools.js'));
const { runWithForeverGuess } = await import(dist('interface/workbench/forever-jobs.js'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (content) => [{ role: 'user', content }];
const turnOf = (ms) => { const t = beginTurn(null); t.limit.set(Date.now() + ms); return t; };
const toolCall = (name, args = {}) => `<tool_call>${JSON.stringify({ name, arguments: args })}</tool_call>`;
const tool = (name, run) => ({ name, permission: 'read', description: name, parameters: { type: 'object', properties: {} }, run });
const loop = (model, tools) => runToolLoop({ model, tools, system: '', prompt: 'x', ctx: { todos: [] }, maxSteps: 50, verify: false, retries: 0, transcript: false });

/** An OpenBrain whose model thread writes a word every 5 ms and keeps to the limits the way brain-worker.ts does. */
function fakeBrain() {
  const b = new OpenBrain();
  b.status = { state: 'ready', model: 'test', detail: 'ready' };
  const sent = [];
  b.call = async (msg, onText) => {
    const id = b.nextId++, t0 = Date.now();
    sent.push(msg);
    for (;;) {
      await sleep(5);
      const now = Date.now();
      if (Atomics.load(b.cancel, 0) === id || (b.limit[0] === id && b.limit[1] > 0 && now >= b.limit[1]) || now > (msg.options.deadline ?? Infinity)) return { text: 'so far', stoppedBy: 'stopped', ms: now - t0 };
      onText?.('w ');
    }
  };
  return { b, sent };
}

test('a turn that does not end by itself is ended at its limit, with the words it has', async () => {
  const turn = turnOf(150), t0 = Date.now();
  let signal;
  const work = turn.run(() => { signal = stopSignal(); turn.hear('some words'); return new Promise(() => {}); });
  await assert.rejects(work, ChatOutOfTime);
  assert.ok(Date.now() - t0 >= 150 && Date.now() - t0 < 150 + LIMIT_GRACE_MS + 400);
  assert.equal(signal.aborted, true, 'what it started is told to stop');
  assert.equal(turn.outOfTime, true);
  assert.equal(turn.stopped, false, 'the person did not stop it');
  assert.equal(turn.text, 'some words');
  turn.end();
});

test('the limit can be moved while no word is written, and ends with the turn', async () => {
  const turn = turnOf(60_000);
  const work = turn.run(() => new Promise(() => {}));
  assert.ok(newestTurnLimit() > Date.now() + 50_000);
  assert.equal(moveTurnLimit(Date.now() + 50), true);
  await assert.rejects(work, ChatOutOfTime);
  turn.end();
  assert.equal(moveTurnLimit(null), false);
  const free = beginTurn(null);
  assert.equal(await free.run(() => limitLeftMs()), Infinity);
  free.end();
});

test('every reply a turn asks of the model keeps to the limit, also one that was not told about it', async () => {
  const { b, sent } = fakeBrain();
  const turn = turnOf(200), t0 = Date.now();
  const r = await turn.run(() => runForPerson(() => b.chat(say('hi'))));
  assert.equal(r.text, 'so far');
  assert.ok(Date.now() - t0 < 200 + LIMIT_GRACE_MS, `took ${Date.now() - t0}`);
  assert.equal(sent[0].options.deadline, undefined, 'the limit takes the place of the usual 5 minutes');
  // Moving it from the page moves both.
  const second = turnOf(60_000), t1 = Date.now();
  const w = second.run(() => runForPerson(() => b.chat(say('again'))));
  await sleep(30);
  assert.equal(b.setTimeLimit(Date.now() + 40), true);
  await w;
  assert.ok(Date.now() - t1 < 1000);
  assert.ok(second.limit.at < Date.now() + 1000);
  turn.end(); second.end();
});

test('the guess at the next message gets only the time the reply left', async () => {
  const { b, sent } = fakeBrain();
  const turn = turnOf(120);
  const at = turn.limit.at;
  await turn.run(() => b.predictNext('r'));
  assert.equal(sent[0].options.deadline, at);
  const late = beginTurn(null); late.limit.set(Date.now() - 1);
  assert.equal(await late.run(() => b.predictNext('r')), null);
  assert.equal(sent.length, 1, 'nothing left: it does not start');
  turn.end(); late.end();
});

test('learning is not cut short by the limit', async () => {
  const turn = turnOf(50);
  assert.equal(await turn.run(() => outsideLimit(() => limitLeftMs())), Infinity);
  turn.end();
});

test('a job with tools: no tool starts in the last quarter, and that time goes to the answer', async () => {
  let ran = 0, last;
  const turn = turnOf(2400);
  const r = await turn.run(() => loop(async (turns, o) => {
    if (o.commands.length) return toolCall('look', { n: ran });
    last = limitLeftMs();
    return 'What I found.';
  }, [tool('look', async () => { ran++; await sleep(150); return "x"; })]));
  assert.equal(r.text, 'What I found.');
  assert.equal(r.stoppedBy, 'time-limit');
  assert.ok(ran >= 3 && ran <= 12, `${ran} tools`);
  assert.ok(last > 0 && last <= 600, `answered with ${last} ms left`);
  turn.end();
});

test('a tool still running then is stopped, with the command it started', async () => {
  const dir = tempDir('nc-limit-');
  const turn = turnOf(2400), t0 = Date.now();
  const file = path.join(dir, 'late');
  let result;
  const r = await turn.run(() => loop(async (turns, o) => {
    if (o.commands.length) return toolCall('sh');
    result = turns.filter((t) => t.role === 'tool').at(-1).content;
    return 'Not finished.';
  }, [tool('sh', () => runShell(`sleep 3; touch ${file}`, dir, 60_000))]));
  assert.equal(r.text, 'Not finished.');
  assert.match(result, /^\[not done\].*time limit/);
  assert.ok(Date.now() - t0 < 2400);
  await sleep(1800);
  assert.equal(existsSync(file), false, 'the command did not go on after the answer');
  turn.end();
  removeDir(dir);
});

test('a command run through the forever guesser is stopped too, and is not learned as one that runs forever', async () => {
  const dir = tempDir('nc-limit-'), seen = [];
  const guesser = { guess: () => ({ forever: false, why: '', p: 0 }), record: (...a) => seen.push(a) };
  const turn = turnOf(100);
  let inside;
  await assert.rejects(turn.run(() => (inside = runWithForeverGuess(`sleep 2; touch ${dir}/late`, dir, 60_000, guesser))), ChatOutOfTime);
  assert.equal((await inside).job, null);
  await sleep(1700);
  assert.equal(existsSync(path.join(dir, 'late')), false);
  assert.deepEqual(seen, []);
  turn.end();
  removeDir(dir);
});

test('without a limit a job with tools runs as before', async () => {
  let n = 0;
  const r = await loop(async () => (n++ < 3 ? toolCall('look', { n }) : 'Done.'), [tool('look', () => 'x')]);
  assert.equal(r.text, 'Done.');
  assert.equal(r.stoppedBy, 'answer');
  assert.equal(r.steps.length, 3);
});

test('the answer is kept when the limit passes while the turn is being rounded off', async () => {
  const turn = turnOf(60);
  await assert.rejects(turn.run(() => { turn.hear('The ans'); turn.limit.answered('The answer.'); return new Promise(() => {}); }), ChatOutOfTime);
  assert.equal(turn.text, 'The answer.');
  turn.end();
});

test('POST /api/chat with a time limit answers by then', { timeout: 120_000 }, async () => {
  const dataDir = tempDir('nc-limit-srv-');
  const srv = await startServer({ dataDir, env: { HOME: dataDir, NEUROCLAW_OPEN_MODEL: 'off', NEUROCLAW_AGENT_ORGANIZE: '0' } });
  try {
    const ask = (body) => api(srv.url, '/api/chat', { method: 'POST', body: { message: 'Tell me about the sea.', history: [], ...body } });
    await ask({}); // the first message also builds the network
    const t0 = Date.now();
    const r = await ask({ timeLimitMs: 1000 });
    const ms = Date.now() - t0;
    assert.equal(r.status, 200);
    assert.ok(r.json.response.length > 0);
    console.log(`limit 1000 ms: answered in ${ms} ms, outOfTime=${r.json.outOfTime === true}`);
    assert.ok(ms < 1000 + LIMIT_GRACE_MS + 1500, `took ${ms} ms`);
    assert.equal((await api(srv.url, '/api/time-limit', { method: 'POST', body: { ms: 5000 } })).status, 409, 'no turn is running');
  } finally { await srv.stop(); removeDir(dataDir); }
});
