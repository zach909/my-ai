/**
 * What a single mesh connection computes.
 *
 * Today every connection from neuron j into neuron i contributes
 * weight * activation_j, and neuron i adds them up. With connection operations
 * on, each connection can instead apply any operation below, and each neuron
 * can combine its incoming contributions with something other than a sum.
 *
 *  - x is the source neuron's activation, w the connection's weight (still the
 *    learnable number), p and q optional per-connection parameters.
 *  - "unary" operations give w * g(x): the weight stays a gain.
 *  - "binary" operations give f(x, w): the weight is the second operand.
 *  - "ternary" operations give f(x, w, p).
 *  - "temporal" operations also read the source's recent activations (a short
 *    window kept per neuron while ops are on), e.g. derivatives, integrals,
 *    filters.
 *  - "higher" operations take another operation spec in `of` (function
 *    composition, inverse, derivative, integral, fixed point, ...).
 *
 * Every result passes through fin(), so no connection can emit NaN/Infinity.
 */
import { fin, toInt, BOUND } from './safe.js';
import * as S from './scalar.js';
import * as N from './numtheory.js';
import * as A from './algebra.js';
import * as K from './calculus.js';
import * as T from './transforms.js';
import * as F from './foundations.js';
import { C } from './safe.js';

export interface EdgeOpSpec {
  /** Operation name from EDGE_OPS (or COMBINE_OPS for a neuron's combine rule). */
  op: string;
  p?: number;
  q?: number;
  /** Weight used by an inner spec inside a higher-order op (outer w is the gain). Default 1. */
  w?: number;
  /** Inner operation(s) for higher-order ops. */
  of?: EdgeOpSpec | EdgeOpSpec[];
  /** Coefficients for 'poly' (lowest degree first) and 'fir' (kernel, lag 0 first). */
  coeffs?: number[];
}

export type EdgeKind = 'unary' | 'binary' | 'ternary' | 'temporal' | 'higher';
/** Reads the source's activation `lag` settle steps ago (lag >= 1); 0 if not yet seen. */
export type Past = (lag: number) => number;
type Impl = (x: number, w: number, p: number, q: number, past: Past, spec: EdgeOpSpec) => number;
export interface EdgeOpDef { name: string; kind: EdgeKind; section: string; about: string; p?: number; q?: number; impl: Impl; }

/** How many past activations each neuron keeps for temporal ops. */
export const HISTORY = 16;

const defs: EdgeOpDef[] = [];
const u = (name: string, section: string, about: string, g: (x: number, p: number) => number, p?: number) =>
  defs.push({ name, kind: 'unary', section, about, p, impl: (x, w, pp) => w * g(x, pp) });
const b = (name: string, section: string, about: string, f: (x: number, w: number, p: number) => number, p?: number) =>
  defs.push({ name, kind: 'binary', section, about, p, impl: (x, w, pp) => f(x, w, pp) });
const t3 = (name: string, section: string, about: string, f: (x: number, w: number, p: number, q: number) => number, p?: number, q?: number) =>
  defs.push({ name, kind: 'ternary', section, about, p, q, impl: (x, w, pp, qq) => f(x, w, pp, qq) });
const tm = (name: string, section: string, about: string, f: (x: number, w: number, p: number, past: Past, spec: EdgeOpSpec) => number, p?: number) =>
  defs.push({ name, kind: 'temporal', section, about, p, impl: (x, w, pp, _q, past, spec) => f(x, w, pp, past, spec) });

// ---- list 1, section 1: arithmetic & means ----
const s1 = '1.1 arithmetic & means';
b('add', s1, 'x + w', (x, w) => x + w);
b('sub', s1, 'x - w', (x, w) => x - w);
b('rsub', s1, 'w - x', (x, w) => w - x);
b('mul', s1, 'x * w (the classic connection)', (x, w) => x * w);
b('div', s1, 'x / w', S.div);
b('rdiv', s1, 'w / x', (x, w) => S.div(w, x));
b('floor_div', s1, 'floor(x / w)', S.floorDiv);
b('quot', s1, 'trunc(x / w)', S.quot);
b('ceil_div', s1, 'ceil(x / w)', S.ceilDiv);
b('euclid_div', s1, 'Euclidean quotient of x by w', S.euclidDiv);
b('mod', s1, 'x mod w (floored, sign of w)', S.mod);
b('rem', s1, 'x rem w (truncated, sign of x)', S.rem);
b('euclid_mod', s1, 'x mod |w|, always >= 0', S.euclidMod);
u('unary_plus', s1, 'w * (+x)', S.unaryPlus);
u('neg', s1, 'w * (-x)', S.negate);
u('recip', s1, 'w / x', S.reciprocal);
u('percent', s1, 'w * x / 100', S.percent);
u('permille', s1, 'w * x / 1000', S.permille);
u('basis_point', s1, 'w * x / 10000', S.basisPoint);
b('ratio', s1, 'x : w as x / w', S.ratio);
t3('proportion', s1, 'fourth proportional: x : w :: p : ?', (x, w, p) => S.fourthProportional(x, w, p), 1);
t3('mediant', s1, 'mediant of x/1 and w/p: (x + w) / (1 + p)', (x, w, p) => S.mediant(x, 1, w, p), 1);
b('mean_arith', s1, 'arithmetic mean of x and w', (x, w) => (x + w) / 2);
b('mean_geo', s1, 'geometric mean of x and w', (x, w) => S.geometricMean([x, w]));
b('mean_harm', s1, 'harmonic mean', (x, w) => S.harmonicMean([x, w]));
b('mean_rms', s1, 'quadratic mean (RMS)', (x, w) => S.quadraticMean([x, w]));
b('mean_cubic', s1, 'cubic mean', (x, w) => S.cubicMean([x, w]));
t3('mean_weighted', s1, 'weighted mean p x + (1 - p) w', (x, w, p) => S.weightedMean([x, w], [p, 1 - p]), 0.5);
t3('mean_power', s1, 'Hoelder power mean M_p(x, w)', (x, w, p) => S.powerMean([x, w], p), 2);
t3('mean_lehmer', s1, 'Lehmer mean L_p', (x, w, p) => S.lehmerMean([x, w], p), 2);
b('mean_heronian', s1, 'Heronian mean', S.heronianMean);
t3('mean_heinz', s1, 'Heinz mean with t = p', (x, w, p) => S.heinzMean(x, w, p), 0.25);
b('mean_contraharmonic', s1, 'contraharmonic mean', (x, w) => S.contraharmonicMean([x, w]));
b('mean_log', s1, 'logarithmic mean', S.logarithmicMean);
b('mean_identric', s1, 'identric mean', S.identricMean);
t3('mean_stolarsky', s1, 'Stolarsky mean S_p', (x, w, p) => S.stolarskyMean(x, w, p), 2);
b('agm', s1, 'arithmetic-geometric mean', S.agm);
b('ghm', s1, 'geometric-harmonic mean', S.ghm);

// ---- section 2: powers, roots, hyperoperations ----
const s2 = '1.2 exponential, root & hyperoperations';
u('succ', s2, 'w * (x + 1)', S.successor);
u('pred', s2, 'w * (x - 1)', S.predecessor);
b('pow', s2, 'x ^ w', S.power);
b('rpow', s2, 'w ^ x', (x, w) => S.power(w, x));
u('square', s2, 'w x^2', S.square);
u('cube', s2, 'w x^3', S.cube);
u('fourth_power', s2, 'w x^4', S.fourthPower);
u('sqrt', s2, 'w sqrt(x)', S.sqrt);
u('cbrt', s2, 'w cbrt(x)', S.cbrt);
u('fourth_root', s2, 'w x^(1/4)', S.fourthRoot);
b('nth_root', s2, 'w-th root of x', S.nthRoot);
u('exp', s2, 'w e^x', S.exp);
u('expm1', s2, 'w (e^x - 1)', S.expm1);
u('ln', s2, 'w ln x', S.ln);
u('log1p', s2, 'w ln(1 + x)', S.log1p);
u('log10', s2, 'w log10 x', S.log10);
u('log2', s2, 'w log2 x', S.log2);
b('log_base', s2, 'log base w of x', S.logBase);
u('iterated_log', s2, 'w log* x', (x) => S.iteratedLog(x));
b('tetration', s2, 'x ^^ w', S.tetration);
b('super_root', s2, 'w-th super-root of x', S.superRoot);
b('super_log', s2, 'super-log base w of x', S.superLog);
b('pentation', s2, 'x ^^^ w', S.pentation);
b('hexation', s2, 'x ^^^^ w', S.hexation);
b('heptation', s2, 'x ^^^^^ w', S.heptation);
t3('hyper', s2, 'H_p(x, w)', (x, w, p) => S.hyper(p, x, w), 3);
t3('up_arrow', s2, 'x (up-arrow ^p) w', (x, w, p) => S.upArrow(x, p, w), 1);
t3('conway', s2, 'x -> w -> p', (x, w, p) => S.conwayChain([x, w, p]), 1);
t3('beaf', s2, 'BEAF {x, w, p}', (x, w, p) => S.beaf([x, w, p]), 1);
b('fast_growing', s2, 'f_w(x) (w < 0 means omega)', (x, w) => S.fastGrowing(w, x));
b('ackermann', s2, 'A(x, w)', S.ackermann);
t3('sudan', s2, 'Sudan F_p(x, w)', (x, w, p) => S.sudan(p, x, w), 1);

// ---- section 3: comparison, rounding, activations ----
const s3 = '1.3 comparison, rounding & activation';
b('eq', s3, '1 if x = w', S.eq);
b('neq', s3, '1 if x != w', S.neq);
b('lt', s3, '1 if x < w', S.lt);
b('gt', s3, '1 if x > w', S.gt);
b('le', s3, '1 if x <= w', S.le);
b('ge', s3, '1 if x >= w', S.ge);
t3('much_less', s3, '1 if x << w (factor p)', (x, w, p) => S.muchLess(x, w, p), 10);
t3('much_greater', s3, '1 if x >> w (factor p)', (x, w, p) => S.muchGreater(x, w, p), 10);
t3('approx_eq', s3, '1 if x ~= w within relative tol p', (x, w, p) => S.approxEq(x, w, p), 1e-3);
t3('asymptotic_eq', s3, '1 if x / w is within p of 1', (x, w, p) => S.asymptoticEq(x, w, p), 0.01);
t3('same_order', s3, '1 if x and w are within p decades', (x, w, p) => S.sameOrder(x, w, p), 1);
t3('congruent', s3, '1 if x = w (mod p)', (x, w, p) => S.congruent(x, w, p), 2);
t3('not_congruent', s3, '1 if x != w (mod p)', (x, w, p) => S.notCongruent(x, w, p), 2);
b('proportional', s3, 'proportionality constant x / w', S.proportionalConstant);
u('abs', s3, 'w |x|', S.abs);
u('sign', s3, 'w sgn(x)', S.sign);
u('floor', s3, 'w floor(x)', S.floor);
u('ceil', s3, 'w ceil(x)', S.ceil);
u('nint', s3, 'w nint(x) (ties to even)', S.nint);
u('trunc', s3, 'w trunc(x)', S.trunc);
u('frac', s3, 'w frac(x)', S.frac);
for (const mode of ['half-up', 'half-down', 'half-toward-zero', 'half-away-from-zero', 'half-even', 'half-odd', 'stochastic', 'floor', 'ceil', 'toward-zero', 'away-from-zero'] as S.RoundingMode[]) {
  u(`round_${mode.replace(/-/g, '_')}`, s3, `w * round x to a multiple of p (${mode})`, (x, p) => S.roundTo(x, mode, p), 1);
}
b('min', s3, 'min(x, w)', S.min);
b('max', s3, 'max(x, w)', S.max);
t3('clamp', s3, 'clamp x between w and p', (x, w, p) => S.clamp(x, w, p), 1);
u('relu', s3, 'w max(0, x)', S.relu);
u('ramp', s3, 'w R(x)', S.ramp);
u('leaky_relu', s3, 'w LeakyReLU(x), slope p', S.leakyRelu, 0.01);
u('elu', s3, 'w ELU(x), alpha p', S.elu, 1);
u('gelu', s3, 'w GELU(x)', S.gelu);
u('swish', s3, 'w x sigmoid(p x)', S.swish, 1);
u('mish', s3, 'w Mish(x)', S.mish);
u('softplus', s3, 'w softplus(x)', S.softplus);
u('sigmoid', s3, 'w sigmoid(x)', S.sigmoid);
u('hard_sigmoid', s3, 'w hard-sigmoid(x)', S.hardSigmoid);
b('lse', s3, 'log(e^x + e^w)', (x, w) => S.logSumExp([x, w]));
u('erf', s3, 'w erf(x)', S.erf);

// ---- section 4: number theory & combinatorics (integer arguments are rounded) ----
const s4 = '1.4 number theory & combinatorics';
u('factorial', s4, 'w x! (Gamma(x + 1) off the integers)', N.factorial);
u('gamma', s4, 'w Gamma(x)', N.gamma);
u('double_factorial', s4, 'w x!!', N.doubleFactorial);
u('triple_factorial', s4, 'w x!!!', N.tripleFactorial);
b('multifactorial', s4, 'x!^(w)', (x, w) => N.multifactorial(x, w));
u('subfactorial', s4, 'w !x', N.subfactorial);
u('primorial', s4, 'w x#', N.primorial);
u('compositorial', s4, 'w compositorial(x)', N.compositorial);
u('hyperfactorial', s4, 'w H(x)', N.hyperfactorial);
u('superfactorial', s4, 'w sf(x)', N.superfactorial);
u('exponential_factorial', s4, 'w x^(x-1)^...', N.exponentialFactorial);
u('alternating_factorial', s4, 'w af(x)', N.alternatingFactorial);
b('falling_factorial', s4, '(x)_w', N.fallingFactorial);
b('rising_factorial', s4, 'x^(w)', N.risingFactorial);
b('permutations', s4, 'P(x, w)', N.permutations);
u('circular_permutations', s4, 'w (x - 1)!', N.circularPermutations);
b('binomial', s4, 'C(x, w)', N.binomial);
b('multichoose', s4, '((x multichoose w))', N.multichoose);
b('multinomial', s4, 'multinomial (x + w)! / (x! w!)', (x, w) => N.multinomial([x, w]));
b('stirling1', s4, '[x w]', N.stirling1);
b('stirling2', s4, '{x w}', N.stirling2);
b('lah', s4, 'L(x, w)', N.lah);
u('bell', s4, 'w B_x', N.bell);
u('catalan', s4, 'w C_x', N.catalan);
b('eulerian', s4, '<x w>', N.eulerian);
b('narayana', s4, 'N(x, w)', N.narayana);
u('motzkin', s4, 'w M_x', N.motzkin);
u('schroeder', s4, 'w S_x', N.schroeder);
b('delannoy', s4, 'D(x, w)', N.delannoy);
u('partitions', s4, 'w p(x)', N.partitions);
u('distinct_partitions', s4, 'w q(x)', N.distinctPartitions);
b('gcd', s4, 'gcd(x, w)', N.gcd);
b('lcm', s4, 'lcm(x, w)', N.lcm);
b('bezout_x', s4, 'Bezout coefficient s with s x + t w = gcd', (x, w) => N.extendedGcd(x, w)[1]);
b('bezout_y', s4, 'Bezout coefficient t', (x, w) => N.extendedGcd(x, w)[2]);
b('divides', s4, '1 if w | x', (x, w) => N.divides(w, x));
b('not_divides', s4, '1 if w does not divide x', (x, w) => N.notDivides(w, x));
t3('exactly_divides', s4, '1 if p^w || x', (x, w, p) => N.exactlyDivides(p, w, x), 2);
b('coprime', s4, '1 if gcd(x, w) = 1', N.coprime);
t3('mod_add', s4, '(x + w) mod p', N.modAdd, 7);
t3('mod_sub', s4, '(x - w) mod p', N.modSub, 7);
t3('mod_mul', s4, '(x w) mod p', N.modMul, 7);
t3('mod_div', s4, 'x w^-1 mod p', N.modDiv, 7);
t3('mod_pow', s4, 'x^w mod p', N.modPow, 7);
b('mod_inverse', s4, 'x^-1 mod w', N.modInverse);
b('mod_sqrt', s4, 'sqrt(x) mod prime w', N.modSqrt);
t3('crt', s4, 'x mod w and 0 mod p combined (CRT)', (x, w, p) => N.crt([x, 0], [w, p])[0], 1);
u('totient', s4, 'w phi(x)', N.totient);
u('cototient', s4, 'w (x - phi(x))', N.cototient);
u('carmichael', s4, 'w lambda(x)', N.carmichael);
u('dedekind_psi', s4, 'w psi(x)', N.dedekindPsi);
u('mobius', s4, 'w mu(x)', N.mobius);
u('mertens', s4, 'w M(x)', N.mertens);
u('liouville', s4, 'w lambda(x)', N.liouville);
u('divisor_sigma', s4, 'w sigma_p(x)', (x, p) => N.divisorSigma(x, p), 1);
u('divisor_count', s4, 'w tau(x)', N.divisorCount);
u('aliquot', s4, 'w s(x)', N.aliquotSum);
u('omega', s4, 'w omega(x) (distinct primes)', N.omegaDistinct);
u('big_omega', s4, 'w Omega(x) (with multiplicity)', N.omegaTotal);
u('radical', s4, 'w rad(x)', N.radical);
u('prime_pi', s4, 'w pi(x)', N.primePi);
u('riemann_pi', s4, 'w Pi(x)', N.riemannPrimePi);
u('chebyshev_theta', s4, 'w theta(x)', N.chebyshevTheta);
u('chebyshev_psi', s4, 'w psi(x)', N.chebyshevPsi);
u('von_mangoldt', s4, 'w Lambda(x)', N.vonMangoldt);
b('legendre', s4, '(x / w) Legendre', N.legendre);
b('jacobi', s4, '(x / w) Jacobi', N.jacobi);
b('kronecker', s4, '(x / w) Kronecker', N.kronecker);
t3('power_residue', s4, '(x / w)_p power residue', (x, w, p) => N.powerResidueSymbol(x, w, p), 2);
t3('hilbert', s4, '(x, w)_p Hilbert symbol (p = 0 real place)', (x, w, p) => N.hilbertSymbol(x, w, p), 2);
u('digital_root', s4, 'w dr_p(x)', (x, p) => N.digitalRoot(x, p), 10);
u('digit_sum', s4, 'w s_p(x)', (x, p) => N.digitSum(x, p), 10);
u('multiplicative_persistence', s4, 'w persistence_p(x)', (x, p) => N.multiplicativePersistence(x, p), 10);
b('padic_valuation', s4, 'v_w(x)', N.padicValuation);
b('padic_abs', s4, '|x|_w', (x, w) => N.padicAbs(x, w));

// ---- section 5: algebra (numbers-in, numbers-out pieces) ----
const s5 = '1.5 algebra';
defs.push({ name: 'poly', kind: 'unary', section: s5, about: 'w P(x), P from coeffs (Horner)', impl: (x, w, _p, _q, _past, spec) => w * A.horner(spec.coeffs ?? [0, 1], x) });
defs.push({ name: 'poly_estrin', kind: 'unary', section: s5, about: 'w P(x) by Estrin\'s scheme', impl: (x, w, _p, _q, _past, spec) => w * A.estrin(spec.coeffs ?? [0, 1], x) });
b('field_norm', s5, 'norm of x + w sqrt(p) in Q(sqrt p)', (x, w, p) => A.fieldNorm(p, [x, w]));
u('field_trace', s5, 'w Tr(x + . sqrt d) = 2 x w', (x) => A.fieldTrace([x, 0]));
t3('witt_add', s5, 'second Witt component of (x, 0) + (w, 0) for prime p (the carry)', (x, w, p) => A.wittAdd(Math.max(2, toInt(p)), [x, 0], [w, 0])[1], 2);
b('commutator_num', s5, 'x w - w x (0: numbers commute)', (x, w) => x * w - w * x);
b('anticommutator', s5, 'x w + w x', (x, w) => 2 * x * w);
b('conjugate_num', s5, 'w x w^-1', (x, w) => (w === 0 ? 0 : w * x / w));
b('ideal_quotient', s5, '(x) : (w) in Z', A.idealQuotient);

// ---- section 6: trigonometric & hyperbolic ----
const s6 = '1.6 trigonometric & hyperbolic';
const trig: [string, (x: number) => number][] = [
  ['sin', S.sin], ['cos', S.cos], ['tan', S.tan], ['csc', S.csc], ['sec', S.sec], ['cot', S.cot],
  ['asin', S.asin], ['acos', S.acos], ['atan', S.atan], ['acsc', S.acsc], ['asec', S.asec], ['acot', S.acot],
  ['sinc', S.sincUnnormalized], ['sinc_normalized', S.sincNormalized],
  ['versin', S.versin], ['vercosin', S.vercosin], ['coversin', S.coversin], ['covercosin', S.covercosin],
  ['haversin', S.haversin], ['havercosin', S.havercosin], ['hacoversin', S.hacoversin], ['hacovercosin', S.hacovercosin],
  ['exsec', S.exsec], ['excsc', S.excsc], ['crd', S.crd],
  ['sinh', S.sinh], ['cosh', S.cosh], ['tanh', S.tanh], ['csch', S.csch], ['sech', S.sech], ['coth', S.coth],
  ['asinh', S.asinh], ['acosh', S.acosh], ['atanh', S.atanh], ['acsch', S.acsch], ['asech', S.asech], ['acoth', S.acoth],
  ['gd', S.gd], ['gd_inv', S.gdInv], ['sl', S.sl], ['cl', S.cl],
];
for (const [name, g] of trig) u(name, s6, `w ${name}(x)`, g);
b('atan2', s6, 'atan2(x, w)', S.atan2);

// ---- section 7 & foundations: temporal ops over the source's recent activations ----
const s7 = '1.7 calculus (over time)';
const window = (x: number, past: Past, n: number) => { const out = [x]; for (let k = 1; k < n; k++) out.push(past(k)); return out.reverse(); };
tm('diff_backward', s7, 'w (x_t - x_(t-1))', (x, w, _p, past) => w * (x - past(1)));
tm('diff_forward', s7, 'w Delta x at the previous step (x_t - x_(t-1)); a connection cannot read the future', (x, w, _p, past) => w * (x - past(1)));
tm('diff_central', s7, 'w (x_t - x_(t-2)) / 2', (x, w, _p, past) => w * (x - past(2)) / 2);
tm('diff2', s7, 'w (x_t - 2 x_(t-1) + x_(t-2))', (x, w, _p, past) => w * (x - 2 * past(1) + past(2)));
tm('diff_n', s7, 'w * p-th backward difference', (x, w, p, past) => { const n = Math.max(1, Math.min(HISTORY - 1, toInt(p))); let s = 0; for (let k = 0; k <= n; k++) s += (k % 2 ? -1 : 1) * N.binomial(n, k) * (k === 0 ? x : past(k)); return w * s; }, 1);
tm('integral', s7, 'w * trapezoid sum of the last p samples', (x, w, p, past) => { const n = Math.max(2, Math.min(HISTORY, toInt(p))); const v = window(x, past, n); let s = 0; for (let i = 1; i < v.length; i++) s += (v[i] + v[i - 1]) / 2; return w * s; }, HISTORY);
tm('frac_derivative', s7, 'w * Gruenwald-Letnikov derivative of order p over the window (p < 0 integrates)', (x, w, p, past) => w * K.grunwaldLetnikov(window(x, past, HISTORY), p), 0.5);
tm('lim_inf', s7, 'w * lim inf of the window', (x, w, _p, past) => w * S.limInf(window(x, past, HISTORY)));
tm('lim_sup', s7, 'w * lim sup of the window', (x, w, _p, past) => w * S.limSup(window(x, past, HISTORY)));
tm('seq_limit', s7, 'w * Aitken-extrapolated limit of the window', (x, w, _p, past) => w * K.sequenceLimit(window(x, past, 3)));
tm('fir', s7, 'convolution: sum coeffs[k] x_(t-k) (a filter on the connection)', (x, w, _p, past, spec) => { const c = spec.coeffs ?? [w]; let s = 0; for (let k = 0; k < c.length && k < HISTORY; k++) s += c[k] * (k === 0 ? x : past(k)); return s; });
tm('autocorr', s7, 'w x_t x_(t-p)', (x, w, p, past) => w * x * past(Math.max(1, Math.min(HISTORY - 1, toInt(p)))), 1);
tm('ito', s7, 'w * Ito sum of x against itself over the window', (x, w, _p, past) => { const v = window(x, past, HISTORY); return w * K.itoIntegral(v, v); });
tm('stratonovich', s7, 'w * Stratonovich sum of x against itself', (x, w, _p, past) => { const v = window(x, past, HISTORY); return w * K.stratonovichIntegral(v, v); });
tm('dtft_mag', s7, 'w |DTFT of the window at frequency p|', (x, w, p, past) => w * C.abs(T.dtft(window(x, past, HISTORY), p)), Math.PI / 4);
tm('q_diff', s7, 'w (x_t - x_(t-1)) / ((p - 1) x_t) (q-difference on the time series)', (x, w, p, past) => (x === 0 || p === 1 ? 0 : w * (x - past(1)) / ((p - 1) * x)), 0.9);

// ---- list 2: logic, order, geometry, information on numbers ----
const f2 = '2 foundations';
u('not', f2, 'w (1 - x), fuzzy NOT', (x) => F.not(x));
b('and', f2, 'fuzzy AND of x and w (min)', (x, w) => F.and(x, w));
b('and_product', f2, 'fuzzy AND, product t-norm', (x, w) => F.and(x, w, 'product'));
b('or', f2, 'fuzzy OR (max)', (x, w) => F.or(x, w));
b('or_product', f2, 'fuzzy OR, probabilistic sum', (x, w) => F.or(x, w, 'product'));
b('implies', f2, 'x -> w (Lukasiewicz)', F.implies);
b('iff', f2, 'x <-> w', F.iff);
b('xor', f2, 'fuzzy XOR', F.xor);
b('meet', f2, 'x meet w = min', F.meet);
b('join', f2, 'x join w = max', F.join);
b('meet_div', f2, 'meet in the divisibility lattice = gcd', N.gcd);
b('join_div', f2, 'join in the divisibility lattice = lcm', N.lcm);
b('distance', f2, '|x - w|', (x, w) => Math.abs(x - w));
b('reflect', f2, 'reflection of x through w: 2w - x', (x, w) => 2 * w - x);
t3('in_ball', f2, '1 if |x - w| < p', (x, w, p) => (Math.abs(x - w) < p ? 1 : 0), 1);
t3('between', f2, '1 if x lies between w and p', (x, w, p) => (Math.min(w, p) <= x && x <= Math.max(w, p) ? 1 : 0), 1);
u('entropy_term', f2, 'w * (-x log2 x), x clamped to [0, 1]', (x) => { const q = Math.min(1, Math.max(0, x)); return q > 0 ? -q * Math.log2(q) : 0; });
b('cross_entropy', f2, '-x log2 w', (x, w) => -x * Math.log2(Math.max(1e-300, w)));
b('kl_term', f2, 'x log2(x / w)', (x, w) => (x > 0 ? x * Math.log2(x / Math.max(1e-300, w)) : 0));

// ---- higher-order ops (list 1 sections 5 & 7, list 2 sections 3, 4, 10, 13) ----
const H = 'higher-order';
const higher = (name: string, about: string, f: (inner: (y: number) => number, x: number, w: number, p: number, q: number, spec: EdgeOpSpec, inners: ((y: number) => number)[]) => number, p?: number, q?: number) =>
  defs.push({ name, kind: 'higher', section: H, about, p, q, impl: () => 0, ...{ higherImpl: f } } as EdgeOpDef & { higherImpl: typeof f });
higher('compose', 'f(g(...(x))) for the specs in `of`, outermost first; times w', (_f, x, w, _p, _q, _s, inners) => w * A.compose(...inners)(x));
higher('identity', 'w x (identity morphism)', (_f, x, w) => w * x);
higher('inverse', 'w f^-1(x) (numeric, bisection on [-p, p])', (f, x, w, p) => w * A.invert(f, x, -Math.abs(p), Math.abs(p)), 100);
higher('fixed_point', 'w * fixed point of f iterated from x', (f, x, w) => w * A.fixedPoint(f, x, 1e-9, 200));
higher('derivative', "w f'(x)", (f, x, w) => w * K.derivative(f, x));
higher('nth_derivative', 'w f^(p)(x)', (f, x, w, p) => w * K.nthDerivative(f, x, p), 2);
higher('q_derivative', 'w D_p f(x) (Jackson)', (f, x, w, p) => w * K.qDerivative(f, x, p), 0.9);
higher('hahn', 'w Hahn difference of f at x, q = p, omega = q', (f, x, w, p, q) => w * K.hahnDifference(f, x, p, q), 0.9, 0.1);
higher('schwarzian', 'w {f, x}', (f, x, w) => w * K.schwarzian(f, x));
higher('subgradient_mid', 'w * midpoint of the subdifferential of f at x', (f, x, w) => { const [a, c] = K.subgradient(f, x); return w * (a + c) / 2; });
// Connection-sized budgets: a few thousand evaluations per call, not the library's 200k.
higher('integral_of', 'w * integral of f from 0 to x', (f, x, w) => w * K.integrate(f, 0, x, 0, 1e-7, 2000));
higher('q_integral', 'w * Jackson q-integral of f from 0 to x, q = p', (f, x, w, p) => w * K.qIntegral(f, x, p), 0.9);
higher('product_integral', 'w * product integral of f from 0 to x', (f, x, w) => w * K.productIntegral(f, 0, x, 2000));
higher('limit_left', 'w * lim f(y) as y -> x from below', (f, x, w) => w * K.limit(f, x, -1));
higher('limit_right', 'w * lim f(y) as y -> x from above', (f, x, w) => w * K.limit(f, x, 1));
higher('legendre', 'w f*(x) (Fenchel conjugate over [-p, p])', (f, x, w, p) => w * K.legendreTransform(f, x, -Math.abs(p), Math.abs(p), 400), 10);
higher('laplace', 'w * Laplace transform of f at s = x (x > 0)', (f, x, w) => w * T.laplaceTransform(f, x, 400));
higher('fourier_re', 'w * Re of the Fourier transform of f at frequency x over [-p, p]', (f, x, w, p) => w * T.fourierTransform(f, x, Math.abs(p), 400).re, 10);
higher('curry_apply', 'w f(p) - partial application: the inner op with x fixed to p', (f, _x, w, p) => w * f(p), 0);

export const EDGE_OPS: ReadonlyMap<string, EdgeOpDef> = new Map(defs.map((d) => [d.name, d]));
export const edgeOpNames = () => [...EDGE_OPS.keys()];

/** A compiled connection: contribution(x, w, past). */
export interface CompiledEdgeOp { fn: (x: number, w: number, past: Past) => number; temporal: boolean; spec: EdgeOpSpec; }
const NO_PAST: Past = () => 0;

/** Turns a spec into a function, validating names. Throws on an unknown op. */
export function compileEdgeOp(spec: EdgeOpSpec, depth = 0): CompiledEdgeOp {
  if (depth > 8) throw new RangeError('connection op nested too deeply');
  const def = EDGE_OPS.get(spec.op) as (EdgeOpDef & { higherImpl?: any }) | undefined;
  if (!def) throw new RangeError(`unknown connection op "${spec.op}"`);
  const p = spec.p ?? def.p ?? 0, q = spec.q ?? def.q ?? 0;
  if (def.kind === 'higher') {
    const innerSpecs = Array.isArray(spec.of) ? spec.of : spec.of ? [spec.of] : [{ op: 'mul' }];
    const compiled = innerSpecs.map((s) => compileEdgeOp(s, depth + 1));
    if (compiled.some((c) => c.temporal)) throw new RangeError('temporal ops cannot be used inside a higher-order op');
    const inners = compiled.map((c, i) => { const iw = innerSpecs[i].w ?? 1; return (y: number) => c.fn(y, iw, NO_PAST); });
    const impl = def.higherImpl;
    return { spec, temporal: false, fn: (x, w) => { try { return fin(impl(inners[0], x, w, p, q, spec, inners)); } catch { return 0; } } };
  }
  const impl = def.impl;
  // try/catch: a library function that throws (e.g. a range check) must not take the settle loop down.
  return { spec, temporal: def.kind === 'temporal', fn: (x, w, past) => { let r: number; try { r = impl(x, w, p, q, past, spec); } catch { r = 0; } return r !== r ? 0 : r > BOUND ? BOUND : r < -BOUND ? -BOUND : r; } };
}

// ---------------------------------------------------------------------------
// How a neuron combines its incoming contributions (default: sum).
// ---------------------------------------------------------------------------
export interface CombineDef { name: string; about: string; p?: number; impl: (c: number[], p: number) => number; }
const cdefs: CombineDef[] = [];
const cd = (name: string, about: string, impl: (c: number[], p: number) => number, p?: number) => cdefs.push({ name, about, impl, p });
const pow2pad = (c: number[]) => { let n = 1; while (n < c.length) n <<= 1; return [...c, ...new Array(n - c.length).fill(0)]; };
const at = (arr: number[], k: number) => arr[Math.max(0, Math.min(arr.length - 1, toInt(k)))] ?? 0;
cd('sum', 'sum of contributions (the classic neuron)', (c) => c.reduce((a, b) => a + b, 0));
cd('product', 'product of contributions', (c) => A.product(c));
cd('min', 'minimum (infimum)', (c) => S.infimum(c));
cd('max', 'maximum (supremum)', (c) => S.supremum(c));
cd('mean', 'arithmetic mean', S.arithmeticMean);
cd('geo_mean', 'geometric mean', S.geometricMean);
cd('harm_mean', 'harmonic mean', S.harmonicMean);
cd('rms', 'quadratic mean', S.quadraticMean);
cd('cubic_mean', 'cubic mean', S.cubicMean);
cd('power_mean', 'power mean M_p', (c, p) => S.powerMean(c, p), 2);
cd('lehmer_mean', 'Lehmer mean L_p', (c, p) => S.lehmerMean(c, p), 2);
cd('contraharmonic', 'contraharmonic mean', S.contraharmonicMean);
cd('lse', 'log-sum-exp', S.logSumExp);
cd('softmax_peak', 'largest softmax probability (temperature p)', (c, p) => Math.max(0, ...S.softmax(c, p)), 1);
cd('argmax', 'index of the largest contribution, scaled to [0, 1]', (c) => (c.length > 1 ? S.argmax(c) / (c.length - 1) : 0));
cd('argmin', 'index of the smallest contribution, scaled to [0, 1]', (c) => (c.length > 1 ? S.argmin(c) / (c.length - 1) : 0));
cd('forall', 'fuzzy for-all (min of [0, 1]-clamped)', F.forAll);
cd('exists', 'fuzzy there-exists (max of clamped)', F.exists);
cd('entropy', 'Shannon entropy of |contributions| normalised', (c) => F.entropy(c.map(Math.abs)));
cd('norm', 'L_p norm', (c, p) => F.norm(c, p || 2), 2);
cd('gcd', 'gcd of all (rounded)', (c) => c.reduce((g, v) => N.gcd(g, v), 0));
cd('lcm', 'lcm of all (rounded)', (c) => c.reduce((g, v) => (g === 0 ? Math.abs(Math.round(v)) : N.lcm(g, v)), 0));
cd('sum_mod', 'sum mod p', (c, p) => S.mod(c.reduce((a, b) => a + b, 0), p || 1), 1);
cd('poly_at', 'contributions as polynomial coefficients, evaluated at p (Horner)', (c, p) => A.horner(c, p), 1);
cd('dft_mag', '|DFT coefficient p| of the contribution vector', (c, p) => C.abs(T.fft(c.map((v) => C.of(v)))[Math.max(0, toInt(p)) % Math.max(1, c.length)] ?? C.of(0)), 1);
cd('dct2', 'DCT-II coefficient p', (c, p) => at(T.dct(c, 2), p), 0);
cd('dst2', 'DST-II coefficient p', (c, p) => at(T.dst(c, 2), p), 0);
cd('dht', 'Hartley coefficient p', (c, p) => at(T.dht(c), p), 0);
cd('wht', 'Walsh-Hadamard coefficient p (zero-padded to a power of two)', (c, p) => at(T.wht(pow2pad(c)), p), 0);
cd('median', 'median', (c) => { if (!c.length) return 0; const s = [...c].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; });
export const COMBINE_OPS: ReadonlyMap<string, CombineDef> = new Map(cdefs.map((d) => [d.name, d]));
export const combineOpNames = () => [...COMBINE_OPS.keys()];
export interface CompiledCombine { fn: (contribs: number[]) => number; spec: EdgeOpSpec; }
export function compileCombine(spec: EdgeOpSpec): CompiledCombine {
  const def = COMBINE_OPS.get(spec.op);
  if (!def) throw new RangeError(`unknown combine op "${spec.op}"`);
  const p = spec.p ?? def.p ?? 0;
  return { spec, fn: (c) => { try { return fin(def.impl(c, p)); } catch { return 0; } } };
}

/** True when NEUROCLAW_CONNECTION_OPS asks for connection ops by default. Off unless set to on/1/true. */
export function connectionOpsFlagFromEnv(env?: Record<string, string | undefined>): boolean {
  // `process` is read through globalThis so this file stays importable from browser code.
  const e = env ?? ((globalThis as any).process?.env as Record<string, string | undefined> | undefined) ?? {};
  const v = (e.NEUROCLAW_CONNECTION_OPS ?? '').toLowerCase();
  return v === 'on' || v === '1' || v === 'true';
}
