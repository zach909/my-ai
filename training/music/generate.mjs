/**
 * The music randomizer: endless question -> answer examples that follow the rules in theory.mjs, so the AI learns the
 * rules of music (keys, key signatures, the circle of fifths, relative minors, scales, chords, progressions) instead of
 * memorising a few songs. Owner's request, 2026-12-12, from his hand-drawn circle of fifths.
 *
 * Every example is { q, a, why, task, judge? }:
 *   q, a    short text, so they fit the trainer's small window ("sig of D=" -> "2# F# C#")
 *   why     one sentence giving the rule, for models that learn from prose (and for people)
 *   judge   only where more than one answer is right ("what key is this in", "what chord can come next",
 *           "write a progression"): it checks the answer against the rules instead of one stored string.
 *
 * Levels (the trainer climbs one when the last is at 95% on held-out examples):
 *   0  the circle: key signatures, the sharps or flats in order, key from a signature, relative minor and major,
 *      the neighbours either way round the circle, and whether a note belongs to a key
 *   1  scales: major, natural minor, harmonic minor, and the Nth degree of a key
 *   2  chords: the notes of a triad, the chord on a numeral in a key (major, minor, harmonic minor), the numeral of a
 *      chord in a key
 *   3  progressions: play numerals in a key, transpose a progression, name the key of a set of chords, say which chord
 *      may come next under the common-practice rule, and write a progression that follows it
 *
 * CLI (writes {q,a,why} lines the trainer inbox, or any other model, can read):
 *   node training/music/generate.mjs --n 2000 --level 0-3 --seed 7 --out music.jsonl
 *   node training/music/generate.mjs --n 5            # print a few to look at
 */
import {
  CIRCLE, MINOR_KEYS, majorScale, minorScale, harmonicMinorScale, relativeMinor, relativeMajor, signatureNotes,
  signatureText, neighbour, triadNotes, diatonicChords, allowedNext, keysContaining, transposeNote, interval, parseChord,
  FUNCTION,
} from './theory.mjs';

export const LEVELS = 4;

/** A small seeded random source (xorshift32), so a seed always gives the same examples. */
export function rng(seed) {
  let x = (Math.imul(seed | 0, 2654435761) ^ 0x9e3779b9) >>> 0 || 1;
  const next = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
  next.int = (n) => Math.floor(next() * n);
  next.pick = (a) => a[next.int(a.length)];
  return next;
}

const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th'];
const words = (s) => String(s).trim().split(/[\s,]+/).filter(Boolean);
const sameWords = (a, b) => words(a).join(' ') === words(b).join(' ');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const sigWords = (f) => (f === 0 ? 'no sharps or flats' : plural(Math.abs(f), f > 0 ? 'sharp' : 'flat'));
// All 15 keys of the circle, the enharmonic edges (Cb/B, Gb/F#, C#/Db and their minors) included, as on the drawing.
const MAJORS = CIRCLE;
const MINORS = MINOR_KEYS;

// ---------------------------------------------------------------- level 0: the circle
function circleTask(r) {
  const k = r.pick(MAJORS), m = MINORS.find((x) => x.major === k.tonic);
  switch (r.int(9)) {
    case 7: case 8: {
      // Is this note in the key? The signature decides: D major has F# and C#, so F and C are out.
      const scale = majorScale(k.tonic), note = r.pick(['C', 'D', 'E', 'F', 'G', 'A', 'B']) + r.pick(['', '#', 'b']);
      const yes = scale.includes(note), letter = scale.find((n) => n[0] === note[0]);
      return { task: 'in-key', q: `${note} in ${k.tonic}?`, a: yes ? 'yes' : 'no',
        why: yes ? `${note} is in ${k.tonic} major (${scale.join(' ')}).` : `No: ${k.tonic} major uses ${letter}, not ${note} (${sigWords(k.fifths)}).` };
    }
    case 0: return { task: 'signature', q: `sig of ${k.tonic}=`, a: [signatureText(k.fifths), ...signatureNotes(k.fifths)].join(' '),
      why: `${k.tonic} major has ${sigWords(k.fifths)}${k.fifths ? ': ' + signatureNotes(k.fifths).join(' ') : ''}.` };
    case 1: return { task: 'signature', q: `sig of ${m.tonic}m=`, a: [signatureText(m.fifths), ...signatureNotes(m.fifths)].join(' '),
      why: `${m.tonic} minor shares the signature of its relative major ${k.tonic}: ${sigWords(k.fifths)}.` };
    case 2: return { task: 'key-from-sig', q: `key with ${signatureText(k.fifths)}=`, a: `${k.tonic} ${m.tonic}m`,
      why: `${sigWords(k.fifths)} is ${k.tonic} major or its relative minor, ${m.tonic} minor.` };
    case 3: return { task: 'relative', q: `rel minor of ${k.tonic}=`, a: `${relativeMinor(k.tonic)}m`,
      why: `The relative minor is the 6th note of the major scale: ${k.tonic} -> ${relativeMinor(k.tonic)} minor.` };
    case 4: return { task: 'relative', q: `rel major of ${m.tonic}m=`, a: relativeMajor(m.tonic),
      why: `The relative major is the 3rd note of the minor scale: ${m.tonic} minor -> ${relativeMajor(m.tonic)} major.` };
    default: {
      const dir = r.int(2) ? 1 : -1, n = neighbour(k.tonic, dir);
      if (!n) return circleTask(r);
      return dir > 0
        ? { task: 'circle', q: `fifth up from ${k.tonic}=`, a: n, why: `Clockwise on the circle is up a fifth and one more sharp (one less flat): ${k.tonic} -> ${n}.` }
        : { task: 'circle', q: `fourth up from ${k.tonic}=`, a: n, why: `Counter-clockwise is up a fourth and one more flat (one less sharp): ${k.tonic} -> ${n}.` };
    }
  }
}

// ---------------------------------------------------------------- level 1: scales
function scaleTask(r) {
  const k = r.pick(MAJORS), m = r.pick(MINORS);
  switch (r.int(4)) {
    case 0: return { task: 'major-scale', q: `${k.tonic} major scale=`, a: majorScale(k.tonic).join(' '),
      why: `A major scale is whole, whole, half, whole, whole, whole, half, one note per letter.` };
    case 1: return { task: 'minor-scale', q: `${m.tonic} minor scale=`, a: minorScale(m.tonic).join(' '),
      why: `A natural minor scale is whole, half, whole, whole, half, whole, whole: the relative major's notes from its 6th.` };
    case 2: return { task: 'harmonic-minor', q: `${m.tonic} harm minor=`, a: harmonicMinorScale(m.tonic).join(' '),
      why: `Harmonic minor raises the natural minor's 7th a half step, so it leads up to the tonic.` };
    default: {
      const d = r.int(7), minor = r.int(3) === 0, t = minor ? m.tonic : k.tonic;
      const s = minor ? minorScale(t) : majorScale(t);
      return { task: 'degree', q: `${ORD[d]} of ${t}${minor ? 'm' : ''}=`, a: s[d],
        why: `${t} ${minor ? 'minor' : 'major'} is ${s.join(' ')}, so its ${ORD[d]} note is ${s[d]}.` };
    }
  }
}

// ---------------------------------------------------------------- level 2: chords
const MODE_TAG = { major: '', minor: 'm', harmonic: 'm harm' };
function chordTask(r) {
  const minor = r.int(3) === 0;
  const mode = minor ? (r.int(3) === 0 ? 'harmonic' : 'minor') : 'major';
  const tonic = minor ? r.pick(MINORS).tonic : r.pick(MAJORS).tonic;
  const chords = diatonicChords(tonic, mode), c = r.pick(chords), key = `${tonic}${MODE_TAG[mode]}`;
  const keyWords = `${tonic} ${mode === 'major' ? 'major' : mode === 'minor' ? 'minor' : 'harmonic minor'}`;
  switch (r.int(3)) {
    case 0: return { task: 'triad', q: `notes of ${c.name}=`, a: triadNotes(c.name).join(' '),
      why: `${c.name} stacks root, third and fifth: ${triadNotes(c.name).join(' ')} (${c.quality === 'maj' ? 'major third then minor third' : c.quality === 'min' ? 'minor third then major third' : c.quality === 'dim' ? 'two minor thirds' : 'two major thirds'}).` };
    case 1: return { task: 'numeral', q: `${c.numeral} in ${key}=`, a: c.name,
      why: `In ${keyWords} the chords are ${chords.map((x) => `${x.numeral} ${x.name}`).join(', ')}.` };
    default: return { task: 'which-numeral', q: `${c.name} in ${key}=`, a: c.numeral,
      why: `${c.name} is built on the ${ORD[c.degree]} note of ${keyWords}, so it is ${c.numeral}.` };
  }
}

// ---------------------------------------------------------------- level 3: progressions
const PROGRESSIONS = [[0, 4, 5, 3], [0, 5, 3, 4], [1, 4, 0], [0, 3, 4, 0], [0, 3, 0, 4], [5, 3, 0, 4], [0, 1, 4, 0],
  [0, 5, 1, 4], [3, 4, 0], [0, 2, 3, 4], [0, 3, 6, 0]];
const chordsOf = (s) => words(s).map((w) => parseChord(w) ? w : null);

/** Judge: every chord is in the key, the first is I, the last is V or I, and each move follows allowedNext. */
function progressionJudge(tonic, length) {
  const names = diatonicChords(tonic, 'major').map((c) => c.name);
  return (text) => {
    const cs = chordsOf(text); if (cs.length !== length || cs.some((c) => !c)) return false;
    const degs = cs.map((c) => names.indexOf(c)); if (degs.some((d) => d < 0)) return false;
    if (degs[0] !== 0 || (degs[length - 1] !== 0 && degs[length - 1] !== 4)) return false;
    for (let i = 1; i < length; i++) if (!allowedNext(degs[i - 1]).includes(degs[i])) return false;
    return true;
  };
}

/** One rule-following progression, for the stored answer and `why` (the judge accepts any other good one too). */
function writeProgression(r, length) {
  for (;;) {
    const degs = [0];
    while (degs.length < length) degs.push(r.pick(allowedNext(degs[degs.length - 1])));
    if (degs[length - 1] === 0 || degs[length - 1] === 4) return degs;
  }
}

function progressionTask(r) {
  const k = r.pick(MAJORS), chords = diatonicChords(k.tonic, 'major');
  switch (r.int(5)) {
    case 0: {
      const p = r.pick(PROGRESSIONS);
      return { task: 'play', q: `${p.map((d) => chords[d].numeral).join('-')} in ${k.tonic}=`, a: p.map((d) => chords[d].name).join(' '),
        why: `In ${k.tonic} major, ${p.map((d) => `${chords[d].numeral} is ${chords[d].name}`).join(', ')}.` };
    }
    case 1: {
      const p = r.pick(PROGRESSIONS), to = r.pick(MAJORS.filter((x) => x.tonic !== k.tonic)), iv = interval(k.tonic, to.tonic);
      const from = p.map((d) => chords[d].name), moved = from.map((n) => { const c = parseChord(n); return transposeNote(c.root, iv.letters, iv.semis) + n.slice(c.root.length); });
      return { task: 'transpose', q: `${from.join(' ')} to ${to.tonic}=`, a: moved.join(' '),
        why: `Transposing keeps the numerals (${p.map((d) => chords[d].numeral).join('-')}) and moves every chord from ${k.tonic} to ${to.tonic}.` };
    }
    case 2: {
      const p = r.pick(PROGRESSIONS), names = [...new Set(p.map((d) => chords[d].name))];
      const keys = keysContaining(names);
      return { task: 'find-key', q: `key of ${names.join(' ')}=`, a: k.tonic, judge: (t) => words(t).length === 1 && keys.includes(words(t)[0]),
        why: `Every chord there is in ${keys.map((x) => x.endsWith('m') ? x.slice(0, -1) + ' minor' : x + ' major').join(' and ')}; the answer can be any of them.` };
    }
    case 3: {
      const c = r.pick(chords), ok = allowedNext(c.degree).map((d) => chords[d].name);
      const role = { T: 'a tonic chord, so it can go anywhere', P: c.degree === 3 ? 'a predominant chord, so it goes to the dominant, to ii, or home to I (plagal)' : 'a predominant chord, so it goes to the dominant', D: 'a dominant chord, so it resolves to I (or vi, the deceptive cadence)' };
      const f = FUNCTION[c.degree];
      return { task: 'next-chord', q: `after ${c.name} in ${k.tonic}=`, a: ok[0], judge: (t) => words(t).length === 1 && ok.includes(words(t)[0]),
        why: `${c.name} (${c.numeral}) is ${role[f]}: ${ok.join(', ')}.` };
    }
    default: {
      const len = 3 + r.int(3), degs = writeProgression(r, len);
      return { task: 'write', q: `write ${len} chords in ${k.tonic}=`, a: degs.map((d) => chords[d].name).join(' '), judge: progressionJudge(k.tonic, len),
        why: `Start on I, stay in the key, let predominant go to dominant and dominant resolve, end on I or V: ${degs.map((d) => chords[d].numeral).join('-')}.` };
    }
  }
}

const BY_LEVEL = [circleTask, scaleTask, chordTask, progressionTask];

/**
 * One example at `level` (or a spread of levels up to it when `mix` is set). The judge is attached for the
 * open-answer tasks; without one the answer must match `a` word for word.
 */
export function makeExample(level, r, { mix = false } = {}) {
  const lv = mix ? r.int(level + 1) : level;
  const ex = BY_LEVEL[Math.max(0, Math.min(LEVELS - 1, lv))](r);
  return { ...ex, level: lv, judge: ex.judge ?? ((t) => sameWords(t, ex.a)) };
}

/** Check any answer to an example: true when it follows the rules. */
export const check = (ex, answer) => ex.judge(String(answer));

// ---------------------------------------------------------------- CLI
const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const { writeFileSync } = await import('node:fs');
  const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
  const n = Number(opt('n', 10)), seed = Number(opt('seed', 1)), out = opt('out', null);
  const [lo, hi] = String(opt('level', '0-3')).split('-').map(Number);
  const r = rng(seed), rows = [], seen = new Set();
  for (let i = 0; rows.length < n && i < n * 50; i++) {
    const ex = makeExample(lo + r.int((hi ?? lo) - lo + 1), r);
    if (seen.has(ex.q)) continue; seen.add(ex.q);
    rows.push({ q: ex.q, a: ex.a, why: ex.why, task: ex.task, level: ex.level, ...(ex.judge && ['find-key', 'next-chord', 'write'].includes(ex.task) ? { open: true } : {}) });
  }
  const text = rows.map((x) => JSON.stringify(x)).join('\n') + '\n';
  if (out) { writeFileSync(out, text); console.log(`wrote ${rows.length} music examples to ${out}`); }
  else process.stdout.write(text);
}
