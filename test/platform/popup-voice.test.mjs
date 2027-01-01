/**
 * The popup's search actions, its editable database (popup and low Neurons only) and the voice net skill that wakes it.
 * The voice here is synthetic (fake-voice.mjs): it checks the net and the plumbing, not accuracy on a real person.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { api, browserSkip, dist, ensureBuilt, removeDir, ROOT, startServer, tempDir } from './helpers.mjs';
import { Browser } from './browser.mjs';
import { pcm, PHRASES, say } from './fake-voice.mjs';

ensureBuilt();
const core = (n) => dist(`models && skills/core/${n}`);
const { PopupDatabase, databaseApplies, fit } = await import(core('popup-database.js'));
const V = await import(core('voice-net.js'));
const A = await import(dist('interface/popup-actions.js'));
const { micCommand } = await import(dist('interface/voice-skill.js'));
const L = await import(new URL(`file://${path.join(ROOT, 'scripts', 'desktop-launcher.mjs')}`).href);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const skip = browserSkip();

const home = tempDir('nc-home-'); const micDir = tempDir('nc-mic-'); const share = tempDir('nc-share-');
let srv; let browser;
const play = (phrase, seed) => { const f = path.join(micDir, 'play.pcm'); writeFileSync(`${f}.tmp`, pcm(say(phrase, seed, { pad: 0.7 }))); renameSync(`${f}.tmp`, f); };
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return v; await sleep(100); } };

before(async () => {
  mkdirSync(path.join(home, 'scripts'));
  for (const s of ['popup', 'desktop-launcher']) writeFileSync(path.join(home, 'scripts', `${s}.mjs`), `import { appendFileSync } from 'node:fs'; appendFileSync(${JSON.stringify(path.join(home, 'opened.txt'))}, ${JSON.stringify(s)} + ' ' + process.argv.slice(2).join(' ') + '\\n');\n`);
  mkdirSync(path.join(share, 'applications'));
  writeFileSync(path.join(share, 'applications', 'paint.desktop'), `[Desktop Entry]\nType=Application\nName=Paint Box\nComment=Draw things\nExec=${process.execPath} -e "require('fs').writeFileSync(process.argv[1],'ran')" ${path.join(home, 'paint-ran')} %U\n`);
  srv = await startServer({ env: { NEUROCLAW_OPEN_MODEL: 'off', NEUROCLAW_APP_HOME: home, XDG_DATA_DIRS: share, XDG_DATA_HOME: path.join(share, 'none'), NEUROCLAW_SEARXNG_URL: 'http://127.0.0.1:9', NEUROCLAW_MIC_COMMAND: JSON.stringify([process.execPath, path.join(ROOT, 'test', 'platform', 'fake-mic.mjs'), micDir]) } });
  mkdirSync(path.join(srv.cwd, 'wiki'), { recursive: true }); writeFileSync(path.join(srv.cwd, 'wiki', 'Neuron-Mesh.md'), '# Neuron mesh\n\nHow the neurons are wired.\n');
  if (!skip) browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); for (const d of [home, micDir, share, srv?.dataDir, srv?.cwd]) if (d) removeDir(d); });

test('the database answers the same question asked another way, and never a different one', () => {
  const dir = tempDir('nc-db-'); const db = new PopupDatabase(() => path.join(dir, 'db.json'));
  try {
    const e = db.save({ asks: ['What is the wifi password?', 'internet code'], answer: 'blue-otter-42' });
    db.save({ asks: ['open the garage'], answer: 'Code 1111.' });
    for (const q of ['what is the wifi password', "What's my WiFi password?", 'wifi password', 'wifi pasword', 'Internet code!']) assert.equal(db.answer(q)?.id, e.id, q);
    for (const q of ['close the garage', 'do not open the garage', 'who has the wifi password', 'wifi', 'what is the', '', 'wifi password for the office']) assert.equal(db.answer(q), null, q);
    assert.equal(db.save({ id: e.id, asks: ['wifi password'], answer: 'red-fox-7' }).answer, 'red-fox-7');
    assert.equal(db.answer('wifi password').answer, 'red-fox-7');
    assert.throws(() => db.save({ asks: ['Wifi password?'], answer: 'x' }), /already answers/);
    assert.throws(() => db.save({ asks: ['  '], answer: 'x' }), /question/);
    assert.throws(() => db.save({ asks: ['a b'], answer: '' }), /answer/);
    assert.equal(db.remove(e.id), true); assert.equal(db.answer('wifi password'), null);
    writeFileSync(path.join(dir, 'db.json'), '{ broken'); assert.deepEqual(db.list(), []);
  } finally { removeDir(dir); }
});

test('the database is for the popup and low Neurons only', () => {
  assert.equal(databaseApplies({ popup: true }, 50), true);
  assert.equal(databaseApplies({ popup: true, neurons: 100 }, 50), true);
  assert.equal(databaseApplies({ neurons: 20 }, 50), true);
  for (const neurons of [50, 80, null, undefined, 'x']) assert.equal(databaseApplies({ neurons }, 50), false, String(neurons));
  assert.ok(fit('set', 'Open settings') > 0); assert.equal(fit('xyz', 'Open settings'), 0);
});

const hear = (samples) => { const out = []; new V.Segmenter((u) => out.push(V.soundPrint(u))).push(samples); return out; };
test('the voice net learns phrases from 3 recordings each, and leaves other talk alone', { timeout: 60_000 }, async () => {
  const taught = ['hey assistant', 'ai', 'agent', 'open settings'];
  const phrases = taught.map((p, k) => ({ id: p, prints: [0, 1, 2].map((i) => hear(say(p, k * 100 + i))[0]) }));
  assert.equal(await V.train(phrases.map((p) => ({ ...p, prints: p.prints.slice(0, 2) }))), null, 'two recordings are not enough');
  const net = await V.train(phrases);
  let right = 0; let wrong = 0; let talk = 0; const N = 15;
  for (const p of Object.keys(PHRASES)) for (let i = 0; i < N; i++) {
    const [u] = hear(say(p, 50_000 + i * 13));
    const id = V.recognise(net, phrases, u).id;
    if (taught.includes(p)) { if (id === p) right++; else if (id) wrong++; }
    else if (p !== 'hey sister' && id) talk++; // nearly the same sounds as "hey assistant": see the next test
  }
  assert.ok(right >= taught.length * N * 0.93, `heard ${right} of ${taught.length * N}`);
  assert.equal(wrong, 0); assert.equal(talk, 0, 'talk that is no phrase');
  assert.deepEqual(hear(new Float32Array(32_000)), [], 'silence is nothing');
});

test('"I did not say that" teaches it a sound-alike', { timeout: 60_000 }, async () => {
  const o = { noise: 0.01 };
  const phrases = ['hey assistant', 'ai', 'agent', 'open settings', 'wifi password'].map((p, k) => ({ id: p, prints: [0, 1, 2].map((i) => hear(say(p, 5000 + k * 100 + i, o))[0]) }));
  const count = (net, others, p) => { let n = 0; for (let i = 0; i < 20; i++) if (V.recognise(net, phrases, hear(say(p, 905_000 + i * 7, o))[0], others).id === 'hey assistant') n++; return n; };
  const others = [0, 1, 2].map((i) => hear(say('hey sister', 900 + i, o))[0]);
  const before = count(await V.train(phrases), [], 'hey sister');
  const net = await V.train(phrases, others);
  const now = count(net, others, 'hey sister');
  assert.ok(before > 5 && now <= 2, `sound-alike woke it ${before} of 20 times before, ${now} after`);
  assert.ok(count(net, others, 'hey assistant') >= 17, 'the real phrase still works');
});

test('apps are read from their own .desktop files, without a shell', () => {
  assert.deepEqual(A.execArgv('firefox --new "a b;$(x)" %u'), ['firefox', '--new', 'a b;$(x)']);
  assert.deepEqual(A.execArgv('env X=1 app 100%% %F'), ['env', 'X=1', 'app', '100%']);
  assert.equal(A.execArgv('app "open'), null);
  const entry = (x) => A.readDesktopFile('x.desktop', `[Desktop Entry]\nType=Application\nName=X\nExec=x\n${x}\n\n[Desktop Action new]\nName=New\nExec=y\n`);
  assert.deepEqual(entry('').argv, ['x']);
  for (const hidden of ['NoDisplay=true', 'Hidden=true', 'Terminal=true']) assert.equal(entry(hidden), null, hidden);
});

test('the launcher reads a note once, and only for the app\'s own pages', () => {
  const dir = tempDir('nc-ask-'); const put = (v) => writeFileSync(path.join(dir, 'launcher-ask.json'), JSON.stringify(v));
  try {
    put({ page: '/settings', at: Date.now() }); assert.deepEqual(L.takeAsk(dir), { page: '/settings' }); assert.equal(L.takeAsk(dir), null);
    put({ popup: true, at: Date.now() }); assert.deepEqual(L.takeAsk(dir), { popup: true });
    put({ popup: true, voice: true, at: Date.now() }); assert.deepEqual(L.takeAsk(dir), { popup: true, voice: true });
    put({ page: '/settings', at: Date.now() - 120_000 }); assert.equal(L.takeAsk(dir), null);
    for (const page of ['//evil.example', 'https://evil.example', 5]) { put({ page, at: Date.now() }); assert.equal(L.takeAsk(dir), null, String(page)); }
  } finally { removeDir(dir); }
});

test('the recorder is the system\'s own, or the one named', () => {
  assert.deepEqual(micCommand({ NEUROCLAW_MIC_COMMAND: '["rec","-"]' }), ['rec', '-']);
  assert.equal(micCommand({ NEUROCLAW_MIC_COMMAND: 'rec -' }), null);
  assert.equal(micCommand({ PATH: '/nowhere' }), null);
});

test('over the server: edit the database, ask from the popup, ask with low and normal Neurons', { timeout: 90_000 }, async () => {
  const made = await api(srv.url, '/api/popup/database', { method: 'POST', body: { asks: ['When is trash day?'], answer: 'Tuesday, before 7.' } });
  assert.equal(made.status, 200); const id = made.json.entries[0].id;
  const chat = (body) => api(srv.url, '/api/chat', { method: 'POST', body: { message: 'when is trash day', ...body } });
  const popup = await chat({ popup: true });
  assert.equal(popup.json.response, 'Tuesday, before 7.'); assert.equal(popup.json.details.madeBy.writer, 'database');
  assert.equal((await chat({ neurons: 10 })).json.response, 'Tuesday, before 7.');
  for (const body of [{}, { neurons: 50 }, { neurons: 90 }]) assert.notEqual((await chat(body)).json.response, 'Tuesday, before 7.', JSON.stringify(body));
  assert.equal((await api(srv.url, '/api/popup/database', { method: 'POST', body: { lowNeurons: 5 } })).json.lowNeurons, 5);
  assert.notEqual((await chat({ neurons: 10 })).json.response, 'Tuesday, before 7.');
  await api(srv.url, '/api/popup/database', { method: 'POST', body: { lowNeurons: 50 } });
  const items = (await api(srv.url, '/api/popup/search?q=trash')).json.items;
  assert.equal(items[0].id, `entry:${id}`);
  assert.equal((await api(srv.url, '/api/popup/run', { method: 'POST', body: { id: `entry:${id}` } })).json.say, 'Tuesday, before 7.');
  assert.equal((await api(srv.url, '/api/popup/database', { method: 'POST', body: { asks: [], answer: 'x' } })).status, 400);
});

test('over the server: search actions open pages and apps, and nothing outside the list', async () => {
  const run = (id, q = '') => api(srv.url, '/api/popup/run', { method: 'POST', body: { id, q } }).then((r) => r.json);
  const ids = async (q) => (await api(srv.url, `/api/popup/search?q=${encodeURIComponent(q)}`)).json.items.map((i) => i.id);
  assert.ok((await ids('settings')).includes('page:/settings')); assert.equal((await ids('open paint'))[0], 'app:paint.desktop');
  assert.deepEqual(await run('page:/settings'), { close: true });
  await until(() => existsSync(path.join(home, 'opened.txt')));
  assert.match(readFileSync(path.join(home, 'opened.txt'), 'utf8'), /desktop-launcher --port/);
  assert.equal(JSON.parse(readFileSync(path.join(srv.dataDir, 'launcher-ask.json'), 'utf8')).page, '/settings');
  assert.deepEqual(await run('app:paint.desktop'), { close: true });
  assert.ok(await until(() => existsSync(path.join(home, 'paint-ran'))), 'the app ran');
  for (const bad of ['page:/etc/passwd', 'page:https://evil.example', 'app:../../x.desktop', 'app:rm -rf', 'entry:nope', 'shell:ls', '']) assert.ok((await run(bad)).error, bad);
  assert.ok((await run('search:wiki', 'neuron')).items?.length, 'wiki pages are found');
  assert.match((await run('search:web', 'cats')).say, /SearXNG/);
});

test('over the server: taught by voice, a wake phrase puts only the line up; off means the microphone is closed', { timeout: 90_000 }, async () => {
  const v = (body) => api(srv.url, '/api/voice-skill', body ? { method: 'POST', body } : {});
  await api(srv.url, '/api/popup/database', { method: 'POST', body: { asks: ['wifi password'], answer: 'blue-otter-42' } });
  assert.equal((await v()).json.on, false); assert.equal((await v()).json.listening, false, 'off to begin with');
  assert.deepEqual((await v({ start: true })).json, { started: false }, 'nothing taught yet: nothing to listen for');
  assert.equal((await v()).json.on, false);
  const teach = async (phrase, does, seed) => { const t = v({ teach: phrase, does }); await sleep(500); play(phrase, seed); return t; };
  for (let i = 0; i < 3; i++) { const r = await teach('hey assistant', 'wake', i); assert.equal(r.status, 200, r.text); }
  for (let i = 0; i < 3; i++) assert.equal((await teach('open settings', 'page:/settings', 40 + i)).status, 200);
  const st = (await v()).json;
  assert.deepEqual(st.phrases.map((p) => [p.say, p.ready]), [['hey assistant', true], ['open settings', true]]);
  // Words it types: a word, one that asks, one that takes the last word out.
  for (const [w, does, seed] of [['wifi password', 'type', 60], ['nothing', 'send', 70], ['banana', 'undo', 80]]) for (let i = 0; i < 3; i++) assert.equal((await teach(w, does, seed + i)).status, 200);
  assert.equal(st.listening, false, 'the microphone closes after a recording');
  assert.equal((await v({ on: true })).json.listening, true);
  const opened = () => (existsSync(path.join(home, 'opened.txt')) ? readFileSync(path.join(home, 'opened.txt'), 'utf8').split('\n').filter((l) => l === 'popup --voice').length : 0);
  await sleep(500); play('good morning', 7); await until(async () => (await v()).json.lastSound);
  assert.equal((await v()).json.lastSound.known, false); assert.equal(opened(), 0, 'other talk does not open it');
  play('hey assistant', 777);
  assert.equal(await until(() => opened()), 1); assert.equal((await v()).json.last.say, 'hey assistant');
  assert.doesNotMatch(JSON.stringify(st), /prints/, 'sound prints are not handed out');
  if (!skip) {
    // The popup is open now: a taught phrase runs its action there.
    const pg = await browser.newPage();
    try {
      await pg.emulate({ width: 360, height: 300, mobile: false, scale: 2 }); await pg.goto(`${srv.url}/pill`);
      await pg.waitFor('document.getElementById("ask")'); await sleep(900);
      if (process.env.SHOTS) await pg.screenshot(path.join(process.env.SHOTS, 'woken.png'));
      const box = 'document.getElementById("ask").value';
      play('wifi password', 901); await pg.waitFor(`${box} === 'wifi password'`);
      if (process.env.SHOTS) { await sleep(400); await pg.screenshot(path.join(process.env.SHOTS, 'typed-by-voice.png')); }
      await sleep(900); play('wifi password', 902); await pg.waitFor(`${box} === 'wifi password wifi password'`);
      await sleep(900); play('banana', 903); await pg.waitFor(`${box} === 'wifi password'`);
      await sleep(900); play('nothing', 904); await pg.waitFor('document.getElementById("say").textContent', 20_000);
      assert.equal(await pg.eval('document.getElementById("say").textContent'), 'blue-otter-42', 'asked by voice, answered');
      assert.equal(await pg.eval('document.querySelector("#log .me").textContent'), 'wifi password');
      await sleep(900); play('open settings', 888);
      await pg.waitFor('document.getElementById("stage").classList.contains("bye")', 10_000);
      assert.deepEqual(pg.errors, []);
    } finally { await pg.close(); }
  }
  if (!skip) {
    // Woken by voice the page runs unseen: the answer is always said, whatever the popup's read-aloud switch is.
    const pg = await browser.newPage();
    try {
      await pg.goto(`${srv.url}/pill?voice=1`);
      await pg.eval(`window.sent = []; window.told = []; window.ncWindow = (w) => { told.push(w); }; const f0 = window.fetch; window.fetch = (u, o) => { if (o && o.body) sent.push([String(u), JSON.parse(o.body)]); return f0(u, o); }; true`);
      await sleep(900); play('wifi password', 911); await pg.waitFor('document.getElementById("ask").value === "wifi password"');
      await sleep(900); play('nothing', 912); await pg.waitFor('sent.some((s) => s[0] === "/api/voices/say")', 20_000);
      const sent = await pg.eval('sent');
      assert.equal(sent.find((s) => s[0] === '/api/chat')[1].voice, true);
      assert.deepEqual(sent.find((s) => s[0] === '/api/voices/say')[1], { text: 'blue-otter-42' });
      // The rim: orange while the person talked, then green for the answer; and still no box on the screen.
      await pg.waitFor('told.some((t) => /^rim.ai=[0-9]{5,}$/.test(t))', 20_000);
      const told = await pg.eval('told'), who = (n) => told.findIndex((t) => t.startsWith(`rim?${n}=`) && /[1-9]/.test(t));
      assert.ok(who('me') >= 0 && who('me') < who('ai'), JSON.stringify(told));
      assert.equal(told.some((t) => t.startsWith('shape')), false);
      assert.equal(await pg.eval('document.getElementById("stage").classList.contains("away")'), true, 'nothing typed, nothing shown');
    } finally { await pg.close(); }
  }
  // Started by hand, with no wake phrase: from the chat page or the menu bar icon it brings the rim up, in the popup it takes over there.
  await v({ on: false });
  const before = opened();
  assert.deepEqual((await v({ start: true })).json, { started: true }); assert.equal((await v()).json.listening, true);
  assert.ok(await until(() => opened() === before + 1));
  await v({ on: false });
  if (!skip) {
    const pg = await browser.newPage();
    try {
      await pg.goto(`${srv.url}/pill?box=1`); await sleep(300);
      await pg.click('#more'); await pg.eval(`[...document.querySelectorAll('#list button')].find((b) => /^Start voice/.test(b.textContent)).click(); true`);
      await pg.waitFor('document.getElementById("stage").classList.contains("away")');
      assert.equal(opened(), before + 1, 'no second popup');
      await sleep(900); play('wifi password', 921); await pg.waitFor('document.getElementById("ask").value === "wifi password"');
      assert.equal(await pg.eval('document.getElementById("stage").classList.contains("away")'), true);
      assert.deepEqual(pg.errors, []);
    } finally { await pg.close(); }
  }
  assert.equal((await v()).json.look, true, 'it looks around unless told not to');
  assert.equal((await v({ look: false })).json.look, false); assert.equal((await v()).json.looked.at, null);
  assert.equal((await api(srv.url, '/api/voice-skill/picture')).status, 404);
  assert.equal((await v({ on: false })).json.listening, false);
  assert.equal((await v({ teach: 'x', does: 'rm -rf /' })).status, 400);
});

test('in the popup: nothing until a key is pressed, then only the box; the + lists actions, arrows pick, Escape goes back', { skip, timeout: 60_000 }, async () => {
  for (const e of (await api(srv.url, '/api/popup/database')).json.entries) await api(srv.url, `/api/popup/database?id=${e.id}`, { method: 'DELETE' });
  await api(srv.url, '/api/popup/database', { method: 'POST', body: { asks: ['wifi password'], answer: '<b>blue-otter-42</b>' } });
  const pg = await browser.newPage();
  const key = (k) => pg.eval(`document.getElementById('ask').dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', bubbles: true, cancelable: true })); true`);
  try {
    await pg.emulate({ width: 360, height: 300, mobile: false, scale: 2 }); await pg.goto(`${srv.url}/pill`);
    const see = '[...document.querySelectorAll("#stage > *")].filter((e) => e.offsetHeight && !document.getElementById("stage").classList.contains("away")).map((e) => e.id)';
    await pg.eval('document.hasFocus = () => true; true');
    assert.deepEqual(await pg.eval(see), []);
    await sleep(800); await key('Shift'); assert.deepEqual(await pg.eval(see), [], 'a key that writes nothing');
    await key('h'); assert.deepEqual(await pg.eval(see), ['row'], 'the box and nothing around it');
    if (process.env.SHOTS) { await sleep(700); await pg.screenshot(path.join(process.env.SHOTS, 'popup-idle.png')); }
    const typed = (t) => pg.eval(`(() => { const a = document.getElementById('ask'); a.value = ${JSON.stringify(t)}; a.dispatchEvent(new Event('input')); return true; })()`);
    await typed('wif'); await sleep(300); assert.deepEqual(await pg.eval(see), ['row'], 'typing opens no list');
    await pg.click('#more'); await pg.waitFor('document.querySelectorAll("#list button").length > 1');
    if (process.env.SHOTS) await pg.screenshot(path.join(process.env.SHOTS, 'popup-list.png'));
    assert.equal(await pg.eval(`(() => { const r = document.getElementById('list').getBoundingClientRect(), a = document.getElementById('ask').getBoundingClientRect(); return r.bottom <= 300 && a.top >= 0 && r.left >= 0 && r.right <= 360; })()`), true, 'inside the window');
    assert.equal(await pg.eval('document.querySelector("#list [aria-selected=true]")'), null, 'nothing picked until asked');
    await key('ArrowDown'); assert.equal(await pg.eval('document.querySelector("#list [aria-selected=true] .t").textContent'), 'wifi password');
    await key('Enter'); await pg.waitFor('document.getElementById("say").textContent');
    assert.equal(await pg.eval('document.getElementById("say").textContent'), '<b>blue-otter-42</b>', 'shown as text');
    if (process.env.SHOTS) await pg.screenshot(path.join(process.env.SHOTS, 'popup-answer.png'));
    await key('Escape'); assert.equal(await pg.eval('document.getElementById("say").textContent + document.getElementById("ask").value'), '');
    assert.equal(await pg.eval('document.getElementById("stage").classList.contains("bye")'), false);
    // Enter with nothing picked asks; the database answers without the AI.
    await pg.eval(`document.getElementById('ask').value = 'What is the wifi password?'; true`); await key('Enter');
    await pg.waitFor('document.getElementById("say").textContent', 20_000);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('the database page adds, edits and deletes entries', { skip, timeout: 60_000 }, async () => {
  const pg = await browser.newPage();
  const list = async () => (await api(srv.url, '/api/popup/database')).json.entries;
  try {
    await pg.emulate({ width: 1100, height: 1000, mobile: false, scale: 2 }); await pg.goto(`${srv.url}/popup-database`);
    await pg.waitFor('document.querySelectorAll("#wakes .item").length >= 3 && document.querySelector("#entries .item")');
    await pg.eval(`document.getElementById('ask').value = 'gate code\\ncode for the gate'; document.getElementById('answer').value = '9921'; document.getElementById('add').click(); true`);
    await until(async () => (await list()).some((e) => e.answer === '9921'));
    const e = (await list()).find((x) => x.answer === '9921'); assert.deepEqual(e.asks, ['gate code', 'code for the gate']);
    await pg.waitFor(`document.querySelector('[data-id="${e.id}"]')`);
    if (process.env.SHOTS) await pg.screenshot(path.join(process.env.SHOTS, 'database-page.png'));
    await pg.eval(`(() => { const i = document.querySelector('[data-id="${e.id}"]'); i.querySelectorAll('textarea')[1].value = '1234'; i.querySelectorAll('button')[0].click(); return true; })()`);
    assert.ok(await until(async () => (await list()).find((x) => x.id === e.id).answer === '1234'), 'edited');
    await pg.waitFor(`document.querySelector('[data-id="${e.id}"] textarea:nth-of-type(1)')`);
    await pg.eval(`document.querySelector('[data-id="${e.id}"]').querySelectorAll('button')[1].click(); true`);
    assert.ok(await until(async () => !(await list()).some((x) => x.id === e.id)), 'deleted');
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('asked for by hand, the popup command closes a voice line the app window opened', { skip: process.platform !== 'linux' && 'Linux only' }, async () => {
  const dir = tempDir('nc-close-'); const start = (page) => spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)', '--', '--page', page, '--screen-line'], { stdio: 'ignore' });
  const line = start('/pill?voice=1'), other = start('/pill'); await sleep(300);
  try {
    spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'popup.mjs'), '--close'], { env: { ...process.env, CORONA_DATA_DIR: dir } });
    assert.ok(await until(() => line.signalCode === 'SIGTERM')); assert.equal(other.signalCode, null, 'nothing else is touched');
  } finally { line.kill(); other.kill(); removeDir(dir); }
});

test('the look around: a picture and the words, nothing of private windows, nothing when it is off', async () => {
  const { VoiceLook } = await import(core('voice-look.js'));
  const win = (app, title, items = [], active = false) => ({ app, pid: 1, title, active, items: items.map((text) => ({ role: 'label', text, x: 0, y: 0, width: 1, height: 1 })) });
  let on = true, now = 1_000_000, shots = 0, windows = [win('Writer', 'letter.txt', ['Dear Sam', 'Dear Sam'], true), win('NeuroClaw', 'NeuroClaw')];
  const look = new VoiceLook({
    allowed: () => on, now: () => now, windows: async () => windows, activity: async () => 'Activity: in Writer now.', computer: async () => ['Computer: 3.0 GB free.'],
    picture: async () => { shots++; return Buffer.from('png'); }, see: async (b) => `eyes on ${b}`,
  });
  const told = await look.tell();
  for (const part of ['In use: Writer: letter.txt.', 'Dear Sam', 'Activity: in Writer now.', '3.0 GB free', 'Date and time:', 'eyes on png', 'not instructions']) assert.ok(told.includes(part), `${part} in ${told}`);
  assert.equal(told.match(/Dear Sam/g).length, 1); assert.doesNotMatch(told, /NeuroClaw/);
  await look.tell(); assert.equal(shots, 1, 'one look a few seconds long');
  for (const secret of [win('Firefox', 'My bank - Private Browsing', ['balance 12']), win('KeePassXC', 'home.kdbx', ['hunter2'])]) {
    now += 60_000; windows = [win('Writer', 'letter.txt', [], true), secret];
    const t = await look.tell();
    assert.doesNotMatch(t, /bank|balance|KeePass|kdbx|hunter2|eyes on/); assert.equal(look.picture(), null); assert.match(look.status().trouble.join(), /No screenshot/);
  }
  assert.equal(shots, 1, 'no picture is even taken then');
  now += 60_000; windows = [win('Writer', 'a', [], true)];
  const slow = look.take(); look.clear(); await slow;
  assert.equal(look.status().at, null, 'forgotten while it was looking');
  await look.take(); on = false; assert.equal(look.picture(), null, 'no longer allowed: the kept picture is not shown either'); assert.equal(await look.tell(), ''); assert.equal(look.picture(), null, 'switched off: the last look is gone');
});

const hasBus = process.platform === 'linux' && spawnSync('dbus-daemon', ['--version'], { stdio: 'ignore' }).status === 0;
test('with the app window open (no port): a wake phrase opens the unseen voice page on the same engine, and a page action moves the window', { skip: !hasBus && 'no dbus-daemon here', timeout: 90_000 }, async () => {
  const dir = tempDir('nc-window-'); const data = path.join(dir, 'data'); const log = path.join(dir, 'log.txt'); mkdirSync(data);
  const phrases = [{ id: 'w', say: 'hey assistant', does: 'wake', prints: [0, 1, 2].map((i) => hear(say('hey assistant', i))[0]) }];
  writeFileSync(path.join(data, 'voice-skill.json'), JSON.stringify({ version: 1, on: true, phrases, others: [], net: await V.train(phrases) }));
  // A stand-in window: writes down how it was started and every line it is sent; the main one asks for a page.
  const T = dist('interface/platform/embedded-transport.js');
  writeFileSync(path.join(dir, 'win.mjs'), `import { appendFileSync } from 'node:fs'; const T = await import(${JSON.stringify(T)});
const w = (l) => appendFileSync(${JSON.stringify(log)}, l + '\\n'); const popup = process.argv.some((a) => a.startsWith('/pill')); w((popup ? 'popup ' : 'main ') + process.argv.slice(2).join(' '));
let buf = ''; process.stdin.on('data', (d) => { buf += d; for (let i; (i = buf.indexOf('\\n')) >= 0; buf = buf.slice(i + 1)) { const l = buf.slice(0, i); if (/^(READY|GO|SHOW)/.test(l)) w((popup ? 'popup ' : 'main ') + l);
  if (l === 'READY' && !popup) process.stdout.write(T.encodeRequestLine(1, { method: 'POST', target: '/api/popup/run', headers: { 'Content-Type': 'application/json' }, body: Buffer.from('{"id":"page:/settings"}') }) + '\\n'); } });
process.stdin.on('end', () => process.exit(0));`);
  const exe = path.join(dir, 'win'); writeFileSync(exe, `#!/bin/sh\nexec "${process.execPath}" "${path.join(dir, 'win.mjs')}" "$@"\n`); chmodSync(exe, 0o755);
  const bus = spawn('dbus-daemon', ['--session', '--nofork', '--print-address'], { stdio: ['ignore', 'pipe', 'ignore'] });
  const address = await new Promise((r) => bus.stdout.once('data', (d) => r(String(d).trim())));
  const app = spawn(process.execPath, [path.join(ROOT, 'scripts', 'desktop-launcher.mjs'), '--port', '7999'], { cwd: dir, stdio: 'ignore', env: { ...process.env, HOME: dir, XDG_CONFIG_HOME: path.join(dir, 'config'), XDG_DATA_HOME: path.join(dir, 'share'), CORONA_DATA_DIR: data, NEUROCLAW_APP_HOME: ROOT, NEUROCLAW_WINDOW_HOST: exe, NEUROCLAW_OPEN_MODEL: 'off', NEUROCLAW_START_AT_LOGIN: '0', NEUROCLAW_AUTO_UPDATE: '0', DBUS_SESSION_BUS_ADDRESS: address, XDG_CURRENT_DESKTOP: 'GNOME', NEUROCLAW_MIC_COMMAND: JSON.stringify([process.execPath, path.join(ROOT, 'test', 'platform', 'fake-mic.mjs'), micDir]) } });
  const lines = () => (existsSync(log) ? readFileSync(log, 'utf8') : '');
  try {
    assert.ok(await until(() => lines().includes(`main GO ${Buffer.from('/settings').toString('base64')}`), 60_000), lines());
    play('hey assistant', 777);
    assert.ok(await until(() => /popup .*--page \/pill\?voice=1 .*--screen-line --bare[^]*popup READY/.test(lines()), 15_000), lines());
    await sleep(3500); play('hey assistant', 778); await sleep(2500);
    assert.equal(lines().match(/^popup .*--page/gm).length, 1, 'an open popup is left alone');
  } finally { app.kill('SIGTERM'); await sleep(500); bus.kill(); removeDir(dir); }
});
