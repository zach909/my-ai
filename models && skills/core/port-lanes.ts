/**
 * Lanes: more than one Zip Loop in the mesh, all working at the same time.
 *
 * The main Zip Loop is Ports 1-6 (ports.ts). A LANE is another Zip Loop of exactly the same kind (a ZipLoopInterface on
 * six neurons of its own, so Ports 10-15 for the first lane, 16-21 for the next) that works on its own PLACE in the
 * zip archive, the folder `ports/<lane>/` (ZIP_FOLDERS.ports). Everything goes through as the raw bits it is: no
 * tokenizer, no outside embedding, nothing turning bytes into anything else.
 *
 * "At the same time". The mesh is one engine and one settle() moves every neuron, so two loops cannot literally tick on
 * two CPU cores. What they can do, and what the doorway lock used to forbid, is not wait for each other's whole
 * message. Every call here becomes a job, and one pump takes a turn for each job in rotation: a bit for each lane that
 * is sending, a byte for each lane that is reading. A ten-byte message on one lane no longer sits behind a megabyte on
 * another; both finish when their own length says. Each round hands control back to the event loop, so the server
 * keeps answering while lanes run.
 *
 * What that does not give you, and what is true of any loop in this mesh: the neurons are all-to-all, so a bit going in
 * on one lane is felt a little by every other lane's neurons. Lanes do not have private wires; they have private
 * ports. The pump holds the same DoorwayLock the main Zip Loop and the learner use, once for a stretch of rounds, so
 * nothing else settles the engine in the middle of a round.
 *
 * Pure bookkeeping around ZipLoopInterface: no I/O, nothing from outside the repo.
 */

import { ZipLoopInterface, type HyperDimensionalEngine } from "./onebrain.js";
import { DoorwayLock } from "./doorway-lock.js";
import { PortTracker, portsOfLane, PORTS_PER_LANE, type PortSpec } from "./ports.js";
import { ZIP_FOLDERS, packZip, type ZipTree } from "./zip-halt.js";

export class LaneError extends Error {}

const NAME = /^[a-z0-9][a-z0-9_-]{0,39}$/;
/** The main Zip Loop and the doorway names are not lanes. */
const RESERVED = new Set(["zip-loop", "zip"]);
/** Every neuron is wired to every other, so lanes are bounded like doorways: 6 neurons each. */
export const MAX_LANES = 32;
/** One call's worth, the same limit as a doorway's. */
export const MAX_LANE_BYTES = 1 << 20;
/** Rounds the pump runs before letting anyone else queued for the engine have a turn. */
const ROUNDS_PER_HOLD = 2048;

/** Why this is not a usable lane name, or null when it is one. Checked before anything is added to the mesh. */
export function laneNameProblem(name: unknown): string | null {
  const key = String(name ?? "").trim().toLowerCase();
  if (!NAME.test(key)) return `"${String(name)}" is not a usable lane name (letters, digits, - and _, up to 40).`;
  if (RESERVED.has(key)) return `"${key}" is the built-in Zip Loop and cannot be a lane.`;
  return null;
}

/** What a lane is. */
export interface LaneInfo {
  name: string;
  /** Install order, 0 for the first. Fixes the lane's port numbers. */
  slot: number;
  /** Its place in the zip archive: `ports/<name>/`. */
  place: string;
  /** The net skill that brought it, if it came from one. */
  skill?: string;
  /** Six neuron ids: bit0In, bit1In, bit0Out, bit1Out, toggleIn, toggleOut. */
  neurons: number[];
  /** Its six ports, numbered from 10 up, with how many bits have gone through each. */
  ports: Array<PortSpec & { neuron: number; local: number; count: number; lastAt: number | null }>;
  bytesIn: number;
  bytesOut: number;
  /** Jobs it has in flight right now. */
  busy: number;
}

interface Lane {
  name: string;
  slot: number;
  place: string;
  skill?: string;
  neurons: number[];
  zip: ZipLoopInterface;
  use: PortTracker;
  bytesIn: number;
  bytesOut: number;
  busy: number;
}

type Job = SendJob | ReceiveJob;
interface JobBase { lane: Lane; done: boolean; fail: (e: unknown) => void }
interface SendJob extends JobBase { kind: "send"; bytes: Uint8Array; at: number; finish: (r: { bytes: number }) => void }
interface ReceiveJob extends JobBase { kind: "receive"; want: number; got: number[]; finish: (r: Uint8Array) => void }

/** Lets the event loop run between rounds, so a long job never freezes the server. */
const breathe = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

export class PortLanes {
  private readonly lanes = new Map<string, Lane>();
  private jobs: Job[] = [];
  private running = false;
  /** The most jobs one round has carried, for the report: more than 1 means lanes really did overlap. */
  private widestRound = 0;
  private rounds = 0;
  /** Never reused, so a detached lane's port numbers are not handed to the next one. */
  private nextSlot = 0;

  /**
   * @param engine  The mesh, or null while it has not been built.
   * @param lock    Shared with the main Zip Loop's feed, the doorways and the learner, so none of them settles the
   *                engine at the same moment as a round of lanes.
   */
  constructor(
    private readonly engine: () => HyperDimensionalEngine | null,
    private readonly lock: DoorwayLock = new DoorwayLock(),
  ) {}

  /**
   * Put a Zip Loop on six neurons that are already in the mesh. Attaching the same name to the same neurons again
   * is fine and changes nothing; the same name on other neurons is refused.
   * @param neurons bit0In, bit1In, bit0Out, bit1Out, toggleIn, toggleOut (the order doorways use).
   */
  attach(name: string, neurons: readonly number[], opts: { skill?: string } = {}): LaneInfo {
    const key = String(name ?? "").trim().toLowerCase();
    const problem = laneNameProblem(name);
    if (problem) throw new LaneError(problem);
    if (neurons.length !== PORTS_PER_LANE || !neurons.every(n => Number.isInteger(n) && n >= 0) || new Set(neurons).size !== neurons.length) {
      throw new LaneError(`A lane needs ${PORTS_PER_LANE} different neuron ids.`);
    }
    const have = this.lanes.get(key);
    if (have) {
      if (have.neurons.some((n, i) => n !== neurons[i])) throw new LaneError(`Lane "${key}" is already on other neurons.`);
      return this.info(key);
    }
    if (this.lanes.size >= MAX_LANES) throw new LaneError(`There are already ${MAX_LANES} lanes, the most the mesh will carry.`);
    const engine = this.engine();
    if (!engine) throw new LaneError("The mesh has not been built yet, so there is nothing to attach a lane to.");
    const [bit0In, bit1In, bit0Out, bit1Out, toggleIn, toggleOut] = neurons;
    const zip = new ZipLoopInterface(engine, { bit0In, bit1In, bit0Out, bit1Out, toggleIn, toggleOut });
    this.lanes.set(key, {
      name: key, slot: this.nextSlot++, place: `${ZIP_FOLDERS.ports}${key}/`, skill: opts.skill,
      neurons: [...neurons], zip, use: new PortTracker(), bytesIn: 0, bytesOut: 0, busy: 0,
    });
    return this.info(key);
  }

  /** Take a lane off (its neurons stay in the mesh). Refused while it has work in flight. */
  detach(name: string): boolean {
    const lane = this.lanes.get(String(name ?? "").trim().toLowerCase());
    if (!lane) return false;
    if (lane.busy > 0) throw new LaneError(`Lane "${lane.name}" is busy; wait for its work to finish.`);
    this.lanes.delete(lane.name);
    // Keep the others' numbers: a port number never changes, so a gap stays a gap.
    return true;
  }

  has(name: string): boolean { return this.lanes.has(String(name ?? "").trim().toLowerCase()); }

  list(): LaneInfo[] { return Array.from(this.lanes.keys(), n => this.info(n)).sort((a, b) => a.slot - b.slot); }

  get(name: string): LaneInfo | undefined {
    const key = String(name ?? "").trim().toLowerCase();
    return this.lanes.has(key) ? this.info(key) : undefined;
  }

  /** The port with this number among the lanes' ports (10 and up), or undefined. */
  portByNumber(port: number): (PortSpec & { lane: string; neuron: number }) | undefined {
    for (const info of this.list()) {
      const hit = info.ports.find(p => p.port === port);
      if (hit) return { ...hit, lane: info.name };
    }
    return undefined;
  }

  /** How the pump has been doing: rounds taken, and the most lanes one round carried. */
  stats(): { rounds: number; widestRound: number; pending: number } {
    return { rounds: this.rounds, widestRound: this.widestRound, pending: this.jobs.length };
  }

  /** Put raw bytes into a lane, one bit at a time, in turn with every other lane that has something to do. */
  send(name: string, bytes: Uint8Array): Promise<{ bytes: number }> {
    const lane = this.find(name);
    if (typeof lane === "string") return Promise.reject(new LaneError(lane));
    if (!(bytes instanceof Uint8Array)) return Promise.reject(new LaneError("Send bytes (a Uint8Array)."));
    if (bytes.length > MAX_LANE_BYTES) return Promise.reject(new LaneError(`That is ${bytes.length} bytes; one call may carry at most ${MAX_LANE_BYTES}.`));
    if (bytes.length === 0) return Promise.resolve({ bytes: 0 });
    return this.submit<{ bytes: number }>((finish, fail) => ({ kind: "send", lane, done: false, bytes, at: 0, finish, fail }));
  }

  /**
   * Read up to `count` bytes a lane's network is saying. Fewer come back when it stops sending, which is how it ends a
   * message. Read in turn with every other lane.
   */
  receive(name: string, count: number): Promise<Uint8Array> {
    const lane = this.find(name);
    if (typeof lane === "string") return Promise.reject(new LaneError(lane));
    if (!Number.isInteger(count) || count <= 0) return Promise.reject(new LaneError("Ask for a whole number of bytes, at least 1."));
    if (count > MAX_LANE_BYTES) return Promise.reject(new LaneError(`One call may read at most ${MAX_LANE_BYTES} bytes.`));
    return this.submit<Uint8Array>((finish, fail) => ({ kind: "receive", lane, done: false, want: count, got: [], finish, fail }));
  }

  /**
   * Give several lanes their work at once. Each entry may send, then read, on its own lane; all the lanes run together
   * and each entry's result comes back when ITS lane is done, whatever the others are still doing. One lane failing
   * does not stop the rest: its entry carries the error.
   */
  async run(work: Array<{ lane: string; send?: Uint8Array; receive?: number }>): Promise<Array<{ lane: string; sent: number; received?: Uint8Array; error?: string }>> {
    return Promise.all(work.map(async w => {
      try {
        const sent = w.send ? (await this.send(w.lane, w.send)).bytes : 0;
        const received = w.receive ? await this.receive(w.lane, w.receive) : undefined;
        return { lane: w.lane, sent, ...(received ? { received } : {}) };
      } catch (err) {
        return { lane: w.lane, sent: 0, error: err instanceof Error ? err.message : String(err) };
      }
    }));
  }

  /**
   * The places in a zip archive. Each lane takes the files of its own place (`ports/<lane>/...`) out of the tree, packs
   * just those (packZip, the same packing the main Zip Loop uses) and sends them; every lane with something in its
   * place works at once. Lanes with nothing in their place do nothing.
   */
  async sendPlaces(tree: ZipTree): Promise<Array<{ lane: string; place: string; files: number; bytes: number; error?: string }>> {
    const jobs = this.list().map(info => {
      const own = placeOf(tree, info.place);
      const files = Object.keys(own.files).length + Object.keys(own.binary ?? {}).length;
      return { info, own, files };
    }).filter(j => j.files > 0);
    return Promise.all(jobs.map(async ({ info, own, files }) => {
      const bytes = packZip(own);
      try {
        await this.send(info.name, bytes);
        return { lane: info.name, place: info.place, files, bytes: bytes.length };
      } catch (err) {
        return { lane: info.name, place: info.place, files, bytes: 0, error: err instanceof Error ? err.message : String(err) };
      }
    }));
  }

  // ---- the pump -----------------------------------------------------------------------------------------------

  /** The lane, or the sentence that says there is none: callers turn it into a rejected promise, never a throw. */
  private find(name: string): Lane | string {
    return this.lanes.get(String(name ?? "").trim().toLowerCase()) ?? `There is no lane "${name}".`;
  }

  private submit<T>(make: (finish: (r: T) => void, fail: (e: unknown) => void) => Job): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const job = make(resolve as never, reject);
      // Every byte is checked BEFORE the first bit goes in, exactly as ZipLoopInterface.sendBytes does, so a bad
      // byte cannot leave the mesh having heard half of a message.
      if (job.kind === "send") {
        for (let i = 0; i < job.bytes.length; i++) {
          const b = job.bytes[i];
          if (!Number.isInteger(b) || b < 0 || b > 255) { reject(new LaneError(`byte ${i} is ${String(b)}, expected an integer from 0 to 255`)); return; }
        }
      }
      job.lane.busy++;
      this.jobs.push(job);
      this.kick();
    });
  }

  private kick(): void {
    if (this.running) return;
    this.running = true;
    // A throw inside a round fails that job only (see step); nothing here can reject for the others.
    void this.lock.run(() => this.drain());
  }

  private async drain(): Promise<void> {
    let held = 0;
    try {
      while (this.jobs.length > 0 && held < ROUNDS_PER_HOLD) {
        const round = this.jobs.slice();
        this.rounds++;
        this.widestRound = Math.max(this.widestRound, new Set(round.map(j => j.lane.name)).size);
        for (const job of round) this.step(job);
        this.jobs = this.jobs.filter(j => !j.done);
        held++;
        await breathe();
      }
    } finally {
      // Cleared in the same breath as the last check, so a job submitted right after can start a new pump.
      this.running = false;
      if (this.jobs.length > 0) this.kick(); // queues behind anyone else waiting for the engine
    }
  }

  /** One turn for one job: one bit in, or one byte out. */
  private step(job: Job): void {
    try {
      if (job.kind === "send") {
        const byte = job.bytes[job.at >> 3];
        job.lane.zip.sendBit(((byte >> (7 - (job.at & 7))) & 1) as 0 | 1);
        job.at++;
        if (job.at >= job.bytes.length * 8) {
          job.lane.zip.learnFromEvent(); // the whole message has arrived: this is the event
          job.lane.bytesIn += job.bytes.length;
          job.lane.use.recordBytes("in", job.bytes);
          this.complete(job);
          job.finish({ bytes: job.bytes.length });
        }
      } else {
        const byte = job.lane.zip.nextOutputByte();
        if (byte === null) {
          this.complete(job);
          job.finish(Uint8Array.from(job.got)); // the network stopped sending: that is the end of its message
        } else {
          job.got.push(byte);
          if (job.got.length >= job.want) {
            this.complete(job);
            job.finish(Uint8Array.from(job.got));
          }
        }
        if (job.done) {
          const out = Uint8Array.from(job.got);
          job.lane.bytesOut += out.length;
          job.lane.use.recordBytes("out", out);
        }
      }
    } catch (err) {
      this.complete(job);
      job.fail(err);
    }
  }

  private complete(job: Job): void {
    if (job.done) return;
    job.done = true;
    job.lane.busy = Math.max(0, job.lane.busy - 1);
  }

  private info(name: string): LaneInfo {
    const lane = this.lanes.get(name)!;
    const use = new Map(lane.use.snapshot().map(a => [a.port, a]));
    const ports = portsOfLane(lane.slot, lane.neurons).map(p => ({
      ...p, count: use.get(p.local)?.count ?? 0, lastAt: use.get(p.local)?.lastAt ?? null,
    }));
    return { name: lane.name, slot: lane.slot, place: lane.place, skill: lane.skill, neurons: [...lane.neurons], ports, bytesIn: lane.bytesIn, bytesOut: lane.bytesOut, busy: lane.busy };
  }
}

/** The part of a tree that lives under one place (a folder prefix such as `ports/mic/`). */
export function placeOf(tree: ZipTree, place: string): ZipTree {
  const pick = (m: Record<string, string> | undefined): Record<string, string> =>
    Object.fromEntries(Object.entries(m ?? {}).filter(([path]) => path.startsWith(place)));
  const files = pick(tree.files);
  const binary = pick(tree.binary);
  return Object.keys(binary).length > 0 ? { files, binary } : { files };
}
