# Multi-Desktop, Multi-Mouse, and Multi-Keyboard

All desktops and input devices run on **one physical computer**. This is not multi-computer control.

## Components

- **Multi-Desktop:** named sessions managed by `MultiDesktopManager`. On supported Linux desktop environments, each managed session is backed by a real OS workspace on the same display. When there is none, `create-desktop` and `activate-desktop` say so and make nothing.
- **Multi-Mouse:** independently identified XInput master pointer devices.
- **Multi-Keyboard:** independently identified XInput master keyboard devices.
- **Device routing:** every AI mouse or keyboard action names a virtual device ID. The connection is tied to that device's XInput master with `XISetClientPointer`, the server is asked to confirm it, and only then are events sent.

## Device creation and lifecycle

`MultiDesktopManager` exposes:

```ts
const manager = new MultiDesktopManager();

await manager.createManagedDesktop("AI Workspace", "ai");
await manager.activateManagedDesktop("session-id");

const mouseA = manager.createVirtualPointer("AI Mouse A");
const mouseB = manager.createVirtualPointer("AI Mouse B");
const keyboardA = manager.createVirtualKeyboard("AI Keyboard A");
const keyboardB = manager.createVirtualKeyboard("AI Keyboard B");

manager.getVirtualDevices();
manager.getAllBindings();
manager.destroyVirtualDevice(mouseA.id);
```

Each virtual device has its own stable-in-session ID and, when XInput creation succeeds, its own `masterId`. The master ID is parsed from the matching XInput master-device entry; it is not guessed from the largest device ID.

XTEST events carry no device of their own: they move whichever mouse the connection is tied to. The X11 layer therefore refuses the person's own mouse and keyboard, and stops if the server does not confirm the tie. It never falls back to them.

## Commands

The `multi-input` plugin accepts:

- `create-desktop`, `list-desktops`, `activate-desktop`
- `create-mouse`, `create-keyboard`, `list-devices`, `destroy-device`
- `create-virtual-devices`, `destroy-virtual-devices`
- `click`, `moveto`, `type`, `release-input`
- `bind-device`, `unbind-device`, `bindings`
- `isolate-input`, `restore-input`, `status`

Mouse and keyboard action messages may include `deviceId` to select a particular virtual device. When omitted, the plugin uses its current default AI mouse or keyboard.

## Safety and platform limits

- Clicking, moving and typing are off until switched on on the Screens page (`/screen`) or with `NEUROCLAW_AI_SECOND_MOUSE=1`. Each step then waits for approval in Settings > Safety.
- In chat, use the `ai-mouse` commands (`docs/SCREENS.md`): they work only in windows the AI opened, and on Wayland too.
- The user's physical mouse and keyboard are never floated, disabled, or reassigned as an isolation technique.
- Registry-only devices are not treated as working OS input devices. Attempts to use them fail with an explicit error.
- Device-specific input requires Linux/X11 with XInput 2 master devices and XTEST. This path does not claim to support Wayland-native input, Windows, or macOS.
- OS workspace backends are detected separately. If none is available, no desktop is made.
- Desktop switching is a real display operation and can change the visible workspace. The plugin's input actions do not automatically switch the user's workspace before every click or keystroke.
- Access should remain permission-gated by the existing computer-access system.

## Tests

`test/core/multi-desktop-manager.test.ts` covers session lifecycle, multiple device identities, and preservation of physical input assignments. `test/core/multi-input-security.test.ts` covers input validation, device enumeration, and fail-closed behavior when an independently routed device is unavailable. X11 protocol tests live in `test/core/x11-native.test.ts`. `test/core/ai-hands.test.ts` covers the `ai-mouse` commands on a real test display. `test/core/x11-second-mouse.test.ts` moves a second mouse on a real test display and checks that the person's does not move.

