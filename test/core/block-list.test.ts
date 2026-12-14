import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { blockPerson, isBlocked, loadBlocked, unblockPerson } from "../../models && skills/core/block-list.js";
import { MessagingPlugin } from "../../plugins/messaging.js";

const tmp = () => path.join(mkdtempSync(path.join(os.tmpdir(), "nc-block-")), "blocked-people.json");

describe("block list", () => {
  it("blocks, ignores case and spaces, unblocks, and keeps it on disk", () => {
    const file = tmp();
    blockPerson("Sam", "spam", file);
    blockPerson(" sam ", undefined, file);
    expect(loadBlocked(file)).toHaveLength(1);
    expect(loadBlocked(file)[0]).toMatchObject({ name: "Sam", reason: "spam" });
    expect(isBlocked("SAM", loadBlocked(file))).toBe(true);
    expect(isBlocked("Alex", loadBlocked(file))).toBe(false);
    unblockPerson("sAm", file);
    expect(loadBlocked(file)).toEqual([]);
  });

  it("refuses empty or overlong names, and never overwrites a damaged file", () => {
    const file = tmp();
    expect(() => blockPerson("  ", undefined, file)).toThrow(/who to block/);
    expect(() => blockPerson("x".repeat(101), undefined, file)).toThrow(/at most/);
    writeFileSync(file, "{ not json");
    expect(() => blockPerson("Sam", undefined, file)).toThrow(/damaged/);
  });
});

describe("messaging obeys the block list", () => {
  function plugin(blocked: string[]) {
    const p = new MessagingPlugin({ id: "messaging", name: "Messaging", type: "api-connection", capabilities: [] } as never);
    p.blocked = (name) => blocked.includes(name.trim().toLowerCase());
    return p;
  }

  it("drops messages from a blocked person, refuses to send to them, and hides the conversation", async () => {
    const p = plugin(["troll"]);
    expect(await p.receive("troll", "me", "hello")).toBeNull();
    expect(await p.receive("friend", "me", "hi")).toMatchObject({ from: "friend", read: false });
    await expect(p.send("me", "Troll", "go away")).rejects.toThrow(/You blocked Troll/);
    await expect(p.send("me", "friend", "hey")).resolves.toMatchObject({ to: "friend" });
    expect(await p.getConversation("troll")).toEqual([]);
    expect(await p.getConversation("friend")).toHaveLength(2);
  });

  it("a message kept before the block disappears while they are blocked and comes back after", async () => {
    const list: string[] = [];
    const p = plugin(list);
    await p.receive("ex", "me", "old message");
    list.push("ex");
    expect(await p.getConversation("ex")).toEqual([]);
    list.pop();
    expect(await p.getConversation("ex")).toHaveLength(1);
  });
});
