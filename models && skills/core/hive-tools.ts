/**
 * The hive mind's three tools on the chat page (Zach, Dec 29: "hive mind tools Vote sujest message sumit"):
 *
 *   Suggest a message   each mind, on its own, suggests one message the person could send next
 *   Vote                every mind picks one of the messages (or of the answers in "/vote question: a | b | c")
 *   Submit              the winner is sent as the person's next message. The page does this, on the person's tap or /submit only
 *
 * The minds are one open model with a different way of looking each, one after the other.
 *
 * The small Kimi votes for whatever it reads last: 14 of 15 votes on Dec 23. So the ballots are turned: over the whole vote
 * each choice is read in each place equally often, and a mind that only votes for a place gives every choice the same count.
 * That comes out as a tie, and a tie has no winner. A winner needs more votes than every other choice.
 */
import type { ChatTurn } from "./open-model/chat-format.js";

export type HiveModel = (turns: ChatTurn[], o: { maxTokens: number }) => Promise<string>;

/** NEUROCLAW_HIVE_TOOLS=off: none of the three. */
export const hiveToolsOn = (env: NodeJS.ProcessEnv = process.env): boolean => !/^(0|off|false|no)$/i.test((env.NEUROCLAW_HIVE_TOOLS ?? "").trim());

export const MINDS: ReadonlyArray<{ name: string; looks: string; suggests: string }> = [
  { name: "Asker", looks: "You care most about whether something is clear and true.", suggests: "a question about something in the chat that is still unclear" },
  { name: "Doer", looks: "You care most about what gets the job done.", suggests: "a request for the next practical step" },
  { name: "Doubter", looks: "You look for what could go wrong.", suggests: "a question that checks whether the last answer is right" },
  { name: "Explorer", looks: "You care most about what is new and interesting.", suggests: "something new that goes further than the chat has so far" },
];

export const MAX_CHOICES = 6;
export const CHOICE_CHARS = 300;

export interface Suggestion { mind: string; text: string }
/** `choice`: which of the choices, from 0. Null when the mind gave no readable vote. */
export interface Ballot { mind: string; choice: number | null }
export interface VoteCount { choices: string[]; counts: number[]; ballots: Ballot[]; /** Null for a tie, or when nobody gave a vote. */ winner: number | null }

const oneLine = (s: unknown, max: number): string => String(s ?? "").replace(/[\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
const same = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The chat as the minds read it: the last messages, each cut short. */
const chatText = (history: ChatTurn[]): string =>
  history.slice(-8).map((t) => `${t.role === "user" ? "Person" : "AI"}: ${oneLine(t.content, 400)}`).join("\n") || "(nothing yet)";

/** The message in a mind's reply: its first line with words, without a label, a number or quotes. */
export function readMessage(reply: string): string {
  const line = String(reply ?? "").split("\n").map((l) => l.trim()).find((l) => /[\p{L}\p{N}]/u.test(l) && !/^(?:sure|here(?:'s| is)|okay|certainly)\b.*:$/i.test(l)) ?? "";
  return oneLine(line.replace(/^(?:[-*•]\s+|\d{1,2}[.)]\s+)/, "").replace(/^\**(?:person|user|message|next message|suggestion)\**\s*:\s*\**\s*/i, "").replace(/^["'“”*]+|["'“”*]+$/g, ""), CHOICE_CHARS);
}

/** One message from each mind. A mind that fails, or says what another already said, is left out. */
export async function hiveSuggest(model: HiveModel, history: ChatTurn[]): Promise<Suggestion[]> {
  const out: Suggestion[] = [];
  let failed: unknown;
  for (const m of MINDS) {
    let text = "";
    try {
      text = readMessage(await model([
        { role: "system", content: "You suggest the next message a person could send in their chat with an AI. You write it as the person, to the AI. You never answer it." },
        { role: "user", content: `The chat so far:\n${chatText(history)}\n\nWrite ${m.suggests}, as the person would type it to the AI. One message, under 20 words. Only the message.` },
      ], { maxTokens: 80 }));
    } catch (e) { failed = e; }
    if (text && !out.some((s) => same(s.text) === same(text))) out.push({ mind: m.name, text });
  }
  if (!out.length && failed) throw failed;
  return out;
}

/** The choices of a vote: one line each, no empty ones, none twice. */
export function cleanChoices(list: unknown): string[] {
  const seen = new Set<string>();
  return (Array.isArray(list) ? list : []).filter((x): x is string => typeof x === "string").map((x) => oneLine(x, CHOICE_CHARS))
    .filter((x) => { const k = same(x) || x; if (!x || seen.has(k)) return false; seen.add(k); return true; });
}

/** "Which is best: tea | coffee" -> the question and the choices. The question may be left out. Null without two choices. */
export function parseVote(text: string): { question: string; choices: string[] } | null {
  const t = String(text ?? "").trim();
  const bar = t.indexOf("|");
  if (bar < 0) return null;
  // The question ends at the last ": " or "? " before the first bar, so "at 10:30" stays whole.
  const head = /^([\s\S]*(?::(?=\s)|\?(?=\s)))\s+([\s\S]*)$/.exec(t.slice(0, bar));
  const question = head ? head[1].replace(/:$/, "").trim() : "";
  const choices = cleanChoices(((head ? head[2] : t.slice(0, bar)) + t.slice(bar)).split("|"));
  return choices.length >= 2 ? { question, choices } : null;
}

/**
 * Which of the choices a mind voted for, as it read them (from 0): its number, or the choice itself in words, which the
 * small Kimi writes for short ones ("Canberra", "9.9"). Null when there is none, more than one, or it can mean two.
 */
export function readVote(reply: string, shown: string[]): number | null {
  const t = String(reply ?? "").trim();
  const words = same(t), named = words ? shown.findIndex((c) => same(c) === words) : -1;
  const first = /^\W*(?:(?:my\s+)?(?:vote|choice|answer)\W+(?:is\W+)?)?(?:number\s+|option\s+|choice\s+)?(\d{1,2})\b(?![.,]\d)/i.exec(t);
  const found = first ? [first[1]] : [...new Set(t.match(/(?<![\d.,])\d{1,2}(?![.,]?\d)/g) ?? [])];
  const n = found.length === 1 ? Number(found[0]) - 1 : -1;
  const numbered = n >= 0 && n < shown.length ? n : -1;
  if (named >= 0 && numbered >= 0 && named !== numbered) return null; // "2", where 2 is also one of the choices
  return named >= 0 ? named : numbered >= 0 ? numbered : null;
}

/** How many minds vote on n choices: every choice is read in every place equally often. Two choices are read four times. */
export const votersFor = (n: number): number => (n === 2 ? 4 : n);

/** Every mind votes alone. Without a question the choices are messages to send next in the chat. */
export async function hiveVote(model: HiveModel, history: ChatTurn[], list: string[], question = ""): Promise<VoteCount> {
  const choices = cleanChoices(list);
  if (choices.length < 2) throw new Error("A vote needs at least two different choices.");
  if (choices.length > MAX_CHOICES) throw new Error(`A vote takes at most ${MAX_CHOICES} choices.`);
  const n = choices.length;
  const counts = choices.map(() => 0);
  const ballots: Ballot[] = [];
  let failed: unknown;
  for (let v = 0; v < votersFor(n); v++) {
    const m = MINDS[v % MINDS.length];
    const order = choices.map((_, i) => (i + v) % n);
    let choice: number | null = null;
    try {
      const said = readVote(await model([
        { role: "system", content: `You are one voter of several. ${m.looks} Read every choice before you vote. Where a choice stands in the list means nothing.` },
        { role: "user", content: [
          question ? "" : `The chat so far:\n${chatText(history)}`,
          question || "Which of these messages is the best one for the person to send to the AI next?",
          order.map((c, i) => `${i + 1}. ${choices[c]}`).join("\n"),
          "Vote for one. Answer with its number only.",
        ].filter(Boolean).join("\n\n") },
      ], { maxTokens: 24 }), order.map((c) => choices[c]));
      choice = said === null ? null : order[said];
    } catch (e) { failed = e; }
    if (choice !== null) counts[choice]++;
    ballots.push({ mind: m.name, choice });
  }
  if (failed && ballots.every((b) => b.choice === null)) throw failed;
  const most = Math.max(...counts);
  const top = counts.flatMap((c, i) => (c === most ? [i] : []));
  return { choices, counts, ballots, winner: most > 0 && top.length === 1 ? top[0] : null };
}
