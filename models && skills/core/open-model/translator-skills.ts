/**
 * The input and output translators as net skills (Zach, Dec 25: "make net-skill: input translator, output translator";
 * on Dec 11 he drew them the same way: a layer in Kimi's own dimension, shut until needed, connected to the others).
 *
 * They are ordinary net skills (net-skills.ts), one on each side of Kimi:
 *
 *   input-translator    after the word table, before the first layer. What comes in as a Bun command, hear(`hi`),
 *                       is turned toward what Kimi learned to read. One neuron a word: it opens on one piece of the
 *                       command and moves it toward a piece Kimi knows from chats.
 *   output-translator   after the last layer, before the word scores. What Kimi wants to say comes out as a Bun
 *                       command, say(`Hello!`), and only when it was spoken to in one.
 *
 * There is no new tokenizer: both work on Kimi's own numbers. The output side learns by gradient like every net skill.
 * The input side cannot (that would mean running Kimi backwards), so it learns by guess and check: guess a change,
 * read the lessons again, keep it if Kimi's replies get likelier, else take it back.
 *
 * Both are installed only when lessons they never saw get better and ordinary chats and text do not get worse. With
 * neither installed, or with no command in the message, Kimi's replies are the ones it gives today.
 */
import type { ChatTurn } from "./chat-format.js";
import type { KimiLinearModel } from "./kimi-model.js";
import type { OpenModel } from "./model.js";
import { GENERAL_TEXT, NetSkill, makeNetSkill, saveNetSkill, type Example, type RepeatOptions, type RepeatResult } from "./net-skills.js";

export const INPUT_TRANSLATOR = "input-translator";
export const OUTPUT_TRANSLATOR = "output-translator";

/**
 * A message as the command Kimi hears, and a reply as the command it says. The text sits in backticks, not in quotes:
 * after a quote the real Kimi stopped before it got to its code. A backtick of the text itself gets a backslash.
 */
const speak = (name: string, text: string): string => `${name}(\`${`${text}\``.replace(/\\+`/g, (m) => m.slice(0, -1) + m).slice(0, -1).replace(/`/g, "\\`")}\`)`;
export const heard = (text: string): string => speak("hear", text);
export const said = (text: string): string => speak("say", text);

/** Questions the translators learn on; Kimi answers them itself, so they learn to translate and not what to say. */
export const TRANSLATOR_ASKS = [
  "What is the capital of France?", "Say hello to me.", "Give me three colors.", "What is 7 times 8?", "Write one sentence about the sea.",
  "Who wrote Romeo and Juliet?", "Name a yellow fruit.", "How many legs does a spider have?", "Tell me one fact about the Moon.",
  "What day comes after Monday?", "What is a noun, in one line?", "Suggest a name for a cat.", "What is water made of?", "Count from one to five.",
  "What is the opposite of hot?", "Name a big river in Africa.", "What do bees make?", "What is the boiling point of water?", "Say good night.",
  "Which animal is the tallest?", "What is a haiku, in one line?", "Name two metals.", "What do you call a baby dog?", "Is the sun a star?",
  "How are you today?", "What is the past tense of go?", "Name a musical instrument.", "What color is the sky on a clear day?", "Thanks for your help!",
  "What is the largest planet?", "How many hours are in a day?", "Give me a word that rhymes with light.",
];

export interface TranslatorLesson { ask: string; reply: string }

/** Kimi's own short answers to the asks; one it does not finish in time is left out. */
export function translatorLessons(kimi: KimiLinearModel, asks = TRANSLATOR_ASKS, o: { maxTokens?: number; log?: (s: string) => void } = {}): TranslatorLesson[] {
  return asks.flatMap((ask) => {
    const r = kimi.generate(kimi.chatIds([{ role: "user", content: ask }]), { maxTokens: o.maxTokens ?? 48, temperature: 0 });
    o.log?.(`${ask} -> ${r.stoppedBy === "end" ? r.text.trim() : "(not finished, left out)"}`);
    return r.stoppedBy === "end" && r.text.trim() ? [{ ask, reply: r.text.trim() }] : [];
  });
}

function chat(kimi: KimiLinearModel, ask: string, reply: string): { ids: number[]; from: number } {
  const turns: ChatTurn[] = [{ role: "user", content: ask }];
  const prompt = kimi.chatIds(turns);
  return { ids: [...prompt, ...kimi.pieces.encode(reply), kimi.config.eosIds[0]], from: prompt.length };
}

/** Every fourth lesson is held out. */
const split = <T>(xs: T[]): { learn: T[]; held: T[] } => ({ learn: xs.filter((_, i) => i % 4 !== 3), held: xs.filter((_, i) => i % 4 === 3) });

/** Teach the output translator: spoken to in a command, answer in one; spoken to plainly, answer as before. */
export function teachOutputTranslator(kimi: KimiLinearModel, modelDir: string, lessons: TranslatorLesson[], o: RepeatOptions & { hidden?: number } = {}): ReturnType<typeof makeNetSkill> {
  const model = kimi as unknown as OpenModel;
  const saved = model.netSkills;
  model.netSkills = saved.filter((s) => (s as { info?: { name: string } }).info?.name !== OUTPUT_TRANSLATOR);
  const { learn, held } = split(lessons);
  // General text goes even to learning, odd to the check: plain chats are put in both the same way.
  const plain = (l: TranslatorLesson): Example => chat(kimi, l.ask, l.reply);
  const general: Example[] = [...GENERAL_TEXT];
  for (let i = 0; i < Math.max(learn.length, held.length); i++) if (learn[i] && held[i % held.length]) general.push(plain(learn[i]), plain(held[i % held.length]));
  try {
    const r = makeNetSkill(model, modelDir, {
      name: OUTPUT_TRANSLATOR, about: "spoken to in a Bun command, Kimi answers in one", hidden: o.hidden ?? 32,
      train: learn.map((l) => chat(kimi, heard(l.ask), said(l.reply))), heldOut: held.map((l) => chat(kimi, heard(l.ask), said(l.reply))), general,
      // Small steps: at the usual 1e-3 every round on the real Moonlight made ordinary chat worse and was refused.
    }, { lr: 1e-4, passes: 1, rounds: 8, patience: 3, ...o });
    if (r.skill) model.netSkills = [...saved.filter((s) => (s as { info?: { name: string } }).info?.name !== OUTPUT_TRANSLATOR), r.skill];
    else model.netSkills = saved;
    return r;
  } catch (err) { model.netSkills = saved; throw err; }
}

// ---------------------------------------------------------------- the input side

/** One translating neuron: on piece `from`, move `much` of the way to piece `to` (null: quieten it instead). */
export interface Move { from: number; to: number | null; much: number }

const unit = (v: Float32Array): Float32Array => { let ss = 0; for (const x of v) ss += x * x; const r = 1 / Math.sqrt(ss || 1); return v.map((x) => x * r); };

/** The moves as a net skill: one neuron each, and a gate that is shut for every other piece. */
export function movesToSkill(kimi: KimiLinearModel, moves: Move[], info: { baseLoss?: number; skillLoss?: number; rounds?: number } = {}): NetSkill {
  const dim = kimi.config.dim, s = new NetSkill({
    name: INPUT_TRANSLATOR, enabled: true, dim, hidden: Math.max(1, moves.length), baseLoss: info.baseLoss ?? 0, skillLoss: info.skillLoss ?? 0, rounds: info.rounds ?? 0,
    made: new Date().toISOString(), about: `Bun commands turned toward what Kimi reads, ${moves.length} neurons`, side: "in",
  });
  s.w1.fill(0); s.b1.fill(-32); s.g.fill(0); s.g[dim] = -14;
  // The skill reads a row at loudness 1, so its length is sqrt(dim); each neuron is 8 on its own piece and far below 0 elsewhere.
  const len = Math.sqrt(dim), done = new Set<number>();
  moves.forEach((m, j) => {
    const row = kimi.inputRow(m.from), u = unit(row), to = m.to === null ? null : kimi.inputRow(m.to);
    for (let i = 0; i < dim; i++) {
      s.w1[j * dim + i] = (40 / len) * u[i];
      s.w2[i * s.info.hidden + j] = (m.much * ((to ? to[i] : 0) - row[i])) / 8;
      if (!done.has(m.from)) s.g[i] += (20 / len) * u[i];
    }
    done.add(m.from);
  });
  return s;
}

export interface GuessOptions { guesses?: number; seed?: number; minGain?: number; log?: (s: string) => void; shouldStop?: () => boolean }

/**
 * Teach the input translator by guess and check: the lesson is Kimi's own reply to the plain message, and the score is
 * how likely that reply is when the message comes in as a command. After several misses in a row it jumps: it drops a
 * neuron it had and guesses from there, keeping the best it ever found.
 */
export function teachInputTranslator(kimi: KimiLinearModel, modelDir: string, lessons: TranslatorLesson[], o: GuessOptions = {}): RepeatResult & { moves: Move[]; plainLoss: number; learnBase: number; learnLoss: number } {
  const log = o.log ?? (() => {}), model = kimi as unknown as OpenModel, { learn, held } = split(lessons);
  if (!learn.length || !held.length) throw new Error("the input translator needs at least four lessons");
  const saved = model.netSkills, others = saved.filter((s) => { const n = (s as { info?: { name: string } }).info?.name; return n !== INPUT_TRANSLATOR && n !== OUTPUT_TRANSLATOR; });
  let seed = (o.seed ?? 1) >>> 0;
  const rand = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), seed | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = <T>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];
  const loss = (moves: Move[], items: Example[]): number => {
    model.netSkills = moves.length ? [movesToSkill(kimi, moves), ...others] : others;
    model.resetCache();
    let total = 0, n = 0;
    for (const it of items) {
      const { ids, from } = typeof it === "string" ? { ids: kimi.pieces.encode(it), from: 1 } : it;
      const hs = kimi.hiddenStates(ids);
      for (let t = from - 1; t + 1 < ids.length; t++) { total += kimi.headLoss(hs[t], ids[t + 1], false).loss; n++; }
    }
    return total / Math.max(1, n);
  };
  const commands = (ls: TranslatorLesson[]) => ls.map((l) => chat(kimi, heard(l.ask), l.reply));
  try {
    const learnSet = commands(learn), heldSet = commands(held), plainHeld = held.map((l) => chat(kimi, l.ask, l.reply));
    const plainLoss = loss([], plainHeld), baseLoss = loss([], heldSet), learnBase = loss([], learnSet);
    log(`held-out replies: ${plainLoss.toFixed(4)} nats a piece when asked plainly, ${baseLoss.toFixed(4)} when asked in a command`);
    // What a command has that a plain message has not, and the pieces around a message Kimi knows from chats.
    const inPlain = new Set(lessons.flatMap((l) => kimi.chatIds([{ role: "user", content: l.ask }])));
    const count = new Map<number, number>();
    for (const l of lessons) for (const id of new Set(kimi.chatIds([{ role: "user", content: heard(l.ask) }]))) if (!inPlain.has(id)) count.set(id, (count.get(id) ?? 0) + 1);
    const from = [...count].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id]) => id);
    const to: Array<number | null> = [null, ...new Set([..."\n :.", "user", "User", "Question", "?", "the", "says"].flatMap((w) => { const p = kimi.pieces.encode(w); return p.length === 1 ? p : []; }))];
    const guess = (moves: Move[]): Move[] => {
      const next = moves.map((m) => ({ ...m }));
      if (next.length && rand() < 0.4) { const m = pick(next); m.much = Math.max(0.1, Math.min(1.5, m.much * (rand() < 0.5 ? 0.6 : 1.5))); return next; }
      const m: Move = { from: pick(from), to: pick(to), much: 0.25 + 0.75 * rand() };
      return [...next.filter((x) => x.from !== m.from), m];
    };
    let now: Move[] = [], nowLoss = learnBase, best = now, bestLoss = learnBase, misses = 0;
    const rounds: RepeatResult["rounds"] = [];
    for (let r = 1; from.length && r <= (o.guesses ?? 40) && !o.shouldStop?.(); r++) {
      const g = guess(now), l = loss(g, learnSet), kept = l < nowLoss;
      rounds.push({ round: r, loss: l, kept });
      log(`guess ${r}: ${l.toFixed(4)} (now ${nowLoss.toFixed(4)}) ${kept ? "kept" : "taken back"}`);
      if (kept) { now = g; nowLoss = l; misses = 0; if (l < bestLoss) { best = g; bestLoss = l; } }
      else if (++misses >= 8 && now.length) { now = now.filter((m) => m !== now[Math.floor(rand() * now.length)]); nowLoss = loss(now, learnSet); misses = 0; log(`jumped to ${nowLoss.toFixed(4)}`); }
    }
    const finalLoss = best.length ? loss(best, heldSet) : baseLoss;
    const guard: Example[] = [...GENERAL_TEXT.filter((_, i) => i % 2 === 1), ...plainHeld];
    const kept = best.length > 0 && finalLoss < baseLoss - (o.minGain ?? 0.01) && loss(best, guard) <= loss([], guard) + 0.02;
    log(`input translator ${kept ? "installed" : "not installed"}: held-out ${baseLoss.toFixed(4)} -> ${finalLoss.toFixed(4)}`);
    model.netSkills = saved;
    if (kept) {
      const skill = movesToSkill(kimi, best, { baseLoss, skillLoss: finalLoss, rounds: rounds.length });
      saveNetSkill(modelDir, skill);
      model.netSkills = [skill, ...saved.filter((s) => (s as { info?: { name: string } }).info?.name !== INPUT_TRANSLATOR)];
    }
    return { kept, baseLoss, finalLoss, rounds, moves: best, plainLoss, learnBase, learnLoss: bestLoss };
  } catch (err) { model.netSkills = saved; throw err; } finally { model.resetCache(); }
}
