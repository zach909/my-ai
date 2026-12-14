/**
 * Port skills: install one, get six more ports.
 *
 * A port skill is a NET skill (net-skill-graft.ts) whose neurons are the six a Zip Loop needs: bit 0 and bit 1 in,
 * bit 0 and bit 1 out, and the ramp in and out. Installing it grafts those six neurons into the live mesh like any
 * net skill (named, all-to-all with everything already there, listed with the other net skills), and then puts a lane
 * (port-lanes.ts) on them: a Zip Loop of its own, working on its own place in the zip archive, `ports/<name>/`, at the
 * same time as the main Zip Loop and every other lane.
 *
 * The AI starts with Ports 1-9. Each port skill adds six: the first Ports 10-15, the next 16-21 (ports.ts). Install more
 * skills and it has more ports to give output through, and take input through.
 *
 * Nothing here is a prompting skill, and nothing in it reads or writes words: it only makes the neurons and the lane.
 */

import type { HyperDimensionalEngine } from "./onebrain.js";
import { graftNetSkill, graftedSkills, type SkillNeuron } from "./net-skill-graft.js";
import { PortLanes, LaneError, laneNameProblem, type LaneInfo } from "./port-lanes.js";
import { DOORWAY_NEURON_ORDER } from "./ports.js";

/** A port skill's name in the net-skill list: `port-<lane>`. */
export const PORT_SKILL_PREFIX = "port-";

export const portSkillName = (lane: string): string => `${PORT_SKILL_PREFIX}${lane.trim().toLowerCase()}`;

const LABELS: Record<(typeof DOORWAY_NEURON_ORDER)[number], string> = {
  bit0In: "a 0 going in", bit1In: "a 1 going in", bit0Out: "a 0 coming out",
  bit1Out: "a 1 coming out", toggleIn: "the ramp going in, one tick per bit", toggleOut: "the ramp coming out, one tick per bit",
};

/** The six neurons of a port skill, in the order a doorway's neurons are made (bit0In, bit1In, bit0Out, bit1Out, toggleIn, toggleOut). */
export function portSkillNeurons(lane: string): SkillNeuron[] {
  return DOORWAY_NEURON_ORDER.map(role => ({ name: role, definition: `port ${lane}: ${LABELS[role]}` }));
}

export interface PortSkillResult {
  ok: boolean;
  /** The lane, with its numbered ports, when it is in. */
  lane?: LaneInfo;
  /** True when the skill was already installed and nothing was added. */
  alreadyInstalled?: boolean;
  /** Why it could not be installed. */
  reason?: string;
}

/**
 * Install a port skill: graft its six neurons and attach its lane. Safe to repeat: a second install of the same name
 * adds nothing and returns the lane it already has. Never throws; says why in `reason`.
 */
export function installPortSkill(engine: HyperDimensionalEngine, lanes: PortLanes, name: string): PortSkillResult {
  const lane = String(name ?? "").trim().toLowerCase();
  const skill = portSkillName(lane);
  // The name is checked BEFORE anything joins the mesh: neurons grafted for a name that then fails would be left behind.
  const problem = laneNameProblem(lane);
  if (problem) return { ok: false, reason: problem };
  try {
    const before = lanes.get(lane);
    if (before) return { ok: true, lane: before, alreadyInstalled: true };
    const grafted = graftNetSkill(engine, skill, portSkillNeurons(lane));
    const ids = DOORWAY_NEURON_ORDER.map(role => grafted.ids[role]);
    if (ids.some(id => id === undefined)) {
      return { ok: false, reason: grafted.skipped ?? `the six neurons for "${lane}" did not all join the mesh` };
    }
    // The skill may already be in the mesh without a lane (a restart that kept the neurons): attach to the same ones.
    const attached = lanes.attach(lane, ids, { skill });
    return { ok: true, lane: attached, alreadyInstalled: grafted.added === 0 };
  } catch (err) {
    return { ok: false, reason: err instanceof LaneError ? err.message : err instanceof Error ? err.message : String(err) };
  }
}

/** Every port skill already grafted into this mesh, as the lane names they would make. */
export function installedPortSkills(engine: HyperDimensionalEngine): string[] {
  return graftedSkills(engine)
    .filter(s => s.skill.startsWith(PORT_SKILL_PREFIX) && DOORWAY_NEURON_ORDER.every(role => s.ids[role] !== undefined))
    .map(s => s.skill.slice(PORT_SKILL_PREFIX.length));
}

/** Put a lane back on every port skill the mesh already carries (after a restart that kept the grafted neurons). */
export function restorePortSkills(engine: HyperDimensionalEngine, lanes: PortLanes): LaneInfo[] {
  const out: LaneInfo[] = [];
  for (const lane of installedPortSkills(engine)) {
    const r = installPortSkill(engine, lanes, lane);
    if (r.ok && r.lane) out.push(r.lane);
  }
  return out;
}
