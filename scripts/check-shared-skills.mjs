#!/usr/bin/env node
/**
 * Checks every file under shared-skills/<model>/ is exactly a shared skill
 * (shared-learning.ts readSharedSkill): the right lines and nothing else, a
 * hash that matches its numbers, sizes in range, a file name that is its hash.
 * Run by .github/workflows/shared-skills.yml on pull requests. Needs dist/.
 */
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { readSharedSkill, SHARED_DIR } = await import(new URL(`file://${path.join(ROOT, 'dist', 'models && skills', 'core', 'open-model', 'shared-learning.js')}`).href);
const { KIMI_MODELS } = await import(new URL(`file://${path.join(ROOT, 'dist', 'models && skills', 'core', 'open-model', 'kimi-convert.js')}`).href);
const dir = path.join(ROOT, SHARED_DIR);
let bad = 0, good = 0;
if (existsSync(dir)) for (const model of readdirSync(dir)) {
  const md = path.join(dir, model);
  if (!statSync(md).isDirectory()) continue;
  for (const f of readdirSync(md)) {
    const file = path.join(md, f);
    try {
      if (!(model in KIMI_MODELS) && !/^qwen3-/.test(model)) throw new Error(`unknown model folder ${model}`);
      const { modelId, hash } = readSharedSkill(readFileSync(file, 'utf8'), { modelId: model });
      if (f !== `skill-${hash.slice(0, 16)}.txt`) throw new Error(`file name should be skill-${hash.slice(0, 16)}.txt`);
      good++;
      console.log(`ok ${model}/${f} (${modelId})`);
    } catch (err) {
      bad++;
      console.log(`REFUSED ${model}/${f}: ${err.message}`);
    }
  }
}
console.log(`${good} shared skill(s) ok, ${bad} refused`);
process.exit(bad ? 1 : 0);
