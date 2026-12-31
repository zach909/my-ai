/**
 * The private library (models && skills/core/private-library.ts, interface/private-library-routes.ts).
 *
 * Runs the real server in a real clone with a real remote, because the promise is about what leaves the
 * machine: nothing kept or used privately may reach the repository or the remote, and publishing must.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { api, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

ensureBuilt();
const LIB = '/api/private-library';
const SECRET = 'nobody-else-may-read-this-7f3a';
const top = tempDir('nc-private-');
const clone = path.join(top, 'clone');
const bare = path.join(top, 'remote.git');
const dataDir = path.join(top, 'data');
let server;

const git = (cwd, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
/** Every path on every branch of the remote. */
const remoteFiles = () => git(bare, 'for-each-ref', '--format=%(refname)').split('\n').filter(Boolean)
  .flatMap((ref) => git(bare, 'ls-tree', '-r', '--name-only', ref).split('\n').filter(Boolean));
const remoteShow = (file) => git(bare, 'show', `store:${file}`);
const get = (p) => api(server.url, p);
const post = (p, body = {}) => api(server.url, p, { method: 'POST', body });
const keep = async (item) => { const r = await post(LIB, { create: true, ...item }); assert.equal(r.status, 201, r.text); return r.json; };

before(async () => {
  mkdirSync(clone);
  git(top, 'init', '-q', '--bare', bare);
  git(clone, 'init', '-q', '-b', 'main');
  // The repository's own ignore rules, since they decide what a commit there could pick up.
  writeFileSync(path.join(clone, '.gitignore'), readFileSync(new URL('../../.gitignore', import.meta.url)));
  writeFileSync(path.join(clone, 'target.txt'), 'original\n');
  git(clone, 'add', '.');
  git(clone, 'commit', '-qm', 'first');
  git(clone, 'remote', 'add', 'origin', bare);
  git(clone, 'push', '-q', 'origin', 'main');
  server = await startServer({
    cwd: clone, dataDir,
    env: { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com', NEUROCLAW_OPEN_MODEL: 'off', NEUROCLAW_STORE_NO_SYNC: '', NODE_TEST_CONTEXT: '', NEUROCLAW_WAKE_HOOKS: '1', NEUROCLAW_MAP_PROMPTS: '0', NEUROCLAW_TRAY: '0' },
  });
});
after(async () => { await server?.stop(); removeDir(top); });

const skill = { name: 'my-habit', category: 'cognitive', strategy: 'decompose', title: 'My habit', description: SECRET, author: 'me', when: ['habit'], priority: 50 };
const ITEMS = [
  ...['net-skills', 'plugins', 'apps', 'binaries', 'source', 'files'].map((kind) => ({ kind, name: `p-${kind}`, title: kind, files: [{ filename: 'a.txt', content: SECRET }] })),
  { kind: 'mods', name: 'p-mod', title: 'mod', files: [{ filename: 'target.txt', content: `${SECRET}\n` }] },
  { kind: 'automations', name: 'p-auto', files: [{ filename: 'automation.ts', content: `// ${SECRET}\nexport const when = { kind: 'startup' };\nexport default async () => {};\n` }] },
  { kind: 'prompting', name: 'my-habit', files: [{ filename: 'skill.json', content: JSON.stringify(skill) }] },
  { kind: 'wiki', name: 'notes/deep-page', title: 'Deep page', files: [{ filename: 'page.md', content: SECRET }] },
  { kind: 'packages', name: 'p-pack', files: [{ filename: 'plugin/main.ts', content: SECRET }, { filename: 'extra-files/readme.md', content: SECRET }] },
];

test('every kind can be kept, and used, without anything reaching the repository or the remote', async () => {
  const kinds = (await get(LIB)).json.kinds;
  assert.deepEqual([...kinds].sort(), ITEMS.map((i) => i.kind).sort(), 'this test covers every kind there is');
  for (const item of ITEMS) {
    const kept = await keep(item);
    assert.equal(kept.published, null);
    if (item.kind === 'wiki') { assert.equal(kept.publicName, 'notes/deep-page'); continue; }
    const used = await post(`${LIB}/${item.kind}/${kept.name}/use`);
    assert.equal(used.status, 201, used.text);
    assert.equal(used.json.item.use.active, true, item.kind);
  }
  assert.equal(readFileSync(path.join(clone, 'target.txt'), 'utf8'), `${SECRET}\n`, 'the mod was applied');

  assert.doesNotMatch((await get('/api/store')).text, new RegExp(SECRET));
  assert.doesNotMatch((await get('/api/wiki')).text, new RegExp(SECRET));
  assert.deepEqual(remoteFiles(), ['.gitignore', 'target.txt']);
  // What even a blanket "git add -A" would take: only the file the mod was told to change.
  const wouldAdd = git(clone, 'add', '-A', '-n').split('\n').filter(Boolean).map((l) => /'(.+)'/.exec(l)[1]);
  const leaks = wouldAdd.filter((f) => f !== 'target.txt' && statSync(path.join(clone, f)).isFile() && readFileSync(path.join(clone, f), 'utf8').includes(SECRET));
  assert.deepEqual(leaks, []);
  assert.equal(statSync(path.join(dataDir, 'private-library')).mode & 0o777, 0o700);
});

test('stopping puts a mod back and takes the rest out of use, keeping the private copies', async () => {
  for (const item of ITEMS.filter((i) => i.kind !== 'wiki')) {
    const r = await post(`${LIB}/${item.kind}/${item.name}/stop`);
    assert.equal(r.json.item.use.active, false, item.kind);
  }
  assert.equal(readFileSync(path.join(clone, 'target.txt'), 'utf8'), 'original\n');
  assert.equal((await get(LIB)).json.items.length, ITEMS.length);
});

test('publishing needs an explicit yes, then really pushes that item and only that item', async () => {
  assert.equal((await post(`${LIB}/files/p-files/publish`)).status, 400);
  assert.deepEqual(remoteFiles(), ['.gitignore', 'target.txt']);

  const r = await post(`${LIB}/files/p-files/publish`, { confirm: true });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.json.sync.pushed, true, r.json.sync.reason);
  assert.deepEqual(remoteFiles().filter((f) => f.startsWith('store/')).sort(), ['store/files/p-files/a.txt', 'store/files/p-files/manifest.json']);
  assert.equal(r.json.item.published.changedSince, false);
});

test('each other kind publishes to where the Store keeps it', async () => {
  const where = { prompting: 'store/prompting/my-habit/skill.json', wiki: 'store/wiki/notes/deep-page.md', packages: 'extension-builder/extensions/p-pack/main.ts', mods: 'store/mods/p-mod/target.txt', 'net-skills': 'store/net-skills/p-net-skills/a.txt' };
  for (const [kind, file] of Object.entries(where)) {
    const item = (await get(LIB)).json.items.find((i) => i.kind === kind);
    const r = await post(`${LIB}/${kind}/${item.name}/publish`, { confirm: true });
    assert.equal(r.json?.sync?.pushed, true, `${kind}: ${r.text}`);
    assert.match(remoteShow(file), new RegExp(SECRET), kind);
  }
  assert.ok(remoteFiles().includes('extension-builder/extensions/p-pack/extra-files/readme.md'));
  assert.equal((await get('/api/wiki/notes/deep-page')).json.title, 'Deep page');
});

test('changes stay private until published again, and a removed file is removed there too', async () => {
  const at = `${LIB}/files/p-files`;
  await post(LIB, { kind: 'files', name: 'p-files', files: [{ filename: 'b.txt', content: 'second draft' }], remove: ['a.txt'] });
  const item = (await get(at)).json;
  assert.deepEqual(item.files.map((f) => f.filename), ['b.txt']);
  assert.equal(item.published.changedSince, true);
  assert.ok(remoteFiles().includes('store/files/p-files/a.txt'), 'not yet');

  const r = await post(`${at}/publish`, { confirm: true });
  assert.equal(r.json.item.published.changedSince, false);
  assert.deepEqual(remoteFiles().filter((f) => f.startsWith('store/files/')).sort(), ['store/files/p-files/b.txt', 'store/files/p-files/manifest.json']);
});

test('publishing over something already in the Store asks first', async () => {
  await post('/api/store', { kind: 'source', name: 'taken', title: 'Theirs', files: [{ filename: 'x.txt', content: 'theirs' }] });
  await keep({ kind: 'source', name: 'taken', files: [{ filename: 'x.txt', content: 'mine' }] });
  const no = await post(`${LIB}/source/taken/publish`, { confirm: true });
  assert.equal(no.status, 409);
  assert.equal(no.json.code, 'exists');
  assert.equal(remoteShow('store/source/taken/x.txt'), 'theirs');
  assert.equal((await post(`${LIB}/source/taken/publish`, { confirm: true, overwrite: true })).status, 201);
  assert.equal(remoteShow('store/source/taken/x.txt'), 'mine');
});

test('a published item can be copied in, but never over a private one of the same name', async () => {
  await post('/api/store', { kind: 'plugins', name: 'public-one', title: 'Public one', files: [{ filename: 'lib/x.bin', content: 'AP8Q', encoding: 'base64' }] });
  assert.equal((await post(`${LIB}/copy`, { kind: 'plugins', name: 'public-one' })).status, 201);
  assert.equal((await post(`${LIB}/copy`, { kind: 'plugins', name: 'public-one' })).status, 409);
  const res = await fetch(`${server.url}${LIB}/plugins/public-one/file/lib/x.bin`);
  assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [0, 255, 16], 'byte for byte');
  assert.match(res.headers.get('content-disposition'), /^attachment/);
  assert.equal((await post(LIB, { kind: 'plugins', name: 'public-one', create: true, files: [{ filename: 'y', content: 'y' }] })).status, 409);
});

test('deleting stops using it and leaves the published version alone', async () => {
  await post(`${LIB}/files/p-files/use`);
  assert.ok(existsSync(path.join(clone, 'extension-builder/installed/files/p-files/b.txt')));
  assert.equal((await api(server.url, `${LIB}/files/p-files`, { method: 'DELETE' })).json.deleted, true);
  assert.ok(!existsSync(path.join(clone, 'extension-builder/installed/files/p-files')));
  assert.equal((await get(`${LIB}/files/p-files`)).status, 404);
  assert.ok(remoteFiles().includes('store/files/p-files/b.txt'));
});

test('bad names, paths and broken skills are refused when they are kept', async () => {
  for (const item of [
    { kind: 'files', name: '../up', files: [{ filename: 'a', content: 'a' }] },
    { kind: 'files', name: 'ok', files: [{ filename: '../../a', content: 'a' }] },
    { kind: 'nope', name: 'ok', files: [{ filename: 'a', content: 'a' }] },
    { kind: 'prompting', name: 'bad', files: [{ filename: 'skill.json', content: '{"name":"bad"}' }] },
    { kind: 'prompting', name: 'bad', files: [{ filename: 'skill.json', content: 'not json' }] },
    { kind: 'packages', name: 'bad', files: [{ filename: 'loose.txt', content: 'a' }] },
    { kind: 'wiki', name: 'bad', files: [{ filename: 'other.md', content: 'a' }] },
  ]) assert.equal((await post(LIB, item)).status, 400, JSON.stringify(item));
});

test('only the owner reaches it, and the agent on its own cannot publish from it', async () => {
  const { isStorePublicRoute, isWikiPublicRoute } = await import(dist('interface/web-server.js'));
  for (const p of [LIB, `${LIB}/files/x`, `${LIB}/files/x/file/a`, '/api/store/mods/applied']) {
    assert.ok(!isStorePublicRoute(p, 'GET') && !isWikiPublicRoute(p, 'GET'), `${p} needs the password`);
  }
  const { handlePrivateLibraryRoutes } = await import(dist('interface/private-library-routes.js'));
  const { runAs, runAutonomously, OWNER } = await import(dist('models && skills/core/user-context.js'));
  process.env.NEUROCLAW_PRIVATE_LIBRARY_DIR = path.join(dataDir, 'private-library');
  try {
    const call = async (method, pathname, body) => {
      let out;
      await handlePrivateLibraryRoutes({ req: {}, res: {}, pathname, method, parseBody: async () => body, sendJson: (_r, data, status = 200) => { out = { data, status }; } });
      return out;
    };
    for (const who of [{ kind: 'user', id: 'u1', name: 'Sam', role: 'user' }, { kind: 'anonymous' }]) {
      assert.equal((await runAs(who, () => call('GET', LIB))).status, 403);
    }
    assert.equal((await runAs(OWNER, () => call('GET', LIB))).status, 200);
    const r = await runAs(OWNER, () => runAutonomously(() => call('POST', `${LIB}/source/p-source/publish`, { confirm: true })));
    assert.equal(r.status, 403);
  } finally { delete process.env.NEUROCLAW_PRIVATE_LIBRARY_DIR; }
});
