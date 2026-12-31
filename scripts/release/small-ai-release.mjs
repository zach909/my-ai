#!/usr/bin/env node
/**
 * Builds the small Kimi's GitHub release (run by .github/workflows/small-ai-weights.yml).
 *
 *   1. Converts a Kimi (SMALL_AI_MODEL: kimi-linear-48b or moonlight-16b, both
 *      Moonshot AI, MIT) from its published files into this app's text
 *      weights, islands at 8 bits (4 for Kimi Linear) (kimi-convert.ts, byte ranges, nothing
 *      stored whole). `get` shrinks them on the downloading machine.
 *   2. Checks it on real text with this app's own runner (kimi-model.ts): the
 *      score of plain English must be low and a short reply must make sense.
 *      A broken conversion stops here and nothing is published.
 *   3. Packs the text into zipped parts under 2 GB (kimi-get.ts) and uploads each to
 *      a pre-release (not "latest", so the app download buttons are untouched),
 *      deleting each part once it is up to keep the runner's disk small.
 *
 * Needs GITHUB_TOKEN (contents: write) and GITHUB_REPOSITORY. Built dist/ first.
 * Everything here is Node built-ins and this repo's own code.
 */
import path from 'node:path';
import { readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { releases } from './gh-release.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mod = (n) => import(new URL(`file://${path.join(ROOT, 'dist', 'models && skills', 'core', 'open-model', `${n}.js`)}`).href);
const { convertKimi } = await mod('kimi-convert');
const { KimiLinearModel } = await mod('kimi-model');
const { packWeights, releaseTag, RELEASE_FORMAT, RELEASE_FORMATS, SMALL_KIMI_ID, manifestName } = await mod('kimi-get');
const { KIMI_MODELS } = await mod('kimi-convert');
const ID = process.env.SMALL_AI_MODEL || SMALL_KIMI_ID;
if (!KIMI_MODELS[ID]) throw new Error(`unknown model ${ID}`);
const FORMAT = (RELEASE_FORMATS[ID] ?? [RELEASE_FORMAT])[0];
const RELEASE_TAG = releaseTag(ID, FORMAT);

const work = process.env.SMALL_AI_WORK || path.join(ROOT, '.small-ai');
const out = path.join(work, ID);
const partsDir = path.join(work, 'parts');
const dryRun = process.argv.includes('--dry-run');
const t0 = Date.now();
const log = (s) => console.log(`[${((Date.now() - t0) / 60000).toFixed(1)} min] ${s}`);

// 1. convert
const r = await convertKimi({ out, experts: FORMAT, model: ID, log });
if (!r.done) throw new Error('conversion did not finish');
log(`converted: ${r.tensorsWritten} tensors, ${(r.bytesFetched / 1e9).toFixed(1)} GB read`);

// 2. check on real text
const model = new KimiLinearModel(out, { cacheMB: 2048 });
const text = 'The capital of France is Paris. Water boils at one hundred degrees Celsius at sea level. The quick brown fox jumps over the lazy dog.';
const s = model.score(text);
log(`score of plain English: ${s.nll.toFixed(3)} nats per piece over ${s.pieces} pieces (islands read ${model.islandStats.loads}, reused ${model.islandStats.hits})`);
const g = model.generate(model.chatIds([{ role: 'user', content: 'What is the capital of France? Answer in one sentence.' }]), { maxTokens: 24, temperature: 0 });
log(`reply: ${JSON.stringify(g.text)} (${g.newTokens} pieces, ${(g.newTokens / Math.max(0.001, g.decodeMs / 1000)).toFixed(2)}/s on this runner)`);
model.close();
writeFileSync(path.join(out, 'CHECK.txt'), `score ${s.nll.toFixed(4)} nats per piece on: ${text}\nreply to "What is the capital of France?": ${g.text}\n`);
if (!(s.nll < 4)) throw new Error(`score ${s.nll} is too high: the conversion or the runner is wrong, not publishing`);
if (!/paris/i.test(g.text)) throw new Error('the reply does not say Paris: not publishing');
if (dryRun) { log('dry run: not publishing'); process.exit(0); }

// 3. publish
const gh = releases({ log });
const rel = await gh.ensure(RELEASE_TAG, {
  name: `The AI: ${KIMI_MODELS[ID].title} (${FORMAT} islands, text weights, zipped parts)`,
  body: [
    `Weights for \`node scripts/open-model.mjs get${ID === SMALL_KIMI_ID ? '' : ' --model ' + ID}\`, which downloads and unpacks these parts by itself.`,
    '',
    `${KIMI_MODELS[ID].title}, licence ${KIMI_MODELS[ID].licence}.`,
    `Converted to NeuroClaw text weights by this repo\'s own code: islands (experts) as ${FORMAT}, everything else at 8 bits. \`get\` shrinks the islands to what each machine holds while it downloads.`,
    '',
    `Check on the converted weights: ${readFileSync(path.join(out, 'CHECK.txt'), 'utf8')}`,
  ].join('\n'),
});
log(`release ${rel.html_url}`);
const existing = await gh.assets(rel);
mkdirSync(partsDir, { recursive: true });
await packWeights(out, partsDir, {
  id: ID,
  format: FORMAT,
  deleteSources: true,
  onPart: async (file, info) => { await gh.upload(rel, file, info.name, existing); rmSync(file); },
});
await gh.upload(rel, path.join(partsDir, manifestName(ID, FORMAT)), manifestName(ID, FORMAT), existing);
log('published');
