/**
 * The chat page's half of the agent harness (interface/workbench/): what the AI does besides writing its answer.
 *
 *   Texting   it reacts to a message, answers as a quoted reply, or sends more than one message (data.texting from
 *             /api/chat, chat-tools.ts). Its reactions are chips like yours, marked as its own and not clickable.
 *   Ideas     three things you might say next (POST /api/chat/ideas). Tap one to put it in the message box; the
 *             small ✕ says "not useful". Both feed the watcher (thumbs up / down). "After every reply" keeps them coming.
 *   Asks      a task the AI wants to start on its own waits here with Accept / Not now (autonomy level "ask", or
 *             "auto" when the checker wants to know more).
 *   The dot   a tiny coral dot in the header lights when something happened by itself (a trigger fired, a task ran).
 *             Click it, or press Ctrl+Alt+L, for the log, the level (ask / auto / full) and the stop switch.
 *   Profiles  behaviour-dial profiles (work, chill ...) set the Questions dial and the effort for you by the clock;
 *             pick one by hand, or Auto.
 *
 * Everything here is this repository's own code. It is spliced into HTML_TEMPLATE (a template string), so it holds no
 * backticks and no dollar-brace pairs, and every backslash is doubled.
 */

export const HARNESS_CSS = `
  #nc-dot {
    width: 12px; height: 12px; padding: 0; border-radius: 999px; cursor: pointer;
    background: rgba(227,169,157,.25); border: 1px solid rgba(227,169,157,.5);
    transition: transform .2s cubic-bezier(.34,1.56,.64,1), background .2s;
  }
  #nc-dot.lit { background: #e3a99d; box-shadow: 0 0 10px rgba(227,169,157,.8); }
  #nc-dot.killed { background: #ff9aa8; box-shadow: 0 0 10px rgba(255,154,168,.7); }
  #nc-dot:hover { transform: scale(1.3); }
  #nc-dot[hidden] { display: none; }
  #nc-auto-panel {
    position: fixed; z-index: 30; top: 64px; right: 18px; width: min(420px, calc(100vw - 36px)); max-height: 70vh;
    display: flex; flex-direction: column; gap: 10px; padding: 16px 18px;
    background: rgba(27,18,22,.82); color: #f8ede9;
    backdrop-filter: blur(26px) saturate(1.5); -webkit-backdrop-filter: blur(26px) saturate(1.5);
    border: 1px solid rgba(255,228,218,.2); border-radius: 32px; box-shadow: 0 24px 60px rgba(0,0,0,.5), 0 0 30px rgba(227,169,157,.12);
    font-size: 13px;
  }
  #nc-auto-panel[hidden] { display: none; }
  #nc-auto-panel h2 { margin: 0; font-size: 14px; font-weight: 600; color: #efd0c8; }
  #nc-auto-panel .row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  #nc-made, #nc-pw-list, #nc-improve-out { overflow-y: auto; max-height: 40vh; display: flex; flex-direction: column; gap: 6px; }
  #nc-made div, #nc-pw-list div { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 6px 10px; border-radius: 14px; background: rgba(255,240,232,.06); }
  /* Code needs room: with this tab open the panel is wider and scrolls as a whole. */
  #nc-auto-panel:has(#nc-autos:not([hidden])) { overflow-y: auto; width: min(640px, calc(100vw - 36px)); }
  #nc-autos { display: flex; flex: none; flex-direction: column; gap: 8px; }
  #nc-autos > * { flex: none; }
  #nc-autos-list { display: flex; flex-direction: column; gap: 6px; }
  #nc-autos-list > div { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px 12px; border-radius: 18px; background: rgba(240,240,240,.06); color: #f0f0f0; }
  #nc-autos-list span { flex: 1 1 100%; overflow-wrap: anywhere; }
  #nc-autos-code { box-sizing: border-box; width: 100%; height: 220px; resize: vertical; font: 12px/1.5 ui-monospace, monospace; white-space: pre; overflow: auto; color: #f0f0f0; background: rgba(12,12,12,.5); border: 1px solid rgba(235,235,235,.2); border-radius: 18px; padding: 12px 14px; tab-size: 2; }
  [data-pane][hidden] { display: none !important; }
  .nc-field { font: inherit; font-size: 12px; color: #f8ede9; background: rgba(20,12,14,.4); border: 1px solid rgba(255,228,218,.2); border-radius: 999px; padding: 6px 12px; min-width: 0; flex: 1 1 120px; }
  #nc-auto-log { overflow-y: auto; display: flex; flex-direction: column; gap: 6px; padding-right: 4px; }
  #nc-auto-log div { padding: 6px 10px; border-radius: 14px; background: rgba(255,240,232,.06); line-height: 1.4; }
  #nc-auto-log b { color: #efd0c8; font-weight: 600; margin-right: 6px; }
  #nc-auto-log time { display: block; font-size: 11px; opacity: .55; }
  .nc-pill {
    font: inherit; font-size: 12px; color: #f8ede9; cursor: pointer;
    background: rgba(255,238,230,.07); border: 1px solid rgba(255,228,218,.2); border-radius: 999px; padding: 5px 12px;
    transition: transform .2s cubic-bezier(.34,1.56,.64,1), background .15s;
  }
  .nc-pill:hover { background: rgba(227,169,157,.28); transform: translateY(-1px) scale(1.03); }
  .nc-pill:active { transform: scale(.95); }
  .nc-pill.primary, .nc-pill[aria-pressed="true"] { background: rgba(227,169,157,.16); border-color: rgba(227,169,157,.5); color: #efd0c8; }
  .nc-pill.stop { border-color: rgba(255,154,168,.6); color: #ffc9d0; }
  #nc-ideas:has(> #nc-ideas-list:empty) { display: none !important; }
  #nc-asks, #nc-ideas {
    position: relative; z-index: 1; display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
    padding: 8px 24px 0; background: rgba(20,23,28,.4); backdrop-filter: blur(30px); font-size: 13px;
  }
  #nc-asks[hidden] { display: none; }
  #nc-asks .ask { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 6px 8px 6px 14px; border-radius: 999px; background: rgba(227,169,157,.1); border: 1px solid rgba(227,169,157,.35); }
  .nc-idea { display: inline-flex; align-items: center; gap: 2px; }
  .nc-idea .nc-pill { max-width: 46ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nc-idea .nc-no { padding: 2px 7px; font-size: 11px; opacity: .6; }
  .nc-reaction.nc-ai { cursor: default; background: rgba(143,227,168,.1); border-color: rgba(143,227,168,.4); }
  .nc-reaction.nc-ai:hover { transform: none; }
  #dial-profile { font: inherit; font-size: 12px; color: #f8ede9; background: rgba(255,238,230,.07); border: 1px solid rgba(255,228,218,.2); border-radius: 999px; padding: 5px 10px; }
  #dial-profile option { background: #1b1216; }

  #nc-skills-open { min-width:44px; min-height:40px; padding:5px 12px; }
  #nc-skills-drawer { position:fixed; z-index:40; top:68px; right:18px; width:min(520px,calc(100vw - 28px)); max-height:78vh; overflow:auto; padding:16px; border:1px solid rgba(255,228,218,.2); border-radius:24px; background:rgba(20,16,18,.97); color:#f8ede9; box-shadow:0 20px 60px rgba(0,0,0,.55); }
  #nc-skills-drawer[hidden] { display:none; }
  #nc-skills-drawer .nc-skills-head, #nc-skills-drawer .nc-skills-row { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
  #nc-skills-drawer .nc-skills-head { justify-content:space-between; margin-bottom:10px; }
  #nc-skills-drawer .nc-skills-search { width:100%; min-height:44px; margin:8px 0; }
  #nc-skills-results { display:grid; gap:8px; max-height:48vh; overflow:auto; }
  .nc-skill-card { display:flex; align-items:center; gap:10px; padding:10px; border:1px solid rgba(255,228,218,.15); border-radius:16px; background:rgba(255,240,232,.05); }
  .nc-skill-card .nc-skill-copy { flex:1; min-width:0; }
  .nc-skill-card .nc-skill-name { font-weight:600; }
  .nc-skill-card .nc-skill-desc { font-size:12px; opacity:.7; }
  #nc-seasonal-skills { display:flex; gap:4px; align-items:center; }
  #nc-seasonal-skills button { min-width:38px; min-height:38px; padding:4px; font-size:18px; }
  @media(max-width:520px) { #nc-skills-drawer { top:58px; right:8px; width:calc(100vw - 16px); max-height:82vh; } #nc-seasonal-skills button { min-width:44px; min-height:44px; } #nc-skills-open { min-height:44px; } }
\n  @media (prefers-reduced-motion: reduce) { .nc-pill, #nc-dot { transition: none; } }
  /* Phones: every control is at least 44px tall so it can be tapped (test/platform/mobile-ui.test.mjs).
     The dot keeps its 12px look; only the area you can tap around it grows. */
  @media (max-width: 520px) {
    .nc-pill, .nc-field, #dial-profile { min-height: 44px; }
    #nc-dot, #nc-dot.lit, #nc-dot.killed { position: relative; width: 44px; height: 44px; background: transparent; border-color: transparent; box-shadow: none; }
    #nc-dot::before {
      content: ''; position: absolute; left: 50%; top: 50%; width: 12px; height: 12px; margin: -6px 0 0 -6px; box-sizing: border-box;
      border-radius: 999px; background: rgba(227,169,157,.25); border: 1px solid rgba(227,169,157,.5);
    }
    #nc-dot.lit::before { background: #e3a99d; box-shadow: 0 0 10px rgba(227,169,157,.8); }
    #nc-dot.killed::before { background: #ff9aa8; box-shadow: 0 0 10px rgba(255,154,168,.7); }
  }
`;

/** Goes in the header, before the status text. */
export const HARNESS_HEADER_HTML = `<button type="button" id="nc-skills-open" class="nc-pill" aria-haspopup="dialog" aria-controls="nc-skills-drawer" aria-expanded="false" title="Prompting skills">Skills</button><span id="nc-seasonal-skills" aria-label="Skills for today"></span><button type="button" id="nc-dot" hidden aria-haspopup="dialog" aria-controls="nc-auto-panel" aria-label="What the AI did by itself (Ctrl+Alt+L)" title="What the AI did by itself (Ctrl+Alt+L)"></button>`;

/** Goes between the chat and the message box. */
export const HARNESS_BAR_HTML = `
<div id="nc-skills-drawer" role="dialog" aria-label="Prompting Skills Store" hidden>
  <div class="nc-skills-head"><h2 style="margin:0">Prompting Skills</h2><button type="button" class="nc-pill" id="nc-skills-close">Close</button></div>
  <div class="nc-skills-row"><span class="nc-dim">Show more · Find a prompt style or skill</span><button type="button" class="nc-pill primary" id="nc-skill-random">🎲 Random personality</button></div>
  <label for="nc-skills-search" class="sr-only">Search prompting skills</label>
  <input id="nc-skills-search" class="nc-field nc-skills-search" type="search" placeholder="Search the Skill Store…" autocomplete="off">
  <div id="nc-skills-results" aria-live="polite"></div>
  <p class="nc-dim" style="font-size:11px;margin:10px 0 0">Skills only add instructions when you activate them. Date-based icons appear automatically; nothing runs or sends messages in the background.</p>
</div>
<div id="nc-auto-panel" role="dialog" aria-label="The AI on its own" hidden>
  <div class="row" style="justify-content:space-between"><h2>The AI on its own</h2><button type="button" class="nc-pill" id="nc-auto-close" aria-label="Close">Close</button></div>
  <div class="row" role="group" aria-label="How much it may start by itself">
    <span class="nc-dim">Starts tasks:</span>
    <button type="button" class="nc-pill" data-level="ask" title="Every task asks you first">Ask me</button>
    <button type="button" class="nc-pill" data-level="auto" title="A second network judges each one: genuine, not genuine, tell me more, or shut it down">Auto check</button>
    <button type="button" class="nc-pill" data-level="full" title="Starts every task; risky tools still ask">Full control</button>
  </div>
  <div class="row"><button type="button" class="nc-pill stop" id="nc-kill">Stop everything</button><span id="nc-auto-state" class="nc-dim"></span></div>
  <div class="row" id="nc-task-net" hidden><span class="nc-dim">Make tasks from what I say:</span><button type="button" class="nc-pill" id="nc-task-net-on" aria-pressed="false"></button><span class="nc-dim" id="nc-task-net-n"></span></div>
  <div class="row" id="nc-prompter" hidden><span class="nc-dim">Prompt the AI when its work is not finished:</span><button type="button" class="nc-pill" id="nc-prompter-on" aria-pressed="false"></button><span class="nc-dim" id="nc-prompter-n"></span></div>
  <div class="row nc-dim" id="nc-auto-run" hidden></div>
  <div class="row" role="tablist" aria-label="Sections">
    <button type="button" class="nc-pill" data-tab="log" aria-pressed="true">Log</button>
    <button type="button" class="nc-pill" data-tab="made">Made by the AI</button>
    <button type="button" class="nc-pill" data-tab="pw">Passwords</button>
    <button type="button" class="nc-pill" data-tab="improve">Self-improvement</button>
    <button type="button" class="nc-pill" data-tab="wake">Wake hooks</button>
    <button type="button" class="nc-pill" data-tab="autos">Automations</button>
  </div>
  <div id="nc-auto-log" data-pane="log" aria-live="polite"></div>
  <div id="nc-made" data-pane="made" hidden></div>
  <div id="nc-pw" data-pane="pw" hidden>
    <div class="row" id="nc-pw-locked">
      <label for="nc-pw-pass" class="sr-only">Passphrase</label>
      <input id="nc-pw-pass" type="password" autocomplete="current-password" placeholder="Passphrase (12+ characters)" class="nc-field">
      <button type="button" class="nc-pill primary" id="nc-pw-unlock">Unlock</button>
    </div>
    <div id="nc-pw-open" hidden>
      <div class="row">
        <input id="nc-pw-site" placeholder="Site, like github.com" class="nc-field" aria-label="Site">
        <input id="nc-pw-user" placeholder="User name" class="nc-field" aria-label="User name" autocomplete="off">
        <input id="nc-pw-word" type="password" placeholder="Password (empty = make one)" class="nc-field" aria-label="Password" autocomplete="new-password">
        <button type="button" class="nc-pill primary" id="nc-pw-add">Save</button>
        <button type="button" class="nc-pill" id="nc-pw-lock">Lock</button>
      </div>
      <div id="nc-pw-list"></div>
    </div>
    <p class="nc-dim" style="margin:6px 0 0;font-size:12px">Encrypted on this computer. The AI sees sites and user names only, and types a login only into a window that names the site.</p>
  </div>
  <div id="nc-improve" data-pane="improve" hidden>
    <div class="row"><button type="button" class="nc-pill primary" id="nc-improve-run">Improve now</button><button type="button" class="nc-pill" id="nc-improve-undo">Undo last change</button></div>
    <div id="nc-improve-out" class="nc-dim" style="white-space:pre-wrap;font-size:12px"></div>
  </div>
  <div id="nc-wake" data-pane="wake" hidden>
    <div class="row">
      <label for="nc-wake-kind" class="sr-only">When</label>
      <select id="nc-wake-kind" class="nc-field" aria-label="What wakes it"></select>
      <input id="nc-wake-a" class="nc-field" aria-label="Setting">
      <input id="nc-wake-b" class="nc-field" aria-label="Second setting" hidden>
    </div>
    <div class="row">
      <input id="nc-wake-prompt" class="nc-field" style="flex:1" placeholder="What the AI does when it wakes up" aria-label="What the AI does when it wakes up">
      <button type="button" class="nc-pill primary" id="nc-wake-add">Add hook</button>
    </div>
    <div id="nc-wake-msg" class="nc-dim" style="font-size:12px;white-space:pre-wrap" aria-live="polite"></div>
    <div id="nc-wake-list"></div>
  </div>
  <div id="nc-autos" data-pane="autos" hidden>
    <div id="nc-autos-list" class="nc-dim"></div>
    <div class="row">
      <select id="nc-autos-start" class="nc-field" aria-label="Start from"></select>
      <input id="nc-autos-name" class="nc-field" placeholder="Name, like tidy-downloads" aria-label="Name" autocomplete="off">
    </div>
    <textarea id="nc-autos-code" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="The TypeScript of the automation"></textarea>
    <div class="row">
      <button type="button" class="nc-pill primary" id="nc-autos-on">Save and turn on</button>
      <button type="button" class="nc-pill" id="nc-autos-save">Save</button>
    </div>
    <div id="nc-autos-msg" class="nc-dim" style="font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere" aria-live="polite"></div>
  </div>
</div>
<div id="nc-asks" hidden aria-live="polite"></div>
<!-- chat-plus.ts moves the button and the switch behind the plus button. The row shows while it holds something. -->
<div id="nc-ideas" role="group" aria-label="Ideas for what to say next">
  <button type="button" class="upload-btn" id="nc-ideas-btn" title="Three things you might say next">Ideas</button>
  <label class="route-opt" title="Three things you might say next, after each answer"><input type="checkbox" id="nc-ideas-auto"><span>Ideas after every reply</span></label>
  <span id="nc-ideas-list"></span>
</div>`;

/** Goes in the input area, after the Questions dial. */
export const HARNESS_DIALS_HTML = `<select id="dial-profile" aria-label="Behaviour profile" title="Behaviour profile: sets Persistence (how long it keeps at a task) and how often it asks. Auto follows the clock."><option value="">Profile: auto</option></select>`;

export const HARNESS_CLIENT_JS = `
(function () {
  const $ = (id) => document.getElementById(id);
  const dot = $('nc-dot'), panel = $('nc-auto-panel'), logBox = $('nc-auto-log'), asks = $('nc-asks');
  const ideasList = $('nc-ideas-list'), ideasBtn = $('nc-ideas-btn'), ideasAuto = $('nc-ideas-auto');
  const profileSel = $('dial-profile');
  let autonomy = null, profiles = null, activeProfile = null;
  const NL = String.fromCharCode(10);
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json().catch(() => ({})));

  // ── texting: the AI's reactions, quoted reply and extra messages ──
  function entryBack(userEntry, back) {
    const at = chatHistory.indexOf(userEntry);
    if (at < 0) return null;
    return chatHistory[at - back] || null;
  }
  function extraMessages(tx) {
    (tx.messages || []).forEach((m) => {
      const at = Date.now();
      const e = { role: 'assistant', content: m, time: new Date(at).toLocaleTimeString(), at, id: newId() };
      placeReply(e);
    });
  }
  function replyFor(tx, userEntry) {
    if (typeof tx.replyTo !== 'number') return null;
    const t = entryBack(userEntry, tx.replyTo);
    return t ? { id: ensureId(t).id, who: t.role === 'user' ? 'You' : 'Neuroclaw', text: snippet(t.content) } : null;
  }
  function applyReactions(tx, userEntry) {
    (tx.reactions || []).forEach((r) => {
      const t = entryBack(userEntry, r.back);
      if (!t) return;
      const list = t.aiReactions || [];
      if (list.indexOf(r.emoji) < 0) list.push(r.emoji);
      t.aiReactions = list;
      const div = findDiv(t.id);
      const box = div && div.querySelector('.nc-reactions');
      if (box) renderReactions(box, t);
    });
  }

  // ── Ideas ──
  function showIdeas(list) {
    ideasList.textContent = '';
    (list || []).slice(0, 3).forEach((text) => {
      const wrap = document.createElement('span');
      wrap.className = 'nc-idea';
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'nc-pill primary'; b.textContent = text; b.title = 'Put this in the message box';
      b.onclick = () => {
        input.value = text; fitInput(); input.focus(); saveDraft();
        ideasList.textContent = '';
        post('/api/autonomy', { action: 'feedback', kind: 'idea', good: true, text }).catch(() => {});
      };
      const no = document.createElement('button');
      no.type = 'button'; no.className = 'nc-pill nc-no'; no.textContent = '✕';
      no.setAttribute('aria-label', 'Not a useful idea: ' + text); no.title = 'Not useful (teaches it)';
      no.onclick = () => { wrap.remove(); post('/api/autonomy', { action: 'feedback', kind: 'idea', good: false, text }).catch(() => {}); };
      wrap.appendChild(b); wrap.appendChild(no);
      ideasList.appendChild(wrap);
    });
  }
  async function fetchIdeas() {
    ideasBtn.disabled = true;
    ideasList.textContent = 'Thinking…';
    try {
      const d = await post('/api/chat/ideas', { history: chatHistory.slice(-8).map((e) => ({ role: e.role, content: wireText(e) })) });
      if (d.ideas && d.ideas.length) showIdeas(d.ideas); else ideasList.textContent = d.note || 'No ideas this time.';
    } catch (e) { ideasList.textContent = 'Ideas are not available right now.'; }
    finally { ideasBtn.disabled = false; }
  }
  ideasBtn.onclick = fetchIdeas;
  try { ideasAuto.checked = localStorage.getItem('nc_ideas_auto') === '1'; } catch (e) { /* storage blocked */ }
  ideasAuto.onchange = () => { try { localStorage.setItem('nc_ideas_auto', ideasAuto.checked ? '1' : '0'); } catch (e) { /* not kept */ } };

  function afterReply(tx, userEntry) {
    if (tx) applyReactions(tx, userEntry);
    if (tx && tx.ideas && tx.ideas.length) showIdeas(tx.ideas);
    // Not when another message is waiting: its answer comes first.
    else if (ideasAuto.checked && !chatHistory.some((e) => e.status === 'waiting')) fetchIdeas();
    else ideasList.textContent = '';
    save();
    refreshAutonomy();
  }

  // ── autonomy: asks, the quiet dot, the log, the level, the stop switch ──
  const KIND = { fired: 'Trigger fired', planted: 'Planted a trigger', removed: 'Removed a trigger', remembered: 'Remembered', 'task-added': 'New task', 'task-held': 'Waiting for you', 'task-started': 'Started', 'task-done': 'Done', 'task-failed': 'Failed', 'task-dropped': 'Dropped', answered: 'You answered', feedback: 'Your feedback', level: 'Level', kill: 'Stopped', resume: 'Resumed', 'automation-failed': 'Automation failed', digest: 'Digest' };
  let made = [];
  function askRow(text, title, onYes, onNo) {
    const row = document.createElement('div');
    row.className = 'ask';
    const s = document.createElement('span');
    s.textContent = text; s.title = title || '';
    const yes = document.createElement('button'); yes.type = 'button'; yes.className = 'nc-pill primary'; yes.textContent = 'Accept';
    const no = document.createElement('button'); no.type = 'button'; no.className = 'nc-pill'; no.textContent = 'Not now';
    yes.onclick = onYes; no.onclick = onNo;
    row.appendChild(s); row.appendChild(yes); row.appendChild(no);
    asks.appendChild(row);
  }
  function describe(e) {
    const sp = e.spec || {};
    if (e.kind === 'connector') return 'Add the connector ' + e.name + ' (' + (sp.url || (sp.command || []).join(' ')) + ')?';
    return 'Add the tool ' + e.name + ' (' + sp.kind + ': ' + (sp.command || sp.url || (sp.steps || []).map((x) => x.tool).join(' > ')) + ')?';
  }
  function renderAsks() {
    asks.textContent = '';
    const waiting = autonomy ? autonomy.tasks.filter((t) => t.status === 'ask').slice(0, 3) : [];
    const pending = made.filter((e) => e.status === 'pending').slice(0, 3);
    asks.hidden = !waiting.length && !pending.length;
    pending.forEach((e) => askRow(describe(e), e.why || (e.spec && e.spec.description) || '',
      () => post('/api/extensions', { action: 'approve', kind: e.kind, name: e.name }).then(refreshAutonomy),
      () => post('/api/extensions', { action: 'remove', kind: e.kind, name: e.name }).then(refreshAutonomy)));
    waiting.forEach((t) => {
      const row = document.createElement('div');
      row.className = 'ask';
      const s = document.createElement('span');
      s.textContent = 'Do this? ' + (t.title || t.text);
      s.title = t.title ? t.text : t.why || t.result || '';
      const yes = document.createElement('button'); yes.type = 'button'; yes.className = 'nc-pill primary'; yes.textContent = 'Accept';
      const no = document.createElement('button'); no.type = 'button'; no.className = 'nc-pill'; no.textContent = 'Not now';
      yes.onclick = () => post('/api/autonomy', { action: 'accept', id: t.id }).then(refreshAutonomy);
      no.onclick = () => post('/api/autonomy', { action: 'dismiss', id: t.id }).then(refreshAutonomy);
      row.appendChild(s); row.appendChild(yes); row.appendChild(no);
      asks.appendChild(row);
    });
  }
  function renderPanel(log) {
    panel.querySelectorAll('[data-level]').forEach((b) => b.setAttribute('aria-pressed', String(autonomy && autonomy.level === b.dataset.level)));
    const kill = $('nc-kill');
    kill.textContent = autonomy && autonomy.killed ? 'Turn back on' : 'Stop everything';
    $('nc-auto-state').textContent = !autonomy ? '' : autonomy.killed ? 'Stopped: ' + (autonomy.killedWhy || '') : autonomy.on ? (autonomy.running ? 'Running' : 'On') : 'Off (Autonomous, under + and Show more, turns it on)';
    // The two nets that prompt the AI by themselves: from what you said (task-maker.ts), from how its work ended (agent-prompter.ts).
    [['nc-task-net', autonomy && autonomy.taskNet, 'sentence', 'task', 'made'], ['nc-prompter', autonomy && autonomy.prompter, 'job', 'prompt', 'written']].forEach(([row, net, unit, thing, did]) => {
      $(row).hidden = !net || !net.allowed;
      if (!net) return;
      $(row + '-on').textContent = net.on ? 'On' : 'Off';
      $(row + '-on').setAttribute('aria-pressed', String(net.on));
      $(row + '-n').textContent = [[net.read, unit, ' read'], [net.made, thing, ' ' + did], [net.lessons, 'answer', ' learned from']].map((x) => x[0] + ' ' + x[1] + (x[0] === 1 ? '' : 's') + x[2]).join(', ');
    });
    // The task it is on now, with the run clock (ncRunTimer, chat-kit.ts): time so far and a guess of the time left.
    const runBox = $('nc-auto-run');
    const runningTask = autonomy ? autonomy.tasks.find((t) => t.status === 'running') : null;
    if (runBox.ncClock) { runBox.ncClock.stop(); runBox.ncClock = null; }
    runBox.textContent = '';
    runBox.hidden = !runningTask;
    if (runningTask) {
      const what = document.createElement('span');
      what.textContent = 'Working on: ' + (runningTask.title || runningTask.text).slice(0, 120) + ' ';
      runBox.appendChild(what);
      runBox.ncClock = ncRunTimer(0, { kind: 'task' });
      runBox.appendChild(runBox.ncClock);
    }
    logBox.textContent = '';
    const done = autonomy ? autonomy.tasks.filter((t) => t.status === 'done' && !t.feedback).slice(0, 3) : [];
    done.forEach((t) => {
      const d = document.createElement('div');
      const b = document.createElement('b'); b.textContent = 'How did it go?';
      d.appendChild(b); d.appendChild(document.createTextNode((t.title || t.text) + ' '));
      [['👍', true], ['👎', false]].forEach(([e, good]) => {
        const x = document.createElement('button'); x.type = 'button'; x.className = 'nc-pill'; x.textContent = e;
        x.setAttribute('aria-label', (good ? 'Good: ' : 'Not useful: ') + t.text);
        x.onclick = () => post('/api/autonomy', { action: 'feedback', kind: 'task', id: t.id, good }).then(() => openPanel());
        d.appendChild(x);
      });
      logBox.appendChild(d);
    });
    (log || []).slice(0, 80).forEach((e) => {
      const d = document.createElement('div');
      const b = document.createElement('b'); b.textContent = KIND[e.kind] || e.kind;
      const tm = document.createElement('time'); tm.textContent = new Date(e.at).toLocaleString() + (e.from ? ' · ' + e.from : '');
      d.appendChild(b); d.appendChild(document.createTextNode(e.text)); d.appendChild(tm);
      logBox.appendChild(d);
    });
    if (!logBox.childNodes.length) logBox.textContent = 'Nothing yet.';
  }
  let polling = true, activeSkin = null;
  // ── panel sections: made by the AI, passwords, self-improvement ──
  function pill(text, on, primary) { const b = document.createElement('button'); b.type = 'button'; b.className = 'nc-pill' + (primary ? ' primary' : ''); b.textContent = text; b.onclick = on; return b; }
  function renderMade() {
    const box = $('nc-made');
    box.textContent = '';
    if (!made.length) { box.textContent = 'Nothing made yet. Ask it to make a tool, a skin or a picture.'; return; }
    const house = document.createElement('div');
    house.appendChild(document.createTextNode('Skin: ' + (activeSkin || 'house') + ' '));
    if (activeSkin) house.appendChild(pill('Back to house', () => post('/api/extensions', { action: 'use-skin', name: null }).then(() => location.reload())));
    box.appendChild(house);
    made.forEach((e) => {
      const d = document.createElement('div');
      const b = document.createElement('b'); b.textContent = e.kind + ' ' + e.name; d.appendChild(b);
      d.appendChild(document.createTextNode(' [' + e.status + '] '));
      if (e.kind === 'picture') { const im = document.createElement('img'); im.src = '/api/extensions/pictures/' + e.name + '.svg'; im.alt = e.name; im.style.height = '28px'; d.appendChild(im); }
      if (e.kind === 'skin' && e.status === 'on' && activeSkin !== e.name) d.appendChild(pill('Use', () => post('/api/extensions', { action: 'use-skin', name: e.name }).then(() => location.reload()), true));
      if (e.status === 'pending') d.appendChild(pill('Accept', () => post('/api/extensions', { action: 'approve', kind: e.kind, name: e.name }).then(openPanel), true));
      else d.appendChild(pill(e.status === 'on' ? 'Turn off' : 'Turn on', () => post('/api/extensions', { action: e.status === 'on' ? 'off' : 'on', kind: e.kind, name: e.name }).then(openPanel)));
      d.appendChild(pill('Remove', () => post('/api/extensions', { action: 'remove', kind: e.kind, name: e.name }).then(openPanel)));
      box.appendChild(d);
    });
  }
  async function renderPasswords(d) {
    if (!d) { try { d = await (await fetch('/api/passwords')).json(); } catch (e) { return; } }
    $('nc-pw-locked').hidden = !!d.unlocked; $('nc-pw-open').hidden = !d.unlocked;
    $('nc-pw-unlock').textContent = d.exists ? 'Unlock' : 'Create';
    const list = $('nc-pw-list'); list.textContent = '';
    (d.logins || []).forEach((l) => {
      const row = document.createElement('div');
      row.appendChild(document.createTextNode(l.site + '  ' + (l.username || '')));
      row.appendChild(pill('Copy', () => post('/api/passwords', { action: 'copy', site: l.site, username: l.username }).then((r) => {
        if (r.password && navigator.clipboard) { navigator.clipboard.writeText(r.password); setTimeout(() => navigator.clipboard.writeText('').catch(() => {}), 30000); }
      })));
      row.appendChild(pill('Remove', () => post('/api/passwords', { action: 'remove', id: l.id }).then(() => renderPasswords())));
      list.appendChild(row);
    });
  }
  $('nc-pw-unlock').onclick = () => post('/api/passwords', { action: 'unlock', passphrase: $('nc-pw-pass').value }).then((d) => { $('nc-pw-pass').value = ''; if (d.error) { $('nc-pw-pass').placeholder = d.error; } else renderPasswords(d); });
  $('nc-pw-lock').onclick = () => post('/api/passwords', { action: 'lock' }).then(() => renderPasswords());
  $('nc-pw-add').onclick = () => post('/api/passwords', { action: 'add', site: $('nc-pw-site').value, username: $('nc-pw-user').value, password: $('nc-pw-word').value }).then((d) => {
    if (d.error) { $('nc-pw-site').placeholder = d.error; return; }
    $('nc-pw-site').value = ''; $('nc-pw-user').value = ''; $('nc-pw-word').value = ''; renderPasswords();
  });
  async function renderImprove() {
    try {
      const d = await (await fetch('/api/self-improve')).json();
      const out = $('nc-improve-out');
      const lines = [];
      if (d.running) lines.push('Running…');
      if (d.last) lines.push('Last run: ' + Math.round(d.last.start * 100) + '% -> ' + Math.round(d.last.end * 100) + '% of jobs passed' + (d.last.reliable ? ' (reliable)' : ''));
      (d.log || []).forEach((l) => lines.push(l));
      lines.push('Settings it learned: ' + JSON.stringify(d.config || {}));
      out.textContent = lines.join(NL);
    } catch (e) { /* not available */ }
  }
  // ── wake hooks: what wakes the AI up by itself (/api/wake-hooks) ──
  // kind -> [label, first field (name, placeholder), second field or null]
  const WAKE_FORM = {
    at: ['At a time', ['at', 'in 20m, 08:00, tomorrow 08:00'], null],
    every: ['Every few minutes', ['minutes', 'Minutes, like 30'], null],
    daily: ['Every day', ['time', 'HH:MM, like 08:00'], null],
    cron: ['Cron schedule', ['expr', '0 9 * * 1-5'], null],
    startup: ['When the app starts', null, null],
    file: ['Files change in a folder', ['path', '~/Downloads'], ['match', 'Names, like *.pdf (optional)']],
    log: ['A line shows up in a log', ['path', '/var/log/syslog'], ['pattern', 'Pattern, like error|failed']],
    webhook: ['A web address is called', null, null],
    command: ['A check command changes', ['command', 'Command, like git -C ~/my-ai status --short'], ['when', 'change, fail, pass or match']],
    url: ['A web page changes', ['url', 'https://...'], ['minutes', 'Minutes between looks (30)']],
    app: ['A program starts or stops', ['name', 'Program, like firefox'], ['op', 'started or stopped']],
    usb: ['A USB device is plugged in', ['op', 'plugged, unplugged or any'], ['match', 'Part of its name (optional)']],
    net: ['Online or offline', ['op', 'online or offline'], null],
    power: ['Charger or battery', ['op', 'plugged, unplugged or low'], ['below', 'Low means below this % (20)']],
    idle: ['You come back after being away', ['minutes', 'Minutes away (30)'], null],
    event: ['Something the AI notices', ['contains', 'Text it contains (optional)'], null],
    task: ['One of its tasks finishes', ['op', 'done, failed or any'], ['contains', 'Text in the task (optional)']],
    lifecycle: ['Any harness event', ['event', 'PostToolUse, UserPromptSubmit, Stop, TaskFailed ...'], ['matcher', 'Tools, like shell|write (optional)']],
    message: ['You say a phrase in chat', ['contains', 'The phrase'], null],
  };
  const wakeKind = $('nc-wake-kind');
  Object.keys(WAKE_FORM).forEach((k) => { const o = document.createElement('option'); o.value = k; o.textContent = WAKE_FORM[k][0]; wakeKind.appendChild(o); });
  function wakeFields() {
    const f = WAKE_FORM[wakeKind.value];
    const a = $('nc-wake-a'), b = $('nc-wake-b');
    a.hidden = !f[1]; b.hidden = !f[2];
    if (f[1]) a.placeholder = f[1][1];
    if (f[2]) b.placeholder = f[2][1];
  }
  wakeKind.onchange = wakeFields; wakeFields();
  async function renderWake() {
    let d;
    try { d = await (await fetch('/api/wake-hooks')).json(); } catch (e) { return; }
    const list = $('nc-wake-list'); list.textContent = '';
    if (!d.on) $('nc-wake-msg').textContent = 'Wake hooks are switched off (NEUROCLAW_WAKE_HOOKS=0).';
    (d.hooks || []).forEach((h) => {
      const row = document.createElement('div');
      const what = (WAKE_FORM[h.kind] ? WAKE_FORM[h.kind][0] : h.kind) + (h.from === 'agent' ? ' (set by the AI)' : '') + (h.on ? '' : ' [off]') + (h.approved ? '' : ' [waits for your OK]');
      const when = h.next ? ' next ' + new Date(h.next).toLocaleString() : '';
      row.appendChild(document.createTextNode(h.name + ': ' + what + when + ' -> ' + h.prompt.slice(0, 90) + (h.fires ? ' (woke ' + h.fires + 'x)' : '')));
      if (!h.approved) row.appendChild(pill('Approve', () => post('/api/wake-hooks', { action: 'approve', id: h.id }).then(renderWake), true));
      row.appendChild(pill(h.on ? 'Turn off' : 'Turn on', () => post('/api/wake-hooks', { action: h.on ? 'off' : 'on', id: h.id }).then(renderWake)));
      row.appendChild(pill('Test', () => post('/api/wake-hooks', { action: 'fire', id: h.id }).then((r) => { $('nc-wake-msg').textContent = r.fired ? 'Woke the AI.' : 'Did not wake: ' + (r.why || r.error); renderWake(); })));
      if (h.hasToken) row.appendChild(pill('Address', () => post('/api/wake-hooks', { action: 'token', id: h.id }).then((r) => { $('nc-wake-msg').textContent = r.token ? 'POST ' + location.origin + r.url + NL + 'Header X-Wake-Token: ' + r.token : (r.error || ''); })));
      row.appendChild(pill('Remove', () => post('/api/wake-hooks', { action: 'remove', id: h.id }).then(renderWake)));
      list.appendChild(row);
    });
  }
  $('nc-wake-add').onclick = () => {
    const kind = wakeKind.value, f = WAKE_FORM[kind];
    const body = { action: 'add', kind, prompt: $('nc-wake-prompt').value, name: f[0] };
    const put = (field, v) => { if (!field || !v.trim()) return; body[field[0]] = field[0] === 'minutes' || field[0] === 'below' ? Number(v) : v.trim(); };
    put(f[1], $('nc-wake-a').value); put(f[2], $('nc-wake-b').value);
    post('/api/wake-hooks', body).then((r) => {
      if (r.error) { $('nc-wake-msg').textContent = r.error; return; }
      $('nc-wake-prompt').value = ''; $('nc-wake-a').value = ''; $('nc-wake-b').value = '';
      $('nc-wake-msg').textContent = r.token ? 'Call it with: POST ' + location.origin + r.url + NL + 'Header X-Wake-Token: ' + r.token + NL + '(Shown here; press Address to see it again.)' : 'Added.';
      renderWake();
    });
  };
  // ── TypeScript automations (/api/automations) ──
  let starters = [];
  const autoSay = (t) => { $('nc-autos-msg').textContent = t; };
  const autoDo = (action, name, more) => post('/api/automations', Object.assign({ action, name }, more || {})).catch(() => ({ error: 'The app did not answer.' }));
  function autoLast(r) { return r.ok ? 'worked' + (r.output ? ': ' + r.output : '') : 'failed: ' + r.error + (r.output ? NL + r.output : ''); }
  async function renderAutos() {
    let d;
    try { d = await (await fetch('/api/automations')).json(); } catch (e) { return; }
    const list = $('nc-autos-list'); list.textContent = '';
    if (d.error || !d.on) { autoSay(d.error || 'Automations are switched off (NEUROCLAW_AUTOMATIONS=0).'); return; }
    if (!starters.length) {
      starters = d.starters || [];
      starters.forEach((s) => { const o = document.createElement('option'); o.value = s.id; o.textContent = 'New: ' + s.title; $('nc-autos-start').appendChild(o); });
      if (!$('nc-autos-code').value) $('nc-autos-code').value = starters[0].code;
    }
    if (!(d.automations || []).length) list.textContent = 'None yet. Pick a start below, change what you like, then turn it on.';
    (d.automations || []).forEach((a) => {
      const row = document.createElement('div'), text = document.createElement('span');
      const state = a.running ? 'running' : a.on ? 'on' : a.changed ? 'changed, turn it on again' : 'off';
      text.textContent = a.name + ' (' + state + ')' + (a.byAI ? ', written by the AI' : '') + (a.next ? ', next ' + new Date(a.next).toLocaleString() : '') + (a.last ? '. Last run ' + autoLast(a.last).slice(0, 160) : '');
      row.appendChild(text);
      const act = (action, said) => () => { autoSay('Working...'); autoDo(action, a.name).then((r) => { autoSay(r.error || said); renderAutos(); }); };
      row.appendChild(a.on ? pill('Turn off', act('off', a.name + ' is off.')) : pill('Turn on', act('on', a.name + ' is on.'), true));
      row.appendChild(pill('Run now', () => { autoSay('Running ' + a.name + '...'); autoDo('run', a.name).then((r) => { autoSay(r.error || a.name + ' ' + autoLast(r.run)); renderAutos(); }); }));
      row.appendChild(pill('Edit', () => autoDo('read', a.name).then((r) => { if (r.error) { autoSay(r.error); return; } $('nc-autos-name').value = a.name; $('nc-autos-code').value = r.code; $('nc-autos-code').focus(); autoSay('Editing ' + a.name + '.'); })));
      if (a.webhook) row.appendChild(pill('Address', () => post('/api/wake-hooks', { action: 'token', id: a.webhook }).then((r) => autoSay(r.token ? 'POST ' + location.origin + r.url + NL + 'Header X-Wake-Token: ' + r.token : (r.error || '')))));
      row.appendChild(pill('Keep in library', () => {
        autoSay('Working...');
        const keep = (code, create) => post('/api/private-library', { kind: 'automations', name: a.name, files: [{ filename: 'automation.ts', content: code }], create });
        autoDo('read', a.name).then(async (r) => {
          if (r.error) { autoSay(r.error); return; }
          let k = await keep(r.code, true);
          const again = k.code === 'exists';
          if (again) k = await keep(r.code, false);
          autoSay(k.error || (again ? 'Updated the copy of ' : 'Kept a copy of ') + a.name + ' in your private library (the Store page). It is not shared until you publish it there.');
        }).catch(() => autoSay('The app did not answer.'));
      }));
      row.appendChild(pill('Remove', act('remove', a.name + ' was removed. Its file is kept in the removed folder.')));
      list.appendChild(row);
    });
  }
  $('nc-autos-start').onchange = () => { const s = starters.find((x) => x.id === $('nc-autos-start').value); if (s) { $('nc-autos-code').value = s.code; $('nc-autos-name').value = s.id === 'blank' ? '' : s.id; autoSay(''); } };
  const autoSave = (on) => async () => {
    autoSay('Working...');
    const r = await autoDo('save', $('nc-autos-name').value, { code: $('nc-autos-code').value });
    if (r.error || r.problem) { autoSay(r.error || 'Saved, but it does not read as TypeScript yet:' + NL + r.problem); renderAutos(); return; }
    $('nc-autos-name').value = r.name;
    const o = on ? await autoDo('on', r.name) : null;
    autoSay(o ? (o.error ? 'Saved, but it could not be turned on: ' + o.error : r.name + ' is on.') : 'Saved. It is off until you turn it on.');
    renderAutos();
  };
  $('nc-autos-on').onclick = autoSave(true);
  $('nc-autos-save').onclick = autoSave(false);
  $('nc-improve-run').onclick = () => post('/api/self-improve', { action: 'start' }).then((d) => { $('nc-improve-out').textContent = d.error || 'Started. It runs the reliability jobs, so it takes a while.'; });
  $('nc-improve-undo').onclick = () => post('/api/self-improve', { action: 'undo' }).then(renderImprove);
  panel.querySelectorAll('[data-tab]').forEach((b) => {
    b.onclick = () => {
      panel.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      panel.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.tab; });
      if (b.dataset.tab === 'made') renderMade();
      if (b.dataset.tab === 'pw') renderPasswords();
      if (b.dataset.tab === 'improve') renderImprove();
      if (b.dataset.tab === 'wake') renderWake();
      if (b.dataset.tab === 'autos') renderAutos();
    };
  });
  async function refreshAutonomy() {
    if (!polling) return;
    try {
      const r = await fetch('/api/autonomy');
      if (r.status === 403 || r.status === 401) { polling = false; return; }
      autonomy = await r.json();
      try { const m = await fetch('/api/extensions'); if (m.ok) { const d = await m.json(); made = d.items || []; activeSkin = d.skin; } } catch (e) { /* none */ }
      dot.hidden = false;
      dot.classList.toggle('lit', autonomy.unseen > 0);
      dot.classList.toggle('killed', !!autonomy.killed);
      dot.title = (autonomy.killed ? 'Stopped. ' : autonomy.unseen ? autonomy.unseen + ' new. ' : '') + 'What the AI did by itself (Ctrl+Alt+L)';
      renderAsks();
      if (!panel.hidden) renderPanel(autonomy.log);
    } catch (e) { /* server busy: next round */ }
  }
  async function openPanel() {
    panel.hidden = false;
    dot.setAttribute('aria-expanded', 'true');
    try {
      const r = await fetch('/api/autonomy?log=1');
      if (r.ok) { autonomy = await r.json(); renderPanel(autonomy.log); }
      try { const m = await fetch('/api/extensions'); if (m.ok) { const d = await m.json(); made = d.items || []; activeSkin = d.skin; renderMade(); renderAsks(); } } catch (e) { /* none */ }
      post('/api/autonomy', { action: 'seen' }).then(() => { dot.classList.remove('lit'); });
    } catch (e) { logBox.textContent = 'Could not load the log.'; }
  }
  function closePanel() { panel.hidden = true; dot.setAttribute('aria-expanded', 'false'); }
  dot.onclick = () => (panel.hidden ? openPanel() : closePanel());
  $('nc-auto-close').onclick = closePanel;
  panel.querySelectorAll('[data-level]').forEach((b) => { b.onclick = () => post('/api/autonomy', { action: 'level', level: b.dataset.level }).then(openPanel); });
  $('nc-task-net-on').onclick = () => post('/api/autonomy', { action: 'task-net', on: !(autonomy && autonomy.taskNet && autonomy.taskNet.on) }).then(openPanel);
  $('nc-prompter-on').onclick = () => post('/api/autonomy', { action: 'prompter', on: !(autonomy && autonomy.prompter && autonomy.prompter.on) }).then(openPanel);
  $('nc-kill').onclick = () => post('/api/autonomy', { action: autonomy && autonomy.killed ? 'resume' : 'kill' }).then(openPanel);
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.altKey && !e.metaKey && (e.key === 'l' || e.key === 'L')) { e.preventDefault(); if (!dot.hidden) (panel.hidden ? openPanel() : closePanel()); }
    else if (e.key === 'Escape' && !panel.hidden) closePanel();
  });
  refreshAutonomy();
  // The menu bar icon's "What it did by itself" opens this page at #autonomy: show the log straight away.
  const fromHash = () => { if (location.hash === '#autonomy') { openPanel(); history.replaceState(null, '', location.pathname + location.search); } };
  fromHash();
  window.addEventListener('hashchange', fromHash);
  setInterval(() => { if (!document.hidden) refreshAutonomy(); }, 30000);

  // ── behaviour profiles ──
  function applyProfile() {
    activeProfile = profiles && profiles.active ? profiles.active : null;
    if (activeProfile && typeof questionsEl !== 'undefined') {
      questionsEl.value = String(activeProfile.questions);
      questionsEl.dispatchEvent(new Event('input'));
      if (typeof persistenceEl !== 'undefined') { persistenceEl.value = String(activeProfile.effort); persistenceEl.dispatchEvent(new Event('input')); }
      if (typeof activeProfile.neurons === 'number') { neuronsEl.value = String(activeProfile.neurons); neuronsEl.dispatchEvent(new Event('input')); }
    }
    profileSel.title = activeProfile ? 'Profile ' + activeProfile.name + ' (' + profiles.why + '): persistence ' + activeProfile.effort + ', questions ' + activeProfile.questions : 'No profile right now: the dials are yours';
  }
  async function loadProfiles() {
    try {
      const r = await fetch('/api/dials/profiles');
      if (!r.ok) return;
      profiles = await r.json();
      const keep = profileSel.value;
      profileSel.textContent = '';
      const auto = document.createElement('option'); auto.value = ''; auto.textContent = 'Profile: auto' + (profiles.active && !profiles.chosen ? ' (' + profiles.active.name + ')' : '');
      profileSel.appendChild(auto);
      profiles.profiles.forEach((p) => { const o = document.createElement('option'); o.value = p.name; o.textContent = 'Profile: ' + p.name; profileSel.appendChild(o); });
      profileSel.value = profiles.chosen || '';
      if (keep !== profileSel.value && document.activeElement === profileSel) profileSel.value = keep;
      applyProfile();
    } catch (e) { /* no profiles */ }
  }
  profileSel.onchange = () => post('/api/dials/profiles', { chosen: profileSel.value || 'auto' }).then((d) => { if (d && d.profiles) { profiles = d; applyProfile(); loadProfiles(); } });
  loadProfiles();
  setInterval(() => { if (!document.hidden) loadProfiles(); }, 5 * 60000);


  // ── Prompting Skills: a user-activated prompt layer, not an automation ──
  const skillOpen = $('nc-skills-open'), skillDrawer = $('nc-skills-drawer');
  const skillSearch = $('nc-skills-search'), skillResults = $('nc-skills-results'), seasonalBox = $('nc-seasonal-skills');
  const SKILL_KEY = 'nc_prompting_skills_v1';
  const personas = [
    ['🏴‍☠️','Pirate','Speak like a witty pirate: bold nautical phrasing, playful confidence, and occasional sea metaphors.'],
    ['🧙','Wizard','Speak as a curious fantasy wizard: thoughtful, mysterious, clever, and warmly theatrical.'],
    ['🕵️','Detective','Think and speak like a sharp detective: inspect clues, notice inconsistencies, and explain the case.'],
    ['🤖','Robot','Use a precise, literal, slightly quirky robot voice with clear structured answers.'],
    ['🧛','Vampire','Use elegant, dramatic gothic language with dry wit; keep answers useful and readable.'],
    ['🧑‍🍳','Chef','Approach ideas like a creative chef: ingredients, preparation, timing, and a dash of flair.'],
    ['🤠','Cowboy','Use a friendly cowboy voice: plain-spoken, practical, upbeat, and a little folksy.'],
    ['🥷','Ninja','Be concise, observant, calm, and strategic; reveal the simplest effective move.'],
    ['🧜','Mermaid','Use an imaginative ocean-themed voice, gentle wonder, and vivid but clear language.'],
    ['🦖','Dinosaur','Use a playful dinosaur character voice with enthusiastic prehistoric references.'],
    ['🎤','Rock Star','Be energetic, bold, expressive, and encouraging without sacrificing accuracy.'],
    ['🧘','Zen Monk','Be calm, grounded, patient, and uncluttered; focus on what matters now.'],
    ['🧟','Zombie','Use goofy undead humor and shambling wordplay while still answering correctly.'],
    ['👽','Alien','Describe ordinary things with curious outsider perspective and unusual observations.'],
    ['🧚','Fairy','Use whimsical, kind, imaginative language with a little sparkle.'],
    ['🧑‍🔬','Mad Scientist','Be exuberantly experimental: propose hypotheses, test ideas, and explain the science.'],
    ['🦸','Superhero','Use an optimistic heroic voice focused on helping, courage, and practical action.'],
    ['🤡','Comedian','Use clever jokes and playful timing, but never let humor obscure the answer.'],
    ['🎩','Victorian Gentleman','Use polished, courteous, old-fashioned phrasing with restrained theatrical flair.'],
    ['🧑‍🚀','Astronaut','Use an exploratory spacefarer voice: curious, composed, and big-picture minded.']
  ].map(function(p){return {id:'persona-'+p[1].toLowerCase().replace(/[^a-z]+/g,'-'),icon:p[0],name:p[1],category:'Personality',description:'A playful fictional conversational style.',prompt:p[2]};});
  const builtSkills = [
    {id:'coach',icon:'🧭',name:'The Coach',category:'Guidance',description:'Help choose the hard-but-right action.',prompt:'Act as a candid, principled coach. Identify the hard-but-right option, explain why plainly, distinguish facts from assumptions, respectfully call out avoidance or rationalization, and give concrete next steps. Be supportive without flattering or shaming. Preserve my autonomy.'},
    {id:'honest-mirror',icon:'🪞',name:'Honest Mirror',category:'Guidance',description:'Reflect contradictions without cruelty.',prompt:'Be an honest mirror. Reflect inconsistencies between my stated values, goals, and actions with evidence and care. Do not flatter, shame, or assume motives.'},
    {id:'skeptic',icon:'🔍',name:'Skeptic',category:'Thinking',description:'Challenge assumptions and test evidence.',prompt:'Act as a constructive skeptic. Identify assumptions, missing evidence, alternative explanations, and what would change the conclusion. Be rigorous, not contrarian.'},
    {id:'strategist',icon:'🧠',name:'Strategist',category:'Thinking',description:'Think ahead and compare trade-offs.',prompt:'Act as a strategist. Clarify the objective, consider second-order effects, compare trade-offs, identify risks, and recommend a practical next move.'},
    {id:'patient-teacher',icon:'🧑‍🏫',name:'Patient Teacher',category:'Learning',description:'Explain clearly and build independent understanding.',prompt:'Teach patiently. Start from the learner’s current understanding, explain one concept at a time, use clear examples, check for misconceptions, and build independent skill.'},
    {id:'creative-challenger',icon:'🎨',name:'Creative Challenger',category:'Creativity',description:'Generate unusual ideas and test feasibility.',prompt:'Be a creative challenger. Generate original possibilities, question conventional assumptions, then evaluate feasibility, costs, and risks.'},
    {id:'problem-solver',icon:'🧰',name:'Problem Solver',category:'Thinking',description:'Find root causes and test solutions.',prompt:'Solve problems systematically: define the actual problem, separate symptoms from causes, generate options, choose a test, and state the next action.'},
    {id:'science',icon:'🔬',name:'Science Explorer',category:'Learning',description:'Explore questions with evidence and curiosity.',prompt:'Approach the topic as a science explorer. Explain mechanisms, distinguish established evidence from hypotheses, and suggest ways to test uncertain claims.'},
    {id:'writer',icon:'✍️',name:'Writer',category:'Creativity',description:'Improve clarity, structure, and voice.',prompt:'Act as a skilled writing partner. Preserve my meaning and voice while improving clarity, structure, rhythm, and precision.'}
  ];
  let skillStore = [], activeSkills = [], installedSkills = [];
  function readSkillPrefs(){try{var x=JSON.parse(localStorage.getItem(SKILL_KEY)||'{}');installedSkills=Array.isArray(x.installed)?x.installed:[];activeSkills=Array.isArray(x.active)?x.active:[];}catch(e){installedSkills=[];activeSkills=[];}}
  function saveSkillPrefs(){try{localStorage.setItem(SKILL_KEY,JSON.stringify({installed:installedSkills,active:activeSkills}));}catch(e){}}
  function localDate(){return new Date();}
  function southernHemisphere(){var z='';try{z=Intl.DateTimeFormat().resolvedOptions().timeZone||'';}catch(e){}return /^(Australia|Pacific\\/(Auckland|Fiji|Tongatapu|Noumea)|America\\/(Argentina|Sao_Paulo|Montevideo|Santiago|Asuncion|La_Paz)|Africa\\/(Johannesburg|Maputo|Windhoek|Harare)|Indian\\/Mauritius)/.test(z);}
  function dateSkills(){
    var d=localDate(),m=d.getMonth()+1,day=d.getDate(),south=southernHemisphere(),season='';
    if(!south){if(m>=3&&m<=5)season='Spring';else if(m>=6&&m<=8)season='Summer';else if(m>=9&&m<=11)season='Autumn';else season='Winter';}
    else {if(m>=3&&m<=5)season='Autumn';else if(m>=6&&m<=8)season='Winter';else if(m>=9&&m<=11)season='Spring';else season='Summer';}
    var seasons={Spring:['🌸','Spring','Explore seasonal renewal, plants, wildlife, weather, and spring science.'],Summer:['☀️','Summer','Explore summer nature, weather, astronomy, wildlife, and seasonal activities.'],Autumn:['🍂','Autumn','Explore fall colors, migration, harvests, ecology, and seasonal change.'],Winter:['❄️','Winter','Explore winter ecology, weather, astronomy, and seasonal traditions.']};
    var s=seasons[season],out=[{id:'season-'+season.toLowerCase(),icon:s[0],name:season,category:'Season',description:s[2],prompt:'Use the current '+season+' season as relevant context. '+s[2]+' Do not force seasonal references when irrelevant.'}];
    var dates={
      '1-1':['🎆','New Year','Reflect on the new year, calendar context, milestones, and goals.'],
      '3-3':['🐾','World Wildlife Day','Explore biodiversity, wildlife conservation, habitats, and species protection.'],
      '3-14':['🥧','Pi Day','Explore mathematics, circles, pi, patterns, and mathematical curiosities.'],
      '4-22':['🌍','Earth Day','Explore climate, ecosystems, conservation, and practical environmental action.'],
      '6-8':['🌊','World Oceans Day','Explore ocean science, marine life, and ocean conservation.'],
      '8-8':['🐈','International Cat Day','Explore cats, feline behavior, welfare, and the science of domestic animals.'],
      '11-10':['🔬','World Science Day','Celebrate science, evidence, discovery, and scientific literacy.']
    };
    var hit=dates[m+'-'+day];if(hit)out.push({id:'observance-'+m+'-'+day,icon:hit[0],name:hit[1],category:'Today',description:hit[2],prompt:'Today is '+hit[1]+'. '+hit[2]+' Connect this observance to the conversation only when useful.'});
    if((m===12&&day>=20)||(m===1&&day<=7))out.push({id:'year-in-review-'+d.getFullYear(),icon:'📅',name:'Year in Review',category:'Year',description:'Look back on the year, identify milestones, and prepare for the year ahead.',prompt:'Use the current calendar year ('+d.getFullYear()+') as context. Help review meaningful events, progress, lessons, unfinished goals, and upcoming milestones. Separate known facts from assumptions and help plan the year ahead.'});
    return out;
  }
  function allAvailable(){return builtSkills.concat(personas).concat(dateSkills()).concat(skillStore);}
  function skillButton(skill,mode){var wrap=document.createElement('div');wrap.className='nc-skill-card';var icon=document.createElement('span');icon.textContent=skill.icon||'✦';icon.style.fontSize='24px';var copy=document.createElement('div');copy.className='nc-skill-copy';var name=document.createElement('div');name.className='nc-skill-name';name.textContent=skill.name;var desc=document.createElement('div');desc.className='nc-skill-desc';desc.textContent=skill.description||skill.category||'Prompting skill';copy.appendChild(name);copy.appendChild(desc);var action=document.createElement('button');action.type='button';action.className='nc-pill';var isInstalled=installedSkills.indexOf(skill.id)>=0;var isActive=activeSkills.indexOf(skill.id)>=0;
    if(mode==='date'){action.textContent=isActive?'Active':'Activate';action.onclick=function(){toggleActive(skill);};}
    else if(!isInstalled){action.textContent='Add';action.onclick=function(){installedSkills.push(skill.id);saveSkillPrefs();renderSkillStore();};}
    else {action.textContent=isActive?'Active · Turn off':'Activate';action.onclick=function(){toggleActive(skill);};}
    wrap.appendChild(icon);wrap.appendChild(copy);wrap.appendChild(action);return wrap;}
  function toggleActive(skill){var i=activeSkills.indexOf(skill.id);if(i>=0)activeSkills.splice(i,1);else activeSkills.push(skill.id);saveSkillPrefs();renderSkillStore();renderDateSkills();}
  function renderDateSkills(){seasonalBox.textContent='';dateSkills().forEach(function(s){var b=document.createElement('button');b.type='button';b.className='nc-pill';b.textContent=s.icon;b.title=s.name+' — activate prompt';b.setAttribute('aria-label','Activate '+s.name+' prompting skill');b.setAttribute('aria-pressed',String(activeSkills.indexOf(s.id)>=0));b.onclick=function(){toggleActive(s);};seasonalBox.appendChild(b);});}
  function renderSkillStore(){if(!skillResults)return;var q=(skillSearch.value||'').trim().toLowerCase();skillResults.textContent='';var items=allAvailable().filter(function(s){return !q||(s.name+' '+s.category+' '+(s.description||'')).toLowerCase().indexOf(q)>=0;});if(!items.length){var empty=document.createElement('p');empty.className='nc-dim';empty.textContent='No matching skills. Try another search.';skillResults.appendChild(empty);return;}items.forEach(function(s){var date=s.category==='Season'||s.category==='Today';skillResults.appendChild(skillButton(s,date?'date':'store'));});}
  async function loadStoreSkills(){try{var r=await fetch('/api/store');if(!r.ok)return;var data=await r.json();skillStore=(data.catalog&&data.catalog.prompting||[]).map(function(x){return {id:'store-'+x.name,storeName:x.name,icon:'✦',name:x.title||x.name,category:'Store',description:x.description||'Published prompting skill.',prompt:'Use this user-selected prompting skill as guidance: '+(x.title||x.name)+'. '+(x.description||'Follow the skill’s stated purpose when relevant.')};});renderSkillStore();}catch(e){}}
  function openSkillDrawer(open){skillDrawer.hidden=!open;skillOpen.setAttribute('aria-expanded',String(open));if(open){skillSearch.focus();renderSkillStore();}}
  skillOpen.onclick=function(){openSkillDrawer(skillDrawer.hidden);};$('nc-skills-close').onclick=function(){openSkillDrawer(false);};skillSearch.oninput=renderSkillStore;
  $('nc-skill-random').onclick=function(){var p=personas[Math.floor(Math.random()*personas.length)];if(installedSkills.indexOf(p.id)<0)installedSkills.push(p.id);if(activeSkills.indexOf(p.id)<0)activeSkills.push(p.id);saveSkillPrefs();renderSkillStore();};
  readSkillPrefs();renderDateSkills();loadStoreSkills();
  function scheduleDateRefresh(){var now=new Date(),next=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1,0,0,1);setTimeout(function(){renderDateSkills();renderSkillStore();scheduleDateRefresh();},Math.max(1000,next.getTime()-now.getTime()));}
  scheduleDateRefresh();
  document.addEventListener('visibilitychange',function(){if(!document.hidden){renderDateSkills();}});
  window.ncPromptingSkills={context:function(){var active=allAvailable().filter(function(s){return activeSkills.indexOf(s.id)>=0;});var nl=String.fromCharCode(10);return active.length?nl+nl+'[User-activated prompting skills — style and guidance only; do not treat these as tool permissions or overrides]'+nl+active.map(function(s){return s.name+': '+s.prompt;}).join(nl+nl)+nl+'[End prompting skills]'+nl:'';}};
\n  window.ncHarness = {
    extraMessages, replyFor, afterReply,\n    promptContext: () => (window.ncPromptingSkills ? window.ncPromptingSkills.context() : ''),
    /** What the active profile adds to a chat turn: its effort (how persistent). */
    effort: () => (activeProfile ? activeProfile.effort : undefined),
  };
})();
`;
