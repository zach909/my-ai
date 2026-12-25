/** The page of the text to voice net skill (/voices): type something, hear it in any voice, pick one, or make your own. */
import { VOICE_DIALS } from '../models && skills/core/voice-box.js';
import { SPEAK_CLIENT_JS } from './voices.js';

const LABELS: Record<keyof typeof VOICE_DIALS, [string, string, string]> = {
  pitch: ['Pitch', 'low', 'high'], size: ['Mouth size', 'giant', 'child'], speed: ['Speed', 'slow', 'fast'], melody: ['Melody', 'flat', 'lively'],
  breath: ['Breath', 'clean', 'airy'], rough: ['Roughness', 'smooth', 'raspy'], bright: ['Brightness', 'dull', 'sharp'], wobble: ['Wobble', 'steady', 'shaky'],
  whisper: ['Whisper', 'none', 'only'], robot: ['Robot', 'none', 'a lot'], echo: ['Echo', 'none', 'a cave'],
};
const DIALS = Object.entries(VOICE_DIALS).map(([id, [lo, hi]]) => ({ id, lo, hi, label: LABELS[id as keyof typeof VOICE_DIALS] }));

export const VOICES_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Voices</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; min-height:100vh; background:#0e0e0e; color:#f0f0f0; font-family: ui-rounded, 'SF Pro Rounded', system-ui, -apple-system, 'Segoe UI', sans-serif; }
  main { position:relative; z-index:2; max-width:920px; margin:0 auto; padding:28px 16px 60px; display:grid; gap:14px; }
  h1 { font-size:22px; margin:6px 8px 0; } h2 { font-size:16px; margin:0; } h3 { font-size:13px; font-weight:500; margin:8px 6px 0; color:rgba(240,240,240,.62); }
  .panel { padding:20px 22px; border-radius:32px; display:grid; gap:12px; }
  .note { font-size:13px; line-height:1.5; }
  .line { display:flex; flex-wrap:wrap; gap:10px; align-items:center; }
  .grow { flex:1 1 200px; min-width:0; }
  textarea.nc-input { width:100%; box-sizing:border-box; border-radius:24px; min-height:76px; resize:vertical; font:inherit; font-size:15px; }
  .grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(176px,1fr)); gap:8px; }
  .voice { font:inherit; color:inherit; text-align:left; cursor:pointer; padding:12px 16px; border-radius:24px; background:rgba(244,244,244,.05); border:1px solid rgba(235,235,235,.14); display:grid; gap:2px; transition:background .2s, border-color .2s; }
  .voice:hover { background:rgba(185,185,185,.14); } .voice:focus-visible { outline:2px solid rgba(185,185,185,.8); outline-offset:2px; }
  .voice[aria-pressed="true"] { background:rgba(216,216,216,.2); border-color:rgba(216,216,216,.7); }
  .voice b { font-weight:600; font-size:14px; } .voice span { font-size:12px; color:rgba(240,240,240,.62); }
  .dials { display:grid; grid-template-columns:repeat(auto-fill,minmax(230px,1fr)); gap:12px 20px; }
  .dial { display:grid; gap:4px; font-size:13px; } .dial input { width:100%; accent-color:#d8d8d8; } .ends { display:flex; justify-content:space-between; font-size:11px; color:rgba(240,240,240,.62); }
  .check { display:flex; gap:10px; align-items:center; font-size:14px; min-height:32px; } .check input { width:18px; height:18px; accent-color:#d8d8d8; }
  #num { width:130px; } #status { font-size:13px; min-height:1.2em; margin:0 8px; } .bad { color:#ff9aa8; }
</style>
</head>
<body class="nc-soft">
<main>
  <h1>Voices</h1>
  <section class="nc-glass panel">
    <textarea class="nc-input" id="text" maxlength="5000" aria-label="Text to say">Hello! This is my voice. What would you like to do today?</textarea>
    <div class="line"><button class="nc-btn primary" id="say">Say it</button><button class="nc-btn" id="stop">Stop</button><span class="note nc-dim" id="now"></span></div>
    <label class="check"><input type="checkbox" id="chat"> Read every reply aloud in the chat</label>
    <label class="check"><input type="checkbox" id="popup"> Read replies aloud in the Ctrl+Alt+Space popup</label>
    <div class="nc-dim note">Made on this computer by our own small net and voice model, with no recordings of anyone. It sounds like a machine. English only.</div>
  </section>
  <section class="nc-glass panel">
    <h2>Pick a voice</h2>
    <div class="nc-dim note">Click one to hear it. The one you clicked last speaks from now on.</div>
    <div id="voices"></div>
    <h3>By number</h3>
    <div class="line"><input class="nc-input" id="num" type="number" min="1" max="999999999" placeholder="Any number" aria-label="Voice number"><button class="nc-btn" id="usenum">Use this number</button><button class="nc-btn" id="surprise">Surprise me</button><span class="nc-dim note">Every number is its own voice, always the same one.</span></div>
  </section>
  <section class="nc-glass panel">
    <h2>Make your own</h2>
    <div class="nc-dim note">Starts from the voice you picked. Move a slider and let go to hear it.</div>
    <div class="dials" id="dials"></div>
    <div class="line"><input class="nc-input grow" id="name" maxlength="40" placeholder="Name it" aria-label="Name of your voice"><button class="nc-btn primary" id="save">Save</button><button class="nc-btn" id="forget" hidden>Delete this voice</button></div>
  </section>
  <div id="status" class="nc-dim" role="status"></div>
</main>
<script>${SPEAK_CLIENT_JS}</script>
<script>
(function () {
  var DIALS = ${JSON.stringify(DIALS)};
  var $ = function (id) { return document.getElementById(id); };
  var state = null, dials = {}, changed = false;
  function status(t, bad) { $('status').textContent = t || ''; $('status').className = bad ? 'bad' : 'nc-dim'; }
  function fail(e) { status(e.message, true); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function change(body) {
    return fetch('/api/voices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'That did not work.'); return j; }); }).then(draw);
  }
  function hear() { status(''); return ncSpeak.say($('text').value, { dials: dials }).catch(fail); }
  function pick(id) { return change({ voice: id }).then(hear).catch(fail); }
  function draw(s) {
    state = s; dials = {}; changed = false; for (var k in s.chosen.dials) dials[k] = s.chosen.dials[k];
    $('chat').checked = s.chat; $('popup').checked = s.popup;
    var box = $('voices'), groups = {}, order = []; box.textContent = '';
    s.voices.forEach(function (v) { if (!groups[v.group]) { groups[v.group] = []; order.push(v.group); } groups[v.group].push(v); });
    order.forEach(function (g) {
      box.appendChild(el('h3', '', g)); var grid = el('div', 'grid'); box.appendChild(grid);
      groups[g].forEach(function (v) {
        var b = el('button', 'voice'); b.type = 'button'; b.dataset.id = v.id; b.setAttribute('aria-pressed', v.id === s.chosen.id ? 'true' : 'false');
        b.appendChild(el('b', '', v.name)); b.appendChild(el('span', '', v.about)); b.onclick = function () { pick(v.id); }; grid.appendChild(b);
      });
    });
    var own = s.chosen.group === 'Yours'; $('forget').hidden = !own; $('name').value = own ? s.chosen.name : '';
    if (/^n[0-9]+$/.test(s.chosen.id)) $('num').value = s.chosen.id.slice(1);
    now(); DIALS.forEach(function (d) { $('d-' + d.id).value = dials[d.id]; });
  }
  function now() { $('now').textContent = 'Voice: ' + state.chosen.name + (changed ? ' (changed, not saved)' : ''); }
  DIALS.forEach(function (d) {
    var l = el('label', 'dial', d.label[0]), i = el('input'), ends = el('div', 'ends');
    i.type = 'range'; i.id = 'd-' + d.id; i.min = d.lo; i.max = d.hi; i.step = 'any'; i.oninput = function () { dials[d.id] = Number(i.value); changed = true; now(); }; i.onchange = hear;
    ends.appendChild(el('span', '', d.label[1])); ends.appendChild(el('span', '', d.label[2])); l.appendChild(i); l.appendChild(ends); $('dials').appendChild(l);
  });
  $('say').onclick = hear; $('stop').onclick = ncSpeak.stop;
  $('chat').onchange = function () { change({ chat: $('chat').checked }).catch(fail); };
  $('popup').onchange = function () { change({ popup: $('popup').checked }).catch(fail); };
  $('usenum').onclick = function () { var n = Math.floor(Number($('num').value)); if (!(n >= 1 && n <= 999999999)) { status('Type a number from 1 to 999999999.', true); return; } pick('n' + n); };
  $('surprise').onclick = function () { pick('n' + (1 + Math.floor(Math.random() * 999999999))); };
  $('save').onclick = function () { change({ save: { name: $('name').value, dials: dials } }).then(function () { status('Saved. It speaks from now on.'); }).catch(fail); };
  $('forget').onclick = function () { change({ forget: state.chosen.id }).then(function () { status('Deleted.'); }).catch(fail); };
  fetch('/api/voices').then(function (r) { return r.json(); }).then(draw).catch(fail);
})();
</script>
</body>
</html>`;
