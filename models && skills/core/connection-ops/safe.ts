/**
 * Number guards shared by every connection operation.
 *
 * A connection's output goes straight back into the mesh's settle loop, so
 * one NaN or Infinity would poison every neuron it reaches on the next
 * iteration. Every operation in this folder ends in fin(): NaN becomes 0 and
 * anything past +-BOUND is held at the bound. Fast-growing functions
 * (factorial, tetration, Ackermann, ...) stop computing once they pass the
 * bound instead of trying to reach the real value.
 */

/** Largest magnitude a connection may output. */
export const BOUND = 1e12;
/** Hard cap on loop counts inside any single operation call. */
export const MAX_STEPS = 10_000;
/** Largest integer argument that integer-only functions accept (sieves etc.). */
export const MAX_INT_ARG = 1_000_000;

/** NaN -> 0, +-Infinity and anything past +-BOUND -> +-BOUND. */
export function fin(x: number): number {
  if (x !== x) return 0;
  if (x > BOUND) return BOUND;
  if (x < -BOUND) return -BOUND;
  return x;
}

/** Round to the nearest integer, then clamp to +-MAX_INT_ARG. */
export function toInt(x: number): number {
  if (x !== x) return 0;
  const r = Math.round(x);
  return r > MAX_INT_ARG ? MAX_INT_ARG : r < -MAX_INT_ARG ? -MAX_INT_ARG : r;
}

/** Non-negative integer, clamped to [0, cap]. */
export function toNat(x: number, cap: number = MAX_INT_ARG): number {
  const n = toInt(x);
  return n < 0 ? 0 : n > cap ? cap : n;
}

/** Division that returns 0 for a zero (or tiny) denominator instead of Infinity. */
export function sdiv(a: number, b: number): number {
  if (b === 0 || b !== b) return 0;
  return fin(a / b);
}

/** Log of a positive number; non-positive input -> log of the smallest positive double. */
export function slog(x: number): number {
  return Math.log(x > 0 ? x : Number.MIN_VALUE);
}

/** exp() that cannot overflow past BOUND. */
export function sexp(x: number): number {
  return x > 27.6 ? BOUND : Math.exp(x);
}

/** Multiply, stopping at the bound. */
export function smul(a: number, b: number): number {
  return fin(a * b);
}

export function clampNum(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/** Bigint-safe gcd on doubles holding integers. */
export function igcd(a: number, b: number): number {
  a = Math.abs(Math.round(a)); b = Math.abs(Math.round(b));
  let steps = 0;
  while (b && steps++ < MAX_STEPS) { const t = a % b; a = b; b = t; }
  return a;
}

/** Proper mathematical modulo: result has the sign of m (Euclidean when m > 0). */
export function imod(a: number, m: number): number {
  if (m === 0) return 0;
  const r = a % m;
  return r !== 0 && (r < 0) !== (m < 0) ? r + m : r;
}

/** (a * b) mod m without losing precision for m up to 2^53, via BigInt. */
const okInt = (...xs: number[]) => xs.every((v) => Number.isFinite(v) && Math.abs(v) <= 2 ** 53);
export function mulmod(a: number, b: number, m: number): number {
  if (m === 0 || !okInt(a, b, m)) return 0;
  const M = BigInt(Math.abs(Math.round(m)));
  if (M === 0n) return 0;
  let r = (BigInt(Math.round(a)) * BigInt(Math.round(b))) % M;
  if (r < 0n) r += M;
  return Number(r);
}

export function powmod(b: number, e: number, m: number): number {
  if (!okInt(b, e, m)) return 0;
  m = Math.abs(Math.round(m));
  if (m === 0) return 0;
  if (m === 1) return 0;
  let E = BigInt(Math.max(0, Math.round(e)));
  const M = BigInt(m);
  let B = BigInt(Math.round(b)) % M; if (B < 0n) B += M;
  let r = 1n;
  while (E > 0n) { if (E & 1n) r = (r * B) % M; B = (B * B) % M; E >>= 1n; }
  return Number(r);
}

/** Simple complex numbers for the transforms and analysis helpers. */
export interface Complex { re: number; im: number; }
export const C = {
  of: (re: number, im = 0): Complex => ({ re, im }),
  add: (a: Complex, b: Complex): Complex => ({ re: a.re + b.re, im: a.im + b.im }),
  sub: (a: Complex, b: Complex): Complex => ({ re: a.re - b.re, im: a.im - b.im }),
  mul: (a: Complex, b: Complex): Complex => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re }),
  div: (a: Complex, b: Complex): Complex => {
    const d = b.re * b.re + b.im * b.im;
    if (d === 0) return { re: 0, im: 0 };
    return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
  },
  scale: (a: Complex, s: number): Complex => ({ re: a.re * s, im: a.im * s }),
  abs: (a: Complex): number => Math.hypot(a.re, a.im),
  arg: (a: Complex): number => Math.atan2(a.im, a.re),
  exp: (a: Complex): Complex => { const e = Math.exp(a.re); return { re: e * Math.cos(a.im), im: e * Math.sin(a.im) }; },
  expi: (t: number): Complex => ({ re: Math.cos(t), im: Math.sin(t) }),
  conj: (a: Complex): Complex => ({ re: a.re, im: -a.im }),
  log: (a: Complex): Complex => ({ re: Math.log(Math.hypot(a.re, a.im)), im: Math.atan2(a.im, a.re) }),
  sqrt: (a: Complex): Complex => {
    const r = Math.hypot(a.re, a.im);
    const re = Math.sqrt((r + a.re) / 2);
    const im = Math.sign(a.im || 1) * Math.sqrt(Math.max(0, (r - a.re) / 2));
    return { re, im };
  },
};
