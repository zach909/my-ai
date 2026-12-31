# Connection operations

Every connection in the neuron mesh (`NeuronMesh` in `models && skills/core/onebrain.ts`) used to do one thing: weight × activation, summed at the receiving neuron. With connection operations on, each connection can apply any operation from the owner's two lists (2026-12-13), and each neuron can combine its inputs with something other than a sum.

**Off by default.** Nothing changes until you turn it on, per the rule that changes that might make the AI worse stay behind a flag until they are shown to help.

- Whole process: `NEUROCLAW_CONNECTION_OPS=on`
- One mesh: `new NeuronMesh({ connectionOps: true })` or `mesh.setConnectionOpsEnabled(true)`

With the flag off, ops can still be set and saved; `propagate()` ignores them and runs the old fast loops unchanged. With the flag on but no ops set, it also runs the old loops (bit-identical results).

## Using it

```ts
mesh.setConnectionOp(toId, fromId, { op: 'tetration' });          // x ^^ w
mesh.setConnectionOp(toId, fromId, { op: 'mod_pow', p: 97 });      // x^w mod 97
mesh.setConnectionOp(toId, fromId, { op: 'fir', coeffs: [1, -1] }); // a filter over the source's recent activity
mesh.setConnectionOp(toId, fromId, { op: 'derivative', of: { op: 'sin' } }); // w * cos(x)
mesh.setNodeCombine(toId, { op: 'max' });                           // neuron takes the max of its inputs
mesh.chooseConnectionOp(toId, fromId, candidates, loss);            // try ops, keep the best, else roll back
const saved = mesh.exportConnectionOps(); other.importConnectionOps(saved);
```

On a connection, `x` is the source neuron's activation and `w` the connection's (still learnable) weight. Unary ops give `w · g(x)`, binary ops `f(x, w)`, ternary ops `f(x, w, p)`. Temporal ops (derivatives, integrals, filters, lim inf/sup, Itô sums) read the source's last 16 activations. Higher-order ops (`compose`, `inverse`, `derivative`, `integral_of`, `legendre`, `laplace`, ...) take another op in `of`.

The full list is `EDGE_OPS` and `COMBINE_OPS` in `connection-ops/edge-ops.ts`. Where every item on the owner's lists lives, and how exact it is, is `CATALOG` in `connection-ops/catalog.ts`.

## The connection formula: weights and biases that other neurons move

The owner's formula, with the bias outside the brackets (his choice, 2026-12-31). For the connection from A into B:

```
A * (weight + C * n1 + ...) + (bias + D * n2 + ...)       n1, n2, ... can be moved by other neurons the same way, without end
```

```ts
mesh.setConnectionFormula(toId, fromId, {
  weightBy: [{ from: c, times: 0.3, by: [{ from: d, times: -0.8 }] }],   // weight + C * (0.3 + D * -0.8)
  bias: 0.2, biasBy: [{ from: d, times: 0.6 }],                          // 0.2 + D * 0.6
});
mesh.getConnectionFormula(toId, fromId); mesh.setConnectionFormula(toId, fromId, null);   // null: plain again
const saved = mesh.exportConnectionFormulas(); other.importConnectionFormulas(saved);
```

**Off by default**: `NEUROCLAW_CONNECTION_FORMULA=on`, or `connectionFormula: true` for one mesh. The weight itself stays the
connection's ordinary weight, shared both ways; a formula belongs to one direction. A neuron can only move a connection into
a neuron it is connected to, so with hubs it still goes through them. It works together with connection operations (the
operation gets the moved weight, and the bias is added after it) and with pulsed neurons. It uses the slower loop.

**Nothing in the app teaches these numbers yet**, so switching it on changes nothing until formulas are set. It is in
`NeuronMesh` only, not in the large engine that hears and writes. Measured: `benchmarks/README.md`, "The connection formula".

## Safety

Every connection's output goes through `fin()`: NaN becomes 0 and anything past ±10¹² is held at ±10¹². Fast-growing functions (factorials, tetration and higher hyperoperations, Ackermann, Sudan, Conway chains, BEAF, the fast-growing hierarchy) stop once they pass that bound instead of trying to reach the real value. An op that throws gives 0. `test/core/connection-ops.test.ts` runs every op over extreme inputs (±Infinity, NaN, ±1e300) and checks the mesh stays finite with explosive ops on every edge.

## What is and isn't a connection op

Anything that takes numbers and returns a number is a connection op. Operations on vectors, signals, polynomials, matrices, sets, graphs or functions are in the library files (`scalar`, `numtheory`, `algebra`, `calculus`, `transforms`, `foundations`) and some reach the mesh as a neuron's combine rule (e.g. the DFT/DCT/Walsh–Hadamard coefficient of the incoming vector, the polynomial with the inputs as coefficients). Items with no numeric meaning (dependent types, opposite categories, general limits/colimits, suspension and loop spaces, Gröbner bases in several variables, amalgamated free products) are built on small concrete models or marked `structural` in the catalog, with a note saying what is missing.

The ops path is a plain loop (no 8-way unrolling, no worker threads), so a mesh with ops set settles slower than one without.

## Does it help? (2026-12-13)

`node scripts/build-backend.mjs && node benchmarks/connection_ops_benchmark.mjs` trains the same 6-neuron mesh two ways on seven small two-input tasks. Both arms use the same seed, data and number of loss evaluations (4000). Training is keep-or-rollback hill climbing on 64 training samples, and the score is mean squared error on 256 held-out samples, over 16 seeds. The **classic** arm only nudges weights. The **ops** arm may also spend 25% of its steps trying a different op on one connection and 5% trying a different combine rule on one neuron. A connection keeps a new op only if the training loss went down. Raw results are in `benchmarks/results/connection-ops-*.json`.

| task | guess-the-mean | classic | classic, 4× budget | ops | ops better on |
|---|---|---|---|---|---|
| linear (control) | 0.179 | 0.0036 | 0.0029 | 0.0025 | 13/16 seeds |
| x1 · x2 | 0.113 | 0.101 | 0.092 | **0.030** | 12/16 |
| x1² | 0.090 | 0.099 | 0.099 | **0.011** | 16/16 |
| sin(3 x1) | 0.420 | 0.035 | 0.035 | 0.035 | 9/16 (tie) |
| max(x1, x2) | 0.217 | 0.047 | 0.044 | **0.024** | 13/16 |
| \|x1 − x2\| / 2 | 0.057 | 0.054 | 0.048 | **0.0095** | 16/16 |
| sign(x1 x2) (XOR) | 0.640 | 0.527 | 0.462 | **0.171** | 15/16 |

Values are median test MSE (lower is better). The ops path is about 4× slower per step, so the "classic, 4× budget" column gives the classic arm the same wall-clock time. It barely improves, so the gain is not just extra compute. On these toy tasks ops help most where plain weighted sums can't express the function (products, squares, absolute values, XOR). They tie where tanh already fits (sine, linear).

What this does **not** show: anything about the language model, the trainer (`benchmarks/lib/tiny-lm.mjs` is separate code) or chat replies. The flag stays off by default until it is tested there.

The first run of this benchmark exposed an older bug. `updateConnection()` on a fully connected mesh updated `flatWeights` but not `denseWeights`, which the dense fast path reads, so weight changes did nothing until something else rebuilt the cache. That bug is fixed in the same PR, with a test.
