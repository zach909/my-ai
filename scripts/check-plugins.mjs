#!/usr/bin/env node
/**
 * Everything is a plugin (AGENTS.md, the owner's rule of 2026-12-22). Fails when something in the repository is not:
 *   1. every file belongs to exactly one plugin in plugin_manager/catalogue.js, and the catalogue names no missing file;
 *   2. folders of app code are not claimed whole, so a new file there needs its own line;
 *   3. the web server answers no address itself: every one is a route plugin;
 *   4. every file in interface/route-plugins/ is in its index, and no two plugins have the same id;
 *   5. the AI's constructor and start-up only run the list of parts.
 * Usage: node scripts/check-plugins.mjs
 */
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Folders where a plugin must name its files one by one. */
const NAMED = ['interface/', 'interface/platform/', 'interface/workbench/', 'models && skills/', 'models && skills/core/', 'plugin_manager/', 'plugins/', 'src/'];

/** Every file git has or would add. A link counts even when what it points to is not installed yet (.bin/). */
export function repoFiles(root) {
  return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0').filter(f => f && lstatSync(path.join(root, f), { throwIfNoEntry: false }));
}

/** What is wrong with a list of files and a catalogue. */
export function checkFiles(files, catalogue) {
  const problems = [];
  const covers = (entry, file) => (entry.endsWith('*') ? file.startsWith(entry.slice(0, -1)) : entry === file);
  const ids = new Set();
  for (const p of catalogue) {
    if (ids.has(p.id)) problems.push(`two plugins are called "${p.id}" in plugin_manager/catalogue.js`);
    ids.add(p.id);
    if (!p.what) problems.push(`the plugin "${p.id}" does not say what it is for`);
    for (const e of p.files) {
      if (NAMED.includes(e.replace(/\*$/, '')) || e === '*') problems.push(`the plugin "${p.id}" claims all of ${e}: name its files`);
      if (!files.some(f => covers(e, f))) problems.push(`the plugin "${p.id}" lists ${e}, which does not exist`);
    }
  }
  for (const f of files) {
    const owners = catalogue.filter(p => p.files.some(e => covers(e, f)));
    if (owners.length === 0) problems.push(`${f} belongs to no plugin: add it to one in plugin_manager/catalogue.js, or make a new one`);
    if (owners.length > 1) problems.push(`${f} belongs to ${owners.length} plugins: ${owners.map(p => p.id).join(', ')}`);
  }
  return problems;
}

/** The text between a method's opening brace and the closing one at the same indent. */
function body(source, start) {
  const at = source.indexOf(start);
  if (at < 0) return null;
  const indent = /[ \t]*$/.exec(source.slice(0, at))[0];
  const end = source.indexOf(`\n${indent}}\n`, at);
  return source.slice(at, end < 0 ? undefined : end);
}

/** What is built in instead of being a plugin. `read` gives a file's text. */
export function checkWiring(read, routeFiles) {
  const problems = [];
  const server = read('interface/web-server.ts');
  for (const m of server.matchAll(/(?:pathname|url\.pathname)\s*(?:===|\.startsWith\()\s*(['"`][^'"`]+['"`])/g)) {
    problems.push(`interface/web-server.ts handles ${m[1]} itself: make it a plugin in interface/route-plugins/`);
  }
  const index = read('interface/route-plugins/index.ts');
  const seen = new Map();
  for (const f of routeFiles) {
    if (f === 'index.ts') continue;
    if (!index.includes(`'./${f.replace(/\.ts$/, '.js')}'`)) problems.push(`interface/route-plugins/${f} is not in index.ts, so it never runs`);
    for (const [, id] of read(`interface/route-plugins/${f}`).matchAll(/^ {2,4}id: '([^']+)'/gm)) {
      if (seen.has(id)) problems.push(`two route plugins are called "${id}": ${seen.get(id)} and ${f}`);
      seen.set(id, f);
    }
  }
  const system = read('src/index.ts');
  for (const [name, start, run] of [['constructor', 'constructor(config', 'systemParts("build")'], ['initialize()', 'async initialize()', 'systemParts("start")']]) {
    const text = body(system, start);
    if (text === null || !text.includes(run)) { problems.push(`src/index.ts: ${name} does not run ${run}`); continue; }
    if (/this\.\w+ = new /.test(text)) problems.push(`src/index.ts: ${name} makes a part itself: make it a plugin in src/system-parts.ts`);
  }
  return problems;
}

export async function checkPlugins(root = HERE) {
  const { CATALOGUE } = await import(pathToFileURL(path.join(root, 'plugin_manager/catalogue.js')).href);
  const files = repoFiles(root);
  const read = f => readFileSync(path.join(root, f), 'utf8');
  return { plugins: CATALOGUE.length, files: files.length, problems: [...checkFiles(files, CATALOGUE), ...checkWiring(read, readdirSync(path.join(root, 'interface/route-plugins')))] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = await checkPlugins();
  if (r.problems.length) {
    console.error(`Not everything is a plugin (AGENTS.md, "EVERYTHING IS A PLUGIN"):\n${r.problems.map(p => `  - ${p}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`Everything is a plugin: ${r.files} files in ${r.plugins} plugins.`);
}
