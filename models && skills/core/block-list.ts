/**
 * People this person has blocked.
 *
 * NeuroClaw can carry messages between people (plugins/messaging.ts). A
 * blocked person's messages are dropped before they are kept or shown, and
 * nothing is sent to them, until the person unblocks them in Settings > Safety.
 * The other side is never told. The list lives in `blocked-people.json` in the
 * config folder, on this computer only.
 *
 * Names are compared trimmed and case-folded, so "Sam", " sam " and "SAM" are
 * the same person; the list keeps the spelling it was first given.
 */
import { existsSync, readFileSync } from "node:fs";
import { configFile } from "../../interface/platform/app-paths.js";
import { writeJsonAtomic } from "./atomic-write.js";

export interface BlockedPerson {
  name: string;
  /** When they were blocked (ms since 1970). */
  at: number;
  /** Optional note the person wrote for themselves ("spam", "harassment"). */
  reason?: string;
}

export const MAX_BLOCKED = 5000;
const MAX_NAME = 100;
const MAX_REASON = 200;

export class BlockError extends Error {
  status = 400;
  constructor(message: string) {
    super(message);
    this.name = "BlockError";
  }
}

export function blockFile(): { write: string; read: string } {
  return configFile("blocked-people.json", process.env.NEUROCLAW_BLOCK_FILE);
}

export const sameName = (name: string): string => name.trim().normalize("NFKC").toLowerCase();

export function loadBlocked(file = blockFile().read): BlockedPerson[] {
  try {
    if (!existsSync(file)) return [];
    const data = JSON.parse(readFileSync(file, "utf8"));
    const list: unknown[] = Array.isArray(data?.blocked) ? data.blocked : [];
    return list
      .filter((p): p is BlockedPerson => !!p && typeof (p as BlockedPerson).name === "string" && !!(p as BlockedPerson).name.trim())
      .map((p) => ({ name: p.name.trim().slice(0, MAX_NAME), at: Number(p.at) || 0, ...(typeof p.reason === "string" && p.reason ? { reason: p.reason.slice(0, MAX_REASON) } : {}) }));
  } catch {
    // A broken file must not unblock anyone silently: keep it, report nothing blocked here,
    // and let the next save fail loudly rather than overwrite it (see saveBlocked).
    return [];
  }
}

export function isBlocked(name: string, list: BlockedPerson[] = loadBlocked()): boolean {
  if (typeof name !== "string" || !name.trim()) return false;
  const key = sameName(name);
  return list.some((p) => sameName(p.name) === key);
}

function saveBlocked(list: BlockedPerson[], file: string): void {
  if (existsSync(file)) {
    try { JSON.parse(readFileSync(file, "utf8")); }
    catch { throw new BlockError(`${file} is damaged; fix or remove it before changing who is blocked, so nobody is unblocked by accident.`); }
  }
  writeJsonAtomic(file, { blocked: list });
}

export function blockPerson(name: unknown, reason?: unknown, file = blockFile().write): BlockedPerson[] {
  if (typeof name !== "string" || !name.trim()) throw new BlockError("Say who to block.");
  if (name.trim().length > MAX_NAME) throw new BlockError(`A name is at most ${MAX_NAME} characters.`);
  const list = loadBlocked(file);
  if (isBlocked(name, list)) return list;
  if (list.length >= MAX_BLOCKED) throw new BlockError(`The block list is full (${MAX_BLOCKED}).`);
  const next = [...list, { name: name.trim(), at: Date.now(), ...(typeof reason === "string" && reason.trim() ? { reason: reason.trim().slice(0, MAX_REASON) } : {}) }];
  saveBlocked(next, file);
  return next;
}

export function unblockPerson(name: unknown, file = blockFile().write): BlockedPerson[] {
  if (typeof name !== "string" || !name.trim()) throw new BlockError("Say who to unblock.");
  const key = sameName(name);
  const list = loadBlocked(file);
  const next = list.filter((p) => sameName(p.name) !== key);
  if (next.length !== list.length) saveBlocked(next, file);
  return next;
}
