// Reference points for the harness numbers, on the SAME data (loadData: docs/ + wiki/, same train/val/test split).
// Node built-ins only (zlib). Reports held-out test cost in nats per byte, the unit the harness uses.
//   node benchmarks/reference_points.mjs [--orders 1,2,3,4,5,6] [--out benchmarks/results/reference/points.json]
// Rows:
//   gzip -9 / brotli q11 of the test split alone, and "with train as context": size(train+test) - size(train),
//   i.e. what the compressor needs for the test bytes once it has seen the training bytes (deflate only sees a 32 KiB window).
//   Byte n-gram (order k, Witten-Bell interpolation down to a uniform 1/256), counts from the train split, scored on test.
import { gzipSync, brotliCompressSync, constants } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { loadData } from './mesh_vs_attention.mjs';

const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : f; };
const ORDERS = opt('orders', '0,1,2,3,4,5,6').split(',').map(Number);
const LN2 = Math.log(2);
const data = loadData(), { train, test } = data;
const sha = (b) => createHash('sha256').update(b).digest('hex').slice(0, 16);
const rows = [];
const add = (name, nats, note = '') => { rows.push({ name, natsPerByte: nats, bitsPerByte: nats / LN2, note }); };

const gz = (b) => gzipSync(b, { level: 9 }).length;
const br = (b) => brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: b.length } }).length;
const both = Buffer.concat([Buffer.from(train), Buffer.from(test)]);
add('gzip -9, test alone', gz(test) * 8 * LN2 / test.length, 'includes header bytes');
add('gzip -9, train as context', (gz(both) - gz(train)) * 8 * LN2 / test.length, 'deflate window is 32 KiB, so little of train helps');
add('brotli q11, test alone', br(test) * 8 * LN2 / test.length, 'brotli also carries a built-in English dictionary');
add('brotli q11 win 16 MiB, train as context', (br(both) - br(train)) * 8 * LN2 / test.length, '');

// Witten-Bell interpolated byte n-gram. ctx key = previous k bytes.
function ngram(K) {
  const tabs = Array.from({ length: K + 1 }, () => new Map()); // key -> {tot, types, c: Map(byte->count)}
  const keyOf = (a, i, k) => { let s = ''; for (let j = i - k; j < i; j++) s += String.fromCharCode(a[j]); return s; };
  for (let i = 0; i < train.length; i++) for (let k = 0; k <= K && k <= i; k++) {
    const key = keyOf(train, i, k); let e = tabs[k].get(key); if (!e) tabs[k].set(key, (e = { tot: 0, c: new Map() }));
    e.tot++; e.c.set(train[i], (e.c.get(train[i]) || 0) + 1);
  }
  let nll = 0;
  for (let i = 0; i < test.length; i++) {
    let p = 1 / 256; const y = test[i];
    for (let k = 0; k <= K && k <= i; k++) {
      const e = tabs[k].get(keyOf(test, i, k)); if (!e) break;
      const lam = e.tot / (e.tot + e.c.size); p = lam * ((e.c.get(y) || 0) / e.tot) + (1 - lam) * p;
    }
    nll -= Math.log(p);
  }
  return nll / test.length;
}
for (const K of ORDERS) add(`byte ${K + 1}-gram (order ${K}), Witten-Bell, counts from train`, ngram(K), K === 0 ? 'order 0 = unigram' : '');

const out = { trainBytes: train.length, testBytes: test.length, trainSha: sha(train), testSha: sha(test), rows, at: new Date().toISOString() };
const file = resolve(opt('out', 'benchmarks/results/reference/points.json')); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(out, null, 1));
console.log(`train ${train.length} bytes, test ${test.length} bytes (sha ${out.testSha})`);
for (const r of rows) console.log(`${r.name.padEnd(48)} ${r.natsPerByte.toFixed(4)} nats/byte  ${r.bitsPerByte.toFixed(3)} bits/byte  ${r.note}`);
