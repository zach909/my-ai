/**
 * Command loops (core/command-loop.ts): each command neuron is asked in turn, every loop has a seed and a cursor of its
 * own, and several loops work in one document without getting in each other's way. The model is scripted here, or a mesh
 * wired by hand; how well the real Kimi does is in docs/COMMAND_LOOPS.md.
 *
 * Needs the built dist/ (node scripts/build-backend.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { dist, ensureBuilt, removeDir, tempDir } from './helpers.mjs';

const data = tempDir('loop-data-');
process.env.CORONA_DATA_DIR = data;
process.env.NEUROCLAW_MANAGED_FILE = path.join(data, 'no-managed.json');
process.env.CORONA_SAFETY_FILE = path.join(data, 'tool-safety.json');
process.env.NEUROCLAW_COMMAND_LOOPS = 'on';
ensureBuilt();
const core = (n) => import(dist(`models && skills/core/${n}.js`));
const L = await core('command-loop'), N = await core('open-model/loop-neurons'), D = await core('open-model/loop-neurons-data');
const dirs = [data];
test.after(() => { for (const d of dirs) removeDir(d); });

/** A brain that says yes to the next command of each loop's script. */
function scripted(scripts) {
  const left = Object.fromEntries(Object.entries(scripts).map(([k, v]) => [k, v.slice()]));
  return {
    look: async (view) => { const next = left[view.seed][0]?.[0]; return (c) => (c === next ? 1 : 0); },
    write: async (view) => left[view.seed][0][1],
    // step() has run the command once the next look comes, so the script moves on from here
    after: (seed) => left[seed].shift(),
  };
}
const ran = (loops, brain) => loops.run({ onStep: (s) => { brain.after(s.seed); } });
const doc = (text) => new L.SharedDocument(text);

test('a seed is the name of a loop, for run-command loops and zip loops', () => {
  assert.deepEqual(L.parseSeed('run2'), { kind: 'run', n: 2 });
  assert.deepEqual(L.parseSeed('zip14'), { kind: 'zip', n: 14 });
  for (const no of ['run', 'run0', 'run-1', 'run01', 'loop1', 'run1.write', '']) assert.equal(L.parseSeed(no), null, no);
  assert.equal(L.withSeed({ kind: 'run', n: 3 }, 'write'), 'run3.write');
  assert.deepEqual(L.splitSeed('run3.write'), { seed: 'run3', command: 'write' });
  assert.deepEqual(L.splitSeed('mcp.write'), { seed: null, command: 'mcp.write' });
});

test('the loop asks one neuron after the other and goes on from the one that said yes', async () => {
  const names = L.DOCUMENT_COMMANDS.map((c) => c.name);
  const brain = scripted({ run1: [['down'], ['down'], ['up'], ['done']] });
  const loop = new L.CommandLoop({ kind: 'run', n: 1 }, 'move', doc('a\nb\nc'), brain);
  const asked = [];
  while (!loop.end) { const s = await loop.step(); asked.push(s.asked.map((a) => a.command)); brain.after('run1'); }
  assert.deepEqual(asked[0], ['up', 'down']);
  assert.deepEqual(asked[1], [...names.slice(2), 'up', 'down'], 'round once to come back to the same one');
  assert.deepEqual(asked[2], [...names.slice(2), 'up']);
  assert.deepEqual(asked[3], names.slice(1));
  assert.equal(loop.end, 'done');
  const quiet = new L.CommandLoop({ kind: 'run', n: 1 }, 'x', doc('a'), { look: async () => () => 0.49, write: async () => ({}) });
  assert.equal((await quiet.step()).asked.length, names.length, 'every neuron had its turn');
  assert.equal(quiet.end, 'quiet');
  await assert.rejects(quiet.step(), /has ended/);
});

test('moving around: up, down, left, right, top, bottom and find, and what each command writes', async () => {
  const d = doc('one two three\nfour five\nsix'), seed = 'run1', place = { seed, doc: d, said: [] };
  const go = (name, input = {}) => L.DOCUMENT_COMMANDS.find((c) => c.name === name).run(place, input);
  go('right'); go('right'); assert.deepEqual(d.at(seed), { row: 0, col: 8 });
  go('left'); assert.equal(d.at(seed).col, 4);
  go('right'); go('right'); assert.equal(d.at(seed).col, 13);
  assert.throws(() => go('right'), /end of the line/);
  assert.throws(() => go('up'), /first line/);
  go('down'); assert.deepEqual(d.at(seed), { row: 1, col: 0 });
  assert.throws(() => go('left'), /start of the line/);
  go('bottom'); assert.throws(() => go('down'), /last line/);
  go('find', { text: 'FIVE' }); assert.deepEqual(d.at(seed), { row: 1, col: 5 });
  assert.throws(() => go('find', { text: 'seven' }), /not in the document/);
  go('type', { text: 'and ' }); assert.equal(d.lines[1], 'four and five');
  assert.match(d.view(seed), /^ {2}1 one two three\n> 2 four and \|five\n {2}3 six$/);
  go('write', { text: 'new:' }); go('write_above', { text: 'over' });
  assert.deepEqual(d.lines, ['one two three', 'four and five', 'over', 'new:', 'six']);
  go('replace', { old: 'six', new: 'seven' }); go('top'); go('delete'); go('say', { text: 'hi' });
  assert.equal(d.text, 'four and five\nover\nnew:\nseven\n');
  assert.deepEqual(place.said, ['hi']);
  const empty = { seed, doc: doc(''), said: [] };
  L.DOCUMENT_COMMANDS.find((c) => c.name === 'write').run(empty, { text: 'first' });
  assert.equal(empty.doc.text, 'first\n');
});

test('two seeds in one document: each cursor stays with its line while the other works', async () => {
  const d = doc('a\nb\nc\nd');
  const brain = scripted({
    run1: [['write_above', { text: 'top 1' }], ['write', { text: 'top 2' }], ['done']],
    run2: [['find', { text: 'c' }], ['type', { text: 'big ' }], ['delete'], ['done']],
  });
  const loops = new L.CommandLoops(), order = [];
  loops.add(new L.CommandLoop({ kind: 'run', n: 1 }, 'x', d, brain));
  loops.add(new L.CommandLoop({ kind: 'run', n: 2 }, 'y', d, brain));
  assert.throws(() => loops.add(new L.CommandLoop({ kind: 'run', n: 2 }, 'y', d, brain)), /already a loop run2/);
  await loops.run({ onStep: (s) => { order.push(L.withSeed(s.seed, s.ran)); brain.after(s.seed); } });
  assert.deepEqual(order, ['run1.write_above', 'run2.find', 'run1.write', 'run2.type', 'run1.done', 'run2.delete', 'run2.done'], 'one command each in turn');
  assert.deepEqual(d.lines, ['top 1', 'top 2', 'a', 'b', 'd']);
  assert.equal(loops.of('run2.write').seed, 'run2');
  assert.equal(loops.of('run9.write'), null);
  assert.equal(loops.of('write'), null);
});

test('a loop always ends: too many commands, the same failure twice, or stopped', async () => {
  const always = (name) => ({ look: async () => (c) => (c === name ? 1 : 0), write: async () => ({}) });
  const of = async (name, o) => { const loops = new L.CommandLoops(); const l = loops.add(new L.CommandLoop({ kind: 'run', n: 1 }, 'x', doc('a\nb'), always(name))); await loops.run(o); return l; };
  const top = await of('top');
  assert.equal(top.end, 'limit'); assert.equal(top.did.length, L.MAX_STEPS);
  const find = await of('find');
  assert.equal(find.end, 'stuck'); assert.equal(find.did.length, 2);
  assert.equal((await of('top', { shouldStop: () => true })).end, 'stopped');
});

test('the seed is on everything a loop hears, and the gate lets nothing else out', () => {
  const view = { seed: 'run2', job: 'Say `hi`', did: [{ code: 'up()', ok: false, result: 'already on the first line' }], file: '> 1 |a', ring: L.DOCUMENT_COMMANDS };
  const [system, user] = N.loopTurns(view);
  assert.match(system.content, /^rules\(`/);
  for (const line of ['run2.hear(`', 'run2.did(`up() // not done: already on the first line`)', 'run2.file(`> 1 |a`)']) assert.ok(user.content.includes(line), line);
  const passes = (text, commands) => { const g = N.loopGate(view, commands); for (const b of Buffer.from(text)) { if (!g.allows(Uint8Array.of(b))) return false; g.take(Uint8Array.of(b)); } return g.canEnd(); };
  assert.ok(passes('run2.write(`Eggs:`)'));
  assert.ok(passes('run2.replace({"old":"a","new":"b"})') && passes('run2.up()'));
  for (const no of ['write(`x`)', 'run1.write(`x`)', 'run2.bash()', 'run2.up()\nrun2.up()']) assert.ok(!passes(no), no);
  const write = L.DOCUMENT_COMMANDS.filter((c) => c.name === 'write');
  assert.ok(passes('run2.write(`x`)', write) && !passes('run2.up()', write), 'only the command whose neuron said yes');
  assert.deepEqual(N.readLoopCommand(view, 'run2.write(`Use `ls`.`)'), { command: 'write', input: { text: 'Use `ls`.' } });
  assert.equal(N.readLoopCommand(view, 'run1.up()'), null);
  assert.equal(N.readLoopCommand(view, 'run2.write(`cut of'), null);
});

test('the lessons: every job ends where it should when its commands are carried out, and held-out wordings are new', async () => {
  const teach = D.loopJobs(140, { seed: 1 }), held = D.loopJobs(70, { seed: 2, held: true });
  assert.deepEqual(D.loopJobs(140, { seed: 1 }).moments.map((m) => m.command), teach.moments.map((m) => m.command), 'the same each time');
  const taught = new Set(teach.moments.map((m) => m.command));
  assert.deepEqual([...taught].sort(), L.DOCUMENT_COMMANDS.map((c) => c.name).sort(), 'every neuron is taught');
  const seen = new Set(teach.jobs.map((j) => j.job));
  assert.ok(held.jobs.every((j) => !seen.has(j.job)));
  for (const { moments, jobs } of [teach, held]) for (let j = 0; j < jobs.length; j++) {
    if (!jobs[j].commands.length) continue;
    const d = doc(jobs[j].text), mine = moments.filter((m) => m.job === j), seed = mine[0].view.seed;
    d.move(seed, jobs[j].row);
    const brain = scripted({ [seed]: mine.map((m) => [m.command, m.input]) }), loops = new L.CommandLoops();
    const loop = loops.add(new L.CommandLoop(L.parseSeed(seed), jobs[j].job, d, brain));
    await ran(loops, brain);
    assert.equal(loop.end, 'done'); assert.equal(d.text, jobs[j].want, jobs[j].job);
  }
});

test('the neurons learn, hold each other down, and are the same after saving', () => {
  const names = ['up', 'down', 'done'], r = D.randomFrom(5);
  const rows = (n) => Array.from({ length: n }, (_, i) => ({ command: names[i % 3], state: Float32Array.from({ length: 24 }, (_x, k) => (r() - 0.5) + (k % 3 === i % 3 ? 1 : 0)) }));
  const net = N.teachLoopNeurons(rows(120), { names, passes: 20, rate: 0.01 }), s = N.scoreLoopNeurons(net, rows(60));
  assert.ok(s.first >= 57, `${s.first} of 60`);
  const y = net.yes(rows(1)[0].state);
  assert.ok(Math.abs(y.reduce((a, b) => a + b, 0) - 1) < 1e-6 && y.filter((v) => v >= L.YES).length <= 1, 'at most one yes');
  const back = N.LoopNeurons.fromText(net.toText('a note\nwith a line break'));
  assert.equal(back.inputs, 24); assert.deepEqual(back.names, names);
  const held = N.teachLoopNeurons(rows(120), { start: net, passes: 5, rate: 0.01, hold: 1e4 });
  assert.ok(held.w.every((w, i) => w.every((x, k) => Math.abs(x - net.w[i][k]) < 0.05)), 'pulled back to where they started');
  back.yes(rows(1)[0].state).forEach((v) => assert.ok(Number.isFinite(v)));
  assert.throws(() => N.LoopNeurons.fromText(net.toText().replace(/weights .*\n/, '')), /damaged/);
  assert.throws(() => N.teachLoopNeurons([{ command: 'fly', state: new Float32Array(4) }]), /no neuron/);
});

test('without taught neurons Kimi writes the whole command, once', async () => {
  const wrote = [];
  const model = {
    chatIds: () => [1], pieces: { encode: () => [7] }, stateAfter: () => { throw new Error('not read'); },
    // Its answer is begun with the seed, so what it writes starts after it.
    generate: (ids) => { assert.deepEqual(ids, [1, 7]); wrote.push(1); return { text: '.find(`b`)' }; },
  };
  const brain = N.kimiBrain(model, null), loop = new L.CommandLoop({ kind: 'run', n: 1 }, 'x', doc('a\nb'), brain);
  const s = await loop.step();
  assert.equal(s.ran, 'find'); assert.equal(s.result, 'on line 2'); assert.equal(wrote.length, 1);
});

test('the tool: several jobs in one file, asked and undone like an edit, and it never writes over someone else', async () => {
  const { loopTools } = await import(dist('interface/workbench/loop-tools.js'));
  const X = await import(dist('interface/workbench/agent-executor.js')), { Workbench } = await import(dist('interface/workbench/workbench.js'));
  const { sharedBunCommands } = await core('bun-commands');
  const root = tempDir('loop-proj-'), dd = tempDir('loop-d-'); dirs.push(root, dd);
  const asked = [], wb = new Workbench({ root, dataDir: dd, approve: async (q) => { asked.push(q.tool); return true; } });
  const ctx = X.contextFor({ agent: { name: 'build' }, runTool: (q, fn) => wb.runTool({ ...q, agent: 'build' }, fn), subagents: async () => [] }, wb, root);
  const file = path.join(root, 'list.txt');
  // The script moves on when the next look comes.
  const tool = (scripts, before = () => {}) => {
    const at = {};
    return loopTools(() => ({
      look: async (v) => { before(); at[v.seed] = (at[v.seed] ?? -1) + 1; const next = scripts[v.seed][at[v.seed]][0]; return (c) => (c === next ? 1 : 0); },
      write: async (v) => scripts[v.seed][at[v.seed]][1],
    }))[0];
  };
  writeFileSync(file, 'milk\r\neggs\r\nbread');
  const scripts = { run1: [['delete'], ['done']], run2: [['bottom'], ['write', { text: 'salt' }], ['done']] };
  const text = await tool(scripts).run({ path: 'list.txt', jobs: ['Delete milk', 'Add salt'] }, ctx);
  assert.equal(readFileSync(file, 'utf8'), 'eggs\r\nbread\r\nsalt', 'line breaks as they were');
  assert.match(text, /run1 \(Delete milk\): done\. delete\(\), done\(\)/);
  assert.ok(asked.includes('edit'), `asked: ${asked}`);
  assert.ok(sharedBunCommands().recent().some((c) => c.command === 'run2.write'), 'the log says which loop');
  writeFileSync(file, 'a\nb\n');
  let once = true;
  const clash = await tool({ run1: [['delete'], ['done']] }, () => { if (once) { once = false; writeFileSync(file, 'mine\n'); } }).run({ path: 'list.txt', jobs: ['x'] }, ctx);
  assert.match(clash, /changed by someone else/); assert.equal(readFileSync(file, 'utf8'), 'mine\n');
  assert.match(await tool({}).run({ path: 'list.txt', jobs: [] }, ctx), /\[not done\]/);
  assert.match(await tool({}).run({ path: 'list.txt', jobs: Array(7).fill('x') }, ctx), /\[not done\]/);
});

test('off by default: no plugin and no neurons; on: a neuron for every command, and a loop on the mesh by its own lane', async () => {
  const has = (on) => spawnSync(process.execPath, ['--input-type=module', '-e', `const p = await import(${JSON.stringify(dist('plugins/index.js'))}); console.log('command-neurons' in p.pluginExtensions); process.exit(0)`], { env: { ...process.env, NEUROCLAW_COMMAND_LOOPS: on }, encoding: 'utf8' }).stdout.trim().split('\n').pop();
  assert.equal(has(''), 'false'); assert.equal(has('on'), 'true');

  const { HyperDimensionalEngine, ZipLoopInterface } = await core('onebrain'), T = await core('tool-neurons'), { PortLanes } = await core('port-lanes');
  const { createPluginInstance, pluginExtensions } = await import(dist('plugins/index.js')), { BUILTIN_TOOLS } = await import(dist('interface/workbench/agent-tools.js'));
  const engine = new HyperDimensionalEngine({ neuronCount: 18, dimensions: 8, propagationSteps: 24, convergenceThreshold: 0.01, hyperGain: 1, hyperAdd: 1, hyperWaveGain: 1, hyperWaveAdd: 1, waveGain: 0.1, connectionBias: true, seed: 11 });
  new ZipLoopInterface(engine, { bit0In: 0, bit1In: 1, bit0Out: 2, bit1Out: 3, sendIn: 4, sendOut: 5 });
  const lanes = new PortLanes(() => engine);
  lanes.attach('zip1', [6, 7, 8, 9, 10, 11]); lanes.attach('zip2', [12, 13, 14, 15, 16, 17]);
  const def = pluginExtensions['command-neurons'], plugin = createPluginInstance(def.name, def);
  const layer = new T.ToolNeuronLayer(engine, { yieldTo: () => Promise.resolve() });
  const all = [...L.DOCUMENT_COMMANDS, ...BUILTIN_TOOLS].map((t) => t.name);
  assert.equal(layer.attach(plugin).added, all.length + 2, 'one each, and a pair in');
  assert.deepEqual(layer.layout().tools.map((t) => t.tool), all);

  // zip2's own input neurons are wired by hand to "done": it says yes when its lane heard something.
  for (const id of [12, 13, 16]) engine.setConnection(layer.neuronFor('command-neurons', 'done'), id, 6);
  const heard = [], real = lanes.sendCode.bind(lanes);
  // One byte is enough to see which lane hears it: a whole view takes this mesh minutes.
  lanes.sendCode = (name, code) => { heard.push(name); assert.match(code, /^zip2\.hear\(`x`\)\nzip2\.did\(`nothing yet`\)\nzip2\.file\(/); return real(name, code.slice(0, 1)); };
  const loop = new L.CommandLoop({ kind: 'zip', n: 2 }, 'x', doc('a'), L.meshBrain({ lanes, neurons: layer }));
  const s = await loop.step();
  assert.deepEqual(heard, ['zip2']);
  assert.equal(s.ran, 'done', JSON.stringify(s.asked));
  assert.ok(lanes.get('zip2').bytesIn > 0 && lanes.get('zip1').bytesIn === 0, 'the seed is the lane');

  // what goes into a command is what the lane writes: only that command, only with its own seed
  const says = (code) => L.meshBrain({ neurons: layer, lanes: { receiveCode: async (_n, gate) => { let out = ''; for (const c of code) { const b = Buffer.from(c); if (!gate.allows(b)) break; gate.take(b); out += c; } return out; } } });
  const write = L.DOCUMENT_COMMANDS.find((c) => c.name === 'write');
  assert.deepEqual(await says('zip2.write(`get jam`)').write(loop.view(), write), { text: 'get jam' });
  assert.deepEqual(await says('zip1.write(`get jam`)').write(loop.view(), write), {});
  assert.deepEqual(await says('\u0001noise').write(loop.view(), write), {});

  // a command the AI runs, with or without a seed, drives its neuron
  const felt = []; const stop = plugin.onToolCall((e) => felt.push(`${e.tool} ${e.ok}`));
  const { sharedBunCommands } = await core('bun-commands');
  sharedBunCommands().record({ command: 'read_file', output: 'x' }); sharedBunCommands().record({ command: 'run4.up', output: 'x', ok: false }); sharedBunCommands().record({ command: 'nothing' });
  stop(); sharedBunCommands().record({ command: 'read_file' });
  assert.deepEqual(felt, ['read_file true', 'up false']);
  assert.match((await plugin.callTool('up')).error, /only inside a command loop/);
  assert.ok((await core('tool-safety')).RISKY_TOOLS.some((x) => x.id === 'command-neurons' && x.level === 'high'));
  layer.dispose();
});
