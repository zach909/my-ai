/**
 * The apps installed on this computer, and how to start each one.
 *
 * Read from the launcher files the desktop's own app menu is made of (.desktop, freedesktop.org Desktop Entry), so
 * anything in the menu is here with nothing to register: distribution packages, Flatpak, Snap and the person's own.
 * An app's own extra actions ("New Window") come from the same file.
 *
 * This file only reads and works out a command line. Nothing is started here (plugins/apps.ts does that, through
 * DesktopControl), and no shell is ever involved: a command line is a list of words, so a file name cannot turn into a
 * command. Node built-ins only.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { configFile } from "../../interface/platform/app-paths.js";
import { desktopDirs, findOnPath, parseDesktop } from "./app-catalog.js";

/** Off unless switched on: NEUROCLAW_APPS=on, or Settings > Computer access > Apps plugin. Read when the app starts. */
export function appsPluginOn(env: NodeJS.ProcessEnv = process.env): boolean {
  const flag = (env.NEUROCLAW_APPS ?? "").trim();
  if (flag) return /^(1|on|true|yes)$/i.test(flag);
  try {
    const s = JSON.parse(readFileSync(configFile("settings.json", env.NEUROCLAW_SETTINGS_FILE).read, "utf8")) as { plugins?: { apps?: unknown } };
    return s.plugins?.apps === true;
  } catch { return false; }
}

export interface AppAction { name: string; exec: string }
export interface InstalledApp {
  /** The launcher file's name without .desktop. */
  id: string;
  name: string;
  about: string;
  exec: string;
  icon: string;
  file: string;
  /** Runs inside a terminal, so it has no window of its own. */
  terminal: boolean;
  actions: AppAction[];
}

export class AppError extends Error {}

/** Where the menu looks. Flatpak and Snap add theirs to XDG_DATA_DIRS at sign-in; a service started earlier misses them. */
export function appDirs(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string[] {
  return [...new Set([...desktopDirs(env), path.join(home, ".local/share/flatpak/exports/share/applications"),
    "/var/lib/flatpak/exports/share/applications", "/var/lib/snapd/desktop/applications"])];
}

/** Every launcher file under a folder with its id: "kde/foo.desktop" is "kde-foo". */
function launchers(dir: string, prefix = "", depth = 0): Array<{ id: string; file: string }> {
  let names: string[];
  try { names = readdirSync(dir).sort(); } catch { return []; }
  return names.flatMap(n => {
    const file = path.join(dir, n);
    if (n.endsWith(".desktop")) return [{ id: prefix + n.slice(0, -8), file }];
    if (depth < 2 && !n.includes(".")) { try { if (statSync(file).isDirectory()) return launchers(file, `${prefix}${n}-`, depth + 1); } catch { /* gone */ } }
    return [];
  });
}

/** A value's own escapes (\s, \n, \t, \\), which come off before anything else is read from it. */
const unescape = (v: string): string => v.replace(/\\([sntr\\])/g, (_, c: string) => ({ s: " ", n: "\n", t: "\t", r: "\r", "\\": "\\" })[c]!);
const list = (v = ""): string[] => v.split(";").map(s => s.trim()).filter(Boolean);

/** Every app the menu would show, by name. The person's own launcher files come first and replace the system's. */
export function installedApps(dirs = appDirs(), env: NodeJS.ProcessEnv = process.env): InstalledApp[] {
  const seen = new Set<string>();
  const apps: InstalledApp[] = [];
  const here = (env.XDG_CURRENT_DESKTOP ?? "").split(":").filter(Boolean);
  for (const { id, file } of dirs.flatMap(d => launchers(d))) {
    if (seen.has(id)) continue;
    let groups: ReturnType<typeof parseDesktop>;
    try { groups = parseDesktop(readFileSync(file, "utf8")); } catch { continue; }
    seen.add(id);
    const e = groups["Desktop Entry"];
    if (!e || e.Type !== "Application" || !e.Name || !e.Exec || e.Hidden === "true" || e.NoDisplay === "true") continue;
    if (here.length && e.OnlyShowIn && !list(e.OnlyShowIn).some(d => here.includes(d))) continue;
    if (list(e.NotShowIn).some(d => here.includes(d))) continue;
    if (e.TryExec && !(path.isAbsolute(e.TryExec) ? existsSync(e.TryExec) : findOnPath(e.TryExec, env.PATH))) continue;
    apps.push({
      id, name: unescape(e.Name), about: unescape(e.Comment || e.GenericName || ""), exec: unescape(e.Exec), icon: e.Icon ?? "", file,
      terminal: e.Terminal === "true",
      actions: list(e.Actions).flatMap(a => { const g = groups[`Desktop Action ${a}`]; return g?.Name && g.Exec ? [{ name: unescape(g.Name), exec: unescape(g.Exec) }] : []; }),
    });
  }
  return apps.sort((a, b) => a.name.localeCompare(b.name));
}

const plain = (s: string): string => s.toLowerCase().replace(/[\s_-]+/g, " ").trim();

/** The program an app starts, without its folder. */
export function programOf(app: InstalledApp): string {
  try { return path.basename(splitExec(app.exec)[0] ?? ""); } catch { return ""; }
}

/** The apps called exactly this: by name, launcher name, its last part (org.gnome.Calculator) or the program. The first kind that matches wins. */
export function exactly(name: string, apps: InstalledApp[]): InstalledApp[] {
  const want = plain(name);
  if (!want) return [];
  for (const key of [(a: InstalledApp) => a.name, (a: InstalledApp) => a.id, (a: InstalledApp) => a.id.split(".").pop()!, programOf]) {
    const hit = apps.filter(a => plain(key(a)) === want);
    if (hit.length) return hit;
  }
  return [];
}

/** The apps with these words in their name, launcher name or description. */
export function search(words: string, apps: InstalledApp[]): InstalledApp[] {
  const want = plain(words).split(" ").filter(Boolean);
  return apps.filter(a => { const text = plain(`${a.name} ${a.id} ${a.about}`); return want.every(w => text.includes(w)); });
}

/** The one app meant, or an error that says what there is instead. Never a guess between several. */
export function findApp(name: string, apps: InstalledApp[]): InstalledApp {
  const exact = exactly(name, apps);
  const want = plain(name);
  const hits = exact.length ? exact : want ? apps.filter(a => plain(a.name).includes(want)) : [];
  if (hits.length === 1) return hits[0];
  if (hits.length) throw new AppError(`Several apps match "${name}": ${hits.slice(0, 8).map(a => `${a.name} (${a.id})`).join(", ")}. Say which one.`);
  throw new AppError(`No app called "${name}" is installed. "apps list" shows what is.`);
}

/** An Exec line's words, by the standard's quoting rules. */
export function splitExec(exec: string): string[] {
  const words: string[] = [];
  let word = "", open = false, quoted = false;
  for (let i = 0; i < exec.length; i++) {
    const c = exec[i];
    if (quoted) {
      if (c === '"') quoted = false;
      else if (c === "\\" && /["`$\\]/.test(exec[i + 1] ?? "")) word += exec[++i];
      else word += c;
    } else if (c === '"') { quoted = open = true; }
    else if (/\s/.test(c)) { if (open) words.push(word); word = ""; open = false; }
    else { word += c; open = true; }
  }
  if (quoted) throw new AppError("The app's launcher file has a quote that never ends.");
  if (open) words.push(word);
  return words;
}

/**
 * The command line that starts an app, with its placeholders filled in (%f a file, %u an address, %c the name ...).
 * `target` is a file's full path or a web address; an app whose launcher takes neither is refused rather than given a
 * word it never asked for.
 */
export function commandFor(app: InstalledApp, exec = app.exec, target?: string): { command: string; args: string[] } {
  const web = target !== undefined && /^[a-z][a-z0-9+.-]*:/i.test(target);
  let used = false;
  const words = splitExec(exec).flatMap((word): string[] => {
    if (word === "%i") return app.icon ? ["--icon", app.icon] : [];
    let dropped = false;
    const out = word.replace(/%(.)/g, (_, code: string) => {
      if (code === "%") return "%";
      if (code === "c") return app.name;
      if (code === "k") return app.file;
      if (/[fFuU]/.test(code) && target !== undefined && !used && !(web && /[fF]/.test(code))) {
        used = true;
        return /[uU]/.test(code) && !web ? pathToFileURL(target).href : target;
      }
      dropped = true;
      return "";
    });
    return dropped && out === "" ? [] : [out];
  });
  if (target !== undefined && !used) throw new AppError(`${app.name} does not say it can open ${web ? "web addresses" : "files"}.`);
  if (!words.length || !words[0]) throw new AppError(`${app.name}'s launcher file has no command in it.`);
  return { command: words[0], args: words.slice(1) };
}

/** What to open in an app: a web address, or a file that is really there. */
export function openTarget(raw: string, home = os.homedir()): string {
  const t = raw.trim().replace(/^(["'])(.*)\1$/, "$2");
  if (/^https?:\/\/[^\s]+$/i.test(t)) return t;
  const file = t === "~" ? home : t.startsWith("~/") ? path.join(home, t.slice(2)) : t;
  if (!path.isAbsolute(file)) throw new AppError(`Give the whole path of the file (starting with / or ~/) or a web address, not "${t.slice(0, 80)}".`);
  if (!existsSync(file)) throw new AppError(`There is no file ${file}.`);
  return path.normalize(file);
}
