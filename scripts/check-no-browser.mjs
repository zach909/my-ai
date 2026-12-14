#!/usr/bin/env node
/**
 * check-no-browser.mjs -- enforces the owner's "NO BROWSER" rule (AGENTS.md).
 *
 * NeuroClaw never needs a web browser. Opening the app, the Ctrl+Alt+Space popup, the AI OS menu entry and shortcut,
 * the live USB and every error message use NeuroClaw's own native window (native/host via
 * scripts/desktop-launcher.mjs) or a desktop dialog. The single exception is a feature whose job is to open something
 * in the browser (a link to an outside page, the launcher's explicit --browser flag, the browser extension itself).
 * Such a line says so with a `browser-ok: <why>` comment on it or up to four lines above it (one statement).
 *
 * It fails on any line in the app's own code that starts, finds or drives a browser: `xdg-open`/`open`/`start` on a
 * web address, Chromium's `--app=`/`--kiosk`/`--remote-debugging-port`, a browser's program name, browser automation
 * (Playwright, Puppeteer, WebDriver), or a desktop shortcut that is really a web link (.webloc, [InternetShortcut]).
 *
 * Known findings the owner has not decided on yet are listed in .no-browser-baseline.json (file -> count). A file may
 * go down, never up, and a file not listed may have none. Fix the code; do not raise a count or add a file.
 *
 *   node scripts/check-no-browser.mjs           check, exit 1 on a new finding
 *   node scripts/check-no-browser.mjs --list    print every finding, baseline included
 *   node scripts/check-no-browser.mjs --json    the findings as JSON
 *
 * Not scanned: tests (a test may drive a browser to check a page; that is not the app needing one), the browser
 * extension (it lives in the browser by design), the unused React dashboard under src/, other platforms' folders the
 * owner has set aside (Android/, mobile/), generated output and prose (.md). Node built-ins only.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_FILE = path.join(ROOT, '.no-browser-baseline.json');

const SKIP_DIRS = [
  'node_modules/', 'dist/', 'src/', 'Android/', 'mobile/', 'generated/', 'wiki/', 'docs/', 'test/', 'tests/',
  'browser-extension/', 'extension-builder/', 'benchmarks/', 'training_data/', '.git/',
];
const SKIP_FILES = new Set(['scripts/check-no-browser.mjs']);
const TEST_FILE = /(^|\/)test_[^/]*\.py$|\.test\.(mjs|js|ts)$/;
/** A line that is only a comment (it may name a browser; it cannot start one). */
const COMMENT = /^\s*(\/\/|\/\*|\*|#(?!!))/;
const CODE = /\.(mjs|cjs|js|ts|tsx|py|sh|rs|kt|swift|service|desktop|chroot|vbs|ps1)$|(^|\/)autostart$/;

/** Each rule: a name a person can read and the pattern that finds it on one line. */
export const RULES = [
  { id: 'opens-a-web-address', re: /\b(xdg-open|gio open|sensible-browser|x-www-browser|www-browser)\b[^\n]*(https?:|\$\{?url|\burl\b|URL)/i },
  { id: 'opens-a-web-address', re: /['"](xdg-open|open)['"][^\n]*(https?:\/\/|\burl\b|\buri\b)/i },
  { id: 'opens-a-web-address', re: /\[\s*['"]\/c['"]\s*,\s*['"]start['"][^\n]*\burl\b/i },
  { id: 'opens-a-web-address', re: /sh\.Run\s+(\$\{vbs\(`)?"?https?:/i },
  { id: 'chromium-app-window', re: /--app=|--kiosk\b|--remote-debugging-port|--user-data-dir=/ },
  { id: 'browser-program', re: /['"`](google-chrome(-stable)?|chromium(-browser)?|microsoft-edge(-stable)?|msedge(\.exe)?|chrome\.exe|brave-browser|brave\.exe|firefox|Google Chrome|Microsoft Edge|Brave Browser)['"`]/ },
  { id: 'browser-program', re: /^\s*(chromium|google-chrome|firefox)\s*(\\|$|--)/ },
  { id: 'browser-automation', re: /\b(puppeteer|playwright|selenium|webdriver|chromedriver)\b/i },
  { id: 'web-link-shortcut', re: /\.webloc\b|\[InternetShortcut\]/ },
];

const OK = /browser-ok:/;
/** A `browser-ok:` comment covers its own line and the few lines under it (one statement). */
const OK_REACH = 4;

function trackedFiles() {
  try {
    return execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean);
  } catch {
    return [];
  }
}

/** Every finding in one file's text: [{ line, rule, text }]. Lines marked browser-ok (or under such a line) are left out. */
export function scanText(text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  lines.forEach((line, i) => {
    if (COMMENT.test(line) || lines.slice(Math.max(0, i - OK_REACH), i + 1).some((l) => OK.test(l))) return;
    const rule = RULES.find((r) => r.re.test(line));
    if (rule) out.push({ line: i + 1, rule: rule.id, text: line.trim().slice(0, 160) });
  });
  return out;
}

export function scanRepo(files = trackedFiles()) {
  const findings = {};
  for (const f of files) {
    if (SKIP_FILES.has(f) || TEST_FILE.test(f) || SKIP_DIRS.some((d) => f.startsWith(d)) || !CODE.test(f)) continue;
    const full = path.join(ROOT, f);
    if (!existsSync(full)) continue;
    let text;
    try { text = readFileSync(full, 'utf8'); } catch { continue; }
    const found = scanText(text);
    if (found.length) findings[f] = found;
  }
  return findings;
}

export function compare(findings, baseline) {
  const problems = [];
  for (const [file, list] of Object.entries(findings)) {
    const allowed = baseline[file] ?? 0;
    if (list.length > allowed) problems.push({ file, allowed, found: list.length, list });
  }
  return problems;
}

function loadBaseline() {
  try { return JSON.parse(readFileSync(BASELINE_FILE, 'utf8')).files ?? {}; } catch { return {}; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const findings = scanRepo();
  if (args.includes('--json')) { console.log(JSON.stringify(findings, null, 2)); process.exit(0); }
  if (args.includes('--list')) {
    for (const [f, list] of Object.entries(findings)) for (const x of list) console.log(`${f}:${x.line}  [${x.rule}]  ${x.text}`);
    process.exit(0);
  }
  const problems = compare(findings, loadBaseline());
  const total = Object.values(findings).reduce((n, l) => n + l.length, 0);
  if (!problems.length) {
    console.log(`no-browser check passed (${total} known finding(s) in the baseline, none new).`);
    process.exit(0);
  }
  console.error('NeuroClaw must not need a web browser (AGENTS.md, "NO BROWSER"). New browser use found:\n');
  for (const p of problems) {
    console.error(`  ${p.file}: ${p.found} finding(s), ${p.allowed} allowed`);
    for (const x of p.list) console.error(`    ${p.file}:${x.line}  [${x.rule}]  ${x.text}`);
  }
  console.error('\nUse NeuroClaw\'s own window (scripts/desktop-launcher.mjs --page <path>) or a desktop dialog instead.');
  console.error('Only a feature whose job is to open something in the browser may do so, marked with a `browser-ok: <why>` comment.');
  process.exit(1);
}
