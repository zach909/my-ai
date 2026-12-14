import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { commandAllowed, readAudit, runAdminCommand, splitCommand, validCommandEntry, type BrokerSettings } from "../../models && skills/core/linux-privilege-broker.js";

const settings = (allowedCommands: string[], enabled = true): BrokerSettings => ({ enabled, allowedServices: [], allowedCommands });
const auditTo = () => path.join(mkdtempSync(path.join(os.tmpdir(), "nc-sudo-")), "sudo-audit.log");

describe("administrator (sudo) command allowlist", () => {
  it("accepts plain absolute commands and refuses shells, metacharacters and relative paths", () => {
    expect(validCommandEntry("/usr/bin/apt-get update")).toBeNull();
    expect(validCommandEntry("/usr/bin/apt-get install *")).toBeNull();
    expect(validCommandEntry("apt-get update")).toMatch(/absolute/);
    expect(validCommandEntry("/usr/bin/apt-get update; rm -rf /")).toMatch(/specially/);
    expect(validCommandEntry("/usr/bin/tee $(id)")).toMatch(/specially/);
    expect(validCommandEntry("/bin/bash *")).toMatch(/root shell/);
    expect(validCommandEntry("/usr/bin/env *")).toMatch(/root shell/);
    expect(validCommandEntry("/bin/bash /home/zach/fix.sh")).toBeNull();
  });

  it("matches exact lines, and prefixes only where the entry ends in *", () => {
    const allowed = ["/usr/bin/apt-get update", "/usr/bin/systemctl restart *"];
    expect(commandAllowed(splitCommand("/usr/bin/apt-get update"), allowed)).toBe("/usr/bin/apt-get update");
    expect(commandAllowed(splitCommand("/usr/bin/apt-get update --fix"), allowed)).toBeNull();
    expect(commandAllowed(splitCommand("/usr/bin/systemctl restart ssh"), allowed)).toBe("/usr/bin/systemctl restart *");
    expect(commandAllowed(splitCommand("/usr/bin/systemctl stop ssh"), allowed)).toBeNull();
    expect(commandAllowed(splitCommand("/usr/bin/apt-get   update"), allowed)).toBe("/usr/bin/apt-get update");
  });
});

describe("runAdminCommand", () => {
  it("runs an allowed command through pkexec, with no shell and no password through NeuroClaw, and logs it", async () => {
    const calls: Array<[string, string[]]> = [];
    const file = auditTo();
    const r = await runAdminCommand("/usr/bin/apt-get update", settings(["/usr/bin/apt-get update"]), {
      pkexec: async () => "/usr/bin/pkexec",
      exec: (async (cmd: string, args: string[]) => { calls.push([cmd, args]); return { stdout: "done", stderr: "" }; }) as never,
      auditTo: file,
    });
    expect(r).toMatchObject({ ok: true, stdout: "done" });
    expect(calls).toEqual([["/usr/bin/pkexec", ["/usr/bin/apt-get", "update"]]]);
    const log = readAudit(5, file);
    expect(log[0]).toMatchObject({ command: "/usr/bin/apt-get update", via: "pkexec", ok: true });
    expect(readFileSync(file, "utf8")).not.toMatch(/password/i);
  });

  it("refuses what is not allowed, and logs that too, without running anything", async () => {
    let ran = 0;
    const file = auditTo();
    const deps = { pkexec: async () => "/usr/bin/pkexec", exec: (async () => { ran++; return { stdout: "" }; }) as never, auditTo: file };
    expect(await runAdminCommand("/usr/bin/rm -rf /", settings(["/usr/bin/apt-get update"]), deps)).toMatchObject({ ok: false, error: expect.stringMatching(/not an allowed/) });
    expect(await runAdminCommand("/usr/bin/apt-get update", settings(["/usr/bin/apt-get update"], false), deps)).toMatchObject({ ok: false, error: expect.stringMatching(/turned off/) });
    expect(ran).toBe(0);
    expect(readAudit(5, file).map((e) => e.ok)).toEqual([false, false]);
  });

  it("uses sudo -A with the person's askpass only when there is no pkexec, never sudo -n", async () => {
    const calls: Array<[string, string[]]> = [];
    await runAdminCommand("/usr/bin/apt-get update", settings(["/usr/bin/apt-get update"]), {
      pkexec: async () => null, sudo: () => "/usr/bin/sudo",
      exec: (async (cmd: string, args: string[]) => { calls.push([cmd, args]); return { stdout: "" }; }) as never, auditTo: auditTo(),
    });
    expect(calls).toEqual([["/usr/bin/sudo", ["-A", "--", "/usr/bin/apt-get", "update"]]]);
    const none = await runAdminCommand("/usr/bin/apt-get update", settings(["/usr/bin/apt-get update"]), { pkexec: async () => null, sudo: () => null, auditTo: auditTo() });
    expect(none).toMatchObject({ ok: false, error: expect.stringMatching(/no way to ask for the password/) });
  });

  it("a cancelled password dialog is reported as refused, and nothing ran", async () => {
    const r = await runAdminCommand("/usr/bin/apt-get update", settings(["/usr/bin/apt-get update"]), {
      pkexec: async () => "/usr/bin/pkexec",
      exec: (async () => { throw Object.assign(new Error("exit 126"), { code: 126 }); }) as never,
      auditTo: auditTo(),
    });
    expect(r).toMatchObject({ ok: false, exitCode: 126, error: expect.stringMatching(/cancelled or refused/) });
  });
});
