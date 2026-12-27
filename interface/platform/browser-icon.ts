/**
 * The browser icon: NeuroClaw's mark in Chrome's toolbar, on the extension's tabs and in its notifications
 * (owner, Dec 26: "Browser icon"). A silver browser window with the ring inside it. The window's line is broken
 * once, with a bright neuron in the break, the same house style as the chat icons (interface/chat-icons.ts).
 * Silver on near-black: no orange, no blue.
 *
 * Drawn with plain maths, no image tool. Small sizes are drawn simpler and thicker, not shrunk, because the
 * toolbar shows this at 16 pixels. The corners outside the dark tile are see-through.
 * `node scripts/release/make-icons.mjs` writes the files in browser-extension/icons/.
 */
import { encodePng } from './icon.js';

/** Distance from a point to a rounded box's outline: negative inside. */
function roundedBox(x: number, y: number, cx: number, cy: number, hw: number, hh: number, r: number): number {
  const dx = Math.abs(x - cx) - hw + r;
  const dy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

/** Distance from a point to a line between two points. */
function segment(x: number, y: number, x1: number, y1: number, x2: number, y2: number): number {
  const vx = x2 - x1, vy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((x - x1) * vx + (y - y1) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(x - x1 - t * vx, y - y1 - t * vy);
}

interface Shape {
  /** Half the line's thickness. */
  line: number;
  /** The window: centre, half width, half height, corner. */
  cx: number; cy: number; hw: number; hh: number; r: number;
  /** Where the top bar's line is. */
  bar: number;
  ring: { cy: number; r: number; wave: number; line: number };
  dot: { x: number; y: number; r: number; gap: number };
  /** The address line and the two buttons in the top bar: only where there is room for them. */
  details: boolean;
}

/** All lengths are parts of the icon's width. */
function shapeFor(size: number): Shape {
  // 16 and 32 pixels: the top bar is solid, or the window reads as a camera. The 16 pixel lines sit on whole pixels.
  if (size <= 20) {
    return {
      line: 0.0313, cx: 0.5, cy: 0.5, hw: 0.4063, hh: 0.3438, r: 0.1, bar: 0.3125,
      ring: { cy: 0.5938, r: 0.125, wave: 0, line: 0.036 }, dot: { x: 0.86, y: 0.17, r: 0.1, gap: 0.165 }, details: false,
    };
  }
  if (size <= 40) {
    return {
      line: 0.0313, cx: 0.5, cy: 0.5, hw: 0.3906, hh: 0.3281, r: 0.11, bar: 0.3125,
      ring: { cy: 0.578, r: 0.14, wave: 0.07, line: 0.036 }, dot: { x: 0.86, y: 0.19, r: 0.075, gap: 0.135 }, details: false,
    };
  }
  return {
    line: 0.022, cx: 0.5, cy: 0.51, hw: 0.355, hh: 0.305, r: 0.095, bar: 0.345,
    ring: { cy: 0.58, r: 0.142, wave: 0.085, line: 0.031 }, dot: { x: 0.825, y: 0.235, r: 0.05, gap: 0.098 }, details: true,
  };
}

const cache = new Map<number, Buffer>();

/** The browser icon as a PNG, `size` pixels square. */
export function renderBrowserIconPng(size: number): Buffer {
  const hit = cache.get(size);
  if (hit) return hit;
  const s = shapeFor(size);
  const samples = size <= 48 ? 6 : 4;
  const out = new Uint8Array(size * size * 4);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, a = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const x = (px + (sx + 0.5) / samples) / size;
          const y = (py + (sy + 0.5) / samples) / size;
          if (roundedBox(x, y, 0.5, 0.5, 0.5, 0.5, 0.22) > 0) continue;
          a += 1;

          // The dark tile, a little lighter at the top left.
          let v = 0.115 - 0.06 * ((x + y) / 2);
          const paint = (shade: number, alpha = 1): void => { v += (shade - v) * alpha; };
          // Light runs across the metal from the top left, as on the app's ring.
          const metal = 0.86 + 0.12 * Math.cos((x + y) * Math.PI * 2.1);

          const win = roundedBox(x, y, s.cx, s.cy, s.hw, s.hh, s.r);
          const toDot = Math.hypot(x - s.dot.x, y - s.dot.y);
          if (win < 0) paint(1, y < s.bar ? 0.13 : 0.05);
          if (toDot > s.dot.gap) {
            if (!s.details && win < 0 && y < s.bar) paint(metal);
            if (Math.abs(win) < s.line) paint(metal);
            else if (s.details && win < 0 && Math.abs(y - s.bar) < s.line * 0.8) paint(metal * 0.86);
          }

          if (s.details) {
            const barY = (s.cy - s.hh + s.bar) / 2;
            for (const bx of [0.225, 0.29]) if (Math.hypot(x - bx, y - barY) < 0.017) paint(0.78);
            if (segment(x, y, 0.375, barY, 0.655, barY) < 0.015) paint(0.55);
          }

          // The ring: six rises and six dips.
          const rx = x - s.cx, ry = y - s.ring.cy;
          const wavy = s.ring.r * (1 + s.ring.wave * Math.cos(6 * Math.atan2(ry, rx) + Math.PI / 2));
          if (Math.abs(Math.hypot(rx, ry) - wavy) < s.ring.line) paint(metal);

          // The neuron: a bright dot with a soft glow.
          if (toDot < s.dot.r) paint(1);
          else if (s.details && toDot < s.dot.gap) paint(1, 0.4 * Math.pow(1 - (toDot - s.dot.r) / (s.dot.gap - s.dot.r), 2));
          r += v;
        }
      }
      const at = (py * size + px) * 4;
      const grey = a ? Math.round(Math.min(1, r / a) * 255) : 0;
      out[at] = grey; out[at + 1] = grey; out[at + 2] = grey;
      out[at + 3] = Math.round((a / (samples * samples)) * 255);
    }
  }
  const png = encodePng(size, size, out);
  cache.set(size, png);
  return png;
}
