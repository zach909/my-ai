/**
 * The plus button of the chat page (interface/chat-plus.ts): the tools and options sit in one panel, each still works
 * from there, and the button says when a setting that is no longer in sight is on.
 */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Browser } from './browser.mjs';
import { browserSkip, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

ensureBuilt();
const skip = browserSkip();
const IDS = ['plus-at', 'plus-pick', 'plus-voice', 'upload-wrap', 'nc-visual-btn', 'nc-skills-open', 'nc-ideas-btn', 'nc-hive-suggest', 'neurons', 'questions', 'persistence', 'time-limit', 'dial-profile', 'route-auto', 'route-instant', 'route-optimize', 'route-split', 'team-mode', 'nc-ideas-auto'];
let srv, browser, dir;
before(async () => {
  if (skip) return;
  dir = tempDir('nc-plus-');
  srv = await startServer({ dataDir: dir, env: { HOME: dir, NEUROCLAW_OPEN_MODEL: 'off' } });
  browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); if (dir) removeDir(dir); });

const open = async (size) => {
  const pg = await browser.newPage();
  await pg.emulate(size);
  await pg.goto(srv.url + '/');
  await pg.waitFor('window.ncChats && ncChats.current() && window.ncHive && ncHive.on()');
  return pg;
};
const shown = (pg) => pg.eval(`!document.getElementById('plus-panel').hidden`);
const label = (pg) => pg.eval(`document.getElementById('plus-btn').getAttribute('aria-label')`);

for (const [name, size] of [['computer', { width: 1280, height: 800 }], ['phone', { width: 390, height: 800, mobile: true }], ['short window', { width: 700, height: 420 }]]) {
  test(`${name}: all the tools are behind +, on the screen and within reach`, { skip, timeout: 60_000 }, async () => {
    const pg = await open(size);
    try {
      const seen = () => pg.eval(`${JSON.stringify(IDS)}.filter((id) => document.getElementById(id).offsetWidth > 0)`);
      assert.deepEqual(await seen(), [], 'nothing of it is in sight');
      assert.deepEqual(await pg.eval(`['nc-ideas', 'nc-hive'].filter((id) => document.getElementById(id).offsetHeight > 0)`), [], 'nor an empty row above the box');
      assert.deepEqual(await pg.eval(`[...document.querySelectorAll('#input-area > *')].filter((e) => e.offsetWidth > 1).map((e) => e.id || e.className)`), ['plus-btn', 'input', 'nc-emoji-btn', 'send-btn']);
      await pg.click('#plus-btn');
      assert.deepEqual(await seen(), IDS);
      const fits = await pg.eval(`(() => { const p = document.getElementById('plus-panel'), b = p.getBoundingClientRect(), out = [];
        for (const id of ${JSON.stringify(IDS)}) { const e = document.getElementById(id); e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect();
          if (r.left < b.left || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1) out.push(id); }
        return { out, panel: b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight, page: document.documentElement.scrollWidth <= innerWidth }; })()`);
      assert.deepEqual(fits, { out: [], panel: true, page: true });
      assert.deepEqual(pg.errors, []);
    } finally { await pg.close(); }
  });
}

test('the panel closes on Escape, beside it and on a tool, and stays open for a setting', { skip, timeout: 60_000 }, async () => {
  const pg = await open({ width: 1280, height: 800 });
  try {
    await pg.click('#plus-btn');
    await pg.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`);
    assert.equal(await shown(pg), false);
    assert.equal(await pg.eval('document.activeElement.id'), 'plus-btn');
    await pg.click('#plus-btn');
    await pg.click('#input');
    assert.equal(await shown(pg), false);
    await pg.click('#plus-btn');
    await pg.click('#route-optimize');
    assert.equal(await shown(pg), true);
    await pg.click('#plus-pick');
    await pg.waitFor(`!document.getElementById('nc-ctx').hidden`);
    assert.equal(await shown(pg), false, 'the list of tools takes its place');
    assert.ok((await pg.eval(`document.querySelectorAll('.nc-ctx-row').length`)) > 1);
    await pg.click('#nc-ctx-0');
    await pg.click('#plus-btn');
    await pg.click('#nc-skills-open');
    assert.equal(await pg.eval(`document.getElementById('nc-skills-drawer').hidden`), false);
    await pg.click('#nc-skills-close');
    await pg.click('#plus-btn');
    await pg.click('#nc-visual-btn');
    assert.equal(await pg.eval(`document.getElementById('nc-bench').hidden`), false);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('Ideas and the hive show above the box once they have something to say', { skip, timeout: 60_000 }, async () => {
  const pg = await open({ width: 1280, height: 800 });
  const height = (id) => pg.eval(`document.getElementById('${id}').offsetHeight`);
  try {
    await pg.click('#plus-btn');
    await pg.click('#nc-hive-suggest');
    assert.equal(await shown(pg), false);
    assert.match(await pg.eval(`document.getElementById('nc-hive-note').textContent`), /Say something first/);
    assert.ok(await height('nc-hive') > 0);
    await pg.click('#plus-btn');
    await pg.click('#nc-ideas-btn');
    await pg.waitFor(`document.getElementById('nc-ideas-list').textContent && document.getElementById('nc-ideas-list').textContent !== 'Thinking…'`);
    assert.ok(await height('nc-ideas') > 0);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});

test('the button says what is on, and stops when it is off', { skip, timeout: 60_000 }, async () => {
  const pg = await open({ width: 1280, height: 800 });
  try {
    const was = await pg.eval(`document.getElementById('route-optimize').checked`);
    await pg.click('#plus-btn');
    if (was) await pg.click('#route-optimize');
    await pg.waitFor(`document.getElementById('plus-btn').title === 'Tools and options'`);
    await pg.click('#route-split');
    await pg.waitFor(`document.getElementById('plus-btn').classList.contains('on')`);
    assert.equal(await label(pg), 'Tools and options. On: Split');
    await pg.click('#route-split');
    await pg.waitFor(`!document.getElementById('plus-btn').classList.contains('on')`);
    assert.deepEqual(pg.errors, []);
  } finally { await pg.close(); }
});
