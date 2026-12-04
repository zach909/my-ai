/**
 * The echo loop: the fastest, first training layer.   input -> output -+
 *                                                        ^-------------+   (the output is fed back in as the next input)
 *
 * Written for this project from scratch (Node built-ins and our own modules only). No tokenizer: raw bytes.
 *
 * The model must repeat what it is shown, then repeat its own repeat, pass after pass. Two phases, in this order:
 *
 *   1. "context"   the model keeps whatever it remembers between passes. It is handed the history of earlier
 *                  passes as a second argument. This is the easy case.
 *   2. "snapshot"  a snapshot of the model is taken once, before the first pass. Before EVERY pass the model is put
 *                  back to that snapshot and handed no history, so each pass is repeated cold, with no context.
 *                  Only a model that really repeats from the bytes in front of it passes this one.
 *
 * The snapshot phase only runs once the context phase is exact. Both stop at the first wrong byte (fast: no
 * other task is graded here; the full ladder in echo.mjs still does that).
 *
 * Model interface (all duck-typed, all optional except the function itself):
 *   model(inputBytes, history)   bytes in, bytes out (may be async). `history` is [] in the snapshot phase.
 *   model.snapshot()             returns an opaque copy of the model's state
 *   model.restore(snap)          puts the model back to that copy
 * A model with no snapshot()/restore() is treated as stateless; the report says so rather than pretending.
 */
import { makeSample } from './echo.mjs';
import { DOMAINS } from './domains.mjs';

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Run `passes` feed-back passes on one tune. `snapshotMode` resets the model before every pass and hides history.
 * Pass 1 shows the real sample; pass k shows [header + the model's own pass k-1 output]. The answer is always
 * compared with the ORIGINAL payload, so any drift shows up as soon as it happens.
 */
export async function echoLoopOne(model, sample, { passes = 8, snapshotMode = false, snap } = {}) {
  const headLen = 3; // [task, domain tag, level]
  const head = Array.from(sample.input.slice(0, headLen));
  const truth = sample.target;
  let current = sample.input;
  const history = [];
  for (let pass = 1; pass <= passes; pass++) {
    if (snapshotMode && snap !== undefined) await model.restore(snap);
    const out = Uint8Array.from((await model(current, snapshotMode ? [] : history.slice())) ?? []);
    history.push({ input: current, output: out });
    if (!same(Array.from(out), Array.from(truth))) return { ok: false, failedPass: pass };
    current = Uint8Array.from([...head, ...out]); // the output is the next input
  }
  return { ok: true, failedPass: null };
}

/** One phase over `n` tunes. Returns { phase, n, passes, ok, failedAt: [{ index, pass }] }. */
export async function echoLoopPhase(model, domain, level, { phase, seed = 1, n = 16, passes = 8, task = 'echo' } = {}) {
  const snapshotMode = phase === 'snapshot';
  const canSnap = typeof model.snapshot === 'function' && typeof model.restore === 'function';
  const snap = snapshotMode && canSnap ? await model.snapshot() : undefined;
  const failedAt = [];
  let ok = 0;
  for (let i = 0; i < n; i++) {
    const s = makeSample(domain, task, level, seed, i);
    const r = await echoLoopOne(model, s, { passes, snapshotMode, snap });
    if (r.ok) ok++;
    else failedAt.push({ index: i, pass: r.failedPass });
  }
  return { phase, domain: domain.id, level, task, n, passes, ok, failedAt, pass: ok === n, stateless: snapshotMode && !canSnap };
}

/**
 * The first training layer, fastest form: context first, then snapshot. Returns the status in plain words.
 * `status`: 'passed' | 'blocked: cannot repeat with context' | 'blocked: repeats only with context (fails from a snapshot)'.
 */
export async function runEchoLoops(model, { domains = DOMAINS, level = 0, seed = 1, n = 16, passes = 8 } = {}) {
  const report = [];
  for (const d of domains) {
    const withContext = await echoLoopPhase(model, d, level, { phase: 'context', seed, n, passes });
    if (!withContext.pass) {
      report.push({ domain: d.id, context: withContext, snapshot: null, status: 'blocked: cannot repeat with context' });
      return { blockedAt: d.id, report };
    }
    const fromSnapshot = await echoLoopPhase(model, d, level, { phase: 'snapshot', seed, n, passes });
    const status = fromSnapshot.pass ? 'passed' : 'blocked: repeats only with context (fails from a snapshot)';
    report.push({ domain: d.id, context: withContext, snapshot: fromSnapshot, status });
    if (!fromSnapshot.pass) return { blockedAt: d.id, report };
  }
  return { blockedAt: null, report };
}
