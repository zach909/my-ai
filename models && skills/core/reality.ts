/**
 * Reality: the mapper's map of every galaxy down to every particle, and its simulations, for the app.
 *
 * All of it is worked out in the mapper (atlas/reality.py); this file asks the mapper's command line and connects the answer to
 * the shared wiki. A place looks the same on every computer because it is computed from its address, so what is shared is
 * only how far each place has got: one wiki page a place, `reality-galaxy-0-star-0`, saying the hardest level that passed.
 * A run carries on from the shared level when it is further than this computer's own.
 *
 * Pages can come from other people, so nothing on them is believed except an address that parses and a level in range.
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { appRoot } from "./app-window.js";
import type { StoreSyncResult } from "./store-sync.js";
import { isOwnerOrAdmin } from "./user-context.js";
import { listRemoteOnlyBotPages } from "./wiki-remote.js";
import { listWikiPages, publishWikiPageAndSync } from "./wiki-store.js";

/** Something the person can read and act on: a place that does not exist, a run already going, no Python. */
export class RealityError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export const POWERS = ["quick", "normal", "strong"] as const;
const PLACE = /^[a-z0-9][a-z0-9' /-]{0,399}$/i;
const PREFIX = "reality-";
const TOP = 400;
const LOOK_MS = 20_000;
const RUN_MS = 180_000;
const SHARED_MS = 60_000;
/** How long a run waits for the shared wiki before it goes on with what it already knows. */
const ASK_MS = 5_000;

export interface SharedPlace { path: string; page: string; title: string; level: number }
export interface RealityRun { path: string; place: string; level: number; top: number; passed: boolean; similar: boolean; best: number; next: number; say: string; [k: string]: unknown }
export interface RealityPlace { path: string; name: string; kind: string; real: boolean; facts: [string, string][]; inside: string | null; count: string; best: number; top: number; page: string; [k: string]: unknown }

/** A place as one word for the command line. Never an option: it cannot start with a dash. */
export function placeArg(place: unknown): string {
  const text = String(place ?? "").trim() || "universe";
  if (!PLACE.test(text)) throw new RealityError("That is not a place. Use a name (earth, milky way, electron) or an address (galaxy-7/star-2).");
  return text;
}

function mapper<T>(args: string[], timeout: number): Promise<T> {
  const root = appRoot();
  if (!root || !existsSync(path.join(root, "atlas", "reality.py"))) throw new RealityError("The mapper (the atlas folder) is not part of this install.", 503);
  return new Promise((resolve, reject) => {
    execFile("python3", ["-m", "atlas", "--json", "reality", ...args], { cwd: root, timeout, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (!err) {
        try { resolve(JSON.parse(stdout) as T); } catch { reject(new RealityError("The mapper gave an answer that could not be read.", 502)); }
        return;
      }
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return reject(new RealityError("The mapper needs Python 3, which is not installed.", 503));
      if (err.killed) return reject(new RealityError("That took too long and was stopped. Try less power or a lower level.", 504));
      const said = stdout.trim();
      if (said.startsWith("refused: ")) return reject(new RealityError(said.slice(9)));
      reject(new RealityError(said || stderr.trim().split("\n").pop() || err.message, 500));
    });
  });
}

/** What is at a place, and what is inside it from number `from`. */
export function look(place: unknown, from = 0): Promise<RealityPlace> {
  return mapper(["look", placeArg(place), "--from", String(Math.max(0, Number.isSafeInteger(from) ? from : 0))], LOOK_MS);
}

/** Somewhere at random, all the way down. */
export const anywhere = (): Promise<RealityPlace> => mapper(["go"], LOOK_MS);

/** The places run on this computer, last one first. */
export const visited = (): Promise<{ path: string; name: string; best: number; runs: number }[]> => mapper(["list"], LOOK_MS);

/** The place and level a wiki page speaks for, or null when it is not one of ours. */
export function sharedPlace(page: { name: string; title: string; description: string }): SharedPlace | null {
  if (!page.name.startsWith(PREFIX)) return null;
  const rest = page.name.slice(PREFIX.length);
  const address = rest === "universe" ? "" : rest.replace(/-(?=[a-z])/g, "/");
  if (address && !/^galaxy-\d{1,70}(\/star-\d{1,70}(\/world-\d{1,70}(\/molecule-\d{1,70}(\/atom-\d{1,70}(\/particle-\d{1,70}(\/quark-\d{1,70})?)?)?)?)?)?$/.test(address)) return null;
  const level = Number(/^Level (\d{1,3}) of \d{1,3} passed\./.exec(page.description)?.[1] ?? 0);
  return { path: address, page: page.name, title: page.title.replace(/^Reality:\s*/, "").slice(0, 200), level: Math.min(level, TOP) };
}

let remote: { at: number; places: SharedPlace[] } = { at: 0, places: [] };

/** Every place on the shared wiki, furthest first: this computer's pages, and other people's on the store branch. */
export async function sharedPlaces(ask = true): Promise<SharedPlace[]> {
  const local = listWikiPages();
  if (ask && Date.now() - remote.at > SHARED_MS) {
    let places = remote.places;
    try {
      places = (await listRemoteOnlyBotPages(new Set(local.map(p => p.name)))).map(sharedPlace).filter(p => p !== null);
    } catch { /* offline: what was seen last still holds */ }
    remote = { at: Date.now(), places };
  }
  const here = local.filter(p => p.source === "bot").map(sharedPlace).filter(p => p !== null);
  const names = new Set(here.map(p => p.page));
  return [...here, ...remote.places.filter(p => !names.has(p.page))].sort((a, b) => b.level - a.level || a.title.localeCompare(b.title));
}

/** The furthest level anyone shared for a place. A slow or missing connection does not hold a run up. */
async function sharedLevel(address: string): Promise<number> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<SharedPlace[]>((done, fail) => { timer = setTimeout(() => sharedPlaces(false).then(done, fail), ASK_MS); });
  try { return (await Promise.race([sharedPlaces(), late])).find(p => p.path === address)?.level ?? 0; } finally { clearTimeout(timer); }
}

let running = false;

/** Simulate a place at its next level. One at a time: a run uses a whole core. */
export async function run(place: unknown, power: unknown = "normal"): Promise<RealityRun> {
  if (!isOwnerOrAdmin()) throw new RealityError("Only the owner or an admin can run the map.", 403);
  if (!(POWERS as readonly unknown[]).includes(power)) throw new RealityError(`Power is one of: ${POWERS.join(", ")}.`);
  const word = placeArg(place);
  if (running) throw new RealityError("A run is already going. Wait for it to finish.", 409);
  running = true;
  try {
    const { path: address } = await look(word);
    return await mapper<RealityRun>(["run", address || "universe", "--power", String(power), "--shared", String(await sharedLevel(address))], RUN_MS);
  } finally { running = false; }
}

/** Put a place on the shared wiki, unless the page there is already further along. */
export async function share(place: unknown): Promise<{ page: string; level: number; sync: StoreSyncResult | null; say: string }> {
  if (!isOwnerOrAdmin()) throw new RealityError("Only the owner or an admin can put places on the shared wiki.", 403);
  const made = await mapper<{ name: string; title: string; content: string; best: number }>(["page", placeArg(place)], LOOK_MS);
  if (!made.best) throw new RealityError("Run it first: there is nothing to share until a run has passed.");
  const there = (await sharedPlaces()).find(p => p.page === made.name)?.level ?? 0;
  if (there > made.best) return { page: made.name, level: there, sync: null, say: `The shared wiki is already further, at level ${there}. This computer has passed level ${made.best}.` };
  const { sync } = await publishWikiPageAndSync(made.name, made.title, made.content);
  return { page: made.name, level: made.best, sync, say: sync.pushed ? "On the shared wiki. Everyone who has it can see this place." : `Saved to the wiki on this computer only: ${(sync.reason ?? "it could not be sent").replace(/\.+$/, "")}.` };
}
