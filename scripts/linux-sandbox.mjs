#!/usr/bin/env node
/**
 * Flatpak-style permissions for NeuroClaw extensions on Linux, from a terminal.
 *
 *   node scripts/linux-sandbox.mjs reference                    every permission, Flatpak's eight sections
 *   node scripts/linux-sandbox.mjs check <flags...>             is this a valid permission list?
 *   node scripts/linux-sandbox.mjs show <id>                    an extension's sandbox, or a Flatpak app's (org.x.Y)
 *   node scripts/linux-sandbox.mjs set <id> <flags...>          replace an extension's sandbox
 *   node scripts/linux-sandbox.mjs grant <id> <flags...>        add to it (--nofilesystem=..., --unshare=... take away)
 *   node scripts/linux-sandbox.mjs portals <id>                 remembered portal answers
 *   node scripts/linux-sandbox.mjs allow-portal <id> <portal>   always allow camera, location, screencast ...
 *   node scripts/linux-sandbox.mjs deny-portal <id> <portal>    always refuse it
 *   node scripts/linux-sandbox.mjs reset-portal <id> [portal]   ask again next time
 *   node scripts/linux-sandbox.mjs access <path>                 ls -l, ACL, chattr attributes, capabilities, and
 *                                                               whether NeuroClaw may read / write / execute it
 *   node scripts/linux-sandbox.mjs inventory                    this process's capabilities, SELinux/AppArmor, sudo/polkit
 *   add --json for machine-readable output
 *
 * Example:
 *   node scripts/linux-sandbox.mjs set linux-permission-tools --share=network \
 *     --filesystem=xdg-download:ro --filesystem=~/notes:create --talk-name=org.freedesktop.Notifications
 *
 * The sandbox is only enforced when the engine runs with NEUROCLAW_LINUX_SANDBOX=1.
 * Needs the backend built (node scripts/build-backend.mjs). Node built-ins only.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STORE = path.join(ROOT, 'dist', 'models && skills', 'core', 'linux-sandbox-store.js');

const argv = process.argv.slice(2);
const json = argv.includes('--json');
const rest = argv.filter((a) => a !== '--json');
const [command = 'reference', ...params] = rest;

if (!existsSync(STORE)) {
  console.error('Build the backend first: node scripts/build-backend.mjs');
  process.exit(1);
}
const store = await import(pathToFileURL(STORE).href);
const inspect = await import(pathToFileURL(path.join(ROOT, 'dist', 'models && skills', 'core', 'linux-access-inspect.js')).href);

if (command === 'access' || command === 'inventory') {
  try {
    let out;
    if (command === 'inventory') out = inspect.permissionInventory();
    else {
      const p = path.resolve(params[0] ?? '.');
      out = {
        file: inspect.inspectFile(p),
        acl: await inspect.readAcl(p),
        attributes: await inspect.readAttributes(p),
        capabilities: await inspect.readFileCapabilities(p),
        read: await inspect.effectiveAccess(p, 'read'),
        write: await inspect.effectiveAccess(p, 'write'),
        execute: await inspect.effectiveAccess(p, 'execute'),
      };
    }
    console.log(JSON.stringify(out, null, 2));
  } catch (e) { console.error(e.message); process.exit(1); }
  process.exit(0);
}

function print(result) {
  if (json) { console.log(JSON.stringify(result, null, 2)); return; }
  if (result.ok === false) { console.error(result.error); return; }
  if (result.reference) {
    let section = '';
    for (const r of result.reference) {
      if (r.section !== section) { section = r.section; console.log(`\n${section.toUpperCase()}`); }
      console.log(`  ${r.flag.padEnd(38)} ${r.description}${r.broad ? '  (broad)' : ''}`);
    }
    return;
  }
  if (result.flags) {
    console.log(result.flags.length ? result.flags.join('\n') : '(no permissions)');
    if (result.note) console.log(result.note);
    if (result.sources) console.log(`\nfrom: ${result.sources.join(', ')}`);
    return;
  }
  if (result.portals) { console.log(JSON.stringify(result.portals, null, 2)); return; }
  console.log('saved');
}

try {
  const adapter = store.flatpakPermissionsAdapter();
  const [target, ...flags] = params;
  let result;
  if (command === 'check') result = await adapter({ action: 'check', flags: params });
  else if (command === 'allow-portal' || command === 'deny-portal') {
    const [id, portal] = params;
    const state = store.loadSandboxFile();
    state.portals.reset(id, portal);
    state.portals.record(id, portal, command === 'allow-portal' ? 'allow-always' : 'deny-always');
    if (!state.portals.toJSON()[id]?.[portal]) throw new Error(`"${portal}" is not a portal.`);
    result = store.saveSandboxFile(state);
  } else if (command === 'reset-portal') result = await adapter({ action: 'reset-portal', target, value: flags[0] });
  else result = await adapter({ action: command, target, flags });
  print(result);
  if (result.ok === false) process.exit(1);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
