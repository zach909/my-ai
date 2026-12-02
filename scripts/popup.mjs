#!/usr/bin/env node
/**
 * The popup launcher: what Ctrl+Alt+Space runs (a GNOME custom shortcut that AI OS mode adds, see
 * interface/platform/ai-os.ts). It pops up the LED-pill window (the engine's /pill page) in its own chromeless
 * window, on top of whatever you were doing. Press the shortcut again and it closes the popup.
 *
 * Run by hand with `npm run popup` (or `node scripts/popup.mjs`). Flags: --open, --close, --toggle (the default).
 *
 * The window is the system's own Chromium-based browser in app mode, with a private profile folder under the data
 * directory, so it never touches your browser's tabs or sign-ins. Nothing is installed and nothing is downloaded.
 * Written on Node built-ins only.
 *
 * Environment: NEUROCLAW_WEB_PORT (default 7861), CORONA_DATA_DIR (default ~/.neuroclaw).
 */

import { spawn, spawnSync } from 'node:child_process';
import { accessSync, constants, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.NEUROCLAW_WEB_PORT) || 7861;
const URL_ = `http://127.0.0.1:${PORT}/pill`;
const DATA = process.env.CORONA_DATA_DIR ? path.resolve(process.env.CORONA_DATA_DIR) : path.join(homedir(), '.neuroclaw');
const PID_FILE = path.join(DATA, 'popup.pid');
const PROFILE = path.join(DATA, 'popup-profile');
const BROWSERS = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser'];

/** The first of the Chromium-based browsers found on PATH, or null. */
function findBrowser() {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    for (const name of BROWSERS) {
      const file = path.join(dir, name);
      try { accessSync(file, constants.X_OK); return file; } catch { /* next */ }
    }
  }
  return null;
}

/** True only for a live process that really is our popup: a recycled pid must never be killed by mistake. */
function isOurPopup(pid) {
  try {
    process.kill(pid, 0);
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('/pill');
  } catch { return false; }
}

function say(text) {
  process.stderr.write(`NeuroClaw popup: ${text}\n`);
  try { spawnSync('notify-send', ['NeuroClaw', text], { stdio: 'ignore', timeout: 2000 }); } catch { /* no notifier */ }
}

async function engineUp() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/pill`, { method: 'HEAD', signal: AbortSignal.timeout(1500) });
    return r.status < 500;
  } catch { return false; }
}

const USAGE = `Usage: node scripts/popup.mjs [--open | --close | --toggle]    (or: npm run popup)

  (no flag), --toggle   open the popup, or close it if it is already up (what Ctrl+Alt+Space does)
  --open                open the popup; leave it alone if it is already up
  --close               close the popup if it is up
`;

async function main() {
  const flag = process.argv[2] ?? '--toggle';
  if (flag === '--help' || flag === '-h') { process.stdout.write(USAGE); return; }
  if (!['--toggle', '--open', '--close'].includes(flag)) { process.stderr.write(`Unknown option ${flag}\n${USAGE}`); process.exitCode = 2; return; }

  // Is a popup already up? Then --open leaves it, and the other two close it.
  let up = false;
  try {
    const old = Number(readFileSync(PID_FILE, 'utf8'));
    if (Number.isInteger(old) && old > 1 && isOurPopup(old)) {
      up = true;
      if (flag === '--open') return;
      try { process.kill(-old, 'SIGTERM'); } catch { process.kill(old, 'SIGTERM'); }
      rmSync(PID_FILE, { force: true });
    }
  } catch { /* no popup open */ }
  if (up || flag === '--close') return;

  const browser = findBrowser();
  if (!browser) { say('No Chromium-based browser (Chrome, Chromium, Edge or Brave) was found, so there is nothing to draw the popup in.'); process.exitCode = 1; return; }
  if (!(await engineUp())) { say(`The engine is not answering on port ${PORT}. Turn on AI OS mode or start NeuroClaw, then try again.`); process.exitCode = 1; return; }

  mkdirSync(PROFILE, { recursive: true });
  const child = spawn(browser, [
    `--app=${URL_}`, `--user-data-dir=${PROFILE}`, '--window-size=340,210',
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
  ], { detached: true, stdio: 'ignore' });
  child.on('error', (err) => say(`Could not open the popup: ${err.message}`));
  if (child.pid) writeFileSync(PID_FILE, String(child.pid));
  child.unref();
}

mkdirSync(DATA, { recursive: true });
await main();
