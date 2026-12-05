#!/usr/bin/env bun
/**
 * The open model from the command line. Runs on Bun straight from the
 * TypeScript sources, or on Node from the built dist/ copy.
 *
 *   bun scripts/open-model.mjs status
 *   bun scripts/open-model.mjs fetch [qwen3-0.6b|qwen3-1.7b]   download + convert to text weights
 *   bun scripts/open-model.mjs convert <file.gguf> <id>       convert a model file you already have
 *   bun scripts/open-model.mjs chat "your message"            one reply, with timings
 *   bun scripts/open-model.mjs bench                          speed and a sanity score
 *
 * The weights live in ~/.neuroclaw/open-models/<id>/ (CORONA_DATA_DIR moves
 * it). Choose a model for the app with NEUROCLAW_OPEN_MODEL=<id>.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isBun = typeof globalThis.Bun !== 'undefined';
const src = path.join(ROOT, 'models && skills', 'core', 'open-model');
const dist = path.join(ROOT, 'dist', 'models && skills', 'core', 'open-model');
const base = isBun ? src : dist;
const ext = isBun ? '.ts' : '.js';
if (!existsSync(path.join(base, `open-brain${ext}`))) {
  console.error(isBun ? `missing ${base}` : 'Build first (node scripts/build-backend.mjs), or run this with bun.');
  process.exit(1);
}
const load = (name) => import(new URL(`file://${path.join(base, name + ext)}`).href);
const { OpenBrain, CATALOG, chosenModel, modelsRoot } = await load('open-brain');

const [cmd = 'status', ...args] = process.argv.slice(2);
const log = (s) => console.log(`  ${s}`);

if (cmd === 'status') {
  const choice = chosenModel();
  console.log(`models folder: ${modelsRoot()}`);
  console.log(`chosen: ${choice ? `${choice.id} (${choice.dir})` : 'off'}`);
  for (const e of CATALOG) console.log(`  ${e.id.padEnd(12)} ${e.title}, ${e.licence}. ${e.about}`);
  console.log(`state: ${JSON.stringify(new OpenBrain(choice).getStatus())}`);
} else if (cmd === 'fetch') {
  if (args[0]) process.env.NEUROCLAW_OPEN_MODEL = args[0];
  const brain = new OpenBrain(chosenModel());
  const ok = await brain.prepare({ allowDownload: true, log });
  await brain.close();
  process.exit(ok ? 0 : 1);
} else if (cmd === 'convert') {
  const [file, id] = args;
  if (!file || !id) { console.error('usage: convert <file.gguf> <id>'); process.exit(2); }
  const { convertGgufToText } = await load('text-weights');
  const dir = path.join(modelsRoot(), id);
  convertGgufToText(path.resolve(file), dir, `converted from ${path.basename(file)} on ${new Date().toISOString()}`, log);
  console.log(`wrote ${dir}. Use it with NEUROCLAW_OPEN_MODEL=${id}`);
} else if (cmd === 'chat' || cmd === 'bench') {
  const brain = new OpenBrain(chosenModel());
  if (!(await brain.prepare({ allowDownload: false, log }))) { console.error(brain.getStatus().detail); process.exit(1); }
  const messages = cmd === 'chat'
    ? [args.join(' ') || 'Hello! Who are you?']
    : ['What is the capital of France?', 'Write a haiku about a computer that dreams.', 'Explain in two sentences why the sky is blue.'];
  for (const m of messages) {
    console.log(`\n> ${m}`);
    const r = await brain.chat([
      { role: 'system', content: 'You are NeuroClaw, a personal AI that runs locally on its owner\'s own computer. You are helpful, direct and honest.' },
      { role: 'user', content: m },
    ], { maxTokens: 300, onText: (t) => process.stdout.write(t) });
    const tps = r.newTokens / Math.max(0.001, r.decodeMs / 1000);
    console.log(`\n  [${r.promptTokens} prompt pieces in ${r.prefillMs} ms, ${r.newTokens} reply pieces at ${tps.toFixed(1)}/s]`);
  }
  console.log(`  ${JSON.stringify(brain.getStatus().info)}`);
  await brain.close();
} else {
  console.error(`unknown command ${cmd}`);
  process.exit(2);
}
