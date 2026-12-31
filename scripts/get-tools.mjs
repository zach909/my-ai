#!/usr/bin/env node
/**
 * Gets this repo's build and test tools (typescript, @types/node, vitest) into node_modules with Node alone: no npm, no
 * Bun, nothing installed on the computer. tools.json beside this file names every package they consist of, one fixed
 * version each, with the SHA-512 its publisher's registry gives for it. A download with any other sum is refused, and
 * no package's own install script is ever run.
 *
 *   node scripts/get-tools.mjs            everything (the tests need vitest)
 *   node scripts/get-tools.mjs --build    only what compiling needs (typescript and Node's types)
 *   node scripts/get-tools.mjs --update   the newest versions package.json allows, written to tools.json (needs a person to look at it)
 *
 * What is already there in the right version is left alone. Node built-ins only.
 */
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LIST = path.join(HERE, 'tools.json');
const REGISTRY = 'https://registry.npmjs.org';
/** The machines tools.json carries vitest's compiled parts for: Node's platform-arch, and glibc on Linux. */
const MACHINES = ['linux-x64', 'linux-arm64', 'darwin-x64', 'darwin-arm64', 'win32-x64', 'win32-arm64'];
const MACHINE = `${process.platform}-${process.arch}`;
/** What compiling needs; the rest is for the tests. */
const BUILD = new Set(['typescript', '@types/node', 'undici-types']);

export const toolList = () => JSON.parse(readFileSync(LIST, 'utf8')).packages;
/** The entries of the list this run wants. `on` is only on packages made for some machines. */
export const wanted = (list, { build = false, machine = MACHINE } = {}) => list.filter((p) => (!build || BUILD.has(p.name)) && (!p.on || p.on.includes(machine)));

/** The files in a .tar.gz, by path inside its one top folder. Plain files only; a path that leaves the folder is refused. */
export function filesOf(tgz) {
  const tar = gunzipSync(tgz), files = [];
  const text = (at, n) => { const s = tar.toString('utf8', at, at + n), end = s.indexOf('\0'); return end < 0 ? s : s.slice(0, end); };
  let long = null;
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0;) {
    const size = parseInt(text(at + 124, 12).trim() || '0', 8), type = String.fromCharCode(tar[at + 156] || 48);
    if (!(size >= 0) || at + 512 + size > tar.length) throw new Error('the archive is cut off or damaged');
    const data = tar.subarray(at + 512, at + 512 + size);
    if (type === 'x') { // a long path: "<length> path=<path>\n"
      for (let i = 0; i < data.length;) {
        const space = data.indexOf(32, i), n = Number(data.toString('utf8', i, space));
        if (!(n > 0)) throw new Error('the archive is cut off or damaged');
        const line = data.toString('utf8', space + 1, i + n - 1);
        if (line.startsWith('path=')) long = line.slice(5);
        i += n;
      }
    } else if (type === 'L') long = text(at + 512, size);
    else {
      if (type === '0') {
        const prefix = tar.toString('latin1', at + 257, at + 262) === 'ustar' ? text(at + 345, 155) : '';
        const name = long ?? (prefix ? `${prefix}/${text(at, 100)}` : text(at, 100));
        const parts = name.split('/').slice(1);
        if (!parts.length || parts.some((p) => !p || p === '.' || p === '..' || /[\\:]/.test(p))) throw new Error(`the archive holds a path that is not allowed: ${name}`);
        files.push({ path: parts.join('/'), data, run: (parseInt(text(at + 100, 8).trim() || '0', 8) & 0o111) !== 0 });
      }
      long = null;
    }
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

async function get(url) {
  let why = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (r.ok) return Buffer.from(await r.arrayBuffer());
      why = `it answered ${r.status}`;
      if (r.status === 404) break;
    } catch (e) { why = e.cause?.message || e.message; }
    if (attempt < 3) await new Promise((ok) => setTimeout(ok, attempt * 2000));
  }
  throw new Error(`could not download ${url}: ${why}`);
}

const urlOf = (p) => `${REGISTRY}/${p.name}/-/${p.name.split('/').pop()}-${p.version}.tgz`;
const versionIn = (dir) => { try { return JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).version; } catch { return null; } };

/** Put the tools in `root`/node_modules. Returns how many were downloaded. Throws, saying why, when one cannot be had. */
export async function getTools(root, { build = false, list = toolList(), fetchBytes = get } = {}) {
  const home = path.join(root, 'node_modules');
  const plain = (dir) => { try { return !lstatSync(dir).isSymbolicLink(); } catch { return false; } };
  // A link here was left by another package manager and may point at anything: a real folder replaces it.
  const missing = wanted(list, { build }).filter((p) => { const dir = path.join(home, p.name); return !plain(dir) || versionIn(dir) !== p.version; });
  if (missing.length) {
    mkdirSync(home, { recursive: true });
    const work = mkdtempSync(path.join(home, '.get-tools-')); // on the same disk, so each package appears whole or not at all
    try {
      let next = 0;
      const one = async () => {
        while (next < missing.length) {
          const n = next++, p = missing[n], bytes = await fetchBytes(urlOf(p));
          const sum = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
          if (sum !== p.sum) throw new Error(`${p.name} ${p.version} is not the file tools.json names (its sum is ${sum})`);
          const dir = path.join(work, String(n));
          for (const f of filesOf(bytes)) {
            const file = path.join(dir, ...f.path.split('/'));
            mkdirSync(path.dirname(file), { recursive: true });
            writeFileSync(file, f.data, { mode: f.run ? 0o755 : 0o644 });
          }
          const to = path.join(home, p.name);
          mkdirSync(path.dirname(to), { recursive: true });
          if (plain(to) || existsSync(to) || versionIn(to) !== p.version) rmSync(to, { recursive: true, force: true });
          try { renameSync(dir, to); } catch (e) { if (versionIn(to) !== p.version) throw e; } // another run put it there first
        }
      };
      await Promise.all(Array.from({ length: 8 }, one));
    } finally { rmSync(work, { recursive: true, force: true }); }
  }
  // node_modules/.bin, where editors and the AI's test tool look for them.
  if (process.platform !== 'win32') for (const p of wanted(list, { build })) for (const [name, file] of Object.entries(p.bin ?? {})) {
    const at = path.join(home, '.bin', name), target = path.join('..', p.name, file);
    try { chmodSync(path.join(home, p.name, file), 0o755); mkdirSync(path.dirname(at), { recursive: true }); rmSync(at, { force: true }); symlinkSync(target, at); } catch { /* the tool itself is there */ }
  }
  return missing.length;
}

// ── --update: work the list out again ──

const parts = (v) => v.split('.').map(Number);
const newer = (a, b) => { const x = parts(a), y = parts(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
/** Does version `v` fit `range`? The forms these packages use: 1.2.3, ^1.2.3, ~1.2.3, >=1.2.3, *, and `||` between them. */
export function fits(v, range) {
  if (!/^\d+\.\d+\.\d+$/.test(v)) return false; // no test versions
  return range.split('||').some((one) => one.trim().split(/\s+/).every((r) => {
    if (r === '' || r === '*') return true;
    const m = /^(\^|~|>=|=)?v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(-[\w.]+)?$/.exec(r);
    if (!m || (m[5] && !/^[\^~>]/.test(r))) throw new Error(`cannot read the version range "${range}"`);
    const [a, b, c] = parts(v), low = `${m[2]}.${m[3] ?? 0}.${m[4] ?? 0}`, [x, y, z] = parts(low);
    if (m[1] === '>=') return newer(v, low) >= 0;
    if (m[1] === '^') return newer(v, low) >= 0 && a === x && (x > 0 || (b === y && (y > 0 || c === z)));
    if (m[1] === '~' || m[4] === undefined) return newer(v, low) >= 0 && a === x && (m[3] === undefined || b === y);
    return v === low;
  }));
}

async function update(root) {
  const chosen = new Map(), known = new Map();
  const about = async (name) => { if (!known.has(name)) known.set(name, JSON.parse((await get(`${REGISTRY}/${name.replace('/', '%2F')}`)).toString())); return known.get(name); };
  const queue = Object.entries(JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).devDependencies).map(([name, range]) => ({ name, range, by: 'package.json' }));
  while (queue.length) {
    const { name, range, by, optional } = queue.shift();
    if (chosen.has(name)) { if (!fits(chosen.get(name).version, range)) throw new Error(`${by} wants ${name} ${range}, but ${chosen.get(name).version} is chosen; one folder cannot hold both`); continue; }
    const all = (await about(name)).versions, version = Object.keys(all).filter((v) => fits(v, range)).sort(newer).pop();
    if (!version) throw new Error(`no version of ${name} fits ${range}`);
    const d = all[version];
    const on = d.os || d.cpu ? MACHINES.filter((m) => { const [os, cpu] = m.split('-'); return (!d.os || d.os.includes(os)) && (!d.cpu || d.cpu.includes(cpu)) && (!d.libc || d.libc.includes('glibc')); }) : null;
    // A part for a machine not in the list, or an extra that has nothing to do with one, is left out.
    if (optional && (!on?.length || /musl/.test(name))) continue;
    const bin = typeof d.bin === 'string' ? { [name.split('/').pop()]: d.bin } : d.bin;
    chosen.set(name, { name, version, sum: d.dist.integrity, ...(on ? { on } : {}), ...(bin && Object.keys(bin).length ? { bin: Object.fromEntries(Object.entries(bin).map(([k, f]) => [k, f.replace(/^\.\//, '')])) } : {}) });
    const extra = d.optionalDependencies ?? {};
    for (const [n, r] of Object.entries(d.dependencies ?? {})) if (!(n in extra)) queue.push({ name: n, range: r, by: name });
    for (const [n, r] of Object.entries(extra)) queue.push({ name: n, range: r, by: name, optional: true });
    for (const [n, r] of Object.entries(d.peerDependencies ?? {})) if (!d.peerDependenciesMeta?.[n]?.optional) queue.push({ name: n, range: r, by: name });
  }
  const packages = [...chosen.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
  const before = JSON.parse(readFileSync(LIST, 'utf8'));
  writeFileSync(LIST, `{\n  "_readme": ${JSON.stringify(before._readme)},\n  "packages": [\n${packages.map((p) => `    ${JSON.stringify(p)}`).join(',\n')}\n  ]\n}\n`);
  return packages.length;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(HERE, '..');
  try {
    if (process.argv.includes('--update')) console.log(`tools.json now names ${await update(root)} packages`);
    else { const n = await getTools(root, { build: process.argv.includes('--build') }); console.log(n ? `got ${n} package(s) of the build and test tools` : 'the build and test tools are all there'); }
  } catch (e) { console.error(`The tools could not be fetched: ${e.message}`); process.exit(1); }
}
