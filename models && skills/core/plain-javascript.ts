/**
 * Turns TypeScript or JSX into plain JavaScript without running any of it: for automations, the runtime engine and the
 * code check. The TypeScript compiler this repo builds with does it when it is here (a copy of the repo has it).
 * Otherwise (an installed app) Node's own converter does; from Node 26 on that one takes types out but cannot convert
 * enums or JSX, and says so.
 */

/** Asked for this way, not imported: the phone's copy of the engine has no such module, and there this is just absent. */
interface NodeModule { createRequire(from: string): (name: string) => unknown; stripTypeScriptTypes?(code: string, o?: { mode: string }): string }
const nodeModule = (process as { getBuiltinModule?(name: string): unknown }).getBuiltinModule?.("node:module") as NodeModule | undefined;

export type Loader = "ts" | "tsx" | "js" | "jsx";
/** A mistake in the code itself, with where it is when that is known. */
export class CodeMistake extends Error { constructor(message: string, readonly line?: number, readonly column?: number) { super(message); } }

/** The parts of the TypeScript compiler used here. */
interface Compiler {
  ScriptTarget: { ESNext: number }; ModuleKind: { ESNext: number }; JsxEmit: { ReactJSX: number };
  transpileModule(code: string, o: object): { outputText: string; diagnostics?: Array<{ category: number; messageText: string | { messageText: string }; start?: number; file?: { getLineAndCharacterOfPosition(at: number): { line: number; character: number } } }> };
  preProcessFile(code: string, imports: boolean, js: boolean): { importedFiles: Array<{ fileName: string }> };
}
let compiler: Compiler | null | undefined;
function typescript(): Compiler | null {
  if (compiler === undefined) { try { compiler = nodeModule!.createRequire(import.meta.url)("typescript") as Compiler; } catch { compiler = null; } }
  return compiler;
}

/** The same program as plain JavaScript modules. Throws a CodeMistake when it does not read as code. */
export function plainJavaScript(code: string, loader: Loader = "ts"): string {
  const ts = typescript();
  if (ts) {
    const r = ts.transpileModule(code, {
      fileName: `code.${loader}`, reportDiagnostics: true,
      compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX, allowJs: true, useDefineForClassFields: true },
    });
    const bad = r.diagnostics?.find((d) => d.category === 1);
    if (!bad) return r.outputText;
    const at = bad.file && bad.start !== undefined ? bad.file.getLineAndCharacterOfPosition(bad.start) : null;
    throw new CodeMistake(typeof bad.messageText === "string" ? bad.messageText : bad.messageText.messageText, at ? at.line + 1 : undefined, at ? at.character + 1 : undefined);
  }
  if (loader === "js") return code;
  if (loader !== "ts") throw new CodeMistake("JSX can only be read where the TypeScript compiler is installed (node scripts/setup.mjs in a copy of the repo).");
  const strip = nodeModule?.stripTypeScriptTypes;
  if (!strip) throw new CodeMistake("This Node is too old to read TypeScript by itself. Use Node 22.13 or newer.");
  try { return strip(code, { mode: "transform" }); } catch (e) {
    if ((e as { code?: string }).code !== "ERR_INVALID_ARG_VALUE") throw new CodeMistake(firstLine(e));
  }
  try { return strip(code); } catch (e) { throw new CodeMistake(firstLine(e)); }
}
const firstLine = (e: unknown): string => String((e as Error).message).split("\n").find((l) => l.trim())?.trim() ?? "it cannot be read";

/** The names a piece of plain JavaScript imports or requires. */
export function importedNames(js: string): string[] {
  const ts = typescript();
  const names = ts ? ts.preProcessFile(js, true, true).importedFiles.map((f) => f.fileName)
    : [...js.matchAll(/^\s*(?:import|export)\b[^'"`;]*?(?:from\s*)?(['"])([^'"\n]+)\1|\b(?:import|require)\s*\(\s*(['"])([^'"\n]+)\3\s*\)/gm)].map((m) => m[2] ?? m[4]);
  return [...new Set(names)];
}
