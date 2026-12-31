#!/usr/bin/env node
/**
 * One command that installs this repo's build and test tools (typescript,
 * @types/node, vitest) and Kimi, with Bun:  bun scripts/setup.mjs
 *
 * npm is never used. It crashes on a node_modules folder that Bun or pnpm
 * made with links ("Cannot read properties of null (reading
 * 'isDescendantOf')"). The app itself needs none of these tools: without
 * them Bun compiles it (scripts/build-backend.mjs). They are for
 * `bun run lint` and `bun run test`. This script:
 *   1. removes lockfiles (this repo keeps none),
 *   2. runs `bun install`, and if that fails, deletes node_modules and tries
 *      once more,
 *   3. turns on the git hooks,
 *   4. only with NEUROCLAW_OPEN_MODEL=kimi-best (or moonlight, kimi-linear):
 *      gets Kimi from this repo's GitHub releases (scripts/open-model.mjs
 *      get). Resumable and best-effort: the app gets it on first start if
 *      this fails. By default NeuroClaw's own network answers and nothing is
 *      downloaded.
 * `--ci` (the workflows, the live USB image) stops after step 2: no git hooks, no Kimi.
 * Node built-ins only.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBun } from './find-bun.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NODE_MODULES = path.join(ROOT, 'node_modules');
const LOCKFILES = ['package-lock.json', 'npm-shrinkwrap.json', 'bun.lock', 'bun.lockb', 'yarn.lock', 'pnpm-lock.yaml'];
const TOOLS = ['typescript', 'vitest', '@types/node'];
// Plain folders whatever the person's own Bun settings say; see .npmrc.
const CI = process.argv.includes('--ci');
const INSTALL = ['install', '--linker', 'hoisted', '--no-save', ...(CI ? ['--ignore-scripts'] : [])];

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

function removeNodeModules(why) {
  if (!existsSync(NODE_MODULES)) return;
  say(`removing node_modules: ${why}`);
  rmSync(NODE_MODULES, { recursive: true, force: true });
}

function run(cmd, args) {
  say(`${cmd} ${args.join(' ')}`);
  const result = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit' });
  return result.status === 0;
}

const toolsPresent = () => TOOLS.every((name) => existsSync(path.join(NODE_MODULES, ...name.split('/'), 'package.json')));

const BUN = findBun();
if (!BUN) {
  say('FAILED: Bun is needed and was not found. Get it from https://bun.sh, then run this again.');
  process.exit(1);
}

removeLockfiles();
let ok = run(BUN, INSTALL) && toolsPresent();
if (!ok) {
  removeNodeModules('the install did not finish, trying again from a clean folder');
  ok = run(BUN, INSTALL) && toolsPresent();
}
removeLockfiles();

if (!ok) {
  say('FAILED: the build and test tools are not installed. Send the output above.');
  process.exit(1);
}

if (!CI) run(process.execPath, [path.join(ROOT, 'scripts', 'install-hooks.mjs')]);
say('done: typescript, vitest and @types/node are installed.');
if (CI) process.exit(0);

if (process.env.NEUROCLAW_SKIP_KIMI === '1' || !/kimi|moonlight/i.test(process.env.NEUROCLAW_OPEN_MODEL ?? '')) {
  say('Your own network answers, so Kimi was not downloaded. To use Kimi: Settings > General > AI model, or NEUROCLAW_OPEN_MODEL=kimi-best.');
} else {
  say('getting Kimi, the AI you talk to (resumable; run setup again to carry on)');
  const got = run(BUN, [path.join(ROOT, 'scripts', 'open-model.mjs'), 'get']);
  say(got ? 'done: Kimi is installed and is the AI you talk to.' : 'Kimi could not be got now; the app gets it on its first start.');
}
