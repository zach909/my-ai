/**
 * The app icon (interface/platform/icon.ts) and the dock / app menu entry a copy that no package installed writes for
 * itself (scripts/desktop-entry.mjs). Needs `node scripts/build-backend.mjs` first.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { renderIconPng } from '../../dist/interface/platform/icon.js';
import { ICON_SIZES, entryPaths, syncDesktopEntry } from '../../scripts/desktop-entry.mjs';

/** The icon's pixels as [r, g, b, a] by x and y (our PNGs are one IDAT, 8-bit RGBA, no row filter). */
function pixels(png) {
  const size = png.readUInt32BE(16);
  const at = png.indexOf('IDAT');
  const raw = inflateSync(png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4)));
  return { size, at: (x, y) => [...raw.subarray(y * (size * 4 + 1) + 1 + x * 4, y * (size * 4 + 1) + 5 + x * 4)] };
}

test('the icon is neutral: only the agent in the middle has colour, and nothing is orange or blue', () => {
  for (const size of [16, 32, 48, 128, 512]) {
    const p = pixels(renderIconPng(size));
    assert.equal(p.size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const [r, g, b, a] = p.at(x, y);
        if (!a) continue;
        const spread = Math.max(r, g, b) - Math.min(r, g, b);
        const fromMiddle = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / size;
        if (fromMiddle > 0.25) assert.ok(spread <= 6, `${size}px: colour outside the sphere at ${x},${y}: ${[r, g, b]}`);
        if (spread > 40) assert.ok(g >= b && g > r * 0.7, `${size}px: orange or blue at ${x},${y}: ${[r, g, b]}`);
      }
    }
  }
});

test('a rounded tile with see-through corners; the maskable one fills the square', () => {
  for (const size of [16, 48, 512]) {
    const p = pixels(renderIconPng(size));
    for (const [x, y] of [[0, 0], [size - 1, 0], [0, size - 1], [size - 1, size - 1]]) assert.ok(p.at(x, y)[3] < 128, `${size}px corner`);
    assert.equal(p.at(size / 2, size / 2)[3], 255);
  }
  const m = pixels(renderIconPng(192, true));
  assert.equal(m.at(0, 0)[3], 255);
});

function sandbox(run) {
  const home = mkdtempSync(path.join(tmpdir(), 'nc-entry-'));
  const env = { XDG_DATA_DIRS: path.join(home, 'system') };
  const args = { node: '/usr/bin/node', launcher: '/home/z/my ai/scripts/desktop-launcher.mjs', appHome: '/home/z/my ai', renderIcon: renderIconPng, env, home };
  try { run({ home, env, args, at: entryPaths(env, home) }); } finally { rmSync(home, { recursive: true, force: true }); }
}

test('a copy run from its source gets its name and icon in the dock, and starts that same copy', () => sandbox(({ args, at }) => {
  assert.equal(syncDesktopEntry(args), 'written');
  const t = readFileSync(at.entry, 'utf8');
  assert.match(t, /^Name=NeuroClaw$/m);
  assert.match(t, /^Icon=neuroclaw$/m);
  assert.match(t, /^StartupWMClass=neuroclaw$/m, 'the window program calls itself neuroclaw');
  assert.match(t, /^Exec="env" "NEUROCLAW_APP_HOME=\/home\/z\/my ai" "NEUROCLAW_AUTO_UPDATE=0" "\/usr\/bin\/node" "\/home\/z\/my ai\/scripts\/desktop-launcher.mjs"$/m);
  assert.doesNotMatch(t, /xdg-open|firefox|chrom|--browser/i, 'it opens no browser');
  for (const s of ICON_SIZES) assert.ok(readFileSync(at.icon(s)).equals(renderIconPng(s)), `${s}px`);
  assert.equal(syncDesktopEntry(args), 'current', 'nothing to do the second time');
  assert.equal(syncDesktopEntry({ ...args, launcher: '/new/desktop-launcher.mjs' }), 'written', 'the app moved');
  assert.match(readFileSync(at.entry, 'utf8'), /"\/new\/desktop-launcher.mjs"/);
}));

test('the package\'s entry wins, someone else\'s is kept, and the switch removes ours', () => sandbox(({ home, args, at, env }) => {
  mkdirSync(path.dirname(at.entry), { recursive: true });
  writeFileSync(at.entry, '[Desktop Entry]\nName=Mine\n');
  assert.equal(syncDesktopEntry(args), 'kept');
  assert.equal(readFileSync(at.entry, 'utf8'), '[Desktop Entry]\nName=Mine\n');
  assert.equal(syncDesktopEntry({ ...args, env: { ...env, NEUROCLAW_DESKTOP_ENTRY: '0' } }), 'off');
  assert.ok(existsSync(at.entry), 'not ours to remove');

  rmSync(at.entry);
  assert.equal(syncDesktopEntry(args), 'written');
  assert.equal(syncDesktopEntry({ ...args, env: { ...env, NEUROCLAW_DESKTOP_ENTRY: '0' } }), 'off');
  assert.ok(!existsSync(at.entry) && !existsSync(at.icon(48)));

  assert.equal(syncDesktopEntry(args), 'written');
  const system = path.join(home, 'system', 'applications', 'neuroclaw.desktop');
  mkdirSync(path.dirname(system), { recursive: true });
  writeFileSync(system, '[Desktop Entry]\n');
  assert.equal(syncDesktopEntry(args), 'system');
  assert.ok(!existsSync(at.entry) && !existsSync(at.icon(48)), 'ours no longer hides the package\'s');
}));
