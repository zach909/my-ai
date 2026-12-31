#!/usr/bin/env node
/**
 * Attention alone, Moonlight-sized (16 heads, latent 512), one new piece over 26 layers at several chat lengths:
 * one thread against four, with the answers compared bit for bit.  node scripts/attention-bench.mjs
 */
const { AttentionPool, sharedFloats } = await import(new URL('../models%20%26%26%20skills/core/open-model/attention-pool.ts', import.meta.url).href);
const H = 16, nope = 128, rope = 64, vh = 128, lora = 512, qHead = nope + rope, rowLen = H * qHead + lora + rope;
const rnd = () => Math.random() * 2 - 1;
const kvB = sharedFloats(H * (nope + vh) * lora); kvB.forEach((_, i) => kvB[i] = rnd() * 0.05);
const layers = 26;
for (const ctx of [200, 1000, 3000]) {
  const lat = sharedFloats(ctx * lora), rot = sharedFloats(ctx * rope);
  lat.forEach((_, i) => lat[i] = rnd()); rot.forEach((_, i) => rot[i] = rnd());
  const row = new Float32Array(rowLen).map(rnd);
  const job = { H, nope, rope, vh, lora, kvB, pos: Int32Array.of(ctx - 1), lat: [lat], rot: [rot], scale: 1 / Math.sqrt(qHead) };
  const res = {};
  for (const th of [1, 4]) {
    const pool = new AttentionPool(th);
    pool.mla(job, [row]); // warm up
    const c0 = process.cpuUsage(), t0 = performance.now();
    let out;
    for (let l = 0; l < layers; l++) out = pool.mla(job, [row])[0];
    const ms = performance.now() - t0, cu = process.cpuUsage(c0);
    res[th] = { ms, out, cpu: (cu.user + cu.system) / 1000 / ms };
    pool.close();
  }
  const same = res[1].out.every((v, i) => Object.is(v, res[4].out[i]));
  console.log(`context ${ctx}: attention for one new piece over ${layers} layers: 1 thread ${res[1].ms.toFixed(0)} ms (${res[1].cpu.toFixed(2)} cores), 4 threads ${res[4].ms.toFixed(0)} ms (${res[4].cpu.toFixed(2)} cores), x${(res[1].ms / res[4].ms).toFixed(2)}, identical ${same}`);
}
