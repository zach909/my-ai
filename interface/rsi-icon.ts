/**
 * The RSI icon (Zach, 2026-12-29: "RSI icon goal bubble and ai box and a wave going out better ai. The larger the wave,
 * the bigger the goal, the bigger the bubble"). The AI in its box sends a wave out into a bubble that holds the better
 * AI it is trying to become. One number, the goal (0 to 100), sets how tall the wave is and how big the bubble is.
 *
 * Plain inline SVG with its own CSS, nothing fetched. Silver lines, green for the AI only (AGENTS.md, VISUAL STYLE).
 * It stands still under reduced motion. The markup uses double quotes only, so it can sit in a single-quoted
 * JavaScript string. The function uses nothing outside itself: the Self-improvement page sends its source to the
 * browser to redraw the icon while the goal slider moves.
 */
export function rsiIconSvg(goal: number, height = 96): string {
  const g = Math.min(100, Math.max(0, Number(goal) || 0)) / 100;
  const f = (n: number) => String(Math.round(n * 100) / 100);
  const boxRight = 52, period = 28;
  const r = 12 + 32 * g;            // the bubble
  const cx = 197 - r;
  const amp = 4 + 24 * g;           // the wave
  const id = 'ncRsi' + Math.round(g * 1000) + 'h' + Math.round(height);
  let wave = '';
  for (let x = boxRight - period; x <= cx; x += 2) {
    wave += (wave ? 'L' : 'M') + f(x) + ' ' + f(50 + amp * Math.sin(((x - boxRight) / period) * Math.PI * 2));
  }
  // The AI: a round green head with two eyes and a smile, `s` is its radius.
  const face = (x: number, y: number, s: number, smile: number) =>
    '<circle cx="' + f(x) + '" cy="' + f(y) + '" r="' + f(s) + '" fill="#8fe3a8"/>'
    + '<circle cx="' + f(x - s * 0.36) + '" cy="' + f(y - s * 0.16) + '" r="' + f(s * 0.14) + '" fill="#0e0e0e"/>'
    + '<circle cx="' + f(x + s * 0.36) + '" cy="' + f(y - s * 0.16) + '" r="' + f(s * 0.14) + '" fill="#0e0e0e"/>'
    + '<path d="M' + f(x - s * 0.4) + ' ' + f(y + s * 0.26) + 'Q' + f(x) + ' ' + f(y + s * (0.26 + smile)) + ' ' + f(x + s * 0.4) + ' ' + f(y + s * 0.26)
    + '" fill="none" stroke="#0e0e0e" stroke-width="' + f(s * 0.14) + '" stroke-linecap="round"/>';
  return '<svg class="nc-rsi" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="' + f(height * 2) + '" height="' + f(height) + '" aria-hidden="true" focusable="false">'
    + '<style>.nc-rsi-wave{animation:ncRsiWave 1.4s linear infinite}.nc-rsi-bubble{transform-box:fill-box;transform-origin:center;animation:ncRsiBubble 2.8s ease-in-out infinite}'
    + '@keyframes ncRsiWave{to{transform:translateX(' + period + 'px)}}@keyframes ncRsiBubble{0%,100%{transform:scale(.97)}50%{transform:scale(1)}}'
    + '@media (prefers-reduced-motion:reduce){.nc-rsi-wave,.nc-rsi-bubble{animation:none}}</style>'
    // The wave fades in as it leaves the box and ends behind the bubble.
    + '<defs><linearGradient id="' + id + 'f" gradientUnits="userSpaceOnUse" x1="' + (boxRight - 2) + '" y1="0" x2="' + (boxRight + 16) + '" y2="0"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient>'
    + '<mask id="' + id + '" maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="100"><rect x="' + boxRight + '" y="0" width="' + f(cx - boxRight) + '" height="100" fill="url(#' + id + 'f)"/></mask>'
    + '<radialGradient id="' + id + 'b" cx="36%" cy="30%" r="80%"><stop offset="0" stop-color="#4a4a4a"/><stop offset="1" stop-color="#1b1b1b"/></radialGradient></defs>'
    + '<g mask="url(#' + id + ')"><path class="nc-rsi-wave" d="' + wave + '" fill="none" stroke="#f0f0f0" stroke-width="' + f(2.6 + 2 * g) + '" stroke-linecap="round" stroke-linejoin="round"/></g>'
    + '<rect x="6" y="27" width="46" height="46" rx="13" fill="#1b1b1b" stroke="#b9b9b9" stroke-width="3"/>' + face(29, 50, 12, 0.22)
    + '<g class="nc-rsi-bubble"><circle cx="' + f(cx) + '" cy="50" r="' + f(r) + '" fill="url(#' + id + 'b)" stroke="#d8d8d8" stroke-width="2.4"/>'
    + face(cx, 50, r * 0.58, 0.5)
    + '<path d="M' + f(cx - r * 0.74) + ' ' + f(50 - r * 0.2) + 'A' + f(r * 0.77) + ' ' + f(r * 0.77) + ' 0 0 1 ' + f(cx - r * 0.2) + ' ' + f(50 - r * 0.74)
    + '" fill="none" stroke="#ffffff" stroke-opacity=".75" stroke-width="' + f(1.4 + 1.6 * g) + '" stroke-linecap="round"/></g></svg>';
}
