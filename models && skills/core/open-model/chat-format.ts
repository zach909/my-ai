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

export interface ToolCall {
  name: string;
  arguments: unknown;
}

export interface ChatTurn {
  /** "tool" is what a tool gave back to the agent tool loop (interface/workbench/tool-loop.ts). */
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  /** The tools an assistant turn called, in order (the agent tool loop). */
  toolCalls?: ToolCall[];
}

/** One tool call the way the model writes it between its tool-call markers. */
export const toolCallJson = (c: ToolCall): string => JSON.stringify({ name: c.name, arguments: c.arguments ?? {} });

/**
 * The same conversation with tool calls and tool results written out as plain text, for a model whose turn format has
 * no tool markers of its own (the Kimi models, the zip translator). Tool results become user turns.
 */
export function flattenToolTurns(turns: ChatTurn[]): ChatTurn[] {
  const out: ChatTurn[] = [];
  for (const t of turns) {
    if (t.role === "tool") {
      const block = `<tool_response>\n${t.content}\n</tool_response>`;
      const prev = out[out.length - 1];
      if (prev && prev.role === "user" && prev.content.startsWith("<tool_response>")) prev.content += `\n${block}`;
      else out.push({ role: "user", content: block });
      continue;
    }
    const calls = (t.toolCalls ?? []).map((c) => `<tool_call>\n${toolCallJson(c)}\n</tool_call>`);
    out.push({ role: t.role, content: [t.content, ...calls].filter(Boolean).join("\n") });
  }
  return out;
}

export function chatIds(pieces: PieceTable, turns: ChatTurn[], opts: { think?: boolean; bytes?: boolean } = {}): number[] {
  // Single bytes instead of the piece table (command-io.ts): the same turns, every character spelled out.
  if (opts.bytes) { const table = pieces; pieces = Object.assign(Object.create(table) as PieceTable, { encode: (t: string) => table.encodeBytes(t) }); }
  const start = pieces.idOf("<|im_start|>");
  const end = pieces.idOf("<|im_end|>");
  if (start < 0 || end < 0) throw new Error("this model has no turn markers");
  const nl = pieces.encode("\n");
  // The tool markers, by id, the way the model was trained on them (Qwen3: tool results go back as a user turn).
  // A model without them gets the same words as plain text.
  const marker = (m: string): number[] => { const id = pieces.idOf(m); return id >= 0 ? [id] : pieces.encode(m); };
  const ids: number[] = [];
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i];
    if (t.role === "tool") {
      ids.push(start, ...pieces.encode("user"));
      // Results that follow one another go back in one user turn, one block each.
      for (; i < turns.length && turns[i].role === "tool"; i++) {
        ids.push(...nl, ...marker("<tool_response>"), ...pieces.encode(`\n${turns[i].content}\n`), ...marker("</tool_response>"));
      }
      i--;
      ids.push(end, ...nl);
      continue;
    }
    ids.push(start, ...pieces.encode(`${t.role}\n${t.content}`));
    for (const c of t.toolCalls ?? []) {
      ids.push(...nl, ...marker("<tool_call>"), ...pieces.encode(`\n${toolCallJson(c)}\n`), ...marker("</tool_call>"));
    }
    ids.push(end, ...nl);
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
