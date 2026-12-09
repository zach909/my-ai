/**
 * `sudo npm run app`: NeuroClaw starts itself again as the person who typed sudo (scripts/sudo-drop.mjs), with
 * their home, display and session bus, before anything is built or written. The end-to-end case needs root and
 * is skipped otherwise.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sudoTarget, passwdEntry } from '../../scripts/sudo-drop.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('no switch when not root; a root login without sudo has nobody to switch to', () => {
  assert.equal(sudoTarget({ uid: 1000, env: { SUDO_UID: '1000' } }), null);
  assert.deepEqual(sudoTarget({ uid: 0, env: {} }), { refuse: true });
  assert.deepEqual(sudoTarget({ uid: 0, env: { SUDO_UID: '0', SUDO_USER: 'root' } }), { refuse: true });
});

test("under sudo: the person's own home, user, display, sound and bus; nothing pointing at /root; no SUDO_ variables", () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'nc-passwd-'));
  const passwd = path.join(dir, 'passwd');
  writeFileSync(passwd, 'root:x:0:0:root:/root:/bin/bash\nzach:x:1000:1000:Zach:/home/zach:/bin/bash\n');
  const files = { '/run/user/1000': ['bus', 'wayland-0', '.mutter-Xwaylandauth.ABC123', 'pulse'], '/tmp/.X11-unix': ['X0'] };
  const t = sudoTarget({
    uid: 0, passwd,
    env: { SUDO_UID: '1000', SUDO_GID: '1000', SUDO_USER: 'zach', SUDO_COMMAND: '/usr/bin/npm run app', HOME: '/root', npm_config_cache: '/root/.npm', PATH: '/usr/bin:/bin', TERM: 'xterm' },
    exists: (p) => p === '/run/user/1000' || p === '/run/user/1000/bus',
    list: (d) => files[d] ?? [],
  });
  assert.equal(t.user, 'zach');
  assert.equal(t.uid, 1000);
  assert.equal(t.gid, 1000);
  assert.equal(t.env.HOME, '/home/zach');
  assert.equal(t.env.USER, 'zach');
  assert.equal(t.env.XDG_RUNTIME_DIR, '/run/user/1000');
  assert.equal(t.env.DBUS_SESSION_BUS_ADDRESS, 'unix:path=/run/user/1000/bus');
  assert.equal(t.env.WAYLAND_DISPLAY, 'wayland-0');
  assert.equal(t.env.DISPLAY, ':0');
  assert.equal(t.env.XAUTHORITY, '/run/user/1000/.mutter-Xwaylandauth.ABC123');
  assert.equal(t.env.PATH, '/usr/bin:/bin');
  assert.equal(t.env.npm_config_cache, undefined, 'npm is not pointed at /root');
  assert.ok(!Object.keys(t.env).some((k) => k.startsWith('SUDO_')));
  assert.equal(passwdEntry(1000, passwd).home, '/home/zach');
});

const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
const nobody = isRoot ? passwdEntry(65534) : null;
test('end to end, as root under sudo: the script really runs again as that user, and what it writes is theirs', { skip: !isRoot ? 'needs root' : !nobody ? 'no "nobody" user' : false }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'nc-sudo-e2e-'));
  chmodSync(dir, 0o777);
  const script = path.join(dir, 'probe.mjs');
  writeFileSync(script, [
    `import { dropSudo } from ${JSON.stringify(path.join(ROOT, 'scripts', 'sudo-drop.mjs'))};`,
    `import { writeFileSync } from 'node:fs';`,
    `dropSudo(new URL(import.meta.url).pathname, process.argv.slice(2), '[probe]');`,
    `writeFileSync(${JSON.stringify(path.join(dir, 'out.txt'))}, 'x');`,
    `console.log(JSON.stringify({ uid: process.getuid(), home: process.env.HOME, sudo: process.env.NEUROCLAW_STARTED_WITH_SUDO, user: process.env.USER }));`,
  ].join('\n'));
  chmodSync(script, 0o644);
  const r = spawnSync(process.execPath, [script], { encoding: 'utf8', env: { ...process.env, SUDO_UID: '65534', SUDO_GID: String(nobody.gid), SUDO_USER: nobody.name, HOME: '/root' } });
  assert.equal(r.status, 0, r.stderr);
  const line = r.stdout.trim().split('\n').pop();
  const out = JSON.parse(line);
  assert.equal(out.uid, 65534, 'running as the sudo user, not root');
  assert.equal(out.home, nobody.home);
  assert.equal(out.sudo, '1');
  assert.equal(statSync(path.join(dir, 'out.txt')).uid, 65534, 'files it writes belong to that user, not root');
  assert.match(r.stdout, /started with sudo: running as/);
});

