/**
 * The "AI is thinking" icon (owner, 2026-12-18: "make a icons of ai will thinking"): a small copy of the app's own
 * mark, a glowing silver sphere with the wavy ring (six rises, six dips) turning and tilting round it while a spark
 * of light runs along the cord. Shown in the chat's typing bubble and in the Ctrl+Alt+Space popup while a reply is
 * being made. The terminal's own icons, one per Bun command, are in scripts/think-icon.mjs; the top bar icon's
 * thinking frames in scripts/tray/icon.mjs.
 *
 * Plain inline SVG and CSS, no image file, nothing fetched. Silver and white only (AGENTS.md, VISUAL STYLE: no
 * orange, no blue). Under reduced motion it stands still. The markup uses single quotes only, so it can sit in a
 * JavaScript string inside a page template without escaping.
 */

import { SOLIDS, solidLevel } from './solids.js';

export { SOLIDS, solidLevel };
export type { Solid } from './solids.js';

/** The wavy ring as an SVG path in a 48 box: one smooth closed cord, radius 15 with six rises and six dips. */
function ringPath(): string {
  const n = 96;
  const pts: string[] = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const r = 15 + 1.8 * Math.sin(a * 6);
    pts.push(`${(24 + r * Math.cos(a)).toFixed(2)} ${(24 + r * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join(' L')} Z`;
}

const RING = ringPath();

/** The icon's markup. `size` is in CSS pixels. */
export function thinkingIconSvg(size = 26): string {
  return `<svg class='nc-think' viewBox='0 0 48 48' width='${size}' height='${size}' aria-hidden='true' focusable='false'>`
    + `<defs><radialGradient id='ncThinkCore' cx='38%' cy='34%' r='72%'><stop offset='0' stop-color='#ffffff'/><stop offset='0.5' stop-color='#d8d8d8'/><stop offset='1' stop-color='#6f6f6f'/></radialGradient>`
    + `<radialGradient id='ncThinkGlow'><stop offset='0' stop-color='#f0f0f0' stop-opacity='0.5'/><stop offset='1' stop-color='#f0f0f0' stop-opacity='0'/></radialGradient></defs>`
    + `<circle class='nc-think-glow' cx='24' cy='24' r='23' fill='url(#ncThinkGlow)'/>`
    + `<g class='nc-think-spin'><g class='nc-think-tilt'>`
    + `<path class='nc-think-ring' d='${RING}' pathLength='100'/>`
    + `<path class='nc-think-spark' d='${RING}' pathLength='100'/>`
    + `<path class='nc-think-spark nc-think-spark2' d='${RING}' pathLength='100'/>`
    + `</g></g>`
    + `<circle class='nc-think-core' cx='24' cy='24' r='7.5' fill='url(#ncThinkCore)'/>`
    + `</svg>`;
}

/** The icon's styles (part of CHAT_KIT_CSS, so the chat page and the popup both have them). */
export const THINKING_ICON_CSS = `
  .nc-think { display: block; flex: none; overflow: visible; }
  .nc-think-spin { transform-origin: 24px 24px; animation: ncThinkSpin 3.2s linear infinite; }
  .nc-think-tilt { transform-origin: 24px 24px; animation: ncThinkTilt 2.2s ease-in-out infinite; }
  .nc-think-ring { fill: none; stroke: #b9b9b9; stroke-width: 2.4; stroke-linejoin: round; opacity: 0.85; }
  .nc-think-spark {
    fill: none; stroke: #ffffff; stroke-width: 3; stroke-linecap: round;
    stroke-dasharray: 9 91; animation: ncThinkRun 1.3s linear infinite;
    filter: drop-shadow(0 0 2px rgba(255, 255, 255, 0.9));
  }
  .nc-think-spark2 { animation-delay: -0.65s; opacity: 0.6; }
  .nc-think-core { transform-origin: 24px 24px; animation: ncThinkBreathe 1.6s ease-in-out infinite; }
  .nc-think-glow { transform-origin: 24px 24px; animation: ncThinkGlow 1.6s ease-in-out infinite; }
  @keyframes ncThinkSpin { to { transform: rotate(360deg); } }
  @keyframes ncThinkTilt { 0%, 100% { transform: scaleY(1); } 50% { transform: scaleY(0.34); } }
  @keyframes ncThinkRun { from { stroke-dashoffset: 100; } to { stroke-dashoffset: 0; } }
  @keyframes ncThinkBreathe { 0%, 100% { transform: scale(0.9); } 50% { transform: scale(1.08); } }
  @keyframes ncThinkGlow { 0%, 100% { opacity: 0.45; transform: scale(0.85); } 50% { opacity: 1; transform: scale(1.05); } }
  .nc-think-branch { stroke: #979797; stroke-opacity: 0.7; stroke-linecap: round; }
  .nc-think-flow {
    stroke: #ffffff; stroke-linecap: round; stroke-dasharray: 14 86;
    animation: ncThinkRun 1.1s linear infinite; filter: drop-shadow(0 0 1.5px rgba(255, 255, 255, 0.9));
  }
  .nc-think-word {
    font-size: 13px; letter-spacing: 0.02em;
    background: linear-gradient(90deg, rgba(240,240,240,0.45) 0%, #ffffff 50%, rgba(240,240,240,0.45) 100%);
    background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; color: transparent;
    animation: ncThinkShimmer 1.8s linear infinite;
  }
  .nc-think-time { font-size: 12px; color: rgba(240,240,240,0.62); font-variant-numeric: tabular-nums; }
  /* The run clock (ncRunTimer): time so far, rolling up to minutes, hours, days, weeks, months, and the time-left guess. */
  .nc-run-time { font-size: 12px; color: rgba(240,240,240,0.62); font-variant-numeric: tabular-nums; white-space: nowrap; }
  @keyframes ncThinkShimmer { from { background-position: 100% 0; } to { background-position: -100% 0; } }
  /* The commands the AI runs while it thinks (ncThinkCommands): one row each, the running one shimmering. */
  .nc-cmds { display: flex; flex-direction: column; gap: 3px; margin-top: 6px; font-style: normal; max-width: min(520px, 92vw); }
  .nc-cmds:empty { display: none; }
  .nc-cmd {
    display: flex; align-items: center; gap: 6px; font-size: 12px; line-height: 1.35; color: rgba(240,240,240,0.78);
    font-family: ui-monospace, 'SF Mono', 'Cascadia Code', Menlo, monospace; white-space: nowrap; min-width: 0;
    animation: ncCmdIn 0.28s ease-out both;
  }
  .nc-cmd-icon { flex: none; width: 1.3em; display: inline-flex; justify-content: center; font-family: system-ui, sans-serif; }
  .nc-cmd-name { flex: none; color: #ffffff; }
  .nc-cmd-input { overflow: hidden; text-overflow: ellipsis; color: rgba(240,240,240,0.55); min-width: 0; }
  .nc-cmd-state { flex: none; margin-left: auto; padding-left: 8px; color: rgba(240,240,240,0.55); font-variant-numeric: tabular-nums; }
  .nc-cmd.is-running .nc-cmd-icon { animation: ncCmdPulse 1s ease-in-out infinite; }
  .nc-cmd.is-running .nc-cmd-name {
    background: linear-gradient(90deg, rgba(240,240,240,0.5) 0%, #ffffff 50%, rgba(240,240,240,0.5) 100%);
    background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; color: transparent;
    animation: ncThinkShimmer 1.4s linear infinite;
  }
  .nc-cmd.is-failed .nc-cmd-state { color: #ff8a80; }
  .nc-cmd.nc-line { animation: none; }
  .nc-cmd.nc-line.nc-line-draw { animation: ncLineDraw .42s cubic-bezier(.55,0,.25,1) both; }
  .nc-cmd.is-old { opacity: 0.72; }
  /* The rolling thinking icon (ncRollCursor): bobs on the next line, shoots along a new line as it is drawn. */
  .nc-cmds.has-cursor, .nc-roll-body.has-cursor { position: relative; }
  .nc-cmds.has-cursor { padding-left: 20px; padding-bottom: 16px; }
  .nc-cmds.has-cursor.is-empty { min-height: 18px; padding-bottom: 0; }
  .nc-roll-body.has-cursor { padding-left: 30px; padding-bottom: 20px; }
  .nc-roll-cursor {
    position: absolute; top: 9px; left: 0; z-index: 1; display: block; width: 14px; height: 14px; margin-top: -7px; pointer-events: none;
    transition: top .2s cubic-bezier(.34,1.56,.64,1), left .2s ease;
  }
  .nc-roll-body.has-cursor > .nc-roll-cursor { margin-left: 10px; }
  .nc-roll-cursor > svg { display: block; }
  .nc-roll-cursor.is-bob > svg { animation: ncRollBob 1s ease-in-out infinite; }
  .nc-roll-cursor.is-shoot { transition: left .42s cubic-bezier(.55,0,.25,1), top .2s ease; }
  .nc-roll-cursor.is-shoot > svg { filter: drop-shadow(-6px 0 4px rgba(255,255,255,.55)) drop-shadow(-12px 0 6px rgba(255,255,255,.25)); }
  .nc-line-wait { visibility: hidden; }
  .nc-line.nc-line-draw { animation: ncLineDraw .42s cubic-bezier(.55,0,.25,1) both; }
  .nc-roll-ev.nc-line { opacity: 1; transform: none; }
  .nc-roll-ev.nc-line:not(.nc-line-draw) { animation: none; }
  @keyframes ncRollBob { 0%, 100% { transform: translateY(-2px); } 50% { transform: translateY(2.5px); } }
  @keyframes ncLineDraw { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }
  @keyframes ncCmdIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
  @keyframes ncCmdPulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.22); } }
  @media (prefers-reduced-motion: reduce) {
    .nc-roll-cursor.is-bob > svg, .nc-line.nc-line-draw { animation: none; }
    .nc-roll-cursor, .nc-roll-cursor.is-shoot { transition: none; }
    .nc-cmd, .nc-cmd.is-running .nc-cmd-icon, .nc-cmd.is-running .nc-cmd-name { animation: none; }
    .nc-cmd.is-running .nc-cmd-name { color: #ffffff; background: none; }
    .nc-think-spin, .nc-think-tilt, .nc-think-core, .nc-think-glow, .nc-think-word { animation: none; }
    .nc-think-tilt { transform: scaleY(0.55); }
    .nc-think-spark, .nc-think-flow { display: none; }
    .nc-think-word { color: rgba(240,240,240,0.8); background: none; }
  }
`;

/* ── The thinking-power solids (interface/solids.ts: the 5 Platonic and 13 Archimedean solids, fewest faces first).
 * While the AI thinks, the icon is a turning silver wireframe solid round the glowing sphere: the more neurons the
 * turn runs (the Neurons dial, 0 to 100), the more faces ("more sides more power"). Instant is the tetrahedron.
 * The hive (owner: "hive mind multi shape", then an H-tree picture): every hive agent at work adds a small solid
 * of its own on a tip of an H-tree branching out from the big one. The top bar icon draws the same solids (scripts/tray/icon.mjs). */


/**
 * The page side (part of CHAT_KIT_CLIENT_JS):
 *   ncThinkLevel(neurons, instant) -> 0..17
 *   ncThinkSolid(level, size) -> an <svg> that turns that solid while it is on the page; svg.ncHive(levels) grows an
 *     H-tree from it with a small solid on each tip, one per hive agent at work (an empty list takes it away).
 * One requestAnimationFrame loop each, which stops by itself once the element is gone. Under reduced motion the
 * solids stand still at a tilt.
 */
export const THINKING_SOLID_JS = `
var NC_SOLIDS = ${JSON.stringify(SOLIDS.map((s) => ({ name: s.name, from: s.from, faces: s.faces, v: s.vertices.map((p) => p.map((x) => Math.round(x * 1e4) / 1e4)), e: s.edges })))};
function ncThinkLevel(neurons, instant) {
  if (instant) return 0;
  var n = typeof neurons === 'number' && isFinite(neurons) ? Math.max(0, Math.min(100, neurons)) : 50;
  return Math.min(NC_SOLIDS.length - 1, Math.floor(n * NC_SOLIDS.length / 101));
}
function ncThinkSolid(level, size) {
  var NS = 'http://www.w3.org/2000/svg';
  size = size || 26;
  var svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'nc-think nc-think-solid');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('width', String(size)); svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  var glow = document.createElementNS(NS, 'circle');
  glow.setAttribute('class', 'nc-think-glow'); glow.setAttribute('cx', '24'); glow.setAttribute('cy', '24'); glow.setAttribute('r', '23');
  glow.setAttribute('fill', 'rgba(240,240,240,0.14)');
  svg.appendChild(glow);
  var core = document.createElementNS(NS, 'circle');
  core.setAttribute('class', 'nc-think-core'); core.setAttribute('cx', '24'); core.setAttribute('cy', '24');
  core.setAttribute('fill', '#f0f0f0');
  // One solid's lines and corner dots, in a group of its own.
  function shape(lv) {
    var s = NC_SOLIDS[Math.max(0, Math.min(NC_SOLIDS.length - 1, lv | 0))];
    var g = document.createElementNS(NS, 'g');
    var lines = s.e.map(function () { var l = document.createElementNS(NS, 'line'); l.setAttribute('stroke-linecap', 'round'); g.appendChild(l); return l; });
    var dots = s.v.length <= 30 ? s.v.map(function () { var c = document.createElementNS(NS, 'circle'); g.appendChild(c); return c; }) : [];
    return { s: s, g: g, lines: lines, dots: dots };
  }
  function draw(sh, t, cx, cy, R, spin) {
    var ay = t * spin, ax = 0.5 + Math.sin(t * 0.7) * 0.35;
    var c1 = Math.cos(ay), s1 = Math.sin(ay), c2 = Math.cos(ax), s2 = Math.sin(ax);
    var p = sh.s.v.map(function (v) {
      var x = v[0] * c1 + v[2] * s1, z = -v[0] * s1 + v[2] * c1;
      var y = v[1] * c2 - z * s2; z = v[1] * s2 + z * c2;
      return [cx + x * R, cy + y * R, z];
    });
    var thin = R < 10 ? 0.55 : sh.s.e.length > 90 ? 0.6 : sh.s.e.length > 40 ? 0.8 : 1;
    sh.s.e.forEach(function (e, i) {
      var a = p[e[0]], b = p[e[1]], depth = (a[2] + b[2]) / 2, l = sh.lines[i];
      l.setAttribute('x1', a[0].toFixed(2)); l.setAttribute('y1', a[1].toFixed(2)); l.setAttribute('x2', b[0].toFixed(2)); l.setAttribute('y2', b[1].toFixed(2));
      l.setAttribute('stroke', depth > 0 ? '#e8e8e8' : '#8a8a8a');
      l.setAttribute('stroke-opacity', (0.4 + 0.55 * (depth + 1) / 2).toFixed(2));
      l.setAttribute('stroke-width', ((depth > 0 ? 1.9 : 1.1) * thin).toFixed(2));
    });
    sh.dots.forEach(function (d, i) {
      d.setAttribute('cx', p[i][0].toFixed(2)); d.setAttribute('cy', p[i][1].toFixed(2));
      d.setAttribute('r', (1.6 * thin).toFixed(2));
      d.setAttribute('fill', p[i][2] > 0 ? '#ffffff' : '#9a9a9a');
    });
  }
  var main = shape(level);
  svg.appendChild(main.g);
  svg.appendChild(core);
  var hive = [], tree = null, treeG = null;
  svg.setAttribute('data-solid', main.s.name);
  // The hive as an H-tree (owner, 2026-12-18: "hive", with an H-tree picture): the main solid sits where the first
  // bar crosses the middle, each level splits every tip in two at right angles, a little shorter each time, and
  // every hive agent's solid sits on a tip. The tree grows a level when the agents outgrow its tips.
  function hTree(n) {
    var depth = Math.max(1, Math.ceil(Math.log(Math.max(2, n)) / Math.LN2));
    var pts = [[24, 24]], segs = [], len = 21, across = true;
    for (var d = 0; d < depth; d++) {
      var next = [];
      pts.forEach(function (p) {
        var a = across ? [p[0] - len, p[1]] : [p[0], p[1] - len];
        var b = across ? [p[0] + len, p[1]] : [p[0], p[1] + len];
        segs.push([a, b, d]); next.push(a, b);
      });
      pts = next; across = !across; len /= Math.SQRT2;
    }
    return { tips: pts, segs: segs, depth: depth, r: depth === 1 ? 8 : depth === 2 ? 7 : 5.5 };
  }
  svg.ncHive = function (levels) {
    levels = (levels || []).slice(0, 8);
    hive.forEach(function (h) { h.g.remove(); });
    if (treeG) { treeG.remove(); treeG = null; }
    tree = levels.length ? hTree(levels.length) : null;
    hive = levels.map(function (lv) { var h = shape(lv); svg.insertBefore(h.g, core); return h; });
    if (tree) {
      treeG = document.createElementNS(NS, 'g');
      treeG.setAttribute('class', 'nc-think-tree');
      tree.segs.forEach(function (sg) {
        [['nc-think-branch'], ['nc-think-flow']].forEach(function (c) {
          var l = document.createElementNS(NS, 'line');
          l.setAttribute('class', c[0]);
          l.setAttribute('x1', String(sg[0][0])); l.setAttribute('y1', String(sg[0][1]));
          l.setAttribute('x2', String(sg[1][0])); l.setAttribute('y2', String(sg[1][1]));
          l.setAttribute('pathLength', '100');
          l.setAttribute('stroke-width', String(Math.max(0.8, 1.8 - sg[2] * 0.35)));
          if (c[0] === 'nc-think-flow') l.style.animationDelay = (-sg[2] * 0.35) + 's';
          treeG.appendChild(l);
        });
      });
      svg.insertBefore(treeG, main.g);
      // A square view round the middle, big enough for the farthest tip and its solid.
      var far = 0;
      tree.tips.forEach(function (p) { far = Math.max(far, Math.abs(p[0] - 24), Math.abs(p[1] - 24)); });
      var half = far + tree.r + 2;
      svg.setAttribute('viewBox', (24 - half).toFixed(1) + ' ' + (24 - half).toFixed(1) + ' ' + (2 * half).toFixed(1) + ' ' + (2 * half).toFixed(1));
    } else svg.setAttribute('viewBox', '0 0 48 48');
    glow.setAttribute('r', tree ? '12' : '23');
    svg.setAttribute('data-hive', String(hive.length));
    if (reduce) frame(performance.now());
  };
  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var t0 = performance.now(), started = false;
  function frame(now) {
    var t = reduce ? 0.9 : (now - t0) / 1000;
    core.setAttribute('r', tree ? '3.2' : '5.5');
    draw(main, t, 24, 24, tree ? (tree.depth >= 3 ? 6.5 : 9) : 17, 1.3);
    hive.forEach(function (h, i) {
      var tip = tree.tips[i];
      draw(h, t + i * 0.7, tip[0], tip[1], tree.r, 1.8);
    });
    if (reduce) return;
    if (svg.isConnected) { started = true; requestAnimationFrame(frame); }
    else if (!started && now - t0 < 5000) requestAnimationFrame(frame); // not on the page yet
  }
  frame(t0);
  return svg;
}
`;
