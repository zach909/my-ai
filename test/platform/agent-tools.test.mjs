/**
 * The agent tool harness: reading the model's tool calls, the tools themselves, the loop that runs them, approvals held
 * in the agent's own tool gate, and the switch that keeps all of it off by default.
 *
 * The model is scripted here (a list of replies), so these tests check the harness, not how well a model uses it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { dist, ensureBuilt, tempDir, removeDir } from './helpers.mjs';

const data = tempDir('agt-data-');
process.env.CORONA_DATA_DIR = data;
process.env.NEUROCLAW_MANAGED_FILE = path.join(data, 'no-managed.json');
process.env.CORONA_SAFETY_FILE = path.join(data, 'tool-safety.json');
delete process.env.NEUROCLAW_AGENT_TOOLS;
ensureBuilt();
const W = (n) => import(dist(`interface/workbench/${n}.js`));
const P = await W('tool-protocol'), T = await W('agent-tools'), L = await W('tool-loop'), X = await W('agent-executor');
const { Workbench } = await W('workbench');
const CF = await import(dist('models && skills/core/open-model/chat-format.js'));
const TS = await import(dist('models && skills/core/tool-safety.js'));

/** A model that gives these replies in order and records what it was shown. */
function scripted(replies) {
  const seen = [];
  const model = async (turns) => { seen.push(turns.map(t => ({ ...t }))); if (!replies.length) throw new Error('script ran out'); return replies.shift(); };
  return { model, seen };
}
const call = (name, args) => `<tool_call>\n${JSON.stringify({ name, arguments: args })}\n</tool_call>`;

function make(opts = {}) {
  const root = tempDir('agt-proj-'), dd = tempDir('agt-d-');
  const asked = [];
  const wb = new Workbench({ root, dataDir: dd, approve: async (req, why) => { asked.push(req); return opts.approve ? opts.approve(req, why) : true; } });
  const ctx = X.contextFor({ agent: { name: 'build' }, runTool: (r, fn) => wb.runTool({ ...r, agent: r.agent ?? 'build' }, fn), subagents: opts.subagents ?? (async () => []) }, wb, root, opts.plugins);
  return { wb, root, ctx, asked };
}

// These check the plain text form of the tool loop; the same loop in command code, the default, is in command-io.test.mjs.
process.env.NEUROCLAW_ONLY_BUN_LOOP = 'off'; process.env.NEUROCLAW_COMMAND_IO = 'off';

test('tool calls are read from the trained format and from the untidy ways a small model writes them', () => {
  const names = ['read_file', 'bash'];
  let r = P.parseToolCalls(`Let me look.\n${call('read_file', { path: 'a.txt' })}`, names);
  assert.equal(r.text, 'Let me look.'); assert.deepEqual(r.calls, [{ name: 'read_file', arguments: { path: 'a.txt' } }]);
  r = P.parseToolCalls('<tool_call>\n{"name": "bash", "arguments": {"command": "ls",},}', names);
  assert.deepEqual(r.calls, [{ name: 'bash', arguments: { command: 'ls' } }], 'no closing marker and trailing commas');
  r = P.parseToolCalls('<tool_call>{"name":"bash","parameters":"{\\"command\\":\\"pwd\\"}"}</tool_call>', names);
  assert.deepEqual(r.calls[0].arguments, { command: 'pwd' }, '"parameters" as a JSON string');
  r = P.parseToolCalls('{"name": "read_file", "arguments": {"path": "x"}}', names);
  assert.equal(r.calls.length, 1, 'a bare call object, as a model whose markers are dropped writes it');
  r = P.parseToolCalls('{"name": "Ada", "age": 3}', names);
  assert.equal(r.calls.length, 0, 'JSON that names no offered tool is just text');
  r = P.parseToolCalls('Just an answer.', names);
  assert.equal(r.calls.length, 0); assert.equal(r.text, 'Just an answer.');
  r = P.parseToolCalls('<tool_call>not json at all</tool_call>', names);
  assert.equal(r.calls.length, 0); assert.equal(r.broken.length, 1);
  assert.match(P.toolsPrompt([T.READ_FILE]), /<tools>\n\{"type":"function","function":\{"name":"read_file"/);
  assert.equal(P.checkArgs(T.READ_FILE, {}), '"path" is required.');
  assert.equal(P.checkArgs(T.READ_FILE, { path: 'a', limit: 'ten' }), '"limit" should be a integer.');
});

test('tool turns render in the model\'s trained format, by marker id, and flatten to text for other models', () => {
  const ids = { '<|im_start|>': 1, '<|im_end|>': 2, '<tool_call>': 3, '</tool_call>': 4, '<tool_response>': 5, '</tool_response>': 6 };
  const pieces = { idOf: (m) => ids[m] ?? -1, encode: (t) => [...Buffer.from(t)].map(b => 1000 + b) };
  const out = CF.chatIds(pieces, [
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: '', toolCalls: [{ name: 'bash', arguments: { command: 'ls' } }] },
    { role: 'tool', content: 'a.txt' }, { role: 'tool', content: 'b.txt' },
  ]);
  assert.equal(out.filter(x => x === 3).length, 1); assert.equal(out.filter(x => x === 5).length, 2);
  assert.equal(out.filter(x => x === 1).length, 4, 'two tool results share one user turn, plus the reply start');
  const flat = CF.flattenToolTurns([{ role: 'assistant', content: 'ok', toolCalls: [{ name: 'bash', arguments: {} }] }, { role: 'tool', content: 'x' }, { role: 'tool', content: 'y' }]);
  assert.equal(flat.length, 2); assert.equal(flat[1].role, 'user');
  assert.match(flat[0].content, /<tool_call>\n\{"name":"bash"/); assert.match(flat[1].content, /<tool_response>\nx\n<\/tool_response>\n<tool_response>\ny/);
});

test('the loop: read, edit, answer; edits are checkpointed and asked for, reads in the workspace are not', async () => {
  const { wb, root, ctx, asked } = make();
  writeFileSync(path.join(root, 'notes.txt'), 'colour: blue\nsize: 3\n');
  const { model, seen } = scripted([
    call('read_file', { path: 'notes.txt' }),
    call('edit_file', { path: 'notes.txt', old_text: 'blue', new_text: 'coral' }),
    'I changed the colour to coral.',
  ]);
  const r = await L.runToolLoop({ model, system: 'You are a test.', prompt: 'make it coral', tools: T.BUILTIN_TOOLS, ctx });
  assert.equal(r.stoppedBy, 'answer'); assert.equal(r.text, 'I changed the colour to coral.');
  assert.deepEqual(r.steps.map(s => s.tool), ['read_file', 'edit_file']);
  assert.equal(readFileSync(path.join(root, 'notes.txt'), 'utf8'), 'colour: coral\nsize: 3\n');
  assert.deepEqual(asked.map(a => a.tool), ['edit'], 'only the edit asked');
  assert.match(seen[1].at(-1).content, /1\tcolour: blue/, 'the model saw the numbered file');
  assert.match(seen[0][0].content, /<tools>/); assert.match(seen[0][0].content, /You are a test\./);
  wb.checkpoints.end();
  assert.ok(wb.checkpoints.list().length >= 1); wb.checkpoints.undo({ force: true });
  assert.equal(readFileSync(path.join(root, 'notes.txt'), 'utf8'), 'colour: blue\nsize: 3\n', 'undo puts it back');
  assert.equal(L.toolsUsedLine(r.steps), 'Tools used: read_file, edit_file');
  wb.close(); removeDir(root);
});

test('a refused tool is reported to the model, not done; unknown tools and bad arguments get a clear answer', async () => {
  const { wb, root, ctx } = make({ approve: () => false });
  const { model, seen } = scripted([
    call('bash', { command: 'touch made-it' }),
    call('teleport', { where: 'mars' }),
    call('read_file', {}),
    'I could not run it.',
  ]);
  const r = await L.runToolLoop({ model, system: '', prompt: 'make a file', tools: T.BUILTIN_TOOLS, ctx });
  assert.equal(existsSync(path.join(root, 'made-it')), false);
  assert.match(r.steps[0].result, /^\[not done\] Needs approval/);
  assert.match(r.steps[1].result, /no tool called "teleport"/);
  assert.match(r.steps[2].result, /"path" is required/);
  assert.equal(seen.length, 4); assert.equal(r.stoppedBy, 'answer');
  wb.close(); removeDir(root);
});

test('bash, glob, grep, write, list and the task list', async () => {
  const { wb, root, ctx } = make();
  mkdirSync(path.join(root, 'src'), { recursive: true });
  writeFileSync(path.join(root, 'src', 'a.ts'), 'export const answer = 42;\n');
  assert.match(await T.BASH.run({ command: 'echo hi && pwd' }, ctx), new RegExp(`hi\\n${root.replace(/[/\\]/g, '.')}\\n\\[exit code 0\\]`));
  assert.match(await T.BASH.run({ command: 'exit 3' }, ctx), /\[exit code 3\]/);
  assert.match(await T.BASH.run({ command: 'sleep 5', timeout_ms: 1000 }, ctx), /stopped after 1 s/);
  assert.equal(await T.GLOB.run({ pattern: '**/*.ts' }, ctx), 'src/a.ts');
  assert.equal(await T.GREP.run({ pattern: 'answer\\s*=' }, ctx), 'src/a.ts:1: export const answer = 42;');
  assert.match(await T.WRITE_FILE.run({ path: 'docs/new.md', content: '# Hi\n' }, ctx), /Created docs\/new.md/);
  assert.equal(await T.LIST_DIR.run({}, ctx), 'docs/\nsrc/');
  assert.match(await T.EDIT_FILE.run({ path: 'src/a.ts', old_text: 'nope', new_text: 'x' }, ctx), /\[not done\] old_text was not found/);
  assert.match(await T.TODO_WRITE.run({ todos: [{ content: 'one', status: 'completed' }, { content: 'two' }] }, ctx), /\[x\] one\n\[ \] two/);
  assert.equal(ctx.todos.length, 2);
  assert.match(await T.REMEMBER.run({ text: 'The tests need the backend built first.' }, ctx), /Saved/);
  assert.match(await T.RECALL.run({ query: 'tests backend' }, ctx), /backend built first/);
  wb.close(); removeDir(root);
});

test('reading outside the workspace asks; the web refuses private addresses; pages become text', async () => {
  const { wb, root, ctx, asked } = make({ approve: () => false });
  assert.match(await T.READ_FILE.run({ path: '/etc/hostname' }, ctx), /\[not done\] Needs approval/);
  assert.equal(asked.at(-1).tool, 'read'); assert.equal(asked.at(-1).target, '/etc/hostname');
  wb.close(); removeDir(root);
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.9', '172.20.0.1', '169.254.1.1', '::1', 'fd00::1', '::ffff:127.0.0.1']) assert.ok(T.isPrivateAddress(ip), ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700::1111']) assert.ok(!T.isPrivateAddress(ip), ip);
  const open = make();
  assert.match(await T.WEB_FETCH.run({ url: 'http://127.0.0.1:7861/api/status' }, open.ctx), /\[not done\] Addresses on this computer/);
  assert.match(await T.WEB_FETCH.run({ url: 'file:///etc/passwd' }, open.ctx), /\[not done\] Only http and https/);
  open.wb.close(); removeDir(open.root);
  assert.equal(T.htmlToText('<html><style>x{}</style><h1>Title</h1><p>A &amp; B&#33;</p><script>bad()</script><ul><li>one</li></ul></html>'), 'Title\nA & B!\n\n- one');
});

test('sub-agents and plugins are tools; read-only agents are offered only read-only tools', async () => {
  const jobs = [];
  const ran = [];
  const plugins = { list: () => [{ id: 'notifications', description: 'Desktop notifications' }], run: async (id, req) => { ran.push([id, req]); return { status: 'ran', text: 'shown' }; } };
  const { wb, root, ctx } = make({ subagents: async (j) => { jobs.push(...j); return [{ agent: j[0].agent, ok: true, summary: 'found it in src/x.ts', ms: 1 }]; }, plugins });
  assert.equal(await T.AGENT.run({ prompt: 'find the login code', type: 'explore' }, ctx), 'found it in src/x.ts');
  assert.deepEqual(jobs, [{ agent: 'explore', prompt: 'find the login code' }]);
  assert.equal(await T.USE_PLUGIN.run({ plugin: 'notifications', request: 'say hi' }, ctx), '[ran] shown');
  assert.match(await T.USE_PLUGIN.run({ plugin: 'email', request: 'x' }, ctx), /No plugin "email" is switched on/);
  const plan = T.toolsForAgent(T.BUILTIN_TOOLS, { tools: ['read', 'search', 'fetch'], disallowed: [] }).map(t => t.name);
  assert.deepEqual(plan, ['read_file', 'list_dir', 'glob', 'grep', 'web_search', 'web_fetch', 'todo_write', 'recall']);
  const noBash = T.toolsForAgent(T.BUILTIN_TOOLS, { tools: null, disallowed: ['bash'] }).map(t => t.name);
  assert.ok(!noBash.includes('bash') && noBash.includes('write_file'));
  wb.close(); removeDir(root);
});

test('the loop stops on a repeated call, and after the step limit asks once more for an answer with no tools', async () => {
  const { wb, root, ctx } = make();
  const same = call('list_dir', {});
  let r = await L.runToolLoop({ model: scripted([same, same, same, 'never']).model, system: '', prompt: 'x', tools: T.BUILTIN_TOOLS, ctx });
  assert.equal(r.stoppedBy, 'repeat'); assert.equal(r.steps.length, 2);
  const { model, seen } = scripted([call('list_dir', {}), call('glob', { pattern: '*' }), call('grep', { pattern: 'a' }), 'Here is what I found.']);
  r = await L.runToolLoop({ model, system: '', prompt: 'x', tools: T.BUILTIN_TOOLS, ctx, maxSteps: 2 });
  assert.equal(r.stoppedBy, 'max-steps'); assert.equal(r.text, 'Here is what I found.');
  assert.match(seen.at(-1).at(-1).content, /used all 2 tool steps/);
  wb.close(); removeDir(root);
});

test('approvals wait in the agent\'s own tool gate; approving one runs nothing there, the loop runs it', async () => {
  const gate = new TS.ToolGate({ settings: () => TS.defaultSafety() });
  const approve = X.gateApprover(() => gate, () => 5000);
  const waiting = approve({ tool: 'bash', target: 'rm -rf build' }, 'asks first');
  await new Promise(r => setTimeout(r, 20));
  const [held] = gate.pending();
  assert.ok(held, 'it is in the approval list'); assert.equal(held.toolId, 'terminal'); assert.equal(held.inline, true);
  assert.match(held.request, /\[agent tool\] bash: rm -rf build/);
  let ran = false;
  await gate.decide(held.id, true, async () => { ran = true; return 'x'; });
  assert.equal(await waiting, true); assert.equal(ran, false, 'the registry run was not called');
  const no = approve({ tool: 'write', target: 'a.txt' }, '');
  await new Promise(r => setTimeout(r, 20));
  await gate.decide(gate.pending()[0].id, false, async () => null);
  assert.equal(await no, false);
  const quick = X.gateApprover(() => gate, () => 30);
  assert.equal(await quick({ tool: 'fetch', target: 'https://example.com' }, ''), false, 'nobody answered in time');
  assert.equal(gate.pending()[0].toolId, 'browser');
  const full = new TS.ToolGate({ settings: () => ({ ...TS.defaultSafety(), fullAccess: true }) });
  assert.equal(await X.gateApprover(() => full)({ tool: 'bash', target: 'ls' }, ''), true, 'complete access asks nothing');
  assert.equal(X.gateIdFor('mcp:github:create_issue'), 'agent-tools');
});

test('on by default; switched off, the executor and the chat hook leave everything as it was', async (t) => {
  for (const v of [undefined, '', '1', 'on']) assert.equal(X.agentToolsOn({ NEUROCLAW_AGENT_TOOLS: v }), true, `${v}`);
  for (const v of ['0', 'off', 'false', 'No']) assert.equal(X.agentToolsOn({ NEUROCLAW_AGENT_TOOLS: v }), false, v);
  process.env.NEUROCLAW_AGENT_TOOLS = '0'; t.after(() => { delete process.env.NEUROCLAW_AGENT_TOOLS; });
  const exec = X.toolLoopExecutor(async (c) => `old: ${c.prompt}`, { workbench: () => null, model: () => async () => 'should not run' });
  assert.equal(await exec({ prompt: 'hi', system: '', history: [], agent: { name: 'build', tools: null }, route: { effort: 'medium' } }), 'old: hi');
  assert.equal(await X.chatToolTurn({ system: '', history: [], prompt: 'hi', maxTokens: 10 }, { workbench: () => null }), null);
  delete process.env.NEUROCLAW_AGENT_TOOLS;
  // Switched on with a model: the loop answers, and the tools used are named beside the answer.
  const { wb, root } = make();
  writeFileSync(path.join(root, 'a.txt'), 'x');
  const on = X.toolLoopExecutor(async () => 'old', { on: () => true, workbench: () => wb, model: () => scripted([call('list_dir', {}), 'There is a.txt.']).model });
  const text = await on({ prompt: 'what is here', system: '', history: [], agent: wb.agents().find(a => a.name === 'build'), route: { effort: 'medium' }, runTool: (r, fn) => wb.runTool(r, fn), subagents: async () => [] });
  assert.equal(text, 'There is a.txt.\n\n(Tools used: list_dir)');
  const chat = await X.chatToolTurn({ system: 'Be brief.', history: [], prompt: 'hi', maxTokens: 10 }, { on: () => true, workbench: () => wb, model: () => async () => 'Hello.' });
  assert.equal(chat.text, 'Hello.');
  wb.close(); removeDir(root);
});
