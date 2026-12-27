/**
 * An app as an AI: a small network that draws the app's next screen from the screen that is there and the key that was
 * pressed. It works the way a world model does (the owner's example is Google Labs' Genie): nothing of the app's code runs, the
 * network makes every screen, one key at a time, from what it drew before.
 *
 *   screen (raw bits of every cell) + key + key before  ->  two layers of neurons  ->  for every cell, where it comes from:
 *     keep    what is there now
 *     left / right / above / below    the neighbour (typing, deleting, a list that moves, a marker that moves)
 *     key     the letter that was typed
 *     write   a character the network makes itself, bit by bit
 *
 * No tokenizer: a cell goes in and comes out as the bits of its character. Learned from recorded sessions (suite/record.py in
 * kernal-os plays KOS apps; any other app that can be written down the same way will do) and measured on
 * sessions it never saw. Node built-ins only; the gradients are written out here and checked in the test.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const COLS = 80, ROWS = 23, CELLS = COLS * ROWS, BITS = 21;
const SPACE = 32;
const KEEP = 0, LEFT = 1, RIGHT = 2, UP = 3, DOWN = 4, KEY = 5, WRITE = 6, WAYS = 7;
const NEAR = [0, -1, 1, -2, 2, -COLS, COLS];           // the cells the shared little net looks at, seen from a cell
const LITTLE = 24;                                     // its neurons
const VERSION = 1;
const NO_LAST = 0.33, FULL = 0.8, CALM = 0.002;        // how it is taught (see teach)

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ── screens ──

/** Text rows to cells. A blank cell is 0, so blanks cost nothing. */
export function toCells(rows) {
  const c = new Int32Array(CELLS);
  for (let r = 0; r < ROWS; r++) { let x = 0; for (const ch of rows[r] ?? '') { if (x >= COLS) break; c[r * COLS + x++] = ch.codePointAt(0) ^ SPACE; } }
  return c;
}
/** Cells back to text rows. Bits that make no character show as "?". */
export function toRows(cells) {
  const out = [];
  for (let r = 0; r < ROWS; r++) {
    let s = '';
    for (let x = 0; x < COLS; x++) { const v = cells[r * COLS + x] ^ SPACE; s += v < 32 || v > 0x10ffff || (v >= 0xd800 && v < 0xe000) ? '?' : String.fromCodePoint(v); }
    out.push(s.trimEnd());
  }
  return out;
}
const same = (a, b) => { for (let i = 0; i < CELLS; i++) if (a[i] !== b[i]) return false; return true; };
const cellAt = (cells, i, way) => {
  const x = i % COLS;
  if (way === KEEP) return cells[i];
  if (way === LEFT) return x > 0 ? cells[i - 1] : 0;
  if (way === RIGHT) return x < COLS - 1 ? cells[i + 1] : 0;
  if (way === UP) return i >= COLS ? cells[i - COLS] : 0;
  return i + COLS < CELLS ? cells[i + COLS] : 0;
};
const typed = (key) => ([...key].length === 1 ? key.codePointAt(0) ^ SPACE : -1);

/** Read a recording: sessions of { start, steps: [{ key, before, last, next (cells, or null when the key left the app) }] }. */
export function readSessions(file) {
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => {
    const s = JSON.parse(line);
    const start = toCells(s.start);
    let before = start, last = '';
    const steps = s.steps.map(([key, frame]) => {
      const next = frame ? toCells(frame) : null;
      const step = { key, last, before, next };
      if (next) before = next;
      last = key;
      return step;
    });
    return { start, steps };
  });
}

// ── the network ──

/** Weights with what Adam remembers of each. `row`: big parts are moved a row at a time, and only the rows a batch touched. */
class Part {
  constructor(n, init, row = 0) { this.row = row; this.hit = row ? new Uint8Array(n / row) : null; this.w = new Float32Array(n); this.g = new Float32Array(n); this.m = new Float32Array(n); this.v = new Float32Array(n); if (init) for (let i = 0; i < n; i++) this.w[i] = init(); }
}

function adam({ w, g, m, v }, from, to, cut, rate) {
  for (let i = from; i < to; i++) {
    const x = g[i] * cut;
    if (x === 0 && m[i] === 0) continue;
    m[i] = 0.9 * m[i] + 0.1 * x; v[i] = 0.99 * v[i] + 0.01 * x * x;
    if (m[i] < 1e-20 && m[i] > -1e-20) m[i] = 0;                   // no crawling through numbers too small to matter
    w[i] -= rate * m[i] / (Math.sqrt(v[i]) + 1e-8);
    g[i] = 0;
  }
}

export class AppWorld {
  /** meta: { app, start, cells (the cells that ever change), inBits (cell*BITS+bit that ever vary), outBits, keys, hidden } */
  constructor(meta, seed = 1) {
    this.meta = meta;
    const H = this.H = meta.hidden, r = rng(seed), n = meta.cells.length;
    const u = (s) => () => (r() * 2 - 1) * s;
    this.slot = new Int32Array(CELLS).fill(-1); meta.cells.forEach((c, k) => { this.slot[c] = k; });
    this.inAt = new Int32Array(CELLS * BITS).fill(-1); meta.inBits.forEach((b, k) => { this.inAt[b] = k; });
    // for each changing cell, which of its bits it may write and where their weights are
    this.outFrom = new Int32Array(n + 1);
    this.outBit = new Uint8Array(meta.outBits.length);
    { const by = meta.cells.map(() => []); for (const b of meta.outBits) by[this.slot[Math.floor(b / BITS)]].push(b % BITS); let k = 0; by.forEach((l, i) => { this.outFrom[i] = k; for (const b of l) this.outBit[k++] = b; }); this.outFrom[n] = k; }
    this.keyAt = new Map(meta.keys.map((k, i) => [k, i + 1]));      // 0: a key it never met
    const K = meta.keys.length + 1;
    this.p = {
      see: new Part(meta.inBits.length * H, u(0.06), H), b1: new Part(H, () => 0.1),
      key1: new Part(K * H, u(0.3)), last1: new Part(K * H, u(0.1)),
      mix: new Part(H * H, u(Math.sqrt(3 / H))), b2: new Part(H, () => 0.1),
      turn: new Part(K * H), key2: new Part(K * H, u(0.3)),
      way: new Part(n * WAYS * H, null, H), wayB: new Part(n * WAYS),
      bit: new Part(meta.outBits.length * H, null, H), bitB: new Part(meta.outBits.length),
      near: new Part(NEAR.length * BITS * LITTLE, u(0.3)), nearKey: new Part(K * LITTLE, u(0.3)), nearB: new Part(LITTLE, () => 0.1),
      nearOut: new Part(LITTLE * WAYS, u(0.1)),
      leave: new Part(H), leaveB: new Part(1, () => -3),
    };
    for (let k = 0; k < n; k++) this.p.wayB.w[k * WAYS + KEEP] = 3;     // to start with, nothing changes
    this.t = 0; this.dice = rng(seed + 7);
    this.a1 = new Float32Array(H); this.h1 = new Float32Array(H); this.m2 = new Float32Array(H); this.h2 = new Float32Array(H);
    this.d1 = new Float32Array(H); this.d2 = new Float32Array(H);
    this.l1 = new Float32Array(LITTLE); this.dl = new Float32Array(LITTLE);
    this.s = new Float32Array(WAYS); this.on = []; this.lit = new Int32Array(H); this.lits = 0;
  }
  get size() { let n = 0; for (const k in this.p) n += this.p[k].w.length; return n; }

  /** The two big layers: fills h2, remembers what is needed to learn. */
  look(cells, key, last) {
    const { H, p, a1, h1, m2, h2 } = this, k = this.keyAt.get(key) ?? 0, l = this.keyAt.get(last) ?? 0;
    this.k = k; this.l = l; this.on.length = 0;
    for (let j = 0; j < H; j++) a1[j] = p.b1.w[j] + p.key1.w[k * H + j] + p.last1.w[l * H + j];
    const see = p.see.w;
    for (let i = 0; i < CELLS; i++) for (let v = cells[i], b = 0; v; v >>>= 1, b++) if (v & 1) {
      const at = this.inAt[i * BITS + b];
      if (at < 0) continue;
      this.on.push(at);
      for (let j = 0, q = at * H; j < H; j++, q++) a1[j] += see[q];
    }
    for (let j = 0; j < H; j++) h1[j] = a1[j] > 0 ? a1[j] : 0;
    for (let j = 0; j < H; j++) {
      let s = 0;
      for (let i = 0, q = j * H; i < H; i++, q++) s += p.mix.w[q] * h1[i];
      m2[j] = s;
      const a = s * (1 + p.turn.w[k * H + j]) + p.key2.w[k * H + j] + p.b2.w[j];
      h2[j] = a > 0 ? a : 0;
    }
    this.lits = 0;                                                 // the neurons that fire: the others add nothing below
    for (let j = 0; j < H; j++) if (h2[j] > 0) this.lit[this.lits++] = j;
  }

  /** The scores of the seven ways for changing cell number n. */
  ways(cells, n) {
    const { H, p, h2, l1, s, lit, lits } = this, i = this.meta.cells[n], k = this.k, way = p.way.w;
    for (let j = 0; j < LITTLE; j++) l1[j] = p.nearB.w[j] + p.nearKey.w[k * LITTLE + j];
    const near = p.near.w;
    for (let o = 0; o < NEAR.length; o++) {
      const at = i + NEAR[o];
      if (at < 0 || at >= CELLS) continue;
      for (let v = cells[at], b = 0; v; v >>>= 1, b++) if (v & 1) for (let j = 0, q = (o * BITS + b) * LITTLE; j < LITTLE; j++, q++) l1[j] += near[q];
    }
    for (let w = 0; w < WAYS; w++) {
      let x = p.wayB.w[n * WAYS + w];
      for (let a = 0, q = (n * WAYS + w) * H; a < lits; a++) x += way[q + lit[a]] * h2[lit[a]];
      for (let j = 0; j < LITTLE; j++) if (l1[j] > 0) x += p.nearOut.w[j * WAYS + w] * l1[j];
      s[w] = x;
    }
    if (this.typed < 0) s[KEY] = -1e9;
    let top = -Infinity, sum = 0;
    for (let w = 0; w < WAYS; w++) if (s[w] > top) top = s[w];
    for (let w = 0; w < WAYS; w++) sum += s[w] = Math.exp(s[w] - top);
    for (let w = 0; w < WAYS; w++) s[w] /= sum;
    return s;
  }
  bitScore(q) { const { H, p, h2, lit, lits } = this, w = p.bit.w; let x = p.bitB.w[q]; for (let a = 0, at = q * H; a < lits; a++) x += w[at + lit[a]] * h2[lit[a]]; return x; }

  /** The next screen, or null when the key leaves the app. */
  next(cells, key, last = '') {
    this.typed = typed(key);
    this.look(cells, key, last);
    let x = this.p.leaveB.w[0];
    for (let j = 0; j < this.H; j++) x += this.p.leave.w[j] * this.h2[j];
    if (x > 0) return null;
    const out = Int32Array.from(cells), base = this.meta.base;
    for (let n = 0; n < this.meta.cells.length; n++) {
      const i = this.meta.cells[n], s = this.ways(cells, n);
      // ways that would put the same character there count together
      let best = -1, bestV = 0;
      if (s[KEEP] > 0.5) continue;                                 // it stays: nothing can outvote it
      let wrote = base[n];
      for (let q = this.outFrom[n]; q < this.outFrom[n + 1]; q++) { const b = 1 << this.outBit[q]; wrote = this.bitScore(q) > 0 ? wrote | b : wrote & ~b; }
      const val = (w) => (w === WRITE ? wrote : w === KEY ? this.typed : cellAt(cells, i, w));
      for (let w = 0; w < WAYS; w++) {
        if (s[w] < 1e-6) continue;
        const v = val(w); let sum = 0;
        for (let u = 0; u < WAYS; u++) if (s[u] >= 1e-6 && val(u) === v) sum += s[u];
        if (sum > best) { best = sum; bestV = v; }
      }
      out[i] = bestV;
    }
    return out;
  }

  /** One lesson: adds its gradients, returns its loss. Loss: -log of the chance the network gives each cell of the real next screen. */
  learn({ before, key, last, next }, weight = 1, share = 1) {
    const { H, p, h1, h2, m2, d1, d2, l1, dl, a1, lit } = this, k0 = () => this.k;
    this.typed = typed(key);
    this.look(before, key, last);
    d2.fill(0);
    let loss = 0;
    { // does it leave the app
      let x = p.leaveB.w[0]; for (let j = 0; j < H; j++) x += p.leave.w[j] * h2[j];
      const pr = 1 / (1 + Math.exp(-x)), y = next ? 0 : 1, e = (pr - y) * weight * 10;
      loss += -Math.log(Math.max(1e-9, y ? pr : 1 - pr)) * weight * 10;
      p.leaveB.g[0] += e; for (let j = 0; j < H; j++) { p.leave.g[j] += e * h2[j]; d2[j] += e * p.leave.w[j]; }
    }
    const k = k0(), base = this.meta.base, lits = this.lits;
    if (next) for (let n = 0; n < this.meta.cells.length; n++) {
      const i = this.meta.cells[n], want = next[i], changed = want !== before[i];
      // Most cells stay as they are and are soon learned: only a share of those is looked at, and counts for the rest.
      if (!changed && share < 1 && this.dice() >= share) continue;
      const s = this.ways(before, n);
      // the chance of writing it: every bit right. Only worked out where something changes, or it would cost ten times as much.
      let wp = 0, canWrite = false;
      const f = this.outFrom[n], t = this.outFrom[n + 1];
      if (changed) {
        let lp = 0; let fixed = base[n];
        for (let q = f; q < t; q++) { const b = this.outBit[q], x = this.bitScore(q), y = (want >>> b) & 1; this.score[q] = x; lp -= Math.log1p(Math.exp(y ? -x : x)); fixed = (fixed & ~(1 << b)) | (y << b); }
        canWrite = fixed === want; wp = canWrite ? Math.exp(lp) : 0;
      }
      let good = s[WRITE] * wp;
      for (let w = 0; w < WRITE; w++) if (w === KEY ? this.typed === want : cellAt(before, i, w) === want) good += s[w];
      if (good < 1e-12) { if (!canWrite) continue; good = 1e-12; }       // a character this cell cannot make: nothing to learn
      const we = weight * (changed ? 3 : 1 / share);
      loss -= Math.log(good) * we;
      if (!changed && good > 0.9995) continue;                      // already sure: spend the time elsewhere
      dl.fill(0);
      for (let w = 0; w < WAYS; w++) {
        const right = w === WRITE ? wp : (w === KEY ? this.typed === want : cellAt(before, i, w) === want) ? 1 : 0;
        const e = (s[w] - (s[w] * right) / good) * we;
        if (Math.abs(e) < 1e-6) continue;
        p.wayB.g[n * WAYS + w] += e;
        p.way.hit[n * WAYS + w] = 1;
        for (let a = 0, at = (n * WAYS + w) * H; a < lits; a++) { const j = lit[a]; p.way.g[at + j] += e * h2[j]; d2[j] += e * p.way.w[at + j]; }
        for (let j = 0; j < LITTLE; j++) if (l1[j] > 0) { p.nearOut.g[j * WAYS + w] += e * l1[j]; dl[j] += e * p.nearOut.w[j * WAYS + w]; }
      }
      for (let j = 0; j < LITTLE; j++) if (dl[j]) { p.nearB.g[j] += dl[j]; p.nearKey.g[k * LITTLE + j] += dl[j]; }
      for (let o = 0; o < NEAR.length; o++) {
        const at = i + NEAR[o];
        if (at < 0 || at >= CELLS) continue;
        for (let v = before[at], b = 0; v; v >>>= 1, b++) if (v & 1) for (let j = 0, q = (o * BITS + b) * LITTLE; j < LITTLE; j++, q++) p.near.g[q] += dl[j];
      }
      const part = (s[WRITE] * Math.max(wp, 1e-12)) / good;
      if (canWrite && part > 1e-6) for (let q = f; q < t; q++) {
        const y = (want >>> this.outBit[q]) & 1, e = (1 / (1 + Math.exp(-this.score[q])) - y) * part * we;
        if (Math.abs(e) < 1e-5) continue;
        p.bitB.g[q] += e;
        p.bit.hit[q] = 1;
        for (let a = 0, at = q * H; a < lits; a++) { const j = lit[a]; p.bit.g[at + j] += e * h2[j]; d2[j] += e * p.bit.w[at + j]; }
      }
    }
    // back through the two big layers
    d1.fill(0);
    for (let j = 0; j < H; j++) {
      if (h2[j] <= 0 || !d2[j]) continue;
      const e = d2[j], turn = 1 + p.turn.w[k * H + j];
      p.b2.g[j] += e; p.key2.g[k * H + j] += e; p.turn.g[k * H + j] += e * m2[j];
      for (let i = 0, q = j * H; i < H; i++, q++) { p.mix.g[q] += e * turn * h1[i]; d1[i] += e * turn * p.mix.w[q]; }
    }
    for (let j = 0; j < H; j++) if (a1[j] <= 0) d1[j] = 0;
    for (let j = 0; j < H; j++) { p.b1.g[j] += d1[j]; p.key1.g[k * H + j] += d1[j]; p.last1.g[this.l * H + j] += d1[j]; }
    const g = p.see.g;
    for (const at of this.on) { p.see.hit[at] = 1; for (let j = 0, q = at * H; j < H; j++, q++) g[q] += d1[j]; }
    return loss;
  }

  /** Move every weight a little (Adam), with the whole gradient cut to length 1 first. */
  step(lr, count) {
    const runs = [];                                               // [part, from, to]
    for (const k in this.p) {
      const x = this.p[k];
      if (!x.row) runs.push([x, 0, x.w.length]);
      else for (let r = 0; r < x.hit.length; r++) if (x.hit[r]) { x.hit[r] = 0; runs.push([x, r * x.row, (r + 1) * x.row]); }
    }
    let ss = 0;
    for (const [{ g }, from, to] of runs) for (let i = from; i < to; i++) ss += g[i] * g[i];
    const cut = Math.min(1, 1 / (Math.sqrt(ss) / count + 1e-9)) / count;
    this.t++;
    const rate = (lr * Math.sqrt(1 - 0.99 ** this.t)) / (1 - 0.9 ** this.t);
    for (const [part, from, to] of runs) adam(part, from, to, cut, rate);
  }
  get score() { return (this._score ??= new Float32Array(this.outBit.length)); }

  /** One file: a line of JSON, then the weights as 8-bit whole numbers, each row with its own scale. */
  save(file) {
    const parts = Object.entries(this.p).map(([name, x]) => {
      const row = Math.min(x.w.length, /^(see|way|bit|mix|key1|last1|turn|key2|leave|b1|b2)$/.test(name) ? this.H : LITTLE), rows = Math.ceil(x.w.length / row);
      const q = new Int8Array(x.w.length), scale = new Float32Array(rows);
      for (let r = 0; r < rows; r++) {
        let top = 0; const end = Math.min(x.w.length, (r + 1) * row);
        for (let i = r * row; i < end; i++) top = Math.max(top, Math.abs(x.w[i]));
        scale[r] = top / 127 || 0;
        if (top) for (let i = r * row; i < end; i++) q[i] = Math.round(x.w[i] / scale[r]);
      }
      return { name, n: x.w.length, row, q, scale };
    });
    const { base, start, cells, inBits, outBits, ...rest } = this.meta;
    const head = JSON.stringify({ version: VERSION, ...rest, base: [...base], start: toRows(start), cells: gaps(cells), inBits: gaps(inBits), outBits: gaps(outBits), parts: parts.map(({ name, n, row }) => ({ name, n, row })) });
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.part`, Buffer.concat([Buffer.from(head + '\n'), ...parts.flatMap((x) => [Buffer.from(x.scale.buffer), Buffer.from(x.q.buffer)])]));
    renameSync(`${file}.part`, file);
  }
  static load(file) {
    if (!existsSync(file)) throw new Error(`no converted app at ${file}`);
    const buf = readFileSync(file), nl = buf.indexOf(10), head = JSON.parse(buf.subarray(0, nl).toString('utf8'));
    if (head.version !== VERSION) throw new Error(`${file} was made by another version; convert the app again`);
    const { parts, version, ...rest } = head;
    const w = new AppWorld({ ...rest, start: toCells(rest.start), cells: ungaps(rest.cells), inBits: ungaps(rest.inBits), outBits: ungaps(rest.outBits) });
    let at = nl + 1;
    for (const { name, n, row } of parts) {
      const x = w.p[name].w, rows = Math.ceil(n / row);
      if (x.length !== n) throw new Error(`${file} is damaged (${name})`);
      const scale = new Float32Array(buf.buffer.slice(buf.byteOffset + at, buf.byteOffset + at + rows * 4)); at += rows * 4;
      for (let i = 0; i < n; i++) x[i] = buf.readInt8(at + i) * scale[Math.floor(i / row)];
      at += n;
    }
    return w;
  }
}
const gaps = (a) => a.map((v, i) => v - (i ? a[i - 1] : 0));
const ungaps = (a) => { let s = 0; return a.map((v) => (s += v)); };

/** What the network needs to know about the app before it learns: which cells and bits ever change, and which keys there are. */
export function describe(app, sessions, hidden) {
  const first = sessions[0].start, moves = new Uint8Array(CELLS), or = new Int32Array(CELLS), and = new Int32Array(CELLS).fill(-1), keys = new Map();
  const see = (c) => { for (let i = 0; i < CELLS; i++) { or[i] |= c[i]; and[i] &= c[i]; if (c[i] !== first[i]) moves[i] = 1; } };
  for (const s of sessions) { see(s.start); for (const x of s.steps) { keys.set(x.key, (keys.get(x.key) ?? 0) + 1); if (x.next) see(x.next); } }
  const cells = [], inBits = [], outBits = [], base = [];
  for (let i = 0; i < CELLS; i++) {
    if (!moves[i]) continue;
    cells.push(i); base.push(and[i]);
    for (let b = 0; b < BITS; b++) if (((or[i] ^ and[i]) >>> b) & 1) { inBits.push(i * BITS + b); outBits.push(i * BITS + b); }
  }
  return { app, hidden, start: first, cells, base, inBits, outBits, keys: [...keys.keys()].sort() };
}

const idOf = (x) => `${x.key}\0${x.last}\0${Buffer.from(x.before.buffer).toString('latin1')}`;
const pairOf = (x) => `${x.key}\0${Buffer.from(x.before.buffer).toString('latin1')}`;

/**
 * How good it is on sessions it never saw.
 *   screens   next screens right in every one of the 1840 cells, given the real screen before
 *   changed   cells that change, drawn right
 *   live      the same exact-screen count when it only ever sees its own drawings (how it is really used)
 *   still     the baseline: say that nothing changes
 *   table     the harder baseline: a list of every (screen, key) in the lessons, "nothing changes" for the rest
 *   fresh     exact screens among the steps whose (screen, key) is nowhere in the lessons
 */
export function measure(world, held, lessons = []) {
  const table = new Map();
  for (const s of lessons) for (const x of s.steps) table.set(pairOf(x), x.next);
  const r = { steps: 0, screens: 0, live: 0, still: 0, table: 0, fresh: 0, freshOf: 0, changed: 0, changedOf: 0 };
  for (const s of held) {
    let mine = s.start, mineLast = '', open = true;
    for (const x of s.steps) {
      r.steps++;
      const got = world.next(x.before, x.key, x.last), ok = x.next ? !!got && same(got, x.next) : !got;
      if (ok) r.screens++;
      if (x.next && same(x.before, x.next)) r.still++;
      const id = pairOf(x), known = table.has(id), said = known ? table.get(id) : x.before;
      if (x.next ? said && same(said, x.next) : !said) r.table++;
      if (!known) { r.freshOf++; if (ok) r.fresh++; }
      if (x.next) for (let i = 0; i < CELLS; i++) if (x.next[i] !== x.before[i]) { r.changedOf++; if (got && got[i] === x.next[i]) r.changed++; }
      if (open) {
        const drew = world.next(mine, x.key, mineLast);
        if (x.next ? drew && same(drew, x.next) : !drew) r.live++;
        if (drew) mine = drew; else open = false;
        mineLast = x.key;
      }
    }
  }
  return r;
}

/** Teach a network one app. Keeps the round that does best on the check sessions, which are neither lessons nor the final exam. */
export function teach(app, lessons, check, { hidden = 96, minutes = 3, rounds = 60, lr = 0.003, seed = 1, batch = 12, log } = {}) {
  const world = new AppWorld(describe(app, lessons, hidden), seed), r = rng(seed + 99);
  const by = new Map();
  for (const s of lessons) for (const x of s.steps) { const id = idOf(x), had = by.get(id); if (had) had.times++; else by.set(id, { ...x, times: 1 }); }
  const all = [...by.values()], most = Math.max(rounds, Math.ceil((1500 * batch) / all.length)), every = Math.ceil(most / 15);   // a small app needs more rounds
  const began = Date.now(), until = began + minutes * 60_000;
  let best = { right: -1 }, keep = null, round = 0, calm = 0, stale = 0;
  for (; round < most && Date.now() < until; round++) {
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
    let loss = 0;
    // slower towards the end, by rounds or by the clock, whichever runs out first
    const done = Math.max(round / most, (Date.now() - began) / (until - began)), rate = lr * Math.max(0.05, Math.cos((Math.min(1, done) * Math.PI) / 2));
    for (let i = 0; i < all.length; i += batch) {
      const some = all.slice(i, i + batch);
      // The key before is left out of a third of the lessons, so it is used only where the screen does not say enough.
      for (const x of some) loss += world.learn(r() < NO_LAST ? { ...x, last: '' } : x, Math.sqrt(x.times), done > FULL ? 0.5 : 0.25);
      world.step(rate, some.length);
    }
    if (loss / all.length < CALM) calm++; else calm = 0;
    const last = calm >= 3 || round === most - 1 || Date.now() >= until;
    if (round % every === every - 1 || last) {
      const m = measure(world, check), right = m.live + m.screens;
      log?.(`round ${round + 1}: loss ${(loss / all.length).toFixed(2)}, check screens ${m.screens}/${m.steps}, live ${m.live}/${m.steps}, ${((Date.now() - began) / 1000).toFixed(0)}s`);
      stale++;
      if (right > best.right) { stale = 0; best = { right, round: round + 1 }; keep = Object.fromEntries(Object.entries(world.p).map(([k, x]) => [k, x.w.slice()])); }
    }
    if (calm >= 3 || stale >= 5) break;                           // it knows the lessons, or a third of the rounds brought nothing
  }
  for (const k in keep) world.p[k].w.set(keep[k]);
  return { world, round: best.round, lessons: all.length };
}

/** Sessions into lessons, check and exam: 70%, 10%, 20%. */
export function split(sessions) {
  const a = Math.floor(sessions.length * 0.7), b = Math.floor(sessions.length * 0.8);
  return { lessons: sessions.slice(0, a), check: sessions.slice(a, b), exam: sessions.slice(b) };
}
