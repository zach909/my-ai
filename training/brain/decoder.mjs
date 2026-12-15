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
 *   node training/brain/decoder.mjs fetch --subjects 1-20 --data ~/.neuroclaw/eeg/eegmmidb
 *   node training/brain/decoder.mjs train --subjects 1-20 --data ~/.neuroclaw/eeg/eegmmidb --task lr --out decoder.json
 * --task lr (left vs right fist), lrr (left, right, rest), ff (fists vs feet)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { readEDF } from './edf.mjs';
import { fitReader, readWith } from '../senses/eeg.mjs';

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

/** Download the runs the tasks need for some subjects (skips files already there). */
export async function fetchRuns(dir, subjects, runs, log = () => {}) {
  for (const s of subjects) for (const r of runs) {
    const f = runFile(dir, s, r);
    if (existsSync(f)) continue;
    const res = await fetch(runURL(s, r));
    if (!res.ok) throw new Error(`${runURL(s, r)}: HTTP ${res.status}`);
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

/** Decode one window with a saved decoder: { label, sure, probs }. `win[c]` follows decoder.channels. */
export function decode(dec, win, rate = dec.rate) {
  const p = readWith(dec.reader, features(win, rate, dec.bands)), k = p.indexOf(Math.max(...p));
  return { label: dec.classes[k], sure: +p[k].toFixed(3), probs: Object.fromEntries(dec.classes.map((c, i) => [c, +p[i].toFixed(3)])) };
}

const range = (s) => { const out = []; for (const part of String(s).split(',')) { const [a, b] = part.split('-').map(Number); for (let i = a; i <= (b ?? a); i++) out.push(i); } return out; };

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2), cmd = args[0];
  const opt = (k, f) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : f; };
  const { homedir } = await import('node:os');
  const dir = opt('data', join(homedir(), '.neuroclaw', 'eeg', 'eegmmidb')), subjects = range(opt('subjects', '1-20')), task = opt('task', 'lr');
  if (cmd === 'fetch') {
    const runs = [...new Set(Object.values(TASKS).flatMap((t) => t.runs))];
    await fetchRuns(dir, subjects, runs, (l) => console.log(l));
  } else if (cmd === 'train' || cmd === 'eval') {
    const t0 = Date.now(), data = loadSubjects(dir, subjects, task);
    if (!data.length) { console.error(`no recordings in ${dir}: run fetch first`); process.exit(2); }
    const ev = evaluate(data, task), pct = (x) => `${(x * 100).toFixed(1)}%`;
    console.log(`task ${task} (${ev.classes.join(' vs ')}), ${ev.people} people, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    console.log(`within each person (train on 2 runs, test on the 3rd): mean ${pct(ev.withinMean)}, most-common-answer ${pct(ev.withinMajority)}; ${ev.usable}/${ev.people} people clearly above chance`);
    for (const w of ev.within) console.log(`  S${pad(w.subject, 3)} ${pct(w.acc)} (chance ${pct(w.majority)}, ${w.n} trials)`);
    if (ev.across) console.log(`across people (never seen: ${ev.across.people.join(', ')}): ${pct(ev.across.acc)} (chance ${pct(ev.across.majority)}, ${ev.across.n} trials)`);
    const out = opt('out');
    if (out) { writeFileSync(out, JSON.stringify({ ...trainDecoder(data, task), evaluation: ev })); console.log(`saved the decoder to ${out}`); }
    if (args.includes('--json')) console.log(JSON.stringify(ev));
  } else {
    console.log('usage: decoder.mjs fetch|train|eval [--subjects 1-20] [--data DIR] [--task lr|lrr|ff] [--out decoder.json]');
  }
}
