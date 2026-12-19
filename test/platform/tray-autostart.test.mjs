/**
 * "Start at login" for the top bar icon (scripts/tray/autostart.mjs): the sign-in entry runs this copy of the launcher
 * with --hidden, is rewritten when the app moves, and is removed when turned off. Never a browser.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { autostartEntry, autostartPath, syncAutostart } from '../../scripts/tray/autostart.mjs';
import { windowShape } from '../../scripts/desktop-launcher.mjs';

test('the sign-in entry starts the launcher hidden, from this copy of the app', () => {
  const t = autostartEntry({ node: '/opt/neuroclaw/runtime/node', launcher: '/opt/neuroclaw/app/scripts/desktop-launcher.mjs' });
  assert.match(t, /^\[Desktop Entry\]\nType=Application\n/);
  assert.match(t, /^Exec="\/opt\/neuroclaw\/runtime\/node" "\/opt\/neuroclaw\/app\/scripts\/desktop-launcher.mjs" "--hidden"$/m);
  assert.match(t, /^X-GNOME-Autostart-enabled=true$/m);
  assert.match(t, /^NoDisplay=true$/m);
  assert.doesNotMatch(t, /xdg-open|firefox|chrom|--browser/i, 'it opens no browser');
  const src = autostartEntry({ node: '/usr/bin/node', launcher: '/home/z/my ai/scripts/desktop-launcher.mjs', appHome: '/home/z/my ai', workDir: '/home/z/my ai' });
  assert.match(src, /^Exec="env" "NEUROCLAW_APP_HOME=\/home\/z\/my ai" "NEUROCLAW_AUTO_UPDATE=0" "\/usr\/bin\/node" "\/home\/z\/my ai\/scripts\/desktop-launcher.mjs" "--hidden"$/m);
  assert.match(src, /^Path=\/home\/z\/my ai$/m);
  assert.match(autostartEntry({ node: '/a/100%/node', launcher: '/a/$x.mjs' }), /Exec="\/a\/100%%\/node" "\/a\/\\\\\$x.mjs"/, 'quoted as the Desktop Entry spec says');
});

test('the entry lives in the autostart folder every freedesktop desktop reads', () => {
  assert.equal(autostartPath({}, '/home/z'), '/home/z/.config/autostart/neuroclaw-tray.desktop');
  assert.equal(autostartPath({ XDG_CONFIG_HOME: '/cfg' }, '/home/z'), '/cfg/autostart/neuroclaw-tray.desktop');
  assert.equal(autostartPath({ XDG_CONFIG_HOME: 'relative' }, '/home/z'), '/home/z/.config/autostart/neuroclaw-tray.desktop');
});

test('on writes the entry (and rewrites it when the app moved), off removes it', () => {
  const home = mkdtempSync(path.join(tmpdir(), 'nc-autostart-'));
  try {
    const file = path.join(home, '.config', 'autostart', 'neuroclaw-tray.desktop');
    const base = { node: '/n', launcher: '/a/desktop-launcher.mjs', env: {}, home };
    assert.deepEqual(syncAutostart({ ...base, on: true }), { on: true, path: file, changed: true });
    assert.match(readFileSync(file, 'utf8'), /"\/a\/desktop-launcher.mjs" "--hidden"/);
    assert.equal(syncAutostart({ ...base, on: true }).changed, false, 'nothing to do the second time');
    assert.equal(syncAutostart({ ...base, launcher: '/b/desktop-launcher.mjs', on: true }).changed, true, 'the app moved');
    assert.match(readFileSync(file, 'utf8'), /\/b\/desktop-launcher.mjs/);
    assert.deepEqual(syncAutostart({ ...base, on: false }), { on: false, path: file, changed: true });
    assert.equal(existsSync(file), false);
    assert.equal(syncAutostart({ ...base, on: true, env: { NEUROCLAW_START_AT_LOGIN: '0' } }).on, false, 'the env switch wins');
    assert.equal(existsSync(file), false);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('--hidden reaches the window program and marks the launcher as started hidden', () => {
  const s = windowShape(['--hidden']);
  assert.ok(s.hostArgs.includes('--hidden'));
  assert.equal(s.hidden, true);
  assert.equal(s.instance, 'launcher');
  assert.equal(windowShape([]).hidden, false);
});
