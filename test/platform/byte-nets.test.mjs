/**
 * Kimi without its word table (core/open-model/byte-nets.ts): the hand-written gradients of the send neuron, ear and
 * mouth agree with small changes to each weight; the teacher turns piece chances into byte chances; the mouth can
 * learn to write what a teacher says; and ByteKimi passes only bytes and vectors. On by default.
 *
 * Needs the built dist/ (node scripts/build-backend.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dist } from './helpers.mjs';

const B = await import(dist('models && skills/core/open-model/byte-nets.js'));

/** Largest gap between the hand-written gradient and the one from nudging weights, over a few weights of each matrix. */
function gradientGap(net, loss) {
  for (const p of net.params) p.g.fill(0);
  loss();
  const r = B.rnd(4), got = net.params.map((p) => p.g.slice());
  let worst = 0;
  net.params.forEach((p, k) => {
    for (let t = 0; t < 3; t++) {
      const i = Math.floor(r() * p.v.length), old = p.v[i], h = 1e-2;
      p.v[i] = old + h; const a = loss(); p.v[i] = old - h; const b = loss(); p.v[i] = old;
      for (const q of net.params) q.g.fill(0);
      worst = Math.max(worst, Math.abs((a - b) / (2 * h) - got[k][i]));
    }
  });
  return worst;
}

test('on by default, and the setting switches it off', () => {
  assert.equal(B.byteNetsOn({}), true);
  assert.equal(B.byteNetsOn({ NEUROCLAW_KIMI_BYTE_NETS: 'on' }), true);
  for (const v of ['off', '0', 'false', 'no']) assert.equal(B.byteNetsOn({ NEUROCLAW_KIMI_BYTE_NETS: v }), false, v);
});

test('gradients of the mouth, ear (both ways of learning) and send neuron are right', () => {
  const r = B.rnd(1), dim = 10;
  const mouth = B.Mouth.create(dim, 6, 5, 4, 3);
  const ex = { state: Float32Array.from({ length: dim }, () => r() * 2 - 1), prev: [256, 65, 66], want: [[[65, 0.7], [66, 0.3]], [[66, 1]], [[256, 0.5], [257, 0.5]]] };
  assert.ok(gradientGap(mouth, () => mouth.learn(ex).nats) < 1e-3);
  const ear = B.Ear.create(dim, 5, 7, 4, 2), target = Float32Array.from({ length: dim }, () => r() * 2 - 1);
  assert.ok(gradientGap(ear, () => ear.learn(Uint8Array.from([72, 105, 33]), target, 1, 1)) < 1e-3);
  const chunk = Uint8Array.from([72, 105]);
  assert.ok(gradientGap(ear, () => { const y = ear.hear(chunk); let l = 0; const dy = y.map((v, i) => { l += 0.5 * (v - target[i]) ** 2; return v - target[i]; }); ear.learnFrom(chunk, dy); return l; }) < 1e-3);
  const send = B.SendNeuron.create(8, 3, 4), bytes = Uint8Array.from([1, 2, 3, 4, 5, 6, 7]);
  assert.ok(gradientGap(send, () => send.learn(bytes, 3, true)) < 1e-3);
});

/** A word table of four pieces and an end marker, as a teacher. */
const pieces = ['a', 'ab', 'abc', 'b'].map((s) => Buffer.from(s));
const teacher = { size: 5, bytesOf: (id) => (id < 4 ? pieces[id] : Buffer.from('<|im_end|>')), isMarker: (id) => id === 4, idOf: (m) => (m === '<|im_end|>' ? 4 : -1) };

test('piece chances become byte chances', () => {
  const order = new B.ByteOrder(teacher);
  const probs = Float32Array.from([0.1, 0.2, 0.3, 0.3, 0.1]);
  const s = order.steps(probs, null);
  // first byte: a = 0.6, b = 0.3, end of turn = 0.1
  const first = Object.fromEntries(s.want[0]);
  assert.ok(Math.abs(first[97] - 0.6) < 1e-6 && Math.abs(first[98] - 0.3) < 1e-6 && Math.abs(first[B.END_TURN] - 0.1) < 1e-6);
  // after "a": end (piece "a") 0.1, b 0.5 -> 1/6, 5/6
  const second = Object.fromEntries(s.want[1]);
  assert.ok(Math.abs(second[B.END_CHUNK] - 1 / 6) < 1e-6 && Math.abs(second[98] - 5 / 6) < 1e-6);
  assert.equal(Buffer.from(s.wrote).toString(), 'abc');
  // a path that is not Kimi's top one
  assert.equal(Buffer.from(order.steps(probs, Buffer.from('b')).wrote).toString(), 'b');
});

test('the mouth learns to write what the teacher says', () => {
  const dim = 8, order = new B.ByteOrder(teacher), r = B.rnd(2);
  const states = [0, 1, 2].map(() => Float32Array.from({ length: dim }, () => r() * 2 - 1));
  const targets = [Float32Array.from([0.9, 0.02, 0.02, 0.03, 0.03]), Float32Array.from([0.02, 0.02, 0.9, 0.03, 0.03]), Float32Array.from([0.02, 0.02, 0.03, 0.9, 0.03])];
  const lessons = states.map((state, i) => ({ state, ...order.steps(targets[i], null) }));
  const mouth = B.Mouth.create(dim, 16, 16, 8, 5), opt = new B.Adam(mouth.params, 1e-2);
  for (let k = 0; k < 300; k++) { for (const l of lessons) mouth.learn(l); opt.step(1 / 3); }
  const write = (state) => { const w = mouth.writer(state), out = []; for (;;) { const p = w.next(); let b = 0; for (let i = 1; i < p.length; i++) if (p[i] > p[b]) b = i; if (b >= 256) break; out.push(b); w.wrote(b); } return Buffer.from(out).toString(); };
  assert.deepEqual(states.map(write), ['a', 'abc', 'b']);
});

test('ByteKimi gives the model only vectors and gets back only bytes', () => {
  const dim = 6, nets = { send: B.SendNeuron.create(8, 3, 1), ear: B.Ear.create(dim, 4, 5, 3, 2), mouth: B.Mouth.create(dim, 4, 4, 3, 3) };
  let fed = 0;
  const fake = { config: { dim }, finalNormed: (h) => h, resetCache: () => { fed = 0; }, stepVectors: (vs) => { for (const v of vs) assert.ok(v instanceof Float32Array && v.length === dim); fed += vs.length; return vs.map((v) => v.slice()); } };
  const bk = new B.ByteKimi(fake, nets);
  const out = bk.reply([{ role: 'user', content: 'hello there' }], { maxBytes: 20 });
  assert.equal(typeof out, 'string');
  assert.ok(fed >= 8, 'the chat went in as vectors');
  assert.ok(Buffer.byteLength(out) <= 20 + 32);
});

test('the way back through Kimi-shaped layers (attention, dense and islands) agrees with small nudges', async () => {
  const { KimiBack } = await import(dist('models && skills/core/open-model/kimi-backprop.js'));
  const r = B.rnd(3), R = (n, s = 0.3) => Float32Array.from({ length: n }, () => (r() * 2 - 1) * s);
  const cfg = { dim: 8, eps: 1e-5, heads: 2, qkNope: 4, qkRope: 2, vHead: 3, kvLora: 5, experts: 4, expertsUsed: 2, expertFfn: 6, routedScale: 2.4, renormalize: true, biasInWeight: false, ffnDim: 10 };
  const D = cfg.dim, H = cfg.heads, rowLen = H * (cfg.qkNope + cfg.qkRope) + cfg.kvLora + cfg.qkRope;
  const layer = (dense) => ({
    inNorm: R(D, 1).map((v) => 1 + v), postNorm: R(D, 1).map((v) => 1 + v), inProj: R(rowLen * D), kvANorm: R(cfg.kvLora).map((v) => 1 + v),
    kvB: R(H * (cfg.qkNope + cfg.vHead) * cfg.kvLora), o: R(D * H * cfg.vHead),
    dense: dense ? { gateUp: R(2 * cfg.ffnDim * D), down: R(D * cfg.ffnDim) } : null,
    router: dense ? null : R(cfg.experts * D, 1), routerBias: dense ? null : R(cfg.experts, 0.01),
    shared: dense ? null : { gateUp: R(2 * 12 * D), down: R(D * 12) }, ropeFreq: Float32Array.from([1, 0.1]),
  });
  const layers = [layer(true), layer(false)], islands = Array.from({ length: 4 }, () => ({ gateUp: R(2 * 6 * D), down: R(D * 6) }));
  const kb = new KimiBack({ config: cfg, floatLayer: (l) => layers[l], floatIsland: (_l, e) => islands[e] }, 2);
  const xs = Array.from({ length: 4 }, () => R(D, 1)), target = Array.from({ length: 4 }, () => R(D, 1));
  const loss = () => { let s = 0; kb.forward(xs).out.forEach((o, t) => o.forEach((v, i) => { s += 0.5 * (v - target[t][i]) ** 2; })); return s; };
  const { out, caches } = kb.forward(xs);
  const dx = kb.backward(caches, out.map((o, t) => o.map((v, i) => v - target[t][i])));
  let worst = 0;
  for (let t = 0; t < 4; t++) for (let i = 0; i < D; i++) {
    const old = xs[t][i], h = 1e-3;
    xs[t][i] = old + h; const a = loss(); xs[t][i] = old - h; const b = loss(); xs[t][i] = old;
    const num = (a - b) / (2 * h);
    worst = Math.max(worst, Math.abs(num - dx[t][i]) / Math.max(1e-3, Math.abs(num)));
  }
  assert.ok(worst < 0.02, `worst relative gap ${worst}`);
});
