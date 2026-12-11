#!/usr/bin/env node
/**
 * Teaches the zip-loop translators for Moonlight (zip-translator.ts) on a
 * GitHub runner (.github/workflows/zip-translator.yml), and measures what
 * they keep of what Kimi knows.
 *
 *   1. Converts Moonlight 16B (Moonshot AI, MIT) into text weights (kimi-convert.ts).
 *   2. Teaches the segmenter, encoder and speller, with Kimi's piece table as
 *      the teacher only. Text: this repo's own docs, plain and in Kimi's chat format.
 *   3. Scores held-out text two ways (Kimi's pieces, and bytes through the
 *      translators) in nats per byte, and asks the Paris question both ways.
 *   4. Uploads the translators (text weights) and the report to the
 *      pre-release ai-moonlight-16b-zip.
 *
 * Needs GITHUB_TOKEN and GITHUB_REPOSITORY to upload; built dist/ first.
 * Node built-ins and this repo's own code only.
 */
import path from 'node:path';
import { readFileSync, readdirSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { releases } from './gh-release.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mod = (n) => import(new URL(`file://${path.join(ROOT, 'dist', 'models && skills', 'core', 'open-model', `${n}.js`)}`).href);
const { convertKimi } = await mod('kimi-convert');
const { KimiLinearModel } = await mod('kimi-model');
const { RankTable } = await mod('kimi-tokenizer');
const zt = await mod('zip-translator');
const { GENERAL_TEXT } = await mod('net-skills');

const ID = 'moonlight-16b';
const work = process.env.SMALL_AI_WORK || path.join(ROOT, '.small-ai');
const out = path.join(work, ID);
const t0 = Date.now();
const log = (s) => console.log(`[${((Date.now() - t0) / 60000).toFixed(1)} min] ${s}`);
const minutes = Number(process.env.ZIP_PHASE_MINUTES || 70);

// 1. Moonlight
if (!existsSync(path.join(out, 'CONVERTED.txt'))) {
  const r = await convertKimi({ out, experts: 'q4', model: ID, log });
  if (!r.done) throw new Error('conversion did not finish');
}
const model = new KimiLinearModel(out, { cacheMB: 2048 });
const table = RankTable.fromFolder(out);

// the piece table as a teacher: markers (chat format) are their own pieces
const markers = [...table.markers.keys()].sort((a, b) => b.length - a.length);
const markerRe = new RegExp(`(${markers.map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`);
const teacher = {
  ids: (text) => text.split(markerRe).flatMap((part, i) => (i % 2 ? [table.idOf(part)] : part ? table.encode(part) : [])),
  bytesOf: (id) => new Uint8Array(table.decodeBytes([id])),
};
const chat = (user, assistant) => `<|im_system|>system<|im_middle|>You are a helpful assistant<|im_end|><|im_user|>user<|im_middle|>${user}<|im_end|><|im_assistant|>assistant<|im_middle|>${assistant ?? ''}${assistant === undefined ? '' : '<|im_end|>'}`;

// text: the repo's own docs, cut into paragraphs; every fifth one goes in chat form
const paras = [];
for (const f of readdirSync(path.join(ROOT, 'docs')).filter((f) => f.endsWith('.md')).sort()) {
  for (const p of readFileSync(path.join(ROOT, 'docs', f), 'utf8').split(/\n\s*\n/)) {
    const t = p.replace(/\s+/g, ' ').trim();
    if (t.length >= 80 && t.length <= 1200 && !/```|\|---/.test(t)) paras.push(t);
  }
}
const texts = paras.map((p, i) => (i % 5 === 4 && i > 0 ? chat(paras[i - 1].slice(0, 200), p) : p));
// held out short: every scored piece is a full Kimi step on a 4-core runner
const heldOut = [...GENERAL_TEXT, ...texts.filter((_, i) => i % 23 === 0).slice(0, 4).map((x) => x.slice(0, 400))];
const train = texts.filter((_, i) => i % 23 !== 0);
log(`${train.length} training texts, ${heldOut.length} held out`);

// The translator with a memory (Zach's choice, Dec 11): check on the real Moonlight that it keeps all of Kimi.
if (process.env.ZIP_MEMORY_ONLY) {
  const mem = new zt.MemoryZipKimi(model);
  const q = 'What is the capital of France? Answer in one sentence.';
  const g = model.generate(teacher.ids(chat(q)), { maxTokens: 24, temperature: 0 });
  const mr = Buffer.from(mem.reply(chat(q), { maxBytes: 160 })).toString('utf8');
  let pn = 0, pb = 0, mn = 0, mb = 0;
  for (const text of heldOut) {
    const ids = teacher.ids(text), s = model.score(ids);
    pn += s.nll * (ids.length - 1);
    for (let i = 1; i < ids.length; i++) pb += teacher.bytesOf(ids[i]).length;
    const m = mem.score(text);
    mn += m.natsPerByte * m.bytes; mb += m.bytes;
  }
  const lines = [
    `Moonlight 16B on the zip loop through the translator with a memory, checked ${new Date().toISOString()}`,
    `held-out text: ${(pn / pb).toFixed(4)} nats per byte with Kimi's pieces, ${(mn / mb).toFixed(4)} through the translator with a memory`,
    `"${q}" with pieces: ${g.text}`,
    `"${q}" through the zip loop: ${mr}`,
  ];
  console.log(lines.join('\n'));
  model.close();
  process.exit(Math.abs(pn / pb - mn / mb) < 1e-9 * (pn / pb) && mr.startsWith(g.text.slice(0, 20)) ? 0 : 1);
}

// 2. teach
const t = zt.trainTranslators(model, teacher, {
  texts: train,
  textPasses: 3,
  tablePasses: 3,
  statePasses: 4,
  stateTexts: 400,
  phaseMinutes: minutes,
  log,
  skip: (id) => !table.decodeBytes([id]).length,
});
zt.saveTranslators(out, t, `${new Date().toISOString()}\n${t.report.join('\n')}\n`);
await upload(); // up before measuring, so a run that runs out of time still keeps them

// 3. what is kept: the Paris question first (short), then held-out text
const q = 'What is the capital of France? Answer in one sentence.';
const g = model.generate(teacher.ids(chat(q)), { maxTokens: 24, temperature: 0 });
const zk = new zt.ZipKimi(model, t);
const zr = Buffer.from(zk.reply(chat(q), { maxBytes: 160, stop: [new TextEncoder().encode('<|im_end|>')] })).toString('utf8');
log(`Paris with pieces: ${JSON.stringify(g.text)}`);
log(`Paris through the zip loop: ${JSON.stringify(zr)}`);
const cmp = zt.compareWithPieces(model, teacher, t, heldOut);
log(`held-out text: ${cmp.pieces.toFixed(3)} nats per byte with Kimi's pieces, ${cmp.zip.toFixed(3)} through the zip-loop translators`);
log(`islands: ${JSON.stringify(model.islandStats)}`);
const report = [
  `Moonlight 16B on the zip loop (bytes in, bytes out), translators taught on ${new Date().toISOString()}`,
  ...t.report,
  `held-out text: ${cmp.pieces.toFixed(4)} nats per byte with Kimi's pieces, ${cmp.zip.toFixed(4)} through the translators (lower is better)`,
  `"${q}" with pieces: ${g.text}`,
  `"${q}" through the zip loop: ${zr}`,
].join('\n') + '\n';
writeFileSync(path.join(zt.translatorDir(out), 'REPORT.txt'), report);
console.log(report);
model.close();
await upload();

// 4. upload (whatever is in the translator folder)
async function upload() {
if (process.argv.includes('--dry-run') || !process.env.GITHUB_TOKEN) return;
const gh = releases({ log });
const rel = await gh.ensure('ai-moonlight-16b-zip', {
  name: 'Moonlight 16B on the zip loop: translators (text weights)',
  body: 'Byte translators for Moonlight 16B (zip-translator.ts): the zip loop sends bytes in and gets bytes out, with no piece table. See REPORT.txt for what they keep of what Kimi knows.',
});
const existing = await gh.assets(rel);
const tmp = path.join(work, 'zip-upload');
mkdirSync(tmp, { recursive: true });
for (const f of readdirSync(zt.translatorDir(out))) {
  const gz = path.join(tmp, `${f}.gz`);
  writeFileSync(gz, gzipSync(readFileSync(path.join(zt.translatorDir(out), f))));
  await gh.upload(rel, gz, `${f}.gz`, existing);
}
log('uploaded');
}
