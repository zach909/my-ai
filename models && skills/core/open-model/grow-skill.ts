/**
 * Net skills that grow (Zach, Dec 27: "skill extension builder and how AI actually works like the hyperdimension,
 * non-linear growing").
 *
 * A net skill used to get 64 neurons, whatever it had to learn, and learning more meant starting again. A growing one:
 *
 *   starts small   GROW_FROM neurons, or the installed skill of the same name: that one is extended, not made again.
 *   doubles        after every round that helped: 4, 8, 16 ... Growth is non-linear: it speeds up as long as it pays.
 *                  The first growth that does not pay is taken back, and it goes on learning with what it has.
 *   new neurons    look in random directions and have nothing to say yet, so being born changes nothing. (Pointing each
 *                  one at something the skill still gets wrong, bornFrom, did worse; it is kept to compare with.)
 *   prunes         at the end, neurons the held-out text does not miss are dropped.
 *
 * Every step is judged on held-out text. docs/GROWING_SKILLS.md says what was measured on the real model and what is
 * only an idea.
 *
 * On unless NEUROCLAW_GROW_SKILLS=off (owner, 2027-01-01). That is his choice, not a win: on the real Moonlight a new
 * skill that grows ties with a fixed one, and extending a skill does worse than learning it again.
 */
import { NetSkill, type RepeatResult } from "./net-skills.js";

/** Neurons a skill is born with, and the most it may grow to. */
export const GROW_FROM = 4;
export const GROW_MAX = 128;
/** Passes over the lessons in all: what a skill of fixed size gets (6 rounds of 3). */
export const GROW_ROUNDS = 18;
/** Passes in a row that may fail before it stops: as many as the plain loop allows (2 rounds of 3). */
export const GROW_PATIENCE = 6;
/** How strongly a new neuron answers the thing it was born from. */
const BORN_AT = 2;

export function growSkillsOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return !/^(0|off|false|no)$/i.test((env.NEUROCLAW_GROW_SKILLS ?? "").trim());
}

export interface GrowEvent { round: number; neurons: number; why: "born" | "extended" | "grew" | "pruned" }
export interface Lesson { h: Float32Array; target: number; answer: ArrayLike<number> | null }

/** A copy of a skill with these of its neurons, then `births` new ones, each with its own input weights and nothing to say yet. */
export function withNeurons(s: NetSkill, keep: readonly number[], births: readonly Float32Array[] = []): NetSkill {
  const ins = s.inputs, dim = s.info.dim, was = s.info.hidden, now = keep.length + births.length;
  const out = new NetSkill({ ...s.info, hidden: now });
  out.w1.fill(0);
  keep.forEach((j, k) => {
    out.w1.set(s.w1.subarray(j * ins, (j + 1) * ins), k * ins);
    out.b1[k] = s.b1[j];
    for (let i = 0; i < dim; i++) out.w2[i * now + k] = s.w2[i * was + j];
  });
  births.forEach((w, k) => out.w1.set(w, (keep.length + k) * ins));
  out.g.set(s.g);
  return out;
}

const everyNeuron = (s: NetSkill): number[] => Array.from({ length: s.info.hidden }, (_, i) => i);

/** The skill with `count` more neurons, one for each of the lessons it gets most wrong. */
export function bornFrom(s: NetSkill, lessons: readonly Lesson[], count: number, losses: (ls: readonly Lesson[]) => number[]): NetSkill {
  const loss = losses(lessons);
  const worst = lessons.map((l, i) => ({ l, loss: loss[i] })).sort((a, b) => b.loss - a.loss).slice(0, count);
  const read = (l: Lesson) => { s.answer = l.answer; return s.run(l.h).a; };
  // What all lessons share says nothing about one of them, so it is taken out of the direction a neuron looks in.
  const mean = new Float32Array(s.inputs);
  for (const l of lessons) { const a = read(l); for (let i = 0; i < mean.length; i++) mean[i] += a[i] / lessons.length; }
  const births = worst.map(({ l }) => {
    const w = read(l).map((v, i) => v - mean[i]);
    let ss = 0;
    for (const v of w) ss += v * v;
    return w.map((v) => (v * BORN_AT) / (ss + 1e-6));
  });
  s.answer = null;
  return withNeurons(s, everyNeuron(s), births);
}

/** The skill with `count` more neurons that look in random directions, as an untrained skill's do. */
export function bornAnywhere(s: NetSkill, count: number): NetSkill {
  const w1 = new NetSkill({ ...s.info, hidden: count }, s.info.hidden + 7).w1, ins = s.inputs;
  return withNeurons(s, everyNeuron(s), Array.from({ length: count }, (_, k) => w1.slice(k * ins, (k + 1) * ins)));
}

export interface GrowSpec {
  /** Held-out loss without any skill, and with the one growing starts from. */
  baseLoss: number;
  startLoss: number;
  heldLoss: () => number;
  rounds: number;
  lr: number;
  patience: number;
  minGain: number;
  shouldStop?: () => boolean;
  log: (s: string) => void;
  get: () => NetSkill;
  set: (s: NetSkill) => void;
  round: (lr: number, round: number) => void;
  /** The skill with this many more neurons. */
  grown: (s: NetSkill, count: number) => NetSkill;
}

/** The repeat loop with growing in it. Leaves the best skill it saw in place, at the size it had then. */
export function growRepeat(g: GrowSpec): RepeatResult {
  const copy = (s: NetSkill) => withNeurons(s, everyNeuron(s));
  let best = g.startLoss, bestSkill = copy(g.get()), lr = g.lr, misses = 0;
  /** Set once a growth did not pay: from then on it learns with the neurons it has. */
  let fullGrown = false;
  const rounds: RepeatResult["rounds"] = [];
  const sizes: GrowEvent[] = [{ round: 0, neurons: bestSkill.info.hidden, why: g.startLoss === g.baseLoss ? "born" : "extended" }];
  for (let r = 1; r <= g.rounds; r++) {
    if (g.shouldStop?.()) break;
    g.round(lr, r);
    const loss = g.heldLoss(), kept = loss < best, had = g.get().info.hidden;
    rounds.push({ round: r, loss, kept });
    g.log(`round ${r}: ${had} neurons, held-out ${loss.toFixed(4)} (best ${best.toFixed(4)}) ${kept ? "kept" : "rolled back"}`);
    if (kept) {
      if (had !== sizes[sizes.length - 1].neurons) sizes.push({ round: r, neurons: had, why: "grew" });
      best = loss; bestSkill = copy(g.get()); misses = 0;
      const more = Math.min(had, GROW_MAX - had);
      if (!fullGrown && more > 0 && r < g.rounds) g.set(g.grown(g.get(), more));
      continue;
    }
    g.set(copy(bestSkill));
    if (!fullGrown && had > bestSkill.info.hidden) {
      fullGrown = true;
      g.log(`growing to ${had} neurons did not pay: it goes on with ${bestSkill.info.hidden}`);
    } else if (++misses >= g.patience) break;
    lr *= 0.7;
  }
  g.set(bestSkill);
  return { kept: best < g.baseLoss - g.minGain, baseLoss: g.baseLoss, finalLoss: best, rounds, growth: sizes };
}

/** Drop the quietest neurons, half of them at a time and then fewer, for as long as the held-out text does not get worse. */
export function pruneIdle(s: NetSkill, lessons: readonly Lesson[], heldLoss: (s: NetSkill) => number, loss: number, slack = 1e-4): { skill: NetSkill; loss: number } {
  let best = s, bestLoss = loss;
  for (let share = 0.5; share >= 0.125 && best.info.hidden > 1;) {
    const { hidden, dim } = best.info, said = new Float64Array(hidden);
    for (const l of lessons) { best.answer = l.answer; const { r, gate } = best.run(l.h); for (let j = 0; j < hidden; j++) said[j] += (gate * r[j]) ** 2; }
    best.answer = null;
    for (let j = 0; j < hidden; j++) { let ss = 0; for (let i = 0; i < dim; i++) ss += best.w2[i * hidden + j] ** 2; said[j] *= ss; }
    const drop = Math.max(1, Math.floor(hidden * share));
    const keep = everyNeuron(best).sort((a, b) => said[b] - said[a]).slice(0, hidden - drop).sort((a, b) => a - b);
    const smaller = withNeurons(best, keep), l = heldLoss(smaller);
    // Compared with the loss before any pruning, so many small steps cannot add up to a worse skill.
    if (l <= loss + slack) { best = smaller; bestLoss = l; } else share /= 2;
  }
  return { skill: best, loss: bestLoss };
}
