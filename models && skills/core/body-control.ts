/**
 * How the AI moves its own body (owner, 2027-01-01: "Controlable by the ai").
 *
 * The body is drawn on a page (interface/avatar-body.ts). This is the line to it: a page that shows one listens here,
 * and the AI sends steps, each a move by name or a pose joint by joint, in degrees. Three things use it:
 *   - the command body({...}) in a chat reply of the open model (llm.js),
 *   - the same command as a tool of the agent harness (interface/workbench/body-tool.ts),
 *   - a neuron for every move in the network (plugins/body.ts).
 * With no body on screen there is nothing to move, and the command is not offered at all.
 * A person's moves reach only that person's own pages.
 */
import { dataDir } from "./user-context.js";

/** Every move, and what it is, for the AI. The page knows the same names (test/core/avatar.test.ts). */
export const BODY_MOVES: Record<string, string> = {
  wave: "wave hello", walk: "walk to one side, across and back", dance: "dance", jump: "jump", nod: "nod yes", shake: "shake the head no",
  bow: "bow", clap: "clap", point: "point to the side", shrug: "shrug", spin: "turn round once", kick: "kick", squat: "squat and stand up",
  stretch: "stretch both arms up", look: "look around",
};
export type BodyKind = "male" | "female";

/** Joint: [what the page calls it, least, most, what it does], in degrees (smile and mouth: 0 to 100). */
type Joint = [string, number, number, string];
const both = (side: "left" | "right", s: "L" | "R"): Record<string, Joint> => ({
  [`${side}_arm_out`]: [`${s}out`, 0, 165, "arm up sideways; 0 hangs down, 90 level, 165 straight up"],
  [`${side}_arm_forward`]: [`${s}fwd`, -45, 165, "arm up in front; 90 level"],
  [`${side}_arm_twist`]: [`${s}twist`, -85, 70, "turns the forearm in (+) or out (-)"],
  [`${side}_elbow`]: [`${s}elbow`, 0, 140, "bends the elbow"],
  [`${side}_wrist`]: [`${s}wrist`, -60, 60, "bends the hand"],
  [`${side}_leg_forward`]: [`${s}lfwd`, -35, 95, "leg up in front"],
  [`${side}_leg_out`]: [`${s}lout`, 0, 45, "leg out sideways"],
  [`${side}_knee`]: [`${s}lknee`, 0, 130, "bends the knee"],
  [`${side}_foot`]: [`${s}ltoe`, -35, 35, "toes up (+) or down (-)"],
});
export const BODY_JOINTS: Record<string, Joint> = {
  head_turn: ["hdY", -60, 60, "+ is its own left"], head_nod: ["hdX", -35, 35, "+ is down"], head_tilt: ["hdZ", -25, 25, "to a shoulder"],
  lean_forward: ["spX", -20, 50, "bends at the waist"], lean_side: ["spZ", -25, 25, "bends to a side"], chest_turn: ["chY", -40, 40, "twists the chest"],
  turn: ["yaw", -180, 180, "the whole body"], shoulders: ["shrug", 0, 90, "lifts both"],
  ...both("left", "L"), ...both("right", "R"),
  smile: ["smile", 0, 100, "0 to 100"], mouth: ["open", 0, 100, "opens it, 0 to 100"],
};

export interface BodyStep { move?: string; pose?: Record<string, number>; seconds?: number }
export const MAX_STEPS = 12;
const MAX_SECONDS = 20;

/** One step as the AI wrote it, made safe: known names only, every joint held to what a person can do. Throws with what to write instead. */
function readStep(raw: unknown): BodyStep {
  if (typeof raw === "string") raw = { move: raw };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Each step is an object, like {\"move\":\"wave\"}.");
  const a = raw as Record<string, unknown>, out: BodyStep = {};
  const seconds = Number(a.seconds);
  if (a.seconds !== undefined && Number.isFinite(seconds)) out.seconds = Math.min(MAX_SECONDS, Math.max(0.2, seconds));
  if (a.move !== undefined && a.move !== "") {
    const move = String(a.move).trim().toLowerCase();
    if (!Object.keys(BODY_MOVES).includes(move)) throw new Error(`There is no move "${move.slice(0, 40)}". The moves: ${Object.keys(BODY_MOVES).join(", ")}. Or name joints: ${Object.keys(BODY_JOINTS).join(", ")}.`);
    out.move = move;
    return out;
  }
  const pose: Record<string, number> = {};
  for (const [k, v] of Object.entries(a)) {
    if (k === "seconds" || k === "move" || k === "steps") continue;
    const j = Object.keys(BODY_JOINTS).includes(k) ? BODY_JOINTS[k] : undefined, n = typeof v === "string" && !v.trim() ? NaN : Number(v);
    if (!j) throw new Error(`There is no joint "${k.slice(0, 40)}". The joints: ${Object.keys(BODY_JOINTS).join(", ")}.`);
    if (!Number.isFinite(n)) throw new Error(`${k} needs a number.`);
    const held = Math.min(j[2], Math.max(j[1], n));
    pose[j[0]] = k === "smile" || k === "mouth" ? held / 100 : (held * Math.PI) / 180;
  }
  if (!Object.keys(pose).length) throw new Error(`Say a move (${Object.keys(BODY_MOVES).join(", ")}) or a joint (${Object.keys(BODY_JOINTS).join(", ")}).`);
  out.pose = pose;
  return out;
}

/** What the AI wrote, as steps: {"move":"wave"}, {"left_arm_out":90,"seconds":2}, or {"steps":[...]}. */
export function readSteps(input: Record<string, unknown>): BodyStep[] {
  let steps: unknown = input?.steps;
  if (typeof steps === "string") { try { steps = JSON.parse(steps); } catch { throw new Error("steps is a list, like [{\"move\":\"wave\"},{\"move\":\"bow\"}]."); } }
  if (steps === undefined) return [readStep(input)];
  if (!Array.isArray(steps) || !steps.length) throw new Error("steps is a list, like [{\"move\":\"wave\"},{\"move\":\"bow\"}].");
  return steps.slice(0, MAX_STEPS).map(readStep);
}

// ---- the line to the pages ---------------------------------------------------

interface Watcher { who: string; kind: BodyKind; send(steps: BodyStep[], add: boolean): void }
const watchers = new Set<Watcher>();

/** A page shows a body and listens. Returns how it stops. */
export function watchBody(kind: BodyKind, send: (steps: BodyStep[], add: boolean) => void): () => void {
  const w: Watcher = { who: dataDir(), kind, send };
  watchers.add(w);
  return () => { watchers.delete(w); };
}
const mine = (): Watcher[] => { if (!watchers.size) return []; const me = dataDir(); return [...watchers].filter((w) => w.who === me); };

/** The body the person being answered has on screen, or null. */
export const bodyOnScreen = (): BodyKind | null => mine().pop()?.kind ?? null;

const say = (s: BodyStep): string => s.move ?? "a pose";
/** Moves the body, and says what it did. `add`: after what it is doing, not instead of it. Throws when there is none, or when the steps make no sense. */
export function moveBody(input: Record<string, unknown>, add = false): string {
  const steps = readSteps(input), to = mine();
  if (!to.length) throw new Error("There is no body on the screen. The person can pick one on the avatar page (/avatar).");
  for (const w of to) w.send(steps, add);
  return `Moving: ${steps.map(say).join(", then ")}.`;
}

/** The command's name, and what the open model is told about it while a body is on screen. */
export const BODY = "body";
export const BODY_DESCRIPTION = `Move your own body, which the person sees on the screen. One move: {"move":"wave"}. Moves: ${Object.entries(BODY_MOVES).map(([k, v]) => `${k} (${v})`).join(", ")}. `
  + `Or set joints yourself, in degrees: {"right_arm_out":90,"right_elbow":45,"seconds":2}. Joints: ${Object.entries(BODY_JOINTS).map(([k, j]) => `${k} ${j[1]}..${j[2]}`).join(", ")}. `
  + `Several in a row: {"steps":[{"move":"bow"},{"head_tilt":15,"seconds":1}]}.`;
export const bodyRules = (kind: BodyKind): string =>
  `You have a body on the screen (a ${kind === "male" ? "man" : "woman"}) and you move it yourself with a command of its own, on a line after say(...). Use it when the person asks you to move or it fits what you say.\n`
  + `body({"move":"wave"}) does a move: ${Object.keys(BODY_MOVES).join(", ")}.\n`
  + `body({"right_arm_out":90,"right_elbow":30,"seconds":2}) sets joints in degrees: ${Object.keys(BODY_JOINTS).join(", ")}.`;

/** Runs the body commands of a reply. Returns what was done, for a reply with no words in it. */
export function runBodyCalls(calls: ReadonlyArray<{ name: string; arguments?: unknown }> | undefined): string[] {
  const done: string[] = [], steps: unknown[] = [];
  for (const c of calls ?? []) {
    if (c.name !== BODY) continue;
    try { for (const s of readSteps((c.arguments ?? {}) as Record<string, unknown>)) { steps.push(s); done.push(say(s)); } } catch { /* a move that does not exist is left out */ }
  }
  const all = steps.slice(0, MAX_STEPS) as BodyStep[];
  if (!all.length) return [];
  for (const w of mine()) w.send(all, false);
  return done.slice(0, MAX_STEPS);
}
