/**
 * Phase 2 of moving the framework's hot paths to Rust: the mesh's settle()
 * loops (native/hyper.rs through the Node-API addon, installed by
 * native-kernels.ts). Pins that the Rust loops change nothing: the same
 * engine fed the same inputs gives bit-identical neuron states and outputs
 * with the Rust kernels and without them, across learning, growth, firing
 * thresholds, the connection bias and the wave terms. Needs
 * `node scripts/build-backend.mjs` first; builds the addon with rustc when it
 * can and is skipped where it cannot.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dist } from './helpers.mjs';

const ob = await import(dist('models && skills/core/onebrain.js'));
const { installNativeKernels } = await import(dist('models && skills/core/native-kernels.js'));
const { HyperDimensionalEngine, setHyperNativeKernels, hyperNativeActive } = ob;
const installed = installNativeKernels();
setHyperNativeKernels(null);

/** Run one seeded engine for `ticks` inputs; every output and the final states, as text. */
function run(useNative, cfg, ticks) {
  if (useNative) installNativeKernels(); else setHyperNativeKernels(null);
  assert.equal(hyperNativeActive(), useNative);
  const e = new HyperDimensionalEngine({ seed: 7, ...cfg });
  const D = cfg.dimensions;
  let s = 99;
  const r = () => { s = (s * 1103515245 + 12345) >>> 0; return s / 4294967296; };
  const outs = [];
  for (let t = 0; t < ticks; t++) {
    const input = Array.from({ length: D }, () => r() * 2 - 1);
    const o = e.process(input, t % 2 ? new Map([[1, 0.01], [3, 0.02]]) : undefined, new Set([0, 1]));
    if (cfg.grow && t === Math.floor(ticks / 2)) e.addNeurons(cfg.grow);
    // timestamps are wall-clock and differ between any two runs
    outs.push(JSON.stringify(o, (k, v) => (k === 'timestamp' ? 0 : v instanceof Map ? [...v] : ArrayBuffer.isView(v) ? Array.from(v) : v)));
  }
  setHyperNativeKernels(null);
  return { outs, states: JSON.stringify(e.getNeuronStates().map((n) => Array.from(n.state))) };
}

const cases = [
  ['plain', { neuronCount: 16, dimensions: 8 }, 30],
  ['as the chat brain runs it, then grown', { neuronCount: 16, dimensions: 64, hyperGain: 1, hyperAdd: 1, hyperWaveGain: 1, hyperWaveAdd: 1, waveGain: 0.1, grow: 20 }, 24],
  ['firing thresholds, connection bias, scale', { neuronCount: 40, dimensions: 30, hyperGain: 1, hyperAdd: 1, hyperScale: 0.5, connectionBias: true, firingScale: 1, waveGain: 0.1 }, 24],
  ['strong waves, long run (Rust log vs Math.log)', { neuronCount: 32, dimensions: 65, hyperGain: 1, hyperAdd: 1, hyperWaveGain: 1, hyperWaveAdd: 1, waveGain: 0.3, waveFeedback: 0.9 }, 120],
  ['big enough to use threads', { neuronCount: 120, dimensions: 33, hyperGain: 1, hyperAdd: 1, waveGain: 0.1 }, 4],
];

for (const [name, cfg, ticks] of cases) {
  test(`Rust settle loops give exactly the TypeScript results: ${name}`, { skip: installed.native ? false : `Rust kernels not available: ${installed.why}` }, () => {
    const ts = run(false, cfg, ticks);
    const rust = run(true, cfg, ticks);
    assert.equal(rust.states, ts.states, 'final neuron states');
    for (let i = 0; i < ts.outs.length; i++) assert.equal(rust.outs[i], ts.outs[i], `output of tick ${i}`);
  });
}

test('NEUROCLAW_NATIVE=off keeps the TypeScript loops', async () => {
  const { spawnSync } = await import('node:child_process');
  const code = `const k = await import(${JSON.stringify(dist('models && skills/core/native-kernels.js'))});` +
    `const r = k.installNativeKernels(); console.log(JSON.stringify(r));`;
  const out = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, NEUROCLAW_NATIVE: 'off' }, encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
  const r = JSON.parse(out.stdout.trim());
  assert.equal(r.native, false);
  assert.match(r.why, /NEUROCLAW_NATIVE=off/);
});
