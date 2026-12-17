#!/usr/bin/env node
// npm run train:auto -- [command] [options]
//
//   run (default)   train until --rounds, --minutes, or a plateau
//   status          the sealed-test report and the trainer's state, nothing trained
//   tracks          what it can learn and where each track is
//   add <file>      copy a topic file into the inbox (.txt/.md prose, .jsonl {q,a} lines, .json {topic, text, qa})
//
// Options: --dir DIR (default .neuroclaw/trainer)  --size tiny|small|large  --rounds N  --minutes M  --steps N  --batch N
//          --lr X  --replayShare X (share of each batch spent on the other tracks)  --tracks id,id,prefix*  --no-stop (keep going past a plateau)  --json
//          --senses (offer the senses curriculum, training/senses; same as NEUROCLAW_SENSES=on)
// Heavy runs: use --size large on a machine that can stay on for hours; the state on disk resumes where it stopped.
import { runQuietlyIfAsked } from '../../scripts/quiet.mjs';
import { resolve, dirname, join, basename } from 'node:path';
// --quiet: run in the background with no terminal (scripts/quiet.mjs); --stop stops it.
await runQuietlyIfAsked({ name: 'train:auto', self: import.meta.url });
// --senses offers the senses curriculum (off by default). Set before the trainer and its workers load their tracks.
if (process.argv.includes('--senses')) process.env.NEUROCLAW_SENSES = 'on';
import { fileURLToPath } from 'node:url';
import { copyFileSync, mkdirSync } from 'node:fs';
import { Trainer } from './trainer.mjs';
import { loadUtil } from '../../benchmarks/mesh_vs_attention.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : f; };
const has = (n) => args.includes('--' + n);
const cmd = args[0] && !args[0].startsWith('--') ? args[0] : 'run';
const dir = resolve(ROOT, opt('dir', '.neuroclaw/trainer'));

const options = {};
for (const k of ['steps', 'batch', 'lr', 'seed', 'valN', 'testN', 'plateauAfter', 'workers', 'replayShare']) if (opt(k) !== undefined) options[k] = Number(opt(k));
if (opt('size')) options.size = opt('size');
if (opt('tracks')) options.tracks = opt('tracks').split(',');

const fmt = (r) => r == null || !Number.isFinite(r) ? '   -  ' : r.toFixed(3);
function printReport(rep) {
  console.log(`\nround ${rep.round}, ${rep.modelStep} optimiser steps, ${rep.params.toLocaleString()} parameters${rep.plateau ? `, PLATEAU (${rep.quietRounds} rounds with nothing kept)` : ''}`);
  console.log('sealed test split (never trained on, never used to decide anything):');
  console.log('  track                      lvl  metric       start    now    kept/tried');
  for (const r of rep.rows) {
    const better = r.start == null || !Number.isFinite(r.now) ? '' : (r.metric === 'nats/byte' ? r.now < r.start : r.now > r.start) ? '  better' : r.now === r.start ? '' : '  worse';
    console.log(`  ${r.track.padEnd(26)} ${String(r.level).padStart(3)}  ${r.metric.padEnd(10)} ${fmt(r.start)}  ${fmt(r.now)}   ${r.kept}/${r.tried}${better}`);
  }
  for (const b of rep.broken) console.log(`  could not read ${b.id}: ${b.why}`);
}

if (cmd === 'add') {
  const f = args[1]; if (!f) { console.error('usage: train:auto add <file>'); process.exit(2); }
  mkdirSync(join(dir, 'inbox'), { recursive: true });
  copyFileSync(resolve(f), join(dir, 'inbox', basename(f)));
  console.log(`added ${basename(f)} to ${join(dir, 'inbox')}; it becomes a track on the next run`);
  process.exit(0);
}

const util = await loadUtil();
const trainer = new Trainer({ root: ROOT, dir, util, options, log: has('json') ? (e) => console.log(JSON.stringify(e)) : (e) => e.note ? console.log(e.note) :
  console.log(`#${e.round} ${e.track} L${e.level}: ${e.metric} ${e.before} -> ${e.after} (${e.gain >= 0 ? '+' : ''}${e.gain}) ${e.verdict}${e.verdict === 'kept' ? '' : ` (${e.reason})`}${e.unlockedLevel != null ? `, level ${e.unlockedLevel} unlocked` : ''}${e.lrHalvedTo ? `, stalled: step size now ${e.lrHalvedTo}` : ''} [${e.seconds}s]`) });

if (cmd === 'tracks') {
  for (const t of trainer.tracks) { const s = trainer.state.tracks[t.id]; console.log(`${t.id.padEnd(26)} ${t.kind.padEnd(5)} level ${s.level}/${t.levels}  ${t.describe}  [${t.source}]`); }
  process.exit(0);
}
if (cmd === 'status') { await trainer.ready(); const rep = await trainer.report(); await trainer.close(); has('json') ? console.log(JSON.stringify(rep, null, 1)) : printReport(rep); process.exit(0); }

const rounds = Number(opt('rounds', Infinity)), minutes = Number(opt('minutes', Infinity));
if (!Number.isFinite(rounds) && !Number.isFinite(minutes)) console.log('no --rounds or --minutes: running until a plateau (Ctrl+C is safe; progress is saved every round)');
console.log(`training a ${trainer.model.params().toLocaleString()}-parameter mesh on ${trainer.tracks.length} tracks; state in ${dir}`);
await trainer.ready();
console.log(`using ${trainer.workerCount} CPU thread${trainer.workerCount === 1 ? '' : 's'}`);
await trainer.run({ rounds, minutes, stopOnPlateau: !has('no-stop') });
const rep = await trainer.report();
await trainer.close();
has('json') ? console.log(JSON.stringify(rep, null, 1)) : printReport(rep);
if (rep.plateau) console.log('\nPlateau: nothing has been kept for a while. More of the same will not help; a bigger model (--size large, new --dir) or new material in the inbox will.');
