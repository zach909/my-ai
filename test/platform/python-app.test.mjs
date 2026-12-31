/** `python3 app.py` starts the same scripts/app.mjs as `node --run app`, with the same flags, on a Node it finds itself. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const python = spawnSync('python3', ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' }).stdout?.trim();
const skip = (process.platform === 'win32' && 'POSIX paths') || (!python && 'no python3');

/** A copy of app.py next to a stand-in app that says how it was started. */
function setup() {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'nc-python-')));
  const repo = path.join(dir, 'my repo');
  mkdirSync(path.join(repo, 'scripts'), { recursive: true });
  copyFileSync(path.join(ROOT, 'app.py'), path.join(repo, 'app.py'));
  writeFileSync(path.join(repo, 'scripts', 'app.mjs'), `
import { execFileSync } from 'node:child_process';
console.log(JSON.stringify({ pid: process.pid, cwd: process.cwd(), args: process.argv.slice(2), node: execFileSync('node', ['--version'], { encoding: 'utf8' }).trim() }));
process.exit(7);
`);
  const run = (args, env) => spawnSync(python, [path.join(repo, 'app.py'), ...args], { cwd: dir, encoding: 'utf8', timeout: 30000, env: { HOME: dir, ...env } });
  /** A program called node that only says a version. */
  const fakeNode = (folder, version) => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, 'node'), `#!/bin/sh\necho ${version}\n`);
    chmodSync(path.join(folder, 'node'), 0o755);
    return folder;
  };
  return { dir, repo, run, fakeNode };
}

test('it runs scripts/app.mjs in its own place: flags, folder, exit code', { skip }, () => {
  const { repo, run } = setup();
  const r = run(['--terminal', '--hardware=cpu=2,gpu=off', 'a b'], { PATH: path.dirname(process.execPath) });
  assert.equal(r.status, 7, r.stderr);
  const said = JSON.parse(r.stdout);
  assert.deepEqual(said.args, ['--terminal', '--hardware=cpu=2,gpu=off', 'a b']);
  assert.equal(said.cwd, repo);
  assert.equal(said.pid, r.pid, 'Node takes the place of Python, so Ctrl+C and signals reach the app');
});

test('a Node that is too old on PATH is passed over for a newer one from nvm', { skip }, () => {
  const { dir, run, fakeNode } = setup();
  const old = fakeNode(path.join(dir, 'old'), 'v18.20.0');
  const versions = path.join(dir, '.nvm', 'versions', 'node');
  fakeNode(path.join(versions, 'v9.0.0', 'bin'), 'v9.0.0');
  mkdirSync(path.join(versions, 'v100.0.0', 'bin'), { recursive: true });
  symlinkSync(process.execPath, path.join(versions, 'v100.0.0', 'bin', 'node'));
  const r = run([], { PATH: `${old}:/bin` });
  assert.equal(r.status, 7, r.stderr);
  assert.equal(JSON.parse(r.stdout).node, process.version, 'what the app starts as plain node is the new one too');
});

test('no Node new enough: one line that says what to get', { skip }, () => {
  const { dir, run, fakeNode } = setup();
  const old = fakeNode(path.join(dir, 'old'), 'v18.20.0');
  const r = run([], { PATH: old, NEUROCLAW_NODE: path.join(old, 'node') });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^\[app\] Node 18\.20\.0 at .* is too old\. NeuroClaw needs Node 22 or newer: https:\/\/nodejs\.org\n$/);
});
