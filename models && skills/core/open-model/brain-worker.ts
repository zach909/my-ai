/**
 * The thread the open model runs in (open-brain.ts starts it), so a reply
 * that takes seconds never blocks the app's own event loop.
 *
 * Messages in:  { type: "convert", id, gguf, dir, source }
 *               { type: "load", dir, threads, maxContext }
 *               { type: "chat", id, turns, options }
 *               { type: "score", id, text }
 * Messages out: { type: "loaded", info } | { type: "text", id, text }
 *               { type: "done", id, result } | { type: "error", id?, message }
 *
 * `cancel` (a shared Int32Array from workerData) holds the id of a request
 * to stop; the model checks it between pieces.
 */
import { parentPort, workerData } from "node:worker_threads";
import { OpenModel, type SampleOptions } from "./model.js";
import { chatIds, cleanReply, type ChatTurn } from "./chat-format.js";
import { convertGgufToText } from "./text-weights.js";

const cancel = (workerData as { cancel: Int32Array }).cancel;
let model: OpenModel | null = null;

parentPort!.on("message", (msg: { type: string; id?: number; [k: string]: unknown }) => {
  try {
    if (msg.type === "convert") {
      convertGgufToText(msg.gguf as string, msg.dir as string, msg.source as string, (line) => parentPort!.postMessage({ type: "text", id: msg.id, text: line }));
      parentPort!.postMessage({ type: "done", id: msg.id, result: { dir: msg.dir } });
      return;
    }
    if (msg.type === "load") {
      model?.close();
      const t0 = Date.now();
      model = new OpenModel(msg.dir as string, { threads: msg.threads as number | undefined, maxContext: msg.maxContext as number | undefined });
      parentPort!.postMessage({
        type: "loaded",
        info: { name: model.config.name, kernel: model.kernelKind, threads: model.threads, memoryMB: Math.round(model.memoryBytes / 2 ** 20), loadMs: Date.now() - t0, maxContext: model.maxContext },
      });
      return;
    }
    if (!model) throw new Error("open model is not loaded");
    if (msg.type === "chat") {
      const id = msg.id!;
      const o = (msg.options ?? {}) as SampleOptions & { deadline?: number; think?: boolean };
      const ids = chatIds(model.pieces, msg.turns as ChatTurn[], { think: o.think });
      const result = model.generate(ids, {
        ...o,
        onText: (text) => parentPort!.postMessage({ type: "text", id, text }),
        shouldStop: () => Atomics.load(cancel, 0) === id || (typeof o.deadline === "number" && Date.now() > o.deadline),
      });
      parentPort!.postMessage({ type: "done", id, result: { ...result, text: cleanReply(result.text) } });
      return;
    }
    if (msg.type === "score") {
      parentPort!.postMessage({ type: "done", id: msg.id, result: model.score(msg.text as string) });
      return;
    }
    throw new Error(`unknown message ${msg.type}`);
  } catch (err) {
    parentPort!.postMessage({ type: "error", id: msg.id, message: err instanceof Error ? err.message : String(err) });
  }
});
