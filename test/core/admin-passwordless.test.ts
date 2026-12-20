/**
 * Passwordless administrator commands: allowlisted lines run through `sudo -n` with no prompt,
 * anything else is still refused, every request is still audited, and the sudoers drop-in
 * (sudoersFor) grants exactly the allowlisted lines -- never shells, options or paths.
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  commandAllowed, loadBrokerSettings, plainOperand, readAudit, runAdminCommand, splitCommand,
  sudoersCommand, sudoersFor, sudoersRefusal, type BrokerSettings,
} from "../../models && skills/core/linux-privilege-broker.js";

const tmp = () => mkdtempSync(path.join(os.tmpdir(), "nc-pwl-"));
const auditTo = () => path.join(tmp(), "sudo-audit.log");
const settings = (allowedCommands: string[], passwordless = true, enabled = true): BrokerSettings => ({ enabled, allowedServices: [], allowedCommands, passwordless });

describe("passwordless setting", () => {
  it("is off unless the file says true", () => {
    const dir = tmp();
    expect(loadBrokerSettings(path.join(dir, "missing.json")).passwordless).toBe(false);
    const f = path.join(dir, "b.json");
    writeFileSync(f, JSON.stringify({ allowedCommands: ["/usr/bin/apt-get update"], passwordless: "yes" }));
    expect(loadBrokerSettings(f).passwordless).toBe(false);
    writeFileSync(f, JSON.stringify({ allowedCommands: ["/usr/bin/apt-get update"], passwordless: true }));
    expect(loadBrokerSettings(f)).toMatchObject({ passwordless: true, allowedCommands: ["/usr/bin/apt-get update"] });
  });
});

describe("runAdminCommand, passwordless", () => {
  it("runs an allowed line through sudo -n with no prompt (no pkexec, no askpass) and audits it", async () => {
    const calls: Array<[string, string[]]> = [];
    const file = auditTo();
    let asked = 0;
    const r = await runAdminCommand("/usr/bin/apt-get update", settings(["/usr/bin/apt-get update"]), {
      pkexec: async () => { asked++; return "/usr/bin/pkexec"; },
      sudo: () => { asked++; return "/usr/bin/sudo"; },
      sudoBin: () => "/usr/bin/sudo",
      exec: (async (cmd: string, args: string[]) => { calls.push([cmd, args]); return { stdout: "Reading package lists... Done", stderr: "" }; }) as never,
      auditTo: file,
    });
    expect(r).toMatchObject({ ok: true, exitCode: 0 });
    expect(calls).toEqual([["/usr/bin/sudo", ["-n", "--", "/usr/bin/apt-get", "update"]]]);
    expect(asked).toBe(0);
    expect(readAudit(5, file)[0]).toMatchObject({ command: "/usr/bin/apt-get update", via: "sudo -n", ok: true, allowedBy: "/usr/bin/apt-get update" });
  });

  it("still refuses anything not on the list, and logs it, running nothing", async () => {
    let ran = 0;
    const file = auditTo();
    const deps = { sudoBin: () => "/usr/bin/sudo", exec: (async () => { ran++; return { stdout: "" }; }) as never, auditTo: file };
    const s = settings(["/usr/bin/apt-get update", "/usr/bin/apt-get install -y *"]);
    expect(await runAdminCommand("/usr/bin/rm -rf /", s, deps)).toMatchObject({ ok: false, error: expect.stringMatching(/not an allowed/) });
    // Options and paths after a " *" prefix are not plain operands.
    expect(await runAdminCommand("/usr/bin/apt-get install -y -o APT::Update::Pre-Invoke::=/bin/sh curl", s, deps)).toMatchObject({ ok: false });
    expect(await runAdminCommand("/usr/bin/apt-get install -y /tmp/evil.deb", s, deps)).toMatchObject({ ok: false });
    expect(await runAdminCommand("/usr/bin/apt-get update", settings(["/usr/bin/apt-get update"], true, false), deps)).toMatchObject({ ok: false, error: expect.stringMatching(/turned off/) });
    expect(ran).toBe(0);
    expect(readAudit(10, file).map((e) => e.ok)).toEqual([false, false, false, false]);
  });

  it("a line sudoers has not granted yet fails with how to grant it, and does not fall back to a prompt", async () => {
    let prompted = 0;
    const file = auditTo();
    const r = await runAdminCommand("/usr/bin/apt-get update", settings(["/usr/bin/apt-get update"]), {
      pkexec: async () => { prompted++; return "/usr/bin/pkexec"; },
      sudoBin: () => "/usr/bin/sudo",
      exec: (async () => { throw Object.assign(new Error("exit 1"), { code: 1, stderr: "sudo: a password is required\n" }); }) as never,
      auditTo: file,
    });
    expect(r).toMatchObject({ ok: false, exitCode: 1, error: expect.stringMatching(/sync-sudoers/) });
    expect(prompted).toBe(0);
    expect(readAudit(1, file)[0]).toMatchObject({ via: "sudo -n", ok: false, error: "not in sudoers" });
  });

  it("shells and interpreters keep asking for a password even with passwordless on", async () => {
    const calls: Array<[string, string[]]> = [];
    await runAdminCommand("/bin/bash /home/zach/fix.sh", settings(["/bin/bash /home/zach/fix.sh"]), {
      pkexec: async () => "/usr/bin/pkexec", sudoBin: () => "/usr/bin/sudo",
      exec: (async (cmd: string, args: string[]) => { calls.push([cmd, args]); return { stdout: "" }; }) as never, auditTo: auditTo(),
    });
    expect(calls).toEqual([["/usr/bin/pkexec", ["/bin/bash", "/home/zach/fix.sh"]]]);
  });

  it("no sudo installed: says so, runs nothing", async () => {
    const r = await runAdminCommand("/usr/bin/apt-get update", settings(["/usr/bin/apt-get update"]), { sudoBin: () => null, auditTo: auditTo() });
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/need sudo/) });
  });
});

describe("wildcard entries allow plain operands only", () => {
  it("package and unit names yes; options and paths no", () => {
    expect(plainOperand("curl")).toBe(true);
    expect(plainOperand("libfoo1.2+dfsg=1.0-1")).toBe(true);
    expect(plainOperand("-o")).toBe(false);
    expect(plainOperand("--allow-unauthenticated")).toBe(false);
    expect(plainOperand("./x.deb")).toBe(false);
    expect(plainOperand("/etc/shadow")).toBe(false);
    const allowed = ["/usr/bin/apt-get install -y *"];
    expect(commandAllowed(splitCommand("/usr/bin/apt-get install -y curl git"), allowed)).toBe("/usr/bin/apt-get install -y *");
    expect(commandAllowed(splitCommand("/usr/bin/apt-get install -y curl --reinstall"), allowed)).toBeNull();
  });
});

describe("sudoers drop-in", () => {
  const live = ["/usr/bin/apt-get update", "/usr/bin/apt-get install -y *", "/usr/bin/systemctl restart NetworkManager", "/usr/bin/calamares"];

  it("writes one NOPASSWD rule per approved line, for that user only", () => {
    const plan = sudoersFor(settings(live), "user");
    expect(plan.granted).toEqual(live);
    expect(plan.skipped).toEqual([]);
    const rules = plan.content!.split("\n").filter((l) => l && !l.startsWith("#"));
    expect(rules).toEqual([
      "user ALL=(root) NOPASSWD: /usr/bin/apt-get update",
      "user ALL=(root) NOPASSWD: /usr/bin/apt-get ^install -y( [^-/ ][^/ ]*( [^-/ ][^/ ]*)*)?$",
      "user ALL=(root) NOPASSWD: /usr/bin/systemctl restart NetworkManager",
      'user ALL=(root) NOPASSWD: /usr/bin/calamares ""',
    ]);
    expect(plan.content).not.toMatch(/NOPASSWD:\s*ALL/);
  });

  it("a bare program means no arguments, and sudoers-special characters are escaped or refused", () => {
    expect(sudoersCommand("/usr/bin/calamares")).toBe('/usr/bin/calamares ""');
    expect(sudoersCommand("/usr/sbin/ufw allow 22")).toBe("/usr/sbin/ufw allow 22");
    expect(sudoersCommand("/usr/bin/timedatectl set-timezone America/New_York")).toBe("/usr/bin/timedatectl set-timezone America/New_York");
    expect(sudoersCommand("/usr/bin/foo key=value a:b")).toBe("/usr/bin/foo key\\=value a\\:b");
    expect(sudoersCommand("/usr/bin/systemctl restart *")).toBe("/usr/bin/systemctl ^restart( [^-/ ][^/ ]*( [^-/ ][^/ ]*)*)?$");
    expect(sudoersCommand("/usr/sbin/reboot *")).toBe("/usr/sbin/reboot ^([^-/ ][^/ ]*( [^-/ ][^/ ]*)*)?$");
    expect(sudoersCommand("/usr/bin/foo v1.2 *")).toBe("/usr/bin/foo ^v1[.]2( [^-/ ][^/ ]*( [^-/ ][^/ ]*)*)?$");
    expect(sudoersRefusal("/usr/bin/foo a=b *")).toMatch(/specially/);
  });

  it("never grants shells, interpreters or file-writers, even as exact lines", () => {
    for (const e of ["/bin/bash /home/zach/fix.sh", "/usr/bin/python3 /opt/x.py", "/usr/bin/node /opt/neuroclaw/x.js", "/usr/bin/tee /etc/hosts", "/usr/bin/vim /etc/hosts", "/usr/bin/sudo -l", "/usr/bin/find . -name x", "/usr/bin/systemd-run id"]) {
      expect(sudoersRefusal(e), e).toMatch(/root shell|any file/);
    }
    const plan = sudoersFor(settings(["/bin/bash /home/zach/fix.sh", "/usr/bin/apt-get update"]), "zach");
    expect(plan.granted).toEqual(["/usr/bin/apt-get update"]);
    expect(plan.skipped.map((s) => s.entry)).toEqual(["/bin/bash /home/zach/fix.sh"]);
  });

  it("grants nothing (no file) when passwordless or the broker is off, or nothing is grantable", () => {
    expect(sudoersFor(settings(live, false), "user").content).toBeNull();
    expect(sudoersFor(settings(live, true, false), "user").content).toBeNull();
    expect(sudoersFor(settings(["/bin/sh /x"]), "user").content).toBeNull();
    expect(sudoersFor(settings([]), "user").content).toBeNull();
  });

  it("refuses root and odd user names", () => {
    expect(() => sudoersFor(settings(live), "root")).toThrow();
    expect(() => sudoersFor(settings(live), "user ALL=(ALL) NOPASSWD: ALL #")).toThrow();
    expect(() => sudoersFor(settings(live), "%sudo")).toThrow();
  });
});
