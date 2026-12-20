/**
 * Dynamic (top-p) expert routing (Huang et al., "Harder Tasks Need More
 * Experts: Dynamic Routing in MoE Models", 2024, https://arxiv.org/abs/2403.07652).
 *
 * Replaces a fixed top-k: experts are taken best first until their router
 * probability (softmax over every expert) adds up to `p`, with at least one
 * and at most `maxK`. Easy pieces use fewer experts. The chosen experts'
 * weights are renormalised over the chosen set, as the top-k path does.
 *
 * The paper trains the router with this rule; here it is applied to a router
 * trained for top-k, so it saves compute but can change the output.
 */
export function routeTopP(scores: number[], p: number, maxK: number): Array<[number, number]> {
  const n = scores.length;
  if (n === 0) return [];
  const order = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a]);
  const max = scores[order[0]];
  const e = order.map((i) => Math.exp(scores[i] - max));
  const total = e.reduce((a, b) => a + b, 0);
  const cap = Math.max(1, Math.min(maxK, n));
  let cum = 0, k = 0;
  while (k < cap) { cum += e[k] / total; k++; if (cum >= p) break; }
  const chosen = e.slice(0, k);
  const sum = chosen.reduce((a, b) => a + b, 0);
  return order.slice(0, k).map((i, j) => [i, chosen[j] / sum]);
}
