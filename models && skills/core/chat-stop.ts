/**
 * /stop: end a reply while it is being written. The page gives each turn an id of its own, sends it with the message,
 * and sends it again to stop (POST /api/chat/stop). The person gets what was written so far at once. The work behind
 * the reply sees stopSignal() (ai-lane.ts): the open model stops at its next piece, and nothing further of that turn is
 * asked of it. Other work (another chat, a hive, a net skill being made) is not touched.
 *
 * The same id lets the page show the words while they are written (watchTurn, GET /api/chat/live), and lets the AI hear a new
 * message at once instead of after the reply (hearNow, POST /api/chat/hear). Owner, 2026-12-31: "Add live stream. And no block
 * for sending messages".
 *
 * The time limit ("Answer in") holds the whole turn the same way: the model, its tools, commands, research and plugins.
 * Each of them ends by itself at the limit; whatever has not by LIMIT_GRACE_MS later is stopped here.
 */
import { runStoppable, runWithLimit, type TurnLimit } from "./ai-lane.js";

/** What a stopped turn throws. */
export class ChatStopped extends Error {
  constructor() { super("the reply was stopped"); this.name = "ChatStopped"; }
}

/** What a turn throws when its time limit passed and it had not ended by itself. */
export class ChatOutOfTime extends Error {
  constructor() { super("the time limit for this answer passed"); this.name = "ChatOutOfTime"; }
}
/** How long after the limit a turn may take to end by itself, with the answer it has. */
export const LIMIT_GRACE_MS = 500;
/** The longest wait setTimeout can hold; longer ones are waited for in parts. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/** The limits of the turns running now, oldest first. */
const limits = new Set<TurnLimit>();
const newest = (): TurnLimit | undefined => [...limits].pop();
/** Move the limit of the newest turn being answered. False when none is. */
export function moveTurnLimit(at: number | null): boolean {
  const limit = newest();
  limit?.set(at);
  return limit !== undefined;
}
/** When the newest turn being answered must be done, or null. */
export const newestTurnLimit = (): number | null => newest()?.at ?? null;

/** How much of a reply is written before it gives way to a new message. */
export const HEAR_AFTER = 60;
/** End a reply the person has written after, once it has said something. */
const giveWay = (t: { ctl: AbortController; text: () => string; onlyWords: boolean; next: boolean }): void => {
  if (t.next && t.onlyWords && t.text().trim().length >= HEAR_AFTER) t.ctl.abort(new ChatStopped());
};
const running = new Map<string, { ctl: AbortController; text: () => string; onlyWords: boolean; next: boolean }>();
/** Who watches a reply being written, by turn. A watcher may come before its turn does. */
const watchers = new Map<string, Set<(text: string, over: boolean) => void>>();
const MAX_WATCHED = 200;
const tellWatchers = (id: string | null, text: string, over = false): void => {
  for (const w of (id && watchers.get(id)) || []) { try { w(text, over); } catch { /* it went away */ } }
};

/** Watch the words of a reply while they are written: `tell` gets everything written so far, each time there is more. Returns how to stop, or null when too many are watched. */
export function watchTurn(id: string, tell: (text: string, over: boolean) => void): (() => void) | null {
  let set = watchers.get(id);
  if (!set) {
    if (watchers.size >= MAX_WATCHED) return null;
    watchers.set(id, (set = new Set()));
  }
  set.add(tell);
  const now = running.get(id)?.text();
  if (now) tell(now, false);
  return () => { set.delete(tell); if (!set.size && watchers.get(id) === set) watchers.delete(id); };
}

/**
 * The person wrote again while this reply is being written: it ends here, so that the AI hears them at once. Only for a reply
 * that is nothing but words (`onlyWords`): a tool, a job in a file or a team at work is never cut off this way.
 *
 * It first gets to write HEAR_AFTER characters. Cut off before its first words, both messages stand together, and the real
 * Kimi then answered only the first one ("Write a long story" and then "What is 12 + 30?" gave the story).
 */
export function hearNow(id: string): boolean {
  const turn = running.get(id);
  if (!turn?.onlyWords || turn.ctl.signal.aborted) return false;
  turn.next = true;
  giveWay(turn);
  return true;
}
/** Stops that came before their turn did: it stops as soon as it arrives. */
const early = new Set<string>();
const MAX_EARLY = 100;

export const isTurnId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{8,64}$/.test(v);

/** Stop the turn with this id. False when no such turn is running (it is over, or has not arrived yet). */
export function stopTurn(id: string): boolean {
  const turn = running.get(id);
  if (turn) { turn.ctl.abort(new ChatStopped()); return true; }
  early.add(id);
  if (early.size > MAX_EARLY) early.delete([...early][0]);
  return false;
}

/** One turn that can be stopped. */
export interface StoppableTurn {
  /** The person stopped it. */
  readonly stopped: boolean;
  /** Its time limit passed and what was still running was stopped. */
  readonly outOfTime: boolean;
  /** When it must be done; set it with `limit.set(at)`. */
  readonly limit: TurnLimit;
  /** The words of the reply written so far. */
  readonly text: string;
  /** Nothing but words come out of this turn, so it may end early when the person writes again (hearNow). */
  onlyWords: boolean;
  /** Hear more words of the reply (an `onText`). */
  hear(text: string): void;
  /** Run a part of the turn. Rejects with ChatStopped the moment the turn is stopped, also when it already was, and with ChatOutOfTime at its limit. */
  run<T>(fn: () => T | Promise<T>): Promise<T>;
  end(): void;
}

/** Begin a turn. Without a usable id it runs as ever and cannot be stopped. */
export function beginTurn(id: unknown): StoppableTurn {
  const ctl = new AbortController();
  const known = isTurnId(id) && !running.has(id) ? id : null;
  let text = "", whole: string | null = null, at: number | null = null, over = false;
  const entry = { ctl, text: () => whole ?? text, onlyWords: false, next: false };
  if (known) {
    running.set(known, entry);
    if (early.delete(known)) ctl.abort(new ChatStopped());
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    clearTimeout(timer);
    if (at === null || over || ctl.signal.aborted) return;
    const left = at + LIMIT_GRACE_MS - Date.now();
    timer = setTimeout(() => { if (left > MAX_TIMER_MS) arm(); else ctl.abort(new ChatOutOfTime()); }, Math.min(MAX_TIMER_MS, Math.max(0, left)));
  };
  const limit: TurnLimit = {
    get at() { return at; },
    set(v) { at = v; arm(); },
    answered(t) { if (!ctl.signal.aborted) whole = t; },
  };
  return {
    limit,
    get stopped() { return ctl.signal.reason instanceof ChatStopped; },
    get outOfTime() { return ctl.signal.reason instanceof ChatOutOfTime; },
    get text() { return whole ?? text; },
    get onlyWords() { return entry.onlyWords; },
    set onlyWords(v) { entry.onlyWords = v; },
    hear(more) { if (!ctl.signal.aborted) { text += more; tellWatchers(known, text); giveWay(entry); } },
    run<T>(fn: () => T | Promise<T>): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        if (ctl.signal.aborted) { reject(ctl.signal.reason as Error); return; }
        const stop = () => reject(ctl.signal.reason as Error);
        ctl.signal.addEventListener("abort", stop, { once: true });
        limits.add(limit);
        void (async () => runWithLimit(limit, () => runStoppable(ctl.signal, fn)))().then(resolve, reject).finally(() => ctl.signal.removeEventListener("abort", stop));
      });
    },
    end() { over = true; clearTimeout(timer); limits.delete(limit); if (known && running.get(known) === entry) { running.delete(known); tellWatchers(known, whole ?? text, true); } },
  };
}
