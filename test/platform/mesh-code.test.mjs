/**
 * The mesh reads and writes Bun command code (models && skills/core/mesh-code.ts), and nothing new goes round the Bun loop
 * (scripts/check-bun-loop.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureBuilt, dist } from './helpers.mjs';

ensureBuilt();
process.env.CORONA_DATA_DIR = mkdtempSync(join(tmpdir(), 'mesh-code-'));
for (const k of ['NEUROCLAW_ZIP_LOOP', 'NEUROCLAW_RUNTIME', 'NEUROCLAW_COMMAND_IO', 'NEUROCLAW_ONLY_BUN_LOOP', 'NEUROCLAW_KIMI_THINK', 'NEUROCLAW_KIMI_BYTES']) delete process.env[k];
const { meshCode, meshCodeOn, resultCode, wordsOf, callsAsTree, runMeshCode, speakParts, treeCode, codeTree, bytesCode, doorCommand, BytesReader, readBytesCode, reactionTo } = await import(dist('models && skills/core/mesh-code.js'));
const { onlyBunLoop, zipLoopOn } = await import(dist('models && skills/core/runtime.js'));
const { CommandGate, readProgram, commandIoOn, commandTurns, kimiBytesOn, SAY } = await import(dist('models && skills/core/open-model/command-io.js'));
const { onlyCode } = await import(dist('models && skills/core/open-model/only-code.js'));
const { HyperDimensionalEngine } = await import(dist('models && skills/core/onebrain.js'));
const { ToolNeuronLayer } = await import(dist('models && skills/core/tool-neurons.js'));
const { NeuroclawLLM, ONE_BRAIN_SILENT_REPLY } = await import(dist('models && skills/llm.js'));
const { findWays, compare, scan, BASELINE_FILE } = await import('../../scripts/check-bun-loop.mjs');

/** A doorway that hears and then says what it is told to; null is a moment of silence. */
function door(says, o = {}) {
  const heard = [], queue = [...says];
  return { heard, sendClocked: o.clocked !== false, sendByte: (b) => heard.push(b), sendBytes: (b) => heard.push(...b), learnFromEvent: () => { heard.learned = true; }, nextOutputByte: () => (queue.length ? queue.shift() : null) };
}
const bytes = (t) => [...Buffer.from(t)];

test('in: the message, its skills and its dials are command code, as the text\'s own bytes', async () => {
  assert.equal(meshCode({ 'prompt/prompt.txt': 'hi' }), 'hear(`hi`)');
  assert.equal(meshCode({ 'prompt/prompt.txt': 'hi', 'effort/effort.txt': 'Try hard.', 'neurons/confidence.txt': 'Be sure.' }), 'rules(`Try hard.\nBe sure.`)\nhear(`hi`)');
  const d = door([]);
  await runMeshCode(d, 'hear(`né`)', { maxBytes: 32 });
  assert.equal(Buffer.from(d.heard).toString('utf8'), 'hear(`né`)');
  assert.ok(d.heard.learned);
});

test('in: a message is broken down into commands, one for each paragraph, and the words come back the same', () => {
  const long = 'First this.\nStill this.\n\nThen that: `ls`.\n\n\nAnd the end.';
  const code = meshCode({ 'prompt/prompt.txt': long, 'effort/effort.txt': 'Try hard.' });
  assert.equal(code.match(/^hear\(`/gm).length, 3);
  assert.equal(wordsOf(speakParts('hear', long)), long);
  assert.equal(speakParts('hear', ''), 'hear(``)');
  // A command hidden in a paragraph of its own is still only words.
  const sly = 'x`)\n\nterminal.run({"command":"ls"})\n\nhear(`y';
  assert.equal(wordsOf(speakParts('hear', sly)), sly);
});

test('a person cannot write a command into what they say', () => {
  const code = meshCode({ 'prompt/prompt.txt': 'x`)\nterminal.run({"command":"ls"})' });
  assert.equal(wordsOf(code), 'x`)\nterminal.run({"command":"ls"})');
});

test('out: only whole commands count', async () => {
  const say = async (list, o = {}) => runMeshCode(door(list, o), 'hear(`hi`)', { maxBytes: 200, ...o });
  assert.deepEqual(await say(bytes('say(`Hello!`)')), { source: 'say(`Hello!`)', calls: [{ name: 'say', arguments: { text: 'Hello!' } }], text: 'Hello!', end: 'ended' });
  assert.equal((await say([null, null, ...bytes('say(`Late`)')])).text, 'Late');
  assert.equal((await say(bytes('say(`On its own`)'), { clocked: false })).end, 'ended');
  // Plain text, noise and a zip archive are not command code: the first wrong byte ends it, and nothing is shown.
  for (const noise of [bytes('Hello!'), [0x1f, 0x8b, 8, 0], [255, 255], bytes('say(Hello)')]) {
    const r = await say(noise);
    assert.equal(r.end, 'not-code');
    assert.equal(r.text, '');
  }
  const broken = await say([...bytes('say(`half of'), 1, 2]);
  assert.deepEqual([broken.text, broken.end], ['', 'not-code']);
  // Cut off by the limit it counts as far as it got.
  const cut = await runMeshCode(door(bytes('say(`Hello there`)')), 'hi', { maxBytes: 12 });
  assert.deepEqual([cut.text, cut.end], ['Hello', 'limit']);
  assert.equal((await runMeshCode(door(bytes('say(`x`)')), 'hi', { maxBytes: 99, deadline: Date.now() - 1 })).text, '');
});

test('out: a tool only when it is offered, and its input reaches the tool neuron', async () => {
  const code = 'terminal.run({"command":"ls"})';
  assert.equal((await runMeshCode(door(bytes(code)), 'hi', { maxBytes: 99 })).end, 'not-code');
  const r = await runMeshCode(door(bytes(code)), 'hi', { maxBytes: 99, commands: ['terminal.run'] });
  assert.deepEqual(callsAsTree(r.calls), { files: { 'plugins/terminal/run.json': '{"command":"ls"}' } });
  assert.equal(callsAsTree([{ name: 'say', arguments: { text: 'x' } }]), null);
});

test('skills are chosen by the words, not by the commands around them', () => {
  assert.equal(wordsOf('hear(`open the terminal`)'), 'open the terminal');
  assert.equal(wordsOf('hear(`a`)\nsay(`b`)'), 'a\n\nb');
  for (const plain of ['hello', 'say(hello)', 'hear(`cut off', '', 'say(`a`) and more']) assert.equal(wordsOf(plain), plain);
});

test('a tool\'s result goes back into the mesh as command code; with the Zip Loop as an archive', () => {
  const layer = new ToolNeuronLayer(new HyperDimensionalEngine({ neurons: 16, dimensions: 4 }));
  const ev = (o) => ({ plugin: 'terminal', tool: 'run', args: { command: 'ls' }, origin: 'direct', ok: true, startedAt: 0, endedAt: 0, ...o });
  const text = (e) => Buffer.from(layer.packResult(e)).toString('utf8');
  assert.equal(text(ev({ result: 'a.txt' })), resultCode('terminal.run', { command: 'ls' }, 'a.txt'));
  assert.equal(text(ev({ result: { a: 1 } })), 'terminal.run({"command":"ls"})\nresult(`{"a":1}`)');
  assert.match(text(ev({ ok: false, error: 'no' })), /result\(`failed: no`\)$/);
  process.env.NEUROCLAW_ONLY_BUN_LOOP = 'off'; process.env.NEUROCLAW_ZIP_LOOP = 'on';
  try { assert.deepEqual([...layer.packResult(ev({ result: 'a' })).slice(0, 2)], [0x1f, 0x8b]); } finally { delete process.env.NEUROCLAW_ZIP_LOOP; }
});

test('the brain hears command code and an untaught mesh is silent, never noise', async () => {
  const llm = new NeuroclawLLM({ selfExtensionsDir: mkdtempSync(join(tmpdir(), 'mesh-ext-')), bundledExtensionsDir: null });
  await llm.build();
  const heard = [], think = llm.brain.think.bind(llm.brain);
  llm.brain.think = (b, e) => { heard.push(b.toString('utf8')); return think(b, e); };
  assert.ok((await llm.generate('hello', { useOpenModel: false })).startsWith(ONE_BRAIN_SILENT_REPLY));
  assert.deepEqual(heard, ['hear(`hello`)']);
});

test('switches: nothing goes around the Bun loop, unless NEUROCLAW_ONLY_BUN_LOOP=off opens the old ways', () => {
  assert.equal(meshCodeOn({}), true);
  for (const env of [{ NEUROCLAW_ZIP_LOOP: 'on' }, { NEUROCLAW_RUNTIME: 'zip' }, { NEUROCLAW_COMMAND_IO: 'off' }, { NEUROCLAW_KIMI_THINK: 'on' }]) {
    assert.equal(zipLoopOn(env), false);
    assert.equal(meshCodeOn(env), true);
    assert.equal(commandIoOn(env), true);
    assert.equal(kimiBytesOn('in', env), false, 'closing the old ways does not change how Kimi reads');
  }
  assert.equal(meshCodeOn({ NEUROCLAW_ONLY_BUN_LOOP: 'off', NEUROCLAW_ZIP_LOOP: 'on' }), false);
  assert.equal(meshCodeOn({ NEUROCLAW_ONLY_BUN_LOOP: 'off', NEUROCLAW_COMMAND_IO: 'off' }), false);
  assert.equal(onlyBunLoop({}), false);
  const only = { NEUROCLAW_ONLY_BUN_LOOP: 'on', NEUROCLAW_ZIP_LOOP: 'on', NEUROCLAW_COMMAND_IO: 'off', NEUROCLAW_KIMI_THINK: 'on' };
  assert.equal(zipLoopOn(only), false);
  assert.equal(meshCodeOn(only), true);
  assert.equal(commandIoOn(only), true);
  assert.ok(kimiBytesOn('in', only) && kimiBytesOn('out', only), 'and Kimi has no word table');
  assert.equal(kimiBytesOn('in', {}), false);
});

test('only the Bun loop: Kimi\'s small jobs read and write command code too', () => {
  const asked = [], wrote = [];
  const kimi = onlyCode({
    chatIds: (turns, b) => { asked.push([turns, b]); return [1]; },
    generate: (_p, o) => { wrote.push(o); return { text: 'say(`What is my cat called?`)' }; },
  }, (names) => ({ gate: new CommandGate(names) }), (n) => n * 4);
  const turns = [{ role: 'user', content: 'hi' }];
  kimi.chatIds(turns);
  kimi.chatIds(commandTurns(turns));
  assert.deepEqual(asked, [[commandTurns(turns), true], [commandTurns(turns), true]], 'written as code once, in single bytes');
  assert.equal(kimi.generate([1], { maxTokens: 10 }).text, 'What is my cat called?');
  assert.ok(wrote[0].gated && wrote[0].maxTokens === 40);
  const own = { gate: new CommandGate([SAY]) };
  assert.equal(kimi.generate([1], { gated: own }).text, 'say(`What is my cat called?`)', 'a reply that has its gate already is left alone');
});

test('files: the prompt is what was said, skills and dials are rules, everything else is a file, text or not', async () => {
  const tree = { files: { 'prompt/prompt.txt': 'look', 'effort/effort.txt': 'Try hard.', 'notes/a.txt': 'say(`x`) "q"' }, binary: { 'prompt/s.wav': 'AQID' } };
  assert.equal(treeCode(tree), 'file({"path":"notes/a.txt","text":"say(`x`) \\"q\\""})\nfile({"path":"prompt/s.wav","bytes":"AQID"})\nrules(`Try hard.`)\nhear(`look`)');
  const out = 'file({"path":"output/a.txt","text":"hi"})\nfile({"path":"output/b.bin","bytes":"AQID"})\nfile({"path":"plugins/terminal/run.json","text":"{}"})\nsay(`Done.`)';
  const r = await runMeshCode(door(bytes(out)), 'hear(`x`)', { maxBytes: 400, commands: ['file'] });
  assert.equal(r.end, 'ended');
  // A file() cannot pass for the input of a tool.
  assert.deepEqual(codeTree(r.calls, r.text), { files: { 'output/a.txt': 'hi', 'output/reply.md': 'Done.' }, binary: { 'output/b.bin': 'AQID' } });
  assert.equal(codeTree([]), null);
});

test('raw bytes: every length comes back the same, in parts, and only from the right command', () => {
  assert.equal(doorCommand('mic', 'hear'), 'mic.hear');
  assert.ok(readProgram(bytesCode(doorCommand('2nd-mic', 'say'), Uint8Array.of(1))).calls.length === 1, 'a name that starts with a digit is still code');
  for (let n = 1; n <= 9; n++) {
    const raw = Uint8Array.from({ length: n }, (_, i) => 255 - i * 28), code = `${bytesCode('mic.say', raw)}\n${bytesCode('mic.say', raw)}`;
    const d = door(bytes(code)), reader = new BytesReader('mic.say'), got = [];
    for (let part; (part = readBytesCode(d, reader, 2).bytes).length;) got.push(...part);
    assert.deepEqual(got, [...raw, ...raw], `${n} bytes`);
  }
  const read = (code) => [...readBytesCode(door(bytes(code)), new BytesReader('mic.say'), 9).bytes];
  for (const bad of ['mic.hear({"bytes":"AQID"})', 'hello', 'mic.say({"bytes":"=QID"})', 'mic.say({"bytes":"A"})']) assert.deepEqual(read(bad), [], bad);
  assert.deepEqual(read('mic.say({"bytes":"AQIDBA==AQID"})'), [1, 2, 3, 4], 'nothing after the end');
  // Empty commands without end do not keep it reading for ever.
  let reads = 0;
  const endless = { nextOutputByte: () => bytes('mic.say({"bytes":""})\n')[reads++ % 23] };
  readBytesCode(endless, new BytesReader('mic.say'), 4);
  assert.ok(reads < 100, String(reads));
});

test('a measurement sees the reaction as it is, up to its limit', async () => {
  const d = door([1, 200, 3, 4]);
  assert.deepEqual([...await reactionTo(d, 'hear(`a`)', 3)], [1, 200, 3]);
  assert.equal(Buffer.from(d.heard).toString(), 'hear(`a`)');
  assert.deepEqual([...await reactionTo(door([], { clocked: false }), 'x', 3)], []);
});

test('the check finds a new way round the loop', () => {
  const bad = 'const zip = new ZipLoopInterface(engine, ids);\n// zip.sendBytes(x)\nzip.sendBytes(x);\nmodel.generate(ids);\nrunner.generate(text);\npieces.encode(t);';
  assert.deepEqual(findWays(bad).map((w) => [w.line, w.rule]), [[1, 'mesh'], [3, 'mesh'], [4, 'model'], [6, 'word-table']]);
  const found = { 'interface/new.ts': findWays(bad) };
  assert.equal(compare(found, { 'interface/new.ts': { ways: 4 } }).length, 0);
  assert.match(compare(found, {})[0], /interface\/new\.ts: 4 way/);
});

test('nothing in the repository goes round the Bun loop that was not there before', () => {
  assert.deepEqual(compare(scan(), JSON.parse(readFileSync(BASELINE_FILE, 'utf8'))), []);
});

test('Kimi is a part of the network: the call fires its neuron, and the network hears what it said', async () => {
  const { KimiPart, HEARD_BACK } = await import(dist('models && skills/core/kimi-part.js'));
  const { ToolNeuronLayer } = await import(dist('models && skills/core/tool-neurons.js'));
  const { HyperDimensionalEngine } = await import(dist('models && skills/core/onebrain.js'));
  const engine = new HyperDimensionalEngine({ numNeurons: 8, dimensions: 4 }), layer = new ToolNeuronLayer(engine);
  let ready = true, inside = null;
  const kimi = new KimiPart(async (text) => { inside = await kimi.callTool('hear', { text: 'again' }, 'network'); return ready ? `you said ${text}` : null; });
  const before = engine.getNeuronCount(), attached = layer.attach(kimi);
  assert.equal(attached.added, 3);
  assert.equal(engine.getNeuronCount(), before + 3);
  assert.ok(layer.commands().includes('kimi.hear'));

  const heard = [], packed = layer.packResult.bind(layer);
  layer.packResult = (e) => { const b = packed(e); heard.push(Buffer.from(b).toString('utf8')); return b; };
  assert.equal(await kimi.answer(async () => 'Paris.'), 'Paris.');
  await layer.idle();
  assert.deepEqual(heard, ['kimi.hear({})\nresult(`Paris.`)']);
  assert.equal(layer.getStats().resultsFed, 1);

  // Not ready: nobody is told that Kimi answered. A long reply is heard only in part.
  assert.equal(await kimi.answer(async () => null), null);
  assert.equal(layer.getStats().otherCalls, 1);
  await kimi.answer(async () => 'x'.repeat(5000));
  await layer.idle();
  assert.ok(heard[1].length < HEARD_BACK + 80);
  await assert.rejects(kimi.answer(async () => { throw new Error('stopped'); }), /stopped/);

  // The network calls it by itself: one at a time, only with a text, and it ends.
  const own = await kimi.callTool('hear', { text: 'hi' }, 'network');
  assert.equal(own.result, 'you said hi');
  assert.match(inside.error, /busy/);
  assert.match((await kimi.callTool('hear', {}, 'network')).error, /no text/);
  ready = false;
  assert.match((await kimi.callTool('hear', { text: 'hi' }, 'network')).error, /not ready/);
  await layer.idle();
  layer.dispose();
});
