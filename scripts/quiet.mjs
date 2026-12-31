#!/usr/bin/env node
/**
 * quiet.mjs -- `--quiet` for the run commands: start in the background, print nothing more, keep running after the
 * terminal is closed.
 *
 *   node --run app -- --quiet          (or: node scripts/app.mjs --quiet)
 *   node --run app -- --stop           stop it again (for the app, Quit in NeuroClaw's top bar icon does the same)
 *   node --run background           what is running in the background, with its log file
 *   node --run stop                 stop everything that was started with --quiet
 *
 * How: the command starts a second copy of itself without --quiet, detached in its own session (setsid on Linux and
 * macOS, no console window on Windows), with no terminal attached: stdin is empty, and stdout and stderr go to
 * ~/.neuroclaw/logs/<command>.log. The first copy prints one line (where the log is, how to stop it) and exits, so
 * the terminal is free and closing it sends the background copy no hangup. Everything the command itself starts (the
 * engine, the window, training workers) is in that copy's process group, so stopping it stops all of them.
 * A record in ~/.neuroclaw/background/<command>.json says what is running; a second `--quiet` start of the same
 * command while it runs only says so.
 *
 * Opens no browser and no window of its own. Node built-ins only.
 */
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const QUIET_FLAGS = new Set(['--quiet']);

export function dataDir(env = process.env) { return env.CORONA_DATA_DIR || path.join(homedir(), '.neuroclaw'); }
const recordDir = (env) => path.join(dataDir(env), 'background');

/** A command's name as a file name: "train:auto" -> "train-auto". */
export function slug(name) { return String(name).replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '') || 'run'; }

/** What was asked for on the command line: { quiet, stop }. */
export function asked(argv = process.argv.slice(2)) {
  return { quiet: argv.some((a) => QUIET_FLAGS.has(a)), stop: argv.includes('--stop') };
}

/** The arguments the background copy gets: the same, without the quiet flag. */
export function backgroundArgs(argv) { return argv.filter((a) => !QUIET_FLAGS.has(a)); }

function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function readRecord(file) { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } }

/** Every background run that is still alive (dead records are cleaned up on the way). */
export function running(env = process.env) {
  const dir = recordDir(env);
  let names = [];
  try { names = readdirSync(dir).filter((n) => n.endsWith('.json')); } catch { return []; }
  const out = [];
  for (const n of names) {
    const file = path.join(dir, n);
    const r = readRecord(file);
    if (r && alive(r.pid)) out.push({ ...r, file });
    else rmSync(file, { force: true });
  }
  return out;
}

/** How to stop `name` again, as the person would type it. */
function stopHint(name, env) {
  // `node --run <script>` names the script here.
  return env.NODE_RUN_SCRIPT_NAME ? `node --run ${env.NODE_RUN_SCRIPT_NAME} -- --stop` : `node ${path.relative(process.cwd(), process.argv[1]) || process.argv[1]} --stop`;
}

/** Stop one background run and everything it started (its whole process group). Resolves true when it is gone. */
export async function stopRun(rec) {
  const { pid } = rec;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else { try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ } } }
  // The app stops its engine on SIGTERM and gives it up to 8 s; after 12 s whatever is left is killed.
  for (let i = 0; i < 120 && alive(pid); i++) await new Promise((r) => setTimeout(r, 100));
  if (alive(pid) && process.platform !== 'win32') { try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } } }
  if (rec.file) rmSync(rec.file, { force: true });
  return !alive(pid);
}

/**
 * Call this at the top of a run command, before it does anything else:
 *
 *   await runQuietlyIfAsked({ name: 'app', self: import.meta.url });
 *
 * - Not asked for anything, or already the background copy: returns, and the command runs as usual.
 * - `--quiet`: starts the background copy, prints one line and exits this process.
 * - `--stop`: stops the background copy of this command and exits. With `passStop` the command handles `--stop`
 *   itself when nothing of its own is running in the background (the app's launcher has its own --stop).
 * `refuse`: a reason this command cannot run without a terminal (an interactive chat), said instead of starting.
 */
export async function runQuietlyIfAsked({ name, self = null, argv = process.argv.slice(2), env = process.env, passStop = false, refuse = null, extraHint = '' } = {}) {
  // Only for the command that was started, never for a file that merely imports it.
  if (self && !(process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(self))) return {};
  const inBackground = env.NEUROCLAW_QUIET === '1';
  const id = slug(name || env.npm_lifecycle_event || path.basename(process.argv[1] || 'run', '.mjs'));
  const file = path.join(recordDir(env), `${id}.json`);
  if (inBackground) {
    // The background copy: take the record off when it ends, so `node --run background` stays true.
    process.on('exit', () => { const r = readRecord(file); if (r && r.pid === process.pid) rmSync(file, { force: true }); });
    return { background: true };
  }
  const want = asked(argv);
  if (want.stop) {
    const rec = readRecord(file);
    if (rec && alive(rec.pid)) {
      const gone = await stopRun({ ...rec, file });
      console.log(gone ? `[${id}] stopped (it was running in the background, pid ${rec.pid}).` : `[${id}] could not stop pid ${rec.pid}.`);
      process.exit(gone ? 0 : 1);
    }
    rmSync(file, { force: true });
    if (passStop) return { stop: true };
    console.log(`[${id}] nothing of this is running in the background.`);
    process.exit(0);
  }
  if (!want.quiet) return {};
  if (refuse) { console.error(`[${id}] --quiet: ${refuse}`); process.exit(2); }

  const rec = readRecord(file);
  if (rec && alive(rec.pid)) {
    console.log(`[${id}] already running in the background (pid ${rec.pid}). Log: ${rec.log}  Stop: ${stopHint(id, env)}`);
    process.exit(0);
  }
  mkdirSync(recordDir(env), { recursive: true });
  const logs = path.join(dataDir(env), 'logs');
  mkdirSync(logs, { recursive: true });
  const log = path.join(logs, `${id}.log`);
  try { if (statSync(log).size > 5 * 1024 * 1024) rmSync(log); } catch { /* new log */ }
  const fd = openSync(log, 'a');
  writeFileSync(fd, `\n--- ${new Date().toISOString()} started in the background: ${[process.argv[1], ...backgroundArgs(argv)].join(' ')}\n`);
  const child = spawn(process.execPath, [...process.execArgv, process.argv[1], ...backgroundArgs(argv)], {
    cwd: process.cwd(), detached: true, windowsHide: true, stdio: ['ignore', fd, fd],
    env: { ...env, NEUROCLAW_QUIET: '1' },
  });
  closeSync(fd);
  const started = await new Promise((r) => { child.once('spawn', () => r(true)); child.once('error', (e) => r(e)); });
  if (started !== true) { console.error(`[${id}] could not start in the background: ${started.message}`); process.exit(1); }
  writeFileSync(file, `${JSON.stringify({ name: id, pid: child.pid, log, command: [process.argv[1], ...backgroundArgs(argv)], cwd: process.cwd(), at: new Date().toISOString() }, null, 2)}\n`);
  child.unref();
  console.log(`[${id}] running in the background (pid ${child.pid}); you can close this terminal. Log: ${log}  Stop: ${stopHint(id, env)}${extraHint}`);
  process.exit(0);
}

// `node scripts/quiet.mjs` (node --run background): list; `--stop-all` (node --run stop): stop them all.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const list = running();
  if (process.argv.includes('--stop-all')) {
    if (!list.length) console.log('Nothing is running in the background.');
    for (const r of list) console.log(`${r.name}: ${(await stopRun(r)) ? 'stopped' : `could not stop pid ${r.pid}`}`);
  } else if (!list.length) console.log('Nothing is running in the background. Start a run command with --quiet, e.g. node --run app -- --quiet');
  else for (const r of list) console.log(`${r.name}  pid ${r.pid}  since ${r.at}\n  log: ${r.log}`);
}
