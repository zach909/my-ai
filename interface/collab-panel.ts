/**
 * The collaborate panel of the chat page (owner, 2026-12-31: "Add tools side panel for collaboration", docs/COLLAB_PANEL.md).
 *
 * One panel on the right with what working together takes: who is in the chat, how many AIs work on a message, and the
 * tools a message can bring. It owns none of it: people-chat.ts, team-mode-picker.ts, chat-context.ts and chat-plus.ts
 * keep the state, and this shows it and works their controls, so the two can never say different things. Each of them
 * calls ncCollab.draw() when something changed.
 *
 * It docks where the command code panel does, so only one of the two is open. Closed until its button is pressed.
 *
 * Plain DOM, text nodes only. The client script lives inside the page's template string: no backtick, no backslash.
 */

export const COLLAB_CSS = `
  #nc-collab-toggle { background: none; border: 1px solid var(--border); color: var(--text); border-radius: 999px; padding: 4px 12px; min-height: 44px; font: inherit; font-size: 13px; cursor: pointer; }
  #nc-collab-toggle[aria-expanded="true"] { background: rgba(185,185,185,.16); border-color: rgba(185,185,185,.5); }
  #nc-collab {
    position: fixed; top: 0; right: 0; bottom: 0; z-index: 29; width: min(440px, 100vw); box-sizing: border-box;
    display: flex; flex-direction: column; gap: 10px; padding: 14px env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) 12px;
    background: rgba(18,18,18,0.97); border-left: 1px solid var(--border); border-radius: 34px 0 0 34px;
    backdrop-filter: blur(26px) saturate(1.5); box-shadow: -8px 0 24px rgba(0,0,0,0.35), 1px 0 0 rgba(255,255,255,0.08) inset;
  }
  #nc-collab[hidden], #nc-collab [hidden] { display: none; }
  @media (max-width: 999px) { #nc-collab { z-index: 31; } }
  @media (max-width: 520px) { #nc-collab { border-radius: 0; border-left: none; } }
  #nc-collab-body { flex: 1; min-height: 0; overflow-y: auto; padding: 0 14px 28px 8px; font-size: 13px; line-height: 1.45; }
  #nc-collab section + section { margin-top: 18px; padding-top: 18px; border-top: 1px solid var(--border); }
  #nc-collab h3 { margin: 0 0 8px; font-size: 14px; font-weight: 600; }
  #nc-collab h4 { margin: 14px 0 6px; font-size: 13px; font-weight: 600; }
  #nc-collab p { margin: 0 0 10px; color: rgba(240,240,240,.62); }
  .nco-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .nco-btn {
    min-height: 44px; padding: 5px 14px; font: inherit; color: var(--text); cursor: pointer;
    background: rgba(240,240,240,.07); border: 1px solid var(--border); border-radius: 999px; transition: all .3s cubic-bezier(.34,1.56,.64,1);
  }
  .nco-btn:hover:enabled { background: rgba(185,185,185,.28); }
  .nco-btn:active:enabled { transform: scale(.95); }
  .nco-btn:disabled { opacity: .4; cursor: default; }
  .nco-btn[aria-pressed="true"] { background: rgba(185,185,185,.16); border-color: rgba(185,185,185,.5); color: #d8d8d8; }
  .nco-list { list-style: none; margin: 0 0 10px; padding: 0; display: flex; flex-direction: column; gap: 8px; }
  .nco-person { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 7px 8px 7px 12px; border: 1px solid var(--border); border-radius: 24px; background: rgba(244,244,244,.05); }
  .nco-person.is-side { border-color: rgba(185,185,185,.5); background: rgba(185,185,185,.16); }
  .nco-name { flex: 1 1 110px; min-width: 0; min-height: 30px; display: flex; flex-direction: column; justify-content: center; }
  .nco-name b, .nco-name small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nco-name b { font-weight: 600; }
  .nco-name small { font-size: 12px; opacity: .7; }
  .nco-check { display: inline-flex; align-items: center; gap: 9px; min-height: 44px; margin-right: 10px; cursor: pointer; }
  .nco-check input, .nco-mode input { accent-color: #b6b6b6; margin: 0; flex: none; }
  .nco-check input:disabled + span { opacity: .4; }
  #nco-modes { border: 0; margin: 0; padding: 0; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
  .nco-mode { display: flex; align-items: flex-start; gap: 12px; padding: 11px 14px; border: 1px solid transparent; border-radius: 22px; cursor: pointer; }
  .nco-mode input { margin-top: 3px; }
  .nco-mode:hover { background: rgba(240,240,240,.07); }
  .nco-mode:has(input:checked) { background: rgba(185,185,185,.16); border-color: rgba(185,185,185,.5); }
  .nco-mode span { min-width: 0; }
  .nco-mode b { display: block; font-weight: 600; }
  .nco-mode small { display: block; font-size: 12px; color: rgba(240,240,240,.62); }
  #nco-modes:disabled { opacity: .5; }
  #nco-find { width: 100%; box-sizing: border-box; min-height: 44px; margin-bottom: 8px; font: inherit; font-size: 14px; color: var(--text); background: rgba(11,13,16,.5); border: 1px solid var(--border); border-radius: 999px; padding: 8px 16px; }
  .nco-tool { display: block; width: 100%; text-align: left; border-radius: 22px; padding: 8px 14px; }
  .nco-tool b { display: block; font-weight: 600; }
  .nco-tool small { display: block; font-size: 12px; opacity: .7; overflow-wrap: anywhere; }
  #nc-collab #ncp-form { margin-bottom: 10px; }
  #nc-collab #ncp-form fieldset { padding: 0; }
  @media (max-width: 600px) { #nco-find { font-size: 16px; } }
  @media (prefers-reduced-motion: reduce) { .nco-btn { transition: none; } }
`;

/** Goes in the header, beside People. */
export const COLLAB_HEADER_HTML = `<button type="button" id="nc-collab-toggle" aria-controls="nc-collab" aria-expanded="false" title="Work together: the people in this chat, how many AIs work on it, and the tools">Collaborate</button>`;

export const COLLAB_HTML = `
<aside id="nc-collab" aria-labelledby="nco-title" hidden>
  <div class="nc-code-top"><h2 id="nco-title">Collaborate</h2><button type="button" class="nc-code-btn" id="nc-collab-close">Close</button></div>
  <div id="nc-collab-body">
    <section aria-labelledby="nco-people-h">
      <h3 id="nco-people-h">People</h3>
      <label class="nco-check"><input type="checkbox" id="nco-several"><span>Several people in this chat</span></label>
      <p id="nco-people-note"></p>
      <ul class="nco-list" id="nco-people"></ul>
      <div id="nco-form-slot"></div>
      <div class="nco-row">
        <button type="button" class="nco-btn" data-k="add" id="nco-add">+ Add a person</button>
        <button type="button" class="nco-btn" id="nco-all">Let every AI write</button>
        <button type="button" class="nco-btn" id="nco-stop">Stop writing</button>
      </div>
    </section>
    <section aria-labelledby="nco-team-h">
      <h3 id="nco-team-h">AIs on each message</h3>
      <p id="nco-team-note"></p>
      <fieldset id="nco-modes" aria-labelledby="nco-team-h"></fieldset>
      <div class="nco-row" style="margin-top:8px">
        <label class="nco-check" title="When a message asks for several things, each may go to its own agent."><input type="checkbox" id="nco-split"><span>Split big messages</span></label>
        <label class="nco-check" title="When you ask a question, 3 AIs answer it alone and you get the answer most of them reached. About 5 times slower."><input type="checkbox" id="nco-hive"><span>Hive on questions</span></label>
      </div>
    </section>
    <section aria-labelledby="nco-tools-h">
      <h3 id="nco-tools-h">Tools</h3>
      <div class="nco-row" id="nco-acts" role="group" aria-label="Add to the chat"></div>
      <h4>For your next message</h4>
      <p id="nco-tools-note"></p>
      <label for="nco-find" class="sr-only">Find a tool</label>
      <input type="search" id="nco-find" placeholder="Find a tool" autocomplete="off">
      <div class="nco-list" id="nco-tools" role="group" aria-label="Tools for your next message"></div>
    </section>
  </div>
</aside>
`;

/**
 * ncCollab, for the page:
 *   install({ go(who), stop() })   who: a name, or "all"
 *   draw()                         something it shows has changed (does nothing while it is closed)
 *   open() / close() / isOpen()
 */
export const COLLAB_CLIENT_JS = `
var ncCollab = (function () {
  var KEY = 'nc_collab_panel';
  function $(id) { return document.getElementById(id); }
  var panel = $('nc-collab'), toggle = $('nc-collab-toggle'), form = $('ncp-form'), formHome = form.parentNode;
  var api = null, tools = [], toolsNote = 'Looking for tools...', asked = 0, timer = 0;

  function make(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function button(key, cls, text, press) {
    var b = make('button', cls, text);
    b.type = 'button'; b.dataset.k = key; b.onclick = press;
    return b;
  }
  function isOpen() { return !panel.hidden; }
  function narrow() { return window.innerWidth < 1000; }
  function keep(v) { try { localStorage.setItem(KEY, v); } catch (e) { /* not kept */ } }

  function drawPeople() {
    var on = ncPeople.on(), all = ncPeople.all().people, me = ncPeople.side().id, list = $('nco-people');
    var off = window.ncTeamMode && ncTeamMode.modelOff(), ais = all.filter(function (p) { return p.ai !== 'none'; });
    $('nco-several').checked = on;
    $('nco-people-note').textContent = (on ? 'Sending only adds to the chat. An AI writes when you press "Let it write", or type /go.'
      : 'The AI answers what you send. Add a person, and it waits until you let it write.')
      + (off ? ' The AIs here need Kimi to write, and it is off (Settings > General > AI model).' : '');
    list.textContent = '';
    all.forEach(function (p) {
      var row = make('li', 'nco-person' + (on && p.id === me ? ' is-side' : '')), name = make('span', 'nco-name');
      row.dataset.person = p.id;
      name.appendChild(make('b', '', p.name));
      var about = [ncPeople.tag(p) || (p.id === 'me' && p.name === 'You' ? '' : 'a person'), on && p.id === me ? 'you write as them' : ''];
      if (p.id === 'me') about = [on && p.id === me ? 'you write as yourself' : ''];
      about = about.filter(Boolean).join(', ');
      if (about) name.appendChild(make('small', '', about));
      row.appendChild(name);
      function add(key, text, label, press) { var b = button(key + p.id, 'nco-btn', text, press); b.setAttribute('aria-label', label); row.appendChild(b); }
      if (on && p.id !== me) add('as', 'Write as', 'Write as ' + p.name, function () { ncPeople.go(p.id); });
      if (on && p.ai !== 'none') add('go', 'Let it write', 'Let ' + p.name + ' write', function () { api.go(p.name); });
      if (on) add('ed', 'Edit', 'Edit ' + p.name, function () { ncPeople.form(p.id); });
      list.appendChild(row);
    });
    $('nco-add').hidden = $('ncp-add').hidden;
    $('nco-all').hidden = !on || ais.length < 2;
  }

  function drawTeam() {
    var on = ncPeople.on(), box = $('nco-modes'), pick = $('team-mode'), instant = $('route-instant').checked;
    var modes = [{ id: '', name: 'One AI', what: 'One AI answers. The fastest.', time: '' }].concat(ncTeamMode.list());
    modes.forEach(function (m) {
      var input = $('nco-mode-' + (m.id || 'one'));
      if (!input) {
        var row = make('label', 'nco-mode'), text = make('span');
        input = make('input');
        input.type = 'radio'; input.name = 'nco-mode'; input.value = m.id; input.id = 'nco-mode-' + (m.id || 'one');
        input.onchange = function () { ncTeamMode.pick(m.id); };
        text.appendChild(make('b', '', m.name)); text.appendChild(make('small', '', m.what)); text.appendChild(make('small'));
        row.appendChild(input); row.appendChild(text); box.appendChild(row);
      }
      input.parentNode.lastChild.lastChild.textContent = m.time;
      input.checked = pick.value === m.id;
    });
    box.disabled = on || instant;
    $('nco-team-note').textContent = on ? 'Not used with several people: each AI writes alone when you let it.'
      : instant ? 'Not used with Instant, which is on (behind +).'
      : ncTeamMode.modelOff() ? 'More than one AI needs Kimi, which is off (Settings > General > AI model). Until then your own network answers alone.'
      : 'More AIs take longer. None of these has been shown to answer better than one AI.';
    [['nco-split', 'route-split'], ['nco-hive', 'route-hive']].forEach(function (b) {
      var from = $(b[1]);
      $(b[0]).checked = from.checked; $(b[0]).disabled = on || from.disabled;
    });
  }

  // The same buttons as behind +. A press works the real one.
  function drawActs() {
    var box = $('nco-acts');
    box.textContent = '';
    [].slice.call(document.querySelectorAll('#plus-tools button, #input-area > #share-screen-btn, #input-area > #share-devices-btn')).forEach(function (b, i) {
      // Ideas and the hive's suggestions are for a chat with you and the AI alone; the tools have their own list below.
      if (b.hidden || b.id === 'plus-pick' || (ncPeople.on() && /^nc-(ideas-btn|hive-suggest)$/.test(b.id))) return;
      var name = b.textContent.trim();
      var mine = button('act' + (b.id || i), 'nco-btn', name, function () {
        if (narrow()) close(); // it opens something of its own, or goes on in the message box
        b.click();
      });
      mine.title = b.title;
      if (b.hasAttribute('aria-pressed')) mine.setAttribute('aria-pressed', b.getAttribute('aria-pressed'));
      box.appendChild(mine);
    });
  }

  function drawTools() {
    var box = $('nco-tools'), on = ncPeople.on(), secret = !!(window.ncChats && ncChats.incognito());
    $('nco-tools-note').textContent = on ? 'With several people in the chat nothing runs but the AI you let write, so tools are off.'
      : secret ? 'Incognito chats use no tools: a tool keeps a record of what it did.' : toolsNote;
    box.textContent = '';
    tools.forEach(function (t) {
      var picked = ncContext.has('+', t), b = button('tool' + t.id, 'nco-btn nco-tool', '', function () { ncContext.toggle('+', t); });
      b.appendChild(make('b', '', t.label));
      if (t.hint && t.hint !== t.label) b.appendChild(make('small', '', t.hint));
      b.setAttribute('aria-pressed', String(picked));
      b.disabled = (on || secret) && !picked; // a picked one can still be taken off
      box.appendChild(b);
    });
  }
  async function findTools() {
    var mine = ++asked, q = $('nco-find').value.trim(), got = null;
    try { var r = await fetch('/api/chat/tools?q=' + encodeURIComponent(q)); if (r.ok) got = (await r.json()).items || []; } catch (e) { /* no server */ }
    if (mine !== asked) return;
    tools = got || [];
    toolsNote = !got ? 'The list of tools could not be read. Try again in a moment.' : got.length ? 'Pick what the AI should use for it.' : q ? 'No tool like that.' : 'No tools are switched on.';
    draw();
  }

  function draw() {
    if (!api || !isOpen()) return;
    // Rows are made again, so the keyboard goes back to the button it was on.
    var at = document.activeElement, key = panel.contains(at) && at.dataset ? at.dataset.k : '';
    drawPeople(); drawTeam(); drawActs(); drawTools();
    if (key && !at.isConnected) {
      var again = [].slice.call(panel.querySelectorAll('[data-k]')).find(function (b) { return b.dataset.k === key; });
      (again || $('nc-collab-close')).focus();
    }
  }
  function open() {
    keep('open');
    if (isOpen()) return;
    ncCodePanel.close(true);
    if (window.ncStudioPanel) ncStudioPanel.close(true);
    ncPeople.closeForm();
    $('nco-form-slot').appendChild(form); // the one form for a person, where it is in sight
    panel.hidden = false;
    document.body.classList.add('nc-collab-open');
    toggle.setAttribute('aria-expanded', 'true');
    draw(); findTools();
  }
  function close() {
    if (!isOpen()) return;
    var had = panel.contains(document.activeElement);
    keep('closed');
    ncPeople.closeForm();
    formHome.insertBefore(form, formHome.firstChild);
    panel.hidden = true;
    document.body.classList.remove('nc-collab-open');
    toggle.setAttribute('aria-expanded', 'false');
    if (had) toggle.focus();
  }

  function install(page) {
    api = page;
    toggle.onclick = function () { if (isOpen()) close(); else { open(); $('nc-collab-close').focus(); } };
    $('nc-collab-close').onclick = close;
    panel.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); close(); } });
    $('nco-several').onchange = function () {
      var want = this.checked;
      $('ncp-toggle').click();
      if (ncPeople.on() !== want) { ncChat.toast('Wait until the answer being written is there.'); draw(); }
    };
    $('nco-add').onclick = function () { ncPeople.form(); };
    $('nco-all').onclick = function () { api.go('all'); };
    $('nco-stop').onclick = function () { api.stop(); };
    [['nco-split', 'route-split'], ['nco-hive', 'route-hive']].forEach(function (b) { $(b[0]).onchange = function () { $(b[1]).click(); draw(); }; });
    $('nco-find').oninput = function () { clearTimeout(timer); timer = setTimeout(findTools, 150); };
    ['route-split', 'route-hive'].forEach(function (id) { $(id).addEventListener('change', draw); });
    ['share-screen-btn', 'share-devices-btn'].forEach(function (id) { if ($(id)) new MutationObserver(draw).observe($(id), { attributes: true, attributeFilter: ['aria-pressed', 'hidden'] }); });
    var was = null;
    try { was = localStorage.getItem(KEY); } catch (e) { /* storage may be blocked */ }
    if (was === 'open' && !narrow()) open();
  }
  return { install: install, draw: draw, open: open, close: close, isOpen: isOpen };
})();
`;
