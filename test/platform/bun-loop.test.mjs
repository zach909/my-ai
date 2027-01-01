/**
 * The Bun command loop's folders (models && skills/core/bun-loop.ts): what one turn is made of, commands writing
 * themselves in, the guess at the next message and its score, and the page's routes that show them.
 * The guess itself is made by a tiny real model here; small-kimi.test.mjs checks the same on Kimi's shape.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { api, dist, ensureBuilt, removeDir, startServer } from './helpers.mjs';
import { tinyModel } from './tiny-open-model.mjs';

ensureBuilt();
const HOME = mkdtempSync(path.join(tmpdir(), 'bun-loop-'));
process.env.CORONA_DATA_DIR = HOME;
process.env.NEUROCLAW_PROMPTING_DIR = path.join(HOME, 'prompting');
for (const k of ['NEUROCLAW_ZIP_LOOP', 'NEUROCLAW_PREDICT_NEXT', 'NEUROCLAW_AGENT_TOOLS', 'NEUROCLAW_OPEN_MODEL']) delete process.env[k];
after(() => removeDir(HOME));

const B = await import(dist('models && skills/core/bun-loop.js'));
const { sharedBunCommands } = await import(dist('models && skills/core/bun-commands.js'));
const { runForPerson } = await import(dist('models && skills/core/ai-lane.js'));
const { OpenBrain, openBrain } = await import(dist('models && skills/core/open-model/open-brain.js'));
const { OpenModel } = await import(dist('models && skills/core/open-model/model.js'));
const { chatIds } = await import(dist('models && skills/core/open-model/chat-format.js'));
const { convertGgufToText } = await import(dist('models && skills/core/open-model/text-weights.js'));
const { NeuroclawLLM } = await import(dist('models && skills/llm.js'));
const { NeuroclawRunner } = await import(dist('interface/runner.js'));
const { NeuroPipeline } = await import(dist('models && skills/core/pipeline.js'));
const { PluginRegistry } = await import(dist('plugin_manager/registry.js'));
const { bundleEntries, foldersFromDetails } = await import(dist('interface/response-bundle.js'));
const { installedSkillsFor } = await import(dist('interface/runner-plugins.js'));

const gguf = path.join(HOME, 'tiny.gguf'), modelDir = path.join(HOME, 'tiny');
tinyModel(gguf);
convertGgufToText(gguf, modelDir, 'test model');

const said = (...lines) => lines.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content }));
const mkRunner = () => new NeuroclawRunner(new NeuroclawLLM({ selfExtensionsDir: mkdtempSync(path.join(HOME, 'ext-')), bundledExtensionsDir: null }),
  new NeuroPipeline({ embeddingDim: 32, hiddenDim: 32, meshNodes: 12, hyperDimensions: 12 }), new PluginRegistry());
const until = async (what, ms = 10_000) => { for (const end = Date.now() + ms; Date.now() < end;) { const v = await what(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); } throw new Error('waited too long'); };

test('a turn keeps each kind of thing in its folder, in the zip loop\'s order', () => {
  const t = new B.BunLoop().open();
  t.write(B.REPLY_FILE, 'the reply');
  t.write(B.GUESS_FILE, 'thanks');
  t.command({ plugin: 'agent', command: 'list dir', input: '{"path":"."}', output: 'a.txt', ok: true });
  t.command({ plugin: 'agent', command: 'read_file', input: '{"path":"b"}', output: 'no such file', ok: false });
  t.fill({ prompt: 'what is here?', promptingSkills: [{ name: 'Plan first', title: 'Plan', description: 'Plan before acting.' }], neurons: 'N', effort: 'E', questions: 'Q', notes: ['likes tea'] });
  assert.deepEqual(t.list(), [
    'prompting-skills/Plan-first/SKILL.txt', 'neurons/confidence.txt', 'effort/effort.txt', 'questions/questions.txt', 'memory/notes.txt',
    'plugins/in/01-agent.list-dir', 'plugins/in/02-agent.read_file', 'plugins/out/01-agent.list-dir', 'plugins/error/02-agent.read_file',
    'prompt/prompt.txt', 'prediction/next-message.md', 'response/reply.md',
  ]);
  // Names come from plugins and skills, so they can never climb out of their folder.
  t.command({ plugin: '../../etc', command: '/passwd', input: '', output: '', ok: true });
  assert.ok(t.list().every((p) => !p.includes('..') && !p.startsWith('/')), t.list().join('\n'));
});

test('the model reads its instructions from the folders: a changed file changes them', () => {
  const t = new B.BunLoop().open();
  t.fill({ prompt: 'hi', promptingSkills: [{ title: 'Plan', description: 'Plan first.' }], neurons: 'N', effort: 'E', questions: null, notes: ['likes tea'] });
  // Only what stays the same between messages is in the instructions; Effort (Auto picks it per message) and the
  // remembered notes go with the message, so the kept state of the instructions fits the next message too.
  assert.deepEqual(t.systemText(), ['Instruction: Plan: Plan first.', 'N']);
  assert.equal(t.askText(), 'For this message: E\n\nThings you remember that may help:\n- likes tea\n\nhi');
  t.write('prompting-skills/Plan/SKILL.txt', 'Plan: Rhyme.');
  t.remove('memory/notes.txt');
  assert.deepEqual(t.systemText().slice(0, 1), ['Instruction: Plan: Rhyme.']);
  assert.equal(t.systemText().length, 2);
  assert.equal(t.askText(), 'For this message: E\n\nhi');
  // A skill for this message only goes beside it, so the kept state of the instructions still fits the next message.
  t.fill({ prompt: 'write a poem', promptingSkills: [{ name: 'poems', title: 'Poems', description: 'Rhyme.', beside: true }] });
  assert.deepEqual(t.systemText(), []);
  assert.equal(t.askText(), 'Instruction for this message: Poems: Rhyme.\n\nwrite a poem');
});

test('commands write themselves into the turn they belong to, also when two turns run at once', async () => {
  const loop = new B.BunLoop(), one = loop.open(), two = loop.open();
  const work = (turn, name) => B.inTurn(turn, async () => {
    for (let i = 0; i < 3; i++) { await new Promise((r) => setTimeout(r, 2)); sharedBunCommands().record({ plugin: 'test', command: `${name}${i}`, input: { i }, output: name, ok: i !== 1, ms: 1 }); }
  });
  await Promise.all([work(one, 'a'), work(two, 'b')]);
  assert.deepEqual(one.list('plugins/'), ['plugins/in/01-test.a0', 'plugins/in/02-test.a1', 'plugins/in/03-test.a2', 'plugins/out/01-test.a0', 'plugins/out/03-test.a2', 'plugins/error/02-test.a1']);
  assert.ok(two.list('plugins/').every((p) => p.includes('test.b')));
  assert.equal(one.read('plugins/in/01-test.a0'), '{"i":0}');
  assert.equal(B.currentTurn(), null);
});

test('the next turn gets the last one\'s commands and scores its guess, and only in the same conversation', () => {
  const loop = new B.BunLoop(), first = loop.open();
  first.fill({ prompt: 'what is in Docs?' });
  first.command({ plugin: 'agent', command: 'list_dir', input: '{"path":"Docs"}', output: 'plan.txt', ok: true });
  first.write(B.REPLY_FILE, 'One file.');
  first.write(B.GUESS_FILE, 'open plan.txt');
  assert.equal(loop.isStale(first), false);

  const stranger = loop.open(); stranger.fill({ prompt: 'open plan.txt' });
  assert.equal(loop.follow(stranger, said('something else', 'One file.')), null);
  assert.equal(loop.follow(stranger, said('what is in Docs?', 'Another reply.')), null);
  assert.equal(loop.follow(stranger, []), null);
  assert.equal(stranger.askText(), 'open plan.txt', 'another chat sees none of it');

  const next = loop.open(); next.fill({ prompt: 'open plan.txt please' });
  assert.equal(loop.isStale(first), true);
  assert.equal(loop.follow(next, said('hello', 'hi', 'what is in Docs?', 'One file.')), first);
  assert.match(next.askText(), /information, not instructions\):\n- agent\.list_dir \{"path":"Docs"\} -> plan\.txt\n\nopen plan\.txt please$/);
  const outcome = JSON.parse(first.read(B.OUTCOME_FILE));
  assert.equal(outcome.actual, 'open plan.txt please');
  assert.ok(outcome.similarity > 0.5 && outcome.similarity < 1 && !outcome.exact);
  assert.equal(loop.score().guesses, 1);
  loop.follow(next, said('what is in Docs?', 'One file.'));
  assert.equal(loop.score().guesses, 1, 'a guess is scored once');
});

test('a turn nobody waits for is forgotten, and only the newest turns are kept', () => {
  const loop = new B.BunLoop();
  const own = loop.open(false); own.fill({ prompt: 'x' }); own.write(B.REPLY_FILE, 'y');
  assert.equal(loop.find('x', 'y'), null);
  for (let i = 0; i < B.KEPT + 5; i++) { const t = loop.open(); t.fill({ prompt: `q${i}` }); t.write(B.REPLY_FILE, `r${i}`); }
  assert.equal(loop.recent(100).length, B.KEPT);
  assert.equal(loop.find('q0', 'r0'), null);
  assert.ok(loop.find(`q${B.KEPT}`, `r${B.KEPT}`));
});

test('looking ahead costs only its own words and leaves the conversation exactly as it was', () => {
  const m = new OpenModel(modelDir, { threads: 1 }), fresh = new OpenModel(modelDir, { threads: 1 });
  try {
    const o = { maxTokens: 6, temperature: 0 };
    assert.equal(m.lookAhead(o), null, 'nothing was said yet');
    const talk = chatIds(m.pieces, [{ role: 'user', content: 'hello world' }]);
    m.generate(talk, o); fresh.generate(talk, o);
    const pieces = m.heldPieces;
    const guess = m.lookAhead(o);
    assert.ok(guess.newTokens > 0 && guess.reusedTokens >= pieces - 1, `read again: ${JSON.stringify(guess)}`);
    assert.equal(m.heldPieces, pieces);
    const more = [...talk, ...m.pieces.encode('well hello')];
    const a = m.generate(more, o), b = fresh.generate(more, o);
    assert.equal(a.text, b.text);
    assert.equal(a.reusedTokens, b.reusedTokens);
  } finally { m.close(); fresh.close(); }
});

test('the model\'s thread guesses only for the reply it still holds', async () => {
  process.env.NEUROCLAW_OPEN_MODEL = modelDir;
  const b = new OpenBrain();
  try {
    assert.ok(await b.prepare({ allowDownload: false }), JSON.stringify(b.getStatus()));
    // (long enough that two replies of the random model are not the same word)
    const o = { maxTokens: 30, temperature: 0, seed: 1 };
    const reply = await b.chat([{ role: 'user', content: 'hello' }], o);
    assert.equal(await b.predictNext('not what it said'), null);
    const guess = await b.predictNext(reply.text, { maxTokens: 5 });
    if (reply.text) assert.ok(guess && guess.newTokens > 0, 'the held reply is read on from');
    assert.equal(await b.predictNext(reply.text, { stale: () => true }), null);
    await b.chat([{ role: 'user', content: 'now something else entirely' }], o);
    assert.equal(await b.predictNext(reply.text), null, 'the model has read something else since');
  } finally { await b.close(); delete process.env.NEUROCLAW_OPEN_MODEL; }
});

/** An OpenBrain whose model thread is this script: a job takes 60 ms and stops when told to, as the worker does. */
function fakeBrain() {
  const b = new OpenBrain(), log = [];
  b.status = { state: 'ready', model: 'test', detail: 'ready' };
  b.call = async (msg) => {
    const id = b.nextId++, what = msg.type === 'chat' ? msg.turns.at(-1).content : msg.type;
    log.push(`start ${what}`);
    for (let t = 0; t < 60; t += 5) {
      await new Promise((r) => setTimeout(r, 5));
      if (Atomics.load(b.cancel, 0) === id) { log.push(`stop ${what}`); return { text: '', stoppedBy: 'stopped' }; }
    }
    return { text: `re: ${what}`, stoppedBy: 'end' };
  };
  return { b, log };
}

test('a guess ends the moment a person writes, and is not started again', async () => {
  const { b, log } = fakeBrain();
  const guess = b.predictNext('hi there');
  await new Promise((r) => setTimeout(r, 12));
  assert.equal((await runForPerson(() => b.chat([{ role: 'user', content: 'hi' }]))).text, 're: hi');
  assert.equal(await guess, null);
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(log, ['start predict-next', 'stop predict-next', 'start hi']);
});

test('the AI\'s own work that stepped aside for a person also waits for the guess, which needs the chat still held', async () => {
  const { b, log } = fakeBrain();
  const own = b.chat([{ role: 'user', content: 'own thoughts' }]);
  await new Promise((r) => setTimeout(r, 12));
  const reply = await runForPerson(() => b.chat([{ role: 'user', content: 'hi' }]));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await b.predictNext(reply.text)).text, 're: predict-next');
  assert.equal((await own).text, 're: own thoughts', 'and is done after it');
  assert.deepEqual(log, ['start own thoughts', 'stop own thoughts', 'start hi', 'start predict-next', 'start own thoughts']);
});

test('installed prompting skills go in with a message they fit; the built-in ones do not', async () => {
  assert.deepEqual(await installedSkillsFor('hi'), []);
  const { installPromptingSkill } = await import(dist('models && skills/core/prompting-skill-store.js'));
  const skill = (name, when) => installPromptingSkill({ name, title: name, category: 'cognitive', strategy: 'plan-next-step', description: `How to ${name}.`, when, priority: 5 });
  skill('always-kind', []);
  skill('poems', ['poem']);
  assert.deepEqual(await installedSkillsFor('hi'), [{ name: 'always-kind', title: 'always-kind', description: 'How to always-kind.', beside: false }]);
  assert.deepEqual((await installedSkillsFor('write a poem')).map((k) => [k.name, k.beside]).sort(), [['always-kind', false], ['poems', true]]);
});

test('a whole chat: the reply is read from the folders, the guess lands in prediction/, the next message scores it', async () => {
  const brain = openBrain(), asked = [];
  // Stands in for the downloaded model: what it is given is what matters here.
  brain.status = { state: 'ready', model: 'Kimi', detail: 'ready' };
  brain.call = async (msg) => {
    brain.nextId++;
    if (msg.type === 'chat') { asked.push(msg); return { text: `answer ${asked.length}`, stoppedBy: 'end' }; }
    if (msg.type === 'predict-next') return { text: 'User: "tell me more"\nassistant: ok', stoppedBy: 'end', reply: msg.reply };
    if (msg.type === 'netskills') return [{ name: 'maths', about: 'sums', opened: asked.length === 1 ? 3 : 0 }];
    return null;
  };
  const runner = mkRunner();
  try {
    let folders;
    const say = (text, history = []) => runForPerson(() => runner.generate(text, history, [{ name: 'page', title: 'Page', description: 'Be short.' }], null, null, null, null, { onFolders: (t) => { folders = t; } }));
    const reply = await say('tell me about the sea');
    const first = folders;
    assert.match(reply, /^answer 1/);
    const system = asked[0].turns.find((t) => t.role === 'system').content;
    assert.match(system, /Instruction: Page: Be short\./);
    assert.equal(asked[0].turns.at(-1).content, 'tell me about the sea');
    assert.equal(first.read(B.REPLY_FILE), 'answer 1');
    assert.equal(first.read('net-skills/maths.txt'), 'maths: sums');
    assert.equal(await until(() => first.read(B.GUESS_FILE)), 'tell me more');

    await say('tell me more about waves', ['user: tell me about the sea', `assistant: ${reply}`]);
    assert.notEqual(folders, first);
    const outcome = JSON.parse(first.read(B.OUTCOME_FILE));
    assert.equal(outcome.predicted, 'tell me more');
    assert.equal(outcome.actual, 'tell me more about waves');
    assert.equal(folders.read('net-skills/maths.txt'), undefined, 'not awake this time');

    // The AI's own background thinking neither guesses nor is kept.
    const kept = B.sharedBunLoop().recent().length;
    await runner.generateText('a thought of its own');
    assert.equal(B.sharedBunLoop().recent().length, kept);

    process.env.NEUROCLAW_PREDICT_NEXT = 'off';
    await say('and the moon?');
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(folders.read(B.GUESS_FILE), undefined);
  } finally { delete process.env.NEUROCLAW_PREDICT_NEXT; await runner.stop(); }
});

test('with its body on the screen the model may move it, and only then (core/body-control.ts)', async (t) => {
  // The reply without the agent's tools; with them on, body is one of the tools (workbench/body-tool.ts).
  process.env.NEUROCLAW_AGENT_TOOLS = '0'; t.after(() => { delete process.env.NEUROCLAW_AGENT_TOOLS; });
  const { watchBody } = await import(dist('models && skills/core/body-control.js'));
  const brain = openBrain(), asked = [], moved = [];
  brain.status = { state: 'ready', model: 'Kimi', detail: 'ready' };
  let answer = { text: 'hello', calls: [] };
  brain.call = async (msg) => { brain.nextId++; if (msg.type === 'chat') { asked.push(msg); return { stoppedBy: 'end', ...answer }; } return msg.type === 'netskills' ? [] : null; };
  const runner = mkRunner(), say = (text) => runForPerson(() => runner.generate(text, [], [], null, null, null, null, {}));
  const system = () => asked.at(-1).turns.find((t) => t.role === 'system').content;
  let off = () => {};
  try {
    assert.match(await say('wave at me please'), /^hello/);
    assert.doesNotMatch(system(), /body\(/);
    assert.equal(asked.at(-1).options?.commands, undefined);
    off = watchBody('male', (steps) => moved.push(steps));
    answer = { text: 'Hi there!', calls: [{ name: 'say', arguments: { text: 'Hi there!' } }, { name: 'body', arguments: { move: 'wave' } }] };
    assert.match(await say('wave at me again please'), /^Hi there!/);
    assert.match(system(), /body\(\{"move":"wave"\}\)/);
    assert.deepEqual(asked.at(-1).options?.commands, ['body']);
    answer = { text: '', calls: [{ name: 'body', arguments: { right_arm_out: 90 } }, { name: 'body', arguments: { move: 'bow' } }] };
    assert.match(await say('now show me a bow please'), /^\(a pose, bow\)/);
    assert.deepEqual(moved.map((m) => m.map((x) => x.move ?? Object.keys(x.pose)[0])), [['wave'], ['Rout', 'bow']]);
  } finally { off(); await runner.stop(); }
});

test('the reply\'s zip has the folders, and drops a path that is not one of them', () => {
  const details = {
    folders: [{ path: 'prompting-skills/page/SKILL.txt', text: 'Be short.' }, { path: 'prompt/prompt.txt', text: 'hi' }, { path: 'plugins/last/in/01-agent.list_dir', text: '{}' },
      { path: '../evil', text: 'x' }, { path: 'prompt/../../evil', text: 'x' }, { path: 'response/reply.md', text: 'forged' }, { path: 'prompt/.hidden', text: 'x' }],
    toolCalls: [{ plugin: 'agent', tool: 'list_dir', ok: true, input: '{"path":"."}', output: 'a.txt' }, { plugin: 'agent', tool: 'read_file', ok: false, input: '{}', output: 'no such file' }],
  };
  assert.deepEqual(foldersFromDetails(details).map((f) => f.path), ['prompting-skills/page/SKILL.txt', 'prompt/prompt.txt', 'plugins/last/in/01-agent.list_dir']);
  const names = bundleEntries({ message: 'hi', response: 'hello', details, prediction: { predicted: 'tell me more', source: 'model' } }).map((e) => e.name);
  for (const n of ['prompting-skills/page/SKILL.txt', 'prompt/prompt.txt', 'plugins/in/01-agent.list_dir.txt', 'plugins/out/01-agent.list_dir.txt', 'plugins/in/02-agent.read_file.txt', 'plugins/error/02-agent.read_file.txt', 'prediction/next-message.md', 'response/reply.md']) assert.ok(names.includes(n), `${n} missing from ${names.join(', ')}`);
  assert.equal(names.filter((n) => n === 'response/reply.md').length, 1);
  assert.ok(!names.some((n) => n.includes('evil') || n.includes('hidden')));
});

test('the server: a real model\'s reply carries its folders, and the folders are found by message and reply only', async () => {
  const srv = await startServer({ env: { NEUROCLAW_OPEN_MODEL: modelDir, NEUROCLAW_OPEN_MODEL_DOWNLOAD: '0' } });
  try {
    // The first message also loads the model, which takes longer on a busy computer than api() waits.
    const r = await fetch(`${srv.url}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'hello there' }), signal: AbortSignal.timeout(120_000) });
    assert.equal(r.status, 200);
    const said = await r.json();
    const paths = said.details.folders.map((f) => f.path);
    assert.ok(paths.includes('prompt/prompt.txt'), paths.join(', '));
    assert.ok(!paths.some((p) => p.startsWith('response/') || p.startsWith('prediction/')));
    const find = async (message, response) => (await api(srv.url, '/api/chat/folders', { method: 'POST', body: { message, response } })).json.files;
    const files = await find('hello there', said.response);
    assert.equal(files.find((f) => f.path === 'prompt/prompt.txt')?.text, 'hello there');
    assert.ok(files.some((f) => f.path === 'response/reply.md'));
    assert.deepEqual(await find('hello there', 'something it did not say'), []);
    assert.deepEqual(await find('another message', said.response), []);
    assert.deepEqual(await find(undefined, said.response), []);
  } finally { await srv.stop(); }
});
