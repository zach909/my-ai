/**
 * Turns a conversation into the open model's piece ids, in the turn format it
 * was trained on (<|im_start|>role ... <|im_end|>), with its private
 * "thinking" section left empty so it answers straight away.
 *
 * The turn markers are inserted by id here. Anything a person typed is
 * encoded as plain text, so typing "<|im_start|>" in a message cannot forge a
 * turn.
 */
import type { PieceTable } from "./tokenizer.js";

export interface ChatTurn {
  role: "system" | "user" | "assistant";
  content: string;
}

export function chatIds(pieces: PieceTable, turns: ChatTurn[], opts: { think?: boolean } = {}): number[] {
  const start = pieces.idOf("<|im_start|>");
  const end = pieces.idOf("<|im_end|>");
  if (start < 0 || end < 0) throw new Error("this model has no turn markers");
  const nl = pieces.encode("\n");
  const ids: number[] = [];
  for (const t of turns) {
    ids.push(start, ...pieces.encode(`${t.role}\n${t.content}`), end, ...nl);
  }
  ids.push(start, ...pieces.encode("assistant\n"));
  const thinkOpen = pieces.idOf("<think>");
  const thinkClose = pieces.idOf("</think>");
  if (!opts.think && thinkOpen >= 0 && thinkClose >= 0) {
    ids.push(thinkOpen, ...pieces.encode("\n\n"), thinkClose, ...pieces.encode("\n\n"));
  }
  return ids;
}

/** Drop a "thinking" section if the model wrote one anyway, and trim. */
export function cleanReply(text: string): string {
  return text.replace(/^[\s\S]*?<\/think>/, "").trim();
}
