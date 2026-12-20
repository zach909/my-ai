/**
 * One Kimi for scripts/zip-kimi.mjs: takes tasks in turn, keeps each
 * conversation's history, streams the reply's bytes back as Kimi writes them.
 */
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';

const { base, ext, dir, threads } = workerData;
const load = (name) => import(new URL(`file://${path.join(base, name + ext)}`).href);
const { KimiLinearModel } = await load('kimi-model');
const zt = await load('zip-translator');
const kimi = new KimiLinearModel(dir, { threads });
const zip = zt.openZipKimi(kimi, dir);
const enc = new TextEncoder();
const envNum = (name, d) => { const v = process.env[name]; const n = Number(v); return v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? n : d; };
const replyMs = envNum('NEUROCLAW_REPLY_TIMEOUT_MS', 5 * 60_000);
const maxBytes = envNum('NEUROCLAW_ZIP_MAX_BYTES', 1200) || 1200;
const END = enc.encode('<|im_end|>');
const histories = new Map(); // task -> [[user, kimi], ...]
const queue = [];
let running = false;

const frame = (h) => `<|im_system|>system<|im_middle|>You are a helpful assistant<|im_end|>${h.map(([u, a]) => `<|im_user|>user<|im_middle|>${u}<|im_end|><|im_assistant|>assistant<|im_middle|>${a}<|im_end|>`).join('')}`;

async function run() {
  if (running) return;
  running = true;
  while (queue.length) {
    const { task, text } = queue.shift();
    const h = histories.get(task) ?? [];
    try {
      // Every reply ends: at Kimi's end of turn, at maxBytes, or at the time limit (NEUROCLAW_REPLY_TIMEOUT_MS,
      // default 5 minutes, 0 = none), whichever comes first. The timings go back with "stats".
      const t0 = Date.now();
      const deadline = replyMs > 0 ? t0 + replyMs : Infinity;
      let first = null, n = 0;
      const said = zip.reply(enc.encode(`${frame(h)}<|im_user|>user<|im_middle|>${text}<|im_end|><|im_assistant|>assistant<|im_middle|>`), {
        maxBytes,
        stop: [END],
        shouldStop: () => Date.now() > deadline,
        onBytes: (b) => { if (first === null) first = Date.now() - t0; n += b.length; parentPort.postMessage({ task, bytes: b }); },
      });
      parentPort.postMessage({ task, stats: { firstMs: first, ms: Date.now() - t0, bytes: n, timedOut: Date.now() > deadline } });
      h.push([text, Buffer.from(said).toString('utf8')]);
      if (h.length > 6) h.shift();
      histories.set(task, h);
      parentPort.postMessage({ task, done: true });
    } catch (err) {
      parentPort.postMessage({ task, error: err.message });
    }
    await new Promise((r) => setImmediate(r)); // let new tasks in between
  }
  running = false;
}

parentPort.on('message', (m) => { queue.push(m); run(); });
