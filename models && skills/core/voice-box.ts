/**
 * The voice box: turns written text into sound in any of a lot of voices. Own code, no speech library, no recordings of
 * anyone: every voice is a set of numbers for one model of a throat and mouth.
 *
 *   text -> sentences -> words (numbers, money, times and short forms written out) -> sounds (reading-net.ts)
 *        -> how long, how high and where the mouth is for each sound -> 16-bit sound
 *
 * The throat is a pulse at the voice's pitch (plus breath), the mouth is five resonances in a row that glide from one
 * sound to the next, and hisses and pops are shaped noise beside it. It is clearly a machine speaking. The same text and
 * voice always give the same bytes.
 */
import { VOWELS, soundsOf } from "./reading-net.js";

export const VOICE_RATE = 16_000;

/** What makes a voice. [lowest, highest, usual] of each. */
export const VOICE_DIALS = {
  pitch: [55, 420, 120], // Hz
  size: [0.75, 1.45, 1], // how small the mouth is: high = small, like a child
  speed: [0.5, 2, 1],
  melody: [0, 2.5, 1], // how much the pitch moves
  breath: [0, 1, 0.12],
  rough: [0, 1, 0.05],
  bright: [0, 1, 0.5],
  wobble: [0, 1, 0],
  whisper: [0, 1, 0],
  robot: [0, 1, 0],
  echo: [0, 1, 0],
} as const;
export type VoiceDial = keyof typeof VOICE_DIALS;
export type VoiceDials = Record<VoiceDial, number>;
export interface Voice { id: string; name: string; about: string; group: string; dials: VoiceDials }

const DIALS = Object.keys(VOICE_DIALS) as VoiceDial[];
/** Any numbers made into a full, in-range set of dials. */
export function dialsOf(raw: unknown): VoiceDials {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(DIALS.map(d => {
    const [lo, hi, usual] = VOICE_DIALS[d], v = r[d] === undefined || r[d] === null || r[d] === "" ? NaN : Number(r[d]);
    return [d, Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : usual];
  })) as VoiceDials;
}

// group | name | about | pitch size speed melody breath rough bright wobble whisper robot echo
export const VOICES: Voice[] = `
Everyday|Ash|Even and clear|118 1 1 1 .1 .05 .5
Everyday|Rowan|Warm and low|98 .96 .95 .9 .12 .06 .35
Everyday|Juniper|Bright and friendly|205 1.16 1.02 1.2 .14 .03 .6
Everyday|Wren|Light and quick|228 1.19 1.15 1.15 .12 .03 .7
Everyday|Sage|Calm and slow|185 1.13 .86 .8 .2 .03 .4
Everyday|Flint|Firm and plain|108 .98 1.05 .7 .05 .1 .65
Everyday|Marlow|Soft and thoughtful|132 1.03 .92 .85 .25 .04 .35
Everyday|Clover|Cheerful|238 1.17 1.08 1.6 .1 .03 .65
Everyday|Birch|In the middle|155 1.07 1 1 .12 .04 .5
Everyday|Linden|Smooth and even|172 1.1 .97 .75 .1 .02 .45
Low|Boulder|Very deep|72 .88 .88 .8 .08 .12 .35
Low|Harbor|Deep and slow|84 .92 .84 .9 .15 .08 .3
Low|Oak|Deep and steady|90 .93 .96 .65 .06 .06 .45
Low|Ember|Low and smoky|94 .96 .92 .9 .35 .3 .3
Low|Gravel|Low and rough|86 .94 .95 .85 .15 .75 .5
High|Pip|Small and high|310 1.32 1.1 1.4 .1 .03 .6
High|Sparrow|A child reading|285 1.28 .95 1.3 .14 .05 .55
High|Minnow|Tiny|360 1.42 1.12 1.3 .08 .03 .65
High|Bell|High and clear|262 1.2 .98 1.1 .06 .01 .75
High|Kite|High and excited|290 1.22 1.25 2.1 .1 .04 .7
Quiet|Hush|A whisper|120 1.02 .92 .8 .4 0 .5 0 1
Quiet|Moth|A higher whisper|200 1.17 .95 .8 .4 0 .55 0 1
Quiet|Willow|Half a whisper|190 1.13 .9 .8 .6 .02 .4 0 .45
Quiet|Dusk|A bedtime story|104 .98 .76 .9 .4 .05 .22
Quiet|Drift|Sleepy|126 1.02 .68 .5 .45 .08 .2
Old and rough|Elder|Old and shaky|138 1 .82 1 .3 .4 .4 .6
Old and rough|Thistle|Old, high and shaky|215 1.13 .84 1.1 .3 .35 .5 .65
Old and rough|Rasp|Hoarse|125 1 .96 .9 .5 .8 .5
Old and rough|Captain|Rough and loud|102 .95 .92 1.5 .1 .6 .75
Fast and slow|Dash|Very fast|140 1.03 1.7 .9 .08 .04 .6
Fast and slow|Auction|Fast and lively|150 1.02 1.55 1.9 .06 .1 .65
Fast and slow|Tortoise|Very slow and clear|112 .99 .6 .9 .08 .05 .5
Fast and slow|News|Crisp and brisk|116 .99 1.14 1.25 .04 .04 .7
Machines|Bolt|A flat robot|110 1 .96 0 0 0 .8 0 0 .35
Machines|Chrome|A ringing robot|140 1.05 1 .15 0 0 .8 0 0 .85
Machines|Beacon|A small helper robot|250 1.28 1.08 .3 0 0 .8 0 0 .4
Machines|Retro|An old computer|100 .97 .9 .1 0 0 1
Machines|Core|A big machine|68 .85 .85 .15 .05 .1 .6 0 0 .5 .3
Characters|Giant|Huge and slow|58 .76 .72 .9 .1 .25 .35 0 0 0 .15
Characters|Goblin|Small and scratchy|190 1.36 1.12 2 .15 .85 .7
Characters|Ghost|Far away|165 1.05 .74 1.3 .7 .05 .3 .8 .4 0 .8
Characters|Cavern|In a big cave|105 .97 .86 1 .1 .05 .45 0 0 0 1
Characters|Opera|Sings its words|175 .98 .72 2.4 .08 0 .65 1
Characters|Imp|Quick and squeaky|400 1.36 1.35 2.2 .05 .1 .7
Characters|Wizard|Old and grand|92 .94 .78 1.7 .2 .3 .4 .3 0 0 .3
Characters|Alien|Not from here|230 .8 1 2 .05 0 .7 .5 0 .6 .1
`.trim().split("\n").map(line => {
  const [group, name, about, nums] = line.split("|"), v = nums.split(" ").map(Number);
  return { id: name.toLowerCase(), name, about, group, dials: dialsOf(Object.fromEntries(DIALS.map((d, i) => [d, v[i]]))) };
});
export const DEFAULT_VOICE = "ash";

/** Any whole number is a voice of its own, always the same one: voice 1 to 999,999,999. */
export function numberedVoice(n: number): Voice {
  let s = (Math.imul(n, 2654435761) ^ 0x9e3779b9) >>> 0;
  const r = (): number => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const size = 0.86 + 0.5 * r(), pitch = 95 * (size / 0.95) ** 3 * 2 ** (r() * 0.8 - 0.4), rare = (p: number): number => r() < p ? r() : 0;
  return { id: `n${n}`, name: `Voice ${n}`, about: "Made from its number", group: "By number", dials: dialsOf({ size, pitch, speed: 0.8 + 0.45 * r(), melody: 0.4 + 1.4 * r(), breath: 0.45 * r() ** 2, rough: rare(0.3) * 0.8, bright: 0.25 + 0.55 * r(), wobble: rare(0.12), whisper: 0, robot: rare(0.08), echo: rare(0.08) * 0.6 }) };
}

/** A built-in voice by its id or name, or a numbered one ("n42"). */
export function findVoice(id: string): Voice | null {
  const key = id.trim().toLowerCase(), num = /^n([1-9]\d{0,8})$/.exec(key);
  return num ? numberedVoice(Number(num[1])) : VOICES.find(v => v.id === key) ?? null;
}

// ---- What is said ------------------------------------------------------------------------------------------------

const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "zero ten twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
/** A whole number in words; past the trillions, digit by digit. */
export function numberWords(digits: string): string {
  const d = digits.replace(/^0+(?=\d)/, "");
  if (d.length > 15 || (digits.length > 1 && digits[0] === "0")) return [...digits].map(c => ONES[Number(c)]).join(" ");
  const small = (n: number): string => n < 20 ? ONES[n] : n < 100 ? TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : "") : `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${small(n % 100)}` : ""}`;
  let n = Number(d);
  if (n < 1000) return small(n);
  const out: string[] = [];
  for (const [size, name] of [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"], [1e3, "thousand"]] as const) if (n >= size) { out.push(`${small(Math.floor(n / size))} ${name}`); n %= size; }
  if (n) out.push(small(n));
  return out.join(" ");
}
const ORDINAL: Record<string, string> = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };
const ordinalWords = (d: string): string => numberWords(d).replace(/\w+$/, w => ORDINAL[w] ?? (w.endsWith("y") ? `${w.slice(0, -1)}ieth` : `${w}th`));
const plainNumber = (s: string): string => { const [whole, part] = s.replace(/,/g, "").split("."); return numberWords(whole) + (part ? ` point ${[...part].map(c => ONES[Number(c)]).join(" ")}` : ""); };
const yearWords = (y: string): string => { const a = y.slice(0, 2), b = y.slice(2); return b === "00" ? `${numberWords(a)} hundred` : `${numberWords(a)} ${b[0] === "0" ? `oh ${ONES[Number(b[1])]}` : numberWords(b)}`; };
const SHORT: Record<string, string> = { dr: "doctor", mr: "mister", mrs: "missus", ms: "miss", vs: "versus", etc: "et cetera", st: "street", approx: "about", min: "minutes", kg: "kilograms", km: "kilometers", mb: "megabytes", gb: "gigabytes", mph: "miles per hour", hz: "hertz" };
const SIGNS: Record<string, string> = { "%": "percent", "&": "and", "+": "plus", "=": "equals", "@": "at", "°": "degrees", "×": "times", "÷": "divided by", "€": "euros", "£": "pounds", "$": "dollars" };
const SPELLED: Record<string, string> = Object.fromEntries("a:A b:bE c:sE d:dE e:E f:ef g:JE h:AC i:I j:JA k:kA l:el m:em n:en o:O p:pE q:kyU r:or s:es t:tE u:yU v:vE w:d'ub@lyU x:eks y:wI z:zE".split(" ").map(x => [x[0], x.slice(2)]));
/** Small words said without weight. */
const WEAK = new Set("the a an of to and in is it that was for on are as with his they at be this from or had by but not what all were we when your can said there use each which she do how their if will up other about out many then them these so some her would make like him into has two more no way could my than been its who now did get may you i he me us our am just because".split(" "));

export interface Said { text: string; sounds: string[]; words: string[]; end: "." | "?" | "!" | "," | ";" }

/** The text cut into phrases, each with its words and how they sound. */
export function phrasesOf(raw: string, opts: { net?: boolean } = {}): Said[] {
  const text = raw.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[\u2018\u2019]/g, "'").replace(/[\u2013\u2014]/g, ", ").replace(/\u2026/g, ". ")
    .replace(/\b(e\.g|i\.e)\./gi, m => /^e/i.test(m) ? "for example" : "that is")
    .replace(/\b(dr|mr|mrs|ms|vs|etc|st|approx)\./gi, (_, w: string) => SHORT[w.toLowerCase()])
    .replace(/([$€£])\s?(\d[\d,]*)(?:\.(\d\d))?(\s(?:hundred|thousand|million|billion|trillion))?\b/g, (_, s: string, n: string, c: string | undefined, big: string | undefined) => {
      const one = n === "1" && !big, name = { $: "dollar", "€": "euro", "£": "pound" }[s]!, cents = s === "£" ? (c === "01" ? "penny" : "pence") : c === "01" ? "cent" : "cents";
      return ` ${plainNumber(n)}${big ?? ""} ${name}${one ? "" : "s"}${c && c !== "00" ? ` and ${numberWords(String(Number(c)))} ${cents}` : ""} `;
    })
    .replace(/\b(\d{1,2}):([0-5]\d)(?!\d)/g, (_, h: string, m: string) => ` ${numberWords(String(Number(h)))} ${m === "00" ? "o'clock" : m[0] === "0" ? `oh ${ONES[Number(m[1])]}` : numberWords(m)} `)
    .replace(/\b(\d+)(st|nd|rd|th)\b/gi, (_, n: string) => ` ${ordinalWords(n)} `)
    .replace(/(^|[^\w.,])(1[1-9]\d\d|20[1-9]\d)(?![\d.,]*\d|\s?%)/g, (_, b: string, y: string) => `${b} ${yearWords(y)} `)
    .replace(/(^|[\s(])-(?=\d)/g, "$1 minus ")
    .replace(/\d[\d,]*\d(?:\.\d+)?|\d+(?:\.\d+)?/g, n => ` ${plainNumber(n)} `)
    .replace(/[%&+=@°×÷€£$]/g, s => ` ${SIGNS[s]} `);
  const out: Said[] = [];
  let words: string[] = [], sounds: string[] = [];
  const close = (end: Said["end"]): void => { if (words.length) out.push({ text: words.join(" "), words, sounds, end }); else if (out.length && /[,;]/.test(out[out.length - 1].end)) out[out.length - 1].end = end; words = []; sounds = []; };
  // A dot inside a name (main.ts) is not the end of a sentence.
  for (const m of text.matchAll(/[A-Za-z][A-Za-z']*|([.!?])(?=[\s"')\]]|$)|[,;:()\n]|\.(?=\w)/g)) {
    const t = m[0];
    if (m[1]) { close(t as Said["end"]); continue; }
    if (t === ".") { words.push("dot"); sounds.push(soundsOf("dot")); continue; }
    if (t === "\n") { close("."); continue; }
    if (/^[,;:()]$/.test(t)) { close(t === "," || t === "(" || t === ")" ? "," : ";"); continue; }
    // Two names in one, like NeuroClaw, are said one after the other.
    const joined = /^[A-Z]?[a-z]{2,}(?:[A-Z][a-z]{2,})+$/.test(t) ? t.match(/[A-Z]?[a-z]+/g)! : null;
    if (joined) { words.push(t); sounds.push(joined.map(w => soundsOf(w, opts)).join("").replace(/'(?=.*')/g, "")); continue; }
    const lower = t.toLowerCase(), long = SHORT[lower];
    if (long && lower !== "st" && lower !== "min") { for (const w of long.split(" ")) { words.push(w); sounds.push(soundsOf(w, opts)); } continue; }
    // Short capitals and words with no vowel are spelled out: CPU, html.
    const spell = (/^[A-Z]{2,5}$/.test(t) && !WEAK.has(lower) && (t.length < 4 || !/[AEIOUY]/.test(t))) || (/^[^aeiouy']{1,6}$/i.test(t)) || (t.length === 1 && lower !== "a" && lower !== "i");
    words.push(t);
    sounds.push(spell ? [...lower].map((c, i) => i === t.length - 1 && t.length > 1 ? SPELLED[c].includes("'") ? SPELLED[c] : SPELLED[c].replace(new RegExp(`[${VOWELS}]`), v => `'${v}`) : SPELLED[c].replace("'", "")).join("") : soundsOf(t, opts));
  }
  close(".");
  return out;
}

// ---- Where the mouth is ------------------------------------------------------------------------------------------

interface Sound { f: [number, number, number]; to?: [number, number, number]; ms: number; voice: number; hiss?: [number, number, number]; pop?: [number, number, number]; nasal?: boolean; breathy?: boolean }
type F = [number, number, number];
const v = (ms: number, f: F, to?: F): Sound => ({ f, to, ms, voice: 1 });
// hiss and pop: [middle of the noise in Hz, how wide, how loud].
const SOUNDS: Record<string, Sound> = {
  a: v(155, [670, 1720, 2430]), e: v(125, [540, 1810, 2500]), i: v(105, [400, 1960, 2570]), o: v(155, [740, 1120, 2470]), u: v(115, [630, 1210, 2420]), "@": v(65, [500, 1430, 2470]),
  A: v(165, [490, 1880, 2540], [330, 2210, 2760]), E: v(145, [290, 2270, 2960]), I: v(185, [730, 1180, 2480], [380, 2010, 2600]), O: v(165, [540, 940, 2370], [350, 790, 2290]), U: v(145, [310, 900, 2250]),
  c: v(165, [580, 860, 2440]), Q: v(105, [450, 1040, 2250]), W: v(190, [730, 1250, 2470], [400, 860, 2270]), Y: v(200, [540, 860, 2420], [360, 1920, 2520]), R: v(145, [480, 1340, 1680]),
  w: { f: [290, 640, 2200], ms: 65, voice: 0.6 }, y: { f: [280, 2150, 2950], ms: 60, voice: 0.6 }, r: { f: [330, 1080, 1480], ms: 70, voice: 0.65 }, l: { f: [350, 1080, 2750], ms: 65, voice: 0.6 },
  m: { f: [270, 1050, 2150], ms: 75, voice: 0.42, nasal: true }, n: { f: [270, 1550, 2550], ms: 65, voice: 0.42, nasal: true }, N: { f: [270, 2050, 2650], ms: 85, voice: 0.42, nasal: true },
  h: { f: [500, 1500, 2500], ms: 65, voice: 0, breathy: true },
  s: { f: [320, 1650, 2600], ms: 110, voice: 0, hiss: [5600, 1900, 0.3] }, z: { f: [280, 1650, 2600], ms: 80, voice: 0.3, hiss: [5600, 1900, 0.16] },
  S: { f: [320, 1850, 2500], ms: 115, voice: 0, hiss: [2900, 1300, 0.3] }, Z: { f: [280, 1850, 2500], ms: 80, voice: 0.3, hiss: [2900, 1300, 0.16] },
  f: { f: [330, 1050, 2200], ms: 100, voice: 0, hiss: [4200, 6000, 0.1] }, v: { f: [280, 1050, 2200], ms: 60, voice: 0.4, hiss: [4200, 6000, 0.035] },
  T: { f: [330, 1350, 2550], ms: 95, voice: 0, hiss: [5200, 4500, 0.085] }, D: { f: [290, 1350, 2550], ms: 45, voice: 0.42, hiss: [5200, 4500, 0.025] },
  p: { f: [330, 850, 2150], ms: 75, voice: 0, pop: [900, 1500, 0.2] }, b: { f: [260, 850, 2150], ms: 65, voice: 0.12, pop: [800, 1400, 0.12] },
  t: { f: [330, 1750, 2650], ms: 65, voice: 0, pop: [4300, 2600, 0.28] }, d: { f: [260, 1750, 2650], ms: 55, voice: 0.12, pop: [3900, 2600, 0.15] },
  k: { f: [330, 1950, 2450], ms: 75, voice: 0, pop: [1900, 900, 0.3] }, g: { f: [260, 1950, 2450], ms: 60, voice: 0.12, pop: [1900, 900, 0.17] },
  C: { f: [320, 1850, 2550], ms: 55, voice: 0, pop: [3100, 1500, 0.3], hiss: [3000, 1400, 0.28] }, J: { f: [270, 1850, 2550], ms: 45, voice: 0.12, pop: [3000, 1500, 0.18], hiss: [3000, 1400, 0.16] },
};
const STOPS = "pbtdkgCJ", UNVOICED = "ptkfTsSCh";

/** One step of 5 ms: pitch, three resonances, and how loud each source is. */
interface Track { hz: number[]; f: [number[], number[], number[]]; voice: number[]; breath: number[]; hiss: number[]; hissAt: number[]; hissWide: number[]; nasal: number[] }
const STEP = 0.005;

function track(phrases: Said[], d: VoiceDials, most: number): Track {
  const t: Track = { hz: [], f: [[], [], []], voice: [], breath: [], hiss: [], hissAt: [], hissWide: [], nasal: [] };
  let at: F = [500, 1500, 2500], hissAt = 4000, hissWide = 3000;
  const add = (ms: number, f: F, g: { voice?: number; breath?: number; hiss?: [number, number, number]; nasal?: boolean }, to: F = f): void => {
    const n = Math.max(1, Math.round(ms / 1000 / STEP / d.speed));
    if (g.hiss) [hissAt, hissWide] = g.hiss;
    for (let i = 0; i < n && t.voice.length < most; i++) {
      const x = n < 2 ? 0 : i / (n - 1), glide = Math.min(1, Math.max(0, (x - 0.25) / 0.6));
      for (let k = 0; k < 3; k++) t.f[k].push(f[k] + (to[k] - f[k]) * glide);
      t.voice.push(g.voice ?? 0); t.breath.push(g.breath ?? 0); t.hiss.push(g.hiss?.[2] ?? 0); t.hissAt.push(hissAt); t.hissWide.push(hissWide); t.nasal.push(g.nasal ? 1 : 0);
    }
    at = to;
  };
  add(40, at, {});
  let newSentence = true, last = 0;
  phrases.forEach((p, pi) => {
    const start = t.voice.length, peaks: { step: number; up: number }[] = [];
    // The last word with weight in the phrase is said the longest and moves the most.
    let main = p.words.length - 1;
    for (let i = p.words.length - 1; i >= 0; i--) if (!WEAK.has(p.words[i].toLowerCase())) { main = i; break; }
    if (start >= most) return;
    p.sounds.forEach((said, wi) => {
      const weak = WEAK.has(p.words[wi].toLowerCase()) && wi !== main, s = [...said.replace(/'/g, "")], mark = said.indexOf("'");
      const beats = s.filter(c => VOWELS.includes(c)).length, final = wi === p.sounds.length - 1;
      s.forEach((c, i) => {
        const snd = SOUNDS[c];
        if (!snd) return;
        const next = s[i + 1] ?? p.sounds[wi + 1]?.replace("'", "")[0] ?? "", strong = VOWELS.includes(c) && !weak && (beats === 1 || i === mark);
        if (VOWELS.includes(c)) {
          let ms = snd.ms * (strong ? 1.08 : weak ? 0.68 : 0.78);
          if (UNVOICED.includes(next) && i + 1 < s.length) ms *= 0.8;
          if (final && !s.slice(i + 1).some(x => VOWELS.includes(x))) ms *= 1.4;
          if (strong) peaks.push({ step: t.voice.length + Math.round(ms / 2000 / STEP / d.speed), up: wi === main ? 1 : 0.55 });
          // A weak vowel is said nearer the middle of the mouth.
          const lax = (f: F): F => weak && s.length > 1 ? [f[0] * 0.8 + 100, f[1] * 0.8 + 290, f[2] * 0.8 + 495] : f;
          add(ms, lax(snd.f), { voice: strong ? 1 : 0.8 }, snd.to && lax(snd.to));
          return;
        }
        const f: F = snd.breathy || ((c === "k" || c === "g") && next) ? kissed(c, SOUNDS[next] ?? snd, snd) : snd.f;
        if (STOPS.includes(c)) {
          add(snd.ms, f, { voice: snd.voice });
          // At the very end of a phrase the mouth opens again only a little.
          add(c === "C" || c === "J" ? 10 : 12, f, { hiss: snd.pop, voice: snd.voice });
          if (snd.hiss) add(c === "C" ? 65 : 45, f, { hiss: snd.hiss, voice: snd.voice });
          // p, t and k let out a puff before a vowel starts, but not after an s.
          if ("ptk".includes(c) && s[i - 1] !== "s" && next && (VOWELS.includes(next) || "lrwy".includes(next))) add(i === 0 || i === mark - 1 ? 45 : 18, SOUNDS[next].f, { breath: 0.3 });
          return;
        }
        add(snd.ms * (final && i === s.length - 1 ? 1.25 : s[i + 1] && !VOWELS.includes(s[i + 1]) ? 0.85 : 1), f, { voice: snd.voice, hiss: snd.hiss, nasal: snd.nasal, breath: snd.breathy ? 0.5 : 0 });
      });
    });
    const end = t.voice.length, asks = p.end === "?" && !/^(what|why|who|whom|whose|when|where|which|how)$/i.test(p.words[0]);
    // The pitch: falls slowly through the sentence, rises on the strong beats, and ends down (or up for a yes or no question).
    const from = newSentence ? 1.1 : 1.04, closing = p.end === "." || p.end === "!" || p.end === "?" || pi === phrases.length - 1;
    const tail = Math.min(end - start, Math.round(0.32 / STEP / d.speed));
    for (let i = start; i < end; i++) {
      const x = (i - start) / Math.max(1, end - start);
      let up = from - 0.16 * x - 1;
      for (const k of peaks) { const far = (i - k.step) * STEP * d.speed / 0.09; if (Math.abs(far) < 4) up += 0.17 * k.up * (p.end === "!" ? 1.5 : 1) * Math.exp(-far * far / 2); }
      const near = Math.max(0, 1 - (end - i) / tail);
      up += near * near * (asks ? 0.42 : closing ? -0.16 : 0.07);
      t.hz.push(d.pitch * Math.max(0.5, 1 + up * d.melody));
    }
    newSentence = closing; last = t.hz[t.hz.length - 1] ?? d.pitch;
    add({ ",": 130, ";": 220, ".": 330, "!": 330, "?": 360 }[p.end], at, {});
  });
  while (t.hz.length < t.voice.length) t.hz.push(last || d.pitch);
  return t;
}
/** h takes the mouth of the vowel after it; k and g are made where that vowel is. */
function kissed(c: string, next: Sound, own: Sound): F {
  if (c === "h") return next.f;
  return next.f[1] > 1500 ? [own.f[0], 2250, 2850] : [own.f[0], Math.max(1000, next.f[1] + 250), 2250];
}

/** A running average: turns steps into glides. */
function smooth(x: number[], half: number): Float64Array {
  const n = x.length, sum = new Float64Array(n + 1), out = new Float64Array(n);
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + x[i];
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - half), b = Math.min(n, i + half + 1); out[i] = (sum[b] - sum[a]) / (b - a); }
  return out;
}

/** The sound of a text in one voice as samples from -1 to 1, or null when there is nothing to say. */
export function speak(raw: string, dials: VoiceDials, opts: { rate?: number; maxSeconds?: number; net?: boolean } = {}): Float32Array | null {
  const phrases = phrasesOf(raw, opts), rate = opts.rate ?? VOICE_RATE, most = Math.max(1, Math.floor((opts.maxSeconds ?? 120) / STEP));
  if (!phrases.length) return null;
  const d = dialsOf(dials), t = track(phrases, d, most), steps = t.voice.length, per = Math.round(rate * STEP);
  const half = Math.max(2, Math.round(5 / d.speed));
  const f = t.f.map(x => smooth(x, half)), voice = smooth(t.voice, 1), breath = smooth(t.breath, 1), hiss = smooth(t.hiss, 1), hz = smooth(t.hz.slice(0, steps), 3), nasal = smooth(t.nasal, 1);
  const out = new Float32Array(steps * per), whisper = d.whisper, top = rate / 2 * 0.95;
  let seed = 0x2545f491, phase = 0, wobble = 0, ring = 0, jitter = 0, soft = 1, tilt = 0, odd = false, before = 0;
  const noise = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2147483648 - 1; };
  // Five resonances in a row for the mouth, two for the hiss: a, b, c and two past values each.
  const R = 7, A = new Float64Array(R), B = new Float64Array(R), C = new Float64Array(R), y1 = new Float64Array(R), y2 = new Float64Array(R);
  const tune = (k: number, hzAt: number, wide: number): void => { const r = Math.exp(-Math.PI * wide / rate); C[k] = -r * r; B[k] = 2 * r * Math.cos(2 * Math.PI * Math.min(top, hzAt) / rate); A[k] = 1 - B[k] - C[k]; };
  /** The same, made as loud at its middle wherever that is. */
  const even = (k: number, hzAt: number, wide: number): void => { tune(k, hzAt, wide); const r = Math.exp(-Math.PI * wide / rate); A[k] = (1 - r) * Math.sqrt(1 - 2 * r * Math.cos(4 * Math.PI * hzAt / rate) + r * r) * Math.sqrt(2000 / wide); };
  const open = 0.62 - 0.12 * d.bright, dull = 0.6 - 0.55 * d.bright;
  for (let s = 0, n = 0; s < steps; s++) {
    const loose = 1 + 0.8 * whisper + 0.5 * d.breath;
    tune(0, f[0][s] * d.size, (65 + 60 * nasal[s]) * loose); tune(1, f[1][s] * d.size, (95 + 130 * nasal[s]) * loose); tune(2, f[2][s] * d.size, (140 + 150 * nasal[s]) * loose);
    tune(3, 3500 * d.size, 250); tune(4, 4600 * d.size, 350);
    const mid = Math.min(rate / 2 * 0.85, t.hissAt[s] * (0.6 + 0.4 * d.size)); even(5, mid, t.hissWide[s]); even(6, mid * 1.08, t.hissWide[s] * 1.4);
    const v0 = voice[s], v1 = voice[Math.min(steps - 1, s + 1)], b0 = breath[s], b1 = breath[Math.min(steps - 1, s + 1)], h0 = hiss[s], h1 = hiss[Math.min(steps - 1, s + 1)], p0 = hz[s];
    for (let i = 0; i < per; i++, n++) {
      const x = i / per, loud = v0 + (v1 - v0) * x;
      wobble += 5.4 / rate; if (wobble > 1) wobble -= 1;
      const step = p0 * (1 + 0.055 * d.wobble * Math.sin(6.2831853 * wobble) + jitter) / rate;
      phase += step;
      if (phase >= 1) {
        phase -= 1; odd = !odd;
        jitter = noise() * (0.006 + 0.07 * d.rough);
        soft = 1 - (odd ? 0.45 * d.rough : 0) - 0.12 * d.rough * Math.abs(noise());
      }
      // Air through the throat: opens slowly, shuts fast. What the ear hears is how fast it changes.
      const q = phase / open, air = q < 1 ? 6.75 * q * q * (1 - q) : 0, buzz = (air - before) / Math.max(1e-4, step) * 0.16 * soft; before = air;
      tilt += (1 - dull) * (buzz - tilt);
      const hush = noise();
      let y = loud * ((1 - whisper) * (tilt + d.breath * 0.22 * hush * (0.35 + air)) + whisper * 0.33 * hush) + (b0 + (b1 - b0) * x) * hush * 0.6;
      for (let k = 0; k < 5; k++) { const z = A[k] * y + B[k] * y1[k] + C[k] * y2[k]; y2[k] = y1[k]; y1[k] = z; y = z; }
      let w = (h0 + (h1 - h0) * x) * noise();
      for (let k = 5; k < 7; k++) { const z = A[k] * w + B[k] * y1[k] + C[k] * y2[k]; y2[k] = y1[k]; y1[k] = z; w = z; }
      y += w * HISS;
      if (d.robot > 0) { ring += 62 / rate; if (ring > 1) ring -= 1; y *= 1 - d.robot * 0.75 + d.robot * 0.75 * Math.sin(6.2831853 * ring); }
      out[n] = y;
    }
  }
  if (d.echo > 0) for (const [ms, g] of [[90, 0.45], [170, 0.32], [290, 0.22]]) { const lag = Math.round(rate * ms / 1000); for (let i = lag; i < out.length; i++) out[i] += out[i - lag] * g * d.echo * 0.7; }
  for (let i = 1, last = 0, keep = 0; i < out.length; i++) { keep = out[i] - last + 0.995 * keep; last = out[i]; out[i] = keep; } // no standing offset
  out[0] = 0;
  // Every voice ends up about as loud as the next: level by the average, and round off the few highest peaks.
  let sum = 0, loudPart = 0;
  for (const x of out) if (x * x > 1e-9) { sum += x * x; loudPart++; }
  if (!loudPart) return null;
  const gain = 0.17 / Math.sqrt(sum / loudPart);
  for (let i = 0; i < out.length; i++) out[i] = 0.9 * Math.tanh(out[i] * gain / 0.9);
  return out;
}
/** How loud the hisses are beside the voice. */
const HISS = 4.6;

/** Samples as a 16-bit, one-channel WAV file. */
export function wavOf(samples: Float32Array, rate = VOICE_RATE): Buffer {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write("RIFF", 0, "ascii"); b.writeUInt32LE(b.length - 8, 4); b.write("WAVEfmt ", 8, "ascii");
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36, "ascii"); b.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return b;
}
