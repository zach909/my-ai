/**
 * The thread the open model runs in (open-brain.ts starts it), so a reply
 * that takes seconds never blocks the app's own event loop.
 *
 * Messages in:  { type: "convert", id, gguf, dir, source }
 *               { type: "load", dir, threads, maxContext }
 *               { type: "chat", id, turns, options }
 *               { type: "score", id, text }
 *               { type: "netskill-make", id, name, about, notes }   the model makes a net skill from notes
 *               { type: "netskills", id }                          list them
 *               { type: "netskill-switch", id, name, enabled }
 *               { type: "shared-receive", id, model }                skills others shared on GitHub, checked here first
 * Messages out: { type: "loaded", info } | { type: "text", id, text }
 *               { type: "done", id, result } | { type: "error", id?, message }
 *
 * `cancel` (a shared Int32Array from workerData) holds the id of a request
 * to stop; the model checks it between pieces.
 */
import { parentPort, workerData } from "node:worker_threads";
import { OpenModel, type SampleOptions } from "./model.js";
import { chatIds, cleanReply, flattenToolTurns, type ChatTurn } from "./chat-format.js";
import { convertGgufToText, isModelFolder } from "./text-weights.js";
import { KimiLinearModel } from "./kimi-model.js";
import { CHAT_END, chatBytes, openZipKimi, translatorSkillOn } from "./zip-translator.js";
import { receiveSharedSkills } from "./shared-learning.js";
import { attachNetSkills, installTranslatorSkills, listNetSkills, makeSkillFromNotes, setNetSkillEnabled } from "./net-skills.js";

const cancel = (workerData as { cancel: Int32Array }).cancel;
let model: OpenModel | null = null;
let modelDir = "";

function skillList() {
  return model ? (model.netSkills as Array<{ info?: { name: string; enabled: boolean; about: string; baseLoss: number; skillLoss: number; made: string }; opened?: number }>).map((s) => ({ ...s.info, opened: s.opened ?? 0 })) : [];
}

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
      const o = { threads: msg.threads as number | undefined, maxContext: msg.maxContext as number | undefined };
      // A folder of Kimi's own files (config.json + tiktoken.model) runs on kimi-model.ts.
      model = isModelFolder(msg.dir as string) ? new OpenModel(msg.dir as string, o) : (new KimiLinearModel(msg.dir as string, o) as unknown as OpenModel);
      modelDir = msg.dir as string;
      // the zip translator's net skills, one on each side of Kimi (no change until trained)
      if ((model as unknown) instanceof KimiLinearModel && translatorSkillOn(modelDir)) installTranslatorSkills(modelDir, model.config.dim);
      attachNetSkills(model, modelDir);
      parentPort!.postMessage({
        type: "loaded",
        info: { name: model.config.name, netSkills: model.netSkills.length, kernel: model.kernelKind, threads: model.threads, memoryMB: Math.round(model.memoryBytes / 2 ** 20), loadMs: Date.now() - t0, maxContext: model.maxContext },
      });
      return;
    }
    if (!model) throw new Error("open model is not loaded");
    if (msg.type === "chat") {
      const id = msg.id!;
      const o = (msg.options ?? {}) as SampleOptions & { deadline?: number; think?: boolean };
      // The translator net skill on: Kimi hears bytes and answers in bytes (zip-translator.ts).
      if (model instanceof KimiLinearModel && translatorSkillOn(modelDir)) {
        const t0 = Date.now(), dec = new TextDecoder();
        let chunks = 0;
        const out = openZipKimi(model, modelDir).reply(chatBytes(flattenToolTurns(msg.turns as ChatTurn[])), {
          maxBytes: (o.maxTokens ?? 300) * 4,
          temperature: o.temperature,
          stop: [CHAT_END],
          onBytes: (b) => { chunks++; parentPort!.postMessage({ type: "text", id, text: dec.decode(b, { stream: true }) }); },
          shouldStop: () => Atomics.load(cancel, 0) === id || (typeof o.deadline === "number" && Date.now() > o.deadline),
        });
        const text = new TextDecoder().decode(out);
        parentPort!.postMessage({ type: "done", id, result: { text: cleanReply(text), promptTokens: 0, reusedTokens: 0, newTokens: chunks, prefillMs: 0, decodeMs: Date.now() - t0, stoppedBy: "end" } });
        return;
      }
      const own = (model as unknown as { chatIds?: (t: ChatTurn[]) => number[] }).chatIds;
      const ids = own ? own.call(model, flattenToolTurns(msg.turns as ChatTurn[])) : chatIds(model.pieces, msg.turns as ChatTurn[], { think: o.think });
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
    if (msg.type === "shared-receive") {
      const id = msg.id!;
      receiveSharedSkills(model, modelDir, msg.model as string, { log: (line) => parentPort!.postMessage({ type: "text", id, text: line + "\n" }) })
        .then((result) => parentPort!.postMessage({ type: "done", id, result }))
        .catch((err) => parentPort!.postMessage({ type: "error", id, message: err instanceof Error ? err.message : String(err) }));
      return;
    }
    if (msg.type === "netskills") {
      parentPort!.postMessage({ type: "done", id: msg.id, result: skillList() });
      return;
    }
    if (msg.type === "netskill-switch") {
      const ok = setNetSkillEnabled(modelDir, msg.name as string, msg.enabled as boolean);
      attachNetSkills(model, modelDir);
      parentPort!.postMessage({ type: "done", id: msg.id, result: { ok, skills: skillList() } });
      return;
    }
    if (msg.type === "netskill-make") {
      const lines: string[] = [];
      const r = makeSkillFromNotes(model, modelDir, { name: msg.name as string, about: msg.about as string | undefined, notes: msg.notes as string[] }, {
        log: (line) => { lines.push(line); parentPort!.postMessage({ type: "text", id: msg.id, text: line + "\n" }); },
      });
      parentPort!.postMessage({ type: "done", id: msg.id, result: { installed: r.kept, baseLoss: r.baseLoss, finalLoss: r.finalLoss, rounds: r.rounds, questions: r.questions, log: lines, skills: listNetSkills(modelDir).map((s) => s.info) } });
      return;
    }
    throw new Error(`unknown message ${msg.type}`);
  } catch (err) {
    parentPort!.postMessage({ type: "error", id: msg.id, message: err instanceof Error ? err.message : String(err) });
  }
});
