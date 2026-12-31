/**
 * The page where the popup database and the voice net skill are edited (/popup-database): the answers the person wrote,
 * and the phrases the popup listens for. Everything shown is set as text, never as markup.
 */
export const POPUP_DATABASE_PAGE = String.raw`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Popup database and voice</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; min-height:100vh; background:#0e0e0e; color:#f0f0f0; font-family: ui-rounded, 'SF Pro Rounded', system-ui, -apple-system, 'Segoe UI', sans-serif; }
  main { position:relative; z-index:2; max-width:860px; margin:0 auto; padding:28px 16px 60px; display:grid; gap:14px; }
  h1 { font-size:22px; margin:6px 8px 0; } h2 { font-size:16px; margin:0 0 6px; }
  .panel { padding:20px 22px; border-radius:32px; display:grid; gap:12px; }
  .note { font-size:13px; line-height:1.5; }
  .line { display:flex; flex-wrap:wrap; gap:10px; align-items:center; }
  .grow { flex:1 1 220px; min-width:0; }
  textarea.nc-input { width:100%; box-sizing:border-box; border-radius:24px; min-height:52px; resize:vertical; font:inherit; font-size:14px; }
  .item { display:grid; gap:8px; padding:14px 16px; border-radius:24px; background:rgba(244,244,244,.05); border:1px solid rgba(235,235,235,.14); }
  .item label { font-size:12px; color:rgba(240,240,240,.62); display:grid; gap:4px; }
  .list { display:grid; gap:10px; }
  .name { font-weight:600; } .ok { color:#8fe3a8; } .bad { color:#ff9aa8; }
  [hidden] { display:none !important; } #lookpic { max-width:100%; border-radius:18px; } #looktext { white-space:pre-wrap; overflow-wrap:anywhere; }
  #low { width:84px; } #status { font-size:13px; min-height:1.2em; margin:0 8px; }
</style>
</head>
<body class="nc-soft">
<main>
  <h1>Popup database and voice</h1>
  <section class="nc-glass panel">
    <h2>Database</h2>
    <div class="nc-dim note">Questions and answers you write. They are answered at once, with no AI. Used only in the Ctrl+Alt+Space popup, and in chat when the Neurons dial is low.</div>
    <div class="line note"><label for="low">Neurons is low when it is under</label><input id="low" class="nc-input" type="number" min="0" max="100"></div>
    <input id="find" class="nc-input" placeholder="Search your entries" aria-label="Search your entries">
    <div id="entries" class="list"></div>
    <div class="item" id="new">
      <div class="name">New entry</div>
      <label>Question (one way of asking per line)<textarea class="nc-input" id="ask" maxlength="2100"></textarea></label>
      <label>Answer<textarea class="nc-input" id="answer" maxlength="4000"></textarea></label>
      <div class="line"><button class="nc-btn primary" id="add">Add</button></div>
    </div>
  </section>
  <section class="nc-glass panel">
    <h2>Voice</h2>
    <div class="nc-dim note">A small neural net on this computer that learns your phrases from your own voice. Record each phrase at least 3 times. It knows only the words and phrases you teach it. No recordings are kept, only a print of each phrase's sound.</div>
    <div class="line"><button class="nc-btn primary" id="listen"></button><span class="note" id="mic" role="status"></span></div>
    <div class="nc-dim note">Say a wake phrase and a line goes around the screen. No window opens. Say words you taught it, then "send", and the answer is spoken.</div>
    <div class="line"><button class="nc-btn" id="look" aria-pressed="false"></button><button class="nc-btn" id="notthat" hidden>I did not say that</button></div>
    <div class="nc-dim note">The look around is a screenshot, your open windows and what the one in use says, commands running in terminals, time away, what is plugged in, how busy the computer is, and the time. It goes to Kimi, on this computer, with a spoken question; your own network does not get it. Kimi reads text, so the screenshot reaches it only as words, when sight is on. It is kept in memory and forgotten after 10 minutes. No screenshot is taken when it finds a private window or a password manager open.</div>
    <div id="looked" class="item" hidden><div class="name">The last look</div><img id="lookpic" alt="The last screenshot" hidden><div id="looktext" class="note"></div></div>
    <h2>Wake phrases</h2>
    <div id="wakes" class="list"></div>
    <div class="line"><input id="wake" class="nc-input grow" maxlength="60" placeholder="Another phrase, e.g. hey computer" aria-label="Another wake phrase"><button class="nc-btn" id="addwake">Record it</button></div>
    <h2>Words it types for you</h2>
    <div class="nc-dim note">After a wake phrase, or with the popup open, say these with a short pause after each and they become your question. "Send" asks, "undo" takes the last one out.</div>
    <div id="words" class="list"></div>
    <div class="line"><input id="word" class="nc-input grow" maxlength="60" placeholder="A word or a whole sentence, e.g. what is the weather" aria-label="Words to type"><button class="nc-btn" id="addword">Record it</button></div>
    <h2>Phrases that run something after a wake phrase</h2>
    <div id="phrases" class="list"></div>
    <div class="nc-dim note">To add one, use "Record my voice" on an entry above, or pick one of these: <span id="quick" class="line" style="margin-top:8px"></span></div>
  </section>
  <div id="status" class="nc-dim" role="status"></div>
</main>
<script>
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var db = { entries: [], lowNeurons: 50 }, voice = null, busy = false;
  var QUICK = [['open chat', 'page:/'], ['open settings', 'page:/settings'], ['open store', 'page:/store']];
  function status(t, bad) { $('status').textContent = t || ''; $('status').className = bad ? 'bad' : 'nc-dim'; }
  function call(method, url, body) {
    return fetch(url, { method: method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j && j.error || ('HTTP ' + r.status)); return j; }); });
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function button(text, fn, cls) { var b = el('button', 'nc-btn' + (cls ? ' ' + cls : ''), text); b.type = 'button'; b.onclick = fn; return b; }
  function area(label, value, max) { var l = el('label', '', label), t = el('textarea', 'nc-input'); t.value = value; t.maxLength = max; l.appendChild(t); return { label: l, box: t }; }
  function lines(t) { return t.split('\n').map(function (x) { return x.trim(); }).filter(Boolean); }
  function fail(e) { status(e.message, true); }

  function drawEntries() {
    var q = $('find').value.trim().toLowerCase(), box = $('entries');
    box.textContent = '';
    var shown = db.entries.filter(function (e) { return !q || (e.asks.join('\n') + '\n' + e.answer).toLowerCase().indexOf(q) >= 0; });
    if (!shown.length) box.appendChild(el('div', 'nc-dim note', db.entries.length ? 'Nothing matches.' : 'No entries yet.'));
    shown.forEach(function (e) {
      var item = el('div', 'item'); item.dataset.id = e.id;
      var ask = area('Question (one way of asking per line)', e.asks.join('\n'), 2100), ans = area('Answer', e.answer, 4000);
      var row = el('div', 'line');
      row.appendChild(button('Save', function () { call('POST', '/api/popup/database', { id: e.id, asks: lines(ask.box.value), answer: ans.box.value }).then(function (d) { db = d; drawEntries(); status('Saved.'); }).catch(fail); }, 'primary'));
      row.appendChild(button('Delete', function () { call('DELETE', '/api/popup/database?id=' + encodeURIComponent(e.id)).then(function (d) { db = d; drawEntries(); status('Deleted.'); return loadVoice(); }).catch(fail); }));
      row.appendChild(button('Record my voice', function () { record(e.asks[0].slice(0, 60), 'entry:' + e.id); }));
      item.appendChild(ask.label); item.appendChild(ans.label); item.appendChild(row); box.appendChild(item);
    });
  }

  function phraseRow(say, does, p) {
    var item = el('div', 'item'), row = el('div', 'line'); item.dataset.say = say;
    row.appendChild(el('span', 'name', say));
    var n = p ? p.recordings : 0;
    row.appendChild(el('span', 'note grow ' + (p && p.ready ? 'ok' : 'nc-dim'), p && p.ready ? 'Ready, ' + n + ' recordings' : n + ' of ' + voice.minRecordings + ' recordings'));
    row.appendChild(button('Record', function () { record(say, does); }));
    if (p) row.appendChild(button('Forget', function () { call('POST', '/api/voice-skill', { forget: p.id }).then(drawVoice).catch(fail); }));
    item.appendChild(row); return item;
  }
  function drawVoice(v) {
    voice = v;
    $('listen').textContent = v.on ? 'Stop listening' : 'Start listening';
    drawMic();
    var wakes = $('wakes'), rest = $('phrases'), words = $('words'); words.textContent = ''; wakes.textContent = ''; rest.textContent = '';
    var taught = {};
    v.phrases.forEach(function (p) { taught[p.say.toLowerCase()] = 1; (p.does === 'wake' ? wakes : /^(type|send|undo)$/.test(p.does) ? words : rest).appendChild(phraseRow(p.say, p.does, p)); });
    v.suggested.forEach(function (s) { if (!taught[s.toLowerCase()]) wakes.appendChild(phraseRow(s, 'wake', null)); });
    [['send', 'send'], ['undo', 'undo']].forEach(function (s) { if (!taught[s[0]]) words.appendChild(phraseRow(s[0], s[1], null)); });
    if (!rest.children.length) rest.appendChild(el('div', 'nc-dim note', 'None yet.'));
    var quick = $('quick'); quick.textContent = '';
    QUICK.forEach(function (q) { if (!taught[q[0]]) quick.appendChild(button(q[0], function () { record(q[0], q[1]); })); });
  }
  var pictured = null;
  function drawLook() {
    var l = voice.looked, pic = $('lookpic');
    $('look').textContent = 'Look around when woken: ' + (voice.look ? 'on' : 'off');
    $('look').setAttribute('aria-pressed', voice.look ? 'true' : 'false');
    $('looked').hidden = !l.at; $('looktext').textContent = [l.text].concat(l.trouble).filter(Boolean).join('\n');
    pic.hidden = !l.picture;
    if (l.picture && pictured !== l.at) pic.src = '/api/voice-skill/picture?at=' + l.at;
    if (!l.picture) pic.removeAttribute('src');
    pictured = l.picture ? l.at : null;
    $('notthat').hidden = !(voice.last && voice.now - voice.last.at < 60000);
  }
  function drawMic() {
    drawLook();
    var v = voice, m = $('mic'), text;
    if (v.error) text = v.error;
    else if (!v.recorder) text = 'No microphone recorder found on this computer.';
    else if (!v.on) text = 'Off. The microphone is used only while you record a phrase.';
    else if (!v.phrases.some(function (p) { return p.ready; })) text = 'Listening, but no phrase is ready yet.';
    else if (v.last && v.now - v.last.at < 8000) text = 'Heard "' + v.last.say + '".';
    else if (v.lastSound && v.now - v.lastSound.at < 4000) text = 'Heard something that is none of your phrases.';
    else text = 'Listening.';
    m.textContent = text; m.className = 'note ' + (v.error ? 'bad' : v.on ? 'ok' : 'nc-dim');
  }
  function record(say, does) {
    if (busy) return;
    busy = true; status('Say "' + say + '" now, once...');
    call('POST', '/api/voice-skill', { teach: say, does: does }).then(function (v) {
      drawVoice(v);
      var p = v.phrases.filter(function (x) { return x.say.toLowerCase() === say.toLowerCase(); })[0];
      status(p && p.ready ? 'Learned "' + say + '".' : 'Got it. Record it ' + (v.minRecordings - (p ? p.recordings : 0)) + ' more.');
    }).catch(fail).then(function () { busy = false; });
  }
  function loadVoice() { return call('GET', '/api/voice-skill').then(drawVoice); }

  $('add').onclick = function () {
    call('POST', '/api/popup/database', { asks: lines($('ask').value), answer: $('answer').value })
      .then(function (d) { db = d; $('ask').value = ''; $('answer').value = ''; drawEntries(); status('Added.'); }).catch(fail);
  };
  $('find').oninput = drawEntries;
  $('low').onchange = function () { call('POST', '/api/popup/database', { lowNeurons: $('low').value }).then(function (d) { db = d; $('low').value = d.lowNeurons; status('Saved.'); }).catch(fail); };
  $('listen').onclick = function () { call('POST', '/api/voice-skill', { on: !voice.on }).then(drawVoice).catch(fail); };
  $('look').onclick = function () { call('POST', '/api/voice-skill', { look: !voice.look }).then(drawVoice).catch(fail); };
  $('notthat').onclick = function () { call('POST', '/api/voice-skill', { notThat: true }).then(function (v) { drawVoice(v); status('Learned.'); }).catch(fail); };
  $('addword').onclick = function () { var s = $('word').value.trim(); if (!s) { status('Type the words first.', true); return; } $('word').value = ''; record(s, 'type'); };
  $('addwake').onclick = function () { var s = $('wake').value.trim(); if (!s) { status('Type the phrase first.', true); return; } $('wake').value = ''; record(s, 'wake'); };
  call('GET', '/api/popup/database').then(function (d) { db = d; $('low').value = d.lowNeurons; drawEntries(); }).catch(fail);
  loadVoice().catch(fail);
  setInterval(function () { if (!document.hidden && !busy && voice && voice.on) call('GET', '/api/voice-skill').then(function (v) { voice = v; drawMic(); }).catch(function () {}); }, 1000);
})();
</script>
</body>
</html>`;
