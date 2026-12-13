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

## Safety

Every connection's output goes through `fin()`: NaN becomes 0 and anything past ±10¹² is held at ±10¹². Fast-growing functions (factorials, tetration and higher hyperoperations, Ackermann, Sudan, Conway chains, BEAF, the fast-growing hierarchy) stop once they pass that bound instead of trying to reach the real value. An op that throws gives 0. `test/core/connection-ops.test.ts` runs every op over extreme inputs (±Infinity, NaN, ±1e300) and checks the mesh stays finite with explosive ops on every edge.

## What is and isn't a connection op

Anything that takes numbers and returns a number is a connection op. Operations on vectors, signals, polynomials, matrices, sets, graphs or functions are in the library files (`scalar`, `numtheory`, `algebra`, `calculus`, `transforms`, `foundations`) and some reach the mesh as a neuron's combine rule (e.g. the DFT/DCT/Walsh–Hadamard coefficient of the incoming vector, the polynomial with the inputs as coefficients). Items with no numeric meaning (dependent types, opposite categories, general limits/colimits, suspension and loop spaces, Gröbner bases in several variables, amalgamated free products) are built on small concrete models or marked `structural` in the catalog, with a note saying what is missing.

The ops path is a plain loop (no 8-way unrolling, no worker threads), so a mesh with ops set settles slower than one without.
