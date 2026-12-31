/**
 * The open brain: an open-weights language model that writes NeuroClaw's chat
 * replies, run entirely by this repository's own code on this computer.
 *
 * The owner asked for it on 2026-12-05 ("replace the agent with an open source
 * model ... use the weights ... in my framework"), after it was clear the
 * mesh alone will not hold a useful conversation. The mesh, memory, curiosity,
 * the researcher and everything else keep running around it exactly as
 * before (llm.js still runs THORNS, the UnifiedBrain forward pass, RLM and
 * self-extension memory on every message); only the words of the reply come
 * from here instead of the Zip Loop's output folder.
 *
 * What is third-party: the model's WEIGHTS (numbers, Apache-2.0, published by
 * the Qwen team). What is not: every line that reads, converts and runs them
 * (gguf.ts, text-weights.ts, tokenizer.ts, kernel.ts, pool.ts, model.ts).
 * Nothing is installed; no model runner is used.
 *
 * Getting the weights: the first time chat needs them (or `node scripts/open-model.mjs fetch`),
 * the model file is downloaded from Hugging Face over HTTPS with the runtime's
 * own fetch(), converted into text files (text-weights.ts) under
 * ~/.neuroclaw/open-models/<id>/, and the download is deleted. Nothing goes in
 * git. No browser is opened at any point. Until the weights are ready, chat
 * answers the way it always did.
 *
 * Settings (environment):
 *   NEUROCLAW_OPEN_MODEL           off (default: only NeuroClaw's own network answers; Settings > General > AI model changes it) | kimi-best (the best Kimi this computer holds, got from GitHub) | moonlight | kimi-linear | qwen3-0.6b | qwen3-1.7b | a model folder path
 *   NEUROCLAW_OPEN_MODEL_DOWNLOAD  0 = never download by itself (use the fetch command)
 *   NEUROCLAW_HARDWARE             cpu=,gpu=,ram=,native=: what of this computer the AI uses, in one place (../hardware-flags.ts)
 *   NEUROCLAW_OPEN_MODEL_THREADS   CPU threads for the math (default: cores, at most 8)
 *   NEUROCLAW_REPLY_TIMEOUT_MS     longest a reply may take, counted from when the person asked (default 5 minutes)
 *   NEUROCLAW_MODEL_STORE          auto | ssd | ram: where the model is downloaded to (Settings > AI model)
 *   NEUROCLAW_OPEN_MODEL_CONTEXT   pieces of conversation kept (default 4096)
 */
import { readAiSkills } from "../ai-skills.js";
import { connectedAiSkills, type ConnectResult } from "./ai-connect.js";
import { currentAi, limitLeftMs, outsideLimit, personWaitedMs, personWaiting, stopSignal, turnLimit, type TurnLimit } from "../ai-lane.js";
import { configFile } from "../../../interface/platform/app-paths.js";
import { modelThreads } from "../hardware-flags.js";
import { MAX_BATCH } from "./batch-decode.js";
import { RAM_DISK, inRam } from "./island-loader.js";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, createWriteStream, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { isModelFolder } from "./text-weights.js";
import type { ChatTurn, ToolCall } from "./chat-format.js";
import { SAY } from "./command-io.js";
import { drawOutOn } from "./draw-out.js";
import { CODE_FILE, currentTurn } from "../bun-loop.js";
import { onlyBunLoop } from "../runtime.js";
import { sharedBunCommands } from "../bun-commands.js";
import type { LoopBrain, LoopView } from "../command-loop.js";
import { researchSkillOn } from "./research-skill.js";
import { memorySkillOn } from "./memory-skill.js";

export interface CatalogEntry {
  id: string;
  title: string;
  url: string;
  bytes: number;
  licence: string;
  about: string;
}

/** Models this runner is known to run correctly, smallest first. */
export const CATALOG: CatalogEntry[] = [
  {
    id: "qwen3-0.6b",
    title: "Qwen3 0.6B",
    url: "https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q8_0.gguf",
    bytes: 639446688,
    licence: "Apache-2.0",
    about: "600M weights. About 0.9 GB of text weights, ~0.7 GB of memory. Fast on any recent CPU.",
  },
  {
    id: "qwen3-1.7b",
    title: "Qwen3 1.7B",
    url: "https://huggingface.co/Qwen/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q8_0.gguf",
    bytes: 1834426016,
    licence: "Apache-2.0",
    about: "1.7B weights. Noticeably smarter, about 3x slower; ~2 GB of memory.",
  },
];

/** Qwen: only when asked for by name (NEUROCLAW_OPEN_MODEL=qwen3-0.6b). Kimi is the AI (Zach, Dec 12). */
export const DEFAULT_MODEL = "qwen3-0.6b";
/**
 * The default with nothing configured and no Kimi got yet: the best Kimi this
 * computer holds (kimi-get.ts getBestKimi: Kimi Linear when the disk holds it,
 * else Moonlight), got from this repo's GitHub releases on install or first start.
 */
export const KIMI_BEST = "kimi-best";

function dataRoot(): string {
  return process.env.CORONA_DATA_DIR ? path.resolve(process.env.CORONA_DATA_DIR) : path.join(homedir(), ".neuroclaw");
}

/** The folder on the SSD where models live unless the person chose memory. */
function diskRoot(): string {
  return path.join(dataRoot(), "open-models");
}

/**
 * Where the open model is downloaded to (Zach, Dec 22: "I want an option to [download] into RAM, no SSD", "if you don't have
 * a big space, you just download it from the cloud and then run it and then next time" again). Settings > AI model,
 * or NEUROCLAW_MODEL_STORE:
 *   auto (default)  the SSD; when it has no room for the model, memory
 *   ssd             the SSD only
 *   ram             memory only: nothing of the model is written to the SSD
 * A model in memory is thrown away when the app closes and downloaded again next time. It has to fit beside the
 * running model; when it does not, the download is refused with the reason (kimi-get.ts).
 */
export type ModelStore = "auto" | "ssd" | "ram";
export function modelStore(env: NodeJS.ProcessEnv = process.env): ModelStore {
  const known = (v: unknown): v is ModelStore => v === "ram" || v === "ssd" || v === "auto";
  const v = (env.NEUROCLAW_MODEL_STORE ?? "").trim().toLowerCase();
  if (known(v)) return v;
  try {
    const s = JSON.parse(readFileSync(configFile("settings.json").read, "utf8")) as { model?: { store?: unknown } };
    return known(s.model?.store) ? s.model.store : "auto";
  } catch { return "auto"; }
}

/** The models folder in memory (one per user). */
export function ramRoot(): string {
  return path.join(RAM_DISK, `neuroclaw-${process.getuid?.() ?? 0}`, "open-models");
}

export function modelsRoot(): string {
  return modelStore() === "ram" ? ramRoot() : diskRoot();
}

/** Kimi K3.1 Pro, written by `node scripts/open-model.mjs kimi` (kimi-convert.ts). */
export const KIMI_ID = "kimi-k3.1-pro";
/**
 * True once model.ts runs Kimi K3.1's own layers (KDA, MLA, latent experts).
 * Until then a downloaded Kimi is chosen but the small model answers.
 */
export const KIMI_RUNS = false;

/**
 * The small Kimi (Moonlight 16B-A3B, Moonshot AI, MIT): got with
 * `node scripts/open-model.mjs get` from this repo's GitHub release
 * (kimi-get.ts) and run by kimi-model.ts. Once it is here it is the AI.
 */
export const SMALL_KIMI = "moonlight-16b";

export function smallKimiDir(): string {
  return path.join(modelsRoot(), SMALL_KIMI);
}

export function smallKimiReady(): boolean {
  return existsSync(path.join(smallKimiDir(), "CONVERTED.txt"));
}

/** Kimi Linear 48B-A3B (Moonshot AI, MIT), the best Kimi `get` fetches when the disk holds it. */
export const KIMI_LINEAR = "kimi-linear-48b";

export function kimiLinearDir(): string {
  return path.join(modelsRoot(), KIMI_LINEAR);
}

export function kimiLinearReady(): boolean {
  return existsSync(path.join(kimiLinearDir(), "CONVERTED.txt"));
}

export function kimiDir(): string {
  return path.join(modelsRoot(), KIMI_ID);
}

/** Kimi's weights are all downloaded and written as text. */
export function kimiDownloaded(): boolean {
  return existsSync(path.join(kimiDir(), "CONVERTED.txt"));
}

/**
 * Who answers when NEUROCLAW_OPEN_MODEL says nothing (Zach, Dec 27: "Use only your own network", so no tokens anywhere):
 * NeuroClaw's own network, unless Kimi was chosen in Settings > General > AI model.
 */
export function chosenBrain(): "own" | "kimi" {
  try {
    const s = JSON.parse(readFileSync(configFile("settings.json").read, "utf8")) as { model?: { brain?: unknown } };
    return s.model?.brain === "kimi" ? "kimi" : "own";
  } catch { return "own"; }
}

/** The configured open model: null when only NeuroClaw's own network answers (the default). */
export function chosenModel(): { id: string; dir: string; entry: CatalogEntry | null } | null {
  const raw = (process.env.NEUROCLAW_OPEN_MODEL ?? (chosenBrain() === "own" ? "off" : kimiDownloaded() && KIMI_RUNS ? KIMI_ID : KIMI_BEST)).trim();
  if (/^(off|0|false|no|none|mesh)$/i.test(raw)) return null;
  if (/^kimi-?best$/i.test(raw) || raw === "") return bestKimiChoice();
  if (/^(moonlight|small-?kimi)/i.test(raw)) return { id: SMALL_KIMI, dir: smallKimiDir(), entry: null };
  if (/^kimi-?linear/i.test(raw)) return { id: KIMI_LINEAR, dir: kimiLinearDir(), entry: null };
  if (/^kimi/i.test(raw)) return { id: KIMI_ID, dir: kimiDir(), entry: null };
  const entry = CATALOG.find((e) => e.id === raw.toLowerCase()) ?? null;
  if (entry) return { id: entry.id, dir: path.join(modelsRoot(), entry.id), entry };
  if (raw.includes("/") || raw.includes("\\")) return { id: path.basename(raw), dir: path.resolve(raw), entry: null };
  return bestKimiChoice();
}

/** The best Kimi already here, else "get the best Kimi" (resolved in prepare). */
function bestKimiChoice(): { id: string; dir: string; entry: CatalogEntry | null } {
  if (kimiLinearReady()) return { id: KIMI_LINEAR, dir: kimiLinearDir(), entry: null };
  if (smallKimiReady()) return { id: SMALL_KIMI, dir: smallKimiDir(), entry: null };
  return { id: KIMI_BEST, dir: modelsRoot(), entry: null };
}

export type BrainState = "off" | "missing" | "downloading" | "converting" | "loading" | "ready" | "failed";

export interface BrainStatus {
  state: BrainState;
  model: string | null;
  detail: string;
  progress?: number;
  info?: Record<string, unknown>;
}

function workerFile(name: string): string {
  for (const ext of [".js", ".ts"]) {
    const p = fileURLToPath(new URL(`./${name}${ext}`, import.meta.url));
    if (existsSync(p)) return p;
  }
  throw new Error(`${name} is missing`);
}

/** Download `url` to `dest`, resuming a partial file. Reports progress 0..1. */
export async function download(url: string, dest: string, expectBytes: number, onProgress: (p: number) => void = () => {}): Promise<void> {
  mkdirSync(path.dirname(dest), { recursive: true });
  const part = `${dest}.download`;
  let have = existsSync(part) ? statSync(part).size : 0;
  if (have >= expectBytes) have = 0;
  // A connection that stops sending without closing is dropped after NEUROCLAW_DOWNLOAD_STALL_MS (default 60 s) with no
  // data; what arrived is kept, so the next try carries on from there. It used to wait for ever.
  const stallMs = Number(process.env.NEUROCLAW_DOWNLOAD_STALL_MS) >= 1000 ? Number(process.env.NEUROCLAW_DOWNLOAD_STALL_MS) : 60_000;
  const ac = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const poke = () => { if (timer) clearTimeout(timer); timer = setTimeout(() => ac.abort(new Error(`download stalled: no data for ${Math.round(stallMs / 1000)} s`)), stallMs); (timer as { unref?: () => void }).unref?.(); };
  poke();
  const res = await fetch(url, { headers: have > 0 ? { Range: `bytes=${have}-` } : {}, redirect: "follow", signal: ac.signal });
  if (!res.ok || !res.body) { if (timer) clearTimeout(timer); throw new Error(`download failed: HTTP ${res.status}`); }
  if (have > 0 && res.status !== 206) have = 0; // server ignored the range: start over
  const out = createWriteStream(part, { flags: have > 0 ? "a" : "w" });
  let got = have;
  let lastReport = 0;
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      poke();
      if (!out.write(chunk)) await new Promise((r) => out.once("drain", r));
      got += chunk.length;
      if (got - lastReport > 8 << 20) { lastReport = got; onProgress(got / expectBytes); }
    }
  } finally {
    if (timer) clearTimeout(timer);
    await new Promise<void>((r) => out.end(() => r()));
  }
  const size = statSync(part).size;
  if (size !== expectBytes) throw new Error(`download incomplete: ${size} of ${expectBytes} bytes`);
  renameSync(part, dest);
  onProgress(1);
}

/**
 * Several AIs at once (Zach, Dec 18): with NEUROCLAW_PARALLEL_AI=on, replies
 * asked for at the same time (a hive's agents thinking together) are written
 * together in one batch on the one loaded model (batch-decode.ts), sharing
 * each pass over the weights, instead of one after another. Off by default.
 */
export function parallelAiOn(): boolean {
  return /^(on|1|true|yes)$/i.test(process.env.NEUROCLAW_PARALLEL_AI ?? "");
}

/**
 * How long a hive agent's request waits for the other agents' requests to
 * arrive before the batch starts (ms). Ordinary chat turns never wait.
 */
function gatherMs(): number {
  const v = Number(process.env.NEUROCLAW_PARALLEL_AI_WAIT_MS);
  return Number.isFinite(v) && v >= 0 ? v : 40;
}

/**
 * The longest one reply may take, in ms, when the caller gives no deadline of its own: NEUROCLAW_REPLY_TIMEOUT_MS,
 * default 5 minutes, 0 = no limit. A reply cut off here keeps what it wrote (stoppedBy "stopped"). Before this a
 * reply had only its piece limit, and on a slow CPU that could be hours.
 */
export function replyTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.NEUROCLAW_REPLY_TIMEOUT_MS;
  const n = Number(raw);
  if (raw !== undefined && raw !== "" && Number.isFinite(n) && n >= 0) return n;
  return 5 * 60_000;
}
/** What the rest of a turn (the mesh before the reply, saving after it) is given out of the reply's time. */
const TURN_REST_MS = 15_000;
/**
 * The time left for the reply a person is waiting for: the limit counts from when they sent the message, so waiting
 * for the model to load and for other work is part of it. Undefined when nobody is waiting or there is no limit.
 */
export function personTimeLeft(): number | undefined {
  // The turn's own time limit ("Answer in") takes the place of the usual one.
  const left = limitLeftMs();
  if (personWaiting() && left !== Infinity) return Math.max(1, left);
  const all = replyTimeoutMs();
  if (!personWaiting() || !all) return undefined;
  return Math.max(1000, all - Math.min(TURN_REST_MS, all / 10) - personWaitedMs());
}
/** When a reply must be done by its turn's limit, which may have been moved since the caller read it; else by the caller's own. */
const limitOf = (timeLimitAt: number | null | undefined): number | null => {
  const turn = turnLimit();
  return turn ? turn.at : typeof timeLimitAt === "number" ? timeLimitAt : null;
};
const withDeadline = (deadlineMs: number | undefined): { deadline?: number } => {
  const ms = typeof deadlineMs === "number" ? deadlineMs : replyTimeoutMs();
  return ms > 0 ? { deadline: Date.now() + ms } : {};
};

type ChatOptions = {
  /** The commands the reply may use besides say() (command-io.ts; not with NEUROCLAW_COMMAND_IO=off). */
  commands?: string[];
  paceMs?: number | null; timeLimitAt?: number | null; maxTokens?: number; temperature?: number; topP?: number; topK?: number; deadlineMs?: number; seed?: number; think?: boolean; incognito?: boolean;
  /** What the person wrote, without anything the app put around it: the memory skill looks for its topic. Only their own chat has it. */
  asked?: string;
  onText?: (t: string) => void;
  /** What the repo's own AIs say about this message (core/ai-skills.ts), by name, for the ones connected to Kimi. Those that can read the message fill in by themselves. */
  answers?: Record<string, number[]> };

/** One piece of work for the model's thread (OpenBrain.enqueue). `stops`: it may be stopped and started again. */
interface Job {
  person: boolean; stops: boolean; once: boolean; follows: boolean; restarts: number; id: number; aside: boolean;
  start: (id: number) => Promise<unknown>; resolve: (v: unknown) => void; reject: (e: Error) => void;
}
/** How long background work waits after a person's reply for what follows on it. */
const AFTER_REPLY_MS = 1500;
/** How many times background work steps aside for a person before it is left to finish. */
const MAX_RESTARTS = 5;

/** One AI writing right now, for one thinking shape per AI. */
export interface AiActivity { ai: string; pieces: number; ms: number; together: number }

/**
 * One open model, in its own thread. Use `openBrain()` for the shared one.
 */
export class OpenBrain {
  /** Replies waiting to be written together (parallelAiOn). */
  private waiting: Array<{ turns: ChatTurn[]; options: ChatOptions; ai: string | null; signal?: AbortSignal; limitAt: number | null; resolve: (r: ChatResult) => void; reject: (e: Error) => void }> = [];
  private drainSet = false;
  /** Who is writing now, by request id. */
  private readonly writing = new Map<number, { ai: string; pieces: number; since: number; together: number }>();
  private worker: Worker | null = null;
  private readonly cancel = new Int32Array(new SharedArrayBuffer(4));
  /** The time limit of the reply being written (brain-worker.ts reads it before every piece): [request id, due at or 0]. */
  private readonly limit = new Float64Array(new SharedArrayBuffer(16));
  /** The turn that limit belongs to, so moving one moves the other. */
  private limitTurn: TurnLimit | undefined;
  private nextId = 1;
  private readonly pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; onText?: (t: string) => void }>();
  private status: BrainStatus;
  private preparing: Promise<boolean> | null = null;
  /** One reply at a time: the model has one cache and one set of threads. */
  private readonly jobs: Job[] = [];
  private running: Job | null = null;
  /** Until then no background work starts, so what follows on a person's reply can come first (enqueue). */
  private quietUntil = 0;
  private quietTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Work for the model's thread, one at a time. A person waiting for an answer goes first: ahead of everything
   * queued, and background work already running steps aside (it is told to stop, then starts again from its
   * beginning once no person is waiting, at most MAX_RESTARTS times so it does finish in the end; with `once` it is
   * simply over).
   * What follows on a reply (`follows`: the guess at the next message) needs the conversation the model holds right
   * after it. So it goes ahead of other background work, which is held back AFTER_REPLY_MS after a person's reply.
   */
  private enqueue<T>(start: (id: number) => Promise<T>, o: { stops?: boolean; background?: boolean; once?: boolean; follows?: boolean } = {}): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const job: Job = { person: !o.background && personWaiting(), stops: o.stops === true, once: o.once === true, follows: o.follows === true, restarts: 0, id: 0, aside: false, start: start as Job["start"], resolve: resolve as Job["resolve"], reject };
      this.jobs.push(job);
      const now = this.running;
      if (job.person && now && !now.person && now.stops && !now.aside && now.restarts < MAX_RESTARTS) {
        now.aside = true;
        Atomics.store(this.cancel, 0, now.id);
      }
      this.next();
    });
  }

  private next(): void {
    if (this.running || !this.jobs.length) return;
    let first = this.jobs.findIndex((j) => j.person);
    if (first < 0) first = this.jobs.findIndex((j) => j.follows);
    if (first < 0 && Date.now() < this.quietUntil) {
      this.quietTimer ??= setTimeout(() => { this.quietTimer = null; this.next(); }, this.quietUntil - Date.now() + 1);
      return;
    }
    const job = this.jobs.splice(Math.max(0, first), 1)[0];
    this.running = job;
    job.aside = false;
    job.id = this.nextId;
    const again = (): boolean => {
      if (!job.aside || job.once) return false;
      job.restarts++;
      this.jobs.unshift(job);
      return true;
    };
    let p: Promise<unknown>;
    try { p = job.start(job.id); } catch (err) { p = Promise.reject(err as Error); }
    p.then(
      // one that finished before it noticed it was told to stop is simply done
      (v) => { if ((v as { stoppedBy?: string } | null)?.stoppedBy !== "stopped" || !again()) job.resolve(v); },
      (err) => { if (!again()) job.reject(err as Error); },
    ).finally(() => {
      this.running = null;
      if (job.person) this.quietUntil = Date.now() + AFTER_REPLY_MS;
      this.next();
    });
  }

  private choice: ReturnType<typeof chosenModel>;
  /** Why the model answering is not the one chosen (Kimi chosen, but its layers do not run yet). */
  private readonly standIn: string | null = null;

  constructor(requested = chosenModel()) {
    let choice = requested;
    if (choice?.id === KIMI_ID && !KIMI_RUNS) {
      this.standIn = isModelFolder(choice.dir) || kimiDownloaded()
        ? "Kimi K3.1 Pro's weights are here, but its own layers are not written yet, so the best Kimi that runs answers for now"
        : "Kimi K3.1 Pro is chosen but not downloaded; the best Kimi that runs answers for now";
      choice = bestKimiChoice();
    }
    this.choice = choice;
    this.status = !choice
      ? { state: "off", model: null, detail: "only NeuroClaw's own network answers (Settings > General > AI model)" }
      : { state: "missing", model: choice.id, detail: isModelFolder(choice.dir) ? "weights on disk, not loaded yet" : "weights not downloaded yet" };
  }

  getStatus(): BrainStatus & { kimi: { downloaded: boolean; runs: boolean; note: string | null } } {
    return { ...this.status, kimi: { downloaded: kimiDownloaded(), runs: KIMI_RUNS, note: this.standIn } };
  }

  get ready(): boolean {
    return this.status.state === "ready";
  }

  private startWorker(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(workerFile("brain-worker"), { workerData: { cancel: this.cancel, limit: this.limit } });
    w.unref();
    w.on("message", (msg: { type: string; id?: number; text?: string; result?: unknown; info?: Record<string, unknown>; message?: string }) => {
      const p = msg.id !== undefined ? this.pending.get(msg.id) : undefined;
      if (msg.type === "text") p?.onText?.(msg.text!);
      else if (msg.type === "done") { this.pending.delete(msg.id!); p?.resolve(msg.result); }
      else if (msg.type === "loaded") { const q = this.pending.get(0); this.pending.delete(0); q?.resolve(msg.info); }
      else if (msg.type === "error") {
        const q = p ?? this.pending.get(0);
        this.pending.delete(msg.id ?? 0);
        q?.reject(new Error(msg.message));
      }
    });
    w.on("error", (err) => this.failAll(err as Error));
    w.on("exit", () => { this.worker = null; this.failAll(new Error("open model thread stopped")); });
    this.worker = w;
    return w;
  }

  private failAll(err: Error): void {
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
  }

  private call<T>(msg: Record<string, unknown>, onText?: (t: string) => void): Promise<T> {
    const w = this.startWorker();
    const id = msg.type === "load" ? 0 : this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onText });
      w.postMessage({ ...msg, id });
    });
  }

  /**
   * Make the model ready: download and convert it if needed (when allowed),
   * then load it. Safe to call many times; resolves false if it cannot be
   * made ready (the reason is in getStatus().detail).
   */
  prepare(opts: { allowDownload?: boolean; log?: (s: string) => void } = {}): Promise<boolean> {
    if (this.status.state === "ready") return Promise.resolve(true);
    if (this.preparing) return this.preparing;
    let choice = this.choice;
    if (!choice) return Promise.resolve(false);
    const log = opts.log ?? (() => {});
    this.preparing = (async () => {
      try {
        if (choice.id === KIMI_BEST) {
          const allow = opts.allowDownload ?? process.env.NEUROCLAW_OPEN_MODEL_DOWNLOAD !== "0";
          if (!allow) throw new Error("Kimi is not here yet (run: node scripts/open-model.mjs get)");
          this.status = { state: "downloading", model: choice.id, detail: "getting Kimi from GitHub" };
          const { getBestKimi } = await import("./kimi-get.js");
          const got = await getBestKimi(modelsRoot(), { ramRoot: modelStore() === "auto" ? ramRoot() : undefined, log: (s) => { this.status.detail = s; log(s); } });
          this.choice = choice = { id: got.model, dir: got.dir, entry: null };
        } else if (choice.id === SMALL_KIMI && !smallKimiReady()) {
          const allow = opts.allowDownload ?? process.env.NEUROCLAW_OPEN_MODEL_DOWNLOAD !== "0";
          if (!allow) throw new Error("the small Kimi is not here yet (run: node scripts/open-model.mjs get)");
          this.status = { state: "downloading", model: choice.id, detail: "getting the small Kimi from GitHub" };
          const { getSmallKimi } = await import("./kimi-get.js");
          await getSmallKimi({ out: choice.dir, log: (s) => { this.status.detail = s; log(s); } });
        } else if (choice.id === KIMI_LINEAR && !kimiLinearReady()) {
          throw new Error("Kimi Linear is not here yet (run: node scripts/open-model.mjs get)");
        } else if (!isModelFolder(choice.dir) && choice.id !== SMALL_KIMI && choice.id !== KIMI_LINEAR) {
          if (!choice.entry) throw new Error(`${choice.dir} is not a model folder`);
          const allow = opts.allowDownload ?? process.env.NEUROCLAW_OPEN_MODEL_DOWNLOAD !== "0";
          if (!allow) throw new Error(`weights not downloaded yet (run: node scripts/open-model.mjs fetch ${choice.id})`);
          const gguf = path.join(modelsRoot(), `${choice.id}.gguf`);
          if (!existsSync(gguf)) {
            this.status = { state: "downloading", model: choice.id, detail: `downloading ${choice.entry.title} (${Math.round(choice.entry.bytes / 1e6)} MB)`, progress: 0 };
            log(this.status.detail);
            await download(choice.entry.url, gguf, choice.entry.bytes, (p) => { this.status.progress = p; log(`downloaded ${(p * 100).toFixed(0)}%`); });
          }
          this.status = { state: "converting", model: choice.id, detail: "converting the weights to text" };
          log(this.status.detail);
          const source = [
            `model ${choice.entry.title}`,
            `from ${choice.entry.url}`,
            `licence ${choice.entry.licence} (weights by the Qwen team; converted to text by NeuroClaw)`,
            `converted ${new Date().toISOString()}`,
          ].join("\n");
          await this.call({ type: "convert", gguf, dir: choice.dir, source }, log);
          rmSync(gguf, { force: true });
        }
        if (inRam(choice.dir)) {
          // In memory only for this run: the memory is given back when the app closes.
          const dir = choice.dir;
          process.once("exit", () => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* the restart clears it */ } });
        }
        this.status = { state: "loading", model: choice.id, detail: "loading the weights" };
        log(this.status.detail);
        const threads = modelThreads();
        const maxContext = Number(process.env.NEUROCLAW_OPEN_MODEL_CONTEXT) || undefined;
        const info = await this.call<Record<string, unknown>>({ type: "load", dir: choice.dir, threads, maxContext });
        this.status = { state: "ready", model: choice.id, detail: "ready", info };
        log(`ready: ${JSON.stringify(info)}`);
        // What others taught Kimi on their computers (shared-learning.ts): each skill is checked here before use.
        if (process.env.NEUROCLAW_SHARED_SKILLS !== "off" && !choice.entry) {
          this.call<{ installed: number; refused: number }>({ type: "shared-receive", model: choice.id }, log)
            .then((r) => { if (r.installed) log(`shared skills: ${r.installed} installed, ${r.refused} left out`); })
            .catch((err) => log(`shared skills not received: ${err instanceof Error ? err.message : String(err)}`));
        }
        return true;
      } catch (err) {
        this.status = { state: "failed", model: choice.id, detail: err instanceof Error ? err.message : String(err) };
        log(`failed: ${this.status.detail}`);
        return false;
      } finally {
        this.preparing = null;
      }
    })();
    return this.preparing;
  }

  /** Wait while the model's weights are being read (not while it downloads), at most `ms`. True when it is ready. */
  async whenLoaded(ms: number): Promise<boolean> {
    if (this.ready || this.status.state !== "loading" || !this.preparing) return this.ready;
    let t: NodeJS.Timeout | undefined;
    await Promise.race([this.preparing, new Promise((r) => { t = setTimeout(r, ms); })]);
    clearTimeout(t);
    return this.ready;
  }

  /** A reply to the conversation. Throws if the model is not ready. */
  async chat(turns: ChatTurn[], options: ChatOptions = {}): Promise<ChatResult> {
    const mine = currentTurn(), person = personWaiting(), t0 = Date.now();
    const r = await this.withAnswers(turns, options);
    // Command code (command-io.ts): what the model wrote stays with the turn as it wrote it, and what it said is a
    // command like any other. The other commands are written down by the tool loop, which runs them.
    if (r.source !== undefined && mine && person) {
      mine.write(CODE_FILE, [mine.read(CODE_FILE), r.source].filter(Boolean).join("\n"));
      for (const c of r.calls ?? []) if (c.name === SAY) sharedBunCommands().record({ plugin: "kimi", command: SAY, input: c.arguments, output: (c.arguments as { text: string }).text, ms: Date.now() - t0 });
    }
    return r;
  }

  /** Writes the reply with what the repo's own connected AIs say about the message (core/ai-skills.ts). */
  private withAnswers(turns: ChatTurn[], options: ChatOptions): Promise<ChatResult> {
    // They speak to Kimi in numbers, not commands, so with only the Bun loop open they are not asked.
    const connected = !onlyBunLoop() && this.ready && this.choice ? connectedAiSkills(this.choice.dir) : [];
    const said = [...turns].reverse().find((t) => t.role === "user")?.content;
    if (!connected.length || !said) return this.write(turns, options);
    return readAiSkills(said, connected.filter((n) => !options.answers?.[n]))
      .then((read) => { const answers = { ...read, ...options.answers }; return this.write(turns, { ...options, answers: Object.keys(answers).length ? answers : undefined }); });
  }

  private write(turns: ChatTurn[], options: ChatOptions): Promise<ChatResult> {
    // A turn the person stopped (core/chat-stop.ts) asks nothing more of the model, and its half reply is not handed
    // on as if it were a whole one.
    const signal = stopSignal();
    if (!signal) return this.writeReply(turns, options);
    signal.throwIfAborted();
    return this.writeReply(turns, options, signal).then((r) => { signal.throwIfAborted(); return r; });
  }

  /** Once the person stops it, tell the worker to end reply `id` at its next piece. Returns what to call when it is over. */
  private stopWith(signal: AbortSignal | undefined, id: number): () => void {
    if (!signal) return () => undefined;
    let again: ReturnType<typeof setInterval> | undefined;
    const tell = () => { Atomics.store(this.cancel, 0, id); };
    // Said again until it is over: replies written together share the one place where a stop is written down.
    const stop = () => { tell(); again = setInterval(tell, 200); };
    if (signal.aborted) stop(); else signal.addEventListener("abort", stop, { once: true });
    return () => { signal.removeEventListener("abort", stop); clearInterval(again); };
  }

  private writeReply(turns: ChatTurn[], options: ChatOptions, signal?: AbortSignal): Promise<ChatResult> {
    if (!this.ready) return Promise.reject(new Error(`open model is not ready (${this.status.state}: ${this.status.detail})`));
    const ai = currentAi();
    if (parallelAiOn()) {
      return new Promise<ChatResult>((resolve, reject) => {
        this.waiting.push({ turns, options, ai, signal, limitAt: limitOf(options.timeLimitAt), resolve, reject });
        this.scheduleDrain(ai ? gatherMs() : 0);
      });
    }
    const { onText, deadlineMs: ownMs, timeLimitAt, ...rest } = options;
    const turn = turnLimit();
    // With a time limit on the turn, that is the limit of a reply that has none of its own.
    const deadlineMs = ownMs ?? (limitOf(timeLimitAt) === null ? undefined : 0);
    // The time a person's reply may take includes waiting its turn; background work is timed from when it starts.
    const due = personWaiting() ? withDeadline(deadlineMs) : null;
    const run = (id: number) => {
      signal?.throwIfAborted(); // stopped while it waited its turn
      const over = this.stopWith(signal, id);
      this.writing.set(id, { ai: ai ?? "chat", pieces: 0, since: Date.now(), together: 1 });
      // A person's reply may be given a time limit, also while it writes (setTimeLimit).
      const at = limitOf(timeLimitAt);
      if (personWaiting() || at !== null) { this.limit[1] = at ?? 0; this.limit[0] = id; this.limitTurn = turn; }
      return this.call<ChatResult>({
        type: "chat",
        turns,
        // the clock starts when the reply starts, not while it waits its turn behind another
        options: { ...rest, ...(due ?? withDeadline(deadlineMs)) },
      }, (t) => { const w = this.writing.get(id); if (w) w.pieces++; onText?.(t); }).finally(() => { over(); this.writing.delete(id); });
    };
    // A reply whose words are already being shown is not started again.
    return this.enqueue(run, { stops: !onText });
  }

  /**
   * What the person will say next, read on from the reply just written: background work that is over the moment a
   * person writes. Null when it was stopped, or when that conversation is not the one the model holds any more
   * (`stale` is asked just before it starts).
   */
  async predictNext(reply: string, o: { maxTokens?: number; deadlineMs?: number; stale?: () => boolean } = {}): Promise<ChatResult | null> {
    if (!this.ready) return null;
    // The guess is part of the turn: with a time limit it gets what the reply left of it, and none when nothing is left.
    const at = turnLimit()?.at ?? Infinity;
    const run = () => (o.stale?.() || Date.now() >= at ? Promise.resolve(null)
      : this.call<ChatResult | null>({ type: "predict-next", reply, options: { maxTokens: o.maxTokens ?? 24, deadline: Math.min(at, Date.now() + (o.deadlineMs ?? 60_000)) } }));
    const r = await this.enqueue(run, { stops: true, background: true, once: true, follows: true });
    return r && r.stoppedBy !== "stopped" ? r : null;
  }

  /**
   * The old part of the conversation just answered, drawn back out of the model that holds it (draw-out.ts,
   * NEUROCLAW_DRAW_OUT=on): from the next message on, what came out goes in instead of it. Background work, like the
   * guess above: over the moment a person writes. Null when it was not cheaper, was stopped, or the conversation is not
   * held any more.
   */
  async drawOut(reply: string, o: { stale?: () => boolean } = {}): Promise<{ covers: number; before: number; after: number; text: string; ms: number } | null> {
    if (!this.ready || !drawOutOn()) return null;
    const run = () => (o.stale?.() ? Promise.resolve(null)
      : this.call<{ covers: number; before: number; after: number; text: string; ms: number; stoppedBy: string } | null>({ type: "draw-out", reply }));
    const r = await this.enqueue(run, { stops: true, background: true, once: true, follows: true });
    return r && r.stoppedBy !== "stopped" ? r : null;
  }

  /**
   * Change the time limit of the person's reply being written now (pace.ts): due at `at` (ms since 1970), or null
   * for none. The AI shrinks or grows at its next piece. False when no reply of a person is being written.
   */
  setTimeLimit(at: number | null): boolean {
    const id = this.limit[0];
    if (!id || !this.writing.has(id)) return false;
    this.limit[1] = at === null ? 0 : at;
    this.limitTurn?.set(at);
    return true;
  }

  /** When the reply being written must be done (ms since 1970), or null: no limit, or nothing being written. */
  timeLimitNow(): number | null {
    const id = this.limit[0];
    return id && this.writing.has(id) && this.limit[1] > 0 ? this.limit[1] : null;
  }

  /** Who is writing right now: one entry per AI (hive agent, or "chat" for an ordinary turn). */
  activity(): AiActivity[] {
    const now = Date.now();
    return [...this.writing.values()].map((w) => ({ ai: w.ai, pieces: w.pieces, ms: now - w.since, together: w.together }));
  }

  private scheduleDrain(wait: number): void {
    if (this.drainSet) return;
    this.drainSet = true;
    const go = () => {
      void this.enqueue(() => this.drain()).catch(() => undefined);
    };
    if (wait > 0) { const t = setTimeout(go, wait); t.unref?.(); } else go();
  }

  /** Write up to MAX_BATCH waiting replies together, in the model's thread. */
  private async drain(): Promise<void> {
    this.drainSet = false;
    this.waiting = this.waiting.filter((t) => { if (t.signal?.aborted) t.reject(t.signal.reason as Error); return !t.signal?.aborted; });
    const take = this.waiting.splice(0, MAX_BATCH);
    if (this.waiting.length) this.scheduleDrain(0);
    if (take.length === 0) return;
    const w = this.startWorker();
    const items = take.map((t) => {
      const id = this.nextId++;
      const over = this.stopWith(t.signal, id);
      const { onText, deadlineMs, timeLimitAt: _at, ...rest } = t.options;
      this.writing.set(id, { ai: t.ai ?? "chat", pieces: 0, since: Date.now(), together: take.length });
      this.pending.set(id, {
        resolve: (r: ChatResult) => { over(); this.writing.delete(id); t.resolve(r); },
        reject: (e: Error) => { over(); this.writing.delete(id); t.reject(e); },
        onText: (text: string) => { const a = this.writing.get(id); if (a) a.pieces++; onText?.(text); },
      });
      // Written together, a reply keeps to its time limit by ending at it (it cannot shrink alone).
      const own = deadlineMs !== undefined || t.limitAt === null ? withDeadline(deadlineMs).deadline : undefined;
      const due = Math.min(own ?? Infinity, t.limitAt ?? Infinity);
      return { id, turns: t.turns, options: { ...rest, ...(due < Infinity ? { deadline: due } : {}) } };
    });
    const batchId = this.nextId++;
    await new Promise<void>((resolve) => {
      this.pending.set(batchId, { resolve: () => resolve(), reject: (e: Error) => {
        // a failure of the whole batch fails every reply still open in it
        for (const it of items) { const p = this.pending.get(it.id); if (p) { this.pending.delete(it.id); p.reject(e); } }
        resolve();
      } });
      w.postMessage({ type: "chat-many", id: batchId, items });
    });
  }

  /**
   * The model makes a net skill from notes (facts, a learned task's
   * findings) and installs it only if it answers held-out questions better.
   * Runs in the model's thread, after any reply in progress.
   */
  makeNetSkill(name: string, notes: string[], about = "", onLog?: (t: string) => void): Promise<NetSkillResult> {
    if (!this.ready) return Promise.reject(new Error(`open model is not ready (${this.status.state}: ${this.status.detail})`));
    const run = () => this.call<NetSkillResult>({ type: "netskill-make", name, about, notes }, onLog);
    // Never the person's own work, even when their message is what set it off.
    return this.enqueue(run, { stops: true, background: true });
  }

  /**
   * The research skill (research-skill.ts): Kimi reads the question and one
   * neuron on its state says whether to look it up. Null when the skill is
   * off, not taught yet, or the model is not ready.
   */
  researchCheck(question: string): Promise<{ p: number; fire: boolean } | null> {
    if (!this.ready || !researchSkillOn()) return Promise.resolve(null);
    const run = () => this.call<{ p: number; fire: boolean } | null>({ type: "research-check", question });
    return this.enqueue(run);
  }

  /**
   * The feature net skills (feature-skills.ts): which of these tools to offer for a request. null when they are off
   * or not taught on this model (every tool is offered then).
   */
  featureTools(text: string, names: string[]): Promise<{ woke: string[]; tools: string[] } | null> {
    if (!this.ready) return Promise.resolve(null);
    const run = () => this.call<{ woke: string[]; tools: string[] } | null>({ type: "feature-tools", text, names });
    return this.enqueue(run);
  }

  /** Kimi as what answers in a command loop (command-loop.ts). Loops ask one step at a time, so a person's message comes in between. */
  loopBrain(): LoopBrain {
    const plain = (view: LoopView) => ({ ...view, ring: view.ring.map(({ name, about, input }) => ({ name, about, input })) });
    const ask = <T>(msg: Record<string, unknown>): Promise<T> => (this.ready ? this.enqueue(() => this.call<T>(msg)) : Promise.reject(new Error("open model is not ready")));
    // Kept per loop: one brain may serve several.
    const wrote = new Map<string, Record<string, unknown>>();
    return {
      look: async (view) => {
        const r = await ask<{ yes: Record<string, number>; input?: Record<string, unknown> }>({ type: "loop-look", view: plain(view) });
        wrote.delete(view.seed);
        if (r.input) wrote.set(view.seed, r.input);
        return (c) => r.yes[c] ?? 0;
      },
      write: async (view, command) => wrote.get(view.seed) ?? ask<Record<string, unknown>>({ type: "loop-write", view: plain(view), command: command.name }),
    };
  }

  /** A tool the AI made grows a feature skill of its own. */
  growFeatureSkill(tool: { name: string; description: string; examples: string[] }): Promise<{ grew: boolean; skill: string }> {
    if (!this.ready) return Promise.reject(new Error("open model is not ready"));
    return this.call({ type: "feature-grow", name: tool.name, about: tool.description, examples: tool.examples });
  }

  /** The repo's own AIs connected to this model as net skills. */
  connectedAis(): string[] { return this.choice ? connectedAiSkills(this.choice.dir) : []; }

  /** Connect one of them (ai-connect.ts): learned in the background, kept only if replies get better because of it. */
  connectAi(name: string, onLog?: (t: string) => void): Promise<ConnectResult> {
    if (!this.ready) return Promise.reject(new Error(`open model is not ready (${this.status.state}: ${this.status.detail})`));
    return this.enqueue(() => this.call<ConnectResult>({ type: "ai-connect", name }, onLog), { stops: true, background: true });
  }

  netSkills(): Promise<Array<Record<string, unknown>>> {
    if (!this.ready) return Promise.resolve([]);
    return this.call({ type: "netskills" });
  }

  switchNetSkill(name: string, enabled: boolean): Promise<{ ok: boolean }> {
    if (!this.ready) return Promise.reject(new Error("open model is not ready"));
    return this.call({ type: "netskill-switch", name, enabled });
  }

  private growing = false;

  /**
   * The model decides on its own to grow a net skill: things the person
   * tells it about themselves ("my dog is called Pickle", "remember that
   * ...") are kept in net-skill-notes.txt beside the weights, and once there
   * are NOTES_PER_SKILL of them it makes a net skill from them in the
   * background (installed only if it answers held-out questions better).
   * NEUROCLAW_NET_SKILLS=off turns this off. Returns the note kept, if any.
   */
  /**
   * Share a skill the AI just grew, only when the person turned sharing on
   * (NEUROCLAW_SHARE_LEARNING=on) and gave a GitHub token of theirs
   * (NEUROCLAW_GITHUB_TOKEN). Numbers only; see shared-learning.ts.
   */
  private async shareIfOn(name: string): Promise<void> {
    const token = process.env.NEUROCLAW_GITHUB_TOKEN;
    if (process.env.NEUROCLAW_SHARE_LEARNING !== "on" || !token || !this.choice) return;
    try {
      const { listNetSkills } = await import("./net-skills.js");
      const { shareSkill } = await import("./shared-learning.js");
      const skill = listNetSkills(this.choice.dir).find((s) => s.info.name === name);
      if (skill) console.log(`[net skill] shared: ${await shareSkill(skill, this.choice.id, { token })}`);
    } catch (err) {
      console.warn(`[net skill] not shared: ${(err as Error).message}`);
    }
  }

  noticeMessage(text: string): string | null {
    if (/^(0|off|false|no)$/i.test(process.env.NEUROCLAW_NET_SKILLS ?? "") || !this.choice) return null;
    const note = noteFromMessage(text);
    if (!note) return null;
    if (memorySkillOn() && this.ready) { this.rememberNote(note); return note; }
    const file = path.join(this.choice.dir, "net-skill-notes.txt");
    try {
      mkdirSync(this.choice.dir, { recursive: true });
      appendFileSync(file, note.replace(/\n/g, " ") + "\n");
    } catch {
      return null;
    }
    const notes = readFileSync(file, "utf8").split("\n").filter((l) => l.trim());
    if (notes.length >= NOTES_PER_SKILL && this.ready && !this.growing) {
      this.growing = true;
      const name = `told ${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;
      void this.makeNetSkill(name, notes, "things the person told me about themselves", (line) => console.log(`[net skill] ${line.trim()}`))
        .then((r) => {
          // Notes are used once either way; ones that did not take are kept in a separate file to try again with more.
          writeFileSync(file, "");
          if (!r.installed) appendFileSync(path.join(this.choice!.dir, "net-skill-notes-unlearned.txt"), notes.join("\n") + "\n");
          else void this.shareIfOn(name);
        })
        .catch((err) => console.warn(`[net skill] not made: ${(err as Error).message}`))
        .finally(() => { this.growing = false; });
    }
    return note;
  }

  /**
   * One note into the memory skill (memory-skill.ts), in the background: neurons of its own, no training. Notes wait in
   * a file beside the memory until they are written, so closing the app loses none.
   */
  private rememberNote(note: string): void {
    const dir = path.join(this.choice!.dir, "net-skills", "memory"), file = path.join(dir, "waiting.txt");
    const waiting = (): string[] => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((l) => l.trim()) : []);
    try {
      mkdirSync(dir, { recursive: true });
      if (!waiting().includes(note)) appendFileSync(file, note.replace(/\n/g, " ") + "\n");
    } catch { return; }
    if (this.growing) return;
    this.growing = true;
    void (async () => {
      for (let next = waiting()[0]; next; next = waiting()[0]) {
        const r = await this.enqueue(() => this.call<{ neurons: number; stoppedBy?: string }>({ type: "memory-write", note: next }), { stops: true, background: true });
        if (r.stoppedBy) throw new Error("stopped before it was done");
        console.log(`[memory skill] ${r.neurons ? `remembered in ${r.neurons} neurons` : "nothing to remember in a note"}`);
        writeFileSync(file, waiting().filter((l) => l !== next).map((l) => `${l}\n`).join(""));
      }
    })().catch((err) => console.warn(`[memory skill] not written, kept for later: ${(err as Error).message}`)).finally(() => { this.growing = false; });
  }

  /** Forget one note of the memory skill, or all of them. */
  forgetNote(note = ""): Promise<{ forgot: boolean; notes: number }> {
    if (!this.ready) return Promise.reject(new Error("open model is not ready"));
    return this.enqueue(() => this.call({ type: "memory-forget", note }));
  }

  private snapping = false;

  /**
   * Memory in the weights, not in the context (owner, 2026-12-12: "remember not from context, but just from how the
   * model is", "like snapshot"). Every message and its reply are kept in snapshot-turns.txt beside the weights; after
   * snapshotTurns() of them the model writes down the few things worth keeping from that stretch of conversation and
   * grows a net skill from them ("snapshot <time>"), installed only if it answers held-out questions about them better
   * (the repeat loop). The turns are then cleared: what stays is in the added neurons, not in a prompt. Only the
   * newest SNAPSHOT_KEEP snapshot skills stay switched on, so the model holds a small, recent memory.
   * NEUROCLAW_SNAPSHOT_TURNS=0 turns it off. Returns true when a snapshot started.
   */
  noticeTurn(user: string, reply: string): boolean {
    const every = snapshotTurns();
    if (!every || !this.choice || !String(reply ?? "").trim()) return false;
    const file = path.join(this.choice.dir, "snapshot-turns.txt");
    try {
      mkdirSync(this.choice.dir, { recursive: true });
      appendFileSync(file, JSON.stringify({ u: String(user).slice(0, 600), a: String(reply).slice(0, 600) }) + "\n");
    } catch {
      return false;
    }
    const turns = readFileSync(file, "utf8").split("\n").filter((l) => l.trim()).flatMap((l) => { try { return [JSON.parse(l) as { u: string; a: string }]; } catch { return []; } });
    if (turns.length < every || !this.ready || this.snapping || this.growing) return false;
    this.snapping = true;
    // Memory, not part of the answer: the answer's time limit does not cut it short.
    void outsideLimit(() => this.snapshot(turns))
      .then((r) => { if (r) console.log(`[snapshot] ${r.installed ? "kept in the weights" : "did not take"} (${r.baseLoss.toFixed(3)} -> ${r.finalLoss.toFixed(3)})`); })
      .catch((err) => console.warn(`[snapshot] not made: ${(err as Error).message}`))
      .finally(() => { this.snapping = false; });
    return true;
  }

  /** One snapshot: the facts worth keeping from these turns, grown into a net skill. Null when nothing was. */
  async snapshot(turns: Array<{ u: string; a: string }>): Promise<NetSkillResult | null> {
    const file = this.choice ? path.join(this.choice.dir, "snapshot-turns.txt") : null;
    const convo = turns.map((t) => `Person: ${t.u}\nYou: ${t.a}`).join("\n\n").slice(-6000);
    const r = await this.chat([
      { role: "system", content: "You keep a small memory of a conversation in your own weights. Write the things worth remembering from it, at most 6, one per line, each a short sentence that faces the person: \"You asked me to ...\", \"We decided ...\", \"Your sister is visiting on Friday\". Only what was really said. Nothing else on the lines. If nothing is worth keeping, write NONE." },
      { role: "user", content: convo },
    ], { maxTokens: 300, temperature: 0 });
    // The turns are used once either way: the snapshot is the memory, not the transcript.
    if (file) writeFileSync(file, "");
    const notes = snapshotNotes(r.text);
    if (notes.length < 2) return null;
    const name = `snapshot ${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;
    const res = await this.makeNetSkill(name, notes, "what we talked about recently", (line) => console.log(`[snapshot] ${line.trim()}`));
    if (res.installed) {
      if (this.choice) appendFileSync(path.join(this.choice.dir, "snapshot-notes.txt"), `# ${name}\n${notes.join("\n")}\n`);
      await this.keepRecentSnapshots().catch(() => undefined);
    }
    return res;
  }

  /** Switches off all but the newest SNAPSHOT_KEEP snapshot skills (they stay on disk and can be switched back on). */
  private async keepRecentSnapshots(): Promise<void> {
    const on = (await this.netSkills()).filter((s) => String(s.name ?? "").startsWith("snapshot ") && s.enabled === true)
      .sort((a, b) => String(b.made ?? b.name).localeCompare(String(a.made ?? a.name)));
    for (const s of on.slice(snapshotKeep())) await this.switchNetSkill(String(s.name), false);
  }

  /** Stop the reply being written now (it returns what it has so far). */
  stopCurrent(): void {
    Atomics.store(this.cancel, 0, this.nextId - 1);
  }

  async close(): Promise<void> {
    const w = this.worker;
    this.worker = null;
    if (w) await w.terminate();
    if (this.choice) this.status = { state: "missing", model: this.choice.id, detail: "closed" };
  }
}

export interface NetSkillResult {
  installed: boolean;
  baseLoss: number;
  finalLoss: number;
  rounds: Array<{ round: number; loss: number; kept: boolean }>;
  questions: Array<{ note: string; question: string }>;
  log: string[];
}

export interface ChatResult {
  text: string;
  promptTokens: number;
  reusedTokens: number;
  newTokens: number;
  prefillMs: number;
  decodeMs: number;
  stoppedBy: "end" | "length" | "stopped";
  /** In command code (command-io.ts, the default): the command code the model wrote, its commands, and whether the last one was cut off. */
  source?: string;
  calls?: ToolCall[];
  cut?: boolean;
  /** What the reply measured against the Neurons dial's time (pace.ts). */
  pace?: import("./pace.js").PaceReport;
}

/** How many things the person told it before the model grows a net skill from them. */
export const NOTES_PER_SKILL = 6;

/** Turns (a message and its reply) per snapshot. NEUROCLAW_SNAPSHOT_TURNS, default 20; 0 or off turns snapshots off. */
export function snapshotTurns(env: NodeJS.ProcessEnv = process.env): number {
  const v = (env.NEUROCLAW_SNAPSHOT_TURNS ?? "").trim();
  if (/^(0|off|false|no)$/i.test(v)) return 0;
  const n = Number(v);
  return v && Number.isInteger(n) && n >= 2 ? Math.min(n, 500) : 20;
}
/** How many snapshot skills stay switched on. NEUROCLAW_SNAPSHOT_KEEP, default 5. */
export function snapshotKeep(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.NEUROCLAW_SNAPSHOT_KEEP);
  return Number.isInteger(n) && n >= 1 ? Math.min(n, 50) : 5;
}
/** The lines of a snapshot reply that are facts: list marks off, 8-300 characters, at most 6; NONE gives none. */
export function snapshotNotes(text: string): string[] {
  if (/^\s*none\b/i.test(text)) return [];
  return String(text).split("\n").map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((l) => l.length >= 8 && l.length <= 300 && !/^none\b/i.test(l)).slice(0, 6);
}

/**
 * A fact the person states about themselves, turned to face them ("my dog
 * is Pickle" -> "Your dog is Pickle"), or null. Questions and requests are
 * not facts.
 */
export function noteFromMessage(text: string): string | null {
  let t = String(text).trim().replace(/\s+/g, " ");
  if (t.length < 8 || t.length > 300 || t.includes("?")) return null;
  const remember = /^(please )?(remember|note|don't forget|keep in mind)( that)?[:,]? /i;
  if (remember.test(t)) t = t.replace(remember, "");
  else if (!/\b(my|i am|i'm|i have|i live|i work|i like|i love|i hate)\b/i.test(t) || /^(can|could|would|will|please|write|make|tell|show|give|help|find|open)\b/i.test(t)) return null;
  const swap: Record<string, string> = { my: "your", mine: "yours", me: "you", i: "you", "i'm": "you're", am: "are", myself: "yourself" };
  t = t.replace(/\b(my|mine|me|i'm|i|am|myself)\b/gi, (w) => swap[w.toLowerCase()] ?? w);
  t = t.charAt(0).toUpperCase() + t.slice(1);
  return /[.!]$/.test(t) ? t : `${t}.`;
}

let shared: OpenBrain | null = null;

/** The app's one open brain (created on first use). */
export function openBrain(): OpenBrain {
  if (!shared) shared = new OpenBrain();
  return shared;
}

/** For tests: forget the shared brain. */
export async function resetOpenBrain(): Promise<void> {
  const s = shared;
  shared = null;
  await s?.close();
}

/**
 * Turn the app's chat history strings ("user: ...", "assistant: ...") back
 * into turns, dropping the lines the app adds under its own replies. The newest 12, or with draw-out.ts on all of them:
 * there the old ones are drawn out instead of forgotten.
 */
export function turnsFromHistory(history: string[] | undefined, limit = drawOutOn() ? 400 : 12): ChatTurn[] {
  const turns: ChatTurn[] = [];
  for (const h of (history ?? []).slice(-limit)) {
    const m = /^(user|human|you|assistant|ai|bot|neuroclaw)\s*:\s*([\s\S]*)$/i.exec(String(h));
    if (!m) continue;
    const role: ChatTurn["role"] = /^(user|human|you)$/i.test(m[1]) ? "user" : "assistant";
    const content = cleanAppLines(m[2]);
    if (content) turns.push({ role, content });
  }
  // the model expects turns to alternate; merge neighbours from the same side
  const merged: ChatTurn[] = [];
  for (const t of turns) {
    const last = merged[merged.length - 1];
    if (last && last.role === t.role) last.content += `\n${t.content}`;
    else merged.push({ ...t });
  }
  return merged;
}

/** Remove the "Confidence: N%" and "[Grounded in ...]" lines the app appends to replies. */
export function cleanAppLines(text: string): string {
  return String(text)
    .replace(/\n*\[Grounded in \d+ related memor[\s\S]*$/i, "")
    .replace(/\n*Confidence: \d+%\s*$/i, "")
    .trim();
}
