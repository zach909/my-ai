/**
 * The Studio beside the chat (owner, 2027-01-01: "integrate in to main chat, make side for tools like text editor or 3d
 * modeling", docs/STUDIO.md). This is only the place it sits in: the Studio itself (studio-client.ts) is a script of its
 * own, fetched the first time the panel opens, so a chat that never opens it is no slower.
 *
 * It docks where the code and collaborate panels do, so only one of the three is open, and can be made wider. On a phone
 * it covers the chat. Plain DOM; the client script lives inside the page's template string: no backtick, no backslash.
 */
export const STUDIO_PANEL_CSS = `
  #nc-studio-toggle { background: none; border: 1px solid var(--border); color: var(--text); border-radius: 999px; padding: 4px 12px; min-height: 44px; font: inherit; font-size: 13px; cursor: pointer; }
  #nc-studio-toggle[aria-expanded="true"] { background: rgba(185,185,185,.16); border-color: rgba(185,185,185,.5); }
  body { --nc-studio-w: clamp(440px, 46vw, 760px); }
  body.nc-studio-wide { --nc-studio-w: max(440px, calc(100vw - 460px)); }
  #nc-studio {
    position: fixed; top: 0; right: 0; bottom: 0; z-index: 29; width: min(var(--nc-studio-w), 100vw); box-sizing: border-box;
    display: flex; flex-direction: column; gap: 8px; padding: 14px calc(12px + env(safe-area-inset-right, 0px)) calc(12px + env(safe-area-inset-bottom, 0px)) 14px;
    background: rgba(18,18,18,0.97); border-left: 1px solid var(--border); border-radius: 34px 0 0 34px;
    backdrop-filter: blur(26px) saturate(1.5); box-shadow: -8px 0 24px rgba(0,0,0,0.35), 1px 0 0 rgba(255,255,255,0.08) inset;
  }
  #nc-studio[hidden] { display: none; }
  #nc-studio-body { flex: 1; min-height: 0; }
  @media (min-width: 1000px) {
    body.nc-studio-open:not(.ncc-open) { padding-right: var(--nc-studio-w); }
    body.nc-studio-open:not(.ncc-open) #nc-studio { box-shadow: none; }
  }
  @media (min-width: 1280px) {
    body.nc-studio-open.ncc-open { padding-right: 440px; --nc-studio-w: 440px; }
    body.nc-studio-open.ncc-open #nc-studio { box-shadow: none; }
  }
  @media (max-width: 999px) { #nc-studio { z-index: 31; } #nc-studio-wide { display: none; } }
  @media (max-width: 700px) { #nc-studio { width: 100vw; border-radius: 0; border-left: none; padding: 10px; } }
  body.nc-studio-open #chat-container { align-self: stretch; min-width: 0; max-width: 100%; }
  body.nc-studio-open #header, body.nc-studio-open #header > div { flex-wrap: wrap; gap: 8px !important; }
`;
export const STUDIO_PANEL_HEADER_HTML = `<button type="button" id="nc-studio-toggle" aria-controls="nc-studio" aria-expanded="false" title="Writing, sheets, slides, boards, 3D models, calendars, tasks and forms, beside the chat">Studio</button>`;
export const STUDIO_PANEL_HTML = `
<aside id="nc-studio" aria-labelledby="nc-studio-title" hidden>
  <div class="nc-code-top"><h2 id="nc-studio-title">Studio</h2><button type="button" class="nc-code-btn" id="nc-studio-wide" aria-pressed="false">Wider</button><button type="button" class="nc-code-btn" id="nc-studio-close">Close</button></div>
  <div id="nc-studio-body"></div>
</aside>
`;

/** ncStudioPanel: install({ ask(piece), lastReply() }), open(name), close(quiet), isOpen(). `quiet`: another panel takes the place. */
export const STUDIO_PANEL_CLIENT_JS = `
var ncStudioPanel = (function () {
  var KEY = 'nc_studio_panel';
  function $(id) { return document.getElementById(id); }
  var panel = $('nc-studio'), toggle = $('nc-studio-toggle'), wide = $('nc-studio-wide'), api = null, studio = null, loading = null;
  function isOpen() { return !panel.hidden; }
  function keep(v) { try { localStorage.setItem(KEY, v); } catch (e) { /* not kept */ } }
  function load() {
    if (!loading) loading = new Promise(function (ok, no) {
      var css = document.createElement('link'), js = document.createElement('script');
      css.rel = 'stylesheet'; css.href = '/studio.css'; js.src = '/studio.js';
      js.onload = ok; js.onerror = no;
      document.head.appendChild(css); document.head.appendChild(js);
    }).then(function () {
      studio = window.ncStudio.mount($('nc-studio-body'), {
        ask: function (p) { if (window.innerWidth < 1000) close(); api.ask(p); }, lastReply: api.lastReply
      });
    }).catch(function () { loading = null; $('nc-studio-body').textContent = 'The Studio could not be loaded. Close it and try again.'; });
    return loading;
  }
  function open(name) {
    keep('open');
    if (!isOpen()) {
      ncCodePanel.close(true); ncCollab.close();
      panel.hidden = false;
      document.body.classList.add('nc-studio-open');
      toggle.setAttribute('aria-expanded', 'true');
    }
    return load().then(function () { if (studio) { studio.wake(true); if (name) studio.open(name); } });
  }
  function close(quiet) {
    if (!isOpen()) return;
    var had = panel.contains(document.activeElement);
    if (quiet !== true) keep('closed');
    if (studio) studio.wake(false);
    panel.hidden = true;
    document.body.classList.remove('nc-studio-open');
    toggle.setAttribute('aria-expanded', 'false');
    if (had) toggle.focus();
  }
  function install(page) {
    api = page;
    toggle.onclick = function () { if (isOpen()) close(); else { open(); $('nc-studio-close').focus(); } };
    $('nc-studio-close').onclick = function () { close(); };
    wide.onclick = function () {
      var on = document.body.classList.toggle('nc-studio-wide');
      wide.setAttribute('aria-pressed', String(on)); wide.textContent = on ? 'Narrower' : 'Wider';
      window.dispatchEvent(new Event('resize'));
    };
    var was = null;
    try { was = localStorage.getItem(KEY); } catch (e) { /* storage may be blocked */ }
    if (was === 'open' && window.innerWidth >= 1000 && !ncCollab.isOpen()) open();
  }
  return { install: install, open: open, close: close, isOpen: isOpen };
})();
`;
