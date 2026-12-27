/**
 * The map of reality (/reality): walk from every galaxy down to a quark, and run any place.
 *
 * The server's mapper does the work (atlas/reality.py); this page draws the frames it sends back on a canvas and lists
 * what is inside a place. Counts have up to 57 digits, so numbers stay text (BigInt where one is added to). Names can come
 * from other people's wiki pages: everything is put in as text, never as markup.
 */
export const REALITY_PAGE = String.raw`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Reality</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing:border-box; }
  [hidden] { display:none !important; }
  body { margin:0; min-height:100vh; background:#0e0e0e; color:#f0f0f0; }
  main { position:relative; z-index:2; max-width:1180px; margin:0 auto; padding:24px 16px 60px; display:grid; gap:16px; grid-template-columns:minmax(0,1fr); }
  h1 { font-size:26px; margin:0; overflow-wrap:anywhere; }
  h2 { font-size:16px; margin:0 0 10px; }
  .top, .row { display:flex; flex-wrap:wrap; gap:10px; align-items:center; }
  .top { justify-content:space-between; }
  .crumbs { display:flex; flex-wrap:wrap; gap:4px; align-items:center; font-size:14px; }
  .crumbs button { background:none; border:0; color:#b9b9b9; font:inherit; padding:6px 4px; cursor:pointer; border-radius:999px; overflow-wrap:anywhere; text-align:left; }
  .crumbs button:hover { color:#f0f0f0; }
  .two { display:grid; gap:16px; grid-template-columns:minmax(0,1fr); }
  @media (min-width:900px) { .two { grid-template-columns:minmax(0,3fr) minmax(0,2fr); } }
  .card { padding:20px; min-width:0; }
  .view.nc-glass { position:relative; padding:0; background:#0b0b0b; backdrop-filter:none; -webkit-backdrop-filter:none; overflow:hidden; aspect-ratio:1/1; max-height:640px; width:100%; }
  @media (min-width:900px) { .view { aspect-ratio:auto; height:100%; min-height:460px; } }
  canvas { position:absolute; inset:0; width:100%; height:100%; display:block; touch-action:pan-y; cursor:grab; }
  .hint { position:absolute; inset:0; display:grid; place-items:center; text-align:center; padding:30px; pointer-events:none; }
  .legend { position:absolute; left:18px; right:18px; bottom:14px; font-size:13px; pointer-events:none; }
  .badge { display:inline-block; font-size:12px; padding:3px 11px; border-radius:999px; border:1px solid rgba(235,235,235,.2); color:#b9b9b9; }
  .badge.real { color:#8fe3a8; border-color:rgba(143,227,168,.45); }
  dl { display:grid; grid-template-columns:auto minmax(0,1fr); gap:7px 16px; margin:14px 0; font-size:14px; }
  dt { color:rgba(240,240,240,.62); } dd { margin:0; overflow-wrap:anywhere; }
  .bar { height:8px; border-radius:999px; background:rgba(244,244,244,.09); overflow:hidden; margin:8px 0 14px; }
  .bar i { display:block; height:100%; border-radius:999px; background:#d8d8d8; transition:width .6s ease; }
  .pick { display:inline-flex; border:1px solid rgba(235,235,235,.2); border-radius:999px; padding:3px; }
  .pick button { background:none; border:0; color:rgba(240,240,240,.62); font:inherit; font-size:14px; padding:7px 13px; border-radius:999px; cursor:pointer; }
  .pick button[aria-pressed=true] { background:rgba(185,185,185,.22); color:#f0f0f0; }
  #said { white-space:pre-line; font-size:14px; line-height:1.55; margin:14px 0 0; overflow-wrap:anywhere; }
  #said.ok { color:#d8d8d8; } #said.no { color:#ff9aa8; }
  .list { display:grid; gap:10px; grid-template-columns:repeat(auto-fill,minmax(min(100%,230px),1fr)); }
  .list button { text-align:left; font:inherit; color:inherit; cursor:pointer; padding:13px 17px; border-radius:22px; background:rgba(244,244,244,.06); border:1px solid rgba(235,235,235,.16); min-width:0; transition:background .2s; }
  .list button:hover { background:rgba(244,244,244,.12); }
  .list b, .list span { display:block; overflow-wrap:anywhere; } .list span { font-size:13px; color:rgba(240,240,240,.62); margin-top:2px; }
  .nc-input { min-width:0; flex:1 1 200px; }
  .go { margin-top:14px; }
</style>
</head>
<body class="nc-soft">
<main>
  <div class="top">
    <nav class="crumbs" id="crumbs" aria-label="Where you are"></nav>
    <div class="row"><a class="nc-btn" href="/" style="text-decoration:none">Chat</a><button class="nc-btn" id="any">Somewhere random</button></div>
  </div>
  <div class="two">
    <section class="nc-glass view"><canvas id="c" aria-label="The simulation"></canvas><div class="hint nc-dim" id="hint"></div><div class="legend nc-dim" id="legend"></div></section>
    <section class="nc-glass card">
      <div class="row"><h1 id="name">Loading</h1><span class="badge" id="real"></span></div>
      <p class="nc-dim" id="about"></p>
      <dl id="facts"></dl>
      <div id="level" style="font-size:14px"></div>
      <div class="bar"><i id="fill" style="width:0"></i></div>
      <div class="row">
        <button class="nc-btn primary" id="run">Run</button>
        <div class="pick" id="power" role="group" aria-label="Power"></div>
        <button class="nc-btn" id="share">Put on shared wiki</button>
      </div>
      <p id="said" role="status"></p>
    </section>
  </div>
  <section class="nc-glass card" id="insideCard">
    <h2 id="insideTitle"></h2>
    <div class="list" id="inside"></div>
    <form class="row go" id="goto"><button type="button" class="nc-btn" id="prev">Back</button><button type="button" class="nc-btn" id="next">More</button>
      <input class="nc-input" id="num" inputmode="numeric" autocomplete="off" aria-label="Number to go to"><button class="nc-btn">Go to it</button></form>
  </section>
  <section class="nc-glass card"><h2>On the shared wiki</h2><div class="list" id="shared"></div><p class="nc-dim" id="sharedNone"></p></section>
  <section class="nc-glass card" id="mineCard" hidden><h2>Run on this computer</h2><div class="list" id="mine"></div></section>
</main>
<script>
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var here = null, from = 0, power = 'normal', busy = false, asked = 0, STEP = 12;

  function h(tag, attrs) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === 'text') el.textContent = attrs[k]; else if (k === 'onclick') el.onclick = attrs[k]; else el.setAttribute(k, attrs[k]); });
    for (var i = 2; i < arguments.length; i++) if (arguments[i]) el.appendChild(arguments[i]);
    return el;
  }
  async function api(url, body) {
    var r = await fetch(url, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    var d = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(d.error || 'The app did not answer (' + r.status + ').');
    return d;
  }
  function said(text, ok) { $('said').textContent = text; $('said').className = ok === false ? 'no' : 'ok'; }
  function card(name, note, path) { return h('button', { type: 'button', onclick: function () { open(path); } }, h('b', { text: name }), h('span', { text: note })); }

  /* ---------- the place ---------- */
  function paint() {
    var p = here;
    document.title = p.name + ' | Reality';
    $('crumbs').replaceChildren.apply($('crumbs'), p.path ? p.crumbs.map(function (c) { return h('button', { type: 'button', text: c.name + ' \u203a', onclick: function () { open(c.path); } }); }) : []);
    $('name').textContent = p.name;
    $('real').textContent = p.real ? 'real' : 'made up from what is typical';
    $('real').className = 'badge' + (p.real ? ' real' : '');
    $('about').textContent = p.about;
    $('facts').replaceChildren.apply($('facts'), p.facts.reduce(function (a, f) { a.push(h('dt', { text: f[0] }), h('dd', { text: f[1] })); return a; }, []));
    level();
    $('insideCard').hidden = !p.inside;
    if (!p.inside) return;
    var many = BigInt(p.count) > BigInt(STEP);
    $('insideTitle').textContent = 'Inside it: ' + p.count_say;
    $('inside').replaceChildren.apply($('inside'), p.children.map(function (c) {
      return card(c.name, p.inside + '-' + c.n + ' \u00b7 ' + c.note + (c.real ? ' \u00b7 real' : ''), c.path);
    }));
    $('goto').hidden = !many;
    $('prev').disabled = from === 0;
    $('next').disabled = BigInt(from + STEP) >= BigInt(p.count);
    $('num').placeholder = 'Any number from 0 to ' + (BigInt(p.count) - 1n).toString();
  }
  function level() {
    var done = Math.max(here.best, sharedLevel()), next = Math.min(done + 1, here.top);
    $('level').textContent = done ? 'Level ' + done + ' of ' + here.top + ' passed' + (sharedLevel() > here.best ? ' (on the shared wiki)' : '') : 'Not run yet. ' + here.top + ' levels.';
    $('fill').style.width = (100 * done / here.top) + '%';
    if (!busy) $('run').textContent = 'Run level ' + next;
    $('share').disabled = !here.best;
  }
  async function open(path, start, keep) {
    var mine = ++asked;
    try {
      var p = await api('/api/reality?path=' + encodeURIComponent(path) + '&from=' + (start || 0));
      if (mine !== asked) return;
      show(p, start || 0, keep);
    } catch (e) { said(e.message, false); }
  }
  function show(p, start, keep) {
    var moved = !here || here.path !== p.path;
    here = p; from = start;
    if (moved) { stop(); if (!busy) said(''); $('num').value = ''; if (!keep) history.pushState(null, '', '/reality' + (p.path ? '?path=' + p.path : '')); if (!keep) scrollTo({ top: 0, behavior: 'smooth' }); }
    paint();
  }

  /* ---------- shared wiki and this computer ---------- */
  var shared = [];
  function sharedLevel() { var s = shared.find(function (x) { return x.path === here.path; }); return s ? s.level : 0; }
  async function places() {
    try {
      var d = await api('/api/reality/places');
      shared = d.shared;
      $('shared').replaceChildren.apply($('shared'), d.shared.slice(0, 24).map(function (s) { return card(s.title, 'level ' + s.level, s.path); }));
      $('sharedNone').textContent = d.shared.length ? '' : 'Nobody has put a place here yet. Run one, then press Put on shared wiki.';
      $('mineCard').hidden = !d.mine.length;
      $('mine').replaceChildren.apply($('mine'), d.mine.slice(0, 12).map(function (m) { return card(m.name, 'level ' + m.best + ' \u00b7 ' + (m.path || 'universe'), m.path); }));
      if (here) level();
    } catch (e) { $('sharedNone').textContent = e.message; }
  }

  $('run').onclick = async function () {
    if (busy) return;
    var place = here.path;
    busy = true; $('run').disabled = true; $('run').textContent = 'Running'; $('hint').textContent = film ? '' : 'Working it out';
    said('');
    try {
      var r = await api('/api/reality/run', { path: place || 'universe', power: power });
      if (here.path === place) { here.best = r.best; play(r); said(r.say, r.passed); }
      places();
    } catch (e) { if (here.path === place) { said(e.message, false); if (!film) stop(); } }
    busy = false; $('run').disabled = false; level();
  };
  $('share').onclick = async function () {
    var place = here.path;
    $('share').disabled = true;
    try { var s = await api('/api/reality/share', { path: place || 'universe' }); if (here.path === place) said(s.say, true); places(); } catch (e) { said(e.message, false); }
    level();
  };
  $('any').onclick = async function () { var mine = ++asked; try { var p = await api('/api/reality?go=1'); if (mine === asked) show(p, 0); } catch (e) { said(e.message, false); } };
  $('prev').onclick = function () { open(here.path, Math.max(0, from - STEP)); };
  $('next').onclick = function () { open(here.path, from + STEP); };
  $('goto').onsubmit = function (e) {
    e.preventDefault();
    var n = $('num').value.replace(/[\s,]/g, '');
    if (!/^\d{1,70}$/.test(n)) { said('Type a whole number.', false); return; }
    open((here.path ? here.path + '/' : '') + here.inside + '-' + BigInt(n).toString());
  };
  ['quick', 'normal', 'strong'].forEach(function (p) {
    $('power').appendChild(h('button', { type: 'button', text: p[0].toUpperCase() + p.slice(1), 'aria-pressed': String(p === power), onclick: function (e) {
      power = p; Array.from($('power').children).forEach(function (b) { b.setAttribute('aria-pressed', String(b === e.target)); });
    } }));
  });
  addEventListener('popstate', function () { open(new URLSearchParams(location.search).get('path') || '', 0, true); });

  /* ---------- drawing ---------- */
  var canvas = $('c'), g = canvas.getContext('2d'), film = null, started = 0, turn = 0.5, tilt = 1.05, drag = null, raf = 0;
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var TONES = ['#f0f0f0', '#8fe3a8', '#ff9aa8', '#a8a8a8', '#f3e08a', '#c9b6e4'];
  function stop() { film = null; cancelAnimationFrame(raf); size(); g.clearRect(0, 0, canvas.width, canvas.height); $('legend').textContent = ''; $('hint').textContent = 'Press Run to see it move.'; }
  function size() { var d = Math.min(2, devicePixelRatio || 1), b = canvas.getBoundingClientRect(); canvas.width = b.width * d; canvas.height = b.height * d; }
  function play(r) {
    film = r; started = performance.now(); $('hint').textContent = '';
    turn = 0.5; tilt = r.kind === 'star' ? 0.55 : r.kind === 'galaxy' ? 0.75 : 1.05;
    var each = r.similar && r.stands_for ? ', each standing for ' + r.stands_for : '';
    $('legend').textContent = r.wave ? 'Height: how likely the electron is to be found there' : r.ran.toLocaleString() + ' ' + r.unit + (r.unit === 'looks' || r.unit === 'moments' ? '' : each);
    size(); cancelAnimationFrame(raf); raf = requestAnimationFrame(draw);
  }
  function tone(i, r) {
    if (r.big) return i === 0 ? TONES[4] : i < r.big ? TONES[1] : 'rgba(216,216,216,.55)';
    if (r.kinds) { var k = r.kinds[i % r.per], u = r.kinds.filter(function (x, n, a) { return a.indexOf(x) === n; }); return TONES[u.indexOf(k) % TONES.length]; }
    return r.trail ? TONES[i] : TONES[0];
  }
  function draw(now) {
    if (!film) return;
    var r = film, F = r.frames, W = canvas.width, H = canvas.height, s = Math.min(W, H) * 0.42 / 1000;
    var t = still ? F.length - 1 : (Math.max(0, now - started) / 1000 * 12) % (F.length + 14), a = Math.min(F.length - 1, Math.floor(t)), b = Math.min(F.length - 1, a + 1), mix = Math.min(1, Math.max(0, t - a));
    if (a === b) mix = 0;
    g.clearRect(0, 0, W, H);
    if (r.wave) {
      g.beginPath();
      F[a].forEach(function (p, i) { var x = W / 2 + p[0] * W * 0.00046, y = H * 0.72 - (p[1] + (F[b][i][1] - p[1]) * mix) * H * 0.0009; if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      g.strokeStyle = '#f0f0f0'; g.lineWidth = 2.5 * W / 700; g.stroke(); g.lineTo(W, H * 0.72); g.lineTo(0, H * 0.72); g.fillStyle = 'rgba(216,216,216,.14)'; g.fill();
    } else {
      if (!still && !drag) turn += r.trail || r.unit === 'looks' ? 0.004 : 0.0012;
      var ct = Math.cos(turn), st = Math.sin(turn), cl = Math.cos(tilt), sl = Math.sin(tilt), box = r.per ? 2000 : 0, dots = [];
      var place = function (x, y, z) { var X = x * ct - y * st, Y = x * st + y * ct, d = Y * sl - z * cl; var k = 2600 / (2600 + d * 0.9); return [W / 2 + X * s * k * (r.per ? 0.72 : 1), H / 2 + (Y * cl + z * sl) * s * k * (r.per ? 0.72 : 1), k, d]; };
      if (r.trail) for (var q = Math.max(0, a - 14); q < a; q++) F[q].forEach(function (p, i) { var o = place(p[0], p[1], p[2]); g.globalAlpha = 0.05 + 0.3 * (q - a + 14) / 14; g.fillStyle = tone(i, r); g.beginPath(); g.arc(o[0], o[1], 3.2 * W / 700, 0, 7); g.fill(); });
      F[a].forEach(function (p, i) {
        var n = F[b][i], v = [0, 1, 2].map(function (d) { var far = r.unit === 'looks' ? 0 : n[d] - p[d]; if (box && Math.abs(far) > box / 2) far = 0; return p[d] + far * mix; });
        var o = place(v[0], v[1], v[2]); o.push(r.unit === 'looks' ? TONES[p[3] % TONES.length] : tone(i, r), r.big ? (i === 0 ? 9 : i < r.big ? 5 : 1.8) : r.trail ? 13 : r.per ? 7 : r.unit === 'looks' ? 1.7 : r.kind === 'galaxy' ? 2.6 : 3.4);
        dots.push(o);
      });
      if (r.unit === 'looks') { var c = place(0, 0, 0); g.globalAlpha = 1; g.fillStyle = TONES[0]; g.beginPath(); g.arc(c[0], c[1], 5 * W / 700, 0, 7); g.fill(); }
      dots.sort(function (m, n) { return n[3] - m[3]; }).forEach(function (o) {
        g.globalAlpha = Math.max(0.25, Math.min(1, o[2] * o[2] - 0.15)); g.fillStyle = o[4]; g.beginPath(); g.arc(o[0], o[1], o[5] * o[2] * W / 700, 0, 7); g.fill();
      });
      g.globalAlpha = 1;
    }
    if (!still || drag) raf = requestAnimationFrame(draw);
  }
  canvas.onpointerdown = function (e) { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); if (still) raf = requestAnimationFrame(draw); };
  canvas.onpointermove = function (e) { if (!drag) return; turn -= (e.clientX - drag[0]) * 0.008; tilt = Math.max(0, Math.min(1.57, tilt - (e.clientY - drag[1]) * 0.006)); drag = [e.clientX, e.clientY]; };
  canvas.onpointerup = canvas.onpointercancel = function () { drag = null; };
  new ResizeObserver(function () { size(); if (film && still) raf = requestAnimationFrame(draw); }).observe(canvas);

  stop();
  open(new URLSearchParams(location.search).get('path') || '', 0, true).then(places);
})();
</script>
</body>
</html>
`;
