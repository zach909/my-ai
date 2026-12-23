/**
 * Everything is a plugin (AGENTS.md): the check passes on the repository and catches each way to break the rule; every
 * address belongs to one route plugin; start-up jobs run before the first request and a critical one stops the start; a
 * part of the AI can be replaced, added and turned off; terminal commands and start modes are in their lists.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { ROOT, api, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';
import { checkFiles, checkPlugins, checkWiring } from '../../scripts/check-plugins.mjs';

const data = tempDir('every-plugin-');
process.env.CORONA_DATA_DIR = data;
ensureBuilt();
const { PluginHost } = await import(dist('plugin_manager/host.js'));
const { routePlugins } = await import(dist('interface/route-plugins/index.js'));
const parts = await import(dist('src/system-parts.js'));
const { cliCommands } = await import(dist('interface/cli.js'));
const servers = [];
after(async () => { for (const s of servers) await s.stop(); removeDir(data); });

test('every file of the repository is in exactly one plugin and nothing is built in', async () => {
  const r = await checkPlugins(ROOT);
  assert.deepEqual(r.problems, []);
  assert.ok(r.files > 1500 && r.plugins > 50);
});

test('the check catches a file with no plugin, one with two, a whole folder claimed, and a missing file', () => {
  const cat = [{ id: 'a', what: 'A', files: ['src/a.ts', 'docs/*'] }, { id: 'b', what: 'B', files: ['src/b.ts'] }];
  const files = ['src/a.ts', 'src/b.ts', 'docs/x.md'];
  assert.deepEqual(checkFiles(files, cat), []);
  assert.match(checkFiles([...files, 'src/new.ts'], cat).join(), /src\/new\.ts belongs to no plugin/);
  assert.match(checkFiles(files, [...cat, { id: 'c', what: 'C', files: ['docs/x.md'] }]).join(), /belongs to 2 plugins: a, c/);
  assert.match(checkFiles(files, [{ id: 'all', what: 'x', files: ['src/*', 'docs/*'] }]).join(), /claims all of src/);
  assert.match(checkFiles(files.slice(1), cat).join(), /src\/a\.ts, which does not exist/);
});

test('the check catches an address in the web server, a route plugin outside the index, and a part made in the constructor', () => {
  const real = (f) => readFileSync(path.join(ROOT, f), 'utf8');
  const routes = readdirSync(path.join(ROOT, 'interface/route-plugins'));
  const wired = (over, extra = []) => checkWiring((f) => (over[f] ?? real)(f), [...routes, ...extra]).join();
  assert.equal(wired({}), '');
  assert.match(wired({ 'interface/web-server.ts': (f) => `${real(f)}\nif (pathname === '/api/new') return;` }), /handles '\/api\/new' itself/);
  assert.match(wired({ 'interface/route-plugins/loose.ts': () => '' }, ['loose.ts']), /loose\.ts is not in index\.ts/);
  assert.match(wired({ 'src/index.ts': (f) => real(f).replace('    // Every part of the AI is a plugin', '    this.extra = new Thing();\n$&') }), /makes a part itself/);
});

test('each address belongs to one route plugin, whatever the order', () => {
  const ids = routePlugins.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  const specific = routePlugins.filter((p) => p.order < 1000);
  const paths = new Set();
  for (const f of readdirSync(path.join(ROOT, 'interface/route-plugins'))) for (const m of readFileSync(path.join(ROOT, 'interface/route-plugins', f), 'utf8').matchAll(/'(\/[a-zA-Z0-9_/-]{2,60})'/g)) paths.add(m[1]);
  assert.ok(paths.size > 150, `${paths.size} paths`);
  for (const p of paths) for (const method of ['GET', 'POST']) {
    const takers = specific.filter((x) => x.routes.some((r) => !r.passes && r.match(p, method))).map((x) => x.id);
    assert.ok(takers.length <= 1, `${method} ${p}: ${takers.join(', ')}`);
  }
});

test('start-up jobs start before the rest; a critical one that fails stops the start and cannot be turned off', async () => {
  const log = [];
  const p = (id, order, more = {}) => ({ id, description: id, order, routes: [], start: () => { log.push(id); }, stop: () => { log.push(`-${id}`); }, ...more });
  const host = new PluginHost({ load: () => ({}), save: () => {} }, () => {});
  for (const x of [p('route', 1), p('job', 9, { phase: 'boot', critical: true })]) host.register(x);
  await host.startAll('boot');
  assert.deepEqual(log, ['job']);
  await host.startAll('request');
  assert.deepEqual(log, ['job', 'route']);
  assert.equal((await host.disable('job', 'owner')).ok, false);
  const bad = new PluginHost({ load: () => ({}), save: () => {} }, () => {});
  const boom = new Error('port taken');
  bad.register(p('job', 1, { phase: 'boot', critical: true, start: () => { throw boom; } }));
  await assert.rejects(bad.startAll('boot'), (e) => e === boom);
  const soft = new PluginHost({ load: () => ({}), save: () => {} }, () => {});
  soft.register(p('job', 1, { phase: 'boot', start: () => { throw boom; } }));
  await soft.startAll('boot');
  assert.equal(soft.status()[0].state, 'failed');
});

test('a part of the AI can be replaced, added and turned off; a required one stays', () => {
  const build = parts.systemParts('build', '');
  assert.ok(build.length > 40);
  assert.deepEqual(build.map((p) => p.order), build.map((p) => p.order).sort((a, b) => a - b));
  const off = build.find((p) => !p.required), needed = build.find((p) => p.required);
  const left = parts.systemParts('build', `${off.id}, ${needed.id}`).map((p) => p.id);
  assert.ok(!left.includes(off.id) && left.includes(needed.id));
  const undo = [parts.replaceSystemPart({ ...off, name: 'mine' }), parts.replaceSystemPart({ id: 'test.extra', name: 'extra', kind: 'core', order: 15, description: 'x', build() {} })];
  const now = parts.systemParts('build', '');
  assert.equal(now.find((p) => p.id === off.id).name, 'mine');
  assert.equal(now[1].id, 'test.extra', 'it runs where its order says');
  for (const u of undo) u();
  assert.deepEqual(parts.systemParts('build', '').map((p) => p.name), build.map((p) => p.name));
});

test('terminal commands are plugins with their own ids', () => {
  assert.equal(new Set(cliCommands.map((c) => c.id)).size, cliCommands.length);
  assert.ok(cliCommands.find((c) => c.takes('status', 'status')).id === 'cli.status');
});

test('the server lists everything: its plugins, the parts of the AI, the commands and the catalogue', async () => {
  const srv = await startServer(); servers.push(srv);
  const r = await api(srv.url, '/api/plugin-host');
  assert.equal(r.status, 200);
  assert.equal(r.json.parts.length, parts.BUILD_PARTS.length + parts.START_PARTS.length);
  assert.ok(r.json.parts.every((p) => p.enabled && p.description));
  assert.equal(r.json.commands.length, cliCommands.length);
  assert.ok(r.json.catalogue.find((p) => p.id === 'ai-made-plugins').off);
});
