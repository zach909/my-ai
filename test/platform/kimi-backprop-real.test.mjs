/**
 * The way back through Kimi (core/open-model/kimi-backprop.ts) runs Kimi's first layers in plain floats. This checks
 * that its states after layer 1 are the real model's (kimi-model.ts, which sums 8-bit rows). Needs a downloaded
 * Moonlight (node scripts/open-model.mjs get) and about 3 GB of memory; skipped without one.
 * Measured 2027-01-01: lowest cosine 0.99994 after layer 1, 0.99849 after layer 2.
 *
 * Needs the built dist/ (node scripts/build-backend.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { dist } from './helpers.mjs';

process.env.NEUROCLAW_OPEN_MODEL ??= 'moonlight';
const { chosenModel } = await import(dist('models && skills/core/open-model/open-brain.js'));
const choice = (() => { try { return chosenModel(); } catch { return null; } })();
const isMoonlight = !!choice && /moonlight/i.test(choice.dir) && existsSync(path.join(choice.dir, 'config.json'));

test('the float layers match the real Kimi after layer 1', { skip: isMoonlight ? false : 'no Moonlight downloaded' }, async () => {
  const { KimiLinearModel } = await import(dist('models && skills/core/open-model/kimi-model.js'));
  const { KimiBack } = await import(dist('models && skills/core/open-model/kimi-backprop.js'));
  const model = new KimiLinearModel(choice.dir, {}), t = model.pieces, dim = model.config.dim;
  const ids = [t.idOf('<|im_user|>'), ...t.encode('user'), t.idOf('<|im_middle|>'), ...t.encode('The capital of France is Paris, a city on the Seine.'), t.idOf('<|im_end|>')];
  const mine = new KimiBack(model, 1).forward(ids.map((id) => model.inputRow(id))).out;
  const real = model.hiddenStatesAfter([], ids, 1);
  let worst = 1;
  mine.forEach((v, i) => { const w = real[i]; let d = 0, a = 0, b = 0; for (let j = 0; j < dim; j++) { d += v[j] * w[j]; a += v[j] * v[j]; b += w[j] * w[j]; } worst = Math.min(worst, d / Math.sqrt(a * b)); });
  assert.ok(worst > 0.999, `lowest cosine ${worst}`);
});
