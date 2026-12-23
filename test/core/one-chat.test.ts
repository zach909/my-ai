/**
 * One chat (Zach, 2026-12-15): every conversation is the same kind of chat, and pinned, hidden, locked and grouped
 * are things a chat is. This covers the store under GET/PUT/POST /api/chats (interface/web-server.ts).
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ChatHistoryStore, ChatLockError } from "../../models && skills/core/chat-history-store.js";

const msgs = (...words: string[]) => words.map((content, i) => ({ role: i % 2 ? "assistant" : "user", content, timestamp: 1000 + i, meta: { id: `m${i}`, reactions: ["👍"] } }));

describe("one generic chat", () => {
  let tmp: string;
  let store: ChatHistoryStore;
  beforeEach(() => { tmp = mkdtempSync(path.join(tmpdir(), "one-chat-")); store = new ChatHistoryStore(tmp); });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));
  const onDisk = () => readdirSync(tmp).filter(f => f.endsWith(".json")).map(f => readFileSync(path.join(tmp, f), "utf8")).join("\n");

  it("saves the whole transcript with what the window keeps beside the words, and files it into a group", () => {
    const t = store.saveChat("c-1", msgs("how do I bake sourdough bread", "Start with a starter."));
    expect(t.title).toBe("how do I bake sourdough bread");
    const back = store.openChat("c-1")!;
    expect(back.messages[0].meta).toEqual({ id: "m0", reactions: ["👍"] });
    expect(store.listChats()[0].group).not.toBeNull();
    // Saving again replaces the transcript (an edit or delete in the window), not appends.
    store.saveChat("c-1", msgs("how do I bake sourdough bread"));
    expect(store.openChat("c-1")!.messages).toHaveLength(1);
  });

  it("drops anything that is not a message", () => {
    store.saveChat("c-2", [{ role: "system", content: "x" }, { role: "user", content: 5 }, { role: "user", content: "ok", evil: true }]);
    const m = store.openChat("c-2")!.messages;
    expect(m).toHaveLength(1);
    expect(Object.keys(m[0]).sort()).toEqual(["content", "role", "timestamp"]);
  });

  it("hidden chats leave the list, search, the groups and what the AI reads", () => {
    store.saveChat("c-3", msgs("secret birthday party plans for Sam"));
    store.setHidden("c-3", true);
    expect(store.listChats().map(c => c.id)).not.toContain("c-3");
    expect(store.listChats({ includeHidden: true }).find(c => c.id === "c-3")?.hidden).toBe(true);
    expect(store.listThreads().map(t => t.id)).not.toContain("c-3");
    expect(store.search("birthday party")).toHaveLength(0);
    expect(store.listGroupsWithThreads().flatMap(g => g.threads.map(t => t.id))).not.toContain("c-3");
    store.setHidden("c-3", false);
    expect(store.search("birthday party")).toHaveLength(1);
  });

  it("a chat keeps the icon its owner picked, and locking it seals the icon too", () => {
    store.saveChat("c-i", msgs("plan the garden"));
    expect(store.listChats()[0].icon).toBeNull();
    const before = store.loadThread("c-i")!.updatedAt;
    store.setIcon("c-i", "cactus");
    expect(store.listChats()[0]).toMatchObject({ icon: "cactus", updatedAt: before });
    store.saveChat("c-i", msgs("plan the garden", "Sure."));
    expect(store.listChats()[0].icon).toBe("cactus");
    store.lockChat("c-i", "hunter22");
    expect(onDisk()).not.toContain("cactus");
    expect(store.listChats()[0].icon).toBeNull();
    expect(() => store.setIcon("c-i", "tent")).toThrow(ChatLockError);
    store.saveChat("c-i", msgs("plan the garden", "Sure.", "thanks"), "hunter22");
    expect(store.unlockChat("c-i", "hunter22")!.icon).toBe("cactus");
    store.setIcon("c-i", null);
    expect(store.listChats()[0].icon).toBeNull();
    expect(store.setIcon("nope", "tent")).toBeNull();
  });

  it("locked chats are encrypted on disk and need the code", () => {
    store.saveChat("c-4", msgs("my bank pin is 9137 zebra", "Noted."));
    store.lockChat("c-4", "hunter22");
    expect(onDisk()).not.toContain("zebra");
    expect(onDisk()).not.toContain("9137");
    expect(store.listChats()[0]).toMatchObject({ id: "c-4", locked: true, title: "Locked chat", group: null });
    expect(store.listThreads()).toHaveLength(0);
    expect(() => store.openChat("c-4")).toThrow(ChatLockError);
    expect(() => store.openChat("c-4", "wrong-code")).toThrow(/Wrong/);
    expect(store.openChat("c-4", "hunter22")!.messages[0].content).toContain("zebra");
    // Writing to a locked chat seals it again; the terminal's append path refuses it.
    store.saveChat("c-4", msgs("my bank pin is 9137 zebra", "Noted.", "and the other one is 4411 walrus"), "hunter22");
    expect(onDisk()).not.toContain("walrus");
    expect(() => store.appendMessage({ role: "user", content: "x", timestamp: 1 }, "chat", "c-4")).toThrow(ChatLockError);
    // Unlocking for good writes it plainly again.
    store.unlockChat("c-4", "hunter22");
    expect(onDisk()).toContain("walrus");
  });

  it("the code is chosen once, wrong codes in a row lock everyone out for a while, and showing hidden chats needs it", () => {
    store.saveChat("c-5", msgs("hello"));
    store.setLockCode("abcd");
    expect(() => store.setLockCode("efgh")).toThrow(/already/);
    store.setHidden("c-5", true);
    expect(() => store.setHidden("c-5", false)).toThrow(ChatLockError);
    for (let i = 0; i < 5; i++) expect(() => store.checkLockCode("nope")).toThrow();
    expect(() => store.checkLockCode("abcd")).toThrow(/Too many/);
  });

  it("delete-everything still reaches hidden and locked chats", () => {
    store.saveChat("c-6", msgs("a"));
    store.saveChat("c-7", msgs("b"));
    store.setHidden("c-6", true);
    store.lockChat("c-7", "abcd");
    expect(store.deleteAllThreads()).toBe(2);
  });
});
