/** Finds Bun: the one running this, then PATH, then Bun's own install folder (its installer only adds that to PATH for new terminals). */
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import path from 'node:path';

export function findBun(env = process.env) {
  if (process.versions.bun) return process.execPath;
  const name = process.platform === 'win32' ? 'bun.exe' : 'bun';
  const candidates = ['bun', path.join(env.BUN_INSTALL || path.join(homedir(), '.bun'), 'bin', name)];
  return candidates.find((c) => spawnSync(c, ['--version'], { stdio: 'ignore', env, windowsHide: true }).status === 0) ?? null;
}
