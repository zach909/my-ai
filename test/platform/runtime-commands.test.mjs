/**
 * Zach's 13 runtime and file commands (interface/workbench/runtime-tools.ts): they really do what they say on real files
 * and a real Bun engine, they ask the same permissions as the tools they are like, each has neurons of its own that run it
 * and hear what came back, and none of it is there unless NEUROCLAW_RUNTIME_COMMANDS=on. The model is scripted: how well
 * Kimi uses them is not measured here.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, openSync, ftruncateSync, writeSync, closeSync, readFileSync, statSync, symlinkSync, writeFileSync, appendFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, dist, ensureBuilt, tempDir, removeDir } from './helpers.mjs';

const data = tempDir('rtc-data-');
process.env.CORONA_DATA_DIR = data;
process.env.NEUROCLAW_MANAGED_FILE = path.join(data, 'no-managed.json');
process.env.CORONA_SAFETY_FILE = path.join(data, 'tool-safety.json');
process.env.NEUROCLAW_RUNTIME_COMMANDS = 'on';
ensureBuilt();
const W = (n) => import(dist(`interface/workbench/${n}.js`));
const core = (n) => import(dist(`models && skills/core/${n}.js`));
const R = await W('runtime-tools'), X = await W('agent-executor'), L = await W('tool-loop'), { Workbench } = await W('workbench');
const V = await core('byte-view'), PF = await core('program-file'), E = await core('runtime-engine');
const dirs = [data];
test.after(() => { E.sharedRuntimeEngine().stop(); for (const d of dirs) removeDir(d); });

function make(approve = () => true) {
  const root = tempDir('rtc-proj-'), dd = tempDir('rtc-d-');
  dirs.push(root, dd);
  const asked = [];
  const wb = new Workbench({ root, dataDir: dd, approve: async (req) => { asked.push(`${req.tool} ${req.target}`); return approve(req); } });
  const ctx = X.contextFor({ agent: { name: 'build' }, runTool: (r, fn) => wb.runTool({ ...r, agent: r.agent ?? 'build' }, fn), subagents: async () => [] }, wb, root);
  const tools = new Map(R.runtimeTools().map((t) => [t.name, t]));
  const run = async (name, args = {}) => { try { return await tools.get(name).run(args, ctx); } catch (e) { return `[not done] ${e.message}`; } };
  return { wb, root, ctx, asked, run };
}
const fileNo = (text) => Number(/^File (\d+):/m.exec(text)[1]);

test('off by default: no tools, no plugin; on: 13 tools, each with an icon of its own', async () => {
  assert.deepEqual(R.runtimeTools({}), []);
  assert.equal(R.runtimeTools().length, 13);
  const count = (on) => {
    const env = { ...process.env, NEUROCLAW_RUNTIME_COMMANDS: on };
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `const p = await import(${JSON.stringify(dist('plugins/index.js'))}); console.log(Object.keys(p.pluginExtensions).includes('runtime-commands')); process.exit(0)`], { env, encoding: 'utf8' });
    return r.stdout.trim().split('\n').pop();
  };
  assert.equal(count(''), 'false');
  assert.equal(count('on'), 'true');
});

test('the text box: any bytes, only the part in view, text, hex and binary', async () => {
  const { root, run } = make();
  writeFileSync(path.join(root, 'a.bin'), Buffer.concat([Buffer.from([0, 1, 0x7f, 0x45, 0xff, 0xfe, 0x0a]), Buffer.from('héllo €😀 end')]));
  let t = await run('open_binary_stream', { path: 'a.bin' });
  assert.match(t, />0x00000000 {2}00 01 7f 45 ff fe 0a 68 c3 a9/);
  const file = fileNo(t);
  t = await run('toggle_view_mode', { file });
  assert.match(t, /shown as binary/); assert.match(t, /00000000 00000001 01111111/);
  t = await run('toggle_view_mode', { file });
  assert.match(t, /··\S*E··↵héllo €😀 end/, 'whole characters, dots for the rest');
  assert.match(await run('toggle_view_mode', { file, mode: 'octal' }), /\[not done\]/);
  // 3 GB with nothing in it but a mark near the end: opened, jumped into and searched without reading it all in
  const big = path.join(root, 'big.bin'), fd = openSync(big, 'w');
  ftruncateSync(fd, 3 * 1024 ** 3); writeSync(fd, 'MARK', 3 * 1024 ** 3 - 100); closeSync(fd);
  const t0 = Date.now();
  const b = fileNo(await run('open_binary_stream', { path: 'big.bin' }));
  assert.ok(Date.now() - t0 < 1000, 'opens at once');
  assert.match(await run('move_cursor', { file: b, offset: String(3 * 1024 ** 3 - 4096) }), /cursor on byte 3221221376/);
  assert.match(await run('search_pattern', { file: b, text: 'MARK' }), /Found at byte 3221225372/);
  assert.match(await run('render_viewport', {}), /Several files are open/);
});

test('cursor, scrolling and searching land on the right byte, also across the megabyte pieces', async () => {
  const { root, run } = make();
  const body = Buffer.alloc(2 * 1024 * 1024 + 50, 0x2e);
  for (const at of [10, 1024 * 1024 - 2, 2 * 1024 * 1024 + 40]) body.write('needle', at);
  body[99] = 0x0a; body[1024 * 1024 + 500] = 0x0a;
  writeFileSync(path.join(root, 'n.bin'), body);
  const file = fileNo(await run('open_binary_stream', { path: 'n.bin' }));
  const at = (t) => Number(/cursor on byte (\d+)/.exec(t)[1]), top = (t) => Number(/^Bytes (\d+) to/m.exec(t)[1]);
  const go = async (n, a = {}) => run(n, { file, ...a });
  const hits = [];
  for (let i = 0; i < 3; i++) hits.push(at(await go('search_pattern', { text: 'needle' })));
  assert.deepEqual(hits, [10, 1024 * 1024 - 2, 2 * 1024 * 1024 + 40]);
  assert.match(await go('search_pattern', { hex: '6e 65 65 64 6c 65' }), /Not found forward/);
  assert.equal(at(await go('search_pattern', { hex: '6e6565646c65', direction: 'backward' })), 1024 * 1024 - 2);
  assert.equal(at(await go('search_pattern', { text: 'needle', direction: 'backward' })), 10);
  assert.equal(at(await go('move_cursor', { line: 2 })), 100);
  assert.equal(at(await go('move_cursor', { line: 3 })), 1024 * 1024 + 501);
  assert.match(await go('move_cursor', { line: 9 }), /no line 9/);
  assert.equal(at(await go('move_cursor', { offset: '-1' })), body.length - 1);
  assert.equal(at(await go('move_cursor', { offset: '0x100' })), 256);
  assert.equal(at(await go('move_cursor', { by: '-16' })), 240);
  assert.match(await go('move_cursor', { offset: String(body.length) }), /outside the file/);
  assert.match(await go('move_cursor', { offset: '1', line: 1 }), /Give one of/);
  const start = top(await go('render_viewport', { rows: 4 }));
  assert.equal(top(await go('scroll_page', { direction: 'down' })), start + 64);
  assert.equal(top(await go('scroll_page', { direction: 'up', unit: 'row', amount: 2 })), start + 32);
  const right = await go('scroll_page', { direction: 'right', amount: 3 });
  assert.equal(top(right), start + 35);
  assert.equal(at(right), 240, 'the cursor stays');
  assert.equal(top(await go('scroll_page', { direction: 'left', amount: 100000 })), 0);
});

test('overwrite and save: only those bytes change, it asks, it can be undone, and a changed file is refused', async () => {
  let yes = true;
  const { root, run, asked, wb } = make(() => yes);
  const f = path.join(root, 'p.bin');
  writeFileSync(f, 'hello world');
  const file = fileNo(await run('open_binary_stream', { path: 'p.bin' }));
  await run('move_cursor', { file, offset: '6' });
  assert.match(await run('overwrite_and_save', { file, text: 'WORLD' }), /Wrote 5 byte\(s\) at byte 6 and saved\. Before: 77 6f 72 6c 64/);
  assert.equal(readFileSync(f, 'utf8'), 'hello WORLD');
  assert.deepEqual(asked, ['edit p.bin']);
  assert.match(await run('overwrite_and_save', { file, text: 'too long' }), /past the end/);
  assert.match(await run('overwrite_and_save', { file, hex: '9' }), /pairs of hex/);
  assert.match(await run('overwrite_and_save', { file, hex: '90', text: 'x' }), /not both/);
  yes = false;
  assert.match(await run('overwrite_and_save', { file, hex: '00' }), /\[not done\] Needs approval/);
  yes = true;
  appendFileSync(f, '!');
  assert.match(await run('overwrite_and_save', { file, hex: '00' }), /changed on disk/);
  assert.equal(readFileSync(f, 'utf8'), 'hello WORLD!');
  assert.ok(wb.checkpoints.undo({ force: true }).ok);
  assert.equal(readFileSync(f, 'utf8'), 'hello world', 'undo puts the old bytes back');
});

test('reading outside the workspace asks, through a link too, and again for each look', async () => {
  const { root, run, asked } = make(() => false);
  const away = tempDir('rtc-away-'); dirs.push(away);
  writeFileSync(path.join(away, 's.bin'), 'secret');
  symlinkSync(path.join(away, 's.bin'), path.join(root, 'link'));
  for (const p of [path.join(away, 's.bin'), 'link']) for (const n of ['open_binary_stream', 'load_executable', 'parse_and_transpile', 'resolve_modules']) assert.match(await run(n, { path: p }), /Needs approval/, `${n} ${p}`);
  assert.equal(asked.length, 8);
  const v = await V.sharedByteFiles().open(path.join(away, 's.bin'));
  const t = await run('render_viewport', { file: v.id });
  assert.match(t, /Needs approval/); assert.doesNotMatch(t, /73 65 63/);
});

test('a real program: a file address is found from a memory address', async (t) => {
  if (process.platform !== 'linux') return t.skip('ELF');
  const { run } = make();
  const exe = '/bin/ls', bytes = readFileSync(exe);
  const info = await PF.readProgram(exe), code = info.segments.find((s) => s.flags.includes('x'));
  assert.ok(code && code.offset + code.fileSize <= bytes.length);
  const file = fileNo(await run('open_binary_stream', { path: exe }));
  assert.match(await run('move_cursor', { file, address: `0x${info.entry.toString(16)}` }), new RegExp(`cursor on byte ${info.entry - code.address + code.offset} `));
});

test('without Bun every engine command says so, and the rest still work', () => {
  // An empty PATH and home, so no Bun is found whatever this computer has.
  const empty = tempDir('rtc-nobun-');
  dirs.push(empty);
  writeFileSync(path.join(empty, 'a.ts'), 'export const a = 1;');
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `
    const { RUNTIME_COMMANDS } = await import(${JSON.stringify(dist('interface/workbench/runtime-tools.js'))});
    const ctx = { root: ${JSON.stringify(empty)}, todos: [], runTool: async (_r, fn) => ({ ok: true, verdict: { decision: 'allow', reason: '' }, value: await fn(), notes: [] }) };
    const out = {};
    for (const [name, args] of [['initialize_engine', {}], ['manage_memory', { action: 'status' }], ['parse_and_transpile', { path: 'a.ts' }], ['resolve_modules', { path: 'a.ts' }], ['handle_system_calls', { call: 'system' }], ['open_binary_stream', { path: 'a.ts' }]])
      out[name] = await RUNTIME_COMMANDS.find((t) => t.name === name).run(args, ctx).catch((e) => '[not done] ' + e.message);
    console.log(JSON.stringify(out)); process.exit(0);
  `], { encoding: 'utf8', env: { ...process.env, PATH: empty, HOME: empty, USERPROFILE: empty, BUN_INSTALL: empty } });
  const out = JSON.parse(r.stdout.trim().split('\n').pop());
  for (const n of ['initialize_engine', 'manage_memory', 'parse_and_transpile', 'resolve_modules']) assert.match(out[n], /^\[not done\].*Bun was not found/, n);
  assert.match(out.handle_system_calls, /processor threads/);
  assert.match(out.open_binary_stream, /File \d+:/);
});

test('a real program is read into memory, described, held as a block and freed', async (t) => {
  if (process.platform !== 'linux') return t.skip('ELF');
  const { root, run } = make();
  const out = await run('load_executable', { path: '/bin/ls' });
  assert.match(out, /as block \d+/); assert.match(out, /ELF program/); assert.match(out, /machine code/);
  const block = Number(/block (\d+)/.exec(out)[1]);
  assert.match(await run('manage_memory', { action: 'status' }), new RegExp(`${block}\\. program /bin/ls`));
  assert.match(await run('manage_memory', { action: 'free', block }), /No blocks held/);
  writeFileSync(path.join(root, 'not.txt'), 'just text');
  assert.match(await run('load_executable', { path: 'not.txt' }), /not a compiled program/);
});

test('engine: starts, converts to bytecode without running anything, holds and frees memory, stops', async () => {
  const { root, run } = make();
  await run('initialize_engine', { action: 'stop' });
  assert.match(await run('initialize_engine', { action: 'status' }), /not running/);
  assert.match(await run('initialize_engine'), /started in .*JavaScriptCore in Bun/);
  assert.match(await run('initialize_engine'), /is running/);
  const mark = path.join(root, 'RAN');
  writeFileSync(path.join(root, 'side.ts'), `import { writeFileSync } from 'node:fs'; export function boom(): number { writeFileSync(${JSON.stringify(mark)}, 'x'); return 1; } boom();`);
  const out = await run('parse_and_transpile', { path: 'side.ts' });
  assert.match(out, /no errors\. Bytecode: [\d.]+ (KB|bytes)/); assert.match(out, /export function boom\(\) \{/);
  writeFileSync(path.join(root, 'macro.ts'), `import { boom } from './side.ts' with { type: 'macro' }; export const z = boom();`);
  assert.match(await run('parse_and_transpile', { path: 'macro.ts' }), /\[not done\]/);
  await run('resolve_modules', { path: 'macro.ts' });
  assert.ok(!existsSync(mark), 'neither the code nor a macro in it ran');
  assert.match(await run('parse_and_transpile', { code: 'let a: = 1;' }), /\[not done\].*line 1, column 8/);
  const rss = (t) => { const m = /engine uses ([\d.]+) MB/.exec(t); return Number(m[1]); };
  const before = rss(await run('manage_memory', { action: 'collect' }));
  const held = await run('manage_memory', { action: 'allocate', megabytes: 64 });
  assert.ok(rss(held) >= before + 60, 'the memory is really taken');
  const after = rss(await run('manage_memory', { action: 'free', block: Number(/block (\d+)/.exec(held)[1]) }));
  assert.ok(after < rss(held) - 50, `and really given back (${before} -> ${rss(held)} -> ${after} MB)`);
  assert.match(await run('manage_memory', { action: 'allocate', megabytes: 5000 }), /1 to 256/);
  assert.match(await run('initialize_engine', { action: 'stop' }), /stopped/);
  assert.match(await run('manage_memory', { action: 'status' }), /No blocks held/, 'a stopped engine starts again when needed');
});

test('an engine that cannot start is an error, not a crash', async () => {
  await assert.rejects(new E.RuntimeEngine({ bun: null }).call('info'), /Bun was not found/);
  await assert.rejects(new E.RuntimeEngine({ bun: '/no/such/bun' }).call('info'), /could not start/);
});

test('an engine that dies or hangs is an error, not a crash, and one that is idle does not keep the app open', async () => {
  const e = new E.RuntimeEngine();
  const waiting = e.call('info'); e.stop();
  await assert.rejects(waiting, /stopped/);
  assert.match((await e.call('info')).runtime, /^Bun /, 'and it starts again');
  await assert.rejects(e.call('constructor'), /no such request/);
  e.stop();
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `const E = await import(${JSON.stringify(dist('models && skills/core/runtime-engine.js'))}); await new E.RuntimeEngine().call('info'); console.log('done')`], { encoding: 'utf8', timeout: 15000 });
  assert.equal(r.stdout.trim(), 'done'); assert.equal(r.status, 0);
});

test('modules: built in, own files, packages with their version, missing ones; the second look is from the cache', async () => {
  const { root, run } = make();
  mkdirSync(path.join(root, 'node_modules', 'left'), { recursive: true });
  writeFileSync(path.join(root, 'node_modules', 'left', 'package.json'), '{"name":"left","version":"2.1.0","main":"i.js"}');
  writeFileSync(path.join(root, 'node_modules', 'left', 'i.js'), 'module.exports = 1');
  writeFileSync(path.join(root, 'b.ts'), "import left from 'left'; import './a'; export const b = left;");
  writeFileSync(path.join(root, 'a.ts'), "import { b } from './b'; import fs from 'node:fs'; import gone from 'not-installed-xyz'; console.log(b, fs, gone);");
  const t = await run('resolve_modules', { path: 'a.ts' });
  assert.match(t, /built-in {2}node:fs/); assert.match(t, /package {3}left 2\.1\.0 {2}-> node_modules\/left\/i\.js/); assert.match(t, /file {6}\.\/b {2}-> b\.ts/); assert.match(t, /missing {3}not-installed-xyz/);
  assert.match(t, /Followed 2 file/);
  assert.match(await run('resolve_modules', { path: 'a.ts' }), /3 answered from the cache/);
  assert.match(await run('resolve_modules', { name: 'left' }), /left 2\.1\.0/);
});

test('system calls: this computer, a file, no private addresses, and nothing odd reaches a terminal', async () => {
  const { root, run, asked } = make();
  writeFileSync(path.join(root, 'x.txt'), 'from disk');
  assert.match(await run('handle_system_calls', { call: 'system' }), /processor threads/);
  assert.match(await run('handle_system_calls', { call: 'file', path: 'x.txt' }), /from disk/);
  assert.deepEqual(asked, []);
  for (const host of ['127.0.0.1', '169.254.169.254', '::1', '192.168.1.1']) assert.match(await run('handle_system_calls', { call: 'network', host, port: 80 }), /local network are not reached/, host);
  assert.match(await run('handle_system_calls', { call: 'network', host: 'a b/c' }), /Give a host name/);
  assert.equal(asked.length, 4, 'each connection asks first');
  assert.match(await run('handle_system_calls', { call: 'terminal', text: '\x1b\x07' }), /Give the text/);
});

test('each command has its own neuron out and its own pair in; firing runs it, and only its own pair hears the answer', async () => {
  const { HyperDimensionalEngine, ZipLoopInterface } = await core('onebrain');
  const N = await core('tool-neurons'), { readProgram } = await core('open-model/command-io');
  // a result comes back as Bun command code: the call, then result(`..`)
  const resultOf = (heard) => { const { calls, cut } = readProgram(Buffer.from(heard).toString('utf8'), new Set(['result'])); assert.equal(cut, false); return [calls[0].name, calls.at(-1).arguments.text]; };
  const { createPluginInstance, pluginExtensions } = await import(dist('plugins/index.js'));
  const CHAT = { bit0In: 0, bit1In: 1, bit0Out: 2, bit1Out: 3, sendIn: 4, sendOut: 5 };
  const engine = new HyperDimensionalEngine({ neuronCount: 16, dimensions: 8, propagationSteps: 24, convergenceThreshold: 0.01, hyperGain: 1, hyperAdd: 1, hyperWaveGain: 1, hyperWaveAdd: 1, waveGain: 0.1, connectionBias: true });
  new ZipLoopInterface(engine, CHAT);
  const def = pluginExtensions['runtime-commands'], plugin = createPluginInstance(def.name, def);
  const gateSaw = [];
  const layer = new N.ToolNeuronLayer(engine, { yieldTo: () => Promise.resolve(), maxPending: 50, gate: { check: (id, what) => { gateSaw.push(id); return what.includes('open_binary_stream') ? { allow: true } : { allow: false, message: `held: ${what}` }; } } });
  const before = engine.getNeuronCount();
  assert.equal(layer.attach(plugin).added, 39);
  assert.equal(engine.getNeuronCount(), before + 39);
  const { tools, channels } = layer.layout();
  assert.deepEqual(tools.map((t) => t.tool), R.RUNTIME_COMMANDS.map((t) => t.name));
  assert.deepEqual(channels.map((c) => c.tool), R.RUNTIME_COMMANDS.map((t) => t.name));
  const ids = [...tools.map((t) => t.neuronId), ...channels.flatMap((c) => [c.bit0In, c.bit1In])];
  assert.equal(new Set(ids).size, 39, 'no neuron does two jobs');

  // what each input tick drives
  const drives = [], real = engine.process.bind(engine);
  engine.process = (i, a, d, ...rest) => { drives.push(d ? [...d] : []); return real(i, a, d, ...rest); };
  const heardOn = (c) => {
    const bits = drives.filter((d) => d.length === 1 && (d[0] === c.bit0In || d[0] === c.bit1In)).map((d) => (d[0] === c.bit1In ? 1 : 0));
    bits.pop(); // the last tick is the learning one
    return Uint8Array.from({ length: bits.length >> 3 }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((n, b) => n * 2 + b, 0));
  };
  const dir = tempDir('rtc-n-'); dirs.push(dir);
  writeFileSync(path.join(dir, 'n.bin'), 'neuron');
  engine.setConnection(layer.neuronFor('runtime-commands', 'open_binary_stream'), CHAT.bit1In, 4);
  const output = { files: { [N.toolCallPath('runtime-commands', 'open_binary_stream')]: JSON.stringify({ path: path.join(dir, 'n.bin') }) } };
  engine.setConnection(layer.neuronFor('runtime-commands', 'overwrite_and_save'), CHAT.bit1In, 4);
  new ZipLoopInterface(engine, CHAT).sendByte(0xff);
  assert.deepEqual(layer.fired().map((f) => f.tool), ['open_binary_stream', 'overwrite_and_save']);
  drives.length = 0;
  const [ran, held] = await layer.step(output);
  assert.equal(ran.ok, true, ran.error);
  assert.equal(held.ok, false); assert.match(held.error, /held/, 'a firing alone is not a yes');
  assert.deepEqual(gateSaw, ['runtime-commands', 'runtime-commands']);
  await layer.idle();
  const mine = layer.channelFor('runtime-commands', 'open_binary_stream');
  const [name, text] = resultOf(heardOn(mine));
  assert.equal(name, 'runtime-commands.open_binary_stream');
  assert.match(text, /6e 65 75 72 6f 6e/);
  const others = new Set(channels.filter((c) => !['open_binary_stream', 'overwrite_and_save'].includes(c.tool)).flatMap((c) => [c.bit0In, c.bit1In]));
  assert.ok(!drives.flat().some((n) => others.has(n)), 'no other command hears it');

  // the same command run by the AI in the harness: its neuron is driven and its pair hears the answer
  drives.length = 0;
  const { ctx } = make();
  const replies = ['<tool_call>{"name": "handle_system_calls", "arguments": {"call": "system"}}</tool_call>', 'Done.'];
  const r = await L.runToolLoop({ model: async () => replies.shift(), system: '', prompt: 'what computer is this', tools: R.runtimeTools(), ctx });
  assert.equal(r.steps[0].ok, true);
  await layer.idle();
  assert.ok(drives.some((d) => d.length === 1 && d[0] === layer.neuronFor('runtime-commands', 'handle_system_calls')), 'out');
  assert.match(resultOf(heardOn(layer.channelFor('runtime-commands', 'handle_system_calls')))[1], /processor threads/, 'in');
  assert.equal(layer.getStats().lastError, null);
  // the risky-tool list knows the plugin, so the real gate holds it as well
  assert.ok((await core('tool-safety')).RISKY_TOOLS.some((x) => x.id === 'runtime-commands' && x.level === 'high'));
  layer.dispose();
});

test('a neuron on Kimi\'s state for each command: taught only when switched on', async () => {
  const F = await core('open-model/feature-skills');
  assert.equal(F.featureDefs({}), F.FEATURES);
  assert.equal(F.featureExamples({}), F.FEATURE_EXAMPLES);
  const names = new Set(R.RUNTIME_COMMANDS.map((t) => t.name));
  assert.deepEqual(new Set(F.RUNTIME_FEATURES.flatMap((d) => d.tools)), names);
  const { train, heldOut } = F.splitExamples();
  for (const d of F.RUNTIME_FEATURES) { assert.equal(train.filter((e) => e.skills.includes(d.name)).length, 6, d.name); assert.equal(heldOut.filter((e) => e.skills.includes(d.name)).length, 2, d.name); }
});
