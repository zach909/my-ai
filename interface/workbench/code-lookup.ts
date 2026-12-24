/**
 * Finding one's way in code: the `code` tool.
 *
 *   outline      the functions, classes and types of one file, with their lines
 *   find         where a name is defined, anywhere in the project
 *   references   every place a name is used
 *   map          the files the rest of the project leans on most, and what each defines: where to start reading
 *   hover        what the language server says a name is
 *
 * With a language server set up for that kind of file (lsp.json, diagnostics.ts) find, references and hover ask it, which
 * is exact. Without one, definitions are found by the way each language writes them and uses by the whole word: good
 * enough to find the place, not a compiler. The answer says which of the two it was.
 */
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { guarded, resolvePath, targetOf, type AgentTool } from './agent-tools.js';
import type { DiagnosticsService } from './diagnostics.js';

export interface CodeSymbol { name: string; kind: string; line: number; depth: number }

const NAME = '([A-Za-z_$][\\w$]*)';
const r = (s: string): RegExp => new RegExp(s);
/** How each language writes a definition: what it is called, and the pattern whose first group is the name. */
const JS: Array<[string, RegExp]> = [
  ['class', r(`^\\s*(?:export\\s+)?(?:default\\s+)?(?:abstract\\s+)?class\\s+${NAME}`)],
  ['function', r(`^\\s*(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?function\\s*\\*?\\s*${NAME}`)],
  ['interface', r(`^\\s*(?:export\\s+)?(?:declare\\s+)?interface\\s+${NAME}`)],
  ['type', r(`^\\s*(?:export\\s+)?type\\s+${NAME}\\s*(?:<[^=]*>)?\\s*=`)],
  ['enum', r(`^\\s*(?:export\\s+)?(?:const\\s+)?enum\\s+${NAME}`)],
  ['function', r(`^(?:export\\s+)?(?:const|let|var)\\s+${NAME}\\s*(?::[^=]+)?=\\s*(?:async\\s*)?(?:<[^>]*>\\s*)?(?:\\([^]*?\\)|[\\w$]+)\\s*(?::[^=]+)?=>`)],
  ['const', r(`^(?:export\\s+)?(?:const|let|var)\\s+${NAME}\\b`)],
  ['method', r(`^\\s+(?:(?:public|private|protected|static|override|readonly|async|get|set)\\s+)*\\*?${NAME}\\s*(?:<[^>]*>)?\\([^;]*\\)\\s*(?::\\s*[^{;]+)?\\{`)],
];
const PY: Array<[string, RegExp]> = [['class', r(`^\\s*class\\s+${NAME}`)], ['function', r(`^\\s*(?:async\\s+)?def\\s+${NAME}`)], ['const', /^([A-Z][A-Z0-9_]{2,})\s*(?::[^=]+)?=/]];
const JVM: Array<[string, RegExp]> = [
  ['class', r(`^\\s*(?:[\\w@()]+\\s+)*(?:class|object|record)\\s+${NAME}`)], ['interface', r(`^\\s*(?:\\w+\\s+)*interface\\s+${NAME}`)], ['enum', r(`^\\s*(?:\\w+\\s+)*enum\\s+(?:class\\s+)?${NAME}`)],
  ['function', r(`^\\s*(?:\\w+\\s+)*fun\\s+(?:<[^>]*>\\s*)?(?:[\\w.<>?]+\\.)?${NAME}\\s*\\(`)],
  ['method', r(`^\\s+(?:(?:public|private|protected|static|final|synchronized|abstract)\\s+)+[\\w<>\\[\\],.? ]+\\s+${NAME}\\s*\\(`)],
];
const GO: Array<[string, RegExp]> = [['function', r(`^func\\s+(?:\\([^)]*\\)\\s*)?${NAME}`)], ['type', r(`^type\\s+${NAME}`)]];
const RS: Array<[string, RegExp]> = [['function', r(`^\\s*(?:pub(?:\\([^)]*\\))?\\s+)?(?:const\\s+|async\\s+|unsafe\\s+|extern\\s+"C"\\s+)*fn\\s+${NAME}`)], ['type', r(`^\\s*(?:pub(?:\\([^)]*\\))?\\s+)?(?:struct|enum|trait|type|union)\\s+${NAME}`)], ['macro', r(`^\\s*macro_rules!\\s+${NAME}`)]];
const C: Array<[string, RegExp]> = [['type', r(`^\\s*(?:typedef\\s+)?(?:class|struct|enum|union|namespace)\\s+${NAME}`)], ['macro', r(`^#define\\s+${NAME}`)], ['function', r(`^[A-Za-z_][\\w\\s*&:<>,]*?[\\s*&]${NAME}\\s*\\([^;]*$`)]];
const SH: Array<[string, RegExp]> = [['function', /^\s*(?:function\s+)?([A-Za-z_][\w-]*)\s*\(\)\s*\{?/]];
const LANGS: Record<string, Array<[string, RegExp]>> = {
  '.ts': JS, '.tsx': JS, '.js': JS, '.jsx': JS, '.mjs': JS, '.cjs': JS, '.py': PY, '.kt': JVM, '.java': JVM, '.go': GO, '.rs': RS,
  '.c': C, '.h': C, '.cc': C, '.cpp': C, '.hpp': C, '.sh': SH, '.bash': SH,
};
const NOT_NAMES = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'constructor', 'else', 'do', 'new', 'await', 'typeof', 'in', 'of']);

export function symbolsOf(text: string, ext: string): CodeSymbol[] {
  const rules = LANGS[ext.toLowerCase()];
  if (!rules) return [];
  const out: CodeSymbol[] = [];
  let comment = false;
  text.split('\n').forEach((line, i) => {
    if (line.length > 600) return;
    const t = line.trim();
    if (comment) { if (t.includes('*/')) comment = false; return; }
    if (t.startsWith('/*')) { comment = !t.includes('*/'); return; }
    if (t.startsWith('//') || (ext === '.py' && t.startsWith('#'))) return;
    for (const [kind, re] of rules) {
      const m = re.exec(line);
      if (m && !NOT_NAMES.has(m[1])) { out.push({ name: m[1], kind, line: i + 1, depth: Math.min(4, Math.floor((line.length - line.trimStart().length) / 2)) }); break; }
    }
  });
  return out;
}

const SKIP = new Set(['.git', 'node_modules', 'dist', 'build', 'out', '.cache', '__pycache__', '.venv', 'venv', 'target', '.next', 'vendor']);
const MAX_FILES = 6000, MAX_BYTES = 512 * 1024, MAX_MS = 15_000;

/** The project's code files with their text. Bounded in number, size and time; says when it stopped early. */
function readCode(root: string): { files: Array<{ rel: string; ext: string; text: string }>; cut: boolean } {
  const files: Array<{ rel: string; ext: string; text: string }> = [];
  const until = Date.now() + MAX_MS;
  let cut = false;
  const walk = (dir: string, depth: number): void => {
    if (depth > 30 || cut) return;
    let names: string[] = [];
    try { names = readdirSync(dir).sort(); } catch { return; }
    for (const n of names) {
      if (files.length >= MAX_FILES || Date.now() > until) { cut = true; return; }
      const abs = path.join(dir, n);
      let st; try { st = lstatSync(abs); } catch { continue; }
      if (st.isDirectory()) { if (!SKIP.has(n)) walk(abs, depth + 1); continue; }
      const ext = path.extname(n).toLowerCase();
      if (!st.isFile() || !LANGS[ext] || st.size > MAX_BYTES) continue;
      try { files.push({ rel: path.relative(root, abs).split(path.sep).join('/'), ext, text: readFileSync(abs, 'utf8') }); } catch { /* unreadable */ }
    }
  };
  walk(root, 0);
  return { files, cut };
}

const lineText = (text: string, line: number): string => (text.split('\n')[line - 1] ?? '').trim().slice(0, 160);
const CUT = '\n(The project is large; only part of it was read.)';

export function findSymbol(root: string, name: string, max = 40): string {
  const { files, cut } = readCode(root);
  const exact: string[] = [], close: string[] = [];
  for (const f of files) {
    if (!f.text.includes(name) && !f.text.toLowerCase().includes(name.toLowerCase())) continue;
    for (const s of symbolsOf(f.text, f.ext)) {
      const line = `${f.rel}:${s.line} ${s.kind} ${lineText(f.text, s.line)}`;
      if (s.name === name) exact.push(line); else if (s.name.toLowerCase().includes(name.toLowerCase())) close.push(line);
    }
  }
  const hits = exact.length ? exact : close;
  if (!hits.length) return `Nothing called "${name}" is defined here (looked by how each language writes definitions).${cut ? CUT : ''}`;
  return `${exact.length ? '' : `Nothing is called exactly "${name}"; these are close:\n`}${hits.slice(0, max).join('\n')}${hits.length > max ? `\n... and ${hits.length - max} more` : ''}${cut ? CUT : ''}`;
}

export function findReferences(root: string, name: string, max = 80): string {
  const { files, cut } = readCode(root);
  const re = new RegExp(`(?<![\\w$])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w$])`);
  const out: string[] = [];
  let n = 0;
  for (const f of files) {
    if (!f.text.includes(name)) continue;
    f.text.split('\n').forEach((l, i) => { if (re.test(l)) { n++; if (out.length < max) out.push(`${f.rel}:${i + 1} ${l.trim().slice(0, 160)}`); } });
  }
  return n ? `${n} place${n === 1 ? '' : 's'} (by the whole word):\n${out.join('\n')}${n > out.length ? `\n... and ${n - out.length} more` : ''}${cut ? CUT : ''}` : `"${name}" is not used in the code here.${cut ? CUT : ''}`;
}

/** The files the rest leans on most: how many other files import them, and the names they define. */
export function codeMap(root: string, max = 25): string {
  const { files, cut } = readCode(root);
  if (!files.length) return 'There is no code here.';
  const base = new Map<string, string[]>();
  for (const f of files) { const k = path.posix.basename(f.rel).replace(/\.\w+$/, ''); base.set(k, [...(base.get(k) ?? []), f.rel]); }
  const users = new Map<string, Set<string>>();
  for (const f of files) {
    for (const m of f.text.matchAll(/(?:from\s+|import\s*\(?\s*|require\(\s*|#include\s+)["'<]([^"'>]+)["'>]|^\s*(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/gm)) {
      const spec = m[1] ?? (m[2] ?? m[3]).replace(/\./g, '/');
      const near = path.posix.normalize(path.posix.join(path.posix.dirname(f.rel), spec)).replace(/\.\w+$/, '');
      const cands = base.get(path.posix.basename(spec).replace(/\.\w+$/, '')) ?? [];
      const hit = cands.find(c => c.replace(/\.\w+$/, '') === near) ?? (cands.length === 1 ? cands[0] : undefined);
      if (hit && hit !== f.rel) users.set(hit, (users.get(hit) ?? new Set()).add(f.rel));
    }
  }
  const top = files.map(f => ({ f, n: users.get(f.rel)?.size ?? 0 })).sort((a, b) => b.n - a.n || a.f.rel.localeCompare(b.f.rel)).slice(0, max);
  return `${files.length} code files. The ones the rest uses most:\n${top.map(({ f, n }) => {
    const names = symbolsOf(f.text, f.ext).filter(s => s.depth === 0).map(s => s.name);
    return `${f.rel} (used by ${n})${names.length ? `: ${[...new Set(names)].slice(0, 12).join(', ')}` : ''}`;
  }).join('\n')}${cut ? CUT : ''}`;
}

const places = (root: string, list: Array<{ file: string; line: number; column: number }>): string => list.slice(0, 80).map(p => {
  let t = ''; try { t = lineText(readFileSync(path.join(root, p.file), 'utf8'), p.line); } catch { /* gone */ }
  return `${p.file}:${p.line}:${p.column} ${t}`;
}).join('\n');

export function codeTool(lsp?: () => Pick<DiagnosticsService, 'lookup'> | null): AgentTool {
  return {
    name: 'code', permission: 'read',
    description: 'Find your way in code. action: outline (what one file defines), find (where a name is defined), references (where a name is used), map (the most used files, a good start in an unknown project), hover (what a name is). Give name for find and references; path for outline; path, line and name for an exact answer from a language server.',
    parameters: { type: 'object', required: ['action'], properties: { action: { type: 'string', enum: ['outline', 'find', 'references', 'map', 'hover'] }, name: { type: 'string', description: 'The function, class or variable' }, path: { type: 'string' }, line: { type: 'integer' } } },
    async run(a, ctx) {
      const action = String(a.action ?? ''), name = String(a.name ?? '').trim();
      if (action === 'map') return guarded(ctx, { tool: 'read', target: '.' }, () => codeMap(ctx.root));
      if (action === 'outline') {
        const abs = resolvePath(ctx.root, a.path);
        return guarded(ctx, { tool: 'read', target: targetOf(ctx.root, abs) }, () => {
          if (lstatSync(abs).size > 2 * MAX_BYTES) throw new Error('That file is too big to outline.');
          const list = symbolsOf(readFileSync(abs, 'utf8'), path.extname(abs));
          return list.length ? list.slice(0, 400).map(s => `${String(s.line).padStart(5)} ${'  '.repeat(s.depth)}${s.kind} ${s.name}`).join('\n') : 'Nothing was found that this file defines (or its language is not known here).';
        });
      }
      if (!name) return '[not done] Give the name to look for.';
      if (action !== 'find' && action !== 'references' && action !== 'hover') return `[not done] No action "${action}".`;
      if (a.path && Number(a.line) > 0) {
        const abs = resolvePath(ctx.root, a.path);
        const exact = await guarded(ctx, { tool: 'read', target: targetOf(ctx.root, abs) }, async () => {
          const line = Math.floor(Number(a.line));
          const col = (readFileSync(abs, 'utf8').split('\n')[line - 1] ?? '').indexOf(name);
          const got = col < 0 ? null : await lsp?.()?.lookup(action === 'find' ? 'definition' : action, targetOf(ctx.root, abs), line, col + 1);
          return got ? got.text || places(ctx.root, got.places) : '';
        });
        if (exact) return exact.startsWith('[not done]') ? exact : `From the language server:\n${exact}`;
      }
      if (action === 'hover') return '[not done] No language server answered for that place. Use find, then read the file.';
      return guarded(ctx, { tool: 'read', target: '.' }, () => (action === 'find' ? findSymbol(ctx.root, name) : findReferences(ctx.root, name)));
    },
  };
}
