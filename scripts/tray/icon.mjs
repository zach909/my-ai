/**
 * icon.mjs -- the menu bar icon, drawn here: the app's ring (the same wavy band as public/icon.svg, read from that
 * file) in soft silver, with a small dot when something needs a look. Pixels only, no image library: the D-Bus tray
 * wants ARGB32 pixmaps, and the GNOME extension wants a PNG file (written with node:zlib).
 *
 * Palette (AGENTS.md, VISUAL STYLE): ring #d8d8d8, dimmed while the engine starts, error pink #ff9aa8 when it
 * stopped, text white #f0f0f0 for the "new" dot. No orange, no blue.
 */
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const RING = [0xd8, 0xd8, 0xd8];
const EDGE = [0x12, 0x12, 0x12];
const SPARK = [0xff, 0xff, 0xff];
/** How many pictures the thinking icon cycles through (the tray shows a new one about every 125 ms). */
export const THINK_FRAMES = 16;
const DOT = { unseen: [0xf0, 0xf0, 0xf0], error: [0xff, 0x9a, 0xa8], waiting: [0xd8, 0xd8, 0xd8] };

/* The thinking-power solids (interface/solids.ts, read from the built dist/ copy: the 5 Platonic and 13 Archimedean
 * solids, fewest faces first; owner, 2026-12-18: "more sides more power"). While the AI thinks, the icon turns the
 * solid for the turn's Neurons dial. Without a build there are none, and thinking shows the ring with a breathing
 * centre instead. */
export let SOLIDS = [];
try { ({ SOLIDS } = await import(new URL('../../dist/interface/solids.js', import.meta.url).href)); } catch { /* not built */ }

/** The solid's edges for one frame, turned and flattened into the icon's 0..1 box: [x1, y1, x2, y2, depth]. */
export function solidEdges(level, frame) {
  const s = SOLIDS[Math.max(0, Math.min(SOLIDS.length - 1, level | 0))];
  if (!s) return null;
  // One loop of frames is one whole turn about the upright axis, so it never jumps.
  const ay = (frame / THINK_FRAMES) * Math.PI * 2;
  const ax = 0.55;
  const cy = Math.cos(ay); const sy = Math.sin(ay); const cx = Math.cos(ax); const sx = Math.sin(ax);
  const p = s.vertices.map(([x0, y0, z0]) => {
    const x = x0 * cy + z0 * sy; let z = -x0 * sy + z0 * cy;
    const y = y0 * cx - z * sx; z = y0 * sx + z * cx;
    return [0.5 + x * 0.4, 0.5 + y * 0.4, z];
  });
  return s.edges.map(([i, j]) => [p[i][0], p[i][1], p[j][0], p[j][1], (p[i][2] + p[j][2]) / 2]);
}

/** The ring's outline as points in a 0..1 box, from the logo's own path; a circle if the logo cannot be read. */
export function ringOutline(svgPath) {
  let pts = [];
  try {
    const svg = readFileSync(svgPath, 'utf8');
    const d = /<path d="(M[^"]+)"/.exec(svg)?.[1];
    if (d) pts = bezierPoints(d);
  } catch { /* fall back to a circle */ }
  if (pts.length < 8) {
    for (let k = 0; k < 96; k++) { const a = (k / 96) * Math.PI * 2; pts.push([0.5 + 0.33 * Math.cos(a), 0.5 + 0.33 * Math.sin(a)]); }
    return pts;
  }
  // The logo's ring sits inside a 512 box with margin; fit it to the icon with a little room for the stroke.
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const span = Math.max(x1 - x0, y1 - y0);
  const cx = (x0 + x1) / 2; const cy = (y0 + y1) / 2;
  return pts.map(([x, y]) => [0.5 + ((x - cx) / span) * 0.76, 0.5 + ((y - cy) / span) * 0.76]);
}

/** Sample an SVG path made of M and C commands into points. */
function bezierPoints(d) {
  const nums = d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  if (nums.length < 8) return [];
  const out = [];
  let [px, py] = [nums[0], nums[1]];
  for (let i = 2; i + 5 < nums.length; i += 6) {
    const [c1x, c1y, c2x, c2y, x, y] = nums.slice(i, i + 6);
    for (let s = 0; s < 6; s++) {
      const t = s / 6; const u = 1 - t;
      out.push([u * u * u * px + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x, u * u * u * py + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y]);
    }
    px = x; py = y;
  }
  return out;
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax; const dy = by - ay;
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  const x = ax + t * dx - px; const y = ay + t * dy - py;
  return Math.sqrt(x * x + y * y);
}

/**
 * One square icon of `size` pixels as RGBA bytes (row by row, top first).
 * state: 'ready' | 'starting' | 'error' | 'thinking'; badge: null | 'unseen' | 'error' | 'waiting'.
 * 'thinking' is one of THINK_FRAMES frames (`frame`) of a turning Platonic solid (`solid`: 0 tetrahedron .. 17 snub
 * dodecahedron, more faces for more thinking power) round a breathing sphere, as in the chat (interface/thinking-icon.ts).
 */
export function drawIcon(size, outline, { state = 'ready', badge = null, frame = 0, solid: level = 8 } = {}) {
  const px = new Uint8Array(size * size * 4);
  const width = Math.max(1.6, size * 0.1); // stroke width in pixels
  const edgeW = Math.max(0.8, size * 0.04); // the dark edge round the band and the dot
  const ringAlpha = state === 'starting' ? 0.55 : 1;
  const ringColour = state === 'error' ? DOT.error : RING;
  const pts = outline.map(([x, y]) => [x * size, y * size]);
  // Thinking: the turning solid's edges in place of the ring (nearer edges brighter).
  const edges = state === 'thinking' && SOLIDS.length ? solidEdges(level, frame).map(([a, b, c, d, z]) => [a * size, b * size, c * size, d * size, z]) : null;
  const thinking = state === 'thinking';
  const core = thinking ? { r: size * (0.1 + 0.035 * Math.sin((frame / THINK_FRAMES) * Math.PI * 2)), c: 0.5 * size } : null;
  const dot = badge ? { r: size * 0.2, cx: size * 0.79, cy: size * 0.21, c: DOT[badge] ?? DOT.unseen } : null;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cx = x + 0.5; const cy = y + 0.5;
      let d = Infinity;
      for (let k = 0; k < pts.length; k++) {
        const a = pts[k]; const b = pts[(k + 1) % pts.length];
        const s = segDist(cx, cy, a[0], a[1], b[0], b[1]);
        if (s < d) d = s;
      }
      // A thin dark edge under the silver band, so the icon reads on light panels as well as dark ones.
      const edge = Math.max(0, Math.min(1, width / 2 + edgeW + 0.5 - d)) * 0.72 * ringAlpha;
      const band = Math.max(0, Math.min(1, width / 2 + 0.5 - d)) * ringAlpha;
      let layers = [[EDGE, edge], [ringColour, band]];
      if (edges) {
        // The solid, drawn instead of the ring: each edge thinner and dimmer the further back it is.
        layers = [];
        let de = Infinity; let ze = 0;
        for (const [ax, ay, bx, by, z] of edges) {
          const w = (z > 0 ? 1 : 0.7) * Math.max(1, size * (edges.length > 60 ? 0.045 : 0.07)) / 2;
          const dd = segDist(cx, cy, ax, ay, bx, by) - w;
          if (dd < de) { de = dd; ze = z; }
        }
        layers.push([EDGE, Math.max(0, Math.min(1, edgeW + 0.5 - de)) * 0.72]);
        layers.push([ze > 0 ? SPARK : RING, Math.max(0, Math.min(1, 0.5 - de)) * (ze > 0 ? 1 : 0.75)]);
      }
      if (thinking) {
        const dc = Math.hypot(cx - core.c, cy - core.c);
        layers.push([EDGE, Math.max(0, Math.min(1, core.r + edgeW + 0.5 - dc)) * 0.72]);
        layers.push([SPARK, Math.max(0, Math.min(1, core.r + 0.5 - dc))]);
      }
      if (dot) {
        const dd = Math.hypot(cx - dot.cx, cy - dot.cy);
        // Clear the band under the dot (with a gap), then the dot with its own dark edge.
        const gap = Math.max(0, Math.min(1, dot.r + edgeW + 1 + 0.5 - dd));
        layers = layers.map(([c, al]) => [c, al * (1 - gap)]);
        layers.push([EDGE, Math.max(0, Math.min(1, dot.r + edgeW + 0.5 - dd)) * 0.72]);
        layers.push([dot.c, Math.max(0, Math.min(1, dot.r + 0.5 - dd))]);
      }
      // "over" compositing of the layers, bottom first
      let a = 0; let r = 0; let g = 0; let bl = 0;
      for (const [c, al] of layers) {
        if (al <= 0) continue;
        const na = al + a * (1 - al);
        r = (c[0] * al + r * a * (1 - al)) / na; g = (c[1] * al + g * a * (1 - al)) / na; bl = (c[2] * al + bl * a * (1 - al)) / na;
        a = na;
      }
      const i = (y * size + x) * 4;
      px[i] = Math.round(r); px[i + 1] = Math.round(g); px[i + 2] = Math.round(bl); px[i + 3] = Math.round(a * 255);
    }
  }
  return px;
}

/** RGBA -> the ARGB32 big-endian bytes the StatusNotifierItem spec asks for. */
export function toArgb(rgba) {
  const out = Buffer.alloc(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) { out[i] = rgba[i + 3]; out[i + 1] = rgba[i]; out[i + 2] = rgba[i + 1]; out[i + 3] = rgba[i + 2]; }
  return out;
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** RGBA -> a PNG file's bytes (for the GNOME extension, which shows an icon from a file). */
export function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) Buffer.from(rgba.buffer, rgba.byteOffset + y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
