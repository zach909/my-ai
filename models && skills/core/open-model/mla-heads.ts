/**
 * The part of MLA attention (kimi-model.ts) that grows with the conversation: for one piece and one head, fold the
 * key half of kv_b into the query, score every earlier piece, mix their latents, and apply the value half of kv_b.
 *
 * It lives in its own file because both the main thread and the attention helpers (attention-pool.ts) run it, and
 * they must do exactly the same arithmetic in the same order: a head's answer does not depend on which thread
 * worked it out, so spreading the heads over the cores gives the same words.
 */

/** One MLA attention job: `rows` pieces, each with H heads. Every array may live in shared memory. */
export interface MlaJob {
  H: number; nope: number; rope: number; vh: number; lora: number;
  /** kv_b as floats, [H * (nope + vh)][lora]: per head the key rows, then the value rows. */
  kvB: Float32Array;
  /** The pieces' inProj outputs (query heads first, already rotated), `rowLen` floats each. */
  q: Float32Array; rowLen: number;
  /** For each piece: its position, and the latent / rope caches it reads (positions 0..pos are written). */
  pos: Int32Array; lat: Float32Array[]; rot: Float32Array[];
  /** Answers, H * vh floats per piece. */
  out: Float32Array;
  scale: number;
}

/** Scratch for one thread, big enough for `maxPos` + 1 earlier pieces. */
export class MlaScratch {
  qLat = new Float32Array(0);
  ctx = new Float32Array(0);
  scores = new Float32Array(0);
  fit(lora: number, upTo: number): void {
    if (this.qLat.length !== lora) { this.qLat = new Float32Array(lora); this.ctx = new Float32Array(lora); }
    if (this.scores.length < upTo) this.scores = new Float32Array(Math.max(upTo, this.scores.length * 2, 256));
  }
}

/** Head `h` of piece `t`: writes job.out[t * H * vh + h * vh .. + vh]. */
export function mlaHead(job: MlaJob, t: number, h: number, sc: MlaScratch): void {
  const { H, nope, rope, vh, lora, kvB, q, rowLen, scale } = job;
  const pos = job.pos[t], lat = job.lat[t], rot = job.rot[t];
  const qHead = nope + rope, per = nope + vh, r0 = t * rowLen;
  sc.fit(lora, pos + 1);
  const qLat = sc.qLat, ctx = sc.ctx, scores = sc.scores;
  // fold the key half of kv_b into the query: qLat = W_k^T q_nope
  qLat.fill(0);
  for (let d = 0; d < nope; d++) {
    const qv = q[r0 + h * qHead + d];
    const wr = (h * per + d) * lora;
    for (let j = 0; j < lora; j++) qLat[j] += kvB[wr + j] * qv;
  }
  let max = -Infinity;
  for (let p = 0; p <= pos; p++) {
    let s = 0;
    const lo = p * lora, ro = p * rope;
    for (let j = 0; j < lora; j++) s += qLat[j] * lat[lo + j];
    for (let j = 0; j < rope; j++) s += q[r0 + h * qHead + nope + j] * rot[ro + j];
    s *= scale;
    scores[p] = s;
    if (s > max) max = s;
  }
  let sum = 0;
  for (let p = 0; p <= pos; p++) { scores[p] = Math.exp(scores[p] - max); sum += scores[p]; }
  ctx.fill(0);
  for (let p = 0; p <= pos; p++) {
    const w = scores[p] / sum, lo = p * lora;
    for (let j = 0; j < lora; j++) ctx[j] += w * lat[lo + j];
  }
  // the value half of kv_b on the mixed latent
  const o0 = t * H * vh + h * vh;
  for (let d = 0; d < vh; d++) {
    const wr = (h * per + nope + d) * lora;
    let s = 0;
    for (let j = 0; j < lora; j++) s += kvB[wr + j] * ctx[j];
    job.out[o0 + d] = s;
  }
}
