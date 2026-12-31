#!/usr/bin/env node
/**
 * check-bun-loop.mjs -- the owner's rule of 2026-12-30: "All communications must come in or out from the bun code loop.
 * No other ways. No tokenizer."
 *
 * What the AI reads and writes is Bun command code: core/open-model/command-io.ts for Kimi, core/mesh-code.ts for the
 * mesh, core/loop-net.ts for the network that does jobs in a file. This fails when code somewhere else starts to
 * put something into an AI, or takes something out of one, by itself:
 *
 *   mesh        bits put into or read from the mesh's neurons
 *   model       a model's own reading or writing called straight
 *   word-table  text cut into a model's word pieces
 *
 * .bun-loop-baseline.json lists every file that does so today, how often, and why. A count may go down, never up, and
 * a file that is not listed may have none. A new feature talks to the AI through runner.generate(), openBrain().chat()
 * or runMeshCode(); do not raise a count.
 *
 *   node scripts/check-bun-loop.mjs           check, exit 1 on a new way around the loop
 *   node scripts/check-bun-loop.mjs --list    every file, its count and why it is there
 *
 * It reads lines, so it cannot see a call hidden behind another name. Tests and training are not scanned. Node only.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BASELINE_FILE = path.join(ROOT, '.bun-loop-baseline.json');
const FOLDERS = /^(interface|models && skills|plugins|plugin_manager|src|scripts|extension-builder|extension_system)\//;
const SKIP = /(^|\/)(test|tests|dist|node_modules|static)\/|\.d\.ts$|\.test\.|^scripts\/check-bun-loop\.mjs$/;
const CODE = /\.(ts|js|mjs|cjs)$/;

export const RULES = [
  { id: 'mesh', re: /\bnew (ZipLoopInterface|WritingDoor)\(|\bmeshDoor\(|\.(sendBytes?|sendBit|nextOutputByte|receiveBytes?|receiveBits)\??\.?\(|\brunUntilStopped(Async)?\(/ },
  { id: 'model', re: /\b(model|kimi|zk|m|this\.kimi)\.(generate|generateMany|readOn|lookAhead|hiddenStates|hiddenStatesAfter|stateAfter)\(/ },
  { id: 'word-table', re: /\b(pieces|table|tok|tokenizer)\.encode\w*\(|\bnew (PieceTable|RankTable)\(/ },
];

/** The ways into or out of an AI in one file's text: { line, rule }. Lines that are only a comment do not count. */
export function findWays(text) {
  return text.split('\n').flatMap((l, i) => (/^\s*(\/\/|\*|\/\*)/.test(l) ? [] : RULES.filter((r) => r.re.test(l)).map((r) => ({ line: i + 1, rule: r.id, text: l.trim() }))));
}

export function scan(root = ROOT) {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }).split('\0');
  const found = {};
  for (const f of files) {
    if (!FOLDERS.test(f) || SKIP.test(f) || !CODE.test(f)) continue;
    let text;
    try { text = readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
    const ways = findWays(text);
    if (ways.length) found[f] = ways;
  }
  return found;
}

/** What is new against the baseline, as lines a person can read. */
export function compare(found, baseline) {
  return Object.entries(found).flatMap(([f, ways]) => {
    const allowed = baseline[f]?.ways ?? 0;
    if (ways.length <= allowed) return [];
    return [`${f}: ${ways.length} way(s) into or out of the AI, ${allowed} allowed`, ...ways.map((w) => `    ${w.line} [${w.rule}] ${w.text.slice(0, 120)}`)];
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const found = scan();
  let baseline = {};
  try { baseline = JSON.parse(readFileSync(BASELINE_FILE, 'utf8')); } catch (e) { console.error(`cannot read ${BASELINE_FILE}: ${e.message}`); process.exit(1); }
  if (process.argv.includes('--list')) for (const [f, w] of Object.entries(found)) console.log(`${String(w.length).padStart(3)}  ${f}\n       ${baseline[f]?.why ?? 'NOT LISTED'}`);
  const bad = compare(found, baseline);
  if (bad.length) {
    console.error(`A new way into or out of the AI that is not the Bun loop:\n${bad.join('\n')}\nUse runner.generate(), openBrain().chat() or runMeshCode() instead (docs/BUN_LOOP.md).`);
    process.exit(1);
  }
  console.log(`check-bun-loop: no new way around the Bun loop (${Object.keys(found).length} known files).`);
}
