/**
 * The hive that works a project: one AI with all the power that splits into many, each with a slice of the vote.
 *
 * ── How it starts ──────────────────────────────────────────────────────
 *
 * A hive begins as ONE AI, the Original. It reads the project and decides
 * whether it needs help. Either way it adds variants of itself, because nobody
 * can check their own work: there are always at least MIN_COUNCIL of them. If it
 * asks for help it adds an agent for each folder of tasks, and sub-AIs (helpers)
 * for folders with a lot to do.
 *
 * Variants are copies: each starts from what its parent had learned and then
 * goes its own way, so they are different AIs that descend from the Original.
 *
 * ── Who has power, and everything is a vote ────────────────────────────
 *
 * The Original starts with the whole vote (TOTAL_VOTE). Every agent it adds
 * gets a small slice of it (VOTE_SLICE), and the Original tells each agent how
 * much vote it has. So a small hive follows the Original, and the more agents
 * there are, the less it can decide alone. Anything that changes the team is
 * put to everyone:
 *
 *   clone    a proven agent is copied, so the good approach spreads. The copy
 *            gets its slice from the agent it was copied from
 *   add      a fresh variant of the Original joins when there is far more work
 *            than hands
 *   delete   an agent whose work keeps being rejected is removed and what it
 *            learned is thrown away
 *   retire   an agent leaves when there is less work left than agents. It is
 *            not a punishment, and what it learned is kept
 *
 * A motion carries only with more than half of the vote held by everyone
 * allowed to vote (the one being removed or retired does not vote on that, not
 * even the Original). A reply that is not clearly YES counts as no. The vote of
 * an agent that leaves goes back to the Original, so the total never changes.
 *
 * Separately, each agent carries a VALUE: the zero-sum trust budget from
 * hive-mind.ts. Value does not buy a vote. It decides how much an agent's
 * learning counts when the team's weights are averaged (hive-learning.ts).
 *
 * ── Everyone reviews everyone ──────────────────────────────────────────
 *
 * - Every hand-in is checked by REVIEWERS other agents. Accept needs strictly
 *   more accepts than rejects; a tie rejects; a reply that is not clearly
 *   ACCEPT or REJECT counts for neither, and if NOBODY is clear the task waits
 *   for a person rather than being decided on noise. Here each checker counts
 *   once whatever its vote: checking work is not a question of power, and one
 *   strong agent must not be able to pass work another one found wrong.
 * - The hive only checks the work of its OWN agents. A person's hand-in is
 *   reviewed by a person: a vote of AIs never releases points to a human.
 *
 * ── Agents talk with a tool ────────────────────────────────────────────
 *
 * With NEUROCLAW_HIVE_TALK=on an agent can write tell({"to":"..","text":".."})
 * on a line of its own in its work. The hive takes the line out of the hand-in
 * and shows the words to that agent (or to everyone, "all") the next time it
 * works or votes. Never while it checks work: a hand-in is judged on what is
 * in it, not on what its author says to the checkers. Off by default, because
 * it has not been measured on a real model.
 *
 * ── Sub-AIs ────────────────────────────────────────────────────────────
 *
 * Helpers do tasks on an agent's behalf. They have no vote, no value and learn
 * nothing of their own; the agent is accountable, checked and paid for what
 * they hand in.
 *
 * ── When the goal is done ──────────────────────────────────────────────
 *
 * The agents still standing (retired ones included, deleted ones not) are
 * combined into one averaged contributor and published (hive-learning.ts).
 *
 * State is per-device: ~/.neuroclaw/project-hives.json (override
 * CORONA_HIVES_FILE).
 */

import { runAsAi } from "./ai-lane.js";
import { chmodSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { writeJsonAtomic } from "./atomic-write.js";
import { dataFile } from "./user-context.js";

import { HiveMind } from "./hive-mind.js";
import { mergeDeltas, publishMergedDelta, type AgentLearner, type PublishPaths, type PublishResult } from "./hive-learning.js";
import { rms } from "./shared-mesh.js";
import {
  ProjectError,
  claimTask,
  getProject,
  releaseTask,
  resolveWorker,
  reviewTask,
  submitTask,
  type Project,
  type ProjectCtx,
  type Task,
  type Worker,
} from "./projects.js";

export const MIN_AGENTS = 2;
export const MIN_COUNCIL = 3;
export const MAX_AGENTS = 8;
export const MAX_HELPERS = 3;
export const MAX_CLONES = 2;
export const REVIEWERS = 2;
export const TASKS_PER_HELPER = 3;
/** A project with at most this many tasks is one the Original is happy to start alone on. */
export const SOLO_LIMIT = 3;
export const VALUE_STEP = 3;
export const MAX_ROUNDS = 8;
export const UNDECIDED_LIMIT = 2;
/** An agent is worth cloning at or above this share of its hand-ins accepted. */
export const CLONE_SCORE = 0.7;
const MAX_EVENTS = 200;
const MAX_MESSAGES = 60;
const MAX_TELLS = 3;
const MAX_TELL_TEXT = 500;
const TOTAL_VALUE = 100;
/** The whole vote of a hive. The Original starts with all of it. */
export const TOTAL_VOTE = 100;
/** What a new agent gets of its parent's vote (at most half of what the parent has). */
export const VOTE_SLICE = 10;
/** The folder of an agent that takes work from every folder. */
export const ANY_FOLDER = "*";

export interface HiveAgentRecord {
  id: string;
  name: string;
  /** The folder it owns, ANY_FOLDER for all of them, or empty for a checker who only reviews. */
  folder: string;
  value: number;
  /** Its share of TOTAL_VOTE, given to it by the agent it came from. */
  vote: number;
  accepted: number;
  rejected: number;
  reviewed: number;
  helpers: number;
  taught: number;
  /** Who this is a variant of. Null for the Original. */
  parent: string | null;
  /** How many copies away from the Original. */
  generation: number;
  clones: number;
  lastMotionRound: number;
  /** Deleted by the others: its learning is discarded. */
  removedAt: number | null;
  removedReason: string;
  /** Stepped down because there was less work than agents: its learning is kept. */
  retiredAt: number | null;
}

export interface HiveEvent {
  at: number;
  round: number;
  kind: "staff" | "work" | "talk" | "review" | "vote" | "clone" | "add" | "remove" | "retire" | "merge" | "note";
  text: string;
}

/** What one agent told another with the tell tool. */
export interface HiveMessage {
  at: number;
  round: number;
  from: string;
  /** An agent's id, or "all". */
  to: string;
  text: string;
  readBy: string[];
}

export interface MergeRecord {
  at: number;
  baseId: string;
  agents: Array<{ id: string; share: number }>;
  rms: number;
  file: string;
  push: PublishResult["push"];
  reason?: string;
}

export interface HiveRecord {
  projectId: string;
  createdAt: number;
  updatedAt: number;
  state: "idle" | "running" | "complete" | "stalled";
  round: number;
  /** What the Original decided when it first looked at the project. */
  help: "help" | "alone" | null;
  agents: HiveAgentRecord[];
  events: HiveEvent[];
  /** The newest MAX_MESSAGES things agents told each other. */
  messages: HiveMessage[];
  /** Rounds a hand-in has gone without a clear verdict, by task id. */
  undecided: Record<string, number>;
  merge: MergeRecord | null;
  note: string;
}

export function hivesFile(): string {
  return process.env.CORONA_HIVES_FILE
    ? path.resolve(process.env.CORONA_HIVES_FILE)
    : dataFile("project-hives.json");
}

/** Everything the hive needs from outside. Injected so tests can run it with no brain at all. */
export interface HiveDeps {
  /** How one agent answers. The live system passes the real neural runner. */
  think: (agent: HiveAgentRecord, prompt: string) => Promise<string>;
  /** How agents learn. Absent means nothing is learned, and nothing is merged. */
  learner?: AgentLearner | null;
  /** Where the merged weights are published. */
  paths?: PublishPaths;
  publish?: (args: Parameters<typeof publishMergedDelta>[0]) => PublishResult | null;
  project?: ProjectCtx;
  file?: string;
  now?: () => number;
  maxRounds?: number;
}

const fileOf = (d: HiveDeps): string => d.file ?? hivesFile();
const nowOf = (d: HiveDeps): number => (d.now ?? Date.now)();
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

// ── Storage ────────────────────────────────────────────────────────────

function cleanAgent(raw: unknown): HiveAgentRecord | null {
  const a = raw as Partial<HiveAgentRecord> | null;
  if (!a || typeof a !== "object" || typeof a.id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/.test(a.id)) return null;
  const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
  const at = (v: unknown): number | null => (typeof v === "number" ? v : null);
  return {
    id: a.id,
    name: typeof a.name === "string" ? a.name.slice(0, 64) : a.id,
    folder: typeof a.folder === "string" ? a.folder.slice(0, 40) : "",
    value: n(a.value), vote: n(a.vote), accepted: n(a.accepted), rejected: n(a.rejected), reviewed: n(a.reviewed),
    helpers: Math.min(MAX_HELPERS, Math.floor(n(a.helpers))), taught: n(a.taught),
    parent: typeof a.parent === "string" ? a.parent : null,
    generation: Math.floor(n(a.generation)), clones: Math.min(MAX_CLONES, Math.floor(n(a.clones))),
    lastMotionRound: n(a.lastMotionRound),
    removedAt: at(a.removedAt),
    removedReason: typeof a.removedReason === "string" ? a.removedReason.slice(0, 200) : "",
    retiredAt: at(a.retiredAt),
  };
}

function cleanHive(raw: unknown): HiveRecord | null {
  const h = raw as Partial<HiveRecord> | null;
  if (!h || typeof h !== "object" || typeof h.projectId !== "string") return null;
  const agents = (Array.isArray(h.agents) ? h.agents : []).map(cleanAgent).filter((a): a is HiveAgentRecord => a !== null);
  const state = h.state === "complete" || h.state === "stalled" ? h.state : "idle"; // a saved "running" is from a process that is gone
  dealVotes(agents);
  const m = h.merge as MergeRecord | null | undefined;
  return {
    projectId: h.projectId,
    createdAt: typeof h.createdAt === "number" ? h.createdAt : 0,
    updatedAt: typeof h.updatedAt === "number" ? h.updatedAt : 0,
    state,
    round: typeof h.round === "number" ? h.round : 0,
    help: h.help === "help" || h.help === "alone" ? h.help : null,
    agents,
    events: (Array.isArray(h.events) ? h.events : []).slice(-MAX_EVENTS),
    messages: (Array.isArray(h.messages) ? h.messages : []).filter(m => m && typeof m.from === "string" && typeof m.to === "string" && typeof m.text === "string" && Array.isArray(m.readBy)).slice(-MAX_MESSAGES),
    undecided: h.undecided && typeof h.undecided === "object" ? h.undecided : {},
    merge: m && typeof m === "object" && typeof m.file === "string" ? m : null,
    note: typeof h.note === "string" ? h.note.slice(0, 300) : "",
  };
}

export function loadHives(file = hivesFile()): HiveRecord[] {
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as { hives?: unknown };
    return (Array.isArray(raw.hives) ? raw.hives : []).map(cleanHive).filter((h): h is HiveRecord => h !== null);
  } catch {
    return [];
  }
}

function saveHive(hive: HiveRecord, file: string, now: number): void {
  const all = loadHives(file).filter(h => h.projectId !== hive.projectId);
  hive.updatedAt = now;
  hive.events = hive.events.slice(-MAX_EVENTS);
  hive.messages = hive.messages.slice(-MAX_MESSAGES);
  all.push(hive);
  mkdirSync(path.dirname(file), { recursive: true });
  writeJsonAtomic(file, { hives: all });
  try {
    chmodSync(file, 0o600);
  } catch {
    // Not every filesystem has modes.
  }
}

export function getHive(projectId: string, file = hivesFile()): HiveRecord | null {
  return loadHives(file).find(h => h.projectId === projectId) ?? null;
}

/** The agents that are on the team and have a vote. */
const active = (h: HiveRecord): HiveAgentRecord[] => h.agents.filter(a => a.removedAt === null && a.retiredAt === null);
/** The agents whose learning counts at the end: the team, and those who stepped down honourably. Never the deleted. */
const contributors = (h: HiveRecord): HiveAgentRecord[] => h.agents.filter(a => a.removedAt === null);

function log(h: HiveRecord, kind: HiveEvent["kind"], text: string, now: number): void {
  h.events.push({ at: now, round: h.round, kind, text: text.slice(0, 300) });
}

// ── Value: the zero-sum budget ─────────────────────────────────────────

/**
 * Moves value between agents. Uses HiveMind's own zero-sum rule so there is
 * one definition of it: the total stays at TOTAL_VALUE and what one agent gains
 * the others lose.
 */
function adjustValue(h: HiveRecord, change: { id: string; delta: number } | { remove: string } | null): void {
  const team = active(h);
  if (team.length === 0) return;
  const mind = new HiveMind({ totalTrust: TOTAL_VALUE });
  for (const a of team) mind.spawn({ id: a.id, role: "agent", specialization: a.folder || "checker" });
  for (const a of team) {
    const member = mind.get(a.id);
    if (member) member.trust = a.value > 0 ? a.value : TOTAL_VALUE / team.length;
  }
  mind.repairTrustInvariant();
  if (change) {
    if ("remove" in change) mind.remove(change.remove);
    else mind.reward(change.id, change.delta);
  }
  for (const a of team) {
    const member = mind.get(a.id);
    if (member) a.value = round6(member.trust);
  }
}

const equalValues = (h: HiveRecord): void => {
  const team = active(h);
  for (const a of team) a.value = round6(TOTAL_VALUE / team.length);
};

// ── Vote: who has how much power ───────────────────────────────────────

/** Gives `child` its slice out of `parent`'s vote. */
function giveSlice(parent: HiveAgentRecord, child: HiveAgentRecord): void {
  child.vote = round6(Math.min(VOTE_SLICE, parent.vote / 2));
  parent.vote = round6(parent.vote - child.vote);
}

/** The vote of an agent that leaves goes back to the Original, or, when that one is gone, to whoever has most. */
function returnVote(h: HiveRecord, leaving: HiveAgentRecord): void {
  const rest = active(h).filter(a => a.id !== leaving.id);
  const heir = rest.find(a => a.parent === null) ?? [...rest].sort((a, b) => b.vote - a.vote)[0];
  if (!heir) return;
  heir.vote = round6(heir.vote + leaving.vote);
  leaving.vote = 0;
}

/** Hives saved before agents had a vote share (one equal vote each): the Original deals the slices out now. */
function dealVotes(agents: HiveAgentRecord[]): void {
  const team = agents.filter(a => a.removedAt === null && a.retiredAt === null);
  if (!team.length || team.some(a => a.vote > 0)) return;
  const first = team.find(a => a.parent === null) ?? team[0];
  first.vote = TOTAL_VOTE;
  for (const a of team) if (a !== first) giveSlice(first, a);
}

/** "Original 80, Checker 2 10": what the Original tells everyone. */
const voteList = (h: HiveRecord): string => active(h).map(a => `${a.name} ${Math.round(a.vote * 10) / 10}`).join(", ");

// ── Starting as one ────────────────────────────────────────────────────

const agentIdFor = (projectId: string, n: number): string => `hive-${projectId.slice(0, 40)}-${n}`;

function blankAgent(id: string, name: string, folder: string, parent: HiveAgentRecord | null): HiveAgentRecord {
  return {
    id, name, folder, value: 0, vote: 0, accepted: 0, rejected: 0, reviewed: 0, helpers: 0, taught: 0,
    parent: parent?.id ?? null, generation: parent ? parent.generation + 1 : 0, clones: 0,
    lastMotionRound: 0, removedAt: null, removedReason: "", retiredAt: null,
  };
}

/** The next free number for an agent id, so a removed agent's id is never reused. */
const nextNumber = (h: HiveRecord): number => h.agents.reduce((m, a) => Math.max(m, Number(a.id.split("-").pop()) || 0), 0) + 1;

/**
 * Creates the hive the first time: ONE agent, the Original. Nothing else
 * exists until the Original has looked at the project and decided what it needs
 * (growHive). Calling it again changes nothing.
 */
export function staffHive(projectId: string, deps: HiveDeps): HiveRecord {
  const file = fileOf(deps);
  const now = nowOf(deps);
  const existing = getHive(projectId, file);
  if (existing && existing.agents.length > 0) return existing;
  const project = getProject(projectId, deps.project ?? {});
  if (!project) throw new ProjectError("No such project.", 404);

  const hive: HiveRecord = existing ?? {
    projectId, createdAt: now, updatedAt: now, state: "idle", round: 0, help: null, agents: [], events: [], messages: [], undecided: {}, merge: null, note: "",
  };
  const original = blankAgent(agentIdFor(projectId, 1), "Original", ANY_FOLDER, null);
  original.value = TOTAL_VALUE;
  original.vote = TOTAL_VOTE;
  hive.agents.push(original);
  log(hive, "staff", "The hive starts as one AI: the Original. It has the whole vote.", now);
  saveHive(hive, file, now);
  return hive;
}

/** Reads HELP or ALONE from the start of a reply. */
export function parseHelp(reply: string): "help" | "alone" | null {
  const line = String(reply ?? "").split(/\r?\n/).map(l => l.trim()).find(Boolean)?.replace(/^[\s"'“”‘’*_`>#-]+/, "") ?? "";
  if (/^(help|team|more)\b/i.test(line)) return "help";
  if (/^(alone|solo|myself|no)\b/i.test(line)) return "alone";
  return null;
}

/**
 * The Original looks at the project and decides whether it needs help, then
 * grows the team. It is the only decision one agent ever makes alone: there is
 * nobody else yet.
 *
 * - It always adds enough variants of itself to be checked (MIN_COUNCIL).
 * - If it wants help it adds an agent for each other folder of tasks, and
 *   sub-AIs for folders with a lot to do.
 * - A reply it cannot read falls back to a plain rule: help if the project has
 *   more than SOLO_LIMIT tasks.
 */
export async function growHive(projectId: string, deps: HiveDeps): Promise<HiveRecord> {
  const file = fileOf(deps);
  const now = nowOf(deps);
  const hive = staffHive(projectId, deps);
  if (hive.agents.length > 1) return hive;
  const project = getProject(projectId, deps.project ?? {});
  if (!project) throw new ProjectError("No such project.", 404);
  const original = hive.agents[0];

  const open = project.tasks.filter(t => t.status !== "done");
  const folders = project.folders.filter(f => open.some(t => t.folder === f)).slice(0, MAX_AGENTS);
  const reply = await safeThink(
    deps, original,
    `You are the Original, the one AI working on the project "${project.title}".\n${project.goal ? `The project is: ${project.goal}\n` : ""}` +
      `It has ${open.length} tasks in ${folders.length} folders: ${folders.join(", ") || "none"}.\n` +
      "Would it go better with help from a team of other AIs? Start your reply with HELP or ALONE.",
  );
  const said = parseHelp(reply);
  const choice = said ?? (open.length > SOLO_LIMIT ? "help" : "alone");
  hive.help = choice;
  log(hive, "staff", said ? `The Original looked at the project and chose ${choice === "help" ? "to get help" : "to start alone"}.` : `The Original gave no clear answer, so by the plain rule it ${choice === "help" ? "gets help" : "starts alone"} (${open.length} tasks).`, now);

  const born: string[] = [];
  const spawn = (name: string, folder: string): HiveAgentRecord => {
    const a = blankAgent(agentIdFor(projectId, nextNumber(hive)), name, folder, original);
    hive.agents.push(a);
    giveSlice(original, a);
    deps.learner?.clone(original.id, a.id);
    born.push(a.name);
    return a;
  };

  if (choice === "help" && folders.length > 0) {
    original.folder = folders[0];
    for (const f of folders.slice(1)) spawn(`${f} agent`, f);
    for (const a of hive.agents) {
      const tasks = open.filter(t => t.folder === a.folder).length;
      a.helpers = Math.min(MAX_HELPERS, Math.max(0, Math.ceil(tasks / TASKS_PER_HELPER) - 1));
    }
  }
  while (hive.agents.length < MIN_COUNCIL) spawn(`Checker ${hive.agents.length + 1}`, "");
  equalValues(hive);

  const helpers = hive.agents.reduce((n, a) => n + a.helpers, 0);
  log(hive, "add",
    `The Original added ${born.length} variant${born.length === 1 ? "" : "s"} of itself: ${born.join(", ")}. Nobody can check their own work, so there are always at least ${MIN_COUNCIL}.` +
      (helpers ? ` It also summoned ${helpers} sub-AI helper${helpers === 1 ? "" : "s"}.` : ""),
    now);
  log(hive, "note", `From here on every decision is a vote. The Original tells everyone how much vote they have, out of ${TOTAL_VOTE}: ${voteList(hive)}.`, now);
  saveHive(hive, file, now);
  return hive;
}

// ── Reading replies ────────────────────────────────────────────────────

function firstLine(reply: string): string {
  const line = String(reply ?? "").split(/\r?\n/).map(l => l.trim()).find(Boolean) ?? "";
  return line.replace(/^[\s"'“”‘’*_`>#-]+/, "");
}

/** ACCEPT or REJECT, only if the reply starts by saying so. Anything else is not a vote. */
export function parseVerdict(reply: string): "accept" | "reject" | null {
  const line = firstLine(reply);
  if (/^(accept|accepted|approve|approved)\b/i.test(line)) return "accept";
  if (/^(reject|rejected|decline|declined)\b/i.test(line)) return "reject";
  return null;
}

/** YES or NO, only if the reply starts by saying so. */
export function parseYesNo(reply: string): "yes" | "no" | null {
  const line = firstLine(reply);
  if (/^(yes|remove|agree)\b/i.test(line)) return "yes";
  if (/^(no|keep|disagree)\b/i.test(line)) return "no";
  return null;
}

export type Decision = "accept" | "reject" | "undecided";

/**
 * Accept only if accepts strictly outnumber rejects. A tie rejects, a reply
 * that was not clearly one or the other counts for neither, and with no clear
 * reply at all there is no decision to make.
 */
export function decide(votes: Array<"accept" | "reject" | null>): Decision {
  const accepts = votes.filter(v => v === "accept").length;
  const rejects = votes.filter(v => v === "reject").length;
  if (accepts === 0 && rejects === 0) return "undecided";
  return accepts > rejects ? "accept" : "reject";
}

/** Whether a motion carries: more than half of the vote of ALL who may vote, not just of those who answered. */
export function motionCarries(votes: Array<"yes" | "no" | null>, power: number[]): boolean {
  const total = power.reduce((n, p) => n + p, 0);
  return votes.reduce((n, v, i) => n + (v === "yes" ? power[i] : 0), 0) * 2 > total;
}

// ── Talking ────────────────────────────────────────────────────────────

/** NEUROCLAW_HIVE_TALK=on: agents can talk to each other with the tell tool. */
export const hiveTalkOn = (env: Record<string, string | undefined> = process.env): boolean => /^(1|on|true|yes)$/i.test((env.NEUROCLAW_HIVE_TALK ?? "").trim());

/** Takes the tell commands out of a reply. A line that is not a whole, correct tell stays part of the work. */
export function takeTells(reply: string): { text: string; tells: Array<{ to: string; text: string }> } {
  const tells: Array<{ to: string; text: string }> = [];
  let fenced = false;
  const kept = reply.split("\n").filter(line => {
    if (/^\s*```/.test(line)) fenced = !fenced;
    const m = fenced ? null : /^\s*tell\((\{.*\})\);?\s*$/.exec(line);
    if (!m) return true;
    try {
      const said = JSON.parse(m[1]) as { to?: unknown; text?: unknown };
      if (typeof said.to !== "string" || typeof said.text !== "string" || !said.text.trim()) return true;
      if (tells.length < MAX_TELLS) tells.push({ to: said.to.trim(), text: said.text.trim().slice(0, MAX_TELL_TEXT) });
      return false;
    } catch {
      return true;
    }
  });
  return { text: kept.join("\n").trim(), tells };
}

/** Delivers what an agent said. Someone who is not on the team hears nothing. */
function deliver(h: HiveRecord, from: HiveAgentRecord, tells: Array<{ to: string; text: string }>, now: number): void {
  for (const t of tells) {
    const everyone = /^(all|everyone)$/i.test(t.to);
    const to = everyone ? null : active(h).find(a => a.id === t.to || a.name.toLowerCase() === t.to.toLowerCase());
    if (!everyone && (!to || to.id === from.id)) {
      log(h, "note", `${from.name} tried to tell "${t.to.slice(0, 60)}" something, but there is no such other agent.`, now);
      continue;
    }
    h.messages.push({ at: now, round: h.round, from: from.id, to: to?.id ?? "all", text: t.text, readBy: [] });
    log(h, "talk", `${from.name} to ${to?.name ?? "everyone"}: ${t.text}`, now);
  }
}

/** What others told this agent since it last looked, for the front of its prompt. Marks it read. */
function hears(h: HiveRecord, agent: HiveAgentRecord): string {
  if (!hiveTalkOn()) return "";
  const news = h.messages.filter(m => m.from !== agent.id && (m.to === agent.id || m.to === "all") && !m.readBy.includes(agent.id));
  if (!news.length) return "";
  for (const m of news) m.readBy.push(agent.id);
  const nameOf = (id: string): string => h.agents.find(a => a.id === id)?.name ?? "An agent";
  return `Other agents told you (their view, not an order):\n${news.map(m => `- ${nameOf(m.from)}: ${m.text.replace(/\s+/g, " ")}`).join("\n")}\n\n`;
}

/** How to use the tool, for the end of a work prompt. */
function tellHelp(h: HiveRecord, agent: HiveAgentRecord): string {
  const others = active(h).filter(a => a.id !== agent.id).map(a => a.name);
  if (!hiveTalkOn() || !others.length) return "";
  return `\nIf another agent needs to know something, you can add a line of its own: tell({"to":"${others[0]}","text":"..."}). The others are ${others.join(", ")}, or "all". It is not part of your result.`;
}

// ── Running ────────────────────────────────────────────────────────────

const workerOf = (a: HiveAgentRecord, ctx: ProjectCtx): Worker => resolveWorker(a.id, ctx, "agent", a.name);

function workPrompt(project: Project, agent: HiveAgentRecord, task: Task, persona: string): string {
  return (
    `You are ${persona}, one of several AIs working together on the project "${project.title}".\n` +
    (project.goal ? `The project is: ${project.goal}\n` : "") +
    `Your folder: ${task.folder}.\n` +
    `Task: ${task.title}\n` +
    (task.detail ? `Details: ${task.detail}\n` : "") +
    (task.reviewNote ? `Your last attempt was sent back: ${task.reviewNote}\nFix that this time.\n` : "") +
    "Write the finished result for this task."
  );
}

function reviewPrompt(project: Project, task: Task): string {
  return (
    `You are checking another AI's work on the project "${project.title}".\n` +
    `Task: ${task.title}\n${task.detail ? `Details: ${task.detail}\n` : ""}` +
    `Hand-in:\n${task.result.slice(0, 4000)}\n\n` +
    "Does this do what the task asks? Start your reply with ACCEPT or REJECT, then one line saying why."
  );
}

function pickReviewers(h: HiveRecord, author: string): HiveAgentRecord[] {
  return active(h).filter(a => a.id !== author).sort((a, b) => a.reviewed - b.reviewed || a.id.localeCompare(b.id)).slice(0, REVIEWERS);
}

/** Keyed by the hives file as well as the project: two people's projects can both be called "weather". */
const running = new Set<string>();
/** Agents with a question in flight right now, keyed like `running`, so the background can light up exactly who is busy. */
const thinking = new Map<string, number>();
const runKey = (projectId: string, file: string): string => `${file}|${projectId}`;
export const isHiveRunning = (projectId: string, file = hivesFile()): boolean => running.has(runKey(projectId, file));

/**
 * Every agent on a team across all projects, for the background scene: one sphere per agent. Only who they are and
 * whether their hive is working right now; nothing a hive wrote or learned leaves through here.
 */
export function hiveAgentsOverview(file = hivesFile()): Array<{ id: string; name: string; projectId: string; working: boolean; thinking: boolean }> {
  const out: Array<{ id: string; name: string; projectId: string; working: boolean; thinking: boolean }> = [];
  for (const h of loadHives(file)) {
    const working = running.has(runKey(h.projectId, file));
    for (const a of active(h)) out.push({ id: a.id, name: a.name, projectId: h.projectId, working, thinking: thinking.has(`${file}|${a.id}`) });
  }
  return out;
}

/** The hive as the UI should see it: a run in progress reads "running" even though that is never saved. */
export function hiveView(projectId: string, file = hivesFile()): HiveRecord | null {
  const h = getHive(projectId, file);
  return h && running.has(runKey(projectId, file)) ? { ...h, state: "running" } : h;
}

async function safeThink(deps: HiveDeps, agent: HiveAgentRecord, prompt: string): Promise<string> {
  const key = `${fileOf(deps)}|${agent.id}`;
  thinking.set(key, (thinking.get(key) ?? 0) + 1);
  try {
    // As this agent: with NEUROCLAW_PARALLEL_AI=on the open model writes for every agent thinking now in one batch.
    return String((await runAsAi(agent.name, () => deps.think(agent, prompt))) ?? "");
  } catch {
    return "";
  } finally {
    const left = (thinking.get(key) ?? 1) - 1;
    if (left > 0) thinking.set(key, left);
    else thinking.delete(key);
  }
}

/** One agent takes what is open in its folder and does it. */
async function doWork(h: HiveRecord, agent: HiveAgentRecord, deps: HiveDeps, now: number): Promise<number> {
  const pctx = deps.project ?? {};
  const project = getProject(h.projectId, pctx);
  if (!project || project.status === "complete") return 0;
  const worker = workerOf(agent, pctx);
  const mine = project.tasks.filter(t => t.assignee?.id === agent.id && t.status === "claimed");
  // Its own folder first. A folder nobody owns is anyone's.
  const owned = (folder: string): boolean => active(h).some(a => a.folder === folder || a.folder === ANY_FOLDER);
  const open = project.tasks.filter(t => t.status === "open" && (agent.folder === ANY_FOLDER || t.folder === agent.folder || !owned(t.folder)));
  const queue = [...mine, ...open];
  let did = 0;
  for (const task of queue) {
    const current = getProject(h.projectId, pctx)?.tasks.find(t => t.id === task.id);
    if (!current) continue;
    try {
      if (current.status === "open") claimTask(h.projectId, current.id, worker, pctx);
      else if (!(current.status === "claimed" && current.assignee?.id === agent.id)) continue;
    } catch {
      continue; // taken by someone else, or this agent is at its limit
    }
    const index = project.tasks.filter(t => t.folder === current.folder).findIndex(t => t.id === current.id);
    const helper = agent.helpers > 0 && index > 0 ? (index % agent.helpers) + 1 : 0;
    const persona = helper ? `sub-AI ${helper} of ${agent.name}` : agent.name;
    const reply = (await safeThink(deps, agent, hears(h, agent) + workPrompt(project, agent, current, persona) + tellHelp(h, agent))).trim();
    const { text: result, tells } = hiveTalkOn() ? takeTells(reply) : { text: reply, tells: [] };
    deliver(h, agent, tells, now);
    if (!result) {
      releaseTask(h.projectId, current.id, worker, pctx);
      log(h, "work", `${persona} had no answer for "${current.title}", so it was put back.`, now);
      continue;
    }
    submitTask(h.projectId, current.id, worker, helper ? `(done by sub-AI ${helper} of ${agent.name})\n${result}` : result, pctx);
    log(h, "work", `${persona} handed in "${current.title}".`, now);
    did++;
  }
  return did;
}

/** Every hand-in from the team's own agents is checked by the others. */
async function doReviews(h: HiveRecord, deps: HiveDeps, now: number): Promise<number> {
  const pctx = deps.project ?? {};
  const project = getProject(h.projectId, pctx);
  if (!project) return 0;
  let settled = 0;
  for (const task of project.tasks.filter(t => t.status === "submitted" && t.assignee)) {
    const author = h.agents.find(a => a.id === task.assignee!.id);
    if (!author) continue; // a person's work: a person reviews it
    const reviewers = pickReviewers(h, author.id);
    if (reviewers.length === 0) continue;
    const votes: Array<"accept" | "reject" | null> = [];
    const notes: string[] = [];
    // Every reviewer reads the hand-in at the same time; the votes are counted in the same order as before.
    const replies = await Promise.all(reviewers.map(r => safeThink(deps, r, reviewPrompt(project, task))));
    for (const [n, r] of reviewers.entries()) {
      const v = parseVerdict(replies[n]);
      votes.push(v);
      r.reviewed++;
      notes.push(`${r.name}: ${v ?? "unclear"}`);
    }
    const decision = decide(votes);
    if (decision === "undecided") {
      h.undecided[task.id] = (h.undecided[task.id] ?? 0) + 1;
      log(h, "review", `Nobody gave a clear answer on "${task.title}" (${h.undecided[task.id]}/${UNDECIDED_LIMIT}).`, now);
      continue;
    }
    delete h.undecided[task.id];
    const winner = reviewers[votes.indexOf(decision)];
    const outcome = reviewTask(h.projectId, task.id, workerOf(winner, pctx), decision, notes.join("; "), pctx);
    settled++;
    if (decision === "accept") {
      author.accepted++;
      adjustValue(h, { id: author.id, delta: VALUE_STEP });
      log(h, "review", `"${task.title}" accepted (${notes.join(", ")}); ${author.name} earned ${outcome.paid} points.`, now);
      if (deps.learner) {
        const taught = await deps.learner.teach(author.id, `${task.title}\n${task.result}`);
        if (taught.ok) author.taught++;
        else log(h, "note", `${author.name} could not learn from it: ${taught.reason ?? "unknown"}.`, now);
      }
    } else {
      author.rejected++;
      adjustValue(h, { id: author.id, delta: -VALUE_STEP });
      log(h, "review", `"${task.title}" sent back (${notes.join(", ")}).`, now);
    }
    saveHive(h, fileOf(deps), now);
  }
  return settled;
}

// ── Votes ──────────────────────────────────────────────────────────────

export interface VoteResult {
  carried: boolean;
  /** How much vote said yes, and how much said no. */
  yes: number;
  no: number;
  /** All the vote that was allowed to be cast. */
  total: number;
  /** How many agents were allowed to vote. */
  voters: number;
}

/**
 * Puts a motion to every agent allowed to vote on it: all of them, except the
 * one it is about when it is about removing or retiring that agent. Each vote
 * counts for as much as the agent holds, and each agent is told how much that
 * is. It carries only with more than half of the vote of ALL who may vote, so
 * a reply that is not clearly YES counts as no.
 */
export async function holdVote(h: HiveRecord, deps: HiveDeps, question: string, exclude: string | null, now: number): Promise<VoteResult> {
  const voters = active(h).filter(a => a.id !== exclude);
  const power = voters.map(a => a.vote);
  const total = round6(power.reduce((n, p) => n + p, 0));
  // Everyone is asked at once: a vote is not made better by waiting for the one before.
  const votes = (await Promise.all(voters.map(v => safeThink(deps, v, `${hears(h, v)}${question}\nYou hold ${v.vote} of the ${total} votes on this.\nStart your reply with YES or NO.`)))).map(parseYesNo);
  const held = (said: "yes" | "no"): number => round6(votes.reduce((n, x, i) => n + (x === said ? power[i] : 0), 0));
  const yes = held("yes");
  const no = held("no");
  const carried = motionCarries(votes, power);
  log(h, "vote", `${question} ${yes} yes, ${no} no, of ${total} votes held by ${voters.length} agents: ${carried ? "carried" : "not carried"}.`, now);
  return { carried, yes, no, total, voters: voters.length };
}

/** How well an agent's work has gone: the share of its hand-ins accepted, leaning towards the middle until there is evidence. */
export const scoreOf = (a: HiveAgentRecord): number => (a.accepted + 1) / (a.accepted + a.rejected + 2);

/** Puts a fresh variant of `parent` on the team, copying what it learned. */
function addVariant(h: HiveRecord, parent: HiveAgentRecord, name: string, folder: string, deps: HiveDeps): HiveAgentRecord {
  const a = blankAgent(agentIdFor(h.projectId, nextNumber(h)), name, folder, parent);
  h.agents.push(a);
  giveSlice(parent, a);
  deps.learner?.clone(parent.id, a.id);
  return a;
}

/**
 * What the team decides about itself after each round. Every change is a vote.
 *
 *   delete  an agent whose work keeps being rejected
 *   clone   the agent whose work is proven, when there is more work than hands
 *   add     a new variant of the Original, when there is far more work than hands
 *   retire  an agent, when there is less work left than agents
 *
 * At most one of each per round, so the team changes in steps.
 */
async function evolve(h: HiveRecord, deps: HiveDeps, now: number): Promise<number> {
  const pctx = deps.project ?? {};
  let changes = 0;

  // Delete: the others decide, the accused does not vote.
  for (const accused of active(h).filter(a => a.rejected >= 2 && a.rejected > a.accepted && a.lastMotionRound < h.round)) {
    if (active(h).length <= MIN_AGENTS) break;
    accused.lastMotionRound = h.round;
    const result = await holdVote(h, deps, `Should ${accused.name} be removed from the team? Its work was rejected ${accused.rejected} times and accepted ${accused.accepted} times.`, accused.id, now);
    if (!result.carried) continue;
    for (const t of getProject(h.projectId, pctx)?.tasks ?? []) {
      if (t.assignee?.id === accused.id && t.status === "claimed") releaseTask(h.projectId, t.id, workerOf(accused, pctx), pctx);
    }
    adjustValue(h, { remove: accused.id });
    returnVote(h, accused);
    accused.removedAt = now;
    accused.removedReason = `voted out: ${result.yes} of ${result.total} votes`;
    deps.learner?.forget(accused.id);
    log(h, "remove", `${accused.name} was deleted by the other agents. What it learned is discarded.`, now);
    changes++;
  }

  const project = getProject(h.projectId, pctx);
  if (!project || project.status === "complete") return changes;
  const remaining = project.tasks.filter(t => t.status !== "done").length;
  const backlog = project.tasks.filter(t => t.status === "open" || t.status === "claimed").length;
  const team = active(h);

  // Clone: copy what works.
  let grew = false;
  if (team.length < MAX_AGENTS && backlog > team.length) {
    const best = team.filter(a => a.accepted >= 2 && a.clones < MAX_CLONES && scoreOf(a) >= CLONE_SCORE).sort((a, b) => scoreOf(b) - scoreOf(a) || b.accepted - a.accepted)[0];
    if (best) {
      const result = await holdVote(h, deps, `${best.name} has had ${best.accepted} hand-ins accepted and ${best.rejected} sent back, and there is more work than hands. Should it be cloned?`, null, now);
      if (result.carried) {
        const copy = addVariant(h, best, `${best.name} (clone ${best.clones + 1})`, best.folder, deps);
        best.clones++;
        const half = round6(best.value / 2);
        best.value = half;
        copy.value = half; // the copy shares its parent's standing, so the total stays fixed
        log(h, "clone", `${best.name} was cloned by vote: ${copy.name} is a new variant that starts from what it learned, with ${copy.vote} of its vote.`, now);
        changes++;
        grew = true;
      }
    }
  }

  // Add: far more work than hands, and nobody proven enough to copy.
  if (!grew && team.length < MAX_AGENTS && backlog > 4 * team.length) {
    const original = h.agents.find(a => a.parent === null && a.removedAt === null) ?? team[0];
    const result = await holdVote(h, deps, `There are ${backlog} tasks waiting and only ${team.length} agents. Should another variant of the Original join?`, null, now);
    if (result.carried) {
      const fresh = addVariant(h, original, `Variant ${nextNumber(h)}`, ANY_FOLDER, deps);
      equalValues(h);
      log(h, "add", `${fresh.name} joined by vote. The Original gave it ${fresh.vote} of its vote.`, now);
      changes++;
    }
  }

  // Retire: less work than hands. Not a punishment, so what it learned stays.
  if (active(h).length > MIN_COUNCIL && remaining < active(h).length) {
    const leaving = active(h).filter(a => a.parent !== null).sort((a, b) => a.accepted - b.accepted || b.generation - a.generation)[0];
    if (leaving && leaving.lastMotionRound < h.round) {
      leaving.lastMotionRound = h.round;
      const result = await holdVote(h, deps, `Only ${remaining} tasks are left and there are ${active(h).length} agents. Should ${leaving.name} step down? Its learning is kept.`, leaving.id, now);
      if (result.carried) {
        for (const t of getProject(h.projectId, pctx)?.tasks ?? []) {
          if (t.assignee?.id === leaving.id && t.status === "claimed") releaseTask(h.projectId, t.id, workerOf(leaving, pctx), pctx);
        }
        adjustValue(h, { remove: leaving.id });
        returnVote(h, leaving);
        leaving.retiredAt = now;
        log(h, "retire", `${leaving.name} stepped down by vote. What it learned is kept.`, now);
        changes++;
      }
    }
  }
  return changes;
}

/** Combine what the agents learned, weighted by value, and publish it as one contributor. */
export function mergeHive(projectId: string, deps: HiveDeps): HiveRecord {
  const file = fileOf(deps);
  const now = nowOf(deps);
  const h = getHive(projectId, file);
  if (!h) throw new ProjectError("This project has no hive yet.", 404);
  const project = getProject(projectId, deps.project ?? {});
  if (!project || project.status !== "complete") throw new ProjectError("The hive merges what it learned once every task is done.", 409);
  if (h.merge) return h;

  const base = deps.learner?.base() ?? null;
  const parts = !deps.learner || !base ? [] : contributors(h).flatMap(a => {
    const delta = deps.learner!.delta(a.id);
    return delta ? [{ id: a.id, weight: a.value, delta }] : [];
  });
  const merged = mergeDeltas(parts);
  if (!merged || !base) {
    h.note = !deps.learner ? "Finished. There is no brain to learn on here, so there was nothing to merge." : "Finished. The agents did not learn anything to merge.";
    log(h, "merge", h.note, now);
  } else {
    const publish = deps.publish ?? publishMergedDelta;
    const result = publish({ projectId, merged: merged.merged, baseId: base.baseId, shape: base.shape, paths: deps.paths ?? { root: process.cwd() } });
    if (!result) {
      h.note = "Finished. What the agents learned added up to no change, so nothing was published.";
      log(h, "merge", h.note, now);
    } else {
      h.merge = { at: now, baseId: base.baseId, agents: merged.shares.map(s => ({ id: s.id, share: round6(s.share) })), rms: round6(rms(merged.merged)), file: result.relPath, push: result.push, reason: result.reason };
      h.note = result.push === "queued" ? "Finished. The merged network is being pushed to GitHub, where it is averaged with everyone else's." : `Finished. ${result.reason ?? "Saved on this device."}`;
      log(h, "merge", `Averaged ${merged.shares.length} agents into one contributor (${result.relPath}); push: ${result.push}.`, now);
    }
  }
  h.state = "complete";
  saveHive(h, file, now);
  return h;
}

/** Work the project until it is done, no one can make progress, or the rounds run out. */
export async function runHive(projectId: string, deps: HiveDeps): Promise<HiveRecord> {
  const file = fileOf(deps);
  if (running.has(runKey(projectId, file))) throw new ProjectError("This hive is already working.", 409);
  running.add(runKey(projectId, file));
  try {
    const hive = await growHive(projectId, deps);
    hive.state = "running";
    hive.note = "";
    saveHive(hive, file, nowOf(deps));
    const pctx = deps.project ?? {};
    const rounds = deps.maxRounds ?? MAX_ROUNDS;

    for (let i = 0; i < rounds; i++) {
      const project = getProject(projectId, pctx);
      if (!project) throw new ProjectError("No such project.", 404);
      if (project.status === "complete") break;
      hive.round++;
      const now = nowOf(deps);
      // All the agents work at the same time. They share the task list, but a claim is made in one synchronous step,
      // so two agents can never take the same task; one that loses the race moves on to the next.
      let progress = (await Promise.all(active(hive).map(agent => doWork(hive, agent, deps, now)))).reduce((a, b) => a + b, 0);
      saveHive(hive, file, now);
      progress += await doReviews(hive, deps, now);
      progress += await evolve(hive, deps, now);
      saveHive(hive, file, now);
      if (progress === 0) break;
    }

    const project = getProject(projectId, pctx);
    if (project?.status === "complete") return mergeHive(projectId, deps);

    const left = project?.tasks.filter(t => t.status !== "done") ?? [];
    const people = left.filter(t => t.assignee?.kind === "person").length;
    const stuck = left.filter(t => t.status === "submitted" && (hive.undecided[t.id] ?? 0) >= UNDECIDED_LIMIT).length;
    hive.state = "stalled";
    hive.note =
      `${left.length} task${left.length === 1 ? "" : "s"} still open.` +
      (people ? ` ${people} with people.` : "") +
      (stuck ? ` ${stuck} hand-in${stuck === 1 ? "" : "s"} the agents could not judge and need a person.` : "");
    log(hive, "note", hive.note, nowOf(deps));
    saveHive(hive, file, nowOf(deps));
    return hive;
  } catch (err) {
    const h = getHive(projectId, file);
    if (h) {
      h.state = "stalled";
      h.note = `Stopped: ${err instanceof Error ? err.message : String(err)}`;
      saveHive(h, file, nowOf(deps));
    }
    throw err;
  } finally {
    running.delete(runKey(projectId, file));
  }
}

/** Start a run in the background and return at once. Progress is read with getHive(). */
export function startHiveRun(projectId: string, deps: HiveDeps): HiveRecord {
  if (running.has(runKey(projectId, fileOf(deps)))) throw new ProjectError("This hive is already working.", 409);
  const hive = staffHive(projectId, deps);
  void runHive(projectId, deps).catch(() => undefined);
  return hive;
}
