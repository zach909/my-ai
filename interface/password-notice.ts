/**
 * The password notice on the chat page: a line above the message box as soon as what is typed looks like a password, PIN,
 * code or key (models && skills/core/password-detector.ts). Sent like that, the message carries "[password hidden]"
 * instead, on the page, in the saved chat and for the AI. "Send it anyway" lets this one message through as typed.
 *
 *   ncSecrets.typed(text)      the box changed
 *   ncSecrets.clean(text)      -> { text, hidden }  what may be sent, saved or shown
 *   ncSecrets.anyway()         whether "Send it anyway" is on for the message in the box
 *
 * Spliced into the page's template string: no backslashes or backticks in the client code.
 */
import { findSecrets, hideSecrets, passwordDetectorOn } from '../models && skills/core/password-detector.js';

export const PASSWORD_NOTICE_CSS = `
  #nc-secret { position: relative; z-index: 1; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 8px 24px 0; font-size: 13px; color: #f0f0f0; background: rgba(20,23,28,.4); }
  #nc-secret[hidden] { display: none; }
  #nc-secret > span { min-width: 0; overflow-wrap: anywhere; }
  #nc-secret .nc-pill { color: #f0f0f0; background: rgba(240,240,240,.07); border-color: rgba(235,235,235,.2); }
  #nc-secret .nc-pill[aria-pressed="true"] { background: rgba(185,185,185,.28); border-color: rgba(185,185,185,.5); }
`;

export const PASSWORD_NOTICE_HTML = `
<div id="nc-secret" hidden>
  <span id="nc-secret-note" role="status"></span>
  <button type="button" class="nc-pill" id="nc-secret-anyway" aria-pressed="false" title="Let the AI read this message as you typed it">Send it anyway</button>
</div>`;

/** Runs in the page, before its own script. */
export const PASSWORD_NOTICE_CLIENT_JS = `
window.ncSecrets = (function () {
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
      : 'This looks like it has a ' + what + ' in it. It will be hidden from the AI and from the saved chat.';
    if (note.textContent !== says) note.textContent = says;
  }
  btn.addEventListener('click', function () {
    allowed = !allowed;
    btn.setAttribute('aria-pressed', String(allowed));
    var box = document.getElementById('input');
    draw(find(box.value));
    box.focus();
  });
  return {
    typed: function (text) { if (on) draw(text ? find(text) : []); },
    clean: function (text) { return on && text ? hide(text, find(text)) : { text: text, hidden: 0 }; },
    anyway: function () { return allowed; }
  };
})();
`;
