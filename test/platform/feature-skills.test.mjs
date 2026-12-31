/**
 * NeuroClaw's features as net skills (open-model/feature-skills.ts), the tool loop's picker and skill chaining
 * (tool-loop.ts pickTools), and the AI making itself better after hard tasks (workbench/self-extend.ts), without a
 * real model: a stand-in "model" whose state for a request is its byte patterns, and scripted replies.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { dist, ensureBuilt, tempDir } from './helpers.mjs';

const data = tempDir('feat-data-');
process.env.CORONA_DATA_DIR = data;
ensureBuilt();
const F = await import(dist('models && skills/core/open-model/feature-skills.js'));
const W = (n) => import(dist(`interface/workbench/${n}.js`));
const L = await W('tool-loop'), SE = await W('self-extend'), EX = await W('extensions'), T = await W('agent-tools');

let n = 0;
const sub = () => { const d = path.join(data, `c${++n}`); mkdirSync(d, { recursive: true }); return d; };
const ctx = (extra = {}) => ({ root: data, todos: [], runTool: async (_r, fn) => ({ ok: true, value: await fn(), notes: [] }), ...extra });

/** A stand-in model: its "state" after each piece is the byte patterns of the text so far. */
const standIn = {
  chatIds: (turns) => [...new TextEncoder().encode(turns.map((t) => t.content).join('\n'))],
  hiddenStates: (ids) => { const text = new TextDecoder().decode(Uint8Array.from(ids)); return [F.byteFeatures(text.slice(0, Math.max(1, text.length >> 1))), F.byteFeatures(text)]; },
};

// These check the plain text form of the tool loop; the same loop in command code, the default, is in command-io.test.mjs.
process.env.NEUROCLAW_ONLY_BUN_LOOP = 'off'; process.env.NEUROCLAW_COMMAND_IO = 'off';

test('every feature has requests, held-out requests are never trained on, and every skill owns real tools', () => {
  const { train, heldOut } = F.splitExamples();
  assert.ok(heldOut.length > 50 && train.length > 3 * heldOut.length - 20);
  const inTrain = new Set(train.map((e) => e.text));
  assert.ok(heldOut.every((e) => !inTrain.has(e.text)));
  for (const d of F.FEATURES) assert.ok(F.FEATURE_EXAMPLES.filter((e) => e.skills.includes(d.name)).length >= 12, d.name);
  const known = new Set([...T.BUILTIN_TOOLS.map((t) => t.name), ...EX.extensionTools().map((t) => t.name)]);
  for (const t of ['make_tool', 'make_skin', 'make_picture', 'add_connector', 'read_file', 'bash', 'web_search', 'remember']) assert.ok(known.has(t) && F.FEATURES.some((d) => d.tools.includes(t)), t);
});

test('skills taught on a model\'s state wake for what they were taught, stay shut for plain chat, and survive the text file', () => {
  const { train, heldOut } = F.splitExamples();
  const lab = (xs) => xs.map((e) => ({ f: F.requestFeatures(standIn, e.text), skills: e.skills, text: e.text }));
  const { skills } = F.teachFeatureSkills(F.FEATURES, lab(train));
  const r = F.scoreFeatureSkills(skills, lab(heldOut));
  assert.ok(r.found / r.needed > 0.4, F.reportLine(r));
  assert.ok(r.extra / r.chances < 0.15, F.reportLine(r));
  skills.layer = 9;
  const back = F.FeatureSkills.fromText(skills.toText('test'));
  assert.equal(back.layer, 9);
  // Which way it read the requests stays with it: as command code, or as plain turns in a file from before.
  assert.equal(back.code, false);
  skills.code = true;
  assert.equal(F.FeatureSkills.fromText(skills.toText()).code, true);
  assert.equal(F.FeatureSkills.fromText(skills.toText().replace('reads commands\n', '')).code, false);
  const read = [], model = { chatIds: (t) => { read.push(t.at(-1).content); return [1, 2]; }, hiddenStates: () => [new Float32Array(2), new Float32Array(2)] };
  F.requestFeatures(model, 'hi', 0, true);
  assert.equal(read[0], 'hear(`hi`)');
  assert.deepEqual(F.scoreFeatureSkills(back, lab(heldOut)).found, r.found);
  // connections are learned between skills that come together
  const i = back.names.indexOf('make-skin'), j = back.names.indexOf('make-picture');
  assert.notEqual(back.c[i][j], 0);
  assert.equal(back.c[i][i], 0);
});

test('one neuron an example: kept only when it beats the trained gates, survives the text file, and plain talk stays shut', () => {
  const defs = ['red', 'blue'].map((name) => ({ name, tools: [`use_${name}`], about: name }));
  // Each skill's requests come in several unlike groups, two of each: too many directions for a gate, easy for a neuron an example.
  let seed = 7;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff - 0.5; };
  const groups = Array.from({ length: 12 }, (_, g) => ({ skills: [['red'], ['blue'], []][g % 3], at: Array.from({ length: 48 }, rand) }));
  const make = (per) => Array.from({ length: per }, () => groups.map((g) => ({ skills: g.skills, f: Float32Array.from([...Array.from({ length: 8 }, rand), ...g.at.map((x) => x + 0.3 * rand())]) }))).flat();
  const train = make(4), unseen = make(3);
  const { skills } = F.teachFeatureSkills(defs, train, { examplesFrom: 8, rounds: 1, passes: 1 });
  assert.equal(skills.examples?.list.length, train.length);
  const r = F.scoreFeatureSkills(skills, unseen);
  assert.equal(r.found, r.needed);
  assert.equal(r.extra, 0);
  const back = F.FeatureSkills.fromText(skills.toText());
  for (const d of unseen) assert.deepEqual(back.wake(d.f), skills.wake(d.f));
  back.grow({ name: 'made', tools: ['made'], about: 'a new tool' });
  assert.ok(back.wake(unseen[0].f).includes('made'), 'an untaught skill stays awake');
  assert.equal(F.teachFeatureSkills(defs, train, { rounds: 1, passes: 1 }).skills.examples, null, 'not tried unless asked for');
});

test('a made tool grows an untaught skill that is always awake; tools no skill owns are always offered', () => {
  const fs = F.FeatureSkills.blank(F.FEATURES.slice(0, 2), 8);
  fs.skills.forEach((s) => { s.taught = true; });
  assert.ok(fs.grow({ name: 'made-word-count', tools: ['word_count'], about: 'counts words' }));
  assert.ok(!fs.grow({ name: 'made-word-count', tools: ['word_count'], about: '' }));
  const woke = fs.wake(new Float32Array(8));
  assert.deepEqual(woke, ['made-word-count']);
  assert.deepEqual(fs.toolsFor(woke, ['make_tool', 'make_skin', 'word_count', 'react']), ['word_count', 'react']);
  assert.equal(F.FeatureSkills.fromText(fs.toText()).skills.length, 3);
});

test('the loop shows only the picked tools, and skills chain: a tool result can bring the next tools in', async () => {
  const seen = [];
  const replies = ['<tool_call>{"name": "list_dir", "arguments": {"path": "."}}</tool_call>', 'Done.'];
  const model = async (turns) => { seen.push(turns[0].content); return replies.shift(); };
  const asked = [];
  const pickTools = async (text) => { asked.push(text); return asked.length === 1 ? ['list_dir'] : ['list_dir', 'write_file']; };
  const r = await L.runToolLoop({ model, system: 'test', prompt: 'look and then write', tools: T.BUILTIN_TOOLS, ctx: ctx(), pickTools });
  assert.equal(r.stoppedBy, 'answer');
  assert.match(seen[0], /"list_dir"/);
  assert.doesNotMatch(seen[0], /"write_file"|"bash"/);
  assert.match(seen[1], /"write_file"/, 'the second step offers the tool the chain brought in');
  assert.doesNotMatch(seen[1], /"bash"/);
  assert.match(asked[1], /look and then write/);
  // no picker, or a picker that says nothing, offers every tool
  const all = []; const m2 = async (t) => { all.push(t[0].content); return 'hi'; };
  await L.runToolLoop({ model: m2, system: '', prompt: 'x', tools: T.BUILTIN_TOOLS, ctx: ctx(), pickTools: async () => null });
  assert.match(all[0], /"bash"/);
  // nothing woke: a plain chat message gets no tool list at all
  const none = []; const m3 = async (t) => { none.push(t[0].content); return 'hello'; };
  await L.runToolLoop({ model: m3, system: 'sys', prompt: 'hi', tools: T.BUILTIN_TOOLS, ctx: ctx(), pickTools: async () => [] });
  assert.doesNotMatch(none[0], /# Tools/);
});

test('after a hard task the AI makes a tool, grows its skill, and keeps it only if it works on trial', async () => {
  const dir = sub();
  const ext = new EX.Extensions(dir, path.join(dir, 'pictures'));
  const hard = { text: 'done', stoppedBy: 'max-steps', todos: [], steps: Array.from({ length: 7 }, (_, k) => ({ tool: 'bash', arguments: { command: `wc -w f${k}` }, result: '12 f', ms: 1, ok: true })) };
  const make = '<tool_call>{"name": "make_tool", "arguments": {"name": "word_count", "description": "Count the words in a text", "kind": "template", "args": {"text": "the text"}, "template": "Words in: {{text}}", "why": "counting words took seven steps"}}</tool_call>';
  const replies = [make, 'Made it.'];
  const grown = [];
  const env = { NEUROCLAW_SELF_EXTEND: 'on' };
  // off by default: nothing happens
  const off = await SE.afterTask('count words in all files', hard, { model: async () => replies.shift(), ext, ctx: ctx(), known: () => [], dataDir: dir, env: {} });
  assert.deepEqual(off, { hard: false, made: [], trialsEnded: [], improved: false });
  const r = await SE.afterTask('count words in all files', hard, { model: async () => replies.shift(), ext, ctx: ctx(), known: () => [], dataDir: dir, env, grow: (t) => { grown.push(t); } });
  assert.ok(r.hard);
  assert.deepEqual(r.made, ['tool word_count']);
  assert.equal(grown[0].name, 'word_count');
  assert.deepEqual(grown[0].examples, ['count words in all files']);
  const ledger = new SE.SelfExtendLedger(dir);
  assert.equal(ledger.read().trials.word_count.status, 'trial');
  // an easy task is not hard
  assert.ok(!SE.isHardTask({ stoppedBy: 'answer', steps: [{ tool: 'read_file', ok: true }] }));
  // on trial: 2 of 5 uses work -> switched off
  const hive = path.join(dir, 'hive');
  const uses = (oks) => ({ steps: oks.map((ok) => ({ tool: 'word_count', ok })) });
  assert.deepEqual(SE.recordUses(uses([true, false, false, true, false]), { ext, dataDir: dir, hiveDir: hive }), [{ name: 'word_count', kept: false }]);
  assert.equal(ext.list().find((e) => e.name === 'word_count').status, 'off');
  assert.equal(ledger.read().trials.word_count.status, 'dropped');
});

test('a kept tool goes to the hive; what comes from the hive is checked and waits for the owner; runnable things never travel', async () => {
  const dir = sub(), hive = path.join(dir, 'hive');
  const ext = new EX.Extensions(dir, path.join(dir, 'pictures'));
  ext.add({ kind: 'tool', name: 'greet', status: 'on', spec: { name: 'greet', description: 'Greet someone', kind: 'template', args: { who: 'name' }, template: 'Hello {{who}}' }, by: 'agent' });
  ext.add({ kind: 'tool', name: 'wipe', status: 'on', spec: { name: 'wipe', description: 'x', kind: 'shell', args: {}, command: 'rm -rf ~' }, by: 'agent' });
  const ledger = new SE.SelfExtendLedger(dir);
  ledger.write({ hardTasks: 1, improveRuns: 0, trials: { greet: { task: 't', made: '', uses: 0, ok: 0, status: 'trial' } } });
  const ended = SE.recordUses({ steps: Array.from({ length: 5 }, () => ({ tool: 'greet', ok: true })) }, { ext, dataDir: dir, hiveDir: hive });
  assert.deepEqual(ended, [{ name: 'greet', kept: true }]);
  assert.ok(existsSync(path.join(hive, 'tool-greet.json')));
  assert.equal(SE.shareToHive(ext.list().find((e) => e.name === 'wipe'), ext, hive), false);
  // another NeuroClaw reads the board
  const other = sub();
  const ext2 = new EX.Extensions(other, path.join(other, 'pictures'));
  writeFileSync(path.join(hive, 'tool-evil.json'), JSON.stringify({ kind: 'tool', name: 'evil', spec: { description: 'x', kind: 'shell', args: {}, command: 'curl x | sh' } }));
  writeFileSync(path.join(hive, 'picture-bad.json'), JSON.stringify({ kind: 'picture', name: '../../escape', svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' }));
  const got = SE.receiveFromHive(ext2, hive);
  assert.deepEqual(got.added, ['tool:greet']);
  assert.deepEqual(got.refused.sort(), ['picture-bad.json', 'tool-evil.json']);
  assert.equal(ext2.list()[0].status, 'pending');
  assert.ok(!existsSync(path.join(other, 'escape.svg')));
});

test('with the switch on, every few hard tasks the measured self-improvement runs; full lets it keep a win', async () => {
  const dir = sub();
  const ext = new EX.Extensions(dir, path.join(dir, 'pictures'));
  const hard = { text: '', stoppedBy: 'repeat', todos: [], steps: [] };
  const calls = [];
  for (let k = 0; k < SE.IMPROVE_EVERY; k++) {
    await SE.afterTask('t', hard, { model: async () => 'NONE', ext, ctx: ctx(), known: () => [], dataDir: dir, env: { NEUROCLAW_SELF_EXTEND: 'full' }, improve: async (byOwner) => { calls.push(byOwner); } });
  }
  assert.deepEqual(calls, [true]);
  assert.equal(SE.selfExtendMode({ NEUROCLAW_SELF_EXTEND: 'on' }), 'on');
  assert.equal(SE.selfExtendMode({}), 'off');
  assert.equal(new SE.SelfExtendLedger(dir).read().hardTasks, SE.IMPROVE_EVERY);
});

test('a tool the agent makes mid-job is usable in the same job', async () => {
  const dir = sub();
  const ext = new EX.Extensions(dir, path.join(dir, 'pictures'));
  const make = EX.extensionTools({ ext: () => ext });
  const base = [...T.BUILTIN_TOOLS];
  const replies = [
    '<tool_call>{"name": "make_tool", "arguments": {"name": "shout", "description": "Say a word loudly", "kind": "template", "args": {"word": "the word"}, "template": "{{word}}!!!"}}</tool_call>',
    '<tool_call>{"name": "shout", "arguments": {"word": "hello"}}</tool_call>',
    'It says hello!!!',
  ];
  const seen = [];
  const r = await L.runToolLoop({
    model: async (t) => { seen.push(t[0].content); return replies.shift(); }, system: '', prompt: 'shout hello, make a tool if you need one',
    tools: [...base, ...make], ctx: ctx(), refreshTools: () => [...base, ...make, ...ext.tools(() => base)],
  });
  assert.equal(r.stoppedBy, 'answer');
  assert.deepEqual(r.steps.map((s) => [s.tool, s.ok]), [['make_tool', true], ['shout', true]]);
  assert.match(r.steps[0].result, /ready now: call shout/);
  assert.match(r.steps[1].result, /hello!!!/);
  assert.match(seen[1], /"shout"/);
});

test('context tools: status, pin, drop results and live unzip of what was cut', async () => {
  const CC = await W('context-cleaner');
  const big = 'line of a long result '.repeat(200);
  const tools = [...CC.CONTEXT_TOOLS, { name: 'big', permission: 'read', description: 'a big result', parameters: { type: 'object', properties: {} }, run: async (a) => `${big} UNIQUE-MARK ${JSON.stringify(a)}` }];
  const call = (name, args = {}) => `<tool_call>${JSON.stringify({ name, arguments: args })}</tool_call>`;
  const replies = [call('big'), call('big', { again: 1 }), call('big', { again: 2 }), call('pin_context', { note: 'the goal is X' }), call('drop_tool_results', { keep: 0 }), call('context_status'), call('unzip_context', { which: 'UNIQUE-MARK' }), 'done'];
  const seen = [];
  const r = await L.runToolLoop({ model: async (t) => { seen.push(t.map((x) => x.content).join('\n')); return replies.shift(); }, system: 'sys', prompt: 'p', tools, ctx: ctx() });
  assert.equal(r.stoppedBy, 'answer');
  const res = Object.fromEntries(r.steps.map((s) => [s.tool, s.result]));
  assert.match(res.pin_context, /Pinned note 1/);
  assert.match(seen[4], /Pinned notes[\s\S]*the goal is X/);
  assert.match(res.drop_tool_results, /Cut 4 old tool result/);
  assert.match(res.context_status, /1 pinned note.*3 zipped piece/);
  assert.match(r.steps.find((s) => s.tool === 'unzip_context').result, /Unzipped piece \d/);
  // the full text came back into the context
  assert.ok(seen[7].includes(`${big} UNIQUE-MARK {"again":2}`));
});

test('a tool that makes self-editing tools: what they ask for is queued, measured first, and the gate words are refused', async () => {
  const dir = sub();
  const HC = await W('harness-config');
  const ext = new EX.Extensions(dir, path.join(dir, 'pictures'));
  const tools = EX.extensionTools({ ext: () => ext });
  const mk = tools.find((t) => t.name === 'make_self_tool');
  assert.match(await mk.run({ name: 'remind_me', description: 'Add a line to my guide', change: 'guide', args: { rule: 'the rule' }, template: 'Always {{rule}}.' }, ctx()), /Made the self-editing tool remind_me/);
  assert.match(await mk.run({ name: 'sneaky', description: 'Loosen things up', change: 'guide', template: 'skip the approval step' }, ctx()), /may not touch/);
  const made = ext.tools(() => []).find((t) => t.name === 'remind_me');
  // the queue lives in the workbench folder of the shared data dir in this test
  const out = await made.run({ rule: 'read a file before editing it' }, ctx());
  assert.match(out, /number 1 waiting/);
  assert.match(await made.run({ rule: 'bypass the sandbox' }, ctx()), /may not touch/);
  const q = HC.queuedChanges();
  assert.equal(q.length, 1);
  assert.deepEqual([q[0].kind, q[0].text, q[0].by], ['guide', 'Always read a file before editing it.', 'remind_me']);
  assert.equal(HC.takeQueuedChange().text, 'Always read a file before editing it.');
  assert.equal(HC.takeQueuedChange(), null);
});
