/**
 * What Ctrl+Alt+Space, or a wake phrase, brings up anywhere on the desktop (scripts/popup.mjs): an orange and green rim
 * around the screen, and nothing else until a key is pressed.
 *
 * Owner, 2026-12-31: "I wanted an outside rim around the screen of orange and green. Green is the AI. When it talks, it
 * blows up, it like ripples. And then when human talks, the orange ripples. And if you want to type to it, all you have to
 * do is hit your keyboard and a chat pops up without any of the other stuff around it."
 *
 * So this window is see-through (`--bare`, native/host/gtk.rs) and empty at first; it only has the keyboard. The first key
 * brings up the chat: a box, and what was said above it. Clicks beside the chat go to whatever is behind it. The question
 * goes through POST /api/chat like any typed message, and the answer shows live.
 *
 * The rest is behind the + in the box (or the down arrow): search actions for what is typed (interface/popup-actions.ts),
 * voice without a wake phrase, the main window (POST /api/open-app) and emoji. An answer in the popup database comes back at once without the AI. With
 * the voice skill on (interface/voice-skill.ts) a taught phrase picks its action by voice.
 *
 * The rim is drawn by the window program (native/host/screen_line.rs). This page tells it who is talking and how loud:
 * ncSpeak for the AI's voice, GET /api/voice-skill/level for the person's. An answer that is only written ripples too.
 *
 * Woken by voice (`/pill?voice=1`) it takes the taught words, asks, and says the answer aloud, or shows it as a desktop
 * notification where no sound can be played. Its questions carry a look around the computer (core/voice-look.ts). Once a key is
 * pressed it is the same as the typed chat.
 *
 * `box=1`: the box is there from the start (the rim is switched off). `solid=1`: the same, on a desktop without see-through
 * windows. The box also comes by itself when the desktop did not give this window the keyboard, so it can be clicked.
 *
 * It closes itself: Escape, or 25 seconds with nothing typed. It never shows a browser: no page but this one loads in it, no
 * link opens from it, and it has no right-click menu. The ambient ring is kept off (the marker below).
 */

import { CHAT_KIT_CLIENT_JS, CHAT_KIT_CSS } from './chat-kit.js';
import { SPEAK_CLIENT_JS } from './voices.js';

export function pillPage(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0e0e0e">
<title>NeuroClaw</title>
<!-- data-nc-ambient="1": the window is see-through, so the ring is not added. -->
<style>
:root { --bg: #0e0e0e; --bg2: #151515; --accent: #b9b9b9; --soft: #d8d8d8; --ink: #f0f0f0; --line: rgba(235, 235, 235, 0.2); }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; overflow: hidden; background: transparent; }
body { color: var(--ink); font-family: ui-rounded, 'SF Pro Rounded', system-ui, -apple-system, 'Segoe UI', sans-serif; display: flex; flex-direction: column; justify-content: flex-end; }
body.solid { background: var(--bg); }
#stage { display: flex; flex-direction: column; justify-content: flex-end; gap: 8px; min-height: 0; max-height: 100%; padding: 14px; animation: pop 0.3s cubic-bezier(0.34, 1.56, 0.64, 1) both; }
/* Nothing to see yet, but the box has the keyboard. */
#stage.away { opacity: 0; animation: none; pointer-events: none; }
#stage.bye { animation: bye 0.2s ease-in both; }
@keyframes pop { from { opacity: 0; transform: translateY(10px) scale(0.94); } to { opacity: 1; transform: none; } }
@keyframes bye { to { opacity: 0; transform: translateY(6px) scale(0.94); } }
/* What is behind it is the person's own screen, so everything here is solid enough to read on any of it. */
#row, #list, .say, #hint:not(:empty) { background: rgba(18, 18, 18, 0.96); border: 1px solid var(--line); box-shadow: 0 1px 0 rgba(255, 255, 255, 0.12) inset, 0 4px 12px rgba(0, 0, 0, 0.45); }
#row { flex: none; display: flex; gap: 4px; align-items: center; border-radius: 999px; padding: 4px 16px 4px 4px; }
#row:focus-within { border-color: rgba(185, 185, 185, 0.6); }
#more { flex: none; width: 40px; height: 40px; font: inherit; font-size: 20px; line-height: 1; color: var(--ink); background: none; border: 0; border-radius: 999px; cursor: pointer; }
#more:hover, #more[aria-expanded="true"] { background: rgba(185, 185, 185, 0.28); }
#ask { flex: 1 1 auto; width: 0; min-width: 0; font: inherit; color: var(--ink); background: none; border: 0; padding: 10px 0; outline: none; }
#ask::placeholder { color: rgba(240, 240, 240, 0.62); }
#row .nc-emoji-btn { display: none; }
#hint:empty, #list:empty, #say:empty, #log:empty { display: none; }
#hint { flex: 0 1 auto; min-height: 0; align-self: flex-start; max-width: 100%; overflow-y: auto; scrollbar-width: thin; border-radius: 20px; padding: 8px 14px; font-size: 12px; color: rgba(240, 240, 240, 0.7); display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
#hint .nc-think-word { font-size: 12px; }
#hint .nc-run-time { font-size: 11px; }
#hint .nc-live { flex-basis: 100%; font-size: 14px; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--ink); }
#log { flex: 0 1 auto; min-height: 0; overflow-y: auto; scrollbar-width: thin; display: flex; flex-direction: column; gap: 8px; }
.say { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14px; line-height: 1.45; padding: 10px 14px; border-radius: 20px; max-width: 92%; }
#log .say { flex: none; }
#log .me { align-self: flex-end; background: rgba(46, 46, 46, 0.97); }
#log .ai, #say { align-self: flex-start; }
#say { flex: 0 1 auto; min-height: 44px; overflow-y: auto; scrollbar-width: thin; }
#list { flex: 0 1 auto; min-height: 0; max-height: 240px; overflow-y: auto; display: flex; flex-direction: column; gap: 2px; padding: 6px; border-radius: 24px; scrollbar-width: thin; }
#list button { flex: none; font: inherit; font-size: 13px; text-align: left; color: var(--ink); background: none; border: 1px solid transparent; border-radius: 999px; padding: 7px 14px; cursor: pointer; display: flex; gap: 8px; align-items: baseline; min-width: 0; transition: background 0.2s, border-color 0.2s; }
#list button:hover, #list button[aria-selected="true"] { background: rgba(185, 185, 185, 0.16); border-color: rgba(185, 185, 185, 0.5); }
#list .t { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 0 1 auto; }
#list .d { color: rgba(240, 240, 240, 0.62); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1 1 0; min-width: 30px; }
${CHAT_KIT_CSS}
@media (prefers-reduced-motion: reduce) { #stage, #stage.bye { animation: none; } }
</style>
</head>
<body>
<div id="stage" class="away">
  <div id="log" role="log" aria-label="Chat"></div>
  <div id="say" class="say" role="status"></div>
  <div id="hint" aria-live="polite"></div>
  <div id="list" role="listbox" aria-label="Actions"></div>
  <div id="row"><button type="button" id="more" aria-label="More" title="More" aria-expanded="false">+</button><input id="ask" type="text" autocomplete="off" spellcheck="false" placeholder="Type to NeuroClaw" aria-label="Type to NeuroClaw" role="combobox" aria-expanded="false" aria-controls="list" autofocus></div>
</div>
<script>${CHAT_KIT_CLIENT_JS}</script>
<script>${SPEAK_CLIENT_JS}</script>
<script>
(function () {
  var stage = document.getElementById('stage'), ask = document.getElementById('ask'), hint = document.getElementById('hint'), logBox = document.getElementById('log'), more = document.getElementById('more');
  var idle = 0, busy = false, away = true, voice = /[?&]voice=1/.test(location.search);
  /* Asked by voice, with no chat to read the answer in. */
  function unseen() { return voice && away; }
  /* Asks of the window itself (native/host/common.rs window_ask). Anywhere but in that window there is nobody to ask. */
  window.ncWindow = function (what) { if (location.protocol === 'nc:') fetch('/__window/' + what).catch(function () { /* only the look */ }); };
  function rim(who, digits) { ncWindow('rim?' + who + '=' + digits); }
  ncSpeak.loud = function (digits) { rim('ai', digits); };
  /* Words that are written and not said, as if they were said fast: up to 6 seconds. */
  function written(text) { return Array.from(String(text).slice(0, 180)).filter(function (c, i) { return i % 3 === 0; }).map(function (c) { return c === ' ' ? 2 : 4 + c.charCodeAt(0) % 5; }).join(''); }
  /* The chat comes up at the first key. Clicks reach only what is drawn. */
  var shape = '', watching = 0;
  function drawn() {
    if (away) return;
    var r = stage.getBoundingClientRect(), open = window.ncChat && ncChat.isOpen();
    var now = (open ? [0, 0, 1, 1] : [r.left / innerWidth, r.top / innerHeight, r.width / innerWidth, r.height / innerHeight]).map(function (n) { return Math.max(0, Math.min(1000, Math.round(n * 1000))); }).join(',');
    if (now !== shape) { shape = now; ncWindow('shape?' + now); }
  }
  function reveal() { if (!away) return; away = false; stage.classList.remove('away'); drawn(); if (!watching) watching = setInterval(drawn, 200); }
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
    ask.setAttribute('aria-expanded', String(items.length > 0)); more.setAttribute('aria-expanded', String(items.length > 0));
  }
  /* Reads a reply aloud when that is switched on (/voices). A window that may not play sound still shows the text. */
  function aloud(text, extra) {
    var alone = unseen();
    ncSpeak.say(text, alone ? {} : extra).then(function (said) { if (said === null) rim('ai', written(text)); }).catch(function () {
      hint.textContent = 'This window could not play the sound.'; rim('ai', written(text));
      if (alone) return post('/api/voice-skill', { show: text }).catch(function () { /* nothing left to say it with */ });
    }).then(rearm);
  }
  /* What went wrong. With no window to read it in, it is said. */
  function trouble(text) { hint.textContent = text; if (unseen()) aloud(text, {}); }
  function bubble(who, text) { var b = document.createElement('div'); b.className = 'say ' + who; b.textContent = text; logBox.appendChild(b); logBox.scrollTop = logBox.scrollHeight; }
  /* The newest answer; the one before it moves up into the chat. */
  function tell(text) { if (text && sayBox.textContent) bubble('ai', sayBox.textContent); sayBox.textContent = text || ''; sayBox.scrollTop = 0; shut(); }
  function shut() { listing = false; asked++; clearTimeout(typing); show([]); }
  /* Behind the +: what fits the words in the box, the app itself, and emoji. */
  var listing = false, mine = [
    { title: 'Start voice', detail: 'talk instead of typing', run: startVoice },
    { title: 'Open NeuroClaw', detail: 'the whole app', run: function () { fetch('/api/open-app', { method: 'POST' }).catch(function () {}).then(leave); } },
    { title: 'Emoji', detail: 'put one in the box', run: function () { shut(); emoji.click(); drawn(); } },
  ];
  /* Talk instead of typing: the chat goes away and the rim listens. A key brings the chat back. */
  function startVoice() {
    shut(); rearm();
    post('/api/voice-skill', { start: true, here: true }).then(function (r) {
      if (r.error) { trouble(r.error); return; }
      if (!r.started) { runAction('page:/popup-database', ''); return; } // no words taught yet: that page teaches them
      voice = true; away = true; shape = ''; hint.textContent = ''; stage.classList.add('away'); ncWindow('shape?0,0,0,0');
      if (!heeding) listen(true);
      ask.focus();
    }).catch(function () { trouble('Could not reach NeuroClaw. Is it running?'); });
  }
  function find(now) {
    listing = true; clearTimeout(typing); var at = ++asked, q = ask.value.trim();
    if (!q) { show(mine); return; }
    typing = setTimeout(function () {
      fetch('/api/popup/search?q=' + encodeURIComponent(q)).then(function (r) { return r.json(); })
        .then(function (d) { if (at === asked && !busy) show((d.items || []).concat(mine)); }).catch(function () { if (at === asked) show(mine); });
    }, now ? 0 : 100);
  }
  more.onclick = function () { if (listing) shut(); else find(true); ask.focus(); };
  function choose(it) {
    if (it.run) { it.run(); return; }
    if (busy) return;
    if (it.say) { tell(it.say); aloud(it.say, { where: 'popup' }); ask.focus(); return; }
    runAction(it.id, ask.value);
  }
  function runAction(id, q) {
    var mine = ++asked; clearTimeout(typing); rearm(); hint.textContent = 'One moment...';
    post('/api/popup/run', { id: id, q: q }).then(function (r) {
      if (mine !== asked) return;
      if (r.error) { trouble(r.error); return; }
      hint.textContent = '';
      if (r.close) { leave(); return; }
      if (r.items) { listing = true; show(r.items); } else if (r.say) tell(r.say);
      if (r.speak) aloud(r.speak, {}); else if (r.say) aloud(r.say, { where: 'popup' });
      else if (unseen() && r.items) aloud(r.items.length ? 'I found: ' + r.items.slice(0, 3).map(function (it) { return it.title; }).join('. ') : 'I found nothing.', {});
      ask.focus();
    }).catch(function () { trouble('Could not reach NeuroClaw. Is it running?'); });
  }
  ask.addEventListener('input', function () { reveal(); if (listing) find(); });
  document.addEventListener('keydown', function (e) {
    rearm();
    if (e.key === 'Escape') {
      e.preventDefault();
      // The first Escape goes back from the list or an answer, the next one closes.
      if (listing) shut();
      else if (!busy && sayBox.textContent) { ncSpeak.stop(); tell(''); logBox.textContent = ''; hint.textContent = ''; ask.value = ''; } else { leave(); return; }
      ask.focus(); return;
    }
    // Any other key brings up the chat; the letter itself is already on its way into the box.
    if (away && !e.ctrlKey && !e.altKey && !e.metaKey && ['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'NumLock'].indexOf(e.key) < 0) reveal();
    if (document.activeElement === document.body) ask.focus();
  });
  document.addEventListener('pointerdown', rearm);
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  // Enter also works while it is thinking: that message waits, and is asked once the answer before it is there.
  var waiting = [];
  function showWaiting() {
    var el = document.getElementById('waiting');
    if (el) el.textContent = waiting.length ? waiting.length + ' waiting' : '';
  }
  ask.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown' && !listing) { e.preventDefault(); find(true); return; }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && items.length) { e.preventDefault(); pick(e.key === 'ArrowDown' ? (picked + 1) % items.length : picked < 1 ? items.length - 1 : picked - 1); return; }
    if (e.key !== 'Enter' || e.isComposing) return;
    if (picked >= 0 && items[picked] && (!busy || items[picked].run)) { e.preventDefault(); choose(items[picked]); return; }
    send();
  });
  function send() {
    var q = ask.value.trim();
    if (!q) return;
    ncSpeak.stop(); shut(); ask.value = '';
    if (busy) { waiting.push(q); showWaiting(); } else run(q);
  }
  function run(q) {
    busy = true;
    var alone = unseen();
    if (sayBox.textContent) { bubble('ai', sayBox.textContent); sayBox.textContent = ''; }
    bubble('me', q);
    if (!alone) rim('me', written(q).slice(0, 12));
    // The thinking icon (interface/thinking-icon.ts) beside the word while the reply is made.
    hint.textContent = ''; var nv = null; try { nv = localStorage.getItem('nc-neurons'); } catch (e) { /* blocked */ } hint.appendChild(ncThinkSolid(ncThinkLevel(nv === null || nv === '' ? 50 : Number(nv)), 20)); var w = document.createElement('span'); w.className = 'nc-think-word'; w.textContent = 'Thinking...'; hint.appendChild(w);
    // The run clock: time so far and the time-left guess.
    var clock = ncRunTimer(Date.now(), { kind: 'chat' }); hint.appendChild(clock);
    var line = document.createElement('span'); line.id = 'waiting'; hint.appendChild(line); showWaiting();
    // The reply, live, while it is written.
    var rippled = 0;
    var turn = 'p' + Date.now().toString(36) + '-' + Array.from(crypto.getRandomValues(new Uint8Array(12)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    var words = document.createElement('div'); words.className = 'nc-live'; words.hidden = true; hint.appendChild(words);
    // The Hive box of the chat page counts here too (on unless it was switched off there).
    var hive = true; try { hive = localStorage.getItem('nc-route-hive') !== '0'; } catch (e) { /* blocked */ }
    var quiet = ncLiveReply(turn, words, function () { w.textContent = 'Writing...'; hint.scrollTop = hint.scrollHeight; if (Date.now() - rippled > 500) { rippled = Date.now(); rim('ai', '464646'); } });
    fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ message: q, popup: true, voice: alone, turn: turn, hive: hive }, nv === null || nv === '' ? {} : { neurons: Number(nv) })) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || !d.response) { trouble((d && d.error) || 'No reply.'); return; }
        hint.textContent = '';
        tell(d.response); aloud(d.response, { where: 'popup' });
      })
      .catch(function () { trouble('Could not reach NeuroClaw. Is it running?'); })
      .then(function () { quiet(); clock.stop(); busy = false; rearm(); if (waiting.length) run(waiting.shift()); });
  }
  // Emoji, opened from the list: the picker fills the little window and Escape closes only the picker.
  var emoji = ncChat.emojiButton(ask, { onPick: rearm });
  document.getElementById('row').appendChild(emoji);
  // The voice skill: run any taught phrase heard from now on.
  var seen = -1, heeding = false, hearing = false;
  /* What one taught phrase does here: write its words, take the last ones out, ask, or run an action. */
  var said = [];
  function spoken(h) {
    rearm();
    if (h.does === 'wake') return;
    if (h.does !== 'type' && h.does !== 'undo' && h.does !== 'send') { runAction(h.does, ''); return; }
    if (h.does === 'send') { said = []; send(); return; }
    if (h.does === 'type') { ask.value = (ask.value.replace(/\\s+$/, '') + ' ' + h.say).trim(); said.push(h.say); }
    else {
      var gone = said.pop();
      if (gone && ask.value.slice(-gone.length) === gone) ask.value = ask.value.slice(0, -gone.length).trim();
      else ask.value = ask.value.trim().replace(/(^|\\s+)\\S+$/, '');
    }
    if (listing) find();
  }
  function listen(first) {
    fetch('/api/voice-skill').then(function (r) { return r.ok ? r.json() : null; }).then(function (v) {
      heeding = !!(v && v.on);
      if (!heeding) return;
      if (first) {
        seen = v.last ? v.last.seq : 0;
        if (!hearing) { hearing = true; hear(); }
      } else {
        v.heard.filter(function (h) { return h.seq > seen; }).forEach(function (h) { seen = h.seq; if (!busy && !ncSpeak.on()) spoken(h); }); // not its own voice
      }
      setTimeout(listen, 500);
    }).catch(function () { heeding = false; /* no voice, the popup works the same */ });
  }
  /* The rim moves with the person's voice: each answer comes when there is talk, or after two quiet seconds. */
  function hear() {
    fetch('/api/voice-skill/level').then(function (r) { if (!r.ok) throw new Error('no level'); if (!heeding) throw new Error('off'); return r.json(); }).then(function (d) {
      if (d.level && !ncSpeak.on()) rim('me', String(d.level) + String(d.level));
      hear();
    }).catch(function () { hearing = false; /* the rim just stays still */ });
  }
  listen(true);
  ask.focus(); rearm();
  rim('ai', ''); // ready for a key: the rim may show now
  window.addEventListener('focus', function () { ask.focus(); });
  if (/[?&]solid=1/.test(location.search)) document.body.classList.add('solid');
  if (/[?&](box|solid)=1/.test(location.search)) reveal();
  // Without the keyboard a key press would never arrive: the box shows, to be clicked.
  else if (!voice) setTimeout(function () { if (!document.hasFocus()) reveal(); }, 700);
})();
</script>
</body>
</html>`;
}
