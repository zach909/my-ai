/**
 * Connection operations (models && skills/core/connection-ops): every op on
 * the owner's lists resolves, none can emit NaN/Infinity, spot values are
 * right, and the mesh only changes behaviour when the flag is on.
 */
import { describe, it, expect } from 'vitest';
import * as ops from '../../models && skills/core/connection-ops/index';
import { scalar as S, numtheory as N, algebra as A, calculus as K, transforms as T, foundations as F, EDGE_OPS, COMBINE_OPS, compileEdgeOp, compileCombine, CATALOG, BOUND, connectionOpsFlagFromEnv } from '../../models && skills/core/connection-ops/index';
import { NeuronMesh } from '../../models && skills/core/onebrain';
import { C } from '../../models && skills/core/connection-ops/safe';

const close = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol * Math.max(1, Math.abs(b)));
const libs: Record<string, Record<string, unknown>> = { scalar: S, numtheory: N, algebra: A, calculus: K, transforms: T, foundations: F };

describe('catalog', () => {
  it('every ref on both lists resolves to a real op or function', () => {
    const missing: string[] = [];
    for (const row of CATALOG) for (const ref of row.refs) {
      const [kind, name] = ref.split(':');
      if (kind === 'edge' && !EDGE_OPS.has(name)) missing.push(ref);
      else if (kind === 'combine' && !COMBINE_OPS.has(name)) missing.push(ref);
      else if (kind === 'lib') { const [file, fn] = name.split('.'); if (!(libs[file] && fn in libs[file])) missing.push(ref); }
      else if (!['edge', 'combine', 'lib'].includes(kind)) missing.push(ref);
    }
    expect(missing).toEqual([]);
  });
  it('covers all 8 sections of list 1 and 13 of list 2', () => {
    const where = new Set(CATALOG.map((r) => r.where));
    for (let i = 1; i <= 8; i++) expect(where.has(`1.${i}`)).toBe(true);
    for (let i = 1; i <= 13; i++) expect(where.has(`2.${i}`)).toBe(true);
  });
  it('has a few hundred connection ops', () => {
    expect(EDGE_OPS.size).toBeGreaterThan(250);
    expect(COMBINE_OPS.size).toBeGreaterThan(25);
  });
});

describe('no op can emit NaN or Infinity', () => {
  const inputs = [0, -0, 1, -1, 0.5, -0.5, 2, 3, 7, 1e-300, -1e-300, 1e6, -1e6, 1e12, -1e12, 1e300, -1e300, Infinity, -Infinity, NaN, Math.PI];
  const weights = [0, 1, -1, 2, 3, 0.5, 1e6, -1e9, NaN, Infinity];
  it('every edge op, over extreme x and w', () => {
    const bad: string[] = [];
    for (const name of EDGE_OPS.keys()) {
      const c = compileEdgeOp({ op: name, coeffs: [1, -2, 3] });
      const past = (lag: number) => [0, 1e300, NaN, -Infinity, 5][lag % 5];
      for (const x of inputs) for (const w of weights) {
        const v = c.fn(x, w, past);
        if (!Number.isFinite(v) || Math.abs(v) > BOUND) { bad.push(`${name}(${x}, ${w}) = ${v}`); break; }
      }
    }
    expect(bad).toEqual([]);
  });
  it('every combine op, including empty and extreme vectors', () => {
    const bad: string[] = [];
    const vecs = [[], [0], [1, 2, 3], [-1e300, 1e300, NaN], [Infinity, -Infinity], [0.1, 0.2, 0.3, 0.4, 0.5]];
    for (const name of COMBINE_OPS.keys()) {
      const c = compileCombine({ op: name });
      for (const v of vecs) { const r = c.fn(v); if (!Number.isFinite(r)) bad.push(`${name}(${v}) = ${r}`); }
    }
    expect(bad).toEqual([]);
  });
  it('fast-growing functions stop at the bound instead of hanging', () => {
    const t0 = Date.now();
    expect(S.tetration(10, 100)).toBe(BOUND);
    expect(S.hyper(7, 3, 3)).toBe(BOUND);
    expect(S.ackermann(5, 5)).toBeGreaterThanOrEqual(BOUND - 3);
    expect(S.conwayChain([3, 3, 3, 3])).toBe(BOUND);
    expect(S.beaf([3, 3, 3, 3])).toBe(BOUND);
    expect(S.fastGrowing(-1, 10)).toBe(BOUND);
    expect(S.sudan(2, 5, 5)).toBe(BOUND);
    expect(N.factorial(1000)).toBe(BOUND);
    expect(N.exponentialFactorial(6)).toBe(BOUND);
    expect(Date.now() - t0).toBeLessThan(5000);
  });
  it('unknown op names are refused', () => {
    expect(() => compileEdgeOp({ op: 'nope' })).toThrow();
    expect(() => compileCombine({ op: 'nope' })).toThrow();
  });
});

describe('list 1 values', () => {
  it('arithmetic & means', () => {
    expect(S.floorDiv(-7, 2)).toBe(-4); expect(S.quot(-7, 2)).toBe(-3); expect(S.ceilDiv(7, 2)).toBe(4);
    expect(S.euclidDiv(-7, 2)).toBe(-4); expect(S.euclidDiv(-7, -2)).toBe(4);
    expect(S.mod(-7, 3)).toBe(2); expect(S.rem(-7, 3)).toBe(-1); expect(S.euclidMod(-7, -3)).toBe(2);
    close(S.geometricMean([2, 8]), 4); close(S.harmonicMean([1, 4]), 1.6); close(S.quadraticMean([3, 4]), Math.sqrt(12.5));
    close(S.lehmerMean([2, 8], 1), 5); close(S.contraharmonicMean([1, 3]), 2.5);
    close(S.stolarskyMean(2, 8, 2), 5); close(S.logarithmicMean(1, Math.E), Math.E - 1);
    close(S.agm(1, Math.SQRT2), 1.19814023473559220744, 1e-12);
    close(S.mediant(1, 2, 1, 3), 0.4); close(S.fourthProportional(2, 4, 3), 6);
  });
  it('hyperoperations', () => {
    expect(S.hyper(4, 2, 3)).toBe(16); expect(S.tetration(2, 3)).toBe(16); expect(S.pentation(2, 3)).toBe(65536);
    expect(S.upArrow(3, 2, 2)).toBe(27); expect(S.conwayChain([2, 2, 2])).toBe(4); expect(S.conwayChain([3, 2, 2])).toBe(27);
    expect(S.beaf([3, 3, 2])).toBe(BOUND); expect(S.beaf([2, 3, 3])).toBe(65536); expect(S.hyper(4, 3, 3)).toBe(BOUND); expect(S.beaf([2, 2, 2, 2])).toBe(4);
    expect(S.ackermann(2, 3)).toBe(9); expect(S.ackermann(3, 3)).toBe(61); expect(S.ackermann(4, 1)).toBe(65533);
    expect(S.sudan(1, 1, 1)).toBe(3); expect(S.fastGrowing(1, 3)).toBe(6); expect(S.fastGrowing(2, 3)).toBe(24);
    close(S.superRoot(16, 3), 2, 1e-9); expect(S.superLog(16, 2)).toBe(3); expect(S.iteratedLog(65536, 2)).toBe(4);
  });
  it('rounding and activations', () => {
    expect(S.roundHalfEven(2.5)).toBe(2); expect(S.roundHalfOdd(2.5)).toBe(3); expect(S.roundHalfDown(2.5)).toBe(2);
    expect(S.roundHalfAwayFromZero(-2.5)).toBe(-3); expect(S.roundHalfTowardZero(-2.5)).toBe(-2); expect(S.roundTo(0.37, 'half-even', 0.25)).toBe(0.25);
    close(S.erf(1), 0.8427007929497149, 1e-9); close(S.gelu(1), 0.8413447460685429, 1e-9);
    close(S.logSumExp([1000, 1000]), 1000 + Math.LN2);
  });
  it('number theory & combinatorics', () => {
    expect(N.factorial(5)).toBe(120); close(N.gamma(0.5), Math.sqrt(Math.PI), 1e-12);
    expect(N.subfactorial(4)).toBe(9); expect(N.primorial(10)).toBe(210); expect(N.compositorial(6)).toBe(24);
    expect(N.doubleFactorial(7)).toBe(105); expect(N.hyperfactorial(3)).toBe(108); expect(N.superfactorial(4)).toBe(288);
    expect(N.stirling1(4, 2)).toBe(11); expect(N.stirling2(5, 2)).toBe(15); expect(N.lah(3, 2)).toBe(6);
    expect(N.bell(5)).toBe(52); expect(N.catalan(5)).toBe(42); expect(N.eulerian(4, 1)).toBe(11); expect(N.narayana(4, 2)).toBe(6);
    expect(N.motzkin(5)).toBe(21); expect(N.schroeder(3)).toBe(22); expect(N.delannoy(3, 3)).toBe(63);
    expect(N.partitions(10)).toBe(42); expect(N.distinctPartitions(10)).toBe(10);
    expect(N.bhargavaFactorial(3, [0, 1, 2, 3, 4, 5])).toBe(6); expect(N.multinomial([2, 1, 1])).toBe(12);
    expect(N.totient(36)).toBe(12); expect(N.carmichael(8)).toBe(2); expect(N.mobius(30)).toBe(-1); expect(N.mertens(10)).toBe(-1);
    expect(N.divisorSigma(12)).toBe(28); expect(N.divisorCount(12)).toBe(6); expect(N.aliquotSum(28)).toBe(28);
    expect(N.primePi(100)).toBe(25); expect(N.radical(72)).toBe(6); close(N.vonMangoldt(8), Math.LN2);
    expect(N.legendre(2, 7)).toBe(1); expect(N.legendre(3, 7)).toBe(-1); expect(N.jacobi(2, 15)).toBe(1); expect(N.kronecker(2, 3)).toBe(-1);
    expect(N.modSqrt(10, 13)).toBe(6); expect(N.crt([2, 3], [3, 5])).toEqual([8, 15]); expect(N.modInverse(3, 11)).toBe(4);
    expect(N.modPow(4, 13, 497)).toBe(445); expect(N.extendedGcd(240, 46)).toEqual([2, -9, 47]);
    expect(N.hilbertSymbol(-1, -1, 0)).toBe(-1); expect(N.hilbertSymbol(-1, -1, 2)).toBe(-1); expect(N.hilbertSymbol(-1, -1, 3)).toBe(1);
    expect(N.digitalRoot(493193)).toBe(2); expect(N.multiplicativePersistence(277777788888899)).toBe(11);
    expect(N.padicValuation(48, 2)).toBe(4); close(N.padicAbs(48, 2), 1 / 16);
  });
  it('trig', () => {
    close(S.sl(S.LEMNISCATE_W / 2), 1, 1e-8); close(S.cl(0), 1, 1e-8); close(S.gdInv(S.gd(0.7)), 0.7, 1e-12);
    close(S.haversin(Math.PI), 1); close(S.crd(Math.PI), 2);
  });
  it('algebra', () => {
    const [q, r] = A.polyDivmod([-1, 0, 1], [-1, 1]); expect(q).toEqual([1, 1]); expect(r).toEqual([0]);
    expect(A.polyGcd([-1, 0, 1], [1, 2, 1]).map((c) => +c.toFixed(9))).toEqual([1, 1]);
    close(A.discriminant([2, -3, 1]), 1); expect(A.resultant([-1, 1], [-2, 1])).toBe(-1);
    close(Math.abs(A.determinant(A.bezoutian([2, -3, 1], [-3, 1]))), Math.abs(A.resultant([2, -3, 1], [-3, 1])));
    close(A.subresultants([2, -3, 1], [1, 0, 1])[0], A.resultant([2, -3, 1], [1, 0, 1]));
    expect(A.sturmCount([-2, 0, 1], -2, 2)).toBe(2); close(A.mahlerMeasure([-2, 0, 1]), 2, 1e-9);
    close(A.lagrange([0, 1, 2], [1, 3, 7], 3), 13); close(A.newtonInterpolate([0, 1, 2], [1, 3, 7], 3), 13);
    close(A.barycentricInterpolate([0, 1, 2], [1, 3, 7], 3), 13); close(A.hermiteInterpolate([0, 1], [0, 1], [0, 2], 0.5), 0.25);
    expect(A.estrin([1, 2, 3, 4], 2)).toBe(A.horner([1, 2, 3, 4], 2));
    const [g, s, t] = A.polyExtendedGcd([-1, 0, 1], [1, 1]);
    const lhs = A.polyAdd(A.polyMul(s, [-1, 0, 1]), A.polyMul(t, [1, 1])); expect(lhs.map((c) => +c.toFixed(9))).toEqual(g.map((c) => +c.toFixed(9)));
    expect(A.hopfComultiply([0, 0, 1])).toEqual([[0, 0, 1], [0, 2, 0], [1, 0, 0]]);
    const ghost = (p: number, a: [number, number]) => [a[0], a[0] ** p + p * a[1]];
    const sum = A.wittAdd(3, [2, 5], [4, 1]); expect(ghost(3, sum)).toEqual([ghost(3, [2, 5])[0] + ghost(3, [4, 1])[0], ghost(3, [2, 5])[1] + ghost(3, [4, 1])[1]]);
    expect(A.fieldNorm(2, [3, 2])).toBe(1); expect(A.freeProduct([1, 2], [-2, 3])).toEqual([1, 3]);
    const pf = A.partialFractions([1], [2, -3, 1]); close(pf.terms.reduce((s2, tt) => s2 + tt.coeff.re / (3 - tt.root.re), 0), 1 / 2);
  });
  it('calculus', () => {
    close(K.derivative(Math.sin, 0), 1, 1e-9); close(K.nthDerivative(Math.exp, 0, 3), 1, 1e-3);
    close(K.integrate((x) => x * x, 0, 1), 1 / 3, 1e-9); close(K.improperIntegral((x) => Math.exp(-x * x)), Math.sqrt(Math.PI), 1e-5);
    close(K.cauchyPrincipalValue(() => 1, -1, 2, 0), Math.LN2, 1e-9);
    const res = K.residue((z) => C.div(C.of(1), z), C.of(0)); close(res.re, 1, 1e-6); close(res.im, 0, 1e-6);
    close(K.riemannLiouvilleIntegral(() => 1, 0, 2, 1), 2, 1e-6);
    close(K.caputoDerivative((t) => t, 0, 1, 0.5), 1 / N.gamma(1.5), 1e-3);
    close(K.qIntegral((x) => x, 1, 0.5), 1 / 1.5, 1e-9); close(K.legendreTransform((x) => x * x / 2, 3), 4.5, 1e-6);
    close(K.itoIntegral([0, 1, 2], [0, 1, 2]), 1); close(K.stratonovichIntegral([0, 1, 2], [0, 1, 2]), 2);
    const a = [1, 2, 3], h = [1, -1, 0.5]; K.deconvolve(K.convolve(a, h), h).forEach((v, i) => close(v, a[i], 1e-6));
    const m = K.continueAlongPath((z) => { const r = C.sqrt(z); return [r, C.scale(r, -1)]; }, (t) => C.expi(2 * Math.PI * t), 0);
    close(m.value.re, -1, 1e-6);
    close(K.lebesgueIntegral((x) => x, 0, 1), 0.5, 1e-3); close(K.productIntegral(() => Math.E, 0, 2), Math.E ** 2, 1e-9);
  });
  it('transforms', () => {
    for (const n of [8, 12]) {
      const x = Array.from({ length: n }, (_, i) => C.of(Math.sin(i * 1.3) + i % 3, Math.cos(i)));
      const a = T.fft(x), b = T.dft(x); a.forEach((v, i) => { close(v.re, b[i].re, 1e-9); close(v.im, b[i].im, 1e-9); });
      T.ifft(a).forEach((v, i) => { close(v.re, x[i].re, 1e-9); close(v.im, x[i].im, 1e-9); });
    }
    expect(T.ntt(T.ntt([1, 2, 3, 4, 0, 0, 0, 0]), true)).toEqual([1, 2, 3, 4, 0, 0, 0, 0]);
    const x = [1, -2, 3.5, 0.25, 4, -1];
    const scaled = (v: number[], s: number) => v.map((u) => u * s);
    T.dct(T.dct(x, 2), 3).forEach((v, i) => close(v, x[i] * x.length / 2, 1e-9));
    T.dct(T.dct(x, 1), 1).forEach((v, i) => close(v, x[i] * (x.length - 1) / 2, 1e-9));
    T.dct(T.dct(x, 4), 4).forEach((v, i) => close(v, x[i] * x.length / 2, 1e-9));
    T.dst(T.dst(x, 1), 1).forEach((v, i) => close(v, x[i] * (x.length + 1) / 2, 1e-9));
    T.dst(T.dst(x, 2), 3).forEach((v, i) => close(v, x[i] * x.length / 2, 1e-9));
    T.dht(T.dht(x)).forEach((v, i) => close(v, x[i] * x.length, 1e-9));
    T.wht(T.wht([1, 2, 3, 4])).forEach((v, i) => close(v, [1, 2, 3, 4][i] * 4));
    for (let type = 1; type <= 8; type++) {
      const M = x.map((_, k) => T.dct(x.map((_, n) => (n === k ? 1 : 0)), type));
      const D = x.map((_, k) => T.dst(x.map((_, n) => (n === k ? 1 : 0)), type));
      expect(Math.abs(A.determinant(M))).toBeGreaterThan(1e-9);
      expect(Math.abs(A.determinant(D))).toBeGreaterThan(1e-9);
    }
    void scaled;
    close(T.laplaceTransform((t) => Math.exp(-t), 1), 0.5, 1e-4); close(T.inverseLaplace((s) => 1 / (s + 1), 1), Math.exp(-1), 1e-4);
    T.frft([1, 2, 3], 0).forEach((v, i) => close(v.re, [1, 2, 3][i]));
    close(T.fourierTransform((t) => Math.exp(-Math.PI * t * t), 0.5).re, Math.exp(-Math.PI * 0.25), 1e-6);
  });
});

describe('list 2 values', () => {
  it('logic, sets, lambda', () => {
    expect(F.and(1, 0)).toBe(0); expect(F.implies(1, 0)).toBe(0); expect(F.implies(0, 1)).toBe(1);
    expect(F.entails(2, [(v) => v[0], (v) => !v[0] || v[1]], (v) => v[1])).toBe(true);
    expect(F.derives(['p'], [[['p'], 'q'], [['q'], 'r']], 'r')).toBe(true);
    expect(F.powerSet([1, 2, 3]).length).toBe(8); expect(F.difference([1, 2, 3], [2])).toEqual([1, 3]);
    const SUCC = F.lam(F.lam(F.lam(F.app(F.variable(1), F.app(F.app(F.variable(2), F.variable(1)), F.variable(0))))));
    expect(F.unchurch(F.app(SUCC, F.church(2)))).toBe(3);
    expect(F.muOperator((n) => n * n - 49)).toBe(7);
    expect(F.ordinalSup(Array.from({ length: 64 }, (_, i) => [0, i] as [number, number]))).toEqual([1, 0]);
  });
  it('relations, linear algebra, geometry', () => {
    const R = [[false, true, false], [false, false, true], [false, false, false]];
    expect(F.transitiveClosure(R)[0][2]).toBe(true);
    expect(F.kernel([[1, 1], [2, 2]])).toEqual([[-1, 1]]);
    expect(F.project([1, 2, 3], [[1, 0, 0], [0, 1, 0]])).toEqual([1, 2, 0]);
    expect(F.convexHull([[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0.5]])).toHaveLength(4);
    F.rotate3d([1, 0, 0], [0, 0, 1], Math.PI / 2).forEach((v, i) => close(v, [0, 1, 0][i], 1e-12));
    expect(F.associator((a, b) => a - b, 1, 2, 3)).toBe(-6); expect(F.associator((a, b) => a + b, 1, 2, 3)).toBe(0);
    expect(F.boundary([[false, false, false], [false, true, false], [false, false, false]])[0][0]).toBe(true);
  });
  it('measure, graphs, categories', () => {
    expect(F.entropy([1, 1, 1, 1])).toBe(2); expect(F.outerMeasure([[0, 2], [1, 3], [5, 6]])).toBe(4);
    expect(F.sigmaAlgebra(3, [[0]]).length).toBe(4); expect(F.marginalize([[0.1, 0.2], [0.3, 0.4]])).toEqual([0.30000000000000004, 0.7]);
    const g = { n: 3, edges: [[0, 1], [1, 2]] as [number, number][] };
    expect(F.contractEdge(g, [0, 1])).toEqual({ n: 2, edges: [[0, 1]] });
    expect(F.cartesianGraphProduct(g, g).edges.length).toBe(12);
    const f = F.morphism(3, 2, [0, 1, 1]); expect(F.composeMorphisms(F.idMorphism(2), f).map).toEqual([0, 1, 1]);
    expect(F.equalizer(F.morphism(3, 2, [0, 1, 1]), F.morphism(3, 2, [0, 0, 1])).map).toEqual([0, 2]);
    expect(F.homSet(2, 2).length).toBe(4);
  });
});

describe('NeuronMesh with connection ops', () => {
  const run = (m: NeuronMesh) => [...m.propagate(new Map([[0, 1], [1, -0.5]])).finalStates.values()];
  it('is off by default and NEUROCLAW_CONNECTION_OPS turns it on', () => {
    expect(connectionOpsFlagFromEnv({})).toBe(false);
    expect(connectionOpsFlagFromEnv({ NEUROCLAW_CONNECTION_OPS: 'on' })).toBe(true);
    expect(new NeuronMesh({ nodeCount: 3, seed: 1, connectionOps: false }).connectionOpsEnabled()).toBe(false);
  });
  it('flag off: ops are stored but propagation is unchanged', () => {
    const plain = new NeuronMesh({ nodeCount: 6, seed: 7, connectionOps: false });
    const withOps = new NeuronMesh({ nodeCount: 6, seed: 7, connectionOps: false });
    withOps.setConnectionOp(2, 0, { op: 'tetration' }); withOps.setNodeCombine(3, { op: 'max' });
    expect(run(withOps)).toEqual(run(plain));
  });
  it('flag on with only mul/sum is bit-identical to the classic mesh', () => {
    const plain = new NeuronMesh({ nodeCount: 6, seed: 7, connectionOps: false });
    const on = new NeuronMesh({ nodeCount: 6, seed: 7, connectionOps: true });
    on.setConnectionOp(2, 0, { op: 'mul' });
    expect(run(on)).toEqual(run(plain));
  });
  it('flag on: an op changes what the neuron computes', () => {
    const plain = new NeuronMesh({ nodeCount: 6, seed: 7, connectionOps: true, activationFn: 'tanh' });
    const on = new NeuronMesh({ nodeCount: 6, seed: 7, connectionOps: true, activationFn: 'tanh' });
    for (let i = 2; i < 6; i++) on.setConnectionOp(i, 0, { op: 'add' });
    expect(run(on)).not.toEqual(run(plain));
  });
  it('the ops path matches the classic path (to float rounding) when every op is plain weight * x', () => {
    const a = new NeuronMesh({ nodeCount: 8, seed: 3, connectionOps: true, activationFn: 'tanh' });
    const b = new NeuronMesh({ nodeCount: 8, seed: 3, connectionOps: true, activationFn: 'tanh' });
    // 'unary_plus' is w * (+x): same numbers as mul, but forces the ops loop.
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) if (i !== j) b.setConnectionOp(i, j, { op: 'unary_plus' });
    const ra = run(a), rb = run(b); ra.forEach((v, i) => close(v, rb[i], 1e-4));
  });
  it('stays finite with explosive ops on every edge and odd combine rules', () => {
    const m = new NeuronMesh({ nodeCount: 8, seed: 5, connectionOps: true, activationFn: 'relu' });
    const names = ['tetration', 'exp', 'factorial', 'ackermann', 'hyper', 'div', 'pow', 'diff2', 'integral', 'frac_derivative', 'fir'];
    let k = 0;
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) if (i !== j) m.setConnectionOp(i, j, { op: names[k++ % names.length], coeffs: [1, 2, 3] });
    m.setNodeCombine(0, { op: 'product' }); m.setNodeCombine(1, { op: 'lse' }); m.setNodeCombine(2, { op: 'dft_mag', p: 1 });
    for (let r = 0; r < 3; r++) for (const v of m.propagate(new Map([[0, 50], [1, -3]])).finalStates.values()) expect(Number.isFinite(v)).toBe(true);
  }, 30_000); // the explosive ops take 2-5 s on a CI runner, right at vitest's 5 s default
  it('works with skill gating and vale', () => {
    const m = new NeuronMesh({ nodeCount: 4, seed: 2, connectionOps: true });
    const id = m.addNode(0, 'skillA');
    m.setConnectionOp(id, 0, { op: 'max' });
    const frozen = m.getNode(id)!.activation;
    const r = m.propagate(new Map([[0, 1]]), new Map([[1, 0.5]]), new Set(['other']));
    expect(r.finalStates.get(id)).toBe(frozen);
  });
  it('updateConnection takes effect on a dense mesh without a cache rebuild', () => {
    const m = new NeuronMesh({ nodeCount: 5, seed: 9, connectionOps: false, activationFn: 'tanh' });
    const input = () => new Map([[0, 1], [1, 0.5], [2, 0], [3, 0], [4, 0]]);
    const before = m.propagate(input()).finalStates.get(2);
    m.updateConnection(2, 0, 3);
    const after = m.propagate(input()).finalStates.get(2);
    const fresh = new NeuronMesh({ nodeCount: 5, seed: 9, connectionOps: false, activationFn: 'tanh' });
    fresh.updateConnection(2, 0, 3); fresh.setConnectionOpsEnabled(false);
    (fresh as any).cacheValid = false;
    expect(after).not.toBe(before);
    expect(after).toBe(fresh.propagate(input()).finalStates.get(2));
  });
  it('export / import round-trips and removeNode cleans up', () => {
    const m = new NeuronMesh({ nodeCount: 4, seed: 2, connectionOps: true });
    m.setConnectionOp(1, 0, { op: 'mod_pow', p: 11 }); m.setNodeCombine(2, { op: 'median' });
    const saved = m.exportConnectionOps();
    const n = new NeuronMesh({ nodeCount: 4, seed: 2, connectionOps: true }); n.importConnectionOps(saved);
    expect(n.getConnectionOp(1, 0)).toEqual({ op: 'mod_pow', p: 11 }); expect(n.getNodeCombine(2)).toEqual({ op: 'median' });
    n.removeNode(0); expect(n.exportConnectionOps().edges).toEqual([]);
    expect(() => m.setConnectionOp(1, 0, { op: 'bogus' })).toThrow();
  });
  it('chooseConnectionOp keeps the best candidate and rolls back otherwise', () => {
    const m = new NeuronMesh({ nodeCount: 3, seed: 4, connectionOps: true, activationFn: 'tanh' });
    const target = 0.3;
    const loss = (mesh: NeuronMesh) => Math.abs((mesh.propagate(new Map([[0, 0.8]])).finalStates.get(2) ?? 0) - target);
    const before = loss(m);
    const r = m.chooseConnectionOp(2, 0, [{ op: 'add' }, { op: 'sin' }, { op: 'square' }, { op: 'neg' }], loss);
    expect(r.loss).toBeLessThanOrEqual(before);
    expect(m.getConnectionOp(2, 0)).toEqual(r.spec);
  });
});
void ops;
