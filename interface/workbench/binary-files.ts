/**
 * Any file on this computer as bytes, for the Binary editor (owner, 2026-12-29: "add binary file editor").
 *
 * The page (interface/binary-page.ts) keeps what the person typed to itself and sends it as a list of changes: at this
 * byte of the file on the disk, take this many away and put these in their place. So a file of many GB is never sent
 * or held whole, and finding, saving and saving a copy all work on the same list.
 *
 * Saving:
 *   - only onto the very file that was opened: one that something else changed meanwhile is refused.
 *   - with the size unchanged, only the changed bytes are written, in place. What was there is written down first, and
 *     put back when the disk fails halfway.
 *   - with another size, a new file is written beside it and then takes its place, so a power cut leaves one or the other.
 *   - what was replaced is kept in `<data>/binary-undo/`, so the last saves can be taken back.
 * Only ordinary files: never a disk, a pipe or another device.
 */
import { createHash, randomBytes } from 'node:crypto';
import { constants, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { access, lstat, open, readdir, realpath, rename, rm, stat, type FileHandle } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { writeFileAtomic } from '../../models && skills/core/atomic-write.js';
import { dataFile } from '../../models && skills/core/user-context.js';

/** Something the person should read, not a fault in the app. */
export class BinaryError extends Error {}

export const MAX_READ = 256 * 1024;
/** The most new bytes in one save, and the most old ones it may replace: they are kept for undo. */
export const MAX_CHANGED = 16 * 1024 * 1024;
const MAX_CHANGES = 50_000;
const MAX_NEEDLE = 4096;
const MAX_LISTED = 3000;
const UNDO_STEPS = 10;
const UNDO_BYTES = 48 * 1024 * 1024;
const UNDO_FILES = 100;
const CHUNK = 1024 * 1024;

/** At byte `at` of the file on the disk, `remove` bytes go and `add` comes in their place. */
export interface Change { at: number; remove: number; add: Buffer }
export interface BinaryInfo { path: string; name: string; size: number; stamp: string; writable: boolean; undo: number }
export interface FolderEntry { name: string; path: string; folder: boolean; size: number }

/** A piece of the file as it will be: a stretch of the one on the disk, or new bytes. */
type Piece = { at: number; n: number; add?: undefined } | { add: Buffer; n: number; at?: undefined };
interface Step { before: string; /** null while the write is going on. */ after: string | null; size: number; changes: { at: number; remove: number; add: string }[] }
interface Opened { fh: FileHandle; path: string; size: number; stamp: string; mode: number; uid: number; gid: number; links: number }

const WHY: Record<string, string> = {
  ENOENT: 'There is nothing at that path.',
  ENOTDIR: 'There is nothing at that path.',
  EACCES: 'Your user on this computer may not do that there.',
  EPERM: 'Your user on this computer may not do that there.',
  EROFS: 'That disk can only be read.',
  ENOSPC: 'The disk is full.',
  ETXTBSY: 'That program is running. Close it first, or save a copy.',
  EEXIST: 'There is already something with that name.',
  ENAMETOOLONG: 'That name is too long.',
  ELOOP: 'That link leads round in a circle.',
};
/** A disk's error in words a person can act on. */
function plain(e: unknown): unknown {
  const why = WHY[(e as NodeJS.ErrnoException | null)?.code ?? ''];
  return why ? new BinaryError(why) : e;
}

/** The path as typed, made whole. `~` is the home folder. */
export function fullPath(raw: unknown): string {
  const p = String(raw ?? '').trim();
  if (!p) throw new BinaryError('Write the path of a file.');
  if (p.includes('\0')) throw new BinaryError('That is not a path.');
  const whole = p === '~' || p.startsWith('~/') ? path.join(os.homedir(), p.slice(1)) : p;
  if (!path.isAbsolute(whole)) throw new BinaryError('Write the whole path, starting with / or ~/.');
  return path.normalize(whole);
}

async function openFile(raw: unknown, write = false): Promise<Opened> {
  const typed = fullPath(raw);
  try {
    const real = await realpath(typed);
    const kind = await stat(real);
    if (kind.isDirectory()) throw new BinaryError('That is a folder, not a file.');
    // Looked at before opening, because opening a pipe or a device can already do something; and again after, on what was really opened.
    if (!kind.isFile()) throw new BinaryError('That is not an ordinary file.');
    const fh = await open(real, (write ? constants.O_RDWR : constants.O_RDONLY) | (constants.O_NONBLOCK ?? 0));
    try {
      const st = await fh.stat({ bigint: true });
      if (!st.isFile()) throw new BinaryError('That is not an ordinary file.');
      return { fh, path: real, size: Number(st.size), stamp: `${st.ino}-${st.size}-${st.mtimeNs}`, mode: Number(st.mode) & 0o7777, uid: Number(st.uid), gid: Number(st.gid), links: Number(st.nlink) };
    } catch (e) { await fh.close(); throw e; }
  } catch (e) { throw plain(e); }
}
const stampOf = async (fh: FileHandle): Promise<string> => { const st = await fh.stat({ bigint: true }); return `${st.ino}-${st.size}-${st.mtimeNs}`; };

const CHANGED = 'Something else changed this file after you opened it. Open it again to see it as it is now.';
function same(f: Opened, stamp: unknown): void { if (f.stamp !== stamp) throw new BinaryError(CHANGED); }

async function readFully(fh: FileHandle, at: number, n: number): Promise<Buffer> {
  const out = Buffer.allocUnsafe(n);
  for (let got = 0; got < n;) {
    const { bytesRead } = await fh.read(out, got, n - got, at + got);
    if (!bytesRead) throw new BinaryError(CHANGED);
    got += bytesRead;
  }
  return out;
}
async function writeFully(fh: FileHandle, bytes: Buffer, at: number): Promise<void> {
  for (let put = 0; put < bytes.length;) put += (await fh.write(bytes, put, bytes.length - put, at + put)).bytesWritten;
}

/** The changes a page sent, checked: in order, apart from each other, inside the file. */
export function readChanges(raw: unknown, size: number): Change[] {
  const bad = (): never => { throw new BinaryError('Those changes do not fit this file.'); };
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return bad();
  if (raw.length > MAX_CHANGES) throw new BinaryError(`That is more than ${MAX_CHANGES} separate changes. Save in smaller steps.`);
  let end = 0, added = 0;
  return raw.map((c: { at?: unknown; remove?: unknown; add?: unknown } | null) => {
    const at = c?.at, remove = c?.remove, text = c?.add;
    if (typeof at !== 'number' || typeof remove !== 'number' || typeof text !== 'string' || !Number.isSafeInteger(at) || !Number.isSafeInteger(remove)) return bad();
    if (at < end || remove < 0 || at + remove > size || !/^[A-Za-z0-9+/]*={0,2}$/.test(text) || text.length % 4) return bad();
    end = at + remove;
    const add = Buffer.from(text, 'base64');
    added += add.length;
    if (added > MAX_CHANGED) throw new BinaryError(`That is more than ${MAX_CHANGED / 1024 / 1024} MB of new bytes. Save in smaller steps.`);
    return { at, remove, add };
  });
}

function piecesOf(changes: Change[], size: number): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const c of changes) {
    if (c.at > at) out.push({ at, n: c.at - at });
    if (c.add.length) out.push({ add: c.add, n: c.add.length });
    at = c.at + c.remove;
  }
  if (size > at) out.push({ at, n: size - at });
  return out;
}

/** Bytes `from` to `to` of the file as it will be. */
async function readPieces(fh: FileHandle, pieces: Piece[], from: number, to: number): Promise<Buffer> {
  const parts: Buffer[] = [];
  let start = 0;
  for (const p of pieces) {
    if (start >= to) break;
    const a = Math.max(from, start) - start, b = Math.min(to, start + p.n) - start;
    if (a < b) parts.push(p.add ? p.add.subarray(a, b) : await readFully(fh, p.at + a, b - a));
    start += p.n;
  }
  return parts.length === 1 ? parts[0] : Buffer.concat(parts);
}
async function writePieces(from: FileHandle, pieces: Piece[], to: FileHandle): Promise<void> {
  let put = 0;
  for (const p of pieces) {
    for (let i = 0; i < p.n; i += CHUNK) {
      const n = Math.min(CHUNK, p.n - i);
      await writeFully(to, p.add ? p.add.subarray(i, i + n) : await readFully(from, p.at + i, n), put);
      put += n;
    }
  }
}

// ── undo ──

const undoFile = (dir: string, file: string): string => path.join(dir, `${createHash('sha256').update(file).digest('hex')}.json`);
function steps(dir: string, file: string): Step[] {
  try { const v = JSON.parse(readFileSync(undoFile(dir, file), 'utf8')); return Array.isArray(v?.steps) ? v.steps : []; } catch { return []; }
}
function keepSteps(dir: string, file: string, all: Step[]): void {
  if (!all.length) { rmSync(undoFile(dir, file), { force: true }); return; }
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const kept: Step[] = [];
  let bytes = 0;
  for (const s of all.slice(-UNDO_STEPS).reverse()) {
    bytes += s.changes.reduce((n, c) => n + c.add.length, 0);
    if (kept.length && bytes > UNDO_BYTES) break;
    kept.unshift(s);
  }
  writeFileAtomic(undoFile(dir, file), JSON.stringify({ path: file, steps: kept }));
  // The files edited longest ago lose their undo first.
  const others = readdirSync(dir).filter(n => /^[0-9a-f]{64}\.json$/.test(n));
  if (others.length > UNDO_FILES) {
    const when = (n: string): number => { try { return statSync(path.join(dir, n)).mtimeMs; } catch { return 0; } };
    others.map(n => ({ n, at: when(n) })).sort((a, b) => b.at - a.at).slice(UNDO_FILES).forEach(o => rmSync(path.join(dir, o.n), { force: true }));
  }
}
/** Whether a step can be taken back from the file as it is. One cut off halfway can: it wrote in place, so putting every old byte back is right however far it got. */
const fits = (s: Step | undefined, f: { stamp: string; size: number }): s is Step => !!s && (s.after === f.stamp || (s.after === null && s.size === f.size));

/** One write at a time. */
let writing: Promise<unknown> = Promise.resolve();
function alone<T>(fn: () => Promise<T>): Promise<T> {
  const next = writing.then(fn, fn);
  writing = next.catch(() => undefined);
  return next;
}

export class BinaryFiles {
  constructor(private readonly undoDir: string = dataFile('binary-undo')) {}

  async info(raw: unknown): Promise<BinaryInfo> {
    const f = await openFile(raw);
    await f.fh.close();
    const writable = await access(f.path, constants.W_OK).then(() => true, () => false);
    const all = steps(this.undoDir, f.path);
    return { path: f.path, name: path.basename(f.path), size: f.size, stamp: f.stamp, writable, undo: fits(all[all.length - 1], f) ? all.length : 0 };
  }

  async read(raw: unknown, stamp: unknown, at: number, length: number): Promise<Buffer> {
    const f = await openFile(raw);
    try {
      same(f, stamp);
      if (!Number.isSafeInteger(at) || !Number.isSafeInteger(length) || at < 0 || length < 0 || at > f.size) throw new BinaryError('That is outside the file.');
      return await readFully(f.fh, at, Math.min(length, MAX_READ, f.size - at));
    } finally { await f.fh.close(); }
  }

  /** The folder's folders first, then its files; hidden ones last. */
  async folder(raw?: unknown): Promise<{ path: string; up: string | null; entries: FolderEntry[]; more: number }> {
    const dir = raw ? fullPath(raw) : os.homedir();
    try {
      const names = await readdir(dir);
      const entries = (await Promise.all(names.map(async (name): Promise<FolderEntry | null> => {
        const p = path.join(dir, name);
        try { const st = await stat(p); return st.isDirectory() || st.isFile() ? { name, path: p, folder: st.isDirectory(), size: st.isFile() ? st.size : 0 } : null; } catch { return null; }
      }))).filter((e): e is FolderEntry => e !== null);
      const last = (e: FolderEntry): number => (e.name.startsWith('.') ? 2 : 0) + (e.folder ? 0 : 1);
      entries.sort((a, b) => last(a) - last(b) || a.name.localeCompare(b.name));
      return { path: dir, up: path.dirname(dir) === dir ? null : path.dirname(dir), entries: entries.slice(0, MAX_LISTED), more: Math.max(0, entries.length - MAX_LISTED) };
    } catch (e) { throw plain(e); }
  }

  /** Where `needle` is next, from byte `from` of the file with the changes in it, going round at the end. null: nowhere. */
  async find(raw: unknown, stamp: unknown, changes: unknown, needle: Buffer, from: number, back = false, signal?: AbortSignal): Promise<number | null> {
    if (!needle.length) throw new BinaryError('Write what to find.');
    if (needle.length > MAX_NEEDLE) throw new BinaryError(`That is too long to find (${MAX_NEEDLE} bytes at most).`);
    const f = await openFile(raw);
    try {
      same(f, stamp);
      const pieces = piecesOf(readChanges(changes, f.size), f.size);
      const size = pieces.reduce((n, p) => n + p.n, 0), over = needle.length - 1, last = size - needle.length;
      if (last < 0) return null;
      const start = Number.isSafeInteger(from) ? from : 0;
      /** The first (or last) match that starts from `a` up to and with `b`. */
      const scan = async (a: number, b: number): Promise<number | null> => {
        for (let i = 0; a + i <= b; i += CHUNK) {
          if (signal?.aborted) return null;
          const lo = back ? Math.max(a, b - i - CHUNK + 1) : a + i, hi = back ? b - i : Math.min(b, a + i + CHUNK - 1);
          const buf = await readPieces(f.fh, pieces, lo, hi + over + 1);
          const hit = back ? buf.lastIndexOf(needle) : buf.indexOf(needle);
          if (hit >= 0) return lo + hit;
        }
        return null;
      };
      if (back) return await scan(0, Math.min(start, last)) ?? await scan(Math.max(0, start + 1), last);
      return await scan(Math.max(0, start), last) ?? await scan(0, Math.min(start - 1, last));
    } catch (e) { throw plain(e); } finally { await f.fh.close(); }
  }

  save(raw: unknown, stamp: unknown, changes: unknown): Promise<BinaryInfo> {
    return alone(async () => {
      const f = await openFile(raw, true);
      try {
        same(f, stamp);
        const list = readChanges(changes, f.size).filter(c => c.remove || c.add.length);
        if (!list.length) throw new BinaryError('There is nothing to save.');
        await this.write(f, list, true);
      } catch (e) { throw plain(e); } finally { await f.fh.close(); }
      return this.info(f.path);
    });
  }

  /** Takes the last save of this file back. */
  undo(raw: unknown, stamp: unknown): Promise<BinaryInfo> {
    return alone(async () => {
      const f = await openFile(raw, true);
      try {
        same(f, stamp);
        const all = steps(this.undoDir, f.path), last = all.pop();
        if (!fits(last, f)) throw new BinaryError('There is no save to take back, or something else changed the file since.');
        const now = await this.write(f, readChanges(last.changes, f.size), false);
        const before = all[all.length - 1];
        // The file is again what the save before this one left, only newer.
        if (before && before.after === last.before) before.after = now;
        keepSteps(this.undoDir, f.path, all);
      } catch (e) { throw plain(e); } finally { await f.fh.close(); }
      return this.info(f.path);
    });
  }

  /** The file with the changes in it, as a new file. Never over one that is there. */
  copy(raw: unknown, stamp: unknown, changes: unknown, to: unknown): Promise<BinaryInfo> {
    return alone(async () => {
      const target = fullPath(to);
      const f = await openFile(raw);
      try {
        same(f, stamp);
        const pieces = piecesOf(readChanges(changes, f.size), f.size);
        const out = await open(target, 'wx');
        try {
          await writePieces(f.fh, pieces, out);
          await out.sync();
          await out.close();
        } catch (e) { await out.close().catch(() => undefined); await rm(target, { force: true }); throw e; }
      } catch (e) { throw plain(e); } finally { await f.fh.close(); }
      return this.info(target);
    });
  }

  /** Puts the changes on the disk and answers with the file's new stamp. */
  private async write(f: Opened, changes: Change[], keep: boolean): Promise<string> {
    const total = changes.reduce((n, c) => n + c.remove, 0);
    if (total > MAX_CHANGED) throw new BinaryError(`That replaces or removes more than ${MAX_CHANGED / 1024 / 1024} MB, too much to be able to undo. Save a copy instead.`);
    const old: Buffer[] = [];
    for (const c of changes) old.push(await readFully(f.fh, c.at, c.remove));
    let moved = 0;
    const back = changes.map((c, i) => { const at = c.at + moved; moved += c.add.length - c.remove; return { at, remove: c.add.length, add: old[i].toString('base64') }; });
    const step: Step = { before: f.stamp, after: null, size: f.size + moved, changes: back };
    // Saves from before something else changed the file cannot be taken back any more.
    const kept = keep ? steps(this.undoDir, f.path) : [];
    const all = fits(kept[kept.length - 1], f) ? kept : [];

    if (changes.every(c => c.remove === c.add.length)) {
      if (keep) keepSteps(this.undoDir, f.path, [...all, step]);
      try {
        for (const c of changes) await writeFully(f.fh, c.add, c.at);
        await f.fh.sync();
      } catch (e) {
        for (let i = 0; i < changes.length; i++) await writeFully(f.fh, old[i], changes[i].at).catch(() => undefined);
        if (keep) keepSteps(this.undoDir, f.path, []);
        throw e;
      }
      step.after = await stampOf(f.fh);
    } else {
      if (f.links > 1) throw new BinaryError('This file has a second name somewhere (a hard link), so its size cannot change here. Save a copy instead.');
      const beside = path.join(path.dirname(f.path), `.${path.basename(f.path).slice(0, 80)}.${randomBytes(6).toString('hex')}.nc-new`);
      const out = await open(beside, 'wx', 0o600);
      try {
        await writePieces(f.fh, piecesOf(changes, f.size), out);
        const mine = await out.stat();
        if (mine.uid !== f.uid || mine.gid !== f.gid) {
          await out.chown(f.uid, f.gid).catch(() => { throw new BinaryError('This file belongs to somebody else, so its size cannot change here. Save a copy instead.'); });
        }
        await out.chmod(f.mode);
        await out.sync();
        const now = await lstat(f.path, { bigint: true });
        if (`${now.ino}-${now.size}-${now.mtimeNs}` !== f.stamp) throw new BinaryError(CHANGED);
        await rename(beside, f.path);
        step.after = await stampOf(out);
      } catch (e) { await rm(beside, { force: true }); throw e; } finally { await out.close(); }
    }
    if (keep) keepSteps(this.undoDir, f.path, [...all, step]);
    return step.after;
  }
}
