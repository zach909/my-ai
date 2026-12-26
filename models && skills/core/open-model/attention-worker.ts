/**
 * One attention helper (attention-pool.ts): sleeps on the shared control block, and when woken takes the job that
 * was posted to it and works out (piece, head) pairs until none are left.
 */
import { receiveMessageOnPort, workerData, type MessagePort } from "node:worker_threads";
import { ACTRL } from "./attention-pool.js";
import { MlaScratch, mlaHead, type MlaJob } from "./mla-heads.js";
import { waitForJob } from "./pool.js";

const { ctrl, port } = workerData as { ctrl: Int32Array; port: MessagePort };
const scratch = new MlaScratch();
let seen = Atomics.load(ctrl, ACTRL.GEN);
Atomics.add(ctrl, ACTRL.READY, 1);
Atomics.notify(ctrl, ACTRL.READY);

for (;;) {
  seen = waitForJob(ctrl, ACTRL.GEN, seen);
  if (Atomics.load(ctrl, ACTRL.STOP)) break;
  try {
    // The job was posted before the wake-up; it can take a moment to show on this side. Older ones (a wake-up this
    // thread slept through) are passed over.
    let job: MlaJob | null = null;
    for (let spins = 0; !job && spins < 200000; spins++) {
      const got = receiveMessageOnPort(port) as { message: { gen: number; job: MlaJob } } | undefined;
      if (got && got.message.gen === seen) job = got.message.job;
    }
    if (job) {
      const count = ctrl[ACTRL.COUNT];
      for (;;) {
        const k = Atomics.add(ctrl, ACTRL.NEXT, 1);
        if (k >= count) break;
        mlaHead(job, Math.floor(k / job.H), k % job.H, scratch);
      }
    }
  } catch (err) {
    Atomics.add(ctrl, ACTRL.FAILED, 1);
    console.error(`attention helper: ${(err as Error).message}`);
  } finally {
    // Always report done: the main thread takes any pair a helper did not.
    if (Atomics.sub(ctrl, ACTRL.PENDING, 1) === 1) Atomics.notify(ctrl, ACTRL.PENDING);
  }
}
