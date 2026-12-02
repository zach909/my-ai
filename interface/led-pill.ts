/**
 * The LED pill: a small dark capsule covered in a grid of dots, like a dot-matrix display. It is the face of the
 * popup window that Ctrl+Alt+Space brings up (interface/pill-page.ts).
 *
 * It idles on a soft wave of lit dots. say(text) scrolls a line of text across the grid once, then it settles back
 * to the wave. The text is drawn onto a tiny offscreen canvas, one pixel per dot, and read back into the grid, so any
 * system font works and nothing is fetched. The look is the app's own: coral dots on warm glass, no blue.
 *
 * Written on the browser's own 2D canvas only. Cosmetic: if it cannot run, the popup is the same without the dots.
 */

export const LED_PILL_CSS = String.raw`
.nc-led { position: relative; display: block; width: 232px; height: 56px; margin: 0 auto; padding: 0; border: 1px solid rgba(255, 228, 218, 0.2); border-radius: 999px; background: rgba(16, 10, 12, 0.72); box-shadow: 0 1px 0 rgba(255, 255, 255, 0.16) inset, 0 18px 46px rgba(0, 0, 0, 0.45), 0 0 40px rgba(214, 150, 138, 0.16); cursor: pointer; overflow: hidden; transition: transform 0.45s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.3s; }
.nc-led:hover { transform: translateY(-2px) scale(1.03); box-shadow: 0 1px 0 rgba(255, 255, 255, 0.2) inset, 0 22px 52px rgba(0, 0, 0, 0.5), 0 0 56px rgba(214, 150, 138, 0.28); }
.nc-led:active { transform: scale(0.95); }
.nc-led:focus-visible { outline: 2px solid rgba(227, 169, 157, 0.7); outline-offset: 3px; }
.nc-led canvas { display: block; width: 100%; height: 100%; }
@media (prefers-reduced-motion: reduce) { .nc-led, .nc-led:hover, .nc-led:active { transition: none; transform: none; } }
`;

export const LED_PILL_JS = String.raw`
var ncLed = (function () {
  var COLS = 49, ROWS = 7, PITCH_X = 4, PITCH_Y = 5, PAD_X = 12, PAD_Y = 14;
  var CSS_W = 232, CSS_H = 56;
  var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* Puts a pill into parent and returns its controls. */
  function mount(parent) {
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'nc-led';
    var cv = document.createElement('canvas');
    btn.appendChild(cv); parent.appendChild(btn);
    var g = cv.getContext('2d');
    var off = document.createElement('canvas'); off.width = COLS; off.height = ROWS;
    var offG = off.getContext('2d', { willReadFrequently: true });
    var mask = new Uint8Array(COLS * ROWS), level = 0.35, want = 0.35;
    var text = '', textW = 0, scroll = 0, done = null, clock = 0, last = performance.now(), raf = 0;

    function dpr() { var d = Math.min(2, window.devicePixelRatio || 1); cv.width = Math.round(CSS_W * d); cv.height = Math.round(CSS_H * d); g.setTransform(d, 0, 0, d, 0, 0); }
    dpr(); window.addEventListener('resize', dpr);

    function font() { offG.font = 'bold 7px ui-rounded, system-ui, sans-serif'; }
    function paintText(x0) {
      offG.clearRect(0, 0, COLS, ROWS); offG.fillStyle = '#fff'; font(); offG.textBaseline = 'top';
      offG.fillText(text, Math.round(x0), 1);
      var data = offG.getImageData(0, 0, COLS, ROWS).data;
      for (var i = 0; i < COLS * ROWS; i++) mask[i] = data[i * 4 + 3] > 110 ? 1 : 0;
    }
    function paintWave(t) {
      mask.fill(0);
      var env = 0.45 + level * 0.55;
      for (var c = 0; c < COLS; c++) {
        var y = 3 + Math.sin(c * 0.42 - t * 2.4) * 1.6 * env + Math.sin(c * 1.1 + t * 3.1) * 0.7 * env;
        var r = Math.round(y);
        if (r >= 0 && r < ROWS) mask[r * COLS + c] = 1;
        if (level > 0.5 && c % 3 === 0) {
          var r2 = Math.round(y + (Math.sin(c * 2.7 + t * 5) > 0 ? -1 : 1));
          if (r2 >= 0 && r2 < ROWS) mask[r2 * COLS + c] = 1;
        }
      }
    }
    function draw() {
      g.clearRect(0, 0, CSS_W, CSS_H);
      for (var r = 0; r < ROWS; r++) {
        for (var c = 0; c < COLS; c++) {
          var x = PAD_X + c * PITCH_X + PITCH_X / 2, y = PAD_Y + r * PITCH_Y + PITCH_Y / 2;
          if (mask[r * COLS + c]) { g.fillStyle = 'rgba(239, 208, 200, 0.95)'; g.shadowColor = 'rgba(227, 169, 157, 0.9)'; g.shadowBlur = 4; }
          else { g.fillStyle = 'rgba(255, 228, 218, 0.1)'; g.shadowBlur = 0; }
          g.beginPath(); g.arc(x, y, 1.25, 0, Math.PI * 2); g.fill();
        }
      }
      g.shadowBlur = 0;
    }
    function frame(now) {
      var dt = Math.min(0.05, (now - last) / 1000 || 0); last = now; clock += dt;
      level += (want - level) * Math.min(1, dt * 4);
      if (text) {
        scroll -= dt * 18;
        if (scroll < -textW) { text = ''; var cb = done; done = null; want = 0.35; if (cb) cb(); }
        else paintText(scroll);
      }
      if (!text) paintWave(clock);
      draw();
      raf = requestAnimationFrame(frame);
    }
    if (still) { paintWave(0); draw(); } else raf = requestAnimationFrame(frame);

    return {
      element: btn,
      /** Scrolls the text across the dots once, then goes back to the wave and calls then(). */
      say: function (s, then) {
        s = String(s || '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 240);
        if (!s) { if (then) then(); return; }
        text = s + '   '; font(); textW = Math.ceil(offG.measureText(text).width); scroll = COLS; done = then || null; want = 0.9;
        if (still) { paintText(2); draw(); if (then) setTimeout(then, 4000); }
      },
      /** The wave rises while something is being worked on. */
      busy: function (on) { want = on ? 1 : 0.35; },
      stop: function () { cancelAnimationFrame(raf); }
    };
  }
  return { mount: mount };
})();
`;
