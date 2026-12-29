/**
 * The hive mind's tools on the chat page (models && skills/core/hive-tools.ts, interface/hive-tools-bar.ts): each mind
 * suggests a message, the minds vote on turned ballots, and the picked message is sent only when the person says so.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Browser } from './browser.mjs';
import { ensureBuilt, dist, startServer, browserSkip, api } from './helpers.mjs';

ensureBuilt();
const H = await import(dist('models && skills/core/hive-tools.js'));
const chat = [{ role: 'user', content: 'my cat knocked the plant over' }, { role: 'assistant', content: 'Is the pot broken?' }];
/** The choices as a voter reads them, first to last. */
const listed = (turns) => [...turns[1].content.matchAll(/^\d+\. (.*)$/gm)].map((m) => m[1]);

test('each mind suggests one message; repeats and failures are left out', async () => {
  const said = ['Message: "What do I do now?"', '1. what do i do now', new Error('no'), 'Sure, here is one:\nCan cats eat ferns?'];
  let i = 0;
  const model = async () => { const s = said[i++]; if (s instanceof Error) throw s; return s; };
  assert.deepEqual(await H.hiveSuggest(model, chat), [{ mind: 'Asker', text: 'What do I do now?' }, { mind: 'Explorer', text: 'Can cats eat ferns?' }]);
  assert.equal(i, H.MINDS.length);
  await assert.rejects(H.hiveSuggest(async () => { throw new Error('model gone'); }, chat), /model gone/);
});

test('minds that vote for a place in the list, not for a choice, make a tie and no winner', async () => {
  for (const n of [2, 3, 4, 5, 6]) {
    const choices = Array.from({ length: n }, (_, i) => `choice ${'abcdef'[i]}`);
    for (const place of [0, n - 1]) {
      const r = await H.hiveVote(async () => String(place + 1), chat, choices);
      assert.equal(r.winner, null, `${n} choices, place ${place}`);
      assert.equal(new Set(r.counts).size, 1);
    }
  }
});

test('a real preference wins from every place, and unreadable votes do not count', async () => {
  const model = async (turns) => `My vote is ${listed(turns).indexOf('tea') + 1}.`;
  const r = await H.hiveVote(model, chat, ['coffee', 'tea', 'milk'], 'Which is best?');
  assert.deepEqual([r.winner, r.counts], [1, [0, 3, 0]]);
  let i = 0;
  const some = await H.hiveVote(async (turns) => (i++ ? 'I like them all' : String(listed(turns).indexOf('tea') + 1)), chat, ['coffee', 'tea', 'milk']);
  assert.deepEqual([some.winner, some.ballots.map((b) => b.choice)], [1, [1, null, null]]);
  assert.equal((await H.hiveVote(async () => 'hm', chat, ['a', 'b'])).winner, null);
  await assert.rejects(H.hiveVote(model, chat, ['tea', 'Tea ']), /two different/);
});

test('reading votes and typed choices', () => {
  const abc = ['tea', 'Canberra', 'milk'];
  for (const [said, v] of [['2', 1], ['**2**. Because of 1', 1], ['Option 3', 2], ['Vote: 1', 0], ['9', null], ['', null], ['between 1 and 2', null], ['I pick 2', 1], ['canberra.', 1], ['2.5', null]]) assert.equal(H.readVote(said, abc), v, said);
  assert.equal(H.readVote('9.9', ['9.11', '9.9']), 1);
  assert.equal(H.readVote('2', ['2', '3']), null, 'the number 2, or the choice 2');
  assert.deepEqual(H.parseVote('Which is best: tea | coffee'), { question: 'Which is best', choices: ['tea', 'coffee'] });
  assert.deepEqual(H.parseVote('Is it late? yes | no'), { question: 'Is it late?', choices: ['yes', 'no'] });
  assert.deepEqual(H.parseVote('meet at 10:30 | meet at 11'), { question: '', choices: ['meet at 10:30', 'meet at 11'] });
  for (const t of ['tea or coffee', 'tea |', 'tea | Tea', '']) assert.equal(H.parseVote(t), null, t);
  assert.equal(H.hiveToolsOn({ NEUROCLAW_HIVE_TOOLS: 'off' }), false);
  assert.equal(H.hiveToolsOn({}), true);
});

const skip = browserSkip();
let srv, browser;
before(async () => { srv = await startServer({ env: { NEUROCLAW_OPEN_MODEL: 'off' } }); if (!skip) browser = await Browser.launch(); });
after(async () => { await browser?.close(); await srv?.stop(); });

test('the address: it says what it needs, and refuses what is not a vote', async () => {
  assert.deepEqual((await api(srv.url, '/api/chat/hive')).json, { on: true });
  const post = (body) => api(srv.url, '/api/chat/hive', { method: 'POST', body });
  assert.match((await post({ action: 'suggest', history: chat })).json.note, /needs Kimi/);
  assert.equal((await post({ action: 'vote', choices: ['one'] })).status, 400);
  assert.equal((await post({ action: 'submit' })).status, 400);
});

test('the page: suggest, vote, submit; a tie picks nobody; a chat that moved on is not answered', { skip }, async () => {
  const pg = await browser.newPage();
  await pg.goto(srv.url + '/');
  await pg.eval('localStorage.clear()');
  await pg.goto(srv.url + '/');
  await pg.waitFor('window.ncHive && window.ncChats && ncChats.current() && !document.getElementById("nc-hive").hidden');
  await pg.eval(`(() => {
    window.sent = []; window.asked = []; window.stops = []; window.tie = false; window.hold = null;
    const real = window.fetch;
    window.fetch = async (url, o) => {
      const b = o && o.body ? JSON.parse(o.body) : null, json = (d) => new Response(JSON.stringify(d));
      if (url === '/api/chat/hive' && b) {
        asked.push(b);
        if (window.hold) await window.hold;
        if (b.action === 'suggest') return json({ suggestions: [{ mind: 'Asker', text: 'What now?' }, { mind: 'Doer', text: 'Help me <b>repot</b> it' }] });
        const c = b.choices || ['tea', 'coffee'];
        return json({ choices: c, counts: tie ? [2, 2] : [1, 3], ballots: [0, 1, 1, 1].map((x) => ({ mind: 'M', choice: x })), winner: tie ? null : 1 });
      }
      if (url === '/api/chat/stop') { stops.push(b.turn); return json({ stopped: true }); }
      if (url === '/api/chat') { sent.push(b.message); return json({ response: 'ok' }); }
      return real(url, o);
    };
    window.say = (t) => { document.getElementById('input').value = t; document.getElementById('send-btn').click(); };
    const u = { role: 'user', content: 'my cat knocked the plant over', time: '', at: Date.now(), id: newId() };
    chatHistory.push(u); addMessage('user', u.content, u.time, u);
  })()`);
  const note = 'document.getElementById("nc-hive-note").textContent';
  const row = 'document.getElementById("nc-hive-list")';
  // Suggest, vote, submit with the buttons.
  await pg.eval('document.getElementById("nc-hive-suggest").click()');
  await pg.waitFor(row + '.children.length === 2');
  assert.match(await pg.eval(row + '.textContent'), /<b>repot<\/b>/, 'shown as text');
  assert.equal(await pg.eval('document.getElementById("nc-hive-submit").disabled'), true);
  await pg.eval('document.getElementById("nc-hive-vote").click()');
  await pg.waitFor('/Number 2 wins with 3 of 4/.test(' + note + ')');
  assert.deepEqual(await pg.eval('sent'), [], 'a vote sends nothing');
  await pg.eval('document.getElementById("nc-hive-submit").click()');
  await pg.waitFor('sent.length === 1 && chatHistory.length === 3');
  assert.equal(await pg.eval('sent[0]'), 'Help me <b>repot</b> it');
  assert.equal(await pg.eval(row + '.children.length'), 0);
  // Typed: own choices, a tie, then a number.
  await pg.eval('tie = true; say("/vote Which is best: tea | coffee")');
  await pg.waitFor('/tie/.test(' + note + ')');
  assert.equal(await pg.eval('asked[asked.length - 1].ask'), 'Which is best: tea | coffee');
  await pg.eval('say("/submit")');
  assert.match(await pg.eval(note), /Pick a message first/);
  await pg.eval('say("/submit 1")');
  await pg.waitFor('sent.length === 2 && chatHistory.length === 5');
  assert.equal(await pg.eval('sent[1]'), 'tea');
  // /stop ends a round, and its late answer is dropped.
  await pg.eval('window.hold = new Promise((r) => { window.letGo = r; }); say("/suggest")');
  await pg.waitFor('!document.getElementById("nc-hive-stop").hidden && asked.length === 4');
  await pg.eval('say("/stop")');
  await pg.waitFor('stops.length === 1');
  assert.equal(await pg.eval('stops[0] === asked[3].turn'), true);
  await pg.eval('letGo(); hold = null');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(await pg.eval(row + '.children.length'), 0);
  // The chat moves on while messages are shown: they are gone. A sentence that starts like a command is a message.
  await pg.eval('say("/suggest")');
  await pg.waitFor(row + '.children.length === 2');
  await pg.eval('say("/submit my form for me")');
  await pg.waitFor('sent.length === 3 && ' + row + '.children.length === 0');
  assert.equal(await pg.eval('sent[2]'), '/submit my form for me');
  assert.deepEqual(pg.errors, []);
});
