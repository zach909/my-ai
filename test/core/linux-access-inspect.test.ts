import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  accessInspectionAdapters,
  decodeCapabilities,
  describeMode,
  effectiveAccess,
  inspectFile,
  macStatus,
  parseGetcap,
  parseGetfacl,
  parseLsattr,
  parseSymbolicMode,
  privilegeRaise,
  processCapabilities,
} from "../../models && skills/core/linux-access-inspect.js";
import { getLinuxPermissionTool, LINUX_PERMISSION_TOOLS } from "../../plugins/linux-permission-tools.js";

describe("DAC and special bits", () => {
  it("octal and symbolic agree, both ways (the chapter's rwxr-x--- = 750)", () => {
    expect(describeMode(0o750).symbolic).toBe("-rwxr-x---");
    expect(parseSymbolicMode("rwxr-x---")).toBe(0o750);
    expect(describeMode(0o4755).symbolic).toBe("-rwsr-xr-x");
    expect(describeMode(0o2755, "d").symbolic).toBe("drwxr-sr-x");
    expect(describeMode(0o1777, "d").symbolic).toBe("drwxrwxrwt");
    expect(describeMode(0o4644).symbolic).toBe("-rwSr--r--");
    expect(describeMode(0o1776, "d").symbolic).toBe("drwxrwxrwT");
    for (const m of [0, 0o644, 0o755, 0o4755, 0o2750, 0o1777, 0o7777]) expect(parseSymbolicMode(describeMode(m).symbolic)).toBe(m);
    expect(describeMode(0o4755)).toMatchObject({ octal: "4755", suid: true, sgid: false, sticky: false });
    expect(() => parseSymbolicMode("rwxrwxrwz")).toThrow();
  });

  it("reads a real file's mode and owner", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "nc-acc-"));
    const f = path.join(dir, "f");
    writeFileSync(f, "x");
    chmodSync(f, 0o640);
    const info = inspectFile(f);
    expect(info).toMatchObject({ type: "file", mode: { octal: "0640", symbolic: "-rw-r-----" } });
    expect(info.uid).toBe(process.getuid!());
    expect(() => inspectFile("relative")).toThrow(/absolute/);
  });
});

describe("ACLs, attributes and capabilities", () => {
  it("parses getfacl, applies the mask, and finds default ACLs", () => {
    const acl = parseGetfacl([
      "# file: /srv/shared",
      "# owner: alice",
      "# group: staff",
      "user::rwx",
      "user:bob:rwx\t\t#effective:r-x",
      "group::rwx\t\t\t#effective:r-x",
      "group:audit:r--",
      "mask::r-x",
      "other::---",
      "default:user::rwx",
      "default:user:bob:rw-",
      "default:group::r-x",
      "default:mask::r--",
      "default:other::---",
    ].join("\n"));
    expect(acl).toMatchObject({ owner: "alice", group: "staff", extended: true });
    expect(acl.access.find((e) => e.qualifier === "bob")).toMatchObject({ perms: "rwx", effective: "r-x" });
    expect(acl.access.find((e) => e.tag === "group" && !e.qualifier)).toMatchObject({ effective: "r-x" });
    expect(acl.defaults.find((e) => e.qualifier === "bob")).toMatchObject({ perms: "rw-", effective: "r--" });
    expect(parseGetfacl("user::rw-\ngroup::r--\nother::r--\n").extended).toBe(false);
  });

  it("parses lsattr flags with their meaning", () => {
    const r = parseLsattr("----ia-------e------- /etc/important");
    expect(r.flags).toEqual(["i", "a", "e"]);
    expect(r.meaning.i).toMatch(/immutable/);
    expect(parseLsattr("-------A-----e------- /x").flags).toContain("A");
  });

  it("decodes capability masks and both getcap formats", () => {
    expect(decodeCapabilities("0000000000000000")).toEqual([]);
    expect(decodeCapabilities("0000000000003000")).toEqual(["CAP_NET_ADMIN", "CAP_NET_RAW"]);
    expect(decodeCapabilities("0000000000000400")).toEqual(["CAP_NET_BIND_SERVICE"]);
    expect(decodeCapabilities("000001ffffffffff")).toHaveLength(41);
    expect(parseGetcap("/usr/bin/ping cap_net_raw=ep")).toMatchObject({ path: "/usr/bin/ping", names: ["CAP_NET_RAW"] });
    expect(parseGetcap("/usr/bin/ping = cap_net_raw+ep")).toMatchObject({ names: ["CAP_NET_RAW"] });
    const proc = processCapabilities("Uid:\t1000\t1000\t1000\t1000\nCapInh:\t0\nCapPrm:\t0\nCapEff:\t0000000000000000\nCapBnd:\t000001ffffffffff\nCapAmb:\t0\nNoNewPrivs:\t1\n");
    expect(proc).toMatchObject({ realUid: 1000, effectiveUid: 1000, effective: [], noNewPrivs: true });
  });

  it("MAC status and effective access come from the live system", async () => {
    const mac = macStatus();
    expect(mac.selinux).toHaveProperty("present");
    expect(mac.apparmor).toHaveProperty("present");
    const dir = mkdtempSync(path.join(os.tmpdir(), "nc-eff-"));
    const f = path.join(dir, "f");
    writeFileSync(f, "x");
    chmodSync(f, 0o444);
    const r = await effectiveAccess(f, "read");
    expect(r.allowed).toBe(true);
    expect(r.reasons[0]).toMatch(/-r--r--r-- \(0444\)/);
  });
});

describe("the AI never raises privileges", () => {
  it("names every privilege-raising change", () => {
    expect(privilegeRaise("linux-chmod", { path: "/x", mode: 0o4755 })).toMatch(/SUID/);
    expect(privilegeRaise("linux-chmod", { path: "/x", mode: 0o2755 })).toMatch(/SGID/);
    expect(privilegeRaise("linux-chmod", { path: "/x", mode: 0o755 })).toBeNull();
    expect(privilegeRaise("linux-capabilities-admin", { path: "/x", action: "set" })).toMatch(/capabilities/);
    expect(privilegeRaise("linux-capabilities-admin", { path: "/x", action: "get" })).toBeNull();
    expect(privilegeRaise("linux-file-execute", { path: "/usr/bin/sudo", args: [] })).toMatch(/sudo/);
    expect(privilegeRaise("linux-file-execute", { path: "/usr/bin/pkexec", args: [] })).toMatch(/pkexec/);
    expect(privilegeRaise("linux-sudo-policy", { action: "edit" })).toMatch(/person's to do/);
    expect(privilegeRaise("linux-selinux-policy-admin", { action: "set" })).toBeTruthy();
    expect(privilegeRaise("linux-apparmor-policy-admin", { action: "status" })).toBeNull();
  });

  it("refuses before approval or any adapter, even with every grant", async () => {
    let asked = 0, ran = 0;
    const ctx = {
      platform: "linux" as const,
      isGranted: () => true,
      requestApproval: async () => { asked++; return true; },
      adapters: Object.fromEntries(LINUX_PERMISSION_TOOLS.map((t) => [t.permission, async () => { ran++; return "ran"; }])),
    };
    await expect(getLinuxPermissionTool("linux_chmod")!.execute({ path: "/tmp/x", mode: 0o4755 }, ctx)).rejects.toThrow(/Refused linux_chmod: setting SUID/);
    await expect(getLinuxPermissionTool("linux_capabilities_admin")!.execute({ path: "/tmp/x", action: "set" }, ctx)).rejects.toThrow(/Refused/);
    expect(asked + ran).toBe(0);
  });

  it("the inspection adapters look and never change", async () => {
    const a = accessInspectionAdapters();
    await expect(a["linux-immutable-append-only"]({ path: "/tmp", action: "set" })).rejects.toThrow(/only looks/);
    await expect(a["linux-suid-sgid-sticky"]({ path: "/tmp", mode: 0o4755 })).rejects.toThrow(/never set/);
    expect(await a["linux-suid-sgid-sticky"]({ path: "/tmp" })).toMatchObject({ sticky: true, symbolic: expect.stringMatching(/t$/) });
    expect(await a["linux-permission-inventory"]({})).toHaveProperty("process.effective");
  });
});
