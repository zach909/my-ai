/**
 * The five team modes of a chat (Zach, Dec 27: "make Subagents, Boost, Workflows, Swarm, or Teamwork"): named ways to put
 * more work on one message. Off unless picked on the chat page, or asked for in the message ("/swarm ...").
 *
 *   Subagents   the main AI hands out 2 or 3 jobs. Each helper starts fresh, without the chat, and the main AI writes the answer
 *   Boost       one AI that answers twice without looking back, then works out which is right and writes the answer
 *   Workflows   steps in a fixed order, each one building on the ones before. The person's own steps, or a ready-made set
 *   Swarm       up to 8 small quick agents, one for each item of a list or each side of a question
 *   Teamwork    2 or 3 agents that do a part each, then read each other's work and improve their own
 *
 * How they differ from the two neighbours: Split (split-chat.ts) gives each part of a message to an agent that sees the
 * chat and puts the parts together. The hive mind asks several minds the same question.
 *
 * All of it runs on the one open model through `Crew`, which shares out the time, tries a failed agent once more, stops
 * with /stop, and shows who is working. The result has the shape of a split's, so the three dots under the reply list
 * what everybody wrote. It lives in memory only.
 */
import { replyTimeoutMs } from "./open-model/open-brain.js";
import { runAsAi, stopSignal } from "./ai-lane.js";
import {
  Board, MAX_PARTS, ROLE_LINE, cut, fallbackParts, fitParts, listItems, parsePlan, partsFromText, planPrompt, roleFor, showAgent, tidyParts,
  type Part, type PartResult, type Role, type SplitOptions, type SplitResult, type SplitWish, type TeamMode,
} from "./split-chat.js";
import type { ChatTurn } from "./open-model/chat-format.js";

/** What each mode is, for the picker. `replies`: how many replies the model writes, from the fewest to the most. */
export const TEAM_MODES: ReadonlyArray<{ id: TeamMode; name: string; what: string; replies: [number, number] }> = [
  { id: "subagents", name: "Subagents", what: "The main AI hands jobs to 2 or 3 helpers that start fresh, then writes the answer from their results.", replies: [4, 5] },
  { id: "boost", name: "Boost", what: "One AI answers twice, the second time from nothing, then works out which is right and writes the finished answer.", replies: [2, 3] },
  { id: "workflows", name: "Workflows", what: "Steps in order, each building on the last. Write your own (find facts -> write it -> check it) or it picks a set.", replies: [3, 4] },
  { id: "swarm", name: "Swarm", what: "Up to 8 small quick agents, one for each item of your list or each side of the question.", replies: [3, 10] },
  { id: "teamwork", name: "Teamwork", what: "2 or 3 agents do a part each, read each other's work, improve their own, and hand in one answer.", replies: [6, 8] },
];

const infoOf = (id: TeamMode) => TEAM_MODES.find((m) => m.id === id)!;

// ── When ────────────────────────────────────────────────────────────────

/** NEUROCLAW_TEAM_MODES=off: none of the five, however asked for. */
export const teamModesOn = (env: NodeJS.ProcessEnv = process.env): boolean => !/^(0|off|false|no)$/i.test((env.NEUROCLAW_TEAM_MODES ?? "").trim());

/** The most a mode takes: NEUROCLAW_TEAM_MODES_MAX_MS, default 30 minutes, 0 = no limit. "Answer in" on the page wins. */
export function modesMaxMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = (env.NEUROCLAW_TEAM_MODES_MAX_MS ?? "").trim();
  const n = Number(raw);
  return raw && Number.isFinite(n) && n >= 0 ? n : 30 * 60_000;
}

export const isTeamMode = (v: unknown): v is TeamMode => TEAM_MODES.some((m) => m.id === v);

const NAMES = "(sub-?agents?|boost|workflows?|swarm|team-?work)";
const SLASH = new RegExp(`^\\s*\\/${NAMES}(?=[\\s:,]|$)[\\s:,]*`, "i");
/** "use swarm mode to ...", "in boost mode, ...". The word "mode" is needed: "use boost to parse this" is about something else. */
const IN_WORDS = new RegExp(`^\\s*(?:please\\s+)?(?:use|in|with|turn on)\\s+(?:the\\s+)?${NAMES}\\s+mode\\b[\\s:,.]*(?:(?:to|and|for)\\s+)?`, "i");

/** The mode a message asks for itself, and what is left of the message. */
export function askedForMode(text: string): { mode: TeamMode; rest: string } | null {
  const t = String(text ?? "");
  const m = SLASH.exec(t) ?? IN_WORDS.exec(t);
  if (!m) return null;
  const word = m[1].toLowerCase().replace("-", "");
  const mode: TeamMode = word.startsWith("subagent") ? "subagents" : word.startsWith("workflow") ? "workflows" : (word as TeamMode);
  return { mode, rest: t.slice(m[0].length).trim() };
}

/**
 * Whether a message goes to a team mode. `picked` is the page's picker, which leaves a message of under four words alone:
 * a "hi" should not cost eight replies. Null: no mode, the message is read as ever.
 */
export function modeWish(text: string, picked?: unknown, env: NodeJS.ProcessEnv = process.env): SplitWish | null {
  if (!teamModesOn(env)) return null;
  const asked = askedForMode(text);
  if (asked) return asked.rest ? { kind: "asked", mode: asked.mode } : null;
  return isTeamMode(picked) && String(text ?? "").trim().split(/\s+/).length >= 4 ? { kind: "asked", mode: picked } : null;
}

// ── How long ────────────────────────────────────────────────────────────

export interface ModeTime { /** The expected time (ms), or null when nothing has been measured on this computer yet. */ ms: number | null; /** own: earlier runs of this mode. ordinary: an ordinary reply's time, times the replies. */ from: "own" | "ordinary" | null; replies: [number, number] }

const middle = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };

/** The time to expect of each mode, from the runs this computer has finished (run-clock.ts). */
export function modeTimes(past: ReadonlyArray<{ kind: string; ms: number; ok: boolean; mode?: string }>): Record<TeamMode, ModeTime> {
  const chats = past.filter((r) => r.kind === "chat" && r.ok);
  const plain = chats.filter((r) => !r.mode).slice(-50).map((r) => r.ms);
  return Object.fromEntries(TEAM_MODES.map(({ id, replies }) => {
    const own = chats.filter((r) => r.mode === id).slice(-20).map((r) => r.ms);
    if (own.length >= 3) return [id, { ms: Math.round(middle(own)), from: "own", replies }];
    if (plain.length >= 3) return [id, { ms: Math.round((middle(plain) * (replies[0] + replies[1])) / 2), from: "ordinary", replies }];
    return [id, { ms: null, from: null, replies }];
  })) as Record<TeamMode, ModeTime>;
}

// ── The crew ────────────────────────────────────────────────────────────

const SHOWN = 3000;
/** Every agent's words are read again by the next, and the small Kimi reads about as slowly as it writes. */
// Without a number of words: the small Kimi took "under 150 words" for a wish of the person's, and told the others to shorten the guide.
const BRIEF = "Give the work itself, not a description of it. Keep it short, without an introduction.";
/** "help with any additional questions": the small Kimi ends most plans with a part like this, which has nothing to do. */
const FILLER = /\b(?:any|other|additional|further|remaining)\b.{0,30}\b(?:questions?|tasks?|information|help|assistance|needs)\b/i;
/**
 * A reply that ends on the promise of an answer: "Let's break this down step by step." and nothing after it. The real
 * small Kimi stopped like that in 3 of 5 second tries, and its settling reply copied one over a right first answer (Dec 28).
 */
export const unfinished = (t: string): boolean => /(?:^|[.!?]\s|\n)[^.!?\n]*\b(?:let(?:'|’)?s|let us|we will|we(?:'|’)ll|I will|I(?:'|’)ll)\b[^.!?\n]*[.:]?\s*$|:\s*$/i.test(t.trim());
const wordsOf = (t: string): Set<string> => new Set(t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
/** A reply that only says the job again: the real small Kimi handed in "Check the first agent's work and correct what is wrong." (Dec 28). */
export function echoes(text: string, job: string): boolean {
  const a = wordsOf(text), b = wordsOf(job);
  const same = [...a].filter((w) => b.has(w)).length;
  return a.size >= 6 && same / (a.size + b.size - same) >= 0.7;
}
interface Job { role: Role; name: string; task: string; turns: ChatTurn[]; maxTokens?: number; /** Only thinks and writes, even with the tool harness on. */ noTools?: boolean; /** Its answer may well be in the words of the message (Boost). */ mayRepeat?: boolean; /** Not listed under the reply (a plan). */ quiet?: boolean }

/** thin: a written answer too short to be one. */
type Listed = PartResult & { thin?: boolean };

/** Runs the agents of one message on the one model. */
class Crew {
  readonly started = Date.now();
  readonly parts: Listed[] = [];
  readonly board = new Board();
  readonly together: number;
  /** Replies the model wrote, and how many are still to come (for sharing the time). */
  written = 0;
  toCome = 1;
  private readonly totalMs: number;
  constructor(readonly o: SplitOptions) {
    this.totalMs = o.totalMs ?? modesMaxMs();
    this.together = Math.max(1, Math.min(MAX_PARTS, o.concurrency ?? 1));
  }
  get base(): ChatTurn[] { return [{ role: "system", content: this.o.system }, ...(this.o.history ?? [])]; }
  /** The conversation with the message first, so every agent's starts with the same words and the model reads them once. */
  asked(text: string): ChatTurn[] { return [...this.base, { role: "user", content: `The person's message:\n${this.o.prompt}\n\n----\n${text}` }]; }
  /** Nothing more may start: stopped by the person, or out of time. */
  over(): boolean { return stopSignal()?.aborted === true || (this.totalMs > 0 && this.totalMs - (Date.now() - this.started) < 1000); }
  private share(): { deadlineMs?: number } {
    if (this.totalMs <= 0) return {};
    return { deadlineMs: Math.max(1, Math.floor((this.totalMs - (Date.now() - this.started)) / Math.max(1, Math.ceil(this.toCome / this.together)))) };
  }

  /** One agent's reply. Never throws: what went wrong is in the result. */
  async run(job: Job): Promise<Listed> {
    const r: Listed = { id: this.parts.length + 1, role: job.role, name: job.name, task: job.task, after: [], status: "failed", text: "", why: "the time for this ran out", ms: 0, tries: 0 };
    if (!job.quiet) this.parts.push(r);
    const t0 = Date.now();
    const finished = showAgent(job.name, job.task);
    while (r.tries < 2 && r.status !== "done" && !this.over()) {
      r.tries++;
      const began = Date.now();
      const opts = { maxTokens: job.maxTokens ?? this.o.maxTokens ?? 512, ...this.share() };
      try {
        const work = job.noTools ? undefined : this.o.work;
        const out: { text: string; tools?: string[] } = await runAsAi(job.name, async () => (work
          ? work(r, job.turns, opts, { board: this.board, ask: async () => "", names: [job.name] })
          : { text: await this.o.model(job.turns, opts) }));
        r.text = out.text.trim();
        const repeats = (t: string) => !job.mayRepeat && [job.task, this.o.prompt].some((j) => echoes(t, j));
        if (!job.quiet && repeats(r.text)) {
          this.written++;
          const again = work ? "" : (await runAsAi(job.name, () => this.o.model([...job.turns, { role: "assistant", content: r.text }, { role: "user", content: "That only says the job again. Now do it, in full." }], { ...opts, ...this.share() }))).trim();
          r.text = repeats(again) ? "" : again;
          if (!r.text) { r.tries = 2; r.why = "it only repeated its job"; break; }
        }
        if (!work && !job.quiet && unfinished(r.text) && !this.over()) {
          const more = await runAsAi(job.name, () => this.o.model([...job.turns, { role: "assistant", content: r.text }, { role: "user", content: "You stopped before the answer. Go on from there, and end with the answer itself." }], { ...opts, ...this.share() })).catch(() => "");
          if (more.trim()) { r.text += `\n\n${more.trim()}`; this.written++; }
        }
        if (out.tools?.length) r.tools = out.tools;
        if (r.text) { r.status = "done"; delete r.why; this.written++; } else r.why = "it gave no answer";
        const limit = opts.deadlineMs ?? replyTimeoutMs(); // without a deadline of its own a reply still has the app's limit
        if (r.text && limit > 0 && Date.now() - began >= limit) r.cut = true;
      } catch (e) { r.why = (e as Error).message.slice(0, 200); }
    }
    this.toCome = Math.max(1, this.toCome - 1);
    r.ms = Date.now() - t0;
    finished(r.text || r.why || "", r.status === "done", r.ms);
    return r;
  }

  /** Does `each` for every item, at most `together` at once, in order. */
  async all<T>(items: T[], each: (item: T, i: number) => Promise<void>): Promise<void> {
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(this.together, items.length) }, async () => { while (next < items.length) { const i = next++; await each(items[i], i); } }));
  }

  /** The AI's plan of who does what, or the parts the person spelled out. Always 2 to `most` parts. */
  async plan(most: number): Promise<{ parts: Part[]; by: "person" | "ai" }> {
    const said = partsFromText(this.o.prompt, most);
    if (said.length >= 2) return { parts: said, by: "person" };
    this.toCome = most + 2;
    const r = await this.run({ role: "helper", name: "Planner", task: "decide who does what", quiet: true, noTools: true, maxTokens: 48 * most,
      turns: [...this.base, { role: "user", content: planPrompt(this.o.prompt, { kind: "asked" }) }] });
    const plan = parsePlan(r.text, this.o.prompt);
    const real = Array.isArray(plan) ? tidyParts(plan.filter((p) => !FILLER.test(p.task))) : [];
    return { parts: Array.isArray(plan) ? fitParts(real.length >= 2 ? real : plan, most) : fallbackParts(this.o.prompt), by: "ai" };
  }

  /**
   * The one answer, written from what the agents handed in. The real small Kimi sometimes stops after its first line
   * ("Sure, let's plan a party!"), which would throw all of the work away: that counts as not written.
   */
  async write(name: string, results: PartResult[], how: string): Promise<Listed> {
    const r = await this.run({ role: "writer", name, task: "write the answer from the results", noTools: true, maxTokens: Math.max(this.o.maxTokens ?? 512, 1024),
      turns: this.asked(`The work is done. The results:\n\n${shown(results)}\n\n${how} Start with the answer to what was asked. Keep code and facts exactly. Do not mention the helpers.`) });
    const longest = Math.max(0, ...good(results).map((x) => x.text.length));
    if (r.status === "done" && longest > 400 && r.text.length < longest / 4) { r.thin = true; r.status = "failed"; r.why = "it stopped after a line, so here is what each one wrote"; }
    return r;
  }

  /** The reply, with a line for everything that did not get done. Null when there is none. */
  done(mode: TeamMode, text: string, joined: SplitResult["joined"], by: "person" | "ai" = "ai"): SplitResult | null {
    if (!text.trim() || stopSignal()?.aborted) return null;
    const line = (r: PartResult) => `- ${short(r.task)}`;
    const cutOff = this.parts.filter((r) => r.cut), missed = this.parts.filter((r) => r.status !== "done" && !r.thin);
    if (cutOff.length) text += `\n\nThe time ran out before these were finished:\n${cutOff.map(line).join("\n")}`;
    if (missed.length) text += `\n\nNot done:\n${missed.map((r) => `${line(r)} (${r.why})`).join("\n")}`;
    return { text, parts: this.parts, notes: this.board.notes, plannedBy: by, joined, ms: Date.now() - this.started, mode: { id: mode, name: infoOf(mode).name, replies: this.written } };
  }
}

const short = (task: string): string => (task.length > 90 ? `${task.slice(0, 89)}…` : task);
const good = (rs: PartResult[]): PartResult[] => rs.filter((r) => r.status === "done");
const shown = (rs: PartResult[]): string => good(rs).map((r) => `[${r.name}: ${short(r.task)}]\n${cut(r.text, SHOWN)}`).join("\n\n");
const sections = (rs: PartResult[]): string => (good(rs).length === 1 ? good(rs)[0].text : good(rs).map((r, i) => `${i + 1}. ${short(r.task)}\n\n${r.text}`).join("\n\n"));

// ── Subagents ───────────────────────────────────────────────────────────

async function subagents(c: Crew): Promise<SplitResult | null> {
  const { parts, by } = await c.plan(3);
  c.toCome = parts.length + 1;
  const results: PartResult[] = [];
  // In the plan's order: a part only ever waits for earlier ones. Those that wait for nothing may go together.
  const one = async (p: Part) => {
    const needs = p.after.map((id) => results[id - 1]).filter((r) => r?.status === "done");
    results[p.id - 1] = await c.run({ role: p.role, name: p.name, task: p.task, turns: [
      { role: "system", content: c.o.system },
      { role: "user", content: [
        `${ROLE_LINE[p.role]} You do one job for another AI, which reads only what you write here.`,
        `What the person asked for, so you know what it is for:\n${cut(c.o.prompt, 1500)}`,
        needs.length ? `What you build on:\n${shown(needs)}` : "",
        `Your job, and only this:\n${p.task}`,
        BRIEF,
      ].filter(Boolean).join("\n\n") },
    ] });
  };
  await c.all(parts.filter((p) => !p.after.length), one);
  for (const p of parts.filter((x) => x.after.length)) await one(p);
  if (!good(results).length) return null;
  const answer = await c.write("Main AI", results, "Write the one finished answer to the person's message from these results. Leave out what they did not ask for.");
  // The results themselves are still worth having when the last step fails.
  return answer.status === "done" ? c.done("subagents", answer.text, "ai", by) : c.done("subagents", sections(results), "sections", by);
}

// ── Boost ───────────────────────────────────────────────────────────────

const plainWords = (t: string): string => t.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, " ").replace(/\.(?=\s|$)/g, "").trim();

/**
 * The second try never sees the first one. Asking the real small Kimi to check its own answer was tried first and is
 * worthless: it wrote OK under right and wrong answers alike (Dec 27).
 */
async function boost(c: Crew): Promise<SplitResult | null> {
  c.toCome = 3;
  // Asked for exactly as an ordinary reply is, so Boost starts from what the person would have got.
  const first = await c.run({ role: "helper", name: "First try", mayRepeat: true, task: "answer the message", turns: [...c.base, { role: "user", content: c.o.prompt }] });
  // With the tool harness on the first try may have changed files; doing that twice would undo or repeat it, so this one only thinks.
  const second = await c.run({ role: "helper", name: "Second try", mayRepeat: true, task: "answer it again from nothing, watching for mistakes", noTools: true, turns: c.asked(
    "Answer the message above. First look for the trick, the wrong assumption or the usual mistake in it. Work it out one step at a time, and end with the answer itself.") });
  const both = good([first, second]);
  if (both.length < 2) return both.length ? c.done("boost", both[0].text, "last") : null;
  if (plainWords(first.text) === plainWords(second.text)) return c.done("boost", first.text, "last");
  const last = await c.run({ role: "helper", name: "Finished answer", mayRepeat: true, task: "work out which try is right and write the answer", noTools: true, maxTokens: Math.max(c.o.maxTokens ?? 512, 1024), turns: c.asked([
    "Two answers to the message above, each written without seeing the other. Either of them can be wrong.",
    ...both.map((r, k) => `[Answer ${k + 1}]\n${cut(r.text, SHOWN)}`),
    "Where they differ, work out which is right. Then write the one finished answer to the message, with the best of both. Keep code and facts exactly. Do not mention the two answers.",
  ].join("\n\n")) });
  // One that never got to its answer, or was cut off by the clock halfway, does not replace one that did.
  const best = [last, first, second].find((r) => r.status === "done" && !r.cut && !unfinished(r.text));
  return c.done("boost", (best ?? first).text, "last");
}

// ── Workflows ───────────────────────────────────────────────────────────

type Step = { role: Role; name: string; task: string };
/** The ready-made sets. The first whose words are in the message is used; the last fits anything. */
export const WORKFLOWS: ReadonlyArray<{ id: string; when: RegExp; steps: Step[] }> = [
  { id: "code", when: /\b(?:code|script|function|program|bug|regex|sql|html|css|python|javascript|typescript|rust|app|website)\b/i, steps: [
    { role: "researcher", name: "Plan", task: "Plan the code in a few lines: what goes in, what comes out, and the cases that are easy to get wrong. No code yet." },
    { role: "coder", name: "Write", task: "Write the code from the plan." },
    { role: "checker", name: "Test", task: "Go through the code by hand with two examples, one of them a case that is easy to get wrong. Say what comes out, and what is broken." },
    { role: "coder", name: "Finish", task: "Give the finished code with everything the test found put right, and one line on how to use it." },
  ] },
  { id: "decide", when: /\b(?:should i|which|better|best|choose|decide|pick|versus|vs|or not)\b/i, steps: [
    { role: "researcher", name: "Options", task: "List the real options, and what matters for this choice." },
    { role: "checker", name: "Compare", task: "Say what is good and what is bad about each option, for what matters here." },
    { role: "helper", name: "Decide", task: "Pick one and say why in a few sentences. Say what would change your mind." },
  ] },
  { id: "write", when: /\b(?:write|draft|email|e-mail|letter|essay|story|poem|post|speech|blog|article|song)\b/i, steps: [
    { role: "researcher", name: "Outline", task: "Say who it is for and list the points it has to make, in order." },
    { role: "writer", name: "Draft", task: "Write the whole text from the outline." },
    { role: "writer", name: "Edit", task: "Give the finished text: cut what is not needed, fix what is clumsy or wrong. Only the text." },
  ] },
  { id: "learn", when: /\b(?:what|why|how|explain|research|find out|learn|history|compare|tell me about)\b/i, steps: [
    { role: "researcher", name: "Questions", task: "List the 3 to 5 smaller questions that have to be answered first." },
    { role: "researcher", name: "Findings", task: "Answer each of those questions in a few sentences. Say when you are not sure." },
    { role: "writer", name: "Explain", task: "Give the finished answer from the findings, plainly and in order." },
  ] },
  { id: "job", when: /(?:)/, steps: [
    { role: "helper", name: "Understand", task: "Say in a few lines what is wanted and how to tell when it is done." },
    { role: "helper", name: "Do", task: "Do the whole job." },
    { role: "helper", name: "Finish", task: "Check the work against what is wanted, and give the finished result with anything wrong put right." },
  ] },
];

/** The steps the person wrote: "find facts -> write it -> check it", or a list. Empty when they wrote none. */
export function ownSteps(text: string): string[] {
  const t = String(text ?? "").trim();
  const line = t.split("\n").find((l) => /\S\s*(?:->|→|=>)\s*\S/.test(l));
  const steps = line ? line.replace(/^(?:steps?|workflow)\s*:\s*/i, "").split(/\s*(?:->|→|=>)\s*/) : listItems(t);
  const clean = steps.map((s) => s.trim()).filter(Boolean);
  return clean.length >= 2 ? clean : [];
}

async function workflows(c: Crew): Promise<SplitResult | null> {
  const own = tidyParts(ownSteps(c.o.prompt).map((task) => ({ task })));
  const steps: Step[] = own.length >= 2 ? own.map((p, i) => ({ role: p.role, name: `Step ${i + 1}`, task: p.task })) : WORKFLOWS.find((w) => w.when.test(c.o.prompt))!.steps;
  c.toCome = steps.length;
  const results: PartResult[] = [];
  for (const [i, s] of steps.entries()) {
    const before = good(results);
    const r = await c.run({ ...s, turns: c.asked([
      `This is done in ${steps.length} steps, and you do step ${i + 1}. ${ROLE_LINE[s.role]}`,
      before.length ? `What the steps before gave:\n${shown(before)}` : "",
      `Your step, and only this:\n${s.task}`,
    ].filter(Boolean).join("\n\n")) });
    results.push(r);
    if (r.status !== "done") {
      // Everything after it builds on it.
      for (const [k, rest] of steps.slice(i + 1).entries()) c.parts.push({ ...rest, id: i + k + 2, after: [], status: "skipped", text: "", why: `it needed step ${i + 1}, which was not done`, ms: 0, tries: 0 });
      break;
    }
  }
  const last = results[results.length - 1];
  if (!good(results).length) return null;
  // The person's own steps were each asked for, so each is shown. In a ready-made set only the last one is the answer.
  return own.length >= 2 || last.status !== "done" ? c.done("workflows", sections(results), "sections", own.length >= 2 ? "person" : "ai") : c.done("workflows", last.text, "last");
}

// ── Swarm ───────────────────────────────────────────────────────────────

/** The items of the person's list, one word ("- France") or more. */
const givenItems = (text: string): string[] => text.split("\n").map((l) => /^\s*(?:[-*•]|\d{1,2}[.)])\s+(\S.*)$/.exec(l)?.[1].trim() ?? "").filter(Boolean);
/** For when the AI's own list cannot be read. */
const SIDES = ["the most important facts", "a concrete example", "what usually goes wrong", "what it costs in time or money", "the best argument against it", "the first thing to do"];

/** Short lines from a reply that was asked for a list. */
export function readList(reply: string): string[] {
  const lines = String(reply ?? "").split("\n").map((l) => l.replace(/[*_`#]/g, "").trim());
  const items = lines.map((l) => /^(?:[-•]|\d{1,2}[.):])\s*(\S.*)$/.exec(l)?.[1].trim() ?? "").filter((l) => l.length >= 3 && l.length <= 200);
  return [...new Set(items)].slice(0, MAX_PARTS);
}

async function swarm(c: Crew): Promise<SplitResult | null> {
  const given = givenItems(c.o.prompt);
  let items = given;
  if (given.length > MAX_PARTS) {
    items = Array.from({ length: MAX_PARTS }, (_, g) => given.slice(Math.floor((g * given.length) / MAX_PARTS), Math.floor(((g + 1) * given.length) / MAX_PARTS)).join("; and "));
  } else if (given.length < 2) {
    c.toCome = 8;
    const r = await c.run({ role: "helper", name: "Scout", task: "list the sides of it", quiet: true, noTools: true, maxTokens: 160,
      turns: c.asked("Do not answer the message yet. List 6 different small things to look into for a good answer, each one short. Write only the list, one on each line, starting with its number.") });
    items = readList(r.text);
    if (items.length < 2) items = SIDES;
  }
  const listed = given.length >= 2;
  c.toCome = items.length + (listed ? 0 : 1);
  const results: PartResult[] = [];
  await c.all(items, async (task, i) => {
    // Many at once and all of them small: they look things up and write, and never change a file.
    results[i] = await c.run({ role: "researcher", name: `Bee ${i + 1}`, task, maxTokens: listed ? 256 : 160, turns: c.asked(listed
      ? `Several quick agents do this message, one for each item. Do what it asks for this item only, in at most 5 sentences:\n${task}`
      : `Several quick agents look at this message from different sides. Yours, and only this, in at most 4 sentences:\n${task}`) });
  });
  if (!good(results).length) return null;
  if (listed) return c.done("swarm", sections(results), "sections", "person");
  const answer = await c.write("Queen", results, "Write the one finished answer to the person's message from these notes. Drop what repeats or does not matter.");
  return answer.status === "done" ? c.done("swarm", answer.text, "ai") : c.done("swarm", sections(results), "sections");
}

// ── Teamwork ────────────────────────────────────────────────────────────

/** A member who has nothing to change after reading the others. */
const KEEP = /^\W*KEEP\b/;

async function teamwork(c: Crew): Promise<SplitResult | null> {
  const { parts, by } = await c.plan(3);
  c.toCome = parts.length * 2 + 1;
  const names = parts.map((p) => `${p.name}: ${short(p.task)}`).join("\n");
  const work: PartResult[] = [];
  // Round 1: one after the other, so each sees what is already there.
  for (const p of parts) {
    work.push(await c.run({ role: p.role, name: p.name, task: p.task, turns: c.asked([
      `You are ${p.name}, in a team of ${parts.length} that makes one answer together:\n${names}`,
      good(work).length ? `Finished so far:\n${shown(work)}` : "",
      `${ROLE_LINE[p.role]} Your part, and only this:\n${p.task}\n${BRIEF}`,
    ].filter(Boolean).join("\n\n")) }));
  }
  if (!good(work).length) return null;
  // Round 2: everybody has read everything, and improves their own part or leaves it.
  const latest = [...work];
  if (good(work).length > 1) {
    for (const [i, p] of parts.entries()) {
      if (work[i].status !== "done") { c.toCome = Math.max(1, c.toCome - 1); continue; }
      const r = await c.run({ role: p.role, name: `${p.name}, second look`, task: `improve: ${p.task}`, turns: c.asked([
        `You are ${p.name}, in a team of ${parts.length} that makes one answer together. The others' work:\n${shown(latest.filter((_x, k) => k !== i))}`,
        `Your own part so far (${p.task}):\n${cut(work[i].text, SHOWN)}`,
        "Now that you have read theirs: if yours is wrong, does not fit theirs, or repeats them, write your whole part again, better. If it is fine, write only KEEP.",
      ].join("\n\n")) });
      if (r.status === "done" && KEEP.test(r.text)) { r.text = "Nothing to change."; c.board.add(p.name, "*", "My part fits yours, I leave it as it is."); }
      else if (r.status === "done") { latest[i] = { ...r, name: p.name, task: p.task }; c.board.add(p.name, "*", "I changed my part after reading yours."); }
      else c.parts.splice(c.parts.indexOf(r), 1); // the first version stands, so nothing is missing
    }
  } else c.toCome = 1;
  const answer = await c.write("Team", latest, "Write the team's one finished answer to the person's message from all the parts. Where they disagree, work out which is right.");
  return answer.status === "done" ? c.done("teamwork", answer.text, "ai", by) : c.done("teamwork", sections(latest), "sections", by);
}

// ── ─────────────────────────────────────────────────────────────────────

const RUN: Record<TeamMode, (c: Crew) => Promise<SplitResult | null>> = { subagents, boost, workflows, swarm, teamwork };

/** Answer one message with the mode in `wish`. Null when nobody got anything done, so the caller can answer the ordinary way. */
export async function teamModeChat(wish: SplitWish, o: SplitOptions): Promise<SplitResult | null> {
  if (!wish.mode) return null;
  return RUN[wish.mode](new Crew({ ...o, prompt: askedForMode(o.prompt)?.rest || o.prompt }));
}
