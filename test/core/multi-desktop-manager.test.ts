import { describe, expect, it } from "vitest";
import { MultiDesktopManager } from "../../interface/multi-desktop.js";
import { NoWorkspaces } from "../../models && skills/core/desktop/workspaces.js";

describe("MultiDesktopManager on one physical device", () => {
  it("creates and activates separately named desktop sessions", async () => {
    const manager = new MultiDesktopManager(new NoWorkspaces("test has no graphical desktop"));
    const first = await manager.createManagedDesktop("AI Research", "ai");
    const second = await manager.createManagedDesktop("AI Browser", "ai");

    expect(first.id).not.toBe(second.id);
    expect(manager.listManagedDesktops().map(session => session.name)).toContain("AI Research");
    expect(await manager.activateManagedDesktop(second.id)).toBe(true);
    expect(manager.getCurrentDesktop()).toBe(second.id);
    expect(await manager.activateManagedDesktop("missing-session")).toBe(false);
  });

  it("keeps multiple mouse and keyboard devices independently addressable", () => {
    const manager = new MultiDesktopManager(new NoWorkspaces("test has no graphical desktop"));
    // Exercise the registry-only fallback deterministically; it must not claim
    // that an OS input device exists when no XInput backend is present.
    (manager as any).xinputAvailable = false;

    const mouseA = manager.createVirtualPointer("Mouse A");
    const mouseB = manager.createVirtualPointer("Mouse B");
    const keyboardA = manager.createVirtualKeyboard("Keyboard A");
    const keyboardB = manager.createVirtualKeyboard("Keyboard B");

    expect(new Set([mouseA.id, mouseB.id, keyboardA.id, keyboardB.id]).size).toBe(4);
    expect(manager.getVirtualDevices()).toHaveLength(4);
    expect(manager.getVirtualDevices().map(device => device.masterId)).toEqual([undefined, undefined, undefined, undefined]);
    expect(manager.destroyVirtualDevice(mouseA.id)).toBe(true);
    expect(manager.getVirtualDevices().map(device => device.id)).not.toContain(mouseA.id);
  });

  it("never floats or reassigns physical user devices to isolate AI input", () => {
    const manager = new MultiDesktopManager(new NoWorkspaces("test has no graphical desktop"));
    manager.registerInputDevice({
      id: "physical-mouse-1",
      type: "mouse",
      name: "User Mouse",
      assignedDesktop: null,
    });

    expect(manager.isolateAiInput()).toBe(false);
    expect(manager.getInputForDesktop("ai").map(device => device.id)).toContain("physical-mouse-1");
    expect(manager.getInputForDesktop("user")[0].assignedDesktop).toBeNull();
  });
});
