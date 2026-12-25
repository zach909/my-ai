/**
 * Blank files: ask for a file that is not there and it is made, empty, ready to fill in. Once it has something in it,
 * the AI learns from it.
 *
 *   making     only for a file the PERSON named, never for a path the model guessed: a small model guesses wrong paths
 *              often, and each guess would leave an empty file behind. Text kinds of file only, because an empty
 *              picture or PDF is a broken one. Never over something that exists, not even a broken link.
 *   learning   each blank file is written down (<workbench>/blank-files.json) with what was asked. When it is found
 *              filled in, the request and the text become an example for self-learning (self-learn.ts), which grows a net
 *              skill from enough of them and installs it only if it scores better on held-out text. That part runs only
 *              with NEUROCLAW_SELF_LEARN on. An empty file teaches nothing, so nothing is learned from it.
 *
 * On by default; NEUROCLAW_BLANK_FILES=0 switches it off, and a missing file is then only reported, as before.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from '../../models && skills/core/atomic-write.js';
import { isAutonomous } from '../../models && skills/core/user-context.js';
import { fileWillChange } from './observers.js';
import { workbenchRoot } from './paths.js';

const TEXT_KINDS = new Set(('txt md markdown rst log csv tsv json jsonl yaml yml toml ini cfg conf xml html htm css scss '
  + 'js mjs cjs jsx ts mts tsx py rb rs go java kt c h cc cpp hpp cs php swift lua r sql sh bash zsh fish ps1 bat tex org srt vtt neuro').split(' '));
const BARE_NAMES = /^(readme|license|makefile|dockerfile|todo|notes|changelog)$/i;
/** Names that usually hold keys or passwords: never learned from. */
const PRIVATE = /(^|[._-])(env|secrets?|passwords?|credentials?|tokens?|id_rsa|id_ed25519)([._-]|$)/i;
const MAX_WAITING = 500;
const MAX_LEARN_BYTES = 256 * 1024;

export interface BlankFile { path: string; asked: string; at: string }

const notAsked = new AsyncLocalStorage<true>();
/** Run something whose words are the model's, not the person's: no blank files are made in it. */
export const withoutBlankFiles = <T>(fn: () => T): T => notAsked.run(true, fn);

export function blankFilesOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return !/^(0|off|false|no)$/i.test((env.NEUROCLAW_BLANK_FILES ?? '').trim());
}

/** A file that can start out empty: a text kind by its ending, or a well-known bare name such as Makefile. */
export function canBeBlank(file: string): boolean {
  const base = path.basename(file);
  const ext = path.extname(base).slice(1).toLowerCase();
  return ext ? TEXT_KINDS.has(ext) : BARE_NAMES.test(base);
}

/** The file named right after a verb: "read notes.txt", "open the file called plans/week.md". Null when none is. */
export function fileAskedFor(message: string, verbs: string): string | null {
  const m = new RegExp(`\\b(?:${verbs})\\s+(?:(?:me|the|my|a|file|called|named)\\s+)*(?:"([^"]+)"|'([^']+)'|(\\S+))`, 'i').exec(message);
  const name = (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').replace(/[.,;:!?)]+$/, '');
  return name && !name.includes('://') && !name.startsWith('~') && canBeBlank(name) ? name : null;
}

/** True when the person's own words name this file (its name on its own, not inside a longer one). */
export function namedIn(request: string | undefined, file: string): boolean {
  const base = path.basename(file).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return !!request && new RegExp(`(^|[^\\w.-])${base}(?![\\w-]|\\.\\w)`, 'i').test(request);
}

const listFile = (dataDir?: string): string => path.join(workbenchRoot(dataDir), 'blank-files.json');

/** The blank files not yet filled in. */
export function blankFiles(dataDir?: string): BlankFile[] {
  try {
    const v = JSON.parse(readFileSync(listFile(dataDir), 'utf8'));
    return Array.isArray(v) ? v.filter(b => typeof b?.path === 'string' && typeof b?.asked === 'string') : [];
  } catch { return []; }
}

/** Whether a blank file may be made here and now. The caller has checked that a person named it. */
export function mayMakeBlank(abs: string): boolean {
  return blankFilesOn() && !notAsked.getStore() && !isAutonomous() && canBeBlank(abs) && !existsSync(abs);
}

/** Make the empty file and remember it. False when it may not be made or could not be; what is there is never touched. */
export function makeBlankFile(abs: string, asked: string, dataDir?: string): boolean {
  if (!mayMakeBlank(abs)) return false;
  fileWillChange(abs);
  try {
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, '', { flag: 'wx' });
  } catch { return false; }
  try {
    const rest = blankFiles(dataDir).filter(b => b.path !== abs);
    writeJsonAtomic(listFile(dataDir), [...rest, { path: abs, asked: asked.slice(0, 600), at: new Date().toISOString() }].slice(-MAX_WAITING));
  } catch { /* the file is made; only the learning from it is lost */ }
  return true;
}

/**
 * The blank files that have been filled in since: what was asked and what the file now says. Each is handed out once
 * and then forgotten, as is one that was deleted. Files that look like they hold keys or passwords are dropped.
 */
export function takeFilledFiles(dataDir?: string): Array<{ asked: string; path: string; text: string }> {
  const waiting = blankFiles(dataDir);
  if (!waiting.length) return [];
  const filled: Array<{ asked: string; path: string; text: string }> = [];
  const still = waiting.filter(b => {
    try {
      const st = statSync(b.path);
      if (!st.isFile()) return false;
      if (st.size === 0) return true;
      if (st.size > MAX_LEARN_BYTES || PRIVATE.test(path.basename(b.path))) return false;
      const text = readFileSync(b.path, 'utf8');
      if (!text.trim()) return true;
      if (!text.includes('\0')) filled.push({ asked: b.asked, path: b.path, text });
      return false;
    } catch { return false; }
  });
  if (still.length !== waiting.length) writeJsonAtomic(listFile(dataDir), still);
  return filled;
}
