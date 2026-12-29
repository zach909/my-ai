/**
 * The Binary editor (/binary): any file on this computer as hex and as text.
 *
 * It opens read-only. Edit lets the person type, but only in this page: the file changes when they look the changes over
 * and press Save. Only the part of the file on the screen is loaded, so a file of many GB opens at once. What the person
 * typed is a list of pieces (a stretch of the file, or new bytes), sent as changes to interface/workbench/binary-files.ts.
 * Everything from a file or a folder is set as text, never as markup.
 */
export const BINARY_PAGE = String.raw`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Binary editor</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; min-height:100vh; background:#0e0e0e; color:#f0f0f0; }
  main { position:relative; z-index:2; max-width:1280px; margin:0 auto; padding:24px 16px 60px; display:grid; gap:14px; grid-template-columns:280px minmax(0,1fr); align-items:start; }
  header { grid-column:1/-1; display:flex; align-items:center; gap:14px; padding:0 8px; }
  h1 { font-size:22px; margin:0; } h2 { font-size:17px; margin:0; overflow-wrap:anywhere; }
  a.nc-btn { text-decoration:none; display:inline-flex; align-items:center; justify-content:center; }
  .panel { padding:18px; border-radius:32px; display:grid; grid-template-columns:minmax(0,1fr); gap:12px; min-width:0; }
  .main { display:grid; grid-template-columns:minmax(0,1fr); gap:14px; min-width:0; }
  .line { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
  .grow { flex:1 1 120px; min-width:0; }
  .note { font-size:13px; line-height:1.5; overflow-wrap:anywhere; }
  .nc-btn { padding:7px 14px; font-size:14px; } .nc-input { padding:8px 14px; font-size:14px; box-sizing:border-box; }
  .nc-btn.on { background:rgba(185,185,185,.28); border-color:rgba(185,185,185,.7); }
  .list { display:grid; grid-template-columns:minmax(0,1fr); gap:6px; } .list .nc-btn { text-align:left; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  #entries { max-height:52vh; overflow:auto; padding:3px; }
  #entries .nc-btn { backdrop-filter:none; -webkit-backdrop-filter:none; font-weight:400; } #entries .folder { font-weight:700; }
  #view { position:relative; height:min(56vh,600px); overflow:auto; border-radius:24px; border:1px solid rgba(235,235,235,.2); background:rgba(10,10,10,.8); }
  #view:focus-within { border-color:rgba(185,185,185,.6); }
  #sheet { position:sticky; top:0; overflow:hidden; width:max-content; min-width:100%; cursor:text; }
  .row { height:24px; line-height:24px; white-space:pre; font:13px/24px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; padding:0 14px; user-select:none; -webkit-user-select:none; }
  .off { color:rgba(240,240,240,.38); margin-right:14px; }
  .h { display:inline-block; padding:0 .3em; } .h.mid { margin-left:.7em; } .t { display:inline-block; width:1ch; text-align:center; } .t.first { margin-left:14px; }
  .z { color:rgba(240,240,240,.34); } .new { color:#8fe3a8; font-weight:700; }
  .sel { background:rgba(185,185,185,.32); } .cur { box-shadow:inset 0 0 0 1px rgba(240,240,240,.55); border-radius:4px; } .cur.here { background:#d8d8d8; color:#0e0e0e; }
  .cur.half { background:linear-gradient(90deg, transparent 50%, #d8d8d8 50%); color:#f0f0f0; }
  #keys { position:absolute; left:0; top:0; width:1px; height:1px; opacity:0; border:0; padding:0; resize:none; }
  dl { display:grid; grid-template-columns:repeat(auto-fill, minmax(170px, 1fr)); gap:6px 14px; margin:0; font-size:13px; }
  dl div { display:flex; gap:8px; min-width:0; } dt { color:rgba(240,240,240,.55); flex:none; } dd { margin:0; font-family:ui-monospace,monospace; overflow-wrap:anywhere; }
  #changes { max-height:40vh; overflow:auto; white-space:pre-wrap; font:13px/1.7 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; overflow-wrap:anywhere; }
  #status { font-size:14px; flex:1; } .bad { color:#ff9aa8; } .ok { color:#8fe3a8; }
  [hidden] { display:none !important; }
  @media (max-width: 760px) { main { grid-template-columns:minmax(0,1fr); padding:14px 10px 40px; } #entries { max-height:30vh; } #find, #go { flex:1 1 100%; } #needle { flex-basis:100%; } #where { width:100%; } .row { font-size:11px; padding:0 10px; } .off { margin-right:8px; } .t.first { margin-left:8px; } }
</style>
</head>
<body class="nc-soft">
<main>
  <header><a class="nc-btn" href="/">Chat</a><h1>Binary editor</h1><div id="status" class="nc-dim" role="status"></div></header>
  <section class="nc-glass panel" aria-label="Open a file">
    <form id="open" class="line"><input class="nc-input grow" id="path" placeholder="/home/you/file.bin" aria-label="Path of a file or folder" spellcheck="false" autocapitalize="off" autocomplete="off"><button class="nc-btn primary">Open</button></form>
    <div class="line"><button class="nc-btn" id="up" type="button">Up</button><div id="folder" class="nc-dim note grow"></div></div>
    <div id="entries" class="list"></div>
    <div class="nc-dim note">A file opens read-only. Nothing on the disk changes until you press Edit, look your changes over and save them.</div>
  </section>
  <div class="main" id="main" hidden>
    <section class="nc-glass panel" aria-label="The file">
      <div class="line"><h2 id="name" class="grow"></h2><button class="nc-btn" id="edit" aria-pressed="false">Edit</button><button class="nc-btn" id="insert" aria-pressed="false">Insert</button><button class="nc-btn primary" id="review">Look over and save</button><button class="nc-btn" id="undosave">Undo last save</button></div>
      <div id="about" class="nc-dim note"></div>
      <div class="line">
        <form id="find" class="line grow"><input class="nc-input grow" id="needle" placeholder="Find" aria-label="Find" spellcheck="false" autocapitalize="off" autocomplete="off"><button class="nc-btn" type="button" id="kind" aria-label="Find text or hex">Text</button><button class="nc-btn" type="button" id="prev">Previous</button><button class="nc-btn">Next</button></form>
        <form id="go" class="line"><input class="nc-input" id="where" size="12" placeholder="Go to 0x1F0" aria-label="Go to byte, as a number or 0x and hex" spellcheck="false" autocomplete="off"></form>
      </div>
      <div id="view"><div id="space"><div id="sheet"><textarea id="keys" aria-label="The bytes. Arrow keys move, Tab goes from hex to text." spellcheck="false" autocapitalize="off" autocomplete="off"></textarea><div id="rows" aria-hidden="true"></div></div></div></div>
      <div class="line"><div id="place" class="nc-dim note grow" aria-live="polite"></div><button class="nc-btn" id="endian">Little endian</button></div>
      <dl id="values"></dl>
    </section>
    <section class="nc-glass panel" id="check" hidden aria-label="Your changes">
      <h2 id="checktitle"></h2>
      <div id="changes"></div>
      <div class="line"><button class="nc-btn primary" id="save"></button><button class="nc-btn" id="back">Keep editing</button><button class="nc-btn" id="drop">Throw the changes away</button></div>
      <form id="copy" class="line"><input class="nc-input grow" id="copyto" aria-label="Path of the copy" spellcheck="false" autocomplete="off"><button class="nc-btn">Save as a copy</button></form>
    </section>
  </div>
</main>
<script>
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var ROW = 24, CHUNK = 65536, KEPT = 256, TALL = 4000000, MAX_COPY = 1048576;
  /** The open file, and what the person made of it: pieces { f: byte on the disk, n } or { b: new bytes, n }. */
  var file = null, pieces = [], starts = [], size = 0, past = [], future = [];
  var cur = 0, anchor = null, half = false, side = 'hex', editing = false, inserting = false, little = true, asText = true, busy = false;
  var cache = new Map(), top = 0, per = 16, set = -1, folder = null, queued = false;

  function status(t, kind) { $('status').textContent = t || ''; $('status').className = kind || 'nc-dim'; }
  function fail(e) { status(e.message, 'bad'); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function read(r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j && j.error || 'HTTP ' + r.status); return j; }); }
  function get(address) { return fetch(address).then(read); }
  function send(body) { return fetch('/api/binary', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(read); }
  function hex(n, w) { return n.toString(16).toUpperCase().padStart(w || 2, '0'); }
  function many(n, what) { return n.toLocaleString() + ' ' + what + (n === 1 ? '' : 's'); }
  function human(n) { var u = ['bytes', 'KB', 'MB', 'GB', 'TB'], i = 0; while (n >= 1024 && i < 4) { n /= 1024; i++; } return (i ? n.toFixed(1) : n) + ' ' + u[i]; }
  function toBase64(bytes) { var s = ''; for (var i = 0; i < bytes.length; i += 32768) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768)); return btoa(s); }
  function fromBase64(t) { var s = atob(t), out = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }
  function fromHex(t) {
    var s = t.replace(/0x/gi, '').replace(/[\s,;:]+/g, '');
    if (!s || s.length % 2 || /[^0-9a-f]/i.test(s)) return null;
    var out = new Uint8Array(s.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16);
    return out;
  }

  // ── bytes ──
  function chunk(i) {
    var have = cache.get(i);
    if (have) { cache.delete(i); cache.set(i, have); return have; }
    var of = file, holder = { data: null, coming: null };
    holder.coming = get('/api/binary/read?path=' + encodeURIComponent(of.path) + '&stamp=' + encodeURIComponent(of.stamp) + '&at=' + i * CHUNK + '&length=' + CHUNK)
      .then(function (j) { holder.data = fromBase64(j.data); if (of === file) draw(); }, function (e) { if (of === file) fail(e); });
    cache.set(i, holder);
    if (cache.size > KEPT) cache.delete(cache.keys().next().value);
    return holder;
  }
  /** A byte of the file on the disk, or null while it is being loaded. */
  function onDisk(at) { var c = chunk(Math.floor(at / CHUNK)); return c.data ? c.data[at % CHUNK] : null; }
  function pieceAt(at) { var lo = 0, hi = pieces.length - 1; while (lo < hi) { var m = (lo + hi + 1) >> 1; if (starts[m] <= at) lo = m; else hi = m - 1; } return lo; }
  function byteAt(at) { var i = pieceAt(at), p = pieces[i]; return p.b ? p.b[at - starts[i]] : onDisk(p.f + at - starts[i]); }
  function isNew(at) { return !!pieces[pieceAt(at)].b; }
  /** Bytes a to b as they are now, or null when some are still being loaded. */
  function bytes(a, b) { var out = new Uint8Array(b - a), whole = true; for (var i = a; i < b; i++) { var v = byteAt(i); if (v === null) whole = false; else out[i - a] = v; } return whole ? out : null; }
  function setPieces(next) { pieces = next; starts = []; size = 0; pieces.forEach(function (p) { starts.push(size); size += p.n; }); }
  /** Takes "gone" bytes away at a place and puts new ones there. "joined": part of the step before, for undo. */
  function splice(at, gone, fresh, joined) {
    if (!joined) { past.push({ pieces: pieces, cur: cur }); if (past.length > 2000) past.shift(); }
    future = [];
    var out = [], put = function () { if (fresh && fresh.length) add({ b: fresh, n: fresh.length }); fresh = null; };
    var add = function (p) {
      var last = out[out.length - 1];
      if (last && last.b && p.b) { var both = new Uint8Array(last.n + p.n); both.set(last.b); both.set(p.b, last.n); out[out.length - 1] = { b: both, n: both.length }; } else out.push(p);
    };
    pieces.forEach(function (p, i) {
      var from = starts[i], a = Math.max(0, Math.min(p.n, at - from)), b = Math.max(0, Math.min(p.n, at + gone - from));
      if (a > 0) add(p.b ? { b: p.b.subarray(0, a), n: a } : { f: p.f, n: a });
      if (from + p.n > at) put();
      if (b < p.n) add(p.b ? { b: p.b.subarray(b), n: p.n - b } : { f: p.f + b, n: p.n - b });
    });
    put();
    setPieces(out);
  }
  /** What differs from the file on the disk: { at, remove, add }, places as on the disk. */
  function changes() {
    var out = [], at = 0, fresh = null;
    var flush = function (to) {
      if (to > at || fresh) {
        var add = fresh || new Uint8Array(0), same = add.length === to - at;
        for (var i = 0; same && i < add.length; i++) { var c = cache.get(Math.floor((at + i) / CHUNK)); same = !!(c && c.data && c.data[(at + i) % CHUNK] === add[i]); }
        if (!same) out.push({ at: at, remove: to - at, add: add });
      }
      fresh = null;
    };
    pieces.forEach(function (p) { if (p.b) { fresh = p.b; return; } flush(p.f); at = p.f + p.n; });
    flush(file.size);
    return out;
  }
  function packed(list) { return list.map(function (c) { return { at: c.at, remove: c.remove, add: toBase64(c.add) }; }); }
  function dirty() { return !!file && (pieces.length > 1 || size !== file.size || !!(pieces[0] && pieces[0].b)); }

  // ── drawing ──
  function rows() { return Math.floor(size / per) + 1; }
  function fit() { return Math.max(1, Math.floor($('view').clientHeight / ROW)); }
  /** A file too long for a scroll bar of one line each: the bar then stands for the place in the whole file. */
  function squeezed() { return rows() * ROW > TALL; }
  function lowest() { return Math.max(0, rows() - fit()); }
  function scrollTo(row) {
    row = Math.max(0, Math.min(lowest(), row)); top = row;
    var v = $('view'); v.scrollTop = squeezed() ? Math.round(row / lowest() * (v.scrollHeight - v.clientHeight)) : row * ROW; set = v.scrollTop;
    draw();
  }
  function show(at) { var r = Math.floor(at / per); if (r < top) scrollTo(r); else if (r >= top + fit()) scrollTo(r - fit() + 1); else draw(); }
  function layout() {
    var wide = $('view').clientWidth >= 640 ? 16 : 8;
    if (wide !== per) { top = Math.floor(top * per / wide); per = wide; }
    $('space').style.height = Math.min(TALL, Math.max(rows() * ROW, $('view').clientHeight)) + 'px';
    $('sheet').style.height = $('view').clientHeight + 'px';
    top = Math.min(top, lowest());
  }
  function draw() { if (!queued) { queued = true; requestAnimationFrame(function () { queued = false; paint(); }); } }
  function chosen() { return anchor === null ? null : [Math.min(anchor, cur), Math.min(size, Math.max(anchor, cur) + 1)]; }
  function paint() {
    if (!file) return;
    var v = $('view'), shift = squeezed() ? 0 : -(v.scrollTop % ROW), n = fit() + 2, sel = chosen(), w = Math.max(8, hex(size, 1).length), box = document.createDocumentFragment();
    for (var r = top; r < Math.min(rows(), top + n); r++) {
      var line = el('div', 'row'), text = [];
      line.appendChild(el('span', 'off', hex(r * per, w)));
      for (var i = 0; i < per; i++) {
        var at = r * per + i, there = at < size, b = there ? byteAt(at) : null, cls = '';
        if (there && isNew(at)) cls = ' new'; else if (b === 0) cls = ' z';
        if (sel && at >= sel[0] && at < sel[1]) cls += ' sel';
        var h = el('span', 'h' + (i === 8 ? ' mid' : '') + cls, there ? b === null ? '··' : hex(b) : '  ');
        var t = el('span', 't' + (i ? '' : ' first') + cls, there ? b === null ? ' ' : b > 31 && b < 127 ? String.fromCharCode(b) : '.' : ' ');
        if (at === cur) { h.className += ' cur' + (side === 'hex' ? half ? ' half' : ' here' : ''); t.className += ' cur' + (side === 'text' ? ' here' : ''); }
        if (at <= size) { h.dataset.at = t.dataset.at = at; h.dataset.side = 'hex'; t.dataset.side = 'text'; }
        line.appendChild(h); text.push(t);
      }
      text.forEach(function (t) { line.appendChild(t); });
      box.appendChild(line);
    }
    $('rows').replaceChildren(box);
    $('rows').style.transform = 'translateY(' + shift + 'px)';
    values(); buttons();
  }
  function buttons() {
    var d = dirty();
    $('name').textContent = file.name + (d ? ' (not saved)' : '');
    $('about').textContent = file.path + ' · ' + human(size) + (size >= 1024 ? ' (' + many(size, 'byte') + ')' : '') + (file.writable ? '' : ' · Your user may only read this file. You can save a changed copy.');
    $('edit').textContent = editing ? 'Editing' : 'Edit'; $('edit').classList.toggle('on', editing); $('edit').setAttribute('aria-pressed', String(editing)); $('edit').disabled = busy;
    $('insert').hidden = !editing; $('insert').textContent = inserting ? 'Insert' : 'Overwrite'; $('insert').setAttribute('aria-pressed', String(inserting)); $('insert').classList.toggle('on', inserting);
    $('review').hidden = !editing && !d; $('review').disabled = !d || busy;
    $('undosave').hidden = !file.undo; $('undosave').disabled = d || busy;
    $('save').disabled = busy || !file.writable;
  }
  function values() {
    var sel = chosen(), n = Math.min(8, size - cur), raw = n > 0 ? bytes(cur, cur + n) : new Uint8Array(0), out = [];
    $('place').textContent = 'Byte ' + cur.toLocaleString() + ' (0x' + hex(cur, 1) + ')' + (cur === size ? ', the end' : '') + (sel ? ' · ' + many(sel[1] - sel[0], 'byte') + ' selected' : '');
    $('endian').textContent = little ? 'Little endian' : 'Big endian';
    if (raw && raw.length) {
      var d = new DataView(raw.buffer), one = function (label, need, fn) { if (raw.length >= need) out.push([label, String(fn())]); };
      one('Bits', 1, function () { return raw[0].toString(2).padStart(8, '0'); });
      one('8-bit', 1, function () { return d.getUint8(0) + ' / ' + d.getInt8(0); });
      one('16-bit', 2, function () { return d.getUint16(0, little) + ' / ' + d.getInt16(0, little); });
      one('32-bit', 4, function () { return d.getUint32(0, little) + ' / ' + d.getInt32(0, little); });
      one('64-bit', 8, function () { return d.getBigUint64(0, little) + ' / ' + d.getBigInt64(0, little); });
      one('Float', 4, function () { return Number(d.getFloat32(0, little).toPrecision(7)); });
      one('Double', 8, function () { return d.getFloat64(0, little); });
      one('UTF-8', 1, function () { return Array.from(new TextDecoder().decode(raw))[0]; });
    }
    $('values').replaceChildren.apply($('values'), out.map(function (v) { var row = el('div'); row.appendChild(el('dt', '', v[0])); row.appendChild(el('dd', '', v[1])); return row; }));
  }

  // ── moving and typing ──
  function move(to, extend) {
    to = Math.max(0, Math.min(size, to));
    if (extend) { if (anchor === null) anchor = Math.min(cur, Math.max(0, size - 1)); } else anchor = null;
    cur = to; half = false; show(cur);
  }
  function changed(at) { anchor = null; cur = Math.max(0, Math.min(size, at)); $('check').hidden = true; layout(); show(cur); }
  function may() { if (busy) return false; if (editing) return true; status('This is read-only. Press Edit to change it.'); return false; }
  /** Puts bytes at the cursor: over what is there, or in between when inserting. */
  function put(fresh) {
    if (!fresh.length) return;
    var sel = chosen(), at = sel ? sel[0] : cur;
    half = false;
    splice(at, inserting ? sel ? sel[1] - sel[0] : 0 : Math.min(fresh.length, size - at), fresh);
    changed(at + fresh.length);
  }
  function digit(v) {
    if (half && cur < size) { var was = byteAt(cur); if (was === null) return; splice(cur, 1, new Uint8Array([was & 240 | v]), true); half = false; changed(cur + 1); return; }
    var sel = chosen(), at = sel ? sel[0] : cur;
    if (inserting || at === size) splice(at, inserting && sel ? sel[1] - sel[0] : 0, new Uint8Array([v << 4]));
    else { var old = byteAt(at); if (old === null) return; splice(at, 1, new Uint8Array([old & 15 | v << 4])); }
    changed(at); half = true; draw();
  }
  function erase(before) {
    var sel = chosen();
    if (!inserting) { if (before) move(cur - 1); else status('Press Overwrite to change it to Insert. Then bytes can be taken out.'); return; }
    if (sel) { splice(sel[0], sel[1] - sel[0], null); half = false; changed(sel[0]); return; }
    var at = before && !half ? cur - 1 : cur;
    if (at < 0 || at >= size) return;
    splice(at, 1, null); half = false; changed(at);
  }
  function step(from, to) { var s = from.pop(); if (!s) return; to.push({ pieces: pieces, cur: cur }); setPieces(s.pieces); half = false; changed(s.cur); }
  var keys = $('keys');
  function copyOut() {
    var sel = chosen() || [cur, Math.min(size, cur + 1)];
    if (sel[1] - sel[0] > MAX_COPY) { status('That is too much to copy at once (1 MB at most).', 'bad'); return; }
    var b = bytes(sel[0], sel[1]);
    if (!b) { status('Still loading that part. Copy again in a moment.'); return; }
    // The browser copies what is selected in the hidden box, so no permission is asked.
    keys.value = side === 'hex' ? Array.from(b, function (x) { return hex(x); }).join(' ') : new TextDecoder().decode(b);
    keys.select();
    setTimeout(function () { keys.value = ''; }, 0);
    status('Copied ' + many(b.length, 'byte') + (side === 'hex' ? ' as hex.' : ' as text.'), 'ok');
  }
  keys.addEventListener('keydown', function (e) {
    if (!file || e.isComposing) return;
    var k = e.key, ctrl = e.ctrlKey || e.metaKey, page = fit() - 1, used = true;
    if (ctrl) {
      var c = k.toLowerCase();
      if (c === 'c') { copyOut(); return; }
      if (c === 'v') return;
      if (c === 'z' && !e.shiftKey) { if (may()) step(past, future); }
      else if (c === 'y' || c === 'z') { if (may()) step(future, past); }
      else if (c === 'a') { anchor = 0; cur = Math.max(0, size - 1); half = false; draw(); }
      else if (c === 's') { if (dirty()) review(); }
      else if (c === 'f') $('needle').focus();
      else if (c === 'g') $('where').focus();
      else if (k === 'Home') move(0, e.shiftKey);
      else if (k === 'End') move(size, e.shiftKey);
      else used = false;
    }
    else if (e.altKey) used = false;
    else if (k === 'ArrowLeft') move(cur - 1, e.shiftKey);
    else if (k === 'ArrowRight') move(cur + 1, e.shiftKey);
    else if (k === 'ArrowUp') move(cur >= per ? cur - per : cur, e.shiftKey);
    else if (k === 'ArrowDown') move(cur + per, e.shiftKey);
    else if (k === 'PageUp') move(cur - page * per, e.shiftKey);
    else if (k === 'PageDown') move(cur + page * per, e.shiftKey);
    else if (k === 'Home') move(cur - cur % per, e.shiftKey);
    else if (k === 'End') move(cur - cur % per + per - 1, e.shiftKey);
    // Tab goes from hex to text and then on, so a keyboard is never caught here.
    else if (k === 'Tab' && !e.shiftKey && side === 'hex') { side = 'text'; half = false; draw(); }
    else if (k === 'Tab' && e.shiftKey && side === 'text') { side = 'hex'; draw(); }
    else if (k === 'Insert') { if (may()) { inserting = !inserting; draw(); } }
    else if (k === 'Backspace' || k === 'Delete') { if (may()) erase(k === 'Backspace'); }
    else if (k === 'Escape') { anchor = null; half = false; draw(); }
    else used = false;
    if (used) e.preventDefault();
  });
  function typed() {
    var t = keys.value; keys.value = '';
    if (!t || !file || !may()) return;
    if (side === 'text') { put(new TextEncoder().encode(t)); return; }
    Array.from(t).forEach(function (c) { if (/[0-9a-f]/i.test(c)) digit(parseInt(c, 16)); });
  }
  keys.addEventListener('input', function (e) { if (!e.isComposing) typed(); });
  keys.addEventListener('compositionend', typed);
  keys.addEventListener('paste', function (e) {
    e.preventDefault();
    if (!file || !may()) return;
    var t = e.clipboardData.getData('text/plain'), b = side === 'hex' ? fromHex(t) : new TextEncoder().encode(t);
    if (!b) { status('That is not hex. Click in the text on the right to paste it as text.', 'bad'); return; }
    put(b);
  });

  var pressing = false;
  function pick(e, extend) {
    var t = e.target.closest ? e.target.closest('[data-at]') : null;
    if (!t) return false;
    if (!extend) side = t.dataset.side;
    if (extend && Number(t.dataset.at) === cur) return true;
    move(Number(t.dataset.at), extend); return true;
  }
  $('sheet').addEventListener('mousedown', function (e) { if (e.button) return; e.preventDefault(); keys.focus({ preventScroll: true }); pressing = pick(e, e.shiftKey); });
  $('sheet').addEventListener('mousemove', function (e) { if (pressing && e.buttons & 1) pick(e, true); });
  window.addEventListener('mouseup', function () { pressing = false; });
  $('view').addEventListener('scroll', function () {
    var v = $('view');
    if (!file) return;
    if (squeezed()) { if (Math.abs(v.scrollTop - set) >= 1) top = Math.round(v.scrollTop / (v.scrollHeight - v.clientHeight) * lowest()); set = v.scrollTop; }
    else top = Math.floor(v.scrollTop / ROW);
    draw();
  });
  $('view').addEventListener('wheel', function (e) {
    if (!file || !squeezed() || !e.deltaY || e.ctrlKey) return;
    e.preventDefault(); scrollTo(top + Math.sign(e.deltaY) * Math.max(1, Math.round(Math.abs(e.deltaY) / (e.deltaMode ? 1 : ROW))));
  }, { passive: false });
  window.addEventListener('resize', function () { if (file) { layout(); draw(); } });

  // ── opening ──
  function list(where) {
    return get('/api/binary?folder=' + encodeURIComponent(where)).then(function (j) {
      folder = j;
      $('folder').textContent = j.path; $('up').disabled = !j.up;
      var box = $('entries'); box.textContent = ''; box.scrollTop = 0;
      if (!j.entries.length) box.appendChild(el('div', 'nc-dim note', 'This folder is empty.'));
      j.entries.forEach(function (f) {
        var b = el('button', 'nc-btn' + (f.folder ? ' folder' : ''), f.name + (f.folder ? '/' : '')); b.type = 'button'; b.title = f.folder ? f.path : f.path + ', ' + human(f.size);
        b.onclick = function () { (f.folder ? list(f.path) : open(f.path)).catch(fail); };
        box.appendChild(b);
      });
      if (j.more) box.appendChild(el('div', 'nc-dim note', 'And ' + many(j.more, 'more file') + '. Write the path to open one of them.'));
      mark();
    });
  }
  function mark() { Array.prototype.forEach.call($('entries').children, function (b, i) { var f = folder.entries[i]; b.classList.toggle('on', !!(f && file && f.path === file.path)); }); }
  /** Starts from the file as it is on the disk. "stay": the same file, so the place on the screen stays. */
  function take(info, stay) {
    file = info; cache = new Map(); past = []; future = []; half = false; anchor = null; busy = false;
    setPieces(info.size ? [{ f: 0, n: info.size }] : []);
    if (!stay) { cur = 0; top = 0; editing = false; inserting = false; $('path').value = info.path; $('copyto').value = info.path + '.copy'; }
    cur = Math.min(cur, size);
    $('main').hidden = false; $('check').hidden = true;
    layout(); scrollTo(top); if (folder) mark();
  }
  function open(where) {
    if (dirty()) { status('Save your changes or throw them away first.', 'bad'); review(); return Promise.resolve(); }
    return get('/api/binary?path=' + encodeURIComponent(where)).then(function (j) { take(j); status(''); keys.focus({ preventScroll: true }); });
  }
  $('open').onsubmit = function (e) {
    e.preventDefault();
    var where = $('path').value;
    open(where).catch(function (err) { if (!/folder/.test(err.message)) throw err; return list(where).then(function () { status(''); }); }).catch(fail);
  };
  $('up').onclick = function () { if (folder && folder.up) list(folder.up).catch(fail); };

  // ── finding ──
  function find(back) {
    var t = $('needle').value, b = asText ? new TextEncoder().encode(t) : fromHex(t), of = file;
    if (!t) { $('needle').focus(); return; }
    if (!b) { status('Hex is pairs of 0-9 and A-F, like 7F 45 4C 46.', 'bad'); return; }
    var sel = chosen(), here = sel ? sel[0] : cur, seen = pieces;
    status('Looking...');
    send({ action: 'find', path: file.path, stamp: file.stamp, changes: packed(changes()), find: toBase64(b), from: back ? here - 1 : sel ? here + 1 : here, back: back }).then(function (j) {
      if (of !== file || seen !== pieces) { status(''); return; }
      if (j.at === null) { status('Not in this file.'); return; }
      status(back ? j.at >= here ? 'Found, from the end again.' : 'Found.' : j.at < here ? 'Found, from the start again.' : 'Found.', 'ok');
      anchor = j.at; cur = j.at + b.length - 1; half = false;
      var r = Math.floor(j.at / per); if (r < top || r >= top + fit()) scrollTo(r - Math.floor(fit() / 3)); else draw();
    }).catch(fail);
  }
  $('find').onsubmit = function (e) { e.preventDefault(); find(false); };
  $('prev').onclick = function () { find(true); };
  $('kind').onclick = function () { asText = !asText; $('kind').textContent = asText ? 'Text' : 'Hex'; $('needle').placeholder = asText ? 'Find' : 'Find 7F 45 4C 46'; };
  $('go').onsubmit = function (e) {
    e.preventDefault();
    var t = $('where').value.trim(), n = /^(0x[0-9a-f]+|\d+)$/i.test(t) ? Number(t) : NaN;
    if (!(n <= size)) { status(n > size ? 'The file is only ' + many(size, 'byte') + ' long.' : 'Write a number, like 496 or 0x1F0.', 'bad'); return; }
    status(''); anchor = null; half = false; cur = n; scrollTo(Math.floor(n / per) - Math.floor(fit() / 3)); keys.focus({ preventScroll: true });
  };
  $('endian').onclick = function () { little = !little; values(); };

  // ── editing and saving ──
  $('edit').onclick = function () { editing = !editing; half = false; status(editing ? 'You can type now. The file changes only when you save.' : dirty() ? 'Your changes are still here, not saved.' : ''); draw(); keys.focus({ preventScroll: true }); };
  $('insert').onclick = function () { inserting = !inserting; draw(); keys.focus({ preventScroll: true }); };
  function few(b, n) { var out = []; for (var i = 0; i < Math.min(n, 12); i++) out.push(b(i) === null ? '··' : hex(b(i))); return out.join(' ') + (n > 12 ? ' ...' : ''); }
  function review() {
    var all = changes(), box = $('changes');
    if (!all.length) { setPieces([{ f: 0, n: file.size }].filter(function (p) { return p.n; })); past = []; future = []; changed(cur); status('Everything is as it is on the disk. There is nothing to save.'); return; }
    box.textContent = '';
    var tell = function () {
      box.textContent = '';
      all.slice(0, 200).forEach(function (c) {
        var was = few(function (i) { return onDisk(c.at + i); }, c.remove), now = few(function (i) { return c.add[i]; }, c.add.length);
        box.appendChild(el('div', '', '0x' + hex(c.at, 1) + ':  ' + (!c.remove ? 'adds ' + many(c.add.length, 'byte') + ': ' + now : !c.add.length ? 'takes out ' + many(c.remove, 'byte') + ': ' + was : was + '  →  ' + now + (c.remove !== c.add.length ? '  (' + c.remove.toLocaleString() + ' bytes become ' + c.add.length.toLocaleString() + ')' : ''))));
      });
      if (all.length > 200) box.appendChild(el('div', 'nc-dim', 'And ' + many(all.length - 200, 'more change') + '.'));
    };
    tell();
    // The old bytes of a change off the screen may still have to be loaded.
    Promise.all(all.slice(0, 200).filter(function (c) { return c.remove; }).map(function (c) { return chunk(Math.floor(c.at / CHUNK)).coming; })).then(tell);
    $('checktitle').textContent = many(all.length, 'change') + ' to ' + file.name + (size === file.size ? '' : ', from ' + many(file.size, 'byte') + ' to ' + many(size, 'byte'));
    $('save').textContent = 'Save to ' + file.name;
    $('check').hidden = false; buttons(); $('check').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    (file.writable ? $('save') : $('copyto')).focus({ preventScroll: true });
  }
  function work(body, done) {
    busy = true; buttons(); status('Saving...');
    send(body).then(done).catch(function (e) { busy = false; buttons(); fail(e); });
  }
  $('review').onclick = review;
  $('back').onclick = function () { $('check').hidden = true; keys.focus({ preventScroll: true }); };
  $('drop').onclick = function () { take(file, true); status('Your changes are thrown away. The file was not touched.'); };
  $('save').onclick = function () { var all = changes(); work({ action: 'save', path: file.path, stamp: file.stamp, changes: packed(all) }, function (j) { take(j, true); status('Saved ' + many(all.length, 'change') + ' to ' + j.name + '.', 'ok'); }); };
  $('copy').onsubmit = function (e) { e.preventDefault(); work({ action: 'copy', path: file.path, stamp: file.stamp, changes: packed(changes()), to: $('copyto').value }, function (j) { take(j); status('Saved as ' + j.path + '. That copy is open now.', 'ok'); if (folder) return list(folder.path); }); };
  $('undosave').onclick = function () { work({ action: 'undo', path: file.path, stamp: file.stamp }, function (j) { take(j, true); status('The last save is taken back.', 'ok'); }); };
  window.addEventListener('beforeunload', function (e) { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

  var asked = new URLSearchParams(location.search).get('path');
  list('').then(function () { if (asked) return open(asked); }).catch(fail);
})();
</script>
</body>
</html>`;
