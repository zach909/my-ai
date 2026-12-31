/**
 * The hive mind's row on the chat page: Suggest a message, Vote, Submit (models && skills/core/hive-tools.ts, POST
 * /api/chat/hive). Nothing runs until one is pressed or typed, and nothing is sent until Submit.
 *
 *   /suggest                      each mind suggests a message
 *   /vote                         the minds vote on the messages shown
 *   /vote Which is best: a | b    the minds vote on your own choices
 *   /submit, /submit 2            send the picked one, or number 2
 *
 *   ncHive.command(text)   true when it was one of these
 * Suggest a message sits behind the plus button (chat-plus.ts). The row shows once the hive has something to say.
 *
 *   ncHive.on()            whether the hive's tools are on
 *   ncHive.stop()          end a round of the minds. False when none is running
 *   ncHive.clear()         the chat has moved on
 *
 * Spliced into the page's template string: no backslashes or backticks in the client code.
 */
export const HIVE_BAR_CSS = `
  #nc-hive { position: relative; z-index: 1; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 24px 0; background: rgba(20,23,28,.4); backdrop-filter: blur(30px); font-size: 13px; }
  #nc-hive[hidden], body.ncp-on #nc-hive, #nc-hive:has(> #nc-hive-note:empty):has(> #nc-hive-list:empty) { display: none; }
  #nc-hive .nc-pill { color: #f0f0f0; background: rgba(240,240,240,.07); border-color: rgba(235,235,235,.2); }
  #nc-hive .nc-pill:hover:enabled { background: rgba(185,185,185,.28); }
  #nc-hive .nc-pill.primary, #nc-hive .nc-pill[aria-pressed="true"] { color: #d8d8d8; background: rgba(185,185,185,.16); border-color: rgba(185,185,185,.5); }
  #nc-hive .nc-pill:disabled { opacity: .4; cursor: default; transform: none; }
  #nc-hive-list { display: flex; flex-wrap: wrap; gap: 8px; flex: 1 1 100%; max-height: 30vh; overflow-y: auto; }
  #nc-hive-list:empty { display: none; }
  #nc-hive-list .nc-pill { display: inline-flex; align-items: center; gap: 8px; max-width: 100%; border-radius: 20px; text-align: left; }
  #nc-hive-list .nc-pill > span { min-width: 0; overflow-wrap: anywhere; }
  #nc-hive-list .nc-pill > small { flex: none; opacity: .7; }
  @media (max-width: 520px) { #nc-hive-list { max-height: 22vh; } }
`;

export const HIVE_BAR_HTML = `
<div id="nc-hive" role="group" aria-label="Hive mind" hidden>
  <span class="nc-dim">Hive</span>
  <button type="button" class="upload-btn" id="nc-hive-suggest" hidden title="Each mind suggests a message you could send next (/suggest)">Suggest a message</button>
  <button type="button" class="nc-pill" id="nc-hive-vote" disabled title="The minds vote on the messages shown (/vote). Your own choices: /vote Which is best: tea | coffee">Vote</button>
  <button type="button" class="nc-pill" id="nc-hive-submit" disabled title="Send the picked message (/submit)">Submit</button>
  <button type="button" class="nc-pill stop" id="nc-hive-stop" hidden>Stop</button>
  <span id="nc-hive-note" class="nc-dim" role="status"></span>
  <div id="nc-hive-list" role="group" aria-label="Messages from the hive"></div>
</div>`;

/** Runs in the page, after its own script (chatHistory, wireText, newTurnId, sendMessage). */
export const HIVE_BAR_CLIENT_JS = `
window.ncHive = (function () {
  var $ = function (id) { return document.getElementById(id); };
  var bar = $('nc-hive'), list = $('nc-hive-list'), note = $('nc-hive-note');
  var suggestBtn = $('nc-hive-suggest'), voteBtn = $('nc-hive-vote'), submitBtn = $('nc-hive-submit'), stopBtn = $('nc-hive-stop');
  var items = [], picked = -1, running = null, at = '', question = '';
  // Which chat, and how far it is: what the hive said about one place is not for another.
  function place() {
    var c = window.ncChats && ncChats.current(), last = chatHistory[chatHistory.length - 1];
    return (c ? c.id : '') + '/' + chatHistory.length + '/' + (last ? last.id : '');
  }
  function draw() {
    list.textContent = '';
    items.forEach(function (it, i) {
      var b = document.createElement('button'), text = document.createElement('span'), small = document.createElement('small');
      b.type = 'button'; b.className = 'nc-pill'; b.setAttribute('aria-pressed', String(i === picked));
      b.title = 'Pick this one, then Submit';
      text.textContent = (i + 1) + '. ' + it.text;
      small.textContent = it.votes === undefined ? it.mind || '' : it.votes + (it.votes === 1 ? ' vote' : ' votes');
      b.append(text, small);
      b.onclick = function () { picked = i; draw(); };
      list.appendChild(b);
    });
    suggestBtn.disabled = !!running;
    voteBtn.disabled = !!running || items.length < 2;
    submitBtn.disabled = !!running || picked < 0;
    submitBtn.classList.toggle('primary', picked >= 0);
    stopBtn.hidden = !running;
  }
  function clear() { stop(); items = []; picked = -1; question = ''; note.textContent = ''; draw(); }
  function stop() {
    if (!running) return false;
    var turn = running; running = null;
    note.textContent = 'Stopped.';
    draw();
    fetch('/api/chat/stop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ turn: turn }) }).catch(function () {});
    return true;
  }
  /** One round of the minds. Its answer is dropped when it was stopped or the chat moved on. */
  async function ask(body, busy, show) {
    if (running) { ncChat.toast('The hive is still busy. /stop ends it.'); return; }
    var turn = running = newTurnId(), here = place();
    note.textContent = busy;
    draw();
    var d;
    try {
      body.turn = turn;
      body.history = chatHistory.filter(function (e) { return e.status !== 'waiting'; }).slice(-8).map(function (e) { return { role: e.role, content: wireText(e) }; });
      d = await (await fetch('/api/chat/hive', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
    } catch (e) { d = { error: 'The hive could not be reached.' }; }
    if (running !== turn) return;
    running = null;
    if (here !== place()) { clear(); return; }
    note.textContent = d.error || d.note || '';
    if (!d.error && !d.note) { at = here; show(d); }
    draw();
  }
  function suggest() {
    if (!chatHistory.length) { note.textContent = 'Say something first, so the hive has a chat to read.'; return; }
    ask({ action: 'suggest' }, 'The minds are writing, one after the other…', function (d) {
      items = d.suggestions || []; picked = -1; question = '';
      note.textContent = items.length ? 'Pick one, or let them vote.' : 'No mind had a message this time.';
    });
  }
  function vote(own) {
    var stale = !own && items.length && at !== place();
    if (stale) clear();
    if (!own && items.length < 2) { note.textContent = stale ? 'The chat has moved on. Suggest again.' : 'Nothing to vote on yet. Suggest a message first, or type /vote Which is best: tea | coffee'; return; }
    // A second vote on choices the person typed is about the same question.
    ask(own ? { action: 'vote', ask: own } : question ? { action: 'vote', ask: question } : { action: 'vote', choices: items.map(function (i) { return i.text; }) }, 'The minds are voting…', function (d) {
      items = d.choices.map(function (text, i) { return { text: text, votes: d.counts[i] }; });
      if (own) question = own;
      picked = d.winner === null ? -1 : d.winner;
      var lost = d.ballots.filter(function (b) { return b.choice === null; }).length;
      note.textContent = (d.winner === null ? 'No winner: ' + (lost === d.ballots.length ? 'no mind gave a clear vote.' : 'it is a tie. Pick one yourself.') : 'Number ' + (d.winner + 1) + ' wins with ' + d.counts[d.winner] + ' of ' + d.ballots.length + '. Submit sends it.')
        + (lost && lost < d.ballots.length ? ' ' + lost + ' gave no clear vote.' : '');
    });
  }
  function submit(n) {
    if (running) { ncChat.toast('The hive is still busy. /stop ends it.'); return; }
    if (items.length && at !== place()) { clear(); note.textContent = 'The chat has moved on. Suggest again.'; return; }
    var it = items[n === undefined ? picked : n - 1];
    if (!it) { note.textContent = !items.length ? 'Nothing to submit yet. Suggest a message first.' : n === undefined ? 'Pick a message first, or type /submit and its number.' : 'There is no number ' + n + '.'; return; }
    var text = it.text;
    clear();
    sendMessage(text);
  }
  function command(text) {
    var m = /^[/](suggest|vote|submit)(?:[ ]+([^]*))?$/i.exec(String(text).trim());
    if (!m || bar.hidden) return false;
    var what = m[1].toLowerCase(), rest = (m[2] || '').trim();
    if (what === 'vote') { vote(rest); return true; }
    if (what === 'suggest' && !rest) { suggest(); return true; }
    if (what === 'submit' && (!rest || /^[0-9]+$/.test(rest))) { submit(rest ? Number(rest) : undefined); return true; }
    return false; // "/submit my form" is a message
  }
  suggestBtn.onclick = suggest;
  voteBtn.onclick = function () { vote(); };
  submitBtn.onclick = function () { submit(); };
  stopBtn.onclick = stop;
  draw();
  fetch('/api/chat/hive').then(function (r) { return r.json(); }).then(function (d) { bar.hidden = suggestBtn.hidden = d.on !== true; }).catch(function () {});
  return { on: function () { return !bar.hidden; }, command: command, stop: stop, clear: clear };
})();
`;
