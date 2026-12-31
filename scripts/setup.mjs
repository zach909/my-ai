#!/usr/bin/env node
/**
 * One command that gets this repo ready to work on:  node scripts/setup.mjs
 *
 * Node is all it needs. No npm, Docker or Bun. The app itself does not need this: `node scripts/app.mjs` builds and
 * starts it. This script:
 *   1. gets the build and test tools (typescript, @types/node, vitest) with scripts/get-tools.mjs, and removes
 *      lockfiles other package managers left (this repo keeps none),
 *   2. turns on the git hooks,
 *   3. only with NEUROCLAW_OPEN_MODEL=kimi-best (or moonlight, kimi-linear):
 *      gets Kimi from this repo's GitHub releases (scripts/open-model.mjs
 *      get). Resumable and best-effort: the app gets it on first start if
 *      this fails. By default NeuroClaw's own network answers and nothing is
 *      downloaded.
 * `--ci` (the workflows, the live USB image) stops after step 1: no git hooks, no Kimi.
 * Node built-ins only.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTools } from './get-tools.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCKFILES = ['package-lock.json', 'npm-shrinkwrap.json', 'bun.lock', 'bun.lockb', 'yarn.lock', 'pnpm-lock.yaml'];
const CI = process.argv.includes('--ci');

const say = (msg) => process.stdout.write(`[setup] ${msg}\n`);

function removeLockfiles() {
  for (const name of LOCKFILES) {
    const file = path.join(ROOT, name);
    if (existsSync(file)) {
      rmSync(file, { force: true });
      say(`removed ${name} (this repo keeps no lockfile)`);
    }
  }
}

function run(cmd, args) {
  say(`${cmd} ${args.join(' ')}`);
  const result = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit' });
  return result.status === 0;
}

removeLockfiles();
try { const n = await getTools(ROOT); say(n ? `got ${n} package(s)` : 'the tools are already here'); } catch (e) {
  say(`FAILED: the build and test tools are not installed: ${e.message}`);
  process.exit(1);
}

if (!CI) run(process.execPath, [path.join(ROOT, 'scripts', 'install-hooks.mjs')]);
say('done: typescript, vitest and @types/node are installed.');
if (CI) process.exit(0);

if (process.env.NEUROCLAW_SKIP_KIMI === '1' || !/kimi|moonlight/i.test(process.env.NEUROCLAW_OPEN_MODEL ?? '')) {
  say('Your own network answers, so Kimi was not downloaded. To use Kimi: Settings > General > AI model, or NEUROCLAW_OPEN_MODEL=kimi-best.');
} else {
  say('getting Kimi, the AI you talk to (resumable; run setup again to carry on)');
  const got = run(process.execPath, [path.join(ROOT, 'scripts', 'open-model.mjs'), 'get']);
  say(got ? 'done: Kimi is installed and is the AI you talk to.' : 'Kimi could not be got now; the app gets it on its first start.');
}
