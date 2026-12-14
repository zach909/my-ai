/**
 * The quantum neural network (parameterised quantum circuits) and its place in
 * OneBrain's quantum stage.
 *
 * Two layers of test: the circuit maths on its own (quantum-pqc.ts), and the
 * UnifiedBrain switch between the "pqc" backend and the older wave net.
 */
import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  QuantumBlock, QuantumLayer, resolvePqcConfig, barrenPlateauProbe, amplitudeEncode, DEFAULT_PQC_CONFIG,
} from '../../models && skills/core/quantum-pqc.js';

const cfg = (changes = {}) => resolvePqcConfig({ seed: 1, ...changes });

describe('quantum circuits', () => {
  it('rest input reads 0.5 and, at identity init, a neuron is (1 + sin x) / 2', () => {
    const block = new QuantumBlock(2, cfg({ depth: 1, initScale: 0, encoding: 'angle' }));
    expect(block.forward([0, 0])[0]).toBeCloseTo(0.5, 9);
    for (const x of [-2, -0.5, 0.9, 2.5]) {
      expect(block.forward([x, 0])[0]).toBeCloseTo((1 + Math.sin(x)) / 2, 9);
    }
  });

  it('outputs are probabilities and the distribution is normalised', () => {
    const block = new QuantumBlock(5, cfg());
    for (const v of block.forward([0.3, -1.2, 0.7, 2.0, -3])) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    const dist = new QuantumBlock(3, cfg()).distribution([0.1, 0.2, 0.3]);
    expect(dist).toHaveLength(8);
    expect(Array.from(dist).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
  });

  it('is non-linear in its input', () => {
    const block = new QuantumBlock(2, cfg({ depth: 1, initScale: 0, encoding: 'angle' }));
    const f = (x: number) => block.forward([x, 0])[0];
    expect(Math.abs((f(2) - f(1)) - (f(1) - f(0)))).toBeGreaterThan(0.01);
  });

  it('sampled shots converge to the exact readout', () => {
    const exact = new QuantumBlock(2, cfg({ shots: 0 })).forward([0.8, -0.4]);
    const sampled = new QuantumBlock(2, cfg({ shots: 20000 })).forward([0.8, -0.4]);
    exact.forEach((v, i) => expect(Math.abs(v - sampled[i])).toBeLessThan(0.03));
  });

  it('parameter-shift matches a finite difference', () => {
    const block = new QuantumBlock(3, cfg({ depth: 2, initScale: 0.5 }));
    const x = [0.4, -0.7, 1.1];
    const upstream = [0.3, -0.5, 0.9];
    const grads = block.gradients(x, upstream);
    const eps = 1e-5;
    const loss = () => block.forward(x).reduce((a, o, i) => a + upstream[i] * o, 0);
    for (const [l, q, k] of [[0, 0, 0], [0, 2, 1], [1, 1, 0], [1, 2, 1]]) {
      const saved = block.params[l][q][k];
      block.params[l][q][k] = saved + eps;
      const hi = loss();
      block.params[l][q][k] = saved - eps;
      const lo = loss();
      block.params[l][q][k] = saved;
      expect(grads[l][q][k]).toBeCloseTo((hi - lo) / (2 * eps), 6);
    }
  });

  it('training reduces the loss', () => {
    const block = new QuantumBlock(2, cfg({ depth: 2, initScale: 0.3 }));
    const history = block.train([
      [[0, 0], [0.2, 0.8]], [[1, -1], [0.9, 0.1]], [[-1, 1], [0.1, 0.6]],
    ], 40, 0.6);
    expect(history[history.length - 1]).toBeLessThan(history[0] * 0.5);
  });

  it('depolarising noise pulls readouts toward 0.5', () => {
    const clean = new QuantumBlock(2, cfg({ depth: 4, initScale: 0, encoding: 'angle' })).forward([1.2, 1.2]);
    const noisy = new QuantumBlock(2, cfg({ depth: 4, initScale: 0, encoding: 'angle', noise: 0.6, trajectories: 400 })).forward([1.2, 1.2]);
    const away = (v: number[]) => v.reduce((a, x) => a + Math.abs(x - 0.5), 0);
    expect(away(noisy)).toBeLessThan(away(clean));
  });

  it('the entangling ring changes the result, and CNOT also runs', () => {
    const a = new QuantumBlock(3, cfg({ depth: 2, initScale: 0.8, seed: 5 }));
    const b = new QuantumBlock(3, cfg({ depth: 2, initScale: 0.8, seed: 5, entangler: 'cnot' }));
    expect(a.forward([0.5, -0.3, 0.8])).not.toEqual(b.forward([0.5, -0.3, 0.8]));
    expect(b.forward([0.5, -0.3, 0.8])).toHaveLength(3);
  });

  it('same seed gives the same circuit; saved parameters restore it', () => {
    const a = new QuantumBlock(3, cfg({ seed: 7 }));
    const b = new QuantumBlock(3, cfg({ seed: 7 }));
    const c = new QuantumBlock(3, cfg({ seed: 8 }));
    const x = [0.5, 0.5, 0.5];
    expect(a.forward(x)).toEqual(b.forward(x));
    expect(a.forward(x)).not.toEqual(c.forward(x));
    c.load(a.toJSON());
    expect(c.forward(x)).toEqual(a.forward(x));
  });

  it('rejects bad settings without half-applying them', () => {
    for (const bad of [{ encoding: 'bogus' }, { entangler: 'swap' }, { maxQubits: 0 }, { maxQubits: 40 },
      { depth: 0 }, { shots: -1 }, { noise: 2 }, { trajectories: 0 }, { nonsense: 1 }]) {
      expect(() => resolvePqcConfig(bad as never)).toThrow();
    }
    expect(() => amplitudeEncode([1, 1, 1, 1, 1], 2)).toThrow();
  });

  it('splits wide layers into blocks', () => {
    const layer = new QuantumLayer(14, { maxQubits: 6 });
    expect(layer.blocks.map(b => b.n)).toEqual([6, 6, 2]);
    expect(layer.forward(new Array(14).fill(0.1))).toHaveLength(14);
    expect(() => layer.forward([0.1])).toThrow();
  });

  it('a global cost loses gradient variance as qubits grow (barren plateau)', () => {
    const [small, large] = barrenPlateauProbe([2, 6], 4, 40, 'global');
    expect(large.gradientVariance).toBeLessThan(small.gradientVariance);
  });
});

describe('OneBrain quantum stage', () => {
  async function makeBrain(extra: Record<string, unknown> = {}) {
    const { UnifiedBrain } = await import('../../models && skills/core/unified-brain.js');
    const dir = mkdtempSync(join(tmpdir(), 'pqc-brain-'));
    return { brain: new UnifiedBrain({ persistDir: dir, ...extra }), dir };
  }
  const embedding = () => new Float32Array(64).map((_, i) => Math.sin(i));

  it('runs on the quantum circuits by default and still reports an active quantum stage', async () => {
    delete process.env.NEUROCLAW_QUANTUM_BACKEND;
    const { brain, dir } = await makeBrain();
    try {
      expect(brain.getQuantumBackend()).toBe('pqc');
      const result = await brain.think(Buffer.from('what is the speed of light'), embedding());
      expect(result.quantumActive).toBe(true);
      expect(result.hiddenState.length).toBeGreaterThan(0);
      expect(result.hiddenState.length).toBeLessThanOrEqual(16);
      for (const v of result.hiddenState) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
      expect(result.quantumConsensus).toBeGreaterThanOrEqual(0);
      expect(result.quantumConsensus).toBeLessThanOrEqual(1);
      const status = brain.quantumStatus();
      expect(status.circuits?.circuitRuns).toBeGreaterThan(0);
      expect(Object.keys(status.limits)).toContain('noCloning');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it('switches to the wave net and back, and the stage stays on either way', async () => {
    process.env.NEUROCLAW_QUANTUM_WAVES = '1';
    const { brain, dir } = await makeBrain();
    try {
      brain.setQuantumBackend('waves');
      expect(brain.getQuantumBackend()).toBe('waves');
      const waves = await brain.think(Buffer.from('hello'), embedding());
      expect(waves.quantumActive).toBe(true);
      expect(brain.quantumStatus().circuits).toBeNull();
      brain.setQuantumBackend('pqc');
      const pqc = await brain.think(Buffer.from('hello'), embedding());
      expect(pqc.quantumActive).toBe(true);
      expect(brain.quantumStatus().circuits).not.toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it('refuses a bad backend or bad settings and changes nothing', async () => {
    const { brain, dir } = await makeBrain();
    try {
      expect(() => brain.setQuantumBackend('bogus' as never)).toThrow();
      expect(brain.getQuantumBackend()).toBe('pqc');
      const before = brain.quantumStatus().pqc;
      expect(() => brain.configurePqc({ noise: 9 })).toThrow();
      expect(brain.quantumStatus().pqc).toEqual(before);
      expect(brain.configurePqc({ depth: 3, shots: 64 }).depth).toBe(3);
      expect(brain.quantumStatus().pqc.shots).toBe(64);
      expect(DEFAULT_PQC_CONFIG.depth).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it('waves are refused without the flag, and the circuit stays the default', async () => {
    delete process.env.NEUROCLAW_QUANTUM_WAVES;
    process.env.NEUROCLAW_QUANTUM_BACKEND = 'waves';
    try {
      const { brain, dir } = await makeBrain();
      try {
        expect(brain.getQuantumBackend()).toBe('pqc');
        expect(() => brain.setQuantumBackend('waves')).toThrow(/flag/);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    } finally {
      delete process.env.NEUROCLAW_QUANTUM_BACKEND;
    }
  }, 60_000);

  it('NEUROCLAW_QUANTUM_BACKEND=waves with the flag starts the brain on the wave net', async () => {
    process.env.NEUROCLAW_QUANTUM_WAVES = '1';
    process.env.NEUROCLAW_QUANTUM_BACKEND = 'waves';
    try {
      const { brain, dir } = await makeBrain();
      try {
        expect(brain.getQuantumBackend()).toBe('waves');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    } finally {
      delete process.env.NEUROCLAW_QUANTUM_BACKEND;
    }
  }, 60_000);
});
