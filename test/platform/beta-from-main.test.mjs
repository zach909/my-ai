/**
 * .github/workflows/beta-from-main.yml: after every merge into main, main is merged into beta (the branch RSI pushes
 * to). Runs the workflow's real script against a stand-in `gh` for each answer GitHub can give.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT, tempDir, removeDir } from './helpers.mjs';
import { TARGET_BRANCH } from '../../scripts/self-improve.mjs';

const wf = readFileSync(path.join(ROOT, '.github/workflows/beta-from-main.yml'), 'utf8');
const script = wf.slice(wf.indexOf('run: |\n') + 7).replace(/^ {10}/gm, '');
const SHA = 'abcdef1234567890abcdef1234567890abcdef12';

/** beta: 'ok' or the HTTP error reading it gives; merge: GitHub's answer to the merge. */
function run({ beta = 'ok', merge = '{"sha":"1"}' }) {
  const dir = tempDir();
  try {
    writeFileSync(path.join(dir, 'gh'), `#!/bin/bash
echo "$*" >> "${dir}/calls"
fail() { echo "gh: refused ($1)" >&2; exit 1; }
case "$2" in
  */ref/heads/main) echo ${SHA} ;;
  */ref/heads/beta) [ "$BETA" = ok ] || fail "$BETA" ;;
  */git/refs) ;;
  */merges) case "$MERGE" in HTTP*) fail "$MERGE" ;; *) printf %s "$MERGE" ;; esac ;;
  *) fail "unexpected call" ;;
esac
`, { mode: 0o755 });
    const summary = path.join(dir, 'summary');
    // The flags GitHub uses for `shell: bash`.
    const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, REPO: 'o/r', GITHUB_STEP_SUMMARY: summary, BETA: beta, MERGE: merge },
    });
    return { code: r.status, out: r.stdout + r.stderr, calls: readFileSync(path.join(dir, 'calls'), 'utf8'), summary: existsSync(summary) ? readFileSync(summary, 'utf8') : '' };
  } finally { removeDir(dir); }
}

test('runs on every push to main, and updates the branch RSI pushes to', () => {
  assert.match(wf, /push:\n {4}branches: \[main\]/);
  assert.equal(TARGET_BRANCH, 'beta');
});

test('merges main into beta, never the other way round', () => {
  const r = run({});
  assert.equal(r.code, 0, r.out);
  assert.match(r.calls, new RegExp(`merges -f base=beta -f head=${SHA}`));
  assert.doesNotMatch(r.calls, /base=main|git\/refs/);
  assert.match(r.summary, /Merged main \(abcdef1\) into beta/);
});

test('nothing new is a pass that says so', () => {
  const r = run({ merge: '' });
  assert.equal(r.code, 0, r.out);
  assert.match(r.summary, /already has everything/);
});

test('a missing beta is created from main', () => {
  const r = run({ beta: 'HTTP 404' });
  assert.equal(r.code, 0, r.out);
  assert.match(r.calls, new RegExp(`git/refs -f ref=refs/heads/beta -f sha=${SHA}`));
});

test('a conflict or any other error fails and never claims an update', () => {
  const conflict = run({ merge: 'HTTP 409' });
  assert.equal(conflict.code, 1);
  assert.match(conflict.summary, /NOT updated.*compare\/beta\.\.\.main/);
  for (const o of [{ merge: 'HTTP 403' }, { beta: 'HTTP 500' }]) {
    const r = run(o);
    assert.equal(r.code, 1);
    assert.equal(r.summary, '');
    assert.doesNotMatch(r.calls, /git\/refs/);
  }
});
