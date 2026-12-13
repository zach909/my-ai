// The music randomizer (training/music): its theory checked against facts written out by hand (the owner's circle of
// fifths drawing), its judges, and its trainer track.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CIRCLE, majorScale, minorScale, harmonicMinorScale, relativeMinor, signatureNotes, neighbour, triadNotes,
  diatonicChords, allowedNext, keysContaining, triadQuality,
} from '../../training/music/theory.mjs';
import { makeExample, rng, check, LEVELS } from '../../training/music/generate.mjs';
import { BUILTIN_TASK_TRACKS, taskExamples, splitOf } from '../../training/trainer/tracks.mjs';

test('the circle matches the drawing: majors outside with their sharps/flats, relative minors inside', () => {
  const drawn = { C: ['Am', 0], G: ['Em', 1], D: ['Bm', 2], A: ['F#m', 3], E: ['C#m', 4], B: ['G#m', 5], 'F#': ['D#m', 6],
    'C#': ['A#m', 7], F: ['Dm', -1], Bb: ['Gm', -2], Eb: ['Cm', -3], Ab: ['Fm', -4], Db: ['Bbm', -5], Gb: ['Ebm', -6], Cb: ['Abm', -7] };
  for (const k of CIRCLE) {
    const [minor, fifths] = drawn[k.tonic];
    assert.equal(k.fifths, fifths, k.tonic);
    assert.equal(relativeMinor(k.tonic) + 'm', minor, k.tonic);
  }
  assert.deepEqual(signatureNotes(4), ['F#', 'C#', 'G#', 'D#']);
  assert.deepEqual(signatureNotes(-3), ['Bb', 'Eb', 'Ab']);
  assert.equal(neighbour('C', 1), 'G'); assert.equal(neighbour('C', -1), 'F'); assert.equal(neighbour('C#', 1), null);
});

test('scales are spelled one letter each, with the right accidentals', () => {
  assert.equal(majorScale('F#').join(' '), 'F# G# A# B C# D# E#');
  assert.equal(majorScale('Gb').join(' '), 'Gb Ab Bb Cb Db Eb F');
  assert.equal(majorScale('Bb').join(' '), 'Bb C D Eb F G A');
  assert.equal(minorScale('E').join(' '), 'E F# G A B C D');
  assert.equal(minorScale('C').join(' '), 'C D Eb F G Ab Bb');
  assert.equal(harmonicMinorScale('A').join(' '), 'A B C D E F G#');
  // every major scale's sharps/flats are exactly its key signature
  for (const k of CIRCLE) {
    const accs = majorScale(k.tonic).filter((n) => n.length > 1).sort();
    assert.deepEqual(accs, signatureNotes(k.fifths).sort(), k.tonic);
  }
});

test('chords: triad notes, qualities, and the seven chords of a key', () => {
  assert.deepEqual(triadNotes('Bm'), ['B', 'D', 'F#']);
  assert.deepEqual(triadNotes('Eb'), ['Eb', 'G', 'Bb']);
  assert.deepEqual(triadNotes('F#dim'), ['F#', 'A', 'C']);
  assert.equal(triadQuality(['C', 'E', 'G#']), 'aug');
  assert.deepEqual(diatonicChords('G').map((c) => `${c.numeral}:${c.name}`), ['I:G', 'ii:Am', 'iii:Bm', 'IV:C', 'V:D', 'vi:Em', 'vii°:F#dim']);
  assert.deepEqual(diatonicChords('A', 'minor').map((c) => c.numeral), ['i', 'ii°', 'III', 'iv', 'v', 'VI', 'VII']);
  assert.equal(diatonicChords('A', 'harmonic')[4].name, 'E'); // harmonic minor's V is major
  assert.deepEqual(allowedNext(4), [0, 5]); // V -> I or vi
  assert.ok(keysContaining(['G', 'C', 'D']).includes('G') && keysContaining(['G', 'C', 'D']).includes('Em'));
});

test('every generated example is answered correctly by its own answer, and judges refuse rule breaks', () => {
  const r = rng(11);
  for (let i = 0; i < 3000; i++) {
    const ex = makeExample(i % LEVELS, r);
    assert.ok(check(ex, ex.a), `${ex.q} -> ${ex.a}`);
    assert.ok(!check(ex, 'X'), ex.q);
    assert.ok(ex.why.length > 10);
  }
  // an open "write" question accepts another good progression and refuses a bad one
  let w; const r2 = rng(5);
  while (!w || w.task !== 'write' || !w.q.includes('in C=') || !w.q.startsWith('write 4')) w = makeExample(3, r2);
  assert.ok(check(w, 'C F G C'));
  assert.ok(check(w, 'C Am Dm G'));
  assert.ok(!check(w, 'C G F C'), 'V -> IV breaks the dominant-resolves rule');
  assert.ok(!check(w, 'C F G Bb'), 'Bb is not in C major');
});

test('the trainer track: splits by content, fits the small window, scores by rule', () => {
  const t = BUILTIN_TASK_TRACKS.find((x) => x.id === 'music:theory');
  assert.ok(t && t.levels === LEVELS);
  const fits = (a, b) => a.length + b.length + 2 <= 97; // the small model's window
  for (let lv = 0; lv < LEVELS; lv++) {
    const val = taskExamples(t, lv, 'val', 40, fits), test_ = taskExamples(t, lv, 'test', 40, fits);
    assert.ok(val.length >= 30 && test_.length >= 30, `level ${lv}: ${val.length}/${test_.length}`);
    for (const e of val) { assert.equal(splitOf(e.key), 'val'); assert.ok(e.judge(e.target)); }
  }
});
