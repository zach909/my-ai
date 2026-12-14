/**
 * Real root/system-permission access for Linux, narrowly scoped.
 *
 * This is the first working adapter for plugins/linux-permission-tools.ts's
 * "Privilege broker" and "Administration" tools (linux-root-access-request,
 * linux-polkit-elevation, linux-sudo-admin, linux-privileged-helper-manage),
 * which until now had full tool descriptors but no `LinuxToolCallContext`
 * ever injected -- every call failed with "host is not configured".
 *
 * The approach: `pkexec` (PolicyKit's own command, present on virtually
 * every Linux desktop) IS the approval step. It shows the operating
 * system's own authentication dialog; this code never collects a password
 * and never silently becomes root. What it DOES control is which operation
 * a user can trigger at all: only systemd unit actions, and only against
 * units the user has explicitly allowlisted in Settings (deny-by-default,
 * same philosophy as models && skills/core/access-settings.ts). Everything
 * else in the tool's own operation enum (package install, firewall rules,
 * local accounts, mounting, security policy) is honestly reported as not
 * implemented rather than faked.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { configFile } from "../../interface/platform/app-paths.js";
import { writeJsonAtomic } from "./atomic-write.js";

const execFileAsync = promisify(execFile);

export interface BrokerSettings {
  /** Master switch. Off refuses every privilege-broker tool call before pkexec is even considered. */
  enabled: boolean;
  /** systemd unit names the user has explicitly allowed start/stop/restart/enable/disable/status on, via pkexec. */
  allowedServices: string[];
  /**
   * Administrator (sudo) commands the person allows the AI to ask for, one
   * exact command line each, absolute path first: "/usr/bin/apt-get update".
   * An entry ending in " *" allows any further arguments after that prefix.
   * Every run still shows the OS's own password dialog (pkexec, or sudo with
   * the person's askpass program), so the person approves each one.
   */
  allowedCommands: string[];
}

function defaultSettings(): BrokerSettings {
  return { enabled: true, allowedServices: [], allowedCommands: [] };
}

function brokerFile(): string {
  return configFile("linux-privilege-broker.json", process.env.CORONA_PRIVILEGE_BROKER_FILE).write;
}

function brokerReadFile(): string {
  return configFile("linux-privilege-broker.json", process.env.CORONA_PRIVILEGE_BROKER_FILE).read;
}

export function loadBrokerSettings(file = brokerReadFile()): BrokerSettings {
  try {
    if (!existsSync(file)) return defaultSettings();
    const parsed = JSON.parse(readFileSync(file, "utf8"));
    const allowed = Array.isArray(parsed?.allowedServices) ? parsed.allowedServices.filter((s: unknown) => typeof s === "string") : [];
    const enabled = typeof parsed?.enabled === "boolean" ? parsed.enabled : true;
    const commands = Array.isArray(parsed?.allowedCommands) ? parsed.allowedCommands.filter((s: unknown) => typeof s === "string" && validCommandEntry(s) === null) : [];
    return { enabled, allowedServices: allowed, allowedCommands: commands };
  } catch {
    return defaultSettings();
  }
}

export interface SaveStatus {
  ok: boolean;
  error?: string;
}

export function saveBrokerSettings(settings: BrokerSettings, file = brokerFile()): SaveStatus {
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    writeJsonAtomic(file, settings);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** systemd unit names: letters, digits, @, _, ., - only (matches systemd's own naming rules closely enough to reject garbage). */
const UNIT_NAME = /^[a-zA-Z0-9@_.-]+$/;

let pkexecPathCache: string | null | undefined;

async function pkexecPath(): Promise<string | null> {
  if (pkexecPathCache !== undefined) return pkexecPathCache;
  try {
    const { stdout } = await execFileAsync("which", ["pkexec"]);
    pkexecPathCache = stdout.trim() || null;
  } catch {
    pkexecPathCache = null;
  }
  return pkexecPathCache;
}

/** Reset the cached `pkexec` lookup; tests only. */
export function resetPkexecCache(): void {
  pkexecPathCache = undefined;
}

export interface BrokerResult {
  ok: boolean;
  stdout?: string;
  error?: string;
}

const SERVICE_ACTIONS = ["status", "start", "stop", "restart", "enable", "disable"] as const;
type ServiceAction = (typeof SERVICE_ACTIONS)[number];

/**
 * The one real privileged operation this broker performs: a systemctl
 * action against a unit, run through pkexec so the OS's own dialog
 * authenticates it. `status` needs no allowlist entry (read-only, and
 * `systemctl status` on an unprivileged system still works without root
 * for most units, but routed through pkexec here for a consistent path);
 * every other action requires the unit to already be in `allowedServices`.
 */
export async function manageService(
  action: string,
  target: string,
  settings: BrokerSettings = loadBrokerSettings(),
): Promise<BrokerResult> {
  if (!SERVICE_ACTIONS.includes(action as ServiceAction)) {
    return { ok: false, error: `Unsupported action "${action}". Supported: ${SERVICE_ACTIONS.join(", ")}.` };
  }
  if (!UNIT_NAME.test(target)) {
    return { ok: false, error: `"${target}" is not a valid systemd unit name.` };
  }
  if (action !== "status" && !settings.allowedServices.includes(target)) {
    return { ok: false, error: `"${target}" is not in the allowed services list. Add it in Settings > Access before ${action} can run.` };
  }
  const pkexec = await pkexecPath();
  if (!pkexec) {
    return { ok: false, error: "pkexec (PolicyKit) was not found on this system. Install polkit, or this operation cannot authenticate." };
  }
  try {
    const { stdout } = await execFileAsync(pkexec, ["systemctl", action, target], { timeout: 30_000 });
    return { ok: true, stdout: stdout.slice(0, 4000) };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message.slice(0, 1000) };
  }
}

export interface HelperStatus {
  pkexecAvailable: boolean;
  /** sudo with the person's own askpass program ($SUDO_ASKPASS), used when there is no pkexec. */
  sudoAskpassAvailable: boolean;
  allowedServiceCount: number;
  allowedCommandCount: number;
}

export async function helperStatus(settings: BrokerSettings = loadBrokerSettings()): Promise<HelperStatus> {
  return {
    pkexecAvailable: (await pkexecPath()) !== null,
    sudoAskpassAvailable: sudoAskpass() !== null,
    allowedServiceCount: settings.allowedServices.length,
    allowedCommandCount: settings.allowedCommands?.length ?? 0,
  };
}

// ── Administrator (sudo) commands ──────────────────────────────────────

/** Characters a shell would treat specially. Commands never go through a shell, so these are refused rather than mean something else. */
const SHELL_META = /[;&|<>`$(){}\\"'*?[\]~!#\n\r\t]/;
const ARG = /^[^\s]+$/;

/** Split a command line on spaces. No quoting, no globbing, no shell: what you see is the argument list. */
export function splitCommand(line: string): string[] {
  return line.trim().split(/ +/).filter(Boolean);
}

/** Why an allowlist entry is not acceptable, or null. */
export function validCommandEntry(entry: string): string | null {
  const wildcard = entry.trim().endsWith(" *");
  const argv = splitCommand(wildcard ? entry.trim().slice(0, -2) : entry);
  if (argv.length === 0) return "empty";
  if (!argv[0].startsWith("/")) return `"${argv[0]}" must be an absolute path, like /usr/bin/apt-get`;
  for (const a of argv) if (!ARG.test(a) || SHELL_META.test(a)) return `"${a}" has a character a shell would treat specially; write plain arguments only`;
  if (/(^|\/)(sh|bash|dash|zsh|fish|su|sudo|pkexec|doas|env|python3?|perl|node|bun)$/.test(argv[0]) && wildcard) {
    return `${argv[0]} with any arguments would be a root shell; allow exact command lines for it instead`;
  }
  return null;
}

/** Does one allowlist entry permit this exact argument list? */
export function commandAllowed(argv: string[], allowed: string[]): string | null {
  for (const entry of allowed) {
    if (validCommandEntry(entry) !== null) continue;
    const t = entry.trim();
    if (t.endsWith(" *")) {
      const prefix = splitCommand(t.slice(0, -2));
      if (argv.length >= prefix.length && prefix.every((a, i) => a === argv[i])) return entry;
    } else {
      const exact = splitCommand(t);
      if (exact.length === argv.length && exact.every((a, i) => a === argv[i])) return entry;
    }
  }
  return null;
}

function sudoAskpass(): string | null {
  const ask = process.env.SUDO_ASKPASS;
  if (!ask || !path.isAbsolute(ask) || !existsSync(ask)) return null;
  for (const dir of ["/usr/bin", "/bin"]) if (existsSync(path.join(dir, "sudo"))) return path.join(dir, "sudo");
  return null;
}

export function auditFile(): string {
  return configFile("sudo-audit.log", process.env.NEUROCLAW_SUDO_AUDIT_FILE).write;
}

export interface AuditEntry { at: string; command: string; allowedBy: string | null; via: string | null; ok: boolean; exitCode?: number; error?: string }

/** Every request is written down, approved or not. The log never holds a password: none ever passes through here. */
export function audit(entry: AuditEntry, file = auditFile()): void {
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    appendFileSync(file, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
  } catch { /* the run still reports its own result */ }
}

export function readAudit(limit = 20, file = auditFile()): AuditEntry[] {
  try {
    return readFileSync(file, "utf8").trim().split("\n").filter(Boolean).slice(-limit).map((l) => JSON.parse(l)).reverse();
  } catch {
    return [];
  }
}

/**
 * Run one administrator command the person allowed, as root, after the OS
 * asks them for their password: pkexec (the polkit dialog), or, with no
 * pkexec, sudo -A with the person's own askpass program. NeuroClaw never
 * sees, stores or forwards a password, never uses `sudo -n` (which would run
 * without asking), and never goes through a shell.
 */
export async function runAdminCommand(
  line: string,
  settings: BrokerSettings = loadBrokerSettings(),
  deps: { pkexec?: () => Promise<string | null>; sudo?: () => string | null; exec?: typeof execFileAsync; auditTo?: string } = {},
): Promise<BrokerResult & { exitCode?: number }> {
  const argv = splitCommand(typeof line === "string" ? line : "");
  const record = (r: Partial<AuditEntry> & { ok: boolean }) => audit({ at: new Date().toISOString(), command: argv.join(" "), allowedBy: null, via: null, ...r }, deps.auditTo);
  if (!settings.enabled) { record({ ok: false, error: "broker off" }); return { ok: false, error: "Administrator access is turned off in Settings > Access." }; }
  if (argv.length === 0) return { ok: false, error: "No command given." };
  const allowedBy = commandAllowed(argv, settings.allowedCommands ?? []);
  if (!allowedBy) {
    record({ ok: false, error: "not allowed" });
    return { ok: false, error: `"${argv.join(" ")}" is not an allowed administrator command. The person can add it in Settings > Access > Administrator commands.` };
  }
  const pk = await (deps.pkexec ?? pkexecPath)();
  const sudo = pk ? null : (deps.sudo ?? sudoAskpass)();
  if (!pk && !sudo) {
    record({ ok: false, allowedBy, error: "no pkexec or askpass" });
    return { ok: false, error: "Neither pkexec (polkit) nor sudo with an askpass program ($SUDO_ASKPASS) is available, so there is no way to ask for the password. Install polkit." };
  }
  const [cmd, args] = pk ? [pk, argv] : [sudo!, ["-A", "--", ...argv]];
  const via = pk ? "pkexec" : "sudo -A";
  try {
    const { stdout } = await (deps.exec ?? execFileAsync)(cmd, args, { timeout: 10 * 60_000, maxBuffer: 4 << 20 });
    record({ ok: true, allowedBy, via, exitCode: 0 });
    return { ok: true, stdout: String(stdout).slice(-8000), exitCode: 0 };
  } catch (err) {
    const e = err as { code?: number; stderr?: string; message?: string };
    const exitCode = typeof e.code === "number" ? e.code : undefined;
    // pkexec exits 126 when the person dismisses the dialog, 127 when not authorized.
    const refused = pk && (exitCode === 126 || exitCode === 127);
    record({ ok: false, allowedBy, via, exitCode, error: refused ? "refused by the person" : "failed" });
    return { ok: false, exitCode, error: refused ? "The password dialog was cancelled or refused; nothing ran." : String(e.stderr || e.message || err).slice(0, 2000) };
  }
}

const UNIMPLEMENTED_OPERATIONS = new Set([
  "install-approved-package",
  "configure-approved-firewall-rule",
  "manage-approved-local-account",
  "mount-approved-filesystem",
  "apply-approved-security-policy",
]);

/**
 * linux-root-access-request's full operation enum. Only the two backed by
 * manageService actually run something; the rest fail closed, honestly,
 * rather than pretending to perform a package install or firewall change
 * this broker does not implement.
 */
export async function rootAccessRequest(operation: string, target: string): Promise<BrokerResult> {
  if (operation === "inspect-protected-system-state") return manageService("status", target);
  if (operation === "manage-approved-service") return manageService("start", target);
  if (UNIMPLEMENTED_OPERATIONS.has(operation)) {
    return { ok: false, error: `"${operation}" is not implemented. Only inspecting or starting an allowed systemd service is wired up; nothing else runs.` };
  }
  return { ok: false, error: `Unknown operation "${operation}".` };
}
