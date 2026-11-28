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
});
