/**
 * The Store (/store, also reached as /app/store).
 *
 * The rebuild of the old React dashboard's Store page (src/routes/app/store.tsx,
 * removed with React on 2026-10-23), without React: the owner asked for its wiki
 * and the rest of what it did back, at the same quality. Seven tabs on the
 * backend routes that never went away, plus the private library:
 *
 *  - Store: the catalogue by kind, an item's own page (install / uninstall /
 *    update, or apply / revert for a mod), its files with downloads, and editing.
 *  - Private library: the same things, kept on this computer (/api/private-library).
 *    Every publish form also has "Keep private"; an item is used here, edited, and
 *    published from this tab only when the person says so.
 *  - Prompting Skills: the agent's perceive / think / act skills, what each one
 *    asks for, editing, removing, installing others' and publishing new ones.
 *  - Planning: break a goal into steps with the AI (/api/chat), copy the plan.
 *  - Mods: published mods, apply / revert, and a form to publish one.
 *  - Wiki: search, curated pages and Bot Wiki pages in a sidebar, rendered
 *    Markdown with [[Page]] links, new / edit (with preview) / delete, a page's
 *    saved versions with restore, its Files & Install panel, and Discuss in Chat.
 *  - Uploads: skill packages (plugin, source / binary skill, algorithm, RSI test,
 *    extra files), install and run, link to a Bot Wiki page.
 *  - Chat: named rooms everyone with this app shares; "Ask the bot" replies in it.
 *
 * Deep links: ?tab=wiki|store|library|prompting|planning|mods|uploads|chat and ?page=<wiki page>.
 *
 * Wears the house look (AGENTS.md, VISUAL STYLE): the server adds the ring and
 * background; this page uses the shared nc-glass / nc-btn / nc-input classes.
 * Text goes in with textContent, never innerHTML, so nothing a server returns can
 * run as markup. Nothing is fetched from anywhere but this server. Links in a
 * wiki page that point outside NeuroClaw are the only thing that leaves it, and
 * only when clicked.
 */

const STORE_CSS = String.raw`
  :root { color-scheme: dark; --ok:#8fe3a8; --err:#ff9aa8; --coral:#b9b9b9; --soft:#d8d8d8; --deep:#979797;
    --dim:rgba(240,240,240,.62); --line:rgba(235,235,235,.2); --glass:rgba(244,244,244,.07); }
  * { box-sizing: border-box; }
  html, body { margin: 0; }
  body { min-height: 100vh; background: #0e0e0e; color: #f0f0f0; overflow-x: hidden;
    font-family: ui-rounded, 'SF Pro Rounded', system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: 15px; line-height: 1.5; }
  main { position: relative; z-index: 1; width: 100%; max-width: 1180px; margin: 0 auto; padding: 20px 16px 96px; display: grid; gap: 14px; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  h1 { font-size: 24px; margin: 0; color: var(--soft); }
  h2 { font-size: 13px; margin: 18px 0 8px; text-transform: uppercase; letter-spacing: .06em; color: var(--dim); font-weight: 600; }
  h3 { font-size: 15px; margin: 0 0 4px; color: var(--soft); }
  p { margin: 4px 0 10px; }
  a { color: var(--soft); }
  .intro { color: var(--dim); font-size: 14px; max-width: 820px; margin: 0; }
  nav[role=tablist] { display: flex; gap: 8px; overflow-x: auto; padding: 2px 2px 8px; scrollbar-width: none; }
  nav[role=tablist]::-webkit-scrollbar { display: none; }
  nav[role=tablist] .nc-btn { flex: 0 0 auto; white-space: nowrap; min-height: 40px; }
  nav[role=tablist] .nc-btn[aria-selected=true] { color: var(--soft); background: rgba(185,185,185,.16); border-color: rgba(185,185,185,.5); }
  .panel { padding: 18px; border-radius: 32px; min-width: 0; }
  .card { padding: 14px 16px; border-radius: 24px; background: var(--glass); border: 1px solid var(--line); min-width: 0; }
  .card.click { cursor: pointer; text-align: left; color: inherit; font: inherit; width: 100%; display: flex; gap: 12px;
    transition: transform .25s cubic-bezier(.34,1.56,.64,1), border-color .2s; }
  .card.click:hover { border-color: rgba(185,185,185,.6); transform: translateY(-2px); }
  .card.click:active { transform: scale(.98); }
  .grid { display: grid; gap: 12px; grid-template-columns: minmax(0,1fr); }
  @media (min-width: 640px) { .grid.two, .grid.three { grid-template-columns: repeat(2, minmax(0,1fr)); } }
  @media (min-width: 1000px) { .grid.three { grid-template-columns: repeat(3, minmax(0,1fr)); } }
  .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .between { justify-content: space-between; }
  .stack { display: grid; gap: 10px; }
  .dim { color: var(--dim); }
  .small { font-size: 12px; }
  .tiny { font-size: 11px; }
  .mono { font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; }
  .trunc { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .clamp { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .err { color: var(--err); }
  .ok { color: var(--ok); }
  .pill { display: inline-flex; align-items: center; gap: 4px; border-radius: 999px; border: 1px solid var(--line); padding: 1px 9px; font-size: 11px; color: var(--dim); white-space: nowrap; }
  .pill.coral { border-color: rgba(185,185,185,.5); color: var(--soft); background: rgba(185,185,185,.1); }
  .pill.green { border-color: rgba(143,227,168,.4); color: var(--ok); }
  .chip { border-radius: 999px; border: 1px solid var(--line); background: rgba(242,242,242,.05); color: #f0f0f0; padding: 4px 12px; font: inherit; font-size: 12px; cursor: pointer; }
  .chip[aria-pressed=true] { background: rgba(185,185,185,.22); border-color: rgba(185,185,185,.6); color: var(--soft); }
  .chip:disabled { opacity: .55; cursor: not-allowed; }
  .nc-btn.sm { min-height: 30px; padding: 4px 12px; font-size: 12px; white-space: nowrap; }
  .nc-btn.danger:hover { border-color: rgba(255,154,168,.6); color: var(--err); }
  .nc-btn:disabled { opacity: .5; cursor: not-allowed; transform: none; }
  .icon-btn { border: 0; background: transparent; color: var(--dim); border-radius: 999px; width: 26px; height: 26px; cursor: pointer; font-size: 13px; line-height: 1;
    display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; }
  .icon-btn:hover { background: rgba(242,242,242,.1); color: #f0f0f0; }
  .icon-btn.danger:hover { color: var(--err); background: rgba(255,154,168,.1); }
  .icon-btn:focus-visible, .chip:focus-visible, .side-link:focus-visible { outline: 2px solid var(--coral); outline-offset: 1px; }
  label.lbl { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: .05em; color: var(--dim); margin: 0 0 3px; }
  .nc-input, textarea.nc-input, select.nc-input { width: 100%; }
  textarea.nc-input { border-radius: 20px; resize: vertical; min-height: 64px; padding: 10px 14px; font: inherit; font-size: 13px; }
  textarea.mono { font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; font-size: 12px; }
  input[type=file] { font: inherit; font-size: 12px; color: var(--dim); max-width: 100%; }
  input[type=file]::file-selector-button { border-radius: 999px; border: 1px solid rgba(185,185,185,.5); background: rgba(185,185,185,.14); color: var(--soft); padding: 3px 10px; margin-right: 8px; font: inherit; font-size: 11px; cursor: pointer; }
  [hidden] { display: none !important; }
  a.nc-btn { text-decoration: none; }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); border: 0; }
  .mark { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; border-radius: 18px; font-weight: 700; color: #0e0e0e; }

  /* Wiki */
  .wiki { display: grid; gap: 14px; grid-template-columns: minmax(0,1fr); }
  @media (min-width: 860px) { .wiki { grid-template-columns: 280px minmax(0,1fr); } }
  .side { padding: 14px; border-radius: 28px; align-self: start; }
  @media (min-width: 860px) { .side { position: sticky; top: 12px; max-height: calc(100vh - 24px); overflow-y: auto; } }
  .search { position: relative; }
  .search .nc-input { padding-right: 34px; }
  .search .icon-btn { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); }
  @media (max-width: 859px) { .side nav { max-height: 42vh; overflow-y: auto; } }
  .side-group { margin-top: 12px; padding-top: 8px; border-top: 1px solid var(--line); }
  .side-group:first-of-type { border-top: 0; }
  .side-head { font-size: 10px; text-transform: uppercase; letter-spacing: .08em; color: var(--dim); padding: 0 8px 4px; font-weight: 600; }
  .side-row { display: flex; align-items: center; gap: 2px; border-radius: 999px; }
  .side-row:hover { background: rgba(242,242,242,.06); }
  .side-row.active { background: rgba(185,185,185,.14); }
  .side-row .tools { display: flex; opacity: 0; transition: opacity .15s; }
  .side-row:hover .tools, .side-row:focus-within .tools, .side-row.active .tools { opacity: 1; }
  @media (hover: none) { .side-row .tools { opacity: 1; } }
  .side-link { flex: 1 1 auto; min-width: 0; border: 0; background: transparent; color: var(--dim); text-align: left; padding: 6px 10px; border-radius: 999px; font: inherit; font-size: 13px; cursor: pointer; }
  .side-row.active .side-link { color: var(--soft); font-weight: 600; }
  .side-row:hover .side-link { color: #f0f0f0; }
  .page { padding: 24px 28px; border-radius: 32px; min-width: 0; }
  .banner { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; border-radius: 999px; padding: 4px 6px 4px 12px; font-size: 12px; margin-bottom: 14px; border: 1px solid var(--line); color: var(--dim); background: rgba(242,242,242,.04); }
  .banner.bot { border-style: dashed; border-color: rgba(185,185,185,.45); color: var(--soft); background: rgba(185,185,185,.06); }
  .md h2.h1 { font-size: 26px; text-transform: none; letter-spacing: 0; color: #f0f0f0; margin: 4px 0 12px; }
  .md h3.h2 { font-size: 19px; color: #f0f0f0; margin: 22px 0 8px; padding-bottom: 4px; border-bottom: 1px solid var(--line); }
  .md h4.h3 { font-size: 16px; color: #f0f0f0; margin: 16px 0 6px; }
  .md h5.h4 { font-size: 14px; color: #f0f0f0; margin: 12px 0 4px; }
  .md p, .md li { color: rgba(240,240,240,.82); font-size: 14px; line-height: 1.65; }
  .md ul, .md ol { padding-left: 22px; margin: 6px 0 10px; }
  .md code { background: rgba(242,242,242,.09); border-radius: 8px; padding: 1px 6px; font-size: .86em; font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; }
  .md pre { background: rgba(7,7,7,.55); border: 1px solid var(--line); border-radius: 20px; padding: 12px 16px; overflow-x: auto; font-size: 12px; line-height: 1.55; }
  .md pre code { background: none; padding: 0; }
  .md blockquote { margin: 10px 0; padding-left: 12px; border-left: 2px solid rgba(185,185,185,.5); color: var(--dim); font-style: italic; font-size: 14px; }
  .md hr { border: 0; border-top: 1px solid var(--line); margin: 16px 0; }
  .md .tbl { overflow-x: auto; border: 1px solid var(--line); border-radius: 18px; margin: 10px 0; }
  .md table { border-collapse: collapse; width: 100%; font-size: 13px; }
  .md th { text-align: left; padding: 8px 12px; background: rgba(242,242,242,.05); border-bottom: 1px solid var(--line); }
  .md td { padding: 8px 12px; border-bottom: 1px solid rgba(235,235,235,.1); vertical-align: top; color: rgba(240,240,240,.78); }
  .md tr:last-child td { border-bottom: 0; }
  .md a, .md .wl { color: var(--coral); text-decoration: underline; text-decoration-color: rgba(185,185,185,.4); text-underline-offset: 2px; }
  .md .wl { border: 0; background: none; padding: 0; font: inherit; cursor: pointer; }
  .md .wl.missing { color: var(--err); text-decoration-style: dashed; }
  .md img { max-width: 100%; border-radius: 16px; }

  /* Chat */
  .chat { display: grid; gap: 14px; grid-template-columns: minmax(0,1fr); }
  @media (min-width: 760px) { .chat { grid-template-columns: 220px minmax(0,1fr); } }
  .log { height: min(60vh, 560px); overflow-y: auto; display: grid; align-content: start; gap: 10px; padding: 4px 2px; }
  .msg { display: flex; gap: 8px; align-items: flex-start; }
  .avatar { flex: 0 0 auto; width: 28px; height: 28px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700; background: rgba(242,242,242,.1); }
  .avatar.bot { background: rgba(143,227,168,.18); color: var(--ok); }
  .bubble { border-radius: 20px; padding: 6px 12px; background: rgba(242,242,242,.06); border: 1px solid rgba(235,235,235,.12); white-space: pre-wrap; word-break: break-word; font-size: 14px; }

  /* Toasts and dialog */
  #toasts { position: fixed; z-index: 50; right: 16px; bottom: 16px; display: grid; gap: 8px; max-width: min(420px, calc(100vw - 32px)); }
  .toast { border-radius: 22px; padding: 10px 16px; background: rgba(21,21,21,.92); border: 1px solid var(--line); box-shadow: 0 12px 40px rgba(0,0,0,.45);
    backdrop-filter: blur(26px) saturate(1.5); -webkit-backdrop-filter: blur(26px) saturate(1.5); font-size: 13px; animation: pop .35s cubic-bezier(.34,1.56,.64,1); }
  .toast.success { border-color: rgba(143,227,168,.45); }
  .toast.warning { border-color: rgba(185,185,185,.6); }
  .toast.error { border-color: rgba(255,154,168,.6); }
  .toast b { display: block; }
  @keyframes pop { from { transform: translateY(10px) scale(.96); opacity: 0; } to { transform: none; opacity: 1; } }
  .veil { position: fixed; inset: 0; z-index: 60; background: rgba(5,5,5,.6); display: flex; align-items: center; justify-content: center; padding: 16px; }
  .dialog { max-width: 460px; width: 100%; padding: 22px; border-radius: 32px; }
  @media (prefers-reduced-motion: reduce) { .toast, .card.click { animation: none; transition: none; } }
`;

const STORE_BODY = String.raw`
<main>
  <header>
    <div class="row"><h1>Store</h1></div>
    <a class="nc-btn" href="/">Back to chat</a>
  </header>
  <p class="intro">Skills, plugins and tools, binary skills, mods, automations, source and files, the wiki pages documenting them, and a shared chat to discuss any of it. Published into the repository itself, so anyone who clones or pulls gets the whole catalogue. Nothing installs, and no mod is applied, on its own. Not ready to share something? Keep it in your private library first.</p>
  <nav role="tablist" aria-label="Store sections" id="tabs"></nav>
  <section id="view" aria-live="polite"></section>
</main>
<div id="toasts" role="status" aria-live="polite"></div>
`;

const STORE_SCRIPT = String.raw`
(function () {
  'use strict';

  /* ---------- tiny helpers ---------- */
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === undefined || v === null || v === false) return;
      if (k === 'text') e.textContent = String(v);
      else if (k === 'class') e.className = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else if (k === 'value') e.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'multiple' || k === 'hidden') e[k] = !!v;
      else e.setAttribute(k, v === true ? '' : String(v));
    });
    add(e, kids);
    return e;
  }
  function add(e, kids) {
    if (kids === undefined || kids === null || kids === false) return;
    if (!Array.isArray(kids)) kids = [kids];
    kids.forEach(function (k) {
      if (k === undefined || k === null || k === false) return;
      if (Array.isArray(k)) add(e, k);
      else e.appendChild(typeof k === 'string' || typeof k === 'number' ? document.createTextNode(String(k)) : k);
    });
  }
  function put(box, kids) { box.replaceChildren(); add(box, kids); }
  function btn(label, fn, cls, attrs) {
    var a = Object.assign({ type: 'button', class: 'nc-btn ' + (cls || ''), onclick: fn }, attrs || {});
    return h('button', a, label);
  }
  function iconBtn(glyph, label, fn, cls) {
    return h('button', { type: 'button', class: 'icon-btn ' + (cls || ''), 'aria-label': label, title: label, onclick: fn }, glyph);
  }
  function field(labelText, control, id) {
    if (id) control.id = id;
    return h('div', null, [h('label', { class: 'lbl', for: id || null, text: labelText }), control]);
  }
  function input(attrs) { return h('input', Object.assign({ class: 'nc-input' }, attrs || {})); }
  function area(attrs) { return h('textarea', Object.assign({ class: 'nc-input' }, attrs || {})); }
  function loading(text) { return h('p', { class: 'dim small', text: text || 'Loading...' }); }
  function errorCard(text) { return h('div', { class: 'card err small', role: 'alert', text: text }); }
  function msgOf(e) { return e && e.message ? e.message : String(e); }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  function enc(s) { return encodeURIComponent(s); }
  function encPath(s) { return String(s).split('/').map(encodeURIComponent).join('/'); }

  async function api(path, opts) {
    opts = opts || {};
    var init = { method: opts.method || 'GET', headers: {} };
    if (opts.body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    var res = await fetch(path, init);
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) { var fail = new Error((data && data.error) || ('HTTP ' + res.status)); fail.code = data && data.code; throw fail; }
    return data;
  }
  function post(path, body) { return api(path, { method: 'POST', body: body === undefined ? {} : body }); }

  function formatBytes(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }

  /* ---------- toasts, confirm ---------- */
  function toast(title, kind, desc) {
    var box = document.getElementById('toasts');
    var t = h('div', { class: 'toast ' + (kind || '') }, [h('b', { text: title }), desc ? h('span', { class: 'dim small', text: desc }) : null]);
    box.appendChild(t);
    setTimeout(function () { t.remove(); }, kind === 'error' ? 8000 : 5000);
  }
  // Saved and shared are different outcomes; say which one happened.
  function reportSync(sync, what) {
    if (!sync) { toast(what, 'success'); return; }
    if (sync.pushed) { toast(what + ' — pushed' + (sync.branch ? ' to ' + sync.branch : ''), 'success', 'Anyone who pulls the repository now gets it.'); return; }
    toast(what + ' — saved on this device only', 'warning', sync.reason || 'It has not reached anyone else yet.');
  }
  function ask(question, okLabel) {
    return new Promise(function (resolve) {
      var veil;
      function done(v) { veil.remove(); document.removeEventListener('keydown', onKey); resolve(v); }
      function onKey(e) { if (e.key === 'Escape') done(false); }
      var ok = btn(okLabel || 'OK', function () { done(true); }, 'primary');
      veil = h('div', { class: 'veil', role: 'dialog', 'aria-modal': 'true', onclick: function (e) { if (e.target === veil) done(false); } },
        h('div', { class: 'dialog nc-glass' }, [h('p', { text: question }), h('div', { class: 'row', style: 'justify-content:flex-end' }, [btn('Cancel', function () { done(false); }), ok])]));
      document.body.appendChild(veil);
      document.addEventListener('keydown', onKey);
      ok.focus();
    });
  }

  // Server file routes answer { filename, content }: hand that to the person as a download.
  async function downloadFile(url, fallbackName) {
    try {
      var data = await api(url);
      var blob = new Blob([String(data.content == null ? '' : data.content)], { type: 'text/plain' });
      var href = URL.createObjectURL(blob);
      var a = h('a', { href: href, download: data.filename || fallbackName });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(href); }, 1000);
    } catch (e) { toast('Could not download ' + fallbackName, 'error', msgOf(e)); }
  }

  // A small coloured tile with the item's initials, so cards are told apart at a glance.
  function mark(name, size) {
    var s = String(name || '?'), hash = 0;
    for (var i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
    var tones = ['#b9b9b9', '#d8d8d8', '#979797', '#bbbbbb', '#c4c4c4', '#a8a8a8'];
    var parts = s.replace(/[^A-Za-z0-9]+/g, ' ').trim().split(' ');
    var initials = ((parts[0] || '?')[0] + ((parts[1] || '')[0] || '')).toUpperCase();
    return h('span', { class: 'mark', 'aria-hidden': 'true', style: 'width:' + size + 'px;height:' + size + 'px;font-size:' + Math.round(size / 2.6) + 'px;background:' + tones[hash % tones.length] }, initials);
  }

  /* ---------- Markdown (what wiki/*.md uses), built as DOM nodes ---------- */
  function safeHref(url) {
    url = String(url || '').trim();
    if (/^(https?:|mailto:)/i.test(url)) return url;
    if (/^[\/#?]/.test(url) || /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*(\.md)?(#.*)?$/.test(url)) return url;
    return null;
  }
  function inline(text, onWikiLink, exists) {
    var out = [];
    var re = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|!\[([^\]]*)\]\(([^)]+)\)|\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*|__([^_]+)__|\x60([^\x60]+)\x60|\*([^*]+)\*|~~([^~]+)~~/g;
    var last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push(text.slice(last, m.index));
      if (m[1] !== undefined) {
        var target = m[1].trim(), label = (m[2] || m[1]).trim();
        var known = !exists || exists(target);
        out.push(h('button', { type: 'button', class: 'wl' + (known ? '' : ' missing'), title: known ? 'Open ' + target : 'No page called ' + target + ' yet',
          onclick: (function (t) { return function () { onWikiLink && onWikiLink(t); }; })(target) }, label));
      } else if (m[3] !== undefined) {
        var src = safeHref(m[4]);
        out.push(src && !/^mailto:/i.test(src) ? h('img', { src: src, alt: m[3], loading: 'lazy' }) : m[0]);
      } else if (m[5] !== undefined) {
        var href = safeHref(m[6]);
        if (!href) { out.push(m[5]); }
        else if (/^[A-Za-z0-9._-]+(\.md)?$/.test(m[6].trim()) && onWikiLink) {
          // A relative link to another wiki page ("Builder" or "Builder.md") opens it here.
          out.push(h('button', { type: 'button', class: 'wl', onclick: (function (t) { return function () { onWikiLink(t); }; })(m[6].trim().replace(/\.md$/, '')) }, inline(m[5], onWikiLink, exists)));
        } else {
          var external = /^https?:/i.test(href);
          // browser-ok: a link to a page outside NeuroClaw, opened only when the person clicks it.
          out.push(h('a', { href: href, target: external ? '_blank' : null, rel: external ? 'noreferrer noopener' : null }, inline(m[5], onWikiLink, exists)));
        }
      } else if (m[7] !== undefined || m[8] !== undefined) out.push(h('strong', null, inline(m[7] || m[8], onWikiLink, exists)));
      else if (m[9] !== undefined) out.push(h('code', { text: m[9] }));
      else if (m[10] !== undefined) out.push(h('em', null, inline(m[10], onWikiLink, exists)));
      else if (m[11] !== undefined) out.push(h('s', null, inline(m[11], onWikiLink, exists)));
      last = re.lastIndex;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }
  function renderMarkdown(source, onWikiLink, exists) {
    var lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
    var blocks = [], list = null, para = [], i = 0;
    function flushPara() { if (para.length) { blocks.push(h('p', null, inline(para.join(' '), onWikiLink, exists))); para = []; } }
    function flushList() { if (list) { blocks.push(list.el); list = null; } }
    function flush() { flushPara(); flushList(); }
    var fence = '\x60\x60\x60';
    var tableSep = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/;
    function cells(line) { return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (c) { return c.trim(); }); }
    while (i < lines.length) {
      var line = lines[i], t = line.trim();
      if (t.indexOf(fence) === 0) {
        flush();
        var code = []; i++;
        while (i < lines.length && lines[i].trim().indexOf(fence) !== 0) { code.push(lines[i]); i++; }
        i++;
        blocks.push(h('pre', null, h('code', { text: code.join('\n') })));
        continue;
      }
      if (t.charAt(0) === '|' && i + 1 < lines.length && tableSep.test(lines[i + 1].trim())) {
        flush();
        var head = cells(line); i += 2;
        var rows = [];
        while (i < lines.length && lines[i].trim().charAt(0) === '|') { rows.push(cells(lines[i])); i++; }
        blocks.push(h('div', { class: 'tbl' }, h('table', null, [
          h('thead', null, h('tr', null, head.map(function (c) { return h('th', null, inline(c, onWikiLink, exists)); }))),
          h('tbody', null, rows.map(function (r) { return h('tr', null, r.map(function (c) { return h('td', null, inline(c, onWikiLink, exists)); })); }))
        ])));
        continue;
      }
      var hd = t.match(/^(#{1,6})\s+(.+?)\s*#*$/);
      if (hd) {
        flush();
        var level = Math.min(hd[1].length, 4);
        blocks.push(h('h' + (level + 1), { class: 'h' + level }, inline(hd[2], onWikiLink, exists)));
        i++; continue;
      }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { flush(); blocks.push(h('hr')); i++; continue; }
      if (t.charAt(0) === '>') {
        flush();
        var quote = [];
        while (i < lines.length && lines[i].trim().charAt(0) === '>') { quote.push(lines[i].trim().replace(/^>\s?/, '')); i++; }
        blocks.push(h('blockquote', null, inline(quote.join(' '), onWikiLink, exists)));
        continue;
      }
      var bullet = t.match(/^[-*+]\s+(\[( |x|X)\]\s+)?(.+)$/), numbered = t.match(/^\d+[.)]\s+(.+)$/);
      if (bullet || numbered) {
        flushPara();
        var ordered = !!numbered;
        if (!list || list.ordered !== ordered) { flushList(); list = { ordered: ordered, el: h(ordered ? 'ol' : 'ul') }; }
        var text = bullet ? bullet[3] : numbered[1];
        var li = h('li');
        if (bullet && bullet[1]) li.appendChild(h('input', { type: 'checkbox', checked: /x/i.test(bullet[2]), disabled: true, style: 'margin-right:6px' }));
        add(li, inline(text, onWikiLink, exists));
        list.el.appendChild(li);
        i++; continue;
      }
      if (!t) { flush(); i++; continue; }
      if (list && /^\s{2,}\S/.test(line)) { add(list.el.lastChild, [' ', inline(t, onWikiLink, exists)]); i++; continue; }
      flushList();
      para.push(t);
      i++;
    }
    flush();
    return h('div', { class: 'md' }, blocks);
  }

  /* ---------- tabs ---------- */
  var TABS = [
    ['store', 'Store'], ['library', 'Private library'], ['prompting', 'Prompting Skills'], ['planning', 'Planning'], ['mods', 'Mods'],
    ['wiki', 'Wiki'], ['uploads', 'Uploads'], ['chat', 'Chat']
  ];
  var view = document.getElementById('view');
  var tabsEl = document.getElementById('tabs');
  var current = null;
  var pendingChatTopic = null;
  var params = new URLSearchParams(location.search);

  function setTab(key, opts) {
    if (key === 'skills') key = 'uploads';
    if (!TABS.some(function (t) { return t[0] === key; })) key = 'store';
    current = key;
    Array.prototype.forEach.call(tabsEl.children, function (b) { b.setAttribute('aria-selected', String(b.dataset.tab === key)); });
    var url = new URL(location.href);
    url.searchParams.set('tab', key);
    if (key !== 'wiki' || !(opts && opts.keepPage)) url.searchParams.delete('page');
    history.replaceState(null, '', url.pathname + url.search);
    put(view, []);
    var fn = { store: storeTab, library: libraryTab, prompting: promptingTab, planning: planningTab, mods: modsTab, wiki: wikiTab, uploads: uploadsTab, chat: chatTab }[key];
    fn(view, opts || {});
  }
  TABS.forEach(function (t) {
    tabsEl.appendChild(h('button', { type: 'button', role: 'tab', class: 'nc-btn', 'data-tab': t[0], 'aria-selected': 'false', onclick: function () { setTab(t[0]); } }, t[1]));
  });
  function openChatAbout(topic) { pendingChatTopic = topic; setTab('chat'); }
  function openWikiPage(name) { var url = new URL(location.href); url.searchParams.set('page', name); history.replaceState(null, '', url.pathname + url.search); setTab('wiki', { keepPage: true, page: name }); }

  /* ======================= STORE ======================= */
  function storeTab(box) {
    var data = null, section = 'all';
    async function load() {
      put(box, h('div', { class: 'panel nc-glass' }, loading('Reading the catalogue...')));
      try { data = await api('/api/store'); paint(); }
      catch (e) { put(box, errorCard('Could not read the store: ' + msgOf(e))); }
    }
    function paint() {
      var kinds = data.kinds || [];
      var total = kinds.reduce(function (n, k) { return n + ((data.catalog[k] || []).length); }, 0);
      var chips = [h('button', { type: 'button', class: 'chip', 'aria-pressed': String(section === 'all'), onclick: function () { section = 'all'; paint(); } }, 'Everything (' + total + ')')];
      kinds.forEach(function (k) {
        chips.push(h('button', { type: 'button', class: 'chip', 'aria-pressed': String(section === k), onclick: function () { section = k; paint(); } },
          ((data.labels && data.labels[k]) || k) + ' (' + ((data.catalog[k] || []).length) + ')'));
      });
      var body = [h('div', { class: 'row between' }, [h('div', { class: 'row' }, chips),
        h('div', { class: 'row' }, [btn('Refresh', load, 'sm'), btn('Publish', function () { setTab('uploads'); }, 'primary sm')])])];
      if (total === 0) body.push(h('div', { class: 'card dim', style: 'text-align:center;padding:32px' }, 'Nothing published yet. Anything added to store/ and pushed appears here for everyone who pulls.'));
      kinds.filter(function (k) { return section === 'all' || k === section; }).forEach(function (kind) {
        var items = data.catalog[kind] || [];
        if (!items.length) return;
        body.push(h('h2', { text: (data.labels && data.labels[kind]) || kind }));
        body.push(h('div', { class: 'grid three' }, items.map(function (item) { return itemCard(item, function () { itemDetail(box, item, load); }); })));
      });
      put(box, h('div', { class: 'panel nc-glass stack' }, body));
    }
    load();
  }
  function itemCard(item, onOpen) {
    var files = item.files || [];
    return h('button', { type: 'button', class: 'card click', onclick: onOpen }, [mark(item.name, 52), h('div', { style: 'min-width:0;flex:1' }, [
      h('div', { class: 'trunc', style: 'font-weight:600', text: item.title || item.name }),
      h('div', { class: 'tiny dim trunc', text: 'by ' + (item.author || 'unknown') }),
      h('div', { class: 'small dim clamp', style: 'margin-top:4px', text: item.description || 'No description.' }),
      h('div', { class: 'tiny dim', style: 'margin-top:6px', text: plural(files.length, 'file') + (item.totalBytes != null ? ' · ' + formatBytes(item.totalBytes) : '') })
    ])]);
  }
  async function itemDetail(box, item, backToList) {
    var editing = false;
    async function refreshItem() {
      try {
        var fresh = await api('/api/store');
        var found = ((fresh.catalog || {})[item.kind] || []).find(function (i) { return i.name === item.name; });
        if (found) item = found;
      } catch (e) { /* keep showing what we had */ }
      paint();
    }
    function paint() {
      var files = item.files || [];
      put(box, h('div', { class: 'panel nc-glass stack', style: 'max-width:860px' }, [
        h('div', null, btn('← Back', backToList, 'sm')),
        h('div', { class: 'row', style: 'gap:16px;align-items:flex-start' }, [mark(item.name, 88), h('div', { style: 'min-width:0' }, [
          h('h1', { style: 'font-size:22px', text: item.title || item.name }),
          h('div', { class: 'small dim', text: item.kind + '/' + item.name + ' · by ' + (item.author || 'unknown') }),
          item.updatedAt ? h('div', { class: 'tiny dim', text: 'updated ' + new Date(item.updatedAt).toLocaleString() }) : null
        ])]),
        item.kind === 'mods' ? modControl(item) : installControl(item),
        item.kind === 'automations' ? codeCard('/api/store/automations/' + enc(item.name) + '/file/automation.ts') : null,
        item.description ? h('div', { class: 'card', style: 'white-space:pre-wrap', text: item.description }) : null,
        h('div', { class: 'row' }, [btn(editing ? 'Done editing' : 'Edit this item', function () { editing = !editing; paint(); }, 'sm'),
          copyButton(item.kind, item.name),
          h('span', { class: 'tiny dim', text: 'Anyone can edit what is published here, the same rule as publishing.' })]),
        editing ? editItem(item, refreshItem) : null,
        h('h2', { text: 'Files' }),
        h('div', { class: 'stack' }, files.map(function (f) {
          return h('div', { class: 'card row', style: 'flex-wrap:nowrap' }, [
            h('div', { style: 'min-width:0;flex:1' }, [h('div', { class: 'trunc', style: 'font-weight:600', text: f.filename }),
              h('div', { class: 'tiny dim mono trunc', text: formatBytes(f.bytes) + (f.sha256 ? ' · ' + f.sha256.slice(0, 16) + '…' : '') })]),
            h('span', { class: 'pill' + (f.local ? '' : ' coral'), title: f.local ? 'Already on this device' : 'Not downloaded yet; fetched when you click', text: f.local ? 'on this device' : 'not downloaded' }),
            h('a', { class: 'nc-btn sm', href: '/api/store/' + enc(item.kind) + '/' + enc(item.name) + '/file/' + encPath(f.filename), download: f.filename.split('/').pop() }, f.local ? 'Save' : 'Download')
          ]);
        })),
        h('div', { class: 'card tiny dim', text: 'Downloading never runs anything. Read what you downloaded before you install it; that is why publishing here is open and installing is not automatic.' })
      ]));
    }
    paint();
  }
  function installControl(item) {
    var state = null, busy = false, isAuto = item.kind === 'automations';
    var box = h('div', { class: 'card row' });
    async function refresh() {
      try {
        var b = await api('/api/store/installed');
        var same = function (r) { return r.kind === item.kind && r.name === item.name; };
        state = { installed: (b.installed || []).some(same), outdated: (b.outdated || []).some(same) };
      } catch (e) { state = null; }
      paint();
    }
    async function act(path) {
      busy = true; paint();
      try {
        var kind = item.kind;
        var b = await post('/api/store/' + path, { kind: kind, name: item.name });
        if (path === 'uninstall') toast(b.removed ? 'Removed from this device' : 'It was not installed here', 'success', 'It is still published for everyone else.');
        else if (isAuto) toast('Added "' + (item.title || item.name) + '" to your automations', 'success', 'It is off until you turn it on.');
        else {
          var got = b.downloaded || [], missing = b.missing || [];
          toast('Installed ' + item.kind + '/' + item.name, 'success', (got.length ? 'Downloaded ' + plural(got.length, 'file') + '. ' : 'Everything was already here. ') +
            (missing.length ? 'Could not get: ' + missing.map(function (m) { return m.filename; }).join(', ') + '.' : ''));
        }
      } catch (e) { toast('Could not ' + path + ' it', 'error', msgOf(e)); }
      busy = false; refresh();
    }
    function paint() {
      var inst = state && state.installed, old = state && state.outdated;
      if (isAuto) {
        put(box, [h('div', { style: 'min-width:0;flex:1' }, [h('div', { style: 'font-weight:600', text: inst ? 'In your automations' : 'Not in your automations' }),
          h('div', { class: 'small dim', text: inst ? (old ? 'The published version has changed. After an update you turn it on again.' : 'Removing it stops it.') : 'Adding it runs nothing. It stays off until you turn it on.' })]),
          inst ? automationSwitch(item.name, old) : null,
          inst && old ? btn('Update', function () { act('install'); }, 'primary sm', { disabled: busy }) : null,
          btn(busy ? 'Working...' : inst ? 'Remove' : 'Add', function () { act(inst ? 'uninstall' : 'install'); }, (inst ? '' : 'primary ') + 'sm', { disabled: busy })]);
        return;
      }
      put(box, [h('div', { style: 'min-width:0;flex:1' }, [h('div', { style: 'font-weight:600', text: inst ? 'Installed on this device' : 'Not installed' }),
        h('div', { class: 'small dim', text: inst ? (old ? 'The published version has changed since you installed it.' : 'Its files are on this machine. Installing never ran anything.') : 'Installing downloads its files onto this machine. It does not run them.' })]),
        inst && old ? btn('Update', function () { act('install'); }, 'primary sm', { disabled: busy }) : null,
        btn(busy ? 'Working...' : inst ? 'Uninstall' : 'Install', function () { act(inst ? 'uninstall' : 'install'); }, (inst ? '' : 'primary ') + 'sm', { disabled: busy })]);
    }
    paint(); refresh();
    return box;
  }
  // The on/off switch of one automation in the list. Turning it on asks, because from then on it runs with the person's own rights.
  function automationSwitch(name, stale) {
    var box = h('span', { class: 'row', style: 'gap:8px' });
    async function draw() {
      var d;
      try { d = await api('/api/automations'); } catch (e) { put(box, h('span', { class: 'small dim', text: msgOf(e) })); return; }
      var a = (d.automations || []).find(function (x) { return x.name === name; });
      if (!d.on || !a) { put(box, d.on ? null : h('span', { class: 'small dim', text: 'Automations are switched off.' })); return; }
      put(box, [h('span', { class: 'pill' + (a.on ? ' green' : ''), text: a.on ? 'on' : a.changed ? 'changed, off' : 'off' }),
        // The code on this page is then not the code that would run.
        stale && !a.on ? null : btn(a.on ? 'Turn off' : 'Turn on', function () { flip(!a.on); }, (a.on ? '' : 'primary ') + 'sm')]);
    }
    async function flip(on) {
      if (on && !(await ask('Turn on "' + name + '"? It then runs by itself with your rights: it can change files, run commands and use the network. Read its code first.', 'Turn on'))) return;
      put(box, h('span', { class: 'small dim', text: 'Working...' }));
      try { await post('/api/automations', { action: on ? 'on' : 'off', name: name }); toast(name + (on ? ' is on' : ' is off'), 'success'); }
      catch (e) { toast('Could not turn it ' + (on ? 'on' : 'off'), 'error', msgOf(e)); }
      draw();
    }
    draw();
    return box;
  }
  function codeCard(url) {
    var pre = h('pre', { class: 'mono small', style: 'margin:0;white-space:pre-wrap;overflow-wrap:anywhere;max-height:420px;overflow:auto', text: 'Reading the code...' });
    fetch(url).then(function (r) { return r.ok ? r.text() : r.json().then(function (b) { throw new Error(b.error || 'HTTP ' + r.status); }); })
      .then(function (t) { pre.textContent = t; }, function (e) { pre.textContent = 'Could not read the code: ' + msgOf(e); });
    return h('div', { class: 'card stack' }, [h('h3', { text: 'What it does, as code' }), pre]);
  }
  function modControl(item) {
    var state = null, busy = false;
    var box = h('div', { class: 'card row', style: 'border-color:rgba(255,154,168,.3)' });
    async function refresh() {
      try {
        var b = await api('/api/store/mods/applied');
        var same = function (r) { return r.name === item.name; };
        state = { applied: (b.applied || []).some(same), outdated: (b.outdated || []).some(same) };
      } catch (e) { state = null; }
      paint();
    }
    async function apply() {
      var n = (item.files || []).length;
      if (!(await ask('Apply "' + (item.title || item.name) + '"? This overwrites ' + plural(n, 'file') + ' in your own working copy of the repository, at the path each one was published under. Whatever is there now is backed up first, so Revert can put it back.', 'Apply'))) return;
      busy = true; paint();
      try {
        var b = await post('/api/store/mods/' + enc(item.name) + '/apply');
        var missing = b.missing || [];
        toast('Applied "' + (item.title || item.name) + '"', 'success', (b.created || []).length + ' file(s) created, ' + (b.changed || []).length + ' overwritten. ' +
          (missing.length ? 'Could not get: ' + missing.map(function (m) { return m.filename; }).join(', ') + '.' : ''));
      } catch (e) { toast('Could not apply it', 'error', msgOf(e)); }
      busy = false; refresh();
    }
    async function revert() {
      if (!(await ask('Revert "' + (item.title || item.name) + '"? This restores what was in each file before it was applied.', 'Revert'))) return;
      busy = true; paint();
      try {
        var b = await post('/api/store/mods/' + enc(item.name) + '/revert');
        var skipped = b.skipped || [];
        toast('Reverted "' + (item.title || item.name) + '"', 'success', (b.restored || []).length + ' file(s) restored, ' + (b.removed || []).length + ' removed. ' +
          (skipped.length ? 'Left as is (changed since applying): ' + skipped.map(function (s) { return s.filename; }).join(', ') + '.' : ''));
      } catch (e) { toast('Could not revert it', 'error', msgOf(e)); }
      busy = false; refresh();
    }
    function paint() {
      var on = state && state.applied, old = state && state.outdated;
      put(box, [h('div', { style: 'min-width:0;flex:1' }, [h('div', { style: 'font-weight:600', text: on ? 'Applied to this working copy' : 'Not applied' }),
        h('div', { class: 'small dim', text: on ? (old ? 'The published mod has changed since you applied it.' : 'Its files were written to their real paths in your checkout. Revert restores what was there before.') : 'Applying overwrites real files in your working copy, at the exact path each one was published under.' })]),
        on && old ? btn('Update', apply, 'primary sm', { disabled: busy }) : null,
        btn(busy ? 'Working...' : on ? 'Revert' : 'Apply', on ? revert : apply, (on ? '' : 'primary ') + 'sm', { disabled: busy })]);
    }
    paint(); refresh();
    return box;
  }
  function editItem(item, onChanged) {
    var files = item.files || [];
    var title = input({ value: item.title || '', placeholder: 'Title', 'aria-label': 'Title' });
    var desc = area({ rows: 3, placeholder: 'What is this, and what is it for?', 'aria-label': 'Description' });
    desc.value = item.description || '';
    var fname = input({ class: 'nc-input mono', value: files[0] ? files[0].filename : '', placeholder: 'filename (type a new one to add a file)', 'aria-label': 'File name' });
    var content = area({ class: 'nc-input mono', rows: 14, 'aria-label': 'File contents', placeholder: 'File contents' });
    var chipsBox = h('div', { class: 'row' });
    var saveFileBtn = btn('Save file', function () { save([{ filename: fname.value.trim(), content: content.value }]); }, 'primary sm');
    function paintChips() {
      put(chipsBox, files.map(function (f) {
        return h('button', { type: 'button', class: 'chip mono', 'aria-pressed': String(fname.value === f.filename), onclick: function () { fname.value = f.filename; paintChips(); loadFile(f.filename); } }, f.filename);
      }));
      saveFileBtn.textContent = 'Save ' + (fname.value.trim() || 'file');
      saveFileBtn.disabled = !fname.value.trim();
    }
    async function loadFile(name) {
      if (!name) return;
      content.value = ''; content.placeholder = 'Reading...';
      try {
        var res = await fetch('/api/store/' + enc(item.kind) + '/' + enc(item.name) + '/file/' + encPath(name));
        if (!res.ok) throw new Error('HTTP ' + res.status);
        content.value = await res.text();
      } catch (e) { toast('Could not read ' + name, 'error', msgOf(e)); }
      content.placeholder = 'File contents';
    }
    async function save(list) {
      try {
        var b = await post('/api/store', { kind: item.kind, name: item.name, title: title.value, description: desc.value, files: list });
        reportSync(b.sync, list.length ? 'Saved ' + list[0].filename : 'Saved the description');
        await onChanged();
      } catch (e) { toast('Could not save it', 'error', msgOf(e)); }
    }
    fname.addEventListener('input', paintChips);
    paintChips();
    if (files[0]) loadFile(files[0].filename);
    return h('div', { class: 'card stack' }, [
      h('h3', { text: 'Title and description' }), title, desc, h('div', null, btn('Save description', function () { save([]); }, 'sm')),
      h('h3', { text: 'Files', style: 'margin-top:8px' }), chipsBox, fname, content, h('div', null, saveFileBtn),
      h('p', { class: 'tiny dim', text: 'Saving a filename that is not in the list adds it. Publishing is open here, so an edit reaches everyone who pulls, the same as a new upload.' })
    ]);
  }

  /* ======================= PRIVATE LIBRARY ======================= */
  var LIB = '/api/private-library';
  var KEEP_HINT = 'Keeps it in your private library on this computer. Nothing is published until you publish it from there.';
  var MAX_LIBRARY_FILE = 8 * 1024 * 1024;

  // Saves into the library and says so; false when it did not happen. "create" asks before replacing.
  async function keepPrivate(item) {
    try { await post(LIB, item); }
    catch (e) {
      if (e.code !== 'exists') { toast('Could not keep it', 'error', msgOf(e)); return false; }
      if (!(await ask(msgOf(e) + ' Replace it with this one?', 'Replace'))) return false;
      try { await post(LIB, Object.assign({}, item, { create: false })); }
      catch (again) { toast('Could not keep it', 'error', msgOf(again)); return false; }
    }
    toast('Kept "' + (item.title || item.name) + '" in your private library', 'success', 'Only on this computer. Publish it from there when you are ready.');
    return true;
  }
  function copyButton(kind, name) {
    var b = btn('Keep a private copy', async function () {
      b.disabled = true;
      try { await post(LIB + '/copy', { kind: kind, name: name }); toast('Copied to your private library', 'success', 'Change it there without touching the published one.'); }
      catch (e) { toast('Could not copy it', 'error', msgOf(e)); }
      b.disabled = false;
    }, 'sm', { title: KEEP_HINT });
    return b;
  }
  async function fileForLibrary(file, prefix) {
    if (file.size > MAX_LIBRARY_FILE) throw new Error('"' + file.name + '" is over the 8 MB limit for one file.');
    var bytes = new Uint8Array(await file.arrayBuffer()), parts = [];
    for (var i = 0; i < bytes.length; i += 32768) parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 32768)));
    // Names the library accepts: letters, digits, dot, dash and underscore.
    var clean = file.name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[.-]+/, '') || 'file';
    return { filename: (prefix || '') + clean, content: btoa(parts.join('')), encoding: 'base64' };
  }

  function libraryTab(box) {
    var shelf = null, section = 'all', creating = false;
    function urlOf(item) { return LIB + '/' + enc(item.kind) + '/' + enc(item.name); }
    function labelOf(kind) { return (shelf.labels && shelf.labels[kind]) || kind; }
    async function load() {
      put(box, h('div', { class: 'panel nc-glass' }, loading('Opening your private library...')));
      try { shelf = await api(LIB); paint(); }
      catch (e) { put(box, errorCard('Could not open the private library: ' + msgOf(e))); }
    }
    function pills(item) {
      var p = item.published, out = [];
      if (!p) out.push(h('span', { class: 'pill', text: 'private' }));
      else {
        out.push(h('span', { class: 'pill green', title: 'Published ' + new Date(p.at).toLocaleString(), text: p.pushed ? 'published' : 'published on this computer only' }));
        if (p.changedSince) out.push(h('span', { class: 'pill coral', text: 'changed since' }));
      }
      if (item.use && item.use.active) out.push(h('span', { class: 'pill coral', text: item.use.outdated ? 'in use, older version' : 'in use' }));
      return h('span', { class: 'row', style: 'gap:4px' }, out);
    }
    function paint() {
      var items = shelf.items || [];
      var chip = function (key, label) { return h('button', { type: 'button', class: 'chip', 'aria-pressed': String(section === key), onclick: function () { section = key; paint(); } }, label); };
      var chips = [chip('all', 'Everything (' + items.length + ')')].concat(shelf.kinds.map(function (k) {
        var n = items.filter(function (i) { return i.kind === k; }).length;
        return n ? chip(k, labelOf(k) + ' (' + n + ')') : null;
      }));
      var body = [
        h('p', { class: 'intro' }, ['Your own version of the Store. Anything it can hold can be kept here first: only you see it, you can use it on this computer, and it becomes public only when you press Publish. Kept in ', h('span', { class: 'mono small', text: shelf.dir }), ', outside the repository.']),
        h('div', { class: 'row between' }, [h('div', { class: 'row' }, chips), h('div', { class: 'row' }, [btn('Refresh', load, 'sm'), btn(creating ? 'Close' : '+ New private item', function () { creating = !creating; paint(); }, 'primary sm', { 'aria-expanded': String(creating) })])]),
        creating ? newItem() : null
      ];
      if (!items.length && !creating) body.push(h('div', { class: 'card dim', style: 'text-align:center;padding:32px', text: 'Nothing here yet. Make a new item, or press "Keep private" where you would normally publish.' }));
      shelf.kinds.filter(function (k) { return section === 'all' || section === k; }).forEach(function (kind) {
        var list = items.filter(function (i) { return i.kind === kind; });
        if (!list.length) return;
        body.push(h('h2', { text: labelOf(kind) }));
        body.push(h('div', { class: 'grid three' }, list.map(function (item) {
          return h('button', { type: 'button', class: 'card click', onclick: function () { detail(item); } }, [mark(item.name, 52), h('div', { style: 'min-width:0;flex:1' }, [
            h('div', { class: 'trunc', style: 'font-weight:600', text: item.title || item.publicName }),
            h('div', { class: 'small dim clamp', style: 'margin:4px 0 6px', text: item.description || 'No description.' }), pills(item)])]);
        })));
      });
      put(box, h('div', { class: 'panel nc-glass stack' }, body));
    }

    var KIND_HELP = {
      'net-skills': 'Files for neurons that join the network, usually a .skill.json.', mods: 'Each file is named by the path it should replace, like interface/platform/store-page.ts.',
      automations: 'A small TypeScript program that runs by itself when something happens. The name is small letters, digits and dashes.',
      plugins: 'Plugin or tool source files.', apps: 'A program for this app, with its app.json.', binaries: 'Compiled or quantized skills.', source: 'Source code.', files: 'Any files at all.',
      packages: 'Each file goes in a slot, like plugin/main.ts, sourceSkill/…, binarySkill/…, algorithm/…, rsiTest/… or extra-files/….'
    };
    function newItem() {
      var wrap = h('div', { class: 'card stack' });
      var kind = section === 'all' ? 'files' : section;
      var name = input({ placeholder: 'my-new-thing' }), title = input({ placeholder: 'Title' }), desc = area({ rows: 2, placeholder: 'What is this, and what is it for?' });
      var page = area({ class: 'nc-input mono', rows: 14, placeholder: 'Write the page in Markdown.' });
      var fname = input({ class: 'nc-input mono', placeholder: 'notes.md' }), ftext = area({ class: 'nc-input mono', rows: 8, placeholder: 'File contents' });
      var picker = h('input', { type: 'file', multiple: true });
      var slot = h('select', { class: 'nc-input' }, SLOTS.map(function (s) { return h('option', { value: s.key, text: s.label }); }).concat(h('option', { value: 'extra-files', text: 'Extra files' })));
      async function save() {
        var n = name.value.trim();
        if (!n) { toast('Give it a name.', 'error'); return; }
        var files = [], prefix = kind === 'packages' ? slot.value + '/' : '';
        try {
          if (kind === 'wiki') { if (page.value.trim()) files.push({ filename: 'page.md', content: page.value }); }
          else if (kind === 'automations') { if (ftext.value.trim()) files.push({ filename: 'automation.ts', content: ftext.value }); }
          else {
            for (var i = 0; i < picker.files.length; i++) files.push(await fileForLibrary(picker.files[i], prefix));
            if (fname.value.trim()) files.push({ filename: prefix + fname.value.trim(), content: ftext.value });
          }
        } catch (e) { toast('Could not read the files', 'error', msgOf(e)); return; }
        if (!files.length) { toast(kind === 'wiki' ? 'Write the page first.' : kind === 'automations' ? 'Write the code first.' : 'Choose or write at least one file.', 'error'); return; }
        if (kind === 'packages' && slot.value !== 'extra-files' && files.length > 1) { toast('That slot holds one file. Use "Extra files" for several.', 'error'); return; }
        if (await keepPrivate({ kind: kind, name: n, title: title.value.trim() || n, description: desc.value.trim(), files: files, create: true })) { creating = false; load(); }
      }
      function paintForm() {
        var chips = h('div', { class: 'row' }, shelf.kinds.map(function (k) { return h('button', { type: 'button', class: 'chip', 'aria-pressed': String(kind === k), onclick: function () { kind = k; paintForm(); } }, labelOf(k)); }));
        if (kind === 'prompting') { put(wrap, [chips, promptingForm(null, function () { creating = false; load(); }, function () { creating = false; paint(); }, { library: true })]); return; }
        put(wrap, [chips, KIND_HELP[kind] ? h('p', { class: 'small dim', style: 'margin:0', text: KIND_HELP[kind] }) : null,
          h('div', { class: 'grid two' }, [field('Name', name, 'lib-name'), field('Title', title, 'lib-title')]),
          kind === 'wiki' ? field('Page (Markdown)', page, 'lib-page') : kind === 'automations' ? [field('Description', desc, 'lib-desc'), field('Code (TypeScript)', ftext, 'lib-ftext')] : [
            field('Description', desc, 'lib-desc'),
            kind === 'packages' ? field('Slot', slot, 'lib-slot') : null,
            field('Choose files', picker, 'lib-files'),
            field(kind === 'mods' ? 'Or write one: its path' : 'Or write one: file name', fname, 'lib-fname'), field('Contents', ftext, 'lib-ftext')],
          h('div', { class: 'row' }, [btn('Keep private', save, 'primary sm'), btn('Cancel', function () { creating = false; paint(); }, 'sm')])]);
      }
      paintForm();
      return wrap;
    }

    function detail(item) {
      var editing = false, busy = '';
      async function run(label, fn) {
        if (busy) return;
        busy = label; paintItem();
        try { await fn(); } catch (e) { toast('Could not do that', 'error', msgOf(e)); }
        busy = ''; paintItem();
      }
      function use() {
        var isMod = item.kind === 'mods';
        run('use', async function () {
          if (isMod && !(await ask('Apply "' + item.title + '" here? This overwrites ' + plural(item.files.length, 'file') + ' in your own working copy. What is there now is backed up, so it can be put back.', 'Apply'))) return;
          var r = await post(urlOf(item) + '/use'); item = r.item;
          toast('Using "' + item.title + '" on this computer', 'success', r.missing && r.missing.length ? 'Missing: ' + r.missing.join(', ') : 'Still private.');
        });
      }
      function stop() {
        run('use', async function () {
          var r = await post(urlOf(item) + '/stop'); item = r.item;
          toast('Stopped using it', 'success', r.skipped && r.skipped.length ? 'Left as is (changed since): ' + r.skipped.join(', ') : 'It is still in your private library.');
        });
      }
      function publish() {
        run('publish', async function () {
          var again = !!item.published;
          var what = item.kind === 'wiki' ? 'the page' : 'its ' + plural(item.files.length, 'file');
          if (!(await ask((again ? 'Publish the changes to "' : 'Publish "') + (item.title || item.publicName) + '"? ' + (again ? 'The published version is updated for everyone.' : 'This puts ' + what + ' in the Store for everyone. Copies people take cannot be taken back.'), 'Publish'))) return;
          var send = function (overwrite) { return post(urlOf(item) + '/publish', { confirm: true, overwrite: overwrite }); }, r;
          try { r = await send(false); }
          catch (e) {
            if (e.code !== 'exists') throw e;
            if (!(await ask(msgOf(e) + ' Publishing would change that one. Go ahead?', 'Publish over it'))) return;
            r = await send(true);
          }
          item = r.item;
          reportSync(r.sync, '"' + (item.title || item.publicName) + '" published');
          if (r.stillPublished && r.stillPublished.length) toast('Some removed files are still published', 'warning', r.stillPublished.join(', '));
        });
      }
      function remove() {
        run('delete', async function () {
          if (!(await ask('Delete "' + (item.title || item.publicName) + '" from your private library? This cannot be undone.' + (item.use && item.use.active ? ' It also stops being used here.' : '') + (item.published ? ' The published version stays in the Store.' : ''), 'Delete'))) return;
          await api(urlOf(item), { method: 'DELETE' });
          toast('Deleted it from your private library', 'success');
          load(); item = null;
        });
      }
      function useCard() {
        if (!item.use) return null;
        var on = item.use.active, mod = item.kind === 'mods', auto = item.kind === 'automations';
        return h('div', { class: 'card row' }, [h('div', { style: 'min-width:0;flex:1' }, [h('div', { style: 'font-weight:600', text: on ? 'In use on this computer' : 'Not in use' }),
          h('div', { class: 'small dim', text: on ? (item.use.outdated ? 'You changed it since. Update to use the new version.' : 'Using it does not publish it.') : mod ? 'Applying it changes real files in your working copy. It can be put back.' : auto ? 'Adds it to your automations, off until you turn it on.' : 'Use it here without publishing it.' })]),
          on && auto ? automationSwitch(item.name, item.use.outdated) : null,
          on && item.use.outdated ? btn('Update', use, 'primary sm', { disabled: !!busy || editing }) : null,
          btn(busy === 'use' ? 'Working...' : on ? (mod ? 'Revert' : 'Stop using') : (mod ? 'Apply here' : 'Use here'), on ? stop : use, 'sm', { disabled: !!busy || editing })]);
      }
      function publishCard() {
        var p = item.published;
        var head = !p ? 'Private' : !p.pushed ? 'Published on this computer only' : p.changedSince ? 'Published, with changes you have not published' : 'Published';
        var note = !p ? 'Only you can see this.' : !p.pushed ? (p.reason || 'It has not reached anyone else yet.') : 'Last published ' + new Date(p.at).toLocaleString() + '.';
        return h('div', { class: 'card row' }, [h('div', { style: 'min-width:0;flex:1' }, [h('div', { style: 'font-weight:600', text: head }), h('div', { class: 'small dim', text: note })]),
          !p || p.changedSince || !p.pushed ? btn(busy === 'publish' ? 'Publishing...' : !p ? 'Publish' : p.changedSince ? 'Publish changes' : 'Try again', publish, 'primary sm', { disabled: !!busy || editing, title: editing ? 'Finish editing first' : null }) : null]);
      }
      function paintItem() {
        if (!item) return;
        put(box, h('div', { class: 'panel nc-glass stack', style: 'max-width:860px' }, [
          h('div', null, btn('← Back', load, 'sm')),
          h('div', { class: 'row', style: 'gap:16px;align-items:flex-start' }, [mark(item.name, 72), h('div', { style: 'min-width:0' }, [
            h('h1', { style: 'font-size:22px', text: item.title || item.publicName }),
            h('div', { class: 'small dim', text: labelOf(item.kind) + ' · ' + item.publicName }),
            h('div', { class: 'tiny dim', text: 'changed ' + new Date(item.updatedAt).toLocaleString() })])]),
          publishCard(), useCard(),
          item.description ? h('div', { class: 'card', style: 'white-space:pre-wrap', text: item.description }) : null,
          h('div', { class: 'row' }, [btn(editing ? 'Done editing' : 'Edit', function () { editing = !editing; paintItem(); }, 'sm', { disabled: !!busy }), btn('Delete', remove, 'sm danger', { disabled: !!busy })]),
          editing ? editor() : null,
          item.kind === 'wiki' && !editing ? pageView() : null,
          item.kind === 'automations' && !editing ? codeCard(urlOf(item) + '/file/automation.ts') : null,
          h('h2', { text: 'Files' }),
          h('div', { class: 'stack' }, item.files.map(function (f) {
            return h('div', { class: 'card row', style: 'flex-wrap:nowrap' }, [
              h('div', { style: 'min-width:0;flex:1' }, [h('div', { class: 'trunc', style: 'font-weight:600', text: f.filename }), h('div', { class: 'tiny dim', text: formatBytes(f.bytes) })]),
              h('a', { class: 'nc-btn sm', href: urlOf(item) + '/file/' + encPath(f.filename), download: f.filename.split('/').pop() }, 'Save'),
              item.files.length > 1 && !editing ? iconBtn('✕', 'Remove ' + f.filename, function () {
                run('file', async function () {
                  if (!(await ask('Remove "' + f.filename + '"? This cannot be undone.', 'Remove'))) return;
                  item = await post(LIB, { kind: item.kind, name: item.name, files: [], remove: [f.filename] });
                });
              }, 'danger') : null]);
          }))
        ]));
      }
      async function readText(filename) {
        var res = await fetch(urlOf(item) + '/file/' + encPath(filename));
        if (!res.ok) throw new Error('HTTP ' + res.status);
        // fatal: a binary file must not be opened as text and saved back broken.
        return new TextDecoder('utf-8', { fatal: true }).decode(await res.arrayBuffer());
      }
      function pageView() {
        var wrap = h('div', { class: 'card' }, loading('Reading the page...'));
        readText('page.md').then(function (text) { put(wrap, renderMarkdown(text, function (t) { openWikiPage(t); })); }).catch(function (e) { put(wrap, errorCard('Could not read the page: ' + msgOf(e))); });
        return wrap;
      }
      function editor() {
        var wrap = h('div', { class: 'card stack' }, loading('Reading...'));
        if (item.kind === 'prompting') {
          readText('skill.json').then(function (text) {
            put(wrap, promptingForm(JSON.parse(text), async function () { item = await api(urlOf(item)); editing = false; paintItem(); }, function () { editing = false; paintItem(); }, { library: true }));
          }).catch(function (e) { put(wrap, errorCard('Could not read the skill: ' + msgOf(e))); });
          return wrap;
        }
        var wiki = item.kind === 'wiki';
        var title = input({ value: item.title || '', 'aria-label': 'Title' }), desc = area({ rows: 3, 'aria-label': 'Description', placeholder: 'What is this, and what is it for?' });
        desc.value = item.description || '';
        var fname = input({ class: 'nc-input mono', 'aria-label': 'File name', placeholder: 'filename (a new one adds a file)' });
        var content = area({ class: 'nc-input mono', rows: 14, 'aria-label': 'File contents' });
        var picker = h('input', { type: 'file', multiple: true });
        var chips = h('div', { class: 'row' }), readable = true;
        var saveBtn = btn('Save file', function () { save([{ filename: fname.value.trim(), content: content.value }]); }, 'primary sm');
        function gate() { saveBtn.disabled = !readable || !fname.value.trim(); content.disabled = !readable; }
        async function open(filename) {
          fname.value = filename; content.value = ''; readable = false; gate(); paintChips();
          content.placeholder = 'Reading...';
          try { var text = await readText(filename); if (fname.value !== filename) return; content.value = text; readable = true; content.placeholder = ''; }
          catch (e) { content.placeholder = 'This file is not text, so it cannot be edited here. Replace it with "Add files".'; }
          gate();
        }
        function paintChips() {
          put(chips, item.files.map(function (f) { return h('button', { type: 'button', class: 'chip mono', 'aria-pressed': String(fname.value === f.filename), onclick: function () { open(f.filename); } }, f.filename); }));
        }
        fname.addEventListener('input', function () { readable = true; gate(); paintChips(); });
        async function save(files) {
          try {
            item = await post(LIB, { kind: item.kind, name: item.name, title: title.value.trim() || item.publicName, description: desc.value, files: files });
            toast('Saved privately', 'success');
            if (wiki) { editing = false; paintItem(); } else paintChips();
          } catch (e) { toast('Could not save it', 'error', msgOf(e)); }
        }
        async function addFiles() {
          var prefix = item.kind === 'packages' ? 'extra-files/' : '', files = [];
          try { for (var i = 0; i < picker.files.length; i++) files.push(await fileForLibrary(picker.files[i], prefix)); }
          catch (e) { toast('Could not read the files', 'error', msgOf(e)); return; }
          if (files.length) { await save(files); picker.value = ''; }
        }
        if (item.files[0]) open(item.files[0].filename);
        put(wrap, wiki ? [title, content, h('div', null, saveBtn)] : [
          h('h3', { text: 'Title and description' }), title, desc, h('div', null, btn('Save description', function () { save([]); }, 'sm')),
          h('h3', { text: 'Files' }), chips, fname, content, h('div', null, saveBtn),
          field(item.kind === 'packages' ? 'Add extra files' : 'Add files', picker, 'lib-add'), h('div', null, btn('Add files', addFiles, 'sm'))]);
        if (wiki) saveBtn.textContent = 'Save';
        return wrap;
      }
      paintItem();
    }
    load();
  }

  /* ======================= PROMPTING SKILLS ======================= */
  var CATEGORY_BLURB = {
    perception: 'What information to collect: the input to a loop iteration.',
    cognitive: 'What to think about what was found: the strategy.',
    action: 'How to move in the world: the output.'
  };
  function promptingTab(box) {
    var data = null, editing = null;
    async function load() {
      put(box, h('div', { class: 'panel nc-glass' }, loading('Reading the active skills...')));
      try { data = await api('/api/prompting-skills'); paint(); }
      catch (e) { put(box, errorCard('Could not read the prompting skills: ' + msgOf(e))); }
    }
    async function remove(name) {
      try {
        var b = await api('/api/prompting-skills/' + enc(name), { method: 'DELETE' });
        toast(b.restoredBuiltIn ? 'Removed "' + name + '"; the built-in is back' : 'Removed "' + name + '"', 'success');
        load();
      } catch (e) { toast('Could not remove it', 'error', msgOf(e)); }
    }
    function paint() {
      var installed = {};
      (data.installed || []).forEach(function (s) { installed[s.name] = true; });
      var body = [h('div', { class: 'row between' }, [h('p', { class: 'intro', text: 'The modular functions the agent calls inside its own perceive → think → act loop. They run on every message a skill claims. Publishing one shares it with everyone who pulls; installing one changes how this machine\'s agent behaves.' }), btn('Refresh', load, 'sm')])];
      (data.categories || []).forEach(function (cat) {
        var skills = (data.active || []).filter(function (s) { return s.category === cat; });
        body.push(h('h2', { text: cat + ' (' + skills.length + ')' }));
        body.push(h('p', { class: 'small dim', text: CATEGORY_BLURB[cat] || '' }));
        if (!skills.length) body.push(h('div', { class: 'card small dim', text: 'Nothing here; this step of the loop does nothing until a skill is installed.' }));
        body.push(h('div', { class: 'grid two' }, skills.map(function (s) {
          var mine = !!installed[s.name], when = s.when || [];
          var prompts = [];
          if (s.query) prompts.push(h('div', { class: 'tiny mono' }, [h('span', { class: 'dim', text: 'query: ' }), s.query]));
          if (s.input) prompts.push(h('div', { class: 'tiny mono' }, [h('span', { class: 'dim', text: 'input: ' }), s.input]));
          if (s.expect) prompts.push(h('div', { class: 'tiny mono' }, [h('span', { class: 'dim', text: 'expect: ' }), s.expect]));
          return h('div', { class: 'card stack', style: 'gap:6px' }, [
            h('div', { class: 'row between', style: 'flex-wrap:nowrap' }, [h('div', { style: 'min-width:0' }, [h('div', { style: 'font-weight:600', text: s.title || s.name }),
              h('div', { class: 'tiny dim mono trunc', text: s.name + ' · by ' + (s.author || 'unknown') })]),
              h('span', { class: 'pill' + (mine ? ' coral' : ''), title: mine ? 'Installed on this device' : 'Ships with the app', text: mine ? 'installed' : 'built in' })]),
            s.description ? h('div', { class: 'small dim', text: s.description }) : null,
            h('div', { class: 'row tiny' }, [h('span', { class: 'pill mono', text: s.source || s.strategy || s.plugin || '' }), h('span', { class: 'dim', text: 'priority ' + s.priority })]),
            h('div', { class: 'tiny dim', text: when.length ? 'runs when the message mentions: ' + when.slice(0, 8).join(', ') + (when.length > 8 ? '…' : '') : 'runs on every message' }),
            prompts.length ? h('div', { class: 'card', style: 'padding:8px 12px;border-radius:16px' }, prompts) : null,
            h('div', { class: 'row' }, [btn('Edit', function () { editing = s; paint(); box.querySelector('#ps-form').scrollIntoView({ behavior: 'smooth' }); }, 'sm'),
              mine ? btn('Remove', function () { remove(s.name); }, 'sm danger') : null])
          ]);
        })));
      });
      body.push(publishedPrompting(load));
      body.push(h('div', { id: 'ps-form' }, promptingForm(editing, function () { editing = null; load(); }, function () { editing = null; paint(); })));
      put(box, h('div', { class: 'panel nc-glass stack' }, body));
    }
    load();
  }
  function publishedPrompting(onChanged) {
    var wrap = h('div');
    api('/api/store').then(function (data) {
      var items = (data.catalog && data.catalog.prompting) || [];
      if (!items.length) return;
      put(wrap, [h('h2', { text: 'Published by others (' + items.length + ')' }), h('div', { class: 'grid two' }, items.map(function (item) {
        var b = btn('Install', async function () {
          b.disabled = true; b.textContent = 'Installing...';
          try { await post('/api/prompting-skills/install', { name: item.name }); toast('Installed "' + item.name + '"', 'success', 'The agent uses it from the next message on.'); onChanged(); }
          catch (e) { toast('Could not install it', 'error', msgOf(e)); b.disabled = false; b.textContent = 'Install'; }
        }, 'sm');
        return h('div', { class: 'card row', style: 'flex-wrap:nowrap;align-items:flex-start' }, [mark(item.name, 44), h('div', { style: 'min-width:0;flex:1' }, [
          h('div', { class: 'trunc', style: 'font-weight:600', text: item.title || item.name }), h('div', { class: 'tiny dim', text: 'by ' + (item.author || 'unknown') }),
          h('div', { class: 'small dim clamp', text: item.description || '' }), h('div', { style: 'margin-top:6px' }, b)])]);
      }))]);
    }).catch(function () { /* the published list is a convenience; never take the tab down */ });
    return wrap;
  }
  function promptingForm(initial, onPublished, onCancel, opts) {
    var library = !!(opts && opts.library);
    var editing = !!initial, open = editing || library;
    var wrap = h('div');
    var cat = (initial && initial.category) || 'perception';
    var target = (initial && (initial.source || initial.strategy || initial.plugin)) || 'memory';
    var f = {
      name: input({ value: initial ? initial.name : '', placeholder: 'check-the-news', disabled: editing }),
      author: input({ value: initial ? initial.author || '' : '', placeholder: 'you' }),
      title: input({ value: initial ? initial.title || '' : '', placeholder: 'Check the news first' }),
      desc: input({ value: initial ? initial.description || '' : '', placeholder: 'Why someone would install this' }),
      when: input({ value: initial ? (initial.when || []).join(', ') : '', placeholder: 'news, headline, today' }),
      query: area({ rows: 2, placeholder: 'What did {goal} say about this, in the last day?' }),
      inp: area({ rows: 2, placeholder: 'search for {goal}' }),
      expect: input({ value: initial ? initial.expect || '' : '', placeholder: 'a list of results' })
    };
    f.query.value = (initial && initial.query) || '';
    f.inp.value = (initial && initial.input) || '';
    function targets() { return cat === 'perception' ? ['memory', 'wiki', 'store', 'chats', 'web'] : cat === 'cognitive' ? ['decompose', 'recall-lessons', 'compare-options', 'plan-next-step'] : ['tools', 'terminal', 'file-system', 'research']; }
    function build() {
      var name = f.name.value.trim();
      if (!name) { toast('Give the skill a name.', 'error'); return null; }
      var skill = { name: name, category: cat, title: f.title.value.trim() || name, description: f.desc.value.trim(), author: f.author.value.trim() || 'anonymous',
        when: f.when.value.split(',').map(function (w) { return w.trim(); }).filter(Boolean), priority: (initial && initial.priority) || 50 };
      if (cat === 'perception') { skill.source = target; if (f.query.value.trim()) skill.query = f.query.value.trim(); }
      else if (cat === 'cognitive') skill.strategy = target;
      else { skill.plugin = target; if (f.inp.value.trim()) skill.input = f.inp.value.trim(); if (f.expect.value.trim()) skill.expect = f.expect.value.trim(); }
      return skill;
    }
    async function keep() {
      var skill = build(); if (!skill) return;
      var ok = await keepPrivate({ kind: 'prompting', name: skill.name, files: [{ filename: 'skill.json', content: JSON.stringify(skill) }], create: !(opts && opts.library && editing) });
      if (ok) onPublished();
    }
    async function publish(alsoInstall) {
      var skill = build(); if (!skill) return;
      var name = skill.name;
      try {
        var b = await post('/api/prompting-skills/publish', skill);
        reportSync(b.sync, editing ? 'Prompting skill "' + name + '" updated' : 'Prompting skill "' + name + '" published');
        if (alsoInstall) {
          try { await post('/api/prompting-skills/install', skill); toast('Installed "' + name + '" on this device', 'success'); }
          catch (e) { toast('Published, but could not install here', 'error', msgOf(e)); }
        }
        onPublished();
      } catch (e) { toast('Could not publish it', 'error', msgOf(e)); }
    }
    function paint() {
      if (!open) { put(wrap, btn('+ Write and publish a prompting skill', function () { open = true; paint(); }, 'sm')); return; }
      var catChips = ['perception', 'cognitive', 'action'].map(function (c) {
        return h('button', { type: 'button', class: 'chip', 'aria-pressed': String(cat === c), disabled: editing, title: editing ? 'The category is fixed while editing' : null,
          onclick: function () { cat = c; target = targets()[0]; paint(); } }, c);
      });
      var tChips = targets().map(function (t) { return h('button', { type: 'button', class: 'chip mono', 'aria-pressed': String(target === t), onclick: function () { target = t; paint(); } }, t); });
      put(wrap, h('div', { class: 'card stack' }, [
        h('div', { class: 'row between' }, [h('h3', { text: editing ? 'Editing "' + (initial.title || initial.name) + '"' : 'New prompting skill' }),
          iconBtn('✕', 'Close', function () { open = false; if (onCancel && (editing || library)) onCancel(); else paint(); })]),
        h('div', { class: 'row' }, catChips),
        h('div', { class: 'grid two' }, [field('Name', f.name), field('Author', f.author)]),
        field('Title', f.title), field('What it does', f.desc),
        h('div', null, [h('label', { class: 'lbl', text: cat === 'perception' ? 'Where to look' : cat === 'cognitive' ? 'Strategy' : 'Which plugin to call' }), h('div', { class: 'row' }, tChips)]),
        cat === 'perception' ? field('Query: what to ask for. {goal} and {observation} are filled in. Blank means {goal}.', f.query) : null,
        cat === 'action' ? field('Input: what to send the plugin. {goal} and {observation} are filled in.', f.inp) : null,
        cat === 'action' ? field('Expect: what the plugin should produce, so the observe step can compare.', f.expect) : null,
        field('Trigger words, comma separated (blank = every message)', f.when),
        library ? h('div', { class: 'row' }, [btn(editing ? 'Save' : 'Keep private', keep, 'primary sm'), btn('Cancel', function () { onCancel && onCancel(); }, 'sm')]) : h('div', { class: 'row' }, [btn(editing ? 'Save and install here' : 'Publish and install here', function () { publish(true); }, 'primary sm'),
          btn(editing ? 'Save (publish only)' : 'Publish only', function () { publish(false); }, 'sm'),
          btn('Keep private', keep, 'sm', { title: KEEP_HINT }),
          editing ? btn('Cancel', function () { onCancel && onCancel(); }, 'sm') : null]),
        h('p', { class: 'tiny dim', text: library ? KEEP_HINT : editing ? 'Saving republishes under the same name: everyone who pulls gets the update, and installing here changes how this machine\'s agent behaves right away.' : 'Publishing shares it with everyone who pulls the repository. Installing changes how this machine\'s agent behaves. They are deliberately separate.' })
      ]));
    }
    paint();
    return wrap;
  }

  /* ======================= PLANNING ======================= */
  // The old page's planner was a canned demo. This one asks the AI for real.
  var GOALS_KEY = 'neuroclaw_planning_goals';
  function planningTab(box) {
    var goals;
    try { goals = JSON.parse(localStorage.getItem(GOALS_KEY) || '[]'); } catch (e) { goals = []; }
    if (!Array.isArray(goals)) goals = [];
    var selected = null, planning = false, plan = null, raw = '', failed = '';
    function save() { localStorage.setItem(GOALS_KEY, JSON.stringify(goals.slice(0, 50))); }
    function parseSteps(text) {
      var steps = String(text || '').split('\n').map(function (l) { return l.trim(); })
        .filter(function (l) { return /^(\d+[.)]|[-*•])\s+/.test(l); })
        .map(function (l) { return l.replace(/^(\d+[.)]|[-*•])\s+/, '').replace(/\*\*/g, ''); });
      return steps;
    }
    async function decompose(goal) {
      selected = goal; planning = true; plan = null; raw = ''; failed = ''; paint();
      try {
        var b = await post('/api/chat', { message: 'Break this goal into a short numbered list of concrete steps, one per line, nothing else.\nGoal: ' + goal.title + (goal.desc ? '\nDetails: ' + goal.desc : '') });
        raw = String(b.response || '');
        plan = parseSteps(raw);
        goal.plan = plan.length ? plan : null; goal.raw = raw; save();
      } catch (e) { failed = msgOf(e); }
      planning = false; paint();
    }
    var t = input({ placeholder: 'A goal, e.g. Learn to answer questions about my notes', 'aria-label': 'New goal' });
    var d = input({ placeholder: 'Details (optional)', 'aria-label': 'Goal details' });
    function addGoal() {
      var title = t.value.trim(); if (!title) return;
      goals.unshift({ id: String(Date.now()), title: title, desc: d.value.trim() }); save();
      t.value = ''; d.value = ''; paint();
    }
    t.addEventListener('keydown', function (e) { if (e.key === 'Enter') addGoal(); });
    function paint() {
      var list = goals.map(function (g) {
        var on = selected && selected.id === g.id;
        return h('div', { class: 'side-row' + (on ? ' active' : '') }, [
          h('button', { type: 'button', class: 'side-link', 'aria-pressed': String(!!on), disabled: planning, onclick: function () { selected = g; plan = g.plan || null; raw = g.raw || ''; failed = ''; paint(); } },
            [h('div', { class: 'trunc', text: g.title }), g.desc ? h('div', { class: 'tiny dim trunc', text: g.desc }) : null]),
          h('span', { class: 'tools' }, iconBtn('✕', 'Delete goal ' + g.title, function () { goals = goals.filter(function (x) { return x.id !== g.id; }); if (on) selected = null; save(); paint(); }, 'danger'))
        ]);
      });
      var right;
      if (!selected) right = h('div', { class: 'card dim', style: 'text-align:center;padding:36px' }, [h('h3', { text: 'No goal selected' }), h('p', { class: 'small', text: 'Add a goal on the left, then pick it to have the AI break it into steps.' })]);
      else {
        var copy = btn('Copy plan', async function () {
          try { await navigator.clipboard.writeText((plan || []).map(function (s, i) { return (i + 1) + '. ' + s; }).join('\n')); copy.textContent = 'Copied'; setTimeout(function () { copy.textContent = 'Copy plan'; }, 2000); }
          catch (e) { toast('Could not copy', 'error', msgOf(e)); }
        }, 'sm');
        right = h('div', { class: 'card stack' }, [
          h('div', { class: 'row between' }, [h('h3', { text: selected.title }), btn(planning ? 'Planning...' : (plan ? 'Plan again' : 'Break into steps'), function () { decompose(selected); }, 'primary sm', { disabled: planning })]),
          selected.desc ? h('div', { class: 'small dim', text: selected.desc }) : null,
          planning ? h('p', { class: 'small dim', role: 'status', text: 'The AI is breaking the goal down...' }) : null,
          failed ? h('p', { class: 'small err', role: 'alert', text: 'Could not plan: ' + failed }) : null,
          plan && plan.length ? h('div', { class: 'stack', role: 'log' }, [h('div', { class: 'row between' }, [h('span', { class: 'small ok', text: 'Steps' }), copy]),
            h('ol', { class: 'md', style: 'margin:0' }, plan.map(function (s) { return h('li', { text: s }); }))]) : null,
          !planning && raw && (!plan || !plan.length) ? h('div', { class: 'stack' }, [h('span', { class: 'small dim', text: 'The AI answered without a numbered list:' }), h('div', { class: 'bubble', text: raw })]) : null
        ]);
      }
      put(box, h('div', { class: 'panel nc-glass stack' }, [
        h('p', { class: 'intro', text: 'Write down goals and have the AI break each one into steps. Goals and their last plan are kept on this device.' }),
        h('div', { class: 'wiki' }, [h('div', { class: 'side nc-glass stack' }, [t, d, btn('Add goal', addGoal, 'primary sm'), goals.length ? h('div', null, list) : h('p', { class: 'small dim', text: 'No goals yet.' })]), right])
      ]));
    }
    paint();
  }

  /* ======================= MODS ======================= */
  function modsTab(box) {
    async function load() {
      put(box, h('div', { class: 'panel nc-glass' }, loading('Reading published mods...')));
      var items;
      try { var data = await api('/api/store'); items = (data.catalog && data.catalog.mods) || []; }
      catch (e) { put(box, errorCard('Could not read the mods: ' + msgOf(e))); return; }
      put(box, h('div', { class: 'panel nc-glass stack' }, [
        h('div', { class: 'row between' }, [h('p', { class: 'intro', text: 'A mod is published under the exact repo-relative path it is meant to occupy. Publishing shares it with everyone who pulls; applying it is a separate, deliberate step that overwrites that path in this device\'s own working copy, and can always be reverted.' }), btn('Refresh', load, 'sm')]),
        items.length ? h('div', { class: 'grid three' }, items.map(function (item) { return itemCard(item, function () { itemDetail(box, item, load); }); }))
          : h('div', { class: 'card dim', style: 'text-align:center;padding:28px', text: 'Nothing published yet. Write one below.' }),
        publishMod(load)
      ]));
    }
    load();
  }
  function publishMod(onPublished) {
    var wrap = h('div'), open = false;
    var f = { name: input({ placeholder: 'fix-store-typo' }), author: input({ placeholder: 'you' }), title: input({ placeholder: 'Fix a typo in the store page' }), desc: input({ placeholder: 'Why someone would apply this' }) };
    var rows = [{ filename: '', content: '' }];
    function build() {
      var files = rows.map(function (r) { return { filename: r.filename.trim(), content: r.content }; }).filter(function (r) { return r.filename; });
      if (!f.name.value.trim()) { toast('Give the mod a name.', 'error'); return null; }
      if (!files.length) { toast('Give at least one file a path.', 'error'); return null; }
      return { kind: 'mods', name: f.name.value.trim(), title: f.title.value.trim() || f.name.value.trim(), description: f.desc.value.trim(), author: f.author.value.trim() || 'anonymous', files: files };
    }
    async function keep() { var mod = build(); if (mod && await keepPrivate(Object.assign({ create: true }, mod))) onPublished(); }
    async function publish() {
      var mod = build(); if (!mod) return;
      try {
        var b = await post('/api/store', mod);
        reportSync(b.sync, 'Mod "' + f.name.value.trim() + '" published');
        onPublished();
      } catch (e) { toast('Could not publish it', 'error', msgOf(e)); }
    }
    function paint() {
      if (!open) { put(wrap, btn('+ Write and publish a mod', function () { open = true; paint(); }, 'sm')); return; }
      put(wrap, h('div', { class: 'card stack' }, [
        h('div', { class: 'row between' }, [h('h3', { text: 'New mod' }), iconBtn('✕', 'Close', function () { open = false; paint(); })]),
        h('p', { class: 'small dim', text: 'Each file\'s path is exactly where it lands in the working copy of whoever applies it, e.g. interface/platform/store-page.ts. A path starting with a dot (like .git/… or .env) is refused.' }),
        h('div', { class: 'grid two' }, [field('Name', f.name), field('Author', f.author)]), field('Title', f.title), field('What it does', f.desc),
        h('label', { class: 'lbl', text: 'Files' }),
        rows.map(function (r, i) {
          var p = input({ class: 'nc-input mono', value: r.filename, placeholder: 'path/relative/to/the/repo/root.ts', 'aria-label': 'File path ' + (i + 1), oninput: function (e) { r.filename = e.target.value; } });
          var c = area({ class: 'nc-input mono', rows: 8, placeholder: 'The full contents this file should have', 'aria-label': 'File contents ' + (i + 1), oninput: function (e) { r.content = e.target.value; } });
          c.value = r.content;
          return h('div', { class: 'card stack', style: 'border-radius:20px' }, [h('div', { class: 'row', style: 'flex-wrap:nowrap' }, [p, rows.length > 1 ? iconBtn('✕', 'Remove this file', function () { rows.splice(i, 1); paint(); }, 'danger') : null]), c]);
        }),
        h('div', null, btn('+ Add another file', function () { rows.push({ filename: '', content: '' }); paint(); }, 'sm')),
        h('div', { class: 'row' }, [btn('Publish', publish, 'primary sm'), btn('Keep private', keep, 'sm', { title: KEEP_HINT })]),
        h('p', { class: 'tiny dim', text: 'Publishing shares it with everyone who pulls the repository. It changes nobody\'s files until they choose to apply it.' })
      ]));
    }
    paint();
    return wrap;
  }

  /* ======================= WIKI ======================= */
  var SLOTS = [
    { key: 'plugin', label: 'Plugin', hint: 'The plugin source that wires this skill into the running app.' },
    { key: 'sourceSkill', label: 'Source Skill', hint: 'The exact, editable, un-quantized skill definition.' },
    { key: 'binarySkill', label: 'Binary Skill', hint: 'The quantized, deployment-ready form of the skill.' },
    { key: 'algorithm', label: 'Improvement Algorithm', hint: 'The training recipe that produced the binary skill from the source one.' },
    { key: 'rsiTest', label: 'RSI Test', hint: 'A test that checks this skill leaves the system better after self-improvement, not just different.' }
  ];

  function wikiTab(box, opts) {
    var pages = [], query = '', activeName = null, page = null, pageError = '', form = null, showHistory = false;
    var side = h('aside', { class: 'side nc-glass', 'aria-label': 'Wiki pages' });
    var main = h('article', { class: 'page nc-glass' });
    put(box, h('div', { class: 'wiki' }, [side, main]));

    var search = input({ id: 'wiki-search-input', placeholder: 'Search pages...', autocomplete: 'off' });
    var clear = iconBtn('✕', 'Clear search filter', function () { search.value = ''; query = ''; paintSide(); search.focus(); });
    var status = h('div', { role: 'status', 'aria-live': 'polite', class: 'sr-only' });
    search.addEventListener('input', function () { query = search.value; paintSide(); });
    search.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { search.value = ''; query = ''; paintSide(); }
      if (e.key === 'Enter') { var first = filtered()[0]; if (first) open(first.name); }
    });

    function filtered() {
      var q = query.trim().toLowerCase();
      if (!q) return pages;
      return pages.filter(function (p) { return (p.title || '').toLowerCase().indexOf(q) >= 0 || p.name.toLowerCase().indexOf(q) >= 0 || (p.description || '').toLowerCase().indexOf(q) >= 0; });
    }
    function findPage(target) {
      var t = String(target).trim();
      var low = t.toLowerCase(), dashed = low.replace(/\s+/g, '-');
      return pages.find(function (p) { return p.name === t; }) ||
        pages.find(function (p) { return (p.title || '').toLowerCase() === low; }) ||
        pages.find(function (p) { return p.name.toLowerCase() === low || p.name.toLowerCase() === dashed; }) || null;
    }
    function exists(target) { return !!findPage(target); }
    function navigate(target) {
      var p = findPage(target);
      if (p) { open(p.name, true); return; }
      pageError = 'Wiki link target "' + target + '" does not match any page yet.';
      // Offer to write it: a red link in a wiki is an invitation.
      form = { editing: null, name: String(target).trim().replace(/\s+/g, '-').replace(/[^A-Za-z0-9_\/-]/g, ''), title: String(target).trim(), content: '# ' + String(target).trim() + '\n\n' };
      paintSide(); paintMain();
    }

    async function loadIndex(selectName) {
      put(side, loading('Loading wiki index...'));
      try {
        var data = await api('/api/wiki');
        pages = data.pages || [];
      } catch (e) { put(side, errorCard('Could not load the wiki: ' + msgOf(e))); return; }
      var initial = selectName ? findPage(selectName) : null;
      if (!initial && !activeName) initial = findPage('Home') || pages[0] || null;
      paintSide();
      if (initial) open(initial.name); else paintMain();
    }

    async function open(name, fromUser) {
      activeName = name; page = null; pageError = ''; showHistory = false;
      if (form && !form.editing) form = null;
      var url = new URL(location.href); url.searchParams.set('page', name); history.replaceState(null, '', url.pathname + url.search);
      paintSide();
      put(main, loading('Loading ' + name + '...'));
      try {
        var p = await api('/api/wiki/' + encPath(name));
        if (activeName !== name) return;
        page = p;
      } catch (e) { pageError = msgOf(e); }
      paintMain();
      if (fromUser && window.innerWidth < 860) main.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }

    function startNew() { form = { editing: null, name: '', title: '', content: '' }; paintSide(); paintMain(); }
    async function startEdit(name) {
      try {
        var p = (page && activeName === name) ? page : await api('/api/wiki/' + encPath(name));
        activeName = name; page = p;
        form = { editing: name, name: name, title: p.title || name, content: p.content || '' };
        paintSide(); paintMain();
      } catch (e) { toast('Could not load the page for editing', 'error', msgOf(e)); }
    }
    async function remove(name, title) {
      if (!(await ask('Delete "' + (title || name) + '"? A copy is kept in its saved versions, so it can be restored.', 'Delete'))) return;
      try {
        await api('/api/wiki/' + encPath(name), { method: 'DELETE' });
        toast('Deleted "' + (title || name) + '"', 'success');
        pages = pages.filter(function (p) { return p.name !== name; });
        if (form && form.editing === name) form = null;
        if (activeName === name) { activeName = null; page = null; var first = findPage('Home') || pages[0]; paintSide(); if (first) open(first.name); else paintMain(); }
        else paintSide();
      } catch (e) { toast('Could not delete it', 'error', msgOf(e)); }
    }

    function row(p) {
      var on = activeName === p.name, label = p.title || p.name;
      var tools = [iconBtn('💬', 'Discuss ' + label + ' in Chat', function () { openChatAbout(label); })];
      if (p.source === 'bot') {
        tools.push(iconBtn('✎', 'Edit ' + label, function () { startEdit(p.name); }));
        if (p.location !== 'store-branch') tools.push(iconBtn('🗑', 'Delete ' + label, function () { remove(p.name, label); }, 'danger'));
      }
      return h('div', { class: 'side-row' + (on ? ' active' : '') }, [
        h('button', { type: 'button', class: 'side-link trunc', title: p.description || label, 'aria-current': on ? 'page' : null, onclick: function () { open(p.name, true); } },
          [label, p.location === 'store-branch' ? h('span', { class: 'tiny dim', title: 'Published from another device; read from the store branch', text: ' ↓' }) : null]),
        h('span', { class: 'tools' }, tools)
      ]);
    }

    function paintSide() {
      var list = filtered();
      clear.hidden = !query;
      status.textContent = list.length + ' wiki ' + (list.length === 1 ? 'page' : 'pages') + ' found.';
      var curated = list.filter(function (p) { return p.source !== 'bot'; });
      var bot = list.filter(function (p) { return p.source === 'bot'; });
      put(side, [
        h('div', { class: 'search' }, [h('label', { for: 'wiki-search-input', class: 'sr-only', text: 'Search wiki pages' }), search, clear]), status,
        h('div', { style: 'margin-top:10px' }, btn(form && !form.editing ? 'Cancel new page' : '+ New Page', function () { if (form && !form.editing) { form = null; paintSide(); paintMain(); } else startNew(); }, 'primary sm', { style: 'width:100%', 'aria-expanded': String(!!(form && !form.editing)) })),
        h('nav', { 'aria-label': 'Wiki pages' }, [
          h('div', { class: 'side-group' }, [h('div', { class: 'side-head', title: 'Curated pages: read-only in the app, changed only through a real commit to wiki/', text: 'Wiki (' + curated.length + ')' }),
            curated.length ? curated.map(row) : h('p', { class: 'small dim', style: 'padding:0 8px', text: query ? 'No pages match "' + query + '".' : 'No curated pages.' })]),
          h('div', { class: 'side-group' }, [h('div', { class: 'side-head', title: 'Published from the app, by you or by the AI: editable and deletable', text: 'Bot Wiki (' + bot.length + ')' }),
            bot.length ? bot.map(row) : h('p', { class: 'small dim', style: 'padding:0 8px', text: query ? 'No pages match "' + query + '".' : 'No bot-published pages yet. Use "New Page" to create one; it will show up here, editable.' })])
        ]),
        query && !list.length ? h('div', { style: 'padding:6px 8px' }, btn('Clear Search Filter', function () { search.value = ''; query = ''; paintSide(); }, 'sm', { 'aria-label': 'Clear search query filter' })) : null
      ]);
    }

    function editor() {
      var name = input({ id: 'wiki-new-name', value: form.name, placeholder: 'e.g. My-New-Page', disabled: !!form.editing, title: form.editing ? 'Renaming is not supported; publish under a new name if you need a different one.' : null });
      var title = input({ id: 'wiki-new-title', value: form.title, placeholder: 'e.g. My New Page' });
      var content = area({ id: 'wiki-new-content', class: 'nc-input mono', rows: 18, placeholder: 'Write the page in Markdown: headings, lists, tables, code, and [[Other Page]] links all work.' });
      content.value = form.content;
      var preview = h('div', { class: 'card', style: 'max-height:520px;overflow:auto' });
      var showPreview = false, err = h('p', { class: 'small err', role: 'alert' });
      var previewBtn = btn('Preview', function () { showPreview = !showPreview; paintPreview(); }, 'sm');
      function paintPreview() {
        previewBtn.textContent = showPreview ? 'Hide preview' : 'Preview';
        preview.hidden = !showPreview;
        if (showPreview) put(preview, renderMarkdown(content.value, function (t) { toast('Link to ' + t, '', exists(t) ? 'That page exists.' : 'No page by that name yet.'); }, exists));
      }
      [name, title, content].forEach(function (el) { el.addEventListener('input', function () { form.name = name.value; form.title = title.value; form.content = content.value; if (showPreview) paintPreview(); }); });
      if (!form.editing) title.addEventListener('input', function () { if (!name.dataset.touched) { name.value = title.value.trim().replace(/\s+/g, '-').replace(/[^A-Za-z0-9_-]/g, ''); form.name = name.value; } });
      name.addEventListener('input', function () { name.dataset.touched = '1'; });
      content.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); publish(); } });
      var publishBtn = btn(form.editing ? 'Save changes' : 'Publish', function () { publish(); }, 'primary sm');
      async function publish() {
        var n = name.value.trim(), t = title.value.trim(), c = content.value.trim();
        if (!n || !t || !c) { err.textContent = 'Name, title, and content are all required.'; return; }
        publishBtn.disabled = true; publishBtn.textContent = form.editing ? 'Saving...' : 'Publishing...';
        try {
          var d = await post('/api/wiki', { name: n, title: t, content: c });
          reportSync(d.sync, 'Wiki page "' + n + '" ' + (form.editing ? 'saved' : 'published'));
          form = null;
          pages = pages.filter(function (p) { return p.name !== d.name; }).concat([{ name: d.name, title: d.title, description: d.description, source: 'bot', location: 'device' }]);
          open(d.name);
        } catch (e) { err.textContent = msgOf(e); publishBtn.disabled = false; publishBtn.textContent = form.editing ? 'Save changes' : 'Publish'; }
      }
      async function keep() {
        var n = name.value.trim(), t = title.value.trim(), c = content.value.trim();
        if (!n || !t || !c) { err.textContent = 'Name, title, and content are all required.'; return; }
        if (await keepPrivate({ kind: 'wiki', name: n, title: t, files: [{ filename: 'page.md', content: c }], create: true })) { form = null; paintSide(); paintMain(); }
      }
      paintPreview();
      return h('div', { class: 'stack' }, [
        h('div', { class: 'row between' }, [h('h3', { text: form.editing ? 'Editing "' + form.editing + '"' : 'New bot-published page' }), iconBtn('✕', 'Cancel', function () { form = null; paintSide(); paintMain(); })]),
        h('div', { class: 'grid two' }, [field('Page name (file stem)', name, 'wiki-new-name'), field('Title', title, 'wiki-new-title')]),
        field('Content (Markdown) · Ctrl+S saves', content, 'wiki-new-content'),
        err,
        h('div', { class: 'row' }, [publishBtn, btn('Keep private', keep, 'sm', { title: KEEP_HINT }), previewBtn, btn('Cancel', function () { form = null; paintSide(); paintMain(); }, 'sm')]),
        preview
      ]);
    }

    function history_(name) {
      var wrap = h('div', { class: 'card stack' }, loading('Reading saved versions...'));
      api('/api/wiki/' + encPath(name) + '/backups').then(function (d) {
        var list = (d.backups || []).slice().reverse();
        put(wrap, [h('div', { class: 'row between' }, [h('h3', { text: 'Saved versions' }), iconBtn('✕', 'Close saved versions', function () { showHistory = false; paintMain(); })]),
          h('p', { class: 'tiny dim', text: 'A copy is saved before every edit, restore and delete. Restoring also saves what it replaces, so nothing here is lost.' }),
          list.length ? list.map(function (b) {
            var when = b.timestamp.replace(/^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2}).*$/, '$1 $2:$3:$4');
            return h('div', { class: 'row between' }, [h('span', { class: 'small mono', text: when }), btn('Restore', async function () {
              if (!(await ask('Restore "' + name + '" to the version from ' + when + '?', 'Restore'))) return;
              try { await post('/api/wiki/' + encPath(name) + '/restore', { timestamp: b.timestamp }); toast('Restored ' + name, 'success'); showHistory = false; open(name); }
              catch (e) { toast('Could not restore', 'error', msgOf(e)); }
            }, 'sm')]);
          }) : h('p', { class: 'small dim', text: 'No saved versions yet. One is kept the first time this page changes.' })]);
      }).catch(function (e) { put(wrap, errorCard('Could not read saved versions: ' + msgOf(e))); });
      return wrap;
    }

    function paintMain() {
      var kids = [];
      if (form) kids.push(editor(), h('hr', { style: 'border:0;border-top:1px solid var(--line);margin:20px 0' }));
      if (pageError) kids.push(h('p', { class: 'small err', role: 'alert', text: pageError }));
      if (page && activeName) {
        var title = page.title || activeName, bot = page.source === 'bot';
        var chatBtn = btn('💬 Chat', function () { openChatAbout(title); }, 'sm', { 'aria-label': 'Discuss ' + title + ' in Chat' });
        if (!bot) kids.push(h('div', { class: 'banner' }, ['Curated wiki page: not editable in the app; changes go through a real commit to wiki/', chatBtn]));
        else {
          var fromOther = page.location === 'store-branch';
          kids.push(h('div', { class: 'banner bot' }, [fromOther ? 'Bot-published on another device (read from the store branch)' : 'Bot-published: not part of the curated wiki', chatBtn,
            btn('✎ Edit', function () { startEdit(activeName); }, 'sm', { 'aria-label': 'Edit ' + title }),
            copyButton('wiki', activeName),
            fromOther ? null : btn('History', function () { showHistory = !showHistory; paintMain(); }, 'sm', { 'aria-expanded': String(showHistory) }),
            fromOther ? null : btn('🗑 Delete', function () { remove(activeName, title); }, 'sm danger', { 'aria-label': 'Delete ' + title })]));
          if (showHistory) kids.push(history_(activeName));
          kids.push(filesPanel(activeName));
        }
        kids.push(renderMarkdown(page.content || '', navigate, exists));
        if (page.sources && page.sources.length) kids.push(h('p', { class: 'tiny dim', text: plural(page.sources.length, 'source') + ' cited on this page.' }));
      } else if (!form && !pageError) kids.push(h('p', { class: 'dim', text: pages.length ? 'Select a page from the list.' : 'No wiki pages yet.' }));
      put(main, h('div', { 'aria-label': page ? (page.title || activeName) : 'Wiki' }, kids));
    }

    // Files & Install: a bot page can carry its own skill package, named after the page.
    function filesPanel(pageName) {
      var wrap = h('div', { class: 'card', style: 'margin-bottom:16px' });
      var expanded = false, pkg = null, chosen = {}, extras = [], busy = '', err = '';
      function load() {
        api('/api/skill-uploads/' + enc(pageName)).then(function (d) { pkg = d; paint(); })
          .catch(function () { pkg = { name: pageName, slots: {}, extraFiles: [] }; paint(); });
      }
      async function upload() {
        busy = 'upload'; err = ''; paint();
        try {
          var slotKeys = Object.keys(chosen).filter(function (k) { return chosen[k]; });
          if (slotKeys.length) {
            var body = { name: pageName };
            for (var i = 0; i < slotKeys.length; i++) body[slotKeys[i]] = { filename: chosen[slotKeys[i]].name, content: await chosen[slotKeys[i]].text() };
            var d = await post('/api/skill-uploads', body);
            reportSync(d.sync, 'Package "' + pageName + '" published');
          }
          // One request per extra file keeps each request within the server's limit.
          for (var j = 0; j < extras.length; j++) {
            var r = await post('/api/skill-uploads/' + enc(pageName) + '/files', { files: [{ filename: extras[j].name, content: await extras[j].text() }] });
            reportSync(r.sync, 'Added "' + extras[j].name + '" to "' + pageName + '"');
          }
          await post('/api/skill-uploads/' + enc(pageName) + '/wiki', { wikiPage: pageName }).catch(function () {});
          chosen = {}; extras = [];
        } catch (e) { err = msgOf(e); }
        busy = ''; load();
      }
      function paint() {
        if (!pkg) { put(wrap, loading('Reading files...')); return; }
        var slots = pkg.slots || {}, extraFiles = pkg.extraFiles || [];
        var count = Object.keys(slots).length + extraFiles.length;
        var chosenCount = Object.keys(chosen).filter(function (k) { return chosen[k]; }).length + extras.length;
        var head = h('button', { type: 'button', class: 'row between', 'aria-expanded': String(expanded), style: 'width:100%;background:none;border:0;color:inherit;font:inherit;cursor:pointer;padding:0',
          onclick: function () { expanded = !expanded; paint(); } }, [h('span', { class: 'row small', style: 'font-weight:600' }, ['🧩 Files & Install', count ? h('span', { class: 'dim', style: 'font-weight:400', text: '(' + plural(count, 'file') + ')' }) : null,
            pkg.rsiPassed ? h('span', { class: 'pill green', title: 'RSI test passed ' + new Date(pkg.rsiPassed.at).toLocaleString(), text: '✓ Published' }) : null]), h('span', { class: 'dim', text: expanded ? '▴' : '▾' })]);
        if (!expanded) { put(wrap, head); return; }
        put(wrap, [head, h('div', { class: 'stack', style: 'margin-top:10px' }, [
          h('p', { class: 'tiny dim', text: 'Attach this page\'s plugin, source or binary skill, improvement algorithm, RSI test, or any extra files. They are stored as the "' + pageName + '" skill package (the one the Uploads tab shows) and stay linked to this page.' }),
          packageEditor(pageName, slots, extraFiles, chosen, extras, function (k, file) { if (k === '*') extras = file; else chosen[k] = file; paint(); }, load, busy === 'upload'),
          err ? h('p', { class: 'small err', role: 'alert', text: err }) : null,
          h('div', { class: 'row' }, [btn(busy === 'upload' ? 'Uploading...' : 'Upload' + (chosenCount ? ' (' + chosenCount + ')' : ''), upload, 'primary sm', { disabled: !!busy || !chosenCount }),
            packageActions(pageName, pkg, load)])
        ])]);
      }
      paint(); load();
      return wrap;
    }

    loadIndex(opts.page || params.get('page'));
  }

  // The slot pickers shared by a wiki page's Files & Install and the Uploads tab.
  function packageEditor(pkgName, slots, extraFiles, chosen, extras, onPick, reload, disabled) {
    var cells = SLOTS.map(function (s) {
      var entry = slots[s.key], pick = chosen[s.key];
      var fileInput = h('input', { type: 'file', disabled: disabled, 'aria-label': s.label + ' file' + (pkgName ? ' for ' + pkgName : ''), onchange: function (e) { onPick(s.key, e.target.files && e.target.files[0]); } });
      return h('div', { class: 'card stack', style: 'gap:4px;border-radius:20px;padding:10px 12px' }, [
        h('div', { class: 'small', style: 'font-weight:600', title: s.hint, text: s.label }),
        entry && pkgName ? h('div', { class: 'row tiny dim', style: 'flex-wrap:nowrap' }, [h('span', { class: 'trunc', style: 'flex:1', title: entry.filename, text: entry.filename + ' (' + formatBytes(entry.bytes) + ')' }),
          iconBtn('⤓', 'Download ' + entry.filename, function () { downloadFile('/api/skill-uploads/' + enc(pkgName) + '/' + s.key, entry.filename); })]) : null,
        fileInput, pick ? h('div', { class: 'tiny', style: 'color:var(--soft)', text: '✓ ' + pick.name }) : null
      ]);
    });
    var extraInput = h('input', { type: 'file', multiple: true, disabled: disabled, 'aria-label': 'Extra files', onchange: function (e) { onPick('*', Array.prototype.slice.call(e.target.files || [])); } });
    cells.push(h('div', { class: 'card stack', style: 'gap:4px;border-radius:20px;padding:10px 12px;border-style:dashed' }, [
      h('div', { class: 'small', style: 'font-weight:600', title: 'Anything that does not fit the slots: reference data, a README, sample input. Pick as many as you like.', text: '📎 Extra Files' }),
      pkgName ? extraFiles.map(function (f) {
        return h('div', { class: 'row tiny dim', style: 'flex-wrap:nowrap' }, [h('span', { class: 'trunc', style: 'flex:1', title: f.filename, text: f.filename + ' (' + formatBytes(f.bytes) + ')' }),
          iconBtn('⤓', 'Download ' + f.filename, function () { downloadFile('/api/skill-uploads/' + enc(pkgName) + '/files/' + enc(f.filename), f.filename); }),
          iconBtn('🗑', 'Delete ' + f.filename, async function () {
            if (!(await ask('Delete "' + f.filename + '"' + ' from "' + pkgName + '"?', 'Delete'))) return;
            try { await api('/api/skill-uploads/' + enc(pkgName) + '/files/' + enc(f.filename), { method: 'DELETE' }); reload(); }
            catch (e) { toast('Could not delete the file', 'error', msgOf(e)); }
          }, 'danger')]);
      }) : null,
      extraInput, extras.length ? h('div', { class: 'tiny', style: 'color:var(--soft)', text: '✓ ' + plural(extras.length, 'file') + ' chosen' }) : null
    ]));
    return h('div', { class: 'grid three' }, cells);
  }

  // Install / run buttons for a package that has the files for them.
  function packageActions(pkgName, pkg, reload) {
    var slots = pkg.slots || {};
    var runnable = function (e) { return !!e && /\.(mjs|js)$/i.test(e.filename); };
    var out = h('span', { class: 'row' });
    function action(label, path, warn, done) {
      var b = btn(label, async function () {
        if (warn && !(await ask(warn, label))) return;
        b.disabled = true;
        try { var d = await post('/api/skill-uploads/' + enc(pkgName) + '/' + path); done(d); }
        catch (e) { toast(label + ' failed', 'error', msgOf(e)); }
        b.disabled = false;
      }, 'sm');
      out.appendChild(b);
    }
    if (slots.binarySkill || slots.sourceSkill) action('⚡ Install Skill', 'install-skill', null, function (d) { toast('Installed "' + pkgName + '"', 'success', d.neuronCount + ' neuron(s), ' + d.remembered + ' remembered into live memory.'); });
    if (slots.plugin) action('⚡ Install Plugin', 'install-plugin', 'Install "' + pkgName + '"\'s plugin file? This runs its code directly in the live server process.', function (d) { toast('Installed and activated "' + d.pluginId + '"', 'success', 'From ' + d.installedFrom + '.'); });
    if (runnable(slots.algorithm)) action('▶ Run Algorithm', 'run-algorithm', 'Run "' + pkgName + '"\'s improvement algorithm? This runs its code directly against the live system.', function (d) { toast('Ran "' + d.ranFrom + '"', 'success', 'Result: ' + JSON.stringify(d.result)); });
    if (runnable(slots.rsiTest)) action('▶ Run RSI Test', 'run-rsi-test', 'Run "' + pkgName + '"\'s RSI test? This runs its code directly against the live system, and a pass installs its skill files and publishes it.', function (d) {
      if (d.passed) toast('RSI test passed' + (d.message ? ': ' + d.message : ''), 'success', 'Published.' + (d.installed ? ' Installed (' + d.installed.remembered + ' remembered into live memory).' : ''));
      else toast('RSI test did not pass', 'warning', d.message || '');
      reload();
    });
    return out;
  }

  /* ======================= UPLOADS ======================= */
  function uploadsTab(box) {
    var packages = [], botPages = [], chosen = {}, extras = [], busy = false, err = '', listError = '', loadingList = true, loadSeq = 0;
    var name = input({ id: 'skill-package-name', placeholder: 'e.g. sentiment-analysis' });
    async function load() {
      var first = loadingList, my = ++loadSeq; if (first) paint();
      var got = await Promise.all([api('/api/skill-uploads').catch(function (e) { return { error: e }; }), api('/api/wiki').catch(function () { return { pages: [] }; })]);
      if (my !== loadSeq) return; // a newer load or a delete happened meanwhile
      if (got[0].error) listError = msgOf(got[0].error); else { packages = got[0].packages || []; listError = ''; }
      botPages = (got[1].pages || []).filter(function (p) { return p.source === 'bot'; });
      loadingList = false; paint();
    }
    async function upload() {
      var n = name.value.trim();
      var keys = Object.keys(chosen).filter(function (k) { return chosen[k]; });
      if (!n) { err = 'Give this skill package a name.'; paint(); return; }
      if (!keys.length && !extras.length) { err = 'Choose at least one file to upload.'; paint(); return; }
      busy = true; err = ''; paint();
      try {
        if (keys.length) {
          var body = { name: n };
          for (var i = 0; i < keys.length; i++) body[keys[i]] = { filename: chosen[keys[i]].name, content: await chosen[keys[i]].text() };
          var d = await post('/api/skill-uploads', body);
          reportSync(d.sync, 'Package "' + n + '" published');
        }
        for (var j = 0; j < extras.length; j++) {
          var r = await post('/api/skill-uploads/' + enc(n) + '/files', { files: [{ filename: extras[j].name, content: await extras[j].text() }] });
          reportSync(r.sync, 'Added "' + extras[j].name + '" to "' + n + '"');
        }
        chosen = {}; extras = [];
      } catch (e) { err = msgOf(e); }
      busy = false; load();
    }
    async function keep() {
      var n = name.value.trim();
      var keys = Object.keys(chosen).filter(function (k) { return chosen[k]; });
      if (!n) { err = 'Give this skill package a name.'; paint(); return; }
      if (!keys.length && !extras.length) { err = 'Choose at least one file to keep.'; paint(); return; }
      busy = true; err = ''; paint();
      try {
        var files = [];
        for (var i = 0; i < keys.length; i++) files.push(await fileForLibrary(chosen[keys[i]], keys[i] + '/'));
        for (var j = 0; j < extras.length; j++) files.push(await fileForLibrary(extras[j], 'extra-files/'));
        // Not create: like an upload, adding files to a package you already keep is the normal case.
        if (await keepPrivate({ kind: 'packages', name: n, files: files })) { chosen = {}; extras = []; }
      } catch (e) { err = msgOf(e); }
      busy = false; paint();
    }
    function pkgCard(pkg) {
      var slots = pkg.slots || {};
      var linkBox;
      if (pkg.wikiPage) {
        var linked = botPages.find(function (w) { return w.name === pkg.wikiPage; });
        linkBox = h('div', { class: 'row tiny', style: 'flex-wrap:nowrap' }, [
          h('button', { type: 'button', class: 'side-link trunc', style: 'color:var(--coral);padding:2px 0', title: 'Open "' + pkg.wikiPage + '" in the Wiki tab', onclick: function () { openWikiPage(pkg.wikiPage); } }, '📖 ' + ((linked && linked.title) || pkg.wikiPage)),
          iconBtn('⨯', 'Unlink the wiki page from ' + pkg.name, async function () {
            try { await api('/api/skill-uploads/' + enc(pkg.name) + '/wiki', { method: 'DELETE' }); load(); } catch (e) { toast('Could not unlink', 'error', msgOf(e)); }
          }, 'danger')]);
      } else if (botPages.length) {
        var sel = h('select', { class: 'nc-input', 'aria-label': 'Link a bot wiki page to ' + pkg.name, style: 'font-size:12px;min-height:30px;padding:2px 10px' },
          [h('option', { value: '', text: 'Link a bot wiki page...' })].concat(botPages.map(function (w) { return h('option', { value: w.name, text: w.title || w.name }); })));
        linkBox = h('div', { class: 'row', style: 'flex-wrap:nowrap' }, [sel, btn('Link', async function () {
          if (!sel.value) return;
          try { await post('/api/skill-uploads/' + enc(pkg.name) + '/wiki', { wikiPage: sel.value }); load(); } catch (e) { toast('Could not link', 'error', msgOf(e)); }
        }, 'sm')]);
      } else linkBox = h('p', { class: 'tiny dim', text: 'No bot wiki pages to link yet; publish one from the Wiki tab.' });
      return h('div', { class: 'card stack', style: 'gap:6px' }, [
        h('div', { class: 'row between', style: 'flex-wrap:nowrap' }, [h('div', { class: 'row', style: 'min-width:0' }, [h('b', { class: 'trunc', text: pkg.name }),
          pkg.rsiPassed ? h('span', { class: 'pill green', title: 'RSI test passed ' + new Date(pkg.rsiPassed.at).toLocaleString() + (pkg.rsiPassed.message ? ': ' + pkg.rsiPassed.message : ''), text: '✓ Published' }) : null]),
          iconBtn('🗑', 'Delete the ' + pkg.name + ' package', async function () {
            if (!(await ask('Delete the whole "' + pkg.name + '" skill package (all uploaded files)? This cannot be undone.', 'Delete'))) return;
            try { await api('/api/skill-uploads/' + enc(pkg.name), { method: 'DELETE' }); loadSeq++; loadingList = false; packages = packages.filter(function (x) { return x.name !== pkg.name; }); paint(); toast('Deleted the ' + pkg.name + ' package', 'success'); } catch (e) { toast('Could not delete the package', 'error', msgOf(e)); }
          }, 'danger')]),
        SLOTS.map(function (s) {
          var e = slots[s.key];
          return h('div', { class: 'row between tiny', style: 'flex-wrap:nowrap' }, [h('span', { class: e ? '' : 'dim', text: s.label }), e ? h('span', { class: 'row dim', style: 'flex-wrap:nowrap;min-width:0' }, [
            h('span', { class: 'trunc', style: 'max-width:9rem', title: e.filename, text: e.filename + ' (' + formatBytes(e.bytes) + ')' }),
            iconBtn('⤓', 'Download ' + e.filename, function () { downloadFile('/api/skill-uploads/' + enc(pkg.name) + '/' + s.key, e.filename); })]) : h('span', { class: 'dim', style: 'opacity:.5', text: 'missing' })]);
        }),
        (pkg.extraFiles || []).length ? h('div', { class: 'stack', style: 'gap:2px;border-top:1px solid var(--line);padding-top:6px' }, pkg.extraFiles.map(function (f) {
          return h('div', { class: 'row between tiny dim', style: 'flex-wrap:nowrap' }, [h('span', { class: 'trunc', title: f.filename, text: '📎 ' + f.filename + ' (' + formatBytes(f.bytes) + ')' }), h('span', { class: 'row', style: 'flex-wrap:nowrap' }, [
            iconBtn('⤓', 'Download ' + f.filename, function () { downloadFile('/api/skill-uploads/' + enc(pkg.name) + '/files/' + enc(f.filename), f.filename); }),
            iconBtn('🗑', 'Delete ' + f.filename, async function () {
              if (!(await ask('Delete "' + f.filename + '" from "' + pkg.name + '"?', 'Delete'))) return;
              try { await api('/api/skill-uploads/' + enc(pkg.name) + '/files/' + enc(f.filename), { method: 'DELETE' }); load(); } catch (e) { toast('Could not delete the file', 'error', msgOf(e)); }
            }, 'danger')])]);
        })) : null,
        h('div', { style: 'border-top:1px solid var(--line);padding-top:6px' }, linkBox),
        packageActions(pkg.name, pkg, load),
        h('div', null, copyButton('packages', pkg.name))
      ]);
    }
    function paint() {
      var count = Object.keys(chosen).filter(function (k) { return chosen[k]; }).length + extras.length;
      var listPart;
      if (loadingList) listPart = loading();
      else if (listError) listPart = errorCard(listError);
      else if (!packages.length) listPart = h('p', { class: 'small dim', text: 'No skill packages uploaded yet.' });
      else listPart = h('div', { class: 'grid three' }, packages.map(pkgCard));
      put(box, h('div', { class: 'panel nc-glass stack' }, [
        h('div', { class: 'card stack' }, [
          h('div', { style: 'max-width:380px' }, [field('Skill package name', name, 'skill-package-name'), h('p', { class: 'tiny dim', text: 'Reuse an existing package\'s name to add or replace files in it; files not chosen here are left untouched.' })]),
          packageEditor(null, {}, [], chosen, extras, function (k, file) { if (k === '*') extras = file; else chosen[k] = file; paint(); }, load, busy),
          err ? h('p', { class: 'small err', role: 'alert', text: err }) : null,
          h('div', { class: 'row' }, [btn(busy ? 'Working...' : 'Upload' + (count ? ' (' + count + ')' : ''), upload, 'primary', { disabled: busy, title: 'Uploading publishes the package' }), btn('Keep private', keep, '', { disabled: busy, title: KEEP_HINT })])
        ]),
        h('h2', { text: 'Existing packages' }), listPart
      ]));
    }
    load();
  }

  /* ======================= CHAT ======================= */
  var CHAT_NAME_KEY = 'shared_chat_display_name';
  var chatTimer = null;
  function chatTab(box) {
    var me = localStorage.getItem(CHAT_NAME_KEY) || '';
    var rooms = [], roomId = 'general', lastId = null, messages = [], sending = false;
    var logEl, roomList, headName;
    if (chatTimer) { clearInterval(chatTimer); chatTimer = null; }

    function join() {
      var n = input({ placeholder: 'Display name', 'aria-label': 'Display name', maxlength: '40' });
      var go = function () { var v = n.value.trim().slice(0, 40); if (!v) return; localStorage.setItem(CHAT_NAME_KEY, v); me = v; start(); };
      n.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
      put(box, h('div', { class: 'panel nc-glass stack', style: 'max-width:420px;margin:0 auto' }, [h('h3', { text: 'Join Chat' }),
        h('p', { class: 'small dim', text: 'Pick a display name. It is remembered on this device only; there is no account system, and chat history stays on this device (no cloud backup).' }), n, btn('Join', go, 'primary')]));
      n.focus();
    }
    async function loadRooms() {
      try { var d = await api('/api/shared-chat/rooms'); rooms = d.rooms || []; } catch (e) { /* keep the old list */ }
      paintRooms();
    }
    function paintRooms() {
      if (!roomList) return;
      put(roomList, rooms.map(function (r) {
        return h('div', { class: 'side-row' + (r.id === roomId ? ' active' : '') }, h('button', { type: 'button', class: 'side-link trunc', title: r.name, 'aria-current': r.id === roomId ? 'page' : null, onclick: function () { switchRoom(r.id); } }, r.name));
      }));
      var active = rooms.find(function (r) { return r.id === roomId; });
      if (headName) headName.textContent = active ? active.name : 'Chat';
    }
    function switchRoom(id) {
      if (id === roomId && messages.length) return;
      roomId = id; lastId = null; messages = [];
      paintLog(); paintRooms(); fetchNew();
    }
    async function fetchNew() {
      var forRoom = roomId;
      try {
        var url = '/api/shared-chat/rooms/' + enc(forRoom) + '/messages' + (lastId ? '?since=' + enc(lastId) : '');
        var d = await api(url);
        if (forRoom !== roomId || !d.messages || !d.messages.length) return;
        lastId = d.messages[d.messages.length - 1].id;
        messages = messages.concat(d.messages);
        paintLog();
      } catch (e) { /* a missed poll is retried on the next tick */ }
    }
    function paintLog() {
      if (!logEl) return;
      if (!messages.length) { put(logEl, h('p', { class: 'small dim', style: 'text-align:center;padding:32px 0', text: 'No messages yet; say something.' })); return; }
      put(logEl, messages.map(function (m) {
        return h('div', { class: 'msg' }, [h('span', { class: 'avatar' + (m.isBot ? ' bot' : ''), 'aria-hidden': 'true', text: m.isBot ? '●' : String(m.author || '?').slice(0, 1).toUpperCase() }),
          h('div', { style: 'min-width:0' }, [h('div', { class: 'row', style: 'gap:6px' }, [h('b', { class: 'small', text: m.author }), h('span', { class: 'tiny dim', text: new Date(m.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })]),
            h('div', { class: 'bubble', text: m.text })])]);
      }));
      logEl.scrollTop = logEl.scrollHeight;
    }
    function start() {
      var draft = input({ placeholder: 'Message the room...', 'aria-label': 'Message' });
      var send = btn('Send', function () { postMsg('messages'); }, 'primary sm');
      var askBot = btn('✦ Ask the bot', function () { postMsg('ask'); }, 'sm', { title: 'Send this to the room and ask the bot to reply, visible to everyone' });
      async function postMsg(kind) {
        var text = draft.value.trim(); if (!text || sending) return;
        sending = true; send.disabled = askBot.disabled = true; if (kind === 'ask') askBot.textContent = 'Asking...';
        try { await post('/api/shared-chat/rooms/' + enc(roomId) + '/' + kind, { author: me, text: text }); draft.value = ''; await fetchNew(); loadRooms(); }
        catch (e) { toast('Could not send', 'error', msgOf(e)); }
        sending = false; send.disabled = askBot.disabled = false; askBot.textContent = '✦ Ask the bot';
        draft.focus();
      }
      draft.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); postMsg('messages'); } });
      var newRoom = input({ placeholder: 'New room name...', 'aria-label': 'New room name' });
      async function createRoom(nameText) {
        var n = String(nameText || '').trim(); if (!n) return;
        try { var room = await post('/api/shared-chat/rooms', { name: n }); newRoom.value = ''; await loadRooms(); switchRoom(room.id); }
        catch (e) { toast('Could not open the room', 'error', msgOf(e)); }
      }
      newRoom.addEventListener('keydown', function (e) { if (e.key === 'Enter') createRoom(newRoom.value); });
      roomList = h('nav', { 'aria-label': 'Chat rooms' });
      logEl = h('div', { class: 'log', role: 'log', 'aria-live': 'polite' });
      headName = h('h3', { text: 'Chat' });
      put(box, h('div', { class: 'chat' }, [
        h('aside', { class: 'side nc-glass stack' }, [h('div', { class: 'side-head', text: 'Rooms' }), roomList, newRoom, btn('+ New Room', function () { createRoom(newRoom.value); }, 'sm')]),
        h('div', { class: 'page nc-glass stack', style: 'padding:18px 20px' }, [
          h('div', null, [headName, h('p', { class: 'tiny dim' }, ['Posting as ', h('b', { text: me }), ': everyone with this app sees this room. Kept on this device, no cloud backup. ',
            h('button', { type: 'button', class: 'side-link', style: 'display:inline;padding:0;font-size:11px;color:var(--coral)', onclick: function () { localStorage.removeItem(CHAT_NAME_KEY); me = ''; join(); } }, 'Change name')])]),
          logEl,
          h('div', { class: 'row', style: 'flex-wrap:nowrap' }, [draft, send, askBot])
        ])
      ]));
      paintLog();
      var topic = pendingChatTopic; pendingChatTopic = null;
      loadRooms().then(function () { if (topic) createRoom(topic); else fetchNew(); });
      chatTimer = setInterval(function () { if (current === 'chat' && !document.hidden) fetchNew(); else if (current !== 'chat') { clearInterval(chatTimer); chatTimer = null; } }, 3000);
    }
    if (!me) join(); else start();
  }

  /* ---------- start ---------- */
  var startTab = params.get('tab') || (params.get('page') ? 'wiki' : 'store');
  setTab(startTab, { keepPage: true, page: params.get('page') || undefined });
})();
`;

export const STORE_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Store</title>
<style>${STORE_CSS}</style>
</head>
<body class="nc-soft">
${STORE_BODY}
<script>${STORE_SCRIPT}</script>
</body>
</html>`;

export function storePage(): string {
  return STORE_PAGE;
}
