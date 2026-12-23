/**
 * The private library: everything the Store can hold, kept to yourself.
 *
 * The Store has no drafts. Its publish writes the item, commits it and pushes
 * it, so the first save of anything is already public. The owner asked for the
 * step before that: a private version of the same thing (net skills, prompting
 * skills, mods, plugins, apps, binaries, source, files, wiki pages and skill
 * packages), used and changed here, and published only on request.
 *
 *  - Private items live in the person's data folder (private-shelf.ts), outside
 *    the checkout, in the same format and under the same checks as published
 *    ones. Nothing here runs git except publishPrivate().
 *  - Using one does not publish it. "Use here" is the Store's own install (or
 *    apply, for a mod) reading from this shelf instead.
 *  - publishPrivate() is the only way out, goes through the same publish
 *    functions the Store uses, and refuses to run for the agent acting on its
 *    own: publishing is the person's decision.
 */

import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { writeJsonAtomic } from "./atomic-write.js";
import { applyMod, readApplied, appliedChangedFiles, revertMod } from "./mod-apply.js";
import { LIBRARY_KINDS, privateLibraryRoot, privateShelf, type LibraryKind } from "./private-shelf.js";
import { installPromptingSkill, listInstalled, publishPromptingSkill, SKILL_FILE, uninstallPromptingSkill } from "./prompting-skill-store.js";
import { parsePromptingSkill, type PromptingSkill } from "./prompting-skills.js";
import {
  deleteSkillUploadExtraFile, pullSkillUploadPackage, readSkillUpload, readSkillUploadExtraFile, readSkillUploadFile,
  saveSkillUpload, saveSkillUploadAndSync, saveSkillUploadExtraFilesAndSync,
  SKILL_UPLOAD_SLOTS, type SkillUploadFile, type SkillUploadSlot,
} from "./skill-upload-store.js";
import {
  deleteItem, itemDir, listCatalog, publishAndSync, publishItem, readItem, readItemFile, removeItemFile,
  STORE_KIND_LABELS, type StoreFile, type StoreItem,
} from "./store.js";
import { fetchItemFile } from "./store-fetch.js";
import { changedFiles, installItem, readInstalled, uninstallItem } from "./store-install.js";
import type { StoreSyncResult } from "./store-sync.js";
import { isAutonomous } from "./user-context.js";
import { readRemoteBotPage } from "./wiki-remote.js";
import { publishWikiPageAndSync, readWikiPage } from "./wiki-store.js";

export class PrivateLibraryError extends Error {
  /** `code` "exists" means the caller may ask the person and try again with overwrite. */
  constructor(message: string, readonly status = 400, readonly code?: "exists") { super(message); }
}

export const LIBRARY_KIND_LABELS: Record<LibraryKind, string> = { ...STORE_KIND_LABELS, packages: "Skill Packages" };

/** The one file a private wiki page is kept as. */
export const PAGE_FILE = "page.md";
const EXTRA_DIR = "extra-files";
// A leading dot can never be a stored filename (assertSafeFilename), so this cannot collide with one.
const PUBLISHED_MARK = ".published.json";
const WIKI_NAME = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/;

interface PublishedMark {
  at: string;
  digest: string;
  files: string[];
  pushed: boolean;
  reason?: string;
}

export interface PrivateItem extends Omit<StoreItem, "kind" | "publishedAt"> {
  kind: LibraryKind;
  /** The name it is published under: a nested wiki page's real name has slashes. */
  publicName: string;
  createdAt: string;
  /** Null until it has been published from here. */
  published: { at: string; changedSince: boolean; pushed: boolean; reason?: string } | null;
  /** Whether this computer is using it, and whether that copy is older than the private one. Null where there is nothing to use. */
  use: { active: boolean; outdated: boolean } | null;
}

// Wiki names may contain "/" and never "."; item names the reverse. So a nested page's folder is its name with dots.
const toItemName = (kind: string, name: string): string => {
  if (kind !== "wiki") return name;
  if (!WIKI_NAME.test(name.replace(/\./g, "/"))) throw new PrivateLibraryError(`"${name}" is not a valid wiki page name: letters, digits, "-", "_", and "/" for nesting.`);
  return name.replace(/\//g, ".");
};
const toPublicName = (kind: string, name: string): string => (kind === "wiki" ? name.replace(/\./g, "/") : name);

const digestOf = (item: StoreItem): string =>
  createHash("sha256").update(JSON.stringify([item.title, item.description, item.author, item.files.map(f => [f.filename, f.sha256])])).digest("hex");

const markFile = (item: StoreItem): string => path.join(itemDir(item.kind, item.name, privateShelf()), PUBLISHED_MARK);

function readMark(item: StoreItem): PublishedMark | null {
  try { return JSON.parse(readFileSync(markFile(item), "utf8")) as PublishedMark; } catch { return null; }
}

function requireItem(kind: string, name: string): StoreItem {
  const item = readItem(kind, toItemName(kind, name), privateShelf());
  if (!item) throw new PrivateLibraryError(`There is no "${name}" in your private library.`, 404);
  return item;
}

function readFileOf(item: StoreItem, filename: string): Buffer {
  const buf = readItemFile(item.kind, item.name, filename, privateShelf());
  if (!buf) throw new PrivateLibraryError(`"${filename}" is missing from "${item.name}".`, 404);
  return buf;
}

function skillOf(item: StoreItem): PromptingSkill {
  return parsePromptingSkill(JSON.parse(readFileOf(item, SKILL_FILE).toString("utf8")));
}

function useOf(item: StoreItem): PrivateItem["use"] {
  const kind = item.kind as LibraryKind;
  if (kind === "wiki") return null;
  if (kind === "prompting") {
    const installed = listInstalled().find(s => s.name === item.name);
    if (!installed) return { active: false, outdated: false };
    try { return { active: true, outdated: JSON.stringify(installed) !== JSON.stringify(skillOf(item)) }; } catch { return { active: true, outdated: true }; }
  }
  if (kind === "mods") {
    const record = readApplied(item.name);
    return record?.private ? { active: true, outdated: appliedChangedFiles(record, item).length > 0 } : { active: false, outdated: false };
  }
  const record = readInstalled(kind, item.name);
  return record?.private ? { active: true, outdated: changedFiles(record, item).length > 0 } : { active: false, outdated: false };
}

function view(item: StoreItem): PrivateItem {
  const mark = readMark(item);
  const { publishedAt, kind, ...rest } = item;
  return {
    ...rest,
    kind: kind as LibraryKind,
    publicName: toPublicName(kind, item.name),
    createdAt: publishedAt,
    published: mark ? { at: mark.at, changedSince: mark.digest !== digestOf(item), pushed: mark.pushed, reason: mark.reason } : null,
    use: useOf(item),
  };
}

/** Everything in the library, newest first. */
export function listPrivate(): PrivateItem[] {
  return Object.values(listCatalog(privateShelf())).flat().map(view)
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
}

export const getPrivate = (kind: string, name: string): PrivateItem => view(requireItem(kind, name));

export const readPrivateFile = (kind: string, name: string, filename: string): Buffer => readFileOf(requireItem(kind, name), filename);

export interface PrivateSave {
  kind: string;
  name: string;
  title?: string;
  description?: string;
  author?: string;
  files: StoreFile[];
  /** Files to take out of the item. */
  remove?: string[];
  /** Set when this is meant to be a new item, so it cannot silently replace one already here. */
  create?: boolean;
}

/** Create or change a private item. Nothing leaves this computer. */
export function savePrivate(input: PrivateSave): PrivateItem {
  const shelf = privateShelf();
  const kind = input.kind;
  const name = toItemName(kind, input.name);
  const existing = readItem(kind, name, shelf);
  if (existing && input.create) throw new PrivateLibraryError(`You already have "${input.name}" in your private library.`, 409, "exists");
  const remove = [...(input.remove ?? [])];
  let { title, description, author, files } = input;

  if (kind === "prompting") {
    const doc = files.find(f => f.filename === SKILL_FILE);
    if (files.some(f => f.filename !== SKILL_FILE) || remove.length) throw new PrivateLibraryError(`A prompting skill is the single file ${SKILL_FILE}.`);
    if (doc) {
      // The same check publishing makes, now, so it cannot sit here broken until publish day.
      const skill = parsePromptingSkill(JSON.parse(Buffer.from(doc.content, doc.encoding === "base64" ? "base64" : "utf8").toString("utf8")));
      if (skill.name !== name) throw new PrivateLibraryError(`The skill inside is called "${skill.name}", not "${name}".`);
      ({ title, description, author } = skill);
      files = [{ filename: SKILL_FILE, content: `${JSON.stringify(skill, null, 2)}\n` }];
    }
  } else if (kind === "wiki") {
    if (files.some(f => f.filename !== PAGE_FILE) || remove.length) throw new PrivateLibraryError(`A wiki page is the single file ${PAGE_FILE}.`);
    if (files.some(f => !f.content?.trim?.())) throw new PrivateLibraryError("A wiki page needs some content.");
  } else if (kind === "packages") {
    if (!/^[A-Za-z0-9_-]+$/.test(name)) throw new PrivateLibraryError(`"${name}" is not a valid package name: letters, digits, "-" and "_" only.`);
    // A slot holds one file, so a new file in it replaces the old one whatever it was called.
    for (const f of files) {
      const { slot } = slotOf(f.filename);
      if (slot) remove.push(...(existing?.files ?? []).map(x => x.filename).filter(x => x.startsWith(`${slot}/`) && x !== f.filename));
    }
  }

  if (existing && remove.length) {
    const left = existing.files.filter(f => !remove.includes(f.filename)).length + files.length;
    if (left === 0) throw new PrivateLibraryError("That would leave the item with no files. Delete the item instead.");
  }
  if (!existsSync(shelf.root)) mkdirSync(shelf.root, { recursive: true, mode: 0o700 });
  // Other accounts on this computer do not get to read it either.
  try { chmodSync(shelf.root, 0o700); } catch { /* a file system without modes */ }
  publishItem({ kind, name, title, description, author, files }, shelf);
  for (const filename of remove) if (!files.some(f => f.filename === filename)) removeItemFile(kind, name, filename, shelf);
  return getPrivate(kind, name);
}

/** Delete a private item, and stop using it first. What was published from it stays published. */
export function deletePrivate(kind: string, name: string): { deleted: boolean; skipped: string[] } {
  const item = requireItem(kind, name);
  const skipped = useOf(item)?.active ? stopUsing(kind, name).skipped : [];
  return { deleted: deleteItem(item.kind, item.name, privateShelf()), skipped };
}

// ── Using it here ─────────────────────────────────────────────────────────

export interface UseResult {
  /** True when files were installed that the caller should load (see interface/store-activation.ts). */
  activate: boolean;
  missing: string[];
}

/** Use a private item on this computer: install it, or apply it when it is a mod. */
export async function usePrivate(kind: string, name: string): Promise<UseResult> {
  const item = requireItem(kind, name);
  if (item.kind as LibraryKind === "wiki") throw new PrivateLibraryError("A wiki page has nothing to install.");
  if (item.kind === "prompting") {
    installPromptingSkill(skillOf(item));
    return { activate: false, missing: [] };
  }
  if (item.kind === "mods") {
    const { missing } = await applyMod(item.name, { private: true });
    return { activate: false, missing: missing.map(m => m.filename) };
  }
  const { missing } = await installItem(item.kind, item.name, { private: true });
  return { activate: true, missing: missing.map(m => m.filename) };
}

/** Stop using it. The private copy stays. `skipped` lists mod files left alone because they changed since. */
export function stopUsing(kind: string, name: string): { stopped: boolean; skipped: string[] } {
  const item = requireItem(kind, name);
  if (!useOf(item)?.active) return { stopped: false, skipped: [] };
  if (item.kind === "prompting") return { stopped: uninstallPromptingSkill(item.name), skipped: [] };
  if (item.kind === "mods") return { stopped: true, skipped: revertMod(item.name).skipped.map(s => s.filename) };
  return { stopped: uninstallItem(item.kind, item.name), skipped: [] };
}

// ── Publishing ────────────────────────────────────────────────────────────

function slotOf(filename: string): { slot: SkillUploadSlot | null; file: string } {
  const [folder, file, ...rest] = filename.split("/");
  if (!file || rest.length || (folder !== EXTRA_DIR && !(SKILL_UPLOAD_SLOTS as readonly string[]).includes(folder))) {
    throw new PrivateLibraryError(`"${filename}" is not a package file. Use <slot>/<file> with one of: ${[...SKILL_UPLOAD_SLOTS, EXTRA_DIR].join(", ")}.`);
  }
  return { slot: folder === EXTRA_DIR ? null : (folder as SkillUploadSlot), file };
}

async function publishPackage(item: StoreItem, dropped: string[]): Promise<{ sync: StoreSyncResult; left: string[] }> {
  const slots: Partial<Record<SkillUploadSlot, SkillUploadFile>> = {};
  const extras: SkillUploadFile[] = [];
  for (const f of item.files) {
    const buf = readFileOf(item, f.filename);
    const content = buf.toString("utf8");
    // The Uploads store keeps text. Turning a binary into text would publish a broken file and call it done.
    if (!Buffer.from(content, "utf8").equals(buf)) {
      throw new PrivateLibraryError(`"${f.filename}" is not a text file, and skill packages can only be published with text files. Keep it as "Binary Skills" or "Files" instead.`);
    }
    const { slot, file } = slotOf(f.filename);
    if (slot) slots[slot] = { filename: file, content };
    else extras.push({ filename: file, content });
  }
  const left: string[] = [];
  for (const filename of dropped) {
    const { slot, file } = slotOf(filename);
    if (slot) { if (!slots[slot]) left.push(filename); }
    else if (readSkillUpload(item.name)?.extraFiles.some(f => f.filename === file)) deleteSkillUploadExtraFile(item.name, file);
  }
  // One push for the whole package: everything is written first, and the sync takes the package's folder.
  if (Object.keys(slots).length && extras.length) saveSkillUpload(item.name, slots);
  const { sync } = extras.length ? await saveSkillUploadExtraFilesAndSync(item.name, extras) : await saveSkillUploadAndSync(item.name, slots);
  return { sync, left };
}

async function alreadyPublic(item: StoreItem, publicName: string): Promise<boolean> {
  const kind = item.kind as LibraryKind;
  if (kind === "packages") return readSkillUpload(item.name) !== null;
  if (kind !== "wiki") return readItem(kind, item.name) !== null;
  if (readWikiPage(publicName)) return true;
  try { return (await readRemoteBotPage(publicName)) !== null; } catch { return false; }
}

export interface PublishPrivateResult {
  item: PrivateItem;
  sync: StoreSyncResult;
  /** Files removed here that are still part of the published item. */
  stillPublished: string[];
}

/**
 * Publish a private item: from now on it is in the Store for everyone. The
 * private copy stays, and publishing it again later sends the changes,
 * including files taken out since.
 */
export async function publishPrivate(kind: string, name: string, opts: { overwrite?: boolean } = {}): Promise<PublishPrivateResult> {
  if (isAutonomous()) throw new PrivateLibraryError("Only the person can publish something from the private library.", 403);
  const item = requireItem(kind, name);
  const publicName = toPublicName(item.kind, item.name);
  const mark = readMark(item);
  if (!mark && !opts.overwrite && await alreadyPublic(item, publicName)) {
    throw new PrivateLibraryError(`The Store already has a ${LIBRARY_KIND_LABELS[item.kind as LibraryKind]} item called "${publicName}".`, 409, "exists");
  }
  const dropped = (mark?.files ?? []).filter(f => !item.files.some(x => x.filename === f));
  let sync: StoreSyncResult;
  let stillPublished: string[] = [];

  switch (item.kind as LibraryKind) {
    case "prompting":
      ({ sync } = await publishPromptingSkill(skillOf(item)));
      break;
    case "wiki":
      ({ sync } = await publishWikiPageAndSync(publicName, item.title, readFileOf(item, PAGE_FILE).toString("utf8")));
      break;
    case "packages": {
      const done = await publishPackage(item, dropped);
      sync = done.sync;
      stillPublished = done.left;
      break;
    }
    default: {
      const files = item.files.map(f => ({ filename: f.filename, content: readFileOf(item, f.filename).toString("base64"), encoding: "base64" as const }));
      for (const filename of dropped) removeItemFile(item.kind, item.name, filename);
      ({ sync } = await publishAndSync({ kind: item.kind, name: item.name, title: item.title, description: item.description, author: item.author, files }));
    }
  }

  const next: PublishedMark = {
    at: new Date().toISOString(), digest: digestOf(item), files: [...item.files.map(f => f.filename), ...stillPublished],
    pushed: sync.pushed, ...(sync.pushed ? {} : { reason: sync.reason }),
  };
  writeJsonAtomic(markFile(item), next);
  return { item: getPrivate(kind, name), sync, stillPublished };
}

// ── Starting from something public ────────────────────────────────────────

/** Keep a private copy of a published item, to change without touching the published one. */
export async function copyToPrivate(kind: string, name: string): Promise<PrivateItem> {
  const notThere = (): never => { throw new PrivateLibraryError(`The Store has no "${name}" there.`, 404); };
  if (kind === "wiki") {
    const page = readWikiPage(name) ?? await readRemoteBotPage(name).catch(() => null) ?? notThere();
    return savePrivate({ kind, name, title: page.title || name, description: page.description, files: [{ filename: PAGE_FILE, content: page.content }], create: true });
  }
  if (kind === "packages") {
    const read = (): StoreFile[] | null => {
      const pkg = readSkillUpload(name) ?? notThere();
      const out: StoreFile[] = [];
      for (const slot of SKILL_UPLOAD_SLOTS) {
        if (!pkg.slots[slot]) continue;
        const f = readSkillUploadFile(name, slot);
        if (!f) return null;
        out.push({ filename: `${slot}/${f.filename}`, content: f.content });
      }
      for (const e of pkg.extraFiles) {
        const f = readSkillUploadExtraFile(name, e.filename);
        if (!f) return null;
        out.push({ filename: `${EXTRA_DIR}/${f.filename}`, content: f.content });
      }
      return out;
    };
    let files = read();
    if (!files) { await pullSkillUploadPackage(name); files = read(); }
    if (!files) throw new PrivateLibraryError(`Could not download all of "${name}".`, 502);
    return savePrivate({ kind, name, files, create: true });
  }
  const item = readItem(kind, name) ?? notThere();
  if (readItem(kind, name, privateShelf())) throw new PrivateLibraryError(`You already have "${name}" in your private library.`, 409, "exists");
  const files: StoreFile[] = [];
  for (const f of item.files) {
    const buf = readItemFile(kind, name, f.filename) ?? (await fetchItemFile(kind, name, f.filename)).buf;
    files.push({ filename: f.filename, content: buf.toString("base64"), encoding: "base64" });
  }
  return savePrivate({ kind, name, title: item.title, description: item.description, author: item.author, files, create: true });
}

export { LIBRARY_KINDS, privateLibraryRoot };
export type { LibraryKind };
