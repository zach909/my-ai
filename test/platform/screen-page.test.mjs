/**
 * Sharing the screen and devices, and the AI's own mouse, through the running app: the buttons are in the chat, nothing is
 * shared until one is pressed, the AI is told what is on the screen (a stand-in Xvfb desktop with xterm on it) and what the
 * devices give (Chrome's pretend microphone and camera), and the AI's mouse waits for a yes. Needs Chrome or Chromium; most
 * of it also Xvfb and xterm.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { Browser } from './browser.mjs';
import { startServer, browserSkip, tempDir, removeDir } from './helpers.mjs';

const skip = browserSkip();
const noScreen = skip || (['Xvfb', 'xterm'].every((p) => spawnSync('sh', ['-c', `command -v ${p}`]).status === 0) ? false : 'Xvfb and xterm are not installed');
let off, on, browser, dirs = [], desk, term;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what) { for (let i = 0; i < 80; i++) { if (await fn()) return; await sleep(100); } assert.fail(`never happened: ${what}`); }
const post = (srv, p, body = {}) => fetch(srv.url + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

before(async () => {
  if (skip) return;
  dirs = [tempDir('nc-screen-'), tempDir('nc-screen-')];
  off = await startServer({ dataDir: dirs[0], env: { NEUROCLAW_SHARE: '0' } });
  if (!noScreen) {
    desk = spawn('Xvfb', ['-displayfd', '3', '-screen', '0', '1024x768x24', '-nolisten', 'tcp', '-noreset'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe'] });
    const DISPLAY = await new Promise((r) => desk.stdio[3].once('data', (b) => r(`:${String(b).trim()}`)));
    term = spawn('xterm', ['-T', 'My shopping list', '-e', 'sleep', '600'], { env: { ...process.env, DISPLAY }, stdio: 'ignore' });
    on = await startServer({ dataDir: dirs[1], env: { DISPLAY, WAYLAND_DISPLAY: '', NEUROCLAW_AI_SECOND_MOUSE: undefined } });
    on.display = DISPLAY;
  }
  browser = await Browser.launch({ extraArgs: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
});
after(async () => { await browser?.close(); await off?.stop(); await on?.stop(); term?.kill(); desk?.kill(); for (const d of dirs) removeDir(d); });

test('NEUROCLAW_SHARE=0: no buttons, a page that says so, and nothing starts', { skip }, async () => {
  assert.equal((await post(off, '/api/live-screen/start')).status, 409);
  assert.equal((await post(off, '/api/share/start', { device: 'computer' })).status, 409);
  const pg = await browser.newPage();
  await pg.goto(off.url + '/');
  await sleep(500);
  assert.equal(await pg.eval(`document.getElementById('share-screen-btn').hidden && document.getElementById('share-devices-btn').hidden`), true);
  await pg.goto(off.url + '/screen');
  await until(() => pg.eval(`!document.getElementById('ls-off').hidden && document.getElementById('sd-section').hidden`), 'the page says it is off');
});

test('the button shares the screen, and stops', { skip: noScreen }, async () => {
  const pg = await browser.newPage();
  await pg.goto(on.url + '/');
  await until(() => pg.eval(`!document.getElementById('share-screen-btn').hidden`), 'the button is there');
  await pg.eval(`document.getElementById('share-screen-btn').click()`);
  await until(() => pg.eval(`document.getElementById('share-screen-btn').textContent === 'Stop sharing'`), 'it is sharing');
  assert.equal(await pg.eval(`document.getElementById('share-screen-btn').offsetWidth > 0 && document.getElementById('plus-panel').hidden`), true, 'while it shares, the button to stop is in sight');
  await until(async () => (await (await fetch(on.url + '/api/live-screen')).json()).aiGets.includes('My shopping list'), 'the AI would be told what is open');
  const pic = await fetch(on.url + '/api/live-screen/picture');
  assert.equal(pic.headers.get('content-type'), 'image/png');
  await pg.eval(`document.getElementById('share-screen-btn').click()`);
  await until(() => pg.eval(`document.getElementById('share-screen-btn').textContent === 'Share screen'`), 'it stopped');
  await until(() => pg.eval(`!!document.getElementById('share-screen-btn').closest('#plus-tools')`), 'it is a tool behind + again');
  assert.equal((await fetch(on.url + '/api/live-screen/picture')).status, 404);
  assert.equal((await post(on, '/api/live-screen/frame', { picture: '/9j/AAAAAAAA' })).status, 409);
});

test('microphone, camera and what is plugged in are shared from the chat, and stop', { skip: noScreen }, async () => {
  const pg = await browser.newPage();
  await pg.goto(on.url + '/');
  const get = async () => (await fetch(on.url + '/api/share')).json();
  assert.equal((await get()).aiGets, '', 'nothing before a button is pressed');
  await until(() => pg.eval(`!document.getElementById('share-devices-btn').hidden`), 'the button is there');
  await pg.eval(`document.getElementById('share-devices-btn').click()`);
  assert.equal(await pg.eval(`document.getElementById('share-devices-panel').hidden`), false);
  for (const d of ['microphone', 'camera', 'computer']) {
    await pg.eval(`document.querySelector('[data-device=${d}]').click()`);
    await until(async () => (await get()).devices[d].on, `${d} is on`);
  }
  // Chrome's pretend microphone beeps, and its pretend camera is a green picture with a moving dial.
  await until(async () => /Microphone: sound in[\s\S]*Camera: the picture is[^.]*mostly/.test((await get()).aiGets), 'the AI would be told what they give');
  await until(() => pg.eval(`document.querySelector('#share-devices-panel .ns-pic').naturalWidth > 0`), 'the camera shows');
  assert.equal(await pg.eval(`document.getElementById('share-devices-btn').textContent`), 'Devices on');
  await pg.eval(`document.querySelector('#share-devices-panel .ns-all').click()`);
  await until(async () => (await get()).aiGets === '', 'all of it stopped');
  assert.equal((await fetch(on.url + '/api/share/camera')).status, 404);
});

test('share everything turns on the screen and every device there is', { skip: noScreen }, async () => {
  const pg = await browser.newPage();
  await pg.goto(on.url + '/screen');
  await until(() => pg.eval(`!document.getElementById('sd-section').hidden && !!document.querySelector('#sd-rows .ns-all')`), 'the list is there');
  await pg.eval(`document.querySelector('#sd-rows .ns-all').click()`);
  await until(async () => (await (await fetch(on.url + '/api/live-screen')).json()).sharing, 'the screen');
  await until(async () => { const { devices } = await (await fetch(on.url + '/api/share')).json(); return ['microphone', 'camera', 'computer'].every((d) => devices[d].on); }, 'the devices');
  await until(() => pg.eval(`!document.querySelector('#sd-rows .ns-all').disabled`), 'it is done');
  await pg.eval(`document.querySelector('#sd-rows .ns-all').click()`);
  await until(async () => !(await (await fetch(on.url + '/api/live-screen')).json()).sharing && (await (await fetch(on.url + '/api/share')).json()).aiGets === '', 'all of it stopped');
});

test('stop sharing everything stops what the page wrongly thinks is off, and a late answer changes nothing', { skip: noScreen }, async () => {
  const pg = await browser.newPage();
  await pg.goto(on.url + '/screen');
  await until(() => pg.eval(`!!document.querySelector('#sd-rows .ns-all')`), 'the list is there');
  for (const device of ['microphone', 'computer']) await post(on, '/api/share/start', { device, page: true });
  await post(on, '/api/live-screen/start');
  // Every look at the devices says that the microphone is off, as an old answer would.
  await pg.eval(`(() => { const real = window.fetch; window.fetch = async (u, o) => { const r = await real(u, o); if (String(u) !== '/api/share' || (o && o.method)) return r; const j = await r.json(); j.devices.microphone.on = false; return new Response(JSON.stringify(j)); }; })()`);
  await pg.eval(`document.dispatchEvent(new Event('visibilitychange'))`);
  await until(() => pg.eval(`document.querySelector('[data-device=computer]').textContent === 'Stop' && document.querySelector('[data-device=microphone]').textContent === 'Share'`), 'the page is wrong about the microphone');
  await pg.eval(`document.querySelector('#sd-rows .ns-all').click()`);
  await until(async () => !(await (await fetch(on.url + '/api/live-screen')).json()).sharing, 'the screen stopped');
  await until(() => pg.eval(`!document.querySelector('#sd-rows .ns-all').disabled`), 'it is done');
  const { devices } = await (await fetch(on.url + '/api/share')).json();
  assert.deepEqual(Object.keys(devices).filter((d) => devices[d].on), []);
  // A look that was sent before a press and answered after it.
  await pg.eval(`(() => { const real = window.fetch; window.fetch = (u, o) => { const r = real(u, o); return String(u) === '/api/share' && !(o && o.method) ? r.then((x) => new Promise((ok) => setTimeout(() => ok(x), 1500))) : r; }; document.dispatchEvent(new Event('visibilitychange')); setTimeout(() => document.querySelector('[data-device=computer]').click(), 200); })()`);
  await until(() => pg.eval(`document.querySelector('[data-device=computer]').textContent === 'Stop'`), 'it is shared');
  await sleep(1600);
  assert.equal(await pg.eval(`document.querySelector('[data-device=computer]').textContent`), 'Stop');
  await post(on, '/api/share/stop');
});

test('answer by itself: off until pressed, then a change goes to the AI and its answer lands in the chat; a message ends it', { skip: noScreen }, async () => {
  const pg = await browser.newPage();
  await pg.goto(on.url + '/');
  await until(() => pg.eval(`!document.getElementById('share-screen-btn').hidden`), 'the buttons are there');
  // Kimi is not in the tests: the page's own request for an answer is answered here.
  await pg.eval(`(() => { window.asked = []; window.stopped = 0; const real = window.fetch; window.fetch = (u, o) => {
    if (String(u) === '/api/live-stream/answer') { const b = JSON.parse(o.body); window.asked.push(b); return new Promise((r) => { window.answer = (d) => r(new Response(JSON.stringify(d))); }); }
    if (String(u) === '/api/chat/stop') { window.stopped++; window.answer({ quiet: true, stopped: true, last: 0 }); return Promise.resolve(new Response('{}')); }
    if (String(u) === '/api/chat') return Promise.resolve(new Response(JSON.stringify({ response: 'to your message' })));
    return real(u, o); }; })()`);
  await pg.eval(`document.getElementById('share-screen-btn').click()`);
  await until(async () => (await (await fetch(on.url + '/api/live-screen')).json()).aiGets.includes('My shopping list'), 'the screen is shared');
  const second = spawn('xterm', ['-T', 'Before it was on', '-e', 'sleep', '60'], { env: { ...process.env, DISPLAY: on.display }, stdio: 'ignore' });
  let third;
  try {
    const stream = async () => (await fetch(on.url + '/api/live-stream')).json();
    await until(async () => (await stream()).events.some((e) => e.text.includes('Before it was on')), 'the stream has it');
    await sleep(2500);
    assert.equal(await pg.eval('window.asked.length'), 0, 'off: the AI is not asked');
    await pg.eval(`document.getElementById('live-answer-btn').click()`);
    await until(() => pg.eval(`document.getElementById('live-answer-btn').textContent === 'Switch off'`), 'it is on');
    await sleep(2500);
    assert.equal(await pg.eval('window.asked.length'), 0, 'what came before is not news');
    third = spawn('xterm', ['-T', 'Now', '-e', 'sleep', '60'], { env: { ...process.env, DISPLAY: on.display }, stdio: 'ignore' });
    await until(() => pg.eval('window.asked.length === 1'), 'the AI is asked by itself');
    await pg.eval(`window.answer({ response: 'You opened something.', about: ['Screen: opened Now'], last: ${(await stream()).last} })`);
    await until(() => pg.eval(`document.getElementById('chat-container').textContent.includes('You opened something.') && document.querySelector('.nc-live-why').textContent.includes('opened Now')`), 'the answer and its reason are in the chat');
    // A message while it writes by itself: the person goes first. (15 s between two answers.)
    await sleep(14000);
    third.kill();
    await until(() => pg.eval('window.asked.length === 2'), 'it is asked again');
    await pg.eval(`(() => { const i = document.getElementById('input'); i.value = 'hello'; document.getElementById('send-btn').click(); })()`);
    await until(() => pg.eval(`window.stopped === 1 && document.getElementById('chat-container').textContent.includes('to your message')`), 'the message ended it and was answered');
  } finally { second.kill(); third?.kill(); }
  // Without the model the engine says so, and there is nothing to answer when nothing changed.
  const r = await post(on, '/api/live-stream/answer', { after: 0, history: [] });
  assert.equal(r.status, 503);
  assert.deepEqual(Object.keys(await (await post(on, '/api/live-stream/answer', { after: 1e9 })).json()).sort(), ['last', 'quiet']);
  await post(on, '/api/live-screen/stop');
  assert.deepEqual((await (await fetch(on.url + '/api/live-stream')).json()).events, [], 'nothing of a share is kept');
});

test('the AI\'s mouse: off, then switched on, then every step waits for a yes; looking does not', { skip: noScreen }, async () => {
  const chat = async (message) => (await post(on, '/api/chat', { message })).text();
  const state = async () => (await fetch(on.url + '/api/ai-mouse')).json();
  const command = 'ai-mouse launch xterm -T Mine -e sleep 60';
  assert.match(await chat(command), /are off/);
  const pg = await browser.newPage();
  await pg.goto(on.url + '/screen');
  await until(() => pg.eval(`!document.getElementById('am-go').hidden`), 'the switch is there');
  await pg.eval(`document.getElementById('am-go').click()`);
  await until(async () => (await state()).enabled, 'it is on');
  await until(() => pg.eval(`!document.getElementById('am-missing').hidden && document.getElementById('am-list').textContent.includes('app.launch')`), 'the page says what is still not allowed');
  for (const [capability, level] of [['app.launch', 'execute'], ['mouse.control', 'interact'], ['keyboard.control', 'interact'], ['screen.observe', 'observe'], ['window.manage', 'interact']]) await post(on, '/api/access/capability', { capability, level });
  assert.deepEqual((await state()).missing, []);
  assert.match(await chat(command), /Waiting for your permission/);
  assert.deepEqual((await state()).programs, [], 'nothing started before the yes');
  const waiting = (await (await fetch(on.url + '/api/safety')).json()).approvals.filter((a) => a.toolId === 'multi-input' && a.status === 'pending');
  assert.equal(waiting.length, 1);
  assert.match(await chat('ai-mouse status'), /mouse and keyboard of its own/);
  const yes = await post(on, `/api/safety/approvals/${waiting[0].id}/approve`);
  const answer = await yes.text();
  assert.equal(yes.status, 200, answer);
  assert.deepEqual((await state()).programs, ['xterm'], `the yes started it: ${answer}`);
  assert.match(await chat('ai-mouse look'), /Mine/);
  await pg.eval(`document.getElementById('am-go').click()`);
  await until(async () => { const s = await state(); return !s.enabled && !s.programs.length; }, 'off closes what it opened');
});
