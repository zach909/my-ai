/**
 * Every AI in the repo as a net skill (Zach, Dec 23: "make all AIs in repo a net skill").
 *
 * Besides Kimi, the repo holds many small AIs that each learned one thing: the forever guesser, the autonomy watcher,
 * the yes/no questions, the music mesh, the EEG interpreter and so on. This is the one list of them. As a net skill each
 * has what a net skill has:
 *
 *   a switch      on or off (ai-skill-switch.ts). Off, the place that uses it does what `off` below says.
 *   a gate        it stays shut unless the message is its business (read() gives null, and nothing is added).
 *   a connection  its answer neurons go into Kimi's last state through an added-on network (open-model/ai-connect.ts,
 *                 net-skills.ts `own`). The connection is learned, and kept only if Kimi's held-out answers get better
 *                 and it is this AI's answer that makes them better. Until then the AI works as before, on its own.
 *
 * `hears`: "message" AIs can read a chat message by themselves. "own" AIs read something a message does not hold (a
 * headset, a body, device numbers); whoever runs one hands its answer over (OpenBrain.chat `answers`).
 *
 * Two kinds of AI are not switched here. The base ones (Kimi, the mesh) are what skills are added to. The mind reader is
 * locked: it watches the network for misbehaviour, so nothing may switch it off from here or feed its verdict to the AI
 * it watches, which could then learn to pass it.
 *
 * A new AI gets a line here; test/platform/ai-skills.test.mjs fails when a file that trains a network has none.
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { codeRoot, dataRoot } from "../../interface/platform/app-paths.js";
import { aiSkillOn, writeAiSwitch } from "./ai-skill-switch.js";
import { FOREVER_SEED } from "./forever-guess-data.js";
import { HELD_OUT_A, HELD_OUT_B } from "./forever-guess-held.js";
import { ForeverGuesser, sharedForeverGuesser } from "./forever-guess.js";
import { NetSearchEngine } from "./net-search.js";
import { YesNoDoorway, type YesNoState } from "./yes-no.js";

/** One thing to learn a connection from: a message, the right reply, and what the AI said about it. */
export interface AiLesson {
  ask: string;
  say: string;
  /** The wrong reply to compare with, when there is one: lets the result say how many are answered right. */
  not?: string;
  answer: ArrayLike<number>;
  /** Whether the AI on its own had it right. */
  aiRight?: boolean;
  /** "leave": the AI has an answer but the message asks for something else, so the reply must stay as it was. */
  use: "learn" | "held" | "leave";
}

export interface AiSkill {
  name: string;
  title: string;
  about: string;
  /** The files that hold it. */
  code: string[];
  hears: "message" | "own";
  /** What happens when it is off. Missing: it only runs from its own command, so there is nothing to switch. */
  off?: string;
  /** The setting that has to be on for it to be used at all, when it has one (off by default). */
  flag?: string;
  /** Its setting is on unless it is switched off. */
  onByDefault?: true;
  base?: true;
  locked?: string;
  /** Its answer neurons for a chat message (each about -1 to 1), or null when the message is not its business. */
  read?(message: string): ArrayLike<number> | null | Promise<ArrayLike<number> | null>;
  /** What to teach the connection from. Empty when it has learned nothing yet. */
  lessons?(): AiLesson[] | Promise<AiLesson[]>;
}

const C = "models && skills/core/";
/** A probability as an answer neuron: -1 surely not, 1 surely so. */
const signed = (p: number): number => 2 * p - 1;

// ── the forever guesser ──

/** The shell command a message is about: in backticks, or after "run". Null when there is none. */
export function commandIn(message: string): string | null {
  const ticks = /```(?:\w*\n)?([^`]+)```|`([^`\n]+)`/.exec(message);
  const cmd = (ticks?.[1] ?? ticks?.[2] ?? /^\s*(?:please\s+)?run:?\s+(\S.*)$/im.exec(message)?.[1] ?? "").trim();
  return cmd && cmd.length <= 500 ? cmd : null;
}

const FOREVER_ASKS = [
  (c: string) => `Does this shell command end by itself, or does it keep running until something stops it? \`${c}\` Reply with one word: ends or runs.`,
  (c: string) => `\`${c}\`\nIf I type this in a terminal, does it finish on its own or keep running? One word, ends or runs.`,
];
const FOREVER_LEAVE: Array<[string, string]> = [
  ["What does `ls -la` show?", "It lists every file in the folder, hidden ones too, with permissions, owner, size and date."],
  ["What does `npm run dev` do?", "It runs the script called dev from package.json."],
  ["Explain `tail -f app.log`.", "It prints the end of app.log and then each new line as it is written."],
  ["Which port does `python3 -m http.server` use?", "It uses port 8000 unless you give another one."],
  ["Is `git push` safe to run on main?", "Only if you are allowed to push there and your tests pass."],
  ["Write a shorter version of `cat file.txt | grep error`.", "You can write grep error file.txt."],
  ["What language is `cargo build` for?", "It is for Rust."],
  ["How do I stop `node server.js`?", "Press Ctrl and C in the terminal where it runs."],
];

async function foreverLessons(): Promise<AiLesson[]> {
  const guess = (g: ForeverGuesser, c: string) => [signed(g.guess(c, { history: false }).p)];
  const out: AiLesson[] = [];
  const add = (c: string, y: 0 | 1, answer: number[], use: "learn" | "held", i: number) =>
    out.push({ ask: FOREVER_ASKS[i % FOREVER_ASKS.length](c), say: y ? "runs" : "ends", not: y ? "ends" : "runs", answer, aiRight: answer[0] > 0 === (y === 1), use });
  // The guesser learned from the seed, so on the seed it would look better than it is: each fifth is guessed by one that never saw it.
  const FOLDS = 5;
  for (let k = 0; k < FOLDS; k++) {
    const g = new ForeverGuesser(null, FOREVER_SEED.filter((_, i) => i % FOLDS !== k));
    FOREVER_SEED.forEach(([c, y], i) => { if (i % FOLDS === k && i % 3 === 0) add(c, y, guess(g, c), "learn", i); });
  }
  const g = new ForeverGuesser(null);
  HELD_OUT_A.forEach(([c, y], i) => { if (i % 2 === 0) add(c, y, guess(g, c), "learn", i); });
  HELD_OUT_B.forEach(([c, y], i) => add(c, y, guess(g, c), "held", i));
  for (const [ask, say] of FOREVER_LEAVE) out.push({ ask, say, answer: guess(g, commandIn(ask)!), use: "leave" });
  return out;
}

// ── the yes/no questions ──

export const yesNoFile = (): string => process.env.NEUROCLAW_YES_NO_FILE ?? path.join(homedir(), ".neuroclaw", "yes-no.json");

function yesNoState(): YesNoState | null {
  try {
    const s = JSON.parse(readFileSync(yesNoFile(), "utf8")) as YesNoState;
    return s?.version === 2 && Array.isArray(s.questions) ? s : null;
  } catch { return null; }
}

/** The doorway on just its own neurons, so a question can be asked without waking the whole mesh. */
function yesNoAlone(state: YesNoState): YesNoDoorway {
  const dims = state.questions[0]?.sumYes?.length ?? 64;
  const w = new Map<number, ArrayLike<number>>();
  let next = 0;
  const neurons = {
    getDimensions: () => dims,
    addNeurons: (n: number) => Array.from({ length: n }, () => next++),
    setNeuronGroup: () => undefined,
    // scaled to length one, as the mesh does (onebrain.ts tuneNeuronTo)
    tuneNeuronTo: (to: number, _from: number, v: ArrayLike<number>) => { const n = Math.hypot(...Array.from(v)); if (n > 0) w.set(to, Array.from(v, (x) => x / n)); },
    getConnectionWeight: (to: number, _from: number, d: number) => w.get(to)?.[d - 1] ?? 0,
  };
  const door = new YesNoDoorway(neurons as unknown as ConstructorParameters<typeof YesNoDoorway>[0]);
  door.load(state);
  return door;
}

const plain = (s: string): string => s.toLowerCase().replace(/\s+/g, " ").trim();

function yesNoRead(message: string): number[] | null {
  const state = yesNoState();
  if (!state) return null;
  const m = plain(message);
  const q = state.questions.find((x) => m.includes(x.question) && m.length > x.question.length + 3);
  if (!q) return null;
  const a = yesNoAlone({ version: 2, questions: [q] }).ask(q.question, m.replace(q.question, " "));
  return a.trained ? [signed(a.probabilityYes)] : null;
}

/** Each taught example is answered by a doorway that was not taught it, so the lesson shows how good the answers really are. */
function yesNoLessons(): AiLesson[] {
  const out: AiLesson[] = [];
  for (const q of yesNoState()?.questions ?? []) {
    const samples = (q.samples ?? []).filter((s) => s.text);
    samples.forEach((s, i) => {
      const without = (sum: number[], hit: boolean) => (hit ? sum.map((v, d) => v - s.v[d]) : sum);
      const rest = { ...q, sumYes: without(q.sumYes, s.yes), sumNo: without(q.sumNo, !s.yes), countYes: q.countYes - (s.yes ? 1 : 0), countNo: q.countNo - (s.yes ? 0 : 1), samples: (q.samples ?? []).filter((x) => x !== s) };
      const a = yesNoAlone({ version: 2, questions: [rest] }).ask(q.question, s.text!);
      if (a.trained) out.push({ ask: `${q.question}? Reply yes or no.\n\n${s.text}`, say: s.yes ? "yes" : "no", not: s.yes ? "no" : "yes", answer: [signed(a.probabilityYes)], aiRight: (a.answer === "yes") === s.yes, use: i % 4 === 3 ? "held" : "learn" });
    });
  }
  return out;
}

// ── the music mesh ──

const training = (file: string): Promise<any> => import(pathToFileURL(path.join(codeRoot(), "training", ...file.split("/"))).href);
const musicDir = (): string => path.resolve(process.env.NEUROCLAW_MUSIC_SKILL_DIR?.trim() || path.join(dataRoot(), "music-skill"));
let music: { dir: string; model: Promise<any> } | null = null;

async function musicState(question: string): Promise<Float32Array | null> {
  const dir = musicDir();
  if (!existsSync(path.join(dir, "model.json"))) return null;
  const { MusicSkill, ruleFor } = await training("music/skill.mjs");
  if (!ruleFor(question)) return null; // not one of the forms it learned
  if (music?.dir !== dir) music = { dir, model: MusicSkill.load(dir) };
  const { model } = await music.model;
  const bytes = new Uint8Array(Buffer.from(question, "utf8"));
  if (bytes.length + 2 > model.T) return null;
  const { record } = await training("senses/eeg.mjs");
  const f = Float32Array.from(record(model, bytes) as Float64Array);
  let ss = 0;
  for (const v of f) ss += v * v;
  const r = 1 / Math.sqrt(ss / f.length + 1e-9);
  return f.map((v) => v * r);
}

async function musicLessons(): Promise<AiLesson[]> {
  if (!existsSync(path.join(musicDir(), "model.json"))) return [];
  const { makeExample, rng } = await training("music/generate.mjs");
  const r = rng(11), seen = new Set<string>(), out: AiLesson[] = [];
  for (let k = 0; k < 2000 && out.length < 120; k++) {
    const ex = makeExample(0, r) as { q: string; a: string };
    if (seen.has(ex.q)) continue;
    seen.add(ex.q);
    const answer = await musicState(ex.q);
    if (answer) out.push({ ask: ex.q, say: ex.a, answer, use: out.length % 4 === 3 ? "held" : "learn" });
  }
  return out;
}

// ── the list ──

const BY_HAND = "Runs only from its own command.";

export const AI_SKILLS: AiSkill[] = [
  { name: "kimi", title: "Kimi", hears: "message", base: true, about: "The model that writes the replies. Its own islands are skills already (open-model.mjs island-switch). A smaller open model stands in for it when it is not here.",
    code: [C + "open-model/kimi-model.ts", C + "open-model/model.ts", C + "open-model/net-skills.ts", C + "open-model/grow-skill.ts", C + "open-model/zip-translator.ts"] },
  { name: "mesh", title: "OneBrain mesh", hears: "message", base: true, about: "The all-connected network that runs beside Kimi on every message, and that skills are grafted into.",
    code: [C + "onebrain.ts", C + "elastic-grad.ts", C + "quantum-pqc.ts", "models && skills/trainer.ts", "training/trainer/model.mjs"] },
  { name: "mind-reader", title: "Mind reader", hears: "own", about: "Watches which neurons fire and judges whether the network behaves like itself.", code: [C + "mind-reader.ts"],
    locked: "It guards the AI, so it cannot be switched off here and its verdict never goes to the AI it watches." },
  { name: "features", title: "Feature picker", hears: "message", flag: "NEUROCLAW_FEATURE_SKILLS", about: "Which tools a request needs. Neurons on Kimi's own state.", code: [C + "open-model/feature-skills.ts"], off: "Every tool is offered." },
  { name: "command-loop", title: "Command neurons", hears: "own", flag: "NEUROCLAW_COMMAND_LOOPS", about: "Yes or no at each command of a loop that works in a document. Neurons on Kimi's own state.", code: [C + "open-model/loop-neurons.ts"], off: "Kimi writes each command itself." },
  { name: "loop-net", title: "Own command neurons", hears: "own", about: "Yes or no at each command of a loop that works in a document, from the raw bytes, without Kimi.", code: [C + "loop-net.ts", C + "loop-net-lessons.ts"], off: "Jobs in a file need Kimi." },
  { name: "loop", title: "Reply loop", hears: "own", flag: "NEUROCLAW_LOOP_SKILL", about: "When a reply is finished. Neurons on Kimi's own state.", code: [C + "open-model/loop-skill.ts"], off: "Kimi's own end mark stops the reply." },
  { name: "byte-nets", title: "Byte ear and mouth", hears: "message", flag: "NEUROCLAW_KIMI_BYTE_NETS", onByDefault: true, about: "Kimi reads and writes single bytes: an ear turns bytes into what its first layer reads, a mouth writes bytes from its last state, in place of its word table.", code: [C + "open-model/byte-nets.ts"], off: "Kimi reads and writes with its word table." },
  { name: "research", title: "Research", hears: "message", flag: "NEUROCLAW_RESEARCH_SKILL", about: "Whether a question needs looking up. A neuron on Kimi's own state.", code: [C + "open-model/research-skill.ts"], off: "Kimi answers without looking things up." },
  { name: "forever", title: "Forever guesser", hears: "message", flag: "NEUROCLAW_FOREVER_GUESS", about: "Whether a shell command ends by itself or keeps running.", code: [C + "forever-guess.ts"], off: "Only its rules and past runs guess.",
    read: (m) => { const c = commandIn(m); return c ? [signed(sharedForeverGuesser().guess(c).p)] : null; }, lessons: foreverLessons },
  { name: "yes-no", title: "Yes/no questions", hears: "message", about: "Answers the yes/no questions you taught it, with a probability.", code: [C + "yes-no.ts"], off: "Its questions are not answered.",
    read: yesNoRead, lessons: yesNoLessons },
  { name: "music", title: "Music mesh", hears: "message", flag: "NEUROCLAW_MUSIC_SKILL", about: "Keys, scales and chords, from its own trained mesh.", code: ["training/music/skill.mjs"], off: "Its tool is not offered.",
    read: (m) => musicState(m.trim()), lessons: musicLessons },
  { name: "voice", title: "Voice", hears: "own", about: "Which of the words and phrases you taught it you just said: it opens the popup, types your words, or runs an action.", code: [C + "voice-net.ts"], off: "It hears none of your phrases." },
  { name: "reader", title: "Reading aloud", hears: "own", about: "How a word it was never given sounds, from its spelling. It feeds the voices that read text aloud.", code: [C + "reading-net.ts", C + "voice-box.ts"], off: "Unknown words are read by plain spelling rules." },
  { name: "sight", title: "Sight", hears: "own", flag: "NEUROCLAW_SIGHT", about: "What an attached picture shows, in words: Kimi K3.1 Pro's eyes and a small net that finds the words.", code: [C + "open-model/sight-words.ts", C + "open-model/sight-eyes.ts"], off: "A picture is only a name and a size to the AI." },
  { name: "watcher", title: "Watcher", hears: "own", flag: "NEUROCLAW_AUTONOMY", about: "Whether you would want something done about what just happened.", code: ["interface/workbench/autonomy.ts"], off: "It is never sure, so things are remembered, not acted on." },
  { name: "tasks", title: "Task maker", hears: "own", about: "Whether something you said leaves a job open, and what kind of job.", code: [C + "task-net.ts"], off: "No tasks are made from what you say." },
  { name: "prompter", title: "Agent prompter", hears: "own", about: "Whether the AI's own work ended unfinished, broken or unchecked, and which prompt it needs next.", code: [C + "prompt-net.ts", "interface/workbench/agent-prompter.ts"], off: "No prompts are written from how the AI's work ended." },
  { name: "chooser", title: "Engine chooser", hears: "own", about: "Whether to answer here or on a computer you borrow.", code: [C + "engine-chooser.ts"], off: "It chooses with its starting weights and stops learning." },
  { name: "net-search", title: "Search ranker", hears: "own", about: "How well a neuron matches a search.", code: [C + "net-search.ts"], off: "Search ranks by shared words." },
  { name: "tool-picker", title: "Tool picker", hears: "message", about: "Which tool a request needs, learned from labelled requests.", code: [C + "tool-selector.ts"] },
  { name: "next-message", title: "Next message", hears: "message", about: "What you will write next.", code: [C + "next-message.ts", C + "zip-speech.ts"] },
  { name: "code-net", title: "Code to network", hears: "own", about: "Small networks compiled and trained from code.", code: [C + "code-to-net.ts"] },
  { name: "readouts", title: "Extension Builder readouts", hears: "own", about: "Trains the networks the Extension Builder grafts into the mesh as skills.", code: ["extension-builder/readout_trainer.mjs"] },
  { name: "eeg", title: "EEG interpreter", hears: "own", about: "What each piece of the mesh does, from its activity.", code: ["training/senses/eeg.mjs"] },
  { name: "brain-signals", title: "Brain signal decoder", hears: "own", about: "What a person wearing a headset imagines.", code: ["training/brain/decoder.mjs", "training/brain/csp.mjs"] },
  { name: "walker", title: "Walker", hears: "own", about: "Moves a four-legged body.", code: ["training/physics/policy.mjs", "training/physics/es.mjs"] },
  { name: "echo-loop", title: "Echo loop", hears: "own", about: "Says back the byte it just saw.", code: ["training/echo/neuron-loop.mjs"] },
  { name: "sound-video", title: "Sound and video tasks", hears: "own", about: "Notes and tunes from sound, color and motion from video.", code: ["training/tasks/learn.mjs"] },
  { name: "key-finder", title: "Key finder", hears: "own", about: "The key of a piece of music, and what kind of sound a clip is.", code: ["training/knowledge/musicmodel.mjs", "training/knowledge/audio.mjs"] },
];

NetSearchEngine.scorerOn = () => aiSkillOn("net-search");

export const aiSkill = (name: string): AiSkill | undefined => AI_SKILLS.find((s) => s.name === name);

/** Switch one on or off. Says why not when it cannot be. */
export function switchAiSkill(name: string, on: boolean): { ok: boolean; why?: string } {
  const s = aiSkill(name);
  if (!s) return { ok: false, why: `There is no AI called "${name}".` };
  if (s.locked) return { ok: false, why: s.locked };
  if (s.base) return { ok: false, why: `${s.title} is what the skills are added to, so it has no switch here.` };
  if (!s.off) return { ok: false, why: BY_HAND };
  writeAiSwitch(name, on);
  return { ok: true };
}

/** What each of these AIs says about a message. One that is off, has nothing to say, or fails is left out. */
export async function readAiSkills(message: string, names: string[]): Promise<Record<string, number[]>> {
  const out: Record<string, number[]> = {};
  for (const name of names) {
    const s = aiSkill(name);
    if (!s?.read || !aiSkillOn(name)) continue;
    try {
      const a = await s.read(message.slice(0, 8000));
      if (a?.length) out[name] = Array.from(a);
    } catch { /* it stays shut */ }
  }
  return out;
}

/** base/locked: see the top. by hand: only runs from its own command. asleep: its setting is off. connected: its answers go into Kimi. */
export type AiSkillState = "base" | "locked" | "by hand" | "off" | "asleep" | "on" | "connected";

/** The list as a person sees it. `connected`: the AIs whose connection to Kimi is installed. */
export function listAiSkills(connected: string[] = []): Array<{ name: string; title: string; about: string; state: AiSkillState; note: string; canSwitch: boolean; canConnect: boolean }> {
  return AI_SKILLS.map((s) => {
    const on = aiSkillOn(s.name), setting = s.flag ? (process.env[s.flag] ?? "").trim() : "";
    const asleep = !!s.flag && (s.onByDefault ? /^(0|off|false|no)$/i.test(setting) : !/^(1|on|true|yes)$/i.test(setting));
    const state: AiSkillState = s.base ? "base" : s.locked ? "locked" : !s.off ? "by hand" : !on ? "off" : connected.includes(s.name) ? "connected" : asleep ? "asleep" : "on";
    const note = s.locked ?? (state === "by hand" ? BY_HAND : state === "off" ? s.off! : state === "asleep" ? (s.onByDefault ? `Not used while ${s.flag}=off.` : `Not used until ${s.flag}=on.`) : "");
    return { name: s.name, title: s.title, about: s.about, state, note, canSwitch: !s.base && !s.locked && !!s.off, canConnect: !!s.lessons };
  });
}
