/**
 * /stop (docs/PEOPLE_CHAT.md, core/chat-stop.ts): it ends the reply being written, a /go or an ordinary one, keeps
 * what was written so far, and leaves all other work alone. In the browser part the replies are held open by the test.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Browser } from './browser.mjs';
import { api, browserSkip, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

ensureBuilt();
const { OpenBrain } = await import(dist('models && skills/core/open-model/open-brain.js'));
const { runForPerson } = await import(dist('models && skills/core/ai-lane.js'));
const { beginTurn, hearNow, HEAR_AFTER, stopTurn, watchTurn, ChatStopped } = await import(dist('models && skills/core/chat-stop.js'));
const { runToolLoop } = await import(dist('interface/workbench/tool-loop.js'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (content) => [{ role: 'user', content }];
/** An OpenBrain whose model thread is this script: a word every 5 ms, and it stops when told to, as the worker does. */
function fakeBrain(ms = 60) {
  const b = new OpenBrain();
  b.status = { state: 'ready', model: 'test', detail: 'ready' };
  const log = [];
  b.call = async (msg, onText) => {
    const id = b.nextId++, what = msg.turns.at(-1).content;
    log.push(`start ${what}`);
    for (let t = 0; t < ms; t += 5) {
      await sleep(5);
      if (Atomics.load(b.cancel, 0) === id) { log.push(`stop ${what}`); return { text: 'half', stoppedBy: 'stopped' }; }
      onText?.('w ');
    }
    log.push(`end ${what}`);
    return { text: `re: ${what}`, stoppedBy: 'end' };
  };
  return { b, log };
}

test('a stopped turn answers at once with what it has, the model stops, and other replies are untouched', async () => {
  const { b, log } = fakeBrain();
  const turn = beginTurn('turn-one-1');
  const a = turn.run(() => runForPerson(() => b.chat(say('a'), { onText: turn.hear })));
  const other = runForPerson(() => b.chat(say('b')));
  await sleep(25);
  assert.equal(stopTurn('turn-one-1'), true);
  await assert.rejects(a, ChatStopped);
  const had = turn.text;
  assert.match(had, /^(w )+$/);
  await assert.rejects(turn.run(() => b.chat(say('more'))), ChatStopped, 'nothing more of the turn starts');
  assert.equal((await other).text, 're: b');
  assert.deepEqual(log, ['start a', 'stop a', 'start b', 'end b']);
  assert.equal(turn.text, had);
  turn.end();
  assert.equal(stopTurn('turn-one-1'), false);
});

test('a turn stopped while it waits its turn, or before it arrives, never reaches the model', async () => {
  const { b, log } = fakeBrain();
  const first = runForPerson(() => b.chat(say('first')));
  const turn = beginTurn('turn-two-2');
  const queued = turn.run(() => runForPerson(() => b.chat(say('queued'))));
  await sleep(10);
  stopTurn('turn-two-2');
  await assert.rejects(queued, ChatStopped);
  assert.equal((await first).text, 're: first');
  assert.equal(stopTurn('turn-late-3'), false);
  const late = beginTurn('turn-late-3');
  await assert.rejects(late.run(() => b.chat(say('late'))), ChatStopped);
  await sleep(20);
  assert.deepEqual(log, ['start first', 'end first']);
  turn.end(); late.end();
});

test('a job with tools stops too: no further model call and no further tool', async () => {
  const turn = beginTurn('turn-tool-4');
  let calls = 0, inside;
  await assert.rejects(turn.run(() => (inside = runToolLoop({
    model: async () => { calls++; stopTurn('turn-tool-4'); throw new Error('stopped'); },
    system: '', prompt: 'x', tools: [], ctx: { todos: [] }, maxSteps: 5,
  }))), ChatStopped);
  await inside;
  assert.equal(calls, 1, 'a stopped call is not tried again');
  turn.end();
});

test('the words of a reply can be watched while they are written, and a new message ends a reply that is only words', async () => {
  const { b, log } = fakeBrain(400);
  const seen = [], off = watchTurn('turn-live-6', (text, over) => seen.push([text, over])); // before the turn arrives
  const turn = beginTurn('turn-live-6');
  const a = turn.run(() => runForPerson(() => b.chat(say('a'), { onText: turn.hear })));
  await sleep(40);
  assert.ok(seen.length >= 2);
  assert.equal(seen.at(-1)[0], turn.text);
  let late = ''; const offLate = watchTurn('turn-live-6', (t) => { late = t; });
  assert.equal(late, turn.text, 'who comes later gets what is there already');
  assert.equal(hearNow('turn-live-6'), false, 'a tool or a job may be running: it is not cut off');
  turn.onlyWords = true;
  assert.equal(hearNow('turn-live-6'), true);
  assert.equal(turn.stopped, false, 'it says a few words first');
  await assert.rejects(a, ChatStopped);
  assert.ok(turn.text.trim().length >= HEAR_AFTER);
  assert.equal(hearNow('turn-live-6'), false);
  assert.match(turn.text, /^(w )+$/);
  turn.end();
  assert.deepEqual(seen.at(-1), [turn.text, true]);
  await sleep(20);
  assert.deepEqual(log, ['start a', 'stop a']);
  assert.equal(hearNow('turn-live-6'), false);
  off(); offLate();
});

const skip = browserSkip();
let srv, browser, dataDir;
before(async () => {
  dataDir = tempDir('nc-stop-');
  srv = await startServer({ dataDir, env: { HOME: dataDir, NEUROCLAW_OPEN_MODEL: 'off', NEUROCLAW_AGENT_ORGANIZE: '0' } });
  if (!skip) browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); if (dataDir) removeDir(dataDir); });

test('POST /api/chat/stop: an ordinary reply asked for with that id answers as stopped', async () => {
  const post = (p, body) => api(srv.url, p, { method: 'POST', body });
  assert.equal((await post('/api/chat/stop', {})).status, 400);
  assert.deepEqual((await post('/api/chat/stop', { turn: 'turn-http-5' })).json, { stopped: false });
  const r = await post('/api/chat', { message: 'hello', history: [], turn: 'turn-http-5' });
  assert.equal(r.status, 200);
  assert.equal(r.json.stopped, true);
  assert.equal(r.json.response, '');
});

/** Holds every reply open until its /stop comes; what is sent back is in ncHalf. */
const HOLD = `(() => {
  const real = window.fetch, open = {}; window.ncAsked = []; window.ncHalf = 'Half a rep';
  window.fetch = (u, o) => {
    const url = String(u), body = o && o.body && /^\\/api\\/chat(\\/go|\\/stop)?$/.test(url) ? JSON.parse(o.body) : null;
    if (!body) return real(u, o);
    ncAsked.push({ url, turn: body.turn });
    const json = (v) => new Response(JSON.stringify(v), { headers: { 'Content-Type': 'application/json' } });
    if (url.endsWith('/stop')) { open[body.turn](json({ response: ncHalf, stopped: true })); return Promise.resolve(json({ stopped: true })); }
    return new Promise((done) => { open[body.turn] = done; });
  };
})(); true`;

test('GET /api/chat/live and POST /api/chat/hear over the server', async () => {
  const post = (p, body) => api(srv.url, p, { method: 'POST', body });
  assert.equal((await fetch(srv.url + '/api/chat/live')).status, 400);
  assert.equal((await post('/api/chat/hear', {})).status, 400);
  assert.deepEqual((await post('/api/chat/hear', { turn: 'turn-http-7' })).json, { heard: false });
  const live = await fetch(srv.url + '/api/chat/live?turn=turn-http-7');
  assert.match(live.headers.get('content-type'), /event-stream/);
  await post('/api/chat', { message: 'hello', history: [], turn: 'turn-http-7' });
  assert.match(await live.text(), /"over":true/); // and the stream ends with the turn
});

test('the chat page: /stop ends /go all and an ordinary reply, and is never a message', { skip, timeout: 90_000 }, async () => {
  const pg = await browser.newPage();
  const enter = async (text) => { await pg.type('#input', text); await pg.click('#send-btn'); await sleep(60); };
  const urls = () => pg.eval('ncAsked.map((a) => a.url)');
  const texts = () => pg.eval(`[...document.querySelectorAll('.message[data-id]')].map((m) => m.ncText())`);
  const idle = () => pg.waitFor('!document.getElementById("thinking-indicator")');
  const toast = (t) => pg.waitFor(`document.getElementById('nc-toast').textContent.includes(${JSON.stringify(t)})`);
  try {
    await pg.goto(srv.url + '/');
    await pg.waitFor('window.ncChats && ncChats.current()');
    await sleep(300);
    await pg.eval(HOLD);
    await enter('/stop');
    await toast('Nothing is running');

    // An ordinary reply. What is sent meanwhile waits; /stop ends the reply, and the waiting message gets its turn.
    await enter('tell me a story');
    await pg.waitFor('document.getElementById("thinking-indicator")');
    assert.equal(await pg.eval(`document.getElementById('input').placeholder`), 'Type your next message, or /stop');
    await enter('and another');
    await enter('/stop');
    await pg.waitFor('ncAsked.length === 3');
    assert.deepEqual(await texts(), ['tell me a story', 'Half a rep', 'and another']);
    await enter('/stop');
    await idle();
    assert.deepEqual(await texts(), ['tell me a story', 'Half a rep', 'and another', 'Half a rep']);
    assert.equal(await pg.eval(`[...document.querySelectorAll('.timestamp span')].some((s) => s.textContent === 'stopped')`), true);
    assert.equal(await pg.eval(`document.getElementById('input').placeholder`), 'Type a message...');
    assert.equal(await pg.eval('ncAsked[0].turn === ncAsked[1].turn'), true);

    // /go all with two AIs: the second never starts. It wrote nothing yet, so nothing is added.
    await pg.click('#ncp-toggle');
    await pg.click('#ncp-add');
    await pg.type('#ncp-name', 'Robo');
    await pg.eval(`document.querySelector('input[name="ncp-kind"][value="own"]').click(); true`);
    await pg.click('#ncp-save');
    await pg.eval(`ncHalf = ''; true`);
    await enter('/go all');
    await pg.waitFor('document.getElementById("thinking-indicator")');
    await enter('/STOP ');
    await idle();
    await sleep(100);
    assert.deepEqual(await urls(), ['/api/chat', '/api/chat/stop', '/api/chat', '/api/chat/stop', '/api/chat/go', '/api/chat/stop']);
    assert.deepEqual(await texts(), ['tell me a story', 'Half a rep', 'and another', 'Half a rep']);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});
