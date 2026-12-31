/**
 * The Database plugin (owner, 2026-12-25): the store (models && skills/core/databases.ts), the chat commands
 * (plugins/database.ts), the agent tool, the routes, and the page in a real browser when there is one.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Browser } from './browser.mjs';
import { api, browserSkip, dist, ensureBuilt, ROOT, removeDir, startServer, tempDir } from './helpers.mjs';

ensureBuilt();
const { Databases, splitSql, databaseName } = await import(dist('models && skills/core/databases.js'));
const { DatabasePlugin, parseColumns, parseRows } = await import(dist('plugins/database.js'));
const { databaseTools } = await import(dist('interface/workbench/database-tool.js'));

const root = tempDir('nc-db-');
let n = 0;
const fresh = (o) => new Databases(path.join(root, String(++n)), { mapper: null, ...o });
const values = async (s, sql) => (await s.query('garden', sql)).rows;

async function garden(o) {
  const s = fresh(o);
  await s.createTable('garden', 'plants', [{ name: 'name' }, { name: 'height', type: 'number' }, { name: 'my "note"' }]);
  await s.insert('garden', 'plants', [{ name: 'Tomato', height: 40 }, { NAME: "Bob's fern", height: 12.5, 'my "note"': '100% shade_' }, {}]);
  return s;
}

for (const bunSqlite of process.versions.bun ? [false, true] : [false]) {
  test(`tables, rows, search and undo${bunSqlite ? ' (bun:sqlite)' : ''}`, async () => {
    const s = await garden({ bunSqlite });
    const [t] = await s.tables('garden');
    assert.deepEqual([t.name, t.rows, t.editable, t.columns.map((c) => c.name)], ['plants', 3, true, ['id', 'name', 'height', 'my "note"']]);
    const find = async (search) => (await s.rows('garden', 'plants', { search })).rows.map((r) => r.values[1]);
    assert.deepEqual(await find('tom'), ['Tomato']);
    assert.deepEqual(await find("fern 12"), ["Bob's fern"], 'every word, in any column');
    assert.deepEqual(await find('0%'), ["Bob's fern"], '% and _ are plain characters');
    assert.deepEqual((await s.rows('garden', 'plants', { sort: 'height', desc: true, limit: 1 })).rows[0].values[1], 'Tomato');

    await s.update('garden', 'plants', 1, { height: null });
    assert.equal(await s.deleteRows('garden', 'plants', [2, 3]), 2);
    assert.deepEqual(await values(s, 'select id, height from plants'), [[1, null]]);
    await s.undo('garden');
    assert.equal((await values(s, 'select * from plants')).length, 3);
    await s.undo('garden');
    assert.deepEqual(await values(s, 'select height from plants where id = 1'), [[40]]);
    await s.redo('garden');
    assert.deepEqual(await values(s, 'select height from plants where id = 1'), [[null]]);

    await s.remove('garden');
    assert.deepEqual([s.list(), s.deleted()], [[], ['garden']]);
    await s.undo('garden');
    assert.equal((await values(s, 'select * from plants')).length, 3);
    await assert.rejects(s.update('garden', 'plants', 99, { name: 'x' }), /not there any more/);
    await assert.rejects(s.insert('garden', 'plants', [{ colour: 'red' }]), /no column called colour.*It has: id, name/);
  });
}

test('numbers too big for JavaScript, bytes and repeated names come back readable', async () => {
  const s = await garden();
  assert.deepEqual(await values(s, "select 9007199254740993, 1.5, x'0102', 'é'"), [['9007199254740993', 1.5, '[2 bytes]', 'é']]);
});

test('SQL is split at the right semicolons', () => {
  assert.deepEqual(splitSql(`select ';' ; -- a; b\n/* ; */ select "x;y", 'it''s; ok', [a;b];`), ["select ';'", `select "x;y", 'it''s; ok', [a;b]`]);
});

test('query cannot change anything, and nothing reaches another file', async () => {
  const s = await garden();
  const other = path.join(root, 'stolen.db');
  await assert.rejects(s.query('garden', 'delete from plants'), /Use change/);
  await assert.rejects(s.query('garden', 'with x as (select 1) delete from plants'), /Use change/);
  for (const sql of [`vacuum into '${other}'`, `/* hi */ attach '${other}' as o`, 'pragma writable_schema = 1', `select 1; vacuum into '${other}'`, 'commit', 'create temp trigger t after insert on plants begin select 1; end']) {
    await assert.rejects(s.query('garden', sql), /not allowed|cannot be made|Use change/, sql);
    await assert.rejects(s.change('garden', sql), /not allowed|cannot be made/, sql);
  }
  assert.equal(existsSync(other), false);
  assert.equal((await values(s, 'select * from plants')).length, 3);
  for (const bad of ['../x', 'a/b', '.undo', '', 'x'.repeat(41)]) assert.throws(() => databaseName(bad), /database name/, bad);
});

test('a change is all or nothing, and one that fails leaves nothing to undo', async () => {
  const s = await garden();
  const before = s.list()[0].undo;
  await assert.rejects(s.change('garden', "update plants set name = 'gone'; insert into nowhere values (1)"), /no table called nowhere/);
  assert.equal((await values(s, "select * from plants where name = 'gone'")).length, 0);
  assert.equal(s.list()[0].undo, before);
  const r = await s.change('garden', "update plants set height = 1; delete from plants where id = 3");
  assert.equal(r.changes, 4);
  assert.equal((await s.change('garden', "insert into plants (name) values ('a'), ('b') returning id")).changes, 2);
});

test('SQL that never ends is stopped, and the app keeps answering meanwhile', async () => {
  const s = await garden({ timeoutMs: 700 });
  let ticks = 0;
  const timer = setInterval(() => { ticks++; }, 50);
  await assert.rejects(s.query('garden', 'with recursive x(n) as (select 1 union all select n + 1 from x) select count(*) from x'), /stopped/);
  clearInterval(timer);
  assert.ok(ticks > 5, `the event loop ran ${ticks} times`);
  assert.equal((await s.query('garden', 'with recursive x(n) as (select 1 union all select n + 1 from x) select n from x', 5)).more, true, 'a limit is enough for endless rows');
});

test('changes at the same moment all land', async () => {
  const s = await garden();
  await Promise.all(Array.from({ length: 12 }, (_, i) => s.insert('garden', 'plants', [{ name: `p${i}` }])));
  assert.equal((await values(s, 'select * from plants')).length, 15);
  await Promise.all(Array.from({ length: 12 }, (_, i) => s.insert('garden', 'plants', [{ name: `q${i}` }])));
  assert.equal(s.list()[0].undo, 20, 'only the last 20 copies are kept');
});

test('CSV in and out', async () => {
  const s = fresh();
  const csv = 'name;phone;price;count\n"Shop; one";007;1.5;3\n"He said ""hi""";+1 555;;4\n';
  assert.deepEqual(await s.importCsv('shop', 'list', csv), { rows: 2, created: true });
  const [t] = await s.tables('shop');
  assert.deepEqual(t.columns.map((c) => c.type), ['INTEGER', 'TEXT', 'TEXT', 'NUMERIC', 'INTEGER']);
  assert.deepEqual((await s.query('shop', 'select phone, price, count from list')).rows, [['007', 1.5, 3], ['+1 555', null, 4]]);
  assert.equal(await s.exportCsv('shop', 'list'), 'id,name,phone,price,count\n1,Shop; one,007,1.5,3\n2,"He said ""hi""",+1 555,,4\n');
  assert.deepEqual(await s.importCsv('shop', 'list', 'NAME,count\nThird,9\n'), { rows: 1, created: false });
  await assert.rejects(s.importCsv('shop', 'list', 'nope\n1\n'), /no column called nope/);
});

test('reading what a person writes in chat', () => {
  assert.deepEqual(parseColumns('name text, how tall number, planted date, note'), [{ name: 'name', type: 'text' }, { name: 'how tall', type: 'number' }, { name: 'planted', type: 'date' }, { name: 'note', type: 'text' }]);
  assert.deepEqual(parseRows(`name="Smith, Bob", note=Bob's = nice, x='it''s', y=`), [{ name: 'Smith, Bob', note: "Bob's = nice", x: "it's", y: null }]);
  assert.deepEqual(parseRows('[{"a":1},{"a":2}]'), [{ a: 1 }, { a: 2 }]);
  assert.throws(() => parseRows('Tomato'), /needs a column/);
});

test('the chat commands, and ordinary talk about databases is left alone', async () => {
  const dir = path.join(root, 'chat');
  const was = process.env.CORONA_DATA_DIR;
  const atlasWas = process.env.NEUROCLAW_ATLAS_HOME;
  process.env.CORONA_DATA_DIR = dir;
  process.env.NEUROCLAW_ATLAS_HOME = path.join(root, 'no-mapper');
  try {
    const p = new DatabasePlugin({ id: 'database', name: 'Database', type: 'api-connection', capabilities: [] });
    const say = (t) => p.onMessage(t);
    for (const t of ['make a database plugin', 'database design is hard', 'database query is slow, why?', 'what is a database?', 'create a database for my shop with prices', 'databases are fun']) {
      assert.equal(await say(t), null, t);
      assert.equal(p.wouldAct(t), false, t);
    }
    assert.match(await say('what databases do I have?'), /no databases yet/);
    assert.match(await say('Make me a new database called Garden.'), /Made the database garden/);
    assert.match(await say('database create garden.plants: name text, height number'), /plants \(0 rows\): id integer, name text, height numeric/);
    assert.match(await say('database add garden.plants: name=Tomato, height=40'), /Added 1 row/);
    assert.equal(await say('database find garden.plants: toma'), 'id | name | height\n1 | Tomato | 40');
    assert.equal(await say("database query garden: select name from plants where height > 30"), 'name\nTomato');
    assert.match(await say('database query garden: delete from plants'), /Use change/);
    assert.match(await say("database change garden: update plants set height = 45"), /1 row changed/);
    assert.match(await say('database undo garden'), /Took back/);
    assert.match(await say('database show garden.plants'), /Tomato \| 40/);
    assert.match(await say('database delete garden'), /bring it back/);
    assert.match(await say('database list'), /undo can bring them back: garden/);
    assert.match(await say('database show nothere'), /There is no database called nothere/);
  } finally { if (was === undefined) delete process.env.CORONA_DATA_DIR; else process.env.CORONA_DATA_DIR = was; if (atlasWas === undefined) delete process.env.NEUROCLAW_ATLAS_HOME; else process.env.NEUROCLAW_ATLAS_HOME = atlasWas; }
});

// The real mapper writes, on a small folder of its own, and the database reads it.
const python = spawnSync('python3', ['-c', 'import sqlite3']).status === 0;
test('the mapper is a database: timeline, files, now and marks, read only', { skip: python ? false : 'no python3' }, async () => {
  const home = path.join(root, 'atlas'); const watched = path.join(root, 'watched');
  const s = fresh({ mapper: home });
  assert.deepEqual(s.list(), [], 'not there before the mapper has run');
  await assert.rejects(s.tables('mapper'), /not written anything yet/);
  mkdirSync(watched); writeFileSync(path.join(watched, 'old.txt'), 'old');
  const py = (code) => { const r = spawnSync('python3', ['-c', code, home, watched], { cwd: ROOT, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
  const scan = 'import sys\nfrom atlas.ledger import Ledger\nl = Ledger(sys.argv[1])\nl.scan_files([sys.argv[2]], NOW)\nl.close()';
  py(scan.replace('NOW', '1795819000'));
  writeFileSync(path.join(watched, 'invoice.txt'), 'new');
  py(scan.replace('NOW', '1795819600'));
  assert.equal(spawnSync('python3', ['-m', 'atlas', 'reading', 'likes', '900', '--ref', 'video:cats', '--unit', 'likes'], { cwd: ROOT, env: { ...process.env, NEUROCLAW_ATLAS_HOME: home } }).status, 0);
  writeFileSync(path.join(home, 'c.world.broken'), '[{"k":');

  assert.deepEqual(s.list().map((d) => [d.name, d.builtin]), [['mapper', true]]);
  assert.deepEqual((await s.tables('mapper')).map((t) => [t.name, t.editable]), [['files', false], ['marks', false], ['now', false], ['timeline', false]]);
  assert.deepEqual((await s.query('mapper', "select kind, happened, name from timeline where name like '%invoice%'")).rows, [['files', 'created', path.join(watched, 'invoice.txt')]]);
  assert.equal((await s.rows('mapper', 'files', { search: 'old.txt' })).total, 1);
  assert.deepEqual((await s.query('mapper', 'select kind, about, value from marks')).rows, [['likes', 'video:cats', 900]]);
  const before = readFileSync(path.join(home, 'ledger.sqlite'));
  for (const fn of [() => s.change('mapper', 'delete from events'), () => s.create('mapper'), () => s.remove('mapper'), () => s.undo('mapper'), () => s.createTable('mapper', 't', []), () => s.importCsv('mapper', 't', 'a\n1\n')]) await assert.rejects(async () => fn(), /only be read/);
  await assert.rejects(s.query('mapper', 'with x as (select 1) delete from main.events'), /Use change/);
  assert.ok(before.equals(readFileSync(path.join(home, 'ledger.sqlite'))));
});

test('the agent tool', async () => {
  const s = fresh();
  const [tool] = databaseTools({ store: () => s });
  const seen = [];
  const ctx = { runTool: async (req, fn) => { seen.push(req.target); return { ok: true, value: await fn(), notes: [] }; } };
  const run = (a) => tool.run(a, ctx);
  assert.equal(await run({ action: 'create', database: 'garden', table: 'plants', columns: 'name text, height number' }), 'Made garden.plants.');
  assert.equal(await run({ action: 'add', database: 'garden', table: 'plants', rows: '[{"name":"Fern","height":3}]' }), 'Rows added: 1.');
  assert.match(await run({ action: 'tables', database: 'garden' }), /plants \(1 row\)/);
  assert.equal(await run({ action: 'query', database: 'garden', sql: 'select name from plants' }), 'name\nFern');
  assert.match(await run({ action: 'query', database: 'garden', sql: 'drop table plants' }), /^\[not done\]/);
  assert.match(await run({ action: 'add', database: 'garden', table: 'plants', rows: 'x' }), /^\[not done\] rows is a list/);
  assert.match(await run({ action: 'fly' }), /^\[not done\]/);
  assert.equal(seen[0], 'create garden.plants');
});

// ── the running app ──

const skip = browserSkip();
let srv, browser, dataDir;
before(async () => {
  dataDir = tempDir('nc-dbsrv-');
  srv = await startServer({ dataDir, env: { HOME: dataDir } });
  if (!skip) browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); if (dataDir) removeDir(dataDir); removeDir(root); });

const post = (body) => api(srv.url, '/api/databases', { method: 'POST', body });

test('the routes: change, export, take the file out and open it again', async () => {
  assert.equal((await post({ action: 'create-table', db: 'music', table: 'songs', columns: [{ name: 'title' }] })).status, 200);
  const r = await post({ action: 'add-row', db: 'music', table: 'songs', row: { title: '<b>One</b>' } });
  assert.equal(r.json.databases[0].tables[0].rows, 1);
  assert.equal((await api(srv.url, '/api/databases/export?db=music&table=songs')).text, 'id,title\n1,<b>One</b>\n');
  const file = Buffer.from(await (await fetch(`${srv.url}/api/databases/file?db=music`)).arrayBuffer());
  file[18] = file[19] = 2; // as a program that writes ahead leaves it
  const upload = (db, body, headers = { 'x-nc-upload': '1' }) => fetch(`${srv.url}/api/databases/file?db=${db}`, { method: 'POST', headers, body });
  assert.equal((await upload('copy', file)).status, 200);
  assert.equal((await post({ action: 'query', db: 'copy', sql: 'select title from songs' })).json.result.rows[0][0], '<b>One</b>');
  assert.equal((await post({ action: 'add-row', db: 'copy', table: 'songs', row: { title: 'Two' } })).status, 200);
  assert.equal((await upload('copy', file)).status, 400, 'never over one that is there');
  assert.equal((await upload('bad', Buffer.from('not a database at all, just words'))).status, 400);
  assert.equal((await upload('bad', file, {})).status, 400);
  assert.equal((await post({ action: 'query', db: '../music', sql: 'select 1' })).status, 400);
  assert.deepEqual(readdirSync(path.join(dataDir, 'databases')).sort(), ['.undo', 'copy.db', 'music.db'], 'no upload is left behind');
  await post({ action: 'delete', db: 'copy' });
});

test('a chat message reaches the plugin', async () => {
  const r = await api(srv.url, '/api/chat', { method: 'POST', body: { message: 'database query music: select title from songs' } });
  assert.match(JSON.stringify(r.json), /title\\n<b>One<\/b>/);
});

test('the page: make a database and a table, fill it in, undo, SQL, and CSV', { skip }, async () => {
  await post({ action: 'create-table', db: 'a-first', table: 'songs', columns: [{ name: 'title' }] });
  await post({ action: 'add-row', db: 'a-first', table: 'songs', row: { title: '<b>One</b>' } });
  const pg = await browser.newPage();
  await pg.emulate({ width: 1280, height: 900, mobile: false, scale: 1 });
  await pg.goto(srv.url + '/database');
  await pg.waitFor(`document.querySelector('#grid td.cell:nth-of-type(3)')`);
  assert.equal(await pg.eval(`document.querySelector('#grid td.cell:nth-of-type(3)').textContent`), '<b>One</b>', 'never read as HTML');
  const set = (id, v) => pg.eval(`document.getElementById('${id}').value = ${JSON.stringify(v)}; true`);
  const submit = (id) => pg.eval(`document.getElementById('${id}').requestSubmit(); true`);
  const click = (id) => pg.eval(`document.getElementById('${id}').click(); true`);
  await set('newdbname', 'Garden'); await submit('newdb');
  await pg.waitFor(`document.getElementById('dbname').textContent === 'garden'`);
  await set('tname', 'plants'); await set('tcols', 'name text, height number'); await submit('newtable');
  await pg.waitFor(`document.getElementById('count').textContent === 'No rows yet.' && document.querySelectorAll('#grid th').length === 4`);
  await click('addrow');
  await pg.waitFor(`document.querySelectorAll('#grid tbody tr').length === 1`);
  await pg.eval(`(() => { const td = document.querySelectorAll('#grid td.cell')[1]; td.click(); const t = td.querySelector('textarea'); t.value = 'Tomato'; t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true; })()`);
  await pg.waitFor(`document.getElementById('status').textContent === 'Saved.'`);
  await set('sql', "insert into plants (name, height) values ('Fern', 12), ('Rose', 90)"); await click('runsql');
  await pg.waitFor(`document.querySelectorAll('#grid tbody tr').length === 3`);
  await set('sql', 'select name from plants order by name'); await click('runsql');
  await pg.waitFor(`document.querySelectorAll('#sqlgrid tbody tr').length === 3`);
  assert.equal(await pg.eval(`[...document.querySelectorAll('#sqlgrid td')].map((t) => t.textContent).join()`), 'Fern,Rose,Tomato');
  await click('undo');
  await pg.waitFor(`document.querySelectorAll('#grid tbody tr').length === 1 && !document.getElementById('redo').disabled`);
  await click('redo');
  await pg.waitFor(`document.querySelectorAll('#grid tbody tr').length === 3`);
  await pg.eval(`(() => { const d = new DataTransfer(); d.items.add(new File(['kind,sun\\nmoss,no\\n'], 'more.csv')); const i = document.getElementById('csvfile'); i.files = d.files; i.dispatchEvent(new Event('change')); return true; })()`);
  await pg.waitFor(`[...document.querySelectorAll('#tables button')].some((b) => b.textContent === 'more (1)')`);
  await click('deldb');
  assert.equal(await pg.eval(`document.getElementById('dbname').textContent`), 'garden', 'one click only asks');
  await click('deldb');
  await pg.waitFor(`[...document.querySelectorAll('#deleted button')].some((b) => b.textContent === 'Bring back garden')`);
  await pg.eval(`[...document.querySelectorAll('#deleted button')].find((b) => b.textContent === 'Bring back garden').click(); true`);
  await pg.waitFor(`document.getElementById('dbname').textContent === 'garden'`);
});
