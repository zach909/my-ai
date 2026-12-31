/**
 * Search actions: what the popup lists while the person types, and what happens when they pick one.
 *
 *   entry:<id>        an answer from the popup database, shown in the popup
 *   page:</path>      one of NeuroClaw's own pages, in the main window
 *   say:              says the typed words out loud (after "say" or "read aloud")
 *   app:<file>        a program installed on this computer (its .desktop file)
 *   search:chats|wiki|web   looks for the typed words there and lists what it finds
 *
 * Only ids from this list run anything, and a program is started from its own .desktop file on disk, never from text in
 * the request. No shell is involved. Node built-ins only.
 */
import path from 'node:path';
import os from 'node:os';
import { readFileSync, readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fit, sharedPopupDatabase } from '../models && skills/core/popup-database.js';
import { listWikiPages } from '../models && skills/core/wiki-store.js';
import { searxngSearch } from '../plugins/searxng.js';
import { showMainWindow } from './popup-window.js';

export interface PopupItem { id?: string; kind: string; title: string; detail?: string; /** Shown when picked, for a search result. */ say?: string }
export interface PopupResult { say?: string; /** Spoken in the chosen voice. */ speak?: string; items?: PopupItem[]; close?: boolean; error?: string }

const PAGES: Array<[string, string, string]> = [
  ['/', 'Open the chat', 'NeuroClaw'], ['/settings', 'Open settings', 'look, updates, permissions'], ['/store', 'Open the Store and wiki', 'skills, plugins, pages'],
  ['/popup-database', 'Edit the popup database and voice', 'your answers, wake phrases'], ['/voices', 'Pick a voice', 'read replies aloud, make your own voice'], ['/#autonomy', 'Open activity', 'what the AI is doing on its own'],
  ['/hive', 'Open the hive', 'net skills'], ['/commons', 'Open Commons', 'points and projects'], ['/editor', 'Open the editor', 'files'],
  ['/weights', 'Open the weights page', 'net maker'], ['/neurons', 'See the neurons', 'letters, commands and tools, with icons'], ['/learn-task', 'Teach it a task', 'research and install a skill'], ['/sharing', 'Open sharing', 'compute and data'],
];

export interface DesktopApp { file: string; name: string; about: string; argv: string[]; cwd?: string }

/** The command of a .desktop file's Exec line as a list, field codes (%u, %F ...) dropped. Null when it is malformed. */
export function execArgv(exec: string): string[] | null {
  // The file format escapes backslashes once for the string and once more inside quotes.
  const s = exec.replace(/\\\\/g, '\\');
  const out: string[] = []; let cur = ''; let any = false; let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') quoted = false;
      else if (c === '\\' && i + 1 < s.length) cur += s[++i];
      else cur += c;
    } else if (c === '"') { quoted = true; any = true; }
    else if (c === ' ' || c === '\t') { if (cur || any) out.push(cur); cur = ''; any = false; }
    else if (c === '%') { if (s[++i] === '%') cur += '%'; }
    else cur += c;
  }
  if (quoted) return null;
  if (cur || any) out.push(cur);
  return out.length && out[0] ? out : null;
}

export function readDesktopFile(file: string, text: string): DesktopApp | null {
  const main = /^\[Desktop Entry\]\s*$([\s\S]*?)(?=^\[|$(?![\s\S]))/m.exec(text)?.[1] ?? '';
  const get = (k: string): string => new RegExp(`^${k}[ \\t]*=[ \\t]*(.*)$`, 'm').exec(main)?.[1].trim() ?? '';
  if (get('Type') !== 'Application' || /^true$/i.test(get('NoDisplay')) || /^true$/i.test(get('Hidden')) || /^true$/i.test(get('Terminal')) || get('OnlyShowIn')) return null;
  const name = get('Name'); const argv = execArgv(get('Exec'));
  return name && argv ? { file, name: name.slice(0, 80), about: get('Comment').slice(0, 120), argv, ...(path.isAbsolute(get('Path')) ? { cwd: get('Path') } : {}) } : null;
}

function appDirs(env: NodeJS.ProcessEnv = process.env): string[] {
  const home = env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  const system = (env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':').filter(Boolean);
  return [...new Set([home, ...system, path.join(home, 'flatpak', 'exports', 'share'), '/var/lib/flatpak/exports/share', '/var/lib/snapd/desktop'].map(d => path.join(d, 'applications')))];
}

let cache: { at: number; apps: DesktopApp[] } | null = null;
/** The programs in this computer's app menu. The person's own copy of a file wins over the system's. */
export function installedApps(dirs = appDirs()): DesktopApp[] {
  const seen = new Set<string>(); const apps: DesktopApp[] = [];
  for (const dir of dirs) {
    let names: string[] = [];
    try { names = readdirSync(dir).filter(n => n.endsWith('.desktop')).slice(0, 2000); } catch { continue; }
    for (const n of names) {
      if (seen.has(n)) continue;
      seen.add(n);
      try { const a = readDesktopFile(n, readFileSync(path.join(dir, n), 'utf8')); if (a) apps.push(a); } catch { /* unreadable */ }
    }
  }
  return apps;
}
const apps = (): DesktopApp[] => {
  if (!cache || Date.now() - cache.at > 30_000) cache = { at: Date.now(), apps: installedApps() };
  return cache.apps;
};

const short = (s: string, n = 90): string => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** What to list for what has been typed so far, best first. */
export function popupItems(typed: string): PopupItem[] {
  const q = typed.trim().slice(0, 200);
  if (!q) return [];
  const entries: PopupItem[] = sharedPopupDatabase().search(q, 4).map(e => ({ id: `entry:${e.id}`, kind: 'answer', title: e.asks[0], detail: short(e.answer) }));
  // "open firefox" finds Firefox as well as "firefox" does.
  const bare = q.replace(/^(open|start|launch|run)\s+/i, '');
  const doing = [
    ...PAGES.map(([page, title, about]) => ({ item: { id: `page:${page}`, kind: 'page', title, detail: about }, score: Math.max(fit(q, title), fit(bare, title), fit(bare, about) * 0.5) })),
    ...apps().map(a => ({ item: { id: `app:${a.file}`, kind: 'app', title: `Open ${a.name}`, detail: a.about }, score: Math.max(fit(bare, a.name), fit(q, `Open ${a.name}`)) })),
  ].filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 5).map(x => x.item);
  const searches: PopupItem[] = q.length < 2 ? [] : ([['chats', 'Search my chats'], ['wiki', 'Search the wiki'], ['web', 'Search the web']] as const)
    .map(([w, title]) => ({ id: `search:${w}`, kind: 'search', title, detail: `for "${short(q, 40)}"` }));
  const aloud = spokenPart(q);
  if (aloud) doing.unshift({ id: 'say:', kind: 'say', title: `Say "${short(aloud, 40)}" out loud`, detail: 'in your chosen voice' });
  return [...entries, ...doing, ...searches];
}

const spokenPart = (q: string): string => /^(?:say|read aloud|speak)\s+(\S.*)$/is.exec(q)?.[1] ?? '';

export interface RunContext { port: number; searchChats(q: string): Array<{ title: string; snippet: string }> }

/** Does what a list item says. `typed` is what was in the box, for the searches. */
export async function runPopupAction(id: string, typed: string, c: RunContext): Promise<PopupResult> {
  const at = id.indexOf(':'); const kind = id.slice(0, at); const what = id.slice(at + 1); const q = typed.trim().slice(0, 200);
  if (kind === 'entry') {
    const e = sharedPopupDatabase().get(what);
    return e ? { say: e.answer } : { error: 'That answer is no longer in the database.' };
  }
  if (kind === 'say') { const words = spokenPart(q); return words ? { say: words, speak: words } : { error: 'Type "say" and then the words.' }; }
  if (kind === 'page') {
    if (!PAGES.some(([p]) => p === what)) return { error: 'There is no such page.' };
    const problem = showMainWindow(c.port, what);
    return problem ? { error: problem } : { close: true };
  }
  if (kind === 'app') {
    const a = installedApps().find(x => x.file === what);
    if (!a) return { error: 'That app is not installed any more.' };
    const problem = await new Promise<string | null>(res => {
      const child = spawn(a.argv[0], a.argv.slice(1), { detached: true, stdio: 'ignore', cwd: a.cwd ?? os.homedir() });
      child.once('error', e => res(`${a.name} would not start: ${e.message}`));
      child.once('spawn', () => { child.unref(); res(null); });
    });
    return problem ? { error: problem } : { close: true };
  }
  if (kind === 'search' && q) {
    const none = (where: string): PopupResult => ({ say: `Nothing found in ${where}.` });
    if (what === 'chats') {
      const items = c.searchChats(q).map(m => ({ kind: 'chat', title: short(m.title, 60), detail: short(m.snippet), say: `${m.title}\n\n${m.snippet}` }));
      return items.length ? { items } : none('your chats');
    }
    if (what === 'wiki') {
      const items = listWikiPages().map(p => ({ p, score: Math.max(fit(q, p.title) * 2, fit(q, p.description)) })).filter(x => x.score > 0)
        .sort((a, b) => b.score - a.score).slice(0, 8).map(({ p }) => ({ kind: 'wiki', title: p.title, detail: short(p.description), say: `${p.title}\n\n${p.description}` }));
      return items.length ? { items } : none('the wiki');
    }
    if (what === 'web') {
      const items = (await searxngSearch(q, 8)).map(h => ({ kind: 'web', title: short(h.title, 60), detail: short(h.snippet || h.url), say: `${h.title}\n\n${h.snippet}\n\n${h.url}` }));
      return items.length ? { items } : { say: 'No web results. Web search needs your SearXNG running (NEUROCLAW_SEARXNG_URL).' };
    }
  }
  return { error: 'There is nothing like that to run.' };
}
