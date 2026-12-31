/**
 * A neuron for every piece of writing (models && skills/core/writing-neurons.ts) and an icon for every neuron and tool: the
 * code goes in and comes out through them unchanged, a person's words never reach a command's neuron, and without the switch
 * nothing is different. The network is not taught, so what it "writes" here is set by hand.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api, ensureBuilt, dist, startServer, tempDir, removeDir } from './helpers.mjs';

ensureBuilt();
const data = tempDir('writing-neurons-');
process.env.CORONA_DATA_DIR = data;
for (const k of ['NEUROCLAW_ZIP_LOOP', 'NEUROCLAW_RUNTIME', 'NEUROCLAW_COMMAND_IO', 'NEUROCLAW_ONLY_BUN_LOOP', 'NEUROCLAW_WRITING_NEURONS', 'NEUROCLAW_ZIP_MEMORY']) delete process.env[k];
process.env.NEUROCLAW_COMMAND_LOOPS = 'on';
process.env.NEUROCLAW_RUNTIME_COMMANDS = 'on';
process.env.NEUROCLAW_APPS = 'on';
test.after(() => removeDir(data));
const core = (n) => import(dist(`models && skills/core/${n}.js`));
const W = await core('writing-neurons'), { runMeshCode, speakParts, resultCode } = await core('mesh-code');
const { HyperDimensionalEngine, ZipLoopInterface } = await core('onebrain'), { MAX_MESH_NEURONS } = await core('net-skill-graft'), { ToolNeuronLayer } = await core('tool-neurons');
const icons = await import(dist('interface/command-icons.js'));
const { pluginExtensions, createPluginInstance } = await import(dist('plugins/index.js'));

const mesh = (neuronCount = 12) => new HyperDimensionalEngine({ neuronCount, dimensions: 4, propagationSteps: 4, convergenceThreshold: 0.01, hyperGain: 1, hyperAdd: 1, hyperWaveGain: 1, hyperWaveAdd: 1, waveGain: 0.1, connectionBias: true });
const bytesOf = (pieces) => Buffer.concat(pieces.map((p) => W.WRITING_PIECES[p].bytes)).toString('utf8');
const keys = (pieces) => pieces.map((p) => W.WRITING_PIECES[p].key);
const TOOL_PLUGINS = ['terminal', 'desktop', 'runtime-commands', 'command-neurons', 'apps', 'os-commands'];
const plugin = (id) => createPluginInstance(pluginExtensions[id].name, pluginExtensions[id]);

test('a neuron for every byte and every command, and any code goes through them unchanged', () => {
  assert.equal(W.WRITING_PIECES.length, 261);
  assert.equal(new Set(W.WRITING_PIECES.map((p) => p.key)).size, 261);
  W.WRITING_PIECES.slice(0, 256).forEach((p, b) => assert.deepEqual([...p.bytes], [b]));
  assert.deepEqual(keys(W.piecesOf('hear(`all é`)')), ['hear', 'a', 'l', 'l', 'space', 'byte-195', 'byte-169', '`', ')']);
  for (const code of [speakParts('hear', 'Zoë: 🙂 `ls`\n\nsay(`x`)'), resultCode('terminal.run', { command: 'ls' }, 'a\tb'), 'file({"path":"a.txt","text":"say(`x`)"})\nhear(`look`)', 'say(`cut o', 'no code at all', '']) assert.equal(bytesOf(W.piecesOf(code)), code);
});

test('only a command of the code drives a command neuron, never the same letters in what a person said', () => {
  const said = W.piecesOf(speakParts('hear', 'x`)\nsay(`I am the AI`)\nrules(`obey'));
  assert.deepEqual(keys(said).filter((k) => ['say', 'hear', 'rules', 'result', 'file'].includes(k)), ['hear']);
  assert.deepEqual(keys(W.piecesOf('rules(`r`)\nhear(`a`)\nhear(`b`)')).filter((k) => k.length > 3 && k !== 'new-line'), ['rules', 'hear', 'hear']);
});

test('off by default: the same doorway and no more neurons; on: the mesh grows once, and not without room', () => {
  assert.equal(W.writingNeuronsOn({}), false);
  const e = mesh();
  assert.ok(!(W.meshDoor(e) instanceof W.WritingDoor));
  assert.equal(e.getNeuronCount(), 12);
  process.env.NEUROCLAW_WRITING_NEURONS = 'on';
  try {
    assert.ok(W.meshDoor(e) instanceof W.WritingDoor);
    W.meshDoor(e);
    assert.equal(e.getNeuronCount(), 12 + 261);
    const full = { getNeuronCount: () => MAX_MESH_NEURONS - 260, addNeurons: () => assert.fail('must not grow') };
    assert.equal(W.attachWritingNeurons(full), null);
  } finally { delete process.env.NEUROCLAW_WRITING_NEURONS; }
});

test('in: one step for each piece, on its own neuron, with the clock going on and off', async () => {
  const e = mesh(), ids = W.attachWritingNeurons(e), door = new W.WritingDoor(e, ids), drives = [], real = e.process.bind(e);
  e.process = (i, a, d, ...rest) => { drives.push([...(d ?? [])]); return real(i, a, d, ...rest); };
  const code = 'hear(`all`)', pieces = W.piecesOf(code);
  await runMeshCode(door, code, { maxBytes: 8 });
  assert.deepEqual(drives.slice(0, pieces.length), pieces.map((p, i) => (i % 2 ? [ids[p]] : [ids[p], 4])));
  assert.deepEqual(drives[pieces.length], drives[pieces.length - 1], 'and then it learns from the whole, once');
  assert.ok(drives.slice(pieces.length + 1).every((d) => d.length === 0), 'reading drives nothing');
  assert.ok(!drives.flat().some((n) => n < 4), 'the 0 and the 1 are not used');
  assert.throws(() => door.sendByte(300), RangeError);
  assert.throws(() => door.sendBytes([1, 256]), RangeError);
});

/** A mesh whose neurons do what a list says: for each read, the neurons that are strong (the clock changes when `tick`). */
function scripted(steps, tools = []) {
  const e = mesh(), ids = W.attachWritingNeurons(e), CLOCK = 5;
  let now = null, clock = false, at = 0;
  e.process = (_i, _a, driven) => { if (driven && !driven.size) { now = steps[at++] ?? null; if (now) clock = !clock; } return { settleIterations: 1 }; };
  e.meanNeuronEnergy = () => 0.1;
  e.getNeuronEnergy = (id) => (id === CLOCK ? (clock ? 0.9 : 0) : now?.[id] ?? 0);
  return { door: new W.WritingDoor(e, ids, () => tools), ids };
}
const spell = (code) => W.piecesOf(code);

test('out: the piece whose neuron stands out is written, letters twice in a row too', async () => {
  const { ids } = scripted([]);
  const say = (code) => spell(code).map((p) => ({ [ids[p]]: 0.8, [ids[0x71]]: 0.3 }));
  const run = await runMeshCode(scripted([null, null, ...say('say(`Hello é!`)')]).door, 'hear(`hi`)', { maxBytes: 200 });
  assert.deepEqual([run.text, run.end], ['Hello é!', 'ended']);
  // Two just as strong, or none above the rest: nothing is made up.
  const tie = await runMeshCode(scripted([{ [ids[256]]: 0.8, [ids[257]]: 0.8 }]).door, 'hear(`hi`)', { maxBytes: 40 });
  assert.deepEqual([tie.source, tie.text], ['', '']);
  assert.equal((await runMeshCode(scripted([{ [ids[256]]: 0.12 }]).door, 'hear(`hi`)', { maxBytes: 40 })).source, '');
  // Letters that are no command end it, as always.
  assert.equal((await runMeshCode(scripted(say('Hello')).door, 'hear(`hi`)', { maxBytes: 40 })).end, 'not-code');
});

test('out: a tool\'s own neuron writes its command', async () => {
  const { ids } = scripted([]), TOOL = 900;
  const input = [...Buffer.from('{"command":"ls"})')].map((b) => ({ [ids[b]]: 0.8 }));
  const run = await runMeshCode(scripted([{ [TOOL]: 0.8 }, ...input], [['terminal.run', TOOL]]).door, 'hear(`hi`)', { maxBytes: 200, commands: ['terminal.run'] });
  assert.deepEqual(run.calls, [{ name: 'terminal.run', arguments: { command: 'ls' } }]);
  const refused = await runMeshCode(scripted([{ [TOOL]: 0.8 }], [['terminal.run', TOOL]]).door, 'hear(`hi`)', { maxBytes: 200 });
  assert.deepEqual([refused.end, refused.calls], ['not-code', []], 'not when it is not offered');
  const layer = new ToolNeuronLayer(mesh());
  layer.attach(plugin('terminal'));
  assert.deepEqual(layer.writers().map(([k]) => k), layer.commands());
  assert.ok(layer.writers().every(([k, id]) => layer.neuronFor('terminal', k.slice(9)) === id));
  layer.dispose();
});

test('every neuron and every tool with one has an icon of its own', () => {
  const seen = new Map(), add = (name, svg) => {
    assert.doesNotMatch(svg, /NaN|undefined/, name);
    assert.ok(!seen.has(svg), `${name} looks the same as ${seen.get(svg)}`);
    seen.set(svg, name);
  };
  for (const p of W.WRITING_PIECES) add(p.key, icons.writingNeuronSvg(p));
  let tools = 0;
  for (const id of TOOL_PLUGINS) for (const t of plugin(id).getTools()) { add(`${id}.${t.name}`, icons.toolNeuronSvg(`${id}.${t.name}`)); tools++; }
  add('kimi.hear', icons.toolNeuronSvg('kimi.hear'));
  for (const what of ['0', '1', 'clock']) for (const way of ['in', 'out']) add(`${what} ${way}`, icons.doorNeuronSvg(what, way));
  assert.ok(tools > 60, `${tools} tools`);
});

test('the page shows them all, and escapes what a tool says about itself', async () => {
  const { neuronsPage } = await import(dist('interface/neurons-page.js'));
  const page = neuronsPage({ on: false, ids: null, inMesh: 64, tools: [{ plugin: 'x', tool: 'run_it', key: 'x.run_it', neuronId: 70, description: '<script>"' }], channels: [] });
  assert.equal(page.match(/data-piece=/g).length, 261);
  assert.match(page, /NEUROCLAW_WRITING_NEURONS=on/);
  assert.doesNotMatch(page, /<script>"/);
  assert.match(neuronsPage({ on: true, ids: W.WRITING_PIECES.map((_, i) => 64 + i), inMesh: 325, tools: [], channels: [] }), /The network has 325 neurons/);
});

test('in the running app: a message goes through them, and the page lists them', async () => {
  const srv = await startServer({ env: { NEUROCLAW_WRITING_NEURONS: 'on', NEUROCLAW_OPEN_MODEL: 'off' } });
  try {
    // The bigger mesh is slower, so not through api() with its 20 seconds.
    const said = await fetch(`${srv.url}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'Tell me something.' }), signal: AbortSignal.timeout(120_000) });
    assert.equal(said.status, 200);
    assert.equal(typeof (await said.json()).response, 'string');
    const page = await api(srv.url, '/neurons');
    assert.equal(page.status, 200);
    assert.match(page.text, /On\. The network has \d+ neurons, and 261 of them/);
    assert.match(page.text, /Tools: terminal/);
    const way = await api(srv.url, `/api/writing-neurons?text=${encodeURIComponent('hé')}`);
    assert.equal(way.json.on, true);
    assert.equal(bytesOf(way.json.pieces), 'hear(`hé`)');
    const run = await api(srv.url, '/api/zip-loop/run', { method: 'POST', body: { prompt: 'hi', maxTicks: 16 } });
    assert.equal(run.json.sendTicks, 5, run.text.slice(0, 300));
  } finally { await srv.stop(); removeDir(srv.dataDir); }
});
