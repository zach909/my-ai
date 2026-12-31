/**
 * The Terminal page (/terminal): the person's own shells, one tab each, drawn by TerminalScreen. What a shell prints is
 * set as text, never as markup.
 */
import { TerminalScreen } from './terminal-screen.js';

export const TERMINAL_PAGE = String.raw`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Terminal</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; height:100vh; background:#0e0e0e; color:#f0f0f0; overflow:hidden; }
  main { position:relative; z-index:2; box-sizing:border-box; height:100vh; padding:16px; display:flex; flex-direction:column; gap:12px; }
  header { display:flex; flex-wrap:wrap; align-items:center; gap:10px; padding:0 8px; }
  h1 { font-size:22px; margin:0; }
  a.nc-btn { text-decoration:none; }
  .nc-btn { padding:7px 14px; font-size:14px; } .nc-btn.on { background:rgba(185,185,185,.28); border-color:rgba(185,185,185,.7); } .nc-btn.sure { color:#ff9aa8; border-color:rgba(255,154,168,.6); }
  #tabs { display:flex; flex-wrap:wrap; gap:8px; flex:1; min-width:0; } #tabs .nc-btn { max-width:240px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  #status { font-size:14px; } #status:empty { display:none; } .bad { color:#ff9aa8; }
  #off { background:rgba(12,12,12,.72); max-width:560px; margin:auto; padding:28px; border-radius:32px; display:grid; gap:14px; justify-items:start; line-height:1.55; } #off h2, #off p { margin:0; }
  #frame { position:relative; flex:1; min-height:0; border-radius:32px; padding:16px 18px; background:rgba(12,12,12,.88); cursor:text; }
  #frame:focus-within { border-color:rgba(185,185,185,.5); }
  #view { height:100%; overflow-y:auto; overflow-x:hidden; scrollbar-width:thin; }
  #view, #probe { font-family:ui-monospace, 'DejaVu Sans Mono', 'Liberation Mono', Menlo, Consolas, monospace; font-size:14px; line-height:18px; font-variant-ligatures:none; }
  .row { height:18px; white-space:pre; overflow:hidden; } .wide { display:inline-block; width:2ch; overflow:hidden; vertical-align:top; height:18px; }
  .cur { outline:1px solid #b9b9b9; outline-offset:-1px; } #frame:focus-within .cur { background:#d8d8d8 !important; color:#0e0e0e !important; }
  #view ::selection { background:rgba(216,216,216,.35); }
  #probe { position:absolute; visibility:hidden; white-space:pre; }
  #keys { position:absolute; left:18px; top:16px; width:1px; height:18px; padding:0; border:0; opacity:0; resize:none; pointer-events:none; }
  [hidden] { display:none !important; }
</style>
</head>
<body class="nc-soft">
<main>
  <header><a class="nc-btn" href="/">Chat</a><h1>Terminal</h1><div id="tabs" role="group" aria-label="Terminals"></div><div id="status" role="status"></div><button class="nc-btn" id="close" hidden>Close this one</button><button class="nc-btn" id="turnoff" hidden>Turn off</button></header>
  <section class="nc-glass" id="off" hidden>
    <h2>The terminal is off</h2>
    <p>Turn it on to run commands on this computer from here. They run as you, with everything you can do, and nothing asks first.</p>
    <p class="nc-dim">It only works on this computer, for the owner or an admin. The AI cannot see it or type in it.</p>
    <button class="nc-btn primary" id="turnon">Turn on the terminal</button>
  </section>
  <section class="nc-glass" id="frame" hidden>
    <span id="probe" aria-hidden="true">MMMMMMMMMMMMMMMMMMMM</span>
    <textarea id="keys" aria-label="Type in the terminal. Ctrl+Shift+Up leaves it." autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false"></textarea>
    <div id="view"><div id="back"></div><div id="live"></div></div>
  </section>
</main>
<script>
(function () {
  ${TerminalScreen.toString()}
  var $ = function (id) { return document.getElementById(id); };
  var tabs = [], now = null, on = false, size = { cols: 80, rows: 24 };
  var ROW = 18;
  // No blue and no orange (the app's look); a program that asks for an exact colour gets it.
  var PALETTE = ['#4a4a4a', '#ff9aa8', '#8fe3a8', '#dfe5a0', '#c4c4c4', '#dcb8e6', '#b5dccb', '#d8d8d8', '#7c7c7c', '#ffb9c3', '#b4f0c6', '#eef2bf', '#e4e4e4', '#ecd4f2', '#d2ebe0', '#ffffff'];

  // Behind text: darker, so the ordinary light text stays readable on them.
  var BEHIND = ['#2a2a2a', '#7a3a44', '#2f6b45', '#66692f', '#4c4c4c', '#6a4f73', '#3f6656', '#d8d8d8'];

  function status(t) { $('status').textContent = t || ''; $('status').className = t ? 'bad' : ''; }
  function answer(r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j && j.error || 'HTTP ' + r.status); return j; }); }
  function post(body) { return fetch('/api/terminal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(answer); }
  function fail(e) { status(e.message); }

  /* ---------- drawing ---------- */
  function css(n) {
    if (n < 16) return PALETTE[n];
    if (n >= 0x1000000) return '#' + (n - 0x1000000).toString(16).padStart(6, '0');
    if (n >= 232) { var g = 8 + (n - 232) * 10; return 'rgb(' + g + ',' + g + ',' + g + ')'; }
    var step = function (v) { return v ? 55 + v * 40 : 0; };
    n -= 16;
    return 'rgb(' + step(Math.floor(n / 36)) + ',' + step(Math.floor(n / 6) % 6) + ',' + step(n % 6) + ')';
  }
  function paint(el, s) {
    var fg = s.fg < 0 ? null : css(s.fg), bg = s.bg < 0 ? null : s.bg < 8 ? BEHIND[s.bg] : css(s.bg);
    if (s.flip) { var was = fg; fg = bg || '#0e0e0e'; bg = was || '#f0f0f0'; }
    if (s.hide) fg = 'transparent';
    if (fg) el.style.color = fg;
    if (bg) el.style.background = bg;
    if (s.bold) el.style.fontWeight = '700';
    if (s.dim) el.style.opacity = '.65';
    if (s.italic) el.style.fontStyle = 'italic';
    if (s.under || s.strike) el.style.textDecoration = (s.under ? 'underline ' : '') + (s.strike ? 'line-through' : '');
  }
  function fill(el, row, cursor) {
    el.textContent = '';
    var end = row.ch.length;
    // Spaces at the end are left out, so copied text has none.
    while (end > 0 && end - 1 > cursor && row.ch[end - 1] === ' ' && row.st[end - 1].bg < 0 && !row.st[end - 1].flip) end--;
    for (var i = 0; i < end;) {
      var from = i, wide = row.ch[i + 1] === '';
      if (wide) i += 2;
      else do i++; while (i < end && row.st[i] === row.st[from] && row.ch[i + 1] !== '' && i !== cursor && from !== cursor);
      var part = document.createElement('span');
      part.textContent = row.ch.slice(from, i).join('');
      if (wide) part.className = 'wide';
      if (from === cursor) part.className += ' cur';
      paint(part, row.st[from]);
      el.appendChild(part);
    }
  }
  function line(row) { var d = document.createElement('div'); d.className = 'row'; fill(d, row, -1); return d; }
  function draw() {
    var t = now;
    if (!t) return;
    t.frame = 0;
    var s = t.screen, back = $('back'), live = $('live'), view = $('view');
    var low = view.scrollHeight - view.scrollTop - view.clientHeight < 4;
    // Lines above the screen: take away what is no longer kept, add what is new.
    if (t.end > s.cut) { while (t.end > Math.max(s.cut, t.start)) { back.lastChild.remove(); t.end--; } }
    while (t.start < s.dropped && t.start < t.end) { back.firstChild.remove(); t.start++; }
    if (t.start === t.end) t.start = t.end = Math.max(t.start, s.dropped);
    var more = document.createDocumentFragment();
    for (; t.end < s.dropped + s.back.length; t.end++) more.appendChild(line(s.back[t.end - s.dropped]));
    back.appendChild(more);
    s.cut = t.end;
    while (live.children.length > s.rows.length) live.lastChild.remove();
    while (live.children.length < s.rows.length) { live.appendChild(document.createElement('div')).className = 'row'; s.rows[live.children.length - 1].dirty = true; }
    s.rows.forEach(function (row, y) {
      var cursor = s.cursorShown && !t.ended && y === s.y ? s.x : -1;
      if (cursor > 0 && row.ch[cursor] === '') cursor--;
      if (!row.dirty && cursor < 0 && t.curRow !== y) return;
      fill(live.children[y], row, cursor); row.dirty = false;
    });
    t.curRow = s.cursorShown ? s.y : -1;
    if (low) view.scrollTop = view.scrollHeight;
    $('keys').style.top = Math.min($('frame').clientHeight - 34, 16 + s.y * ROW) + 'px';
    var name = label(t);
    if (t.button.textContent !== name) { t.button.textContent = t.button.title = name; }
    document.title = name;
  }
  function soon(t) { if (t === now && !t.frame) t.frame = requestAnimationFrame(draw); }
  function label(t) { return (t.screen.title || t.name) + (t.ended ? ' (ended)' : ''); }

  /* ---------- what it says ---------- */
  function listen(t) {
    if (t.reading || t.gone || t !== now) return;
    t.reading = new AbortController();
    fetch('/api/terminal/read?id=' + t.id + '&from=' + t.next, { signal: t.reading.signal }).then(answer).then(function (r) {
      t.reading = null; t.tries = 0;
      var raw = atob(r.data), bytes = new Uint8Array(raw.length);
      for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      // Questions in old output were answered when they were asked.
      t.quiet = r.from < t.seen;
      t.screen.write(t.decoder.decode(bytes, { stream: true }));
      t.quiet = false;
      t.next = t.seen = r.next; t.ended = r.ended;
      if (t.ended) t.screen.write('\r\n\u001b[2m[ended' + (r.exitCode ? ' with ' + r.exitCode : '') + ']\u001b[0m');
      soon(t);
      if (!t.ended) listen(t);
    }).catch(function (e) {
      t.reading = null;
      if (e.name === 'AbortError' || t.gone) return;
      if (e instanceof TypeError && ++t.tries < 30) { setTimeout(function () { listen(t); }, 1000); return; }
      fail(e); load();
    });
  }

  /* ---------- what you say, in order ---------- */
  function type(t, text) {
    if (!t || t.ended || !text) return;
    t.typed += text;
    if (t.sending) return;
    t.sending = true;
    var next = t.typed; t.typed = '';
    post({ action: 'type', id: t.id, text: next }).catch(fail).then(function () { t.sending = false; if (t.typed) { var rest = t.typed; t.typed = ''; type(t, rest); } });
  }
  function say(text) { $('view').scrollTop = $('view').scrollHeight; type(now, text); }
  function paste(text) {
    text = text.replace(/\r?\n/g, '\r');
    // Text from elsewhere must not be able to end the paste early and run as if typed.
    if (now && now.screen.bracketed) text = '\u001b[200~' + text.replace(/\u001b/g, '') + '\u001b[201~';
    say(text);
  }
  function chosen() { var s = String(getSelection()); return s && $('frame').contains(getSelection().anchorNode) ? s : ''; }

  var keys = $('keys'), composing = false;
  // Also when nothing has the focus, as after selecting text with the mouse.
  document.addEventListener('keydown', function (e) {
    if (!now || composing || e.isComposing || (e.target !== keys && e.target !== document.body)) return;
    if (e.target !== keys && !['Control', 'Shift', 'Alt', 'Meta'].includes(e.key) && !(e.ctrlKey && e.key.toLowerCase() === 'c' && chosen())) keys.focus({ preventScroll: true });
    var both = e.ctrlKey && e.shiftKey, k = e.key.toLowerCase();
    if (both && e.key === 'ArrowUp') { e.preventDefault(); now.button.focus(); return; }
    if (e.ctrlKey && k === 'v') return; // the page pastes
    if (e.ctrlKey && k === 'c' && (both || chosen())) { e.preventDefault(); if (chosen()) { document.execCommand('copy'); getSelection().removeAllRanges(); keys.focus(); } return; }
    if (e.shiftKey && (e.key === 'PageUp' || e.key === 'PageDown')) { e.preventDefault(); $('view').scrollBy(0, (e.key === 'PageUp' ? -1 : 1) * $('view').clientHeight * .9); return; }
    if (e.getModifierState('AltGraph')) return;
    var sent = TerminalScreen.key(e, now.screen.appKeys);
    if (sent !== null) { e.preventDefault(); say(sent); }
  });
  keys.addEventListener('compositionstart', function () { composing = true; });
  keys.addEventListener('compositionend', function () { composing = false; typedIn(); });
  function typedIn() { if (composing) return; var v = keys.value; keys.value = ''; if (v) say(v.replace(/\n/g, '\r')); }
  keys.addEventListener('input', typedIn);
  keys.addEventListener('paste', function (e) { e.preventDefault(); paste(e.clipboardData.getData('text/plain')); });
  $('frame').addEventListener('mouseup', function () { if (!chosen()) keys.focus({ preventScroll: true }); });
  // The wheel moves in full-screen programs, which have nothing above them to scroll to.
  $('view').addEventListener('wheel', function (e) {
    if (!now || !now.screen.alt) return;
    e.preventDefault();
    var arrow = TerminalScreen.key({ key: e.deltaY < 0 ? 'ArrowUp' : 'ArrowDown' }, now.screen.appKeys);
    type(now, arrow.repeat(3));
  }, { passive: false });

  /* ---------- tabs ---------- */
  function measure() {
    if ($('frame').hidden) return;
    var w = $('probe').getBoundingClientRect().width / 20, view = $('view');
    size = { cols: Math.max(2, Math.floor(view.clientWidth / w)), rows: Math.max(2, Math.floor(view.clientHeight / ROW)) };
    if (now) fit(now);
  }
  function fit(t) {
    if (t.ended || (t.cols === size.cols && t.rows === size.rows)) return;
    t.cols = size.cols; t.rows = size.rows;
    t.screen.resize(t.cols, t.rows);
    post({ action: 'resize', id: t.id, cols: t.cols, rows: t.rows }).catch(fail);
    soon(t);
  }
  function add(info) {
    var t = { id: info.id, name: info.name, cols: info.cols, rows: info.rows, next: 0, seen: info.said, start: 0, end: 0, typed: '', tries: 0, ended: false, decoder: new TextDecoder() };
    t.screen = new TerminalScreen(t.cols, t.rows, function (text) { if (!t.quiet && document.visibilityState === 'visible') type(t, text); });
    t.button = document.createElement('button');
    t.button.className = 'nc-btn'; t.button.textContent = t.name;
    t.button.onclick = function () { show(t); };
    $('tabs').insertBefore(t.button, $('new'));
    tabs.push(t);
    return t;
  }
  function show(t) {
    if (now && now !== t && now.reading) { now.reading.abort(); now.reading = null; }
    now = t; status(''); calm();
    $('back').textContent = $('live').textContent = '';
    tabs.forEach(function (o) { o.button.classList.toggle('on', o === t); o.button.setAttribute('aria-pressed', String(o === t)); });
    $('close').hidden = !t;
    if (!t) return;
    t.start = t.end = t.screen.dropped; t.screen.cut = t.end; t.frame = 0;
    t.screen.rows.forEach(function (r) { r.dirty = true; });
    fit(t); soon(t);
    if (!t.ended) listen(t);
    $('view').scrollTop = $('view').scrollHeight;
    keys.focus();
  }
  function open() { return post({ action: 'open', cols: size.cols, rows: size.rows }).then(function (r) { show(add(r.terminal)); }).catch(fail); }
  function drop(t) { t.gone = true; if (t.reading) t.reading.abort(); t.button.remove(); tabs.splice(tabs.indexOf(t), 1); if (t === now) show(tabs[tabs.length - 1] || null); }

  /** What stops programs asks once more on the button itself. */
  var asked = null;
  function calm() { if (asked) { clearTimeout(asked.timer); asked.b.textContent = asked.text; asked.b.classList.remove('sure'); asked = null; } }
  function sure(b, fn) {
    if (asked && asked.b === b) { calm(); fn(); return; }
    calm();
    asked = { b: b, text: b.textContent, timer: setTimeout(calm, 4000) };
    b.textContent = 'Stop what runs in it?'; b.classList.add('sure');
  }
  $('close').onclick = function () {
    var t = now, go = function () { post({ action: 'close', id: t.id }).catch(fail).then(function () { drop(t); }); };
    if (t.ended) go(); else sure($('close'), go);
  };
  $('turnoff').onclick = function () { var go = function () { post({ action: 'off' }).then(take).catch(fail); }; if (tabs.some(function (t) { return !t.ended; })) sure($('turnoff'), go); else go(); };
  $('turnon').onclick = function () { post({ action: 'on' }).then(take).catch(fail); };
  var plus = document.createElement('button');
  plus.id = 'new'; plus.className = 'nc-btn'; plus.textContent = '+ New'; plus.onclick = open;
  $('tabs').appendChild(plus);

  function take(j) {
    on = j.on;
    $('off').hidden = on; $('frame').hidden = $('turnoff').hidden = plus.hidden = !on;
    tabs.slice().forEach(function (t) { if (!j.terminals.some(function (o) { return o.id === t.id; })) drop(t); });
    if (!on) return;
    measure();
    j.terminals.forEach(function (o) { if (!tabs.some(function (t) { return t.id === o.id; })) add(o); });
    if (!tabs.length) open(); else if (!now) show(tabs[tabs.length - 1]);
  }
  function load() { return fetch('/api/terminal').then(answer).then(take).catch(fail); }
  var later;
  new ResizeObserver(function () { clearTimeout(later); later = setTimeout(measure, 60); }).observe($('frame'));
  load();
})();
</script>
</body>
</html>`;
