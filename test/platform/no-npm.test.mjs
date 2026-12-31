/** NeuroClaw is fetched, built and started by Node alone: no npm, no Docker, no Bun program (scripts/get-tools.mjs, scripts/build-backend.mjs). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { filesOf, fits, getTools, toolList, wanted } from '../../scripts/get-tools.mjs';
import { ROOT, dist, ensureBuilt, removeDir, tempDir } from './helpers.mjs';

ensureBuilt();
/** A .tar.gz the way package registries write them. */
function tgz(entries) {
  const blocks = [];
  for (const { name, text = '', type = '0', mode = '644' } of entries) {
    const h = Buffer.alloc(512), data = Buffer.from(text);
    h.write(name, 0); h.write(mode.padStart(7, '0'), 100); h.write(data.length.toString(8).padStart(11, '0'), 124); h.write(type, 156); h.write('ustar', 257);
    blocks.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}
const sumOf = (b) => `sha512-${createHash('sha512').update(b).digest('base64')}`;

test('the tools are unpacked from what was downloaded, only when the sum is right, and only once', async () => {
  const dir = tempDir();
  try {
    const long = `package/${'d/'.repeat(60)}long.js`, record = ` path=${long}\n`, pax = `${record.length + 3}${record}`;
    const bytes = tgz([{ name: 'package/package.json', text: '{"version":"1.0.0"}' }, { name: 'package/bin/x', text: 'run me', mode: '755' }, { name: 'PaxHeader', type: 'x', text: pax }, { name: 'package/short', text: 'far down' }]);
    const list = [{ name: '@a/x', version: '1.0.0', sum: sumOf(bytes), bin: { x: 'bin/x' } }, { name: 'other', version: '1.0.0', sum: 'no', on: ['plan9-mips'] }];
    let asked = 0;
    const fetchBytes = async (url) => { asked++; assert.equal(url, 'https://registry.npmjs.org/@a/x/-/x-1.0.0.tgz'); return bytes; };
    // A link another package manager left: its target must not be touched.
    mkdirSync(path.join(dir, 'theirs')); writeFileSync(path.join(dir, 'theirs', 'package.json'), '{"version":"1.0.0"}'); mkdirSync(path.join(dir, 'node_modules', '@a'), { recursive: true });
    symlinkSync(path.join(dir, 'theirs'), path.join(dir, 'node_modules', '@a', 'x'), 'junction');
    assert.equal(await getTools(dir, { list, fetchBytes }), 1);
    const at = path.join(dir, 'node_modules', '@a', 'x');
    assert.equal(readFileSync(path.join(at, 'd/'.repeat(60), 'long.js'), 'utf8'), 'far down');
    assert.ok(existsSync(path.join(dir, 'theirs', 'package.json')));
    if (process.platform !== 'win32') { assert.ok(statSync(path.join(at, 'bin/x')).mode & 0o100); assert.equal(readFileSync(path.join(dir, 'node_modules/.bin/x'), 'utf8'), 'run me'); }
    assert.equal(await getTools(dir, { list, fetchBytes }), 0); assert.equal(asked, 1);
    await assert.rejects(getTools(dir, { list: [{ ...list[0], version: '2.0.0' }], fetchBytes: async () => bytes.subarray(1) }), /not the file tools\.json names/);
    assert.equal(JSON.parse(readFileSync(path.join(at, 'package.json'), 'utf8')).version, '1.0.0', 'what was there stays');
    for (const name of ['package/../../out', 'package//x', 'package/a\\b', 'package/C:x']) assert.throws(() => filesOf(tgz([{ name, text: 'x' }])), /not allowed/, name);
  } finally { removeDir(dir); }
});

test('the list names what package.json asks for, with a sum for each, for every machine', () => {
  const list = toolList(), asked = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).devDependencies;
  for (const [name, range] of Object.entries(asked)) assert.ok(fits(list.find((p) => p.name === name)?.version ?? '', range), `${name} ${range}: run node scripts/get-tools.mjs --update`);
  for (const p of list) { assert.match(p.sum, /^sha512-[A-Za-z0-9+/]{86}==$/, p.name); assert.match(p.version, /^\d+\.\d+\.\d+$/); }
  assert.deepEqual(wanted(list, { build: true }).map((p) => p.name).sort(), ['@types/node', 'typescript', 'undici-types']);
  for (const machine of ['linux-x64', 'linux-arm64', 'darwin-x64', 'darwin-arm64', 'win32-x64']) assert.equal(wanted(list, { machine }).filter((p) => /^(@rolldown\/binding|lightningcss-)/.test(p.name)).length, 2, machine);
  assert.ok(fits('4.1.12', '^4.1.10') && fits('6.0.3', '~6.0.2') && fits('8.4.6', '^6.0.0 || ^8.0.0-0') && !fits('7.0.0', '~6.0.2') && !fits('0.3.0', '^0.2.1') && !fits('4.2.0-beta.1', '^4.1.0'));
});

test('without the compiler the build gets it, and says so when it cannot; it never tries npm or Bun', () => {
  const dir = tempDir();
  try {
    mkdirSync(path.join(dir, 'scripts'));
    for (const f of ['build-backend.mjs', 'get-tools.mjs']) copyFileSync(path.join(ROOT, 'scripts', f), path.join(dir, 'scripts', f));
    writeFileSync(path.join(dir, 'scripts', 'tools.json'), JSON.stringify({ packages: [{ name: 'typescript', version: '0.0.0', sum: 'x' }] }));
    // No such version anywhere, so it fails the same with and without the internet.
    const r = spawnSync(process.execPath, ['scripts/build-backend.mjs'], { cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: dir } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /could not be built\. It needs the TypeScript compiler, which is downloaded the first time: could not download/);
  } finally { removeDir(dir); }
});

test('TypeScript turns into the JavaScript it means, and a mistake has its line', async () => {
  const { plainJavaScript, importedNames } = await import(dist('models && skills/core/plain-javascript.js'));
  const js = plainJavaScript("import { Shape, two } from './dep';\nenum E { A = 'a' }\nexport const x: Shape = { n: two, e: E.A };\n");
  assert.match(js, /import \{ two \} from/); assert.doesNotMatch(js, /Shape|enum/);
  assert.deepEqual(importedNames(js + "\nawait import('./later'); // import 'no'"), ['./dep', './later']);
  assert.throws(() => plainJavaScript('let ok = 1;\nlet x: = 2;\n'), (e) => e.line === 2);
});

const NAMES_NPM = new Set(['scripts/check-no-third-party.mjs', 'scripts/tool-call-dataset.mjs']);
test('nothing that runs starts npm or Bun: workflows, the live USB image, scripts; and there is no Docker', () => {
  const files = execFileSync('git', ['ls-files', '-z', '.github/workflows', 'live-usb', 'scripts', 'package.json'], { cwd: ROOT, encoding: 'utf8' }).split('\0')
    // The third-party check names npm to refuse it; the dataset has it as an example of what a person types.
    .filter((f) => f && !f.endsWith('.md') && !NAMES_NPM.has(f) && existsSync(path.join(ROOT, f)));
  assert.ok(files.length > 50, 'the files are looked at');
  const found = [];
  for (const f of files) {
    readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*(#|\/\/|\/?\*)/.test(line)) return; // a comment
      if (/\bnpm (ci|install|run|exec|test)\b|\bnpx |\/npm\b|^npm$|npm_config|(spawn|exec)\w*\(\s*['"](npm|bun)|\bbunx?[ \t]+(run|install|x|test|build|add|scripts)\b|\bbunx\b|bun\.sh|globalThis\.Bun|versions\.bun/.test(line)) found.push(`${f}:${i + 1} ${line.trim()}`);
    });
  }
  assert.deepEqual(found, []);
  const docker = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter((f) => /(^|\/)(docker-compose[^/]*|dockerfile[^/]*|compose\.ya?ml|\.dockerignore)$/i.test(f) && existsSync(path.join(ROOT, f)));
  assert.deepEqual(docker, []);
});

test('the AI does not run npm, Docker or the Bun program, however the command is written', async () => {
  const { bannedProgram } = await import(dist('models && skills/core/banned-programs.js'));
  for (const c of ['npm install', 'npx tsc', 'bun install', 'bun run app', 'cd x && bunx vite', 'sudo bun i', 'sudo npm i -g x', 'cd app && npm test', 'CI=1 npm run build', '/usr/bin/npm ci', 'bash -c "npm i"', "sh -lc 'npx y'", 'echo $(npm root)', 'echo "$(npm root)"',
    'docker compose up -d', 'docker-compose up', 'sudo -E docker ps', 'ls | xargs docker rm', 'if true; then docker ps; fi', 'timeout 30 npm test', 'echo a\nnpm ci']) assert.match(bannedProgram(c) ?? 'ran', /^\[not done\] (npm|Docker|The Bun program) is not used here/, c);
  for (const c of ['node --run app', 'echo bun', 'cat bun-loop.md', 'ls ~/.bun', 'echo npm', 'git commit -m "drop npm; npm is gone"', 'grep -rn npm docs', 'cat docker-notes.txt', 'ls node_modules/npm', "rg 'docker run'", 'pnpm test', './npm-notes.sh', 'npm-check']) assert.equal(bannedProgram(c), null, c);
});
