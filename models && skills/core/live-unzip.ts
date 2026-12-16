/**
 * Live unzip: Bun reads the AI's reply while it is still being written (Zach, Dec 16: "make live unzip for making
 * Bun reading it", "as soon as it is responding it starts unzipping", "allow the AI to edit what it says").
 *
 * The Zip Loop's reply comes out of the output neurons as a gzip stream of the archive (zip-halt.ts packZip: a gzip
 * of {"files": {...}, "binary": {...}}). Until now it was read with unpackZip, which can only read a finished stream:
 * mid-reply it returns nothing. LiveUnzip reads it as it grows instead. Every push of new bytes inflates as far as
 * the bytes go (zlib with a sync flush, Node's and Bun's own), and a small resumable reader walks the archive's text
 * and hands out each file the moment its last byte has arrived, so Bun can act on plugins/stop, or on the first
 * answer file, while the rest is still coming.
 *
 * Editing what it said, two ways:
 *   - In the archive: writing a path again replaces it (the same rule JSON.parse uses when a key comes twice). The
 *     reader hands that out as an "edit" event, with the text before and after.
 *   - In plain text replies (LiveReply): a line that is a command changes what was already written, the same
 *     commands Kimi's document uses (kimi-document.ts): @replace old => new, @delete (the last line, or @delete N),
 *     @undo (take back the last line written). The reader keeps the text with the edits made, and every change is
 *     an event, so a screen can redraw it as it happens.
 *
 * The reader trusts nothing it reads: sizes are capped (MAX_FILES, MAX_TEXT), a broken stream is "nothing more
 * yet", never an error, and names are only ever returned, never used as paths.
 *
 * Node built-ins and this repository's own modules only.
 */
import { constants, gunzipSync } from "node:zlib";
import { STOP_CALL, type ZipTree } from "./zip-halt.js";

export const MAX_FILES = 20_000;
export const MAX_TEXT = 64 * 1024 * 1024;

export interface LiveEvent {
  type: "file" | "edit";
  path: string;
  /** Text files: the contents. Binary files: base64. */
  value: string;
  binary: boolean;
  /** For an edit: what it was before. */
  before?: string;
}

/** Read one JSON string starting at `i` (which must be a quote). Null if it has not all arrived yet. */
function readString(s: string, i: number): { value: string; end: number } | null {
  let out = "";
  for (let k = i + 1; k < s.length; k++) {
    const c = s[k];
    if (c === '"') return { value: out, end: k + 1 };
    if (c !== "\\") { out += c; continue; }
    if (k + 1 >= s.length) return null;
    const e = s[++k];
    if (e === "u") {
      if (k + 4 >= s.length) return null;
      const hex = s.slice(k + 1, k + 5);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new Error("bad escape");
      out += String.fromCharCode(parseInt(hex, 16));
      k += 4;
    } else out += ({ n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", '"': '"', "\\": "\\", "/": "/" } as Record<string, string>)[e] ?? e;
  }
  return null;
}

const skipSpace = (s: string, i: number) => { while (i < s.length && " \t\r\n".includes(s[i])) i++; return i; };

/** Skip any JSON value (for top-level keys the reader does not know). Null if it has not all arrived yet. */
function skipValue(s: string, i: number): number | null {
  i = skipSpace(s, i);
  if (i >= s.length) return null;
  if (s[i] === '"') { const r = readString(s, i); return r ? r.end : null; }
  if (s[i] === "{" || s[i] === "[") {
    let depth = 0;
    for (let k = i; k < s.length; k++) {
      const c = s[k];
      if (c === '"') { const r = readString(s, k); if (!r) return null; k = r.end - 1; continue; }
      if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") { depth--; if (depth === 0) return k + 1; }
    }
    return null;
  }
  let k = i;
  while (k < s.length && !",}] \t\r\n".includes(s[k])) k++;
  return k < s.length ? k : null;
}

/** Reads the reply archive as it is written. push() the bytes as they come out; each call returns what became readable. */
export class LiveUnzip {
  private chunks: Buffer[] = [];
  private size = 0;
  private pos = 0;
  /** Where the reader is: before the archive, at the top level, or inside "files" / "binary". */
  private where: "start" | "top" | "files" | "binary" | "end" = "start";
  readonly files = new Map<string, string>();
  readonly binary = new Map<string, string>();
  /** Set when the stream turned out not to be an archive at all. */
  broken: string | null = null;

  /** Bytes in; the files (and edits) that finished arriving with them out. */
  push(bytes: Uint8Array): LiveEvent[] {
    if (this.broken || !bytes.length) return [];
    this.chunks.push(Buffer.from(bytes));
    this.size += bytes.length;
    let text: string;
    try {
      // As far as the bytes go: a sync flush gives everything that can be inflated so far, without the stream's end.
      const all = this.chunks.length === 1 ? this.chunks[0] : Buffer.concat(this.chunks, this.size);
      this.chunks = [all];
      const raw = gunzipSync(all, { finishFlush: constants.Z_SYNC_FLUSH, maxOutputLength: MAX_TEXT });
      text = raw.toString("utf8");
    } catch (e) {
      // A header that has not all arrived yet is normal; anything else means this is not a gzip stream.
      if (this.size > 64 && !/unexpected end|incorrect header|buffer error/i.test(String((e as Error).message))) this.broken = (e as Error).message;
      if (this.size > 64 && /incorrect header/i.test(String((e as Error).message))) this.broken = "not a gzip stream";
      return [];
    }
    try { return this.read(text); } catch (e) { this.broken = (e as Error).message; return []; }
  }

  private read(s: string): LiveEvent[] {
    const out: LiveEvent[] = [];
    for (;;) {
      let i = skipSpace(s, this.pos);
      if (i >= s.length) return out;
      if (this.where === "start") {
        if (s[i] !== "{") throw new Error("not an archive");
        this.pos = i + 1; this.where = "top"; continue;
      }
      if (this.where === "end") return out;
      if (this.where === "top") {
        if (s[i] === ",") { this.pos = i + 1; continue; }
        if (s[i] === "}") { this.pos = i + 1; this.where = "end"; return out; }
        const key = readString(s, i);
        if (!key) return out;
        let j = skipSpace(s, key.end);
        if (j >= s.length) return out;
        if (s[j] !== ":") throw new Error("not an archive");
        j = skipSpace(s, j + 1);
        if (j >= s.length) return out;
        if ((key.value === "files" || key.value === "binary") && s[j] === "{") { this.pos = j + 1; this.where = key.value; continue; }
        const end = skipValue(s, j);
        if (end === null) return out;
        this.pos = end; continue;
      }
      // inside "files" or "binary": "path": "value" pairs
      if (s[i] === ",") { this.pos = i + 1; continue; }
      if (s[i] === "}") { this.pos = i + 1; this.where = "top"; continue; }
      const key = readString(s, i);
      if (!key) return out;
      let j = skipSpace(s, key.end);
      if (j >= s.length) return out;
      if (s[j] !== ":") throw new Error("not an archive");
      j = skipSpace(s, j + 1);
      if (j >= s.length) return out;
      if (s[j] !== '"') { const end = skipValue(s, j); if (end === null) return out; this.pos = end; continue; }
      const val = readString(s, j);
      if (!val) return out;
      this.pos = val.end;
      const map = this.where === "files" ? this.files : this.binary;
      const before = map.get(key.value);
      if (before === undefined && this.files.size + this.binary.size >= MAX_FILES) throw new Error("too many files");
      map.set(key.value, val.value);
      out.push(before === undefined
        ? { type: "file", path: key.value, value: val.value, binary: this.where === "binary" }
        : { type: "edit", path: key.value, value: val.value, before, binary: this.where === "binary" });
    }
  }

  /** The whole archive has arrived (its closing brace has been read). */
  get complete(): boolean { return this.where === "end"; }
  /** The network has asked to stop (plugins/stop has arrived), even if bytes are still coming. */
  get stopAsked(): boolean { for (const p of this.files.keys()) if (p === STOP_CALL || p.startsWith(`${STOP_CALL}/`)) return true; return false; }
  /** What has arrived so far, as the tree unpackZip would give for a finished stream. */
  tree(): ZipTree {
    const files = Object.fromEntries(this.files);
    return this.binary.size ? { files, binary: Object.fromEntries(this.binary) } : { files };
  }
}

// ── plain text replies that edit themselves ──

export interface ReplyEvent { type: "write" | "edit"; text: string; command?: string; error?: string }

/**
 * A text reply read as it is written, where the AI may change what it already said with a command on a line of its
 * own: @replace old => new (the last place "old" was said), @delete (the last line; @delete N: line N), @undo (the
 * line just written). Only whole lines are acted on; the line being written is shown as it grows.
 */
export class LiveReply {
  lines: string[] = [];
  private partial = "";
  readonly commands: string[] = [];

  /** Text in (any size of piece); what changed out. */
  push(piece: string): ReplyEvent[] {
    const out: ReplyEvent[] = [];
    this.partial += piece;
    let nl: number;
    while ((nl = this.partial.indexOf("\n")) >= 0) {
      const line = this.partial.slice(0, nl);
      this.partial = this.partial.slice(nl + 1);
      out.push(this.line(line));
    }
    if (piece && !this.partial.startsWith("@")) out.push({ type: "write", text: this.text });
    return out;
  }

  /** The reply has ended: the last line is acted on too. */
  end(): ReplyEvent[] {
    if (!this.partial) return [];
    const last = this.partial;
    this.partial = "";
    return [this.line(last)];
  }

  private line(line: string): ReplyEvent {
    const cmd = /^@(replace|delete|undo)\b\s*(.*)$/.exec(line.trim());
    if (!cmd) { this.lines.push(line); return { type: "write", text: this.text }; }
    this.commands.push(line.trim());
    const [, verb, rest] = cmd;
    const fail = (error: string): ReplyEvent => ({ type: "edit", text: this.text, command: line.trim(), error });
    if (verb === "undo") { if (!this.lines.length) return fail("nothing to take back"); this.lines.pop(); }
    else if (verb === "delete") {
      const n = rest.trim() ? Number(rest.trim()) : this.lines.length;
      if (!Number.isInteger(n) || n < 1 || n > this.lines.length) return fail(`there is no line ${rest.trim() || n}`);
      this.lines.splice(n - 1, 1);
    } else {
      const m = /^(.*?)\s*=>\s*(.*)$/.exec(rest);
      if (!m || !m[1]) return fail("write it as @replace old => new");
      const [, from, to] = m;
      let at = -1;
      for (let k = this.lines.length - 1; k >= 0 && at < 0; k--) if (this.lines[k].includes(from)) at = k;
      if (at < 0) return fail(`"${from}" was not said`);
      const l = this.lines[at], p = l.lastIndexOf(from);
      this.lines[at] = l.slice(0, p) + to + l.slice(p + from.length);
    }
    return { type: "edit", text: this.text, command: line.trim() };
  }

  /** The reply as it stands now, with every edit made (and the line still being written). */
  get text(): string { return [...this.lines, ...(this.partial && !this.partial.startsWith("@") ? [this.partial] : [])].join("\n"); }
}

/** What the AI is told when it may edit what it says (NEUROCLAW_LIVE_EDIT=on). */
export const EDIT_RULES = "You may change what you have already written in this reply. On a line of its own write @replace old words => new words to fix something you said, @delete to take out your last line (@delete 3: line 3), or @undo to take back the line you just wrote. The person sees the reply with your changes made.";

/** A whole reply with its edit commands carried out (for a reply that was not read live). */
export function applyReplyEdits(text: string): string {
  if (!/^\s*@(replace|delete|undo)\b/m.test(text)) return text;
  const r = new LiveReply();
  r.push(text);
  r.end();
  return r.text;
}

/** The Zip Loop reads its replies live (zip-halt.ts). Off by default until it is shown not to change any run's ending. */
export function liveUnzipOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return /^(1|on|true|yes)$/i.test((env.NEUROCLAW_LIVE_UNZIP ?? "").trim());
}

export function liveEditOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return /^(1|on|true|yes)$/i.test((env.NEUROCLAW_LIVE_EDIT ?? "").trim());
}
