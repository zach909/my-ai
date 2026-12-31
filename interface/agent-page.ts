/**
 * The agent's own page (/agent): give it work, watch every step as it happens, stop it or add to what you asked while it
 * works, see and undo what it changed, and read what it learned from past rounds. The one switch for the whole harness
 * is here too (interface/workbench/full-harness.ts).
 *
 * Everything it shows is put in as text, never as markup: it quotes files, web pages and commands. It talks only to this
 * server: /api/workbench/* (the work), /api/safety (approvals) and /api/rounds (what it learned).
 */
export const AGENT_PAGE = String.raw`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Agent</title>
<style>
  :root { color-scheme: dark; --ok:#8fe3a8; --no:#ff9aa8; }
  * { box-sizing:border-box; }
  body { margin:0; height:100dvh; overflow:hidden; background:#0e0e0e; }
  #app { position:relative; z-index:2; height:100dvh; display:grid; grid-template-columns:230px minmax(0,1fr) 340px; gap:12px; padding:12px; }
  .panel { border-radius:28px; min-height:0; display:flex; flex-direction:column; overflow:hidden; }
  .head { display:flex; align-items:center; gap:8px; padding:14px 16px 10px; }
  .head h1, .head h2 { font-size:15px; margin:0; flex:1; }
  .scroll { overflow:auto; padding:4px 12px 14px; min-height:0; flex:1; }
  .nc-btn { padding:7px 14px; font-size:13px; }
  .item { display:block; width:100%; text-align:left; font:inherit; font-size:13px; color:inherit; background:none; border:0; border-radius:16px; padding:8px 12px; cursor:pointer; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .item:hover, .item.sel { background:rgba(244,244,244,.09); }
  a { color:#d8d8d8; }
  #talk { display:flex; flex-direction:column; gap:10px; padding:6px 18px 18px; }
  .msg { max-width:min(760px,94%); line-height:1.5; font-size:14.5px; overflow-wrap:anywhere; }
  .msg.user { align-self:flex-end; background:rgba(244,244,244,.1); border:1px solid rgba(235,235,235,.14); border-radius:22px; padding:9px 15px; white-space:pre-wrap; }
  .msg.agent { align-self:flex-start; padding:2px 4px; }
  .msg p { margin:0 0 8px; white-space:pre-wrap; }
  .msg.bad p { color:var(--no); }
  pre { margin:4px 0 10px; padding:10px 14px; border-radius:16px; background:rgba(0,0,0,.4); border:1px solid rgba(235,235,235,.1); overflow:auto; max-height:420px; font:12.5px/1.5 ui-monospace,monospace; }
  pre .a { color:var(--ok); } pre .d { color:var(--no); }
  details.step { align-self:flex-start; max-width:100%; font-size:13px; border:1px solid rgba(235,235,235,.12); border-radius:16px; background:rgba(244,244,244,.04); }
  details.step summary { cursor:pointer; padding:6px 13px; list-style:none; display:flex; gap:8px; align-items:baseline; }
  details.step summary::-webkit-details-marker { display:none; }
  details.step .what { opacity:.62; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:46ch; }
  details.step pre { margin:0 10px 10px; max-height:260px; white-space:pre-wrap; }
  .mark { width:8px; height:8px; border-radius:50%; background:#b9b9b9; flex:none; align-self:center; }
  .run .mark { animation:beat 1s ease-in-out infinite alternate; } .good .mark { background:var(--ok); } .fail .mark { background:var(--no); }
  @keyframes beat { from { opacity:.25 } to { opacity:1 } }
  #now { font-size:13px; min-height:1.3em; padding:0 20px 6px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  #ask { padding:0 14px 14px; position:relative; }
  #box { width:100%; resize:none; border-radius:24px; padding:12px 18px; min-height:50px; max-height:220px; display:block; }
  .row { display:flex; flex-wrap:wrap; gap:7px; align-items:center; margin-top:9px; }
  .chip { font:inherit; font-size:12.5px; color:inherit; background:none; border:1px solid rgba(235,235,235,.18); border-radius:999px; padding:5px 12px; cursor:pointer; }
  .chip[aria-pressed=true] { background:rgba(235,235,235,.18); border-color:rgba(235,235,235,.5); }
  .grow { flex:1; }
  #sug { position:absolute; left:14px; right:14px; bottom:100%; max-height:260px; overflow:auto; border-radius:22px; padding:6px; background:#1b1b1b; border:1px solid rgba(235,235,235,.2); z-index:5; }
  #sug .item b { font-weight:700; } #sug .item span { opacity:.6; margin-left:8px; }
  .hold { align-self:stretch; border:1px solid rgba(235,235,235,.4); border-radius:20px; padding:11px 15px; font-size:13.5px; }
  .card { border:1px solid rgba(235,235,235,.12); border-radius:18px; padding:10px 13px; margin:0 0 8px; font-size:13px; line-height:1.45; overflow-wrap:anywhere; background:rgba(244,244,244,.04); }
  .card .small, .small { font-size:12px; opacity:.62; }
  .tabs { display:flex; gap:5px; padding:12px 12px 8px; flex-wrap:wrap; }
  .sw { display:flex; gap:10px; align-items:center; }
  .sw button { width:46px; height:26px; border-radius:999px; border:1px solid rgba(235,235,235,.35); background:rgba(235,235,235,.08); position:relative; cursor:pointer; flex:none; }
  .sw button::after { content:''; position:absolute; top:3px; left:3px; width:18px; height:18px; border-radius:50%; background:#b9b9b9; transition:left .2s; }
  .sw button[aria-checked=true] { background:rgba(235,235,235,.4); } .sw button[aria-checked=true]::after { left:23px; background:#fff; }
  .bar { height:4px; border-radius:9px; background:rgba(255,154,168,.5); margin-top:5px; overflow:hidden; } .bar i { display:block; height:100%; background:var(--ok); }
  :focus-visible { outline:2px solid #d8d8d8; outline-offset:2px; }
  #tosides { display:none; }
  @media (max-width:1050px) {
    #app { grid-template-columns:minmax(0,1fr); }
    #left, #right { display:none; } #tosides { display:inline-flex; gap:6px; }
    #app.left #left, #app.right #right { display:flex; } #app.left #mid, #app.right #mid { display:none; }
    .back { display:inline-block !important; }
  }
  @media (max-width:520px) { #folder { display:none; } #chips .chip { padding:6px 9px; } .row:has(> #chips) { flex-wrap:nowrap; } .row:has(> #chips) .grow { display:none; } #chips { flex:1; } }
  .back { display:none; }
  @media (prefers-reduced-motion: reduce) { .run .mark { animation:none; } .sw button::after { transition:none; } }
</style>
</head>
<body class="nc-soft">
<div id="app">
  <section class="nc-glass panel" id="left" aria-label="Conversations">
    <div class="head"><h2>Conversations</h2><button class="nc-btn" id="new">New</button><button class="nc-btn back">Back</button></div>
    <div class="scroll" id="sessions"></div>
    <div class="head"><a href="/" class="small">Chat</a><a href="/settings" class="small">Settings</a></div>
  </section>
  <main class="nc-glass panel" id="mid">
    <div class="head"><h1 id="title">New conversation</h1><span class="small" id="folder"></span><span id="tosides"><button class="nc-btn" data-side="left">List</button><button class="nc-btn" data-side="right">More</button></span></div>
    <div class="scroll" id="scroll"><div id="talk" role="log" aria-live="polite"></div></div>
    <div id="now" class="nc-dim" role="status"></div>
    <div id="ask">
      <div id="sug" hidden role="listbox"></div>
      <textarea id="box" class="nc-input" rows="1" aria-label="What should it do?" placeholder="Give it a job"></textarea>
      <div class="row"><span id="chips" class="row" style="margin:0"></span><span class="grow"></span><button class="nc-btn" id="stop" hidden>Stop</button><button class="nc-btn primary" id="send">Send</button></div>
    </div>
  </main>
  <section class="nc-glass panel" id="right" aria-label="Changes, learning and tools">
    <div class="tabs" role="tablist"><button class="chip" role="tab" data-tab="learn">Learning</button><button class="chip" role="tab" data-tab="changes">Changes</button><button class="chip" role="tab" data-tab="parts">Parts</button><button class="chip" role="tab" data-tab="setup">Setup</button><button class="nc-btn back">Back</button></div>
    <div class="scroll" id="side"></div>
  </section>
</div>
<script>
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var el = function (tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  var S = { session: '', agent: 'build', turn: null, busy: false, commands: [], tab: 'learn', steps: {}, sent: '', seen: 0, files: null };
  function get(u) { return fetch(u).then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'It did not work (' + r.status + ').'); return d; }); }); }
  function post(u, b) { return fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) }).then(function (r) { return r.json().then(function (d) { d.httpOk = r.ok; return d; }); }); }
  var ago = function (t) { var s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? 'now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };
  var time = function (ms) { return ms < 1000 ? Math.round(ms) + ' ms' : ms < 60000 ? (ms / 1000).toFixed(1) + ' s' : Math.round(ms / 60000) + ' min'; };

  // ── the conversation ──
  function atEnd() { var s = $('scroll'); return s.scrollHeight - s.scrollTop - s.clientHeight < 90; }
  function put(node) { var stick = atEnd(); $('talk').appendChild(node); if (stick) $('scroll').scrollTop = 1e9; return node; }
  function diffPre(text) { var p = el('pre'); text.split('\n').forEach(function (l) { p.appendChild(el('span', l[0] === '+' ? 'a' : l[0] === '-' ? 'd' : '', l + '\n')); }); return p; }
  function rich(node, text) {
    text.split(/^` + '```' + String.raw`/m).forEach(function (part, i) {
      if (i % 2) { var nl = part.indexOf('\n'); var lang = part.slice(0, nl).trim(); var body = part.slice(nl + 1); node.appendChild(lang === 'diff' ? diffPre(body) : el('pre', '', body)); }
      else if (part.trim()) node.appendChild(el('p', '', part.trim()));
    });
    return node;
  }
  function say(role, text, bad) { if (role === 'user') return put(el('div', 'msg user', text)); return put(rich(el('div', 'msg agent' + (bad ? ' bad' : '')), text || '(nothing)')); }
  function step(e) {
    var d = el('details', 'step run'), s = el('summary');
    s.appendChild(el('span', 'mark')); s.appendChild(el('b', '', (e.by ? e.by + ' · ' : '') + e.tool)); s.appendChild(el('span', 'what', e.args || '')); s.appendChild(el('span', 'small', ''));
    d.appendChild(s); d.appendChild(el('pre', '', e.args || '')); put(d);
    var k = e.turn + '|' + (e.by || '') + '|' + e.tool; (S.steps[k] = S.steps[k] || []).push(d);
  }
  function stepEnd(e) {
    var q = S.steps[e.turn + '|' + (e.by || '') + '|' + e.tool]; var d = q && q.shift(); if (!d) return;
    d.className = 'step ' + (e.ok ? 'good' : 'fail'); d.querySelector('summary').lastChild.textContent = time(e.ms || 0);
    d.appendChild(el('pre', '', e.text || '')); if (!e.ok) d.open = true;
  }
  function busy(on) { S.busy = on; $('stop').hidden = !on; $('send').textContent = on ? 'Add' : 'Send'; $('box').placeholder = on ? 'Add something while it works' : 'Give it a job'; if (!on) $('now').textContent = ''; }

  function onEvent(e) {
    S.seen = Math.max(S.seen, e.seq);
    // A turn this page sent, or one going on in the conversation it shows.
    if (e.type === 'start' && S.busy && !S.turn && (!S.session || e.session === S.session) && e.text.slice(0, 60) === S.sent.slice(0, 60)) { S.turn = e.turn; S.session = e.session; }
    if (e.type === 'start' && !S.busy && S.session && e.session === S.session) { S.turn = e.turn; busy(true); say('user', e.text); }
    if (e.turn !== S.turn) { if (e.type === 'end') sessions(); return; }
    var who = e.by ? e.by + ': ' : '';
    if (e.type === 'model') $('now').textContent = who + 'thinking';
    else if (e.type === 'text') $('now').textContent = who + (/<tool_call>/.test(e.text || '') ? 'choosing a tool' : (e.text || '').replace(/\s+/g, ' ').slice(-140));
    else if (e.type === 'tool') { $('now').textContent = who + e.tool; step(e); }
    else if (e.type === 'tool-end') { stepEnd(e); $('now').textContent = who + 'thinking'; }
    else if (e.type === 'agent' && e.text) put(el('div', 'small', 'agent ' + (e.agent || e.by) + ' ' + e.text.slice(0, 400)));
  }
  function listen() {
    var es = new EventSource('/api/workbench/events?since=' + S.seen);
    es.onmessage = function (m) { try { onEvent(JSON.parse(m.data)); } catch (x) {} };
  }

  function send() {
    var text = $('box').value.trim(); if (!text) return;
    $('box').value = ''; size(); $('sug').hidden = true;
    if (S.busy) {
      if (!S.turn) { $('box').value = text; $('now').textContent = 'It is just starting; send that again in a moment.'; return; }
      post('/api/workbench/steer', { turn: S.turn, text: text }).then(function (r) { if (r.ok) say('user', text); else { $('box').value = text; $('now').textContent = r.error || 'It could not take that.'; } });
      return;
    }
    if (!S.session) $('talk').textContent = '';
    say('user', text); S.sent = text; S.turn = null; busy(true); $('now').textContent = 'starting'; $('scroll').scrollTop = 1e9;
    var body = { prompt: text, agent: S.agent }; if (S.session) body.session = S.session;
    post('/api/workbench/run', body).then(function (r) {
      busy(false); S.turn = null;
      if (r.fresh) { open(''); return; }
      say('agent', r.text || r.error || '', r.ok === false && !r.command);
      (r.warnings || []).slice(0, 4).forEach(function (w) { put(el('div', 'small', w)); });
      if (r.session) S.session = r.session;
      if (r.checkpoint) changed(r.checkpoint);
      sessions(); if (r.command === 'harness') setup(); side(); setTimeout(side, 3000);
    }).catch(function (x) { busy(false); say('agent', x.message, true); });
  }
  function changed(id) {
    get('/api/workbench/diff?id=' + id).then(function (d) {
      if (!d.diff) return;
      var b = el('details', 'step good'), s = el('summary'); s.appendChild(el('span', 'mark')); s.appendChild(el('b', '', 'What it changed')); b.appendChild(s); b.appendChild(diffPre(d.diff)); put(b);
    }).catch(function () {});
  }
  function open(id) {
    S.session = id; S.turn = null; S.steps = {}; $('talk').textContent = ''; busy(false); $('app').className = '';
    if (!id) { $('title').textContent = 'New conversation'; hello(); marks(); return; }
    get('/api/workbench/sessions/' + id).then(function (d) {
      if (S.session !== id) return;
      $('title').textContent = d.header.title;
      d.messages.forEach(function (m) { if (!m.summary) say(m.role === 'user' ? 'user' : 'agent', m.content); });
      $('scroll').scrollTop = 1e9; marks();
      get('/api/workbench/live').then(function (l) { var t = l.turns.filter(function (x) { return x.session === id; })[0]; if (t && S.session === id) { S.turn = t.id; busy(true); } });
    }).catch(function (x) { say('agent', x.message, true); });
  }
  function hello() {
    var b = el('div', 'msg agent'); b.appendChild(el('p', '', 'Give it a job. It works in the folder above with its tools, and asks before it changes anything or runs a command. Type / for its commands and @ to point at a file.'));
    var r = el('div', 'row'); ['/init', '/explore where does this project start?', '/review', '/help'].forEach(function (t) { var c = el('button', 'chip', t); c.onclick = function () { $('box').value = t; $('box').focus(); size(); }; r.appendChild(c); });
    b.appendChild(r); put(b);
  }
  function marks() { [].forEach.call($('sessions').children, function (x) { x.classList.toggle('sel', x.dataset.id === S.session); }); }
  function sessions() {
    get('/api/workbench/sessions').then(function (d) {
      var box = $('sessions'); box.textContent = '';
      if (!d.sessions.length) box.appendChild(el('p', 'small', 'None yet.'));
      d.sessions.slice(0, 80).forEach(function (s) { var b = el('button', 'item', s.title || 'Untitled'); b.dataset.id = s.id; b.title = s.title; b.onclick = function () { open(s.id); }; box.appendChild(b); if (s.id === S.session) $('title').textContent = s.title; });
      marks();
    }).catch(function (x) { $('sessions').textContent = x.message; });
  }

  // ── what waits for a yes ──
  var held = {};
  function approvals() {
    get('/api/safety').then(function (d) {
      var now = {};
      (d.approvals || []).filter(function (a) { return a.status === 'pending' && /^\[agent tool\]/.test(a.request || ''); }).forEach(function (a) {
        now[a.id] = 1; if (held[a.id]) return;
        var c = el('div', 'hold'); c.appendChild(el('b', '', 'It wants to ')); c.appendChild(document.createTextNode(a.request.replace('[agent tool] ', '')));
        var r = el('div', 'row'); [['Allow', 'approve', 'nc-btn primary'], ['Do not', 'deny', 'nc-btn']].forEach(function (x) { var b = el('button', x[2], x[0]); b.onclick = function () { post('/api/safety/approvals/' + a.id + '/' + x[1]).then(function () { c.remove(); }); }; r.appendChild(b); });
        c.appendChild(r); held[a.id] = put(c);
      });
      Object.keys(held).forEach(function (k) { if (!now[k]) { held[k].remove(); delete held[k]; } });
    }).catch(function () {});
  }
  setInterval(function () { if (S.busy) approvals(); }, 1500);

  // ── the right side ──
  function card(title, small) { var c = el('div', 'card'); if (title) c.appendChild(el('div', '', title)); if (small) c.appendChild(el('div', 'small', small)); return c; }
  function act(c, label, fn, primary) { var r = c.querySelector('.row') || c.appendChild(el('div', 'row')); var b = el('button', 'nc-btn' + (primary ? ' primary' : ''), label); b.onclick = fn; r.appendChild(b); }
  var show = function (v) { return typeof v === 'string' ? v : Array.isArray(v) ? v.join(' / ') : JSON.stringify(v); };
  var views = {
    learn: function (box) { return get('/api/rounds').then(function (d) {
      box.textContent = '';
      if (!d.on) { var o = card('It is not learning yet.', 'With the full harness on, every round is reviewed: what each part did, what went wrong, and one thing to try differently. A change is kept only if jobs go better with it.'); act(o, 'Turn it on', function () { flip(true); }, true); box.appendChild(o); if (!d.rounds.length) return; }
      var t = d.totals; box.appendChild(card(t.rounds + (t.rounds === 1 ? ' round' : ' rounds') + ' reviewed, ' + t.good + ' without a problem', t.parts + ' of ' + t.known + ' known parts seen at work'));
      d.issues.filter(function (i) { return i.open; }).slice(0, 12).forEach(function (i) {
        var c = card(i.part.split(':').slice(1).join(':') + ' keeps going wrong', i.detail); c.appendChild(el('div', 'small', (i.file ? i.file + ', ' : '') + 'in ' + i.rounds + ' round' + (i.rounds === 1 ? '' : 's') + ', ' + ago(i.lastAt)));
        act(c, 'Have it fixed', function () { open(''); $('box').value = '/fix ' + i.id; S.agent = 'build'; chips(); send(); }, true); act(c, 'Close', function () { post('/api/rounds', { action: 'close', id: i.id }).then(side); }); box.appendChild(c);
      });
      if (d.trying.length) box.appendChild(el('p', 'small', 'On trial: kept only if jobs go better with it'));
      d.trying.forEach(function (l) { var c = card(show(l.value), l.id + ', ' + l.ok + ' of ' + l.uses + ' jobs worked with it'); act(c, 'Drop', function () { post('/api/self-learn', { action: 'freeze', id: l.id }).then(function () { return post('/api/self-learn', { action: 'unfreeze', id: l.id }); }).then(side); }); box.appendChild(c); });
      if (d.kept.length) box.appendChild(el('p', 'small', 'Kept, because it did better'));
      d.kept.forEach(function (l) { var c = card(show(l.value), l.id + (l.why ? ', ' + l.why : '')); act(c, 'Take back', function () { post('/api/self-learn', { action: 'reset', id: l.id }).then(side); }); box.appendChild(c); });
      if (d.rounds.length) box.appendChild(el('p', 'small', 'Rounds'));
      d.rounds.forEach(function (r) {
        var c = el('details', 'card'), s = el('summary'); s.style.cursor = 'pointer'; s.appendChild(el('span', '', (r.verdict === 'good' ? '✓ ' : r.verdict === 'bad' ? '👎 ' : '! ') + (r.request || r.source))); s.appendChild(el('div', 'small', ago(r.at) + ', ' + time(r.ms) + ', ' + r.parts.length + ' parts')); c.appendChild(s);
        r.problems.forEach(function (p) { c.appendChild(el('div', '', p.part + ': ' + p.detail)); }); r.lessons.forEach(function (l) { c.appendChild(el('div', '', 'Learned: ' + l.text + (l.on ? ' (on trial)' : ''))); });
        c.appendChild(el('div', 'small', r.parts.map(function (p) { return p.part.split(':').slice(1).join(':') + (p.n > 1 ? ' x' + p.n : '') + ' ' + time(p.ms); }).join(', '))); box.appendChild(c);
      });
    }); },
    changes: function (box) { return get('/api/workbench/checkpoints').then(function (d) {
      box.textContent = ''; var r = card('', ''); act(r, 'Undo the last', function () { move('undo'); }); act(r, 'Redo', function () { move('redo'); }); box.appendChild(r);
      if (!d.checkpoints.length) box.appendChild(el('p', 'small', 'It has changed no files yet.'));
      d.checkpoints.slice().reverse().slice(0, 40).forEach(function (c) {
        var k = el('details', 'card'), s = el('summary'); s.style.cursor = 'pointer'; s.appendChild(el('span', '', c.label + (c.undone ? ' (undone)' : ''))); s.appendChild(el('div', 'small', c.files.join(', ') + ', ' + ago(Date.parse(c.at)))); k.appendChild(s);
        k.ontoggle = function () { if (k.open && !k.dataset.got) { k.dataset.got = 1; get('/api/workbench/diff?id=' + c.id).then(function (x) { k.appendChild(diffPre(x.diff || '')); }); } }; box.appendChild(k);
      });
    }); },
    parts: function (box) { return get('/api/rounds?parts=1').then(function (d) {
      box.textContent = ''; box.appendChild(el('p', 'small', 'Every part of the AI, and how it has gone since the review was turned on.'));
      var f = el('input', 'nc-input'); f.placeholder = 'Find a part'; f.style.width = '100%'; f.style.marginBottom = '10px'; box.appendChild(f); var l = el('div'); box.appendChild(l);
      var draw = function () { var q = f.value.toLowerCase(); l.textContent = ''; d.parts.filter(function (p) { return (p.kind + ' ' + p.id).toLowerCase().indexOf(q) >= 0; }).slice(0, 250).forEach(function (p) {
        var c = card(p.id, p.kind + (p.uses ? ', worked ' + p.ok + ' of ' + p.uses + (p.avgMs ? ', ' + time(p.avgMs) + ' each' : '') : p.held ? ', held back ' + p.held + ' times' : ', not seen yet'));
        if (p.uses) { var b = el('div', 'bar'), i = el('i'); i.style.width = (100 * p.ok / p.uses) + '%'; b.appendChild(i); c.appendChild(b); } if (p.lastError) c.appendChild(el('div', 'small', p.lastError)); l.appendChild(c); }); };
      f.oninput = draw; draw();
    }); },
    setup: function (box) { return Promise.all([get('/api/workbench/harness'), get('/api/workbench/status'), get('/api/workbench/mcp')]).then(function (a) {
      var f = a[0].full, st = a[1]; box.textContent = '';
      var c = el('div', 'card'), w = el('div', 'sw'), b = el('button'); b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(f.on)); b.setAttribute('aria-label', 'The full harness'); b.disabled = f.forced; b.onclick = function () { flip(!f.on); };
      w.appendChild(b); w.appendChild(el('b', '', 'The full harness')); c.appendChild(w); c.appendChild(el('div', 'small', f.forced ? 'Set by NEUROCLAW_HARNESS where the app was started.' : 'One switch for all of it. Off until you turn it on: it has not been shown to make answers better yet.')); box.appendChild(c);
      if (!a[0].model) box.appendChild(card('No model is running', 'Working step by step with tools needs one. NeuroClaw\u2019s own network answers as it does in the chat. Settings, AI model changes it.'));
      f.parts.forEach(function (p) { box.appendChild(card((p.on ? '✓ ' : '· ') + p.what, p.own ? p.env + ', set by you' : '')); });
      box.appendChild(card('Folder', st.root)); box.appendChild(card('Agents', st.agents.map(function (x) { return x.name; }).join(', ')));
      box.appendChild(card('Tool servers', a[2].servers.map(function (x) { return x.name + (x.problem ? ' (' + x.problem + ')' : ''); }).join(', ') || 'None. neuroclaw wb mcp add adds one.')); st.warnings.forEach(function (x) { box.appendChild(card(x)); });
    }); }
  };
  function side() { var t = S.tab; [].forEach.call(document.querySelectorAll('[data-tab]'), function (b) { b.setAttribute('aria-selected', String(b.dataset.tab === t)); b.setAttribute('aria-pressed', String(b.dataset.tab === t)); }); views[t]($('side')).catch(function (x) { $('side').textContent = x.message; }); }
  function setup() { S.tab = 'setup'; }
  function flip(on) { post('/api/workbench/harness', { on: on }).then(function (r) { if (!r.ok) $('now').textContent = r.reason || r.error; side(); }); }
  function move(w) { post('/api/workbench/' + w, {}).then(function (r) { $('now').textContent = r.ok ? (w === 'undo' ? 'Put back: ' : 'Done again: ') + r.files.join(', ') : r.reason; side(); }); }
  [].forEach.call(document.querySelectorAll('[data-tab]'), function (b) { b.onclick = function () { S.tab = b.dataset.tab; side(); }; });
  [].forEach.call(document.querySelectorAll('[data-side]'), function (b) { b.onclick = function () { $('app').className = b.dataset.side; }; });
  [].forEach.call(document.querySelectorAll('.back'), function (b) { b.onclick = function () { $('app').className = ''; }; });

  // ── typing ──
  function size() { var b = $('box'); b.style.height = 'auto'; b.style.height = Math.min(220, b.scrollHeight + 2) + 'px'; }
  function chips() { var c = $('chips'); c.textContent = ''; ['build', 'plan', 'general', 'explore'].forEach(function (a) { var b = el('button', 'chip', a); b.setAttribute('aria-pressed', String(S.agent === a)); b.title = { build: 'Does the work', plan: 'Reads and plans, changes nothing', general: 'Splits the work between agents', explore: 'Finds things out, quickly' }[a]; b.onclick = function () { S.agent = a; chips(); }; c.appendChild(b); }); }
  var pick = 0, opts = [];
  function suggest() {
    var v = $('box').value, m = /^\/([\w:-]*)$/.exec(v), at = /(?:^|\s)@([^\s@]*)$/.exec(v.slice(0, $('box').selectionStart)), box = $('sug'); opts = [];
    if (m) opts = S.commands.filter(function (c) { return c.name.indexOf(m[1].toLowerCase()) === 0; }).slice(0, 40).map(function (c) { return { a: '/' + c.name, b: (c.hint ? c.hint + '  ' : '') + c.what, put: '/' + c.name + ' ' }; });
    else if (at && S.files) { var q = at[1].toLowerCase(); opts = S.files.filter(function (f) { return f.toLowerCase().indexOf(q) >= 0; }).slice(0, 12).map(function (f) { return { a: f, b: '', put: v.slice(0, $('box').selectionStart - at[1].length) + f + ' ' }; }); }
    else if (at) { S.files = []; get('/api/rounds?files=1').then(function (d) { S.files = d.files; suggest(); }).catch(function () {}); }
    pick = 0; box.textContent = ''; box.hidden = !opts.length;
    opts.forEach(function (o, i) { var b = el('button', 'item' + (i ? '' : ' sel')); b.setAttribute('role', 'option'); b.appendChild(el('b', '', o.a)); b.appendChild(el('span', '', o.b)); b.onclick = function () { take(i); }; box.appendChild(b); });
  }
  function take(i) { $('box').value = opts[i].put; $('sug').hidden = true; opts = []; $('box').focus(); size(); }
  $('box').oninput = function () { size(); suggest(); };
  $('box').onkeydown = function (e) {
    var openSug = !$('sug').hidden && opts.length;
    if (openSug && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); var c = $('sug').children; c[pick].classList.remove('sel'); pick = (pick + (e.key === 'ArrowDown' ? 1 : opts.length - 1)) % opts.length; c[pick].classList.add('sel'); c[pick].scrollIntoView({ block: 'nearest' }); return; }
    if (openSug && (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && opts[pick].put.trim() !== $('box').value.trim()))) { e.preventDefault(); take(pick); return; }
    if (e.key === 'Escape') { if (openSug) $('sug').hidden = true; else if (S.busy) $('stop').click(); return; }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  };
  $('send').onclick = send;
  $('stop').onclick = function () { if (S.turn) post('/api/workbench/stop', { turn: S.turn }); $('now').textContent = 'stopping'; };
  $('new').onclick = function () { open(''); $('box').focus(); };
  get('/api/workbench/status').then(function (d) { $('folder').textContent = d.root; $('folder').title = 'The folder it works in'; }).catch(function (x) { say('agent', x.message, true); });
  get('/api/workbench/commands').then(function (d) { S.commands = d.commands; }).catch(function () {});
  get('/api/workbench/live').then(function (d) { S.seen = d.lastSeq; listen(); }).catch(listen);
  chips(); sessions(); side(); hello(); $('box').focus();
})();
</script>
</body>
</html>`;
