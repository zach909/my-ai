/**
 * The 3D look: message bubbles are slabs standing in a room, buttons are keys that go down when pressed, the bar you
 * type in is a desk that leans back, and panels have a real edge. Part of the shared look: ambient.ts adds both
 * strings to /ambient.css and /ambient.js, so every page has it.
 *
 * Plain CSS transforms and shadows: no 3D library, nothing loaded. Every rule sits under html.nc-3d, which the script
 * sets unless Settings > Appearance > 3D look is off, so turning it off gives back exactly the flat page.
 *
 * Reading comes first: the message under the pointer (or being edited) turns flat, only messages already scrolled
 * towards the top lean away, and with reduced motion nothing moves with the pointer or the scroll.
 */

export const DEPTH_CSS = String.raw`
html.nc-3d { --nc-lx: 0deg; --nc-ly: 0deg;
  --nc-edge: 0 1px 0 #4a4a4a, 0 2px 0 #434343, 0 3px 0 #3b3b3b, 0 4px 0 #333, 0 5px 0 #2a2a2a, 0 6px 0 #212121;
  --nc-key: 0 1px 0 rgba(255,255,255,.3) inset, 0 1px 0 #505050, 0 2px 0 #474747, 0 3px 0 #3c3c3c, 0 4px 0 #2e2e2e, 0 9px 14px rgba(0,0,0,.5);
  --nc-key-up: 0 1px 0 rgba(255,255,255,.4) inset, 0 1px 0 #5a5a5a, 0 2px 0 #505050, 0 3px 0 #464646, 0 4px 0 #3a3a3a, 0 5px 0 #303030, 0 6px 0 #262626, 0 16px 22px rgba(0,0,0,.5);
  --nc-key-down: 0 3px 6px rgba(0,0,0,.45) inset, 0 1px 0 #2e2e2e, 0 2px 4px rgba(0,0,0,.5); }

/* Panels: a slab with a lit top, an edge you can see and a deep shadow. */
html.nc-3d .nc-glass { box-shadow: 0 1px 0 rgba(255,255,255,.3) inset, 0 -14px 30px rgba(0,0,0,.18) inset, var(--nc-edge), 0 34px 60px rgba(0,0,0,.6); }
html.nc-3d h1 { text-shadow: 0 1px 0 #a8a8a8, 0 2px 0 #7c7c7c, 0 3px 0 #525252, 0 7px 10px rgba(0,0,0,.6); }
html.nc-3d .card.click { box-shadow: var(--nc-key); transition: transform .3s cubic-bezier(.34,1.56,.64,1), box-shadow .2s, border-color .2s; }
html.nc-3d .card.click:hover { transform: perspective(700px) rotateX(5deg) translateY(-4px); box-shadow: var(--nc-key-up); }
html.nc-3d .card.click:active { transform: translateY(3px); box-shadow: var(--nc-key-down); }

/* Buttons: keys that go down. */
html.nc-3d :is(.nc-btn, .ncc-btn, #header button, #header a, #input-area button) { box-shadow: var(--nc-key); }
html.nc-3d :is(.nc-btn, .ncc-btn, #header button, #header a, #input-area button):hover:not(:disabled) { transform: translateY(-2px); box-shadow: var(--nc-key-up); }
html.nc-3d :is(.nc-btn, .ncc-btn, #header button, #header a, #input-area button):active:not(:disabled) { transform: translateY(4px); box-shadow: var(--nc-key-down); transition-duration: .06s; }

/* Boxes to type in are cut into the surface. */
html.nc-3d :is(.nc-input, #input, #ncc-find) { box-shadow: 0 4px 9px rgba(0,0,0,.6) inset, 0 1px 0 rgba(255,255,255,.16); }
html.nc-3d :is(.nc-input, #input, #ncc-find):focus { box-shadow: 0 4px 9px rgba(0,0,0,.6) inset, 0 0 0 4px rgba(185,185,185,.16); }

/* Tilted things are solid, not frosted: engines that draw without a graphics card cut a blurred backdrop off at tile
   edges once it is turned, and solid slabs read better over the ring and cost less to draw. */
html.nc-3d :is(.message, #header, #input-area, #header button, #header a, #input-area button, #input) { -webkit-backdrop-filter: none; backdrop-filter: none; }
html.nc-3d :is(#header, #input-area) { background: linear-gradient(rgba(38,38,38,.95), rgba(20,20,20,.95)); }
html.nc-3d .message { background: linear-gradient(160deg, rgba(52,52,52,.93), rgba(27,27,27,.93)); }
html.nc-3d .message.user, html.nc-3d body.ncp-on .message.ncp-mine { background: linear-gradient(200deg, rgba(84,84,84,.93), rgba(48,48,48,.93)); }
html.nc-3d body.ncp-on .message.ncp-theirs { background: linear-gradient(160deg, rgba(52,52,52,.93), rgba(27,27,27,.93)); }
html.nc-3d .message.error { background: linear-gradient(160deg, rgba(84,38,50,.94), rgba(48,22,29,.94)); }

/* The chat: a room. The top bar hangs over it, the desk leans back at the bottom, replies stand on the left turned
   towards the middle and your messages on the right. --nc-back is how far a message leans away (set per message). */
html.nc-3d #header { transform: perspective(1200px) rotateX(-9deg); transform-origin: 50% 0; box-shadow: 0 1px 0 rgba(255,255,255,.12) inset, var(--nc-edge), 0 26px 40px rgba(0,0,0,.5); }
html.nc-3d #input-area { transform: perspective(1200px) rotateX(9deg); transform-origin: 50% 100%; border-radius: 28px 28px 0 0; border-top-color: rgba(255,255,255,.4); box-shadow: 0 2px 0 rgba(255,255,255,.12) inset, 0 -22px 40px rgba(0,0,0,.4); }
html.nc-3d .message { --nc-side: 0deg; --nc-back: 0deg; --nc-far: 0px;
  transform: perspective(1100px) translateZ(var(--nc-far)) rotateX(calc(var(--nc-back) + var(--nc-lx))) rotateY(calc(var(--nc-side) + var(--nc-ly)));
  transform-origin: 50% 100%; transition: transform .28s ease-out;
  box-shadow: 0 1px 0 rgba(255,255,255,.3) inset, var(--nc-edge), 0 24px 34px rgba(0,0,0,.5); }
html.nc-3d .message:not(.nc-flash) { animation: nc-3d-in .6s cubic-bezier(.22,1.2,.36,1); }
html.nc-3d .message.ai, html.nc-3d body.ncp-on .message.ncp-theirs { --nc-side: 7deg; transform-origin: 0 100%;
  box-shadow: 0 1px 0 rgba(255,255,255,.3) inset, -1px 1px 0 #565656, -2px 2px 0 #4d4d4d, -3px 3px 0 #444, -4px 4px 0 #3a3a3a, -5px 5px 0 #303030, -6px 6px 0 #262626, 14px 28px 36px rgba(0,0,0,.5); }
html.nc-3d .message.user, html.nc-3d body.ncp-on .message.ncp-mine { --nc-side: -11deg; transform-origin: 100% 100%;
  box-shadow: 0 1px 0 rgba(255,255,255,.3) inset, 1px 1px 0 #6a6a6a, 2px 2px 0 #5f5f5f, 3px 3px 0 #545454, 4px 4px 0 #484848, 5px 5px 0 #3b3b3b, 6px 6px 0 #2e2e2e, -14px 28px 36px rgba(0,0,0,.5); }
html.nc-3d .message:hover, html.nc-3d .message:focus-within, html.nc-3d .message.nc-tools-open { transform: perspective(1100px) translateZ(0) rotateX(0deg) rotateY(0deg); }
@keyframes nc-3d-in { from { opacity: 0; transform: perspective(1100px) translateZ(-420px) rotateX(-38deg); } }

@media (max-width: 640px) {
  html.nc-3d .message.ai, html.nc-3d body.ncp-on .message.ncp-theirs { --nc-side: 5deg; }
  html.nc-3d .message.user, html.nc-3d body.ncp-on .message.ncp-mine { --nc-side: -7deg; }
  /* Upright on a phone: tilting would shrink the buttons below a comfortable tap size. (Not "none": panels inside are placed against the bar.) */
  html.nc-3d :is(#header, #input-area) { transform: translateZ(0); }
}
html.nc-3d.nc-3d-still .message { animation: none; transition: none; }
/* Printing, and people who asked their system for stronger contrast, get the flat page. */
@media print, (prefers-contrast: more) {
  html.nc-3d :is(.message, #header, #input-area) { transform: translateZ(0) !important; }
}
`;

/** Runs before the ring's script, which calls ncDepth.set() with what Settings > Appearance says. */
export const DEPTH_JS = String.raw`(function () {
  if (window.ncDepth) return;
  var html = document.documentElement, on = true, still = false, queued = false, lastLean = 0;
  var chat = document.getElementById('chat-container');

  /* Messages scrolled up towards the top lean back and away. A tall one leans less, so its text stays readable. */
  function place() {
    queued = false;
    if (!chat || !on) return;
    var top = chat.scrollTop, view = chat.clientHeight, zone = still ? 0 : Math.min(view * 0.45, top);
    var list = chat.querySelectorAll('.message'), found = [];
    for (var i = list.length - 1; i >= 0; i--) {
      var m = list[i], end = m.offsetTop + m.offsetHeight - top;
      if (end < -200) break;
      if (end - m.offsetHeight > view + 200) continue;
      var far = zone > 0 ? Math.max(0, Math.min(1, (zone - end) / zone)) : 0;
      found.push([m, far, Math.min(26, Math.asin(Math.min(1, 80 / Math.max(80, m.offsetHeight))) * 57.3)]);
    }
    for (var k = 0; k < found.length; k++) {
      found[k][0].style.setProperty('--nc-back', (found[k][1] * found[k][2]).toFixed(1) + 'deg');
      found[k][0].style.setProperty('--nc-far', Math.round(found[k][1] * -130) + 'px');
    }
  }
  function queue() { if (!queued) { queued = true; requestAnimationFrame(place); } }

  if (chat) {
    chat.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    if (window.MutationObserver) new MutationObserver(queue).observe(chat, { childList: true });
    /* The whole room turns a little with the mouse. Ten steps a second; the CSS transition fills in between. */
    window.addEventListener('pointermove', function (e) {
      if (!on || still || e.pointerType !== 'mouse' || e.buttons || e.timeStamp - lastLean < 100) return;
      lastLean = e.timeStamp;
      html.style.setProperty('--nc-ly', ((e.clientX / innerWidth - 0.5) * 6).toFixed(1) + 'deg');
      html.style.setProperty('--nc-lx', ((0.5 - e.clientY / innerHeight) * 4).toFixed(1) + 'deg');
    }, { passive: true });
  }

  function set(want, calm) {
    on = want !== false; still = !!calm;
    html.classList.toggle('nc-3d', on);
    html.classList.toggle('nc-3d-still', still);
    if (still || !on) { html.style.removeProperty('--nc-lx'); html.style.removeProperty('--nc-ly'); }
    queue();
  }
  window.ncDepth = { set: set };
  var saved = null;
  try { saved = JSON.parse(localStorage.getItem('nc_appearance') || 'null'); } catch (e) { saved = null; }
  var calm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (saved && saved.reduceMotion === 'on') calm = true;
  if (saved && saved.reduceMotion === 'off') calm = false;
  set(!saved || saved.depth !== false, calm);
})();
`;
