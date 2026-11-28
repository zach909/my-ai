/**
 * The training simulation as one importable library.
 *
 *   import { Simulation, ROLES, encodeObservation } from './training/simulation/index.mjs';
 *
 *   const sim = new Simulation({ seed: 1, res: 1, justice: { mode: 'reported' } });
 *   sim.addAgent({ name: 'learner', policy: ROLES.forager() });
 *   for (let t = 0; t < 1000; t++) sim.stepPolicies();
 *
 * Only re-exports of this folder's own modules. Node built-ins only, no packages.
 */
export * from './sim.mjs';
export * from './world.mjs';
export * from './materials.mjs';
export * from './agent.mjs';
export * from './actions.mjs';
export * from './observe.mjs';
export * from './policies.mjs';
export * from './ledger.mjs';
export * from './justice.mjs';
export * from './particles.mjs';
export * from './bodies.mjs';
export * from './random.mjs';
export * from './render.mjs';
