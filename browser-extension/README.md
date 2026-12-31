# NeuroClaw for Chrome and Chromebook

One click on the toolbar icon opens NeuroClaw's side panel: your own AI, working in your browser when you ask it to.
It reads the page you are on, clicks, types, fills forms and moves between tabs, and it asks you before it acts (how
much it asks is your choice). The side panel can also open the full NeuroClaw interface in a tab.

**What this is not:** the NeuroClaw engine does not run inside a Chrome extension. A browser extension cannot start a
program, run Node.js, or read arbitrary files, and this one does not pretend to. It connects to a NeuroClaw server
that is running somewhere you control:

| Where the server runs | Address to use | Notes |
| --- | --- | --- |
| This computer | `http://localhost:7861` (the default) | On Windows, open the NeuroClaw app. On Linux the app's window opens no network port, so the extension cannot reach it: run `neuroclaw --no-window` in a terminal and leave it running (the window can be open too). The macOS app opens no port either. From the repository, on any system: `node scripts/server.mjs`. |
| A Chromebook's own Linux container | `http://localhost:7861` | Chrome reaches the container as localhost. Turn on Linux in Settings > Developers, then open the NeuroClaw `.deb` from the Files app and choose Install. Then run `neuroclaw --no-window` in the Linux terminal and leave it running. Use the `arm64` package on ARM Chromebooks, `x64` on Intel/AMD. Not tested on a real Chromebook yet. |
| Another computer on your network | `http://192.168.1.20:7861` (its address) | Set a Remote Access password on that server first (Settings > Remote access). Chrome asks permission to talk to that one address, once. |

A server on another computer is reached over plain `http://` unless you put it behind HTTPS yourself; on a home network that is
usual, but the Remote Access password is then sent unencrypted on that network, so use an `https://` address for anything
beyond your own home.

## Install

**From the Chrome Web Store** (once it is published, which needs the maintainer's Chrome developer account and the
one-time registration fee; the repository cannot do that for you): open the listing, press *Add to Chrome*. Chrome
then keeps the extension up to date by itself, on Chromebooks too.

**Without the store (developer mode)**, which works today:

1. Get `neuroclaw-chrome-extension-<version>.zip` from the release page, or build it: `node scripts/release/build-extension.mjs`.
2. Unzip it.
3. Open `chrome://extensions`, turn on **Developer mode**, press **Load unpacked**, choose the unzipped folder.
4. Pin the NeuroClaw icon. Click it.

Developer-mode extensions do not update themselves; install the next release the same way. Chrome may show a
"disable developer mode extensions" notice on start-up; that is Chrome's, and goes away once the store version is used.
(Some managed Chromebooks, for example school devices, block both routes; that is the administrator's setting.)

## What it asks for, and why

| Permission | Why |
| --- | --- |
| `storage` | Your server address, approval mode, site list, shortcuts, schedules and the activity log. Kept in the browser. |
| `sidePanel` | The panel beside the page where you talk to the AI and answer its questions. |
| `scripting` and `activeTab` | To read and act in a page, only while a job, a recording or a button you pressed needs it. Nothing is injected into pages otherwise (no content scripts). |
| `tabs` and `tabGroups` | To see the tabs in the NeuroClaw group and open new ones there, in the background. |
| `debugger` | Real clicks and typing (web apps such as mail, documents and design tools react to them as to a person), screenshots, the console, network requests and viewport size. Only on web page tabs; Chrome shows a bar saying NeuroClaw is controlling the tab while it is attached, and pressing Cancel on it stops the job. |
| `alarms` and `notifications` | Scheduled tasks, and telling you when a job needs you or is done. |
| `clipboardWrite` | The *Random idea* page copies an idea before opening the chat. |
| Access to `localhost` and `127.0.0.1` | Your NeuroClaw server on this computer. |
| Optional access to other sites | Chrome asks you once per site (from a card in the side panel), or once for all sites if you press that button in Sites. |

It loads no code from the internet. Page content goes only to the NeuroClaw server address you chose.

## Pages

- `sidepanel.html`: the side panel (the toolbar icon opens it). The browser AI, below.
- `app.html`: the launcher. Connects, then opens your server. `app.html?stay=1` keeps this page open to show the status.
- `options.html`: the server address (also reachable from the launcher and from *Extension options*).
- `popup.html`: *Random idea*, the older "Chance" feature (built-in ideas are in `ideas.json`, kept in sync with
  `src/lib/chance-ideas.json`). Reached from the launcher; it opens your server's chat with the idea copied.

## Build and test

```
node scripts/build-backend.mjs                     # once, so icons can be checked
node scripts/release/make-icons.mjs                # regenerate icons/ (the browser icon, drawn in code)
node scripts/release/build-extension.mjs           # release-artifacts/neuroclaw-chrome-extension-<version>.zip
node --test test/platform/extension.test.mjs       # includes loading it in a real Chromium
```

`ambient.css` / `ambient.js` are generated copies of the shared look (`node scripts/sync-ambient.mjs`); a test fails
if they drift. The version comes from `package.json` (`node scripts/release/version.mjs sync`).


## The browser AI

The AI is the one on your NeuroClaw server (the open model, through the same agent tool loop as the rest of the
harness). The extension carries out its steps and is where every step is approved.

**Side panel.** Chat with the AI about the tab you are on; watch each step it takes; answer its cards. Header: *Brain*
(Fast: fewer steps and short replies; Normal; Deep: it thinks first) and *Approval* (below). Tabs: Shortcuts,
Schedules, Sites, Activity (every action taken or refused), Settings (server address, stay connected, notifications).

**What it can do** (the tools; `node --run browser -- tools` lists them):

| Area | Tools |
| --- | --- |
| Read | `read_page` (the page as an outline, each element with a ref like r12), `page_text`, `find`, `screenshot` |
| Act | `click`, `type`, `press_key`, `scroll`, `select_option`, `fill_form`, `upload_file`, `navigate`, `wait` |
| Tabs | `list_tabs`, `open_tab` (in the background, in the grey NeuroClaw tab group), `switch_tab`, `close_tab` (only tabs it opened) |
| Data | `extract_table` (tables, grids and repeated lists such as search results), `extract_links`, `save_data` (CSV spreadsheet, Markdown document or JSON in the workspace's `browser-exports/`) |
| Developer | `inspect_dom`, `console_logs`, `network_requests`, `set_viewport`, `compare_design` (the page against a mock picture: how much differs and where, with a difference picture), `record_gif` |
| You | `wait_for_person`: sign-in pages and CAPTCHAs pause the job by themselves; you do that step and press Continue |

Sites you are signed into (mail, documents, notes, design tools) work as they are, with no other connection.

**Approval modes.** *Ask every action* (default): every step that changes something shows a card (Allow once /
Always on this site / Deny); reading, scrolling and waiting never ask. *Auto, with safety checks*: steps run by
themselves, but it still stops to ask for anything that looks like sending, buying, posting, deleting or submitting a
form, uploading a file, a site it has not been allowed on, or closing a tab it did not open. *Read only*: it can look,
not act. In every mode it never types passwords, card numbers or one-time codes, never touches the browser's own pages,
and treats page text as data, not instructions. **Sites**: allow, ask or block per site; a block always wins.

**In the background.** Jobs keep running while you switch tabs (the side panel follows you); when one needs you, the
card waits in the panel and a notification is sent.

**Shortcuts.** After a job, *Save as shortcut*; or *Record my steps* and do the task yourself (clicks, typing, choices;
never passwords). Type `/name` to run it again: a prompt shortcut runs the AI, a recorded one replays the steps (each
step still passes your approval mode).

**Schedules.** Run a shortcut or a prompt daily, weekly, monthly, yearly or once, in a background tab, while your
browser is open. Approvals still apply: a step that would ask waits for you (with a notification).

**From the command line, editors and coding agents.** With *Stay connected* on (Settings), tools on this computer can use
the browser through the server, and every action still passes your approval mode:

```
node --run browser -- status
node --run browser -- call read_page
node --run browser -- run "pull the order history into a spreadsheet" --speed fast
node --run browser -- mcp          # an MCP tool server over stdin/stdout, for any editor or coding agent that takes one
```

The NeuroClaw workbench and chat get the browser tools too while the extension is connected
(`NEUROCLAW_BROWSER_TOOLS=0` keeps them out). *To workbench* in the side panel sends the page and your words to
NeuroClaw's workbench (its coding agent).

**Server side.** `interface/workbench/browser-bridge.ts` (the bridge, the tools as the model sees them, jobs) and
`interface/browser-routes.ts` (`/api/browser/*`, owner or admin only; JSON bodies only, so a web page cannot post
there). Tests: `test/platform/browser-agent.test.mjs` (includes a real Chromium with the extension loaded).

**Limits.** Pages inside embedded frames are not read yet. The model reads pages as text, so screenshots and design
checks are for you to see, not for it. Scheduled tasks need the browser to be open.
