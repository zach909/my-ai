// Kimi is told which plugins it really has, and a question about plugins is answered instead of making a junk plugin file.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const home = process.cwd();
const dir = mkdtempSync(path.join(tmpdir(), 'nc-self-knowledge-'));
after(() => { process.chdir(home); rmSync(dir, { recursive: true, force: true }); });
const dist = (p) => import(path.join(home, 'dist', p));

const { selfKnowledge } = await dist('models && skills/core/open-model/self-knowledge.js');
const { addRunnerPlugins } = await dist('interface/runner-plugins.js');
const { buildCore } = await dist('interface/main.js');

test('the text names the plugins that are on, in an order that does not change', () => {
  const a = selfKnowledge({ plugins: ['Wiki', 'Calendar', 'Wiki'], callsTools: false }, {});
  assert.equal(a, selfKnowledge({ plugins: ['Calendar', 'Wiki'], callsTools: false }, {}));
  assert.match(a, /2 plugins switched on: Calendar, Wiki\./);
  assert.match(a, /never say that you used one/);
  assert.match(a, /translator.*not a plugin/);
  assert.match(selfKnowledge({ plugins: ['Wiki'], callsTools: true }, {}), /use_plugin/);
  assert.match(selfKnowledge({ plugins: [], callsTools: false }, {}), /no plugins/);
  assert.equal(selfKnowledge({ plugins: ['Wiki'], callsTools: false }, { NEUROCLAW_SELF_KNOWLEDGE: 'off' }), '');
  const many = selfKnowledge({ plugins: Array.from({ length: 400 }, (_, i) => `Plugin number ${i}`), callsTools: false }, {});
  assert.ok(many.length < 2000);
  assert.match(many, /400 plugins.* and \d+ more\./);
});

test('the runner tells the brain the plugins that are on right now', async () => {
  const added = [];
  let got;
  let active = [{ id: 'wiki', name: 'Wiki' }, { id: 'camera', name: 'Camera' }];
  addRunnerPlugins({ add: (p) => added.push(p) }, {
    llm: { generate: async (_p, o) => { got = o; return 'ok'; } },
    pluginRegistry: { listActivePlugins: () => active },
    lastRoute: () => null,
  });
  const brain = added.find((p) => p.id === 'runner.brain');
  const turn = () => brain.run({ state: { sendPrompt: 'hi', parts: false, opts: undefined }, answer: null });
  await turn();
  assert.match(got.about, /Camera, Wiki/);
  active = [{ id: 'wiki', name: 'Wiki' }];
  await turn();
  assert.doesNotMatch(got.about, /Camera/);
});

test('asking about plugins or skills makes no file; asking for a new one still does', async () => {
  process.chdir(dir); // the makers write under the current folder
  const { pluginRegistry } = await buildCore();
  for (const q of ['what plugins do you have?', 'do you have plugins', 'what skills do you have', 'can you use plugins?', 'does your translator allow for plugins', 'how do I make a plugin?', 'hey, so do you have plugins']) {
    const said = await pluginRegistry.dispatch(q, 'query');
    assert.doesNotMatch(String(said), /"type":"(plugin|skill)-maker"/, q);
  }
  assert.equal(existsSync(path.join(dir, 'generated')), false);
  for (const q of ['make a plugin that flips a coin', 'can you make a plugin that rolls dice?']) {
    const said = await pluginRegistry.dispatch(q, 'command');
    assert.match(String(said), /plugin-maker/, q);
  }
});
