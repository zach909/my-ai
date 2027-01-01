/**
 * The owner's NO BROWSER rule (AGENTS.md): NeuroClaw never needs a web browser. Starting the app, the Ctrl+Alt+Space
 * popup, the AI OS menu entry and shortcut, the live USB and NeuroClaw's own desktop launchers all use NeuroClaw's own
 * window. The only exception is a feature whose job is to open something in the browser, marked `browser-ok:`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from './helpers.mjs';

const C = await import(path.join(ROOT, 'scripts', 'check-no-browser.mjs'));
const L = await import(path.join(ROOT, 'scripts', 'desktop-launcher.mjs'));

test('the repo has no browser use beyond the known baseline', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'check-no-browser.mjs')], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || r.stdout);
});

test('the check finds each way of reaching for a browser, and lets a marked exception through', () => {
  const finds = (line) => C.scanText(line).map((f) => f.rule);
  assert.deepEqual(finds("spawn('xdg-open', [url])"), ['opens-a-web-address']);
  assert.deepEqual(finds('Exec=xdg-open http://127.0.0.1:7861/'), ['opens-a-web-address']);
  assert.deepEqual(finds("spawn(browser, [`--app=${URL_}`])"), ['chromium-app-window']);
  assert.deepEqual(finds("const BROWSERS = ['google-chrome', 'chromium'];"), ['browser-program']);
  assert.deepEqual(finds('  chromium \\'), ['browser-program']);
  assert.deepEqual(finds("import { chromium } from 'playwright';"), ['browser-automation']);
  assert.deepEqual(finds('path: `${name}.webloc`,'), ['web-link-shortcut']);
  assert.deepEqual(finds("// browser-ok: an outside link opens in the browser\nspawn('xdg-open', [url])"), []);
  assert.deepEqual(finds(' * It used to open the page with xdg-open http://x/'), [], 'a comment can name a browser');
  assert.deepEqual(finds("spawn(process.execPath, ['scripts/desktop-launcher.mjs', '--page', '/pill'])"), []);
});

test('a new finding fails and a lower count passes', () => {
  const two = { 'a.ts': [{}, {}] };
  assert.equal(C.compare(two, { 'a.ts': 2 }).length, 0);
  assert.equal(C.compare(two, { 'a.ts': 1 }).length, 1);
  assert.equal(C.compare(two, {}).length, 1);
  assert.equal(C.compare({ 'a.ts': [{}] }, { 'a.ts': 2 }).length, 0);
});

test('the popup is NeuroClaw\'s own window on /pill, not a browser', () => {
  const src = readFileSync(path.join(ROOT, 'scripts', 'popup.mjs'), 'utf8');
  assert.match(src, /desktop-launcher\.mjs/);
  assert.doesNotMatch(src, /--app=|chromium|google-chrome/);
  const shape = L.windowShape(['--page', '/pill', '--size', '340x210', '--keep-above', '--title', 'NeuroClaw Popup']);
  assert.deepEqual(shape.hostArgs, ['--title', 'NeuroClaw Popup', '--page', '/pill', '--size', '340x210', '--keep-above']);
  assert.equal(shape.instance, 'launcher-pill', 'the popup does not count as the main window being open');
});

test('a rim goes around the screen while the popup is open, and can be turned off', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'nc-line-'));
  try {
    const flags = (env = {}) => L.windowShape(L.popupArgs(dir, env)).hostArgs;
    const plain = (page, title = 'NeuroClaw Popup') => ['--title', title, '--page', page, '--size', '440x420', '--keep-above'];
    assert.deepEqual(flags(), [...plain('/pill'), '--screen-line', '--bare'], 'on by default');
    assert.deepEqual(flags({ NEUROCLAW_POPUP_LINE: '0' }), [...plain('/pill?box=1'), '--bare'], 'no rim: the box is there at once');
    writeFileSync(path.join(dir, 'tray.json'), '{"popupLine":false}');
    assert.deepEqual(flags(), [...plain('/pill?box=1'), '--bare'], 'the switch in the menu bar icon');
    const voice = L.windowShape(L.popupArgs(dir, { NEUROCLAW_POPUP_LINE: '0' }, true));
    assert.deepEqual(voice.hostArgs, [...plain('/pill?voice=1', 'NeuroClaw Voice'), '--screen-line', '--bare'], 'woken by voice: always the rim');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the window can only be pointed at the app\'s own pages', () => {
  for (const bad of ['//evil.example/', 'https://evil.example/', 'pill', '/a b']) {
    assert.deepEqual(L.windowShape(['--page', bad]).hostArgs, ['--title', 'NeuroClaw'], bad);
  }
  assert.equal(L.windowShape([]).instance, 'launcher');
});

test('the live USB shows NeuroClaw\'s own window full screen, not a kiosk browser', () => {
  const auto = readFileSync(path.join(ROOT, 'live-usb/config/includes.chroot/etc/skel/.config/openbox/autostart'), 'utf8');
  assert.match(auto, /desktop-launcher\.mjs[^\n]*--fullscreen/);
  const pkgs = readFileSync(path.join(ROOT, 'live-usb/config/package-lists/neuroclaw.list.chroot'), 'utf8');
  assert.doesNotMatch(pkgs, /^chromium$/m);
  assert.match(pkgs, /^libwebkit2gtk-4\.1-0$/m);
});
