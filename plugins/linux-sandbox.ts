/**
 * Flatpak-style sandbox permissions for NeuroClaw on Linux.
 *
 * The Linux permission tools (linux-permission-tools.ts) say WHICH kind of
 * operation an extension may ask for ("read a file", "talk on D-Bus"). This
 * file adds the second half that Flatpak has and NeuroClaw did not: WHERE and
 * WHAT that operation may reach. An extension granted "linux-file-read" with a
 * sandbox of `--filesystem=xdg-documents:ro` can read the Documents folder and
 * nothing else; one granted "linux-dbus-control" with `--talk-name=org.freedesktop.Notifications`
 * can call that one service.
 *
 * The vocabulary is Flatpak's own, all eight sections of its permissions
 * reference, so a person who knows Flatpak already knows these, and the same
 * permissions read from and write to a real Flatpak override file:
 *
 *   1. subsystems   --share= / --unshare=          network, ipc
 *   2. sockets      --socket= / --nosocket=        x11, wayland, fallback-x11, pulseaudio, ...
 *   3. devices      --device= / --nodevice=        dri, input, kvm, shm, usb, all
 *   4. features     --allow= / --disallow=         devel, multiarch, bluetooth, canbus, per-app-dev-shm
 *   5. filesystem   --filesystem= / --nofilesystem= presets, XDG dirs, paths, :ro / :rw / :create
 *   6. D-Bus        --talk-name= --own-name= --system-talk-name= --system-own-name=
 *   7. USB          --usb= / --nousb=              all, vnd:XXXX, dev:XXXX:YYYY, cls:CC:SS
 *   8. portals      asked at the moment of use and remembered per app, like
 *                   xdg-desktop-portal's permission store
 *
 * Default is deny: an empty sandbox reaches nothing. Everything here is plain
 * Node built-ins; nothing runs a shell, and nothing calls the flatpak binary.
 */

import { existsSync, readFileSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ExtensionPermission } from "../plugin_manager/types.js";

// ---------------------------------------------------------------------------
// 1-4, 8: the fixed vocabulary
// ---------------------------------------------------------------------------

export const SUBSYSTEMS = ["network", "ipc"] as const;
export const SOCKETS = [
  "x11", "wayland", "fallback-x11", "pulseaudio", "session-bus", "system-bus",
  "ssh-auth", "pcsc", "cups", "gpg-agent", "inherit-wayland-socket",
] as const;
export const DEVICES = ["dri", "input", "kvm", "shm", "usb", "all"] as const;
export const FEATURES = ["devel", "multiarch", "bluetooth", "canbus", "per-app-dev-shm"] as const;
export const FILESYSTEM_PRESETS = ["host", "host-os", "host-etc", "home"] as const;
export const XDG_USER_DIRS = [
  "xdg-desktop", "xdg-documents", "xdg-download", "xdg-music",
  "xdg-pictures", "xdg-public-share", "xdg-videos", "xdg-templates",
] as const;
export const XDG_SYSTEM_DIRS = ["xdg-config", "xdg-cache", "xdg-data", "xdg-run"] as const;
export const FILESYSTEM_MODES = ["rw", "ro", "create"] as const;
export const PORTALS = [
  // Files & folders
  "file-chooser", "drag-and-drop",
  // Hardware & media
  "camera", "microphone", "screencast", "remote-desktop",
  // System integration
  "background", "autostart", "notifications", "location", "print", "global-shortcuts",
] as const;

export type Subsystem = (typeof SUBSYSTEMS)[number];
export type Socket = (typeof SOCKETS)[number];
export type Device = (typeof DEVICES)[number];
export type Feature = (typeof FEATURES)[number];
export type FilesystemMode = (typeof FILESYSTEM_MODES)[number];
export type Portal = (typeof PORTALS)[number];

export interface ReferenceEntry {
  section: "subsystems" | "sockets" | "devices" | "features" | "filesystem" | "dbus" | "usb" | "portals";
  /** The Flatpak flag that grants it, e.g. "--socket=wayland". */
  flag: string;
  /** The flag that takes it away, where Flatpak has one. */
  revoke?: string;
  description: string;
  /** Weakens isolation a lot; shown with a warning and never granted by default. */
  broad?: boolean;
}

/** The whole Flatpak permissions reference, as data the Settings page and the AI can list. */
export const FLATPAK_PERMISSION_REFERENCE: readonly ReferenceEntry[] = [
  { section: "subsystems", flag: "--share=network", revoke: "--unshare=network", description: "Internet and local network access" },
  { section: "subsystems", flag: "--share=ipc", revoke: "--unshare=ipc", description: "Inter-process communication namespace (X11 shared memory)" },

  { section: "sockets", flag: "--socket=x11", revoke: "--nosocket=x11", description: "X11 display server" },
  { section: "sockets", flag: "--socket=wayland", revoke: "--nosocket=wayland", description: "Wayland display server" },
  { section: "sockets", flag: "--socket=fallback-x11", revoke: "--nosocket=fallback-x11", description: "X11 only if Wayland is unavailable" },
  { section: "sockets", flag: "--socket=pulseaudio", revoke: "--nosocket=pulseaudio", description: "Audio playback and recording (PulseAudio / PipeWire)" },
  { section: "sockets", flag: "--socket=session-bus", revoke: "--nosocket=session-bus", description: "Full D-Bus session bus access", broad: true },
  { section: "sockets", flag: "--socket=system-bus", revoke: "--nosocket=system-bus", description: "Full D-Bus system bus access", broad: true },
  { section: "sockets", flag: "--socket=ssh-auth", revoke: "--nosocket=ssh-auth", description: "Host SSH agent" },
  { section: "sockets", flag: "--socket=pcsc", revoke: "--nosocket=pcsc", description: "Smart cards (e.g. YubiKey)" },
  { section: "sockets", flag: "--socket=cups", revoke: "--nosocket=cups", description: "CUPS printing daemon" },
  { section: "sockets", flag: "--socket=gpg-agent", revoke: "--nosocket=gpg-agent", description: "Host GPG agent" },
  { section: "sockets", flag: "--socket=inherit-wayland-socket", revoke: "--nosocket=inherit-wayland-socket", description: "Pass the existing Wayland socket to child processes" },

  { section: "devices", flag: "--device=dri", revoke: "--nodevice=dri", description: "GPU acceleration (OpenGL / Vulkan)" },
  { section: "devices", flag: "--device=input", revoke: "--nodevice=input", description: "Game controllers, joysticks, drawing tablets" },
  { section: "devices", flag: "--device=kvm", revoke: "--nodevice=kvm", description: "Hardware virtualization (/dev/kvm)" },
  { section: "devices", flag: "--device=shm", revoke: "--nodevice=shm", description: "Shared memory (/dev/shm)" },
  { section: "devices", flag: "--device=usb", revoke: "--nodevice=usb", description: "Raw USB device access" },
  { section: "devices", flag: "--device=all", revoke: "--nodevice=all", description: "All host /dev devices (weakens isolation)", broad: true },

  { section: "features", flag: "--allow=devel", revoke: "--disallow=devel", description: "Debugging and profiling syscalls (ptrace, perf)" },
  { section: "features", flag: "--allow=multiarch", revoke: "--disallow=multiarch", description: "32-bit binaries and libraries on 64-bit systems" },
  { section: "features", flag: "--allow=bluetooth", revoke: "--disallow=bluetooth", description: "Bluetooth sockets (AF_BLUETOOTH)" },
  { section: "features", flag: "--allow=canbus", revoke: "--disallow=canbus", description: "Controller Area Network (CAN) bus sockets" },
  { section: "features", flag: "--allow=per-app-dev-shm", revoke: "--disallow=per-app-dev-shm", description: "Shared /dev/shm directory per app" },

  { section: "filesystem", flag: "--filesystem=host", revoke: "--nofilesystem=host", description: "Every host folder except the OS's own (/usr, /etc, /proc, /sys, /dev ...)", broad: true },
  { section: "filesystem", flag: "--filesystem=host-os", revoke: "--nofilesystem=host-os", description: "The host OS's programs and libraries (/usr, /bin, /sbin, /lib*)" },
  { section: "filesystem", flag: "--filesystem=host-etc", revoke: "--nofilesystem=host-etc", description: "The host's /etc" },
  { section: "filesystem", flag: "--filesystem=home", revoke: "--nofilesystem=home", description: "The whole home folder", broad: true },
  { section: "filesystem", flag: "--filesystem=xdg-desktop", revoke: "--nofilesystem=xdg-desktop", description: "Desktop folder" },
  { section: "filesystem", flag: "--filesystem=xdg-documents", revoke: "--nofilesystem=xdg-documents", description: "Documents folder" },
  { section: "filesystem", flag: "--filesystem=xdg-download", revoke: "--nofilesystem=xdg-download", description: "Downloads folder" },
  { section: "filesystem", flag: "--filesystem=xdg-music", revoke: "--nofilesystem=xdg-music", description: "Music folder" },
  { section: "filesystem", flag: "--filesystem=xdg-pictures", revoke: "--nofilesystem=xdg-pictures", description: "Pictures folder" },
  { section: "filesystem", flag: "--filesystem=xdg-public-share", revoke: "--nofilesystem=xdg-public-share", description: "Public folder" },
  { section: "filesystem", flag: "--filesystem=xdg-videos", revoke: "--nofilesystem=xdg-videos", description: "Videos folder" },
  { section: "filesystem", flag: "--filesystem=xdg-templates", revoke: "--nofilesystem=xdg-templates", description: "Templates folder" },
  { section: "filesystem", flag: "--filesystem=xdg-config", revoke: "--nofilesystem=xdg-config", description: "~/.config (or $XDG_CONFIG_HOME)" },
  { section: "filesystem", flag: "--filesystem=xdg-cache", revoke: "--nofilesystem=xdg-cache", description: "~/.cache (or $XDG_CACHE_HOME)" },
  { section: "filesystem", flag: "--filesystem=xdg-data", revoke: "--nofilesystem=xdg-data", description: "~/.local/share (or $XDG_DATA_HOME)" },
  { section: "filesystem", flag: "--filesystem=xdg-run/<path>", revoke: "--nofilesystem=xdg-run/<path>", description: "A path under $XDG_RUNTIME_DIR" },
  { section: "filesystem", flag: "--filesystem=/path/to/dir", revoke: "--nofilesystem=/path/to/dir", description: "A custom absolute path" },
  { section: "filesystem", flag: "--filesystem=~/dir", revoke: "--nofilesystem=~/dir", description: "A custom path in the home folder" },
  { section: "filesystem", flag: "--filesystem=<target>:rw", description: "Modifier: read and write (the default)" },
  { section: "filesystem", flag: "--filesystem=<target>:ro", description: "Modifier: read only" },
  { section: "filesystem", flag: "--filesystem=<target>:create", description: "Modifier: read and write, and create the folder if it is missing" },

  { section: "dbus", flag: "--talk-name=<name>", revoke: "--no-talk-name=<name>", description: "Talk to one service on the session bus (org.foo.* allowed)" },
  { section: "dbus", flag: "--own-name=<name>", revoke: "--no-own-name=<name>", description: "Own one name on the session bus (implies talk)" },
  { section: "dbus", flag: "--system-talk-name=<name>", revoke: "--no-system-talk-name=<name>", description: "Talk to one service on the system bus" },
  { section: "dbus", flag: "--system-own-name=<name>", revoke: "--no-system-own-name=<name>", description: "Own one name on the system bus (implies talk)" },

  { section: "usb", flag: "--usb=<query>", revoke: "--nousb=<query>", description: "Which USB devices the USB portal may list: all, vnd:0fd9, dev:0fd9:0060, cls:03:01" },

  { section: "portals", flag: "portal:file-chooser", description: "Files & folders: one file or folder the person picks" },
  { section: "portals", flag: "portal:drag-and-drop", description: "Files & folders: files the person drops on the app" },
  { section: "portals", flag: "portal:camera", description: "Hardware & media: the camera" },
  { section: "portals", flag: "portal:microphone", description: "Hardware & media: the microphone" },
  { section: "portals", flag: "portal:screencast", description: "Hardware & media: record the screen or a window" },
  { section: "portals", flag: "portal:remote-desktop", description: "Hardware & media: control the pointer and keyboard" },
  { section: "portals", flag: "portal:background", description: "System integration: keep running in the background" },
  { section: "portals", flag: "portal:autostart", description: "System integration: start when the person signs in" },
  { section: "portals", flag: "portal:notifications", description: "System integration: show notifications" },
  { section: "portals", flag: "portal:location", description: "System integration: the device's location" },
  { section: "portals", flag: "portal:print", description: "System integration: print through the print dialog" },
  { section: "portals", flag: "portal:global-shortcuts", description: "System integration: keyboard shortcuts that work in every app" },
];

// ---------------------------------------------------------------------------
// The permission set
// ---------------------------------------------------------------------------

export interface FilesystemEntry {
  /** As written: "home", "xdg-download/books", "~/notes", "/srv/data". */
  target: string;
  /** "rw" (default), "ro", "create", or "deny" for --nofilesystem. */
  mode: FilesystemMode | "deny";
}

export interface UsbRule {
  kind: "all" | "vnd" | "dev" | "cls";
  vendor?: string;
  product?: string;
  /** For cls: class and optional subclass, two hex digits each. */
  cls?: string;
  subclass?: string;
}

export interface SandboxPermissions {
  shared: Set<Subsystem>;
  sockets: Set<Socket>;
  devices: Set<Device>;
  features: Set<Feature>;
  filesystems: FilesystemEntry[];
  dbus: {
    talk: Map<string, "talk" | "own" | "none">;
    system: Map<string, "talk" | "own" | "none">;
  };
  usb: { allow: UsbRule[]; deny: UsbRule[] };
}

export function emptySandbox(): SandboxPermissions {
  return {
    shared: new Set(),
    sockets: new Set(),
    devices: new Set(),
    features: new Set(),
    filesystems: [],
    dbus: { talk: new Map(), system: new Map() },
    usb: { allow: [], deny: [] },
  };
}

export class SandboxFlagError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SandboxFlagError";
  }
}

const DBUS_NAME = /^(?:[A-Za-z_][A-Za-z0-9_-]*)(?:\.[A-Za-z_][A-Za-z0-9_-]*)+(?:\.\*)?$/;
const HEX4 = /^[0-9a-fA-F]{4}$/;
const HEX2 = /^[0-9a-fA-F]{2}$/;

function oneOf<T extends string>(list: readonly T[], value: string, flag: string): T {
  if ((list as readonly string[]).includes(value)) return value as T;
  throw new SandboxFlagError(`${flag}=${value} is not a Flatpak permission; expected one of ${list.join(", ")}.`);
}

/** Check a filesystem target (without its :mode) and return it, or throw. */
export function validateFilesystemTarget(target: string): string {
  if (!target) throw new SandboxFlagError("A filesystem target is empty.");
  if (target.split("/").includes("..")) throw new SandboxFlagError(`"${target}" contains "..": write the folder out in full.`);
  if ((FILESYSTEM_PRESETS as readonly string[]).includes(target)) return target;
  const head = target.split("/")[0];
  if ((XDG_USER_DIRS as readonly string[]).includes(head) || (XDG_SYSTEM_DIRS as readonly string[]).includes(head)) {
    if (head === "xdg-run" && target === "xdg-run") throw new SandboxFlagError("xdg-run needs a path, e.g. xdg-run/pipewire-0.");
    return target;
  }
  if (target.startsWith("/") || target === "~" || target.startsWith("~/")) return target;
  throw new SandboxFlagError(`"${target}" is not a filesystem target: use host, host-os, host-etc, home, an xdg-* folder, /abs/path or ~/path.`);
}

export function parseUsbQuery(query: string): UsbRule {
  if (query === "all") return { kind: "all" };
  const parts = query.split(":");
  if (parts[0] === "vnd" && parts.length === 2 && HEX4.test(parts[1])) return { kind: "vnd", vendor: parts[1].toLowerCase() };
  if (parts[0] === "dev" && parts.length === 3 && HEX4.test(parts[1]) && HEX4.test(parts[2])) {
    return { kind: "dev", vendor: parts[1].toLowerCase(), product: parts[2].toLowerCase() };
  }
  if (parts[0] === "cls" && (parts.length === 2 || parts.length === 3) && HEX2.test(parts[1]) && (parts.length === 2 || HEX2.test(parts[2]) || parts[2] === "*")) {
    return { kind: "cls", cls: parts[1].toLowerCase(), subclass: parts[2] && parts[2] !== "*" ? parts[2].toLowerCase() : undefined };
  }
  throw new SandboxFlagError(`"${query}" is not a USB query: use all, vnd:VVVV, dev:VVVV:PPPP or cls:CC[:SS] (hex).`);
}

function usbQueryText(rule: UsbRule): string {
  if (rule.kind === "all") return "all";
  if (rule.kind === "vnd") return `vnd:${rule.vendor}`;
  if (rule.kind === "dev") return `dev:${rule.vendor}:${rule.product}`;
  return `cls:${rule.cls}${rule.subclass ? `:${rule.subclass}` : ""}`;
}

/** Apply one Flatpak flag to a permission set, in place. Later flags override earlier ones, as in Flatpak. */
export function applySandboxFlag(perms: SandboxPermissions, raw: string): void {
  const flag = raw.trim();
  const eq = flag.indexOf("=");
  if (!flag.startsWith("--") || eq < 0) throw new SandboxFlagError(`"${raw}" is not a Flatpak permission flag (expected --name=value).`);
  const name = flag.slice(2, eq);
  const value = flag.slice(eq + 1);
  switch (name) {
    case "share": perms.shared.add(oneOf(SUBSYSTEMS, value, "--share")); return;
    case "unshare": perms.shared.delete(oneOf(SUBSYSTEMS, value, "--unshare")); return;
    case "socket": perms.sockets.add(oneOf(SOCKETS, value, "--socket")); return;
    case "nosocket": perms.sockets.delete(oneOf(SOCKETS, value, "--nosocket")); return;
    case "device": perms.devices.add(oneOf(DEVICES, value, "--device")); return;
    case "nodevice": perms.devices.delete(oneOf(DEVICES, value, "--nodevice")); return;
    case "allow": perms.features.add(oneOf(FEATURES, value, "--allow")); return;
    case "disallow": perms.features.delete(oneOf(FEATURES, value, "--disallow")); return;
    case "filesystem":
    case "nofilesystem": {
      let target = value;
      let mode: FilesystemMode | "deny" = "rw";
      const colon = value.lastIndexOf(":");
      if (colon > 0) {
        const suffix = value.slice(colon + 1);
        if (!(FILESYSTEM_MODES as readonly string[]).includes(suffix)) {
          throw new SandboxFlagError(`":${suffix}" is not a filesystem modifier; use :rw, :ro or :create.`);
        }
        target = value.slice(0, colon);
        mode = suffix as FilesystemMode;
      }
      target = validateFilesystemTarget(target.replace(/\/+$/, "") || "/");
      if (name === "nofilesystem") {
        if (colon > 0) throw new SandboxFlagError("--nofilesystem takes no :rw/:ro/:create modifier.");
        mode = "deny";
      }
      // One entry per target: the last flag for a target wins.
      perms.filesystems = perms.filesystems.filter((entry) => entry.target !== target);
      perms.filesystems.push({ target, mode });
      return;
    }
    case "talk-name": case "own-name": case "no-talk-name":
    case "system-talk-name": case "system-own-name": case "no-system-talk-name": {
      if (!DBUS_NAME.test(value)) throw new SandboxFlagError(`"${value}" is not a D-Bus name (e.g. org.freedesktop.Notifications or org.kde.*).`);
      const map = name.includes("system") ? perms.dbus.system : perms.dbus.talk;
      map.set(value, name.startsWith("no-") ? "none" : name.endsWith("own-name") ? "own" : "talk");
      return;
    }
    case "usb": perms.usb.allow.push(parseUsbQuery(value)); return;
    case "nousb": perms.usb.deny.push(parseUsbQuery(value)); return;
    default:
      throw new SandboxFlagError(`--${name} is not a Flatpak permission flag.`);
  }
}

/** Parse a list of Flatpak flags ("--share=network", "--filesystem=xdg-download:ro", ...). Throws on anything unknown. */
export function parseSandboxFlags(flags: readonly string[]): SandboxPermissions {
  const perms = emptySandbox();
  for (const flag of flags) applySandboxFlag(perms, flag);
  return perms;
}

/** The canonical flag list for a permission set: what `flatpak run` / `flatpak override` would take. */
export function toSandboxFlags(perms: SandboxPermissions): string[] {
  const out: string[] = [];
  for (const s of SUBSYSTEMS) if (perms.shared.has(s)) out.push(`--share=${s}`);
  for (const s of SOCKETS) if (perms.sockets.has(s)) out.push(`--socket=${s}`);
  for (const d of DEVICES) if (perms.devices.has(d)) out.push(`--device=${d}`);
  for (const f of FEATURES) if (perms.features.has(f)) out.push(`--allow=${f}`);
  for (const fs of perms.filesystems) {
    out.push(fs.mode === "deny" ? `--nofilesystem=${fs.target}` : fs.mode === "rw" ? `--filesystem=${fs.target}` : `--filesystem=${fs.target}:${fs.mode}`);
  }
  for (const [n, p] of perms.dbus.talk) out.push(p === "own" ? `--own-name=${n}` : p === "talk" ? `--talk-name=${n}` : `--no-talk-name=${n}`);
  for (const [n, p] of perms.dbus.system) out.push(p === "own" ? `--system-own-name=${n}` : p === "talk" ? `--system-talk-name=${n}` : `--no-system-talk-name=${n}`);
  for (const r of perms.usb.allow) out.push(`--usb=${usbQueryText(r)}`);
  for (const r of perms.usb.deny) out.push(`--nousb=${usbQueryText(r)}`);
  return out;
}

// ---------------------------------------------------------------------------
// Flatpak's own file format (metadata / override keyfiles)
// ---------------------------------------------------------------------------

/**
 * Read the [Context], [Session Bus Policy], [System Bus Policy] and
 * [USB Devices] groups of a Flatpak metadata or override file (e.g.
 * ~/.local/share/flatpak/overrides/<app-id>). Negations ("!x11") become the
 * matching --no* flag. Unknown keys are ignored, as Flatpak itself does.
 */
export function parseFlatpakKeyfile(text: string): SandboxPermissions {
  const flags: string[] = [];
  let group = "";
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const header = line.match(/^\[(.+)\]$/);
    if (header) { group = header[1]; continue; }
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim();
    const items = val.split(";").map((s) => s.trim()).filter(Boolean);
    if (group === "Context") {
      const pairs: Record<string, [string, string]> = {
        shared: ["share", "unshare"], sockets: ["socket", "nosocket"], devices: ["device", "nodevice"],
        features: ["allow", "disallow"], filesystems: ["filesystem", "nofilesystem"],
      };
      const pair = pairs[key];
      if (!pair) continue;
      for (const item of items) flags.push(item.startsWith("!") ? `--${pair[1]}=${item.slice(1)}` : `--${pair[0]}=${item}`);
    } else if (group === "Session Bus Policy" || group === "System Bus Policy") {
      const sys = group.startsWith("System") ? "system-" : "";
      if (val === "talk") flags.push(`--${sys}talk-name=${key}`);
      else if (val === "own") flags.push(`--${sys}own-name=${key}`);
      else if (val === "none") flags.push(`--no-${sys}talk-name=${key}`);
    } else if (group === "USB Devices") {
      if (key === "enumerable-devices") for (const item of items) flags.push(`--usb=${item}`);
      if (key === "hidden-devices") for (const item of items) flags.push(`--nousb=${item}`);
    }
  }
  return parseSandboxFlags(flags);
}

/** Write a permission set as a Flatpak override keyfile. */
export function toFlatpakKeyfile(perms: SandboxPermissions): string {
  const lines: string[] = ["[Context]"];
  const list = (values: Iterable<string>) => Array.from(values).map((v) => `${v};`).join("");
  if (perms.shared.size) lines.push(`shared=${list(perms.shared)}`);
  if (perms.sockets.size) lines.push(`sockets=${list(perms.sockets)}`);
  if (perms.devices.size) lines.push(`devices=${list(perms.devices)}`);
  if (perms.features.size) lines.push(`features=${list(perms.features)}`);
  if (perms.filesystems.length) {
    lines.push(`filesystems=${list(perms.filesystems.map((f) => (f.mode === "deny" ? `!${f.target}` : f.mode === "rw" ? f.target : `${f.target}:${f.mode}`)))}`);
  }
  if (perms.dbus.talk.size) {
    lines.push("", "[Session Bus Policy]");
    for (const [n, p] of perms.dbus.talk) lines.push(`${n}=${p}`);
  }
  if (perms.dbus.system.size) {
    lines.push("", "[System Bus Policy]");
    for (const [n, p] of perms.dbus.system) lines.push(`${n}=${p}`);
  }
  if (perms.usb.allow.length || perms.usb.deny.length) {
    lines.push("", "[USB Devices]");
    if (perms.usb.allow.length) lines.push(`enumerable-devices=${list(perms.usb.allow.map(usbQueryText))}`);
    if (perms.usb.deny.length) lines.push(`hidden-devices=${list(perms.usb.deny.map(usbQueryText))}`);
  }
  return `${lines.join("\n")}\n`;
}

// ---------------------------------------------------------------------------
// Checking a request against a sandbox
// ---------------------------------------------------------------------------

export type SandboxRequest =
  | { kind: "share"; name: Subsystem }
  | { kind: "socket"; name: Socket }
  | { kind: "device"; name: Device }
  | { kind: "feature"; name: Feature }
  /** read = look, write = change an existing entry or make one inside a folder, create = make the granted folder itself. */
  | { kind: "file"; path: string; access: "read" | "write" | "create" }
  | { kind: "dbus"; bus: "session" | "system"; name: string; own?: boolean }
  | { kind: "usb"; vendor: string; product?: string; cls?: string; subclass?: string }
  | { kind: "portal"; name: Portal };

export interface SandboxEnvironment {
  home: string;
  /** Resolved XDG folders, keyed by the Flatpak name (xdg-download, xdg-config, xdg-run ...). */
  xdg: Record<string, string>;
  /** Whether a Wayland display is there right now (for fallback-x11). */
  waylandAvailable: boolean;
}

export interface SandboxDecision {
  allowed: boolean;
  /** Why, in words a person can act on: names the flag that would allow it. */
  reason: string;
  /** The Flatpak flag that would allow this request, when it is denied. */
  needs?: string;
}

/** Read ~/.config/user-dirs.dirs the way xdg-user-dirs writes it; fall back to the English defaults. */
export function readXdgUserDirs(home: string, configHome: string): Record<string, string> {
  const defaults: Record<string, string> = {
    "xdg-desktop": "Desktop", "xdg-documents": "Documents", "xdg-download": "Downloads", "xdg-music": "Music",
    "xdg-pictures": "Pictures", "xdg-public-share": "Public", "xdg-videos": "Videos", "xdg-templates": "Templates",
  };
  const keys: Record<string, string> = {
    XDG_DESKTOP_DIR: "xdg-desktop", XDG_DOCUMENTS_DIR: "xdg-documents", XDG_DOWNLOAD_DIR: "xdg-download", XDG_MUSIC_DIR: "xdg-music",
    XDG_PICTURES_DIR: "xdg-pictures", XDG_PUBLICSHARE_DIR: "xdg-public-share", XDG_VIDEOS_DIR: "xdg-videos", XDG_TEMPLATES_DIR: "xdg-templates",
  };
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(defaults)) out[k] = path.join(home, v);
  const file = path.join(configHome, "user-dirs.dirs");
  if (existsSync(file)) {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const m = line.match(/^\s*(XDG_[A-Z]+_DIR)\s*=\s*"(.*)"\s*$/);
      if (!m || !keys[m[1]]) continue;
      const value = m[2].replace(/^\$HOME/, home);
      if (path.isAbsolute(value)) out[keys[m[1]]] = path.normalize(value);
    }
  }
  return out;
}

export function detectSandboxEnvironment(env: NodeJS.ProcessEnv = process.env): SandboxEnvironment {
  const home = env.HOME || os.homedir();
  const configHome = env.XDG_CONFIG_HOME || path.join(home, ".config");
  return {
    home,
    xdg: {
      ...readXdgUserDirs(home, configHome),
      "xdg-config": configHome,
      "xdg-cache": env.XDG_CACHE_HOME || path.join(home, ".cache"),
      "xdg-data": env.XDG_DATA_HOME || path.join(home, ".local", "share"),
      "xdg-run": env.XDG_RUNTIME_DIR || `/run/user/${typeof process.getuid === "function" ? process.getuid() : 1000}`,
    },
    waylandAvailable: Boolean(env.WAYLAND_DISPLAY),
  };
}

const HOST_OS_DIRS = ["/usr", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/libx32"];
/** What "host" leaves out, as Flatpak does: the OS itself, /etc, and the kernel's virtual filesystems. */
const HOST_EXCLUDED = [...HOST_OS_DIRS, "/etc", "/proc", "/sys", "/dev", "/boot", "/run", "/tmp", "/var/run", "/app"];

function within(child: string, parent: string): boolean {
  if (parent === "/") return true;
  return child === parent || child.startsWith(`${parent}/`);
}

/** The real path, following symlinks of the part that exists, so a link cannot walk out of a granted folder. */
function canonical(p: string): string {
  let current = path.resolve(p);
  const tail: string[] = [];
  for (;;) {
    try {
      const real = realpathSync(current);
      return tail.length ? path.join(real, ...tail.reverse()) : real;
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return path.resolve(p);
      tail.push(path.basename(current));
      current = parent;
    }
  }
}

/** The host folders a filesystem target stands for. "host" is the one target with holes, returned in `except`. */
export function resolveFilesystemTarget(target: string, env: SandboxEnvironment): { roots: string[]; except: string[] } {
  if (target === "host") return { roots: ["/"], except: HOST_EXCLUDED };
  if (target === "host-os") return { roots: HOST_OS_DIRS, except: [] };
  if (target === "host-etc") return { roots: ["/etc"], except: [] };
  if (target === "home" || target === "~") return { roots: [env.home], except: [] };
  if (target.startsWith("~/")) return { roots: [path.join(env.home, target.slice(2))], except: [] };
  if (target.startsWith("/")) return { roots: [path.normalize(target)], except: [] };
  const [head, ...rest] = target.split("/");
  const base = env.xdg[head];
  if (!base) return { roots: [], except: [] };
  return { roots: [path.join(base, ...rest)], except: [] };
}

function usbMatches(rule: UsbRule, req: { vendor: string; product?: string; cls?: string; subclass?: string }): boolean {
  const vendor = req.vendor.toLowerCase();
  if (rule.kind === "all") return true;
  if (rule.kind === "vnd") return rule.vendor === vendor;
  if (rule.kind === "dev") return rule.vendor === vendor && rule.product === req.product?.toLowerCase();
  return rule.cls === req.cls?.toLowerCase() && (!rule.subclass || rule.subclass === req.subclass?.toLowerCase());
}

function dbusMatches(pattern: string, name: string): boolean {
  if (pattern.endsWith(".*")) {
    const prefix = pattern.slice(0, -2);
    return name === prefix || name.startsWith(`${prefix}.`);
  }
  return pattern === name;
}

const allow = (reason: string): SandboxDecision => ({ allowed: true, reason });
const deny = (reason: string, needs?: string): SandboxDecision => ({ allowed: false, reason, needs });

/**
 * Decide one request against a static sandbox. Portals are not static and are
 * always reported as "ask": use PortalPermissionStore for those.
 */
export function checkSandbox(perms: SandboxPermissions, request: SandboxRequest, env: SandboxEnvironment = detectSandboxEnvironment()): SandboxDecision {
  switch (request.kind) {
    case "share":
      return perms.shared.has(request.name) ? allow(`--share=${request.name}`) : deny(`Not shared: ${request.name}.`, `--share=${request.name}`);
    case "socket": {
      if (perms.sockets.has(request.name)) {
        if (request.name === "fallback-x11" && env.waylandAvailable) return deny("fallback-x11 gives X11 only when Wayland is not available.", "--socket=x11");
        return allow(`--socket=${request.name}`);
      }
      if (request.name === "x11" && perms.sockets.has("fallback-x11") && !env.waylandAvailable) return allow("--socket=fallback-x11 and no Wayland display");
      return deny(`No ${request.name} socket.`, `--socket=${request.name}`);
    }
    case "device":
      if (perms.devices.has(request.name)) return allow(`--device=${request.name}`);
      if (perms.devices.has("all")) return allow("--device=all");
      return deny(`No ${request.name} device.`, `--device=${request.name}`);
    case "feature":
      return perms.features.has(request.name) ? allow(`--allow=${request.name}`) : deny(`Feature ${request.name} is not allowed.`, `--allow=${request.name}`);
    case "file": {
      if (!path.isAbsolute(request.path)) return deny(`"${request.path}" is not an absolute path.`);
      const wanted = canonical(request.path);
      // The most specific granted folder decides, as in Flatpak, where a deeper
      // --nofilesystem or :ro inside a wider grant wins for its own folder.
      let best: { entry: FilesystemEntry; root: string } | null = null;
      for (const entry of perms.filesystems) {
        const { roots, except } = resolveFilesystemTarget(entry.target, env);
        for (const rawRoot of roots) {
          const root = canonical(rawRoot);
          if (!within(wanted, root)) continue;
          if (except.some((x) => within(wanted, x))) continue;
          if (!best || root.length > best.root.length) best = { entry, root };
        }
      }
      const suggestion = `--filesystem=${path.dirname(wanted)}${request.access === "read" ? ":ro" : ""}`;
      if (!best) return deny(`${wanted} is outside every folder this app may reach.`, suggestion);
      const { entry, root } = best;
      if (entry.mode === "deny") return deny(`${root} is closed by --nofilesystem=${entry.target}.`, suggestion);
      if (request.access === "read") return allow(`--filesystem=${entry.target}${entry.mode === "rw" ? "" : `:${entry.mode}`}`);
      if (entry.mode === "ro") return deny(`${entry.target} is read-only (:ro).`, `--filesystem=${entry.target}`);
      if (request.access === "create" && wanted === root && entry.mode !== "create" && !existsSync(root)) {
        return deny(`${root} does not exist and may only be created with :create.`, `--filesystem=${entry.target}:create`);
      }
      return allow(`--filesystem=${entry.target}${entry.mode === "rw" ? "" : `:${entry.mode}`}`);
    }
    case "dbus": {
      const full = request.bus === "session" ? "session-bus" : "system-bus";
      if (perms.sockets.has(full)) return allow(`--socket=${full}`);
      const map = request.bus === "session" ? perms.dbus.talk : perms.dbus.system;
      let policy: "talk" | "own" | "none" | undefined;
      let longest = -1;
      for (const [pattern, p] of map) {
        if (dbusMatches(pattern, request.name) && pattern.length > longest) { policy = p; longest = pattern.length; }
      }
      const pre = request.bus === "system" ? "system-" : "";
      const flag = `--${pre}${request.own ? "own" : "talk"}-name=${request.name}`;
      if (!policy || policy === "none") return deny(`${request.name} is not reachable on the ${request.bus} bus.`, flag);
      if (request.own && policy !== "own") return deny(`May talk to ${request.name} but not own it.`, flag);
      return allow(`--${pre}${policy}-name`);
    }
    case "usb": {
      const text = `${request.vendor}${request.product ? `:${request.product}` : ""}`;
      if (perms.usb.deny.some((r) => usbMatches(r, request))) return deny(`USB ${text} is hidden by --nousb.`);
      if (perms.usb.allow.some((r) => usbMatches(r, request))) return allow("--usb");
      return deny(`USB ${text} is not in this app's USB list.`, request.product ? `--usb=dev:${request.vendor}:${request.product}` : `--usb=vnd:${request.vendor}`);
    }
    case "portal":
      return deny(`portal:${request.name} is asked at the moment of use.`, `portal:${request.name}`);
  }
}

// ---------------------------------------------------------------------------
// 8. Dynamic portal permissions
// ---------------------------------------------------------------------------

export type PortalAnswer = "allow-once" | "allow-always" | "deny-once" | "deny-always";

/**
 * Like xdg-desktop-portal's permission store: per app, per portal, an
 * "always" answer is kept; a "once" answer is not. Unknown means ask.
 * Persistence is the host's job (toJSON / fromJSON).
 */
export class PortalPermissionStore {
  private decisions = new Map<string, Map<Portal, "allow" | "deny">>();

  get(appId: string, portal: Portal): "allow" | "deny" | "ask" {
    return this.decisions.get(appId)?.get(portal) ?? "ask";
  }

  record(appId: string, portal: Portal, answer: PortalAnswer): void {
    if (answer === "allow-once" || answer === "deny-once") return;
    let m = this.decisions.get(appId);
    if (!m) { m = new Map(); this.decisions.set(appId, m); }
    m.set(portal, answer === "allow-always" ? "allow" : "deny");
  }

  /** Forget a decision so the app is asked again (the Settings "reset" button). */
  reset(appId: string, portal?: Portal): void {
    if (portal) this.decisions.get(appId)?.delete(portal);
    else this.decisions.delete(appId);
  }

  toJSON(): Record<string, Record<string, "allow" | "deny">> {
    const out: Record<string, Record<string, "allow" | "deny">> = {};
    for (const [app, m] of this.decisions) out[app] = Object.fromEntries(m);
    return out;
  }

  static fromJSON(data: unknown): PortalPermissionStore {
    const store = new PortalPermissionStore();
    if (!data || typeof data !== "object") return store;
    for (const [app, m] of Object.entries(data as Record<string, unknown>)) {
      if (!m || typeof m !== "object") continue;
      for (const [portal, v] of Object.entries(m as Record<string, unknown>)) {
        if ((PORTALS as readonly string[]).includes(portal) && (v === "allow" || v === "deny")) {
          store.record(app, portal as Portal, v === "allow" ? "allow-always" : "deny-always");
        }
      }
    }
    return store;
  }
}

/**
 * Ask for a portal the way Flatpak apps get one: a remembered answer is used,
 * otherwise the person is asked right now. `ask` returning a plain boolean
 * counts as a one-time answer.
 */
export async function requestPortal(
  store: PortalPermissionStore,
  appId: string,
  portal: Portal,
  ask: (appId: string, portal: Portal) => Promise<PortalAnswer | boolean>,
): Promise<SandboxDecision> {
  const known = store.get(appId, portal);
  if (known === "allow") return allow(`portal:${portal} (allowed before)`);
  if (known === "deny") return deny(`portal:${portal} was refused before; reset it in Settings to be asked again.`, `portal:${portal}`);
  const raw = await ask(appId, portal);
  const answer: PortalAnswer = raw === true ? "allow-once" : raw === false ? "deny-once" : raw;
  store.record(appId, portal, answer);
  return answer.startsWith("allow") ? allow(`portal:${portal} (${answer})`) : deny(`The person refused portal:${portal}.`, `portal:${portal}`);
}

// ---------------------------------------------------------------------------
// Which sandbox permissions each Linux permission tool needs
// ---------------------------------------------------------------------------

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const file = (p: unknown, access: "read" | "write" | "create"): SandboxRequest[] => {
  const s = str(p);
  return s ? [{ kind: "file", path: s, access }] : [];
};

/** "0fd9:0060", "0fd9", "vnd:0fd9", "dev:0fd9:0060" -> a USB request. */
function usbFromTarget(target: unknown): SandboxRequest[] {
  const s = str(target);
  if (!s) return [];
  const parts = s.replace(/^(?:vnd|dev):/, "").split(":");
  if (!HEX4.test(parts[0]) || (parts[1] !== undefined && !HEX4.test(parts[1]))) return [];
  return [{ kind: "usb", vendor: parts[0], product: parts[1] }];
}

const WRITE_ACTIONS = new Set(["set", "remove", "clear", "create", "delete", "move", "write"]);

/**
 * For each Linux permission tool, the sandbox requests a call makes. A tool
 * that is not listed reaches nothing a Flatpak sandbox governs (it is still
 * behind its own grant and approval).
 */
export const SANDBOX_NEEDS: Partial<Record<ExtensionPermission, (args: Record<string, unknown>) => SandboxRequest[]>> = {
  // Filesystem
  "linux-file-read": (a) => file(a.path, "read"),
  "linux-file-metadata": (a) => file(a.path, "read"),
  "linux-file-execute": (a) => file(a.path, "read"),
  "linux-acl-read": (a) => file(a.path, "read"),
  "linux-file-write": (a) => file(a.path, "write"),
  "linux-file-create-delete": (a) => [...file(a.path, str(a.action) === "create" ? "create" : "write"), ...file(a.destination, "write")],
  "linux-chmod": (a) => file(a.path, "write"),
  "linux-chown": (a) => file(a.path, "write"),
  "linux-suid-sgid-sticky": (a) => file(a.path, a.mode === undefined ? "read" : "write"),
  "linux-acl-write": (a) => file(a.path, "write"),
  "linux-default-acl": (a) => file(a.path, "write"),
  "linux-extended-attributes": (a) => file(a.path, WRITE_ACTIONS.has(String(a.action)) ? "write" : "read"),
  "linux-immutable-append-only": (a) => file(a.path, a.action === "inspect" ? "read" : "write"),
  "linux-filesystem-watchers": (a) => file(a.path, "read"),
  "linux-file-locks": (a) => file(a.path, "write"),
  // Subsystems
  "linux-network-config": () => [{ kind: "share", name: "network" }],
  "linux-network-manager": () => [{ kind: "share", name: "network" }],
  "linux-wifi": () => [{ kind: "share", name: "network" }],
  "linux-vpn-control": () => [{ kind: "share", name: "network" }],
  "linux-mdns-discovery": () => [{ kind: "share", name: "network" }],
  "linux-network-filesystems": () => [{ kind: "share", name: "network" }],
  "linux-network-sharing": () => [{ kind: "share", name: "network" }],
  "linux-packet-capture": () => [{ kind: "share", name: "network" }],
  // Sockets
  "linux-audio-device": () => [{ kind: "socket", name: "pulseaudio" }],
  "linux-printer-access": () => [{ kind: "socket", name: "cups" }],
  "linux-print-queue-admin": () => [{ kind: "socket", name: "cups" }],
  "linux-ssh-agent": () => [{ kind: "socket", name: "ssh-auth" }],
  "linux-ssh-key-access": () => [{ kind: "socket", name: "ssh-auth" }],
  "linux-gpg-keyring": () => [{ kind: "socket", name: "gpg-agent" }],
  "linux-cryptographic-key-access": () => [{ kind: "socket", name: "pcsc" }],
  "linux-display-settings": () => [{ kind: "socket", name: "wayland" }],
  // Devices
  "linux-gpu-access": () => [{ kind: "device", name: "dri" }],
  "linux-input-monitoring": () => [{ kind: "device", name: "input" }],
  "linux-virtualization-control": () => [{ kind: "device", name: "kvm" }],
  "linux-libvirt-control": () => [{ kind: "device", name: "kvm" }],
  "linux-device-access": () => [{ kind: "device", name: "all" }],
  "linux-serial-port-access": () => [{ kind: "device", name: "all" }],
  "linux-device-node-permissions": () => [{ kind: "device", name: "all" }],
  "linux-usb-access": (a) => [{ kind: "device", name: "usb" }, ...usbFromTarget(a.target)],
  // Features
  "linux-process-trace": () => [{ kind: "feature", name: "devel" }],
  "linux-perf-events": () => [{ kind: "feature", name: "devel" }],
  "linux-bluetooth": () => [{ kind: "feature", name: "bluetooth" }],
  // D-Bus
  "linux-dbus-control": (a) => (str(a.service) ? [{ kind: "dbus", bus: a.bus === "system" ? "system" : "session", name: String(a.service) }] : []),
  // Portals
  "linux-screen-capture": () => [{ kind: "portal", name: "screencast" }],
  "linux-camera-device": () => [{ kind: "portal", name: "camera" }],
  "linux-speech-recognition": () => [{ kind: "portal", name: "microphone" }],
  "linux-keyboard-mouse-control": () => [{ kind: "portal", name: "remote-desktop" }],
  "linux-notification-control": () => [{ kind: "portal", name: "notifications" }],
};

/** The sandbox requests one tool call makes. */
export function sandboxRequestsFor(permission: ExtensionPermission, args: Record<string, unknown>): SandboxRequest[] {
  return SANDBOX_NEEDS[permission]?.(args) ?? [];
}

/** Whether NEUROCLAW_LINUX_SANDBOX turns sandbox enforcement on (off by default). */
export function linuxSandboxEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return /^(1|true|on|yes)$/i.test(env.NEUROCLAW_LINUX_SANDBOX ?? "");
}
