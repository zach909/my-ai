/**
 * What the command neurons of a loop (loop-neurons.ts) are taught on: small documents, jobs in them, and at every step
 * the one command that comes next. A job is a list of goals; each goal knows its own commands, and they are carried out
 * for real on the document (command-loop.ts), so every row is a moment a loop can really be in.
 *
 * Held-out jobs use wordings, words and documents that teaching never sees. Made by code from the lists below; nothing
 * from outside this repository.
 */
import { DOCUMENT_COMMANDS, SharedDocument, type LoopCommand, type LoopView } from "../command-loop.js";

/** One moment of a loop: what it sees, and the command that comes next. */
export interface LoopMoment { view: LoopView; command: string; input: Record<string, unknown>; /** Which job it is part of. */ job: number }
/** A whole job: where it starts, and where the document, the cursor and what was said must be at the end. */
export interface LoopJob { job: string; text: string; row: number; /** The character it starts at; left out: the first. */ col?: number; want: string; end: { row: number; col: number }; said: string[]; commands: string[] }

type Random = () => number;
export function randomFrom(seed: number): Random {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const one = <T>(r: Random, list: readonly T[]): T => list[Math.floor(r() * list.length)];

interface Words { lines: string[][]; add: string[]; word: string[] }
/** Each list is one kind of document; its lines share no first words, so "the line about X" is one line. */
const TEACH: Words = {
  lines: [
    ["buy milk", "wash the car", "call the plumber", "pay the rent", "water the plants", "feed the cat", "clean the kitchen", "book the dentist"],
    ["Eggs: 12", "Flour: 500 g", "Butter: 250 g", "Sugar: 100 g", "Salt: a pinch", "Vanilla: one spoon", "Cream: 200 ml"],
    ["Monday we travel to the coast.", "Tuesday the museum is open late.", "Wednesday is a rest day.", "Thursday we hike in the hills.", "Friday we drive home.", "Saturday the market opens."],
    ["name = garden", "port = 8080", "color = green", "size = large", "retries = 3", "debug = off", "timeout = 30"],
    ["The river rose in the night.", "A fox crossed the frozen field.", "Smoke drifted over the village.", "Nobody heard the bell.", "Lanterns moved along the wall."],
  ],
  add: ["buy bread", "remember the keys", "call Anna at noon", "Total: 7", "The end.", "mode = fast", "pack the tent", "ask about the price", "Snow fell before dawn.", "check the lights"],
  word: ["very", "new", "old", "small", "quiet", "red", "early", "second", "warm", "long"],
};
const HELD: Words = {
  lines: [
    ["send the invoice", "print the tickets", "fix the bicycle", "return the books", "order new shoes", "visit grandma"],
    ["Rice: 2 cups", "Onions: 3", "Garlic: 4 cloves", "Tomatoes: 6", "Basil: a handful", "Pepper: some"],
    ["Chapter one starts at sea.", "Chapter two follows the captain.", "Pirates arrive in chapter three.", "An island appears in chapter four.", "Everyone sails home at last."],
    ["host = local", "cache = on", "theme = dark", "volume = 11", "language = french"],
  ],
  add: ["renew the passport", "Olive oil: 1 spoon", "level = high", "The crew cheered.", "bring an umbrella", "Lemon: half"],
  word: ["tiny", "blue", "heavy", "final", "extra", "slow"],
};

type Do = [string, Record<string, unknown>?];
interface Goal { say: string; then: Do[]; /** Words that must not be used by the job's next goal. */ uses: string[] }
/** For each kind of goal: wordings to teach on, and wordings kept out. */
const SAY: Record<string, { teach: string[]; held: string[] }> = {
  delete: { teach: ["Delete the line about {w}.", "Remove the {w} line.", "Take out the line with {w}.", "Get rid of the line that has {w} in it.", "We don't need {w} any more, delete that line."], held: ["Erase the line mentioning {w}.", "Drop {w} from the list."] },
  replace: { teach: ["Change {a} to {b}.", "Replace {a} with {b}.", "It should say {b} and not {a}.", "Swap {a} for {b}.", "Make {a} into {b}."], held: ["Turn {a} into {b}.", "Where it says {a}, put {b} instead."] },
  below: { teach: ["Add the line \"{t}\" after the line about {w}.", "Under the {w} line, write \"{t}\".", "Put \"{t}\" on a new line below {w}.", "After {w} add a line: {t}"], held: ["Insert \"{t}\" right beneath the {w} line.", "\"{t}\" should come directly after {w}."] },
  above: { teach: ["Add the line \"{t}\" before the line about {w}.", "Over the {w} line, write \"{t}\".", "Put \"{t}\" on a new line above {w}.", "Before {w} add a line: {t}"], held: ["Insert \"{t}\" right on top of the {w} line.", "\"{t}\" should come directly before {w}."] },
  last: { teach: ["Add \"{t}\" at the end.", "Write \"{t}\" as the last line.", "At the bottom add: {t}", "Finish the document with \"{t}\"."], held: ["Append \"{t}\".", "Close the text with the line \"{t}\"."] },
  first: { teach: ["Add \"{t}\" at the start.", "Write \"{t}\" as the first line.", "At the top add: {t}", "Begin the document with \"{t}\"."], held: ["Open the text with the line \"{t}\".", "\"{t}\" has to be the very first line."] },
  up: { teach: ["Go up {n}.", "Move up {n}.", "Move the cursor {n} up.", "{n} up, please."], held: ["Climb {n}.", "Take the cursor up by {n}."] },
  down: { teach: ["Go down {n}.", "Move down {n}.", "Move the cursor {n} down.", "{n} down, please."], held: ["Step down {n}.", "Take the cursor down by {n}."] },
  right: { teach: ["Go {k} to the right.", "Move right {k}.", "Move the cursor {k} right."], held: ["Take the cursor right by {k}."] },
  left: { teach: ["Go {k} to the left.", "Move left {k}.", "Move the cursor {k} left."], held: ["Take the cursor left by {k}."] },
  top: { teach: ["Go to the top.", "Move to the first line.", "Back to the beginning of the document."], held: ["Jump to the start of the file."] },
  bottom: { teach: ["Go to the bottom.", "Move to the last line.", "To the end of the document."], held: ["Jump to the end of the file."] },
  type: { teach: ["Put the word {x} in front of {w}.", "Type {x} just before {w}.", "Insert {x} before the word {w}."], held: ["Squeeze the word {x} in ahead of {w}."] },
  tell: { teach: ["Tell me what the {w} line says.", "Read me the line about {w}.", "What does the line with {w} say?"], held: ["Which line is about {w}? Say it to me."] },
};
const KINDS = Object.keys(SAY);
const COUNT = ["one line", "two lines", "three lines"], COUNT_WORDS = ["one word", "two words", "three words"];

/** The word a line is known by: its longest one. */
const known = (line: string): string => (line.match(/[A-Za-z]+/g) ?? [line]).reduce((a, b) => (b.length > a.length ? b : a));

/** One goal for the document as it is now, or null when this kind does not fit it. */
function goal(r: Random, kind: string, doc: SharedDocument, seed: string, w: Words, held: boolean, used: Set<string>): Goal | null {
  const { row, col } = doc.at(seed), n = doc.lines.length, pick = Math.floor(r() * n), line = doc.lines[pick] ?? "", key = known(line);
  const t = one(r, w.add), x = one(r, w.word), k = 1 + Math.floor(r() * 3);
  const fill = (v: Record<string, string>): string => one(r, held ? SAY[kind].held : SAY[kind].teach).replace(/\{(\w)\}/g, (_m, c: string) => v[c]);
  const once = doc.lines.filter((l) => l.toLowerCase().includes(key.toLowerCase())).length === 1;
  const go: Do[] = pick === row ? [] : [["find", { text: key }]];
  if (["delete", "replace", "below", "above", "type", "tell"].includes(kind) && (!once || used.has(key))) return null;
  if (["below", "above", "last", "first"].includes(kind) && (used.has(t) || doc.lines.includes(t))) return null;
  const after = line.slice(col).match(/\S+/g)?.length ?? 0, before = (doc.lines[row] ?? "").slice(0, col).match(/\S+/g)?.length ?? 0;
  const many = (c: string, ok: boolean): Goal | null => (ok ? { say: fill({ n: COUNT[k - 1], k: COUNT_WORDS[k - 1] }), then: Array.from({ length: k }, () => [c] as Do), uses: ["move"] } : null);
  switch (kind) {
    case "delete": return n > 2 ? { say: fill({ w: key }), then: [...go, ["delete"]], uses: [key] } : null;
    case "replace": { const b = one(r, w.word); return line.includes(b) ? null : { say: fill({ a: key, b }), then: [["replace", { old: key, new: b }]], uses: [key, b] }; }
    case "below": return { say: fill({ t, w: key }), then: [...go, ["write", { text: t }]], uses: [key, t] };
    case "above": return { say: fill({ t, w: key }), then: [...go, ["write_above", { text: t }]], uses: [key, t] };
    case "last": return { say: fill({ t }), then: [...(row === n - 1 ? [] : [["bottom"] as Do]), ["write", { text: t }]], uses: [t] };
    case "first": return { say: fill({ t }), then: [...(row === 0 ? [] : [["top"] as Do]), ["write_above", { text: t }]], uses: [t] };
    case "up": return many("up", row - k >= 0);
    case "down": return many("down", row + k < n);
    case "right": return many("right", pick === row && after > k);
    case "left": return many("left", before >= k);
    case "top": return row > 0 ? { say: fill({}), then: [["top"]], uses: ["move"] } : null;
    case "bottom": return row < n - 1 ? { say: fill({}), then: [["bottom"]], uses: ["move"] } : null;
    case "type": { const at = line.indexOf(key); return pick === row && at === col ? null : { say: fill({ x, w: key }), then: [["find", { text: key }], ["type", { text: `${x} ` }]], uses: [key] }; }
    case "tell": return { say: fill({ w: key }), then: [["say", { text: line }]], uses: [key] };
    default: return null;
  }
}

const byName = new Map<string, LoopCommand>(DOCUMENT_COMMANDS.map((c) => [c.name, c]));

/** `count` jobs of one or two goals, and every moment on the way through them. */
export function loopJobs(count: number, o: { seed?: number; held?: boolean } = {}): { jobs: LoopJob[]; moments: LoopMoment[] } {
  const r = randomFrom(o.seed ?? 1), held = o.held === true, w = held ? HELD : TEACH, jobs: LoopJob[] = [], moments: LoopMoment[] = [];
  for (let tries = 0; jobs.length < count && tries < count * 40; tries++) {
    const seed = `run${1 + Math.floor(r() * 4)}`, list = one(r, w.lines).slice();
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    const doc = new SharedDocument(list.slice(0, 3 + Math.floor(r() * 4)).join("\n"));
    doc.move(seed, Math.floor(r() * doc.lines.length));
    // Kinds in turn, so rare commands are taught as often as common ones; to the left needs a place in the line first.
    const kind = KINDS[jobs.length % KINDS.length];
    if (kind === "left") doc.move(seed, doc.at(seed).row, doc.lines[doc.at(seed).row].length);
    const start = { text: doc.text, row: doc.at(seed).row }, goals: Goal[] = [], did: LoopView["did"] = [], used = new Set<string>(), said: string[] = [], rows: LoopMoment[] = [];
    // The goals are planned on a copy, one after the other, so the second fits what the first leaves.
    const plan = new SharedDocument(doc.text), p = doc.at(seed);
    plan.move(seed, p.row, p.col);
    const place = { seed, doc: plan, said: [] as string[] };
    for (const kd of r() < 0.4 ? [kind, one(r, KINDS)] : [kind]) {
      const g = goal(r, kd, plan, seed, w, held, used);
      if (!g) { if (!goals.length) break; continue; }
      if (g.uses.includes("move") && goals.length) continue;
      goals.push(g);
      g.uses.forEach((u) => used.add(u));
      for (const [c, input] of g.then) void byName.get(c)!.run(place, input ?? {});
    }
    if (!goals.length) continue;
    const says = goals.map((g) => g.say), job = says.length > 1 ? `${says[0]} Then: ${says[1]}` : says[0];
    const real = { seed, doc, said }, all: Do[] = [...goals.flatMap((g) => g.then), ["done"]];
    for (const [c, input = {}] of all) {
      const cmd = byName.get(c)!;
      rows.push({ view: { seed, job, did: did.slice(), file: doc.view(seed), line: doc.lines[doc.at(seed).row] ?? "", ring: DOCUMENT_COMMANDS }, command: c, input, job: jobs.length });
      const result = cmd.run(real, input) as string;
      did.push({ code: cmd.input === "none" ? `${c}()` : `${c}(${JSON.stringify(cmd.input === "text" ? input.text : input)})`, ok: true, result });
    }
    // To the left and to the right start from a place in the line; a job of its own always starts at its beginning.
    if (kind !== "left") jobs.push({ job, ...start, want: doc.text, end: { ...doc.at(seed) }, said, commands: all.map(([c]) => c) });
    else jobs.push({ job, ...start, want: doc.text, end: { ...doc.at(seed) }, said, commands: [] });
    moments.push(...rows);
  }
  return { jobs, moments };
}
