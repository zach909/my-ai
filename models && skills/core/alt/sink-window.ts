/**
 * Attention sinks + a sliding window (Xiao et al., "Efficient Streaming
 * Language Models with Attention Sinks", ICLR 2024, https://arxiv.org/abs/2309.17453).
 *
 * Instead of attending to every earlier position, a piece at position p
 * attends to the first `sinks` positions (the "attention sinks" the paper
 * shows pre-trained models lean on) plus the last `window` positions. The
 * attention cost per piece stops growing with the conversation.
 *
 * What this does NOT do (yet): the cache is still kept whole, so memory
 * still grows up to maxContext; and keys keep their original rotary
 * positions (the paper re-numbers positions inside the cache, which is what
 * lets it run past the trained length). See docs/ALT_COMPONENTS.md.
 */
export function attendedPositions(p: number, sinks: number, window: number, out: Int32Array): number {
  const s = Math.max(0, Math.floor(sinks)), w = Math.max(1, Math.floor(window));
  if (p + 1 <= s + w) {
    for (let j = 0; j <= p; j++) out[j] = j;
    return p + 1;
  }
  let n = 0;
  for (let j = 0; j < s; j++) out[n++] = j;
  for (let j = p - w + 1; j <= p; j++) out[n++] = j;
  return n;
}
