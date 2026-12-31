/**
 * The /screen page, and the chat's Share screen and Devices buttons (route-plugins/screen.ts serves them).
 *
 * The page shows what the person shares with the AI (the live picture, each device, and the exact words the AI is given),
 * and has the switch for the AI's own mouse and keyboard. House look, plain DOM, textContent only, so nothing on a screen
 * can run as markup. Nothing is shared until its button is pressed; NEUROCLAW_SHARE=0 takes the buttons away.
 *
 * No backslashes or template placeholders in the client code: it is placed inside the page's own template string.
 */

/** Shared by the chat page and /screen: start, stop and feed a share. */
export const LIVE_SCREEN_CLIENT_JS = `
var ncScreen = (function () {
  var stream = null, video = null, pump = null, listeners = [], last = null, timer = null, told = 0;

  function call(method, path, body) {
    return fetch(path, method === 'GET' ? {} : { method: method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw Object.assign(new Error(j.error || 'It did not work.'), { needsPage: j.needsPage }); return j; }); });
  }
  function tell(s) { last = s; told++; listeners.forEach(function (f) { f(s); }); return s; }
  function letGo() {
    if (pump) clearInterval(pump);
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    pump = stream = video = null;
  }
  // The desktop asks the person once (which screen); after that a frame goes to the engine every second.
  function feed() {
    video = document.createElement('video');
    video.muted = true; video.srcObject = stream; video.play();
    stream.getVideoTracks()[0].addEventListener('ended', function () { stop(); });
    var canvas = document.createElement('canvas'), busy = false;
    pump = setInterval(function () {
      if (busy || !video || !video.videoWidth) return;
      busy = true;
      var scale = Math.min(1, 1280 / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale); canvas.height = Math.round(video.videoHeight * scale);
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      call('POST', '/api/live-screen/frame', { picture: canvas.toDataURL('image/jpeg', 0.7).split(',')[1] })
        .catch(function () { letGo(); refresh(); }).then(function () { busy = false; });
    }, 1000);
  }
  function start() {
    var ask = Promise.resolve(null);
    // Asked for first, straight from the click: a page may only ask while the click is fresh.
    if (last && !last.takesPictures && navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) {
      ask = navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }).catch(function (e) { if (e && e.name === 'NotAllowedError') throw new Error('The desktop did not allow the screen to be shared.'); return null; });
    }
    return ask.then(function (s) {
      stream = s;
      return call('POST', '/api/live-screen/start').then(function (r) { if (stream) feed(); schedule(); return tell(r); });
    }).catch(function (e) { letGo(); throw e; });
  }
  function stop() { letGo(); return call('POST', '/api/live-screen/stop').then(tell); }
  function refresh() {
    var t = told;
    return call('GET', '/api/live-screen').then(function (s) { if (t !== told) return last; if (!s.sharing && stream) letGo(); return tell(s); });
  }
  function schedule() {
    if (timer) return;
    timer = setInterval(function () { refresh().catch(function () { letGo(); if (last) tell(Object.assign({}, last, { sharing: false })); }); }, 2000);
  }
  // Another window may have started or stopped it: a quiet page looks only when it is shown again.
  function watch(f, always) {
    listeners.push(f);
    refresh().then(function (s) { if (s.enabled && (always || s.sharing)) schedule(); }).catch(function () {});
    document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh().then(function (s) { if (s.sharing) schedule(); }).catch(function () {}); });
  }
  return { start: start, stop: stop, watch: watch, call: call };
})();
`;

/**
 * Microphone, camera, computer sound, what is plugged in and what the person is doing. NeuroClaw captures them itself where the system has a
 * program for it, so a share goes on when the page changes; otherwise this page does, for as long as it is open.
 */
export const SHARE_CLIENT_JS = `
var ncShare = (function () {
  var NAMES = [['microphone', 'Microphone', 'How loud and how high it sounds. Not the words.'], ['camera', 'Camera', 'Light, colours and movement. Not the picture.'],
    ['sound', 'Computer sound', 'What your speakers play: how loud, how high.'], ['computer', 'What is plugged in', 'Screens, mice, keyboards, USB, drives, battery.'],
    ['activity', 'What you are doing', 'The app and window in use, when you were away, and which commands run in a terminal. Not what you type.']];
  var feeds = {}, listeners = [], timer = null, last = null, told = 0;

  function tell(s) {
    last = s; told++;
    Object.keys(feeds).forEach(function (d) { if (!s.devices[d].on) letGo(d); });
    listeners.forEach(function (f) { f(s); });
    return s;
  }
  // An answer that comes in after a newer one is old news: it would show a device as off that was just switched on.
  function refresh() { var t = told; return ncScreen.call('GET', '/api/share').then(function (s) { return t === told ? tell(s) : last; }); }
  function anyOn(s) { return NAMES.some(function (n) { return s.devices[n[0]].on; }); }
  function schedule() {
    if (timer) return;
    timer = setInterval(function () { refresh().then(function (s) { if (!anyOn(s)) { clearInterval(timer); timer = null; } }).catch(function () { Object.keys(feeds).forEach(letGo); }); }, 1000);
  }
  function letGo(d) {
    var f = feeds[d];
    delete feeds[d];
    if (!f) return;
    if (f.timer) clearInterval(f.timer);
    if (f.sound) f.sound.close();
    f.stream.getTracks().forEach(function (t) { t.stop(); });
  }
  function base64(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i += 8192) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return btoa(out);
  }
  function fail(d) { return function () { letGo(d); refresh().catch(function () {}); }; }

  function hear(stream) {
    var ctx = new (window.AudioContext || window.webkitAudioContext)(), node = ctx.createScriptProcessor(4096, 1, 1), kept = [], n = 0;
    feeds.microphone = { stream: stream, sound: ctx };
    node.onaudioprocess = function (e) {
      var x = e.inputBuffer.getChannelData(0), y = new Int16Array(x.length);
      for (var i = 0; i < x.length; i++) y[i] = Math.max(-1, Math.min(1, x[i])) * 32767;
      kept.push(y); n += y.length;
      if (n < ctx.sampleRate / 2) return;
      var all = new Int16Array(n), at = 0;
      kept.forEach(function (k) { all.set(k, at); at += k.length; });
      kept = []; n = 0;
      ncScreen.call('POST', '/api/share/hear', { pcm: base64(new Uint8Array(all.buffer)), rate: ctx.sampleRate }).catch(fail('microphone'));
    };
    ctx.createMediaStreamSource(stream).connect(node);
    node.connect(ctx.destination); // it stays silent: nothing is written to its output
    return ctx.resume();
  }
  function see(stream) {
    var video = document.createElement('video'), big = document.createElement('canvas'), small = document.createElement('canvas'), busy = false;
    video.muted = true; video.srcObject = stream; video.play();
    small.width = 64; small.height = 48;
    feeds.camera = { stream: stream, timer: setInterval(function () {
      if (busy || !video.videoWidth) return;
      busy = true;
      big.width = 640; big.height = Math.round(video.videoHeight * 640 / video.videoWidth);
      big.getContext('2d').drawImage(video, 0, 0, big.width, big.height);
      var c = small.getContext('2d', { willReadFrequently: true });
      c.drawImage(video, 0, 0, 64, 48);
      var px = c.getImageData(0, 0, 64, 48).data, rgb = new Uint8Array(64 * 48 * 3);
      for (var i = 0, o = 0; i < px.length; i += 4) { rgb[o++] = px[i]; rgb[o++] = px[i + 1]; rgb[o++] = px[i + 2]; }
      ncScreen.call('POST', '/api/share/see', { picture: big.toDataURL('image/jpeg', 0.7).split(',')[1], small: base64(rgb) }).catch(fail('camera')).then(function () { busy = false; });
    }, 500) };
  }
  function ask(d, why) {
    var media = navigator.mediaDevices;
    if (!media || !media.getUserMedia) return Promise.reject(new Error(why));
    return media.getUserMedia(d === 'camera' ? { video: true } : { audio: true }).catch(function (e) {
      throw new Error(e && e.name === 'NotAllowedError' ? 'It was not allowed.' : e && e.name === 'NotFoundError' ? 'There is no ' + d + ' here.' : why);
    }).then(function (stream) {
      return ncScreen.call('POST', '/api/share/start', { device: d, page: true }).then(function (s) {
        stream.getTracks()[0].addEventListener('ended', function () { stop(d); });
        if (d === 'camera') see(stream); else hear(stream);
        return s;
      }, function (e) { stream.getTracks().forEach(function (t) { t.stop(); }); throw e; });
    });
  }
  function start(d) {
    return ncScreen.call('POST', '/api/share/start', { device: d }).catch(function (e) {
      if (!e.needsPage) throw e;
      return ask(d, e.message);
    }).then(function (s) { schedule(); return tell(s); });
  }
  // Everything, also what this page does not know is on.
  function stopAll() { Object.keys(feeds).forEach(letGo); return ncScreen.call('POST', '/api/share/stop').then(tell); }
  function stop(d) { letGo(d); return ncScreen.call('POST', '/api/share/stop', { device: d }).then(tell); }

  // The list of devices with a switch each, and one for everything. Used in the chat and on /screen.
  function mount(box) {
    var rows = {}, state = { screen: false, devices: null };
    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
    NAMES.forEach(function (n) {
      var row = el('div', 'ns-row'), text = el('div', 'ns-text'), b = el('button', 'nc-btn', 'Share'), note = el('div', 'nc-dim ns-note', n[2]), meter = el('div', 'ns-meter'), bar = el('i');
      b.type = 'button'; b.dataset.device = n[0]; b.setAttribute('aria-label', 'Share: ' + n[1]);
      meter.appendChild(bar); meter.hidden = true;
      text.appendChild(el('strong', '', n[1])); text.appendChild(note); text.appendChild(meter);
      row.appendChild(text); row.appendChild(b); box.appendChild(row);
      var pic = null;
      if (n[0] === 'camera') { pic = el('img', 'ns-pic'); pic.alt = 'What the camera shows'; pic.hidden = true; box.appendChild(pic); }
      rows[n[0]] = { b: b, note: note, bar: bar, meter: meter, pic: pic, what: n[2], name: n[1], held: 0 };
      b.addEventListener('click', function () { press(n[0], !state.devices[n[0]].on); });
    });
    function press(d, on) {
      var r = rows[d];
      r.b.disabled = true;
      return (on ? start(d) : stop(d)).catch(function (e) { r.note.textContent = e.message; r.note.classList.add('err'); r.held = Date.now() + 8000; }).then(function () { r.b.disabled = false; });
    }
    var all = el('button', 'nc-btn primary ns-all', 'Share everything');
    all.type = 'button'; box.appendChild(all);
    function full() { return state.devices && (state.screen || anyOn({ devices: state.devices })); }
    all.addEventListener('click', function () {
      all.disabled = true;
      var on = !full(), jobs = Promise.resolve();
      // The screen first: a page may only ask for it while the click is fresh.
      if (on) {
        jobs = ncScreen.start().catch(function () {});
        NAMES.forEach(function (n) { jobs = jobs.then(function () { return state.devices[n[0]].on ? null : press(n[0], true); }); });
      } else jobs = Promise.all([ncScreen.stop(), stopAll()].map(function (p) { return p.catch(function () {}); }));
      jobs.then(function () { all.disabled = false; });
    });
    function label() { all.textContent = full() ? 'Stop sharing everything' : 'Share everything'; }
    ncScreen.watch(function (s) { state.screen = s.sharing; label(); });
    listeners.push(function (s) {
      state.devices = s.devices;
      NAMES.forEach(function (n) {
        var r = rows[n[0]], d = s.devices[n[0]];
        r.b.textContent = d.on ? 'Stop' : 'Share'; r.b.setAttribute('aria-pressed', String(d.on)); r.b.style.color = d.on ? '#8fe3a8' : '';
        if (Date.now() > r.held) { r.note.textContent = d.on ? d.aiGets : d.trouble || r.what; r.note.classList.toggle('err', !d.on && !!d.trouble); }
        r.meter.hidden = !d.on || n[0] === 'camera' || n[0] === 'computer' || n[0] === 'activity'; r.bar.style.width = d.level + '%';
        if (r.pic) { r.pic.hidden = !d.pictureAt; if (d.pictureAt && r.pic.dataset.at !== String(d.pictureAt)) { r.pic.dataset.at = d.pictureAt; r.pic.src = '/api/share/camera?at=' + d.pictureAt; } }
      });
      label();
    });
    refresh().then(function (s) { if (anyOn(s)) schedule(); }).catch(function () {});
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden && listeners.length) refresh().then(function (s) { if (anyOn(s)) schedule(); }).catch(function () {}); });
  return { mount: mount, watch: function (f) { listeners.push(f); if (last) f(last); }, any: anyOn };
})();
`;

export const SHARE_CSS = `
  .ns-row { display:flex; gap:14px; align-items:center; justify-content:space-between; padding:10px 0; border-bottom:1px solid rgba(235,235,235,.12); }
  .ns-text { min-width:0; flex:1; font-size:14px; } .ns-note { font-size:13px; line-height:1.4; margin-top:2px; overflow-wrap:anywhere; } .ns-note.err { color:#ff9aa8; }
  .ns-meter { height:6px; border-radius:6px; background:rgba(235,235,235,.14); margin-top:8px; overflow:hidden; } .ns-meter i { display:block; height:100%; width:0; background:#8fe3a8; transition:width .3s; }
  .ns-pic { display:block; width:100%; max-width:420px; border-radius:20px; margin:10px 0; } .ns-all { margin-top:14px; }
  .nc-live-why { font-size:12px; margin-bottom:6px; }
  .ns-meter[hidden], .ns-pic[hidden] { display:none; }
  #share-devices-panel { position:fixed; right:18px; bottom:18px; z-index:28; width:min(420px, calc(100vw - 36px)); max-height:calc(100vh - 36px); overflow:auto; box-sizing:border-box; padding:20px 22px; background:rgba(28,28,28,.92); }
  #share-devices-panel[hidden] { display:none; }
  #share-devices-panel header { display:flex; justify-content:space-between; align-items:center; }
`;

/** "Answer by itself": while it is on, what changes in a share goes to the AI at once. The chat page writes the answer. */
export const LIVE_STREAM_CLIENT_JS = `
var ncLive = (function () {
  var GAP = 15000, chat = null, on = false, after = 0, asked = 0, busy = false, button = null, note = null;
  var WHAT = 'When something you share changes, the AI gets it at once and may say something by itself. Each answer takes as long as a reply does.';
  function label(text) {
    if (!button) return;
    button.textContent = on ? 'Switch off' : 'Switch on'; button.setAttribute('aria-pressed', String(on)); button.style.color = on ? '#8fe3a8' : '';
    note.textContent = text || WHAT;
  }
  function off(why) { on = false; label(why); if (why && chat) chat.say(why); }
  function look() {
    if (!on || busy || !chat) return;
    busy = true;
    ncScreen.call('GET', '/api/live-stream?after=' + after).then(function (s) {
      if (!on) return;
      if (!s.sharing) { label('On. Share your screen or a device, and it starts.'); return; }
      label('On. The AI is following what you share.');
      if (!s.events.length || !chat.free() || Date.now() - asked < GAP) return;
      // Wait until it settles, but not for ever.
      if (s.events[s.events.length - 1].ago < 1500 && s.events[0].ago < 10000) return;
      return chat.run(after).then(function (r) {
        asked = Date.now();
        if (r.error) off(r.error); else if (!r.stopped) after = r.last;
      });
    }).catch(function () { asked = Date.now(); }).then(function () { busy = false; });
  }
  function flip() {
    if (on) { off(); return; }
    // What happened before it was on is not news.
    ncScreen.call('GET', '/api/live-stream').then(function (s) { after = s.last; on = true; label(); look(); }).catch(function (e) { off(e.message); });
  }
  function mount(box) {
    var row = document.createElement('div'), text = document.createElement('div'), name = document.createElement('strong');
    row.className = 'ns-row'; text.className = 'ns-text'; name.textContent = 'Answer by itself';
    note = document.createElement('div'); note.className = 'nc-dim ns-note';
    button = document.createElement('button'); button.type = 'button'; button.className = 'nc-btn'; button.id = 'live-answer-btn'; button.setAttribute('aria-label', 'Answer by itself');
    text.appendChild(name); text.appendChild(note); row.appendChild(text); row.appendChild(button); box.appendChild(row);
    button.addEventListener('click', flip); label();
    setInterval(look, 1500);
  }
  return { mount: mount, install: function (c) { chat = c; } };
})();
`;

/** The chat page's buttons. */
export const LIVE_SCREEN_BUTTON_JS = `
(function () {
  var send = document.getElementById('send-btn');
  if (!send) return;
  function make(tag, id, cls, text) { var e = document.createElement(tag); e.id = id; e.className = cls; if (text) e.textContent = text; return e; }
  var b = make('button', 'share-screen-btn', 'nc-btn'), d = make('button', 'share-devices-btn', 'nc-btn', 'Devices'), on = false;
  b.type = d.type = 'button'; b.hidden = d.hidden = true;
  send.parentNode.insertBefore(b, send); send.parentNode.insertBefore(d, send);
  ncScreen.watch(function (s) {
    on = s.sharing; b.hidden = d.hidden = !s.enabled;
    b.textContent = on ? 'Stop sharing' : 'Share screen';
    b.style.color = on ? '#8fe3a8' : '';
    b.setAttribute('aria-pressed', String(on));
    b.title = on ? 'The AI reads your screen with every message. Click to stop.' : 'Share your whole screen with the AI, live, until you stop.';
  });
  b.addEventListener('click', function () {
    b.disabled = true;
    (on ? ncScreen.stop() : ncScreen.start()).catch(function (e) { b.title = e.message; b.textContent = e.message; }).then(function () { b.disabled = false; });
  });

  var panel = make('div', 'share-devices-panel', 'nc-glass nc-soft'), head = document.createElement('header'), x = make('button', 'share-devices-close', 'nc-btn', 'Close');
  panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Share devices with the AI');
  head.appendChild(make('strong', 'share-devices-title', '', 'Share with the AI')); head.appendChild(x); x.type = 'button';
  panel.appendChild(head); document.body.appendChild(panel);
  var rows = document.createElement('div'); panel.appendChild(rows);
  var more = make('a', 'share-screen-more', 'nc-dim', 'See everything the AI gets'); more.href = '/screen'; more.style.cssText = 'display:block;margin-top:12px;font-size:13px'; panel.appendChild(more);
  d.setAttribute('aria-expanded', 'false'); d.setAttribute('aria-controls', panel.id); d.title = 'Share your microphone, camera, computer sound, what you are doing and other devices';
  function show(open) { panel.hidden = !open; d.setAttribute('aria-expanded', String(open)); (open ? x : d).focus(); }
  d.addEventListener('click', function () { show(panel.hidden); });
  x.addEventListener('click', function () { show(false); });
  panel.addEventListener('keydown', function (e) { if (e.key === 'Escape') show(false); });
  ncShare.mount(rows);
  ncLive.mount(rows);
  ncShare.watch(function (s) { var any = ncShare.any(s); d.style.color = any ? '#8fe3a8' : ''; d.textContent = any ? 'Devices on' : 'Devices'; d.setAttribute('aria-pressed', String(any)); });
})();
`;

export const SCREEN_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Screens</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; min-height:100vh; background:#0e0e0e; color:#f0f0f0; }
  main { position:relative; z-index:1; max-width:980px; margin:0 auto; padding:28px 16px 80px; display:grid; gap:18px; grid-template-columns:minmax(0,1fr); }
  h1 { font-size:22px; margin:6px 6px 0; } h2 { font-size:17px; margin:0 0 4px; } h3 { font-size:14px; margin:16px 0 6px; }
  section { padding:24px 26px; } p { margin:6px 0 12px; font-size:14px; line-height:1.5; }
  .row { display:flex; flex-wrap:wrap; gap:10px; align-items:center; margin:10px 0; }
  img { display:block; width:100%; border-radius:24px; border:1px solid rgba(235,235,235,.2); background:#151515; }
  pre { white-space:pre-wrap; overflow-wrap:anywhere; font:13px/1.5 ui-monospace,Menlo,Consolas,monospace; max-height:320px; overflow:auto; margin:0; padding:14px 18px;
        background:rgba(15,15,15,.5); border:1px solid rgba(235,235,235,.2); border-radius:24px; }
  .on { color:#8fe3a8; } .err { color:#ff9aa8; } a { color:#d8d8d8; }
  [hidden] { display:none !important; }
  ${SHARE_CSS}
</style>
</head>
<body class="nc-soft">
<main>
  <h1>Screens</h1>
  <p class="nc-dim" style="margin:0 8px"><a href="/">Back to the chat</a></p>

  <section class="nc-glass" aria-labelledby="yours">
    <h2 id="yours">Your screen, shared with the AI</h2>
    <p class="nc-dim">While you share, the AI gets the words on your screen with every message you send. The AI that answers reads text, so it does not see the picture itself (with sight switched on it also gets words for what the picture shows). Everything stays in memory on this computer and is gone when you stop. Password boxes are not read.</p>
    <p id="ls-off" hidden>This is off. It was turned off with <code>NEUROCLAW_SHARE=0</code>.</p>
    <div class="row"><button type="button" class="nc-btn primary" id="ls-go" hidden>Share screen</button><span id="ls-state" role="status" class="nc-dim"></span></div>
    <img id="ls-pic" alt="The picture being shared" hidden>
    <div id="ls-words" hidden><h3>What the AI gets with your next message</h3><pre id="ls-text" tabindex="0"></pre></div>
  </section>

  <section class="nc-glass" aria-labelledby="devices" id="sd-section" hidden>
    <h2 id="devices">Your devices, shared with the AI</h2>
    <p class="nc-dim">The AI gets a few words about each with every message, shown under it. It cannot hear what is said or see the picture (with sight switched on it also gets words for what the camera shows). No sound is kept, and what you type is never shared.</p>
    <div id="sd-rows"></div>
  </section>

  <section class="nc-glass" aria-labelledby="stream" id="st-section" hidden>
    <h2 id="stream">Live stream</h2>
    <p class="nc-dim">Everything that changed in what you share, as it happens. The AI gets it with your next message, or at once when <strong>Answer by itself</strong> is on in the chat, under Devices.</p>
    <pre id="st-text" tabindex="0"></pre>
  </section>

  <section class="nc-glass" aria-labelledby="its">
    <h2 id="its">The AI's own mouse and keyboard</h2>
    <p class="nc-dim">On your real desktop, beside yours. The AI may only use windows of programs it opened itself, and asks before each step. Those programs are still yours, with your files.</p>
    <div class="row"><button type="button" class="nc-btn primary" id="am-go" hidden>Switch it on</button><span id="am-state" role="status" class="nc-dim"></span></div>
    <p id="am-missing" hidden>It still needs your permission under <a href="/settings#access">Settings, Computer access</a>: <span id="am-list"></span>.</p>
    <p class="nc-dim" id="am-desktops"></p>
  </section>
</main>
<script>${LIVE_SCREEN_CLIENT_JS}${SHARE_CLIENT_JS}
(function () {
  function $(id) { return document.getElementById(id); }
  function say(el, text, cls) { el.textContent = text; el.className = cls || 'nc-dim'; }
  function press(btn, state, act) {
    btn.addEventListener('click', function () {
      btn.disabled = true;
      act().catch(function (e) { say(state, e.message, 'err'); held = Date.now() + 6000; }).then(function () { btn.disabled = false; });
    });
  }
  var held = 0, sharing = false, shownAt = null;
  ncScreen.watch(function (s) {
    sharing = s.sharing;
    $('ls-off').hidden = s.enabled; $('ls-go').hidden = !s.enabled;
    $('ls-go').textContent = sharing ? 'Stop sharing' : 'Share screen';
    if (Date.now() > held) {
      var trouble = [s.trouble.picture && 'No picture: ' + s.trouble.picture, s.trouble.words && 'No words: ' + s.trouble.words].filter(Boolean).join(' ');
      say($('ls-state'), !s.enabled ? '' : !sharing ? 'Not sharing.' : trouble || 'Live, ' + s.seconds + ' s.', trouble ? 'err' : sharing ? 'on' : '');
    }
    $('ls-pic').hidden = !s.pictureAt;
    if (s.pictureAt && s.pictureAt !== shownAt) { shownAt = s.pictureAt; $('ls-pic').src = '/api/live-screen/picture?at=' + shownAt; }
    if (!s.pictureAt) shownAt = null;
    $('ls-words').hidden = !sharing; $('ls-text').textContent = s.aiGets || 'Nothing yet.';
  }, true);
  press($('ls-go'), $('ls-state'), function () { return sharing ? ncScreen.stop() : ncScreen.start(); });

  ncShare.mount($('sd-rows'));
  ncShare.watch(function (s) { $('sd-section').hidden = !s.enabled; });

  setInterval(function () {
    if (document.hidden) return;
    ncScreen.call('GET', '/api/live-stream').then(function (s) {
      $('st-section').hidden = !s.enabled || !s.sharing;
      $('st-text').textContent = s.events.slice(-30).reverse().map(function (e) { return new Date(Date.now() - e.ago).toLocaleTimeString() + '  ' + e.text; }).join('\\n') || 'Nothing has changed yet.';
    }).catch(function () {});
  }, 1500);

  var mouse = false, mouseHeld = 0;
  function show(s) {
    mouse = s.enabled;
    $('am-go').hidden = false; $('am-go').textContent = mouse ? 'Switch it off' : 'Switch it on';
    var how = { 'own-mouse': 'It has a mouse and keyboard of its own.', programs: 'Your desktop uses Wayland, which allows no second mouse, so it presses buttons and writes inside programs instead.', none: 'There is no desktop here to use.' }[s.way];
    if (Date.now() > mouseHeld) say($('am-state'), !mouse ? 'Off.' : how + (s.programs.length ? ' Open: ' + s.programs.join(', ') + '.' : ''), mouse && s.ready ? 'on' : '');
    $('am-missing').hidden = !mouse || !s.missing.length; $('am-list').textContent = s.missing.join(', ');
    $('am-desktops').textContent = s.desktops.list.length ? 'Your desktops: ' + s.desktops.list.map(function (d, i) { return (i + 1) + ' ' + d.name + (d.active ? ' (showing)' : ''); }).join(', ') + '.' : '';
    return s;
  }
  function look() { return ncScreen.call('GET', '/api/ai-mouse').then(show); }
  look().catch(function (e) { say($('am-state'), e.message, 'err'); });
  setInterval(function () { if (mouse && !document.hidden) look().catch(function () {}); }, 3000);
  $('am-go').addEventListener('click', function () {
    $('am-go').disabled = true;
    ncScreen.call('POST', '/api/ai-mouse/switch', { on: !mouse }).then(show).catch(function (e) { mouseHeld = Date.now() + 8000; say($('am-state'), e.message, 'err'); }).then(function () { $('am-go').disabled = false; });
  });
})();
</script>
</body>
</html>`;
