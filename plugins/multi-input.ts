import { execFileSync } from "node:child_process";
import type { PluginDefinition } from "../plugin_manager/types.js";
import { BasePlugin } from "../plugin_manager/sdk.js";
import { MultiDesktopManager } from "../interface/multi-desktop.js";
import { X11 } from "../models && skills/core/desktop/x11.js";

export class MultiInputPlugin extends BasePlugin {
  private desktopManager: MultiDesktopManager;
  private virtualPointerId: string | null = null;
  private virtualKeyboardId: string | null = null;

  constructor(definition: PluginDefinition) {
    super(definition);
    this.desktopManager = new MultiDesktopManager();
  }

  /** It takes objects with a `type`; a sentence is never one. */
  wouldAct(message: unknown): boolean { return !!message && typeof message === "object"; }

  async onMessage(message: unknown): Promise<unknown> {
    const msg = message as Record<string, unknown>;
    if (!msg || !msg.type) return { error: "MultiInputPlugin requires a message with 'type'" };

    switch (msg.type) {
      case "init-ai-desktop":
        return this._initAiDesktop(msg as Record<string, unknown>);
      case "create-virtual-devices":
        return this._createVirtualDevices();
      case "create-mouse":
        return this._createNamedVirtualDevice("mouse", msg);
      case "create-keyboard":
        return this._createNamedVirtualDevice("keyboard", msg);
      case "destroy-device":
        return this._destroyNamedVirtualDevice(msg);
      case "list-devices":
        return { devices: this.desktopManager.getVirtualDevices() };
      case "create-desktop":
        return this._createManagedDesktop(msg);
      case "activate-desktop":
        return this._activateManagedDesktop(msg);
      case "list-desktops":
        return { desktops: this.desktopManager.listManagedDesktops() };
      case "destroy-virtual-devices":
        return this._destroyVirtualDevices();
      case "isolate-input":
        return this._isolateInput();
      case "restore-input":
        return this._restoreInput();
      case "release-input":
        return this._releaseVirtualInput(msg as Record<string, unknown>);
      case "click":
        return this._virtualClick(msg as Record<string, unknown>);
      case "type":
        return this._virtualType(msg as Record<string, unknown>);
      case "moveto":
        return this._virtualMoveTo(msg as Record<string, unknown>);
      case "status":
        return this._status();
      case "list-physical":
        return { devices: this.desktopManager.listPhysicalInputDevices() };
      case "bind-device":
        return this._bindDevice(msg as Record<string, unknown>);
      case "unbind-device":
        return this._unbindDevice(msg as Record<string, unknown>);
      case "bindings":
        return { bindings: this.desktopManager.getAllBindings() };
      case "list-workspaces":
        return { workspaces: this.desktopManager.listDesktops() };
      case "switch-to-ai":
        this.desktopManager.focusAiDesktop();
        return { workspace: this.desktopManager.getAiWorkspace() };
      case "switch-to-user":
        this.desktopManager.focusUserDesktop();
        return { workspace: 0 };
      default:
        return { error: `Unknown multi-input command: ${msg.type}` };
    }
  }

  async onHealthCheck(): Promise<boolean> {
    return true;
  }

  private _validateCoordinate(val: unknown, name: string): number {
    if (typeof val !== "number" || !Number.isFinite(val) || val < 0 || val > 10000) {
      throw new Error(`Security Error: ${name} must be a finite number between 0 and 10000.`);
    }
    return val;
  }

  private _validateButton(btn: unknown): number {
    if (btn === undefined || btn === null) return 1;
    if (typeof btn !== "number" || !Number.isInteger(btn) || ![1, 2, 3].includes(btn)) {
      throw new Error("Security Error: Button must be 1, 2, or 3.");
    }
    return btn;
  }

  private _validateDeviceId(deviceId: unknown): string {
    if (typeof deviceId !== "string") {
      throw new Error("Security Error: deviceId must be a string.");
    }
    const trimmed = deviceId.trim();
    if (!trimmed) {
      throw new Error("Security Error: deviceId cannot be empty.");
    }
    if (trimmed.length > 100) {
      throw new Error("Security Error: deviceId exceeds maximum length limit of 100 characters.");
    }
    const safeRegex = /^[a-zA-Z0-9_.-]+$/;
    if (!safeRegex.test(trimmed)) {
      throw new Error("Security Error: deviceId contains invalid characters.");
    }
    return trimmed;
  }

  private _validateWorkspace(workspace: unknown): string {
    if (typeof workspace !== "string" && typeof workspace !== "number") {
      throw new Error("Security Error: workspace must be a string or number.");
    }
    const str = String(workspace).trim();
    if (!str) {
      throw new Error("Security Error: workspace cannot be empty.");
    }
    if (str.length > 50) {
      throw new Error("Security Error: workspace exceeds maximum length limit of 50 characters.");
    }
    const safeRegex = /^[a-zA-Z0-9_.-]+$/;
    if (!safeRegex.test(str)) {
      throw new Error("Security Error: workspace contains invalid characters.");
    }
    return str;
  }

  private async _initAiDesktop(msg: Record<string, unknown>): Promise<unknown> {
    const ws = await this.desktopManager.initAiWorkspace();
    return { workspace: ws, desktopCount: this.desktopManager.getDesktopCount() };
  }

  private async _createVirtualDevices(): Promise<unknown> {
    await this.desktopManager.initAiWorkspace();
    const ptr = this.desktopManager.createAiVirtualPointer();
    const kbd = this.desktopManager.createAiVirtualKeyboard();
    if (ptr) this.virtualPointerId = ptr.id;
    if (kbd) this.virtualKeyboardId = kbd.id;
    return {
      pointer: ptr ? { id: ptr.id, name: ptr.name, type: ptr.type } : null,
      keyboard: kbd ? { id: kbd.id, name: kbd.name, type: kbd.type } : null,
      method: this.desktopManager.hasXinput() ? "xinput" :
              this.desktopManager.hasUinput() ? "uinput" : "simulated",
    };
  }

  private async _createNamedVirtualDevice(kind: "mouse" | "keyboard", msg: Record<string, unknown>): Promise<unknown> {
    const rawName = msg.name;
    const name = typeof rawName === "string" && rawName.trim() ? rawName.trim().slice(0, 80)
      : kind === "mouse" ? "AI Virtual Mouse" : "AI Virtual Keyboard";
    const device = kind === "mouse"
      ? this.desktopManager.createVirtualPointer(name)
      : this.desktopManager.createVirtualKeyboard(name);
    if (kind === "mouse" && this.virtualPointerId === null) this.virtualPointerId = device.id;
    if (kind === "keyboard" && this.virtualKeyboardId === null) this.virtualKeyboardId = device.id;
    return {
      created: true, device,
      backend: device.masterId !== undefined ? "xinput-master" : "registry-only",
      independentInput: device.masterId !== undefined,
      limitation: device.masterId === undefined ? "No XInput master was created; input actions will fail closed." : undefined
    };
  }

  private async _destroyNamedVirtualDevice(msg: Record<string, unknown>): Promise<unknown> {
    const id = this._validateDeviceId(msg.deviceId);
    const destroyed = this.desktopManager.destroyVirtualDevice(id);
    if (this.virtualPointerId === id) this.virtualPointerId = null;
    if (this.virtualKeyboardId === id) this.virtualKeyboardId = null;
    return { destroyed, deviceId: id };
  }

  private async _createManagedDesktop(msg: Record<string, unknown>): Promise<unknown> {
    const name = typeof msg.name === "string" ? msg.name : "";
    const owner = typeof msg.ownerId === "string" ? msg.ownerId : "ai";
    const desktop = await this.desktopManager.createManagedDesktop(name, owner);
    return {
      desktop,
      backing: this.desktopManager.hasRealWorkspaces() ? "os-workspace-on-this-device" : "simulated-session",
      workspaceBackend: this.desktopManager.getDesktopLabel()
    };
  }

  private async _activateManagedDesktop(msg: Record<string, unknown>): Promise<unknown> {
    const id = this._validateWorkspace(msg.desktopId);
    const activated = await this.desktopManager.activateManagedDesktop(id);
    return { activated, desktopId: id, currentDesktop: this.desktopManager.getCurrentDesktop() };
  }

  private async _destroyVirtualDevices(): Promise<unknown> {
    const devices = this.desktopManager.getVirtualDevices();
    for (const device of devices) this.desktopManager.removeVirtualDevice(device.id);
    this.virtualPointerId = null;
    this.virtualKeyboardId = null;
    return { destroyed: true, count: devices.length };
  }

  private async _isolateInput(): Promise<unknown> {
    const ready = this.desktopManager.isolateAiInput();
    return {
      isolated: ready,
      method: "independent-xinput-master-devices",
      physicalDevicesChanged: false,
      message: ready ? "AI input uses separate virtual master devices; user devices remain untouched."
        : "Create independently addressable XInput master devices first. Physical user devices were not modified."
    };
  }

  private async _restoreInput(): Promise<unknown> {
    const ok = this.desktopManager.restoreUserInput();
    return { restored: ok, method: ok ? "xinput" : "none" };
  }

  private _getVirtualDevice(kind: "mouse" | "keyboard", requestedId?: unknown): { id: string; masterId: number } {
    const id = requestedId === undefined
      ? (kind === "mouse" ? this.virtualPointerId : this.virtualKeyboardId)
      : this._validateDeviceId(requestedId);
    if (!id) throw new Error(`No virtual ${kind} selected. Create a virtual ${kind} first.`);
    const device = this.desktopManager.getVirtualDevices().find(d => d.id === id && d.type === kind);
    if (!device) throw new Error(`Virtual ${kind} "${id}" does not exist.`);
    if (device.masterId === undefined) {
      throw new Error(`Virtual ${kind} "${id}" is registry-only; no independent XInput master was created. Refusing to use the user's physical input device.`);
    }
    return { id: device.id, masterId: device.masterId };
  }

  private async _releaseVirtualInput(msg: Record<string, unknown>): Promise<unknown> {
    const { x, y, button, key, releaseType, actionType } = msg;
    const kind = (releaseType || actionType) as string;
    if (typeof kind !== "string" || !["button", "motion", "key"].includes(kind)) {
      throw new Error("Security Error: Invalid or missing release type.");
    }
    if (kind === "button") {
      const validatedButton = this._validateButton(button);
      const device = this._getVirtualDevice("mouse", msg.deviceId);
      return this._simulateButton(validatedButton, "press", device.masterId);
    }
    if (kind === "motion") {
      const validX = this._validateCoordinate(x, "x");
      const validY = this._validateCoordinate(y, "y");
      const device = this._getVirtualDevice("mouse", msg.deviceId);
      return this._simulateMotion(validX, validY, device.masterId);
    }
    if (typeof key !== "string") throw new Error("Security Error: Key must be a string.");
    if (key.length > 32) throw new Error("Security Error: Key exceeds maximum length limit of 32 characters.");
    const device = this._getVirtualDevice("keyboard", msg.deviceId);
    return this._simulateKey(key, device.masterId);
  }

  private async _virtualClick(msg: Record<string, unknown>): Promise<unknown> {
    const btn = this._validateButton(msg.button);
    const x = msg.x !== undefined || msg.y !== undefined ? this._validateCoordinate(msg.x, "x") : undefined;
    const y = msg.x !== undefined || msg.y !== undefined ? this._validateCoordinate(msg.y, "y") : undefined;
    const device = this._getVirtualDevice("mouse", msg.deviceId);
    if (x !== undefined && y !== undefined) await this._simulateMotion(x, y, device.masterId);
    await this._simulateButton(btn, "click", device.masterId);
    return { clicked: true, button: btn, deviceId: device.id, masterId: device.masterId };
  }

  private async _virtualType(msg: Record<string, unknown>): Promise<unknown> {
    const value = msg.text;
    if (typeof value !== "string") throw new Error("Security Error: Text must be a string.");
    if (!value || value.trim().length === 0) throw new Error("Security Error: Text cannot be empty.");
    if (value.length > 1000) throw new Error("Security Error: Text exceeds maximum length limit of 1000 characters.");
    const device = this._getVirtualDevice("keyboard", msg.deviceId);
    await this._simulateKey(value, device.masterId);
    return { typed: value.length, deviceId: device.id, masterId: device.masterId };
  }

  private async _virtualMoveTo(msg: Record<string, unknown>): Promise<unknown> {
    const x = this._validateCoordinate(msg.x, "x");
    const y = this._validateCoordinate(msg.y, "y");
    const device = this._getVirtualDevice("mouse", msg.deviceId);
    await this._simulateMotion(x, y, device.masterId);
    return { moved: true, x, y, deviceId: device.id, masterId: device.masterId };
  }

  private async _simulateButton(
    button: number, action: "press" | "release" | "click", masterId: number
  ): Promise<void> {
    await X11.with(async x => {
      if (action === "click") {
        await x.buttonOnDevice(button, true, masterId);
        await x.buttonOnDevice(button, false, masterId);
      } else {
        await x.buttonOnDevice(button, action === "press", masterId);
      }
    }, process.env.DISPLAY);
  }

  private async _simulateMotion(x: number, y: number, masterId: number): Promise<void> {
    await X11.with(c => c.movePointerOnDevice(x, y, masterId), process.env.DISPLAY);
  }

  private async _simulateKey(key: string, masterId: number): Promise<void> {
    await X11.with(c => c.typeText(key, 0, masterId), process.env.DISPLAY);
  }

  private async _bindDevice(msg: Record<string, unknown>): Promise<unknown> {
    const { deviceId, workspace } = msg;
    const validDevId = this._validateDeviceId(deviceId);
    const validWs = this._validateWorkspace(workspace);
    const ok = this.desktopManager.bindDeviceToWorkspace(validDevId, validWs);
    return { bound: ok, deviceId: validDevId, workspace: validWs };
  }

  private async _unbindDevice(msg: Record<string, unknown>): Promise<unknown> {
    const { deviceId } = msg;
    const validDevId = this._validateDeviceId(deviceId);
    return { unbound: this.desktopManager.unbindDevice(validDevId), deviceId: validDevId };
  }

  private _status(): Record<string, unknown> {
    return {
      desktop: this.desktopManager.getDesktopKind(),
      desktopLabel: this.desktopManager.getDesktopLabel(),
      xinputAvailable: this.desktopManager.hasXinput(),
      uinputAvailable: this.desktopManager.hasUinput(),
      aiWorkspace: this.desktopManager.getAiWorkspace(),
      virtualDevices: this.desktopManager.getVirtualDevices(),
      desktops: this.desktopManager.listDesktops(),
      currentDesktop: this.desktopManager.getCurrentDesktop(),
      bindings: this.desktopManager.getAllBindings(),
    };
  }
}
