/**
 * The voice net skill at work: listens on this computer's microphone, opens the popup when it hears a wake phrase
 * ("hey assistant", "AI", "agent" once taught), and tells an open popup which other taught phrase it heard. Woken by
 * voice there is no popup to see: only the line around the screen (popup-window.ts showPopup), and the answer is spoken.
 *
 * Off until the owner turns it on. What it hears stays in memory for as long as one phrase lasts: no recording is kept,
 * sent or logged. For the phrases the owner teaches it keeps their sound prints (voice-net.ts) in `voice-skill.json`.
 *
 * The microphone is read through the recorder the system already has (parec, arecord or pw-record).
 * NEUROCLAW_MIC_COMMAND names another as a JSON list; it must write 16 kHz mono 16-bit samples to its output.
 */
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { aiSkillOn } from '../models && skills/core/ai-skill-switch.js';
import { findOnPath } from '../models && skills/core/app-catalog.js';
import { writeJsonAtomic } from '../models && skills/core/atomic-write.js';
import { baseDir } from '../models && skills/core/user-context.js';
import { VoiceLook, voiceLookParts } from '../models && skills/core/voice-look.js';
import { MAX_RECORDINGS, MIN_RECORDINGS, Segmenter, recognise, soundPrint, train, type SoundPrint, type VoiceNet, type VoicePhrase } from '../models && skills/core/voice-net.js';

/**
 * What a phrase does: opens the popup, or, while it is open, runs one of its actions (popup-actions.ts), writes its own
 * words into the box (`type`), asks what is in the box (`send`) or takes the last word out again (`undo`).
 */
interface Phrase extends VoicePhrase { say: string; does: string }
interface Data { version: 1; on: boolean; /** Take a screenshot and other info when woken (core/voice-look.ts). */ look: boolean; phrases: Phrase[]; others: SoundPrint[]; net: VoiceNet | null }
export interface LastHeard { seq: number; at: number; id: string; say: string; does: string; confidence: number }

export const WAKE = 'wake';
const DOES = /^(?:wake|type|send|undo|(?:entry|page|app):.{1,200})$/;
export const SUGGESTED_WAKE = ['hey assistant', 'AI', 'agent'];
const MAX_PHRASES = 60; const KEPT_HEARD = 20; const MAX_OTHERS = 20;
const LEVEL_MS = 100; const LEVEL_WAIT_MS = 2000; const TEACH_MS = 8000; const WAKE_REST_MS = 3000; const RETRY_MS = [2000, 5000, 15_000, 60_000];

export class VoiceSkillError extends Error {}

export function micCommand(env: NodeJS.ProcessEnv = process.env): string[] | null {
  if (env.NEUROCLAW_MIC_COMMAND) {
    try {
      const c = JSON.parse(env.NEUROCLAW_MIC_COMMAND) as unknown;
      if (Array.isArray(c) && c.length && c.every(x => typeof x === 'string')) return c as string[];
    } catch { /* not a list */ }
    return null;
  }
  const known = [
    ['parec', '--raw', '--format=s16le', '--rate=16000', '--channels=1', '--latency-msec=50'],
    ['arecord', '-q', '-t', 'raw', '-f', 'S16_LE', '-r', '16000', '-c', '1'],
    ['pw-record', '--rate', '16000', '--channels', '1', '--format', 's16', '-'],
  ];
  return known.find(c => findOnPath(c[0], env.PATH)) ?? null;
}

export class VoiceSkill {
  private data: Data | null = null;
  private mic: ChildProcess | null = null;
  private segmenter: Segmenter | null = null;
  private error = '';
  private retry: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  private last: LastHeard | null = null;
  /** The last few phrases heard, so a popup that asks twice a second misses none. */
  private heard: LastHeard[] = [];
  private lastPrint: SoundPrint | null = null;
  private lastSound: { at: number; known: boolean } | null = null;
  private seq = 0; private wokeAt = 0;
  private teaching: ((p: SoundPrint | null) => void) | null = null;
  private learning: Promise<void> = Promise.resolve();
  private stopped = false;

  /** The look around at a wake phrase, and beside a spoken question. */
  readonly look = new VoiceLook(voiceLookParts(() => this.d.on && this.d.look));

  constructor(private readonly o: { onWake: () => string | null; file?: string }) {}

  private file(): string { return this.o.file ?? path.join(baseDir(), 'voice-skill.json'); }
  private get d(): Data {
    if (this.data) return this.data;
    const empty: Data = { version: 1, on: false, look: true, phrases: [], others: [], net: null };
    try {
      const raw = existsSync(this.file()) ? JSON.parse(readFileSync(this.file(), 'utf8')) as Data : empty;
      this.data = Array.isArray(raw.phrases) ? { ...empty, ...raw } : empty;
    } catch { this.data = empty; }
    return this.data;
  }
  private save(): void { writeJsonAtomic(this.file(), this.d); }

  status() {
    return {
      on: this.d.on, look: this.d.look, looked: this.look.status(), listening: !!this.mic, error: this.error, recorder: micCommand()?.[0] ?? null,
      minRecordings: MIN_RECORDINGS, maxRecordings: MAX_RECORDINGS, suggested: SUGGESTED_WAKE,
      phrases: this.d.phrases.map(p => ({ id: p.id, say: p.say, does: p.does, recordings: p.prints.length, ready: !!this.d.net?.ids.includes(p.id) })),
      last: this.last, heard: this.heard, lastSound: this.lastSound, now: Date.now(),
    };
  }

  /** Called at start-up: listens again if it was left on. */
  start(): void { this.stopped = false; if (this.d.on) this.openMic(); }
  stop(): void { this.stopped = true; this.closeMic(); this.look.clear(); this.teaching?.(null); }

  /**
   * How loud somebody talks, 0 to 9, for the rim around the screen: 100 ms from now while there is talk, or 0 after two
   * quiet seconds. The page asks again at once, so nothing is sent while it is quiet. Only the number leaves.
   */
  async level(): Promise<number> {
    const end = Date.now() + LEVEL_WAIT_MS;
    if (this.segmenter) this.segmenter.peak = 0;
    for (;;) {
      await new Promise(r => setTimeout(r, LEVEL_MS));
      const seg = this.segmenter, peak = this.mic && seg ? seg.peak : 0;
      if (peak > 0) return Math.max(1, Math.round(peak * 9));
      if (this.stopped || Date.now() >= end) return 0;
    }
  }

  /** Whether it looks around when woken. */
  setLook(look: boolean): void { this.d.look = look; this.save(); if (!look) this.look.clear(); }

  setOn(on: boolean): void {
    if (on && !micCommand()) throw new VoiceSkillError('No recorder found. Install pulseaudio-utils (parec) or alsa-utils (arecord) from your system.');
    this.d.on = on;
    this.save();
    this.failures = 0;
    if (on) this.openMic(); else { this.look.clear(); if (!this.teaching) this.closeMic(); }
  }

  /**
   * Starts a spoken question by hand, with no wake phrase (owner, 2026-12-31: "Add voice start"). Turns listening on, and
   * leaves it on. False when it knows no words yet: it understands only what it was taught, so that comes first.
   * `here`: the popup asking is already on the screen, so none is opened.
   */
  begin(here: boolean): boolean {
    if (!this.d.phrases.some(p => p.does !== WAKE && this.d.net?.ids.includes(p.id))) return false;
    if (!this.d.on || !this.mic) this.setOn(true);
    this.wokeAt = Date.now();
    void this.look.take();
    const problem = here ? null : this.o.onWake();
    if (problem) throw new VoiceSkillError(problem);
    return true;
  }

  /** Waits for one utterance and keeps it as a recording of `say`. */
  async teach(say: unknown, does: unknown): Promise<{ recordings: number; ready: boolean }> {
    const name = typeof say === 'string' ? say.replace(/\s+/g, ' ').trim() : '';
    if (!name || name.length > 60) throw new VoiceSkillError('Give the phrase a name of 1 to 60 characters.');
    if (typeof does !== 'string' || !DOES.test(does)) throw new VoiceSkillError('Say what the phrase should do.');
    if (this.teaching) throw new VoiceSkillError('Already listening for a recording.');
    const had = this.d.phrases.find(p => p.say.toLowerCase() === name.toLowerCase());
    if (had && had.does !== does) throw new VoiceSkillError(`"${had.say}" already does something else. Forget it first.`);
    if (!had && this.d.phrases.length >= MAX_PHRASES) throw new VoiceSkillError(`At most ${MAX_PHRASES} phrases.`);
    const heard = new Promise<SoundPrint | null>(res => { this.teaching = res; });
    const timer = setTimeout(() => this.teaching?.(null), TEACH_MS);
    let print: SoundPrint | null = null;
    try { this.openMic(); print = await heard; }
    finally { clearTimeout(timer); this.teaching = null; if (!this.d.on) this.closeMic(); }
    if (!print) throw new VoiceSkillError(this.error || 'Nothing heard. Say the phrase once, then stay quiet for a moment.');
    let p = this.d.phrases.find(x => x.say.toLowerCase() === name.toLowerCase());
    if (!p) this.d.phrases.push(p = { id: randomBytes(5).toString('hex'), say: name, does, prints: [] });
    p.prints.push(print);
    if (p.prints.length > MAX_RECORDINGS) p.prints.shift();
    await this.learn();
    return { recordings: p.prints.length, ready: !!this.d.net?.ids.includes(p.id) };
  }

  async forget(id: string): Promise<boolean> {
    const n = this.d.phrases.length;
    this.d.phrases = this.d.phrases.filter(p => p.id !== id);
    if (this.d.phrases.length === n) return false;
    await this.learn();
    return true;
  }

  /** Forgets every phrase that ran something which is gone (a deleted database entry). */
  async forgetAction(does: string): Promise<void> {
    for (const p of this.d.phrases.filter(x => x.does === does)) await this.forget(p.id);
  }

  /** The last phrase it heard was not said: teach it that this sound is none of the phrases. */
  async notThat(): Promise<boolean> {
    if (!this.lastPrint) return false;
    this.d.others.push(this.lastPrint);
    if (this.d.others.length > MAX_OTHERS) this.d.others.shift();
    this.lastPrint = null; this.last = null; this.heard.pop();
    await this.learn();
    return true;
  }

  private learn(): Promise<void> {
    const job = this.learning.then(async () => {
      const net = await train(this.d.phrases.map(p => ({ id: p.id, prints: [...p.prints] })), [...this.d.others]);
      this.d.net = net;
      this.save();
    });
    this.learning = job.catch(() => undefined);
    return job;
  }

  private onUtterance(samples: Float32Array): void {
    const print = soundPrint(samples);
    if (this.teaching) { const t = this.teaching; this.teaching = null; t(print); return; }
    const net = this.d.net;
    if (!net || !this.d.on || !aiSkillOn('voice')) return;
    const h = recognise(net, this.d.phrases, print, this.d.others);
    const p = h.id ? this.d.phrases.find(x => x.id === h.id) : undefined;
    this.lastSound = { at: Date.now(), known: !!p };
    if (!p) return;
    this.lastPrint = print;
    this.last = { seq: ++this.seq, at: Date.now(), id: p.id, say: p.say, does: p.does, confidence: h.confidence };
    this.heard = [...this.heard, this.last].slice(-KEPT_HEARD);
    if (p.does === WAKE && Date.now() - this.wokeAt > WAKE_REST_MS) {
      this.wokeAt = Date.now();
      void this.look.take();
      this.error = this.o.onWake() ?? '';
    }
  }

  private openMic(): void {
    if (this.mic || this.stopped) return;
    if (this.retry) { clearTimeout(this.retry); this.retry = null; }
    const cmd = micCommand();
    if (!cmd) { this.error = 'No recorder found (parec, arecord or pw-record).'; this.teaching?.(null); return; }
    const seg = this.segmenter = new Segmenter(s => this.onUtterance(s));
    const child = spawn(cmd[0], cmd.slice(1), { stdio: ['ignore', 'pipe', 'pipe'] });
    this.mic = child;
    this.error = '';
    let odd: Buffer = Buffer.alloc(0); let said = '';
    child.stdout!.on('data', (chunk: Buffer) => {
      this.failures = 0;
      const b = odd.length ? Buffer.concat([odd, chunk]) : chunk;
      const n = b.length >> 1; const f = new Float32Array(n);
      for (let i = 0; i < n; i++) f[i] = b.readInt16LE(i * 2) / 32768;
      odd = Buffer.from(b.subarray(n * 2));
      seg.push(f);
    });
    child.stderr!.on('data', (c: Buffer) => { said = (said + c.toString()).slice(-300); });
    const ended = (why: string): void => {
      if (this.mic !== child) return; // closed on purpose
      this.mic = null;
      this.error = `The microphone stopped: ${why}`;
      this.teaching?.(null);
      if (!this.d.on || this.stopped) return;
      this.retry = setTimeout(() => { this.retry = null; this.openMic(); }, RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)]);
      this.retry.unref?.();
    };
    child.on('error', e => ended(e.message));
    child.on('close', code => ended(said.trim().split('\n').pop() || `${cmd[0]} ended (${code})`));
  }

  private closeMic(): void {
    if (this.retry) { clearTimeout(this.retry); this.retry = null; }
    const m = this.mic; this.mic = null;
    m?.kill('SIGTERM');
  }
}

let shared: VoiceSkill | null = null;
export const sharedVoiceSkill = (): VoiceSkill | null => shared;
export function setSharedVoiceSkill(v: VoiceSkill | null): void { shared = v; }
