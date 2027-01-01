/**
 * The command code side panel on the chat page (owner, 2026-12-23: "a side panel for the bun command code, what the AI
 * thinking icon rolls along").
 *
 * It docks on the right and shows each Bun command the AI runs written out as code: the shell line, the change to a
 * file, or the call with its values (commandCode, core/bun-commands.ts). While the AI thinks, the thinking icon rolls
 * along that code one line at a time (ncRollCursor, chat-kit.ts), whole lines, never letter by letter. What came back
 * sits under each command.
 *
 * It asks GET /api/bun-commands?code=1&after=<seq>, so a finished command is sent once. The first command of a turn
 * opens it on a wide window; once it has been closed by hand it stays closed until the Code button opens it again.
 *
 * Plain DOM, text nodes only: a command's code is never read as HTML. The client script lives inside the page's
 * template string, so it holds no backtick and every backslash is doubled.
 */

export const CODE_PANEL_CSS = `
  #nc-code-toggle {
    min-height: 44px; padding: 8px 16px; font: inherit; font-size: 14px; font-weight: 500; letter-spacing: 0.3px; cursor: pointer;
    color: var(--text); background: rgba(242,242,242,0.07); border: 1px solid var(--border); border-radius: 999px;
    transition: all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
  }
  #nc-code-toggle:hover, #nc-code-toggle[aria-expanded="true"] { background: rgba(185,185,185,0.2); border-color: var(--primary); }
  #nc-code {
    position: fixed; top: 0; right: 0; bottom: 0; z-index: 29; width: min(440px, 100vw); box-sizing: border-box;
    display: flex; flex-direction: column; gap: 10px; padding: 14px env(safe-area-inset-right, 0px) calc(14px + env(safe-area-inset-bottom, 0px)) 12px;
    background: rgba(18,18,18,0.97); border-left: 1px solid var(--border); border-radius: 34px 0 0 34px;
    backdrop-filter: blur(26px) saturate(1.5); box-shadow: -8px 0 24px rgba(0,0,0,0.35), 1px 0 0 rgba(255,255,255,0.08) inset;
  }
  #nc-code[hidden] { display: none; }
  /* The collaborate panel (collab-panel.ts) docks in the same place, so the chat makes room for either in one way. */
  @media (min-width: 1000px) {
    body:is(.nc-code-open, .nc-collab-open):not(.ncc-open) { padding-right: 440px; }
    body:is(.nc-code-open, .nc-collab-open):not(.ncc-open) :is(#nc-code, #nc-collab) { box-shadow: none; }
  }
  @media (min-width: 1280px) {
    body:is(.nc-code-open, .nc-collab-open).ncc-open { padding-right: 440px; }
    body:is(.nc-code-open, .nc-collab-open).ncc-open :is(#nc-code, #nc-collab) { box-shadow: none; }
  }
  /* Less room for the chat: its header goes onto a second row instead of running under the panels. */
  /* The messages keep to the width that is left, however long a command's line is. */
  body:is(.nc-code-open, .nc-collab-open) #chat-container { align-self: stretch; min-width: 0; max-width: 100%; }
  body:is(.nc-code-open, .nc-collab-open) #header { flex-wrap: wrap; gap: 8px; }
  body:is(.nc-code-open, .nc-collab-open) #header > div { flex-wrap: wrap; gap: 8px !important; }
  @media (max-width: 999px) {
    #nc-code { z-index: 31; }
    #header { flex-wrap: wrap; gap: 8px; }
    #header > div { flex-wrap: wrap; gap: 8px !important; }
  }
  @media (max-width: 520px) { #nc-code { border-radius: 0; border-left: none; } }
  .nc-code-top { display: flex; align-items: center; gap: 10px; padding: 0 14px 0 8px; }
  .nc-code-top h2 { flex: 1; margin: 0; font-size: 15px; font-weight: 600; }
  .nc-code-btn {
    font: inherit; font-size: 12px; color: var(--text); cursor: pointer; padding: 5px 12px; border-radius: 999px;
    background: rgba(240,240,240,0.07); border: 1px solid var(--border); transition: transform .2s cubic-bezier(.34,1.56,.64,1), background .15s;
  }
  .nc-code-btn:hover { background: rgba(185,185,185,0.28); }
  .nc-code-btn:active { transform: scale(0.95); }
  .nc-code-top .nc-code-btn { min-height: 44px; font-size: 13px; padding: 5px 16px; }
  #nc-code-list { position: relative; flex: 1; min-height: 0; overflow-y: auto; padding: 0 14px 34px 30px; }
  #nc-code-list > .nc-roll-cursor { margin-left: 9px; }
  .nc-code-none { font-size: 13px; line-height: 1.5; color: rgba(240,240,240,.62); padding: 6px 0; }
  .nc-code-item + .nc-code-item { margin-top: 18px; }
  .nc-code-head { display: flex; align-items: center; gap: 8px; min-height: 26px; font-size: 12.5px; }
  .nc-code-head .nc-code-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #fff; font-weight: 600; }
  .nc-code-head .nc-code-state { margin-left: auto; white-space: nowrap; color: rgba(240,240,240,.62); font-variant-numeric: tabular-nums; }
  .nc-code-item.is-running .nc-code-state { color: #f0f0f0; }
  .nc-code-item.is-failed .nc-code-state { color: #ff9aa8; }
  .nc-code-text {
    margin: 5px 0 0; padding: 10px 14px; border-radius: 20px; background: rgba(0,0,0,.3); border: 1px solid rgba(235,235,235,.12);
    font: 12px/1.55 ui-monospace, 'SF Mono', 'Cascadia Code', Menlo, monospace; color: #e4e4e4;
  }
  .nc-code-item.is-running .nc-code-text { border-color: rgba(185,185,185,.5); }
  .nc-code-text > div { white-space: pre-wrap; overflow-wrap: anywhere; min-height: 1.55em; }
  .nc-code-text .is-add { color: #8fe3a8; }
  .nc-code-text .is-cut { color: #ff9aa8; }
  .nc-code-text .is-file { color: rgba(240,240,240,.62); }
  .nc-code-text .nc-line.nc-line-draw { animation-duration: .26s; }
  #nc-code-list > .nc-roll-cursor.is-shoot { transition: left .26s cubic-bezier(.55,0,.25,1), top .1s ease; }
  .nc-code-more { margin-top: 8px; }
  .nc-code-out { margin-top: 5px; font-size: 12px; color: rgba(240,240,240,.62); }
  .nc-code-out > summary { cursor: pointer; padding: 4px 6px; border-radius: 999px; }
  .nc-code-out pre {
    margin: 4px 0 0; padding: 8px 14px; max-height: 220px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere;
    border-radius: 18px; background: rgba(244,244,244,.05); font: 11.5px/1.5 ui-monospace, 'SF Mono', Menlo, monospace; color: #cfcfcf;
  }
  @media (max-width: 520px) { .nc-code-btn, .nc-code-out > summary { min-height: 44px; } .nc-code-out > summary { padding-top: 12px; } }
  @media (prefers-reduced-motion: reduce) { #nc-code-toggle, .nc-code-btn, #nc-code-list > .nc-roll-cursor.is-shoot { transition: none; } }
`;

/** Goes in the header, beside Chats. */
export const CODE_PANEL_HEADER_HTML = `<button type="button" id="nc-code-toggle" aria-controls="nc-code" aria-expanded="false" title="The code of each command the AI runs">Code</button>`;

/** The panel itself, right after the chat list. */
export const CODE_PANEL_HTML = `
<aside id="nc-code" aria-label="Command code" hidden>
  <div class="nc-code-top"><h2>Command code</h2><button type="button" class="nc-code-btn" id="nc-code-close">Close</button></div>
  <div id="nc-code-list" tabindex="0" aria-label="The commands the AI ran, oldest first"></div>
</aside>
`;

export const CODE_PANEL_CLIENT_JS = `
// ncCodePanel.start(level): a turn began (level: the thinking solid to roll). ncCodePanel.stop(): it ended.
// ncCodePanel.open() / close() / isOpen().
var ncCodePanel = (function () {
  var ROLLED = 10;    // a command's first lines are rolled along one by one; the rest comes in as one piece
  var SHOWN = 40;     // lines on show before "Show all"
  var KEEP = 64;      // commands kept in the panel (what the server keeps)
  var KEY = 'nc_code_panel';
  var panel = document.getElementById('nc-code');
  var list = document.getElementById('nc-code-list');
  var toggle = document.getElementById('nc-code-toggle');
  var items = {}, order = [], after = 0, peeked = 0, asking = false, again = false, timer = 0, round = 0;
  var turn = 0, turnAt = 0, level = 9, cursor = null, pinned = true, byHand = 0, ending = 0;

  function say(v) { try { localStorage.setItem(KEY, v); } catch (e) { /* not kept */ } }
  function said() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function isOpen() { return !panel.hidden; }
  function make(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function secs(ms) { return ms >= 60000 ? ncSpan(ms) : ms >= 1000 ? (ms / 1000).toFixed(1) + 's' : ms + ' ms'; }

  function empty() {
    if (order.length || list.querySelector('.nc-code-none')) return;
    list.appendChild(make('div', 'nc-code-none', 'No commands yet. When the AI runs one, its code shows here and the thinking icon rolls along it.'));
  }
  function forget() {
    items = {}; order = []; after = 0;
    [].slice.call(list.querySelectorAll('.nc-code-item, .nc-code-none')).forEach(function (e) { e.remove(); });
  }
  // Down to the newest, unless you scrolled up or the icon is rolling (then its line is what stays in view).
  function toEnd() { if (pinned && (!cursor || cursor.idle())) list.scrollTop = list.scrollHeight; }

  function lineOf(text, lang) {
    var cls = lang !== 'diff' ? '' : text.indexOf('--- ') === 0 ? 'is-file' : text.charAt(0) === '+' ? 'is-add' : text.charAt(0) === '-' ? 'is-cut' : '';
    return make('div', cls, text);
  }
  // One command: its name and state, its code line by line, and later what came back.
  function build(c) {
    var it = { el: make('section', 'nc-code-item'), done: false, roll: [] };
    var head = make('div', 'nc-code-head');
    head.appendChild(ncCmdIcon(c.glyph, 16));
    var name = (c.plugin && c.plugin !== 'agent' ? c.plugin + '/' : '') + c.command;
    head.appendChild(make('span', 'nc-code-name', name));
    it.state = make('span', 'nc-code-state');
    head.appendChild(it.state);
    var code = c.code || { lang: 'call', text: name, cut: 0 };
    var copy = make('button', 'nc-code-btn', 'Copy');
    copy.type = 'button';
    copy.setAttribute('aria-label', 'Copy the code of ' + name);
    copy.onclick = function () {
      if (!navigator.clipboard) return;
      navigator.clipboard.writeText(code.lang === 'shell' ? code.text.replace(/^\\$ /, '') : code.text)
        .then(function () { copy.textContent = 'Copied'; setTimeout(function () { copy.textContent = 'Copy'; }, 1500); }, function () { copy.textContent = 'Not copied'; });
    };
    head.appendChild(copy);
    it.el.appendChild(head);
    var box = make('div', 'nc-code-text');
    var lines = code.text.split('\\n');
    lines.slice(0, ROLLED).forEach(function (t) { var l = lineOf(t, code.lang); box.appendChild(l); it.roll.push(l); });
    if (lines.length > ROLLED) {
      var rest = make('div');
      lines.slice(ROLLED).forEach(function (t, i) { var l = lineOf(t, code.lang); if (i + ROLLED >= SHOWN) l.hidden = true; rest.appendChild(l); });
      box.appendChild(rest);
      it.roll.push(rest);
      if (lines.length > SHOWN) {
        var more = make('button', 'nc-code-btn nc-code-more', 'Show all ' + lines.length + ' lines');
        more.type = 'button';
        more.onclick = function () { [].forEach.call(rest.children, function (l) { l.hidden = false; }); more.remove(); };
        box.appendChild(more);
      }
    }
    if (code.cut) box.appendChild(make('div', 'is-file', '(' + code.cut + ' more characters not kept)'));
    it.el.appendChild(box);
    return it;
  }
  function put(c, running) {
    var it = items[c.id], fresh = !it;
    if (fresh) {
      it = items[c.id] = build(c);
      order.push(c.id);
      var none = list.querySelector('.nc-code-none');
      if (none) none.remove();
      list.appendChild(it.el);
      // Only this turn's commands are rolled along; older ones are simply there.
      if (cursor && c.at >= turnAt - 1000) it.roll.forEach(function (l) { cursor.play(l); });
    }
    if (it.done) return;
    it.at = c.at;
    it.done = !running;
    it.el.classList.toggle('is-running', running);
    it.el.classList.toggle('is-failed', !running && c.ok === false);
    it.state.textContent = running ? 'running ' + secs(Math.max(0, Date.now() - c.at)) : (c.ok === false ? 'failed' : '\\u2713') + (typeof c.ms === 'number' ? ' ' + secs(c.ms) : '');
    if (!running && c.output) {
      var out = make('details', 'nc-code-out');
      out.appendChild(make('summary', '', 'What came back'));
      out.appendChild(make('pre', '', c.output));
      if (c.ok === false) out.open = true;
      it.el.appendChild(out);
    }
  }
  function draw(d) {
    if (d.last < after) forget(); // the server started again: its numbers begin at 1 once more
    after = d.last;
    var running = {};
    d.running.forEach(function (c) { running[c.id] = 1; });
    d.commands.map(function (c) { return { c: c, r: false }; }).concat(d.running.map(function (c) { return { c: c, r: true }; }))
      .sort(function (a, b) { return a.c.at - b.c.at || a.c.id - b.c.id; })
      .forEach(function (x) { put(x.c, x.r); });
    // One that stopped running without ever saying how it went.
    order.forEach(function (id) {
      var it = items[id];
      if (!it.done && !running[id]) { it.done = true; it.el.classList.remove('is-running'); it.state.textContent = 'ended'; }
    });
    while (order.length > KEEP) { var old = order.shift(); items[old].el.remove(); delete items[old]; }
    empty();
    if (cursor) cursor.settle();
    toEnd();
  }

  function look() {
    if (asking) { again = true; return; }
    if (!isOpen() && !(turn && mayOpen())) return;
    asking = true;
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var cut = setTimeout(function () { if (ctl) ctl.abort(); }, 4000);
    var closed = !isOpen();
    fetch('/api/bun-commands?code=1&after=' + (closed ? peeked : after), ctl ? { signal: ctl.signal } : undefined)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.commands || !d.running) return;
        if (closed) {
          // Closed: the turn's first command opens it, and then it asks for everything it has not drawn.
          peeked = d.last;
          if (!turn || isOpen() || !mayOpen()) return;
          if (d.commands.concat(d.running).some(function (c) { return c.at >= turnAt - 1000; })) { show(); again = true; }
          return;
        }
        if (isOpen()) draw(d);
      })
      .catch(function () { if (isOpen()) empty(); /* the next look tries again */ })
      .then(function () { clearTimeout(cut); asking = false; if (again) { again = false; look(); } });
  }
  // By itself it opens only beside the chat, never over it, in the place of the collaborate panel, or after it was closed by hand.
  function mayOpen() { return said() !== 'closed' && !document.body.classList.contains('nc-collab-open') && !document.body.classList.contains('nc-studio-open') && window.innerWidth >= 1000 && !(document.body.classList.contains('ncc-open') && window.innerWidth < 1280); }

  function roll() {
    if (!turn || cursor || !isOpen()) return;
    cursor = ncRollCursor(list, { level: level, backlog: ROLLED + 4, shoot: 260, hop: 110, onLine: function (line) {
      if (!pinned) return;
      var l = line.getBoundingClientRect(), box = list.getBoundingClientRect();
      var over = Math.min(l.bottom, l.top + 200) - box.bottom + 40;
      if (over > 0) list.scrollTop += over;
      else if (l.top < box.top) list.scrollTop -= box.top - l.top + 40;
    } });
    cursor.settle();
  }
  function unroll() { clearInterval(ending); ending = 0; if (cursor) { cursor.stop(); cursor = null; } }
  function show() {
    if (window.ncCollab) ncCollab.close();
    if (window.ncStudioPanel) ncStudioPanel.close(true);
    panel.hidden = false;
    document.body.classList.add('nc-code-open');
    toggle.setAttribute('aria-expanded', 'true');
    pinned = true;
    empty();
    roll();
    toEnd();
  }
  function open() { say('open'); if (!isOpen()) show(); look(); }
  // quiet: another panel takes the place, which is not the same as being closed by hand.
  function close(quiet) {
    var had = panel.contains(document.activeElement);
    if (quiet !== true) say('closed');
    unroll();
    panel.hidden = true;
    document.body.classList.remove('nc-code-open');
    toggle.setAttribute('aria-expanded', 'false');
    if (had) toggle.focus();
  }
  function start(l) {
    unroll();
    turn = ++round; turnAt = Date.now(); level = typeof l === 'number' ? l : 9;
    pinned = true;
    roll();
    look();
  }
  // The turn is over: one more look for its last command, then the icon finishes the lines it still has and goes.
  function stop() {
    if (!turn) return;
    var mine = turn, until = Date.now() + 6000;
    look();
    clearInterval(ending);
    ending = setInterval(function () {
      if (turn !== mine) return;
      if (!asking && (!cursor || cursor.idle() || Date.now() > until)) { turn = 0; unroll(); }
    }, 400);
  }

  toggle.addEventListener('click', function () { if (isOpen()) close(); else open(); });
  document.getElementById('nc-code-close').addEventListener('click', close);
  panel.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  // Only your own scrolling lets go of the newest line; the panel's does not.
  ['wheel', 'touchmove', 'pointerdown', 'keydown'].forEach(function (n) { list.addEventListener(n, function () { byHand = Date.now(); }, { passive: true }); });
  list.addEventListener('scroll', function () { if (Date.now() - byHand < 1500) pinned = list.scrollTop + list.clientHeight >= list.scrollHeight - 60; });
  // Every 0.7 s while the AI thinks; every 3 s while the panel is only open (a trigger or a task may run one).
  var beat = 0;
  timer = setInterval(function () { if (document.hidden) return; if (turn || ++beat % 4 === 0) look(); }, 700);
  if (said() === 'open' && window.innerWidth >= 1000) { show(); look(); }
  return { start: start, stop: stop, open: open, close: close, isOpen: isOpen };
})();
`;
