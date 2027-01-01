/**
 * Where the Studio keeps its pieces: writing, sheets, slides, boards, 3D models, calendars, tasks and forms
 * (docs/STUDIO.md). One JSON file each in `<data>/studio/`, so they stay on this computer and each person has their own.
 * What a piece is, and how it is calculated, is in studio-core.ts.
 *
 * Every change keeps the version before it (`.undo/<id>.json`), whoever made it. A deleted piece waits in `.deleted/`.
 */
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { dataFile } from "./user-context.js";
import { studioCore, type StudioKind, type StudioPiece } from "./studio-core.js";

export const S = studioCore();
/** Something the person (or the model) can put right; its message is for them. */
export class StudioError extends Error { constructor(message: string, readonly current?: StudioPiece) { super(message); } }
export interface StudioMeta { id: string; kind: StudioKind; name: string; rev: number; at: number; by: string }

const ID = /^[a-z0-9]{12}$/;
const MAX_PIECES = 2000;
const MAX_UNDO = 60;
const MAX_UNDO_BYTES = 8 * 1024 * 1024;
/** Saves this close together by the same one are one step back, for so long at most. */
const ONE_STEP_MS = 1500;
const STEP_MAX_MS = 8000;
interface Version { name: string; data: unknown; at: number; by: string; /** When it was put here. */ kept?: number }
interface Trail { undo: Version[]; redo: Version[] }

export const isKind = (k: unknown): k is StudioKind => typeof k === "string" && Object.prototype.hasOwnProperty.call(S.KINDS, k);
/** The kind a word means: "3d", "document", "spreadsheet". */
export function kindOf(word: string): StudioKind | null {
  const w = word.toLowerCase().trim();
  if (isKind(w)) return w;
  const same: Record<string, StudioKind> = { document: "doc", writing: "doc", text: "doc", letter: "doc", note: "doc", spreadsheet: "sheet", table: "sheet", slide: "slides", presentation: "slides", deck: "slides", drawing: "board", whiteboard: "board", "3d": "model", "3d model": "model", task: "tasks", plan: "tasks", "to-do": "tasks", todo: "tasks", survey: "form" };
  return Object.prototype.hasOwnProperty.call(same, w) ? same[w] : null;
}

export class Studio {
  constructor(private readonly dir = dataFile("studio")) {}

  private file(id: string, sub = ""): string {
    if (!ID.test(id)) throw new StudioError("There is no piece like that.");
    return path.join(this.dir, sub, `${id}.json`);
  }
  private put(file: string, value: unknown): void {
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const temp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
    writeFileSync(temp, JSON.stringify(value), { mode: 0o600 });
    renameSync(temp, file);
  }
  private read(file: string): StudioPiece | null {
    try {
      const p = JSON.parse(readFileSync(file, "utf8")) as StudioPiece;
      return isKind(p.kind) ? { ...p, id: path.basename(file, ".json"), data: S.clean(p.kind, p.data) } : null;
    } catch { return null; }
  }
  private ids(sub = ""): string[] {
    try { return readdirSync(path.join(this.dir, sub)).filter(f => f.endsWith(".json") && ID.test(f.slice(0, -5))).map(f => f.slice(0, -5)); } catch { return []; }
  }

  /** Read again only when the file changed: the page asks for the list every few seconds. */
  private static seen = new Map<string, { at: number; size: number; meta: StudioMeta }>();
  private metas(sub = ""): StudioMeta[] {
    const out: StudioMeta[] = [];
    for (const id of this.ids(sub)) {
      const file = this.file(id, sub);
      try {
        const st = statSync(file), had = Studio.seen.get(file);
        if (had && had.at === st.mtimeMs && had.size === st.size) { out.push(had.meta); continue; }
        const p = this.read(file);
        if (!p) continue;
        const meta = { id, kind: p.kind, name: p.name, rev: p.rev, at: p.at, by: p.by };
        if (Studio.seen.size > 5000) Studio.seen.clear();
        Studio.seen.set(file, { at: st.mtimeMs, size: st.size, meta });
        out.push(meta);
      } catch { /* gone in between */ }
    }
    return out.sort((a, b) => b.at - a.at);
  }
  list(): StudioMeta[] { return this.metas(); }
  deleted(): StudioMeta[] { return this.metas(".deleted").slice(0, 50); }

  get(id: string): StudioPiece {
    const p = ID.test(id) ? this.read(this.file(id)) : null;
    if (!p) throw new StudioError("That piece is not there any more.");
    return p;
  }
  named(name: string): StudioPiece | null {
    const want = name.trim().toLowerCase(), m = this.list().find(x => x.name.toLowerCase() === want);
    return m ? this.read(this.file(m.id)) : null;
  }
  /** By name, and a clear word when there is none. */
  need(name: string): StudioPiece {
    const p = this.named(name);
    if (p) return p;
    const all = this.list().slice(0, 12).map(x => x.name);
    throw new StudioError(`There is no piece called "${name.trim()}".${all.length ? ` There is: ${all.join(", ")}.` : " There are none yet."}`);
  }
  /** Formulas and links, worked out from the pieces as they are now. */
  calc(): ReturnType<typeof S.calc> {
    const had = new Map<string, StudioPiece | null>();
    return S.calc(name => { const k = name.toLowerCase(); if (!had.has(k)) had.set(k, this.named(k)); return had.get(k) ?? null; });
  }

  private freeName(wanted: string, kind: StudioKind, except = ""): string {
    const base = S.nameOk(wanted) || S.KINDS[kind].name, taken = new Set(this.list().filter(m => m.id !== except).map(m => m.name.toLowerCase()));
    if (!taken.has(base.toLowerCase())) return base;
    for (let i = 2; ; i++) { const n = `${base.slice(0, 54)} ${i}`; if (!taken.has(n.toLowerCase())) return n; }
  }
  make(kind: StudioKind, name = "", data?: unknown, by = "you"): StudioPiece {
    if (!isKind(kind)) throw new StudioError(`A piece is one of: ${Object.keys(S.KINDS).join(", ")}.`);
    if (this.ids().length >= MAX_PIECES) throw new StudioError("The Studio is full. Delete something first.");
    const p: StudioPiece = { id: randomBytes(6).toString("hex"), kind, name: this.freeName(name, kind), data: data === undefined ? S.blank(kind) : S.clean(kind, data), rev: 1, at: Date.now(), by };
    this.put(this.file(p.id), p);
    return p;
  }

  private trail(id: string): Trail { try { return JSON.parse(readFileSync(this.file(id, ".undo"), "utf8")) as Trail; } catch { return { undo: [], redo: [] }; } }
  private keep(id: string, t: Trail): void {
    t.undo = t.undo.slice(-MAX_UNDO); t.redo = t.redo.slice(-MAX_UNDO);
    while (t.undo.length > 1 && JSON.stringify(t).length > MAX_UNDO_BYTES) t.undo.splice(0, Math.ceil(t.undo.length / 4));
    this.put(this.file(id, ".undo"), t);
  }
  /** `rev` is the version the change was made to. When someone else was faster the change is refused, never laid over theirs. */
  save(id: string, data: unknown, o: { rev?: number; by?: string } = {}): StudioPiece {
    const was = this.get(id), by = o.by ?? "you";
    if (o.rev !== undefined && o.rev !== was.rev) throw new StudioError("It was changed somewhere else in the meantime.", was);
    const next = S.clean(was.kind, data);
    if (JSON.stringify(next) === JSON.stringify(was.data)) return was;
    return this.write(was, { ...was, data: next, by });
  }
  private write(was: StudioPiece, next: StudioPiece): StudioPiece {
    const t = this.trail(was.id), last = t.undo[t.undo.length - 1];
    if (!(last && Date.now() - (last.kept ?? 0) < STEP_MAX_MS && !t.redo.length && was.by === next.by && was.name === next.name && Date.now() - was.at < ONE_STEP_MS)) t.undo.push({ name: was.name, data: was.data, at: was.at, by: was.by, kept: Date.now() });
    t.redo = [];
    this.keep(was.id, t);
    const p = { ...next, rev: was.rev + 1, at: Date.now() };
    this.put(this.file(p.id), p);
    return p;
  }
  /** A new name. Everything that used the old one goes along. */
  rename(id: string, name: string, by = "you"): StudioPiece {
    const was = this.get(id);
    if (!S.nameOk(name)) throw new StudioError("Give it a name.");
    const to = this.freeName(name, was.kind, id);
    if (to === was.name) return was;
    const p = this.write(was, { ...was, name: to, by });
    this.follow(was.name, to, by);
    return p;
  }
  private follow(from: string, to: string, by: string): void {
    for (const m of this.list()) {
      const other = this.get(m.id), data = S.relink(other.data, from, to);
      if (JSON.stringify(data) !== JSON.stringify(other.data)) this.write(other, { ...other, data: S.clean(other.kind, data), by });
    }
  }
  /** Rows or columns in or out of a sheet. Every formula and link that points into it, in any piece, goes along. */
  shift(id: string, axis: "row" | "col", at: number, n: number, by = "you"): StudioPiece {
    const was = this.get(id);
    if (was.kind !== "sheet" || !Number.isInteger(at) || at < 0 || !Number.isInteger(n) || !n || Math.abs(n) > 100) throw new StudioError("That cannot be moved.");
    const p = this.write(was, { ...was, data: S.shift(was.data, was.name, axis, at, n), by });
    const go = (v: unknown): unknown => typeof v === "string" ? (v[0] === "=" ? S.shifted(v, was.name, false, axis, at, n) : v.replace(/\{\{[^{}\n]{1,300}\}\}/g, m => S.shifted(m, was.name, false, axis, at, n))) : Array.isArray(v) ? v.map(go) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, go(x)])) : v;
    for (const m of this.list()) {
      if (m.id === id) continue;
      const other = this.get(m.id), data = S.clean(other.kind, go(other.data));
      if (JSON.stringify(data) !== JSON.stringify(other.data)) this.write(other, { ...other, data, by });
    }
    return p;
  }
  copy(id: string): StudioPiece { const p = this.get(id); return this.make(p.kind, p.name, p.data); }
  remove(id: string): void {
    this.get(id);
    mkdirSync(path.join(this.dir, ".deleted"), { recursive: true, mode: 0o700 });
    renameSync(this.file(id), this.file(id, ".deleted"));
  }
  restore(id: string): StudioPiece {
    const p = ID.test(id) ? this.read(this.file(id, ".deleted")) : null;
    if (!p) throw new StudioError("That piece is not there any more.");
    const back = { ...p, name: this.freeName(p.name, p.kind), at: Date.now() };
    this.put(this.file(id), back);
    rmSync(this.file(id, ".deleted"), { force: true });
    return back;
  }
  canUndo(id: string): { undo: boolean; redo: boolean } { const t = this.trail(id); return { undo: t.undo.length > 0, redo: t.redo.length > 0 }; }
  private step(id: string, from: "undo" | "redo", to: "undo" | "redo"): StudioPiece {
    const p = this.get(id), t = this.trail(id), v = t[from].pop();
    if (!v) throw new StudioError(from === "undo" ? "There is nothing to take back." : "There is nothing to put back.");
    t[to].push({ name: p.name, data: p.data, at: p.at, by: p.by });
    this.keep(id, t);
    const name = this.freeName(v.name, p.kind, id);
    const next = { ...p, name, data: S.clean(p.kind, v.data), rev: p.rev + 1, at: Date.now(), by: v.by };
    this.put(this.file(id), next);
    if (name !== p.name) this.follow(p.name, name, "you");
    return next;
  }
  undo(id: string): StudioPiece { return this.step(id, "undo", "redo"); }
  redo(id: string): StudioPiece { return this.step(id, "redo", "undo"); }

  // ── by name and in words: the chat commands and the AI's tool ──
  /** Makes a piece from text. Says which lines it could not read. */
  fromWords(kind: StudioKind, name: string, text: string, by: string): { piece: StudioPiece; skipped: string[] } {
    const got = text.trim() ? S.fromText(kind, text) : { data: undefined, skipped: [] };
    if (got.data && got.skipped.length && !S.toText(kind, got.data).trim()) throw new StudioError(unread(kind, got.skipped));
    return { piece: this.make(kind, name, got.data, by), skipped: got.skipped };
  }
  replace(name: string, text: string, by: string): { piece: StudioPiece; skipped: string[] } {
    const p = this.need(name), got = S.fromText(p.kind, text);
    if (got.skipped.length && !S.toText(p.kind, got.data).trim()) throw new StudioError(unread(p.kind, got.skipped));
    // Writing a sheet or a form again should not lose its chart or the answers it has.
    if (p.kind === "sheet" && p.data.chart && !got.data.chart) got.data.chart = p.data.chart;
    if (p.kind === "form" && !got.data.answers.length) got.data.answers = p.data.answers;
    return { piece: this.save(p.id, got.data, { by }), skipped: got.skipped };
  }
  add(name: string, text: string, by: string): { piece: StudioPiece; skipped: string[] } {
    const p = this.need(name), got = S.add(p.kind, p.data, text);
    if (!got.added) throw new StudioError(got.skipped.length ? unread(p.kind, got.skipped) : "There is nothing to add.");
    return { piece: this.save(p.id, got.data, { by }), skipped: got.skipped };
  }
  /** One cell of a sheet: "B4". */
  set(name: string, cell: string, value: string, by: string): { piece: StudioPiece; shows: string } {
    const p = this.need(name), at = S.cellAt(cell);
    if (p.kind !== "sheet") throw new StudioError(`${p.name} is not a sheet, so it has no cells.`);
    if (!at) throw new StudioError(`A cell is a letter and a number, like B4. The last one is ${S.refOf(S.MAX.cols - 1, S.MAX.rows - 1)}.`);
    const ref = S.refOf(at.c, at.r), piece = this.save(p.id, { ...p.data, cells: { ...p.data.cells, [ref]: value } }, { by }), c = this.calc();
    return { piece, shows: c.show(c.cell(piece, ref)) };
  }
  readOut(p: StudioPiece): string { return S.readOut(p, this.calc()); }
}
const unread = (kind: StudioKind, lines: string[]): string => `Could not read: ${lines.slice(0, 3).map(l => `"${l.slice(0, 80)}"`).join(", ")}. ${S.KINDS[kind].name}: ${S.KINDS[kind].format}`;
/** " (2 lines could not be read: ...)", or nothing. */
export const skippedNote = (lines: string[]): string => (lines.length ? ` ${lines.length} ${lines.length === 1 ? "line" : "lines"} could not be read and ${lines.length === 1 ? "is" : "are"} not in it: ${lines.slice(0, 3).map(l => `"${l.slice(0, 80)}"`).join(", ")}.` : "");
