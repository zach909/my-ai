/**
 * The Android app's Gradle build copies the shared engine, server and model into the APK from elsewhere in the
 * repo. When folders move (Android/ was added on 2026-11-28) a stale relative path makes Gradle copy nothing or
 * fail. Every path the build reads must exist, or be a generated bundle whose builder exists.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT = path.join(ROOT, 'Android', 'android');
const GENERATED = { 'mobile/server/bundle/neuroclaw-server.js': 'scripts/release/build-mobile-server.mjs' };

test('every rootProject.file path in the Android build points inside the repo at something real', () => {
  const gradle = readFileSync(path.join(PROJECT, 'app', 'build.gradle.kts'), 'utf8');
  const paths = [...gradle.matchAll(/rootProject\.file\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.ok(paths.length >= 5, 'the build copies the engine, the server and the model');
  for (const p of paths) {
    const abs = path.resolve(PROJECT, p);
    const rel = path.relative(ROOT, abs).split(path.sep).join('/');
    assert.ok(!rel.startsWith('..'), `${p} leaves the repo`);
    if (GENERATED[rel]) { assert.ok(existsSync(path.join(ROOT, GENERATED[rel])), `${rel} is built by ${GENERATED[rel]}`); continue; }
    assert.ok(existsSync(abs), `${p} (${rel}) does not exist`);
  }
});
