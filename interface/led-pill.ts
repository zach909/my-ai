/**
 * The LED pill: a small dark capsule covered in a grid of dots, like a dot-matrix display. It sits at the bottom of
 * the page and opens the voice orb (interface/voice-orb.ts), the same as Ctrl+Alt+Space does.
 *
 * It idles on a soft wave of lit dots. While the orb is open it scrolls a line of text across the grid instead.
 * The text is drawn once onto a tiny offscreen canvas, one pixel per dot, and read back into the grid, so any system
 * font works and nothing is fetched. The look is the app's own: coral dots on warm glass, no blue.
 *
 * Written on the browser's own 2D canvas and Node built-ins only. Cosmetic: if the script cannot run, the page is
 * the same without the pill.
 */

export const LED_PILL_CSS = String.raw`
#nc-led { position: fixed; left: 50%; bottom: max(16px, env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 40; width: 232px; height: 56px; padding: 0; border: 1px solid rgba(255, 228, 218, 0.2); border-radius: 999px; background: rgba(16, 10, 12, 0.72); backdrop-filter: blur(26px) saturate(1.5); -webkit-backdrop-filter: blur(26px) saturate(1.5); box-shadow: 0 1px 0 rgba(255, 255, 255, 0.16) inset, 0 18px 46px rgba(0, 0, 0, 0.45), 0 0 40px rgba(214, 150, 138, 0.16); cursor: pointer; overflow: hidden; transition: transform 0.45s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.3s; animation: nc-led-in 0.6s cubic-bezier(0.34, 1.56, 0.64, 1) both; }
#nc-led:hover { transform: translateX(-50%) translateY(-2px) scale(1.03); box-shadow: 0 1px 0 rgba(255, 255, 255, 0.2) inset, 0 22px 52px rgba(0, 0, 0, 0.5), 0 0 56px rgba(214, 150, 138, 0.28); }
#nc-led:active { transform: translateX(-50%) scale(0.95); }
#nc-led:focus-visible { outline: 2px solid rgba(227, 169, 157, 0.7); outline-offset: 3px; }
#nc-led canvas { display: block; width: 100%; height: 100%; }
@keyframes nc-led-in { from { opacity: 0; transform: translateX(-50%) translateY(14px) scale(0.9); } to { opacity: 1; transform: translateX(-50%) translateY(0) scale(1); } }
@media (prefers-reduced-motion: reduce) { #nc-led, #nc-led:hover, #nc-led:active { animation: none; transition: none; transform: translateX(-50%); } }
`;

export const LED_PILL_JS = String.raw`
var ncLed = (function () {
  var COLS = 49, ROWS = 7, PITCH_X = 4, PITCH_Y = 5, PAD_X = 12, PAD_Y = 14;
  var CSS_W = 232, CSS_H = 56;
  var btn = null, cv = null, g = null, DPR = 1;
  var mask = new Uint8Array(COLS * ROWS), level = 0.35, shown = 'wave', text = '', textW = 0, scroll = 0;
  var off = null, offG = null, clock = 0, last = 0, raf = 0;
  var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function measure(s) { offG.font = 'bold 7px ui-rounded, system-ui, sans-serif'; return Math.ceil(offG.measureText(s).width); }

  /* Draws the text into the offscreen grid (one pixel per dot) and reads it back as lit dots. */
  function paintText(x0) {
    offG.clearRect(0, 0, COLS, ROWS);
    offG.fillStyle = '#fff';
    offG.font = 'bold 7px ui-rounded, system-ui, sans-serif';
    offG.textBaseline = 'top';
    offG.fillText(text, Math.round(x0), 1);
    var data = offG.getImageData(0, 0, COLS, ROWS).data;
    for (var i = 0; i < COLS * ROWS; i++) mask[i] = data[i * 4 + 3] > 110 ? 1 : 0;
  }

  /* A wave: one rising and falling line of dots that breathes, like a voice at rest. */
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
    if (!g) return;
    g.clearRect(0, 0, CSS_W, CSS_H);
    for (var r = 0; r < ROWS; r++) {
      for (var c = 0; c < COLS; c++) {
        var x = PAD_X + c * PITCH_X + PITCH_X / 2, y = PAD_Y + r * PITCH_Y + PITCH_Y / 2;
        if (mask[r * COLS + c]) {
          g.fillStyle = 'rgba(239, 208, 200, 0.95)';
          g.shadowColor = 'rgba(227, 169, 157, 0.9)'; g.shadowBlur = 4;
        } else {
          g.fillStyle = 'rgba(255, 228, 218, 0.1)';
          g.shadowBlur = 0;
        }
        g.beginPath(); g.arc(x, y, 1.25, 0, Math.PI * 2); g.fill();
      }
    }
    g.shadowBlur = 0;
  }

  function frame(now) {
    var dt = Math.min(0.05, (now - last) / 1000 || 0); last = now; clock += dt;
    var open = typeof ncOrb !== 'undefined' && ncOrb.isOpen && ncOrb.isOpen();
    var want = open ? 0.9 : 0.35;
    level += (want - level) * Math.min(1, dt * 4);
    var mode = open ? 'text' : 'wave';
    if (mode !== shown) { shown = mode; scroll = COLS; }
    if (shown === 'text') {
      scroll -= dt * 18;
      if (scroll < -textW) scroll = COLS;
      paintText(still ? 2 : scroll);
    } else {
      paintWave(clock);
    }
    draw();
    if (!still) raf = requestAnimationFrame(frame);
  }

  function size() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(CSS_W * DPR); cv.height = Math.round(CSS_H * DPR);
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
  }

  function build() {
    btn = document.createElement('button');
    btn.id = 'nc-led'; btn.type = 'button';
    btn.setAttribute('aria-label', 'Open the voice orb (Ctrl+Alt+Space)'); btn.title = 'Voice orb (Ctrl+Alt+Space)';
    cv = document.createElement('canvas');
    btn.appendChild(cv);
    document.body.appendChild(btn);
    g = cv.getContext('2d');
    off = document.createElement('canvas'); off.width = COLS; off.height = ROWS;
    offG = off.getContext('2d', { willReadFrequently: true });
    text = 'VOICE ORB  CTRL ALT SPACE   ';
    textW = measure(text);
    size();
    btn.onclick = function () { if (window.ncToggleOrb) window.ncToggleOrb(); };
    window.addEventListener('resize', size);
    last = performance.now();
    if (still) { paintWave(0); draw(); } else { raf = requestAnimationFrame(frame); }
  }

  try {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
    else build();
  } catch (e) { /* cosmetic: the page works without the pill */ }
  return { element: function () { return btn; } };
})();
`;
