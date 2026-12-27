#!/usr/bin/env bun
/**
 * Does a net skill that grows (core/open-model/grow-skill.ts) beat one of a fixed size, on the real model?
 *
 *   bun benchmarks/grow_skill_benchmark.mjs read  <states folder> [--pages A.md,B.md] [--pieces 400]
 *   bun benchmarks/grow_skill_benchmark.mjs train <states folder> --page A.md --way fixed|fixed-often|grow|grow-random|small
 *   bun benchmarks/grow_skill_benchmark.mjs again <states folder> --page A.md --way fixed|grow|leaning
 *   bun benchmarks/grow_skill_benchmark.mjs table <states folder>
 *
 * read:  the model reads each wiki page once and its states are kept, so every way learns from the same numbers.
 *        Paragraphs are split as in the daily improvement: train, check (picks rounds and sizes) and exam (scored once).
 * train: one way learns one page. The most passes over the lessons is 18 for all of them.
 *          fixed        64 neurons, checked every 3 passes (what the app does today)
 *          fixed-often  64 neurons, checked after every pass, as often as growing is
 *          small        4 neurons, checked after every pass, never grown
 *          grow         4 neurons, doubled when it stops getting better, born where it is most wrong, pruned at the end
 *          grow-random  the same, but the new neurons look in random directions
 * again: the page comes in two halves, as when more examples arrive for a skill that is already there.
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
const DEFAULT_PAGES = 'Plugins.md,NeuroLang.md,Self-Improvement.md,Builder.md,Skills.md,Commons.md,AI-OS-Mode.md,Sharing.md';

const { chosenModel } = await core('open-brain');
const { KimiLinearModel } = await core('kimi-model');
const ns = await core('net-skills');
const { paragraphs, splitOf } = await import('../scripts/daily-improve.mjs');

function realModel(threads) { const c = chosenModel(); if (!c) throw new Error('no model here'); return new KimiLinearModel(c.dir, threads ? { threads } : {}); }

if (cmd === 'read') {
  const model = realModel(), dim = model.config.dim, most = Number(arg('pieces', '400'));
  const jobs = [['general', { general: ns.GENERAL_TEXT }], ...arg('pages', DEFAULT_PAGES).split(',').map((page) => {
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
  for (const kind of ['train', 'again']) {
    const rows = all.filter((r) => r.cmd === kind);
    if (!rows.length) continue;
    const pages = [...new Set(rows.map((r) => r.page))], ways = [...new Set(rows.map((r) => r.way))];
    console.log(`\n${kind}: exam loss gained over the model alone (nats a piece) / neurons / lessons shown\n| page | ${ways.join(' | ')} |\n|${' --- |'.repeat(ways.length + 1)}`);
    for (const p of pages) console.log(`| ${p} | ${ways.map((w) => { const r = rows.find((x) => x.page === p && x.way === w); return r ? `${r.gain.toFixed(3)} / ${r.neurons} / ${r.shown}` : '-'; }).join(' | ')} |`);
    // every way against the first, piece by piece, over all pages
    const base = 'fixed';
    for (const w of ways.filter((x) => x !== base)) {
      const d = pages.flatMap((p) => { const a = rows.find((r) => r.page === p && r.way === base), b = rows.find((r) => r.page === p && r.way === w); return a && b ? a.exam.map((v, i) => v - b.exam[i]) : []; });
      if (!d.length) continue;
      const mean = d.reduce((a, b) => a + b, 0) / d.length, se = Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / (d.length - 1) / d.length);
      console.log(`${w} against ${base}: ${mean >= 0 ? '+' : ''}${mean.toFixed(4)} nats a piece better, standard error ${se.toFixed(4)}, ${d.length} pieces`);
    }
  }
  process.exit(0);
}

// ---- learning from the kept states: the model itself only gives the output layer
const page = arg('page'), way = arg('way');
const states = new Map();
const readBack = (name) => {
  const { dim, index } = JSON.parse(readFileSync(path.join(dir, `${name}.json`), 'utf8'));
  const fd = openSync(path.join(dir, `${name}.f32`), 'r');
  for (const x of index) {
    const hs = x.ids.map(() => { const h = new Float32Array(dim); readSync(fd, new Uint8Array(h.buffer), 0, dim * 4, null); return h; });
    states.set(x.ids.join(' '), hs);
  }
  closeSync(fd);
  return { dim, index };
};
const { dim } = readBack('general'), { index } = readBack(page);
const real = realModel(Number(arg('threads', '1')));
let shown = 0;
const model = {
  config: { dim }, netSkills: [], pieces: real.pieces, resetCache() {},
  hiddenStates(ids) { return states.get(ids.join(' ')).map((h) => { const x = h.slice(); for (const s of this.netSkills) s.apply(x); return x; }); },
  headLoss(h, t, grad) { return this.headLosses([h], [t], grad)[0]; },
  headLosses(hs, ts, grad) { if (grad) shown += hs.length; return real.headLosses(hs, ts, grad); },
};
const part = (p) => index.filter((x) => x.part === p).map((x) => x.text);
const exam = (skills) => {
  model.netSkills = skills;
  const out = [];
  for (const x of index.filter((x) => x.part === 'exam')) { const hs = model.hiddenStates(x.ids); out.push(...real.headLosses(hs.slice(0, -1), x.ids.slice(1), false).map((l) => l.loss)); }
  return out;
};
const lr = Number(arg('lr', '1e-3'));
const WAYS = {
  fixed: [{}, { rounds: 6, passes: 3 }], 'fixed-often': [{}, { rounds: 18, passes: 1 }], small: [{ hidden: 4 }, { rounds: 18, passes: 1 }],
  grow: [{ grow: true }, { rounds: 18, passes: 1 }], 'grow-random': [{ grow: true }, { rounds: 18, passes: 1, born: 'random' }], leaning: [{}, { rounds: 6, passes: 3 }],
};
const out = mkdtempSync(path.join(tmpdir(), 'grow-bench-')), at = Date.now(), lines = [];
const make = (name, train) => ns.makeNetSkill(model, out, { name, train, heldOut: part('check'), ...WAYS[way][0] }, { ...WAYS[way][1], lr, minGain: 0, log: (l) => { lines.push(l); console.log(`${page} ${way}: ${l}`); } });
const texts = part('train');
let r;
if (cmd === 'train') r = make('lesson', texts);
else {
  const first = make('lesson', texts.slice(0, Math.ceil(texts.length / 2)));
  shown = 0;
  if (way === 'leaning') {
    // As the app was: the first skill stays in the model while the second learns, and then only the second is on disk.
    r = make('lesson two', texts);
  } else r = make('lesson', texts);
  if (!r.kept && first.skill) r = { ...r, trained: first.skill, kept: true, stayed: true };
}
const alone = exam([]), after = exam(r.kept ? [r.trained] : []);
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const result = { cmd, page, way, lr, kept: r.kept, stayed: !!r.stayed, neurons: r.kept ? r.trained.info.hidden : 0, grew: r.trained.info.grew, check: [r.baseLoss, r.finalLoss], alone: mean(alone), after: mean(after), gain: mean(alone) - mean(after), exam: after, shown, seconds: Math.round((Date.now() - at) / 1000), lines };
writeFileSync(path.join(dir, `result-${cmd}-${page}-${way}${lr === 1e-3 ? '' : `-${lr}`}.json`), JSON.stringify(result));
console.log(`${page} ${way}: exam ${result.alone.toFixed(4)} -> ${result.after.toFixed(4)} (gain ${result.gain.toFixed(4)}), ${result.neurons} neurons, ${shown} lessons shown, ${result.seconds} s`);
rmSync(out, { recursive: true, force: true });
real.close();
process.exit(0);
