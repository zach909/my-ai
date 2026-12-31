/**
 * What the agent is doing right now, step by step, and the way to stop it or talk to it while it works.
 *
 * A turn used to be silent until it was finished. Now every turn is a LiveTurn that says what it does as it does it:
 *
 *   start    the turn began (its conversation, agent and request)
 *   model    the model was asked (step n)
 *   text     what it is writing at the moment (only the newest is kept)
 *   tool     a tool was called, with what                tool-end   how it went, how long it took, the start of its result
 *   agent    a sub-agent started or finished             steer      the person added something while it worked
 *   answer   the answer                                  end        the turn is over, and why
 *
 * The page reads them from GET /api/workbench/events (server-sent events), the terminal draws them, and both can
 *   stop()   the turn ends now: the model stops at its next piece and nothing further is run
 *   steer()  what the person typed joins the job before its next step, so it can change course without starting again
 *
 * Saved passwords and anything that looks like a key are blanked before an event is kept. Everything is in memory only.
 */
import { randomBytes } from 'node:crypto';
import { redactSecrets as hidePasswords } from './passwords.js';
import { redactSecrets as hideKeys } from './text-utils.js';

export type LiveKind = 'start' | 'model' | 'text' | 'tool' | 'tool-end' | 'agent' | 'steer' | 'answer' | 'end';

export interface LiveEvent {
  seq: number;
  at: number;
  turn: string;
  session: string;
  type: LiveKind;
  /** The sub-agent it came from; empty for the turn itself. */
  by?: string;
  step?: number;
  tool?: string;
  args?: string;
  ok?: boolean;
  ms?: number;
  text?: string;
  agent?: string;
}
export type LiveBody = Omit<LiveEvent, 'seq' | 'at' | 'turn' | 'session'>;

const KEEP = 600, MAX_INBOX = 20, MAX_STEER = 8000;
const clean = (t: string, max: number): string => { const s = hideKeys(hidePasswords(t)); return s.length > max ? `${s.slice(0, max)}…` : s; };
/** A tool's arguments as one short line. */
export function argsLine(args: unknown, max = 300): string {
  if (args === undefined || args === null) return '';
  try { return clean(typeof args === 'string' ? args : JSON.stringify(args), max); } catch { return ''; }
}

/** What the loop and the sub-agents use: the turn itself, or one sub-agent's view of it. */
export interface LivePart {
  emit(e: LiveBody): void;
  readonly stopped: boolean;
  readonly signal: AbortSignal;
  /** What the person added since it was last asked (always empty for a sub-agent). */
  inbox(): string[];
  child(agent: string): LivePart;
  listen(): void;
}

export class LiveTurn implements LivePart {
  readonly id = randomBytes(5).toString('hex');
  readonly startedAt = Date.now();
  private waiting: string[] = [];
  private abort = new AbortController();
  private over = false;
  private reads = false;

  constructor(private hub: LiveTurns, readonly session: string, readonly agent: string, readonly prompt: string) {}

  emit(e: LiveBody): void { if (!this.over) this.hub.publish(this, e); }
  get stopped(): boolean { return this.abort.signal.aborted; }
  get signal(): AbortSignal { return this.abort.signal; }
  get done(): boolean { return this.over; }

  stop(): boolean { if (this.over || this.stopped) return false; this.abort.abort(); return true; }

  /** The loop says that it reads what is added. An engine that cannot take anything mid-job never does. */
  listen(): void { this.reads = true; }

  /** Add something the person said. False when the turn is over, nothing in it would read this, or too much is waiting. */
  steer(text: string): boolean {
    const t = text.trim().slice(0, MAX_STEER);
    if (this.over || this.stopped || !this.reads || !t || this.waiting.length >= MAX_INBOX) return false;
    this.waiting.push(t);
    this.emit({ type: 'steer', text: clean(t, 2000) });
    return true;
  }
  inbox(): string[] { return this.waiting.splice(0); }

  child(agent: string): LivePart {
    const parent = this;
    const part: LivePart = {
      // A sub-agent's own answer goes to the agent that asked for it, so it is shown as that agent's news.
      emit: (e) => parent.emit(e.type === 'answer' ? { ...e, type: 'agent', by: agent, text: e.text } : { ...e, by: e.by ?? agent }),
      get stopped() { return parent.stopped; },
      signal: parent.signal,
      inbox: () => [],
      listen: () => { /* a sub-agent hears only the agent that asked for it */ },
      child: (a) => parent.child(a),
    };
    return part;
  }

  end(ok: boolean, text = ''): void {
    if (this.over) return;
    this.hub.publish(this, { type: 'end', ok, ms: Date.now() - this.startedAt, text: clean(text, 400) });
    this.over = true;
    this.hub.forget(this);
  }
}

export class LiveTurns {
  private seq = 0;
  private kept: LiveEvent[] = [];
  private listeners = new Set<(e: LiveEvent) => void>();
  private turns = new Map<string, LiveTurn>();

  begin(o: { session: string; agent: string; prompt: string }): LiveTurn {
    const t = new LiveTurn(this, o.session, o.agent, o.prompt);
    this.turns.set(t.id, t);
    t.emit({ type: 'start', agent: o.agent, text: clean(o.prompt, 4000) });
    return t;
  }

  /** @internal */
  publish(t: LiveTurn, e: LiveBody): void {
    const ev: LiveEvent = { ...e, ...(e.text !== undefined ? { text: clean(e.text, 20_000) } : {}), seq: ++this.seq, at: Date.now(), turn: t.id, session: t.session };
    // Of what is being written only the newest text matters, so it does not push the steps out of what is kept.
    if (ev.type === 'text') this.kept = this.kept.filter(x => !(x.type === 'text' && x.turn === ev.turn && x.by === ev.by));
    this.kept.push(ev);
    if (this.kept.length > KEEP) this.kept.splice(0, this.kept.length - KEEP);
    for (const fn of this.listeners) { try { fn(ev); } catch { /* a page that went away never breaks a turn */ } }
  }
  /** @internal */
  forget(t: LiveTurn): void { this.turns.delete(t.id); this.kept = this.kept.filter(x => !(x.type === 'text' && x.turn === t.id)); }

  get lastSeq(): number { return this.seq; }
  since(seq: number): LiveEvent[] { return this.kept.filter(e => e.seq > seq); }
  subscribe(fn: (e: LiveEvent) => void): () => void { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }

  running(): LiveTurn[] { return [...this.turns.values()]; }
  /** The running turn with this id, or the running turn of this conversation; the newest one when nothing is given. */
  find(which?: string): LiveTurn | null {
    if (which) return this.turns.get(which) ?? this.running().reverse().find(t => t.session === which) ?? null;
    return this.running().pop() ?? null;
  }
}

let shared: LiveTurns | null = null;
/** The one the server's page and routes read. */
export const sharedLiveTurns = (): LiveTurns => (shared ??= new LiveTurns());
