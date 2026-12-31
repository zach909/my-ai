/**
 * A picture made ready for the eyes (sight-eyes.ts): shrunk if it is large, padded to whole 28-pixel squares, and cut
 * into 14 x 14 patches with every value between -1 and 1, the way Kimi K3.1 Pro's eyes were trained to get it.
 *
 * The shrinking is the cubic kind that averages over every pixel it covers, so small print does not break up.
 */
import { decodeBmp, decodePng, type Raster } from "../format-image.js";
import { decodeJpeg, isJpeg } from "../format-jpeg.js";

export const PATCH = 14;
/** Patches joined into one piece for the language model: 2 across, 2 down. */
export const MERGE = 2;
/** Most patches the eyes know places for along one side. */
export const MAX_SIDE_PATCHES = 512;

export interface Patches {
  /** Patches down and across (both even). */
  rows: number;
  cols: number;
  /** [rows * cols][3 * 14 * 14]: red, then green, then blue of each patch. */
  values: Float32Array;
}

/** The size a picture is shrunk to so it has at most `limit` patches (never made larger). */
export function fitSize(width: number, height: number, limit: number): { width: number; height: number } {
  const across = Math.max(1, Math.floor(width / PATCH)), down = Math.max(1, Math.floor(height / PATCH));
  const side = MAX_SIDE_PATCHES * PATCH;
  const scale = Math.min(1, Math.sqrt(limit / (across * down)), side / width, side / height);
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

/** The cubic curve with a = -0.5. */
function cubic(x: number): number {
  x = Math.abs(x);
  if (x < 1) return (1.5 * x - 2.5) * x * x + 1;
  if (x < 2) return ((-0.5 * x + 2.5) * x - 4) * x + 2;
  return 0;
}

/** For each output place along one side: the first input place it reads and how much of each it takes. */
function weightsFor(from: number, to: number): Array<{ first: number; share: Float64Array }> {
  const step = from / to, wide = Math.max(1, step), reach = 2 * wide;
  const out: Array<{ first: number; share: Float64Array }> = [];
  for (let i = 0; i < to; i++) {
    const centre = (i + 0.5) * step;
    const first = Math.max(0, Math.floor(centre - reach + 0.5)), last = Math.min(from, Math.floor(centre + reach + 0.5));
    const share = new Float64Array(last - first);
    let sum = 0;
    for (let k = 0; k < share.length; k++) { share[k] = cubic((first + k + 0.5 - centre) / wide); sum += share[k]; }
    for (let k = 0; k < share.length; k++) share[k] /= sum;
    out.push({ first, share });
  }
  return out;
}

const toByte = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : Math.floor(v + 0.5));

export function resize(img: Raster, width: number, height: number): Raster {
  if (width === img.width && height === img.height) return img;
  const xs = weightsFor(img.width, width), ys = weightsFor(img.height, height);
  const mid = new Uint8Array(width * img.height * 3);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < width; x++) {
      const { first, share } = xs[x];
      let r = 0, g = 0, b = 0, at = (y * img.width + first) * 3;
      for (let k = 0; k < share.length; k++, at += 3) { r += share[k] * img.rgb[at]; g += share[k] * img.rgb[at + 1]; b += share[k] * img.rgb[at + 2]; }
      const o = (y * width + x) * 3;
      mid[o] = toByte(r); mid[o + 1] = toByte(g); mid[o + 2] = toByte(b);
    }
  }
  const rgb = new Uint8Array(width * height * 3), line = width * 3;
  for (let y = 0; y < height; y++) {
    const { first, share } = ys[y];
    for (let x = 0; x < line; x++) {
      let v = 0;
      for (let k = 0; k < share.length; k++) v += share[k] * mid[(first + k) * line + x];
      rgb[y * line + x] = toByte(v);
    }
  }
  return { width, height, rgb };
}

/** The picture as patches, at most about `limit` of them (padding can add one row and one column). */
export function toPatches(img: Raster, limit: number): Patches {
  const size = fitSize(img.width, img.height, limit);
  const small = resize(img, size.width, size.height);
  const square = PATCH * MERGE;
  const rows = Math.ceil(small.height / square) * MERGE, cols = Math.ceil(small.width / square) * MERGE;
  // Beyond the picture's edge is black, which is -1.
  const values = new Float32Array(rows * cols * 3 * PATCH * PATCH).fill(-1);
  for (let y = 0; y < small.height; y++) {
    for (let x = 0; x < small.width; x++) {
      const patch = Math.floor(y / PATCH) * cols + Math.floor(x / PATCH);
      const inside = (y % PATCH) * PATCH + (x % PATCH);
      const from = (y * small.width + x) * 3;
      for (let c = 0; c < 3; c++) values[(patch * 3 + c) * PATCH * PATCH + inside] = small.rgb[from + c] / 127.5 - 1;
    }
  }
  return { rows, cols, values };
}

/** A JPEG, BMP or PNG file's bytes, read. */
export function readPicture(b: Uint8Array): Raster {
  if (isJpeg(b)) return decodeJpeg(b);
  return b[0] === 0x42 && b[1] === 0x4d ? decodeBmp(b as Buffer) : decodePng(b);
}
