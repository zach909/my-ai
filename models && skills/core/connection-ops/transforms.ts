/**
 * Integral transforms and operational calculus (list 1, section 8).
 *
 * Discrete transforms are exact (up to floating point); continuous ones
 * (Fourier, Laplace, fractional Fourier, linear canonical) are numerical
 * quadratures of the defining integral and say so.
 */
import { fin, C, type Complex, powmod } from './safe.js';

const isPow2 = (n: number) => n > 0 && (n & (n - 1)) === 0;

/** Direct DFT, X_k = sum x_n e^(-2 pi i k n / N). */
export function dft(x: Complex[]): Complex[] {
  const N = x.length;
  return Array.from({ length: N }, (_, k) => {
    let s = C.of(0);
    for (let n = 0; n < N; n++) s = C.add(s, C.mul(x[n], C.expi(-2 * Math.PI * k * n / N)));
    return s;
  });
}
export function idft(X: Complex[]): Complex[] {
  const N = X.length;
  return dft(X.map(C.conj)).map((c) => C.scale(C.conj(c), 1 / N));
}
/** FFT: iterative radix-2 for powers of two, Bluestein's chirp-z for any other length. */
export function fft(x: Complex[]): Complex[] {
  const N = x.length;
  if (N <= 1) return x.slice();
  if (isPow2(N)) return radix2(x, false);
  return bluestein(x);
}
export function ifft(X: Complex[]): Complex[] {
  const N = X.length;
  return fft(X.map(C.conj)).map((c) => C.scale(C.conj(c), 1 / N));
}
function radix2(input: Complex[], inverse: boolean): Complex[] {
  const N = input.length;
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N; i++) { const j = bitrev(i, N); re[j] = input[i].re; im[j] = input[i].im; }
  for (let len = 2; len <= N; len <<= 1) {
    const ang = (inverse ? 2 : -2) * Math.PI / len;
    for (let i = 0; i < N; i += len) for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(ang * k), wi = Math.sin(ang * k);
      const a = i + k, b = a + len / 2;
      const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
    }
  }
  return Array.from({ length: N }, (_, i) => C.of(re[i], im[i]));
}
function bitrev(i: number, N: number): number { let r = 0; for (let b = 1; b < N; b <<= 1) { r = (r << 1) | (i & 1); i >>= 1; } return r; }
function bluestein(x: Complex[]): Complex[] {
  const N = x.length; let M = 1; while (M < 2 * N - 1) M <<= 1;
  const w = Array.from({ length: N }, (_, n) => C.expi(-Math.PI * ((n * n) % (2 * N)) / N));
  const a = new Array(M).fill(null).map(() => C.of(0)), b = new Array(M).fill(null).map(() => C.of(0));
  for (let n = 0; n < N; n++) a[n] = C.mul(x[n], w[n]);
  b[0] = C.conj(w[0]);
  for (let n = 1; n < N; n++) { b[n] = C.conj(w[n]); b[M - n] = C.conj(w[n]); }
  const A = radix2(a, false), B = radix2(b, false);
  const conv = radix2(A.map((v, i) => C.mul(v, B[i])), true).map((c) => C.scale(c, 1 / M));
  return Array.from({ length: N }, (_, k) => C.mul(conv[k], w[k]));
}
/** Real-input convenience: magnitude spectrum. */
export const spectrum = (x: number[]) => fft(x.map((v) => C.of(v))).map(C.abs);

/** Number theoretic transform mod 998244353 (primitive root 3); length must be a power of two dividing 2^23. */
export const NTT_MOD = 998244353;
export function ntt(a: number[], inverse = false, mod = NTT_MOD, root = 3): number[] {
  const N = a.length;
  if (!isPow2(N)) throw new RangeError('ntt: length must be a power of two');
  const x = new Array(N);
  for (let i = 0; i < N; i++) x[bitrev(i, N)] = ((Math.round(a[i]) % mod) + mod) % mod;
  for (let len = 2; len <= N; len <<= 1) {
    let w = powmod(root, (mod - 1) / len, mod);
    if (inverse) w = powmod(w, mod - 2, mod);
    for (let i = 0; i < N; i += len) {
      let wk = 1;
      for (let k = 0; k < len / 2; k++) {
        const u = x[i + k], v = Number((BigInt(x[i + k + len / 2]) * BigInt(wk)) % BigInt(mod));
        x[i + k] = (u + v) % mod; x[i + k + len / 2] = (u - v + mod) % mod;
        wk = Number((BigInt(wk) * BigInt(w)) % BigInt(mod));
      }
    }
  }
  if (inverse) { const inv = powmod(N, mod - 2, mod); for (let i = 0; i < N; i++) x[i] = Number((BigInt(x[i]) * BigInt(inv)) % BigInt(mod)); }
  return x;
}
/** DTFT of a finite sequence at angular frequency omega. */
export function dtft(x: number[], omega: number): Complex {
  let s = C.of(0);
  x.forEach((v, n) => { s = C.add(s, C.scale(C.expi(-omega * n), v)); });
  return s;
}
/** STFT with a Hann window: frames of `win` samples every `hop`. Returns one spectrum (complex) per frame. */
export function stft(x: number[], win = 64, hop = 16): Complex[][] {
  const frames: Complex[][] = [];
  const w = Array.from({ length: win }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / win));
  for (let s = 0; s + win <= x.length; s += hop) frames.push(fft(w.map((wi, i) => C.of(wi * x[s + i]))));
  return frames;
}
/**
 * Continuous Fourier transform F(xi) = int f(t) e^(-2 pi i xi t) dt over
 * [-L, L] (trapezoid, n points). Inverse uses +i.
 */
export function fourierTransform(f: (t: number) => number, xi: number, L = 20, n = 4000, inverse = false): Complex {
  const h = 2 * L / n; let s = C.of(0);
  for (let k = 0; k <= n; k++) {
    const t = -L + k * h; const wgt = k === 0 || k === n ? 0.5 : 1;
    s = C.add(s, C.scale(C.expi((inverse ? 2 : -2) * Math.PI * xi * t), wgt * f(t)));
  }
  return C.scale(s, h);
}
export const inverseFourierTransform = (F: (x: number) => number, t: number, L = 20, n = 4000) => fourierTransform(F, t, L, n, true);
/**
 * Fractional Fourier transform of angle a * pi / 2 on a sampled signal, by
 * direct quadrature of the FrFT kernel on the grid (an approximation: it is
 * unitary only in the limit of fine sampling). a = 1 is the ordinary
 * (unitary, centred) Fourier transform, a = 0 the identity.
 */
export function frft(x: number[], a: number): Complex[] {
  const N = x.length; const alpha = a * Math.PI / 2;
  const s = Math.sin(alpha), c = Math.cos(alpha);
  if (Math.abs(s) < 1e-9) return (c > 0 ? x : x.slice().reverse()).map((v) => C.of(v));
  const dt = Math.sqrt(2 * Math.PI / N);
  const t = (i: number) => (i - (N - 1) / 2) * dt;
  const amp = C.sqrt(C.of(1, -c / s)); // sqrt(1 - i cot alpha)
  const cot = c / s, csc = 1 / s;
  return Array.from({ length: N }, (_, k) => {
    let acc = C.of(0);
    for (let n = 0; n < N; n++) {
      const ph = 0.5 * cot * (t(k) * t(k) + t(n) * t(n)) - csc * t(k) * t(n);
      acc = C.add(acc, C.scale(C.expi(ph), x[n]));
    }
    return C.scale(C.mul(amp, acc), dt / Math.sqrt(2 * Math.PI));
  });
}
/**
 * Linear canonical transform with matrix [[a, b], [c, d]] (ad - bc = 1, b != 0),
 * by direct quadrature like frft.
 */
export function lct(x: number[], a: number, b: number, c0: number, d: number): Complex[] {
  void c0;
  const N = x.length;
  if (Math.abs(b) < 1e-12) return x.map((v) => C.of(v));
  const dt = Math.sqrt(2 * Math.PI / N);
  const t = (i: number) => (i - (N - 1) / 2) * dt;
  const amp = C.sqrt(C.div(C.of(1), C.of(0, 2 * Math.PI * b)));
  return Array.from({ length: N }, (_, k) => {
    let acc = C.of(0);
    for (let n = 0; n < N; n++) acc = C.add(acc, C.scale(C.expi((a * t(n) * t(n) - 2 * t(n) * t(k) + d * t(k) * t(k)) / (2 * b)), x[n]));
    return C.scale(C.mul(amp, acc), dt);
  });
}

/**
 * Discrete cosine transforms, types I-VIII (unnormalised). Types I-IV use the
 * standard definitions; V-VIII are the odd-length (2N - 1 / 2N + 1 period)
 * variants of Martucci's family, written from their kernels without the
 * orthonormal scale factors.
 */
export function dct(x: number[], type = 2): number[] {
  const N = x.length;
  const out = new Array(N).fill(0);
  for (let k = 0; k < N; k++) {
    let s = 0;
    for (let n = 0; n < N; n++) {
      switch (type) {
        case 1: s += (N < 2 ? 1 : n === 0 ? 0.5 : n === N - 1 ? 0.5 * (k % 2 ? -1 : 1) : 0) * x[n] + (N >= 2 && n > 0 && n < N - 1 ? x[n] * Math.cos(Math.PI * n * k / (N - 1)) : 0); break;
        case 2: s += x[n] * Math.cos(Math.PI / N * (n + 0.5) * k); break;
        case 3: s += (n === 0 ? 0.5 : 1) * x[n] * Math.cos(Math.PI / N * n * (k + 0.5)); break;
        case 4: s += x[n] * Math.cos(Math.PI / N * (n + 0.5) * (k + 0.5)); break;
        case 5: s += (n === 0 ? 0.5 : 1) * x[n] * Math.cos(2 * Math.PI * n * k / (2 * N - 1)); break;
        case 6: s += (n === N - 1 ? 0.5 : 1) * x[n] * Math.cos(2 * Math.PI * (n + 0.5) * k / (2 * N - 1)); break;
        case 7: s += (n === 0 ? 0.5 : 1) * x[n] * Math.cos(2 * Math.PI * n * (k + 0.5) / (2 * N - 1)); break;
        case 8: s += x[n] * Math.cos(Math.PI * (n + 0.5) * (k + 0.5) / (N + 0.5)); break;
        default: s += x[n] * Math.cos(Math.PI / N * (n + 0.5) * k);
      }
    }
    out[k] = fin(s);
  }
  return out;
}
/** Discrete sine transforms, types I-VIII (unnormalised). */
export function dst(x: number[], type = 2): number[] {
  const N = x.length;
  const out = new Array(N).fill(0);
  for (let k = 0; k < N; k++) {
    let s = 0;
    for (let n = 0; n < N; n++) {
      switch (type) {
        case 1: s += x[n] * Math.sin(Math.PI * (n + 1) * (k + 1) / (N + 1)); break;
        case 2: s += x[n] * Math.sin(Math.PI / N * (n + 0.5) * (k + 1)); break;
        case 3: s += n === N - 1 ? 0.5 * (k % 2 ? -1 : 1) * x[n] : x[n] * Math.sin(Math.PI / N * (n + 1) * (k + 0.5)); break;
        case 4: s += x[n] * Math.sin(Math.PI / N * (n + 0.5) * (k + 0.5)); break;
        case 5: s += x[n] * Math.sin(2 * Math.PI * (n + 1) * (k + 1) / (2 * N + 1)); break;
        case 6: s += x[n] * Math.sin(2 * Math.PI * (n + 0.5) * (k + 1) / (2 * N + 1)); break;
        case 7: s += x[n] * Math.sin(2 * Math.PI * (n + 1) * (k + 0.5) / (2 * N + 1)); break;
        case 8: s += (n === N - 1 ? 0.5 : 1) * x[n] * Math.sin(Math.PI * (n + 0.5) * (k + 0.5) / (N - 0.5)); break;
        default: s += x[n] * Math.sin(Math.PI / N * (n + 0.5) * (k + 1));
      }
    }
    out[k] = fin(s);
  }
  return out;
}
/** Discrete Hartley transform H_k = sum x_n cas(2 pi n k / N), cas = cos + sin. Its own inverse up to 1/N. */
export function dht(x: number[]): number[] {
  const N = x.length;
  return Array.from({ length: N }, (_, k) => { let s = 0; for (let n = 0; n < N; n++) { const t = 2 * Math.PI * n * k / N; s += x[n] * (Math.cos(t) + Math.sin(t)); } return fin(s); });
}
/** Fast Walsh-Hadamard transform (natural order, unnormalised); length a power of two. */
export function wht(x: number[]): number[] {
  const a = x.slice(); const N = a.length;
  if (!isPow2(N)) throw new RangeError('wht: length must be a power of two');
  for (let len = 1; len < N; len <<= 1) for (let i = 0; i < N; i += len << 1) for (let j = i; j < i + len; j++) { const u = a[j], v = a[j + len]; a[j] = u + v; a[j + len] = u - v; }
  return a.map(fin);
}
/** Laplace transform F(s) = int_0^inf f(t) e^(-s t) dt (Gauss-Laguerre-style substitution + Simpson). Real s > 0. */
export function laplaceTransform(f: (t: number) => number, s: number, n = 4000): number {
  if (!(s > 0)) return 0;
  // t = -ln(u) / s maps [0, inf) to (0, 1]: F(s) = (1/s) int_0^1 f(-ln u / s) du.
  const h = 1 / n; let acc = 0;
  for (let i = 0; i < n; i++) { const u = (i + 0.5) * h; acc += f(-Math.log(u) / s); }
  return fin(acc * h / s);
}
/** Inverse Laplace transform f(t) from F(s) on the real axis (Gaver-Stehfest, N = 14). */
export function inverseLaplace(F: (s: number) => number, t: number, N = 14): number {
  if (!(t > 0)) return 0;
  const ln2t = Math.LN2 / t; const half = N / 2;
  const fact = (k: number) => { let r = 1; for (let i = 2; i <= k; i++) r *= i; return r; };
  let s = 0;
  for (let k = 1; k <= N; k++) {
    let v = 0;
    for (let j = Math.floor((k + 1) / 2); j <= Math.min(k, half); j++) v += Math.pow(j, half) * fact(2 * j) / (fact(half - j) * fact(j) * fact(j - 1) * fact(k - j) * fact(2 * j - k));
    v *= (k + half) % 2 ? -1 : 1;
    s += v * F(k * ln2t);
  }
  return fin(s * ln2t);
}
