/**
 * Shell commands that run forever, for the agent's bash tool (agent-tools.ts), with the forever guesser on
 * (NEUROCLAW_FOREVER_GUESS=on; models && skills/core/forever-guess.ts).
 *
 *   guessed forever   started as a background job; after a short look (NEUROCLAW_FOREVER_PEEK_MS, 3 s) the AI gets
 *                     what it printed so far and a note: it runs forever, keep going. If it ends within the look
 *                     anyway, the AI just gets its output, and the guesser learns it was wrong.
 *   guessed to end    run and waited on as before, but watched: if it is still running after a few seconds and prints
 *                     something like "listening on", "ready in", "watching for file changes", it is left running as a
 *                     job instead of waited on until the time limit (and the guesser learns it runs forever).
 *   time limit        still stopped at the limit, as before; the guesser learns it ran past it.
 *
 * Jobs are kept here (at most MAX_JOBS running), read with job_output and stopped with job_stop, and all stopped
 * when NeuroClaw exits.
 *
 * Node built-ins and this repository's own modules only.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { whenStopped } from '../../models && skills/core/ai-lane.js';
import { foreverNote, READY_OUTPUT, sharedForeverGuesser, type ForeverGuess, type ForeverGuesser } from '../../models && skills/core/forever-guess.js';

export const MAX_JOBS = 16;
export const JOB_BUFFER = 64_000;
const SHOW_CHARS = 30_000;

export interface Job {
  id: number;
  command: string;
  startedAt: number;
  running: boolean;
  exit: string | null;
  /** Everything it printed, the last JOB_BUFFER characters. */
  out: string;
  /** How much of `out` the AI has already been shown (job_output gives what is new). */
  shown: number;
  dropped: number;
  child: ChildProcess;
  stoppedByUs: boolean;
}

const jobs = new Map<number, Job>();
let nextId = 1;

function killGroup(child: ChildProcess, sig: NodeJS.Signals = 'SIGTERM'): void {
  try { process.kill(-child.pid!, sig); } catch { try { child.kill(sig); } catch { /* already gone */ } }
}

let exitHooked = false;
function hookExit(): void {
  if (exitHooked) return;
  exitHooked = true;
  process.once('exit', () => { for (const j of jobs.values()) if (j.running) killGroup(j.child, 'SIGKILL'); });
}

export function startJob(command: string, cwd: string): Job {
  hookExit();
  const running = [...jobs.values()].filter(j => j.running);
  if (running.length >= MAX_JOBS) throw new Error(`${MAX_JOBS} background jobs are already running; stop one with job_stop first.`);
  // finished jobs the AI has read are forgotten so the list stays short
  for (const j of jobs.values()) if (!j.running && j.shown >= j.out.length && jobs.size > MAX_JOBS) jobs.delete(j.id);
  const child = spawn('/bin/bash', ['-c', command], { cwd, env: { ...process.env, PAGER: 'cat', GIT_PAGER: 'cat', TERM: 'dumb' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  const job: Job = { id: nextId++, command, startedAt: Date.now(), running: true, exit: null, out: '', shown: 0, dropped: 0, child, stoppedByUs: false };
  const add = (b: Buffer) => {
    job.out += b.toString('utf8');
    if (job.out.length > JOB_BUFFER) { const cut = job.out.length - JOB_BUFFER; job.out = job.out.slice(cut); job.shown = Math.max(0, job.shown - cut); job.dropped += cut; }
  };
  child.stdout!.on('data', add);
  child.stderr!.on('data', add);
  child.on('error', (e) => { job.out += `\nCould not start the shell: ${e.message}`; job.running = false; job.exit = 'could not start'; });
  child.on('close', (code, signal) => { job.running = false; job.exit = signal ? `ended by ${signal}` : `exit code ${code}`; });
  jobs.set(job.id, job);
  return job;
}

export function getJob(id: number): Job | undefined { return jobs.get(id); }
export function listJobs(): Job[] { return [...jobs.values()]; }

/** What the job printed since the AI last looked, and whether it is still running. */
export function jobOutput(id: number): string {
  const j = jobs.get(id);
  if (!j) return `[not done] No job ${id}. Jobs: ${listJobs().map(x => `${x.id} (${x.running ? 'running' : x.exit}) ${x.command.slice(0, 60)}`).join('; ') || 'none'}.`;
  const fresh = j.out.slice(j.shown);
  j.shown = j.out.length;
  const shown = fresh.length > SHOW_CHARS ? `[first part cut]\n${fresh.slice(-SHOW_CHARS)}` : fresh;
  const state = j.running ? `[job ${id} still running, ${Math.round((Date.now() - j.startedAt) / 1000)} s]` : `[job ${id} ${j.exit}]`;
  return `${shown.trimEnd() || '(nothing new)'}\n${state}`;
}

export async function jobStop(id: number): Promise<string> {
  const j = jobs.get(id);
  if (!j) return `[not done] No job ${id}.`;
  if (!j.running) return `Job ${id} had already ended (${j.exit}).`;
  j.stoppedByUs = true;
  killGroup(j.child, 'SIGTERM');
  const gone = await waitFor(j, 3000);
  if (!gone) { killGroup(j.child, 'SIGKILL'); await waitFor(j, 2000); }
  return `Stopped job ${id} (${j.command.slice(0, 80)}).`;
}

function waitFor(j: Job, ms: number): Promise<boolean> {
  if (!j.running) return Promise.resolve(true);
  return new Promise((resolve) => {
    const t = setTimeout(() => { j.child.off('close', done); resolve(false); }, ms);
    const done = () => { clearTimeout(t); resolve(true); };
    j.child.once('close', done);
  });
}

function finishText(j: Job, timedOut: number | null): string {
  let text = j.out;
  const cut = j.dropped > 0 ? `[first ${j.dropped} characters cut]\n` : '';
  if (text.length > SHOW_CHARS) text = text.slice(-SHOW_CHARS);
  const tail = timedOut !== null ? `[stopped after ${Math.round(timedOut / 1000)} s]` : `[${j.exit ?? 'ended'}]`;
  return `${cut}${text.trimEnd()}\n${tail}`.trim();
}

const peekMs = () => { const n = Number(process.env.NEUROCLAW_FOREVER_PEEK_MS); return Number.isFinite(n) && n >= 0 ? Math.min(n, 60_000) : 3000; };
/** How long a command guessed to end must run before output that says "I'm up and waiting" makes it a job. */
const readyAfterMs = () => { const n = Number(process.env.NEUROCLAW_FOREVER_READY_MS); return Number.isFinite(n) && n >= 0 ? n : 2000; };

export interface ForeverRun { text: string; job: number | null; guess: ForeverGuess }

/** Runs one shell command with the forever guesser: waited on, or left running as a job with a note for the AI. */
export async function runWithForeverGuess(command: string, cwd: string, timeoutMs: number, guesser: ForeverGuesser = sharedForeverGuesser()): Promise<ForeverRun> {
  const guess = guesser.guess(command);
  const job = startJob(command, cwd);
  const t0 = Date.now();

  if (guess.forever) {
    const ended = await waitFor(job, Math.min(peekMs(), timeoutMs));
    if (ended) {
      guesser.record(command, 'finished', Date.now() - t0, guess, 'ended during the look');
      job.shown = job.out.length;
      return { text: finishText(job, null), job: null, guess };
    }
    guesser.record(command, 'forever', Date.now() - t0, guess, 'still running after the look');
    const first = job.out.slice(0, SHOW_CHARS);
    job.shown = job.out.length;
    return { text: `${first.trimEnd()}${first.trim() ? '\n' : ''}${foreverNote(job.id, guess.why, 'guessed')}`, job: job.id, guess };
  }

  // guessed to end: wait, but watch for a program that says it is up and waiting
  return new Promise<ForeverRun>((resolve) => {
    let settled = false, free = (): void => undefined;
    const settle = (r: ForeverRun) => { if (settled) return; settled = true; clearTimeout(timer); clearInterval(tick); free(); job.child.off('close', onClose); resolve(r); };
    const onClose = () => {
      guesser.record(command, 'finished', Date.now() - t0, guess, 'ended');
      job.shown = job.out.length;
      settle({ text: finishText(job, null), job: null, guess });
    };
    const timer = setTimeout(() => {
      if (!job.running) return;
      job.stoppedByUs = true;
      job.child.off('close', onClose);
      killGroup(job.child, 'SIGKILL');
      guesser.record(command, 'forever', Date.now() - t0, guess, 'ran past the time limit');
      job.child.once('close', () => { job.shown = job.out.length; settle({ text: finishText(job, timeoutMs), job: null, guess }); });
      setTimeout(() => settle({ text: finishText(job, timeoutMs), job: null, guess }), 1000);
    }, timeoutMs);
    const tick = setInterval(() => {
      if (!job.running || Date.now() - t0 < readyAfterMs()) return;
      const m = job.out.slice(-4000).match(READY_OUTPUT);
      if (!m) return;
      guesser.record(command, 'forever', Date.now() - t0, guess, 'printed that it is up and waiting');
      const first = job.out.slice(0, SHOW_CHARS);
      job.shown = job.out.length;
      settle({ text: `${first.trimEnd()}\n${foreverNote(job.id, `it printed "${m[0]}" and kept running`, 'output')}`, job: job.id, guess });
    }, 250);
    // The reply was stopped or its time limit passed: the command ends with it. That says nothing about whether it runs forever, so nothing is recorded.
    free = whenStopped(() => {
      if (settled || !job.running) return;
      job.stoppedByUs = true;
      job.child.off('close', onClose);
      killGroup(job.child, 'SIGKILL');
      settle({ text: finishText(job, Date.now() - t0), job: null, guess });
    });
    if (settled) return;
    if (!job.running) onClose(); else job.child.once('close', onClose);
  });
}
