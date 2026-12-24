/**
 * The complete harness: live steps, stopping and adding while it works, the commands that come with it, @mentions, skill
 * folders, code lookup, background agents, the one switch, the review after every round, and the page.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { dist, ensureBuilt, tempDir, removeDir, startServer, api } from './helpers.mjs';

const data = tempDir('fh-data-');
process.env.CORONA_DATA_DIR = data;
process.env.HOME = data;
process.env.NEUROCLAW_MANAGED_FILE = path.join(data, 'no-managed.json');
for (const k of ['NEUROCLAW_HARNESS', 'NEUROCLAW_AGENT_TOOLS', 'NEUROCLAW_HARNESS_MAX', 'NEUROCLAW_FULL_TOOLS', 'NEUROCLAW_SANDBOX', 'NEUROCLAW_SELF_LEARN', 'NEUROCLAW_ROUND_REVIEW']) delete process.env[k];
ensureBuilt();
const W = (n) => import(dist(`interface/workbench/${n}.js`));
const { Workbench } = await W('workbench'), { runToolLoop } = await W('tool-loop'), { LiveTurns } = await W('live-turns'), BG = await W('background-agents');
const AE = await W('agent-executor'), CL = await W('code-lookup'), SK = await W('skill-files'), FH = await W('full-harness'), RR = await W('round-review'), LE = await W('learnables'), PN = await W('part-notes'), TUI = await W('tui'), SL = await W('slash');
const OB = await import(dist('plugin_manager/observe.js')), LOOP = await import(dist('plugin_manager/loop.js')), KINDS = await import(dist('plugin_manager/kinds.js')), PW = await import(dist('src/part-watch.js'));
const write = (root, rel, text) => { const f = path.join(root, rel); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, text); return f; };
const call = (name, args = {}) => `<tool_call>${JSON.stringify({ name, arguments: args })}</tool_call>`;
const pause = (ms) => new Promise(r => setTimeout(r, ms));
after(() => removeDir(data));

/** A workbench whose engine is the real tool loop on a scripted model. */
function agent(script, opts = {}) {
  const root = tempDir('fh-proj-'), dd = tempDir('fh-d-'), live = new LiveTurns(), asked = [];
  let wb;
  const model = async (turns, o) => { asked.push(turns.map(t => ({ ...t }))); const s = script[asked.length - 1] ?? 'Done.'; return typeof s === 'function' ? s(turns, o) : s; };
  wb = new Workbench({ root, dataDir: dd, live, approve: opts.approve ?? (async () => true), executor: AE.toolLoopExecutor(async () => 'old engine', { workbench: () => wb, on: () => true, model: () => model }) });
  return { wb, root, dd, live, asked, events: () => live.since(0), done: () => { wb.close(); removeDir(root); removeDir(dd); } };
}

test('every step of a turn is told as it happens, with secrets blanked', async () => {
  const a = agent([call('read_file', { path: 'a.txt' }), 'It says hello.']);
  write(a.root, 'a.txt', 'hello\npassword=hunter2hunter2');
  const r = await a.wb.turn({ prompt: 'what is in a.txt' });
  assert.match(r.text, /It says hello/);
  const e = a.events();
  assert.deepEqual(e.filter(x => x.type !== 'text').map(x => x.type), ['start', 'model', 'tool', 'tool-end', 'model', 'answer', 'end']);
  const end = e.find(x => x.type === 'tool-end');
  assert.equal(end.ok, true); assert.equal(end.tool, 'read_file'); assert.match(end.text, /hello/); assert.doesNotMatch(JSON.stringify(e), /hunter2/);
  assert.ok(e.every(x => x.session === r.session)); assert.equal(a.live.running().length, 0);
  a.done();
});

test('stop ends the turn in the middle of a reply; what comes after is not run', async () => {
  let aborted = false;
  const a = agent([(_t, o) => new Promise((resolve) => { o.signal.addEventListener('abort', () => { aborted = true; setTimeout(() => resolve(call('write_file', { path: 'x.txt', content: 'no' })), 20); }); })]);
  const p = a.wb.turn({ prompt: 'long job' });
  while (!a.live.running().length) await pause(5);
  await pause(20);
  assert.equal(a.live.find().stop(), true);
  const r = await p;
  assert.equal(r.stopped, true); assert.equal(aborted, true); assert.match(r.text, /Stopped/);
  await pause(60);
  assert.equal(existsSync(path.join(a.root, 'x.txt')), false); assert.equal(a.live.find(), null);
  a.done();
});

test('stop also stops a command that is running', async () => {
  const a = agent([call('bash', { command: 'sleep 30; echo late > late.txt' })]);
  const t0 = Date.now(), p = a.wb.turn({ prompt: 'run it' });
  while (!a.events().some(e => e.type === 'tool')) await pause(5);
  await pause(100);
  a.live.find().stop();
  await p;
  assert.ok(Date.now() - t0 < 5000);
  a.done();
});

test('what the person adds while it works is read before the next step, and before an answer is accepted', async () => {
  const a = agent([
    () => { a.live.find().steer('use French'); return call('list_dir', {}); },
    (t) => { assert.match(t.at(-1).content, /added while you work: use French/); a.live.find().steer('and be brief'); return 'Bonjour, a long answer'; },
    (t) => { assert.match(t.at(-1).content, /and be brief/); assert.match(t.at(-2).content, /long answer/); return 'Bonjour.'; },
  ]);
  const r = await a.wb.turn({ prompt: 'say hello' });
  assert.match(r.text, /^Bonjour\.\n/); assert.equal(a.asked.length, 3);
  assert.equal(a.events().filter(e => e.type === 'steer').length, 2);
  a.done();
});

test('with an engine that cannot read it, what is added is refused and not lost quietly', async () => {
  const live = new LiveTurns(), dd = tempDir('fh-n-');
  const wb = new Workbench({ root: dd, dataDir: dd, live, executor: async () => { assert.equal(live.find().steer('also this'), false); return 'ok'; } });
  assert.match((await wb.turn({ prompt: 'x' })).text, /ok/); wb.close(); removeDir(dd);
});

test('background agents: the job goes on, and the answer waits for what they found', async () => {
  const ran = [];
  const ctx = { root: data, todos: [], runTool: async (_r, fn) => ({ ok: true, value: await fn(), notes: [] }), background: new BG.BackgroundAgents(async ([j]) => { await pause(60); ran.push(j.prompt); return [{ agent: j.agent, ok: true, summary: 'the port is 7861', ms: 60 }]; }) };
  const seen = [];
  const script = [call('agent_start', { prompt: 'find the port' }), 'I do not know the port yet.', (t) => { seen.push(t.at(-1).content); return 'The port is 7861.'; }];
  const r = await runToolLoop({ model: async (t) => { const s = script.shift(); return typeof s === 'function' ? s(t) : s; }, system: '', prompt: 'which port', tools: BG.BACKGROUND_TOOLS, ctx, verify: false });
  assert.equal(r.text, 'The port is 7861.'); assert.deepEqual(ran, ['find the port']); assert.match(seen[0], /background agent 1 \(explore\) finished/);
  assert.match(await ctx.background.result(9, 0), /No background agent 9/);
  const many = new BG.BackgroundAgents(() => new Promise(() => {}));
  for (let i = 0; i < BG.MAX_AGENTS; i++) many.start('explore', 'x');
  assert.throws(() => many.start('explore', 'x'), /at most/); many.stopAll(); assert.equal(many.pending(), 0);
});

test('commands that come with it answer without the model; prepared ones choose their agent; a command file of the same name wins', async () => {
  const a = agent(['A plan.', 'Mine.']);
  const help = await a.wb.turn({ prompt: '/help' });
  assert.equal(help.command, 'help'); assert.match(help.text, /\/undo/); assert.equal(help.session, ''); assert.equal(a.asked.length, 0);
  assert.equal((await a.wb.turn({ prompt: '/new' })).fresh, true);
  const plan = await a.wb.turn({ prompt: '/plan add a login' });
  assert.equal(plan.agent, 'plan'); assert.match(a.asked[0][0].content, /plan mode/); assert.equal(a.wb.sessions.get(plan.session).header.title, '/plan add a login');
  const ctx = await a.wb.turn({ prompt: '/context', session: plan.session });
  assert.match(ctx.text, /2 messages/); assert.equal(ctx.session, plan.session);
  write(a.root, '.neuroclaw/commands/help.md', 'Say mine');
  assert.match((await a.wb.turn({ prompt: '/help' })).text, /^Mine/);
  assert.match((await a.wb.turn({ prompt: '/remember the tests need a build first' })).text, /Remembered/); assert.match((await a.wb.turn({ prompt: '/memory' })).text, /need a build/);
  for (const b of SL.BUILTIN_COMMANDS.filter(x => !['init', 'fix', 'harness', 'review', 'models'].includes(x.name))) assert.ok(await b.run(a.wb, { args: '', session: null, agent: 'build', dataDir: a.dd }), b.name);
  a.done();
});

test('/undo puts back what the agent wrote', async () => {
  const a = agent([call('write_file', { path: 'n.txt', content: 'new' }), 'Wrote it.']);
  await a.wb.turn({ prompt: 'write it' });
  assert.equal(readFileSync(path.join(a.root, 'n.txt'), 'utf8'), 'new');
  assert.match((await a.wb.turn({ prompt: '/diff' })).text, /\+ ?new/);
  assert.match((await a.wb.turn({ prompt: '/undo' })).text, /n\.txt/); assert.equal(existsSync(path.join(a.root, 'n.txt')), false);
  a.done();
});

test('after /compact the summary stands for the older messages, and the whole conversation is kept', async () => {
  const a = agent([]);
  const s = a.wb.sessions.create({ cwd: a.root, agent: 'build', title: 't' }).id;
  for (let i = 0; i < 20; i++) a.wb.sessions.append(s, { role: i % 2 ? 'assistant' : 'user', content: `message ${i} ${Array.from({ length: 120 }, (_, n) => `w${i}x${n}`).join(' ')}` });
  assert.match((await a.wb.turn({ prompt: '/compact', session: s })).text, /Shortened/);
  await a.wb.turn({ prompt: 'go on', session: s });
  const text = a.asked[0].map(t => t.content).join('\n');
  assert.ok(/Summary of earlier/.test(text) && /message 19 /.test(text)); assert.ok((text.match(/w\d+x\d+/g) ?? []).length < 120 * 9, 'the older messages are not sent whole any more');
  assert.equal(a.wb.sessions.get(s).messages.length, 23);
  a.done();
});

test('@ puts a file, a folder or an agent in front of the model; nothing outside the project, and rules still hold', async () => {
  const a = agent([]);
  write(a.root, 'src/x.ts', 'export const answer = 42;'); write(a.root, 'secret.txt', 'hush');
  write(a.root, '.neuroclaw/settings.json', JSON.stringify({ permissions: { deny: ['read(secret.txt)'] } }));
  const r = await a.wb.turn({ prompt: 'explain @src/x.ts and @src, with @explore. Not @secret.txt or @../../etc/passwd or me@example.com' });
  const said = a.asked[0].at(-1).content;
  assert.match(said, /answer = 42/); assert.match(said, /Folder src:\nx\.ts/); assert.match(said, /asks for the agent "explore"/);
  assert.doesNotMatch(said, /hush|root:/); assert.match(said, /secret\.txt was not read/);
  assert.doesNotMatch(a.wb.sessions.get(r.session).messages[0].content, /answer = 42/);
  a.done();
});

test('!`command` in a command file runs only what the file says, through the bash rules', async () => {
  const run = [];
  const a = agent([], { approve: async (q) => { run.push(q.target); return !q.target.includes('forbidden'); } });
  write(a.root, '.neuroclaw/commands/c.md', 'Out: !`echo one` and !`echo forbidden` and !`echo $1`\nAsked: $ARGUMENTS');
  await a.wb.turn({ prompt: '/c `rm -rf x` !`echo injected`' });
  const said = a.asked[0].at(-1).content;
  assert.match(said, /Out: one and \(not run: .*\) and \(not run: a command may not contain arguments\)/); assert.match(said, /!`echo injected`/);
  assert.deepEqual(run, ['echo one', 'echo forbidden']);
  a.done();
});

test('skill folders: listed, read by the tool, started with /name, the project winning', async () => {
  const root = tempDir('fh-sk-'), home = tempDir('fh-home-'), dd = tempDir('fh-skd-');
  assert.deepEqual(SK.skillFileTools(() => SK.skillFiles(root, dd, home)), []);
  write(home, '.claude/skills/deploy/SKILL.md', '---\nname: deploy\ndescription: Mine\n---\nHome text');
  write(root, '.neuroclaw/skills/deploy/SKILL.md', '---\nname: deploy\ndescription: Ship it\n---\nRun the ship script.');
  write(root, '.neuroclaw/skills/deploy/ship.sh', 'echo');
  const list = () => SK.skillFiles(root, dd, home);
  assert.equal(list().length, 1); assert.equal(list()[0].source, 'project');
  const [t] = SK.skillFileTools(list);
  assert.match(t.description, /deploy \(Ship it\)/);
  const ctx = { root, todos: [], runTool: async (_r, fn) => ({ ok: true, value: await fn(), notes: [] }) };
  assert.match(await t.run({ name: 'Deploy' }, ctx), /Run the ship script\.[^]*ship\.sh/); assert.match(await t.run({ name: 'nope' }, ctx), /^\[not done\]/);
  const wb = new Workbench({ root, dataDir: dd, executor: async (c) => c.prompt });
  assert.match((await wb.turn({ prompt: '/deploy to staging' })).text, /ship script[^]*The request: to staging/);
  wb.close(); [root, home, dd].forEach(removeDir);
});

test('code lookup: outline, find, references and map', async () => {
  const root = tempDir('fh-code-');
  write(root, 'src/core.ts', '/* function ghost() {} */\nexport class Engine {\n  start(x: number): void {\n    if (x) { go(); }\n  }\n}\nexport const go = async (a: string) => a;\n');
  write(root, 'src/a.ts', "import { Engine } from './core.js';\nnew Engine().start(1);\n"); write(root, 'src/b.ts', "import { Engine, go } from './core.js';\ngo('x');\n"); write(root, 'tool.py', 'class Box:\n    def open(self):\n        pass\n');
  const t = CL.codeTool(), ctx = { root, todos: [], runTool: async (_r, fn) => ({ ok: true, value: await fn(), notes: [] }) };
  const out = await t.run({ action: 'outline', path: 'src/core.ts' }, ctx);
  assert.match(out, /2 class Engine/); assert.match(out, /3 +method start/); assert.match(out, /7 function go/); assert.doesNotMatch(out, /ghost| if/);
  assert.match(await t.run({ action: 'outline', path: 'tool.py' }, ctx), /class Box[^]*function open/);
  assert.match(await t.run({ action: 'find', name: 'Engine' }, ctx), /^src\/core\.ts:2 class/); assert.match(await t.run({ action: 'find', name: 'engin' }, ctx), /these are close/);
  assert.match(await t.run({ action: 'references', name: 'Engine' }, ctx), /^4 places/);
  assert.match((await t.run({ action: 'map' }, ctx)).split('\n')[1], /src\/core\.ts \(used by 2\): Engine, go/);
  const lsp = CL.codeTool(() => ({ lookup: async (m, f, l, c) => ({ places: [{ file: 'src/core.ts', line: 2, column: 14 }], text: `${m} ${f} ${l} ${c}` && '' }) }));
  assert.match(await lsp.run({ action: 'find', name: 'Engine', path: 'src/a.ts', line: 1 }, ctx), /From the language server:\nsrc\/core\.ts:2:14/);
  removeDir(root);
});

test('the one switch: off by default, turns on only what the owner did not set, and takes back only that', () => {
  const dd = tempDir('fh-sw-'), env = { NEUROCLAW_SANDBOX: 'off' };
  assert.equal(FH.applyHarness(env, dd), false); assert.deepEqual(env, { NEUROCLAW_SANDBOX: 'off' });
  assert.equal(FH.setHarness(true, env, dd).on, true);
  assert.equal(env.NEUROCLAW_AGENT_TOOLS, '1'); assert.equal(env.NEUROCLAW_ROUND_REVIEW, 'on'); assert.equal(env.NEUROCLAW_SANDBOX, 'off'); assert.equal(FH.savedHarness(dd), true);
  FH.setHarness(false, env, dd); assert.deepEqual(env, { NEUROCLAW_SANDBOX: 'off' });
  const forced = { NEUROCLAW_HARNESS: 'full' };
  assert.equal(FH.applyHarness(forced, dd), true); assert.equal(FH.setHarness(false, forced, dd).ok, false);
  FH.applyHarness({ ...forced, NEUROCLAW_HARNESS: 'off' }, dd); removeDir(dd);
});

// ── the review after every round ──

/** A review of its own, with learning on and its own store. */
async function reviewing(fn, o = {}) {
  const dd = tempDir('fh-rr-');
  process.env.NEUROCLAW_SELF_LEARN = 'on';
  LE.useLearnableStore(() => new LE.LearnableStore(dd));
  const r = new RR.RoundReview({ dataDir: dd, mine: o.mine ?? (() => true), model: () => o.model ?? null });
  r.start();
  try { await fn(r, dd); } finally { r.stop(); delete process.env.NEUROCLAW_SELF_LEARN; LE.useLearnableStore(() => new LE.LearnableStore()); removeDir(dd); }
}
const fail = (kind, id, detail, more = {}) => OB.reportPart({ kind, id, ok: false, ms: 1, detail, ...more });

test('review: a failing tool gives a lesson at once, on trial by the same bar as everything else, once per failure', () => reviewing(async (r, dd) => {
  const round = (d) => OB.inRound('workbench', 'book it, password=abcdefgh1', async () => { fail('tool', 'rr_book', d); OB.reportPart({ kind: 'step', id: 'chooser', ok: true, ms: 3 }); });
  await round('Wrong arguments for rr_book: date is missing (try 17)'); await r.settled();
  const [one] = r.rounds();
  assert.equal(one.verdict, 'problems'); assert.doesNotMatch(JSON.stringify(one), /abcdefgh1/); assert.equal(one.parts.length, 2);
  assert.deepEqual([one.lessons.length, one.lessons[0].learnable, one.lessons[0].from, one.lessons[0].on], [1, 'harness:note:rr_book', 'model', true]);
  const st = new LE.LearnableStore(dd).read().items['harness:note:rr_book'];
  assert.equal(st.candidate.value, 'Always give the date.'); assert.equal(st.value, '', 'nothing is kept for being new');
  assert.equal(r.issues().filter(i => i.open).length, 0);
  await round('Wrong arguments for rr_book: date is missing (try 99)'); await r.settled();
  assert.equal(r.rounds()[0].lessons.length, 0, 'the same failure is not worded twice');
  const open = r.issues().filter(i => i.open);
  assert.equal(open.length, 1); assert.equal(open[0].rounds, 2);
  // four jobs with the note that work, four without that do not: kept. (The bar in learnables.ts, unchanged.)
  for (let i = 0; i < 8; i++) { const which = i % 2 ? 'value' : 'candidate'; await LE.settle('job', new Map([['harness:note:rr_book', which]]), { steps: [], stoppedBy: 'answer' }, which === 'candidate', null); }
  assert.equal(new LE.LearnableStore(dd).read().items['harness:note:rr_book'].value, 'Always give the date.');
}, { model: async () => 'Note: "Always give the date."' }));

test('review: when the tool says which values it takes, its own words are the lesson, not the model\'s', () => reviewing(async (r) => {
  await OB.inRound('w', 'x', async () => { fail('tool', 'rr_code', '(Call read as rr_code: the text was read as "action".) Wrong arguments for rr_code: "action" must be one of outline, find.'); });
  await r.settled();
  const [l] = r.rounds()[0].lessons;
  assert.equal(l.from, 'error'); assert.match(l.text, /^It has failed with: Wrong arguments[^]*outline, find\./);
}, { model: async () => 'Use the action read.' }));

test('review: no model uses the error itself; held, stopped and other people\'s rounds teach nothing', async () => {
  await reviewing(async (r) => {
    await OB.inRound('w', 'x', async () => { fail('plugin', 'rr-mail', 'no server set'); fail('tool', 'rr_held', '[not done] Needs approval: x', { held: true }); });
    await r.settled();
    assert.deepEqual(r.rounds()[0].lessons.map(l => [l.part, l.from]), [['plugin:rr-mail', 'error']]);
    assert.equal(r.parts().find(p => p.id === 'rr_held').uses, 0);
  });
  await reviewing(async (r) => {
    await OB.inRound('w', 'my private thing', async () => { fail('tool', 'rr_other', 'broke'); }); await r.settled();
    assert.equal(r.rounds()[0].request, ''); assert.equal(r.rounds()[0].lessons.length, 0);
  }, { mine: () => false });
});

test('review: a part of the AI that refuses one call is not broken; the same error in a second round is a problem, counted once on its way up', () => reviewing(async (r) => {
  const stack = 'Error: x\n    at a (/home/u/my-ai/dist/plugin_manager/loop.js:1:1)\n    at b (file:///home/u/my-ai/dist/models%20&&%20skills/core/critic.js:10:3)';
  const err = Object.assign(new Error('cannot read 12'), { stack });
  const round = (e) => assert.rejects(OB.inRound('runner', 'hi', async () => { OB.reportError('core', 'critic', e); OB.reportError('step', 'brain', e); throw e; }));
  await round(err);
  assert.equal(r.issues().filter(i => i.open).length, 0);
  await round(Object.assign(new Error('cannot read 99'), { stack }));
  const open = r.issues().filter(i => i.open);
  assert.equal(open.length, 1, 'one error on its way up is one problem'); assert.equal(open[0].part, 'core:critic'); assert.equal(open[0].rounds, 2);
  assert.equal(open[0].file, 'models && skills/core/critic.ts');
}));

test('review: a broken step opens a problem and closes after it worked five times', () => reviewing(async (r) => {
  await OB.inRound('runner', 'hi', async () => { fail('step', 'recall', 'x is undefined', { stack: 'E\n at f (/a/dist/interface/runner-plugins.js:4:2)' }); });
  const [i] = r.issues();
  assert.equal(i.open, true); assert.equal(i.file, 'interface/runner-plugins.ts'); assert.ok(i.owner); assert.match(r.fixPrompt(i), /runner-plugins\.ts/);
  for (let n = 0; n < RR.CLEAR_AFTER; n++) OB.reportPart({ kind: 'step', id: 'recall', ok: true, ms: 1 });
  assert.equal(r.issues()[0].open, false);
}));

test('review: rounds, parts and problems are kept; nested chains share one round; a real loop step reports itself', async () => {
  await reviewing(async (r, dd) => {
    const hub = new KINDS.PluginHub(), inner = new LOOP.LoopChain(hub, 'inner', []), outer = new LOOP.LoopChain(hub, 'outer', []);
    const step = (chain, id, run) => ({ id, name: id, kind: 'loop', chain, order: 1, description: id, run });
    inner.use(step('inner', 'in.answer', (t) => { t.answer = 'yes'; })); outer.use(step('outer', 'out.ask', async (t) => { t.answer = (await inner.run({})).answer; }));
    assert.equal((await outer.run({ request: 'q' })).answer, 'yes');
    assert.equal(r.rounds().length, 1); assert.deepEqual(r.rounds()[0].parts.map(p => p.part).sort(), ['step:in.answer', 'step:out.ask']);
    r.flush();
    const again = new RR.RoundReview({ dataDir: dd });
    assert.equal(again.rounds()[0].request, 'q'); assert.equal(again.parts().length, 2);
  });
  OB.reportPart({ kind: 'tool', id: 'x', ok: false, ms: 0 }); // nobody listens: nothing happens
});

test('review: a thumbs down marks the round and puts a line of guidance on trial', () => reviewing(async (r, dd) => {
  LE.registerLearnable(LE.guideLearnable([]));
  await OB.inRound('w', 'tell me a joke', async () => { OB.reportPart({ kind: 'tool', id: 'calc', ok: true, ms: 1 }); });
  r.feedback(false); await r.settled();
  assert.equal(r.rounds()[0].verdict, 'bad'); assert.deepEqual(new LE.LearnableStore(dd).read().items['harness:guide'].candidate.value, ['Answer in one line.']);
  LE.unregisterLearnable('harness:guide');
}, { model: async () => 'Answer in one line.' }));

test('a note on a plugin, agent or skill is scored only by jobs that used it', () => {
  const used = new Map([['part:plugin:mail', 'candidate'], ['part:plugin:desk', 'value'], ['part:agent:plan', 'value'], ['harness:guide', 'value']]);
  assert.deepEqual([...PN.scoredBy(used, [{ tool: 'use_plugin', arguments: { plugin: 'Mail' } }], 'build').keys()], ['part:plugin:mail', 'harness:guide']);
});

test('every part of the AI reports its calls while watched, and is itself again afterwards', async () => {
  class Memory { #n = 0; add(x) { this.count(); this.#n += x; return this.#n; } count() { return 1; } async find(q) { if (!q) throw new Error('no question'); return q; } }
  const m = new Memory(), seen = []; PW.partBuilt('rr-memory', [m, {}, null, 'x', []]);
  const off = OB.onPart(r => seen.push(r));
  m.add(1); assert.equal(seen.length, 0);
  PW.watchParts(true);
  assert.equal(m.add(2), 3); assert.equal(await m.find('a'), 'a'); await assert.rejects(m.find(''), /no question/); await pause(1);
  assert.deepEqual(seen.map(r => [r.id, r.ok]), [['rr-memory', true], ['rr-memory', true], ['rr-memory', false]]);
  assert.deepEqual(Object.keys(m), []);
  PW.watchParts(false); off(); assert.deepEqual(Object.getOwnPropertyNames(m), []); assert.equal(m.add(1), 4);
});

test('the terminal: / completes commands, what is typed while it works is added, Esc stops', () => {
  const type = (s, text) => TUI.parseKeys(text).reduce((x, k) => { const r = TUI.reduce(x.state, k); return { state: r.state, effects: [...x.effects, ...r.effects] }; }, { state: s, effects: [] });
  const s = TUI.initialState({ slash: ['undo', 'usage', 'help'] });
  const u = type(s, '/und'); assert.deepEqual(u.state.suggestions, ['/undo']); assert.equal(type(u.state, '\t').state.input, '/undo ');
  assert.deepEqual(type(s, '/undo\r').effects, [{ type: 'send', text: '/undo', attachments: [] }]);
  const b = { ...s, busy: true, doing: 'grep' };
  assert.deepEqual(type(b, 'also docs\r').effects, [{ type: 'steer', text: 'also docs' }]); assert.deepEqual(type(b, '\x1b').effects, [{ type: 'stop' }]);
  assert.match(TUI.stripAnsi(TUI.render(b)), /WORKING.*grep/);
});

test('the server: the page, the commands, the switch, the review and the steps as they happen', async () => {
  const s = await startServer();
  try {
    const page = await fetch(`${s.url}/agent`); assert.equal(page.status, 200); const html = await page.text();
    assert.match(html, /<title>Agent<\/title>/); assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org)/);
    for (const m of html.matchAll(/<script>([^]*?)<\/script>/g)) new Function(m[1]);
    const c = await api(s.url, '/api/workbench/commands'); assert.ok(c.json.commands.some(x => x.name === 'review'));
    assert.equal((await api(s.url, '/api/rounds')).json.on, false);
    assert.equal((await api(s.url, '/api/workbench/harness', { method: 'POST', body: {} })).status, 400);
    const on = await api(s.url, '/api/workbench/harness', { method: 'POST', body: { on: true } }); assert.equal(on.json.on, true); assert.ok(on.json.full.parts.every(p => p.on));
    assert.equal((await api(s.url, '/api/rounds')).json.on, true);
    const ac = new AbortController(), ev = await fetch(`${s.url}/api/workbench/events`, { signal: ac.signal });
    assert.match(ev.headers.get('content-type'), /event-stream/);
    const run = await api(s.url, '/api/workbench/run', { method: 'POST', body: { prompt: 'hello there' } });
    let text = ''; const rd = ev.body.getReader(), dec = new TextDecoder();
    while (!/"type":"end"/.test(text)) { const x = await rd.read(); if (x.done) break; text += dec.decode(x.value); }
    ac.abort();
    assert.match(text, /"type":"start"/); assert.ok(run.json.session);
    await api(s.url, '/api/chat', { method: 'POST', body: { message: 'hello, I like tea' } });
    const r = await api(s.url, '/api/rounds'); assert.ok(r.json.rounds.length >= 1); assert.ok(r.json.totals.known > 150, `known ${r.json.totals.known}`);
    const parts = (await api(s.url, '/api/rounds?parts=1')).json.parts; assert.ok(parts.some(p => p.kind === 'core' && p.uses > 0), 'the AI\'s own parts are heard'); assert.ok(parts.some(p => p.uses === 0));
    assert.equal((await api(s.url, '/api/workbench/stop', { method: 'POST', body: { turn: 'gone' } })).status, 409);
    assert.equal((await api(s.url, '/api/workbench/harness', { method: 'POST', body: { on: false } })).json.on, false);
    assert.equal((await api(s.url, '/api/rounds')).json.on, false);
  } finally { await s.stop(); }
});
