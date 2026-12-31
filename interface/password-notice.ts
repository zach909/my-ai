/**
 * The password notice on the chat page: a line above the message box as soon as what is typed looks like a password, PIN,
 * code or key (models && skills/core/password-detector.ts). Sent like that, the message carries "[password hidden]"
 * instead, on the page, in the saved chat and for the AI. "Send it anyway" lets this one message through as typed.
 *
 *   ncSecrets.typed(text)      the box changed
 *   ncSecrets.clean(text)      -> { text, hidden }  what may be sent, saved or shown
 *   ncSecrets.keep(text)       put its passwords in the password keeper (interface/workbench/passwords.ts), and say so
 *   ncSecrets.anyway()         whether "Send it anyway" is on for the message in the box
 *
 * Spliced into the page's template string: no backslashes or backticks in the client code.
 */
import { savesFound } from './workbench/passwords.js';
import { findSecrets, hideSecrets, passwordDetectorOn } from '../models && skills/core/password-detector.js';

export const PASSWORD_NOTICE_CSS = `
  #nc-secret, #nc-secret-setup { position: relative; z-index: 1; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 8px 24px 0; font-size: 13px; color: #f0f0f0; background: rgba(20,23,28,.4); }
  #nc-secret[hidden], #nc-secret-setup[hidden] { display: none; }
  #nc-secret > span, #nc-secret-setup > span { min-width: 0; overflow-wrap: anywhere; }
  #nc-secret-setup .nc-field { flex: 0 1 220px; min-width: 0; }
  #nc-secret .nc-pill, #nc-secret-setup .nc-pill { color: #f0f0f0; background: rgba(240,240,240,.07); border-color: rgba(235,235,235,.2); }
  #nc-secret .nc-pill[aria-pressed="true"] { background: rgba(185,185,185,.28); border-color: rgba(185,185,185,.5); }
`;

export const PASSWORD_NOTICE_HTML = `
<div id="nc-secret" hidden>
  <span id="nc-secret-note" role="status"></span>
  <button type="button" class="nc-pill" id="nc-secret-anyway" aria-pressed="false" title="Let the AI read this message as you typed it">Send it anyway</button>
</div>
<form id="nc-secret-setup" hidden>
  <span id="nc-secret-setup-note" role="status">Make a passphrase to save the password you typed. It locks your password keeper, and nobody can get it back for you.</span>
  <input type="password" class="nc-field" id="nc-secret-pass" autocomplete="new-password" placeholder="Passphrase (12+ characters)" aria-label="Passphrase">
  <input type="password" class="nc-field" id="nc-secret-again" autocomplete="new-password" placeholder="The same again" aria-label="The same passphrase again">
  <button type="submit" class="nc-pill">Save it</button>
  <button type="button" class="nc-pill" id="nc-secret-no">Do not save</button>
</form>`;

/** Runs in the page, before its own script. */
export const PASSWORD_NOTICE_CLIENT_JS = `
window.ncSecrets = (function () {
  var saves = ${savesFound()};
  var on = ${passwordDetectorOn()};
  var find = (${findSecrets.toString()});
  var hide = (${hideSecrets.toString()});
  var bar = document.getElementById('nc-secret'), note = document.getElementById('nc-secret-note'), btn = document.getElementById('nc-secret-anyway');
  var allowed = false;
  function draw(found) {
    bar.hidden = !found.length;
    if (!found.length) { allowed = false; btn.setAttribute('aria-pressed', 'false'); return; }
    var kinds = [];
    found.forEach(function (f) { if (kinds.indexOf(f.kind) < 0) kinds.push(f.kind); });
    var what = kinds.join(' and ');
    var says = allowed ? 'This message goes to the AI as you typed it, ' + what + ' too.'
      : 'This looks like it has a ' + what + ' in it. ' + (saves && !(window.ncChats && ncChats.incognito()) ? 'It goes in your password keeper. The AI and the saved chat will not get it.' : 'It will be hidden from the AI and from the saved chat.');
    if (note.textContent !== says) note.textContent = says;
  }
  btn.addEventListener('click', function () {
    allowed = !allowed;
    btn.setAttribute('aria-pressed', String(allowed));
    var box = document.getElementById('input');
    draw(find(box.value));
    box.focus();
  });
  var setup = document.getElementById('nc-secret-setup'), pass = document.getElementById('nc-secret-pass'), twice = document.getElementById('nc-secret-again');
  var setupNote = document.getElementById('nc-secret-setup-note'), asks = setupNote.textContent;
  var waiting = []; // typed before there was a keeper: only in this page's memory, and only until this is answered
  function post(body) {
    return fetch('/api/passwords', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) { return r.json(); });
  }
  function told(d) {
    var names = (d.kept || []).map(function (k) { return k.site; }).join(', ');
    if (d.state === 'saved') ncChat.toast('Saved in your password keeper: ' + names + '. The AI did not see it.', 'Undo', function () {
      Promise.all(d.kept.map(function (k) { return post({ action: 'remove', id: k.id }); })).then(function () { ncChat.toast('Taken out again.'); }, function () { ncChat.toast('Could not take it out.'); });
    });
    else if (d.state === 'sealed') ncChat.toast('Saved, locked: ' + names + '. You see it when you unlock your password keeper. The AI did not see it.', 'Open', function () {
      var panel = document.getElementById('nc-auto-panel'), tab = document.querySelector('[data-tab="pw"]');
      if (panel && panel.hidden) document.getElementById('nc-dot').click();
      if (tab) tab.click();
    });
    else ncChat.toast('Hidden from the AI.' + (d.error ? ' Not saved: ' + d.error : ''));
  }
  function keep(text) {
    if (!saves || (window.ncChats && ncChats.incognito())) { ncChat.toast('Hidden from the AI.'); return Promise.resolve(); }
    return post({ action: 'keep', text: text }).then(function (d) {
      if (d.state !== 'setup') { told(d); return; }
      waiting.push(text);
      setupNote.textContent = asks;
      setup.hidden = false;
    }).catch(function () { ncChat.toast('Hidden from the AI. Not saved: the server did not answer.'); });
  }
  function done() { waiting = []; pass.value = twice.value = ''; setup.hidden = true; }
  document.getElementById('nc-secret-no').addEventListener('click', done);
  setup.addEventListener('submit', function (e) {
    e.preventDefault();
    if (pass.value.length < 12) { setupNote.textContent = 'The passphrase needs at least 12 characters.'; return; }
    if (pass.value !== twice.value) { setupNote.textContent = 'The two are not the same.'; return; }
    post({ action: 'unlock', passphrase: pass.value }).then(function (d) {
      if (d.error) { setupNote.textContent = d.error; return; }
      var texts = waiting;
      done();
      texts.forEach(keep);
    }, function () { setupNote.textContent = 'The server did not answer. Try again.'; });
  });
  return {
    keep: keep,
    typed: function (text) { if (on) draw(text ? find(text) : []); },
    clean: function (text) { return on && text ? hide(text, find(text)) : { text: text, hidden: 0 }; },
    anyway: function () { return allowed; }
  };
})();
`;
