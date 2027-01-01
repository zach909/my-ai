#!/usr/bin/env node
/**
 * Does a net skill that grows (core/open-model/grow-skill.ts) beat one of a fixed size, on the real model?
 *
 *   node benchmarks/grow_skill_benchmark.mjs read  <states folder> [--jobs forever,features] [--pages A.md,B.md]
 *   node benchmarks/grow_skill_benchmark.mjs train <states folder> --job forever --way WAY [--seed 1] [--lessons 96] [--lr 3e-4]
 *   node benchmarks/grow_skill_benchmark.mjs again <states folder> --job forever --way fixed|grow|leaning [...]
 *   node benchmarks/grow_skill_benchmark.mjs table <states folder>
 *
 * read:  the model reads every lesson once and its states are kept, so every way learns from the same numbers.
 *          forever   "does this command end by itself or keep running?": 1 of 2 answers (ai-skills.ts)
 *          features  "which part of the app does this need?": 1 of many answers (feature-skills-data.ts)
 *          a page    paragraphs of a wiki page, split as in the daily improvement
 * train: one way learns one job. A seed deals the lessons into train (--lessons), check (40, picks rounds and sizes) and
 *        exam (the rest, scored once at the end). At most 18 passes over the lessons for all of them.
 *          fixed        64 neurons, checked every 3 passes (what the app does with NEUROCLAW_GROW_SKILLS=off)
 *          fixed-often  64 neurons, checked after every pass, as often as growing is
 *          small        4 neurons, checked after every pass, never grown
 *          grow         4 neurons, doubled after every pass that helps, pruned at the end
 *          grow-wrong   the same, but each new neuron looks at a lesson the skill still gets most wrong
 *          grow-64      the same as grow, but it starts with 64 neurons
 * again: the lessons come in two halves, as when more examples arrive for a skill that is already there.
 *          leaning      what the app did before: the second skill learned on top of the first, then replaced it on disk
 */
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = (f) => import(path.join(ROOT, 'dist', 'models && skills', 'core', 'open-model', `${f}.js`));
const [cmd, dir] = process.argv.slice(2);
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
if (!cmd || !dir) { console.error('usage: read | train | again | table <states folder>'); process.exit(2); }
mkdirSync(dir, { recursive: true });

const { chosenModel } = await core('open-brain');
const { KimiLinearModel } = await core('kimi-model');
const ns = await core('net-skills');
const { paragraphs, splitOf } = await import('../scripts/daily-improve.mjs');

function realModel(threads) { const c = chosenModel(); if (!c) throw new Error('no model here'); return new KimiLinearModel(c.dir, threads ? { threads } : {}); }

/** The two jobs: an instruction every lesson starts with, what is asked, and the right answer. */
async function lessonsOf(job) {
  if (job === 'forever') {
    const { aiSkill } = await import(path.join(ROOT, 'dist', 'models && skills', 'core', 'ai-skills.js'));
    const all = (await aiSkill('forever').lessons()).filter((l) => l.use !== 'leave');
    return { start: 'Does this shell command end by itself, or does it keep running until something stops it? Reply with one word: ends or runs.\n\n', items: all.map((l) => [/`([^`]+)`/.exec(l.ask)[1], l.say]) };
  }
  if (job === 'features') {
    const { featureExamples } = await core('feature-skills-data');
    return { start: 'Which part of the app does this message need? Reply with its name only, or none.\n\n', items: featureExamples().filter((e) => e.skills.length < 2).map((e) => [e.text, e.skills[0] ?? 'none']) };
  }
  return null;
}

if (cmd === 'read') {
  const model = realModel(), dim = model.config.dim, most = Number(arg('pieces', '400'));
  for (const job of arg('jobs', 'forever,features').split(',').filter(Boolean)) {
    if (existsSync(path.join(dir, `${job}.json`))) continue;
    const { start, items } = await lessonsOf(job), end = model.config.eosIds[0], at = Date.now(), index = [];
    const prompts = items.map(([ask]) => model.chatIds([{ role: 'user', content: start + ask }]));
    let same = 0;
    while (prompts.every((p) => p[same] === prompts[0][same])) same++;
    const fd = openSync(path.join(dir, `${job}.f32`), 'w');
    items.forEach(([, say], k) => {
      const ids = [...prompts[k], ...model.pieces.encode(say), end], from = prompts[k].length;
      // Only the states an answer piece follows are needed.
      for (const h of model.hiddenStatesAfter(ids.slice(0, same), ids.slice(same)).slice(from - 1 - same, -1)) writeSync(fd, Buffer.from(h.buffer, h.byteOffset, h.byteLength));
      index.push({ ids, from, say });
      if (k % 20 === 19) console.log(`${job}: ${k + 1} of ${items.length} in ${((Date.now() - at) / 1000).toFixed(0)} s`);
    });
    closeSync(fd);
    writeFileSync(path.join(dir, `${job}.json`), JSON.stringify({ dim, index }));
  }
  const jobs = [['general', { general: ns.GENERAL_TEXT }], ...arg('pages', '').split(',').filter(Boolean).map((page) => {
    const parts = { train: [], check: [], exam: [] };
    for (const p of paragraphs(readFileSync(path.join(ROOT, 'wiki', page), 'utf8'))) parts[splitOf(p)].push(p);
    for (const [k, share] of [['train', 1], ['check', 0.5], ['exam', 0.75]]) { let used = 0; parts[k] = parts[k].filter((p) => { const n = model.pieces.encode(p).length; if (used && used + n > most * share) return false; used += n; return true; }); }
    return [page, parts];
  })];
  for (const [name, parts] of jobs) {
    const file = path.join(dir, `${name}.json`);
    if (existsSync(file)) continue;
    const at = Date.now(), index = [], fd = openSync(path.join(dir, `${name}.f32`), 'w');
    for (const [part, texts] of Object.entries(parts)) for (const text of texts) {
      const ids = model.pieces.encode(text);
      for (const h of model.hiddenStates(ids)) writeSync(fd, Buffer.from(h.buffer, h.byteOffset, h.byteLength));
      index.push({ part, text, ids });
    }
    closeSync(fd);
    writeFileSync(file, JSON.stringify({ dim, index }));
    const n = (p) => index.filter((x) => x.part === p).reduce((a, x) => a + x.ids.length, 0);
    console.log(`${name}: ${Object.keys(parts).map((p) => `${p} ${n(p)} pieces`).join(', ')} in ${((Date.now() - at) / 1000).toFixed(0)} s`);
  }
  model.close();
  process.exit(0);
}

if (cmd === 'table') {
  const all = readdirSync(dir).filter((f) => f.startsWith('result-')).map((f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8')));
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  for (const key of [...new Set(all.map((r) => `${r.cmd} ${r.job}, ${r.lessons} lessons, lr ${r.lr}`))].sort()) {
    const rows = all.filter((r) => `${r.cmd} ${r.job}, ${r.lessons} lessons, lr ${r.lr}` === key), seeds = [...new Set(rows.map((r) => r.seed))].sort();
    console.log(`\n${key} (${seeds.length} deals, ${rows[0].of} exam lessons each)\n| way | exam loss | right | neurons | lessons shown | against fixed |\n|${' --- |'.repeat(6)}`);
    console.log(`| the model alone | ${mean(rows.map((r) => r.alone)).toFixed(3)} | ${(100 * mean(rows.map((r) => r.rightAlone / r.of))).toFixed(1)}% | | | |`);
    for (const way of ['fixed', 'fixed-often', 'small', 'leaning', 'grow-wrong', 'grow', 'grow-64']) {
      const mine = rows.filter((r) => r.way === way);
      if (!mine.length) continue;
      // Paired by deal: the same lessons, the same exam.
      const d = mine.flatMap((r) => { const f = rows.find((x) => x.way === 'fixed' && x.seed === r.seed); return f ? [f.after - r.after] : []; }), m = mean(d);
      const se = Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, d.length - 1) / d.length);
      console.log(`| ${way} | ${mean(mine.map((r) => r.after)).toFixed(3)} | ${(100 * mean(mine.map((r) => r.right / r.of))).toFixed(1)}% | ${mine.map((r) => r.neurons).join(', ')} | ${Math.round(mean(mine.map((r) => r.shown)))} | ${way === 'fixed' ? '' : `${m >= 0 ? '+' : ''}${m.toFixed(3)} (se ${se.toFixed(3)})`} |`);
    }
  }
  process.exit(0);
}

// ---- learning from the kept states: the model itself only gives the output layer
const job = arg('job'), way = arg('way'), seed = Number(arg('seed', '1')), lessons = Number(arg('lessons', '96')), lr = Number(arg('lr', '1e-3'));
const states = new Map();
const readBack = (name) => {
  const { dim, index } = JSON.parse(readFileSync(path.join(dir, `${name}.json`), 'utf8'));
  const fd = openSync(path.join(dir, `${name}.f32`), 'r');
  const next = () => { const h = new Float32Array(dim); readSync(fd, new Uint8Array(h.buffer), 0, dim * 4, null); return h; };
  // A lesson has the states its answer follows, a paragraph one for every piece.
  for (const x of index) states.set(x.ids.join(' '), x.from ? x.ids.map((_, i) => (i >= x.from - 1 && i < x.ids.length - 1 ? next() : null)) : x.ids.map(next));
  closeSync(fd);
  return { dim, index };
};
const { dim } = readBack('general'), { index } = readBack(job);
const real = realModel(Number(arg('threads', '1')));
let shown = 0;
const model = {
  config: { dim }, netSkills: [], pieces: real.pieces, resetCache() {},
  hiddenStates(ids) { return states.get(ids.join(' ')).map((h) => { if (!h) return h; const x = h.slice(); for (const s of this.netSkills) s.apply(x); return x; }); },
  headLoss(h, t, grad) { return this.headLosses([h], [t], grad)[0]; },
  headLosses(hs, ts, grad) { if (grad) shown += hs.length; return real.headLosses(hs, ts, grad); },
};
let train, check, exam;
if (index[0].from) {
  // The same deal for every way: check and exam come first, so they do not change with --lessons.
  let a = seed * 7919;
  const dealt = index.map((x) => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return [a, x]; }).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
  check = dealt.slice(0, 40); exam = dealt.slice(40, 130); train = dealt.slice(130, 130 + lessons);
} else { const part = (p) => index.filter((x) => x.part === p).map((x) => ({ ids: x.ids, from: 1 })); check = part('check'); exam = part('exam'); train = part('train'); }
/** Every piece some answer of this job has: an exam lesson is right when each piece of its answer scores highest among them. */
const spoken = [...new Set(index.flatMap((x) => (x.from ? x.ids.slice(x.from) : [])))];
const examOf = (skills) => {
  model.netSkills = skills;
  const losses = [];
  let right = 0;
  for (const x of exam) {
    const hs = model.hiddenStates(x.ids).slice(x.from - 1, x.ids.length - 1), ts = x.ids.slice(x.from);
    let ok = true;
    for (let i = 0; i < hs.length; i++) {
      losses.push(real.headLoss(hs[i], ts[i], false).loss);
      const y = real.y / 4;
      if (spoken.some((p) => p !== ts[i] && real.F[y + p] >= real.F[y + ts[i]])) ok = false;
    }
    if (ok) right++;
  }
  return { loss: losses.reduce((a, b) => a + b, 0) / losses.length, right };
};
const WAYS = {
  fixed: [{ grow: false }, { rounds: 6, passes: 3 }], 'fixed-often': [{ grow: false }, { rounds: 18, passes: 1, patience: 6 }], small: [{ grow: false, hidden: 4 }, { rounds: 18, passes: 1, patience: 6 }],
  grow: [{ grow: true }, { rounds: 18, passes: 1 }], 'grow-wrong': [{ grow: true }, { rounds: 18, passes: 1, born: 'wrong' }], 'grow-64': [{ grow: true, hidden: 64 }, { rounds: 18, passes: 1 }], leaning: [{ grow: false }, { rounds: 6, passes: 3 }],
};
const out = mkdtempSync(path.join(tmpdir(), 'grow-bench-')), at = Date.now(), lines = [];
const make = (name, from) => ns.makeNetSkill(model, out, { name, train: from.map(({ ids, from }) => ({ ids, from })), heldOut: check, ...WAYS[way][0] }, { ...WAYS[way][1], lr, minGain: 0, log: (l) => { lines.push(l); console.log(l); } });
let r;
if (cmd === 'train') r = make('lesson', train);
else {
  const first = make('lesson', train.slice(0, Math.ceil(train.length / 2)));
  shown = 0;
  // leaning: the first skill stays in the model while the second learns, and then only the second is on disk.
  r = make(way === 'leaning' ? 'lesson two' : 'lesson', train);
  if (!r.kept && first.skill) r = { ...r, trained: first.skill, kept: true };
}
const alone = examOf([]), after = examOf(r.kept ? [r.trained] : []);
const result = { cmd, job, way, seed, lessons, lr, kept: r.kept, neurons: r.kept ? r.trained.info.hidden : 0, grew: r.trained.info.grew, check: [r.baseLoss, r.finalLoss], alone: alone.loss, after: after.loss, rightAlone: alone.right, right: after.right, of: exam.length, shown, seconds: Math.round((Date.now() - at) / 1000), lines };
writeFileSync(path.join(dir, `result-${cmd}-${job}-${way}-${seed}-${lessons}-${lr}.json`), JSON.stringify(result));
console.log(`exam: loss ${alone.loss.toFixed(4)} -> ${after.loss.toFixed(4)}, right ${alone.right} -> ${after.right} of ${exam.length}, ${result.neurons} neurons (${result.grew ?? ''}), ${shown} shown, ${result.seconds} s`);
rmSync(out, { recursive: true, force: true });
process.exit(0);
