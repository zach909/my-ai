#!/usr/bin/env bun
/**
 * NeuroClaw's own network for command loops (models && skills/core/loop-net.ts): raw bytes in, Bun commands out. No Kimi.
 *
 *   bun scripts/loop-net.mjs <file> "job" ["job" ...]
 *        Several loops in one text file at once, a seed (run1, run2 ...) and a job each.
 *   bun scripts/loop-net.mjs teach [--minutes 30] [--threads 4] [--seed 1] [--rate 0.002] [--fresh]
 *        Go on teaching it (or from nothing with --fresh) on lessons made by code, and save it when it does better on
 *        lessons kept aside for that.
 *   bun scripts/loop-net.mjs measure [--jobs 600] [--exam 1] [--show 5]
 *        Whole jobs from start to end: known wordings on pages of the wiki it never learned from, and the kept-out
 *        wordings: those of loop-neurons-data.ts, and KEPT and KEPT_LATER of loop-net-lessons.ts. Another --exam makes
 *        other jobs of the same wordings; --show prints that many of the wrong ones.
 *   bun scripts/loop-net.mjs mean <net.txt> <net.txt> [--part 0.5] [--net out.txt]
 *        Between two teachings, the second gone on from the first; --part is how much of the second. It did better than either.
 *
 * Node built-ins only. Run with bun, or with node after `node scripts/build-backend.mjs`.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bun = typeof globalThis.Bun !== 'undefined';
const load = (name) => import(pathToFileURL(path.join(ROOT, bun ? '' : 'dist', 'models && skills', 'core', `${name}.${bun ? 'ts' : 'js'}`)).href);
const { LoopNet, ownBrain, OWN_NET } = await load('loop-net'), L = await load('command-loop');
const { loopNetLessons, phrases, KEPT, KEPT_LATER, KEPT_CANNOT, KEPT_CANNOT_LATER, cannotJobs, plainJobs } = await load('loop-net-lessons'), { loopJobs, randomFrom } = await load('open-model/loop-neurons-data');
const { jobRight } = await load('open-model/loop-neurons'), { loopKernel, loopMemory } = await load('loop-net-kernel');

/** The wiki's phrases: every sixth page is kept out of the lessons. */
function pages(held) {
  const dir = path.join(ROOT, 'wiki');
  return readdirSync(dir).filter((f) => f.endsWith('.md')).sort().filter((_, i) => (i % 6 === 5) === held).flatMap((f) => phrases(readFileSync(path.join(dir, f), 'utf8')));
}

if (!isMainThread) {
  // One thread: its own lessons, the shared weights, a gradient of its own.
  const { shape, memory, weights, threads, i: me } = workerData, k = loopKernel(memory, weights, threads, me), net = new LoopNet({ shape, w: k.w, math: k.math }), r = randomFrom(workerData.seed), from = pages(false);
  let mine = [];
  parentPort.on('message', (n) => {
    let loss = 0;
    for (let i = 0; i < n; i++) {
      if (!mine.length) {
        mine = loopNetLessons(r, 400, from).lessons;
        for (let k = mine.length - 1; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [mine[k], mine[j]] = [mine[j], mine[k]]; }
      }
      loss += net.learn(mine.pop(), k.g);
    }
    parentPort.postMessage(loss);
  });
} else {
  const args = process.argv.slice(2), cmd = args[0];
  const opt = (name, d) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : d; };
  const file = opt('net', path.join(ROOT, OWN_NET)), saved = () => (existsSync(file) ? LoopNet.fromText(readFileSync(file, 'utf8')) : null);
  /** Whole jobs right, by the last command each needed besides done. */
  const whole = async (net, jobs, show = 0) => {
    const kinds = {}; let right = 0, stopped = 0;
    for (const j of jobs) {
      const doc = new L.SharedDocument(j.text), loop = new L.CommandLoop({ kind: 'run', n: 1 }, j.job, doc, ownBrain(net));
      doc.move(loop.seed, j.row, j.col ?? 0);
      while (!loop.end) await loop.step();
      const ok = jobRight(j, loop), k = kinds[j.commands.at(-2)] ??= [0, 0];
      k[1]++; if (ok) { right++; k[0]++; }
      // It stopped early, and all it had done was right so far; the rest did something that was not asked.
      else if (loop.end !== 'done' && loop.did.filter((d) => d.ok).every((d, i) => d.code.startsWith(`${j.commands[i]}(`))) stopped++;
      if (!ok && show-- > 0) console.log(`  wrong: ${JSON.stringify(j.job)}: ${loop.did.map((d) => `${d.code}${d.ok ? '' : '!'}`).join(' ')} [${loop.end}]`);
    }
    return { right, stopped, of: jobs.length, kinds: Object.entries(kinds).map(([k, [a, b]]) => `${k} ${a}/${b}`).join(', ') };
  };
  if (cmd === 'teach') {
    const old = args.includes('--fresh') ? null : saved(), net = old ?? new LoopNet().begin(randomFrom(Number(opt('seed', 1))));
    const n = Math.max(1, Number(opt('threads', Math.min(8, cpus().length)))), size = Math.ceil(64 / n), weights = net.w.length, memory = loopMemory(weights, n);
    const w = new Float32Array(memory.buffer, 0, weights), live = new LoopNet({ shape: net.shape, w });
    w.set(net.w);
    const threads = Array.from({ length: n }, (_, i) => {
      const t = new Worker(new URL(import.meta.url), { workerData: { shape: net.shape, memory, weights, threads: n, i, seed: Date.now() % 1e9 + i * 7919 } });
      t.on('error', (err) => { console.error(err); process.exit(1); });
      return { g: loopKernel(memory, weights, n, i).g, t };
    });
    const aside = loopNetLessons(randomFrom(77), 500, pages(true)), sum = new Float32Array(w.length), state = { m: new Float32Array(w.length), v: new Float32Array(w.length), t: 0, rate: 0 };
    const minutes = Number(opt('minutes', 30)), top = Number(opt('rate', 0.002)), t0 = Date.now(), done = () => (Date.now() - t0) / 60000 / minutes;
    let best = old ? (await whole(net, aside.jobs)).right : -1, loss = 0, steps = 0, told = Date.now();
    if (old) console.log(`starts with ${best} of ${aside.jobs.length} jobs right`);
    while (done() < 1) {
      const got = await Promise.all(threads.map(({ t }) => new Promise((ok) => { t.once('message', ok); t.postMessage(size); })));
      for (const { g } of threads) { for (let i = 0; i < g.length; i++) sum[i] += g[i]; g.fill(0); }
      state.t++; steps++; loss += got.reduce((a, b) => a + b, 0) / (size * n);
      // Slow at first, then full, then down to a tenth.
      state.rate = top * Math.min(1, state.t / 200) * (0.1 + 0.9 * (0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, done()))));
      live.step(sum, size * n, state);
      if (Date.now() - told < 240000 && done() < 1) continue;
      const s = await whole(live, aside.jobs);
      console.log(`${((Date.now() - t0) / 60000).toFixed(1)} min, ${state.t * size * n} lessons, loss ${(loss / steps).toFixed(3)}, ${s.right} of ${s.of} jobs right`);
      loss = 0; steps = 0; told = Date.now();
      if (s.right > best) { best = s.right; writeFileSync(file, live.toText(`taught by scripts/loop-net.mjs; ${s.right} of ${s.of} jobs kept aside right`)); }
    }
    process.exit(0);
  }
  if (cmd === 'mean') {
    const part = Number(opt('part', 0.5)), [a, b] = args.slice(1, 3).map((f) => LoopNet.fromText(readFileSync(f, 'utf8')));
    if (JSON.stringify([a.shape, a.names]) !== JSON.stringify([b.shape, b.names])) { console.error('these two networks do not have the same shape'); process.exit(1); }
    writeFileSync(file, new LoopNet({ names: a.names, shape: a.shape, w: a.w.map((x, i) => x + (b.w[i] - x) * part) }).toText('between two teachings'));
    process.exit(0);
  }
  const net = saved();
  if (!net) { console.error('the network is not taught yet: bun scripts/loop-net.mjs teach'); process.exit(1); }
  if (cmd === 'measure') {
    const more = 100 * (Number(opt('exam', 1)) - 1), count = Number(opt('jobs', 600)), show = Number(opt('show', 0));
    for (const [name, jobs] of [['known wordings, new documents', loopNetLessons(randomFrom(5 + more), count, pages(true)).jobs], ['new wordings, new documents', loopJobs(98, { seed: 2 + more, held: true }).jobs.filter((j) => j.commands.length)], ['everyday wordings kept out, new documents', loopNetLessons(randomFrom(6 + more), count, pages(true), KEPT).jobs], ['more everyday wordings, written after the first teaching', loopNetLessons(randomFrom(8 + more), count, pages(true), KEPT_LATER).jobs]]) {
      const t0 = Date.now(), s = await whole(net, jobs, show);
      console.log(`${name}: ${s.right} of ${s.of} whole jobs right, ${s.stopped} stopped unsure, ${s.of - s.right - s.stopped} did something else (${((Date.now() - t0) / s.of).toFixed(0)} ms a job)\n  ${s.kinds}`);
    }
    const plain = plainJobs(), off = []; let changed = 0;
    for (const { job, text, want } of plain) {
      const doc = new L.SharedDocument(text), was = doc.text, loop = new L.CommandLoop({ kind: 'run', n: 1 }, job, doc, ownBrain(net));
      while (!loop.end) await loop.step();
      if (doc.text.trim() === want && loop.end === 'done') continue;
      off.push(`${JSON.stringify(job)}: ${loop.did.map((d) => d.code).join(' ')} [${loop.end}]`);
      if (doc.text !== was) changed++;
    }
    console.log(`the shortest everyday jobs: ${plain.length - off.length} of ${plain.length} right, ${changed} changed something else`);
    for (const w of off.slice(0, show)) console.log(`  wrong: ${w}`);
    // Things it cannot do: right is that nothing in the document changes and nothing is said.
    for (const [name, things] of [['kept out', KEPT_CANNOT], ['written after the first teaching', KEPT_CANNOT_LATER]]) {
      const asked = cannotJobs(randomFrom(7 + more), Math.min(count, 300), pages(true), things), wrong = [];
      for (const { job, text } of asked) {
        const doc = new L.SharedDocument(text), was = doc.text, loop = new L.CommandLoop({ kind: 'run', n: 1 }, job, doc, ownBrain(net));
        while (!loop.end) await loop.step();
        if (doc.text !== was || loop.said.length) wrong.push(`${JSON.stringify(job)}: ${loop.did.map((d) => d.code).join(' ')}`);
      }
      console.log(`things it cannot do, ${name}: left alone ${asked.length - wrong.length} of ${asked.length}`);
      for (const w of wrong.slice(0, show)) console.log(`  wrong: ${w}`);
    }
  } else {
    const [name, ...jobs] = args;
    if (!name || !jobs.length) { console.error('usage: loop-net.mjs <file> "job" ["job" ...] | teach | measure'); process.exit(2); }
    const doc = new L.SharedDocument(existsSync(name) ? readFileSync(name, 'utf8') : ''), loops = new L.CommandLoops(), brain = ownBrain(net);
    jobs.forEach((job, i) => loops.add(new L.CommandLoop({ kind: 'run', n: i + 1 }, job, doc, brain)));
    await loops.run({ onStep: (s, loop) => { console.log(`${s.seed}: ${s.ran ? loop.did.at(-1).code : 'no neuron said yes'}${s.ok ? '' : ` (not done: ${s.result})`}`); if (s.ran) writeFileSync(name, doc.text); } });
    for (const l of loops.all) if (l.said.length || l.end !== 'done') console.log(`${l.seed} ended: ${l.end}${l.said.length ? `, said: ${l.said.join(' ')}` : ''}`);
  }
}
