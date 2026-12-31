#!/usr/bin/env node
/**
 * Put one fixed version of Bun first on PATH for the rest of a CI job (Linux x64).
 *
 * The app runs on Bun, and GitHub's runners do not ship it, so tests of what runs in Bun could not run there (Zach,
 * Dec 27: "Put Bun in the test job"). It comes from Bun's own GitHub release, and is used only if its SHA-256 is the
 * one written here. No setup action and no install script. To move to a newer Bun, change both values below: the sum is
 * on the bun-linux-x64-baseline.zip line of that release's SHASUMS256.txt.
 *
 *   node scripts/release/use-bun.mjs
 *
 * Writes the directory to $GITHUB_PATH. Fails, saying why, when Bun cannot be had.
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const VERSION = '1.4.5';
const NAME = 'bun-linux-x64-baseline'; // runs on every x64 processor a runner may have
const SHA256 = 'dcb23a18a1c2fff12d57bcef696dbbb42eb67fde29f43816ecb595459a24c463';

const fail = (why) => { console.error(`Bun ${VERSION} is not set up: ${why}`); process.exit(1); };
if (process.platform !== 'linux' || process.arch !== 'x64') fail(`this is for Linux x64, not ${process.platform} ${process.arch}`);

const url = `https://github.com/oven-sh/bun/releases/download/bun-v${VERSION}/${NAME}.zip`;
let zip = null, why = '';
for (let attempt = 1; attempt <= 3 && !zip; attempt++) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!r.ok) throw new Error(`the download answered ${r.status}`);
    zip = Buffer.from(await r.arrayBuffer());
  } catch (e) { why = e.message; if (attempt < 3) await new Promise((ok) => setTimeout(ok, attempt * 3000)); }
}
if (!zip) fail(why);
const sum = createHash('sha256').update(zip).digest('hex');
if (sum !== SHA256) fail(`the download's SHA-256 is ${sum}, not ${SHA256}`);

const dir = mkdtempSync(path.join(process.env.RUNNER_TEMP || tmpdir(), 'bun-'));
const file = path.join(dir, 'bun.zip');
writeFileSync(file, zip);
const unzip = spawnSync('unzip', ['-q', file, '-d', dir], { encoding: 'utf8' });
if (unzip.status !== 0) fail(`it does not unzip: ${unzip.stderr || unzip.error?.message}`);
const bin = path.join(dir, NAME);
const got = spawnSync(path.join(bin, 'bun'), ['--version'], { encoding: 'utf8' });
if (got.stdout?.trim() !== VERSION) fail(`it does not run: ${got.stderr || got.error?.message || got.stdout}`);
console.log(`using bun ${VERSION} from ${bin}`);
if (process.env.GITHUB_PATH) appendFileSync(process.env.GITHUB_PATH, bin + '\n');
