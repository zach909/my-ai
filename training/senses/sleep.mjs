/**
 * Sleep cues: does replaying a sound during sleep help the mesh keep the picture it was paired with? Owner's request,
 * 2026-12-15 (voice-typed): "for sleep, show a picture before bed with a sound, and use its correlations to the picture;
 * then when you play the sound [in sleep], the AI has to find it in the picture. The sound is played, the brainwaves
 * [show] the picture being played." This is the mesh's version of targeted memory reactivation from sleep research.
 *
 * The experiment, every number measured on the mesh, nothing assumed:
 *   before bed   12 pictures (four pixels each, screen colors) are each shown with their own tone (a wave from the
 *                senses curriculum: its own pitch and loudness). The mesh learns "cue <tone>" -> "<picture>".
 *   sleep        the mesh keeps learning other things (the colors/shades/tastes loop), which wears old memories down.
 *                In the CUED run, every sleep batch also plays the tone of one of 6 of the 12 pairs (the cued half).
 *                Hearing it, the mesh recalls a picture by itself and practises its own recall. It is never shown the
 *                picture again: only the sound is played.
 *   control      the same night with no sounds played.
 *   morning      recall is tested for every pair: how many of the 12 picture digits come back right.
 *   EEG          a reader learns, from the mesh's activity while it LOOKS at many random pictures, to read the first
 *                pixel's color. It is then pointed at the activity while the mesh only HEARS a tone: if the right
 *                color comes out, hearing the sound brought the picture back in the "brainwaves".
 * The answer is the difference between the cued pairs and the uncued pairs, and between the cued night and the quiet
 * night, over several seeds. It can come out as no effect, or as harm; the report says which.
 *
 * Off by default and not wired into the app's dreaming: run it by hand.
 *   node training/senses/sleep.mjs                         small fresh mesh, 5 seeds
 *   node training/senses/sleep.mjs --from DIR --seeds 3    start from a trainer checkpoint (e.g. the senses run)
 * Options: --pairs 12 --learn 300 --night 600 --batch 12 --lr 0.004 --json
 */
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { MeshModel, makeConfig } from '../trainer/model.mjs';
import { COLOR_NAMES, wave, makeExample, rng } from './curriculum.mjs';
import { record, fitReader, readWith } from './eeg.mjs';

const enc = (s) => new Uint8Array(Buffer.from(String(s), 'utf8'));
const dec = (b) => Buffer.from(b).toString('utf8');
const PURE = Object.keys(COLOR_NAMES).map((k) => [...k].map((c) => (c === '1' ? 9 : 0)).join(''));   // 000, 900, 090 ...
const colorOf = (px) => COLOR_NAMES[[...px].map((c) => (Number(c) >= 5 ? 1 : 0)).join('')];

/** P distinct pairs: a picture of four pure screen colors, and a tone with its own pitch and loudness. */
export function makePairs(P, r) {
  const tones = [];
  for (let p = 1; p <= 4; p++) for (let l = 1; l <= 4; l++) tones.push([p, l]);
  for (let i = tones.length - 1; i > 0; i--) { const j = r.int(i + 1); [tones[i], tones[j]] = [tones[j], tones[i]]; }
  const pics = new Set(), pairs = [];
  while (pairs.length < Math.min(P, tones.length)) {
    const pic = Array.from({ length: 4 }, () => r.pick(PURE)).join(' ');
    if (pics.has(pic)) continue; pics.add(pic);
    const [p, l] = tones[pairs.length];
    pairs.push({ id: pairs.length, pic, tone: wave(p, l).join(''), pitch: p, loud: l });
  }
  return pairs;
}

/** Share of the picture's 12 digits recalled right (greedy recall from the tone alone), and exact recalls. */
export function recall(model, pairs) {
  let digits = 0, exact = 0;
  for (const pr of pairs) {
    const got = dec(model.generate(enc(`cue ${pr.tone}`), pr.pic.length + 4));
    const want = pr.pic.replace(/ /g, ''), have = got.replace(/ /g, '');
    let ok = 0; for (let i = 0; i < want.length; i++) if (have[i] === want[i]) ok++;
    digits += ok / want.length; exact += got === pr.pic ? 1 : 0;
  }
  return { digits: digits / pairs.length, exact: exact / pairs.length };
}

/** The EEG check: train a reader on LOOKING at random pictures (label: first pixel's color), then read HEARING. */
export function eegReplay(model, pairs, r, nLook = 240) {
  const X = [], y = [], names = Object.values(COLOR_NAMES);
  const pairPics = new Set(pairs.map((p) => p.pic));
  for (let i = 0; X.length < nLook && i < nLook * 20; i++) {
    const pic = Array.from({ length: 4 }, () => r.pick(PURE)).join(' ');
    if (pairPics.has(pic)) continue;                       // never the pictures being tested
    X.push(record(model, enc(`cue ${pic}`))); y.push(names.indexOf(colorOf(pic.slice(0, 3))));
  }
  // The reader is trained on the mesh seeing a picture in the same slot the tone goes in ("cue <picture>"), so the
  // only difference at test time is what comes in: a picture, or just its sound.
  const reader = fitReader(X, y, names.length, { epochs: 200 });
  let hits = 0;
  for (const pr of pairs) {
    const p = readWith(reader, record(model, enc(`cue ${pr.tone}`)));
    const c = p.reduce((bi, v, i) => (v > p[bi] ? i : bi), 0);
    if (names[c] === colorOf(pr.pic.slice(0, 3))) hits++;
  }
  const counts = names.map((nm) => pairs.filter((pr) => colorOf(pr.pic.slice(0, 3)) === nm).length);
  return { hits: hits / pairs.length, chance: Math.max(...counts) / pairs.length };
}

function trainSteps(model, steps, batchOf, lr) { for (let s = 0; s < steps; s++) model.trainBatch(batchOf(s), lr); }

/** One night for one seed: learn before bed, then a cued or quiet night, then test. */
export function night(base, { pairs, cued, cueSounds, o, seed }) {
  const model = base();
  const r = rng(seed * 31 + 7);
  const learnItem = () => { const pr = r.pick(pairs); return { input: enc(`cue ${pr.tone}`), target: enc(pr.pic) }; };
  trainSteps(model, o.learn, () => Array.from({ length: o.batch }, learnItem), o.lr);
  const bed = { cued: recall(model, cued), uncued: recall(model, pairs.filter((p) => !cued.includes(p))) };
  const dayR = rng(seed * 977 + 3);
  const other = (i) => { const ex = makeExample(3, dayR, i); return { input: enc(ex.q), target: enc(ex.a) }; };
  let k = 0;
  trainSteps(model, o.night, () => {
    const items = Array.from({ length: o.batch - (cueSounds ? 1 : 0) }, () => other(k++));
    if (cueSounds) {
      // Only the sound is played. The mesh recalls a picture by itself and practises that recall.
      const pr = cued[k % cued.length], input = enc(`cue ${pr.tone}`);
      items.push({ input, target: model.generate(input, pr.pic.length + 4) });
    }
    return items;
  }, o.lr);
  const morning = { cued: recall(model, cued), uncued: recall(model, pairs.filter((p) => !cued.includes(p))) };
  const eeg = eegReplay(model, pairs, rng(seed * 13 + 1));
  return { bed, morning, eeg };
}

export async function experiment({ util, from, size = 'small', seeds = 5, pairs: P = 12, learn = 300, night: N = 600, batch = 12, lr = 0.004, log = () => {} }) {
  const o = { learn, night: N, batch, lr };
  const base = () => (from ? MeshModel.load(join(from, 'model.json'), util) : new MeshModel(makeConfig(size), 1, util));
  const runs = [];
  for (let s = 1; s <= seeds; s++) {
    const r = rng(s * 101);
    const pairs = makePairs(P, r), cued = pairs.filter((_, i) => i % 2 === 0);
    const withCues = night(base, { pairs, cued, cueSounds: true, o, seed: s });
    const quiet = night(base, { pairs, cued, cueSounds: false, o, seed: s });
    runs.push({ seed: s, withCues, quiet });
    log(`seed ${s}: cued night: cued pairs ${pct(withCues.bed.cued.digits)} -> ${pct(withCues.morning.cued.digits)}, uncued ${pct(withCues.bed.uncued.digits)} -> ${pct(withCues.morning.uncued.digits)}; ` +
      `quiet night: same cued-half ${pct(quiet.bed.cued.digits)} -> ${pct(quiet.morning.cued.digits)}, other half ${pct(quiet.bed.uncued.digits)} -> ${pct(quiet.morning.uncued.digits)}; ` +
      `EEG reads the picture from the sound: ${pct(withCues.eeg.hits)} (chance ${pct(withCues.eeg.chance)}) after the cued night, ${pct(quiet.eeg.hits)} after the quiet one`);
  }
  const avg = (f) => runs.reduce((a, x) => a + f(x), 0) / runs.length;
  const sd = (f) => { const m = avg(f); return Math.sqrt(runs.reduce((a, x) => a + (f(x) - m) ** 2, 0) / Math.max(1, runs.length - 1)); };
  // The effect: how much the cued half kept on the cued night, minus how much the same half kept on the quiet night.
  const keepCuedWith = (x) => x.withCues.morning.cued.digits - x.withCues.bed.cued.digits;
  const keepCuedQuiet = (x) => x.quiet.morning.cued.digits - x.quiet.bed.cued.digits;
  const effect = (x) => keepCuedWith(x) - keepCuedQuiet(x);
  const summary = {
    seeds, pairs: P, params: base().params(), from: from ?? `fresh ${size} mesh`, o,
    cuedHalf: { cuedNight: avg(keepCuedWith), quietNight: avg(keepCuedQuiet) },
    uncuedHalf: { cuedNight: avg((x) => x.withCues.morning.uncued.digits - x.withCues.bed.uncued.digits), quietNight: avg((x) => x.quiet.morning.uncued.digits - x.quiet.bed.uncued.digits) },
    effect: avg(effect), effectSE: sd(effect) / Math.sqrt(runs.length),
    morningExactCued: { cuedNight: avg((x) => x.withCues.morning.cued.exact), quietNight: avg((x) => x.quiet.morning.cued.exact) },
    eeg: { cuedNight: avg((x) => x.withCues.eeg.hits), quietNight: avg((x) => x.quiet.eeg.hits), chance: avg((x) => x.withCues.eeg.chance) },
    runs,
  };
  return summary;
}
const pct = (x) => `${Math.round(x * 100)}%`;
const pts = (x) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)} pts`;

if (import.meta.url === `file://${process.argv[1]}`) {
  const { loadUtil } = await import('../../benchmarks/mesh_vs_attention.mjs');
  const args = process.argv.slice(2);
  const opt = (k, f) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : f; };
  const from = opt('from');
  if (from && !existsSync(join(from, 'model.json'))) { console.error(`no model.json in ${from}`); process.exit(2); }
  const util = await loadUtil();
  const s = await experiment({ util, from, size: opt('size', 'small'), seeds: Number(opt('seeds', 5)), pairs: Number(opt('pairs', 12)),
    learn: Number(opt('learn', 300)), night: Number(opt('night', 600)), batch: Number(opt('batch', 12)), lr: Number(opt('lr', 0.004)), log: (l) => console.log(l) });
  if (args.includes('--json')) console.log(JSON.stringify(s, null, 1));
  console.log(`\n${s.from}, ${s.params.toLocaleString()} parameters, ${s.seeds} seeds, ${s.pairs} picture+sound pairs (half cued)`);
  console.log(`picture digits kept overnight, cued half:   cued night ${pts(s.cuedHalf.cuedNight)}, quiet night ${pts(s.cuedHalf.quietNight)}`);
  console.log(`picture digits kept overnight, uncued half: cued night ${pts(s.uncuedHalf.cuedNight)}, quiet night ${pts(s.uncuedHalf.quietNight)}`);
  console.log(`sleep-cue effect on the cued half: ${pts(s.effect)} (standard error ${(s.effectSE * 100).toFixed(1)})`);
  console.log(`EEG: picture's first color read from the sound alone: ${pct(s.eeg.cuedNight)} after a cued night, ${pct(s.eeg.quietNight)} after a quiet one (chance ${pct(s.eeg.chance)})`);
}
