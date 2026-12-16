// Brain chat (training/brain): the EDF reader against a file written with known numbers, the decoder on synthetic EEG
// where imagining a hand lowers the 10 Hz rhythm over the opposite side (plumbing only; real accuracy needs real EEG),
// and the mind-chat stream buffer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readEDF, writeEDF, parseTALs } from '../../training/brain/edf.mjs';
import { epochs, features, bandPower, TASKS, decode, evaluate } from '../../training/brain/decoder.mjs';
import { fitReader } from '../../training/senses/eeg.mjs';
import { Stream } from '../../training/brain/mind-chat.mjs';

test('EDF+: signals and annotations come back as written', () => {
  const rate = 160, n = rate * 4, data = Float32Array.from({ length: n }, (_, i) => Math.round(100 * Math.sin(i / 7)) / 10);
  const buf = writeEDF({ signals: [{ label: 'C3.', rate, data }, { label: 'C4.', rate, data: data.map((v) => -v) }], annotations: [{ onset: 1, duration: 2, text: 'T1' }] });
  const e = readEDF(buf);
  assert.equal(e.edfPlus, true); assert.equal(e.signals.length, 2); assert.equal(e.signals[0].rate, 160); assert.equal(e.duration, 4);
  for (let i = 0; i < n; i += 37) assert.ok(Math.abs(e.signals[0].data[i] - data[i]) < 0.11 && Math.abs(e.signals[1].data[i] + data[i]) < 0.11);
  assert.deepEqual(e.annotations, [{ onset: 1, duration: 2, text: 'T1' }]);
  assert.deepEqual(parseTALs(Buffer.from('+0\x14\x14\0+3.5\x154.1\x14T2\x14\0')).filter((a) => a.text), [{ onset: 3.5, duration: 4.1, text: 'T2' }]);
});

test('band power finds a 10 Hz rhythm in the mu band', () => {
  const x = Float32Array.from({ length: 320 }, (_, i) => Math.sin(2 * Math.PI * 10 * i / 160));
  assert.ok(bandPower(x, 160, [8, 13]) > bandPower(x, 160, [13, 30]) + 5);
});

test('the decoder learns left vs right from synthetic EEG with a lateral mu drop', () => {
  const rate = 160; let s = 3; const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const g = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
  const run = () => {
    const N = rate * 60, d = [new Float32Array(N), new Float32Array(N)], ann = [];
    for (let t0 = 1; t0 + 3 < 60; t0 += 3) {
      const L = rnd() < 0.5 ? 'T1' : 'T2'; ann.push({ onset: t0, duration: 3, text: L });
      for (let i = t0 * rate; i < (t0 + 3) * rate; i++) { const mu = Math.sin(2 * Math.PI * 10 * i / rate); d[0][i] = (L === 'T2' ? 4 : 20) * mu + 5 * g(); d[1][i] = (L === 'T1' ? 4 : 20) * mu + 5 * g(); }
    }
    return readEDF(writeEDF({ signals: [{ label: 'C3', rate, data: d[0] }, { label: 'C4', rate, data: d[1] }], annotations: ann }));
  };
  const runs = [run(), run(), run()].map((e, i) => { const ep = epochs(e, TASKS.lr.map); return { run: i, channels: ep.channels, rate, rows: ep.epochs.map((x) => ({ y: TASKS.lr.classes.indexOf(x.label), x: features(x.win, rate) })) }; });
  const ev = evaluate([{ subject: 1, runs }, { subject: 2, runs }, { subject: 3, runs }, { subject: 4, runs }], 'lr');
  assert.ok(ev.withinMean > 0.9, `within ${ev.withinMean}`);
  const rows = runs.flatMap((r) => r.rows);
  const dec = { classes: TASKS.lr.classes, bands: [[8, 13], [13, 30]], rate, reader: fitReader(rows.map((w) => w.x), rows.map((w) => w.y), 2) };
  const win = [Float32Array.from({ length: 320 }, (_, i) => 20 * Math.sin(2 * Math.PI * 10 * i / rate)), Float32Array.from({ length: 320 }, (_, i) => 4 * Math.sin(2 * Math.PI * 10 * i / rate))];
  assert.equal(decode(dec, win).label, 'left');
});

test('the mind-chat stream takes plain text lines, in a named channel order', async () => {
  const st = new Stream(['C3', 'C4'], 10, 2);
  st.line('channels: C4., C3.');
  for (let i = 0; i < 25; i++) st.line(`${-i}, ${i}`);
  const [c3, c4] = st.last(3);
  assert.deepEqual([...c3], [22, 23, 24]); assert.deepEqual([...c4], [-22, -23, -24]);
  await st.until(25);
});

test('csp.mjs: Jacobi eigen-decomposition and inverse square root', async () => {
  const { eigh, powm } = await import('../../training/brain/csp.mjs');
  const A = Float64Array.from([4, 1, 0, 1, 3, 1, 0, 1, 2]), { values, vectors } = eigh(A, 3);
  for (let k = 0; k < 3; k++) for (let i = 0; i < 3; i++) { let s = 0; for (let j = 0; j < 3; j++) s += A[i * 3 + j] * vectors[k][j]; assert.ok(Math.abs(s - values[k] * vectors[k][i]) < 1e-9); }
  const R = powm(A, 3, -0.5); // R A R = I
  const RA = [0, 1, 2].map((i) => [0, 1, 2].map((j) => [0, 1, 2].reduce((s, k) => s + R[i * 3 + k] * A[k * 3 + j], 0)));
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const v = [0, 1, 2].reduce((s, k) => s + RA[i][k] * R[k * 3 + j], 0); assert.ok(Math.abs(v - (i === j ? 1 : 0)) < 1e-8); }
});

test('the FBCSP decoder learns left vs right from synthetic EEG, aligned to a new head', async () => {
  const { covariances, fitCSP, cspFeatures, fitLDA, FILTER_BANK, alignment, applyAlignment } = await import('../../training/brain/csp.mjs');
  const rate = 160, len = 320; let s = 7; const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const g = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
  // three channels: C3, C4 and a mixture; imagining a hand lowers 10 Hz over the opposite side; `gain` is the head
  const trial = (y, gain) => { const ph = rnd() * 6; const mu = (a) => Float32Array.from({ length: len }, (_, i) => a * Math.sin(2 * Math.PI * 10 * i / rate + ph) + 3 * g());
    const c3 = mu(y === 1 ? 4 : 16), c4 = mu(y === 0 ? 4 : 16); return [c3.map((v) => v * gain), c4, c3.map((v, i) => 0.5 * (v + c4[i]))]; };
  const make = (k, gain) => Array.from({ length: k }, (_, i) => { const y = i % 2; return { y, covs: covariances(trial(y, gain), rate, FILTER_BANK.slice(1, 3)) }; });
  const train = make(60, 1);
  const F = fitCSP(train, 2, 3, { pairs: 1 }), lda = fitLDA(train.map((t) => cspFeatures(t.covs, F, 3)), train.map((t) => t.y), 2);
  const dec = { method: 'fbcsp', classes: ['left', 'right'], channels: ['C3', 'C4', 'Cz'], rate, bands: FILTER_BANK.slice(1, 3), filters: F, lda };
  const { decode, warmup } = await import('../../training/brain/decoder.mjs');
  const R = alignment(train, 3), trainAligned = applyAlignment(train, R, 3);
  const F2 = fitCSP(trainAligned, 2, 3, { pairs: 1 }), dec2 = { ...dec, filters: F2, lda: fitLDA(trainAligned.map((t) => cspFeatures(t.covs, F2, 3)), train.map((t) => t.y), 2) };
  const wins = Array.from({ length: 40 }, (_, i) => ({ y: i % 2, w: trial(i % 2, 3) }));
  const align = warmup(dec2, wins.map((x) => x.w));
  const right = wins.filter((x) => decode(dec2, x.w, rate, align).label === dec.classes[x.y]).length;
  assert.ok(right >= 36, `aligned new head: ${right}/40`);
  const same = Array.from({ length: 20 }, (_, i) => i % 2).filter((y) => decode(dec, trial(y, 1), rate).label === dec.classes[y]).length;
  assert.ok(same >= 18, `same head, no alignment: ${same}/20`);
});
