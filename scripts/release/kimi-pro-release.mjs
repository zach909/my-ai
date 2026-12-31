#!/usr/bin/env node
/**
 * Puts Kimi K3.1 Pro (Moonshot AI; its licence allows copies with the notice
 * kept, see SOURCE.txt) on this repo's GitHub releases, one published file
 * at a time (run by .github/workflows/kimi-pro-weights.yml):
 *
 *   node scripts/release/kimi-pro-release.mjs shard <n>   (n = 1..96)
 *     reads file n of Moonshot's 96 by byte range, writes it as text weights
 *     with the experts kept bit for bit (Kimi's own 4-bit, "mx4"), zips and
 *     cuts it into parts under 2 GB, uploads each part and deletes it, then
 *     uploads that file's part list. A file already done is skipped.
 *   node scripts/release/kimi-pro-release.mjs finish
 *     adds Kimi's config and piece table, and writes the one list `get` reads.
 *
 * One release holds at most 1000 files, so the parts are spread over
 * releases of 32 published files each: ai-kimi-k3.1-pro-mx4 (files 1-32,
 * and the list), ai-kimi-k3.1-pro-mx4-2 (33-64), ai-kimi-k3.1-pro-mx4-3 (65-96).
 * `get` shrinks the experts to what each machine holds while it downloads.
 */
import path from 'node:path';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { releases } from './gh-release.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mod = (n) => import(new URL(`file://${path.join(ROOT, 'dist', 'models && skills', 'core', 'open-model', `${n}.js`)}`).href);
const { convertKimi, KIMI_MODELS } = await mod('kimi-convert');
const { packWeights, releaseTag, manifestName, parseManifest } = await mod('kimi-get');
const { httpSource } = await mod('safetensors');

const ID = 'kimi-k3.1-pro', FORMAT = 'mx4', PER_RELEASE = 32;
const info = KIMI_MODELS[ID];
const work = process.env.KIMI_WORK || path.join(ROOT, '.kimi-pro');
const t0 = Date.now();
const log = (s) => console.log(`[${((Date.now() - t0) / 60000).toFixed(1)} min] ${s}`);
const gh = releases({ log });
const tagFor = (n) => { const g = Math.ceil(n / PER_RELEASE); return g === 1 ? releaseTag(ID, FORMAT) : `${releaseTag(ID, FORMAT)}-${g}`; };
const shardList = (n) => `${ID}-${FORMAT}.s${String(n).padStart(2, '0')}.list.txt`;
const releaseNote = (g) => [
  `Kimi K3.1 Pro by Moonshot AI, as NeuroClaw text weights: experts kept bit for bit (Kimi's own 4-bit), everything else 8-bit; zipped parts under 2 GB.`,
  `Part ${g} of 3. Get it with \`node scripts/open-model.mjs get --model kimi-k3.1-pro\`, which shrinks the experts to fit the machine while downloading.`,
  '', `Licence: ${info.licence}. Moonshot AI's licence text and notice are in LICENSE.txt inside the weights.`,
].join('\n');

const [mode, arg] = process.argv.slice(2);
const index = JSON.parse(await httpSource(`${info.source}model.safetensors.index.json`).text());
const files = [...new Set(Object.values(index.weight_map))].sort();

if (mode === 'shard') {
  const n = Number(arg);
  if (!(n >= 1 && n <= files.length)) throw new Error(`shard must be 1..${files.length}`);
  const tag = tagFor(n);
  const rel = await gh.ensure(tag, { name: `Kimi K3.1 Pro weights (${Math.ceil(n / PER_RELEASE)} of 3)`, body: releaseNote(Math.ceil(n / PER_RELEASE)) });
  const existing = await gh.assets(rel);
  if (existing.some((a) => a.name === shardList(n))) { log(`file ${n} is already up`); process.exit(0); }
  const out = path.join(work, `s${n}`), parts = path.join(work, `p${n}`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(parts, { recursive: true });
  const r = await convertKimi({ out, model: ID, experts: FORMAT, shards: [files[n - 1]], log });
  log(`${files[n - 1]}: ${r.tensorsWritten} tensors, ${(r.bytesFetched / 1e9).toFixed(1)} GB read`);
  const list = await packWeights(out, parts, {
    id: ID, format: FORMAT, tag: `.s${String(n).padStart(2, '0')}`, where: `${tag}/`, skipManifest: true, deleteSources: true,
    only: (f) => f.startsWith('weights/') || f.startsWith('islands/'),
    onPart: async (file, p) => { log(`${p.name}: ${(p.unzipped / 1e9).toFixed(2)} GB of text zipped to ${(p.bytes / 1e9).toFixed(2)} GB`); await gh.upload(rel, file, p.name, existing); rmSync(file); },
  });
  writeFileSync(path.join(parts, shardList(n)), list);
  await gh.upload(rel, path.join(parts, shardList(n)), shardList(n), existing);
  rmSync(out, { recursive: true, force: true });
  log(`file ${n} done`);
} else if (mode === 'finish') {
  // Every file's part list, in order; then one last part with Kimi's own text files and CONVERTED.txt.
  const lines = [];
  let zipped = 0, text = 0;
  for (let n = 1; n <= files.length; n++) {
    const rel = await gh.ensure(tagFor(n), { name: `Kimi K3.1 Pro weights (${Math.ceil(n / PER_RELEASE)} of 3)`, body: releaseNote(Math.ceil(n / PER_RELEASE)) });
    const asset = (await gh.assets(rel)).find((a) => a.name === shardList(n));
    if (!asset) throw new Error(`file ${n} is not up yet`);
    const parts = parseManifest((await gh.download(asset)).toString('utf8'));
    for (const p of parts) { zipped += p.bytes; text += p.unzipped ?? p.bytes; }
    lines.push(...(await gh.download(asset)).toString('utf8').split('\n').filter((l) => l.startsWith('part ')));
  }
  const out = path.join(work, 'top'), parts = path.join(work, 'ptop');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(parts, { recursive: true });
  await convertKimi({ out, model: ID, experts: FORMAT, shards: [], log });
  writeFileSync(path.join(out, 'LICENSE.txt'), await httpSource(`${info.source}LICENSE`).text());
  writeFileSync(path.join(out, 'CONVERTED.txt'), `${new Date().toISOString()}\nexperts ${FORMAT}\n`);
  rmSync(path.join(out, 'weights'), { recursive: true, force: true });
  const tag = tagFor(1);
  const rel = await gh.ensure(tag, { name: 'Kimi K3.1 Pro weights (1 of 3)', body: releaseNote(1) });
  const existing = await gh.assets(rel);
  const top = await packWeights(out, parts, {
    id: ID, format: FORMAT, tag: '.top', where: `${tag}/`, skipManifest: true,
    onPart: async (file, p) => { await gh.upload(rel, file, p.name, existing); rmSync(file); },
  });
  const all = [`neuroclaw-weights-release 1`, `model ${ID}`, `format ${FORMAT}`, ...lines, ...top.split('\n').filter((l) => l.startsWith('part '))].join('\n') + '\n';
  writeFileSync(path.join(parts, manifestName(ID, FORMAT)), all);
  await gh.upload(rel, path.join(parts, manifestName(ID, FORMAT)), manifestName(ID, FORMAT), existing);
  log(`published: ${lines.length} parts, ${(text / 1e12).toFixed(2)} TB of text zipped to ${(zipped / 1e12).toFixed(2)} TB`);
} else {
  console.error('usage: kimi-pro-release.mjs shard <n> | finish');
  process.exit(2);
}
