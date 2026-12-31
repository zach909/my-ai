#!/usr/bin/env node
/**
 * Builds the iPhone app for real iPhones, as an archive that is ready to be signed (a Mac with Xcode; run
 * stage-ios.mjs and xcodegen first):
 *
 *   node scripts/release/archive-ios.mjs [build number]     -> mobile/ios/build/NeuroClaw.xcarchive
 *
 * Signing in with Apple while archiving asks for a registered iPhone, which a new account does not have. So the archive
 * is made without an account and carries only a list of what the app may use (its entitlements); the export step
 * (.github/workflows/iphone.yml) puts the owner's own signature on it.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const IOS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../mobile/ios');
const build = process.argv[2];
if (build !== undefined && !/^[1-9]\d{0,17}$/.test(build)) { console.error(`not a build number: ${build}`); process.exit(1); }
const archive = path.join(IOS, 'build/NeuroClaw.xcarchive');

const made = spawnSync('xcodebuild', ['archive', '-project', 'NeuroClaw.xcodeproj', '-scheme', 'NeuroClaw', '-configuration', 'Release',
  '-destination', 'generic/platform=iOS', '-archivePath', archive, 'CODE_SIGNING_ALLOWED=NO', ...(build ? [`CURRENT_PROJECT_VERSION=${build}`] : [])],
{ cwd: IOS, encoding: 'utf8', maxBuffer: 1 << 28 });
if (made.status !== 0) {
  const out = `${made.stdout ?? ''}${made.stderr ?? ''}${made.error?.message ?? ''}`;
  const errors = [...new Set(out.split('\n').filter((l) => /error:/.test(l)))].slice(0, 30);
  for (const e of errors) console.log(`::error::${e.replace(/^.*\/mobile\/ios\//, '')}`);
  console.log(out.split('\n').slice(-30).join('\n'));
  process.exit(1);
}
const app = path.join(archive, 'Products/Applications/NeuroClaw.app');
const list = path.join(IOS, 'NeuroClaw/NeuroClaw.entitlements');
const wanted = [...readFileSync(list, 'utf8').matchAll(/<key>([^<]+)<\/key>/g)].map((m) => m[1]);
execFileSync('codesign', ['--force', '--sign', '-', '--entitlements', list, app], { stdio: 'inherit' });
const kept = execFileSync('codesign', ['-d', '--entitlements', '-', '--xml', app], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const lost = ['com.apple.developer.healthkit', 'com.apple.developer.homekit'].filter((e) => !kept.includes(e));
if (lost.length) {
  console.log(`::error::the archive lost ${lost.join(', ')}. The project's list names ${wanted.join(', ') || 'nothing'}; the app carries: ${kept.replace(/\s+/g, ' ').slice(0, 600) || 'nothing'}`);
  process.exit(1);
}
console.log(app);
