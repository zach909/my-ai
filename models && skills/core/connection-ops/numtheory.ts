/**
 * Number theory and combinatorics (list 1, section 4). Integer functions round
 * their arguments; results past BOUND stop at BOUND. Factorisation is trial
 * division, so arguments are capped at FACTOR_CAP; sieved tables (pi, Mertens,
 * Chebyshev) are capped at SIEVE_CAP and built once, lazily.
 */
import { BOUND, MAX_STEPS, fin, toInt, toNat, igcd, imod, mulmod, powmod } from './safe.js';

export const FACTOR_CAP = 1e12;
export const SIEVE_CAP = 1_000_000;
const COMB_CAP = 400; // tables (Stirling, Bell, ...) grow past BOUND long before this

const natF = (x: number) => { const n = Math.round(Math.abs(x)); return n > FACTOR_CAP ? FACTOR_CAP : n; };

// --- Gamma / factorials -----------------------------------------------------
const LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
/** Gamma function (Lanczos, g = 7), reflection for x < 0.5. Poles give 0. */
export function gamma(x: number): number {
  if (Number.isInteger(x) && x <= 0) return 0;
  if (x < 0.5) return fin(Math.PI / (Math.sin(Math.PI * x) * gamma(1 - x)));
  if (x > 171.6) return BOUND;
  x -= 1;
  let a = LANCZOS[0];
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += LANCZOS[i] / (x + i);
  return fin(Math.sqrt(2 * Math.PI) * Math.pow(t, x + 0.5) * Math.exp(-t) * a);
}
export function lnGamma(x: number): number {
  if (x <= 0) return 0;
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lnGamma(1 - x);
  x -= 1;
  let a = LANCZOS[0];
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += LANCZOS[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
/** n! for integers (exact up to 170), Gamma(x + 1) for non-integers. */
export function factorial(x: number): number {
  if (!Number.isInteger(x)) return gamma(x + 1);
  if (x < 0) return 0;
  let r = 1;
  for (let i = 2; i <= x; i++) { r *= i; if (r >= BOUND) return BOUND; }
  return r;
}
/** Multifactorial n!^(k): n (n-k) (n-2k) ... ; k = 2 double, k = 3 triple. */
export function multifactorial(n: number, k = 1): number {
  n = toInt(n); k = Math.max(1, toInt(k));
  if (n < 0) return n > -k ? 1 : 0;
  let r = 1;
  for (let i = n; i > 0; i -= k) { r *= i; if (r >= BOUND) return BOUND; }
  return r;
}
export const doubleFactorial = (n: number) => multifactorial(n, 2);
export const tripleFactorial = (n: number) => multifactorial(n, 3);
/** Subfactorial !n: derangements of n items. */
export function subfactorial(n: number): number {
  n = toNat(n, COMB_CAP);
  if (n === 0) return 1;
  let a = 1, b = 0; // !0, !1
  for (let i = 2; i <= n; i++) { const c = (i - 1) * (a + b); a = b; b = c; if (b >= BOUND) return BOUND; }
  return n === 1 ? 0 : b;
}
export function primorial(n: number): number {
  n = toNat(n, SIEVE_CAP);
  let r = 1;
  for (let p = 2; p <= n; p++) if (isPrime(p)) { r *= p; if (r >= BOUND) return BOUND; }
  return r;
}
/** Compositorial: product of the composite numbers <= n (= n! / n#). */
export function compositorial(n: number): number {
  n = toNat(n, SIEVE_CAP);
  let r = 1;
  for (let k = 4; k <= n; k++) if (!isPrime(k)) { r *= k; if (r >= BOUND) return BOUND; }
  return r;
}
/** Hyperfactorial H(n) = prod k^k. */
export function hyperfactorial(n: number): number {
  n = toNat(n, COMB_CAP);
  let r = 1;
  for (let k = 2; k <= n; k++) { r *= Math.pow(k, k); if (r >= BOUND) return BOUND; }
  return r;
}
/** Superfactorial sf(n) = prod_{k<=n} k!. */
export function superfactorial(n: number): number {
  n = toNat(n, COMB_CAP);
  let r = 1, f = 1;
  for (let k = 2; k <= n; k++) { f *= k; r *= f; if (r >= BOUND) return BOUND; }
  return r;
}
/** Exponential factorial n^((n-1)^(...^1)). */
export function exponentialFactorial(n: number): number {
  n = toNat(n, COMB_CAP);
  let r = 1;
  for (let k = 2; k <= n; k++) { r = Math.pow(k, r); if (r >= BOUND) return BOUND; }
  return r;
}
/** Alternating factorial af(n) = sum_{i=1..n} (-1)^(n-i) i!. */
export function alternatingFactorial(n: number): number {
  n = toNat(n, COMB_CAP);
  let s = 0, f = 1;
  for (let i = 1; i <= n; i++) { f *= i; s += ((n - i) % 2 === 0 ? 1 : -1) * f; if (Math.abs(s) >= BOUND) return fin(s); }
  return fin(s);
}
/**
 * Bhargava factorial k!_S for a finite set S of integers, by p-orderings:
 * k!_S = prod over primes p of the p-sequence term nu_k(S, p).
 * For S = {0, 1, ..., n} it equals the ordinary k!.
 */
export function bhargavaFactorial(k: number, S: number[]): number {
  const set = [...new Set(S.map((v) => toInt(v)))];
  k = toNat(k, set.length - 1);
  if (set.length <= 1 || k === 0) return 1;
  let maxDiff = 0;
  for (const a of set) for (const b of set) maxDiff = Math.max(maxDiff, Math.abs(a - b));
  let result = 1;
  for (let p = 2; p <= Math.min(maxDiff, SIEVE_CAP); p++) {
    if (!isPrime(p)) continue;
    const used = new Array(set.length).fill(false);
    const order: number[] = [set[0]]; used[0] = true;
    let nu = 1;
    for (let step = 1; step <= k; step++) {
      let best = -1, bestV = Infinity;
      for (let i = 0; i < set.length; i++) {
        if (used[i]) continue;
        let v = 0;
        for (const a of order) { const d = set[i] - a; v += d === 0 ? 64 : padicValuation(d, p); }
        if (v < bestV) { bestV = v; best = i; }
      }
      used[best] = true; order.push(set[best]);
      if (step === k) nu = Math.pow(p, bestV);
    }
    result *= nu;
    if (result >= BOUND) return BOUND;
  }
  return fin(result);
}
/** Falling factorial (x)_n = x (x-1) ... (x-n+1). */
export function fallingFactorial(x: number, n: number): number {
  n = toNat(n, MAX_STEPS);
  let r = 1;
  for (let i = 0; i < n; i++) { r *= x - i; if (Math.abs(r) >= BOUND) return fin(r); }
  return fin(r);
}
/** Rising factorial / Pochhammer x^(n) = x (x+1) ... (x+n-1). */
export function risingFactorial(x: number, n: number): number {
  n = toNat(n, MAX_STEPS);
  let r = 1;
  for (let i = 0; i < n; i++) { r *= x + i; if (Math.abs(r) >= BOUND) return fin(r); }
  return fin(r);
}
export const permutations = (n: number, r: number) => (toInt(r) > toInt(n) || r < 0 ? 0 : fallingFactorial(toInt(n), toInt(r)));
export const circularPermutations = (n: number) => (toInt(n) <= 0 ? 0 : factorial(toInt(n) - 1));
/** Binomial coefficient; real n allowed (generalised), k a natural number. */
export function binomial(n: number, k: number): number {
  k = toInt(k);
  if (k < 0) return 0;
  if (Number.isInteger(n) && n >= 0 && k > n) return 0;
  if (Number.isInteger(n) && n >= 0) k = Math.min(k, n - k);
  let r = 1;
  for (let i = 1; i <= k && i <= MAX_STEPS; i++) { r = r * (n - k + i) / i; if (Math.abs(r) >= BOUND) return fin(r); }
  return fin(Number.isInteger(n) ? Math.round(r) : r);
}
export const multichoose = (n: number, k: number) => binomial(toInt(n) + toInt(k) - 1, k);
export function multinomial(ks: number[]): number {
  let total = 0, r = 1;
  for (const k0 of ks) {
    const k = toNat(k0, MAX_STEPS);
    for (let i = 1; i <= k; i++) { total++; r = r * total / i; if (r >= BOUND) return BOUND; }
  }
  return Math.round(r);
}
function table(n: number, k: number, fill: (T: number[][], i: number, j: number) => number, base: (i: number, j: number) => number | undefined): number {
  n = toNat(n, COMB_CAP); k = toNat(k, COMB_CAP);
  const T: number[][] = [];
  for (let i = 0; i <= n; i++) {
    T.push(new Array(k + 1).fill(0));
    for (let j = 0; j <= k; j++) {
      const b = base(i, j);
      T[i][j] = fin(b !== undefined ? b : fill(T, i, j));
    }
  }
  return T[n][k];
}
/** Unsigned Stirling numbers of the first kind [n k]. */
export const stirling1 = (n: number, k: number) => table(n, k,
  (T, i, j) => T[i - 1][j - 1] + (i - 1) * T[i - 1][j],
  (i, j) => (i === 0 && j === 0 ? 1 : i === 0 || j === 0 ? 0 : undefined));
/** Stirling numbers of the second kind {n k}. */
export const stirling2 = (n: number, k: number) => table(n, k,
  (T, i, j) => j * T[i - 1][j] + T[i - 1][j - 1],
  (i, j) => (i === 0 && j === 0 ? 1 : i === 0 || j === 0 ? 0 : undefined));
/** Unsigned Lah numbers L(n, k) = C(n-1, k-1) n! / k!. */
export function lah(n: number, k: number): number {
  n = toNat(n, COMB_CAP); k = toNat(k, COMB_CAP);
  if (n === 0 && k === 0) return 1;
  if (k === 0 || k > n) return 0;
  let r = binomial(n - 1, k - 1);
  for (let i = k + 1; i <= n; i++) { r *= i; if (r >= BOUND) return BOUND; }
  return fin(r);
}
export function bell(n: number): number {
  n = toNat(n, COMB_CAP);
  let row = [1];
  for (let i = 0; i < n; i++) {
    const next = [row[row.length - 1]];
    for (const v of row) next.push(fin(next[next.length - 1] + v));
    row = next;
  }
  return row[0];
}
export const catalan = (n: number) => { n = toNat(n, COMB_CAP); return fin(binomial(2 * n, n) / (n + 1)); };
/** Eulerian numbers <n k>: permutations of n with exactly k ascents. */
export const eulerian = (n: number, k: number) => table(n, k,
  (T, i, j) => (j + 1) * T[i - 1][j] + (i - j) * (j > 0 ? T[i - 1][j - 1] : 0),
  (i, j) => (i === 0 ? (j === 0 ? 1 : 0) : undefined));
export function narayana(n: number, k: number): number {
  n = toNat(n, COMB_CAP); k = toNat(k, COMB_CAP);
  if (k < 1 || k > n) return 0;
  return fin(binomial(n, k) * binomial(n, k - 1) / n);
}
export function motzkin(n: number): number {
  n = toNat(n, COMB_CAP);
  const M = [1, 1];
  for (let i = 2; i <= n; i++) M.push(fin(((2 * i + 1) * M[i - 1] + (3 * i - 3) * M[i - 2]) / (i + 2)));
  return M[n];
}
/** Large Schroeder numbers. */
export function schroeder(n: number): number {
  n = toNat(n, COMB_CAP);
  const S = [1, 2];
  for (let i = 2; i <= n; i++) S.push(fin((3 * (2 * i - 1) * S[i - 1] - (i - 2) * S[i - 2]) / (i + 1)));
  return S[n];
}
export function delannoy(m: number, n: number): number {
  m = toNat(m, COMB_CAP); n = toNat(n, COMB_CAP);
  let s = 0;
  for (let k = 0; k <= Math.min(m, n); k++) s += binomial(m, k) * binomial(n, k) * Math.pow(2, k);
  return fin(s);
}
/** Largest n whose partition counts are still below BOUND; larger n return BOUND. */
const PART_CAP = 400;
let P_TABLE: number[] | null = null, Q_TABLE: number[] | null = null;
/** Partition function p(n) via Euler's pentagonal number recurrence (table built once). */
export function partitions(n: number): number {
  n = toNat(n, PART_CAP + 1);
  if (n > PART_CAP) return BOUND;
  if (!P_TABLE) {
    const p = [1];
    for (let i = 1; i <= PART_CAP; i++) {
      let s = 0;
      for (let k = 1; ; k++) {
        const g1 = k * (3 * k - 1) / 2, g2 = k * (3 * k + 1) / 2;
        if (g1 > i) break;
        const sg = k % 2 ? 1 : -1;
        s += sg * p[i - g1];
        if (g2 <= i) s += sg * p[i - g2];
      }
      p.push(s);
    }
    P_TABLE = p;
  }
  return fin(P_TABLE[n]);
}
/** Partitions into distinct parts q(n) (table built once). */
export function distinctPartitions(n: number): number {
  n = toNat(n, PART_CAP + 1);
  if (n > PART_CAP) return BOUND;
  if (!Q_TABLE) {
    const q = new Array(PART_CAP + 1).fill(0); q[0] = 1;
    for (let k = 1; k <= PART_CAP; k++) for (let i = PART_CAP; i >= k; i--) q[i] += q[i - k];
    Q_TABLE = q;
  }
  return fin(Q_TABLE[n]);
}

// --- divisibility, gcd, modular arithmetic ----------------------------------
export const gcd = (a: number, b: number) => igcd(a, b);
export const lcm = (a: number, b: number) => { const g = igcd(a, b); return g === 0 ? 0 : fin(Math.abs(Math.round(a) / g * Math.round(b))); };
/** Extended Euclid: [g, x, y] with a x + b y = g. */
export function extendedGcd(a: number, b: number): [number, number, number] {
  a = toInt(a); b = toInt(b);
  let [r0, r1, s0, s1, t0, t1] = [a, b, 1, 0, 0, 1];
  let steps = 0;
  while (r1 !== 0 && steps++ < MAX_STEPS) {
    const q = Math.floor(r0 / r1);
    [r0, r1] = [r1, r0 - q * r1]; [s0, s1] = [s1, s0 - q * s1]; [t0, t1] = [t1, t0 - q * t1];
  }
  return r0 < 0 ? [-r0, -s0, -t0] : [r0, s0, t0];
}
export const divides = (a: number, b: number) => { a = Math.round(a); b = Math.round(b); return a === 0 ? (b === 0 ? 1 : 0) : (b % a === 0 ? 1 : 0); };
export const notDivides = (a: number, b: number) => 1 - divides(a, b);
/** p^k || n: p^k divides n exactly (p^(k+1) does not). */
export const exactlyDivides = (p: number, k: number, n: number) => (Math.round(n) !== 0 && padicValuation(n, p) === toInt(k) ? 1 : 0);
export const coprime = (a: number, b: number) => (igcd(a, b) === 1 ? 1 : 0);
export const modAdd = (a: number, b: number, m: number) => (m === 0 ? 0 : imod(Math.round(a) + Math.round(b), Math.round(m)));
export const modSub = (a: number, b: number, m: number) => (m === 0 ? 0 : imod(Math.round(a) - Math.round(b), Math.round(m)));
export const modMul = (a: number, b: number, m: number) => mulmod(a, b, m);
export const modPow = (b: number, e: number, m: number) => (e < 0 ? powmod(modInverse(b, m), -e, m) : powmod(b, e, m));
/** a^-1 mod m, or 0 when gcd(a, m) != 1. */
export function modInverse(a: number, m: number): number {
  m = Math.abs(toInt(m));
  if (m <= 1) return 0;
  const [g, x] = extendedGcd(imod(toInt(a), m), m);
  return g === 1 ? imod(x, m) : 0;
}
export const modDiv = (a: number, b: number, m: number) => mulmod(a, modInverse(b, m), m);
/** Square root of a mod an odd prime p (Tonelli-Shanks); 0 if a is a non-residue. */
export function modSqrt(a: number, p: number): number {
  p = Math.abs(toInt(p)); a = imod(toInt(a), p || 1);
  if (p < 2) return 0;
  if (a === 0) return 0;
  if (p === 2) return a;
  if (!isPrime(p)) return 0;
  if (powmod(a, (p - 1) / 2, p) !== 1) return 0;
  let q = p - 1, s = 0;
  while (q % 2 === 0) { q /= 2; s++; }
  let z = 2; while (powmod(z, (p - 1) / 2, p) !== p - 1 && z < Math.min(p, 10_000)) z++;
  let m = s, c = powmod(z, q, p), t = powmod(a, q, p), r = powmod(a, (q + 1) / 2, p);
  let guard = 0;
  while (t !== 1 && guard++ < 64) {
    let i = 0, tt = t;
    while (tt !== 1 && i < m) { tt = mulmod(tt, tt, p); i++; }
    if (i === m) return 0;
    const b = powmod(c, Math.pow(2, m - i - 1), p);
    m = i; c = mulmod(b, b, p); t = mulmod(t, c, p); r = mulmod(r, b, p);
  }
  return Math.min(r, p - r);
}
/** Chinese remainder: x with x = r_i (mod m_i) for all i (moduli need not be coprime). Returns [x, M] or [0, 0] if inconsistent. */
export function crt(residues: number[], moduli: number[]): [number, number] {
  let x = 0, M = 1;
  for (let i = 0; i < residues.length; i++) {
    const m = Math.abs(toInt(moduli[i])); if (m === 0) return [0, 0];
    const r = imod(toInt(residues[i]), m);
    const [g, p] = extendedGcd(M, m);
    if ((r - x) % g !== 0) return [0, 0];
    const lcmv = M / g * m;
    if (lcmv > 2 ** 53) return [0, 0];
    const t = mulmod(imod((r - x) / g, m / g), p, m / g);
    x = imod(x + M * t, lcmv); M = lcmv;
  }
  return [x, M];
}

// --- multiplicative functions ------------------------------------------------
/** Prime factorisation as [prime, exponent] pairs (|n| <= FACTOR_CAP). */
export function factorize(n: number): [number, number][] {
  n = natF(n);
  const out: [number, number][] = [];
  if (n < 2) return out;
  for (const p of [2, 3]) { let e = 0; while (n % p === 0) { n /= p; e++; } if (e) out.push([p, e]); }
  for (let p = 5; p * p <= n; p += 6) {
    for (const q of [p, p + 2]) { let e = 0; while (n % q === 0) { n /= q; e++; } if (e) out.push([q, e]); }
  }
  if (n > 1) out.push([n, 1]);
  return out;
}
export function isPrime(n: number): boolean {
  n = Math.round(n);
  if (n < 2) return false;
  if (n <= SIEVE_CAP) return sieve().isComposite[n] === 0;
  if (n % 2 === 0 || n % 3 === 0) return false;
  for (let p = 5; p * p <= n && p <= 1e6 + 6; p += 6) if (n % p === 0 || n % (p + 2) === 0) return false;
  return true;
}
export function totient(n: number): number { let r = natF(n); if (r === 0) return 0; for (const [p] of factorize(r)) r = r / p * (p - 1); return r; }
export const cototient = (n: number) => natF(n) - totient(n);
export function carmichael(n: number): number {
  n = natF(n); if (n === 0) return 0;
  let r = 1;
  for (const [p, e] of factorize(n)) {
    const l = p === 2 && e >= 3 ? Math.pow(2, e - 2) : Math.pow(p, e - 1) * (p - 1);
    r = r / igcd(r, l) * l;
  }
  return r;
}
export function dedekindPsi(n: number): number { let r = natF(n); for (const [p] of factorize(r)) r = r / p * (p + 1); return fin(r); }
export function mobius(n: number): number { const f = factorize(n); if (natF(n) === 0) return 0; for (const [, e] of f) if (e > 1) return 0; return f.length % 2 ? -1 : 1; }
export function liouville(n: number): number { let k = 0; for (const [, e] of factorize(n)) k += e; return natF(n) === 0 ? 0 : k % 2 ? -1 : 1; }
/** Divisor function sigma_k(n); k = 0 is the divisor count tau(n) = d(n). */
export function divisorSigma(n: number, k = 1): number {
  if (natF(n) === 0) return 0;
  let r = 1;
  for (const [p, e] of factorize(n)) {
    if (k === 0) r *= e + 1;
    else { let s = 0; for (let i = 0; i <= e; i++) s += Math.pow(p, i * k); r *= s; }
    if (r >= BOUND) return BOUND;
  }
  return fin(r);
}
export const divisorCount = (n: number) => divisorSigma(n, 0);
export const aliquotSum = (n: number) => (natF(n) === 0 ? 0 : fin(divisorSigma(n, 1) - natF(n)));
export const omegaDistinct = (n: number) => factorize(n).length;
export const omegaTotal = (n: number) => factorize(n).reduce((s, [, e]) => s + e, 0);
export const radical = (n: number) => (natF(n) === 0 ? 0 : factorize(n).reduce((r, [p]) => r * p, 1));
/** von Mangoldt Lambda(n): ln p when n is a power of a prime p, else 0. */
export function vonMangoldt(n: number): number { const f = factorize(n); return f.length === 1 ? Math.log(f[0][0]) : 0; }

// sieve tables, built once on first use
let SIEVE: { isComposite: Uint8Array; mu: Int8Array; primeCount: Int32Array; mertens: Int32Array; theta: Float64Array; psi: Float64Array } | null = null;
function sieve() {
  if (SIEVE) return SIEVE;
  const N = SIEVE_CAP;
  const isComposite = new Uint8Array(N + 1); isComposite[0] = isComposite[1] = 1;
  const mu = new Int8Array(N + 1).fill(1);
  for (let i = 2; i <= N; i++) {
    if (isComposite[i]) continue;
    for (let j = i; j <= N; j += i) { if (j > i) isComposite[j] = 1; mu[j] = -mu[j] as any; }
    const sq = i * i;
    if (sq <= N) for (let j = sq; j <= N; j += sq) mu[j] = 0;
  }
  mu[0] = 0;
  const primeCount = new Int32Array(N + 1), mertens = new Int32Array(N + 1);
  const theta = new Float64Array(N + 1), psi = new Float64Array(N + 1);
  for (let i = 1; i <= N; i++) {
    primeCount[i] = primeCount[i - 1] + (isComposite[i] ? 0 : 1);
    mertens[i] = mertens[i - 1] + mu[i];
    theta[i] = theta[i - 1] + (isComposite[i] ? 0 : Math.log(i));
  }
  // psi: add ln p for every prime power p^k <= N
  const lam = new Float64Array(N + 1);
  for (let p = 2; p <= N; p++) if (!isComposite[p]) for (let q = p; q <= N; q *= p) lam[q] = Math.log(p);
  for (let i = 1; i <= N; i++) psi[i] = psi[i - 1] + lam[i];
  SIEVE = { isComposite, mu, primeCount, mertens, theta, psi };
  return SIEVE;
}
const sieveArg = (x: number) => Math.max(0, Math.min(SIEVE_CAP, Math.floor(x)));
export const primePi = (x: number) => sieve().primeCount[sieveArg(x)];
/** Riemann prime-counting Pi(x) = sum_k pi(x^(1/k)) / k. */
export function riemannPrimePi(x: number): number {
  let s = 0;
  for (let k = 1; k < 64; k++) { const r = Math.pow(Math.max(0, x), 1 / k); if (r < 2) break; s += primePi(r) / k; }
  return s;
}
export const mertens = (n: number) => sieve().mertens[sieveArg(n)];
export const chebyshevTheta = (x: number) => sieve().theta[sieveArg(x)];
export const chebyshevPsi = (x: number) => sieve().psi[sieveArg(x)];

// --- residue symbols ----------------------------------------------------------
/** Jacobi symbol (a/n) for odd positive n; Legendre when n is prime. */
export function jacobi(a: number, n: number): number {
  a = toInt(a); n = toInt(n);
  if (n <= 0 || n % 2 === 0) return 0;
  a = imod(a, n);
  let r = 1;
  while (a !== 0) {
    while (a % 2 === 0) { a /= 2; const m8 = n % 8; if (m8 === 3 || m8 === 5) r = -r; }
    [a, n] = [n, a];
    if (a % 4 === 3 && n % 4 === 3) r = -r;
    a %= n;
  }
  return n === 1 ? r : 0;
}
export const legendre = (a: number, p: number) => jacobi(a, p);
/** Kronecker symbol (a/n): Jacobi extended to every integer n. */
export function kronecker(a: number, n: number): number {
  a = toInt(a); n = toInt(n);
  if (n === 0) return Math.abs(a) === 1 ? 1 : 0;
  let r = 1;
  if (n < 0) { n = -n; if (a < 0) r = -r; }
  let v = 0; while (n % 2 === 0) { n /= 2; v++; }
  if (v > 0) {
    if (a % 2 === 0) return 0;
    const am = imod(a, 8);
    if (v % 2 === 1 && (am === 3 || am === 5)) r = -r;
  }
  return r * (n === 1 ? 1 : jacobi(a, n));
}
/** n-th power residue symbol (a/p)_n = a^((p-1)/n) mod p, written as -1 when it is p - 1. Needs p = 1 (mod n). */
export function powerResidueSymbol(a: number, p: number, n: number): number {
  p = toInt(p); n = Math.max(1, toInt(n));
  if (p < 2 || (p - 1) % n !== 0) return 0;
  if (imod(toInt(a), p) === 0) return 0;
  const r = powmod(a, (p - 1) / n, p);
  return r === p - 1 ? -1 : r;
}
/** Hilbert symbol (a, b)_p for a prime p, or p = 0 for the real place. */
export function hilbertSymbol(a: number, b: number, p: number): number {
  a = toInt(a); b = toInt(b); p = toInt(p);
  if (a === 0 || b === 0) return 0;
  if (p === 0) return a < 0 && b < 0 ? -1 : 1;
  const split = (x: number): [number, number] => { let v = 0; while (x % p === 0) { x /= p; v++; } return [v, x]; };
  const [al, u] = split(a), [be, v] = split(b);
  if (p === 2) {
    const eps = (x: number) => (imod(x, 4) === 1 ? 0 : 1);
    const om = (x: number) => { const m = imod(x, 8); return m === 1 || m === 7 ? 0 : 1; };
    const e = eps(u) * eps(v) + al * om(v) + be * om(u);
    return e % 2 === 0 ? 1 : -1;
  }
  const eps = ((p - 1) / 2) % 2;
  let s = (al * be * eps) % 2 === 0 ? 1 : -1;
  if (be % 2) s *= legendre(u, p);
  if (al % 2) s *= legendre(v, p);
  return s;
}

/** Dirichlet convolution (f * g)(n) = sum_{d | n} f(d) g(n/d), sequences indexed from 1 (index 0 unused). */
export function dirichletConvolution(f: number[], g: number[], n: number): number {
  n = toNat(n, MAX_STEPS);
  let s = 0;
  for (let d = 1; d <= n; d++) if (n % d === 0) s += (f[d] ?? 0) * (g[n / d] ?? 0);
  return fin(s);
}
const safeNat = (x: number) => (Number.isFinite(x) ? Math.min(Math.abs(Math.round(x)), Number.MAX_SAFE_INTEGER) : 0);
export function digitSum(n: number, b = 10): number { n = safeNat(n); b = Math.max(2, toInt(b)); let s = 0; while (n > 0) { s += n % b; n = Math.floor(n / b); } return s; }
export function digitalRoot(n: number, b = 10): number { n = safeNat(n); b = Math.max(2, toInt(b)); return n === 0 ? 0 : 1 + ((n - 1) % (b - 1)); }
export function multiplicativePersistence(n: number, b = 10): number {
  n = safeNat(n); b = Math.max(2, toInt(b));
  let k = 0;
  while (n >= b && k < 100) { let p = 1; while (n > 0) { p *= n % b; n = Math.floor(n / b); } n = p; k++; }
  return k;
}
/** p-adic valuation v_p(n); v_p(0) is reported as 64 (standing in for infinity). */
export function padicValuation(n: number, p: number): number {
  n = Math.abs(Math.round(n)); p = Math.abs(toInt(p));
  if (p < 2) return 0;
  if (n === 0) return 64;
  let v = 0; while (n % p === 0 && v < 64) { n /= p; v++; }
  return v;
}
/** p-adic absolute value |x|_p of a rational x = num / den. */
export function padicAbs(num: number, p: number, den = 1): number {
  if (Math.round(num) === 0) return 0;
  return Math.pow(p, padicValuation(den, p) - padicValuation(num, p));
}
