/** The text to voice net skill: how words are read, that the voices really differ, the page, and reading replies aloud. */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { api, browserSkip, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';
import { Browser } from './browser.mjs';

const data = tempDir('nc-voices-');
process.env.CORONA_DATA_DIR = data;
ensureBuilt();
const core = (n) => import(dist(`models && skills/core/${n}.js`));
const B = await core('voice-box');
const R = await core('reading-net');
const { SPOKEN_WORDS } = await core('reading-words');
const { READING_WEIGHTS } = await core('reading-net-weights');
const skip = browserSkip();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(100); } };

let srv; let browser;
after(async () => { await browser?.close(); await srv?.stop(); for (const d of [data, srv?.dataDir, srv?.cwd]) if (d) removeDir(d); });

const said = (t) => B.phrasesOf(t).map((p) => p.words.join(' ')).join(' / ');

test('numbers, money, times and short forms are said as a person would', () => {
  assert.equal(said('It costs $3.50.'), 'It costs three dollars and fifty cents');
  assert.equal(said('£1.01 or $5 million'), 'one pound and one penny or five million dollars');
  assert.equal(said('At 10:05, 87.5% of 1,234 left.'), 'At ten oh five / eighty seven point five percent of one thousand two hundred thirty four left');
  assert.equal(said('Dr. Lee came 21st in 1999 at 9:00'), "doctor Lee came twenty first in nineteen ninety nine at nine o'clock");
  assert.equal(said('In 2025 it was -4'), 'In twenty twenty five it was minus four');
  assert.equal(said('In 1905 and 1900.'), 'In nineteen oh five and nineteen hundred');
  assert.equal(said('007'), 'zero zero seven');
  assert.equal(B.phrasesOf('Is it on? Yes!').map((p) => p.end).join(''), '?!');
  assert.equal(B.phrasesOf('... 😀 !!').length, 0);
});

test('every word in the list is spelled in known sounds, and so is every number word', () => {
  for (const [w, s] of Object.entries(SPOKEN_WORDS)) {
    assert.match(s, /^[pbtdkgfvszhmnlrwyTDSZCJNaeiou@AEIOUcQWYR']+$/, w);
    const beats = [...s].filter((c) => R.VOWELS.includes(c)).length;
    assert.equal((s.match(/'/g) ?? []).length, beats > 1 ? 1 : 0, w);
  }
  for (const n of ['0', '13', '17', '48', '99', '60', '70', '1234567890123']) for (const w of B.numberWords(n).split(' ')) assert.ok(SPOKEN_WORDS[w], w);
});

test('known words with endings keep their sound, and the net reads the rest', () => {
  assert.equal(R.soundsOf('walked'), 'wckt');
  assert.equal(R.soundsOf('boxes'), "b'oks@z");
  assert.equal(R.soundsOf('waited'), "w'At@d");
  assert.equal(R.soundsOf('running'), "r'uniN");
  assert.equal(R.soundsOf('Notebook'), "n'OtbQk");
  // None of these is in the list.
  for (const [w, s] of [['blip', 'blip'], ['shrimp', 'Srimp'], ['splendid', "spl'endid"]]) { assert.ok(!SPOKEN_WORDS[w], w); assert.equal(R.soundsOf(w).replace("'", ''), s.replace("'", ''), w); }
});

test('on words it never saw the net beats the plain rules, and training again gives the same weights', () => {
  const words = Object.entries(SPOKEN_WORDS), bare = (s) => s.replace(/'/g, '');
  const { read } = R.trainReading(words.filter((_, i) => i % 5 !== 0));
  let net = 0, rules = 0;
  for (const [w, s] of words.filter((_, i) => i % 5 === 0)) { if (bare(read(w)) === bare(s)) net++; if (R.bySpellingRules(w).join('') === bare(s)) rules++; }
  assert.ok(net > rules, `net ${net}, rules ${rules}`);
  assert.deepEqual(R.trainReading(words).weights, READING_WEIGHTS, 'run node scripts/train-reading-net.mjs after changing the words or the net');
});

/** The pitch near `want`, by how well the sound repeats. */
function pitchOf(x, want) {
  let best = 0, at = 0;
  const from = Math.floor(x.length * 0.3), n = 1600;
  for (let lag = Math.floor(B.VOICE_RATE / want / 1.6); lag < B.VOICE_RATE / want * 1.6; lag++) { let s = 0, a = 0, b = 0; for (let i = from; i < from + n; i++) { s += x[i] * x[i + lag]; a += x[i] ** 2; b += x[i + lag] ** 2; } const c = s / Math.sqrt(a * b); if (c > best) { best = c; at = lag; } }
  assert.ok(best > 0.5, `it repeats (${best})`);
  return B.VOICE_RATE / at;
}

test('there are a lot of voices, all different, each at its own pitch, none of them broken', () => {
  assert.ok(B.VOICES.length >= 40);
  assert.equal(new Set(B.VOICES.map((v) => v.id)).size, B.VOICES.length);
  const heard = new Set();
  for (const v of [...B.VOICES, ...[1, 2, 3, 42, 999999999].map(B.numberedVoice)]) {
    const x = B.speak('Hello there, how are you today?', v.dials);
    let sum = 0; for (const s of x) { assert.ok(Number.isFinite(s) && Math.abs(s) <= 1, v.name); sum += s * s; }
    const loud = Math.sqrt(sum / x.length);
    assert.ok(loud > 0.05 && loud < 0.3, `${v.name} loudness ${loud}`);
    heard.add(Buffer.from(x.buffer).toString('base64'));
  }
  assert.equal(heard.size, B.VOICES.length + 5);
  for (const id of ['boulder', 'ash', 'sage', 'wren']) { const want = B.findVoice(id).dials.pitch, got = pitchOf(B.speak('ah', { ...B.findVoice(id).dials, melody: 0 }), want); assert.ok(Math.abs(got / want - 1) < 0.04, `${id}: ${got} Hz, wanted about ${want}`); }
  assert.deepEqual(B.findVoice('n42'), B.numberedVoice(42));
  for (const bad of ['n0', 'nobody', '', 'n1e9']) assert.equal(B.findVoice(bad), null);
});

test('picking, making and deleting voices over the API', async () => {
  // Started here, after the slow training above: a server left waiting that long drops its connections.
  srv = await startServer({ env: { NEUROCLAW_OPEN_MODEL: 'off' } });
  const change = (b) => api(srv.url, '/api/voices', { method: 'POST', body: b });
  let s = await api(srv.url, '/api/voices');
  assert.equal(s.status, 200); assert.equal(s.json.chosen.id, 'ash'); assert.equal(s.json.chat, false); assert.equal(s.json.popup, false);
  assert.equal((await change({ voice: 'n77' })).json.chosen.id, 'n77');
  assert.equal((await change({ voice: 'nobody' })).status, 400);
  assert.equal((await change({})).status, 400);
  assert.equal((await change({ save: { name: 'Ash', dials: {} } })).status, 400);
  s = await change({ save: { name: 'My robot', dials: { pitch: 9999, robot: 0.5, speed: 'fast' } } });
  assert.equal(s.json.chosen.name, 'My robot'); assert.equal(s.json.chosen.dials.pitch, 420); assert.equal(s.json.chosen.dials.speed, 1);
  assert.equal((await change({ save: { name: 'my robot', dials: { pitch: 100 } } })).json.voices.filter((v) => v.group === 'Yours').length, 1);
  s = await change({ forget: s.json.chosen.id });
  assert.equal(s.json.chosen.id, 'ash'); assert.equal(s.json.voices.some((v) => v.group === 'Yours'), false);
  assert.equal((await change({ forget: 'ash' })).status, 400);
});

test('a text comes back as sound, and reading aloud stays silent until it is switched on', async () => {
  const say = (b) => fetch(`${srv.url}/api/voices/say`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  const wav = async (b) => { const r = await say(b); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'audio/wav'); return Buffer.from(await r.arrayBuffer()); };
  const ash = await wav({ text: 'Good morning.' });
  assert.equal(ash.toString('ascii', 0, 4), 'RIFF');
  assert.ok(!ash.equals(await wav({ text: 'Good morning.', voice: 'pip' })));
  assert.equal((await say({ text: 'hi', voice: 'nobody' })).status, 404);
  assert.equal((await say({ text: '```code```' })).status, 400);
  assert.equal((await say({ text: 'hi', where: 'chat' })).status, 204);
  await api(srv.url, '/api/voices', { method: 'POST', body: { chat: true } });
  assert.equal((await say({ text: 'hi', where: 'chat' })).status, 200);
  assert.equal((await say({ text: 'hi', where: 'popup' })).status, 204);
  await api(srv.url, '/api/voices', { method: 'POST', body: { chat: false } });
});

test('the popup finds the page and says words out loud', async () => {
  const items = async (q) => (await api(srv.url, `/api/popup/search?q=${encodeURIComponent(q)}`)).json.items;
  assert.ok((await items('voice')).some((i) => i.id === 'page:/voices'));
  assert.ok((await items('say good morning')).some((i) => i.id === 'say:'));
  assert.ok(!(await items('saying')).some((i) => i.id === 'say:'));
  assert.equal((await api(srv.url, '/api/popup/run', { method: 'POST', body: { id: 'say:', q: 'say good morning' } })).json.speak, 'good morning');
});

test('on the page: click a voice, hear it, make one and keep it; the popup speaks too', { skip }, async () => {
  browser = await Browser.launch();
  const page = await browser.newPage();
  await page.goto(`${srv.url}/voices`);
  // Keeps what is played instead of waiting for speakers.
  const spy = "window.played = 0; HTMLMediaElement.prototype.play = function () { window.played++; var a = this; setTimeout(function () { if (a.onended) a.onended(); }, 50); return Promise.resolve(); };";
  await page.eval(spy);
  assert.ok(await until(() => page.eval("document.querySelectorAll('.voice').length >= 40")));
  await page.eval("document.querySelector('[data-id=\"boulder\"]').click()");
  assert.ok(await until(() => page.eval("window.played === 1 && document.querySelector('[data-id=\"boulder\"]').getAttribute('aria-pressed') === 'true'")));
  await page.eval("var p = document.getElementById('d-pitch'); p.value = 200; p.dispatchEvent(new Event('input')); p.dispatchEvent(new Event('change')); document.getElementById('name').value = 'Mine'; document.getElementById('save').click()");
  assert.ok(await until(async () => (await api(srv.url, '/api/voices')).json.chosen.name === 'Mine'));
  const kept = (await api(srv.url, '/api/voices')).json.chosen.dials;
  assert.ok(Math.abs(kept.pitch - 200) < 1); assert.equal(kept.size, 0.88);
  await api(srv.url, '/api/voices', { method: 'POST', body: { popup: true } });
  await page.goto(`${srv.url}/pill`);
  await page.eval(spy);
  await page.eval("var a = document.getElementById('ask'); a.value = 'say good morning'; a.dispatchEvent(new Event('input')); document.getElementById('more').click()");
  assert.ok(await until(() => page.eval("!!document.querySelector('#list button')")));
  await page.eval("document.querySelector('#list button').click()");
  assert.ok(await until(() => page.eval("window.played === 1 && document.getElementById('say').textContent === 'good morning'")));
});
