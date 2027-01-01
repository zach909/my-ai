/**
 * The avatar: a small floating window you talk to.
 *
 * What it is: no face by default (owner, 2027-01-01), just the ring and its
 * creature (the shared look, ambient.ts). Above the text box the person can
 * pick a man or a woman instead (avatar-body.ts): a whole body that listens,
 * thinks, talks with its hands and looks sorry as those things happen, that
 * has buttons to walk, wave, dance and so on, and that the AI moves itself
 * (models && skills/core/body-control.ts). Drag to turn it, wheel or pinch to
 * come closer. The choice stays on this device (localStorage nc_avatar).
 *
 * How it hears you: the microphone's sound goes into the mesh as the raw bytes
 * it is (8-bit, 8 kHz, through the "voice" doorway). Nothing transcribes it, so
 * there is no speech-to-text anywhere. The mesh has to learn what sound means.
 *
 * How it talks back: what the mesh writes (the chat reply) is spoken by the
 * computer's own built-in voice, and the avatar moves with that speech. Any
 * sound the mesh itself puts out on the "voice" doorway is played as the raw
 * 8-bit 8 kHz sound it is. Pictures the mesh puts out on the "face" doorway
 * (raw 32x32 pixels, RGBA) are drawn in the middle.
 *
 * The honest limit: a doorway carries about three bytes a second, and speech
 * at 8 kHz is 8000 bytes a second. So only the first moments of what you say
 * reach the mesh (VOICE_MAX_BYTES), and the mesh cannot speak in real time.
 * The page says so rather than pretending.
 */

import { AVATAR_BODY_CSS } from './avatar-body.js';

export const VOICE_RATE = 8000;
export const VOICE_MAX_BYTES = 256;
export const FACE_SIZE = 32;

/**
 * Microphone samples (-1..1 at `fromRate`) as 8-bit unsigned sound at `toRate`, at most `maxBytes` of it.
 *
 * This function's source is copied into the page (`pcmToBytes.toString()` below), so like splitPromptButtons it must
 * name nothing from outside itself: the defaults are the literal values of VOICE_RATE and VOICE_MAX_BYTES (8000 and
 * 256), kept in step by hand. A reference to the exported constants would be rewritten to `exports.VOICE_RATE` by any
 * CommonJS build (the phone's server is one) and then throw in the browser.
 */
export function pcmToBytes(samples: ArrayLike<number>, fromRate: number, toRate: number = 8000, maxBytes: number = 256): Uint8Array {
  const step = fromRate / toRate;
  const total = Math.min(maxBytes, Math.floor(samples.length / step));
  const out = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const from = Math.floor(i * step);
    const to = Math.max(from + 1, Math.floor((i + 1) * step));
    let sum = 0;
    for (let k = from; k < to && k < samples.length; k++) sum += samples[k];
    const v = Math.max(-1, Math.min(1, sum / (to - from)));
    out[i] = Math.round((v + 1) * 127.5);
  }
  return out;
}

/** 8-bit unsigned sound back to samples (-1..1). */
export function bytesToPcm(bytes: Uint8Array): Float32Array {
  const out = new Float32Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) out[i] = bytes[i] / 127.5 - 1;
  return out;
}

export const AVATAR_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Your AI — NeuroClaw</title>
<style>
  html { clip-path: inset(0 round 36px); background: transparent; }
  body { margin: 0; height: 100vh; display: flex; flex-direction: column; overflow: hidden; }
  #bar { -webkit-app-region: drag; display: flex; justify-content: space-between; align-items: center; padding: 14px 22px 0; font-size: 13px; position: relative; z-index: 2; }
  #bar button { -webkit-app-region: no-drag; padding: 4px 12px; }
  #stage { flex: 1; position: relative; min-height: 260px; }
  /* The body has the space between the bar and the buttons, and stays put when a reply opens under it. */
  #portrait { position: fixed; z-index: 1; inset: 44px 0 192px; cursor: grab; opacity: 0; transition: opacity .6s ease; }
  #portrait.on { opacity: 1; }
  #portrait:active { cursor: grabbing; }
  /* With a body in front, the ring steps back. */
  body.has-body #nc-ambient { opacity: .22 !important; transition: opacity .6s ease; }
  .chips { position: relative; z-index: 2; display: flex; gap: 6px; margin: 0 18px 2px; padding: 4px 0 6px; overflow-x: auto; scrollbar-width: none; }
  .chips::before, .chips::after { content: ''; margin: auto; }
  .chips .nc-btn { flex: none; padding: 7px 14px; font-size: 13px; }
  .chips [aria-pressed='true'] { background: rgba(185,185,185,.28); border-color: rgba(185,185,185,.8); }
  #moves:not(.on) { display: none; }
  #face { position: fixed; z-index: 2; left: 50%; top: 50%; width: min(56vmin, 308px); height: min(56vmin, 308px); transform: translate(-50%, -50%); border-radius: 50%; image-rendering: pixelated; opacity: 0; transition: opacity .8s ease; pointer-events: none; }
  #face.on { opacity: .85; }
${AVATAR_BODY_CSS}  #bar span { font-size: 14px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
  #status { letter-spacing: .02em; }
  @media (max-width: 520px) { #bar { padding: 12px 16px 0; } #row { margin: 0 12px 12px; gap: 6px; } #row .nc-btn { padding: 8px 10px; } #row input { padding-inline: 8px; } }
  @media (prefers-reduced-motion: reduce) { #face, #portrait, body.has-body #nc-ambient { transition: none; } }
  #said { position: relative; z-index: 2; margin: 0 18px 10px; max-height: 120px; overflow-y: auto; font-size: 14px; line-height: 1.45; padding: 12px 18px; border-radius: 24px; display: none; }
  #said.on { display: block; }
  #status { position: relative; z-index: 2; text-align: center; font-size: 12px; padding: 0 22px 8px; min-height: 16px; }
  #row { position: relative; z-index: 2; display: flex; gap: 8px; align-items: center; margin: 0 18px 18px; padding: 8px; border-radius: 999px; }
  #row input { flex: 1; min-width: 0; background: transparent; border: none; outline: none; color: inherit; font: inherit; padding: 8px 12px; }
  #row .nc-btn { padding: 8px 12px; font-size: 13px; }
  #mic.live { background: rgba(185,185,185,.28); border-color: rgba(185,185,185,.8); }
</style>
</head>
<body class="nc-soft">
<div id="bar"><span>Your AI</span><button class="nc-btn" id="close" title="Close the avatar">Hide</button></div>
<div id="stage"><div id="portrait"></div><canvas id="face" width="${FACE_SIZE}" height="${FACE_SIZE}" aria-label="Image generated by the AI"></canvas></div>
<div id="said" class="nc-glass"></div>
<div id="status" class="nc-dim">Press the mic and talk, or type.</div>
<div id="moves" class="chips" role="group" aria-label="Move the body"></div>
<div id="who" class="chips" role="group" aria-label="What the AI looks like">
  <button class="nc-btn" data-body="none">No face</button>
  <button class="nc-btn" data-body="male">Man</button>
  <button class="nc-btn" data-body="female">Woman</button>
</div>
<div id="row" class="nc-glass">
  <button class="nc-btn" id="mic">Mic</button>
  <input id="text" class="nc-input" placeholder="Type..." autocomplete="off">
  <button class="nc-btn primary" id="send">Send</button>
  <button class="nc-btn" id="faces" title="Draw pictures the mesh makes on its face doorway">Faces</button>
</div>
<script>
(function () {
  var VOICE_RATE = ${VOICE_RATE}, VOICE_MAX = ${VOICE_MAX_BYTES}, VOICE_MAX_BYTES = VOICE_MAX, FACE = ${FACE_SIZE};
  ${pcmToBytes.toString()}
  var $ = function (id) { return document.getElementById(id); };
  var statusEl = $('status'), saidEl = $('said'), micBtn = $('mic'), textEl = $('text');
  var history = [];
  /* No face: nothing to move. A body, once picked, takes its place and follows what is going on. */
  function nothing() {}
  var NONE = { ncMood: nothing, ncOpen: nothing, ncLook: nothing }, face = NONE, energy = 0, mouthTimer = 0;
  var portrait = $('portrait'), unfollow = nothing, chosen = 'none', script = null;
  function saved() { try { var v = localStorage.getItem('nc_avatar'); return v === 'male' || v === 'female' ? v : 'none'; } catch (e) { return 'none'; } }
  function load() {
    return script = script || new Promise(function (ok, no) { var s = document.createElement('script'); s.src = '/avatar-body.js'; s.onload = ok; s.onerror = function () { script = null; s.remove(); no(new Error('its script did not load')); }; document.head.appendChild(s); });
  }
  function pick(kind, quiet) {
    chosen = kind; unfollow(); unfollow = nothing;
    if (face.ncStop) { face.ncStop(); face.remove(); } face = NONE;
    portrait.classList.remove('on'); document.body.classList.remove('has-body'); $('moves').classList.remove('on');
    document.querySelectorAll('[data-body]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.body === kind)); });
    try { localStorage.setItem('nc_avatar', kind); } catch (e) {}
    if (kind === 'none') { if (!quiet) say('No face.'); return; }
    say('Making the body...');
    load().then(function () {
      if (chosen !== kind) return;
      var el = ncBody(kind, { ready: function () {
        if (chosen !== kind) return;
        portrait.classList.add('on'); document.body.classList.add('has-body'); $('moves').classList.add('on');
        unfollow = ncBody.follow(el, kind); say('Ready when you are. Drag to turn.');
      }, fail: function () { noBody(kind); } });
      if (!el) { noBody(kind); return; }
      face = el; portrait.appendChild(el);
      if (!$('moves').firstChild) ncBody.moves.forEach(function (m) { var b = document.createElement('button'); b.className = 'nc-btn'; b.textContent = m.charAt(0).toUpperCase() + m.slice(1); b.onclick = function () { if (face.ncDo) face.ncDo(m); }; $('moves').appendChild(b); });
    }).catch(function () { noBody(kind); });
  }
  function noBody(kind) { if (chosen !== kind) return; pick('none', true); say('This window cannot draw 3D, so there is no face.'); }
  document.querySelectorAll('[data-body]').forEach(function (b) { b.onclick = function () { pick(b.dataset.body); }; });
  /* Drag to turn it, two fingers or the wheel to come closer. */
  var held = {}, apart = 0;
  portrait.addEventListener('pointerdown', function (e) { held[e.pointerId] = [e.clientX, e.clientY]; apart = 0; try { portrait.setPointerCapture(e.pointerId); } catch (x) {} });
  portrait.addEventListener('pointermove', function (e) {
    var was = held[e.pointerId]; if (!was || !face.ncTurn) return;
    held[e.pointerId] = [e.clientX, e.clientY]; var ids = Object.keys(held);
    if (ids.length > 1) { var a = held[ids[0]], b = held[ids[1]], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (apart) face.ncZoom((d - apart) / 220); apart = d; }
    else face.ncTurn((was[0] - e.clientX) * 0.010);
  });
  ['pointerup', 'pointercancel'].forEach(function (n) { portrait.addEventListener(n, function (e) { delete held[e.pointerId]; apart = 0; }); });
  portrait.addEventListener('wheel', function (e) { if (!face.ncZoom) return; e.preventDefault(); face.ncZoom(-e.deltaY / 900); }, { passive: false });
  function mouth() {
    energy *= 0.8; if (energy < 0.02) energy = 0;
    face.ncOpen(energy);
    if (!energy) { clearInterval(mouthTimer); mouthTimer = 0; }
  }
  function rest() { face.ncMood(listening ? 'listening' : 'idle'); }
  window.addEventListener('pointermove', function (e) {
    if (!face.ncStop) return;
    var r = face.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height * 0.18);
    var far = Math.max(Math.hypot(dx, dy), r.width / 2) || 1;
    face.ncLook(dx / far, dy / far);
  });
  function say(msg) { statusEl.textContent = msg; }
  function excite(a) { energy = Math.min(1, energy + a); if (!mouthTimer) mouthTimer = setInterval(mouth, 50); if (window.ncAmbient) window.ncAmbient.excite(a); }
  function post(url, body) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); });
  }
  function b64(bytes) { var s = ''; for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); }
  function unb64(t) { var s = atob(t), out = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }

  /* ---- Talking back: the computer's own voice reads what the mesh wrote ---- */
  function speak(text) {
    saidEl.textContent = text; saidEl.classList.add('on');
    if (!('speechSynthesis' in window)) { face.ncMood('happy', 2500); say('Ready when you are.'); return; }
    speechSynthesis.cancel(); face.ncMood('happy', 2500);
    var u = new SpeechSynthesisUtterance(text);
    u.onboundary = function () { excite(0.6); };
    u.onstart = function () { face.ncMood('speaking'); excite(0.6); say('Speaking...'); };
    u.onerror = rest;
    u.onend = function () { rest(); say(listening ? 'Listening. Just talk.' : 'Ready when you are.'); };
    speechSynthesis.speak(u);
  }

  function ask(text) {
    text = String(text || '').trim();
    if (!text) return;
    textEl.value = '';
    excite(1);
    face.ncMood('thinking');
    say('Thinking...');
    post('/api/chat', { message: text, history: history.slice(-8) }).then(function (r) {
      if (r.error) { face.ncMood('sorry', 4000); say(r.error); return; }
      history.push({ role: 'user', content: text }, { role: 'assistant', content: r.response });
      speak(r.response || '');
    }).catch(function (e) { face.ncMood('sorry', 4000); say('Could not reach the AI: ' + e); });
  }
  $('send').onclick = function () { ask(textEl.value); };
  textEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') ask(textEl.value); });
  $('close').onclick = function () { if (window.electronAPI && window.electronAPI.hideAvatar) window.electronAPI.hideAvatar(); else if (window.history.length > 1) window.history.back(); else window.close(); };

  /* ---- Hearing you: raw sound bytes into the "voice" doorway, nothing transcribed ---- */
  var ctx = null, stream = null, node = null, listening = false;
  var capturing = false, chunks = [], quietSince = 0, startedAt = 0;
  var OPEN = 0.04, CLOSE = 0.02, HANG_MS = 700, MAX_MS = 8000;

  function finish() {
    capturing = false;
    var n = 0, i; for (i = 0; i < chunks.length; i++) n += chunks[i].length;
    var all = new Float32Array(n), at = 0;
    for (i = 0; i < chunks.length; i++) { all.set(chunks[i], at); at += chunks[i].length; }
    chunks = [];
    if (n < ctx.sampleRate * 0.25) return;           // a click or a cough, not speech
    var bytes = pcmToBytes(all, ctx.sampleRate, VOICE_RATE, VOICE_MAX);
    say('Sending the first ' + Math.round(bytes.length / VOICE_RATE * 1000) + ' ms of what you said (' + bytes.length + ' bytes)...');
    post('/api/doorways/send', { name: 'voice', data: b64(bytes) }).then(function (r) {
      if (r.error) { say(r.error); return; }
      return post('/api/doorways/receive', { name: 'voice', bytes: 4096 }).then(function (o) {
        if (o.error) { say(o.error); return; }
        if (o.bytes > 0) playMesh(unb64(o.data)); else say('Sent. The mesh had no sound to answer with yet.');
      });
    }).catch(function (e) { say('Could not reach the AI: ' + e); });
  }

  function playMesh(bytes) {
    var pcm = new Float32Array(bytes.length);
    for (var i = 0; i < bytes.length; i++) pcm[i] = bytes[i] / 127.5 - 1;
    var buf = ctx.createBuffer(1, pcm.length, VOICE_RATE);
    buf.copyToChannel(pcm, 0);
    var src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination);
    face.ncMood('speaking');
    var pulse = setInterval(function () { excite(0.3); }, 120);
    src.onended = function () { clearInterval(pulse); rest(); say('Listening.'); };
    say('The mesh is making sound (' + bytes.length + ' bytes)...');
    src.start();
  }

  function onAudio(e) {
    var data = e.inputBuffer.getChannelData(0), sum = 0, i;
    for (i = 0; i < data.length; i++) sum += data[i] * data[i];
    var level = Math.sqrt(sum / data.length), now = performance.now();
    if (listening) { excite(Math.min(0.2, level * 2)); }
    if (!capturing) {
      if (level > OPEN) {
        capturing = true; startedAt = now; quietSince = 0; chunks = [];
        if ('speechSynthesis' in window) speechSynthesis.cancel();   // you spoke over it: it stops
        say('Hearing you...');
      }
    }
    if (capturing) {
      chunks.push(new Float32Array(data));
      if (level < CLOSE) { if (!quietSince) quietSince = now; } else quietSince = 0;
      if ((quietSince && now - quietSince > HANG_MS) || now - startedAt > MAX_MS) finish();
    }
  }

  function stopListening() {
    listening = false; rest(); micBtn.classList.remove('live');
    if (node) { node.disconnect(); node.onaudioprocess = null; node = null; }
    if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
    say('Listening is off. Press the mic or type.');
  }

  micBtn.onclick = function () {
    if (listening) { stopListening(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { say('This window cannot reach a microphone.'); return; }
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false } }).then(function (s) {
      stream = s;
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === 'suspended') ctx.resume();
      var src = ctx.createMediaStreamSource(s);
      node = ctx.createScriptProcessor(2048, 1, 1);
      node.onaudioprocess = onAudio;
      src.connect(node); node.connect(ctx.destination);
      listening = true; rest(); micBtn.classList.add('live');
      say('Listening. Just talk.');
    }).catch(function () { say('The microphone was not allowed.'); });
  };

  /* ---- Pictures the mesh makes: raw 32x32 RGBA on the sphere ---- */
  var faceOn = false, faceBuf = new Uint8Array(0), faceCanvas = $('face'), faceCtx = faceCanvas.getContext('2d');
  $('faces').onclick = function () { faceOn = !faceOn; this.classList.toggle('primary', faceOn); if (!faceOn) faceCanvas.classList.remove('on'); };
  setInterval(function () {
    if (!faceOn || document.hidden) return;
    post('/api/doorways/receive', { name: 'face', bytes: FACE * FACE * 4 - faceBuf.length }).then(function (o) {
      if (o.error || !o.bytes) return;
      var got = unb64(o.data), merged = new Uint8Array(faceBuf.length + got.length);
      merged.set(faceBuf, 0); merged.set(got, faceBuf.length); faceBuf = merged;
      if (faceBuf.length >= FACE * FACE * 4) {
        faceCtx.putImageData(new ImageData(new Uint8ClampedArray(faceBuf.subarray(0, FACE * FACE * 4)), FACE, FACE), 0, 0);
        faceBuf = new Uint8Array(0); faceCanvas.classList.add('on');
      }
    }).catch(function () {});
  }, 10000);
  if (saved() !== 'none') pick(saved(), true); else pick('none', true);
})();
</script>
</body>
</html>
`;
