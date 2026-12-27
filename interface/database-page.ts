/**
 * The Databases page (/database): every database, its tables, and the rows, edited in place. The same databases the AI
 * uses from chat. Everything from a database is set as text, never as markup.
 */
export const DATABASE_PAGE = String.raw`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Databases</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; min-height:100vh; background:#0e0e0e; color:#f0f0f0; }
  main { position:relative; z-index:2; max-width:1280px; margin:0 auto; padding:24px 16px 60px; display:grid; gap:14px; grid-template-columns:260px minmax(0,1fr); align-items:start; }
  header { grid-column:1/-1; display:flex; align-items:center; gap:14px; padding:0 8px; }
  h1 { font-size:22px; margin:0; } h2 { font-size:17px; margin:0; overflow-wrap:anywhere; }
  a.nc-btn { text-decoration:none; display:inline-flex; align-items:center; justify-content:center; }
  .panel { padding:18px; border-radius:32px; display:grid; grid-template-columns:minmax(0,1fr); gap:12px; min-width:0; }
  .main { display:grid; grid-template-columns:minmax(0,1fr); gap:14px; min-width:0; }
  .line { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
  .grow { flex:1 1 160px; min-width:0; }
  .note { font-size:13px; line-height:1.5; }
  .nc-btn { padding:7px 14px; font-size:14px; } .nc-input { padding:8px 14px; font-size:14px; box-sizing:border-box; }
  .nc-btn.on { background:rgba(185,185,185,.28); border-color:rgba(185,185,185,.7); }
  .nc-btn.sure { color:#ff9aa8; border-color:rgba(255,154,168,.6); }
  .dbs { display:grid; grid-template-columns:minmax(0,1fr); gap:6px; } .side .grow { flex-basis:100px; } .dbs .nc-btn { text-align:left; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .scroll { overflow:auto; max-height:62vh; border-radius:24px; border:1px solid rgba(235,235,235,.14); }
  table { border-collapse:collapse; width:100%; font-size:14px; }
  th, td { text-align:left; padding:8px 12px; border-bottom:1px solid rgba(235,235,235,.1); vertical-align:top; }
  th { position:sticky; top:0; z-index:1; background:#1b1b1b; white-space:nowrap; }
  th button { all:unset; cursor:pointer; font-weight:700; } th button:focus-visible, td:focus-visible { outline:2px solid #b9b9b9; outline-offset:-2px; border-radius:8px; }
  td.cell { cursor:text; max-width:340px; white-space:pre-wrap; overflow-wrap:anywhere; } td.cell:hover { background:rgba(244,244,244,.05); }
  td .long { display:-webkit-box; -webkit-line-clamp:4; -webkit-box-orient:vertical; overflow:hidden; }
  td.pick, th.pick { width:20px; } .empty { color:rgba(240,240,240,.3); }
  td textarea { width:100%; min-width:140px; box-sizing:border-box; font:inherit; color:inherit; background:rgba(15,15,15,.6); border:1px solid rgba(185,185,185,.7); border-radius:12px; padding:6px 8px; resize:vertical; }
  #sql { width:100%; min-height:76px; border-radius:24px; resize:vertical; font-family:ui-monospace, monospace; font-size:13px; }
  #status { font-size:14px; flex:1; } .bad { color:#ff9aa8; } .ok { color:#8fe3a8; }
  [hidden] { display:none !important; }
  @media (max-width: 760px) { main { grid-template-columns:minmax(0,1fr); padding:14px 10px 40px; } }
</style>
</head>
<body class="nc-soft">
<main>
  <header><a class="nc-btn" href="/">Chat</a><h1>Databases</h1><div id="status" class="nc-dim" role="status"></div></header>
  <section class="nc-glass panel side" aria-label="Your databases">
    <div id="dbs" class="dbs"></div>
    <form id="newdb" class="line"><input class="nc-input grow" id="newdbname" maxlength="40" placeholder="New name" aria-label="Name of the new database"><button class="nc-btn primary">Make</button></form>
    <button class="nc-btn" id="openfile">Open a SQLite file</button><input type="file" id="dbfile" accept=".db,.sqlite,.sqlite3" hidden>
    <div id="deleted" class="dbs"></div>
    <div class="nc-dim note">Kept on this computer. The AI can use them too: write <b>database help</b> in chat.</div>
  </section>
  <div class="main" id="main" hidden>
    <section class="nc-glass panel">
      <div class="line"><h2 id="dbname" class="grow"></h2><button class="nc-btn" id="undo">Undo</button><button class="nc-btn" id="redo">Redo</button><a class="nc-btn" id="download">Download</a><button class="nc-btn" id="deldb">Delete database</button></div>
      <div id="about" class="nc-dim note" hidden>What the mapper has written down about this computer: what happened (timeline), every file it knows (files), what is running or connected (now), and its map (marks). It fills this in itself, so you can read it here but not change it.</div>
      <div id="tables" class="line"></div>
      <form id="newtable" class="line" hidden>
        <input class="nc-input grow" id="tname" maxlength="100" placeholder="Table name" aria-label="Table name">
        <input class="nc-input" style="flex:3 1 260px" id="tcols" placeholder="Columns, e.g. name text, height number, planted date" aria-label="Columns">
        <button class="nc-btn primary">Make the table</button><button type="button" class="nc-btn" id="importnew">Or from a CSV file</button>
      </form>
      <input type="file" id="csvfile" accept=".csv,.tsv,.txt" hidden>
    </section>
    <section class="nc-glass panel" id="tablepanel" hidden>
      <div class="line">
        <input class="nc-input grow" id="search" placeholder="Search" aria-label="Search this table">
        <button class="nc-btn primary" id="addrow">Add row</button><button class="nc-btn" id="delrows" hidden></button>
        <button class="nc-btn" id="importhere">Import CSV</button><a class="nc-btn" id="export">Export CSV</a><button class="nc-btn" id="droptable">Delete table</button>
      </div>
      <div class="scroll"><table id="grid"></table></div>
      <div class="line"><span id="count" class="nc-dim note grow"></span><button class="nc-btn" id="prev">Back</button><button class="nc-btn" id="next">More</button></div>
      <form id="newcol" class="line"><input class="nc-input" id="colname" maxlength="100" placeholder="New column" aria-label="Name of the new column">
        <select class="nc-input" id="coltype" aria-label="Kind of column"><option>text</option><option>number</option><option>date</option><option>yesno</option></select><button class="nc-btn">Add column</button></form>
    </section>
    <section class="nc-glass panel">
      <h2>SQL</h2>
      <textarea id="sql" class="nc-input" spellcheck="false" aria-label="SQL"></textarea>
      <div class="line"><button class="nc-btn primary" id="runsql">Run</button><span class="nc-dim note" id="sqlnote">Ctrl+Enter runs it. Changes can be undone.</span></div>
      <div class="scroll" id="sqlout" hidden><table id="sqlgrid"></table></div>
    </section>
  </div>
</main>
<script>
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var SQLNOTE = $('sqlnote').textContent, PAGE = 100, dbs = [], db = null, table = null, view = null, at = 0, sort = '', desc = false, picked = {}, csvInto = null, asked = 0;
  function status(t, kind) { $('status').textContent = t || ''; $('status').className = kind || 'nc-dim'; }
  function fail(e) { status(e.message, 'bad'); }
  function q(o) { return Object.keys(o).map(function (k) { return k + '=' + encodeURIComponent(o[k]); }).join('&'); }
  function read(r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j && j.error || 'HTTP ' + r.status); return j; }); }
  /** One at a time, in order: an answer that comes late must not put an older state back on the page. */
  var last = Promise.resolve();
  function send(body) {
    var next = last.then(function () { return fetch('/api/databases', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }).then(read);
    last = next.catch(function () {});
    return next;
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function button(text, fn, cls) { var b = el('button', 'nc-btn' + (cls ? ' ' + cls : ''), text); b.type = 'button'; b.onclick = fn; return b; }
  /** A change: do it, take the new overview, say what happened. */
  function change(body, said) { return send(Object.assign({ db: db && db.name }, body)).then(function (j) { take(j); status(said, 'ok'); return j.result; }); }
  /** Deleting asks once more on the button itself. */
  function sure(b, fn) {
    var text = b.textContent, timer;
    if (b.dataset.sure) { b.dataset.sure = ''; b.classList.remove('sure'); b.textContent = b.dataset.text; fn(); return; }
    b.dataset.sure = '1'; b.dataset.text = text; b.textContent = 'Really delete?'; b.classList.add('sure');
    timer = setTimeout(function () { if (b.dataset.sure) { b.dataset.sure = ''; b.classList.remove('sure'); b.textContent = text; } }, 4000);
  }

  function take(j) {
    dbs = j.databases;
    db = db && dbs.filter(function (d) { return d.name === db.name; })[0] || null;
    if (!db && dbs.length) { db = dbs[0]; table = null; }
    var tables = db ? db.tables : [];
    table = tables.filter(function (t) { return table && t.name === table.name; })[0] || tables[0] || null;
    draw(j.deleted || []);
    return loadRows();
  }
  function pickDb(d) { db = d; table = d.tables[0] || null; fresh(); $('sqlout').hidden = true; $('sql').value = ''; $('sqlnote').textContent = SQLNOTE; $('sqlnote').className = 'note nc-dim'; $('newtable').hidden = true; draw(); loadRows(); status(''); }
  function pickTable(t) { table = t; fresh(); $('newtable').hidden = true; draw(); loadRows(); status(''); }
  function fresh() { at = 0; sort = ''; desc = false; picked = {}; $('search').value = ''; }

  function draw(deleted) {
    var box = $('dbs'); box.textContent = '';
    if (!dbs.length) box.appendChild(el('div', 'nc-dim note', 'No databases yet. Make your first one here.'));
    dbs.forEach(function (d) { var b = button(d.name, function () { pickDb(d); }, db && d.name === db.name ? 'on' : ''); b.setAttribute('aria-pressed', String(!!db && d.name === db.name)); box.appendChild(b); });
    if (deleted) {
      var gone = $('deleted'); gone.textContent = '';
      if (deleted.length) gone.appendChild(el('div', 'nc-dim note', 'Deleted'));
      deleted.forEach(function (n) { gone.appendChild(button('Bring back ' + n, function () { send({ action: 'undo', db: n }).then(function (j) { db = { name: n }; take(j); status(n + ' is back.', 'ok'); }).catch(fail); })); });
    }
    $('main').hidden = !db;
    if (!db) return;
    $('dbname').textContent = db.name;
    if (db.error) status(db.error, 'bad');
    $('undo').hidden = $('redo').hidden = $('download').hidden = $('deldb').hidden = $('droptable').hidden = !!db.builtin;
    $('about').hidden = !db.builtin;
    $('undo').disabled = !db.undo; $('redo').disabled = !db.redo;
    $('download').href = '/api/databases/file?' + q({ db: db.name });
    var tabs = $('tables'); tabs.textContent = '';
    db.tables.forEach(function (t) { tabs.appendChild(button(t.name + ' (' + t.rows + ')', function () { pickTable(t); }, table && t.name === table.name ? 'on' : '')); });
    if (!db.builtin) tabs.appendChild(button('+ Table', function () { $('newtable').hidden = !$('newtable').hidden; if (!$('newtable').hidden) $('tname').focus(); }));
    if (!db.tables.length && !db.builtin) $('newtable').hidden = false;
    $('sql').placeholder = table ? 'select * from "' + table.name + '"' : 'create table plants (name text, height number)';
    $('tablepanel').hidden = !table;
    if (table) {
      $('export').href = '/api/databases/export?' + q({ db: db.name, table: table.name });
      $('addrow').hidden = $('newcol').hidden = $('importhere').hidden = !table.editable;
    }
  }

  function loadRows() {
    if (!db || !table) { view = null; return Promise.resolve(); }
    var mine = ++asked;
    return fetch('/api/databases/rows?' + q({ db: db.name, table: table.name, search: $('search').value, offset: at, limit: PAGE, sort: sort, desc: desc ? 1 : 0 })).then(read).then(function (v) {
      if (mine !== asked) return;
      if (!v.rows.length && at > 0) { at = Math.max(0, at - PAGE); return loadRows(); }
      view = v; drawRows();
    }).catch(fail);
  }
  function show(td, v) {
    td.textContent = '';
    if (v === null) td.appendChild(el('span', 'empty', 'empty')); else td.appendChild(el('div', 'long', String(v)));
  }
  function drawRows() {
    var grid = $('grid'), head = el('tr'), body = el('tbody'); grid.textContent = '';
    if (table.editable) { var all = el('th', 'pick'), box = check('Pick every row shown'); box.onchange = function () { view.rows.forEach(function (r) { picked[r.id] = box.checked; }); drawRows(); $('grid').querySelector('input').checked = box.checked; }; all.appendChild(box); head.appendChild(all); }
    view.columns.forEach(function (c) {
      var th = el('th'), b = el('button', '', c + (sort === c ? (desc ? ' ↓' : ' ↑') : ''));
      th.setAttribute('aria-sort', sort === c ? (desc ? 'descending' : 'ascending') : 'none');
      b.type = 'button'; b.onclick = function () { desc = sort === c && !desc; sort = c; loadRows(); }; th.appendChild(b); head.appendChild(th);
    });
    var h = el('thead'); h.appendChild(head); grid.appendChild(h);
    view.rows.forEach(function (r) {
      var tr = el('tr'); tr.dataset.id = r.id;
      if (table.editable) { var td = el('td', 'pick'), c = check('Pick this row'); c.checked = !!picked[r.id]; c.onchange = function () { picked[r.id] = c.checked; drawPicked(); }; td.appendChild(c); tr.appendChild(td); }
      r.values.forEach(function (v, i) {
        var td = el('td', 'cell'); show(td, v);
        if (table.editable) { td.tabIndex = 0; td.onclick = function () { edit(td, r, i); }; td.onkeydown = function (e) { if (e.target === td && e.key === 'Enter') { e.preventDefault(); edit(td, r, i); } }; }
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });
    grid.appendChild(body);
    $('count').textContent = view.total ? (at + 1) + ' to ' + (at + view.rows.length) + ' of ' + view.total : ($('search').value ? 'Nothing found.' : 'No rows yet.');
    $('prev').hidden = at === 0; $('next').hidden = at + view.rows.length >= view.total;
    drawPicked();
  }
  function check(label) { var c = el('input'); c.type = 'checkbox'; c.setAttribute('aria-label', label); return c; }
  function ids() { return Object.keys(picked).filter(function (k) { return picked[k]; }); }
  function drawPicked() { var n = ids().length, b = $('delrows'); b.hidden = !n; if (!b.dataset.sure) b.textContent = 'Delete ' + n + (n === 1 ? ' row' : ' rows'); }

  function edit(td, r, i) {
    if (td.querySelector('textarea')) return;
    var old = r.values[i], t = el('textarea'), done = false; t.value = old === null ? '' : String(old); t.rows = Math.min(8, t.value.split('\n').length);
    t.setAttribute('aria-label', view.columns[i]);
    td.textContent = ''; td.appendChild(t); t.focus(); t.select();
    function close(save) {
      if (done) return; done = true;
      var value = t.value === '' ? null : t.value;
      if (!save || value === (old === null ? null : String(old))) { show(td, old); if (!save) td.focus(); return; }
      show(td, value);
      var row = {}; row[view.columns[i]] = value;
      change({ action: 'edit-row', table: table.name, id: r.id, row: row }, 'Saved.').catch(function (e) { show(td, old); fail(e); });
    }
    t.onkeydown = function (e) { if (e.key === 'Escape') close(false); else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); close(true); } };
    t.onblur = function () { close(true); };
  }

  $('newdb').onsubmit = function (e) { e.preventDefault(); send({ action: 'create', db: $('newdbname').value }).then(function (j) { db = { name: j.result.name }; table = null; fresh(); $('newdbname').value = ''; take(j); status('Made ' + j.result.name + '. Now give it a table.', 'ok'); $('tname').focus(); }).catch(fail); };
  $('newtable').onsubmit = function (e) {
    e.preventDefault();
    var name = $('tname').value.trim(), cols = $('tcols').value.split(',').map(function (c) { return c.trim(); }).filter(Boolean).map(function (c) {
      var m = /^(.+?)\s+(text|number|integer|real|date|time|yesno|boolean|money)$/i.exec(c); return m ? { name: m[1], type: m[2] } : { name: c, type: 'text' };
    });
    var was = table; table = { name: name };
    change({ action: 'create-table', table: name, columns: cols }, 'Made the table ' + name + '.').then(function () { $('tname').value = $('tcols').value = ''; $('newtable').hidden = true; }).catch(function (x) { table = was; fail(x); });
  };
  $('newcol').onsubmit = function (e) { e.preventDefault(); change({ action: 'add-column', table: table.name, column: $('colname').value, type: $('coltype').value }, 'Added the column.').then(function () { $('colname').value = ''; }).catch(fail); };
  $('addrow').onclick = function () {
    $('search').value = ''; sort = ''; at = Math.floor(table.rows / PAGE) * PAGE;
    change({ action: 'add-row', table: table.name, row: {} }, 'Added a row. Click a cell to fill it in.').then(function () { return loadRows(); }).then(function () { var last = $('grid').querySelector('tbody tr:last-child'); if (last) last.scrollIntoView({ block: 'nearest' }); }).catch(fail);
  };
  $('delrows').onclick = function () { sure(this, function () { var list = ids(); change({ action: 'delete-rows', table: table.name, ids: list }, 'Deleted ' + list.length + '. Undo brings them back.').then(function () { picked = {}; drawPicked(); }).catch(fail); }); };
  $('droptable').onclick = function () { sure(this, function () { change({ action: 'drop-table', table: table.name }, 'Deleted the table. Undo brings it back.').then(fresh).catch(fail); }); };
  $('deldb').onclick = function () { sure(this, function () { change({ action: 'delete' }, 'Deleted. You can bring it back on the left.').catch(fail); }); };
  $('undo').onclick = function () { picked = {}; change({ action: 'undo' }, 'Undone.').catch(fail); };
  $('redo').onclick = function () { picked = {}; change({ action: 'redo' }, 'Redone.').catch(fail); };
  $('prev').onclick = function () { at = Math.max(0, at - PAGE); loadRows(); };
  $('next').onclick = function () { at += PAGE; loadRows(); };
  var typing; $('search').oninput = function () { clearTimeout(typing); typing = setTimeout(function () { at = 0; loadRows(); }, 200); };

  $('importhere').onclick = function () { csvInto = table.name; $('csvfile').click(); };
  $('importnew').onclick = function () { csvInto = null; $('csvfile').click(); };
  $('csvfile').onchange = function () {
    var f = this.files[0]; this.value = ''; if (!f) return;
    var into = csvInto || $('tname').value.trim() || f.name.replace(/\.[^.]*$/, '');
    status('Importing ' + f.name + '...');
    f.text().then(function (text) { var was = table; table = { name: into }; return change({ action: 'import', table: into, csv: text }, 'Imported.').then(function (r) { status('Imported ' + r.rows + ' rows into ' + into + '.', 'ok'); $('newtable').hidden = true; }, function (e) { table = was; throw e; }); }).catch(fail);
  };
  $('openfile').onclick = function () { $('dbfile').click(); };
  $('dbfile').onchange = function () {
    var f = this.files[0]; this.value = ''; if (!f) return;
    if (f.size > 512 * 1024 * 1024) { status('That file is too big (512 MB at most).', 'bad'); return; }
    var name = f.name.replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^[-_]+/, '').slice(0, 40) || 'opened';
    status('Opening ' + f.name + '...');
    fetch('/api/databases/file?' + q({ db: name }), { method: 'POST', headers: { 'X-NC-Upload': '1', 'Content-Type': 'application/octet-stream' }, body: f }).then(read)
      .then(function (j) { db = { name: j.result.name }; table = null; fresh(); take(j); status('Opened a copy of ' + f.name + '. The file itself is not changed.', 'ok'); }).catch(fail);
  };

  function runSql() {
    var sql = $('sql').value.trim(); if (!sql) return;
    var reads = /^\s*(select|values|explain|with)\b/i.test(sql) && !/\b(insert|update|delete|replace)\b/i.test(sql.replace(/'(?:[^']|'')*'/g, ''));
    $('sqlnote').textContent = 'Running...';
    send({ action: reads ? 'query' : 'change', db: db.name, sql: sql }).then(function (j) {
      var r = j.result, grid = $('sqlgrid'); grid.textContent = '';
      if (!reads) take(j);
      $('sqlout').hidden = !r.columns.length;
      if (r.columns.length) {
        var tr = el('tr'); r.columns.forEach(function (c) { tr.appendChild(el('th', '', c)); }); var h = el('thead'); h.appendChild(tr); grid.appendChild(h);
        var body = el('tbody'); r.rows.forEach(function (row) { var line = el('tr'); row.forEach(function (v) { var td = el('td'); show(td, v); line.appendChild(td); }); body.appendChild(line); }); grid.appendChild(body);
      }
      $('sqlnote').textContent = reads ? (r.more ? 'The first ' + r.rows.length + ' rows.' : r.rows.length + (r.rows.length === 1 ? ' row.' : ' rows.')) : 'Done. Rows changed: ' + r.changes + '. Undo takes it back.';
      $('sqlnote').className = 'note nc-dim';
    }).catch(function (e) { $('sqlnote').textContent = e.message; $('sqlnote').className = 'note bad'; });
  }
  $('runsql').onclick = runSql;
  $('sql').onkeydown = function (e) { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); runSql(); } };

  fetch('/api/databases').then(read).then(take).catch(fail);
})();
</script>
</body>
</html>`;
