#!/usr/bin/env node
/**
 * Put one fixed version of Bun on a machine that has none: a CI job, the development container, the live USB image.
 *
 * The app runs on Bun, and GitHub's runners do not ship it, so tests of what runs in Bun could not run there (Zach,
 * Dec 27: "Put Bun in the test job"). It also installs the build tools, since npm is not used (scripts/setup.mjs). It
 * comes from Bun's own GitHub release, and is used only if its SHA-256 is the one written here. No setup action, no
 * install script, no unzip program. To move to a newer Bun, change the version and the sums below: they are the lines
 * for these files in that release's SHASUMS256.txt.
 *
 *   node scripts/release/use-bun.mjs                      first on PATH for the rest of a CI job ($GITHUB_PATH)
 *   node scripts/release/use-bun.mjs --to /usr/local/bin  into that folder, unless this version is already there
 *
 * Fails, saying why, when Bun cannot be had.
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const VERSION = '1.4.5';
/** Node's `platform-arch` -> Bun's file and its SHA-256. The baseline builds run on every x64 processor. */
export const BUILDS = {
  'linux-x64': ['bun-linux-x64-baseline', 'dcb23a18a1c2fff12d57bcef696dbbb42eb67fde29f43816ecb595459a24c463'],
  'linux-arm64': ['bun-linux-aarch64', '18656a3bf0ea5641f5796ae4213b75255579a70a0fded2f337933785568cdf84'],
  'darwin-x64': ['bun-darwin-x64-baseline', 'fb0121739a7e80e7511b6bfe4d2116422b48ba18a013acadef0c425348e95891'],
  'darwin-arm64': ['bun-darwin-aarch64', 'b5d6bc2e13caf14e57c89661e89efd073ff16165b41bfe43882616410609cd10'],
  'win32-x64': ['bun-windows-x64-baseline', '3c081c73865e7a3453a9d514cc2ba3d699880621bcf67bb17241ff5194cb1d4b'],
};

/** The bytes of the one file in `zip` whose path ends in `/name`, or null. Enough of the zip format for Bun's releases. */
export function fromZip(zip, name) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0) return null;
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    const method = zip.readUInt16LE(at + 10), packed = zip.readUInt32LE(at + 20), nameLength = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    if (zip.toString('utf8', at + 46, at + 46 + nameLength).endsWith(`/${name}`)) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const bytes = zip.subarray(start, start + packed);
      return method === 0 ? bytes : method === 8 ? inflateRawSync(bytes) : null;
    }
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return null;
}

async function main() {
  const fail = (why) => { console.error(`Bun ${VERSION} is not set up: ${why}`); process.exit(1); };
  const args = process.argv.slice(2);
  const to = args[0] === '--to' ? args[1] : null;
  if (args.length && !to) fail('use it with no arguments, or with --to <folder>');
  const build = BUILDS[`${process.platform}-${process.arch}`];
  if (!build) fail(`there is no checked build for ${process.platform} ${process.arch}`);
  const [name, sha256] = build;
  const program = process.platform === 'win32' ? 'bun.exe' : 'bun';
  const versionOf = (file) => spawnSync(file, ['--version'], { encoding: 'utf8' });
  if (to && versionOf(path.join(to, program)).stdout?.trim() === VERSION) { console.log(`bun ${VERSION} is already in ${to}`); return; }

  const url = `https://github.com/oven-sh/bun/releases/download/bun-v${VERSION}/${name}.zip`;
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
  if (sum !== sha256) fail(`the download's SHA-256 is ${sum}, not ${sha256}`);
  const bytes = fromZip(zip, program);
  if (!bytes) fail(`${program} is not in the download`);

  const bin = to ? path.resolve(to) : mkdtempSync(path.join(process.env.RUNNER_TEMP || tmpdir(), 'bun-'));
  mkdirSync(bin, { recursive: true });
  const file = path.join(bin, program);
  writeFileSync(`${file}.new`, bytes, { mode: 0o755 });
  renameSync(`${file}.new`, file);
  const got = versionOf(file);
  if (got.stdout?.trim() !== VERSION) fail(`it does not run: ${got.stderr || got.error?.message || got.stdout}`);
  console.log(`using bun ${VERSION} from ${bin}`);
  if (!to && process.env.GITHUB_PATH) appendFileSync(process.env.GITHUB_PATH, bin + '\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
