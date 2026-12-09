/**
 * Where NeuroClaw keeps each extension's Flatpak-style sandbox and the
 * person's remembered portal answers, and the adapter behind the
 * linux_flatpak_permissions tool.
 *
 * One file, `linux-sandbox.json` in the config folder:
 *   { "extensions": { "<id>": ["--share=network", "--filesystem=xdg-download:ro"] },
 *     "portals":    { "<id>": { "camera": "allow", "location": "deny" } } }
 *
 * The flags are validated on every load and save (plugins/linux-sandbox.ts);
 * a bad entry is dropped with a note instead of widening anything.
 */
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { configFile } from "../../interface/platform/app-paths.js";
import { writeJsonAtomic } from "./atomic-write.js";
import {
  FLATPAK_PERMISSION_REFERENCE,
  PortalPermissionStore,
  PORTALS,
  parseFlatpakKeyfile,
  parseSandboxFlags,
  toFlatpakKeyfile,
  toSandboxFlags,
  type Portal,
  type SandboxPermissions,
} from "../../plugins/linux-sandbox.js";

export interface SandboxFile {
  extensions: Record<string, string[]>;
  portals: PortalPermissionStore;
  /** Entries dropped on load, and why. */
  problems: string[];
}

export function sandboxFilePath(): { write: string; read: string } {
  return configFile("linux-sandbox.json", process.env.NEUROCLAW_LINUX_SANDBOX_FILE);
}

export function loadSandboxFile(file = sandboxFilePath().read): SandboxFile {
  const out: SandboxFile = { extensions: {}, portals: new PortalPermissionStore(), problems: [] };
  if (!existsSync(file)) return out;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    out.problems.push(`${file} is not valid JSON (${(e as Error).message}); every extension is treated as having no sandbox permissions.`);
    return out;
  }
  const data = (parsed && typeof parsed === "object" ? parsed : {}) as { extensions?: unknown; portals?: unknown };
  if (data.extensions && typeof data.extensions === "object") {
    for (const [id, flags] of Object.entries(data.extensions as Record<string, unknown>)) {
      if (!Array.isArray(flags) || !flags.every((f) => typeof f === "string")) {
        out.problems.push(`${id}: flags must be a list of strings; dropped.`);
        continue;
      }
      try {
        parseSandboxFlags(flags);
        out.extensions[id] = flags;
      } catch (e) {
        out.problems.push(`${id}: ${(e as Error).message} Dropped.`);
      }
    }
  }
  out.portals = PortalPermissionStore.fromJSON(data.portals);
  return out;
}

export function saveSandboxFile(state: SandboxFile, file = sandboxFilePath().write): { ok: boolean; error?: string } {
  try {
    writeJsonAtomic(file, { extensions: state.extensions, portals: state.portals.toJSON() });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: `Could not save ${file}: ${(e as Error).message}` };
  }
}

/** A Flatpak app's own permissions plus the person's override, as Flatpak would combine them (override last). */
export function readFlatpakAppPermissions(appId: string, home = process.env.HOME || os.homedir()): { flags: string[]; sources: string[] } {
  if (!/^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+){2,}$/.test(appId)) throw new Error(`"${appId}" is not a Flatpak app id (like org.gnome.Calculator).`);
  const candidates = [
    `/var/lib/flatpak/app/${appId}/current/active/metadata`,
    path.join(home, ".local/share/flatpak/app", appId, "current/active/metadata"),
    "/var/lib/flatpak/overrides/global",
    path.join(home, ".local/share/flatpak/overrides/global"),
    `/var/lib/flatpak/overrides/${appId}`,
    path.join(home, ".local/share/flatpak/overrides", appId),
  ];
  const flags: string[] = [];
  const sources: string[] = [];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    flags.push(...toSandboxFlags(parseFlatpakKeyfile(readFileSync(file, "utf8"))));
    sources.push(file);
  }
  // Re-parse so later files override earlier ones, then print the result once.
  return { flags: toSandboxFlags(parseSandboxFlags(flags)), sources };
}

function flagsArg(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((f) => typeof f === "string")) throw new Error('"flags" must be a list of Flatpak flags, e.g. ["--share=network"].');
  return value as string[];
}

function describe(perms: SandboxPermissions) {
  return { flags: toSandboxFlags(perms), keyfile: toFlatpakKeyfile(perms) };
}

/**
 * The linux_flatpak_permissions adapter.
 *   reference              every Flatpak permission, by section
 *   check  flags           validate flags; returns the canonical form and keyfile
 *   show   target          an extension's sandbox, or a Flatpak app's (by app id)
 *   set    target flags    replace an extension's sandbox
 *   grant  target flags    add flags to an extension's sandbox
 *   portals target         the remembered portal answers for an extension
 *   reset-portal target value?  forget one (or every) remembered portal answer
 */
export function flatpakPermissionsAdapter(file?: string) {
  return async (args: Record<string, unknown>): Promise<unknown> => {
    const action = String(args.action ?? "reference");
    const target = typeof args.target === "string" ? args.target : "";
    if (action === "reference") return { ok: true, reference: FLATPAK_PERMISSION_REFERENCE };
    if (action === "check") return { ok: true, ...describe(parseSandboxFlags(flagsArg(args.flags))) };
    if (!target) return { ok: false, error: `"${action}" needs a target: an extension id or a Flatpak app id.` };
    const state = loadSandboxFile(file);
    if (action === "show") {
      if (state.extensions[target]) return { ok: true, extension: target, ...describe(parseSandboxFlags(state.extensions[target])), problems: state.problems };
      if (target.split(".").length >= 3) {
        const app = readFlatpakAppPermissions(target);
        if (app.sources.length) return { ok: true, flatpakApp: target, ...describe(parseSandboxFlags(app.flags)), sources: app.sources };
      }
      return { ok: true, extension: target, flags: [], note: "No sandbox permissions: this extension reaches nothing a sandbox governs." };
    }
    if (action === "set" || action === "grant") {
      const incoming = flagsArg(args.flags);
      const combined = action === "grant" ? [...(state.extensions[target] ?? []), ...incoming] : incoming;
      const perms = parseSandboxFlags(combined);
      state.extensions[target] = toSandboxFlags(perms);
      const saved = saveSandboxFile(state, file);
      return saved.ok ? { ok: true, extension: target, ...describe(perms) } : saved;
    }
    if (action === "portals") return { ok: true, extension: target, portals: state.portals.toJSON()[target] ?? {} };
    if (action === "reset-portal") {
      const portal = typeof args.value === "string" && args.value ? args.value : undefined;
      if (portal && !(PORTALS as readonly string[]).includes(portal)) return { ok: false, error: `"${portal}" is not a portal; one of ${PORTALS.join(", ")}.` };
      state.portals.reset(target, portal as Portal | undefined);
      return saveSandboxFile(state, file);
    }
    return { ok: false, error: `"${action}" is not supported; use reference, check, show, set, grant, portals or reset-portal.` };
  };
}
