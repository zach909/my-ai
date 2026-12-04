/**
 * The virtual laboratory as one importable library: an AI investigates a sealed world (discovery,
 * prediction) and, with `designs: true`, makes things to a brief (creation).
 *
 *   import { Lab, scientist } from './training/lab/index.mjs';
 *   const lab = new Lab({ seed: 1, designs: true });
 *   scientist(lab.door());
 *   lab.report().score;
 *
 * Re-exports of this folder's own modules. Node built-ins only, no packages.
 */
export * from './lab.mjs';
export * from './physics.mjs';
export * from './scientists.mjs';
