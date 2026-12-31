#!/usr/bin/env node
/**
 * Writes the README's animations and its HTML version. Node built-ins only; every drawing is plain SVG with CSS
 * keyframes, so GitHub animates them inside README.md (as images) and a browser animates them in docs/index.html.
 *
 *   node scripts/release/build-readme.mjs [--check]
 *
 * Output:  docs/media/{hero,mesh,experts,bits,learning,private,extensions}.svg   and   docs/index.html
 * docs/index.html is also the website's home page: GitHub Pages serves docs/ from main (docs/.nojekyll: as it is).
 * --check  fails when a committed file differs from what this script writes.
 *
 * The look is the project's (AGENTS.md): soft coral on warm dark, no blue, everything round, system rounded type,
 * no fonts or libraries fetched. Animation respects prefers-reduced-motion (it stops).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_URL } from './packaging.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const check = process.argv.includes('--check');

const C = { bg1: '#1a1a1e', bg0: '#0d0d10', text: '#f4f5f7', dim: 'rgba(244,245,247,.62)', coral: '#c9ced8', soft: '#eef1f5', deep: '#7d8593', line: 'rgba(235,238,244,.2)', green: '#8fe3a8', yellow: '#f2d56b' };
const FONT = "ui-rounded,'SF Pro Rounded',system-ui,-apple-system,'Segoe UI',sans-serif";

/** Halves every animation time in a card: the motion is twice as quick. */
function fastCss(css) { return css.replace(/(\d+(?:\.\d+)?)s (ease|linear|steps)/g, (m, n, t) => `${(parseFloat(n) / 2).toFixed(2)}s ${t}`); }

/** One animated card: 480x300, glass panel, caption underneath the drawing. */
function card({ id, title, caption, css = '', body, defs = '' }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 300" width="480" height="300" role="img" aria-labelledby="t-${id}">
<title id="t-${id}">${title}</title>
<defs>
<linearGradient id="bg-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.bg1}"/><stop offset="1" stop-color="${C.bg0}"/></linearGradient>
<radialGradient id="glow-${id}"><stop offset="0" stop-color="${C.coral}" stop-opacity=".35"/><stop offset="1" stop-color="${C.coral}" stop-opacity="0"/></radialGradient>
${defs}
</defs>
<style>
text{font-family:${FONT};fill:${C.text}}
.dim{fill:${C.dim}}
.line{fill:none;stroke:${C.line};stroke-width:1.5}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
${fastCss(css)}
</style>
<rect width="480" height="300" rx="32" fill="url(#bg-${id})"/>
<rect x=".75" y=".75" width="478.5" height="298.5" rx="31.5" fill="none" stroke="${C.line}"/>
${body}
<text x="240" y="276" text-anchor="middle" font-size="15" class="dim">${caption}</text>
</svg>
`;
}

/** The little agent: green body, tentacle lobes, eyes and the yellow smiley, at (x,y) with radius r. */
function agent(x, y, r, extra = '') {
  const lobes = Array.from({ length: 7 }, (_, t) => {
    const a = 0.38 + (t / 7) * Math.PI * 2;
    return `<circle cx="${(x + Math.cos(a) * r * 1.02).toFixed(1)}" cy="${(y + Math.sin(a) * r * 0.98 + r * 0.06).toFixed(1)}" r="${(r * 0.36).toFixed(1)}" fill="${C.green}"/>`;
  }).join('');
  const eye = (ex, ey, er) => `<circle cx="${(x + ex * r).toFixed(1)}" cy="${(y + ey * r).toFixed(1)}" r="${(er * r).toFixed(1)}" fill="#f4f5f7"/><circle cx="${(x + ex * r).toFixed(1)}" cy="${(y + ey * r).toFixed(1)}" r="${(er * r * 0.5).toFixed(1)}" fill="#111114"/>`;
  return `<g ${extra}>${lobes}<circle cx="${x}" cy="${y + r * 0.04}" r="${r}" fill="${C.green}"/>
${eye(-0.62, -0.5, 0.17)}${eye(0.66, -0.36, 0.14)}${eye(-0.74, 0.12, 0.11)}${eye(0.7, 0.28, 0.12)}
<circle cx="${x}" cy="${y + r * 0.1}" r="${r * 0.5}" fill="${C.yellow}"/>
<circle cx="${x - r * 0.18}" cy="${y + r * 0.0}" r="${r * 0.055}" fill="#2b2b30"/><circle cx="${x + r * 0.18}" cy="${y + r * 0.0}" r="${r * 0.055}" fill="#2b2b30"/>
<path d="M ${x - r * 0.26} ${y + r * 0.16} Q ${x} ${y + r * 0.42} ${x + r * 0.26} ${y + r * 0.16}" fill="none" stroke="#2b2b30" stroke-width="${Math.max(1.4, r * 0.05)}" stroke-linecap="round"/></g>`;
}

/** The real cord (the same formulas as interface/ambient.ts): one closed wave, six rises and six dips, a 3D bead chain.
 *  It turns about its horizontal axis in perspective; frames are drawn in plain SVG, split into the half behind the
 *  sphere and the half in front, so the sphere hides exactly what is behind it. */
function cordFrames(frames, samples) {
  const STEP = (2 * Math.PI) / 24, R0 = 22 / (Math.SQRT2 * Math.sin(STEP));
  const RISE = R0 * Math.sqrt(2 * Math.cos(STEP) * (1 - Math.cos(STEP)));
  const DIST = 237, PX = 150 / R0, CX = 240, CY = 180; /* DIST = 4.8 world units, the ambient camera */
  const out = [];
  for (let f = 0; f < frames; f++) {
    const a = (f / frames) * Math.PI * 2, b = 0.5 + 0.18 * Math.sin(2 * a), c = 0.12 * Math.cos(a);
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
    const m = [[cb * cc, -cb * sc, sb], [ca * sc - sa * (-sb * cc), ca * cc - sa * (sb * sc), -sa * cb], [sa * sc + ca * (-sb * cc), sa * cc + ca * (sb * sc), ca * cb]];
    const back = [], front = [];
    let prev = null;
    for (let n = 0; n <= samples; n++) {
      const th = (n / samples) * Math.PI * 2;
      const rad = R0 * (1.04 - 0.14 * (0.5 + 0.5 * Math.cos(12 * th)));
      const x = rad * Math.cos(th), y = RISE * Math.cos(6 * th), z = -rad * Math.sin(th);
      const X = m[0][0] * x + m[0][1] * y + m[0][2] * z, Y = m[1][0] * x + m[1][1] * y + m[1][2] * z, Z = m[2][0] * x + m[2][1] * y + m[2][2] * z;
      const k = DIST / (DIST - Z);
      const p = [CX + X * k * PX, CY - Y * k * PX, Z];
      if (prev) { const bucket = (prev[2] + p[2]) / 2 < 0 ? back : front; bucket.push([prev, p]); }
      prev = p;
    }
    out.push({ back: pathOf(back), front: pathOf(front) });
  }
  return out;
}
/** Joins consecutive segments into runs of one path string. */
function pathOf(segs) {
  let d = '', last = null;
  for (const [p, q] of segs) {
    if (last !== p) d += `M${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
    d += `L${q[0].toFixed(1)} ${q[1].toFixed(1)}`;
    last = q;
  }
  return d || 'M0 0';
}

const files = {};

// ---- hero: the real cord turning end over end in 3D around the sphere, the agent inside ----
{
  const FRAMES = 36, DUR = 4; /* one full turn every 4 s, 9 frames a second */
  const frames = cordFrames(FRAMES, 180);
  const values = (key) => frames.map((f) => f[key]).join(';');
  const layer = (key, stroke) => `<path fill="none" stroke="${stroke}" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" d="${frames[0][key]}"><animate attributeName="d" calcMode="discrete" dur="${DUR}s" repeatCount="indefinite" values="${values(key)}"/></path>`;
  files['docs/media/hero.svg'] = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 360" width="480" height="360" role="img" aria-labelledby="t-hero">
<title id="t-hero">NeuroClaw: a cord of beads turning end over end around a glowing sphere with a small green agent inside</title>
<defs>
<linearGradient id="bgh-hero" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.bg1}"/><stop offset="1" stop-color="${C.bg0}"/></linearGradient>
<radialGradient id="g-hero"><stop offset="0" stop-color="${C.coral}" stop-opacity=".28"/><stop offset="1" stop-color="${C.coral}" stop-opacity="0"/></radialGradient>
<radialGradient id="s-hero" cx=".36" cy=".3" r=".8"><stop offset="0" stop-color="#3a3a42"/><stop offset=".6" stop-color="#17171c"/><stop offset="1" stop-color="#0a0a0c"/></radialGradient>
<linearGradient id="c-front" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".45" stop-color="#b4bac5"/><stop offset="1" stop-color="#6b7280"/></linearGradient>
<linearGradient id="c-back" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6b717c"/><stop offset="1" stop-color="#2c2f36"/></linearGradient>
</defs>
<style>
@keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}
@keyframes breathe{0%,100%{opacity:.55}50%{opacity:1}}
.agent{animation:bob 1.6s ease-in-out infinite}
.glow{animation:breathe 1.6s ease-in-out infinite}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
</style>
<rect width="480" height="360" rx="44" fill="url(#bgh-hero)"/><rect x=".75" y=".75" width="478.5" height="358.5" rx="43.5" fill="none" stroke="${C.line}"/>
<circle class="glow" cx="240" cy="180" r="150" fill="url(#g-hero)"/>
<g>${layer('back', 'url(#c-back)')}</g>
<circle cx="240" cy="180" r="113" fill="url(#s-hero)" stroke="#ffffff" stroke-opacity=".18" stroke-width="1.5"/>
<g class="agent">${agent(240, 182, 62)}</g>
<g>${layer('front', 'url(#c-front)')}</g>
</svg>
`;
}

// ---- 1. neural mesh: neurons link through hubs, not to every other neuron ----
{
  const hubs = [{ x: 165, a: [100, 140, 180, 220, 260] }, { x: 315, a: [80, 40, 0, -40, -80] }], hy = 122;
  const leaves = hubs.flatMap((h) => h.a.map((d) => [h.x, h.x + 84 * Math.cos((d * Math.PI) / 180), hy + 66 * Math.sin((d * Math.PI) / 180)]));
  const edge = (x1, y1, x2, y2, i, w = '') => `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="line"${w}/><line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="sig" style="animation-delay:${(i * 0.23).toFixed(2)}s"/>`;
  const edges = leaves.map(([hx, x, y], i) => edge(x, y, hx, hy, i)).join('') + edge(165, hy, 315, hy, 3, ' style="stroke-width:3"');
  const nodes = leaves.map(([, x, y], i) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="8" class="node" style="animation-delay:${(i * 0.31).toFixed(2)}s"/>`).join('')
    + hubs.map((h) => `<circle cx="${h.x}" cy="${hy}" r="18" fill="${C.coral}" stroke="${C.soft}" stroke-width="2"/>`).join('');
  files['docs/media/mesh.svg'] = card({
    id: 'mesh', title: 'Neural mesh: neurons link through hubs that relay their signals', caption: 'Neural mesh: neurons link through hubs',
    css: `@keyframes flow{to{stroke-dashoffset:-24}}@keyframes pulse{0%,100%{fill:${C.deep};r:7}50%{fill:${C.soft};r:10}}
.sig{fill:none;stroke:${C.coral};stroke-width:2.5;stroke-dasharray:4 20;stroke-linecap:round;animation:flow 1.6s linear infinite}
.node{fill:${C.deep};animation:pulse 3s ease-in-out infinite}`,
    body: `<g transform="translate(0,8)">${edges}${nodes}</g>`,
  });
}

// ---- 2. mixture of experts: a router sends each request to one expert ----
{
  const experts = [['code', 50], ['words', 100], ['logic', 150], ['memory', 200]];
  const ex = experts.map(([name, y], i) => `<g><rect x="340" y="${y - 6}" width="100" height="36" rx="18" class="exp" style="animation-delay:${i}s"/><text x="390" y="${y + 17}" text-anchor="middle" font-size="15">${name}</text></g>
`).join('');
  const pk = experts.map(([, y], i) => `<circle cx="76" cy="148" r="7" class="pkt" style="--mx:130px;--my:0px;--dx:264px;--dy:${y + 12 - 148}px;animation-delay:${i}s"/>`).join('');
  files['docs/media/experts.svg'] = card({
    id: 'moe', title: 'Mixture of experts: a router sends each request to the one expert that fits', caption: 'Mixture of experts: only the right specialist wakes up',
    css: `@keyframes lit{0%{fill:rgba(244,246,250,.07);stroke:${C.line}}5%,22%{fill:rgba(201,206,216,.3);stroke:${C.coral}}30%,100%{fill:rgba(244,246,250,.07);stroke:${C.line}}}
@keyframes go{0%{opacity:0;transform:translate(0,0)}3%{opacity:1}10%{opacity:1;transform:translate(var(--mx),var(--my))}22%{opacity:1;transform:translate(var(--dx),var(--dy))}27%,100%{opacity:0;transform:translate(var(--dx),var(--dy))}}
@keyframes hum{0%,100%{opacity:.75}50%{opacity:1}}
.exp{fill:rgba(244,246,250,.07);stroke:${C.line};stroke-width:1.5;animation:lit 4s ease-in-out infinite}
.pkt{fill:${C.soft};opacity:0;animation:go 4s ease-in-out infinite}
.router{animation:hum 2s ease-in-out infinite}`,
    body: `<circle cx="76" cy="148" r="22" fill="none" stroke="${C.coral}" stroke-width="2" stroke-opacity=".6"/><text x="76" y="182" text-anchor="middle" font-size="13" class="dim">request</text>
${pk}<rect class="router" x="170" y="118" width="70" height="60" rx="30" fill="rgba(201,206,216,.16)" stroke="${C.coral}" stroke-opacity=".55" stroke-width="1.5"/><text x="205" y="153" text-anchor="middle" font-size="14" fill="${C.soft}" style="fill:${C.soft}">router</text>
<path d="M98 148H170M240 148L340 60M240 148L340 110M240 148L340 160M240 148L340 210" class="line"/>${ex}`,
  });
}

// ---- 3. raw bits: no tokenizer ----
{
  const rows = Array.from({ length: 6 }, (_, r) => {
    const bits = Array.from({ length: 22 }, (_, i) => ((i * 7 + r * 5 + (i * r) % 3) % 3 === 0 ? '1' : '0')).join(' ');
    return `<text x="-260" y="${70 + r * 24}" font-size="17" class="bit" style="animation-duration:${(5 + r * 0.7).toFixed(1)}s;animation-delay:-${r * 1.3}s">${bits}</text>`;
  }).join('');
  files['docs/media/bits.svg'] = card({
    id: 'bits', title: 'Raw bits flowing into the mesh with no tokenizer', caption: 'Text, audio and images go in as raw bits: no tokenizer',
    css: `@keyframes run{from{transform:translateX(0)}to{transform:translateX(560px)}}@keyframes beat{0%,100%{transform:scale(1)}50%{transform:scale(1.08)}}
.bit{fill:${C.coral};letter-spacing:2px;animation:run 6s linear infinite;opacity:.85;font-family:ui-monospace,Menlo,Consolas,monospace}
.core{transform-origin:400px 130px;animation:beat 1.6s ease-in-out infinite}`,
    body: `${rows}<rect x="330" y="0" width="150" height="300" fill="${C.bg1}"/><g class="core"><circle cx="400" cy="130" r="64" fill="url(#glow-bits)"/><circle cx="400" cy="130" r="42" fill="#1c1c21" stroke="${C.coral}" stroke-opacity=".6" stroke-width="2"/>${agent(400, 132, 22)}</g>`,
    defs: '',
  });
}

// ---- 4. self-improvement: a repeated pattern becomes a permanent skill ----
files['docs/media/learning.svg'] = card({
  id: 'learn', title: 'Self-improvement: a pattern seen three times becomes a permanent skill', caption: 'Self-improving: patterns that repeat become skills',
  css: `@keyframes chip{0%,100%{opacity:0;transform:translateY(8px)}8%,60%{opacity:1;transform:translateY(0)}70%{opacity:0;transform:translate(60px,0)}}
@keyframes skill{0%,62%{opacity:0;transform:scale(.3)}72%,92%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(.3)}}
@keyframes grow{0%,70%{stroke-dashoffset:140}85%,92%{stroke-dashoffset:0}100%{stroke-dashoffset:140;opacity:0}}
@keyframes count{0%,12%{opacity:0}16%,60%{opacity:1}66%,100%{opacity:0}}
.chipt{opacity:0;animation:chip 7s ease-in-out infinite}
.chip{fill:rgba(201,206,216,.2);stroke:${C.coral};stroke-width:1.5;animation:chip 7s ease-in-out infinite}
.skill{transform-box:fill-box;transform-origin:center;fill:rgba(143,227,168,.22);stroke:${C.green};stroke-width:2;animation:skill 7s ease-in-out infinite}
.tent{fill:none;stroke:${C.green};stroke-width:7;stroke-linecap:round;stroke-dasharray:140;animation:grow 7s ease-in-out infinite}
.cnt{animation:count 7s ease-in-out infinite}`,
  body: `<g>${[0, 1, 2].map((i) => `<rect class="chip" x="${52 + i * 70}" y="${96 + (i % 2) * 8}" width="56" height="34" rx="17" style="animation-delay:${i * 0.9}s"/><text x="${80 + i * 70}" y="${118 + (i % 2) * 8}" text-anchor="middle" font-size="13" class="chipt" style="animation-delay:${i * 0.9}s">fix</text>`).join('')}</g>
<text class="cnt dim" x="130" y="176" text-anchor="middle" font-size="14">seen 3 times</text>
<circle cx="360" cy="150" r="50" fill="#1c1c21" stroke="${C.coral}" stroke-opacity=".6" stroke-width="2"/>
<path class="tent" d="M360 150 C 380 110, 420 110, 420 70"/><rect class="skill" x="396" y="40" width="60" height="34" rx="17"/><text class="skill" x="426" y="62" text-anchor="middle" font-size="13" style="fill:${C.green};animation-name:skill;stroke:none">skill</text>`,
});

// ---- 5. local-first and private ----
files['docs/media/private.svg'] = card({
  id: 'priv', title: 'Local first: the app runs in its own window on this computer and nothing leaves it', caption: 'Local-first: your own window, no cloud, no account',
  css: `@keyframes slide{0%,8%{opacity:0;transform:translateY(14px)}18%,86%{opacity:1;transform:translateY(0)}96%,100%{opacity:0}}
@keyframes lock{0%,100%{transform:scale(1)}50%{transform:scale(1.1)}}
@keyframes fade{0%,100%{opacity:.25}50%{opacity:.4}}
.b{animation:slide 7s ease-in-out infinite}
.lock{transform-box:fill-box;transform-origin:center;animation:lock 2.4s ease-in-out infinite}
.cloud{animation:fade 4s ease-in-out infinite}`,
  body: `<rect x="36" y="34" width="270" height="206" rx="28" fill="rgba(244,246,250,.07)" stroke="${C.line}" stroke-width="1.5"/>
<circle cx="64" cy="58" r="6" fill="${C.coral}"/><circle cx="84" cy="58" r="6" fill="${C.deep}" opacity=".7"/><circle cx="104" cy="58" r="6" fill="${C.line}"/>
<rect class="b" x="56" y="84" width="150" height="34" rx="17" fill="rgba(201,206,216,.18)" style="animation-delay:0s"/><text class="b" x="131" y="106" text-anchor="middle" font-size="14" style="animation-delay:0s">what can you do?</text>
<rect class="b" x="110" y="130" width="176" height="34" rx="17" fill="rgba(143,227,168,.16)" style="animation-delay:.7s"/><text class="b" x="198" y="152" text-anchor="middle" font-size="14" style="animation-delay:.7s">everything, right here</text>
<rect class="b" x="56" y="176" width="120" height="34" rx="17" fill="rgba(201,206,216,.18)" style="animation-delay:1.4s"/><text class="b" x="116" y="198" text-anchor="middle" font-size="14" style="animation-delay:1.4s">offline?</text>
<g class="cloud"><path d="M356 120a26 26 0 0 1 50-8a22 22 0 0 1 8 42H364a20 20 0 0 1-8-34z" fill="none" stroke="${C.dim}" stroke-width="3" style="stroke:rgba(244,245,247,.5)"/><path d="M350 170L424 96" stroke="#f4f5f7" stroke-width="5" stroke-linecap="round"/></g>
<text x="388" y="196" text-anchor="middle" font-size="14" class="dim">no cloud</text>
<g class="lock"><rect x="368" y="216" width="40" height="28" rx="10" fill="rgba(201,206,216,.2)" stroke="${C.coral}" stroke-width="2"/><path d="M376 216v-8a12 12 0 0 1 24 0v8" fill="none" stroke="${C.coral}" stroke-width="3" stroke-linecap="round"/></g>`,
});

// ---- 6. extensions and skills plug in ----
{
  const blocks = [[60, 60, 'code'], [60, 200, 'web'], [420, 60, 'files'], [420, 200, 'voice']];
  const b = blocks.map(([x, y, name], i) => `<g class="blk" style="--fx:${240 - x}px;--fy:${130 - y}px;animation-delay:${i * 1.2}s"><rect x="${x - 36}" y="${y - 17}" width="72" height="34" rx="17" fill="rgba(143,227,168,.18)" stroke="${C.green}" stroke-width="1.8"/><text x="${x}" y="${y + 5}" text-anchor="middle" font-size="14">${name}</text></g>`).join('');
  files['docs/media/extensions.svg'] = card({
    id: 'ext', title: 'Extensions and skills plug into the mesh and become part of it', caption: 'Extensions: any skill plugs in without touching the core',
    css: `@keyframes plug{0%{opacity:0;transform:translate(0,0) scale(.8)}8%{opacity:1}40%{opacity:1;transform:translate(var(--fx),var(--fy)) scale(.5)}50%,100%{opacity:0;transform:translate(var(--fx),var(--fy)) scale(.2)}}
@keyframes ping{0%,35%{r:56;opacity:0}45%{opacity:.7}70%,100%{r:86;opacity:0}}
.blk{opacity:0;animation:plug 4.8s ease-in-out infinite}
.ping{fill:none;stroke:${C.green};stroke-width:2;animation:ping 4.8s ease-out infinite}`,
    body: `<circle cx="240" cy="130" r="86" fill="url(#glow-ext)"/><circle class="ping" cx="240" cy="130" r="56"/><circle cx="240" cy="130" r="56" fill="#1c1c21" stroke="${C.coral}" stroke-opacity=".6" stroke-width="2"/>${agent(240, 132, 30)}${b}`,
  });
}

// ---- download buttons: images, because GitHub cannot style a link in README.md ----
// Only files that really exist get a button. The desktop, Chrome and newest Android files come from the newest
// published release under fixed names (scripts/release/latest-aliases.mjs), so one link always gets the newest build.
const BUTTONS = [
  ['android-apk', 'Download .apk', true],
  ['linux-deb', 'Linux .deb', true],
  ['windows-exe', 'Windows .exe', true],
  ['macos-dmg', 'macOS .dmg', true],
  ['chrome-zip', 'Chrome .zip', true],
  ['source-zip', 'Source code .zip', false],
];
for (const [id, label, primary] of BUTTONS) {
  const w = 224, h = 52, fill = primary ? `url(#f-${id})` : C.bg1, ink = primary ? '#1c1c21' : C.soft, edge = primary ? C.soft : C.coral;
  files[`docs/media/btn-${id}.svg`] = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${label}">
<title>${label}</title>
<defs><linearGradient id="f-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.soft}"/><stop offset="1" stop-color="${C.coral}"/></linearGradient></defs>
<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="${(h - 2) / 2}" fill="${fill}" stroke="${edge}" stroke-width="2"/>
<path d="M32 17v14m-7-6l7 7l7-7M24 38h16" fill="none" stroke="${ink}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" transform="translate(0,-5) scale(1)"/>
<text x="${w / 2 + 18}" y="${h / 2 + 6}" text-anchor="middle" font-size="18" font-weight="700" style="fill:${ink};font-family:${FONT}">${label}</text>
</svg>
`;
}

// ---- the HTML README, which is also the website (GitHub Pages serves docs/ from main) ----
// GitHub Pages serves only what is in docs/, so a link to anything outside it, or to a .md file, goes to GitHub.
// A download has a button only when its file is really published. The installers and the Chrome extension come from the
// newest published release under fixed names (latest-aliases.mjs): the page asks GitHub which of those files are there
// and adds a button for each. Until then, or when GitHub does not answer, the card says it is not on GitHub yet.
const REL = `${APP_URL}/releases/download`;
const BLOB = `${APP_URL}/blob/main`;
const downloads = [
  ['Source code', 'For Linux, best on Debian. Unzip it and start it with Node, as shown below', [['.zip', `${APP_URL}/archive/refs/heads/main.zip`]]],
  ['Android', 'Sideload the .apk. The AI on the phone has nothing trained to say yet', [['.apk', `${REL}/neuroclaw-android-any.apk/NeuroClaw.apk`]]],
  ['iPhone', 'NeuroClaw on your computer can sit on the Home Screen. The app that runs on the phone itself needs an Apple account to sign it', [['How to add it', `${BLOB}/docs/IPHONE.md`]]],
];
const released = [
  ['Linux', 'For Debian and Ubuntu on a 64-bit Intel or AMD computer', '.deb', 'neuroclaw-linux-x64.deb'],
  ['Windows', 'Not signed, so Windows warns you. It opens in an Edge or Chrome window', '.exe', 'neuroclaw-windows-x64.exe'],
  ['Mac', 'For Apple chips only. Not signed, so macOS warns you', '.dmg', 'neuroclaw-macos-arm64.dmg'],
  ['Chrome extension', 'Unzip it, then use Load unpacked in Chrome. It needs NeuroClaw running on a computer', '.zip', 'neuroclaw-chrome-extension.zip', 'Its own file is not on GitHub yet. Until then, use the browser-extension folder in the source code .zip'],
];
const status = [
  ['Works today', 'The app in its own window, its pages and tools, extensions, small jobs in a text file, and training your own small networks.'],
  ['Not yet', 'Conversation on its own network. Ask it "hi" and it says it has nothing trained to say yet.'],
  ['Optional', 'Choose Kimi, an open model that also runs on your computer, in Settings and it can chat. The smallest one is a download of about 14 GB.'],
];
const features = [
  ['mesh', 'Neural mesh', 'Neurons linked through hubs that relay each signal, which you can watch travel.'],
  ['experts', 'Mixture of experts', 'A router wakes only the specialist that fits the request, so it stays fast and small.'],
  ['bits', 'Raw bits, no tokenizer', 'Text, audio and images all enter the mesh as the bits they already are.'],
  ['learning', 'Self-improving', 'Patterns that keep repeating are promoted to permanent skills; repeated mistakes are penalised.'],
  ['private', 'Local-first and private', 'One engine on your computer in its own window. No account, no cloud, no open network port.'],
  ['extensions', 'Extensions and skills', 'Plug a skill in, change it or combine it without touching the core.'],
];
const statusHtml = status.map(([h, p]) => `<div class="card dl"><h3>${h}</h3><p class="dim">${p}</p></div>`).join('\n');
const dlHtml = downloads.map(([os, note, links]) => `<div class="card dl"><h3>${os}</h3><p class="dim">${note}</p><div class="row">${links.map(([label, f], i) => `<a class="btn${i === 0 ? ' primary' : ''}" href="${f}">${label.startsWith('.') ? `Download ${label}` : label}</a>`).join('')}</div></div>`).join('\n');
const relHtml = released.map(([name, note, label, file, soon = 'Not on GitHub yet']) => `<div class="card dl"><h3>${name}</h3><p class="dim">${note}</p><div class="row" data-file="${file}" data-label="Download ${label}"><span class="soon">${soon}</span></div></div>`).join('\n');
const featHtml = features.map(([f, h, p]) => `<article class="card feat reveal"><img src="media/${f}.svg" alt="${h}" width="480" height="300" loading="lazy"><h3>${h}</h3><p class="dim">${p}</p></article>`).join('\n');

files['docs/index.html'] = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>NeuroClaw</title>
<meta name="description" content="A local-first AI agent on your own computer. It runs on Linux, with its own neural network and no account.">
<meta name="theme-color" content="${C.bg0}">
<meta property="og:type" content="website">
<meta property="og:title" content="NeuroClaw">
<meta property="og:description" content="A local-first AI agent on your own computer.">
<style>
:root{--bg0:${C.bg0};--bg1:${C.bg1};--text:${C.text};--dim:${C.dim};--coral:${C.coral};--soft:${C.soft};--deep:${C.deep};--line:${C.line};--green:${C.green};--spring:cubic-bezier(.34,1.56,.64,1)}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;min-height:100vh;color:var(--text);background:radial-gradient(1200px 700px at 50% -10%,var(--bg1),var(--bg0));font:16px/1.55 ui-rounded,'SF Pro Rounded',system-ui,-apple-system,'Segoe UI',sans-serif}
body::before{content:"";position:fixed;inset:-20%;z-index:-1;background:radial-gradient(500px 400px at 20% 30%,rgba(201,206,216,.14),transparent 70%),radial-gradient(600px 500px at 80% 70%,rgba(125,133,147,.12),transparent 70%);animation:drift 24s ease-in-out infinite alternate}
@keyframes drift{to{transform:translate(4%,3%) scale(1.08)}}
main{max-width:1080px;margin:0 auto;padding:0 20px 72px}
h1,h2,h3{line-height:1.15;margin:0}
h2{font-size:clamp(1.5rem,3.4vw,2rem);margin:64px 0 20px;text-align:center}
.dim{color:var(--dim)}
.hero{display:grid;justify-items:center;text-align:center;padding:40px 0 8px}
.hero img{width:min(420px,86vw);height:auto;filter:drop-shadow(0 20px 50px rgba(200,205,215,.16))}
.hero h1{font-size:clamp(2.2rem,6vw,3.4rem);margin-top:4px}
.hero p{max-width:640px;margin:14px 0 0}
.card{background:rgba(244,246,250,.07);border:1px solid var(--line);border-radius:32px;box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 24px 60px rgba(0,0,0,.35),0 0 40px rgba(201,206,216,.06);backdrop-filter:blur(26px) saturate(1.5);-webkit-backdrop-filter:blur(26px) saturate(1.5)}
.downloads{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:16px}
.dl{padding:20px 16px;display:grid;gap:6px;align-content:start}
.dl h3{font-size:1.25rem}.dl p{margin:0 0 10px}
.row{display:flex;flex-wrap:wrap;gap:8px}
.btn{display:inline-block;white-space:nowrap;font-size:.92rem;padding:9px 14px;border-radius:999px;border:1px solid var(--line);background:rgba(244,246,250,.07);color:var(--text);text-decoration:none;font-weight:600;transition:transform .35s var(--spring),background .2s}
.btn:hover{transform:translateY(-2px) scale(1.03);background:rgba(244,246,250,.16)}
.btn:active{transform:scale(.95)}
.btn.primary{background:rgba(201,206,216,.16);border-color:rgba(201,206,216,.5);color:var(--soft)}
.btn.primary:hover{background:rgba(201,206,216,.28)}
.soon{font-size:.92rem;padding:9px 0;color:var(--text)}
.btn:focus-visible{outline:2px solid var(--coral);outline-offset:3px}
.features{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:20px}
.feat{padding:14px 14px 22px;overflow:hidden}
.feat img{width:100%;height:auto;display:block;border-radius:22px;margin-bottom:14px}
.feat h3,.feat p{padding:0 10px}.feat p{margin:6px 0 0}
.reveal{opacity:0;transform:translateY(26px) scale(.98);transition:opacity .7s ease,transform .7s var(--spring)}
.reveal.in{opacity:1;transform:none}
.note{max-width:760px;margin:40px auto 0;padding:22px 26px;text-align:center}
.links{display:flex;flex-wrap:wrap;gap:10px;justify-content:center}
.cta{margin-top:22px}
.idea{margin-top:0}
footer{margin-top:48px;text-align:center}
a{color:var(--soft)}
a:visited{color:var(--soft)}
code{background:rgba(244,246,250,.09);border-radius:999px;padding:2px 10px}
@media (prefers-reduced-motion:reduce){body::before{animation:none}.reveal{opacity:1;transform:none;transition:none}html{scroll-behavior:auto}}
</style>
</head>
<body>
<main>
<section class="hero">
<img src="media/hero.svg" alt="A cord of beads turning end over end around a glowing sphere with a small green agent inside" width="480" height="360">
<h1>NeuroClaw</h1>
<p class="dim">A local-first AI agent on your own computer, powered by OneBrain, a neural mesh engine. No account, no cloud, no tokenizer.</p>
<div class="links cta"><a class="btn primary" href="#get">Get NeuroClaw</a><a class="btn" href="${APP_URL}">Source on GitHub</a></div>
</section>

<h2>The idea</h2>
<section class="card note idea">
<p>An AI of your own that is there all the time, remembers, makes its own skills and learns from its mistakes. The network is the architecture, and a model such as Kimi is a part that fits into it. It is not finished.</p>
</section>

<h2>Where it stands</h2>
<section class="downloads" aria-label="Where it stands">
${statusHtml}
</section>

<h2 id="get">Get NeuroClaw</h2>
<section class="downloads" aria-label="Downloads">
${dlHtml}
${relHtml}
</section>
<p class="dim" style="text-align:center;margin-top:14px">A download marked “Not on GitHub yet” gets its button here as soon as the file is published.</p>

<h2>What it does</h2>
<section class="features">
${featHtml}
</section>

<section class="card note">
<p><strong>Run it from source.</strong> You need <a href="https://nodejs.org">Node.js</a> 22 or newer. In the unzipped folder, <code>node --run app</code> opens NeuroClaw in its own window, and <code>node --run package</code> builds the installer for your system.</p>
<p class="dim">This is an educational project and it is in beta. We are not responsible for your actions or what the code does. By continuing you agree with this statement and the <a href="${BLOB}/PRIVACY.md">privacy policy</a> and <a href="${BLOB}/TERMS.md">terms and conditions</a>. Please spread the word.</p>
</section>

<footer>
<div class="links">
<a class="btn" href="${BLOB}/wiki/Home.md">Wiki</a>
<a class="btn" href="${BLOB}/docs/FILE_GUIDE.md">What every file does</a>
<a class="btn" href="${BLOB}/docs/DEEP_DIVES.md">Engine deep-dives</a>
<a class="btn" href="${BLOB}/docs/PLATFORMS.md">Platforms</a>
<a class="btn" href="${APP_URL}">Source on GitHub</a>
</div>
</footer>
</main>
<script>
(function(){var els=[].slice.call(document.querySelectorAll('.reveal'));
if(!('IntersectionObserver' in window)){els.forEach(function(e){e.classList.add('in')});return}
var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}})},{threshold:.15});
els.forEach(function(e){io.observe(e)})})();
(function(){if(!window.fetch)return;
fetch('${APP_URL.replace('https://github.com/', 'https://api.github.com/repos/')}/releases/latest').then(function(r){return r.ok?r.json():{}}).then(function(rel){
(rel.assets||[]).forEach(function(a){var row=document.querySelector('[data-file="'+a.name+'"]');
if(!row||a.state!=='uploaded')return;
var link=document.createElement('a');link.className='btn primary';link.href=a.browser_download_url;link.textContent=row.getAttribute('data-label');
row.textContent='';row.appendChild(link)})}).catch(function(){})})();
</script>
</body>
</html>
`;

// ---- write or check ----
let bad = 0;
for (const [rel, text] of Object.entries(files)) {
  const abs = path.join(ROOT, rel);
  if (check) { if (!existsSync(abs) || readFileSync(abs, 'utf8') !== text) { console.error(`stale: ${rel}`); bad++; } continue; }
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, text);
  console.log(`wrote ${rel} (${text.length} bytes)`);
}
if (bad) process.exit(1);
