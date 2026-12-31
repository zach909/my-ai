/**
 * NeuroClaw's own network for command loops (models && skills/core/loop-net.ts): its learning is right, its lessons can be
 * carried out, it only points at words that stand in what it read, and the taught one does plain jobs without Kimi.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

ensureBuilt();
const core = (n) => import(dist(`models && skills/core/${n}.js`));
const N = await core('loop-net'), S = await core('loop-net-lessons'), L = await core('command-loop'), { randomFrom } = await core('open-model/loop-neurons-data');
const taught = existsSync(path.join(ROOT, N.OWN_NET)) ? N.LoopNet.fromText(readFileSync(path.join(ROOT, N.OWN_NET), 'utf8')) : null;
const wiki = S.phrases(readFileSync(path.join(ROOT, 'wiki', 'Home.md'), 'utf8'));

test('what it hears is raw bytes with the seed in front, and says where the job and the line stand', () => {
  const b = N.loopBytes({ seed: 'zip2', job: 'Delete café', did: [{ code: 'up()', ok: false, result: 'x' }], line: 'süß' });
  assert.equal(Buffer.from(b.bytes).toString(), 'zip2.hear(`Delete café`)\nzip2.did(`up() // not done`)\nzip2.line(`süß`)\n');
  assert.equal(Buffer.from(b.bytes.subarray(...b.job)).toString(), 'Delete café');
  assert.equal(Buffer.from(b.bytes.subarray(...b.line)).toString(), 'süß');
  const long = N.loopBytes({ seed: 'run1', job: 'ü'.repeat(1000), did: [], line: 'x'.repeat(5000) });
  assert.ok(long.bytes.length < 1500 && !Buffer.from(long.bytes).toString().includes('\ufffd'), 'cut between letters');
});

test('the gradient is the slope of the loss', () => {
  const net = new N.LoopNet({ shape: { byte: 4, neurons: 3, values: 2, eyes: 2, think: 5, point: 4 } }).begin(randomFrom(3));
  const b = N.loopBytes({ seed: 'run1', job: 'Change a to b', did: [{ code: 'up()', ok: true, result: '' }], line: 'abc' });
  const lesson = { ...b, command: 'replace', words: [{ slot: 4, from: b.job[0] + 7, to: b.job[0] + 7 }, { slot: 5, from: b.job[0] + 12, to: b.job[0] + 12 }] };
  const g = new Float32Array(net.w.length), z = new Float32Array(net.w.length);
  net.learn(lesson, g);
  const some = [...g.keys()].filter((i) => Math.abs(g[i]) > 0.003).filter((_, k) => k % 3 === 0);
  assert.ok(some.length > 30);
  for (const i of some) {
    const w = net.w[i]; net.w[i] = w + 0.01; const up = net.learn(lesson, z); net.w[i] = w - 0.01; const down = net.learn(lesson, z); net.w[i] = w;
    const slope = (up - down) / 0.02;
    assert.ok(Math.abs(slope - g[i]) <= 0.02 * (Math.abs(slope) + Math.abs(g[i])), `${i}: ${slope} and ${g[i]}`);
  }
});

test('the lessons: every job can be carried out, and the words pointed at are the command\'s own', async () => {
  const made = S.loopNetLessons(randomFrom(9), 60, wiki), { jobs } = made, lessons = made.lessons.filter((l) => l.command !== N.UNSURE);
  assert.equal(jobs.length, 60);
  assert.ok(made.lessons.length > lessons.length, 'some things it cannot know');
  assert.equal(new Set(lessons.map((l) => l.command)).size, L.DOCUMENT_COMMANDS.length, 'every command is taught');
  let at = 0;
  for (const j of jobs) {
    const mine = lessons.slice(at, at += j.commands.length), doc = new L.SharedDocument(j.text);
    let k = -1;
    const brain = {
      look: async () => { k++; return (c) => (c === mine[k].command ? 1 : 0); },
      write: async (_v, c) => { const w = Object.fromEntries(mine[k].words.map((x) => [N.LOOP_WORDS[x.slot].key, Buffer.from(mine[k].bytes.subarray(x.from, x.to + 1)).toString()])); return c.name === 'type' ? { text: `${w.text} ` } : w; },
    };
    const loop = new L.CommandLoop({ kind: 'run', n: 1 }, j.job, doc, brain);
    doc.move(loop.seed, j.row, j.col);
    while (!loop.end) await loop.step();
    assert.equal(loop.end, 'done'); assert.equal(doc.text, j.want, j.job); assert.deepEqual(loop.said, j.said);
  }
});

test('the wordings kept out for scoring are not in the lessons', () => {
  const plain = (t) => t.toLowerCase().replace(/["“”]/g, '').replace(/[.?!,:]/g, '').replace(/\s+/g, ' ').trim();
  // The lessons' own words are swapped for marks, so what is left is the wording.
  const made = new Set();
  for (const form of S.wordings(randomFrom(11), 60000)) made.add(plain(form));
  assert.ok(made.size > 5000, `${made.size} wordings`);
  for (const [kind, list] of [...Object.entries(S.KEPT), ...Object.entries(S.KEPT_LATER)]) for (const w of list) assert.ok(!made.has(plain(w)), `${kind}: ${w}`);
});

test('it learns, and is the same after saving', () => {
  const net = new N.LoopNet({ names: ['up', 'down', 'top'], shape: { byte: 8, neurons: 4, values: 4, eyes: 2, think: 12, point: 8 } }).begin(randomFrom(1));
  const say = (job, command) => ({ ...N.loopBytes({ seed: 'run1', job, did: [], line: '' }), command, words: [] });
  const lessons = [say('go up', 'up'), say('go down', 'down'), say('to the top', 'top')], g = new Float32Array(net.w.length), o = { m: new Float32Array(g.length), v: new Float32Array(g.length), t: 0, rate: 0.003 };
  for (let i = 0; i < 1200; i++) { for (const l of lessons) net.learn(l, g); o.t++; net.step(g, lessons.length, o); }
  const back = N.LoopNet.fromText(net.toText('a note\nwith a line break'));
  for (const l of lessons) for (const n of [net, back]) {
    const { yes } = n.answer(l);
    assert.ok(yes[n.names.indexOf(l.command)] > 0.9, l.command);
    assert.ok(Math.abs(yes.reduce((a, b) => a + b, 0) - 1) < 1e-4, 'they hold each other down');
  }
  assert.throws(() => N.LoopNet.fromText(net.toText().replace(/ \S+\n$/, '\n')), /damaged/);
});

test('jobs in a file: which messages are, and what they ask for', async () => {
  const { fileJobs } = await import(dist('interface/workbench/loop-tools.js'));
  assert.deepEqual(fileJobs('In list.txt: delete the milk line; add "a; b"\ngo up'), { path: 'list.txt', jobs: ['delete the milk line', 'add "a; b"', 'go up'] });
  assert.deepEqual(fileJobs('in "my notes/a b.md": add salt'), { path: 'my notes/a b.md', jobs: ['add salt'] });
  for (const no of ['In short: no', 'What is in list.txt?', 'in list.txt:', 'hello']) assert.equal(fileJobs(no), null, no);
});

test('the quicker sums for teaching give the same loss and gradient', async () => {
  const K = await core('loop-net-kernel'), plain = new N.LoopNet().begin(randomFrom(2)), n = plain.w.length, memory = K.loopMemory(n, 2), k = K.loopKernel(memory, n, 2, 1);
  k.w.set(plain.w);
  const quick = new N.LoopNet({ w: k.w, math: k.math }), g = new Float32Array(n);
  for (const l of S.loopNetLessons(randomFrom(3), 4, wiki).lessons) assert.ok(Math.abs(plain.learn(l, g) - quick.learn(l, k.g)) < 1e-3);
  assert.ok(g.every((x, i) => Math.abs(x - k.g[i]) < 1e-3));
});

test('the taught network: plain jobs come out right, and what it does not know changes nothing', async () => {
  assert.ok(taught, `${N.OWN_NET} is in the repository`);
  const run = async (jobs, text) => {
    const doc = new L.SharedDocument(text), loops = new L.CommandLoops();
    jobs.forEach((job, i) => loops.add(new L.CommandLoop({ kind: 'run', n: i + 1 }, job, doc, N.ownBrain(taught))));
    await loops.run();
    return { text: doc.text, ends: loops.all.map((l) => l.end), said: loops.all.flatMap((l) => l.said) };
  };
  const list = 'buy milk\nwash the car\npay the rent\n';
  assert.equal((await run(['Delete the milk line.', 'Add "buy bread" at the end.'], list)).text, 'wash the car\npay the rent\nbuy bread\n');
  assert.equal((await run(['Change rent to bills.'], list)).text, 'buy milk\nwash the car\npay the bills\n');
  assert.deepEqual((await run(['What does the car line say?'], list)).said, ['wash the car']);
  const lost = await run(['Delete the bread line.'], list);
  assert.equal(lost.text, list, 'words that are not there: it stops, and does not take out the line it happens to be on'); assert.deepEqual(lost.ends, ['quiet']);
  // Everyday wordings in small letters, and the shortest jobs: longer lessons once made it forget "delete eggs".
  assert.equal((await run(['can you take milk off the list please', 'i also want "buy bread" at the bottom'], list)).text, 'wash the car\npay the rent\nbuy bread\n');
  const plain = S.plainJobs(); let right = 0;
  for (const { job, text, want } of plain) if ((await run([job], `${text}\n`)).text.trim() === want) right++;
  assert.ok(right >= 0.95 * plain.length, `${right} of ${plain.length} of the shortest jobs`);
  for (const no of ['Make the milk line bold.', "Don't delete the milk line.", 'Sort the list.']) assert.equal((await run([no], list)).text, list, no);
  const odd = await run(['The weather was lovely yesterday.'], list);
  assert.equal(odd.text, list); assert.deepEqual(odd.ends, ['quiet']);
});

test('in the app, without Kimi: a message with jobs for a file asks once, and the own network does them', async () => {
  const cwd = tempDir('loopnet-'), home = tempDir('loopnet-home-'), file = path.join(cwd, 'list.txt');
  writeFileSync(file, 'buy milk\nwash the car\npay the rent\n');
  const { api } = await import('./helpers.mjs'), srv = await startServer({ cwd, env: { HOME: home, NEUROCLAW_COMMAND_LOOPS: 'on', NEUROCLAW_WORKSPACE: cwd } });
  try {
    assert.equal((await api(srv.url, '/api/open-model')).json.state, 'off', 'nothing configured: no Kimi, and nothing is downloaded');
    const reply = fetch(`${srv.url}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'In list.txt: delete the milk line; add "buy bread" at the end' }), signal: AbortSignal.timeout(60_000) }).then((r) => r.json());
    let asked = 0, over = false;
    void reply.finally(() => { over = true; }).catch(() => {});
    while (!over) {
      for (const a of (await api(srv.url, '/api/safety')).json.approvals.filter((x) => x.status === 'pending')) { asked++; await api(srv.url, `/api/safety/approvals/${a.id}/approve`, { method: 'POST', body: {} }); }
      await new Promise((r) => setTimeout(r, 200));
    }
    const { response } = await reply;
    assert.match(response, /run1 .*done[\s\S]*run2 .*done/);
    assert.equal(asked, 1);
    assert.equal(readFileSync(file, 'utf8'), 'wash the car\npay the rent\nbuy bread\n', response);
  } finally { await srv.stop(); removeDir(cwd); removeDir(home); }
});
