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
 * Search actions: while the person types, a list under the box shows what fits (interface/popup-actions.ts): their own
 * answers from the popup database, NeuroClaw's pages, installed apps, and searches. Arrow keys or a click pick one; Enter
 * with nothing picked asks, and an answer in the database comes back at once without the AI. With the voice skill on
 * (interface/voice-skill.ts) a taught phrase picks its action by voice.
 *
 * Woken by voice (`/pill?voice=1`) the window stays hidden and only the line around the screen shows. The same page then runs
 * unseen: it takes the taught words, asks, and always says the answer aloud, or shows it as a desktop notification where no
 * sound can be played. Its questions carry a look around the computer (core/voice-look.ts).
 *
 * It springs in, and closes itself: Escape, the close click, or 25 seconds with nothing typed. Clicking the pill
 * brings up the main NeuroClaw window (POST /api/open-app) and closes the popup. The popup never shows a browser: no
 * page but this one loads in it, no link opens from it, and it has no right-click menu (native/host keeps page
 * windows to their one page). This page does not carry the ring behind it (the marker below keeps the ambient layer off):
 * the window is a few hundred pixels wide and the pill is the whole picture.
 */

import { CHAT_KIT_CLIENT_JS, CHAT_KIT_CSS } from './chat-kit.js';
import { SPEAK_CLIENT_JS } from './voices.js';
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
body { display: grid; place-content: center; grid-template-columns: minmax(0, 324px); gap: 16px; padding: 18px; color: var(--ink); font-family: ui-rounded, 'SF Pro Rounded', system-ui, -apple-system, 'Segoe UI', sans-serif; background: radial-gradient(120% 120% at 50% 20%, rgba(168, 168, 168, 0.22), transparent 60%), radial-gradient(120% 90% at 50% 40%, var(--bg2) 0%, var(--bg) 75%); }
#stage { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; justify-items: center; animation: pop 0.55s cubic-bezier(0.34, 1.56, 0.64, 1) both; }
#stage.bye { animation: bye 0.28s ease-in both; }
@keyframes pop { from { opacity: 0; transform: translateY(10px) scale(0.6); } to { opacity: 1; transform: none; } }
@keyframes bye { to { opacity: 0; transform: translateY(6px) scale(0.6); } }
/* The window is smaller on a small screen: nothing here is wider or taller than it. */
#row { display: flex; max-width: 100%; gap: 8px; align-items: center; }
#row .nc-emoji-btn { min-width: 40px; min-height: 40px; font-size: 18px; }
#ask { width: 240px; min-width: 0; font: inherit; color: var(--ink); background: rgba(244, 244, 244, 0.07); border: 1px solid var(--line); border-radius: 999px; padding: 10px 18px; outline: none; backdrop-filter: blur(26px) saturate(1.5); box-shadow: 0 1px 0 rgba(255, 255, 255, 0.16) inset; transition: border-color 0.2s, background 0.2s; }
#ask::placeholder { color: rgba(240, 240, 240, 0.62); }
#ask:focus { border-color: rgba(185, 185, 185, 0.6); background: rgba(185, 185, 185, 0.1); }
#hint { font-size: 12px; color: rgba(240, 240, 240, 0.62); min-height: 1em; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
#hint .nc-think-word { font-size: 12px; }
#hint .nc-run-time { font-size: 11px; }
#hint .nc-live { flex-basis: 100%; max-height: 4.5em; overflow-y: auto; font-size: 13px; }
#list { width: min(320px, 100%); max-height: min(188px, calc(100vh - 130px)); overflow-y: auto; display: grid; gap: 4px; scrollbar-width: thin; }
#list:empty, #say:empty { display: none; }
#list button { font: inherit; font-size: 13px; text-align: left; color: var(--ink); background: rgba(244, 244, 244, 0.05); border: 1px solid transparent; border-radius: 999px; padding: 7px 14px; cursor: pointer; display: flex; gap: 8px; align-items: baseline; min-width: 0; transition: background 0.2s, border-color 0.2s; }
#list button:hover, #list button[aria-selected="true"] { background: rgba(185, 185, 185, 0.16); border-color: rgba(185, 185, 185, 0.5); }
#list .t { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 0 1 auto; }
#list .d { color: rgba(240, 240, 240, 0.62); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1 1 0; min-width: 30px; }
#say { width: min(320px, 100%); max-height: min(150px, calc(100vh - 130px)); overflow-y: auto; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14px; line-height: 1.45; padding: 12px 16px; border-radius: 24px; background: rgba(244, 244, 244, 0.07); border: 1px solid var(--line); scrollbar-width: thin; }
.finding #pill { display: none; }
#hint button { font: inherit; font-size: 12px; color: #d8d8d8; background: none; border: 1px solid var(--line); border-radius: 999px; padding: 2px 10px; cursor: pointer; }
#cmds .nc-cmds { margin-top: -6px; max-width: min(300px, 100%); gap: 1px; }
#cmds .nc-cmd { font-size: 11px; }
${LED_PILL_CSS}
${CHAT_KIT_CSS}
@media (prefers-reduced-motion: reduce) { #stage, #stage.bye { animation: none; } }
</style>
</head>
<body>
<div id="stage">
  <div id="pill"></div>
  <div id="row"><input id="ask" type="text" autocomplete="off" spellcheck="false" placeholder="Ask or search..." aria-label="Ask NeuroClaw or search actions" role="combobox" aria-expanded="false" aria-controls="list"></div>
  <div id="hint" aria-live="polite">Enter to ask &middot; Esc to close</div>
  <div id="list" role="listbox" aria-label="Actions"></div>
  <div id="say" role="status"></div>
  <div id="cmds"></div>
</div>
<script>${LED_PILL_JS}</script>
<script>${CHAT_KIT_CLIENT_JS}</script>
<script>${SPEAK_CLIENT_JS}</script>
<script>
(function () {
  var stage = document.getElementById('stage'), ask = document.getElementById('ask'), hint = document.getElementById('hint'), cmdsBox = document.getElementById('cmds');
  var pill = ncLed.mount(document.getElementById('pill'));
  var idle = 0, busy = false, unseen = /[?&]voice=1/.test(location.search);
  function leave() {
    stage.classList.add('bye');
    setTimeout(function () { try { window.close(); } catch (e) { /* the launcher closes it too */ } }, 300);
  }
  function rearm() { clearTimeout(idle); idle = setTimeout(function () { if (ncSpeak.on() || (window.ncChat && ncChat.isOpen())) rearm(); else if (!busy) leave(); }, 25000); }
  var listBox = document.getElementById('list'), sayBox = document.getElementById('say'), items = [], picked = -1, asked = 0, typing = 0;
  function post(url, body) { return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) { return r.json(); }); }
  function pick(i) {
    picked = i;
    Array.prototype.forEach.call(listBox.children, function (b, k) { b.setAttribute('aria-selected', k === i ? 'true' : 'false'); if (k === i) b.scrollIntoView({ block: 'nearest' }); });
  }
  function show(list) {
    items = list || []; listBox.textContent = ''; picked = -1;
    items.forEach(function (it) {
      var b = document.createElement('button'), t = document.createElement('span'), d = document.createElement('span');
      b.type = 'button'; b.tabIndex = -1; b.setAttribute('role', 'option'); b.setAttribute('aria-selected', 'false');
      t.className = 't'; t.textContent = it.title; d.className = 'd'; d.textContent = it.detail || '';
      b.appendChild(t); b.appendChild(d); b.onclick = function () { choose(it); }; listBox.appendChild(b);
    });
    ask.setAttribute('aria-expanded', items.length ? 'true' : 'false');
    stage.classList.toggle('finding', items.length > 0 || !!sayBox.textContent);
  }
  /* Reads a reply aloud when that is switched on (/voices). A window that may not play sound still shows the text. */
  function aloud(text, extra) {
    ncSpeak.say(text, unseen ? {} : extra).catch(function () {
      hint.textContent = 'This window could not play the sound.';
      if (unseen) return post('/api/voice-skill', { show: text }).catch(function () { /* nothing left to say it with */ });
    }).then(rearm);
  }
  /* What went wrong. With no window to read it in, it is said. */
  function trouble(text) { hint.textContent = text; if (unseen) aloud(text, {}); }
  function tell(text) { sayBox.textContent = text || ''; show([]); }
  function clearList() { ncSpeak.stop(); asked++; clearTimeout(typing); tell(''); }
  function choose(it) {
    if (busy) return;
    if (it.say) { asked++; tell(it.say); aloud(it.say, { where: 'popup' }); ask.focus(); return; }
    runAction(it.id, ask.value);
  }
  function runAction(id, q) {
    var mine = ++asked; clearTimeout(typing); rearm(); hint.textContent = 'One moment...';
    post('/api/popup/run', { id: id, q: q }).then(function (r) {
      if (mine !== asked) return;
      if (r.error) { trouble(r.error); return; }
      hint.textContent = 'Enter to ask, arrows to pick, Esc to go back';
      if (r.close) { leave(); return; }
      if (r.items) { sayBox.textContent = ''; show(r.items); } else if (r.say) tell(r.say);
      if (r.speak) aloud(r.speak, {}); else if (r.say) aloud(r.say, { where: 'popup' });
      else if (unseen && r.items) aloud(r.items.length ? 'I found: ' + r.items.slice(0, 3).map(function (it) { return it.title; }).join('. ') : 'I found nothing.', {});
      ask.focus();
    }).catch(function () { trouble('Could not reach NeuroClaw. Is it running?'); });
  }
  ask.addEventListener('input', function () {
    clearTimeout(typing); var mine = ++asked, q = ask.value.trim();
    if (!q) { clearList(); return; }
    typing = setTimeout(function () {
      fetch('/api/popup/search?q=' + encodeURIComponent(q)).then(function (r) { return r.json(); })
        .then(function (d) { if (mine === asked && !busy) { sayBox.textContent = ''; show(d.items); } }).catch(function () { /* the box still asks */ });
    }, 100);
  });
  document.addEventListener('keydown', function (e) {
    rearm();
    if (e.key !== 'Escape') return;
    e.preventDefault();
    // The first Escape goes back from a list or an answer, the next one closes.
    if (!busy && (items.length || sayBox.textContent)) { clearList(); ask.value = ''; ask.focus(); } else leave();
  });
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
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && items.length) { e.preventDefault(); pick(e.key === 'ArrowDown' ? (picked + 1) % items.length : picked < 1 ? items.length - 1 : picked - 1); return; }
    if (e.key !== 'Enter' || e.isComposing) return;
    if (!busy && picked >= 0 && items[picked]) { e.preventDefault(); choose(items[picked]); return; }
    var q = ask.value.trim();
    if (!q) return;
    clearList(); ask.value = '';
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
    // The reply, live, while it is written.
    var turn = 'p' + Date.now().toString(36) + '-' + Array.from(crypto.getRandomValues(new Uint8Array(12)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    var words = document.createElement('div'); words.className = 'nc-live'; words.hidden = true; hint.appendChild(words);
    // The Hive box of the chat page counts here too (on unless it was switched off there).
    var hive = true; try { hive = localStorage.getItem('nc-route-hive') !== '0'; } catch (e) { /* blocked */ }
    var quiet = ncLiveReply(turn, words, function () { w.textContent = 'Writing...'; hint.scrollTop = hint.scrollHeight; });
    fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ message: q, popup: true, voice: unseen, turn: turn, hive: hive }, nv === null || nv === '' ? {} : { neurons: Number(nv) })) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || !d.response) { trouble((d && d.error) || 'No reply.'); return; }
        aloud(d.response, { where: 'popup' });
        if (d.details && d.details.madeBy && d.details.madeBy.writer === 'database') { hint.textContent = 'From your database.'; tell(d.response); return; }
        hint.textContent = 'Open the app (click the pill) for the full reply.';
        // One answer after the other: the next one waits until this one has gone across.
        answers.push(d.response.replace(/[\`*#_>\\[\\]]/g, ''));
        if (!saying) sayNext();
      })
      .catch(function () { trouble('Could not reach NeuroClaw. Is it running?'); })
      .then(function () { quiet(); cmds.stop(); clock.stop(); cmdsBox.textContent = ''; busy = false; pill.busy(false); rearm(); if (waiting.length) run(waiting.shift()); });
  }
  // The emoji button beside the box: the picker fills the little window and Escape closes only the picker.
  document.getElementById('row').appendChild(ncChat.emojiButton(ask, { onPick: rearm }));
  // The voice skill: say what woke the popup (with a way to correct it), then run any taught phrase heard from now on.
  var seen = -1;
  /* What one taught phrase does here: write its words, take the last ones out, ask, or run an action. */
  var said = [];
  function spoken(h) {
    rearm();
    if (h.does === 'wake') return;
    if (h.does !== 'type' && h.does !== 'undo' && h.does !== 'send') { runAction(h.does, ''); return; }
    if (h.does === 'send') { said = []; ask.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return; }
    if (h.does === 'type') { ask.value = (ask.value.replace(/\\s+$/, '') + ' ' + h.say).trim(); said.push(h.say); }
    else {
      var gone = said.pop();
      if (gone && ask.value.slice(-gone.length) === gone) ask.value = ask.value.slice(0, -gone.length).trim();
      else ask.value = ask.value.trim().replace(/(^|\\s+)\\S+$/, '');
    }
    ask.dispatchEvent(new Event('input'));
  }
  function listen(first) {
    fetch('/api/voice-skill').then(function (r) { return r.ok ? r.json() : null; }).then(function (v) {
      if (!v || !v.on) return;
      var last = v.last;
      if (first) {
        seen = last ? last.seq : 0;
        if (last && last.does === 'wake' && v.now - last.at < 15000) {
          hint.textContent = 'Heard "' + last.say + '".';
          var no = document.createElement('button'); no.type = 'button'; no.textContent = 'I did not say that';
          no.onclick = function () { post('/api/voice-skill', { notThat: true }).then(function () { hint.textContent = 'Learned.'; setTimeout(leave, 700); }).catch(leave); };
          hint.appendChild(no);
        } else if (v.listening) hint.textContent = 'Listening. Type, or say words you taught it.';
      } else {
        v.heard.filter(function (h) { return h.seq > seen; }).forEach(function (h) { seen = h.seq; if (!busy && !(unseen && ncSpeak.on())) spoken(h); }); // not its own voice
      }
      setTimeout(listen, 500);
    }).catch(function () { /* no voice, the popup works the same */ });
  }
  listen(true);
  ask.focus(); rearm();
})();
</script>
</body>
</html>`;
}
