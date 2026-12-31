/**
 * The hive mind in a chat (Zach, Dec 23: "Add hive mind"): several minds answer the SAME message, each on its own, and
 * the person gets one reply. (Split, split-chat.ts, is the other way round: different jobs.)
 *
 *   the message -> every mind answers it alone -> the answer most of them reached -> one reply
 *
 * - Thinking alone. No mind sees another's answer, or they would all follow the first one. They are one model, so each
 *   is given a different way of looking at the question.
 * - The vote is the answer itself. Each mind ends with its answer in a few words, and more than half landing on the same
 *   one decides it. The reply is one of those minds' own, word for word. There is no round of voting on each other's
 *   answers: the real small Kimi just picked whichever answer it was shown last (14 of 15 votes, Dec 23).
 * - No majority, or nothing to count (a poem, a plan): one more reply is written from all the answers.
 *
 * On its own it goes only to questions (isQuestion), where it was measured to be right more often than one AI. The first
 * mind's words are shown while it writes them, so the person has an answer to read while the others check it.
 *
 * Like a split it lives in memory only, takes turns on the one model, and costs several replies' time.
 */
import { runAsAi, stopSignal } from "./ai-lane.js";
import type { ChatTurn } from "./open-model/chat-format.js";
import { Board, NOT_AN_ORDER, WORD_NUMBERS, cut, showAgent, splitMaxMs, splitWish, type HiveAnswer, type PartResult, type SplitOptions, type SplitResult, type SplitWish } from "./split-chat.js";
import { modeWish } from "./team-modes.js";

export const MIN_MINDS = 3;
export const MAX_MINDS = 8;
const SHOWN_ANSWER = 2000;

/** How each mind looks at the question. The first MIN_MINDS are the ones used unless more are asked for. */
const MINDS: Array<{ name: string; look: string }> = [
  { name: "Reasoner", look: "Work it out one step at a time before you settle on the answer." },
  { name: "Skeptic", look: "Look for the trick, the wrong assumption or the usual mistake first, then answer." },
  { name: "Simplifier", look: "Find the plainest answer that is right, and leave out what is not needed." },
  { name: "Expert", look: "Answer as someone who has done this for years, with the details that matter." },
  { name: "Outsider", look: "Come at it from an angle most people would not try first." },
  { name: "Planner", look: "Think about what has to happen in what order, and what follows from it." },
  { name: "Tester", look: "Try your answer on an example or a check before you give it." },
  { name: "Helper", look: "Think about what the person really needs, and answer that." },
];

// ── When ────────────────────────────────────────────────────────────────

/** NEUROCLAW_HIVE_MIND=off: never. Otherwise when asked for in words, and for questions while the Hive box is on. */
export const hiveMindOn = (env: NodeJS.ProcessEnv = process.env): boolean => !/^(0|off|false|no)$/i.test((env.NEUROCLAW_HIVE_MIND ?? "").trim());

const SIZE = "(?:\\s+of\\s+(\\d{1,2}|two|three|four|five|six|seven|eight))?";
const HIVE_MIND = `(?:(?:the|your|my|our|a)\\s+)?hive[\\s-]?mind${SIZE}`;
const POLITE = "^\\s*(?:(?:please|now|ok(?:ay)?|hey|and|so|then|can you|could you|i want you to|i need you to|let'?s)[\\s,]+)*";
/** "/hive ...", "hive mind: ...", "ask the hive mind ...", "ask the hive ...", "answer this with the hive mind". */
const ORDERS = [
  new RegExp("^\\s*\\/hive(?:[\\s-]?mind)?(?=[\\s:,]|$)[\\s:,]*", "i"),
  new RegExp(`${POLITE}${HIVE_MIND}\\s*[:,]\\s*`, "i"),
  new RegExp(`${POLITE}(?:ask|use|have|let|get|consult)\\s+${HIVE_MIND}(?=[\\s.,:!?]|$)[\\s,:]*(?:(?:to|for|and)\\s+)?`, "i"),
  new RegExp(`${POLITE}(?:ask|consult)\\s+(?:the|your|my)\\s+hive(?=[\\s.,:!?]|$)[\\s,:]*(?:(?:to|and)\\s+)?`, "i"),
];
const AT_THE_END = new RegExp(`${POLITE}(?:answer|solve|think|decide|figure|work|do)\\b.{0,300}?[\\s,]+(?:with|using|as)\\s+${HIVE_MIND}\\s*[.!?]*\\s*$`, "i");
const WHAT_IT_THINKS = new RegExp(`${POLITE}what\\s+(?:does|do|would|did)\\s+${HIVE_MIND}\\s+(?:think|say)\\b`, "i");

/** The person asking for the hive mind in words: how many minds (when said) and what is left to answer. Null: they did not. */
export function askedForHive(text: string): { count?: number; question: string } | null {
  const t = String(text ?? "");
  for (const re of [...ORDERS, WHAT_IT_THINKS, AT_THE_END]) {
    const m = re.exec(t);
    if (!m) continue;
    if (re !== WHAT_IT_THINKS && NOT_AN_ORDER.test(m[0])) return null;
    const n = m[1] ? Number(m[1]) || WORD_NUMBERS[m[1].toLowerCase()] : 0;
    const rest = ORDERS.includes(re) ? t.slice(m[0].length).trim() : "";
    return { ...(n ? { count: Math.max(MIN_MINDS, Math.min(MAX_MINDS, n)) } : {}), question: rest || t.trim() };
  }
  return null;
}

const ASKED_OF_IT = "(?:(?:can|could|would|will)\\s+you\\s+(?:please\\s+)?|please\\s+)?";
/** Something to make or do, also when it is put as a question: "can you write me a poem?". */
const A_JOB = new RegExp(`^(?:and\\s+|so\\s+|then\\s+|now\\s+|ok(?:ay)?\\s+|hey\\s+|i\\s+(?:want|need)\\s+you\\s+to\\s+|let'?s\\s+)*${ASKED_OF_IT}(?:write|rewrite|make|create|draw|paint|build|generate|compose|design|draft|code|program|fix|change|edit|add|remove|delete|open|close|start|stop|run|install|download|send|email|text|call|play|turn|set|remind|schedule|save|remember|forget|translate|summari[sz]e|shorten|continue|go\\s+on|keep|find|search|look\\s+up|read|show|list|plan|help|act|pretend|tell\\s+me\\s+(?:a|another)\\s+(?:joke|story|poem))\\b`, "i");
/** Any other "can you ..." is a job too, unless what it asks for is an answer. */
const CAN_YOU = /^(?:can|could|would|will)\s+you\b(?!\s+(?:please\s+)?(?:tell|explain|say|answer|work\s+out|calculate|figure\s+out|solve|give\s+me\s+the\s+answer)\b)/i;
/** Chat, not a question with an answer to get right. */
const SMALL_TALK = /^(?:(?:hi|hey|hello|so|and|ok(?:ay)?|well|good\s+(?:morning|evening|afternoon))[\s,!.]+)*(?:how(?:\s+are|'?re|\s+r)\s+(?:you|u|things)|how(?:\s+is|'?s)\s+(?:it\s+going|life|everything|your)|how\s+(?:was|did)\s+your|how\s+have\s+you\s+been|how\s+do\s+you\s+(?:do|feel)|how\s+about|what(?:\s+is|'?s)\s+(?:up|new|going\s+on|your\s+name)|what\s+(?:about|are\s+you|do\s+you\s+(?:think\s+of\s+me|feel|want|like))|who\s+are\s+you|(?:are|do)\s+(?:you|u)\b(?!\s+know\s+(?:how|what|when|where|who|why|which|if|whether)\b)|did\s+you\b|have\s+you\b)/i;
/** Messages are often spoken, without a question mark: "how many days are in a leap year". */
const AUX = "(?:is|are|was|were|am|do|does|did|will|would|can|could|should|shall|has|have|had|might|must)";
const NO_MARK = new RegExp(`^(?:(?:and|so|but|then|ok(?:ay)?|hey|well)[\\s,]+)*(?:(?:how|who|whom|whose|when|where|why)(?:'s|\\s+${AUX})\\b|how\\s+(?:many|much|long|far|old|often|big|tall|fast|deep|high|heavy)\\b|(?:which|whose)\\s+\\w+|who\\s+(?!(?:i|we|you|he|she|they|cares|knows)\\b)\\w+|what(?:'s|s)?\\s+(?!an?\\b|i\\b|we\\b|you\\b|if\\b)\\w+|(?:is|are|was|were|does|did|should)\\s+(?:it|he|she|they|there|the|a|an|this|that|these|those|my|i|we)\\b)`, "i");
/** "if I have 3 apples and eat one how many are left" */
const RIDDLE = /^(?:if|when|a|an|there|suppose|say|given)\b.*\b(?:how\s+(?:many|much|long|far|old)|what(?:\s+is|'?s|\s+are)|who\s+is|which)\b/i;

/**
 * Whether a message is a question that has an answer. The hive mind goes by itself only to these: it was measured on them
 * (docs/HIVE_MIND.md), and not on writing, jobs or small talk, which stay with one AI.
 */
export function isQuestion(text: string): boolean {
  const t = String(text ?? "").trim().replace(/’/g, "'");
  if (t.split(/\s+/).length < 4 || /```/.test(t)) return false;
  const parts = t.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean);
  // A job anywhere in it makes it a job: "Write a poem about bees. Can it rhyme?"
  if (parts.some((p) => A_JOB.test(p) || CAN_YOU.test(p))) return false;
  const last = parts.filter((p) => /\?[\s"')\]]*$/.test(p)).pop();
  if (last) return !SMALL_TALK.test(last);
  return parts.some((p) => (NO_MARK.test(p) || RIDDLE.test(p)) && !SMALL_TALK.test(p));
}

/** Whether this message goes to the hive mind: it asks for it, or `on` (the page's Hive box, on by default) and it is a question. */
export function hiveWish(text: string, on = false, env: NodeJS.ProcessEnv = process.env): SplitWish | null {
  if (!hiveMindOn(env)) return null;
  const asked = askedForHive(text);
  if (asked) return { kind: "hive", inWords: true, ...(asked.count ? { count: asked.count } : {}) };
  return on && isQuestion(text) ? { kind: "hive" } : null;
}

/**
 * What to do with one message a person typed: a team mode, several agents, several minds, or (null) one AI. Their own words
 * come first, then what they picked on the page, and the hive mind that goes to questions by itself comes last.
 */
export function chatWish(text: string, boxes: { split?: boolean; hive?: boolean; mode?: unknown } = {}, env: NodeJS.ProcessEnv = process.env): SplitWish | null {
  const minds = hiveWish(text, boxes.hive === true, env);
  return modeWish(text, undefined, env) ?? (minds?.inWords ? minds : null) ?? modeWish(text, boxes.mode, env) ?? splitWish(text, boxes.split === true, env) ?? minds;
}

/** An ordinary reply's time, times this, is about what the hive takes: three replies, and sometimes a fourth. */
const TIMES_LONGER = MIN_MINDS + 1;
/**
 * Whether the hive mind has room before the person's own time limit ("Answer in"), going by what this computer has done.
 * Three minds cut off halfway are worse than one that finishes. Not known yet: it does not.
 */
export function hiveFits(limitAt: number | null | undefined, past: ReadonlyArray<{ kind: string; ms: number; ok: boolean; mode?: string }>, now = Date.now()): boolean {
  if (typeof limitAt !== "number") return true;
  const times = (mode?: string): number[] => past.filter((r) => r.kind === "chat" && r.ok && r.mode === mode).slice(-20).map((r) => r.ms).sort((a, b) => a - b);
  const own = times("hive"), plain = times();
  const expect = own.length >= 3 ? own[own.length >> 1] : plain.length >= 3 ? plain[plain.length >> 1] * TIMES_LONGER : Infinity;
  return expect <= limitAt - now;
}

// ── What each mind decided ──────────────────────────────────────────────

const LABEL = /(?:^|\s)[\s*_#>`-]*\bANSWER\b[\s*_`]*:[*_`]*/;
/** A last sentence that gives the answer: "So the final answer is 439." */
const CONCLUDES = /^\W*(?:so|therefore|thus|hence|in total|overall)\b|\b(?:answer|result|total)\b/i;

/**
 * A mind's reply, and what it decided in a few words. The small Kimi writes the ANSWER line it is asked for about half
 * the time, so without one a very short reply, or a last sentence that draws a conclusion, is read instead. Null: there
 * is nothing to count (a poem, or a reply that was cut off before it got there).
 */
export function readAnswer(reply: string): { text: string; answer: string | null } {
  const t = String(reply ?? "").trim();
  const at = LABEL.exec(t);
  const before = (at ? t.slice(0, at.index) : t).trim();
  const said = at ? t.slice(at.index + at[0].length).trim().split("\n")[0].replace(/[*_`]+$/, "").trim() : "";
  // The person sees the answer, not the label; and not twice when the sentence before it already said it.
  const text = !said ? before : before.slice(-160).includes(said.replace(/[.!]+$/, "")) ? before : [before, said].filter(Boolean).join("\n\n");
  if (said) return { text, answer: said.slice(0, 200) };
  const last = before.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean).pop() ?? "";
  if (before.length <= 60 && !before.includes("\n")) return { text, answer: before || null };
  return { text, answer: last.length <= 200 && /[.!][)\]"*\\]*$/.test(last) && CONCLUDES.test(last) ? last : null };
}

const NOT = /^(?:not|no|never|none|neither|cannot|isnt|arent|wont|dont|doesnt|cant)$/;
const wordsOf = (t: string): string[] => t.toLowerCase().replace(/['’]/g, "").replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/[^\p{L}\p{N}.]+/gu, " ").split(" ").map((w) => w.replace(/^\.+(?=\D|$)|\.+$/g, "")).filter((w) => w && w !== "the");

/**
 * Whether two answers say the same. With numbers, the last one decides ("17 times 23, plus 48 is 439" and "439"),
 * unless they count different things ("5 minutes", "5 hours"). Otherwise one has to be the other with more words
 * ("Paris", "Paris, France"), and never with a "not" added.
 */
export function sameAnswer(a: string, b: string): boolean {
  const x = wordsOf(a), y = wordsOf(b);
  if (!x.length || !y.length) return false;
  if (/^(?:yes|no)$/.test(x[0]) && /^(?:yes|no)$/.test(y[0])) return x[0] === y[0];
  const isNumber = (w: string): boolean => /^\d[\d.]*$/.test(w);
  const lastNumber = (w: string[]): number => w.reduce((at, v, k) => (isNumber(v) ? k : at), -1);
  const i = lastNumber(x), j = lastNumber(y);
  if ((i < 0) !== (j < 0)) return false;
  if (i >= 0) {
    const of = x[i + 1], other = y[j + 1];
    return Number(x[i]) === Number(y[j]) && (!of || !other || x.includes(other) || y.includes(of));
  }
  const [few, many] = x.length <= y.length ? [x, y] : [y, x];
  return few.every((w) => many.includes(w)) && !many.some((w) => !few.includes(w) && NOT.test(w));
}

/** The minds behind the answer that more than half of all of them reached, or none. */
export function agreeing(answers: Array<string | null>): number[] {
  let best: number[] = [];
  answers.forEach((a) => {
    const same = a === null ? [] : answers.flatMap((b, i) => (b !== null && sameAnswer(a, b) ? [i] : []));
    if (same.length > best.length) best = same;
  });
  return best.length * 2 > answers.length ? best : [];
}

/**
 * What a mind writes, as it can be shown: `hear` gets the words as they come, without the ANSWER line at the end, which is
 * for counting. The start of a line is held back until it is clear that it is not that label.
 */
export function withoutLabel(hear: (t: string) => void): (t: string) => void {
  let all = "", shown = 0;
  return (more) => {
    all += more;
    const at = LABEL.exec(all);
    const end = at ? at.index : all.length - (/(?:^|\s)[\s*_#>`-]*\b(?:A|AN|ANS|ANSW|ANSWE|ANSWER)?[\s*_`]*$/.exec(all)?.[0].length ?? 0);
    if (end > shown) { hear(all.slice(shown, end)); shown = end; }
  };
}

// ── Running ─────────────────────────────────────────────────────────────

/** Ask the hive mind one message. Null when no mind answered, so the caller can answer the ordinary way. */
export async function hiveChat(wish: SplitWish, o: SplitOptions): Promise<SplitResult | null> {
  const started = Date.now();
  const totalMs = o.totalMs ?? splitMaxMs();
  const maxTokens = o.maxTokens ?? 512;
  const count = Math.max(MIN_MINDS, Math.min(MAX_MINDS, wish.count ?? MIN_MINDS));
  const together = Math.max(1, Math.min(count, o.concurrency ?? 1));
  const question = askedForHive(o.prompt)?.question ?? o.prompt;
  // Every conversation starts with the same words, so the model reads the shared part only once.
  const turnsFor = (text: string): ChatTurn[] => [{ role: "system", content: o.system }, ...(o.history ?? []), { role: "user", content: `${question}\n\n----\n${text}` }];
  const left = (): number => totalMs - (Date.now() - started);
  const over = (): boolean => stopSignal()?.aborted === true || (totalMs > 0 && left() < 1000);
  /** A fair share of the time that is left, with `more` rounds of replies still to come after this one. */
  const limit = (waves: number, more: number): { deadlineMs?: number } => (totalMs > 0 ? { deadlineMs: Math.max(1, Math.floor(left() / (waves + more))) } : {});
  /** Runs one job per item, at most `together` at once; `waves` is how many turns on the model are left. */
  const each = async <T>(items: T[], job: (item: T, waves: number) => Promise<void>): Promise<void> => {
    let next = 0;
    await Promise.all(Array.from({ length: together }, async () => {
      while (next < items.length) { const waves = Math.ceil((items.length - next) / together); await job(items[next++], waves); }
    }));
  };

  // 1. Every mind answers alone.
  const short = new Map<number, string | null>();
  // The first mind's words are shown as it writes them. The label is not, and what stood behind it comes when it is done.
  let shown = "";
  const show = o.onText && ((t: string): void => { shown += t; o.onText!(t); });
  const minds: PartResult[] = MINDS.slice(0, count).map((m, i) => ({ id: i + 1, role: "researcher", name: m.name, task: m.look, after: [], status: "failed", text: "", why: "the time for this ran out", ms: 0, tries: 0 }));
  await each(minds, async (m, waves) => {
    if (over()) return;
    const t0 = Date.now();
    const finished = showAgent(m.name, question);
    const opts = { maxTokens, ...limit(waves, 1) };
    m.tries = 1;
    try {
      const turns = turnsFor(`Answer the message above. ${m.task} If it asks for a fact, a number or a choice, end with a last line: ANSWER: and only that, in as few words as possible.`);
      const out = await runAsAi(m.name, async () => (o.work ? o.work(m, turns, opts, { board: new Board(), ask: async () => "", names: [m.name] }) : { text: await o.model(turns, { ...opts, ...(m.id === 1 && show ? { onText: withoutLabel(show) } : {}) }) } as { text: string; tools?: string[] }));
      const read = readAnswer(out.text);
      m.text = read.text;
      short.set(m.id, read.answer);
      if (m.id === 1 && show && read.text.startsWith(shown.trim())) show(read.text.slice(shown.trimEnd().length));
      if (out.tools?.length) m.tools = out.tools;
      if (m.text) { m.status = "done"; delete m.why; } else m.why = "it gave no answer";
      if (opts.deadlineMs !== undefined && Date.now() - t0 >= opts.deadlineMs) m.cut = true;
    } catch (e) { m.why = (e as Error).message.slice(0, 200); }
    m.ms = Date.now() - t0;
    finished(m.text || m.why || "", m.status === "done", m.ms);
  });
  const ok = minds.filter((m) => m.status === "done");
  if (!ok.length) return null;
  const answers: HiveAnswer[] = ok.map((m) => ({ from: m.name, answer: short.get(m.id) ?? null }));
  const done = (text: string, joined: SplitResult["joined"], agreed: number[]): SplitResult =>
    ({ text, parts: minds, notes: [], plannedBy: "person", joined, ms: Date.now() - started, hive: { answers, agreed } });
  if (ok.length === 1) return done(ok[0].text, "vote", []);

  // 2. The answer most of them reached, in the words of the first mind that did.
  const same = agreeing(answers.map((a) => a.answer)).map((i) => ok[i]);
  if (same.length) return done(same[0].text, "vote", same.map((m) => m.id));

  // 3. No majority: one reply written from all of them.
  const merged = over() ? "" : (await runAsAi("Hive", () => o.model(turnsFor([
    "Several minds answered the message above, each on its own.",
    ...ok.map((m) => `[Answer ${m.id}]\n${cut(m.text, SHOWN_ANSWER)}`),
    "Write the one finished answer to the message. Where the answers differ, work out which is right. Keep code and facts exactly. Do not mention the minds or the answers.",
  ].join("\n\n")), { maxTokens: Math.max(maxTokens, 1024), ...limit(1, 0) })).catch(() => "")).trim();
  return merged ? done(merged, "ai", []) : done(ok[0].text, "vote", []);
}
