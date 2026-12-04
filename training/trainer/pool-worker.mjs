// One worker thread of the trainer's pool (pool.mjs): same model, weights read from shared memory.
import { parentPort, workerData } from 'node:worker_threads';
import { MeshModel } from './model.mjs';
import { BUILTIN_TASK_TRACKS, builtinTextTracks, inboxTracks } from './tracks.mjs';
import { runJob } from './evaluate.mjs';
import { loadUtil } from '../../benchmarks/mesh_vs_attention.mjs';

const { root, inbox, cfg, seed, buffers, slab: slabBuf } = workerData;
const util = await loadUtil();
const model = new MeshModel(cfg, seed, util);
model.useSharedWeights(buffers);
const slab = new Float64Array(slabBuf);
let byId, cache;
const load = () => {
  byId = new Map([...BUILTIN_TASK_TRACKS, ...builtinTextTracks(root), ...inboxTracks(inbox)].map((t) => [t.id, t]));
  cache = new Map();
};
load();

parentPort.on('message', (msg) => {
  try {
    let result;
    if (msg.type === 'grad') {
      for (const p of model.m.params) p.g.fill(0);
      result = model.accumulate(msg.items, msg.gs, msg.inputWeight);
      let o = 0; for (const p of model.m.params) { slab.set(p.g, o); o += p.n; }
    } else if (msg.type === 'eval') {
      const t = byId.get(msg.job.track); if (!t) throw new Error(`no track ${msg.job.track}`);
      result = runJob(model, t, msg.job, cache);
    } else if (msg.type === 'reload') { load(); result = true; }
    parentPort.postMessage({ id: msg.id, result });
  } catch (e) { parentPort.postMessage({ id: msg.id, error: String(e?.stack || e) }); }
});
