/**
 * Port skills and lanes: more Zip Loops in the mesh, each on its own place in the zip, working at the same time.
 * Node's built-in runner against the real compiled engine (needs `node scripts/build-backend.mjs` first). No mocks.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dist } from './helpers.mjs';
for (const k of ['NEUROCLAW_ZIP_LOOP', 'NEUROCLAW_RUNTIME', 'NEUROCLAW_COMMAND_IO', 'NEUROCLAW_ONLY_BUN_LOOP']) delete process.env[k];
const { bytesCode, treeCode } = await import(dist('models && skills/core/mesh-code.js'));

const { HyperDimensionalEngine } = await import(dist('models && skills/core/onebrain.js'));
const { PortLanes, LaneError, placeOf } = await import(dist('models && skills/core/port-lanes.js'));
const { installPortSkill, installedPortSkills, restorePortSkills, portSkillName } = await import(dist('models && skills/core/port-skill.js'));
const { graftedSkills } = await import(dist('models && skills/core/net-skill-graft.js'));
const { portsOfLane, lanePortNumber, LANE_PORT_BASE, PORT_COUNT } = await import(dist('models && skills/core/ports.js'));
const { DoorwayLock } = await import(dist('models && skills/core/doorway-lock.js'));
const { ZIP_FOLDERS, packZip } = await import(dist('models && skills/core/zip-halt.js'));

const make = () => {
  const engine = new HyperDimensionalEngine({ dimensions: 8, neuronCount: 12 });
  const lock = new DoorwayLock();
  return { engine, lock, lanes: new PortLanes(() => engine, lock) };
};
const bytes = (n, seed = 1) => Uint8Array.from({ length: n }, (_, i) => (i * 37 + seed) & 255);

test('lane ports are numbered on from the nine built-in ones, six to a lane, in the order of ports 1-6', () => {
  assert.equal(LANE_PORT_BASE, PORT_COUNT + 1);
  assert.equal(lanePortNumber(0, 1), 10);
  assert.equal(lanePortNumber(0, 6), 15);
  assert.equal(lanePortNumber(1, 1), 16);
  // doorway neuron order: bit0In, bit1In, bit0Out, bit1Out, toggleIn, toggleOut
  const p = portsOfLane(1, [20, 21, 22, 23, 24, 25]);
  assert.deepEqual(p.map(x => [x.port, x.label, x.neuron]), [
    [16, 'bit 0 in', 20], [17, 'bit 1 in', 21], [18, 'send in', 24], [19, 'bit 0 out', 22], [20, 'bit 1 out', 23], [21, 'send out', 25],
  ]);
  assert.deepEqual(portsOfLane(-1, [1, 2, 3, 4, 5, 6]), []);
  assert.deepEqual(portsOfLane(0, [1, 2]), []);
});

test('installing a port skill grafts six net-skill neurons and gives the AI six more ports; installing it twice adds nothing', () => {
  const { engine, lanes } = make();
  const before = engine.getNeuronCount();
  const a = installPortSkill(engine, lanes, 'Mic');
  assert.equal(a.ok, true, a.reason);
  assert.equal(engine.getNeuronCount(), before + 6);
  assert.equal(a.lane.name, 'mic');
  assert.equal(a.lane.place, `${ZIP_FOLDERS.ports}mic/`);
  assert.deepEqual(a.lane.ports.map(p => p.port), [10, 11, 12, 13, 14, 15]);
  assert.equal(a.lane.skill, portSkillName('mic'));
  // It is a real net skill: the mesh lists it with the others, under its six neuron names.
  const skill = graftedSkills(engine).find(s => s.skill === 'port-mic');
  assert.deepEqual(Object.keys(skill.ids).sort(), ['bit0In', 'bit0Out', 'bit1In', 'bit1Out', 'toggleIn', 'toggleOut']);
  assert.deepEqual(a.lane.neurons, ['bit0In', 'bit1In', 'bit0Out', 'bit1Out', 'toggleIn', 'toggleOut'].map(n => skill.ids[n]));

  const again = installPortSkill(engine, lanes, 'mic');
  assert.equal(again.ok, true);
  assert.equal(again.alreadyInstalled, true);
  assert.equal(engine.getNeuronCount(), before + 6);

  const b = installPortSkill(engine, lanes, 'speaker');
  assert.deepEqual(b.lane.ports.map(p => p.port), [16, 17, 18, 19, 20, 21]);
  assert.equal(engine.getNeuronCount(), before + 12);
  assert.deepEqual(lanes.list().map(l => l.name), ['mic', 'speaker']);
  assert.equal(lanes.portByNumber(19).lane, 'speaker');
  assert.equal(lanes.portByNumber(9), undefined); // 1-9 are the built-in ports, not a lane's
});

test('a bad name, or the built-in Zip Loop, is refused with a reason and nothing is added', () => {
  const { engine, lanes } = make();
  const before = engine.getNeuronCount();
  for (const bad of ['../etc', 'two words', '', 'zip-loop', 'zip']) {
    const r = installPortSkill(engine, lanes, bad);
    assert.equal(r.ok, false, bad);
    assert.match(r.reason, /lane name|built-in/);
  }
  assert.equal(engine.getNeuronCount(), before, 'a refused name leaves no neurons behind');
  assert.deepEqual(graftedSkills(engine), []);
  assert.deepEqual(lanes.list(), []);
});

test('after a restart that kept the neurons, the lanes come back on the same ones', () => {
  const { engine, lanes } = make();
  installPortSkill(engine, lanes, 'mic');
  installPortSkill(engine, lanes, 'cam');
  const was = lanes.list().map(l => [l.name, l.neurons]);
  assert.deepEqual(installedPortSkills(engine).sort(), ['cam', 'mic']);
  const fresh = new PortLanes(() => engine);
  const back = restorePortSkills(engine, fresh);
  assert.equal(back.length, 2);
  assert.deepEqual(new Map(fresh.list().map(l => [l.name, l.neurons])), new Map(was));
});

test('lanes work at the same time: a short message on one lane is not held up behind a long one on another', async () => {
  const { engine, lanes } = make();
  installPortSkill(engine, lanes, 'big');
  installPortSkill(engine, lanes, 'small');
  const done = [];
  const big = lanes.send('big', bytes(24)).then(r => { done.push('big'); return r; });   // submitted FIRST
  const small = lanes.send('small', bytes(2)).then(r => { done.push('small'); return r; });
  const [b, s] = await Promise.all([big, small]);
  assert.deepEqual([b.bytes, s.bytes], [24, 2]);
  assert.deepEqual(done, ['small', 'big'], 'the short message finished first although it was sent second');
  const st = lanes.stats();
  assert.ok(st.widestRound >= 2, `rounds carried ${st.widestRound} lanes at once`);
  assert.equal(st.pending, 0);
  const info = Object.fromEntries(lanes.list().map(l => [l.name, l]));
  assert.equal(info.big.bytesIn, 24);
  assert.equal(info.small.bytesIn, 2);
  // Counts per port: every bit ticks the lane's send-in port (12 for the first lane), ones on bit-1-in (11), zeros on bit-0-in (10).
  const bits = (name, n) => bytesCode(`${name}.hear`, bytes(n)).length * 8; // the bytes travel inside a command
  assert.equal(info.big.ports[2].count, bits('big', 24));
  assert.equal(info.big.ports[0].count + info.big.ports[1].count, bits('big', 24));
  assert.equal(info.small.ports[2].port, 18);
  assert.equal(info.small.ports[2].count, bits('small', 2));
  assert.equal(info.big.busy + info.small.busy, 0);
});

test('run() sends and reads on several lanes at once; one failing lane does not stop the others', async () => {
  const { engine, lanes } = make();
  installPortSkill(engine, lanes, 'a');
  installPortSkill(engine, lanes, 'b');
  const out = await lanes.run([
    { lane: 'a', send: bytes(3), receive: 4 },
    { lane: 'b', send: bytes(5) },
    { lane: 'nope', send: bytes(1) },
  ]);
  assert.equal(out[0].lane, 'a'); assert.equal(out[0].sent, 3);
  assert.ok(out[0].received instanceof Uint8Array && out[0].received.length <= 4);
  assert.equal(out[1].sent, 5); assert.equal(out[1].error, undefined);
  assert.match(out[2].error, /no lane "nope"/);
});

test('each lane takes the files of its own place in the zip, and lanes with nothing in their place do nothing', async () => {
  const { engine, lanes } = make();
  installPortSkill(engine, lanes, 'mic');
  installPortSkill(engine, lanes, 'cam');
  installPortSkill(engine, lanes, 'idle');
  const tree = {
    files: { 'prompt/main': 'hello', 'ports/mic/a.txt': 'sound', 'ports/mic/b.txt': 'more sound', 'ports/cam/x': 'frame', 'ports/other/y': 'not a lane' },
    binary: { 'ports/cam/raw.bin': Buffer.from([1, 2, 3]).toString('base64'), 'plugins/z': 'AA==' },
  };
  assert.deepEqual(placeOf(tree, 'ports/cam/'), { files: { 'ports/cam/x': 'frame' }, binary: { 'ports/cam/raw.bin': 'AQID' } });
  const sent = await lanes.sendPlaces(tree);
  assert.deepEqual(sent.map(s => [s.lane, s.files]).sort(), [['cam', 2], ['mic', 2]]);
  const info = Object.fromEntries(lanes.list().map(l => [l.name, l]));
  assert.equal(info.mic.bytesIn, treeCode(placeOf(tree, 'ports/mic/')).length);
  assert.equal(info.cam.bytesIn, treeCode(placeOf(tree, 'ports/cam/')).length);
  assert.equal(info.idle.bytesIn, 0);
  process.env.NEUROCLAW_ONLY_BUN_LOOP = 'off'; process.env.NEUROCLAW_ZIP_LOOP = 'on';
  try { assert.equal((await lanes.sendPlaces(tree)).find(s => s.lane === 'mic').bytes, packZip(placeOf(tree, 'ports/mic/')).length); } finally { delete process.env.NEUROCLAW_ZIP_LOOP; }
});

test('bad input is refused before a single bit goes in', async () => {
  const { engine, lanes } = make();
  installPortSkill(engine, lanes, 'a');
  await assert.rejects(lanes.send('nope', bytes(1)), LaneError);
  await assert.rejects(lanes.send('a', 'text'), /Uint8Array/);
  await assert.rejects(lanes.send('a', new Uint8Array(1 << 21)), /at most/);
  await assert.rejects(lanes.receive('a', 0), /whole number/);
  await assert.rejects(lanes.receive('a', 1.5), /whole number/);
  assert.deepEqual(await lanes.send('a', new Uint8Array(0)), { bytes: 0 });
  assert.equal(lanes.list()[0].bytesIn, 0);
});

test('lanes wait for the lock the main Zip Loop and the learner share, so nothing settles the engine mid-round', async () => {
  const { engine, lock, lanes } = make();
  installPortSkill(engine, lanes, 'a');
  let release;
  const held = lock.run(() => new Promise(r => { release = r; }));
  let finished = false;
  const p = lanes.send('a', bytes(2)).then(() => { finished = true; });
  await new Promise(r => setTimeout(r, 30));
  assert.equal(finished, false, 'the lane waits while someone else holds the engine');
  release();
  await held;
  await p;
  assert.equal(finished, true);
});

test('a lane in the middle of work cannot be detached, and a detached lane keeps its port numbers gone, not reused', async () => {
  const { engine, lanes } = make();
  installPortSkill(engine, lanes, 'a');
  const p = lanes.send('a', bytes(4));
  assert.throws(() => lanes.detach('a'), /busy/);
  await p;
  assert.equal(lanes.detach('a'), true);
  const r = installPortSkill(engine, lanes, 'b');
  assert.equal(r.lane.ports[0].port, 16, 'the next lane does not take over the old lane\'s numbers');
});
