/**
 * NeuroClaw's icon on the desktop (scripts/desktop-icon.mjs): a copy of the app menu entry in the desktop folder, that
 * the person can delete for good, and the extension that draws it on plain GNOME.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { desktopEntry, entryPaths } from '../../scripts/desktop-entry.mjs';
import { desktopFolder, syncDesktopIcon } from '../../scripts/desktop-icon.mjs';
import { GNOME_UUID, gnomeExtensionFiles } from '../../scripts/tray/gnome-extension.mjs';
import { showDesktopIconOnGnome } from '../../scripts/tray/tray.mjs';

function sandbox(run) {
  const home = mkdtempSync(path.join(tmpdir(), 'nc-desktop-'));
  const env = { XDG_DATA_DIRS: path.join(home, 'system') };
  const calls = [];
  const entry = entryPaths(env, home).entry;
  const put = (file, text) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, text); };
  put(entry, desktopEntry({ exec: '"/n" "/a/desktop-launcher.mjs"' }));
  mkdirSync(path.join(home, 'Desktop'));
  const icon = path.join(home, 'Desktop', 'neuroclaw.desktop');
  try { run({ home, env, entry, icon, put, calls, args: { env, home, run: (...c) => { calls.push(c); return { status: 0 }; } } }); } finally { rmSync(home, { recursive: true, force: true }); }
}

test('the icon starts what the app menu starts, can be started, and follows the app when it moves', () => sandbox(({ args, icon, entry, put, calls }) => {
  const first = syncDesktopIcon(args);
  assert.deepEqual([first.did, first.on, first.setting], ['written', true, true]);
  const text = readFileSync(icon, 'utf8');
  assert.equal(text.replace('X-NeuroClaw-Desktop-Icon=1\n', ''), readFileSync(entry, 'utf8'));
  assert.equal(statSync(icon).mode & 0o777, 0o755);
  assert.deepEqual(calls.map(([, a]) => a.find((x) => x.startsWith('metadata::'))), ['metadata::trusted', 'metadata::xfce-exe-checksum']);
  assert.equal(syncDesktopIcon({ ...args, setting: true }).did, 'current');
  put(entry, desktopEntry({ exec: '"/n" "/b/desktop-launcher.mjs"' }));
  assert.equal(syncDesktopIcon({ ...args, setting: true }).did, 'written');
  assert.match(readFileSync(icon, 'utf8'), /\/b\/desktop-launcher/);
}));

test('a deleted icon stays deleted until the switch puts it back; off removes it', () => sandbox(({ args, icon, env }) => {
  syncDesktopIcon(args);
  rmSync(icon);
  const r = syncDesktopIcon({ ...args, setting: true });
  assert.deepEqual([r.did, r.on, r.setting], ['deleted', false, false]);
  assert.equal(syncDesktopIcon({ ...args, setting: false }).did, 'off');
  assert.ok(!existsSync(icon));
  assert.equal(syncDesktopIcon({ ...args, setting: true, force: true }).did, 'written');
  assert.equal(syncDesktopIcon({ ...args, setting: true, env: { ...env, NEUROCLAW_DESKTOP_ICON: '0' } }).did, 'removed');
  assert.ok(!existsSync(icon));
}));

test('someone else\'s file is never touched; the link the old installer left is replaced', () => sandbox(({ args, icon, entry }) => {
  writeFileSync(icon, '[Desktop Entry]\nName=Mine\n');
  assert.equal(syncDesktopIcon(args).did, 'kept');
  assert.equal(syncDesktopIcon({ ...args, setting: false }).did, 'off');
  assert.equal(readFileSync(icon, 'utf8'), '[Desktop Entry]\nName=Mine\n');
  writeFileSync(icon, `[Desktop Entry]\nType=Link\nName=Neuroclaw AI\nURL=${entry}\n`);
  assert.equal(syncDesktopIcon(args).did, 'written');
  assert.match(readFileSync(icon, 'utf8'), /^Type=Application$/m);
}));

test('the desktop folder is the one the desktop uses; the package\'s entry is used when it is the only one', () => sandbox(({ args, home, env, entry, put }) => {
  put(path.join(home, '.config', 'user-dirs.dirs'), '# x\nXDG_DESKTOP_DIR="$HOME/Schreib tisch"\n');
  assert.equal(desktopFolder(env, home), null, 'not there: it is not made');
  assert.equal(syncDesktopIcon(args).did, 'no-folder');
  mkdirSync(path.join(home, 'Schreib tisch'));
  rmSync(entry);
  assert.equal(syncDesktopIcon(args).did, 'no-entry');
  put(path.join(home, 'system', 'applications', 'neuroclaw.desktop'), desktopEntry({ exec: 'neuroclaw' }));
  assert.equal(syncDesktopIcon(args).file, path.join(home, 'Schreib tisch', 'neuroclaw.desktop'));
  put(path.join(home, '.config', 'user-dirs.dirs'), 'XDG_DESKTOP_DIR="$HOME/"\n');
  assert.equal(desktopFolder(env, home), null, 'the home folder means no desktop folder');
}));

test('plain GNOME gets the extension that draws the icon; other desktops and Ubuntu\'s GNOME do not need it', () => sandbox(({ home }) => {
  for (const v of [43, 46]) assert.match(gnomeExtensionFiles(v)['extension.js'], /new NeuroClawTray\(\), new NeuroClawDesktopIcon\(\)/);
  const run = (cmd, a) => ({ status: 0, stdout: cmd === 'gnome-extensions' && a[0] === 'list' ? enabled : '@as []' });
  let enabled = 'ding@rastersoft.com\n';
  const go = (desk) => showDesktopIconOnGnome({ env: { XDG_CURRENT_DESKTOP: desk }, run, home, version: 46 });
  const file = path.join(home, '.local', 'share', 'gnome-shell', 'extensions', GNOME_UUID, 'extension.js');
  assert.equal(go('KDE'), false);
  assert.equal(go('ubuntu:GNOME'), false);
  assert.ok(!existsSync(file));
  enabled = '';
  assert.equal(go('GNOME'), true);
  assert.ok(existsSync(file));
}));
