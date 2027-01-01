/**
 * The Studio (owner, 2027-01-01, docs/STUDIO.md): the core (formulas, text in and out, solids), the store, files for other
 * programs, the chat commands, the agent tool, the routes, and the panel beside the chat in a real browser.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Browser } from './browser.mjs';
import { api, browserSkip, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

ensureBuilt();
const { Studio, S } = await import(dist('models && skills/core/studio.js'));
const { exportPiece, importFile } = await import(dist('models && skills/core/studio-files.js'));
const { readZip } = await import(dist('models && skills/core/zip-archive.js'));
const { StudioPlugin } = await import(dist('plugins/studio.js'));
const { studioTools } = await import(dist('interface/workbench/studio-tool.js'));
const { buildContextNote, contextItems } = await import(dist('interface/chat-context.js'));

const root = tempDir('nc-studio-');
let n = 0;
const fresh = () => new Studio(path.join(root, String(++n)));
const BUDGET = 'Item, Cost\nRent, 900\nFood, =300+50*2\nTotal, =SUM(B2:B3)\nchart: bar A1:B3';
const full = () => { const s = fresh(); s.fromWords('sheet', 'Budget', BUDGET, 'you'); return s; };

// ── the core ──

test('formulas: the order of signs, functions, and words for what went wrong', () => {
  const at = (f, cells = {}) => { const c = S.calc(() => null); return c.show(c.cell({ name: 'x', kind: 'sheet', data: { cells: { ...cells, Z9: f } } }, 'Z9')); };
  const cells = { A1: '2', A2: '3', A3: 'word', A4: '', B1: 'Ann', B2: 'Bo' };
  for (const [f, want] of [
    ['=1+2*3', '7'], ['=-2^2', '4'], ['=5-2^2', '1'], ['=2^3^2', '512'], ['=(1+2)*3', '9'], ['=10%*50', '5'], ['=0.1+0.2', '0.3'], ['="a"&1+1', 'a2'], ['=SUM(A1:A3)', '5'], ['=AVERAGE(A1:A2)', '2.5'],
    ['=IF(A1>1, "yes", 1/0)', 'yes'], ['=IFERROR(1/0, "none")', 'none'], ['=COUNTIF(A1:A3, ">2")', '1'], ['=VLOOKUP(3, A1:B2, 2)', 'Bo'], ['=ROUND(2.345, 2)', '2.35'], ['=ROUND(-2.5, 0)', '-3'], ['=MOD(-1, 3)', '2'],
    ['=1/0', '#DIV/0!'], ['=NOPE(1)', '#NAME?'], ['=A3+1', '#VALUE!'], ['=Z9+1', '#LOOP'], ['=SUM(', '#ERROR'], ['=Gone!A1', '#NO PIECE'], ['=constructor(1)', '#NAME?'], ['=DAYS("2027-03-01", "2027-02-01")', '28'],
  ]) assert.equal(at(f, cells), want, f);
});

test('every kind goes out as text and comes back the same', () => {
  for (const [kind, text] of Object.entries({
    doc: '# A\n- b\n{{Budget!B4}}', sheet: 'a, "b, c", =IF(A1="x, y", 1, 2)\n"=quoted"\nchart: line A1:B2',
    slides: '# One\n- point\n[[Budget]]\nNotes: say it\n---\n# Two', board: 'box 10 20 300 200 "Hi\\nthere" green\npen 1 2 3 4 5 6\narrow 1 2 3 4',
    model: "box ='My sizes'!B4 20 30 at 1 2 3 turn 0 90 0 pink hole\nball 5 5 5", calendar: '2027-01-31 14:00 60m Tea\n2027-02-01 All day',
    tasks: '[ ] One @sam due 2027-01-31\n[~] Two\n[x] Three', form: '? Name (text)\n? Food (choice: pizza | soup)\n= Sam, "a, b"',
  })) {
    const a = S.fromText(kind, text);
    assert.deepEqual(a.skipped, [], kind);
    assert.deepEqual(S.fromText(kind, S.toText(kind, a.data)).data, a.data, kind);
  }
  assert.deepEqual(S.fromText('model', 'box 10 10 10\nmake it nice').skipped, ['make it nice'], 'what cannot be read is named');
  assert.equal(S.fromText('tasks', '1. Call Bo').data.tasks[0].title, 'Call Bo');
  assert.equal(S.fromText('sheet', '| a | b |\n|---|---|\n| 1 | 2 |').data.cells.B2, '2', 'a table as the AI writes it');
});

test('solids: joined and cut shapes hold the right volume and have no gaps', () => {
  const num = (v) => v;
  const look = (text) => {
    const m = S.mesh(S.fromText('model', text).data, num), open = [0, 0, 0];
    for (const p of m) for (let i = 1; i < p.v.length - 1; i++) { const [a, b, c] = [p.v[0], p.v[i], p.v[i + 1]], u = b.map((x, k) => x - a[k]), w = c.map((x, k) => x - a[k]); [0, 1, 2].forEach((k) => { open[k] += u[(k + 1) % 3] * w[(k + 2) % 3] - u[(k + 2) % 3] * w[(k + 1) % 3]; }); }
    assert.ok(Math.hypot(...open) < 1e-4, `closed: ${text}`);
    return S.measure(m);
  };
  for (const [text, volume] of [['box 40 40 20', 32], ['wedge 10 10 10', 0.5], ['box 20 20 20\nbox 20 20 20 at 10 0 0', 12], ['box 20 20 20\nbox 20 20 20', 8], ['box 40 40 20\nbox 20 20 20 at 0 0 20', 40], ['box 40 40 20\nbox 20 20 10 at 0 0 10 hole', 28]]) assert.equal(look(text).volume, volume, text);
  assert.ok(Math.abs(look('ball 20 20 20').volume - 4.19) < 0.15);
  assert.ok(look('box 40 40 20\ncylinder 20 20 20 hole').volume < 25.8);
  look('ball 40 40 40\nball 40 40 40 at 15 3 7\ncylinder 5 5 100 turn 30 40 0 hole');
  assert.deepEqual([look('box 10 20 30 turn 0 0 90').width, look('box 10 20 30 turn 0 0 90').depth], [20, 10]);
});

// ── the store ──

test('pieces use each other, and keep doing so after a new name or a new row', () => {
  const s = full();
  s.fromWords('doc', 'Report', 'We spend {{Budget!B4}}.\n[[Budget]]\nAbout Budget! we talk.', 'you');
  s.fromWords('model', 'Box', 'box =Budget!B2/10 10 10', 'you');
  s.fromWords('tasks', 'Plan', '[x] a\n[ ] b', 'you');
  assert.match(s.readOut(s.need('report')), /We spend 1300\./);
  assert.equal(s.calc().look('Box!width'), '90');
  assert.equal(s.calc().look('Plan!percent'), '50');
  s.rename(s.need('Budget').id, 'Trip money');
  assert.equal(s.need('Report').data.text, "We spend {{'Trip money'!B4}}.\n[[Trip money]]\nAbout Budget! we talk.", 'plain words are left alone');
  assert.equal(s.calc().look('Box!width'), '90');
  s.shift(s.need('Trip money').id, 'row', 1, 1);
  const sheet = s.need('Trip money');
  assert.deepEqual([sheet.data.cells.B5, sheet.data.chart.range], ['=SUM(B3:B4)', 'A1:B4']);
  assert.match(s.readOut(s.need('Report')), /We spend 1300\./);
  s.shift(sheet.id, 'row', 2, -1);
  assert.equal(s.need('Trip money').data.cells.B4, '=SUM(B3:B3)', 'a range gives way');
  assert.equal(s.need('Box').data.parts[0].w, '=#REF!/10');
});

test('undo, redo, two at once, delete and bring back', () => {
  const s = full(), id = s.need('Budget').id, rev = s.get(id).rev;
  s.set('Budget', 'b2', '1000', 'AI');
  assert.equal(s.calc().look('Budget!B4'), '1400');
  assert.throws(() => s.save(id, { cells: {} }, { rev }), (e) => e.current.data.cells.B2 === '1000', 'never laid over a newer one');
  s.undo(id); assert.equal(s.get(id).data.cells.B2, '900');
  s.redo(id); assert.equal(s.get(id).data.cells.B2, '1000');
  s.remove(id);
  assert.deepEqual([s.list().length, s.deleted()[0].name], [0, 'Budget']);
  s.make('sheet', 'Budget');
  assert.equal(s.restore(id).name, 'Budget 2');
  assert.throws(() => s.get('../../etc'), /not there/);
  assert.equal(s.make('doc', 'a!b"[c]{{d').name, 'a b c d');
});

test('files: Word, Excel, PowerPoint, calendar and tables go out and come back', () => {
  const s = full();
  s.fromWords('doc', 'Report', '# Report & more\nWe spend **{{Budget!B4}}**.\n- one\n  - deeper\n1. first\n> said\n[[Budget]]', 'you');
  s.fromWords('slides', 'Deck', '# Hello {{Budget!B4}}\n- point\n---\n# Money\n[[Budget]]', 'you');
  s.fromWords('calendar', 'Trip', '2027-02-01 09:30 90m Fly; to, Rome\n2027-02-02 Rest', 'you');
  const trip = (name, as) => { const f = exportPiece(s.need(name), as, s.calc(), (x) => s.named(x)); if (/^(docx|xlsx|pptx)$/.test(as)) assert.ok(readZip(f.data).length > 4); const i = importFile(f.name, f.data); return S.toText(i.kind, S.clean(i.kind, i.data)); };
  assert.equal(trip('Budget', 'xlsx'), BUDGET.replace(/\nchart.*/, ''));
  assert.equal(trip('Budget', 'csv'), 'Item, Cost\nRent, 900\nFood, 400\nTotal, 1300');
  assert.match(trip('Report', 'docx'), /^# Report & more\nWe spend \*\*1300\*\*\.\n- one\n {2}- deeper\n1\. first\n> said\nItem\tCost\nRent\t900/);
  assert.match(trip('Deck', 'pptx'), /^# Hello 1300\n- point\n---\n# Money\nItem\tCost/);
  assert.equal(trip('Trip', 'ics'), S.toText('calendar', s.need('Trip').data));
  s.fromWords('sheet', 'Bad', '"=cmd", @x', 'you');
  s.save(s.need('Bad').id, { cells: { A1: '@SUM(1)' } });
  assert.match(exportPiece(s.need('Bad'), 'csv', s.calc(), () => null).data.toString(), /'@SUM/, 'nothing another program would run');
  assert.throws(() => importFile('x.docx', Buffer.from('PK not a zip')), /cannot be opened/);
  assert.throws(() => importFile('x.bin', Buffer.from([0, 1, 2])), /something else/);
});

test('the agent tool', async () => {
  const s = full(), tool = studioTools({ store: () => s })[0], seen = [];
  const run = (a) => tool.run(a, { runTool: async (req, fn) => { seen.push(req.target); return { ok: true, value: await fn(), notes: [] }; } });
  assert.match(await run({ action: 'how', kind: 'model' }), /millimetres/);
  assert.match(await run({ action: 'make', kind: 'model' }), /^\[not done\] Say which piece/);
  const r = await run({ action: 'make', kind: 'tasks', name: 'Plan', text: '[ ] a\n# heading' });
  assert.match(r, /^Made Plan\. 1 line could not be read/);
  assert.match(await run({ action: 'set', name: 'budget', cell: 'B2', text: '100' }), /Budget!B2 is 100/);
  assert.match(await run({ action: 'read', name: 'Budget' }), /B4 = 500/);
  assert.match(await run({ action: 'read', name: 'Nope' }), /^\[not done\] There is no piece called "Nope"/);
  assert.equal(seen[0], 'make Plan');
});

// ── the running app ──

const skip = browserSkip();
let srv, browser, dataDir;
before(async () => {
  dataDir = tempDir('nc-studiosrv-');
  srv = await startServer({ dataDir, env: { HOME: dataDir } });
  if (!skip) browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); if (dataDir) removeDir(dataDir); removeDir(root); });
const post = async (body) => (await api(srv.url, '/api/studio', { method: 'POST', body })).json;
const pieces = async () => (await api(srv.url, '/api/studio')).json.pieces;
const piece = async (name) => (await api(srv.url, `/api/studio/piece?id=${(await pieces()).find((p) => p.name === name).id}`)).json.piece;
const until = async (fn, what) => { for (let i = 0; i < 60; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } assert.fail(what); };

test('the routes, and a chat message reaches the plugin', async () => {
  const say = async (message) => JSON.stringify((await api(srv.url, '/api/chat', { method: 'POST', body: { message } })).json);
  assert.match(await say('studio make sheet Money: Rent, 900\nSum, =B1*2'), /Made Money \(sheet\)/);
  assert.match(await say('studio show Money'), /B2 = 1800/);
  assert.match(await say('studio set Money B1 = 50'), /Money!B1 is 50/);
  const m = await piece('Money');
  assert.equal((await api(srv.url, '/api/studio', { method: 'POST', body: { action: 'save', id: m.id, rev: 1, data: { cells: {} } } })).status, 409);
  const file = await fetch(`${srv.url}/api/studio/file?id=${m.id}&as=xlsx`), buf = Buffer.from(await file.arrayBuffer());
  assert.equal((await fetch(`${srv.url}/api/studio/file?name=x.xlsx`, { method: 'POST', body: buf })).status, 400, 'another web page cannot send one');
  assert.equal((await (await fetch(`${srv.url}/api/studio/file?name=Again.xlsx`, { method: 'POST', headers: { 'x-nc-upload': '1' }, body: buf })).json()).piece.data.cells.B2, '=B1*2');
  const plugin = new StudioPlugin({ id: 'studio', name: 'Studio', type: 'api-connection', capabilities: [] });
  for (const talk of ['studio apartments are expensive', 'studio show was great last night, right', 'studio help me paint', 'the studio list is long']) assert.equal(plugin.wouldAct(talk), false, talk);
});

const openPanel = async (o = { width: 1440, height: 900, mobile: false, scale: 1 }) => {
  const pg = await browser.newPage();
  await pg.emulate(o);
  await pg.goto(srv.url);
  // A panel left open is open again on the next visit.
  await pg.eval(`ncStudioPanel.isOpen() || document.getElementById('nc-studio-toggle').click(); true`);
  await pg.waitFor(`document.querySelectorAll('.st-tile').length === 8`);
  pg.open = async (name) => { await pg.eval(`ncStudioPanel.open(${JSON.stringify(name)}); true`); await pg.waitFor(`document.querySelector('.st-name') && document.querySelector('.st-name').value === ${JSON.stringify(name)}`); };
  pg.text = (sel) => pg.eval(`document.querySelector(${JSON.stringify(sel)}).textContent`);
  pg.button = (label) => pg.eval(`(() => { const b = [...document.querySelectorAll('.st button')].find((x) => x.textContent === ${JSON.stringify(label)}); b.click(); return true; })()`);
  return pg;
};
const key = (pg, k, o = {}) => pg.eval(`(() => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true, cancelable: true, ...${JSON.stringify(o)} })); return true; })()`);
const write = (pg, t) => pg.eval(`(() => { for (const c of ${JSON.stringify(t)}) document.execCommand('insertText', false, c); return true; })()`);

test('beside the chat: writing, with a list, a heading, bold and a live number', { skip }, async () => {
  await post({ action: 'make', kind: 'sheet', name: 'Costs', text: 'Wood, 48\nSoil, 35\nAll, =SUM(B1:B2)' });
  const pg = await openPanel();
  assert.ok(await pg.eval(`document.getElementById('chat-container').getBoundingClientRect().right <= document.getElementById('nc-studio').getBoundingClientRect().left + 1`), 'the chat makes room');
  await pg.eval(`document.querySelector('.st-tile[data-kind=doc]').click(); true`);
  await pg.waitFor(`document.querySelector('.st-page')`);
  await pg.eval(`document.querySelector('.st-page').focus(); true`);
  await write(pg, '# Plan'); await key(pg, 'Enter'); await write(pg, '- wood'); await key(pg, 'Enter'); await write(pg, 'soil'); await key(pg, 'Enter'); await key(pg, 'Enter'); await write(pg, 'It costs ');
  await pg.button('Link');
  await pg.waitFor(`document.querySelector('.st-pop .st-item')`);
  await pg.eval(`[...document.querySelectorAll('.st-pop .st-item')].find((b) => b.textContent === 'Costs').click(); true`);
  await pg.waitFor(`document.querySelectorAll('.st-pick button').length === 6`);
  await pg.eval(`document.querySelector('.st-pick tr:nth-child(3) td:nth-child(2) button').click(); true`);
  await write(pg, 'dollars');
  const saved = await until(async () => { const p = await piece('Writing'); return /dollars/.test(p.data.text) && p; }, 'saved by itself');
  assert.equal(saved.data.text, '# Plan\n- wood\n- soil\nIt costs {{Costs!B3}} dollars');
  assert.equal(await pg.text('.st-link'), '83');
  // The AI changes the sheet: the number in the text follows, without a press.
  await api(srv.url, '/api/chat', { method: 'POST', body: { message: 'studio set Costs B1 = 100' } });
  await pg.waitFor(`document.querySelector('.st-link').textContent === '135'`, 9000);
  await pg.close();
});

test('beside the chat: a sheet by keyboard, a chart, undo, and the piece goes to the chat', { skip }, async () => {
  const pg = await openPanel();
  await pg.eval(`document.querySelector('.st-tile[data-kind=sheet]').click(); true`);
  await pg.waitFor(`document.querySelector('.st-gridbox')`);
  await pg.eval(`document.querySelector('.st-gridbox').focus(); true`);
  const cell = async (v) => { await key(pg, v[0]); await pg.eval(`(() => { const b = document.querySelector('.st-bar'); b.value = ${JSON.stringify(v)}; b.dispatchEvent(new Event('input')); return true; })()`); await key(pg, 'Enter'); };
  for (const v of ['4', '6', '=A1*A2']) await cell(v);
  assert.deepEqual(await pg.eval(`[...document.querySelectorAll('.st-grid td[data-c="0"]')].slice(0, 4).map((t) => t.textContent)`), ['4', '6', '24', '']);
  for (let i = 0; i < 3; i++) await key(pg, 'ArrowUp');
  await key(pg, 'ArrowDown', { shiftKey: true });
  assert.match(await pg.text('.st-foot'), /Sum 10, average 5/);
  await pg.button('Chart');
  await pg.waitFor(`document.querySelectorAll('.st-chart .st-bar').length === 2`);
  await until(async () => (await piece('Sheet')).data.chart, 'the chart is saved');
  await pg.waitFor(`!document.querySelector('.st-undo').disabled`);
  await pg.eval(`document.querySelector('.st-undo').click(); true`);
  await pg.waitFor(`document.querySelectorAll('.st-chart').length === 0 || document.querySelector('.st-pic').hidden`);
  await pg.button('Ask the AI about it');
  await pg.waitFor(`document.body.textContent.includes('Studio: Sheet')`);
  await pg.close();
});

test('beside the chat: a 3D part, a shape on the board, and two that save at once', { skip }, async () => {
  await post({ action: 'make', kind: 'model', name: 'Mug', text: 'box 40 40 20' });
  await post({ action: 'make', kind: 'board', name: 'Sketch' });
  const pg = await openPanel();
  await pg.open('Mug');
  await pg.waitFor(`document.querySelector('.st-foot').textContent === '40 × 40 × 20 mm, 32 cm³'`);
  await pg.button('+ Cylinder');
  await pg.eval(`document.querySelector('.st-fields input[type=checkbox]').click(); true`);
  await pg.eval(`(() => { const z = [...document.querySelectorAll('.st-fields .st-field')].find((f) => f.textContent.startsWith('Up')).querySelector('input'); z.value = '0'; z.dispatchEvent(new Event('input')); return true; })()`);
  await pg.waitFor(`/25\\.7/.test(document.querySelector('.st-foot').textContent)`);
  assert.ok(await pg.eval(`(() => { const c = document.querySelector('.st-canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n / (c.width * c.height); })()`) > 0.08, 'it is drawn');
  await pg.open('Sketch');
  await pg.button('Box');
  await pg.eval(`(() => { const a = document.querySelector('.st-boardbox'), r = a.getBoundingClientRect(); a.setPointerCapture = () => {}; const go = (t, x, y) => a.firstChild.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: 1, clientX: r.left + r.width * x, clientY: r.top + r.height * y })); go('pointerdown', 0.1, 0.1); go('pointermove', 0.5, 0.5); go('pointerup', 0.5, 0.5); return true; })()`);
  const box = await until(async () => (await piece('Sketch')).data.items[0], 'the box is saved');
  assert.ok(Math.abs(box.w - 640) < 12 && Math.abs(box.h - 400) < 12, JSON.stringify(box));
  // Someone else changes it while this page is in the middle of a change: both stay.
  await pg.button('Text');
  const sk = await piece('Sketch');
  await pg.eval(`(() => { window.realFetch = fetch; window.fetch = async (u, o) => { if (o && /"save"/.test(o.body || '')) { window.fetch = realFetch; await realFetch('/api/studio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'save', id: '${sk.id}', rev: ${sk.rev}, data: { items: [] } }) }); } return realFetch(u, o); }; [...document.querySelectorAll('.st-shade')].pop().click(); return true; })()`);
  await pg.button('Move');
  await pg.eval(`(() => { const a = document.querySelector('.st-boardbox'), g = a.querySelector('[data-n]'), r = g.getBoundingClientRect(); a.setPointerCapture = () => {}; const go = (t, x) => g.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: 1, clientX: r.left + x, clientY: r.top + 9 })); go('pointerdown', 9); a.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, buttons: 1, clientX: r.left + 60, clientY: r.top + 9 })); a.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 })); return true; })()`);
  await until(async () => (await pieces()).some((p) => p.name === 'Sketch (mine)'), 'mine is kept beside theirs');
  assert.equal((await piece('Sketch')).data.items.length, 0);
  await pg.close();
});

test('on a phone it covers the chat, nothing sticks out, and every kind opens', { skip }, async () => {
  for (const kind of Object.keys(S.KINDS)) await post({ action: 'make', kind, name: `P ${kind}` });
  const pg = await openPanel({ width: 390, height: 844, mobile: true, scale: 2 });
  assert.deepEqual(await pg.eval(`(() => { const r = document.getElementById('nc-studio').getBoundingClientRect(); return [r.left, r.width]; })()`), [0, 390]);
  for (const kind of Object.keys(S.KINDS)) {
    await pg.open(`P ${kind}`);
    const out = await pg.eval(`(() => { const b = document.querySelector('.st-main-box'); return [b.scrollWidth <= b.clientWidth + 1, [...b.querySelectorAll('button')].filter((x) => x.offsetParent && x.getBoundingClientRect().height < 43 && !x.closest('.st-pick')).map((x) => x.textContent + x.className)]; })()`);
    assert.deepEqual(out, [true, []], kind);
  }
  // Only one of the panels at a time.
  await pg.eval(`ncCollab.open(); true`);
  assert.equal(await pg.eval(`ncStudioPanel.isOpen()`), false);
  await pg.close();
});

test('@ lists the pieces, and a message brings one with its numbers', async () => {
  const was = process.env.CORONA_DATA_DIR;
  process.env.CORONA_DATA_DIR = dataDir;
  try {
    const places = { chats: { listThreads: () => [], loadThread: () => null }, workspace: root, data: dataDir }, item = contextItems('cos', places).find((i) => i.kind === 'studio');
    assert.equal(item?.label, 'Costs');
    assert.match(buildContextNote([item], places), /From the Studio: Costs ---[\s\S]*B3 = /);
  } finally { if (was === undefined) delete process.env.CORONA_DATA_DIR; else process.env.CORONA_DATA_DIR = was; }
});
