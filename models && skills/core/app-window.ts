/**
 * The command that opens one of NeuroClaw's own pages in NeuroClaw's own native window (scripts/desktop-launcher.mjs
 * with --page, which shows native/host's window and attaches to the engine that is already running). Desktop entries
 * that NeuroClaw writes (OS buttons, visual apps) run this instead of handing a web address to the browser: the app
 * never needs a browser (AGENTS.md, "NO BROWSER"). Node built-ins only.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The folder that holds scripts/desktop-launcher.mjs, found by walking up from this module (source or dist/). */
export function appRoot(from: string = path.dirname(fileURLToPath(import.meta.url)), exists: (p: string) => boolean = existsSync): string | null {
  let dir = from;
  for (let i = 0; i < 6; i++) {
    if (exists(path.join(dir, "scripts", "desktop-launcher.mjs"))) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

/** The words of the command (unquoted). An installed build has build-info.json; a source checkout runs from itself. */
export function appWindowCommand(page: string, root: string, node: string, exists: (p: string) => boolean = existsSync): string[] {
  const launcher = path.posix.join(root, "scripts", "desktop-launcher.mjs");
  const run = [node, launcher, "--page", page];
  return exists(path.posix.join(root, "build-info.json")) ? run : ["env", `NEUROCLAW_APP_HOME=${root}`, "NEUROCLAW_AUTO_UPDATE=0", ...run];
}

/**
 * Desktop Entry `Exec` quoting: a quoted argument escapes " ` $ and \ with a backslash, % is doubled, and the file's
 * own string escaping doubles every backslash again (Desktop Entry spec, "The Exec key").
 */
export const desktopExec = (words: string[]): string =>
  words.map((s) => `"${s.replace(/%/g, "%%").replace(/(["`$\\])/g, "\\$1")}"`.replace(/\\/g, "\\\\")).join(" ");
