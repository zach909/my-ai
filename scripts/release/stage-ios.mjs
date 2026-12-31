#!/usr/bin/env node
/**
 * Puts what the iPhone app carries where project.yml looks for it. Run it before `xcodegen`:
 *
 *   node scripts/build-backend.mjs && node scripts/release/stage-ios.mjs
 *
 *   mobile/ios/PhoneFiles/neuroclaw-server.js   the computer's own engine and server as one file (build-mobile-server.mjs)
 *   mobile/ios/PhoneFiles/engine.html           the empty page it runs in
 *   mobile/ios/PhoneFiles/app/                  the files the engine reads at run time, as in the Android app
 *   mobile/ios/Assets.xcassets                  the app icon, drawn by interface/platform/icon.ts
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const at = (...p) => path.join(ROOT, ...p);
const IOS = at('mobile/ios');
const FILES = path.join(IOS, 'PhoneFiles');
const ASSETS = path.join(IOS, 'Assets.xcassets');

if (!existsSync(at('dist/interface/platform/icon.js'))) {
  console.error('dist/ is missing: run  node scripts/build-backend.mjs  first (the app icon is drawn by it).');
  process.exit(1);
}
execFileSync(process.execPath, [at('scripts/release/build-mobile-server.mjs')], { cwd: ROOT, stdio: 'inherit' });

rmSync(FILES, { recursive: true, force: true });
mkdirSync(FILES, { recursive: true });
cpSync(at('mobile/server/bundle/neuroclaw-server.js'), path.join(FILES, 'neuroclaw-server.js'));
writeFileSync(path.join(FILES, 'engine.html'), '<!doctype html><html><head><meta charset="utf-8"></head><body><script src="neuroclaw-server.js"></script></body></html>\n');
for (const rel of ['package.json', 'models && skills/index.jsonl', 'models && skills/onebrain']) cpSync(at(rel), path.join(FILES, 'app', rel), { recursive: true });

const { renderIconPng, withoutAlpha } = await import(pathToFileURL(at('dist/interface/platform/icon.js')).href);
rmSync(ASSETS, { recursive: true, force: true });
const icon = path.join(ASSETS, 'AppIcon.appiconset');
mkdirSync(icon, { recursive: true });
const info = { author: 'xcode', version: 1 };
writeFileSync(path.join(ASSETS, 'Contents.json'), JSON.stringify({ info }, null, 2));
writeFileSync(path.join(icon, 'Contents.json'), JSON.stringify({ images: [{ filename: 'icon.png', idiom: 'universal', platform: 'ios', size: '1024x1024' }], info }, null, 2));
writeFileSync(path.join(icon, 'icon.png'), withoutAlpha(renderIconPng(1024, true)));
console.log('Staged the iPhone app in mobile/ios (PhoneFiles, Assets.xcassets). Next: cd mobile/ios && xcodegen');
