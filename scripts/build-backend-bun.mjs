/**
 * Compiles the backend into dist/ with Bun's own TypeScript support: no node_modules, no npm, nothing downloaded.
 * scripts/build-backend.mjs runs this (`bun scripts/build-backend-bun.mjs`) when the TypeScript package is not
 * installed. It compiles the same files as `tsc -p tsconfig.backend.json` and writes them to the same places, but does
 * not check types (`bun run lint:types` does, and needs `bun install`).
 */
import { mkdirSync, readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const config = JSON.parse(readFileSync(path.join(ROOT, 'tsconfig.backend.json'), 'utf8'));
const OUT = path.join(ROOT, config.compilerOptions.outDir);

// tsc's rule for this target (ES2020): a field that is only declared (`x: T;`) emits nothing. Bun's default sets it to
// undefined after super() returns, which wipes what a base constructor put there.
// Imports used only as types are dropped, as tsc does; the file they name may not export them at run time.
const transpiler = new Bun.Transpiler({ loader: 'ts', target: 'node', trimUnusedImports: true, tsconfig: { compilerOptions: { useDefineForClassFields: false } } });

if (/\bx;/.test(transpiler.transformSync('class A extends B { x: number }'))) {
  console.error(`This Bun (${Bun.version}) is too old to build NeuroClaw. Update it with \`bun upgrade\`, then run this again.`);
  process.exit(1);
}

const isSource = (rel) => rel.endsWith('.ts') && !rel.endsWith('.d.ts');
const excluded = (rel) => config.exclude.some((e) => !e.includes('*') && (rel === e || rel.startsWith(`${e}/`)));

function walk(rel, into) {
  if (excluded(rel) || !existsSync(path.join(ROOT, rel))) return;
  for (const e of readdirSync(path.join(ROOT, rel), { withFileTypes: true })) {
    const child = path.posix.join(rel, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'node_modules' && !e.name.startsWith('.')) walk(child, into);
    } else if (isSource(child) && !excluded(child)) into.push(child);
  }
}

const queue = [];
for (const pattern of config.include) {
  if (pattern.endsWith('/**/*.ts')) walk(pattern.slice(0, -'/**/*.ts'.length), queue);
  else if (pattern.includes('*')) throw new Error(`tsconfig.backend.json: this build does not know the include pattern "${pattern}"`);
  else if (existsSync(path.join(ROOT, pattern))) queue.push(pattern);
}

/** The .ts or .json file a relative import means, or null (a package, a built-in, or a plain .js module). */
function resolveImport(from, spec) {
  if (!spec.startsWith('.')) return null;
  const base = path.posix.join(path.posix.dirname(from), spec);
  return [base.replace(/\.js$/, '.ts'), `${base}.ts`, `${base}/index.ts`, base]
    .find((c) => (isSource(c) || c.endsWith('.json')) && existsSync(path.join(ROOT, c))) ?? null;
}

const seen = new Set(queue);
const failed = [];
let count = 0;
// The queue grows while it is read: like tsc, a file outside `include` is compiled when a compiled file imports it.
for (const rel of queue) {
  const text = readFileSync(path.join(ROOT, rel), 'utf8');
  // The transpiler does not take a #! line; keep it for the output.
  const shebang = rel.endsWith('.ts') ? (/^#!.*\n/.exec(text)?.[0] ?? '') : '';
  const source = text.slice(shebang.length);
  const dest = path.join(OUT, rel.replace(/\.ts$/, '.js'));
  let code = source;
  if (rel.endsWith('.ts')) {
    try {
      code = shebang + transpiler.transformSync(source);
      for (const { path: spec } of transpiler.scanImports(source)) {
        const target = resolveImport(rel, spec);
        if (target && !seen.has(target)) { seen.add(target); queue.push(target); }
      }
    } catch (e) {
      const errors = e.errors?.length ? e.errors : [e];
      for (const x of errors) failed.push(`${rel}${x.position ? `:${x.position.line}:${x.position.column}` : ''}: ${x.message}`);
      continue;
    }
  }
  mkdirSync(path.dirname(dest), { recursive: true });
  writeFileSync(dest, code);
  count++;
}

if (failed.length) {
  console.error(failed.join('\n'));
  process.exit(1);
}
console.log(`› compiled ${count} file(s) with Bun`);
