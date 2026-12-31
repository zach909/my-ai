/**
 * The app icon, drawn in code.
 *
 * It is the app's own scene: the silver cord, six rises and six dips, round the glass sphere the agent lives in, on a
 * near-black rounded tile (AGENTS.md, VISUAL STYLE: neutral silver, no orange, no blue; the green agent and its yellow
 * smiley are the only colour). Rendered here with plain maths into a PNG. Nothing is drawn from a file and no image
 * tool is involved.
 *
 * Small sizes (32 and below) get a thicker cord, a larger sphere and an agent without the details that would only
 * turn to mud, so the icon still reads in a taskbar or a browser toolbar.
 *
 * Used for the install icons of the web app (served at /app-icon-192.png and
 * /app-icon-512.png), for the Chrome extension (16/32/48/128), the desktop and phone packaging, and the icon the
 * desktop launcher installs for the dock and app menu (scripts/desktop-entry.mjs), so every platform shows the same mark.
 */
import { deflateSync, inflateSync } from 'node:zlib';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** Encode 8-bit RGBA pixels as a PNG. */
export function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** The same picture with no transparency channel at all: the App Store refuses an icon that has one. Only for PNGs encodePng made. */
export function withoutAlpha(png: Buffer): Buffer {
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  const parts: Buffer[] = [];
  for (let at = 8; at < png.length;) {
    const n = png.readUInt32BE(at);
    if (png.toString('ascii', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + n));
    at += n + 12;
  }
  const rgba = inflateSync(Buffer.concat(parts));
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) rgba.copy(raw, y * (width * 3 + 1) + 1 + x * 3, y * (width * 4 + 1) + 1 + x * 4, y * (width * 4 + 1) + 4 + x * 4);
  }
  const ihdr = Buffer.from(png.subarray(16, 29));
  ihdr[9] = 2;
  return Buffer.concat([png.subarray(0, 8), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const cache = new Map<string, Buffer>();

type Rgb = [number, number, number];
const LIGHT = [-0.46, -0.6, 0.655];
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/**
 * Render the icon at `size` pixels square: a rounded tile with see-through corners.
 * `maskable` fills the whole square and keeps everything inside the central 80%, so a launcher may crop it to a circle.
 */
export function renderIconPng(size: number, maskable = false): Buffer {
  const key = `${size}:${maskable}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const small = size <= 32;
  const SS = size >= 256 ? 2 : size >= 96 ? 3 : 6;   // supersampling, then averaged down
  const W = size * SS;
  const px = new Float32Array(W * W * 4);            // RGBA in 0..1, premultiplied only when averaged
  const depth = new Float32Array(W * W).fill(-Infinity);
  const c = W / 2;
  const fit = maskable ? 0.76 : 1;

  // The tile: a superellipse, lit a little from the top, with a thin light edge.
  const half = W / 2;
  const edgeWidth = Math.max(SS, W * 0.006);
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const u = Math.abs(x + 0.5 - c) / half, v = Math.abs(y + 0.5 - c) / half;
      const e = Math.pow(u ** 5 + v ** 5, 1 / 5);
      if (!maskable && e > 1) continue;
      const g = 0.115 - 0.065 * (y / W);
      const rim = maskable ? 0 : smooth(1 - (2 * edgeWidth) / half, 1, e) * (0.2 - 0.13 * (y / W));
      px[i] = px[i + 1] = px[i + 2] = g + rim;
      px[i + 3] = 1;
    }
  }

  const blend = (i: number, col: Rgb, a: number) => {
    for (let k = 0; k < 3; k++) px[i + k] = px[i + k] * (1 - a) + col[k] * a;
  };
  /** Every pixel within `rad` of a point, with its offset in units of `rad`. */
  const each = (ox: number, oy: number, rad: number, f: (i: number, nx: number, ny: number, rr: number) => void) => {
    const x0 = Math.max(0, Math.floor(ox - rad)), x1 = Math.min(W - 1, Math.ceil(ox + rad));
    const y0 = Math.max(0, Math.floor(oy - rad)), y1 = Math.min(W - 1, Math.ceil(oy + rad));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const nx = (x + 0.5 - ox) / rad, ny = (y + 0.5 - oy) / rad;
        const rr = nx * nx + ny * ny;
        if (rr <= 1 && px[(y * W + x) * 4 + 3] > 0) f(y * W + x, nx, ny, rr);
      }
    }
  };
  /** A solid ball: hides what is behind it and is hidden by what is in front. */
  const ball = (ox: number, oy: number, oz: number, rad: number, shade: (nx: number, ny: number, nz: number) => Rgb) => {
    each(ox, oy, rad, (p, nx, ny, rr) => {
      const nz = Math.sqrt(1 - rr);
      const z = oz + nz * rad;
      if (z <= depth[p]) return;
      depth[p] = z;
      const col = shade(nx, ny, nz);
      px[p * 4] = col[0]; px[p * 4 + 1] = col[1]; px[p * 4 + 2] = col[2];
    });
  };
  const lambert = (nx: number, ny: number, nz: number) => Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);

  // Soft silver glow behind the sphere.
  const orb = W * (small ? 0.235 : 0.215) * fit;
  each(c, c, orb * 2.1, (p, _nx, _ny, rr) => blend(p * 4, [0.86, 0.88, 0.88], 0.5 * (1 - Math.sqrt(rr)) ** 1.4));

  // The glass sphere with the agent inside it.
  each(c, c, orb, (p, nx, ny, rr) => {
    const nz = Math.sqrt(1 - rr);
    const v = 0.05 + 0.1 * lambert(nx, ny, nz) + 0.75 * (1 - nz) ** 2.6;
    blend(p * 4, [v, v * 1.01, v * 1.01], smooth(1, 0.96, Math.sqrt(rr)));
  });
  const green = (nx: number, ny: number, nz: number): Rgb => {
    const k = 0.5 + 0.62 * lambert(nx, ny, nz);
    return [clamp01(0.56 * k), clamp01(0.89 * k), clamp01(0.66 * k)];
  };
  const flat = (r: number, g: number, b: number) => (): Rgb => [r, g, b];
  const body = orb * (small ? 0.66 : 0.58);
  for (let t = 0; t < 7; t++) {                    // tentacles: small lobes round the body, drooping a little
    const a = Math.PI * 0.12 + (t / 7) * Math.PI * 2;
    const reach = body * (1.0 + 0.1 * Math.sin(t * 2.3));
    ball(c + Math.cos(a) * reach, c + Math.sin(a) * reach * 0.95 + body * 0.06, -body, body * 0.36, green);
  }
  ball(c, c + body * 0.04, 0, body, green);
  const front = body * 2;                          // the face sits on the front of the body
  if (!small) {
    for (const [ex, ey, er] of [[-0.62, -0.5, 0.17], [0.66, -0.36, 0.14], [-0.74, 0.12, 0.11], [0.7, 0.28, 0.12]]) {  // eyes
      ball(c + ex * body, c + ey * body, front, er * body, flat(0.96, 0.96, 0.94));
      ball(c + ex * body, c + ey * body, front * 1.1, er * body * 0.5, flat(0.08, 0.08, 0.08));
    }
  }
  const fy = c + body * (small ? 0.04 : 0.1), fr = body * (small ? 0.6 : 0.5);   // the yellow smiley
  ball(c, fy, front, fr, (nx, ny, nz) => { const k = 0.8 + 0.25 * lambert(nx, ny, nz); return [clamp01(0.98 * k), clamp01(0.84 * k), clamp01(0.36 * k)]; });
  if (!small) {
    const ink = flat(0.13, 0.11, 0.08);
    ball(c - fr * 0.36, fy - fr * 0.22, front * 1.5, fr * 0.11, ink);
    ball(c + fr * 0.36, fy - fr * 0.22, front * 1.5, fr * 0.11, ink);
    for (let i = 0; i <= 48; i++) {
      const a = Math.PI * (0.16 + 0.68 * (i / 48));
      ball(c + Math.cos(a) * fr * 0.56, fy + Math.sin(a) * fr * 0.52 - fr * 0.04, front * 1.5, fr * 0.07, ink);
    }
  }
  // The glass over it: a bright crescent near the top left.
  if (!small) {
    each(c, c, orb * 0.97, (p, nx, ny) => {
      const away = Math.hypot(nx - 0.2, ny - 0.24);
      const side = smooth(0.35, 0.95, (nx * LIGHT[0] + ny * LIGHT[1]) / Math.hypot(LIGHT[0], LIGHT[1]));
      const inside = smooth(1, 0.9, Math.hypot(nx, ny));
      blend(p * 4, [1, 1, 1], 0.75 * smooth(1.0, 1.14, away) * side * inside);
    });
  }

  // The cord: one closed wave, six rises and six dips, seen face on, the same shape as the logo (public/icon.svg) and
  // the top bar icon. Balls this dense, with a depth test, are one smooth tube.
  const R = W * (small ? 0.36 : 0.365) * fit;
  const cordR = W * (small ? 0.058 : 0.043) * fit;
  const lift = W * 4;                              // in front of everything drawn so far
  const steps = Math.ceil((2 * Math.PI * R * 1.5) / Math.max(1, cordR * 0.06));
  for (let n = 0; n < steps; n++) {
    const th = (n / steps) * Math.PI * 2;
    const rise = -Math.cos(6 * th);                // +1 at the top, the bottom and the four between
    const rad = R * (1 + 0.105 * rise);
    ball(c + rad * Math.cos(th), c + rad * Math.sin(th), lift + R * 0.06 * rise, cordR, (nx, ny, nz) => {
      const lam = lambert(nx, ny, nz);
      const v = clamp01(0.27 + 0.58 * lam + 0.45 * lam ** 18 + 0.12 * (1 - nz) ** 3);
      return [v, v, v];
    });
  }

  // Average down, weighting by coverage so the see-through corners do not darken the edge.
  const out = new Uint8Array(size * size * 4);
  const n = SS * SS;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const i = ((y * SS + sy) * W + (x * SS + sx)) * 4;
          const w = px[i + 3];
          r += px[i] * w; g += px[i + 1] * w; b += px[i + 2] * w; a += w;
        }
      }
      const o = (y * size + x) * 4;
      if (a === 0) continue;
      out[o] = Math.round(clamp01(r / a) * 255);
      out[o + 1] = Math.round(clamp01(g / a) * 255);
      out[o + 2] = Math.round(clamp01(b / a) * 255);
      out[o + 3] = Math.round((a / n) * 255);
    }
  }
  const png = encodePng(size, size, out);
  cache.set(key, png);
  return png;
}
