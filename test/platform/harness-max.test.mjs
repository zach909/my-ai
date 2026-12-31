/**
 * The overkill harness (harness-max.ts): the extra tools (patches, notebooks, read-only git, exact arithmetic, the clock,
 * ask the person, tool search) and the loop safeguards (call repair, parallel reads, model retries, cycle nudge, results
 * kept whole, self-check, time limit, transcripts). The model is scripted, so these check the harness, not a model.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { dist, ensureBuilt, tempDir, removeDir } from './helpers.mjs';

const data = tempDir('hmax-data-');
process.env.CORONA_DATA_DIR = data;
process.env.NEUROCLAW_MANAGED_FILE = path.join(data, 'no-managed.json');
process.env.CORONA_SAFETY_FILE = path.join(data, 'tool-safety.json');
for (const k of ['NEUROCLAW_AGENT_TOOLS', 'NEUROCLAW_HARNESS_MAX', 'NEUROCLAW_MAX_TOOLS', 'NEUROCLAW_TOOL_SEARCH', 'NEUROCLAW_AGENT_VERIFY', 'NEUROCLAW_AGENT_TRANSCRIPT', 'NEUROCLAW_AGENT_MAX_MS', 'NEUROCLAW_AGENT_PLAN_FIRST']) delete process.env[k];
ensureBuilt();
const W = (n) => import(dist(`interface/workbench/${n}.js`));
const H = await W('harness-max'), T = await W('agent-tools'), L = await W('tool-loop'), X = await W('agent-executor');
const { Workbench } = await W('workbench');

function scripted(replies) {
  const seen = [];
  const model = async (turns) => { seen.push(turns.map(t => ({ ...t }))); if (!replies.length) throw new Error('script ran out'); const r = replies.shift(); if (r instanceof Error) throw r; return r; };
  return { model, seen };
}
const call = (name, args) => `<tool_call>\n${JSON.stringify({ name, arguments: args })}\n</tool_call>`;
const free = () => { const root = tempDir('hmax-proj-'); return { root, ctx: { root, todos: [], runTool: async (_r, fn) => { try { return { ok: true, value: await fn(), notes: [] }; } catch (e) { return { ok: false, error: e.message, notes: [] }; } } } }; };
function make() {
  const root = tempDir('hmax-wb-'), dd = tempDir('hmax-d-');
  const asked = [];
  const wb = new Workbench({ root, dataDir: dd, approve: async (req) => { asked.push(req); return true; } });
  const ctx = X.contextFor({ agent: { name: 'build' }, runTool: (r, fn) => wb.runTool({ ...r, agent: r.agent ?? 'build' }, fn), subagents: async () => [] }, wb, root);
  return { wb, root, ctx, asked };
}

// These check the plain text form of the tool loop; the same loop in command code, the default, is in command-io.test.mjs.
process.env.NEUROCLAW_ONLY_BUN_LOOP = 'off'; process.env.NEUROCLAW_COMMAND_IO = 'off';

test('everything extra is off by default; the safeguards that only fix failures are on; one switch turns the rest on', () => {
  assert.equal(H.harnessMaxOn({}), false);
  assert.equal(H.maxToolsOn({}), false); assert.equal(H.toolSearchOn({}), false); assert.equal(H.verifyOn({}), false); assert.equal(H.jobTimeLimitMs({}), 10 * 60_000); assert.equal(H.jobTimeLimitMs({ NEUROCLAW_AGENT_MAX_MS: '0' }), 0);
  assert.equal(H.repairOn({}), true); assert.equal(H.parallelOn({}), true); assert.equal(H.modelRetries({}), 2); assert.equal(H.cycleNudgeOn({}), true);
  const max = { NEUROCLAW_HARNESS_MAX: 'on' };
  assert.ok(H.maxToolsOn(max) && H.toolSearchOn(max) && H.verifyOn(max) && H.planFirstOn(max) && H.transcriptOn(max));
  assert.equal(H.jobTimeLimitMs(max), 15 * 60_000);
  assert.equal(H.verifyOn({ ...max, NEUROCLAW_AGENT_VERIFY: 'off' }), false, 'each switch can still be turned off on its own');
  assert.equal(H.repairOn({ NEUROCLAW_TOOL_REPAIR: '0' }), false);
  assert.equal(H.maxTools({}).length, 0); assert.ok(H.maxTools(max).length >= 11);
  assert.ok(H.harnessSwitches(max).every(s => s.name.startsWith('NEUROCLAW_')));
});

test('call repair: misspelt and borrowed tool names, alias argument names, and string numbers', () => {
  const names = ['read_file', 'bash', 'edit_file', 'web_fetch', 'mcp__gh__create_issue', 'glob'];
  assert.equal(H.repairName('ReadFile', names), 'read_file');
  assert.equal(H.repairName('read-file', names), 'read_file');
  assert.equal(H.repairName('shell', names), 'bash');
  assert.equal(H.repairName('str_replace', names), 'edit_file');
  assert.equal(H.repairName('create_issue', names), 'mcp__gh__create_issue');
  assert.equal(H.repairName('web_fecth', names), 'web_fetch', 'a typo of two letters in a long name');
  assert.equal(H.repairName('zzz', names), null);
  assert.equal(H.repairName('delete_everything', names), null, 'no wild guesses');
  const spec = T.READ_FILE;
  assert.deepEqual(H.repairArgs(spec, { file_path: 'a.txt', offset: '3', limit: '10' }).args, { path: 'a.txt', offset: 3, limit: 10 });
  assert.deepEqual(H.repairArgs(spec, '{"path": "b.txt"}').args, { path: 'b.txt' });
  assert.deepEqual(H.repairArgs(T.BASH, 'ls -la').args, { command: 'ls -la' }, 'a bare value goes to the one required argument');
  assert.deepEqual(H.repairArgs(T.BASH, { value: 'pwd' }).args, { command: 'pwd' });
  assert.deepEqual(H.repairArgs(T.EDIT_FILE, { path: 'x', old_string: 'a', new_string: 'b', replace_all: 'true' }).args, { path: 'x', old_text: 'a', new_text: 'b', replace_all: true });
  const tools = new Map(T.BUILTIN_TOOLS.map(t => [t.name, t]));
  const r = H.repairCall({ name: 'cat', arguments: { filename: 'x' } }, tools);
  assert.equal(r.call.name, 'read_file'); assert.deepEqual(r.call.arguments, { path: 'x' }); assert.match(r.note, /"cat" read as read_file/);
});

test('in the loop, a misspelt call runs as the tool it meant and the model is told how it was read', async () => {
  const { wb, root, ctx } = make();
  writeFileSync(path.join(root, 'notes.txt'), 'hello there\n');
  const { model, seen } = scripted([call('ReadFile', { file_path: 'notes.txt' }), 'It says hello there.']);
  const r = await L.runToolLoop({ model, system: '', prompt: 'what is in notes.txt', tools: T.BUILTIN_TOOLS, ctx });
  assert.equal(r.stoppedBy, 'answer'); assert.equal(r.steps[0].tool, 'read_file'); assert.ok(r.steps[0].ok);
  const toolTurn = seen[1].at(-1).content;
  assert.match(toolTurn, /Call read as read_file/); assert.match(toolTurn, /hello there/);
  const off = scripted([call('ReadFile', { file_path: 'notes.txt' }), 'done']);
  const r2 = await L.runToolLoop({ model: off.model, system: '', prompt: 'x', tools: T.BUILTIN_TOOLS, ctx, repair: false });
  assert.equal(r2.steps[0].ok, false, 'with repair off it fails as before');
  wb.close(); removeDir(root);
});

test('read-only calls in one reply run at the same time; a reply with a write in it runs in order', async () => {
  const { root, ctx } = free();
  let running = 0, most = 0;
  const slow = (name, permission) => ({ name, permission, description: name, parameters: { type: 'object', properties: {}, required: [] },
    async run() { running++; most = Math.max(most, running); await H.sleep(60); running--; return name; } });
  const tools = [slow('a', 'read'), slow('b', 'search'), slow('c', 'read'), slow('w', 'write')];
  let { model } = scripted([call('a', {}) + call('b', {}) + call('c', {}), 'ok']);
  let r = await L.runToolLoop({ model, system: '', prompt: 'x', tools, ctx });
  assert.equal(most, 3); assert.deepEqual(r.steps.map(s => s.tool), ['a', 'b', 'c'], 'results keep their order');
  most = 0;
  ({ model } = scripted([call('a', {}) + call('w', {}) + call('c', {}), 'ok']));
  r = await L.runToolLoop({ model, system: '', prompt: 'x', tools, ctx });
  assert.equal(most, 1);
  removeDir(root);
});

test('a model call that throws is tried again; one that keeps failing still ends the job with the error', async () => {
  const { root, ctx } = free();
  let { model, seen } = scripted([new Error('worker busy'), 'Fine now.']);
  let r = await L.runToolLoop({ model, system: '', prompt: 'x', tools: [], ctx, retryMs: 1 });
  assert.equal(r.stoppedBy, 'answer'); assert.equal(r.text, 'Fine now.'); assert.equal(seen.length, 2);
  ({ model, seen } = scripted([new Error('a'), new Error('b'), new Error('c')]));
  r = await L.runToolLoop({ model, system: '', prompt: 'x', tools: [], ctx, retryMs: 1 });
  assert.equal(r.stoppedBy, 'error'); assert.match(r.text, /c/); assert.equal(seen.length, 3);
  ({ model, seen } = scripted([new Error('a'), 'never']));
  r = await L.runToolLoop({ model, system: '', prompt: 'x', tools: [], ctx, retries: 0 });
  assert.equal(r.stoppedBy, 'error'); assert.equal(seen.length, 1);
  removeDir(root);
});

test('an A,B,A,B loop is pointed out once and stopped if it goes on', async () => {
  assert.equal(H.cycleCount(['a', 'b', 'a', 'b']), 2);
  assert.equal(H.cycleCount(['x', 'a', 'b', 'c', 'a', 'b', 'c', 'a', 'b', 'c']), 3);
  assert.equal(H.cycleCount(['a', 'a', 'a', 'a']), 0, 'one call over and over is the exact-repeat check');
  assert.equal(H.cycleCount(['a', 'b', 'c', 'd']), 0);
  const { root, ctx } = free();
  const t = (name) => ({ name, permission: 'read', description: name, parameters: { type: 'object', properties: {}, required: [] }, async run() { return 'same'; } });
  const { model, seen } = scripted([call('a', {}), call('b', {}), call('a', {}), call('b', {}), call('a', {}), call('b', {}), 'never']);
  const r = await L.runToolLoop({ model, system: '', prompt: 'x', tools: [t('a'), t('b')], ctx });
  assert.equal(r.stoppedBy, 'repeat'); assert.equal(r.steps.length, 5);
  assert.ok(seen[4].some(x => x.role === 'user' && /\[harness\]/.test(x.content)), 'the nudge came before it was stopped');
  removeDir(root);
});

test('a result too long for the context is cut but kept whole for unzip_context', async () => {
  const { root, ctx } = free();
  const big = 'line of output\n'.repeat(2000);
  const tool = { name: 'dump', permission: 'read', description: 'd', parameters: { type: 'object', properties: {}, required: [] }, async run() { return big; } };
  const unzip = (await W('context-cleaner')).CONTEXT_TOOLS.find(x => x.name === 'unzip_context');
  const { model, seen } = scripted([call('dump', {}), call('unzip_context', { which: '1' }), 'ok']);
  await L.runToolLoop({ model, system: '', prompt: 'x', tools: [tool, unzip], ctx, resultChars: 1000 });
  assert.match(seen[1].at(-1).content, /unzip_context 1 brings it back/);
  assert.ok(seen[2].at(-1).content.length > big.length, 'unzip brought back every line');
  removeDir(root);
});

test('self-check: after tool use the model looks once more before the answer goes out', async () => {
  const { root, ctx } = free();
  const t = { name: 'count', permission: 'read', description: 'c', parameters: { type: 'object', properties: {}, required: [] }, async run() { return '7'; } };
  const { model, seen } = scripted([call('count', {}), 'There are 5.', 'There are 7.']);
  const r = await L.runToolLoop({ model, system: '', prompt: 'how many', tools: [t], ctx, verify: true });
  assert.equal(r.text, 'There are 7.'); assert.match(seen[2].at(-1).content, /check the answer/);
  const plain = scripted(['Hi!']);
  assert.equal((await L.runToolLoop({ model: plain.model, system: '', prompt: 'hi', tools: [t], ctx, verify: true })).text, 'Hi!', 'no tools used, no extra turn');
  removeDir(root);
});

test('a time limit ends the job like the step limit: one last answer with no tools', async () => {
  const { root, ctx } = free();
  const t = { name: 'slow', permission: 'read', description: 's', parameters: { type: 'object', properties: { n: { type: 'integer' } }, required: [] }, async run() { await H.sleep(40); return 'x'; } };
  const { model, seen } = scripted([call('slow', { n: 1 }), call('slow', { n: 2 }), 'Out of time; here is what I have.']);
  const r = await L.runToolLoop({ model, system: '', prompt: 'x', tools: [t], ctx, maxMs: 20 });
  assert.equal(r.stoppedBy, 'time-limit'); assert.equal(r.text, 'Out of time; here is what I have.');
  assert.match(seen.at(-1).at(-1).content, /time for this job/);
  removeDir(root);
});

test('ask_user ends the job with the question and its choices; a person at the terminal is asked at once', async () => {
  const { root, ctx } = free();
  let { model } = scripted([call('ask_user', { question: 'Which colour?', options: ['grey', 'white'] }), 'never']);
  let r = await L.runToolLoop({ model, system: '', prompt: 'paint it', tools: [H.ASK_USER], ctx });
  assert.equal(r.stoppedBy, 'ask'); assert.equal(r.text, 'Which colour?\n\n1. grey\n2. white');
  const live = { ...ctx, askUser: async (q, opts) => opts[1] };
  ({ model } = scripted([call('ask_user', { question: 'Which colour?', options: ['grey', 'white'] }), 'Painted it white.']));
  r = await L.runToolLoop({ model, system: '', prompt: 'paint it', tools: [H.ASK_USER], ctx: live });
  assert.equal(r.stoppedBy, 'answer'); assert.match(r.steps[0].result, /answered: white/);
  removeDir(root);
});

test('tool search: only core tools are written out; others are listed and loaded on demand (and still callable)', async () => {
  const { root, ctx } = free();
  const tools = [...T.BUILTIN_TOOLS.filter(t => t.name === 'read_file'), H.CALC, H.NOW, H.GIT];
  const { model, seen } = scripted([call('tool_search', { query: 'arithmetic' }), call('calc', { expression: '2^10' }), 'It is 1024.']);
  const r = await L.runToolLoop({ model, system: '', prompt: 'what is 2^10', tools, ctx, toolSearch: true });
  const sys0 = seen[0][0].content;
  assert.match(sys0, /"name":"read_file"/); assert.doesNotMatch(sys0, /"name":"calc"/); assert.match(sys0, /- calc: /);
  assert.match(seen[1].at(-1).content, /Loaded calc/);
  assert.match(seen[1][0].content, /"name":"calc"/, 'loaded tools join the written-out list');
  assert.equal(r.steps[1].result, '2^10 = 1024');
  assert.deepEqual(H.searchTools('git, now', tools).map(t => t.name).sort(), ['git', 'now']);
  removeDir(root);
});

test('calc is exact: big whole numbers, fractions, factorials, functions, and no eval', () => {
  assert.equal(H.calculate('2^100'), '1267650600228229401496703205376');
  assert.equal(H.calculate('1/3 + 1/6'), '0.5');
  assert.match(H.calculate('1/3 + 1/12'), /^5\/12 \(about 0\.41666/);
  assert.equal(H.calculate('0.1 + 0.2'), '0.3');
  assert.equal(H.calculate('1/8'), '0.125');
  assert.equal(H.calculate('20!'), '2432902008176640000');
  assert.equal(H.calculate('17! / 15!'), '272');
  assert.equal(H.calculate('-7 % 3'), '2');
  assert.equal(H.calculate('7 // 2'), '3');
  assert.equal(H.calculate('2(3+4)'), '14');
  assert.equal(H.calculate('sqrt(16) + abs(-2)'), '6');
  assert.equal(H.calculate('round(2.5)'), '3');
  assert.equal(H.calculate('1,000,000 * 3'), '3000000');
  assert.match(H.calculate('sin(pi/2)'), /^1$/);
  assert.throws(() => H.calculate('1/0'), /zero/);
  assert.throws(() => H.calculate('process.exit()'), /Unknown name/);
  assert.throws(() => H.calculate('2 +'), /ended too early/);
});

test('multi_edit is all or nothing', async () => {
  const { wb, root, ctx } = make();
  const f = path.join(root, 'a.ts');
  writeFileSync(f, 'const a = 1;\nconst b = 2;\n');
  assert.match(await H.MULTI_EDIT.run({ path: 'a.ts', edits: [{ old_text: 'a = 1', new_text: 'a = 10' }, { old_text: 'b = 2', new_text: 'b = 20' }] }, ctx), /2 edit\(s\)/);
  assert.equal(readFileSync(f, 'utf8'), 'const a = 10;\nconst b = 20;\n');
  assert.match(await H.MULTI_EDIT.run({ path: 'a.ts', edits: [{ old_text: 'a = 10', new_text: 'a = 0' }, { old_text: 'missing', new_text: 'x' }] }, ctx), /Edit 2: old_text was not found/);
  assert.equal(readFileSync(f, 'utf8'), 'const a = 10;\nconst b = 20;\n', 'the first edit was not written either');
  wb.close(); removeDir(root);
});

test('apply_patch reads unified diffs and *** Begin Patch, checks every file first, adds, moves and deletes', async () => {
  const { wb, root, ctx } = make();
  writeFileSync(path.join(root, 'one.txt'), 'a\nb\nc\nd\n');
  writeFileSync(path.join(root, 'two.txt'), 'x\ny\n');
  writeFileSync(path.join(root, 'old.txt'), 'bye\n');
  const unified = ['--- a/one.txt', '+++ b/one.txt', '@@ -1,4 +1,4 @@', ' a', '-b', '+B', ' c', ' d', '--- /dev/null', '+++ b/new/three.txt', '@@ -0,0 +1,2 @@', '+hello', '+world', '--- a/old.txt', '+++ /dev/null', '@@ -1 +0,0 @@', '-bye', ''].join('\n');
  assert.match(await H.APPLY_PATCH.run({ patch: unified }, ctx), /Patch applied: updated one.txt.*added new\/three.txt.*deleted old.txt/);
  assert.equal(readFileSync(path.join(root, 'one.txt'), 'utf8'), 'a\nB\nc\nd\n');
  assert.equal(readFileSync(path.join(root, 'new/three.txt'), 'utf8'), 'hello\nworld\n');
  assert.ok(!existsSync(path.join(root, 'old.txt')));
  const codex = ['*** Begin Patch', '*** Update File: two.txt', '*** Move to: moved.txt', '@@', ' x', '-y', '+why', '*** Add File: four.txt', '+four', '*** End Patch'].join('\n');
  assert.match(await H.APPLY_PATCH.run({ patch: codex }, ctx), /moved two.txt to moved.txt/);
  assert.equal(readFileSync(path.join(root, 'moved.txt'), 'utf8'), 'x\nwhy\n'); assert.ok(!existsSync(path.join(root, 'two.txt')));
  assert.equal(readFileSync(path.join(root, 'four.txt'), 'utf8'), 'four\n');
  const bad = ['--- a/one.txt', '+++ b/one.txt', '@@ -1 +1 @@', '-a', '+A', '--- a/moved.txt', '+++ b/moved.txt', '@@ -1 +1 @@', '-nope', '+no', ''].join('\n');
  assert.match(await H.APPLY_PATCH.run({ patch: bad }, ctx), /Hunk 1 for moved.txt does not match.*Nothing was changed/);
  assert.equal(readFileSync(path.join(root, 'one.txt'), 'utf8'), 'a\nB\nc\nd\n', 'the hunk that fitted was not written');
  assert.match(await H.APPLY_PATCH.run({ patch: 'not a patch' }, ctx), /No file changes found/);
  wb.close(); removeDir(root);
});

test('notebook_edit replaces, inserts and deletes cells', async () => {
  const { wb, root, ctx } = make();
  const f = path.join(root, 'n.ipynb');
  writeFileSync(f, JSON.stringify({ cells: [{ cell_type: 'code', metadata: {}, source: ['print(1)\n'], outputs: [{ x: 1 }], execution_count: 3 }], metadata: {}, nbformat: 4, nbformat_minor: 5 }));
  await H.NOTEBOOK_EDIT.run({ path: 'n.ipynb', cell: 0, source: 'print(2)\nprint(3)' }, ctx);
  await H.NOTEBOOK_EDIT.run({ path: 'n.ipynb', cell: 0, source: '# Title', mode: 'insert', cell_type: 'markdown' }, ctx);
  let nb = JSON.parse(readFileSync(f, 'utf8'));
  assert.deepEqual(nb.cells.map(c => c.cell_type), ['markdown', 'code']);
  assert.deepEqual(nb.cells[1].source, ['print(2)\n', 'print(3)']); assert.deepEqual(nb.cells[1].outputs, []);
  await H.NOTEBOOK_EDIT.run({ path: 'n.ipynb', cell: 0, mode: 'delete' }, ctx);
  nb = JSON.parse(readFileSync(f, 'utf8'));
  assert.equal(nb.cells.length, 1);
  assert.match(await H.NOTEBOOK_EDIT.run({ path: 'n.ipynb', cell: 9 }, ctx), /out of range/);
  wb.close(); removeDir(root);
});

test('git reads without a shell and refuses anything that writes', async () => {
  assert.equal(H.gitReadOnlyProblem(['status']), null);
  assert.equal(H.gitReadOnlyProblem(['log', '--oneline', '-5']), null);
  assert.equal(H.gitReadOnlyProblem(['branch', '-a']), null);
  assert.match(H.gitReadOnlyProblem(['commit', '-m', 'x']), /read-only/);
  assert.match(H.gitReadOnlyProblem(['push']), /read-only/);
  assert.match(H.gitReadOnlyProblem(['branch', 'newbranch']), /create/);
  assert.match(H.gitReadOnlyProblem(['branch', '-D', 'main']), /create|change/);
  assert.match(H.gitReadOnlyProblem(['diff', '--output=/tmp/x']), /not allowed/);
  assert.match(H.gitReadOnlyProblem(['stash']), /stash list/);
  assert.deepEqual(H.splitArgs(`log --format="%h %s" -- 'a b'`), ['log', '--format=%h %s', '--', 'a b']);
  const { wb, root, ctx } = make();
  const g = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8' });
  if (g('init', '-q').status !== 0) { wb.close(); return; }
  writeFileSync(path.join(root, 'f.txt'), 'one\n');
  g('add', '.'); g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'first');
  writeFileSync(path.join(root, 'f.txt'), 'two\n');
  assert.match(await H.GIT.run({ args: 'log --oneline' }, ctx), /first/);
  assert.match(await H.GIT.run({ args: 'git diff' }, ctx), /-one\n\+two/);
  assert.match(await H.GIT.run({ args: 'reset --hard' }, ctx), /\[not done\]/);
  assert.equal(readFileSync(path.join(root, 'f.txt'), 'utf8'), 'two\n');
  wb.close(); removeDir(root);
});

test('http_request and download_file refuse this computer and the local network', async () => {
  const { root, ctx } = free();
  assert.match(await H.HTTP_REQUEST.run({ url: 'http://127.0.0.1:7861/api/status', method: 'POST', body: '{}' }, ctx), /not fetched/);
  assert.match(await H.HTTP_REQUEST.run({ url: 'http://192.168.1.1/' }, ctx), /not fetched/);
  assert.match(await H.HTTP_REQUEST.run({ url: 'https://example.com', method: 'GET', body: 'x' }, ctx), /has no body/);
  assert.match(await H.DOWNLOAD_FILE.run({ url: 'http://localhost/x', path: 'x' }, ctx), /not fetched/);
  assert.ok(!existsSync(path.join(root, 'x')));
  removeDir(root);
});

test('the new tools go through the workbench rules: edits ask, reads and arithmetic do not', async () => {
  const { wb, root, ctx, asked } = make();
  writeFileSync(path.join(root, 'a.txt'), 'x\n');
  await H.CALC.run({ expression: '1+1' }, ctx);
  await H.NOW.run({}, ctx);
  await H.THINK.run({ thought: 'plan' }, ctx);
  assert.equal(asked.length, 0);
  await H.MULTI_EDIT.run({ path: 'a.txt', edits: [{ old_text: 'x', new_text: 'y' }] }, ctx);
  assert.equal(asked.length, 1); assert.equal(asked[0].tool, 'edit');
  assert.match(await H.NOW.run({ time_zone: 'Not/AZone' }, ctx), /not a time zone/);
  wb.close(); removeDir(root);
});

test('transcripts: every step of a job written as JSON lines when switched on', async () => {
  const { root, ctx } = free();
  const { model } = scripted([call('calc', { expression: '6*7' }), 'It is 42.']);
  await L.runToolLoop({ model, system: '', prompt: 'six times seven', tools: [H.CALC], ctx, transcript: true, plugin: 'test' });
  const dir = path.join(data, 'harness', 'transcripts');
  const file = readdirSync(dir).find(f => f.includes('test'));
  const lines = readFileSync(path.join(dir, file), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(lines.map(l => l.type), ['start', 'model', 'tool', 'model', 'end']);
  assert.equal(lines[2].result, '6*7 = 42'); assert.equal(lines[4].stoppedBy, 'answer');
  removeDir(root);
});

test('the harness offers the extra tools only when switched on', async () => {
  const before = (await X.toolsFor({ name: 'build', tools: null, disallowed: [] }, null)).map(t => t.name);
  assert.ok(!before.includes('apply_patch'));
  process.env.NEUROCLAW_MAX_TOOLS = 'on';
  try {
    const after = (await X.toolsFor({ name: 'build', tools: null, disallowed: [] }, null)).map(t => t.name);
    for (const n of ['multi_edit', 'apply_patch', 'git', 'calc', 'ask_user', 'http_request']) assert.ok(after.includes(n), n);
    const plan = (await X.toolsFor({ name: 'plan', tools: ['read', 'search', 'fetch'], disallowed: [] }, null)).map(t => t.name);
    assert.ok(!plan.includes('apply_patch') && !plan.includes('multi_edit'), 'plan mode gets no editing tools');
  } finally { delete process.env.NEUROCLAW_MAX_TOOLS; }
});
