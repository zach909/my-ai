/**
 * The reading net: how a written word sounds. It is the learned half of the text to voice skill (voice-box.ts makes the
 * sound itself).
 *
 * A word is read in this order:
 *   1. looked up in reading-words.ts, whole or without a common ending (walk + ed, box + es, quick + ly);
 *   2. otherwise the net reads it letter by letter. For each letter it sees that letter, four on either side and what the
 *      plain spelling rules below would say, and picks the sound (or no sound: the k in knife). A second output says how
 *      strongly the letter's beat is said; the strongest beat of the word gets the stress.
 *
 * One hidden layer, softmax, plain gradient descent, no library. It learned from reading-words.ts alone
 * (scripts/train-reading-net.mjs); its weights are text in reading-net-weights.ts, so nothing trains when the app runs.
 * The script also prints how it does on words kept out of training, beside the rules on their own.
 */
import { SPOKEN_WORDS } from "./reading-words.js";
import { READING_WEIGHTS } from "./reading-net-weights.js";

/** Sounds that carry a beat (see reading-words.ts for the letters). */
export const VOWELS = "aeiou@AEIOUcQWYR";
const isVowel = (s: string): boolean => VOWELS.includes(s);

// Spelling rules: [before, letters, after, sounds]. The first that fits wins. V = a vowel letter, C = not a vowel, # = word edge.
type Rule = [RegExp | null, string, RegExp | null, string];
const RULES: Rule[] = ([
  "|tion||S@n", "|sion||Z@n", "|cious||S@s", "|tious||S@s", "|cial||S@l", "|tial||S@l", "|ture|$|CR", "|sure|$|ZR", "|ough||c", "|augh||c",
  "|eigh||A", "|igh||I", "|tch||C", "|dge||J", "|ious||E@s", "|ous|$|@s", "|age|$|iJ", "|ate|$|At", "|ness|$|n@s", "|ment|$|m@nt", "|able|$|@b@l", "|ible|$|@b@l",
  "[a-z]|le|$|@l", "|qu||kw", "|sch|^|sk", "|sh||S", "|ch||C", "|ph||f", "|th||T", "|wh||w", "|ck||k", "^|kn||n", "^|gn||n", "^|wr||r", "|gh|$|", "^|gh||g", "|gh||",
  "|ng|$|N", "|ng|[^aeiouy]|N", "|ng||Ng", "|nk||Nk", "|mb|$|m", "|sc|[eiy]|s",
  "|air||er", "|are|$|er", "|eer||Er", "|ear||Er", "|ire|$|IR", "|ore|$|cr", "|oar||cr", "|oor||cr", "|our||Wr", "|ure|$|yQr", "w|or||R", "w|ar||cr",
  "|ar|[aeiou]|er", "|ar||or", "|er|[aeiou]|er", "|ir|[aeiou]|Ir", "|or||cr", "|er||R", "|ir||R", "|ur||R", "|yr||R",
  "|ee||E", "|ea||E", "|ai||A", "|ay||A", "|oa||O", "|oo|k|Q", "|oo||U", "|oi||Y", "|oy||Y", "|ou||W", "|ow|$|O", "|ow||W", "|au||c", "|aw||c", "|ew||U", "|ue|$|U", "|ui||U",
  "|ie|$|I", "|ie||E", "|ei||E", "|ey|$|E", "|oe|$|O", "|eu||yU",
  "|all|$|cl", "|al|[kt]|cl", "|ild|$|Ild", "|ind|$|Ind", "|old||Old", "|a|[^aeiouywx]e|A", "|e|[^aeiouywx]e|E", "|i|[^aeiouywx]e|I", "|o|[^aeiouywx]e|O", "[lrjsd]|u|[^aeiouywx]e|U", "|u|[^aeiouywx]e|yU",
  "|a|[^aeiouywxr][iouy]|A", "|o|[^aeiouywxr][iauy]|O", "[lrjsd]|u|[^aeiouywx][iaoy]|U", "|u|[^aeiouywx][iaoy]|yU",
  "w|a|[^rcgk]|o", "|a|$|@", "|o|$|O", "|i|$|E", "|u|$|U", "^[^aeiou]*|e|$|E", "|e|$|", "[td]|ed|$|@d", "[pkfsxc]|ed|$|t", "|ed|$|d", "|es|$|z",
  "^[^aeiou]+|y|$|I", "^|y||y", "|y|$|E", "|y||i", "|a||a", "|e||e", "|i||i", "|o||o", "|u||u",
  "|bb||b", "|cc|[eiy]|ks", "|cc||k", "|c|[eiy]|s", "|c||k", "|dd||d", "|d||d", "|ff||f", "|f||f", "|gg||g", "|g|[eiy]|J", "|g||g", "|h||h", "|b||b", "|j||J", "|kk||k", "|k||k",
  "|ll||l", "|l||l", "|mm||m", "|m||m", "|nn||n", "|n||n", "|pp||p", "|p||p", "|q||k", "|rr||r", "|r||r", "|ss||s", "[aeiou]|s|[aeiou]|z", "[bdgmnrlv]|s|$|z", "|s||s", "|tt||t", "|t||t",
  "|v||v", "|w|$|", "|w||w", "^|x||z", "|x||ks", "|zz||z", "|z||z",
] as string[]).map(line => {
  const [before, letters, after, say] = line.split("|");
  return [before ? new RegExp(`(?:${before})$`) : null, letters, after ? new RegExp(`^(?:${after})`) : null, say];
});

/** What the rules say, one group of sounds per letter ("" where a letter is silent or part of the one before). */
export function bySpellingRules(word: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < word.length;) {
    const rule = RULES.find(([b, l, a]) => word.startsWith(l, i) && (!b || b.test(word.slice(0, i))) && (!a || a.test(word.slice(i + l.length))));
    if (!rule) { out.push(""); i++; continue; }
    // Spread the sounds over the letters, so each stays near the letter that made it.
    const n = rule[1].length, say = [...rule[3]];
    for (let k = 0; k < n; k++) out.push(k === n - 1 ? say.splice(0).join("") : say.splice(0, 1).join(""));
    i += n;
  }
  return out;
}

const LETTERS = "abcdefghijklmnopqrstuvwxyz'";
const SPAN = 4, SEEN = 2 * SPAN + 1, PER = LETTERS.length + 1;
export interface ReadingWeights { sounds: string[]; hidden: number; scale: number[]; w: string }
interface Net { sounds: string[]; index: Map<string, number>; H: number; O: number; I: number; a: Float32Array; b: Float32Array }

const inputSize = (sounds: number): number => SEEN * PER + 3 * (sounds + 1) + 12;
/** The inputs that are on (every input is 0 or 1) when the net looks at letter `at`. */
function inputs(word: string, rules: string[], at: number, index: Map<string, number>, size: number): number[] {
  const on: number[] = [];
  for (let k = 0; k < SEEN; k++) on.push(k * PER + 1 + LETTERS.indexOf(word[at + k - SPAN] ?? "#"));
  for (let k = 0; k < 3; k++) on.push(SEEN * PER + k * (size + 1) + (index.get(rules[at + k - 1] ?? "") ?? size));
  const groups = (s: string): number => Math.min(5, (s.match(/[aeiouy]+/g) ?? []).length);
  const base = SEEN * PER + 3 * (size + 1);
  on.push(base + groups(word.slice(0, at)), base + 6 + groups(word.slice(at + 1)));
  return on;
}

function run(net: Net, on: number[], h: Float32Array, o: Float32Array): void {
  const { H, O, a, b } = net;
  h.fill(0);
  for (const i of on) for (let j = 0, p = i * H; j < H; j++) h[j] += a[p + j];
  for (let j = 0; j < H; j++) h[j] = Math.tanh(h[j]);
  for (let k = 0; k <= O; k++) { let s = b[(k + 1) * (H + 1) - 1]; for (let j = 0, p = k * (H + 1); j < H; j++) s += b[p + j] * h[j]; o[k] = s; }
}

/** Puts the stress mark before the strongest beat, and drops it from words of one beat. */
function stressed(parts: string[], strength: number[]): string {
  const beats = parts.join("").split("").filter(isVowel).length;
  let best = -1;
  if (beats > 1) parts.forEach((p, i) => { if ([...p].some(s => isVowel(s) && s !== "@") && (best < 0 || strength[i] > strength[best])) best = i; });
  if (best < 0 && beats > 1) best = parts.findIndex(p => [...p].some(isVowel));
  return parts.map((p, i) => i === best ? p.replace(new RegExp(`[${VOWELS}]`), v => `'${v}`) : p).join("");
}

function netReads(net: Net, word: string): string {
  const rules = bySpellingRules(word), h = new Float32Array(net.H), o = new Float32Array(net.O + 1);
  const parts: string[] = [], strength: number[] = [];
  for (let i = 0; i < word.length; i++) {
    run(net, inputs(word, rules, i, net.index, net.sounds.length), h, o);
    let best = 0;
    for (let k = 1; k < net.O; k++) if (o[k] > o[best]) best = k;
    parts.push(net.sounds[best]); strength.push(o[net.O]);
  }
  return stressed(parts, strength);
}

/** Splits each word's sounds over its letters: rounds of "count what each letter says, then split again by the counts". */
function lineUp(words: [string, string][]): string[][] {
  const count = new Map<string, number>(), total = new Map<string, number>();
  const score = (l: string, s: string): number => Math.log(((count.get(l + s) ?? 0) + 0.02) / ((total.get(l) ?? 0) + 1)) - (s.length > 1 ? 1.5 : 0);
  const first = (l: string, s: string): number => {
    if (!s) return -3;
    const v = "aeiouy".includes(l), sv = isVowel(s[0]);
    return (v === sv ? 0 : -6) - (s.length - 1) * 4;
  };
  let out: string[][] = [];
  for (let round = 0; round < 8; round++) {
    const f = round === 0 ? first : score;
    out = words.map(([w, say]) => {
      const n = w.length, m = say.length, best = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(-Infinity)), from = best.map(r => r.map(() => 0));
      best[0][0] = 0;
      for (let i = 0; i < n; i++) for (let j = 0; j <= m; j++) if (best[i][j] > -Infinity) for (let k = 0; k <= 3 && j + k <= m; k++) {
        const s = best[i][j] + f(w[i], say.slice(j, j + k));
        if (s > best[i + 1][j + k]) { best[i + 1][j + k] = s; from[i + 1][j + k] = k; }
      }
      const parts: string[] = [];
      for (let i = n, j = m; i > 0; i--) { const k = from[i][j]; parts.unshift(say.slice(j - k, j)); j -= k; }
      return parts;
    });
    count.clear(); total.clear();
    out.forEach((parts, x) => parts.forEach((s, i) => { const l = words[x][0][i]; count.set(l + s, (count.get(l + s) ?? 0) + 1); total.set(l, (total.get(l) ?? 0) + 1); }));
  }
  return out;
}

/** Learns from words and their sounds. The same words and seed give the same net. */
export function trainReading(entries: [string, string][], opts: { hidden?: number; rounds?: number; seed?: number } = {}): { read: (word: string) => string; weights: ReadingWeights } {
  let seed = (opts.seed ?? 7) >>> 0;
  const rnd = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const parts = lineUp(entries.map(([w, s]) => [w, s.replace(/'/g, "")]));
  const sounds = ["", ...new Set(parts.flat().filter(Boolean))].sort(), index = new Map(sounds.map((s, i) => [s, i]));
  const H = opts.hidden ?? 96, O = sounds.length, I = inputSize(O), rounds = opts.rounds ?? 24;
  const net: Net = { sounds, index, H, O, I, a: Float32Array.from({ length: I * H }, () => (rnd() - 0.5) * 0.2), b: Float32Array.from({ length: (O + 1) * (H + 1) }, () => (rnd() - 0.5) * 0.1) };
  const set: { on: number[]; want: number; beat: number }[] = [];
  entries.forEach(([w, say], x) => {
    const rules = bySpellingRules(w), mark = say.indexOf("'"); // the sound after the mark is the stressed one
    for (let i = 0, j = 0; i < w.length; i++) {
      const s = parts[x][i], here = mark >= j && mark < j + s.length;
      set.push({ on: inputs(w, rules, i, index, O), want: index.get(s)!, beat: mark < 0 || ![...s].some(isVowel) ? -1 : here ? 1 : 0 });
      j += s.length;
    }
  });
  const h = new Float32Array(H), o = new Float32Array(O + 1), dh = new Float32Array(H);
  for (let r = 0; r < rounds; r++) {
    for (let i = set.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [set[i], set[j]] = [set[j], set[i]]; }
    const rate = 0.05 * (1 - r / rounds) + 0.002;
    for (const { on, want, beat } of set) {
      const seen = on.filter(() => rnd() > 0.1); // now and then an input is hidden, so it leans on no single letter
      run(net, seen, h, o);
      let top = -Infinity, sum = 0;
      for (let k = 0; k < O; k++) top = Math.max(top, o[k]);
      for (let k = 0; k < O; k++) sum += o[k] = Math.exp(o[k] - top);
      dh.fill(0);
      for (let k = 0; k <= O; k++) {
        const g = k < O ? o[k] / sum - (k === want ? 1 : 0) : beat < 0 ? 0 : 1 / (1 + Math.exp(-o[O])) - beat;
        if (Math.abs(g) < 1e-4) continue;
        const p = k * (H + 1);
        for (let j = 0; j < H; j++) { dh[j] += g * net.b[p + j]; net.b[p + j] -= rate * g * h[j]; }
        net.b[p + H] -= rate * g;
      }
      for (let j = 0; j < H; j++) dh[j] *= (1 - h[j] * h[j]) * rate;
      for (const i of seen) for (let j = 0, p = i * H; j < H; j++) net.a[p + j] -= dh[j];
    }
  }
  // One byte a weight, as text.
  const most = (x: Float32Array): number => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0) / 127, scale = [most(net.a), most(net.b)];
  const bytes = Buffer.concat([net.a, net.b].map((x, k) => Buffer.from(Int8Array.from(x, v => Math.round(v / scale[k])).buffer)));
  const weights = { sounds, hidden: H, scale, w: bytes.toString("base64") }, packed = unpack(weights);
  return { read: word => netReads(packed, word), weights };
}

function unpack(s: ReadingWeights): Net {
  const O = s.sounds.length, H = s.hidden, I = inputSize(O), raw = Buffer.from(s.w, "base64"), ints = new Int8Array(raw.buffer, raw.byteOffset, raw.length);
  return { sounds: s.sounds, index: new Map(s.sounds.map((x, i) => [x, i])), H, O, I, a: Float32Array.from(ints.subarray(0, I * H), v => v * s.scale[0]), b: Float32Array.from(ints.subarray(I * H), v => v * s.scale[1]) };
}

let shipped: Net | null = null;
const known = (w: string): string | undefined => Object.prototype.hasOwnProperty.call(SPOKEN_WORDS, w) ? SPOKEN_WORDS[w] : undefined;
const HISS = /[szSZCJ]$/, QUIET = /[ptkfT]$/;

/** The word without a common ending, if what is left is a known word. */
function withEnding(w: string): string | undefined {
  const stem = (cut: number, ...more: string[]): string | undefined => {
    const s = w.slice(0, -cut);
    if (s.length < 2) return undefined;
    for (const add of ["", ...more]) { const k = known(s + add); if (k) return k; }
    return s.length > 3 && s[s.length - 1] === s[s.length - 2] ? known(s.slice(0, -1)) : undefined;
  };
  const plural = (s: string): string => s + (HISS.test(s) ? "@z" : QUIET.test(s) ? "s" : "z");
  let s: string | undefined;
  if (/'s$/.test(w) && (s = stem(2))) return plural(s);
  if (/ies$/.test(w) && (s = known(w.slice(0, -3) + "y"))) return `${s}z`;
  if (/ied$/.test(w) && (s = known(w.slice(0, -3) + "y"))) return `${s}d`;
  if (/[^s]s$/.test(w) && (s = stem(1))) return plural(s);
  if (/es$/.test(w) && (s = stem(2))) return plural(s);
  if (/ed$/.test(w) && (s = stem(2, "e"))) return s + (/[td]$/.test(s) ? "@d" : /[pkfTsSC]$/.test(s) ? "t" : "d");
  if (/ing$/.test(w) && (s = stem(3, "e"))) return `${s}iN`;
  if (/ly$/.test(w) && (s = stem(2))) return s.replace(/l$/, "") + "lE";
  if (/er$/.test(w) && (s = stem(2, "e"))) return `${s}R`;
  if (/est$/.test(w) && (s = stem(3, "e"))) return `${s}ist`;
  if (/ness$/.test(w) && (s = stem(4))) return `${s}n@s`;
  if (/ful$/.test(w) && (s = stem(3))) return `${s}f@l`;
  if (/less$/.test(w) && (s = stem(4))) return `${s}l@s`;
  if (/^un/.test(w) && (s = known(w.slice(2)))) return `un${s}`;
  // Two known words written as one: notebook, sunlight.
  for (let i = 3; i <= w.length - 3; i++) { const a = known(w.slice(0, i)), b = known(w.slice(i)); if (a && b) return (/'/.test(a) ? a : a.replace(new RegExp(`[${VOWELS}]`), v => `'${v}`)) + b.replace("'", ""); }
  return undefined;
}
/** Adds the mark an ending gave a second beat: walk'ed stays one beat, but "waited" needs its first beat marked. */
const marked = (s: string): string => s.includes("'") || [...s].filter(isVowel).length < 2 ? s : s.replace(new RegExp(`[${VOWELS}]`), v => `'${v}`);

/** How a word (letters and apostrophes) sounds. `net: false` leaves the net out and spells unknown words by the rules. */
export function soundsOf(word: string, opts: { net?: boolean } = {}): string {
  const w = word.toLowerCase().replace(/\u2019/g, "'").replace(/[^a-z']/g, "").replace(/^'+|'+$/g, "");
  if (!w) return "";
  const k = known(w) ?? withEnding(w);
  if (k) return marked(k);
  if (opts.net === false) return marked(bySpellingRules(w).join(""));
  return netReads(shipped ??= unpack(READING_WEIGHTS), w);
}
