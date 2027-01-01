/**
 * The thread the open model runs in (open-brain.ts starts it), so a reply
 * that takes seconds never blocks the app's own event loop.
 *
 * Messages in:  { type: "convert", id, gguf, dir, source }
 *               { type: "load", dir, threads, maxContext }
 *               { type: "chat", id, turns, options }
 *               { type: "chat-many", id, items: [{ id, turns, options }] }   several AIs' replies written together (batch-decode.ts);
 *                                                                    "text"/"done" come per item id, then "done" for id
 *               { type: "score", id, text }
 *               { type: "predict-next", id, reply, options }         what the person says next, read on from the reply just written (core/bun-loop.ts);
 *                                                                    null when that conversation is not the one held any more
 *               { type: "draw-out", id, reply, options }             the old part of that conversation, written out by the model that holds it, to go in
 *                                                                    instead of it from the next message on (draw-out.ts); null when that is not cheaper
 *               { type: "netskill-make", id, name, about, notes }   the model makes a net skill from notes
 *               { type: "netskills", id }                          list them
 *               { type: "memory-write", id, note }                 one note into the memory skill (memory-skill.ts)
 *               { type: "memory-forget", id, note }                one note out of it again; no note: all of them
 *               { type: "netskill-switch", id, name, enabled }
 *               { type: "ai-connect", id, name }                   connect one of the repo's own AIs to Kimi (ai-connect.ts)
 *               { type: "shared-receive", id, model }                skills others shared on GitHub, checked here first
 *               { type: "research-check", id, question }             the research skill: does this need looking up?
 *               { type: "feature-tools", id, text, names }         the feature net skills pick the tools to offer (feature-skills.ts)
 *               { type: "feature-grow", id, name, tools, about, examples }   a made tool grows a feature skill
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
import { CHAT_END, chatBytes, openZipKimi, translatorOn } from "./zip-translator.js";
import { openKimiMemory, rememberExchange } from "./kimi-memory.js";
import { thinkThenReply, thinkingOn } from "./kimi-thinking.js";
import { loopFor } from "./loop-skill.js";
import { kimiBrain, loadLoopNeurons } from "./loop-neurons.js";
import { YES, type LoopView } from "../command-loop.js";
import { aiSkillOn } from "../ai-skill-switch.js";
import { CommandGate, HEAR, SAY, commandIoOn, commandTurns, kimiBytesOn, readProgram, sayStream, type Gated } from "./command-io.js";
import { onlyCode, type TwoDoors } from "./only-code.js";
import { onlyBunLoop } from "../runtime.js";
import { loadResearchSkill, questionStates } from "./research-skill.js";
import { receiveSharedSkills } from "./shared-learning.js";
import { DRAWN_PIECES, DRAW_ASK, DrawnOut, drawOutOn, fitTurns, oldTurns, wholeDrawing, worthDrawing } from "./draw-out.js";
import { applyReplyEdits, liveEditOn, EDIT_RULES } from "../live-unzip.js";

/** With NEUROCLAW_LIVE_EDIT=on the AI may change what it already wrote (live-unzip.ts LiveReply); the reply sent has its edits made. */
const finish = (text: string): string => (liveEditOn() ? applyReplyEdits(cleanReply(text)) : cleanReply(text));
/** The same for the words of a reply in command code. */
const edited = (text: string): string => (liveEditOn() ? applyReplyEdits(text) : text).trim();
const withEditRules = (turns: ChatTurn[]): ChatTurn[] => {
  if (!liveEditOn()) return turns;
  const i = turns.findIndex((t) => t.role === "system");
  return i >= 0 ? turns.map((t, k) => (k === i ? { ...t, content: `${t.content}\n\n${EDIT_RULES}` } : t)) : [{ role: "system", content: EDIT_RULES }, ...turns];
};
import { attachNetSkills, listNetSkills, makeSkillFromNotes, setNetSkillEnabled } from "./net-skills.js";
import { featureSkillsFile, featureSkillsOn, loadFeatureSkills, requestFeatures, saveFeatureSkills, type StateModel } from "./feature-skills.js";
import { forgetAll, loadMemorySkill, memorySkillOn, MemorySkill, remember, remindOf, saveMemorySkill } from "./memory-skill.js";
import { loadThinkingSkill, saveThinkingSkill, thinkingChooses } from "./thinking-skill.js";
import { connectAiSkill, hearAiSkills } from "./ai-connect.js";
import { appendFileSync, mkdirSync } from "node:fs";
import { ByteKimi, byteNetsOn, chatHeard, hasByteNets, loadByteNets } from "./byte-nets.js";
import path from "node:path";

const cancel = (workerData as { cancel: Int32Array }).cancel;
/**
 * The person's time limit for the reply being written (pace.ts), shared with open-brain.ts so it can change while
 * the reply is written: [request id, when it must be done (ms since 1970), 0 = no limit].
 */
const limit = (workerData as { limit?: Float64Array }).limit ?? new Float64Array(2);
const limitFor = (id: number) => (): number | null => (limit[0] === id && limit[1] > 0 ? limit[1] : null);
const pastDue = (id: number, deadline: number | undefined): boolean => {
  const now = Date.now(), at = limitFor(id)();
  return (typeof deadline === "number" && now > deadline) || (at !== null && now >= at);
};
/** How many single bytes a piece is worth, about: a limit in pieces becomes this many times longer in bytes. */
const BYTES_A_PIECE = 4;
/** What one reply in command code needs (command-io.ts): the gate that lets only command code out. */
function gated(names: string[]): Gated {
  return { gate: new CommandGate(names), ...(kimiBytesOn("out") ? { only: new Set(model!.pieces.bytePieces) } : {}) };
}
const inPieces = (n: number): number => (kimiBytesOn("out") ? n * BYTES_A_PIECE : n);
/** The pieces of a conversation written as command code. */
function commandIds(turns: ChatTurn[]): number[] {
  const own = (model as unknown as { chatIds?: (t: ChatTurn[], bytes?: boolean) => number[] }).chatIds;
  const code = commandTurns(turns);
  return own ? own.call(model, code, kimiBytesOn("in")) : chatIds(model!.pieces, code, { bytes: kimiBytesOn("in") });
}

let model: OpenModel | null = null;
let modelDir = "";
/** Kimi through its byte ear and mouth, made once (byte-nets.ts). */
let byteKimi: ByteKimi | null = null;
/** The reply the held conversation ends with, and how many pieces were held then ("predict-next" reads on from it). */
let held: { reply: string; pieces: number } | null = null;

/** What was drawn out of long conversations (draw-out.ts, NEUROCLAW_DRAW_OUT=on), and what the sum about the next one needs. */
let drawnOut = new DrawnOut();
/** The held conversation as it came in, with the reply it ends with. */
let heldTurns: ChatTurn[] = [];
const seen = { readMs: 0, writeMs: 0, rereads: 0, share: 0.3, covers: 0 };

/** How many pieces a conversation is when it goes in. */
function piecesOf(turns: ChatTurn[]): number {
  return (commandIoOn() ? commandIds(turns) : (model as unknown as KimiLinearModel).chatIds(flattenToolTurns(turns))).length;
}
const roomFor = (maxTokens: number): number => model!.maxContext - ((model as unknown as KimiLinearModel).memoryIds?.length ?? 0) - inPieces(maxTokens) - 160; // (the memory skill's notes go beside the message)

/** Milliseconds to read a piece before this computer has shown its own speed (4 slow cores: 240). */
const READ_GUESS_MS = 250;
/**
 * The conversation as Kimi gets it: what was drawn out where the old turns were, and never more than fits, or than can
 * be read in half the time the reply has (a long chat opened again took its whole 5 minutes to read and got no answer).
 */
function withDrawn(turns: ChatTurn[], maxTokens: number, due: number | null): { turns: ChatTurn[]; covers: number } {
  const kimi = model as unknown;
  if (!drawOutOn() || !(kimi instanceof KimiLinearModel)) return { turns, covers: 0 };
  const d = drawnOut.apply(turns), ids = commandIoOn() ? commandIds(d.turns) : kimi.chatIds(flattenToolTurns(d.turns));
  const inTime = due === null ? Infinity : Math.max(0, due - Date.now()) / 2 / (seen.readMs || READ_GUESS_MS);
  const room = kimi.toRead(ids) > inTime ? Math.min(roomFor(maxTokens), inTime) : roomFor(maxTokens);
  return { turns: fitTurns(d.turns, room, piecesOf, d.covers > 0), covers: d.covers };
}

/** After a reply: how fast this computer reads and writes, and whether the old turns had to be read again. */
function noticeCost(turns: ChatTurn[], covers: number, reply: string, r: { promptTokens: number; reusedTokens: number; newTokens: number; prefillMs: number; decodeMs: number }): void {
  if (!drawOutOn()) return;
  heldTurns = [...turns, { role: "assistant", content: reply }];
  const read = r.promptTokens - r.reusedTokens;
  if (read >= 16) seen.readMs = r.prefillMs / read;
  if (r.newTokens >= 4) seen.writeMs = r.decodeMs / r.newTokens;
  // The first message after a drawing reads what came out: that is part of its price already.
  if (turns.length > 4 && covers === seen.covers) seen.rereads = 0.8 * seen.rereads + (read > r.promptTokens / 2 ? 0.2 : 0);
  seen.covers = covers;
}

/** Kimi writes out the conversation it holds, when that is cheaper than keeping its old turns as they are. */
function drawHeld(shouldStop: () => boolean): { covers: number; before: number; after: number; text: string; ms: number; stoppedBy: string } | null {
  const kimi = model as unknown;
  if (!drawOutOn() || !(kimi instanceof KimiLinearModel) || kimiBytesOn("out") || !seen.readMs || !seen.writeMs) return null;
  const n = heldTurns[0]?.role === "system" ? 1 : 0, covers = oldTurns(heldTurns.slice(n));
  if (!covers) return null;
  const now = drawnOut.apply(heldTurns).turns, tail = [...heldTurns.slice(0, n), ...heldTurns.slice(n + covers)];
  const rest = piecesOf(tail), old = piecesOf(now) - rest;
  const growth = (rest - piecesOf(heldTurns.slice(0, n))) / Math.max(1, tail.filter((t) => t.role === "user").length);
  if (!worthDrawing({ ...seen, old, rest, growth, room: roomFor(512), drawn: Math.min(DRAWN_PIECES, Math.ceil(old * seen.share)) }).worth) return null;
  const t0 = Date.now(), code = commandIoOn();
  const ask: ChatTurn[] = [{ role: "system", content: "" }, { role: "user", content: DRAW_ASK }];
  const ids = code ? commandIds(ask) : kimi.chatIds(ask);
  // From the end of the instructions on: the mark that closes the reply held now, the question, and the start of an answer.
  const r = kimi.readOn(ids.slice(ids.indexOf(kimi.pieces.idOf("<|im_end|>"))), { maxTokens: DRAWN_PIECES, temperature: 0, ...(code ? { gated: gated([SAY]) } : {}), shouldStop });
  if (!r) return null;
  const said = (code ? readProgram(r.text).text : cleanReply(r.text)).trim(), text = said && wholeDrawing(heldTurns.slice(n, n + covers), said);
  const after = piecesOf([{ role: "assistant", content: text }]) - piecesOf([]);
  const done = { covers, before: old, after, text, ms: Date.now() - t0, stoppedBy: r.stoppedBy };
  if (r.stoppedBy === "stopped") return done;
  seen.share = Math.min(1, after / old);
  // Cut off at the limit, or no shorter than what it stands for: the old turns stay as they are.
  if (r.stoppedBy !== "end" || !text || after >= old) return null;
  drawnOut.keep(heldTurns, covers, text);
  return done;
}

/** The memory skill of the loaded Kimi (memory-skill.ts), when there is one and it is not turned off. */
let memory: MemorySkill | null = null;
function attachSkills(): void {
  attachNetSkills(model!, modelDir);
  memory = (model as unknown) instanceof KimiLinearModel && memorySkillOn() ? loadMemorySkill(modelDir, model!.config.dim) : null;
}

/** The chat as Kimi hears it: next to the last message, what the memory skill opened on the person's words (`asked`; the app's own questions have none). */
function withMemory(turns: ChatTurn[], asked: unknown): ChatTurn[] {
  const kimi = model as unknown;
  if (!memory || typeof asked !== "string" || !(kimi instanceof KimiLinearModel)) return turns;
  try { return remindOf(turns, memory.recall(kimi, asked)); }
  catch (err) { console.warn(`[memory skill] not asked: ${(err as Error).message}`); return turns; }
}

/** The memory and the thinking skill are switched in their own files. */
function switchOwnSkill(name: string, on: boolean): boolean {
  const s = name === "thinking" ? loadThinkingSkill(modelDir) : null;
  if (s) { s.enabled = on; saveThinkingSkill(modelDir, s); return true; }
  const m = name === "memory" ? loadMemorySkill(modelDir, model!.config.dim) : null;
  if (m) { m.enabled = on; saveMemorySkill(modelDir, m); return true; }
  return false;
}

/** The thinking skill (NEUROCLAW_KIMI_THINK=auto): should Kimi think before it answers this? */
function thinkFirst(kimi: KimiLinearModel, turns: ChatTurn[], id: number, deadline: number | undefined): boolean {
  // Someone who set a time limit wants the answer by then; thinking would take about half of it.
  if (!thinkingChooses() || typeof deadline === "number" || limitFor(id)() !== null) return false;
  const skill = loadThinkingSkill(modelDir);
  if (!skill?.enabled || skill.w.length !== kimi.config.dim) return false;
  const h = kimi.stateAfter(kimi.chatIds(flattenToolTurns(turns)), () => Atomics.load(cancel, 0) === id);
  return h !== null && skill.opens(h);
}

function skillList() {
  const t = modelDir ? loadThinkingSkill(modelDir) : null;
  const thinking: Array<{ name: string; enabled: boolean; about: string; baseLoss: number; skillLoss: number; made: string; opened: number }> = t ? [{ name: "thinking", enabled: t.enabled, about: t.about, baseLoss: 0, skillLoss: 0, made: "", opened: 0 }] : [];
  const own = memory ? [...thinking, { ...memory.info, opened: memory.opened }] : thinking;
  return model ? own.concat((model.netSkills as Array<{ info?: { name: string; enabled: boolean; about: string; baseLoss: number; skillLoss: number; made: string }; opened?: number }>).map((s) => ({ ...s.info!, opened: s.opened ?? 0 }))) : [];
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
      if (onlyBunLoop() && (model as unknown) instanceof KimiLinearModel) onlyCode(model as unknown as TwoDoors, gated, inPieces);
      modelDir = msg.dir as string;
      attachSkills();
      drawnOut = new DrawnOut();
      Object.assign(seen, { readMs: 0, writeMs: 0, rereads: 0, share: 0.3, covers: 0 });
      // Kimi's built-in memory snapshot (kimi-memory.ts; NEUROCLAW_KIMI_SNAPSHOT=off for none).
      const remembered = (model as unknown) instanceof KimiLinearModel ? openKimiMemory(model as unknown as KimiLinearModel, modelDir) : 0;
      parentPort!.postMessage({
        type: "loaded",
        info: { name: model.config.name, netSkills: model.netSkills.length, kernel: model.kernelKind, threads: model.threads, memoryMB: Math.round(model.memoryBytes / 2 ** 20), loadMs: Date.now() - t0, maxContext: model.maxContext, memoryPieces: remembered },
      });
      return;
    }
    if (!model) throw new Error("open model is not loaded");
    // Anything that reads something else leaves another conversation held.
    if (msg.type !== "predict-next" && msg.type !== "draw-out" && msg.type !== "netskills") { held = null; heldTurns = []; }
    if (msg.type === "chat-many") {
      chatMany(msg.id!, msg.items as Array<{ id: number; turns: ChatTurn[]; options?: Record<string, unknown> }>);
      return;
    }
    if (msg.type === "chat") {
      chatOne(msg.id!, msg.turns as ChatTurn[], (msg.options ?? {}) as Record<string, unknown>);
      return;
    }
    const mine = held !== null && held.reply !== "" && String(msg.reply ?? "").startsWith(held.reply) && model.heldPieces === held.pieces;
    if (msg.type === "draw-out") {
      parentPort!.postMessage({ type: "done", id: msg.id, result: mine ? drawHeld(() => Atomics.load(cancel, 0) === msg.id) : null });
      return;
    }
    if (msg.type === "predict-next") {
      const o = (msg.options ?? {}) as SampleOptions & { deadline?: number };
      // In command code a guess is hear(`...`): what the person's next message would come in as.
      const code = commandIoOn();
      const r = !mine ? null : model.lookAhead({
        maxTokens: code ? inPieces((o.maxTokens ?? 24) + 6) : o.maxTokens ?? 24, ...(code ? { gated: gated([HEAR]) } : {}), temperature: o.temperature ?? 0,
        shouldStop: () => Atomics.load(cancel, 0) === msg.id || (typeof o.deadline === "number" && Date.now() > o.deadline),
      });
      // A guess cut off part way (the person wrote, or the time was up) is no guess.
      parentPort!.postMessage({ type: "done", id: msg.id, result: r && { ...r, text: code ? readProgram(r.text).text : cleanReply(r.text) } });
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
    if (msg.type === "research-check") {
      // The research skill (research-skill.ts): one neuron on Kimi's state after reading the question.
      const skill = loadResearchSkill(modelDir);
      const own = model as unknown as { chatIds?: (t: ChatTurn[]) => number[] };
      if (!skill || !own.chatIds || skill.w.length !== model.config.dim) { parentPort!.postMessage({ type: "done", id: msg.id, result: null }); return; }
      const { states, from } = questionStates(model as unknown as Parameters<typeof questionStates>[0], String(msg.question ?? "").slice(0, 2000));
      const p = skill.p(states, from);
      parentPort!.postMessage({ type: "done", id: msg.id, result: { p, fire: p >= skill.threshold } });
      return;
    }
    if (msg.type === "feature-tools") {
      // Only with NEUROCLAW_FEATURE_SKILLS=on and skills taught on this model; otherwise every tool is offered (null).
      const fs = featureSkillsOn() ? loadFeatureSkills(modelDir) : null;
      const names = msg.names as string[];
      if (!fs || fs.source !== "kimi") { parentPort!.postMessage({ type: "done", id: msg.id, result: null }); return; }
      const woke = fs.wake(requestFeatures(model as unknown as StateModel, String(msg.text ?? "").slice(0, 2000), fs.layer, fs.code));
      parentPort!.postMessage({ type: "done", id: msg.id, result: { woke, tools: fs.toolsFor(woke, names) } });
      return;
    }
    if (msg.type === "loop-look" || msg.type === "loop-write") {
      // One step of a command loop (command-loop.ts): each command neuron's yes, or what goes into the command that got it.
      const kimi = model as unknown;
      if (!(kimi instanceof KimiLinearModel)) throw new Error("command loops need Kimi");
      const taught = loadLoopNeurons(modelDir), neurons = taught?.inputs === kimi.config.dim && aiSkillOn("command-loop") ? taught : null;
      const view = msg.view as LoopView, stop = () => Atomics.load(cancel, 0) === msg.id;
      const brain = kimiBrain(kimi, neurons, stop);
      const run = msg.type === "loop-look"
        ? brain.look(view).then(async (yes) => {
          const answers = Object.fromEntries(view.ring.map((c) => [c.name, yes(c.name)])), said = view.ring.find((c) => answers[c.name] >= YES);
          // Without taught neurons Kimi wrote the whole command already; it is not asked for the words again.
          return { yes: answers, ...(!neurons && said ? { input: await brain.write(view, said) } : {}) };
        })
        : brain.write(view, view.ring.find((c) => c.name === msg.command)!);
      run.then((result) => parentPort!.postMessage({ type: "done", id: msg.id, result }))
        .catch((err) => parentPort!.postMessage({ type: "error", id: msg.id, message: err instanceof Error ? err.message : String(err) }));
      return;
    }
    if (msg.type === "feature-grow") {
      // A tool the AI made grows a skill: untaught (always awake) until the next teaching run; its examples are kept for that run.
      const file = featureSkillsFile(modelDir);
      const name = `made-${String(msg.name).replace(/_/g, "-")}`;
      const fs = loadFeatureSkills(modelDir);
      let grew = false;
      if (fs) { grew = fs.grow({ name, tools: [String(msg.name)], about: String(msg.about ?? "") }); if (grew) saveFeatureSkills(modelDir, fs); }
      mkdirSync(path.dirname(file), { recursive: true });
      appendFileSync(path.join(path.dirname(file), "made-tools.jsonl"), JSON.stringify({ name: msg.name, description: msg.about, examples: msg.examples }) + "\n");
      parentPort!.postMessage({ type: "done", id: msg.id, result: { grew, skill: name } });
      return;
    }
    if (msg.type === "netskills") {
      parentPort!.postMessage({ type: "done", id: msg.id, result: skillList() });
      return;
    }
    if (msg.type === "netskill-switch") {
      const ok = switchOwnSkill(msg.name as string, msg.enabled as boolean) || setNetSkillEnabled(modelDir, msg.name as string, msg.enabled as boolean);
      attachSkills();
      parentPort!.postMessage({ type: "done", id: msg.id, result: { ok, skills: skillList() } });
      return;
    }
    if (msg.type === "memory-write" || msg.type === "memory-forget") {
      const kimi = model as unknown;
      if (!(kimi instanceof KimiLinearModel)) throw new Error("the memory skill needs Kimi");
      const memory = loadMemorySkill(modelDir, kimi.config.dim) ?? new MemorySkill(kimi.config.dim);
      const note = String(msg.note ?? "");
      let neurons = 0, forgot = false;
      const stop = () => Atomics.load(cancel, 0) === msg.id;
      const outer = kimi.stopAsked;
      try {
        if (msg.type === "memory-forget") {
          if (note) { forgot = memory.forget(note); if (forgot) saveMemorySkill(modelDir, memory); } else { forgetAll(modelDir); forgot = true; }
        } else {
          kimi.stopAsked = stop;
          neurons = remember(kimi, modelDir, memory, note, { shouldStop: stop });
        }
      } finally { kimi.stopAsked = outer; attachSkills(); }
      parentPort!.postMessage({ type: "done", id: msg.id, result: { neurons, forgot, notes: memory.notes.length, ...(stop() ? { stoppedBy: "stopped" } : {}) } });
      return;
    }
    if (msg.type === "ai-connect") {
      const id = msg.id!, kimi = (model as unknown) instanceof KimiLinearModel ? (model as unknown as KimiLinearModel) : null;
      if (kimi) kimi.stopAsked = () => Atomics.load(cancel, 0) === id;
      connectAiSkill(model, modelDir, msg.name as string, { log: (line) => parentPort!.postMessage({ type: "text", id, text: line + "\n" }) })
        .then((result) => parentPort!.postMessage({ type: "done", id, result }))
        .catch((err) => parentPort!.postMessage({ type: "error", id, message: err instanceof Error ? err.message : String(err) }))
        .finally(() => { if (kimi) kimi.stopAsked = null; });
      return;
    }
    if (msg.type === "netskill-make") {
      const lines: string[] = [];
      // It can take an hour on a slow computer: it steps aside when a person writes (open-brain.ts enqueue).
      const kimi = (model as unknown) instanceof KimiLinearModel ? (model as unknown as KimiLinearModel) : null;
      if (kimi) kimi.stopAsked = () => Atomics.load(cancel, 0) === msg.id;
      let r: ReturnType<typeof makeSkillFromNotes>;
      try {
      r = makeSkillFromNotes(model, modelDir, { name: msg.name as string, about: msg.about as string | undefined, notes: msg.notes as string[] }, {
        log: (line) => { lines.push(line); parentPort!.postMessage({ type: "text", id: msg.id, text: line + "\n" }); },
      });
      } catch (err) {
        attachSkills(); // the unfinished skill goes, the ones on disk stay
        model.resetCache();
        throw err;
      } finally { if (kimi) kimi.stopAsked = null; }
      parentPort!.postMessage({ type: "done", id: msg.id, result: { installed: r.kept, baseLoss: r.baseLoss, finalLoss: r.finalLoss, rounds: r.rounds, questions: r.questions, log: lines, skills: listNetSkills(modelDir).map((s) => s.info) } });
      return;
    }
    throw new Error(`unknown message ${msg.type}`);
  } catch (err) {
    parentPort!.postMessage({ type: "error", id: msg.id, message: err instanceof Error ? err.message : String(err) });
  }
});

/** One reply (the "chat" message). What the repo's own AIs say about it (options.answers) is heard for this reply only. */
function chatOne(id: number, turns: ChatTurn[], { answers, ...options }: Record<string, unknown>): void {
  if (!model) throw new Error("open model is not loaded");
  hearAiSkills(model, answers as Record<string, number[]> | undefined);
  try { writeReply(model, id, turns, options); } finally { hearAiSkills(model, null); }
}

function writeReply(model: OpenModel, id: number, turnsIn: ChatTurn[], options: Record<string, unknown>): void {
  const o = options as SampleOptions & { deadline?: number; think?: boolean; incognito?: boolean };
  // An incognito turn (interface/runner.ts generateIncognito) is forgotten: Kimi's memory never hears it.
  const remember = o.incognito !== true;
  delete o.incognito;
  const asItCame = turnsIn, short = remember ? withDrawn(turnsIn, o.maxTokens ?? 512, limitFor(id)() ?? o.deadline ?? null) : { turns: turnsIn, covers: 0 };
  turnsIn = short.turns;
  // Command code is the only way in and out (command-io.ts; NEUROCLAW_COMMAND_IO=off for plain text). It takes the place of the two
  // paths below: there is no thinking text beside the commands, and nothing else hands words to Kimi or takes them.
  if (commandIoOn()) {
    const { commands, ...rest } = o as typeof o & { commands?: string[] };
    const say = sayStream((text) => parentPort!.postMessage({ type: "text", id, text }));
    // Kimi without its word table (byte-nets.ts, NEUROCLAW_KIMI_BYTE_NETS=on, off by default): the byte ear hears the
    // command code and the byte mouth writes it, single bytes both ways. The command gate works on pieces, so it is not
    // used here; readProgram still reads only command code out of what was written.
    const asKimi = model as unknown;
    if (byteNetsOn() && aiSkillOn("byte-nets") && asKimi instanceof KimiLinearModel && hasByteNets(modelDir)) {
      const t0 = Date.now(), dec = new TextDecoder();
      byteKimi ??= new ByteKimi(asKimi, loadByteNets(modelDir, asKimi.config.dim));
      byteKimi.read(chatHeard(commandTurns(withEditRules(remember ? withMemory(turnsIn, options.asked) : turnsIn))));
      const read = Date.now();
      let chunks = 0;
      const bytes = byteKimi.write({ maxBytes: (o.maxTokens ?? 512) * BYTES_A_PIECE, temperature: o.temperature, onBytes: (b) => { chunks++; say(dec.decode(b, { stream: true })); }, stop: () => Atomics.load(cancel, 0) === id || pastDue(id, o.deadline) });
      const source = new TextDecoder().decode(bytes), program = readProgram(source), reply = edited(program.text);
      held = null; // nothing is held in pieces
      parentPort!.postMessage({ type: "done", id, result: { text: reply, source, calls: program.calls, cut: program.cut, promptTokens: 0, reusedTokens: 0, newTokens: chunks, prefillMs: read - t0, decodeMs: Date.now() - read, stoppedBy: "end" } });
      if (remember) rememberAfterChat(options.asked, reply);
      return;
    }
    const result = model.generate(commandIds(withEditRules(remember ? withMemory(turnsIn, options.asked) : turnsIn)), {
      ...rest,
      maxTokens: inPieces(o.maxTokens ?? 512),
      gated: gated([SAY, ...(commands ?? [])]),
      loop: undefined, // the loop skill stops on Kimi's state alone and could end in the middle of a command
      onText: say,
      shouldStop: () => Atomics.load(cancel, 0) === id || pastDue(id, o.deadline),
      deadlineAt: limitFor(id),
    });
    const program = readProgram(result.text);
    const reply = edited(program.text);
    held = remember && reply && result.stoppedBy !== "stopped" ? { reply, pieces: model.heldPieces } : null;
    if (held) noticeCost(asItCame, short.covers, reply, result);
    parentPort!.postMessage({ type: "done", id, result: { ...result, text: reply, source: result.text, calls: program.calls, cut: program.cut } });
    if (remember) rememberAfterChat(options.asked, reply);
    return;
  }
  const heardTurns = withEditRules(remember ? withMemory(turnsIn, options.asked) : turnsIn);
  let choseToThink = false;
  // On the Zip Loop (NEUROCLAW_ZIP_LOOP=on, core/runtime.ts) Kimi hears bytes and answers in bytes through its
  // translator (zip-translator.ts), part of Kimi. With Bun commands, the default, Kimi gets its pieces directly
  // below (the same answers); the thinking skill still takes this path, where its two passes are written.
  if (model instanceof KimiLinearModel && (translatorOn(modelDir) || thinkingOn() || (choseToThink = thinkFirst(model, heardTurns, id, o.deadline)))) {
    const t0 = Date.now(), dec = new TextDecoder();
    let chunks = 0;
    const zk = openZipKimi(model, modelDir);
    const prompt = chatBytes(flattenToolTurns(heardTurns));
    const ro = {
      maxBytes: (o.maxTokens ?? 300) * 4,
      temperature: o.temperature,
      stop: [CHAT_END],
      onBytes: (b: Uint8Array) => { chunks++; parentPort!.postMessage({ type: "text", id, text: dec.decode(b, { stream: true }) }); },
      shouldStop: () => Atomics.load(cancel, 0) === id || pastDue(id, o.deadline),
      // The loop skill (loop-skill.ts, NEUROCLAW_LOOP_SKILL=on): a learned neuron on Kimi's state says when the reply is done.
      loop: loopFor(modelDir),
    };
    // The thinking skill (kimi-thinking.ts, NEUROCLAW_KIMI_THINK=on): a hidden thinking pass, then the answer.
    let thoughts: string | undefined;
    const loop = ro.loop;
    let out: Uint8Array;
    if (translatorOn(modelDir) && !thinkingOn()) choseToThink = thinkFirst(model, heardTurns, id, o.deadline);
    if (thinkingOn() || choseToThink) { const r = thinkThenReply((p, q) => zk.reply(p, { ...q, stop: [CHAT_END] }), prompt, ro); out = r.answer; thoughts = r.thoughts; }
    else out = zk.reply(prompt, ro);
    const text = new TextDecoder().decode(out);
    parentPort!.postMessage({ type: "done", id, result: { text: finish(text), thoughts, loopCode: loop?.last, promptTokens: 0, reusedTokens: 0, newTokens: chunks, prefillMs: 0, decodeMs: Date.now() - t0, stoppedBy: "end" } });
    if (remember) rememberAfterChat(options.asked, finish(text));
    return;
  }
  const own = (model as unknown as { chatIds?: (t: ChatTurn[]) => number[] }).chatIds;
  const turns = heardTurns;
  const ids = own ? own.call(model, flattenToolTurns(turns)) : chatIds(model.pieces, turns, { think: o.think });
  const result = model.generate(ids, {
    ...o,
    loop: loopFor(modelDir),
    onText: (text) => parentPort!.postMessage({ type: "text", id, text }),
    shouldStop: () => Atomics.load(cancel, 0) === id || pastDue(id, o.deadline),
    // The person's time limit: the AI shrinks to keep to it (pace.ts) and the reply ends at it (shouldStop).
    deadlineAt: limitFor(id),
  });
  const reply = finish(result.text);
  held = remember && result.stoppedBy !== "stopped" ? { reply, pieces: model.heldPieces } : null;
  if (held) noticeCost(asItCame, short.covers, reply, result);
  parentPort!.postMessage({ type: "done", id, result: { ...result, text: reply } });
  if (remember) rememberAfterChat(options.asked, reply);
}

/**
 * Several AIs' replies at once (open-brain.ts parallelAiOn): written together on
 * the one model, each pass over the weights shared (batch-decode.ts). Kimi on
 * its zip-loop translator writes bytes its own way, so there they go one by one.
 */
function chatMany(batchId: number, items: Array<{ id: number; turns: ChatTurn[]; options?: Record<string, unknown> }>): void {
  if (!model) throw new Error("open model is not loaded");
  const m = model as unknown as { generateMany?: OpenModel["generateMany"]; chatIds?: (t: ChatTurn[]) => number[] };
  const code = commandIoOn();
  const zip = !code && model instanceof KimiLinearModel && translatorOn(modelDir);
  // Each reply has its own AIs' answers, and a batch shares the skills, so replies that have some are written one by one.
  if (zip || !m.generateMany || items.length === 1 || items.some((it) => it.options?.answers)) {
    for (const it of items) {
      try { chatOne(it.id, it.turns, it.options ?? {}); }
      catch (err) { parentPort!.postMessage({ type: "error", id: it.id, message: err instanceof Error ? err.message : String(err) }); }
    }
    parentPort!.postMessage({ type: "done", id: batchId, result: { together: 1 } });
    return;
  }
  const loop = code ? undefined : loopFor(modelDir);
  const prompts: number[][] = [];
  const opts: SampleOptions[] = [];
  const remember: boolean[] = [];
  for (const it of items) {
    const o = { ...(it.options ?? {}) } as SampleOptions & { deadline?: number; think?: boolean; incognito?: boolean; commands?: string[] };
    remember.push(o.incognito !== true);
    delete o.incognito;
    const mine = remember[remember.length - 1] ? withMemory(withDrawn(it.turns, o.maxTokens ?? 512, o.deadline ?? null).turns, it.options?.asked) : it.turns;
    const turns = withEditRules(mine);
    const names = [SAY, ...(o.commands ?? [])];
    delete o.commands;
    prompts.push(code ? commandIds(turns) : m.chatIds ? m.chatIds.call(model, flattenToolTurns(turns)) : chatIds(model.pieces, turns, { think: o.think }));
    const deadline = o.deadline;
    delete o.deadline;
    delete o.think;
    opts.push({
      ...o,
      loop,
      ...(code ? { gated: gated(names), maxTokens: inPieces(o.maxTokens ?? 512) } : {}),
      onText: code ? sayStream((text) => parentPort!.postMessage({ type: "text", id: it.id, text })) : (text) => parentPort!.postMessage({ type: "text", id: it.id, text }),
      shouldStop: () => Atomics.load(cancel, 0) === it.id || (typeof deadline === "number" && Date.now() > deadline),
    });
  }
  const results = m.generateMany(prompts, opts);
  results.forEach((r, i) => {
    const program = code ? readProgram(r.text) : null;
    const text = program ? edited(program.text) : finish(r.text);
    parentPort!.postMessage({ type: "done", id: items[i].id, result: { ...r, text, ...(program ? { source: r.text, calls: program.calls, cut: program.cut } : {}), together: items.length } });
    if (remember[i]) rememberAfterChat(items[i].options?.asked, text);
  });
  parentPort!.postMessage({ type: "done", id: batchId, result: { together: items.length } });
}

/**
 * After the reply is sent: Kimi folds this exchange into its memory snapshot (NEUROCLAW_KIMI_SNAPSHOT=off for none).
 * `asked` is what was said in a chat. The app's own questions to Kimi come without it and are not noted: Ideas and the
 * hive's tools put the whole chat in theirs, an incognito one too.
 */
function rememberAfterChat(asked: unknown, reply: string): void {
  const kimi = model as unknown;
  if (!(kimi instanceof KimiLinearModel) || typeof asked !== "string") return;
  try { rememberExchange(kimi, modelDir, asked, reply); } catch { /* memory is a bonus; a failure never breaks chat */ }
}
