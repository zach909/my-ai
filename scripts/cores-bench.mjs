#!/usr/bin/env bun
/**
 * How many CPU cores the AI really uses while it writes, and how fast it writes.
 *
 *   bun scripts/cores-bench.mjs [--threads N] [--pieces N] [--ram MB] [--cache MB] [--long N] [--attention off]
 *
 * Loads the app's chosen Kimi model (the same one `open-model.mjs chat` uses), reads a fixed question and writes a
 * reply with temperature 0, so two runs with different settings must give the same words. Reports:
 *   cores used   CPU time of every thread of this process / wall time (1.0 = one core busy the whole time)
 *   pieces/s     reply speed
 *   islands      how many islands (experts) were read from disk, from the RAM copy, or already in a slot
 *
 * --long N puts N sentences of earlier chat before the question, like a long conversation: attention reads every
 * earlier piece, so this is where it shows. --attention off runs attention on the main thread only, as before
 * (NEUROCLAW_ATTENTION_THREADS=off). --ram 0 --cache 768 is like a machine that cannot keep the islands in memory.
 */
import path from 'node:path';
import { existsSync } from 'node:fs';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
if (opt('ram') !== undefined) process.env.NEUROCLAW_KIMI_RAM_MB = opt('ram');
if (opt('attention')) process.env.NEUROCLAW_ATTENTION_THREADS = opt('attention');

const isBun = typeof globalThis.Bun !== 'undefined';
const base = isBun ? path.join(ROOT, 'models && skills', 'core', 'open-model') : path.join(ROOT, 'dist', 'models && skills', 'core', 'open-model');
const ext = isBun ? '.ts' : '.js';
if (!existsSync(path.join(base, `kimi-model${ext}`))) { console.error('Build first (node scripts/build-backend.mjs), or run this with bun.'); process.exit(1); }
const load = (name) => import(new URL(`file://${path.join(base, name + ext)}`).href);
process.env.NEUROCLAW_OPEN_MODEL ??= 'kimi-best'; // Asked for by running this; in the app your own network answers unless Kimi is chosen.
const { chosenModel } = await load('open-brain');
const { isModelFolder } = await load('text-weights');
const choice = chosenModel();
if (!choice || isModelFolder(choice.dir)) { console.error('No Kimi model here: get one with `bun scripts/open-model.mjs get`.'); process.exit(1); }
const { KimiLinearModel } = await load('kimi-model');

const threads = opt('threads') ? Number(opt('threads')) : undefined;
const pieces = Number(opt('pieces') ?? 24);
const t0 = Date.now();
const model = new KimiLinearModel(choice.dir, { threads, cacheMB: opt('cache') ? Number(opt('cache')) : undefined });
console.log(`${choice.id}: ${model.threads} threads (${cpus().length} logical cores here), kernel ${model.kernelKind}, loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
console.log(`attention: ${model.attention.threads} threads; RAM copy ${process.env.NEUROCLAW_KIMI_RAM_MB ?? 'auto'} MB`);

const earlier = 'Earlier we talked about trains, rivers, old maps and how bread is made in small towns. '.repeat(Number(opt('long') ?? 0));
const prompt = model.chatIds([{ role: 'user', content: earlier + 'What is the capital of France? Answer in one sentence, then name two famous places there.' }]);
const before = { ...model.islandStats };
const cpu0 = process.cpuUsage();
const w0 = performance.now();
const g = model.generate(prompt, { maxTokens: pieces, temperature: 0 });
const wall = (performance.now() - w0) / 1000;
const cpu = process.cpuUsage(cpu0);
const cpuS = (cpu.user + cpu.system) / 1e6;
const s = model.islandStats;
console.log(`reply: ${JSON.stringify(g.text.trim())}`);
console.log(`prompt ${prompt.length} pieces in ${(g.prefillMs / 1000).toFixed(1)} s, ${g.newTokens} reply pieces at ${(g.newTokens / Math.max(0.001, g.decodeMs / 1000)).toFixed(2)}/s`);
console.log(`wall ${wall.toFixed(1)} s, CPU ${cpuS.toFixed(1)} s -> cores used ${(cpuS / wall).toFixed(2)} of ${model.threads}`);
console.log(`attention: ${JSON.stringify(model.attention.stats)}`);
console.log(`islands: ${s.loads - before.loads} read (${s.fromRam - before.fromRam} from the RAM copy), ${s.hits - before.hits} already in a slot`);
console.log(`peak memory ${(process.resourceUsage().maxRSS / 2 ** 20).toFixed(2)} GB`);
model.close();
