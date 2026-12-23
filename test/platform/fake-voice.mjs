/**
 * A made-up voice for testing the voice net: a buzz (or hiss) through three resonators that glide between mouth shapes,
 * the way old speech synthesisers worked. Every call says the phrase a little differently (pitch, pace, mouth size,
 * room noise), like a person does. It is NOT real speech: a pass here says the maths works, not how well it does on a
 * person in a room.
 */
export const RATE = 16_000;

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// sound: [F1, F2, F3, voiced 0-1, hiss 0-1, loudness, ms]
const S = {
  ee: [280, 2250, 2950, 1, 0, 1, 110], ih: [400, 1950, 2550, 1, 0, 1, 70], eh: [550, 1800, 2500, 1, 0, 1, 90],
  ae: [690, 1700, 2400, 1, 0, 1, 110], ah: [730, 1100, 2450, 1, 0, 1, 120], aw: [570, 850, 2400, 1, 0, 1, 120],
  oo: [310, 870, 2250, 1, 0, 1, 110], uh: [520, 1200, 2400, 1, 0, 0.8, 60], er: [490, 1350, 1700, 1, 0, 0.9, 90],
  n: [250, 1500, 2500, 1, 0, 0.35, 60], m: [250, 1000, 2200, 1, 0, 0.35, 65], l: [360, 1100, 2600, 1, 0, 0.6, 60], w: [300, 700, 2200, 1, 0, 0.5, 60],
  s: [2800, 5200, 6500, 0, 1, 0.35, 100], sh: [2100, 3000, 5000, 0, 1, 0.4, 100], f: [1500, 3500, 6000, 0, 1, 0.12, 80], h: [700, 1700, 2600, 0, 1, 0.15, 55],
  t: [3000, 4500, 6000, 0, 1, 0.3, 25], k: [1500, 2300, 3500, 0, 1, 0.3, 30], p: [600, 1200, 3000, 0, 1, 0.25, 20], j: [2000, 2900, 4800, 0.4, 1, 0.35, 60],
  d: [300, 1700, 2600, 1, 0.2, 0.4, 30], g: [300, 2000, 2500, 1, 0.2, 0.4, 30], _: [500, 1500, 2500, 0, 0, 0, 45],
};
export const PHRASES = {
  'hey assistant': 'h eh ee uh s ih s _ t uh n _ t',
  ai: 'eh ee _ ah ee',
  agent: 'eh ee _ j uh n _ t',
  'open settings': 'aw oo _ p uh n s eh _ t ih n g s',
  'wifi password': 'w ah ee f ah ee _ p ae s w er d',
  // things nobody taught it
  'good morning': 'g oo d m aw er n ih n g', 'hey sister': 'h eh ee s ih s _ t er', 'a gentleman': 'uh _ j eh n _ t uh l m uh n',
  'where is the dog': 'w eh er ih s d uh d aw g', 'i see': 'ah ee s ee', banana: '_ p uh n ae n uh', 'close the window': 'k l aw oo s d uh w ih n d oo',
  'thank you': 'f ae n _ k ee oo', 'eight': 'eh ee _ t', 'seven of them': 's eh f uh n uh f d eh m', 'what time': 'w ah _ t ah ee m', 'nothing': 'n uh f ih n g',
};

/** The phrase said once. `voice` changes who is speaking (mouth size). Quiet is added before and after. */
export function say(phrase, seed, { voice = 1, pitch = 120, noise = 0.002, pad = 0.6 } = {}) {
  const r = rng(seed);
  const j = (x) => 1 + (r() * 2 - 1) * x;
  const size = voice * j(0.03); const pace = j(0.15); const f0 = pitch * j(0.1); const loud = 0.25 * j(0.4);
  const parts = PHRASES[phrase].split(' ').map((k) => { const p = S[k]; return { f: p.slice(0, 3).map((x) => x * size * j(0.04)), v: p[3], h: p[4], a: p[5] * j(0.15), n: Math.round(RATE * p[6] / 1000 * pace * j(0.15)) }; });
  const total = parts.reduce((s, p) => s + p.n, 0); const quiet = Math.round(RATE * pad);
  const out = new Float32Array(total + quiet * 2);
  for (let i = 0; i < out.length; i++) out[i] = (r() * 2 - 1) * noise;
  const state = [[0, 0], [0, 0], [0, 0]]; let phase = 0; let at = quiet;
  const cur = { f: [...parts[0].f], v: 0, h: 0, a: 0 };
  for (const p of parts) for (let i = 0; i < p.n; i++) {
    const g = 1 / (RATE * 0.012); // glide to the next mouth shape in about 12 ms
    for (let k = 0; k < 3; k++) cur.f[k] += (p.f[k] - cur.f[k]) * g;
    cur.v += (p.v - cur.v) * g; cur.h += (p.h - cur.h) * g; cur.a += (p.a - cur.a) * g;
    phase += (f0 * (1.1 - 0.2 * (at - quiet) / total)) / RATE;
    let x = 0;
    if (phase >= 1) { phase -= 1; x += 8 * cur.v; }
    x += (r() * 2 - 1) * 1.2 * cur.h;
    let y = 0;
    for (let k = 0; k < 3; k++) {
      const bw = [80, 110, 170][k]; const q = Math.exp(-Math.PI * bw / RATE); const c = 2 * q * Math.cos(2 * Math.PI * Math.min(7500, cur.f[k]) / RATE);
      const o = (1 - q) * x * 3 + c * state[k][0] - q * q * state[k][1];
      state[k][1] = state[k][0]; state[k][0] = o; y += o * [1, 0.7, 0.4][k];
    }
    out[at++] += Math.tanh(y * cur.a * loud);
  }
  return out;
}

/** 16-bit little-endian bytes, what the recorder programs write. */
export function pcm(samples) {
  const b = Buffer.alloc(samples.length * 2);
  samples.forEach((v, i) => b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), i * 2));
  return b;
}
