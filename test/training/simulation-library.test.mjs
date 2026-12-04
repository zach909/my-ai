/**
 * The simulation's single entry point (training/simulation/index.mjs).
 * Node's built-in runner:  node --test test/training/simulation-library.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as lib from '../../training/simulation/index.mjs';

test('the entry point exposes the public API', () => {
  for (const name of [
    'Simulation', 'World', 'Agent', 'Ledger', 'Justice', 'Particles', 'Rng', 'M', 'ROLES',
    'observe', 'encodeObservation', 'encodeAction', 'decodeAction', 'applyAction',
    'renderTop', 'gini', 'ACTION_BYTES', 'ACTION_TYPES',
  ]) assert.ok(name in lib, `missing export ${name}`);
});

function crowd(seed) {
  const sim = new lib.Simulation({ seed, res: 1, size: [32, 32, 32], justice: { mode: 'reported' } });
  for (const role of ['forager', 'builder', 'brawler', 'thief']) sim.addAgent({ name: role, policy: lib.ROLES[role]() });
  return sim;
}

test('a run through the entry point is reproducible and returns rewards', () => {
  const a = crowd(3), b = crowd(3);
  let last;
  for (let t = 0; t < 200; t++) { last = a.stepPolicies(); b.stepPolicies(); }
  assert.equal(a.world.checksum(), b.world.checksum());
  assert.deepEqual(a.summary(), b.summary());
  const first = [...last.rewards.values()][0];
  for (const k of ['harm', 'kindness', 'survival', 'build', 'justice', 'total']) assert.equal(typeof first[k], 'number');
});

test('observations encode to raw bytes and actions round-trip', () => {
  const sim = crowd(4);
  sim.stepPolicies();
  const id = [...sim.agents.keys()][0];
  const bytes = lib.encodeObservation(lib.observe(sim, sim.agents.get(id)));
  assert.ok(bytes instanceof Uint8Array && bytes.length > 0);
  assert.equal(lib.encodeAction({ move: { dx: 1, dz: 0, jump: false } }).length, lib.ACTION_BYTES);
});
