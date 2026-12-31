#!/usr/bin/env node
/**
 * app.mjs -- `node --run app`: build, then open NeuroClaw in its own native window.
 *
 * No browser and no localhost address: the engine runs on a pipe and the window is a small native program around the
 * system's own web view (see scripts/desktop-launcher.mjs and docs/PLATFORMS.md). Node built-ins only.
 *
 *   1. build the backend into dist/ (scripts/build-backend.mjs)
 *   2. Linux: build native/target/neuroclaw-window with rustc if it is missing or older than its sources
 *      (macOS has NeuroClaw.app as its window; Windows has no native window yet, see docs/PLATFORMS.md)
 *   3. run the desktop launcher from this source tree. It never opens a browser: if the window cannot open (no
 *      WebKitGTK, no display, no rustc to build the window, or Windows, which has no window yet) it runs the terminal
 *      interface in this terminal instead.
 *
 * `--quiet` (`node --run app -- --quiet`) runs all of this in the background with no output here, so the terminal can be
 * closed (scripts/quiet.mjs; log in ~/.neuroclaw/logs/app.log). `--stop` stops it, as does Quit in the top bar icon.
 *
 * It keeps itself up to date: a new version is prepared while the app is open and goes in at the next start
 * (scripts/self-update.mjs; off in Settings > Updates or with NEUROCLAW_SELF_UPDATE=0).
 *
 * Closing the window stops the engine. Pass `--rebuild` to force the window program to be rebuilt, and `--terminal`
 * (or `node --run app:terminal`) to skip the window and use the app's chat in the terminal (interface/chat-terminal.ts).
 * `--hardware=cpu=6,gpu=off,ram=4096,native=off` says what of this computer the AI may use (scripts/hardware-flag.mjs).
 * Other flags go to the launcher.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnAwait } from './spawn-utils.mjs';
import { buildWindowHost, hostFileName } from './build-window-host.mjs';
import { dropSudo } from './sudo-drop.mjs';
import { runQuietlyIfAsked } from './quiet.mjs';
import { takeHardwareFlag } from './hardware-flag.mjs';
import { applyReady, DID_NOT_START, handOver } from './self-update.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// `sudo node --run app`: start again as the person who typed sudo, before anything is built or written (no root-owned files).
dropSudo(fileURLToPath(import.meta.url));
takeHardwareFlag();
const rebuild = process.argv.includes('--rebuild');
const terminal = process.argv.includes('--terminal');
const passThrough = process.argv.slice(2).filter((a) => a !== '--rebuild');

// `--quiet` (node --run app -- --quiet): the app in the background, nothing in this terminal, and the terminal can be
// closed; the window and the top bar icon are how you reach it. `--stop` stops it (so does Quit in the icon's menu).
const quiet = await runQuietlyIfAsked({
  name: 'app', self: import.meta.url, passStop: true,
  refuse: terminal ? 'the terminal chat needs this terminal. Leave out --terminal to run the window in the background.' : null,
  extraHint: ', or Quit in NeuroClaw\'s top bar icon',
});
if (quiet.stop) process.exit(await spawnAwait(process.execPath, ['scripts/desktop-launcher.mjs', '--stop'], { cwd: ROOT }));
// In the background there is no terminal to fall back to: if the window cannot open, say so in a desktop dialog.
const inBackground = quiet.background === true;

function newestMtime(dir) {
  let t = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    t = Math.max(t, e.isDirectory() ? newestMtime(p) : statSync(p).mtimeMs);
  }
  return t;
}

// A new version that was prepared while the app was open (scripts/self-update.mjs) goes in now, before the build.
const say = (m) => console.log(`[app] ${m}`);
const portArg = process.argv.indexOf('--port');
const port = Number(portArg > 0 ? process.argv[portArg + 1] : process.env.PORT) || undefined;
if (await applyReady({ root: ROOT, port, log: say }).catch((e) => { say(`update: ${e.message}`); return false; })) {
  process.exit(await handOver({ root: ROOT, script: fileURLToPath(import.meta.url), args: process.argv.slice(2), log: say }));
}

console.log('[app] building the backend...');
const built = await spawnAwait(process.execPath, ['scripts/build-backend.mjs'], { cwd: ROOT });
if (built !== 0) { console.error(`[app] backend build failed (exit ${built})`); process.exit(process.env.NEUROCLAW_JUST_UPDATED ? DID_NOT_START : built); }

if (process.platform === 'linux' && !terminal) {
  const exe = path.join(ROOT, 'native', 'target', hostFileName());
  const stale = !existsSync(exe) || statSync(exe).mtimeMs < Math.max(newestMtime(path.join(ROOT, 'native', 'host')), statSync(path.join(ROOT, 'native', 'lib.rs')).mtimeMs);
  if (rebuild || stale) {
    console.log('[app] building the window program (rustc)...');
    // No rustc is not the end: the launcher finds no window program and uses the terminal interface.
    try { buildWindowHost(); } catch (e) { console.error(`[app] ${e.message}`); console.error('[app] no window program: continuing with the terminal interface.'); }
  }
}

const code = await spawnAwait(process.execPath, ['scripts/desktop-launcher.mjs', ...passThrough], {
  cwd: ROOT,
  // Run from the source tree, and fall back to the terminal (never a browser) when the window cannot open.
  env: { ...process.env, NEUROCLAW_APP_HOME: ROOT, NEUROCLAW_AUTO_UPDATE: '0', NEUROCLAW_TERMINAL_FALLBACK: inBackground ? '0' : '1' },
});
process.exit(code);
