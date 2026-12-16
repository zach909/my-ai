/**
 * What the AI does when the research skill opens (open-model/research-skill.ts): Zach's example of the AI chaining
 * its own tools (Dec 16: "the AI doesn't know how to ... so it looks it up in the Store, not there the wiki, not
 * there the internet, then makes a report and a skill, publishes, clears the context and uses the skill").
 *
 *   1. A skill it already has for this (an installed task skill): use it, no research.
 *   2. A "how do I ..." it has no skill for: learn the task (task-skill.ts): research, a report the owner can read
 *      at /learn-task, and a skill installed only when findings held up. Published to the Store only when the owner
 *      turned that on (NEUROCLAW_RESEARCH_PUBLISH=on), because publishing shares it with everyone.
 *   3. Anything else: investigate it (researcher.ts).
 * Where it looks, in order (localEvidence + the system's gather): the Store, then the wiki, then memory, and the
 * internet (the owner's SearXNG) only when those did not cover the question.
 * The context is cleared by construction: Kimi gets one short note (findingsNote) with numbered sources, never the
 * raw search results.
 */
import { keyTerms, type Investigation } from "./researcher.js";
import type { Evidence } from "./referee.js";
import type { TaskSkillReport } from "./task-skill.js";
import { howToTask } from "./task-skill.js";

export function researchPublishOn(): boolean { return /^(1|on|true|yes)$/i.test(process.env.NEUROCLAW_RESEARCH_PUBLISH ?? ""); }

/** A Store item or wiki page that might answer. */
export interface LocalDoc { origin: string; text: string }

/**
 * The Store's and wiki's passages that bear on the question: a doc counts when it shares at least two of the
 * question's key terms (one when the question has only one), best first.
 */
export function localEvidence(question: string, docs: LocalDoc[], max = 5): Evidence[] {
  const q = keyTerms(question);
  if (!q.length) return [];
  const need = Math.min(2, q.length);
  return docs
    .map((d) => ({ d, hits: keyTerms(d.text).filter((t) => q.includes(t)).length }))
    .filter((x) => x.hits >= need)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, max)
    .map(({ d }) => ({ origin: d.origin, text: d.text.slice(0, 1200), kind: "kb" as const, trust: 2 }));
}

/** Does what the Store, wiki and memory gave cover the question well enough to skip the internet? */
export function localIsEnough(question: string, local: Evidence[]): boolean {
  const q = keyTerms(question);
  if (local.length < 2 || !q.length) return false;
  const covered = new Set(local.flatMap((e) => keyTerms(e.text)).filter((t) => q.includes(t)));
  return covered.size >= Math.ceil(q.length * 0.75);
}

export interface ChainDeps {
  /** An installed task skill that answers this message, if any (TaskSkills.match). */
  skillFor(message: string): TaskSkillReport | null;
  /** Learn a task: research, report, skill (TaskSkills.learn). */
  learnTask(task: string): Promise<TaskSkillReport | null>;
  investigate(question: string): Promise<Investigation | null>;
  getInvestigation(id: string): Investigation | null;
  /** Share an installed skill in the Store (only called with NEUROCLAW_RESEARCH_PUBLISH=on). */
  publish?(report: TaskSkillReport): Promise<unknown>;
}

export interface ChainResult {
  /** What it did: used a skill it had, learned a task, or researched the question. */
  did: "used-skill" | "learned-task" | "researched";
  /** What goes to Kimi (researcher.ts Investigation shape, or one made from the skill's steps). */
  findings: Investigation | (Pick<Investigation, "question" | "answer" | "conclusion" | "sources" | "hypotheses"> & { id: string; topic: string }) | null;
  report: TaskSkillReport | null;
  published: boolean;
}

/** A task skill's method as findings: each step held up, with its sources. */
function fromReport(r: TaskSkillReport): ChainResult["findings"] {
  return {
    id: r.investigationId ?? r.id, question: r.question, topic: r.task,
    answer: `How to ${r.task}: ${r.steps.map((s, i) => `${i + 1}) ${s.text}`).join(" ")}`,
    conclusion: `from the skill "${r.skill?.name ?? r.task}" (report /learn-task?id=${r.id})`,
    sources: [...new Set(r.steps.flatMap((s) => s.sources))],
    hypotheses: r.steps.map((s, i) => ({ id: `step-${i}`, statement: s.text, outcome: "supported", suggestedBy: s.sources.slice(0, 1), decisive: s.sources.slice(1, 3).map((o) => ({ origin: o, stance: "agrees", sentence: "" })) })) as unknown as Investigation["hypotheses"],
  };
}

export async function researchChain(question: string, deps: ChainDeps): Promise<ChainResult> {
  const have = deps.skillFor(question);
  if (have && have.status === "installed") return { did: "used-skill", findings: fromReport(have), report: have, published: false };
  const task = howToTask(question);
  if (task) {
    const report = await deps.learnTask(task);
    if (report) {
      let published = false;
      if (report.status === "installed" && researchPublishOn() && deps.publish) {
        try { await deps.publish(report); published = true; } catch { /* kept on this computer */ }
      }
      const inv = report.investigationId ? deps.getInvestigation(report.investigationId) : null;
      return { did: "learned-task", findings: report.status === "installed" ? fromReport(report) : inv, report, published };
    }
  }
  return { did: "researched", findings: await deps.investigate(question), report: null, published: false };
}

/**
 * The chain as a tool Kimi can call itself, mid-task (the agent tool harness: interface/workbench/agent-executor.ts
 * offers a "research" tool when the system has set a runner). The system sets it next to the research skill's hook.
 */
let runner: ((question: string) => Promise<ChainResult | null>) | null = null;
export function setResearchRunner(fn: typeof runner): void { runner = fn; }
export function researchRunner(): typeof runner { return runner; }
