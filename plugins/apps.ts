/**
 * Apps plugin: find, open, use and close the apps installed on this computer, by name.
 *
 * The desktop plugin already has the hands (windows, keys, clicks), but it takes a command and a window number. This one
 * takes "open Calculator": the names come from the same launcher files as the desktop's app menu
 * (models && skills/core/installed-apps.ts), and everything done to the screen still goes through DesktopControl, so the
 * Access page's switches and grants apply, and only apps the agent opened itself can be typed in, clicked on or closed.
 *
 * Off unless NEUROCLAW_APPS=on or Settings > Computer access > Apps plugin is on; while off it is not registered at all.
 * Looking (list, find, about, running) is answered at once. Whatever acts on an app waits for a yes each time
 * (RISKY_TOOLS in tool-safety.ts).
 */
import type { PluginDefinition } from "../plugin_manager/types.js";
import { ToolPlugin } from "../plugin_manager/sdk.js";
import { sharedAccessManager } from "../models && skills/core/access-settings.js";
import type { AccessManager, Capability } from "../models && skills/core/access-manager.js";
import { DesktopControl, agentAppOf, agentApps, type DesktopWindow } from "../models && skills/core/desktop-control.js";
import { agentPids } from "../models && skills/core/desktop/native.js";
import { AppError, commandFor, exactly, findApp, installedApps, openTarget, search, type InstalledApp } from "../models && skills/core/installed-apps.js";
import { isOwnerOrAdmin } from "../models && skills/core/user-context.js";

export const APPS_HELP = [
  "apps list                      every app installed here",
  "apps find WORDS                apps with these words in their name or description",
  "apps about APP                 what it is, and the extra actions it offers",
  "apps running                   the apps I opened that are still open, and their windows",
  "open APP                       open it",
  "open APP with FILE-OR-ADDRESS  open a file (its whole path) or a web address in it",
  "apps do APP: ACTION            one of its extra actions, for example: apps do Files: New Window",
  "apps type APP: TEXT            type into an app I opened; \\n presses Enter",
  "apps click APP X Y             click inside an app I opened, from its top left corner",
  "close APP                      close an app I opened, the way its close button does",
  "apps stop APP                  end an app I opened; unsaved work in it is lost",
].join("\n");

/** The longest request the approval list keeps whole (tool-safety.ts). A longer one would be approved cut short. */
const MAX_REQUEST = 600;
const LIST_SHOWN = 200;

interface Parsed { tool: string; args: Record<string, unknown>; acts: boolean }
type Asked = Parsed | { say: string } | null;

const sleep = (ms: number): Promise<void> => new Promise(done => setTimeout(done, ms));
const text = (v: unknown): string => String(v ?? "").trim();

export class AppsPlugin extends ToolPlugin {
  private made: DesktopControl | null;
  private readonly read: () => InstalledApp[];
  private cache: { at: number; apps: InstalledApp[] } | null = null;

  constructor(definition: PluginDefinition, private readonly deps: { access?: AccessManager; control?: DesktopControl; apps?: () => InstalledApp[] } = {}) {
    super(definition);
    this.made = deps.control ?? null;
    this.read = deps.apps ?? (() => installedApps());
    const app = "app";
    this.defineTool({ name: "list_apps", description: "Every app installed on this computer.", args: [], optionalArgs: ["words"], capability: "system.info", run: async a => this.listed(text(a.words)) });
    this.defineTool({ name: "about_app", description: "What an installed app is, and the extra actions it offers.", args: [app], capability: "system.info", run: async a => this.about(text(a.app)) });
    this.defineTool({ name: "running_apps", description: "The apps the agent opened that are still open, and their windows.", args: [], capability: "user.observe", run: async () => this.running() });
    this.defineTool({ name: "open_app", description: "Open an installed app by its name, with a file or web address if one is given.", args: [app], optionalArgs: ["target", "action"], capability: "app.launch", run: async a => this.open(text(a.app), text(a.target), text(a.action)) });
    this.defineTool({ name: "type_in_app", description: "Type text into an app the agent opened.", args: [app, "text"], capability: "keyboard.control", run: async a => this.type(text(a.app), String(a.text)) });
    this.defineTool({ name: "click_in_app", description: "Click inside an app the agent opened.", args: [app, "x", "y"], capability: "mouse.control", run: async a => this.click(text(a.app), Number(a.x), Number(a.y)) });
    this.defineTool({ name: "close_app", description: "Close an app the agent opened, as its close button would.", args: [app], capability: "window.manage", run: async a => this.close(text(a.app)) });
    this.defineTool({ name: "stop_app", description: "End an app the agent opened. Unsaved work in it is lost.", args: [app], capability: "process.manage", run: async a => this.stop(text(a.app)) });
  }

  private access(): AccessManager { return this.deps.access ?? sharedAccessManager(); }
  private get control(): DesktopControl { return (this.made ??= new DesktopControl(this.access())); }

  /** The installed apps, read again at most every 3 seconds: one message asks several times. */
  private apps(): InstalledApp[] {
    if (!this.cache || Date.now() - this.cache.at > 3000) this.cache = { at: Date.now(), apps: this.read() };
    return this.cache.apps;
  }

  // ── what each tool does ─────────────────────────────────────────────────

  private listed(words: string): string {
    this.access().require("system.info");
    const all = this.apps();
    const hit = words ? search(words, all) : all;
    if (!hit.length) return words ? `No installed app matches "${words}".` : "I found no apps in this computer's app menu.";
    const shown = hit.slice(0, LIST_SHOWN).map(a => `${a.name}${a.about ? `: ${a.about}` : ""}`);
    return [...shown, ...(hit.length > LIST_SHOWN ? [`... and ${hit.length - LIST_SHOWN} more. "apps find WORDS" narrows it down.`] : [])].join("\n");
  }

  private about(name: string): string {
    this.access().require("system.info");
    const a = findApp(name, this.apps());
    return [
      `${a.name}${a.about ? `: ${a.about}` : ""}`,
      a.terminal ? "It runs in a terminal, so I cannot open it as an app." : "",
      a.actions.length ? `Extra actions: ${a.actions.map(x => x.name).join(", ")}` : "It lists no extra actions.",
      `From ${a.file}`,
    ].filter(Boolean).join("\n");
  }

  /** Still-running apps the agent opened, newest first. */
  private opened(): Array<{ pid: number; id: string; name: string }> {
    for (const pid of agentApps.keys()) if (!agentPids.has(pid)) agentApps.delete(pid);
    return [...agentApps].map(([pid, a]) => ({ pid, ...a })).reverse();
  }

  private async windows(): Promise<Array<DesktopWindow & { app: number }>> {
    return (await this.control.listWindows()).flatMap(w => { const app = agentAppOf(w); return app === null ? [] : [{ ...w, app }]; });
  }

  private async running(): Promise<string> {
    const open = this.opened();
    if (!open.length) return "None of the apps I opened are still open.";
    let windows: Awaited<ReturnType<AppsPlugin["windows"]>> = [], why = "";
    try { windows = await this.windows(); } catch (e) { why = `\nI cannot see their windows: ${(e as Error).message}`; }
    return open.map(o => {
      const own = windows.filter(w => w.app === o.pid);
      return `${o.name}${own.length ? `: ${own.map(w => `"${w.title}" (window ${w.id})`).join(", ")}` : ""}`;
    }).join("\n") + why;
  }

  private async open(name: string, target: string, action: string): Promise<string> {
    const app = findApp(name, this.apps());
    if (app.terminal) throw new AppError(`${app.name} runs in a terminal, so it cannot be opened as an app.`);
    const extra = action ? app.actions.find(a => a.name.toLowerCase() === action.toLowerCase()) : undefined;
    if (action && !extra) throw new AppError(`${app.name} has no action "${action}". ${app.actions.length ? `It has: ${app.actions.map(a => a.name).join(", ")}.` : "It lists none."}`);
    const { command, args } = commandFor(app, extra?.exec, target ? openTarget(target) : undefined);
    const { pid } = await this.control.launchAgentWindow(command, args);
    if (pid) agentApps.set(pid, { id: app.id, name: app.name });
    const did = `Opened ${app.name}${extra ? ` (${extra.name})` : ""}${target ? ` with ${target}` : ""}.`;
    // One that ends at once either failed or passed the request to a copy that was already open. Which, it does not say.
    await sleep(700);
    if (pid && !agentPids.has(pid)) {
      agentApps.delete(pid);
      return `I started ${app.name}, and that program ended right away. Either it was already open and showed you a window there, which is yours and I cannot use, or it could not start.`;
    }
    return did;
  }

  private openedApp(name: string): { pid: number; id: string; name: string } {
    const open = this.opened();
    const wanted = new Set(exactly(name, this.apps()).map(a => a.id));
    const hits = open.filter(o => wanted.has(o.id) || o.name.toLowerCase() === name.toLowerCase());
    if (!hits.length) throw new AppError(`I have no ${name} open that I opened myself, and I do not touch your windows.${open.length ? ` I opened: ${[...new Set(open.map(o => o.name))].join(", ")}.` : ""}`);
    return hits[0];
  }

  private async windowOf(name: string): Promise<{ app: { pid: number; name: string }; window: DesktopWindow }> {
    const app = this.openedApp(name);
    const own = (await this.windows()).filter(w => w.app === app.pid);
    if (!own.length) throw new AppError(`I cannot see a window of ${app.name}. It may still be starting, or it may draw straight to Wayland, where one program cannot see another's windows.`);
    if (own.length > 1) throw new AppError(`${app.name} has ${own.length} windows: ${own.map(w => `"${w.title}" (${w.id})`).join(", ")}. Use the desktop plugin with the one you mean, for example: desktop type ${own[0].id} hello`);
    return { app, window: own[0] };
  }

  private async type(name: string, what: string): Promise<string> {
    const { app, window } = await this.windowOf(name);
    await this.control.typeInto(window.id, what);
    return `Typed ${what.length} characters into ${app.name}.`;
  }

  private async click(name: string, x: number, y: number): Promise<string> {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new AppError("Say where: two numbers, from the window's top left corner.");
    const { app, window } = await this.windowOf(name);
    await this.control.clickIn(window.id, x, y);
    return `Clicked ${app.name} at ${x}, ${y}.`;
  }

  private async close(name: string): Promise<string> {
    const app = this.openedApp(name);
    const own = (await this.windows()).filter(w => w.app === app.pid);
    if (!own.length) throw new AppError(`I cannot see a window of ${app.name} to close. "apps stop ${app.name}" ends it, and unsaved work in it is lost.`);
    for (const w of own) await this.control.closeWindow(w.id);
    for (let i = 0; i < 20 && agentPids.has(app.pid); i++) await sleep(100);
    return agentPids.has(app.pid) ? `I asked ${app.name} to close and it is still open. It may be asking you whether to save.` : `Closed ${app.name}.`;
  }

  private async stop(name: string): Promise<string> {
    this.access().require("process.manage");
    const app = this.openedApp(name);
    // Its whole group: the pid is the group's leader, because it was started detached.
    process.kill(-app.pid, "SIGTERM");
    for (let i = 0; i < 30 && agentPids.has(app.pid); i++) await sleep(100);
    return agentPids.has(app.pid) ? `I told ${app.name} to end and it has not yet.` : `Ended ${app.name}.`;
  }

  // ── from a chat message ─────────────────────────────────────────────────

  /**
   * What a message asks for, or null when it is not for this plugin. Something that acts is only returned as acting when
   * its app is known and the Access page allows it, so nobody is asked to approve something that could not happen. Plain "open X" and "close X" are
   * only taken when X is exactly an app's name: "open the garage door" and "open notes.txt" are someone else's.
   */
  private parse(message: unknown): Asked {
    const input = text(message);
    if (!input || input.length > MAX_REQUEST) return null;
    const own = input.match(/^apps?\b\s*:?\s*([\s\S]*)$/i);
    const body = own ? own[1].trim() : input.replace(/^(?:please|can you|could you)\s+/i, "").replace(/[\s?.!]+$/, "");
    if (own) {
      if (!body || /^help$/i.test(body)) return { say: APPS_HELP };
      if (/^list$/i.test(body)) return { tool: "list_apps", args: {}, acts: false };
      if (/^(?:running|opened)$/i.test(body)) return { tool: "running_apps", args: {}, acts: false };
    } else if (/^(?:list|show)(?: me)?(?: all)?(?: the| my)? (?:installed )?apps$|^what apps (?:do i have|are installed)$/i.test(body)) {
      return { tool: "list_apps", args: {}, acts: false };
    }
    let m: RegExpMatchArray | null;
    const acting = (tool: string, name: string, args: Record<string, unknown> = {}): Asked => {
      if (!own && !exactly(name, this.apps()).length) return null;
      try { findApp(name, this.apps()); } catch (e) { return { say: (e as Error).message }; }
      const needs = this.getTool(tool)!.capability as Capability;
      try { this.access().require(needs); } catch (e) { return { say: `${(e as Error).message} You can change that in Settings > Computer access.` }; }
      return { tool, args: { app: name, ...args }, acts: true };
    };
    if ((m = body.match(/^(?:open|launch)\s+(?:up\s+)?(?:the\s+)?([\s\S]+)$/i))) {
      const whole = m[1].trim(), named = (s: string): string => (exactly(s, this.apps()).length ? s : s.replace(/\s+app$/i, ""));
      const w = whole.match(/^([\s\S]+?)\s+with\s+([\s\S]+)$/i);
      // An app may have "with" in its own name, so the whole of it is tried first.
      return w && !exactly(whole, this.apps()).length ? acting("open_app", named(w[1].trim()), { target: w[2].trim() }) : acting("open_app", named(whole));
    }
    if ((m = body.match(/^close\s+(?:the\s+)?([\s\S]+)$/i))) return acting("close_app", m[1].trim());
    if (!own) return null;
    if ((m = body.match(/^find\s+([\s\S]+)$/i))) return { tool: "list_apps", args: { words: m[1].trim() }, acts: false };
    if ((m = body.match(/^about\s+([\s\S]+)$/i))) return { tool: "about_app", args: { app: m[1].trim() }, acts: false };
    if ((m = body.match(/^do\s+([^:]+):\s*([\s\S]+)$/i))) return acting("open_app", m[1].trim(), { action: m[2].trim() });
    if ((m = body.match(/^type\s+([^:]+):\s?([\s\S]+)$/i))) return acting("type_in_app", m[1].trim(), { text: m[2].replace(/\\n/g, "\n") });
    if ((m = body.match(/^click\s+([\s\S]+?)\s+(\d{1,5})[\s,]+(\d{1,5})$/i))) return acting("click_in_app", m[1].trim(), { x: Number(m[2]), y: Number(m[3]) });
    if ((m = body.match(/^stop\s+([\s\S]+)$/i))) return acting("stop_app", m[1].trim());
    return null;
  }

  describeCapabilities() {
    return {
      commands: ["apps", "app", "open", "launch", "close", "list apps", "show apps", "what apps"],
      verbs: ["open", "launch", "close"], nouns: ["app", "apps", "application", "program"],
    };
  }

  override wouldAct(message: unknown): boolean {
    const p = this.parse(message);
    return p !== null && "acts" in p && p.acts;
  }

  override async onMessage(message: unknown): Promise<unknown> {
    const p = this.parse(message);
    if (!p) return null;
    if (!isOwnerOrAdmin()) return "Only the admin can use the apps on this computer.";
    if ("say" in p) return p.say;
    const event = await this.callTool(p.tool, p.args, "message");
    return event.ok ? event.result : event.error;
  }
}
