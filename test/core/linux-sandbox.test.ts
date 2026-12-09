import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEVICES,
  FEATURES,
  FLATPAK_PERMISSION_REFERENCE,
  PORTALS,
  PortalPermissionStore,
  SOCKETS,
  SUBSYSTEMS,
  XDG_SYSTEM_DIRS,
  XDG_USER_DIRS,
  checkSandbox,
  parseFlatpakKeyfile,
  parseSandboxFlags,
  readXdgUserDirs,
  requestPortal,
  sandboxRequestsFor,
  toFlatpakKeyfile,
  toSandboxFlags,
  linuxSandboxEnabled,
  type SandboxEnvironment,
} from "../../plugins/linux-sandbox.js";
import { getLinuxPermissionTool, type LinuxToolCallContext } from "../../plugins/linux-permission-tools.js";
import { flatpakPermissionsAdapter, loadSandboxFile } from "../../models && skills/core/linux-sandbox-store.js";

function fakeHome() {
  const home = mkdtempSync(path.join(os.tmpdir(), "nc-sandbox-"));
  const env: SandboxEnvironment = {
    home,
    xdg: {
      ...readXdgUserDirs(home, path.join(home, ".config")),
      "xdg-config": path.join(home, ".config"),
      "xdg-cache": path.join(home, ".cache"),
      "xdg-data": path.join(home, ".local/share"),
      "xdg-run": path.join(home, "run"),
    },
    waylandAvailable: true,
  };
  return { home, env };
}

describe("Flatpak permissions reference", () => {
  it("lists every item of all eight sections", () => {
    const flags = FLATPAK_PERMISSION_REFERENCE.map((r) => r.flag);
    for (const s of SUBSYSTEMS) expect(flags).toContain(`--share=${s}`);
    for (const s of SOCKETS) expect(flags).toContain(`--socket=${s}`);
    for (const d of DEVICES) expect(flags).toContain(`--device=${d}`);
    for (const f of FEATURES) expect(flags).toContain(`--allow=${f}`);
    for (const x of ["host", "host-os", "host-etc", "home", ...XDG_USER_DIRS, "xdg-config", "xdg-cache", "xdg-data"]) expect(flags).toContain(`--filesystem=${x}`);
    expect(flags).toContain("--filesystem=xdg-run/<path>");
    for (const m of ["rw", "ro", "create"]) expect(flags).toContain(`--filesystem=<target>:${m}`);
    for (const d of ["--talk-name=<name>", "--own-name=<name>", "--system-talk-name=<name>", "--system-own-name=<name>", "--usb=<query>"]) expect(flags).toContain(d);
    for (const p of PORTALS) expect(flags).toContain(`portal:${p}`);
    expect(new Set(FLATPAK_PERMISSION_REFERENCE.map((r) => r.section)).size).toBe(8);
    expect(XDG_SYSTEM_DIRS).toContain("xdg-run");
  });

  it("every fixed value parses, and nothing else does", () => {
    const all = [
      ...SUBSYSTEMS.map((s) => `--share=${s}`), ...SOCKETS.map((s) => `--socket=${s}`),
      ...DEVICES.map((d) => `--device=${d}`), ...FEATURES.map((f) => `--allow=${f}`),
    ];
    const perms = parseSandboxFlags(all);
    expect(toSandboxFlags(perms)).toEqual(all);
    expect(() => parseSandboxFlags(["--socket=telepathy"])).toThrow(/not a Flatpak permission/);
    expect(() => parseSandboxFlags(["--filesystem=relative/dir"])).toThrow(/not a filesystem target/);
    expect(() => parseSandboxFlags(["--filesystem=~/a/../b"])).toThrow(/\.\./);
    expect(() => parseSandboxFlags(["--filesystem=home:rx"])).toThrow(/modifier/);
    expect(() => parseSandboxFlags(["--talk-name=notadbusname"])).toThrow(/D-Bus name/);
    expect(() => parseSandboxFlags(["--usb=vnd:xyz"])).toThrow(/USB query/);
    expect(() => parseSandboxFlags(["--frobnicate=1"])).toThrow(/not a Flatpak permission flag/);
  });

  it("revoking flags take away what an earlier flag gave", () => {
    const perms = parseSandboxFlags(["--share=network", "--unshare=network", "--socket=x11", "--nosocket=x11", "--device=dri", "--nodevice=dri", "--allow=devel", "--disallow=devel"]);
    expect(toSandboxFlags(perms)).toEqual([]);
  });
});

describe("checking requests", () => {
  it("subsystems, sockets, devices and features", () => {
    const { env } = fakeHome();
    const perms = parseSandboxFlags(["--share=network", "--socket=fallback-x11", "--device=all", "--allow=bluetooth"]);
    expect(checkSandbox(perms, { kind: "share", name: "network" }, env).allowed).toBe(true);
    expect(checkSandbox(perms, { kind: "share", name: "ipc" }, env)).toMatchObject({ allowed: false, needs: "--share=ipc" });
    // fallback-x11 is X11 only while Wayland is missing.
    expect(checkSandbox(perms, { kind: "socket", name: "x11" }, env).allowed).toBe(false);
    expect(checkSandbox(perms, { kind: "socket", name: "x11" }, { ...env, waylandAvailable: false }).allowed).toBe(true);
    // device=all covers every device.
    expect(checkSandbox(perms, { kind: "device", name: "kvm" }, env).allowed).toBe(true);
    expect(checkSandbox(perms, { kind: "feature", name: "bluetooth" }, env).allowed).toBe(true);
    expect(checkSandbox(perms, { kind: "feature", name: "devel" }, env).allowed).toBe(false);
  });

  it("filesystem: presets, XDG folders, :ro, :create, --nofilesystem and the most specific rule", () => {
    const { home, env } = fakeHome();
    mkdirSync(path.join(home, "Downloads"), { recursive: true });
    const perms = parseSandboxFlags([
      "--filesystem=home:ro",
      "--filesystem=xdg-download",
      "--nofilesystem=~/.ssh",
      "--filesystem=~/notes:create",
      "--filesystem=xdg-run/pipewire-0",
    ]);
    const f = (p: string, access: "read" | "write" | "create") => checkSandbox(perms, { kind: "file", path: p, access }, env);
    expect(f(path.join(home, "file.txt"), "read").allowed).toBe(true);
    expect(f(path.join(home, "file.txt"), "write")).toMatchObject({ allowed: false });
    expect(f(path.join(home, "Downloads/a.pdf"), "write").allowed).toBe(true);
    expect(f(path.join(home, ".ssh/id_ed25519"), "read")).toMatchObject({ allowed: false });
    expect(f(path.join(home, "notes"), "create").allowed).toBe(true);
    expect(f(path.join(env.xdg["xdg-run"], "pipewire-0"), "write").allowed).toBe(true);
    expect(f("/etc/passwd", "read").allowed).toBe(false);
    expect(f("relative.txt", "read").allowed).toBe(false);

    const rw = parseSandboxFlags(["--filesystem=~/docs"]);
    expect(checkSandbox(rw, { kind: "file", path: path.join(home, "docs"), access: "create" }, env)).toMatchObject({ allowed: false, needs: "--filesystem=~/docs:create" });
  });

  it("a symlink cannot walk out of a granted folder", () => {
    const { home, env } = fakeHome();
    mkdirSync(path.join(home, "Documents"));
    mkdirSync(path.join(home, "secret"));
    writeFileSync(path.join(home, "secret/key"), "x");
    symlinkSync(path.join(home, "secret"), path.join(home, "Documents/link"));
    const perms = parseSandboxFlags(["--filesystem=xdg-documents"]);
    expect(checkSandbox(perms, { kind: "file", path: path.join(home, "Documents/link/key"), access: "read" }, env).allowed).toBe(false);
  });

  it("host leaves out the OS; host-os and host-etc give it back", () => {
    const { env } = fakeHome();
    const host = parseSandboxFlags(["--filesystem=host"]);
    expect(checkSandbox(host, { kind: "file", path: "/srv/data/x", access: "read" }, env).allowed).toBe(true);
    expect(checkSandbox(host, { kind: "file", path: "/usr/bin/env", access: "read" }, env).allowed).toBe(false);
    expect(checkSandbox(host, { kind: "file", path: "/etc/hosts", access: "read" }, env).allowed).toBe(false);
    const os = parseSandboxFlags(["--filesystem=host-os:ro", "--filesystem=host-etc:ro"]);
    expect(checkSandbox(os, { kind: "file", path: "/usr/bin/env", access: "read" }, env).allowed).toBe(true);
    expect(checkSandbox(os, { kind: "file", path: "/etc/hosts", access: "read" }, env).allowed).toBe(true);
    expect(checkSandbox(os, { kind: "file", path: "/etc/hosts", access: "write" }, env).allowed).toBe(false);
  });

  it("D-Bus talk and own names, wildcards, both buses", () => {
    const { env } = fakeHome();
    const perms = parseSandboxFlags(["--talk-name=org.freedesktop.Notifications", "--own-name=org.neuroclaw.*", "--system-talk-name=org.freedesktop.login1", "--talk-name=org.kde.*", "--no-talk-name=org.kde.kwalletd5"]);
    const d = (bus: "session" | "system", name: string, own = false) => checkSandbox(perms, { kind: "dbus", bus, name, own }, env).allowed;
    expect(d("session", "org.freedesktop.Notifications")).toBe(true);
    expect(d("session", "org.freedesktop.Notifications", true)).toBe(false);
    expect(d("session", "org.neuroclaw.Agent", true)).toBe(true);
    expect(d("session", "org.kde.KWin")).toBe(true);
    expect(d("session", "org.kde.kwalletd5")).toBe(false);
    expect(d("system", "org.freedesktop.login1")).toBe(true);
    expect(d("session", "org.freedesktop.login1")).toBe(false);
    expect(d("system", "org.freedesktop.NetworkManager")).toBe(false);
    expect(checkSandbox(parseSandboxFlags(["--socket=system-bus"]), { kind: "dbus", bus: "system", name: "org.x.Y" }, env).allowed).toBe(true);
  });

  it("USB enumeration queries", () => {
    const { env } = fakeHome();
    const perms = parseSandboxFlags(["--usb=vnd:0fd9", "--nousb=dev:0fd9:0099", "--usb=cls:03:01"]);
    const u = (vendor: string, product?: string, cls?: string, subclass?: string) => checkSandbox(perms, { kind: "usb", vendor, product, cls, subclass }, env).allowed;
    expect(u("0fd9", "0060")).toBe(true);
    expect(u("0fd9", "0099")).toBe(false);
    expect(u("046d", "c52b")).toBe(false);
    expect(u("046d", "c52b", "03", "01")).toBe(true);
    expect(checkSandbox(parseSandboxFlags(["--usb=all"]), { kind: "usb", vendor: "1234" }, env).allowed).toBe(true);
  });
});

describe("Flatpak keyfiles", () => {
  it("reads and writes Flatpak's own override format", () => {
    const text = [
      "[Context]",
      "shared=network;!ipc;",
      "sockets=wayland;fallback-x11;!x11;",
      "devices=dri;",
      "features=devel;",
      "filesystems=xdg-download:ro;!home;~/notes:create;",
      "",
      "[Session Bus Policy]",
      "org.freedesktop.Notifications=talk",
      "org.neuroclaw.Agent=own",
      "",
      "[System Bus Policy]",
      "org.freedesktop.login1=talk",
      "",
      "[USB Devices]",
      "enumerable-devices=vnd:0fd9;",
      "hidden-devices=dev:0fd9:0099;",
    ].join("\n");
    const perms = parseFlatpakKeyfile(text);
    expect(toSandboxFlags(perms)).toEqual([
      "--share=network", "--socket=wayland", "--socket=fallback-x11", "--device=dri", "--allow=devel",
      "--filesystem=xdg-download:ro", "--nofilesystem=home", "--filesystem=~/notes:create",
      "--talk-name=org.freedesktop.Notifications", "--own-name=org.neuroclaw.Agent",
      "--system-talk-name=org.freedesktop.login1", "--usb=vnd:0fd9", "--nousb=dev:0fd9:0099",
    ]);
    expect(toSandboxFlags(parseFlatpakKeyfile(toFlatpakKeyfile(perms)))).toEqual(toSandboxFlags(perms));
  });
});

describe("portals", () => {
  it("remembers always, forgets once, and asks when unknown", async () => {
    const store = new PortalPermissionStore();
    let asked = 0;
    const ask = async () => { asked++; return "allow-once" as const; };
    expect((await requestPortal(store, "ext", "camera", ask)).allowed).toBe(true);
    expect(store.get("ext", "camera")).toBe("ask");
    await requestPortal(store, "ext", "location", async () => "deny-always");
    expect((await requestPortal(store, "ext", "location", ask)).allowed).toBe(false);
    expect(asked).toBe(1);
    const again = PortalPermissionStore.fromJSON(store.toJSON());
    expect(again.get("ext", "location")).toBe("deny");
    again.reset("ext", "location");
    expect(again.get("ext", "location")).toBe("ask");
    expect(PortalPermissionStore.fromJSON({ ext: { telepathy: "allow" } }).toJSON()).toEqual({});
  });
});

describe("the Linux permission tools obey the sandbox", () => {
  const base = (sandboxFlags: string[] | null, adapterCalls: unknown[]): LinuxToolCallContext => {
    const { env } = fakeHome();
    return {
      platform: "linux",
      isGranted: () => true,
      requestApproval: async () => true,
      adapters: {
        "linux-file-read": async (args) => { adapterCalls.push(args); return "ok"; },
        "linux-screen-capture": async () => { adapterCalls.push("screen"); return "ok"; },
      },
      sandbox: {
        permissionsFor: () => (sandboxFlags ? parseSandboxFlags(sandboxFlags) : null),
        portals: new PortalPermissionStore(),
        askPortal: async () => "deny-once",
        environment: env,
      },
    };
  };

  it("refuses a granted, approved call outside the sandbox before the adapter runs", async () => {
    const calls: unknown[] = [];
    const ctx = base(["--filesystem=/srv/allowed:ro"], calls);
    const tool = getLinuxPermissionTool("linux_file_read")!;
    await expect(tool.execute({ path: "/etc/shadow" }, ctx, "ext")).rejects.toThrow(/Sandbox denied linux_file_read/);
    expect(calls).toEqual([]);
    await expect(tool.execute({ path: "/srv/allowed/a.txt" }, ctx, "ext")).resolves.toBe("ok");
    expect(calls).toHaveLength(1);
  });

  it("an extension with no sandbox reaches nothing; a portal the person refuses is refused", async () => {
    const calls: unknown[] = [];
    await expect(getLinuxPermissionTool("linux_file_read")!.execute({ path: "/tmp/x" }, base(null, calls), "ext")).rejects.toThrow(/declares no sandbox/);
    await expect(getLinuxPermissionTool("linux_screen_capture")!.execute({}, base([], calls), "ext")).rejects.toThrow(/portal:screencast/);
    expect(calls).toEqual([]);
  });

  it("without a sandbox host the tools behave exactly as before", async () => {
    const calls: unknown[] = [];
    const ctx = { ...base(null, calls), sandbox: undefined };
    await expect(getLinuxPermissionTool("linux_file_read")!.execute({ path: "/etc/hostname" }, ctx, "ext")).resolves.toBe("ok");
  });

  it("maps tools to the sandbox permission they need", () => {
    expect(sandboxRequestsFor("linux-gpu-access", {})).toEqual([{ kind: "device", name: "dri" }]);
    expect(sandboxRequestsFor("linux-dbus-control", { bus: "system", service: "org.freedesktop.login1" })).toEqual([{ kind: "dbus", bus: "system", name: "org.freedesktop.login1" }]);
    expect(sandboxRequestsFor("linux-usb-access", { target: "0fd9:0060" })).toEqual([{ kind: "device", name: "usb" }, { kind: "usb", vendor: "0fd9", product: "0060" }]);
    expect(sandboxRequestsFor("linux-ssh-agent", {})).toEqual([{ kind: "socket", name: "ssh-auth" }]);
    expect(sandboxRequestsFor("linux-process-trace", {})).toEqual([{ kind: "feature", name: "devel" }]);
  });

  it("is off unless NEUROCLAW_LINUX_SANDBOX is set", () => {
    expect(linuxSandboxEnabled({})).toBe(false);
    expect(linuxSandboxEnabled({ NEUROCLAW_LINUX_SANDBOX: "1" })).toBe(true);
  });
});

describe("the sandbox store and the linux_flatpak_permissions adapter", () => {
  it("sets, grants, shows and drops bad entries", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "nc-sandbox-store-"));
    const file = path.join(dir, "linux-sandbox.json");
    const adapter = flatpakPermissionsAdapter(file);
    expect(await adapter({ action: "set", target: "ext", flags: ["--share=network"] })).toMatchObject({ ok: true });
    expect(await adapter({ action: "grant", target: "ext", flags: ["--filesystem=xdg-download:ro"] })).toMatchObject({ flags: ["--share=network", "--filesystem=xdg-download:ro"] });
    expect(await adapter({ action: "show", target: "ext" })).toMatchObject({ flags: ["--share=network", "--filesystem=xdg-download:ro"] });
    await expect(adapter({ action: "set", target: "ext", flags: ["--socket=nope"] })).rejects.toThrow();
    const saved = JSON.parse(readFileSync(file, "utf8"));
    saved.extensions.bad = ["--device=everything"];
    writeFileSync(file, JSON.stringify(saved));
    const state = loadSandboxFile(file);
    expect(state.extensions.bad).toBeUndefined();
    expect(state.problems[0]).toMatch(/bad/);
    expect(await adapter({ action: "check", flags: ["--filesystem=home:ro"] })).toMatchObject({ ok: true, keyfile: expect.stringContaining("filesystems=home:ro;") });
  });
});
