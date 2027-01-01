/**
 * Kimi's built-in memory: a small amount of context kept INSIDE the model's
 * state, not in the chat it is given (Zach, Dec 12: "remember not from
 * context, but just from how the model is ... like a snapshot").
 *
 * After a reply, the exchange is written as a short note to
 * <model>/memory/memory.txt (plain text: a person can open, read and edit
 * it). When the app starts, Kimi reads those notes once, from blank, and the state it ends in
 * (every layer's running state and attention cache) is kept as a snapshot
 * in <model>/memory/snapshot.txt. Every later chat starts from that state,
 * so the notes are never resent: Kimi carries them the way it carries what
 * it already knows. The snapshot reloads bit-identical across restarts.
 *
 * On by default (Zach, 2027-01-01: "Make on"); NEUROCLAW_KIMI_SNAPSHOT=off
 * starts every chat from blank. Only what a person typed in their own chat
 * is noted (brain-worker.ts rememberAfterChat): the app's own questions to
 * Kimi (Ideas, the hive's tools, naming a chat) and incognito chats are not.
 *
 * Real Moonlight 16B, 4 cloud cores, 8 messages (2027-01-01): in a new chat it
 * knew who was visiting and what the sister cannot eat (off: did not know, and
 * made up a gluten intolerance); two plain questions stayed right. Reading
 * the notes again after every reply made "hi" take 40 seconds (7 with it off)
 * and lost the conversation Kimi guesses the next message from, so they are
 * read when the app starts (Zach, 2027-01-01): a new note counts from then on.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { KimiLinearModel } from "./kimi-model.js";
import { MemoryZipKimi } from "./zip-translator.js";

/** Most pieces the memory may hold (about 150 to 200 words). NEUROCLAW_KIMI_SNAPSHOT_PIECES changes it. */
export const MEMORY_PIECES = 256;
const NOTE_CHARS = 160;

export function kimiMemoryOn(): boolean { return !/^(0|off|false|no)$/i.test((process.env.NEUROCLAW_KIMI_SNAPSHOT ?? "").trim()); }
export function memoryFolder(modelDir: string): string { return path.join(modelDir, "memory"); }
function maxPieces(): number { return Math.max(16, Number(process.env.NEUROCLAW_KIMI_SNAPSHOT_PIECES) || MEMORY_PIECES); }

/** The notes as Kimi reads them: one system turn of its own chat format, before every chat. */
export function memoryText(notes: string[]): string {
  return `<|im_system|>memory<|im_middle|>What I remember from earlier talks with this person:\n${notes.map((n) => `- ${n}`).join("\n")}<|im_end|>`;
}

export function readNotes(modelDir: string): string[] {
  const f = path.join(memoryFolder(modelDir), "memory.txt");
  if (!existsSync(f)) return [];
  return readFileSync(f, "utf8").split("\n").map((l) => l.replace(/^-\s*/, "").trim()).filter((l) => l && !l.startsWith("#"));
}

function idsOf(kimi: KimiLinearModel, notes: string[]): number[] {
  return notes.length ? new MemoryZipKimi(kimi).ids(memoryText(notes)) : [];
}

/** Keeps the newest notes that fit and writes memory.txt. Kimi itself reads nothing here. */
function writeNotes(kimi: KimiLinearModel, modelDir: string, notes: string[]): { notes: string[]; ids: number[] } {
  let keep = notes.slice();
  let ids = idsOf(kimi, keep);
  while (keep.length && ids.length > maxPieces()) { keep = keep.slice(1); ids = idsOf(kimi, keep); }
  const dir = memoryFolder(modelDir);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "memory.txt"), "# What Kimi remembers (kimi-memory.ts). One note a line; edit freely, Kimi rereads it on next start.\n" + keep.map((n) => `- ${n}\n`).join(""));
  return { notes: keep, ids };
}

/** Writes the notes, has Kimi read them, and saves the snapshot. */
export function setNotes(kimi: KimiLinearModel, modelDir: string, notes: string[]): { notes: string[]; pieces: number } {
  const { notes: keep, ids } = writeNotes(kimi, modelDir, notes);
  const file = path.join(memoryFolder(modelDir), "snapshot.txt");
  kimi.setMemory(ids);
  const snap = kimi.memorySnapshotText();
  if (snap) writeFileSync(file, snap); else rmSync(file, { force: true });
  return { notes: keep, pieces: ids.length };
}

/**
 * At model load: puts Kimi back in its remembered state. Uses the saved
 * snapshot when it still matches memory.txt and this model, else reads the
 * notes again and saves a fresh snapshot. Returns the pieces remembered.
 */
export function openKimiMemory(kimi: KimiLinearModel, modelDir: string): number {
  if (!kimiMemoryOn()) return 0;
  const notes = readNotes(modelDir);
  if (!notes.length) { kimi.setMemory([]); return 0; }
  const want = idsOf(kimi, notes);
  const snapFile = path.join(memoryFolder(modelDir), "snapshot.txt");
  if (existsSync(snapFile) && kimi.loadMemorySnapshot(readFileSync(snapFile, "utf8")) && sameIds(kimi.memoryIds, want)) return want.length;
  return setNotes(kimi, modelDir, notes).pieces;
}

/** After a reply: adds a note of what was said. Kimi reads it when the app next starts (openKimiMemory). */
export function rememberExchange(kimi: KimiLinearModel, modelDir: string, said: string, replied: string): { notes: string[]; pieces: number } | null {
  if (!kimiMemoryOn()) return null;
  const cut = (s: string) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > NOTE_CHARS ? t.slice(0, NOTE_CHARS - 1) + "…" : t; };
  if (!said.trim()) return null;
  const note = replied.trim() ? `They said: ${cut(said)} | I said: ${cut(replied)}` : `They said: ${cut(said)}`;
  const r = writeNotes(kimi, modelDir, [...readNotes(modelDir), note]);
  return { notes: r.notes, pieces: r.ids.length };
}

export function forgetMemory(kimi: KimiLinearModel, modelDir: string): void {
  rmSync(memoryFolder(modelDir), { recursive: true, force: true });
  kimi.setMemory([]);
}

function sameIds(a: number[], b: number[]): boolean { return a.length === b.length && a.every((v, i) => v === b[i]); }
