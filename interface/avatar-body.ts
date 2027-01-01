/**
 * The AI's body: a man or a woman, head to shoes, that moves (owner, 2027-01-01: "No face ai is default make male and
 * female full body movement", "Controlable by the ai"). Nothing is shown until the person picks one on /avatar.
 *
 * Everything is made here, in code: no model file, no picture, no library. Each person is sculpted from rounded shapes
 * ("how far is this point from the skin"), turned into triangles once in the page (about a second, in slices of a few
 * thousandths so nothing stalls), hung on a skeleton of 17 bones, and drawn with WebGL. Both are made up.
 *
 * The page side is a script of its own at /avatar-body.js, loaded only once a body is chosen:
 *   ncBody(kind, opts)   an element with the body in it, or null where there is no WebGL
 *     .ncMood(name, ms)  idle, listening, thinking, speaking, happy, sorry
 *     .ncPlay(steps)     moves and poses one after another (body-control.ts makes the lists)
 *     .ncOpen(0..1)      the mouth;  .ncLook(x, y)  the eyes and head;  .ncTurn, .ncZoom  the view;  .ncStop  the end
 *   ncBody.follow(el, kind)   lets the AI move it
 */
export const AVATAR_BODY_JS = String.raw`(function () {
'use strict';
/* ---- Solid shapes: how far a point is from each (negative inside), and how they melt together ---- */
function smin(a, b, k) { var h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }
function smax(a, b, k) { return -smin(-a, -b, k); }
function ell(x, y, z, a, b, c) {
  var X = x / a, Y = y / b, Z = z / c, k0 = Math.sqrt(X * X + Y * Y + Z * Z); X /= a; Y /= b; Z /= c;
  var k1 = Math.sqrt(X * X + Y * Y + Z * Z); return k1 < 1e-9 ? -Math.min(a, b, c) : k0 * (k0 - 1) / k1;
}
function cap(x, y, z, a, b, ra, rb) {
  var px = x - a[0], py = y - a[1], pz = z - a[2], bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  var h = (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz); h = h < 0 ? 0 : h > 1 ? 1 : h;
  px -= bx * h; py -= by * h; pz -= bz * h; return Math.sqrt(px * px + py * py + pz * pz) - (ra + (rb - ra) * h);
}
function len(x, y, z) { return Math.sqrt(x * x + y * y + z * z); }
function step01(a, b, v) { v = (v - a) / (b - a); v = v < 0 ? 0 : v > 1 ? 1 : v; return v * v * (3 - 2 * v); }

/* ---- The two people. Lengths in metres, feet on y = 0, facing +z; the head is in its own units (HS metres each) ---- */
var HS = 0.126, HY = 1.63, HZ = 0.012, LEAN = 0.66, AX = Math.sin(LEAN), AY = -Math.cos(LEAN);
var PEOPLE = {
  male: {
    tall: 1, chest: [0.168, 0.175, 0.114], bust: [0.078, 1.305, 0.055, 0.085, 0.062, 0.055], shoulder: 0.172, clav: [0.050, 0.046],
    waist: [0.146, 0.17, 0.102], hips: [0.156, 0.115, 0.110], neck: 0.056, arm: [0.049, 0.042, 0.041, 0.027], S: 0.186,
    leg: [0.084, 0.057, 0.050, 0.036], hipX: 0.088, hand: 1, sleeve: 0.165, hem: 0.90, collar: 0.082, loose: 0.018, cuff: 0.055,
    jaw: [0.41, 0.14], chin: 0.125, brow: 0.055, nose: 0.92, lip: 0.95, eye: 0.84,
    skin: [0.390, 0.222, 0.148], lips: [0.235, 0.090, 0.080], hair: [0.019, 0.015, 0.012], shirt: [0.060, 0.060, 0.062], pants: [0.020, 0.020, 0.022], lash: 0
  },
  female: {
    tall: 0.945, chest: [0.140, 0.165, 0.098], bust: [0.060, 1.262, 0.052, 0.064, 0.064, 0.054], shoulder: 0.148, clav: [0.038, 0.034],
    waist: [0.116, 0.17, 0.088], hips: [0.158, 0.125, 0.110], neck: 0.043, arm: [0.037, 0.032, 0.031, 0.020], S: 0.158,
    leg: [0.084, 0.050, 0.045, 0.030], hipX: 0.084, hand: 0.88, sleeve: 0.095, hem: 0.900, collar: 0.100, loose: 0.007, cuff: 0.044,
    jaw: [0.34, 0.11], chin: 0.088, brow: 0.030, nose: 0.76, lip: 1.22, eye: 1.0,
    skin: [0.440, 0.262, 0.185], lips: [0.300, 0.075, 0.080], hair: [0.050, 0.022, 0.012], shirt: [0.300, 0.300, 0.305], pants: [0.026, 0.028, 0.030], lash: 1
  }
};
function joints(P) {
  var s = [P.S, 1.376, -0.012], e = [s[0] + AX * 0.285, s[1] + AY * 0.285, -0.012], w = [e[0] + AX * 0.25, e[1] + AY * 0.25, -0.004];
  return { S: s, E: e, W: w, H: [P.hipX, 0.90, 0], K: [P.hipX + 0.014, 0.495, 0.004], A: [P.hipX + 0.02, 0.085, -0.012] };
}

/* ---- The sculpting. Every function takes a point and gives a distance ---- */
function sculpt(kind) {
  var P = PEOPLE[kind], J = joints(P), woman = kind === 'female';
  function torso(x, y, z) {
    var q = Math.abs(x);
    var d = ell(x, y - 1.27, z + 0.005, P.chest[0], P.chest[1], P.chest[2]);
    d = smin(d, ell(x, y - 1.08, z, P.waist[0], P.waist[1], P.waist[2]), 0.09);
    d = smin(d, ell(x, y - 0.935, z + 0.004, P.hips[0], P.hips[1], P.hips[2]), 0.09);
    d = smin(d, ell(q - 0.068, y - 0.895, z + 0.055, 0.082, 0.085, 0.075), 0.05);
    d = smin(d, ell(q - P.bust[0], y - P.bust[1], z - P.bust[2], P.bust[3], P.bust[4], P.bust[5]), woman ? 0.035 : 0.06);
    d = smin(d, cap(q, y, z, [0.03, 1.412, -0.020], [P.shoulder, 1.380, -0.014], P.clav[0], P.clav[1]), 0.06);
    return d;
  }
  function neck(x, y, z) { return smin(cap(x, y, z, [0, 1.40, -0.028], [0, 1.57, -0.006], P.neck * 1.06, P.neck), cap(Math.abs(x), y, z, [0.018, 1.475, -0.040], [P.shoulder * 0.85, 1.398, -0.025], P.neck * 0.66, P.clav[0] * 0.72), 0.05); }
  function arm(x, y, z) {
    var q = Math.abs(x), d = cap(q, y, z, J.S, J.E, P.arm[0], P.arm[1]);
    var m = [J.E[0] + AX * 0.07, J.E[1] + AY * 0.07, J.E[2]];
    d = smin(d, cap(q, y, z, J.E, m, P.arm[1] * 0.95, P.arm[2]), 0.02);
    return smin(d, cap(q, y, z, m, J.W, P.arm[2], P.arm[3]), 0.03);
  }
  function leg(x, y, z, more) {
    var q = Math.abs(x), L = P.leg, d = cap(q, y, z, J.H, J.K, L[0], L[1]);
    d = smin(d, cap(q, y, z, J.K, J.A, L[2], L[3]), 0.03);
    d = smin(d, ell(q - J.K[0] - 0.003, y - 0.36, z + 0.020, L[2] * 0.95, 0.115, L[2] * 0.98), 0.04);
    if (more) d = smin(d, cap(q, y, z, [J.K[0], 0.47, -0.002], [J.A[0], 0.05, 0.004], L[1] * 0.9, P.cuff), 0.03);
    return d;
  }
  function flesh(x, y, z) { return smin(smin(torso(x, y, z), neck(x, y, z), 0.05), arm(x, y, z), 0.045); }
  function shirt(x, y, z) {
    var q = Math.abs(x), t = (q - J.S[0]) * AX + (y - J.S[1]) * AY;
    var body = torso(x, y, z);
    if (y < 1.12) body = smin(body, leg(x, y, z), 0.045);
    if (!woman) body = smin(body, cap(x, y, z * 1.25, [0, 1.20, 0], [0, 0.92, 0.004], 0.132, 0.150), 0.05);
    var d = smin(smin(body, neck(x, y, z), 0.04), smax(arm(x, y, z) - P.loose * 0.45, t - P.sleeve, 0.010), 0.05) - 0.010 - 0.006 * step01(1.15, 0.9, y);
    d = smax(d, P.hem - y, 0.012);
    d = smax(d, y - 1.462 + 0.30 * z, 0.006);
    return smax(d, -ell(x, y - 1.485, z - 0.012, P.collar, woman ? 0.088 : 0.070, P.collar * 1.12), 0.008);
  }
  function pants(x, y, z) {
    var d = smin(torso(x, y, z), leg(x, y, z, true), 0.045) - 0.008;
    d = smax(d + 0.012 * step01(P.hem - 0.015, P.hem + 0.03, y), y - 0.985, 0.01); return smax(d, 0.060 - y, 0.010);
  }
  function shoe(x, y, z) {
    var q = Math.abs(x) - J.A[0], k = woman ? 0.90 : 1;
    var d = ell(q - 0.004, y - 0.030, z - 0.085 * k, 0.046 * k, 0.046, 0.088 * k);
    d = smin(d, ell(q, y - 0.038, z + 0.022, 0.037 * k, 0.058, 0.056), 0.05);
    d = smin(d, cap(q, y, z, [0, 0.05, -0.012], [0, 0.100, -0.012], 0.040 * k, 0.037 * k), 0.03);
    return smax(d, 0.002 - y, 0.012);
  }
  /* The hand, in the arm's own directions: u down the arm, v toward the thumb (+z), w out of the back of the hand. */
  function hand(x, y, z) {
    var q = Math.abs(x) - J.W[0], Y = y - J.W[1], k = P.hand;
    var u = (q * AX + Y * AY) / k, w = (q * -AY + Y * AX) / k, v = (z - J.W[2]) / k;
    var d = ell(u - 0.046, w, v + 0.001, 0.050, 0.0165, 0.041);
    d = smin(d, cap(u, w, v, [-0.03, 0, 0], [0.02, 0, 0], P.arm[3] / k, 0.020), 0.03);
    var F = [[0.029, 0.058], [0.0105, 0.066], [-0.0085, 0.061], [-0.0265, 0.046]];
    for (var i = 0; i < 4; i++) {
      var f = F[i], m = [0.080 + f[1] * 0.5, -0.006, f[0] * 1.08], e = [0.078 + f[1], -0.022, f[0] * 1.06];
      var g = Math.min(cap(u, w, v, [0.074, 0, f[0]], m, 0.0100, 0.0088), cap(u, w, v, m, e, 0.0088, 0.0072)); d = smin(d, g, 0.008);
    }
    d = smin(d, smin(cap(u, w, v, [0.014, -0.004, 0.022], [0.050, -0.010, 0.050], 0.015, 0.0115), cap(u, w, v, [0.050, -0.010, 0.050], [0.078, -0.016, 0.056], 0.0112, 0.0085), 0.006), 0.014);
    return d * k;
  }
  /* The head, in head units. */
  var ER = 0.160, EX = 0.265, EY = 0.03, EZ = 0.545, LM = 0.452, MW = 0.220;
  function head(x, y, z) {
    var q = Math.abs(x), n = P.nose, l = P.lip;
    var d = ell(x, y - 0.30, z + 0.14, 0.70, 0.76, 0.84);
    d = smin(d, ell(x, y + 0.16, z - 0.10, woman ? 0.49 : 0.535, 0.70, 0.60), 0.22);
    d = smin(d, cap(q, y, z, [P.jaw[0], -0.36, 0.02], [0, -0.735, 0.42], P.jaw[1], P.chin + 0.012), 0.24);
    d = smin(d, len(x, y + 0.745, z - 0.475) - P.chin, 0.16);
    d = smin(d, ell(q - 0.36, y + 0.15, z - 0.42, 0.17, 0.13, 0.17), 0.20);
    d = smin(d, cap(q, y, z, [0, 0.175, 0.640], [0.38, 0.20, 0.52], P.brow, P.brow * 0.9), 0.13);
    d = smin(d, ell(q - 0.22, y + 0.36, z - 0.33, 0.17, 0.21, 0.19), 0.22);
    d = smax(d, -ell(q - EX, y - EY, z - 0.77, 0.185, 0.115 * P.eye, 0.17), 0.13);
    d = smin(d, cap(x, y, z, [0, 0.13, 0.665], [0, -0.19, 0.665 + 0.18 * n], 0.040 * n, 0.062 * n), 0.10);
    d = smin(d, len(x, y + 0.215, z - 0.665 - 0.18 * n) - 0.070 * n, 0.05);
    d = smin(d, ell(q - 0.078 * n, y + 0.235, z - 0.765, 0.052 * n, 0.045 * n, 0.07), 0.045);
    d = smax(d, -ell(q - 0.042 * n, y + 0.292, z - 0.80, 0.024 * n, 0.028, 0.045), 0.025);
    d = smin(d, ell(x, y + 0.44, z - 0.50, 0.27, 0.20, 0.20), 0.16);
    /* The mouth is sculpted a little open; the jaw closes it (see the vertex shader). */
    var my = y - 0.56 * x * x, mz = z + 1.15 * x * x, cup = 0.012 * (1 - step01(0, 0.05, q));
    d = smin(d, ell(x, my + 0.418 + cup, mz - 0.690, MW, 0.044 * l, 0.066 * l), 0.05);
    d = smin(d, ell(x, my + 0.500, mz - 0.680, MW * 0.9, 0.056 * l, 0.072 * l), 0.05);
    d = smax(d, -mouth(x, y, z), 0.010);
    var ex = q - 0.700, ez = z + 0.10, ey = y + 0.02, rx = 0.90 * ex + 0.43 * ez, rz = -0.43 * ex + 0.90 * ez;
    d = smin(d, smax(ell(rx - 0.03, ey, rz, 0.055, 0.175, 0.115), -ell(rx - 0.085, ey - 0.02, rz - 0.015, 0.05, 0.115, 0.07), 0.03), 0.05);
    d = smin(d, cap(x, y, z, [0, -0.50, -0.16], [0, -1.35, -0.24], P.neck / HS * 0.97, P.neck / HS * 1.02), 0.14);
    var px = q - EX, py = y - EY, pz = z - EZ, r = len(px, py, pz), lid = r - ER - 0.022;
    var top = 0.064 * P.eye - px * px * 2.5 + px * 0.10, bot = -0.064 * P.eye + px * px * 2.2 + px * 0.10;
    lid = Math.max(lid, -Math.max(py - top, bot - py, -pz));
    d = smax(d, -(r - ER - 0.004), 0.01);
    return smin(d, lid, 0.055);
  }
  function mouth(x, y, z) { return ell(x, y - 0.56 * x * x + LM + 0.006, z + 1.15 * x * x - 0.70, MW * 0.9, 0.026, 0.17); }
  function hair(x, y, z) {
    var q = Math.abs(x), a, s, d;
    if (!woman) {
      a = Math.atan2(x - 0.28, y + 0.4); s = Math.sin(a * 46) * 0.5 + Math.sin(a * 27 + 1.3) * 0.5;
      d = ell(x - 0.03, y - 0.39, z + 0.17, 0.785, 0.86, 0.905) - 0.010 * s;
      var line = 0.60 - 0.10 * step01(-0.1, 0.6, q) + 0.035 * Math.sin(x * 7 + 1);
      var front = Math.max(y - line, Math.min((0.13 - z) * 1.2 + (y + 0.02) * 0.35, 0.6), (-0.20 - z) * 1.2);
      d += 0.045 * step01(0.30, 0.0, front); d = smax(d, -front, 0.07); d = Math.max(d, -(y + 0.62 + 0.25 * z));
      return smin(d, cap(x, y, z, [0.30, 0.80, 0.46], [-0.42, 0.66, 0.44], 0.14, 0.10) - 0.008 * s, 0.16);
    }
    /* Hers is a bob, parted at one side, curling in above the shoulders. */
    a = Math.atan2(x - 0.16, z + 0.17); s = Math.sin(a * 26) * 0.5 + Math.sin(a * 15 + 1) * 0.5;
    d = ell(x, y - 0.34, z + 0.17, 0.815, 0.87, 0.93);
    d = smin(d, cap(q, y, z, [0.66, 0.20, -0.06], [0.60 - 0.04 * step01(-0.4, -0.9, y), -0.72, 0.02], 0.15, 0.135), 0.22);
    d = smin(d, ell(x, y + 0.22, z + 0.40, 0.68, 0.72, 0.46), 0.2);
    d -= 0.009 * s + 0.01;
    var open = ell(x - 0.03, y + 0.22 + 0.16 * (x - 0.1) * step01(-0.1, 0.6, y), z - 0.68, 0.545, 0.80, 0.68);
    d += 0.030 * step01(0.45, 0.0, open); d = smax(d, -open, 0.06);
    d = smax(d, -(len((x - 0.16) * 1.0, (y - 1.24) * 0.9, (z - 0.15) * 0.16) - 0.055), 0.05);
    return smax(d, -(y + 0.86), 0.06);
  }
  return {
    P: P, J: J, eye: [EX, EY, EZ, ER], flesh: flesh, shirt: shirt, pants: pants, shoe: shoe, hand: hand, head: head, hair: hair,
    skin: function (x, y, z) { var d = flesh(x, y, z); return Math.max(d, Math.min(1.33 - y, 0.20 - Math.abs(x))); },
    everything: function (x, y, z) {
      var d = Math.min(shirt(x, y, z), y < 1.05 ? pants(x, y, z) : 9, y < 0.2 ? shoe(x, y, z) : 9);
      if (y > 1.38) { var a = x / HS, b = (y - HY) / HS, c = (z - HZ) / HS; d = Math.min(d, head(a, b, c) * HS, hair(a, b, c) * HS); }
      return d;
    }
  };
}

/* ---- From shapes to triangles: one point in every grid cell the surface passes through, joined across ("surface nets").
        Work is cut into pieces so the page never stalls: each call of the returned function does one slice. ---- */
function mesher(f, lo, hi, h, both) {
  var nx = Math.ceil((hi[0] - lo[0]) / h) + 1, ny = Math.ceil((hi[1] - lo[1]) / h) + 1, nz = Math.ceil((hi[2] - lo[2]) / h) + 1;
  var v = new Float32Array(nx * ny * nz), B = 6, far = h * B * 0.9, k = 0, pos = [], idx = [], at = new Int32Array(nx * ny * nz).fill(-1), phase = 0, out = null;
  function id(i, j, l) { return i + nx * (j + ny * l); }
  function fill(l0) {
    for (var j0 = 0; j0 < ny; j0 += B) for (var i0 = 0; i0 < nx; i0 += B) {
      var c = f(lo[0] + (i0 + B / 2) * h, lo[1] + (j0 + B / 2) * h, lo[2] + (l0 + B / 2) * h), skip = Math.abs(c) > far * 1.9;
      for (var l = l0; l < Math.min(nz, l0 + B); l++) for (var j = j0; j < Math.min(ny, j0 + B); j++) for (var i = i0; i < Math.min(nx, i0 + B); i++)
        v[id(i, j, l)] = skip ? c : f(lo[0] + i * h, lo[1] + j * h, lo[2] + l * h);
    }
  }
  function layer(l) {
    var E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], g = new Array(8);
    for (var j = 0; j < ny - 1; j++) for (var i = 0; i < nx - 1; i++) {
      var m = 0, a;
      for (a = 0; a < 8; a++) { g[a] = v[id(i + (a & 1), j + (a >> 1 & 1), l + (a >> 2))]; if (g[a] < 0) m |= 1 << a; }
      if (m === 0 || m === 255) continue;
      var x = 0, y = 0, z = 0, n = 0;
      for (a = 0; a < 12; a++) {
        var p = E[a][0], q = E[a][1]; if ((m >> p & 1) === (m >> q & 1)) continue;
        var t = g[p] / (g[p] - g[q]); n++;
        x += (p & 1) + t * ((q & 1) - (p & 1)); y += (p >> 1 & 1) + t * ((q >> 1 & 1) - (p >> 1 & 1)); z += (p >> 2) + t * ((q >> 2) - (p >> 2));
      }
      at[id(i, j, l)] = pos.length / 3; pos.push(lo[0] + (i + x / n) * h, lo[1] + (j + y / n) * h, lo[2] + (l + z / n) * h);
      var s = g[0] < 0;
      if (j > 0 && l > 0 && s !== g[1] < 0) quad(at[id(i, j, l)], at[id(i, j - 1, l)], at[id(i, j - 1, l - 1)], at[id(i, j, l - 1)], s);
      if (i > 0 && l > 0 && s !== g[2] < 0) quad(at[id(i, j, l)], at[id(i, j, l - 1)], at[id(i - 1, j, l - 1)], at[id(i - 1, j, l)], s);
      if (i > 0 && j > 0 && s !== g[4] < 0) quad(at[id(i, j, l)], at[id(i - 1, j, l)], at[id(i - 1, j - 1, l)], at[id(i, j - 1, l)], s);
    }
  }
  function quad(a, b, c, d, s) { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (s) idx.push(a, d, c, a, c, b); else idx.push(a, b, c, a, c, d); }
  function slope(x, y, z, e) {
    var a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), c = f(x - e, y + e, z - e), d = f(x + e, y + e, z + e);
    var X = a - b - c + d, Y = -a - b + c + d, Z = -a + b - c + d, L = len(X, Y, Z) || 1; return [X / L, Y / L, Z / L];
  }
  return function slice() {
    if (phase === 0) { fill(k); k += B; if (k >= nz) { phase = 1; k = 0; } return null; }
    if (phase === 1) { for (var r = 0; r < 4 && k < nz - 1; r++) layer(k++); if (k >= nz - 1) { phase = 2; k = 0; v = at = null; out = { pos: new Float32Array(pos), nor: new Float32Array(pos.length), idx: idx }; } return null; }
    var N = out.pos.length / 3;
    for (var c = 0; c < 900 && k < N; c++, k++) {
      var p = out.pos, x = p[k * 3], y = p[k * 3 + 1], z = p[k * 3 + 2], g = slope(x, y, z, h * 0.5), d = f(x, y, z);
      d = Math.max(-h, Math.min(h, d)) * 0.8; p[k * 3] = x -= g[0] * d; p[k * 3 + 1] = y -= g[1] * d; p[k * 3 + 2] = z -= g[2] * d;
      g = slope(x, y, z, h * 0.5); out.nor[k * 3] = g[0]; out.nor[k * 3 + 1] = g[1]; out.nor[k * 3 + 2] = g[2];
    }
    return k >= N ? out : null;
  };
}

/* ---- The skeleton. 17 bones; the left side is +x ---- */
var PELVIS = 0, SPINE = 1, CHEST = 2, NECK = 3, HEAD = 4, ARM = 5, LEG = 11, BONES = 17;
function weights(part, x, y, z, J) {
  var w = {}, side = x < 0 ? 3 : 0, q = Math.abs(x);
  function add(b, v) { if (v > 0.001) w[b] = (w[b] || 0) + v; }
  if (part === 'head') { var n = step01(-0.95, -0.55, (y - HY) / HS + 0.25 * (z / HS)); add(HEAD, n); add(NECK, 1 - n); return w; }
  if (part === 'hair' || part === 'eye' || part === 'lid' || part === 'teeth') { add(HEAD, 1); return w; }
  if (part === 'hand') { var s = (q - J.W[0]) * AX + (y - J.W[1]) * AY, k = step01(-0.022, 0.014, s); add(ARM + 2 + side, k); add(ARM + 1 + side, 1 - k); return w; }
  if (part === 'shoe') { var a = step01(0.115, 0.075, y); add(LEG + 2 + side, a); add(LEG + 1 + side, 1 - a); return w; }
  var t = (q - J.S[0]) * AX + (y - J.S[1]) * AY, off = len(q - J.S[0] - AX * t, y - J.S[1] - AY * t, z - J.S[2]);
  var arm = part === 'pants' ? 0 : step01(-0.045, 0.050, t) * (1 - step01(0.070, 0.115, off)), rest = 1 - arm;
  var fore = step01(0.285 - 0.035, 0.285 + 0.035, t), hnd = step01(0.535 - 0.022, 0.535 + 0.014, t);
  add(ARM + side, arm * (1 - fore)); add(ARM + 1 + side, arm * fore * (1 - hnd)); add(ARM + 2 + side, arm * fore * hnd);
  var leg = part === 'pants' ? 1 - step01(0.815, 0.955, y) : 0, L = step01(-0.022, 0.022, x);
  var shin = step01(0.545, 0.450, y), foot = part === 'pants' ? 0 : step01(0.115, 0.075, y);
  for (var i = 0; i < 2; i++) { var g = rest * leg * (i ? 1 - L : L); add(LEG + i * 3, g * (1 - shin)); add(LEG + 1 + i * 3, g * shin * (1 - foot)); add(LEG + 2 + i * 3, g * shin * foot); }
  rest *= 1 - leg;
  var up = step01(1.00, 1.12, y), ch = step01(1.12, 1.25, y), nk = step01(1.425, 1.50, y) * (1 - step01(0.07, 0.10, q));
  add(PELVIS, rest * (1 - up)); add(SPINE, rest * up * (1 - ch)); add(CHEST, rest * ch * (1 - nk)); add(NECK, rest * nk);
  return w;
}

/* 3x4 matrices, row by row. */
function mul(a, b) {
  var o = new Array(12);
  for (var r = 0; r < 3; r++) for (var c = 0; c < 4; c++) o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0);
  return o;
}
function rot(ax, ay, az, t) {
  var c = Math.cos(t), s = Math.sin(t), k = 1 - c;
  return [c + ax * ax * k, ax * ay * k - az * s, ax * az * k + ay * s, 0, ay * ax * k + az * s, c + ay * ay * k, ay * az * k - ax * s, 0, az * ax * k - ay * s, az * ay * k + ax * s, c + az * az * k, 0];
}
function euler(x, y, z) { return mul(rot(0, 1, 0, y), mul(rot(1, 0, 0, x), rot(0, 0, 1, z))); }
function move(x, y, z) { return [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z]; }
function put(m, p) { return [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]]; }
function bend(parent, j, r) { return mul(parent, mul(move(j[0], j[1], j[2]), mul(r, move(-j[0], -j[1], -j[2])))); }

/* A pose is a list of named angles (radians). Arms: out = away from the body (0 hangs straight down), fwd = swung
   forward, twist = turned in, elbow, wrist. Legs: fwd, out, knee, toe (up). */
var NAMES = ('x hop yaw pelX pelY pelZ spX spY spZ chX chY chZ nkX nkY hdX hdY hdZ shrug '
  + 'Lout Lfwd Ltwist Lelbow Lwrist Rout Rfwd Rtwist Relbow Rwrist Llfwd Llout Llknee Lltoe Rlfwd Rlout Rlknee Rltoe '
  + 'open smile brow sad lookX lookY').split(' ');
function skeleton(p, J) {
  var M = new Array(BONES), i;
  M[PELVIS] = bend(move(p.x, 0, 0), [0, 0.93, 0], mul(rot(0, 1, 0, p.yaw), euler(p.pelX, p.pelY, p.pelZ)));
  M[SPINE] = bend(M[PELVIS], [0, 1.06, -0.01], euler(p.spX, p.spY, p.spZ));
  M[CHEST] = bend(M[SPINE], [0, 1.19, -0.02], euler(p.chX, p.chY, p.chZ));
  M[NECK] = bend(M[CHEST], [0, 1.45, -0.025], euler(p.nkX, p.nkY, 0));
  M[HEAD] = bend(M[NECK], [0, 1.555, -0.008], euler(p.hdX, p.hdY, p.hdZ));
  for (i = 0; i < 2; i++) {
    var s = i ? -1 : 1, n = i ? 'R' : 'L', a = ARM + i * 3, l = LEG + i * 3;
    var S = [J.S[0] * s, J.S[1], J.S[2]], E = [J.E[0] * s, J.E[1], J.E[2]], W = [J.W[0] * s, J.W[1], J.W[2]];
    var up = mul(M[CHEST], move(0, p.shrug * 0.035, 0));
    M[a] = bend(up, S, mul(rot(1, 0, 0, -p[n + 'fwd']), mul(rot(0, 0, 1, s * (p[n + 'out'] - LEAN)), rot(AX * s, AY, 0, s * p[n + 'twist']))));
    M[a + 1] = bend(M[a], E, rot(AY, -AX * s, 0, p[n + 'elbow']));
    M[a + 2] = bend(M[a + 1], W, rot(AY, -AX * s, 0, p[n + 'wrist']));
    var H = [J.H[0] * s, J.H[1], J.H[2]], K = [J.K[0] * s, J.K[1], J.K[2]], A = [J.A[0] * s, J.A[1], J.A[2]];
    M[l] = bend(M[PELVIS], H, mul(rot(1, 0, 0, -p[n + 'lfwd']), rot(0, 0, 1, s * p[n + 'lout'])));
    M[l + 1] = bend(M[l], K, rot(1, 0, 0, p[n + 'lknee']));
    M[l + 2] = bend(M[l + 1], A, rot(1, 0, 0, -p[n + 'ltoe']));
  }
  /* Whatever the legs do, the lower foot stands on the ground. */
  var low = 9;
  for (i = 0; i < 2; i++) [-0.07, 0.16].forEach(function (z) { low = Math.min(low, put(M[LEG + 2 + i * 3], [(i ? -1 : 1) * J.A[0], 0, z])[1]); });
  for (i = 0; i < BONES; i++) M[i][7] += p.hop - low;
  return M;
}

/* ---- What it does with its body. Each fills in the angles for time t (seconds) ---- */
function stand(p, t) {
  var b = Math.sin(t * 1.5), s = Math.sin(t * 0.42);
  p.chX = b * 0.012 - 0.02; p.shrug = b * 0.12; p.pelZ = s * 0.035; p.spZ = -s * 0.03; p.chZ = -s * 0.015; p.pelY = s * 0.04;
  p.Lout = 0.16 + b * 0.008; p.Rout = 0.16 + b * 0.008; p.Lfwd = 0.04 + Math.sin(t * 0.8) * 0.025; p.Rfwd = 0.04 - Math.sin(t * 0.8 + 1) * 0.025;
  p.Lelbow = 0.28; p.Relbow = 0.26; p.Ltwist = 0.25; p.Rtwist = 0.25; p.Llout = 0.055 - s * 0.03; p.Rlout = 0.055 + s * 0.03;
  p.Llknee = 0.04 + Math.max(0, -s) * 0.10; p.Rlknee = 0.04 + Math.max(0, s) * 0.10; p.Llfwd = p.Llknee * 0.5; p.Rlfwd = p.Rlknee * 0.5;
  p.hdY = Math.sin(t * 0.33) * 0.08; p.hdZ = s * 0.03; p.smile = 0.3;
}
function stride(p, t, size) {
  var w = t * 5.2, a = Math.sin(w), L = a, R = -a;
  p.Llfwd = L * 0.48 * size; p.Rlfwd = R * 0.48 * size;
  p.Llknee = 0.08 + Math.max(0, Math.sin(w + 1.25)) * 0.95 * size; p.Rlknee = 0.08 + Math.max(0, Math.sin(w + 1.25 + Math.PI)) * 0.95 * size;
  p.Llknee *= Math.cos(w) > 0 ? 1 : 0.35; p.Rlknee *= Math.cos(w) < 0 ? 1 : 0.35;
  p.Lltoe = L * 0.22 * size; p.Rltoe = R * 0.22 * size; p.Llout = p.Rlout = 0.01;
  p.Lfwd = R * 0.50 * size; p.Rfwd = L * 0.50 * size; p.Lelbow = 0.35 + Math.max(0, R) * 0.45; p.Relbow = 0.35 + Math.max(0, L) * 0.45;
  p.Lout = p.Rout = 0.12; p.pelY = -a * 0.10 * size; p.chY = a * 0.14 * size; p.pelZ = Math.cos(w) * 0.035; p.spX = 0.03; p.hdY = -a * 0.04; p.smile = 0.35;
}
var MOVES = {
  idle: stand,
  listening: function (p, t) { stand(p, t); p.spX = 0.07; p.chX = 0.06; p.hdX = 0.04; p.hdZ = 0.13; p.brow = 0.9; p.Rout = 0.30; p.Rfwd = 0.95; p.Relbow = 2.25; p.Rtwist = -0.55; p.Rwrist = 0.1; p.smile = 0.25; },
  thinking: function (p, t) {
    stand(p, t); var s = Math.sin(t * 0.9);
    p.Rout = 0.02; p.Rfwd = 0.72; p.Rtwist = 0.62; p.Relbow = 2.30 + s * 0.03; p.Rwrist = 0.25; p.Lout = 0.10; p.Lfwd = 0.50; p.Ltwist = 1.10; p.Lelbow = 1.55;
    p.hdX = -0.05; p.hdY = -0.20 + s * 0.05; p.hdZ = -0.06; p.pelZ = 0.05; p.spZ = -0.05; p.lookX = 0.7 * Math.sin(t * 1.3); p.lookY = 0.7; p.brow = 0.4; p.smile = 0.05;
  },
  speaking: function (p, t, open) {
    stand(p, t); var a = Math.sin(t * 2.3), b = Math.sin(t * 1.7 + 1.2), c = Math.sin(t * 3.1);
    p.Lout = 0.28 + 0.10 * a; p.Lfwd = 0.50 + 0.16 * b; p.Lelbow = 1.40 + 0.28 * a; p.Ltwist = -0.25 + 0.25 * b; p.Lwrist = -0.15 + 0.2 * c;
    p.Rout = 0.28 + 0.10 * b; p.Rfwd = 0.48 - 0.16 * a; p.Relbow = 1.35 - 0.30 * c * 0.8; p.Rtwist = -0.25 - 0.25 * a; p.Rwrist = -0.15 - 0.2 * b;
    p.chY = 0.07 * b; p.hdX = 0.03 + 0.05 * c * open; p.hdY = 0.10 * b; p.hdZ = 0.04 * a; p.open = open; p.brow = 0.25 + 0.3 * open; p.smile = 0.3;
  },
  happy: function (p, t) {
    stand(p, t); var h = Math.abs(Math.sin(t * 5.2));
    p.hop = 0.030 * h; p.Llknee = p.Rlknee = 0.28 * (1 - h); p.Llfwd = p.Rlfwd = 0.14 * (1 - h);
    p.Lout = p.Rout = 2.55 + 0.12 * Math.sin(t * 10.4); p.Lelbow = p.Relbow = 0.45; p.Ltwist = p.Rtwist = -0.2; p.Lfwd = p.Rfwd = 0.05; p.hdX = -0.10; p.open = 0.5; p.smile = 1; p.brow = 0.6;
  },
  sorry: function (p, t) { stand(p, t); p.spX = 0.10; p.chX = 0.10; p.hdX = 0.20; p.hdZ = 0.10; p.shrug = 0.9; p.Lout = p.Rout = 0.36; p.Lfwd = p.Rfwd = 0.22; p.Lelbow = p.Relbow = 1.25; p.Ltwist = p.Rtwist = -0.95; p.Lwrist = p.Rwrist = -0.35; p.sad = 1; p.smile = 0; },
  wave: function (p, t) { stand(p, t); var s = Math.sin(t * 8.5); p.Rout = 2.05; p.Rfwd = 0.15; p.Relbow = 0.95 + 0.38 * s; p.Rtwist = -1.45; p.Rwrist = 0.18 * s; p.chZ = 0.05; p.hdZ = -0.08; p.smile = 0.9; p.open = 0.22; p.brow = 0.5; },
  nod: function (p, t) { stand(p, t); p.hdX = 0.05 + 0.24 * Math.sin(t * 8); p.smile = 0.6; p.brow = 0.2; },
  shake: function (p, t) { stand(p, t); p.hdY = 0.42 * Math.sin(t * 7.5); p.smile = 0.05; p.brow = -0.2; },
  bow: function (p, t) { stand(p, t); var k = Math.sin(Math.min(1, t / 2.2) * Math.PI); k = Math.min(1, k * 1.4); p.pelX = 0.30 * k; p.spX = 0.45 * k; p.chX = 0.30 * k; p.hdX = 0.18 * k; p.Llfwd = p.Rlfwd = 0.30 * k; p.Lfwd = p.Rfwd = 0.55 * k; p.smile = 0.4; },
  clap: function (p, t) { stand(p, t); var c = 0.5 + 0.5 * Math.sin(t * 13); p.Lfwd = p.Rfwd = 0.72; p.Lout = p.Rout = 0.10 + 0.16 * c; p.Lelbow = p.Relbow = 1.30; p.Ltwist = p.Rtwist = 0.50 - 0.34 * c; p.smile = 1; p.open = 0.25; p.brow = 0.4; },
  point: function (p, t) { stand(p, t); p.Rout = 1.05; p.Rfwd = 0.55; p.Relbow = 0.08; p.chY = -0.20; p.hdY = -0.42; p.lookX = -0.5; p.smile = 0.35; },
  shrug: function (p, t) { MOVES.sorry(p, t); p.spX = p.chX = 0; p.hdX = 0; p.sad = 0; p.shrug = 1.2; p.brow = 0.8; p.smile = 0.2; },
  spin: function (p, t) { stand(p, t); var k = Math.min(1, t / 1.5); p.yaw = Math.PI * 2 * k * k * (3 - 2 * k); p.Lout = p.Rout = 0.85; p.Llknee = 0.25 * Math.abs(Math.sin(t * 9)); p.Rlknee = 0.25 * Math.abs(Math.cos(t * 9)); p.Llfwd = p.Llknee * 0.5; p.Rlfwd = p.Rlknee * 0.5; p.smile = 0.8; },
  kick: function (p, t) { stand(p, t); var k = (t % 1.3) / 1.3, u = k < 0.3 ? -0.45 * Math.sin(k / 0.3 * Math.PI / 2) : k < 0.55 ? -0.45 + 1.75 * (k - 0.3) / 0.25 : 1.3 * Math.cos((k - 0.55) / 0.45 * Math.PI / 2); p.Rlfwd = u; p.Rlknee = k < 0.45 ? 0.9 * Math.sin(Math.min(1, k / 0.35) * Math.PI / 2) * (1 - step01(0.33, 0.5, k)) : 0.08; p.Rltoe = -0.3; p.Llknee = 0.14; p.Llfwd = 0.07; p.Lfwd = u * 0.5; p.Rfwd = -u * 0.4; p.Lout = p.Rout = 0.45; p.spX = -u * 0.10; p.smile = 0.5; },
  squat: function (p, t) { stand(p, t); var k = Math.min(1, 1.25 * Math.sin(Math.min(1, t / 2.4) * Math.PI)); p.Llknee = p.Rlknee = 0.05 + 1.85 * k; p.Llfwd = p.Rlfwd = 0.03 + 1.28 * k; p.Lltoe = p.Rltoe = 0.57 * k; p.Llout = p.Rlout = 0.06 + 0.16 * k; p.spX = 0.42 * k; p.Lfwd = p.Rfwd = 1.3 * k; p.hdX = -0.3 * k; },
  stretch: function (p, t) { stand(p, t); var k = Math.min(1, 1.4 * Math.sin(Math.min(1, t / 3) * Math.PI)); p.Lout = p.Rout = 0.16 + 2.75 * k; p.Lelbow = p.Relbow = 0.28 * (1 - k) + 0.1; p.spX = -0.12 * k; p.chX = -0.12 * k; p.hdX = -0.20 * k; p.hop = 0; p.smile = 0.4; },
  look: function (p, t) { stand(p, t); var a = Math.sin(t * 2.0); p.hdY = 0.75 * a; p.nkY = 0.25 * a; p.chY = 0.18 * a; p.lookX = 0.7 * a; p.brow = 0.4; },
  /* Out to one side, across, and back to the middle: turned the way it goes. */
  walk: function (p, t) {
    var T = 7.2, k = t / T, go = k < 0.25 ? -1 : k < 0.75 ? 1 : -1;
    stride(p, t, 1);
    p.x = k < 0.25 ? -k * 4 : k < 0.75 ? -1 + (k - 0.25) * 4 : 1 - (k - 0.75) * 4; p.x *= 0.52; p.yaw = go * 1.25;
  },
  dance: function (p, t) {
    var w = t * Math.PI * 2 * 0.95, a = Math.sin(w), b = Math.sin(w * 2), bar = Math.floor(t * 0.95 / 4) % 2;
    stand(p, t);
    p.x = a * 0.07; p.pelZ = a * 0.16; p.pelY = a * 0.22; p.spZ = -a * 0.12; p.chZ = -a * 0.10; p.chY = -a * 0.20; p.hop = 0.012 * Math.abs(b);
    p.Llknee = 0.22 + 0.28 * Math.max(0, -a); p.Rlknee = 0.22 + 0.28 * Math.max(0, a); p.Llfwd = p.Llknee * 0.5; p.Rlfwd = p.Rlknee * 0.5; p.Llout = 0.14 - a * 0.10; p.Rlout = 0.14 + a * 0.10;
    if (bar) { p.Lout = 2.2 + 0.25 * a; p.Rout = 2.2 - 0.25 * a; p.Lelbow = p.Relbow = 1.0 + 0.3 * b; p.Ltwist = p.Rtwist = -0.9; }
    else { p.Lout = p.Rout = 0.45; p.Lfwd = 0.45 + 0.45 * a; p.Rfwd = 0.45 - 0.45 * a; p.Lelbow = p.Relbow = 1.45; p.Ltwist = p.Rtwist = 0.35; }
    p.hdZ = a * 0.12; p.hdY = a * 0.10; p.smile = 0.9; p.open = 0.15; p.brow = 0.3;
  },
  jump: function (p, t) {
    stand(p, t); var k = (t % 1.5) / 1.5, c = k < 0.32 ? Math.sin(k / 0.32 * Math.PI / 2) : k < 0.40 ? 1 - (k - 0.32) / 0.08 : k < 0.78 ? 0 : Math.sin((k - 0.78) / 0.22 * Math.PI) * 0.7;
    var air = k > 0.38 && k < 0.80 ? (k - 0.38) / 0.42 : 0, up = 4 * air * (1 - air);
    p.hop = 0.22 * up; p.Llknee = p.Rlknee = 0.06 + 1.25 * c + 0.45 * up; p.Llfwd = p.Rlfwd = 0.03 + 0.72 * c + 0.30 * up; p.Lltoe = p.Rltoe = -0.5 * up + 0.50 * c; p.spX = 0.35 * c; p.chX = 0.10 * c;
    p.Lout = p.Rout = 0.25 + 1.9 * up; p.Lfwd = p.Rfwd = -0.7 * c; p.Lelbow = p.Relbow = 0.35; p.smile = 0.9; p.open = 0.4 * up; p.brow = up;
  }
};
/* How long a move lasts before it goes back to what it was doing. */
var LASTS = { wave: 2.6, walk: 7.2, dance: 8.4, jump: 3.0, nod: 1.6, shake: 1.7, bow: 2.3, clap: 2.4, point: 2.2, shrug: 1.8, spin: 1.6, kick: 1.3, squat: 2.5, stretch: 3.0, look: 3.2 };
function pose(name, t, open) { var p = {}; NAMES.forEach(function (n) { p[n] = 0; }); (MOVES[name] || MOVES.idle)(p, t, open || 0); return p; }

/* ---- Drawing ---- */
var VERT = 'attribute vec3 aP,aN;attribute vec4 aB,aW;attribute float aO;uniform vec4 uM[51];uniform mat4 uV;uniform float uTall,uPart,uOpen,uSmile,uSad,uBlink;uniform vec3 uHead,uEye;'
  + 'varying vec3 vR,vN,vW;varying float vO;'
  + 'vec3 bone(float b,vec4 p){int i=int(b*3.0+0.5);return vec3(dot(uM[i],p),dot(uM[i+1],p),dot(uM[i+2],p));}'
  + 'void main(){vR=aP;vO=aO;vec3 p=aP,n=aN;'
  + 'if(uPart<1.5){vec3 h=(p-vec3(0.0,uHead.x,uHead.y))/uHead.z;'
  /* the jaw: everything under the lip line, fading out toward the ears and neck */
  + 'float l=-0.458+0.56*h.x*h.x;float jw=0.012+0.30*smoothstep(0.18,0.36,abs(h.x));float jaw=smoothstep(jw,-jw,h.y-l)*smoothstep(-0.10,0.35,h.z)*smoothstep(-1.15,-0.80,h.y);'
  + 'h.y-=jaw*(uOpen*0.130-0.049);h.z-=jaw*uOpen*0.045;'
  /* the corners of the mouth, and the cheeks over them */
  + 'float c=exp(-(pow(abs(h.x)-0.21,2.0)*55.0+pow(h.y+0.45,2.0)*40.0))*step(0.2,h.z);h.y+=c*((uSmile-0.12)*0.085-uSad*0.060);h.x+=sign(h.x)*c*((uSmile-0.2)*0.045);'
  + 'float k=exp(-(pow(abs(h.x)-0.33,2.0)*30.0+pow(h.y+0.16,2.0)*45.0))*step(0.1,h.z);h.y+=k*(uSmile-0.3)*0.030;h.z+=k*(uSmile-0.3)*0.030;'
  + 'p=h*uHead.z+vec3(0.0,uHead.x,uHead.y);}'
  + 'else if(uPart>6.5&&uPart<7.5){float a=uBlink*0.80,s=sin(a),c=cos(a);vec3 e=p-vec3(sign(p.x)*uEye.x,uEye.yz);p.yz=uEye.yz+vec2(c*e.y-s*e.z,s*e.y+c*e.z);n.yz=vec2(c*n.y-s*n.z,s*n.y+c*n.z);}'
  + 'vec4 q=vec4(p,1.0),m=vec4(n,0.0);vec3 w=bone(aB.x,q)*aW.x+bone(aB.y,q)*aW.y+bone(aB.z,q)*aW.z+bone(aB.w,q)*aW.w;'
  + 'vN=bone(aB.x,m)*aW.x+bone(aB.y,m)*aW.y+bone(aB.z,m)*aW.z+bone(aB.w,m)*aW.w;w*=uTall;vW=w;gl_Position=uV*vec4(w,1.0);}';
var FRAG = 'precision highp float;varying vec3 vR,vN,vW;varying float vO;uniform float uPart,uSmile,uSad,uBrow,uOpen,uLash;uniform vec3 uHead,uEye,uCam,uSkin,uLips,uHair,uShirt,uPants;uniform vec2 uLook;'
  + 'float hash(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453);}'
  + 'float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}'
  + 'void main(){'
  + 'if(uPart>8.5){float r=length(vR.xz);gl_FragColor=vec4(0.0,0.0,0.0,0.62*pow(max(0.0,1.0-r),1.6));return;}'
  + 'vec3 n=normalize(vN),v=normalize(uCam-vW),key=normalize(vec3(-0.55,0.62,0.75)),fil=normalize(vec3(0.8,0.05,0.6)),rim=normalize(vec3(0.75,0.45,-0.75)),rim2=normalize(vec3(-0.85,0.3,-0.6));'
  + 'vec3 hp=(vR-vec3(0.0,uHead.x,uHead.y))/uHead.z,q=vec3(abs(hp.x),hp.yz),alb=uSkin;float spec=0.20,gl=26.0,wrap=0.30,a=vO,ndl=dot(n,key),shine=0.0,rk=1.0;'
  + 'if(uPart<1.5){vec3 ep=q-vec3(uEye.x/uHead.z,(uEye.yz-uHead.xy)/uHead.z);'
  + 'float my=hp.y-0.56*hp.x*hp.x,lx=hp.x/0.228,ly=(my+0.460)/0.088;float lips=(1.0-smoothstep(0.70,1.05,lx*lx+ly*ly))*step(0.45,hp.z);alb=mix(alb,uLips,lips*0.78);spec=mix(spec,0.5,lips);gl=mix(gl,50.0,lips);'
  + 'vec3 mc=vec3(hp.x/0.205,(my+0.458)/0.030,(hp.z+1.15*hp.x*hp.x-0.70)/0.175);alb=mix(alb,vec3(0.030,0.008,0.008),smoothstep(1.16,0.96,length(mc)));'
  + 'vec2 bp=q.xy-vec2(0.265,0.238+uBrow*0.045);float bd=bp.y+bp.x*bp.x*1.5-bp.x*0.10+uSad*bp.x*0.35,bw=mix(0.036,0.024,uLash)*(1.0-smoothstep(-0.02,0.19,bp.x)*0.65);'
  + 'float br=(1.0-smoothstep(bw*0.55,bw,abs(bd)))*(1.0-smoothstep(0.135,0.185,abs(bp.x)))*step(0.3,hp.z);br*=0.66+0.34*noise(vec2((q.x*0.9+q.y*1.3)*150.0,q.y*22.0));alb=mix(alb,uHair*0.7,br*0.95);spec*=1.0-br*0.8;'
  + 'float ty=0.064*uEye.x/uEye.x*mix(1.0,1.1,uLash)-ep.x*ep.x*2.5+ep.x*0.10,near=1.0-smoothstep(0.17,0.205,length(ep)),lash=near*(1.0-smoothstep(0.009+0.008*uLash,0.024+0.008*uLash,abs(ep.y-ty-0.006)))*step(0.0,ep.z);'
  + 'alb=mix(alb,vec3(0.012),lash*0.95);alb*=1.0-(0.18+0.15*uLash)*near*smoothstep(0.0,0.1,ep.y);'
  + 'alb=mix(alb,alb*vec3(1.16,0.86,0.84),0.55*exp(-(pow(q.x-0.36,2.0)*22.0+pow(hp.y+0.20,2.0)*26.0))*step(0.1,hp.z));'
  + 'alb*=0.97+0.05*noise(hp.xy*55.0);}'
  + 'else if(uPart<2.5){alb*=0.97+0.05*noise(vR.xy*300.0);}'
  + 'else if(uPart<3.5){float s=noise(vec2(atan(hp.x-0.2,uLash>0.5?hp.z+0.17:hp.y+0.4)*(uLash>0.5?34.0:60.0),(uLash>0.5?hp.y:hp.z)*2.5));alb=uHair*mix(0.30,1.15,s);spec=0.0;wrap=0.2;rk=0.35;'
  + 'vec3 td=normalize(uLash>0.5?cross(n,vec3(0.25,0.0,1.0)):cross(n,vec3(0.9,0.2,0.3))),hv=normalize(key+v);float th=dot(td,hv);shine=pow(sqrt(max(0.0,1.0-th*th)),40.0)*(0.3+0.7*s)*max(0.0,ndl+0.2);}'
  + 'else if(uPart<4.5){alb=uShirt*(0.90+0.16*noise(vR.xy*vec2(700.0,420.0)));spec=0.02;gl=8.0;wrap=0.35;n=normalize(n+0.10*vec3(noise(vR.xy*vec2(16.0,9.0))-0.5,noise(vR.yx*vec2(13.0,8.0)+4.0)-0.5,0.0));ndl=dot(n,key);}'
  + 'else if(uPart<5.5){alb=uPants*(0.85+0.3*noise(vR.xy*vec2(500.0,900.0)));spec=0.03;gl=8.0;wrap=0.35;n=normalize(n+0.14*vec3(0.0,noise(vec2(vR.x*6.0,vR.y*22.0))-0.5,0.0));ndl=dot(n,key);}'
  + 'else if(uPart<6.5){float so=smoothstep(0.024,0.020,vR.y);alb=mix(vec3(0.030),vec3(0.48),so);spec=mix(0.25,0.05,so);gl=30.0;}'
  + 'else if(uPart<7.5){alb*=0.80;vec3 e=vR-vec3(sign(vR.x)*uEye.x,uEye.yz);alb=mix(alb,vec3(0.012),smoothstep(0.34,0.24,atan(e.y,e.z)));}'
  + 'else if(uPart<7.9){vec3 e=(vR-vec3(sign(vR.x)*uEye.x,uEye.yz))/(0.16*uHead.z),f=normalize(vec3(uLook.x*0.42,uLook.y*0.30,1.0));float ca=dot(normalize(e),f),an=acos(clamp(ca,-1.0,1.0));vec3 sd=normalize(e)-f*ca;float t=atan(sd.y,sd.x);'
  + 'float ir=1.0-smoothstep(0.46,0.50,an),pu=1.0-smoothstep(0.17,0.20,an),rg=smoothstep(0.34,0.48,an)*ir;vec3 ic=mix(vec3(0.095,0.185,0.115),vec3(0.028,0.065,0.038),0.5+0.5*noise(vec2(t*9.0,an*7.0)));ic*=1.0+0.7*smoothstep(0.0,-0.4,e.y);ic=mix(ic,vec3(0.02,0.04,0.03),rg);'
  + 'alb=mix(mix(vec3(0.50),ic,ir),vec3(0.004),pu);alb*=mix(0.45,1.0,smoothstep(0.50,0.10,e.y));spec=1.2;gl=220.0;wrap=0.45;a=1.0;}'
  + 'else{alb=vec3(0.62);spec=0.4;gl=60.0;a=0.35+0.65*clamp(uOpen*2.5,0.0,1.0);}'
  + 'float dif=clamp((ndl+wrap)/(1.0+wrap),0.0,1.0),fre=pow(1.0-max(dot(n,v),0.0),3.0);bool sk=uPart<2.5||(uPart>6.5&&uPart<7.5);'
  + 'vec3 L=vec3(1.75)*dif*(sk?mix(vec3(1.25,0.92,0.85),vec3(1.0),smoothstep(0.0,0.45,dif)):vec3(1.0))*mix(0.55,1.0,a)+vec3(0.46)*clamp(dot(n,fil)*0.5+0.5,0.0,1.0)*a+vec3(0.20)*(0.5+0.5*n.y)*a;'
  + 'vec3 col=(alb+uHair*3.4*shine)*L*mix(0.45,1.0,a);col+=spec*0.7*pow(max(dot(n,normalize(key+v)),0.0),gl)*a;col+=spec*0.25*pow(max(dot(n,normalize(fil+v)),0.0),gl)*a;'
  + 'col+=rk*vec3(0.62)*pow(max(dot(n,rim),0.0),2.0)*fre*a+rk*vec3(0.34)*pow(max(dot(n,rim2),0.0),2.0)*fre*a;'
  + 'col=col/(1.0+col*0.55)*1.25;col=pow(clamp(col,0.0,1.0),vec3(0.4545));col=mix(col,col*col*(3.0-2.0*col),0.35);gl_FragColor=vec4(col,1.0);}';
var PART = { head: 1, skin: 2, hand: 2, hair: 3, shirt: 4, pants: 5, shoe: 6, lid: 7, eye: 7.7, teeth: 8, floor: 9 };

/* Everything one person is made of, as lists ready for the graphics card. tell(0..1) says how far along it is. */
function build(kind, tell) {
  var G = sculpt(kind), J = G.J, out = [], jobs = [], s = 0;
  function inHead(f) { return function (x, y, z) { return f(x / HS, (y - HY) / HS, (z - HZ) / HS) * HS; }; }
  function H(p) { return [p[0] * HS, p[1] * HS + HY, p[2] * HS + HZ]; }
  function part(name, f, lo, hi, h) { jobs.push({ name: name, run: mesher(f, lo, hi, h), size: 1 }); }
  var wx = J.W[0], wy = J.W[1];
  part('head', inHead(G.head), H([-0.95, -1.12, -1.15]), H([0.95, 1.15, 1.10]), 0.0030);
  part('hair', inHead(G.hair), H([-1.05, -1.0, -1.25]), H([1.05, 1.42, 0.85]), 0.0040);
  part('shirt', G.shirt, [-0.40, 0.86, -0.19], [0.40, 1.50, 0.19], 0.0090);
  part('pants', G.pants, [-0.25, 0.03, -0.20], [0.25, 1.01, 0.17], 0.0095);
  part('skin', G.skin, [-wx - 0.03, wy - 0.03, -0.10], [wx + 0.03, 1.56, 0.10], 0.0075);
  part('hand', G.hand, [wx - 0.05, wy - 0.19, -0.06], [wx + 0.19, wy + 0.04, 0.09], 0.0036);
  part('hand', G.hand, [-wx - 0.19, wy - 0.19, -0.06], [-wx + 0.05, wy + 0.04, 0.09], 0.0036);
  part('shoe', G.shoe, [-0.18, -0.01, -0.10], [0.18, 0.15, 0.19], 0.0060);
  function finish(name, m) {
    var N = m.pos.length / 3, o = new Float32Array(N), b = new Float32Array(N * 4), w = new Float32Array(N * 4), i;
    for (i = 0; i < N; i++) {
      var x = m.pos[i * 3], y = m.pos[i * 3 + 1], z = m.pos[i * 3 + 2], a = m.nor[i * 3], c = m.nor[i * 3 + 1], d = m.nor[i * 3 + 2], sum = 0, k = 1;
      if (name !== 'lid' && name !== 'eye' && name !== 'teeth') for (var r = 1; r < 4; r++) { var h = 0.016 * r * r; sum += Math.max(0, h - G.everything(x + a * h, y + c * h, z + d * h)) / h * k; k *= 0.62; }
      o[i] = Math.max(name === 'head' && z > HZ + 0.03 ? 0.74 : 0, 1 - sum * 0.62);
      var W = weights(name, x, y, z, J), L = Object.keys(W).sort(function (p, q) { return W[q] - W[p]; }).slice(0, 4), t = 0;
      L.forEach(function (e) { t += W[e]; }); L.forEach(function (e, n) { b[i * 4 + n] = +e; w[i * 4 + n] = W[e] / t; });
    }
    out.push({ part: PART[name], name: name, pos: m.pos, nor: m.nor, ao: o, bone: b, weight: w, idx: new Uint16Array(m.idx) });
    if (N > 65535) throw new Error(name + ' is too fine');
  }
  /* A piece of a ball: eyes, moving lids, teeth. */
  function ball(name, c, r, lat0, lat1, lon) {
    var p = [], n = [], ix = [], A = 18, B = 22;
    for (var i = 0; i <= A; i++) for (var j = 0; j <= B; j++) {
      var u = lat0 + (lat1 - lat0) * i / A, l = -lon + 2 * lon * j / B, X = Math.sin(l), Y = Math.cos(l) * Math.sin(u), Z = Math.cos(l) * Math.cos(u);
      p.push(c[0] + X * r[0], c[1] + Y * r[1], c[2] + Z * r[2]); n.push(X, Y, Z);
      if (i < A && j < B) { var a = i * (B + 1) + j; ix.push(a, a + 1, a + B + 2, a, a + B + 2, a + B + 1); }
    }
    finish(name, { pos: new Float32Array(p), nor: new Float32Array(n), idx: ix });
  }
  jobs.push({ name: '', run: function () {
    var e = G.eye;
    [1, -1].forEach(function (d) {
      var c = H([e[0] * d, e[1], e[2]]), r = e[3] * HS, q = r + 0.011 * HS;
      ball('eye', c, [r, r, r], -1.5, 1.5, 1.5); ball('lid', c, [q, q, q], 0.26 + 0.42, 2.3, 1.45);
    });
    ball('teeth', H([0, -0.420, 0.50]), [0.165 * HS, 0.040 * HS, 0.140 * HS], -1.3, 1.3, 1.35);
    return { done: true };
  } });
  return function slice() {
    var j = jobs[s]; if (!j) return out;
    var r = j.run(); if (r) { if (!r.done) finish(j.name, r); s++; if (tell) tell(s / jobs.length); }
    return s >= jobs.length ? out : null;
  };
}
/* ---- The living figure: a canvas with one person in it. Returns null where there is no 3D drawing at all. ---- */
var built = {};
function ncBody(kind, opts) {
  opts = opts || {};
  var el = document.createElement('div'), cv = document.createElement('canvas'); el.className = 'nc-body'; el.appendChild(cv);
  el.setAttribute('role', 'img'); el.setAttribute('aria-label', kind === 'male' ? 'The AI, as a man' : 'The AI, as a woman');
  var gl = cv.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false, preserveDrawingBuffer: !!opts.keep });
  if (!gl) return null;
  var P = PEOPLE[kind], J = joints(P), parts = null, U = {}, prog, dead = false, lost = false, timer = 0;
  var mood = opts.mood || 'idle', act = null, began = 0, open = 0, wantOpen = 0, look = [0, 0], wantLook = [0, 0], turn = 0, zoom = opts.face ? 1 : 0, wantZoom = zoom, now = null, blink = 0, nextBlink = 2, last = 0, queue = [], slow = 0, ratio = 1;
  function shader(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; }
  function setup() {
    prog = gl.createProgram(); gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    ['aP', 'aN', 'aB', 'aW', 'aO'].forEach(function (n, i) { gl.bindAttribLocation(prog, i, n); });
    gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { el.ncError = gl.getProgramInfoLog(prog) || 'could not draw'; return false; }
    gl.useProgram(prog); U = {};
    'uM uV uTall uPart uOpen uSmile uSad uBlink uBrow uLash uHead uEye uCam uSkin uLips uHair uShirt uPants uLook'.split(' ').forEach(function (n) { U[n] = gl.getUniformLocation(prog, n); });
    gl.uniform1f(U.uTall, P.tall); gl.uniform1f(U.uLash, P.lash); gl.uniform3f(U.uHead, HY, HZ, HS); gl.uniform3f(U.uEye, 0.265 * HS, 0.03 * HS + HY, 0.545 * HS + HZ);
    [['uSkin', P.skin], ['uLips', P.lips], ['uHair', P.hair], ['uShirt', P.shirt], ['uPants', P.pants]].forEach(function (c) { gl.uniform3fv(U[c[0]], c[1]); });
    gl.enable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 0); return true;
  }
  function load(list) {
    parts = list.map(function (m) {
      function buf(a, kind) { var b = gl.createBuffer(); gl.bindBuffer(kind || gl.ARRAY_BUFFER, b); gl.bufferData(kind || gl.ARRAY_BUFFER, a, gl.STATIC_DRAW); return b; }
      return { part: m.part, n: m.idx.length, b: [buf(m.pos), buf(m.nor), buf(m.bone), buf(m.weight), buf(m.ao)], i: buf(m.idx, gl.ELEMENT_ARRAY_BUFFER) };
    });
  }
  function use(m) { [3, 3, 4, 4, 1].forEach(function (n, i) { gl.bindBuffer(gl.ARRAY_BUFFER, m.b[i]); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 0, 0); }); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.i); }
  function camera(w, h, M) {
    /* From the whole figure to the face, by the zoom. */
    var z = zoom * zoom * (3 - 2 * zoom), hd = put(M[HEAD], [0, HY, HZ]), fov = 0.42, half = Math.tan(fov / 2), asp = w / h;
    var tall = 1.24 + (0.175 - 1.24) * z, at = [hd[0] * P.tall * z, (1.03 + (hd[1] * P.tall + 0.005 - 1.03) * z), 0], need = Math.max(tall, (0.72 + (0.15 - 0.72) * z) / asp);
    var D = need / half, up = 0.10 * (1 - z), sy = Math.sin(up), cy = Math.cos(up), st = Math.sin(turn), ct = Math.cos(turn);
    var f = [-st * cy, -sy, -ct * cy], r = [ct, 0, -st], u = [-st * sy, cy, -ct * sy], e = [at[0] - f[0] * D, at[1] - f[1] * D, at[2] - f[2] * D];
    var n = 0.1, a = 20, F = 1 / half, A = (a + n) / (n - a), B = 2 * a * n / (n - a);
    function d(v) { return -(v[0] * e[0] + v[1] * e[1] + v[2] * e[2]); }
    var X = [r[0], r[1], r[2], d(r)], Y = [u[0], u[1], u[2], d(u)], Z = [-f[0], -f[1], -f[2], -d(f)], m = new Float32Array(16);
    for (var c = 0; c < 4; c++) { m[c * 4] = X[c] * F / asp; m[c * 4 + 1] = Y[c] * F; m[c * 4 + 2] = Z[c] * A + (c === 3 ? B : 0); m[c * 4 + 3] = -Z[c]; }
    gl.uniform3f(U.uCam, e[0], e[1], e[2]); return m;
  }
  function paint(p, lid) {
    var M = skeleton(p, J), u = new Float32Array(BONES * 12), i;
    for (i = 0; i < BONES; i++) u.set(M[i], i * 12);
    var w = cv.width, h = cv.height; gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.useProgram(prog);
    gl.uniform4fv(U.uM, u); gl.uniformMatrix4fv(U.uV, false, camera(w, h, M));
    gl.uniform1f(U.uOpen, p.open); gl.uniform1f(U.uSmile, p.smile); gl.uniform1f(U.uSad, p.sad); gl.uniform1f(U.uBrow, p.brow); gl.uniform1f(U.uBlink, lid); gl.uniform2f(U.uLook, p.lookX, p.lookY);
    parts.forEach(function (m) { gl.uniform1f(U.uPart, m.part); use(m); gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0); });
    /* The soft shadow it stands on. */
    var s = 1 - Math.min(0.5, p.hop * 2), x = put(M[PELVIS], [0, 0.9, 0]), R = 0.40 * s;
    for (i = 0; i < BONES; i++) u.set([R, 0, 0, x[0], 0, 1, 0, 0.002, 0, 0, R * 0.8, x[2] + 0.02], i * 12);
    gl.uniform4fv(U.uM, u); gl.uniform1f(U.uPart, 9); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); use(floor); gl.drawElements(gl.TRIANGLES, floor.n, gl.UNSIGNED_SHORT, 0); gl.disable(gl.BLEND);
  }
  var floor = null;
  function ground() {
    var p = [], b = new Float32Array(16), w = new Float32Array(16), i; [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (c, n) { p.push(c[0], 0, c[1]); w[n * 4] = 1; });
    var was = parts; load([{ part: 9, pos: new Float32Array(p), nor: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), bone: b, weight: w, ao: new Float32Array([1, 1, 1, 1]), idx: new Uint16Array([0, 1, 2, 0, 2, 3]) }]); floor = parts[0]; parts = was;
  }
  function still() { return ncBody.still(); }
  function size() {
    var r = el.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1) * ratio, w = Math.max(2, Math.round(r.width * d)), h = Math.max(2, Math.round(r.height * d));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  }
  /* Where the body should be at this moment, and how fast it gets there: everything eases, so moves melt into each other. */
  function step(t, dt) {
    if (act && t - began > act.seconds) { act = queue.shift() || null; began = t; el.dataset.act = act ? act.move || 'pose' : ''; }
    var doing = act ? act.move : '', name = doing || mood, calm = still(), w = pose(act && !doing ? 'idle' : name, calm ? (name === 'walk' ? 0 : 0.35) : doing ? t - began : t, open);
    /* A pose of its own: the joints it names, over an easy stand. */
    if (act && act.pose) for (var j in act.pose) if (w[j] !== undefined) w[j] = act.pose[j];
    if (calm) { w.hop = 0; w.x = 0; if (name === 'walk') w.yaw = 0.5; }
    open += (wantOpen - open) * Math.min(1, dt * 18); for (var i = 0; i < 2; i++) look[i] += (wantLook[i] - look[i]) * Math.min(1, dt * 6);
    if (w.yaw > 6.2) { w.yaw = 0; now && (now.yaw = 0); }
    if (!act && name !== 'thinking') { var back = 1 - Math.min(1, Math.abs(w.yaw)); w.lookX += look[0] * back; w.lookY += look[1]; w.hdY += look[0] * 0.38 * back; w.nkY += look[0] * 0.16 * back; w.hdX -= look[1] * 0.20; }
    if (!now || calm) now = w;
    else NAMES.forEach(function (n) { var k = n === 'hop' || doing === 'jump' || doing === 'nod' || doing === 'clap' || doing === 'kick' || doing === 'spin' ? 22 : n === 'open' ? 24 : doing ? 11 : 7; now[n] += (w[n] - now[n]) * (1 - Math.exp(-dt * k)); });
    zoom += (wantZoom - zoom) * Math.min(1, dt * 6);
    if (t > nextBlink) { blink = t; nextBlink = t + 2.2 + Math.random() * 3.5; }
    var b = (t - blink) / 0.16; return calm ? 0 : b < 1 ? Math.sin(b * Math.PI) : 0;
  }
  function frame(ms) {
    timer = 0; if (dead || lost) return; if (!el.isConnected || document.hidden) { timer = setTimeout(function () { frame(performance.now()); }, 400); return; }
    var t = ms / 1000, dt = Math.min(0.1, Math.max(0.001, t - last)); last = t; size();
    var lid = step(t, dt); paint(now, mood === 'sorry' && !act ? Math.max(lid, 0.25) : mood === 'happy' && !act ? Math.max(lid, 0.22) : lid);
    /* A machine that can't keep up gets fewer dots, not a slideshow. */
    slow = slow * 0.9 + (dt > 0.045 ? 0.1 : 0); if (slow > 0.6 && ratio * Math.min(2, window.devicePixelRatio || 1) > 0.9) { ratio *= 0.8; slow = 0; }
    /* Nothing moves while movement is switched off: draw now and then only. */
    if (still()) timer = setTimeout(function () { frame(performance.now()); }, 120); else requestAnimationFrame(frame);
  }
  cv.addEventListener('webglcontextlost', function (e) { e.preventDefault(); lost = true; });
  cv.addEventListener('webglcontextrestored', function () { lost = false; if (setup()) { ground(); load(built[kind]); requestAnimationFrame(frame); } });
  if (!setup()) return null; ground();
  el.dataset.mood = mood; el.dataset.act = ''; el.dataset.kind = kind;
  el.ncMood = function (m, ms) { if (!MOVES[m]) m = 'idle'; clearTimeout(el.ncBack); mood = m; el.dataset.mood = m; if (m !== 'speaking') wantOpen = 0; if (ms) el.ncBack = setTimeout(function () { el.ncMood('idle'); }, ms); };
  /* A list of steps, one after another: { move, seconds } or { pose: { joint: radians }, seconds }. What it was doing stops. */
  el.ncPlay = function (steps, add) {
    var list = (steps || []).filter(function (s) { return s && (LASTS[s.move] || s.pose); }).map(function (s) { return { move: s.move || '', pose: s.pose, seconds: s.seconds || LASTS[s.move] || 2 }; });
    if (add && act) { queue = queue.concat(list).slice(0, 12); return; }
    queue = list; act = queue.shift() || null; began = performance.now() / 1000; el.dataset.act = act ? act.move || 'pose' : '';
  };
  el.ncDo = function (m) { el.ncPlay([{ move: m }]); };
  el.ncOpen = function (v) { wantOpen = Math.max(0, Math.min(1, v)); };
  el.ncLook = function (x, y) { wantLook = [Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y))]; };
  el.ncTurn = function (d) { turn += d; };
  el.ncZoom = function (d) { wantZoom = Math.max(0, Math.min(1, wantZoom + d)); return wantZoom; };
  el.ncStop = function () { dead = true; clearTimeout(timer); clearTimeout(el.ncBack); var x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); };
  /* One exact moment, for pictures. */
  el.ncMoment = function (name, t, o, tu, zo, lid) { dead = true; turn = tu || 0; zoom = zo || 0; size(); var p = pose(name, t, o || 0); paint(p, lid || 0); };
  function ready() { el.dataset.ready = '1'; if (opts.ready) opts.ready(); if (!dead) requestAnimationFrame(frame); }
  if (built[kind]) { load(built[kind]); setTimeout(ready, 0); }
  else {
    var go = build(kind, function (v) { if (opts.tell) opts.tell(v); });
    (function work() {
      if (dead) return; var t0 = performance.now(), r = null;
      try { while (!r && performance.now() - t0 < 12) r = go(); } catch (e) { el.ncError = String(e); if (opts.fail) opts.fail(); return; }
      if (r) { built[kind] = r; load(r); ready(); } else setTimeout(work, 0);
    })();
  }
  return el;
}
/* What the AI does with its body arrives here while the page is open (GET /api/avatar/live). */
ncBody.follow = function (el, kind) {
  if (!window.EventSource) return function () {};
  var es = new EventSource('/api/avatar/live?body=' + kind);
  es.onmessage = function (e) { try { var d = JSON.parse(e.data); el.ncPlay(d.steps, d.add); } catch (x) {} };
  return function () { es.close(); };
};
/* The app's own "reduce motion" switch first, then the machine's. */
ncBody.still = function () { var s = ''; try { s = (JSON.parse(localStorage.getItem('nc_appearance') || '{}') || {}).reduceMotion; } catch (e) {} if (s === 'on' || s === true) return true; if (s === 'off') return false; return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); };
ncBody.moves = Object.keys(LASTS);
window.ncBody = ncBody;
})();
`;

export const AVATAR_BODY_CSS = `
  .nc-body { position: relative; width: 100%; height: 100%; }
  .nc-body canvas { display: block; width: 100%; height: 100%; touch-action: none; }
`;
