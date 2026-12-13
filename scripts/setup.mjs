#!/usr/bin/env node
/**
 * One command that installs this repo's build and test tools (typescript,
 * @types/node, vitest) on any machine:  node scripts/setup.mjs
 *
 * Why it exists: on some machines a plain `npm install` crashes inside npm
 * itself ("Cannot read properties of null (reading 'isDescendantOf')" or
 * "... 'edgesOut'"). The usual cause is a node_modules folder npm did not
 * make (Bun, pnpm, an older npm, a half-finished install) or a stale
 * lockfile. This script:
 *   1. removes lockfiles (this repo keeps none) and a node_modules that npm
 *      did not make,
 *   2. runs npm install, and if npm crashes, deletes node_modules and tries
 *      once more,
 *   3. if npm still fails and Bun is installed, installs with Bun instead and
 *      removes the bun.lock it leaves (the third-party check rejects it),
 *   4. turns on the git hooks, the same as `npm install` does,
 *   5. gets Kimi, the app's AI (the best Kimi this machine holds, from this
 *      repo's GitHub releases; scripts/open-model.mjs get). Resumable and
 *      best-effort: the app gets it on first start if this fails.
 *      NEUROCLAW_SKIP_KIMI=1 or NEUROCLAW_OPEN_MODEL=off skips it.
 * Node built-ins only.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NODE_MODULES = path.join(ROOT, 'node_modules');
const LOCKFILES = ['package-lock.json', 'npm-shrinkwrap.json', 'bun.lock', 'bun.lockb', 'yarn.lock', 'pnpm-lock.yaml'];
const TOOLS = ['typescript', 'vitest', '@types/node'];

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

function has(cmd) {
  const probe = spawnSync(cmd, ['--version'], { stdio: 'ignore', shell: process.platform === 'win32' });
  return probe.status === 0;
}

function run(cmd, args) {
  say(`${cmd} ${args.join(' ')}`);
  const result = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
  return result.status === 0;
}

const toolsPresent = () => TOOLS.every((name) => existsSync(path.join(NODE_MODULES, ...name.split('/'), 'package.json')));

removeLockfiles();
// npm writes node_modules/.package-lock.json; without it the folder came from something else.
if (existsSync(NODE_MODULES) && !existsSync(path.join(NODE_MODULES, '.package-lock.json'))) {
  removeNodeModules('it was not made by npm');
}

const npmArgs = ['install', '--legacy-peer-deps', '--no-package-lock', '--no-audit', '--no-fund'];
let ok = has('npm') && run('npm', npmArgs);
if (has('npm') && !ok) {
  removeNodeModules('npm install failed, retrying from a clean folder');
  ok = run('npm', npmArgs);
}
if (!ok && has('bun')) {
  say('npm could not install; using Bun instead');
  removeNodeModules('starting Bun from a clean folder');
  ok = run('bun', ['install', '--no-save']);
}
removeLockfiles();

if (!ok || !toolsPresent()) {
  say('FAILED: the build and test tools are not installed.');
  say('Send the output above. Node 20 or newer is needed (you have ' + process.version + ').');
  process.exit(1);
}

run(process.execPath, [path.join(ROOT, 'scripts', 'install-hooks.mjs')]);
say('done: typescript, vitest and @types/node are installed.');

if (process.env.NEUROCLAW_SKIP_KIMI === '1' || process.env.NEUROCLAW_OPEN_MODEL === 'off') {
  say('Kimi skipped (NEUROCLAW_SKIP_KIMI=1 or NEUROCLAW_OPEN_MODEL=off).');
} else {
  say('getting Kimi, the AI you talk to (resumable; run setup again to carry on)');
  const viaBun = has('bun');
  const built = viaBun || run(process.execPath, [path.join(ROOT, 'scripts', 'build-backend.mjs')]);
  const got = built && run(viaBun ? 'bun' : process.execPath, [path.join(ROOT, 'scripts', 'open-model.mjs'), 'get']);
  say(got ? 'done: Kimi is installed and is the AI you talk to.' : 'Kimi could not be got now; the app gets it on its first start.');
}
