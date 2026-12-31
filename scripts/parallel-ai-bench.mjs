#!/usr/bin/env node
/**
 * How much faster several AIs write when they share the one model (batch-decode.ts).
 *
 *   bun scripts/parallel-ai-bench.mjs [--ais 1,2,4,8] [--pieces 24] [--model <folder>]
 *
 * For each count N: N AIs, each with its own question, first one after another
 * (generate, the way every AI waited for the one before it), then together
 * (generateMany, every step shared). Prints the time, pieces a second over all
 * AIs, and whether each AI wrote exactly the same either way (it should: same
 * numbers, same seed). Uses the model NeuroClaw would load (chosenModel), or --model.
 */
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isBun = typeof globalThis.Bun !== 'undefined';
const base = path.join(ROOT, ...(isBun ? [] : ['dist']), 'models && skills', 'core', 'open-model');
const ext = isBun ? '.ts' : '.js';
if (!existsSync(path.join(base, `model${ext}`))) {
  console.error(isBun ? `missing ${base}` : 'Build first (node scripts/build-backend.mjs), or run this with bun.');
  process.exit(1);
}
const load = (name) => import(new URL(`file://${path.join(base, name + ext)}`).href);
const { OpenModel } = await load('model');
const { KimiLinearModel } = await load('kimi-model');
const { isModelFolder } = await load('text-weights');
const { chatIds } = await load('chat-format');
process.env.NEUROCLAW_OPEN_MODEL ??= 'kimi-best'; // Asked for by running this; in the app your own network answers unless Kimi is chosen.
const { chosenModel } = await load('open-brain');

const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : dflt; };
const counts = String(arg('ais', '1,2,4,8')).split(',').map(Number).filter((n) => n > 0);
const pieces = Number(arg('pieces', 24));
const dir = arg('model', null) ?? chosenModel()?.dir;
if (!dir || !existsSync(dir)) { console.error(`no model folder (${dir}); get one with: bun scripts/open-model.mjs get`); process.exit(1); }

const threads = Number(process.env.NEUROCLAW_OPEN_MODEL_THREADS) || undefined;
const t0 = Date.now();
const model = isModelFolder(dir) ? new OpenModel(dir, { threads, maxContext: 1024 }) : new KimiLinearModel(dir, { threads, maxContext: 1024 });
console.log(`model ${model.config.name ?? path.basename(dir)}: ${model.kernelKind}, ${model.threads} threads, loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

const questions = [
  'What is the capital of France?', 'Write one sentence about the sea.', 'Name three colours.', 'How many legs does a spider have?',
  'Say hello in Spanish.', 'What is 12 times 12?', 'Give me a word that rhymes with cat.', 'What do bees make?',
];
const promptOf = (q) => (model.chatIds ? model.chatIds([{ role: 'user', content: q }]) : chatIds(model.pieces, [{ role: 'user', content: q }]));
// every AI writes exactly `pieces` pieces (no end marker), so both ways do the same work
const opts = (i) => ({ maxTokens: pieces, temperature: 0.7, seed: 100 + i });
const noEnd = (o) => ({ ...o, shouldStop: undefined });
const eos = model.config.eosIds.slice();
model.config.eosIds.length = 0; // count work, not answers: nobody stops early

// warm up (islands read once, threads started)
model.generate(promptOf(questions[0]), { maxTokens: 4, temperature: 0 });

const rows = [];
for (const n of counts) {
  const prompts = Array.from({ length: n }, (_, i) => promptOf(questions[i % questions.length]));
  let s = Date.now();
  const alone = prompts.map((p, i) => { model.resetCache(); return model.generate(p, noEnd(opts(i))); });
  const aloneMs = Date.now() - s;
  s = Date.now();
  const together = model.generateMany(prompts, prompts.map((_, i) => noEnd(opts(i))));
  const togetherMs = Date.now() - s;
  const same = together.every((r, i) => r.text === alone[i].text);
  const made = together.reduce((a, r) => a + r.newTokens, 0);
  const decodeAlone = alone.reduce((a, r) => a + r.decodeMs, 0);
  const decodeTogether = Math.max(...together.map((r) => r.decodeMs));
  rows.push({ n, aloneMs, togetherMs, made, decodeAlone, decodeTogether, same });
  console.log(
    `${n} AI${n > 1 ? 's' : ' '}: one after another ${(aloneMs / 1000).toFixed(1)} s (${(made / (decodeAlone / 1000)).toFixed(2)} pieces/s writing), ` +
    `together ${(togetherMs / 1000).toFixed(1)} s (${(made / (decodeTogether / 1000)).toFixed(2)} pieces/s writing), ` +
    `${(aloneMs / togetherMs).toFixed(2)}x overall; same words: ${same ? 'yes' : 'NO'}`,
  );
}
model.config.eosIds.push(...eos);
model.close?.();
