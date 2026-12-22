/**
 * Getting an island (one of the model's experts) from the disk into its slot of the model's memory.
 *
 * It lives in its own file because every helper thread does it (pool.ts OP.LOAD): a layer's missing islands are read
 * all at once, one per thread, instead of one after another on the main thread. An SSD answers many reads at the
 * same time several times faster than one by one, and turning text into numbers then uses every core too.
 *
 * The island slot cache (NEUROCLAW_ISLAND_CACHE, on unless set to off): next to an island's text weights, slot.bin
 * holds the exact bytes the text turns into in memory (8-bit weights and their scales, in slot order), so the next
 * time that island is needed it is one read into memory instead of reading and decoding text. The text stays the
 * weights; slot.bin is only a copy made from them, checked against the text files' sizes and times on every read and
 * remade when they change, and it can be deleted at any time. It is written only while the disk keeps
 * NEUROCLAW_ISLAND_CACHE_FREE_GB (default 10) free.
 *
 * slot.bin is also how the model uses memory it does not own: the system keeps recently read files in whatever
 * memory is free and gives that memory back by itself when a program needs it. So free memory makes the islands
 * fast, and when memory is used up they come from the SSD, with nothing swapped out.
 */
import { closeSync, existsSync, openSync, readSync, renameSync, rmSync, statSync, statfsSync, writeSync } from "node:fs";
import path from "node:path";
import { GROUP } from "./kernel.js";
import { islandDir, readMatrixFileInto } from "./text-weights.js";

/** Where one island goes: byte offsets of its gate+up weights and scales, and its down weights and scales. */
export interface SlotAt { gw: number; gs: number; dw: number; ds: number }

export function islandCacheOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return !/^(0|off|false|no)$/i.test((env.NEUROCLAW_ISLAND_CACHE ?? "").trim());
}

/** Bytes the slot cache leaves free on the disk. */
export function islandCacheKeepFree(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.NEUROCLAW_ISLAND_CACHE_FREE_GB);
  return (n > 0 ? n : 10) * 1e9;
}

/** Linux's folder that is memory, not disk. A model kept there (open-brain.ts modelStore "ram") never touches the SSD. */
export const RAM_DISK = "/dev/shm";
export const inRam = (dir: string): boolean => path.resolve(dir).startsWith(`${RAM_DISK}/`);

const SLOT_MAGIC = "neuroclaw slot 1";
function slotStamp(dir: string): string | null {
  try {
    return ["gate.txt", "up.txt", "down.txt"].map((f) => { const st = statSync(path.join(dir, f)); return `${st.size}:${Math.round(st.mtimeMs)}`; }).join(" ");
  } catch { return null; }
}
function slotHeader(dir: string, total: number): Buffer | null {
  const stamp = slotStamp(dir);
  if (!stamp) return null;
  const h = Buffer.alloc(128, 32);
  h.write(`${SLOT_MAGIC} ${total} ${stamp}`.slice(0, 126));
  h[127] = 10;
  return h;
}

/** Fills `parts` from <island>/slot.bin; false when it is off, missing, stale or short (then the text is read). */
function readSlotCache(dir: string, parts: Uint8Array[]): boolean {
  if (!islandCacheOn()) return false;
  const file = path.join(dir, "slot.bin");
  if (!existsSync(file)) return false;
  const total = parts.reduce((a, p) => a + p.length, 0);
  const want = slotHeader(dir, total);
  if (!want) return false;
  let fd = -1;
  try {
    fd = openSync(file, "r");
    const head = Buffer.alloc(128);
    if (readSync(fd, head, 0, 128, 0) !== 128 || !head.equals(want)) return false;
    let at = 128;
    for (const p of parts) {
      let got = 0;
      while (got < p.length) { const n = readSync(fd, p, got, p.length - got, at + got); if (n <= 0) return false; got += n; }
      at += p.length;
    }
    return true;
  } catch { return false; } finally { if (fd >= 0) closeSync(fd); }
}

/** Writes <island>/slot.bin from `parts` (just read from the text), when it is on and the disk has room. Never throws. */
function writeSlotCache(dir: string, parts: Uint8Array[]): void {
  if (!islandCacheOn() || inRam(dir)) return; // a second copy in memory would only use memory up
  const total = parts.reduce((a, p) => a + p.length, 0);
  const head = slotHeader(dir, total);
  if (!head) return;
  const file = path.join(dir, "slot.bin"), tmp = `${file}.${process.pid}.tmp`;
  let fd = -1;
  try {
    const st = statfsSync(dir);
    if (Number(st.bavail) * Number(st.bsize) < islandCacheKeepFree() + total) return;
    fd = openSync(tmp, "w");
    writeSync(fd, head);
    for (const p of parts) {
      let done = 0;
      while (done < p.length) done += writeSync(fd, p, done, p.length - done);
    }
    closeSync(fd);
    fd = -1;
    renameSync(tmp, file);
  } catch {
    if (fd >= 0) try { closeSync(fd); } catch { /* already closed */ }
    try { rmSync(tmp, { force: true }); } catch { /* nothing to clean */ }
  }
}

/** The slot's bytes in one fixed order: gate+up weights, their scales, down weights, their scales. */
export function slotParts(buf: ArrayBufferLike, at: SlotAt, ffn: number, cols: number): Uint8Array[] {
  return [
    new Uint8Array(buf, at.gw, 2 * ffn * cols), new Uint8Array(buf, at.gs, (2 * ffn * cols / GROUP) * 4),
    new Uint8Array(buf, at.dw, cols * ffn), new Uint8Array(buf, at.ds, (cols * ffn / GROUP) * 4),
  ];
}

/** Reads island `e` of layer `l` into its slot. Says where it came from. */
export function loadIslandInto(modelDir: string, l: number, e: number, buf: ArrayBufferLike, at: SlotAt, ffn: number, cols: number): "cache" | "text" {
  const dir = islandDir(modelDir, l, e);
  const parts = slotParts(buf, at, ffn, cols);
  if (readSlotCache(dir, parts)) return "cache";
  const view = (w: number, s: number, row: number, rows: number, c: number) => [new Int8Array(buf, w + row * c, rows * c), new Float32Array(buf, s + (row * c / GROUP) * 4, (rows * c) / GROUP)] as const;
  readMatrixFileInto(path.join(dir, "gate.txt"), ...view(at.gw, at.gs, 0, ffn, cols));
  readMatrixFileInto(path.join(dir, "up.txt"), ...view(at.gw, at.gs, ffn, ffn, cols));
  readMatrixFileInto(path.join(dir, "down.txt"), ...view(at.dw, at.ds, 0, cols, ffn));
  writeSlotCache(dir, parts);
  return "text";
}

/** Bytes one island takes in memory and in slot.bin. */
export function slotSize(ffn: number, cols: number): number {
  return 3 * ffn * cols + (3 * ffn * cols / GROUP) * 4;
}

/**
 * True when the disk holds (or has room for) a slot.bin for every island, so free memory is best left to the
 * system's own file cache. False: the disk is too full, and the model keeps islands in memory of its own.
 */
export function slotCacheFits(modelDir: string, layers: number, experts: number, bytesEach: number): boolean {
  if (!islandCacheOn() || inRam(modelDir)) return false;
  try {
    const first = path.join(islandDir(modelDir, layers - 1, experts - 1), "slot.bin");
    const st = statfsSync(modelDir);
    const room = Number(st.bavail) * Number(st.bsize) - islandCacheKeepFree();
    return existsSync(first) || room > layers * experts * bytesEach;
  } catch { return false; }
}
