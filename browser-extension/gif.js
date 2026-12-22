// An animated GIF from RGBA frames, written from the GIF89a specification: a fixed 252-colour palette (6 levels of red,
// 7 of green, 6 of blue), ordered dithering, and LZW compression. Plain ES module with no browser calls, so the tests
// run it under Node. The extension uses it for record_gif.

const LR = 6, LG = 7, LB = 6;

function palette() {
  const p = new Uint8Array(256 * 3);
  let i = 0;
  for (let r = 0; r < LR; r++) for (let g = 0; g < LG; g++) for (let b = 0; b < LB; b++) {
    p[i++] = Math.round((r * 255) / (LR - 1)); p[i++] = Math.round((g * 255) / (LG - 1)); p[i++] = Math.round((b * 255) / (LB - 1));
  }
  return p; // the last 4 entries stay black
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** RGBA pixels -> palette indexes. */
export function quantize(rgba, width, height) {
  const out = new Uint8Array(width * height);
  for (let y = 0, k = 0; y < height; y++) {
    for (let x = 0; x < width; x++, k++) {
      const o = k * 4;
      const d = (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.5);
      const q = (v, levels) => { const s = (v / 255) * (levels - 1) + d * 0.9; return s < 0 ? 0 : s > levels - 1 ? levels - 1 : Math.round(s); };
      out[k] = (q(rgba[o], LR) * LG + q(rgba[o + 1], LG)) * LB + q(rgba[o + 2], LB);
    }
  }
  return out;
}

/** LZW-compress palette indexes into GIF image data sub-blocks (minimum code size 8). */
export function lzw(indexes, minCode = 8) {
  const clear = 1 << minCode, end = clear + 1;
  const bytes = [];
  let cur = 0, bits = 0;
  let size = minCode + 1;
  const emit = (code) => {
    cur |= code << bits; bits += size;
    while (bits >= 8) { bytes.push(cur & 255); cur >>>= 8; bits -= 8; }
  };
  let dict = new Map();
  let next = end + 1;
  emit(clear);
  let prefix = indexes.length ? indexes[0] : 0;
  for (let i = 1; i < indexes.length; i++) {
    const c = indexes[i];
    const key = prefix * 4096 + c;
    const hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    emit(prefix);
    if (next < 4096) {
      dict.set(key, next++);
      if (next > (1 << size) && size < 12) size++;
    } else {
      emit(clear); dict = new Map(); next = end + 1; size = minCode + 1;
    }
    prefix = c;
  }
  emit(prefix);
  emit(end);
  if (bits > 0) bytes.push(cur & 255);
  const out = [];
  for (let i = 0; i < bytes.length; i += 255) { const n = Math.min(255, bytes.length - i); out.push(n, ...bytes.slice(i, i + n)); }
  out.push(0);
  return out;
}

/**
 * frames: [{ rgba: Uint8Array|Uint8ClampedArray (width*height*4), delayMs }], all the same width and height.
 * Returns the GIF file as a Uint8Array. Loops forever.
 */
export function encodeGif(frames, width, height) {
  if (!frames.length) throw new Error('No frames to put in the GIF.');
  const w16 = (n) => [n & 255, (n >> 8) & 255];
  const out = [];
  const push = (arr) => { for (let i = 0; i < arr.length; i++) out.push(arr[i]); };
  push([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]); // GIF89a
  push([...w16(width), ...w16(height), 0xf7, 0, 0]); // global table, 8 bits, 256 entries
  push(palette());
  push([0x21, 0xff, 0x0b, ...[...'NETSCAPE2.0'].map(c => c.charCodeAt(0)), 3, 1, 0, 0, 0]); // loop forever
  for (const f of frames) {
    const cs = Math.max(2, Math.min(65535, Math.round((f.delayMs ?? 800) / 10)));
    push([0x21, 0xf9, 4, 0, ...w16(cs), 0, 0]);
    push([0x2c, 0, 0, 0, 0, ...w16(width), ...w16(height), 0]);
    out.push(8);
    push(lzw(quantize(f.rgba, width, height)));
  }
  out.push(0x3b);
  return Uint8Array.from(out);
}
