/**
 * Music theory as rules: keys, key signatures, the circle of fifths, relative minors, scales, chords and progressions.
 * Written for this project from scratch (from the owner's hand-drawn circle of fifths, 2026-12-11). Nothing imported.
 *
 * training/echo/music.mjs already has the MELODY rules (steps, leaps, cadence on scale degrees). It says chords, keys
 * and progressions are not modelled; this file is that part. Everything is computed, never looked up in a table typed
 * by hand, so every answer is right by construction:
 *
 *   spelling   a note's letter comes from its scale degree (one of each letter A-G per scale), its sharp or flat from
 *              the semitone count. So F# major has E# (not F), and Gb major has Cb (not B).
 *   keys       the 15 major keys of the circle, 7 flats to 7 sharps: Cb Gb Db Ab Eb Bb F C G D A E B F# C#.
 *              Each one's relative minor is its 6th degree (C -> Am, G -> Em, Eb -> Cm).
 *   signature  sharps are added in the order F C G D A E B, flats in the order B E A D G C F.
 *   chords     a triad stacks every other note of the scale on a degree: 1-3-5. Its quality comes from the semitones:
 *              4+3 major, 3+4 minor, 3+3 diminished. In a major key that gives I ii iii IV V vi vii°;
 *              in natural minor i ii° III iv v VI VII; harmonic minor raises the 7th, so v becomes V.
 *   function   tonic (I iii vi), predominant (ii IV), dominant (V vii°). The common-practice rule this file teaches:
 *              predominant goes to dominant (IV may also go home to I, the plagal cadence), dominant resolves to tonic (I, or vi: the deceptive
 *              cadence), tonic can go anywhere.
 */

export const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const NATURAL_PC = [0, 2, 4, 5, 7, 9, 11];
const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11];
const MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10];
export const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
export const FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

/** The circle of fifths, 7 flats (Cb) round to 7 sharps (C#). Index 7 is C. `fifths` = sharps (+) or flats (-). */
export const CIRCLE = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#']
  .map((tonic, i) => ({ tonic, fifths: i - 7 }));

const mod = (a, n) => ((a % n) + n) % n;

/** "F#" -> { letter: 3, acc: 1 }. Accepts b/#, double bb/##. */
export function parseNote(s) {
  const m = /^([A-G])(##|bb|#|b)?$/.exec(String(s).trim());
  if (!m) return null;
  const acc = { '': 0, '#': 1, '##': 2, b: -1, bb: -2 }[m[2] ?? ''];
  return { letter: LETTERS.indexOf(m[1]), acc };
}
export const pcOf = (n) => mod(NATURAL_PC[n.letter] + n.acc, 12);
export function noteName({ letter, acc }) {
  return LETTERS[letter] + (acc > 0 ? '#'.repeat(acc) : 'b'.repeat(-acc));
}

/** Seven notes, spelled one per letter. `steps` = semitones of each degree above the tonic. */
function spell(tonic, steps) {
  const t = parseNote(tonic), base = pcOf(t);
  return steps.map((st, i) => {
    const letter = (t.letter + i) % 7;
    let acc = mod(base + st - NATURAL_PC[letter], 12);
    if (acc > 6) acc -= 12;
    return { letter, acc };
  });
}

export const majorScale = (tonic) => spell(tonic, MAJOR_STEPS).map(noteName);
export const minorScale = (tonic) => spell(tonic, MINOR_STEPS).map(noteName);
export function harmonicMinorScale(tonic) {
  const s = spell(tonic, MINOR_STEPS); s[6] = { ...s[6], acc: s[6].acc + 1 }; return s.map(noteName);
}

export const keyByTonic = (tonic) => CIRCLE.find((k) => k.tonic === tonic) ?? null;
export const relativeMinor = (majorTonic) => majorScale(majorTonic)[5];
export const relativeMajor = (minorTonic) => minorScale(minorTonic)[2];
/** The minor tonics that go with the circle's 15 majors: Abm .. A#m. */
export const MINOR_KEYS = CIRCLE.map((k) => ({ tonic: relativeMinor(k.tonic), fifths: k.fifths, major: k.tonic }));

/** The sharps or flats of a key signature, in order: D major -> ['F#', 'C#']. */
export function signatureNotes(fifths) {
  return fifths >= 0 ? SHARP_ORDER.slice(0, fifths).map((l) => l + '#') : FLAT_ORDER.slice(0, -fifths).map((l) => l + 'b');
}
export const signatureText = (fifths) => (fifths === 0 ? '0' : `${Math.abs(fifths)}${fifths > 0 ? '#' : 'b'}`);

/** Neighbours on the circle: clockwise adds a sharp (up a fifth), counter-clockwise adds a flat (up a fourth). */
export function neighbour(majorTonic, dir) {
  const i = CIRCLE.findIndex((k) => k.tonic === majorTonic), j = i + (dir > 0 ? 1 : -1);
  return j >= 0 && j < CIRCLE.length ? CIRCLE[j].tonic : null;
}

/** A triad from three spelled notes: its quality from the two stacked thirds. */
export function triadQuality(notes) {
  const [r, t, f] = notes.map((n) => pcOf(parseNote(n)));
  const a = mod(t - r, 12), b = mod(f - t, 12);
  if (a === 4 && b === 3) return 'maj';
  if (a === 3 && b === 4) return 'min';
  if (a === 3 && b === 3) return 'dim';
  if (a === 4 && b === 4) return 'aug';
  return null;
}
const SUFFIX = { maj: '', min: 'm', dim: 'dim', aug: '+' };
export const chordName = (root, quality) => root + SUFFIX[quality];

/** "F#m" -> { root: 'F#', quality: 'min' }. */
export function parseChord(s) {
  const m = /^([A-G](?:##|bb|#|b)?)(dim|m|\+)?$/.exec(String(s).trim());
  if (!m) return null;
  return { root: m[1], quality: { undefined: 'maj', m: 'min', dim: 'dim', '+': 'aug' }[m[2]] };
}

/** The notes of a named triad, spelled from the root: "Bm" -> B D F#. */
export function triadNotes(chord) {
  const c = parseChord(chord); if (!c) return null;
  const third = c.quality === 'maj' || c.quality === 'aug' ? 4 : 3;
  const fifth = { maj: 7, min: 7, dim: 6, aug: 8 }[c.quality];
  const s = spell(c.root, [0, 0, third, 0, fifth, 0, 0]);
  return [s[0], s[2], s[4]].map(noteName);
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
function numeral(deg, quality) {
  const r = ROMAN[deg];
  return quality === 'maj' ? r : quality === 'min' ? r.toLowerCase() : quality === 'dim' ? r.toLowerCase() + '°' : r + '+';
}

/**
 * The seven triads of a key. mode: 'major' | 'minor' (natural) | 'harmonic'.
 * Each: { degree, numeral, name, notes, quality }.
 */
export function diatonicChords(tonic, mode = 'major') {
  const scale = mode === 'major' ? majorScale(tonic) : mode === 'minor' ? minorScale(tonic) : harmonicMinorScale(tonic);
  return scale.map((_, d) => {
    const notes = [scale[d], scale[(d + 2) % 7], scale[(d + 4) % 7]];
    const quality = triadQuality(notes);
    return { degree: d, numeral: numeral(d, quality), name: chordName(scale[d], quality), notes, quality };
  });
}

/** Harmonic function of a major-key degree: T tonic, P predominant, D dominant. */
export const FUNCTION = ['T', 'P', 'T', 'P', 'D', 'T', 'D'];
/** Degrees that may follow a degree under the common-practice rule. */
export function allowedNext(degree) {
  const f = FUNCTION[degree];
  if (f === 'T') return [0, 1, 2, 3, 4, 5, 6].filter((d) => d !== degree);
  if (degree === 3) return [0, 1, 4, 6]; // IV -> V or vii°, IV -> ii (a predominant chain), or IV -> I (plagal, "amen")
  if (degree === 1) return [4, 6]; // ii -> V or vii°
  return [0, 5]; // V or vii° -> I (authentic) or vi (deceptive)
}

/** Every key (major and minor) whose chords include all of `names`. Used to judge "what key is this in?". */
export function keysContaining(names) {
  const out = [];
  for (const k of CIRCLE) {
    const set = new Set(diatonicChords(k.tonic, 'major').map((c) => c.name));
    if (names.every((n) => set.has(n))) out.push(k.tonic, relativeMinor(k.tonic) + 'm');
  }
  return out;
}

/** Move a note by `semis` semitones and `letters` letter steps, keeping the spelling honest. */
export function transposeNote(note, letters, semis) {
  const n = parseNote(note), letter = mod(n.letter + letters, 7);
  let acc = mod(pcOf(n) + semis - NATURAL_PC[letter], 12);
  if (acc > 6) acc -= 12;
  return noteName({ letter, acc });
}
/** The letter and semitone distance from one tonic up to another. */
export function interval(from, to) {
  const a = parseNote(from), b = parseNote(to);
  return { letters: mod(b.letter - a.letter, 7), semis: mod(pcOf(b) - pcOf(a), 12) };
}
