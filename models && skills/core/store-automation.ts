/**
 * An automation as a Store item (interface/workbench/automations.ts runs them; docs/AUTOMATIONS.md).
 *
 * The item is one file, automation.ts, and its name is the automation's name. Apart from store.ts so the Store can
 * check one without knowing how automations run, and so the page, the library and the runner agree on the limits.
 */

/** The one file an automation is published as. */
export const AUTOMATION_FILE = "automation.ts";
export const AUTOMATION_NAME = /^[a-z0-9][a-z0-9-]{0,29}$/;
export const AUTOMATION_MAX = 256 * 1024;

/** What is wrong with it as a Store item, or null. Only its shape: the code is never run to find out. */
export function automationProblem(name: string, files: Array<{ filename: string; bytes: number }>): string | null {
  if (!AUTOMATION_NAME.test(name)) return `"${name}" is not a valid automation name: small letters, digits and "-", up to 30 characters.`;
  if (files.some(f => f.filename !== AUTOMATION_FILE)) return `An automation is the single file ${AUTOMATION_FILE}.`;
  if (files.some(f => f.bytes === 0)) return "An automation needs some code.";
  if (files.some(f => f.bytes > AUTOMATION_MAX)) return `An automation is at most ${AUTOMATION_MAX / 1024} KB.`;
  return null;
}

/** The `export const description = '...'` line, read as text. Empty when it has none. */
export function automationDescription(code: string): string {
  const m = /^export const description\s*(?::\s*string\s*)?=\s*(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/m.exec(code);
  return m ? m[2].replace(/\\(.)/g, "$1").trim().slice(0, 300) : "";
}
