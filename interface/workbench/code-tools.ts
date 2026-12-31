/**
 * The code tools: what a coding agent has besides reading, editing and searching files (Zach, Dec 29: "code tools").
 *
 *   find_code     find your way: outline, show one function, find, references, map (code-lookup.ts)
 *   replace_code  put new text in place of one function, class or type, by its name; or add code before or after it
 *   rename_code   rename a function, class, type or constant everywhere it is used, all files or none
 *   check_code    look for mistakes without running the code: syntax, and the project's own type check
 *   run_tests     run the project's tests (or one file, or one test) and say which failed
 *
 * They are for a small model above all: replace_code needs only a name, where edit_file needs the old text letter for
 * letter, and show and run_tests keep a long file or a long log out of the context.
 *
 * OFF by default (AGENTS.md: more tools is more for a small model to read; only a shown win becomes default):
 * NEUROCLAW_CODE_TOOLS=on, or NEUROCLAW_HARNESS_MAX=on with everything else.
 *
 * Permissions are the ones the other tools use: looking is reading, changing files is `edit` and asks (a rename over
 * many files asks once and names them all), running tests or the type check is `bash` and asks, with the exact command,
 * so a rule like `bash(npm test*)` covers it. Undo works on what they change. Nothing is installed.
 * Node built-ins and this repository only.
 */
import { spawn } from 'node:child_process';
import { whenStopped } from '../../models && skills/core/ai-lane.js';
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { bannedProgram } from '../../models && skills/core/banned-programs.js';
import { writeFileAtomic } from '../../models && skills/core/atomic-write.js';
import { DEFAULT_BASH_MS, guarded, MAX_BASH_MS, MAX_WRITE_BYTES, resolvePath, targetOf, ToolError, type AgentTool, type ToolContext } from './agent-tools.js';
import { balanced, blocksOf, FIND_CODE, definitionsOf, familyOf, isMember, lookIn, maskCode, oneDefinition, partNote, placeOf, readCode, wholeWord, type CodeFile, type Family, type Found } from './code-lookup.js';
import { projectTypes, renderDiagnostics, syntaxDiagnostics, typeCheckOf, type Diagnostic } from './diagnostics.js';
import { harnessMaxOn } from './harness-max.js';
import { isInside } from './paths.js';
import type { ToolSpec } from './tool-protocol.js';

export function codeToolsOn(env: NodeJS.ProcessEnv = process.env): boolean {
  const v = (env.NEUROCLAW_CODE_TOOLS ?? '').trim();
  return v ? /^(1|on|true|yes)$/i.test(v) : harnessMaxOn(env);
}

type Props = ToolSpec['parameters']['properties'];
const obj = (properties: Props, required: string[] = []): ToolSpec['parameters'] => ({ type: 'object', properties, required });
const str = (v: unknown): string => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v));

// ── replace_code ──

const COMMENT = /^\s*(?:\/\/|\/\*|\*|#(?!\[|!|include|define))/;
const DECORATION = /^\s*(?:@[\w.]+|#\[)/;
const indentOf = (l: string): string => /^[ \t]*/.exec(l)![0];

/** The lines moved to another indentation, keeping how they sit against each other. Lines inside a long string stay. */
function reindent(lines: string[], to: string, inString: Set<number>): string[] {
  const own = lines.filter((l, i) => l.trim() && !inString.has(i)).map(indentOf).reduce<string | null>((a, b) => (a === null || b.length < a.length ? b : a), null) ?? '';
  return own === to ? lines : lines.map((l, i) => (inString.has(i) || !l.trim() ? l : l.startsWith(own) ? to + l.slice(own.length) : l));
}

/** The new text of a file with one definition replaced, or code added beside it. Throws when the code cannot be right. */
export function replaceBlock(text: string, family: Family, block: { name: string; line: number; end: number }, code: string, where: 'replace' | 'before' | 'after'): { text: string; from: number; to: number; note: string } {
  const crlf = /\r\n/.test(text);
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let fresh = code.replace(/\r\n/g, '\n').replace(/^(?:[ \t]*\n)+/, '').trimEnd().split('\n');
  const masked = maskCode(fresh.join('\n'), family);
  if (family !== 'sh' && !balanced(masked.text)) throw new ToolError('The new code has a bracket that is not closed (or one too many). Nothing was changed.');
  if (where === 'replace' && !wholeWord(block.name, '').test(masked.text)) throw new ToolError(`The new code does not define "${block.name}". Give the whole new ${block.name}, or use where: before or after to add something beside it. Nothing was changed.`);
  const first = lines[block.line - 1];
  fresh = reindent(fresh, indentOf(first), masked.inString);
  let from = block.line - 1, to = block.end, note = '';
  if (where === 'replace') {
    // New code that brings its own comment takes the place of the old comment too.
    if (COMMENT.test(fresh[0])) while (from > 0 && COMMENT.test(lines[from - 1])) from--;
    const word = /^\s*(export(?:\s+default)?)\s/.exec(first)?.[1];
    const at = fresh.findIndex((l, i) => l.trim() && !COMMENT.test(l) && !DECORATION.test(l) && !masked.inString.has(i));
    if (word && at >= 0 && !fresh.some(l => /^\s*export\b/.test(l))) { fresh[at] = `${indentOf(fresh[at])}${word} ${fresh[at].trimStart()}`; note = ` "${word}" was kept.`; }
  } else {
    if (where === 'before') while (from > 0 && (COMMENT.test(lines[from - 1]) || DECORATION.test(lines[from - 1]))) from--;
    else from = to;
    to = from;
    fresh = where === 'before' ? [...fresh, ''] : ['', ...fresh];
  }
  // Where a definition ends is worked out from its brackets. If the file was whole before and is not after, that was wrong.
  const whole = (l: string[]) => family === 'sh' || balanced(maskCode(l.join('\n'), family).text);
  const was = whole(lines);
  lines.splice(from, to - from, ...fresh);
  if (was && !whole(lines)) throw new ToolError(`It is not clear where ${block.name} ends, so nothing was changed. Use edit_file.`);
  return { text: lines.join(crlf ? '\r\n' : '\n'), from: from + 1, to: from + fresh.length, note };
}

/** Write what was agreed to: if the file changed while somebody was asked, nothing is written. */
function writeAgreed(file: { abs: string; rel: string }, was: string, now: string): void {
  if (Buffer.byteLength(now) > MAX_WRITE_BYTES) throw new ToolError(`${file.rel} would be over ${MAX_WRITE_BYTES} bytes.`);
  if (readFileSync(file.abs, 'utf8') !== was) throw new ToolError(`${file.rel} changed while this was waiting, so nothing was written. Try again.`);
  writeFileAtomic(file.abs, now);
}

/** Looking for what to change: a read inside the workspace is a search, one outside it is a read that asks. */
async function locate(ctx: ToolContext, given: unknown, name: string, line: number | undefined): Promise<Found | string> {
  const target = targetOf(ctx.root, given ? resolvePath(ctx.root, given) : ctx.root);
  let hit: Found | undefined;
  const said = await guarded(ctx, path.isAbsolute(target) ? { tool: 'read', target } : { tool: 'search', target: name }, () => { hit = oneDefinition(readCode(ctx.root, lookIn(ctx.root, given)), name, line); return ''; });
  return hit ?? said;
}

export const REPLACE_CODE: AgentTool = {
  name: 'replace_code', permission: 'edit',
  description: 'Replace one whole function, method, class or type with new code, found by its name; no need to copy the old text. where: before or after adds the code beside it instead. Give path when the name is defined more than once. Asks first.',
  parameters: obj({
    name: { type: 'string', description: 'What to replace, like parseDate or Engine.start' }, code: { type: 'string', description: 'The whole new function, class or type' },
    path: { type: 'string', description: 'The file (or folder) it is in' }, line: { type: 'integer', description: 'Its line, when the file defines the name twice' }, where: { type: 'string', enum: ['replace', 'before', 'after'], description: 'replace when left out' },
  }, ['name', 'code']),
  async run(a, ctx) {
    const name = str(a.name).trim(), code = str(a.code), where = (str(a.where) || 'replace') as 'replace';
    if (!name || !code.trim()) return '[not done] Give the name and the new code.';
    if (!['replace', 'before', 'after'].includes(where)) return '[not done] where is replace, before or after.';
    const hit = await locate(ctx, a.path, name, Number(a.line) || undefined);
    if (typeof hit === 'string') return hit;
    const { file, block } = hit;
    let next: ReturnType<typeof replaceBlock>;
    try { next = replaceBlock(file.text, file.family, block, code, where); } catch (e) { return `[not done] ${(e as Error).message}`; }
    if (next.text === file.text) return '[not done] That is what it says already.';
    return guarded(ctx, { tool: 'edit', target: targetOf(ctx.root, file.abs), input: { name, where } }, () => {
      writeAgreed(file, file.text, next.text);
      return `${where === 'replace' ? `Replaced ${name} (it was lines ${block.line} to ${block.end})` : `Added the code ${where} ${name}`} in ${file.rel}; it is now lines ${next.from} to ${next.to}.${next.note}`;
    });
  },
};

// ── rename_code ──

const IDENT = /^[A-Za-z_$][\w$]*$/;
const KEYWORDS = new Set('abstract and as assert async await bool boolean break byte case catch char class const continue def default defer del delete do double elif else enum except export extends false False final finally float fn for from func function global go if impl import in instanceof int interface is lambda let long loop match mod move mut namespace new None nonlocal not null object or package pass private protected pub public raise ref return select self Self short static struct super switch this throw throws trait true True try type typeof union unsafe use val var void where while with yield'.split(' '));

export interface RenamePlan { files: Array<{ file: CodeFile; text: string; count: number }>; /** Places with the name that were left, and why. */ left: Array<{ at: string; why: string }>; count: number }

const bare = (p: string): string => p.replace(/\.d\.ts$|\.\w+$/, '');
/** The file an import leads to, without its ending. Null for a package. */
const leadsTo = (file: CodeFile, spec: string): string | null => (spec.startsWith('.') ? bare(path.posix.normalize(path.posix.join(path.posix.dirname(file.rel), spec))) : null);
const isModule = (f: CodeFile): boolean => f.family === 'js' && /^\s*(?:import|export)\b/m.test(maskCode(f.text, f.family).text);

/** Where a JavaScript file gets a name from: each `{ name }` of an import, a re-export, `await import()` or `require()`. */
function broughtIn(file: CodeFile, name: string): string[] {
  const out: string[] = [];
  const has = (list: string) => list.split(',').some(x => x.trim().replace(/^type\s+/, '').split(/\s+as\s+|\s*:\s*/)[0].trim() === name);
  for (const m of file.text.matchAll(/\b(?:import|export)\b[^;{}()='"]*\{([^{}]*)\}\s*from\s*['"]([^'"\n]+)['"]|\{([^{}]*)\}\s*=\s*(?:await\s+import|require)\s*\(\s*['"]([^'"\n]+)['"]/g)) if (has(m[1] ?? m[3])) out.push(m[2] ?? m[4]);
  return out;
}

interface Scope { /** This file has the thing under its own name. */ own: boolean; /** Why not, when it does not. */ why: string; /** The names whose .name is the thing: `import * as x`. */ spaces: Set<string>; home: string }

/**
 * Whether a file means this definition when it uses the name. A JavaScript module only does when it defines the name or
 * brings it in; in the other languages a file sees its neighbours, so the name is all there is to go by.
 */
function scopeOf(file: CodeFile, hit: Found, others: Set<string>): Scope {
  const name = hit.block.name, home = bare(hit.file.rel), spaces = new Set<string>();
  if (file.rel === hit.file.rel) return { own: true, why: '', spaces, home };
  if (others.has(file.rel)) return { own: false, why: `this file has a ${name} of its own`, spaces, home };
  if (!isModule(hit.file)) return { own: true, why: '', spaces, home };
  for (const m of file.text.matchAll(/\bimport\s+(?:type\s+)?\*\s*as\s+([\w$]+)\s+from\s*['"]([^'"\n]+)['"]/g)) if (leadsTo(file, m[2]) === home) spaces.add(m[1]);
  const away = new Set([...others].map(bare));
  const own = broughtIn(file, name).some(spec => { const to = leadsTo(file, spec); return to !== null && !away.has(to); });
  return { own, why: 'this file does not import it, so it is something else', spaces, home };
}

/** What a rename changes in one file. `member` is a method: only places reached with a dot are its uses. */
function renameIn(file: CodeFile, from: string, to: string, member: boolean, scope: Scope, left: RenamePlan['left']): { text: string; count: number } {
  const m = maskCode(file.text, file.family).text;
  const js = file.family === 'js';
  const starts = new Set(blocksOf(file.text, file.family).filter(b => b.name === from && isMember(b)).map(b => b.line));
  let out = '', at = 0, count = 0, line = 1, seen = 0;
  const lineAt = (i: number): number => { for (; seen < i; seen++) if (m[seen] === '\n') line++; return line; };
  const say = (i: number, why: string) => left.push({ at: `${file.rel}:${lineAt(i)}`, why });
  for (const hit of file.text.matchAll(wholeWord(from))) {
    const i = hit.index, end = i + from.length;
    if (m.slice(i, end) !== from) { say(i, 'in a comment or a string'); continue; }
    const before = m.slice(Math.max(0, i - 400), i).trimEnd(), after = m.slice(end, end + 200).trimStart();
    const dotted = (/(?:\.|::|->)$/.test(before) && !before.endsWith('...')) || before.endsWith('#');
    const defined = starts.has(lineAt(i)) && !dotted && after[0] !== '.';
    let put = to;
    if (member) { if (!dotted && !defined) { say(i, 'not reached with a dot, so it is something else'); continue; } }
    else if (js && dotted && viaModule(file, i, scope)) { /* module.name is the thing itself */ }
    else {
      if (!scope.own) { say(i, scope.why); continue; }
      if (defined) { say(i, 'a method with the same name'); continue; }
      if (dotted && file.family !== 'rs' && file.family !== 'c') { say(i, 'after a dot: it may belong to something else'); continue; }
      if (file.family === 'py' && /^=(?!=)/.test(after) && /[(,]$/.test(before) && inside(m, i) === '(') { say(i, 'the name of an argument'); continue; }
      if (js && inside(m, i) === '{') {
        const key = /^\??:/.test(after) && (/[{,;]$/.test(before) || (/\n\s*$/.test(m.slice(0, i)) && !/[?=+\-*/&|<>(]$/.test(before)));
        if (key) { say(i, 'the name of a property'); continue; }
        // { name } on its own means { name: name }: only the value is renamed, except in import and export lists.
        if (/[{,]$/.test(before) && /^(?:[,}]|=(?![=>]))/.test(after) && !inList(m, i)) put = `${from}: ${to}`;
      }
    }
    out += file.text.slice(at, i) + put; at = end; count++;
  }
  return { text: out + file.text.slice(at), count };
}

/** Whether the dot before a place comes after the module the thing is in: `import('./x.js').name`, or `x.name` after `import * as x`. */
function viaModule(file: CodeFile, at: number, scope: Scope): boolean {
  const before = file.text.slice(Math.max(0, at - 300), at);
  const direct = /\bimport\(\s*['"]([^'"\n]+)['"]\s*\)\s*\)?\s*\.\s*$/.exec(before);
  if (direct) return leadsTo(file, direct[1]) === scope.home;
  const space = /(?<![\w$.])([\w$]+)\s*\.\s*$/.exec(before);
  return !!space && scope.spaces.has(space[1]);
}

/** The bracket around a place. */
function inside(m: string, at: number): string {
  let depth = 0;
  for (let i = at - 1; i >= 0; i--) {
    if (m[i] === ')' || m[i] === ']' || m[i] === '}') depth++;
    else if ((m[i] === '(' || m[i] === '[' || m[i] === '{') && depth-- === 0) return m[i];
  }
  return '';
}
/** Whether a place is in the braces of an import or export, `{ name } = await import()` and `require()` too. */
function inList(m: string, at: number): boolean {
  const open = m.lastIndexOf('{', at), close = m.indexOf('}', at);
  if (close > 0 && /^\s*=\s*(?:await\s+import|require)\s*\(/.test(m.slice(close + 1, close + 60))) return true;
  return /(?:^|[;\n}])\s*(?:import|export)\b[^;{}()=]*$/.test(m.slice(Math.max(0, open - 300), open));
}

export function planRename(code: ReturnType<typeof readCode>, hit: Found, to: string): RenamePlan {
  const from = hit.block.name, member = isMember(hit.block);
  const others = new Set(member ? [] : definitionsOf(code, from).filter(f => f.file.rel !== hit.file.rel && !isMember(f.block)).map(f => f.file.rel));
  const plan: RenamePlan = { files: [], left: [], count: 0 };
  for (const file of code.files) {
    if (file.family !== hit.file.family || !file.text.includes(from)) continue;
    const r = renameIn(file, from, to, member, scopeOf(file, hit, others), plan.left);
    if (r.count) { plan.files.push({ file, ...r }); plan.count += r.count; }
  }
  return plan;
}

export const RENAME_CODE: AgentTool = {
  name: 'rename_code', permission: 'edit',
  description: 'Rename a function, class, type or constant everywhere the project uses it, all files at once or none. It goes by name, not by type, so it says what it left alone (comments, strings, places after a dot). preview: true only shows what would change. Asks once.',
  parameters: obj({
    name: { type: 'string', description: 'What it is called now' }, new_name: { type: 'string', description: 'What it will be called' },
    path: { type: 'string', description: 'The file that defines it, when more than one does; or a folder to stay inside' }, preview: { type: 'boolean' }, members: { type: 'boolean', description: 'For a method: yes, every .name in these files is this one' },
  }, ['name', 'new_name']),
  async run(a, ctx) {
    const name = str(a.name).trim(), to = str(a.new_name).trim();
    if (!IDENT.test(to) || KEYWORDS.has(to)) return `[not done] "${to}" cannot be used as a name in code.`;
    if (name.split('.').pop() === to) return '[not done] That is its name already.';
    const base = a.path ? resolvePath(ctx.root, a.path) : ctx.root;
    if (!isInside(ctx.root, base)) return '[not done] Only code in the workspace can be renamed.';
    let plan: RenamePlan | undefined, hit: Found | undefined;
    const said = await guarded(ctx, { tool: 'search', target: name }, () => {
      // A file says which definition is meant, and every file that uses it changes; a folder keeps the change inside it.
      const from = lookIn(ctx.root, a.path), oneFile = statSync(from).isFile();
      const code = readCode(ctx.root, oneFile ? ctx.root : from);
      if (code.cut) throw new ToolError('The project is too large to be sure every use was seen, so nothing was renamed. Give a path.');
      hit = oneDefinition(oneFile ? readCode(ctx.root, from) : code, name);
      const clash = definitionsOf(code, to).filter(f => f.file.family === hit!.file.family && (f.file.rel === hit!.file.rel || !isModule(hit!.file)));
      if (clash.length) throw new ToolError(`"${to}" is already the name of something else:\n${clash.slice(0, 10).map(placeOf).join('\n')}`);
      const p = planRename(code, hit, to);
      const used = p.files.find(f => wholeWord(to, '').test(maskCode(f.file.text, f.file.family).text));
      if (used) throw new ToolError(`"${to}" is already used in ${used.file.rel}, so the two would get mixed up. Choose another name.`);
      plan = p;
      return partNote({ cut: false, skipped: code.skipped });
    });
    if (!plan || !hit) return said;
    const { files, left, count } = plan;
    const what = files.map(f => `${f.file.rel} (${f.count})`);
    const notes = left.length ? `\nLeft alone, by the same name:\n${left.slice(0, 20).map(l => `${l.at}  ${l.why}`).join('\n')}${left.length > 20 ? `\n... and ${left.length - 20} more` : ''}` : '';
    const list = `${what.slice(0, 40).join('\n')}${what.length > 40 ? `\n... and ${what.length - 40} more files` : ''}`;
    if (a.preview === true || a.preview === 'true') return `Would rename ${hit.block.name} to ${to} in ${count} place(s) in ${files.length} file(s):\n${list}${notes}${said}`;
    if (isMember(hit.block) && !(a.members === true || a.members === 'true')) return `[not done] ${placeOf(hit)} is a method. By name alone it cannot be told whose .${hit.block.name} each place means, and renaming would change all ${count}:\n${list}\nIf they are all this one, call again with members: true. If not, use edit_file.`;
    const targets = files.map(f => targetOf(ctx.root, f.file.abs));
    return guarded(ctx, { tool: 'edit', target: targets[0], also: targets.slice(1), input: { rename: hit.block.name, to } }, () => {
      for (const f of files) if (readFileSync(f.file.abs, 'utf8') !== f.file.text) throw new ToolError(`${f.file.rel} changed while this was waiting, so nothing was renamed. Try again.`);
      const done: typeof files = [];
      try { for (const f of files) { writeAgreed(f.file, f.file.text, f.text); done.push(f); } }
      catch (e) { for (const f of done) writeFileAtomic(f.file.abs, f.file.text); throw new ToolError(`${(e as Error).message} Everything was put back.`); }
      return `Renamed ${hit!.block.name} to ${to} in ${count} place(s) in ${files.length} file(s):\n${list}${notes}${said}`;
    });
  },
};

// ── check_code ──

const CHECKED = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts', '.py', '.json']);
const TYPED = /\.(?:tsx?|[mc]ts)$/i;
const NOT_CHECKED = new Set(['.git', 'node_modules', 'dist', 'build', 'out', '.cache', '__pycache__', '.venv', 'venv', 'target', '.next', 'vendor', '.vscode']);
const MAX_CHECKED = 400;

function filesToCheck(from: string): { files: string[]; cut: boolean } {
  if (statSync(from).isFile()) return { files: [from], cut: false };
  const files: string[] = [];
  let cut = false;
  const walk = (dir: string, depth: number): void => {
    let names: string[] = [];
    try { names = readdirSync(dir).sort(); } catch { return; }
    for (const n of names) {
      if (files.length >= MAX_CHECKED) { cut = true; return; }
      const abs = path.join(dir, n);
      let st; try { st = lstatSync(abs); } catch { continue; }
      if (st.isDirectory()) { if (depth < 30 && !NOT_CHECKED.has(n)) walk(abs, depth + 1); }
      // tsconfig and the like are JSON with comments, which is not a mistake in them.
      else if (st.isFile() && CHECKED.has(path.extname(n).toLowerCase()) && !/^[jt]sconfig.*\.json$|\.jsonc$/i.test(n)) files.push(abs);
    }
  };
  walk(from, 0);
  return { files, cut };
}

export const CHECK_CODE: AgentTool = {
  name: 'check_code', permission: 'read',
  description: 'Look for mistakes in code without running it: syntax of JavaScript, TypeScript, Python and JSON, and the project\'s own TypeScript type check when it has one (that part asks first). path is a file or a folder; everything when left out.',
  parameters: obj({ path: { type: 'string', description: 'A file or folder' }, types: { type: 'boolean', description: 'false skips the type check' } }),
  async run(a, ctx) {
    const base = a.path ? resolvePath(ctx.root, a.path) : ctx.root;
    let files: string[] = [], syntax: Diagnostic[] = [], cut = false;
    const unread: string[] = [];
    const first = await guarded(ctx, { tool: 'read', target: targetOf(ctx.root, base) }, async () => {
      ({ files, cut } = filesToCheck(lookIn(ctx.root, a.path)));
      const until = Date.now() + 120_000;
      for (const f of files) {
        if (Date.now() > until) { cut = true; break; }
        const d = await syntaxDiagnostics(ctx.root, f);
        if (d === null) unread.push(f); else syntax.push(...d);
      }
      return '';
    });
    if (first.startsWith('[not done]')) return first;
    if (!files.length) return 'There is nothing here that this can check (JavaScript, TypeScript, Python, JSON).';
    const read = files.length - unread.length;
    const out = [syntax.length ? `Mistakes in the syntax:\n${renderDiagnostics(syntax, 40)}` : read ? `Syntax: ${read} file(s) read, no mistakes.` : ''];
    if (cut) out.push('There are more files than were checked; give a folder to check the rest.');
    let types = '';
    const wantTypes = !(a.types === false || a.types === 'false') && files.some(f => TYPED.test(f));
    // Types mean little while a file cannot be read, so the syntax comes first.
    if (wantTypes && !syntax.length) {
      const check = typeCheckOf(ctx.root);
      if (!check) types = 'No type check: this project has no TypeScript compiler installed, or no tsconfig.json.';
      else types = await guarded(ctx, { tool: 'bash', target: check.command }, async () => {
        const r = await projectTypes(ctx.root, 240_000);
        if (!r || r.failed) return `The type check did not finish: ${r?.failed ?? 'it could not start'}`;
        const here = base === ctx.root ? r.list : r.list.filter(d => { const abs = path.resolve(ctx.root, d.file); return abs === base || isInside(base, abs); });
        const rest = r.list.length - here.length;
        return `${here.length ? `Type mistakes (${here.length}):\n${renderDiagnostics(here, 40)}` : 'Types: no mistakes.'}${rest ? `\n${rest} more in other files of the project.` : ''}`;
      });
      types = types.replace(/^\[not done\]/, 'The type check was not run:');
    }
    if (unread.length && !/^(?:Types|Type mistakes)/.test(types)) out.push(`${unread.length} file(s) could not be checked here (${[...new Set(unread.map(f => path.extname(f)))].join(', ')}).`);
    return [...out, types].filter(Boolean).join('\n');
  },
};

// ── run_tests ──

const q = (s: string): string => (/^[\w@%+=:,./-]+$/.test(s) && !s.startsWith('-') ? s : `'${s.replace(/'/g, `'\\''`)}'`);
const rx = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TEST_FILE = /(?:^|[._-])(?:test|spec)s?[._-]|[._-](?:test|spec)\.[a-z]+$|Tests?\.\w+$/i;

/** The command that runs a project's tests, worked out from its files. A string is why there is none. */
export function testCommand(root: string, opts: { file?: string; name?: string } = {}): { command: string } | string {
  const has = (f: string) => existsSync(path.join(root, f));
  const text = (f: string): string => { try { return readFileSync(path.join(root, f), 'utf8'); } catch { return ''; } };
  // A file is given relative to the project; ./ in front keeps one that starts with a dash from being read as an option.
  const file = opts.file ? q(opts.file.startsWith('-') ? `./${opts.file}` : opts.file) : '';
  const isDir = !!opts.file && existsSync(path.join(root, opts.file)) && statSync(path.join(root, opts.file)).isDirectory();
  const ext = opts.file ? path.extname(opts.file).toLowerCase() : '';
  let pkg: { scripts?: Record<string, string>; devDependencies?: Record<string, string>; dependencies?: Record<string, string> } | null = null;
  try { pkg = JSON.parse(text('package.json')); } catch { pkg = null; }
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };

  if (pkg || familyOf(opts.file ?? '') === 'js') {
    const script = pkg?.scripts?.test && !/no test specified/.test(pkg.scripts.test) ? pkg.scripts.test : '';
    const manager = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : 'node --run';
    if (!opts.file && !opts.name && script) return { command: `${manager} test` };
    if (!ext || familyOf(opts.file!) === 'js') {
      const body = opts.file && !isDir ? text(opts.file) : '';
      const bin = (b: string) => has(`node_modules/.bin/${b}`);
      const uses = /from\s+['"]node:test['"]|require\(['"]node:test['"]\)/.test(body) ? 'node' : /['"]bun:test['"]/.test(body) ? 'bun'
        : /['"]vitest['"]/.test(body) || (!body && deps.vitest) ? 'vitest' : deps.jest ? 'jest' : deps.vitest ? 'vitest' : /\bbun test\b/.test(script) ? 'bun' : 'node';
      if (uses === 'vitest' || uses === 'jest') {
        if (!bin(uses)) return `This project's tests use ${uses}, which is not installed here (no node_modules/.bin/${uses}).`;
        return { command: [`node_modules/.bin/${uses}`, uses === 'vitest' ? 'run' : '', opts.name ? `-t ${q(rx(opts.name))}` : '', file].filter(Boolean).join(' ') };
      }
      if (uses === 'bun') return 'These tests are written for the Bun program, which is not used here.';
      return { command: ['node --test', opts.name ? `--test-name-pattern=${q(rx(opts.name))}` : '', file].filter(Boolean).join(' ') };
    }
  }
  const python = ext === '.py' || (!ext && (has('pytest.ini') || has('pyproject.toml') || has('setup.py') || has('setup.cfg') || has('tox.ini') || has('requirements.txt') || has('conftest.py')));
  if (python) {
    const pytest = has('pytest.ini') || has('conftest.py') || has('tests/conftest.py') || /\[tool\.pytest|pytest/.test(text('pyproject.toml') + text('setup.cfg') + text('tox.ini') + text('requirements.txt') + text('requirements-dev.txt')) || (!!ext && /^\s*(?:import|from)\s+pytest\b/m.test(text(opts.file!)));
    if (pytest) return { command: ['python3 -m pytest -q', opts.name ? `-k ${q(opts.name)}` : '', file].filter(Boolean).join(' ') };
    if (!opts.file || isDir) return { command: ['python3 -m unittest discover', file ? `-s ${file}` : '', opts.name ? `-k ${q(opts.name)}` : ''].filter(Boolean).join(' ') };
    // By folder and file name, not as a module path: a folder can share its name with an installed module.
    return { command: ['python3 -m unittest discover', `-s ${q(path.posix.dirname(opts.file))}`, `-p ${q(path.posix.basename(opts.file))}`, opts.name ? `-k ${q(opts.name)}` : ''].filter(Boolean).join(' ') };
  }
  if (has('Cargo.toml')) return { command: ['cargo test', opts.name ? q(opts.name) : ''].filter(Boolean).join(' ') };
  if (has('go.mod')) return { command: ['go test', opts.name ? `-run ${q(rx(opts.name))}` : '', opts.file ? q(`./${isDir ? opts.file : path.posix.dirname(opts.file)}`) : './...'].filter(Boolean).join(' ') };
  if (!opts.file && /^test:/m.test(text('Makefile'))) return { command: 'make test' };
  return 'No tests were found that this knows how to run (package.json, node --test, vitest, jest, pytest, unittest, cargo, go, make). Use bash with the command.';
}

const KEEP = 400_000;
/** Run a command and keep the end of what it says, which is where a test run says how it went. */
function runKeepingEnd(command: string, cwd: string, timeoutMs: number): Promise<{ code: number | null; out: string; timedOut: boolean; error?: string }> {
  return new Promise(resolve => {
    const env: NodeJS.ProcessEnv = { ...process.env, CI: '1', NO_COLOR: '1', TERM: 'dumb', PAGER: 'cat', GIT_PAGER: 'cat' };
    delete env.FORCE_COLOR; delete env.NODE_TEST_CONTEXT;
    const child = spawn('/bin/bash', ['-c', command], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let out = '', timedOut = false;
    const add = (b: Buffer) => { out += b.toString('utf8'); if (out.length > KEEP * 2) out = out.slice(-KEEP); };
    child.stdout.on('data', add); child.stderr.on('data', add);
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-child.pid!, 'SIGKILL'); } catch { child.kill('SIGKILL'); } }, timeoutMs);
    const free = whenStopped(() => { timedOut = true; try { process.kill(-child.pid!, 'SIGKILL'); } catch { child.kill('SIGKILL'); } });
    child.on('error', e => { clearTimeout(timer); free(); resolve({ code: 127, out, timedOut, error: e.message }); });
    child.on('close', code => { clearTimeout(timer); free(); resolve({ code, out, timedOut }); });
  });
}

/** What a test run said: how many passed and failed, and which failed. Numbers are null when it did not say. */
export function readTestOutput(raw: string): { passed: number | null; failed: number | null; names: string[] } {
  const out = raw.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '');
  const sum = (re: RegExp): number | null => { const all = [...out.matchAll(re)]; return all.length ? all.reduce((n, m) => n + Number(m[1]), 0) : null; };
  let passed: number | null = null, failed: number | null = null;
  const take = (p: RegExp, f: RegExp) => { if (passed === null && failed === null) { passed = sum(p); failed = sum(f); } };
  take(/^(?:#|ℹ) pass (\d+)$/gm, /^(?:#|ℹ) fail (\d+)$/gm);                                         // node --test
  take(/^\s*(\d+) pass$/gm, /^\s*(\d+) fail$/gm);                                                    // bun test
  take(/^\s*Tests:?\s.*?(\d+) passed/gm, /^\s*Tests:?\s.*?(\d+) failed/gm);                          // vitest, jest
  take(/^test result:.*?(\d+) passed/gm, /^test result:.*?(\d+) failed/gm);                          // cargo
  take(/^(?:=+ )?(?:.*?, )?(\d+) passed\b.* in [\d.]+/gm, /^(?:=+ )?(?:.*?, )?(\d+) failed\b.* in [\d.]+/gm);   // pytest
  const ran = sum(/^Ran (\d+) tests? in/gm);                                                         // unittest
  if (ran !== null && passed === null && failed === null) { failed = (sum(/^FAILED \(.*?failures=(\d+)/gm) ?? 0) + (sum(/^FAILED \(.*?errors=(\d+)/gm) ?? 0); passed = Math.max(0, ran - failed); }
  const names = new Set<string>();
  for (const re of [/^\s*not ok \d+ - (.+?)(?: # .*)?$/gm, /^\s*✖ (.+?)(?: \([\d.]+m?s\))?$/gm, /^\(fail\) (.+?)(?: \[[\d.]+m?s\])?$/gm, /^\s*FAIL\s+(\S.* > .+)$/gm, /^\s*● (.+)$/gm, /^FAILED (\S+::\S+)/gm, /^(?:FAIL|ERROR): (.+)$/gm, /^test (\S+) \.\.\. FAILED$/gm, /^\s*--- FAIL: (\S+)/gm]) {
    for (const m of out.matchAll(re)) if (!/^failing tests:?$/i.test(m[1].trim())) names.add(m[1].trim().slice(0, 200));
  }
  return { passed, failed, names: [...names] };
}

export function testReport(command: string, r: { code: number | null; out: string; timedOut: boolean; error?: string }, ms: number): string {
  const clean = r.out.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '').trim();
  const t = readTestOutput(clean), took = `${(ms / 1000).toFixed(1)} s`;
  const counts = [t.passed !== null ? `${t.passed} passed` : '', t.failed ? `${t.failed} failed` : ''].filter(Boolean).join(', ');
  const ok = r.code === 0 && !r.timedOut && !t.failed;
  const head = r.error ? `The tests could not start: ${r.error}`
    : r.timedOut ? `The tests were stopped after ${took}${counts ? ` (${counts} so far)` : ''}. Give one file, or a longer timeout_ms.`
    : ok ? (t.passed ? `All tests passed: ${counts}, in ${took}.` : t.passed === 0 ? 'No test ran. Check the path and the name.' : `The test command ended without an error in ${took}, but did not say how many tests ran.`)
    : t.failed || t.names.length ? `Tests failed: ${counts || `${t.names.length} seen`}, in ${took}.` : `The test command failed (exit code ${r.code}) after ${took}, and named no failed test.`;
  const failing = !ok && t.names.length ? `\nFailed:\n${t.names.slice(0, 30).map(n => `- ${n}`).join('\n')}${t.names.length > 30 ? `\n... and ${t.names.length - 30} more` : ''}` : '';
  if (ok && t.passed) return `${head}\n$ ${command}`;
  const room = 3500;
  return `${head}${failing}\n$ ${command}\n${clean.length > room ? `[the last ${room} characters of ${clean.length}]\n${clean.slice(-room)}` : clean}`.trimEnd();
}

export const RUN_TESTS: AgentTool = {
  name: 'run_tests', permission: 'bash',
  description: 'Run the project\'s tests and say which failed. Works out the command itself (package.json, node --test, vitest, jest, pytest, unittest, cargo, go, make). path runs one test file or folder, name one test. Asks first.',
  parameters: obj({ path: { type: 'string', description: 'One test file or folder' }, name: { type: 'string', description: 'Only tests with this in their name' }, timeout_ms: { type: 'integer', description: `Stop after this long (default ${DEFAULT_BASH_MS}, at most ${MAX_BASH_MS})` } }),
  async run(a, ctx) {
    let file: string | undefined;
    if (a.path) {
      const abs = resolvePath(ctx.root, a.path);
      if (!isInside(ctx.root, abs)) return '[not done] Only tests in the workspace can be run.';
      if (!existsSync(abs)) return `[not done] Nothing at ${targetOf(ctx.root, abs)}.`;
      const rel = targetOf(ctx.root, abs);
      if (rel !== '.') file = rel;
      if (file && statSync(abs).isFile() && !TEST_FILE.test(path.basename(abs)) && !/(?:^|\/)(?:tests?|specs?|__tests__)\//.test(rel) && !/\b(?:test|it|describe|def test_\w+|unittest)\b/.test(readFileSync(abs, 'utf8').slice(0, 200_000))) return `[not done] ${rel} does not look like a test file.`;
    }
    const cmd = testCommand(ctx.root, { file, name: str(a.name).trim() || undefined });
    if (typeof cmd === 'string') return `[not done] ${cmd}`;
    const want = Number(a.timeout_ms), ms = Math.min(MAX_BASH_MS, Math.max(1000, Number.isFinite(want) && want > 0 ? Math.floor(want) : DEFAULT_BASH_MS));
    const banned = bannedProgram(cmd.command);
    if (banned) return banned;
    return guarded(ctx, { tool: 'bash', target: cmd.command }, async () => { const t0 = Date.now(); const r = await runKeepingEnd(cmd.command, ctx.root, ms); return testReport(cmd.command, r, Date.now() - t0); });
  },
};

// ── project_scripts: what people use npm for, done with Node ──

interface Manifest { scripts?: Record<string, unknown>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> }
/** The project's scripts, and which packages it names are here. */
function projectText(root: string, pkg: Manifest): string {
  const scripts = Object.entries(pkg.scripts ?? {}).filter(([, v]) => typeof v === 'string').map(([k, v]) => `  ${k}: ${String(v).slice(0, 200)}`);
  const packages = Object.entries({ ...pkg.dependencies, ...pkg.devDependencies }).map(([k, range]) => {
    let have = '';
    try { have = String(JSON.parse(readFileSync(path.join(root, 'node_modules', k, 'package.json'), 'utf8')).version); } catch { /* not here */ }
    return `  ${k} ${range}: ${have ? `${have} is here` : 'not here'}`;
  });
  return `${scripts.length ? `Scripts (${scripts.length}):\n${scripts.join('\n')}` : 'This project has no scripts.'}\n${packages.length ? `Packages it names:\n${packages.join('\n')}` : 'It needs no packages.'}`;
}

export const PROJECT_SCRIPTS: AgentTool = {
  name: 'project_scripts', permission: 'bash',
  description: 'What npm is used for, without npm. Without a name: the project\'s scripts (package.json) and which packages it needs are here. With a name: run that script with Node, e.g. name "build". Asks before it runs one. It installs nothing.',
  parameters: obj({ name: { type: 'string', description: 'The script to run' }, args: { type: 'array', items: { type: 'string' }, description: 'Words to give the script' }, timeout_ms: { type: 'integer', description: `Stop after this long (default ${DEFAULT_BASH_MS}, at most ${MAX_BASH_MS})` } }),
  async run(a, ctx) {
    let pkg: Manifest;
    try { pkg = JSON.parse(readFileSync(path.join(ctx.root, 'package.json'), 'utf8')) ?? {}; } catch { return '[not done] There is no package.json that can be read in this folder.'; }
    const name = str(a.name).trim();
    if (!name) return guarded(ctx, { tool: 'read', target: 'package.json' }, () => projectText(ctx.root, pkg));
    const body = Object.keys(pkg.scripts ?? {}).includes(name) ? pkg.scripts![name] : null;
    if (typeof body !== 'string') return `[not done] There is no script called ${name}. ${Object.keys(pkg.scripts ?? {}).length ? `There are: ${Object.keys(pkg.scripts!).join(', ')}.` : 'The project has none.'}`;
    const banned = bannedProgram(body);
    if (banned) return `${banned} The script "${name}" is: ${body}`;
    const args = Array.isArray(a.args) ? a.args.map(String) : [];
    // The script itself is what is asked about and run, so nobody says yes to a name alone. (`node --run` breaks on a ' in a word.)
    const command = [body, ...args.map(q)].join(' ');
    const want = Number(a.timeout_ms), ms = Math.min(MAX_BASH_MS, Math.max(1000, Number.isFinite(want) && want > 0 ? Math.floor(want) : DEFAULT_BASH_MS));
    return guarded(ctx, { tool: 'bash', target: command }, async () => {
      const t0 = Date.now(), r = await runKeepingEnd(`PATH="$PWD/node_modules/.bin:$PATH"\n${command}`, ctx.root, ms);
      const clean = r.out.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').trim(), took = `${((Date.now() - t0) / 1000).toFixed(1)} s`;
      const head = r.error ? `It could not start: ${r.error}` : r.timedOut ? `Stopped after ${took}.` : r.code === 0 ? `Done in ${took}.` : `Failed (exit code ${r.code}) after ${took}.`;
      return `${head}\n$ ${command}\n${clean.length > 6000 ? `[the last 6000 characters of ${clean.length}]\n${clean.slice(-6000)}` : clean}`.trimEnd();
    });
  },
};

export const CODE_TOOLS: AgentTool[] = [FIND_CODE, REPLACE_CODE, RENAME_CODE, CHECK_CODE, RUN_TESTS, PROJECT_SCRIPTS];
export const codeTools = (env: NodeJS.ProcessEnv = process.env): AgentTool[] => (codeToolsOn(env) ? CODE_TOOLS : []);
