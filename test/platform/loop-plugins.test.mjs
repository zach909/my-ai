/**
 * The AI runner as a series of plugins (plugin_manager/loop.ts): the chain itself, the brain's steps
 * (models && skills/llm.js, chain "brain") and the runner's steps (interface/runner-plugins.ts, chain "runner").
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureBuilt, dist } from './helpers.mjs';

ensureBuilt();
// Saved switches and self-extensions go to a throwaway folder, never the person's own.
process.env.CORONA_DATA_DIR = mkdtempSync(join(tmpdir(), 'loop-plugins-'));
const { PluginHub } = await import(dist('plugin_manager/kinds.js'));
const { LoopChain, loopOffFromEnv } = await import(dist('plugin_manager/loop.js'));
const { NeuroclawLLM, ONE_BRAIN_SILENT_REPLY } = await import(dist('models && skills/llm.js'));
const { NeuroclawRunner } = await import(dist('interface/runner.js'));
const { NeuroPipeline } = await import(dist('models && skills/core/pipeline.js'));
const { PluginRegistry } = await import(dist('plugin_manager/registry.js'));
const { readSavedLoopOff, saveLoopOff } = await import(dist('interface/runner-plugins.js'));

const extDir = () => mkdtempSync(join(tmpdir(), 'loop-ext-'));
const mkLLM = () => new NeuroclawLLM({ selfExtensionsDir: extDir(), bundledExtensionsDir: null });
const mkRunner = (llm = mkLLM()) => new NeuroclawRunner(llm, new NeuroPipeline({ embeddingDim: 32, hiddenDim: 32, meshNodes: 12, hyperDimensions: 12 }), new PluginRegistry());

test('a chain runs steps in order until one answers, then every after-step', async () => {
  const chain = new LoopChain(new PluginHub(), 'demo', []);
  const ran = [];
  chain.add({ id: 'c', name: 'c', order: 30, description: '', run: () => { ran.push('c'); } });
  chain.add({ id: 'a', name: 'a', order: 10, description: '', run: () => { ran.push('a'); } });
  chain.add({ id: 'b', name: 'b', order: 20, description: '', required: true, run: (t) => { ran.push('b'); t.answer = 'hi'; } });
  chain.add({ id: 'z', name: 'z', order: 1, phase: 'after', description: '', run: (t) => { ran.push('z'); t.answer += '!'; } });
  const turn = await chain.run({});
  assert.deepEqual(ran, ['a', 'b', 'z']);
  assert.equal(turn.answer, 'hi!');
  assert.equal(turn.answeredBy, 'b');
  assert.deepEqual(turn.trace.map(e => e.id), ['a', 'b', 'z']);
  assert.deepEqual(chain.describe().map(p => p.id), ['a', 'b', 'c', 'z']);
});

test('switches: off skips a step, a required step cannot be turned off or removed, use() replaces by id', async () => {
  const chain = new LoopChain(new PluginHub(), 'demo', ['a']);
  chain.add({ id: 'a', name: 'a', order: 10, description: '', run: (t) => { t.answer = 'from a'; } });
  chain.add({ id: 'b', name: 'b', order: 20, description: '', required: true, run: (t) => { t.answer = 'from b'; } });
  assert.equal((await chain.run({})).answer, 'from b');
  assert.equal(chain.setEnabled('b', false), false);
  assert.equal(chain.isEnabled('b'), true);
  await assert.rejects(chain.remove('b'));
  assert.equal(chain.setEnabled('a', true), true);
  assert.equal((await chain.run({})).answer, 'from a');
  await chain.use({ id: 'a', name: 'a2', order: 10, description: '', run: (t) => { t.answer = 'from a2'; } });
  assert.equal((await chain.run({})).answer, 'from a2');
  assert.equal(chain.setEnabled('nope', false), false);
  assert.deepEqual(loopOffFromEnv('runner.chooser, brain.review'), ['runner.chooser', 'brain.review']);
});

test('the brain is a chain of 16 plugins, and a reply goes through all of them', async () => {
  const llm = mkLLM();
  const ids = llm.brainPlugins.describe().map(p => p.id);
  assert.deepEqual(ids, ['brain.thorns', 'brain.embed', 'brain.think', 'brain.rlm-pick', 'brain.split', 'brain.open-model', 'brain.zip-loop',
    'brain.zip-watch', 'brain.value', 'brain.rlm-train', 'brain.review', 'brain.confidence', 'brain.memory', 'brain.grounding', 'brain.predict', 'brain.draw-out']);
  const out = await llm.generate('hello world', { useOpenModel: false, memoryContext: ['User: the port is 8080'] });
  assert.match(out, /\n\nConfidence: \d+%/);
  assert.match(out, /\[Grounded in 1 related memory\]/);
  assert.equal(llm.lastBrainTrace.find(e => e.answered)?.id, 'brain.zip-loop');
  assert.ok(llm.lastZipLoopFiles.includes('prompt/prompt.txt') || llm.lastZipLoopFiles.length > 0);
});

test('brain plugins can be switched off and new ones put between two steps', async () => {
  const llm = mkLLM();
  llm.brainPlugins.setEnabled('brain.confidence', false);
  const plain = await llm.generate('hello', { useOpenModel: false });
  assert.doesNotMatch(plain, /Confidence:/);
  // A new step at order 55 (after the open model, before the Zip Loop) answers instead of the Zip Loop.
  llm.brainPlugins.add({ id: 'test.echo', name: 'Echo', order: 55, description: 'says the prompt back', run: (t) => { t.answer = `echo: ${t.state.prompt}`; } });
  const echoed = await llm.generate('ping', { useOpenModel: false });
  assert.equal(echoed, 'echo: ping');
  assert.ok(!llm.lastBrainTrace.some(e => e.id === 'brain.zip-loop'), 'the Zip Loop did not run once a step answered');
  assert.ok(llm.lastBrainTrace.some(e => e.id === 'brain.value'), 'after-steps still ran');
  assert.notEqual(echoed, ONE_BRAIN_SILENT_REPLY);
});

test('the runner is a chain of 17 plugins in one hub with the brain, and a reply runs through both', async () => {
  const runner = mkRunner();
  assert.deepEqual(runner.plugins.describe().map(p => p.id), ['runner.multi-desktop', 'runner.listen', 'runner.database', 'runner.picked-tools', 'runner.search-database', 'runner.thorns', 'runner.file-jobs', 'runner.tool-plugins',
    'runner.ai-steps', 'runner.auto-route', 'runner.chooser', 'runner.skills', 'runner.live-screen', 'runner.voice-look', 'runner.brain', 'runner.ai-edits', 'runner.remember']);
  assert.equal(runner.getLLM().brainPlugins.hub, runner.hub, 'the brain chain moved into the runner hub');
  assert.equal(runner.hub.list('loop').length, 17 + 16);
  const out = await runner.generate('hello there');
  assert.match(out, /Confidence:/);
  assert.equal(runner.lastTrace.find(e => e.answered)?.id, 'runner.brain');
  assert.ok(runner.getContinuousStatus().pendingInputCount >= 2, 'listen and remember both queued a turn');
  await runner.stop();
});

test('a question asked by voice gets the look around beside it, and a typed one does not', async () => {
  const { setSharedVoiceSkill } = await import(dist('interface/voice-skill.js'));
  const runner = mkRunner(); const told = [];
  runner.getLLM().generate = async (_prompt, o) => { told.push(o.screen); return 'ok'; };
  setSharedVoiceSkill({ look: { tell: async () => 'In use: Writer.' } });
  try {
    for (const voice of [true, false]) await runner.generate('zorp the blick', [], [], undefined, undefined, undefined, undefined, { voice });
    assert.deepEqual(told, ['In use: Writer.', undefined]);
  } finally { setSharedVoiceSkill(null); await runner.stop(); }
});

test('a runner plugin can answer before the brain, and remember can be switched off', async () => {
  const runner = mkRunner();
  await runner.plugins.use({ id: 'test.canned', name: 'Canned', order: 25, description: 'fixed answer', run: (t) => { if (t.state.request === 'ping') t.answer = 'pong'; } });
  runner.plugins.setEnabled('runner.remember', false);
  const before = runner.getContinuousStatus().pendingInputCount;
  assert.equal(await runner.generate('ping'), 'pong');
  assert.equal(runner.getContinuousStatus().pendingInputCount, before + 1, 'only listen queued; remember is off');
  assert.ok(!runner.lastTrace.some(e => e.id === 'runner.brain'));
  await runner.stop();
});

test('a turn reports who really wrote the reply and which tools ran', async () => {
  const llm = mkLLM();
  const runner = mkRunner(llm);
  let made;
  const ask = (text) => runner.generate(text, undefined, undefined, null, null, null, null, { onMade: (m) => { made = m; } });
  // Stands in for the downloaded model: with tools, then plain, then not there.
  llm.openModelReply = async () => { llm.lastToolRun = { steps: [{ tool: 'list_dir', arguments: { path: 'Docs' }, result: 'a.txt', ms: 1, ok: true }] }; llm.lastOpenModelRun = { model: 'Kimi', text: 'a.txt' }; return 'a.txt'; };
  await ask('hello there');
  assert.deepEqual(made, { writer: 'open-model', model: 'Kimi', calls: [{ plugin: 'agent', tool: 'list_dir', ok: true, input: '{"path":"Docs"}', output: 'a.txt' }] });
  llm.openModelReply = async () => { llm.lastOpenModelRun = { model: 'Kimi', text: 'hi' }; return 'hi'; };
  await ask('hello there');
  assert.deepEqual(made, { writer: 'open-model', model: 'Kimi', calls: [] }, 'the last turn\'s tools are not shown again');
  llm.openModelReply = async () => null;
  await ask('hello there');
  assert.notEqual(made.writer, 'open-model', 'a model that did not answer gets no credit');
  await runner.plugins.use({ id: 'test.canned', name: 'Canned', order: 25, description: 'fixed answer', run: (t) => { t.answer = 'pong'; } });
  await ask('ping');
  assert.equal(made.writer, 'plugin');
  await runner.stop();
});

test('switches are saved to the config folder and read by the next runner', async () => {
  assert.equal(saveLoopOff(['brain.review', 'runner.chooser']), null);
  assert.deepEqual(readSavedLoopOff(), ['brain.review', 'runner.chooser']);
  const runner = mkRunner();
  assert.equal(runner.plugins.isEnabled('runner.chooser'), false);
  assert.equal(runner.getLLM().brainPlugins.isEnabled('brain.review'), false);
  assert.equal(saveLoopOff([]), null);
  await runner.stop();
});

test('/api/loop-plugins lists both chains, switches a step and refuses to switch off the reply', async () => {
  const { api, startServer, tempDir, removeDir } = await import('./helpers.mjs');
  const dataDir = tempDir('nc-loop-');
  const srv = await startServer({ dataDir });
  try {
    const r = await api(srv.url, '/api/loop-plugins');
    assert.equal(r.status, 200);
    assert.equal(r.json.runner.length, 17);
    assert.equal(r.json.brain.length, 16);
    const off = await api(srv.url, '/api/loop-plugins', { method: 'POST', body: { id: 'brain.review', on: false } });
    assert.equal(off.status, 200, off.text);
    assert.equal(off.json.brain.find(p => p.id === 'brain.review').enabled, false);
    assert.equal(off.json.saved, true);
    const refused = await api(srv.url, '/api/loop-plugins', { method: 'POST', body: { id: 'runner.brain', on: false } });
    assert.equal(refused.status, 400);
    const unknown = await api(srv.url, '/api/loop-plugins', { method: 'POST', body: { id: 'runner.nope', on: false } });
    assert.equal(unknown.status, 400);
  } finally {
    await srv.stop();
    removeDir(dataDir);
  }
});
