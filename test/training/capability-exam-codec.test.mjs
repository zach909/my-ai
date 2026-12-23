// The capability exam's answer codec (scripts/exam-answer-codec.mjs): a readout that spells the right answer is graded
// right, one that spells a wrong answer is graded wrong, and the old hashed-embedding targets' failures stay fixed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { encodeAnswer, decodeAnswer, DECODE_MARGIN } from '../../scripts/exam-answer-codec.mjs'
import { generateExam, gradeAnswer } from '../../scripts/capability-exam.mjs'

const DIMS = 16
const exams = Array.from({ length: 40 }, () => generateExam({ questionsPerDomain: 3 }))
const questions = exams.flatMap((e) => e.questions)

test('every exam answer fits the readout and reads back exactly', () => {
  for (const q of questions) {
    const vec = encodeAnswer(q.answer, DIMS)
    assert.ok(vec, `answer ${JSON.stringify(q.answer)} (${q.domain}) does not fit ${DIMS} dimensions`)
    assert.equal(decodeAnswer(vec), q.answer.replace(/ +$/, ''))
  }
})

test('every target is inside what a tanh readout can reach', () => {
  for (const q of questions) for (const v of encodeAnswer(q.answer, DIMS)) assert.ok(Math.abs(v) <= 0.9 + 1e-12)
})

test('different answers never share a target (the old embedding had "33" = "51" = "3", "6" = "F")', () => {
  const byKey = new Map()
  for (const q of questions) {
    const key = encodeAnswer(q.answer, DIMS).map((v) => v.toFixed(6)).join(',')
    const seen = byKey.get(key)
    if (seen !== undefined) assert.equal(seen, q.answer)
    byKey.set(key, q.answer)
  }
  for (const [a, b] of [['33', '51'], ['33', '3'], ['6', 'F'], ['32', '4']]) {
    assert.notDeepEqual(encodeAnswer(a, DIMS), encodeAnswer(b, DIMS))
  }
})

test('an oracle readout that spells the right answers scores 1.0 under gradeAnswer', () => {
  let correct = 0
  for (const q of questions) if (gradeAnswer(q.answer, decodeAnswer(encodeAnswer(q.answer, DIMS)))) correct++
  assert.equal(correct, questions.length)
})

test('a readout that spells another question\'s answer is graded wrong unless the answers really agree', () => {
  let falsePasses = 0
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i]
    const other = questions[(i + 7) % questions.length]
    const given = decodeAnswer(encodeAnswer(other.answer, DIMS))
    // gradeAnswer's own 1% numeric tolerance is the exam's rule; count passes it would not give the raw strings.
    if (gradeAnswer(q.answer, given) !== gradeAnswer(q.answer, other.answer)) falsePasses++
  }
  assert.equal(falsePasses, 0)
})

test('decoding tolerates noise below half a character step and no more', () => {
  const vec = encodeAnswer('238', DIMS)
  const near = vec.map((v, d) => v + (d % 2 ? 1 : -1) * DECODE_MARGIN * 0.9)
  assert.equal(decodeAnswer(near), '238')
  const off = [...vec]
  off[2] += DECODE_MARGIN * 2.2 // one character over: '8' -> '9'
  assert.equal(decodeAnswer(off), '239')
  // 239 vs 238 is within gradeAnswer's 1% tolerance for numbers; a two-character drift is not.
  off[1] -= DECODE_MARGIN * 2 * 5
  assert.equal(gradeAnswer('238', decodeAnswer(off)), false)
})

test('an answer that cannot be spelled has no target', () => {
  assert.equal(encodeAnswer('x'.repeat(DIMS + 1), DIMS), null)
  assert.equal(encodeAnswer('caf\u00e9', DIMS), null)
})
