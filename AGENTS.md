# NO THIRD-PARTY CODE (standing rule from the owner; read this first)

The owner has said this many times and it must never need saying again.

- **Never add third-party code of any kind.** No npm, pip or cargo packages; no vendored or cloned source; no SDKs, CLIs, apps or models; no `npm install <pkg>` or `pip install` to make something work, not even "just to test". Write it with Node built-ins, the Python standard library, and this project's own modules.
- **If a task seems to need third-party code, stop and ask.** Do not pick a library and add it. Do not add a dependency to get past a failing step.
- **The only exception is one the owner named:** web search through an open-source SearXNG instance. It is a service the owner runs; nothing from it is vendored or imported. Everything else needs a fresh yes.
- **Ollama is banned.** Do not use, call, install, start, configure, vendor, import or reference Ollama in any form: no Ollama server, CLI, HTTP endpoint, client library, model files or Go source. The earlier exception for an Ollama model over HTTP is revoked. Do not substitute a similar local-model runner (llama.cpp, LM Studio, vLLM and so on) either; ask first. Only a fresh, explicit yes from the owner can lift this ban.
- **No tokenizer.** Text, audio, and images all enter the mesh as the raw bits they are through the Zip Loop. Do not add word or subword tokenizers, outside embeddings, or speech-to-text (no Whisper, Vosk, Wispr Flow or similar).
- **The open brain (owner-approved exception, 2026-12-05).** The owner asked for chat replies to come from an open-source model, with its weights run inside NeuroClaw's own framework, because the mesh alone will not hold a useful conversation. What that allows, and nothing more:
  - **Third-party WEIGHTS only, never code.** The model is Qwen3 (0.6B by default, 1.7B optional), Apache-2.0, downloaded from Hugging Face on first use (or `bun scripts/open-model.mjs fetch`) into `~/.neuroclaw/open-models/`, converted into this repo's own text weights format, and never committed. Every line that reads, converts and runs it is this repo's own: `models && skills/core/open-model/` (GGUF reader, text weights, piece table, a WebAssembly SIMD kernel written byte by byte, the transformer, the thread pool). No runner, library or toolchain (no Ollama, llama.cpp, transformers, ONNX, WebLLM, wabt). The check above still applies to all of it.
  - **The open model's own piece table** (`tokenizer.ts`) is allowed for the open model only, because its weights mean nothing without it. The mesh, the Zip Loop and everything else still read raw bytes; do not use the piece table anywhere else.
  - **The mesh keeps running around it.** `llm.js` still runs THORNS, the UnifiedBrain pass, value feedback, RLM and memory extensions on every message; only the reply's words come from the open model, and when it is not ready or fails, the Zip Loop answers as before. `NEUROCLAW_OPEN_MODEL=off` turns it off.
  - **Kimi K3.1 Pro (owner's choice, 2026-12-05)** is the base the owner wants: its weights (Moonshot AI) are read by byte range while they download (`kimi-convert.ts`, our own safetensors reader) and written as text, never stored whole and never committed. Each of its experts is an island of the AI (`islands/blk.L/expert.N/`). No API of any kind: the owner counts remote APIs under this rule. Running K3.1's own layer types (KDA, MLA, latent experts) is not written yet.
  - **The small Kimi is the AI (owner, 2026-12-06: "use a small ai", "fits GitHub", "get ai").** Moonlight 16B-A3B Instruct (Moonshot AI, MIT): 64 islands a layer, Kimi's own piece table. `bun scripts/open-model.mjs get` downloads it from this repo's pre-release `ai-moonlight-16b-q4` (text weights in parts under 2 GB, built by `.github/workflows/small-ai-weights.yml` with this repo's own converter and checked on real text before publishing), or converts from Moonshot's files when the disk is short. It runs on `kimi-model.ts` (DeepSeek V3 layers: MLA with rope, routed islands, shared experts; Kimi Linear's KDA too). Weights stay out of git; release files are not git.
  - **Kimi talks through a network (owner, 2026-12-19: "make the part that talks run in my code").** The reply path (word table, every layer's attention and islands, the output layer, choosing the next word) is a network of neuron groups and connections in `<model>/net/net.txt` (`kimi-net.ts`), and `kimi-model.ts` runs a piece by walking that file. The built file gives bit-identical replies to the old fixed program, which stays behind `NEUROCLAW_KIMI_NET=off`. `bun scripts/open-model.mjs net` shows it.
  - **Net skills on the open model** (`net-skills.ts`) are the owner's added-on neurons: a plain small network after the last layer with an on/off gate. The model grows them itself from what the person tells it, and one is installed only if held-out text scores better (the repeat loop).
- **Check before claiming.** Before saying something is or is not third-party, or is or is not in the repo, look at the files. Do not describe code from memory.
- **This rule is enforced, not just written down.** `node scripts/check-no-third-party.mjs` (also `npm run check:third-party`) fails on any package outside `.third-party-allowlist.json`, any lockfile or manifest for another package manager, vendored folders, jars and archives, imports of anything that is not a Node/Python/platform built-in, bundled or minified code, other people's licence or copyright banners, `uses:` actions outside the allow-list, and `npm install <pkg>` / `pip install` / `npx <pkg>` / `git clone` / `git submodule` / `curl | sh` commands. It runs in the git pre-commit and pre-push hooks (`.githooks/`, set up by `npm install`), in CI (`.github/workflows/no-third-party.yml`), in the test suite (`test/core/no-third-party.test.ts`), and as Claude Code hooks (`.claude/settings.json`, `.claude/hooks/block-third-party.mjs`) that stop the assistant before it installs or pastes anything and before it finishes with third-party code left in the repo. Only the owner may edit the guard files or the allow-list (`CODEOWNERS`, and the hook refuses edits to them). If the check fails, remove the third-party code; do not widen the allow-list, add an exemption, or use `--no-verify`. The check cannot see a plain function pasted from a website with no banner, so that part stays on whoever writes the code.
**Accepted baseline (owner's decision).** The third-party findings the check reports today are accepted as they are (the owner's own code). Do not remove or rewrite them, and do not plan other work around them or around Android. Nothing new may be added: a change must not raise the number of findings.
- Already present and not to be added to: `typescript`, `@types/node` and `vitest` as build and test tools. Known leftovers still to be removed: `torch` imports in `model && skills manager/neurolang.py` and the `torch`, `numpy`, `sentencepiece` lines in that folder's `requirements.txt`.

# NO BROWSER (standing rule from the owner, 2026-12-04)

NeuroClaw must never need a web browser. When the app is turned on, it does not use the browser.

- **Every NeuroClaw window is its own window**, never a browser: the main app (`scripts/desktop-launcher.mjs`, which shows `native/host`'s GTK + WebKitGTK window on Linux), the Ctrl+Alt+Space popup (`scripts/popup.mjs` runs the launcher with `--page /pill`), the AI OS menu entry and shortcut (`interface/platform/ai-os.ts`), the desktop launchers NeuroClaw writes for OS buttons and visual apps (`models && skills/core/app-window.ts`), and the live USB (`live-usb/`, full screen with `--fullscreen --undecorated`). A new way to show a page uses `desktop-launcher.mjs --page </path>`, not `xdg-open`, Chrome's `--app=`, a kiosk browser or a web-link shortcut. Errors are shown in a desktop dialog (`tellUser`), never as a page opened in the browser.
- **The only exception is a feature whose job is to open something in the browser**: a link to a page outside NeuroClaw (the window hands it to the system browser), the launcher's explicit `--browser` flag, the browser extension, and the browser plugin the AI drives when asked (`plugins/plugin_browser.py`). Each such line carries a `browser-ok: <why>` comment. Nothing else gets one.
- **The system web view is not a browser.** WebKitGTK is a library NeuroClaw's own window draws its pages with; it opens no browser, tab or profile.
- **Enforced:** `node scripts/check-no-browser.mjs` (also `npm run check:no-browser`, part of `npm run lint`, a step in CI, and `test/platform/no-browser.test.mjs`) fails on any new line in the app's code that starts, finds or drives a browser. `.no-browser-baseline.json` lists what is left (all Windows or macOS only, which the owner has set aside; see TARGET PLATFORM). Counts may go down, never up. Fix the code; do not raise a count, add a file to the baseline, or add a `browser-ok:` marker to anything that is not an open-in-browser feature.
- Tests may drive a browser to check a page (`test/platform/browser.mjs`); that is not the app needing one.

# EVERYTHING IS A PLUGIN (standing rule from the owner, 2026-12-22)

"The whole repository must be made of plugins and plugins only. Everything must be made as a plugin. Literally everything."

- **Anything new is a plugin, or part of one.** Nothing is wired into the server, the AI's constructor, the answering loop or the terminal by hand. Where it goes:
  - an address or a page: a file in `interface/route-plugins/`, listed in its `index.ts`;
  - something the server does when it starts: `interface/boot-plugins.ts`;
  - a part of the AI (memory, planner, curiosity ...): `src/system-parts.ts`;
  - a step in answering a message: `interface/runner-plugins.ts`, or `addBrainPlugins` in `models && skills/llm.js`;
  - a tool the AI can use: a file in `plugins/`;
  - a terminal command: `cliCommands` in `interface/cli.ts`; a way to start the app: `modePlugins` in `interface/main.ts`.
- **Every file belongs to exactly one plugin** in `plugin_manager/catalogue.js`. A new file in the app's code folders needs its own line there.
- **Every AI is a net skill** (owner, 2026-12-23). Anything new that learns gets an entry in `models && skills/core/ai-skills.ts`, with a switch (`docs/AI_SKILLS.md`, `test/platform/ai-skills.test.mjs`).
- **Making something a plugin does not change what it does.** Same answers, same order, same permissions.
- **The AI makes plugins too** (`make_plugin`, `docs/AI_PLUGINS.md`): when something is missing or goes wrong it writes one, the sandbox tests it, and it is installed at once. These always run in the sandbox. Do not give them files, the network or a way past a permission.
- **Enforced:** `node scripts/check-plugins.mjs` (also `npm run check:plugins`, part of `npm run lint`, a step in CI, and `test/platform/everything-plugin.test.mjs`) fails on a file with no plugin or two, an address handled in `web-server.ts`, a route plugin that is not in the index, and a part made in the AI's constructor. Fix the code; do not loosen the check.
- How it all works: `docs/PLUGIN_HOST.md`.

# VISUAL STYLE (standing rule from the owner: this is the look for everything)

The owner chose the look of the terminal page at `/` (`HTML_TEMPLATE` in `interface/web-server.ts`) plus the ring behind it, and wants it on every page and every new page. The code is the source of truth; this is what it currently is. Do not drift from it, and do not restyle a page in another look.

- **Where it lives.** `interface/ambient.ts` holds the shared CSS and the ring drawing. The server adds it to every HTML response (`injectAmbient()`, `/ambient.css`, `/ambient.js`), so a new page gets the ring and background without asking. Pages only need to use the same tokens and shapes below.
- **Palette: neutral silver and white on near-black, no orange or blue (owner rule, 2026-12-13: "make it look not orange"; replaces the old coral palette).** Ground `#0e0e0e` fading to `#151515`. Text `#f0f0f0`, dimmed `rgba(240,240,240,.62)`. Accent silver `#b9b9b9`, soft `#d8d8d8`, deep `#979797`. Lines `rgba(235,235,235,.2)`. Glass fill `rgba(244,244,244,.07-.08)`. Online green `#8fe3a8`, error pink `#ff9aa8`. No orange, coral, peach or warm tint, and never `#4a7dff`, indigo, cyan or any other blue. The tokens live in `interface/ambient.ts` (`--nc-*` and the dashboard tokens); change them there, then run the sync step below.
- **README animations (owner rule, 2026-11-28): neutral, fast, 3D, mobile-first.** The README media (`docs/media/`, generated by `scripts/release/build-readme.mjs` and `scripts/make-wiki-animations.mjs`) use no orange, coral or warm tint at all: neutral silver and white on near-black. Motion is fast (the hero turns once every 4 s; card animations run at half their first-draft time) and reads as 3D (a real bead cord turning in perspective, with the half behind the sphere hidden). Each animation has to give the idea at a glance on a phone (the image is shown at phone width). Long lists in the README sit in collapsed `<details>` blocks so they do not cover the page. The app now uses the same neutral look (2026-12-13).
- **Everything round and soft.** Panels 32-36px radius, chat bubbles 24px, inputs and buttons fully pill-shaped (999px). No sharp corners, soft deep shadows with a faint silver glow.
- **Surfaces are glass.** Translucent fill, `backdrop-filter: blur(26px) saturate(1.5)`, a 1px line border, a 1px light inner top edge.
- **Buttons are clear glass.** Neutral: `rgba(240,240,240,.07)` with the line border. Primary: silver glass, fill `rgba(185,185,185,.16)`, border `rgba(185,185,185,.5)`, text `#d8d8d8`. Hover: fill `.28`, lift 2px and scale 1.03. Press: scale .95. Spring easing `cubic-bezier(.34,1.56,.64,1)`.
- **Type.** System rounded stack: `ui-rounded, 'SF Pro Rounded', system-ui, -apple-system, 'Segoe UI', sans-serif`. No web fonts, nothing fetched.
- **The ring.** One continuous silver cord, never separate links, blocks or pins. It is one smooth wave with no corners: six rises and six dips like the crown ring in the owner's model (the clay-render video), never plates or blocks. It is a barrel, not lopsided: top and bottom tips tucked in 10%, the middle eased out 4%. It flips end over end around a glowing sphere in the centre (it does not spin flat about its own axis) with a slow wobble. **It plays one loop, over and over (owner's request, 2026-12-05; `showStep` and `drawShowFront` in `interface/ambient.ts`):** about 6 s at rest as described here; then the ring turns faster and faster while silver shots fly in at it and glance off; at top speed it goes flat like a fast-spun roll of tape seen edge on, thinner and thinner, until it is gone; a new world opens (neutral deep space, no blue or orange) and the sphere with its ring reappears and goes into warp drive with stars streaking past; the NeuroClaw name rushes in and the sphere slams into it (flash and shockwave); the camera pulls back to the name, then dives through it back in on the AI, and the loop starts again (about 28 s). The loop only plays while the agent is alive; reduced motion (the OS setting or Settings > Appearance) keeps the still ring and no loop. The centre is a sphere with the agent inside it: a small shoggoth (a many-eyed green mass of tentacles with holes in it, wearing a little yellow smiley face; the owner drew it and asked for it on 2026-10-18; it replaces the earlier plain sphere) drawn with Canvas paths. It is the one coloured thing on the page (online green `#8fe3a8`; the hive's tentacles and agents use the same green). It is not an image file or an icon. When the alignment protocol removes the agent it crawls out past the ring, the ring breaks into beads and falls, and it vanishes, leaving a hollow sphere and a one-line note. No icon or picture is used as the page icon (the owner tried one and did not like it). **The hive is the background of every page** (`interface/ambient.ts`; it reads `/api/net-skills` and `/api/hive-agents` and draws just the sphere and agent where those are not reachable): the net skills are tentacles, one each, green, rooted in a blob behind the agent and held in by the crown (the crown caps how far they reach; past it they slide along the inside), and every hive agent adds one more small sphere and shoggoth **inside the big sphere** (the owner asked for this on 2026-11-21; it replaces the earlier band round the outside). The centre agent counts as the first of them, so with no hive agents it fills the sphere as before. All of them look exactly the same (the one shoggoth drawing, at one scale and pose, the centre agent's included) and are one equal size, as large as will fit, evenly spaced and turning slowly together (`packCircles` in `interface/ambient.ts`; every new agent shrinks the rest by the same amount, and they are clipped to the sphere so none spills out). A shoggoth glows while its agent is thinking, and softly while the rest of its hive is working. The hive's agents really do work in parallel (`runHive` in `models && skills/core/project-hive.ts`). The centre agent is still the one the alignment protocol removes. It speeds up while someone types or sends, and leans a little toward the pointer. Drawn with the browser's own Canvas 2D, no 3D library.
- **Motion is smooth.** Ease everything (exponential smoothing, no snapping), springy entrances, drifting silver glow behind. Respect `prefers-reduced-motion`.
- **Stand-alone pages** (the desktop app's `loading.html` and `index.html`, the extension popup, the launcher pages in `scripts/launcher.mjs`, the older pages in `interface/`) cannot be served by the backend, so each loads its own generated copy of the look. After changing `interface/ambient.ts`, run `npx tsc -p tsconfig.backend.json && node scripts/sync-ambient.mjs`; `test/core/ambient-copies.test.ts` fails if a copy has drifted. A page opts in with `<body class="nc-soft">` and can use `nc-glass`, `nc-btn` (`primary`), `nc-input` and `nc-dim` from the same stylesheet. The native phone screens have no colours of their own; the phone shows `/app` in a web view, which already has the look.
- **The built dashboard** (`dist/app`, React tokens) is remapped to the same palette, rounder and see-through, from the same stylesheet.
- **Not allowed:** orange or coral, blue, chunky or blocky links, hard corners, a second ring or competing background on a page, any third-party library or font for the look (see the first section).

# Docker Dev Environment

## What this is
NeuroClaw — a local-first AI agent. The backend is a Node/TypeScript HTTP server (port 7861). The React/Vite frontend's npm packages have been removed from `package.json`, so the dashboard no longer builds or runs; its source under `src/` (routes, components, features) is still in the repo but unused.

## Running it
```
docker compose -f docker-compose.dev.yml up -d
```
- Single `web` service on `node:22-slim`, repo bind-mounted at `/app`.
- `npm run dev` (scripts/dev.mjs) does: tsc backend build → starts the backend and stays up until it exits. It no longer starts Vite. Port and bind address come from `NEUROCLAW_WEB_PORT` (default 7861) and `NEUROCLAW_WEB_HOST` (default 127.0.0.1).
- The only npm packages left are the build and test tools: `typescript`, `@types/node`, `vitest`.
- `NEUROCLAW_AUTO_UPDATE=0` disables the startup git fetch/pull so it never touches the working tree.
- The compose file runs the backend itself on its one port, 7861 (`NEUROCLAW_WEB_HOST=0.0.0.0`), and publishes that same process on the host as both `127.0.0.1:7861` and `127.0.0.1:3000`, so http://localhost:3000 and http://localhost:7861 are the same real backend: `/` terminal page, `/app` dashboard, `/api/*`. No proxy sits in front, because a proxy would make remote clients look like loopback and bypass the backend's password gate. Because the bind is non-loopback, the backend wants a password: set `NEUROCLAW_WEB_PASSWORD`, or open `/login` and enter the setup code printed in `docker compose -f docker-compose.dev.yml logs web`.

## Verifying it works
- With a password set, `GET http://localhost:3000/` (or `:7861`) and `/api/status` (Basic auth) return 200 through compose; `/login` answers without one.
- `npm run lint:types` typechecks the backend; `npx vitest run` runs the tests.

## Secrets
None required. The app is local-first. No external API keys needed to boot.

## Notes / gotchas
- Backend build uses the repo's `.bin/tsc` symlink → needs `node_modules` installed first (the dev script handles this).
- Python `asi_core/` is standalone (stdlib only, empty requirements.txt) and is NOT part of the web runtime.
- Web search needs a SearXNG instance: `NEUROCLAW_SEARXNG_URL`, default `http://127.0.0.1:8080` (see plugins/searxng.ts).

## Hard rule: no third-party models or code for anything the network itself should do
The user has said this many times, explicitly: do not bring in a third-party model,
library, or service to do work that belongs to NeuroClaw's own neural mesh or Zip
Loop. No Whisper, no cloud STT/TTS APIs, no third-party ML packages, nothing
downloaded or `npm install`ed to replace or sit in front of the network's own
reasoning. This is a standing rule, not a one-time answer to one request.
- Voice-to-text buttons use only the OS's own first-party API (Android
  `SpeechRecognizer`, iOS `SFSpeechRecognizer`/`AVAudioEngine` via `Speech`/
  `AVFoundation`) purely to turn speech into a text string in the input box.
  That string then goes through `brain.send(text)` exactly like typed text —
  through the real bit-level Zip Loop, no tokenizer, nothing short-circuited.
- Before adding any new dependency (npm, pip, Gradle, CocoaPods/SPM) ask
  whether it does cognition/understanding work the mesh should be doing
  instead. If so, don't add it — extend the mesh/Zip Loop/skills instead,
  even if that's slower or more work.
- There is no tokenizer for the mesh anywhere in this repo (`tokenizer.js` was deleted,
  not disabled) and it must stay that way: text is raw bits through
  the Zip Loop everywhere the mesh reads it. The one exception is the open
  model's own piece table (`models && skills/core/open-model/tokenizer.ts`),
  owner-approved on 2026-12-05 with the open brain (see the first section).

# TARGET PLATFORM: LINUX, PARTICULARLY DEBIAN, AND KOS (standing rule from the owner; overrides the section below)

This whole repository is meant for **Linux, particularly Debian**, and for **KOS** (kernal-os). **Do not focus on Android, iOS, Windows or macOS**: no new work, fixes, tests or optimization there. The code and docs for them below stay in the repo until the owner says to remove them; do not delete or extend them on your own, and ask if a task points at them. The section below describes what exists, not what to work on.

# PLATFORMS AND RELEASES (one app, many builds; map in `docs/PLATFORMS.md`)

- **One shared UI.** The home chat (`HTML_TEMPLATE` in `interface/web-server.ts`) and Settings (`interface/platform/settings-page.ts`) are served by the engine and shown by every platform (desktop app window, Chrome extension, phone web views). Change them once. Never add a per-platform copy of a page or a feature.
- **Platform differences live in one table:** `interface/platform/adapters.ts` (what each OS can really do, with reasons) and `interface/platform/feature-contract.ts` (every feature, its files, routes and tests; support per platform is derived). A new feature gets an entry; `node --test "test/platform/*.test.mjs"` fails if the entry points at something that is not there. The parity matrix in `docs/PLATFORMS.md` is generated: `node scripts/build-backend.mjs && node scripts/release/parity-matrix.mjs --write`.
- **Settings and config never use `process.cwd()`.** Use `interface/platform/app-paths.ts` (`configFile`, `dataRoot`): a desktop entry, an installed app and a service all start somewhere unwritable. Saves must report failure, never throw into a request and never claim success.
- **One version:** `package.json`. After changing it run `node scripts/release/version.mjs sync` (or `set 1.2.3`); a test fails on drift. Every artifact name, `build-info.json` and the release manifest carry that version and the source commit.
- **Tests:** `node --test "test/platform/*.test.mjs"` (Node's built-in runner; needs `node scripts/build-backend.mjs` first, and a Chrome/Chromium for the browser tests). The older vitest suite needs `vitest` installed and is not run by CI when it is missing; say so rather than counting it.
- **CI** (`.github/workflows/ci.yml`) rebuilds only what a change affects (`scripts/release/changed-targets.mjs`) and its summary reports real job results. Do not make a skipped or failed build look like a pass. Only `actions/checkout` and `actions/upload-artifact` may be used.
- **Signing credentials are never in the repo.** macOS signing and notarisation, Windows signing, Play and App Store publishing run only when the owner configures repository secrets; without them the artifacts are labelled unsigned.
- **Pre-existing violations this work did not fix** (the owner decides): `package.json` and `package-lock.json` still list the React/Vite/three stack; `src/`, `dist/app`, `dist/assets` and a tracked `node_modules/` contain third-party code; `desktop-app/` is an Electron project (the packaged desktop path no longer uses it); `Android/android/gradle/wrapper` holds a Gradle wrapper jar; the iOS CI job installs `xcodegen` with Homebrew.
