/**
 * Code: files of code the person and the AI keep together, and running them (owner, 2026-12-29: "code plugin").
 *
 * The files are ordinary text files in `<data>/code/`, one flat folder, so they can import each other. Used by
 * plugins/code.ts (chat), code-tool.ts (the agent) and /code (the page). This is not /editor, which changes the app's
 * own source: nothing here can reach a file outside its folder.
 *
 * Running:
 *   - is off until the owner turns it on, on the Code page. Nothing in chat and no tool can turn it on.
 *     NEUROCLAW_CODE_RUN=on or off decides it instead, and the page then only shows it.
 *   - always happens in the sandbox (sandbox.ts): copies of the files in an empty folder, no network, nothing of the
 *     computer's to read, a time limit. Where the computer has no sandbox, nothing runs.
 *   - uses what the computer already has: Node or Bun, Python, a shell. Nothing is installed.
 * Files a run made are handed back; the ones kept here change only when somebody saves them.
 *
 * Before a file is changed or deleted its text goes to `code/.undo/<name>.json`, so `undo` brings it back.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { writeFileAtomic } from '../../models && skills/core/atomic-write.js';
import { dataFile } from '../../models && skills/core/user-context.js';
import { configFile } from '../platform/app-paths.js';
import { nodeForSandbox, runInSandbox, type SandboxResult } from './sandbox.js';

/** Something the person should read, not a fault in the app. */
export class CodeError extends Error {}

export const MAX_FILE_BYTES = 256 * 1024;
export const MAX_FILES = 200;
const MAX_UNDO = 20;
const RUN_MS = 30_000;

export type Language = 'javascript' | 'typescript' | 'python' | 'shell' | 'html';
const EXTENSIONS = new Map<string, Language>([['js', 'javascript'], ['mjs', 'javascript'], ['cjs', 'javascript'], ['ts', 'typescript'], ['mts', 'typescript'], ['py', 'python'], ['sh', 'shell'], ['html', 'html'], ['htm', 'html']]);
const WORDS = new Map<string, Language>([...EXTENSIONS, ['javascript', 'javascript'], ['node', 'javascript'], ['typescript', 'typescript'], ['python', 'python'], ['python3', 'python'], ['shell', 'shell'], ['bash', 'shell']]);
const EXTENSION_OF: Record<Language, string> = { javascript: 'js', typescript: 'ts', python: 'py', shell: 'sh', html: 'html' };

/** The language a word means ("py", "Python"), or null. */
export const languageOf = (word: string): Language | null => WORDS.get(word.toLowerCase()) ?? null;
/** The language of a file by its ending, or null for one that is only kept (notes.txt, data.json). */
export const languageOfFile = (name: string): Language | null => EXTENSIONS.get(path.extname(name).slice(1).toLowerCase()) ?? null;

/** The name as it is kept, or an error a person can act on. */
export function codeName(raw: unknown): string {
  const name = String(raw ?? '').trim();
  if (!/^[\p{L}\p{N}_][\p{L}\p{N}_-]*(\.[\p{L}\p{N}_-]+)+$/u.test(name) || name.length > 80) {
    throw new CodeError('A file name is letters, numbers, - and _, with an ending, like hello.py.');
  }
  return name;
}

export interface CodeFile { name: string; bytes: number; changedAt: number; language: Language | null; undo: number }

interface Step { text: string | null }

export class CodeFiles {
  constructor(private readonly dir: string = dataFile('code')) {}

  private file(name: string): string { return path.join(this.dir, codeName(name)); }
  private undoFile(name: string): string { return path.join(this.dir, '.undo', `${codeName(name)}.json`); }
  private steps(name: string): Step[] {
    try { const v = JSON.parse(readFileSync(this.undoFile(name), 'utf8')); return Array.isArray(v) ? v : []; } catch { return []; }
  }
  private setSteps(name: string, steps: Step[]): void {
    if (!steps.length) { rmSync(this.undoFile(name), { force: true }); return; }
    mkdirSync(path.join(this.dir, '.undo'), { recursive: true, mode: 0o700 });
    writeFileAtomic(this.undoFile(name), JSON.stringify(steps.slice(-MAX_UNDO)));
  }
  private put(name: string, text: string | null): void {
    if (text === null) { rmSync(this.file(name), { force: true }); return; }
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    writeFileAtomic(this.file(name), text);
  }

  list(): CodeFile[] {
    let names: string[] = [];
    try { names = readdirSync(this.dir); } catch { return []; }
    const out: CodeFile[] = [];
    for (const name of names.sort((a, b) => a.localeCompare(b))) {
      try {
        codeName(name);
        const st = statSync(path.join(this.dir, name));
        if (st.isFile()) out.push({ name, bytes: st.size, changedAt: st.mtimeMs, language: languageOfFile(name), undo: this.steps(name).length });
      } catch { /* not one of ours, or just gone */ }
    }
    return out;
  }

  /** Deleted files that undo can bring back. */
  deleted(): string[] {
    let names: string[] = [];
    try { names = readdirSync(path.join(this.dir, '.undo')); } catch { return []; }
    return names.filter(n => n.endsWith('.json')).map(n => n.slice(0, -5)).filter(n => {
      try { return !existsSync(this.file(n)) && (this.steps(n).pop()?.text ?? null) !== null; } catch { return false; }
    }).sort();
  }

  read(name: string): string {
    try { return readFileSync(this.file(name), 'utf8'); } catch (e) {
      if (e instanceof CodeError) throw e;
      throw new CodeError(`There is no file called ${codeName(name)}.`);
    }
  }

  /** `was` is the text the writer started from: with it, a file somebody else changed meanwhile is not written over. */
  save(name: string, text: string, was?: string | null): string {
    const n = codeName(name);
    if (Buffer.byteLength(text, 'utf8') > MAX_FILE_BYTES) throw new CodeError(`That is too big (${MAX_FILE_BYTES / 1024} KB at most).`);
    const now = existsSync(this.file(n)) ? this.read(n) : null;
    if (now === text) return n;
    if (was !== undefined && was !== now) throw new CodeError(was === null ? `There is already a file called ${n}.` : `${n} was changed somewhere else after you opened it. Open it again, or save yours under another name.`);
    if (now === null && this.list().length >= MAX_FILES) throw new CodeError(`There are already ${MAX_FILES} files. Delete one first.`);
    this.setSteps(n, [...this.steps(n), { text: now }]);
    this.put(n, text);
    return n;
  }

  remove(name: string): void {
    const text = this.read(name);
    this.setSteps(name, [...this.steps(name), { text }]);
    this.put(name, null);
  }

  /** Takes the last save or delete of one file back. Undoing the save that made a file removes it. */
  undo(name: string): void {
    const steps = this.steps(name);
    const last = steps.pop();
    if (!last) throw new CodeError(`There is nothing to undo for ${codeName(name)}.`);
    this.put(name, last.text);
    this.setSteps(name, steps);
  }

  all(): Record<string, string> { return Object.fromEntries(this.list().filter(f => f.bytes <= MAX_FILE_BYTES).map(f => [f.name, this.read(f.name)])); }
}

// ── whether code may run ──

const CONFIG = 'code.json';
const forced = (env: NodeJS.ProcessEnv): boolean | null => {
  const v = (env.NEUROCLAW_CODE_RUN ?? '').trim();
  return /^(1|on|true|yes)$/i.test(v) ? true : /^(0|off|false|no)$/i.test(v) ? false : null;
};

/** `fixed`: the environment decides, so the page's switch cannot. */
export function runSwitch(env: NodeJS.ProcessEnv = process.env): { on: boolean; fixed: boolean } {
  const f = forced(env);
  if (f !== null) return { on: f, fixed: true };
  try { return { on: JSON.parse(readFileSync(configFile(CONFIG).read, 'utf8')).run === true, fixed: false }; } catch { return { on: false, fixed: false }; }
}

export function setRunSwitch(on: boolean): void {
  if (runSwitch().fixed) throw new CodeError('NEUROCLAW_CODE_RUN decides this. Take it out of the environment to use the switch.');
  const { write } = configFile(CONFIG);
  mkdirSync(path.dirname(write), { recursive: true });
  writeFileAtomic(write, JSON.stringify({ run: on }) + '\n');
}

// ── running ──

/** Bun, when it is what runs the app or is on the PATH. */
function bunBinary(): string | null {
  const candidates = [process.versions.bun ? process.execPath : '', ...(process.env.PATH ?? '').split(':').filter(Boolean).map(d => path.join(d, 'bun'))];
  const found = candidates.find(c => c && existsSync(c));
  return found ? realpathSync(found) : null;
}

/** The program and arguments for a file, and the one folder it needs to see (its own, never the home folder it is in). */
function commandFor(language: Language, name: string): { argv: string[]; readOnly: string[]; engine: boolean } {
  if (language === 'python') return { argv: ['python3', '-B', '-u', name], readOnly: [], engine: false };
  if (language === 'shell') return { argv: [existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh', name], readOnly: [], engine: false };
  const node = nodeForSandbox()?.bin ?? null, bun = bunBinary();
  // Bun runs all of TypeScript; Node only the parts it can strip.
  const bin = language === 'typescript' ? bun ?? node : node ?? bun;
  if (!bin) throw new CodeError('There is no Node or Bun on this computer to run that with.');
  const args = bin === bun ? ['run', name] : language === 'typescript' ? ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', name] : [name];
  return { argv: [bin, ...args], readOnly: [path.dirname(bin)], engine: true };
}

export interface CodeRun { ok: boolean; stdout: string; stderr: string; code: number | null; timedOut: boolean; ms: number; /** Files the run made or changed. Not saved. */ made: Record<string, string> }

/**
 * Run a kept file, or a piece of code that is not kept (`language` and `text`). Every kept file is there for it to use.
 * `text` with `name` runs that text as the file, without saving it.
 */
export async function runCode(what: { name?: string; language?: string; text?: string; input?: string }, o: { files?: CodeFiles; timeoutMs?: number; env?: NodeJS.ProcessEnv } = {}): Promise<CodeRun> {
  if (!runSwitch(o.env).on) throw new CodeError('Running code is switched off. The owner can turn it on, on the Code page (/code).');
  const store = o.files ?? new CodeFiles();
  const language = what.name ? languageOfFile(codeName(what.name)) : languageOf(what.language ?? '');
  if (!language) throw new CodeError(what.name ? `${what.name} is not something to run. JavaScript, TypeScript, Python and shell files are (.js .ts .py .sh).` : 'Say which language: javascript, typescript, python or shell.');
  if (language === 'html') throw new CodeError('A web page is shown, not run. Open it on the Code page (/code) and press Run.');
  const files = store.all();
  const name = what.name ? codeName(what.name) : `run_this.${EXTENSION_OF[language]}`;
  const text = what.text ?? store.read(name);
  if (!text.trim()) throw new CodeError('There is no code in it yet.');
  if (Buffer.byteLength(text, 'utf8') > MAX_FILE_BYTES) throw new CodeError(`That is too big (${MAX_FILE_BYTES / 1024} KB at most).`);
  files[name] = text;
  const { argv, readOnly, engine } = commandFor(language, name);
  const r: SandboxResult = await runInSandbox({ argv, files, readOnly, node: engine, stdin: what.input ?? '', timeoutMs: o.timeoutMs ?? RUN_MS, memoryMb: 1024, label: `code ${name}`, env: o.env });
  if (r.refused) throw new CodeError(r.refused);
  const made = Object.fromEntries(Object.entries(r.files).filter(([k, v]) => files[k] !== v));
  return { ok: r.ok, stdout: r.stdout, stderr: r.stderr, code: r.code, timedOut: r.timedOut, ms: r.ms, made };
}

/** A run as text, for chat and for a model. */
export function describeRun(r: CodeRun, max = 6000): string {
  const clip = (s: string): string => (s.length > max ? `${s.slice(0, max)}\n[cut]` : s).trimEnd();
  const lines: string[] = [];
  if (r.stdout.trim()) lines.push(clip(r.stdout));
  if (r.stderr.trim()) lines.push(`Errors:\n${clip(r.stderr)}`);
  if (r.timedOut) lines.push(`It was stopped after ${Math.round(r.ms / 1000)} seconds.`);
  else if (!r.ok) lines.push(`It ended with an error (exit ${r.code ?? 'unknown'}).`);
  else if (!lines.length) lines.push('It ran and printed nothing.');
  for (const [k, v] of Object.entries(r.made)) lines.push(`It made ${k} (not saved):\n${v.length > 1000 ? `${v.slice(0, 1000)}\n[cut]` : v.trimEnd()}`);
  return lines.join('\n');
}

/** Code as a person or a model writes it: the text inside a ``` fence when it is wrapped in one, with the fence's language. */
export function unfence(text: string): { text: string; language: string | null } {
  const m = /^\s*```([^\n`]*)\n([\s\S]*?)\n?```\s*$/.exec(text);
  return m ? { text: m[2], language: m[1].trim() || null } : { text: text.replace(/^\n+/, ''), language: null };
}
