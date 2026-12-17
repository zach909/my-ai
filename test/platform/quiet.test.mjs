/**
 * `--quiet` on the run commands (scripts/quiet.mjs): the command goes to the background in its own session, prints
 * one line, frees the terminal, logs to a file, and `--stop` stops it with everything it started.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { asked, backgroundArgs, slug } from '../../scripts/quiet.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const noFile = () => { throw new Error('none'); };

test('--quiet and --stop on the command line, or what npm leaves of them', () => {
  assert.deepEqual(asked(['--quiet'], {}, noFile), { quiet: true, stop: false });
  assert.deepEqual(asked(['--stop'], {}, noFile), { quiet: false, stop: true });
  assert.deepEqual(asked([], {}, noFile), { quiet: false, stop: false });
  // `npm run app --quiet`: npm keeps the flag and sets its own loglevel to warn.
  assert.equal(asked([], { npm_lifecycle_event: 'app', npm_config_loglevel: 'warn' }, noFile).quiet, true);
  // ...but not when an .npmrc or NPM_CONFIG_LOGLEVEL set that loglevel.
  assert.equal(asked([], { npm_lifecycle_event: 'app', npm_config_loglevel: 'warn', npm_config_userconfig: '/u/.npmrc' }, (f) => (f === '/u/.npmrc' ? 'loglevel=warn\n' : noFile())).quiet, false);
  assert.equal(asked([], { npm_lifecycle_event: 'app', npm_config_loglevel: 'warn', NPM_CONFIG_LOGLEVEL: 'warn' }, noFile).quiet, false);
  // Without npm, a loglevel variable means nothing.
  assert.equal(asked([], { npm_config_loglevel: 'warn' }, noFile).quiet, false);
  // `npm run app --stop`: npm turns it into npm_config_stop.
  assert.equal(asked([], { npm_lifecycle_event: 'app', npm_config_stop: 'true' }, noFile).stop, true);
  assert.deepEqual(backgroundArgs(['--size', 'large', '--quiet']), ['--size', 'large']);
  assert.equal(slug('train:auto'), 'train-auto');
});

test('a --quiet run detaches, survives its terminal, logs to a file and stops with --stop', { skip: process.platform === 'win32' && 'POSIX sessions' }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'nc-quiet-'));
  const data = path.join(dir, 'data');
  const script = path.join(dir, 'job.mjs');
  // A stand-in run command that also starts a child of its own, which --stop must take down too.
  writeFileSync(script, `
import { runQuietlyIfAsked } from ${JSON.stringify(pathToFileURL(path.join(ROOT, 'scripts', 'quiet.mjs')).href)};
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
await runQuietlyIfAsked({ name: 'job', self: import.meta.url });
const kid = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
writeFileSync(${JSON.stringify(path.join(dir, 'kid'))}, String(kid.pid));
console.log('job says hello', process.argv.slice(2).join(' '));
setInterval(() => {}, 1000);
`);
  const env = { ...process.env, CORONA_DATA_DIR: data };
  delete env.NEUROCLAW_QUIET; delete env.npm_lifecycle_event;
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [script, '--quiet', '--x'], { env, encoding: 'utf8', timeout: 20000 });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(Date.now() - t0 < 10000, 'returns at once');
  assert.match(r.stdout, /running in the background \(pid \d+\); you can close this terminal/);
  assert.equal(r.stdout.trim().split('\n').length, 1, 'one line only');
  const rec = JSON.parse(readFileSync(path.join(data, 'background', 'job.json'), 'utf8'));
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  assert.ok(alive(rec.pid), 'the background copy outlives the command');
  if (process.platform === 'linux') {
    // Its own session: closing the terminal sends it no hangup.
    const stat = readFileSync(`/proc/${rec.pid}/stat`, 'utf8');
    const sid = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[3]);
    assert.equal(sid, rec.pid);
  }
  const log = path.join(data, 'logs', 'job.log');
  for (let i = 0; i < 50 && !/job says hello --x/.test(existsSync(log) ? readFileSync(log, 'utf8') : ''); i++) await new Promise((res) => setTimeout(res, 100));
  assert.match(readFileSync(log, 'utf8'), /job says hello --x$/m, 'output goes to the log, without --quiet');
  // A second --quiet start only says it is running.
  const again = spawnSync(process.execPath, [script, '--quiet'], { env, encoding: 'utf8', timeout: 20000 });
  assert.match(again.stdout, /already running in the background/);
  for (let i = 0; i < 50 && !existsSync(path.join(dir, 'kid')); i++) await new Promise((res) => setTimeout(res, 100));
  const kid = Number(readFileSync(path.join(dir, 'kid'), 'utf8'));
  const stop = spawnSync(process.execPath, [script, '--stop'], { env, encoding: 'utf8', timeout: 20000 });
  assert.match(stop.stdout, /stopped/);
  await new Promise((res) => setTimeout(res, 300));
  assert.ok(!alive(rec.pid), 'stopped');
  assert.ok(!alive(kid), 'and what it started');
  assert.ok(!existsSync(path.join(data, 'background', 'job.json')));
  const none = spawnSync(process.execPath, [script, '--stop'], { env, encoding: 'utf8', timeout: 20000 });
  assert.match(none.stdout, /nothing of this is running/);
});
