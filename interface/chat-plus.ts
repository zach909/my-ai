/**
 * The plus button of the chat page: everything that shapes a message or adds a tool to it sits in one panel behind "+",
 * so the message row is the box, emoji and Send (owner, 2026-12-29: "Move chat ai tools in to a plus button"; 2026-12-31:
 * the options out of sight, just a plus sign that opens them). Ideas and the hive's row show above the box only while they
 * have something to say.
 *
 * The panel only holds the controls. Each keeps its id, its place in storage and what it does, wherever it is made.
 * A dot on the button says that a setting which changes the next reply is on, since it can no longer be seen.
 */

import { NEURON_CLIENT_JS, NEURON_CSS, NEURON_HTML } from './chat-neuron.js';

/** Goes first in the message row. `controls` are the dials and boxes that chat-page.ts and others already make. */
export const plusHtml = (dials: string, boxes: string): string => `<button type="button" id="plus-btn" aria-label="Tools and options" title="Tools and options" aria-haspopup="dialog" aria-controls="plus-panel" aria-expanded="false"><span aria-hidden="true">+</span></button>
  <div id="plus-panel" role="dialog" aria-label="Tools and options" hidden>
    <div class="plus-group" id="plus-tools" role="group" aria-label="Add to this message"><button type="button" class="upload-btn" id="plus-at" title="Add a file, a wiki page, an earlier chat or a message (or type @)">Context</button><button type="button" class="upload-btn" id="plus-pick" title="Pick tools for this message (or type +)">Tools</button><button type="button" class="upload-btn" id="plus-voice" title="Talk to the AI: a rim goes around the screen and it listens. It understands the words you taught it.">Start voice</button></div>
    <div class="plus-group" id="plus-dials" role="group" aria-label="How the AI answers">${dials}</div>
    <div class="plus-group" id="plus-boxes">${boxes}</div>
    ${NEURON_HTML}
  </div>`;

/** Runs in the page, once the other controls are in place: ncPlus.install({ area, before, list }). list(sign) opens the @ or + list. */
export const PLUS_CLIENT_JS = `${NEURON_CLIENT_JS}
var ncPlus = (function () {
  function $(id) { return document.getElementById(id); }
  function install(o) {
    var btn = $('plus-btn'), panel = $('plus-panel'), tools = $('plus-tools');
    ['upload-wrap', 'nc-visual-btn', 'nc-skills-open', 'nc-ideas-btn', 'nc-hive-suggest'].forEach(function (id) { var e = $(id); if (e) tools.appendChild(e); });
    var auto = $('nc-ideas-auto'); if (auto) $('route-wrap').appendChild(auto.parentNode);
    // Sharing the screen or a device (screen-page.ts): off, the button is a tool like the others. While something is
    // shared it stands in the message row, so that it is always in sight and one press ends it.
    ['share-screen-btn', 'share-devices-btn'].forEach(function (id) {
      var e = $(id);
      if (!e) return;
      function put() {
        var live = e.getAttribute('aria-pressed') === 'true', home = live ? o.area : tools;
        if (e.parentNode !== home) home.insertBefore(e, live ? o.before : null);
      }
      put();
      new MutationObserver(put).observe(e, { attributes: true, attributeFilter: ['aria-pressed'] });
    });
    function show(on, back) {
      if (on) { panel.hidden = false; panel.style.maxHeight = Math.max(160, o.area.getBoundingClientRect().top - 20) + 'px'; }
      else panel.hidden = true;
      btn.setAttribute('aria-expanded', String(on));
      if (on) { panel.querySelector('button').focus(); ncNeuron.look(); } else if (back) btn.focus();
    }
    btn.onclick = function () { show(panel.hidden, true); };
    // These open something of their own, so the panel makes room. The dials and boxes leave it open.
    tools.addEventListener('click', function (e) { if (e.target.closest('button')) show(false); });
    $('plus-pick').onclick = function () { o.list('+'); };
    // Voice without a wake phrase (voice-skill.ts begin). With no words taught yet it goes to the page that teaches them.
    $('plus-voice').onclick = function () {
      fetch('/api/voice-skill', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ start: true }) }).then(function (r) { return r.json(); }).then(function (r) {
        if (r.error) ncChat.toast(r.error); else if (!r.started) ncChat.toast('Teach it the words you will say first', 'Open', function () { location.href = '/popup-database'; });
      }).catch(function () { ncChat.toast('Could not start voice.'); });
    };
    $('plus-at').onclick = function () { o.list('@'); };
    document.addEventListener('pointerdown', function (e) { if (!panel.hidden && !panel.contains(e.target) && !btn.contains(e.target)) show(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); show(false, true); } });
    window.addEventListener('resize', function () { if (!panel.hidden) show(false); });

    function mark() {
      var on = [], limit = $('time-limit'), team = $('team-mode');
      if (limit && limit.value.trim()) on.push('answer in ' + limit.value.trim());
      [['route-instant', 'Instant'], ['route-optimize', 'Optimize prompt'], ['route-split', 'Split']].forEach(function (b) { var e = $(b[0]); if (e && e.checked && !e.disabled) on.push(b[1]); });
      if (team && team.value && !team.disabled) on.push(team.options[team.selectedIndex].text);
      btn.classList.toggle('on', on.length > 0);
      var text = 'Tools and options' + (on.length ? '. On: ' + on.join(', ') : '');
      btn.title = text; btn.setAttribute('aria-label', text);
    }
    // After the control's own handler, which may turn another one off.
    function later() { setTimeout(mark, 0); }
    panel.addEventListener('change', later); panel.addEventListener('input', later);
    document.addEventListener('click', later);
    mark();
    ncNeuron.install();
  }
  return { install: install };
})();
`;

export const PLUS_CSS = `${NEURON_CSS}
  #plus-btn {
    position: relative; flex: 0 0 auto; width: 44px; height: 44px; padding: 0;
    background: rgba(242, 242, 242, 0.07); color: var(--text);
    border: 1px solid var(--border); border-radius: 999px;
    font-family: inherit; font-size: 22px; line-height: 1; cursor: pointer;
    transition: all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
  }
  #plus-btn:hover, #plus-btn[aria-expanded=true] { background: rgba(185,185,185, 0.28); }
  #plus-btn span { display: block; transition: transform 0.2s; }
  #plus-btn[aria-expanded=true] span { transform: rotate(45deg); }
  #plus-btn.on::after { content: ''; position: absolute; top: 1px; right: 1px; width: 10px; height: 10px; border-radius: 50%; background: #e4e4e4; }
  #plus-panel {
    position: absolute; z-index: 6; left: 24px; bottom: calc(100% + 8px); box-sizing: border-box;
    width: min(560px, calc(100% - 48px)); overflow-y: auto; padding: 16px;
    display: flex; flex-direction: column; gap: 16px;
    background: rgba(20, 20, 20, 0.97); color: var(--text);
    border: 1px solid var(--border); border-radius: 24px;
    box-shadow: 0 18px 60px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.12);
  }
  #plus-panel[hidden] { display: none; }
  .plus-group { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
  .plus-group + .plus-group { border-top: 1px solid var(--border); padding-top: 16px; }
  #plus-tools { gap: 8px; }
  #plus-tools > button:not([hidden]), #plus-tools .upload-btn { min-height: 44px; padding: 10px 16px; font-size: 13px; }
  #plus-dials > label { width: 100%; }
  #plus-dials > label > .nc-dim { width: 84px; flex: 0 0 auto; }
  #plus-dials input[type=range] { flex: 1 1 auto; width: auto; min-width: 0; }
  #plus-boxes #route-wrap { flex-wrap: wrap; flex: 1 1 auto; min-width: 0; }
  /* Nothing of the last group is left in a chat with several people. */
  body.ncp-on #plus-boxes, body.ncp-on #plus-tools > #nc-ideas-btn, body.ncp-on #plus-tools > #nc-hive-suggest { display: none; }
  /* The row holds little now, so it is told to fill the width. */
  #input-area { width: 100%; box-sizing: border-box; }
  /* A phone: the box gets a line of its own, with the buttons under it and Send at the end. */
  @media (max-width: 600px) { #input { order: -1; flex: 1 0 100%; min-width: 0; box-sizing: border-box; } #send-btn { margin-left: auto; } }
  @media (max-width: 600px) { #plus-panel { left: 12px; width: calc(100% - 24px); } #plus-dials > label, #plus-boxes .route-opt { min-height: 44px; } }
  @media (prefers-reduced-motion: reduce) { #plus-btn, #plus-btn span { transition: none; } }
`;
