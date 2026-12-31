/**
 * autostart.mjs -- start NeuroClaw's top bar icon when you sign in (Linux).
 *
 * The icon lives in the desktop launcher (scripts/desktop-launcher.mjs), next to the app window. "Start at login" writes
 * an XDG autostart entry (~/.config/autostart/neuroclaw-tray.desktop, read by GNOME, KDE Plasma, Xfce, Cinnamon, MATE,
 * LXQt, Budgie and the others that follow the freedesktop.org Desktop Application Autostart spec) that runs the same
 * launcher with --hidden: the engine and the icon start, the window stays hidden until you click the icon.
 * Never a browser.
 *
 * It is on by default (Zach, Dec 19: "make the icon on the tool bar come on at start up"); the icon's menu has a
 * "Start at login" checkmark that turns it off, kept in ~/.neuroclaw/tray.json as startAtLogin: false.
 * NEUROCLAW_START_AT_LOGIN=0 never writes the entry (and removes one that is there).
 *
 * This is separate from AI OS mode (scripts/ai-os.mjs), which starts only the engine at sign-in, with no window and no
 * icon; if that engine is running the launcher uses it instead of starting a second one.
 *
 * Node built-ins only.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export const AUTOSTART_NAME = 'neuroclaw-tray.desktop';

/** ~/.config/autostart/neuroclaw-tray.desktop, or under $XDG_CONFIG_HOME when that is an absolute path. */
export function autostartPath(env = process.env, home = homedir()) {
  const config = env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : path.join(home, '.config');
  return path.join(config, 'autostart', AUTOSTART_NAME);
}

/** One argument of an Exec line, quoted as the Desktop Entry spec says (the same rule as AI OS mode's entries). */
export const desktopWord = (s) => `"${String(s).replace(/%/g, '%%').replace(/(["`$\\])/g, '\\$1')}"`.replace(/\\/g, '\\\\');

/**
 * The entry's text. `node` and `launcher` are what is running now (the packaged runtime and its launcher, or the
 * source checkout's), so the entry starts exactly this copy of the app. A source checkout (`node --run app`) carries
 * NEUROCLAW_APP_HOME, so the launcher runs from the checkout instead of a per-user copy.
 */
export function autostartEntry({ node, launcher, appHome = null, workDir = null }) {
  const env = appHome ? ['env', `NEUROCLAW_APP_HOME=${appHome}`, 'NEUROCLAW_AUTO_UPDATE=0'] : [];
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=NeuroClaw',
    'Comment=NeuroClaw\'s top bar icon, started when you sign in (turn off: "Start at login" in the icon\'s menu)',
    `Exec=${[...env, node, launcher, '--hidden'].map(desktopWord).join(' ')}`,
    ...(workDir ? [`Path=${workDir}`] : []),
    'Icon=neuroclaw',
    'Terminal=false',
    'NoDisplay=true',
    'X-GNOME-Autostart-enabled=true',
    'X-GNOME-Autostart-Delay=3',
    'X-KDE-autostart-after=panel',
    '',
  ].join('\n');
}

/**
 * Make the sign-in entry match the setting: written (or rewritten, if this copy of the app moved) when on, removed when
 * off. Returns { on, path, changed }.
 */
export function syncAutostart({ on, node, launcher, appHome = null, workDir = null, env = process.env, home = homedir(), log = () => {} }) {
  const file = autostartPath(env, home);
  const want = on && env.NEUROCLAW_START_AT_LOGIN !== '0';
  if (!want) {
    if (!existsSync(file)) return { on: false, path: file, changed: false };
    try { rmSync(file, { force: true }); log('start at login: off (sign-in entry removed)'); return { on: false, path: file, changed: true }; }
    catch (e) { log(`start at login: could not remove ${file} (${e.message})`); return { on: true, path: file, changed: false }; }
  }
  const text = autostartEntry({ node, launcher, appHome, workDir });
  let old = null;
  try { old = readFileSync(file, 'utf8'); } catch { /* none yet */ }
  if (old === text) return { on: true, path: file, changed: false };
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text, { mode: 0o644 });
    log(`start at login: on (${file})`);
    return { on: true, path: file, changed: true };
  } catch (e) {
    log(`start at login: could not write ${file} (${e.message})`);
    return { on: false, path: file, changed: false };
  }
}
