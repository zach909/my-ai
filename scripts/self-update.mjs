#!/usr/bin/env node
/**
 * self-update.mjs -- the app keeps itself up to date (a git checkout on `main`, the way `node --run app` runs it).
 *
 * Two halves, so an update never slows a start and never moves code out from under a running engine:
 *
 *   prepare  while the app is open (a minute after it starts, then every 6 hours; scripts/desktop-launcher.mjs):
 *            fetch main, unpack the new version next to the old one, build it there and start its engine once on an
 *            empty data folder. Only a version whose engine came up and served the home page is marked ready.
 *            Nothing the app is using is touched.
 *   apply    at the next start, before the engine runs: fast-forward the checkout, switch dist/ (and the window
 *            program when it changed) to the prepared one, and start again as the new version.
 *
 * If the new version still does not come up, the old one is put back, started, and that version is not tried again.
 * Edits made by hand stay: git refuses the fast-forward when an incoming change touches the same file, and then
 * nothing changes. Commits of your own, or another branch than main, are left alone too.
 *
 * Off: Settings > Updates > "Update by itself", or NEUROCLAW_SELF_UPDATE=0. (NEUROCLAW_AUTO_UPDATE=0 is the older
 * switch for the pull that `node --run dev` and `node --run RSI` do at start; the app always sets it.)
 * An installed package (.deb) has no checkout and is not touched: replacing it needs an administrator.
 *
 *   node scripts/self-update.mjs             check and prepare now, and say what happened
 *   node scripts/self-update.mjs --status    what the last check found
 *
 * The unpacked version lives in <git folder>/neuroclaw-update, what happened in ~/.neuroclaw/self-update.json.
 * Built-ins only.
 */
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { homedir, setPriority, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BRANCH = 'main';
const WINDOW = path.join('native', 'target', 'neuroclaw-window');
const FIRST_CHECK_MS = 60_000;
const CHECK_EVERY_MS = 6 * 60 * 60_000;
/** What a freshly updated start exits with when the new version did not come up. */
export const DID_NOT_START = 75;

export const defaultDataDir = (env = process.env) => (env.CORONA_DATA_DIR ? path.resolve(env.CORONA_DATA_DIR) : path.join(homedir(), '.neuroclaw'));
const readJson = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };
const writeJson = (file, v) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(`${file}.tmp`, `${JSON.stringify(v, null, 2)}\n`); renameSync(`${file}.tmp`, file); };
function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function git(root, args, timeout = 60_000) {
  const r = spawnSync('git', args, {
    cwd: root, encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024,
    // Never stop to ask for a password: nobody is there to answer.
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || 'ssh -o BatchMode=yes' },
  });
  return { ok: r.status === 0, out: String(r.stdout ?? '').trim(), err: String(r.stderr ?? r.error?.message ?? '').trim() };
}

/** Is updating by itself switched on? */
export function selfUpdateOn(dataDir = defaultDataDir(), env = process.env) {
  if (env.NEUROCLAW_SELF_UPDATE === '0') return false;
  const s = readJson(env.NEUROCLAW_SETTINGS_FILE || path.join(dataDir, 'config', 'settings.json'));
  return s?.updates?.automatic !== false;
}

/** Where this checkout keeps the prepared version, or null when `root` is not the top of a git checkout. */
function places(root) {
  if (!existsSync(path.join(root, '.git'))) return null;
  const g = git(root, ['rev-parse', '--absolute-git-dir']);
  if (!g.ok) return null;
  const dir = path.join(g.out, 'neuroclaw-update');
  return { dir, stage: path.join(dir, 'stage'), ready: path.join(dir, 'ready.json'), lock: path.join(dir, 'lock.json'), previous: path.join(dir, 'previous') };
}

export const readStatus = (dataDir = defaultDataDir()) => readJson(path.join(dataDir, 'self-update.json'));
function say(dataDir, change) {
  const next = { ...readStatus(dataDir), ...change };
  try { writeJson(path.join(dataDir, 'self-update.json'), next); } catch { /* the status is only information */ }
  return next;
}

const count = (n) => `${n} change${n === 1 ? '' : 's'}`;

/** Start the engine of the version in `dir` on an empty data folder and ask it for the home page. Resolves '' when it answers, or what went wrong. */
export async function tryEngine(dir, timeoutMs = 180_000) {
  const T = await import(pathToFileURL(path.join(dir, 'dist', 'interface', 'platform', 'embedded-transport.js')).href);
  const home = mkdtempSync(path.join(tmpdir(), 'nc-update-check-'));
  let log = '';
  const child = spawn(process.execPath, ['dist/interface/main.js', 'embedded'], {
    cwd: dir, stdio: ['pipe', 'pipe', 'pipe'],
    // Its own empty home, no model to load, and no git: this copy must not reach the person's data or repository.
    env: { ...process.env, HOME: home, CORONA_DATA_DIR: path.join(home, 'data'), NEUROCLAW_SETTINGS_FILE: '', GIT_DIR: path.join(home, 'no-git'), NEUROCLAW_OPEN_MODEL: 'off', NEUROCLAW_AUTO_UPDATE: '0', NEUROCLAW_SELF_UPDATE: '0' },
  });
  try {
    return await new Promise((resolve) => {
      const timer = setTimeout(() => resolve('its engine did not answer in time'), timeoutMs);
      const done = (v) => { clearTimeout(timer); resolve(v); };
      child.on('error', (e) => done(`its engine could not be started (${e.message})`));
      child.on('exit', (code) => done(`its engine stopped while starting (exit code ${code}): ${(log.match(/^\w*Error\b.*$/m)?.[0] ?? log.trim().split('\n').pop()).slice(0, 300)}`));
      child.stdin.on('error', () => { /* it ended; 'exit' says so */ });
      child.stderr.on('data', (d) => { log = (log + d).slice(-4000); });
      child.stdout.setEncoding('utf8');
      let rest = '';
      child.stdout.on('data', (chunk) => {
        const lines = (rest + chunk).split('\n');
        rest = lines.pop();
        for (const line of lines) {
          const m = T.decodeResponseLine(line);
          if (m?.kind === 'READY') child.stdin.write(`${T.encodeRequestLine(1, { method: 'GET', target: '/', headers: { Accept: 'text/html' }, body: Buffer.alloc(0) })}\n`);
          else if (m?.kind === 'FAILED') done('its engine said it could not start');
          else if (m?.id === 1) done(m.kind === 'R' && m.response.status === 200 ? '' : 'its home page did not open');
        }
      });
    });
  } finally {
    child.removeAllListeners('exit');
    if (child.exitCode === null && child.signalCode === null) { const gone = new Promise((r) => child.once('exit', r)); child.kill('SIGKILL'); await gone; }
    rmSync(home, { recursive: true, force: true });
  }
}

/** Look for a newer main and get it ready. Changes nothing the app runs from. Resolves the new status. */
export async function prepare({ root, dataDir = defaultDataDir(), check = tryEngine }) {
  const p = places(root);
  const result = (state, message, more = {}) => say(dataDir, { state, message, commit: null, checkedAt: new Date().toISOString(), ...more });
  if (!p) return result('unavailable', 'This copy is not a git checkout, so it cannot update itself.');
  const branch = git(root, ['symbolic-ref', '--short', 'HEAD']).out;
  if (branch !== BRANCH) return result('unavailable', `This copy is on ${branch ? `the branch "${branch}"` : 'no branch'}. Only "${BRANCH}" updates itself.`);
  const holder = readJson(p.lock);
  if (holder && holder.pid !== process.pid && alive(holder.pid)) return readStatus(dataDir);
  mkdirSync(p.dir, { recursive: true });
  writeJson(p.lock, { pid: process.pid });
  try {
    const fetched = git(root, ['fetch', '--no-tags', 'origin', `+refs/heads/${BRANCH}:refs/remotes/origin/${BRANCH}`], 10 * 60_000);
    if (!fetched.ok) return result('problem', `Could not reach the repository: ${fetched.err.split('\n')[0] || 'no answer'}`);
    const commit = git(root, ['rev-parse', `origin/${BRANCH}`]).out;
    if (git(root, ['merge-base', '--is-ancestor', commit, 'HEAD']).ok) {
      rmSync(p.ready, { force: true });
      return result('current', 'You have the newest version.');
    }
    if (!git(root, ['merge-base', '--is-ancestor', 'HEAD', commit]).ok) return result('unavailable', 'This copy has commits of its own that are not on GitHub, so it does not update itself.');
    const changes = Number(git(root, ['rev-list', '--count', '--first-parent', `HEAD..${commit}`]).out) || 1;
    const readyNow = () => result('ready', `A new version is ready (${count(changes)}). It starts the next time you open NeuroClaw.`, { commit });
    if (readJson(p.ready)?.commit === commit && existsSync(path.join(p.stage, 'dist'))) return readyNow();
    if (readStatus(dataDir)?.skip === commit) return result('problem', 'The newest version did not work here, so this one stays until there is a newer one.');

    const bad = (why) => { rmSync(p.stage, { recursive: true, force: true }); return result('problem', `The newest version was not installed: ${why}.`, { skip: commit }); };
    rmSync(p.ready, { force: true });
    rmSync(p.stage, { recursive: true, force: true });
    mkdirSync(p.stage, { recursive: true });
    // A plain unpack (no second worktree to register or clean up).
    const tar = path.join(p.dir, 'stage.tar');
    const packed = git(root, ['archive', '--format=tar', '-o', tar, commit], 5 * 60_000);
    const unpacked = packed.ok ? spawnSync('tar', ['-xf', tar, '-C', p.stage], { encoding: 'utf8' }) : null;
    rmSync(tar, { force: true });
    // Not the version's fault (a full disk, say), so it is tried again at the next check.
    if (!packed.ok || unpacked.status !== 0) { rmSync(p.stage, { recursive: true, force: true }); return result('problem', `Could not unpack the new version: ${(packed.err || unpacked?.stderr || '').split('\n')[0] || 'tar failed'}`); }
    // The same build tools the checkout uses, when it has any installed; without them the build gets the compiler itself.
    if (existsSync(path.join(root, 'node_modules')) && !existsSync(path.join(p.stage, 'node_modules'))) symlinkSync(path.join(root, 'node_modules'), path.join(p.stage, 'node_modules'));
    const built = spawnSync(process.execPath, ['scripts/build-backend.mjs'], { cwd: p.stage, encoding: 'utf8', timeout: 15 * 60_000 });
    if (built.status !== 0) return bad('it does not build');
    // The window program too, when its source changed and this computer runs one built from this checkout.
    if (existsSync(path.join(root, WINDOW)) && !git(root, ['diff', '--quiet', 'HEAD', commit, '--', 'native/host', 'native/lib.rs']).ok) {
      const w = spawnSync(process.execPath, ['scripts/build-window-host.mjs'], { cwd: p.stage, encoding: 'utf8', timeout: 15 * 60_000 });
      if (w.status !== 0) return bad('its window program does not build');
    }
    const why = await check(p.stage);
    if (why) return bad(why);
    writeJson(p.ready, { commit, changes });
    return readyNow();
  } finally { rmSync(p.lock, { force: true }); }
}

/** Is something running from this checkout's dist/ right now? Then it is no time to switch it. */
async function inUse(dataDir, port) {
  if (alive(readJson(path.join(dataDir, 'launcher.json'))?.launcherPid)) return 'window';
  // Any answer at all counts, a password page too.
  try { await fetch(`http://127.0.0.1:${port}/api/status`, { signal: AbortSignal.timeout(1500) }); return 'server'; } catch (e) { return e.name === 'TimeoutError' ? 'server' : ''; }
}

/** Put `from` in the place of `to`; what was there goes to `keep`. */
function swapIn(from, to, keep) {
  rmSync(keep, { recursive: true, force: true });
  mkdirSync(path.dirname(keep), { recursive: true });
  if (existsSync(to)) renameSync(to, keep);
  try { mkdirSync(path.dirname(to), { recursive: true }); renameSync(from, to); } catch (e) { if (existsSync(keep)) renameSync(keep, to); throw e; }
}

/** Switch to the prepared version, if there is one and nothing is running. Resolves true when the caller should start again as the new version (handOver). */
export async function applyReady({ root, dataDir = defaultDataDir(), port = 7861, env = process.env, log = () => {} }) {
  if (env.NEUROCLAW_JUST_UPDATED || !selfUpdateOn(dataDir, env)) return false;
  const p = places(root);
  const ready = p && readJson(p.ready);
  if (!ready || alive(readJson(p.lock)?.pid)) return false;
  const drop = () => { rmSync(p.ready, { force: true }); rmSync(p.stage, { recursive: true, force: true }); };
  const head = git(root, ['rev-parse', 'HEAD']).out;
  if (!existsSync(path.join(p.stage, 'dist'))) { drop(); return false; }
  if (git(root, ['symbolic-ref', '--short', 'HEAD']).out !== BRANCH) return false;
  // Pulled by hand since, past the prepared version: that one is old news now.
  if (head !== ready.commit && git(root, ['merge-base', '--is-ancestor', ready.commit, 'HEAD']).ok) { drop(); return false; }
  const busy = await inUse(dataDir, port);
  if (busy) {
    if (busy === 'server') say(dataDir, { message: `A new version is ready (${count(ready.changes)}). It waits because NeuroClaw also runs in the background here (AI OS mode, or node --run RSI). Stop that, then open NeuroClaw again.` });
    return false;
  }

  // Written first: if the power goes halfway, the next start finishes the switch and still knows the way back.
  const from = ready.from ?? head;
  writeJson(p.ready, { ...ready, from });
  const merged = git(root, ['merge', '--ff-only', ready.commit], 5 * 60_000);
  if (!merged.ok) {
    log(`update: git did not take it, staying on this version: ${merged.err.split('\n')[0]}`);
    drop();
    say(dataDir, { state: 'problem', message: 'The new version changes files you have also changed here, so it was not installed. Your changes are untouched.', commit: null });
    return false;
  }
  rmSync(p.previous, { recursive: true, force: true });
  mkdirSync(p.previous, { recursive: true });
  writeJson(path.join(p.previous, 'from.json'), { from, commit: ready.commit });
  try {
    const dist = path.join(root, 'dist');
    // Code changed or added by hand is not in the prepared build, so then it is built here, with those files.
    const own = git(root, ['status', '--porcelain', '-uall']).out.split('\n').some((l) => /\.(ts|js|mjs)"?$/.test(l));
    if (own) {
      if (existsSync(dist)) cpSync(dist, path.join(p.previous, 'dist'), { recursive: true });
      const built = spawnSync(process.execPath, ['scripts/build-backend.mjs'], { cwd: root, encoding: 'utf8', timeout: 15 * 60_000 });
      if (built.status !== 0) throw new Error('it does not build together with the code you changed here');
    } else swapIn(path.join(p.stage, 'dist'), dist, path.join(p.previous, 'dist'));
    const win = path.join(p.stage, WINDOW);
    if (existsSync(win)) {
      swapIn(win, path.join(root, WINDOW), path.join(p.previous, 'neuroclaw-window'));
      const now = new Date();
      utimesSync(path.join(root, WINDOW), now, now); // newer than the sources git just wrote, so nothing rebuilds it
    }
  } catch (e) {
    log(`update: ${e.message}; going back`);
    rollBack({ root, dataDir, why: e.message, log });
    drop();
    return false;
  }
  drop();
  say(dataDir, { state: 'updated', message: `NeuroClaw updated itself (${count(ready.changes)}).`, commit: ready.commit, updatedAt: new Date().toISOString() });
  log(`updated to ${ready.commit.slice(0, 8)} (${count(ready.changes)})`);
  return true;
}

/** Put the version from before the last update back. */
export function rollBack({ root, dataDir = defaultDataDir(), why = 'it did not start', log = () => {} }) {
  const p = places(root);
  const was = p && readJson(path.join(p.previous, 'from.json'));
  if (!was) return false;
  // --keep: like the fast-forward, it refuses rather than touch a file changed by hand.
  const back = git(root, ['rev-parse', 'HEAD']).out === was.commit && git(root, ['reset', '--keep', was.from], 5 * 60_000);
  if (!back || !back.ok) { log('update: could not go back to the version before'); return false; }
  const oldDist = path.join(p.previous, 'dist');
  if (existsSync(oldDist)) { rmSync(path.join(root, 'dist'), { recursive: true, force: true }); renameSync(oldDist, path.join(root, 'dist')); }
  const oldWindow = path.join(p.previous, 'neuroclaw-window');
  if (existsSync(oldWindow)) { const now = new Date(); renameSync(oldWindow, path.join(root, WINDOW)); utimesSync(path.join(root, WINDOW), now, now); }
  rmSync(p.previous, { recursive: true, force: true });
  say(dataDir, { state: 'problem', message: `The newest version was taken off again: ${why}. The version from before is back.`, commit: null, skip: was.commit });
  log('went back to the version from before the update');
  return true;
}

/** Run `script` again, now as the new version, in the place of this process. If that version does not come up, go back and run the old one. Resolves the exit code. */
export async function handOver({ root, dataDir = defaultDataDir(), script, args = [], env = process.env, log = () => {} }) {
  let child = null;
  // Ctrl+C reaches the child by itself (same terminal); a stop signal is passed on.
  process.on('SIGINT', () => {});
  process.on('SIGTERM', () => { child?.kill('SIGTERM'); });
  const run = (more) => new Promise((resolve) => {
    child = spawn(process.execPath, [script, ...args], { cwd: process.cwd(), stdio: 'inherit', env: { ...env, ...more } });
    child.on('error', () => resolve(DID_NOT_START));
    child.on('exit', (code) => resolve(code ?? 0));
  });
  const code = await run({ NEUROCLAW_JUST_UPDATED: '1' });
  if (code !== DID_NOT_START) return code;
  rollBack({ root, dataDir, log });
  return run({ NEUROCLAW_JUST_UPDATED: '' });
}

/** While the app is open: check a minute after the start and every 6 hours, in a process of its own at the lowest priority. */
export function keepChecking({ root, dataDir = defaultDataDir(), env = process.env }) {
  if (env.NEUROCLAW_SELF_UPDATE === '0' || !places(root)) return;
  const check = () => {
    if (!selfUpdateOn(dataDir, env)) return; // read each time, so the switch in Settings works at once
    try {
      mkdirSync(path.join(dataDir, 'logs'), { recursive: true });
      const out = openSync(path.join(dataDir, 'logs', 'self-update.log'), 'w');
      const child = spawn(process.execPath, [path.join(HERE, 'self-update.mjs')], { cwd: root, stdio: ['ignore', out, out], windowsHide: true, env });
      closeSync(out);
      child.on('error', () => { /* tried again at the next check */ });
      child.unref();
    } catch { /* tried again at the next check */ }
  };
  setTimeout(check, FIRST_CHECK_MS).unref();
  setInterval(check, CHECK_EVERY_MS).unref();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--status')) console.log(readStatus()?.message ?? 'No check was made yet.');
  else {
    try { setPriority(19); } catch { /* at normal priority then */ }
    console.log((await prepare({ root: path.resolve(HERE, '..') }))?.message ?? 'Another check is running.');
  }
}
