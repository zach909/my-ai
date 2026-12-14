/**
 * Linux access control, as the kernel sees it, for the AI to read: never to change.
 *
 * Covers the whole of the classic model and what sits on top of it:
 *   - DAC: owner / group / others, rwx, the octal mode (rwxr-x--- = 750)
 *   - special bits: SUID 4000, SGID 2000, sticky 1000
 *   - POSIX ACLs: named users and groups, the mask, default ACLs (getfacl)
 *   - file attributes: i, a, A, s, u and the rest (lsattr)
 *   - file capabilities (getcap) and this process's own (/proc/self/status)
 *   - MAC: SELinux and AppArmor state and this process's label (/sys, /proc)
 *   - privilege elevation: whether sudo, pkexec and polkit are there
 *
 * Mode bits, owners, process capabilities and MAC state are read with Node
 * built-ins. ACLs, attributes and file capabilities live in extended
 * attributes Node cannot read, so the system's own getfacl, lsattr and getcap
 * are run (fixed paths, argument arrays, no shell); when one is missing the
 * answer says so instead of guessing.
 *
 * The AI may look at all of it. `privilegeRaise()` is the other half: the
 * changes no NeuroClaw tool will ever make on the AI's behalf, whatever is
 * granted, because they would let it raise its own privileges.
 */
import { execFile } from "node:child_process";
import { accessSync, constants, existsSync, lstatSync, readFileSync, realpathSync, type Stats } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

// ---------------------------------------------------------------------------
// DAC: mode bits
// ---------------------------------------------------------------------------

export interface ModeInfo {
  /** Four octal digits, e.g. "0750", "4755", "1777". */
  octal: string;
  /** ls -l style: "-rwsr-xr-x", "drwxrwxrwt". */
  symbolic: string;
  suid: boolean;
  sgid: boolean;
  sticky: boolean;
  owner: { read: boolean; write: boolean; execute: boolean };
  group: { read: boolean; write: boolean; execute: boolean };
  others: { read: boolean; write: boolean; execute: boolean };
}

function typeChar(st: Pick<Stats, "isDirectory" | "isSymbolicLink" | "isCharacterDevice" | "isBlockDevice" | "isFIFO" | "isSocket">): string {
  if (st.isDirectory()) return "d";
  if (st.isSymbolicLink()) return "l";
  if (st.isCharacterDevice()) return "c";
  if (st.isBlockDevice()) return "b";
  if (st.isFIFO()) return "p";
  if (st.isSocket()) return "s";
  return "-";
}

/** Decode a mode (st_mode or a plain 0-07777 number). `type` is the ls -l type letter. */
export function describeMode(mode: number, type = "-"): ModeInfo {
  const m = mode & 0o7777;
  const bit = (b: number) => (m & b) !== 0;
  const triple = (shift: number) => ({ read: bit(4 << shift), write: bit(2 << shift), execute: bit(1 << shift) });
  const suid = bit(0o4000), sgid = bit(0o2000), sticky = bit(0o1000);
  const x = (exec: boolean, special: boolean, on: string, off: string) => (special ? (exec ? on : off) : exec ? "x" : "-");
  const o = triple(6), g = triple(3), t = triple(0);
  const symbolic = type
    + (o.read ? "r" : "-") + (o.write ? "w" : "-") + x(o.execute, suid, "s", "S")
    + (g.read ? "r" : "-") + (g.write ? "w" : "-") + x(g.execute, sgid, "s", "S")
    + (t.read ? "r" : "-") + (t.write ? "w" : "-") + x(t.execute, sticky, "t", "T");
  return { octal: m.toString(8).padStart(4, "0"), symbolic, suid, sgid, sticky, owner: o, group: g, others: t };
}

/** "rwxr-x---" (or with a leading type letter) -> 0o750, special bits included. */
export function parseSymbolicMode(text: string): number {
  const s = text.length === 10 ? text.slice(1) : text;
  if (!/^[r-][w-][xsS-][r-][w-][xsS-][r-][w-][xtT-]$/.test(s)) throw new Error(`"${text}" is not an ls -l mode like rwxr-x---.`);
  let m = 0;
  const digit = (i: number) => (s[i] === "r" ? 4 : 0) + (s[i + 1] === "w" ? 2 : 0) + ("xst".includes(s[i + 2]) ? 1 : 0);
  m = (digit(0) << 6) | (digit(3) << 3) | digit(6);
  if ("sS".includes(s[2])) m |= 0o4000;
  if ("sS".includes(s[5])) m |= 0o2000;
  if ("tT".includes(s[8])) m |= 0o1000;
  return m;
}

function idNames(file: string): Map<number, string> {
  const out = new Map<number, string>();
  try {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const parts = line.split(":");
      if (parts.length >= 3 && /^\d+$/.test(parts[2])) out.set(Number(parts[2]), parts[0]);
    }
  } catch { /* no names: numbers only */ }
  return out;
}

export interface FileAccessInfo {
  path: string;
  type: string;
  mode: ModeInfo;
  uid: number;
  gid: number;
  user?: string;
  group?: string;
  size: number;
  modified: string;
}

/** ls -l, for one path (the link itself, not where it points). */
export function inspectFile(p: string): FileAccessInfo {
  if (!path.isAbsolute(p)) throw new Error(`"${p}" is not an absolute path.`);
  const st = lstatSync(p);
  const type = typeChar(st);
  return {
    path: p,
    type: { d: "directory", l: "symlink", c: "character device", b: "block device", p: "fifo", s: "socket", "-": "file" }[type] ?? "file",
    mode: describeMode(st.mode, type),
    uid: st.uid,
    gid: st.gid,
    user: idNames("/etc/passwd").get(st.uid),
    group: idNames("/etc/group").get(st.gid),
    size: st.size,
    modified: st.mtime.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// POSIX ACLs (getfacl)
// ---------------------------------------------------------------------------

export interface AclEntry {
  default: boolean;
  tag: "user" | "group" | "mask" | "other";
  /** Empty for the owning user / owning group / mask / other. */
  qualifier: string;
  perms: string;
  /** For named users, the owning group and named groups: what is left after the mask. */
  effective?: string;
}

const PERM = /^[r-][w-][x-]$/;

function masked(perms: string, mask: string | undefined): string {
  if (!mask) return perms;
  return [...perms].map((ch, i) => (mask[i] === "-" ? "-" : ch)).join("");
}

/** Parse `getfacl --absolute-names` output. Comment and blank lines are skipped. */
export function parseGetfacl(text: string): { owner?: string; group?: string; access: AclEntry[]; defaults: AclEntry[]; extended: boolean } {
  const entries: AclEntry[] = [];
  let owner: string | undefined, group: string | undefined;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const meta = line.match(/^# (owner|group): (.+)$/);
    if (meta) { if (meta[1] === "owner") owner = meta[2]; else group = meta[2]; continue; }
    if (!line || line.startsWith("#")) continue;
    let rest = line.replace(/\s+#.*$/, "");
    let isDefault = false;
    if (rest.startsWith("default:")) { isDefault = true; rest = rest.slice(8); }
    const [tag, qualifier, perms] = rest.split(":");
    if (!["user", "group", "mask", "other"].includes(tag) || !PERM.test(perms ?? "")) continue;
    entries.push({ default: isDefault, tag: tag as AclEntry["tag"], qualifier: qualifier ?? "", perms });
  }
  for (const set of [false, true]) {
    const mask = entries.find((e) => e.default === set && e.tag === "mask")?.perms;
    for (const e of entries) {
      if (e.default !== set) continue;
      if ((e.tag === "user" && e.qualifier) || e.tag === "group") e.effective = masked(e.perms, mask);
    }
  }
  const access = entries.filter((e) => !e.default);
  const defaults = entries.filter((e) => e.default);
  const extended = access.some((e) => e.tag === "mask" || (e.qualifier !== "" && (e.tag === "user" || e.tag === "group"))) || defaults.length > 0;
  return { owner, group, access, defaults, extended };
}

function findTool(name: string): string | null {
  for (const dir of ["/usr/bin", "/bin", "/usr/sbin", "/sbin"]) {
    const p = path.join(dir, name);
    if (existsSync(p)) return p;
  }
  return null;
}

async function tool(name: string, args: string[], pkg: string): Promise<{ ok: boolean; out?: string; error?: string }> {
  const bin = findTool(name);
  if (!bin) return { ok: false, error: `${name} is not installed, so this cannot be read here (Debian: apt install ${pkg}).` };
  try {
    const { stdout } = await run(bin, args, { timeout: 5000, maxBuffer: 1 << 20, env: { ...process.env, LC_ALL: "C" } });
    return { ok: true, out: stdout };
  } catch (e) {
    const err = e as { stderr?: string; message: string };
    return { ok: false, error: (err.stderr || err.message).trim().split("\n")[0] };
  }
}

export async function readAcl(p: string) {
  if (!path.isAbsolute(p)) throw new Error(`"${p}" is not an absolute path.`);
  const r = await tool("getfacl", ["--absolute-names", "--", p], "acl");
  return r.ok ? { ok: true as const, path: p, ...parseGetfacl(r.out) } : { ok: false as const, path: p, error: r.error };
}

// ---------------------------------------------------------------------------
// File attributes (lsattr)
// ---------------------------------------------------------------------------

export const FILE_ATTRIBUTES: Record<string, string> = {
  i: "immutable: no change, delete, rename or hard link, even by root",
  a: "append-only: can only be opened to append",
  A: "no atime: last-access time is not updated",
  s: "secure deletion: blocks zeroed when deleted (filesystem-dependent)",
  u: "undeletable: contents kept for undeletion (filesystem-dependent)",
  c: "compressed", C: "no copy-on-write", d: "not dumped by dump", D: "directory writes are synchronous",
  e: "uses extents", E: "encrypted", F: "case-insensitive directory", I: "indexed directory", j: "data journaled",
  m: "not compressed", N: "inline data", P: "project id inherited", S: "writes are synchronous",
  t: "no tail merging", T: "top of a directory hierarchy", x: "direct access (DAX)", V: "fs-verity protected",
};

/** Parse one `lsattr -d` line: "----i---------e------- /path". */
export function parseLsattr(line: string): { flags: string[]; meaning: Record<string, string> } {
  const field = line.trim().split(/\s+/)[0] ?? "";
  const flags = [...new Set([...field].filter((ch) => ch !== "-" && FILE_ATTRIBUTES[ch]))];
  return { flags, meaning: Object.fromEntries(flags.map((f) => [f, FILE_ATTRIBUTES[f]])) };
}

export async function readAttributes(p: string) {
  if (!path.isAbsolute(p)) throw new Error(`"${p}" is not an absolute path.`);
  const r = await tool("lsattr", ["-d", "--", p], "e2fsprogs");
  if (!r.ok) return { ok: false as const, path: p, error: r.error };
  const parsed = parseLsattr(r.out.split("\n")[0] ?? "");
  return { ok: true as const, path: p, ...parsed, immutable: parsed.flags.includes("i"), appendOnly: parsed.flags.includes("a") };
}

// ---------------------------------------------------------------------------
// Capabilities
// ---------------------------------------------------------------------------

/** Kernel capability numbers (include/uapi/linux/capability.h). */
export const CAPABILITY_NAMES = [
  "CAP_CHOWN", "CAP_DAC_OVERRIDE", "CAP_DAC_READ_SEARCH", "CAP_FOWNER", "CAP_FSETID", "CAP_KILL", "CAP_SETGID", "CAP_SETUID",
  "CAP_SETPCAP", "CAP_LINUX_IMMUTABLE", "CAP_NET_BIND_SERVICE", "CAP_NET_BROADCAST", "CAP_NET_ADMIN", "CAP_NET_RAW",
  "CAP_IPC_LOCK", "CAP_IPC_OWNER", "CAP_SYS_MODULE", "CAP_SYS_RAWIO", "CAP_SYS_CHROOT", "CAP_SYS_PTRACE", "CAP_SYS_PACCT",
  "CAP_SYS_ADMIN", "CAP_SYS_BOOT", "CAP_SYS_NICE", "CAP_SYS_RESOURCE", "CAP_SYS_TIME", "CAP_SYS_TTY_CONFIG", "CAP_MKNOD",
  "CAP_LEASE", "CAP_AUDIT_WRITE", "CAP_AUDIT_CONTROL", "CAP_SETFCAP", "CAP_MAC_OVERRIDE", "CAP_MAC_ADMIN", "CAP_SYSLOG",
  "CAP_WAKE_ALARM", "CAP_BLOCK_SUSPEND", "CAP_AUDIT_READ", "CAP_PERFMON", "CAP_BPF", "CAP_CHECKPOINT_RESTORE",
] as const;

/** A hex capability mask from /proc/<pid>/status -> names. Unknown high bits come back as CAP_<n>. */
export function decodeCapabilities(hex: string): string[] {
  let v = BigInt(`0x${hex.trim() || "0"}`);
  const out: string[] = [];
  for (let i = 0; v > 0n; i++, v >>= 1n) if (v & 1n) out.push(CAPABILITY_NAMES[i] ?? `CAP_${i}`);
  return out;
}

/** This process's capability sets: what NeuroClaw itself can do beyond a normal user. */
export function processCapabilities(statusText = readFileSync("/proc/self/status", "utf8")) {
  const get = (key: string) => statusText.match(new RegExp(`^${key}:\\s*([0-9a-fA-F]+)`, "m"))?.[1] ?? "0";
  const uid = statusText.match(/^Uid:\s*(\d+)\s+(\d+)/m);
  return {
    realUid: uid ? Number(uid[1]) : undefined,
    effectiveUid: uid ? Number(uid[2]) : undefined,
    effective: decodeCapabilities(get("CapEff")),
    permitted: decodeCapabilities(get("CapPrm")),
    inheritable: decodeCapabilities(get("CapInh")),
    ambient: decodeCapabilities(get("CapAmb")),
    bounding: decodeCapabilities(get("CapBnd")),
    noNewPrivs: get("NoNewPrivs") === "1",
  };
}

/** Parse getcap output, old ("/p = cap_net_raw+ep") or new ("/p cap_net_raw=ep") style. */
export function parseGetcap(text: string): { path: string; capabilities: string; names: string[] } | null {
  const line = text.trim().split("\n")[0];
  if (!line) return null;
  const m = line.match(/^(\S+)\s+(?:=\s+)?(.+)$/);
  if (!m) return null;
  const names = [...m[2].matchAll(/cap_[a-z_]+/g)].map((x) => x[0].toUpperCase());
  return { path: m[1], capabilities: m[2].trim(), names };
}

export async function readFileCapabilities(p: string) {
  if (!path.isAbsolute(p)) throw new Error(`"${p}" is not an absolute path.`);
  const r = await tool("getcap", ["--", p], "libcap2-bin");
  if (!r.ok) return { ok: false as const, path: p, error: r.error };
  const parsed = parseGetcap(r.out);
  return { ok: true as const, path: p, capabilities: parsed?.capabilities ?? "", names: parsed?.names ?? [] };
}

// ---------------------------------------------------------------------------
// MAC (SELinux, AppArmor) and elevation (sudo, polkit)
// ---------------------------------------------------------------------------

const readText = (p: string): string | null => { try { return readFileSync(p, "utf8").trim(); } catch { return null; } };

export function macStatus() {
  const lsm = readText("/sys/kernel/security/lsm");
  const selinuxEnforce = readText("/sys/fs/selinux/enforce");
  const apparmorEnabled = readText("/sys/module/apparmor/parameters/enabled");
  const label = readText("/proc/self/attr/current")?.replace(/\0/g, "") ?? null;
  return {
    modules: lsm ? lsm.split(",") : null,
    selinux: selinuxEnforce === null ? { present: false } : { present: true, mode: selinuxEnforce === "1" ? "enforcing" : "permissive" },
    apparmor: apparmorEnabled === null ? { present: false } : { present: true, enabled: apparmorEnabled === "Y" },
    /** This process's SELinux context or AppArmor profile ("unconfined" when none). */
    processLabel: label,
    lockdown: readText("/sys/kernel/security/lockdown"),
    yamaPtraceScope: readText("/proc/sys/kernel/yama/ptrace_scope"),
  };
}

export function elevationStatus() {
  return {
    sudo: findTool("sudo") !== null,
    pkexec: findTool("pkexec") !== null,
    polkitRules: ["/etc/polkit-1/rules.d", "/usr/share/polkit-1/rules.d"].filter((d) => existsSync(d)),
    note: "NeuroClaw never collects a password and never runs sudo. Privileged actions go only through pkexec, whose own dialog asks the person (Settings > Access).",
  };
}

// ---------------------------------------------------------------------------
// Effective access
// ---------------------------------------------------------------------------

export type AccessKind = "read" | "write" | "execute";

/**
 * Would this process be allowed to read / write / execute a path? Two answers:
 * the kernel's own (access(2), which counts DAC and ACLs), and the reasoning
 * from the mode bits, ACL and attributes, so the person can see why.
 */
export async function effectiveAccess(p: string, access: AccessKind) {
  if (!path.isAbsolute(p)) throw new Error(`"${p}" is not an absolute path.`);
  const flag = { read: constants.R_OK, write: constants.W_OK, execute: constants.X_OK }[access];
  let kernel: boolean;
  try { accessSync(p, flag); kernel = true; } catch { kernel = false; }
  const info = inspectFile(realpathSync(p));
  const caps = processCapabilities();
  const uid = caps.effectiveUid ?? (typeof process.getuid === "function" ? process.getuid() : -1);
  const groups = new Set(typeof process.getgroups === "function" ? process.getgroups() : []);
  const which = uid === info.uid ? "owner" : groups.has(info.gid) ? "group" : "others";
  const bits = info.mode[which];
  const reasons: string[] = [];
  reasons.push(`mode ${info.mode.symbolic} (${info.mode.octal}); this process is "${which}" (uid ${uid}), which has ${bits.read ? "r" : "-"}${bits.write ? "w" : "-"}${bits.execute ? "x" : "-"}.`);
  if (caps.effective.includes("CAP_DAC_OVERRIDE")) reasons.push("CAP_DAC_OVERRIDE is in effect: rwx checks are bypassed (execute still needs one x bit).");
  const acl = await readAcl(info.path);
  if (acl.ok && acl.extended) reasons.push("The file has an ACL beyond its mode bits (named users or groups, limited by the mask); the kernel's answer includes it.");
  if (access === "write") {
    const attrs = await readAttributes(info.path);
    if (attrs.ok && attrs.immutable) reasons.push("Immutable (chattr +i): no write, even for root.");
    if (attrs.ok && attrs.appendOnly) reasons.push("Append-only (chattr +a): data can only be added at the end.");
  }
  const mac = macStatus();
  if (mac.processLabel && mac.processLabel !== "unconfined") reasons.push(`MAC label "${mac.processLabel}" may refuse it at the moment of use even when this says yes.`);
  return { path: info.path, access, allowed: kernel, reasons };
}

// ---------------------------------------------------------------------------
// The guard: no tool ever raises privileges for the AI
// ---------------------------------------------------------------------------

/**
 * Returns why a tool call would raise privileges, or null. Applied to every
 * Linux permission tool call before any adapter, whatever is granted:
 * setting SUID/SGID, adding file capabilities, making the immutable bit go
 * away, editing sudo, polkit, PAM or MAC policy are things the person does
 * themselves, at their own terminal.
 */
export function privilegeRaise(permission: string, args: Record<string, unknown>): string | null {
  const action = typeof args.action === "string" ? args.action : "";
  const mode = typeof args.mode === "number" ? args.mode : undefined;
  const readOnly = ["", "get", "list", "inspect", "status", "context", "show", "read"].includes(action);
  if ((permission === "linux-chmod" || permission === "linux-suid-sgid-sticky" || permission === "linux-file-write") && mode !== undefined && (mode & 0o6000)) {
    return "setting SUID or SGID would let a program run with someone else's rights";
  }
  if (permission === "linux-capabilities-admin" && action === "set") return "adding file capabilities hands out parts of root";
  if (permission === "linux-file-execute" && typeof args.path === "string" && /(^|\/)(sudo|su|pkexec|doas|setcap|chattr|setfacl|visudo|chown|chmod)$/.test(args.path)) {
    return `running ${path.basename(args.path)} directly would change privileges or access rules outside NeuroClaw's checks`;
  }
  if (["linux-sudo-policy", "linux-polkit-policy", "linux-pam-configuration", "linux-selinux-policy-admin", "linux-apparmor-policy-admin", "linux-capabilities-admin", "linux-security-policy-admin", "linux-smack-policy", "linux-tomoyo-policy"].includes(permission) && !readOnly) {
    return "changing who may become root, or what the kernel's security policy allows, is the person's to do";
  }
  return null;
}

/** The whole picture for linux_permission_inventory: what this process is, and what guards the system. */
export function permissionInventory() {
  return {
    process: processCapabilities(),
    mac: macStatus(),
    elevation: elevationStatus(),
    tools: { getfacl: !!findTool("getfacl"), lsattr: !!findTool("lsattr"), getcap: !!findTool("getcap") },
  };
}

// ---------------------------------------------------------------------------
// Adapters for the Linux permission tools (read-only)
// ---------------------------------------------------------------------------

type Adapter = (args: Record<string, unknown>) => Promise<unknown>;
const needPath = (args: Record<string, unknown>): string => {
  if (typeof args.path !== "string" || !args.path) throw new Error('"path" is required.');
  return args.path;
};
const lookOnly = (tool: string, args: Record<string, unknown>, allowed: string[]): void => {
  const action = typeof args.action === "string" ? args.action : "";
  if (action && !allowed.includes(action)) {
    throw new Error(`${tool} only looks here ("${action}" would change access rules; that is done by the person, not the AI).`);
  }
};

/** Read-only adapters, keyed by the permission each tool needs. Nothing here changes a file or a policy. */
export function accessInspectionAdapters(): Record<string, Adapter> {
  return {
    "linux-file-metadata": async (a) => inspectFile(needPath(a)),
    "linux-suid-sgid-sticky": async (a) => {
      if (a.mode !== undefined) throw new Error("Special bits are only inspected here, never set by the AI.");
      const { mode } = inspectFile(needPath(a));
      return { path: a.path, octal: mode.octal, symbolic: mode.symbolic, suid: mode.suid, sgid: mode.sgid, sticky: mode.sticky };
    },
    "linux-acl-read": async (a) => readAcl(needPath(a)),
    "linux-default-acl": async (a) => {
      lookOnly("linux_default_acl", a, ["inspect", "get", "list", "show"]);
      const acl = await readAcl(needPath(a));
      return acl.ok ? { ok: true, path: acl.path, defaults: acl.defaults } : acl;
    },
    "linux-immutable-append-only": async (a) => {
      lookOnly("linux_immutable_append_only", a, ["inspect"]);
      return readAttributes(needPath(a));
    },
    "linux-capabilities-admin": async (a) => {
      lookOnly("linux_capabilities_admin", a, ["get"]);
      return typeof a.path === "string" && a.path ? readFileCapabilities(a.path) : processCapabilities();
    },
    "linux-selinux-context-read": async () => macStatus(),
    "linux-apparmor-status-read": async () => macStatus(),
    "linux-lsm-inventory": async () => macStatus(),
    "linux-sudo-policy": async (a) => { lookOnly("linux_sudo_policy", a, ["inspect", "status", "show"]); return elevationStatus(); },
    "linux-polkit-policy": async (a) => { lookOnly("linux_polkit_policy", a, ["inspect", "status", "show"]); return elevationStatus(); },
    "linux-permission-inventory": async () => permissionInventory(),
    "linux-effective-access-check": async (a) => {
      const kind = typeof a.value === "string" ? a.value : typeof a.action === "string" ? a.action : "read";
      if (!["read", "write", "execute"].includes(kind)) throw new Error('Say which access to check in "value": read, write or execute.');
      return effectiveAccess(needPath(a), kind as AccessKind);
    },
  };
}

/** The permissions accessInspectionAdapters() serves. */
export const ACCESS_INSPECTION_PERMISSIONS = Object.keys(accessInspectionAdapters());
