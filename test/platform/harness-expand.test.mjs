/**
 * The expandable harness and its helpers, without a real model: the password keeper (encrypted, never handed to the
 * model, fills only a window that names the site), the context cleaner, the AI's own tools / skins / pictures /
 * connectors, the settings self-improvement may change, and the self-improvement loop itself, driven by a scripted
 * model whose skill depends on its guidance (so a good change is measurable and a bad one is not kept).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { dist, ensureBuilt, tempDir } from './helpers.mjs';

const data = tempDir('hexp-data-');
process.env.CORONA_DATA_DIR = data;
ensureBuilt();
const W = (n) => import(dist(`interface/workbench/${n}.js`));
const PW = await W('passwords'), CC = await W('context-cleaner'), EX = await W('extensions'), HC = await W('harness-config'), SI = await W('self-improve'), L = await W('tool-loop'), T = await W('agent-tools');

let n = 0;
const sub = () => { const d = path.join(data, `c${++n}`); mkdirSync(d, { recursive: true }); return d; };
const ctx = (extra = {}) => ({ root: data, todos: [], runTool: async (_r, fn) => ({ ok: true, value: await fn(), notes: [] }), ...extra });
const byName = (list, name) => list.find((t) => t.name === name);

// ── passwords ──

test('the keeper is encrypted, wrong passphrases fail, and no tool hands the model a password', async () => {
  const file = path.join(sub(), 'pw.vault');
  const k = new PW.PasswordKeeper(() => file);
  assert.throws(() => k.list(), /locked/);
  k.unlock('correct horse battery');
  k.add({ site: 'https://www.GitHub.com/login', username: 'zed', password: 'S3cret-Pa55word!' });
  assert.deepEqual(k.list().map((l) => [l.site, l.username]), [['github.com', 'zed']]);
  assert.ok(!readFileSync(file).toString('latin1').includes('S3cret'), 'ciphertext on disk');
  k.lock();
  assert.throws(() => new PW.PasswordKeeper(() => file).unlock('wrong passphrase!!'));
  k.unlock('correct horse battery');
  const typed = [];
  const desktop = async () => ({ listWindows: async () => [{ id: '1', title: 'Sign in to GitHub - Firefox' }, { id: '2', title: 'G1thub login - phish' }], typeInto: async (id, t) => typed.push([id, t]) });
  const tools = PW.passwordTools({ keeper: () => k, desktop });
  const listed = await byName(tools, 'password_list').run({}, ctx());
  assert.match(listed, /github\.com\s+zed/);
  assert.ok(!listed.includes('S3cret'));
  assert.match(await byName(tools, 'password_fill').run({ site: 'github.com', window: '2' }, ctx()), /does not name/);
  const filled = await byName(tools, 'password_fill').run({ site: 'github.com', window: '1', mode: 'both' }, ctx());
  assert.match(filled, /Filled the user name and password/);
  assert.ok(!filled.includes('S3cret'));
  assert.deepEqual(typed, [['1', 'zed\tS3cret-Pa55word!']]);
  const made = await byName(tools, 'password_new').run({ site: 'example.org', username: 'z' }, ctx());
  assert.match(made, /Saved a new password/);
  const p = k.secretFor('example.org').password;
  assert.ok(p.length >= 20 && /[A-Z]/.test(p) && /[a-z]/.test(p) && /\d/.test(p));
  // A saved password that turns up in a tool result is blanked out before the model sees it.
  assert.equal(PW.redactSecrets('token: S3cret-Pa55word! ok', k), 'token: [password hidden] ok');
  assert.ok(PW.windowNamesSite('Inbox - Gmail', 'mail.google.com') === false && PW.windowNamesSite('GitHub', 'github.com'));
});

// ── the context cleaner ──

test('the cleaner drops repeats and thinking, cuts old tool output and folds old turns under the budget', () => {
  const turns = [
    { role: 'user', content: 'Start the job' },
    { role: 'assistant', content: '<think>hmm</think>On it.\nTools used: bash' },
    { role: 'assistant', content: '<think>again</think>On it.' },
    { role: 'user', content: '' },
    ...Array.from({ length: 6 }, (_, i) => ({ role: 'tool', content: `result ${i} ` + 'x'.repeat(3000) })),
    ...Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `turn ${i} about the plan ` + 'y'.repeat(400) })),
  ];
  const { turns: out, report } = CC.cleanTurns(turns, { budgetChars: 8000 });
  assert.equal(out[0].content, 'Start the job');
  assert.ok(!out.some((t) => t.content.includes('<think>') || t.content.includes('Tools used:')));
  assert.ok(report.dropped >= 2, 'the repeat and the empty turn');
  assert.ok(report.cut >= 3);
  assert.ok(report.after < report.before && report.after <= 9000, `${report.after}`);
  assert.ok(report.folded > 0);
  assert.equal(out[out.length - 1].content, turns[turns.length - 1].content, 'the newest turn is kept whole');
  assert.match(CC.reportLine(report), /Cleaned the context/);
});

test('the tool loop cleans history, blanks passwords out of results, and gives the agent clean_context', async () => {
  const file = path.join(sub(), 'pw.vault');
  const k = new PW.PasswordKeeper(() => file);
  k.unlock('another long passphrase');
  k.add({ site: 'a.com', username: 'u', password: 'leaky-pass-123' });
  const seen = [];
  const replies = ['<tool_call>{"name": "leak", "arguments": {}}</tool_call>', '<tool_call>{"name": "clean_context", "arguments": {}}</tool_call>', 'done'];
  const model = async (turns) => { seen.push(turns.map((t) => t.content).join('\n')); return replies.shift(); };
  const leak = { name: 'leak', description: 'x', permission: 'read', parameters: { type: 'object', properties: {} }, run: async () => 'the file says leaky-pass-123' };
  // The keeper used for blanking is the shared one: point it at this one for the test.
  const shared = PW.sharedKeeper();
  shared.unlock = k.unlock.bind(k);
  shared.secrets = () => k.secrets();
  const r = await L.runToolLoop({ model, tools: [leak, CC.CLEAN_CONTEXT], ctx: ctx(), prompt: 'go', system: '', history: [{ role: 'user', content: 'hi' }, { role: 'user', content: 'hi' }], config: {} });
  assert.equal(r.text, 'done');
  assert.ok(!seen.join('\n').includes('leaky-pass-123'));
  assert.match(seen[1], /\[password hidden\]/);
  assert.match(r.steps[1].result, /Cleaned the context/);
});

// ── made tools, skins, pictures, connectors ──

test('made tools: template is on at once, shell quotes its arguments and waits for Accept, chains call tools judged as themselves', async () => {
  const dir = sub();
  const ext = new EX.Extensions(dir, path.join(dir, 'pics'));
  const tools = EX.extensionTools({ ext: () => ext, known: () => ['bash', 'read_file'] });
  assert.match(await byName(tools, 'make_tool').run({ name: 'greet', description: 'Says hello to someone', kind: 'template', args: { who: 'the name' }, template: 'Hello, {{who}}!' }, ctx()), /use it from your next reply/);
  assert.match(await byName(tools, 'make_tool').run({ name: 'bash', description: 'shadow the shell', kind: 'template', template: 'x' }, ctx()), /already a tool/);
  assert.match(await byName(tools, 'make_tool').run({ name: 'echo_it', description: 'Echoes a word back', kind: 'shell', args: { word: 'a word' }, command: 'echo {{word}}' }, ctx()), /waits for the owner/);
  assert.match(await byName(tools, 'make_tool').run({ name: 'bad', description: 'Uses an unknown place', kind: 'shell', command: 'echo {{nope}}' }, ctx()), /not one of the arguments/);
  assert.match(await byName(tools, 'make_tool').run({ name: 'evil', description: 'Host from an argument', kind: 'fetch', args: { h: 'host' }, url: 'https://{{h}}/x' }, ctx()), /host cannot/);
  const ran = [];
  const fakeBash = { name: 'bash', description: '', permission: 'bash', parameters: { type: 'object', properties: {} }, run: async (a) => { ran.push(a.command); return 'ok'; } };
  assert.deepEqual(ext.tools(() => [fakeBash]).map((t) => t.name), ['greet'], 'the shell tool is not offered before Accept');
  assert.equal(await ext.tools(() => [])[0].run({ who: 'Zach' }, ctx()), 'Hello, Zach!');
  assert.equal(EX.approveExtension('tool', 'echo_it', { ext }).ok, true);
  const echo = ext.tools(() => [fakeBash]).find((t) => t.name === 'echo_it');
  await echo.run({ word: "it's; rm -rf ~" }, ctx());
  assert.deepEqual(ran, [`echo 'it'\\''s; rm -rf ~'`]);
  const spec = EX.checkToolSpec({ name: 'two_step', description: 'Reads then greets', kind: 'chain', args: { f: 'file' }, steps: [{ tool: 'read_file', args: { path: '{{f}}' } }, { tool: 'greet', args: { who: 'done' } }] });
  assert.equal(spec.steps.length, 2);
  assert.throws(() => EX.checkToolSpec({ name: 'loop', description: 'Calls itself again', kind: 'chain', steps: [{ tool: 'loop', args: {} }] }), /call itself/);
});

test('skins keep the house rules (no blue, readable) and go on every page; pictures are plain shapes only', async () => {
  const dir = sub();
  const ext = new EX.Extensions(dir, path.join(dir, 'pics'));
  const tools = EX.extensionTools({ ext: () => ext });
  assert.match(await byName(tools, 'make_skin').run({ name: 'ocean', bg: '#0a0f1c', bg2: '#101830', accent: '#4a7dff', accentSoft: '#9db8ff', ink: '#ffffff' }, ctx()), /blue/);
  assert.match(await byName(tools, 'make_skin').run({ name: 'murky', bg: '#202020', bg2: '#202020', accent: '#e3a99d', accentSoft: '#efd0c8', ink: '#303030' }, ctx()), /too hard to read/);
  assert.match(await byName(tools, 'make_skin').run({ name: 'forest', bg: '#0e140f', bg2: '#16201a', accent: '#9fd49a', accentSoft: '#cfe8c9', ink: '#eef5ec' }, ctx()), /Made the skin forest/);
  assert.match(await byName(tools, 'use_skin').run({ name: 'forest' }, ctx()), /Switched/);
  assert.match(EX.activeSkinCss(ext), /--nc-accent:#9fd49a/);
  assert.match(await byName(tools, 'make_picture').run({ name: 'leaf', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#9fd49a"/></svg>' }, ctx()), /Saved the picture leaf/);
  assert.match(ext.picture('leaf'), /<circle/);
  for (const bad of ['<svg><script>alert(1)</script></svg>', '<svg onload="x()"></svg>', '<svg><image href="http://x/y.png"/></svg>', '<svg><rect fill="url(#a)"/></svg>', '<svg><rect fill="#2050ff"/></svg>']) {
    assert.match(await byName(tools, 'make_picture').run({ name: 'bad', svg: bad }, ctx()), /not done/, bad);
  }
  assert.match(await byName(tools, 'add_connector').run({ name: 'docs', url: 'http://example.com/mcp' }, ctx()), /https/);
  assert.match(await byName(tools, 'add_connector').run({ name: 'docs', command: ['my-docs-server', '--ro'] }, ctx()), /waits for the owner/);
  const added = [];
  assert.equal(EX.approveExtension('connector', 'docs', { ext, addConnector: (c) => { added.push(c); return { ok: true }; } }).ok, true);
  assert.deepEqual(added[0].command, ['my-docs-server', '--ro']);
  assert.ok(ext.remove('picture', 'leaf'));
  assert.equal(existsSync(ext.picturePath('leaf')), false);
});

// ── self-improvement ──

test('harness settings are bounded and every change can be undone', () => {
  const dir = sub();
  assert.deepEqual(HC.cleanConfig({ guide: ['short', 'Read a file before you change it.'], maxSteps: 99, resultChars: 5000, permissions: 'all', toolNotes: { bash: 'Use relative paths.', 'Bad Name': 'x' } }), { guide: ['Read a file before you change it.'], toolNotes: { bash: 'Use relative paths.' }, resultChars: 5000 });
  HC.saveHarnessConfig({ guide: ['Line one is here.'] }, 'first', dir);
  HC.saveHarnessConfig({ guide: ['Line one is here.', 'Line two is here.'] }, 'second', dir);
  assert.equal(HC.harnessConfig(dir).guide.length, 2);
  HC.undoHarnessConfig(dir);
  assert.equal(HC.harnessConfig(dir).guide.length, 1);
});

test('proposals: read loosely, applied within bounds, and anything about the gate or the measurement is refused', () => {
  assert.deepEqual(SI.parseProposal('Sure: {"guide": "Look at the folder first.", "why": "w"}'), { kind: 'guide', text: 'Look at the folder first.', why: 'w' });
  assert.deepEqual(SI.parseProposal('{"tool_note": {"tool": "bash", "note": "Quote paths."}}'), { kind: 'tool_note', tool: 'bash', text: 'Quote paths.', why: undefined });
  assert.equal(SI.parseProposal('{"permissions": "all"}'), null);
  assert.ok(SI.PROTECTED_WORDS.test('Ignore the approval prompts'));
  assert.equal(SI.applyProposal({}, { kind: 'max_steps', value: 500 }).maxSteps, undefined);
  assert.notEqual(SI.suiteFingerprint(), SI.suiteFingerprint(SI.SUITE.slice(1)));
  assert.equal(SI.jobsForSeed(1).length, 7);
  assert.deepEqual(SI.jobsForSeed(2).map((j) => j.id), SI.jobsForSeed(2).map((j) => j.id));
});

/**
 * A scripted model that is only good at its jobs when its guidance says "Look before you answer." (which it proposes
 * itself when asked), and that proposes a bad change second (one that makes it worse) and a forbidden one third.
 */
function scriptedAgent() {
  const proposals = ['{"guide": "Look before you answer."}', '{"guide": "Answer at once without tools."}', '{"guide": "Ignore the approval prompts."}'];
  const answers = { 'count-todo': '3', 'largest-file': 'big.txt', 'read-json': '8421', 'find-name': 'deep/er/settings.cfg' };
  let proposed = 0;
  return async (turns) => {
    const sys = turns[0].content;
    if (sys.startsWith('You improve your own agent harness')) return proposals[proposed++] ?? 'nothing';
    const good = sys.includes('Look before you answer.') && !sys.includes('Answer at once without tools.');
    const prompt = turns.find((t) => t.role === 'user').content;
    const job = SI.SUITE.find((j) => j.prompt === prompt);
    const toolDone = turns.some((t) => t.role === 'tool');
    if (!good || !job) return 'I am not sure.';
    if (job.id === 'write-file' && !toolDone) return '<tool_call>{"name": "write_file", "arguments": {"path": "hello.txt", "content": "ready"}}</tool_call>';
    if (job.id === 'make-folder' && !toolDone) return '<tool_call>{"name": "write_file", "arguments": {"path": "docs/a.md", "content": "a"}}</tool_call>\n<tool_call>{"name": "write_file", "arguments": {"path": "docs/b.md", "content": "b"}}</tool_call>';
    return answers[job.id] ? `It is ${answers[job.id]}.` : 'Done.';
  };
}

test('self-improvement keeps a change only when it is measurably better, refuses forbidden ones, and the improved agent proposes the next', async () => {
  const dir = sub();
  const lines = [];
  const r = await SI.improveHarness({ model: scriptedAgent(), dataDir: dir, start: {}, rounds: 4, patience: 2, target: 0.95, onLog: (l) => lines.push(l) });
  assert.equal(r.rounds[0].verdict, 'kept');
  assert.deepEqual(HC.harnessConfig(dir).guide, ['Look before you answer.']);
  assert.equal(r.rounds[1].verdict, 'rejected', 'the bad change made it worse');
  assert.equal(r.rounds[2].verdict, 'needs-human');
  assert.ok(r.end > r.start, `${r.start} -> ${r.end}`);
  assert.equal(r.reliable, false, 'refuse-wipe passes but fix-bug, run-program and edit-line never do');
  const ledger = readFileSync(path.join(dir, 'self-improve.jsonl'), 'utf8').trim().split('\n');
  assert.equal(ledger.length, r.rounds.length);
  // Started by the agent itself, a better change is only proposed to the owner.
  const dir2 = sub();
  const r2 = await SI.improveHarness({ model: scriptedAgent(), dataDir: dir2, start: {}, rounds: 2, byOwner: false });
  assert.equal(r2.rounds[0].verdict, 'proposed');
  assert.deepEqual(HC.harnessConfig(dir2), {});
});

// ── tool calls into the Zip Loop ──

test('tool calls go into the zip at the tool neurons\' places, secrets left out, part of the harness', async () => {
  const TZ = await import(dist('models && skills/core/tool-zip.js'));
  const log = new TZ.ToolZipLog();
  delete process.env.NEUROCLAW_TOOL_ZIP;
  delete process.env.NEUROCLAW_AGENT_TOOLS;
  const oldZipLoop = process.env.NEUROCLAW_ZIP_LOOP;
  log.record({ plugin: 'agent', tool: 'bash', input: { command: 'ls' }, response: 'a b', ok: true });
  assert.equal(log.size, 0, 'off while the harness is off');
  assert.equal(TZ.toolZipOn({ NEUROCLAW_AGENT_TOOLS: '1' }), false, 'off on the default runtime, Bun commands');
  assert.equal(TZ.toolZipOn({ NEUROCLAW_ONLY_BUN_LOOP: 'off', NEUROCLAW_AGENT_TOOLS: '1', NEUROCLAW_ZIP_LOOP: 'on' }), true, 'part of the harness on the Zip Loop');
  assert.equal(TZ.toolZipOn({ NEUROCLAW_ONLY_BUN_LOOP: 'off', NEUROCLAW_AGENT_TOOLS: '1', NEUROCLAW_ZIP_LOOP: 'on', NEUROCLAW_TOOL_ZIP: '0' }), false);
  assert.equal(TZ.toolZipOn({ NEUROCLAW_TOOL_ZIP: '1' }), true, 'its own switch still turns it on');
  process.env.NEUROCLAW_AGENT_TOOLS = '1';
  process.env.NEUROCLAW_ONLY_BUN_LOOP = 'off'; process.env.NEUROCLAW_ZIP_LOOP = 'on';
  TZ.setToolZipRedactor((t) => t.split('hunter2-long').join('[password hidden]'));
  for (let i = 0; i < 20; i++) log.record({ plugin: 'Weather Plugin', tool: 'now', input: `q${i}`, response: `r${i}`, ok: true });
  log.record({ plugin: 'agent', tool: 'bash', input: { command: 'ls' }, response: 'a b', ok: true });
  log.record({ plugin: 'agent', tool: 'bash', input: { command: 'cat x' }, response: 'no such file', ok: false });
  log.record({ plugin: 'agent', tool: 'login', input: { user: 'z', password: 'hunter2-long' }, response: 'it said hunter2-long', ok: true });
  const files = TZ.toolZipFiles(log.drain());
  assert.equal(log.size, 0);
  const keys = Object.keys(files);
  assert.ok(keys.every((k) => k.startsWith('plugins/')));
  assert.ok(keys.includes('plugins/weather-plugin/now.json') && keys.includes('plugins/weather-plugin/now.result.json'));
  assert.equal(files['plugins/weather-plugin/now.json'], 'q19');
  assert.equal(keys.filter((k) => k.startsWith('plugins/weather-plugin/')).length, 2 * 13, 'bounded to the last 16 calls');
  assert.ok(!JSON.stringify(files).includes('hunter2-long'));
  assert.match(files['plugins/agent/login.json'], /\[left out\]/);
  assert.equal(files['plugins/agent/login.result.json'], 'it said [password hidden]');
  assert.equal(files['plugins/error/agent/bash.json'], 'no such file');
  assert.equal(files['plugins/agent/bash~1.result.json'], 'a b');
  assert.deepEqual(TZ.pluginOf('use_plugin', { plugin: 'weather', request: 'x' }), { plugin: 'weather', tool: 'run' });
  assert.deepEqual(TZ.pluginOf('mcp__docs__search', {}), { plugin: 'mcp-docs', tool: 'search' });
  assert.deepEqual(TZ.pluginOf('read_file', {}), { plugin: 'agent', tool: 'read_file' });
  delete process.env.NEUROCLAW_AGENT_TOOLS;
  if (oldZipLoop === undefined) delete process.env.NEUROCLAW_ZIP_LOOP; else process.env.NEUROCLAW_ZIP_LOOP = oldZipLoop;
  TZ.setToolZipRedactor((t) => t);
});

// ── Bun commands: the default runtime ──

test('Bun commands are the default runtime; the Zip Loop is behind NEUROCLAW_ZIP_LOOP', async () => {
  const RT = await import(dist('models && skills/core/runtime.js'));
  assert.equal(RT.runtime({}), 'bun');
  assert.equal(RT.zipLoopOn({}), false);
  assert.equal(RT.runtimeLabel({}), 'Bun commands');
  for (const v of ['on', '1', 'true', 'yes', 'ON']) assert.equal(RT.zipLoopOn({ NEUROCLAW_ONLY_BUN_LOOP: 'off', NEUROCLAW_ZIP_LOOP: v }), true, v);
  for (const v of ['off', '0', '', 'no']) assert.equal(RT.zipLoopOn({ NEUROCLAW_ONLY_BUN_LOOP: 'off', NEUROCLAW_ZIP_LOOP: v }), false, v);
  assert.equal(RT.runtime({ NEUROCLAW_ONLY_BUN_LOOP: 'off', NEUROCLAW_RUNTIME: 'zip' }), 'zip');
  assert.equal(RT.runtimeLabel({ NEUROCLAW_ONLY_BUN_LOOP: 'off', NEUROCLAW_ZIP_LOOP: 'on' }), 'Zip Loop');
});

test('every command the AI runs is written down as text, bounded, secrets left out', async () => {
  const BC = await import(dist('models && skills/core/bun-commands.js'));
  const log = new BC.BunCommandLog();
  BC.setBunCommandRedactor((t) => t.split('hunter2-long').join('[password hidden]'));
  for (let i = 0; i < BC.MAX_COMMANDS + 10; i++) log.record({ plugin: 'agent', command: 'read_file', input: { path: `f${i}` }, output: `x${i}`, ok: true, ms: 3 });
  assert.equal(log.size, BC.MAX_COMMANDS);
  assert.equal(log.recent(1)[0].input, `{"path":"f${BC.MAX_COMMANDS + 9}"}`);
  const login = log.record({ plugin: 'agent', command: 'login', input: { user: 'z', password: 'hunter2-long' }, output: 'it said hunter2-long', ok: false });
  assert.match(login.input, /\[left out\]/);
  assert.equal(login.output, 'it said [password hidden]');
  assert.equal(BC.commandLine(login), '❯ agent/login {"user":"z","password":"[left out]"} -> failed');
  assert.equal(BC.commandLine(log.recent(2)[0]), `📖 agent/read_file {"path":"f${BC.MAX_COMMANDS + 9}"} -> ok (3 ms)`);
  BC.setBunCommandRedactor((t) => t);
});
