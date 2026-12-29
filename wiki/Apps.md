# Apps

Open and use the apps installed on your Linux computer by name, from chat. Off until you switch it on.

## Switching it on

1. Settings > Computer access > **Apps plugin**.
2. On the same page, allow `app.launch` to open apps. Allow `keyboard.control` to type, `mouse.control` to click, `window.manage` to close and `process.manage` to end an app, if you want those too.
3. Restart the app.

`NEUROCLAW_APPS=on` or `off` wins over the switch.

## What to write

| Write | What it does |
|---|---|
| `apps list`, `apps find WORDS` | The installed apps |
| `apps about APP` | What it is, and the extra actions it offers |
| `apps running` | The apps the AI opened that are still open, and their windows |
| `open APP` | Opens it |
| `open APP with FILE` | Opens a file (its whole path) or a web address in it |
| `apps do APP: New Window` | One of its extra actions |
| `apps type APP: TEXT` | Types into an app the AI opened; `\n` presses Enter |
| `apps click APP X Y` | Clicks inside it, from its top left corner |
| `close APP` | Closes it, the way its close button does |
| `apps stop APP` | Ends it; unsaved work in it is lost |

With the agent tool harness on, the AI can use the same commands through `use_plugin`.

## Good to know

- Everything that acts on an app waits for your yes, each time (Settings > Safety). Looking does not. The terminal chat has no way to say yes, so there these steps only work with asking switched off for Apps.
- The AI only types, clicks and closes in apps it opened itself. Your own windows stay off limits.
- An app that was already open usually shows its new window in the copy you had, so that window counts as yours.
- On Wayland, opening works for every app, but typing, clicking and closing only work in apps that run through XWayland. That is a limit of Wayland, which does not let one program see another's windows.
- Programs that run in a terminal are not opened. Phones, Windows and macOS are not covered.

Code: `plugins/apps.ts`, `models && skills/core/installed-apps.ts`. Tests: `test/platform/apps-plugin.test.mjs`.
