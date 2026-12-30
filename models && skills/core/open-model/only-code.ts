/**
 * NEUROCLAW_ONLY_BUN_LOOP=on (core/runtime.ts): Kimi reads and writes command code everywhere, not only in chat.
 *
 * Chat, the guess at the next message and the old chat drawn back out are in command code by default (command-io.ts).
 * What is left are the small jobs inside Kimi's own thread: the yes/no neurons read a plain chat turn, and the questions
 * a memory or a net skill is taught with are written as plain text. With this on they go through the same two doors.
 *
 * Off by default because those neurons were taught on plain turns and nobody measured how they do on command code.
 */
import type { ChatTurn } from "./chat-format.js";
import { SAY, commandTurns, readProgram, type Gated } from "./command-io.js";

/** The two doors of a model that has a chat format of its own (kimi-model.ts). */
export interface TwoDoors {
  chatIds(turns: ChatTurn[], bytes?: boolean): number[];
  generate(prompt: number[], o?: { gated?: Gated; maxTokens?: number }): { text: string };
}

/** Turns that commandTurns() made already: written once, never a command inside a command. */
const made = (turns: ChatTurn[]): boolean => turns.length > 0 && turns.every((t) => /^(rules|hear|say|result|[A-Za-z_][\w.-]*)\(|^\/\/ hear\(/.test(t.content)) && turns[0].role === "system";

/** Closes the plain ways in and out of `model`. `gate` makes the gate for one reply; `longer` its limit in single bytes. */
export function onlyCode<M extends TwoDoors>(model: M, gate: (names: string[]) => Gated, longer: (n: number) => number): M {
  const ids = model.chatIds.bind(model), write = model.generate.bind(model);
  model.chatIds = (turns) => ids(made(turns) ? turns : commandTurns(turns), true);
  model.generate = ((prompt: number[], o: Parameters<TwoDoors["generate"]>[1] = {}) => {
    if (o.gated) return write(prompt, o);
    const r = write(prompt, { ...o, ...(o.maxTokens ? { maxTokens: longer(o.maxTokens) } : {}), gated: gate([SAY]) });
    return { ...r, text: readProgram(r.text).text };
  }) as M["generate"];
  return model;
}
