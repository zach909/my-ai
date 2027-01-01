/**
 * The team mode picker of the chat page: one box with the five ways to put more work on a message
 * (models && skills/core/team-modes.ts), and a line above the message box that says which one is on, what it does and how
 * long it is likely to take on this computer (GET /api/run-clock?modes=1). Off until picked; kept in this browser only.
 *
 *   ncTeamMode.now()       the picked mode's id, or undefined
 *   ncTeamMode.draw()      the page's other boxes changed
 *   ncTeamMode.refresh()   ask for the times again (after a reply) and draw the line
 *   ncTeamMode.nameOf(id)  "Swarm"
 *   ncTeamMode.pick(id)    pick a mode ('' for one AI)
 *   ncTeamMode.list()      every mode with what it does and the time to expect, for the collaborate panel
 */
import { TEAM_MODES } from '../models && skills/core/team-modes.js';

export const TEAM_MODE_CSS = `
  #team-mode { font: inherit; font-size: 12px; color: var(--text); background: rgba(240,240,240,.07); border: 1px solid var(--border); border-radius: 999px; padding: 6px 12px; cursor: pointer; }
  #team-mode option { background: #151515; color: #f0f0f0; }
  #team-mode.on { color: #d8d8d8; background: rgba(185,185,185,.16); border-color: rgba(185,185,185,.5); }
  #team-mode:disabled { opacity: .4; cursor: default; }
  #team-mode-note { display: flex; align-items: center; gap: 12px; margin: 0 20px 8px; padding: 8px 8px 8px 16px; font-size: 13px; line-height: 1.4; border: 1px solid var(--border); border-radius: 24px; background: rgba(21,21,21,.86); backdrop-filter: blur(26px) saturate(1.5); }
  #team-mode-note[hidden], body.ncp-on #team-mode-note { display: none; }
  #team-mode-note > span { flex: 1 1 auto; min-width: 0; }
  #team-mode-note b { font-weight: 600; }
  #team-mode-off { flex: 0 0 auto; font: inherit; font-size: 12px; color: var(--text); background: rgba(240,240,240,.07); border: 1px solid var(--border); border-radius: 999px; padding: 6px 14px; cursor: pointer; }
  #team-mode-off:hover { background: rgba(185,185,185,.28); }
  @media (max-width: 600px) { #team-mode, #team-mode-off { min-height: 44px; } #team-mode { font-size: 16px; } #team-mode-note { margin: 0 12px 8px; } }
`;

export const TEAM_MODE_HTML = `<select id="team-mode" aria-label="Team mode: how many AIs work on a message" title="Team mode: put more work on each message, in one of five ways. Slower. Not used with Instant, nor for a message of under four words."><option value="">One AI</option>${TEAM_MODES.map((m) => `<option value="${m.id}">${m.name}</option>`).join('')}</select>`;

export const TEAM_MODE_NOTE_HTML = `<div id="team-mode-note" role="status" hidden><span></span><button type="button" id="team-mode-off">Turn off</button></div>`;

/** Runs in the page, after chat-kit's (ncSpan). */
export const TEAM_MODE_CLIENT_JS = `
window.ncTeamMode = (function () {
  var MODES = ${JSON.stringify(TEAM_MODES)};
  var pick = document.getElementById('team-mode'), note = document.getElementById('team-mode-note');
  var instant = document.getElementById('route-instant'), split = document.getElementById('route-split'), hive = document.getElementById('route-hive');
  var times = {}, modelOff = false;
  function find(id) { return MODES.find(function (m) { return m.id === id; }); }
  function now() { return instant.checked ? undefined : pick.value || undefined; }
  function howLong(m) {
    var t = times[m.id], n = m.replies[0] + ' to ' + m.replies[1] + ' answers';
    if (modelOff) return 'It needs Kimi, which is off (Settings > General > AI model). Until then your own network answers alone.';
    if (!t || !t.ms) return 'It writes ' + n + ', so expect it to take at least that many times as long.';
    return t.from === 'own' ? 'About ' + ncSpan(t.ms, 'minutes') + ', going by the last times.' : 'At least ' + ncSpan(t.ms, 'minutes') + ': it writes ' + n + ', often longer ones than usual.';
  }
  function draw() {
    var m = find(now());
    pick.disabled = instant.checked;
    pick.classList.toggle('on', !!m);
    // The mode decides who does what, so Split and Hive have nothing to do.
    split.disabled = hive.disabled = instant.checked || !!m;
    note.hidden = !m;
    if (window.ncCollab) ncCollab.draw();
    if (!m) return;
    var text = note.firstChild, name = document.createElement('b');
    name.textContent = m.name;
    text.textContent = '';
    text.append(name, ' is on. ' + m.what + ' ' + howLong(m));
  }
  function refresh() {
    return fetch('/api/run-clock?modes=1').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { if (d && d.modes) { times = d.modes; modelOff = d.modelOff === true; } draw(); }).catch(function () {});
  }
  function keep() { try { localStorage.setItem('nc-team-mode', pick.value); } catch (e) { /* not saved */ } draw(); }
  try { var saved = localStorage.getItem('nc-team-mode'); if (find(saved)) pick.value = saved; } catch (e) { /* storage may be blocked */ }
  pick.addEventListener('change', keep);
  document.getElementById('team-mode-off').addEventListener('click', function () { pick.value = ''; keep(); pick.focus(); });
  draw(); refresh();
  function set(id) { pick.value = find(id) ? id : ''; keep(); }
  function list() { return MODES.map(function (m) { return { id: m.id, name: m.name, what: m.what, time: modelOff ? '' : howLong(m) }; }); }
  return { now: now, pick: set, list: list, draw: draw, refresh: refresh, modelOff: function () { return modelOff; }, nameOf: function (id) { var m = find(id); return m ? m.name : ''; } };
})();
`;
