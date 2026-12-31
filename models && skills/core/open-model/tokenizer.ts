/**
 * The open model's own word-piece table, read from its text files.
 *
 * The open model was trained on pieces of words, not on raw bytes, so its
 * weights only make sense with the exact pieces it learned: this file turns
 * text into those piece numbers and back. It is the standard byte-level
 * pair-merge scheme: every byte is first mapped to one printable character,
 * the text is split into words, and inside each word the highest-ranked
 * adjacent pair is merged until no listed pair is left. The table itself
 * (tokens.txt, merges.txt) is data that ships with the model's weights.
 *
 * This is used only for the open model. The mesh still reads raw bytes through
 * the Zip Loop, as it always has (see AGENTS.md, the owner's 2026-12-05
 * exception for the open model).
 */

/** The 256 bytes as printable characters, the way the piece table spells them. */
function byteChars(): string[] {
  const keep: number[] = [];
  for (let b = 33; b <= 126; b++) keep.push(b);
  for (let b = 161; b <= 172; b++) keep.push(b);
  for (let b = 174; b <= 255; b++) keep.push(b);
  const map: string[] = new Array(256);
  let extra = 0;
  for (let b = 0; b < 256; b++) {
    if (keep.includes(b)) map[b] = String.fromCharCode(b);
    else map[b] = String.fromCharCode(256 + extra++);
  }
  return map;
}

// How the text is cut into words before merging (the "qwen2" rule): English
// contractions, a run of letters with at most one leading non-letter, single
// digits, punctuation runs, line breaks, and spaces.
const SPLIT = new RegExp(
  "'(?:[sS]|[tT]|[rR][eE]|[vV][eE]|[mM]|[lL][lL]|[dD])" +
    "|[^\\r\\n\\p{L}\\p{N}]?\\p{L}+" +
    "|\\p{N}" +
    "| ?[^\\s\\p{L}\\p{N}]+[\\r\\n]*" +
    "|\\s*[\\r\\n]+" +
    "|\\s+(?!\\S)" +
    "|\\s+",
  "gu",
);

// The GPT-2 rule (with digits cut one by one, as Granite's "refact" rule does):
// contractions, an optional space plus letters, single digits, an optional
// space plus punctuation, and spaces.
const SPLIT_GPT2 = new RegExp(
  "\\p{N}" +
    "|'(?:s|t|re|ve|m|ll|d)" +
    "| ?\\p{L}+" +
    "| ?[^\\s\\p{L}\\p{N}]+" +
    "|\\s+(?!\\S)" +
    "|\\s+",
  "gu",
);

/** The split rule for a model's "pretokenizer" name. */
export function splitRule(name: string): RegExp {
  return /^qwen/i.test(name) ? SPLIT : SPLIT_GPT2;
}

/** Markers decoded as their own spelling instead of dropped. */
export const KEPT_MARKERS = ["<tool_call>", "</tool_call>"];

export class PieceTable {
  readonly size: number;
  private readonly ids = new Map<string, number>();
  private readonly ranks = new Map<string, number>();
  private readonly byteToChar = byteChars();
  private readonly charToByte = new Map<string, number>();
  private readonly cache = new Map<string, number[]>();
  /** Pieces that are markers (like the start of a turn), not text. */
  private readonly markers = new Set<number>();

  private readonly split: RegExp;

  constructor(readonly tokens: string[], merges: string[], markerIds: number[] = [], pretokenizer = "qwen2") {
    this.split = splitRule(pretokenizer);
    this.size = tokens.length;
    tokens.forEach((t, i) => this.ids.set(t, i));
    merges.forEach((m, i) => this.ranks.set(m, i));
    this.byteToChar.forEach((c, b) => this.charToByte.set(c, b));
    for (const id of markerIds) this.markers.add(id);
    // Tool-call markers are kept in the text: the agent tool loop reads them to see which tool the model chose
    // (interface/workbench/tool-protocol.ts). Every other marker is still dropped.
    for (const m of KEPT_MARKERS) { const id = this.ids.get(m); if (id !== undefined) this.markers.delete(id); }
  }

  /** The id of a piece spelled exactly so (a marker like `<|im_end|>`), or -1. */
  idOf(piece: string): number {
    return this.ids.get(piece) ?? -1;
  }

  isMarker(id: number): boolean { return this.markers.has(id); }

  /** The piece that stands for each single byte (command-io.ts, NEUROCLAW_KIMI_BYTES). */
  private byteRows: number[] | null = null;
  get bytePieces(): number[] {
    return (this.byteRows ??= this.byteToChar.map((c, b) => {
      const id = this.ids.get(c);
      if (id === undefined) throw new Error(`piece table has no byte ${b}`);
      return id;
    }));
  }
  /** Text as the bytes it is, one piece a byte: nothing is cut into words and nothing is joined. */
  encodeBytes(text: string): number[] { return Array.from(Buffer.from(text, "utf8"), (b) => this.bytePieces[b]); }

  /** Text to piece ids. Markers typed inside the text are NOT honoured: they stay plain text. */
  encode(text: string): number[] {
    const out: number[] = [];
    for (const m of text.normalize("NFC").matchAll(this.split)) {
      const word = m[0];
      let pieces = this.cache.get(word);
      if (!pieces) {
        pieces = this.mergeWord(word);
        if (this.cache.size < 50000) this.cache.set(word, pieces);
      }
      for (const p of pieces) out.push(p);
    }
    return out;
  }

  private mergeWord(word: string): number[] {
    const bytes = Buffer.from(word, "utf8");
    let parts: string[] = [];
    for (const b of bytes) parts.push(this.byteToChar[b]);
    while (parts.length > 1) {
      let best = -1;
      let bestRank = Infinity;
      for (let i = 0; i < parts.length - 1; i++) {
        const r = this.ranks.get(parts[i] + " " + parts[i + 1]);
        if (r !== undefined && r < bestRank) { bestRank = r; best = i; }
      }
      if (best < 0) break;
      const a = parts[best], b = parts[best + 1];
      const merged: string[] = [];
      for (let i = 0; i < parts.length; i++) {
        if (i < parts.length - 1 && parts[i] === a && parts[i + 1] === b) { merged.push(a + b); i++; }
        else merged.push(parts[i]);
      }
      parts = merged;
    }
    const out: number[] = [];
    for (const p of parts) {
      const id = this.ids.get(p);
      if (id !== undefined) { out.push(id); continue; }
      // A piece the table does not list falls back to its single bytes.
      for (const ch of p) out.push(this.ids.get(ch) ?? 0);
    }
    return out;
  }

  /** Piece ids to bytes (markers are dropped). Bytes, not text, so a character split across pieces is kept whole by the caller. */
  decodeBytes(ids: number[]): Buffer {
    const out: number[] = [];
    for (const id of ids) {
      if (this.markers.has(id)) continue;
      const piece = this.tokens[id];
      if (piece === undefined) continue;
      for (const ch of piece) {
        const b = this.charToByte.get(ch);
        if (b !== undefined) out.push(b);
        else for (const x of Buffer.from(ch, "utf8")) out.push(x);
      }
    }
    return Buffer.from(out);
  }

  decode(ids: number[]): string {
    return this.decodeBytes(ids).toString("utf8");
  }
}
