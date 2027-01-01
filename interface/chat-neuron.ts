/**
 * "Show more" in the plus menu (chat-plus.ts) and what it opens: the pulsing neuron and the Autonomous switch
 * (interface/workbench/pulse-neuron.ts has the rules; this only shows it). Autonomous off: the neuron is taken off the
 * page, not greyed out. Owner or admin only: for others the whole part stays away.
 *
 * Text nodes only. The script lives inside the page's template string: no backtick, no backslash.
 */

export const NEURON_HTML = `<div class="plus-group" id="plus-more-row" hidden><button type="button" class="upload-btn" id="plus-more-btn" aria-expanded="false" aria-controls="plus-more"><span class="plus-sign" aria-hidden="true">+</span><span id="plus-more-text">Show more</span></button>
      <div id="plus-more" hidden>
        <div id="pn-place"></div>
        <label class="route-opt" for="pn-auto" title="Autonomous: the AI may act by itself each time its neuron fires. Off: the neuron goes away. What it may do without asking is set behind the dot in the top bar."><input type="checkbox" id="pn-auto"><span>Autonomous</span></label>
        <div id="pn-say" class="nc-dim" role="status"></div>
      </div></div>`;

export const NEURON_CLIENT_JS = `
var ncNeuron = (function () {
  function $(id) { return document.getElementById(id); }
  var card = null, timer = null, lastFires = null, asked = 0, shown = 0;
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function make() {
    card = el('div'); card.id = 'pn';
    var cell = el('div', 'pn-cell'); cell.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < 7; i++) { var arm = el('i'); arm.style.transform = 'rotate(' + Math.round(i * 360 / 7) + 'deg)'; cell.appendChild(arm); }
    cell.appendChild(el('b'));
    var side = el('div', 'pn-side'), text = el('div', 'pn-text'), bar = el('div', 'pn-bar');
    text.id = 'pn-text';
    bar.id = 'pn-bar'; bar.setAttribute('role', 'meter'); bar.setAttribute('aria-label', 'Pulse of the neuron');
    bar.appendChild(el('span', 'pn-fill')); bar.appendChild(el('span', 'pn-zero'));
    side.appendChild(text); side.appendChild(bar);
    var go = el('button', 'upload-btn', 'Pulse'); go.type = 'button'; go.id = 'pn-go'; go.title = 'Give the neuron one pulse. Messages and events give it pulses too.';
    go.onclick = function () { ask({ action: 'pulse' }); };
    card.appendChild(cell); card.appendChild(side); card.appendChild(go);
    $('pn-place').appendChild(card);
  }
  var DID = { working: 'Fired. The AI is working on something.', nothing: 'Fired. There was nothing to do.', ran: 'Fired, and did: ', held: 'Fired. It wants your yes first: ', dropped: 'Fired, but dropped: ',
    cap: 'Fired, but it has done all it may do today.', busy: 'Fired while the AI was already working.', killed: 'Fired, but the stop switch is on.', shutdown: 'The security model stopped the AI.', failed: 'Fired, but the work did not finish.', 'no-loop': 'Fired. Start the app again to let it work.' };
  function draw(d) {
    var n = d.neuron;
    $('pn-auto').checked = d.autonomous;
    if (!n) { if (card) { card.remove(); card = null; } lastFires = null; $('pn-say').textContent = 'The neuron is gone: the AI starts nothing by itself from here.'; return; }
    if (!card) make();
    var span = n.threshold - n.rest, zero = -n.rest / span * 100, at = (n.value - n.rest) / span * 100, fill = card.querySelector('.pn-fill'), bar = $('pn-bar');
    fill.style.left = Math.min(zero, at) + '%'; fill.style.width = Math.abs(at - zero) + '%';
    card.querySelector('.pn-zero').style.left = zero + '%';
    card.classList.toggle('resting', n.resting);
    card.style.setProperty('--pn', String(Math.max(0, n.value) / n.threshold));
    bar.setAttribute('aria-valuemin', n.rest); bar.setAttribute('aria-valuemax', n.threshold); bar.setAttribute('aria-valuenow', n.value);
    $('pn-text').textContent = n.resting ? 'Resting at ' + n.value + '. It has to get back to 0 first.' : 'Pulse ' + n.value + '. Fires above ' + n.threshold + '.';
    $('pn-go').disabled = d.stopped;
    if (lastFires !== null && n.fires > lastFires) { card.classList.remove('fired'); void card.offsetWidth; card.classList.add('fired'); }
    lastFires = n.fires;
    var say = d.stopped ? 'The stop switch is on, so pulses do nothing.' : n.did ? DID[n.did] + (n.task || '') : '';
    if ($('pn-say').textContent !== say) $('pn-say').textContent = say;
  }
  // An answer that was overtaken by a later one is not drawn.
  function ask(body) {
    var mine = ++asked;
    return fetch('/api/autonomy' + (body ? '' : '?neuron=1'), body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}).then(function (r) {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    }).then(function (d) { if (mine > shown) { shown = mine; draw(d); } return true; }).catch(function () { if (body) ncChat.toast('That did not work. Try again.'); return false; });
  }
  function open() { return !$('plus-panel').hidden && !$('plus-more').hidden && !document.hidden; }
  function look() {
    clearTimeout(timer);
    if (!open()) return;
    ask().then(function () { clearTimeout(timer); timer = setTimeout(look, 1000); });
  }
  function install() {
    var btn = $('plus-more-btn'), more = $('plus-more');
    fetch('/api/autonomy?neuron=1').then(function (r) { if (r.ok) $('plus-more-row').hidden = false; }).catch(function () {});
    btn.onclick = function () {
      more.hidden = !more.hidden;
      btn.setAttribute('aria-expanded', String(!more.hidden));
      $('plus-more-text').textContent = more.hidden ? 'Show more' : 'Show less';
      if (!more.hidden) ask().then(function () { look(); more.scrollIntoView({ block: 'nearest' }); });
    };
    $('pn-auto').onchange = function () { ask({ action: 'autonomous', on: this.checked }).then(function (ok) { if (!ok) ask(); }); };
    document.addEventListener('visibilitychange', look);
  }
  return { install: install, look: look };
})();
`;

export const NEURON_CSS = `
  #plus-more-row[hidden], #plus-more[hidden] { display: none; }
  #plus-more-btn { min-height: 44px; padding: 10px 16px; font-size: 13px; }
  .plus-sign { display: inline-block; margin-right: 8px; transition: transform 0.2s; }
  #plus-more-btn[aria-expanded=true] .plus-sign { transform: rotate(45deg); }
  #plus-more { flex: 1 0 100%; display: flex; flex-direction: column; gap: 12px; }
  #plus-more .route-opt { min-height: 44px; font-size: 13px; align-self: flex-start; }
  #pn-say { font-size: 13px; overflow-wrap: anywhere; }
  #pn-say:empty, #pn-place:empty { display: none; }
  #pn { --pn: 0; display: flex; align-items: center; gap: 16px; }
  .pn-side { flex: 1 1 auto; min-width: 0; font-size: 13px; }
  #pn-go { min-height: 44px; padding: 10px 16px; font-size: 13px; }
  .pn-cell { position: relative; flex: 0 0 auto; width: 64px; height: 64px; }
  .pn-cell i { position: absolute; left: 31px; top: 2px; width: 2px; height: 30px; transform-origin: 50% 100%; border-radius: 2px; background: linear-gradient(rgba(185,185,185,0.1), rgba(185,185,185,0.75)); }
  .pn-cell b { position: absolute; inset: 16px; border-radius: 50%; background: radial-gradient(circle at 35% 30%, #f0f0f0, #979797 75%); opacity: calc(0.45 + 0.55 * var(--pn));
    box-shadow: 0 0 calc(4px + 22px * var(--pn)) rgba(240,240,240,0.75); transform: scale(calc(0.8 + 0.25 * var(--pn))); transition: all 0.5s cubic-bezier(0.34, 1.56, 0.64, 1); }
  #pn.resting .pn-cell b { opacity: 0.25; box-shadow: none; transform: scale(0.7); }
  #pn.fired .pn-cell { animation: pn-fire 0.9s ease-out; }
  @keyframes pn-fire { 0% { filter: drop-shadow(0 0 0 #8fe3a8); transform: scale(1); } 20% { filter: drop-shadow(0 0 18px #8fe3a8) brightness(1.6); transform: scale(1.25); } 100% { filter: none; transform: scale(1); } }
  .pn-bar { position: relative; height: 10px; margin-top: 8px; border: 1px solid var(--border); border-radius: 999px; overflow: hidden; }
  .pn-fill { position: absolute; top: 0; bottom: 0; background: #d8d8d8; transition: left 0.5s, width 0.5s; }
  #pn.resting .pn-fill { background: #777; }
  .pn-zero { position: absolute; top: 0; bottom: 0; width: 1px; background: rgba(240,240,240,0.62); }
  @media (prefers-reduced-motion: reduce) { .pn-cell b, .pn-fill, .plus-sign { transition: none; } #pn.fired .pn-cell { animation: none; } }
`;
