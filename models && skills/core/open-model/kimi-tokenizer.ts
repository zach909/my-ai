/**
 * Kimi K3.1's own piece table, read by our own code (the open model's
 * piece table exception in AGENTS.md: the weights mean nothing without it).
 *
 * tiktoken.model is text: one line per piece, "<base64 bytes> <rank>". Text
 * is cut into words by Kimi's pattern (Chinese characters kept together,
 * then words, numbers in threes, punctuation, spaces), and each word's bytes
 * are merged pair by pair, lowest rank first, until no pair is a piece.
 * Markers (<|open|>, <|end_of_msg|>, ...) come from tokenizer_config.json and
 * are only ever inserted by kimiChatIds, never read out of typed text.
 *
 * kimiChatIds writes a conversation the way K3 was trained to read it:
 *   <|open|>message role="user"<|sep|>Hi<|close|>message<|sep|><|end_of_msg|>
 *   <|open|>message role="assistant"<|sep|><|open|>response<|sep|>   (the reply follows)
 * Each piece of plain text is cut on its own, as Kimi's own renderer does.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { ChatTurn } from "./chat-format.js";

const HAN = "\\p{Script=Han}";
const CONTRACTION = "(?:'[sS]|'[tT]|'[rR][eE]|'[vV][eE]|'[mM]|'[lL][lL]|'[dD])?";
/** Kimi's word pattern (tokenization_kimi.py pat_str), in JavaScript's v-flag form. */
export const KIMI_SPLIT = new RegExp([
  `[${HAN}]+`,
  `[^\\r\\n\\p{L}\\p{N}]?[[\\p{Lu}\\p{Lt}\\p{Lm}\\p{Lo}\\p{M}]--${HAN}]*[[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}]--${HAN}]+${CONTRACTION}`,
  `[^\\r\\n\\p{L}\\p{N}]?[[\\p{Lu}\\p{Lt}\\p{Lm}\\p{Lo}\\p{M}]--${HAN}]+[[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}]--${HAN}]*${CONTRACTION}`,
  `\\p{N}{1,3}`,
  ` ?[^\\s\\p{L}\\p{N}]+[\\r\\n]*`,
  `\\s*[\\r\\n]+`,
  `\\s+(?!\\S)`,
  `\\s+`,
].join("|"), "gv");

export class RankTable {
  /** bytes (as a latin1 string) -> rank, which is also the piece id. */
  private readonly ranks = new Map<string, number>();
  private readonly pieces: Buffer[] = [];
  readonly markers = new Map<string, number>();
  private readonly markerById = new Map<number, string>();
  readonly size: number;

  constructor(tiktokenText: string, markers: Record<string, number> = {}) {
    for (const line of tiktokenText.split("\n")) {
      const sp = line.indexOf(" ");
      if (sp <= 0) continue;
      const bytes = Buffer.from(line.slice(0, sp), "base64");
      const rank = Number(line.slice(sp + 1));
      this.ranks.set(bytes.toString("latin1"), rank);
      this.pieces[rank] = bytes;
    }
    for (const [text, id] of Object.entries(markers)) { this.markers.set(text, id); this.markerById.set(id, text); }
    this.size = Math.max(this.pieces.length, ...[...this.markerById.keys()].map((i) => i + 1));
  }

  /** Read tiktoken.model and tokenizer_config.json from a model folder. */
  static fromFolder(dir: string): RankTable {
    const cfg = JSON.parse(readFileSync(path.join(dir, "tokenizer_config.json"), "utf8")) as { added_tokens_decoder?: Record<string, { content: string }> };
    const markers: Record<string, number> = {};
    for (const [id, t] of Object.entries(cfg.added_tokens_decoder ?? {})) markers[t.content] = Number(id);
    return new RankTable(readFileSync(path.join(dir, "tiktoken.model"), "utf8"), markers);
  }

  idOf(marker: string): number {
    return this.markers.get(marker) ?? -1;
  }

  isMarker(id: number): boolean { return this.markerById.has(id); }

  /** The piece that stands for each single byte (command-io.ts, NEUROCLAW_KIMI_BYTES). */
  private byteRows: number[] | null = null;
  get bytePieces(): number[] {
    return (this.byteRows ??= Array.from({ length: 256 }, (_, b) => {
      const id = this.ranks.get(String.fromCharCode(b));
      if (id === undefined) throw new Error(`piece table has no byte ${b}`);
      return id;
    }));
  }
  /** Text as the bytes it is, one piece a byte: nothing is cut into words and nothing is joined. */
  encodeBytes(text: string): number[] { return Array.from(Buffer.from(text, "utf8"), (b) => this.bytePieces[b]); }

  /** Plain text to piece ids. Marker text typed by a person stays plain text. */
  encode(text: string): number[] {
    const out: number[] = [];
    for (const m of text.matchAll(KIMI_SPLIT)) {
      const word = Buffer.from(m[0], "utf8").toString("latin1");
      const whole = this.ranks.get(word);
      if (whole !== undefined) { out.push(whole); continue; }
      for (const part of this.merge(word)) {
        const id = this.ranks.get(part);
        if (id === undefined) throw new Error(`piece table has no byte ${part.charCodeAt(0)}`);
        out.push(id);
      }
    }
    return out;
  }

  /** Byte pair merging by rank, as tiktoken does it. */
  private merge(word: string): string[] {
    const parts = Array.from({ length: word.length + 1 }, (_, i) => i);
    const rankAt = (i: number) => (i + 2 < parts.length ? this.ranks.get(word.slice(parts[i], parts[i + 2])) ?? Infinity : Infinity);
    const r = parts.map((_, i) => rankAt(i));
    for (;;) {
      let best = Infinity, at = -1;
      for (let i = 0; i < parts.length - 2; i++) if (r[i] < best) { best = r[i]; at = i; }
      if (at < 0) break;
      parts.splice(at + 1, 1);
      r.splice(at + 1, 1);
      r[at] = rankAt(at);
      if (at > 0) r[at - 1] = rankAt(at - 1);
    }
    const out: string[] = [];
    for (let i = 0; i + 1 < parts.length; i++) out.push(word.slice(parts[i], parts[i + 1]));
    return out;
  }

  decodeBytes(ids: number[]): Buffer {
    return Buffer.concat(ids.map((id) => this.pieces[id] ?? Buffer.from(this.markerById.get(id) ?? "", "utf8")));
  }

  decode(ids: number[]): string {
    return this.decodeBytes(ids).toString("utf8");
  }
}

/** A conversation in K3's own message format, ready for the assistant's reply (no thinking channel). */
export function kimiChatIds(table: RankTable, turns: ChatTurn[], opts: { think?: boolean } = {}): number[] {
  const open = table.idOf("<|open|>"), close = table.idOf("<|close|>"), sep = table.idOf("<|sep|>"), eom = table.idOf("<|end_of_msg|>");
  if (open < 0 || close < 0 || sep < 0 || eom < 0) throw new Error("this piece table has no K3 message markers");
  const ids: number[] = [];
  const text = (t: string) => { if (t) ids.push(...table.encode(t)); };
  const openTag = (tag: string, attrs: Array<[string, string]> = []) => {
    ids.push(open);
    text(tag);
    for (const [k, v] of attrs) { text(` ${k}`); text('="'); text(v.replace(/&/g, "&amp;").replace(/"/g, "&quot;")); text('"'); }
    ids.push(sep);
  };
  const closeTag = (tag: string) => { ids.push(close); text(tag); ids.push(sep); };
  for (const t of turns) {
    openTag("message", [["role", t.role]]);
    if (t.role === "assistant") {
      if (opts.think) { openTag("think"); closeTag("think"); }
      openTag("response"); text(t.content); closeTag("response");
    } else {
      text(t.content);
    }
    closeTag("message");
    ids.push(eom);
  }
  openTag("message", [["role", "assistant"]]);
  openTag(opts.think ? "think" : "response");
  return ids;
}

/**
 * A conversation in the <|im_...|> turn format Moonlight and Kimi Linear use,
 * ready for the reply. Like their chat template, a conversation without a
 * system turn gets "You are a helpful assistant".
 */
export function kimiLinearChatIds(table: RankTable, turns: ChatTurn[], bytes = false): number[] {
  const encode = (t: string) => (bytes ? table.encodeBytes(t) : table.encode(t));
  const mark = (m: string) => { const id = table.idOf(m); if (id < 0) throw new Error(`this piece table has no ${m}`); return id; };
  const sys = mark("<|im_system|>"), user = mark("<|im_user|>"), asst = mark("<|im_assistant|>"), mid = mark("<|im_middle|>"), end = mark("<|im_end|>");
  const ids: number[] = [];
  const all = turns.length && turns[0].role === "system" ? turns : [{ role: "system", content: "You are a helpful assistant" } as ChatTurn, ...turns];
  for (const t of all) {
    ids.push(t.role === "system" ? sys : t.role === "assistant" ? asst : user);
    ids.push(...encode(t.role), mid);
    if (t.content) ids.push(...encode(t.content));
    ids.push(end);
  }
  ids.push(asst, ...encode("assistant"), mid);
  return ids;
}
