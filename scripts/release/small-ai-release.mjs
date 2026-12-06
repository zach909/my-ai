#!/usr/bin/env node
/**
 * Builds the small Kimi's GitHub release (run by .github/workflows/small-ai-weights.yml).
 *
 *   1. Converts Moonlight 16B-A3B Instruct (Moonshot AI, MIT licence) from its
 *      published files into this app's text weights, islands at 4 bits
 *      (kimi-convert.ts, byte ranges, nothing stored whole).
 *   2. Checks it on real text with this app's own runner (kimi-model.ts): the
 *      score of plain English must be low and a short reply must make sense.
 *      A broken conversion stops here and nothing is published.
 *   3. Packs the text into parts under 2 GB (kimi-get.ts) and uploads each to
 *      a pre-release (not "latest", so the app download buttons are untouched),
 *      deleting each part once it is up to keep the runner's disk small.
 *
 * Needs GITHUB_TOKEN (contents: write) and GITHUB_REPOSITORY. Built dist/ first.
 * Everything here is Node built-ins and this repo's own code.
 */
import path from 'node:path';
import { readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mod = (n) => import(new URL(`file://${path.join(ROOT, 'dist', 'models && skills', 'core', 'open-model', `${n}.js`)}`).href);
const { convertKimi } = await mod('kimi-convert');
const { KimiLinearModel } = await mod('kimi-model');
const { packWeights, RELEASE_TAG, RELEASE_FORMAT, SMALL_KIMI_ID, manifestName } = await mod('kimi-get');

const work = process.env.SMALL_AI_WORK || path.join(ROOT, '.small-ai');
const out = path.join(work, SMALL_KIMI_ID);
const partsDir = path.join(work, 'parts');
const repo = process.env.GITHUB_REPOSITORY;
const token = process.env.GITHUB_TOKEN;
const dryRun = process.argv.includes('--dry-run');
const t0 = Date.now();
const log = (s) => console.log(`[${((Date.now() - t0) / 60000).toFixed(1)} min] ${s}`);

// 1. convert
const r = await convertKimi({ out, model: SMALL_KIMI_ID, experts: RELEASE_FORMAT, log });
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
if (!repo || !token) throw new Error('GITHUB_REPOSITORY and GITHUB_TOKEN are needed to publish');
const api = async (method, url, body, headers = {}) => {
  const res = await fetch(url.startsWith('http') ? url : `https://api.github.com/repos/${repo}${url}`, {
    method, body, headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', ...headers },
  });
  if (!res.ok && res.status !== 404) throw new Error(`${method} ${url}: HTTP ${res.status} ${await res.text()}`);
  return res.status === 404 ? null : res.status === 204 ? {} : res.json();
};
let rel = await api('GET', `/releases/tags/${RELEASE_TAG}`);
if (!rel) {
  rel = await api('POST', '/releases', JSON.stringify({
    tag_name: RELEASE_TAG,
    target_commitish: process.env.GITHUB_SHA,
    name: 'The AI: small Kimi (Moonlight 16B-A3B, 4-bit islands, text weights)',
    body: [
      'Weights for `bun scripts/open-model.mjs get`, which downloads and unpacks these parts by itself.',
      '',
      'Moonlight-16B-A3B-Instruct by Moonshot AI, MIT licence (https://huggingface.co/moonshotai/Moonlight-16B-A3B-Instruct).',
      'Converted to NeuroClaw text weights by this repo\'s own code: islands (experts) at 4 bits, everything else at 8 bits.',
      '',
      `Check on the converted weights: ${readFileSync(path.join(out, 'CHECK.txt'), 'utf8')}`,
    ].join('\n'),
    prerelease: true,
  }), { 'content-type': 'application/json' });
}
log(`release ${rel.html_url}`);
const existing = new Map((await api('GET', `/releases/${rel.id}/assets?per_page=100`)).map((a) => [a.name, a.id]));
const upload = async (file, name) => {
  if (existing.has(name)) await api('DELETE', `/releases/assets/${existing.get(name)}`);
  const bytes = readFileSync(file);
  for (let attempt = 1; ; attempt++) {
    try {
      await api('POST', `https://uploads.github.com/repos/${repo}/releases/${rel.id}/assets?name=${encodeURIComponent(name)}`, bytes, { 'content-type': 'text/plain' });
      break;
    } catch (err) {
      if (attempt >= 4) throw err;
      log(`${err.message}; trying again`);
      await new Promise((res) => setTimeout(res, 5000 * attempt));
    }
  }
  log(`uploaded ${name} (${(bytes.length / 1e9).toFixed(2)} GB)`);
};
mkdirSync(partsDir, { recursive: true });
await packWeights(out, partsDir, {
  deleteSources: true,
  onPart: async (file, info) => { await upload(file, info.name); rmSync(file); },
});
await upload(path.join(partsDir, manifestName()), manifestName());
log('published');
