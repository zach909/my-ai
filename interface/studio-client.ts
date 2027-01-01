/**
 * The Studio in the page (docs/STUDIO.md): /studio.js and /studio.css, used beside the chat (studio-panel.ts) and on
 * /studio (studio-page.ts). This file is the shell: the list of pieces, opening and saving one, links between them, files
 * in and out. The eight editors are in studio-editors.ts, what a piece is in models && skills/core/studio-core.ts.
 *
 * ncStudio.mount(el, { ask, lastReply, open, address }) -> { open(name), wake(on), piece() }
 *
 * Saving goes by itself, half a second after the last change. A change made elsewhere (the AI, another window) shows
 * within a few seconds; when both changed the same piece at once, yours is kept beside it as a copy, so nothing is lost.
 * Everything from a piece is set as text, never as markup. No backtick and no "$" + "{" inside the scripts.
 */
import { studioCore } from '../models && skills/core/studio-core.js';
import { GLYPH_BASES } from './command-icons.js';
import { STUDIO_EDITORS_JS } from './studio-editors.js';
import { UPLOAD_HEADER } from './uploads.js';

/** A line drawing for each kind, in the style of command-icons.ts. */
const ICONS: Record<string, string[]> = {
  doc: GLYPH_BASES.doc,
  sheet: ['M4 4h16v16H4z', 'M4 9.3h16', 'M4 14.6h16', 'M10 4v16'],
  slides: ['M3 5h18v11H3z', 'M12 16v4', 'M8 20h8', 'M7.5 9h6', 'M7.5 12h4'],
  board: GLYPH_BASES.pencil,
  model: GLYPH_BASES.cube,
  calendar: ['M4 6h16v14H4z', 'M4 10.5h16', 'M8.5 3.5v4', 'M15.5 3.5v4', 'M8.5 15h2.5'],
  tasks: GLYPH_BASES.checklist,
  form: ['M5 3h14v18H5z', 'M8.5 8a1.2 1.2 0 1 0 0.01 0', 'M12.5 9.2h3.5', 'M8.5 14a1.2 1.2 0 1 0 0.01 0', 'M12.5 15.2h3.5'],
};

const SHELL = String.raw`
function h(tag, props) {
  var e = document.createElement(tag), p = props || {};
  Object.keys(p).forEach(function (k) {
    var v = p[k];
    if (v === undefined || v === null) return;
    if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'value' || k === 'checked' || k === 'selected' || k === 'disabled' || k === 'hidden') e[k] = v;
    else e.setAttribute(k, v);
  });
  (function add(list) { list.forEach(function (c) { if (Array.isArray(c)) add(c); else if (c !== null && c !== undefined && c !== false) e.append(c); }); })([].slice.call(arguments, 2));
  return e;
}
function s(tag, props, text) { var e = document.createElementNS('http://www.w3.org/2000/svg', tag), p = props || {}; Object.keys(p).forEach(function (k) { e.setAttribute(k, p[k]); }); if (text !== undefined) e.textContent = text; return e; }
function icon(kind) { var v = s('svg', { viewBox: '0 0 24 24', class: 'st-icon', 'aria-hidden': 'true' }); ICONS[kind].forEach(function (d) { v.appendChild(s('path', { d: d })); }); return v; }
function saveAs(blob, name) { var a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000); }

/** A small window over the Studio. Escape or a press beside it closes it. */
function pop(ctx, title, fill) {
  var from = document.activeElement, box = h('div', { class: 'st-pop', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabindex: '-1' }), back = h('div', { class: 'st-back', onclick: function (e) { if (e.target === back) close(); } }, box);
  function close() { back.remove(); if (from && from.isConnected) from.focus(); }
  back.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    if (e.key === 'Tab') { var all = [].slice.call(box.querySelectorAll('button, input, select')).filter(function (b) { return b.offsetParent; }), at = all.indexOf(document.activeElement); if (e.shiftKey ? at <= 0 : at === all.length - 1) { e.preventDefault(); (all[e.shiftKey ? all.length - 1 : 0] || box).focus(); } }
  });
  box.append(h('div', { class: 'st-tools' }, h('h3', { class: 'st-grow' }, title), h('button', { type: 'button', class: 'st-b', onclick: close }, 'Close')));
  fill(box, close);
  ctx.root.appendChild(back); box.focus();
  return close;
}
function choose(ctx, title, metas, none, on) {
  pop(ctx, title, function (box, close) {
    if (!metas.length) box.appendChild(h('p', { class: 'st-dim' }, none));
    metas.forEach(function (m) { box.appendChild(h('button', { type: 'button', class: 'st-item', onclick: function () { close(); on(m); } }, icon(m.kind), h('span', null, m.name))); });
  });
}
var FACTS = {
  tasks: [['percent', 'How much is done, in percent'], ['done', 'Tasks done'], ['open', 'Tasks still open'], ['total', 'All tasks']],
  calendar: [['next', 'What is on next'], ['nextdate', 'When that is'], ['days', 'Days until then']],
  doc: [['words', 'Words in it']], slides: [['total', 'How many slides']], board: [],
  model: [['width', 'Width (mm)'], ['depth', 'Depth (mm)'], ['height', 'Height (mm)'], ['volume', 'Volume (cm³)']],
  form: [['answers', 'How many answers']],
};
function said(name) { return /^[\p{L}_][\p{L}\p{N}_-]*$/u.test(name) ? name : "'" + name + "'"; }
/** Picks a value of another piece, or (whole) the piece itself. on(ask, whole) */
function pickLink(ctx, whole, on) {
  var metas = ctx.metas().filter(function (m) { return m.id !== ctx.piece().id && (whole || m.kind !== 'board'); });
  choose(ctx, 'Link to', metas, 'There is no other piece yet. Make a sheet, and its numbers can be used here.', function (m) {
    ctx.load(m.id).then(function (p) {
      pop(ctx, m.name, function (box, close) {
        if (whole) box.appendChild(h('button', { type: 'button', class: 'st-item', onclick: function () { close(); on(m.name, true); } }, icon(m.kind), h('span', null, 'Show all of it here')));
        var c = ctx.calc();
        function give(label, key) { box.appendChild(h('button', { type: 'button', class: 'st-item', onclick: function () { close(); on(said(m.name) + '!' + key, false); } }, h('span', { class: 'st-grow' }, label), h('b', null, c.look(said(m.name) + '!' + key)))); }
        if (m.kind === 'sheet') {
          var u = S.used(p.data.cells), t = h('table', { class: 'st-table st-pick' });
          box.appendChild(h('p', { class: 'st-dim' }, 'Press the cell to use. When it changes, it changes here too.'));
          for (var r = 0; r < Math.min(60, u.rows); r++) { var tr = h('tr'); for (var k = 0; k < u.cols; k++) (function (ref) { tr.appendChild(h('td', null, h('button', { type: 'button', 'aria-label': ref + ': ' + c.show(c.cell(p, ref)), onclick: function () { close(); on(said(m.name) + '!' + ref, false); } }, c.show(c.cell(p, ref)) || ' '))); })(S.refOf(k, r)); t.appendChild(tr); }
          box.appendChild(h('div', { class: 'st-scroll' }, t));
        } else FACTS[m.kind].forEach(function (f) { give(f[1], f[0]); });
        if (m.kind === 'form') p.data.questions.forEach(function (q, n) { give(q.q + (q.type === 'number' ? ' (average)' : ' (given most)'), 'Q' + (n + 1)); });
      });
    });
  });
}

window.ncStudio = { mount: function (root, o) {
  var metas = [], deleted = [], cache = {}, cur = null, can = {}, out = [], ed = null, calc = null, dirty = false, saving = null, timer = 0, poll = 0, awake = true, asText = false, loading = {}, toastTimer = 0, seq = 0;
  root.classList.add('st');
  var main = h('div', { class: 'st-main-box' }), note = h('div', { class: 'st-note', role: 'status', hidden: true });
  root.append(main, note);

  function say(t, press, label) {
    clearTimeout(toastTimer); note.textContent = ''; note.hidden = !t; if (!t) return;
    note.append(h('span', null, t)); if (press) note.append(h('button', { type: 'button', class: 'st-b', onclick: function () { note.hidden = true; press(); } }, label));
    toastTimer = setTimeout(function () { note.hidden = true; }, press ? 9000 : 5000);
  }
  async function ask(url, body) {
    var r = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), d = null;
    try { d = await r.json(); } catch (e) { /* not ours */ }
    if (!r.ok) { var err = new Error((d && d.error) || 'The app did not answer.'); err.status = r.status; err.current = d && d.current; throw err; }
    return d;
  }
  function told(e) { say(e.status ? e.message : 'NeuroClaw cannot be reached.'); }

  // ── pieces and links ──
  function meta(name) { name = name.toLowerCase(); return metas.find(function (m) { return m.name.toLowerCase() === name; }); }
  function find(name) {
    var m = meta(name); if (!m) return null;
    if (cur && m.id === cur.id) return cur;
    var had = cache[m.id];
    if (!had || had.rev !== m.rev) load(m.id).then(fresh, function () {});
    return had || null;
  }
  function load(id) {
    if (cur && id === cur.id) return Promise.resolve(cur);
    if (!loading[id]) loading[id] = ask('/api/studio/piece?id=' + id).then(function (d) { cache[id] = d.piece; delete loading[id]; var m = metas.find(function (x) { return x.id === id; }); if (m) { m.rev = d.piece.rev; m.name = d.piece.name; } return d.piece; }, function (e) { delete loading[id]; throw e; });
    return loading[id];
  }
  /** Something a link points at has come in or changed. */
  function fresh() { calc = null; if (ed && cur && !asText) ed.draw(); }
  var ctx = {
    root: root, data: function () { return cur.data; }, piece: function () { return cur; }, metas: function () { return metas; }, find: find, load: load, say: say,
    calc: function () { return calc || (calc = S.calc(find)); },
    quoted: function () { return said(cur.name); },
    open: function (name) { var m = meta(name); if (m) open(m.id); else say('There is no piece called ' + name + '.'); },
    change: function (data) { cur.data = S.clean(cur.kind, data); calc = null; dirty = true; seq++; status('Saving'); clearTimeout(timer); timer = setTimeout(save, 500); },
    act: function (body) { act(body); },
    make: function (kind, name, data) { make(kind, name, data); },
  };
  function status(t) { var e = main.querySelector('.st-status'); if (e) e.textContent = t; }

  function save() {
    clearTimeout(timer);
    if (saving) return saving.then(save);
    if (!dirty || !cur) return Promise.resolve();
    var p = cur, mine = seq;
    dirty = false;
    saving = ask('/api/studio', { action: 'save', id: p.id, rev: p.rev, data: p.data }).then(function (d) {
      took(d, p); if (cur === p && seq === mine) status('Saved');
    }, function (e) {
      if (e.status === 409 && e.current) {
        // Someone else was faster. Theirs stays, and mine is kept beside it.
        return ask('/api/studio', { action: 'make', kind: p.kind, name: p.name + ' (mine)', data: p.data }).then(function (d) {
          dirty = false; if (cur === p) { cur = e.current; calc = null; ed.draw(); }
          say('It was changed somewhere else at the same time. Yours is kept as ' + d.piece.name + '.', function () { open(d.piece.id); }, 'Open it'); return refresh();
        });
      }
      if (e.status === 400) { told(e); return; }
      dirty = true; status('Not saved yet'); timer = setTimeout(save, 3000);
    }).then(function () { saving = null; });
    return saving;
  }
  /** What the server says of the piece that is open, without touching what is being typed. */
  function took(d, p) { p.rev = d.piece.rev; p.by = d.piece.by; p.name = d.piece.name; var m = metas.find(function (x) { return x.id === p.id; }); if (m) { m.rev = p.rev; m.name = p.name; m.at = d.piece.at; } if (cur === p) { can = d.can; out = d.out; buttons(); } }
  async function act(body) {
    await save();
    if (!cur) return;
    try { var d = await ask('/api/studio', Object.assign({ id: cur.id }, body)); cur = d.piece; can = d.can; calc = null; asText = false; cache = {}; await refresh(); paint(); if (d.note) say(d.note); } catch (e) { told(e); }
  }
  async function make(kind, name, data) { await save(); try { show(await ask('/api/studio', { action: 'make', kind: kind, name: name || '', data: data })); await refresh(); } catch (e) { told(e); } }
  async function open(id) { await save(); try { show(await ask('/api/studio/piece?id=' + id)); } catch (e) { told(e); home(); } }
  function show(d) { leave(); cur = d.piece; can = d.can; out = d.out; calc = null; asText = false; dirty = false; if (!meta(cur.name)) metas.unshift({ id: cur.id, kind: cur.kind, name: cur.name, rev: cur.rev, at: cur.at }); paint(); if (o.address) history.replaceState(null, '', '#' + encodeURIComponent(cur.name)); if (d.note) say(d.note); }
  function leave() { if (ed && ed.stop) ed.stop(); ed = null; }

  /** Every few seconds: what others (the AI, another window) made or changed. */
  async function refresh() {
    var d; try { d = await ask('/api/studio'); } catch (e) { return; }
    var was = JSON.stringify(metas.map(function (m) { return [m.id, m.rev, m.name]; }).sort()), now = JSON.stringify(d.pieces.map(function (m) { return [m.id, m.rev, m.name]; }).sort());
    metas = d.pieces; deleted = d.deleted;
    if (was === now) return;
    calc = null;
    if (!cur) { home(); return; }
    var m = metas.find(function (x) { return x.id === cur.id; });
    if (!m) { if (!dirty && !saving) { leave(); cur = null; say('It was deleted.'); home(); } return; }
    if (m.rev !== cur.rev && !dirty && !saving) {
      var g = await ask('/api/studio/piece?id=' + m.id).catch(function () { return null; });
      if (g && cur && g.piece.id === cur.id && !dirty && !saving && g.piece.rev > cur.rev) { cur = g.piece; can = g.can; calc = null; buttons(); var t = main.querySelector('.st-name'); if (t && document.activeElement !== t) t.value = cur.name; if (asText) paint(); else ed.draw(); status(cur.by === 'AI' ? 'Changed by the AI' : 'Changed'); }
    } else fresh();
  }
  function tick() { clearTimeout(poll); if (!awake) return; poll = setTimeout(function () { (document.hidden ? Promise.resolve() : refresh()).then(tick, tick); }, 2500); }

  // ── the list ──
  function home() {
    leave(); cur = null;
    if (o.address) history.replaceState(null, '', location.pathname);
    var file = h('input', { type: 'file', hidden: true, accept: '.docx,.xlsx,.xlsm,.pptx,.csv,.tsv,.ics,.md,.txt', onchange: function () { if (file.files[0]) bring(file.files[0]); file.value = ''; } });
    main.textContent = '';
    main.append(h('div', { class: 'st-new' }, Object.keys(S.KINDS).map(function (k) { return h('button', { type: 'button', class: 'st-tile', 'data-kind': k, onclick: function () { make(k); } }, icon(k), h('b', null, S.KINDS[k].name), h('small', null, S.KINDS[k].what)); })),
      h('div', { class: 'st-tools' }, h('h3', { class: 'st-grow' }, 'Yours'), h('button', { type: 'button', class: 'st-b', title: 'Word, Excel, PowerPoint, CSV, calendar or text', onclick: function () { file.click(); } }, 'Open a file'), file));
    var list = h('div', { class: 'st-list st-mine' });
    if (!metas.length) list.appendChild(h('p', { class: 'st-dim' }, 'Nothing yet. Press one of the eight above, or open a Word, Excel or PowerPoint file. Everything stays on this computer.'));
    metas.forEach(function (m) { list.appendChild(h('button', { type: 'button', class: 'st-item', onclick: function () { open(m.id); } }, icon(m.kind), h('span', { class: 'st-grow' }, m.name), h('small', { class: 'st-dim' }, ago(m.at)))); });
    main.append(list);
    if (deleted.length) main.append(h('details', { class: 'st-gone-list' }, h('summary', null, 'Deleted (' + deleted.length + ')'), deleted.map(function (m) { return h('div', { class: 'st-row' }, icon(m.kind), h('span', { class: 'st-grow' }, m.name), h('button', { type: 'button', class: 'st-b', onclick: function () { ask('/api/studio', { action: 'restore', id: m.id }).then(function (d) { show(d); refresh(); }, told); } }, 'Bring back')); })));
  }
  function ago(t) { var d = (Date.now() - t) / 60000; return d < 1 ? 'just now' : d < 60 ? Math.round(d) + ' min ago' : d < 1440 ? Math.round(d / 60) + ' h ago' : new Date(t).toLocaleDateString(); }
  async function bring(f) {
    try {
      var r = await fetch('/api/studio/file?name=' + encodeURIComponent(f.name), { method: 'POST', headers: { '${UPLOAD_HEADER}': '1' }, body: f }), d = await r.json();
      if (!r.ok) throw Object.assign(new Error(d.error), { status: r.status });
      show(d); refresh();
    } catch (e) { told(e); }
  }
  root.addEventListener('dragover', function (e) { if (e.dataTransfer && [].indexOf.call(e.dataTransfer.types, 'Files') >= 0) { e.preventDefault(); e.stopPropagation(); } });
  root.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); e.stopPropagation(); save().then(function () { bring(e.dataTransfer.files[0]); }); } });

  // ── one piece ──
  function buttons() { var u = main.querySelector('.st-undo'), r = main.querySelector('.st-redo'); if (u) { u.disabled = !can.undo; r.disabled = !can.redo; } }
  function paint() {
    leave(); main.textContent = '';
    var name = h('input', { class: 'st-in st-name', value: cur.name, 'aria-label': 'Name', maxlength: '60', onchange: function () { if (name.value.trim() && name.value !== cur.name) act({ action: 'rename', name: name.value }); else name.value = cur.name; }, onkeydown: function (e) { if (e.key === 'Enter') name.blur(); } });
    var b = function (label, title, press, cls) { return h('button', { type: 'button', class: 'st-b ' + (cls || ''), title: title, onclick: press }, label); };
    main.append(h('div', { class: 'st-tools st-head' }, b('‹ All', 'Back to all pieces', function () { save().then(refresh).then(home); }), icon(cur.kind), name, b('↶', 'Take the last change back', function () { act({ action: 'undo' }); }, 'st-undo'), b('↷', 'Put it back', function () { act({ action: 'redo' }); }, 'st-redo'), b('More', 'Files, text, copy and delete', more)),
      h('div', { class: 'st-tools st-sub' }, o.ask ? b('Ask the AI about it', 'It goes with your next message', function () { save().then(function () { o.ask({ id: cur.id, name: cur.name, kind: cur.kind }); }); }) : null, o.lastReply ? b('Put the last reply in', 'Adds what the AI last wrote to this piece', putReply) : null, h('span', { class: 'st-dim st-status', role: 'status' }, 'Saved')));
    main.querySelector('.st-undo').setAttribute('aria-label', 'Undo'); main.querySelector('.st-redo').setAttribute('aria-label', 'Redo');
    var host = h('div', { class: 'st-host', 'data-kind': cur.kind }); main.append(host); buttons();
    if (asText) textView(host); else { ed = EDITORS[cur.kind](host, ctx); ed.draw(); }
  }
  /** A reply can be a few words with the piece itself in a block of code: then only the block is taken. */
  function putReply() {
    var t = o.lastReply(); if (!t) { say('There is no reply yet.'); return; }
    var block = new RegExp('${'```'}[^\\n]*\\n([\\s\\S]*?)${'```'}').exec(t);
    act({ action: 'add', text: cur.kind !== 'doc' && block ? block[1] : t });
  }
  function textView(host) {
    var t = h('textarea', { class: 'st-in st-area st-text', 'aria-label': 'The piece as text', spellcheck: 'false', value: S.toText(cur.kind, cur.data) });
    host.append(h('p', { class: 'st-dim' }, S.KINDS[cur.kind].format), t, h('div', { class: 'st-tools' }, h('button', { type: 'button', class: 'st-b st-main', onclick: function () { act({ action: 'write', text: t.value }); } }, 'Use this'), h('button', { type: 'button', class: 'st-b', onclick: function () { asText = false; paint(); } }, 'Back')));
  }
  function more() {
    var WORD = { docx: 'Word file', xlsx: 'Excel file', pptx: 'PowerPoint file', csv: 'Table (.csv)', md: 'Text (.md)', txt: 'Text (.txt)', stl: 'For a 3D printer (.stl)', ics: 'Calendar file (.ics)' };
    pop(ctx, cur.name, function (box, close) {
      function item(t, press) { box.appendChild(h('button', { type: 'button', class: 'st-item', onclick: function () { close(); press(); } }, h('span', null, t))); }
      out.forEach(function (x) { item('Save as ' + WORD[x][0].replace(/[TF]/, function (q) { return q.toLowerCase(); }) + WORD[x].slice(1), function () { save().then(function () { return fetch('/api/studio/file?id=' + cur.id + '&as=' + x); }).then(async function (r) { if (!r.ok) throw Object.assign(new Error((await r.json()).error), { status: r.status }); saveAs(await r.blob(), cur.name + '.' + x); }).catch(told); }); });
      if (cur.kind === 'board') item('Save as a picture', function () { picture(cur); });
      if (!asText) item('See and change it as text', function () { save().then(function () { asText = true; paint(); }); });
      item('Make a copy', function () { save().then(function () { return ask('/api/studio', { action: 'copy', id: cur.id }); }).then(function (d) { show(d); refresh(); }, told); });
      item('Delete', function () { var id = cur.id, n = cur.name; save().then(function () { return ask('/api/studio', { action: 'delete', id: id }); }).then(function (d) { metas = d.pieces; deleted = d.deleted; home(); say('Deleted ' + n + '.', function () { ask('/api/studio', { action: 'restore', id: id }).then(function (r) { show(r); refresh(); }, told); }, 'Bring back'); }, told); });
    });
  }
  root.addEventListener('keydown', function (e) {
    if (!cur || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    var k = e.key.toLowerCase(), own = e.target.matches('input, textarea, select'); // a field has an undo of its own
    if (k === 'z' && !own) { e.preventDefault(); if (e.shiftKey ? can.redo : can.undo || dirty) act({ action: e.shiftKey ? 'redo' : 'undo' }); }
    else if (k === 'y' && !own) { e.preventDefault(); if (can.redo) act({ action: 'redo' }); }
    else if (k === 's') { e.preventDefault(); save(); }
  });
  window.addEventListener('pagehide', function () { if (ed && ed.stop && cur) ed.stop(); if (dirty && cur) { try { fetch('/api/studio', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'save', id: cur.id, rev: cur.rev, data: cur.data }) }); } catch (e) { /* too late */ } } });

  function named(name) { var m = meta(name); if (m) return open(m.id); }
  var ready = ask('/api/studio').then(function (d) { metas = d.pieces; deleted = d.deleted; if (o.open && meta(o.open)) return named(o.open); home(); }, function (e) { home(); told(e); });
  tick();
  return {
    open: function (name) { return ready.then(refresh).then(function () { return named(name); }); },
    wake: function (on) { var was = awake; awake = on; if (!on) { save(); clearTimeout(poll); } else if (!was) { ready.then(refresh); tick(); } },
    piece: function () { return cur && { id: cur.id, name: cur.name, kind: cur.kind }; },
  };
} };
`;

export const STUDIO_JS = `(function () {
'use strict';
var S = (${studioCore.toString()})();
var ICONS = ${JSON.stringify(ICONS)};
${SHELL}
${STUDIO_EDITORS_JS}
})();
`;

export const STUDIO_CSS = `
.st { position: relative; height: 100%; color: #f0f0f0; font-size: 14px; line-height: 1.5; container-type: inline-size; }
.st [hidden] { display: none !important; }
.st *, .st-present * { box-sizing: border-box; }
.st h3 { font-size: 14px; font-weight: 600; margin: 0; }
.st p { margin: 0; }
.st-main-box { height: 100%; overflow: hidden auto; display: flex; flex-direction: column; gap: 10px; padding: 2px 4px 14px 2px; scrollbar-gutter: stable; }
.st-dim { color: rgba(240,240,240,.62); } .st-bad { color: #ff9aa8 !important; } .st-gone { opacity: .5; text-decoration: line-through; } .st-grow { flex: 1 1 120px; min-width: 0; }
.st-tools, .st-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.st-b { min-height: 34px; padding: 4px 12px; font: inherit; font-size: 13px; color: #f0f0f0; cursor: pointer; background: rgba(240,240,240,.07); border: 1px solid rgba(235,235,235,.16); border-radius: 999px; transition: background .2s, transform .3s cubic-bezier(.34,1.56,.64,1); }
.st-b:hover:enabled { background: rgba(185,185,185,.26); } .st-b:active:enabled { transform: scale(.95); } .st-b:disabled { opacity: .35; cursor: default; }
.st-b[aria-pressed="true"], .st-main { background: rgba(185,185,185,.2); border-color: rgba(185,185,185,.55); color: #d8d8d8; }
.st :is(button, input, select, textarea, a, summary, canvas, svg, .st-gridbox):focus-visible, .st-present button:focus-visible { outline: 2px solid #b9b9b9; outline-offset: 1px; }
.st-in { font: inherit; color: #f0f0f0; background: rgba(15,15,15,.5); border: 1px solid rgba(235,235,235,.16); border-radius: 999px; padding: 6px 13px; min-height: 34px; min-width: 0; color-scheme: dark; }
select.st-in option { background: #1b1b1b; }
.st-in::placeholder, .st-plain::placeholder { color: rgba(240,240,240,.42); }
.st-area { width: 100%; border-radius: 22px; padding: 11px 15px; resize: vertical; line-height: 1.5; } .st-text { font-family: ui-monospace, monospace; font-size: 13px; min-height: 320px; flex: 1; }
.st-icon { width: 24px; height: 24px; flex: none; fill: none; stroke: #b9b9b9; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.st-new { display: grid; grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); gap: 8px; }
.st-tile { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; text-align: left; font: inherit; color: inherit; cursor: pointer; padding: 13px 15px; border-radius: 26px; border: 1px solid rgba(235,235,235,.14); background: rgba(244,244,244,.05); transition: background .2s, transform .3s cubic-bezier(.34,1.56,.64,1); }
.st-tile:hover { background: rgba(185,185,185,.18); transform: translateY(-2px); } .st-tile b { font-weight: 600; } .st-tile small { color: rgba(240,240,240,.62); line-height: 1.3; }
.st-list { display: flex; flex-direction: column; gap: 6px; }
.st-item { display: flex; align-items: center; gap: 10px; width: 100%; text-align: left; min-height: 44px; padding: 7px 15px; font: inherit; color: inherit; cursor: pointer; border: 1px solid rgba(235,235,235,.1); border-radius: 22px; background: rgba(244,244,244,.04); }
.st-item span { overflow-wrap: anywhere; } .st-item:hover { background: rgba(185,185,185,.18); }
.st-gone-list summary { cursor: pointer; min-height: 34px; } .st-gone-list .st-row { padding: 4px 0 4px 10px; }
.st-head { flex-wrap: nowrap; } .st-name { flex: 1 1 60px; font-weight: 600; } .st-head .st-b { flex: none; } .st-status { margin-left: auto; font-size: 12px; }
.st-host { flex: 1 0 auto; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.st-foot { font-size: 12px; }
.st-note { position: absolute; left: 10px; right: 10px; bottom: 12px; z-index: 6; display: flex; align-items: center; gap: 10px; justify-content: space-between; padding: 9px 16px; border-radius: 24px; background: #262626; border: 1px solid rgba(235,235,235,.25); box-shadow: 0 10px 30px rgba(0,0,0,.5); }
.st-back { position: absolute; inset: 0; z-index: 5; background: rgba(0,0,0,.55); display: flex; align-items: flex-start; justify-content: center; padding: 30px 12px; border-radius: 26px; }
.st-pop { width: min(460px, 100%); max-height: 100%; overflow: auto; padding: 14px; border-radius: 30px; background: #1b1b1b; border: 1px solid rgba(235,235,235,.18); display: flex; flex-direction: column; gap: 7px; outline: none; }
.st-pop > * { flex: none; }
.st-pop .st-scroll { max-height: 50vh; }
/* writing */
.st-page { flex: 1 0 auto; min-height: 300px; width: 100%; max-width: 820px; margin: 0 auto; padding: 24px 26px; border-radius: 30px; background: rgba(244,244,244,.045); border: 1px solid rgba(235,235,235,.12); outline: none; font-size: 15px; line-height: 1.6; }
.st-page:focus { border-color: rgba(185,185,185,.45); }
.st-page.st-blank::before { content: attr(data-empty); position: absolute; color: rgba(240,240,240,.42); pointer-events: none; padding-right: 50px; }
.st-words { overflow-wrap: anywhere; } .st-l { min-height: 1.5em; position: relative; white-space: pre-wrap; }
.st-l[data-k=h1] { font-size: 1.65em; font-weight: 700; line-height: 1.3; margin: .5em 0 .2em; } .st-l[data-k=h2] { font-size: 1.3em; font-weight: 700; margin: .6em 0 .15em; } .st-l[data-k=h3] { font-size: 1.08em; font-weight: 700; margin: .5em 0 .1em; } .st-words > .st-l:first-child { margin-top: 0; }
.st-l:is([data-k=ul],[data-k=ol],[data-k=todo]) { padding-left: 1.8em; }
.st-l[data-lv="1"] { margin-left: 1.5em; } .st-l[data-lv="2"] { margin-left: 3em; } .st-l[data-lv="3"] { margin-left: 4.5em; } .st-l[data-lv="4"] { margin-left: 6em; }
.st-l:is([data-k=ul],[data-k=ol],[data-k=todo])::before { position: absolute; left: .35em; color: #b9b9b9; }
.st-l[data-k=ul]::before { content: '•'; } .st-l[data-k=ol]::before { content: attr(data-n); left: 0; }
.st-l[data-k=todo]::before { content: ''; top: .32em; left: .15em; width: .9em; height: .9em; border: 1.5px solid #b9b9b9; border-radius: .32em; cursor: pointer; } .st-l[data-done="1"]::before { background: #8fe3a8; border-color: #8fe3a8; } .st-l[data-done="1"] { color: rgba(240,240,240,.55); }
.st-l[data-k=quote] { border-left: 3px solid rgba(185,185,185,.5); padding-left: 1em; font-style: italic; }
.st-l code { font-family: ui-monospace, monospace; font-size: .92em; background: rgba(240,240,240,.1); border-radius: 7px; padding: 1px 5px; }
.st-link { background: rgba(185,185,185,.2); border-bottom: 1.5px solid #b9b9b9; border-radius: 7px 7px 0 0; padding: 0 4px; }
.st-embed { margin: 8px 0; padding: 10px; border: 1px solid rgba(235,235,235,.16); border-radius: 24px; background: rgba(15,15,15,.35); user-select: none; } .st-embed-name { font: inherit; font-size: 12px; color: #b9b9b9; background: none; border: 0; cursor: pointer; padding: 2px 6px 6px; }
.st-embed :is(ul, ol) { margin: 0; padding-left: 1.6em; }
.st-still { width: 100%; height: 230px; display: block; }
/* sheets */
.st-barline { flex-wrap: nowrap; } .st-bar { flex: 1; font-family: ui-monospace, monospace; font-size: 13px; } .st-where { min-width: 46px; text-align: center; color: #b9b9b9; font-size: 13px; }
.st-scroll { overflow: auto; border: 1px solid rgba(235,235,235,.14); border-radius: 22px; max-width: 100%; }
.st-gridbox { flex: 1 1 320px; min-height: 260px; max-height: 68vh; }
.st-grid, .st-table { border-collapse: separate; border-spacing: 0; font-size: 13px; } .st-table { width: 100%; }
.st-grid td, .st-grid th, .st-table td, .st-table th { border-right: 1px solid rgba(235,235,235,.08); border-bottom: 1px solid rgba(235,235,235,.08); padding: 4px 9px; text-align: left; }
.st-grid td { min-width: 84px; max-width: 230px; height: 29px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: cell; user-select: none; }
.st-grid th { background: #1e1e1e; color: rgba(240,240,240,.6); font-weight: 500; text-align: center; position: sticky; user-select: none; cursor: pointer; } .st-grid thead th { top: 0; z-index: 2; } .st-grid tbody th { left: 0; z-index: 1; min-width: 38px; } .st-grid .st-corner { left: 0; z-index: 3; }
.st td.st-num, .st-present td.st-num { text-align: right; font-variant-numeric: tabular-nums; }
.st-grid td.on { background: rgba(185,185,185,.17); } .st-grid td.at { box-shadow: 0 0 0 2px #b9b9b9 inset; border-radius: 6px; } .st-grid td.bad { color: #ff9aa8; }
.st-pick td { padding: 0; } .st-pick button { font: inherit; color: inherit; background: none; border: 0; width: 100%; min-height: 34px; padding: 4px 9px; cursor: pointer; text-align: inherit; } .st-pick button:hover { background: rgba(185,185,185,.25); }
.st-pic { display: flex; flex-direction: column; gap: 6px; }
.st-chart { width: 100%; max-height: 300px; display: block; font-family: system-ui, sans-serif; } .st-axis { stroke: rgba(240,240,240,.3); } .st-bar[d] { fill: #b9b9b9; } .st-line { fill: none; stroke: #b9b9b9; stroke-width: 2; } .st-dot { fill: #b9b9b9; stroke: #151515; stroke-width: 2; } .st-mark:hover :is(.st-bar, .st-dot) { fill: #f0f0f0; }
.st-chart text { fill: rgba(240,240,240,.66); font-size: 12px; text-anchor: middle; } .st-chart .st-chart-title { text-anchor: start; fill: #f0f0f0; font-weight: 600; font-size: 13px; } .st-chart .st-chart-n { fill: #f0f0f0; }
/* slides */
.st-slide { container-type: size; aspect-ratio: 16 / 9; width: 100%; flex: none; border-radius: 26px; overflow: hidden; background: #151515; border: 1px solid rgba(235,235,235,.18); color: #f0f0f0; }
.st-in-slide { height: 100%; padding: 6cqh 6cqw; display: flex; flex-direction: column; gap: 3cqh; font-size: 4.9cqh; line-height: 1.4; } .st-in-slide h2 { font-size: 8.6cqh; line-height: 1.15; margin: 0; }
.st-slide-body { flex: 1; min-height: 0; overflow: auto; } .two .st-slide-body { display: grid; grid-template-columns: 1fr 1.15fr; gap: 4cqw; align-items: center; } .st-in-slide .st-table { font-size: 4.2cqh; } .st-in-slide .st-still { height: 62cqh; } .st-in-slide .st-chart { max-height: 64cqh; } .st-in-slide .st-board { max-height: 64cqh; }
.st-strip { display: flex; gap: 6px; overflow-x: auto; padding: 2px 2px 6px; } .st-strip .st-b { flex: none; }
.st-present { position: fixed; inset: 0; z-index: 100000; background: #0a0a0a; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 8px; outline: none; font-family: ui-rounded, system-ui, sans-serif; color: #f0f0f0; } .st-present .st-slide { width: min(100%, calc((100dvh - 64px) * 16 / 9)); cursor: pointer; }
/* boards */
.st-shades { display: inline-flex; gap: 2px; } .st-shade { width: 30px; height: 30px; padding: 0; border-radius: 50%; border: 5px solid #1c1c1c; cursor: pointer; background-clip: padding-box !important; } .st-shade[aria-pressed="true"] { box-shadow: 0 0 0 2px #f0f0f0; }
.st-board { width: 100%; display: block; aspect-ratio: 8 / 5; } .st-boardbox { border: 1px solid rgba(235,235,235,.16); border-radius: 26px; overflow: hidden; touch-action: none; background: #151515 radial-gradient(rgba(240,240,240,.1) 1px, transparent 1.4px) 0 0 / 22px 22px; cursor: crosshair; flex: none; } .st-boardbox text { user-select: none; }
.st-sel { fill: none; stroke: #f0f0f0; stroke-width: 2.5; stroke-dasharray: 9 7; pointer-events: none; } .st-handle { fill: #f0f0f0; stroke: #151515; stroke-width: 4; cursor: nwse-resize; }
/* 3D */
.st-3d { position: relative; } .st-canvas { width: 100%; height: clamp(240px, 46cqw, 460px); display: block; border: 1px solid rgba(235,235,235,.16); border-radius: 26px; background: radial-gradient(circle at 50% 40%, #262626, #121212); touch-action: none; cursor: grab; } .st-canvas:active { cursor: grabbing; }
.st-zoom { position: absolute; right: 10px; top: 10px; display: flex; gap: 5px; } .st-fields { display: flex; flex-direction: column; gap: 8px; } .st-three { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.st-field { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: rgba(240,240,240,.7); } .st-field .st-in { font-size: 14px; } .st-field small { padding-left: 8px; }
.st-check { display: inline-flex; align-items: center; gap: 8px; min-height: 34px; margin-right: 8px; cursor: pointer; } .st input:is([type=checkbox], [type=radio]) { accent-color: #b6b6b6; width: 17px; height: 17px; margin: 0; flex: none; }
/* calendars */
.st-month { min-width: 130px; text-align: center; } .st-days { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; text-align: center; font-size: 12px; }
.st-day { font: inherit; color: inherit; text-align: left; min-height: 58px; padding: 5px 7px; border-radius: 15px; border: 1px solid rgba(235,235,235,.1); background: rgba(244,244,244,.04); cursor: pointer; display: flex; flex-direction: column; gap: 1px; overflow: hidden; min-width: 0; } .st-day.out { opacity: .4; } .st-day.today .st-date { background: #b9b9b9; color: #111; border-radius: 99px; padding: 0 6px; align-self: flex-start; } .st-day[aria-pressed="true"] { border-color: #b9b9b9; background: rgba(185,185,185,.18); } .st-day small { font-size: 11px; line-height: 1.35; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .st-day small.task::before { content: '☐ '; } .st-pip { display: none; width: 6px; height: 6px; border-radius: 50%; background: #d8d8d8; margin: 2px auto 0; }
@container (max-width: 560px) { .st-day { min-height: 44px; align-items: center; } .st-day.today .st-date { align-self: center; } .st-day small { display: none; } .st-pip { display: block; } }
/* tasks and forms */
.st-meter { height: 8px; flex: 1; border-radius: 99px; background: rgba(240,240,240,.1); overflow: hidden; } .st-meter i { display: block; height: 100%; background: #b9b9b9; border-radius: 99px; } .st-host > .st-meter { flex: none; }
.st-cols { display: grid; gap: 10px; } @container (min-width: 760px) { .st-cols { grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: start; } }
.st-col { display: flex; flex-direction: column; gap: 6px; padding: 12px; border-radius: 26px; background: rgba(244,244,244,.035); border: 1px solid rgba(235,235,235,.1); min-height: 60px; } .st-col h3 { padding-left: 6px; }
.st-task { padding: 7px 8px 7px 12px; border-radius: 20px; background: rgba(240,240,240,.06); border: 1px solid rgba(235,235,235,.1); }
.st-plain { font: inherit; color: inherit; background: none; border: 1px solid transparent; border-radius: 12px; padding: 3px 7px; min-height: 30px; min-width: 0; color-scheme: dark; } .st-plain:hover { border-color: rgba(235,235,235,.18); } .st-who { width: 92px; } .st-task .st-row:last-child { font-size: 12px; padding-left: 22px; } .st-x { min-height: 30px; padding: 2px 10px; }
.st-fill { display: flex; flex-direction: column; gap: 12px; } .st-fill > label { display: flex; flex-direction: column; gap: 5px; } .st-fill fieldset { border: 0; margin: 0; padding: 0; } .st-fill legend { padding: 0 0 4px; } .st-fill > button { align-self: flex-start; }
.st-q { margin-bottom: 8px; } .st-result { margin-bottom: 14px; } .st-count { display: grid; grid-template-columns: minmax(60px, 120px) 1fr 30px; gap: 10px; align-items: center; }
/* fingers */
@media (max-width: 700px), (pointer: coarse) { .st :is(.st-b, .st-in, .st-check, .st-plain, summary) { min-height: 44px; } .st :is(.st-in, .st-plain) { font-size: 16px; } .st-b { min-width: 44px; } .st-shade { width: 44px; height: 44px; border-width: 11px; } .st-shades { flex-wrap: wrap; } .st-grid td { height: 38px; } .st-page { padding: 18px 16px; } .st-pick button { min-height: 44px; } }
@media (prefers-reduced-motion: reduce) { .st *, .st-present * { transition: none !important; } }
@media (forced-colors: active) { .st-bar[d], .st-meter i { fill: CanvasText; background: CanvasText; } }
`;
