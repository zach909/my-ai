/**
 * The Researcher: answers a question the way a scientist would, not the way a search box does.
 *
 * Curiosity (curiosity.ts) decides WHAT is worth finding out. The research plugin (plugins/research.ts) finds
 * pages. The referee (referee.ts) rules on one claim. Nothing put them together into a method. This does, one
 * investigation at a time:
 *
 *   1. QUESTION      a question someone asked, or the strongest open question curiosity is holding.
 *   2. OBSERVE       gather what its sources say (memory always; the owner's SearXNG when allowed).
 *   3. HYPOTHESIZE   group what was said into rival candidate answers. What it already believes about the
 *                    subject (the knowledge graph) is put on trial as a hypothesis too: it checks itself.
 *   4. PREDICT       before testing, write down how likely each hypothesis is to survive, from the evidence that
 *                    suggested it and from its own track record. Written down first so it can be wrong.
 *   5. TEST          judge each hypothesis on HELD-OUT evidence: fresh searches, including one that hunts for
 *                    the opposite ("myth", "false"), and never the sources that suggested it (no double dipping).
 *                    Arithmetic is recomputed. An experiment, where one is wired in, outranks anything read.
 *   6. ANALYZE       supported / refuted / disputed / inconclusive. Compare with the prediction: a big miss is a
 *                    surprise, and a surprise is something curiosity now wants to learn about.
 *   7. ITERATE       what came back inconclusive gets a second round with new queries, within a query budget.
 *   8. WRITE UP      question, method, hypotheses, predictions against outcomes, conclusion, open questions,
 *                    sources and limits. Only SUPPORTED findings are learned, and only when the run is allowed to
 *                    learn; disputes and loose ends become curiosity's next questions.
 *
 * It also keeps score on itself: every decisive outcome is recorded against the prediction made for it (the same
 * SelfForecast that scores the mesh's next-message guesses), so it can say how well calibrated a scientist it is.
 *
 * What it does not do:
 *   - It never trains the mesh's weights. Learning goes through the caller's `learn` (the system routes it through
 *     the ordinary learner), at the reliability the referee earned.
 *   - It never opens a browser. The only outside reach is the `gather` function the caller passes in (plain HTTP
 *     to the owner's SearXNG in the system), and it is bounded by a query budget.
 *   - It does not understand text. Agreement is the referee's cue-word stance (negation, opposites, numbers), which
 *     every write-up states as a limit. It fails safe: what it cannot settle is "inconclusive", never "true".
 *
 * Deterministic and local: time is injectable, nothing is random, no third-party code.
 */

import { extractTriple } from "./autonomous-learner.js";
import { isSafeTopic } from "./curiosity.js";
import type { KnowledgeGraph } from "./knowledge-graph.js";
import type { MathEngine } from "./math-engine.js";
import { Referee, originOf, type Evidence, type Ruling, type Verdict } from "./referee.js";
import { SelfForecast, type Calibration } from "./self-forecast.js";

export type Outcome = "supported" | "refuted" | "disputed" | "inconclusive" | "untestable";
export type HypothesisOrigin = "evidence" | "belief";

/** A test that does something rather than reads something: a lab bench, a sandboxed run, a calculation. */
export interface Experiment {
  name: string;
  canTest(statement: string): boolean;
  run(statement: string): Promise<{ outcome: "supports" | "refutes" | "inconclusive"; detail: string }> | { outcome: "supports" | "refutes" | "inconclusive"; detail: string };
}

export interface ResearcherDeps {
  /** Observe: what the sources say for a query. Failures are caught here and count as silence. */
  gather: (query: string, opts: { web: boolean }) => Promise<Evidence[]> | Evidence[];
  knowledge?: KnowledgeGraph;
  math?: MathEngine;
  /** Where a supported finding goes to be learned (the system's learner). Only called when the run may learn. */
  learn?: (statement: string, reliability: number) => unknown | Promise<unknown>;
  /** Hand a loose end to curiosity: a surprise, a dispute, a question left open. */
  wonder?: (topic: string, source: "surprise" | "contradiction" | "unknown", strength: number) => unknown;
  /** Last word before an investigation starts (the system wires the AlignmentVeto in). Default: allow. */
  allow?: (question: string) => boolean;
  experiments?: Experiment[];
  now?: () => number;
}

export interface ResearcherOptions {
  /** Most hypotheses put on trial per investigation (default 4). */
  maxHypotheses?: number;
  /** Rounds of testing; inconclusive hypotheses get another round with new queries (default 2). */
  maxRounds?: number;
  /** Searches one investigation may make, discovery and tests together (default 10). */
  maxQueries?: number;
  /** Investigations kept in the notebook (default 50). */
  keep?: number;
}

export interface InvestigateOptions {
  /** May supported findings be learned? Default false: reading something once is not learning it. */
  learn?: boolean;
  /** May it search the web (the owner's SearXNG)? Default false: memory and knowledge only. */
  web?: boolean;
  /** Who asked: a person, or curiosity. Shown in the write-up. */
  askedBy?: "person" | "curiosity";
}

export interface HypothesisRecord {
  id: string;
  statement: string;
  from: HypothesisOrigin;
  /** The origins whose evidence suggested this hypothesis. They are never allowed to confirm it. */
  suggestedBy: string[];
  /** Written down before testing: the chance it survives, 0..1. */
  prediction: number;
  outcome: Outcome;
  verdict: Verdict | "not-tested";
  /** How sure the referee was of its verdict. */
  confidence: number;
  rounds: number;
  for: number;
  against: number;
  /** The held-out sentences that decided it (up to 4). */
  decisive: Array<{ origin: string; stance: "agrees" | "opposes"; sentence: string }>;
  experiments: Array<{ name: string; outcome: string; detail: string }>;
  reasons: string[];
  /** |prediction - outcome| for a decisive outcome; 0 otherwise. */
  surprise: number;
  learned: boolean;
}

export interface Investigation {
  id: string;
  question: string;
  topic: string;
  askedBy: "person" | "curiosity";
  startedAt: number;
  finishedAt: number;
  web: boolean;
  queries: string[];
  observations: number;
  hypotheses: HypothesisRecord[];
  conclusion: string;
  answer: string | null;
  openQuestions: string[];
  learned: string[];
  sources: string[];
  limits: string[];
  /** Why nothing was investigated (refused, unsafe, or gated). */
  skipped?: string;
  writeUp: string;
}

export interface ResearcherState {
  version: 1;
  notebook: Investigation[];
  /** Decisive outcomes scored against the prediction made for them. */
  record: Array<{ forecast: number; actual: number }>;
}

const STOP = new Set((
  "a an the of to in on at by for from with and or but if then so as is are was were be been being am do does did has have had " +
  "it its this that these those there here which who whom whose what when where why how i you he she we they them his her their our " +
  "your my me us will would shall should can could may might must about into over under than also very just more most some any each " +
  "other such only own same too tell explain describe really actually please know find out"
).split(" "));

const LIMIT_STANCE = "Whether a source agrees or disagrees is read from cue words (negation, opposite words, numbers), not understanding.";
const LIMIT_HELDOUT = "A hypothesis is never confirmed by the sources that suggested it; only held-out evidence counts.";

const clamp01 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

function stem(w: string): string {
  if (w.length > 4 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

/** The words that carry meaning, stemmed, in order, without repeats. */
export function keyTerms(text: string): string[] {
  const out: string[] = [];
  for (const raw of (text ?? "").toLowerCase().split(/[^a-z0-9]+/)) {
    if ((raw.length < 3 && !/^\d+$/.test(raw)) || STOP.has(raw)) continue;
    const w = stem(raw);
    if (!out.includes(w)) out.push(w);
  }
  return out;
}

/** "Why does ice float on water?" -> "ice float water": what the question is about. */
export function topicOf(question: string): string {
  return (question ?? "").toLowerCase().replace(/[?!.]+$/g, "").split(/[^a-z0-9-]+/)
    .filter(w => (w.length > 2 || /^\d+$/.test(w)) && !STOP.has(w)).slice(0, 6).join(" ");
}

function jaccard(a: string[], b: string[]): number {
  const A = new Set(a), B = new Set(b);
  if (!A.size && !B.size) return 1;
  let both = 0;
  for (const x of A) if (B.has(x)) both++;
  return both / (A.size + B.size - both);
}

function numbersClash(a: string[], b: string[]): boolean {
  const na = a.filter(t => /^\d/.test(t)), nb = b.filter(t => /^\d/.test(t));
  return na.length > 0 && nb.length > 0 && !na.some(t => nb.includes(t));
}

function sentencesOf(text: string): string[] {
  return (text ?? "").replace(/\s+/g, " ").split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean);
}

/** Statements in what was observed that bear on the question: whole sentences, long enough to say something, not questions. */
export function candidateStatements(question: string, evidence: Evidence[]): Array<{ statement: string; origin: string; terms: string[] }> {
  const q = keyTerms(question);
  const need = Math.min(2, q.length);
  const out: Array<{ statement: string; origin: string; terms: string[] }> = [];
  if (need === 0) return out;
  for (const ev of evidence) {
    const origin = ev.kind === "memory" ? `memory:${ev.origin}` : originOf(ev.origin);
    for (const s of sentencesOf(ev.text)) {
      if (s.length < 20 || s.length > 300 || /\?$/.test(s)) continue;
      const terms = keyTerms(s);
      if (q.filter(t => terms.includes(t)).length < need) continue;
      out.push({ statement: s.replace(/\s*\.\.\.$/, "").replace(/[.;,:]?$/, "."), origin, terms });
    }
  }
  return out;
}

/**
 * Group statements that say the same thing into one hypothesis. The statement kept is the one closest to the rest
 * of its group. Ranked by how many independent origins suggested it, then by how much of the question it covers.
 */
export function formHypotheses(question: string, candidates: ReturnType<typeof candidateStatements>, max: number): Array<{ statement: string; suggestedBy: string[] }> {
  const groups: Array<{ members: typeof candidates; origins: Set<string> }> = [];
  for (const c of candidates) {
    // Same words with different numbers ("boils at 100" / "boils at 90") are rival answers, not one answer.
    const home = groups.find(g => g.members.some(m => jaccard(m.terms, c.terms) >= 0.4 && !numbersClash(m.terms, c.terms)));
    if (home) { home.members.push(c); home.origins.add(c.origin); }
    else groups.push({ members: [c], origins: new Set([c.origin]) });
  }
  const q = keyTerms(question);
  const ranked = groups.map(g => {
    let best = g.members[0], bestScore = -1;
    for (const m of g.members) {
      const score = g.members.reduce((s, o) => s + (o === m ? 0 : jaccard(m.terms, o.terms)), 0) + q.filter(t => m.terms.includes(t)).length * 0.01;
      if (score > bestScore) { best = m; bestScore = score; }
    }
    return { statement: best.statement, suggestedBy: [...g.origins], cover: q.filter(t => best.terms.includes(t)).length };
  });
  ranked.sort((a, b) => b.suggestedBy.length - a.suggestedBy.length || b.cover - a.cover || a.statement.length - b.statement.length);
  return ranked.slice(0, max).map(({ statement, suggestedBy }) => ({ statement, suggestedBy }));
}

function outcomeOf(verdict: Verdict): Outcome {
  if (verdict === "supported") return "supported";
  if (verdict === "contradicted" || verdict === "mistake") return "refuted";
  if (verdict === "disputed") return "disputed";
  if (verdict === "unverifiable") return "untestable";
  return "inconclusive";
}

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "question";
const pct = (n: number): string => `${Math.round(clamp01(n) * 100)}%`;
const cell = (s: string): string => s.replace(/\|/g, "/").replace(/\s+/g, " ");

export class Researcher {
  private notebook: Investigation[] = [];
  private record: Array<{ forecast: number; actual: number }> = [];
  private track = new SelfForecast();
  private seq = 0;
  private readonly o: Required<ResearcherOptions>;

  constructor(private readonly deps: ResearcherDeps, opts: ResearcherOptions = {}) {
    this.o = {
      maxHypotheses: opts.maxHypotheses ?? 4,
      maxRounds: opts.maxRounds ?? 2,
      maxQueries: opts.maxQueries ?? 10,
      keep: opts.keep ?? 50,
    };
  }

  private now(): number { return this.deps.now ? this.deps.now() : Date.now(); }

  /** How honest its predictions have been: forecast against what the tests really showed. */
  calibration(): Calibration { return this.track.calibration(); }

  /** Past investigations, newest first. */
  list(n = 20): Investigation[] { return this.notebook.slice(-n).reverse(); }

  get(id: string): Investigation | undefined { return this.notebook.find(i => i.id === id); }

  status() {
    return {
      investigations: this.notebook.length,
      calibration: this.calibration(),
      recent: this.list(5).map(i => ({ id: i.id, question: i.question, answer: i.answer, conclusion: i.conclusion, finishedAt: i.finishedAt, learned: i.learned.length })),
    };
  }

  /**
   * One full investigation: observe, hypothesize, predict, test on held-out evidence, iterate, conclude, write up.
   * Never throws: a source that fails is silence, and a refused question comes back with `skipped` set.
   */
  async investigate(question: string, opts: InvestigateOptions = {}): Promise<Investigation> {
    const q = (question ?? "").trim().replace(/\s+/g, " ").slice(0, 300);
    const topic = topicOf(q);
    const startedAt = this.now();
    const id = `r${startedAt.toString(36)}-${(++this.seq).toString(36)}`;
    const askedBy = opts.askedBy ?? "person";
    const web = opts.web === true;
    const inv: Investigation = {
      id, question: q, topic, askedBy, startedAt, finishedAt: startedAt, web, queries: [], observations: 0,
      hypotheses: [], conclusion: "", answer: null, openQuestions: [], learned: [], sources: [], limits: [LIMIT_HELDOUT], writeUp: "",
    };

    if (!topic || !isSafeTopic(topic) || !isSafeTopic(q.slice(0, 120))) {
      return this.finish(inv, "not something it can investigate (empty, or it looks like a secret, a path, a link or an address)");
    }
    if (this.deps.allow && !this.deps.allow(q)) return this.finish(inv, "withheld by the safety gate");

    // ---- observe -------------------------------------------------------------------------------
    const cache = new Map<string, Evidence[]>();
    const search = async (query: string): Promise<Evidence[]> => {
      const key = query.toLowerCase();
      if (cache.has(key)) return cache.get(key)!;
      if (inv.queries.length >= this.o.maxQueries) return [];
      inv.queries.push(query);
      let got: Evidence[] = [];
      try { got = (await this.deps.gather(query, { web })) ?? []; } catch { got = []; }
      got = got.filter(e => e && typeof e.text === "string" && e.text.trim()).slice(0, 20);
      cache.set(key, got);
      for (const e of got) if (!inv.sources.includes(e.origin)) inv.sources.push(e.origin);
      return got;
    };
    const observed = [...await search(q), ...(topic !== q.toLowerCase() ? await search(topic) : [])];
    inv.observations = observed.length;

    // ---- hypothesize ---------------------------------------------------------------------------
    const drafted: Array<{ statement: string; suggestedBy: string[]; from: HypothesisOrigin }> =
      formHypotheses(q, candidateStatements(q, observed), this.o.maxHypotheses).map(h => ({ ...h, from: "evidence" as const }));
    for (const b of this.beliefsAbout(topic)) {
      if (drafted.length >= this.o.maxHypotheses + 2) break;
      if (drafted.some(d => jaccard(keyTerms(d.statement), keyTerms(b)) >= 0.6)) continue;
      drafted.push({ statement: b, suggestedBy: ["memory"], from: "belief" });
    }

    // ---- predict, then test --------------------------------------------------------------------
    const base = this.track.forecast();
    for (const [n, d] of drafted.entries()) {
      const k = d.from === "belief" ? 1 : d.suggestedBy.length;
      const prior = (k + 0.5) / (k + 1.5);
      inv.hypotheses.push({
        id: `H${n + 1}`, statement: d.statement, from: d.from, suggestedBy: d.suggestedBy,
        prediction: +clamp01(0.5 * prior + 0.5 * base).toFixed(2), outcome: "inconclusive", verdict: "not-tested",
        confidence: 0, rounds: 0, for: 0, against: 0, decisive: [], experiments: [], reasons: [], surprise: 0, learned: false,
      });
    }

    for (let round = 1; round <= this.o.maxRounds; round++) {
      const open = inv.hypotheses.filter(h => h.verdict === "not-tested" || h.outcome === "inconclusive");
      if (!open.length) break;
      for (const h of open) await this.test(h, round, observed, search);
      if (inv.queries.length >= this.o.maxQueries) break;
    }

    // ---- analyze -------------------------------------------------------------------------------
    for (const h of inv.hypotheses) {
      const actual = h.outcome === "supported" ? 1 : h.outcome === "refuted" ? 0 : null;
      if (actual === null) continue;
      h.surprise = +Math.abs(h.prediction - actual).toFixed(2);
      this.track.record(h.prediction, actual);
      this.record.push({ forecast: h.prediction, actual });
      if (this.record.length > 256) this.record.shift();
    }
    this.conclude(inv);

    // ---- learn what held, hand the loose ends to curiosity -------------------------------------
    for (const h of inv.hypotheses) {
      if (h.outcome === "supported" && opts.learn === true && this.deps.learn) {
        try { await this.deps.learn(h.statement, Math.max(0.5, h.confidence)); h.learned = true; inv.learned.push(h.statement); } catch { /* a failed lesson is not a failed investigation */ }
      }
      const subject = extractTriple(h.statement)?.subject ?? topic;
      try {
        if (h.surprise >= 0.5) this.deps.wonder?.(subject, "surprise", clamp01(h.surprise));
        if (h.outcome === "disputed") this.deps.wonder?.(subject, "contradiction", 0.8);
      } catch { /* wondering never breaks research */ }
    }
    if (!inv.answer) { try { this.deps.wonder?.(topic, "unknown", 0.6); } catch { /* as above */ } }

    return this.finish(inv);
  }

  /** What the knowledge graph currently believes about the topic, as statements that can be put on trial. */
  private beliefsAbout(topic: string): string[] {
    const kg = this.deps.knowledge;
    if (!kg) return [];
    const out: string[] = [];
    const names = new Set<string>();
    const direct = kg.getConcept(topic);
    if (direct) names.add(direct.name);
    for (const hit of kg.search(topic, 2)) if (hit.score >= 0.5) names.add(hit.concept.name);
    for (const name of names) {
      for (const { relation } of kg.current(name)) {
        const verb = relation.type.replace(/-/g, " ");
        if (!/^(is|is not|can|cannot|causes|prevents|requires|excludes|increases|decreases)$/.test(verb)) continue;
        out.push(`${relation.from} ${verb} ${relation.to}.`);
        if (out.length >= 3) return out;
      }
    }
    return out;
  }

  /** Put one hypothesis on trial against evidence that did not suggest it. */
  private async test(h: HypothesisRecord, round: number, observed: Evidence[], search: (q: string) => Promise<Evidence[]>): Promise<void> {
    h.rounds = round;
    const terms = topicOf(h.statement);
    const subject = extractTriple(h.statement)?.subject ?? terms;
    const queries = round === 1
      ? [h.statement.replace(/[.]$/, ""), `${terms} myth OR false OR misconception`]
      : [`${subject} evidence`, `${subject} study measured`];
    const fresh: Evidence[] = [];
    for (const query of queries) fresh.push(...await search(query));

    const suggested = new Set(h.suggestedBy.filter(o => !o.startsWith("memory")));
    const heldOut = [...observed, ...fresh].filter(e => e.kind === "memory" || !suggested.has(originOf(e.origin)));
    const referee = new Referee({
      // A belief on trial cannot be its own witness: the graph that holds it is left out of its test.
      knowledge: h.from === "belief" ? undefined : this.deps.knowledge,
      math: this.deps.math,
      sources: [() => heldOut],
      excludeOrigins: [...suggested],
    });
    let ruling: Ruling;
    try { ruling = await referee.judge({ claim: h.statement }); } catch { return; }

    h.verdict = ruling.verdict;
    h.confidence = +ruling.confidence.toFixed(2);
    h.for = ruling.agreeWeight;
    h.against = ruling.opposeWeight;
    h.reasons = ruling.reasons.slice(0, 4);
    h.decisive = ruling.findings.filter(f => f.stance !== "off-topic").slice(0, 4)
      .map(f => ({ origin: f.origin, stance: f.stance as "agrees" | "opposes", sentence: f.sentence.slice(0, 240) }));
    h.outcome = outcomeOf(ruling.verdict);
    // The referee holds any claim with a voice against it. A scientist weighs: when independent support is at least
    // what settles a claim and outweighs the opposition three to one, the weight of evidence carries it, at lower
    // confidence and saying so.
    if (h.outcome === "disputed" && ruling.agreeWeight >= 2 && ruling.agreeWeight >= 3 * ruling.opposeWeight) {
      h.outcome = "supported";
      h.confidence = Math.min(h.confidence, 0.6);
      h.reasons.push(`carried by the weight of evidence: ${ruling.agreeWeight} independent vote(s) for, ${ruling.opposeWeight} against`);
    }

    // An experiment outranks anything read: a refuting experiment refutes, a supporting one upgrades what the
    // reading could not settle (never what the reading contradicted).
    for (const ex of this.deps.experiments ?? []) {
      let can = false;
      try { can = ex.canTest(h.statement); } catch { can = false; }
      if (!can || h.experiments.some(e => e.name === ex.name)) continue;
      try {
        const r = await ex.run(h.statement);
        h.experiments.push({ name: ex.name, outcome: r.outcome, detail: String(r.detail).slice(0, 300) });
        if (r.outcome === "refutes") { h.outcome = "refuted"; h.confidence = Math.max(h.confidence, 0.9); }
        else if (r.outcome === "supports" && h.outcome !== "refuted") { h.outcome = "supported"; h.confidence = Math.max(h.confidence, 0.85); }
      } catch (e) {
        h.experiments.push({ name: ex.name, outcome: "error", detail: e instanceof Error ? e.message : String(e) });
      }
    }
  }

  private conclude(inv: Investigation): void {
    const by = (o: Outcome) => inv.hypotheses.filter(h => h.outcome === o);
    const supported = by("supported").sort((a, b) => b.confidence - a.confidence || b.for - a.for);
    const refuted = by("refuted"), disputed = by("disputed"), open = [...by("inconclusive"), ...by("untestable")];
    if (inv.hypotheses.some(h => h.verdict !== "not-tested" && h.decisive.length)) inv.limits.push(LIMIT_STANCE);
    if (!inv.web) inv.limits.push("The web was not searched: only its own memory and knowledge were evidence.");

    if (!inv.hypotheses.length) {
      inv.conclusion = inv.observations
        ? "What it found did not contain any statement that answers the question, so there was nothing to test."
        : "Its sources returned nothing for this question, so there was nothing to test.";
    } else if (supported.length) {
      const best = supported[0];
      inv.answer = best.statement;
      inv.conclusion = `Best-supported answer (${best.id}): ${best.statement} It held up on held-out evidence: ${best.for} independent vote(s) for, ${best.against} against${best.experiments.length ? `, plus ${best.experiments.length} experiment(s)` : ""}.`
        + (refuted.length ? ` ${refuted.length} rival hypothesis(es) were refuted.` : "")
        + (disputed.length ? ` ${disputed.length} remain disputed.` : "");
    } else if (refuted.length && !disputed.length && !open.length) {
      inv.conclusion = `Every hypothesis it formed was refuted (${refuted.map(h => h.id).join(", ")}). The answer is not among them.`;
    } else if (disputed.length) {
      inv.conclusion = `No answer survived cleanly: the evidence is split on ${disputed.map(h => h.id).join(", ")}. A person should look.`;
    } else {
      inv.conclusion = "No hypothesis could be confirmed or refuted on held-out evidence. Treat them as leads, not answers.";
    }
    for (const h of [...disputed, ...open].slice(0, 3)) inv.openQuestions.push(`Is it true that ${h.statement.replace(/[.]$/, "")}?`);
    if (!inv.answer && !inv.openQuestions.length) inv.openQuestions.push(inv.question);
  }

  private finish(inv: Investigation, skipped?: string): Investigation {
    inv.finishedAt = this.now();
    if (skipped) { inv.skipped = skipped; inv.conclusion = `Not investigated: ${skipped}.`; }
    inv.writeUp = writeUp(inv, this.calibration());
    if (!skipped) {
      this.notebook.push(inv);
      while (this.notebook.length > this.o.keep) this.notebook.shift();
    }
    return inv;
  }

  /** The file name a write-up is saved under. */
  static fileName(inv: Investigation): string {
    return `${new Date(inv.startedAt).toISOString().slice(0, 10)}-${slug(inv.topic || inv.question)}-${inv.id}.md`;
  }

  toJSON(): ResearcherState {
    return { version: 1, notebook: this.notebook.map(i => ({ ...i })), record: [...this.record] };
  }

  restore(state: Partial<ResearcherState> | null | undefined): void {
    if (!state || state.version !== 1) return;
    this.notebook = Array.isArray(state.notebook) ? state.notebook.slice(-this.o.keep) : [];
    this.record = Array.isArray(state.record) ? state.record.slice(-256) : [];
    this.track = new SelfForecast();
    for (const r of this.record) this.track.record(r.forecast, r.actual);
  }
}

/** The write-up: what a scientist hands in. Markdown, readable on its own. */
export function writeUp(inv: Investigation, cal?: Calibration): string {
  const L: string[] = [];
  L.push(`# ${inv.question || "(no question)"}`, "");
  L.push(`Asked by ${inv.askedBy} · ${new Date(inv.startedAt).toISOString().replace("T", " ").slice(0, 16)} UTC · investigation ${inv.id}`, "");
  L.push("## Conclusion", "", inv.conclusion || "(none)", "");
  if (inv.skipped) return L.join("\n");

  L.push("## Method", "");
  L.push(`- Observed ${inv.observations} passage(s) from ${inv.web ? "its memory, its knowledge and the web" : "its memory and knowledge (no web)"}.`);
  L.push(`- Formed ${inv.hypotheses.length} hypothesis(es)${inv.hypotheses.some(h => h.from === "belief") ? ", including what it already believed, so its own beliefs were tested too" : ""}.`);
  L.push("- Wrote down a prediction for each before testing it.");
  L.push("- Tested each on held-out evidence: fresh searches, one of them looking for the opposite, never the sources that suggested it.");
  L.push(`- Searches made: ${inv.queries.length}${inv.queries.length ? ` (${inv.queries.map(q => `"${q}"`).join(", ")})` : ""}.`, "");

  if (inv.hypotheses.length) {
    L.push("## Hypotheses", "");
    L.push("| | Hypothesis | From | Predicted | Outcome | For / against | Surprise |", "|---|---|---|---|---|---|---|");
    for (const h of inv.hypotheses) {
      L.push(`| ${h.id} | ${cell(h.statement)} | ${h.from === "belief" ? "its own belief" : `${h.suggestedBy.length} source(s)`} | ${pct(h.prediction)} | **${h.outcome}** | ${h.for} / ${h.against} | ${h.surprise ? pct(h.surprise) : "-"} |`);
    }
    L.push("");
    for (const h of inv.hypotheses) {
      if (!h.decisive.length && !h.experiments.length && !h.reasons.length) continue;
      L.push(`**${h.id}** (${h.outcome}${h.learned ? ", learned" : ""})`);
      for (const d of h.decisive) L.push(`- ${d.stance === "agrees" ? "for" : "against"}, ${d.origin}: "${d.sentence}"`);
      for (const e of h.experiments) L.push(`- experiment ${e.name}: ${e.outcome} (${e.detail})`);
      for (const r of h.reasons) L.push(`- referee: ${r}`);
      L.push("");
    }
  }
  if (inv.learned.length) { L.push("## Learned", "", ...inv.learned.map(s => `- ${s}`), ""); }
  if (inv.openQuestions.length) { L.push("## Open questions", "", ...inv.openQuestions.map(s => `- ${s}`), ""); }
  if (inv.sources.length) { L.push("## Sources", "", ...inv.sources.slice(0, 30).map(s => `- ${s}`), ""); }
  L.push("## Limits", "", ...inv.limits.map(s => `- ${s}`));
  if (cal && cal.n) L.push(`- Its track record: ${cal.n} decisive prediction(s) scored, mean error ${pct(cal.meanAbsError)}, ${pct(cal.withinTolerance)} within ${pct(0.1)}.`);
  L.push("");
  return L.join("\n");
}
