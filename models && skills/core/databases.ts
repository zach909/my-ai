/**
 * Databases: tables of rows the person and the AI keep together (owner, 2026-12-25: "Make database plugin").
 *
 * Each database is one ordinary SQLite file, `<data>/databases/<name>.db`, so any other program that reads SQLite can
 * open it. The engine is the one built into Bun and Node (`node:sqlite`); nothing is installed or downloaded.
 * Used by plugins/database.ts (chat), interface/workbench/database-tool.ts (the agent) and /database (the page).
 *
 * What keeps it safe, since a model writes some of the SQL:
 *   - Every job runs in a short-lived child process with a time limit. SQL can loop forever, SQLite has no way to be
 *     interrupted from here, and in the server itself that would freeze the whole app.
 *   - `query` opens the file read-only. `change` may write. Both only take statements from a short list (`READS`,
 *     `WRITES`): ATTACH and VACUUM INTO reach other files on the disk, even from a read-only connection, so they and
 *     everything else not on the list are refused.
 *   - A job is one transaction: it all happens or none of it does.
 *   - Before every change the file is copied to `databases/.undo/<name>/`. `undo` puts the newest copy back, a deleted
 *     database included, and `redo` takes the undo back. The last 20 copies are kept (fewer when they are big).
 *
 * One database is built in: `mapper` (owner, 2026-12-25: "Mapper is added to database"), what the always-on mapper
 * (atlas/) has written down about this computer. It is read live from the mapper's own files and can only be read;
 * nothing is copied. It is there for the owner once the mapper has run.
 */
import { spawn } from "node:child_process";
import { closeSync, constants, copyFileSync, existsSync, mkdirSync, openSync, readSync, readdirSync, renameSync, rmSync, statSync, writeSync } from "node:fs";
import path from "node:path";
import { atlasHome } from "./map-prompts.js";
import { dataFile, isOwnerOrAdmin } from "./user-context.js";
import { parseDelimited, writeDelimited } from "./format-data.js";

export class DatabaseError extends Error {}

export type Cell = string | number | null;
/** What may be written into a cell. True and false are kept as 1 and 0, lists and objects as JSON text. */
export type CellInput = Cell | boolean | object | undefined;
export interface ColumnInfo { name: string; type: string; key: boolean }
export interface TableInfo { name: string; columns: ColumnInfo[]; rows: number; /** False for a view and the like: it can be read, not edited row by row. */ editable: boolean }
export interface DatabaseInfo { name: string; bytes: number; changedAt: number; undo: number; redo: boolean; /** Filled in by NeuroClaw itself; can only be read. */ builtin: boolean }
export interface QueryResult { columns: string[]; rows: Cell[][]; /** There were more rows than asked for. */ more: boolean; /** Rows added, changed or deleted. */ changes: number }
export interface RowPage { columns: string[]; rows: Array<{ id: number | string | null; values: Cell[] }>; total: number }

export const MAX_NAME = 40;
export const MAX_COLUMNS = 200;
const MAX_UNDO = 20;
const MAX_UNDO_BYTES = 500 * 1024 * 1024;
/** A database stops growing here (4 KB pages), so a runaway statement cannot fill the disk. */
const MAX_PAGES = 512 * 1024;
const MAX_OUTPUT = 64 * 1024 * 1024;
const TIMEOUT_MS = 20_000;

const TYPES: Record<string, string> = {
  text: "TEXT", string: "TEXT", words: "TEXT", date: "TEXT", time: "TEXT", datetime: "TEXT", json: "TEXT", varchar: "TEXT", char: "TEXT",
  number: "NUMERIC", numeric: "NUMERIC", decimal: "NUMERIC", money: "NUMERIC", price: "NUMERIC", boolean: "INTEGER", bool: "INTEGER", yesno: "INTEGER",
  integer: "INTEGER", int: "INTEGER", whole: "INTEGER", real: "REAL", float: "REAL", double: "REAL", blob: "BLOB",
};
const TYPES_BY_WORD = new Map(Object.entries(TYPES));
/** The column type a word means, or null when it is not one. */
export const columnType = (word: string): string | null => TYPES_BY_WORD.get(word.toLowerCase()) ?? null;

// ── the child that runs SQL ────────────────────────────────────────────

interface Step { sql: string; params?: Cell[]; /** Run once per entry instead of once. */ many?: Cell[][]; limit?: number }
interface Job { file: string; write: boolean; steps: Step[]; maxPages: number; /** The mapper's folder, when this is the mapper database. */ mapper?: string }

/**
 * The program the child runs (passed with -e). One job in on stdin, one JSON answer out. A Bun too old for node:sqlite
 * has the same engine as bun:sqlite. The two names are put together at run time because the phone bundler takes every
 * quoted module name in this file for one it has to pack.
 */
const CHILD = String.raw`
let text = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { text += d; });
process.stdin.on('end', () => {
  let out;
  try { out = { ok: true, results: run(JSON.parse(text)) }; } catch (e) { out = { ok: false, error: String((e && e.message) || e) }; }
  process.stdout.write(JSON.stringify(out));
});
function open(job) {
  let S = null;
  if (!process.env.NC_BUN_SQLITE) { try { S = require('node' + ':sqlite'); } catch (e) { S = null; } }
  if (S) return new S.DatabaseSync(job.file, { readOnly: !job.write });
  let B;
  try { B = require('bun' + ':sqlite'); } catch (e) { throw new Error('This version of Node or Bun has no database engine. Update it (Bun 1.2 or Node 22.13, or newer).'); }
  return new B.Database(job.file, job.write ? { readwrite: true, create: true, safeIntegers: true } : { readonly: true, safeIntegers: true });
}
/** The mapper's own tables under plain names, as views that live only in this connection. Its map (marks) is in small text files. */
function addMapper(db, job) {
  const has = new Set(db.prepare("SELECT name FROM main.sqlite_schema WHERE type = 'table'").all().map((r) => r.name));
  const time = (c) => "strftime('%Y-%m-%d %H:%M:%S', " + c + ", 'unixepoch', 'localtime')";
  if (has.has('events')) db.exec('CREATE TEMP VIEW timeline AS SELECT ' + time('t') + ' AS time, cat AS kind, op AS happened, key AS name, info AS detail FROM main.events ORDER BY id DESC');
  if (has.has('files')) db.exec("CREATE TEMP VIEW files AS SELECT path, CASE isdir WHEN 1 THEN 'folder' ELSE 'file' END AS kind, size AS bytes, " + time('mtime') + ' AS changed FROM main.files');
  if (has.has('live')) db.exec('CREATE TEMP VIEW now AS SELECT cat AS kind, key AS name, info AS detail FROM main.live');
  db.exec('CREATE TEMP TABLE marks_kept (time TEXT, kind TEXT, name TEXT, about TEXT, value INTEGER, unit TEXT, seen INTEGER, space TEXT, x INTEGER, y INTEGER, z INTEGER)');
  db.exec('CREATE TEMP VIEW marks AS SELECT * FROM marks_kept');
  if (!job.steps.some((s) => /marks/i.test(s.sql))) return;
  const fs = require('node:fs');
  const add = db.prepare('INSERT INTO marks_kept VALUES (' + time('?') + ', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const word = (v) => typeof v === 'string' ? v : '';
  const num = (v) => Number.isSafeInteger(v) ? v : null;
  db.exec('BEGIN');
  for (const f of fs.readdirSync(job.mapper).filter((n) => n.startsWith('c.'))) {
    const file = job.mapper + '/' + f;
    if (!fs.lstatSync(file).isFile()) continue;
    let marks; try { marks = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { continue; } // replaced or damaged: the rest still counts
    if (!Array.isArray(marks)) continue;
    for (const m of marks) if (m && typeof m === 'object') { const p = Array.isArray(m.p) ? m.p : []; add.run(num(m.t), word(m.k), word(m.l), word(m.r), num(m.v), word(m.u), num(m.n), word(m.s), num(p[0]), num(p[1]), num(p[2])); }
  }
  db.exec('COMMIT');
}
function cell(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'bigint') { const n = Number(v); return Number.isSafeInteger(n) ? n : String(v); }
  if (typeof v === 'number') return Number.isFinite(v) ? v : String(v);
  if (typeof v === 'string') return v;
  return '[' + v.length + ' bytes]';
}
/** Rows changed since the file was opened. Needed for INSERT ... RETURNING, which answers with rows instead of a count. */
function total(db) { return Number(db.prepare('SELECT total_changes() AS n').get().n); }
function run(job) {
  const db = open(job);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    if (job.mapper) addMapper(db, job);
    if (job.write) { db.exec('PRAGMA foreign_keys = ON'); db.exec('PRAGMA max_page_count = ' + job.maxPages); db.exec('BEGIN IMMEDIATE'); }
    const results = job.steps.map((step) => {
      const st = db.prepare(step.sql);
      if (st.setReadBigInts) st.setReadBigInts(true);
      const names = st.columnNames ? st.columnNames : st.columns().map((c) => c.name);
      if (step.many) { let changes = 0; for (const p of step.many) changes += Number(st.run(...p).changes); return { columns: [], rows: [], more: false, changes }; }
      const params = step.params || [];
      if (!names.length) return { columns: [], rows: [], more: false, changes: Number(st.run(...params).changes) };
      const rows = []; let more = false;
      const before = total(db);
      const columns = [...new Set(names)];
      for (const r of st.iterate(...params)) {
        if (step.limit && rows.length >= step.limit) { more = true; if (!job.write) break; continue; }
        rows.push(columns.map((c) => cell(r[c])));
      }
      return { columns, rows, more, changes: total(db) - before };
    });
    if (job.write) db.exec('COMMIT');
    return results;
  } finally { db.close(); }
}
`;

/** Plain words for the errors people and models run into most. */
function explain(message: string, write: boolean): string {
  if (/readonly database/i.test(message)) return "That would change the database. Use change instead of query.";
  if (/database or disk is full/i.test(message)) return "The database is full (2 GB is the most), so nothing was changed.";
  if (/not a database|malformed/i.test(message)) return "That file is not a readable SQLite database.";
  if (/no such table/i.test(message)) return `There is no table called ${message.split(":").pop()!.trim()}.`;
  return `${message.replace(/\.$/, "")}.${write ? " Nothing was changed." : ""}`;
}

function runJob(job: Job, timeoutMs: number, env: Record<string, string>): Promise<QueryResult[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["-e", CHILD], { cwd: job.mapper ?? path.dirname(job.file), stdio: ["pipe", "pipe", "ignore"], windowsHide: true, env });
    const chunks: Buffer[] = [];
    let size = 0;
    let stopped = "";
    const stop = (why: string): void => { stopped = why; child.kill("SIGKILL"); };
    const timer = setTimeout(() => stop(`It took longer than ${Math.round(timeoutMs / 1000)} seconds, so it was stopped.`), timeoutMs);
    child.stdout.on("data", (d: Buffer) => { size += d.length; if (size > MAX_OUTPUT) stop("The answer is too big. Ask for fewer rows."); else chunks.push(d); });
    child.stdin.on("error", () => { /* the child went first; its exit says why */ });
    child.on("error", (e) => { clearTimeout(timer); reject(new DatabaseError(/on a phone/.test(e.message) ? "Databases need the app on a computer. The phone app has no database engine." : `The database could not be opened: ${e.message}`)); });
    child.on("close", () => {
      clearTimeout(timer);
      if (stopped) return reject(new DatabaseError(stopped));
      let out: { ok: boolean; results?: QueryResult[]; error?: string };
      try { out = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return reject(new DatabaseError("The database stopped before it answered.")); }
      if (!out.ok) return reject(new DatabaseError(explain(out.error ?? "It did not work", job.write)));
      resolve(out.results ?? []);
    });
    child.stdin.end(JSON.stringify(job));
  });
}

// ── SQL ────────────────────────────────────────────────────────────────

const READS = ["SELECT", "WITH", "VALUES", "EXPLAIN"];
const WRITES = [...READS, "INSERT", "REPLACE", "UPDATE", "DELETE", "CREATE", "ALTER", "DROP"];

/** The statements in a piece of SQL, split at the semicolons that are not inside quotes or comments. Comments are dropped. */
export function splitSql(sql: string): string[] {
  const out: string[] = [];
  let cur = "";
  for (let i = 0; i < sql.length;) {
    const c = sql[i];
    const two = sql.slice(i, i + 2);
    if (two === "--") { const end = sql.indexOf("\n", i); i = end < 0 ? sql.length : end; continue; }
    if (two === "/*") { const end = sql.indexOf("*/", i + 2); i = end < 0 ? sql.length : end + 2; cur += " "; continue; }
    if (c === "'" || c === '"' || c === "`" || c === "[") {
      const end = sql.indexOf(c === "[" ? "]" : c, i + 1); // a doubled quote reads as two quoted pieces side by side, which splits the same
      const stop = end < 0 ? sql.length : end + 1;
      cur += sql.slice(i, stop); i = stop; continue;
    }
    if (c === ";") { out.push(cur); cur = ""; i++; continue; }
    cur += c; i++;
  }
  out.push(cur);
  return out.map(s => s.trim()).filter(Boolean);
}

function checkedSql(sql: string, allowed: string[]): string[] {
  if (typeof sql !== "string" || sql.includes("\0")) throw new DatabaseError("That is not SQL.");
  if (sql.length > 1_000_000) throw new DatabaseError("That SQL is too long.");
  const list = splitSql(sql);
  if (!list.length) throw new DatabaseError("There is no SQL to run.");
  for (const s of list) {
    const word = (/^[a-z]+/i.exec(s)?.[0] ?? s.slice(0, 12)).toUpperCase();
    if (/^create\s+(temp\s+|temporary\s+)?trigger\b/i.test(s)) throw new DatabaseError("Triggers cannot be made here.");
    if (allowed.includes(word)) continue;
    if (WRITES.includes(word)) throw new DatabaseError("That would change the database. Use change instead of query.");
    throw new DatabaseError(`${word} is not allowed here. These are: ${allowed.join(", ")}.`);
  }
  return list;
}

const quoted = (name: string): string => `"${name.replace(/"/g, '""')}"`;

function checkedName(raw: unknown, what: "table" | "column"): string {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name || name.length > 100 || /[\u0000-\u001f\u007f]/.test(name)) throw new DatabaseError(`Give the ${what} a name (100 characters at most).`);
  if (/^sqlite_/i.test(name)) throw new DatabaseError(`A ${what} name cannot start with sqlite_.`);
  return name;
}

function toCell(v: CellInput): Cell {
  if (v === null || v === undefined) return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  return typeof v === "string" ? v : JSON.stringify(v);
}

/** A number written the way a number prints, so 007, +1 555 and 1.50 stay text exactly as typed. */
const NUMBER = /^-?(0|[1-9]\d{0,14})(\.\d+)?$/;
const isNumber = (s: string): boolean => NUMBER.test(s) && String(Number(s)) === s;

/** "My Plants" -> "my-plants": the name a database is kept under. Throws when nothing usable is left. */
export function databaseName(raw: unknown): string {
  const name = String(raw ?? "").trim().toLowerCase().replace(/\s+/g, "-");
  if (!/^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u.test(name) || name.length > MAX_NAME) throw new DatabaseError(`A database name is letters, numbers, - and _, ${MAX_NAME} at most.`);
  return name;
}

// ── the store ──────────────────────────────────────────────────────────

const locks = new Map<string, Promise<unknown>>();
const lastOf = <T>(list: T[]): T => list[list.length - 1];
/** One change at a time per file, so a copy for undo is never taken in the middle of another change. */
function inTurn<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const next = (locks.get(key) ?? Promise.resolve()).then(fn, fn);
  const kept = next.catch(() => undefined);
  locks.set(key, kept);
  void kept.then(() => { if (locks.get(key) === kept) locks.delete(key); });
  return next;
}

const seenTables = new Map<string, { mark: string; tables: TableInfo[] }>();

export interface DatabaseOptions { timeoutMs?: number; /** For tests: use bun:sqlite even where node:sqlite exists. */ bunSqlite?: boolean; /** The mapper's folder; null leaves the mapper out. */ mapper?: string | null }

/** The built-in database's name. */
export const MAPPER = "mapper";
const MAPPER_READ_ONLY = "The mapper fills in this database itself, so it can only be read.";
/** How long the mapper's list of tables is kept: it writes all the time, and counting every file on a disk is not free. */
const MAPPER_KEEP_MS = 60_000;

export class Databases {
  private readonly dir: string;
  private readonly mapper: string | null;

  constructor(dir: string = dataFile("databases"), private readonly options: DatabaseOptions = {}) {
    this.dir = path.resolve(dir);
    this.mapper = options.mapper === undefined ? (isOwnerOrAdmin() ? atlasHome() : null) : options.mapper;
  }

  /** The mapper's files, once it has written any: its ledger (a SQLite file), or only the map when the ledger is off. */
  private mapperFile(): string | null {
    if (!this.mapper) return null;
    const ledger = path.join(this.mapper, "ledger.sqlite");
    if (existsSync(ledger)) return ledger;
    try { return readdirSync(this.mapper).some(f => f.startsWith("c.")) ? ":memory:" : null; } catch { return null; }
  }
  private isMapper(name: string): boolean { return databaseName(name) === MAPPER; }
  /** The file to change: never the mapper's. */
  private ownFile(name: string): string {
    if (this.isMapper(name)) throw new DatabaseError(MAPPER_READ_ONLY);
    return this.file(name);
  }

  private file(name: string): string { return path.join(this.dir, `${databaseName(name)}.db`); }

  /** The file of a database that exists. */
  path(name: string): string {
    if (this.isMapper(name)) {
      const mapped = this.mapperFile();
      if (mapped) return mapped;
      throw new DatabaseError("The mapper has not written anything yet. This turns it on: neuroclaw-atlas autostart on");
    }
    const file = this.file(name);
    if (!existsSync(file)) {
      const all = this.list().map(d => d.name);
      throw new DatabaseError(`There is no database called ${databaseName(name)}.${all.length ? ` There are: ${all.join(", ")}.` : " There are none yet."}`);
    }
    return file;
  }

  private job(file: string, write: boolean, steps: Step[]): Promise<QueryResult[]> {
    const mapper = this.mapper && file === this.mapperFile() ? { mapper: this.mapper } : {};
    return runJob({ file, write, steps, maxPages: MAX_PAGES, ...mapper }, this.options.timeoutMs ?? TIMEOUT_MS, {
      ...(process.platform === "win32" ? { SystemRoot: process.env.SystemRoot ?? "" } : {}), ...(this.options.bunSqlite ? { NC_BUN_SQLITE: "1" } : {}),
    });
  }

  // ── undo ──

  private undoDir(name: string): string { return path.join(this.dir, ".undo", databaseName(name)); }
  private copies(name: string): string[] {
    try { return readdirSync(this.undoDir(name)).filter(f => /^\d+\.db$/.test(f)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10)); } catch { return []; }
  }

  private keepCopy(name: string): string {
    const dir = this.undoDir(name);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const last = parseInt(lastOf(this.copies(name)) ?? "0", 10);
    const copy = path.join(dir, `${last + 1}.db`);
    copyFileSync(this.file(name), copy, constants.COPYFILE_FICLONE);
    return copy;
  }

  /** A change went through: an older redo no longer fits, and only the newest copies stay (always at least one). */
  private tidyCopies(name: string): void {
    const dir = this.undoDir(name);
    rmSync(path.join(dir, "redo.db"), { force: true });
    let bytes = 0;
    this.copies(name).reverse().forEach((f, i) => {
      const file = path.join(dir, f);
      bytes += statSync(file).size;
      if (i > 0 && (i >= MAX_UNDO || bytes > MAX_UNDO_BYTES)) rmSync(file, { force: true });
    });
  }

  private write(name: string, steps: Step[]): Promise<QueryResult[]> {
    const file = this.ownFile(name);
    this.path(name);
    return inTurn(file, async () => {
      this.path(name); // it may have been deleted while this waited
      const copy = this.keepCopy(name);
      try {
        const results = await this.job(file, true, steps);
        this.tidyCopies(name);
        return results;
      } catch (e) {
        rmSync(copy, { force: true }); // nothing changed, so there is nothing to undo
        throw e;
      }
    });
  }

  /** Take back the last change, a deletion of the whole database included. */
  undo(name: string): Promise<void> {
    const file = this.ownFile(name);
    return inTurn(file, async () => {
      const last = lastOf(this.copies(name));
      if (!last) throw new DatabaseError(`There is nothing to undo in ${databaseName(name)}.`);
      const redo = path.join(this.undoDir(name), "redo.db");
      rmSync(redo, { force: true });
      if (existsSync(file)) renameSync(file, redo);
      renameSync(path.join(this.undoDir(name), last), file);
    });
  }

  /** Take back the last undo. Works until the next change. */
  redo(name: string): Promise<void> {
    const file = this.ownFile(name);
    return inTurn(file, async () => {
      const redo = path.join(this.undoDir(name), "redo.db");
      if (!existsSync(redo)) throw new DatabaseError(`There is nothing to redo in ${databaseName(name)}.`);
      if (existsSync(file)) this.keepCopy(name);
      renameSync(redo, file);
    });
  }

  // ── databases ──

  list(): DatabaseInfo[] {
    let files: string[];
    try { files = readdirSync(this.dir).filter(f => f.endsWith(".db")); } catch { files = []; }
    const mapped = this.mapperFile();
    const st = mapped && mapped !== ":memory:" ? statSync(mapped) : null;
    const builtin: DatabaseInfo[] = mapped ? [{ name: MAPPER, bytes: st?.size ?? 0, changedAt: st?.mtimeMs ?? 0, undo: 0, redo: false, builtin: true }] : [];
    const own = files.map(f => {
      const name = f.slice(0, -3);
      const st = statSync(path.join(this.dir, f));
      return { name, bytes: st.size, changedAt: st.mtimeMs, undo: this.copies(name).length, redo: existsSync(path.join(this.undoDir(name), "redo.db")), builtin: false };
    }).sort((a, b) => a.name.localeCompare(b.name));
    return [...own, ...builtin];
  }

  /** Deleted databases that `undo` can still bring back. */
  deleted(): string[] {
    let names: string[];
    try { names = readdirSync(path.join(this.dir, ".undo")); } catch { return []; }
    return names.filter(n => !existsSync(path.join(this.dir, `${n}.db`)) && this.copies(n).length > 0).sort();
  }

  async create(raw: string): Promise<string> {
    const name = databaseName(raw);
    const file = this.ownFile(name);
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    return inTurn(file, async () => {
      if (existsSync(file)) throw new DatabaseError(`There is already a database called ${name}.`);
      // Setting the version writes the file's header, so an empty database is a real SQLite file from the start.
      await this.job(file, true, [{ sql: "PRAGMA user_version = 1" }]);
      return name;
    });
  }

  /** Make the database if it is not there yet. */
  async ensure(raw: string): Promise<string> {
    const name = databaseName(raw);
    return existsSync(this.ownFile(name)) ? name : this.create(name);
  }

  async remove(name: string): Promise<void> {
    const file = this.ownFile(name);
    this.path(name);
    return inTurn(file, async () => {
      this.path(name);
      this.keepCopy(name);
      rmSync(file);
      this.tidyCopies(name);
    });
  }

  /** Take in a SQLite file from elsewhere (already on this disk at `from`, which is moved). */
  async adopt(raw: string, from: string): Promise<string> {
    const name = databaseName(raw);
    const file = this.ownFile(name);
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    return inTurn(file, async () => {
      if (existsSync(file)) throw new DatabaseError(`There is already a database called ${name}.`);
      const fd = openSync(from, "r+");
      try {
        const head = Buffer.alloc(20);
        readSync(fd, head, 0, 20, 0);
        if (head.toString("latin1", 0, 16) !== "SQLite format 3\0") throw new DatabaseError("That file is not a SQLite database.");
        // Bytes 18 and 19 say "2" when changes go to a second file (-wal). One file is all there is here, so use the plain mode.
        if (head[18] === 2) writeSync(fd, Buffer.from([1, 1]), 0, 2, 18);
      } finally { closeSync(fd); }
      const [check] = await this.job(path.resolve(from), false, [{ sql: "PRAGMA quick_check(1)" }, { sql: "SELECT count(*) FROM sqlite_schema" }]);
      if (check.rows[0]?.[0] !== "ok") throw new DatabaseError("That file is damaged, so it was not added.");
      renameSync(from, file);
      return name;
    });
  }

  // ── tables ──

  async tables(name: string): Promise<TableInfo[]> {
    const file = this.path(name);
    // Almost every job asks this first, so it is kept until the file changes (whoever changes it).
    const mapper = this.isMapper(name);
    const st = mapper ? null : statSync(file);
    const mark = st ? `${st.ino} ${st.mtimeMs} ${st.size}` : `${this.mapper} ${Math.floor(Date.now() / MAPPER_KEEP_MS)}`;
    const kept = seenTables.get(file);
    if (kept?.mark === mark) return structuredClone(kept.tables);
    const tables = await this.readTables(file, mapper ? "temp" : "main");
    if (seenTables.size > 200) seenTables.clear();
    seenTables.set(file, { mark, tables });
    return structuredClone(tables);
  }

  private async readTables(file: string, schema: "main" | "temp"): Promise<TableInfo[]> {
    const [found] = await this.job(file, false, [{
      sql: `SELECT l.name AS t, l.type AS kind, l.wr AS wr, c.name AS col, c.type AS type, c.pk AS pk FROM pragma_table_list l JOIN pragma_table_xinfo(l.name) c WHERE l.schema = '${schema}' AND l.type IN ('table', 'view', 'virtual') AND l.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND l.name != 'marks_kept' AND c.hidden != 1 ORDER BY l.name, c.cid`,
    }]);
    const tables = new Map<string, TableInfo>();
    for (const [t, kind, wr, col, type, pk] of found.rows) {
      const info = tables.get(String(t)) ?? { name: String(t), columns: [], rows: 0, editable: kind === "table" && !wr };
      info.columns.push({ name: String(col), type: String(type ?? ""), key: Number(pk) > 0 });
      tables.set(info.name, info);
    }
    const list = [...tables.values()];
    if (list.length) {
      const counts = await this.job(file, false, list.map(t => ({ sql: `SELECT count(*) AS n FROM ${quoted(t.name)}` })));
      list.forEach((t, i) => { t.rows = Number(counts[i].rows[0][0]); });
    }
    return list;
  }

  private async table(db: string, name: string): Promise<TableInfo> {
    const all = await this.tables(db);
    const wanted = checkedName(name, "table").toLowerCase();
    const hit = all.find(t => t.name.toLowerCase() === wanted);
    if (!hit) throw new DatabaseError(`There is no table called ${name} in ${databaseName(db)}.${all.length ? ` There are: ${all.map(t => t.name).join(", ")}.` : " It has no tables yet."}`);
    return hit;
  }

  private column(t: TableInfo, name: string): string {
    const hit = t.columns.find(c => c.name.toLowerCase() === String(name).trim().toLowerCase());
    if (!hit) throw new DatabaseError(`${t.name} has no column called ${name}. It has: ${t.columns.map(c => c.name).join(", ")}.`);
    return hit.name;
  }

  /** The statement that makes a table. A column called id is added in front when none is given. */
  private tableSql(table: string, columns: Array<{ name: string; type?: string }>): string {
    const name = checkedName(table, "table");
    if (columns.length > MAX_COLUMNS) throw new DatabaseError(`A table can have ${MAX_COLUMNS} columns at most.`);
    const seen = new Set<string>();
    const cols = columns.map(c => {
      const col = checkedName(c.name, "column");
      if (seen.has(col.toLowerCase())) throw new DatabaseError(`There are two columns called ${col}.`);
      seen.add(col.toLowerCase());
      const type = columnType(c.type || "text");
      if (!type) throw new DatabaseError(`${c.type} is not a kind of column. Use text, number, integer, real, date or yesno.`);
      return col.toLowerCase() === "id" && type === "INTEGER" ? `${quoted(col)} INTEGER PRIMARY KEY` : `${quoted(col)} ${type}`;
    });
    if (!seen.has("id")) cols.unshift('"id" INTEGER PRIMARY KEY');
    return `CREATE TABLE ${quoted(name)} (${cols.join(", ")})`;
  }

  /** Make a table, and the database too when it is new. */
  async createTable(db: string, table: string, columns: Array<{ name: string; type?: string }>): Promise<void> {
    const sql = this.tableSql(table, columns);
    await this.write(await this.ensure(db), [{ sql }]);
  }

  async addColumn(db: string, table: string, column: string, type = "text"): Promise<void> {
    const t = await this.table(db, table);
    const kind = columnType(type);
    if (!kind) throw new DatabaseError(`${type} is not a kind of column. Use text, number, integer, real, date or yesno.`);
    await this.write(db, [{ sql: `ALTER TABLE ${quoted(t.name)} ADD COLUMN ${quoted(checkedName(column, "column"))} ${kind}` }]);
  }

  async dropTable(db: string, table: string): Promise<void> {
    const t = await this.table(db, table);
    const [kind] = await this.job(this.path(db), false, [{ sql: "SELECT type FROM sqlite_schema WHERE name = ?", params: [t.name] }]);
    await this.write(db, [{ sql: `DROP ${kind.rows[0]?.[0] === "view" ? "VIEW" : "TABLE"} ${quoted(t.name)}` }]);
  }

  // ── rows ──

  /** Rows of a table. `search`: every word must appear somewhere in the row. */
  async rows(db: string, table: string, o: { search?: string; limit?: number; offset?: number; sort?: string; desc?: boolean } = {}): Promise<RowPage> {
    const t = await this.table(db, table);
    const words = (o.search ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 20);
    const like = `(${t.columns.map(c => `CAST(${quoted(c.name)} AS TEXT) LIKE ? ESCAPE '\\'`).join(" OR ")})`;
    const where = words.length ? ` WHERE ${words.map(() => like).join(" AND ")}` : "";
    const params = words.flatMap(w => t.columns.map(() => `%${w.replace(/[\\%_]/g, "\\$&")}%`));
    const order = o.sort ? ` ORDER BY ${quoted(this.column(t, o.sort))}${o.desc ? " DESC" : ""}` : t.editable ? " ORDER BY _rowid_" : "";
    const limit = Math.min(1000, Math.max(1, Math.floor(o.limit ?? 100) || 100));
    const offset = Math.max(0, Math.floor(o.offset ?? 0) || 0);
    const list = t.columns.map((c, i) => `${quoted(c.name)} AS c${i}`).join(", ");
    const [page, total] = await this.job(this.path(db), false, [
      { sql: `SELECT ${t.editable ? "_rowid_" : "NULL"} AS r, ${list} FROM ${quoted(t.name)}${where}${order} LIMIT ${limit} OFFSET ${offset}`, params },
      { sql: `SELECT count(*) AS n FROM ${quoted(t.name)}${where}`, params },
    ]);
    return {
      columns: t.columns.map(c => c.name),
      rows: page.rows.map(([id, ...values]) => ({ id: id as number | string | null, values })),
      total: Number(total.rows[0][0]),
    };
  }

  /** Add rows, each as { column: value }. Returns how many. */
  async insert(db: string, table: string, rows: Array<Record<string, CellInput>>): Promise<number> {
    const t = await this.table(db, table);
    if (!rows.length) throw new DatabaseError("There are no rows to add.");
    const steps = rows.map((row): Step => {
      const entries = Object.entries(row);
      if (!entries.length) return { sql: `INSERT INTO ${quoted(t.name)} DEFAULT VALUES` };
      const cols = entries.map(([k]) => quoted(this.column(t, k)));
      return { sql: `INSERT INTO ${quoted(t.name)} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, params: entries.map(([, v]) => toCell(v)) };
    });
    const results = await this.write(db, steps);
    return results.reduce((n, r) => n + r.changes, 0);
  }

  private editable(t: TableInfo): void {
    if (!t.editable) throw new DatabaseError(`${t.name} cannot be edited row by row. Use SQL.`);
  }

  async update(db: string, table: string, id: number | string, values: Record<string, CellInput>): Promise<void> {
    const t = await this.table(db, table);
    this.editable(t);
    const entries = Object.entries(values);
    if (!entries.length) throw new DatabaseError("There is nothing to change.");
    const [r] = await this.write(db, [{ sql: `UPDATE ${quoted(t.name)} SET ${entries.map(([k]) => `${quoted(this.column(t, k))} = ?`).join(", ")} WHERE _rowid_ = CAST(? AS INTEGER)`, params: [...entries.map(([, v]) => toCell(v)), id] }]);
    if (!r.changes) throw new DatabaseError("That row is not there any more.");
  }

  async deleteRows(db: string, table: string, ids: Array<number | string>): Promise<number> {
    const t = await this.table(db, table);
    this.editable(t);
    if (!ids.length) throw new DatabaseError("Say which rows to delete.");
    const [r] = await this.write(db, [{ sql: `DELETE FROM ${quoted(t.name)} WHERE _rowid_ = CAST(? AS INTEGER)`, many: ids.map(i => [i]) }]);
    return r.changes;
  }

  // ── SQL ──

  /** Look something up with SQL. Cannot change anything. The last statement's answer comes back. */
  async query(db: string, sql: string, limit = 200): Promise<QueryResult> {
    const list = checkedSql(sql, READS);
    return lastOf(await this.job(this.path(db), false, list.map(s => ({ sql: s, limit }))));
  }

  /** Change something with SQL: all of the statements, or none of them. */
  async change(db: string, sql: string, limit = 200): Promise<QueryResult> {
    const list = checkedSql(sql, WRITES);
    const results = await this.write(db, list.map(s => ({ sql: s, limit })));
    return { ...lastOf(results), changes: results.reduce((n, r) => n + r.changes, 0) };
  }

  // ── CSV ──

  /**
   * Put a CSV (or tab or semicolon separated) text into a table. A new table gets a column per heading; a column whose
   * every value is a plain number becomes a number column. Into a table that is there, the headings must match.
   */
  async importCsv(db: string, table: string, text: string): Promise<{ rows: number; created: boolean }> {
    const first = text.slice(0, 65536).split(/\r?\n/, 1)[0];
    const count = (d: string): number => first.split(d).length;
    const delim = [",", ";", "\t"].reduce((a, b) => (count(b) > count(a) ? b : a));
    let csv: { header: string[]; rows: string[][] };
    try { csv = parseDelimited(text, delim); } catch (e) { throw new DatabaseError((e as Error).message); }
    if (!csv.header.length || !csv.rows.length) throw new DatabaseError("There are no rows in that file. The first line has to be the column names.");
    if (csv.rows.some(r => r.length > csv.header.length)) throw new DatabaseError("A row in that file has more values than there are column names.");
    const header = csv.header.map((h, i) => h.trim() || `column ${i + 1}`);
    const name = await this.ensure(db);
    const have = (await this.tables(name)).find(t => t.name.toLowerCase() === table.trim().toLowerCase());
    const numeric = header.map((_, i) => csv.rows.every(r => r[i] === "" || isNumber(r[i])) && csv.rows.some(r => r[i] !== ""));
    const steps: Step[] = [];
    if (!have) {
      const whole = header.map((_, i) => csv.rows.every(r => !r[i].includes(".")));
      steps.push({ sql: this.tableSql(table, header.map((h, i) => ({ name: h, type: numeric[i] ? (whole[i] ? "integer" : "number") : "text" }))) });
    }
    const cols = header.map(h => quoted(have ? this.column(have, h) : h));
    steps.push({
      sql: `INSERT INTO ${quoted(have?.name ?? checkedName(table, "table"))} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
      many: csv.rows.map(r => r.map((v, i) => (v === "" ? null : numeric[i] ? Number(v) : v))),
    });
    const results = await this.write(name, steps);
    return { rows: lastOf(results).changes, created: !have };
  }

  async exportCsv(db: string, table: string): Promise<string> {
    const t = await this.table(db, table);
    const [r] = await this.job(this.path(db), false, [{ sql: `SELECT ${t.columns.map((c, i) => `${quoted(c.name)} AS c${i}`).join(", ")} FROM ${quoted(t.name)}` }]);
    return writeDelimited({ header: t.columns.map(c => c.name), rows: r.rows.map(row => row.map(v => (v === null ? "" : String(v)))) });
  }
}

/** Rows as a small text table, for chat and for the AI. Long cells are cut and say so. */
export function textTable(columns: string[], rows: Cell[][], cellChars = 60): string {
  if (!columns.length) return "";
  const show = (v: Cell): string => { const s = v === null ? "" : String(v).replace(/\s+/g, " "); return s.length > cellChars ? `${s.slice(0, cellChars - 1)}…` : s; };
  const lines = [columns, ...rows.map(r => r.map(show))];
  return lines.map(l => l.join(" | ")).join("\n");
}
