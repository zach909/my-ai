#!/usr/bin/env bun
/**
 * Live unzip from the command line (models && skills/core/live-unzip.ts): reads the AI's reply while it is still
 * being written and shows each file the moment it has arrived, and every edit the AI makes to what it already said.
 *
 *   bun scripts/zip-live.mjs <archive file>          follow a reply archive as it grows (gzip of the Zip Loop's tree)
 *   bun scripts/zip-live.mjs --reply <text file>     follow a plain text reply, carrying out its @replace / @delete / @undo lines
 *   ... | bun scripts/zip-live.mjs [--reply] -       read from a pipe instead
 *
 * It stops when the archive is complete, when the network asks to stop (plugins/stop) and the file stays quiet
 * for --quiet ms (default 2000), or with Ctrl+C. Runs on Bun from the sources, or on Node from the built dist/.
 */
import { existsSync, openSync, readSync, closeSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startThinking } from './think-icon.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isBun = typeof globalThis.Bun !== 'undefined';
const file = isBun ? path.join(ROOT, 'models && skills', 'core', 'live-unzip.ts') : path.join(ROOT, 'dist', 'models && skills', 'core', 'live-unzip.js');
if (!existsSync(file)) { console.error(isBun ? `missing ${file}` : 'Build first (node scripts/build-backend.mjs), or run this with bun.'); process.exit(1); }
const { LiveUnzip, LiveReply } = await import(new URL(`file://${file}`).href);

const args = process.argv.slice(2);
const reply = args.includes('--reply');
const qi = args.indexOf('--quiet');
const quietMs = qi >= 0 ? Number(args[qi + 1]) || 2000 : 2000;
const target = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--quiet')[0];
if (!target) { console.error('usage: zip-live.mjs [--reply] <file | ->'); process.exit(2); }

await startThinking('zip-live');
const short = (s) => (s.length > 300 ? `${s.slice(0, 300)}... (${s.length} characters)` : s);
const unzip = new LiveUnzip(), text = new LiveReply();
let shown = '';
function feed(bytes) {
  if (reply) {
    for (const e of text.push(new TextDecoder().decode(bytes, { stream: true }))) show(e);
    return false;
  }
  for (const e of unzip.push(bytes)) {
    if (e.type === 'file') console.log(`+ ${e.path}${e.binary ? ' (binary)' : ''}\n${short(e.value)}`);
    else console.log(`~ ${e.path} was edited:\n- ${short(e.before)}\n+ ${short(e.value)}`);
  }
  if (unzip.broken) { console.error(`not a reply archive: ${unzip.broken}`); process.exit(1); }
  return unzip.complete;
}
function show(e) {
  if (e.type === 'edit') console.log(`\n[${e.error ? `could not ${e.command}: ${e.error}` : `edited: ${e.command}`}]`);
  if (e.type === 'edit' || !e.text.startsWith(shown)) { process.stdout.write(`\n${e.text}`); shown = e.text; return; }
  process.stdout.write(e.text.slice(shown.length));
  shown = e.text;
}

if (target === '-') {
  for await (const chunk of process.stdin) if (feed(chunk)) break;
} else {
  const fd = openSync(target, 'r');
  let at = 0, quietSince = Date.now();
  for (;;) {
    const size = statSync(target).size;
    if (size > at) {
      const buf = Buffer.alloc(size - at);
      readSync(fd, buf, 0, buf.length, at);
      at = size;
      quietSince = Date.now();
      if (feed(buf)) break;
    } else if ((reply || unzip.stopAsked) && Date.now() - quietSince > quietMs) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  closeSync(fd);
}
if (reply) for (const e of text.end()) show(e);
console.log(reply ? '' : `\n${unzip.complete ? 'the reply is complete' : unzip.stopAsked ? 'the network asked to stop' : 'the stream ended early'}: ${unzip.files.size} file(s)`);
