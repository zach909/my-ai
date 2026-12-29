/**
 * The AI's own mouse and keyboard on the person's real desktop, beside the person's.
 *
 * Owner, 2026-12-25: "a multi-mouse plugin where it can control your mouse and your keyboard and on its own window";
 * 2026-12-26: "work on the mouse, multi-desktop, multi-keyboard plugin. No virtual desktop." So there is no second screen
 * anywhere in here: programs open on the desktop the person is looking at, and desktops are the real ones it has.
 *
 * Two ways to act, by what the desktop allows:
 *
 *   own-mouse   an X11 desktop can have two mice and two keyboards at once. The AI gets a pair of its own, with its own
 *               cursor (desktop/x11.ts); the person's cursor and keyboard are never moved or read.
 *   programs    a Wayland desktop allows no second mouse. There the AI asks the program itself to press a button or take
 *               text, over the accessibility bus (desktop/screen-words.ts). No cursor moves at all. Only things with words
 *               on them can be pressed, and there are no loose key presses.
 *
 * Its own window: the AI may click and type only in windows of programs it started here. Before every click and key the
 * window under its mouse is checked, so a window of the person's that covers it is not touched. The person can use the
 * AI's windows too.
 *
 * Off until switched on (the /screen page, or NEUROCLAW_AI_SECOND_MOUSE=1). Every action asks first (tool-safety.ts) and
 * needs its capability on the Access page (access-manager.ts).
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { configFile } from "../../interface/platform/app-paths.js";
import type { AccessManager } from "./access-manager.js";
import { sharedAccessManager } from "./access-settings.js";
import { pressItem, readScreenWords, writeItem, type ScreenItem, type ScreenWindow } from "./desktop/screen-words.js";
import { pickWorkspaces, type Workspace, type WorkspaceBackend } from "./desktop/workspaces.js";
import { X11 } from "./desktop/x11.js";

export class AiHandsError extends Error {}

const settingsFile = () => configFile("ai-mouse.json", process.env.NEUROCLAW_AI_MOUSE_FILE);

/** NEUROCLAW_AI_SECOND_MOUSE decides when it is set (1 on, 0 off); otherwise the switch on the /screen page does. */
export function aiHandsOn(env: NodeJS.ProcessEnv = process.env): boolean {
  const asked = (env.NEUROCLAW_AI_SECOND_MOUSE ?? "").trim();
  if (asked) return /^(1|on|true|yes)$/i.test(asked);
  try { return (JSON.parse(readFileSync(settingsFile().read, "utf8")) as { on?: unknown }).on === true; } catch { return false; }
}
export function setAiHands(on: boolean): void {
  const file = settingsFile().write;
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ on })}\n`, { mode: 0o600 });
}

/** The processes a program started here consists of: it was given a session of its own, and what it starts stays in it. */
export function processesOf(leaders: ReadonlySet<number>): Set<number> {
  const out = new Set<number>();
  if (!leaders.size) return out;
  for (const entry of readdirSync("/proc")) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const stat = readFileSync(`/proc/${entry}/stat`, "utf8");
      // pid (name) state ppid pgrp session ...; the name may hold spaces and brackets.
      if (leaders.has(Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[3]))) out.add(Number(entry));
    } catch { /* it ended while we looked */ }
  }
  return out;
}

export type Way = "own-mouse" | "programs" | "none";
/** What it takes to do everything here, on the Access page. */
export const HANDS_NEED = ["app.launch", "mouse.control", "keyboard.control", "screen.observe", "window.manage"] as const;
export interface AiHandsState { /** Not yet allowed on the Access page. */ missing: string[]; enabled: boolean; ready: boolean; way: Way; programs: string[]; mouse: { x: number; y: number } | null; desktops: { label: string; list: Workspace[]; why?: string } }
export interface AiLook { way: Way; mouse: { x: number; y: number } | null; windows: Array<{ title: string; x: number; y: number; width: number; height: number }>; items: ScreenItem[]; note?: string }
export type Spot = { x: number; y: number } | string;

const whyNone = (b: WorkspaceBackend) => (b as { reason?: string }).reason ?? b.label;
const MASTER = "NeuroClaw AI";
const NO_COVER = "That spot is not in a window the AI opened (or one of yours is in front of it), so nothing was sent.";

export class AiHands {
  private pair: { pointer: number; keyboard: number } | null = null;
  private programs: Array<{ name: string; child: ChildProcess }> = [];
  private desktops: Promise<WorkspaceBackend> | null = null;
  /** The text box pressed last, where typed text goes on Wayland. */
  private box: ScreenItem | null = null;
  private readonly onExit = () => this.programs.forEach(p => end(p.child));

  constructor(private readonly access: Pick<AccessManager, "require" | "allows">, private readonly env: NodeJS.ProcessEnv = process.env, private readonly findDesktops: () => Promise<WorkspaceBackend> = () => pickWorkspaces({ env })) {}

  way(): Way { return this.env.WAYLAND_DISPLAY ? "programs" : this.env.DISPLAY ? "own-mouse" : "none"; }
  private on<T>(fn: (x: X11) => Promise<T>): Promise<T> { return X11.with(fn, this.env.DISPLAY); }
  private alive() { return this.programs.filter(p => p.child.exitCode === null && p.child.signalCode === null); }
  /** Windows outlive the program that was started when it hands over to a child, so ended leaders still count. */
  private mine(): Set<number> { return processesOf(new Set(this.programs.map(p => p.child.pid!))); }

  private need(capability: Parameters<AccessManager["require"]>[0]): void {
    if (!aiHandsOn(this.env)) throw new AiHandsError("The AI's own mouse and keyboard are off. Switch them on on the Screens page.");
    this.access.require(capability);
    if (this.way() === "none") throw new AiHandsError("There is no desktop here to use.");
  }

  /** The AI's own mouse and keyboard, made on first use. */
  private async hands(x: X11): Promise<{ pointer: number; keyboard: number }> {
    const devices = await x.inputDevices();
    if (this.pair && devices.some(d => d.id === this.pair!.pointer && d.name.startsWith(MASTER))) return this.pair;
    // One that a NeuroClaw which crashed left behind is taken over rather than adding another cursor.
    const left = devices.find(d => d.use === 1 && d.name === `${MASTER} pointer`);
    this.pair = left ? { pointer: left.id, keyboard: left.attachment } : await x.addMaster(MASTER);
    process.once("exit", this.onExit);
    return this.pair;
  }

  async state(): Promise<AiHandsState> {
    const enabled = aiHandsOn(this.env), way = this.way();
    let mouse: { x: number; y: number } | null = null;
    if (this.pair && way === "own-mouse") mouse = await this.on(async x => { const p = await x.pointerOf(this.pair!.pointer); return { x: p.x, y: p.y }; }).catch(() => null);
    return { missing: HANDS_NEED.filter(c => !this.access.allows(c)), enabled, ready: enabled && way !== "none", way, programs: this.alive().map(p => p.name), mouse, desktops: await this.listDesktops() };
  }

  /** Close the programs it started and take its mouse and keyboard away. */
  async close(): Promise<void> {
    process.removeListener("exit", this.onExit);
    const pair = this.pair;
    const was = pair ? await this.on(x => this.theirFocus(x)).catch(() => null) : null;
    for (const p of this.programs) end(p.child);
    this.programs = [];
    this.box = null;
    this.pair = null;
    if (pair) await this.on(async x => { await x.removeMaster(pair.pointer); await this.putBack(x, was, 500); }).catch(() => undefined);
  }

  /** Start a program on the real desktop, as one of the AI's own. No shell: the name and its arguments, as given. */
  async launch(command: string, args: string[] = []): Promise<void> {
    this.need("app.launch");
    if (!command || command.startsWith("-") || /[\0\r\n]/.test(command)) throw new AiHandsError("Name a program to start.");
    // NeuroClaw's own settings, its password among them, are nobody else's business.
    const env = Object.fromEntries(Object.entries(this.env).filter(([k]) => !k.startsWith("NEUROCLAW_")));
    const before = await this.windows().then(w => w.length, () => 0);
    const was = this.way() === "own-mouse" ? await this.on(x => this.theirFocus(x)).catch(() => null) : null;
    const child = spawn(command, args, { env, cwd: os.homedir(), stdio: "ignore", detached: true });
    await new Promise<void>((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", e => reject(new AiHandsError(`"${command}" could not be started: ${(e as NodeJS.ErrnoException).code === "ENOENT" ? "there is no such program here" : e.message}.`)));
    });
    this.programs = [...this.programs.filter(p => this.alive().includes(p) || processesOf(new Set([p.child.pid!])).size > 0), { name: command, child }];
    for (let i = 0; i < 50; i++) {
      await new Promise(r => setTimeout(r, 100));
      if ((await this.windows().then(w => w.length, () => 0)) > before) {
        if (this.way() === "own-mouse") await this.on(async x => { const w = await this.xWindows(x); await this.toWindow(x, w[w.length - 1].id); await this.putBack(x, was, 500); });
        return;
      }
      if (child.exitCode) throw new AiHandsError(`"${command}" closed as it started (code ${child.exitCode}).`);
      if (child.exitCode === 0 && !processesOf(new Set([child.pid!])).size) throw new AiHandsError(`"${command}" was already open, so it opened in your copy of it. That window is yours, and the AI leaves it alone.`);
    }
    throw new AiHandsError(`"${command}" started, but no window of it showed up that the AI can use.`);
  }

  private async xWindows(x: X11): Promise<Array<{ id: number; title: string }>> {
    const pids = this.mine();
    return (await x.listWindows()).filter(w => pids.has(w.pid)).map(w => ({ id: parseInt(w.id, 16), title: w.title }));
  }
  private words(): Promise<ScreenWindow[]> { return readScreenWords({ pids: this.mine(), maxItems: 200 }); }

  private async windows(): Promise<AiLook["windows"]> {
    if (this.way() === "programs") return (await this.words()).map(w => ({ title: w.title, x: 0, y: 0, width: 0, height: 0 }));
    return this.on(async x => Promise.all((await this.xWindows(x)).map(async w => ({ title: w.title, ...await x.toRoot(w.id, 0, 0), ...await x.geometry(w.id).then(g => ({ width: g.width, height: g.height })) }))));
  }

  /** Put the AI's mouse in the middle of a window of its own. */
  private async toWindow(x: X11, id: number): Promise<void> {
    const { pointer } = await this.hands(x);
    const [at, g] = [await x.toRoot(id, 0, 0), await x.geometry(id)];
    await x.movePointerOnDevice(at.x + (g.width >> 1), at.y + (g.height >> 1), pointer);
  }

  /** What the AI's windows show, in words, with where each thing is on the screen. */
  async look(): Promise<AiLook> {
    this.need("screen.observe");
    const windows = await this.windows().catch(() => []);
    let items: ScreenItem[] = [], note: string | undefined;
    try {
      items = (await this.words()).flatMap(w => w.items);
      if (!items.length) note = windows.length ? "The programs do not say what they show, so only their titles are known." : "The AI has no window open. Start a program first.";
    } catch (e) { note = `The words cannot be read (${(e as Error).message}).`; }
    return { way: this.way(), mouse: (await this.state()).mouse, windows, items, ...(note ? { note } : {}) };
  }

  private async find(words: string): Promise<ScreenItem> {
    const items = await this.words().then(w => w.flatMap(v => v.items), e => { throw new AiHandsError(`The words in the AI's windows cannot be read (${(e as Error).message}).`); });
    const want = words.trim().toLowerCase();
    const found = items.find(i => i.text.toLowerCase() === want) ?? items.find(i => want && i.text.toLowerCase().includes(want));
    if (!found) throw new AiHandsError(`Nothing in the AI's windows says "${words}".`);
    return found;
  }

  private async point(at: Spot): Promise<{ x: number; y: number }> {
    if (typeof at !== "string") return at;
    const i = await this.find(at);
    if (i.width <= 0) throw new AiHandsError(`"${at}" is there, but the program does not say where.`);
    return { x: i.x + (i.width >> 1), y: i.y + (i.height >> 1) };
  }

  /** The AI's mouse, after checking that what is under it is a window of its own. */
  private async overMine(x: X11): Promise<number> {
    const { pointer } = await this.hands(x);
    const under = (await x.pointerOf(pointer)).window;
    const frames = await Promise.all((await this.xWindows(x)).map(w => x.frameOf(w.id)));
    if (!under || !frames.includes(under)) throw new AiHandsError(NO_COVER);
    return pointer;
  }
  private async isMine(x: X11, window: number): Promise<boolean> {
    const frame = await x.frameOf(window);
    return (await Promise.all((await this.xWindows(x)).map(w => x.frameOf(w.id)))).includes(frame);
  }
  private async isSomeones(x: X11, window: number): Promise<boolean> {
    const frame = await x.frameOf(window);
    return (await Promise.all((await x.listWindows()).map(w => x.frameOf(parseInt(w.id, 16))))).includes(frame);
  }
  /**
   * A window manager gives a clicked or new window the focus of the person's keyboard too, whoever's mouse it was, and then
   * what the person types lands in the AI's window; when that window goes, it leaves their keyboard with no window at all. So where their keyboard was is noted first (theirFocus) and put back
   * afterwards (putBack). Null when it was nowhere, or the person is using a window of the AI's themselves.
   */
  private async theirFocus(x: X11): Promise<{ keyboard: number; window: number } | null> {
    const keyboard = Math.min(...(await x.inputDevices()).filter(d => d.use === 2).map(d => d.id));
    const window = await x.keyboardFocus(keyboard);
    return window && !(await this.isMine(x, window)) ? { keyboard, window } : null;
  }
  private async putBack(x: X11, was: { keyboard: number; window: number } | null, waitMs: number): Promise<void> {
    if (!was) return;
    for (const until = Date.now() + waitMs; Date.now() < until; await new Promise(r => setTimeout(r, 20))) {
      try {
        const now = await x.keyboardFocus(was.keyboard);
        if (now === was.window || (now && !(await this.isMine(x, now)) && await this.isSomeones(x, now))) continue; // where it was, or the person moved it
        return await x.setKeyboardFocus(was.window, was.keyboard);
      } catch { return; } // their window closed meanwhile, so there is nothing to put back
    }
  }
  private async keepTheirFocus(x: X11, act: () => Promise<void>): Promise<void> {
    const was = await this.theirFocus(x);
    try { await act(); } finally { await this.putBack(x, was, 300); }
  }
  private mouseOnly(what: string): void {
    if (this.way() === "programs") throw new AiHandsError(`A Wayland desktop allows no second mouse, so ${what} is not possible here. "click WORDS" and "type" work.`);
  }

  async move(at: Spot): Promise<{ x: number; y: number }> {
    this.need("mouse.control");
    this.mouseOnly("moving one");
    const p = await this.point(at);
    await this.on(async x => x.movePointerOnDevice(p.x, p.y, (await this.hands(x)).pointer));
    return p;
  }

  async click(at: Spot, button = 1, times = 1): Promise<{ x: number; y: number } | string> {
    this.need("mouse.control");
    if (this.way() === "programs") {
      if (typeof at !== "string" || button !== 1) this.mouseOnly("clicking at a place on the screen");
      const item = await this.find(at as string);
      await pressItem(item);
      this.box = item.editable ? item : null;
      return item.text;
    }
    const p = await this.point(at);
    await this.on(async x => {
      await x.movePointerOnDevice(p.x, p.y, (await this.hands(x)).pointer);
      const pointer = await this.overMine(x);
      await this.keepTheirFocus(x, async () => { for (let i = 0; i < Math.min(3, Math.max(1, times)); i++) await x.clickAtOnDevice(p.x, p.y, button, pointer); });
    });
    return p;
  }

  async drag(from: Spot, to: Spot): Promise<void> {
    this.need("mouse.control");
    this.mouseOnly("dragging");
    const [a, b] = [await this.point(from), await this.point(to)];
    await this.on(async x => {
      const { pointer } = await this.hands(x);
      await x.movePointerOnDevice(b.x, b.y, pointer);
      await this.overMine(x); // where it ends has to be the AI's as well
      await x.movePointerOnDevice(a.x, a.y, pointer);
      await this.overMine(x);
      await this.keepTheirFocus(x, async () => {
        await x.buttonOnDevice(1, true, pointer);
        try {
          for (let i = 1; i <= 10; i++) await x.movePointerOnDevice(Math.round(a.x + ((b.x - a.x) * i) / 10), Math.round(a.y + ((b.y - a.y) * i) / 10), pointer);
        } finally { await x.buttonOnDevice(1, false, pointer); }
      });
    });
  }

  async scroll(direction: "up" | "down", clicks = 3): Promise<void> {
    this.need("mouse.control");
    this.mouseOnly("scrolling");
    await this.on(async x => {
      const pointer = await this.overMine(x);
      const button = direction === "up" ? 4 : 5;
      for (let i = 0; i < Math.min(30, Math.max(1, clicks)); i++) { await x.buttonOnDevice(button, true, pointer); await x.buttonOnDevice(button, false, pointer); }
    });
  }

  async type(text: string): Promise<void> {
    this.need("keyboard.control");
    if (text.length > 5000) throw new AiHandsError("At most 5000 characters at a time.");
    if (this.way() === "programs") {
      const boxes = (await this.words()).flatMap(w => w.items).filter(i => i.editable);
      const box = boxes.find(b => this.box && b.ref?.join() === this.box.ref?.join()) ?? (boxes.length === 1 ? boxes[0] : null);
      if (!box) throw new AiHandsError(boxes.length ? "There is more than one place to write. Click the right one first." : "There is nowhere to write in the AI's windows.");
      await writeItem(box, text);
      return;
    }
    await this.on(async x => x.typeText(text, 2, await this.overMine(x)));
  }

  async press(keys: string): Promise<void> {
    this.need("keyboard.control");
    this.mouseOnly("pressing single keys");
    await this.on(async x => x.pressKeys(keys, await this.overMine(x)));
  }

  // ── desktops: the real ones only ────────────────────────────────────────

  private async realDesktops(): Promise<WorkspaceBackend> { return (this.desktops ??= this.findDesktops()); }

  async listDesktops(): Promise<AiHandsState["desktops"]> {
    const b = await this.realDesktops();
    if (b.kind === "none") { this.desktops = null; return { label: "none", list: [], why: whyNone(b) }; }
    try { return { label: b.label, list: await b.list() }; } catch (e) { return { label: b.label, list: [], why: (e as Error).message }; }
  }
  private async usable(): Promise<WorkspaceBackend> {
    this.need("window.manage");
    const b = await this.realDesktops();
    if (b.kind === "none") { this.desktops = null; throw new AiHandsError(`This desktop has no desktops NeuroClaw can use, and it does not make pretend ones. ${whyNone(b)}`); }
    return b;
  }
  /** Numbered from 1, as people count them. */
  private async indexOf(b: WorkspaceBackend, n: number): Promise<number> {
    const list = await b.list();
    const w = list[n - 1];
    if (!w) throw new AiHandsError(`There is no desktop ${n}. There are ${list.length}.`);
    return w.index;
  }
  async newDesktop(name = "AI"): Promise<number> {
    const b = await this.usable();
    const index = await b.add(name);
    return (await b.list()).findIndex(w => w.index === index) + 1;
  }
  async goToDesktop(n: number): Promise<void> { const b = await this.usable(); await b.switchTo(await this.indexOf(b, n)); }
  /** Send the AI's windows, and no others, to a desktop. */
  async sendToDesktop(n: number): Promise<number> {
    const b = await this.usable();
    this.mouseOnly("sending its windows to another desktop");
    const index = await this.indexOf(b, n);
    const windows = await this.on(x => this.xWindows(x));
    if (!windows.length) throw new AiHandsError("The AI has no window open.");
    await this.on(x => this.keepTheirFocus(x, async () => { for (const w of windows) await b.moveWindow(`0x${w.id.toString(16)}`, index); }));
    return windows.length;
  }
}

/** Ends a program this module started, with whatever it started itself. */
function end(child: ChildProcess): void {
  if (!child.pid) return;
  for (const pid of processesOf(new Set([child.pid]))) { try { process.kill(pid, "SIGTERM"); } catch { /* already gone */ } }
}

let shared: AiHands | null = null;
/** The one pair of hands of this app: the plugin drives it, the /screen page shows it. */
export const sharedAiHands = (): AiHands => (shared ??= new AiHands(sharedAccessManager()));
