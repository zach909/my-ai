/**
 * Finding one's way in code: the `find_code` tool, and the reading of code it and code-tools.ts share.
 *
 *   outline      the functions, classes and types of one file, with their lines
 *   show         the whole text of one function, class or type, by name
 *   find         where a name is defined, anywhere in the project
 *   references   every place a name is used (comments and strings left out)
 *   map          the files the rest of the project leans on most, and what each defines: where to start reading
 *
 * There is no compiler here. Definitions are found by the way each language writes them, uses by the whole word, and
 * where a function ends by its brackets (Python: its indentation), with strings and comments blanked out first so a
 * bracket or a name inside one never counts. Good enough to find the place; it does not know types.
 * Node built-ins and this repository only.
 */
import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { guarded, resolvePath, targetOf, ToolError, type AgentTool } from './agent-tools.js';
import { relPosix } from './paths.js';

export interface CodeSymbol { name: string; kind: string; line: number; depth: number }
export interface CodeBlock extends CodeSymbol { /** Last line, from 1. */ end: number; /** The class or type it is in. */ parent?: string }

// ── languages ──

const NAME = '([A-Za-z_$][\\w$]*)';
const r = (s: string): RegExp => new RegExp(s);
type Rules = Array<[string, RegExp]>;
/** How each language writes a definition: what it is called, and the pattern whose first group is the name. */
const JS: Rules = [
  ['class', r(`^\\s*(?:export\\s+)?(?:default\\s+)?(?:declare\\s+)?(?:abstract\\s+)?class\\s+${NAME}`)],
  ['function', r(`^\\s*(?:export\\s+)?(?:default\\s+)?(?:declare\\s+)?(?:async\\s+)?function\\s*\\*?\\s*${NAME}`)],
  ['interface', r(`^\\s*(?:export\\s+)?(?:declare\\s+)?interface\\s+${NAME}`)],
  ['type', r(`^\\s*(?:export\\s+)?type\\s+${NAME}\\s*(?:<[^=]*>)?\\s*=`)],
  ['enum', r(`^\\s*(?:export\\s+)?(?:const\\s+)?enum\\s+${NAME}`)],
  ['function', r(`^(?:export\\s+)?(?:const|let|var)\\s+${NAME}\\s*(?::[^=]+)?=\\s*(?:async\\s*)?(?:<[^>]*>\\s*)?(?:\\([^)]*\\)|[\\w$]+)\\s*(?::[^=]+)?=>`)],
  ['const', r(`^(?:export\\s+)?(?:declare\\s+)?(?:const|let|var)\\s+${NAME}\\b`)],
  ['method', r(`^\\s+(?:(?:public|private|protected|static|override|readonly|async|get|set)\\s+)*[*#]?${NAME}\\s*(?:<[^>]*>)?\\([^;]*\\)\\s*(?::\\s*[^{;]+)?\\{`)],
  ['method', r(`^\\s+(?:(?:public|private|protected|static|override|readonly)\\s+)*#?${NAME}\\s*(?::[^=]+)?=\\s*(?:async\\s*)?\\([^)]*\\)\\s*(?::[^=]+)?=>`)],
];
/** A method whose parameters go over several lines: only a method if a body follows the closing bracket (checked in symbolsOf). */
const JS_LONG = r(`^\\s+(?:(?:public|private|protected|static|override|async)\\s+)*[*#]?${NAME}\\s*\\([^)]*$`);
const PY: Rules = [['class', r(`^\\s*class\\s+${NAME}`)], ['function', r(`^\\s*(?:async\\s+)?def\\s+${NAME}`)], ['const', /^([A-Z][A-Z0-9_]{2,})\s*(?::[^=]+)?=/]];
const JVM: Rules = [
  ['class', r(`^\\s*(?:[\\w@()]+\\s+)*(?:class|object|record)\\s+${NAME}`)], ['interface', r(`^\\s*(?:\\w+\\s+)*interface\\s+${NAME}`)], ['enum', r(`^\\s*(?:\\w+\\s+)*enum\\s+(?:class\\s+)?${NAME}`)],
  ['function', r(`^\\s*(?:\\w+\\s+)*fun\\s+(?:<[^>]*>\\s*)?(?:[\\w.<>?]+\\.)?${NAME}\\s*\\(`)],
  ['method', r(`^\\s+(?:(?:public|private|protected|static|final|synchronized|abstract)\\s+)+[\\w<>\\[\\],.?]+\\s+${NAME}\\s*\\(`)],
];
const GO: Rules = [['method', r(`^func\\s+\\([^)]*\\)\\s*${NAME}`)], ['function', r(`^func\\s+${NAME}`)], ['type', r(`^type\\s+${NAME}`)]];
const RS: Rules = [['function', r(`^\\s*(?:pub(?:\\([^)]*\\))?\\s+)?(?:const\\s+|async\\s+|unsafe\\s+|extern\\s+\\S+\\s+)*fn\\s+${NAME}`)], ['type', r(`^\\s*(?:pub(?:\\([^)]*\\))?\\s+)?(?:struct|enum|trait|type|union)\\s+${NAME}`)], ['impl', r(`^\\s*(?:unsafe\\s+)?impl(?:<[^{]*?>)?\\s+(?:[\\w:<>, ]+\\s+for\\s+)?${NAME}`)], ['macro', r(`^\\s*macro_rules!\\s+${NAME}`)]];
const C: Rules = [['type', r(`^\\s*(?:typedef\\s+)?(?:class|struct|enum|union|namespace)\\s+${NAME}\\s*(?:[:{]|$)`)], ['macro', r(`^#define\\s+${NAME}`)], ['function', r(`^[A-Za-z_][\\w\\s*&:<>,]*?[\\s*&]${NAME}\\s*\\([^;]*$`)]];
const SH: Rules = [['function', /^\s*(?:function\s+)?([A-Za-z_][\w-]*)\s*\(\)\s*\{?/]];

export type Family = 'js' | 'py' | 'jvm' | 'go' | 'rs' | 'c' | 'sh';
const RULES: Record<Family, Rules> = { js: JS, py: PY, jvm: JVM, go: GO, rs: RS, c: C, sh: SH };
const FAMILIES: Record<string, Family> = {
  '.ts': 'js', '.tsx': 'js', '.mts': 'js', '.cts': 'js', '.js': 'js', '.jsx': 'js', '.mjs': 'js', '.cjs': 'js', '.py': 'py', '.kt': 'jvm', '.java': 'jvm', '.go': 'go', '.rs': 'rs',
  '.c': 'c', '.h': 'c', '.cc': 'c', '.cpp': 'c', '.hpp': 'c', '.sh': 'sh', '.bash': 'sh',
};
export const familyOf = (file: string): Family | null => FAMILIES[path.extname(file).toLowerCase()] ?? null;
const NOT_NAMES = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'constructor', 'else', 'do', 'new', 'await', 'typeof', 'in', 'of', 'with', 'super', 'throw', 'yield']);

// ── code without its strings and comments ──

/** What stands in for a character inside a string: not a space (the string is there) and not part of any name. */
const FILL = '\u0001';
export interface Masked { text: string; /** Lines (from 0) that begin inside a string. */ inString: Set<number> }

/**
 * The same text, the same length and the same lines, with comments blanked and strings filled in. Code inside a string
 * (`${x}` in JavaScript and Kotlin, `{x}` in a Python f-string) stays.
 */
export function maskCode(src: string, family: Family): Masked {
  const out = src.split('');
  const inString = new Set<number>();
  const n = src.length;
  let i = 0, line = 0;
  const put = (at: number, c: string) => { if (src[at] !== '\n') out[at] = c; };
  /** The last character that counts, and the word it ends: tells a regular expression from a division. */
  let last = '', prev = '', word = '', gap = false;
  const saw = (c: string) => { if (/\s/.test(c)) { gap = true; return; } word = /[\w$]/.test(c) ? (gap || !/[\w$]/.test(last) ? c : word + c) : ''; prev = last; last = c; gap = false; };
  const skipTo = (end: number, c: string, str = false) => { for (; i < end && i < n; i++) { if (src[i] === '\n') { line++; if (str) inString.add(line); } else put(i, c); } };

  /** Code up to `stop` at bracket depth 0 (or the end). `i` ends on the stop character. */
  const code = (stop: string | null): void => {
    let depth = 0;
    while (i < n) {
      const c = src[i], two = src.slice(i, i + 2);
      if (stop && depth === 0 && c === stop) return;
      if (c === '\n') { line++; gap = true; i++; continue; }
      const lineComment = family === 'py' || family === 'sh' ? c === '#' && (family === 'py' || i === 0 || /\s/.test(src[i - 1])) : two === '//';
      if (lineComment) { const e = src.indexOf('\n', i); skipTo(e < 0 ? n : e, ' '); continue; }
      if (two === '/*' && family !== 'py' && family !== 'sh') { const e = src.indexOf('*/', i + 2); skipTo(e < 0 ? n : e + 2, ' '); gap = true; continue; }
      if (c === '"' || c === "'" || (c === '`' && (family === 'js' || family === 'go'))) {
        if (c === "'" && family === 'rs' && !/^'(?:\\.[^']*|[^'\\])'/.test(src.slice(i, i + 14))) { saw(c); i++; continue; }   // a lifetime
        string(c); last = FILL; word = ''; gap = false; continue;
      }
      if (family === 'js' && c === '/' && !(last === '!' && /[\w$)\]]/.test(prev)) && (/^[(,=:[!&|?{};+\-*%~^<>]?$/.test(last) || /^(return|typeof|case|in|of|do|else|void|delete|throw|await|yield|instanceof)$/.test(word))) {
        const end = regexEnd(i);
        if (end > 0) { skipTo(end, FILL); last = FILL; word = ''; gap = false; continue; }
      }
      if (c === '{' || c === '(' || c === '[') depth++;
      else if (c === '}' || c === ')' || c === ']') depth--;
      saw(c); i++;
    }
  };
  const regexEnd = (at: number): number => {
    let set = false;
    for (let j = at + 1; j < n; j++) {
      const c = src[j];
      if (c === '\n') return 0;
      if (c === '\\') j++;
      else if (c === '[') set = true;
      else if (c === ']') set = false;
      else if (c === '/' && !set) { j++; while (/[a-z]/i.test(src[j] ?? '')) j++; return j; }
    }
    return 0;
  };
  const string = (q: string): void => {
    const triple = (family === 'py' || family === 'jvm') && src.startsWith(q.repeat(3), i);
    const close = triple ? q.repeat(3) : q;
    const f = family === 'py' && /(?:^|[^\w])(?:[rb]?f|f[rb]?)$/i.test(src.slice(Math.max(0, i - 3), i));
    const raw = (family === 'go' && q === '`') || (family === 'sh' && q === "'") || (triple && family === 'jvm');
    const long = triple || q === '`' || family === 'sh' || family === 'rs';
    skipTo(i + close.length, FILL, true);
    while (i < n) {
      if (src.startsWith(close, i)) { skipTo(i + close.length, FILL, true); return; }
      const c = src[i];
      if (c === '\\' && !raw) { skipTo(i + 2, FILL, true); continue; }
      if (c === '\n' && !long) return;   // never closed: only this line is lost
      const holed = (family === 'js' && q === '`') || (family === 'jvm' && q === '"');
      if (holed && c === '$' && src[i + 1] === '{') { put(i, FILL); i += 2; saw('{'); code('}'); i++; continue; }
      if (family === 'jvm' && q === '"' && c === '$' && /[A-Za-z_]/.test(src[i + 1] ?? '')) { put(i, FILL); i++; while (/\w/.test(src[i] ?? '')) i++; continue; }
      if (f && c === '{') { if (src[i + 1] === '{') { skipTo(i + 2, FILL, true); continue; } i++; saw('{'); code('}'); i++; continue; }
      skipTo(i + 1, FILL, true);
    }
  };
  code(null);
  return { text: out.join(''), inString };
}

// ── what a file defines, and where each thing ends ──

const MAX_LINE = 600;
const depthOf = (line: string): number => Math.min(8, Math.floor(line.replace(/\t/g, '  ').search(/\S|$/) / 2));

function symbolsIn(masked: string, family: Family): CodeSymbol[] {
  const out: CodeSymbol[] = [];
  let at = 0;
  masked.split('\n').forEach((line, i) => {
    const start = at; at += line.length + 1;
    if (line.length > MAX_LINE || !line.trim()) return;
    for (const [kind, re] of RULES[family]) {
      const m = re.exec(line);
      if (m && !NOT_NAMES.has(m[1])) { out.push({ name: m[1], kind, line: i + 1, depth: depthOf(line) }); return; }
    }
    const m = family === 'js' ? JS_LONG.exec(line) : null;
    if (m && !NOT_NAMES.has(m[1])) {
      const close = matching(masked, start + line.indexOf('(', m[0].indexOf(m[1])));
      if (close > 0 && /^\s*(?::[^{;=()]+)?\{/.test(masked.slice(close + 1, close + 300))) out.push({ name: m[1], kind: 'method', line: i + 1, depth: depthOf(line) });
    }
  });
  return out;
}

export function symbolsOf(text: string, ext: string): CodeSymbol[] {
  const family = FAMILIES[ext.toLowerCase()];
  return family ? symbolsIn(maskCode(text, family).text, family) : [];
}

/** The bracket that closes the one at `open`, or -1. */
function matching(masked: string, open: number): number {
  let depth = 0;
  for (let i = open; i < masked.length; i++) {
    const c = masked[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if ((c === ')' || c === ']' || c === '}') && --depth === 0) return i;
  }
  return -1;
}

/** Whether every bracket is closed. The new text of a function is checked with it before it is written. */
export function balanced(masked: string): boolean {
  const open: string[] = [];
  for (const c of masked) {
    if (c === '(' || c === '[' || c === '{') open.push(c);
    else if (c === ')' || c === ']' || c === '}') { if (open.pop() !== (c === ')' ? '(' : c === ']' ? '[' : '{')) return false; }
  }
  return open.length === 0;
}

/** Where the thing that starts at `start` ends (one past its last character), for languages with brackets. */
function braceEnd(m: string, start: number, family: Family): number {
  let depth = 0, last = '', before = '';
  for (let i = start; i < m.length; i++) {
    const c = m[i];
    if (c === '\n' && depth === 0) {
      const rest = /\S/.exec(m.slice(i, i + 2000));
      const next = rest ? m.slice(i + rest.index, i + rest.index + 12) : '';
      const goesOn = /[=,+|&?:([]/.test(last) || (last === '>' && /[=-]/.test(before)) || /^(?:[.?:|&={>]|\+|(?:where|throws|extends|implements)\b)/.test(next);
      if (!goesOn) return i;
      continue;
    }
    if (/\s/.test(c)) continue;
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') {
      if (--depth < 0) return i;
      // The } of a ${} is followed by the rest of its string.
      if (depth === 0 && c === '}' && m[i + 1] !== FILL) {
        const nl = m.indexOf('\n', i);
        const after = m.slice(i + 1, nl < 0 ? m.length : nl).trim();
        if (after[0] === ';') return m.indexOf(';', i) + 1;
        if (!/^(?:[{|&=[.(?:>]|as\b|satisfies\b)/.test(after) && !(family === 'c' && /^\w/.test(after))) {
          const n2 = after ? '' : m.slice(i + 1, i + 400).trimStart();
          if (!/^[.|&>]/.test(n2)) return i + 1;
        }
      }
    } else if (c === ';' && depth === 0) return i + 1;
    before = last; last = c;
  }
  return m.length;
}

/** The last line (from 1) of a Python definition that starts on `line` (from 1). */
function pythonEnd(lines: string[], masked: string[], inString: Set<number>, line: number): number {
  const indent = (s: string) => s.replace(/\t/g, '        ').search(/\S|$/);
  const own = indent(lines[line - 1]);
  let end = line, depth = 0;
  for (let i = line - 1; i < lines.length; i++) {
    const free = i > line - 1 && depth === 0 && !inString.has(i);
    if (free && masked[i].trim() && indent(masked[i]) <= own) break;
    for (const c of masked[i]) { if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--; }
    if (inString.has(i) || depth > 0 || (lines[i].trim() && (i === line - 1 || indent(lines[i]) > own || masked[i].trim()))) end = i + 1;
  }
  return end;
}

const HOLDERS = new Set(['class', 'interface', 'enum', 'impl', 'type']);

/** Everything a file defines, with the lines each covers and what it is inside. */
export function blocksOf(text: string, family: Family, masked = maskCode(text, family)): CodeBlock[] {
  const lines = text.split('\n'), mlines = masked.text.split('\n');
  const starts: number[] = [0];
  for (const l of mlines) starts.push(starts[starts.length - 1] + l.length + 1);
  const lineAt = (off: number): number => { let lo = 0, hi = mlines.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= off) lo = mid; else hi = mid - 1; } return lo + 1; };
  // A line break inside a string ends nothing.
  const solid = mlines.map((l, i) => l + (i === mlines.length - 1 ? '' : masked.inString.has(i + 1) ? FILL : '\n')).join('');
  const list: CodeBlock[] = symbolsIn(masked.text, family).map(s => {
    let end = s.line;
    if (family === 'py') end = pythonEnd(lines, mlines, masked.inString, s.line);
    else if (family === 'sh') {
      const pad = lines[s.line - 1].match(/^\s*/)![0];
      const at = lines.findIndex((l, i) => i >= s.line - 1 && (i === s.line - 1 ? /\}\s*$/.test(mlines[i]) : l.startsWith(`${pad}}`)));
      end = at < 0 ? s.line : at + 1;
    } else if (s.kind === 'macro' && family === 'c') { while (/\\\s*$/.test(lines[end - 1])) end++; }
    else {
      const from = starts[s.line - 1];
      const stop = braceEnd(solid, from + mlines[s.line - 1].search(/\S|$/), family);
      const used = masked.text.slice(from, stop).trimEnd().length;
      end = lineAt(from + Math.max(0, used - 1));
    }
    return { ...s, end };
  });
  // The nearest class or type around each one.
  const open: CodeBlock[] = [];
  for (const b of list) {
    while (open.length && open[open.length - 1].end < b.line) open.pop();
    const holder = open[open.length - 1];
    if (holder && HOLDERS.has(holder.kind)) b.parent = holder.name;
    if (b.end > b.line) open.push(b);
  }
  return list;
}

/** Whether it belongs to a class, so other code reaches it with a dot. */
export const isMember = (b: CodeBlock): boolean => b.kind === 'method' || (!!b.parent && b.kind === 'function');

// ── the project's files ──

const SKIP = new Set(['.git', 'node_modules', 'dist', 'build', 'out', '.cache', '__pycache__', '.venv', 'venv', 'target', '.next', 'vendor']);
export const MAX_CODE_FILES = 6000, MAX_CODE_BYTES = 1024 * 1024;
const MAX_MS = 20_000;

export interface CodeFile { rel: string; abs: string; family: Family; text: string }
export interface CodeFiles { files: CodeFile[]; /** It stopped early: there are more files. */ cut: boolean; /** Too big to read. */ skipped: string[] }

/** The code files under a file or folder, with their text. Links are not followed. Bounded in number, size and time. */
export function readCode(root: string, from = root): CodeFiles {
  const files: CodeFile[] = [], skipped: string[] = [];
  const until = Date.now() + MAX_MS;
  let cut = false;
  const one = (abs: string, size: number): void => {
    const family = familyOf(abs);
    if (!family) return;
    const rel = relPosix(root, abs);
    if (size > MAX_CODE_BYTES) { skipped.push(rel); return; }
    try { files.push({ rel, abs, family, text: readFileSync(abs, 'utf8') }); } catch { skipped.push(rel); }
  };
  const walk = (dir: string, depth: number): void => {
    if (depth > 30 || cut) return;
    let names: string[] = [];
    try { names = readdirSync(dir).sort(); } catch { return; }
    for (const n of names) {
      if (files.length >= MAX_CODE_FILES || Date.now() > until) { cut = true; return; }
      const abs = path.join(dir, n);
      let st; try { st = lstatSync(abs); } catch { continue; }
      if (st.isDirectory()) { if (!SKIP.has(n)) walk(abs, depth + 1); } else if (st.isFile()) one(abs, st.size);
    }
  };
  const st = lstatSync(from);
  if (st.isDirectory()) walk(from, 0); else if (st.isFile()) one(from, st.size);
  return { files, cut, skipped };
}

const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const wholeWord = (name: string, flags = 'g'): RegExp => new RegExp(`(?<![\\w$])${escaped(name)}(?![\\w$])`, flags);
const lineText = (text: string, line: number): string => (text.split('\n')[line - 1] ?? '').trim().slice(0, 160);
export const partNote = (c: Pick<CodeFiles, 'cut' | 'skipped'>): string =>
  `${c.cut ? '\n(The project is large; only part of it was read. Give a path to look in one folder.)' : ''}${c.skipped.length ? `\n(Too big to read: ${c.skipped.slice(0, 5).join(', ')}${c.skipped.length > 5 ? ` and ${c.skipped.length - 5} more` : ''}.)` : ''}`;

export interface Found { file: CodeFile; block: CodeBlock }

/** Every definition of a name. "Engine.start" means the start that is in Engine. */
export function definitionsOf(code: CodeFiles, name: string): Found[] {
  const dot = name.lastIndexOf('.');
  const parent = dot > 0 ? name.slice(0, dot).split('.').pop() : undefined, own = dot > 0 ? name.slice(dot + 1) : name;
  const hits: Found[] = [];
  for (const file of code.files) {
    if (!file.text.includes(own)) continue;
    for (const block of blocksOf(file.text, file.family)) if (block.name === own && block.kind !== 'impl' && (!parent || block.parent === parent)) hits.push({ file, block });
  }
  return hits;
}

export const placeOf = (f: Found): string => `${f.file.rel}:${f.block.line} ${f.block.kind} ${f.block.parent ? `${f.block.parent}.` : ''}${f.block.name}`;

export function findSymbol(code: CodeFiles, name: string, max = 40): string {
  const exact = definitionsOf(code, name).map(h => `${placeOf(h)}  ${lineText(h.file.text, h.block.line)}`);
  const close: string[] = [];
  if (!exact.length) {
    const low = name.split('.').pop()!.toLowerCase();
    for (const f of code.files) {
      if (!f.text.toLowerCase().includes(low)) continue;
      for (const s of symbolsIn(maskCode(f.text, f.family).text, f.family)) if (s.name.toLowerCase().includes(low)) close.push(`${f.rel}:${s.line} ${s.kind} ${s.name}  ${lineText(f.text, s.line)}`);
      if (close.length > max) break;
    }
  }
  const hits = exact.length ? exact : close;
  if (!hits.length) return `Nothing called "${name}" is defined here.${partNote(code)}`;
  return `${exact.length ? '' : `Nothing is called exactly "${name}"; these are close:\n`}${hits.slice(0, max).join('\n')}${hits.length > max ? `\n... and ${hits.length - max} more` : ''}${partNote(code)}`;
}

export function findReferences(code: CodeFiles, name: string, max = 80): string {
  const own = name.split('.').pop()!, re = wholeWord(own, '');
  const out: string[] = [];
  let n = 0;
  for (const f of code.files) {
    if (!f.text.includes(own)) continue;
    const lines = f.text.split('\n');
    maskCode(f.text, f.family).text.split('\n').forEach((l, i) => { if (re.test(l)) { n++; if (out.length < max) out.push(`${f.rel}:${i + 1} ${lines[i].trim().slice(0, 160)}`); } });
  }
  if (!n) return `"${own}" is not used in the code here.${partNote(code)}`;
  return `${n} line${n === 1 ? '' : 's'} with "${own}" (by name, so another thing with the same name counts too):\n${out.join('\n')}${n > out.length ? `\n... and ${n - out.length} more` : ''}${partNote(code)}`;
}

/** The files the rest leans on most: how many other files import them, and the names they define. */
export function codeMap(code: CodeFiles, max = 25): string {
  const { files } = code;
  if (!files.length) return `There is no code here.${partNote(code)}`;
  const bare = (p: string) => p.replace(/\.\w+$/, '');
  const base = new Map<string, string[]>();
  for (const f of files) { const k = bare(path.posix.basename(f.rel)); base.set(k, [...(base.get(k) ?? []), f.rel]); }
  const users = new Map<string, Set<string>>();
  for (const f of files) {
    for (const m of f.text.matchAll(/(?:from\s+|import\s*\(?\s*|require\(\s*|#include\s+)["'<]([^"'>\n]+)["'>]|^[ \t]*(?:from[ \t]+([\w.]+)[ \t]+import|import[ \t]+([\w.]+))/gm)) {
      const spec = m[1] ?? (m[2] ?? m[3]).replace(/\./g, '/');
      const near = bare(path.posix.normalize(path.posix.join(path.posix.dirname(f.rel), spec)));
      const cands = base.get(bare(path.posix.basename(spec))) ?? [];
      const hit = cands.find(c => bare(c) === near) ?? (cands.length === 1 && !spec.startsWith('node:') ? cands[0] : undefined);
      if (hit && hit !== f.rel) users.set(hit, (users.get(hit) ?? new Set()).add(f.rel));
    }
  }
  const top = files.map(f => ({ f, n: users.get(f.rel)?.size ?? 0 })).sort((a, b) => b.n - a.n || a.f.rel.localeCompare(b.f.rel)).slice(0, max);
  return `${files.length} code files. The ones the rest uses most:\n${top.map(({ f, n }) => {
    const names = symbolsIn(maskCode(f.text, f.family).text, f.family).filter(s => s.depth === 0).map(s => s.name);
    return `${f.rel} (used by ${n})${names.length ? `: ${[...new Set(names)].slice(0, 12).join(', ')}` : ''}`;
  }).join('\n')}${partNote(code)}`;
}

// ── the tool ──

/** Where a tool was told to look: a file or folder in the workspace, or all of it. */
export function lookIn(root: string, given: unknown): string {
  const p = typeof given === 'string' ? given.trim() : '';
  const abs = p ? resolvePath(root, p) : root;
  try { statSync(abs); } catch { throw new ToolError(`Nothing at ${targetOf(root, abs)}.`); }
  return abs;
}

/** The one definition that is meant. More than one, or none, is an answer that says what there is. */
export function oneDefinition(code: CodeFiles, name: string, line?: number): Found {
  const all = definitionsOf(code, name);
  const hits = line ? all.filter(h => h.block.line === line) : all;
  if (hits.length === 1) return hits[0];
  if (!hits.length) throw new ToolError(all.length ? `"${name}" is not defined on line ${line}. It is at:\n${all.slice(0, 20).map(placeOf).join('\n')}` : findSymbol(code, name));
  throw new ToolError(`"${name}" is defined in ${hits.length} places. Say which one with path, and line if it is twice in one file:\n${hits.slice(0, 20).map(placeOf).join('\n')}${hits.length > 20 ? `\n... and ${hits.length - 20} more` : ''}`);
}

const ACTIONS = ['outline', 'show', 'find', 'references', 'map'];
const MAX_SHOW = 400;

export const FIND_CODE: AgentTool = {
  name: 'find_code', permission: 'read',
  description: 'Find your way in code. action: outline (what one file defines; give path), show (the whole text of one function or class; give name), find (where a name is defined), references (where a name is used), map (the most used files, a good start in an unknown project). A method can be named like Engine.start.',
  parameters: { type: 'object', required: ['action'], properties: {
    action: { type: 'string', enum: ACTIONS }, name: { type: 'string', description: 'The function, class or variable' },
    path: { type: 'string', description: 'The file for outline; for the rest, a file or folder to look in' }, line: { type: 'integer', description: 'For show, when the name is defined twice in one file' },
  } },
  async run(a, ctx) {
    const action = String(a.action ?? ''), name = String(a.name ?? '').trim();
    if (!ACTIONS.includes(action)) return `[not done] action is ${ACTIONS.join(', ')}.`;
    if (action === 'outline') {
      if (!a.path) return '[not done] Give the path of the file.';
      const abs = resolvePath(ctx.root, a.path);
      return guarded(ctx, { tool: 'read', target: targetOf(ctx.root, abs) }, () => {
        const family = familyOf(abs);
        if (!family) throw new ToolError(`${path.extname(abs) || 'That kind of file'} is not a language this tool knows. Use read_file.`);
        if (!statSync(lookIn(ctx.root, a.path)).isFile()) throw new ToolError('That is a folder; use action map with it as the path.');
        if (statSync(abs).size > MAX_CODE_BYTES) throw new ToolError('That file is too big to outline.');
        const list = blocksOf(readFileSync(abs, 'utf8'), family);
        return list.length ? list.slice(0, 400).map(s => `${String(s.line).padStart(5)}-${String(s.end).padEnd(5)} ${'  '.repeat(s.depth)}${s.kind} ${s.name}`).join('\n') + (list.length > 400 ? `\n... and ${list.length - 400} more` : '') : 'It defines no functions, classes or types that were found.';
      });
    }
    if (action !== 'map' && !name) return '[not done] Give the name to look for.';
    const base = a.path ? resolvePath(ctx.root, a.path) : ctx.root;
    const target = targetOf(ctx.root, base);
    const look = (fn: () => string) => guarded(ctx, path.isAbsolute(target) ? { tool: 'read', target } : { tool: 'search', target: name || 'code map' }, fn);
    if (action === 'show') {
      let hit: Found | undefined;
      const where = await look(() => { hit = oneDefinition(readCode(ctx.root, lookIn(ctx.root, a.path)), name, Number(a.line) || undefined); return ''; });
      if (!hit) return where;
      const { file, block } = hit;
      return guarded(ctx, { tool: 'read', target: targetOf(ctx.root, file.abs) }, () => {
        const lines = file.text.split('\n').slice(block.line - 1, block.end);
        return `${placeOf({ file, block })}, lines ${block.line} to ${block.end}\n${lines.slice(0, MAX_SHOW).map((l, i) => `${String(block.line + i).padStart(6)}\t${l.slice(0, 2000)}`).join('\n')}${lines.length > MAX_SHOW ? `\n[${lines.length - MAX_SHOW} more lines; read_file from line ${block.line + MAX_SHOW}]` : ''}`;
      });
    }
    return look(() => {
      const code = readCode(ctx.root, lookIn(ctx.root, a.path));
      return action === 'map' ? codeMap(code) : action === 'find' ? findSymbol(code, name) : findReferences(code, name);
    });
  },
};
