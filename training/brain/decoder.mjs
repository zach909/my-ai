/**
 * The brain-signal decoder: a small net that reads a few seconds of real EEG and says which of a few things the person
 * was imagining. Owner's request, 2026-12-15: "I want to talk to the brain with my brain, it responds talking, and I talk
 * back using my brain. Try to train the AI to do this."
 *
 * What a headset can honestly carry: not sentences. Consumer and research EEG can tell apart a few imagined actions
 * (left hand, right hand, both feet) a bit better than chance, person by person. So the decoder's job is a CHOICE
 * between two or three options, which mind-chat.mjs turns into a conversation (pick one of two replies, yes or no).
 *
 * Data: PhysioNet EEG Motor Movement/Imagery (eegmmidb, 109 people, 64 channels, 160 Hz, ODC-By licence). Runs 4, 8, 12:
 * imagine opening and closing the LEFT (T1) or RIGHT (T2) fist; runs 6, 10, 14: imagine both FISTS (T1) or both FEET
 * (T2); T0 is rest. `fetch` downloads them with Node's own fetch; nothing third party reads or runs them.
 *
 * Features: for every channel, the log power in the mu (8-13 Hz) and beta (13-30 Hz) bands over a 2-second window from
 * 0.5 s after the cue (imagined movement lowers mu/beta power over the opposite side's motor cortex). The net: the same
 * small softmax reader the EEG interpreter uses (training/senses/eeg.mjs), with L2. Scores are always on people or
 * trials it never trained on, next to chance:
 *   within    each person on their own: train on two of their runs, test on the third (the honest "after a short
 *             calibration" number)
 *   across    train on some people, test on people it has never seen (the "works out of the box" number; usually worse)
 *
 * That first reader is kept as --method bandpower; the default is now --method fbcsp (further down, and csp.mjs), which
 * scores far better on the same data (training/brain/RESULTS.md).
 *
 *   node training/brain/decoder.mjs fetch --data ~/.neuroclaw/eeg/eegmmidb          (all 109 people, ~3.2 GB)
 *   node training/brain/decoder.mjs train --data ~/.neuroclaw/eeg/eegmmidb --task lr --out decoder.json
 * --task lr (left vs right fist), lrr (left, right, rest), ff (fists vs feet)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { readEDF } from './edf.mjs';
import { fitReader, readWith } from '../senses/eeg.mjs';
import { FILTER_BANK, covariances, fitCSP, cspFeatures, fitLDA, readLDA, alignment, applyAlignment } from './csp.mjs';

export const BANDS = [[8, 13], [13, 30]];
export const WINDOW = { start: 0.5, seconds: 2 };
export const TASKS = {
  lr: { runs: [4, 8, 12], classes: ['left', 'right'], map: { T1: 'left', T2: 'right' } },
  lrr: { runs: [4, 8, 12], classes: ['rest', 'left', 'right'], map: { T0: 'rest', T1: 'left', T2: 'right' } },
  ff: { runs: [6, 10, 14], classes: ['fists', 'feet'], map: { T1: 'fists', T2: 'feet' } },
};

const cleanLabel = (l) => l.replace(/\./g, '').trim();

/** Log band power of one channel's window, by a plain DFT restricted to the band's bins (windows are short). */
export function bandPower(x, rate, [lo, hi]) {
  const n = x.length; let mean = 0; for (const v of x) mean += v / n;
  let p = 0, bins = 0;
  for (let k = Math.ceil(lo * n / rate); k <= Math.floor(hi * n / rate); k++) {
    let re = 0, im = 0;
    for (let t = 0; t < n; t++) {
      const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * t / (n - 1));   // Hann window
      const v = (x[t] - mean) * w, a = 2 * Math.PI * k * t / n;
      re += v * Math.cos(a); im -= v * Math.sin(a);
    }
    p += (re * re + im * im) / n; bins++;
  }
  return Math.log(1e-12 + p / Math.max(1, bins));
}

/** Features of one window: [channel][band] log powers, in `channels` order. `win[c]` is channel c's samples. */
export function features(win, rate, bands = BANDS) {
  const f = [];
  for (const x of win) for (const b of bands) f.push(bandPower(x, rate, b));
  return f;
}

/** Cut a recording into labelled windows after each cue. */
export function epochs(edf, map, { start = WINDOW.start, seconds = WINDOW.seconds } = {}) {
  const rate = edf.signals[0].rate, len = Math.round(seconds * rate), out = [];
  for (const a of edf.annotations) {
    const label = map[a.text.trim()];
    if (!label) continue;
    const from = Math.round((a.onset + start) * rate);
    if (from + len > edf.signals[0].data.length) continue;
    out.push({ label, win: edf.signals.map((s) => s.data.subarray(from, from + len)) });
  }
  return { rate, channels: edf.signals.map((s) => cleanLabel(s.label)), epochs: out };
}

const pad = (n, w) => String(n).padStart(w, '0');
export const runFile = (dir, s, r) => join(dir, `S${pad(s, 3)}`, `S${pad(s, 3)}R${pad(r, 2)}.edf`);
export const runURL = (s, r) => `https://physionet.org/files/eegmmidb/1.0.0/S${pad(s, 3)}/S${pad(s, 3)}R${pad(r, 2)}.edf`;
/** PhysioNet's own copy of the same files on AWS Open Data (used when physionet.org is unreachable). */
export const mirrorURL = (s, r) => `https://physionet-open.s3.amazonaws.com/eegmmidb/1.0.0/S${pad(s, 3)}/S${pad(s, 3)}R${pad(r, 2)}.edf`;

/** Download the runs the tasks need for some subjects (skips files already there). */
export async function fetchRuns(dir, subjects, runs, log = () => {}) {
  for (const s of subjects) for (const r of runs) {
    const f = runFile(dir, s, r);
    if (existsSync(f)) continue;
    let res = null, why = '';
    for (const url of [runURL(s, r), mirrorURL(s, r)]) {
      try { res = await fetch(url); if (res.ok) break; why = `${url}: HTTP ${res.status}`; } catch (e) { why = `${url}: ${e.message}`; }
      res = null;
    }
    if (!res) throw new Error(why);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, Buffer.from(await res.arrayBuffer()));
    log(`fetched S${pad(s, 3)}R${pad(r, 2)}`);
  }
}

/** Every subject's labelled feature rows, per run. */
export function loadSubjects(dir, subjects, task) {
  const t = TASKS[task], data = [];
  for (const s of subjects) {
    const runs = [];
    for (const r of t.runs) {
      const f = runFile(dir, s, r);
      if (!existsSync(f)) continue;
      const ep = epochs(readEDF(readFileSync(f)), t.map);
      runs.push({ run: r, channels: ep.channels, rate: ep.rate, rows: ep.epochs.map((e) => ({ y: t.classes.indexOf(e.label), x: features(e.win, ep.rate) })) });
    }
    if (runs.length) data.push({ subject: s, runs });
  }
  return data;
}

const acc = (r, rows) => rows.length ? rows.filter((w) => { const p = readWith(r, w.x); return p.indexOf(Math.max(...p)) === w.y; }).length / rows.length : NaN;
const majority = (train, test, C) => { const c = Array.from({ length: C }, (_, k) => train.filter((w) => w.y === k).length); const k = c.indexOf(Math.max(...c)); return test.filter((w) => w.y === k).length / Math.max(1, test.length); };
const fit = (rows, C) => fitReader(rows.map((w) => w.x), rows.map((w) => w.y), C, { epochs: 400, lr: 0.3, l2: 0.02 });

/** Within each person: leave one run out. Across people: hold out every 4th subject. */
export function evaluate(data, task) {
  const C = TASKS[task].classes.length, within = [];
  for (const d of data) {
    if (d.runs.length < 2) continue;
    let right = 0, n = 0, base = 0;
    for (let k = 0; k < d.runs.length; k++) {
      const train = d.runs.filter((_, i) => i !== k).flatMap((r) => r.rows), test = d.runs[k].rows;
      const r = fit(train, C);
      right += acc(r, test) * test.length; base += majority(train, test, C) * test.length; n += test.length;
    }
    within.push({ subject: d.subject, acc: right / n, majority: base / n, n });
  }
  const held = data.filter((_, i) => i % 4 === 3), seen = data.filter((_, i) => i % 4 !== 3);
  const trainRows = seen.flatMap((d) => d.runs.flatMap((r) => r.rows)), testRows = held.flatMap((d) => d.runs.flatMap((r) => r.rows));
  const across = trainRows.length && testRows.length ? (() => { const r = fit(trainRows, C); return { acc: acc(r, testRows), majority: majority(trainRows, testRows, C), n: testRows.length, people: held.map((d) => d.subject) }; })() : null;
  const mean = within.length ? within.reduce((a, w) => a + w.acc, 0) / within.length : NaN;
  const meanBase = within.length ? within.reduce((a, w) => a + w.majority, 0) / within.length : NaN;
  // A person "can use it" when their own score clears chance by a margin a coin would rarely reach (2 standard errors).
  const usable = within.filter((w) => w.acc - w.majority > 2 * Math.sqrt(0.25 / w.n)).length;
  return { task, classes: TASKS[task].classes, within, withinMean: mean, withinMajority: meanBase, usable, people: within.length, across };
}

/** The decoder file mind-chat reads: channels, bands, window, and a reader trained on everyone given. */
export function trainDecoder(data, task) {
  const C = TASKS[task].classes.length, rows = data.flatMap((d) => d.runs.flatMap((r) => r.rows));
  const first = data[0].runs[0];
  return { format: 'neuroclaw-eeg-decoder', version: 1, task, classes: TASKS[task].classes, channels: first.channels, rate: first.rate,
    bands: BANDS, window: WINDOW, reader: fit(rows, C), trainedOn: data.map((d) => d.subject), made: new Date().toISOString() };
}

// ---------------------------------------------------------------- the FBCSP decoder (default since 2026-12-15)
/**
 * Scored on all 109 PhysioNet people the band-power reader above was barely above chance (left/right: 56.6% within a
 * person, 50.1% on people it never saw). The FBCSP decoder (csp.mjs) reads the 21 channels over the motor strip,
 * 3.5 s from 0.5 s after the cue, eight bands from 4 to 40 Hz, two CSP pairs per band and a shrinkage LDA. It also
 * learns from the REAL-movement runs (3, 7, 11 / 5, 9, 13): moving and imagining a hand change the same rhythms, and
 * it triples the training data. It only ever TESTS on imagined runs. Results: training/brain/RESULTS.md.
 */
export const MOTOR = ['FC5', 'FC3', 'FC1', 'FCz', 'FC2', 'FC4', 'FC6', 'C5', 'C3', 'C1', 'Cz', 'C2', 'C4', 'C6', 'CP5', 'CP3', 'CP1', 'CPz', 'CP2', 'CP4', 'CP6'];
export const FBCSP = { window: { start: 0.5, seconds: 3.5 }, pairs: 2, ownWeight: 5 };
export const MOVED_RUNS = { lr: [3, 7, 11], lrr: [3, 7, 11], ff: [5, 9, 13] };
const findChannel = (labels, name) => labels.findIndex((l) => cleanLabel(l).toLowerCase() === name.toLowerCase());

/** Per person: imagined runs (each a list of { y, covs }), moved trials, all aligned with that person's own mean. */
export function loadTrials(dir, subjects, task, { channels = MOTOR, window = FBCSP.window, moved = true, log = () => {} } = {}) {
  const t = TASKS[task], out = [];
  for (const s of subjects) {
    const runs = [], ex = [];
    for (const r of [...t.runs, ...(moved ? MOVED_RUNS[task] : [])]) {
      const f = runFile(dir, s, r);
      if (!existsSync(f)) continue;
      const ep = epochs(readEDF(readFileSync(f)), t.map, window), idx = channels.map((c) => findChannel(ep.channels, c));
      if (idx.some((i) => i < 0)) continue;
      const trials = ep.epochs.map((e) => ({ y: t.classes.indexOf(e.label), covs: covariances(idx.map((i) => e.win[i]), ep.rate) }));
      (t.runs.includes(r) ? runs : ex).push(...(t.runs.includes(r) ? [trials] : trials));
    }
    if (!runs.length) continue;
    const n = channels.length, R = alignment([...runs.flat(), ...ex], n);
    out.push({ subject: s, n, runs: runs.map((r) => applyAlignment(r, R, n)), moved: applyAlignment(ex, R, n) });
    log(`loaded S${pad(s, 3)}`);
  }
  return out;
}

const fitFB = (trials, C, n) => { const filters = fitCSP(trials, C, n, { pairs: FBCSP.pairs }); return { filters, lda: fitLDA(trials.map((t) => cspFeatures(t.covs, filters, n)), trials.map((t) => t.y), C) }; };
const predict = (m, trials, n) => trials.map((t) => ({ y: t.y, p: readLDA(m.lda, cspFeatures(t.covs, m.filters, n)) }));

/**
 * Three honest scores, each on imagined trials the decoder never trained on:
 *   own     each person alone: train on two imagined runs (+ their moved runs), test on the third
 *   unseen  people it never saw (4 groups; train on the other three groups). Their recordings are still lined up with
 *           their own unlabelled trials, which a live session gets from a one-minute warm-up.
 *   pooled  everyone else in the other three groups plus the person's own two runs (counted 5x), test on the third
 */
export function evaluateFBCSP(data, task, log = () => {}) {
  const C = TASKS[task].classes.length, n = data[0].n, res = { own: [], unseen: [], pooled: [] };
  for (const d of data) for (let k = 0; k < d.runs.length; k++) {
    if (d.runs.length < 2) break;
    res.own.push(...predict(fitFB([...d.runs.filter((_, i) => i !== k).flat(), ...d.moved], C, n), d.runs[k], n).map((o) => ({ ...o, s: d.subject })));
  }
  log('own done');
  for (let f = 0; f < 4; f++) {
    const pool = data.filter((_, i) => i % 4 !== f).flatMap((d) => [...d.runs.flat(), ...d.moved]), held = data.filter((_, i) => i % 4 === f);
    if (!pool.length || !held.length) continue;
    const m = fitFB(pool, C, n);
    for (const d of held) {
      res.unseen.push(...predict(m, d.runs.flat(), n).map((o) => ({ ...o, s: d.subject })));
      for (let k = 0; k < d.runs.length && d.runs.length >= 2; k++) {
        const own = [...d.runs.filter((_, i) => i !== k).flat(), ...d.moved];
        res.pooled.push(...predict(fitFB([...pool, ...Array.from({ length: FBCSP.ownWeight }, () => own).flat()], C, n), d.runs[k], n).map((o) => ({ ...o, s: d.subject })));
      }
    }
    log(`group ${f + 1}/4 done`);
  }
  const chance = 1 / C, ok = (o) => o.p.indexOf(Math.max(...o.p)) === o.y, report = { task, classes: TASKS[task].classes, chance, people: data.length };
  for (const [k, rows] of Object.entries(res)) {
    if (!rows.length) continue;
    const per = [...new Set(rows.map((o) => o.s))].map((s) => { const r = rows.filter((o) => o.s === s); return { subject: s, acc: r.filter(ok).length / r.length, n: r.length }; });
    const sorted = per.map((w) => w.acc).sort((a, b) => a - b);
    report[k] = {
      mean: per.reduce((a, w) => a + w.acc, 0) / per.length, median: sorted[sorted.length >> 1], top10: sorted[Math.floor(sorted.length * 0.9)], best: sorted.at(-1),
      // "clearly above chance": the person's score beats chance by 2 standard errors of a coin over their trial count
      usable: per.filter((w) => w.acc - chance > 2 * Math.sqrt(chance * (1 - chance) / w.n)).length,
      // when it waits until it is sure: accuracy on the trials it would act on, and how many those are
      sure: [0.6, 0.7, 0.8].map((t) => { const r = rows.filter((o) => Math.max(...o.p) >= t); return { at: t, acc: r.filter(ok).length / Math.max(1, r.length), share: r.length / rows.length }; }),
      per,
    };
  }
  return report;
}

/** The decoder file mind-chat reads, trained on everyone given (imagined + moved runs). */
export function trainFBCSP(data, task, rate = 160) {
  const C = TASKS[task].classes.length, n = data[0].n, m = fitFB(data.flatMap((d) => [...d.runs.flat(), ...d.moved]), C, n);
  return { format: 'neuroclaw-eeg-decoder', version: 2, method: 'fbcsp', task, classes: TASKS[task].classes, channels: MOTOR, rate,
    bands: FILTER_BANK, window: FBCSP.window, filters: m.filters, lda: m.lda, trainedOn: data.map((d) => d.subject), made: new Date().toISOString() };
}

/** A new person's alignment, from windows of their EEG (labels not needed): the one-minute warm-up. */
export function warmup(dec, windows, rate = dec.rate) {
  const trials = windows.map((w) => ({ covs: covariances(w, rate, dec.bands) }));
  return alignment(trials, dec.channels.length);
}

/**
 * Decode one window with a saved decoder: { label, sure, probs }. `win[c]` follows decoder.channels.
 * An FBCSP decoder wants `align` from warmup() (without it, it reads the raw head and is close to chance on new people).
 */
export function decode(dec, win, rate = dec.rate, align = null) {
  let p;
  if (dec.method === 'fbcsp') {
    const n = dec.channels.length; let t = { covs: covariances(win, rate, dec.bands) };
    if (align) [t] = applyAlignment([t], align, n);
    p = readLDA(dec.lda, cspFeatures(t.covs, dec.filters, n));
  } else p = readWith(dec.reader, features(win, rate, dec.bands));
  const k = p.indexOf(Math.max(...p));
  return { label: dec.classes[k], sure: +p[k].toFixed(3), probs: Object.fromEntries(dec.classes.map((c, i) => [c, +p[i].toFixed(3)])) };
}

const range = (s) => { const out = []; for (const part of String(s).split(',')) { const [a, b] = part.split('-').map(Number); for (let i = a; i <= (b ?? a); i++) out.push(i); } return out; };

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2), cmd = args[0];
  const opt = (k, f) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : f; };
  const { homedir } = await import('node:os');
  const dir = opt('data', join(homedir(), '.neuroclaw', 'eeg', 'eegmmidb')), subjects = range(opt('subjects', '1-109')), task = opt('task', 'lr');
  const method = opt('method', 'fbcsp'), pct = (x) => `${(x * 100).toFixed(1)}%`;
  if (cmd === 'fetch') {
    const runs = [...new Set([...Object.values(TASKS).flatMap((t) => t.runs), ...Object.values(MOVED_RUNS).flat()])];
    await fetchRuns(dir, subjects, runs, (l) => console.log(l));
  } else if ((cmd === 'train' || cmd === 'eval') && method === 'fbcsp') {
    const t0 = Date.now(), data = loadTrials(dir, subjects, task);
    if (!data.length) { console.error(`no recordings in ${dir}: run fetch first`); process.exit(2); }
    const out = opt('out');
    const ev = cmd === 'eval' || !args.includes('--no-eval') ? evaluateFBCSP(data, task, (l) => console.error(l)) : null;
    if (ev) {
      console.log(`task ${task} (${ev.classes.join(' vs ')}), FBCSP, ${ev.people} people, chance ${pct(ev.chance)}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
      const names = { own: 'each person alone (2 runs -> 3rd)', unseen: 'people it never saw', pooled: 'everyone else + own 2 runs -> 3rd' };
      for (const k of ['own', 'unseen', 'pooled']) if (ev[k]) {
        const r = ev[k];
        console.log(`${names[k]}: mean ${pct(r.mean)}, median ${pct(r.median)}, top 10% >= ${pct(r.top10)}, best ${pct(r.best)}; ${r.usable}/${r.per.length} people clearly above chance`);
        console.log('   when sure: ' + r.sure.map((x) => `>=${x.at}: ${pct(x.acc)} on ${pct(x.share)} of trials`).join('; '));
      }
      if (args.includes('--json')) console.log(JSON.stringify(ev));
    }
    if (out) { writeFileSync(out, JSON.stringify({ ...trainFBCSP(data, task), evaluation: ev && Object.fromEntries(Object.entries(ev).map(([k, v]) => [k, v && v.per ? { ...v, per: undefined } : v])) })); console.log(`saved the decoder to ${out}`); }
  } else if (cmd === 'train' || cmd === 'eval') {
    const t0 = Date.now(), data = loadSubjects(dir, subjects, task);
    if (!data.length) { console.error(`no recordings in ${dir}: run fetch first`); process.exit(2); }
    const ev = evaluate(data, task);
    console.log(`task ${task} (${ev.classes.join(' vs ')}), ${ev.people} people, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    console.log(`within each person (train on 2 runs, test on the 3rd): mean ${pct(ev.withinMean)}, most-common-answer ${pct(ev.withinMajority)}; ${ev.usable}/${ev.people} people clearly above chance`);
    for (const w of ev.within) console.log(`  S${pad(w.subject, 3)} ${pct(w.acc)} (chance ${pct(w.majority)}, ${w.n} trials)`);
    if (ev.across) console.log(`across people (never seen: ${ev.across.people.join(', ')}): ${pct(ev.across.acc)} (chance ${pct(ev.across.majority)}, ${ev.across.n} trials)`);
    const out = opt('out');
    if (out) { writeFileSync(out, JSON.stringify({ ...trainDecoder(data, task), evaluation: ev })); console.log(`saved the decoder to ${out}`); }
    if (args.includes('--json')) console.log(JSON.stringify(ev));
  } else {
    console.log('usage: decoder.mjs fetch|train|eval [--subjects 1-109] [--data DIR] [--task lr|lrr|ff] [--method fbcsp|bandpower] [--out decoder.json] [--no-eval]');
  }
}
