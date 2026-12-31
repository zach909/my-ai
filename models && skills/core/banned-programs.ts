/**
 * Programs the AI never runs: npm, Docker and the Bun program (Zach, Dec 31: "No npm or docker at all", "No bun"). Every place where the AI starts
 * a shell command asks here first: the terminal plugin, the bash tool, the test tool and MCP servers. What a person
 * types in their own terminal is not touched.
 *
 * It reads the command the way a shell would find programs in it: `sudo npm i`, `cd x && npx y` and `bash -c "npm i"`
 * are caught, while `echo npm`, `git commit -m "drop npm"` and `cat docker-notes.txt` are not. It is a rule for a
 * well-meaning AI, not a sandbox: a script that starts npm itself is not seen.
 */
const RUN = "Use Node: `node --run <script>` runs a script from package.json, `node --test` runs tests, `node_modules/.bin/<tool>` runs an installed tool.";
const NPM = `npm is not used here. ${RUN}`;
/** The program called Bun. The command code the AI writes is called Bun too, and never comes through here. */
const BUN = `The Bun program is not used here. ${RUN}`;
const DOCKER = "Docker is not used here. Run the program directly.";
const BANNED: Record<string, string> = { npm: NPM, npx: NPM, bun: BUN, bunx: BUN, docker: DOCKER, "docker-compose": DOCKER };

const WRAPPER = String.raw`(?:(?:sudo|env|exec|time|nohup|command|xargs|nice|timeout|setsid)(?:[ \t]+-\S+|[ \t]+\d+\w?)*[ \t]+|[A-Za-z_]\w*=\S*[ \t]+)*`;
const PROGRAM = new RegExp(String.raw`(?:^|[;&|({\n\x60]|\b(?:then|do|else)[ \t])[ \t]*${WRAPPER}(?:[^\s;&|]*[\\/])?(npm|npx|bun|bunx|docker|docker-compose)(?:\.cmd|\.exe)?(?=$|[\s;&|)\x60])`, "g");

/** Why this command may not run, or null when it may. */
export function bannedProgram(command: string): string | null {
  const text = command
    // What `sh -c "..."` runs is a command of its own.
    .replace(/(\b(?:ba|z|da)?sh[ \t]+(?:-\w+[ \t]+)*-\w*c[ \t]+)(["'])([\s\S]*?)\2/g, "; $3 ;")
    // Other quoted text is an argument, except that "$(...)" still runs.
    .replace(/'[^']*'/g, "''")
    .replace(/"((?:[^"\\]|\\.)*)"/g, (_, inner: string) => (/\$\(|`/.test(inner) ? inner : '""'));
  for (const m of text.matchAll(PROGRAM)) return `[not done] ${BANNED[m[1]]}`;
  return null;
}
