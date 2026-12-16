/**
 * The senses curriculum: a staged course that walks the mesh from light to song. Owner's plan, 2026-12-15 (voice-typed):
 *
 *   "Red, green, blue, because that's the colors of your neurons. The AI learns that for the screen. White, black: it
 *    learns shading. Then salty, sweet, umami, all five of them. Then the AI predicts that, all in a big loop until all of
 *    them are predicted. Then sound, from low notes to high notes, loud to soft. Once it learns all that, it learns
 *    speech: you say something, it predicts it. And it can sing, because it has high, low, loud, soft, with all the
 *    27 sounds that a human can make."
 *
 * Off by default: the trainer only offers the `senses:curriculum` track when NEUROCLAW_SENSES=on (or `--senses`), so no
 * existing run changes until this is shown to help.
 *
 * Every sense is written as plain digits, because the mesh reads raw bytes and has no camera, tongue or microphone:
 *   pixel      three digits R G B, each 0-9 (0 = off, 9 = full), the way a screen mixes light: "930"
 *   gray       one digit, 0 = black, 9 = white
 *   tongue     five digits, one per taste receptor, in the order sweet salty sour bitter umami: "08100"
 *   sound      16 samples of a wave, each 0-9 around a rest level of 5. More waves in the window = higher pitch, a
 *              taller wave = louder. Pitch 1-4, loudness 1-4
 *   note       pitch digit then loudness digit (0-9 each): "73" = high and quiet
 *   speech     27 speech sounds (SOUNDS below), each with a 3-digit "frame" of how it is made: voiced?, manner, place
 *              (vowels: 0, height, front-to-back). Hearing = frames to sounds; saying = sounds to frames
 *
 * Stages (one level each; the trainer climbs when every stage in the level is at 95% on held-out examples):
 *   0 color   name a pixel's color, mix two lights like a screen does, predict the next pixel of a fade
 *   1 shade   name a gray, darken or lighten a pixel, predict the next step of a black-to-white ramp
 *   2 taste   name the strongest taste on the tongue, predict how a taste fades while you keep eating
 *   3 loop    colors + shading + tastes mixed, until EVERY one of them is predicted (owner: "all in a big loop")
 *   4 sound   hear a wave's pitch and loudness, continue a wave, predict the next note of a tune (low-high, loud-soft)
 *   5 speech  hear sounds from their frames, say sounds as frames, predict a legal next sound of what someone is saying
 *   6 sing    sing words on a tune: each syllable gets a pitch and a loudness (up/down, loud/soft/growing/fading)
 * From level 1 on, every earlier stage stays in the mix in equal shares, so nothing learned earlier is quietly forgotten.
 *
 * Each example is { stage, task, q, a, judge? }. `judge` only where several answers are right (next speech sound).
 *
 * CLI:  node training/senses/curriculum.mjs --level 0-6 --n 4      (print some examples to look at)
 *       node training/senses/curriculum.mjs --n 2000 --level 0-6 --out senses.jsonl   ({q,a} lines for the trainer inbox)
 */
import { rng } from '../music/generate.mjs';

export { rng };
export const STAGES = ['color', 'shade', 'taste', 'sound', 'speech', 'sing'];
/** Which stages each level draws from. */
// Each level keeps the earlier stages in the mix. A first run with color alone, then shade alone, mastered colors (97%
// held out) and then forgot them while learning shades (3%), so no level drops what came before.
export const LEVEL_STAGES = [
  ['color'], ['color', 'shade'], ['color', 'shade', 'taste'],
  ['color', 'shade', 'taste'],
  ['color', 'shade', 'taste', 'sound'],
  ['color', 'shade', 'taste', 'sound', 'speech'],
  ['color', 'shade', 'taste', 'sound', 'speech', 'sing'],
];
export const LEVELS = LEVEL_STAGES.length;
export const LEVEL_NAMES = ['color', 'shade', 'taste', 'loop', 'sound', 'speech', 'sing'];

const clamp9 = (x) => Math.max(0, Math.min(9, x));
const digits = (a) => a.join('');

// ---------------------------------------------------------------- stage 0: color (red, green, blue: light on a screen)
/** The eight colors a screen makes from red, green and blue being off or on. */
export const COLOR_NAMES = {
  '000': 'black', '100': 'red', '010': 'green', '001': 'blue',
  '110': 'yellow', '011': 'cyan', '101': 'magenta', '111': 'white',
};
const lowHigh = (r, on) => (on ? 7 + r.int(3) : r.int(3));

function colorTask(r) {
  switch (r.int(3)) {
    case 0: {
      // Name it: each channel is clearly off (0-2) or clearly on (7-9).
      const on = [r.int(2), r.int(2), r.int(2)], px = on.map((b) => lowHigh(r, b));
      return { task: 'name', q: `color ${digits(px)}?`, a: COLOR_NAMES[on.join('')] };
    }
    case 1: {
      // Mix two lights the way a screen does: the channels add, and 9 is as bright as it gets.
      const a = [r.int(10), r.int(10), r.int(10)], b = [r.int(10), r.int(10), r.int(10)];
      return { task: 'mix', q: `mix ${digits(a)}+${digits(b)}`, a: digits(a.map((x, i) => clamp9(x + b[i]))) };
    }
    default: {
      // Predict a fade: every channel moves by its own steady step. Three pixels shown, the fourth predicted.
      return { task: 'next', ...fade(r, 3) };
    }
  }
}

/** A steady fade of `ch`-digit values that stays inside 0-9: three shown, the fourth asked. */
function fade(r, ch, word = 'next') {
  const start = [], step = [];
  for (let c = 0; c < ch; c++) {
    const s = r.int(5) - 2;                         // -2..2
    const lo = Math.max(0, -3 * s), hi = Math.min(9, 9 - 3 * s);
    start.push(lo + r.int(hi - lo + 1)); step.push(s);
  }
  const at = (k) => digits(start.map((x, c) => x + k * step[c]));
  return { q: `${word} ${at(0)} ${at(1)} ${at(2)}`, a: at(3) };
}

// ---------------------------------------------------------------- stage 1: shade (white and black)
export const SHADE_NAMES = ['black', 'black', 'dark', 'dark', 'gray', 'gray', 'light', 'light', 'white', 'white'];

function shadeTask(r) {
  switch (r.int(3)) {
    case 0: {
      const g = r.int(10);
      return { task: 'name', q: `shade ${g}${g}${g}?`, a: SHADE_NAMES[g] };
    }
    case 1: {
      // Darken or lighten a pixel: every channel moves by the same amount, and stops at black (0) or white (9).
      const px = [r.int(10), r.int(10), r.int(10)], by = 1 + r.int(4), dark = r.int(2) === 0;
      return { task: dark ? 'darken' : 'lighten', q: `${dark ? 'darken' : 'lighten'} ${digits(px)} by ${by}`,
        a: digits(px.map((x) => clamp9(dark ? x - by : x + by))) };
    }
    default: {
      // A ramp from black toward white (or back): one gray digit, steady steps.
      const s = (1 + r.int(3)) * (r.int(2) ? 1 : -1), lo = Math.max(0, -3 * s), hi = Math.min(9, 9 - 3 * s);
      const g0 = lo + r.int(hi - lo + 1);
      return { task: 'ramp', q: `ramp ${g0} ${g0 + s} ${g0 + 2 * s}`, a: String(g0 + 3 * s) };
    }
  }
}

// ---------------------------------------------------------------- stage 2: taste (the five tastes)
export const TASTES = ['sweet', 'salty', 'sour', 'bitter', 'umami'];

function tasteTask(r) {
  if (r.int(2) === 0) {
    // Name the strongest taste: one receptor clearly above the rest (by 3 or more).
    const top = r.int(5), peak = 5 + r.int(5), v = TASTES.map((_, i) => (i === top ? peak : r.int(peak - 2)));
    return { task: 'name', q: `tongue ${digits(v)}?`, a: TASTES[top] };
  }
  // Predict how a taste fades while you keep eating: every receptor drops by the same step each bite and stops at 0.
  const v = TASTES.map(() => r.int(10)), s = 1 + r.int(2);
  const bite = (k) => digits(v.map((x) => clamp9(x - k * s)));
  return { task: 'fade', q: `bite ${bite(0)} ${bite(1)}`, a: bite(2) };
}

// ---------------------------------------------------------------- stage 3 lives in LEVEL_STAGES (the loop)
// ---------------------------------------------------------------- stage 4: sound (low to high, loud to soft)
/** 16 samples of a pure tone: `pitch` whole waves in the window (1 = low, 4 = high), `loud` its height (1 soft .. 4 loud). */
export function wave(pitch, loud, phase = 0, n = 16) {
  const out = [];
  for (let t = 0; t < n; t++) out.push(Math.round(5 + loud * Math.sin(2 * Math.PI * pitch * (t + phase) / 16)));
  return out;
}

function soundTask(r) {
  switch (r.int(3)) {
    case 0: {
      // Hear it: how high, how loud. The phase is random so the answer is in the shape, not the first sample.
      const p = 1 + r.int(4), l = 1 + r.int(4), w = wave(p, l, r.int(16));
      return { task: 'hear', q: `hear ${digits(w)}`, a: `pitch ${p} loud ${l}` };
    }
    case 1: {
      // Continue the wave: 12 samples heard, the next 4 predicted.
      const p = 1 + r.int(4), l = 1 + r.int(4), w = wave(p, l, r.int(16));
      return { task: 'wave', q: `wave ${digits(w.slice(0, 12))}`, a: digits(w.slice(12)) };
    }
    default: {
      // Predict the next note of a tune that climbs or falls in pitch and grows or fades in loudness.
      return { task: 'tune', ...fade(r, 2, 'tune') };
    }
  }
}

// ---------------------------------------------------------------- stage 5: speech (27 human speech sounds)
/**
 * 27 speech sounds, one byte each, with a 3-digit frame of how the mouth makes them.
 *   consonants: [voiced 0/1][manner 1 stop, 2 nasal, 3 fricative, 4 approximant, 5 affricate][place 1 lips .. 7 throat]
 *   vowels:     [0][height 6 low .. 9 high][place: 1 front .. 3 back]   (so a vowel frame always starts with 0 and a 6-9)
 * The symbols are plain ASCII: S = "sh", C = "ch", T = "th", y as in "yes", and five vowels a e i o u.
 */
export const SOUNDS = {
  p: '011', b: '111', t: '014', d: '114', k: '016', g: '116',
  m: '121', n: '124', N: '126',                                    // N = "ng" as in sing
  f: '032', v: '132', T: '033', s: '034', z: '134', S: '035', h: '037',
  C: '055', j: '155',                                              // C = "ch", j as in jump
  l: '144', r: '145', w: '141', y: '146',
  i: '091', e: '081', a: '062', o: '083', u: '093',
};
export const VOWELS = ['a', 'e', 'i', 'o', 'u'];
export const CONSONANTS = Object.keys(SOUNDS).filter((s) => !VOWELS.includes(s));
const ONSETS = CONSONANTS.filter((c) => c !== 'N');               // "ng" never starts a syllable in English
const CODAS = CONSONANTS.filter((c) => !'hwyr'.includes(c));       // h, w, y, r never end one here

/** One syllable: consonant + vowel, sometimes a final consonant. */
function syllable(r, closedOk = true) {
  let s = r.pick(ONSETS) + r.pick(VOWELS);
  if (closedOk && r.int(3) === 0) s += r.pick(CODAS);
  return s;
}

/**
 * The sound-pattern rule the talking stream follows: syllables are consonant + vowel with an optional final consonant,
 * and a pause "_" ends a word. Which sounds may come next after `prefix`? After a vowel + consonant the stream is
 * ambiguous (that consonant may close the syllable or start the next one), so both readings are allowed.
 */
export function legalNext(prefix) {
  const last = prefix.at(-1), prev = prefix.at(-2);
  const isV = (c) => VOWELS.includes(c);
  if (last === undefined || last === '_') return new Set(ONSETS);                       // a word starts with a consonant
  if (isV(last)) return new Set([...ONSETS, ...CODAS, '_']);                            // next syllable, a final consonant or a pause
  if (prev === undefined || prev === '_' || !isV(prev)) return new Set(VOWELS);        // an onset: a vowel must follow
  // vowel + consonant: the consonant was an onset (vowel next) or a final one (next syllable or a pause)
  return new Set([...VOWELS, ...(CODAS.includes(last) ? [...ONSETS, '_'] : [])]);
}

/** Judge for "what comes next" in speech: any one sound the pattern allows. */
export function judgeNextSound(prefix, ans) {
  const a = String(ans).trim();
  return a.length === 1 && legalNext(prefix).has(a);
}

function speechTask(r) {
  const word = (n) => Array.from({ length: n }, (_, i) => syllable(r, i === n - 1)).join('');
  switch (r.int(3)) {
    case 0: {
      // Hear: frames in, sounds out.
      const w = word(1 + r.int(2));
      return { task: 'hear', q: `hear ${[...w].map((c) => SOUNDS[c]).join(' ')}`, a: w };
    }
    case 1: {
      // Say: sounds in, frames out (how to make each one).
      const w = word(1);
      return { task: 'say', q: `say ${w}`, a: [...w].map((c) => SOUNDS[c]).join(' ') };
    }
    default: {
      // Someone is talking: predict the next sound. Words of 1-2 syllables with pauses between them; cut anywhere.
      let s = '';
      while (s.length < 14) s += word(1 + r.int(2)) + '_';
      const cut = 3 + r.int(s.length - 3);
      const prefix = s.slice(0, cut), a = s[cut];
      return { task: 'next', q: `next ${prefix}`, a, judge: (ans) => judgeNextSound(prefix, ans) };
    }
  }
}

// ---------------------------------------------------------------- stage 6: sing
const CONTOURS = { up: 1, down: -1, flat: 0 };
const DYNAMICS = { loud: [8, 0], soft: [2, 0], grow: [2, 2], fade: [8, -2] };

function singTask(r) {
  // Sing words on a tune: each syllable gets a pitch digit and a loudness digit.
  //   "sing ba-lo-mi up from 3 grow" -> "ba32 lo44 mi56"
  const n = 2 + r.int(3), syl = Array.from({ length: n }, () => syllable(r, false));
  const contour = r.pick(Object.keys(CONTOURS)), dyn = r.pick(Object.keys(DYNAMICS)), dir = CONTOURS[contour];
  const lo = dir < 0 ? n - 1 : 0, hi = dir > 0 ? 9 - (n - 1) : 9, from = lo + r.int(hi - lo + 1);
  const [v0, dv] = DYNAMICS[dyn];
  const a = syl.map((s, i) => `${s}${from + i * dir}${clamp9(v0 + i * dv)}`).join(' ');
  return { task: 'sing', q: `sing ${syl.join('-')} ${contour} from ${from} ${dyn}`, a };
}

const MAKERS = { color: colorTask, shade: shadeTask, taste: tasteTask, sound: soundTask, speech: speechTask, sing: singTask };

/** One example of `stage`, with the task tagged "stage.task" so scores can be read per stage. */
export function makeStageExample(stage, r) {
  const ex = MAKERS[stage](r);
  return { stage, ...ex, task: `${stage}.${ex.task}` };
}

/** One example at a level. Stages take turns (i mod the level's stages), so every stage gets an equal share. */
export function makeExample(level, r, i = 0) {
  const stages = LEVEL_STAGES[Math.max(0, Math.min(LEVELS - 1, level))];
  return makeStageExample(stages[i % stages.length], r);
}

/** Is a level mastered? Every stage in it must be at `at` on its own (the owner's "until all of them are predicted"). */
export function stagesMastered(byTask, level, at) {
  const per = {};
  for (const [k, [ok, n]] of Object.entries(byTask)) { const s = k.split('.')[0]; const x = (per[s] ??= [0, 0]); x[0] += ok; x[1] += n; }
  return LEVEL_STAGES[level].every((s) => per[s] && per[s][1] > 0 && per[s][0] / per[s][1] >= at);
}

// ---------------------------------------------------------------- CLI
if (import.meta.url === `file://${process.argv[1]}`) {
  const { writeFileSync } = await import('node:fs');
  const args = process.argv.slice(2);
  const opt = (k, f) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : f; };
  const [l0, l1] = String(opt('level', '0-6')).split('-').map(Number);
  const n = Number(opt('n', 4)), seed = Number(opt('seed', 1)), out = opt('out');
  const lines = [];
  for (let level = l0; level <= (l1 ?? l0); level++) {
    const r = rng(seed * 7919 + level);
    for (let i = 0; i < n; i++) {
      const ex = makeExample(level, r, i);
      if (out) lines.push(JSON.stringify({ q: ex.q, a: ex.a }));
      else console.log(`L${level} ${LEVEL_NAMES[level].padEnd(6)} ${ex.task.padEnd(14)} ${ex.q}  ->  ${ex.a}`);
    }
  }
  if (out) { writeFileSync(out, lines.join('\n') + '\n'); console.log(`wrote ${lines.length} examples to ${out}`); }
}
