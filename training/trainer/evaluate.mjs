// Scoring, split into small jobs so the main thread or any worker can run any part of it and the parts add up.
import { taskExamples } from './tracks.mjs';

const CHUNK_TASK = 12, CHUNK_TEXT = 6;

/** The examples of one split at one level, drawn once per process. */
export function examplesFor(track, level, split, n, fits, cache) {
  const key = `${track.id}|${level}|${split}|${n}`;
  if (!cache.has(key)) cache.set(key, track.kind === 'text' ? track.splits()[split] : taskExamples(track, level, split, n, fits));
  return cache.get(key);
}

/** Jobs for one track: index ranges of its examples, or of its text windows. */
export function jobsFor(track, level, split, n, windows, T) {
  const jobs = [];
  if (track.kind === 'text') {
    const bytes = track.splits()[split], total = Math.min(windows, Math.max(0, Math.floor((bytes.length - 1) / T)));
    for (let f = 0; f < total; f += CHUNK_TEXT) jobs.push({ track: track.id, level, split, n, from: f, to: Math.min(total, f + CHUNK_TEXT) });
    if (!jobs.length) jobs.push({ track: track.id, level, split, n, from: 0, to: 0 });
  } else {
    for (let f = 0; f < n; f += CHUNK_TASK) jobs.push({ track: track.id, level, split, n, from: f, to: Math.min(n, f + CHUNK_TASK) });
  }
  return jobs;
}

/** Run one job. Task: { ok, n, byTask }. Text: { sum, n } (summed nats over n bytes). */
export function runJob(model, track, job, cache) {
  const fits = (a, b) => model.fits(a, b);
  const ex = examplesFor(track, job.level, job.split, job.n, fits, cache);
  if (track.kind === 'text') {
    const T = model.T; let sum = 0, n = 0;
    for (let w = job.from; w < job.to; w++) { sum += model.windowLoss(ex.subarray(w * T, w * T + T + 1)); n += T; }
    return { sum, n };
  }
  let ok = 0, n = 0; const byTask = {};
  for (const e of ex.slice(job.from, job.to)) {
    const right = e.judge ? e.judge(model.generate(e.input, e.maxLen)) : model.exact(e.input, e.target);
    ok += right ? 1 : 0; n++;
    const b = (byTask[e.task] ??= [0, 0]); b[0] += right ? 1 : 0; b[1]++;
  }
  return { ok, n, byTask };
}

/** Add up the jobs of one track into { metric, score, n, byTask? }. */
export function combine(track, results) {
  if (track.kind === 'text') {
    const sum = results.reduce((a, r) => a + r.sum, 0), n = results.reduce((a, r) => a + r.n, 0);
    return { metric: 'nats/byte', score: n ? sum / n : NaN, n: n / 1 };
  }
  let ok = 0, n = 0; const bt = {};
  for (const r of results) { ok += r.ok; n += r.n; for (const [k, [a, b]] of Object.entries(r.byTask)) { const x = (bt[k] ??= [0, 0]); x[0] += a; x[1] += b; } }
  return { metric: 'accuracy', score: n ? ok / n : NaN, n, byTask: Object.fromEntries(Object.entries(bt).map(([k, [a, b]]) => [k, +(a / b).toFixed(3)])), counts: bt };
}
