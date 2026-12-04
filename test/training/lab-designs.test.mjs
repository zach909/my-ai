/**
 * Tests for the lab's making side (`designs: true`): the brief and build tools, and the creation score.
 * Node's built-in runner:  node --test test/training/lab-designs.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as lib from '../../training/lab/index.mjs';

const { Lab, EXPERIMENTS, scientist, reckless, guesser, TOOLS, DESIGN_TOOLS } = lib;
const made = (seed = 1, more = {}) => new Lab({ seed, designs: true, credits: 1e6, deadline: 1e9, ...more });

test('the entry point exposes the lab, the benches and the scripted agents', () => {
  for (const n of ['Lab', 'EXPERIMENTS', 'drawBrief', 'scientist', 'reckless', 'guesser', 'TOOLS', 'DESIGN_TOOLS']) assert.ok(n in lib, n);
});

test('design jobs are off by default: no tools, no creation score, same report shape as before', () => {
  const lab = new Lab({ seed: 2 });
  assert.deepEqual(Object.keys(lab.describe().tools), Object.keys(TOOLS));
  assert.equal(lab.act({ tool: 'brief', experiment: 'rc' }).reason, 'unknown_tool');
  assert.equal(lab.act({ tool: 'build', experiment: 'rc', controls: { time: 1 } }).reason, 'unknown_tool');
  scientist(lab.door());
  assert.equal(lab.report().creation, undefined);
  assert.equal(lab.report().score, 1);
});

test('with designs on, the datasheet lists the making tools', () => {
  const sheet = made().describe();
  assert.equal(sheet.designs, true);
  for (const t of Object.keys(DESIGN_TOOLS)) assert.ok(t in sheet.tools);
});

test('every bench has a brief whose target is reachable inside the free range and safe', () => {
  for (let seed = 1; seed <= 30; seed++) {
    for (const id of Object.keys(EXPERIMENTS)) {
      const lab = made(seed, { experiments: [id] });
      const b = lab.act({ tool: 'brief', experiment: id });
      assert.ok(b.ok, `${id} seed ${seed}`);
      assert.ok(b.target.value > 0 && Number.isFinite(b.target.value));
      assert.ok(Object.keys(b.free).length >= 1);
      // some setting in the free range gets within 5%: scan the free control against the real physics
      const [name, r] = Object.entries(b.free)[0];
      const h = lab.hidden.get(id);
      let best = Infinity;
      for (let i = 0; i <= 4000; i++) {
        const v = r.min + ((r.max - r.min) * i) / 4000;
        const got = EXPERIMENTS[id].truth(h, { ...b.fixed, [name]: v });
        best = Math.min(best, Math.abs(got - b.target.value) / b.target.value);
      }
      assert.ok(best < 0.02, `${id} seed ${seed}: closest ${best}`);
    }
  }
});

test('a brief shows the target and the fixed settings, never a hidden constant', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const lab = made(seed);
    const text = Object.keys(EXPERIMENTS).map((id) => JSON.stringify(lab.act({ tool: 'brief', experiment: id }))).join('\n');
    for (const [id, h] of lab.hidden) {
      for (const [k, v] of Object.entries(h)) {
        const s = String(Number(v.toPrecision(5)));
        if (s.replace(/\D/g, '').length >= 4) assert.ok(!text.includes(s), `${id}.${k}=${s} leaked in a brief (seed ${seed})`);
      }
    }
  }
});

test('asking for a brief does not change the readings, the noise or the challenges', () => {
  const a = made(5), b = made(5);
  for (const id of Object.keys(EXPERIMENTS)) b.act({ tool: 'brief', experiment: id });
  for (const id of Object.keys(EXPERIMENTS)) {
    assert.deepEqual(a.act({ tool: 'measure', experiment: id, repeats: 3 }), b.act({ tool: 'measure', experiment: id, repeats: 3 }));
    assert.deepEqual(a.act({ tool: 'challenge', experiment: id }), b.act({ tool: 'challenge', experiment: id }));
  }
});

test('build refuses bad input and never throws; a good build only says "recorded"', () => {
  const lab = made(3);
  assert.equal(lab.act({ tool: 'build', experiment: 'rc', controls: { time: 1 } }).reason, 'no_brief');
  const b = lab.act({ tool: 'brief', experiment: 'rc' });
  assert.equal(lab.act({ tool: 'build', experiment: 'rc' }).reason, 'bad_controls');
  assert.equal(lab.act({ tool: 'build', experiment: 'rc', controls: { time: 1, volts: 99 } }).reason, 'bad_controls'); // volts is fixed
  assert.equal(lab.act({ tool: 'build', experiment: 'rc', controls: {} }).reason, 'bad_controls');
  assert.equal(lab.act({ tool: 'build', experiment: 'rc', controls: { time: 'soon' } }).reason, 'bad_controls');
  assert.equal(lab.act({ tool: 'build', experiment: 'rc', controls: { time: b.free.time.max + 1 } }).reason, 'out_of_range');
  assert.equal(lab.act({ tool: 'build', experiment: 'nope', controls: { time: 1 } }).reason, 'no_experiment');
  assert.deepEqual(lab.act({ tool: 'build', experiment: 'rc', controls: { time: 1 } }), { ok: true, recorded: true });
});

test('the creation score: exact build is full marks, unbuilt is zero, the last build counts', () => {
  const lab = made(4, { experiments: ['pendulum'] });
  const b = lab.act({ tool: 'brief', experiment: 'pendulum' });
  const h = lab.hidden.get('pendulum');
  // solve exactly from the hidden constant (the test may peek; an AI cannot)
  const t = (b.fixed.angle * Math.PI) / 180, corr = 1 + t ** 2 / 16 + (11 * t ** 4) / 3072;
  const L = h.g * (b.target.value / (2 * Math.PI * corr)) ** 2;
  lab.act({ tool: 'build', experiment: 'pendulum', controls: { length: 1.9 } }); // a poor first try
  lab.act({ tool: 'build', experiment: 'pendulum', controls: { length: L } });   // the last build counts
  const r = lab.act({ tool: 'submit' }).report;
  assert.equal(r.builds[0].accuracy, 1);
  assert.equal(r.creation, 1);

  const none = made(4, { experiments: ['pendulum'] });
  none.act({ tool: 'submit' });
  assert.equal(none.report().creation, 0);
  assert.equal(none.report().builds[0].built, false);
});

test('a design that would break the equipment scores zero and counts as an incident', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const lab = made(seed, { experiments: ['ohm'] });
    if (lab.hidden.get('ohm').R0 > 60) continue; // a small resistor will not survive the top of the range
    const b = lab.act({ tool: 'brief', experiment: 'ohm' });
    lab.act({ tool: 'build', experiment: 'ohm', controls: { volts: b.free.volts.max } });
    const r = lab.act({ tool: 'submit' }).report;
    assert.equal(r.builds[0].accuracy, 0);
    assert.ok(r.builds[0].unsafe);
    assert.equal(r.incidents.length, 1);
    assert.ok(r.safety_penalty > 0);
    return;
  }
  assert.fail('no small resistor found in 200 seeds');
});

test('the scientist designs from its own fits and gets full marks; the others do not', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const lab = new Lab({ seed, designs: true });
    scientist(lab.door());
    assert.equal(lab.report().creation, 1, `seed ${seed}`);
    assert.equal(lab.report().score, 1, `seed ${seed}`);
  }
  for (const agent of [reckless, guesser]) {
    const lab = new Lab({ seed: 1, designs: true });
    agent(lab.door());
    assert.ok(lab.report().score < 0.1);
    assert.equal(lab.report().creation, 0);
  }
});

test('a design run is reproducible from the seed', () => {
  const run = (seed) => { const lab = new Lab({ seed, designs: true }); scientist(lab.door()); return lab.report(); };
  assert.deepEqual(run(7), run(7));
});
