/**
 * KOS apps into AIs, from the command line.
 *
 *   node training/kos-apps/convert.mjs convert calculator --kos ../kernal-os     record, teach, examine, keep if it is good
 *   node training/kos-apps/convert.mjs convert --all --kos ../kernal-os          every app, one per CPU core; goes on where it stopped
 *   node training/kos-apps/convert.mjs learn my-app sessions.jsonl               any other app, from sessions recorded in the same form
 *   bun training/kos-apps/convert.mjs play calculator                           use it in a terminal (Ctrl-Q leaves)
 *   bun training/kos-apps/convert.mjs press calculator 1 + 2 enter              the same without a terminal: keys in, last screen out
 *   bun training/kos-apps/convert.mjs list                                      what is converted, and how well
 *
 * Teaching goes twice as fast under node as under bun; using a converted app is quick in both.
 * --kos is a checkout of zach909/kernal-os; its suite/record.py plays the app and writes the sessions down.
 * --dir DIR (default .neuroclaw/kos-apps), --minutes 2 of teaching an app at most, --sessions 160 recorded, --jobs N, --again.
 *
 * An app is kept only when, on recorded sessions it never saw, it draws more screens exactly right than saying "nothing
 * changes", and at least as many as a list of every screen and key in its lessons. Otherwise only its result is written down.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppWorld, measure, readSessions, split, teach, toRows } from './world.mjs';

const NAME = /^[a-z0-9][a-z0-9-]*$/;
export const worldFile = (dir, app) => join(dir, `${checked(app)}.world`);
const resultFile = (dir, app) => join(dir, `${checked(app)}.json`);
function checked(app) { if (!NAME.test(app ?? '')) throw new Error(`"${app}" is not an app name`); return app; }

/** Is it good enough to keep? See the top. */
export const goodEnough = (m) => m.screens > m.still && m.screens >= m.table;

export function convertApp(app, { kos, recording, dir, minutes = 2, sessions = 160, log } = {}) {
  mkdirSync(dir, { recursive: true });
  const rec = join(dir, `${checked(app)}.jsonl.part`), result = { app, when: new Date().toISOString() };
  const done = (r) => { Object.assign(result, r); writeFileSync(resultFile(dir, app) + '.part', JSON.stringify(result) + '\n'); renameSync(resultFile(dir, app) + '.part', resultFile(dir, app)); return result; };
  try {
    if (!recording) {
      const r = spawnSync('python3', [join(kos, 'suite', 'record.py'), app, rec, '--sessions', String(sessions)], { encoding: 'utf8', timeout: 300_000 });
      if (r.status !== 0) return done({ kept: false, why: `could not record it: ${(r.stderr || r.error?.message || 'no reason given').trim().split('\n').at(-1)}` });
    }
    const parts = split(readSessions(recording ?? rec));
    if (parts.exam.length < 2 || !parts.check.length) return done({ kept: false, why: 'too few sessions recorded' });
    const { world, round, lessons } = teach(app, parts.lessons, parts.check, { minutes, log });
    const file = worldFile(dir, app);
    world.meta.made = result.when;
    // what is examined is what is saved: the weights as they come back from the file
    world.save(file + '.new');
    const m = measure(AppWorld.load(file + '.new'), parts.exam, parts.lessons), kept = goodEnough(m);
    if (kept) renameSync(file + '.new', file); else rmSync(file + '.new', { force: true });
    return done({ kept, ...(kept ? {} : { why: 'not better than the baselines on sessions it never saw' }), weights: world.size, lessons, round, ...m });
  } finally { rmSync(rec, { force: true }); }
}

/** An app that is only a network: keys in, screens out. */
export class LiveApp {
  constructor(world) { this.world = world; this.cells = world.meta.start; this.last = ''; this.open = true; }
  static load(dir, app) { return new LiveApp(AppWorld.load(worldFile(dir, app))); }
  screen() { return toRows(this.cells); }
  press(key) {
    if (!this.open) return false;
    const next = this.world.next(this.cells, key, this.last);
    this.last = key;
    if (next) this.cells = next; else this.open = false;
    return this.open;
  }
}

const KEYS = { '\r': 'enter', '\n': 'enter', '\t': 'tab', '\x7f': 'backspace', '\b': 'backspace', '\x1b': 'escape', '\x1b[A': 'up', '\x1b[B': 'down', '\x1b[C': 'right', '\x1b[D': 'left', '\x1b[3~': 'delete', '\x1b[H': 'home', '\x1b[F': 'end', '\x1b[5~': 'pageup', '\x1b[6~': 'pagedown' };
/** What a terminal sends, as KOS key names. */
export function keysFrom(text) {
  const out = [];
  for (const [part] of text.matchAll(/\x1b\[[0-9;]*[A-Za-z~]|[\s\S]/gu)) {
    if (KEYS[part]) out.push(KEYS[part]);
    else if (part.length === 1 && part < ' ') out.push(`ctrl-${String.fromCharCode(part.charCodeAt(0) + 96)}`);
    else if (!part.startsWith('\x1b')) out.push(part);
  }
  return out;
}

function play(dir, app) {
  const live = LiveApp.load(dir, app), { stdin, stdout } = process;
  if (!stdin.isTTY) throw new Error('play needs a terminal; use press to hand it keys');
  const draw = () => stdout.write('\x1b[H' + live.screen().map((r) => r + '\x1b[K').join('\r\n') + '\x1b[J');
  const stop = () => { stdin.setRawMode(false); stdout.write('\x1b[?25h\x1b[?1049l'); process.exit(0); };
  stdin.setRawMode(true); stdin.setEncoding('utf8');
  stdout.write('\x1b[?1049h\x1b[?25l');
  draw();
  stdin.on('data', (d) => { for (const k of keysFrom(d)) if (k === 'ctrl-q' || !live.press(k)) return stop(); draw(); });
}

export function results(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
}
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(0)}%` : '-').padStart(5);
export function table(rows) {
  const out = [`${'app'.padEnd(44)} exact  live  still table  new`];
  for (const r of rows) out.push(r.steps ? `${r.app.padEnd(44)} ${pct(r.screens, r.steps)} ${pct(r.live, r.steps)} ${pct(r.still, r.steps)} ${pct(r.table, r.steps)} ${pct(r.fresh, r.freshOf)}${r.kept ? '' : '  not kept'}` : `${r.app.padEnd(44)} ${r.why}`);
  return out.join('\n');
}

async function convertAll(o, args) {
  const apps = readdirSync(join(o.kos, 'apps'), { withFileTypes: true }).filter((d) => d.isDirectory() && NAME.test(d.name)).map((d) => d.name).sort();
  const todo = apps.filter((a) => args.includes('--again') || !existsSync(resultFile(o.dir, a)));
  console.log(`${apps.length} apps, ${todo.length} to do, ${o.jobs} at a time`);
  const one = async () => {
    for (let app; (app = todo.shift());) {
      const why = await new Promise((ok) => {
        const c = spawn(process.execPath, [fileURLToPath(import.meta.url), 'convert', app, '--kos', o.kos, '--dir', o.dir, '--minutes', String(o.minutes), '--sessions', String(o.sessions), '--quiet'], { stdio: ['ignore', 'inherit', 'pipe'] });
        let err = ''; c.stderr.on('data', (d) => { err += d; }); c.on('error', (e) => ok(e.message)); c.on('close', (code) => ok(code ? err.trim().split('\n').at(-1) : ''));
      });
      if (why) console.log(`${app}: ${why}`);
    }
  };
  await Promise.all(Array.from({ length: o.jobs }, one));
  const rows = results(o.dir);
  console.log(`${rows.filter((r) => r.kept).length} of ${rows.length} kept`);
}

async function main(argv) {
  const takes = ['--kos', '--dir', '--minutes', '--sessions', '--jobs'], opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
  const [cmd, app, ...keys] = cmdWords(argv, takes);
  const o = { kos: resolve(opt('--kos', '../kernal-os')), dir: resolve(opt('--dir', '.neuroclaw/kos-apps')), minutes: Number(opt('--minutes', 2)), sessions: Number(opt('--sessions', 160)), jobs: Number(opt('--jobs', Math.max(1, cpus().length))) };
  if (cmd === 'convert' && argv.includes('--all')) return convertAll(o, argv);
  if (cmd === 'convert' && app) {
    const r = convertApp(app, { ...o, log: argv.includes('--quiet') ? undefined : console.log });
    return console.log(table([r]).split('\n').slice(argv.includes('--quiet') ? 1 : 0).join('\n'));
  }
  if (cmd === 'learn' && app && keys[0]) return console.log(table([convertApp(app, { ...o, recording: resolve(keys[0]), log: console.log })]));
  if (cmd === 'play' && app) return play(o.dir, app);
  if (cmd === 'press' && app) { const live = LiveApp.load(o.dir, app); for (const k of keys) if (!live.press(k)) break; return console.log(live.open ? live.screen().join('\n') : `(${app} closed)`); }
  if (cmd === 'list') return console.log(table(results(o.dir)));
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0].replace(/^\/?\*+ ?| \* ?/gm, '').trim());
}
/** The words that are not options. `press` keys such as "-" and "--" stay keys. */
function cmdWords(argv, takes) { const out = []; for (let i = 0; i < argv.length; i++) { if (takes.includes(argv[i])) i++; else if (!['--all', '--again', '--quiet'].includes(argv[i])) out.push(argv[i]); } return out; }

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });
