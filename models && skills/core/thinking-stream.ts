/**
 * The thinking stream: what the AI is doing right now, as it does it, for the rolling "thinking" view
 * (owner, 2026-12-20: "have the command neurons commands and view the file before it gets compressed... roll like
 * ChatGPT rolls the thinking").
 *
 * Every event here is emitted by the code that really does the thing, at the moment it does it; nothing is made up
 * for the view:
 *   - "neuron-fire"   a tool (command) neuron crossed its firing line (tool-neurons.ts observeTick)
 *   - "neuron-call"   a tool neuron's command ran, from the network or from anyone else (tool-neurons.ts record)
 *   - "command"       a Bun command started or finished (bun-commands.ts, the default runtime's command log)
 *   - "zip-raw"       the plain content of a zip archive or Zip I/O chunk BEFORE it is gzipped (zip-halt.ts packZip,
 *                     zip-io.ts InfiniteZipLoop.zipInput, zip-io-loop.ts ZipIOLoop.writeInput)
 *   - "kimi-in" / "kimi-out"  the bytes going into Kimi through the zip-loop translator and the bytes it writes back
 *                     (zip-translator.ts)
 *   - "rsi-stage"     a stage of the self-improvement harness (scripts/rsi-harness.mjs)
 *
 * The stream is in memory (the newest MAX_EVENTS), so it costs nothing when nobody looks. A process that is not the
 * server (the RSI harness) can also append its events to a JSON-lines file (NEUROCLAW_THINKING_OUT, or
 * `appendTo()`); the server follows that file (`follow()`) so the harness's work shows in the same view. Text passes
 * through the same kind of redactor as the Bun command log, so a saved password never lands here.
 *
 * Off switch: NEUROCLAW_THINKING=off stops recording entirely.
 *
 * Node built-ins only.
 */

import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readSync, statSync, writeFileSync, watchFile, unwatchFile } from "node:fs";
import path from "node:path";

export type ThinkingKind = "neuron-fire" | "neuron-call" | "command" | "zip-raw" | "kimi-in" | "kimi-out" | "rsi-stage" | "note";

export interface ThinkingEvent {
  seq: number;
  at: number;
  kind: ThinkingKind;
  /** Where it came from: "tool-neurons", "bun-commands", "zip-halt", "rsi-harness", ... */
  source: string;
  /** One readable line. */
  title: string;
  /** The raw content, when there is some (a zip file before compression, Kimi's bytes), cut to MAX_DETAIL chars. */
  detail?: string;
  /** Small structured facts (neuron id, energy, sizes, stage name). */
  data?: Record<string, unknown>;
  /** The process that emitted it (the server or the harness). */
  pid?: number;
}

export const MAX_EVENTS = 500;
export const MAX_DETAIL = 4000;
const SECRET_KEY = /pass(word|phrase)?|token|secret|api[-_]?key|credential|auth/i;

let redactor: (text: string) => string = (t) => t;
/** The server sets this to the password keeper's redactor (the same one the Bun command log uses). */
export function setThinkingRedactor(fn: (text: string) => string): void { redactor = fn; }

export function thinkingOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return !/^(0|off|false|no)$/i.test((env.NEUROCLAW_THINKING ?? "").trim());
}

function clean(s: string, n: number): string {
  // Secret-looking "key": "value" pairs are left out before the redactor sees the text.
  const t = s.replace(/("([^"]*)"\s*:\s*)"([^"]*)"/g, (m, head, key) => (SECRET_KEY.test(key) ? `${head}"[left out]"` : m));
  let out: string;
  try { out = redactor(t); } catch { out = t; }
  return out.length > n ? `${out.slice(0, n - 1)}…` : out;
}

/** Bytes as text for the view: UTF-8 where it is text, \xNN for the rest. */
export function bytesForView(bytes: Uint8Array, n = MAX_DETAIL): string {
  const slice = bytes.subarray(0, Math.min(bytes.length, n * 4));
  const text = Buffer.from(slice).toString("utf8");
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`).slice(0, n);
}

type Listener = (e: ThinkingEvent) => void;

export class ThinkingStream {
  private items: ThinkingEvent[] = [];
  private listeners = new Set<Listener>();
  private nextSeq = 1;
  private outFile: string | null = null;
  private writes = 0;
  private followed = new Map<string, { offset: number; rest: string; skipFirst: boolean; listener: () => void }>();

  /** Record one event. Never throws: the view must never break the work it watches. */
  emit(e: { kind: ThinkingKind; source: string; title: string; detail?: string; data?: Record<string, unknown>; at?: number; pid?: number }, opts: { toFile?: boolean } = {}): ThinkingEvent | null {
    if (!thinkingOn()) return null;
    try {
      const ev: ThinkingEvent = {
        seq: this.nextSeq++,
        at: e.at ?? Date.now(),
        kind: e.kind,
        source: String(e.source).slice(0, 60),
        title: clean(String(e.title ?? ""), 300),
        pid: e.pid ?? process.pid,
      };
      if (e.detail !== undefined && e.detail !== "") ev.detail = clean(String(e.detail), MAX_DETAIL);
      if (e.data) ev.data = e.data;
      this.items.push(ev);
      if (this.items.length > MAX_EVENTS) this.items = this.items.slice(-MAX_EVENTS);
      for (const l of this.listeners) { try { l(ev); } catch { /* one bad listener never stops the rest */ } }
      if (opts.toFile !== false && this.outFile) {
        try {
          // Bounded: past 2 MB the file starts over (checked every 200 writes), so a long loop never fills the drive.
          if (++this.writes % 200 === 0 && statSync(this.outFile).size > 2_000_000) writeFileSync(this.outFile, "");
          appendFileSync(this.outFile, `${JSON.stringify(ev)}\n`);
        } catch { /* the file is a mirror; memory is the truth */ }
      }
      return ev;
    } catch {
      return null;
    }
  }

  /** Events after `seq` (0 for all kept), oldest first. */
  since(seq = 0, n = MAX_EVENTS): ThinkingEvent[] {
    return this.items.filter((e) => e.seq > seq).slice(-Math.max(0, n));
  }

  get lastSeq(): number { return this.nextSeq - 1; }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  /** Mirror every event this process emits into a JSON-lines file (the harness does this; the server follows it). */
  appendTo(file: string): void {
    mkdirSync(path.dirname(file), { recursive: true });
    // Bounded: a file past 2 MB starts over, so a long-running loop never fills the drive.
    try { if (existsSync(file) && statSync(file).size > 2_000_000) writeFileSync(file, ""); } catch { /* best effort */ }
    this.outFile = file;
  }

  /**
   * Follow a JSON-lines file another process appends to and re-emit its new events here (not written back to a file).
   * Starts `backlogBytes` before the file's current end (0: only new events), so the view opens with the latest
   * work rather than empty. Polls, so it works on every filesystem.
   */
  follow(file: string, intervalMs = 500, backlogBytes = 0): () => void {
    if (this.followed.has(file)) return () => this.unfollow(file);
    let offset = 0;
    try { offset = existsSync(file) ? Math.max(0, statSync(file).size - backlogBytes) : 0; } catch { offset = 0; }
    // Starting mid-file: the first (partial) line is skipped.
    const state = { offset, rest: "", skipFirst: offset > 0, listener: () => {} };
    state.listener = () => {
      let size = 0;
      try { size = existsSync(file) ? statSync(file).size : 0; } catch { return; }
      if (size < state.offset) { state.offset = 0; state.rest = ""; } // the file started over
      if (size === state.offset) return;
      let fd = -1;
      try {
        fd = openSync(file, "r");
        const len = Math.min(size - state.offset, 1_000_000);
        const buf = Buffer.alloc(len);
        readSync(fd, buf, 0, len, state.offset);
        state.offset += len;
        const text = state.rest + buf.toString("utf8");
        const lines = text.split("\n");
        state.rest = lines.pop() ?? "";
        if (state.skipFirst) { lines.shift(); state.skipFirst = false; }
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const e = JSON.parse(line) as ThinkingEvent;
            // A process never re-reads its own events (if it also mirrors to the file it follows).
            if (e && typeof e.kind === "string" && typeof e.title === "string" && e.pid !== process.pid) {
              this.emit({ kind: e.kind, source: e.source, title: e.title, detail: e.detail, data: e.data, at: e.at, pid: e.pid }, { toFile: false });
            }
          } catch { /* a torn line is skipped */ }
        }
      } catch { /* try again next poll */ } finally { if (fd >= 0) try { closeSync(fd); } catch { /* closed */ } }
    };
    watchFile(file, { interval: intervalMs, persistent: false }, state.listener);
    this.followed.set(file, state);
    return () => this.unfollow(file);
  }

  /** Read whatever a followed file has gained right now (tests, and a manual refresh). */
  pollFollowed(): void { for (const s of this.followed.values()) s.listener(); }

  unfollow(file: string): void {
    const s = this.followed.get(file);
    if (!s) return;
    unwatchFile(file, s.listener);
    this.followed.delete(file);
  }

  clear(): void { this.items = []; }
}

let shared: ThinkingStream | null = null;
export function sharedThinking(): ThinkingStream {
  if (!shared) {
    shared = new ThinkingStream();
    const out = process.env.NEUROCLAW_THINKING_OUT;
    if (out) { try { shared.appendTo(out); } catch { /* the in-memory stream still works */ } }
  }
  return shared;
}

/**
 * Sources that write many times a second in the background (the Zip I/O ring the engine feeds on every tick, a
 * command neuron whose energy keeps crossing its line) are shown at most once per THROTTLE_MS each (per source, or
 * per `throttleKey`: one tool neuron), with how many were not shown, so they cannot push a command neuron's
 * firing out of the view. Nothing is invented: a shown event is a real one, and the skipped count is real.
 */
export const THROTTLE_MS = 2000;
const THROTTLED = new Set(["zip-io", "zip-io-loop"]);
const lastShown = new Map<string, { at: number; skipped: number }>();

/** Shorthand used by the hooks in core: emit on the shared stream, never throw. */
export function think(e: { kind: ThinkingKind; source: string; title: string; detail?: string; data?: Record<string, unknown> }, throttleKey?: string): void {
  if (!thinkingOn()) return;
  const key = throttleKey ?? (THROTTLED.has(e.source) ? e.source : null);
  if (key) {
    if (lastShown.size > 2000) lastShown.clear();
    const now = Date.now(), last = lastShown.get(key);
    if (last && now - last.at < THROTTLE_MS) { last.skipped++; return; }
    const skipped = last?.skipped ?? 0;
    lastShown.set(key, { at: now, skipped: 0 });
    if (skipped) e = { ...e, title: `${e.title} (+${skipped} more like it not shown)`, data: { ...(e.data ?? {}), notShown: skipped } };
  }
  sharedThinking().emit(e);
}

/** The default file the RSI harness writes and the server follows: <data folder>/thinking/rsi.jsonl. */
export function defaultThinkingFile(dataRoot: string): string {
  return path.join(dataRoot, "thinking", "rsi.jsonl");
}

/** One plain line for terminals: `12:01:03 ⚡ neuron-fire  terminal.write_file (energy 0.81)`. */
export function thinkingLine(e: ThinkingEvent): string {
  const d = new Date(e.at);
  const t = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
  const icon: Record<string, string> = { "neuron-fire": "⚡", "neuron-call": "🧠", command: "❯", "zip-raw": "🗃", "kimi-in": "→", "kimi-out": "←", "rsi-stage": "◆", note: "·" };
  return `${t} ${icon[e.kind] ?? "·"} ${e.kind.padEnd(11)} ${e.title}`;
}
