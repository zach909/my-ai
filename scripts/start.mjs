#!/usr/bin/env node
/**
 * start.mjs -- `npm start`: run the backend that is already built, as is.
 *
 * `npm run dev` (scripts/dev.mjs) checks for updates and rebuilds the backend
 * with tsc every time, which is right for someone changing the code. A
 * prebuilt copy -- the live USB image, a packaged install -- already has
 * dist/ and should just run it: no update check, no compiler, no build tools
 * needed at all. This starts `dist/interface/main.js web <port>` directly
 * and fails fast, with a clear message, if that build is not there.
 *
 * NEUROCLAW_WEB_PORT picks the port (default 7861), as in dev.mjs. Started
 * with sudo, it switches back to the person who typed it first
 * (scripts/sudo-drop.mjs): the AI never runs as root.
 * Node built-ins only.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dropSudo } from './sudo-drop.mjs';

dropSudo(fileURLToPath(import.meta.url), process.argv.slice(2), '[start]');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAIN = path.join(ROOT, 'dist', 'interface', 'main.js');
const PORT = Number(process.env.NEUROCLAW_WEB_PORT) || 7861;

if (!existsSync(MAIN)) {
  console.error(`[start] ${MAIN} is missing: this copy has not been built. Build it once with "node scripts/build-backend.mjs", or use "npm run dev".`);
  process.exit(1);
}

const backend = spawn(process.execPath, [MAIN, 'web', String(PORT)], { cwd: ROOT, stdio: 'inherit' });
backend.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => backend.kill(sig));
