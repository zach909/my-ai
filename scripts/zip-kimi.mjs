#!/usr/bin/env bun
/**
 * Kimi on the zip loop, as one loop you can open: you type, the bytes go in,
 * Kimi's bytes come out as it writes, round and round. The zip-loop
 * translator (zip-translator.ts) stands between the bytes and Kimi's
 * islands; it keeps Kimi's piece table as its memory, so Kimi keeps all it
 * knows (NEUROCLAW_ZIP_TRANSLATOR_NET=on tries the small learned networks).
 *
 *   bun scripts/zip-kimi.mjs            the loop (gets Moonlight the first time)
 *
 * It multitasks: type a new task while Kimi is still on the last one. Start a
 * line with "name:" to put it in its own conversation (a plain line goes to
 * "main"). Each conversation keeps its own history. Kimi runs in helper
 * threads, one copy each; as many copies as the memory holds work at the same
 * time (NEUROCLAW_ZIP_KIMIS to choose), and the rest wait their turn.
 *   bun scripts/zip-kimi.mjs install    adds "Kimi (zip loop)" to the Linux app menu (opens in a terminal window)
 *   bun scripts/zip-kimi.mjs remove     takes it off the menu again
 *
 * Every reply ends: at Kimi's end of turn, after NEUROCLAW_ZIP_MAX_BYTES (default 1200) bytes, or after
 * NEUROCLAW_REPLY_TIMEOUT_MS (default 5 minutes; 0 = no limit). Time to the first word and the whole reply's
 * time are printed after each reply, and a line every 10 s while a prompt is still being read.
 *
 * Runs on Bun (or Node after node scripts/build-backend.mjs). This repo's own code only.
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { startThinking } from './think-icon.mjs';
import { takeHardwareFlag } from './hardware-flag.mjs';

takeHardwareFlag(); // --hardware=cpu=6: what of this computer Kimi may use

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isBun = typeof globalThis.Bun !== 'undefined';
const base = isBun ? path.join(ROOT, 'models && skills', 'core', 'open-model') : path.join(ROOT, 'dist', 'models && skills', 'core', 'open-model');
const load = (name) => import(new URL(`file://${path.join(base, name + (isBun ? '.ts' : '.js'))}`).href);
const [cmd] = process.argv.slice(2);
const MENU = path.join(homedir(), '.local', 'share', 'applications', 'neuroclaw-zip-kimi.desktop');

if (cmd === 'install') {
  mkdirSync(path.dirname(MENU), { recursive: true });
  const run = isBun ? `${process.execPath} ${path.join(ROOT, 'scripts', 'zip-kimi.mjs')}` : `node ${path.join(ROOT, 'scripts', 'zip-kimi.mjs')}`;
  writeFileSync(MENU, ['[Desktop Entry]', 'Type=Application', 'Name=Kimi (zip loop)', 'Comment=Talk to Kimi in bytes, through the zip loop', `Exec=sh -c "cd '${ROOT}' && ${run}"`, 'Terminal=true', 'Categories=Utility;', ''].join('\n'));
  console.log(`added to the app menu: ${MENU}`);
  process.exit(0);
}
if (cmd === 'remove') { rmSync(MENU, { force: true }); console.log('taken off the app menu'); process.exit(0); }

const say = (s) => console.log(`  ${s}`);
const { modelsRoot } = await load('open-brain');
const { getSmallKimi, weightsRepo } = await load('kimi-get');
const zt = await load('zip-translator');
const { Worker } = await import('node:worker_threads');
const { freemem, cpus } = await import('node:os');

const ID = 'moonlight-16b';
const dir = path.join(modelsRoot(), ID);
if (!existsSync(path.join(dir, 'CONVERTED.txt'))) {
  // the icon only while it downloads: the loop itself has a prompt and streams Kimi's bytes
  const think = await startThinking('zip-kimi');
  say('getting Moonlight 16B (Moonshot AI, MIT) the first time; this takes a while');
  await getSmallKimi({ model: ID, out: dir, log: say });
  think.stop();
}
if (zt.translatorNetworksOn() && !(await zt.getTranslators(dir, ID, weightsRepo(), say))) {
  say('the small translator networks are not on GitHub yet. Try again later, or leave NEUROCLAW_ZIP_TRANSLATOR_NET off.');
  process.exit(1);
}

// one Kimi per helper thread: as many as the free memory holds (about 4.5 GB each)
const { hardwareFlags } = await load('../hardware-flags');
const threads = hardwareFlags().cpu ?? cpus().length;
const copies = Math.max(1, Number(process.env.NEUROCLAW_ZIP_KIMIS) || Math.min(Math.floor((freemem() - 2e9) / 4.5e9), Math.max(1, Math.floor(threads / 4))));
const threadsEach = Math.max(1, Math.floor(threads / copies));
const workers = Array.from({ length: copies }, (_, i) => {
  const w = new Worker(new URL(`file://${path.join(ROOT, 'scripts', 'zip-kimi-worker.mjs')}`), { workerData: { base, ext: isBun ? '.ts' : '.js', dir, threads: threadsEach } });
  w.busy = 0;
  w.index = i;
  return w;
});
say(`${copies} Kimi${copies > 1 ? 's' : ''} working at once (${threadsEach} threads each)`);

const homeOf = new Map(); // conversation -> worker (its history lives there)
let lastShown = '';
const show = (task, text) => {
  if (task !== lastShown) { process.stdout.write(`\n[${task}] `); lastShown = task; }
  process.stdout.write(text);
};
// Progress while Kimi reads a prompt (before its first word), so a slow machine never looks hung.
const waiting = new Map(); // task -> interval
const startWait = (task) => {
  const since = Date.now();
  const timer = setInterval(() => process.stderr.write(`  [${task}] reading the prompt... ${Math.round((Date.now() - since) / 1000)} s\n`), 10_000);
  timer.unref?.();
  waiting.set(task, timer);
};
const stopWait = (task) => { const t = waiting.get(task); if (t) { clearInterval(t); waiting.delete(task); } };
for (const w of workers) {
  w.on('message', (m) => {
    if (m.bytes) { stopWait(m.task); show(m.task, Buffer.from(m.bytes).toString('utf8')); }
    if (m.stats) {
      stopWait(m.task);
      const s = m.stats, sec = (x) => (x / 1000).toFixed(1);
      process.stderr.write(`\n  [${m.task}] ${s.firstMs === null ? 'no words' : `first word ${sec(s.firstMs)} s`}, done in ${sec(s.ms)} s, ${s.bytes} bytes${s.timedOut ? ' (cut off at the time limit: NEUROCLAW_REPLY_TIMEOUT_MS)' : ''}`);
    }
    if (m.done) { w.busy--; show(m.task, '\n'); lastShown = ''; rl.prompt(true); }
    if (m.error) { stopWait(m.task); w.busy--; show(m.task, `\n(failed: ${m.error})\n`); lastShown = ''; }
  });
  w.on('error', (e) => console.error(`a Kimi thread stopped: ${e.message}`));
}

console.log('Kimi on the zip loop. Bytes in, bytes out. Type while it works; "name: task" starts its own conversation. Empty line or Ctrl+D to stop.\n');
const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: 'you> ' });
rl.prompt();
for await (const line of rl) {
  const text = line.trim();
  if (!text) break;
  const m = /^([\w-]{1,24}):\s*(.+)$/.exec(text);
  const task = m ? m[1] : 'main', said = m ? m[2] : text;
  let w = homeOf.get(task);
  if (!w) { w = workers.reduce((a, b) => (b.busy < a.busy ? b : a)); homeOf.set(task, w); }
  w.busy++;
  startWait(task);
  w.postMessage({ task, text: said });
  rl.prompt();
}
await Promise.all(workers.map((w) => w.terminate()));
rl.close();
