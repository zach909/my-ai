/**
 * Filter-bank common spatial patterns (FBCSP) for the brain-chat decoder, written here with plain JavaScript.
 *
 * Why: the first decoder (log band power per channel + softmax) scored 56.6% within each person and 50.1% (chance)
 * across people on PhysioNet's left/right imagery. Imagined hand movement mostly changes HOW STRONGLY a few mixtures of
 * channels oscillate, so the usual recipe is: band-pass the window into a few bands, learn per band a handful of
 * channel mixtures whose power differs most between the two imagined movements (CSP), and read their log power.
 *
 * Everything here works on per-trial covariance matrices (channels x channels, one per band), so a trial is filtered
 * and squared once and every later step is small matrix work:
 *   bandpass()   zero-phase band-pass: two RBJ biquads forward, then backward, with mirrored padding
 *   covariances() one covariance per band for one window
 *   eigh()       eigenvalues/vectors of a symmetric matrix (cyclic Jacobi)
 *   align()      "Euclidean alignment": whiten each person's covariances by the mean of their own (unlabelled) trials,
 *                so different heads and caps line up; used for people the decoder never saw
 *   fitCSP()     per band, `pairs` filters from each end of the generalized eigenproblem (one-vs-rest for 3+ classes)
 *   fitLDA()     shrinkage linear discriminant on the CSP log-powers (closed form, so pooling 100 people is fast)
 */

// ---------------------------------------------------------------- filtering
export const FILTER_BANK = [[4, 8], [8, 12], [12, 16], [16, 20], [20, 24], [24, 28], [28, 32], [32, 40]];

function biquadBandpass(f0, q, rate) {
  const w = 2 * Math.PI * f0 / rate, alpha = Math.sin(w) / (2 * q), a0 = 1 + alpha;
  return { b0: alpha / a0, b1: 0, b2: -alpha / a0, a1: -2 * Math.cos(w) / a0, a2: (1 - alpha) / a0 };
}
function run(c, x) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i], y = c.b0 * v + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y;
  }
}
const designs = new Map();
/** Zero-phase band-pass of one channel window; returns a new Float64Array of the same length. */
export function bandpass(x, rate, [lo, hi]) {
  const key = `${rate}:${lo}:${hi}`;
  if (!designs.has(key)) { const f0 = Math.sqrt(lo * hi); designs.set(key, biquadBandpass(f0, f0 / (hi - lo), rate)); }
  const c = designs.get(key), n = x.length, pad = Math.min(n - 1, Math.round(rate * 0.5));
  const y = new Float64Array(n + 2 * pad);
  let mean = 0; for (let i = 0; i < n; i++) mean += x[i] / n;
  for (let i = 0; i < pad; i++) { y[i] = 2 * x[0] - x[pad - i] - mean; y[n + pad + i] = 2 * x[n - 1] - x[n - 2 - i] - mean; }
  for (let i = 0; i < n; i++) y[pad + i] = x[i] - mean;
  run(c, y); run(c, y); y.reverse(); run(c, y); run(c, y); y.reverse();
  return y.subarray(pad, pad + n);
}

/** One covariance (Float64Array, ch*ch, divided by its trace) per band for one window `win[c]`. */
export function covariances(win, rate, bands = FILTER_BANK) {
  const C = win.length, n = win[0].length, out = [];
  for (const band of bands) {
    const f = win.map((x) => bandpass(x, rate, band)), S = new Float64Array(C * C);
    for (let i = 0; i < C; i++) for (let j = i; j < C; j++) { const a = f[i], b = f[j]; let s = 0; for (let t = 0; t < n; t++) s += a[t] * b[t]; S[i * C + j] = S[j * C + i] = s / n; }
    let tr = 0; for (let i = 0; i < C; i++) tr += S[i * C + i];
    for (let k = 0; k < S.length; k++) S[k] /= tr || 1;
    out.push(S);
  }
  return out;
}

// ---------------------------------------------------------------- linear algebra
/** Symmetric eigen-decomposition by cyclic Jacobi. Returns { values, vectors } with vectors[k] the k-th eigenvector. */
export function eigh(A, n) {
  const a = Float64Array.from(A), v = new Float64Array(n * n);
  for (let i = 0; i < n; i++) v[i * n + i] = 1;
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i * n + j] ** 2;
    if (off < 1e-22) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      const apq = a[p * n + q]; if (Math.abs(apq) < 1e-300) continue;
      const theta = (a[q * n + q] - a[p * n + p]) / (2 * apq);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const akp = a[k * n + p], akq = a[k * n + q]; a[k * n + p] = c * akp - s * akq; a[k * n + q] = s * akp + c * akq; }
      for (let k = 0; k < n; k++) { const apk = a[p * n + k], aqk = a[q * n + k]; a[p * n + k] = c * apk - s * aqk; a[q * n + k] = s * apk + c * aqk; }
      for (let k = 0; k < n; k++) { const vkp = v[k * n + p], vkq = v[k * n + q]; v[k * n + p] = c * vkp - s * vkq; v[k * n + q] = s * vkp + c * vkq; }
    }
  }
  const values = Array.from({ length: n }, (_, i) => a[i * n + i]);
  const vectors = values.map((_, k) => Float64Array.from({ length: n }, (_, i) => v[i * n + k]));
  return { values, vectors };
}
/** M^p for a symmetric positive matrix (p = -0.5 for whitening). */
export function powm(M, n, p) {
  const { values, vectors } = eigh(M, n), out = new Float64Array(n * n);
  for (let k = 0; k < n; k++) { const l = Math.max(values[k], 1e-10) ** p, u = vectors[k]; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) out[i * n + j] += l * u[i] * u[j]; }
  return out;
}
function mul(A, B, n) { const o = new Float64Array(n * n); for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) { const a = A[i * n + k]; if (a) for (let j = 0; j < n; j++) o[i * n + j] += a * B[k * n + j]; } return o; }
const mean = (Ms, n) => { const o = new Float64Array(n * n); for (const M of Ms) for (let k = 0; k < o.length; k++) o[k] += M[k] / Ms.length; return o; };
const shrink = (M, n, g) => { const o = Float64Array.from(M); let tr = 0; for (let i = 0; i < n; i++) tr += M[i * n + i]; for (let k = 0; k < o.length; k++) o[k] *= 1 - g; for (let i = 0; i < n; i++) o[i * n + i] += g * tr / n; return o; };

/** Euclidean alignment: the matrices R^-1/2 (one per band) from a person's own trials (labels not needed). */
export function alignment(trials, n) {
  return trials[0].covs.map((_, b) => powm(shrink(mean(trials.map((t) => t.covs[b]), n), n, 0.01), n, -0.5));
}
/** Apply alignment matrices to trials' covariances, returning new trials. */
export function applyAlignment(trials, R, n) {
  return trials.map((t) => ({ ...t, covs: t.covs.map((S, b) => mul(mul(R[b], S, n), R[b], n)) }));
}

// ---------------------------------------------------------------- CSP + LDA
/** Per band, `pairs` filters from each end (two classes) or `pairs` per class one-vs-rest. */
export function fitCSP(trials, classes, n, { pairs = 3, gamma = 0.05 } = {}) {
  const bands = trials[0].covs.length, filters = [];
  for (let b = 0; b < bands; b++) {
    const byClass = Array.from({ length: classes }, (_, c) => shrink(mean(trials.filter((t) => t.y === c).map((t) => t.covs[b]), n), n, gamma));
    const targets = classes === 2 ? [0] : byClass.map((_, c) => c), band = [];
    for (const c of targets) {
      const A = byClass[c], Bm = classes === 2 ? byClass[1] : mean(byClass.filter((_, k) => k !== c), n);
      const P = powm(A.map((v, k) => v + Bm[k]), n, -0.5), { values, vectors } = eigh(mul(mul(P, A, n), P, n), n);
      const order = values.map((v, i) => [v, i]).sort((x, y) => y[0] - x[0]).map((x) => x[1]);
      const pick = classes === 2 ? [...order.slice(0, pairs), ...order.slice(-pairs)] : order.slice(0, pairs);
      for (const k of pick) { const w = new Float64Array(n); for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < n; j++) s += P[j * n + i] * vectors[k][j]; w[i] = s; } band.push([...w]); }
    }
    filters.push(band);
  }
  return filters;
}
/** Log power of each CSP filter in each band, normalised within the band. */
export function cspFeatures(covs, filters, n) {
  const f = [];
  covs.forEach((S, b) => {
    const p = filters[b].map((w) => { let s = 0; for (let i = 0; i < n; i++) { let r = 0; for (let j = 0; j < n; j++) r += S[i * n + j] * w[j]; s += w[i] * r; } return Math.max(s, 1e-12); });
    const t = p.reduce((a, v) => a + v, 0);
    for (const v of p) f.push(Math.log(v / t));
  });
  return f;
}

/** Multi-class shrinkage LDA, closed form. */
export function fitLDA(X, y, classes, { gamma = 0.1 } = {}) {
  const D = X[0].length, mu = Array.from({ length: classes }, () => new Float64Array(D)), cnt = new Array(classes).fill(0);
  X.forEach((x, i) => { cnt[y[i]]++; for (let j = 0; j < D; j++) mu[y[i]][j] += x[j]; });
  mu.forEach((m, c) => { for (let j = 0; j < D; j++) m[j] /= cnt[c] || 1; });
  const S = new Float64Array(D * D);
  X.forEach((x, i) => { const m = mu[y[i]]; for (let a = 0; a < D; a++) { const da = x[a] - m[a]; for (let b = 0; b < D; b++) S[a * D + b] += da * (x[b] - m[b]) / X.length; } });
  const Si = powm(shrink(S, D, gamma), D, -1);
  const W = mu.map((m) => { const w = new Array(D).fill(0); for (let a = 0; a < D; a++) for (let b = 0; b < D; b++) w[a] += Si[a * D + b] * m[b]; return w; });
  const prior = cnt.map((c) => Math.log((c + 1) / (X.length + classes)));
  const b = W.map((w, c) => -0.5 * w.reduce((s, v, j) => s + v * mu[c][j], 0) + prior[c]);
  return { kind: 'lda', C: classes, D, W, b };
}
export function readLDA(m, x) {
  const s = m.W.map((w, c) => w.reduce((a, v, j) => a + v * x[j], m.b[c])), mx = Math.max(...s);
  const e = s.map((v) => Math.exp(v - mx)), t = e.reduce((a, v) => a + v, 0);
  return e.map((v) => v / t);
}
