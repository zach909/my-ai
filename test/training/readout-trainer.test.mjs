// extension-builder/readout_trainer.mjs: the in-repo replacement for the removed pytorch_trainer.py (same protocol).
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { trainOne, evalOne, handle } from '../../extension-builder/readout_trainer.mjs'

const SCRIPT = fileURLToPath(new URL('../../extension-builder/readout_trainer.mjs', import.meta.url))

test('perdim: fits independent per-dimension targets and returns W/b shaped [numReadouts][dims]', () => {
  const r = trainOne({
    dims: 3, numReadouts: 2, epochs: 2000, learningRate: 0.05, tolerance: 1e-4,
    samples: [
      { readout: 0, input: [0.5, 0.5, 0.5], target: [0.3, -0.4, 0.6] },
      { readout: 1, input: [0.5, 0.5, 0.5], target: [-0.7, 0.1, 0.2] },
    ],
  })
  assert.equal(r.ok, true)
  assert.equal(r.converged, true)
  assert.ok(r.sampleLosses.every((l) => l < 1e-4))
  assert.equal(r.W.length, 2); assert.equal(r.W[0].length, 3); assert.equal(r.b.length, 2)
})

test('the loss really goes down, and the run is deterministic', () => {
  const spec = { dims: 4, numReadouts: 1, epochs: 1, learningRate: 0.05, tolerance: 0,
    samples: [{ readout: 0, input: [0.2, -0.3, 0.4, 0.1], target: [0.5, 0.5, -0.5, 0.2] }] }
  const first = trainOne(spec).sampleLosses[0]
  const later = trainOne({ ...spec, epochs: 300 }).sampleLosses[0]
  assert.ok(later < first / 10, `loss ${first} -> ${later}`)
  assert.deepEqual(trainOne({ ...spec, epochs: 300 }), trainOne({ ...spec, epochs: 300 }))
})

test('dot mode can learn a target that needs two inputs together; perdim cannot', () => {
  const samples = []
  for (const a of [-0.4, -0.2, 0, 0.2, 0.4]) for (const c of [-0.4, 0, 0.4]) {
    samples.push({ readout: 0, input: [a, c], target: [Math.tanh(a + c), Math.tanh(a + c)] })
  }
  const spec = { dims: 2, numReadouts: 1, epochs: 3000, learningRate: 0.05, tolerance: 1e-5, samples }
  const dot = trainOne({ ...spec, mode: 'dot' })
  const perdim = trainOne({ ...spec, mode: 'perdim' })
  const mean = (r) => r.sampleLosses.reduce((s, l) => s + l, 0) / r.sampleLosses.length
  assert.ok(mean(dot) < 1e-4, `dot mean loss ${mean(dot)}`)
  assert.ok(mean(perdim) > 10 * mean(dot), `perdim ${mean(perdim)} vs dot ${mean(dot)}`)
})

test('eval is a pure forward pass with the same model the weights were trained under', () => {
  const samples = [{ readout: 0, input: [0.6, -0.2], target: [0.2, 0.4] }]
  const t = trainOne({ dims: 2, numReadouts: 1, epochs: 500, tolerance: 1e-6, samples })
  const e = evalOne({ dims: 2, tolerance: 1e-6, samples, W: t.W, b: t.b })
  assert.equal(e.ok, true)
  // train reports losses measured before its last step; eval after it, so eval is no worse.
  assert.ok(e.sampleLosses[0] <= t.sampleLosses[0] + 1e-12)
  assert.equal(evalOne({ dims: 2, samples }).ok, false)
})

test('initW/initB continue training instead of starting cold', () => {
  const samples = [{ readout: 0, input: [0.3, 0.7], target: [0.5, -0.5] }]
  const cold = trainOne({ dims: 2, numReadouts: 1, epochs: 2000, tolerance: 1e-4, samples })
  const warm = trainOne({ dims: 2, numReadouts: 1, epochs: 2000, tolerance: 1e-4, samples, initW: cold.W, initB: cold.b })
  assert.ok(warm.epochsRun <= cold.epochsRun)
  assert.equal(handle({ op: 'train', dims: 2, numReadouts: 1, samples, initW: [[1]], initB: [[1]] }).ok, false)
})

test('speaks the pytorch_trainer.py line protocol on stdin/stdout, one answer per line, in order', () => {
  const lines = [
    { op: 'train', dims: 2, numReadouts: 1, epochs: 5, samples: [{ readout: 0, input: [0.1, 0.1], target: [0.2, 0.2] }] },
    'not json',
    { op: 'nope' },
  ].map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('\n') + '\n'
  const res = spawnSync(process.execPath, [SCRIPT], { input: lines, encoding: 'utf8', timeout: 20000 })
  assert.equal(res.status, 0, res.stderr)
  const out = res.stdout.trim().split('\n').map((l) => JSON.parse(l))
  assert.equal(out.length, 3)
  assert.equal(out[0].ok, true)
  assert.equal(out[0].W.length, 1)
  assert.equal(out[1].ok, false)
  assert.match(out[2].error, /unknown op/)
})
