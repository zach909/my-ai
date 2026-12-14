// One GRU. The benchmark harness compares the mesh with a GRU; two GRU implementations would make two sets of numbers that must not be
// compared (this happened: lib/res-lm.mjs and lib/tiny-lm.mjs each define one). Rule: exactly one non-legacy file defines the GRU update,
// the harness imports nothing from the legacy files, and every legacy file says so in its header. Legacy files are kept, not deleted.
//
//   node --test benchmarks/one-gru.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const LEGACY = ['resource_compare.mjs', 'resource_report.mjs', 'lib/res-lm.mjs']; // second harness + its GRU; kept for their stored results
const GRU_UPDATE = /\(1 - z\) \* n \+ z \*/; // the GRU state update h' = (1 - z) * n + z * h
const files = [...readdirSync(HERE).filter((f) => f.endsWith('.mjs')), ...readdirSync(join(HERE, 'lib')).filter((f) => f.endsWith('.mjs')).map((f) => 'lib/' + f)]
  .filter((f) => !f.endsWith('.test.mjs'));
const src = (f) => readFileSync(join(HERE, f), 'utf8');

test('exactly one non-legacy file defines a GRU, and it is lib/tiny-lm.mjs', () => {
  const defining = files.filter((f) => !LEGACY.includes(f) && GRU_UPDATE.test(src(f)));
  assert.deepEqual(defining, ['lib/tiny-lm.mjs']);
});

test('the harness and its libraries import nothing from the legacy files', () => {
  for (const f of files.filter((x) => !LEGACY.includes(x)))
    for (const l of LEGACY) assert.ok(!new RegExp(`from\\s+['"][./]*(?:lib/)?${l.replace('lib/', '').replace('.', '\\.')}['"]`).test(src(f)), `${f} imports legacy ${l}`);
});

test('every legacy file that defines or drives a second GRU says LEGACY in its first lines', () => {
  for (const l of LEGACY) assert.match(src(l).split('\n').slice(0, 6).join('\n'), /LEGACY/, `${l} is missing its LEGACY header`);
});
