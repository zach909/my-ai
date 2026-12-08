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
const zip = new zt.ZipKimi(kimi, zt.loadTranslators(dir));
const enc = new TextEncoder();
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
      const said = zip.reply(enc.encode(`${frame(h)}<|im_user|>user<|im_middle|>${text}<|im_end|><|im_assistant|>assistant<|im_middle|>`), {
        maxBytes: 1200,
        stop: [END],
        onBytes: (b) => parentPort.postMessage({ task, bytes: b }),
      });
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
