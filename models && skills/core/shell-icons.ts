/**
 * An icon for each terminal command (Zach, Dec 26: "terminal commands icons").
 *
 * Everything the AI types in the terminal is one tool, `bash`, so `ls`, `git push` and `ffmpeg` all had the same
 * picture. Here the line is read for the program it is really about, and that program gets a picture of its own:
 * `cd app && sudo git push` is a push. interface/command-icons.ts draws them. A program not listed keeps the terminal.
 *
 * Reads the text only; it runs nothing. Node built-ins and this repository's own modules only.
 */

/** Program, or "program subcommand" -> [picture, badge]. No two share a pair (test/platform/shell-icons.test.mjs). */
export const SHELL_GLYPHS: Record<string, [string, string?]> = {
  // folders
  ls: ["folder", "list"], cd: ["folder", "out"], pwd: ["folder", "eye"], mkdir: ["folder", "plus"], rmdir: ["folder", "x"], find: ["folder", "find"], tree: ["modules"],
  // files
  cat: ["doc", "eye"], less: ["doc", "list"], head: ["pagetop"], tail: ["pageend"], touch: ["doc", "plus"], rm: ["trash"], cp: ["copy"], mv: ["move"],
  ln: ["link", "plus"], stat: ["doc", "star"], file: ["doc", "check"], tee: ["split"], dd: ["disk"], nano: ["pencil", "plus"], vim: ["pencil"], truncate: ["doc", "minus"],
  // text
  grep: ["doc", "find"], rg: ["magnifier"], sed: ["pencil", "play"], awk: ["columns"], sort: ["sort"], uniq: ["sort", "check"], cut: ["scissors"], tr: ["swap"],
  wc: ["count"], diff: ["compare"], patch: ["compare", "plus"], jq: ["braces"], echo: ["chat"], printf: ["chat", "star"], xargs: ["stack", "play"], base64: ["bytes"], xxd: ["bytes", "eye"],
  // packing
  tar: ["box"], zip: ["zip", "plus"], unzip: ["zip", "out"], gzip: ["zip", "minus"], gunzip: ["zip", "play"],
  // the network
  curl: ["globe", "play"], wget: ["globe", "save"], ssh: ["terminal", "out"], scp: ["plane", "plus"], rsync: ["sync"], ping: ["signal"], ip: ["signal", "list"], ss: ["plug", "list"], dig: ["globe", "find"],
  // git and GitHub
  git: ["branch"], "git status": ["branch", "eye"], "git diff": ["branch", "list"], "git log": ["clock", "list"], "git add": ["branch", "plus"], "git commit": ["branch", "check"],
  "git push": ["branch", "out"], "git pull": ["branch", "save"], "git fetch": ["branch", "find"], "git clone": ["copy", "save"], "git checkout": ["branch", "play"], "git branch": ["branch", "star"],
  "git merge": ["merge"], "git rebase": ["merge", "play"], "git stash": ["stack", "save"], "git reset": ["branch", "x"], "git revert": ["reply", "x"], gh: ["merge", "out"],
  // JavaScript, other languages and builds
  bun: ["bun"], "bun run": ["bun", "play"], "bun test": ["bun", "check"], "bun install": ["bun", "save"], "bun build": ["bun", "star"],
  npm: ["cube"], "npm run": ["cube", "play"], "npm test": ["cube", "check"], "npm install": ["cube", "save"], npx: ["cube", "out"], node: ["hex"], tsc: ["convert"],
  python: ["snake"], pip: ["snake", "save"], pytest: ["snake", "check"], cargo: ["crate"], rustc: ["crate", "play"], go: ["gear", "play"], gcc: ["gear", "plus"], java: ["cup"],
  make: ["hammer"], cmake: ["hammer", "list"], test: ["flask"],
  // people, permissions and processes
  sudo: ["shield"], chmod: ["lock"], chown: ["person", "check"], whoami: ["person"], id: ["person", "list"], passwd: ["person", "star"],
  ps: ["pulse", "list"], top: ["pulse"], kill: ["pulse", "x"], bwrap: ["shield", "check"], bash: ["terminal", "play"],
  // the computer
  df: ["drive"], du: ["drive", "find"], mount: ["drive", "plus"], umount: ["drive", "out"], lsblk: ["drive", "list"], free: ["ram"], uname: ["screen"], lscpu: ["chip"], date: ["calendar"], uptime: ["clock", "play"], sleep: ["moon"],
  env: ["sliders"], export: ["sliders", "plus"], which: ["terminal", "find"], man: ["book"], history: ["clock"], clear: ["broom"], systemctl: ["gear", "list"], journalctl: ["book", "list"], crontab: ["clock", "plus"],
  shutdown: ["power"], apt: ["box", "save"], dpkg: ["box", "list"], docker: ["containers"], sqlite3: ["database"], sha256sum: ["fingerprint"], openssl: ["key", "check"],
  // sound, pictures and the screen
  ffmpeg: ["film"], ffprobe: ["film", "eye"], fswebcam: ["camera"], arecord: ["mic"], aplay: ["speaker"], "notify-send": ["bell"], wmctrl: ["window", "list"], xdotool: ["mouse"], xinput: ["mouse", "list"], "xdg-open": ["window", "out"],
};

/** Other names for the same program. */
const SAME: Record<string, string> = {
  dir: "ls", ll: "ls", batcat: "cat", bat: "cat", tac: "cat", more: "less", unlink: "rm", egrep: "grep", fgrep: "grep", gawk: "awk", mawk: "awk", vi: "vim", nvim: "vim", hexdump: "xxd", od: "xxd",
  fd: "find", locate: "find", python3: "python", pip3: "pip", cc: "gcc", clang: "gcc", "g++": "gcc", "clang++": "gcc", javac: "java", gradle: "make", ninja: "make", bunx: "bun run", vitest: "test", jest: "test",
  sh: "bash", zsh: "bash", dash: "bash", source: "bash", ".": "bash", pkill: "kill", killall: "kill", htop: "top", pgrep: "ps", type: "which", command: "which", groups: "id", printenv: "env", set: "env",
  "apt-get": "apt", "apt-cache": "apt", podman: "docker", sha1sum: "sha256sum", md5sum: "sha256sum", sha512sum: "sha256sum", reboot: "shutdown", poweroff: "shutdown", nslookup: "dig", host: "dig", netstat: "ss", ifconfig: "ip",
  zcat: "gunzip", xz: "gzip", zstd: "gzip", nproc: "lscpu", hostname: "uname", vimdiff: "diff", colordiff: "diff", cmp: "diff", sftp: "scp", bzip2: "gzip", lsusb: "lsblk",
};
const SAME_SUB: Record<string, string> = {
  "git switch": "git checkout", "git restore": "git reset", "git show": "git diff", "git rm": "git reset", "npm t": "npm test", "npm i": "npm install", "npm ci": "npm install", "npm start": "npm run",
  "bun i": "bun install", "bun add": "bun install", "bun x": "bun run", "npm exec": "npx",
};

/** Own names only, so a program called "constructor" is not found. */
const has = (table: object, name: string): boolean => Object.prototype.hasOwnProperty.call(table, name);

/** Words that only say how the next program is run, and those of their options that take a value. */
const WRAPPERS: Record<string, string[]> = {
  sudo: ["-u", "-g"], time: [], nohup: [], nice: ["-n"], ionice: ["-c", "-n"], timeout: ["-s", "-k"], env: ["-u"], exec: [], stdbuf: ["-i", "-o", "-e"], setsid: [], watch: ["-n"], strace: ["-e", "-o"],
};
/** Words that only get ready for, or report on, the command that matters. */
const PREPARES = new Set(["cd", "export", "echo", "printf", "set", "sleep", "source", ".", "true", "false", ":", "pushd", "popd", "mkdir", "clear", "test", "[", "[[", "exit"]);
/** Shell grammar in front of a command. */
const GRAMMAR = new Set(["if", "then", "else", "elif", "do", "while", "until", "!", "{", "("]);
/** Grammar that has no command of its own on it. */
const NO_COMMAND = new Set(["for", "case", "esac", "fi", "done", "}", ")", "function", "select"]);

/** One line of shell as its commands, each a list of words. Quotes are kept together; a pipe's later parts are left out. */
function commandsOf(text: string): string[][] {
  const out: string[][] = [];
  let words: string[] = [], word = "", started = false, quote = "", piped = false;
  const endWord = (): void => { if (started) words.push(word); word = ""; started = false; };
  const endCommand = (next: boolean): void => { endWord(); if (words.length && !piped) out.push(words); words = []; piped = next; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = "";
      else if (c === "\\" && quote === '"' && i + 1 < text.length) word += text[++i];
      else word += c;
    } else if (c === "'" || c === '"') { quote = c; started = true; }
    else if (c === "\\") { if (text[i + 1] === "\n") i++; else if (i + 1 < text.length) { word += text[++i]; started = true; } }
    else if (c === "#" && !started) { while (i + 1 < text.length && text[i + 1] !== "\n") i++; }
    else if (c === "<" && text[i + 1] === "<" && text[i + 2] !== "<") {
      // A here-document is input, not commands: the rest of this line still counts, the text up to its end mark does not.
      const m = /^<<-?\s*(['"]?)([\w.-]+)\1/.exec(text.slice(i));
      const line = text.indexOf("\n", i);
      if (m && line >= 0) {
        const rest = text.slice(i + m[0].length, line), after = text.slice(line + 1);
        const end = new RegExp(`^\\t*${m[2].replace(/[.]/g, "\\.")}[ \\t]*$`, "m").exec(after);
        text = `${rest}\n${end ? after.slice(end.index + end[0].length) : ""}`;
        i = -1;
        endWord();
      }
    }
    else if ((c === "&" && (text[i - 1] === ">" || text[i + 1] === ">")) || (c === "|" && text[i - 1] === ">")) { word += c; started = true; }
    else if (c === "|" && text[i + 1] !== "|") { endCommand(true); if (text[i + 1] === "&") i++; }
    else if (c === "\n" || c === ";" || c === "&" || c === "|") { if ((c === "&" || c === "|") && text[i + 1] === c) i++; endCommand(false); }
    else if (/\s/.test(c)) endWord();
    else if ((c === "(" || c === ")") && !started) endCommand(false);
    else { word += c; started = true; }
  }
  endCommand(false);
  return out;
}

/** The first plain word after the options; `takes` are the options followed by a value. */
function skipOptions(words: string[], takes: string[]): string[] {
  let i = 0;
  while (i < words.length && words[i].startsWith("-") && words[i] !== "-") i += takes.includes(words[i]) ? 2 : 1;
  return words.slice(i);
}

/** One command as the name its icon goes by ("git push", "ls"), or "" when there is none in it. */
function nameOf(command: string[]): string {
  let words = command, wrapper = "";
  for (;;) {
    while (words.length && (GRAMMAR.has(words[0]) || /^[A-Za-z_]\w*\+?=/.test(words[0]) || /^\d*[<>]/.test(words[0]))) words = words.slice(/^\d*[<>]+$/.test(words[0]) ? 2 : 1);
    if (!words.length || NO_COMMAND.has(words[0])) return wrapper;
    const w = words[0].split("/").pop() ?? "";
    if (!has(WRAPPERS, w)) break;
    wrapper = has(SHELL_GLYPHS, w) ? w : wrapper;
    words = skipOptions(words.slice(1), WRAPPERS[w]);
    if (w === "timeout") words = words.slice(1);
  }
  // A script of one's own: ./build.sh, scripts/run.sh
  if (/\.(sh|bash)$/.test(words[0])) return "bash";
  let name = (words[0].split("/").pop() ?? "").toLowerCase().replace(/^(python|pip)[\d.]+$/, "$1");
  if (has(SAME, name)) name = SAME[name];
  const rest = skipOptions(words.slice(1), name === "git" ? ["-C", "-c"] : name === "npm" ? ["--prefix"] : name === "bun" ? ["--cwd"] : []);
  if (name === "python" && words[1] === "-m" && words[2]) { const m = words[2].toLowerCase(); if (has(SHELL_GLYPHS, m)) return m; }
  if (name === "node" && words.includes("--test")) return "test";
  if (name === "npx" && rest[0] && has(SAME, rest[0])) return SAME[rest[0]];
  if (name === "npx" && rest[0] && has(SHELL_GLYPHS, rest[0])) return rest[0];
  const sub = `${name} ${rest[0] ?? ""}`;
  if (has(SAME_SUB, sub)) return SAME_SUB[sub];
  if (has(SHELL_GLYPHS, sub)) return sub;
  if (name === "bun" && rest[0] && /\.[cm]?[jt]sx?$/.test(rest[0])) return "bun run";
  return name;
}

/** What a line of shell is mostly about: its first command that is not just getting ready (`cd`, `export`, `echo`). */
export function shellProgram(text: string): string {
  let first = "";
  for (const command of commandsOf(String(text ?? "").slice(0, 4000))) {
    const name = nameOf(command);
    if (!name) continue;
    if (!PREPARES.has(name) && !PREPARES.has(command[0])) return name;
    first ||= name;
  }
  return first;
}

/** The icon for a line of shell, or null when its program has none of its own (it keeps the terminal's). */
export function shellGlyph(text: string): { base: string; badge: string | null } | null {
  const name = shellProgram(text);
  if (!has(SHELL_GLYPHS, name)) return null;
  const [base, badge] = SHELL_GLYPHS[name];
  return { base, badge: badge ?? null };
}
