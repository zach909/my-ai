/**
 * Min-p sampling (Nguyen et al., "Turning Up the Heat: Min-p Sampling for
 * Creative and Coherent LLM Outputs", ICLR 2025, https://arxiv.org/abs/2407.01082).
 *
 * Replaces the top-k + top-p cut: a piece stays a candidate when its
 * probability is at least `minP` times the best piece's probability, so the
 * cut is wide when the model is unsure and narrow when it is confident.
 * p_i / p_max = exp((l_i - l_max) / T) >= minP  <=>  l_i >= l_max + T ln(minP),
 * so one pass over the scores finds the candidates; no sort and no top-k.
 */
export function sampleMinP(logits: Float32Array, temperature: number, minP: number, rng: () => number): number {
  let best = 0;
  for (let i = 1; i < logits.length; i++) if (logits[i] > logits[best]) best = i;
  const max = logits[best];
  if (!(temperature > 0)) return best;
  const p = Math.min(Math.max(minP, 0), 1);
  const cut = p > 0 ? max + temperature * Math.log(p) : -Infinity;
  const ids: number[] = [];
  const w: number[] = [];
  let total = 0;
  for (let i = 0; i < logits.length; i++) {
    const l = logits[i];
    if (!(l >= cut)) continue;
    const e = Math.exp((l - max) / temperature);
    ids.push(i); w.push(e); total += e;
  }
  if (ids.length === 0 || !(total > 0)) return best;
  let r = rng() * total;
  for (let i = 0; i < ids.length; i++) { r -= w[i]; if (r <= 0) return ids[i]; }
  return ids[ids.length - 1];
}

/** How many pieces min-p keeps for these scores (for measuring, not sampling). */
export function minPCandidates(logits: Float32Array, temperature: number, minP: number): number {
  let max = -Infinity;
  for (let i = 0; i < logits.length; i++) if (logits[i] > max) max = logits[i];
  if (!(temperature > 0)) return 1;
  const cut = minP > 0 ? max + temperature * Math.log(Math.min(minP, 1)) : -Infinity;
  let n = 0;
  for (let i = 0; i < logits.length; i++) if (logits[i] >= cut) n++;
  return n;
}
