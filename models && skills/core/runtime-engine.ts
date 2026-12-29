/**
 * A small Bun engine of its own for the runtime commands (runtime-commands.ts): load a program into memory, convert
 * TypeScript to bytecode, hold and free memory, find modules. It is a separate process (runtime-engine-host.ts), so what
 * it holds is given back when it stops and a crash in it never reaches the chat or Kimi. It starts at the first command
 * that needs it, stops after ten quiet minutes, and never runs the code it is given.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const CALL_MS = 60_000;
const IDLE_MS = 10 * 60_000;

let bunPath: string | null | undefined;
/** Bun: the one running this, then PATH, then its own install folder. */
function findBun(): string | null {
  if (bunPath !== undefined) return bunPath;
  if (process.versions.bun) return (bunPath = process.execPath);
  const name = process.platform === "win32" ? "bun.exe" : "bun";
  const places = ["bun", path.join(process.env.BUN_INSTALL || path.join(homedir(), ".bun"), "bin", name)];
  return (bunPath = places.find((p) => spawnSync(p, ["--version"], { stdio: "ignore", windowsHide: true }).status === 0) ?? null);
}

interface Waiting { resolve(v: any): void; reject(e: Error): void; timer: NodeJS.Timeout }

export class RuntimeEngine {
  private child: ChildProcess | null = null;
  private waiting = new Map<number, Waiting>();
  private nextId = 1;
  private idle: NodeJS.Timeout | null = null;
  /** How long the last start took, until its first answer. */
  startMs = 0;

  constructor(private readonly opts: { bun?: string | null; idleMs?: number; callMs?: number } = {}) {}

  get running(): boolean { return this.child !== null; }

  private launch(): ChildProcess {
    const bun = this.opts.bun === undefined ? findBun() : this.opts.bun;
    if (!bun) throw new Error("Bun was not found on this computer, and the engine runs in it.");
    const here = path.dirname(fileURLToPath(import.meta.url));
    const host = ["runtime-engine-host.js", "runtime-engine-host.ts"].map((f) => path.join(here, f)).find((f) => existsSync(f));
    if (!host) throw new Error("The engine's own program file is missing; build NeuroClaw again.");
    // In the temp folder and with a bare environment: no project settings, .env file or secret reaches it, and it may not install packages.
    const env = Object.fromEntries(["PATH", "HOME", "TMPDIR", "LANG", "SystemRoot", "TEMP"].flatMap((k) => (process.env[k] ? [[k, process.env[k]]] : [])));
    const child = spawn(bun, ["--smol", "--no-install", host], { cwd: tmpdir(), env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let errors = "";
    child.stderr!.on("data", (b: Buffer) => { errors = (errors + b.toString("utf8")).slice(-2000); });
    const gone = (why: string) => { if (this.child === child) this.drop(why); };
    child.on("error", (e) => gone(`The engine could not start: ${e.message}`));
    child.on("exit", (code, signal) => gone(`The engine stopped (${signal ?? `exit code ${code}`}).${errors.trim() ? ` ${errors.trim().split("\n").pop()}` : ""}`));
    child.stdin!.on("error", () => { /* the exit handler says it */ });
    createInterface({ input: child.stdout! }).on("line", (line) => {
      let m: { id: number; ok: boolean; value?: unknown; error?: string };
      try { m = JSON.parse(line); } catch { return; }
      const w = this.waiting.get(m.id);
      if (!w) return;
      this.waiting.delete(m.id);
      clearTimeout(w.timer);
      if (m.ok) w.resolve(m.value); else w.reject(new Error(m.error ?? "it failed"));
      this.rest();
    });
    return child;
  }

  /** Forget the engine; whoever is still waiting for it is told why. */
  private drop(why: string): void {
    this.child = null;
    if (this.idle) clearTimeout(this.idle);
    for (const w of this.waiting.values()) { clearTimeout(w.timer); w.reject(new Error(why)); }
    this.waiting.clear();
  }

  /** Between commands the engine does not keep NeuroClaw open; during one it does. */
  private hold(on: boolean): void {
    const c = this.child;
    if (!c) return;
    for (const x of [c, c.stdin, c.stdout, c.stderr] as Array<{ ref?(): void; unref?(): void } | null>) on ? x?.ref?.() : x?.unref?.();
  }

  private rest(): void {
    if (this.waiting.size) return;
    this.hold(false);
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => this.stop(), this.opts.idleMs ?? IDLE_MS);
    this.idle.unref();
  }

  /** Send one request, starting the engine when it is not running. */
  async call<T = any>(op: string, args: Record<string, unknown> = {}): Promise<T> {
    const fresh = !this.child;
    const t0 = performance.now();
    this.child ??= this.launch();
    if (this.idle) clearTimeout(this.idle);
    this.hold(true);
    const id = this.nextId++;
    const answer = new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => { this.waiting.delete(id); reject(new Error("The engine took too long and was stopped.")); this.stop(); }, this.opts.callMs ?? CALL_MS);
      this.waiting.set(id, { resolve, reject, timer });
    });
    this.child.stdin!.write(`${JSON.stringify({ id, op, args })}\n`);
    const value = await answer;
    if (fresh) this.startMs = performance.now() - t0;
    return value;
  }

  /** Stop it; everything it held is given back. True when one was running. */
  stop(): boolean {
    const c = this.child;
    if (!c) return false;
    this.drop("The engine was stopped.");
    c.kill("SIGKILL");
    return true;
  }
}

let shared: RuntimeEngine | null = null;
export const sharedRuntimeEngine = (): RuntimeEngine => (shared ??= new RuntimeEngine());
