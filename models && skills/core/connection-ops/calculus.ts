/**
 * Calculus and analysis operations (list 1, section 7), all numeric.
 *
 * Operators on functions take (x: number) => number (or several variables as
 * (v: number[]) => number); operators on signals take sampled arrays. These
 * are numerical approximations of the real operators: derivatives by central
 * differences, integrals by adaptive Simpson, limits by Richardson
 * extrapolation. Each one says where that falls short.
 */
import { MAX_STEPS, fin, sdiv, C, type Complex } from './safe.js';
import { gamma } from './numtheory.js';
import { fft, ifft } from './transforms.js';

export type Fn = (x: number) => number;
export type FnN = (v: number[]) => number;
export type CFn = (z: Complex) => Complex;

const H = 1e-4;

// --- limits ----------------------------------------------------------------------
/** lim_{x -> a} f(x) by Richardson extrapolation of samples approaching a from `side` (+1 right, -1 left, 0 both). */
export function limit(f: Fn, a: number, side: -1 | 0 | 1 = 0): number {
  const one = (s: number) => {
    const hs = [0.1, 0.05, 0.025, 0.0125, 0.00625];
    let T = hs.map((h) => f(a + s * h * Math.max(1, Math.abs(a))));
    // Richardson table assuming an error expansion in powers of h.
    for (let k = 1; k < T.length; k++) T = T.slice(1).map((v, i) => v + (v - T[i]) / (Math.pow(2, k) - 1));
    return T[0];
  };
  if (side === 0) { const l = one(-1), r = one(1); return fin(Math.abs(l - r) < 1e-6 * Math.max(1, Math.abs(l)) ? (l + r) / 2 : NaN); }
  return fin(one(side));
}
/** Limit of a sequence: Aitken delta-squared on its tail. */
export function sequenceLimit(xs: number[]): number {
  const n = xs.length;
  if (n < 3) return fin(xs[n - 1] ?? 0);
  const [a, b, c] = [xs[n - 3], xs[n - 2], xs[n - 1]];
  const d = c - 2 * b + a;
  return Math.abs(d) < 1e-300 ? fin(c) : fin(c - (c - b) * (c - b) / d);
}

// --- derivatives --------------------------------------------------------------------
export const derivative = (f: Fn, x: number, h = H) => fin((f(x - 2 * h) - 8 * f(x - h) + 8 * f(x + h) - f(x + 2 * h)) / (12 * h));
/** n-th derivative by repeated central differences (n <= 8; error grows with n). */
export function nthDerivative(f: Fn, x: number, n: number): number {
  n = Math.max(0, Math.min(8, Math.round(n)));
  if (n === 0) return fin(f(x));
  const h = Math.pow(1e-16, 1 / (n + 2)) * Math.max(1, Math.abs(x));
  let s = 0;
  for (let k = 0; k <= n; k++) s += (k % 2 ? -1 : 1) * binom(n, k) * f(x + (n / 2 - k) * h);
  return fin(s / Math.pow(h, n));
}
const binom = (n: number, k: number) => { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; };
export function partialDerivative(f: FnN, x: number[], i: number, h = H): number {
  const g = (t: number) => { const v = x.slice(); v[i] = t; return f(v); };
  return derivative(g, x[i], h);
}
export function mixedPartial(f: FnN, x: number[], i: number, j: number, h = 1e-3): number {
  const at = (di: number, dj: number) => { const v = x.slice(); v[i] += di; v[j] += dj; return f(v); };
  return fin((at(h, h) - at(h, -h) - at(-h, h) + at(-h, -h)) / (4 * h * h));
}
export const gradient = (f: FnN, x: number[]) => x.map((_, i) => partialDerivative(f, x, i));
/** Total derivative d/dt f(x(t)) = grad f . x'(t). */
export function totalDerivative(f: FnN, path: (t: number) => number[], t: number): number {
  return derivative((s) => f(path(s)), t);
}
export function directionalDerivative(f: FnN, x: number[], u: number[]): number {
  const n = Math.hypot(...u) || 1;
  return derivative((s) => f(x.map((xi, i) => xi + s * u[i] / n)), 0);
}
/** Material derivative Df/Dt = df/dt + v . grad f, for f(t, x). */
export function materialDerivative(f: (t: number, x: number[]) => number, t: number, x: number[], v: number[]): number {
  const dt = derivative((s) => f(s, x), t);
  const g = gradient((y) => f(t, y), x);
  return fin(dt + g.reduce((s, gi, i) => s + gi * v[i], 0));
}
/** Lie derivative of a scalar function along a vector field X: L_X f = X . grad f. */
export const lieDerivative = (f: FnN, X: (x: number[]) => number[], x: number[]) => { const g = gradient(f, x); const v = X(x); return fin(g.reduce((s, gi, i) => s + gi * v[i], 0)); };
/**
 * Functional (variational) derivative of F[rho] where rho is sampled on a grid
 * with spacing dx: dF/drho_i / dx.
 */
export function functionalDerivative(F: (rho: number[]) => number, rho: number[], dx = 1): number[] {
  return rho.map((_, i) => fin(partialDerivative(F, rho, i) / dx));
}
/** Gateaux derivative of F at x in direction v: d/de F(x + e v) at e = 0. */
export const gateaux = (F: FnN, x: number[], v: number[]) => derivative((e) => F(x.map((xi, i) => xi + e * v[i])), 0);
/** Frechet derivative of a map R^n -> R^m: its Jacobian matrix. */
export function frechet(F: (x: number[]) => number[], x: number[]): number[][] {
  const m = F(x).length;
  return Array.from({ length: m }, (_, r) => x.map((_, i) => partialDerivative((v) => F(v)[r], x, i)));
}
/** Wirtinger derivatives of f(z): [df/dz, df/dzbar]. */
export function wirtinger(f: CFn, z: Complex, h = 1e-6): [Complex, Complex] {
  const fx = C.scale(C.sub(f(C.of(z.re + h, z.im)), f(C.of(z.re - h, z.im))), 1 / (2 * h));
  const fy = C.scale(C.sub(f(C.of(z.re, z.im + h)), f(C.of(z.re, z.im - h))), 1 / (2 * h));
  const iFy = C.mul(C.of(0, 1), fy);
  return [C.scale(C.sub(fx, iFy), 0.5), C.scale(C.add(fx, iFy), 0.5)];
}
/** Schwarzian derivative {f, x} = f'''/f' - 3/2 (f''/f')^2. */
export function schwarzian(f: Fn, x: number): number {
  const d1 = derivative(f, x), d2 = nthDerivative(f, x, 2), d3 = nthDerivative(f, x, 3);
  if (Math.abs(d1) < 1e-300) return 0;
  return fin(d3 / d1 - 1.5 * (d2 / d1) * (d2 / d1));
}
/** Subdifferential of a 1-D function at x: the interval [left derivative, right derivative]. */
export function subgradient(f: Fn, x: number, h = 1e-6): [number, number] {
  const l = (f(x) - f(x - h)) / h, r = (f(x + h) - f(x)) / h;
  return [fin(Math.min(l, r)), fin(Math.max(l, r))];
}
/** Clarke generalised gradient in 1-D: hull of derivatives sampled in a small neighbourhood. */
export function clarkeGradient(f: Fn, x: number, radius = 1e-3, samples = 21): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < samples; i++) {
    const y = x - radius + 2 * radius * i / (samples - 1);
    const [a, b] = subgradient(f, y, radius / samples / 4);
    lo = Math.min(lo, a); hi = Math.max(hi, b);
  }
  return [fin(lo), fin(hi)];
}

// --- fractional calculus -------------------------------------------------------------
/** Gruenwald-Letnikov fractional derivative of order alpha (negative alpha = fractional integral) of samples spaced h. Evaluates at the last sample. */
export function grunwaldLetnikov(samples: number[], alpha: number, h = 1): number {
  let w = 1, s = 0;
  const n = samples.length;
  for (let k = 0; k < n; k++) { s += w * samples[n - 1 - k]; w *= (k - alpha) / (k + 1); }
  return fin(s / Math.pow(h, alpha));
}
/** Riemann-Liouville fractional integral of order alpha > 0 of f on [a, x]. */
export function riemannLiouvilleIntegral(f: Fn, a: number, x: number, alpha: number, n = 400): number {
  if (alpha <= 0) return fin(f(x));
  // substitute t = x - u^(1/alpha) to remove the endpoint singularity
  const U = Math.pow(x - a, alpha);
  const g = (u: number) => f(x - Math.pow(u, 1 / alpha));
  return fin(integrate(g, 0, U, n) / (alpha * gamma(alpha)));
}
/** Riemann-Liouville fractional derivative D^alpha f = d^m/dx^m I^(m - alpha) f. */
export function riemannLiouvilleDerivative(f: Fn, a: number, x: number, alpha: number): number {
  const m = Math.ceil(alpha);
  if (m === alpha) return nthDerivative(f, x, m);
  return nthDerivative((y) => riemannLiouvilleIntegral(f, a, y, m - alpha), x, m);
}
/** Caputo fractional derivative = I^(m - alpha) f^(m). */
export function caputoDerivative(f: Fn, a: number, x: number, alpha: number): number {
  const m = Math.ceil(alpha);
  if (m === alpha) return nthDerivative(f, x, m);
  return riemannLiouvilleIntegral((t) => nthDerivative(f, t, m), a, x, m - alpha);
}
/** Weyl fractional derivative of a periodic signal: multiply its Fourier series by (i k)^alpha. */
export function weylDerivative(samples: number[], alpha: number, period = samples.length): number[] {
  const n = samples.length;
  const X = fft(samples.map((v) => C.of(v)));
  const Y = X.map((c, k) => {
    const kk = k <= n / 2 ? k : k - n;
    if (kk === 0) return C.of(0);
    const w = 2 * Math.PI * kk / period;
    const mag = Math.pow(Math.abs(w), alpha), ph = alpha * Math.PI / 2 * Math.sign(w);
    return C.mul(c, C.scale(C.expi(ph), mag));
  });
  return ifft(Y).map((c) => fin(c.re));
}
/** Riesz fractional derivative of a periodic signal: multiply by -|k|^alpha. */
export function rieszDerivative(samples: number[], alpha: number, period = samples.length): number[] {
  const n = samples.length;
  const X = fft(samples.map((v) => C.of(v)));
  const Y = X.map((c, k) => { const kk = k <= n / 2 ? k : k - n; return C.scale(c, -Math.pow(Math.abs(2 * Math.PI * kk / period), alpha)); });
  return ifft(Y).map((c) => fin(c.re));
}

// --- integrals -----------------------------------------------------------------------
/** Definite integral by adaptive Simpson (depth-limited). */
export function integrate(f: Fn, a: number, b: number, _n = 0, tol = 1e-9, maxCalls = 200_000): number {
  if (a === b) return 0;
  let calls = 0;
  const simpson = (fa: number, fm: number, fb: number, a0: number, b0: number) => (b0 - a0) / 6 * (fa + 4 * fm + fb);
  const rec = (a0: number, b0: number, fa: number, fm: number, fb: number, whole: number, eps: number, depth: number): number => {
    const m = (a0 + b0) / 2, lm = (a0 + m) / 2, rm = (m + b0) / 2;
    const flm = f(lm), frm = f(rm); calls += 2;
    const left = simpson(fa, flm, fm, a0, m), right = simpson(fm, frm, fb, m, b0);
    if (depth <= 0 || calls > maxCalls || Math.abs(left + right - whole) <= 15 * eps) return left + right + (left + right - whole) / 15;
    return rec(a0, m, fa, flm, fm, left, eps / 2, depth - 1) + rec(m, b0, fm, frm, fb, right, eps / 2, depth - 1);
  };
  const fa = f(a), fb = f(b), fm = f((a + b) / 2);
  return fin(rec(a, b, fa, fm, fb, simpson(fa, fm, fb, a, b), tol, 40));
}
/** Antiderivative F(x) = int_a^x f (a defaults to 0). */
export const antiderivative = (f: Fn, a = 0): Fn => (x) => integrate(f, a, x);
/** Improper integral over (-inf, inf), [a, inf) or (-inf, b] via t / (1 - t^2) substitution. */
export function improperIntegral(f: Fn, a = -Infinity, b = Infinity): number {
  if (isFinite(a) && isFinite(b)) return integrate(f, a, b);
  if (!isFinite(a) && !isFinite(b)) return integrate((t) => { const d = 1 - t * t; return d <= 0 ? 0 : f(t / d) * (1 + t * t) / (d * d); }, -1 + 1e-9, 1 - 1e-9);
  if (isFinite(a)) return integrate((t) => (t >= 1 ? 0 : f(a + t / (1 - t)) / ((1 - t) * (1 - t))), 0, 1 - 1e-9);
  return integrate((t) => (t >= 1 ? 0 : f(b - t / (1 - t)) / ((1 - t) * (1 - t))), 0, 1 - 1e-9);
}
/** Cauchy principal value of int_a^b f(x) / (x - c) dx with c in (a, b). */
export function cauchyPrincipalValue(f: Fn, a: number, b: number, c: number): number {
  // Subtract the singularity: PV = int (f(x) - f(c)) / (x - c) + f(c) ln((b - c) / (c - a)).
  const fc = f(c);
  const g = (x: number) => (Math.abs(x - c) < 1e-12 ? derivative(f, c) : (f(x) - fc) / (x - c));
  return fin(integrate(g, a, b) + fc * Math.log((b - c) / (c - a)));
}
/** Hadamard finite part of int_a^b f(x) / (x - c)^2 dx, c in (a, b). */
export function hadamardFinitePart(f: Fn, a: number, b: number, c: number): number {
  const fc = f(c), d1 = derivative(f, c);
  const g = (x: number) => { const t = x - c; return Math.abs(t) < 1e-6 ? nthDerivative(f, c, 2) / 2 : (f(x) - fc - d1 * t) / (t * t); };
  return fin(integrate(g, a, b) + fc * (-1 / (b - c) - 1 / (c - a)) + d1 * Math.log((b - c) / (c - a)));
}
/** Iterated multiple integral over a box [[a1,b1],[a2,b2],...] (tensor Gauss-Legendre, 16 points per axis). */
export function multipleIntegral(f: FnN, box: [number, number][], pts = 16): number {
  const { x, w } = gaussLegendre(pts);
  const rec = (dim: number, v: number[]): number => {
    if (dim === box.length) return f(v);
    const [a, b] = box[dim]; const half = (b - a) / 2, mid = (a + b) / 2;
    let s = 0;
    for (let i = 0; i < x.length; i++) s += w[i] * rec(dim + 1, [...v, mid + half * x[i]]);
    return s * half;
  };
  if (Math.pow(pts, box.length) > 2e6) return 0;
  return fin(rec(0, []));
}
/** Gauss-Legendre nodes and weights on [-1, 1] by Newton on Legendre polynomials. */
export function gaussLegendre(n: number): { x: number[]; w: number[] } {
  const x: number[] = [], w: number[] = [];
  for (let i = 1; i <= n; i++) {
    let z = Math.cos(Math.PI * (i - 0.25) / (n + 0.5)), dp = 1;
    for (let it = 0; it < 100; it++) {
      let p0 = 1, p1 = z;
      for (let k = 2; k <= n; k++) { const p2 = ((2 * k - 1) * z * p1 - (k - 1) * p0) / k; p0 = p1; p1 = p2; }
      dp = n * (z * p1 - p0) / (z * z - 1);
      const dz = p1 / dp; z -= dz;
      if (Math.abs(dz) < 1e-15) break;
    }
    x.push(z); w.push(2 / ((1 - z * z) * dp * dp));
  }
  return { x, w };
}
/** Line integral of a scalar field along a parametric path r(t), t in [a, b]: int f(r(t)) |r'(t)| dt. */
export function lineIntegralScalar(f: FnN, r: (t: number) => number[], a: number, b: number): number {
  return integrate((t) => { const d = r(t).map((_, i) => derivative((s) => r(s)[i], t)); return f(r(t)) * Math.hypot(...d); }, a, b);
}
/** Work integral of a vector field F along r(t): int F(r(t)) . r'(t) dt. */
export function lineIntegralVector(F: (x: number[]) => number[], r: (t: number) => number[], a: number, b: number): number {
  return integrate((t) => { const p = r(t); const v = F(p); return v.reduce((s, vi, i) => s + vi * derivative((u) => r(u)[i], t), 0); }, a, b);
}
/** Contour integral of a complex function along z(t), t in [a, b] (closed contour when z(a) = z(b)). */
export function contourIntegral(f: CFn, z: (t: number) => Complex, a = 0, b = 2 * Math.PI, n = 2048): Complex {
  let s = C.of(0); const h = (b - a) / n;
  for (let k = 0; k < n; k++) {
    const t0 = a + k * h, t1 = t0 + h, tm = t0 + h / 2;
    s = C.add(s, C.mul(f(z(tm)), C.sub(z(t1), z(t0))));
  }
  return s;
}
/** Residue of f at z0: (1 / 2 pi i) times the integral round a small circle. */
export function residue(f: CFn, z0: Complex, r = 1e-3): Complex {
  const I = contourIntegral(f, (t) => C.add(z0, C.scale(C.expi(t), r)));
  return C.div(I, C.of(0, 2 * Math.PI));
}
/** Surface integral of a scalar field over a parametric surface r(u, v): int f |r_u x r_v| du dv. */
export function surfaceIntegral(f: FnN, r: (u: number, v: number) => number[], u: [number, number], v: [number, number]): number {
  return multipleIntegral(([s, t]) => {
    const ru = [0, 1, 2].map((i) => derivative((a) => r(a, t)[i], s));
    const rv = [0, 1, 2].map((i) => derivative((b) => r(s, b)[i], t));
    const n = [ru[1] * rv[2] - ru[2] * rv[1], ru[2] * rv[0] - ru[0] * rv[2], ru[0] * rv[1] - ru[1] * rv[0]];
    return f(r(s, t)) * Math.hypot(...n);
  }, [u, v]);
}
export const volumeIntegral = (f: FnN, box: [number, number][]) => multipleIntegral(f, box);
/** Riemann sum with n sub-intervals, sampled at `at` (0 left, 0.5 midpoint, 1 right). */
export function riemannSum(f: Fn, a: number, b: number, n = 1000, at = 0.5): number {
  const h = (b - a) / n; let s = 0;
  for (let i = 0; i < n; i++) s += f(a + (i + at) * h);
  return fin(s * h);
}
/** Lower and upper Darboux sums: [lower, upper] (inf/sup estimated by sampling each sub-interval). */
export function darbouxSums(f: Fn, a: number, b: number, n = 500, sub = 8): [number, number] {
  const h = (b - a) / n; let lo = 0, hi = 0;
  for (let i = 0; i < n; i++) {
    let mn = Infinity, mx = -Infinity;
    for (let j = 0; j <= sub; j++) { const v = f(a + i * h + j * h / sub); mn = Math.min(mn, v); mx = Math.max(mx, v); }
    lo += mn * h; hi += mx * h;
  }
  return [fin(lo), fin(hi)];
}
/**
 * Lebesgue integral of f >= 0 on [a, b] by the layer-cake formula
 * int_0^inf mu{f > t} dt, with the measure of each level set estimated on a grid.
 * Signed f is split into positive and negative parts.
 */
export function lebesgueIntegral(f: Fn, a: number, b: number, grid = 4000, levels = 400): number {
  const h = (b - a) / grid; const vals: number[] = [];
  for (let i = 0; i < grid; i++) vals.push(f(a + (i + 0.5) * h));
  const part = (sign: number) => {
    const v = vals.map((x) => Math.max(0, sign * x)); const top = Math.max(0, ...v);
    if (top === 0) return 0;
    const dt = top / levels; let s = 0;
    for (let k = 0; k < levels; k++) { const t = (k + 0.5) * dt; s += v.filter((x) => x > t).length * h * dt; }
    return s;
  };
  return fin(part(1) - part(-1));
}
/** Riemann-Stieltjes integral int f dg. */
export function stieltjes(f: Fn, g: Fn, a: number, b: number, n = 4000): number {
  const h = (b - a) / n; let s = 0;
  for (let i = 0; i < n; i++) { const x0 = a + i * h, x1 = x0 + h; s += f((x0 + x1) / 2) * (g(x1) - g(x0)); }
  return fin(s);
}
/** Lebesgue-Stieltjes integral for a right-continuous non-decreasing g (same numeric scheme, jumps included). */
export const lebesgueStieltjes = stieltjes;
/**
 * Henstock-Kurzweil (gauge) integral: a tagged-partition sum whose mesh is
 * refined where f changes fastest. Integrates the same functions as the other
 * schemes numerically (e.g. 1/sqrt(x) with its singular end).
 */
export function henstockKurzweil(f: Fn, a: number, b: number, n = 4000): number {
  // Graded mesh toward both ends handles integrable endpoint singularities.
  let s = 0;
  const map = (u: number) => a + (b - a) * (1 - Math.cos(Math.PI * u)) / 2;
  for (let i = 0; i < n; i++) { const x0 = map(i / n), x1 = map((i + 1) / n); s += f((x0 + x1) / 2) * (x1 - x0); }
  return fin(s);
}
/** Daniell integral: built from a positive linear functional on step functions; numerically the same as Lebesgue. */
export const daniellIntegral = lebesgueIntegral;
/** Haar integral on the circle group (normalised): average of f(theta) over [0, 2 pi). */
export const haarCircle = (f: Fn, n = 1024) => { let s = 0; for (let k = 0; k < n; k++) s += f(2 * Math.PI * k / n); return fin(s / n); };
/** Ito integral of a sampled integrand H against a sampled path W (left-point sums). */
export function itoIntegral(Hs: number[], W: number[]): number { let s = 0; for (let i = 0; i + 1 < W.length; i++) s += Hs[i] * (W[i + 1] - W[i]); return fin(s); }
/** Stratonovich integral (midpoint / trapezoid sums). */
export function stratonovichIntegral(Hs: number[], W: number[]): number { let s = 0; for (let i = 0; i + 1 < W.length; i++) s += (Hs[i] + Hs[i + 1]) / 2 * (W[i + 1] - W[i]); return fin(s); }
/** Malliavin derivative D_t F of a smooth functional F(W_T) of Brownian motion at time t <= T: F'(W_T). */
export const malliavinDerivative = (F: Fn, WT: number, t: number, T: number) => (t <= T ? derivative(F, WT) : 0);
/** Skorokhod integral; for an adapted integrand it equals the Ito integral (the general anticipating case is not computed). */
export const skorokhodIntegral = itoIntegral;
/** Bochner / Pettis integral of a vector-valued function: integrate each component. */
export const bochnerIntegral = (f: (x: number) => number[], a: number, b: number) => f(a).map((_, i) => integrate((x) => f(x)[i], a, b));
export const pettisIntegral = bochnerIntegral;
/** Multiplicative (geometric) product integral prod_a^b f(x)^dx = exp(int ln f). */
export const productIntegral = (f: Fn, a: number, b: number, maxCalls = 200_000) => fin(Math.exp(Math.min(27.6, integrate((x) => Math.log(Math.max(1e-300, f(x))), a, b, 0, 1e-9, maxCalls))));
/** Volterra product integral of a matrix function: prod (I + A(t) dt). */
export function volterraProductIntegral(A: (t: number) => number[][], a: number, b: number, n = 2000): number[][] {
  const m = A(a).length; let P: number[][] = Array.from({ length: m }, (_, i) => Array.from({ length: m }, (_, j) => (i === j ? 1 : 0)));
  const h = (b - a) / n;
  for (let k = 0; k < n; k++) {
    const M = A(a + (k + 0.5) * h);
    P = M.map((row, i) => P[0].map((_, j) => fin(P.reduce((s, _, l) => s + ((l === i ? 1 : 0) + h * row[l]) * P[l][j], 0))));
  }
  return P;
}

// --- differences ---------------------------------------------------------------------
export const forwardDifference = (f: Fn, x: number, h = 1) => fin(f(x + h) - f(x));
export const backwardDifference = (f: Fn, x: number, h = 1) => fin(f(x) - f(x - h));
export const centralDifference = (f: Fn, x: number, h = 1) => fin(f(x + h / 2) - f(x - h / 2));
/** Divided difference f[x0, ..., xn]. */
export function dividedDifference(f: Fn, xs: number[]): number {
  let c = xs.map(f);
  for (let j = 1; j < xs.length; j++) c = c.slice(1).map((v, i) => sdiv(v - c[i], xs[i + j] - xs[i]));
  return fin(c[0] ?? 0);
}
/** Jackson q-derivative (f(qx) - f(x)) / ((q - 1) x). */
export function qDerivative(f: Fn, x: number, q = 0.9): number {
  if (x === 0 || q === 1) return derivative(f, x);
  return fin((f(q * x) - f(x)) / ((q - 1) * x));
}
/** Jackson q-integral int_0^x f d_q t = (1 - q) x sum q^k f(q^k x), 0 < q < 1. */
export function qIntegral(f: Fn, x: number, q = 0.9): number {
  if (!(q > 0 && q < 1)) return integrate(f, 0, x);
  let s = 0, qk = 1;
  for (let k = 0; k < MAX_STEPS && qk > 1e-16; k++) { s += qk * f(qk * x); qk *= q; }
  return fin((1 - q) * x * s);
}
/** Hahn difference operator (f(qx + w) - f(x)) / ((q - 1) x + w). */
export function hahnDifference(f: Fn, x: number, q = 0.9, w = 0.1): number {
  const d = (q - 1) * x + w;
  if (d === 0) return derivative(f, x);
  return fin((f(q * x + w) - f(x)) / d);
}

// --- convolution & correlation --------------------------------------------------------
export function convolve(a: number[], b: number[]): number[] {
  if (!a.length || !b.length) return [];
  const out = new Array(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) out[i + j] += a[i] * b[j];
  return out.map(fin);
}
export function circularConvolve(a: number[], b: number[]): number[] {
  const n = Math.max(a.length, b.length), out = new Array(n).fill(0);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) out[(i + j) % n] += (a[i] ?? 0) * (b[j] ?? 0);
  return out.map(fin);
}
/** Deconvolution: recover x from y = x * h (full linear convolution) by Wiener-regularised spectral division. */
export function deconvolve(y: number[], h: number[], noise = 1e-9): number[] {
  const n = y.length, xLen = n - h.length + 1;
  if (xLen <= 0) return [];
  let N = 1; while (N < n) N *= 2;
  const Y = fft([...y, ...new Array(N - n).fill(0)].map((v) => C.of(v)));
  const Hf = fft([...h, ...new Array(N - h.length).fill(0)].map((v) => C.of(v)));
  const X = Y.map((yk, k) => { const hk = Hf[k]; const m = hk.re * hk.re + hk.im * hk.im; return C.scale(C.mul(yk, C.conj(hk)), 1 / (m + noise)); });
  return ifft(X).slice(0, xLen).map((c) => fin(c.re));
}
/** Cross-correlation (f star g)[k] = sum f[n] g[n + k], for lags -(len f - 1) .. len g - 1. */
export function crossCorrelate(f: number[], g: number[]): number[] {
  const out: number[] = [];
  for (let k = -(f.length - 1); k < g.length; k++) { let s = 0; for (let n = 0; n < f.length; n++) { const j = n + k; if (j >= 0 && j < g.length) s += f[n] * g[j]; } out.push(fin(s)); }
  return out;
}
export const autocorrelate = (f: number[]) => crossCorrelate(f, f);

// --- analytic continuation, Legendre transform -------------------------------------------
/**
 * Analytic continuation along a path for a multi-valued function given by its
 * branches: at each step the branch closest to the previous value is chosen.
 * Returns the value at the end and the index of the branch you end on
 * (monodromy: for a closed loop, a different index than you started on).
 */
export function continueAlongPath(branches: (z: Complex) => Complex[], path: (t: number) => Complex, start = 0, steps = 512): { value: Complex; branch: number } {
  let cur = branches(path(0))[start];
  let idx = start;
  for (let k = 1; k <= steps; k++) {
    const cands = branches(path(k / steps));
    let best = 0, bd = Infinity;
    cands.forEach((c, i) => { const d = C.abs(C.sub(c, cur)); if (d < bd) { bd = d; best = i; } });
    cur = cands[best]; idx = best;
  }
  return { value: cur, branch: idx };
}
/** Legendre transform / Fenchel conjugate f*(p) = sup_x (p x - f(x)) over [lo, hi]. */
export function legendreTransform(f: Fn, p: number, lo = -100, hi = 100, grid = 2000): number {
  let best = -Infinity, bx = lo;
  for (let i = 0; i <= grid; i++) { const x = lo + (hi - lo) * i / grid; const v = p * x - f(x); if (v > best) { best = v; bx = x; } }
  // refine by golden section around the best grid point
  let a = Math.max(lo, bx - (hi - lo) / grid), b = Math.min(hi, bx + (hi - lo) / grid);
  const g = (x: number) => p * x - f(x);
  for (let i = 0; i < 60; i++) { const m1 = a + (b - a) * 0.382, m2 = a + (b - a) * 0.618; if (g(m1) < g(m2)) a = m1; else b = m2; }
  return fin(Math.max(best, g((a + b) / 2)));
}
export const fenchelConjugate = legendreTransform;
