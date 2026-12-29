/** The chat's one approval gate holds every plugin that brings one: setGate() replaces, so two of them once switched the first off. */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tempDir, removeDir } from './helpers.mjs';

const dir = tempDir('nc-chat-gate-');
process.env.NEUROCLAW_DATA_DIR = dir;
process.env.NEUROCLAW_AI_MOUSE_FILE = path.join(dir, 'ai-mouse.json');
after(() => removeDir(dir));
const { buildCore } = await import(path.resolve('dist/interface/main.js'));

test('apps always ask; the AI\'s mouse asks once it is switched on; the rest pass', async () => {
  const { pluginRegistry } = await buildCore();
  const allowed = (id, text) => pluginRegistry.gate.check(id, text, 9, true).allow;
  assert.equal(allowed('apps', 'open app xterm'), false);
  process.env.NEUROCLAW_AI_SECOND_MOUSE = '0';
  assert.equal(allowed('multi-input', 'ai-mouse press Return'), true, 'off: the plugin refuses by itself');
  process.env.NEUROCLAW_AI_SECOND_MOUSE = '1';
  assert.equal(allowed('multi-input', 'ai-mouse press Return'), false);
  assert.equal(allowed('apps', 'open app xterm'), false);
  assert.equal(allowed('wiki', 'wiki cats'), true);
});
