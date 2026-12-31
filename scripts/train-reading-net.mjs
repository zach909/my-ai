#!/usr/bin/env node
/**
 * Trains the reading net (models && skills/core/reading-net.ts) and writes its weights as text.
 *
 *   node scripts/build-backend.mjs && node scripts/train-reading-net.mjs           measure on held-out words, then write
 *   node scripts/train-reading-net.mjs --check                                     only measure
 *
 * Measured by five rounds in turn: each word is read once by a net that never saw it.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url)), core = 'models && skills/core/';
const load = f => import(new URL(`../dist/${encodeURI(core + f)}`, import.meta.url));
const { SPOKEN_WORDS } = await load('reading-words.js');
const { trainReading, bySpellingRules } = await load('reading-net.js');

/** Fewest changes that turn one list of sounds into the other. */
function apart(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return row[b.length];
}
const bare = s => s.replace(/'/g, '');
const tally = () => ({ sounds: 0, wrong: 0, words: 0, right: 0, stress: 0, beats: 0 });
function mark(t, want, got) {
  t.sounds += bare(want).length; t.wrong += apart(bare(want), bare(got)); t.words++; if (bare(want) === bare(got)) t.right++;
  if (want.includes("'") && got.includes("'")) { const v = s => [...s.slice(0, s.indexOf("'"))].filter(c => 'aeiou@AEIOUcQWYR'.includes(c)).length; t.beats++; if (v(want) === v(got)) t.stress++; }
}
const pct = (a, b) => `${(100 * a / b).toFixed(1)}%`;
const say = (name, t) => console.log(`${name.padEnd(12)} sounds right ${pct(t.sounds - t.wrong, t.sounds)}, whole words right ${pct(t.right, t.words)}${t.beats ? `, stress right ${pct(t.stress, t.beats)}` : ''}`);

const words = Object.entries(SPOKEN_WORDS), net = tally(), rules = tally(), started = Date.now();
for (let fold = 0; fold < 5; fold++) {
  const { read } = trainReading(words.filter((_, i) => i % 5 !== fold));
  for (const [w, s] of words.filter((_, i) => i % 5 === fold)) { mark(net, s, read(w)); mark(rules, s, bySpellingRules(w).join('')); }
}
console.log(`${words.length} words, each read by a net that never saw it (${((Date.now() - started) / 1000).toFixed(0)} s)`);
say('reading net', net); say('rules alone', rules);
if (process.argv.includes('--check')) process.exit(0);

const { weights } = trainReading(words);
const out = join(root, core, 'reading-net-weights.ts');
writeFileSync(out, `/** Written by scripts/train-reading-net.mjs: what the reading net learned, one byte a weight. Do not edit by hand. */
import type { ReadingWeights } from "./reading-net.js";
export const READING_WEIGHTS: ReadingWeights = {
  sounds: ${JSON.stringify(weights.sounds)},
  hidden: ${weights.hidden}, scale: ${JSON.stringify(weights.scale)},
  w: [
${weights.w.match(/.{1,160}/g).map(l => `    "${l}",`).join('\n')}
  ].join(""),
};
`);
console.log(`Written: ${out}`);
