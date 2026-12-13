/**
 * Where every operation on the owner's two lists lives (2026-12-13).
 *
 * Each row: list.section, the item as the owner wrote it, then refs:
 *   edge:NAME    a connection op (EDGE_OPS in edge-ops.ts)
 *   combine:NAME a neuron combine rule (COMBINE_OPS)
 *   lib:FILE.FN  a library function (FILE is scalar, numtheory, algebra,
 *                calculus, transforms or foundations)
 * and a status:
 *   exact      computed exactly (up to floating point and the BOUND cap)
 *   numeric    a numerical approximation of the real operation
 *   model      implemented on a small concrete model (finite sets, Z, FinSet,
 *              Q(sqrt d), polynomials over R ...) rather than in full generality
 *   structural no single-number or vector meaning on a connection; the note says why
 * test/core/connection-ops.test.ts checks that every ref resolves.
 */
export type CatalogStatus = 'exact' | 'numeric' | 'model' | 'structural';
export interface CatalogRow { where: string; item: string; refs: string[]; status: CatalogStatus; note?: string; }

const raw = `
1.1|Addition|edge:add lib:scalar.add|exact
1.1|Subtraction|edge:sub edge:rsub lib:scalar.sub|exact
1.1|Multiplication|edge:mul lib:scalar.mul|exact
1.1|Division|edge:div edge:rdiv lib:scalar.div|exact
1.1|Integer / floor division|edge:floor_div lib:scalar.floorDiv|exact
1.1|Truncated division (quot)|edge:quot lib:scalar.quot|exact
1.1|Ceiling & Euclidean division|edge:ceil_div edge:euclid_div lib:scalar.ceilDiv lib:scalar.euclidDiv|exact
1.1|Modulo / remainder|edge:mod edge:rem edge:euclid_mod lib:scalar.mod lib:scalar.rem|exact
1.1|Unary plus|edge:unary_plus lib:scalar.unaryPlus|exact
1.1|Negation|edge:neg lib:scalar.negate|exact
1.1|Reciprocal|edge:recip lib:scalar.reciprocal|exact
1.1|Percentage, permille, basis point|edge:percent edge:permille edge:basis_point|exact
1.1|Ratio & proportion|edge:ratio edge:proportion lib:scalar.isProportion lib:scalar.fourthProportional|exact
1.1|Arithmetic, geometric, harmonic, quadratic, cubic mean|edge:mean_arith edge:mean_geo edge:mean_harm edge:mean_rms edge:mean_cubic combine:mean combine:geo_mean combine:harm_mean combine:rms combine:cubic_mean|exact|geometric-family means lift inputs <= 0 to a tiny positive number
1.1|Weighted & power (Hoelder) mean|edge:mean_weighted edge:mean_power combine:power_mean lib:scalar.weightedMean lib:scalar.powerMean|exact
1.1|Lehmer, Heronian, Heinz, contra-harmonic mean|edge:mean_lehmer edge:mean_heronian edge:mean_heinz edge:mean_contraharmonic combine:lehmer_mean combine:contraharmonic|exact
1.1|Logarithmic, identric, Stolarsky mean|edge:mean_log edge:mean_identric edge:mean_stolarsky|exact
1.1|AGM & GHM|edge:agm edge:ghm|exact
1.1|Mediant|edge:mediant lib:scalar.mediant|exact
1.2|Successor & predecessor|edge:succ edge:pred|exact
1.2|Exponentiation|edge:pow edge:rpow lib:scalar.power|exact|negative base with fractional exponent gives -(|x|^y) instead of NaN
1.2|Square, cube, fourth power|edge:square edge:cube edge:fourth_power|exact
1.2|Square, cube, fourth, nth root|edge:sqrt edge:cbrt edge:fourth_root edge:nth_root|exact
1.2|exp & expm1|edge:exp edge:expm1|exact
1.2|ln & log1p|edge:ln edge:log1p|exact
1.2|log10, log2, log_b|edge:log10 edge:log2 edge:log_base|exact
1.2|Iterated logarithm|edge:iterated_log|exact
1.2|Tetration|edge:tetration lib:scalar.tetration|exact|integer heights exact; fractional heights use the linear approximation, not Kneser's
1.2|Super-root & super-logarithm|edge:super_root edge:super_log|numeric
1.2|Pentation, hexation, heptation|edge:pentation edge:hexation edge:heptation|exact|stops at 1e12
1.2|General hyperoperation|edge:hyper lib:scalar.hyper|exact|stops at 1e12
1.2|Knuth up-arrow|edge:up_arrow|exact|stops at 1e12
1.2|Conway chained arrow|edge:conway lib:scalar.conwayChain|exact|stops at 1e12
1.2|BEAF & fast-growing hierarchy|edge:beaf edge:fast_growing lib:scalar.beaf lib:scalar.fastGrowing|exact|linear arrays and finite alpha (plus omega) only; values stop at 1e12
1.2|Ackermann & Sudan|edge:ackermann edge:sudan|exact|stops at 1e12
1.3|Equality & inequality|edge:eq edge:neq|exact
1.3|< and >|edge:lt edge:gt|exact
1.3|<= and >=|edge:le edge:ge|exact
1.3|Much less / much greater|edge:much_less edge:much_greater|model|"much" means a factor p (default 10)
1.3|Approximate, asymptotic, order-of-magnitude equality|edge:approx_eq edge:asymptotic_eq edge:same_order|model|tolerance in p
1.3|Congruence & non-congruence|edge:congruent edge:not_congruent|exact
1.3|Proportional to|edge:proportional|exact|returns the proportionality constant
1.3|Absolute value, sign|edge:abs edge:sign|exact
1.3|Floor, ceiling, nint, trunc, frac|edge:floor edge:ceil edge:nint edge:trunc edge:frac|exact
1.3|Rounding modes (all eight incl. stochastic & directed)|edge:round_half_up edge:round_half_down edge:round_half_toward_zero edge:round_half_away_from_zero edge:round_half_even edge:round_half_odd edge:round_stochastic edge:round_floor edge:round_ceil edge:round_toward_zero edge:round_away_from_zero lib:scalar.roundTo|exact
1.3|Min & max|edge:min edge:max combine:min combine:max|exact
1.3|Argmin & argmax|combine:argmin combine:argmax lib:scalar.argmin lib:scalar.argmax|exact
1.3|Infimum & supremum|combine:min combine:max lib:scalar.infimum lib:scalar.supremum|exact|of a finite set
1.3|lim inf & lim sup|edge:lim_inf edge:lim_sup lib:scalar.limInf lib:scalar.limSup|numeric|of the recent window / sequence tail
1.3|Clamp|edge:clamp|exact
1.3|Ramp, ReLU, Leaky ReLU, ELU, GELU, Swish, Mish|edge:ramp edge:relu edge:leaky_relu edge:elu edge:gelu edge:swish edge:mish|exact
1.3|Softplus, sigmoid, hard sigmoid, softmax, LSE|edge:softplus edge:sigmoid edge:hard_sigmoid edge:lse combine:softmax_peak combine:lse lib:scalar.softmax|exact
1.4|Factorial|edge:factorial edge:gamma lib:numtheory.factorial|exact
1.4|Double, triple, multifactorial|edge:double_factorial edge:triple_factorial edge:multifactorial|exact
1.4|Subfactorial|edge:subfactorial|exact
1.4|Primorial & compositorial|edge:primorial edge:compositorial|exact
1.4|Hyperfactorial, superfactorial, exponential factorial|edge:hyperfactorial edge:superfactorial edge:exponential_factorial|exact
1.4|Alternating & Bhargava factorial|edge:alternating_factorial lib:numtheory.bhargavaFactorial|model|Bhargava for a finite set of integers
1.4|Falling & rising factorial|edge:falling_factorial edge:rising_factorial|exact
1.4|Permutations & circular permutations|edge:permutations edge:circular_permutations|exact
1.4|Binomial coefficient|edge:binomial|exact
1.4|Multichoose|edge:multichoose|exact
1.4|Multinomial|edge:multinomial lib:numtheory.multinomial|exact
1.4|Stirling numbers (both kinds)|edge:stirling1 edge:stirling2|exact
1.4|Lah numbers|edge:lah|exact
1.4|Bell, Catalan, Eulerian, Narayana|edge:bell edge:catalan edge:eulerian edge:narayana|exact
1.4|Motzkin, Schroeder, Delannoy|edge:motzkin edge:schroeder edge:delannoy|exact
1.4|Partition functions p(n), q(n)|edge:partitions edge:distinct_partitions|exact
1.4|GCD & LCM|edge:gcd edge:lcm combine:gcd combine:lcm|exact
1.4|Extended Euclid (Bezout)|edge:bezout_x edge:bezout_y lib:numtheory.extendedGcd|exact
1.4|Divisibility, exact divisibility, non-divisibility|edge:divides edge:exactly_divides edge:not_divides|exact
1.4|Coprimality|edge:coprime|exact
1.4|Modular +, -, x, /|edge:mod_add edge:mod_sub edge:mod_mul edge:mod_div|exact
1.4|Modular exponentiation|edge:mod_pow|exact
1.4|Modular inverse|edge:mod_inverse|exact
1.4|Modular square root (Tonelli-Shanks)|edge:mod_sqrt lib:numtheory.modSqrt|exact
1.4|Chinese remainder|edge:crt lib:numtheory.crt|exact
1.4|Totient & cototient|edge:totient edge:cototient|exact|n up to 1e12
1.4|Carmichael function|edge:carmichael|exact
1.4|Dedekind psi|edge:dedekind_psi|exact
1.4|Moebius & Mertens|edge:mobius edge:mertens|exact|Mertens up to 1e6
1.4|Liouville function|edge:liouville|exact
1.4|Divisor functions & aliquot sum|edge:divisor_sigma edge:divisor_count edge:aliquot|exact
1.4|Prime omega functions|edge:omega edge:big_omega|exact
1.4|Radical|edge:radical|exact
1.4|Prime-counting pi(x), Riemann Pi(x)|edge:prime_pi edge:riemann_pi|exact|x up to 1e6
1.4|Chebyshev functions|edge:chebyshev_theta edge:chebyshev_psi|exact|x up to 1e6
1.4|von Mangoldt|edge:von_mangoldt|exact
1.4|Legendre, Jacobi, Kronecker symbols|edge:legendre edge:jacobi edge:kronecker|exact
1.4|Power residue & Hilbert symbol|edge:power_residue edge:hilbert|exact|Hilbert symbol over Q_p and R
1.4|Dirichlet convolution|lib:numtheory.dirichletConvolution|exact|operates on sequences, not one connection
1.4|Digital root, digit sum, multiplicative persistence|edge:digital_root edge:digit_sum edge:multiplicative_persistence|exact
1.4|p-adic valuation & absolute value|edge:padic_valuation edge:padic_abs|exact
1.5|Summation & product|combine:sum combine:product lib:algebra.summation lib:algebra.product|exact
1.5|Coproduct|lib:algebra.coproduct|model|tagged disjoint union of lists
1.5|Function evaluation & composition|edge:compose lib:algebra.evaluate lib:algebra.compose|exact
1.5|Function inversion|edge:inverse lib:algebra.invert|numeric|bisection; monotone functions only
1.5|Currying, uncurrying, partial application|edge:curry_apply lib:algebra.curry lib:algebra.uncurry lib:algebra.partial|exact
1.5|Fixed-point combinator|edge:fixed_point lib:algebra.fix lib:algebra.fixedPoint|exact|Z combinator for code, iteration for numbers
1.5|Polynomial +, -, x|lib:algebra.polyAdd lib:algebra.polySub lib:algebra.polyMul|exact
1.5|Long, synthetic & pseudo-division|lib:algebra.polyDivmod lib:algebra.syntheticDivision lib:algebra.polyPseudoDivmod|exact
1.5|Polynomial GCD & extended GCD|lib:algebra.polyGcd lib:algebra.polyExtendedGcd|numeric|floating-point coefficients
1.5|Factoring & expansion|lib:algebra.polyFactor lib:algebra.polyFromRoots lib:algebra.polyRoots|numeric|real factorisation via roots
1.5|Completing the square & depressing|lib:algebra.completeSquare lib:algebra.depress|exact
1.5|Partial fractions|lib:algebra.partialFractions|numeric|distinct roots only
1.5|Interpolation (Lagrange, Newton, Hermite, barycentric)|lib:algebra.lagrange lib:algebra.newtonInterpolate lib:algebra.hermiteInterpolate lib:algebra.barycentricInterpolate|exact
1.5|Horner & Estrin evaluation|edge:poly edge:poly_estrin combine:poly_at lib:algebra.horner lib:algebra.estrin|exact
1.5|Discriminant & resultant|lib:algebra.discriminant lib:algebra.resultant|exact
1.5|Subresultant & Bezoutian|lib:algebra.subresultants lib:algebra.bezoutian|exact
1.5|Sturm chain sign variation|lib:algebra.sturmChain lib:algebra.sturmVariations lib:algebra.sturmCount|exact
1.5|Mahler measure|lib:algebra.mahlerMeasure|numeric
1.5|Group operation|lib:algebra.permCompose lib:algebra.matMul|model|permutation and matrix groups
1.5|Commutator & anticommutator|edge:commutator_num edge:anticommutator lib:algebra.permCommutator lib:algebra.matCommutator lib:algebra.matAnticommutator|model|on numbers the commutator is always 0
1.5|Conjugation|edge:conjugate_num lib:algebra.permConjugate|model
1.5|Semidirect & wreath product|lib:algebra.semidirectZ lib:algebra.wreathZ|model|Z_n x| Z_m and Z_n wr S_k
1.5|Free product & amalgamated free product|lib:algebra.freeProduct lib:algebra.freeReduce|model|free groups only; amalgamation needs a word problem solver for the subgroup, not done
1.5|Central product & fiber product|lib:foundations.pullback|structural|fiber product of finite sets is the pullback; central product of groups has no numeric form here
1.5|Direct sum & direct product|lib:algebra.directSum|exact|of vectors
1.5|Tensor product|lib:algebra.tensorProduct lib:algebra.kronecker|exact|of vectors / matrices over R
1.5|Symmetric & exterior power|lib:algebra.symProduct lib:algebra.wedge lib:algebra.symPowerDim lib:algebra.extPowerDim|model|degree 2 products of vectors, dimensions in general
1.5|Quotient (G/N, R/I, V/W)|lib:algebra.quotientZ lib:foundations.quotientBy|model|Z/nZ and quotients of finite sets
1.5|Localisation & completion|lib:algebra.localizeAtPrime lib:algebra.padicDigits|model|Z at a prime, p-adic digits
1.5|Ideal sum, product, intersection, quotient, radical|edge:ideal_quotient lib:algebra.idealSum lib:algebra.idealProduct lib:algebra.idealIntersection lib:algebra.idealQuotient lib:algebra.idealRadical|model|ideals of Z
1.5|Groebner basis & S-polynomial|lib:algebra.sPolynomial lib:algebra.polyGcd|model|one variable only (where Buchberger reduces to gcd); several variables not done
1.5|Field extension / adjunction|lib:algebra.adjoinMul lib:algebra.quadMul|model
1.5|Galois action, field norm, field trace|edge:field_norm edge:field_trace lib:algebra.galoisConjugate lib:algebra.fieldNorm lib:algebra.fieldTrace|model|Q(sqrt d) over Q
1.5|Witt vector + and x|edge:witt_add lib:algebra.wittAdd lib:algebra.wittMul|model|length-2 p-typical
1.5|Hopf algebra mu, eta, Delta, epsilon, S|lib:algebra.hopfMultiply lib:algebra.hopfUnit lib:algebra.hopfComultiply lib:algebra.hopfCounit lib:algebra.hopfAntipode|model|the polynomial Hopf algebra k[x]
1.6|sin, cos, tan|edge:sin edge:cos edge:tan|exact
1.6|csc, sec, cot|edge:csc edge:sec edge:cot|exact
1.6|Inverse trig (6)|edge:asin edge:acos edge:atan edge:acsc edge:asec edge:acot|exact
1.6|atan2|edge:atan2|exact
1.6|sinc (both)|edge:sinc edge:sinc_normalized|exact
1.6|Versine family, exsecant, excosecant, chord|edge:versin edge:vercosin edge:coversin edge:covercosin edge:haversin edge:havercosin edge:hacoversin edge:hacovercosin edge:exsec edge:excsc edge:crd|exact
1.6|Hyperbolic functions (6)|edge:sinh edge:cosh edge:tanh edge:csch edge:sech edge:coth|exact
1.6|Inverse hyperbolic (6)|edge:asinh edge:acosh edge:atanh edge:acsch edge:asech edge:acoth|exact
1.6|Gudermannian & inverse|edge:gd edge:gd_inv|exact
1.6|Lemniscate sl, cl|edge:sl edge:cl|numeric|RK4 on sl'' = -2 sl^3
1.7|Limit & one-sided limits|edge:limit_left edge:limit_right lib:calculus.limit lib:calculus.sequenceLimit|numeric
1.7|Derivative & higher-order derivative|edge:derivative edge:nth_derivative edge:diff_backward edge:diff2 edge:diff_n|numeric
1.7|Partial & mixed partial derivative|lib:calculus.partialDerivative lib:calculus.mixedPartial|numeric
1.7|Total, directional, material derivative|lib:calculus.totalDerivative lib:calculus.directionalDerivative lib:calculus.materialDerivative|numeric
1.7|Lie derivative|lib:calculus.lieDerivative|numeric|of scalar functions
1.7|Functional / variational derivative|lib:calculus.functionalDerivative|numeric|on a sampled grid
1.7|Frechet & Gateaux derivative|lib:calculus.frechet lib:calculus.gateaux|numeric
1.7|Wirtinger derivatives|lib:calculus.wirtinger|numeric
1.7|Schwarzian derivative|edge:schwarzian lib:calculus.schwarzian|numeric
1.7|Subgradient & Clarke gradient|edge:subgradient_mid lib:calculus.subgradient lib:calculus.clarkeGradient|numeric|one dimension
1.7|Fractional derivative & integral (RL, Caputo, GL, Weyl, Riesz)|edge:frac_derivative lib:calculus.grunwaldLetnikov lib:calculus.riemannLiouvilleIntegral lib:calculus.riemannLiouvilleDerivative lib:calculus.caputoDerivative lib:calculus.weylDerivative lib:calculus.rieszDerivative|numeric
1.7|Indefinite & definite integral|edge:integral_of edge:integral lib:calculus.antiderivative lib:calculus.integrate|numeric
1.7|Improper integral & Cauchy principal value|lib:calculus.improperIntegral lib:calculus.cauchyPrincipalValue|numeric
1.7|Hadamard finite part|lib:calculus.hadamardFinitePart|numeric|for a double pole
1.7|Multiple integral|lib:calculus.multipleIntegral|numeric
1.7|Line / path & contour integral|lib:calculus.lineIntegralScalar lib:calculus.lineIntegralVector lib:calculus.contourIntegral|numeric
1.7|Surface & volume integral|lib:calculus.surfaceIntegral lib:calculus.volumeIntegral|numeric
1.7|Riemann, Darboux, Lebesgue integral|lib:calculus.riemannSum lib:calculus.darbouxSums lib:calculus.lebesgueIntegral|numeric
1.7|Riemann-Stieltjes & Lebesgue-Stieltjes|lib:calculus.stieltjes lib:calculus.lebesgueStieltjes|numeric
1.7|Henstock-Kurzweil integral|lib:calculus.henstockKurzweil|numeric|graded tagged partition, not a true gauge search
1.7|Daniell & Haar integral|lib:calculus.daniellIntegral lib:calculus.haarCircle|numeric|Haar on the circle group only
1.7|Ito & Stratonovich integral|edge:ito edge:stratonovich lib:calculus.itoIntegral lib:calculus.stratonovichIntegral|exact|on a sampled path
1.7|Malliavin derivative & Skorokhod integral|lib:calculus.malliavinDerivative lib:calculus.skorokhodIntegral|model|smooth functionals of W_T; Skorokhod only for adapted integrands (= Ito)
1.7|Bochner & Pettis integral|lib:calculus.bochnerIntegral lib:calculus.pettisIntegral|numeric|finite-dimensional values
1.7|Product integral & Volterra product integral|edge:product_integral lib:calculus.productIntegral lib:calculus.volterraProductIntegral|numeric
1.7|Finite differences (forward, backward, central)|edge:diff_forward edge:diff_backward edge:diff_central lib:calculus.forwardDifference lib:calculus.backwardDifference lib:calculus.centralDifference|exact|on a connection the forward difference is taken at the previous step (no future values)
1.7|Divided difference|lib:calculus.dividedDifference|exact
1.7|q-derivative & q-integral|edge:q_derivative edge:q_integral edge:q_diff lib:calculus.qDerivative lib:calculus.qIntegral|exact
1.7|Hahn difference|edge:hahn lib:calculus.hahnDifference|exact
1.7|Convolution, circular convolution, deconvolution|edge:fir lib:calculus.convolve lib:calculus.circularConvolve lib:calculus.deconvolve|exact|deconvolution is Wiener-regularised
1.7|Cross-correlation & autocorrelation|edge:autocorr lib:calculus.crossCorrelate lib:calculus.autocorrelate|exact
1.7|Residue|lib:calculus.residue|numeric
1.7|Analytic continuation & monodromy|lib:calculus.continueAlongPath|model|for functions given by their branches
1.7|Legendre transform & Fenchel conjugate|edge:legendre lib:calculus.legendreTransform lib:calculus.fenchelConjugate|numeric
1.8|Fourier transform & inverse|edge:fourier_re lib:transforms.fourierTransform lib:transforms.inverseFourierTransform|numeric
1.8|DFT & IDFT|lib:transforms.dft lib:transforms.idft|exact
1.8|FFT & NTT|combine:dft_mag lib:transforms.fft lib:transforms.ifft lib:transforms.ntt|exact
1.8|DTFT|edge:dtft_mag lib:transforms.dtft|exact
1.8|STFT|lib:transforms.stft|exact|Hann window
1.8|Fractional Fourier & linear canonical transform|lib:transforms.frft lib:transforms.lct|numeric|direct kernel quadrature
1.8|DCT I-VIII & DST|combine:dct2 combine:dst2 lib:transforms.dct lib:transforms.dst|exact
1.8|Hartley & Walsh-Hadamard|combine:dht combine:wht lib:transforms.dht lib:transforms.wht|exact
1.8|Laplace & inverse Laplace|edge:laplace lib:transforms.laplaceTransform lib:transforms.inverseLaplace|numeric|inverse by Gaver-Stehfest (real axis)
2.1|Identity / equality|edge:eq lib:foundations.identity lib:foundations.equalTruth|exact
2.1|Negation, AND, OR, implication|edge:not edge:and edge:and_product edge:or edge:or_product edge:implies edge:iff edge:xor|exact|fuzzy on [0, 1]; classical on 0/1
2.1|For all & there exists|combine:forall combine:exists lib:foundations.forAll lib:foundations.exists|exact|over a finite domain
2.1|Necessity & possibility|lib:foundations.necessarily lib:foundations.possibly|model|Kripke frames
2.1|Deduction & entailment|lib:foundations.derives lib:foundations.entails|model|Horn rules; propositional truth tables
2.2|Membership, empty set, singleton, pairing|lib:foundations.member lib:foundations.emptySet lib:foundations.singleton lib:foundations.pair|model|finite sets
2.2|Ordered pair|lib:foundations.orderedPair lib:foundations.kuratowski|model
2.2|Union, intersection, difference|lib:foundations.union lib:foundations.intersection lib:foundations.difference|model
2.2|Power set|lib:foundations.powerSet|model|up to 16 elements
2.2|Comprehension & replacement|lib:foundations.separation lib:foundations.replacement|model
2.2|Choice function|lib:foundations.choice|model
2.2|Cardinality|lib:foundations.cardinality|model
2.2|Ordinal successor & supremum|lib:foundations.ordinalSuccessor lib:foundations.ordinalSup|model|ordinals below omega^2
2.3|Lambda abstraction, application, beta-reduction|lib:foundations.lam lib:foundations.app lib:foundations.betaStep lib:foundations.normalize lib:foundations.substitute|exact|untyped, de Bruijn
2.3|Dependent product & sum types|lib:foundations.piFunction lib:foundations.sigmaPair|structural|types have no runtime value; these build inhabitants only, nothing is type-checked
2.3|Identity / path type|lib:foundations.identityProof|structural|decidable equality only; no homotopy type theory
2.3|Primitive recursion & general recursion (mu)|lib:foundations.primitiveRecursion lib:foundations.muOperator|exact
2.3|Tupling, projections, injections, case|lib:foundations.tuple lib:foundations.proj1 lib:foundations.proj2 lib:foundations.inj1 lib:foundations.inj2 lib:foundations.caseOf|exact
2.4|Evaluation, composition, inversion|edge:compose edge:inverse lib:algebra.compose|exact
2.4|Restriction & extension|lib:foundations.restrict lib:foundations.extend|exact
2.4|Cartesian product & disjoint union|lib:foundations.cartesianProduct lib:foundations.disjointUnion|exact
2.4|Relation converse & composition|lib:foundations.relConverse lib:foundations.relCompose|exact
2.4|Transitive & reflexive-transitive closure|lib:foundations.transitiveClosure lib:foundations.reflexiveTransitiveClosure|exact
2.5|Zero & one|lib:foundations.ZERO lib:foundations.ONE|exact
2.5|Successor, predecessor, + - x / and the rest|edge:succ edge:pred edge:add edge:sub edge:mul edge:div edge:euclid_div edge:mod edge:divides edge:gcd edge:lcm edge:pow edge:nth_root edge:log_base|exact|same ops as list 1
2.5|Hyperoperation step|edge:hyper lib:foundations.hyperStep|exact
2.6|Order, meet, join, inf, sup, min, max|edge:lt edge:le edge:meet edge:join edge:meet_div edge:join_div combine:min combine:max|exact
2.6|Absolute value, sign, floor, ceiling, rounding|edge:abs edge:sign edge:floor edge:ceil edge:nint|exact
2.7|Nullary, unary, binary operation|edge:identity edge:compose|exact|every edge op is a unary or binary operation
2.7|Associator|lib:foundations.associator|exact
2.7|Commutator|lib:foundations.commutatorOf lib:algebra.matCommutator lib:algebra.permCommutator|model
2.7|Conjugation|lib:algebra.permConjugate|model
2.7|Equivalence quotient|lib:foundations.quotientBy|model
2.7|Kernel & image|lib:foundations.kernel lib:foundations.image|exact|of matrices
2.7|Direct sum, product, tensor|lib:algebra.directSum lib:algebra.tensorProduct|exact
2.7|Wedge & symmetric power|lib:algebra.wedge lib:algebra.symProduct|model
2.7|Dualisation|lib:foundations.dualBasis|exact|finite-dimensional
2.7|Localisation & completion|lib:algebra.localizeAtPrime lib:algebra.padicDigits|model
2.8|Vector addition, scalar multiplication|lib:foundations.vadd lib:foundations.vscale|exact
2.8|Span|lib:foundations.span|exact
2.8|Inner & outer product|lib:foundations.dot lib:foundations.outer|exact
2.8|Matrix multiplication|lib:foundations.matMul|exact
2.8|Transpose & Hermitian adjoint|lib:foundations.transpose lib:foundations.adjoint|exact
2.8|Determinant & trace|lib:foundations.det lib:foundations.trace|exact
2.8|Norm|combine:norm lib:foundations.norm|exact
2.8|Orthogonal projection|lib:foundations.project|exact
2.9|Incidence, betweenness, congruence|edge:between lib:foundations.onLine lib:foundations.between lib:foundations.congruentSegments|exact
2.9|Distance|edge:distance lib:foundations.distance|exact
2.9|Translation & dilation|edge:add edge:mul lib:foundations.translate lib:foundations.dilate|exact
2.9|Rotation & reflection|edge:reflect lib:foundations.rotate2d lib:foundations.rotate3d lib:foundations.reflect|exact|on one connection a rotation of a single number is only a sign flip, so rotations live in the vector library
2.9|Open ball|edge:in_ball lib:foundations.inBall|exact
2.9|Closure, interior, boundary|lib:foundations.closure lib:foundations.interior lib:foundations.boundary|model|digital topology on a grid
2.9|Quotient gluing|lib:foundations.glue|model
2.9|Homotopy, loop concatenation, path inverse|lib:foundations.straightHomotopy lib:foundations.concatPaths lib:foundations.reversePath|exact|straight-line homotopy in R^n
2.9|Suspension & loop space|lib:foundations.suspension lib:foundations.isLoop|structural|point-cloud suspension and loop check only; no homotopy groups
2.10|Limit, differential, derivative, partial|edge:derivative edge:limit_right lib:calculus.partialDerivative|numeric
2.10|Exterior derivative & Hodge star|lib:foundations.exteriorDerivative lib:foundations.hodgeStar3|numeric|R^3 only
2.10|Covariant derivative & parallel transport|lib:foundations.covariantDerivative lib:foundations.parallelTransport|numeric|given Christoffel symbols
2.10|Integral|edge:integral edge:integral_of|numeric
2.10|Sum, series, product, infinite product|combine:sum combine:product lib:foundations.infiniteSum lib:foundations.infiniteProduct|numeric
2.10|Convolution|edge:fir lib:calculus.convolve|exact
2.10|Fourier / spectral decomposition|combine:dft_mag lib:transforms.fft|exact
2.10|Legendre / convex conjugate|edge:legendre|numeric
2.11|Sigma-algebra generation|lib:foundations.sigmaAlgebra|model|finite spaces, up to 20 points
2.11|Measure & outer measure|lib:foundations.measure lib:foundations.outerMeasure|model
2.11|Lebesgue integration|lib:calculus.lebesgueIntegral|numeric
2.11|Expectation|combine:mean lib:foundations.expectation|exact
2.11|Conditioning|lib:foundations.conditional lib:foundations.conditionalExpectation|exact|finite tables
2.11|Marginalisation|lib:foundations.marginalize|exact
2.11|Radon-Nikodym density|lib:foundations.radonNikodym|exact|finite spaces
2.11|Entropy|edge:entropy_term edge:cross_entropy edge:kl_term combine:entropy lib:foundations.entropy lib:foundations.klDivergence lib:foundations.mutualInformation|exact
2.12|Vertex & edge incidence|lib:foundations.incident lib:foundations.adjacency|exact
2.12|Deletion, contraction, subdivision|lib:foundations.deleteVertex lib:foundations.deleteEdge lib:foundations.contractEdge lib:foundations.subdivideEdge|exact|on stand-alone graphs; not applied to the live mesh
2.12|Disjoint union & graph products|lib:foundations.graphUnion lib:foundations.cartesianGraphProduct lib:foundations.tensorGraphProduct|exact
2.12|Convex hull & Minkowski sum|lib:foundations.convexHull lib:foundations.minkowskiSum|exact|2-D
2.13|Objects, morphisms, identity, composition|edge:identity lib:foundations.morphism lib:foundations.idMorphism lib:foundations.composeMorphisms|model|FinSet
2.13|Opposite category|lib:foundations.opposite|structural|only relabels arrows
2.13|Functor & natural transformation|lib:foundations.powerSetFunctorObj lib:foundations.powerSetFunctorMap lib:foundations.singletonComponent|model|the power-set functor and the singleton transformation, as examples
2.13|Product & coproduct|lib:foundations.productObj lib:foundations.coproductObj|model
2.13|Equaliser & coequaliser|lib:foundations.equalizer lib:foundations.coequalizer|model
2.13|Pullback & pushout|lib:foundations.pullback lib:foundations.pushout|model
2.13|Limit & colimit|lib:foundations.limitOfObjects lib:foundations.colimitOfObjects|structural|discrete diagrams only; general finite limits = products + equalisers above
2.13|Adjunction unit & counit|lib:foundations.adjunctionUnit lib:foundations.adjunctionCounit|model|free monoid / forgetful
2.13|Yoneda embedding|lib:foundations.homSet|model|hom-sets in FinSet
`;

export const CATALOG: CatalogRow[] = raw.trim().split('\n').map((line) => {
  const [where, item, refs, status, note] = line.split('|');
  return { where, item, refs: refs.split(' ').filter(Boolean), status: status as CatalogStatus, ...(note ? { note } : {}) };
});
