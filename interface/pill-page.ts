/**
 * The popup: the small window Ctrl+Alt+Space brings up anywhere on the desktop (scripts/popup.mjs opens it
 * chromeless). It shows the LED pill (interface/led-pill.ts) and a one-line box to ask the agent something. The
 * question goes through POST /api/chat like any typed message; the reply scrolls across the dots once.
 *
 * An emoji button beside the box opens the same picker as the chat page (interface/chat-kit.ts).
 *
 * While it thinks it shows the run clock under the word (ncRunTimer, chat-kit.ts): the time so far, rolling up from
 * seconds to minutes, hours, days, weeks and months, and a guess of how much longer.
 *
 * It springs in, and closes itself: Escape, the close click, or 25 seconds with nothing typed. Clicking the pill
 * brings up the main NeuroClaw window (POST /api/open-app) and closes the popup. The popup never shows a browser: no
 * page but this one loads in it, no link opens from it, and it has no right-click menu (native/host keeps page
 * windows to their one page). This page does not carry the ring behind it (the marker below keeps the ambient layer off):
 * the window is a few hundred pixels wide and the pill is the whole picture.
 */

import { CHAT_KIT_CLIENT_JS, CHAT_KIT_CSS } from './chat-kit.js';
import { LED_PILL_CSS, LED_PILL_JS } from './led-pill.js';

export function pillPage(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0e0e0e">
<title>NeuroClaw</title>
<!-- data-nc-ambient="1": the popup draws its own small background, so the ring is not added. -->
<style>
:root { --bg: #0e0e0e; --bg2: #151515; --accent: #b9b9b9; --soft: #d8d8d8; --ink: #f0f0f0; --line: rgba(235, 235, 235, 0.2); }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; overflow: hidden; }
body { display: grid; place-content: center; gap: 16px; padding: 18px; color: var(--ink); font-family: ui-rounded, 'SF Pro Rounded', system-ui, -apple-system, 'Segoe UI', sans-serif; background: radial-gradient(120% 120% at 50% 20%, rgba(168, 168, 168, 0.22), transparent 60%), radial-gradient(120% 90% at 50% 40%, var(--bg2) 0%, var(--bg) 75%); }
#stage { display: grid; gap: 14px; justify-items: center; animation: pop 0.55s cubic-bezier(0.34, 1.56, 0.64, 1) both; }
#stage.bye { animation: bye 0.28s ease-in both; }
@keyframes pop { from { opacity: 0; transform: translateY(10px) scale(0.6); } to { opacity: 1; transform: none; } }
@keyframes bye { to { opacity: 0; transform: translateY(6px) scale(0.6); } }
#row { display: flex; gap: 8px; align-items: center; }
#row .nc-emoji-btn { min-width: 40px; min-height: 40px; font-size: 18px; }
#ask { width: 240px; font: inherit; color: var(--ink); background: rgba(244, 244, 244, 0.07); border: 1px solid var(--line); border-radius: 999px; padding: 10px 18px; outline: none; backdrop-filter: blur(26px) saturate(1.5); box-shadow: 0 1px 0 rgba(255, 255, 255, 0.16) inset; transition: border-color 0.2s, background 0.2s; }
#ask::placeholder { color: rgba(240, 240, 240, 0.62); }
#ask:focus { border-color: rgba(185, 185, 185, 0.6); background: rgba(185, 185, 185, 0.1); }
#hint { font-size: 12px; color: rgba(240, 240, 240, 0.62); min-height: 1em; display: flex; align-items: center; gap: 6px; }
#hint .nc-think-word { font-size: 12px; }
#hint .nc-run-time { font-size: 11px; }
#cmds .nc-cmds { margin-top: -6px; max-width: 300px; gap: 1px; }
#cmds .nc-cmd { font-size: 11px; }
${LED_PILL_CSS}
${CHAT_KIT_CSS}
@media (prefers-reduced-motion: reduce) { #stage, #stage.bye { animation: none; } }
</style>
</head>
<body>
<div id="stage">
  <div id="pill"></div>
  <div id="row"><input id="ask" type="text" autocomplete="off" spellcheck="false" placeholder="Ask NeuroClaw..." aria-label="Ask NeuroClaw"></div>
  <div id="hint" aria-live="polite">Enter to ask &middot; Esc to close</div>
  <div id="cmds"></div>
</div>
<script>${LED_PILL_JS}</script>
<script>${CHAT_KIT_CLIENT_JS}</script>
<script>
(function () {
  var stage = document.getElementById('stage'), ask = document.getElementById('ask'), hint = document.getElementById('hint'), cmdsBox = document.getElementById('cmds');
  var pill = ncLed.mount(document.getElementById('pill'));
  var idle = 0, busy = false;
  function leave() {
    stage.classList.add('bye');
    setTimeout(function () { try { window.close(); } catch (e) { /* the launcher closes it too */ } }, 300);
  }
  function rearm() { clearTimeout(idle); idle = setTimeout(function () { if (window.ncChat && ncChat.isOpen()) rearm(); else if (!busy) leave(); }, 25000); }
  document.addEventListener('keydown', function (e) { rearm(); if (e.key === 'Escape') { e.preventDefault(); leave(); } });
  document.addEventListener('pointerdown', rearm);
  // The pill brings up the main window: never the full app inside this little window, and never a browser.
  pill.element.title = 'Open NeuroClaw';
  pill.element.onclick = function () { fetch('/api/open-app', { method: 'POST' }).catch(function () {}).then(leave); };
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  // Enter also works while it is thinking: that message waits, and is asked once the answer before it is there.
  var waiting = [], answers = [], saying = false;
  function sayNext() {
    if (!answers.length) { saying = false; return; }
    saying = true; pill.say(answers.shift(), sayNext);
  }
  function showWaiting() {
    var el = document.getElementById('waiting');
    if (el) el.textContent = waiting.length ? waiting.length + ' waiting' : '';
  }
  ask.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || e.isComposing) return;
    var q = ask.value.trim();
    if (!q) return;
    ask.value = '';
    if (busy) { waiting.push(q); showWaiting(); } else run(q);
  });
  function run(q) {
    busy = true; pill.busy(true);
    // The thinking icon (interface/thinking-icon.ts) beside the word while the reply is made.
    hint.textContent = ''; var nv = null; try { nv = localStorage.getItem('nc-neurons'); } catch (e) { /* blocked */ } hint.appendChild(ncThinkSolid(ncThinkLevel(nv === null || nv === '' ? 50 : Number(nv)), 20)); var w = document.createElement('span'); w.className = 'nc-think-word'; w.textContent = 'Thinking...'; hint.appendChild(w);
    // The run clock: time so far and the time-left guess.
    var clock = ncRunTimer(Date.now(), { kind: 'chat' }); hint.appendChild(clock);
    var line = document.createElement('span'); line.id = 'waiting'; hint.appendChild(line); showWaiting();
    // The commands it runs while it thinks (agent tools, plugins), played in under the hint as they happen.
    var cmds = ncThinkCommands(Date.now(), { max: 2 }); cmdsBox.textContent = ''; cmdsBox.appendChild(cmds);
    fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(nv === null || nv === '' ? { message: q } : { message: q, neurons: Number(nv) }) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || !d.response) { hint.textContent = (d && d.error) || 'No reply.'; return; }
        hint.textContent = 'Open the app (click the pill) for the full reply.';
        // One answer after the other: the next one waits until this one has gone across.
        answers.push(d.response.replace(/[\`*#_>\\[\\]]/g, ''));
        if (!saying) sayNext();
      })
      .catch(function () { hint.textContent = 'Could not reach NeuroClaw. Is it running?'; })
      .then(function () { cmds.stop(); clock.stop(); cmdsBox.textContent = ''; busy = false; pill.busy(false); rearm(); if (waiting.length) run(waiting.shift()); });
  }
  // The emoji button beside the box: the picker fills the little window and Escape closes only the picker.
  document.getElementById('row').appendChild(ncChat.emojiButton(ask, { onPick: rearm }));
  ask.focus(); rearm();
})();
</script>
</body>
</html>`;
}
