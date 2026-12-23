/**
 * A document Kimi writes and can move around in.
 *
 * Not a stream of bits that only ever grows at the end: a real text file on
 * disk (open it in any editor, read it, change it) with a cursor Kimi moves
 * with plain commands, read and carried out by Bun code (Zach, Dec 12: "using
 * commands and code versus just zeros and ones ... move around in the
 * document where it writes ... openable ... you can read it").
 *
 * Kimi sees the document with line numbers and the cursor marked, and answers
 * with commands, one a line:
 *
 *   @goto 3            put the cursor before line 3 (@goto end: after the last line)
 *   @find some words   put the cursor on the next line holding those words
 *   @write a new line  insert a line at the cursor (a line with no @ is written the same way)
 *   @replace old => new   change the first "old" at or after the cursor
 *   @delete            delete the line at the cursor (@delete 4: line 4)
 *   @done              the document is finished
 *
 * After every step the file is saved, so what Kimi has written so far is
 * always there to open.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface StepReport {
  /** The commands that were carried out. */
  applied: string[];
  /** Commands that could not be carried out, with why. */
  errors: string[];
  done: boolean;
}

export class KimiDocument {
  lines: string[];
  /** Where the next line goes: 0 = before the first line, lines.length = after the last. */
  cursor: number;

  constructor(readonly file: string) {
    this.lines = existsSync(file) ? readFileSync(file, "utf8").replace(/\n$/, "").split("\n") : [];
    if (this.lines.length === 1 && this.lines[0] === "") this.lines = [];
    this.cursor = this.lines.length;
  }

  save(): void {
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileSync(this.file, this.lines.join("\n") + (this.lines.length ? "\n" : ""));
  }

  get text(): string { return this.lines.join("\n"); }

  /** The document as Kimi sees it: numbered lines, the cursor shown as a line of its own. */
  view(maxLines = 80): string {
    const out: string[] = [];
    const from = Math.max(0, Math.min(this.cursor - Math.floor(maxLines / 2), this.lines.length - maxLines));
    const to = Math.min(this.lines.length, from + maxLines);
    if (from > 0) out.push(`   ... ${from} line(s) above`);
    for (let i = from; i <= to; i++) {
      if (i === this.cursor) out.push("   >> cursor");
      if (i < to) out.push(`${String(i + 1).padStart(3)} ${this.lines[i]}`);
    }
    if (to < this.lines.length) out.push(`   ... ${this.lines.length - to} line(s) below`);
    if (this.lines.length === 0) return "   (empty)\n   >> cursor";
    return out.join("\n");
  }

  /** Carry out Kimi's commands. Unknown or impossible commands are reported, never guessed. */
  apply(reply: string): StepReport {
    const r: StepReport = { applied: [], errors: [], done: false };
    for (const raw of reply.split("\n")) {
      const line = raw.replace(/\s+$/, "");
      if (!line.trim()) continue;
      const m = /^\s*@(\w+)\s?(.*)$/.exec(line);
      if (!m) { this.insert(line); r.applied.push(`write ${line}`); continue; }
      const [, cmd, arg] = m;
      const name = cmd.toLowerCase();
      if (name === "done") { r.done = true; r.applied.push("done"); break; }
      const ok = this.command(name, arg);
      if (ok === true) r.applied.push(`${name} ${arg}`.trim());
      else r.errors.push(`@${cmd} ${arg}: ${ok}`.trim());
    }
    return r;
  }

  private insert(text: string): void {
    this.lines.splice(this.cursor, 0, text);
    this.cursor++;
  }

  /** One command; true when done, or why it could not be. */
  private command(name: string, arg: string): true | string {
    switch (name) {
      case "goto": {
        if (/^end$/i.test(arg.trim())) { this.cursor = this.lines.length; return true; }
        if (/^(start|top)$/i.test(arg.trim())) { this.cursor = 0; return true; }
        const n = Number(arg.trim());
        if (!Number.isInteger(n) || n < 1 || n > this.lines.length + 1) return `there is no line ${arg.trim()} (the document has ${this.lines.length})`;
        this.cursor = n - 1;
        return true;
      }
      case "find": {
        const want = arg.trim();
        if (!want) return "find what?";
        const n = this.lines.length;
        for (let k = 0; k < n; k++) {
          const i = (this.cursor + 1 + k) % n;
          if (this.lines[i].includes(want)) { this.cursor = i; return true; }
        }
        return `"${want}" is not in the document`;
      }
      case "write": this.insert(arg); return true;
      case "replace": {
        const p = arg.split(" => ");
        if (p.length !== 2 || !p[0]) return 'write it as @replace old => new';
        for (let k = 0; k < this.lines.length; k++) {
          const i = (Math.min(this.cursor, this.lines.length - 1) + k) % this.lines.length;
          if (this.lines[i].includes(p[0])) { this.lines[i] = this.lines[i].replace(p[0], p[1]); this.cursor = i; return true; }
        }
        return `"${p[0]}" is not in the document`;
      }
      case "delete": {
        const n = arg.trim() ? Number(arg.trim()) - 1 : this.cursor;
        if (!Number.isInteger(n) || n < 0 || n >= this.lines.length) return `there is no line ${arg.trim() || "at the cursor"}`;
        this.lines.splice(n, 1);
        this.cursor = Math.min(n, this.lines.length);
        return true;
      }
      default: return "not a command (use @goto, @find, @write, @replace, @delete, @done)";
    }
  }
}

/** What Kimi is told about the document and its commands. */
export const DOCUMENT_RULES = [
  "You are writing a document that is saved as a text file. You can move around in it and change any part.",
  "Answer only with commands, one per line:",
  "@goto N (cursor before line N; @goto end for the end), @find words (cursor to the next line with those words),",
  "@write text (insert a line at the cursor; a line without @ is written too), @replace old => new, @delete (the line at the cursor) or @delete N,",
  "@done when the document is finished.",
].join("\n");

export interface Writer {
  /** One turn of Kimi: the system rules and the user's message in, Kimi's reply text out. */
  reply(system: string, user: string): string;
}

/** Kimi writes `task` into `file`, moving around in it, until it says @done or runs out of steps. */
/**
 * Kimi writes `file` in steps until it says @done, a step changes nothing, `maxSteps` (default 8) or `deadline`
 * (a Date.now() time; no new step starts after it) is reached. `timedOut` says the deadline stopped it.
 */
export function writeDocument(writer: Writer, file: string, task: string, o: { maxSteps?: number; deadline?: number; onStep?: (step: number, r: StepReport, doc: KimiDocument) => void } = {}): { doc: KimiDocument; steps: number; done: boolean; timedOut: boolean } {
  const doc = new KimiDocument(file);
  let last: StepReport | null = null;
  let step = 0;
  let timedOut = false;
  for (; step < (o.maxSteps ?? 8); step++) {
    if (typeof o.deadline === "number" && Date.now() > o.deadline) { timedOut = true; break; }
    const note = last && last.errors.length ? `\nThese commands could not be done: ${last.errors.join("; ")}` : "";
    const said = writer.reply(DOCUMENT_RULES, `Task: ${task}\n\nThe document now (${doc.lines.length} lines):\n${doc.view()}${note}\n\nYour commands:`);
    last = doc.apply(said);
    doc.save();
    o.onStep?.(step + 1, last, doc);
    if (last.done || (last.applied.length === 0 && last.errors.length === 0)) { step++; break; }
  }
  return { doc, steps: step, done: !!last?.done, timedOut };
}
