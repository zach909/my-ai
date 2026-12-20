/**
 * The live USB's prebuilt baseline and its passwordless administrator allowlist:
 *  - scripts/sync-sudoers.mjs turns the approved list into a sudoers drop-in that visudo accepts, removes it when
 *    passwordless is off, and never installs a file visudo rejects;
 *  - the image's own default list (etc/skel) grants exactly its lines, with no blanket NOPASSWD: ALL;
 *  - the live image's service runs the prebuilt dist/ as the live user, never `npm run dev` or root;
 *  - `npm start` runs an existing build without rebuilding, and says so when there is none.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ROOT, ensureBuilt } from './helpers.mjs';
import { findVisudo, installSudoers, loadBroker } from '../../scripts/sync-sudoers.mjs';

const LIVE = path.join(ROOT, 'live-usb', 'config');
const SKEL_BROKER = path.join(LIVE, 'includes.chroot', 'etc', 'skel', '.neuroclaw', 'config', 'linux-privilege-broker.json');
const visudo = findVisudo();
const tmp = () => mkdtempSync(path.join(tmpdir(), 'nc-sudoers-'));
const sync = (args) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'sync-sudoers.mjs'), ...args], { cwd: ROOT, encoding: 'utf8' });

test('the live image ships passwordless on, with a small allowlist and nothing that is a shell', async () => {
  ensureBuilt();
  const broker = await loadBroker(ROOT);
  const s = broker.loadBrokerSettings(SKEL_BROKER);
  assert.equal(s.passwordless, true);
  assert.deepEqual(s.allowedCommands, ['/usr/bin/apt-get update', '/usr/bin/apt-get install -y *', '/usr/bin/systemctl restart NetworkManager', '/usr/bin/calamares']);
  const plan = broker.sudoersFor(s, 'user');
  assert.deepEqual(plan.skipped, []);
  assert.doesNotMatch(plan.content, /NOPASSWD:\s*ALL/);
  assert.equal(plan.content.split('\n').filter((l) => l.startsWith('user ALL=(root) NOPASSWD: ')).length, 4);
});

test('sync-sudoers writes a visudo-checked 0440 drop-in, and removes it when passwordless is turned off', { skip: !visudo && 'visudo is not installed' }, () => {
  ensureBuilt();
  const dir = tmp();
  const out = path.join(dir, 'neuroclaw');
  const r = sync(['--user', 'user', '--from', SKEL_BROKER, '--out', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(statSync(out).mode & 0o777, 0o440);
  const text = readFileSync(out, 'utf8');
  assert.match(text, /^user ALL=\(root\) NOPASSWD: \/usr\/bin\/apt-get update$/m);
  assert.match(text, /^user ALL=\(root\) NOPASSWD: \/usr\/bin\/calamares ""$/m);
  assert.equal(spawnSync(visudo, ['-c', '-f', out]).status, 0);

  const off = path.join(dir, 'off.json');
  writeFileSync(off, JSON.stringify({ ...JSON.parse(readFileSync(SKEL_BROKER, 'utf8')), passwordless: false }));
  const r2 = sync(['--user', 'user', '--from', off, '--out', out]);
  assert.equal(r2.status, 0, r2.stderr);
  assert.equal(existsSync(out), false);
});

test('a file visudo rejects is never installed; the old one stays', { skip: !visudo && 'visudo is not installed' }, () => {
  const dir = tmp();
  const out = path.join(dir, 'neuroclaw');
  writeFileSync(out, 'user ALL=(root) NOPASSWD: /usr/bin/apt-get update\n', { mode: 0o440 });
  assert.throws(() => installSudoers({ content: 'user ALL=(root NOPASSWD /usr/bin/apt-get update\n', granted: ['x'], skipped: [] }, { out, visudo }), /visudo rejected/);
  assert.equal(readFileSync(out, 'utf8'), 'user ALL=(root) NOPASSWD: /usr/bin/apt-get update\n');
});

test('sync-sudoers --print shows the grants and refuses to grant a shell', () => {
  ensureBuilt();
  const from = path.join(tmp(), 'b.json');
  writeFileSync(from, JSON.stringify({ passwordless: true, allowedCommands: ['/usr/bin/apt-get update', '/bin/bash /home/user/x.sh'] }));
  const r = sync(['--user', 'zach', '--from', from, '--print']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^zach ALL=\(root\) NOPASSWD: \/usr\/bin\/apt-get update$/m);
  assert.doesNotMatch(r.stdout, /bash/);
  assert.match(r.stderr, /not granted.*\/bin\/bash/);
  assert.notEqual(sync(['--user', 'root', '--from', from, '--print']).status, 0);
});

test('the live image runs the prebuilt baseline as the live user, and the build hook fails without it', () => {
  const unit = readFileSync(path.join(LIVE, 'includes.chroot', 'etc', 'systemd', 'system', 'neuroclaw.service'), 'utf8');
  assert.match(unit, /^User=user$/m);
  assert.match(unit, /^ExecStart=\/usr\/bin\/node \/opt\/neuroclaw\/dist\/interface\/main\.js web 7861$/m);
  assert.doesNotMatch(unit, /^ExecStart=.*\bnpm\b/m);
  assert.doesNotMatch(unit, /^User=root$/m);
  assert.equal(existsSync(path.join(LIVE, 'includes.chroot', 'etc', 'systemd', 'system', 'neuroclaw-dev.service')), false);
  const hook = readFileSync(path.join(LIVE, 'hooks', 'live', '0100-neuroclaw-setup.hook.chroot'), 'utf8');
  assert.match(hook, /dist\/interface\/main\.js native\/target\/neuroclaw-window/);
  assert.match(hook, /exit 1/);
  assert.match(hook, /sync-sudoers\.mjs --user user/);
  assert.match(readFileSync(path.join(ROOT, 'live-usb', 'build.sh'), 'utf8'), /--bootappend-live "[^"]*\bnoroot\b/);
  assert.match(readFileSync(path.join(LIVE, 'package-lists', 'neuroclaw.list.chroot'), 'utf8'), /^sudo$/m);
});

test('npm start runs an existing build without rebuilding, and refuses clearly when there is none', () => {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.start, 'node scripts/start.mjs');
  assert.equal(pkg.scripts.dev, 'node scripts/dev.mjs');
  const src = readFileSync(path.join(ROOT, 'scripts', 'start.mjs'), 'utf8');
  assert.doesNotMatch(src, /spawn[^\n]*(build-backend|update-check|tsc)/);
  // A copy with no dist/ next to it: exits 1 and says how to build, instead of building.
  const dir = tmp();
  mkdirSync(path.join(dir, 'scripts'));
  for (const f of ['start.mjs', 'sudo-drop.mjs']) copyFileSync(path.join(ROOT, 'scripts', f), path.join(dir, 'scripts', f));
  const r = spawnSync(process.execPath, [path.join(dir, 'scripts', 'start.mjs')], { cwd: dir, encoding: 'utf8', timeout: 20_000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /has not been built/);
  assert.equal(existsSync(path.join(dir, 'dist')), false);
});
