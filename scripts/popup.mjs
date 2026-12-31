#!/usr/bin/env node
/**
 * The popup launcher: what Ctrl+Alt+Space runs (a shortcut AI OS mode adds on GNOME, KDE, Xfce, Cinnamon, MATE,
 * sway, i3 or Hyprland, see interface/platform/desktop-shortcuts.ts). It puts an orange and green rim around the edge of
 * the screen; the first key typed brings up a small chat box (the engine's /pill page) with nothing around it, on top of
 * whatever you were doing. Press the shortcut again and it closes.
 *
 * Run by hand with `node --run popup` (or `node scripts/popup.mjs`). Flags: --open, --close, --toggle (the default),
 * --voice (what a spoken wake phrase runs: the same rim, and the answer is always spoken).
 *
 * The window is NeuroClaw's own native window (native/host, the same program as the main window, run through
 * scripts/desktop-launcher.mjs with --page /pill), never a browser (AGENTS.md, "NO BROWSER"). If the window program
 * has not been built yet it is built once with rustc. Nothing is installed and nothing is downloaded.
 * Written on Node built-ins only.
 *
 * Environment: NEUROCLAW_WEB_PORT (default 7861), CORONA_DATA_DIR (default ~/.neuroclaw),
 * NEUROCLAW_POPUP_LINE=0 (no rim around the screen, the box is there at once; also a switch in the menu bar icon's menu).
 */

import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.NEUROCLAW_WEB_PORT) || 7861;
const PAGE = '/pill';
const DATA = process.env.CORONA_DATA_DIR ? path.resolve(process.env.CORONA_DATA_DIR) : path.join(homedir(), '.neuroclaw');
const PID_FILE = path.join(DATA, 'popup.pid');
/** True only for a live process that really is our popup: a recycled pid must never be killed by mistake. */
function isOurPopup(pid) {
  try {
    process.kill(pid, 0);
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('/pill');
  } catch { return false; }
}

/** Closes the voice line, whoever opened it: with the app's window open the menu bar icon's launcher did, and it is in no pid file. */
function closeVoiceLine() {
  let pids = [];
  try { pids = readdirSync('/proc').filter((d) => /^\d+$/.test(d)); } catch { return; }
  for (const pid of pids) {
    try {
      const args = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0');
      if (statSync(`/proc/${pid}`).uid === process.getuid() && args[args.indexOf('--page') + 1] === '/pill?voice=1' && args.includes('--screen-line')) process.kill(Number(pid), 'SIGTERM');
    } catch { /* it ended, or is not ours */ }
  }
}

function say(text) {
  process.stderr.write(`NeuroClaw popup: ${text}\n`);
  try { spawnSync('notify-send', ['NeuroClaw', text], { stdio: 'ignore', timeout: 2000 }); } catch { /* no notifier */ }
}

async function engineUp() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}${PAGE}`, { method: 'HEAD', signal: AbortSignal.timeout(1500) });
    return r.status < 500;
  } catch { return false; }
}

/** Is this checkout's own window program older than its source (after an update)? An installed app's program never is. */
function windowProgramStale(exe, root = ROOT) {
  if (path.dirname(exe) !== path.join(root, 'native', 'target')) return false;
  const src = path.join(root, 'native', 'host');
  try {
    const built = statSync(exe).mtimeMs;
    return readdirSync(src).some((f) => statSync(path.join(src, f)).mtimeMs > built);
  } catch { return false; }
}

/**
 * Builds the native window program (native/target/neuroclaw-window) if it is missing or older than its source. Empty
 * string when there is one to use.
 */
async function ensureWindowProgram() {
  if (process.platform !== 'linux') return 'The popup window is for Linux only.';
  const { windowHostPath } = await import(new URL('./desktop-launcher.mjs', import.meta.url).href);
  const exe = windowHostPath();
  if (exe && !windowProgramStale(exe)) return '';
  say('Building the NeuroClaw window program first (one time)...');
  try {
    const { buildWindowHost } = await import(new URL('./build-window-host.mjs', import.meta.url).href);
    buildWindowHost();
    return '';
  } catch (e) {
    if (exe) return ''; // the older program still opens the popup
    return `The window program could not be built (${e.message}). Run \`node scripts/build-window-host.mjs\` and read its output.`;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Makes sure an engine answers on PORT. If none does, starts the plain web engine from this checkout (the same
 * command AI OS mode runs, with the startup git pull off), builds dist/ first if it is missing, and waits for it.
 * Returns an empty string on success, or a sentence saying what is missing.
 */
async function ensureEngine() {
  if (await engineUp()) return '';
  const main = path.join(ROOT, 'dist', 'interface', 'main.js');
  if (!existsSync(main)) {
    say('Building NeuroClaw first (one time)...');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'build-backend.mjs')], { cwd: ROOT, stdio: 'inherit' });
    if (r.status !== 0 || !existsSync(main)) return 'The build did not finish so there is no engine to start. Run `node scripts/build-backend.mjs` and read its output.';
  }
  say(`Starting NeuroClaw on port ${PORT}...`);
  mkdirSync(path.join(DATA, 'logs'), { recursive: true });
  const logFile = path.join(DATA, 'logs', 'popup-engine.log');
  const log = openSync(logFile, 'a');
  const engine = spawn(process.execPath, [main, 'web', String(PORT)], {
    cwd: ROOT, detached: true, stdio: ['ignore', log, log], env: { ...process.env, NEUROCLAW_AUTO_UPDATE: '0' },
  });
  engine.on('error', () => { /* reported by the wait below */ });
  engine.unref();
  closeSync(log);
  for (let i = 0; i < 60; i++) {
    if (await engineUp()) return '';
    await sleep(500);
  }
  return `The engine did not come up on port ${PORT} in 30 seconds. See ${logFile}.`;
}

const USAGE = `Usage: node scripts/popup.mjs [--open | --close | --toggle]    (or: node --run popup)

  (no flag), --toggle   open the popup, or close it if it is already up (what Ctrl+Alt+Space does)
  --open                open the popup; leave it alone if it is already up
  --close               close the popup if it is up
  --voice               listen for a spoken question: a rim around the screen, no box until a key is pressed
`;

async function main() {
  const flag = process.argv[2] ?? '--toggle';
  if (flag === '--help' || flag === '-h') { process.stdout.write(USAGE); return; }
  if (!['--toggle', '--open', '--close', '--voice'].includes(flag)) { process.stderr.write(`Unknown option ${flag}\n${USAGE}`); process.exitCode = 2; return; }

  // Is a popup already up? Then --open leaves it, and the other two close it.
  let up = false;
  try {
    const old = Number(readFileSync(PID_FILE, 'utf8'));
    if (Number.isInteger(old) && old > 1 && isOurPopup(old)) {
      // Only the voice line is there and the popup is asked for by hand: the popup takes its place.
      const voiceOnly = readFileSync(`/proc/${old}/cmdline`, 'utf8').includes('voice=1');
      if (flag === '--voice' || (flag === '--open' && !voiceOnly)) return;
      up = !(voiceOnly && flag !== '--close');
      try { process.kill(-old, 'SIGTERM'); } catch { process.kill(old, 'SIGTERM'); }
      rmSync(PID_FILE, { force: true });
    }
  } catch { /* no popup open */ }
  if (flag !== '--voice') closeVoiceLine();
  if (up || flag === '--close') return;

  const problem = (await ensureWindowProgram()) || (await ensureEngine());
  if (problem) { say(problem); process.exitCode = 1; return; }

  const { popupArgs } = await import(new URL('./desktop-launcher.mjs', import.meta.url).href);
  // The launcher attaches the window to the engine on PORT and ends when the window closes. Detached, so the next
  // Ctrl+Alt+Space can close the launcher and its window together (they share one process group).
  const child = spawn(process.execPath, [
    path.join(ROOT, 'scripts', 'desktop-launcher.mjs'), '--port', String(PORT),
    ...popupArgs(DATA, process.env, flag === '--voice'),
  ], { cwd: ROOT, detached: true, stdio: 'ignore', env: { ...process.env, NEUROCLAW_APP_HOME: ROOT, NEUROCLAW_AUTO_UPDATE: '0' } });
  child.on('error', (err) => say(`Could not open the popup: ${err.message}`));
  if (child.pid) writeFileSync(PID_FILE, String(child.pid));
  child.unref();
}

mkdirSync(DATA, { recursive: true });
await main();
