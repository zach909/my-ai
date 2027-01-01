/**
 * The way back through Kimi's first layers, for teaching the byte ear (byte-nets.ts, owner's choice "Build C" on
 * 2027-01-01). Kimi itself never changes: this works out how Kimi's state after layer K would move if the vectors it
 * read moved, so the ear can learn from what Kimi does with its vectors instead of only copying the word table's rows.
 *
 * It runs Kimi's MLA layers (Moonlight / DeepSeek V3: attention with a shared latent and rope, then a dense
 * feed-forward on layer 0 and routed islands with shared ones after) in plain floats, keeps what the way back needs,
 * and then goes back through them. The weights come from kimi-model.ts as floats (floatLayer, floatIsland). The
 * forward sums use 8-bit rows in kimi-model.ts and plain floats here, so the states differ a little; `forward` is
 * checked against the real model in scripts/byte-nets.mjs (`check-back`).
 *
 * Which islands a row goes to is a choice, not a smooth function: the way back keeps the choice and goes through the
 * chosen islands' weights and the router's gate numbers. Teaching only; never used to answer.
 * Node built-ins and this repository's own modules only.
 */

export interface FloatLayer {
  inNorm: Float32Array; postNorm: Float32Array; inProj: Float32Array; kvANorm: Float32Array; kvB: Float32Array; o: Float32Array;
  dense: { gateUp: Float32Array; down: Float32Array } | null; router: Float32Array | null; routerBias: Float32Array | null;
  shared: { gateUp: Float32Array; down: Float32Array } | null; ropeFreq: Float32Array | null;
}
export interface BackpropModel {
  readonly config: { dim: number; eps: number; heads: number; qkNope: number; qkRope: number; vHead: number; kvLora: number; experts: number; expertsUsed: number; expertFfn: number; routedScale: number; renormalize: boolean; biasInWeight: boolean; ffnDim: number };
  floatLayer(l: number): FloatLayer;
  floatIsland(l: number, e: number): { gateUp: Float32Array; down: Float32Array };
}

// ---- small pieces -----------------------------------------------------------------------------

/** y = W x, W rows x cols. */
function mv(W: Float32Array, rows: number, cols: number, x: Float32Array, xo = 0): Float32Array {
  const y = new Float32Array(rows);
  for (let r = 0; r < rows; r++) {
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
    const o = r * cols;
    let c = 0;
    for (; c + 3 < cols; c += 4) { s0 += W[o + c] * x[xo + c]; s1 += W[o + c + 1] * x[xo + c + 1]; s2 += W[o + c + 2] * x[xo + c + 2]; s3 += W[o + c + 3] * x[xo + c + 3]; }
    for (; c < cols; c++) s0 += W[o + c] * x[xo + c];
    y[r] = s0 + s1 + s2 + s3;
  }
  return y;
}
/** dx += W^T dy. */
function mvT(W: Float32Array, rows: number, cols: number, dy: Float32Array, dx: Float32Array, dyo = 0, dxo = 0): void {
  for (let r = 0; r < rows; r++) {
    const d = dy[dyo + r];
    if (d === 0) continue;
    const o = r * cols;
    for (let c = 0; c < cols; c++) dx[dxo + c] += d * W[o + c];
  }
}
function rms(x: Float32Array, w: Float32Array, eps: number, xo = 0, n = w.length): { y: Float32Array; inv: number } {
  let ss = 0;
  for (let i = 0; i < n; i++) ss += x[xo + i] * x[xo + i];
  const inv = 1 / Math.sqrt(ss / n + eps), y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = x[xo + i] * inv * w[i];
  return { y, inv };
}
/** The way back through y = x * inv * w: adds to dx. */
function rmsBack(x: Float32Array, w: Float32Array, inv: number, dy: Float32Array, dx: Float32Array, xo = 0, dxo = 0, n = w.length): void {
  let dot = 0;
  for (let i = 0; i < n; i++) dot += dy[i] * w[i] * x[xo + i];
  const k = (inv * inv * inv * dot) / n;
  for (let i = 0; i < n; i++) dx[dxo + i] += dy[i] * w[i] * inv - x[xo + i] * k;
}
function rotate(v: Float32Array, at: number, pos: number, f: Float32Array, back = false): void {
  for (let i = 0; i < f.length; i++) {
    const a = (back ? -pos : pos) * f[i], cs = Math.cos(a), sn = Math.sin(a);
    const x = v[at + 2 * i], y = v[at + 2 * i + 1];
    v[at + 2 * i] = x * cs - y * sn;
    v[at + 2 * i + 1] = y * cs + x * sn;
  }
}
const silu = (g: number): number => g / (1 + Math.exp(-g));

interface FfnCache { b: Float32Array; gu: Float32Array }
function ffn(gateUp: Float32Array, down: Float32Array, f: number, dim: number, b: Float32Array): { y: Float32Array; c: FfnCache } {
  const gu = mv(gateUp, 2 * f, dim, b), act = new Float32Array(f);
  for (let i = 0; i < f; i++) act[i] = silu(gu[i]) * gu[f + i];
  return { y: mv(down, dim, f, act), c: { b, gu } };
}
function ffnBack(gateUp: Float32Array, down: Float32Array, f: number, dim: number, c: FfnCache, dy: Float32Array, db: Float32Array, scale = 1): void {
  const dact = new Float32Array(f);
  mvT(down, dim, f, dy, dact);
  const dgu = new Float32Array(2 * f);
  for (let i = 0; i < f; i++) {
    const g = c.gu[i], u = c.gu[f + i], s = 1 / (1 + Math.exp(-g)), d = dact[i] * scale;
    dgu[i] = d * u * (s + g * s * (1 - s));
    dgu[f + i] = d * g * s;
  }
  mvT(gateUp, 2 * f, dim, dgu, db);
}

// ---- one layer ---------------------------------------------------------------------------------

interface LayerCache {
  x0: Float32Array[]; inv1: number[]; r: Float32Array[]; latRaw: Float32Array[]; latInv: number[]; lat: Float32Array[];
  qLat: Float32Array[][]; w: Float32Array[][]; ctx: Float32Array[][]; heads: Float32Array[];
  x1: Float32Array[]; inv2: number[]; b: Float32Array[];
  dense: FfnCache[] | null; shared: FfnCache[] | null;
  routes: Array<{ order: number[]; score: Float32Array; weights: number[]; sum: number; outs: Float32Array[]; caches: FfnCache[] }> | null;
}

export class KimiBack {
  private readonly layers: FloatLayer[] = [];
  private readonly islandCache = new Map<string, { gateUp: Float32Array; down: Float32Array; used: number }>();
  private clock = 0;
  /** Islands kept as floats (each is about 35 MB on Moonlight). */
  islandRoom = 48;
  constructor(readonly model: BackpropModel, readonly depth: number) {
    for (let l = 0; l < depth; l++) this.layers.push(model.floatLayer(l));
  }
  private island(l: number, e: number): { gateUp: Float32Array; down: Float32Array } {
    const k = `${l}.${e}`;
    let got = this.islandCache.get(k);
    if (!got) {
      if (this.islandCache.size >= this.islandRoom) {
        let old = "", oldest = Infinity;
        for (const [key, v] of this.islandCache) if (v.used < oldest) { oldest = v.used; old = key; }
        this.islandCache.delete(old);
      }
      got = { ...this.model.floatIsland(l, e), used: 0 };
      this.islandCache.set(k, got);
    }
    got.used = ++this.clock;
    return got;
  }

  /** Run vectors at positions 0.. through the first `depth` layers; returns the states and what the way back needs. */
  forward(xs: Float32Array[]): { out: Float32Array[]; caches: LayerCache[] } {
    let cur: Float32Array[] = xs.map((x) => x.slice());
    const caches: LayerCache[] = [];
    for (let l = 0; l < this.depth; l++) { const r = this.layer(l, cur); caches.push(r.c); cur = r.out; }
    return { out: cur, caches };
  }

  private layer(l: number, x0: Float32Array[]): { out: Float32Array[]; c: LayerCache } {
    const c = this.model.config, L = this.layers[l], n = x0.length, D = c.dim, H = c.heads, nope = c.qkNope, rope = c.qkRope, vh = c.vHead, lora = c.kvLora;
    const qHead = nope + rope, qDim = H * qHead, rowLen = qDim + lora + rope, per = nope + vh, scale = 1 / Math.sqrt(qHead);
    const C: LayerCache = { x0, inv1: [], r: [], latRaw: [], latInv: [], lat: [], qLat: [], w: [], ctx: [], heads: [], x1: [], inv2: [], b: [], dense: null, shared: null, routes: null };
    const krot: Float32Array[] = [];
    for (let t = 0; t < n; t++) {
      const a = rms(x0[t], L.inNorm, c.eps);
      C.inv1.push(a.inv);
      const r = mv(L.inProj, rowLen, D, a.y);
      C.latRaw.push(r.slice(qDim, qDim + lora));
      const lt = rms(r, L.kvANorm, c.eps, qDim, lora);
      C.latInv.push(lt.inv); C.lat.push(lt.y);
      if (L.ropeFreq) { rotate(r, qDim + lora, t, L.ropeFreq); for (let h = 0; h < H; h++) rotate(r, h * qHead + nope, t, L.ropeFreq); }
      krot.push(r.slice(qDim + lora, rowLen));
      C.r.push(r);
    }
    const x1: Float32Array[] = [];
    for (let t = 0; t < n; t++) {
      const r = C.r[t], heads = new Float32Array(H * vh), qL: Float32Array[] = [], ws: Float32Array[] = [], cs: Float32Array[] = [];
      for (let h = 0; h < H; h++) {
        const qLat = new Float32Array(lora);
        for (let d = 0; d < nope; d++) { const qv = r[h * qHead + d], wr = (h * per + d) * lora; for (let j = 0; j < lora; j++) qLat[j] += L.kvB[wr + j] * qv; }
        const w = new Float32Array(t + 1);
        let max = -Infinity;
        for (let p = 0; p <= t; p++) {
          let s = 0;
          const lat = C.lat[p], kr = krot[p];
          for (let j = 0; j < lora; j++) s += qLat[j] * lat[j];
          for (let j = 0; j < rope; j++) s += r[h * qHead + nope + j] * kr[j];
          w[p] = s * scale;
          if (w[p] > max) max = w[p];
        }
        let sum = 0;
        for (let p = 0; p <= t; p++) { w[p] = Math.exp(w[p] - max); sum += w[p]; }
        const ctx = new Float32Array(lora);
        for (let p = 0; p <= t; p++) { w[p] /= sum; const lat = C.lat[p]; for (let j = 0; j < lora; j++) ctx[j] += w[p] * lat[j]; }
        for (let d = 0; d < vh; d++) { const wr = (h * per + nope + d) * lora; let s = 0; for (let j = 0; j < lora; j++) s += L.kvB[wr + j] * ctx[j]; heads[h * vh + d] = s; }
        qL.push(qLat); ws.push(w); cs.push(ctx);
      }
      C.qLat.push(qL); C.w.push(ws); C.ctx.push(cs); C.heads.push(heads);
      const att = mv(L.o, D, H * vh, heads), x = x0[t].slice();
      for (let i = 0; i < D; i++) x[i] += att[i];
      x1.push(x);
    }
    C.x1 = x1;
    const out: Float32Array[] = [];
    if (L.dense) C.dense = []; else { C.shared = []; C.routes = []; }
    const fD = L.dense ? c.ffnDim : c.expertFfn, fS = L.shared ? L.shared.down.length / D : 0;
    for (let t = 0; t < n; t++) {
      const b = rms(x1[t], L.postNorm, c.eps);
      C.inv2.push(b.inv); C.b.push(b.y);
      const y = new Float32Array(D);
      if (L.dense) { const f = ffn(L.dense.gateUp, L.dense.down, fD, D, b.y); C.dense!.push(f.c); y.set(f.y); }
      else {
        const E = c.experts, score = new Float32Array(E);
        for (let e = 0; e < E; e++) { let s = 0; const row = e * D; for (let i = 0; i < D; i++) s += L.router![row + i] * b.y[i]; score[e] = 1 / (1 + Math.exp(-s)); }
        const order = Array.from({ length: E }, (_, e) => e).sort((a2, b2) => (score[b2] + L.routerBias![b2]) - (score[a2] + L.routerBias![a2])).slice(0, c.expertsUsed);
        let sum = 0;
        for (const e of order) sum += score[e];
        const weights = order.map((e) => (c.renormalize && c.expertsUsed > 1 ? score[e] / (sum + 1e-20) : score[e]) * c.routedScale);
        const outs: Float32Array[] = [], cachesE: FfnCache[] = [];
        order.forEach((e, k) => { const isl = this.island(l, e), f = ffn(isl.gateUp, isl.down, fD, D, b.y); outs.push(f.y); cachesE.push(f.c); for (let i = 0; i < D; i++) y[i] += weights[k] * f.y[i]; });
        C.routes!.push({ order, score, weights, sum, outs, caches: cachesE });
        if (L.shared) { const f = ffn(L.shared.gateUp, L.shared.down, fS, D, b.y); C.shared!.push(f.c); for (let i = 0; i < D; i++) y[i] += f.y[i]; }
      }
      const x = x1[t].slice();
      for (let i = 0; i < D; i++) x[i] += y[i];
      out.push(x);
    }
    return { out, c: C };
  }

  /** Given d(loss)/d(state after the last layer) for every position, d(loss)/d(input vectors). */
  backward(caches: LayerCache[], dOut: Float32Array[]): Float32Array[] {
    let d: Float32Array[] = dOut.map((v) => v.slice());
    for (let l = this.depth - 1; l >= 0; l--) d = this.layerBack(l, caches[l], d);
    return d;
  }

  private layerBack(l: number, C: LayerCache, dOut: Float32Array[]): Float32Array[] {
    const c = this.model.config, L = this.layers[l], n = dOut.length, D = c.dim, H = c.heads, nope = c.qkNope, rope = c.qkRope, vh = c.vHead, lora = c.kvLora;
    const qHead = nope + rope, qDim = H * qHead, rowLen = qDim + lora + rope, per = nope + vh, scale = 1 / Math.sqrt(qHead);
    const fD = L.dense ? c.ffnDim : c.expertFfn, fS = L.shared ? L.shared.down.length / D : 0;
    // feed-forward: x2 = x1 + ffn(rms(x1))
    const dx1 = dOut.map((v) => v.slice());
    for (let t = 0; t < n; t++) {
      const dy = dOut[t], db = new Float32Array(D);
      if (L.dense) ffnBack(L.dense.gateUp, L.dense.down, fD, D, C.dense![t], dy, db);
      else {
        const R = C.routes![t];
        // d(weight_k) = dy . out_k; weights = score_e / sum * scale (renormalized)
        const dScore = new Float32Array(c.experts);
        R.order.forEach((e, k) => {
          const isl = this.island(l, e);
          ffnBack(isl.gateUp, isl.down, fD, D, R.caches[k], dy, db, R.weights[k]);
          let dw = 0;
          for (let i = 0; i < D; i++) dw += dy[i] * R.outs[k][i];
          if (c.renormalize && c.expertsUsed > 1) {
            // w_k = s_k / S * rs: dw/ds_k = rs/S, dw_k/ds_j = -s_k rs / S^2
            dScore[e] += (dw * c.routedScale) / R.sum;
            for (const j of R.order) dScore[j] -= (dw * R.score[e] * c.routedScale) / (R.sum * R.sum);
          } else dScore[e] += dw * c.routedScale;
        });
        for (const e of R.order) { const s = R.score[e], g = dScore[e] * s * (1 - s); if (g) { const row = e * D; for (let i = 0; i < D; i++) db[i] += g * L.router![row + i]; } }
        if (L.shared) ffnBack(L.shared.gateUp, L.shared.down, fS, D, C.shared![t], dy, db);
      }
      rmsBack(C.x1[t], L.postNorm, C.inv2[t], db, dx1[t]);
    }
    // attention: x1 = x0 + o(heads)
    const dx0 = dx1.map((v) => v.slice());
    const dr = Array.from({ length: n }, () => new Float32Array(rowLen));
    const dlat = Array.from({ length: n }, () => new Float32Array(lora));
    for (let t = 0; t < n; t++) {
      const dheads = new Float32Array(H * vh);
      mvT(L.o, D, H * vh, dx1[t], dheads);
      const r = C.r[t];
      for (let h = 0; h < H; h++) {
        const w = C.w[t][h], ctx = C.ctx[t][h], qLat = C.qLat[t][h], dctx = new Float32Array(lora);
        for (let d = 0; d < vh; d++) { const g = dheads[h * vh + d]; if (!g) continue; const wr = (h * per + nope + d) * lora; for (let j = 0; j < lora; j++) dctx[j] += g * L.kvB[wr + j]; }
        const dw = new Float32Array(t + 1);
        let dot = 0;
        for (let p = 0; p <= t; p++) {
          const lat = C.lat[p], dl = dlat[p];
          let s = 0;
          for (let j = 0; j < lora; j++) { s += dctx[j] * lat[j]; dl[j] += w[p] * dctx[j]; }
          dw[p] = s; dot += w[p] * s;
        }
        const dqLat = new Float32Array(lora);
        for (let p = 0; p <= t; p++) {
          const ds = w[p] * (dw[p] - dot) * scale;
          if (!ds) continue;
          const lat = C.lat[p], dl = dlat[p], kr = C.r[p], dkr = dr[p];
          for (let j = 0; j < lora; j++) { dqLat[j] += ds * lat[j]; dl[j] += ds * qLat[j]; }
          for (let j = 0; j < rope; j++) { dr[t][h * qHead + nope + j] += ds * kr[qDim + lora + j]; dkr[qDim + lora + j] += ds * r[h * qHead + nope + j]; }
        }
        for (let d = 0; d < nope; d++) { const wr = (h * per + d) * lora; let s = 0; for (let j = 0; j < lora; j++) s += L.kvB[wr + j] * dqLat[j]; dr[t][h * qHead + d] += s; }
      }
    }
    for (let t = 0; t < n; t++) {
      const g = dr[t];
      if (L.ropeFreq) { rotate(g, qDim + lora, t, L.ropeFreq, true); for (let h = 0; h < H; h++) rotate(g, h * qHead + nope, t, L.ropeFreq, true); }
      rmsBack(C.latRaw[t], L.kvANorm, C.latInv[t], dlat[t], g, 0, qDim, lora);
      const da = new Float32Array(D);
      mvT(L.inProj, rowLen, D, g, da);
      rmsBack(C.x0[t], L.inNorm, C.inv1[t], da, dx0[t]);
    }
    return dx0;
  }
}
