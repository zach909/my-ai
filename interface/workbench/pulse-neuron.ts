/**
 * The pulsing neuron (owner, 2027-01-01): what makes the AI act by itself. Behind "Show more" in the chat page's plus menu.
 *
 *   It holds a pulse, from REST to THRESHOLD. What happens adds to it: a message, an event, the Pulse button.
 *   Above THRESHOLD it fires: one round of the AI's own work (AutonomyLoop.tick), with that loop's level, caps and checks.
 *   Not above it: nothing fires, and the neuron keeps what it has.
 *   The pulse fades all the time, half of it every HALF_LIFE_MS, towards 0 from both sides.
 *   After firing it rests: it drops to REST, below 0. Pulses then only bring it back up to 0, however strong, and from
 *   there it has to go over the top again.
 *   Autonomous off: there is no neuron. Switched on again, a new one starts at 0.
 *
 * It learns nothing, so it is not a net skill. Node built-ins and this repository's own modules only.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from '../../models && skills/core/atomic-write.js';
import { autonomyOn, isKilled, setAutonomous, sharedAutonomy, type AutonomyLoop } from './autonomy.js';
import { autonomyLoop } from './agent-executor.js';
import { workbenchRoot } from './paths.js';

export const THRESHOLD = 100;
export const REST = -50;
export const HALF_LIFE_MS = 5 * 60_000;
export const PULSES = { message: 25, event: 25, hand: 25 } as const;
/** Closer to 0 than this counts as 0: fading alone never quite gets there. */
const NEAR = 1;

export interface Pulse { v: number; at: number; resting: boolean }
export const still = (now: number): Pulse => ({ v: 0, at: now, resting: false });

/** The same neuron at `now`, with what faded since. */
export function faded(p: Pulse, now: number): Pulse {
  const v = p.v * 2 ** (-Math.max(0, now - p.at) / HALF_LIFE_MS);
  return Math.abs(v) < NEAR ? still(now) : { v, at: now, resting: p.resting };
}

/** One pulse at `now`. */
export function pulsed(p: Pulse, amount: number, now: number): { pulse: Pulse; fired: boolean } {
  const f = faded(p, now), v = f.v + amount;
  if (f.resting) return { pulse: v >= 0 ? still(now) : { ...f, v }, fired: false };
  return v > THRESHOLD ? { pulse: { v: REST, at: now, resting: true }, fired: true } : { pulse: { ...f, v }, fired: false };
}

type Round = Awaited<ReturnType<AutonomyLoop['tick']>>['did'];
interface Saved { pulse: Pulse; fires: number; firedAt?: number; did?: Round | 'working' | 'no-loop' | 'failed'; task?: string }
export interface NeuronStatus { autonomous: boolean; stopped: boolean; neuron: null | { value: number; threshold: number; rest: number; resting: boolean; fires: number; firedAt?: number; did?: Saved['did']; task?: string } }

export class PulseNeuron {
  private s: Saved;
  constructor(private readonly d: { dataDir?: string; round(): ReturnType<AutonomyLoop['tick']> | null; now?(): number }) { this.s = this.load(); }

  private get file(): string { return path.join(workbenchRoot(this.d.dataDir), 'pulse-neuron.json'); }
  private now(): number { return (this.d.now ?? Date.now)(); }
  private load(): Saved {
    try {
      const v = JSON.parse(readFileSync(this.file, 'utf8')) as Saved, p = v.pulse;
      if (Number.isFinite(p.v) && Number.isFinite(p.at) && p.v >= REST && p.v <= THRESHOLD) {
        // A round that was running when the app closed is not running any more.
        return { ...v, pulse: { v: p.v, at: p.at, resting: p.resting === true }, fires: Number(v.fires) || 0, did: v.did === 'working' ? 'failed' : v.did };
      }
    } catch { /* none yet */ }
    return { pulse: still(this.now()), fires: 0 };
  }
  private save(): void { try { writeJsonAtomic(this.file, this.s); } catch { /* it goes on from memory */ } }

  status(): NeuronStatus {
    const autonomous = autonomyOn(process.env, this.d.dataDir), { pulse, ...rest } = this.s, p = faded(pulse, this.now());
    return { autonomous, stopped: isKilled(this.d.dataDir), neuron: autonomous ? { value: Math.round(p.v), threshold: THRESHOLD, rest: REST, resting: p.resting, ...rest } : null };
  }

  /** Something happened. Returns whether the neuron fired. Nothing while autonomous is off or the stop switch is on. */
  pulse(kind: keyof typeof PULSES): boolean {
    if (!autonomyOn(process.env, this.d.dataDir) || isKilled(this.d.dataDir)) return false;
    const r = pulsed(this.s.pulse, PULSES[kind], this.now());
    this.s.pulse = r.pulse;
    if (r.fired) this.fire();
    this.save();
    return r.fired;
  }

  private fire(): void {
    const round = this.d.round();
    Object.assign(this.s, { fires: this.s.fires + 1, firedAt: this.now(), did: round ? 'working' : 'no-loop', task: undefined });
    const mine = this.s;
    const end = (did: Saved['did'], task?: string) => { if (this.s !== mine) return; mine.did = did; mine.task = task?.slice(0, 200); this.save(); };
    round?.then((r) => end(r.did, r.task ? r.task.title ?? r.task.text : undefined), () => end('failed'));
  }

  /** Autonomous on or off. Off takes the neuron away, and the AI's own rounds with it. */
  setAutonomous(on: boolean): NeuronStatus {
    if (on !== autonomyOn(process.env, this.d.dataDir)) {
      this.s = { pulse: still(this.now()), fires: 0 };
      this.save();
      setAutonomous(on, this.d.dataDir);
    }
    return this.status();
  }
}

let shared: PulseNeuron | null = null;
export const pulseNeuron = (): PulseNeuron => shared ??= new PulseNeuron({ dataDir: sharedAutonomy().dataDir, round: () => autonomyLoop()?.tick() ?? null });
