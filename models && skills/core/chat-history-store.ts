/**
 * Chat History Store — persists AI Chat and Chat Group threads to disk so a
 * new conversation can be matched against past ones ("this looks like your
 * earlier chat about X — continue there?").
 *
 * Deliberately not RAM-only: unlike the chat-groups access password (which
 * only ever needs to live for one tab's session), a similarity match is
 * useless if history vanishes on reload. Incognito mode (the caller simply
 * not calling save()/search() for that session) is how a RAM-only
 * conversation opts back out -- this store itself always persists whatever
 * it's given.
 *
 * Layout on disk: `<rootDir>/<threadId>.json`, one file per thread. Follows
 * extension_system/store.ts's id-sanitization convention (single path
 * segment only, no traversal).
 */

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync, readdirSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { ChatOrganizer, type ChatGroupRecord } from "./chat-organizer.js";
import { cleanPeople, type ChatPeople } from "./people-chat.js";
import { hideLine, hideTyped } from "./password-detector.js";

export type ChatSource = "chat" | "chat-group";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  /**
   * What the chat window keeps beside the words (reactions, a quoted reply, read receipts, the answer's details).
   * Opaque here: stored and handed back, never read. Absent on everything the terminal writes.
   */
  meta?: Record<string, unknown>;
}

/** A locked chat's title and messages, sealed with AES-256-GCM under a key made from the chat lock code. */
export interface SealedBox {
  salt: string;
  iv: string;
  tag: string;
  data: string;
}

/** Why a locked or hidden chat was refused: no code set yet, a wrong code, or too many wrong codes in a row. */
export class ChatLockError extends Error {
  constructor(message: string, readonly status: 401 | 403 | 409 | 423 = 403) { super(message); }
}

/** Something a chat cannot do as it is now (merging with a hidden one, an empty name). The message says why. */
export class ChatRuleError extends Error {}

/** The one generic chat: everything a chat can be is a property of it, never a different kind of chat. */
export interface ChatSummary {
  id: string;
  title: string;
  updatedAt: number;
  createdAt: number;
  pinned: boolean;
  hidden: boolean;
  locked: boolean;
  /** The icon its owner picked (interface/chat-icons.ts), or null: the page then picks one from the title. Always null when locked. */
  icon: string | null;
  /** The group the AI filed it into (keyword filing, named by the agent), or null. Hidden and locked chats have none. */
  group: { id: string; name: string } | null;
  /** How many people are in it, when somebody was added (people-chat.ts), or 0. Always 0 when locked. */
  people: number;
  /** The chats that were merged into it. Always empty when locked. */
  merged: Array<{ id: string; title: string }>;
  /** Earlier ids of this chat, from before more was merged into it. */
  was: string[];
}

export interface ChatThread {
  id: string;
  source: ChatSource;
  /** The start of the first user message, until the AI or a person names the chat (`namedBy`). */
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
  /** Kept out of Chat History's normal recency sort/eviction and surfaced on its own "Pinned Chats" nav entry. Absent (not `false`) on every thread written before pinning existed -- callers treat that the same as `false`. */
  pinned?: boolean;
  /**
   * Left out of the chat list, of search, of the AI's groups and of everything the agent reads (listThreads()).
   * Shown again with "Show hidden chats", which asks for the chat lock code once one is set.
   */
  hidden?: boolean;
  /**
   * The title and messages are encrypted on disk (`sealed`); the file itself holds `messages: []` and the title
   * "Locked chat". Opening it needs the chat lock code. Nothing about it reaches the AI's groups or memory.
   */
  locked?: boolean;
  sealed?: SealedBox;
  /** The icon its owner picked. Absent when none was. A locked chat keeps it inside `sealed`, since it hints at the topic. */
  icon?: string;
  /**
   * Who is in the chat, when its owner writes for several people in it (people-chat.ts). Its lines may be made up, so
   * nothing of it is grouped or read as something its owner or the AI said (listThreads()).
   */
  people?: ChatPeople;
  /** Who gave the chat its title. Absent: it is the start of the first message. A person's is never replaced by the AI's. */
  namedBy?: "person" | "ai";
  /** How many messages it had when the AI was last asked to name it (chat-tidy.ts). */
  nameAskedAt?: number;
  /**
   * The chats merged into this one, each exactly as it was, so the merge can be taken apart. Their messages are also
   * in `messages`, each marked with the chat it came from (`meta.mergedFrom`). Inside `sealed` when locked.
   */
  merged?: ChatThread[];
  /** Ids this merged chat had before more was merged into it, so a page still showing one finds it (each merge makes a new id). */
  was?: string[];
  /** Taken out of a merge by its owner: the AI never merges it by itself again. */
  keepApart?: boolean;
}

export interface ChatMatch {
  thread: ChatThread;
  score: number;
  /** The stored message that scored highest against the query, for display. */
  snippet: string;
}

const TITLE_MAX = 80;
const LOCKED_TITLE = "Locked chat";
/** The chat lock code's check value. Not ".json": listThreads() reads every *.json here as a chat. */
const LOCK_FILE = ".chat-lock";
const CODE_MIN = 4;
/** Which pairs of chats the AI said are not one chat, and how many messages they had then. Ids and numbers only. */
const MERGE_ASKED_FILE = ".chat-merge-asked";
const MERGE_ASKED_MAX = 5000;
/** The most messages a chat keeps (cleanMessages), so also the most a merge may come to. */
const MESSAGES_MAX = 5000;
/** What a locked chat's sealed box holds. */
interface SealedChat { title: string; messages: ChatMessage[]; icon?: string; people?: ChatPeople; merged?: ChatThread[] }
/** scrypt cost: about 16 MB and a few tens of milliseconds a try, so guessing a short code is slow. */
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
/** After this many wrong codes in a row, every try waits LOCKOUT_MS. */
const WRONG_LIMIT = 5;
const LOCKOUT_MS = 30_000;

function deriveKey(code: string, salt: Buffer): Buffer {
  return scryptSync(code.normalize("NFKC"), salt, 32, SCRYPT);
}

function seal(code: string, plain: unknown): SealedBox {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(code, salt), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(plain), "utf8"), cipher.final()]);
  return { salt: salt.toString("base64"), iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") };
}

function unseal<T>(code: string, box: SealedBox): T {
  const decipher = createDecipheriv("aes-256-gcm", deriveKey(code, Buffer.from(box.salt, "base64")), Buffer.from(box.iv, "base64"));
  decipher.setAuthTag(Buffer.from(box.tag, "base64"));
  const plain = Buffer.concat([decipher.update(Buffer.from(box.data, "base64")), decipher.final()]);
  return JSON.parse(plain.toString("utf8")) as T;
}

/** Only role/content/timestamp/meta survive, so a page can never write anything else into a chat file. */
function cleanMessages(list: unknown): ChatMessage[] {
  if (!Array.isArray(list)) return [];
  const out: ChatMessage[] = [];
  for (const m of list.slice(0, MESSAGES_MAX)) {
    if (!m || typeof m !== "object") continue;
    const r = m as Record<string, unknown>;
    if ((r.role !== "user" && r.role !== "assistant") || typeof r.content !== "string") continue;
    const msg: ChatMessage = { role: r.role, content: r.content.slice(0, 200_000), timestamp: typeof r.timestamp === "number" ? r.timestamp : Date.now() };
    if (r.meta && typeof r.meta === "object" && !Array.isArray(r.meta)) {
      const json = JSON.stringify(r.meta);
      if (json.length <= 64_000) msg.meta = JSON.parse(json) as Record<string, unknown>;
    }
    out.push(msg);
  }
  return out;
}

function titleFrom(messages: ChatMessage[]): string {
  // A chat with several people may start on an AI's side, with nothing from a person yet.
  const first = messages.find(m => m.role === "user") ?? messages.find(m => m.meta?.from);
  return first ? first.content.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX) || "(untitled)" : "(untitled)";
}

/** The chats inside a merged one, by name. Empty for a locked chat that is not opened. */
export const mergedNames = (t: Pick<ChatThread, "merged">): Array<{ id: string; title: string }> => (t.merged ?? []).map(m => ({ id: m.id, title: m.title }));

function tokenize(text: string): string[] {
  return (text || "").toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1);
}

/** Token-overlap similarity, [0,1] -- same convention as net-search.ts's cosineTokens. */
function tokenOverlap(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setB = new Set(b);
  let overlap = 0;
  for (const t of new Set(a)) if (setB.has(t)) overlap++;
  return overlap / Math.sqrt(a.length * b.length);
}

/** A chat as the AI may read it: passwords in it are hidden. The file, and what its owner opens, stay as they are. */
const forTheAi = (t: ChatThread): ChatThread => ({ ...t, title: hideTyped(t.title ?? ""), messages: (t.messages ?? []).map(m => ({ ...m, content: hideLine(m.role, m.content) })) });

export class ChatHistoryStore {
  private readonly rootDir: string;
  private readonly organizer: ChatOrganizer;

  constructor(rootDir?: string, organizer?: ChatOrganizer) {
    this.rootDir = rootDir ?? join(homedir(), ".neuroclaw", "chat-history");
    // A store given its own directory keeps its own group index there. The
    // organizer's index used to be one fixed file for every store, so a store
    // in any other directory -- every test's temp dir included -- listed, and
    // could never delete, groups belonging to threads it had never seen.
    // The default store keeps the default index, so existing groups stay put.
    this.organizer = organizer ?? new ChatOrganizer(rootDir ? join(rootDir, ".chat-groups-index") : undefined);
  }

  private assertSafeId(id: string): void {
    if (!id || id === "." || id === ".." || id.includes("/") || id.includes("\\")) {
      throw new Error(`Invalid thread id "${id}": must not contain path separators or be "." / ".."`);
    }
  }

  private path(id: string): string {
    this.assertSafeId(id);
    return join(this.rootDir, `${id}.json`);
  }

  private ensureDir(): void {
    if (!existsSync(this.rootDir)) mkdirSync(this.rootDir, { recursive: true });
  }

  loadThread(id: string): ChatThread | null {
    const p = this.path(id);
    if (!existsSync(p)) return null;
    try {
      return JSON.parse(readFileSync(p, "utf8")) as ChatThread;
    } catch {
      return null;
    }
  }

  /**
   * Every chat the AI may read: hidden and locked chats are left out, and so are chats with several people, whose
   * lines may be made up. Search, the groups, the folder sweep, the Zip Loop's memory/ and the terminal chat all read
   * this, so none of those chats ever reaches any of them.
   */
  listThreads(): ChatThread[] {
    return this.listOwnThreads().filter(t => !t.people).map(forTheAi);
  }

  /** Every chat that is neither hidden nor locked, for the owner to list and export. */
  listOwnThreads(): ChatThread[] {
    return this.listAllThreads().filter(t => t.hidden !== true && t.locked !== true);
  }

  /** When any chat file was last written (milliseconds), or 0 with none. Stats the files, reads none. */
  lastChange(): number { return Math.max(0, ...this.fileTimes().map(f => f.at)); }

  /** The chats the AI may read (see listThreads) whose file was written after `since`. Only those are read. */
  changedSince(since: number): ChatThread[] {
    return this.fileTimes().filter(f => f.at > since).map(f => this.loadThread(f.id))
      .filter((t): t is ChatThread => !!t && Array.isArray(t.messages) && t.hidden !== true && t.locked !== true && !t.people).map(forTheAi);
  }

  /** Each chat file and when it was written (milliseconds). */
  fileTimes(): Array<{ id: string; at: number }> {
    if (!existsSync(this.rootDir)) return [];
    return readdirSync(this.rootDir).filter(n => n.endsWith(".json")).flatMap(n => {
      try { return [{ id: n.slice(0, -5), at: statSync(join(this.rootDir, n)).mtimeMs }]; } catch { return []; }
    });
  }

  /** Every chat on disk, hidden and locked ones included (locked ones still sealed). For the chat list and delete-all. */
  listAllThreads(): ChatThread[] {
    if (!existsSync(this.rootDir)) return [];
    const threads: ChatThread[] = [];
    for (const entry of readdirSync(this.rootDir)) {
      if (!entry.endsWith(".json")) continue;
      try {
        threads.push(JSON.parse(readFileSync(join(this.rootDir, entry), "utf8")) as ChatThread);
      } catch {
        // Skip a corrupted/partial file rather than failing the whole listing.
      }
    }
    return threads;
  }

  /**
   * Delete every thread, and every group they were filed into. Returns how
   * many threads went.
   *
   * Not a loop over deleteThread() at the call site: forgetting the
   * conversations while leaving the organizer holding groups that point at
   * threads which no longer exist is a half-delete, and a half-delete is the
   * kind of thing someone discovers months later.
   */
  deleteAllThreads(): number {
    let deleted = 0;
    for (const thread of this.listAllThreads()) {
      if (this.deleteThread(thread.id)) deleted++;
    }
    return deleted;
  }

  deleteThread(id: string): boolean {
    const p = this.path(id);
    if (!existsSync(p)) return false;
    unlinkSync(p);
    this.organizer.removeThread(id);
    return true;
  }

  /**
   * Pin or unpin a thread. Returns the updated thread, or null if it
   * doesn't exist. Nothing else about the thread changes -- in particular
   * `updatedAt` is left alone, so pinning something doesn't also bump it to
   * the top of a plain recency-sorted list.
   */
  setPinned(id: string, pinned: boolean): ChatThread | null {
    const thread = this.loadThread(id);
    if (!thread) return null;
    thread.pinned = pinned;
    writeFileSync(this.path(thread.id), JSON.stringify(thread), "utf8");
    return thread;
  }

  /** Give a chat an icon, or null to go back to the automatic one. Like pinning, `updatedAt` stays as it was. */
  setIcon(id: string, icon: string | null): ChatThread | null {
    const thread = this.loadThread(id);
    if (!thread) return null;
    if (thread.locked) throw new ChatLockError("Unlock this chat to change its icon.", 423);
    if (icon) thread.icon = icon; else delete thread.icon;
    writeFileSync(this.path(thread.id), JSON.stringify(thread), "utf8");
    return thread;
  }

  /** Name a chat as its owner typed it. A locked chat needs the code, and keeps the name encrypted. */
  renameChat(id: string, name: string, code?: string | null): ChatThread | null {
    const title = name.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX);
    if (!title) throw new ChatRuleError("Type a name for the chat.");
    const thread = this.loadThread(id);
    if (!thread) return null;
    thread.namedBy = "person";
    if (thread.locked) {
      this.checkLockCode(code);
      const inside = unseal<SealedChat>(code as string, thread.sealed as SealedBox);
      thread.sealed = seal(code as string, { ...inside, title });
      this.write(thread);
      return { ...thread, title };
    }
    thread.title = title;
    this.write(thread);
    return thread;
  }

  /**
   * The AI's name for a chat that had `messages` messages when it was asked, or null when it gave none (it is then
   * not asked again until the chat has grown). Returns whether the name was taken: never over a person's, and never
   * on a chat that was locked, hidden or given people while the AI was writing. `updatedAt` stays as it was.
   */
  setAiName(id: string, name: string | null, messages: number): boolean {
    const thread = this.loadThread(id);
    if (!thread || thread.locked || thread.hidden || thread.people || thread.namedBy === "person") return false;
    thread.nameAskedAt = messages;
    if (name) { thread.title = name.slice(0, TITLE_MAX); thread.namedBy = "ai"; }
    this.write(thread);
    return name !== null;
  }

  /**
   * Make one chat out of several, the oldest first. The originals go inside it untouched (`merged`), so unmergeChat()
   * brings them back. Merging into a chat that is already merged adds to that one. The result always has a new id: a
   * page still showing one of the old ones then writes that one again instead of writing over the merged chat.
   */
  mergeChats(ids: string[]): ChatThread {
    const parts = [...new Set(ids)].map(id => this.loadThread(id));
    if (parts.length < 2 || parts.some(t => !t)) throw new ChatRuleError("Merging needs two chats that are still here.");
    const chats = (parts as ChatThread[]).sort((a, b) => a.createdAt - b.createdAt);
    if (chats.some(t => t.locked)) throw new ChatLockError("Unlock a chat before merging it.", 423);
    if (chats.some(t => t.hidden)) throw new ChatRuleError("Show a hidden chat again before merging it.");
    if (chats.some(t => t.people)) throw new ChatRuleError("A chat with several people in it cannot be merged.");
    if (chats.reduce((n, t) => n + t.messages.length, 0) > MESSAGES_MAX) throw new ChatRuleError(`Together they are over ${MESSAGES_MAX} messages, more than one chat holds.`);
    const into = chats.find(t => t.merged);
    const added = chats.filter(t => t !== into);
    const from = (t: ChatThread): ChatMessage[] => t.messages.map(m => ({ ...m, meta: { ...m.meta, mergedFrom: t.id } }));
    const named = chats.find(t => t.namedBy === "person");
    const longest = chats.reduce((a, b) => (b.messages.length > a.messages.length ? b : a));
    const one: ChatThread = {
      id: randomUUID(),
      source: "chat",
      title: (named ?? into ?? longest).title,
      messages: [...(into?.messages ?? []), ...added.flatMap(from)],
      createdAt: chats[0].createdAt,
      updatedAt: Math.max(...chats.map(t => t.updatedAt)),
      merged: [...(into?.merged ?? []), ...added],
    };
    if (into) one.was = [...(into.was ?? []), into.id];
    if (named) one.namedBy = "person";
    if (chats.some(t => t.pinned)) one.pinned = true;
    const icon = chats.find(t => t.icon)?.icon;
    if (icon) one.icon = icon;
    // Written before the originals go: stopped in between, both are there and nothing is lost.
    this.write(one);
    for (const t of chats) this.deleteThread(t.id);
    this.organizer.assign(one);
    return one;
  }

  /**
   * Take a merged chat apart: every original comes back as it was. What was written after the merge stays behind in
   * the chat itself; with nothing written since, the chat goes. Returns the ids that are there now, newest chat first.
   */
  unmergeChat(id: string): string[] | null {
    const thread = this.loadThread(id);
    if (!thread) return null;
    if (thread.locked) throw new ChatLockError("Unlock this chat before taking it apart.", 423);
    if (!thread.merged?.length) throw new ChatRuleError("That chat was not merged.");
    const back = thread.merged.map((t): ChatThread => ({ ...t, keepApart: true, ...(thread.hidden ? { hidden: true } : {}) }));
    for (const t of back) {
      // A page that still had the original open may have written it again: that copy is newer.
      if (this.loadThread(t.id)) continue;
      this.write(t);
      if (!t.hidden) this.organizer.assign(t);
    }
    const ids = back.sort((a, b) => b.updatedAt - a.updatedAt).map(t => t.id);
    const since = thread.messages.filter(m => !m.meta?.mergedFrom);
    this.organizer.removeThread(id);
    if (!since.length) { this.deleteThread(id); return ids; }
    const rest: ChatThread = { ...thread, messages: since, keepApart: true };
    delete rest.merged;
    delete rest.was;
    if (rest.namedBy !== "person") { rest.title = titleFrom(since); delete rest.namedBy; delete rest.nameAskedAt; }
    this.write(rest);
    if (!rest.hidden && !rest.people) this.organizer.assign(rest);
    return [id, ...ids];
  }

  private mergeAskedList(): Record<string, number> {
    try { return JSON.parse(readFileSync(join(this.rootDir, MERGE_ASKED_FILE), "utf8")) as Record<string, number>; } catch { return {}; }
  }

  /** Whether the AI already said these two are not one chat. Asked again once they are twice as long together. */
  mergeAsked(a: ChatThread, b: ChatThread): boolean {
    const then = this.mergeAskedList()[[a.id, b.id].sort().join(" ")];
    return then !== undefined && a.messages.length + b.messages.length < then * 2;
  }

  noteMergeAsked(a: ChatThread, b: ChatThread): void {
    const key = [a.id, b.id].sort().join(" ");
    const { [key]: _old, ...rest } = this.mergeAskedList();
    const kept = Object.entries(rest).slice(-(MERGE_ASKED_MAX - 1));
    this.ensureDir();
    writeFileSync(join(this.rootDir, MERGE_ASKED_FILE), JSON.stringify(Object.fromEntries([...kept, [key, a.messages.length + b.messages.length]])), "utf8");
  }

  /**
   * Append a message, creating a new thread if `threadId` is omitted or
   * unknown. Returns the updated thread. Every save automatically files the
   * thread into a topic group via ChatOrganizer -- callers never have to
   * organize a chat themselves.
   */
  appendMessage(message: ChatMessage, source: ChatSource, threadId?: string): ChatThread {
    this.ensureDir();
    const existing = threadId ? this.loadThread(threadId) : null;
    if (existing?.locked) throw new ChatLockError("That chat is locked: open it with the chat lock code.", 423);
    const now = Date.now();
    const thread: ChatThread = existing ?? {
      id: threadId ?? randomUUID(),
      source,
      title: message.role === "user" ? message.content.slice(0, TITLE_MAX) : "(untitled)",
      messages: [],
      createdAt: now,
      updatedAt: now,
    };
    thread.messages.push(message);
    thread.updatedAt = now;
    writeFileSync(this.path(thread.id), JSON.stringify(thread), "utf8");
    if (thread.hidden !== true && !thread.people) this.organizer.assign(thread);
    return thread;
  }

  /**
   * Add a whole thread that came from somewhere else (an exported zip). Never
   * overwrites: a thread with this id already here is left exactly as it is
   * and false comes back. The caller has already checked the shape.
   */
  importThread(thread: ChatThread): boolean {
    this.ensureDir();
    const p = this.path(thread.id);
    if (existsSync(p)) return false;
    writeFileSync(p, JSON.stringify(thread), "utf8");
    if (!thread.people) this.organizer.assign(thread);
    return true;
  }


  // ── One generic chat: pinned, hidden and locked are things a chat IS, not kinds of chat ──────────────────

  private wrong = 0;
  private lockedOutUntil = 0;

  private lockFile(): string { return join(this.rootDir, LOCK_FILE); }

  /** Whether a chat lock code has been chosen yet. */
  hasLockCode(): boolean { return existsSync(this.lockFile()); }

  /** Choose the chat lock code. Only once: with a code already set, this refuses rather than replacing it. */
  setLockCode(code: string): void {
    if (typeof code !== "string" || code.length < CODE_MIN) throw new ChatLockError(`The chat lock code needs at least ${CODE_MIN} characters.`, 409);
    if (this.hasLockCode()) throw new ChatLockError("A chat lock code is already set.", 409);
    this.ensureDir();
    const salt = randomBytes(16);
    writeFileSync(this.lockFile(), JSON.stringify({ salt: salt.toString("base64"), check: deriveKey(code, salt).toString("base64") }), { encoding: "utf8", mode: 0o600 });
  }

  /** Throws unless `code` is the chat lock code. Wrong codes in a row slow every later try down. */
  checkLockCode(code: string | null | undefined): void {
    if (!this.hasLockCode()) throw new ChatLockError("No chat lock code is set yet.", 409);
    const now = Date.now();
    if (now < this.lockedOutUntil) throw new ChatLockError(`Too many wrong codes. Try again in ${Math.ceil((this.lockedOutUntil - now) / 1000)} s.`, 423);
    if (typeof code !== "string" || !code) throw new ChatLockError("That needs the chat lock code.", 401);
    const saved = JSON.parse(readFileSync(this.lockFile(), "utf8")) as { salt: string; check: string };
    const got = deriveKey(code, Buffer.from(saved.salt, "base64"));
    const want = Buffer.from(saved.check, "base64");
    if (got.length !== want.length || !timingSafeEqual(got, want)) {
      this.wrong++;
      if (this.wrong >= WRONG_LIMIT) this.lockedOutUntil = now + LOCKOUT_MS;
      throw new ChatLockError("Wrong chat lock code.", 403);
    }
    this.wrong = 0;
    this.lockedOutUntil = 0;
  }

  private write(thread: ChatThread): void {
    this.ensureDir();
    writeFileSync(this.path(thread.id), JSON.stringify(thread), "utf8");
  }

  /** The chat list: every chat as a summary, newest first. Hidden chats only with `includeHidden`. */
  listChats(opts: { includeHidden?: boolean } = {}): ChatSummary[] {
    return this.listAllThreads()
      .filter(t => opts.includeHidden || t.hidden !== true)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(t => {
        const g = t.hidden || t.locked || t.people ? undefined : this.organizer.getGroupForThread(t.id);
        return {
          id: t.id, title: t.locked ? LOCKED_TITLE : t.title, updatedAt: t.updatedAt, createdAt: t.createdAt,
          pinned: t.pinned === true, hidden: t.hidden === true, locked: t.locked === true,
          icon: t.locked ? null : t.icon ?? null,
          group: g ? { id: g.id, name: g.title ?? g.name } : null,
          people: t.people?.people.length ?? 0,
          merged: mergedNames(t), was: t.was ?? [],
        };
      });
  }

  /** One chat with its messages. A locked chat needs the code and comes back opened (nothing is written). */
  openChat(id: string, code?: string | null): ChatThread | null {
    const thread = this.loadThread(id);
    if (!thread) return null;
    if (!thread.locked) return thread;
    this.checkLockCode(code);
    const inside = unseal<SealedChat>(code as string, thread.sealed as SealedBox);
    const { sealed: _sealed, ...rest } = thread;
    return { ...rest, title: inside.title, messages: inside.messages, ...(inside.icon ? { icon: inside.icon } : {}), ...(inside.people ? { people: inside.people } : {}), ...(inside.merged ? { merged: inside.merged } : {}) };
  }

  /**
   * Write a chat's whole transcript as the window has it now (it edits, deletes and reacts in place, so it sends
   * the lot). Makes the chat when the id is new. A locked chat is sealed again with the code; any other chat is
   * filed into a group by the organizer, as every save always has been. `peopleIn` is who is in it: null for nobody
   * but its owner and the AI, left out to keep what is there.
   */
  saveChat(id: string, messagesIn: unknown, code?: string | null, peopleIn?: unknown): ChatThread {
    const messages = cleanMessages(messagesIn);
    const peopleOr = (kept?: ChatPeople) => (peopleIn === undefined ? kept : cleanPeople(peopleIn) ?? undefined);
    const now = Date.now();
    const existing = this.loadThread(id);
    if (existing?.locked) {
      this.checkLockCode(code);
      const { title: named, icon, people: kept, merged } = unseal<SealedChat>(code as string, existing.sealed as SealedBox);
      const title = existing.namedBy ? named : titleFrom(messages);
      const people = peopleOr(kept);
      const thread: ChatThread = { ...existing, title: LOCKED_TITLE, messages: [], updatedAt: now, sealed: seal(code as string, { title, messages, icon, people, merged }) };
      this.write(thread);
      return { ...thread, title, messages, people, merged };
    }
    const thread: ChatThread = existing
      ? { ...existing, messages, title: existing.title && existing.title !== "(untitled)" ? existing.title : titleFrom(messages), updatedAt: now }
      : { id, source: "chat", title: titleFrom(messages), messages, createdAt: now, updatedAt: now };
    const people = peopleOr(existing?.people);
    if (people) thread.people = people; else delete thread.people;
    this.write(thread);
    if (people) this.organizer.removeThread(id);
    else if (messages.length && thread.hidden !== true) this.organizer.assign(thread);
    return thread;
  }

  /** Lock a chat: its title and messages are encrypted on disk and it leaves every group. Sets the code if none is. */
  lockChat(id: string, code: string): ChatThread | null {
    const thread = this.loadThread(id);
    if (!thread) return null;
    if (!this.hasLockCode()) this.setLockCode(code);
    this.checkLockCode(code);
    if (thread.locked) return thread;
    const locked: ChatThread = { ...thread, title: LOCKED_TITLE, messages: [], locked: true, sealed: seal(code, { title: thread.title, messages: thread.messages, icon: thread.icon, people: thread.people, merged: thread.merged }) };
    delete locked.icon;
    delete locked.people;
    delete locked.merged;
    this.write(locked);
    this.organizer.removeThread(id);
    return locked;
  }

  /** Unlock a chat for good: it is written in plain JSON again and the AI files it into a group again. */
  unlockChat(id: string, code: string): ChatThread | null {
    const opened = this.openChat(id, code);
    if (!opened) return null;
    const plain: ChatThread = { ...opened };
    delete plain.locked;
    delete plain.sealed;
    this.write(plain);
    if (plain.hidden !== true && !plain.people && plain.messages.length) this.organizer.assign(plain);
    return plain;
  }

  /** Hide or show a chat. Hiding takes it out of its group too; showing it again needs the code once one is set. */
  setHidden(id: string, hidden: boolean, code?: string | null): ChatThread | null {
    const thread = this.loadThread(id);
    if (!thread) return null;
    if (!hidden && thread.hidden && this.hasLockCode()) this.checkLockCode(code);
    if (hidden) thread.hidden = true; else delete thread.hidden;
    this.write(thread);
    if (hidden || thread.locked || thread.people) this.organizer.removeThread(id);
    else if (thread.messages.length) this.organizer.assign(thread);
    return thread;
  }

  /** Every persisted group, most recently active first. */
  listGroups(): ChatGroupRecord[] {
    return this.organizer.listGroups();
  }

  /** Groups the agent still has to name (agent-organizer.ts). */
  groupsNeedingTitle(minGapMs: number, now?: number): ChatGroupRecord[] {
    return this.organizer.groupsNeedingTitle(minGapMs, now);
  }

  /** Store the agent's title for a group; null records that it was asked and gave nothing usable. */
  setGroupTitle(groupId: string, title: string | null, now?: number): boolean {
    return this.organizer.setTitle(groupId, title, now);
  }

  /** The group a given thread was automatically filed into, if any. */
  groupForThread(threadId: string): ChatGroupRecord | undefined {
    return this.organizer.getGroupForThread(threadId);
  }

  /**
   * Every group with its member threads resolved to lightweight summaries
   * (id/title/source/updatedAt), for a history sidebar/page -- the full
   * message bodies stay behind loadThread()/threads/:id so this stays cheap
   * even with a lot of history.
   */
  listGroupsWithThreads(): Array<ChatGroupRecord & { threads: Array<{ id: string; title: string; source: ChatSource; updatedAt: number; pinned: boolean }> }> {
    const threadsById = new Map(this.listThreads().map((t) => [t.id, t]));
    return this.listGroups().map((group) => ({
      ...group,
      threads: group.threadIds
        .map((id) => threadsById.get(id))
        .filter((t): t is ChatThread => !!t)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((t) => ({ id: t.id, title: t.title, source: t.source, updatedAt: t.updatedAt, pinned: t.pinned === true })),
    }));
  }

  /**
   * Token-overlap search across every stored thread's full message content.
   * `excludeId` skips the thread currently being written to (matching it
   * against itself is meaningless). Returns matches sorted by score
   * descending, above a floor that filters out near-zero incidental overlap.
   */
  search(query: string, opts: { excludeId?: string; limit?: number; source?: ChatSource } = {}): ChatMatch[] {
    const q = tokenize(query);
    if (q.length === 0) return [];
    const limit = opts.limit ?? 5;
    const results: ChatMatch[] = [];
    for (const thread of this.listThreads()) {
      if (thread.id === opts.excludeId) continue;
      if (opts.source && thread.source !== opts.source) continue;
      let best = { score: 0, snippet: "" };
      for (const m of thread.messages) {
        const score = tokenOverlap(q, tokenize(m.content));
        if (score > best.score) best = { score, snippet: m.content.slice(0, 200) };
      }
      if (best.score > 0.15) results.push({ thread, score: best.score, snippet: best.snippet });
    }
    return results.sort((a, b) => b.score - a.score).slice(0, limit);
  }
}
