/** NeuroClaw builds with Bun alone: no node_modules, no npm (scripts/build-backend.mjs, scripts/build-backend-bun.mjs). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { findBun } from '../../scripts/find-bun.mjs';
import { ROOT, removeDir, tempDir } from './helpers.mjs';

const bun = findBun();
const skip = bun ? false : 'Bun is not on this machine';
const build = (cwd, env = process.env) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'build-backend.mjs')], { cwd, env, encoding: 'utf8' });

test('Bun compiles TypeScript the way tsc does here', { skip }, async () => {
  const dir = tempDir();
  try {
    symlinkSync(path.join(ROOT, 'scripts'), path.join(dir, 'scripts'), 'junction');
    writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
    writeFileSync(path.join(dir, 'tsconfig.backend.json'), JSON.stringify({ compilerOptions: { outDir: 'dist' }, include: ['interface/**/*.ts'], exclude: ['interface/skipped'] }));
    for (const d of ['interface/skipped', 'other']) mkdirSync(path.join(dir, d), { recursive: true });
    writeFileSync(path.join(dir, 'other', 'dep.ts'), 'export interface Shape { a: number }\nexport const two: number = 2;\n');
    writeFileSync(path.join(dir, 'interface', 'skipped', 'no.ts'), 'export {};\n');
    writeFileSync(path.join(dir, 'interface', 'a.ts'), [
      '#!/usr/bin/env node',
      "import { Shape, two } from '../other/dep.js';",
      'class Base { constructor() { (this as any).init(); } }',
      'class Child extends Base { shape: Shape; constructor(public n = two) { super(); } init() { this.shape = { a: 1 }; } }',
      'export const child = new Child();', ''].join('\n'));
    const r = build(dir);
    assert.equal(r.status, 0, r.stderr);
    assert.match(readFileSync(path.join(dir, 'dist/interface/a.js'), 'utf8'), /^#!\/usr\/bin\/env node\n/);
    assert.ok(!existsSync(path.join(dir, 'dist/interface/skipped/no.js')));
    const { child } = await import(pathToFileURL(path.join(dir, 'dist/interface/a.js')).href);
    assert.deepEqual({ ...child }, { shape: { a: 1 }, n: 2 }, 'a declared field does not wipe what the base constructor set');

    writeFileSync(path.join(dir, 'interface', 'a.ts'), 'const x: = 1;\n');
    const bad = build(dir);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /interface\/a\.ts:1:/);
  } finally { removeDir(dir); }
});

test('the whole backend builds without node_modules, and its modules load', { skip }, () => {
  const dir = tempDir();
  try {
    for (const name of ['models && skills', 'interface', 'plugins', 'plugin_manager', 'extension-builder', 'extension_system', 'src', 'scripts']) symlinkSync(path.join(ROOT, name), path.join(dir, name), 'junction');
    for (const name of ['package.json', 'tsconfig.backend.json']) writeFileSync(path.join(dir, name), readFileSync(path.join(ROOT, name)));
    const r = build(dir);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /compiled \d+ file\(s\) with Bun/);
    const load = spawnSync(process.execPath, ['-e', 'import(process.argv[1]).then(() => process.exit(0), (e) => { console.error(e); process.exit(1); })', pathToFileURL(path.join(dir, 'dist/src/index.js')).href], { cwd: dir, encoding: 'utf8', env: { ...process.env, HOME: dir } });
    assert.equal(load.status, 0, load.stderr);
  } finally { removeDir(dir); }
});

test('with neither TypeScript nor Bun the build says what to get, and does not try npm', () => {
  const dir = tempDir();
  try {
    const r = build(dir, { PATH: dir, HOME: dir, USERPROFILE: dir });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Bun is needed.*https:\/\/bun\.sh/);
  } finally { removeDir(dir); }
});
