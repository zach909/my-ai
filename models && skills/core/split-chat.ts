/**
 * Splitting one chat between several agents (Zach, Dec 22: "the AI can split the conversation and send two agents to do
 * two different things or divide the conversation more ways").
 *
 *   the message -> is it worth splitting? (words only, costs nothing) -> parts -> agents -> one answer
 *
 * - The parts. When the person already spelled them out ("one agent to ..., another to ...", or a list), those are the
 *   parts. Otherwise the AI writes the plan itself, and may answer ONE: better done by one AI.
 * - The agents. Each is the same model with a role, the whole conversation, and only its own part to do. A part can wait
 *   for others (`after`), and it can only wait for earlier ones, so a plan can never wait on itself in a circle.
 * - Shared notes. `Board` holds what agents tell each other: notes for everybody and questions to one agent. An agent
 *   starting later reads the notes and the finished parts it waits for.
 * - The answer. Parts that have nothing to do with each other are put one under the other, word for word. Parts that
 *   build on each other are written into one answer. A part that failed is always named, by this code and not the model.
 *
 * It all lives in memory: nothing about a chat is written to disk here. The model is a function passed in, so this file
 * has no engine and a test can drive it with scripted replies.
 *
 * On one computer there is one model. Unless NEUROCLAW_PARALLEL_AI=on (batched writing) the agents take turns on it, so
 * a split is about doing different things separately, not about being faster. Every agent's conversation starts with the
 * same words, so the model reads the shared part only once.
 */
import { runAsAi } from "./ai-lane.js";
import { sharedBunCommands } from "./bun-commands.js";
import type { ChatTurn } from "./open-model/chat-format.js";

export const MAX_PARTS = 8;
/** Questions one agent may put to the others. */
export const MAX_ASKS = 2;
const MAX_NOTES = 40, NOTE_CHARS = 400, SHOWN_RESULT = 3000;

export const ROLES = ["researcher", "coder", "writer", "checker", "helper"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LINE: Record<Role, string> = {
  researcher: "You find things out and say what is known, what is not, and how sure you are.",
  coder: "You write working code and say in a line how to use it.",
  writer: "You write the text itself, ready to use.",
  checker: "You check the others' work: say plainly what is wrong and give the corrected version of only that.",
  helper: "You do the task yourself and give the result.",
};

export interface Part { id: number; role: Role; name: string; task: string; after: number[] }
export interface PartResult extends Part { status: "done" | "failed" | "skipped"; text: string; why?: string; ms: number; tries: number; tools?: string[]; /** The time ran out while it was writing. */ cut?: boolean }
export interface BoardNote { from: string; to: string; text: string }
export interface SplitResult {
  text: string;
  parts: PartResult[];
  notes: BoardNote[];
  /** Who made the parts: the person's own words, or the AI. */
  plannedBy: "person" | "ai";
  /** sections: the parts one under the other. ai: written into one answer. last: the last part is the answer. */
  joined: "sections" | "ai" | "last" | "vote";
  ms: number;
  /** Set when a team mode made the reply (core/team-modes.ts): which one, and how many replies the model wrote for it. */
  mode?: { id: TeamMode; name: string; replies: number };
  /** Set when the parts are a hive mind's minds, all on the same question (core/hive-chat.ts). */
  hive?: { answers: HiveAnswer[]; agreed: number[] };
}
/** What one mind decided, in a few words; null when there was nothing to count. `agreed` above: the parts' ids behind the reply. */
export interface HiveAnswer { from: string; answer: string | null }
export type TeamMode = "subagents" | "boost" | "workflows" | "swarm" | "teamwork";
/**
 * asked: the person asked for agents. maybe: the message holds several asks and the Split switch is on. mode: a team mode (core/team-modes.ts).
 * hive: several minds on the same question (core/hive-chat.ts); `inWords` when the message itself asks for it.
 */
export interface SplitWish { kind: "asked" | "maybe" | "hive"; count?: number; mode?: TeamMode; inWords?: boolean }

// ── Is it worth splitting? ──────────────────────────────────────────────

/** NEUROCLAW_SPLIT_CHAT: off | ask (default: when the person asks for it) | auto (also when a message holds several asks). */
export function splitMode(env: NodeJS.ProcessEnv = process.env): "off" | "ask" | "auto" {
  const v = (env.NEUROCLAW_SPLIT_CHAT ?? "").trim().toLowerCase();
  if (/^(0|off|false|no)$/.test(v)) return "off";
  return /^(1|on|true|yes|auto)$/.test(v) ? "auto" : "ask";
}

export const WORD_NUMBERS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, couple: 2 };
const COUNT = "(?:\\d{1,2}|two|three|four|five|six|seven|eight|(?:a )?couple(?: of)?|several|multiple|many|some|a few|different|separate|more)";
const AGENTS = "(?:sub-?)?(?:agents?|a\\.?i\\.?'?s?|helpers|workers)";
const VERB = "(?:write|make|find|look|search|check|fix|explain|compare|plan|draft|summari[sz]e|translate|build|create|list|give|tell|show|research|design|test|review|calculate|work out|figure out|help|send|read|open|add)";
const TEAM = new RegExp(`\\b(?:send|sends|use|have|get|spawn|start|launch|make|put|give|let|assign|with|by|between|among|across|into|to)\\b[^.?!\\n]{0,40}?\\b(${COUNT})\\s+(?:[a-z-]+\\s+){0,2}?(?:sub-?agents|agents|ais|a\\.i\\.s|helpers|workers)\\b`, "i");
const ONE_ANOTHER = new RegExp(`\\b(?:one|an|first|1)\\s+${AGENTS}\\b[^\\n]{3,300}?\\b(?:another|other|second|2)\\s+(?:${AGENTS}\\b|one\\b|to\\b|should\\b|can\\b|will\\b|${VERB}\\b)`, "i");
const SPLIT_CHAT = /\b(?:split|divide|break)\s+(?:up\s+)?(?:this|the|our|my)\s+(?:conversation|chat)\b/i;
export const NOT_AN_ORDER = /^\s*(?:and |so |but )?(?:how|what|what's|why|when|who|where|which|is|are|does|did|explain|tell me (?:about|how|what|why))\b|\b(?:don'?t|do not|never|without)\s+(?:send|use|split|spawn|start|divide|make)/i;

/** The person asking for agents: how many (when said), or null. Read a sentence at a time, so a question about agents is not an order. */
export function askedToSplit(text: string): { count?: number } | null {
  const t = String(text ?? "").slice(0, 4000);
  if (/^\s*\/split\b/i.test(t)) return {};
  for (const s of t.split(/(?<=[.?!])\s+|\n+/)) {
    if (NOT_AN_ORDER.test(s)) continue;
    const m = TEAM.exec(s);
    if (m) {
      const w = m[1].toLowerCase().replace(/^a /, "").replace(/ of$/, "");
      const n = Number(w) || WORD_NUMBERS[w];
      if (n === 1) continue;
      return n ? { count: Math.min(MAX_PARTS, n) } : {};
    }
    if (ONE_ANOTHER.test(s) || SPLIT_CHAT.test(s)) return {};
  }
  return null;
}

const LIST_ITEM = /^\s*(?:[-*•]|\d{1,2}[.)])\s+(\S.*)$/;

const ORDER = new RegExp(`^(?:and |then |also |please |can you |could you |i want you to |i need you to )*${VERB}\\b`, "i");

export const listItems = (text: string): string[] => text.split("\n").map((l) => LIST_ITEM.exec(l)?.[1].trim() ?? "").filter((x) => x.split(/\s+/).length >= 2);

/** Whether a message holds two or more separate asks. Only decides if the AI is asked for a plan; it can still say ONE. */
export function looksMultiPart(text: string): boolean {
  const t = String(text ?? "").trim();
  if (t.length < 40) return false;
  if (listItems(t).length >= 2) return true;
  const asks = t.split(/(?<=[.?!;])\s+|\n+|,?\s+(?:and also|and then|then|also)\s+/i).map((s) => s.trim())
    .filter((s) => s.split(/\s+/).length >= 3 && (/\?$/.test(s) || ORDER.test(s)));
  return asks.length >= 2;
}

/** What to do with one message a person typed. `on` is the page's Split switch. */
export function splitWish(text: string, on = false, env: NodeJS.ProcessEnv = process.env): SplitWish | null {
  const mode = splitMode(env);
  if (mode === "off") return null;
  const asked = askedToSplit(text);
  if (asked) return { kind: "asked", ...asked };
  return (on || mode === "auto") && looksMultiPart(text) ? { kind: "maybe" } : null;
}

// ── The parts ───────────────────────────────────────────────────────────

export function roleFor(task: string): Role {
  if (/^\W*(?:(?:double[- ]?)?check|verify|review|proofread|test)\b/i.test(task)) return "checker";
  if (/^\W*(?:find|look|search|research|compare|investigate|what|who|when|where|which|why|how)\b/i.test(task)) return "researcher";
  if (/\b(?:code|script|function|program|bug|regex|sql|html|css|python|javascript|typescript|rust)\b/i.test(task)) return "coder";
  if (/^\W*(?:write|draft|summari[sz]e|translate|rewrite|name)\b/i.test(task)) return "writer";
  return "helper";
}

/** Raw parts made safe: numbered from 1, distinct names, no repeats, waiting only on earlier parts. */
export function tidyParts(raw: Array<{ role?: unknown; task?: unknown; after?: unknown; id?: unknown }>): Part[] {
  const out: Part[] = [];
  const seen = new Set<string>();
  const newId = new Map<number, number>();
  const used = new Map<Role, number>();
  for (const [i, r] of raw.entries()) {
    const task = String(r?.task ?? "").replace(/\s+/g, " ").trim().slice(0, 1000);
    const key = task.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (key.length < 3 || seen.has(key) || out.length >= MAX_PARTS) continue;
    seen.add(key);
    const said = String(r?.role ?? "").toLowerCase().trim();
    const role = (ROLES as readonly string[]).includes(said) ? (said as Role) : roleFor(task);
    const id = out.length + 1;
    const after = [...new Set((Array.isArray(r?.after) ? r.after : []).map((n) => newId.get(Number(n))).filter((n): n is number => n !== undefined))];
    newId.set(Number.isInteger(r?.id) ? Number(r.id) : i + 1, id);
    const n = (used.get(role) ?? 0) + 1;
    used.set(role, n);
    out.push({ id, role, name: role[0].toUpperCase() + role.slice(1) + (n > 1 ? ` ${n}` : ""), task, after });
  }
  return out;
}

/** The later of two things in a list often means the one before: "write it" then "test it". */
const LEANS_BACK = /\b(?:it|that|them|those|these|the (?:result|results|above|code|text|draft|findings|answer))\b/i;
const chain = (tasks: string[]) => tasks.map((task, i) => ({ task, after: i > 0 && LEANS_BACK.test(task) ? [i] : [] }));

/** Neighbouring tasks put together so there are at most `n`. Nothing the person asked for is dropped. */
function group(tasks: string[], n: number): string[] {
  if (tasks.length <= n) return tasks;
  const out: string[] = [];
  for (let g = 0; g < n; g++) out.push(tasks.slice(Math.floor((g * tasks.length) / n), Math.floor(((g + 1) * tasks.length) / n)).join("; and "));
  return out;
}

/** A plan with more parts than the agents asked for: neighbouring parts go to one agent, and it waits for whatever any of them needs. */
export function fitParts(parts: Part[], n: number): Part[] {
  if (parts.length <= n) return parts;
  const of = (i: number) => Math.min(n - 1, Math.floor((i * n) / parts.length));
  const groups = Array.from({ length: n }, (_, g) => parts.filter((_p, i) => of(i) === g));
  return tidyParts(groups.map((ps, g) => ({
    role: ps[0].role, task: ps.map((p) => p.task.replace(/\.$/, "")).join("; and "),
    after: ps.flatMap((p) => p.after).map((id) => of(id - 1) + 1).filter((id) => id <= g),
  })));
}

const EACH = new RegExp(`(?:^|[\\s,;:])(?:and\\s+|then\\s+)?(?:have\\s+|let\\s+|send\\s+|get\\s+)?(?:the\\s+)?(?:one|first|second|third|fourth|another|other|last|agent\\s+\\d)(?:\\s+(?:sub-?agent|agent|ai|helper|one))?\\s+(?:(?:to|should|can|will|could|does|must|who|that)\\s+|(?=${VERB}\\s))`, "gi");

/** The parts the person spelled out: "one agent to X and another to Y", or a list. Empty when they did not. */
export function partsFromText(text: string, count?: number): Part[] {
  const t = String(text ?? "").replace(/^\s*\/split\b:?/i, "").trim();
  const marks = [...t.matchAll(EACH)];
  if (marks.length >= 2) {
    const tasks = marks.map((m, i) => t.slice(m.index! + m[0].length, marks[i + 1]?.index ?? t.length).replace(/[\s,;:.]+(?:and|then)?\s*$/i, "").trim());
    return tidyParts(chain(group(tasks, count ?? MAX_PARTS)));
  }
  const items = listItems(t);
  return items.length >= 2 ? tidyParts(chain(group(items, count ?? MAX_PARTS))) : [];
}

/** When the AI's plan cannot be read: the halves around "and", or one agent doing it and another checking it. */
export function fallbackParts(text: string): Part[] {
  const job = String(text).replace(/^\s*\/split\b:?/i, "").replace(TEAM, "").replace(/^[\s,:;.]*(?:(?:please|that|and|to)\s+)*/i, "").trim() || text;
  const halves = job.split(/\s+and(?: then| also)?\s+/i).map((s) => s.trim());
  if (halves.length >= 2 && halves.length <= MAX_PARTS && halves.every((h) => h.split(/\s+/).length >= 3 && ORDER.test(h))) return tidyParts(chain(halves));
  return tidyParts([{ task: job }, { role: "checker", task: "Check the first agent's work and correct what is wrong", after: [1] }]);
}

const messageFirst = (prompt: string): string => `The person's message:\n${prompt}\n\n----\n`;

const EXAMPLE = { message: "help me start a garden", lines: ["1. researcher: find vegetables that grow in shade", "2. writer: write a planting calendar for them (after 1)"] };
/** A small model sometimes hands the example or a blank form back instead of a plan. */
const NOT_A_TASK = (task: string): boolean => /^(?:what to do|the task|your task|task|\.+)$/i.test(task) || EXAMPLE.lines.some((l) => l.includes(`: ${task}`));

export function planPrompt(prompt: string, wish: SplitWish): string {
  return messageFirst(prompt) + [
    "Do not answer the message yet. Split the work between separate agents that each do a different part.",
    `Write one line for each part: its number, a role, and the task in your own words. For another message, "${EXAMPLE.message}", the lines would be:\n${EXAMPLE.lines.join("\n")}`,
    `Roles: ${ROLES.join(", ")}. Write "(after 1)" only when a part needs the result of an earlier one.`,
    wish.kind === "asked"
      ? (wish.count ? `Use ${wish.count} parts.` : `Use 2 to 4 parts.`)
      : "Use 2 to 4 parts. If it is really one job, write only the word ONE.",
    "Write only the lines, for the person's message above.",
  ].join("\n");
}

const USES_EARLIER = /\b(?:based on|using|from|with) (?:the|its|this|that|these|those) (?:\w+ )?(?:research|results?|findings|facts|information|outline|draft|code|function|list)\b/i;

const FROM_EXAMPLE = /\b(?:vegetables|planting calendar)\b/i;

/** The AI's plan. "one": it would rather not split. Null: not a plan. With the message, a plan is read only up to the example. */
export function parsePlan(reply: string, prompt?: string): Part[] | "one" | null {
  let lines = String(reply ?? "").split("\n").map((l) => l.replace(/[*_`]/g, "").trim()).filter(Boolean);
  // The real small Kimi, planning a runner's month, went on into the example's garden after its own four lines (Dec 28).
  if (prompt !== undefined && !/garden|vegetable|plant|grow/i.test(prompt)) {
    const at = lines.findIndex((l) => FROM_EXAMPLE.test(l));
    if (at >= 0) lines = lines.slice(0, at);
  }
  if (/^one\b[.!]?$/i.test(lines[0] ?? "")) return "one";
  const raw: Array<{ id?: number; role?: string; task: string; after: number[] }> = [];
  for (const line of lines) {
    const m = /^(?:(\d{1,2})[.):]\s*|[-•]\s*)?(?:(researcher|coder|writer|checker|helper)\s*[:\-–]\s*)?(.+)$/i.exec(line);
    if (!m || (!m[1] && !m[2])) continue;
    const after: number[] = [];
    const task = m[3].replace(/\(\s*after\s+([^)]*)\)/gi, (_x, list: string) => { for (const n of list.match(/\d+/g) ?? []) after.push(Number(n)); return ""; }).trim()
      .replace(/^[a-z]+\s*:\s+(?=\S)/i, ""); // a role it made up ("planner: ...")
    if (NOT_A_TASK(task)) continue;
    // "write it up based on the research" waits for the part before it, said or not.
    if (!after.length && raw.length && USES_EARLIER.test(task)) after.push(raw[raw.length - 1].id ?? raw.length);
    // A small model calls a packing list a coder's job; a coder is only for code.
    if (/^coder$/i.test(m[2] ?? "") && roleFor(task) !== "coder") m[2] = "helper";
    raw.push({ ...(m[1] ? { id: Number(m[1]) } : {}), role: m[2], task, after });
  }
  const parts = tidyParts(raw);
  return parts.length >= 2 ? parts : null;
}

// ── What the agents share ───────────────────────────────────────────────

export class Board {
  readonly notes: BoardNote[] = [];
  add(from: string, to: string, text: string): void {
    const t = String(text).replace(/\s+/g, " ").trim().slice(0, NOTE_CHARS);
    if (t && this.notes.length < MAX_NOTES) this.notes.push({ from, to, text: t });
  }
  /** What `name` may read: notes for everybody and for it, not its own. */
  for(name: string): BoardNote[] { return this.notes.filter((n) => n.from !== name && (n.to === "*" || n.to === name)); }
}

/** An agent's reply with its NOTE and ASK lines taken out. */
export function readReply(reply: string, names: string[]): { text: string; notes: string[]; asks: Array<{ to: string; question: string }> } {
  const notes: string[] = [], asks: Array<{ to: string; question: string }> = [];
  const kept = String(reply ?? "").split("\n").filter((line) => {
    const note = /^\s*\**NOTE\**\s*:\s*(\S.*)$/.exec(line);
    if (note) { notes.push(note[1].trim()); return false; }
    const ask = /^\s*\**ASK\s+([A-Za-z]+(?: \d)?)\**\s*:\s*(\S.*)$/.exec(line);
    const to = ask && names.find((n) => n.toLowerCase() === ask[1].toLowerCase());
    if (ask && to) asks.push({ to, question: ask[2].trim() });
    // A question to itself or to nobody is dropped: a small model copies the form of the line without needing it.
    if (ask) return false;
    return true;
  });
  return { text: kept.join("\n").trim(), notes, asks };
}

// ── Running ─────────────────────────────────────────────────────────────

export type SplitModel = (turns: ChatTurn[], opts: { maxTokens: number; deadlineMs?: number; onText?: (t: string) => void }) => Promise<string>;
/** What an agent with tools gets to reach the others while it works. */
export interface Team { board: Board; ask(from: string, to: string, question: string): Promise<string>; names: string[] }
/** Does one agent's part. Left out: one reply from the model. With the tool harness on: a tool loop (workbench/split-turn.ts). */
export type SplitWorker = (part: Part, turns: ChatTurn[], opts: { maxTokens: number; deadlineMs?: number }, team: Team) => Promise<{ text: string; tools?: string[] }>;

export interface SplitOptions {
  prompt: string;
  system: string;
  history?: ChatTurn[];
  model: SplitModel;
  work?: SplitWorker;
  /** How many agents go at once. 1: they take turns, and each reads the notes of the ones before. */
  concurrency?: number;
  maxTokens?: number;
  /** The most the whole split may take, in ms (0: no limit). */
  totalMs?: number;
  /** Hears the words that may be shown while they are written: the first mind's, of a hive (core/hive-chat.ts). */
  onText?: (t: string) => void;
}

/** Agents working for a chat right now, for the background's spheres. Names only, never what they work on. */
const live = new Map<string, { id: string; name: string; thinking: boolean }>();
export const splitAgentsNow = (): Array<{ id: string; name: string; thinking: boolean }> => [...live.values()].map((a) => ({ ...a }));
let liveIds = 0;

/** Shows an agent as at work (the background's spheres and the thinking pop-ups) until the function it returns is called. */
export function showAgent(name: string, task: string): (output: string, ok: boolean, ms: number) => void {
  const id = `chat-agent-${++liveIds}`;
  const input = { task: head(task) };
  live.set(id, { id, name, thinking: true });
  const cmd = sharedBunCommands().begin({ plugin: "agents", command: name.toLowerCase(), input, at: Date.now() });
  return (output, ok, ms) => {
    live.delete(id);
    sharedBunCommands().record({ plugin: "agents", command: name.toLowerCase(), input, output, ok, ms, id: cmd });
  };
}

/** The most a split takes: NEUROCLAW_SPLIT_MAX_MS, default 10 minutes, 0 = no limit. */
export function splitMaxMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = (env.NEUROCLAW_SPLIT_MAX_MS ?? "").trim();
  const n = Number(raw);
  return raw && Number.isFinite(n) && n >= 0 ? n : 10 * 60_000;
}

const head = (task: string): string => (task.length > 90 ? `${task.slice(0, 89)}…` : task);
export const cut = (t: string, n: number): string => (t.length > n ? `${t.slice(0, n)}\n[cut]` : t);

/** The one part everything else leads to, or null. */
function lastOfAll(parts: Part[]): Part | null {
  const ends = parts.filter((p) => !parts.some((q) => q.after.includes(p.id)));
  return ends.length === 1 && parts.length > 1 ? ends[0] : null;
}

/** Run a plan. Null when no agent got anything done, so the caller can answer the ordinary way. */
export async function runParts(parts: Part[], o: SplitOptions, plannedBy: "person" | "ai" = "ai"): Promise<SplitResult | null> {
  const started = Date.now();
  const totalMs = o.totalMs ?? splitMaxMs();
  const maxTokens = o.maxTokens ?? 512;
  const together = Math.max(1, Math.min(MAX_PARTS, o.concurrency ?? 1));
  const board = new Board();
  const names = parts.map((p) => p.name);
  const results = new Map<number, PartResult>();
  const base: ChatTurn[] = [{ role: "system", content: o.system }, ...(o.history ?? [])];
  const turnsFor = (text: string): ChatTurn[] => [...base, { role: "user", content: messageFirst(o.prompt) + text }];
  const last = lastOfAll(parts);
  const willWrite = parts.some((p) => p.after.length > 0) && (!last || last.role === "checker");
  /** What is left of the time, shared fairly with the model calls still to come. */
  const share = (): number | undefined => {
    if (totalMs <= 0) return undefined;
    const waves = Math.ceil((parts.length - results.size) / together) + (willWrite ? 1 : 0);
    return Math.floor((totalMs - (Date.now() - started)) / Math.max(1, waves));
  };
  /** Too little time left to start anything. */
  const over = (): boolean => totalMs > 0 && totalMs - (Date.now() - started) < 1000;
  const others = (p: Part) => parts.filter((q) => q !== p).map((q) => `${q.name}: ${head(q.task)}`).join("\n");

  const brief = (p: Part): string => {
    const needs = p.after.map((id) => results.get(id)!).filter((r) => r?.status === "done");
    const notes = board.for(p.name);
    // Separate jobs need nothing from each other: a short brief is quicker to read and leaves a small model less to misread.
    if (!parts.some((q) => q.after.length)) {
      return [
        notes.length ? `Notes from the other agents:\n${notes.map((n) => `- ${n.from}: ${n.text}`).join("\n")}\n` : "",
        `Another agent does the rest of this message. ${ROLE_LINE[p.role]} Do only this part and give just its result:\n${p.task}`,
      ].filter(Boolean).join("\n");
    }
    return [
      `You are ${p.name}, one of ${parts.length} agents splitting this message between them. ${ROLE_LINE[p.role]}`,
      `The other agents:\n${others(p)}`,
      needs.length ? `What you build on:\n${needs.map((r) => `[${r.name}]\n${cut(r.text, SHOWN_RESULT)}`).join("\n\n")}` : "",
      notes.length ? `Notes from the others:\n${notes.map((n) => `- ${n.from}: ${n.text}`).join("\n")}` : "",
      `Your part, and only this:\n${p.task}`,
      "Give the result itself. If the other agents should know something, add a line that starts with NOTE: . If you cannot finish without an answer from one of them, add a line like ASK " + (names.find((n) => n !== p.name) ?? "Helper") + ": your question.",
    ].filter(Boolean).join("\n\n");
  };

  /** One agent answers another's question, from its part and its result so far. It does not wait for that agent to finish. */
  const ask = async (from: string, to: string, question: string): Promise<string> => {
    const p = parts.find((x) => x.name === to);
    if (!p || to === from) return "";
    if (over()) return "";
    const ms = share();
    board.add(from, to, `asked: ${question}`);
    const mine = results.get(p.id)?.text;
    const reply = await runAsAi(to, () => o.model(turnsFor(
      `You are ${to}, one of ${parts.length} agents splitting this message. Your part: ${p.task}\n${mine ? `Your result:\n${cut(mine, SHOWN_RESULT)}\n` : ""}\n${from} asks you: ${question}\nAnswer in a few sentences.`,
    ), { maxTokens: Math.min(256, maxTokens), ...(ms !== undefined ? { deadlineMs: ms } : {}) })).catch(() => "");
    const text = readReply(reply, []).text;
    board.add(to, from, text);
    return text;
  };
  const team: Team = { board, ask, names };

  const doPart = async (p: Part): Promise<void> => {
    const t0 = Date.now();
    const bad = p.after.map((id) => results.get(id)!).find((r) => r.status !== "done");
    if (bad) { results.set(p.id, { ...p, status: "skipped", text: "", why: `it needed ${bad.name}'s part, which was not done`, ms: 0, tries: 0 }); return; }
    const finished = showAgent(p.name, p.task);
    let why = "", tries = 0, done: PartResult | null = null;
    while (tries < 2 && !done) {
      const ms = share();
      if (over()) { why = "the time for this ran out"; break; }
      tries++;
      const began = Date.now();
      const opts = { maxTokens, ...(ms !== undefined ? { deadlineMs: ms } : {}) };
      try {
        const first = turnsFor(brief(p));
        const out = await runAsAi(p.name, async () => (o.work ? o.work(p, first, opts, team) : { text: await o.model(first, opts) } as { text: string; tools?: string[] }));
        let r = readReply(out.text, names.filter((n) => n !== p.name));
        r.notes.forEach((n) => board.add(p.name, "*", n));
        // Questions are answered by the agent asked, then this one finishes with the answers.
        const answers: string[] = [];
        for (const q of r.asks.slice(0, MAX_ASKS)) { const a = await ask(p.name, q.to, q.question); if (a) answers.push(`${q.to}: ${a}`); }
        const left = share();
        if (answers.length && !over()) {
          const again = await runAsAi(p.name, () => o.model([...first, { role: "assistant", content: out.text }, { role: "user", content: `The answers:\n${answers.join("\n")}\n\nNow give your finished part in full. Do not ask anything else.` }],
            { maxTokens, ...(left !== undefined ? { deadlineMs: left } : {}) })).catch(() => "");
          const f = readReply(again, names);
          f.notes.forEach((n) => board.add(p.name, "*", n));
          if (f.text) r = f;
        }
        const ranOut = ms !== undefined && Date.now() - began >= ms;
        if (r.text) done = { ...p, status: "done", text: r.text, ms: 0, tries, ...(ranOut ? { cut: true } : {}), ...(out.tools?.length ? { tools: out.tools } : {}) };
        else why = "it gave no answer";
      } catch (e) { why = (e as Error).message.slice(0, 200); }
    }
    const res: PartResult = { ...(done ?? { ...p, status: "failed", text: "", why, tries }), ms: Date.now() - t0 } as PartResult;
    results.set(p.id, res);
    finished(res.text || res.why || "", res.status === "done", res.ms);
  };

  // Every part starts as soon as what it waits for has ended and there is room.
  const waiting = new Set(parts);
  const going = new Set<Promise<void>>();
  while (waiting.size || going.size) {
    for (const p of [...waiting]) {
      if (going.size >= together) break;
      if (!p.after.every((id) => results.has(id))) continue;
      waiting.delete(p);
      const job: Promise<void> = doPart(p).finally(() => going.delete(job));
      going.add(job);
    }
    await Promise.race(going);
  }

  const all = parts.map((p) => results.get(p.id)!);
  const ok = all.filter((r) => r.status === "done");
  if (!ok.length) return null;
  const sections = ok.length === 1 ? ok[0].text : ok.map((r, i) => `${i + 1}. ${head(r.task)}\n\n${r.text}`).join("\n\n");
  let text = sections, joined: SplitResult["joined"] = "sections";
  if (last && last.role !== "checker" && results.get(last.id)!.status === "done" && parts.some((p) => p.after.length)) {
    text = results.get(last.id)!.text; joined = "last";
  } else if (willWrite && ok.length > 1) {
    const ms = share();
    const reply = over() ? "" : await runAsAi("Combiner", () => o.model(turnsFor(
      `The agents have finished. Their results:\n\n${ok.map((r) => `[${r.name}: ${head(r.task)}]\n${cut(r.text, SHOWN_RESULT)}`).join("\n\n")}\n\nWrite the one finished answer to the person's message from these results. Use the corrections. Keep code and facts exactly. Do not mention the agents.`,
    ), { maxTokens: Math.max(maxTokens, 1024), ...(ms !== undefined ? { deadlineMs: ms } : {}) })).catch(() => "");
    if (reply.trim()) { text = reply.trim(); joined = "ai"; }
  }
  const short = ok.filter((r) => r.cut);
  if (short.length) text += `\n\nThe time ran out before these were finished:\n${short.map((r) => `- ${head(r.task)}`).join("\n")}`;
  const missed = all.filter((r) => r.status !== "done");
  if (missed.length) text += `\n\nNot done:\n${missed.map((r) => `- ${head(r.task)} (${r.why})`).join("\n")}`;
  return { text, parts: all, notes: board.notes, plannedBy, joined, ms: Date.now() - started };
}

/** Plan and run a split for one message. Null: better answered the ordinary way (the AI said ONE, or nothing worked). */
export async function splitChat(wish: SplitWish, o: SplitOptions): Promise<SplitResult | null> {
  const started = Date.now();
  // A list in an ordinary message may be one job's details, so only the AI decides there; asked for agents, it is the plan.
  let parts = wish.kind === "asked" ? partsFromText(o.prompt, wish.count) : [];
  let by: "person" | "ai" = "person";
  const totalMs = o.totalMs ?? splitMaxMs();
  if (parts.length < 2) {
    by = "ai";
    const plan = parsePlan(await o.model([{ role: "system", content: o.system }, ...(o.history ?? []), { role: "user", content: planPrompt(o.prompt, wish) }],
      { maxTokens: Math.min(256, 48 * (wish.count ?? 4)), ...(totalMs > 0 ? { deadlineMs: Math.floor(totalMs / 4) } : {}) }).catch(() => ""), o.prompt);
    if (Array.isArray(plan)) parts = wish.count ? fitParts(plan, Math.max(2, wish.count)) : plan;
    else if (wish.kind === "maybe") return null;
    else parts = fallbackParts(o.prompt);
  }
  if (parts.length < 2) return null;
  const left = totalMs > 0 ? Math.max(1, totalMs - (Date.now() - started)) : 0;
  const r = await runParts(parts, { ...o, totalMs: left }, by);
  return r && { ...r, ms: Date.now() - started };
}
