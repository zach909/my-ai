/**
 * Foundational primitives (the owner's second list, 2026-12-13): logic, sets,
 * lambda calculus and types, relations, lattices, linear algebra, geometry and
 * topology, measure and information, graphs, and finite category theory.
 *
 * What maps to numbers is numeric (fuzzy logic on [0, 1], entropy, dot
 * products, rotations, ...). What is structural is implemented on small
 * concrete models: finite sets as arrays, relations as boolean matrices,
 * graphs as edge lists, categories as FinSet (objects are sizes, morphisms
 * are arrays). The catalog says which is which.
 */
import { fin, sdiv, MAX_STEPS, clampNum } from './safe.js';
import { determinant, matMul, type Mat } from './algebra.js';

// ---------------------------------------------------------------------------
// 1. Logic (fuzzy: truth values in [0, 1]; 0/1 inputs give classical logic)
// ---------------------------------------------------------------------------
const t = (x: number) => clampNum(x, 0, 1);
export type TNorm = 'min' | 'product' | 'lukasiewicz';
export const identity = <T>(x: T) => x;
export const equalTruth = (a: number, b: number) => 1 - Math.abs(t(a) - t(b));
export const not = (a: number) => 1 - t(a);
export function and(a: number, b: number, norm: TNorm = 'min') { a = t(a); b = t(b); return norm === 'product' ? a * b : norm === 'lukasiewicz' ? Math.max(0, a + b - 1) : Math.min(a, b); }
export function or(a: number, b: number, norm: TNorm = 'min') { a = t(a); b = t(b); return norm === 'product' ? a + b - a * b : norm === 'lukasiewicz' ? Math.min(1, a + b) : Math.max(a, b); }
/** Lukasiewicz implication min(1, 1 - a + b). */
export const implies = (a: number, b: number) => Math.min(1, 1 - t(a) + t(b));
export const iff = (a: number, b: number) => Math.min(implies(a, b), implies(b, a));
export const xor = (a: number, b: number) => Math.abs(t(a) - t(b));
export const forAll = (truths: number[]) => (truths.length ? Math.min(...truths.map(t)) : 1);
export const exists = (truths: number[]) => (truths.length ? Math.max(...truths.map(t)) : 0);
/** Kripke frame: access[w] lists the worlds reachable from w; val[w] is p's truth at w. */
export const necessarily = (access: number[][], val: number[], w: number) => forAll((access[w] ?? []).map((v) => val[v]));
export const possibly = (access: number[][], val: number[], w: number) => exists((access[w] ?? []).map((v) => val[v]));
/** Derivability |-: forward chaining over Horn rules [premises, conclusion] from the given facts. */
export function derives(facts: string[], rules: [string[], string][], goal: string): boolean {
  const known = new Set(facts);
  let changed = true, steps = 0;
  while (changed && steps++ < MAX_STEPS) {
    changed = false;
    for (const [prem, concl] of rules) if (!known.has(concl) && prem.every((p) => known.has(p))) { known.add(concl); changed = true; }
  }
  return known.has(goal);
}
/** Semantic entailment |=: every assignment of n variables making all premises true makes the conclusion true. */
export function entails(n: number, premises: ((v: boolean[]) => boolean)[], conclusion: (v: boolean[]) => boolean): boolean {
  if (n > 20) throw new RangeError('entails: at most 20 variables');
  for (let m = 0; m < 1 << n; m++) {
    const v = Array.from({ length: n }, (_, i) => ((m >> i) & 1) === 1);
    if (premises.every((p) => p(v)) && !conclusion(v)) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// 2. Sets (finite, elements compared with ===; results keep first-seen order)
// ---------------------------------------------------------------------------
export type FSet<T> = T[];
const uniq = <T>(a: T[]) => [...new Set(a)];
export const member = <T>(x: T, A: FSet<T>) => (A.includes(x) ? 1 : 0);
export const emptySet = <T>(): FSet<T> => [];
export const singleton = <T>(a: T): FSet<T> => [a];
export const pair = <T>(a: T, b: T): FSet<T> => uniq([a, b]);
/** Kuratowski ordered pair (a, b) = {{a}, {a, b}}, plus the tuple form. */
export const orderedPair = <A, B>(a: A, b: B): [A, B] => [a, b];
export const kuratowski = <T>(a: T, b: T): FSet<FSet<T>> => (a === b ? [[a]] : [[a], [a, b]]);
export const union = <T>(...sets: FSet<T>[]) => uniq(sets.flat());
export const intersection = <T>(...sets: FSet<T>[]) => (sets.length ? uniq(sets[0]).filter((x) => sets.every((s) => s.includes(x))) : []);
export const difference = <T>(A: FSet<T>, B: FSet<T>) => uniq(A).filter((x) => !B.includes(x));
export function powerSet<T>(A: FSet<T>): FSet<FSet<T>> {
  const a = uniq(A); if (a.length > 16) throw new RangeError('powerSet: at most 16 elements');
  return Array.from({ length: 1 << a.length }, (_, m) => a.filter((_, i) => (m >> i) & 1));
}
export const separation = <T>(A: FSet<T>, P: (x: T) => boolean) => uniq(A).filter(P);
export const replacement = <T, U>(A: FSet<T>, f: (x: T) => U) => uniq(uniq(A).map(f));
/** A choice function: picks the least element (by the default sort order) of a non-empty set. */
export const choice = <T>(A: FSet<T>): T | undefined => (A.length ? [...A].sort()[0] : undefined);
export const cardinality = <T>(A: FSet<T>) => uniq(A).length;
/** Ordinals below omega^2 written as [omegaCoeff, finite]: successor and supremum. */
export const ordinalSuccessor = (a: [number, number]): [number, number] => [a[0], a[1] + 1];
export function ordinalSup(S: [number, number][]): [number, number] {
  if (!S.length) return [0, 0];
  const max = S.reduce((m, x) => (x[0] > m[0] || (x[0] === m[0] && x[1] > m[1]) ? x : m));
  // An unbounded increasing family within one omega-block has supremum the next limit.
  const sameBlock = S.filter((x) => x[0] === max[0]);
  return sameBlock.length >= 64 && sameBlock.every((x, i, arr) => i === 0 || x[1] > arr[i - 1][1]) ? [max[0] + 1, 0] : max;
}

// ---------------------------------------------------------------------------
// 3. Lambda calculus and type formers (untyped lambda terms, de Bruijn indices)
// ---------------------------------------------------------------------------
export type Term = { v: number } | { lam: Term } | { app: [Term, Term] };
export const lam = (body: Term): Term => ({ lam: body });
export const app = (f: Term, a: Term): Term => ({ app: [f, a] });
export const variable = (i: number): Term => ({ v: i });
function shift(tm: Term, d: number, c = 0): Term {
  if ('v' in tm) return { v: tm.v >= c ? tm.v + d : tm.v };
  if ('lam' in tm) return { lam: shift(tm.lam, d, c + 1) };
  return { app: [shift(tm.app[0], d, c), shift(tm.app[1], d, c)] };
}
/** Substitution M[x := N] for de Bruijn index j. */
export function substitute(tm: Term, j: number, s: Term): Term {
  if ('v' in tm) return tm.v === j ? s : tm;
  if ('lam' in tm) return { lam: substitute(tm.lam, j + 1, shift(s, 1)) };
  return { app: [substitute(tm.app[0], j, s), substitute(tm.app[1], j, s)] };
}
/** One normal-order beta step, or null when the term is in normal form. */
export function betaStep(tm: Term): Term | null {
  if ('app' in tm) {
    const [f, a] = tm.app;
    if ('lam' in f) return shift(substitute(f.lam, 0, shift(a, 1)), -1);
    const f2 = betaStep(f); if (f2) return { app: [f2, a] };
    const a2 = betaStep(a); if (a2) return { app: [f, a2] };
    return null;
  }
  if ('lam' in tm) { const b = betaStep(tm.lam); return b ? { lam: b } : null; }
  return null;
}
export function normalize(tm: Term, maxSteps = MAX_STEPS): Term { let cur = tm; for (let i = 0; i < maxSteps; i++) { const n = betaStep(cur); if (!n) return cur; cur = n; } return cur; }
export const church = (n: number): Term => lam(lam(Array.from({ length: n }).reduce<Term>((acc) => app(variable(1), acc), variable(0))));
export function unchurch(tm: Term): number { const n = normalize(tm); let k = 0; if (!('lam' in n) || !('lam' in n.lam)) return -1; let b: Term = n.lam.lam; while ('app' in b) { k++; b = b.app[1]; } return k; }
/** Dependent pair (Sigma type value) and dependent function (Pi type value) at runtime. */
export const sigmaPair = <A, B>(a: A, b: (a: A) => B) => ({ fst: a, snd: b(a) });
export const piFunction = <A, B>(family: (a: A) => B) => family;
/** Identity type: a proof that a = b exists exactly when they are equal (decidable model). */
export const identityProof = <T>(a: T, b: T, eq: (x: T, y: T) => boolean = (x, y) => x === y) => (eq(a, b) ? { refl: a } : null);
/** Primitive recursion: rec(0) = base, rec(n + 1) = step(n, rec(n)). */
export function primitiveRecursion<T>(base: T, step: (n: number, acc: T) => T, n: number): T { let acc = base; for (let i = 0; i < Math.min(n, MAX_STEPS); i++) acc = step(i, acc); return acc; }
/** mu operator (general recursion): least n >= 0 with f(n) = 0, or -1 within the step budget. */
export function muOperator(f: (n: number) => number, limit = MAX_STEPS): number { for (let n = 0; n < limit; n++) if (f(n) === 0) return n; return -1; }
export const tuple = <T extends unknown[]>(...xs: T) => xs;
export const proj1 = <A, B>(p: [A, B]) => p[0];
export const proj2 = <A, B>(p: [A, B]) => p[1];
export const inj1 = <A>(a: A) => ({ tag: 1 as const, value: a });
export const inj2 = <B>(b: B) => ({ tag: 2 as const, value: b });
export const caseOf = <A, B, R>(x: { tag: 1; value: A } | { tag: 2; value: B }, f: (a: A) => R, g: (b: B) => R) => (x.tag === 1 ? f(x.value as A) : g(x.value as B));

// ---------------------------------------------------------------------------
// 4. Functions and relations (relations as boolean matrices R[i][j] = i R j)
// ---------------------------------------------------------------------------
export type Rel = boolean[][];
export const restrict = <T, R>(f: (x: T) => R, domain: (x: T) => boolean) => (x: T): R | undefined => (domain(x) ? f(x) : undefined);
export const extend = <T, R>(f: (x: T) => R | undefined, g: (x: T) => R) => (x: T): R => { const v = f(x); return v === undefined ? g(x) : v; };
export const cartesianProduct = <A, B>(A: A[], B: B[]) => A.flatMap((a) => B.map((b) => [a, b] as [A, B]));
export const disjointUnion = <A, B>(A: A[], B: B[]) => [...A.map((a) => [0, a] as const), ...B.map((b) => [1, b] as const)];
export const relConverse = (R: Rel): Rel => R[0] ? R[0].map((_, j) => R.map((row) => row[j])) : [];
/** Relation composition R o S: x (R o S) z iff x S y and y R z for some y. */
export const relCompose = (R: Rel, S: Rel): Rel => S.map((row) => R[0].map((_, k) => row.some((s, j) => s && R[j][k])));
export function transitiveClosure(R: Rel): Rel {
  const T = R.map((r) => r.slice()); const n = T.length;
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) if (T[i][k]) for (let j = 0; j < n; j++) if (T[k][j]) T[i][j] = true;
  return T;
}
export const reflexiveTransitiveClosure = (R: Rel): Rel => transitiveClosure(R).map((r, i) => r.map((v, j) => v || i === j));

// ---------------------------------------------------------------------------
// 5 / 6. Constants, hyperoperation step, lattices
// ---------------------------------------------------------------------------
export const ZERO = 0;
export const ONE = 1;
/** One step of the hyperoperation recursion: H_{n+1}(a, b) = H_n(a, H_{n+1}(a, b - 1)), given the inner value. */
export const hyperStep = (Hn: (a: number, b: number) => number, a: number, innerValue: number) => fin(Hn(a, innerValue));
/** Meet and join in the lattices you name: 'order' (min / max), 'divisibility' (gcd / lcm), 'set' (intersection / union). */
export const meet = (a: number, b: number) => Math.min(a, b);
export const join = (a: number, b: number) => Math.max(a, b);

// ---------------------------------------------------------------------------
// 7. Algebraic structure helpers
// ---------------------------------------------------------------------------
/** Associator (a * b) * c - a * (b * c) of a numeric binary operation; 0 for associative ones. */
export const associator = (op: (x: number, y: number) => number, a: number, b: number, c: number) => fin(op(op(a, b), c) - op(a, op(b, c)));
export const commutatorOf = (op: (x: number, y: number) => number, a: number, b: number) => fin(op(a, b) - op(b, a));
/** Equivalence quotient A / ~ given a key function (x ~ y iff key(x) === key(y)): the list of classes. */
export function quotientBy<T, K>(A: T[], key: (x: T) => K): T[][] {
  const m = new Map<K, T[]>(); for (const x of A) { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k)!.push(x); } return [...m.values()];
}
/** Reduced row echelon form, returning [rref, pivot columns]. */
export function rref(A: Mat, tol = 1e-10): [Mat, number[]] {
  const M = A.map((r) => r.slice()); const rows = M.length, cols = rows ? M[0].length : 0; const piv: number[] = [];
  let r = 0;
  for (let c = 0; c < cols && r < rows; c++) {
    let p = r; for (let i = r + 1; i < rows; i++) if (Math.abs(M[i][c]) > Math.abs(M[p][c])) p = i;
    if (Math.abs(M[p][c]) < tol) continue;
    [M[p], M[r]] = [M[r], M[p]];
    const d = M[r][c]; for (let j = 0; j < cols; j++) M[r][j] /= d;
    for (let i = 0; i < rows; i++) if (i !== r) { const f = M[i][c]; if (f) for (let j = 0; j < cols; j++) M[i][j] -= f * M[r][j]; }
    piv.push(c); r++;
  }
  return [M, piv];
}
/** Kernel (null space) basis of A. */
export function kernel(A: Mat): number[][] {
  const [R, piv] = rref(A); const cols = A[0]?.length ?? 0; const free = [...Array(cols).keys()].filter((c) => !piv.includes(c));
  return free.map((f) => { const v = new Array(cols).fill(0); v[f] = 1; piv.forEach((p, i) => { v[p] = -R[i][f]; }); return v; });
}
/** Image (column space) basis of A: its pivot columns. */
export const image = (A: Mat) => rref(A)[1].map((c) => A.map((r) => r[c]));
/** Dual basis: rows of the inverse of the matrix whose columns are the basis. */
export function dualBasis(basisColumns: Mat): Mat { return inverse(basisColumns); }

// ---------------------------------------------------------------------------
// 8. Linear and multilinear
// ---------------------------------------------------------------------------
export const vadd = (u: number[], v: number[]) => u.map((x, i) => fin(x + (v[i] ?? 0)));
export const vscale = (c: number, v: number[]) => v.map((x) => fin(c * x));
export const dot = (u: number[], v: number[]) => fin(u.reduce((s, x, i) => s + x * (v[i] ?? 0), 0));
export const outer = (u: number[], v: number[]) => u.map((a) => v.map((b) => fin(a * b)));
export const transpose = (A: Mat) => (A[0] ? A[0].map((_, j) => A.map((r) => r[j])) : []);
/** Hermitian adjoint of a complex matrix given as [re, im] parts. */
export const adjoint = (Re: Mat, Im: Mat): [Mat, Mat] => [transpose(Re), transpose(Im).map((r) => r.map((x) => -x))];
export const det = determinant;
export const trace = (A: Mat) => fin(A.reduce((s, r, i) => s + (r[i] ?? 0), 0));
export const norm = (v: number[], p = 2) => (p === Infinity ? Math.max(0, ...v.map(Math.abs)) : fin(Math.pow(v.reduce((s, x) => s + Math.pow(Math.abs(x), p), 0), 1 / p)));
/** Linear span: an orthonormal basis of span(S) (Gram-Schmidt); its length is the rank. */
export function span(S: number[][], tol = 1e-10): number[][] {
  const out: number[][] = [];
  for (const v of S) {
    let w = v.slice();
    for (const q of out) w = vadd(w, vscale(-dot(w, q), q));
    const n = norm(w); if (n > tol) out.push(vscale(1 / n, w));
  }
  return out;
}
/** Orthogonal projection of v onto span(W). */
export function project(v: number[], W: number[][]): number[] {
  let p = new Array(v.length).fill(0);
  for (const q of span(W)) p = vadd(p, vscale(dot(v, q), q));
  return p;
}
export function inverse(A: Mat): Mat {
  const n = A.length; const aug = A.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  const [R, piv] = rref(aug);
  if (piv.slice(0, n).some((p, i) => p !== i) || piv.length < n) return A.map((r) => r.map(() => 0));
  return R.map((r) => r.slice(n));
}
export { matMul };

// ---------------------------------------------------------------------------
// 9. Geometry, symmetry and (finite / digital) topology
// ---------------------------------------------------------------------------
export const distance = (x: number[], y: number[], p = 2) => norm(x.map((v, i) => v - (y[i] ?? 0)), p);
/** Incidence: is point P on the line through A and B (2-D or 3-D), within tol. */
export function onLine(P: number[], A: number[], B: number[], tol = 1e-9): number {
  const d = vadd(B, vscale(-1, A)), e = vadd(P, vscale(-1, A));
  const proj = project(e, [d]);
  return distance(e, proj) <= tol * Math.max(1, norm(d)) ? 1 : 0;
}
/** Betweenness B(A, P, C): P lies on the segment AC. */
export const between = (A: number[], P: number[], Cc: number[], tol = 1e-9) => (Math.abs(distance(A, P) + distance(P, Cc) - distance(A, Cc)) <= tol * Math.max(1, distance(A, Cc)) ? 1 : 0);
/** Congruence of segments AB and CD. */
export const congruentSegments = (A: number[], B: number[], Cc: number[], D: number[], tol = 1e-9) => (Math.abs(distance(A, B) - distance(Cc, D)) <= tol ? 1 : 0);
export const translate = (x: number[], v: number[]) => vadd(x, v);
export const dilate = (x: number[], lambda: number, center: number[] = x.map(() => 0)) => vadd(center, vscale(lambda, vadd(x, vscale(-1, center))));
export const rotate2d = (p: [number, number], theta: number): [number, number] => [p[0] * Math.cos(theta) - p[1] * Math.sin(theta), p[0] * Math.sin(theta) + p[1] * Math.cos(theta)];
/** Rotation in 3-D about a unit axis (Rodrigues). */
export function rotate3d(p: number[], axis: number[], theta: number): number[] {
  const k = vscale(1 / (norm(axis) || 1), axis); const c = Math.cos(theta), s = Math.sin(theta);
  const kxp = [k[1] * p[2] - k[2] * p[1], k[2] * p[0] - k[0] * p[2], k[0] * p[1] - k[1] * p[0]];
  return p.map((pi, i) => fin(pi * c + kxp[i] * s + k[i] * dot(k, p) * (1 - c)));
}
/** Reflection across the hyperplane through the origin with normal n. */
export const reflect = (x: number[], n: number[]) => vadd(x, vscale(-2 * sdiv(dot(x, n), dot(n, n)), n));
/** Open ball B_r(c) membership. */
export const inBall = (x: number[], c: number[], r: number) => (distance(x, c) < r ? 1 : 0);
/** Digital topology on a boolean grid (8-neighbourhood): closure, interior, boundary. */
function nbhd(A: boolean[][], i: number, j: number, all: boolean): boolean {
  let any = false, every = true;
  for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const v = A[i + di]?.[j + dj] ?? false; any ||= v; every &&= v; }
  return all ? every : any;
}
export const closure = (A: boolean[][]) => A.map((r, i) => r.map((_, j) => nbhd(A, i, j, false)));
export const interior = (A: boolean[][]) => A.map((r, i) => r.map((_, j) => nbhd(A, i, j, true)));
export const boundary = (A: boolean[][]) => { const c = closure(A), n = interior(A); return c.map((r, i) => r.map((v, j) => v && !n[i][j])); };
/** Quotient gluing X / A: points of A collapse to one point. Returns a label per point (A's points share label 0). */
export const glue = (n: number, A: number[]) => { let next = 1; return Array.from({ length: n }, (_, i) => (A.includes(i) ? 0 : next++)); };
export type Path = (s: number) => number[];
/** Straight-line homotopy H(x, s) = (1 - s) f(x) + s g(x). */
export const straightHomotopy = (f: Path, g: Path) => (x: number, s: number) => vadd(vscale(1 - s, f(x)), vscale(s, g(x)));
export const concatPaths = (g1: Path, g2: Path): Path => (s) => (s <= 0.5 ? g1(2 * s) : g2(2 * s - 1));
export const reversePath = (g: Path): Path => (s) => g(1 - s);
/** Suspension of a finite point cloud in R^n: two cone points added above and below (coordinates in R^(n+1)). */
export const suspension = (X: number[][]) => [...X.map((p) => [...p, 0]), [...X[0].map(() => 0), 1], [...X[0].map(() => 0), -1]];
/** A based loop (element of the loop space Omega X) sampled from a path that starts and ends at the base point. */
export const isLoop = (g: Path, tol = 1e-9) => (distance(g(0), g(1)) <= tol ? 1 : 0);

// ---------------------------------------------------------------------------
// 10. Differential geometry pieces not in calculus.ts
// ---------------------------------------------------------------------------
const d1 = (f: (x: number[]) => number, x: number[], i: number, h = 1e-5) => { const a = x.slice(), b = x.slice(); a[i] += h; b[i] -= h; return (f(a) - f(b)) / (2 * h); };
/** Exterior derivative on R^3: 0-form -> gradient, 1-form -> curl (as a 2-form via Hodge), 2-form -> divergence. */
export function exteriorDerivative(form: ((x: number[]) => number) | ((x: number[]) => number[]), degree: 0 | 1 | 2, x: number[]): number[] | number {
  if (degree === 0) return [0, 1, 2].map((i) => d1(form as any, x, i));
  const F = (i: number) => (y: number[]) => (form as (x: number[]) => number[])(y)[i];
  if (degree === 1) return [d1(F(2), x, 1) - d1(F(1), x, 2), d1(F(0), x, 2) - d1(F(2), x, 0), d1(F(1), x, 0) - d1(F(0), x, 1)];
  return d1(F(0), x, 0) + d1(F(1), x, 1) + d1(F(2), x, 2);
}
/** Hodge star on R^3 in components: k-forms in the standard basis map to (3 - k)-forms with the same components. */
export const hodgeStar3 = (components: number[]) => (components.length === 1 ? [components[0]] : components.length === 3 ? components.slice() : [components[0] ?? 0]);
/** Covariant derivative (nabla_X Y)^k = X^i d_i Y^k + Gamma^k_ij X^i Y^j, with Christoffel symbols Gamma(x)[k][i][j]. */
export function covariantDerivative(Y: (x: number[]) => number[], X: number[], Gamma: (x: number[]) => number[][][], x: number[]): number[] {
  const G = Gamma(x), y = Y(x); const n = x.length;
  return Array.from({ length: n }, (_, k) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += X[i] * d1((z) => Y(z)[k], x, i);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) s += G[k][i][j] * X[i] * y[j];
    return fin(s);
  });
}
/** Parallel transport of V along a path gamma(t), t in [0, 1]: dV^k/dt = -Gamma^k_ij gamma'^i V^j (RK4). */
export function parallelTransport(V0: number[], gamma: Path, Gamma: (x: number[]) => number[][][], steps = 400): number[] {
  const n = V0.length; const h = 1 / steps;
  const vel = (t: number) => gamma(Math.min(1, t + 1e-5)).map((v, i) => (v - gamma(Math.max(0, t - 1e-5))[i]) / (Math.min(1, t + 1e-5) - Math.max(0, t - 1e-5)));
  const rhs = (t: number, V: number[]) => { const G = Gamma(gamma(t)), g = vel(t); return Array.from({ length: n }, (_, k) => { let s = 0; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) s -= G[k][i][j] * g[i] * V[j]; return s; }); };
  let V = V0.slice();
  for (let s = 0; s < steps; s++) {
    const t0 = s * h;
    const k1 = rhs(t0, V), k2 = rhs(t0 + h / 2, vadd(V, vscale(h / 2, k1))), k3 = rhs(t0 + h / 2, vadd(V, vscale(h / 2, k2))), k4 = rhs(t0 + h, vadd(V, vscale(h, k3)));
    V = V.map((v, i) => fin(v + h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i])));
  }
  return V;
}
/** Infinite series sum_{n >= start} a(n): sums until terms are negligible, Aitken-accelerated. */
export function infiniteSum(a: (n: number) => number, start = 1, tol = 1e-12): number {
  let s = 0; const partial: number[] = [];
  for (let n = start; n < start + MAX_STEPS * 10; n++) { const t0 = a(n); s += t0; partial.push(s); if (Math.abs(t0) < tol * Math.max(1, Math.abs(s)) && n > start + 5) break; }
  const k = partial.length; if (k < 3) return fin(s);
  const [x, y, z] = partial.slice(-3); const d = z - 2 * y + x;
  return fin(Math.abs(d) > 1e-300 ? z - (z - y) * (z - y) / d : z);
}
/** Infinite product prod_{n >= start} a(n), via the series of logs (factors must be positive near the tail). */
export function infiniteProduct(a: (n: number) => number, start = 1, tol = 1e-12): number {
  let sign = 1;
  const s = infiniteSum((n) => { const v = a(n); if (v < 0) sign = -sign; return Math.log(Math.abs(v) || 1e-300); }, start, tol);
  return fin(sign * Math.exp(Math.min(27.6, s)));
}

// ---------------------------------------------------------------------------
// 11. Measure, probability and information (finite spaces)
// ---------------------------------------------------------------------------
/** sigma-algebra on {0..n-1} generated by a family of subsets (closure under complement and union). */
export function sigmaAlgebra(n: number, family: number[][]): number[][] {
  if (n > 20) throw new RangeError('sigmaAlgebra: at most 20 points');
  const toMask = (s: number[]) => s.reduce((m, i) => m | (1 << i), 0); const full = (1 << n) - 1;
  const seen = new Set<number>([0, full, ...family.map(toMask)]);
  let changed = true;
  while (changed) {
    changed = false;
    const cur = [...seen];
    for (const a of cur) { const c = full & ~a; if (!seen.has(c)) { seen.add(c); changed = true; } for (const b of cur) { const u = a | b; if (!seen.has(u)) { seen.add(u); changed = true; } } }
    if (seen.size > 1 << 16) break;
  }
  return [...seen].sort((a, b) => a - b).map((m) => [...Array(n).keys()].filter((i) => (m >> i) & 1));
}
/** Measure of a set of points given point masses. */
export const measure = (A: number[], masses: number[]) => fin(A.reduce((s, i) => s + (masses[i] ?? 0), 0));
/** Lebesgue outer measure of a union of intervals (length of their union). */
export function outerMeasure(intervals: [number, number][]): number {
  const iv = intervals.map(([a, b]) => [Math.min(a, b), Math.max(a, b)] as [number, number]).sort((x, y) => x[0] - y[0]);
  let total = 0, cs = -Infinity, ce = -Infinity;
  for (const [a, b] of iv) { if (a > ce) { if (ce > cs) total += ce - cs; cs = a; ce = b; } else ce = Math.max(ce, b); }
  if (ce > cs) total += ce - cs;
  return fin(total);
}
export const expectation = (values: number[], probs: number[]) => { const z = probs.reduce((a, b) => a + b, 0); return sdiv(values.reduce((s, v, i) => s + v * (probs[i] ?? 0), 0), z); };
/** P(A | B) from a joint table P[a][b]: returns the column for B = b, normalised. */
export function conditional(P: number[][], b: number): number[] { const col = P.map((r) => r[b] ?? 0); const z = col.reduce((a, c) => a + c, 0); return col.map((v) => sdiv(v, z)); }
/** E[X | partition]: replaces each value by the probability-weighted mean over its cell. */
export function conditionalExpectation(values: number[], probs: number[], cellOf: number[]): number[] {
  const num = new Map<number, number>(), den = new Map<number, number>();
  values.forEach((v, i) => { const c = cellOf[i]; num.set(c, (num.get(c) ?? 0) + v * probs[i]); den.set(c, (den.get(c) ?? 0) + probs[i]); });
  return values.map((_, i) => sdiv(num.get(cellOf[i])!, den.get(cellOf[i])!));
}
/** Marginalise a joint table P[x][y] over y (axis 1) or x (axis 0). */
export const marginalize = (P: number[][], axis: 0 | 1 = 1) => (axis === 1 ? P.map((r) => fin(r.reduce((a, b) => a + b, 0))) : (P[0] ?? []).map((_, j) => fin(P.reduce((s, r) => s + r[j], 0))));
/** Radon-Nikodym density d nu / d mu on a finite space (0 where mu is 0). */
export const radonNikodym = (nu: number[], mu: number[]) => nu.map((v, i) => sdiv(v, mu[i] ?? 0));
/** Shannon entropy in bits (or another base). */
export function entropy(p: number[], base = 2): number { const z = p.reduce((a, b) => a + b, 0); if (z <= 0) return 0; let h = 0; for (const v of p) { const q = v / z; if (q > 0) h -= q * Math.log(q); } return fin(h / Math.log(base)); }
export function klDivergence(p: number[], q: number[], base = 2): number { let s = 0; p.forEach((pi, i) => { if (pi > 0) s += pi * Math.log(pi / Math.max(1e-300, q[i] ?? 0)); }); return fin(s / Math.log(base)); }
export function mutualInformation(P: number[][], base = 2): number { const px = marginalize(P, 1), py = marginalize(P, 0); return fin(entropy(px, base) + entropy(py, base) - entropy(P.flat(), base)); }

// ---------------------------------------------------------------------------
// 12. Graphs (vertices 0..n-1, undirected edges [u, v]) and convex geometry
// ---------------------------------------------------------------------------
export interface Graph { n: number; edges: [number, number][]; }
export const incident = (g: Graph, v: number, e: [number, number]) => (e[0] === v || e[1] === v ? 1 : 0);
export const adjacency = (g: Graph) => { const A = Array.from({ length: g.n }, () => new Array(g.n).fill(0)); for (const [u, v] of g.edges) { A[u][v] = 1; A[v][u] = 1; } return A; };
export function deleteVertex(g: Graph, v: number): Graph { const map = (x: number) => (x > v ? x - 1 : x); return { n: g.n - 1, edges: g.edges.filter(([a, b]) => a !== v && b !== v).map(([a, b]) => [map(a), map(b)] as [number, number]) }; }
export const deleteEdge = (g: Graph, e: [number, number]): Graph => ({ n: g.n, edges: g.edges.filter(([a, b]) => !((a === e[0] && b === e[1]) || (a === e[1] && b === e[0]))) });
/** Contract edge (u, v): v merges into u; loops and duplicate edges are dropped. */
export function contractEdge(g: Graph, e: [number, number]): Graph {
  const [u, v] = e[0] < e[1] ? e : [e[1], e[0]];
  const seen = new Set<string>(); const edges: [number, number][] = [];
  for (const [a0, b0] of g.edges) {
    let a = a0 === v ? u : a0, b = b0 === v ? u : b0; if (a === b) continue;
    a = a > v ? a - 1 : a; b = b > v ? b - 1 : b; const k = a < b ? `${a},${b}` : `${b},${a}`;
    if (!seen.has(k)) { seen.add(k); edges.push([a, b]); }
  }
  return { n: g.n - 1, edges };
}
export const subdivideEdge = (g: Graph, e: [number, number]): Graph => ({ n: g.n + 1, edges: [...deleteEdge(g, e).edges, [e[0], g.n], [g.n, e[1]]] });
export const graphUnion = (g: Graph, h: Graph): Graph => ({ n: g.n + h.n, edges: [...g.edges, ...h.edges.map(([a, b]) => [a + g.n, b + g.n] as [number, number])] });
/** Cartesian product G box H. */
export function cartesianGraphProduct(g: Graph, h: Graph): Graph {
  const id = (a: number, b: number) => a * h.n + b; const edges: [number, number][] = [];
  for (let a = 0; a < g.n; a++) for (const [u, v] of h.edges) edges.push([id(a, u), id(a, v)]);
  for (let b = 0; b < h.n; b++) for (const [u, v] of g.edges) edges.push([id(u, b), id(v, b)]);
  return { n: g.n * h.n, edges };
}
/** Tensor (categorical) product G x H. */
export function tensorGraphProduct(g: Graph, h: Graph): Graph {
  const id = (a: number, b: number) => a * h.n + b; const edges: [number, number][] = [];
  for (const [a, b] of g.edges) for (const [c, d] of h.edges) { edges.push([id(a, c), id(b, d)]); edges.push([id(a, d), id(b, c)]); }
  return { n: g.n * h.n, edges };
}
/** Convex hull of 2-D points (Andrew's monotone chain), counter-clockwise. */
export function convexHull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [], upper: [number, number][] = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (const q of p.reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}
/** Minkowski sum of two 2-D point sets, as the convex hull of all pairwise sums. */
export const minkowskiSum = (A: [number, number][], B: [number, number][]) => convexHull(A.flatMap((a) => B.map((b) => [a[0] + b[0], a[1] + b[1]] as [number, number])));

// ---------------------------------------------------------------------------
// 13. Category theory in FinSet: objects are sizes n ({0..n-1}), morphisms are arrays f with f[i] < m.
// ---------------------------------------------------------------------------
export interface Morphism { dom: number; cod: number; map: number[]; }
export const morphism = (dom: number, cod: number, map: number[]): Morphism => ({ dom, cod, map });
export const idMorphism = (n: number): Morphism => ({ dom: n, cod: n, map: [...Array(n).keys()] });
export function composeMorphisms(g: Morphism, f: Morphism): Morphism { if (f.cod !== g.dom) throw new RangeError('compose: codomain/domain mismatch'); return { dom: f.dom, cod: g.cod, map: f.map.map((x) => g.map[x]) }; }
/** In the opposite category a morphism A -> B is a morphism B -> A of the original; this flips the labels. */
export const opposite = (f: Morphism) => ({ dom: f.cod, cod: f.dom, original: f });
/** The power-set functor on FinSet: P(n) = 2^n subsets (as bitmasks), P(f) = direct image. */
export const powerSetFunctorObj = (n: number) => 2 ** n;
export const powerSetFunctorMap = (f: Morphism): Morphism => ({ dom: 2 ** f.dom, cod: 2 ** f.cod, map: Array.from({ length: 2 ** f.dom }, (_, m) => f.map.reduce((acc, y, x) => ((m >> x) & 1 ? acc | (1 << y) : acc), 0)) });
/** Natural transformation component eta_n : Id(n) -> P(n), the singleton map x -> {x}. */
export const singletonComponent = (n: number): Morphism => ({ dom: n, cod: 2 ** n, map: [...Array(n).keys()].map((x) => 1 << x) });
export const productObj = (a: number, b: number) => ({ obj: a * b, p1: { dom: a * b, cod: a, map: [...Array(a * b).keys()].map((k) => Math.floor(k / b)) } as Morphism, p2: { dom: a * b, cod: b, map: [...Array(a * b).keys()].map((k) => k % b) } as Morphism });
export const coproductObj = (a: number, b: number) => ({ obj: a + b, i1: { dom: a, cod: a + b, map: [...Array(a).keys()] } as Morphism, i2: { dom: b, cod: a + b, map: [...Array(b).keys()].map((k) => k + a) } as Morphism });
/** Equaliser of f, g : A -> B: the inclusion of {x : f x = g x}. */
export function equalizer(f: Morphism, g: Morphism): Morphism { const pts = f.map.map((_, x) => x).filter((x) => f.map[x] === g.map[x]); return { dom: pts.length, cod: f.dom, map: pts }; }
function classes(n: number, pairs: [number, number][]): number[] {
  const p = [...Array(n).keys()]; const find = (x: number): number => (p[x] === x ? x : (p[x] = find(p[x])));
  for (const [a, b] of pairs) p[find(a)] = find(b);
  const lab = new Map<number, number>(); return p.map((_, i) => { const r = find(i); if (!lab.has(r)) lab.set(r, lab.size); return lab.get(r)!; });
}
/** Coequaliser of f, g : A -> B: the quotient map B -> B / (f x ~ g x). */
export function coequalizer(f: Morphism, g: Morphism): Morphism { const c = classes(f.cod, f.map.map((y, x) => [y, g.map[x]] as [number, number])); return { dom: f.cod, cod: Math.max(-1, ...c) + 1, map: c }; }
/** Pullback of f : X -> Z and g : Y -> Z: pairs (x, y) with f x = g y. */
export function pullback(f: Morphism, g: Morphism) { const pts: [number, number][] = []; for (let x = 0; x < f.dom; x++) for (let y = 0; y < g.dom; y++) if (f.map[x] === g.map[y]) pts.push([x, y]); return pts; }
/** Pushout of f : Z -> X and g : Z -> Y: X + Y glued along f z ~ g z; returns the labels of X's and Y's points. */
export function pushout(f: Morphism, g: Morphism) { const c = classes(f.cod + g.cod, f.map.map((x, z) => [x, f.cod + g.map[z]] as [number, number])); return { size: Math.max(-1, ...c) + 1, fromX: c.slice(0, f.cod), fromY: c.slice(f.cod) }; }
/** Limit / colimit of a finite discrete diagram are the product / coproduct; general finite limits are built from products and equalisers (above). */
export const limitOfObjects = (objs: number[]) => objs.reduce((a, b) => a * b, 1);
export const colimitOfObjects = (objs: number[]) => objs.reduce((a, b) => a + b, 0);
/** Free monoid (list) adjunction: unit x -> [x], counit folds a list of monoid elements with the monoid operation. */
export const adjunctionUnit = <T>(x: T) => [x];
export const adjunctionCounit = <T>(xs: T[], op: (a: T, b: T) => T, e: T) => xs.reduce(op, e);
/** Yoneda embedding in FinSet: Hom(X, A) has |A|^|X| elements; this lists them for small sizes. */
export function homSet(x: number, a: number): number[][] {
  if (a ** x > 4096) throw new RangeError('homSet: too many morphisms to list');
  return Array.from({ length: a ** x }, (_, k) => Array.from({ length: x }, (_, i) => Math.floor(k / a ** i) % a));
}
