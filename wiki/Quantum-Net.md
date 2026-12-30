# Quantum Neural Net

> **To be replaced.** The owner finds the quantum wave system too complicated and out of date, and wants it simplified and
> brought back as something better. The replacement is not chosen yet, so ask before building one, and do not extend this one.
> It must not lose what the wave layer did in the repo's test: memory retention 0.941 with it and 0.808 without, recall 0.944
> and 0.767. It did not help guessing the next message (0.377 with, 0.356 without; lower is better). That test was on an
> untrained mesh (`benchmarks/REPORT.md`). This is not related to the hive mind's votes.

Every neuron carries a unique wave signature; a neuron's input determines its wave amplitude, and the signature identifies it during interference calculations — the design notes' example is literal: "Neuron 2 has a wave signature of 4.5 and an amplitude of 10." This is §5 / the Quantum Neural Network background system, and it runs on ordinary hardware today while leaving a natural path to real quantum backends later.

## Overview

**Purpose**: Let phase-aligned neurons reinforce each other and discordant ones cancel — a genuine complex-arithmetic consensus mechanism, not a metaphor — used both as an answer-selection strategy and (in the TypeScript mesh) as a gate inside the forward pass itself.

| Layer | File | What it is |
|---|---|---|
| TypeScript runtime backend | `models && skills/core/onebrain.ts` — `QuantumNeuralNet` | Signature/phase computation, pairwise and group interference, Born-rule (`amplitude²`) probabilistic collapse |

## `QuantumNeuralNet` (TypeScript)

```typescript
qnn.addNeuron(neuronId, inputValue);                 // computes the wave signature internally (Neuron 2 -> 4.5, per the design example)
qnn.createSuperposition(neuronId, possibleInputs);    // one candidate state per possible input
const combined = qnn.interfere(neuronIdA, neuronIdB); // genuine complex addition: |zA + zB|
const consensus = qnn.phaseConsensus(neuronIds);       // group-level agreement, can genuinely cancel
qnn.groverAmplify(neuronIds, targetId);               // amplify one candidate's amplitude
const collapsed = qnn.collapse(neuronId);             // Born rule: P ∝ amplitude², not uniform
```

Interference is implemented as real complex arithmetic (`zA + zB`, magnitude of the sum), not a cosine-similarity approximation — a corrected bug in this project's history was `phaseDiff` always being `0`, which made every interference computation destructive by default regardless of actual phase alignment. `collapse()` samples proportional to amplitude², matching the Born rule rather than a flat average across candidates.

## `select_by_interference` (Python)

Each of the `n` generated candidates gets an amplitude (its rescaled confidence) and a phase — the network's own settled-state phase right after generating that candidate. Candidates whose settled state agrees in phase with the group's consensus reinforce each other; a lone outlier phase gets cancelled toward zero even if its raw confidence looked good — Grover-style amplification of a rare-but-correct answer over several confident-but-wrong ones. This only activates for `arch="mesh"` models (it falls back to plain confidence ranking otherwise), and it shares the [[RLM]] ledger's repeat-discounting with `best_of_n`.

**A previously-hidden bug** in this project's history: `NeuronMesh._last_settled` was declared but never actually assigned during `forward()`, so `state_phase()` always returned phase `0.0` for every candidate — silently degrading interference selection down to plain amplitude weighting with no real phase consensus happening at all. Fixed at the source in `mesh.py`; `select_by_interference` has worked as designed since.

## In OneBrain (TypeScript, `models && skills/core/quantum-pqc.ts`)

The same quantum circuits are inside the live brain's quantum stage, as an addition: `UnifiedBrain` runs that stage on either engine, and the stage itself stays on whichever you pick.

| Backend | What runs | Notes |
|---|---|---|
| `pqc` (quantum circuit, default) | `QuantumLayer`: the first 16 mesh values become rotation angles, are evolved and entangled, and each qubit's P(1) is a hidden value | Deterministic for a given seed. `quantumConsensus` = mean \|2p - 1\| (how decisively the qubits measured) |
| `waves` (behind a flag) | The earlier `QuantumNeuralNet` (wave signatures, interference, Grover, Born-rule collapse) | Unchanged, still in `onebrain.ts` |

Switch it:

```ts
brain.setQuantumBackend('waves');          // or 'pqc'; takes effect on the next think()
brain.configurePqc({ depth: 3, shots: 256 }); // validated first, circuits rebuilt
brain.quantumStatus();                     // backend, settings, circuit runs, physical limits
```
- Web: `GET/POST /api/settings/brain` with `quantumBackend` (`"pqc"` or `"waves"`) and `pqc` settings; a bad value answers 400 and changes nothing. `quantumEnabled` stays the old always-on field.
- Start-up: `NEUROCLAW_QUANTUM_BACKEND=waves` starts the brain on the wave net.
- The circuits are built on first use, so a brain on `waves` pays nothing for them.
- The `pqc` backend feeds only the mesh values; the hyperdimensional output still runs and still sets `noveltyScore`, but it no longer enters the quantum hidden state the way the wave net's `[mesh, hyper]` superposition did.
- The circuit parameters are not trained inside the brain yet (they start near identity from a fixed seed). `QuantumBlock.train` and `gradients` exist and are tested.
- Cost of the stage alone, 16 neurons: waves 16 us, `pqc` default 35 us, 256 shots 52 us, noise 189 us. That is under 1% of a `think()` (about 3.5 ms).

## Full QNN backend (switchable, Python `asi_core/quantum_net.py`)

A replacement for the classical neuron activation in `NeuralCore`, **on by default** and switchable. Pure standard library: the "quantum hardware" is an exact state-vector simulator in this repo (complex numbers in a list, `2**n` amplitudes).

| Classical | Quantum backend |
|---|---|
| neuron | qubit |
| scalar weight | rotation-gate angle (RY, RZ) |
| matrix multiply | unitary evolution + entangling ring |
| activation function | measurement (Born rule, exact or sampled `shots`) |
| backprop | parameter-shift rule (two extra circuit runs per angle) |

```python
core = NeuralCore()
core.set_quantum(True, max_qubits=6, depth=2, encoding="reupload", shots=0, noise=0.0)
core.quantum_status()           # which layers, circuit runs, and the physical limits
core.set_quantum(False)         # back to the classical activations (it starts ON)
core.set_quantum(True, layers=["hidden1"])   # one layer only
```

Other switches: `NeuralLayer.set_quantum(...)`, a `"quantum": {"enabled": false}` key in the core config to start classical, or `NEUROCLAW_QUANTUM=0` (also `false`/`off`/`no`) to turn the default off. This covers the Python `NeuralCore` only; the TypeScript brain is separate and its `quantumEnabled` setting is still the always-on one. Bad settings raise `ValueError` before anything changes. Membrane integration, refractory period, threshold adaptation and spiking stay classical; only the scalar activation is replaced.

**Pipeline.** Inputs are encoded as rotation angles (`angle`, or `reupload` which re-encodes every layer) or as state amplitudes (`amplitude`, via `QuantumBlock.distribution`). Trainable RY/RZ rotations plus a ring of two-qubit gates (CZ by default, `entangler="cnot"` optional) evolve the state; amplitudes interfere; qubits are read out as `P(qubit = 1)` in [0, 1]. Wider layers are split into independent blocks of `max_qubits`, because simulating n qubits costs `O(2**n)` per gate.

**The four physical limits, and what the code does**

| Limit | Handling |
|---|---|
| Linearity | No ReLU. Non-linearity comes from angle encoding (`sin`/`cos`), data re-uploading and measurement. |
| No-cloning | Activations are never cached. `QuantumBlock.gradients` uses parameter-shift; `train` fits by MSE. |
| Barren plateaus | Near-identity init (`init_scale`), shallow depth, local readout. `barren_plateau_probe()` measures gradient variance against width (global cost shrinks fastest). |
| Decoherence | `noise` = depolarising probability per qubit per gate layer, averaged over `trajectories` runs. |

**Entangler choice.** A CNOT ring XORs each qubit with its neighbour; at rest every qubit reads 0.5, so a single neuron's input is masked. CZ leaves Z-basis probabilities alone, so at identity init each neuron reads `(1 + sin x) / 2`, a sigmoid-like baseline, and entanglement acts through later rotations.

**Cost** (default 352-neuron core, per `update`): classical 30 ms; quantum 4 qubits/depth 1 33 ms; 6 qubits/depth 2 62 ms; with 256 shots 80 ms; with `noise=0.01` (8 trajectories) 197 ms. The default roughly doubles update time, so turn it off (`NEUROCLAW_QUANTUM=0`) when idle or on battery.

Tests: `python3 -m pytest asi_core/test_quantum_net.py`.

## Using it

```bash
python core.py --ckpt checkpoints/gpt.pt --select interference
```

`core.py`'s session banner confirms which strategy is active ("§5 interference" vs. plain confidence), and it's one of the mechanisms `python main.py demo` (`test_integration.py`, §5) verifies is genuinely active in a real scripted session, not just parsed and ignored.

## See Also

- [[Home]] - Main wiki page
- [[Neuron-Mesh]] - Where the wave signatures and settled-state phase actually come from
- [[RLM]] - The repeat-discounting ledger shared with confidence-based selection
- [[Elastic-Value-Budget]] - How a neuron's amplitude interacts with its vale during learning

---

*The quantum layer runs in the canonical mesh today, on classical hardware, with no external dependency — a bridge to future quantum backends, not a requirement for one.*

**The flag.** `waves` is off unless you set `NEUROCLAW_QUANTUM_WAVES=1` (or `quantumWaves: true` in the brain config). Without it, asking for `waves` (env, config, `setQuantumBackend`, or `POST` with `quantumBackend`) falls back to the circuit at start-up or is refused with a 400, so the quantum circuit is the only engine by default.
