/** A pretend microphone for the tests: writes a quiet room in real time, and any `play.pcm` that turns up in the folder. */
import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

const file = path.join(process.argv[2], 'play.pcm');
const ROOM = Buffer.alloc(3200);
for (let i = 0; i < 1600; i++) ROOM.writeInt16LE(Math.round((Math.random() - 0.5) * 60), i * 2);
let queue = Buffer.alloc(0);
setInterval(() => {
  if (!queue.length) { try { queue = readFileSync(file); rmSync(file); } catch { /* nothing to play */ } }
  if (!queue.length) { process.stdout.write(ROOM); return; }
  process.stdout.write(queue.subarray(0, 12_800)); // four times real time, to keep the tests short
  queue = queue.subarray(12_800);
}, 100);
process.stdout.on('error', () => process.exit(0));
