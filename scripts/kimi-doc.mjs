#!/usr/bin/env bun
/**
 * Kimi writes a document you can open: a plain text file, with a cursor Kimi
 * moves with commands (@goto, @find, @write, @replace, @delete, @done) that
 * Bun carries out (kimi-document.ts). The file is saved after every step.
 *
 *   bun scripts/kimi-doc.mjs <file> "what to write"
 *   bun scripts/kimi-doc.mjs notes.md "a short plan for the garden, then fix any line that repeats"
 *
 * The file can already hold text: Kimi reads it and changes it.
 * Runs on Bun (or Node after node scripts/build-backend.mjs). This repo's own code only.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startThinking } from './think-icon.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isBun = typeof globalThis.Bun !== 'undefined';
const base = isBun ? path.join(ROOT, 'models && skills', 'core', 'open-model') : path.join(ROOT, 'dist', 'models && skills', 'core', 'open-model');
const load = (name) => import(new URL(`file://${path.join(base, name + (isBun ? '.ts' : '.js'))}`).href);
const [file, ...taskWords] = process.argv.slice(2);
const task = taskWords.join(' ').trim();
if (!file || !task) { console.error('usage: bun scripts/kimi-doc.mjs <file> "what to write"'); process.exit(2); }

const say = (s) => console.log(`  ${s}`);
await startThinking('kimi-doc');
const { modelsRoot } = await load('open-brain');
const { getSmallKimi } = await load('kimi-get');
const { KimiLinearModel } = await load('kimi-model');
const { writeDocument } = await load('kimi-document');
const zt = await load('zip-translator');

const ID = 'moonlight-16b';
const dir = path.join(modelsRoot(), ID);
if (!existsSync(path.join(dir, 'CONVERTED.txt'))) {
  say('getting Moonlight 16B (Moonshot AI, MIT) the first time; this takes a while');
  await getSmallKimi({ model: ID, out: dir, log: say });
}
const kimi = new KimiLinearModel(dir, {});
const zip = zt.openZipKimi(kimi, dir);
// It always ends: each step's reply stops at Kimi's end of turn, 1600 bytes or the time left, and no step starts
// after NEUROCLAW_DOC_TIMEOUT_MS (default 20 minutes; 0 = none). Before this one run could take all night.
const envNum = (name, d) => { const v = process.env[name]; const n = Number(v); return v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? n : d; };
const totalMs = envNum('NEUROCLAW_DOC_TIMEOUT_MS', 20 * 60_000);
const t0 = Date.now();
const deadline = totalMs > 0 ? t0 + totalMs : Infinity;
const secs = () => `${((Date.now() - t0) / 1000).toFixed(0)} s`;
const writer = {
  reply: (system, user) => {
    const ts = Date.now();
    let first = null, n = 0, lastNote = ts;
    const b = zip.reply(zt.chatBytes([{ role: 'system', content: system }, { role: 'user', content: user }]), {
      maxBytes: 1600,
      stop: [zt.CHAT_END],
      shouldStop: () => Date.now() > deadline,
      onBytes: (x) => {
        n += x.length;
        if (first === null) { first = Date.now() - ts; say(`first word after ${(first / 1000).toFixed(1)} s`); }
        if (Date.now() - lastNote > 15_000) { lastNote = Date.now(); say(`${n} bytes written (${secs()} in all)`); }
      },
    });
    return Buffer.from(b).toString('utf8');
  },
};
const out = path.resolve(file);
const r = writeDocument(writer, out, task, {
  deadline,
  maxSteps: Number(process.env.NEUROCLAW_DOC_STEPS) || 8,
  onStep: (step, rep, doc) => say(`step ${step}: ${rep.applied.length} done${rep.errors.length ? `, ${rep.errors.length} refused (${rep.errors.join('; ')})` : ''}; ${doc.lines.length} lines, cursor at ${doc.cursor + 1}`),
});
say(`${r.done ? 'finished' : r.timedOut || Date.now() > deadline ? 'stopped at the time limit (NEUROCLAW_DOC_TIMEOUT_MS)' : 'stopped'} after ${r.steps} step(s) in ${secs()}. Open it: ${out}`);
kimi.close();
