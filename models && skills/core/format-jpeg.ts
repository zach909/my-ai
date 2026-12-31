/**
 * Reading JPEG photos: own code, written from the JPEG standard (ITU T.81). Both kinds in use are read, the ordinary
 * one and the "progressive" one that arrives in layers, in grey or colour, at any colour sampling, turned the way the
 * camera says it was held (EXIF). Print colours (four inks), 12-bit and arithmetic-coded files are refused.
 */
import type { Raster } from "./format-image.js";

/** Refuse photos bigger than this many pixels. Phones and cameras make 12 to 48 million. */
export const JPEG_PIXELS = 50_000_000;

const ZIGZAG = Uint8Array.from([
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
]);

/** A Huffman table: for each code length the smallest code, the largest, and where its symbols start. */
interface Codes { min: Int32Array; max: Int32Array; at: Int32Array; symbols: Uint8Array }

function makeCodes(counts: Uint8Array, symbols: Uint8Array): Codes {
  const min = new Int32Array(17), max = new Int32Array(17).fill(-1), at = new Int32Array(17);
  let code = 0, k = 0;
  for (let len = 1; len <= 16; len++) {
    at[len] = k;
    min[len] = code;
    if (counts[len - 1]) { k += counts[len - 1]; code += counts[len - 1]; max[len] = code - 1; }
    code <<= 1;
  }
  return { min, max, at, symbols };
}

interface Part {
  id: number;
  h: number;
  v: number;
  quant: number;
  /** Blocks across and down, whole MCUs included, and the ones that really hold picture. */
  across: number;
  down: number;
  realAcross: number;
  realDown: number;
  coef: Int16Array;
  dc: Codes | null;
  ac: Codes | null;
  last: number;
}

/** The bits of one scan. After the data runs out it gives zeros, so a cut-off file still shows what arrived. */
class Bits {
  private hold = 0;
  private have = 0;
  constructor(private readonly b: Uint8Array, public pos: number) {}
  bit(): number {
    if (this.have === 0) {
      let v = this.pos < this.b.length ? this.b[this.pos] : 0xff;
      if (v === 0xff) {
        const next = this.pos + 1 < this.b.length ? this.b[this.pos + 1] : 0xd9;
        if (next === 0) this.pos += 2;
        else v = 0; // a marker: stay before it
      } else this.pos++;
      this.hold = v;
      this.have = 8;
    }
    this.have--;
    return (this.hold >> this.have) & 1;
  }
  bits(n: number): number { let v = 0; while (n-- > 0) v = (v << 1) | this.bit(); return v; }
  /** An n-bit value with its sign (T.81 "EXTEND"). */
  signed(n: number): number { if (n === 0) return 0; const v = this.bits(n); return v < 1 << (n - 1) ? v - (1 << n) + 1 : v; }
  symbol(t: Codes): number {
    let code = 0;
    for (let len = 1; len <= 16; len++) {
      code = (code << 1) | this.bit();
      if (t.max[len] >= 0 && code <= t.max[len] && code >= t.min[len]) return t.symbols[t.at[len] + code - t.min[len]];
    }
    throw new Error("JPEG: damaged picture data");
  }
  /** Drop the rest of this byte and step over a restart marker. */
  restart(): void {
    this.have = 0;
    while (this.pos + 1 < this.b.length) {
      if (this.b[this.pos] === 0xff && this.b[this.pos + 1] >= 0xd0 && this.b[this.pos + 1] <= 0xd7) { this.pos += 2; return; }
      if (this.b[this.pos] === 0xff && this.b[this.pos + 1] !== 0 && this.b[this.pos + 1] !== 0xff) return; // another marker: the scan is over
      this.pos++;
    }
  }
}

const COS = (() => {
  const t = new Float64Array(64);
  for (let x = 0; x < 8; x++) for (let u = 0; u < 8; u++) t[x * 8 + u] = (u === 0 ? Math.SQRT1_2 : 1) * 0.5 * Math.cos(((2 * x + 1) * u * Math.PI) / 16);
  return t;
})();

/** One 8 x 8 block of frequencies back to brightness. */
function blockToPixels(coef: Int16Array, at: number, quant: Uint16Array, out: Uint8Array, to: number, stride: number, mid: Float64Array): void {
  for (let v = 0; v < 8; v++) for (let x = 0; x < 8; x++) {
    let s = 0;
    for (let u = 0; u < 8; u++) { const c = coef[at + v * 8 + u]; if (c) s += c * quant[v * 8 + u] * COS[x * 8 + u]; }
    mid[v * 8 + x] = s;
  }
  for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) {
    let s = 128.5;
    for (let v = 0; v < 8; v++) s += mid[v * 8 + x] * COS[y * 8 + v];
    out[to + y * stride + x] = s <= 0 ? 0 : s >= 255 ? 255 : Math.floor(s);
  }
}

export function isJpeg(b: Uint8Array): boolean { return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff; }

/** How the camera was held (EXIF tag 0x0112), 1 = upright. */
function exifTurn(d: Uint8Array): number {
  if (d.length < 14 || String.fromCharCode(d[0], d[1], d[2], d[3]) !== "Exif") return 1;
  const dv = new DataView(d.buffer, d.byteOffset + 6, d.length - 6), le = dv.getUint16(0) === 0x4949;
  const at = dv.getUint32(4, le);
  if (at + 2 > dv.byteLength) return 1;
  const n = dv.getUint16(at, le);
  for (let i = 0; i < n && at + 2 + (i + 1) * 12 <= dv.byteLength; i++) {
    if (dv.getUint16(at + 2 + i * 12, le) === 0x0112) { const v = dv.getUint16(at + 2 + i * 12 + 8, le); return v >= 1 && v <= 8 ? v : 1; }
  }
  return 1;
}

function turned(img: Raster, how: number): Raster {
  if (how === 1) return img;
  const { width: w, height: h, rgb } = img, swap = how >= 5, W = swap ? h : w, H = swap ? w : h;
  const out = new Uint8Array(rgb.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let sx = swap ? y : x, sy = swap ? x : y;
    if (how === 2 || how === 3 || how === 7 || how === 8) sx = w - 1 - sx;
    if (how === 3 || how === 4 || how === 6 || how === 7) sy = h - 1 - sy;
    const a = (sy * w + sx) * 3, o = (y * W + x) * 3;
    out[o] = rgb[a]; out[o + 1] = rgb[a + 1]; out[o + 2] = rgb[a + 2];
  }
  return { width: W, height: H, rgb: out };
}

export function decodeJpeg(b: Uint8Array): Raster {
  if (!isJpeg(b)) throw new Error("JPEG: missing signature");
  const quant: Uint16Array[] = [], dc: Codes[] = [], ac: Codes[] = [];
  let parts: Part[] = [], width = 0, height = 0, progressive = false, restartEvery = 0, maxH = 1, maxV = 1, turn = 1, adobe = -1, scans = 0;
  let pos = 2;
  const u16 = (p: number) => (b[p] << 8) | b[p + 1];

  while (pos + 3 < b.length) {
    if (b[pos] !== 0xff) { pos++; continue; }
    const m = b[pos + 1];
    if (m === 0xff) { pos++; continue; }
    if (m === 0xd9) break;
    if (m === 0 || m === 1 || (m >= 0xd0 && m <= 0xd8)) { pos += 2; continue; }
    const len = u16(pos + 2), end = pos + 2 + len;
    if (len < 2 || end > b.length) { if (scans) break; throw new Error("JPEG: the file is cut off"); }
    let p = pos + 4;
    if (m === 0xdb) { // quantization tables
      while (p < end) {
        const info = b[p++], t = new Uint16Array(64), wide = info >> 4;
        if (p + (wide ? 128 : 64) > end) throw new Error("JPEG: bad table");
        for (let i = 0; i < 64; i++) { t[ZIGZAG[i]] = wide ? u16(p) : b[p]; p += wide ? 2 : 1; }
        quant[info & 15] = t;
      }
    } else if (m === 0xc4) { // Huffman tables
      while (p < end) {
        const info = b[p++], counts = b.slice(p, p + 16);
        p += 16;
        const n = counts.reduce((a, c) => a + c, 0);
        if (p + n > end) throw new Error("JPEG: bad table");
        (info >> 4 ? ac : dc)[info & 15] = makeCodes(counts, b.slice(p, p + n));
        p += n;
      }
    } else if (m === 0xdd) restartEvery = u16(p);
    else if (m === 0xe1) { if (turn === 1) turn = exifTurn(b.subarray(p, end)); }
    else if (m === 0xee) { if (len >= 14 && String.fromCharCode(...b.subarray(p, p + 5)) === "Adobe") adobe = b[p + 11]; }
    else if (m === 0xc0 || m === 0xc1 || m === 0xc2) { // the frame
      if (parts.length) throw new Error("JPEG: more than one picture in the file");
      if (b[p] !== 8) throw new Error("JPEG: only 8-bit pictures are read");
      progressive = m === 0xc2;
      height = u16(p + 1); width = u16(p + 3);
      if (!width || !height || width * height > JPEG_PIXELS) throw new Error(`JPEG: ${width}x${height} is empty or over the ${JPEG_PIXELS} pixel limit`);
      const n = b[p + 5];
      if (n !== 1 && n !== 3) throw new Error("JPEG: only grey and colour pictures are read, not print colours");
      for (let i = 0; i < n; i++) {
        const o = p + 6 + i * 3, h = b[o + 1] >> 4, v = b[o + 1] & 15;
        if (h < 1 || h > 4 || v < 1 || v > 4) throw new Error("JPEG: bad sampling");
        parts.push({ id: b[o], h, v, quant: b[o + 2], across: 0, down: 0, realAcross: 0, realDown: 0, coef: new Int16Array(0), dc: null, ac: null, last: 0 });
      }
      maxH = Math.max(...parts.map((c) => c.h)); maxV = Math.max(...parts.map((c) => c.v));
      const mx = Math.ceil(width / (8 * maxH)), my = Math.ceil(height / (8 * maxV));
      for (const c of parts) {
        c.across = mx * c.h; c.down = my * c.v;
        c.realAcross = Math.ceil(Math.ceil((width * c.h) / maxH) / 8); c.realDown = Math.ceil(Math.ceil((height * c.v) / maxV) / 8);
        c.coef = new Int16Array(c.across * c.down * 64);
      }
    } else if (m >= 0xc3 && m <= 0xcf && m !== 0xc8 && m !== 0xcc) throw new Error("JPEG: this rare kind is not read");
    else if (m === 0xda) { // a scan
      if (!parts.length) throw new Error("JPEG: picture data before its size");
      const n = b[p++], used: Part[] = [];
      for (let i = 0; i < n; i++, p += 2) {
        const c = parts.find((q) => q.id === b[p]);
        if (!c) throw new Error("JPEG: a scan of an unknown colour");
        c.dc = dc[b[p + 1] >> 4] ?? null; c.ac = ac[b[p + 1] & 15] ?? null;
        used.push(c);
      }
      const from = b[p], to = progressive ? b[p + 1] : 63, high = progressive ? b[p + 2] >> 4 : 0, low = progressive ? b[p + 2] & 15 : 0;
      if (from > to || to > 63 || !used.length) throw new Error("JPEG: bad scan");
      pos = readScan(b, end, used, { progressive, from, to, high, low, restartEvery, mx: Math.ceil(width / (8 * maxH)), my: Math.ceil(height / (8 * maxV)) });
      scans++;
      continue;
    }
    pos = end;
  }
  if (!parts.length || !scans) throw new Error("JPEG: no picture in the file");

  const mid = new Float64Array(64);
  const planes = parts.map((c) => {
    const q = quant[c.quant];
    if (!q) throw new Error("JPEG: a table is missing");
    const stride = c.across * 8, out = new Uint8Array(stride * c.down * 8);
    for (let y = 0; y < c.down; y++) for (let x = 0; x < c.across; x++) blockToPixels(c.coef, (y * c.across + x) * 64, q, out, y * 8 * stride + x * 8, stride, mid);
    return { out, stride, sx: c.h / maxH, sy: c.v / maxV, w: Math.ceil((width * c.h) / maxH), h: Math.ceil((height * c.v) / maxV) };
  });
  const rgb = new Uint8Array(width * height * 3);
  /** A plane's value at a picture place; planes kept smaller are smoothed between their own pixels. */
  const value = (p: (typeof planes)[number], x: number, y: number): number => {
    if (p.sx === 1 && p.sy === 1) return p.out[y * p.stride + x];
    const fx = Math.max(0, Math.min(p.w - 1, (x + 0.5) * p.sx - 0.5)), fy = Math.max(0, Math.min(p.h - 1, (y + 0.5) * p.sy - 0.5));
    const x0 = fx | 0, y0 = fy | 0, x1 = Math.min(p.w - 1, x0 + 1), y1 = Math.min(p.h - 1, y0 + 1), dx = fx - x0, dy = fy - y0;
    return (1 - dy) * ((1 - dx) * p.out[y0 * p.stride + x0] + dx * p.out[y0 * p.stride + x1]) + dy * ((1 - dx) * p.out[y1 * p.stride + x0] + dx * p.out[y1 * p.stride + x1]);
  };
  const byte = (v: number) => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));
  const plain = parts.length === 3 && (adobe === 0 || (adobe < 0 && parts[0].id === 82 && parts[1].id === 71 && parts[2].id === 66)); // already red, green, blue
  for (let y = 0, o = 0; y < height; y++) for (let x = 0; x < width; x++, o += 3) {
    const a = value(planes[0], x, y);
    if (parts.length === 1) { rgb[o] = rgb[o + 1] = rgb[o + 2] = byte(a); continue; }
    const cb = value(planes[1], x, y), cr = value(planes[2], x, y);
    if (plain) { rgb[o] = byte(a); rgb[o + 1] = byte(cb); rgb[o + 2] = byte(cr); continue; }
    rgb[o] = byte(a + 1.402 * (cr - 128));
    rgb[o + 1] = byte(a - 0.344136 * (cb - 128) - 0.714136 * (cr - 128));
    rgb[o + 2] = byte(a + 1.772 * (cb - 128));
  }
  return turned({ width, height, rgb }, turn);
}

interface Scan { progressive: boolean; from: number; to: number; high: number; low: number; restartEvery: number; mx: number; my: number }

/** Reads one scan into the coefficients; returns where the next marker is. */
function readScan(b: Uint8Array, start: number, used: Part[], s: Scan): number {
  const bits = new Bits(b, start);
  let skip = 0; // blocks still to pass over in this band (progressive)
  const need = (t: Codes | null): Codes => { if (!t) throw new Error("JPEG: a table is missing"); return t; };

  const whole = (c: Part, o: number): void => {
    c.last += bits.signed(bits.symbol(need(c.dc)));
    c.coef[o] = c.last;
    const t = need(c.ac);
    for (let k = 1; k < 64; k++) {
      const rs = bits.symbol(t), size = rs & 15, run = rs >> 4;
      if (size === 0) { if (run < 15) break; k += 15; continue; }
      k += run;
      if (k > 63) throw new Error("JPEG: damaged picture data");
      c.coef[o + ZIGZAG[k]] = bits.signed(size);
    }
  };
  const first = (c: Part, o: number): void => {
    if (skip > 0) { skip--; return; }
    const t = need(c.ac);
    for (let k = s.from; k <= s.to; k++) {
      const rs = bits.symbol(t), size = rs & 15, run = rs >> 4;
      if (size === 0) {
        if (run < 15) { skip = (1 << run) - 1 + bits.bits(run); break; }
        k += 15;
        continue;
      }
      k += run;
      if (k > 63) throw new Error("JPEG: damaged picture data");
      c.coef[o + ZIGZAG[k]] = bits.signed(size) * (1 << s.low);
    }
  };
  /** Later passes add one more bit to what is there, and new values of plus or minus one step. */
  const refine = (c: Part, o: number): void => {
    const step = 1 << s.low;
    const more = (at: number) => { if (bits.bit() && !(Math.abs(c.coef[at]) & step)) c.coef[at] += c.coef[at] > 0 ? step : -step; };
    let k = s.from;
    if (skip === 0) {
      const t = need(c.ac);
      for (; k <= s.to; k++) {
        const rs = bits.symbol(t), size = rs & 15;
        let run = rs >> 4, put = 0;
        if (size === 0) { if (run < 15) { skip = (1 << run) + bits.bits(run); break; } }
        else put = bits.bit() ? step : -step;
        for (; k <= s.to; k++) {
          const at = o + ZIGZAG[k];
          if (c.coef[at]) more(at);
          else if (run-- === 0) { if (put) c.coef[at] = put; break; }
        }
      }
    }
    if (skip > 0) {
      for (; k <= s.to; k++) { const at = o + ZIGZAG[k]; if (c.coef[at]) more(at); }
      skip--;
    }
  };
  const block = (c: Part, o: number): void => {
    if (!s.progressive) whole(c, o);
    else if (s.from === 0) {
      if (s.high === 0) { c.last += bits.signed(bits.symbol(need(c.dc))); c.coef[o] = c.last * (1 << s.low); }
      else if (bits.bit()) c.coef[o] |= 1 << s.low;
    } else if (s.high === 0) first(c, o);
    else refine(c, o);
  };

  for (const c of used) c.last = 0;
  const alone = used.length === 1 ? used[0] : null;
  const total = alone ? alone.realAcross * alone.realDown : s.mx * s.my;
  for (let i = 0; i < total; i++) {
    if (s.restartEvery && i > 0 && i % s.restartEvery === 0) { bits.restart(); skip = 0; for (const c of used) c.last = 0; }
    if (alone) block(alone, (Math.floor(i / alone.realAcross) * alone.across + (i % alone.realAcross)) * 64);
    else {
      const x = i % s.mx, y = Math.floor(i / s.mx);
      for (const c of used) for (let v = 0; v < c.v; v++) for (let h = 0; h < c.h; h++) block(c, ((y * c.v + v) * c.across + x * c.h + h) * 64);
    }
  }
  let p = bits.pos;
  while (p + 1 < b.length && !(b[p] === 0xff && b[p + 1] !== 0 && !(b[p + 1] >= 0xd0 && b[p + 1] <= 0xd7))) p++;
  return p;
}
