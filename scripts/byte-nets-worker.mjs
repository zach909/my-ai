/**
 * A helper thread for scripts/byte-nets.mjs: holds the same ear or mouth as the main thread (the weights are shared
 * memory), works out the gradients of the lessons it is sent into its own shared gradient buffers, and says how it went.
 */
import { parentPort, workerData } from 'node:worker_threads';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const B = await import(new URL(`file://${path.join(ROOT, 'dist', 'models && skills', 'core', 'open-model', 'byte-nets.js')}`).href);
const { kind, dim, shapes, values, grads } = workerData;
const ps = new Map(shapes.map(([name, rows, cols], i) => { const p = new B.Param(name, rows, cols, new Float32Array(values[i])); p.g = new Float32Array(grads[i]); return [name, p]; }));
const net = kind === 'mouth' ? B.Mouth.create(dim, 0, 0, 0, 0, ps) : B.Ear.create(dim, 0, 0, 0, 0, ps);
parentPort.on('message', (lessons) => {
  let loss = 0, steps = 0;
  for (const l of lessons) {
    if (kind === 'mouth') { const r = net.learn(l); loss += r.nats; steps += r.steps; }
    else { loss += net.learn(l.chunk, l.target, l.weight, l.scale); steps++; }
  }
  parentPort.postMessage({ loss, steps });
});
