/**
 * The plugins the AI makes and installs itself (self-learn.ts, app-plugins.ts), one of each kind, without a real model:
 * made from code and test cases, then used where they plug in. A bad one is refused or skipped and never takes the app
 * down, a page is served where it cannot reach the app, tools a plugin asks for go through the normal tool, and
 * NEUROCLAW_AI_PLUGINS=0 turns all of it off.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { api, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

const data = tempDir('ai-plugins-');
process.env.CORONA_DATA_DIR = data;
ensureBuilt();
const S = await import(dist('interface/workbench/sandbox.js'));
const L = await import(dist('interface/workbench/self-learn.js'));
const A = await import(dist('interface/workbench/app-plugins.js'));
const X = await import(dist('interface/workbench/agent-executor.js'));
const { routePlugins } = await import(dist('interface/route-plugins/index.js'));

const skip = S.isolated(S.sandboxLevel()) ? false : 'no sandbox here';
let n = 0;
const store = () => { const d = path.join(data, `s${++n}`); mkdirSync(d, { recursive: true }); return new L.LearnedStore(d); };
const servers = [];
after(async () => { for (const s of servers) await s.stop(); removeDir(data); });

const make = async (st, spec) => { const r = await L.makePlugin({ description: 'A plugin for the test', ...spec }, { store: st }); assert.equal(r.ok, true, r.reason); return r.plugin; };
const shout = { name: 'shout', kind: 'after', when: ['loud'], code: 'export default ({ answer }) => answer.toUpperCase()', tests: [{ input: { answer: 'a' }, expect: 'A' }, { input: { answer: 'b c' }, expect: 'B C' }] };
const dice = { name: 'dice', kind: 'step', when: ['dice'], code: 'export default ({ message }) => message.includes("why") ? null : "It is a six-sided cube."', tests: [{ input: { message: 'dice' }, contains: 'cube' }, { input: { message: 'why dice' }, expect: null }] };

test('a kind needs what it is called by, and an unknown kind is refused', async () => {
  const st = store();
  const base = { name: 'x_one', description: 'A plugin for the test', code: 'export default () => 1', tests: [{ input: 1, expect: 1 }, { input: 2, expect: 1 }] };
  assert.match((await L.makePlugin({ ...base, kind: 'root' }, { store: st })).reason, /kind: one of/);
  assert.equal((await L.makePlugin({ ...base, kind: 'step' }, { store: st })).ok, false, 'a step says which messages it is for');
  for (const every of [undefined, 0, -5, 99999, 'soon']) assert.match((await L.makePlugin({ ...base, kind: 'timer', every }, { store: st })).reason, /every/);
  assert.deepEqual(st.read().plugins, {});
});

test('a step answers the messages it is for and passes on the others', { skip }, async () => {
  const st = store();
  await make(st, dice);
  assert.equal(await A.answerWithAppPlugin('tell me about dice', st), 'It is a six-sided cube.');
  assert.equal(await A.answerWithAppPlugin('why dice', st), null, 'null passes');
  assert.equal(await A.answerWithAppPlugin('tell me about cats', st), null);
});

test('an edit changes only the replies it is for; one that fails or answers nonsense is skipped and counted', { skip }, async () => {
  const st = store();
  await make(st, shout);
  assert.equal(await A.editWithAppPlugins('be loud', 'hello', st), 'HELLO');
  assert.equal(await A.editWithAppPlugins('be quiet', 'hello', st), 'hello');
  await make(st, { name: 'broken', kind: 'after', when: ['loud'], code: 'export default ({ answer }) => answer === "ok" || answer === "OK" ? "ok" : answer.length > 3 ? { no: 1 } : missing()', tests: [{ input: { answer: 'ok' }, expect: 'ok' }, { input: { answer: 'OK' }, expect: 'ok' }] });
  assert.equal(await A.editWithAppPlugins('be loud', 'hello', st), 'HELLO', 'the other edit still applies');
  assert.equal(await A.editWithAppPlugins('be loud', 'hi', st), 'HI');
  assert.equal(st.read().plugins.broken.failures.length, 2);
  for (let i = 0; i < 10; i++) await A.editWithAppPlugins('be loud', `hello ${i}`, st);
  assert.equal(st.read().plugins.broken.status, 'off', 'a bad trial switches it off');
  assert.notEqual(st.read().plugins.shout.status, 'off');
});

test('a page and an address answer, and what is missing is 404', { skip }, async () => {
  const st = store();
  await make(st, { name: 'hello', kind: 'page', code: 'export default ({ query }) => `<h1>Hello ${String(query.who ?? "you").replace(/[<&]/g, "")}</h1>`', tests: [{ input: { query: {} }, contains: 'Hello you' }, { input: { query: { who: 'Zed' } }, contains: 'Zed' }] });
  await make(st, { name: 'add', kind: 'api', code: 'export default ({ body }) => ({ sum: body.a + body.b })', tests: [{ input: { body: { a: 1, b: 2 } }, expect: { sum: 3 } }, { input: { body: { a: 0, b: 0 } }, expect: { sum: 0 } }] });
  const page = await A.serveAppPlugin('page', 'hello', { method: 'GET', path: '/x/hello', query: { who: 'Ann' } }, st);
  assert.deepEqual([page.status, page.body], [200, '<h1>Hello Ann</h1>']);
  assert.deepEqual(JSON.parse((await A.serveAppPlugin('api', 'add', { method: 'POST', path: '/api/x/add', query: {}, body: { a: 4, b: 5 } }, st)).body), { sum: 9 });
  assert.equal((await A.serveAppPlugin('api', 'add', { method: 'GET', path: '/api/x/add', query: {} }, st)).status, 502, 'a plugin that throws is an error, not a crash');
  assert.equal((await A.serveAppPlugin('page', 'add', { method: 'GET', path: '/x/add', query: {} }, st)).status, 404, 'an address is not a page');
  assert.equal((await A.serveAppPlugin('page', 'constructor', { method: 'GET', path: '/x/constructor', query: {} }, st)).status, 404);
});

test('a timer runs when its time has come and only speaks when it has something to say', { skip }, async () => {
  const st = store();
  await make(st, { name: 'tick_one', kind: 'timer', every: 10, code: 'export default ({ now }) => now.includes("T00:1") ? "Ten past" : null', tests: [{ input: { now: '2026-01-01T00:10:00Z' }, expect: 'Ten past' }, { input: { now: '2026-01-01T05:00:00Z' }, expect: null }] });
  const said = [];
  const at = (m) => A.tickAppTimers((t, b) => said.push(b), Date.parse('2026-01-01T00:00:00Z') + m * 60_000, st);
  assert.equal(await at(0), 0, 'first seen');
  assert.equal(await at(5), 0, 'not yet');
  assert.equal(await at(10), 1);
  assert.deepEqual(said, ['Ten past']);
  assert.equal(await at(20), 1);
  assert.deepEqual(said, ['Ten past'], 'null says nothing');
});

test('a tool plugin can have other tools run for it, and only tools that exist', { skip }, async () => {
  const st = store();
  await make(st, {
    name: 'count_lines', code: 'export default (i) => !i || !i.results ? { use: [{ tool: "read", args: { path: i } }, { tool: "nope", args: {} }] } : { lines: i.results[0].split("\\n").length, other: i.results[1] }',
    tests: [{ input: { input: 'a', results: ['x\ny', 'no'] }, expect: { lines: 2, other: 'no' } }, { input: { input: 'a', results: ['x', 'no'] }, expect: { lines: 1, other: 'no' } }],
  });
  const calls = [];
  const others = () => [{ name: 'read', description: '', parameters: {}, permission: 'read', run: async (args, ctx) => { calls.push([args, ctx.agent]); return 'one\ntwo\nthree'; } }];
  const tool = L.pluginTools(st, others).find((t) => t.name === 'plugin_count_lines');
  const out = await tool.run({ input: '"notes.txt"' }, { agent: 'main' });
  assert.deepEqual(calls, [[{ path: 'notes.txt' }, 'main']], 'the tool ran with the caller\'s own context, so its permission applies');
  assert.match(out, /"lines": ?3/);
  assert.match(out, /no tool called nope/);
  // One that never stops asking is stopped.
  await make(st, { name: 'forever', code: 'export default (i) => i === 1 ? 1 : i === 2 ? 2 : { use: [{ tool: "read", args: {} }] }', tests: [{ input: 1, expect: 1 }, { input: 2, expect: 2 }] });
  assert.match(await L.pluginTools(st, others).find((t) => t.name === 'plugin_forever').run({ input: '3' }, { agent: 'main' }), /more than \d+ times/);
});

test('the AI has the tools to make plugins without the rest of self-learning; NEUROCLAW_AI_PLUGINS=0 takes them away', { skip }, async () => {
  const st = store();
  await make(st, dice);
  assert.equal(L.selfLearnOn({}), false);
  assert.equal(L.aiPluginsOn({}), true);
  const names = async () => (await X.toolsFor({ name: 'main' }, null)).map((t) => t.name);
  assert.ok((await names()).includes('make_plugin'));
  assert.ok((await names()).includes('switch_plugin'));
  assert.ok(!(await names()).includes('make_prompt_skill'), 'the rest of self-learning keeps its own switch');
  process.env.NEUROCLAW_AI_PLUGINS = '0';
  try {
    assert.ok(!(await names()).includes('make_plugin'));
    assert.equal(await A.answerWithAppPlugin('dice', st), null);
  } finally { delete process.env.NEUROCLAW_AI_PLUGINS; }
});

test('on the real server: installed with no restart, shown, served with no way into the app, switched off and removed', { skip }, async () => {
  const srv = await startServer(); servers.push(srv);
  const post = (body) => api(srv.url, '/api/self-learn', { method: 'POST', body });
  assert.equal((await api(srv.url, '/x/card')).status, 404);
  const made = await post({ action: 'make', kind: 'page', name: 'card', description: 'Shows a small card', code: 'export default () => "<p>card</p><script>1</script>"', tests: [{ input: {}, contains: 'card' }, { input: { query: {} }, contains: '<p>' }] });
  assert.equal(made.status, 200, made.text);
  assert.match(made.json.made, /\/x\/card/);
  const page = await fetch(`${srv.url}/x/card`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<p>card<\/p>/);
  const csp = page.headers.get('content-security-policy');
  assert.match(csp, /^sandbox allow-scripts;/);
  assert.doesNotMatch(csp, /allow-same-origin|connect-src/);
  assert.match(csp, /default-src 'none'/);
  const bad = await post({ action: 'make', kind: 'api', name: 'nope', description: 'Does not work at all', code: 'export default () => 1', tests: [{ input: 1, expect: 2 }, { input: 2, expect: 2 }] });
  assert.equal(bad.status, 400);
  assert.equal((await api(srv.url, '/api/x/nope')).status, 404, 'a plugin whose cases fail is not installed');
  assert.equal((await api(srv.url, '/api/self-learn')).json.plugins.find((p) => p.name === 'card').kind, 'page');
  assert.equal((await post({ action: 'off', kind: 'plugin', name: 'card' })).status, 200);
  assert.equal((await api(srv.url, '/x/card')).status, 404);
  assert.equal((await post({ action: 'remove', kind: 'plugin', name: 'card' })).status, 200);
  assert.ok(!routePlugins.some((p) => p.routes.some((r) => r.isPublic?.('/x/card', 'GET'))), 'behind the password like every other page');
});
