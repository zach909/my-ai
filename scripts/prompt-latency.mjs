#!/usr/bin/env node
/**
 * prompt-latency.mjs -- one short prompt through Kimi on the zip loop, timed end to end, so "it ran all night"
 * becomes numbers: how long the weights take to load, how long until the first word, how fast the rest comes,
 * and where the time went (islands read from disk, from the RAM tier, matmuls, the rest).
 *
 *   node scripts/prompt-latency.mjs [--prompt "What is the capital of France?"] [--max-bytes 120]
 *                                   [--timeout 600] [--threads N] [--dir <model folder>] [--json out.json]
 *
 * Runs on Bun (the .ts sources) or Node (after node scripts/build-backend.mjs). It never downloads anything: with no
 * model folder it says so and stops. It always ends: --timeout (seconds, default 600) cuts the reply off and the
 * report says so. This repo's own code only.
 */
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isBun = typeof globalThis.Bun !== 'undefined';
const base = isBun ? path.join(ROOT, 'models && skills', 'core', 'open-model') : path.join(ROOT, 'dist', 'models && skills', 'core', 'open-model');
const load = (name) => import(new URL(`file://${path.join(base, name + (isBun ? '.ts' : '.js'))}`).href);
const argv = process.argv.slice(2);
const arg = (name, d) => { const i = argv.indexOf(name); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d; };

const prompt = arg('--prompt', 'What is the capital of France?');
const maxBytes = Number(arg('--max-bytes', 120));
const timeoutS = Number(arg('--timeout', 600));
const threads = arg('--threads') ? Number(arg('--threads')) : undefined;
const { modelsRoot } = await load('open-brain');
const dir = path.resolve(arg('--dir', path.join(modelsRoot(), 'moonlight-16b')));
if (!existsSync(path.join(dir, 'CONVERTED.txt'))) { console.error(`no model in ${dir} (get it first: bun scripts/open-model.mjs get)`); process.exit(2); }

const T0 = performance.now();
const at = () => ((performance.now() - T0) / 1000).toFixed(1).padStart(6) + 's';
const say = (s) => process.stderr.write(`[${at()}] ${s}\n`);
const { KimiLinearModel } = await load('kimi-model');
const zt = await load('zip-translator');

say(`loading ${path.basename(dir)}`);
const tLoad = performance.now();
const kimi = new KimiLinearModel(dir, { threads });
const loadMs = performance.now() - tLoad;
say(`loaded in ${(loadMs / 1000).toFixed(1)} s (${kimi.kernelKind}, ${kimi.threads} threads)`);
const zip = zt.openZipKimi(kimi, dir);

const deadline = Date.now() + timeoutS * 1000;
let firstMs = null, pieces = 0, lastNote = performance.now();
const tReply = performance.now();
const out = zip.reply(zt.chatBytes([{ role: 'user', content: prompt }]), {
  maxBytes,
  stop: [zt.CHAT_END],
  shouldStop: () => Date.now() > deadline,
  onBytes: (b) => {
    if (firstMs === null) { firstMs = performance.now() - tReply; say(`first word after ${(firstMs / 1000).toFixed(1)} s`); }
    pieces++;
    process.stdout.write(Buffer.from(b).toString('utf8'));
    if (performance.now() - lastNote > 10_000) { lastNote = performance.now(); say(`${pieces} pieces so far`); }
  },
});
const totalMs = performance.now() - tReply;
process.stdout.write('\n');
const timedOut = Date.now() > deadline;
const prof = kimi.profile ? kimi.profile() : null;
const report = {
  model: path.basename(dir), prompt, maxBytes, kernel: kimi.kernelKind, threads: kimi.threads,
  loadMs: Math.round(loadMs), firstWordMs: firstMs === null ? null : Math.round(firstMs), replyMs: Math.round(totalMs),
  endToEndMs: Math.round(loadMs + totalMs), pieces, bytes: out.length, timedOut,
  piecesPerSecAfterFirst: firstMs !== null && pieces > 1 ? +((pieces - 1) / ((totalMs - firstMs) / 1000)).toFixed(3) : null,
  islands: { ...kimi.islandStats }, profile: prof,
};
console.log(JSON.stringify(report, null, 2));
const jsonOut = arg('--json');
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(report, null, 2) + '\n');
kimi.close();
process.exit(timedOut ? 3 : 0);
