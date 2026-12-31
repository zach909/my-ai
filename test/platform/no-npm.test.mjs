/** NeuroClaw builds with Bun alone: no node_modules, no npm (scripts/build-backend.mjs, scripts/build-backend-bun.mjs). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { findBun } from '../../scripts/find-bun.mjs';
import { BUILDS, fromZip } from '../../scripts/release/use-bun.mjs';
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

const NAMES_NPM = new Set(['scripts/check-no-third-party.mjs', 'scripts/tool-call-dataset.mjs']);
test('nothing that runs starts npm: workflows, the live USB image, scripts; and there is no Docker', () => {
  const files = execFileSync('git', ['ls-files', '-z', '.github/workflows', 'live-usb', 'scripts', 'package.json'], { cwd: ROOT, encoding: 'utf8' }).split('\0')
    // The third-party check names npm to refuse it; the dataset has it as an example of what a person types.
    .filter((f) => f && !f.endsWith('.md') && !NAMES_NPM.has(f) && existsSync(path.join(ROOT, f)));
  assert.ok(files.length > 50, 'the files are looked at');
  const found = [];
  for (const f of files) {
    readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*(#|\/\/|\/?\*)/.test(line)) return; // a comment
      if (/\bnpm (ci|install|run|exec|test)\b|\bnpx |\/npm\b|^npm$|npm_config|(spawn|exec)\w*\(\s*['"]npm/.test(line)) found.push(`${f}:${i + 1} ${line.trim()}`);
    });
  }
  assert.deepEqual(found, []);
  const docker = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter((f) => /(^|\/)(docker-compose[^/]*|dockerfile[^/]*|compose\.ya?ml|\.dockerignore)$/i.test(f) && existsSync(path.join(ROOT, f)));
  assert.deepEqual(docker, []);
});

test('the AI does not run npm or Docker, however the command is written', { skip }, async () => {
  const { bannedProgram } = await import(pathToFileURL(path.join(ROOT, 'dist', 'models && skills', 'core', 'banned-programs.js')).href);
  for (const c of ['npm install', 'npx tsc', 'sudo npm i -g x', 'cd app && npm test', 'CI=1 npm run build', '/usr/bin/npm ci', 'bash -c "npm i"', "sh -lc 'npx y'", 'echo $(npm root)', 'echo "$(npm root)"',
    'docker compose up -d', 'docker-compose up', 'sudo -E docker ps', 'ls | xargs docker rm', 'if true; then docker ps; fi', 'timeout 30 npm test', 'echo a\nnpm ci']) assert.match(bannedProgram(c) ?? 'ran', /^\[not done\] (npm|Docker) is not used here/, c);
  for (const c of ['bun install', 'echo npm', 'git commit -m "drop npm; npm is gone"', 'grep -rn npm docs', 'cat docker-notes.txt', 'ls node_modules/npm', "rg 'docker run'", 'pnpm test', './npm-notes.sh', 'npm-check']) assert.equal(bannedProgram(c), null, c);
});

test('Bun is taken out of its release zip without an unzip program', () => {
  // A zip as release tools write it: a folder entry, a packed file and a stored one.
  const entry = (name, data, method) => ({ name: Buffer.from(name), packed: method ? deflateRawSync(data) : data, method });
  const entries = [entry('bun-x/', Buffer.alloc(0), 0), entry('bun-x/notes', Buffer.from('no'), 0), entry('bun-x/bun', Buffer.from('the program'.repeat(50)), 8)];
  const local = [], central = []; let at = 0;
  for (const e of entries) {
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(e.name.length, 26); h.writeUInt16LE(4, 28);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(e.method, 10); c.writeUInt32LE(e.packed.length, 20); c.writeUInt16LE(e.name.length, 28); c.writeUInt32LE(at, 42);
    local.push(h, e.name, Buffer.alloc(4), e.packed); central.push(c, e.name); at += 34 + e.name.length + e.packed.length;
  }
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(at, 16);
  const zip = Buffer.concat([...local, ...central, end]);
  assert.equal(fromZip(zip, 'bun').toString(), 'the program'.repeat(50));
  assert.equal(fromZip(zip, 'bun.exe'), null);
  assert.equal(fromZip(Buffer.from('not a zip'), 'bun'), null);
  for (const [platform, [, sum]] of Object.entries(BUILDS)) assert.match(sum, /^[0-9a-f]{64}$/, platform);
});
