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
  .nc-think-word {
    font-size: 13px; letter-spacing: 0.02em;
    background: linear-gradient(90deg, rgba(240,240,240,0.45) 0%, #ffffff 50%, rgba(240,240,240,0.45) 100%);
    background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; color: transparent;
    animation: ncThinkShimmer 1.8s linear infinite;
  }
  .nc-think-time { font-size: 12px; color: rgba(240,240,240,0.62); font-variant-numeric: tabular-nums; }
  @keyframes ncThinkShimmer { from { background-position: 100% 0; } to { background-position: -100% 0; } }
  @media (prefers-reduced-motion: reduce) {
    .nc-think-spin, .nc-think-tilt, .nc-think-core, .nc-think-glow, .nc-think-word { animation: none; }
    .nc-think-tilt { transform: scaleY(0.55); }
    .nc-think-spark { display: none; }
    .nc-think-word { color: rgba(240,240,240,0.8); background: none; }
  }
`;
