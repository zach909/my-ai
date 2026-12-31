/**
 * The drawn face. Since 2026-12-31 the AI's face is the 3D head in avatar-head.ts; this one stands in where a page has
 * no WebGL, and is the picture at /avatar.svg.
 *
 * The AI's avatar (owner, 2026-12-25: "make a avitar"): a portrait of the character he drew for the sphere, the green
 * many-eyed creature with the little yellow smiley (drawShoggoth in ambient.ts), looking straight at you. One drawing,
 * used everywhere the AI shows its face: the avatar window (/avatar), the chat's header and beside each reply, and as
 * a picture of its own at /avatar.svg.
 *
 * It has moods, set with the data-mood attribute, so a page changes its face without redrawing it:
 *   idle, listening, thinking, speaking, happy, sorry.
 * While it speaks the mouth opens by --nc-av-open (0 to 1), and its eyes look toward --nc-av-x / --nc-av-y (-1 to 1).
 *
 * Plain inline SVG and CSS, no image file, nothing fetched. The frame is silver on near-black; the only colours are the
 * character's own green and the smiley's yellow (AGENTS.md, VISUAL STYLE). Under reduced motion it stands still but
 * still changes face. The markup uses single quotes only, so it can sit in a JavaScript string inside a page template.
 */

export const AVATAR_MOODS = ['idle', 'listening', 'thinking', 'speaking', 'happy', 'sorry'] as const;
export type AvatarMood = (typeof AVATAR_MOODS)[number];

/** Under this size (CSS pixels) it moves in on the face: the arms, spots and smiley would only be specks. */
export const AVATAR_DETAIL_FROM = 44;

const INK = '#0e0e0e';
const WHITE = '#f0f0f0';

/** One eye: the white, the pupil that looks around, the lid that blinks. */
function eye(x: number, y: number, rx: number, ry: number, pupil: number): string {
  return `<g class='nc-av-eye' style='transform-origin:${x}px ${y}px'>`
    + `<ellipse cx='${x}' cy='${y}' rx='${rx}' ry='${ry}' fill='${WHITE}' stroke='${INK}' stroke-width='4'/>`
    + `<g class='nc-av-pupil'><circle cx='${x}' cy='${y}' r='${pupil}' fill='${INK}'/>`
    + `<circle cx='${x - pupil * 0.35}' cy='${y - pupil * 0.4}' r='${(pupil * 0.32).toFixed(1)}' fill='#ffffff'/></g></g>`;
}

/** The drawing, in a 200 box. `@@` stands for the copy's own id, so two copies on a page never share a gradient. */
function markup(detail: boolean): string {
  const body = 'M100 42 C136 40 156 68 155 102 C154 122 160 134 166 150 C174 172 166 196 150 214 L50 214 C34 196 26 172 34 150 C40 134 46 122 45 102 C44 68 64 44 100 42 Z';
  // A tentacle, drawn twice (a dark line, then a green one inside it) so it has an outline, with suckers along it.
  // The right one is the left one mirrored.
  const curl = 'M60 164 C24 158 10 134 20 112 C28 96 45 84 45 62 C45 42 27 38 23 55';
  const suckers = [[22, 138, 3.4], [18.5, 122, 3.2], [25, 106, 2.9], [35, 92, 2.6], [42, 77, 2.3]];
  const arm = (side: 'l' | 'r') =>
    `<g class='nc-av-arm nc-av-arm-${side}'><g fill='none' stroke-linecap='round'${side === 'r' ? " transform='matrix(-1 0 0 1 200 0)'" : ''}>`
    + `<path d='${curl}' stroke='${INK}' stroke-width='21'/><path d='${curl}' stroke='#8db27f' stroke-width='13'/>`
    + `<g fill='#cfe6c4'>${suckers.map(([x, y, q]) => `<circle cx='${x}' cy='${y}' r='${q}'/>`).join('')}</g></g></g>`;
  return `<defs>`
    + `<radialGradient id='ncAvBack@@' cx='50%' cy='38%' r='68%'><stop offset='0' stop-color='#3a3a3a'/><stop offset='1' stop-color='#111111'/></radialGradient>`
    + `<linearGradient id='ncAvRim@@' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#ffffff'/><stop offset='.45' stop-color='#979797'/><stop offset='1' stop-color='#d8d8d8'/></linearGradient>`
    + `<linearGradient id='ncAvSkin@@' gradientUnits='userSpaceOnUse' x1='70' y1='30' x2='125' y2='200'><stop offset='0' stop-color='#b4d6a6'/><stop offset='.5' stop-color='#8db27f'/><stop offset='1' stop-color='#64875a'/></linearGradient>`
    + `<clipPath id='ncAvClip@@'><circle cx='100' cy='100' r='93'/></clipPath></defs>`
    + `<circle cx='100' cy='100' r='94' fill='url(#ncAvBack@@)'/>`
    + `<g clip-path='url(#ncAvClip@@)'><g class='nc-av-body'><g${detail ? '' : " transform='translate(-27 -20) scale(1.27)'"}>`
    + (detail ? arm('l') + arm('r') : '')
    + `<path d='${body}' fill='url(#ncAvSkin@@)' stroke='${INK}' stroke-width='5'/>`
    + (detail
      ? `<g fill='none' stroke='${INK}' stroke-width='4' stroke-linecap='round' opacity='.75'><path d='M72 206 C74 192 72 182 66 174'/><path d='M100 206 V184'/><path d='M128 206 C126 192 128 182 134 174'/></g>`
        + `<g fill='#5d7f54'><ellipse cx='72' cy='62' rx='5' ry='4'/><ellipse cx='129' cy='61' rx='6' ry='4.5'/><ellipse cx='146' cy='142' rx='5' ry='6'/><ellipse cx='139' cy='158' rx='3.5' ry='4'/></g>`
      : '')
    + `<g class='nc-av-open'>`
    + eye(74, 100, 21, 23, 10.5) + eye(126, 100, 21, 23, 10.5)
    + `</g>`
    + `<g class='nc-av-shut' fill='none' stroke='${INK}' stroke-width='7' stroke-linecap='round'><path d='M56 104 Q74 82 92 104'/><path d='M108 104 Q126 82 144 104'/></g>`
    + `<g class='nc-av-brows' stroke='${INK}' stroke-width='6' stroke-linecap='round'><path d='M54 80 L84 68'/><path d='M146 80 L116 68'/></g>`
    + `<g class='nc-av-third'>${eye(100, 62, 11, 9, 5)}</g>`
    + `<g fill='none' stroke='${INK}' stroke-width='6' stroke-linecap='round' stroke-linejoin='round'>`
    + `<path class='nc-av-m nc-av-m-smile' d='M80 138 Q100 156 120 138'/>`
    + `<path class='nc-av-m nc-av-m-think' d='M90 144 Q100 139 111 143'/>`
    + `<path class='nc-av-m nc-av-m-sorry' d='M84 150 Q100 135 116 150'/>`
    + `<path class='nc-av-m nc-av-m-grin' d='M76 134 Q100 141 124 134 Q121 162 100 162 Q79 162 76 134 Z' fill='#262b24'/>`
    + `<ellipse class='nc-av-m nc-av-m-talk' cx='100' cy='145' rx='15' ry='14' fill='#262b24'/></g>`
    + (detail
      ? `<g class='nc-av-smiley'><circle cx='50' cy='160' r='19' fill='#f6e878' stroke='${INK}' stroke-width='4'/><circle cx='44' cy='156' r='2.6' fill='${INK}'/><circle cx='56' cy='156' r='2.6' fill='${INK}'/><path d='M41 163 Q50 173 59 163' fill='none' stroke='${INK}' stroke-width='3.2' stroke-linecap='round'/></g>`
      : '')
    + `</g></g></g>`
    // The frame: a silver line broken once, with a bright neuron in the break, as in the chat icons.
    + `<circle cx='100' cy='100' r='95' fill='none' stroke='url(#ncAvRim@@)' stroke-width='5' stroke-linecap='round' pathLength='100' stroke-dasharray='90 10' transform='rotate(-27 100 100)'/>`
    + `<circle class='nc-av-neuron' cx='167.2' cy='32.8' r='7' fill='#ffffff'/>`;
}

/** The avatar's markup. `id` must be different for every copy on one page. */
export function avatarSvg(size = 200, mood: AvatarMood = 'idle', id = '0'): string {
  return `<svg class='nc-av' data-mood='${mood}' viewBox='0 0 200 200' width='${size}' height='${size}' aria-hidden='true' focusable='false'>`
    + markup(size >= AVATAR_DETAIL_FROM).replace(/@@/g, id) + `</svg>`;
}

/** Which parts each mood shows, and how they move. */
export const AVATAR_CSS = `
  .nc-av { display: block; flex: none; --nc-av-open: 0.5; --nc-av-x: 0; --nc-av-y: 0; }
  .nc-av-m, .nc-av-shut, .nc-av-brows { display: none; }
  .nc-av[data-mood='idle'] .nc-av-m-smile, .nc-av[data-mood='listening'] .nc-av-m-smile,
  .nc-av[data-mood='thinking'] .nc-av-m-think, .nc-av[data-mood='speaking'] .nc-av-m-talk,
  .nc-av[data-mood='happy'] .nc-av-m-grin, .nc-av[data-mood='sorry'] .nc-av-m-sorry { display: inline; }
  .nc-av[data-mood='happy'] .nc-av-shut, .nc-av[data-mood='sorry'] .nc-av-brows { display: inline; }
  .nc-av[data-mood='happy'] .nc-av-open { display: none; }
  .nc-av-pupil { transform: translate(calc(var(--nc-av-x) * 7px), calc(var(--nc-av-y) * 7px)); transition: transform .25s ease-out; }
  .nc-av-third .nc-av-pupil { transform: translate(calc(var(--nc-av-x) * 4px), calc(var(--nc-av-y) * 2px)); }
  .nc-av[data-mood='sorry'] .nc-av-open .nc-av-pupil { transform: translate(0, 6px); }
  .nc-av[data-mood='thinking'] .nc-av-open .nc-av-pupil { transform: translate(6px, -8px); }
  .nc-av[data-mood='listening'] .nc-av-open .nc-av-eye > ellipse { transform: scale(1.1); transform-box: fill-box; transform-origin: center; }
  .nc-av[data-mood='listening'] .nc-av-body { transform: rotate(-4deg) scale(1.04); }
  .nc-av-m-talk { transform-origin: 100px 145px; transform: scaleY(calc(0.25 + var(--nc-av-open) * 0.95)); transition: transform .08s linear; }
  .nc-av-body { transform-origin: 100px 200px; }
  .nc-av-arm-l { transform-origin: 58px 150px; }
  .nc-av-arm-r { transform-origin: 142px 150px; }
  .nc-av-neuron { transform-origin: 167.2px 32.8px; }
  .nc-av-smiley { transform-origin: 50px 160px; }
  .nc-av.is-live .nc-av-body { animation: ncAvBreathe 4s ease-in-out infinite; }
  .nc-av.is-live .nc-av-arm-l { animation: ncAvWave 5s ease-in-out infinite; }
  .nc-av.is-live .nc-av-arm-r { animation: ncAvWave 5.8s ease-in-out -2s infinite reverse; }
  .nc-av.is-live .nc-av-open .nc-av-eye { animation: ncAvBlink 5.2s linear infinite; }
  .nc-av.is-live .nc-av-third .nc-av-eye { animation: ncAvBlink 7.3s linear -3s infinite; }
  .nc-av.is-live[data-mood='listening'] .nc-av-body { animation: ncAvLean 2.4s ease-in-out infinite; }
  .nc-av.is-live[data-mood='thinking'] .nc-av-open .nc-av-pupil { animation: ncAvPonder 3s ease-in-out infinite; }
  .nc-av.is-live[data-mood='thinking'] .nc-av-neuron { animation: ncAvSpark .9s ease-in-out infinite; }
  .nc-av.is-live[data-mood='happy'] .nc-av-body { animation: ncAvHop .55s cubic-bezier(.34,1.56,.64,1) 2; }
  .nc-av.is-live[data-mood='happy'] .nc-av-arm-l, .nc-av.is-live[data-mood='happy'] .nc-av-arm-r { animation-duration: .7s; }
  @keyframes ncAvBreathe { 0%, 100% { transform: scale(1, 1); } 50% { transform: scale(1.012, 1.025); } }
  @keyframes ncAvLean { 0%, 100% { transform: rotate(-4deg) scale(1.04); } 50% { transform: rotate(-1.5deg) scale(1.05); } }
  @keyframes ncAvWave { 0%, 100% { transform: rotate(-4deg); } 50% { transform: rotate(6deg); } }
  @keyframes ncAvBlink { 0%, 95%, 100% { transform: scaleY(1); } 97.5% { transform: scaleY(.08); } }
  @keyframes ncAvPonder { 0%, 100% { transform: translate(6px, -8px); } 50% { transform: translate(-6px, -8px); } }
  @keyframes ncAvSpark { 0%, 100% { transform: scale(.7); } 50% { transform: scale(1.35); } }
  @keyframes ncAvHop { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-7px); } }
  @media (prefers-reduced-motion: reduce) {
    .nc-av *, .nc-av.is-live * { animation: none !important; transition: none !important; }
  }
`;

/**
 * The page side: ncDrawnAvatar(size, mood, live) -> an <svg> with ncMood(name, ms) on it. With `ms` the mood goes back to
 * idle after that long, unless something else changed it first. `live` makes it breathe, blink and move.
 */
export const AVATAR_CLIENT_JS = `
var ncAvatarN = 0;
function ncDrawnAvatar(size, mood, live) {
  var box = document.createElement('div');
  box.innerHTML = (size >= ${AVATAR_DETAIL_FROM} ? ${JSON.stringify(markupFor(true))} : ${JSON.stringify(markupFor(false))}).replace(/@@/g, 'p' + (++ncAvatarN));
  var svg = box.firstChild, timer = 0;
  svg.setAttribute('width', String(size)); svg.setAttribute('height', String(size));
  if (live) svg.classList.add('is-live');
  svg.ncMood = function (name, ms) {
    clearTimeout(timer);
    if (svg.getAttribute('data-mood') !== name) svg.setAttribute('data-mood', name);
    if (ms) timer = setTimeout(function () { svg.setAttribute('data-mood', 'idle'); }, ms);
  };
  svg.ncMood(mood || 'idle');
  return svg;
}
`;

function markupFor(detail: boolean): string {
  return avatarSvg(detail ? 200 : AVATAR_DETAIL_FROM - 1, 'idle', '@@');
}

/** The avatar as a picture file of its own (GET /avatar.svg): it carries its own styles and stands still. */
export function avatarFile(mood: AvatarMood = 'idle'): string {
  return avatarSvg(512, mood)
    .replace('<svg ', "<svg xmlns='http://www.w3.org/2000/svg' ")
    .replace("aria-hidden='true' focusable='false'", "role='img' aria-label='NeuroClaw avatar'")
    .replace('<defs>', `<style>${AVATAR_CSS}</style><defs>`);
}
