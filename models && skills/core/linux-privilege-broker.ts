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
 *
 * Administrator (sudo) commands -- runAdminCommand -- have two modes:
 *
 *  - Asking (the default, `passwordless: false`): every run shows the OS's
 *    own password dialog (pkexec, or `sudo -A` with the person's askpass).
 *  - Passwordless (`passwordless: true`): an allowlisted command runs through
 *    `sudo -n --`, with no prompt. That only works for command lines an
 *    administrator also wrote into /etc/sudoers.d/neuroclaw with
 *    `sudo node scripts/sync-sudoers.mjs` (sudoersFor() below), so sudoers --
 *    root-owned, outside anything the AI can edit -- is the real boundary:
 *    adding a line in Settings, or flipping this switch, can never widen what
 *    runs as root by itself. A command that is not allowlisted is still
 *    refused, and every request, run or refused, is still audited.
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
  /**
   * Run allowlisted administrator commands without a password prompt, via
   * `sudo -n`. Off by default. Only commands an administrator also granted in
   * /etc/sudoers.d/neuroclaw (scripts/sync-sudoers.mjs) actually run; the
   * rest fail with an explanation, and nothing outside the allowlist ever runs.
   */
  passwordless?: boolean;
}

function defaultSettings(): BrokerSettings {
  return { enabled: true, allowedServices: [], allowedCommands: [], passwordless: false };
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
    const passwordless = parsed?.passwordless === true;
    return { enabled, allowedServices: allowed, allowedCommands: commands, passwordless };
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
  /** sudo itself is installed: what passwordless mode runs commands through. */
  sudoAvailable: boolean;
  /** Passwordless mode is on (allowlisted commands run through `sudo -n`, no prompt). */
  passwordless: boolean;
  allowedServiceCount: number;
  allowedCommandCount: number;
}

export async function helperStatus(settings: BrokerSettings = loadBrokerSettings()): Promise<HelperStatus> {
  return {
    pkexecAvailable: (await pkexecPath()) !== null,
    sudoAskpassAvailable: sudoAskpass() !== null,
    sudoAvailable: sudoBinary() !== null,
    passwordless: settings.passwordless === true,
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

/**
 * What a " *" entry lets follow its fixed prefix: plain operands only (a
 * package name, a unit name). Nothing starting with "-" (an option such as
 * apt-get's `-o APT::...::=/bin/sh` would turn "install a package" into "run
 * anything as root") and nothing containing "/" (a path such as a local .deb
 * or another file). sudoersFor() writes the same rule into sudoers as a
 * regular expression (SUDOERS_OPERAND), so sudo enforces it too.
 */
const OPERAND = /^[^-/\s][^/\s]*$/;

export function plainOperand(arg: string): boolean {
  return OPERAND.test(arg);
}

/** Does one allowlist entry permit this exact argument list? */
export function commandAllowed(argv: string[], allowed: string[]): string | null {
  for (const entry of allowed) {
    if (validCommandEntry(entry) !== null) continue;
    const t = entry.trim();
    if (t.endsWith(" *")) {
      const prefix = splitCommand(t.slice(0, -2));
      if (argv.length >= prefix.length && prefix.every((a, i) => a === argv[i]) && argv.slice(prefix.length).every(plainOperand)) return entry;
    } else {
      const exact = splitCommand(t);
      if (exact.length === argv.length && exact.every((a, i) => a === argv[i])) return entry;
    }
  }
  return null;
}

function sudoBinary(): string | null {
  for (const dir of ["/usr/bin", "/bin"]) if (existsSync(path.join(dir, "sudo"))) return path.join(dir, "sudo");
  return null;
}

function sudoAskpass(): string | null {
  const ask = process.env.SUDO_ASKPASS;
  if (!ask || !path.isAbsolute(ask) || !existsSync(ask)) return null;
  return sudoBinary();
}

// ── sudoers drop-in (passwordless mode) ────────────────────────────────

/**
 * Programs that are a root shell, or can start one / overwrite any file, with
 * almost any arguments: never written into sudoers, even as an exact line.
 * They stay available in asking mode, where the person approves each run.
 * (Not exhaustive -- check gtfobins.github.io before allowing anything else
 * that edits files, pages output, or runs other programs.)
 */
const NEVER_PASSWORDLESS = /(^|\/)(sh|bash|dash|zsh|ksh|csh|tcsh|fish|su|sudo|sudoedit|visudo|pkexec|doas|runuser|setpriv|chroot|nsenter|unshare|env|nohup|timeout|xargs|find|awk|gawk|mawk|sed|perl|python[0-9.]*|ruby|node|nodejs|bun|deno|php|lua[0-9.]*|tclsh|expect|vi|vim|nvim|nano|ed|emacs|less|more|man|tee|dd|cp|mv|install|chmod|chown|ln|rsync|tar|zip|unzip|crontab|systemd-run|dpkg|gdb|strace|ssh|scp|git|make|docker|podman)$/;

/** Plain path of a program: absolute, no "..", no characters sudoers would read specially. */
const SUDOERS_PATH = /^\/[A-Za-z0-9_.+-]+(\/[A-Za-z0-9_.+-]+)*$/;
/** A fixed argument in an exact line. ",", ":" and "=" are escaped with a backslash when written out. */
const SUDOERS_EXACT_ARG = /^[A-Za-z0-9_.+@%=:,/-]+$/;
/** A fixed argument before a " *": it becomes part of a regular expression, so only literal-safe characters. */
const SUDOERS_REGEX_ARG = /^[A-Za-z0-9_.+@%-]+$/;
/** The regular expression for one plain operand after a " *": the same rule as plainOperand(). */
export const SUDOERS_OPERAND = "[^-/ ][^/ ]*";

/** Why an allowlist entry cannot go into sudoers (so it keeps asking for a password), or null. */
export function sudoersRefusal(entry: string): string | null {
  const why = validCommandEntry(entry);
  if (why) return why;
  const t = entry.trim();
  const wildcard = t.endsWith(" *");
  const argv = splitCommand(wildcard ? t.slice(0, -2) : t);
  if (!SUDOERS_PATH.test(argv[0]) || argv[0].split("/").includes("..")) return `${argv[0]} is not a plain program path`;
  if (NEVER_PASSWORDLESS.test(argv[0])) return `${argv[0]} can start a root shell or overwrite any file, so it never runs without a password`;
  for (const a of argv.slice(1)) {
    if (!(wildcard ? SUDOERS_REGEX_ARG : SUDOERS_EXACT_ARG).test(a)) return `"${a}" has a character sudoers would read specially`;
  }
  return null;
}

function regexLiteral(arg: string): string {
  // "." and "+" are the only regular-expression characters SUDOERS_REGEX_ARG lets through.
  return arg.replace(/[.+]/g, (c) => `[${c}]`);
}

/** One sudoers command spec for an allowlist entry that passed sudoersRefusal(). */
export function sudoersCommand(entry: string): string {
  const t = entry.trim();
  if (t.endsWith(" *")) {
    const [cmd, ...fixed] = splitCommand(t.slice(0, -2));
    const ops = `${SUDOERS_OPERAND}( ${SUDOERS_OPERAND})*`;
    // sudo (1.9.10+) matches a "^...$" argument pattern as a POSIX extended regular expression.
    const pattern = fixed.length ? `^${fixed.map(regexLiteral).join(" ")}( ${ops})?$` : `^(${ops})?$`;
    return `${cmd} ${pattern}`;
  }
  const [cmd, ...args] = splitCommand(t);
  // A bare path in sudoers allows ANY arguments; "" means "no arguments at all".
  if (args.length === 0) return `${cmd} ""`;
  return `${cmd} ${args.map((a) => a.replace(/[,:=]/g, (c) => `\\${c}`)).join(" ")}`;
}

const SUDOERS_USER = /^[a-z_][a-z0-9_-]{0,31}$/;

export interface SudoersPlan {
  /** The file's full text, or null when nothing should be granted (the file should not exist). */
  content: string | null;
  granted: string[];
  skipped: Array<{ entry: string; why: string }>;
}

/**
 * The /etc/sudoers.d/neuroclaw drop-in for these settings: NOPASSWD for
 * `user`, for exactly the allowlisted command lines that are safe to grant,
 * and nothing else. Passwordless off, the broker off, or nothing grantable
 * means no file at all.
 */
export function sudoersFor(settings: BrokerSettings, user: string): SudoersPlan {
  if (!SUDOERS_USER.test(user) || user === "root") throw new Error(`"${user}" is not a user name this can grant to`);
  const granted: string[] = [];
  const skipped: Array<{ entry: string; why: string }> = [];
  for (const entry of [...new Set((settings.allowedCommands ?? []).map((e) => e.trim()).filter(Boolean))]) {
    const why = sudoersRefusal(entry);
    if (why) skipped.push({ entry, why });
    else granted.push(entry);
  }
  if (!settings.enabled || settings.passwordless !== true || granted.length === 0) return { content: null, granted: [], skipped };
  const lines = [
    "# Written by NeuroClaw's scripts/sync-sudoers.mjs from Settings > Access > Administrator commands.",
    "# Do not edit by hand: change the list, then run `sudo node scripts/sync-sudoers.mjs` again.",
    `# Lets ${user} run exactly these command lines as root with no password, and nothing else.`,
    "# A trailing ( ...)* pattern allows plain operands only: no options (-x), no paths (/).",
    ...granted.map((e) => `${user} ALL=(root) NOPASSWD: ${sudoersCommand(e)}`),
    "",
  ];
  return { content: lines.join("\n"), granted, skipped };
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
 * Run one administrator command the person allowed, as root. NeuroClaw never
 * sees, stores or forwards a password, and never goes through a shell.
 *
 * Asking mode (default): the OS asks for the password on every run --
 * pkexec (the polkit dialog), or, with no pkexec, sudo -A with the person's
 * own askpass program.
 *
 * Passwordless mode (`settings.passwordless`): `sudo -n -- <command>`, no
 * prompt. sudo itself only lets through the lines an administrator granted in
 * /etc/sudoers.d/neuroclaw (scripts/sync-sudoers.mjs); anything else fails
 * there, with an explanation, rather than falling back to a prompt. Entries
 * sudoers never carries (shells, interpreters: sudoersRefusal) keep asking.
 */
export async function runAdminCommand(
  line: string,
  settings: BrokerSettings = loadBrokerSettings(),
  deps: { pkexec?: () => Promise<string | null>; sudo?: () => string | null; sudoBin?: () => string | null; exec?: typeof execFileAsync; auditTo?: string } = {},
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
  if (settings.passwordless === true && sudoersRefusal(allowedBy) === null) {
    const sudoN = (deps.sudoBin ?? sudoBinary)();
    if (!sudoN) {
      record({ ok: false, allowedBy, via: "sudo -n", error: "no sudo" });
      return { ok: false, error: "Passwordless administrator commands need sudo, which is not installed." };
    }
    try {
      const { stdout } = await (deps.exec ?? execFileAsync)(sudoN, ["-n", "--", ...argv], { timeout: 10 * 60_000, maxBuffer: 4 << 20 });
      record({ ok: true, allowedBy, via: "sudo -n", exitCode: 0 });
      return { ok: true, stdout: String(stdout).slice(-8000), exitCode: 0 };
    } catch (err) {
      const e = err as { code?: number; stderr?: string; message?: string };
      const exitCode = typeof e.code === "number" ? e.code : undefined;
      const text = String(e.stderr || e.message || err);
      // sudo -n says this when sudoers has no NOPASSWD rule for the line: it was not granted, so nothing ran.
      const notGranted = /password is required|not allowed to execute|may not run sudo/i.test(text);
      record({ ok: false, allowedBy, via: "sudo -n", exitCode, error: notGranted ? "not in sudoers" : "failed" });
      return {
        ok: false,
        exitCode,
        error: notGranted
          ? `"${argv.join(" ")}" is allowed in Settings but not in /etc/sudoers.d/neuroclaw, so it cannot run without a password; nothing ran. An administrator runs \`sudo node scripts/sync-sudoers.mjs\` once to grant the current list.`
          : text.slice(0, 2000),
      };
    }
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
