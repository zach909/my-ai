/**
 * desktop-icon.mjs -- NeuroClaw's icon on the desktop itself, on the wallpaper (Linux).
 *
 * The launcher puts a copy of the app menu entry (the package's, or the one scripts/desktop-entry.mjs writes) in the
 * desktop folder, so both start the same copy of the app. The folder is the one the desktop uses, whatever it is called
 * in this person's language (user-dirs.dirs), not always ~/Desktop.
 *
 *   KDE Plasma, Xfce, Cinnamon, MATE, LXQt, Ubuntu's GNOME   show what is in that folder by themselves
 *   plain GNOME (Debian, Fedora, Arch)                       shows no icons on the desktop at all; there NeuroClaw's own
 *                                                            GNOME extension draws this one (scripts/tray/gnome-extension.mjs)
 *
 * It is on by default. "Icon on the desktop" in the top bar icon's menu turns it off (desktopIcon: false in
 * ~/.neuroclaw/tray.json), and deleting the icon from the desktop does the same: it does not come back by itself.
 * A file with this name that someone else made is never touched. NEUROCLAW_DESKTOP_ICON=0 writes nothing and removes ours.
 *
 * Node built-ins only.
 */
import { createHash } from 'node:crypto';
import { chmodSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { APP_ID, entryPaths, systemEntry } from './desktop-entry.mjs';

const MARK = 'X-NeuroClaw-Desktop-Icon=1';
const read = (file) => { try { return readFileSync(file, 'utf8'); } catch { return null; } };
const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };

/** The desktop folder, or null when there is none (or it is switched off by pointing it at the home folder). */
export function desktopFolder(env = process.env, home = homedir()) {
  const config = env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : path.join(home, '.config');
  const set = /^\s*XDG_DESKTOP_DIR="(.*)"\s*$/m.exec(read(path.join(config, 'user-dirs.dirs')) ?? '')?.[1];
  const named = set === undefined ? null : path.resolve(set.replace(/^\$HOME(?=\/|$)/, () => home).replace(/\\(.)/g, '$1'));
  const dir = named ?? path.join(home, 'Desktop');
  return dir !== path.resolve(home) && isDir(dir) ? dir : null;
}

/** Ours: written here or by scripts/install.sh, or the link older versions of install.sh left, which opened nothing. */
const isOurs = (text, entry) => text.split('\n').includes(MARK) || (/^Type=Link$/m.test(text) && text.split('\n').includes(`URL=${entry}`));

/** Mark the file as one that may start a program: GNOME's and Cinnamon's flag, and Xfce's checksum of the file. */
function trust(file, text, run) {
  const set = (...args) => { try { run('gio', ['set', ...args], { stdio: 'ignore', timeout: 5000 }); } catch { /* no gio: the desktop asks once */ } };
  set(file, 'metadata::trusted', 'true');
  set('-t', 'string', file, 'metadata::xfce-exe-checksum', createHash('sha256').update(text).digest('hex'));
}

/**
 * Make the desktop match the setting. `setting` is tray.json's desktopIcon: true once the icon was put there, false when
 * it is off, undefined before the first time. `force` puts a deleted icon back (the menu's switch).
 * Returns { on, setting, did, file }: `setting` is what to keep from now on; `did` is 'written', 'current', 'removed',
 * 'off', 'deleted' (the person deleted it), 'kept' (someone else's file), 'no-folder', 'no-entry' or 'failed'.
 */
export function syncDesktopIcon({ setting, force = false, env = process.env, home = homedir(), run = spawnSync, log = () => {} }) {
  const dir = desktopFolder(env, home);
  if (!dir) return { on: false, setting, did: 'no-folder', file: null };
  const file = path.join(dir, `${APP_ID}.desktop`);
  const own = entryPaths(env, home).entry;
  const old = read(file);
  const ours = old !== null && isOurs(old, own);
  try {
    if (setting === false || env.NEUROCLAW_DESKTOP_ICON === '0') {
      if (!ours) return { on: false, setting, did: 'off', file };
      rmSync(file, { force: true });
      log(`desktop icon: off (${file} removed)`);
      return { on: false, setting, did: 'removed', file };
    }
    if (old === null && setting === true && !force) return { on: false, setting: false, did: 'deleted', file };
    if (old !== null && !ours) return { on: true, setting, did: 'kept', file };
    // The person's own entry goes before the system's, as in the app menu.
    const entry = read(own) ?? read(systemEntry(env) ?? '');
    if (entry === null) return { on: ours, setting, did: 'no-entry', file };
    // The mark goes in the main group: an entry may have more groups after it.
    const text = entry.replace(/^\[Desktop Entry\][^\n]*\n/m, (group) => `${group}${MARK}\n`);
    if (old === text) return { on: true, setting: true, did: 'current', file };
    writeFileSync(file, text);
    chmodSync(file, 0o755);
    trust(file, text, run);
    log(`desktop icon: ${file}`);
    return { on: true, setting: true, did: 'written', file };
  } catch (e) {
    log(`desktop icon: could not change ${file} (${e.message})`);
    return { on: ours, setting, did: 'failed', file };
  }
}
