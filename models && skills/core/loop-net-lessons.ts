/**
 * Lessons for the loop network (loop-net.ts): small documents, jobs in them, and at every step the one command that comes
 * next with the place of its words in the job. Every job is carried out for real on the document, so every lesson is a
 * moment a loop can really be in. The documents are made of phrases from the texts it is given (this repository's own
 * wiki), so the words are many and the network has to learn where a word stands, not which word it is.
 *
 * The wordings kept out for scoring are those of open-model/loop-neurons-data.ts; none of them is used here.
 */
import { DOCUMENT_COMMANDS, SharedDocument, type LoopView } from "./command-loop.js";
import { LOOP_WORDS, UNSURE, loopBytes, type LoopLesson } from "./loop-net.js";
import type { LoopJob } from "./open-model/loop-neurons-data.js";

type Random = () => number;
const one = <T>(r: Random, list: readonly T[]): T => list[Math.floor(r() * list.length)];

/** Every way to put the parts together: {A} is any of the first list, {B} of the second ... */
const all = (form: string, ...parts: string[][]): string[] =>
  parts.reduce((forms, list, i) => forms.flatMap((f) => (f.includes(`{${"ABCD"[i]}}`) ? list.map((x) => f.replace(`{${"ABCD"[i]}}`, x)) : [f])), [form]);

/** Ways to name a line by words on it, and to name a new line. */
const LINE = ["{w}", "the {w} line", "the line about {w}", "the line with {w}", "the line that says {w}", "the line that has {w} in it", "the line containing {w}", "the one about {w}", "the {w} entry", "the {w} item", "the row with {w}", "the {w} one", "the line for {w}"];
const NEW = ["{t}", "{t}", "{t}", "the line {t}", "a line {t}", "a new line {t}", "a line that says {t}", "a line saying {t}", "the words {t}", "the text {t}"];
const ADD = ["Add", "Add", "Write", "Put", "Place", "Enter", "Include", "Stick", "Note", "Jot down", "Set"];
const GO = ["Go", "Move", "Move the cursor", "Scroll", "Walk", "Hop", "Skip", "Shift", "Head", "Travel"];

/** {w} words on a line, {t} a new line, {a} and {b} old and new words, {x} words to put in, {n} lines, {k} words to go. */
const SAY: Record<string, string[]> = {
  delete: [
    ...all("{A} {B}.", ["Delete", "Remove", "Take out", "Throw out", "Throw away", "Get rid of", "Cut", "Cut out", "Cross out", "Wipe", "Scratch", "Clear", "Strike", "Discard", "Eliminate", "Lose", "Trash", "Ditch", "Leave out"], LINE),
    ...all("{A} can go.", LINE), ...all("{A} has to go.", LINE), ...all("I no longer {A} {B}.", ["want", "need"], LINE), ...all("We don't need {A} any more.", LINE), ...all("Take {A} out.", LINE), ...all("Take {A} off the list.", LINE),
    "We don't need {w} any more, delete that line.", "Find {w} and delete that line.", "Find {w} and remove it.", "Take {w} out of the document.",
  ],
  replace: [
    ...all("{A} {a} {B} {b}.", ["Change", "Replace", "Swap", "Switch", "Convert", "Update", "Correct", "Alter", "Modify"], ["to", "with", "by", "for"]), ...all("{A} the word {a} {B} {b}.", ["Change", "Replace", "Swap", "Switch"], ["to", "with", "for"]),
    "Make {a} into {b}.", "Make {a} say {b}.", "Rename {a} to {b}.", "It should say {b} and not {a}.", "It should say {b} instead of {a}.", "Write {b} instead of {a}.", "Use {b} in place of {a}.", "Use {b} instead of {a}.", "Put {b} in place of {a}.",
    "{a} is wrong, it must be {b}.", "{a} should be {b}.", "{a} must become {b}.", "Not {a} but {b}.", "Edit {a} so it says {b}.", "{b} instead of {a}, please.", "Say {b} where it now says {a}.",
  ],
  below: [
    ...all("{A} {B} {C} {D}.", ADD.slice(1), NEW, ["below", "under", "after", "underneath", "just below", "right after"], LINE.slice(0, 7)), ...all("{A} {B}, {C} {D}.", ["Below", "Under", "After", "Underneath"], LINE.slice(0, 7), ["add", "write", "put", "insert"], NEW),
    "After {w} add a line: {t}", "The next line after {w} should be {t}.", "Follow {w} with a line that says {t}.", "{w} should be followed by {t}.", "Put {t} on a new line below {w}.",
  ],
  above: [
    ...all("{A} {B} {C} {D}.", ADD.slice(1), NEW, ["above", "over", "before", "just above", "right before"], LINE.slice(0, 7)), ...all("{A} {B}, {C} {D}.", ["Above", "Over", "Before"], LINE.slice(0, 7), ["add", "write", "put", "insert"], NEW),
    "Before {w} add a line: {t}", "The line before {w} should be {t}.", "Put {t} on a new line above {w}.", "{w} should be preceded by {t}.",
  ],
  last: [
    ...all("{A} {B} {C}.", ADD, NEW, ["at the end", "at the bottom", "as the last line", "as the final line", "at the very end", "to the end", "to the bottom", "to the list", "at the end of the list", "on the last line"]),
    ...all("{A} {B}.", ["Add", "Include", "Jot down", "Note", "Finish with", "End with", "Finish the document with", "End the list with", "Conclude with"], NEW), ...all("At the {A} {B} {C}.", ["end", "bottom"], ["add", "write", "put", "insert"], NEW),
    "At the bottom add: {t}", "The last line should be {t}.", "The final line must be {t}.",
  ],
  first: [
    ...all("{A} {B} {C}.", ADD, NEW, ["at the start", "at the top", "as the first line", "at the very top", "at the beginning", "at the start of the list", "on the first line"]),
    ...all("{A} {B}.", ["Start with", "Begin with", "Begin the document with", "Start the list with"], NEW), ...all("At the {A} {B} {C}.", ["start", "top", "beginning"], ["add", "write", "put", "insert"], NEW),
    "At the top add: {t}", "The first line should be {t}.", "The first line must be {t}.",
  ],
  up: [...all("{A} up {n}.", GO), ...all("{A} {n} up.", GO), ...all("{A} {n} higher.", GO), "{n} up, please.", "Up {n}.", "{n} up.", "{n} higher."],
  down: [...all("{A} down {n}.", GO), ...all("{A} {n} down.", GO), ...all("{A} {n} lower.", GO), "{n} down, please.", "Down {n}.", "{n} down.", "{n} lower."],
  right: [...all("{A} {k} to the right.", GO), ...all("{A} right {k}.", GO), ...all("{A} {k} right.", GO), "{k} to the right, please.", "Right {k}.", "{k} right.", "{k} forward.", ...all("{A} {k} forward.", GO)],
  left: [...all("{A} {k} to the left.", GO), ...all("{A} left {k}.", GO), ...all("{A} {k} left.", GO), "{k} to the left, please.", "Left {k}.", "{k} left.", "{k} back.", ...all("{A} {k} back.", GO)],
  top: [...all("{A} {B}.", ["Go to", "Move to", "Back to", "Go back to", "To", "Head to", "Scroll to", "Return to", "Skip to"], ["the top", "the first line", "the start", "the beginning", "the beginning of the document", "the start of the document", "the top of the document", "line one"])],
  bottom: [...all("{A} {B}.", ["Go to", "Move to", "Down to", "Go down to", "To", "Head to", "Scroll to", "Skip to"], ["the bottom", "the last line", "the end", "the end of the document", "the bottom of the document", "the final line"])],
  type: [
    ...all("{A} {x} {B} {w}.", ["Put", "Type", "Insert", "Write", "Add", "Place", "Stick"], ["in front of", "just before the word", "right before the word", "in front of the word"]), ...all("{A} the word {x} {B} {w}.", ["Put", "Type", "Insert", "Write", "Add", "Place", "Stick"], ["in front of", "before", "just before", "right before", "before the word"]),
    "In front of {w} type {x}.", "In front of {w} put the word {x}.", "{w} needs the word {x} in front of it.",
  ],
  tell: [
    ...all("{A} {B}.", ["Read", "Read me", "Read out", "Tell me", "Show me", "Show", "Give me", "Say", "Quote"], LINE.slice(1)), ...all("What does {A} say?", LINE.slice(1)), ...all("Tell me what {A} says.", LINE.slice(1)), ...all("What is on {A}?", LINE.slice(1, 7)),
    "What does it say about {w}?", "Find {w} and tell me that line.", "Find {w} and read it to me.", "What do we have about {w}?", "Read the {w} line to me.",
  ],
};
/** The words that carry what is asked. With these swapped for other words nobody can tell what to do. */
const MEANS = new Set(Object.values(SAY).flat().join(" ").toLowerCase().match(/[a-z']+/g)!.filter((w) => w.length > 1 && !["to", "is", "it", "in", "of", "at", "as", "on", "by", "me", "so", "do", "we", "not", "the", "line", "that", "and", "document", "list", "word", "words", "please", "one", "for", "about", "with", "says", "text"].includes(w)));
const KINDS = Object.keys(SAY);
const NUMBER = [["one", "1", "a"], ["two", "2"], ["three", "3"], ["four", "4"]];
const ASK = ["Please ", "Please ", "Can you ", "Could you ", "I want you to ", "I'd like you to ", "Now ", "Hey, ", "OK, ", "You should ", "Would you "];
const JOIN = [" Then: ", " Then ", " and then ", " After that: ", " Next: ", "\n", " "];

/** Short phrases of a text, by its lines: plain words only, no marks of the page. */
export function phrases(text: string): string[] {
  const out: string[] = [];
  for (const l of text.split(/[\n.;:!?()|]+/)) {
    const words = l.replace(/[*_`#>[\]"“”]/g, "").trim().split(/\s+/).filter(Boolean);
    for (let i = 0; i + 1 < words.length; i += 6) { const p = words.slice(i, i + 6).join(" "); if (/[a-z]{3}/i.test(p) && p.length <= 48) out.push(p); }
  }
  return out;
}

type Do = [command: string, input: Record<string, string>, part: Record<string, string>];
/** `lead`: the document's own words come first, so the first letter stays as it is. */
interface Goal { kind: string; say: string; lead: boolean; then: Do[] }

/** `count` jobs of one to three goals. A lesson's words are found in its own goal, where each stands exactly once. */
export function loopNetLessons(r: Random, count: number, from: string[]): { jobs: LoopJob[]; lessons: LoopLesson[] } {
  const jobs: LoopJob[] = [], lessons: LoopLesson[] = [];
  const phrase = (most: number): string => { const w = one(r, from).split(" "), n = 1 + Math.floor(r() * Math.min(most, w.length)), at = Math.floor(r() * (w.length - n + 1)); return w.slice(at, at + n).join(" "); };
  const plain = (s: string): string => s.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  for (let tries = 0; jobs.length < count && tries < count * 200; tries++) {
    const seed = `${r() < 0.8 ? "run" : "zip"}${1 + Math.floor(r() * 6)}`, doc = new SharedDocument(Array.from({ length: 3 + Math.floor(r() * 5) }, () => {
      const p = phrase(6), k = r();
      return k < 0.15 ? `${plain(p)}: ${1 + Math.floor(r() * 500)}` : k < 0.3 ? `${plain(p)} = ${plain(phrase(1))}` : k < 0.4 ? `- ${p}` : k < 0.6 ? `${p}.` : p;
    }).join("\n"));
    const first = KINDS[tries % KINDS.length], row = Math.floor(r() * doc.lines.length);
    // To the left needs a place in the line; now and then the others start inside a line too.
    doc.move(seed, row, first === "left" || r() < 0.1 ? doc.lines[row].length : 0);
    const start = { text: doc.text, row, col: doc.at(seed).col }, said: string[] = [], place = { seed, doc: new SharedDocument(doc.text), said: [] as string[] };
    place.doc.move(seed, row, start.col);
    const goals: Goal[] = [], used: string[] = [];
    let steps = 0;
    for (const kind of [first, ...(r() < 0.45 ? [one(r, KINDS)] : []), ...(r() < 0.12 ? [one(r, KINDS)] : [])]) {
      const g = goal(kind);
      if (!g) { if (!goals.length) break; continue; }
      goals.push(g); steps += g.then.length;
    }
    if (!goals.length || steps > 9) continue;
    // The job as one text, and where each goal stands in it.
    let job = r() < 0.2 ? one(r, ASK) : "";
    const spots = goals.map((g, i) => {
      if (i) job += one(r, JOIN);
      const small = /[a-z,] $/i.test(job) || r() < 0.2, at = job.length;
      const say = r() < 0.2 ? g.say.replace(/[.]$/, "") : g.say, lead = g.lead;
      job += small && !lead ? say[0].toLowerCase() + say.slice(1) : say;
      return [at, job.length] as const;
    });
    const real = { seed, doc, said }, did: LoopView["did"] = [], mine: LoopLesson[] = [], names: string[] = [];
    let good = true;
    for (const [i, g] of [...goals, { kind: "done", say: "", lead: false, then: [["done", {}, {}]] as Do[] }].entries()) for (const [command, input, part] of g.then) {
      const view = { seed, job, did: did.slice(), line: doc.lines[doc.at(seed).row] ?? "" }, b = loopBytes(view), text = Buffer.from(b.bytes).toString("latin1");
      const words = LOOP_WORDS.flatMap((s, slot) => {
        if (s.command !== command) return [];
        const want = Buffer.from(s.in === "line" ? view.line : part[s.key]).toString("latin1");
        const lo = s.in === "line" ? b.line[0] : b.job[0] + Buffer.byteLength(job.slice(0, spots[i][0])), hi = s.in === "line" ? b.line[1] : b.job[0] + Buffer.byteLength(job.slice(0, spots[i][1]));
        const at = text.indexOf(want, lo);
        if (!want || at < 0 || at + want.length > hi) { good = false; return []; }
        return [{ slot, from: at, to: at + want.length - 1 }];
      });
      mine.push({ ...b, command, words });
      const cmd = DOCUMENT_COMMANDS.find((c) => c.name === command)!;
      try {
        const result = cmd.run(real, input) as string;
        did.push({ code: cmd.input === "none" ? `${command}()` : `${command}(${JSON.stringify(cmd.input === "text" ? input.text : input)})`, ok: true, result });
      } catch { good = false; }
      names.push(command);
    }
    if (!good) continue;
    lessons.push(...mine);
    // Some things it cannot know: a phrase that asks for nothing, or a job whose own words are swapped for others. Then the
    // neuron for "unsure" is the one that should win, so the loop stops instead of doing something wrong.
    if (r() < 0.25) {
      const other = (): string => one(r, one(r, from).split(" ")), odd = r() < 0.3 ? phrase(6) : job.replace(/[A-Za-z']+/g, (w) => (MEANS.has(w.toLowerCase()) ? other() : w));
      if (odd !== job) lessons.push({ ...loopBytes({ seed, job: odd, did: [], line: doc.lines[0] ?? "" }), command: UNSURE, words: [] });
    }
    jobs.push({ job, ...start, want: doc.text, end: { ...doc.at(seed) }, said, commands: names });

    /** One goal for the document as the goals before it leave it; null when it does not fit. */
    function goal(kind: string): Goal | null {
      const d = place.doc, n = d.lines.length, line = one(r, d.lines), p = d.at(seed);
      const all = line.match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) ?? [], len = r() < 0.7 ? 1 : 2, at = Math.floor(r() * Math.max(1, all.length - len + 1));
      const word = all.slice(at, at + len).join(" "), key = kind === "replace" || r() < 0.7 ? word : word.toLowerCase();
      const t = r() < 0.15 ? `${plain(phrase(5))}.` : phrase(6), x = plain(phrase(r() < 0.8 ? 1 : 2)), quote = r() < 0.5, count = 1 + Math.floor(r() * 4);
      const about = ["delete", "replace", "below", "above", "type", "tell"].includes(kind), adds = ["below", "above", "last", "first"].includes(kind);
      if (about && (key.length < 3 || d.lines.filter((l) => l.toLowerCase().includes(key.toLowerCase())).length !== 1)) return null;
      if ((adds && t.length < 3) || (["type", "replace"].includes(kind) && x.length < 2)) return null;
      const q = (s: string, on = quote): string => (on ? `"${s}"` : s), v: Record<string, string> = {
        w: q(key, quote && r() < 0.5), t: q(t), a: q(key), b: q(x), x: q(x), n: `${one(r, NUMBER[count - 1])} line${count > 1 ? "s" : ""}`, k: `${one(r, NUMBER[count - 1])} word${count > 1 ? "s" : ""}`,
      };
      const form = one(r, SAY[kind]), say = form.replace(/\{(\w)\}/g, (_m, c: string) => v[c]), many = (c: string): Do[] => Array.from({ length: count }, () => [c, {}, {}] as Do);
      const words = [...(about ? [key] : []), ...(adds ? [t] : []), ...(["type", "replace"].includes(kind) ? [x] : [])];
      // Each of its words stands once in the goal and nowhere in the ones before, so there is one right place to point at.
      if (words.some((s) => say.split(s).length !== 2 || used.some((u) => u.includes(s) || s.includes(u)))) return null;
      if (/[\p{L}\p{N}]$/u.test(t) === false && adds && !quote && !t.endsWith(".")) return null;
      const find: Do = ["find", { text: key }, { text: key }], add = (c: string): Do => [c, { text: t }, { text: t }];
      const then: Do[] | null = kind === "delete" ? (n > 2 ? [find, ["delete", {}, {}]] : null)
        : kind === "replace" ? (line.includes(x) || !line.includes(key) ? null : [["replace", { old: key, new: x }, { old: key, new: x }]])
        : kind === "below" ? [find, add("write")] : kind === "above" ? [find, add("write_above")]
        : kind === "last" ? [["bottom", {}, {}], add("write")] : kind === "first" ? [["top", {}, {}], add("write_above")]
        : kind === "up" ? (p.row - count >= 0 ? many("up") : null) : kind === "down" ? (p.row + count < n ? many("down") : null)
        : kind === "right" ? ((d.lines[p.row].slice(p.col).match(/\S+/g)?.length ?? 0) > count ? many("right") : null)
        : kind === "left" ? ((d.lines[p.row].slice(0, p.col).match(/\S+/g)?.length ?? 0) >= count ? many("left") : null)
        : kind === "top" || kind === "bottom" ? [[kind, {}, {}]]
        : kind === "type" ? [find, ["type", { text: `${x} ` }, { text: x }]]
        : [find, ["say", {}, {}]];
      if (!then) return null;
      used.push(...words);
      for (const [c, input] of then) {
        if (c === "say") input.text = place.doc.lines[place.doc.at(seed).row];
        void DOCUMENT_COMMANDS.find((k) => k.name === c)!.run(place, input);
      }
      return { kind, say, lead: /^\{[wtabx]\}/.test(form), then };
    }
  }
  return { jobs, lessons };
}
