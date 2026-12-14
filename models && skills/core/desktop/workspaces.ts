/**
 * Virtual desktops (workspaces) on whatever desktop this is, behind one interface.
 *
 * This used to be GNOME only: gsettings for the count, GNOME Shell's Eval for
 * switching, and a GNOME Shell extension that was never in the repository. On
 * KDE, XFCE, sway or anything else the AI simply had no workspace. Each desktop
 * family exposes workspaces its own way, so each gets a small backend, and the
 * caller sees one shape:
 *
 *   kde       KWin's own D-Bus interface (org.kde.KWin /VirtualDesktopManager).
 *             Works on Plasma under both Wayland and X11.
 *   gnome     Mutter. Counts and switches through EWMH (Mutter publishes it to
 *             X11 and to XWayland under Wayland), adds and names workspaces
 *             through gsettings, and falls back to Shell.Eval where that is
 *             still allowed.
 *   sway, i3  The i3 IPC socket (sway speaks the same protocol).
 *   hyprland  Hyprland's request socket.
 *   ewmh      Any other X11 window manager with workspaces: XFCE, MATE,
 *             Cinnamon, Budgie, LXQt, Openbox, Fluxbox, KDE or GNOME on Xorg...
 *   none      No workspaces reachable (a server, a Wayland compositor with none
 *             of the above, Windows, macOS). It says so; callers keep their own
 *             bookkeeping.
 *
 * Everything here speaks the wire protocols directly (x11.ts, dbus.ts, and the
 * two sockets below), so no desktop tool has to be installed, except gsettings
 * on GNOME, which GNOME always ships.
 *
 * Indexes are 0-based positions, except on sway, i3 and Hyprland, where they are
 * the workspace numbers those compositors use themselves (1, 2, 3...). Those
 * compositors create a workspace the moment something goes there, so "add"
 * there just picks the next free number.
 */

import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { X11 } from "./x11.js";
import { DBusConnection, Variant } from "./dbus.js";
import { DesktopError } from "./errors.js";

export type WorkspaceKind = "kde" | "gnome" | "sway" | "i3" | "hyprland" | "ewmh" | "none";

export interface Workspace {
  index: number;
  name: string;
  active: boolean;
}

export interface WorkspaceBackend {
  readonly kind: WorkspaceKind;
  /** A person-readable name for what is being driven ("KDE Plasma (KWin)"). */
  readonly label: string;
  list(): Promise<Workspace[]>;
  current(): Promise<number>;
  switchTo(index: number): Promise<void>;
  /** Make a new workspace (or claim the next free one) and return its index. */
  add(name?: string): Promise<number>;
  remove(index: number): Promise<void>;
  /** Send a window there. `windowId` is the X11 id (0x...) or, on sway/i3/Hyprland, that compositor's own id. */
  moveWindow(windowId: string, index: number): Promise<void>;
}

/** Runs a program and resolves with stdout; rejects on a non-zero exit. Injectable for tests. */
export type Runner = (file: string, args: string[]) => Promise<string>;

export const runProgram: Runner = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 5000, encoding: "utf8" }, (err, stdout, stderr) => {
      if (err) reject(new DesktopError(`${file} ${args[0] ?? ""} failed: ${(stderr || err.message).trim()}`));
      else resolve(stdout);
    });
  });

function checkIndex(index: number): number {
  if (!Number.isInteger(index) || index < 0 || index > 1000) throw new DesktopError(`Invalid workspace index: ${index}`);
  return index;
}

function checkName(name: string): string {
  if (typeof name !== "string" || name.length > 100 || /[\u0000-\u001f\u007f]/.test(name)) throw new DesktopError("Invalid workspace name.");
  return name;
}

function x11WindowId(windowId: string): number {
  const id = /^0x[0-9a-f]+$/i.test(windowId) ? parseInt(windowId, 16) : /^\d+$/.test(windowId) ? parseInt(windowId, 10) : NaN;
  if (!Number.isFinite(id) || id <= 0) throw new DesktopError(`Not an X11 window id: ${windowId}`);
  return id;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// ── EWMH: any X11 window manager ──────────────────────────────────────────

export class EwmhWorkspaces implements WorkspaceBackend {
  readonly kind: WorkspaceKind = "ewmh";
  constructor(protected readonly display: string, readonly label = "X11 window manager (EWMH)") {}

  protected x<T>(fn: (x: X11) => Promise<T>): Promise<T> {
    return X11.with(fn, this.display);
  }

  async list(): Promise<Workspace[]> {
    return this.x(async x => {
      const [n, cur, names] = await Promise.all([x.desktopCount(), x.currentDesktop(), x.desktopNames()]);
      return Array.from({ length: n }, (_, i) => ({ index: i, name: names[i] || `Desktop ${i + 1}`, active: i === cur }));
    });
  }

  current(): Promise<number> {
    return this.x(x => x.currentDesktop());
  }

  async switchTo(index: number): Promise<void> {
    checkIndex(index);
    await this.x(async x => {
      const n = await x.desktopCount();
      if (index >= n) throw new DesktopError(`Workspace ${index} does not exist (there are ${n}).`);
      await x.switchDesktop(index);
    });
  }

  async add(name?: string): Promise<number> {
    if (name !== undefined) checkName(name);
    return this.x(async x => {
      const n = await x.desktopCount();
      await x.setDesktopCount(n + 1);
      // The window manager answers by updating the property; give it a moment.
      for (let i = 0; i < 40 && (await x.desktopCount()) <= n; i++) await sleep(25);
      if ((await x.desktopCount()) <= n) throw new DesktopError("The window manager did not add a workspace (it may manage the number itself).");
      if (name) {
        const names = await x.desktopNames();
        while (names.length < n + 1) names.push(`Desktop ${names.length + 1}`);
        names[n] = name;
        await x.setDesktopNames(names);
      }
      return n;
    });
  }

  async remove(index: number): Promise<void> {
    checkIndex(index);
    await this.x(async x => {
      const n = await x.desktopCount();
      if (n <= 1) throw new DesktopError("Cannot remove the last workspace.");
      if (index !== n - 1) throw new DesktopError("An X11 window manager can only drop the last workspace.");
      await x.setDesktopCount(n - 1);
    });
  }

  async moveWindow(windowId: string, index: number): Promise<void> {
    const id = x11WindowId(windowId);
    checkIndex(index);
    await this.x(x => x.moveToDesktop(id, index));
  }
}

// ── GNOME (Mutter) ────────────────────────────────────────────────────────

const WM_PREFS = "org.gnome.desktop.wm.preferences";

/** Reads `gsettings get ... workspace-names` ("@as []" or "['a', 'b']"). */
export function parseGsettingsStrings(out: string): string[] {
  const t = out.trim().replace(/^@as\s+/, "");
  return [...t.matchAll(/'((?:[^'\\]|\\.)*)'/g)].map(m => m[1].replace(/\\(.)/g, "$1"));
}

const gvString = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

export class GnomeWorkspaces implements WorkspaceBackend {
  readonly kind: WorkspaceKind = "gnome";
  readonly label = "GNOME (Mutter)";
  private readonly ewmh: EwmhWorkspaces | null;

  constructor(private readonly display: string | undefined, private readonly run: Runner = runProgram) {
    this.ewmh = display ? new EwmhWorkspaces(display) : null;
  }

  private async gget(key: string): Promise<string> {
    return (await this.run("gsettings", ["get", WM_PREFS, key])).trim();
  }

  private async dynamic(): Promise<boolean> {
    try {
      return (await this.run("gsettings", ["get", "org.gnome.mutter", "dynamic-workspaces"])).trim() === "true";
    } catch {
      return false;
    }
  }

  private async count(): Promise<number> {
    if (this.display) {
      try {
        const n = await X11.with(x => x.desktopCount(), this.display);
        if (n > 0) return n;
      } catch { /* no X: use gsettings */ }
    }
    const n = parseInt(await this.gget("num-workspaces"), 10);
    return Number.isFinite(n) && n > 0 ? n : 1;
  }

  private async names(): Promise<string[]> {
    try {
      return parseGsettingsStrings(await this.gget("workspace-names"));
    } catch {
      return [];
    }
  }

  private async shellEval(js: string): Promise<string | null> {
    let bus: DBusConnection | undefined;
    try {
      bus = await DBusConnection.connect();
      const [ok, out] = await bus.call("org.gnome.Shell", "/org/gnome/Shell", "org.gnome.Shell", "Eval", "s", [js], 3000);
      return ok ? String(out) : null; // GNOME 41+ refuses Eval outside unsafe mode: ok is false
    } catch {
      return null;
    } finally {
      bus?.close();
    }
  }

  async list(): Promise<Workspace[]> {
    const [n, names, cur] = await Promise.all([this.count(), this.names(), this.current()]);
    return Array.from({ length: n }, (_, i) => ({ index: i, name: names[i] || `Desktop ${i + 1}`, active: i === cur }));
  }

  async current(): Promise<number> {
    if (this.ewmh) {
      try { return await this.ewmh.current(); } catch { /* fall through */ }
    }
    const r = await this.shellEval("global.workspace_manager.get_active_workspace_index()");
    const m = r && /\d+/.exec(r);
    return m ? parseInt(m[0], 10) : 0;
  }

  async switchTo(index: number): Promise<void> {
    checkIndex(index);
    if (this.ewmh) {
      try { await this.ewmh.switchTo(index); return; } catch { /* fall through */ }
    }
    const r = await this.shellEval(`global.workspace_manager.get_workspace_by_index(${index}).activate(global.get_current_time())`);
    if (r === null) throw new DesktopError("GNOME would not switch workspace: no X11/XWayland to ask, and Shell.Eval is locked (GNOME 41+).");
  }

  async add(name?: string): Promise<number> {
    if (name !== undefined) checkName(name);
    const n = await this.count();
    let index: number;
    if (await this.dynamic()) {
      // Mutter always keeps one empty workspace at the end and adds another as soon as it is used.
      index = n - 1;
    } else {
      await this.run("gsettings", ["set", WM_PREFS, "num-workspaces", String(n + 1)]);
      index = n;
    }
    if (name) {
      const names = await this.names();
      while (names.length < index + 1) names.push(`Desktop ${names.length + 1}`);
      names[index] = name;
      await this.run("gsettings", ["set", WM_PREFS, "workspace-names", `[${names.map(gvString).join(", ")}]`]);
    }
    return index;
  }

  async remove(index: number): Promise<void> {
    checkIndex(index);
    if (await this.dynamic()) throw new DesktopError("GNOME manages its workspaces itself (dynamic workspaces): an empty one goes away on its own.");
    const n = await this.count();
    if (n <= 1) throw new DesktopError("Cannot remove the last workspace.");
    if (index !== n - 1) throw new DesktopError("GNOME can only drop the last workspace this way.");
    await this.run("gsettings", ["set", WM_PREFS, "num-workspaces", String(n - 1)]);
  }

  async moveWindow(windowId: string, index: number): Promise<void> {
    if (!this.ewmh) throw new DesktopError("On GNOME under Wayland only X11 (XWayland) windows can be moved between workspaces from outside.");
    await this.ewmh.moveWindow(windowId, index);
  }
}

// ── KDE Plasma (KWin) ─────────────────────────────────────────────────────

const KWIN = "org.kde.KWin";
const VDM_PATH = "/VirtualDesktopManager";
const VDM = "org.kde.KWin.VirtualDesktopManager";
const PROPS = "org.freedesktop.DBus.Properties";

export class KdeWorkspaces implements WorkspaceBackend {
  readonly kind: WorkspaceKind = "kde";
  readonly label = "KDE Plasma (KWin)";
  private readonly ewmh: EwmhWorkspaces | null;

  constructor(display: string | undefined, private readonly connect: () => Promise<DBusConnection> = () => DBusConnection.connect()) {
    this.ewmh = display ? new EwmhWorkspaces(display) : null;
  }

  private async bus<T>(fn: (b: DBusConnection) => Promise<T>): Promise<T> {
    const b = await this.connect();
    try { return await fn(b); } finally { b.close(); }
  }

  private async prop(b: DBusConnection, name: string): Promise<unknown> {
    const [v] = await b.call(KWIN, VDM_PATH, PROPS, "Get", "ss", [VDM, name]);
    return v instanceof Variant ? v.value : v;
  }

  /** [position, id, name] for every desktop, in order. */
  private async desktops(b: DBusConnection): Promise<{ position: number; id: string; name: string }[]> {
    const raw = (await this.prop(b, "desktops")) as unknown[][];
    return raw.map(([position, id, name]) => ({ position: Number(position), id: String(id), name: String(name) })).sort((a, c) => a.position - c.position);
  }

  /** Whether KWin answers on this bus: the probe uses it. */
  async reachable(): Promise<boolean> {
    try { await this.bus(b => this.prop(b, "count")); return true; } catch { return false; }
  }

  list(): Promise<Workspace[]> {
    return this.bus(async b => {
      const [ds, cur] = await Promise.all([this.desktops(b), this.prop(b, "current")]);
      return ds.map((d, i) => ({ index: i, name: d.name || `Desktop ${i + 1}`, active: d.id === cur }));
    });
  }

  current(): Promise<number> {
    return this.bus(async b => {
      const [ds, cur] = await Promise.all([this.desktops(b), this.prop(b, "current")]);
      return Math.max(0, ds.findIndex(d => d.id === cur));
    });
  }

  switchTo(index: number): Promise<void> {
    checkIndex(index);
    return this.bus(async b => {
      const ds = await this.desktops(b);
      if (!ds[index]) throw new DesktopError(`Workspace ${index} does not exist (there are ${ds.length}).`);
      await b.call(KWIN, VDM_PATH, PROPS, "Set", "ssv", [VDM, "current", new Variant("s", ds[index].id)]);
    });
  }

  add(name?: string): Promise<number> {
    if (name !== undefined) checkName(name);
    return this.bus(async b => {
      const n = (await this.desktops(b)).length;
      await b.call(KWIN, VDM_PATH, VDM, "createDesktop", "us", [n, name || `Desktop ${n + 1}`]);
      return n;
    });
  }

  remove(index: number): Promise<void> {
    checkIndex(index);
    return this.bus(async b => {
      const ds = await this.desktops(b);
      if (ds.length <= 1) throw new DesktopError("Cannot remove the last workspace.");
      if (!ds[index]) throw new DesktopError(`Workspace ${index} does not exist.`);
      await b.call(KWIN, VDM_PATH, VDM, "removeDesktop", "s", [ds[index].id]);
    });
  }

  async moveWindow(windowId: string, index: number): Promise<void> {
    // KWin has no D-Bus call to move another program's window; X11 and XWayland windows take the EWMH request.
    if (!this.ewmh) throw new DesktopError("On Plasma under Wayland only X11 (XWayland) windows can be moved between workspaces from outside.");
    await this.ewmh.moveWindow(windowId, index);
  }
}

// ── sway and i3 (the i3 IPC protocol) ─────────────────────────────────────

const I3_MAGIC = Buffer.from("i3-ipc");
const I3_RUN_COMMAND = 0;
const I3_GET_WORKSPACES = 1;

/** One request on the i3/sway IPC socket: "i3-ipc", u32 length, u32 type, JSON payload; the reply has the same frame. */
export function i3Request(socketPath: string, type: number, payload = ""): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const body = Buffer.from(payload, "utf8");
    const head = Buffer.alloc(14);
    I3_MAGIC.copy(head, 0);
    head.writeUInt32LE(body.length, 6);
    head.writeUInt32LE(type, 10);
    const sock = net.createConnection(socketPath);
    let buf = Buffer.alloc(0);
    const timer = setTimeout(() => { sock.destroy(); reject(new DesktopError("The window manager's IPC socket did not answer.")); }, 3000);
    sock.on("connect", () => sock.write(Buffer.concat([head, body])));
    sock.on("data", d => {
      buf = Buffer.concat([buf, d as Buffer]);
      if (buf.length < 14) return;
      const len = buf.readUInt32LE(6);
      if (buf.length < 14 + len) return;
      clearTimeout(timer);
      sock.end();
      try { resolve(JSON.parse(buf.subarray(14, 14 + len).toString("utf8"))); } catch (e) { reject(new DesktopError(`Bad IPC reply: ${(e as Error).message}`)); }
    });
    sock.on("error", e => { clearTimeout(timer); reject(new DesktopError(`IPC socket: ${e.message}`)); });
  });
}

interface I3Workspace { num: number; name: string; focused: boolean }

export class I3Workspaces implements WorkspaceBackend {
  readonly label: string;
  constructor(private readonly socketPath: string, readonly kind: WorkspaceKind = "sway") {
    this.label = kind === "sway" ? "sway" : "i3";
  }

  private async command(cmd: string): Promise<void> {
    const r = (await i3Request(this.socketPath, I3_RUN_COMMAND, cmd)) as { success: boolean; error?: string }[];
    const bad = r.find(x => !x.success);
    if (bad) throw new DesktopError(`${this.label}: ${bad.error ?? "command failed"}`);
  }

  private async raw(): Promise<I3Workspace[]> {
    return ((await i3Request(this.socketPath, I3_GET_WORKSPACES)) as I3Workspace[]).sort((a, b) => a.num - b.num);
  }

  async list(): Promise<Workspace[]> {
    return (await this.raw()).map(w => ({ index: w.num, name: w.name, active: w.focused }));
  }

  async current(): Promise<number> {
    return (await this.raw()).find(w => w.focused)?.num ?? 1;
  }

  switchTo(index: number): Promise<void> {
    return this.command(`workspace number ${checkIndex(index)}`);
  }

  async add(name?: string): Promise<number> {
    if (name !== undefined) checkName(name);
    // A workspace exists while something is on it; the next free number is ours.
    const n = Math.max(0, ...(await this.raw()).map(w => w.num).filter(x => x >= 0)) + 1;
    if (name) this.names.set(n, name);
    return n;
  }

  /** Names chosen for numbers not yet materialized; applied when a window is first sent there. */
  private names = new Map<number, string>();

  async remove(): Promise<void> {
    throw new DesktopError(`${this.label} removes a workspace by itself once nothing is on it.`);
  }

  async moveWindow(windowId: string, index: number): Promise<void> {
    checkIndex(index);
    if (!/^(0x)?[0-9a-f]+$/i.test(windowId)) throw new DesktopError(`Not a window id: ${windowId}`);
    // sway addresses its own containers by con_id; i3 (and XWayland windows on sway) by the X11 id.
    const criteria = /^0x/i.test(windowId) ? `id=${parseInt(windowId, 16)}` : this.kind === "sway" ? `con_id=${windowId}` : `id=${windowId}`;
    const label = this.names.get(index);
    const target = label ? `"${index}:${label.replace(/["\\]/g, "")}"` : `number ${index}`;
    await this.command(`[${criteria}] move container to workspace ${target}`);
    this.names.delete(index);
  }
}

// ── Hyprland ──────────────────────────────────────────────────────────────

export function hyprlandSocket(env: NodeJS.ProcessEnv): string | null {
  const sig = env.HYPRLAND_INSTANCE_SIGNATURE;
  if (!sig || /[/\\]/.test(sig)) return null;
  const candidates = [env.XDG_RUNTIME_DIR && path.join(env.XDG_RUNTIME_DIR, "hypr", sig, ".socket.sock"), path.join("/tmp/hypr", sig, ".socket.sock")];
  return candidates.find((p): p is string => !!p && fs.existsSync(p)) ?? null;
}

/** One request on Hyprland's socket: write the request, read until it closes. */
export function hyprRequest(socketPath: string, request: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection(socketPath);
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => { sock.destroy(); reject(new DesktopError("Hyprland did not answer.")); }, 3000);
    sock.on("connect", () => sock.write(request));
    sock.on("data", d => chunks.push(d as Buffer));
    sock.on("end", () => { clearTimeout(timer); resolve(Buffer.concat(chunks).toString("utf8")); });
    sock.on("error", e => { clearTimeout(timer); reject(new DesktopError(`Hyprland socket: ${e.message}`)); });
  });
}

export class HyprlandWorkspaces implements WorkspaceBackend {
  readonly kind: WorkspaceKind = "hyprland";
  readonly label = "Hyprland";
  constructor(private readonly socketPath: string) {}

  private async json<T>(what: string): Promise<T> {
    return JSON.parse(await hyprRequest(this.socketPath, `j/${what}`)) as T;
  }

  private async dispatch(args: string): Promise<void> {
    const r = (await hyprRequest(this.socketPath, `dispatch ${args}`)).trim();
    if (r !== "ok") throw new DesktopError(`Hyprland: ${r}`);
  }

  async list(): Promise<Workspace[]> {
    const [all, active] = await Promise.all([this.json<{ id: number; name: string }[]>("workspaces"), this.json<{ id: number }>("activeworkspace")]);
    return all.filter(w => w.id > 0).sort((a, b) => a.id - b.id).map(w => ({ index: w.id, name: w.name, active: w.id === active.id }));
  }

  async current(): Promise<number> {
    return (await this.json<{ id: number }>("activeworkspace")).id;
  }

  switchTo(index: number): Promise<void> {
    return this.dispatch(`workspace ${checkIndex(index)}`);
  }

  async add(name?: string): Promise<number> {
    if (name !== undefined) checkName(name);
    return Math.max(0, ...(await this.list()).map(w => w.index)) + 1;
  }

  async remove(): Promise<void> {
    throw new DesktopError("Hyprland removes a workspace by itself once nothing is on it.");
  }

  async moveWindow(windowId: string, index: number): Promise<void> {
    checkIndex(index);
    if (!/^0x[0-9a-f]+$/i.test(windowId)) throw new DesktopError(`Not a Hyprland window address: ${windowId}`);
    await this.dispatch(`movetoworkspacesilent ${index},address:${windowId}`);
  }
}

// ── nothing to drive ──────────────────────────────────────────────────────

export class NoWorkspaces implements WorkspaceBackend {
  readonly kind: WorkspaceKind = "none";
  readonly label: string;
  constructor(readonly reason: string) {
    this.label = "none";
  }
  private refuse(): never {
    throw new DesktopError(this.reason);
  }
  async list(): Promise<Workspace[]> { return []; }
  async current(): Promise<number> { return 0; }
  async switchTo(): Promise<void> { this.refuse(); }
  async add(): Promise<number> { return this.refuse(); }
  async remove(): Promise<void> { this.refuse(); }
  async moveWindow(): Promise<void> { this.refuse(); }
}

// ── picking one ───────────────────────────────────────────────────────────

/** Which desktop this session says it is, from XDG_CURRENT_DESKTOP / XDG_SESSION_DESKTOP / DESKTOP_SESSION. */
export function desktopNames(env: NodeJS.ProcessEnv): string[] {
  return [env.XDG_CURRENT_DESKTOP, env.XDG_SESSION_DESKTOP, env.DESKTOP_SESSION]
    .flatMap(v => String(v ?? "").split(":"))
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);
}

const LABELS: Record<WorkspaceKind, string> = {
  kde: "KDE Plasma (KWin)", gnome: "GNOME (Mutter)", sway: "sway", i3: "i3", hyprland: "Hyprland", ewmh: "X11 window manager (EWMH)", none: "simulated",
};

/**
 * A quick, synchronous guess from the environment alone (no connection made),
 * for places that cannot wait, such as a capability list. pickWorkspaces() is
 * the real answer.
 */
export function guessWorkspaces(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): { kind: WorkspaceKind; label: string } {
  const g = (kind: WorkspaceKind) => ({ kind, label: LABELS[kind] });
  if (platform === "win32" || platform === "darwin") return g("none");
  const names = desktopNames(env);
  if (env.HYPRLAND_INSTANCE_SIGNATURE) return g("hyprland");
  if (env.SWAYSOCK) return g("sway");
  if (env.I3SOCK) return g("i3");
  if (names.some(n => n === "kde" || n.startsWith("plasma"))) return g("kde");
  if (names.some(n => n === "gnome" || n.startsWith("gnome-") || n === "ubuntu" || n === "pop")) return g("gnome");
  if (names.includes("i3")) return g("i3");
  if (env.DISPLAY) return g("ewmh");
  return g("none");
}

export interface PickOptions {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  run?: Runner;
}

/**
 * Find the workspace backend for this session. Never throws: when nothing can
 * be driven, the answer is a NoWorkspaces that says why.
 *
 * Order matters only where two could answer: a compositor's own socket beats
 * EWMH (sway's XWayland has no EWMH desktops), and KWin's D-Bus beats EWMH on
 * Plasma (it works under Wayland too).
 */
export async function pickWorkspaces(opts: PickOptions = {}): Promise<WorkspaceBackend> {
  const env = opts.env ?? process.env;
  const platform = opts.platform ?? process.platform;
  if (platform === "win32" || platform === "darwin") {
    return new NoWorkspaces(`Workspaces on ${platform === "win32" ? "Windows" : "macOS"} are not driven from here.`);
  }
  const names = desktopNames(env);
  const display = env.DISPLAY || undefined;

  const hypr = hyprlandSocket(env);
  if (hypr) return new HyprlandWorkspaces(hypr);

  if (env.SWAYSOCK && fs.existsSync(env.SWAYSOCK)) return new I3Workspaces(env.SWAYSOCK, "sway");

  if (names.some(n => n === "kde" || n === "plasma" || n.startsWith("plasma"))) {
    const kde = new KdeWorkspaces(display);
    if (await kde.reachable()) return kde;
  }

  if (names.some(n => n === "gnome" || n.startsWith("gnome-") || n === "ubuntu" || n === "pop")) {
    return new GnomeWorkspaces(display, opts.run);
  }

  if (display) {
    try {
      const found = await X11.with(async x => ({ desktops: await x.hasDesktops(), i3: await x.i3SocketPath() }), display);
      const i3 = env.I3SOCK || found.i3;
      if (i3 && fs.existsSync(i3)) return new I3Workspaces(i3, "i3");
      if (found.desktops) return new EwmhWorkspaces(display, names[0] ? `${names[0]} (EWMH)` : "X11 window manager (EWMH)");
      if (!env.WAYLAND_DISPLAY) return new NoWorkspaces("The X11 display has no window manager that publishes workspaces.");
    } catch { /* no reachable X display */ }
  }

  if (env.WAYLAND_DISPLAY) {
    return new NoWorkspaces(`This Wayland desktop (${names[0] || "unknown"}) has no workspace interface this can reach. KDE Plasma, GNOME, sway, i3, Hyprland and any X11 window manager are covered.`);
  }
  return new NoWorkspaces("There is no graphical session, so there are no workspaces.");
}
