/**
 * desktop-entry.mjs -- NeuroClaw's name and icon in the dock, the app menu and the task switcher (Linux).
 *
 * A desktop shows a window under an app's name and icon only when that app has a desktop entry. The .deb installs one;
 * a copy run from its source (`node --run app`) or from an unpacked folder had none, so the dock showed a nameless generic
 * program. The launcher calls syncDesktopEntry() before it opens the window: it writes
 *
 *   ~/.local/share/applications/neuroclaw.desktop                     the app menu entry, which starts this same copy
 *   ~/.local/share/icons/hicolor/<size>/apps/neuroclaw.png            the icon (interface/platform/icon.ts)
 *
 * It keeps out of the way: nothing is written when the system already has the entry (the .deb), and an entry someone
 * else wrote is never touched. Its own entry carries X-NeuroClaw-Launcher=1 and is rewritten when the app moves.
 * NEUROCLAW_DESKTOP_ENTRY=0 writes nothing and removes what this wrote. scripts/uninstall.sh removes it too.
 *
 * Node built-ins only.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { desktopWord } from './tray/autostart.mjs';

export const APP_NAME = 'NeuroClaw';
export const APP_ID = 'neuroclaw';
export const APP_SUMMARY = 'Local-first AI agent: one engine on this computer, no account and no cloud required.';
export const ICON_SIZES = [16, 24, 32, 48, 64, 128, 256, 512];
const MARK = 'X-NeuroClaw-Launcher=1';

/** The one desktop entry text, for the packages and for this. `extra` lines go at the end. */
export function desktopEntry({ exec, extra = [] }) {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    `Name=${APP_NAME}`,
    `Comment=${APP_SUMMARY}`,
    `Exec=${exec}`,
    `Icon=${APP_ID}`,
    'Terminal=false',
    'Categories=Utility;Science;',
    'Keywords=AI;agent;chat;assistant;',
    'StartupNotification=false',
    `StartupWMClass=${APP_ID}`,
    ...extra,
    '',
  ].join('\n');
}

const absolute = (p) => (p && path.isAbsolute(p) ? p : null);
const read = (file) => { try { return readFileSync(file); } catch { return null; } };

/** Where this person's entry and icons go. */
export function entryPaths(env = process.env, home = homedir()) {
  const share = absolute(env.XDG_DATA_HOME) ?? path.join(home, '.local', 'share');
  const hicolor = path.join(share, 'icons', 'hicolor');
  return {
    entry: path.join(share, 'applications', `${APP_ID}.desktop`),
    hicolor,
    icon: (size) => path.join(hicolor, `${size}x${size}`, 'apps', `${APP_ID}.png`),
    // Where scripts/install.sh puts its one icon; its entry points straight at this file.
    installerIcon: path.join(share, 'icons', `${APP_ID}.png`),
  };
}

/** The entry a package installed for everyone on this computer, if there is one. */
export function systemEntry(env = process.env) {
  const dirs = (env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':').filter(absolute);
  return dirs.map((d) => path.join(d, 'applications', `${APP_ID}.desktop`)).find((f) => existsSync(f)) ?? null;
}

/**
 * Make the entry and the icons match this copy of the app. `renderIcon(size)` gives the PNG.
 * Returns what it did: 'off', 'system' (the package's entry is used), 'kept' (someone else's entry), 'written' or
 * 'current'. A failure is logged and never stops the app from opening.
 */
export function syncDesktopEntry({ node, launcher, appHome = null, renderIcon, env = process.env, home = homedir(), log = () => {} }) {
  const at = entryPaths(env, home);
  const old = read(at.entry)?.toString('utf8') ?? null;
  const ours = old !== null && old.split('\n').includes(MARK);
  try {
    const off = env.NEUROCLAW_DESKTOP_ENTRY === '0';
    if (off || systemEntry(env)) {
      // Our own entry would hide the package's, and its icons would hide the package's too.
      if (ours) { rmSync(at.entry, { force: true }); for (const s of ICON_SIZES) rmSync(at.icon(s), { force: true }); }
      return off ? 'off' : 'system';
    }
    let changed = false;
    const put = (file, data) => {
      if (read(file)?.equals(data)) return;
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, data, { mode: 0o644 });
      changed = true;
    };
    for (const size of ICON_SIZES) put(at.icon(size), renderIcon(size));
    if (existsSync(at.installerIcon)) put(at.installerIcon, renderIcon(512));
    // Desktops look at the theme folder's date to see that an icon in it is new.
    if (changed) { const now = new Date(); utimesSync(at.hicolor, now, now); }
    if (old !== null && !ours) return 'kept';
    const start = appHome ? ['env', `NEUROCLAW_APP_HOME=${appHome}`, 'NEUROCLAW_AUTO_UPDATE=0'] : [];
    put(at.entry, Buffer.from(desktopEntry({
      exec: [...start, node, launcher].map(desktopWord).join(' '),
      extra: [...(appHome ? [`Path=${appHome}`] : []), MARK],
    })));
    if (changed) log(`app menu entry and icon: ${at.entry}`);
    return changed ? 'written' : 'current';
  } catch (e) {
    log(`app menu entry: could not write it (${e.message})`);
    return 'failed';
  }
}
