/**
 * Connection operations: every mesh connection can compute more than
 * weight * activation, and every neuron can combine its inputs with more
 * than a sum. See edge-ops.ts for how the mesh uses them, catalog.ts for
 * where each operation on the owner's lists lives, and
 * docs/connection-ops.md for how to turn it on.
 */
export * as scalar from './scalar.js';
export * as numtheory from './numtheory.js';
export * as algebra from './algebra.js';
export * as calculus from './calculus.js';
export * as transforms from './transforms.js';
export * as foundations from './foundations.js';
export * from './edge-ops.js';
export { CATALOG, type CatalogRow, type CatalogStatus } from './catalog.js';
export { BOUND, fin } from './safe.js';
