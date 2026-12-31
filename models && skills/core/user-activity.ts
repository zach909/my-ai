/**
 * What the person is doing on this computer, in a few words for the AI: the app and window in use, how long, when they
 * were away, and which commands run in their terminals.
 *
 * Owner, 2026-12-29: "Add let the ai see user activity".
 *
 * It is one of the shared devices (shared-devices.ts, "activity"): off until its button is pressed, told beside each message,
 * kept in memory only and gone when it stops.
 *
 * What it never takes: what is typed, the clipboard, or what a window says (that is the screen share). The idle time is one
 * number the desktop keeps; which key was pressed is never asked for. A command is told by its name, and the subcommand or
 * script file of a few well-known programs, never its other arguments: those hold passwords and private paths. A private
 * browser window and a password manager are told without their title.
 *
 * Limits: a command shorter than one look (2 seconds) is missed. On Wayland the window in use comes from the accessibility
 * service, so a program that does not take part is not seen, and the idle time is known on GNOME only.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { DBusConnection } from "./desktop/dbus.js";
import { readScreenWords } from "./desktop/screen-words.js";
import { X11 } from "./desktop/x11.js";
import { isOurs } from "./live-screen.js";

export interface Look {
  window: { app: string; title: string } | null;
  /** Since the last key or mouse movement; null when the desktop does not say. */
  idleMs: number | null;
  /** `key` is one process, `what` the words for it. */
  commands: Array<{ key: string; what: string }>;
  /** Why the window in use is not known. */
  trouble?: string;
}

// ── commands in a terminal ────────────────────────────────────────────────

const SHELLS = /^-?(ba|z|da|k|c|tc|fi)?sh$/;
/** Programs whose next word says what they do. */
const TOOLS = new Set(["apt", "apt-get", "bun", "cargo", "docker", "flatpak", "git", "go", "kubectl", "make", "npm", "npx", "pip", "pip3", "pnpm", "podman", "rustup", "systemctl", "yarn"]);
/** Programs whose next word is the script they run. */
const RUNS = /^(python[\d.]*|node|bun|deno|ruby|perl|bash|sh|zsh)$/;

/** A command line in words that are safe to pass on. "" when there is nothing to say (a shell waiting for a command). */
export function commandWords(argv: string[]): string {
  let args = argv.filter(Boolean);
  if (args.length === 1 && args[0].includes(" ")) args = args[0].split(/\s+/); // npm writes its whole line as one word
  if (!args.length) return "";
  const name = path.basename(args[0]).replace(/[^\w.+-]/g, "").slice(0, 40), next = args[1] ?? "";
  if (name === "sudo" && args.length > 1) return /^-|=/.test(next) ? "sudo" : `sudo ${commandWords(args.slice(1)) || path.basename(next).replace(/[^\w.+-]/g, "").slice(0, 40)}`;
  if (RUNS.test(name) && /^[^-].*\.\w{1,4}$/.test(next) && !/[=:@]/.test(next)) return `${name} ${path.basename(next).replace(/[^\w.+-]/g, "_").slice(0, 60)}`;
  if (SHELLS.test(name)) return "";
  if (!TOOLS.has(name) || !/^[a-z][a-z-]{1,20}$/.test(next)) return name;
  const script = next === "run" && ["npm", "bun", "pnpm", "yarn"].includes(name) && /^[a-zA-Z][\w:-]{0,30}$/.test(args[2] ?? "") ? ` ${args[2]}` : "";
  return `${name} ${next}${script}`;
}

/** The fields of /proc/PID/stat after the name, which may itself hold spaces and brackets. */
const statOf = (proc: string, pid: string | number) => { const s = readFileSync(`${proc}/${pid}/stat`, "utf8"); return s.slice(s.lastIndexOf(")") + 2).split(" "); };

/** What is running in front in this person's terminals. NeuroClaw itself, started from one, is left out. */
export function terminalCommands(proc = "/proc", me = process.getuid?.() ?? -1, self = process.pid): Look["commands"] {
  let ours = "";
  try { ours = statOf(proc, self)[2]; } catch { /* not there: nothing to leave out */ }
  const out: Look["commands"] = [];
  for (const pid of readdirSync(proc)) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      const [, , group, session, tty, front, ...rest] = statOf(proc, pid);
      // The first program of what the terminal is running now; the shell itself leads the session.
      if (tty === "0" || group !== pid || front !== pid || session === pid || group === ours) continue;
      // sudo runs as root, but in the person's own terminal.
      if (statSync(`${proc}/${pid}`).uid !== me && statSync(`${proc}/${session}`).uid !== me) continue;
      const what = commandWords(readFileSync(`${proc}/${pid}/cmdline`, "utf8").split("\0"));
      if (what) out.push({ key: `${pid}:${rest[13]}`, what });
    } catch { /* it ended while it was looked at */ }
  }
  return out;
}

// ── the desktop ───────────────────────────────────────────────────────────

/** GNOME's own count, also on Wayland. */
async function gnomeIdle(): Promise<number | null> {
  let bus: DBusConnection | null = null;
  try {
    bus = await DBusConnection.connect();
    const [ms] = await bus.call("org.gnome.Mutter.IdleMonitor", "/org/gnome/Mutter/IdleMonitor/Core", "org.gnome.Mutter.IdleMonitor", "GetIdletime", "", [], 1000);
    return Number.isFinite(Number(ms)) ? Number(ms) : null;
  } catch { return null; } finally { bus?.close(); }
}

/** One look at this computer. */
export async function lookAtActivity(env: NodeJS.ProcessEnv = process.env): Promise<Look> {
  const out: Look = { window: null, idleMs: null, commands: terminalCommands() };
  try {
    if (env.DISPLAY && !env.WAYLAND_DISPLAY) {
      const [window, idle] = await X11.with(async x => [await x.activeWindowNames(), await x.idleMs()] as const, env.DISPLAY);
      out.window = window;
      out.idleMs = idle;
    } else {
      out.idleMs = await gnomeIdle();
      // No items: only which window is in front, not what it says.
      const front = (await readScreenWords({ maxItems: 0 })).find(w => w.active);
      if (front) out.window = { app: front.app, title: front.title };
    }
  } catch (e) { out.trouble = (e as Error).message; }
  return out;
}

// ── following it ──────────────────────────────────────────────────────────

export const LOOK_MS = 2000;
/** No key and no mouse for this long is told as away. */
export const AWAY_MS = 120_000;
/** Longer between two looks than this, and the computer slept: that time was not spent in the app. */
const GAP_MS = 15_000;
const KEPT = 60;

const flat = (s: string) => s.replace(/[\s\x00-\x1f\x7f]+/g, " ").trim();
const PRIVATE = /private browsing|private window|\(private\)|incognito|inprivate/i;
const SECRETS = /keepass|bitwarden|1password|seahorse|passwords|kwallet|lastpass|proton ?pass/i;
/** A private browser window or a password manager, by its app and title. */
export const isPrivateWindow = (all: string): boolean => PRIVATE.test(all) || SECRETS.test(all);
export const lasting = (ms: number): string => { const s = Math.max(0, Math.round(ms / 1000)); return s < 90 ? `${s} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`; };

interface Use { app: string; title: string; from: number; to: number }

export class UserActivity {
  private uses: Use[] = [];
  private aways: Array<{ from: number; to: number }> = [];
  private commands = new Map<string, { what: string; from: number; to: number; over: boolean }>();
  private away: number | null = null;
  private idleMs: number | null = null;
  private here = false;
  private trouble = "";
  private lookedAt = 0;
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(private readonly look: () => Promise<Look>, private readonly onEvent: (text: string) => void = () => undefined, private readonly now: () => number = Date.now) {}

  /** Looks once, and goes on looking until stop(). */
  async start(): Promise<void> {
    await this.tick();
    if (this.stopped) return;
    this.again();
  }
  /** One failed look does not end it. */
  private again(): void {
    this.timer = setTimeout(() => void this.tick().catch(() => undefined).then(() => { if (!this.stopped) this.again(); }), LOOK_MS);
    this.timer.unref?.();
  }
  stop(): void { this.stopped = true; if (this.timer) clearTimeout(this.timer); this.timer = null; }

  async tick(): Promise<void> {
    const seen = await this.look();
    if (this.stopped) return;
    const at = this.now(), first = this.lookedAt === 0, gap = at - this.lookedAt > GAP_MS;
    this.lookedAt = at;
    this.trouble = seen.trouble ?? "";
    this.idleMs = seen.idleMs;

    const idle = seen.idleMs ?? 0;
    if (idle >= AWAY_MS) {
      if (this.away === null) { this.away = at - idle; this.onEvent(`Activity: no mouse or keyboard for ${lasting(idle)}`); }
    } else if (this.away !== null) {
      this.aways = [...this.aways, { from: this.away, to: at - idle }].slice(-KEPT);
      this.onEvent(`Activity: back after ${lasting(at - idle - this.away)} away`);
      this.away = null;
    }

    const w = seen.window;
    const was = this.here ? this.uses[this.uses.length - 1] : undefined;
    this.here = false;
    // NeuroClaw's own window is no news, and what was used before it is what the person asks about.
    if (w && (w.app || w.title) && !isOurs(w)) {
      const app = flat(w.app).slice(0, 60) || "a program", all = `${w.app} ${w.title}`;
      const title = SECRETS.test(all) ? "" : PRIVATE.test(all) ? "a private window" : flat(w.title).slice(0, 120);
      this.here = true;
      if (was && was.app === app && !gap) { was.title = title; if (this.away === null) was.to = at; }
      else {
        const before = this.uses[this.uses.length - 1];
        this.uses = [...this.uses, { app, title, from: at, to: at }].slice(-KEPT);
        if (!first && before?.app !== app) this.onEvent(`Activity: went to ${called(app, title)}`);
      }
    }

    const running = new Set(seen.commands.map(c => c.key));
    for (const c of seen.commands) {
      const known = this.commands.get(c.key);
      if (known) known.to = at;
      else { this.commands.set(c.key, { what: c.what, from: at, to: at, over: false }); if (!first) this.onEvent(`Activity: started ${c.what} in a terminal`); }
    }
    for (const [key, c] of this.commands) if (!c.over && !running.has(key)) { c.over = true; c.to = at; this.onEvent(`Activity: ${c.what} ended after ${lasting(at - c.from)}`); }
    // The oldest finished ones are forgotten.
    for (const [key, c] of this.commands) { if (this.commands.size <= KEPT) break; if (c.over) this.commands.delete(key); }
  }

  /** In words, with what happened after `since`. */
  about(since: number): string {
    if (!this.lookedAt) return "Activity: on, nothing seen yet.";
    const now = this.now(), out: string[] = [];
    const last = this.uses[this.uses.length - 1];
    if (last) out.push(this.here ? `in ${called(last.app, last.title)} now` : `before this chat in ${called(last.app, last.title)}`);
    else out.push(this.trouble ? `the window in use cannot be seen here (${flat(this.trouble).slice(0, 120)})` : "no window seen in use yet");

    const spent = new Map<string, number>();
    for (const u of this.uses) { const ms = u.to - Math.max(u.from, since); if (ms >= 1000) spent.set(u.app, (spent.get(u.app) ?? 0) + ms); }
    if (spent.size) out.push(`time in each since the last message: ${[...spent].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([a, ms]) => `${a} ${lasting(ms)}`).join(", ")}`);

    if (this.away !== null) out.push(`no mouse or keyboard for ${lasting(now - this.away)}`);
    else {
      const gone = this.aways.filter(a => a.to > since).pop();
      if (gone) out.push(`away for ${lasting(gone.to - gone.from)}, back ${lasting(now - gone.to)} ago`);
      else if (this.idleMs === null) out.push("whether they are away is not known here");
    }

    const commands = [...this.commands.values()].filter(c => !c.over || c.to > since).slice(-8);
    if (commands.length) out.push(`in a terminal: ${commands.map(c => (c.over ? `${c.what} (ended ${lasting(now - c.to)} ago)` : `${c.what} (running for ${lasting(now - c.from)})`)).join(", ")}`);
    return `Activity: ${out.join("; ")}.`.slice(0, 1200);
  }
}
const called = (app: string, title: string) => (title && title !== app ? `${app} ("${title}")` : app);
