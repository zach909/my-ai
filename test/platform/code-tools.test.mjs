/**
 * The code tools (interface/workbench/code-tools.ts, code-lookup.ts): find, show, replace, rename, check and test code, on
 * real files, real git-free folders and real test runs. The model is scripted, so these check the tools, not a model.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { dist, ensureBuilt, tempDir, removeDir, ROOT } from './helpers.mjs';

const data = tempDir('code-data-');
process.env.CORONA_DATA_DIR = data;
process.env.NEUROCLAW_MANAGED_FILE = path.join(data, 'no-managed.json');
process.env.CORONA_SAFETY_FILE = path.join(data, 'tool-safety.json');
process.env.NEUROCLAW_ONLY_BUN_LOOP = 'off'; process.env.NEUROCLAW_COMMAND_IO = 'off';
for (const k of ['NEUROCLAW_CODE_TOOLS', 'NEUROCLAW_HARNESS_MAX', 'NEUROCLAW_AGENT_TOOLS']) delete process.env[k];
ensureBuilt();
const W = (n) => import(dist(`interface/workbench/${n}.js`));
const C = await W('code-tools'), K = await W('code-lookup'), X = await W('agent-executor'), H = await W('harness-max'), L = await W('tool-loop'), D = await W('diagnostics');
const { Workbench } = await W('workbench');

/** A project in a workbench that says yes (or `answer`) to every ask, and remembers what was asked. */
function project(files, answer = () => true) {
  const root = tempDir('code-proj-'), dd = tempDir('code-d-'), asked = [];
  for (const [f, text] of Object.entries(files)) { mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); writeFileSync(path.join(root, f), text); }
  const wb = new Workbench({ root, dataDir: dd, approve: async (req, why) => { asked.push({ tool: req.tool, target: req.target, also: req.also, why }); return answer(req); } });
  const ctx = X.contextFor({ agent: { name: 'build' }, runTool: (r, fn) => wb.runTool({ ...r, agent: r.agent ?? 'build' }, fn), subagents: async () => [] }, wb, root);
  const read = (f) => readFileSync(path.join(root, f), 'utf8');
  return { root, wb, ctx, asked, read, end: () => { removeDir(root); removeDir(dd); } };
}
const lines = (s, name) => { const b = K.blocksOf(s, 'js').filter((x) => x.name === name); return b.map((x) => [x.line, x.end]); };

test('off by default; one switch turns them on, and so does the everything switch', async () => {
  assert.deepEqual(C.codeTools({}), []);
  assert.equal(C.codeTools({ NEUROCLAW_CODE_TOOLS: 'on' }).length, 6);
  assert.equal(C.codeTools({ NEUROCLAW_HARNESS_MAX: 'on' }).length, 6);
  assert.equal(C.codeTools({ NEUROCLAW_HARNESS_MAX: 'on', NEUROCLAW_CODE_TOOLS: 'off' }).length, 0);
  assert.ok(H.harnessSwitches({}).some((s) => s.name === 'NEUROCLAW_CODE_TOOLS' && s.on === false));
  const names = async () => (await X.toolsFor({ name: 'build', tools: null }, null)).map((t) => t.name);
  assert.ok(!(await names()).includes('replace_code'));
  process.env.NEUROCLAW_CODE_TOOLS = 'on';
  try {
    for (const n of ['find_code', 'replace_code', 'rename_code', 'check_code', 'run_tests', 'project_scripts']) assert.ok((await names()).includes(n), n);
    // A read-only agent may look and check, never change or run.
    const plan = (await X.toolsFor({ name: 'plan', tools: ['read', 'search', 'fetch'] }, null)).map((t) => t.name);
    assert.ok(plan.includes('find_code') && plan.includes('check_code'));
    for (const n of ['replace_code', 'rename_code', 'run_tests']) assert.ok(!plan.includes(n), n);
  } finally { delete process.env.NEUROCLAW_CODE_TOOLS; }
});

test('strings, comments and regular expressions never count as code, and the text keeps its shape', () => {
  const src = 'const a = "}{ foo"; // foo }\nconst b = /[/}"]foo/g; /* foo\n { */ const c = `x ${foo({ a: `}` })} foo`;\nconst d = a / foo / 2;\n';
  const m = K.maskCode(src, 'js').text;
  assert.equal(m.length, src.length); assert.equal(m.split('\n').length, src.split('\n').length);
  assert.equal([...m.matchAll(/foo/g)].length, 2, 'the one in ${} and the one that is divided by');
  assert.ok(K.balanced(m));
  const py = 'x = """\ndef ghost(): {\n"""  # foo\ny = f"{foo} {{foo}} foo"\n';
  const p = K.maskCode(py, 'py').text;
  assert.equal([...p.matchAll(/foo/g)].length, 1); assert.doesNotMatch(p, /ghost/);
  assert.equal([...K.maskCode("fn f<'a>(x: &'a str) { let c = '}'; }", 'rs').text.matchAll(/\}/g)].length, 1);
});

test('where a function ends: return types with braces, no semicolons, methods over several lines, overloads', () => {
  const s = [
    'export function shape(a: string): { x: number } {', '  return { x: 1 };', '}',
    'export const add = (a: number) =>', '  a + 1', 'const next = 2',
    'type Pair = { a: 1 }', '  | { b: 2 }', 'const wide: Map<string, number> = new Map()', 'const last = 1;',
    'class Engine {', '  start(', '    x: number,', '  ): void {', '    if (x) { go("}"); }', '  }', '  stop() { return `}${1}`; }', '}',
  ].join('\n');
  assert.deepEqual(lines(s, 'shape'), [[1, 3]]); assert.deepEqual(lines(s, 'add'), [[4, 5]]); assert.deepEqual(lines(s, 'next'), [[6, 6]]);
  assert.deepEqual(lines(s, 'Pair'), [[7, 8]]); assert.deepEqual(lines(s, 'wide'), [[9, 9]]); assert.deepEqual(lines(s, 'Engine'), [[11, 18]]);
  assert.deepEqual(lines(s, 'start'), [[12, 16]]); assert.deepEqual(lines(s, 'stop'), [[17, 17]]);
  assert.equal(K.blocksOf(s, 'js').find((b) => b.name === 'stop').parent, 'Engine');
  // Found by comparing with the TypeScript compiler over this whole repository: each of these was cut short once.
  const t = ['const PAGE = `<b>', '}', '${go({})} more', '`;', 'function half(a: number[], b: number) {', '  return a[0]! / b + (a[1]! / b);', '}', 'function long(): Promise<', '  | { ok: true }', '  | { ok: false }', '> {', '  return x;', '}'].join('\n');
  assert.deepEqual(['PAGE', 'half', 'long'].map((n) => lines(t, n)[0]), [[1, 4], [5, 7], [8, 13]]);
  const py = 'class Box:\n    def open(\n        self,\n    ):\n        """Text\nat the edge\n"""\n        return 1\n\n    def shut(self):\n        pass\n\n# after\nX_Y = 1\n';
  const b = Object.fromEntries(K.blocksOf(py, 'py').map((x) => [x.name, [x.line, x.end]]));
  assert.deepEqual(b, { Box: [1, 11], open: [2, 8], shut: [10, 11], X_Y: [14, 14] });
  const go = K.blocksOf('type T struct {\n\tA int\n}\n\nfunc (t *T) Run() error {\n\treturn nil\n}\n', 'go').map((x) => [x.name, x.line, x.end]);
  assert.deepEqual(go, [['T', 1, 3], ['Run', 5, 7]]);
});

const SHOP = {
  'src/core.ts': '/* function ghost() {} */\nexport class Engine {\n  start(x: number): void {\n    if (x) { go("a"); }\n  }\n}\n// go is used here\nexport const go = async (a: string) => a;\n',
  'src/a.ts': "import { Engine } from './core.js';\nnew Engine().start(1);\n",
  'src/b.ts': "import { Engine, go } from './core.js';\ngo('go');\nexport const e = Engine;\n",
  'tool.py': 'class Box:\n    def open(self):\n        pass\n',
};

test('find_code: outline, show, find, references and map', async () => {
  const p = project(SHOP), run = (a) => K.FIND_CODE.run(a, p.ctx);
  const out = await run({ action: 'outline', path: 'src/core.ts' });
  assert.match(out, /2-6 +class Engine/); assert.match(out, /3-5 +method start/); assert.match(out, /8-8 +function go/); assert.doesNotMatch(out, /ghost| if/);
  assert.match(await run({ action: 'show', name: 'Engine.start' }), /^src\/core\.ts:3 method Engine\.start, lines 3 to 5\n +3\t {2}start\(x: number\): void \{\n[^]*\n +5\t {2}\}$/);
  assert.match(await run({ action: 'find', name: 'Engine' }), /^src\/core\.ts:2 class Engine/);
  assert.match(await run({ action: 'find', name: 'engin' }), /these are close/); assert.match(await run({ action: 'find', name: 'nothing' }), /Nothing called/);
  const refs = await run({ action: 'references', name: 'go' });
  assert.match(refs, /^4 lines/); assert.doesNotMatch(refs, /is used here/);
  assert.match((await run({ action: 'map' })).split('\n')[1], /src\/core\.ts \(used by 2\): Engine, go/);
  assert.match(await run({ action: 'outline', path: 'nope.ts' }), /\[not done\] Nothing at nope\.ts/); assert.match(await run({ action: 'dance' }), /\[not done\]/);
  assert.equal(p.asked.length, 0, 'looking asks nothing inside the workspace');
  await run({ action: 'outline', path: path.join(ROOT, 'scripts', 'app.mjs') });
  assert.equal(p.asked.length, 1, 'outside it asks');
  p.end();
});

test('a deny rule on a file holds for show too', async () => {
  const p = project({ ...SHOP, '.neuroclaw/settings.json': JSON.stringify({ permissions: { deny: ['read(src/core.ts)'] } }) });
  const out = await K.FIND_CODE.run({ action: 'show', name: 'Engine' }, p.ctx);
  assert.match(out, /^\[not done\]/); assert.doesNotMatch(out, /start/); p.end();
});

test('replace_code: by name, at the right indentation, keeps export, and refuses code that cannot be right', async () => {
  const p = project({ ...SHOP, 'twice.ts': 'function go() {}\n' }), run = (a) => C.REPLACE_CODE.run(a, p.ctx);
  assert.match(await run({ name: 'Engine.start', code: 'start(x: number): void {\n  // new\n  if (x > 1) go("b");\n}' }), /Replaced Engine\.start \(it was lines 3 to 5\) in src\/core\.ts; it is now lines 3 to 6/);
  assert.match(p.read('src/core.ts'), /export class Engine \{\n  start\(x: number\): void \{\n    \/\/ new\n    if \(x > 1\) go\("b"\);\n  \}\n\}\n/);
  assert.match(await run({ name: 'go', code: 'function go() {}' }), /defined in 2 places[^]*src\/core\.ts:9 function go[^]*twice\.ts:1/);
  assert.match(await run({ name: 'go', path: 'src', code: 'const go = async (a: string) => a + "!";' }), /"export" was kept/);
  assert.match(p.read('src/core.ts'), /\/\/ go is used here\nexport const go = async \(a: string\) => a \+ "!";\n$/);
  const before = p.read('src/core.ts'), n = p.asked.length;
  assert.match(await run({ name: 'Engine', code: 'class Engine { start() {' }), /\[not done\][^]*bracket/);
  assert.match(await run({ name: 'Engine', code: 'class Motor {}' }), /\[not done\][^]*does not define "Engine"/);
  assert.equal(p.read('src/core.ts'), before); assert.equal(p.asked.length, n, 'nobody is asked about something that cannot work');
  await run({ name: 'Box.open', path: 'tool.py', where: 'after', code: 'def shut(self):\n    return None' });
  assert.equal(p.read('tool.py'), 'class Box:\n    def open(self):\n        pass\n\n    def shut(self):\n        return None\n');
  assert.ok(p.asked.every((a) => a.tool === 'edit')); p.end();
  const no = project(SHOP, () => false);
  assert.match(await C.REPLACE_CODE.run({ name: 'Engine', code: 'class Engine {}' }, no.ctx), /^\[not done\]/); assert.equal(no.read('src/core.ts'), SHOP['src/core.ts']); no.end();
});

test('replace_code: the file changed while somebody was asked, so nothing is written', async () => {
  const p = project(SHOP, () => { writeFileSync(path.join(p.root, 'src/core.ts'), 'export const mine = 1;\n'); return true; });
  assert.match(await C.REPLACE_CODE.run({ name: 'Engine', code: 'class Engine {}' }, p.ctx), /\[not done\][^]*changed while/);
  assert.equal(p.read('src/core.ts'), 'export const mine = 1;\n'); p.end();
});

test('rename_code: every use in every file, one question, one undo, and it says what it left', async () => {
  const files = {
    'lib.js': "export function open(a) { return a; }\nexport const box = { open, other: 1 };\n",
    'use.js': "import { open } from './lib.js';\nimport fs from 'node:fs';\n// open it\nfs.open('x', () => {});\nconst o = { open: 2 };\nconst s = `${open(1)} open`;\nfor (const x of [1]) open(x ? open : 0);\nexport { open };\nconsole.log(o.open, s);\n",
    'tool.py': 'def open():\n    pass\n',
  };
  const p = project(files), run = (a) => C.RENAME_CODE.run(a, p.ctx);
  const seen = await run({ name: 'open', path: 'lib.js', new_name: 'unlock', preview: true });
  assert.match(seen, /Would rename open to unlock in 7 place/); assert.equal(p.asked.length, 0); assert.equal(p.read('lib.js'), files['lib.js']);
  p.wb.checkpoints.begin('rename');
  mkdirSync(path.join(p.root, 'py')); writeFileSync(path.join(p.root, 'py/t.py'), files['tool.py']);
  assert.match(await run({ name: 'open', new_name: 'unlock' }), /defined in 3 places/);
  for (const f of ['tool.py', 'py/t.py']) writeFileSync(path.join(p.root, f), 'x = 1\n');
  const out = await run({ name: 'open', new_name: 'unlock' });
  assert.match(out, /Renamed open to unlock in 7 place\(s\) in 2 file\(s\)/);
  assert.equal(p.read('lib.js'), 'export function unlock(a) { return a; }\nexport const box = { open: unlock, other: 1 };\n');
  assert.equal(p.read('use.js'), "import { unlock } from './lib.js';\nimport fs from 'node:fs';\n// open it\nfs.open('x', () => {});\nconst o = { open: 2 };\nconst s = `${unlock(1)} open`;\nfor (const x of [1]) unlock(x ? unlock : 0);\nexport { unlock };\nconsole.log(o.open, s);\n");
  assert.match(out, /use\.js:3 {2}in a comment or a string/); assert.match(out, /use\.js:4 {2}after a dot/); assert.match(out, /use\.js:5 {2}the name of a property/);
  assert.equal(p.asked.length, 1); assert.match(p.asked[0].why, /It changes 2 files: lib\.js, use\.js/);
  p.wb.checkpoints.end(); p.wb.checkpoints.undo();
  assert.equal(p.read('lib.js'), files['lib.js']); assert.equal(p.read('use.js'), files['use.js']);
  p.end();
});

test('rename_code follows imports: other things with the name stay, and every way to bring it in is changed', async () => {
  const files = {
    'lib.js': 'export const go = () => 1;\n', 'other.js': 'export const go = () => 2;\n', 'index.js': "export { go } from './lib.js';\n",
    'uses-other.js': "import { go } from './other.js';\ngo();\n", 'local.js': 'export function f() { let go = 3; return go; }\n',
    'space.js': "import * as lib from './lib.js';\nimport * as other from './other.js';\nlib.go(); other.go();\n",
    'lazy.js': "const { go } = await import('./lib.js');\ngo(); (await import('./lib.js')).go();\nexport {};\n", 'renamed.js': "import { go as run } from './index.js';\nrun();\n", 'types.ts': "export type T = typeof import('./lib.js').go;\n",
  };
  const p = project(files);
  const out = await C.RENAME_CODE.run({ name: 'go', path: 'lib.js', new_name: 'leave' }, p.ctx);
  assert.match(out, /^Renamed go to leave/);
  for (const f of ['other.js', 'uses-other.js', 'local.js']) assert.equal(p.read(f), files[f], f);
  assert.equal(p.read('index.js'), "export { leave } from './lib.js';\n"); assert.match(p.read('space.js'), /lib\.leave\(\); other\.go\(\);/);
  assert.equal(p.read('lazy.js'), "const { leave } = await import('./lib.js');\nleave(); (await import('./lib.js')).leave();\nexport {};\n");
  assert.equal(p.read('renamed.js'), "import { leave as run } from './index.js';\nrun();\n"); assert.match(p.read('types.ts'), /\.leave;/);
  assert.match(out, /other\.js:1 {2}this file has a go of its own/); assert.match(out, /local\.js:1 {2}this file does not import it/);
  p.end();
});

test('rename_code: refuses a name in use, a word of the language, a method it cannot tell apart, and one denied file stops all', async () => {
  const p = project(SHOP), run = (a) => C.RENAME_CODE.run(a, p.ctx);
  assert.match(await run({ name: 'go', new_name: 'Engine' }), /already the name of something else/); assert.match(await run({ name: 'go', new_name: 'a' }), /already used in/);
  assert.match(await run({ name: 'go', new_name: 'class' }), /cannot be used/); assert.match(await run({ name: 'go', new_name: 'x; rm' }), /cannot be used/);
  assert.match(await run({ name: 'Engine.start', new_name: 'begin' }), /is a method[^]*members: true/);
  assert.equal(p.asked.length, 0);
  assert.match(await run({ name: 'Engine.start', new_name: 'begin', members: true }), /in 2 place\(s\) in 2 file/);
  assert.match(p.read('src/a.ts'), /new Engine\(\)\.begin\(1\)/); assert.match(p.read('src/core.ts'), /^  begin\(x: number\)/m); p.end();
  const d = project({ ...SHOP, '.neuroclaw/settings.json': JSON.stringify({ permissions: { deny: ['edit(src/b.ts)'] } }) });
  assert.match(await C.RENAME_CODE.run({ name: 'Engine', new_name: 'Motor' }, d.ctx), /^\[not done\]/);
  for (const f of ['src/core.ts', 'src/a.ts', 'src/b.ts']) assert.equal(d.read(f), SHOP[f], f); assert.equal(d.asked.length, 0); d.end();
});

test('check_code finds mistakes and never runs the code', async () => {
  const mark = path.join(tempDir('code-mark-'), 'ran');
  const files = { 'runs.js': `require('node:fs').writeFileSync(${JSON.stringify(mark)}, 'x');\n`, 'bad.js': 'const a = 1;\nfunction ( {\n', 'bad.py': 'def f(:\n  pass\n', 'bad.json': '{"a": }', 'tsconfig.json': '{ // fine\n}', 'ok.py': 'x = 1\n' };
  const p = project(files);
  const out = await C.CHECK_CODE.run({}, p.ctx);
  assert.match(out, /bad\.js:2:/); assert.match(out, /bad\.py:1:/); assert.match(out, /bad\.json/); assert.doesNotMatch(out, /tsconfig|runs\.js|ok\.py/);
  assert.equal(existsSync(mark), false); assert.equal(p.asked.length, 0);
  assert.match(await C.CHECK_CODE.run({ path: 'ok.py' }, p.ctx), /1 file\(s\) read, no mistakes/);
  p.end();
});

test('check_code asks before the type check, and runs it once for the whole project', { skip: !existsSync(path.join(ROOT, 'node_modules/typescript')) && 'TypeScript is not installed' }, async () => {
  const p = project({ 'tsconfig.json': '{"compilerOptions":{"strict":true,"noEmit":true,"types":[]},"include":["src"]}', 'src/a.ts': 'export const n: number = "x";\n', 'src/b.ts': 'export const ok = 1;\n' });
  symlinkSync(path.join(ROOT, 'node_modules'), path.join(p.root, 'node_modules'));
  assert.match(await C.CHECK_CODE.run({}, p.ctx), /Type mistakes \(1\):\nsrc\/a\.ts:1:14 error \[tsc\] TS2322/);
  assert.deepEqual(p.asked.map((a) => [a.tool, a.target]), [['bash', 'tsc --noEmit -p tsconfig.json']]);
  assert.match(await C.CHECK_CODE.run({ path: 'src/b.ts' }, p.ctx), /Types: no mistakes\.\n1 more in other files/);
  assert.equal((await D.builtinDiagnostics(p.root, 'src/a.ts')).length, 1); p.end();
});

test('run_tests runs the real thing and says what failed', async () => {
  const p = project({
    'package.json': '{"scripts":{"test":"node --test"}}',
    'good.test.mjs': "import { test } from 'node:test';\ntest('adds', () => {});\ntest('takes away', () => {});\n",
    'bad.test.mjs': "import { test } from 'node:test';\nimport assert from 'node:assert';\ntest('it breaks', () => { assert.equal(1, 2); });\n", 'notes.md': 'hello',
    'py/test_x.py': 'import unittest\nclass T(unittest.TestCase):\n    def test_ok(self):\n        pass\n    def test_no(self):\n        self.fail("no")\n',
  });
  const run = (a) => C.RUN_TESTS.run(a, p.ctx);
  assert.match(await run({ path: 'good.test.mjs' }), /^All tests passed: 2 passed, in [\d.]+ s\.\n\$ node --test good\.test\.mjs$/);
  const bad = await run({ path: 'bad.test.mjs' });
  assert.match(bad, /^Tests failed: 0 passed, 1 failed[^]*\nFailed:\n- it breaks/);
  assert.match(await run({}), /^Tests failed: 2 passed, 1 failed/);
  assert.match(await run({ path: 'good.test.mjs', name: 'adds' }), /--test-name-pattern=adds good/);
  assert.match(await run({ path: 'py/test_x.py' }), /^Tests failed: 1 passed, 1 failed[^]*- test_no/);
  assert.ok(p.asked.every((a) => a.tool === 'bash')); assert.equal(p.asked[0].target, 'node --test good.test.mjs');
  const n = p.asked.length;
  assert.match(await run({ path: 'notes.md' }), /does not look like a test file/); assert.match(await run({ path: 'nope' }), /\[not done\]/); assert.match(await run({ path: '../..' }), /\[not done\]/);
  assert.equal(p.asked.length, n); p.end();
  const no = project({ 'package.json': '{"scripts":{"test":"touch ran"}}' }, () => false);
  assert.match(await C.RUN_TESTS.run({}, no.ctx), /^\[not done\]/); assert.equal(existsSync(path.join(no.root, 'ran')), false); no.end();
});

test('run_tests: names cannot smuggle in a command, a hang is stopped, and silence is not a pass', async () => {
  const p = project({ 'package.json': '{"scripts":{"test":"true"}}', 'x.test.mjs': "import { test } from 'node:test';\ntest('a', () => {});\n", 'slow.test.mjs': "import { test } from 'node:test';\ntest('a', () => new Promise(() => setInterval(() => {}, 1000)));\n" });
  await C.RUN_TESTS.run({ path: 'x.test.mjs', name: "'; touch pwned; '" }, p.ctx);
  assert.equal(existsSync(path.join(p.root, 'pwned')), false);
  assert.match(await C.RUN_TESTS.run({}, p.ctx), /did not say how many tests ran/);
  assert.match(await C.RUN_TESTS.run({ path: 'slow.test.mjs', timeout_ms: 1500 }, p.ctx), /were stopped after/); p.end();
});

test('project_scripts does what npm did, with Node: lists, runs, and never npm itself', async () => {
  const p = project({
    'package.json': JSON.stringify({ scripts: { hello: 'node hi.js', old: 'npm ci && node hi.js', bad: 'node -e "process.exit(3)"' }, dependencies: { left: '^2.0.0', gone: '1' } }),
    'hi.js': 'console.log("hi", process.argv.slice(2).join("|"));\n', 'node_modules/left/package.json': '{"version":"2.1.0"}',
  });
  const run = (a) => C.PROJECT_SCRIPTS.run(a, p.ctx);
  assert.match(await run({}), /hello: node hi\.js[^]*left \^2\.0\.0: 2\.1\.0 is here[^]*gone 1: not here/);
  assert.equal(p.asked.filter((x) => x.tool === 'bash').length, 0, 'looking runs nothing');
  assert.match(await run({ name: 'hello', args: ['a b', "'; touch pwned; '"] }), /^Done in[^]*hi a b\|'; touch pwned; '$/);
  assert.equal(existsSync(path.join(p.root, 'pwned')), false);
  assert.match(p.asked.at(-1).target, /^node hi\.js 'a b' /, 'the question is about what the script does');
  assert.match(await run({ name: 'bad' }), /^Failed \(exit code 3\)/);
  const n = p.asked.length;
  assert.match(await run({ name: 'old' }), /\[not done\] npm is not used here/);
  assert.match(await run({ name: 'constructor' }), /There is no script called constructor/);
  assert.equal(p.asked.length, n); p.end();
});

test('test output of the other runners is read right', () => {
  const r = (s) => { const t = C.readTestOutput(s); return [t.passed, t.failed, t.names]; };
  assert.deepEqual(r('(pass) a [1ms]\n(fail) box > opens [0.20ms]\n\n 1 pass\n 1 fail\n'), [1, 1, ['box > opens']]);
  assert.deepEqual(r(' FAIL  a.test.ts > opens\n\n Test Files  1 failed (1)\n      Tests  1 failed | 3 passed (4)\n'), [3, 1, ['a.test.ts > opens']]);
  assert.deepEqual(r('FAILED t.py::test_a - assert 1\n========= 1 failed, 2 passed in 0.03s =========\n'), [2, 1, ['t.py::test_a']]);
  assert.deepEqual(r('3 passed in 0.01s\n'), [3, null, []]);
  assert.deepEqual(r('test a::b ... FAILED\ntest result: FAILED. 4 passed; 1 failed; 0 ignored\n'), [4, 1, ['a::b']]);
  assert.deepEqual(r('--- FAIL: TestX (0.00s)\nFAIL\n'), [null, null, ['TestX']]);
});

test('in the tool loop: a small model that borrows other names still finds, replaces and tests', async () => {
  const p = project({ 'package.json': '{}', 'sum.mjs': 'export function sum(a, b) {\n  return a - b;\n}\n', 'sum.test.mjs': "import { test } from 'node:test';\nimport assert from 'node:assert';\nimport { sum } from './sum.mjs';\ntest('sums', () => assert.equal(sum(1, 2), 3));\n" });
  const call = (name, args) => `<tool_call>\n${JSON.stringify({ name, arguments: args })}\n</tool_call>`;
  const replies = [call('run_test', { file: 'sum.test.mjs' }), call('find_code', { action: 'show', symbol: 'sum' }), call('replace_function', { symbol: 'sum', new_code: 'export function sum(a, b) {\n  return a + b;\n}' }), call('run_tests', { path: 'sum.test.mjs' }), 'Fixed: it took away instead of adding.'];
  const seen = [];
  const r = await L.runToolLoop({ model: async (t) => { seen.push(t.at(-1).content); return replies.shift(); }, system: '', prompt: 'fix sum', tools: C.CODE_TOOLS, ctx: p.ctx });
  assert.match(r.text, /Fixed/); assert.match(seen[1], /Tests failed: 0 passed, 1 failed/); assert.match(seen[2], /return a - b/); assert.match(seen[4], /All tests passed: 1 passed/);
  assert.match(p.read('sum.mjs'), /a \+ b/); p.end();
});
