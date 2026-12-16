// The trainer: trains the mesh on its own, where it is weakest, and keeps only what measurably helps.
//
// One round:
//   1. pick a track   the weakest one that is still paying off (see priority()); a track that keeps failing gets boring,
//                     so the trainer does not stare at something it cannot learn (the curiosity "noisy TV" rule)
//   2. train          `steps` optimiser steps; most of each batch is the chosen track, the rest replays the other tracks
//                     so learning one thing does not quietly erase another
//   3. measure        every active track on its VALIDATION split (never trained on)
//   4. keep or undo   keep the new weights only if the chosen track got better by at least its minimum gain AND no other
//                     track got worse by more than its tolerance; otherwise restore the weights from before the round
//   5. record         one line in the ledger (what was tried, the numbers on both sides, the verdict)
// A mastered level unlocks the next level of that track. The TEST split is sealed: it is only reported (`report()`),
// never used to choose or keep anything, so the gains it shows are not selected for.
//
// Plateau: after `plateauAfter` rounds in a row with nothing kept, the trainer says so plainly. It does not pretend.
// Owner's rule kept here: nothing in this file reads the chat or the mesh's next-message guesses; the trainer learns only
// from the tracks in tracks.mjs.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { MeshModel, makeConfig } from './model.mjs';
import { availableParallelism } from 'node:os';
import { builtinTaskTracks, builtinTextTracks, inboxTracks, trainStream } from './tracks.mjs';
import { jobsFor, runJob, combine } from './evaluate.mjs';
import { Pool } from './pool.mjs';

export const DEFAULTS = {
  size: 'small', seed: 1, steps: 60, batch: 16, lr: 0.004, warmup: 50,
  replayShare: 0.3,      // share of each batch spent on the other tracks
  valN: 48, testN: 96,   // examples per task-track split (fewer when the space is small)
  textWindows: 24,       // windows per text-track evaluation
  minGainAcc: 0.02, minGainLoss: 0.004,   // what counts as "better" on the chosen track
  tolAcc: 0.04, tolLoss: 0.02,            // how much worse any other track may get
  masteredAt: 0.95,      // val accuracy that unlocks the next level
  minValN: 12,           // a task level with fewer held-out questions than this is skipped (too small to measure)
  plateauAfter: 12,
  minLrScale: 1 / 16,   // the step size halves on each stall, down to this share of lr; a stall there is a plateau
  workers: undefined,   // worker threads; default: one per CPU core (1 = no workers, everything on this thread)
};

const clamp01 = (x) => Math.max(0, Math.min(1, x));

export class Trainer {
  constructor({ root, dir, util, options = {}, log = () => {} }) {
    this.root = root; this.dir = dir; this.util = util; this.log = log;
    this.o = { ...DEFAULTS, ...options };
    mkdirSync(dir, { recursive: true });
    this.files = { model: join(dir, 'model.json'), state: join(dir, 'state.json'), ledger: join(dir, 'ledger.jsonl'), inbox: join(dir, 'inbox') };
    mkdirSync(this.files.inbox, { recursive: true });
    this.state = existsSync(this.files.state) ? JSON.parse(readFileSync(this.files.state, 'utf8')) : { round: 0, tracks: {}, quietRounds: 0, baselineTest: null };
    this.model = existsSync(this.files.model) ? MeshModel.load(this.files.model, util) : new MeshModel(makeConfig(this.o.size), this.o.seed, util);
    this.loadTracks();
  }

  loadTracks() {
    const all = [...builtinTaskTracks(), ...builtinTextTracks(this.root, this.o), ...inboxTracks(this.files.inbox)];
    const only = this.o.tracks ? new Set(this.o.tracks) : null;
    this.tracks = all.filter((t) => t.kind !== 'broken' && (!only || only.has(t.id) || [...only].some((p) => p.endsWith('*') && t.id.startsWith(p.slice(0, -1)))));
    this.broken = all.filter((t) => t.kind === 'broken');
    this.evalCache = new Map();
    for (const t of this.tracks) this.state.tracks[t.id] ??= { level: 0, visits: 0, kept: 0, boredom: 1, progress: 0, val: null };
  }

  fits = (a, b) => this.model.fits(a, b);

  // ---------------------------------------------------------------- evaluation
  /** Start the worker threads (one per core by default). Call once before training; close() when done. */
  async ready() {
    const n = this.o.workers ?? availableParallelism();
    this.workerCount = n;
    if (n > 1 && !this.pool) this.pool = new Pool(this.model, n, { root: this.root, inbox: this.files.inbox });
  }
  async close() { if (this.pool) { await this.pool.close(); this.pool = null; } }

  /** Score `tracks` on one split. Returns { [id]: { score, metric, n, byTask? } }; score is accuracy for tasks (higher is
   *  better) or nats/byte for text (lower is better). The work is cut into jobs and spread over the workers. */
  async evaluateMany(tracks, split = 'val') {
    const jobs = [], owner = [];
    for (const t of tracks) {
      const n = split === 'test' ? (t.testN ?? this.o.testN) : (t.valN ?? this.o.valN), windows = split === 'test' ? this.o.textWindows * 2 : this.o.textWindows;
      for (const j of jobsFor(t, this.state.tracks[t.id].level, split, n, windows, this.model.T)) { jobs.push(j); owner.push(t); }
    }
    const results = this.pool ? await this.pool.evaluate(jobs) : jobs.map((j, i) => runJob(this.model, owner[i], j, this.evalCache));
    const out = {};
    for (const t of tracks) out[t.id] = combine(t, results.filter((_, i) => owner[i] === t));
    return out;
  }
  async evaluate(track, split = 'val') { return (await this.evaluateMany([track], split))[track.id]; }

  /** 0..1, how much is still to learn (1 = nothing yet). Text: share of a byte's entropy still unexplained (ln 256 = know nothing). */
  gap(track, r) {
    if (!r || !Number.isFinite(r.score)) return 1;
    return track.kind === 'text' ? clamp01(r.score / Math.log(256)) : clamp01(1 - r.score);
  }

  /** Better by enough? Worse by too much? Signed so positive is always good. */
  gain(track, before, after) { return track.kind === 'text' ? before.score - after.score : after.score - before.score; }
  minGain(track) { return track.kind === 'text' ? this.o.minGainLoss : this.o.minGainAcc; }
  /** How much worse a track may get before it counts as harmed: the fixed tolerance, or two standard errors of the
   *  measurement when that is larger (a 48-question score moves by chance; that is not damage). */
  tol(track, before) {
    if (track.kind === 'text') return this.o.tolLoss;
    const p = clamp01(before?.score ?? 0), n = Math.max(1, before?.n ?? 1);
    return Math.max(this.o.tolAcc, 2 * Math.sqrt(p * (1 - p) / n));
  }

  // ---------------------------------------------------------------- choosing
  /** The weakest track that is still paying off: gap x (a floor + recent learning progress) x boredom, plus a bonus for never tried. */
  priority(track) {
    const s = this.state.tracks[track.id];
    return this.gap(track, s.val) * (0.25 + 4 * s.progress) * s.boredom + (s.visits === 0 ? 1 : 0);
  }
  pick() {
    let best = null, bp = -Infinity;
    for (const t of this.tracks) {
      const v = this.state.tracks[t.id].val;
      if (v && t.kind === 'task' && v.n < this.o.minValN) continue;   // too few held-out questions to measure, even at its top level
      const p = this.priority(t); if (p > bp) { bp = p; best = t; }
    }
    return best;
  }

  // ---------------------------------------------------------------- training
  batchFor(track, streams, n) {
    const items = [];
    const others = this.tracks.filter((t) => t !== track);
    for (let i = 0; i < n; i++) {
      const t = others.length && Math.random() < this.o.replayShare ? others[Math.floor(Math.random() * others.length)] : track;
      const it = this.nextItem(t, streams);
      if (it) items.push(it);
    }
    return items;
  }
  nextItem(track, streams) {
    if (track.kind === 'text') {
      const tr = track.splits().train, T = this.model.T;
      if (tr.length < T + 2) return null;
      const s = Math.floor(Math.random() * (tr.length - T - 1));
      return { text: tr.subarray(s, s + T + 1) };
    }
    const level = this.state.tracks[track.id].level, key = `${track.id}|${level}`;
    if (!streams.has(key)) streams.set(key, trainStream(track, level, this.fits, 1 + this.state.round));
    const r = streams.get(key).next();
    return r.done ? null : { input: r.value.input, target: r.value.target };
  }
  async trainBatch(items) { return this.pool ? this.pool.trainBatch(items, this.lrNow()) : this.model.trainBatch(items, this.lrNow()); }
  /** Step size: warm-up, then the base rate times lrScale, which halves each time progress stalls (see round()). */
  lrNow() { const s = this.model.step; return this.o.lr * (this.state.lrScale ?? 1) * Math.min(1, (s + 1) / this.o.warmup); }

  /** Make sure every track has a validation score (the first round's "before"). */
  async measureAll() {
    let out;
    for (let pass = 0; pass < 8; pass++) {
      out = await this.evaluateMany(this.tracks, 'val');
      for (const t of this.tracks) this.state.tracks[t.id].val = out[t.id];
      // A level whose whole example space is so small that only a handful of questions are held out cannot be measured
      // (one question flips the score by 20-50%). Such a level moves straight up to the next one.
      const tiny = this.tracks.filter((t) => t.kind === 'task' && out[t.id].n < this.o.minValN && this.state.tracks[t.id].level + 1 < t.levels);
      if (!tiny.length) break;
      for (const t of tiny) { const st = this.state.tracks[t.id]; st.level++; st.progress = 0; st.boredom = 1; this.log({ note: `${t.id}: level ${st.level - 1} holds out only ${out[t.id].n} questions, too few to measure; moved to level ${st.level}` }); }
    }
    return out;
  }

  async round() {
    if (this.tracks.some((t) => !this.state.tracks[t.id].val)) await this.measureAll();
    const track = this.pick();
    if (!track) throw new Error('no track has enough held-out examples to measure (see minValN)');
    const st = this.state.tracks[track.id];
    const before = Object.fromEntries(this.tracks.map((t) => [t.id, this.state.tracks[t.id].val]));
    const snap = this.model.snapshot();
    const streams = new Map(), t0 = Date.now();
    let lossSum = 0, lossN = 0;
    for (let k = 0; k < this.o.steps; k++) {
      const l = await this.trainBatch(this.batchFor(track, streams, this.o.batch));
      if (Number.isFinite(l)) { lossSum += l; lossN++; }
    }
    const after = await this.evaluateMany(this.tracks, 'val');
    const g = this.gain(track, before[track.id], after[track.id]);
    // Harm, in units of each track's tolerance. A small slip on one track is allowed when the other tracks gained more
    // than it in total (learning shared structure moves everything a little); a slip of 3 tolerances or more never is.
    const others = this.tracks.filter((t) => t !== track && Number.isFinite(before[t.id]?.score) && Number.isFinite(after[t.id]?.score) && !(t.kind === 'task' && before[t.id].n < this.o.minValN));
    const rel = new Map(others.map((t) => [t, this.gain(t, before[t.id], after[t.id]) / this.tol(t, before[t.id])]));
    const net = [...rel.values()].reduce((a, b) => a + b, 0);
    const hurt = others.filter((t) => rel.get(t) < -1 && (net < 0 || rel.get(t) <= -3));
    const keep = g >= this.minGain(track) && hurt.length === 0;
    st.visits++;
    if (keep) {
      st.kept++; st.boredom = 1; st.progress = 0.7 * st.progress + 0.3 * Math.min(1, g * (track.kind === 'text' ? 10 : 1));
      for (const t of this.tracks) this.state.tracks[t.id].val = after[t.id];
      this.model.save(this.files.model);
      this.state.quietRounds = 0;
    } else {
      this.model.restore(snap);
      st.boredom *= 0.5; st.progress *= 0.7;
      this.state.quietRounds++;
      // Stalled at this step size: halve it and keep going (smaller steps often find gains bigger ones jump over).
      // Only when it is already at the floor does a stall count as a real plateau.
      if (this.state.quietRounds >= this.o.plateauAfter && (this.state.lrScale ?? 1) > this.o.minLrScale) {
        this.state.lrScale = (this.state.lrScale ?? 1) / 2; this.state.quietRounds = 0;
        for (const t of this.tracks) { const s = this.state.tracks[t.id]; s.boredom = 1; }
        this.lrHalved = true;
      }
    }
    for (const t of this.tracks) { const s = this.state.tracks[t.id]; if (t !== track) s.boredom = Math.min(1, s.boredom * 1.15); }
    let unlocked = null;
    const mastered = track.mastered ? track.mastered(after[track.id], st.level, this.o.masteredAt) : after[track.id].score >= this.o.masteredAt;
    if (keep && track.kind === 'task' && mastered && st.level + 1 < track.levels) {
      st.level++; unlocked = st.level; st.val = null; st.progress = 0;   // next level, measured fresh
    }
    this.state.round++;
    const entry = {
      at: new Date().toISOString(), round: this.state.round, track: track.id, level: unlocked != null ? unlocked - 1 : st.level,
      steps: this.o.steps, trainLoss: lossN ? +(lossSum / lossN).toFixed(4) : null, seconds: +((Date.now() - t0) / 1000).toFixed(1),
      before: +before[track.id].score.toFixed(4), after: +after[track.id].score.toFixed(4), metric: after[track.id].metric,
      gain: +g.toFixed(4), verdict: keep ? 'kept' : 'rolled back',
      reason: keep ? 'better on held-out validation, nothing else worse' : g < this.minGain(track) ? `not better by ${this.minGain(track)}` : `made worse: ${hurt.map((t) => t.id).join(', ')}`,
      ...(unlocked != null ? { unlockedLevel: unlocked } : {}), modelStep: this.model.step,
      ...(this.lrHalved ? { lrHalvedTo: +(this.o.lr * this.state.lrScale).toFixed(6) } : {}),
    };
    this.lrHalved = false;
    appendFileSync(this.files.ledger, JSON.stringify(entry) + '\n');
    this.saveState();
    this.log(entry);
    return entry;
  }

  plateaued() { return this.state.quietRounds >= this.o.plateauAfter; }

  saveState() {
    writeFileSync(this.files.state + '.tmp', JSON.stringify(this.state, null, 1)); renameSync(this.files.state + '.tmp', this.files.state);
  }

  /** Run until `rounds` rounds, `minutes` minutes, or a plateau. */
  async run({ rounds = Infinity, minutes = Infinity, stopOnPlateau = true } = {}) {
    const end = Date.now() + minutes * 60_000, done = [];
    await this.ready();
    if (!this.state.baselineTest) { this.state.baselineTest = await this.testScores(); this.saveState(); }
    for (let i = 0; i < rounds && Date.now() < end; i++) {
      done.push(await this.round());
      if (stopOnPlateau && this.plateaued()) break;
    }
    return done;
  }

  /** The sealed test split, every track. Reported only. */
  async testScores() {
    const res = await this.evaluateMany(this.tracks, 'test'), out = {};
    for (const t of this.tracks) { const r = res[t.id]; out[t.id] = { level: this.state.tracks[t.id].level, metric: r.metric, score: r.score, n: r.n, byTask: r.byTask }; }
    return out;
  }

  /** Plain-words summary: per track, sealed-test score at the start and now, plus the trainer's own state. */
  async report() {
    const now = await this.testScores(), base = this.state.baselineTest || {};
    const rows = this.tracks.map((t) => {
      const s = this.state.tracks[t.id], b = base[t.id], n = now[t.id];
      const comparable = b && b.level === n.level;
      return { track: t.id, level: s.level, metric: n.metric, start: comparable ? b.score : null, now: n.score, n: n.n, kept: s.kept, tried: s.visits, byTask: n.byTask };
    });
    return { round: this.state.round, modelStep: this.model.step, params: this.model.params(), plateau: this.plateaued(), quietRounds: this.state.quietRounds, rows, broken: this.broken.map((b) => ({ id: b.id, why: b.describe })) };
  }
}
