/**
 * /stop: end a reply while it is being written. The page gives each turn an id of its own, sends it with the message,
 * and sends it again to stop (POST /api/chat/stop). The person gets what was written so far at once. The work behind
 * the reply sees stopSignal() (ai-lane.ts): the open model stops at its next piece, and nothing further of that turn is
 * asked of it. Other work (another chat, a hive, a net skill being made) is not touched.
 */
import { runStoppable } from "./ai-lane.js";

/** What a stopped turn throws. */
export class ChatStopped extends Error {
  constructor() { super("the reply was stopped"); this.name = "ChatStopped"; }
}

const running = new Map<string, AbortController>();
/** Stops that came before their turn did: it stops as soon as it arrives. */
const early = new Set<string>();
const MAX_EARLY = 100;

export const isTurnId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{8,64}$/.test(v);

/** Stop the turn with this id. False when no such turn is running (it is over, or has not arrived yet). */
export function stopTurn(id: string): boolean {
  const turn = running.get(id);
  if (turn) { turn.abort(new ChatStopped()); return true; }
  early.add(id);
  if (early.size > MAX_EARLY) early.delete([...early][0]);
  return false;
}

/** One turn that can be stopped. */
export interface StoppableTurn {
  readonly stopped: boolean;
  /** The words of the reply written so far. */
  readonly text: string;
  /** Hear more words of the reply (an `onText`). */
  hear(text: string): void;
  /** Run a part of the turn. Rejects with ChatStopped the moment the turn is stopped, also when it already was. */
  run<T>(fn: () => T | Promise<T>): Promise<T>;
  end(): void;
}

/** Begin a turn. Without a usable id it runs as ever and cannot be stopped. */
export function beginTurn(id: unknown): StoppableTurn {
  const ctl = new AbortController();
  const known = isTurnId(id) && !running.has(id) ? id : null;
  if (known) {
    running.set(known, ctl);
    if (early.delete(known)) ctl.abort(new ChatStopped());
  }
  let text = "";
  return {
    get stopped() { return ctl.signal.aborted; },
    get text() { return text; },
    hear(more) { if (!ctl.signal.aborted) text += more; },
    run<T>(fn: () => T | Promise<T>): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        if (ctl.signal.aborted) { reject(ctl.signal.reason as Error); return; }
        const stop = () => reject(ctl.signal.reason as Error);
        ctl.signal.addEventListener("abort", stop, { once: true });
        void (async () => runStoppable(ctl.signal, fn))().then(resolve, reject).finally(() => ctl.signal.removeEventListener("abort", stop));
      });
    },
    end() { if (known && running.get(known) === ctl) running.delete(known); },
  };
}
