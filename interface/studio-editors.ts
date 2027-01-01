/**
 * The Studio's editors, one for each kind of piece. They run in the page, inside the function studio-client.ts opens, and
 * use what it offers them: h() makes an element, S is the core (studio-core.ts), view() draws a piece inside another.
 *
 * Each is  EDITORS[kind](host, ctx) -> { draw(), stop() }.  ctx.data() is the piece as it is, ctx.change(data) takes a new
 * version and saves it, ctx.calc() works out links and formulas. draw() shows the piece again after a change that came
 * from somewhere else: another window, the AI, or undo.
 *
 * Own code only: the 3D picture is drawn point by point on a canvas, without WebGL. No backtick and no "$" + "{" in here.
 */
export const STUDIO_EDITORS_JS = String.raw`
var EDITORS = {};
var SHADE_NAMES = Object.keys(S.SHADES);
function shadePick(value, on) {
  var box = h('div', { class: 'st-shades', role: 'group', 'aria-label': 'Shade' });
  SHADE_NAMES.forEach(function (n) { box.appendChild(h('button', { type: 'button', class: 'st-shade', 'aria-label': n, title: n, 'aria-pressed': String(n === value), style: 'background:' + S.SHADES[n], onclick: function () { on(n); } })); });
  return box;
}

// ── words: a line of writing as elements ──
function inline(el, text, calc) {
  text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|${'`'}[^${'`'}]+${'`'}|\{\{[^{}\n]{1,300}\}\})/).forEach(function (t) {
    if (!t) return;
    if (t.slice(0, 2) === '{{' && t.length > 4) el.appendChild(h('span', { class: 'st-link', contenteditable: 'false', 'data-ask': t.slice(2, -2), title: t.slice(2, -2) }, calc.look(t.slice(2, -2)) || ' '));
    else if (t.length > 4 && t.slice(0, 2) === '**' && t.slice(-2) === '**') { var b = h('b'); inline(b, t.slice(2, -2), calc); el.appendChild(b); }
    else if (t.length > 2 && t[0] === '*' && t[1] !== '*' && t.slice(-1) === '*') { var i = h('i'); inline(i, t.slice(1, -1), calc); el.appendChild(i); }
    else if (t.length > 2 && t[0] === '${'`'}' && t.slice(-1) === '${'`'}') el.appendChild(h('code', null, t.slice(1, -1)));
    else el.appendChild(document.createTextNode(t));
  });
}
function lineEl(raw, ctx, deep) {
  var l = S.lineOf(raw), el = h('div', { class: 'st-l', 'data-k': l.kind === 'h' ? 'h' + l.level : l.kind });
  if (l.level && l.kind !== 'h') el.dataset.lv = Math.min(4, l.level);
  if (l.kind === 'todo') el.dataset.done = l.done ? '1' : '';
  if (l.kind === 'piece') {
    el.contentEditable = 'false'; el.dataset.name = l.text;
    el.appendChild(h('div', { class: 'st-embed' }, h('button', { type: 'button', class: 'st-embed-name', title: 'Open it', onclick: function () { ctx.open(l.text); } }, l.text), deep ? null : view(ctx.find(l.text), ctx)));
    return el;
  }
  inline(el, l.text, ctx.calc());
  if (!el.firstChild) el.appendChild(h('br'));
  return el;
}
function numberLines(box) {
  var n = [0, 0, 0, 0, 0];
  [].forEach.call(box.children, function (l) {
    var lv = Number(l.dataset.lv) || 0;
    if (l.dataset.k === 'ol') { n[lv]++; for (var i = lv + 1; i < 5; i++) n[i] = 0; l.dataset.n = n[lv] + '.'; }
    else if (!(l.dataset.k === 'ul' && lv)) n = [0, 0, 0, 0, 0];
  });
}
function words(text, ctx, deep) {
  var box = h('div', { class: 'st-words' });
  text.split('\n').forEach(function (raw) { box.appendChild(lineEl(raw, ctx, deep)); });
  numberLines(box);
  return box;
}

// ── a piece, drawn inside another ──
function view(p, ctx) {
  if (!p) return h('p', { class: 'st-dim' }, 'It is not there.');
  var c = ctx.calc();
  if (p.kind === 'sheet') return p.data.chart ? chartEl(S.chartOf(p, c), p.data.chart.type) : tableEl(p, c);
  if (p.kind === 'board') return boardSvg(p.data);
  if (p.kind === 'model') { var cv = h('canvas', { class: 'st-still', role: 'img', 'aria-label': p.name }); setTimeout(function () { drawSolid(cv, S.mesh(p.data, c.num), p.data, { a: 0.7, b: 0.5, zoom: 1 }); }, 0); return cv; }
  if (p.kind === 'doc') return words(p.data.text, ctx, true);
  if (p.kind === 'slides') return h('ol', null, p.data.slides.map(function (s) { return h('li', null, c.fill(s.title) || 'No title'); }));
  if (p.kind === 'tasks') return h('div', { class: 'st-words' }, p.data.tasks.map(function (t) { return h('div', { class: 'st-l', 'data-k': 'todo', 'data-done': t.state === 'done' ? '1' : '' }, t.title + (t.who ? ' @' + t.who : '') + (t.due ? ', ' + niceDay(t.due) : '')); }));
  if (p.kind === 'calendar') return h('ul', null, p.data.events.filter(function (e) { return e.date >= S.today(); }).slice(0, 8).map(function (e) { return h('li', null, niceDay(e.date) + (e.time ? ' ' + e.time : '') + ', ' + e.title); }));
  return h('div', null, h('p', null, p.data.answers.length + (p.data.answers.length === 1 ? ' answer' : ' answers')), formResults(p.data));
}
function tableEl(p, c) {
  var u = S.used(p.data.cells), t = h('table', { class: 'st-table' });
  for (var r = 0; r < Math.min(u.rows, 60); r++) {
    var tr = h('tr');
    for (var k = 0; k < u.cols; k++) { var v = c.cell(p, S.refOf(k, r)); tr.appendChild(h(r ? 'td' : 'th', { class: typeof v === 'number' ? 'st-num' : '' }, c.show(v))); }
    t.appendChild(tr);
  }
  return h('div', { class: 'st-scroll' }, t);
}
/** One measure, so one shade; the biggest and the smallest carry their number, and every mark says its own when pointed at. */
function chartEl(ch, type) {
  if (!ch || !ch.values.length) return h('p', { class: 'st-dim' }, 'The chart has no numbers yet.');
  var W = 560, H = 250, L = 12, R = 12, T = 34, B = 30, n = ch.values.length;
  var hi = Math.max.apply(null, ch.values.concat(0)), lo = Math.min.apply(null, ch.values.concat(0)), span = hi - lo || 1;
  var y = function (v) { return T + (hi - v) / span * (H - T - B); }, step = (W - L - R) / n, x = function (i) { return L + step * (i + 0.5); };
  var svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'st-chart', role: 'img', 'aria-label': (ch.title || 'Chart') + ': ' + ch.names.map(function (m, i) { return m + ' ' + ch.values[i]; }).slice(0, 30).join(', ') });
  if (ch.title) svg.appendChild(s('text', { x: L, y: 16, class: 'st-chart-title' }, ch.title));
  svg.appendChild(s('line', { x1: L, x2: W - R, y1: y(0), y2: y(0), class: 'st-axis' }));
  if (type === 'line') svg.appendChild(s('polyline', { points: ch.values.map(function (v, i) { return x(i) + ',' + y(v); }).join(' '), class: 'st-line' }));
  var top = ch.values.indexOf(Math.max.apply(null, ch.values)), low = ch.values.indexOf(Math.min.apply(null, ch.values)), every = Math.ceil(n * 46 / (W - L - R)), few = n <= 8;
  ch.values.forEach(function (v, i) {
    var g = s('g', { class: 'st-mark' }), w = Math.min(44, Math.max(2, step - 6)), t = Math.min(y(v), y(0)), tall = Math.abs(y(v) - y(0)), r = Math.min(4, w / 2, tall);
    g.appendChild(s('title', null, ch.names[i] + ': ' + v));
    g.appendChild(s('rect', { x: L + step * i, y: T, width: step, height: H - T - B, fill: 'transparent' }));
    if (type === 'line') g.appendChild(s('circle', { cx: x(i), cy: y(v), r: n > 40 ? 2 : 4, class: 'st-dot' }));
    else if (tall) { var a = x(i) - w / 2, z = a + w, up = v >= 0, e = y(v), b0 = y(0), q = up ? r : -r; g.appendChild(s('path', { class: 'st-bar', d: 'M' + a + ' ' + b0 + 'V' + (e + q) + 'Q' + a + ' ' + e + ' ' + (a + r) + ' ' + e + 'H' + (z - r) + 'Q' + z + ' ' + e + ' ' + z + ' ' + (e + q) + 'V' + b0 + 'Z' })); }
    if (few || i === top || i === low) g.appendChild(s('text', { x: x(i), y: v < 0 && type !== 'line' ? y(v) + 14 : t - 7, class: 'st-chart-n' }, String(v)));
    if (i % every === 0) { var room = Math.max(4, Math.floor(step * every / 7)), name = ch.names[i]; g.appendChild(s('text', { x: x(i), y: H - 9, class: 'st-chart-x' }, name.length > room ? name.slice(0, room - 1) + '…' : name)); }
    svg.appendChild(g);
  });
  return svg;
}

// ── writing ──
EDITORS.doc = function (host, ctx) {
  var page = h('div', { class: 'st-page st-words', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'The text', spellcheck: 'true', 'data-empty': 'Write here. Type # and a space for a heading, - and a space for a list.' });
  var foot = h('p', { class: 'st-dim st-foot' }), text = null;
  var style = h('select', { class: 'st-in', 'aria-label': 'What this line is', onchange: function () { kindTo(style.value); } }, [['p', 'Text'], ['h1', 'Heading'], ['h2', 'Smaller heading'], ['h3', 'Smallest heading'], ['quote', 'Quote']].map(function (o) { return h('option', { value: o[0] }, o[1]); }));
  function tool(label, name, press) { return h('button', { type: 'button', class: 'st-b', 'aria-label': name, title: name, onmousedown: function (e) { e.preventDefault(); }, onclick: press }, label); }
  host.append(h('div', { class: 'st-tools' }, style, tool(h('b', null, 'B'), 'Bold (Ctrl+B)', function () { mark('bold'); }), tool(h('i', null, 'I'), 'Italic (Ctrl+I)', function () { mark('italic'); }),
    tool('• List', 'List', function () { kindTo('ul'); }), tool('1. List', 'Numbered list', function () { kindTo('ol'); }), tool('☐ To do', 'To do', function () { kindTo('todo'); }),
    tool('Link', 'Put a number or a picture from another piece here', function () {
      var at = caret(); pickLink(ctx, true, function (ask, whole) { back(at); whole ? put([lineEl('[[' + ask + ']]', ctx)]) : insert(h('span', { class: 'st-link', contenteditable: 'false', 'data-ask': ask, title: ask }, ctx.calc().look(ask) || ' ')); });
    })), page, foot);

  /** The page as text. Whatever the browser made of it while typing, only the words, bold, italic and links are kept. */
  function read(node) {
    var out = '';
    node.childNodes.forEach(function (n) {
      if (n.nodeType === 3) { out += n.data.replace(/\u00a0/g, ' ').replace(/[\n\u200b]/g, ''); return; }
      if (n.nodeType !== 1 || n.tagName === 'BR') return;
      if (n.dataset.ask) { out += '{{' + n.dataset.ask + '}}'; return; }
      var t = read(n), m = /^(\s*)([\s\S]*?)(\s*)$/.exec(t), sign = /^(B|STRONG)$/.test(n.tagName) ? '**' : /^(I|EM)$/.test(n.tagName) ? '*' : n.tagName === 'CODE' ? '${'`'}' : '';
      out += sign && m[2] ? m[1] + sign + m[2] + sign + m[3] : t;
    });
    return out;
  }
  var SIGN = { h1: '# ', h2: '## ', h3: '### ', ul: '- ', ol: '1. ', quote: '> ', p: '' };
  function lineText(l) {
    if (l.dataset.k === 'piece') return '[[' + l.dataset.name + ']]';
    var t = read(l), k = l.dataset.k, pad = '  '.repeat(Number(l.dataset.lv) || 0);
    return k === 'todo' ? pad + '[' + (l.dataset.done ? 'x' : ' ') + '] ' + t : k === 'ol' ? pad + (l.dataset.n || '1.') + ' ' + t : pad + (SIGN[k] || '') + t;
  }
  function tidy() {
    [].slice.call(page.childNodes).forEach(function (n) {
      if (n.nodeType === 1 && n.classList.contains('st-l')) return;
      if (n.nodeType === 3 && !n.data.trim()) { n.remove(); return; }
      var l = h('div', { class: 'st-l', 'data-k': 'p' }); page.insertBefore(l, n); l.appendChild(n);
    });
    if (!page.firstChild) page.appendChild(h('div', { class: 'st-l', 'data-k': 'p' }, h('br')));
    numberLines(page);
  }
  function save() { tidy(); text = [].map.call(page.children, lineText).join('\n'); page.classList.toggle('st-blank', !text.trim()); ctx.change({ text: text }); count(); }
  function count() { var n = ctx.calc().look(ctx.quoted() + '!words'); foot.textContent = n + (n === '1' ? ' word' : ' words'); }

  function lineAt(node) { while (node && node.parentNode !== page) node = node.parentNode; return node; }
  function here() { var g = getSelection(); return g.rangeCount && page.contains(g.anchorNode) ? g.getRangeAt(0) : null; }
  function current() { var r = here(); return r ? lineAt(r.startContainer === page ? page.childNodes[r.startOffset] || page.lastChild : r.startContainer) : null; }
  function to(el, end) { var r = document.createRange(); r.selectNodeContents(el); r.collapse(!end); var g = getSelection(); g.removeAllRanges(); g.addRange(r); }
  function caret() { var r = here(); return r ? r.cloneRange() : null; }
  function back(r) { page.focus(); if (r && page.contains(r.startContainer)) { var g = getSelection(); g.removeAllRanges(); g.addRange(r); } else to(page.lastChild, true); }
  function atStart(r, l) { var t = document.createRange(); t.selectNodeContents(l); t.setEnd(r.startContainer, r.startOffset); return !t.toString() && !t.cloneContents().querySelector('.st-link'); }
  function insert(el) { var r = here(); if (!r) return; r.deleteContents(); r.insertNode(el); var sp = document.createTextNode(' '); el.after(sp); r.setStart(sp, 1); r.collapse(true); back(r); save(); }
  /** Whole lines, after the one the caret is in (in its place when that is empty). */
  function put(lines) {
    var l = current() || page.lastChild, at = l;
    lines.forEach(function (n) { at.after(n); at = n; });
    if (l.dataset.k !== 'piece' && !read(l).trim()) l.remove();
    if (!at.nextSibling && at.dataset.k === 'piece') { at.after(h('div', { class: 'st-l', 'data-k': 'p' }, h('br'))); at = at.nextSibling; }
    to(at, true); save();
  }
  function chosen() { var r = here(); if (!r) return []; var a = current(), b = lineAt(r.endContainer) || a, out = []; for (var l = a; l; l = l.nextSibling) { out.push(l); if (l === b) break; } return out; }
  function kindTo(k) {
    if (!here()) back(null);
    var ls = chosen().filter(function (l) { return l.dataset.k !== 'piece'; }), off = ls.every(function (l) { return l.dataset.k === k; });
    ls.forEach(function (l) { l.dataset.k = off ? 'p' : k; delete l.dataset.done; if (!/^(ul|ol|todo)$/.test(l.dataset.k)) delete l.dataset.lv; });
    page.focus(); save(); sync();
  }
  function mark(what) { if (!here()) back(null); document.execCommand(what); save(); }
  function sync() { var l = current(); if (l) style.value = /^(h\d|quote)$/.test(l.dataset.k) ? l.dataset.k : 'p'; }

  page.addEventListener('keydown', function (e) {
    var r = here(), l = current();
    if (!r || !l || e.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!r.collapsed) { r.deleteContents(); tidy(); r = here(); l = current(); }
      if (l.dataset.k === 'piece') { var n0 = h('div', { class: 'st-l', 'data-k': 'p' }, h('br')); l.after(n0); to(n0); save(); return; }
      if (/^(ul|ol|todo|quote)$/.test(l.dataset.k) && !read(l).trim()) { l.dataset.k = 'p'; delete l.dataset.lv; delete l.dataset.done; save(); sync(); return; }
      var rest = document.createRange(); rest.selectNodeContents(l); rest.setStart(r.startContainer, r.startOffset);
      var n = h('div', { class: 'st-l', 'data-k': /^h/.test(l.dataset.k) ? (atStart(r, l) ? l.dataset.k : 'p') : l.dataset.k });
      if (l.dataset.lv) n.dataset.lv = l.dataset.lv;
      n.appendChild(rest.extractContents());
      [l, n].forEach(function (x) { if (!x.textContent && !x.querySelector('.st-link')) { x.textContent = ''; x.appendChild(h('br')); } });
      if (/^h/.test(l.dataset.k) && !read(l)) l.dataset.k = 'p';
      l.after(n); to(n); n.scrollIntoView({ block: 'nearest' }); save(); sync();
    } else if (e.key === 'Backspace' && r.collapsed && atStart(r, l)) {
      if (l.dataset.k !== 'p') { e.preventDefault(); l.dataset.k = 'p'; delete l.dataset.lv; delete l.dataset.done; save(); sync(); }
      else if (l.previousSibling && l.previousSibling.dataset.k === 'piece') { e.preventDefault(); l.previousSibling.remove(); save(); }
      else if (l.previousSibling) { // joined by hand, so that the line above keeps being what it is
        e.preventDefault();
        var up = l.previousSibling, mark2 = document.createTextNode('');
        if (up.lastChild && up.lastChild.tagName === 'BR') up.lastChild.remove();
        up.appendChild(mark2);
        while (l.firstChild) up.appendChild(l.firstChild);
        l.remove();
        if (!up.textContent) up.appendChild(h('br'));
        var g = document.createRange(); g.setStart(mark2, 0); getSelection().removeAllRanges(); getSelection().addRange(g); save();
      }
    } else if (e.key === 'Tab' && /^(ul|ol|todo)$/.test(l.dataset.k)) {
      e.preventDefault();
      var lv = Math.max(0, Math.min(4, (Number(l.dataset.lv) || 0) + (e.shiftKey ? -1 : 1)));
      if (lv) l.dataset.lv = lv; else delete l.dataset.lv;
      save();
    }
  });
  page.addEventListener('input', function (e) {
    tidy();
    var l = current(), m = l && l.dataset.k === 'p' && e.data === ' ' ? /^(#{1,3}|[-*]|1[.)]|>|\[[ xX]?\])[ \u00a0]$/.exec((function (r) { var t = document.createRange(); t.selectNodeContents(l); t.setEnd(r.startContainer, r.startOffset); return t.toString(); })(here())) : null;
    if (m) {
      var r = here(), cut = document.createRange(); cut.selectNodeContents(l); cut.setEnd(r.startContainer, r.startOffset); cut.deleteContents();
      l.dataset.k = m[1][0] === '#' ? 'h' + m[1].length : m[1] === '>' ? 'quote' : m[1][0] === '1' ? 'ol' : m[1][0] === '[' ? 'todo' : 'ul';
      if (/x/i.test(m[1])) l.dataset.done = '1';
      if (!l.textContent) { l.textContent = ''; l.appendChild(h('br')); to(l); }
    }
    save(); sync();
  });
  page.addEventListener('paste', function (e) {
    e.preventDefault();
    var t = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
    if (!t) return;
    if (t.indexOf('\n') < 0) document.execCommand('insertText', false, t); else put(t.split('\n').map(function (x) { return lineEl(x, ctx); }));
  });
  page.addEventListener('drop', function (e) { e.preventDefault(); });
  // The box in front of a to do is not part of the text, so a press there ticks it.
  page.addEventListener('click', function (e) {
    var l = e.target.closest('.st-l[data-k=todo]');
    if (l && e.clientX < l.getBoundingClientRect().left + parseFloat(getComputedStyle(l).paddingLeft)) { l.dataset.done = l.dataset.done ? '' : '1'; save(); }
  });
  ['keyup', 'mouseup'].forEach(function (k) { page.addEventListener(k, sync); });
  function draw() {
    var t = ctx.data().text;
    if (t === text) { // only what it links to has changed
      page.querySelectorAll('.st-link').forEach(function (a) { a.textContent = ctx.calc().look(a.dataset.ask) || ' '; });
      page.querySelectorAll('.st-l[data-k=piece]').forEach(function (l) { l.replaceWith(lineEl('[[' + l.dataset.name + ']]', ctx)); });
    } else {
      var at = current(), i = at ? [].indexOf.call(page.children, at) : -1;
      text = t; page.textContent = '';
      t.split('\n').forEach(function (raw) { page.appendChild(lineEl(raw, ctx)); });
      tidy(); page.classList.toggle('st-blank', !t.trim());
      if (i >= 0 && document.activeElement === page) to(page.children[Math.min(i, page.children.length - 1)], true);
    }
    count();
  }
  try { document.execCommand('styleWithCSS', false, 'false'); } catch (e) { /* the browser's own way is fine */ }
  return { draw: draw };
};

// ── sheets ──
EDITORS.sheet = function (host, ctx) {
  var a = { c: 0, r: 0 }, f = { c: 0, r: 0 }, editing = false, was = '', rowsShown = 0, colsShown = 0, extra = 0, clip = null, tds = {}, dragging = false;
  var bar = h('input', { class: 'st-in st-bar', 'aria-label': 'What is in the cell', placeholder: 'A word, a number, or =SUM(A1:A5)', autocomplete: 'off', spellcheck: 'false' }), where = h('span', { class: 'st-where' });
  var table = h('table', { class: 'st-grid' }), grid = h('div', { class: 'st-scroll st-gridbox', tabindex: '0', role: 'group', 'aria-label': 'Cells. Move with the arrow keys, type to change one.' }, table), pic = h('div', { class: 'st-pic' }), foot = h('p', { class: 'st-dim st-foot', role: 'status' });
  function b(label, title, press) { return h('button', { type: 'button', class: 'st-b', title: title, onclick: press }, label); }
  host.append(h('div', { class: 'st-tools st-barline' }, where, bar), h('div', { class: 'st-tools' },
    b('+ Row', 'Put a row above', function () { ctx.act({ action: 'shift', axis: 'row', at: box().r0, n: 1 }); }), b('+ Column', 'Put a column before', function () { ctx.act({ action: 'shift', axis: 'col', at: box().c0, n: 1 }); }),
    b('− Row', 'Take out the rows picked', function () { var q = box(); ctx.act({ action: 'shift', axis: 'row', at: q.r0, n: q.r0 - q.r1 - 1 }); }), b('− Column', 'Take out the columns picked', function () { var q = box(); ctx.act({ action: 'shift', axis: 'col', at: q.c0, n: q.c0 - q.c1 - 1 }); }),
    b('Fill down', 'Copy the first row picked into the ones below', fill), b('Sort', 'Sort the rows picked by their first column', sort), b('Chart', 'Draw the cells picked: names first, numbers last', chart), b('Link', 'Use a value of another piece', function () { pickLink(ctx, false, function (ask) { start('='); bar.value = (was && was[0] === '=' ? was : '=') + ask; show(); bar.focus(); }); })), pic, grid, foot);

  function cells() { return ctx.data().cells; }
  function box() { return { c0: Math.min(a.c, f.c), c1: Math.max(a.c, f.c), r0: Math.min(a.r, f.r), r1: Math.max(a.r, f.r) }; }
  function put(next, chartTo) { var d = ctx.data(); ctx.change({ cells: next, chart: chartTo === undefined ? d.chart : chartTo }); draw(); }
  function start(v) { editing = true; was = cells()[S.refOf(f.c, f.r)] || ''; a = { c: f.c, r: f.r }; bar.value = v === undefined ? was : v; bar.focus(); bar.setSelectionRange(bar.value.length, bar.value.length); show(); }
  function done(keep) {
    if (!editing) return;
    editing = false;
    var ref = S.refOf(f.c, f.r), v = bar.value;
    if (keep && v !== (cells()[ref] || '')) { var next = Object.assign({}, cells()); if (v === '') delete next[ref]; else next[ref] = v; put(next); } else show();
  }
  function go(dc, dr, stretch) {
    f = { c: Math.max(0, Math.min(S.MAX.cols - 1, f.c + dc)), r: Math.max(0, Math.min(S.MAX.rows - 1, f.r + dr)) };
    if (!stretch) a = { c: f.c, r: f.r };
    if (f.r >= rowsShown || f.c >= colsShown) { extra = Math.max(extra, f.r + 1); draw(); } else show();
    var td = tds[S.refOf(f.c, f.r)]; if (td) td.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  /** A formula copied somewhere else: what it points at moves as far as it did, but for what has a $ in front. */
  function moved(t, dc, dr) {
    if (t[0] !== '=') return t;
    return t.replace(/("[^"]*")|(?:'[^']+'|[\p{L}_][\p{L}\p{N}_-]*)!\$?[A-Z]{1,2}\$?\d{1,4}(?::\$?[A-Z]{1,2}\$?\d{1,4})?|(?<![\p{L}\p{N}_$])(\$?)([A-Z]{1,2})(\$?)(\d{1,4})(?![\p{L}\p{N}_(])/giu, function (m, q, dl, c, dn, r) {
      if (!c) return m;
      var at = S.cellAt(c + r); if (!at) return m;
      var nc = dl ? at.c : at.c + dc, nr = dn ? at.r : at.r + dr;
      return nc < 0 || nr < 0 ? '#REF!' : dl + S.colName(nc) + dn + (nr + 1);
    });
  }
  function fill() { var q = box(), next = Object.assign({}, cells()); if (q.r0 === q.r1) { ctx.say('Pick the cell to copy and the ones under it first.'); return; } for (var c = q.c0; c <= q.c1; c++) { var v = next[S.refOf(c, q.r0)]; for (var r = q.r0 + 1; r <= q.r1; r++) { if (v === undefined) delete next[S.refOf(c, r)]; else next[S.refOf(c, r)] = moved(v, 0, r - q.r0); } } put(next); }
  function sort() {
    var q = box(), c = ctx.calc(), me = ctx.piece(), rows = [], next = Object.assign({}, cells());
    if (q.r0 === q.r1) { ctx.say('Pick the rows to sort first.'); return; }
    for (var r = q.r0; r <= q.r1; r++) { var row = []; for (var k = q.c0; k <= q.c1; k++) row.push(next[S.refOf(k, r)]); rows.push({ key: c.cell(me, S.refOf(q.c0, r)), row: row, r: r }); }
    var less = function (x, y) { var e = (x.key === '') - (y.key === ''); return e || (typeof x.key === 'number' && typeof y.key === 'number' ? x.key - y.key : String(x.key).localeCompare(String(y.key), undefined, { numeric: true })) || x.r - y.r; };
    var sorted = rows.slice().sort(less);
    if (sorted.every(function (x, i) { return x === rows[i]; })) sorted.sort(function (x, y) { return (x.key === '') - (y.key === '') || less(y, x); }); // a second press turns it around
    sorted.forEach(function (x, i) { x.row.forEach(function (v, k) { var ref = S.refOf(q.c0 + k, q.r0 + i); if (v === undefined) delete next[ref]; else next[ref] = moved(v, 0, q.r0 + i - x.r); }); });
    put(next);
  }
  function chart() {
    var q = box(), d = ctx.data();
    if (q.r0 === q.r1) { if (d.chart) { put(d.cells, null); return; } ctx.say('Pick the cells to draw first: a column of names and one of numbers.'); return; }
    put(d.cells, { type: d.chart ? d.chart.type : 'bar', range: S.refOf(q.c0, q.r0) + ':' + S.refOf(q.c1, q.r1) });
  }

  function build() {
    var u = S.used(cells()), rows = Math.min(S.MAX.rows, Math.max(20, u.rows + 6, extra + 6)), cols = Math.min(S.MAX.cols, Math.max(6, u.cols + 1, f.c + 2));
    if (rows === rowsShown && cols === colsShown) return;
    rowsShown = rows; colsShown = cols; tds = {}; table.textContent = '';
    var head = h('tr', null, h('th', { class: 'st-corner' }));
    for (var c = 0; c < cols; c++) head.appendChild(h('th', { 'data-col': c }, S.colName(c)));
    table.appendChild(h('thead', null, head));
    var body = h('tbody');
    for (var r = 0; r < rows; r++) {
      var tr = h('tr', null, h('th', { 'data-row': r }, String(r + 1)));
      for (c = 0; c < cols; c++) { var td = h('td', { 'data-c': c, 'data-r': r }); tds[S.refOf(c, r)] = td; tr.appendChild(td); }
      body.appendChild(tr);
    }
    table.appendChild(body);
  }
  function show() {
    var q = box(), me = ctx.piece(), c = ctx.calc(), sum = 0, n = 0, ref = S.refOf(f.c, f.r);
    for (var k in tds) {
      var td = tds[k], x = Number(td.dataset.c), y = Number(td.dataset.r), on = x >= q.c0 && x <= q.c1 && y >= q.r0 && y <= q.r1, v = cells()[k] === undefined ? '' : c.cell(me, k);
      if (editing && k === ref) v = bar.value;
      var t = c.show(v), cls = (on ? 'on ' : '') + (k === ref ? 'at ' : '') + (c.bad(v) ? 'bad ' : '') + (typeof v === 'number' ? 'st-num' : '');
      if (td.textContent !== t) td.textContent = t;
      if (td.className !== cls) td.className = cls;
      if (on && typeof v === 'number') { sum += v; n++; }
    }
    where.textContent = q.c0 === q.c1 && q.r0 === q.r1 ? ref : S.refOf(q.c0, q.r0) + ':' + S.refOf(q.c1, q.r1);
    if (!editing) bar.value = cells()[ref] || '';
    var now = c.cell(me, ref);
    foot.textContent = c.bad(now) ? WHY[now.message] || now.message : n > 1 ? 'Sum ' + c.show(sum) + ', average ' + c.show(sum / n) + ', ' + n + ' numbers' : 'Other pieces can say ' + ctx.quoted() + '!' + ref;
  }
  function drawChart() {
    var ch = ctx.data().chart;
    pic.textContent = ''; pic.hidden = !ch;
    if (ch) pic.append(chartEl(S.chartOf(ctx.piece(), ctx.calc()), ch.type), h('div', { class: 'st-tools' }, h('span', { class: 'st-dim' }, ch.range), b(ch.type === 'bar' ? 'As a line' : 'As bars', 'Draw it the other way', function () { put(cells(), { type: ch.type === 'bar' ? 'line' : 'bar', range: ch.range }); }), b('Remove chart', 'The numbers stay', function () { put(cells(), null); })));
  }
  function draw() { build(); show(); drawChart(); }

  bar.addEventListener('focus', function () { if (!editing) start(); });
  bar.addEventListener('input', show);
  bar.addEventListener('blur', function () { done(true); });
  bar.addEventListener('keydown', function (e) {
    if (e.isComposing) return;
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); done(true); grid.focus(); if (e.key === 'Tab') go(e.shiftKey ? -1 : 1, 0); else go(0, e.shiftKey ? -1 : 1); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); grid.focus(); }
  });
  grid.addEventListener('keydown', function (e) {
    var step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], PageDown: [0, 15], PageUp: [0, -15] }[e.key];
    if (step) { e.preventDefault(); go(step[0], step[1], e.shiftKey); }
    else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); start(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); var q = box(), next = Object.assign({}, cells()); for (var c = q.c0; c <= q.c1; c++) for (var r = q.r0; r <= q.r1; r++) delete next[S.refOf(c, r)]; put(next); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); start(e.key); }
  });
  function at(e) { var t = document.elementFromPoint(e.clientX, e.clientY), td = t && t.closest('td'); return td && grid.contains(td) ? { c: Number(td.dataset.c), r: Number(td.dataset.r) } : null; }
  grid.addEventListener('pointerdown', function (e) {
    var q = at(e), th = e.target.closest('th');
    // While a formula is being typed, a press on a cell writes its name into it.
    if (q && editing && bar.value[0] === '=' && /[-+*/^&=<>(,:]\s*$/.test(bar.value.slice(0, bar.selectionStart))) { e.preventDefault(); var s0 = bar.selectionStart, n = S.refOf(q.c, q.r); bar.setRangeText(n, s0, bar.selectionEnd, 'end'); show(); return; }
    if (q) { done(true); f = q; if (!e.shiftKey) a = { c: q.c, r: q.r }; dragging = e.pointerType !== 'touch'; show(); }
    else if (th) { done(true); var u = S.used(cells()); if (th.dataset.col) { a = { c: Number(th.dataset.col), r: 0 }; f = { c: a.c, r: Math.max(1, u.rows) - 1 }; } else if (th.dataset.row) { a = { c: 0, r: Number(th.dataset.row) }; f = { c: Math.max(1, u.cols) - 1, r: a.r }; } show(); }
  });
  grid.addEventListener('pointermove', function (e) { if (!dragging || !(e.buttons & 1)) { dragging = false; return; } var q = at(e); if (q && (q.c !== f.c || q.r !== f.r)) { f = q; show(); } });
  grid.addEventListener('dblclick', function (e) { if (at(e)) start(); });
  grid.addEventListener('copy', function (e) { copy(e); });
  grid.addEventListener('cut', function (e) { copy(e); var q = box(), next = Object.assign({}, cells()); for (var c = q.c0; c <= q.c1; c++) for (var r = q.r0; r <= q.r1; r++) delete next[S.refOf(c, r)]; put(next); });
  function copy(e) {
    var q = box(), c = ctx.calc(), me = ctx.piece(), lines = [], raw = [];
    for (var r = q.r0; r <= q.r1; r++) { var l = [], w = []; for (var k = q.c0; k <= q.c1; k++) { l.push(c.show(c.cell(me, S.refOf(k, r))).replace(/[\t\n]/g, ' ')); w.push(cells()[S.refOf(k, r)]); } lines.push(l.join('\t')); raw.push(w); }
    clip = { text: lines.join('\n'), raw: raw, c: q.c0, r: q.r0 };
    e.clipboardData.setData('text/plain', clip.text); e.preventDefault();
  }
  grid.addEventListener('paste', function (e) {
    var t = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n').replace(/\n$/, ''), q = box(), next = Object.assign({}, cells()); e.preventDefault();
    var mine = clip && clip.text === t, rows = mine ? clip.raw : t.split('\n').map(function (l) { return l.split('\t'); });
    rows.forEach(function (row, y) { row.forEach(function (v, x) { var c = q.c0 + x, r = q.r0 + y; if (c >= S.MAX.cols || r >= S.MAX.rows) return; var ref = S.refOf(c, r); if (v === undefined || v === '') delete next[ref]; else next[ref] = mine ? moved(v, q.c0 - clip.c, q.r0 - clip.r) : v; }); });
    a = { c: q.c0, r: q.r0 }; f = { c: Math.min(S.MAX.cols - 1, q.c0 + rows[0].length - 1), r: Math.min(S.MAX.rows - 1, q.r0 + rows.length - 1) };
    put(next);
  });
  return { draw: draw, stop: function () { done(true); } };
};
var WHY = { '#LOOP': 'It needs itself to be worked out, so it never ends.', '#DIV/0!': 'It divides by nothing.', '#NAME?': 'There is a word in it that means nothing here.', '#VALUE!': 'It counts with something that is not a number.', '#REF!': 'It points at a cell that is not there.', '#ERROR': 'It cannot be read. Is a bracket or a comma missing?', '#NO PIECE': 'There is no piece with that name.', '#NOT FOUND': 'What it looks for is not in the list.', '#MANY': 'It needs one cell, not several.', '#NUM!': 'That number does not exist.', '#DATE?': 'It needs a date like 2027-01-31.' };

// ── slides ──
EDITORS.slides = function (host, ctx) {
  var i = 0, strip = h('div', { class: 'st-strip', role: 'group', 'aria-label': 'Slides' }), card = h('div', { class: 'st-slide' }), off = null;
  var title = h('input', { class: 'st-in', placeholder: 'Title', 'aria-label': 'Title', oninput: function () { edit('title', title.value); } }), body = h('textarea', { class: 'st-in st-area', rows: 5, placeholder: 'Words. Start a line with - for a list.', 'aria-label': 'Words', oninput: function () { edit('body', body.value); } });
  var piece = h('select', { class: 'st-in', 'aria-label': 'Show another piece on it', onchange: function () { edit('piece', piece.value); } }), notes = h('textarea', { class: 'st-in st-area', rows: 2, placeholder: 'Notes, only for you', 'aria-label': 'Notes, only for you', oninput: function () { edit('notes', notes.value); } });
  function all() { return ctx.data().slides; }
  function put(list, to) { ctx.change({ slides: list.length ? list : [{ title: '', body: '' }] }); i = Math.max(0, Math.min(to, all().length - 1)); draw(); }
  function edit(k, v) { var l = all().map(function (x) { return Object.assign({}, x); }); l[i][k] = v; ctx.change({ slides: l }); paint(); }
  function b(label, name, press) { return h('button', { type: 'button', class: 'st-b', title: name, onclick: press }, label); }
  host.append(h('div', { class: 'st-tools' }, h('button', { type: 'button', class: 'st-b st-main', onclick: present }, 'Show'), b('+ Slide', 'A new slide after this one', function () { var l = all().slice(); l.splice(i + 1, 0, { title: '', body: '' }); put(l, i + 1); title.focus(); }),
    b('◂ Move', 'Move it forward', function () { swap(-1); }), b('Move ▸', 'Move it back', function () { swap(1); }), b('Remove', 'Take this slide out', function () { var l = all().slice(); l.splice(i, 1); put(l, i); }),
    b('From writing', 'Make slides from the headings of a piece of writing', function () { choose(ctx, 'Make slides from', ctx.metas().filter(function (m) { return m.kind === 'doc'; }), 'There is no writing yet.', fromDoc); })), card, strip, title, body, piece, notes);
  function swap(d) { var l = all().slice(), j = i + d; if (j < 0 || j >= l.length) return; var t = l[i]; l[i] = l[j]; l[j] = t; put(l, j); }
  /** Every heading starts a slide, and the lines under it go on it. */
  function fromDoc(m) {
    ctx.load(m.id).then(function (p) {
      var got = [];
      p.data.text.split('\n').forEach(function (raw) { var l = S.lineOf(raw); if (l.kind === 'h') { got.push({ title: l.text, body: '', piece: '' }); return; } if (!got.length) got.push({ title: m.name, body: '', piece: '' }); var at = got[got.length - 1]; if (l.kind === 'piece' && !at.piece) at.piece = l.text; else at.body += raw + '\n'; });
      got.forEach(function (x) { x.body = x.body.trim(); });
      var have = all(), blank = have.length === 1 && !have[0].title && !have[0].body && !have[0].piece;
      put(blank ? got : have.concat(got), blank ? 0 : have.length);
    });
  }
  function fillCard(el, x) { var p = x.piece && ctx.find(x.piece); el.textContent = ''; el.append(h('div', { class: 'st-in-slide' + (x.piece && x.body ? ' two' : '') }, x.title ? h('h2', null, ctx.calc().fill(x.title)) : null, h('div', { class: 'st-slide-body' }, x.body ? words(x.body, ctx, true) : null, x.piece ? view(p, ctx) : null))); }
  function paint() {
    fillCard(card, all()[i]);
    strip.textContent = '';
    all().forEach(function (x, n) { strip.appendChild(h('button', { type: 'button', class: 'st-b', 'aria-pressed': String(n === i), onclick: function () { i = n; draw(); } }, (n + 1) + '. ' + (ctx.calc().fill(x.title) || 'No title').slice(0, 24))); });
  }
  function draw() {
    i = Math.min(i, all().length - 1);
    var x = all()[i];
    piece.textContent = ''; piece.appendChild(h('option', { value: '' }, 'No picture or table'));
    var names = ctx.metas().filter(function (m) { return m.id !== ctx.piece().id; }).map(function (m) { return m.name; });
    if (x.piece && names.indexOf(x.piece) < 0) names.push(x.piece);
    names.forEach(function (n) { piece.appendChild(h('option', { value: n }, 'Show ' + n)); });
    [[title, x.title], [body, x.body], [piece, x.piece], [notes, x.notes]].forEach(function (q) { if (q[0].value !== q[1]) q[0].value = q[1]; });
    paint();
  }
  function present() {
    var n = i, big = h('div', { class: 'st-slide' }), note = h('span', { class: 'st-dim' }), from = document.activeElement;
    var wrap = h('div', { class: 'st-present', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Slides', tabindex: '-1' }, big, h('div', { class: 'st-tools' }, b('◂', 'Back', function () { to(-1); }), note, b('▸', 'Next', function () { to(1); }), b('End', 'End', end)));
    function to(d) { n = Math.max(0, Math.min(all().length - 1, n + d)); fillCard(big, all()[n]); note.textContent = (n + 1) + ' of ' + all().length; }
    function end() { if (off) { off = null; wrap.remove(); if (document.fullscreenElement) document.exitFullscreen().catch(function () {}); i = n; draw(); if (from) from.focus(); } }
    off = end;
    wrap.addEventListener('keydown', function (e) { var k = e.key; if (k === 'ArrowRight' || k === 'PageDown' || (k === ' ' && e.target === wrap)) { e.preventDefault(); to(1); } else if (k === 'ArrowLeft' || k === 'PageUp') { e.preventDefault(); to(-1); } else if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); } });
    big.addEventListener('click', function () { to(1); });
    document.body.appendChild(wrap); to(0); wrap.focus();
    if (wrap.requestFullscreen) wrap.requestFullscreen().catch(function () { /* it fills the window instead */ });
  }
  return { draw: draw, stop: function () { if (off) off(); } };
};

// ── boards ──
function wrapText(t, room) { var out = []; t.split('\n').forEach(function (l) { var line = ''; l.split(' ').forEach(function (w) { if (line && (line + ' ' + w).length > room) { out.push(line); line = w; } else line = line ? line + ' ' + w : w; }); out.push(line); }); return out; }
function shapeEl(it, n) {
  var ink = S.SHADES[it.c], g = s('g', { 'data-n': n }), st = { fill: 'none', stroke: ink, 'stroke-width': 4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
  function say(x, y, room, color, anchor) { var lines = wrapText(it.text, room), t = s('text', { x: x, y: y - (anchor === 'middle' ? (lines.length - 1) * 17 - 10 : 0), fill: color, 'font-size': 28, 'text-anchor': anchor, 'font-family': 'system-ui, sans-serif' }); lines.forEach(function (l, i) { t.appendChild(s('tspan', { x: x, dy: i ? 34 : 0 }, l)); }); g.appendChild(t); }
  if (it.k === 'pen') g.appendChild(s('polyline', Object.assign({ points: it.p.join(' ') }, st)));
  else if (it.k === 'line' || it.k === 'arrow') {
    g.appendChild(s('line', Object.assign({ x1: it.x, y1: it.y, x2: it.x2, y2: it.y2 }, st)));
    if (it.k === 'arrow') { var q = Math.atan2(it.y2 - it.y, it.x2 - it.x), p = function (d) { return (it.x2 - 26 * Math.cos(q + d)) + ',' + (it.y2 - 26 * Math.sin(q + d)); }; g.appendChild(s('polyline', Object.assign({ points: p(0.45) + ' ' + it.x2 + ',' + it.y2 + ' ' + p(-0.45) }, st))); }
  }
  else if (it.k === 'note') { g.appendChild(s('rect', { x: it.x, y: it.y, width: 260, height: 200, rx: 26, fill: ink })); say(it.x + 22, it.y + 46, 16, it.c === 'dark' ? '#f0f0f0' : '#151515', 'start'); }
  else if (it.k === 'text') { g.appendChild(s('rect', { x: it.x - 8, y: it.y - 30, width: Math.max(60, Math.max.apply(null, it.text.split('\n').map(function (l) { return l.length; })) * 15), height: 44, fill: 'transparent' })); say(it.x, it.y, 60, ink, 'start'); }
  else { var fillTo = Object.assign({}, st, { fill: 'rgba(240,240,240,0.05)' }); g.appendChild(it.k === 'box' ? s('rect', Object.assign({ x: it.x, y: it.y, width: it.w, height: it.h, rx: 22 }, fillTo)) : s('ellipse', Object.assign({ cx: it.x + it.w / 2, cy: it.y + it.h / 2, rx: it.w / 2, ry: it.h / 2 }, fillTo))); if (it.text) say(it.x + it.w / 2, it.y + it.h / 2, Math.max(4, Math.floor(it.w / 15)), '#f0f0f0', 'middle'); }
  return g;
}
function boardSvg(d) { var v = s('svg', { viewBox: '0 0 1600 1000', class: 'st-board', role: 'img', 'aria-label': 'Board: ' + (d.items.map(function (i) { return i.text; }).filter(Boolean).join(', ') || d.items.length + ' shapes') }); d.items.forEach(function (it, n) { v.appendChild(shapeEl(it, n)); }); return v; }
function shapeBox(it) {
  if (it.k === 'pen') { var xs = it.p.filter(function (_, i) { return i % 2 === 0; }), ys = it.p.filter(function (_, i) { return i % 2; }), x = Math.min.apply(null, xs), y = Math.min.apply(null, ys); return { x: x, y: y, w: Math.max.apply(null, xs) - x, h: Math.max.apply(null, ys) - y }; }
  if (it.k === 'line' || it.k === 'arrow') return { x: Math.min(it.x, it.x2), y: Math.min(it.y, it.y2), w: Math.abs(it.x2 - it.x), h: Math.abs(it.y2 - it.y) };
  if (it.k === 'note') return { x: it.x, y: it.y, w: 260, h: 200 };
  if (it.k === 'text') return { x: it.x - 8, y: it.y - 30, w: Math.max(60, it.text.length * 15), h: 44 };
  return { x: it.x, y: it.y, w: it.w, h: it.h };
}
EDITORS.board = function (host, ctx) {
  var tool = 'pen', shade = 'silver', sel = -1, drag = null, items = [], area = h('div', { class: 'st-boardbox' }), tools = h('div', { class: 'st-tools', role: 'group', 'aria-label': 'What to draw' }), side = h('div', { class: 'st-tools' }), svg;
  var says = h('input', { class: 'st-in', placeholder: 'Words on it', 'aria-label': 'Words on it', oninput: function () { items[sel].text = says.value.replace(/\\n/g, '\n'); keep(); paint(); } });
  host.append(tools, area, side);
  function keep() { ctx.change({ items: items }); items = copy(ctx.data().items); }
  function copy(l) { return JSON.parse(JSON.stringify(l)); }
  function head() {
    tools.textContent = '';
    [['move', 'Move'], ['pen', 'Pen'], ['box', 'Box'], ['oval', 'Oval'], ['arrow', 'Arrow'], ['line', 'Line'], ['note', 'Note'], ['text', 'Text']].forEach(function (t) { tools.appendChild(h('button', { type: 'button', class: 'st-b', 'aria-pressed': String(tool === t[0]), onclick: function () { tool = t[0]; if (tool !== 'move') sel = -1; head(); paint(); } }, t[1])); });
    tools.appendChild(shadePick(sel >= 0 ? items[sel].c : shade, function (c) { shade = c; if (sel >= 0) { items[sel].c = c; keep(); } head(); paint(); }));
    side.textContent = '';
    if (sel >= 0) {
      if (!/^(pen|line|arrow)$/.test(items[sel].k)) { says.value = items[sel].text.replace(/\n/g, '\\n'); side.appendChild(says); }
      side.append(h('button', { type: 'button', class: 'st-b', onclick: function () { var it = items.splice(sel, 1)[0]; items.push(it); sel = items.length - 1; keep(); paint(); } }, 'To the front'), h('button', { type: 'button', class: 'st-b', onclick: drop }, 'Delete'));
    } else side.append(h('button', { type: 'button', class: 'st-b', onclick: function () { picture(ctx.piece()); } }, 'Save as a picture'), h('span', { class: 'st-dim' }, tool === 'move' ? 'Press a shape to move it.' : 'Draw with the mouse, a pen or a finger.'));
  }
  function drop() { if (sel < 0) return; items.splice(sel, 1); sel = -1; keep(); head(); paint(); }
  function paint() {
    var v = boardSvg({ items: items });
    v.setAttribute('tabindex', '0');
    if (sel >= 0) { var q = shapeBox(items[sel]); v.appendChild(s('rect', { x: q.x - 12, y: q.y - 12, width: q.w + 24, height: q.h + 24, rx: 18, class: 'st-sel' })); if (items[sel].w || items[sel].x2 !== undefined) { var end = items[sel].w ? [q.x + q.w + 12, q.y + q.h + 12] : [items[sel].x2, items[sel].y2]; v.appendChild(s('circle', { cx: end[0], cy: end[1], r: 17, class: 'st-handle' })); } }
    if (svg) svg.replaceWith(v); else area.appendChild(v);
    svg = v;
  }
  function pos(e) { var r = svg.getBoundingClientRect(); return [Math.round((e.clientX - r.left) / r.width * 1600), Math.round((e.clientY - r.top) / r.height * 1000)]; }
  area.addEventListener('pointerdown', function (e) {
    if (e.button) return;
    e.preventDefault(); area.setPointerCapture(e.pointerId);
    var p = pos(e), it = null;
    if (tool === 'move') {
      if (sel >= 0 && e.target.classList.contains('st-handle')) { drag = { size: true, at: p, was: copy(items[sel]) }; return; }
      var g = e.target.closest('[data-n]'); sel = g ? Number(g.dataset.n) : -1;
      if (sel >= 0) drag = { at: p, was: copy(items[sel]) };
      head(); paint(); svg.focus({ preventScroll: true }); return;
    }
    if (tool === 'pen') it = { k: 'pen', c: shade, p: [p[0], p[1]] };
    else if (tool === 'note' || tool === 'text') it = { k: tool, c: tool === 'note' && shade === 'silver' ? 'white' : shade, x: p[0], y: p[1], text: tool === 'note' ? '' : 'Text' };
    else if (tool === 'line' || tool === 'arrow') it = { k: tool, c: shade, x: p[0], y: p[1], x2: p[0], y2: p[1] };
    else it = { k: tool, c: shade, x: p[0], y: p[1], w: 4, h: 4, text: '' };
    items.push(it); drag = { make: true, at: p, it: it }; paint();
  });
  area.addEventListener('pointermove', function (e) {
    if (!drag) return;
    var p = pos(e), dx = p[0] - drag.at[0], dy = p[1] - drag.at[1], it = drag.make ? drag.it : items[sel];
    if (drag.make) {
      if (it.k === 'pen') { var n = it.p.length; if (Math.hypot(p[0] - it.p[n - 2], p[1] - it.p[n - 1]) < 5) return; it.p.push(p[0], p[1]); }
      else if (it.x2 !== undefined) { it.x2 = p[0]; it.y2 = p[1]; }
      else if (it.w) { it.x = Math.min(p[0], drag.at[0]); it.y = Math.min(p[1], drag.at[1]); it.w = Math.max(4, Math.abs(dx)); it.h = Math.max(4, Math.abs(dy)); }
      else { it.x = p[0]; it.y = p[1]; }
    } else if (drag.size) { if (it.w) { it.w = Math.max(20, drag.was.w + dx); it.h = Math.max(20, drag.was.h + dy); } else { it.x2 = drag.was.x2 + dx; it.y2 = drag.was.y2 + dy; } }
    else if (it.k === 'pen') it.p = drag.was.p.map(function (v, i) { return v + (i % 2 ? dy : dx); });
    else { it.x = drag.was.x + dx; it.y = drag.was.y + dy; if (it.x2 !== undefined) { it.x2 = drag.was.x2 + dx; it.y2 = drag.was.y2 + dy; } }
    paint();
  });
  function up() {
    if (!drag) return;
    var d = drag; drag = null;
    if (d.make) {
      var it = d.it, tiny = it.k === 'pen' ? it.p.length < 4 : it.x2 !== undefined ? Math.hypot(it.x2 - it.x, it.y2 - it.y) < 12 : it.w ? it.w < 12 && it.h < 12 : false;
      if (tiny && it.w) { it.w = 220; it.h = 130; tiny = false; } // a press makes one of an ordinary size
      if (tiny) { items.pop(); paint(); return; }
      if (it.k !== 'pen' && it.x2 === undefined) { tool = 'move'; sel = items.length - 1; }
    } else if (JSON.stringify(d.was) === JSON.stringify(items[sel])) return;
    keep(); head(); paint();
    if (d.make && sel >= 0 && !matchMedia('(pointer: coarse)').matches) { says.focus(); says.select(); }
  }
  area.addEventListener('pointerup', up); area.addEventListener('pointercancel', up);
  area.addEventListener('keydown', function (e) {
    var m = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key];
    if (sel < 0) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); drop(); }
    else if (m) { e.preventDefault(); var it = items[sel]; if (it.p) it.p = it.p.map(function (v, i) { return v + m[i % 2]; }); else { it.x += m[0]; it.y += m[1]; if (it.x2 !== undefined) { it.x2 += m[0]; it.y2 += m[1]; } } keep(); paint(); svg.focus(); }
  });
  return { draw: function () { if (drag) return; items = copy(ctx.data().items); if (sel >= items.length) sel = -1; head(); paint(); } };
};
function picture(p) {
  var v = boardSvg(p.data); v.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); v.setAttribute('width', 1600); v.setAttribute('height', 1000);
  v.insertBefore(s('rect', { width: 1600, height: 1000, fill: '#151515' }), v.firstChild);
  var img = new Image();
  img.onload = function () { var c = h('canvas', { width: 1600, height: 1000 }); c.getContext('2d').drawImage(img, 0, 0); c.toBlob(function (b) { saveAs(b, p.name + '.png'); }); };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(v));
}

// ── 3D ──
/**
 * Draws a solid on a canvas, point by point, nearest first. Returns which part is at each point, for pressing on it.
 * look: { a: around, b: from above, zoom }. Where two faces meet at an angle a line is drawn, as in a technical drawing.
 */
function drawSolid(cv, ps, data, look, sel) {
  var dpr = Math.min(2, window.devicePixelRatio || 1), W = Math.max(60, Math.round(cv.clientWidth * dpr)), H = Math.max(60, Math.round(cv.clientHeight * dpr));
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  var g = cv.getContext('2d'), img = g.createImageData(W, H), px = img.data, deep = new Float32Array(W * H).fill(-1e9), id = new Int32Array(W * H).fill(-1);
  var ca = Math.cos(look.a), sa = Math.sin(look.a), cb = Math.cos(look.b), sb = Math.sin(look.b);
  var q = ps.length ? S.boundsOf(ps) : { lo: [-20, -20, 0], hi: [20, 20, 20] }, mid = [0, 1, 2].map(function (k) { return (q.lo[k] + q.hi[k]) / 2; }), size = Math.hypot(q.hi[0] - q.lo[0], q.hi[1] - q.lo[1], q.hi[2] - q.lo[2]) || 1, k = look.zoom * Math.min(W, H) * 0.86 / size;
  function turn(v) { var x = v[0] * ca + v[1] * sa, y = -v[0] * sa + v[1] * ca; return [x, v[2] * cb + y * sb, v[2] * sb - y * cb]; } // right, up, towards you
  function at(v) { var t = turn([v[0] - mid[0], v[1] - mid[1], v[2] - mid[2]]); return [W / 2 + t[0] * k, H / 2 - t[1] * k, t[2]]; }
  var faces = [];
  ps.forEach(function (p, n) {
    var d = turn(p.n); if (d[2] <= 0) return;
    var hex = S.SHADES[data.parts[p.part] ? data.parts[p.part].c : 'silver'], light = Math.min(1.12, 0.42 + 0.34 * d[2] + 0.34 * Math.max(0, d[1]) + 0.14 * Math.max(0, -d[0]));
    faces[n] = { n: p.n, part: p.part, rgb: [1, 3, 5].map(function (i) { return parseInt(hex.slice(i, i + 2), 16) * light; }) };
    var v = p.v.map(at);
    for (var i = 1; i < v.length - 1; i++) fill(v[0], v[i], v[i + 1], n);
  });
  function fill(a, b, c, n) {
    var det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(det) < 1e-9) return;
    var x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0]))), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) {
      var X = x + 0.5 - a[0], Y = y + 0.5 - a[1], u = (X * (c[1] - a[1]) - (c[0] - a[0]) * Y) / det, w = ((b[0] - a[0]) * Y - X * (b[1] - a[1])) / det;
      if (u < -1e-6 || w < -1e-6 || u + w > 1.000001) continue;
      var z = a[2] + u * (b[2] - a[2]) + w * (c[2] - a[2]), i = y * W + x;
      if (z > deep[i]) { deep[i] = z; id[i] = n; }
    }
  }
  function edge(i, j) { var A = id[i], B = id[j]; if (A === B) return 0; if (A < 0 || B < 0) return 1; var m = faces[A].n, o = faces[B].n; return m[0] * o[0] + m[1] * o[1] + m[2] * o[2] < 0.9 || Math.abs(deep[i] - deep[j]) > size * 0.03 ? 1 : 0; }
  for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
    var i = y * W + x, f = faces[id[i]];
    if (!f) continue;
    var e = (x + 1 < W && edge(i, i + 1)) || (y + 1 < H && edge(i, i + W)) || (x && edge(i, i - 1)) ? 0.35 : f.part === sel ? 1.18 : 1;
    px[i * 4] = f.rgb[0] * e; px[i * 4 + 1] = f.rgb[1] * e; px[i * 4 + 2] = f.rgb[2] * e; px[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return { part: function (x, y) { var f = faces[id[Math.round(y * dpr) * W + Math.round(x * dpr)]]; return f ? f.part : -1; }, at: at, g: g, dpr: dpr, scale: k / dpr };
}
EDITORS.model = function (host, ctx) {
  var look = { a: 0.7, b: 0.5, zoom: 1 }, sel = 0, mesh = [], shot = null, ask = 0, cv = h('canvas', { class: 'st-canvas', tabindex: '0', role: 'img', 'aria-label': 'The model. Drag or use the arrow keys to turn it.' });
  var add = h('div', { class: 'st-tools', role: 'group', 'aria-label': 'Add a shape' }), list = h('div', { class: 'st-tools', role: 'group', 'aria-label': 'Parts' }), form = h('div', { class: 'st-fields' }), foot = h('p', { class: 'st-dim st-foot', role: 'status' });
  var PART = { box: 'Box', cylinder: 'Cylinder', cone: 'Cone', ball: 'Ball', wedge: 'Wedge', ring: 'Ring' };
  host.append(add, h('div', { class: 'st-3d' }, cv, h('div', { class: 'st-zoom' }, zoom('+', 'Nearer', 1.25), zoom('−', 'Farther', 0.8), h('button', { type: 'button', class: 'st-b', title: 'From above', onclick: function () { look.a = 0; look.b = 1.5707; spin(); } }, 'Top'), h('button', { type: 'button', class: 'st-b', title: 'From the front', onclick: function () { look.a = 0; look.b = 0; spin(); } }, 'Front'))), foot, list, form);
  function zoom(t, name, by) { return h('button', { type: 'button', class: 'st-b', 'aria-label': name, title: name, onclick: function () { look.zoom = Math.max(0.3, Math.min(8, look.zoom * by)); spin(); } }, t); }
  S.PARTS.forEach(function (k) {
    add.appendChild(h('button', { type: 'button', class: 'st-b', onclick: function () {
      // On top of what is there, so that it is in sight and touches.
      var q = mesh.length ? S.boundsOf(mesh) : null, side = q ? Math.max(5, Math.round(Math.min(q.hi[0] - q.lo[0], q.hi[1] - q.lo[1]) / 2)) : 30;
      var l = parts(); l.push({ k: k, w: side, d: side, h: side, x: q ? Math.round((q.lo[0] + q.hi[0]) / 2) : 0, y: q ? Math.round((q.lo[1] + q.hi[1]) / 2) : 0, z: q ? Math.round(q.hi[2] * 100) / 100 : 0, c: 'silver' });
      sel = l.length - 1; put(l);
    } }, '+ ' + PART[k]));
  });
  function parts() { return JSON.parse(JSON.stringify(ctx.data().parts)); }
  function put(l) { ctx.change({ parts: l }); draw(); }
  function spin() { if (!ask) ask = requestAnimationFrame(function () { ask = 0; render(); }); }
  function render() {
    if (!cv.clientWidth) return;
    shot = drawSolid(cv, mesh, ctx.data(), look, sel);
    var p = ctx.data().parts[sel]; if (!p) return;
    // The part being changed, a hole above all, as thin lines over the solid.
    var g = shot.g, c = ctx.calc(), one = S.mesh({ parts: [Object.assign({}, p, { hole: false })] }, c.num), seen = {};
    g.lineWidth = shot.dpr; g.strokeStyle = p.hole ? '#ff9aa8' : 'rgba(240,240,240,.55)'; g.setLineDash(p.hole ? [5 * shot.dpr, 4 * shot.dpr] : []); g.beginPath();
    one.forEach(function (f) { f.v.forEach(function (v, i) { var u = f.v[(i + 1) % f.v.length], a = v.map(function (n) { return n.toFixed(3); }).join(), b = u.map(function (n) { return n.toFixed(3); }).join(), key = a < b ? a + b : b + a, was = seen[key]; if (!was) { seen[key] = { n: f.n, v: v, u: u }; return; } if (was.n[0] * f.n[0] + was.n[1] * f.n[1] + was.n[2] * f.n[2] < 0.7) { var s0 = shot.at(v), s1 = shot.at(u); g.moveTo(s0[0], s0[1]); g.lineTo(s1[0], s1[1]); } }); });
    g.stroke(); g.setLineDash([]);
  }
  function fields() {
    var p = ctx.data().parts[sel]; form.textContent = '';
    if (!p) { form.appendChild(h('p', { class: 'st-dim' }, 'Press + Box to start.')); return; }
    function set(k, v) { var l = parts(); l[sel][k] = v; ctx.change({ parts: l }); reshape(); }
    function field(k, label, from, to) {
      var err = h('small', { class: 'st-bad' }), v = p[k], i = h('input', { class: 'st-in', value: String(v), inputmode: 'text', 'aria-label': label, oninput: function () {
        var t = i.value.trim().replace(',', '.'), ok = t[0] === '=' ? !(err.textContent = ctx.calc().problem(t)) : t !== '' && isFinite(Number(t));
        if (t[0] !== '=') err.textContent = ok ? '' : 'A number, or =Sheet!B4';
        if (ok) set(k, t[0] === '=' ? t : Number(t));
      } });
      if (typeof v === 'string') err.textContent = ctx.calc().problem(v);
      i.addEventListener('keydown', function (e) { if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && i.value.trim()[0] !== '=') { e.preventDefault(); i.value = String(Math.round((Number(i.value) + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1)) * 100) / 100); i.dispatchEvent(new Event('input')); } });
      return h('label', { class: 'st-field' }, label, i, err);
    }
    form.append(h('div', { class: 'st-three' }, field('w', 'Width'), field('d', 'Depth'), field('h', 'Height')), h('div', { class: 'st-three' }, field('x', 'Right'), field('y', 'Back'), field('z', 'Up')), h('div', { class: 'st-three' }, field('rx', 'Tip (°)'), field('ry', 'Lean (°)'), field('rz', 'Turn (°)')),
      h('div', { class: 'st-tools' }, shadePick(p.c, function (c) { var l = parts(); l[sel].c = c; put(l); }), h('label', { class: 'st-check' }, h('input', { type: 'checkbox', checked: p.hole, onchange: function (e) { var l = parts(); l[sel].hole = e.target.checked; put(l); } }), 'Hole: cut it out'),
        h('button', { type: 'button', class: 'st-b', onclick: function () { var l = parts(), n = Object.assign({}, l[sel]); if (typeof n.x === 'number') n.x += 10; l.push(n); sel = l.length - 1; put(l); } }, 'Copy'), h('button', { type: 'button', class: 'st-b', onclick: function () { var l = parts(); l.splice(sel, 1); sel = Math.max(0, sel - 1); put(l); } }, 'Delete')));
  }
  function reshape() {
    var c = ctx.calc(); mesh = S.mesh(ctx.data(), c.num); var m = S.measure(mesh);
    foot.textContent = mesh.length ? m.width + ' × ' + m.depth + ' × ' + m.height + ' mm, ' + m.volume + ' cm³' : 'Nothing solid yet.';
    render();
  }
  function draw() {
    sel = Math.min(sel, Math.max(0, ctx.data().parts.length - 1)); reshape(); list.textContent = '';
    ctx.data().parts.forEach(function (p, n) { list.appendChild(h('button', { type: 'button', class: 'st-b', 'aria-pressed': String(n === sel), onclick: function () { sel = n; draw(); } }, (n + 1) + '. ' + PART[p.k] + (p.hole ? ' (hole)' : ''))); });
    if (!form.contains(document.activeElement) || !form.querySelector('input:focus')) fields();
  }
  var drag = null, fingers = {};
  cv.addEventListener('pointerdown', function (e) { cv.setPointerCapture(e.pointerId); fingers[e.pointerId] = [e.clientX, e.clientY]; drag = { x: e.clientX, y: e.clientY, far: 0 }; });
  cv.addEventListener('pointermove', function (e) {
    if (!drag || !fingers[e.pointerId]) return;
    var ids = Object.keys(fingers), gap = function () { var p = ids.map(function (i) { return fingers[i]; }); return Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]); }, was = ids.length > 1 ? gap() : 0;
    fingers[e.pointerId] = [e.clientX, e.clientY];
    if (ids.length > 1) { look.zoom = Math.max(0.3, Math.min(8, look.zoom * gap() / (was || 1))); drag.far = 99; }
    else { look.a -= (e.clientX - drag.x) * 0.01; look.b = Math.max(-1.5707, Math.min(1.5707, look.b + (e.clientY - drag.y) * 0.01)); drag.far += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y); }
    drag.x = e.clientX; drag.y = e.clientY; spin();
  });
  function up(e) { delete fingers[e.pointerId]; if (drag && drag.far < 5 && shot && e.type === 'pointerup') { var r = cv.getBoundingClientRect(), p = shot.part(e.clientX - r.left, e.clientY - r.top); if (p >= 0) { sel = p; draw(); } } drag = Object.keys(fingers).length ? { x: e.clientX, y: e.clientY, far: 99 } : null; if (drag) { var o = fingers[Object.keys(fingers)[0]]; drag.x = o[0]; drag.y = o[1]; } }
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', function (e) { e.preventDefault(); look.zoom = Math.max(0.3, Math.min(8, look.zoom * Math.exp(-e.deltaY * 0.0015))); spin(); }, { passive: false });
  cv.addEventListener('keydown', function (e) { var m = { ArrowLeft: [0.15, 0], ArrowRight: [-0.15, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] }[e.key]; if (m) { e.preventDefault(); look.a += m[0]; look.b = Math.max(-1.5707, Math.min(1.5707, look.b + m[1])); spin(); } });
  var ro = new ResizeObserver(spin); ro.observe(cv);
  return { draw: draw, stop: function () { ro.disconnect(); cancelAnimationFrame(ask); } };
};

// ── calendars ──
function niceDay(d) { return new Date(d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: d.slice(0, 4) === S.today().slice(0, 4) ? undefined : 'numeric' }); }
EDITORS.calendar = function (host, ctx) {
  var day = S.today(), month = day.slice(0, 7), title = h('b', { class: 'st-month' }), grid = h('div', { class: 'st-days' }), list = h('div', { class: 'st-list' }), head = h('h3');
  var time = h('input', { class: 'st-in', type: 'time', 'aria-label': 'Time, empty for the whole day' }), mins = h('select', { class: 'st-in', 'aria-label': 'How long' }, [15, 30, 45, 60, 90, 120, 180, 240, 480].map(function (m) { return h('option', { value: m, selected: m === 60 }, m < 60 ? m + ' min' : m / 60 + ' h'); })), what = h('input', { class: 'st-in st-grow', placeholder: 'What is on', 'aria-label': 'What is on' });
  function step(n) { var d = new Date(month + '-15T12:00:00'); d.setMonth(d.getMonth() + n); month = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); draw(); }
  host.append(h('div', { class: 'st-tools' }, h('button', { type: 'button', class: 'st-b', 'aria-label': 'Month before', onclick: function () { step(-1); } }, '◂'), title, h('button', { type: 'button', class: 'st-b', 'aria-label': 'Next month', onclick: function () { step(1); } }, '▸'), h('button', { type: 'button', class: 'st-b', onclick: function () { day = S.today(); month = day.slice(0, 7); draw(); } }, 'Today')), grid, head, list,
    h('form', { class: 'st-tools', onsubmit: function (e) { e.preventDefault(); if (!what.value.trim()) { what.focus(); return; } ctx.change({ events: ctx.data().events.concat({ date: day, time: time.value, mins: Number(mins.value), title: what.value.trim() }) }); what.value = ''; draw(); } }, what, time, mins, h('button', { class: 'st-b st-main' }, 'Add')));
  /** Tasks with a day on them, from every list of tasks, stand in every calendar. */
  function due() { var out = []; ctx.metas().forEach(function (m) { if (m.kind !== 'tasks') return; var p = ctx.find(m.name); if (p) p.data.tasks.forEach(function (t) { if (t.due) out.push({ date: t.due, title: t.title, done: t.state === 'done', from: m.name }); }); }); return out; }
  function draw() {
    var d = ctx.data().events, t = due(), first = new Date(month + '-01T12:00:00'), monday = (first.getDay() + 6) % 7;
    title.textContent = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    grid.textContent = '';
    for (var w = 0; w < 7; w++) grid.appendChild(h('span', { class: 'st-dim', 'aria-hidden': 'true' }, new Date(2024, 0, 1 + w).toLocaleDateString(undefined, { weekday: 'short' })));
    for (var i = 0; i < 42; i++) {
      var q = new Date(first); q.setDate(1 - monday + i);
      var key = q.getFullYear() + '-' + String(q.getMonth() + 1).padStart(2, '0') + '-' + String(q.getDate()).padStart(2, '0');
      if (i === 35 && key.slice(0, 7) !== month) break;
      var on = d.filter(function (e) { return e.date === key; }), todo = t.filter(function (e) { return e.date === key && !e.done; });
      grid.appendChild(h('button', { type: 'button', class: 'st-day' + (key.slice(0, 7) === month ? '' : ' out') + (key === S.today() ? ' today' : ''), 'data-day': key, 'aria-pressed': String(key === day), 'aria-label': niceDay(key) + (on.length + todo.length ? ', ' + (on.length + todo.length) + ' on it' : ''), onclick: function () { day = this.dataset.day; month = day.slice(0, 7); draw(); grid.querySelector('[aria-pressed=true]').focus(); } },
        h('span', { class: 'st-date' }, String(q.getDate())), on.slice(0, 2).map(function (e) { return h('small', null, e.title); }), todo.slice(0, 1).map(function (e) { return h('small', { class: 'task' }, e.title); }), on.length + todo.length ? h('i', { class: 'st-pip' }) : null));
    }
    head.textContent = niceDay(day); list.textContent = '';
    var any = false;
    d.forEach(function (e, n) {
      if (e.date !== day) return; any = true;
      var change = function (k, v) { var l = d.map(function (x) { return Object.assign({}, x); }); l[n][k] = v; ctx.change({ events: l }); draw(); };
      list.appendChild(h('div', { class: 'st-row' }, h('input', { class: 'st-in', type: 'time', value: e.time, 'aria-label': 'Time', onchange: function (x) { change('time', x.target.value); } }), h('input', { class: 'st-in st-grow', value: e.title, 'aria-label': 'What', onchange: function (x) { change('title', x.target.value); } }), h('input', { class: 'st-in', type: 'date', value: e.date, 'aria-label': 'Day', onchange: function (x) { if (x.target.value) { day = x.target.value; month = day.slice(0, 7); change('date', day); } } }), h('span', { class: 'st-dim' }, e.time ? (e.mins < 60 ? e.mins + ' min' : Math.round(e.mins / 6) / 10 + ' h') : 'whole day'), h('button', { type: 'button', class: 'st-b', 'aria-label': 'Delete ' + e.title, onclick: function () { ctx.change({ events: d.filter(function (_, k) { return k !== n; }) }); draw(); } }, '×')));
    });
    t.forEach(function (e) { if (e.date !== day) return; any = true; list.appendChild(h('div', { class: 'st-row' }, h('span', { class: 'st-grow' + (e.done ? ' st-gone' : '') }, e.title), h('button', { type: 'button', class: 'st-b', onclick: function () { ctx.open(e.from); } }, 'In ' + e.from))); });
    if (!any) list.appendChild(h('p', { class: 'st-dim' }, 'Nothing on this day.'));
  }
  return { draw: draw };
};

// ── tasks ──
EDITORS.tasks = function (host, ctx) {
  var quick = h('input', { class: 'st-in st-grow', placeholder: 'New task. @sam and due 2027-01-31 work too', 'aria-label': 'New task' }), bar = h('div', { class: 'st-meter', role: 'img' }), cols = h('div', { class: 'st-cols' }), held = -1;
  host.append(h('form', { class: 'st-tools', onsubmit: function (e) { e.preventDefault(); var got = S.add('tasks', ctx.data(), quick.value); if (got.added) { ctx.change(got.data); quick.value = ''; draw(); } } }, quick, h('button', { class: 'st-b st-main' }, 'Add')), bar, cols);
  function set(n, k, v) { ctx.change({ tasks: ctx.data().tasks.map(function (t, i) { var o = Object.assign({}, t); if (i === n) o[k] = v; return o; }) }); draw(); }
  function draw() {
    var all = ctx.data().tasks, done = all.filter(function (t) { return t.state === 'done'; }).length, part = all.length ? Math.round(100 * done / all.length) : 0;
    bar.textContent = ''; bar.appendChild(h('i', { style: 'width:' + part + '%' })); bar.setAttribute('aria-label', done + ' of ' + all.length + ' done');
    cols.textContent = '';
    [['todo', 'To do'], ['doing', 'Doing'], ['done', 'Done']].forEach(function (c) {
      var col = h('section', { class: 'st-col', 'data-state': c[0], ondragover: function (e) { if (held >= 0) e.preventDefault(); }, ondrop: function (e) { e.preventDefault(); if (held >= 0) { var n = held; held = -1; set(n, 'state', c[0]); } } }, h('h3', null, c[1] + ' ' + all.filter(function (t) { return t.state === c[0]; }).length));
      all.forEach(function (t, n) {
        if (t.state !== c[0]) return;
        var late = t.due && t.due < S.today() && t.state !== 'done';
        col.appendChild(h('div', { class: 'st-task', draggable: 'true', ondragstart: function (e) { held = n; e.dataTransfer.setData('text/plain', t.title); }, ondragend: function () { held = -1; } },
          h('div', { class: 'st-row' }, h('input', { type: 'checkbox', checked: t.state === 'done', 'aria-label': 'Done: ' + t.title, onchange: function (e) { set(n, 'state', e.target.checked ? 'done' : 'todo'); } }), h('input', { class: 'st-plain st-grow' + (t.state === 'done' ? ' st-gone' : ''), value: t.title, title: t.title, 'aria-label': 'Task', onchange: function (e) { if (e.target.value.trim()) set(n, 'title', e.target.value); else draw(); } }), h('button', { type: 'button', class: 'st-b st-x', 'aria-label': 'Delete ' + t.title, onclick: function () { ctx.change({ tasks: all.filter(function (_, i) { return i !== n; }) }); draw(); } }, '×')),
          h('div', { class: 'st-row' }, h('input', { class: 'st-plain st-who', value: t.who ? '@' + t.who : '', placeholder: '@who', 'aria-label': 'Who', onchange: function (e) { set(n, 'who', e.target.value.replace(/^@/, '')); } }), h('input', { class: 'st-plain' + (late ? ' st-bad' : ''), type: 'date', value: t.due, 'aria-label': late ? 'Due, it is late' : 'Due', onchange: function (e) { set(n, 'due', e.target.value); } }), late ? h('small', { class: 'st-bad' }, 'late') : null,
            c[0] === 'done' ? null : h('button', { type: 'button', class: 'st-b st-x', onclick: function () { set(n, 'state', c[0] === 'todo' ? 'doing' : 'todo'); } }, c[0] === 'todo' ? 'Start' : 'Not yet'))));
      });
      cols.appendChild(col);
    });
  }
  return { draw: draw };
};

// ── forms ──
function formResults(d) {
  return h('div', null, d.questions.map(function (q, n) {
    var a = d.answers.map(function (r) { return r[n]; }).filter(Boolean), box = h('div', { class: 'st-result' }, h('b', null, q.q));
    if (!a.length) box.appendChild(h('p', { class: 'st-dim' }, 'No answers yet.'));
    else if (q.type === 'number') { var v = a.map(Number).filter(isFinite); box.appendChild(h('p', null, v.length ? 'Average ' + Math.round(v.reduce(function (x, y) { return x + y; }, 0) / v.length * 100) / 100 + ', from ' + Math.min.apply(null, v) + ' to ' + Math.max.apply(null, v) : 'No numbers')); }
    else if (q.type === 'text') a.slice(-5).forEach(function (t) { box.appendChild(h('p', null, t)); });
    else (q.type === 'yes/no' ? ['yes', 'no'] : q.options).forEach(function (o) { var c = a.filter(function (x) { return x === o; }).length; box.appendChild(h('div', { class: 'st-count' }, h('span', null, o), h('div', { class: 'st-meter' }, h('i', { style: 'width:' + 100 * c / a.length + '%' })), h('span', { class: 'st-dim' }, String(c)))); });
    return box;
  }));
}
EDITORS.form = function (host, ctx) {
  var tab = ctx.data().questions.length ? 'answer' : 'ask', tabs = h('div', { class: 'st-tools', role: 'group', 'aria-label': 'Form' }), body = h('div');
  host.append(tabs, body);
  function put(q, a) { ctx.change({ questions: q, answers: a || ctx.data().answers }); draw(); }
  function draw() {
    var d = ctx.data(); tabs.textContent = ''; body.textContent = '';
    [['ask', 'Questions'], ['answer', 'Fill in'], ['seen', 'Answers ' + d.answers.length]].forEach(function (t) { tabs.appendChild(h('button', { type: 'button', class: 'st-b', 'aria-pressed': String(tab === t[0]), onclick: function () { tab = t[0]; draw(); } }, t[1])); });
    if (tab === 'ask') {
      d.questions.forEach(function (q, n) {
        function set(k, v) { put(d.questions.map(function (x, i) { var o = Object.assign({}, x); if (i === n) o[k] = v; return o; })); }
        body.appendChild(h('div', { class: 'st-row st-q' }, h('input', { class: 'st-in st-grow', value: q.q, 'aria-label': 'Question ' + (n + 1), onchange: function (e) { set('q', e.target.value); } }), h('select', { class: 'st-in', 'aria-label': 'Kind of answer', onchange: function (e) { set('type', e.target.value); } }, ['text', 'number', 'yes/no', 'choice'].map(function (t) { return h('option', { value: t, selected: t === q.type }, t); })),
          q.type === 'choice' ? h('input', { class: 'st-in st-grow', value: q.options.join(' | '), placeholder: 'pizza | soup', 'aria-label': 'The choices, with | between them', onchange: function (e) { set('options', e.target.value.split('|')); } }) : null,
          h('button', { type: 'button', class: 'st-b', 'aria-label': 'Delete question ' + (n + 1), onclick: function () { put(d.questions.filter(function (_, i) { return i !== n; }), d.answers.map(function (r) { return r.filter(function (_, i) { return i !== n; }); })); } }, '×')));
      });
      body.appendChild(h('form', { class: 'st-tools', onsubmit: function (e) { e.preventDefault(); var i = e.target.elements[0]; if (!i.value.trim()) return; put(d.questions.concat({ q: i.value.trim(), type: 'text', options: [] }), d.answers.map(function (r) { return r.concat(''); })); body.querySelector('form input').focus(); } }, h('input', { class: 'st-in st-grow', placeholder: 'A new question', 'aria-label': 'A new question' }), h('button', { class: 'st-b st-main' }, 'Add')));
    } else if (tab === 'answer') {
      if (!d.questions.length) { body.appendChild(h('p', { class: 'st-dim' }, 'Ask something first.')); return; }
      var f = h('form', { class: 'st-fill', onsubmit: function (e) { e.preventDefault(); var row = d.questions.map(function (_, n) { return new FormData(f).get('q' + n) || ''; }); if (!row.some(Boolean)) { ctx.say('Nothing is filled in yet.'); return; } ctx.change({ questions: d.questions, answers: ctx.data().answers.concat([row]) }); draw(); ctx.say('Kept. The next one can fill it in.'); } },
        d.questions.map(function (q, n) { var pick = q.type === 'yes/no' ? ['yes', 'no'] : q.options; return q.type === 'choice' || q.type === 'yes/no' ? h('fieldset', null, h('legend', null, q.q), pick.map(function (o) { return h('label', { class: 'st-check' }, h('input', { type: 'radio', name: 'q' + n, value: o }), o); })) : h('label', null, q.q, h('input', { class: 'st-in', name: 'q' + n, type: q.type === 'number' ? 'number' : 'text', step: 'any' })); }), h('button', { class: 'st-b st-main' }, 'Send answer'));
      body.appendChild(f);
    } else {
      body.append(formResults(d), d.answers.length ? h('div', { class: 'st-tools' }, h('button', { type: 'button', class: 'st-b', title: 'The answers as they are now, to count with', onclick: function () { var cells = {}; [d.questions.map(function (q) { return q.q; })].concat(d.answers).forEach(function (r, y) { r.forEach(function (v, x) { if (v) cells[S.refOf(x, y)] = v[0] === '=' ? ' ' + v : v; }); }); ctx.make('sheet', ctx.piece().name + ' answers', { cells: cells }); } }, 'Make a sheet of them')) : null);
      d.answers.forEach(function (r, n) { body.appendChild(h('div', { class: 'st-row' }, h('span', { class: 'st-grow' }, r.filter(Boolean).join(', ')), h('button', { type: 'button', class: 'st-b', 'aria-label': 'Delete answer ' + (n + 1), onclick: function () { put(d.questions, d.answers.filter(function (_, i) { return i !== n; })); } }, '×'))); });
    }
  }
  return { draw: draw };
};
`;
