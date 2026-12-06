/**
 * node:worker_threads for the phone. The phone's JavaScript engine has no threads to start, and the only thing that
 * starts one is the open model (models && skills/core/open-model/), which is a computer feature: starting a Worker
 * here fails with a clear message, the open model reports itself as failed, and chat answers through the Zip Loop.
 */
export class Worker {
  constructor(_file: string, _opts?: unknown) {
    throw new Error('threads are not available on the phone (the open model runs on a computer)');
  }
}
export const isMainThread = true;
export const parentPort = null;
export const workerData = undefined;
export default { Worker, isMainThread, parentPort, workerData };
