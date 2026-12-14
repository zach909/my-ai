/**
 * Kimi's built-in memory: a small amount of context kept INSIDE the model's
 * state, not in the chat it is given (Zach, Dec 12: "remember not from
 * context, but just from how the model is ... like a snapshot").
 *
 * After a chat, the last few exchanges are written as short notes to
 * <model>/memory/memory.txt (plain text: a person can open, read and edit
 * it). Kimi reads those notes once, from blank, and the state it ends in
 * (every layer's running state and attention cache) is kept as a snapshot
 * in <model>/memory/snapshot.txt. Every later chat starts from that state,
 * so the notes are never resent: Kimi carries them the way it carries what
 * it already knows. The snapshot reloads bit-identical across restarts.
 *
 * Off unless NEUROCLAW_KIMI_SNAPSHOT=on, because it changes what Kimi says
 * and has not been measured against a blank start yet.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { KimiLinearModel } from "./kimi-model.js";
import { MemoryZipKimi } from "./zip-translator.js";

/** Most pieces the memory may hold (about 150 to 200 words). NEUROCLAW_KIMI_SNAPSHOT_PIECES changes it. */
export const MEMORY_PIECES = 256;
const NOTE_CHARS = 160;

export function kimiMemoryOn(): boolean { return /^(1|on|true|yes)$/i.test(process.env.NEUROCLAW_KIMI_SNAPSHOT ?? ""); }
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

/** Keeps the newest notes that fit, writes memory.txt, makes and saves the snapshot. */
export function setNotes(kimi: KimiLinearModel, modelDir: string, notes: string[]): { notes: string[]; pieces: number } {
  let keep = notes.slice();
  let ids = idsOf(kimi, keep);
  while (keep.length && ids.length > maxPieces()) { keep = keep.slice(1); ids = idsOf(kimi, keep); }
  const dir = memoryFolder(modelDir);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "memory.txt"), "# What Kimi remembers (kimi-memory.ts). One note a line; edit freely, Kimi rereads it on next start.\n" + keep.map((n) => `- ${n}\n`).join(""));
  kimi.setMemory(ids);
  const snap = kimi.memorySnapshotText();
  if (snap) writeFileSync(path.join(dir, "snapshot.txt"), snap); else rmSync(path.join(dir, "snapshot.txt"), { force: true });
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

/** After a chat: adds a note of what was said and remakes the snapshot. */
export function rememberExchange(kimi: KimiLinearModel, modelDir: string, said: string, replied: string): { notes: string[]; pieces: number } | null {
  if (!kimiMemoryOn()) return null;
  const cut = (s: string) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > NOTE_CHARS ? t.slice(0, NOTE_CHARS - 1) + "…" : t; };
  if (!said.trim()) return null;
  const note = replied.trim() ? `They said: ${cut(said)} | I said: ${cut(replied)}` : `They said: ${cut(said)}`;
  return setNotes(kimi, modelDir, [...readNotes(modelDir), note]);
}

export function forgetMemory(kimi: KimiLinearModel, modelDir: string): void {
  rmSync(memoryFolder(modelDir), { recursive: true, force: true });
  kimi.setMemory([]);
}

function sameIds(a: number[], b: number[]): boolean { return a.length === b.length && a.every((v, i) => v === b[i]); }
