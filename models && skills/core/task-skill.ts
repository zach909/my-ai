/**
 * Learning a task: research how it is done, report what was found, then install the skill.
 *
 * Given a task ("back up my home folder", "convert a video to mp4"), this:
 *
 *   1. RESEARCH   hands "how to <task>" to the Researcher (researcher.ts): it gathers what memory and, when allowed,
 *                 the owner's SearXNG say, puts rival candidate answers on trial against held-out evidence, and
 *                 writes the investigation up. Nothing new about how to judge a source lives here.
 *   2. REPORT     turns the investigation into a report the owner reads in the app (/learn-task): the task, what
 *                 was searched, the steps that held up with their sources, what stayed unconfirmed or was found
 *                 false, whether the web was reachable, and what was installed and why (or why not).
 *   3. INSTALL    only when at least one finding held up. The method is filed as a note in the folder-tree memory
 *                 (memory-folders.ts, `skills/<name>`), and a perception prompting skill is installed that reads
 *                 that note whenever a message names the task again (prompting-skill-store.ts, source "topics").
 *                 The agent loop already engages for a "topics" skill (agent-capabilities.ts REACHES_BEYOND), so
 *                 the next time the task comes up, the method it researched is the answer.
 *
 * Optional, and off by default: grafting the method into the mesh as a net skill (the same install path as
 * POST /api/extension/register). New neurons that nobody has trained or measured are not yet a proven win, and the
 * owner's rule is that anything not shown to make the AI better stays behind a switch. The caller decides.
 *
 * What it does not do:
 *   - It installs nothing when nothing held up. A skill made of unconfirmed sentences would teach the agent to
 *     repeat whatever one page said; the report says so instead, and says why (often: the web was not reachable).
 *   - It never trains the mesh's weights (unless the caller asks for the graft), and never opens a browser. The only
 *     outside reach is the Researcher's own, bounded by its query budget.
 *   - It does not run the task. It learns how the task is done; doing it is still the agent's normal path.
 *
 * Deterministic and local: time is injectable, nothing is random, no third-party code.
 */

import { keyTerms, type Investigation } from "./researcher.js";
import type { PromptingSkill } from "./prompting-skills.js";

export interface TaskSkillNeuron {
  name: string;
  definition: string;
  scripts: Array<{ userSays: string; response: string }>;
}

export interface TaskSkillDeps {
  /** Research a question (the system's Researcher, one investigation at a time). Null when busy. */
  investigate: (question: string, opts: { web: boolean; learn: boolean }) => Promise<Investigation | null>;
  /** Where the method is filed (memory-folders.ts). */
  notes: {
    write: (notePath: string, content: string, summary?: string) => unknown;
    remove: (target: string) => number;
  };
  /** Install / remove a prompting skill on this machine (prompting-skill-store.ts). */
  installSkill: (raw: unknown) => PromptingSkill;
  uninstallSkill: (name: string) => boolean;
  now?: () => number;
}

export interface LearnTaskOptions {
  /** May the research search the web (the owner's SearXNG)? Default true: a task usually needs it. */
  web?: boolean;
  /**
   * Graft the method into the mesh as a net skill too. Off unless the caller passes one: untrained, unmeasured
   * neurons are not a validated improvement.
   */
  graft?: (name: string, neurons: TaskSkillNeuron[]) => Promise<{ added: number; skipped?: string }>;
}

export interface TaskStep {
  text: string;
  sources: string[];
  confidence: number;
}

export interface TaskSkillReport {
  id: string;
  task: string;
  question: string;
  createdAt: number;
  investigationId: string | null;
  /** installed: the skill is on this machine. not-installed: nothing held up, or the research did not run. */
  status: "installed" | "not-installed" | "uninstalled";
  reason: string;
  web: { asked: boolean; reached: boolean };
  queries: string[];
  steps: TaskStep[];
  unconfirmed: string[];
  refuted: string[];
  skill: { name: string; notePath: string; when: string[] } | null;
  graft: { added: number; skipped?: string } | null;
  markdown: string;
}

export interface TaskSkillState {
  version: 1;
  reports: TaskSkillReport[];
}

const KEEP = 50;
const MAX_TASK = 200;
const MAX_STEPS = 8;
const MAX_SUMMARY = 300;

/**
 * "learn how to back up my home folder?" -> "back up my home folder". What the task is, without the asking.
 * Returns "" for something that is not a task.
 */
export function normalizeTask(input: string): string {
  let t = String(input ?? "").replace(/\s+/g, " ").trim();
  for (;;) {
    const before = t;
    t = t
      .replace(/^(?:please\s+|can you\s+|could you\s+)/i, "")
      .replace(/^(?:task\s*[:\-]\s*|learn\s+(?:the\s+)?task(?:\s*[:\-]\s*|\s+|$))/i, "")
      .replace(/^(?:learn|research|find out|figure out|work out)\s+(?:how\s+)?to(?:\s+|$)/i, "")
      .replace(/^(?:how\s+(?:do|can|should)\s+(?:i|you|we)(?:\s+|$)|how\s+to(?:\s+|$))/i, "")
      .trim();
    if (t === before) break;
  }
  t = t.replace(/[?.!\s]+$/, "").trim();
  return t.length > MAX_TASK ? t.slice(0, MAX_TASK).trim() : t;
}

/** The phrasings that hand the AI a task to learn. Kept narrow on purpose: anything else is an ordinary chat. */
const LEARN_TASK = /^\s*(?:please\s+)?(?:learn\s+how\s+to|research\s+how\s+to|learn\s+the\s+task|task\s*:)\s*\S/i;

export function isLearnTaskRequest(message: string): boolean {
  return LEARN_TASK.test(String(message ?? ""));
}

/**
 * "how do I back up my home folder?" -> "back up my home folder": a how-to question about a task, for learning on
 * its own (off unless the owner turns it on). "" for anything else, including questions too short to be a task
 * ("how do I look?"): it needs at least two meaningful words.
 */
export function howToTask(message: string): string {
  if (!/^\s*(?:how\s+(?:do|can|should|would)\s+(?:i|you|we|one)|how\s+to)\s+\S/i.test(String(message ?? ""))) return "";
  const task = normalizeTask(message);
  return keyTerms(task).length >= 2 ? task : "";
}

/** What chat says after learning a task: the outcome, the steps that held up, and where the full report is. */
export function learnReply(report: TaskSkillReport): string {
  return [
    report.status === "installed"
      ? `Researched "${report.task}" and installed the skill ${report.skill?.name}. ${report.reason}`
      : `Researched "${report.task}". No skill installed: ${report.reason}`,
    ...report.steps.map((step, i) => `${i + 1}. ${step.text}`),
    `Full report: /learn-task?id=${report.id}`,
  ].join("\n");
}

/** What chat says when an installed task skill answers: the method it researched, and where it came from. */
export function methodReply(report: TaskSkillReport): string {
  return [
    `How to ${report.task} (from the skill I installed after researching it on ${new Date(report.createdAt).toISOString().slice(0, 10)}):`,
    ...report.steps.map((step, i) => `${i + 1}. ${step.text}`),
    `Report and sources: /learn-task?id=${report.id}`,
  ].join("\n");
}

/** A stable, safe name for the skill and its note: "task-back-up-home-folder". */
export function skillNameFor(task: string): string {
  const words = keyTerms(task).slice(0, 6).map(w => w.replace(/[^a-z0-9]/g, "")).filter(Boolean);
  const slug = (words.length ? words.join("-") : "task").slice(0, 56).replace(/-+$/, "");
  return `task-${slug}`;
}

const isWeb = (origin: string): boolean => /^https?:\/\//i.test(origin);

function stepsFrom(inv: Investigation): TaskStep[] {
  return inv.hypotheses
    .filter(h => h.outcome === "supported")
    .sort((a, b) => b.confidence - a.confidence || a.id.localeCompare(b.id))
    .slice(0, MAX_STEPS)
    .map(h => ({
      text: h.statement.trim(),
      sources: [...new Set(h.decisive.filter(d => d.stance === "agrees").map(d => d.origin))],
      confidence: Math.round(h.confidence * 100) / 100,
    }));
}

function methodNote(task: string, steps: TaskStep[], inv: Investigation): string {
  const lines = [`# How to ${task}`, "", "What held up when this was researched (only findings confirmed on held-out sources):", ""];
  steps.forEach((s, i) => lines.push(`${i + 1}. ${s.text}${s.sources.length ? ` (sources: ${s.sources.join(", ")})` : ""}`));
  lines.push("", `Researched ${new Date(inv.finishedAt).toISOString()} (investigation ${inv.id}).`);
  return lines.join("\n");
}

function methodSummary(task: string, steps: TaskStep[]): string {
  const body = steps.map((s, i) => `${i + 1}) ${s.text}`).join(" ");
  const text = `How to ${task}: ${body}`;
  return text.length > MAX_SUMMARY ? `${text.slice(0, MAX_SUMMARY - 1).trimEnd()}…` : text;
}

/** The report the owner reads. Plain markdown: the app shows it as text, never as markup. */
export function renderReport(r: Omit<TaskSkillReport, "markdown">, inv: Investigation | null): string {
  const out = [`# Task: ${r.task}`, "", `Researched ${new Date(r.createdAt).toISOString()}.`, "", "## What it did", ""];
  out.push(`- Asked the researcher: "${r.question}"`);
  out.push(`- Web search: ${r.web.asked ? (r.web.reached ? "used (the owner's SearXNG)" : "asked for, but nothing came back from the web (is SearXNG running? set NEUROCLAW_SEARXNG_URL)") : "not allowed for this run; memory and knowledge only"}`);
  if (r.queries.length) out.push(`- Searches: ${r.queries.map(q => `"${q}"`).join(", ")}`);
  if (inv) out.push(`- Researcher's conclusion: ${inv.conclusion}`);
  out.push("", "## What held up", "");
  if (r.steps.length) r.steps.forEach((s, i) => out.push(`${i + 1}. ${s.text} (confidence ${Math.round(s.confidence * 100)}%${s.sources.length ? `; ${s.sources.join(", ")}` : ""})`));
  else out.push("Nothing. No finding was confirmed by a source other than the one that suggested it.");
  if (r.unconfirmed.length) {
    out.push("", "## Unconfirmed (not part of the skill)", "");
    for (const u of r.unconfirmed) out.push(`- ${u}`);
  }
  if (r.refuted.length) {
    out.push("", "## Found false (not part of the skill)", "");
    for (const u of r.refuted) out.push(`- ${u}`);
  }
  out.push("", "## Skill", "");
  if (r.skill) {
    out.push(`- Installed prompting skill \`${r.skill.name}\`: when a message mentions "${r.skill.when.join('", "')}", the agent reads the method from memory note \`${r.skill.notePath}\`.`);
    out.push(r.graft ? `- Net skill graft: ${r.graft.added} neuron(s) added${r.graft.skipped ? ` (${r.graft.skipped})` : ""}.` : "- Net skill graft: not done (off by default; untrained neurons are not a proven improvement).");
  } else {
    out.push(`- Not installed: ${r.reason}`);
  }
  if (inv?.limits.length) {
    out.push("", "## Limits", "");
    for (const l of inv.limits) out.push(`- ${l}`);
  }
  return out.join("\n");
}

export class TaskSkills {
  private reports: TaskSkillReport[] = [];
  private seq = 0;
  private busy = false;

  constructor(private readonly deps: TaskSkillDeps) {}

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  /** Research the task, write the report, and install the skill when something held up. Null when already busy. */
  async learn(input: string, opts: LearnTaskOptions = {}): Promise<TaskSkillReport | null> {
    const task = normalizeTask(input);
    if (!task) throw new TypeError("Give it a task, for example: learn how to back up my home folder");
    if (this.busy) return null;
    this.busy = true;
    try {
      const web = opts.web !== false;
      const question = `How to ${task}?`;
      const createdAt = this.now();
      const id = `task-${createdAt.toString(36)}-${(this.seq++).toString(36)}`;
      const inv = await this.deps.investigate(question, { web, learn: false });

      const base = {
        id, task, question, createdAt,
        investigationId: inv?.id ?? null,
        web: { asked: web, reached: !!inv && inv.sources.some(isWeb) },
        queries: inv?.queries ?? [],
        steps: inv && !inv.skipped ? stepsFrom(inv) : [],
        unconfirmed: inv ? inv.hypotheses.filter(h => h.outcome === "disputed" || h.outcome === "inconclusive").map(h => h.statement).slice(0, MAX_STEPS) : [],
        refuted: inv ? inv.hypotheses.filter(h => h.outcome === "refuted").map(h => h.statement).slice(0, MAX_STEPS) : [],
        skill: null as TaskSkillReport["skill"],
        graft: null as TaskSkillReport["graft"],
      };

      let status: TaskSkillReport["status"] = "not-installed";
      let reason: string;
      if (!inv) reason = "the researcher is busy with another investigation; try again when it is done.";
      else if (inv.skipped) reason = `the research did not run: ${inv.skipped}`;
      else if (base.steps.length === 0) {
        reason = base.web.asked && !base.web.reached
          ? "nothing held up, and the web was not reachable, so it had only its own memory to go on. Start SearXNG (NEUROCLAW_SEARXNG_URL) and try again."
          : "nothing held up on held-out evidence, so there is nothing trustworthy to install yet.";
      } else {
        const name = skillNameFor(task);
        const notePath = `skills/${name}`;
        try {
          this.deps.notes.write(notePath, methodNote(task, base.steps, inv), methodSummary(task, base.steps));
          const when = [task.toLowerCase()];
          this.deps.installSkill({
            name,
            category: "perception",
            title: `How to ${task}`.slice(0, 200),
            description: `Learned by researching "${task}". Reads the method that held up from memory note ${notePath}.`,
            author: "neuroclaw (task research)",
            when,
            priority: 5,
            source: "topics",
            query: "{goal}",
          });
          base.skill = { name, notePath, when };
          if (opts.graft) {
            try {
              const steps = base.steps.map((s, i) => `${i + 1}) ${s.text}`).join(" ");
              base.graft = await opts.graft(name, [{
                name,
                definition: `How to ${task}: ${steps}`,
                scripts: [{ userSays: `how do I ${task}`, response: steps }],
              }]);
            } catch (err) {
              base.graft = { added: 0, skipped: err instanceof Error ? err.message : String(err) };
            }
          }
          status = "installed";
          reason = `${base.steps.length} finding(s) held up on held-out sources.`;
        } catch (err) {
          base.skill = null;
          reason = `${base.steps.length} finding(s) held up, but installing failed: ${err instanceof Error ? err.message : String(err)}`;
        }
      }

      const partial = { ...base, status, reason };
      const report: TaskSkillReport = { ...partial, markdown: renderReport(partial, inv) };
      if (report.skill) {
        // The same task researched again replaces the skill it installed before.
        for (const old of this.reports) {
          if (old.status === "installed" && old.skill?.name === report.skill.name) {
            old.status = "uninstalled";
            old.reason = `replaced by a newer report (${report.id}).`;
          }
        }
      }
      this.reports.unshift(report);
      if (this.reports.length > KEEP) this.reports.length = KEEP;
      return report;
    } finally {
      this.busy = false;
    }
  }

  /** Remove the installed skill and its note. The report stays, marked uninstalled. A graft is not undone. */
  uninstall(id: string): TaskSkillReport | null {
    const r = this.reports.find(x => x.id === id);
    if (!r || !r.skill || r.status !== "installed") return null;
    try { this.deps.uninstallSkill(r.skill.name); } catch { /* already gone */ }
    try { this.deps.notes.remove(r.skill.notePath); } catch { /* already gone */ }
    r.status = "uninstalled";
    r.reason = "uninstalled by the owner.";
    return r;
  }

  /**
   * The installed skill for the task a message is about, if any: its task phrase appears in the message. The longest
   * phrase wins, so "back up my home folder to a usb drive" beats "back up my home folder".
   */
  match(message: string): TaskSkillReport | null {
    const text = String(message ?? "").toLowerCase();
    let best: TaskSkillReport | null = null;
    for (const r of this.reports) {
      if (r.status !== "installed" || !r.skill || !r.steps.length) continue;
      if (r.skill.when.some(w => w && text.includes(w)) && (!best || r.task.length > best.task.length)) best = r;
    }
    return best;
  }

  get(id: string): TaskSkillReport | null {
    return this.reports.find(r => r.id === id) ?? null;
  }

  list(limit = 20): TaskSkillReport[] {
    return this.reports.slice(0, Math.max(0, limit));
  }

  toJSON(): TaskSkillState {
    return { version: 1, reports: this.reports };
  }

  restore(state: Partial<TaskSkillState> | null | undefined): void {
    if (!state || !Array.isArray(state.reports)) return;
    this.reports = state.reports.filter(r => r && typeof r.id === "string" && typeof r.task === "string").slice(0, KEEP);
  }
}
