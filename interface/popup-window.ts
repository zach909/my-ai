/**
 * Bringing up NeuroClaw's own windows from the engine: the main window (on a page) and the Ctrl+Alt+Space popup.
 * Always the app's own window (scripts/desktop-launcher.mjs), never a browser.
 *
 * A launcher that is already running is asked through a small note in the data folder (launcher-ask.json: which page, or
 * the popup) and a signal; it reads the note once and deletes it. Notes older than a minute are ignored.
 */
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { baseDir } from '../models && skills/core/user-context.js';
import { writeJsonAtomic } from '../models && skills/core/atomic-write.js';

/** The app's own pages the popup may open. */
export const okPage = (page: unknown): page is string => typeof page === 'string' && /^\/(?!\/)[\x21-\x7e]{0,200}$/.test(page);

const appHome = (): string => process.env.NEUROCLAW_APP_HOME || process.cwd();
const ask = (what: { page?: string; popup?: true; voice?: true }): void => writeJsonAtomic(path.join(baseDir(), 'launcher-ask.json'), { ...what, at: Date.now() });

function runScript(name: string, args: string[], env: Record<string, string> = {}): string | null {
  const script = path.join(appHome(), 'scripts', name);
  if (!existsSync(script)) return 'The desktop launcher is not in this copy of NeuroClaw.';
  const child = spawn(process.execPath, [script, ...args], { detached: true, stdio: 'ignore', env: { ...process.env, NEUROCLAW_AUTO_UPDATE: '0', ...env } });
  child.on('error', () => { /* reported to nobody: whoever asked has already gone */ });
  child.unref();
  return null;
}

/** Shows the main window, on `page` when given. Returns null, or why not. */
export function showMainWindow(port: number, page?: string): string | null {
  if (page !== undefined) { if (!okPage(page)) return 'That is not one of NeuroClaw\'s pages.'; ask({ page }); }
  return runScript('desktop-launcher.mjs', ['--port', String(port || Number(process.env.NEUROCLAW_WEB_PORT) || 7861)]);
}

/**
 * Opens the popup if it is not open. Returns null, or why not. `voice`: woken by voice, so its window stays hidden and only
 * the line around the screen shows (owner, 2026-12-31: "make pop up gone and just a line around the screen").
 */
export function showPopup(embedded: boolean, voice = false, port = 0): string | null {
  // With the app's window open there is no port to attach a popup to (scripts/popup.mjs would start a second engine):
  // the running launcher opens it, on the engine it already has.
  if (!embedded) return runScript('popup.mjs', [voice ? '--voice' : '--open'], port ? { NEUROCLAW_WEB_PORT: String(port) } : {});
  try {
    const l = JSON.parse(readFileSync(path.join(baseDir(), 'launcher.json'), 'utf8')) as { launcherPid?: number; show?: string; popup?: boolean };
    if (l.show !== 'SIGUSR2' || !l.popup || !Number.isInteger(l.launcherPid)) return 'The popup can only be opened by voice when NeuroClaw\'s icon is in the top bar.';
    ask({ popup: true, ...(voice ? { voice } : {}) });
    process.kill(l.launcherPid!, 'SIGUSR2');
    return null;
  } catch { return 'The NeuroClaw window that should open the popup is not running.'; }
}
