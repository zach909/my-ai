/**
 * Scalar operations: arithmetic and means (list 1, section 1), powers, roots
 * and hyperoperations (section 2), comparison, rounding and activation
 * functions (section 3), and trigonometric / hyperbolic functions (section 6).
 *
 * Every function takes and returns plain numbers and is total: bad input gives
 * a finite answer (usually 0) rather than NaN, and fast-growing functions stop
 * at BOUND. See safe.ts.
 */
import { BOUND, MAX_STEPS, fin, sdiv, slog, sexp, toInt, toNat, imod, clampNum } from './safe.js';

// ---------------------------------------------------------------------------
// 1. Arithmetic
// ---------------------------------------------------------------------------
export const add = (a: number, b: number) => fin(a + b);
export const sub = (a: number, b: number) => fin(a - b);
export const mul = (a: number, b: number) => fin(a * b);
export const div = (a: number, b: number) => sdiv(a, b);
/** Floor division (Python //, Haskell div): rounds toward -infinity. */
export const floorDiv = (a: number, b: number) => (b === 0 ? 0 : fin(Math.floor(a / b)));
/** Truncated division (C /, Haskell quot): rounds toward zero. */
export const quot = (a: number, b: number) => (b === 0 ? 0 : fin(Math.trunc(a / b)));
export const ceilDiv = (a: number, b: number) => (b === 0 ? 0 : fin(Math.ceil(a / b)));
/** Euclidean division: the quotient whose remainder is always >= 0. */
export const euclidDiv = (a: number, b: number) => (b === 0 ? 0 : fin(b > 0 ? Math.floor(a / b) : Math.ceil(a / b)));
/** Floored modulo (Python %): sign follows the divisor. */
export const mod = (a: number, b: number) => (b === 0 ? 0 : fin(imod(a, b)));
/** Truncated remainder (C %, rem): sign follows the dividend. */
export const rem = (a: number, b: number) => (b === 0 ? 0 : fin(a % b));
/** Euclidean remainder: always in [0, |b|). */
export const euclidMod = (a: number, b: number) => (b === 0 ? 0 : fin(imod(a, Math.abs(b))));
export const unaryPlus = (x: number) => fin(+x);
export const negate = (x: number) => fin(-x);
export const reciprocal = (x: number) => sdiv(1, x);
export const percent = (x: number) => fin(x / 100);
export const permille = (x: number) => fin(x / 1000);
export const basisPoint = (x: number) => fin(x / 10000);
/** a : b as a single number a / b. */
export const ratio = (a: number, b: number) => sdiv(a, b);
/** Proportion a : b :: c : d, solved for the fourth term d = b c / a. */
export const fourthProportional = (a: number, b: number, c: number) => sdiv(b * c, a);
/** 1 when a : b :: c : d holds (to relative tolerance tol), else 0. */
export const isProportion = (a: number, b: number, c: number, d: number, tol = 1e-9) =>
  Math.abs(a * d - b * c) <= tol * Math.max(1, Math.abs(a * d), Math.abs(b * c)) ? 1 : 0;
/** Mediant of a/b and c/d: (a + c) / (b + d). */
export const mediant = (a: number, b: number, c: number, d: number) => sdiv(a + c, b + d);

// ---------------------------------------------------------------------------
// 1. Means. Defined for positive inputs; values <= 0 are lifted to a tiny
// positive number so the mean stays finite (a mean of negatives has no
// standard meaning for the geometric family).
// ---------------------------------------------------------------------------
const EPS = 1e-300;
const pos = (x: number) => (x > EPS ? x : EPS);

export function arithmeticMean(xs: number[]): number {
  if (!xs.length) return 0;
  let s = 0; for (const x of xs) s += x; return fin(s / xs.length);
}
export function weightedMean(xs: number[], ws: number[]): number {
  let s = 0, t = 0;
  for (let i = 0; i < xs.length; i++) { const w = ws[i] ?? 0; s += w * xs[i]; t += w; }
  return sdiv(s, t);
}
/** Generalised (Hoelder) power mean M_p. p = 0 is the geometric mean, +-Infinity max/min. */
export function powerMean(xs: number[], p: number, ws?: number[]): number {
  if (!xs.length) return 0;
  const n = xs.length;
  const w = (i: number) => (ws ? ws[i] ?? 0 : 1 / n);
  let tw = 0; for (let i = 0; i < n; i++) tw += w(i);
  if (tw <= 0) return 0;
  if (p === Infinity) return fin(Math.max(...xs));
  if (p === -Infinity) return fin(Math.min(...xs));
  if (Math.abs(p) < 1e-12) {
    let s = 0; for (let i = 0; i < n; i++) s += w(i) * slog(pos(xs[i]));
    return fin(Math.exp(s / tw));
  }
  if (p === 1) { let s = 0; for (let i = 0; i < n; i++) s += w(i) * xs[i]; return fin(s / tw); }
  // Work in log space so large p cannot overflow.
  const logs = xs.map((x) => p * slog(pos(x)));
  const m = Math.max(...logs);
  let s = 0; for (let i = 0; i < n; i++) s += w(i) * Math.exp(logs[i] - m);
  return fin(Math.exp((m + Math.log(s / tw)) / p));
}
export const geometricMean = (xs: number[]) => powerMean(xs, 0);
export const harmonicMean = (xs: number[]) => powerMean(xs, -1);
export const quadraticMean = (xs: number[]) => powerMean(xs, 2);
export const cubicMean = (xs: number[]) => powerMean(xs, 3);
/** Lehmer mean L_p = sum x^p / sum x^(p-1). */
export function lehmerMean(xs: number[], p: number): number {
  let a = 0, b = 0;
  for (const x of xs) { const v = pos(x); a += Math.pow(v, p); b += Math.pow(v, p - 1); }
  return sdiv(a, b);
}
export const contraharmonicMean = (xs: number[]) => lehmerMean(xs, 2);
export const heronianMean = (a: number, b: number) => fin((pos(a) + Math.sqrt(pos(a) * pos(b)) + pos(b)) / 3);
/** Heinz mean (a^t b^(1-t) + a^(1-t) b^t) / 2, t in [0, 1/2]. */
export function heinzMean(a: number, b: number, t = 0.25): number {
  a = pos(a); b = pos(b); t = clampNum(t, 0, 0.5);
  return fin((Math.pow(a, t) * Math.pow(b, 1 - t) + Math.pow(a, 1 - t) * Math.pow(b, t)) / 2);
}
export function logarithmicMean(a: number, b: number): number {
  a = pos(a); b = pos(b);
  if (Math.abs(a - b) <= 1e-12 * Math.max(a, b)) return fin(a);
  return fin((a - b) / (Math.log(a) - Math.log(b)));
}
export function identricMean(a: number, b: number): number {
  a = pos(a); b = pos(b);
  if (Math.abs(a - b) <= 1e-12 * Math.max(a, b)) return fin(a);
  return fin(Math.exp((b * Math.log(b) - a * Math.log(a)) / (b - a) - 1));
}
/** Stolarsky mean S_p; p = 0 logarithmic, p = 1 identric, p = 2 arithmetic. */
export function stolarskyMean(a: number, b: number, p: number): number {
  a = pos(a); b = pos(b);
  if (Math.abs(a - b) <= 1e-12 * Math.max(a, b)) return fin(a);
  if (Math.abs(p) < 1e-12) return logarithmicMean(a, b);
  if (Math.abs(p - 1) < 1e-12) return identricMean(a, b);
  const v = (Math.pow(a, p) - Math.pow(b, p)) / (p * (a - b));
  return fin(Math.pow(pos(v), 1 / (p - 1)));
}
/** Arithmetic-geometric mean (Gauss). */
export function agm(a: number, b: number): number {
  a = pos(a); b = pos(b);
  for (let i = 0; i < 64 && Math.abs(a - b) > 1e-15 * a; i++) { const t = (a + b) / 2; b = Math.sqrt(a * b); a = t; }
  return fin(a);
}
/** Geometric-harmonic mean. */
export function ghm(a: number, b: number): number {
  a = pos(a); b = pos(b);
  for (let i = 0; i < 64 && Math.abs(a - b) > 1e-15 * a; i++) { const t = Math.sqrt(a * b); b = 2 * a * b / (a + b); a = t; }
  return fin(a);
}

// ---------------------------------------------------------------------------
// 2. Exponential, root and hyperoperations
// ---------------------------------------------------------------------------
export const successor = (n: number) => fin(n + 1);
export const predecessor = (n: number) => fin(n - 1);
/** x^y. A negative base with a non-integer exponent gives -(|x|^y) (odd-root style) instead of NaN. */
export function power(x: number, y: number): number {
  if (x < 0 && !Number.isInteger(y)) return fin(-Math.pow(-x, y));
  return fin(Math.pow(x, y));
}
export const square = (x: number) => fin(x * x);
export const cube = (x: number) => fin(x * x * x);
export const fourthPower = (x: number) => fin(x * x * x * x);
export const sqrt = (x: number) => fin(Math.sqrt(Math.max(0, x)));
export const cbrt = (x: number) => fin(Math.cbrt(x));
export const fourthRoot = (x: number) => fin(Math.pow(Math.max(0, x), 0.25));
/** n-th root; odd integer n keeps the sign of x. */
export function nthRoot(x: number, n: number): number {
  if (n === 0) return 0;
  const ni = Math.round(n);
  if (x < 0 && ni === n && Math.abs(ni) % 2 === 1) return fin(-Math.pow(-x, 1 / n));
  return fin(Math.pow(Math.max(0, x), 1 / n));
}
export const exp = (x: number) => fin(sexp(x));
export const expm1 = (x: number) => fin(x > 27.6 ? BOUND : Math.expm1(x));
export const ln = (x: number) => fin(slog(x));
export const log1p = (x: number) => fin(Math.log1p(Math.max(-1 + 1e-300, x)));
export const log10 = (x: number) => fin(Math.log10(x > 0 ? x : Number.MIN_VALUE));
export const log2 = (x: number) => fin(Math.log2(x > 0 ? x : Number.MIN_VALUE));
export function logBase(x: number, b: number): number {
  if (b <= 0 || b === 1) return 0;
  return sdiv(slog(x), Math.log(b));
}
/** Iterated logarithm log*(x) in base b (default e): how many logs until <= 1. */
export function iteratedLog(x: number, b = Math.E): number {
  if (b <= 1) return 0;
  let n = 0;
  while (x > 1 && n < MAX_STEPS) { x = Math.log(x) / Math.log(b); n++; }
  return n;
}
/**
 * Tetration x^^h (x to the power itself h times). Integer heights are exact
 * until the tower passes BOUND; a non-integer height uses the standard linear
 * approximation on (-1, 0] (x^^h = 1 + h there), which is continuous but not
 * Kneser's analytic tetration.
 */
export function tetration(x: number, h: number): number {
  if (h <= -1) return h === -1 ? 0 : 0;
  const whole = Math.ceil(h);
  let r = 1 + (h - whole); // base value on (-1, 0]
  for (let i = 0; i < whole && i < MAX_STEPS; i++) {
    r = power(x, r);
    if (Math.abs(r) >= BOUND) return fin(r);
  }
  return fin(r);
}
/** Super-root: the x >= 1 with x^^n = y (bisection). */
export function superRoot(y: number, n = 2): number {
  n = Math.max(1, Math.round(n));
  if (y <= 1) return 1;
  let lo = 1, hi = Math.max(2, Math.min(y, 1e6));
  while (tetration(hi, n) < y && hi < BOUND) hi *= 2;
  for (let i = 0; i < 64; i++) {
    const m = (lo + hi) / 2;
    if (tetration(m, n) < y) lo = m; else hi = m;
  }
  return fin((lo + hi) / 2);
}
/** Super-logarithm slog_b(x), inverse of the linearly-approximated tetration above. */
export function superLog(x: number, b = Math.E): number {
  if (b <= 1) return 0;
  let n = 0;
  const lb = Math.log(b);
  while (x > 1 && n < MAX_STEPS) { x = Math.log(x) / lb; n++; }
  while (x <= 0 && n > -MAX_STEPS) { x = Math.pow(b, x); n--; }
  return fin(n + x - 1);
}
/**
 * General hyperoperation H_n(a, b): H_0 = b + 1, H_1 = a + b, H_2 = a b,
 * H_3 = a^b, H_4 tetration, H_5 pentation, ... b is rounded to a natural
 * number for n >= 4. Stops at BOUND.
 */
export function hyper(n: number, a: number, b: number): number {
  n = toNat(n, 64);
  if (n === 0) return fin(b + 1);
  if (n === 1) return fin(a + b);
  if (n === 2) return fin(a * b);
  if (n === 3) return power(a, b);
  const bn = toNat(b, MAX_STEPS);
  let r = 1; // H_n(a, 0) = 1 for n >= 3
  for (let i = 0; i < bn; i++) {
    r = hyper(n - 1, a, r);
    if (Math.abs(r) >= BOUND) return fin(r);
  }
  return fin(r);
}
export const pentation = (a: number, b: number) => hyper(5, a, b);
export const hexation = (a: number, b: number) => hyper(6, a, b);
export const heptation = (a: number, b: number) => hyper(7, a, b);
/** Knuth's a (up-arrow ^n) b = H_(n+2)(a, b). */
export const upArrow = (a: number, n: number, b: number) => hyper(toNat(n, 62) + 2, a, b);

/** Conway chained arrows a -> b -> c -> ... on positive integers. Stops at BOUND. */
export function conwayChain(chain: number[]): number {
  let budget = MAX_STEPS;
  const go = (c: number[]): number => {
    if (budget-- <= 0) return BOUND;
    c = c.map((v) => Math.max(1, toInt(v)));
    if (c.length === 0) return 1;
    if (c.length === 1) return c[0];
    if (c.length === 2) return power(c[0], c[1]);
    const last = c[c.length - 1];
    if (last === 1) return go(c.slice(0, -1));
    const pen = c[c.length - 2];
    if (pen === 1) return go(c.slice(0, -2));
    const X = c.slice(0, -2);
    const inner = go([...X, pen - 1, last]);
    if (inner >= BOUND) return BOUND;
    return go([...X, inner, last - 1]);
  };
  return fin(go(chain));
}

/** Bowers' Exploding Array Function on linear arrays {a, b, c, ...}. Stops at BOUND. */
export function beaf(arr: number[]): number {
  let budget = MAX_STEPS;
  const go = (a0: number[]): number => {
    if (budget-- <= 0) return BOUND;
    const A = a0.map((v) => Math.max(1, toInt(v)));
    while (A.length > 2 && A[A.length - 1] === 1) A.pop();
    if (A.length === 0) return 1;
    if (A.length === 1) return A[0];
    if (A.length === 2) return power(A[0], A[1]);
    const [a, b] = A;
    if (b === 1) return a;
    if (A[2] === 1) {
      // Find the pilot: first entry after b that is not 1.
      let k = 3; while (A[k] === 1) k++;
      const B = A.slice();
      B[k] = A[k] - 1;
      B[k - 1] = go([a, b - 1, ...A.slice(2)]);
      if (B[k - 1] >= BOUND) return BOUND;
      for (let i = 2; i < k - 1; i++) B[i] = a;
      B[1] = a;
      return go(B);
    }
    const inner = go([a, b - 1, ...A.slice(2)]);
    if (inner >= BOUND) return BOUND;
    return go([a, inner, A[2] - 1, ...A.slice(3)]);
  };
  return fin(go(arr));
}

/** Fast-growing hierarchy f_alpha(n) for finite alpha (alpha < 0 means omega). */
export function fastGrowing(alpha: number, n: number): number {
  n = toNat(n, MAX_STEPS);
  if (alpha < 0) alpha = n; // f_omega(n) = f_n(n)
  alpha = toNat(alpha, 64);
  let budget = MAX_STEPS;
  const f = (a: number, x: number): number => {
    if (budget-- <= 0 || x >= BOUND) return BOUND;
    if (a === 0) return x + 1;
    let r = x;
    const times = Math.min(x, MAX_STEPS);
    for (let i = 0; i < times; i++) { r = f(a - 1, r); if (r >= BOUND) return BOUND; }
    return r;
  };
  return fin(f(alpha, n));
}

/** Ackermann-Peter function A(m, n), closed forms for m <= 3, hyperoperations above. */
export function ackermann(m: number, n: number): number {
  m = toNat(m, 64); n = toNat(n, MAX_STEPS);
  if (m === 0) return n + 1;
  if (m === 1) return n + 2;
  if (m === 2) return 2 * n + 3;
  if (m === 3) return fin(Math.pow(2, n + 3) - 3);
  // Only A(4, 0), A(4, 1) and A(5, 0) are below BOUND. The rest reach it, so skip the deep recursion that finds
  // that out (over a millisecond a call for a large m, and a mesh makes thousands of calls).
  if (m > 5 || n > (m === 4 ? 1 : 0)) return BOUND - 3;
  return fin(hyper(m, 2, n + 3) - 3);
}
/** Sudan function F_n(x, y). */
export function sudan(n: number, x: number, y: number): number {
  n = toNat(n, 16); y = toNat(y, MAX_STEPS);
  let budget = MAX_STEPS;
  const F = (k: number, a: number, b: number): number => {
    if (budget-- <= 0 || Math.abs(a) >= BOUND) return BOUND;
    if (k === 0) return a + b;
    let prev = a; // F_k(a, 0) = a
    for (let j = 1; j <= b; j++) {
      prev = F(k - 1, prev, prev + j);
      if (prev >= BOUND) return BOUND;
    }
    return prev;
  };
  return fin(F(n, x, y));
}

// ---------------------------------------------------------------------------
// 3. Comparison, order, rounding and activations. Predicates return 1 / 0.
// ---------------------------------------------------------------------------
const b2n = (v: boolean) => (v ? 1 : 0);
export const eq = (a: number, b: number) => b2n(a === b);
export const neq = (a: number, b: number) => b2n(a !== b);
export const lt = (a: number, b: number) => b2n(a < b);
export const gt = (a: number, b: number) => b2n(a > b);
export const le = (a: number, b: number) => b2n(a <= b);
export const ge = (a: number, b: number) => b2n(a >= b);
/** a << b: |a| times `factor` is still at most |b| (factor defaults to 10). */
export const muchLess = (a: number, b: number, factor = 10) => b2n(a < b && Math.abs(a) * factor <= Math.abs(b));
export const muchGreater = (a: number, b: number, factor = 10) => muchLess(b, a, factor);
/** a ~= b within relative tolerance. */
export const approxEq = (a: number, b: number, tol = 1e-6) => b2n(Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b)));
/** a ~ b: their ratio is within tol of 1. */
export const asymptoticEq = (a: number, b: number, tol = 0.01) => b2n(b !== 0 && Math.abs(a / b - 1) <= tol);
/** a ≍ b: same order of magnitude (log10 ratio within `decades`). */
export const sameOrder = (a: number, b: number, decades = 1) =>
  b2n(Math.abs(Math.log10(Math.abs(a) || 1e-300) - Math.log10(Math.abs(b) || 1e-300)) < decades);
export const congruent = (a: number, b: number, m: number) => (m === 0 ? eq(a, b) : b2n(imod(Math.round(a) - Math.round(b), Math.round(m) || 1) === 0));
export const notCongruent = (a: number, b: number, m: number) => 1 - congruent(a, b, m);
/** a ∝ b: the proportionality constant a / b. */
export const proportionalConstant = (a: number, b: number) => sdiv(a, b);
export const abs = (x: number) => fin(Math.abs(x));
export const sign = (x: number) => (x > 0 ? 1 : x < 0 ? -1 : 0);
export const floor = (x: number) => fin(Math.floor(x));
export const ceil = (x: number) => fin(Math.ceil(x));
export const trunc = (x: number) => fin(Math.trunc(x));
export const frac = (x: number) => fin(x - Math.floor(x));
/** Nearest integer, ties to even (the IEEE default). */
export const nint = (x: number) => roundHalfEven(x);

export type RoundingMode = 'half-up' | 'half-down' | 'half-toward-zero' | 'half-away-from-zero' | 'half-even' | 'half-odd' | 'stochastic' | 'floor' | 'ceil' | 'toward-zero' | 'away-from-zero';
export function roundHalfUp(x: number) { return fin(Math.floor(x + 0.5)); }
export function roundHalfDown(x: number) { return fin(Math.ceil(x - 0.5)); }
export function roundHalfTowardZero(x: number) { return fin(Math.sign(x) * Math.ceil(Math.abs(x) - 0.5)); }
export function roundHalfAwayFromZero(x: number) { return fin(Math.sign(x) * Math.floor(Math.abs(x) + 0.5)); }
export function roundHalfEven(x: number) {
  const f = Math.floor(x), d = x - f;
  if (d > 0.5) return fin(f + 1);
  if (d < 0.5) return fin(f);
  return fin(f % 2 === 0 ? f : f + 1);
}
export function roundHalfOdd(x: number) {
  const f = Math.floor(x), d = x - f;
  if (d > 0.5) return fin(f + 1);
  if (d < 0.5) return fin(f);
  return fin(Math.abs(f % 2) === 1 ? f : f + 1);
}
export function roundStochastic(x: number, rand: () => number = Math.random) {
  const f = Math.floor(x);
  return fin(rand() < x - f ? f + 1 : f);
}
/** Round x to a multiple of `step` with the given mode. */
export function roundTo(x: number, mode: RoundingMode = 'half-even', step = 1, rand?: () => number): number {
  if (!(step > 0)) step = 1;
  const y = x / step;
  let r: number;
  switch (mode) {
    case 'half-up': r = roundHalfUp(y); break;
    case 'half-down': r = roundHalfDown(y); break;
    case 'half-toward-zero': r = roundHalfTowardZero(y); break;
    case 'half-away-from-zero': r = roundHalfAwayFromZero(y); break;
    case 'half-odd': r = roundHalfOdd(y); break;
    case 'stochastic': r = roundStochastic(y, rand); break;
    case 'floor': r = Math.floor(y); break;
    case 'ceil': r = Math.ceil(y); break;
    case 'toward-zero': r = Math.trunc(y); break;
    case 'away-from-zero': r = Math.sign(y) * Math.ceil(Math.abs(y)); break;
    default: r = roundHalfEven(y);
  }
  return fin(r * step);
}
export const min = (a: number, b: number) => (a < b ? a : b);
export const max = (a: number, b: number) => (a > b ? a : b);
export function argmin(xs: number[]): number { let k = -1, v = Infinity; xs.forEach((x, i) => { if (x < v) { v = x; k = i; } }); return k; }
export function argmax(xs: number[]): number { let k = -1, v = -Infinity; xs.forEach((x, i) => { if (x > v) { v = x; k = i; } }); return k; }
/** Infimum / supremum of a finite sample (its min / max). */
export const infimum = (xs: number[]) => (xs.length ? fin(Math.min(...xs)) : 0);
export const supremum = (xs: number[]) => (xs.length ? fin(Math.max(...xs)) : 0);
/** lim inf / lim sup of a finite sequence, estimated as inf / sup of its last `tail` fraction. */
export function limInf(xs: number[], tail = 0.5): number { const k = Math.floor(xs.length * (1 - tail)); return infimum(xs.slice(k)); }
export function limSup(xs: number[], tail = 0.5): number { const k = Math.floor(xs.length * (1 - tail)); return supremum(xs.slice(k)); }
export const clamp = (x: number, lo: number, hi: number) => (lo <= hi ? clampNum(x, lo, hi) : clampNum(x, hi, lo));

/** Error function: Maclaurin series below 3, continued fraction for erfc above. */
export function erf(x: number): number {
  if (x !== x) return 0;
  const s = Math.sign(x); x = Math.abs(x);
  if (x < 3) {
    let term = x, sum = x;
    for (let n = 1; n < 120; n++) { term *= -x * x / n; sum += term / (2 * n + 1); if (Math.abs(term) < 1e-17 * Math.abs(sum)) break; }
    return s * sum * 2 / Math.sqrt(Math.PI);
  }
  // Continued fraction for erfc, accurate for x >= 3.
  let f = 0;
  for (let n = 60; n >= 1; n--) f = n / 2 / (x + f);
  const erfc = Math.exp(-x * x) / Math.sqrt(Math.PI) / (x + f);
  return s * (1 - erfc);
}
export const relu = (x: number) => (x > 0 ? x : 0);
export const ramp = relu;
export const leakyRelu = (x: number, slope = 0.01) => (x > 0 ? x : fin(slope * x));
export const elu = (x: number, alpha = 1) => (x > 0 ? x : fin(alpha * Math.expm1(x)));
export const gelu = (x: number) => fin(0.5 * x * (1 + erf(x / Math.SQRT2)));
export const sigmoid = (x: number) => (x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x)));
export const swish = (x: number, beta = 1) => fin(x * sigmoid(beta * x));
export const softplus = (x: number) => fin(x > 30 ? x : Math.log1p(Math.exp(x)));
export const mish = (x: number) => fin(x * Math.tanh(softplus(x)));
/** Hard sigmoid: clamp(x / 6 + 1/2, 0, 1). */
export const hardSigmoid = (x: number) => clampNum(x / 6 + 0.5, 0, 1);
export function logSumExp(xs: number[]): number {
  if (!xs.length) return 0;
  const m = Math.max(...xs);
  if (!isFinite(m)) return fin(m);
  let s = 0; for (const x of xs) s += Math.exp(x - m);
  return fin(m + Math.log(s));
}
export function softmax(xs: number[], temperature = 1): number[] {
  if (!xs.length) return [];
  const t = temperature > 0 ? temperature : 1;
  const m = Math.max(...xs);
  const e = xs.map((x) => Math.exp((x - m) / t));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / s);
}

// ---------------------------------------------------------------------------
// 6. Trigonometric and hyperbolic
// ---------------------------------------------------------------------------
export const sin = (x: number) => Math.sin(x);
export const cos = (x: number) => Math.cos(x);
export const tan = (x: number) => fin(Math.tan(x));
export const csc = (x: number) => sdiv(1, Math.sin(x));
export const sec = (x: number) => sdiv(1, Math.cos(x));
export const cot = (x: number) => sdiv(Math.cos(x), Math.sin(x));
const unit = (x: number) => clampNum(x, -1, 1);
export const asin = (x: number) => Math.asin(unit(x));
export const acos = (x: number) => Math.acos(unit(x));
export const atan = (x: number) => Math.atan(x);
/** arccsc, arcsec are defined for |x| >= 1; inside (-1, 1) they return 0. */
export const acsc = (x: number) => (Math.abs(x) >= 1 ? Math.asin(1 / x) : 0);
export const asec = (x: number) => (Math.abs(x) >= 1 ? Math.acos(1 / x) : 0);
/** arccot with range (0, pi). */
export const acot = (x: number) => (x === 0 ? Math.PI / 2 : x > 0 ? Math.atan(1 / x) : Math.PI + Math.atan(1 / x));
export const atan2 = (y: number, x: number) => Math.atan2(y, x);
export const sincUnnormalized = (x: number) => (Math.abs(x) < 1e-8 ? 1 - x * x / 6 : Math.sin(x) / x);
export const sincNormalized = (x: number) => sincUnnormalized(Math.PI * x);
export const versin = (x: number) => 1 - Math.cos(x);
export const vercosin = (x: number) => 1 + Math.cos(x);
export const coversin = (x: number) => 1 - Math.sin(x);
export const covercosin = (x: number) => 1 + Math.sin(x);
export const haversin = (x: number) => (1 - Math.cos(x)) / 2;
export const havercosin = (x: number) => (1 + Math.cos(x)) / 2;
export const hacoversin = (x: number) => (1 - Math.sin(x)) / 2;
export const hacovercosin = (x: number) => (1 + Math.sin(x)) / 2;
export const exsec = (x: number) => fin(sec(x) - 1);
export const excsc = (x: number) => fin(csc(x) - 1);
/** Chord of the unit circle subtending angle x: 2 sin(x/2). */
export const crd = (x: number) => 2 * Math.sin(x / 2);
export const sinh = (x: number) => fin(Math.sinh(x));
export const cosh = (x: number) => fin(Math.cosh(x));
export const tanh = (x: number) => Math.tanh(x);
export const csch = (x: number) => sdiv(1, Math.sinh(x));
export const sech = (x: number) => sdiv(1, Math.cosh(x));
export const coth = (x: number) => sdiv(Math.cosh(x), Math.sinh(x));
export const asinh = (x: number) => fin(Math.asinh(x));
export const acosh = (x: number) => fin(Math.acosh(Math.max(1, x)));
export const atanh = (x: number) => fin(Math.atanh(clampNum(x, -1 + 1e-16, 1 - 1e-16)));
export const acsch = (x: number) => (x === 0 ? 0 : fin(Math.asinh(1 / x)));
export const asech = (x: number) => (x > 0 && x <= 1 ? fin(Math.acosh(1 / x)) : 0);
export const acoth = (x: number) => (Math.abs(x) > 1 ? fin(Math.atanh(1 / x)) : 0);
/** Gudermannian gd(x) = 2 atan(tanh(x / 2)). */
export const gd = (x: number) => 2 * Math.atan(Math.tanh(x / 2));
/** Inverse Gudermannian gd^-1(x) = artanh(sin x), defined on (-pi/2, pi/2). */
export const gdInv = (x: number) => fin(Math.atanh(clampNum(Math.sin(x), -1 + 1e-16, 1 - 1e-16)));

/** Lemniscate constant: sl has period 2 * LEMNISCATE_W. */
export const LEMNISCATE_W = 2.6220575542921198;
/**
 * Lemniscate sine sl(x): the solution of sl'' = -2 sl^3, sl(0) = 0, sl'(0) = 1,
 * integrated with RK4 after reducing x into one period.
 */
export function sl(x: number): number {
  const P = 2 * LEMNISCATE_W;
  let t = ((x % P) + P) % P;
  let sign = 1;
  if (t > LEMNISCATE_W) { t -= LEMNISCATE_W; sign = -1; } // sl(x + w) = -sl(x)
  const steps = Math.max(16, Math.ceil(t / 0.005));
  const h = t / steps;
  let y = 0, v = 1;
  const acc = (yy: number) => -2 * yy * yy * yy;
  for (let i = 0; i < steps; i++) {
    const k1y = v, k1v = acc(y);
    const k2y = v + h / 2 * k1v, k2v = acc(y + h / 2 * k1y);
    const k3y = v + h / 2 * k2v, k3v = acc(y + h / 2 * k2y);
    const k4y = v + h * k3v, k4v = acc(y + h * k3y);
    y += h / 6 * (k1y + 2 * k2y + 2 * k3y + k4y);
    v += h / 6 * (k1v + 2 * k2v + 2 * k3v + k4v);
  }
  return sign * y;
}
/** Lemniscate cosine cl(x) = sl(w/2 - x). */
export const cl = (x: number) => sl(LEMNISCATE_W / 2 - x);
