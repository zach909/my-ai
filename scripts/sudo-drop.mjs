/**
 * sudo-drop.mjs -- make `sudo npm run app` (and the other start scripts) safe.
 *
 * Started as root through sudo, NeuroClaw does not stay root: it starts itself
 * again as the person who typed sudo (SUDO_USER), with that person's home,
 * config, display, sound and session bus, before anything is built or written.
 * So no file in the checkout or the home folder ends up owned by root, and the
 * AI never runs as root. Root is not kept around in a helper either: a
 * command that needs it goes through Settings > Access > Administrator
 * commands (models && skills/core/linux-privilege-broker.ts), which asks for
 * the password through the OS every time -- or, with passwordless on, runs
 * only the exact lines an administrator granted in /etc/sudoers.d/neuroclaw
 * (scripts/sync-sudoers.mjs).
 *
 * Started as root without sudo (a root login, a container), there is nobody
 * to drop to: it keeps running and warns, once, what that means.
 * Node built-ins only; the switch uses util-linux's runuser (keeps the
 * person's groups) and falls back to Node's own uid/gid spawn.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** The /etc/passwd entry for a uid, or null. */
export function passwdEntry(uid, passwd = '/etc/passwd') {
  try {
    for (const line of readFileSync(passwd, 'utf8').split('\n')) {
      const f = line.split(':');
      if (f.length >= 7 && Number(f[2]) === uid) return { name: f[0], uid, gid: Number(f[3]), home: f[5], shell: f[6] };
    }
  } catch { /* no passwd: fall back to sudo's variables */ }
  return null;
}

/**
 * What to run as, when this process is root started by sudo; null when no switch is needed.
 * Pure: everything it looks at is passed in, so tests can try any situation.
 */
export function sudoTarget({ uid, env, passwd = '/etc/passwd', exists = existsSync, list = (d) => { try { return readdirSync(d); } catch { return []; } } }) {
  if (uid !== 0) return null;
  const sudoUid = Number(env.SUDO_UID);
  if (!env.SUDO_UID || !Number.isInteger(sudoUid) || sudoUid === 0) return { refuse: true };
  const pw = passwdEntry(sudoUid, passwd);
  const user = pw?.name ?? env.SUDO_USER;
  const gid = pw?.gid ?? Number(env.SUDO_GID);
  const home = pw?.home ?? (user ? `/home/${user}` : null);
  if (!user || !Number.isInteger(gid) || !home) return { refuse: true };

  const next = {};
  for (const [k, v] of Object.entries(env)) {
    if (k.startsWith('SUDO_') || k === 'MAIL') continue;
    // npm under sudo points its cache and config at /root; the person's own npm must not write there.
    if (typeof v === 'string' && (v === '/root' || v.startsWith('/root/'))) continue;
    next[k] = v;
  }
  Object.assign(next, { HOME: home, USER: user, LOGNAME: user, NEUROCLAW_STARTED_WITH_SUDO: '1' });
  if (pw?.shell) next.SHELL = pw.shell;
  // sudo resets the session's variables: find the person's display, sound and bus again where their session keeps them.
  const run = `/run/user/${sudoUid}`;
  if (exists(run)) {
    next.XDG_RUNTIME_DIR = run;
    if (!next.DBUS_SESSION_BUS_ADDRESS && exists(`${run}/bus`)) next.DBUS_SESSION_BUS_ADDRESS = `unix:path=${run}/bus`;
    if (!next.WAYLAND_DISPLAY) { const w = list(run).find((f) => /^wayland-\d+$/.test(f)); if (w) next.WAYLAND_DISPLAY = w; }
    if (!next.XAUTHORITY) { const x = list(run).find((f) => f.startsWith('.mutter-Xwaylandauth.') || f === 'xauth' || f.startsWith('xauth_')); if (x) next.XAUTHORITY = `${run}/${x}`; }
  }
  if (!next.DISPLAY) { const x = list('/tmp/.X11-unix').find((f) => /^X\d+$/.test(f)); if (x) next.DISPLAY = `:${x.slice(1)}`; }
  if (!next.XAUTHORITY && exists(path.join(home, '.Xauthority'))) next.XAUTHORITY = path.join(home, '.Xauthority');
  return { user, uid: sudoUid, gid, home, env: next };
}

function runuserPath() {
  for (const p of ['/usr/sbin/runuser', '/sbin/runuser', '/usr/bin/runuser']) if (existsSync(p)) return p;
  return null;
}

/**
 * Call first thing in a start script. Returns normally when nothing needs to change; otherwise runs this
 * same script again as the sudo user and exits with its exit code (or exits with an explanation).
 */
export function dropSudo(script, args = process.argv.slice(2), tag = '[app]') {
  if (process.platform !== 'linux' || typeof process.getuid !== 'function') return;
  const target = sudoTarget({ uid: process.getuid(), env: process.env });
  if (!target) return;
  if (target.refuse) {
    // A root login (no sudo): there is nobody to switch to. Say what that means rather than stop working.
    console.warn(`${tag} running as root without sudo: the AI has root's rights here. Start it as your own user (npm run app)`);
    console.warn(`${tag} or with sudo, which switches back to you; commands that need root go through Settings > Access > Administrator commands.`);
    return;
  }
  console.log(`${tag} started with sudo: running as ${target.user}, not root. Root-only commands ask for your password in Settings > Access.`);
  const runuser = runuserPath();
  const envArgs = Object.entries(target.env).map(([k, v]) => `${k}=${v}`);
  const r = runuser
    ? spawnSync(runuser, ['-u', target.user, '--', '/usr/bin/env', '-i', ...envArgs, process.execPath, script, ...args], { stdio: 'inherit' })
    : spawnSync(process.execPath, [script, ...args], { stdio: 'inherit', uid: target.uid, gid: target.gid, env: target.env, cwd: process.cwd() });
  if (r.error) { console.error(`${tag} could not switch to ${target.user}: ${r.error.message}`); process.exit(1); }
  process.exit(r.status ?? 1);
}
