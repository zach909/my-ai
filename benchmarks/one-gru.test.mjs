// One GRU only: harness.mjs must reach exactly one GRU implementation (lib/tiny-lm.mjs), never the legacy res-lm one,
// and the legacy files must say they are not comparable. Run: node --test benchmarks/one-gru.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const IMPORT = /(?:from\s+|import\s*\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g;
const GRU_DEF = /function\s+gru\w*\s*\(|class\s+\w*GRU\w*|\bgruFwd\s*=|\bgruStep\s*=/i;

/** Every file reachable from `entry` through relative static or dynamic imports. */
function reachable(entry) {
  const seen = new Set(), todo = [entry];
  while (todo.length) {
    const f = todo.pop(); if (seen.has(f) || !existsSync(f)) continue; seen.add(f);
    const src = readFileSync(f, 'utf8'); let m; IMPORT.lastIndex = 0;
    while ((m = IMPORT.exec(src))) todo.push(resolve(dirname(f), m[1]));
  }
  return [...seen];
}
const rel = (f) => f.slice(HERE.length + 1);

test('harness.mjs does not reach the legacy res-lm / resource_compare files', () => {
  const files = reachable(join(HERE, 'harness.mjs')).map(rel);
  for (const bad of ['lib/res-lm.mjs', 'resource_compare.mjs', 'resource_report.mjs']) assert.ok(!files.includes(bad), `${bad} is reachable from harness.mjs`);
});

test('exactly one GRU implementation is reachable from harness.mjs, and it is the one in lib/tiny-lm.mjs', () => {
  const defs = reachable(join(HERE, 'harness.mjs')).filter((f) => GRU_DEF.test(readFileSync(f, 'utf8'))).map(rel);
  assert.deepEqual(defs, ['lib/tiny-lm.mjs']);
});

test('the legacy files carry the "not comparable" banner', () => {
  for (const f of ['resource_compare.mjs', 'resource_report.mjs', 'lib/res-lm.mjs']) assert.match(readFileSync(join(HERE, f), 'utf8').slice(0, 400), /NOT COMPARABLE/, f);
});

test('the legacy runner and the harness are the only two entry points that define a GRU between them (so a third cannot sneak in)', () => {
  const all = ['harness.mjs', 'resource_compare.mjs', 'mesh_vs_attention.mjs', 'lib/tiny-lm.mjs', 'lib/res-lm.mjs', 'lib/sizing.mjs', 'lib/flops.mjs', 'lib/complexity.mjs', 'lib/quant.mjs'];
  const defs = all.filter((f) => GRU_DEF.test(readFileSync(join(HERE, f), 'utf8'))).sort();
  assert.deepEqual(defs, ['lib/res-lm.mjs', 'lib/tiny-lm.mjs']);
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
