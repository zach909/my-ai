/**
 * Multi-desktop management on any Linux desktop.
 * Provides isolated desktop environments for AI and user to prevent interference.
 *
 * The real workspaces come from `models && skills/core/desktop/workspaces.ts`,
 * which drives KDE Plasma, GNOME, sway, i3, Hyprland and any X11 window manager
 * each through its own interface. Where none of those is reachable this keeps
 * the simulated session model. Input isolation uses xinput, which works under
 * any X11 window manager. This is the single canonical MultiDesktopManager —
 * do not duplicate it elsewhere.
 */

import { execSync, spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { pickWorkspaces, type WorkspaceBackend, type WorkspaceKind } from '../models && skills/core/desktop/workspaces.js';

// Same destructive-command denylist as desktop-app/src/main/main.js's
// isBlockedCommand() (itself ported from plugin_terminal.py's _is_blocked)
// -- launchOnDesktop() below runs `command` through a real shell (it needs
// shell:true to support pipes/redirects in an arbitrary command line, the
// same reason plugin_desktop.py's _launch_on_desktop keeps shell=True rather
// than switching to execFile), so an unguarded caller can run anything,
// including fork bombs and `rm -rf /`.
const FORK_BOMB = /:\(\)\{\s*[:\s|&]+\};:/;
const DANGEROUS_SIMPLE = /\bmkfs|\bshutdown|\breboot|\bhalt|\bpoweroff/i;
const DD_RAW_DISK = /\bdd\b.*\bof=\/dev\/(sd[a-z]|nvme|mmcblk)/i;
const RM_CMD = /\brm\b/i;
const RM_RECURSIVE = /(?<![\w-])-[a-zA-Z]*r[a-zA-Z]*(?![\w-])|--recursive\b/i;
const RM_FORCE = /(?<![\w-])-[a-zA-Z]*f[a-zA-Z]*(?![\w-])|--force\b/i;
const ROOT_LIKE_PATH = /(?<!\S)\/+[*.]{0,3}(?=\s|$|;|&|\|)/;

function isBlockedCommand(cmd: string): boolean {
  if (FORK_BOMB.test(cmd) || DANGEROUS_SIMPLE.test(cmd) || DD_RAW_DISK.test(cmd)) return true;
  if (RM_CMD.test(cmd) && RM_RECURSIVE.test(cmd) && RM_FORCE.test(cmd) && ROOT_LIKE_PATH.test(cmd)) return true;
  return false;
}

export interface DesktopSession {
  id: string;
  name: string;
  ownerId: string;
  isActive: boolean;
  workspaceCount: number;
}

export interface InputDevice {
  id: string;
  type: 'keyboard' | 'mouse' | 'touchpad' | 'tablet';
  name: string;
  assignedDesktop: string | null;
}

export interface VirtualDevice {
  id: string;
  type: 'keyboard' | 'mouse';
  name: string;
  created: number;
  /** xinput master device id, present only when backed by a real xinput device */
  masterId?: number;
}

export interface DeviceBinding {
  deviceId: string;
  desktopId: string;
  mode: 'exclusive' | 'shared';
}

export class MultiDesktopManager {
  private sessions: Map<string, DesktopSession>;
  private inputDevices: Map<string, InputDevice>;
  private virtualDevices: Map<string, VirtualDevice>;
  private bindings: Map<string, DeviceBinding>;
  private currentDesktop: string = 'user';
  private xinputAvailable: boolean = false;
  private uinputAvailable: boolean = false;
  /** The real workspace backend for this desktop, found once and shared. */
  private backendReady: Promise<WorkspaceBackend>;
  private backend: WorkspaceBackend | null = null;
  /** Real OS workspace index for each session on this one physical machine. */
  private workspaceIndices = new Map<string, number>();
  /** Real workspace index backing the 'ai' session, once initialized */
  private aiWorkspaceIndex: number = -1;
  /** Real workspace index the user was on when the AI workspace was made */
  private userWorkspaceIndex: number = -1;
  /** Last real workspace count seen, for the synchronous getDesktopCount() */
  private realCount: number = 0;
  /** Real workspace moves, run one after another so a switch-launch-switch-back stays in order */
  private queue: Promise<unknown> = Promise.resolve();
  /** Physical devices isolateAiInput() floated, with their type, so restore puts each back on the right master */
  private floated: { id: string; type: 'pointer' | 'keyboard' }[] = [];

  constructor(backend?: WorkspaceBackend | Promise<WorkspaceBackend>) {
    this.sessions = new Map();
    this.inputDevices = new Map();
    this.virtualDevices = new Map();
    this.bindings = new Map();
    this.initializeDefaultSessions();
    this.checkSystemCapabilities();
    this.backendReady = Promise.resolve(backend ?? pickWorkspaces()).then(async b => {
      this.backend = b;
      if (b.kind !== 'none') {
        try {
          const workspaces = await b.list();
          this.realCount = workspaces.length;
          const current = workspaces.find(w => w.active)?.index ?? await b.current();
          this.userWorkspaceIndex = current;
          this.workspaceIndices.set('user', current);
        } catch {
          // Keep the backend capability visible; operations report their own failures.
        }
      }
      return b;
    });
  }

  /** The workspace backend, once found (KDE, GNOME, sway, i3, Hyprland, EWMH, or none). */
  getWorkspaceBackend(): Promise<WorkspaceBackend> {
    return this.backendReady;
  }

  /** Which desktop's workspaces are being driven, or 'none' (also 'none' until detection finishes). */
  getDesktopKind(): WorkspaceKind {
    return this.backend?.kind ?? 'none';
  }

  /** A person-readable name for it, such as "KDE Plasma (KWin)". */
  getDesktopLabel(): string {
    return this.backend && this.backend.kind !== 'none' ? this.backend.label : 'simulated';
  }

  /** True when real workspaces are being driven on this desktop (whichever desktop it is). */
  hasRealWorkspaces(): boolean {
    return this.getDesktopKind() !== 'none';
  }

  /** Queue a real workspace operation; failures are best effort and never reach the caller. */
  private onDesktop(fn: (b: WorkspaceBackend) => Promise<unknown>): Promise<void> {
    const next = this.queue.then(() => this.backendReady).then(b => (b.kind === 'none' ? undefined : fn(b))).then(() => undefined, () => undefined);
    this.queue = next;
    return next;
  }

  /** Resolves once every real workspace operation asked for so far has run. */
  settled(): Promise<void> {
    return this.queue.then(() => undefined);
  }

  private checkSystemCapabilities(): void {
    this.xinputAvailable = this.checkXinput();
    this.uinputAvailable = existsSync('/dev/uinput');
  }

  private checkXinput(): boolean {
    try {
      execSync('xinput --version 2>/dev/null', { encoding: 'utf8', timeout: 2000 });
      return true;
    } catch { return false; }
  }

  private initializeDefaultSessions(): void {
    this.sessions.set('user', {
      id: 'user',
      name: 'User Desktop',
      ownerId: 'user',
      isActive: true,
      workspaceCount: 4
    });

    this.sessions.set('ai', {
      id: 'ai',
      name: 'AI Desktop',
      ownerId: 'ai',
      isActive: false,
      workspaceCount: 8
    });
  }

  /**
   * Initialize AI workspace - activates AI desktop session, and makes a real
   * workspace for it on whatever desktop this is (named "AI Desktop" where the
   * desktop keeps names).
   */
  async initAiWorkspace(): Promise<string> {
    if (this.aiWorkspaceIndex < 0) {
      await this.onDesktop(async b => {
        this.userWorkspaceIndex = await b.current().catch(() => -1);
        this.aiWorkspaceIndex = await b.add('AI Desktop');
        this.workspaceIndices.set('user', this.userWorkspaceIndex);
        this.workspaceIndices.set('ai', this.aiWorkspaceIndex);
        this.realCount = (await b.list().catch(() => [])).length;
      });
    }
    this.activateSession('ai');
    return 'ai_workspace_initialized';
  }

  /** The real workspace index backing the AI session, or -1 when there is none. */
  getAiWorkspaceIndex(): number {
    return this.aiWorkspaceIndex;
  }

  /**
   * Create virtual pointer device for AI
   */
  createAiVirtualPointer(): VirtualDevice {
    return this.createVirtualDevice('mouse', 'AI Virtual Pointer');
  }

  /**
   * Create virtual keyboard device for AI
   */
  createAiVirtualKeyboard(): VirtualDevice {
    return this.createVirtualDevice('keyboard', 'AI Virtual Keyboard');
  }

  /** Create another independently addressable virtual pointer in the registry. */
  createVirtualPointer(name = "AI Virtual Pointer"): VirtualDevice {
    return this.createVirtualDevice('mouse', name);
  }

  /** Create another independently addressable virtual keyboard in the registry. */
  createVirtualKeyboard(name = "AI Virtual Keyboard"): VirtualDevice {
    return this.createVirtualDevice('keyboard', name);
  }

  /** Remove exactly the requested virtual device. */
  destroyVirtualDevice(deviceId: string): boolean {
    return this.removeVirtualDevice(deviceId);
  }

  /** Create a session and provision a real OS workspace on this same computer when supported. */
  async createManagedDesktop(name: string, ownerId = "ai"): Promise<DesktopSession> {
    const cleanName = name.trim();
    if (!cleanName || cleanName.length > 80) throw new Error("Desktop name must be 1-80 characters.");
    if (!/^[a-zA-Z0-9_. -]+$/.test(cleanName)) throw new Error("Desktop name contains unsupported characters.");
    if (!ownerId || ownerId.length > 80) throw new Error("Invalid desktop owner.");
    const backend = await this.backendReady;
    const session = this.createSession(cleanName, ownerId);
    if (backend.kind !== "none") {
      try {
        const index = await backend.add(cleanName);
        this.workspaceIndices.set(session.id, index);
        this.realCount = (await backend.list()).length;
      } catch (error) {
        this.sessions.delete(session.id);
        throw new Error(`Could not create OS workspace for "${cleanName}": ${(error as Error).message}`);
      }
    }
    return { ...session };
  }

  listManagedDesktops(): DesktopSession[] {
    return this.listSessions().map(session => ({ ...session }));
  }

  async activateManagedDesktop(desktopId: string): Promise<boolean> {
    const session = this.sessions.get(desktopId);
    if (!session) return false;
    const backend = await this.backendReady;
    const workspace = this.workspaceIndices.get(desktopId);
    if (backend.kind !== "none") {
      if (workspace === undefined) return false;
      await backend.switchTo(workspace);
    }
    return this.activateSession(desktopId);
  }

  private createVirtualDevice(type: 'mouse' | 'keyboard', name: string): VirtualDevice {
    const cleanName = name.trim();
    if (!cleanName || cleanName.length > 80 || /[\r\n\0]/.test(cleanName)) {
      throw new Error("Virtual device name must be 1-80 printable characters.");
    }
    const id = `virt_${type}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let masterId: number | undefined;

    if (this.xinputAvailable) {
      const xinputName = `${cleanName} ${id.slice(-6)}`;
      try {
        execFileSync("xinput", ["create-master", xinputName], { encoding: "utf8", timeout: 5000, stdio: "ignore" });
        const listing = execFileSync("xinput", ["list", "--short"], { encoding: "utf8", timeout: 3000 });
        const masterLabel = `${xinputName} ${type}`;
        const line = listing.split("\n").find(entry =>
          entry.includes(masterLabel) && entry.includes(`[master ${type}`)
        );
        const found = line?.match(/\bid=(\d+)\b/);
        if (found) {
          const parsed = Number(found[1]);
          if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 255) masterId = parsed;
        }
        if (masterId === undefined) {
          // The pair was created but could not be addressed safely. Remove the
          // new master pair rather than retaining an unusable virtual device.
          const created = listing.split("\n").filter(entry => entry.includes(xinputName) && entry.includes("[master "));
          const firstId = created[0]?.match(/\bid=(\d+)\b/)?.[1];
          if (firstId) {
            try { execFileSync("xinput", ["remove-master", firstId], { timeout: 3000, stdio: "ignore" }); } catch { /* best effort */ }
          }
        }
      } catch {
        // Keep a registry-only device; callers must inspect masterId/backend
        // and must never mistake this for OS-level independent input.
      }
    }

    const device: VirtualDevice = {
      id, type, name: cleanName, created: Date.now(),
      ...(masterId !== undefined ? { masterId } : {})
    };
    this.virtualDevices.set(id, device);
    this.inputDevices.set(id, { id, type, name: cleanName, assignedDesktop: 'ai' });
    this.assignDeviceToDevice(id, 'ai');
    return device;
  }

  /**
   * Get AI workspace status
   */
  getAiWorkspace(): string {
    const aiSession = this.sessions.get('ai');
    return aiSession?.isActive ? 'active' : 'inactive';
  }


  hasXinput(): boolean {
    return this.xinputAvailable;
  }

  hasUinput(): boolean {
    return this.uinputAvailable;
  }

  getCurrentDesktop(): string {
    return this.currentDesktop;
  }

  listDesktops(): string[] {
    return Array.from(this.sessions.keys());
  }

  getDesktopCount(): number {
    if (this.hasRealWorkspaces() && this.realCount > 0) return this.realCount;
    return this.sessions.size;
  }

  getVirtualDevices(): VirtualDevice[] {
    return Array.from(this.virtualDevices.values());
  }

  getAllBindings(): DeviceBinding[] {
    return Array.from(this.bindings.values());
  }

  /**
   * Focus AI desktop — switches the real workspace when there is one.
   */
  focusAiDesktop(): boolean {
    if (this.aiWorkspaceIndex >= 0) {
      const index = this.aiWorkspaceIndex;
      void this.onDesktop(b => b.switchTo(index));
    }
    return this.switchToDesktop('ai');
  }

  focusUserDesktop(): boolean {
    if (this.aiWorkspaceIndex >= 0) {
      void this.onDesktop(async b => {
        const list = await b.list();
        const back = this.userWorkspaceIndex >= 0 && this.userWorkspaceIndex !== this.aiWorkspaceIndex ? this.userWorkspaceIndex
          : list.find(w => w.index !== this.aiWorkspaceIndex)?.index;
        if (back !== undefined) await b.switchTo(back);
      });
    }
    return this.switchToDesktop('user');
  }

  /**
   * Move an already-open window (by its X11 id, or the compositor's own id on
   * sway/i3/Hyprland) to the real workspace backing the given desktop session.
   */
  moveWindowToDesktop(windowId: string, desktopId: string): void {
    if (typeof windowId !== 'string' || windowId.trim().startsWith('-') || !/^[a-zA-Z0-9xX]+$/.test(windowId.trim())) {
      throw new Error('Security Error: Invalid or malicious windowId detected.');
    }
    if (typeof desktopId !== 'string' || !/^[a-zA-Z0-9_]+$/.test(desktopId)) {
      throw new Error('Security Error: Invalid desktopId.');
    }
    // Validate windowId to prevent shell/command injection or argument injection
    if (!/^[a-zA-Z0-9_xX-]+$/.test(windowId)) {
      return;
    }
    if (!/^[a-fA-F0-9xX]+$/.test(windowId)) {
      throw new Error('Security Error: Invalid windowId format');
    }
    if (!this.sessions.has(desktopId)) {
      throw new Error('Security Error: Unknown desktopId');
    }
    if (!/^[a-zA-Z0-9_xX][a-zA-Z0-9_xX-]*$/.test(windowId)) return;
    const index = this.workspaceIndices.get(desktopId);
    if (index === undefined) return;
    void this.onDesktop(b => b.moveWindow(windowId.trim(), index));
  }

  /**
   * Launch a command on the given desktop session (defaults to 'ai') without
   * disturbing whichever desktop is currently focused.
   */
  launchOnDesktop(command: string, desktopId: string = 'ai'): void {
    if (isBlockedCommand(command)) return;
    if (typeof desktopId !== 'string' || !/^[a-zA-Z0-9_]+$/.test(desktopId)) {
      throw new Error('Security Error: Invalid desktopId.');
    }
    const cur = this.currentDesktop;
    if (!this.sessions.has(desktopId)) throw new Error('Unknown desktop session.');
    const real = this.workspaceIndices.get(desktopId) ?? -1;
    const run = () => {
      try {
        const proc = spawn(command, [], {
          shell: true, stdio: 'ignore', detached: true,
          env: { ...process.env, DESKTOP: desktopId },
        });
        proc.unref();
      } catch { /* best effort */ }
    };
    this.switchToDesktop(desktopId);
    if (real < 0) {
      run();
    } else {
      // Show the target workspace, start the program so its window opens there, then go back.
      let back = -1;
      void this.onDesktop(async b => {
        back = await b.current();
        if (back !== real) await b.switchTo(real);
      });
      void this.queue.then(run);
      void this.onDesktop(async b => {
        await new Promise(r => setTimeout(r, 500));
        if (back >= 0 && back !== real) await b.switchTo(back);
      });
    }
    if (cur !== desktopId) this.switchToDesktop(cur);
  }

  /**
   * List physical input devices — queried live via xinput when available.
   */
  listPhysicalInputDevices(): InputDevice[] {
    if (this.xinputAvailable) {
      try {
        const out = execSync('xinput list --name-only 2>/dev/null || xinput list 2>/dev/null', { encoding: 'utf8', timeout: 3000 });
        const lines = out.trim().split('\n').filter(l => l.length > 0);
        return lines.map((l, i) => {
          const name = l.trim();
          const lower = name.toLowerCase();
          const type: InputDevice['type'] = lower.includes('touchpad') ? 'touchpad'
            : lower.includes('tablet') ? 'tablet'
            : (lower.includes('mouse') || lower.includes('pointer')) ? 'mouse'
            : 'keyboard';
          return { id: `phys_${i}`, type, name, assignedDesktop: null };
        });
      } catch { /* fall through to registered devices */ }
    }
    return Array.from(this.inputDevices.values()).filter(
      d => !d.id.startsWith('virt_')
    );
  }

  removeVirtualDevice(deviceId: string): boolean {
    const dev = this.virtualDevices.get(deviceId);
    if (!dev) return false;
    if (dev.masterId !== undefined && this.xinputAvailable) {
      try {
        execFileSync("xinput", ["remove-master", String(dev.masterId)], { timeout: 3000, stdio: "ignore" });
      } catch { /* best effort */ }
    }
    this.bindings.forEach((binding, key) => {
      if (binding.deviceId === deviceId) this.bindings.delete(key);
    });
    this.inputDevices.delete(deviceId);
    return this.virtualDevices.delete(deviceId);
  }

  /**
   * Isolate AI input — floats real physical devices off the core pointer/keyboard
   * (via xinput) in addition to the simulated assignment bookkeeping.
   */
  isolateAiInput(): boolean {
    if (this.xinputAvailable) {
      try {
        const r = execSync('xinput list', { encoding: 'utf8', timeout: 3000 });
        for (const line of r.split('\n')) {
          const idMatch = line.match(/id=(\d+)/);
          if (!idMatch) continue;
          if (line.includes('XTEST') || line.includes('Virtual core')) continue;
          const type = /slave\s+keyboard/.test(line) ? 'keyboard' : /slave\s+pointer/.test(line) ? 'pointer' : null;
          if (!type) continue;
          try {
            execFileSync('xinput', ['float', idMatch[1]], { timeout: 2000, stdio: 'ignore' });
            if (!this.floated.some(f => f.id === idMatch[1])) this.floated.push({ id: idMatch[1], type });
          } catch { /* best effort */ }
        }
      } catch { /* fall through to simulated bookkeeping */ }
    }
    for (const [id] of this.virtualDevices) {
      this.assignDeviceToDevice(id, 'ai');
    }
    return true;
  }

  /**
   * Restore user input — reattaches the physical devices isolateAiInput()
   * floated, each to the core master of its own type, in addition to clearing
   * simulated assignments.
   */
  restoreUserInput(): boolean {
    if (this.xinputAvailable) {
      for (const f of this.floated) {
        const master = f.type === 'pointer' ? 'Virtual core pointer' : 'Virtual core keyboard';
        try { execFileSync('xinput', ['reattach', f.id, master], { timeout: 3000, stdio: 'ignore' }); } catch { /* best effort */ }
      }
    }
    this.floated = [];
    for (const device of this.inputDevices.values()) {
      device.assignedDesktop = null;
    }
    return true;
  }

  bindDeviceToWorkspace(deviceId: string, workspaceId: string, mode: 'exclusive' | 'shared' = 'exclusive'): boolean {
    const binding: DeviceBinding = {
      deviceId,
      desktopId: workspaceId,
      mode
    };
    this.bindings.set(`${deviceId}_${workspaceId}`, binding);
    return this.assignDeviceToDevice(deviceId, workspaceId);
  }

  unbindDevice(deviceId: string): boolean {
    for (const [key, binding] of this.bindings) {
      if (binding.deviceId === deviceId) {
        this.bindings.delete(key);
      }
    }
    const device = this.inputDevices.get(deviceId);
    if (device) {
      device.assignedDesktop = null;
    }
    return true;
  }

  createSession(name: string, ownerId: string): DesktopSession {
    const id = `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const session: DesktopSession = {
      id,
      name,
      ownerId,
      isActive: false,
      workspaceCount: 4
    };
    this.sessions.set(id, session);
    return session;
  }

  getSession(sessionId: string): DesktopSession | undefined {
    return this.sessions.get(sessionId);
  }

  activateSession(sessionId: string): boolean {
    const session = this.sessions.get(sessionId);
    if (!session) return false;

    for (const [, s] of this.sessions) {
      s.isActive = false;
    }

    session.isActive = true;
    this.currentDesktop = sessionId;
    return true;
  }

  getCurrentSession(): DesktopSession | undefined {
    return this.sessions.get(this.currentDesktop);
  }

  registerInputDevice(device: InputDevice): void {
    this.inputDevices.set(device.id, device);
  }

  assignDeviceToDevice(deviceId: string, desktopId: string): boolean {
    const device = this.inputDevices.get(deviceId);
    if (!device) return false;
    device.assignedDesktop = desktopId;
    return true;
  }

  getInputForDesktop(desktopId: string): InputDevice[] {
    return Array.from(this.inputDevices.values()).filter(
      d => d.assignedDesktop === desktopId || d.assignedDesktop === null
    );
  }

  switchToDesktop(desktopId: string): boolean {
    return this.activateSession(desktopId);
  }

  getWorkspaceCount(desktopId: string): number {
    const session = this.sessions.get(desktopId);
    return session?.workspaceCount ?? 4;
  }

  listSessions(): DesktopSession[] {
    return Array.from(this.sessions.values());
  }
}

export default MultiDesktopManager;
