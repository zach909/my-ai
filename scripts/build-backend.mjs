// Build the Neuroclaw Node/TypeScript backend into `dist/`.
//
// The backend is a mix of TypeScript sources (compiled by tsc via
// tsconfig.backend.json) and a handful of modules that ship only as compiled
// `.js` (no `.ts` source). Node is all it needs: when TypeScript is not here yet,
// get-tools.mjs fetches it once. tsc naturally skips the latter, so after the type
// compile we copy every `.js` that has no corresponding `.ts` sibling into the
// matching `dist/` location. The end result is a fully wired `dist/` tree that
// the smoke suite (test/smoke.mjs) loads via file URLs.

import { spawnSync } from 'node:child_process';
import { readdirSync, mkdirSync, copyFileSync, existsSync, lstatSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { getTools } from './get-tools.mjs';

const ROOT = process.cwd();

/**
 * Find the TypeScript compiler entry point.
 *
 * Do not execute npm's .bin/tsc.cmd shim directly on Windows. Node's
 * child-process APIs can reject a .cmd path with EINVAL when it is spawned
 * without a shell. The TypeScript package contains the real JavaScript entry
 * point, so we invoke that file with the current Node executable instead.
 */
function findTsc() {
  const packageCompiler = join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
  if (existsSync(packageCompiler)) {
    return { command: process.execPath, args: [packageCompiler] };
  }

  // Keep support for a repository-level executable as a fallback for unusual
  // package-manager layouts. npm's Windows .cmd shim is deliberately excluded.
  const fallback = process.platform === 'win32'
    ? join(ROOT, '.bin', 'tsc.cmd')
    : join(ROOT, '.bin', 'tsc');
  if (existsSync(fallback)) {
    return { command: fallback, args: [] };
  }

  return null;
}

let TSC = findTsc();
if (!TSC) {
  console.log('› getting the TypeScript compiler (only this once)');
  try { await getTools(ROOT, { build: true }); } catch (e) {
    console.error(`✗ NeuroClaw could not be built. It needs the TypeScript compiler, which is downloaded the first time: ${e.message}`);
    process.exit(1);
  }
  TSC = findTsc();
}

// Directories that make up the backend runtime.
const DIRS = [
  'models && skills',
  'models && skills/core',
  'interface',
  'plugins',
  'plugins/extensions',
  'plugin_manager',
  'extension-builder',
];

// 0. Files in dist/ this user cannot write (left by an earlier `sudo` build) make tsc fail with EACCES on each one.
//    Say what to do in one line instead of a wall of errors.
if (process.platform !== 'win32' && typeof process.getuid === 'function' && process.getuid() !== 0 && existsSync(join(ROOT, 'dist'))) {
  const uid = process.getuid();
  const foreign = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (foreign.length >= 3) return;
      const p = join(dir, e.name);
      try { if (lstatSync(p).uid !== uid) foreign.push(p); } catch { /* gone */ }
      if (e.isDirectory()) walk(p);
    }
  };
  walk(join(ROOT, 'dist'));
  if (foreign.length) {
    console.error(`dist/ has files another user owns (an earlier build ran with sudo), e.g. ${foreign[0]}.\nFix it once with:  sudo chown -R "$USER" "${join(ROOT, 'dist')}"`);
    process.exit(1);
  }
}

// 1. Emit the TypeScript half (this also checks types).
console.log('› tsc -p tsconfig.backend.json');
const built = spawnSync(TSC.command, [...TSC.args, '-p', 'tsconfig.backend.json'], { stdio: 'inherit', cwd: ROOT });
if (built.status !== 0) { console.error('✗ the backend did not compile'); process.exit(1); }

// 2. Copy JS-only modules (no .ts sibling) that tsc could not have emitted.
let copied = 0;
for (const dir of DIRS) {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) continue;
  for (const entry of readdirSync(abs)) {
    if (!entry.endsWith('.js')) continue;
    const base = entry.slice(0, -3);
    const tsSibling = join(abs, `${base}.ts`);
    if (existsSync(tsSibling)) continue; // tsc already emitted this one
    const dest = join(ROOT, 'dist', dir, entry);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(abs, entry), dest);
    copied++;
  }
}
console.log(`› copied ${copied} JS-only module(s) into dist/`);

// 2b. Copy the runtime-loaded .mjs helper(s) that interface/main.ts imports
// dynamically (../scripts/learning-loader.mjs resolves to dist/scripts/...
// once compiled). tsc never emits these and step 2 only walks DIRS, so they
// used to be missing at runtime ("Could not load learning system: Cannot find
// module .../dist/scripts/learning-loader.mjs").
for (const rel of ['scripts/learning-loader.mjs']) {
  const src = join(ROOT, rel);
  if (!existsSync(src)) continue;
  const dest = join(ROOT, 'dist', rel);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
}

console.log('✓ backend build complete');
