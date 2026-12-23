/**
 * The task net and the task maker (core/task-net.ts, interface/workbench/task-maker.ts): how often the net is right on
 * sentences it never learned from, what the written task looks like, and the background rounds: starts from now, waits
 * for quiet, never reads hidden, locked or secret text, stays inside its caps, learns, stops when told, and makes a
 * held task in the real server.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Browser } from './browser.mjs';
import { browserSkip, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

const data = tempDir('tasknet-');
process.env.CORONA_DATA_DIR = data;
process.env.NEUROCLAW_ATLAS_HOME = path.join(data, 'atlas');
ensureBuilt();
const N = await import(dist('models && skills/core/task-net.js'));
const S = await import(dist('models && skills/core/task-net-data.js'));
const M = await import(dist('interface/workbench/task-maker.js'));
const A = await import(dist('interface/workbench/autonomy.js'));
const { ChatHistoryStore } = await import(dist('models && skills/core/chat-history-store.js'));

/**
 * Never learned from, and the frames were not adjusted after seeing how these came out. Keep it that way: a sentence
 * that moves into the lessons has to leave this list.
 */
const HELD_OUT = [
  ["I still need to work out how much paint we need","research"],["at some point I want to learn how to sharpen knives","research"],["I have to find a decent dentist around here","research"],["haven't looked into the new tax rules yet","research"],["I keep wondering how the neighbours heat their pool","research"],
  ["I have to write a complaint to the airline","draft"],["still need to finish my lab report","draft"],["I haven't done the slides text for monday yet","draft"],["should really write a bio for my profile","draft"],["I need to put together a packing list text for the group","draft"],
  ["I'm not sure the heating is off at the cabin","check"],["I should check if my subscription renewed","check"],["we never checked if the battery alarm works","check"],["I need to verify the address on the form","check"],["I'm worried the hard drive is dying","check"],
  ["the timer in the app still resets by itself","build"],["I still have to add captions to the video tool","build"],["want to build a birdhouse camera someday","build"],["the menu needs fixing at some point","build"],["I haven't got the printer script working","build"],
  ["we haven't planned anything for new year","plan"],["I have a presentation on friday and I'm not ready","plan"],["I need to organize my desk and papers soon","plan"],["the marathon is in may, I need a training schedule","plan"],["remind me about the parking permit next week","plan"],
  ["how much paint do we need?","none"],["my knives are sharp","none"],["I found a dentist","none"],["explain the new tax rules","none"],["write a complaint to the airline","none"],["my lab report got an A","none"],["the slides are ready","none"],["the heating is off","none"],["check the address on this form","none"],["the hard drive is new","none"],["fix the timer","none"],["I like birds","none"],["the menu is fixed","none"],["happy new year!","none"],["the presentation went well","none"],["my desk is clean now","none"],["I ran a marathon once","none"],["what does a parking permit cost?","none"],["I want you to be shorter","none"],["that should work","none"],["we need more examples in the answer","none"],["they haven't answered him yet","none"],["I still think you are wrong","none"],["it's not what I asked for","none"],["ok do the second one","none"],["give me three options","none"],["I was not sure but now I am","none"],["you forgot the last part","none"],["who fixed the printer?","none"],["good night","none"],
];

const net = await N.TaskNet.trained();

test('on sentences it never saw it finds most jobs and rarely makes one up', () => {
  const jobs = HELD_OUT.filter(([, l]) => l !== 'none'), plain = HELD_OUT.filter(([, l]) => l === 'none');
  const found = jobs.filter(([t]) => net.guess(t).job);
  const kind = found.filter(([t, l]) => net.guess(t).kind === l).length;
  const wrong = plain.filter(([t]) => net.guess(t).job).length;
  console.log(`held out: ${found.length}/${jobs.length} jobs found, ${kind}/${found.length} the right kind, ${wrong}/${plain.length} made up`);
  assert.ok(found.length / jobs.length >= 0.7, `found ${found.length}/${jobs.length}`);
  assert.ok(kind / found.length >= 0.7, `kind ${kind}/${found.length}`);
  assert.ok(wrong / plain.length <= 0.07, `made up ${wrong}/${plain.length}`);
  const learned = new Set(S.TASK_SEED.map(([t]) => t.toLowerCase()));
  assert.equal(HELD_OUT.filter(([t]) => learned.has(t.toLowerCase())).length, 0);
});

test('a written task is the person\'s own words plus how to go about it', () => {
  const w = N.writeTask('ugh I still need to figure out which bike to get', 'research');
  assert.equal(w.title, 'Research: which bike to get');
  assert.match(w.text, /^Research this for me: which bike to get\. .*What I said: "ugh I still need to figure out which bike to get"\. Ask me before changing or sending anything\.$/);
  // "it" points back, so what came before is quoted; without a pointer it is not.
  assert.match(N.writeTask('I have to fix it later', 'build', 'the menu overlaps the logo').text, /Just before that I said: "the menu overlaps the logo"/);
  assert.doesNotMatch(N.writeTask('I have to fix the menu later', 'build', 'hello').text, /Just before/);
  // The words it adds itself never look risky, so only the person's own words can make a task wait as risky.
  for (const k of N.JOB_KINDS) assert.equal(A.riskOf(N.writeTask('I still need to sort the shelf', k).text), 'pending', k);
  assert.deepEqual(N.sentencesOf('First thing here. Second thing here!\n```\nI need to fix code\n```\n> I need to quote\n- a third thing\nsee https://x.y/z now'), ['First thing here.', 'Second thing here!', 'a third thing']);
});

let n = 0;
/** A task maker over a real chat store in its own folder, with a clock the test moves. */
function setup() {
  const dir = path.join(data, `case-${++n}`), chatDir = path.join(dir, 'chat-history');
  mkdirSync(dir, { recursive: true });
  const deps = A.autonomyIn(dir, path.join(dir, 'atlas'));
  const store = new ChatHistoryStore(chatDir);
  const c = { now: Date.parse('2026-12-23T12:00:00Z'), offered: [], deps, store };
  c.say = (id, ...texts) => {
    store.saveChat(id, texts.map((t, i) => ({ role: 'user', content: t, timestamp: c.now - (texts.length - 1 - i) })));
    c.touch(id);
  };
  c.touch = (id) => utimesSync(path.join(chatDir, `${id}.json`), c.now / 1000, c.now / 1000);
  c.maker = new M.TaskMaker({ chats: () => store, offer: (t) => c.offered.push(t.id), autonomy: () => deps, now: () => c.now });
  c.later = async (ms = M.QUIET_MS + 1000) => { c.now += ms; return c.maker.tick(); };
  return c;
}

test('it starts from now, waits for quiet, and makes each sentence into a task once', async () => {
  const c = setup();
  c.say('old', 'I still need to find out how visas work for Japan');
  assert.deepEqual(await c.later(), [], 'the first look reads nothing from before');
  c.now += 1000;
  c.say('a', 'hello there', 'I still need to figure out which bike to get. That was fun.');
  assert.deepEqual(await c.later(5000), [], 'not while the chat is still going');
  const made = await c.later();
  assert.equal(made.length, 1);
  assert.equal(made[0].title, 'Research: which bike to get');
  assert.equal(made[0].from, 'optimizer');
  assert.deepEqual(c.offered, [made[0].id]);
  c.now += 1000;
  c.say('b', 'I still need to figure out which bike to get.');
  assert.deepEqual(await c.later(), [], 'the same sentence again makes nothing');
  assert.equal(c.maker.status().made, 1);
});

test('hidden and locked chats and secrets are never read', async () => {
  const c = setup();
  await c.maker.tick(); c.now += 1000;
  c.say('h', 'I still need to figure out which bike to get'); c.store.setHidden('h', true); c.touch('h');
  c.say('l', 'I still have to write my cover letter'); c.store.lockChat('l', '4321'); c.touch('l');
  c.say('s', 'my password is hunter2hunter2 and I still need to fix the login page');
  assert.deepEqual(await c.later(), []);
  assert.equal(c.deps.agenda.list().length, 0);
});

test('at most three wait; the rest come once there is room; the switch and the stop button stop it', async () => {
  const c = setup();
  await c.maker.tick(); c.now += 1000;
  const five = ['which laptop is best for me', 'how solar panels work', 'what a heat pump costs', 'the cheapest phone plan', 'which bike to get'].map((t) => `I still need to find out ${t}`);
  c.say('a', ...five);
  assert.equal((await c.later()).length, M.WAITING_MAX);
  assert.deepEqual(await c.later(), []);
  for (const t of c.deps.agenda.list()) A.answerTask(t.id, false, c.deps);
  assert.equal((await c.later()).length, 2, 'the two that had to wait');
  c.maker.setOn(false); c.now += 1000;
  c.say('b', 'I still have to write my cover letter');
  assert.deepEqual(await c.later(), []);
  c.maker.setOn(true);
  assert.deepEqual(await c.later(), [], 'nothing said while it was off is read');
  A.killAutonomy('test', c.deps); c.now += 1000;
  c.say('d', 'I still have to write a speech for the wedding');
  assert.deepEqual(await c.later(), []);
});

test('Not now teaches the net that this was no job, and a level of "ask" holds what it makes', async () => {
  const c = setup();
  const t = c.deps.agenda.add('Research this for me: x y z.', 'optimizer', 'research: test', { title: 'Research: x', said: 'they haven\'t answered him yet' }).task;
  assert.equal(net.guess(t.said).job, true, 'one the seed net gets wrong');
  assert.deepEqual(A.gateTask(t, 'ask', null).start, false);
  c.maker.start(async () => undefined, 1e6);
  A.answerTask(t.id, false, c.deps);
  c.maker.stop();
  const line = JSON.parse(readFileSync(path.join(path.dirname(c.deps.agenda.file), 'task-lessons.jsonl'), 'utf8'));
  assert.equal(line.label, 'none');
  await c.maker.tick(); c.now += 1000;
  c.say('a', 'they haven\'t answered him yet', 'I still need to figure out which bike to get');
  const made = await c.later();
  assert.deepEqual(made.map((x) => x.title), ['Research: which bike to get'], 'it no longer makes that one, and still makes the real one');
});

test('in the real server: a saved chat becomes a task that waits for Accept', async () => {
  const dir = tempDir('tasknet-srv-');
  const srv = await startServer({ dataDir: dir, env: { NEUROCLAW_ATLAS_HOME: path.join(dir, 'atlas'), NEUROCLAW_TASK_NET_TICK_MS: '500', NEUROCLAW_OPEN_MODEL: 'off', HOME: dir, NODE_TEST_CONTEXT: undefined } });
  try {
    const until = async (ok) => { for (let i = 0; i < 80; i++) { const v = await (await fetch(srv.url + '/api/autonomy')).json(); if (ok(v)) return v; await new Promise((r) => setTimeout(r, 500)); } assert.fail('it did not happen in 40 s'); };
    assert.equal((await until((v) => v.taskNet)).taskNet.on, true);
    // Said a while ago and still unread: old enough that it does not wait for quiet.
    await new Promise((r) => setTimeout(r, 1500));
    const file = path.join(dir, 'workbench', 'task-net.json');
    writeFileSync(file, JSON.stringify({ cursor: Date.now() - 2 * 3600_000 }));
    const put = await fetch(srv.url + '/api/chats/real-one', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'I still need to figure out which bike to get', timestamp: Date.now() - 3600_000 }] }) });
    assert.equal(put.status, 200);
    const v = await until((x) => x.tasks.some((t) => t.from === 'optimizer' && t.status === 'ask'));
    assert.equal(v.tasks[0].title, 'Research: which bike to get');
    if (!browserSkip()) {
      const browser = await Browser.launch();
      try {
        const pg = await browser.newPage();
        await pg.goto(srv.url + '/#autonomy');
        await pg.waitFor('/Do this\\? Research: which bike to get/.test(document.getElementById("nc-asks").textContent)');
        await pg.waitFor('!document.getElementById("nc-task-net").hidden');
        assert.equal(await pg.eval('document.getElementById("nc-task-net-on").textContent'), 'On');
        assert.match(await pg.eval('document.getElementById("nc-task-net-n").textContent'), /1 sentence read, 1 task made/);
        if (process.env.TASK_NET_SHOT) { await new Promise((r) => setTimeout(r, 1500)); await pg.screenshot?.(process.env.TASK_NET_SHOT); }
        await pg.eval('document.getElementById("nc-task-net-on").click()');
        await pg.waitFor('document.getElementById("nc-task-net-on").textContent === "Off"');
      } finally { await browser.close(); }
    }
    const off = await (await fetch(srv.url + '/api/autonomy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'task-net', on: false }) })).json();
    assert.equal(off.on, false);
  } finally { await srv.stop(); removeDir(dir); }
});
