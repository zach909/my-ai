/**
 * exam-answer-codec.mjs -- how a network's readout vector becomes an exam answer.
 *
 * build-capability-exam-network.mjs used to train each readout toward embedText(answer, 16) (the hashed n-gram
 * embedding in neuro-lang.ts) and count a question correct when the readout was within MSE 1e-3 of it. Measured over
 * 50 freshly generated exams (1,800 answers), that scoring was broken both ways:
 *
 *   - 93.7% of correct answers were unreachable: their embedding has a component of exactly +-1.0, and a tanh readout
 *     with clamped weights (bias <= 1) cannot get within the tolerance of 1.0. Even a network that knew every answer
 *     would have scored ~6%.
 *   - Different answers had the SAME embedding: "33", "51" and "3" all hash to one vector, as do "6" and "F", and
 *     "32" and "4". A network answering "3" to a question whose answer is 51 would have been graded correct.
 *   - The grading tolerance came from SELF_IMPROVE_TOLERANCE, a hyperparameter the loop itself mutates, so a
 *     candidate could loosen its own grading.
 *
 * This codec is lossless instead: each character of the answer is one readout dimension, a printable ASCII code
 * mapped evenly into [-0.9, 0.9] (inside tanh's reach), padded with spaces. The readout is decoded back to text by
 * rounding each dimension to the nearest code, and the text is graded by capability-exam.mjs's own gradeAnswer()
 * (exact match, or a number within its 1% relative tolerance), the grader the exam has always defined. Nothing about
 * the questions, the grader or the pass threshold changes; a wrong answer can no longer pass, and a right one can.
 *
 * Decoding is strict: neighbouring codes are 1.8/94 ~= 0.019 apart, so every dimension must be within ~0.0096 of its
 * target to read back as the same character (tighter than the old average MSE of 1e-3, i.e. RMS 0.032).
 */

const FIRST = 32 // ' '
const LAST = 126 // '~'
const SPAN = LAST - FIRST
const LOW = -0.9
const HIGH = 0.9
const STEP = (HIGH - LOW) / SPAN

/** The readout value for one printable ASCII character code. */
const level = (code) => LOW + (code - FIRST) * STEP

/**
 * The target vector for an answer: one dimension per character, padded with spaces. Null when the answer does not
 * fit (longer than `dims`, or a character outside printable ASCII); such a question cannot be answered by this
 * readout and is graded wrong, never skipped.
 */
export function encodeAnswer(answer, dims) {
  const text = String(answer)
  if (text.length > dims) return null
  const vec = new Array(dims)
  for (let d = 0; d < dims; d++) {
    const code = d < text.length ? text.charCodeAt(d) : FIRST
    if (code < FIRST || code > LAST) return null
    vec[d] = level(code)
  }
  return vec
}

/** The text a readout vector spells: each dimension rounded to the nearest character, trailing padding removed. */
export function decodeAnswer(vec) {
  let out = ''
  for (const v of vec) {
    const x = Number.isFinite(v) ? v : LOW
    let code = Math.round((x - LOW) / STEP) + FIRST
    if (code < FIRST) code = FIRST
    if (code > LAST) code = LAST
    out += String.fromCharCode(code)
  }
  return out.replace(/ +$/, '')
}

/** Half the distance between two neighbouring characters: the largest per-dimension error that still decodes. */
export const DECODE_MARGIN = STEP / 2
