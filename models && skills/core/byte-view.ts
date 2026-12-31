/**
 * A file's raw bytes in a text box: the seven "text box and file navigation" commands (Zach, Dec 25).
 *
 *   open       remember a file and its size; nothing is loaded, so a 40 GB file opens as fast as a small one
 *   render     read and draw only the rows that are in view
 *   seek       put the cursor on a byte, a line, or (in a program) a memory address
 *   scroll     move the view up, down, left or right
 *   search     find text or a run of bytes, forward or backward, a megabyte at a time
 *   toggle     show the bytes as text, hex or binary
 *   overwrite  replace bytes at the cursor, in place, and make sure they reached the disk
 *
 * Any byte can be shown: what is not a printable character is drawn as a dot. Node built-ins and this repo only.
 */
import { open, realpath, stat, type FileHandle } from "node:fs/promises";
import { readProgram } from "./program-file.js";

export type ViewMode = "text" | "hex" | "binary";
export const VIEW_MODES: readonly ViewMode[] = ["text", "hex", "binary"];
/** Bytes on one row, per mode. */
export const ROW_BYTES: Record<ViewMode, number> = { text: 64, hex: 16, binary: 8 };
export const DEFAULT_ROWS = 16;
export const MAX_ROWS = 64;
/** Most bytes one search pattern or one overwrite may hold. */
export const MAX_PATTERN = 4096;
export const MAX_OVERWRITE = 64 * 1024;
const CHUNK = 1024 * 1024;
const MAX_OPEN = 32;

export interface ByteView {
  id: number;
  path: string;
  size: number;
  /** The byte the cursor is on. */
  cursor: number;
  /** The first byte in view. */
  top: number;
  rows: number;
  mode: ViewMode;
  /** What the file looked like when it was last read here, to notice a change by someone else. */
  mtimeMs: number;
  ino: number;
  /** Where the last search ended, so searching again goes on to the next one. */
  lastHit: number | null;
}

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const lastByte = (v: ByteView): number => Math.max(0, v.size - 1);
export const hexOffset = (n: number): string => `0x${n.toString(16).padStart(8, "0")}`;

/** "4096", "0x1000" or 4096 as a whole number. */
export function parseOffset(v: unknown, what = "offset"): number {
  const n = typeof v === "number" ? v : /^\s*[+-]?(0x[0-9a-f]+|\d+)\s*$/i.test(String(v)) ? (() => { const s = String(v).trim(); return s.startsWith("-") ? -Number(s.slice(1)) : Number(s.replace(/^\+/, "")); })() : NaN;
  if (!Number.isSafeInteger(n)) throw new Error(`${what} must be a whole number, like 4096 or 0x1000.`);
  return n;
}

/** "7f 45 4c 46", "7F454C46" or "0x7f 0x45" as bytes. */
export function parseHex(text: string): Buffer {
  const digits = text.replace(/0x/gi, "").replace(/[\s,]+/g, "");
  if (!digits || digits.length % 2 || /[^0-9a-f]/i.test(digits)) throw new Error("Bytes must be pairs of hex digits, like 7f 45 4c 46.");
  return Buffer.from(digits, "hex");
}

/** Bytes given as `text` or as `hex`, exactly one of them. */
export function bytesFrom(text: unknown, hex: unknown, max: number): Buffer {
  const hasText = typeof text === "string" && text.length > 0, hasHex = typeof hex === "string" && hex.trim().length > 0;
  if (hasText === hasHex) throw new Error("Give either text or hex, not both.");
  const b = hasText ? Buffer.from(text as string, "utf8") : parseHex(hex as string);
  if (b.length > max) throw new Error(`That is ${b.length} bytes; the most at once is ${max}.`);
  return b;
}

/** Read `length` bytes at `at`, fewer at the end of the file. */
async function readAt(f: FileHandle, at: number, length: number): Promise<Buffer> {
  const buf = Buffer.alloc(length);
  let got = 0;
  while (got < length) {
    const { bytesRead } = await f.read(buf, got, length - got, at + got);
    if (!bytesRead) break;
    got += bytesRead;
  }
  return buf.subarray(0, got);
}

async function withFile<T>(path: string, flags: string, fn: (f: FileHandle) => Promise<T>): Promise<T> {
  const f = await open(path, flags);
  try { return await fn(f); } finally { await f.close(); }
}

// ── drawing one row ──

const dot = (b: number): string => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : "·");

/** Whole UTF-8 characters that start in this row (`after`: the few bytes past it that finish the last one). */
function textRow(row: Buffer, after: Buffer): string {
  const all = Buffer.concat([row, after]);
  let out = "";
  for (let i = 0; i < row.length;) {
    const b = all[i];
    if (b === 0x0a) { out += "↵"; i++; continue; }
    if (b < 0x80) { out += dot(b); i++; continue; }
    const n = b >= 0xf0 && b < 0xf8 ? 4 : b >= 0xe0 && b < 0xf0 ? 3 : b >= 0xc2 && b < 0xe0 ? 2 : 0;
    const s = n && i + n <= all.length ? all.subarray(i, i + n).toString("utf8") : "";
    // [...s] is one character only when all its bytes belong together.
    if (s && [...s].length === 1 && s !== "\ufffd" && !/[\p{C}\p{Zl}\p{Zp}]/u.test(s)) { out += s; i += n; } else { out += "·"; i++; }
  }
  return out;
}

function drawRow(mode: ViewMode, row: Buffer, after: Buffer): string {
  if (mode === "text") return textRow(row, after);
  const cells = Array.from(row, (b) => (mode === "hex" ? b.toString(16).padStart(2, "0") : b.toString(2).padStart(8, "0")));
  const width = ROW_BYTES[mode] * (mode === "hex" ? 3 : 9) - 1;
  return `${cells.join(" ").padEnd(width)}  ${Array.from(row, dot).join("")}`;
}

// ── the open files ──

export class ByteFiles {
  private views = new Map<number, ByteView>();
  private nextId = 1;

  list(): ByteView[] { return [...this.views.values()]; }

  /** The file with this number; with no number, the only open one. */
  get(id?: unknown): ByteView {
    if (id === undefined || id === null || id === "") {
      if (this.views.size === 1) return this.list()[0];
      throw new Error(this.views.size ? `Several files are open; say which one: ${this.list().map((v) => `${v.id} (${v.path})`).join(", ")}.` : "No file is open. Use open_binary_stream first.");
    }
    const v = this.views.get(Number(id));
    if (!v) throw new Error(`No open file has the number ${String(id)}. Use open_binary_stream first.`);
    return v;
  }

  close(id: number): boolean { return this.views.delete(id); }

  async open(path: string, mode: ViewMode = "hex", rows = DEFAULT_ROWS): Promise<ByteView> {
    const real = await realpath(path);
    const st = await stat(real);
    if (!st.isFile()) throw new Error(`${path} is not a plain file.`);
    const v: ByteView = { id: this.nextId++, path: real, size: st.size, cursor: 0, top: 0, rows: clamp(Math.floor(rows), 1, MAX_ROWS), mode, mtimeMs: st.mtimeMs, ino: st.ino, lastHit: null };
    this.views.set(v.id, v);
    // The one opened longest ago goes: only its place is forgotten, nothing on disk.
    while (this.views.size > MAX_OPEN) this.views.delete(this.views.keys().next().value!);
    return v;
  }

  /** The size may have changed since (a log that grows): keep the cursor and the view inside the file. Says if it did. */
  private async refresh(v: ByteView): Promise<boolean> {
    const st = await stat(v.path);
    const changed = st.mtimeMs !== v.mtimeMs || st.size !== v.size || st.ino !== v.ino;
    if (changed) {
      Object.assign(v, { size: st.size, mtimeMs: st.mtimeMs, ino: st.ino, lastHit: null });
      v.cursor = clamp(v.cursor, 0, lastByte(v));
      v.top = clamp(v.top, 0, lastByte(v));
    }
    return changed;
  }

  /** Bring the cursor into view, moving whole rows so the columns stay where they are. */
  private reveal(v: ByteView): void {
    const w = ROW_BYTES[v.mode], page = w * v.rows;
    if (v.cursor >= v.top && v.cursor < v.top + page) return;
    v.top = Math.max(0, v.cursor - (v.cursor % w) - w * Math.floor(v.rows / 4));
  }

  async render(v: ByteView, rows?: number): Promise<string> {
    if (rows !== undefined) v.rows = clamp(Math.floor(rows), 1, MAX_ROWS);
    const changed = await this.refresh(v);
    const w = ROW_BYTES[v.mode];
    const buf = await withFile(v.path, "r", (f) => readAt(f, v.top, w * v.rows + 3));
    const lines: string[] = [];
    for (let i = 0; i < Math.min(buf.length, w * v.rows); i += w) {
      const row = buf.subarray(i, Math.min(i + w, w * v.rows)), at = v.top + i;
      const here = v.cursor >= at && v.cursor < at + row.length;
      lines.push(`${here ? ">" : " "}${hexOffset(at)}  ${drawRow(v.mode, row, buf.subarray(i + w, i + w + 3))}`);
    }
    const end = Math.min(v.size, v.top + w * v.rows);
    return [
      `File ${v.id}: ${v.path} (${v.size} bytes, shown as ${v.mode})${changed ? " - it changed on disk since the last look" : ""}`,
      ...(lines.length ? lines : ["(empty file)"]),
      `Bytes ${v.top} to ${Math.max(v.top, end - 1)}; cursor on byte ${v.cursor} (${hexOffset(v.cursor)}).`,
    ].join("\n");
  }

  /** Put the cursor on a byte (negative: from the end), a line (from 1), a memory address, or a step from where it is. */
  async seek(v: ByteView, to: { offset?: unknown; line?: unknown; address?: unknown; by?: unknown }): Promise<void> {
    const given = (["offset", "line", "address", "by"] as const).filter((k) => to[k] !== undefined && to[k] !== null && to[k] !== "");
    if (given.length !== 1) throw new Error("Give one of offset, line, address or by.");
    await this.refresh(v);
    let at: number;
    if (given[0] === "offset") { at = parseOffset(to.offset); if (at < 0) at += v.size; }
    else if (given[0] === "by") at = v.cursor + parseOffset(to.by, "by");
    else if (given[0] === "line") at = await this.lineStart(v, parseOffset(to.line, "line"));
    else {
      const address = parseOffset(to.address, "address");
      const seg = (await readProgram(v.path)).segments.find((s) => address >= s.address && address < s.address + s.fileSize);
      if (!seg) throw new Error(`${hexOffset(address)} is not an address this program loads from the file.`);
      at = seg.offset + (address - seg.address);
    }
    if (at < 0 || at > lastByte(v)) throw new Error(`Byte ${at} is outside the file (0 to ${lastByte(v)}).`);
    v.cursor = at;
    v.lastHit = null;
    this.reveal(v);
  }

  private async lineStart(v: ByteView, line: number): Promise<number> {
    if (line < 1) throw new Error("Lines are counted from 1.");
    if (line === 1) return 0;
    return withFile(v.path, "r", async (f) => {
      let seen = 1;
      for (let at = 0; at < v.size; at += CHUNK) {
        const buf = await readAt(f, at, CHUNK);
        for (let i = buf.indexOf(10); i >= 0; i = buf.indexOf(10, i + 1)) {
          if (++seen === line) { if (at + i + 1 >= v.size) break; return at + i + 1; }
        }
      }
      throw new Error(`The file has no line ${line}.`);
    });
  }

  /** Move the view (not the cursor): rows down, columns right, whole pages. Negative goes the other way. */
  async scroll(v: ByteView, by: { rows?: number; columns?: number; pages?: number }): Promise<void> {
    await this.refresh(v);
    const w = ROW_BYTES[v.mode];
    const step = Math.trunc(by.pages ?? 0) * w * v.rows + Math.trunc(by.rows ?? 0) * w + Math.trunc(by.columns ?? 0);
    if (!Number.isSafeInteger(step)) throw new Error("Give rows, columns or pages as whole numbers.");
    v.top = clamp(v.top + step, 0, lastByte(v));
  }

  /** The next place the bytes are found from the cursor, or null. The cursor goes there. */
  async search(v: ByteView, what: Buffer, backward = false): Promise<number | null> {
    if (!what.length) throw new Error("Nothing to search for.");
    await this.refresh(v);
    // Standing on the last hit, the search goes on past it.
    const again = v.lastHit === v.cursor;
    const hit = await withFile(v.path, "r", async (f) => {
      if (!backward) {
        for (let at = v.cursor + (again ? 1 : 0); at < v.size; at += CHUNK) {
          const i = (await readAt(f, at, CHUNK + what.length - 1)).indexOf(what);
          if (i >= 0) return at + i;
        }
        return null;
      }
      // Matches that start before `end`, the latest first.
      for (let end = v.cursor + (again ? 0 : 1); end > 0; end -= CHUNK) {
        const at = Math.max(0, end - CHUNK);
        const i = (await readAt(f, at, end - at + what.length - 1)).lastIndexOf(what);
        if (i >= 0) return at + i;
      }
      return null;
    });
    if (hit !== null) { v.cursor = v.lastHit = hit; this.reveal(v); }
    return hit;
  }

  /** The mode asked for, or the next one round: text, hex, binary. */
  toggle(v: ByteView, mode?: ViewMode): ViewMode {
    v.mode = mode ?? VIEW_MODES[(VIEW_MODES.indexOf(v.mode) + 1) % VIEW_MODES.length];
    this.reveal(v);
    return v.mode;
  }

  /**
   * Replace the bytes at the cursor and save. The file keeps its size, so nothing after them moves. Refused when the
   * file was changed by someone else since it was last looked at. Returns what was there before.
   */
  async overwrite(v: ByteView, bytes: Buffer): Promise<{ at: number; before: Buffer }> {
    if (!bytes.length) throw new Error("No bytes to write.");
    if (await this.refresh(v)) throw new Error("The file changed on disk since it was last shown, so nothing was written. Look at it again first.");
    const at = v.cursor;
    if (at + bytes.length > v.size) throw new Error(`${bytes.length} bytes at byte ${at} would run past the end of the file (${v.size} bytes). Nothing was written.`);
    const before = await withFile(v.path, "r+", async (f) => {
      const old = await readAt(f, at, bytes.length);
      let put = 0;
      while (put < bytes.length) put += (await f.write(bytes, put, bytes.length - put, at + put)).bytesWritten;
      await f.sync();
      const st = await f.stat();
      Object.assign(v, { mtimeMs: st.mtimeMs, size: st.size, ino: st.ino, lastHit: null });
      return old;
    });
    this.reveal(v);
    return { at, before };
  }
}

let shared: ByteFiles | null = null;
export const sharedByteFiles = (): ByteFiles => (shared ??= new ByteFiles());
