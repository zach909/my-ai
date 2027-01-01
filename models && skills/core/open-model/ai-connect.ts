/**
 * Connecting one of the repo's own AIs (core/ai-skills.ts) to Kimi as a net skill.
 *
 * The connection is an ordinary net skill (net-skills.ts) that also reads the AI's answer neurons. It learns from the
 * AI's lessons (a message, the right reply, what the AI said) in the repeat loop, and is installed only when all three
 * hold on lessons it never saw: Kimi answers better with it, it does worse when the AI's answer is taken out (so the AI
 * is what helps), and messages that are about something else keep their replies. When the AI has nothing to say about a
 * message the skill is shut and Kimi's reply is the same bit for bit.
 *
 * On disk: <model>/net-skills/ai-<name>/.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { aiSkill, type AiLesson } from "../ai-skills.js";
import type { OpenModel } from "./model.js";
import { makeNetSkill, netSkillsDir, turnIds, type Example, type NetSkill, type RepeatOptions, type RepeatResult } from "./net-skills.js";

export const aiSkillName = (name: string): string => `ai ${name}`;

/** The AIs connected to the model in this folder and switched on there. */
export function connectedAiSkills(modelDir: string): string[] {
  const root = netSkillsDir(modelDir);
  if (!existsSync(root)) return [];
  return readdirSync(root).flatMap((d) => {
    if (!d.startsWith("ai-") || d.endsWith(".part")) return [];
    try {
      const text = readFileSync(path.join(root, d, "skill.txt"), "utf8");
      const name = /^name ai (.+)$/m.exec(text)?.[1];
      return name && !/^enabled false$/m.test(text) ? [name] : [];
    } catch { return []; }
  });
}

/** Tell the connected skills what their AIs say about the message being answered. No answers: all of them are shut. */
export function hearAiSkills(model: OpenModel, answers: Record<string, ArrayLike<number>> | null | undefined): void {
  for (const s of model.netSkills as NetSkill[]) if (s.info?.own) s.answer = answers?.[s.info.name.replace(/^ai /, "")] ?? null;
}

export interface ConnectResult extends RepeatResult {
  /** Held-out lessons where the right reply scores above the wrong one: Kimi alone, with the AI, and the AI alone. */
  right: { of: number; kimi: number; together: number; ai: number } | null;
  lessons: { learn: number; held: number; leave: number };
}

/** Learn the connection for one AI. Never leaves anything behind unless it helped. */
export async function connectAiSkill(model: OpenModel, modelDir: string, name: string, o: RepeatOptions & { hidden?: number; lessons?: AiLesson[] } = {}): Promise<ConnectResult> {
  const ai = aiSkill(name);
  if (!ai) throw new Error(`there is no AI called "${name}"`);
  const lessons = o.lessons ?? (await ai.lessons?.()) ?? [];
  const of = (use: AiLesson["use"]) => lessons.filter((l) => l.use === use);
  const learn = of("learn"), held = of("held"), leave = of("leave");
  if (learn.length < 8 || held.length < 4) throw new Error(`${ai.title} has not learned enough yet to teach Kimi from (${learn.length} lessons and ${held.length} to check with; it needs 8 and 4)`);
  const own = learn[0].answer.length;
  const end = model.pieces.idOf("<|im_end|>");
  const example = (l: AiLesson, say = l.say): { ids: number[]; from: number; answer: ArrayLike<number> } => {
    const prompt = turnIds(model, [{ role: "user", content: l.ask }]);
    return { ids: [...prompt, ...model.pieces.encode(say), ...(end >= 0 ? [end] : [])], from: prompt.length, answer: l.answer };
  };
  // Each lesson is also learned with the AI's average answer, which says nothing: Kimi then learns to weigh the answer
  // against what it knows itself. Without these it copied the forever guesser, mistakes included.
  const average = Array.from({ length: own }, (_, i) => learn.reduce((sum, l) => sum + l.answer[i], 0) / learn.length);
  // Reading takes most of the time on a big model, so each lesson is read once.
  const seen = new Map<string, Float32Array[]>();
  const read = o.states ?? ((ids: number[]) => model.hiddenStates(ids));
  const states = (ids: number[]) => {
    const key = ids.join(" ");
    let s = seen.get(key);
    if (!s) seen.set(key, s = read(ids));
    return s;
  };
  // Learned again from the start: an older connection must not colour what this one is measured against.
  const before = model.netSkills;
  model.netSkills = before.filter((s) => (s as NetSkill).info?.name !== aiSkillName(name));
  hearAiSkills(model, null);
  try {
    const r = makeNetSkill(model, modelDir, {
      // Fixed size even though skills grow by default: grown, one failed the check that an AI that only flips coins is
      // not connected (test/platform/ai-skills.test.mjs).
      name: aiSkillName(name), about: ai.about, own, hidden: o.hidden ?? 16, grow: false,
      train: [...learn, ...learn.map((l) => ({ ...l, answer: average }))].map((l) => example(l)) as Example[], heldOut: held.map((l) => example(l)), general: leave.map((l) => example(l)),
    }, { passes: 2, ...o, states });
    const counts = { learn: learn.length, held: held.length, leave: leave.length };
    const pairs = held.filter((l) => l.not);
    const result: RepeatResult = { kept: r.kept, baseLoss: r.baseLoss, finalLoss: r.finalLoss, rounds: r.rounds };
    if (!pairs.length) return { ...result, right: null, lessons: counts };
    // The first piece where the two replies differ decides which one Kimi would write.
    const right = { of: pairs.length, kimi: 0, together: 0, ai: 0 };
    for (const l of pairs) {
      const a = example(l), b = example(l, l.not);
      let at = a.from;
      while (at < a.ids.length - 1 && a.ids[at] === b.ids[at]) at++;
      const h = states(a.ids)[at - 1];
      const wins = (x: Float32Array) => model.headLoss(x, a.ids[at], false).loss < model.headLoss(x, b.ids[at], false).loss;
      if (wins(h.slice())) right.kimi++;
      const x = h.slice();
      if (r.trained) { r.trained.answer = l.answer; r.trained.apply(x); r.trained.answer = null; }
      if (wins(x)) right.together++;
      if (l.aiRight) right.ai++;
    }
    o.log?.(`held-out right: Kimi alone ${right.kimi}/${right.of}, with ${ai.title} ${right.together}/${right.of}, ${ai.title} alone ${right.ai}/${right.of}`);
    return { ...result, right, lessons: counts };
  } finally {
    // Not kept: the model goes on with exactly the skills it had.
    if (!(model.netSkills as NetSkill[]).some((s) => s.info?.name === aiSkillName(name))) model.netSkills = before;
    hearAiSkills(model, null);
    model.resetCache();
  }
}
