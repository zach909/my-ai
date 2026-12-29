/**
 * Tools for everything a person can do (interface/workbench/user-tools.ts), against the real server and its real routes.
 */
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { ROOT, dist, ensureBuilt, removeDir, tempDir } from './helpers.mjs';

const data = tempDir('user-tools-');
process.env.CORONA_DATA_DIR = data;
process.env.NEUROCLAW_ATLAS_HOME = path.join(data, 'atlas');
process.env.NEUROCLAW_SETTINGS_FILE = path.join(data, 'settings.json');
process.env.NEUROCLAW_OPEN_MODEL = 'off';
process.env.NEUROCLAW_AUTO_UPDATE = '0';
delete process.env.NEUROCLAW_USER_TOOLS;
ensureBuilt();
const { USER_ACTIONS, whoUses, routeCovers } = await import(dist('interface/workbench/user-actions.js'));
const U = await import(dist('interface/workbench/user-tools.js'));
const { PermissionEngine, BUILTIN_RULES } = await import(dist('interface/workbench/permissions.js'));
const { runAs, ANONYMOUS } = await import(dist('models && skills/core/user-context.js'));
const { startWeb } = await import(dist('interface/main.js'));

let server;
before(async () => { process.chdir(data); server = await startWeb(0, { listen: false }); });
after(async () => { await server?.stop(); process.chdir(ROOT); removeDir(data); setTimeout(() => process.exit(), 500).unref(); });

/** The tools with the built-in rules; `yes` answers what asks. */
function rig({ mode = 'on', yes = true, door, ...opts } = {}) {
  const engine = new PermissionEngine([{ name: 'builtin', config: BUILTIN_RULES }], { root: data });
  const asked = [];
  const ctx = {
    root: data, todos: [],
    async runTool(req, fn) {
      const v = engine.evaluate(req);
      if (v.decision === 'ask') { asked.push(req.target); if (!yes) return { ok: false, error: 'Needs approval', notes: [], verdict: v }; }
      try { return { ok: true, value: await fn(), notes: [], verdict: v }; } catch (e) { return { ok: false, error: e.message, notes: [], verdict: v }; }
    },
  };
  const tools = U.userTools({ mode, ...(door ? { door } : {}), ...opts });
  const run = (name, args) => tools.find(t => t.name === name).run(args, ctx);
  return { asked, tools, find: (search) => run('app_actions', { search }), act: (action, args) => run('app_do', { action, args }) };
}

test('every /api route of the server is the AI\'s, another tool\'s, or the person\'s with a reason', () => {
  const dir = path.join(ROOT, 'interface');
  const files = [
    ...readdirSync(path.join(dir, 'route-plugins')).map(f => path.join(dir, 'route-plugins', f)),
    ...readdirSync(dir).filter(f => /-routes\.ts$/.test(f)).map(f => path.join(dir, f)),
    path.join(dir, 'platform', 'routes.ts'), path.join(dir, 'workbench', 'routes.ts'), path.join(dir, 'server-plugins.ts'),
  ];
  const found = new Set();
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/['"`](\/api\/[A-Za-z0-9/_-]*[A-Za-z0-9_-])['"`]/g)) found.add(m[1]);
    // A route written as a pattern: ids become x1, and each word of a choice (run|delete) is a route of its own.
    for (const m of src.matchAll(/\/\^(\\\/api\\\/.+?)\$\/\.(?:exec|test)/g)) {
      let forms = [m[1].replaceAll('\\/', '/').replace(/\(?(\?:)?(\[[^\]]+\])+[+*]?(\{[\d,]+\})?\)?/g, 'x1').replace(/\(\?:[^()]*(\([^()]*\))?[^()]*\)\?/g, '')];
      for (let choice; (choice = /\(([a-z|-]+)\)/.exec(forms[0]));) forms = forms.flatMap(x => choice[1].split('|').map(w => x.replace(choice[0], w)));
      for (const x of forms) if (/^\/api\/[A-Za-z0-9/_-]+$/.test(x)) found.add(x);
    }
    for (const m of src.matchAll(/(?:GET|POST|PUT|PATCH|DELETE)\s+(\/api\/[A-Za-z0-9/:_-]*[A-Za-z0-9_-])/g)) found.add(m[1].replace(/:[A-Za-z]+/g, 'x1'));
  }
  assert.ok(found.size > 200, `only ${found.size} routes read`);
  // A few are written as the start of a longer route.
  const lost = [...found].filter(p => !whoUses(p) && !whoUses(`${p}/x`) && !whoUses(`${p}/claim`)).sort();
  assert.deepEqual(lost, [], 'put these in interface/workbench/user-actions.ts');
});

test('every action leads to a route that is really there', async () => {
  const routes = (await server.routeHost()).routes();
  const ids = new Set();
  for (const a of USER_ACTIONS) {
    assert.ok(!ids.has(a.id), `${a.id} is there twice`); ids.add(a.id);
    const p = a.path.replace(/:[A-Za-z]+\*?/g, 'net1');
    assert.ok(routes.some(({ route }) => route.match(p, a.method)), `${a.id}: nothing answers ${a.method} ${p}`);
    assert.equal(a.changes, a.method !== 'GET', `${a.id}: a GET looks, anything else changes`);
    for (const m of a.path.matchAll(/:([A-Za-z]+)/g)) assert.ok(a.args.some(x => x.name === m[1] && x.required), `${a.id}: ${m[1]} is not asked for`);
  }
});

test('what only looks works, without asking', { timeout: 240_000 }, async () => {
  const r = rig();
  // These ask the internet or start Python; they are not run here.
  const skip = new Set(['app.updates', 'store.browse', 'reality.look', 'reality.places']);
  for (const a of USER_ACTIONS.filter(x => !x.changes && !x.args.some(y => y.required) && !skip.has(x.id))) {
    const out = await r.act(a.id);
    assert.ok(!out.startsWith('[not done]'), `${a.id}: ${out.slice(0, 200)}`);
  }
  assert.deepEqual(r.asked, []);
});

test('a note, a goal, a project, a schedule, a workspace and a chat: done for real, each change asked', async () => {
  const r = rig();
  assert.match(await r.act('notes.write', { path: 'garden/tomatoes', content: 'Plant in March.' }), /^Done/);
  assert.match(await r.act('notes.read', { path: 'garden/tomatoes' }), /Plant in March/);
  assert.match(await r.act('profile.add-goal', { text: 'Grow tomatoes' }), /^Done/);
  const goal = JSON.parse(await r.act('profile.see')).goals.find(g => g.text === 'Grow tomatoes');
  assert.match(await r.act('profile.edit-goal', { id: goal.id, done: 'true' }), /"done":true/);
  assert.match(await r.act('projects.create', { title: 'Greenhouse', pot: '0' }), /^Done|points|pot/i);
  assert.match(await r.act('schedules.create', { when: 'every day at 9:00', action: 'say good morning' }), /^Done/);
  assert.match(await r.act('schedules.list'), /good morning/);
  assert.match(await r.act('workspaces.create', { name: 'Garden' }), /^Done/);
  await server.callRoute('PUT', '/api/chats/chat-a', { messages: [{ role: 'user', content: 'about tomatoes' }] });
  assert.match(await r.act('chats.rename', { id: 'chat-a', name: 'Tomatoes' }), /^Done/);
  assert.match(await r.act('chats.list'), /Tomatoes/);
  assert.ok(r.asked.includes('chats.rename id=chat-a, name=Tomatoes'), 'the approval says what it is for');
  assert.ok(!r.asked.some(x => /\.(list|read|see)/.test(x)));
});

test('settings: the right shape, and not the updates, the terminal or the plugins', async () => {
  const r = rig();
  assert.match(await r.act('settings.change', { setting: 'appearance.ambient', value: 'false' }), /"ambient":false/);
  assert.match(await r.act('settings.change', { setting: 'updates.manifestUrl', value: 'https://example.com/x' }), /Only the person/);
  for (const setting of ['terminal.on', 'plugins.apps']) assert.match(await r.act('settings.change', { setting, value: 'true' }), /Only the person/);
});

test('a no changes nothing, and looking mode has no changes at all', async () => {
  const no = rig({ yes: false });
  assert.match(await no.act('notes.write', { path: 'secret', content: 'x' }), /^\[not done\]/);
  assert.match(await no.act('notes.list'), /^(?![\s\S]*secret)/);
  const looking = rig({ mode: 'look' });
  assert.match(await looking.act('notes.write', { path: 'secret', content: 'x' }), /switched off/);
  assert.ok(!/\[asks the person\]/.test(await looking.find('chats')));
  assert.deepEqual(rig({ mode: 'off' }).tools, []);
  assert.equal(U.userToolsMode({}), 'look');
  assert.equal(U.userToolsMode({ NEUROCLAW_USER_TOOLS: 'on' }), 'on');
});

test('a hidden chat stays hidden', async () => {
  const r = rig();
  await server.callRoute('PUT', '/api/chats/chat-h', { messages: [{ role: 'user', content: 'a surprise party' }] });
  assert.match(await r.act('chats.hide', { id: 'chat-h' }), /^Done/);
  assert.doesNotMatch(await r.act('chats.list'), /surprise/);
  assert.match(await r.act('chats.read', { id: 'chat-h' }), /hidden/);
  assert.doesNotMatch(await r.act('chats.search', { q: 'a surprise party' }), /surprise/);
});

test('no way to the person\'s own controls', async () => {
  for (const p of ['/api/safety/approvals/x/approve', '/api/safety/complete-access', '/api/autonomy', '/api/access/switch', '/api/plugin-host', '/api/passwords', '/api/auth/password', '/api/accounts/users', '/api/memory/all', '/api/updates/apply', '/api/agent/sandbox', '/api/linux-privilege-broker', '/api/workbench/sessions/x/share']) {
    assert.equal(whoUses(p)?.by, 'person', p);
    if (p !== '/api/memory/all') assert.ok(!USER_ACTIONS.some(a => routeCovers(a.path, p)), p);
  }
  const reached = [];
  const r = rig({ door: async (m, t, b) => { reached.push([m, t, b]); return { status: 200, text: '{}' }; } });
  for (const id of ['..', '.', '']) assert.match(await r.act('chats.pin', { id }), /^\[not done\]/);
  assert.match(await r.act('wiki.read', { page: '../../safety' }), /^\[not done\]/);
  assert.match(await r.act('memory.forget', { id: 'all' }), /Only the person/);
  assert.match(await r.act('chats.pin', { id: 'x', action: 'delete' }), /does not take action/);
  assert.match(await r.act('/api/safety/tools'), /Only the person/);
  assert.deepEqual(reached, []);
  await r.act('chats.pin', { id: '../safety/tools?x=1#' });
  assert.deepEqual(reached[0], ['POST', '/api/chats/..%2Fsafety%2Ftools%3Fx%3D1%23', { action: 'pin' }]);
  for (const a of USER_ACTIONS) assert.ok(!['on', 'approve'].includes(a.fixed?.action), `${a.id} would be the AI saying yes to itself`);
});

test('it is the person it answers, and no more', async () => {
  assert.equal((await runAs(ANONYMOUS, () => server.callRoute('GET', '/api/chats'))).status, 401);
  const sam = { kind: 'user', id: 'sam', name: 'Sam', role: 'user' };
  assert.equal((await runAs(sam, () => server.callRoute('GET', '/api/memory'))).status, 403);
  assert.equal((await runAs(sam, () => server.callRoute('GET', '/api/commons/projects'))).status, 200);
});

test('a slow action is started and left to finish', async () => {
  let end;
  const r = rig({ slowWaitMs: 20, door: () => new Promise((resolve) => { end = () => resolve({ status: 200, text: '{}' }); }) });
  assert.match(await r.act('learn-task.start', { task: 'bake bread' }), /not finished yet/);
  end();
});

test('the agent is offered both tools, and a read-only agent cannot change anything', async () => {
  const { toolsFor } = await import(dist('interface/workbench/agent-executor.js'));
  const { BUILTIN_AGENTS } = await import(dist('interface/workbench/agents.js'));
  const names = async (agent) => (await toolsFor(BUILTIN_AGENTS.find(a => a.name === agent), null, null)).map(t => t.name);
  process.env.NEUROCLAW_USER_TOOLS = 'on';
  try {
    assert.deepEqual((await names('build')).filter(n => n.startsWith('app_')), ['app_actions', 'app_do']);
    assert.ok(!(await names('explore')).includes('app_do'));
  } finally { delete process.env.NEUROCLAW_USER_TOOLS; }
});

test('finding: by area, by words, and a near miss', async () => {
  const r = rig();
  assert.match(await r.find('chats'), /chats\.rename \(id: .*name: the new name\)/);
  assert.match((await r.find('rename a chat')).split('\n')[0], /^chats\.rename/);
  assert.match(await r.act('chat.rename', {}), /Did you mean:\nchats\.rename/);
  assert.match(await r.act('chats.rename', { id: 'x' }), /name is missing/);
});
