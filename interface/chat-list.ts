/**
 * One chat: the chat list for the page at `/`.
 *
 * There is one kind of chat. Everything a conversation can be is something that chat IS, set from its own menu,
 * never a separate kind of chat with its own page:
 *
 *   Groups     the AI files every chat into a group by what it is about (chat-organizer.ts) and names the group
 *              (agent-organizer.ts). Nobody makes or fills a group by hand.
 *   Pinned     kept at the top of the list.
 *   Hidden     left out of the list, search, the groups and everything the AI reads. "Show hidden chats" brings
 *              them back into view, and asks for the chat lock code once one has been chosen.
 *   Locked     the title and messages are encrypted on disk with a key made from the chat lock code
 *              (AES-256-GCM, scrypt). Opening one asks for the code. A whole group can be locked at once.
 *   People     several people in it, written for from anybody's side (people-chat.ts); saved with the messages, and kept
 *              out of the groups, search and everything the AI reads, because its lines may be made up.
 *   Icon       a small drawing in front of the title (chat-icons.ts): chosen from the title until its owner picks one.
 *   Incognito  kept only in this page's memory: never sent to /api/chats, never in localStorage, and answered by the
 *              open model with no learning, memory, tools or logs (runner.generateIncognito). Closing or reloading
 *              the page forgets it.
 *
 * The chats themselves live on the server (GET/PUT /api/chats), the same store the terminal chat (`npm run chat`)
 * writes, so a chat started in one shows up in the other. The code is kept in this page's memory only, sent with
 * each request that needs it, and never stored by the server.
 *
 * Plain DOM, no library. The client script lives inside the page's template string, so it holds no backtick, and
 * every backslash in it is doubled.
 */

import { CHAT_ICONS_CLIENT_JS, CHAT_ICONS_CSS, CHAT_ICONS_HTML } from './chat-icons.js';

export const CHAT_LIST_CSS = `
  #ncc-toggle { margin-left: 8px; background: none; border: 1px solid var(--border); color: var(--text); border-radius: 999px; padding: 4px 12px; font: inherit; font-size: 13px; cursor: pointer; }
  #ncc-toggle[aria-expanded="true"] { background: rgba(240,240,240,0.08); }
  #nc-chats {
    position: fixed; top: 0; left: 0; bottom: 0; width: 290px; z-index: 30;
    display: flex; flex-direction: column; gap: 8px; padding: 14px 12px;
    background: rgba(18,18,18,0.97); border-right: 1px solid var(--border);
    backdrop-filter: blur(30px); box-shadow: 8px 0 24px rgba(0,0,0,0.35);
  }
  #nc-chats[hidden] { display: none; }
  @media (min-width: 1000px) {
    body.ncc-open { padding-left: 290px; }
    body.ncc-open #nc-chats { box-shadow: none; }
  }
  .ncc-top { display: flex; gap: 8px; align-items: center; }
  .ncc-top h2 { font-size: 15px; font-weight: 600; flex: 1; }
  .ncc-btn { background: rgba(240,240,240,0.06); border: 1px solid var(--border); color: var(--text); border-radius: 999px; padding: 5px 12px; font: inherit; font-size: 13px; cursor: pointer; }
  .ncc-btn:hover, .ncc-btn:focus-visible { background: rgba(240,240,240,0.14); }
  .ncc-btn.primary { background: rgba(185,185,185,0.16); border-color: rgba(185,185,185,0.5); color: #d8d8d8; }
  .ncc-btn:active { transform: scale(0.95); }
  .ncc-incog { display: flex; align-items: center; gap: 8px; font-size: 13px; opacity: 0.9; cursor: pointer; user-select: none; }
  .ncc-incog input { accent-color: #9a9a9a; }
  #ncc-find { width: 100%; background: rgba(255,255,255,0.04); border: 1px solid var(--border); color: var(--text); border-radius: 999px; padding: 7px 10px; font: inherit; font-size: 13px; }
  #ncc-list { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 2px; padding-right: 2px; }
  .ncc-group { margin-top: 10px; }
  .ncc-ghead { display: flex; align-items: center; gap: 6px; font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; opacity: 0.6; padding: 4px 6px; }
  .ncc-ghead span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ncc-ghead button { background: none; border: none; color: var(--text); opacity: 0.7; cursor: pointer; font: inherit; font-size: 11px; text-transform: none; letter-spacing: 0; padding: 0 2px; }
  .ncc-ghead button:hover { opacity: 1; text-decoration: underline; }
  .ncc-ai { font-size: 10px; border: 1px solid var(--border); border-radius: 6px; padding: 0 4px; text-transform: none; letter-spacing: 0; }
  .ncc-row { display: flex; align-items: center; gap: 4px; border-radius: 10px; }
  .ncc-row:hover, .ncc-row:focus-within { background: rgba(240,240,240,0.06); }
  .ncc-row.current { background: rgba(240,240,240,0.12); }
  .ncc-open { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; background: none; border: none; color: var(--text); font: inherit; font-size: 13px; text-align: left; padding: 7px 8px; cursor: pointer; }
  .ncc-title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ncc-badge { font-size: 12px; opacity: 0.75; }
  .ncc-more { background: none; border: none; color: var(--text); opacity: 0; cursor: pointer; padding: 4px 8px; font-size: 15px; }
  .ncc-row:hover .ncc-more, .ncc-row:focus-within .ncc-more, .ncc-more[aria-expanded="true"] { opacity: 0.8; }
  .ncc-menu { display: flex; flex-wrap: wrap; gap: 4px; padding: 4px 8px 8px 8px; }
  .ncc-menu button { background: rgba(240,240,240,0.06); border: 1px solid var(--border); color: var(--text); border-radius: 8px; padding: 3px 8px; font: inherit; font-size: 12px; cursor: pointer; }
  .ncc-menu button.danger { border-color: rgba(255,120,140,0.5); }
  .ncc-empty { font-size: 12px; opacity: 0.55; padding: 8px 6px; }
  .ncc-foot { display: flex; gap: 8px; flex-wrap: wrap; border-top: 1px solid var(--border); padding-top: 8px; }
  .ncc-foot button { background: none; border: none; color: var(--text); opacity: 0.7; cursor: pointer; font: inherit; font-size: 12px; padding: 2px 0; }
  .ncc-foot button:hover { opacity: 1; text-decoration: underline; }
  #ncc-code { position: absolute; left: 10px; right: 10px; top: 60px; z-index: 2; background: rgba(28,28,28,0.98); border: 1px solid var(--border); border-radius: 24px; padding: 14px; display: flex; flex-direction: column; gap: 8px; box-shadow: 0 12px 32px rgba(0,0,0,0.5); }
  #ncc-code[hidden] { display: none; }
  #ncc-code h3 { font-size: 14px; font-weight: 600; }
  #ncc-code p { font-size: 12px; opacity: 0.75; line-height: 1.45; }
  #ncc-code input { background: rgba(255,255,255,0.05); border: 1px solid var(--border); color: var(--text); border-radius: 999px; padding: 7px 10px; font: inherit; }
  #ncc-code .err { color: #ff9aa8; font-size: 12px; min-height: 1em; }
  #ncc-code .row { display: flex; gap: 8px; justify-content: flex-end; }
  #ncc-banner { margin: 10px 24px 0 24px; padding: 8px 14px; border: 1px dashed rgba(240,240,240,0.35); border-radius: 14px; font-size: 12.5px; opacity: 0.9; display: flex; align-items: center; gap: 8px; }
  #ncc-banner[hidden] { display: none; }
  body.ncc-incognito #chat-container { background: repeating-linear-gradient(135deg, rgba(255,255,255,0.012) 0 14px, transparent 14px 28px); }
${CHAT_ICONS_CSS}`;

/** Goes in the header, beside Settings. */
export const CHAT_LIST_HEADER_HTML = `<button type="button" id="ncc-toggle" aria-controls="nc-chats" aria-expanded="false" title="Your chats (Ctrl+Shift+O for a new one)">Chats</button>`;

/** Goes right after <body>: the list itself, and the incognito notice above the messages. */
export const CHAT_LIST_HTML = `
<aside id="nc-chats" aria-label="Chats" hidden>
  <div class="ncc-top">
    <h2>Chats</h2>
    <button type="button" class="ncc-btn primary" id="ncc-new" title="Start a new chat (Ctrl+Shift+O)">New chat</button>
  </div>
  <label class="ncc-incog" title="Incognito: the chat is kept only in this page's memory. Nothing is saved, learned or remembered, and it is gone when the page closes."><input type="checkbox" id="ncc-incognito"> Incognito (memory only)</label>
  <label for="ncc-find" class="sr-only">Find a chat</label>
  <input id="ncc-find" type="search" placeholder="Find a chat" autocomplete="off">
  <div id="ncc-list" role="list" aria-label="Chats, grouped by the AI"></div>
  <div class="ncc-foot">
    <button type="button" id="ncc-show-hidden" aria-pressed="false">Show hidden chats</button>
    <button type="button" id="ncc-forget-code" hidden>Lock again</button>
  </div>
  <div id="ncc-code" role="dialog" aria-modal="true" aria-labelledby="ncc-code-title" hidden>
    <h3 id="ncc-code-title">Chat lock code</h3>
    <p id="ncc-code-help"></p>
    <label for="ncc-code-1" class="sr-only">Chat lock code</label>
    <input type="password" id="ncc-code-1" autocomplete="off" placeholder="Chat lock code">
    <label for="ncc-code-2" class="sr-only">The same code again</label>
    <input type="password" id="ncc-code-2" autocomplete="off" placeholder="The same code again" hidden>
    <div class="err" id="ncc-code-err" role="alert"></div>
    <div class="row"><button type="button" class="ncc-btn" id="ncc-code-cancel">Cancel</button><button type="button" class="ncc-btn primary" id="ncc-code-ok">OK</button></div>
  </div>${CHAT_ICONS_HTML}</aside>
`;

/** Goes right above the messages. */
export const CHAT_LIST_BANNER_HTML = `<div id="ncc-banner" role="status" hidden></div>`;

export const CHAT_LIST_CLIENT_JS = `${CHAT_ICONS_CLIENT_JS}
window.ncChats = (function () {
  var listEl, findEl, incogEl, panel, toggleBtn, banner, showHiddenBtn, forgetBtn;
  var api = null;              // what the page gives install(): get(), set(entries, people), people(), keepHistory(), busy()
  var chats = [];              // summaries from the server
  var ram = [];                // incognito chats: { id, title, entries, people, updatedAt } -- this page's memory only
  var current = null;          // { id, incognito, locked }
  var code = null;             // the chat lock code, in this page's memory only, once typed
  var lockCodeSet = false;
  var showHidden = false;
  var openMenu = null;
  var saveTimer = null;

  function newId() {
    try { if (window.crypto && crypto.randomUUID) return 'c-' + crypto.randomUUID(); } catch (e) { /* fall through */ }
    return 'c-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
  function headers(extra) {
    var h = { 'Content-Type': 'application/json' };
    if (code) h['X-Chat-Code'] = code;
    for (var k in (extra || {})) h[k] = extra[k];
    return h;
  }
  function call(method, url, body) {
    return fetch(url, { method: method, headers: headers(), body: body === undefined ? undefined : JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j.__status = r.status; return j; }); });
  }

  // The page's messages carry more than words (reactions, replies, receipts, details): kept as meta, given back as is.
  function toWire(entries) {
    return entries.map(function (e) {
      var meta = {};
      for (var k in e) if (k !== 'role' && k !== 'content') meta[k] = e[k];
      return { role: e.role === 'user' ? 'user' : 'assistant', content: String(e.content || ''), timestamp: e.at || Date.now(), meta: meta };
    });
  }
  function fromWire(messages) {
    return (messages || []).map(function (m) {
      var e = {};
      var meta = m.meta || {};
      for (var k in meta) e[k] = meta[k];
      e.role = m.role; e.content = m.content;
      if (!e.at) e.at = m.timestamp;
      if (!e.time) e.time = new Date(m.timestamp || Date.now()).toLocaleTimeString();
      return e;
    });
  }
  function titleOf(entries) {
    for (var i = 0; i < entries.length; i++) if (entries[i].role === 'user') return String(entries[i].content).replace(/\\s+/g, ' ').trim().slice(0, 80) || '(untitled)';
    return 'New chat';
  }

  // ── The code box ──────────────────────────────────────────────────────
  function askCode(opts) {
    return new Promise(function (resolve) {
      var box = document.getElementById('ncc-code');
      var one = document.getElementById('ncc-code-1'), two = document.getElementById('ncc-code-2');
      var err = document.getElementById('ncc-code-err');
      document.getElementById('ncc-code-title').textContent = opts.title;
      document.getElementById('ncc-code-help').textContent = opts.help;
      one.value = ''; two.value = ''; err.textContent = '';
      two.hidden = !opts.confirm;
      box.hidden = false;
      one.focus();
      function done(v) { box.hidden = true; okBtn.onclick = null; cancel.onclick = null; box.onkeydown = null; resolve(v); }
      var okBtn = document.getElementById('ncc-code-ok'), cancel = document.getElementById('ncc-code-cancel');
      okBtn.onclick = function () {
        if (one.value.length < 4) { err.textContent = 'At least 4 characters.'; return; }
        if (opts.confirm && one.value !== two.value) { err.textContent = 'The two codes are not the same.'; return; }
        done(one.value);
      };
      cancel.onclick = function () { done(null); };
      box.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); okBtn.click(); } if (e.key === 'Escape') { e.preventDefault(); done(null); } };
    });
  }
  // Makes sure a code is in memory: chooses one when none is set, otherwise asks for it and checks it.
  function ensureCode(why) {
    if (code) return Promise.resolve(true);
    if (!lockCodeSet) {
      return askCode({ title: 'Choose a chat lock code', confirm: true, help: 'Locked chats are encrypted with this code. It is never stored anywhere: if you forget it, locked chats cannot be opened by anyone, you included.' })
        .then(function (c) {
          if (!c) return false;
          code = c;
          return call('POST', '/api/chats-lock', { action: 'set' }).then(function (j) {
            if (j.__status !== 200) { code = null; note(j.error || 'The code was not set.'); return false; }
            lockCodeSet = true; forgetBtn.hidden = false; return true;
          });
        });
    }
    return askCode({ title: 'Chat lock code', confirm: false, help: why })
      .then(function (c) {
        if (!c) return false;
        code = c;
        return call('POST', '/api/chats-lock', { action: 'check' }).then(function (j) {
          if (j.__status !== 200) { code = null; note(j.error || 'Wrong code.'); return false; }
          forgetBtn.hidden = false; return true;
        });
      });
  }
  function note(text) { if (window.ncChat && ncChat.toast) ncChat.toast(text); else console.warn(text); }

  // ── Loading and saving ────────────────────────────────────────────────
  function refresh() {
    return fetch('/api/chats' + (showHidden ? '?hidden=1' : ''), { headers: headers() })
      .then(function (r) { return r.json().then(function (j) { j.__status = r.status; return j; }); })
      .then(function (j) {
        if (j.__status !== 200) { if (showHidden) { showHidden = false; setHiddenBtn(); return refresh(); } return; }
        chats = j.chats || [];
        lockCodeSet = !!j.lockCodeSet;
        render();
      })
      .catch(function () { /* offline: the list stays as it was */ });
  }
  function saveNow() {
    saveTimer = null;
    if (!current || current.incognito || !api) return;
    var entries = api.get();
    if (!entries.length && !api.people() && !chats.some(function (c) { return c.id === current.id; })) return;
    var id = current.id;
    call('PUT', '/api/chats/' + encodeURIComponent(id), { messages: toWire(entries), people: api.people() }).then(function (j) {
      if (j.__status !== 200) { if (j.lock) note(j.error); return; }
      var known = chats.some(function (c) { return c.id === id; });
      if (!known) refresh();
      else { chats = chats.map(function (c) { return c.id === id ? Object.assign({}, c, j.chat, c.locked ? { title: titleOf(entries) } : {}) : c; }); render(); }
    });
  }
  /** Called by the page after every change to the transcript. Incognito chats are only touched in memory. */
  function save() {
    if (!current) return;
    if (current.incognito) {
      var r = ram.find(function (c) { return c.id === current.id; });
      if (r) { r.entries = api.get(); r.people = api.people(); r.title = titleOf(r.entries); r.updatedAt = Date.now(); render(); }
      return;
    }
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 350);
  }
  function flush() { if (saveTimer) { clearTimeout(saveTimer); saveNow(); } }

  function setCurrent(c, entries, people) {
    current = c;
    try { if (!c.incognito) localStorage.setItem('nc_chat_current', c.id); } catch (e) { /* not kept */ }
    document.body.classList.toggle('ncc-incognito', !!c.incognito);
    incogEl.checked = !!c.incognito;
    banner.hidden = !c.incognito && !c.locked;
    banner.textContent = c.incognito
      ? 'Incognito: this chat is only in this page\\u2019s memory. Nothing is saved, learned or remembered, and it is gone when you close or reload the page.'
      : c.locked ? 'Locked chat: encrypted on disk with your chat lock code.' : '';
    api.set(entries, people || null);
    render();
  }
  function startNew(incognito) {
    if (api && api.busy()) return;
    flush();
    var c = { id: newId(), incognito: !!incognito, locked: false };
    if (c.incognito) ram.unshift({ id: c.id, title: 'New chat', entries: [], updatedAt: Date.now() });
    setCurrent(c, []);
    closeOnSmallScreens();
  }
  function open(id) {
    if (api && api.busy()) return;
    if (current && current.id === id) { closeOnSmallScreens(); return; }
    flush();
    var r = ram.find(function (c) { return c.id === id; });
    if (r) { setCurrent({ id: id, incognito: true, locked: false }, r.entries, r.people); closeOnSmallScreens(); return; }
    var s = chats.find(function (c) { return c.id === id; });
    var go = function () {
      return call('GET', '/api/chats/' + encodeURIComponent(id)).then(function (j) {
        if (j.__status !== 200 || !j.chat) { if (j.lock) { code = null; } note(j.error || 'That chat could not be opened.'); return; }
        if (j.chat.locked) chats = chats.map(function (c) { return c.id === id ? Object.assign({}, c, { title: j.chat.title }) : c; });
        setCurrent({ id: id, incognito: false, locked: !!j.chat.locked }, fromWire(j.chat.messages), j.chat.people);
        closeOnSmallScreens();
      });
    };
    if (s && s.locked) ensureCode('This chat is locked. Type the chat lock code to open it.').then(function (ok) { if (ok) go(); });
    else go();
  }
  function act(id, action, extra) {
    var r = ram.find(function (c) { return c.id === id; });
    if (r) {
      if (action === 'delete') { ram = ram.filter(function (c) { return c.id !== id; }); if (current && current.id === id) startNew(true); else render(); }
      return Promise.resolve();
    }
    var needsCode = action === 'lock' || action === 'unlock' || (action === 'unhide' && lockCodeSet) || (action === 'delete' && (chats.find(function (c) { return c.id === id; }) || {}).locked);
    var why = action === 'lock' ? 'Type the chat lock code to lock this chat.' : action === 'unlock' ? 'Type the chat lock code to unlock this chat for good.' : 'Type the chat lock code.';
    var gate = needsCode ? ensureCode(why) : Promise.resolve(true);
    return gate.then(function (ok) {
      if (!ok) return;
      if (current && current.id === id) flush();
      return call('POST', '/api/chats/' + encodeURIComponent(id), Object.assign({ action: action }, extra)).then(function (j) {
        if (j.__status !== 200) { if (j.lock && j.__status === 403) code = null; note(j.error || 'That did not work.'); return; }
        if (action === 'delete' && current && current.id === id) startNew(false);
        if (current && current.id === id && (action === 'lock' || action === 'unlock')) { current.locked = action === 'lock'; setCurrent(current, api.get(), api.people()); }
        if (action === 'hide' && current && current.id === id) note('Hidden. It stays out of the list, search and the AI\\u2019s groups until you show hidden chats.');
        return refresh();
      });
    });
  }

  function pickIcon(c) {
    openMenu = null; render();
    ncChatIcons.pick({ title: c.title || 'this chat', current: c.icon || null, done: function (id) {
      act(c.id, 'icon', { icon: id }).then(function () { focusIcon(c.id); });
    }, closed: function () { focusIcon(c.id); } });
  }
  // The list is redrawn after a change, so the button to go back to is looked up again.
  function focusIcon(id) {
    var b = [].slice.call(listEl.querySelectorAll('button.ncc-icon')).find(function (x) { return x.dataset.chat === id; });
    if (b) b.focus({ preventScroll: true });
  }

  // ── Drawing the list ──────────────────────────────────────────────────
  function row(c, kind) {
    var wrap = document.createElement('div');
    wrap.setAttribute('role', 'listitem');
    var line = document.createElement('div');
    line.className = 'ncc-row' + (current && current.id === c.id ? ' current' : '');
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'ncc-open';
    var t = document.createElement('span');
    t.className = 'ncc-title';
    t.textContent = c.title || 'New chat';
    b.appendChild(t);
    var marks = [];
    if (c.pinned) marks.push(['\\ud83d\\udccc', 'Pinned']);
    if (c.locked) marks.push(['\\ud83d\\udd12', 'Locked']);
    if (c.hidden) marks.push(['\\ud83d\\ude48', 'Hidden']);
    if (c.people) marks.push(['\\ud83d\\udc65', (c.people.people ? c.people.people.length : c.people) + ' people']);
    if (kind === 'ram') marks.push(['\\ud83d\\udd76\\ufe0f', 'Incognito']);
    marks.forEach(function (m) { var s = document.createElement('span'); s.className = 'ncc-badge'; s.textContent = m[0]; s.title = m[1]; s.setAttribute('aria-label', m[1]); b.appendChild(s); });
    b.setAttribute('aria-current', current && current.id === c.id ? 'true' : 'false');
    b.onclick = function () { open(c.id); };
    var more = document.createElement('button');
    more.type = 'button';
    more.className = 'ncc-more';
    more.textContent = '\\u22ef';
    more.title = 'More for this chat';
    more.setAttribute('aria-label', 'More for ' + (c.title || 'this chat'));
    more.setAttribute('aria-expanded', openMenu === c.id ? 'true' : 'false');
    more.onclick = function (e) { e.stopPropagation(); openMenu = openMenu === c.id ? null : c.id; render(); };
    // Locked and incognito chats show what they are, never a picture of what is in them.
    var fixed = kind === 'ram' ? 'mask' : c.locked ? 'vault' : kind === 'new' ? 'chat' : null;
    var ic = document.createElement(fixed ? 'span' : 'button');
    ic.className = 'ncc-icon';
    ic.innerHTML = ncChatIcons.svg(fixed || c.icon || ncChatIcons.forTitle(c.title, c.group && c.group.name), 20);
    if (!fixed) {
      ic.type = 'button';
      ic.title = 'Change icon';
      ic.dataset.chat = c.id;
      ic.setAttribute('aria-label', 'Change the icon of ' + (c.title || 'this chat'));
      ic.onclick = function (e) { e.stopPropagation(); pickIcon(c); };
    }
    line.appendChild(ic);
    line.appendChild(b);
    line.appendChild(more);
    wrap.appendChild(line);
    if (openMenu === c.id) {
      var menu = document.createElement('div');
      menu.className = 'ncc-menu';
      var add = function (label, fn, cls) { var x = document.createElement('button'); x.type = 'button'; x.textContent = label; if (cls) x.className = cls; x.onclick = function (e) { e.stopPropagation(); fn(x); }; menu.appendChild(x); };
      if (kind !== 'ram') {
        add(c.pinned ? 'Unpin' : 'Pin', function () { openMenu = null; act(c.id, c.pinned ? 'unpin' : 'pin'); });
        add(c.hidden ? 'Show' : 'Hide', function () { openMenu = null; act(c.id, c.hidden ? 'unhide' : 'hide'); });
        if (!c.locked) add('Icon', function () { pickIcon(c); });
        add(c.locked ? 'Unlock' : 'Lock', function () { openMenu = null; act(c.id, c.locked ? 'unlock' : 'lock'); });
      }
      add('Delete', function (x) {
        if (x.dataset.sure) { openMenu = null; act(c.id, 'delete'); return; }
        x.dataset.sure = '1'; x.textContent = kind === 'ram' ? 'Forget it now' : 'Delete for good'; x.className = 'danger';
      });
      wrap.appendChild(menu);
    }
    return wrap;
  }
  function group(title, items, kind, tools, aiMade) {
    if (!items.length) return;
    var g = document.createElement('div');
    g.className = 'ncc-group';
    var h = document.createElement('div');
    h.className = 'ncc-ghead';
    var s = document.createElement('span');
    s.textContent = title;
    h.appendChild(s);
    if (aiMade) { var ai = document.createElement('span'); ai.className = 'ncc-ai'; ai.textContent = 'AI'; ai.title = 'The AI made and named this group'; ai.style.flex = '0 0 auto'; h.appendChild(ai); }
    (tools || []).forEach(function (tl) { var x = document.createElement('button'); x.type = 'button'; x.textContent = tl[0]; x.title = tl[1]; x.onclick = tl[2]; h.appendChild(x); });
    g.appendChild(h);
    items.forEach(function (c) { g.appendChild(row(c, kind)); });
    listEl.appendChild(g);
  }
  // One after another: the first one asks for the code, the rest reuse it.
  function everyone(ids, action) {
    var chain = action === 'lock' ? ensureCode('Type the chat lock code to lock these chats.').then(function (ok) { if (!ok) throw new Error('cancelled'); }) : Promise.resolve();
    ids.forEach(function (id) { chain = chain.then(function () { return act(id, action); }); });
    return chain.catch(function () { /* cancelled */ });
  }
  function render() {
    if (!listEl) return;
    var q = (findEl.value || '').trim().toLowerCase();
    var match = function (c) { return !q || String(c.title || '').toLowerCase().indexOf(q) >= 0; };
    listEl.textContent = '';
    var server = chats.filter(match);
    // The chat being written that the server does not have yet (no message sent) is shown on top.
    if (current && !current.incognito && !chats.some(function (c) { return c.id === current.id; })) group('This chat', [{ id: current.id, title: 'New chat' }], 'new');
    group('Incognito \\u00b7 memory only', ram.filter(match), 'ram');
    group('Pinned', server.filter(function (c) { return c.pinned && !c.hidden; }), 'chat');
    var named = {};
    var order = [];
    server.forEach(function (c) {
      if (c.pinned || c.hidden || c.locked || !c.group) return;
      if (!named[c.group.id]) { named[c.group.id] = { name: c.group.name, items: [] }; order.push(c.group.id); }
      named[c.group.id].items.push(c);
    });
    order.forEach(function (gid) {
      var gr = named[gid];
      var ids = gr.items.map(function (c) { return c.id; });
      group(gr.name, gr.items, 'chat', [
        ['Lock all', 'Lock every chat in this group', function () { everyone(ids, 'lock'); }],
        ['Hide all', 'Hide every chat in this group', function () { everyone(ids, 'hide'); }],
      ], true);
    });
    group('Several people', server.filter(function (c) { return c.people && !c.pinned && !c.hidden && !c.locked; }), 'chat');
    group('Not grouped yet', server.filter(function (c) { return !c.people && !c.pinned && !c.hidden && !c.locked && !c.group; }), 'chat');
    group('Locked', server.filter(function (c) { return c.locked && !c.hidden && !c.pinned; }), 'chat');
    if (showHidden) group('Hidden', server.filter(function (c) { return c.hidden; }), 'chat');
    if (!listEl.children.length) {
      var e = document.createElement('div');
      e.className = 'ncc-empty';
      e.textContent = q ? 'No chat has that in its title.' : 'No chats yet. Say something and this one is saved here; the AI sorts chats into groups as they grow.';
      listEl.appendChild(e);
    }
  }
  function setHiddenBtn() {
    showHiddenBtn.textContent = showHidden ? 'Stop showing hidden chats' : 'Show hidden chats';
    showHiddenBtn.setAttribute('aria-pressed', String(showHidden));
  }
  function openPanel(open) {
    panel.hidden = !open;
    toggleBtn.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('ncc-open', open);
    try { localStorage.setItem('ncc_open', open ? '1' : '0'); } catch (e) { /* not kept */ }
  }
  function closeOnSmallScreens() { if (window.innerWidth < 1000) openPanel(false); }

  function install(pageApi) {
    api = pageApi;
    listEl = document.getElementById('ncc-list');
    findEl = document.getElementById('ncc-find');
    incogEl = document.getElementById('ncc-incognito');
    panel = document.getElementById('nc-chats');
    toggleBtn = document.getElementById('ncc-toggle');
    banner = document.getElementById('ncc-banner');
    showHiddenBtn = document.getElementById('ncc-show-hidden');
    forgetBtn = document.getElementById('ncc-forget-code');
    toggleBtn.onclick = function () { openPanel(panel.hidden); };
    document.getElementById('ncc-new').onclick = function () { startNew(incogEl.checked || !api.keepHistory()); };
    findEl.oninput = render;
    // The switch turns the chat on screen incognito when nothing has been said in it yet; otherwise it starts a new one.
    incogEl.onchange = function () {
      if (api.busy()) { incogEl.checked = !!(current && current.incognito); return; }
      if (incogEl.checked) {
        if (current && !current.incognito && !api.get().length && !chats.some(function (c) { return c.id === current.id; })) { ram.unshift({ id: current.id, title: 'New chat', entries: [], people: api.people(), updatedAt: Date.now() }); setCurrent({ id: current.id, incognito: true, locked: false }, [], api.people()); }
        else startNew(true);
      } else if (current && current.incognito) {
        startNew(false);
      }
    };
    showHiddenBtn.onclick = function () {
      if (showHidden) { showHidden = false; setHiddenBtn(); refresh(); return; }
      var gate = lockCodeSet ? ensureCode('Hidden chats are shown only with the chat lock code.') : Promise.resolve(true);
      gate.then(function (ok) { if (!ok) return; showHidden = true; setHiddenBtn(); refresh(); });
    };
    forgetBtn.onclick = function () {
      code = null; forgetBtn.hidden = true;
      if (showHidden) { showHidden = false; setHiddenBtn(); }
      if (current && current.locked) startNew(false); else refresh();
      note('Locked chats are closed again. The code is gone from this page.');
    };
    document.addEventListener('click', function (e) { if (openMenu && !panel.contains(e.target)) { openMenu = null; render(); } });
    document.addEventListener('keydown', function (e) {
      if (e.ctrlKey && e.shiftKey && (e.key === 'O' || e.key === 'o')) { e.preventDefault(); startNew(incogEl.checked || !api.keepHistory()); }
    });
    window.addEventListener('beforeunload', flush);
    var wide = window.innerWidth >= 1000;
    var saved = null;
    try { saved = localStorage.getItem('ncc_open'); } catch (e) { /* storage blocked */ }
    openPanel(saved === null ? wide : saved === '1');

    // The chat this browser used to keep on its own (localStorage nc_hist) becomes one chat in the list, once.
    var old = [];
    try { old = JSON.parse(localStorage.getItem('nc_hist') || '[]'); } catch (e) { old = []; }
    var migrate = Array.isArray(old) && old.length && api.keepHistory()
      ? call('PUT', '/api/chats/' + newId(), { messages: toWire(old) }).then(function (j) {
          if (j.__status === 200) { try { localStorage.removeItem('nc_hist'); localStorage.setItem('nc_chat_current', j.chat.id); } catch (e) { /* kept */ } }
        }).catch(function () {})
      : Promise.resolve();
    migrate.then(refresh).then(function () {
      var last = null;
      try { last = localStorage.getItem('nc_chat_current'); } catch (e) { /* none */ }
      var found = chats.find(function (c) { return c.id === last && !c.locked; });
      if (found && api.keepHistory()) open(found.id);
      else startNew(!api.keepHistory());
    });
  }

  return {
    install: install,
    save: save,
    incognito: function () { return !!(current && current.incognito); },
    current: function () { return current; },
    newChat: startNew,
    refresh: refresh,
  };
})();
`;
