/**
 * think-icon-worker.mjs -- draws the terminal thinking icon (think-icon.mjs) from its own thread, so it keeps
 * moving while the main thread is busy with the model. Writes straight to the terminal's file descriptor and shares
 * a tiny lock with the main thread, so a frame never lands in the middle of the command's own output.
 */
import { writeSync } from 'node:fs';
import { workerData } from 'node:worker_threads';

const { state, fd, frames, ms, verb, colour, delay } = workerData;
const started = Date.now();
let i = 0;

function draw() {
  if (Atomics.load(state, 2)) { clearInterval(timer); return; }
  if (Atomics.load(state, 1)) return; // the command is mid-line: wait for it to finish the line
  if (Atomics.compareExchange(state, 0, 0, 1) !== 0) return; // the command is printing: next frame
  try {
    if (Atomics.load(state, 2)) return;
    const f = frames[i++ % frames.length];
    const s = Math.floor((Date.now() - started) / 1000);
    const t = s >= 2 ? `  ${s}s` : '';
    const line = colour ? `\x1b[38;5;250m${f}\x1b[0m \x1b[2m${verb}${t}\x1b[0m` : `${f} ${verb}${t}`;
    writeSync(fd, `\r\x1b[2K${line}`);
    Atomics.store(state, 3, 1);
  } catch { clearInterval(timer); } finally { Atomics.store(state, 0, 0); }
}

let timer = null;
setTimeout(() => { draw(); timer = setInterval(draw, ms); }, delay);
