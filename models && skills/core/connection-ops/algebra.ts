/**
 * Algebraic, polynomial and abstract-algebra operations (list 1, section 5).
 *
 * Polynomials are coefficient arrays, lowest degree first: [c0, c1, c2] is
 * c0 + c1 x + c2 x^2. Functions are plain (x: number) => number. Structures
 * that have no numeric representation (free products of arbitrary groups,
 * Groebner bases in several variables, Galois groups of arbitrary fields)
 * are not here; the catalog marks them and says why.
 */
import { BOUND, MAX_STEPS, fin, sdiv, igcd, imod } from './safe.js';
import { binomial } from './numtheory.js';

export type Fn = (x: number) => number;
export type Poly = number[];

// --- sums, products, function combinators -----------------------------------
export const summation = (xs: number[]) => fin(xs.reduce((a, b) => a + b, 0));
export function product(xs: number[]): number { let r = 1; for (const x of xs) { r *= x; if (Math.abs(r) >= BOUND) return fin(r); } return fin(r); }
/** Coproduct (disjoint union): each element tagged with which input it came from. */
export const coproduct = <A, B>(a: A[], b: B[]): Array<[0, A] | [1, B]> => [...a.map((v) => [0, v] as [0, A]), ...b.map((v) => [1, v] as [1, B])];
export const evaluate = (f: Fn, x: number) => fin(f(x));
export const compose = (...fs: Fn[]): Fn => (x) => { for (let i = fs.length - 1; i >= 0; i--) x = fin(fs[i](x)); return x; };
/**
 * Numeric inverse f^-1(y): finds x in [lo, hi] with f(x) = y by bracketing and
 * bisection (f must be monotone there, otherwise one preimage is returned).
 */
export function invert(f: Fn, y: number, lo = -1e6, hi = 1e6): number {
  let a = lo, b = hi, fa = f(a) - y, fb = f(b) - y;
  if (fa === 0) return a; if (fb === 0) return b;
  if (Math.sign(fa) === Math.sign(fb)) {
    // No bracket: scan for one on a coarse grid.
    let found = false;
    const N = 200;
    for (let i = 0; i < N && !found; i++) {
      const x0 = lo + (hi - lo) * i / N, x1 = lo + (hi - lo) * (i + 1) / N;
      if (Math.sign(f(x0) - y) !== Math.sign(f(x1) - y)) { a = x0; b = x1; fa = f(a) - y; found = true; }
    }
    if (!found) return 0;
  }
  for (let i = 0; i < 200; i++) {
    const m = (a + b) / 2, fm = f(m) - y;
    if (fm === 0) return m;
    if (Math.sign(fm) === Math.sign(fa)) { a = m; fa = fm; } else b = m;
  }
  return fin((a + b) / 2);
}
export const curry = <A, B, R>(f: (a: A, b: B) => R) => (a: A) => (b: B) => f(a, b);
export const uncurry = <A, B, R>(f: (a: A) => (b: B) => R) => (a: A, b: B) => f(a)(b);
export const partial = <A, R>(f: (a: A, ...rest: any[]) => R, a: A) => (...rest: any[]) => f(a, ...rest);
/** Z combinator (strict-language Y): fix(f) where f receives its own recursion. */
export function fix<A, R>(f: (self: (a: A) => R) => (a: A) => R): (a: A) => R {
  let depth = 0;
  const self = (a: A): R => { if (++depth > MAX_STEPS) throw new RangeError('fix: recursion limit'); try { return f(self)(a); } finally { depth--; } };
  return self;
}
/** Numeric fixed point x = f(x) by iteration from x0 (returns the last iterate if it does not settle). */
export function fixedPoint(f: Fn, x0 = 0, tol = 1e-12, steps = 1000): number {
  let x = x0;
  for (let i = 0; i < steps; i++) { const y = fin(f(x)); if (Math.abs(y - x) <= tol * Math.max(1, Math.abs(x))) return y; x = y; }
  return x;
}

// --- polynomials ---------------------------------------------------------------
export const trim = (p: Poly): Poly => { const q = p.slice(); while (q.length > 1 && Math.abs(q[q.length - 1]) < 1e-14) q.pop(); return q.length ? q : [0]; };
export const degree = (p: Poly) => (trim(p).length === 1 && trim(p)[0] === 0 ? -1 : trim(p).length - 1);
export function polyAdd(a: Poly, b: Poly): Poly { const n = Math.max(a.length, b.length); const r: Poly = []; for (let i = 0; i < n; i++) r.push(fin((a[i] ?? 0) + (b[i] ?? 0))); return trim(r); }
export const polySub = (a: Poly, b: Poly) => polyAdd(a, b.map((c) => -c));
export function polyMul(a: Poly, b: Poly): Poly {
  const r = new Array(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) r[i + j] = fin(r[i + j] + a[i] * b[j]);
  return trim(r);
}
export const polyScale = (a: Poly, s: number) => trim(a.map((c) => fin(c * s)));
/** Long division: [quotient, remainder]. */
export function polyDivmod(a: Poly, b: Poly): [Poly, Poly] {
  a = trim(a); b = trim(b);
  const db = degree(b);
  if (db < 0) return [[0], a];
  let r = a.slice();
  const q = new Array(Math.max(1, a.length - b.length + 1)).fill(0);
  const lead = b[db];
  for (let k = a.length - 1 - db; k >= 0; k--) {
    const c = r[k + db] / lead;
    q[k] = c;
    for (let j = 0; j <= db; j++) r[k + j] -= c * b[j];
  }
  r = trim(r.slice(0, Math.max(1, db)));
  return [trim(q), r];
}
/** Synthetic division by (x - c): [quotient, remainder value]. */
export function syntheticDivision(p: Poly, c: number): [Poly, number] {
  const n = p.length - 1;
  if (n < 1) return [[0], p[0] ?? 0];
  const q = new Array(n).fill(0);
  let acc = p[n];
  for (let i = n - 1; i >= 0; i--) { q[i] = acc; acc = fin(p[i] + acc * c); }
  return [trim(q), acc];
}
/** Pseudo-division: lc(b)^(deg a - deg b + 1) a = q b + r, with integer-friendly arithmetic. */
export function polyPseudoDivmod(a: Poly, b: Poly): [Poly, Poly] {
  a = trim(a); b = trim(b);
  const da = degree(a), db = degree(b);
  if (db < 0 || da < db) return [[0], a];
  const scale = Math.pow(b[db], da - db + 1);
  return polyDivmod(polyScale(a, scale), b);
}
export function polyGcd(a: Poly, b: Poly): Poly {
  a = trim(a); b = trim(b);
  let steps = 0;
  while (degree(b) >= 0 && steps++ < 1000) {
    const [, r] = polyDivmod(a, b);
    // Treat tiny remainders as zero (floating point).
    const big = Math.max(1, ...a.map(Math.abs));
    if (r.every((c) => Math.abs(c) < 1e-9 * big)) { a = b; b = [0]; break; }
    a = b; b = r;
  }
  const lc = a[a.length - 1] || 1;
  return polyScale(a, 1 / lc);
}
/** Extended polynomial gcd: [g, s, t] with s a + t b = g (g monic). */
export function polyExtendedGcd(a: Poly, b: Poly): [Poly, Poly, Poly] {
  let [r0, r1] = [trim(a), trim(b)], [s0, s1] = [[1], [0]] as Poly[], [t0, t1] = [[0], [1]] as Poly[];
  let steps = 0;
  while (degree(r1) >= 0 && steps++ < 1000) {
    const [q, r] = polyDivmod(r0, r1);
    const big = Math.max(1, ...r0.map(Math.abs));
    const rr = r.every((c) => Math.abs(c) < 1e-9 * big) ? [0] : r;
    [r0, r1] = [r1, rr]; [s0, s1] = [s1, polySub(s0, polyMul(q, s1))]; [t0, t1] = [t1, polySub(t0, polyMul(q, t1))];
  }
  const lc = r0[r0.length - 1] || 1;
  return [polyScale(r0, 1 / lc), polyScale(s0, 1 / lc), polyScale(t0, 1 / lc)];
}
/** Expansion: the coefficients of prod (x - r_i). */
export const polyFromRoots = (roots: number[]) => roots.reduce<Poly>((p, r) => polyMul(p, [-r, 1]), [1]);
/** Real and complex roots (Durand-Kerner). Factoring = these roots, grouped into linear and quadratic real factors. */
export function polyRoots(p: Poly): { re: number; im: number }[] {
  p = trim(p); const n = degree(p);
  if (n < 1) return [];
  const lc = p[n];
  const a = p.map((c) => c / lc);
  let z = Array.from({ length: n }, (_, k) => ({ re: Math.cos(2 * Math.PI * k / n + 0.4) * 0.9, im: Math.sin(2 * Math.PI * k / n + 0.4) * 0.9 }));
  const mul = (x: any, y: any) => ({ re: x.re * y.re - x.im * y.im, im: x.re * y.im + x.im * y.re });
  const evalc = (x: any) => { let r = { re: a[n], im: 0 }; for (let i = n - 1; i >= 0; i--) { r = mul(r, x); r.re += a[i]; } return r; };
  for (let it = 0; it < 500; it++) {
    let moved = 0;
    z = z.map((zi, i) => {
      let den = { re: 1, im: 0 };
      z.forEach((zj, j) => { if (j !== i) den = mul(den, { re: zi.re - zj.re, im: zi.im - zj.im }); });
      const num = evalc(zi);
      const d = den.re * den.re + den.im * den.im || 1e-300;
      const q = { re: (num.re * den.re + num.im * den.im) / d, im: (num.im * den.re - num.re * den.im) / d };
      moved += Math.abs(q.re) + Math.abs(q.im);
      return { re: zi.re - q.re, im: zi.im - q.im };
    });
    if (moved < 1e-14) break;
  }
  return z.map((r) => ({ re: Math.abs(r.re) < 1e-12 ? 0 : r.re, im: Math.abs(r.im) < 1e-9 ? 0 : r.im }));
}
/** Factor over the reals into monic linear and quadratic factors, plus the leading coefficient. */
export function polyFactor(p: Poly): { lead: number; factors: Poly[] } {
  p = trim(p);
  const roots = polyRoots(p);
  const factors: Poly[] = [];
  const used = new Array(roots.length).fill(false);
  roots.forEach((r, i) => {
    if (used[i]) return; used[i] = true;
    if (r.im === 0) { factors.push([-r.re, 1]); return; }
    const j = roots.findIndex((s, k) => !used[k] && Math.abs(s.re - r.re) < 1e-6 && Math.abs(s.im + r.im) < 1e-6);
    if (j >= 0) used[j] = true;
    factors.push([r.re * r.re + r.im * r.im, -2 * r.re, 1]);
  });
  return { lead: p[p.length - 1], factors };
}
/** Completing the square: a x^2 + b x + c = a (x + h)^2 + k, returned as [a, h, k]. */
export function completeSquare(a: number, b: number, c: number): [number, number, number] {
  if (a === 0) return [0, 0, c];
  const h = b / (2 * a);
  return [a, h, c - a * h * h];
}
/** Depressed polynomial: substitute x = t - a_{n-1} / (n a_n) to remove the t^(n-1) term. Returns [poly in t, shift]. */
export function depress(p: Poly): [Poly, number] {
  p = trim(p); const n = degree(p);
  if (n < 2) return [p, 0];
  const s = -p[n - 1] / (n * p[n]);
  return [polyTaylorShift(p, s), s];
}
/** p(x + s) as a polynomial in x. */
export function polyTaylorShift(p: Poly, s: number): Poly {
  const n = p.length - 1;
  const r = new Array(n + 1).fill(0);
  for (let i = 0; i <= n; i++) for (let k = 0; k <= i; k++) r[k] += p[i] * binomial(i, k) * Math.pow(s, i - k);
  return trim(r.map(fin));
}
/**
 * Partial fractions of num / den when den has distinct roots (real or
 * complex): returns the polynomial part and, for each root r, the residue A
 * in A / (x - r).
 */
export function partialFractions(num: Poly, den: Poly): { polyPart: Poly; terms: { root: { re: number; im: number }; coeff: { re: number; im: number } }[] } {
  const [q, r] = polyDivmod(num, den);
  const roots = polyRoots(den);
  const d = trim(den); const lc = d[d.length - 1];
  const mul = (x: any, y: any) => ({ re: x.re * y.re - x.im * y.im, im: x.re * y.im + x.im * y.re });
  const evalc = (p: Poly, z: any) => { let s = { re: p[p.length - 1], im: 0 }; for (let i = p.length - 2; i >= 0; i--) { s = mul(s, z); s.re += p[i]; } return s; };
  const terms = roots.map((root, i) => {
    let den2 = { re: lc, im: 0 };
    roots.forEach((o, j) => { if (j !== i) den2 = mul(den2, { re: root.re - o.re, im: root.im - o.im }); });
    const n = evalc(r, root);
    const dd = den2.re * den2.re + den2.im * den2.im || 1e-300;
    return { root, coeff: { re: (n.re * den2.re + n.im * den2.im) / dd, im: (n.im * den2.re - n.re * den2.im) / dd } };
  });
  return { polyPart: q, terms };
}
/** Lagrange interpolation: evaluates the interpolating polynomial at x. */
export function lagrange(xs: number[], ys: number[], x: number): number {
  let s = 0;
  for (let i = 0; i < xs.length; i++) {
    let L = 1;
    for (let j = 0; j < xs.length; j++) if (j !== i) L *= (x - xs[j]) / (xs[i] - xs[j] || 1e-300);
    s += ys[i] * L;
  }
  return fin(s);
}
/** Newton divided-difference coefficients. */
export function newtonCoefficients(xs: number[], ys: number[]): number[] {
  const c = ys.slice();
  for (let j = 1; j < xs.length; j++) for (let i = xs.length - 1; i >= j; i--) c[i] = (c[i] - c[i - 1]) / ((xs[i] - xs[i - j]) || 1e-300);
  return c.map(fin);
}
export function newtonInterpolate(xs: number[], ys: number[], x: number): number {
  const c = newtonCoefficients(xs, ys);
  let r = c[c.length - 1];
  for (let i = c.length - 2; i >= 0; i--) r = r * (x - xs[i]) + c[i];
  return fin(r);
}
/** Hermite interpolation from values and first derivatives at each node. */
export function hermiteInterpolate(xs: number[], ys: number[], dys: number[], x: number): number {
  const z: number[] = [], q: number[][] = [];
  xs.forEach((xi, i) => { z.push(xi, xi); });
  const n = z.length;
  for (let i = 0; i < n; i++) q.push(new Array(n).fill(0));
  for (let i = 0; i < xs.length; i++) { q[2 * i][0] = ys[i]; q[2 * i + 1][0] = ys[i]; q[2 * i + 1][1] = dys[i]; if (i > 0) q[2 * i][1] = (q[2 * i][0] - q[2 * i - 1][0]) / ((z[2 * i] - z[2 * i - 1]) || 1e-300); }
  for (let j = 2; j < n; j++) for (let i = j; i < n; i++) q[i][j] = (q[i][j - 1] - q[i - 1][j - 1]) / ((z[i] - z[i - j]) || 1e-300);
  let r = q[n - 1][n - 1];
  for (let i = n - 2; i >= 0; i--) r = r * (x - z[i]) + q[i][i];
  return fin(r);
}
/** Barycentric (second form) Lagrange interpolation. */
export function barycentricInterpolate(xs: number[], ys: number[], x: number): number {
  const w = xs.map((xi, i) => 1 / xs.reduce((p, xj, j) => (j === i ? p : p * (xi - xj)), 1));
  let num = 0, den = 0;
  for (let i = 0; i < xs.length; i++) {
    const d = x - xs[i];
    if (d === 0) return ys[i];
    num += w[i] * ys[i] / d; den += w[i] / d;
  }
  return sdiv(num, den);
}
/** Horner evaluation. */
export function horner(p: Poly, x: number): number { let r = 0; for (let i = p.length - 1; i >= 0; i--) { r = r * x + p[i]; if (Math.abs(r) >= BOUND) return fin(r); } return fin(r); }
/** Estrin's scheme (pairwise, parallel-friendly); same value as Horner. */
export function estrin(p: Poly, x: number): number {
  let c = p.slice(); let xp = x;
  if (!c.length) return 0;
  while (c.length > 1) {
    const next: number[] = [];
    for (let i = 0; i < c.length; i += 2) next.push(fin(c[i] + (c[i + 1] ?? 0) * xp));
    c = next; xp = fin(xp * xp);
  }
  return c[0];
}
export const polyDerivative = (p: Poly): Poly => trim(p.slice(1).map((c, i) => c * (i + 1)));
/** Sylvester matrix of p and q (highest degree first rows). */
function sylvester(p: Poly, q: Poly): number[][] {
  const m = degree(p), n = degree(q), N = m + n;
  const P = trim(p).slice().reverse(), Q = trim(q).slice().reverse();
  const S: number[][] = [];
  for (let i = 0; i < n; i++) { const row = new Array(N).fill(0); P.forEach((c, j) => { row[i + j] = c; }); S.push(row); }
  for (let i = 0; i < m; i++) { const row = new Array(N).fill(0); Q.forEach((c, j) => { row[i + j] = c; }); S.push(row); }
  return S;
}
export function determinant(A: number[][]): number {
  const n = A.length; if (n === 0) return 1;
  const M = A.map((r) => r.slice());
  let det = 1;
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-300) return 0;
    if (p !== c) { [M[p], M[c]] = [M[c], M[p]]; det = -det; }
    det *= M[c][c];
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; for (let k = c; k < n; k++) M[r][k] -= f * M[c][k]; }
  }
  return fin(det);
}
export function resultant(p: Poly, q: Poly): number {
  if (degree(p) < 0 || degree(q) < 0) return 0;
  if (degree(p) === 0 && degree(q) === 0) return 1;
  return determinant(sylvester(p, q));
}
/** Discriminant: (-1)^(n(n-1)/2) Res(p, p') / a_n. */
export function discriminant(p: Poly): number {
  p = trim(p); const n = degree(p);
  if (n < 1) return 0;
  if (n === 1) return 1;
  const s = (n * (n - 1) / 2) % 2 ? -1 : 1;
  return fin(s * resultant(p, polyDerivative(p)) / p[n]);
}
/** Principal subresultant coefficients psc_j(p, q), j = 0 .. min(deg)-1; psc_0 is the resultant. */
export function subresultants(p: Poly, q: Poly): number[] {
  const m = degree(p), n = degree(q);
  const P = trim(p).slice().reverse(), Q = trim(q).slice().reverse();
  const out: number[] = [];
  for (let j = 0; j < Math.min(m, n); j++) {
    const N = m + n - j, size = m + n - 2 * j;
    const rows: number[][] = [];
    for (let i = 0; i < n - j; i++) { const row = new Array(N).fill(0); P.forEach((c, k) => { row[i + k] = c; }); rows.push(row.slice(0, size)); }
    for (let i = 0; i < m - j; i++) { const row = new Array(N).fill(0); Q.forEach((c, k) => { row[i + k] = c; }); rows.push(row.slice(0, size)); }
    out.push(determinant(rows));
  }
  return out;
}
/** Bezoutian matrix: (p(x) q(y) - p(y) q(x)) / (x - y) = sum B[i][j] x^i y^j. det(B) = +-Res(p, q). */
export function bezoutian(p: Poly, q: Poly): number[][] {
  const n = Math.max(degree(p), degree(q));
  const P = (i: number) => p[i] ?? 0, Q = (i: number) => q[i] ?? 0;
  const B: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let a = 0; a <= n; a++) for (let b = 0; b < a; b++) {
    const c = P(a) * Q(b) - P(b) * Q(a);
    for (let k = 0; k < a - b; k++) B[b + k][a - 1 - k] += c;
  }
  return B;
}
/** Sturm sequence of p. */
export function sturmChain(p: Poly): Poly[] {
  const chain: Poly[] = [trim(p), polyDerivative(p)];
  for (let i = 0; i < 100 && degree(chain[chain.length - 1]) > 0; i++) {
    const [, r] = polyDivmod(chain[chain.length - 2], chain[chain.length - 1]);
    if (degree(r) < 0 || r.every((c) => Math.abs(c) < 1e-12)) break;
    chain.push(polyScale(r, -1));
  }
  return chain;
}
/** Sign variations of the Sturm chain at x. */
export function sturmVariations(p: Poly, x: number): number {
  const signs = sturmChain(p).map((q) => Math.sign(horner(q, x))).filter((s) => s !== 0);
  let v = 0; for (let i = 1; i < signs.length; i++) if (signs[i] !== signs[i - 1]) v++;
  return v;
}
/** Number of distinct real roots in (a, b] by Sturm's theorem. */
export const sturmCount = (p: Poly, a: number, b: number) => sturmVariations(p, a) - sturmVariations(p, b);
/** Mahler measure M(P) = |a_n| prod max(1, |root|). */
export function mahlerMeasure(p: Poly): number {
  p = trim(p);
  return fin(Math.abs(p[p.length - 1]) * polyRoots(p).reduce((m, r) => m * Math.max(1, Math.hypot(r.re, r.im)), 1));
}

// --- group / ring operations on concrete groups ----------------------------------
/** Permutations as arrays: p[i] is the image of i. Composition (p o q)(i) = p[q[i]]. */
export const permCompose = (p: number[], q: number[]) => q.map((i) => p[i]);
export const permInverse = (p: number[]) => { const r = new Array(p.length); p.forEach((v, i) => { r[v] = i; }); return r; };
export const permCommutator = (g: number[], h: number[]) => permCompose(permCompose(permInverse(g), permInverse(h)), permCompose(g, h));
export const permConjugate = (g: number[], h: number[]) => permCompose(permCompose(g, h), permInverse(g));
/** Square matrices. */
export type Mat = number[][];
export const matMul = (A: Mat, B: Mat): Mat => A.map((row) => B[0].map((_, j) => fin(row.reduce((s, a, k) => s + a * B[k][j], 0))));
export const matAdd = (A: Mat, B: Mat): Mat => A.map((r, i) => r.map((v, j) => fin(v + B[i][j])));
export const matSub = (A: Mat, B: Mat): Mat => A.map((r, i) => r.map((v, j) => fin(v - B[i][j])));
/** Ring commutator [a, b] = ab - ba and anticommutator {a, b} = ab + ba on matrices. */
export const matCommutator = (A: Mat, B: Mat) => matSub(matMul(A, B), matMul(B, A));
export const matAnticommutator = (A: Mat, B: Mat) => matAdd(matMul(A, B), matMul(B, A));
/** Semidirect product Z_n x| Z_m with h acting on Z_n as multiplication by r^h (needs r^m = 1 mod n). */
export function semidirectZ(n: number, m: number, r: number, a: [number, number], b: [number, number]): [number, number] {
  let act = 1; for (let i = 0; i < imod(a[1], m); i++) act = imod(act * r, n);
  return [imod(a[0] + act * b[0], n), imod(a[1] + b[1], m)];
}
/**
 * Wreath product A wr S_k for A = Z_n: elements are (base vector in Z_n^k, permutation).
 * (f, s)(g, t) = (f + g o s^-1, s t).
 */
export function wreathZ(n: number, x: { base: number[]; perm: number[] }, y: { base: number[]; perm: number[] }) {
  const sInv = permInverse(x.perm);
  const shifted = sInv.map((i) => y.base[i]);
  return { base: x.base.map((v, i) => imod(v + shifted[i], n)), perm: permCompose(x.perm, y.perm) };
}
/** Free group words: letters are non-zero integers, -k is the inverse of k. Free product = concatenation + reduction. */
export function freeReduce(word: number[]): number[] {
  const out: number[] = [];
  for (const l of word) { if (out.length && out[out.length - 1] === -l) out.pop(); else out.push(l); }
  return out;
}
export const freeProduct = (u: number[], v: number[]) => freeReduce([...u, ...v]);
/** Direct sum / product of vectors (concatenation) and Kronecker tensor product. */
export const directSum = (u: number[], v: number[]) => [...u, ...v];
export const tensorProduct = (u: number[], v: number[]) => u.flatMap((a) => v.map((b) => fin(a * b)));
export const kronecker = (A: Mat, B: Mat): Mat => A.flatMap((ra) => B.map((rb) => ra.flatMap((a) => rb.map((b) => fin(a * b)))));
/** dim Sym^k(V) and dim Lambda^k(V) for dim V = n. */
export const symPowerDim = (n: number, k: number) => binomial(n + k - 1, k);
export const extPowerDim = (n: number, k: number) => binomial(n, k);
/** Wedge product of two vectors: the 2-form components (u_i v_j - u_j v_i) for i < j. */
export function wedge(u: number[], v: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < u.length; i++) for (let j = i + 1; j < u.length; j++) out.push(fin(u[i] * v[j] - u[j] * v[i]));
  return out;
}
/** Symmetric product of two vectors: (u_i v_j + u_j v_i) / 2 for i <= j. */
export function symProduct(u: number[], v: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < u.length; i++) for (let j = i; j < u.length; j++) out.push(fin((u[i] * v[j] + u[j] * v[i]) / 2));
  return out;
}
/** Quotient Z / nZ: the class representative. */
export const quotientZ = (a: number, n: number) => imod(Math.round(a), Math.round(n) || 1);
/** Localisation S^-1 Z at a prime p: a / s in lowest terms, valid when p does not divide s. Returns [num, den] or [0, 0]. */
export function localizeAtPrime(a: number, s: number, p: number): [number, number] {
  const g = igcd(a, s) || 1; const n = Math.round(a) / g, d = Math.round(s) / g;
  return d % p === 0 ? [0, 0] : d < 0 ? [-n, -d] : [n, d];
}
/** p-adic completion: the first k p-adic digits of a / s (s coprime to p). */
export function padicDigits(a: number, s: number, p: number, k = 8): number[] {
  const digits: number[] = [];
  const inv = (x: number) => { for (let i = 1; i < p; i++) if (imod(x * i, p) === 1) return i; return 0; };
  let num = Math.round(a); const den = Math.round(s);
  const dinv = inv(imod(den, p));
  for (let i = 0; i < k; i++) {
    const d = imod(num * dinv, p);
    digits.push(d);
    num = (num - d * den) / p;
  }
  return digits;
}
/** Ideals of Z are generated by one integer: sum, product, intersection, quotient, radical. */
export const idealSum = (a: number, b: number) => igcd(a, b);
export const idealProduct = (a: number, b: number) => fin(Math.abs(Math.round(a) * Math.round(b)));
export const idealIntersection = (a: number, b: number) => { const g = igcd(a, b); return g ? fin(Math.abs(Math.round(a) / g * Math.round(b))) : 0; };
export const idealQuotient = (a: number, b: number) => { const g = igcd(a, b); return g ? Math.abs(Math.round(a) / g) : 0; };
export { radical as idealRadical } from './numtheory.js';
/** S-polynomial of two univariate polynomials (lcm of leading terms); univariate Groebner reduction is polyGcd. */
export function sPolynomial(f: Poly, g: Poly): Poly {
  f = trim(f); g = trim(g);
  const df = degree(f), dg = degree(g), L = Math.max(df, dg);
  const mf = new Array(L - df).fill(0).concat(f.map((c) => c / f[df]));
  const mg = new Array(L - dg).fill(0).concat(g.map((c) => c / g[dg]));
  return polySub(mf, mg);
}
/** Quadratic field Q(sqrt d): elements [a, b] = a + b sqrt d. */
export const quadMul = (d: number, x: [number, number], y: [number, number]): [number, number] => [fin(x[0] * y[0] + d * x[1] * y[1]), fin(x[0] * y[1] + x[1] * y[0])];
/** Field adjunction F(alpha) for alpha a root of an irreducible monic poly m: multiply residues mod m. */
export const adjoinMul = (m: Poly, a: Poly, b: Poly) => polyDivmod(polyMul(a, b), m)[1];
/** Galois action of Q(sqrt d)/Q: the conjugation sqrt d -> -sqrt d. */
export const galoisConjugate = (x: [number, number]): [number, number] => [x[0], -x[1]];
export const fieldNorm = (d: number, x: [number, number]) => fin(x[0] * x[0] - d * x[1] * x[1]);
export const fieldTrace = (x: [number, number]) => fin(2 * x[0]);
/**
 * Witt vectors of length 2 over Z (p-typical): (a0, a1) + (b0, b1) =
 * (a0 + b0, a1 + b1 - sum_{0<i<p} C(p,i)/p a0^i b0^(p-i)); product
 * (a0 b0, a0^p b1 + b0^p a1 + p a1 b1).
 */
export function wittAdd(p: number, a: [number, number], b: [number, number]): [number, number] {
  let carry = 0;
  for (let i = 1; i < p; i++) carry += binomial(p, i) / p * Math.pow(a[0], i) * Math.pow(b[0], p - i);
  return [fin(a[0] + b[0]), fin(a[1] + b[1] - carry)];
}
export const wittMul = (p: number, a: [number, number], b: [number, number]): [number, number] =>
  [fin(a[0] * b[0]), fin(Math.pow(a[0], p) * b[1] + Math.pow(b[0], p) * a[1] + p * a[1] * b[1])];
/**
 * Hopf algebra operations on the polynomial (binomial) Hopf algebra k[x]:
 * x is primitive, so Delta(x^n) = sum C(n,k) x^k (x) x^(n-k), eps(x^n) = [n = 0],
 * S(x^n) = (-x)^n. Polynomials are coefficient arrays; a tensor is a matrix T[i][j] (x^i (x) x^j).
 */
export const hopfMultiply = polyMul;
export const hopfUnit = (c: number): Poly => [c];
export function hopfComultiply(p: Poly): Mat {
  const n = p.length; const T: Mat = Array.from({ length: n }, () => new Array(n).fill(0));
  p.forEach((c, deg) => { for (let k = 0; k <= deg; k++) T[k][deg - k] += c * binomial(deg, k); });
  return T;
}
export const hopfCounit = (p: Poly) => p[0] ?? 0;
export const hopfAntipode = (p: Poly): Poly => p.map((c, n) => (n % 2 ? -c : c));
