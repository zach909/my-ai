#!/usr/bin/env node
/**
 * One real improvement a day (Zach, Dec 23: "one improvement per day on GitHub"). Run by
 * .github/workflows/daily-improvement.yml on a GitHub machine with the real Kimi (Moonlight 16B), or by hand:
 *
 *   node scripts/daily-improve.mjs [--slot YYYY-MM-DDTHH] [--page Name.md] [--hours 4] [--max-pieces 3000]
 *   bun scripts/daily-improve.mjs ...          (the same, from the TypeScript sources)
 *
 * What one day does:
 *   1. Kimi starts from every skill earlier days kept (shared-skills/<model>/), so days stack.
 *   2. Today's lesson: one wiki page Kimi has not learned yet (the pages are about NeuroClaw itself). Its paragraphs
 *      are split three ways by a fixed hash: train (70%), check (15%), exam (15%).
 *   3. A new net skill (net-skills.ts) trains in the repeat loop on "train"; each round is kept only if "check"
 *      scores better, and plain everyday text may not get worse (makeNetSkill's own rule).
 *   4. The bar, on text the training never saw and never steered by: the "exam" paragraphs must score better with
 *      the skill than without it, by more than twice the standard error of the per-piece differences and by at
 *      least MIN_GAIN nats a piece; and the checked questions must not get worse (same or more right).
 *   5. Kept: the skill is written to shared-skills/<model>/ (every computer checks it again before installing it)
 *      and the day's report to daily-improvement/. Not kept: the report says "no improvement today", with the scores.
 *
 * The bar is never lowered to get a win: a day without one says so. Prints one JSON line at the end
 * ({"kept":..., "report":...}) for the workflow. Node built-ins and this repository's own modules only.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isBun = typeof globalThis.Bun !== 'undefined';
const base = isBun ? path.join(ROOT, 'models && skills', 'core', 'open-model') : path.join(ROOT, 'dist', 'models && skills', 'core', 'open-model');
const ext = isBun ? '.ts' : '.js';
const load = (name) => import(new URL(`file://${path.join(base, name + ext)}`).href);

/** The least gain on the exam that counts, nats per piece (and it must also clear twice its standard error). */
export const MIN_GAIN = 0.002;
/** Questions with an answer that can be checked; the skill may not make any of them go wrong. */
export const CHECKED = [
  ['What is the capital of France? Answer in one sentence.', /paris/i],
  ['What is 12 times 12? Answer with the number.', /144/],
  ['Which planet is known as the Red Planet? One sentence.', /mars/i],
  ['Name the largest ocean on Earth in one sentence.', /pacific/i],
];

/** Which third a paragraph goes to, by a fixed hash of its text: the same split every time. */
export function splitOf(paragraph) {
  const h = createHash('sha256').update(paragraph).digest()[0] / 256;
  return h < 0.7 ? 'train' : h < 0.85 ? 'check' : 'exam';
}

/** A wiki page's paragraphs: blank-line separated, code fences and tables kept whole, very short lines dropped. */
export function paragraphs(text) {
  return text.replace(/\r/g, '').split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p.length >= 40);
}

/** Hours between runs (Zach, Dec 23: "make one improvement per 6 hours"). */
export const SLOT_HOURS = 6;

/** A run's slot: its UTC date and the start hour of its 6-hour block, as "YYYY-MM-DDTHH" (00, 06, 12 or 18). */
export function slotOf(when = new Date()) {
  const d = new Date(when);
  const h = Math.floor(d.getUTCHours() / SLOT_HOURS) * SLOT_HOURS;
  return `${d.toISOString().slice(0, 10)}T${String(h).padStart(2, '0')}`;
}

/** This run's page: one not yet kept, starting at the slot's place in the list so a failing page is not retried every run. */
export function pickPage(pages, keptPages, slot) {
  const left = pages.filter((p) => !keptPages.includes(p));
  if (left.length === 0) return null;
  const at = Date.parse(/T\d\d$/.test(slot) ? `${slot}:00:00Z` : `${slot}T00:00:00Z`);
  const n = Math.floor(at / (SLOT_HOURS * 3600e3));
  return left[((n % left.length) + left.length) % left.length];
}

/** The verdict on paired per-piece losses (without, with): gain, its standard error, and whether it clears the bar. */
export function examVerdict(without, withIt, minGain = MIN_GAIN) {
  const n = Math.min(without.length, withIt.length);
  if (n < 2) return { n, gain: 0, se: Infinity, passes: false };
  const d = Array.from({ length: n }, (_, i) => without[i] - withIt[i]);
  const mean = d.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  const se = sd / Math.sqrt(n);
  return { n, gain: mean, se, passes: mean >= minGain && mean > 2 * se };
}

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

async function main() {
  const date = arg('slot', arg('date', slotOf()));
  const hours = Number(arg('hours', '4'));
  const maxPieces = Number(arg('max-pieces', '3000'));
  const deadline = Date.now() + hours * 3600e3;
  const log = (s) => console.log(`[daily] ${s}`);

  process.env.NEUROCLAW_OPEN_MODEL ??= 'kimi-best'; // Asked for by running this; in the app your own network answers unless Kimi is chosen.
  const { chosenModel } = await load('open-brain');
  const ns = await load('net-skills');
  const sl = await load('shared-learning');
  const { KimiLinearModel } = await load('kimi-model');
  const { isModelFolder } = await load('text-weights');
  const choice = chosenModel();
  if (!choice) throw new Error('no AI model here (get one with: node scripts/open-model.mjs get)');
  const modelId = choice.id;
  const model = isModelFolder(choice.dir) ? new (await load('model')).OpenModel(choice.dir, {}) : new KimiLinearModel(choice.dir, {});
  ns.attachNetSkills(model, choice.dir);
  log(`model ${modelId} in ${choice.dir}`);

  // 1. every skill earlier days kept (each checked again as it is installed, the same as on anyone's computer)
  const sharedDir = path.join(ROOT, sl.SHARED_DIR, modelId);
  let stacked = 0;
  if (existsSync(sharedDir)) for (const f of readdirSync(sharedDir).filter((n) => n.endsWith('.txt')).sort()) {
    const r = sl.installSharedSkill(model, choice.dir, modelId, readFileSync(path.join(sharedDir, f), 'utf8'), log);
    if (r.installed || r.why === 'already installed') stacked++;
    else log(`not installed ${f}: ${r.why}`);
  }
  log(`${stacked} skill(s) from earlier days on`);

  // 2. today's lesson
  const outDir = path.join(ROOT, 'daily-improvement');
  mkdirSync(outDir, { recursive: true });
  const logFile = path.join(outDir, 'log.jsonl');
  const history = existsSync(logFile) ? readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const pages = readdirSync(path.join(ROOT, 'wiki')).filter((n) => n.endsWith('.md')).sort();
  const keptPages = history.filter((h) => h.kept).map((h) => h.page);
  // keep the day inside its budget: at most maxPieces pieces of training text, a fifth of that for each of the
  // others (always at least one paragraph, so a long first paragraph is not dropped)
  const cap = (list, n) => { const out = []; let used = 0; for (const p of list) { const k = model.pieces.encode(p).length; if (out.length && used + k > n) break; out.push(p); used += k; } return { out, used }; };
  const lesson = (pg) => {
    const parts = { train: [], check: [], exam: [] };
    for (const p of paragraphs(readFileSync(path.join(ROOT, 'wiki', pg), 'utf8'))) parts[splitOf(p)].push(p);
    return { train: cap(parts.train, maxPieces), check: cap(parts.check, maxPieces / 5), exam: cap(parts.exam, maxPieces / 5) };
  };
  const enough = (l) => l.train.out.length >= 3 && l.check.out.length >= 1 && l.exam.out.length >= 1;
  // today's page, or the next one along that is long enough to split into train, check and exam
  let page = arg('page', null) ?? pickPage(pages, keptPages, date);
  if (!page) { finish({ date, modelId, kept: false, page: null, why: 'every wiki page is learned already' }); return; }
  let today = lesson(page);
  if (!arg('page', null)) {
    const left = pages.filter((p) => !keptPages.includes(p));
    for (let i = 1; !enough(today) && i < left.length; i++) { page = left[(left.indexOf(page) + 1) % left.length]; today = lesson(page); }
  }
  const { train, check, exam } = today;
  log(`today: ${page}: train ${train.out.length} paragraphs (${train.used} pieces), check ${check.out.length} (${check.used}), exam ${exam.out.length} (${exam.used})`);
  if (!enough(today)) {
    finish({ date, modelId, kept: false, page, why: 'no page left is long enough to split into train, check and exam' });
    return;
  }

  // the exam's per-piece losses with the skills as they are now (before today)
  const before = model.netSkills.slice();
  const examLosses = () => {
    const out = [];
    for (const p of exam.out) {
      const ids = model.pieces.encode(p);
      const hs = model.hiddenStates(ids);
      for (let i = 0; i + 1 < ids.length; i++) out.push(model.headLoss(hs[i], ids[i + 1], false).loss);
    }
    return out;
  };
  const examBefore = examLosses();
  const asks = (label) => CHECKED.map(([q, ok]) => {
    const ids = model.chatIds ? model.chatIds([{ role: 'user', content: q }]) : null;
    const r = model.generate(ids, { maxTokens: 20, temperature: 0 });
    const right = ok.test(r.text);
    log(`${label}: ${q} -> ${r.text.replace(/\s+/g, ' ').trim().slice(0, 100)} (${right ? 'right' : 'wrong'})`);
    return { q, a: r.text.trim(), right };
  });
  const askedBefore = asks('before');

  // 3. the new skill, trained in the repeat loop on "train", rounds kept only when "check" improves
  const name = `daily-${date}`;
  const made = ns.makeNetSkill(model, choice.dir, { name, about: `learned ${page} on ${date}`, train: train.out, heldOut: check.out }, {
    log, shouldStop: () => Date.now() > deadline,
  });
  if (!made.kept || !made.skill) {
    finish({ date, modelId, kept: false, page, why: `the skill did not beat Kimi without it on the check paragraphs (${made.baseLoss.toFixed(4)} -> ${made.finalLoss.toFixed(4)})`, check: { before: made.baseLoss, after: made.finalLoss }, asked: { before: askedBefore } });
    return;
  }

  // 4. the bar, on the exam paragraphs (never trained on, never used to pick a round) and the checked questions
  model.netSkills = [...before, made.skill];
  model.resetCache();
  const examAfter = examLosses();
  const verdict = examVerdict(examBefore, examAfter);
  const askedAfter = asks('after');
  const rightBefore = askedBefore.filter((a) => a.right).length, rightAfter = askedAfter.filter((a) => a.right).length;
  const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const scores = {
    check: { before: made.baseLoss, after: made.finalLoss },
    exam: { pieces: verdict.n, before: mean(examBefore), after: mean(examAfter), gain: verdict.gain, se: verdict.se },
    questions: { before: rightBefore, after: rightAfter, of: CHECKED.length },
  };
  const kept = verdict.passes && rightAfter >= rightBefore;
  if (!kept) {
    ns.removeNetSkill(choice.dir, name);
    const why = !verdict.passes
      ? `the exam did not clear the bar: gain ${verdict.gain.toFixed(4)} nats a piece, needs at least ${MIN_GAIN} and more than twice its standard error (${(2 * verdict.se).toFixed(4)})`
      : `the checked questions got worse (${rightBefore} -> ${rightAfter} right)`;
    finish({ date, modelId, kept: false, page, why, ...scores, asked: { before: askedBefore, after: askedAfter } });
    return;
  }

  // 5. kept: shared as numbers only, checked again by every computer that installs it
  const file = sl.exportSharedSkill(made.skill, modelId, ROOT);
  finish({ date, modelId, kept: true, page, skill: path.relative(ROOT, file), why: 'cleared the bar', ...scores, asked: { before: askedBefore, after: askedAfter } });

  function finish(r) {
    const lines = [
      `# Improvement ${r.date}`,
      '',
      r.kept ? `**Kept.** Kimi (${r.modelId}) learned \`${r.page}\` and got better on text it never saw.` : `**No improvement today.** ${r.why[0].toUpperCase()}${r.why.slice(1)}.`,
      '',
      r.page ? `- Lesson: \`wiki/${r.page}\`` : null,
      r.exam ? `- Exam (unseen paragraphs, ${r.exam.pieces} pieces): ${r.exam.before.toFixed(4)} -> ${r.exam.after.toFixed(4)} nats a piece (gain ${r.exam.gain.toFixed(4)} +- ${r.exam.se.toFixed(4)}; the bar: at least ${MIN_GAIN} and more than twice the standard error)` : null,
      r.check ? `- Check paragraphs (picked the training rounds): ${r.check.before.toFixed(4)} -> ${r.check.after.toFixed(4)}` : null,
      r.questions ? `- Checked questions right: ${r.questions.before} -> ${r.questions.after} of ${r.questions.of}` : null,
      r.skill ? `- Skill: \`${r.skill}\` (every computer checks it again before installing it)` : null,
      `- Skills from earlier days on: ${stacked}`,
    ].filter((l) => l !== null);
    const report = path.join(outDir, `${r.date}.md`);
    writeFileSync(report, lines.join('\n') + '\n');
    appendFileSync(logFile, JSON.stringify({ date: r.date, page: r.page, kept: r.kept, exam: r.exam ?? null, questions: r.questions ?? null }) + '\n');
    console.log(JSON.stringify({ kept: r.kept, report: path.relative(ROOT, report), skill: r.skill ?? null, page: r.page }));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error(`[daily] failed: ${err.stack ?? err}`); process.exit(1); });
}
