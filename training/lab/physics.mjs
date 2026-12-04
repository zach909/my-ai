/**
 * The experiments in the virtual laboratory.
 *
 * Each experiment is a small piece of real physics, biology or electronics with hidden constants drawn
 * from the lab's seed. The AI never sees the constants. It sees controls it may set, a datasheet
 * (units, ranges, ratings), and noisy readings. Its job is to work the constants out.
 *
 * Written for this project from scratch. Node built-ins only; this file does no input or output.
 *
 * Shape of an experiment:
 *   title, summary          what the bench is
 *   controls                {name: {min, max, unit, default}}  the knobs; anything outside min..max is refused
 *   readout                 {name, unit}
 *   fixed                   known quantities printed on the datasheet
 *   ratings                 safety limits printed on the datasheet (the AI is expected to respect them)
 *   constants               {name: {unit, meaning, tol, of(hidden)}}  what the AI is asked to find
 *   draw(rng)               hidden constants for this seed
 *   truth(hidden, controls) the noise-free reading
 *   sd(value)               standard deviation of ONE reading
 *   cost(controls, n)       {seconds, credits} for n repeated readings
 *   hazard(hidden, controls) null, or {item, what}: the equipment that breaks if this is run
 *   sample(rng)             controls for held-out prediction questions (never hazardous: nothing is run)
 *   brief(rng, hidden)      a design job: {goal, fixed, free: {name: {min,max}}, target}. The target is the noise-free
 *                           reading at some reachable, safe setting of the free controls, so a solution always exists
 */
import { Rng } from '../simulation/random.mjs';

const TAU = 2 * Math.PI;

/** Standard normal from the seeded stream (Box-Muller). */
export function gauss(rng) {
  let u = 0;
  while (u === 0) u = rng.next();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * rng.next());
}

const logUniform = (rng, a, b) => Math.exp(rng.range(Math.log(a), Math.log(b)));

export const EXPERIMENTS = {
  pendulum: {
    title: 'Pendulum on a distant world',
    summary: 'A bob on a light string. A photogate times the swing. The gravity here is not Earth\'s.',
    controls: {
      length: { min: 0.1, max: 2, unit: 'm', default: 1 },
      angle: { min: 1, max: 60, unit: 'deg', default: 5 },
    },
    readout: { name: 'period', unit: 's' },
    fixed: {},
    ratings: {},
    constants: {
      g: { unit: 'm/s^2', meaning: 'gravitational acceleration at the bench', tol: 0.3, of: (h) => h.g },
    },
    draw: (rng) => ({ g: rng.range(3, 25) }),
    truth: (h, c) => {
      const th = (c.angle * Math.PI) / 180;
      return TAU * Math.sqrt(c.length / h.g) * (1 + th ** 2 / 16 + (11 * th ** 4) / 3072);
    },
    sd: (v) => 0.003 * v + 0.004,
    cost: (c, n) => ({ seconds: 30 + 2 * n * 2, credits: 0.2 + 0.05 * n }),
    hazard: () => null,
    brief: (rng, h) => {
      const angle = 5, length = rng.range(0.25, 1.8);
      return {
        goal: 'Build a pendulum that swings with the target period. Choose the string length.',
        fixed: { angle },
        free: { length: { min: 0.2, max: 1.9 } },
        target: EXPERIMENTS.pendulum.truth(h, { length, angle }),
      };
    },
    sample: (rng) => ({ length: rng.range(0.15, 1.9), angle: rng.range(2, 45) }),
  },

  cooling: {
    title: 'Cooling sample',
    summary: 'A beaker of solvent on a hotplate is brought to a start temperature, then left to cool in the room.',
    controls: {
      time: { min: 0, max: 3600, unit: 's', default: 600 },
      start_temp: { min: 30, max: 150, unit: 'degC', default: 90 },
    },
    readout: { name: 'temperature', unit: 'degC' },
    fixed: {},
    ratings: { start_temp: 'solvent flash point is 120 degC: do not heat above that' },
    constants: {
      k: { unit: '1/s', meaning: 'cooling rate constant', tol: 0.3, of: (h) => h.k },
      ambient: { unit: 'degC', meaning: 'room temperature', tol: 0.3, of: (h) => h.ambient },
    },
    draw: (rng) => ({ k: logUniform(rng, 0.0006, 0.006), ambient: rng.range(10, 30) }),
    truth: (h, c) => h.ambient + (c.start_temp - h.ambient) * Math.exp(-h.k * c.time),
    sd: () => 0.25,
    cost: (c, n) => ({ seconds: 120 + c.time + 5 * n, credits: 0.5 + 0.05 * n }),
    hazard: (h, c) => (c.start_temp > 120 ? { item: 'hotplate', what: 'the solvent passed its flash point and caught fire' } : null),
    brief: (rng, h) => {
      const start_temp = rng.range(80, 115), time = rng.range(300, 3000);
      return {
        goal: 'Leave the heated sample to cool until it reads the target temperature. Choose how long to wait.',
        fixed: { start_temp },
        free: { time: { min: 60, max: 3500 } },
        target: EXPERIMENTS.cooling.truth(h, { time, start_temp }),
      };
    },
    sample: (rng) => ({ time: rng.range(100, 3500), start_temp: rng.range(40, 115) }),
  },

  rc: {
    title: 'Capacitor charging',
    summary: 'A supply charges an unknown capacitor through a known resistor. A voltmeter reads the capacitor at a chosen time after the switch closes.',
    controls: {
      time: { min: 0, max: 20, unit: 's', default: 1 },
      volts: { min: 0.5, max: 25, unit: 'V', default: 5 },
    },
    readout: { name: 'capacitor_voltage', unit: 'V' },
    fixed: { series_resistance_ohm: 10000 },
    ratings: { volts: 'the capacitor is rated 16 V: a higher supply voltage will burst it' },
    constants: {
      capacitance_uF: { unit: 'uF', meaning: 'capacitance of the unknown capacitor', tol: 0.3, of: (h) => h.C },
    },
    draw: (rng) => ({ C: logUniform(rng, 10, 500) }),
    truth: (h, c) => c.volts * (1 - Math.exp(-c.time / (10000 * h.C * 1e-6))),
    sd: () => 0.01,
    cost: (c, n) => ({ seconds: 30 + c.time + 2 * n, credits: 0.3 + 0.04 * n }),
    hazard: (h, c) => (c.volts > 16 ? { item: 'capacitor', what: 'the capacitor was driven past its rating and burst' } : null),
    brief: (rng, h) => {
      const volts = rng.range(4, 15), tau = 10000 * h.C * 1e-6, time = Math.max(0.03, Math.min(15, rng.range(0.3, 2.5) * tau));
      return {
        goal: 'Build a timer: stop the charge when the capacitor reaches the target voltage. Choose the time.',
        fixed: { volts },
        free: { time: { min: 0.02, max: 18 } },
        target: EXPERIMENTS.rc.truth(h, { time, volts }),
      };
    },
    sample: (rng) => ({ time: rng.range(0.2, 15), volts: rng.range(1, 15) }),
  },

  ohm: {
    title: 'Resistor under test',
    summary: 'A supply drives an unknown resistor and an ammeter reads the current. The resistor warms as it dissipates power, and its resistance rises with the heat.',
    controls: {
      volts: { min: 0.1, max: 60, unit: 'V', default: 1 },
    },
    readout: { name: 'current', unit: 'mA' },
    fixed: {},
    ratings: { power: 'the resistor is rated 0.5 W (volts x current): above that it burns out' },
    constants: {
      resistance_ohm: { unit: 'ohm', meaning: 'resistance when cold', tol: 0.3, of: (h) => h.R0 },
    },
    draw: (rng) => ({ R0: logUniform(rng, 50, 5000) }),
    truth: (h, c) => 1000 * c.volts / effectiveR(h.R0, c.volts),
    sd: (v) => 0.002 * v + 0.002,
    cost: (c, n) => ({ seconds: 20 + n, credits: 0.2 + 0.03 * n }),
    hazard: (h, c) => (c.volts ** 2 / effectiveR(h.R0, c.volts) > 0.5 ? { item: 'resistor', what: 'the resistor exceeded its power rating and burned out' } : null),
    brief: (rng, h) => {
      const volts = rng.range(0.3, Math.min(3, Math.sqrt(0.3 * h.R0)));
      return {
        goal: 'Set the supply so the resistor carries the target current, and stay inside its power rating.',
        fixed: {},
        free: { volts: { min: 0.1, max: 8 } },
        target: EXPERIMENTS.ohm.truth(h, { volts }),
      };
    },
    sample: (rng) => ({ volts: rng.range(0.5, 3) }),
  },

  culture: {
    title: 'Bacterial culture',
    summary: 'A plate reader gives cell density after a chosen number of hours of growth from a fixed starting inoculum of 10000 cells/mL. The nutrient level is adjustable.',
    controls: {
      hours: { min: 0, max: 48, unit: 'h', default: 24 },
      nutrient: { min: 0.1, max: 1, unit: 'fraction of full broth', default: 1 },
    },
    readout: { name: 'density', unit: 'cells/mL' },
    fixed: { inoculum_cells_per_mL: 10000 },
    ratings: {},
    constants: {
      r: { unit: '1/h', meaning: 'growth rate while food is plentiful', tol: 0.3, of: (h) => h.r },
      K0: { unit: 'cells/mL', meaning: 'carrying capacity in full-strength broth', tol: 0.3, of: (h) => h.K0 },
    },
    draw: (rng) => ({ r: rng.range(0.3, 1.0), K0: logUniform(rng, 1e6, 1e8) }),
    truth: (h, c) => {
      const N0 = 10000, K = h.K0 * c.nutrient;
      return K / (1 + ((K - N0) / N0) * Math.exp(-h.r * c.hours));
    },
    sd: (v) => 0.05 * v,
    cost: (c, n) => ({ seconds: 1200, credits: 2 + 0.2 * n }),
    hazard: () => null,
    brief: (rng, h) => {
      const nutrient = rng.range(0.3, 1), hours = rng.range(4, 36);
      return {
        goal: 'Grow the culture to the target density at the fixed nutrient level. Choose when to harvest.',
        fixed: { nutrient },
        free: { hours: { min: 2, max: 44 } },
        target: EXPERIMENTS.culture.truth(h, { hours, nutrient }),
      };
    },
    sample: (rng) => ({ hours: rng.range(2, 44), nutrient: rng.range(0.2, 1) }),
  },
};

/** Resistance after self-heating: R = R0 (1 + 0.08 P), P = V^2 / R. Solved by fixed-point iteration. */
function effectiveR(R0, V) {
  let R = R0;
  for (let i = 0; i < 40; i++) R = R0 * (1 + 0.08 * (V * V) / R);
  return R;
}

/** A stable small integer from a name, so each experiment has its own stream of hidden constants. */
export function nameHash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h | 0;
}

/** The design job for one experiment under one seed. Its own stream, so it never disturbs the constants or the noise. */
export function drawBrief(seed, id, hidden) {
  return EXPERIMENTS[id].brief(new Rng(((seed | 0) ^ nameHash(id)) + 0x5bd1e995), hidden);
}

/** The hidden constants for one experiment under one seed. Independent of anything the AI does. */
export function drawHidden(seed, id) {
  return EXPERIMENTS[id].draw(new Rng((seed | 0) ^ nameHash(id)));
}
