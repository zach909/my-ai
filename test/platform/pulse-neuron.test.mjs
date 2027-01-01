/**
 * The pulsing neuron (interface/workbench/pulse-neuron.ts) and its place under "Show more" in the plus menu
 * (interface/chat-neuron.ts): it fires only over the top, keeps what it has otherwise, fades, rests below 0 after
 * firing, and is gone when the AI is not autonomous.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Browser } from './browser.mjs';
import { api, browserSkip, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

ensureBuilt();
const { PulseNeuron, THRESHOLD, REST, HALF_LIFE_MS, faded, pulsed, still } = await import(dist('interface/workbench/pulse-neuron.js'));
const { autonomyOn, autonomyRounds, autonomyIn, killAutonomy, resumeAutonomy } = await import(dist('interface/workbench/autonomy.js'));
const MIN = 60_000;

test('it fires only above the threshold, and keeps its pulse when it does not', () => {
  const r = pulsed(still(0), THRESHOLD, 0);
  assert.equal(r.fired, false, 'at the threshold is not above it');
  assert.equal(r.pulse.v, THRESHOLD);
  const over = pulsed(r.pulse, 1, 0);
  assert.equal(over.fired, true);
  assert.deepEqual(over.pulse, { v: REST, at: 0, resting: true });
});

test('the pulse fades, towards 0 from both sides', () => {
  assert.equal(faded({ v: 80, at: 0, resting: false }, HALF_LIFE_MS).v, 40);
  const low = faded({ v: REST, at: 0, resting: true }, HALF_LIFE_MS);
  assert.deepEqual([low.v, low.resting], [REST / 2, true]);
  assert.deepEqual(faded({ v: REST, at: 0, resting: true }, 10 * HALF_LIFE_MS), still(10 * HALF_LIFE_MS), 'waiting alone ends the rest');
  assert.equal(faded({ v: 80, at: 1000, resting: false }, 0).v, 80, 'a clock set back adds nothing');
});

test('while it rests the strongest pulse only reaches 0, and then it has to go over the top again', () => {
  const up = pulsed({ v: REST, at: 0, resting: true }, 1000, 0);
  assert.deepEqual(up, { pulse: still(0), fired: false });
  assert.equal(pulsed(up.pulse, THRESHOLD, 0).fired, false);
  assert.equal(pulsed(up.pulse, THRESHOLD + 1, 0).fired, true);
});

test('each firing is one round; off takes the neuron away; the stop switch holds it', async () => {
  const dir = tempDir('nc-pn-');
  try {
    let now = 0, rounds = 0;
    const d = { dataDir: dir, now: () => now, round: async () => { rounds++; return { did: 'held', task: { text: 'Look up the bike' } }; } };
    const n = new PulseNeuron(d);
    assert.equal(autonomyOn({}, dir), false, 'off by default');
    assert.equal(n.pulse('hand'), false);
    assert.deepEqual(n.status(), { autonomous: false, stopped: false, neuron: null });
    assert.equal(n.setAutonomous(true).neuron.value, 0);
    assert.equal(autonomyRounds({}, dir), false, 'the switch brings no rounds on a clock');
    assert.deepEqual([1, 2, 3, 4, 5].map(() => n.pulse('message')), [false, false, false, false, true]);
    await new Promise((r) => setImmediate(r));
    assert.equal(rounds, 1);
    const s = new PulseNeuron(d).status().neuron; // the app was started again
    assert.deepEqual([s.value, s.resting, s.fires, s.did, s.task], [REST, true, 1, 'held', 'Look up the bike']);
    assert.deepEqual([n.pulse('hand'), n.pulse('hand'), n.status().neuron.value, n.status().neuron.resting], [false, false, 0, false]);
    now += MIN;
    killAutonomy('test', autonomyIn(dir));
    assert.equal(n.pulse('hand'), false);
    assert.deepEqual([n.status().stopped, n.status().neuron.value], [true, 0]);
    resumeAutonomy(autonomyIn(dir));
    n.pulse('hand');
    assert.equal(n.setAutonomous(false).neuron, null);
    assert.equal(autonomyOn({ NEUROCLAW_AUTONOMY: '1' }, dir), false, 'the switch wins over the variable');
    assert.equal(autonomyRounds({ NEUROCLAW_AUTONOMY: '1' }, dir), false);
    assert.equal(n.setAutonomous(true).neuron.value, 0, 'a new one starts at 0');
  } finally { removeDir(dir); }
});

const skip = browserSkip();
test('under + and Show more: on, pulses, fires, rests, off', { skip, timeout: 90_000 }, async () => {
  const dir = tempDir('nc-pn-');
  // NODE_TEST_CONTEXT cleared, so that the server makes the AI's own loop as it does for people.
  const srv = await startServer({ dataDir: dir, env: { HOME: dir, NEUROCLAW_OPEN_MODEL: 'off', NODE_TEST_CONTEXT: '', NEUROCLAW_MAP_PROMPTS: '0', NEUROCLAW_TRAY: '0', NEUROCLAW_AUTONOMY: '' } });
  let browser;
  try {
    browser = await Browser.launch();
    const pg = await browser.newPage();
    await pg.emulate({ width: 390, height: 800, mobile: true });
    await pg.goto(srv.url + '/');
    await pg.waitFor(`window.ncChats && ncChats.current() && !document.getElementById('plus-more-row').hidden`);
    await pg.click('#plus-btn');
    assert.equal(await pg.eval(`document.getElementById('plus-more').offsetHeight`), 0, 'closed at first');
    await pg.click('#plus-more-btn');
    await pg.waitFor(`/gone/.test(document.getElementById('pn-say').textContent)`);
    assert.equal(await pg.eval(`document.getElementById('pn')`), null);
    await pg.click('#pn-auto');
    await pg.waitFor(`document.getElementById('pn')`);
    const text = (want) => pg.waitFor(`document.getElementById('pn-text').textContent.startsWith(${JSON.stringify(want)})`);
    await text('Pulse 0');
    await pg.click('#pn-go');
    await text('Pulse 25');
    // A message typed in the chat is a pulse too, and an incognito one is not.
    await api(srv.url, '/api/chat', { method: 'POST', body: { message: 'hello', incognito: true } });
    await api(srv.url, '/api/chat', { method: 'POST', body: { message: 'hello' } });
    const v = (await api(srv.url, '/api/autonomy?neuron=1')).json.neuron.value;
    assert.ok(v > 40 && v <= 50, `one message more, a little faded: ${v}`);
    for (let i = 0; i < 3; i++) await api(srv.url, '/api/autonomy', { method: 'POST', body: { action: 'event', text: 'a file landed' } });
    await text('Resting at -');
    await pg.waitFor(`/nothing to do/.test(document.getElementById('pn-say').textContent)`);
    assert.equal(await pg.eval(`(() => { const b = document.getElementById('plus-panel').getBoundingClientRect(), r = document.getElementById('pn').getBoundingClientRect(); return r.left >= b.left && r.right <= b.right && document.documentElement.scrollWidth <= innerWidth; })()`), true, 'it fits a phone');
    await pg.click('#pn-auto');
    await pg.waitFor(`!document.getElementById('pn')`);
    assert.equal((await api(srv.url, '/api/autonomy')).json.on, false);
    assert.deepEqual(pg.errors, []);
  } finally { await browser?.close(); await srv.stop(); removeDir(dir); }
});
