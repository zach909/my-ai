#!/usr/bin/env node
/**
 * The desktop launcher: what runs when someone opens NeuroClaw from the Start
 * menu, the application menu or the Dock. No terminal involved, no browser needed,
 * no network port opened.
 *
 *   1. Make the per-user writable copy of the app current (scripts/release/app-home.mjs).
 *   2. Start the engine in "embedded" mode (dist/interface/main.js embedded): it
 *      serves the app's pages and API through a pipe instead of a port.
 *   3. Open the app's own window: the native window program next to this runtime
 *      (native/host: it shows the system's WebKitGTK on Linux; the macOS app is its own
 *      window and runs this with --embedded). Windows has no native window yet and still
 *      uses Edge's or Chrome's app window over a loopback server (docs/PLATFORMS.md). The
 *      window and the engine talk through this launcher, one line per message
 *      (interface/platform/embedded-transport.ts).
 *   4. When the window is closed the engine is stopped.
 *
 * It asks for no privileges, installs no service and touches nothing outside the
 * app's own folders (~/.neuroclaw and the per-user app copy). Starting the engine at
 * every sign-in is a separate opt-in, AI OS mode (scripts/ai-os.mjs), which runs this
 * with --no-window and keeps a loopback web server for phones and other devices; if that
 * server is already running the window uses it instead of starting a second engine.
 *
 * Browsers are optional, never required: `--browser` (or NEUROCLAW_WINDOW=browser) shows
 * the same pages in a Chromium-based browser's app window over the loopback server, as
 * earlier versions always did.
 *
 * Flags: --embedded (no window of its own: the parent process is the window and speaks
 *        the line protocol on this process's stdin/stdout, used by the macOS app),
 *        --no-window (start/attach the web server and print "READY <url>"),
 *        --browser, --stop (stop what this launcher started), --port <n>, --help,
 *        --terminal (no window at all: the app's chat in this terminal, `main.js chat`; NEUROCLAW_TERMINAL=workbench
 *        gives the coding workbench, `main.js tui`, instead).
 * NEUROCLAW_TERMINAL_FALLBACK=1 (what `node --run app` sets): if the window cannot open (no WebKitGTK, no display, no
 * window program, or Windows, which has none yet), use the terminal interface instead of a browser or an error.
 *        Window shape (the native window only): --page </path> (open on another of the app's pages, e.g. /pill for
 *        the Ctrl+Alt+Space popup; it runs as its own instance next to the main window), --size <W>x<H>,
 *        --keep-above, --screen-line (a rim around the edge of the screen while the window is open), --bare (only what the page draws: no frame, no background), --fullscreen, --undecorated (the live USB's one full-screen window), --title <t>,
 *        --hidden (Linux: start with the window hidden and only the top bar icon showing; what the "Start at login"
 *        sign-in entry runs, scripts/tray/autostart.mjs. Opening NeuroClaw again shows the hidden window.)
 * Node built-ins only.
 */
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TERMINAL_FALLBACK = process.env.NEUROCLAW_TERMINAL_FALLBACK === '1';
export const DEFAULT_PORT = 7861;

/** Where the per-user app copy lives. */
export function appHomeDir(platform = process.platform, env = process.env, home = homedir()) {
  if (platform === 'win32') return path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'NeuroClaw', 'app');
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'NeuroClaw', 'app');
  return path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'neuroclaw', 'app');
}

/** Browsers that can show a page as an app window (no tabs, no address bar), in order of preference. */
export function browserCandidates(platform = process.platform, env = process.env) {
  if (platform === 'win32') {
    const pf = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean);
    return pf.flatMap((root) => [
      path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(root, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    ]);
  }
  if (platform === 'darwin') {
    return ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium'].map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`);
  }
  return ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable', 'brave-browser'];
}

function onPath(name, env = process.env) {
  for (const dir of String(env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const p = path.join(dir, name);
    try { if (statSync(p).isFile()) return p; } catch { /* next */ }
  }
  return null;
}

export function findBrowser(platform = process.platform, env = process.env, exists = existsSync, which = (n) => onPath(n, env)) {
  // NEUROCLAW_BROWSER names a Chromium-based browser to use instead of searching.
  if (env.NEUROCLAW_BROWSER && exists(env.NEUROCLAW_BROWSER)) return env.NEUROCLAW_BROWSER;
  for (const c of browserCandidates(platform, env)) {
    if (path.isAbsolute(c)) { if (exists(c)) return c; }
    else { const p = which(c); if (p) return p; }
  }
  return null;
}

/** The command line that opens `url` as an app window with its own profile, so closing it ends the process. */
export function windowCommand(browser, url, profileDir) {
  return { cmd: browser, args: [`--app=${url}`, `--user-data-dir=${profileDir}`, '--no-first-run', '--no-default-browser-check', '--window-size=1100,800'] };
}

async function probe(port, timeoutMs = 1500) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/status`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return 'other';
    const j = await r.json().catch(() => null);
    return j && j.running === true && j.subsystems ? 'neuroclaw' : 'other';
  } catch { return 'none'; }
}

async function freePort(start) {
  const { createServer } = await import('node:net');
  for (let p = start; p < start + 50; p++) {
    const ok = await new Promise((res) => { const s = createServer(); s.once('error', () => res(false)); s.listen(p, '127.0.0.1', () => s.close(() => res(true))); });
    if (ok) return p;
  }
  throw new Error(`no free port from ${start}`);
}

function log(...a) { console.error('[neuroclaw]', ...a); }

/** Where the native window program lives: next to the bundled Node runtime (and NEUROCLAW_WINDOW_HOST overrides it). */
export function windowHostPath(platform = process.platform, execPath = process.execPath, env = process.env, exists = existsSync) {
  if (env.NEUROCLAW_WINDOW_HOST) return exists(env.NEUROCLAW_WINDOW_HOST) ? env.NEUROCLAW_WINDOW_HOST : null;
  const exe = platform === 'win32' ? 'neuroclaw-window.exe' : 'neuroclaw-window';
  for (const dir of [path.dirname(execPath), path.join(HERE, '..', '..', 'runtime'), path.join(HERE, '..', 'native', 'target')]) {
    const p = path.join(dir, exe);
    if (exists(p)) return p;
  }
  return null;
}

/** Call `onLine` for every complete line of `stream`. */
function eachLine(stream, onLine) {
  stream.setEncoding('utf8');
  let rest = '';
  stream.on('data', (chunk) => {
    rest += chunk;
    for (let i = rest.indexOf('\n'); i >= 0; i = rest.indexOf('\n')) { onLine(rest.slice(0, i)); rest = rest.slice(i + 1); }
  });
}

const b64 = (t) => Buffer.from(String(t)).toString('base64') || '-';
const TO_ENGINE = /^Q \d+ /;
const TO_WINDOW = /^(R \d+ |E \d+ |READY$|FAILED )/;

/** Best-effort native message for the one case with no window to show it in (no web view on this computer). */
function tellUser(title, text) {
  if (process.platform === 'win32') {
    const ps = `Add-Type -AssemblyName PresentationFramework; [void][System.Windows.MessageBox]::Show($env:NC_TEXT, $env:NC_TITLE)`;
    spawnSync('powershell', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', ps], { env: { ...process.env, NC_TEXT: text, NC_TITLE: title }, stdio: 'ignore', windowsHide: true, timeout: 120000 });
    return;
  }
  if (process.platform === 'darwin') {
    spawnSync('osascript', ['-e', 'display dialog (system attribute "NC_TEXT") with title (system attribute "NC_TITLE") buttons {"OK"} default button 1'], { env: { ...process.env, NC_TEXT: text, NC_TITLE: title }, stdio: 'ignore', timeout: 120000 });
    return;
  }
  for (const [cmd, args] of [['zenity', ['--error', `--title=${title}`, `--text=${text}`]], ['kdialog', ['--error', text, '--title', title]], ['xmessage', ['-center', `${title}: ${text}`]]]) {
    const r = spawnSync(cmd, args, { stdio: 'ignore', timeout: 120000 });
    if (!r.error) return;
  }
}

/**
 * Serve the window's request lines from an already running NeuroClaw web server (AI OS mode keeps one) instead of
 * starting a second engine on the same data folder.
 */
function attachBackend(port, T) {
  return async (line) => {
    const q = T.decodeRequestLine(line);
    if (!q) return `E 0 ${b64('unreadable request')}`;
    try {
      const init = { method: q.request.method, headers: q.request.headers, redirect: 'manual', signal: AbortSignal.timeout(10 * 60_000) };
      if (!['GET', 'HEAD'].includes(q.request.method)) init.body = q.request.body;
      const r = await fetch(`http://127.0.0.1:${port}${q.request.target}`, init);
      const headers = [...r.headers].filter(([k]) => !/^(set-cookie|content-encoding|content-length|transfer-encoding|connection)$/i.test(k));
      for (const c of r.headers.getSetCookie?.() ?? []) headers.push(['Set-Cookie', c]);
      const response = T.asPageIfRedirect({ status: r.status, headers, body: Buffer.from(await r.arrayBuffer()) });
      return T.encodeResponseLine(q.id, response);
    } catch (e) { return `E ${q.id} ${b64(e.message)}`; }
  };
}

/** The flags that shape the native window, passed on to it as they are. Pure, so it can be tested. */
export function windowShape(args) {
  const value = (flag) => { const i = args.indexOf(flag); return i >= 0 && i + 1 < args.length ? args[i + 1] : null; };
  const page = value('--page');
  const okPage = page && /^\/(?!\/)[\x21-\x7e]*$/.test(page) ? page : '/';
  const hostArgs = ['--title', value('--title') || 'NeuroClaw'];
  if (okPage !== '/') hostArgs.push('--page', okPage);
  const size = value('--size');
  if (size && /^\d+x\d+$/.test(size)) hostArgs.push('--size', size);
  for (const f of ['--keep-above', '--fullscreen', '--undecorated', '--hidden', '--screen-line', '--bare']) if (args.includes(f)) hostArgs.push(f);
  // A window on another page (the popup) is its own instance: it must not count as "NeuroClaw is already open".
  const instance = okPage === '/' ? 'launcher' : `launcher-${okPage.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'page'}`;
  return { hostArgs, instance, hidden: args.includes('--hidden') };
}

/**
 * Requests the launcher itself sends to the engine (ids from 2^32 up) and the tray popup's requests (its own ids
 * shifted up by 2^33), on the same pipe as the main window's. `take(line)` returns true for an answer that is not
 * the main window's and hands it on.
 */
function ownRequests(T, send) {
  const SELF = 2 ** 32; const POPUP = 2 ** 33;
  let next = SELF; const waiting = new Map(); let popupOut = null;
  return {
    /** A GET, or a POST when there is something to send. */
    ask(target, body) {
      const id = next++;
      if (next >= POPUP) next = SELF;
      return new Promise((resolve) => {
        const timer = setTimeout(() => { waiting.delete(id); resolve(null); }, 8000);
        waiting.set(id, (body) => { clearTimeout(timer); resolve(body); });
        send(T.encodeRequestLine(id, body ? { method: 'POST', target, headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: Buffer.from(JSON.stringify(body)) } : { method: 'GET', target, headers: { Accept: 'application/json' }, body: Buffer.alloc(0) }));
      });
    },
    /** A popup window's request line: shift its id and pass it on. */
    fromPopup(line, out) {
      popupOut = out;
      const m = /^Q (\d+) /.exec(line);
      if (m) send(`Q ${Number(m[1]) + POPUP} ${line.slice(m[0].length)}`);
    },
    take(line) {
      const m = /^([RE]) (\d+) /.exec(line);
      if (!m) return false;
      const id = Number(m[2]);
      if (id >= POPUP) { if (popupOut) popupOut(`${m[1]} ${id - POPUP} ${line.slice(m[0].length)}`); return true; }
      if (id < SELF) return false;
      const done = waiting.get(id);
      waiting.delete(id);
      if (done) {
        const r = T.decodeResponseLine(line);
        let json = null;
        try { if (r?.kind === 'R' && r.response.status < 400) json = JSON.parse(r.response.body.toString('utf8')); } catch { /* not JSON */ }
        done(json);
      }
      return true;
    },
  };
}

/**
 * The Ctrl+Alt+Space popup's window flags, the same from the shortcut (scripts/popup.mjs) and the menu bar icon. While
 * it is open an orange and green rim goes around the edge of the screen (native/host/screen_line.rs). The icon's menu
 * turns the rim off (popupLine: false in tray.json), and so does NEUROCLAW_POPUP_LINE=0; the typing box is then there
 * from the start.
 */
export function popupArgs(dataDir, env = process.env, voice = false) {
  // The window is see-through and empty until a key is pressed (interface/pill-page.ts). Woken by voice the rim is all
  // there is to see, so its switch does not count here.
  const line = voice || (env.NEUROCLAW_POPUP_LINE !== '0' && traySettings(dataDir).read().popupLine !== false);
  const args = ['--page', voice ? '/pill?voice=1' : line ? '/pill' : '/pill?box=1', '--title', voice ? 'NeuroClaw Voice' : 'NeuroClaw Popup', '--size', '440x420', '--keep-above', '--bare'];
  if (line) args.push('--screen-line');
  return args;
}

/** Where the menu bar icon keeps its settings ("keep running here when the window closes", "start at login", the popup's line). */
function traySettings(dataDir) {
  const file = path.join(dataDir, 'tray.json');
  return {
    read() { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return {}; } },
    write(v) { try { writeFileSync(file, `${JSON.stringify(v, null, 2)}\n`); } catch { /* best effort */ } },
  };
}

/**
 * NeuroClaw's icon in the desktop's top bar while the window is open (scripts/tray/tray.mjs): click to open the
 * window, a menu with the status, the popup, "keep running here when the window closes" and Quit.
 */
async function menuBarIcon({ dataDir, own, toWindow, stopAll, isReady, startedHidden = false }) {
  const none = { failed() {}, hidden() {}, close() {}, ok: false };
  let mod;
  try { mod = await import(pathToFileURL(path.join(HERE, 'tray', 'tray.mjs')).href); } catch (e) { log(`menu bar icon: not available (${e.message})`); return none; }
  const settings = traySettings(dataDir);
  // Started at sign-in (--hidden): closing the window hides it into the icon for this session, whatever the saved setting.
  let keepRunning = startedHidden || settings.read().keepRunning === true;
  let popup = null; let popupVoice = false; let failed = null; let hidden = startedHidden;
  // Start at login (scripts/tray/autostart.mjs): on unless turned off in the icon's menu. The sign-in entry runs this
  // launcher, with this Node, again with --hidden; it is rewritten if this copy of the app has moved.
  const autostart = await import(pathToFileURL(path.join(HERE, 'tray', 'autostart.mjs')).href).catch(() => null);
  const appHome = process.env.NEUROCLAW_APP_HOME ? path.resolve(process.env.NEUROCLAW_APP_HOME) : null;
  const syncLogin = (on) => autostart?.syncAutostart({ on, node: process.execPath, launcher: fileURLToPath(import.meta.url), appHome, workDir: appHome, log })?.on ?? false;
  // The icon on the desktop (scripts/desktop-icon.mjs). undefined: this computer has no desktop folder, so no switch either.
  const desktop = await import(pathToFileURL(path.join(HERE, 'desktop-icon.mjs')).href).catch(() => null);
  const syncDesktop = (force = false) => {
    const kept = settings.read();
    const r = desktop?.syncDesktopIcon({ setting: kept.desktopIcon, force, log });
    if (!r?.file) return undefined;
    if (r.setting !== kept.desktopIcon) settings.write({ ...kept, desktopIcon: r.setting });
    return r.on;
  };
  let desktopIcon = syncDesktop();
  const popupUp = () => !!popup && popup.exitCode === null && !popup.signalCode;
  const openPopup = (voice = false) => {
    if (popupUp()) {
      try { popup.kill(); } catch { /* gone */ }
      popup = null;
      if (!popupVoice) return; // asked for by hand while only the voice line was there: the popup takes its place
    }
    const exe = windowHostPath();
    if (!exe) return;
    popupVoice = voice;
    const child = popup = spawn(exe, windowShape(popupArgs(dataDir, process.env, voice)).hostArgs, { stdio: ['pipe', 'pipe', 'ignore'] });
    child.on('error', () => { if (popup === child) popup = null; });
    child.stdin.on('error', () => { /* closed */ });
    const out = (line) => { if (!child.stdin.destroyed) child.stdin.write(`${line}\n`); };
    eachLine(child.stdout, (line) => { if (TO_ENGINE.test(line)) own.fromPopup(line, out); });
    if (isReady()) out('READY');
  };
  const tray = await mod.startTray({
    log,
    dataDir,
    onAction: (action) => {
      if (action === 'open') { hidden = false; toWindow('SHOW'); refresh(); }
      else if (action === 'activity') { hidden = false; toWindow(`GO ${b64('/#autonomy')}`); refresh(); }
      else if (action === 'popup') openPopup();
      // Voice without a wake phrase. The popup is closed by it being asked for; with no words taught yet, or no way to
      // listen, the page that teaches them and says what is wrong comes up.
      else if (action === 'voice') {
        if (popupUp() && !popupVoice) openPopup();
        own.ask('/api/voice-skill', { start: true }).then((r) => { if (!r?.started) { hidden = false; toWindow(`GO ${b64('/popup-database')}`); refresh(); } });
      }
      else if (action === 'keep') { keepRunning = !keepRunning; settings.write({ ...settings.read(), keepRunning }); toWindow(`CLOSE_TO_TRAY ${keepRunning ? 1 : 0}`); refresh(); }
      else if (action === 'login') { const want = !startAtLogin; settings.write({ ...settings.read(), startAtLogin: want }); startAtLogin = syncLogin(want); refresh(); }
      else if (action === 'desktop') {
        settings.write({ ...settings.read(), desktopIcon: !desktopIcon });
        desktopIcon = syncDesktop(true);
        if (desktopIcon) mod.showDesktopIconOnGnome({ log });
        refresh();
      }
      else if (action === 'line') { settings.write({ ...settings.read(), popupLine: settings.read().popupLine === false }); refresh(); }
      else if (action === 'quit') { try { popup?.kill(); } catch { /* gone */ } stopAll(); }
    },
  }).catch((e) => { log(`menu bar icon: could not start (${e.message})`); return null; });
  if (!tray) return none;
  if (desktopIcon && tray.backend !== 'gnome-extension') mod.showDesktopIconOnGnome({ log });
  let startAtLogin = syncLogin(settings.read().startAtLogin !== false);
  if (keepRunning) toWindow(`CLOSE_TO_TRAY 1`);
  let busy = false;
  async function refresh() {
    if (busy) return;
    busy = true;
    try {
      const ready = isReady();
      const [status, autonomy] = ready && !failed ? await Promise.all([own.ask('/api/status'), own.ask('/api/autonomy')]) : [null, null];
      tray.update({ ...mod.describeStatus({ status, autonomy, starting: !ready, failed }), keepRunning, startAtLogin, desktopIcon, popupLine: settings.read().popupLine !== false, hidden });
    } finally { busy = false; }
  }
  refresh();
  const timer = setInterval(refresh, 15_000);
  timer.unref();
  // Quick first answers while the engine starts, then every 15 s.
  const early = setInterval(() => { if (isReady()) { clearInterval(early); refresh(); } }, 1000);
  early.unref();
  // Is the AI making a reply? Asked every second (a tiny answer on the pipe); the icon plays its thinking frames then.
  let asking = false;
  const watch = setInterval(async () => {
    if (asking || failed || !isReady()) return;
    asking = true;
    try { const r = await own.ask('/api/thinking'); tray.thinking?.(!!(r && Number(r.thinking) > 0), r?.solid); } finally { asking = false; }
  }, 1000);
  watch.unref();
  return {
    failed(reason) { failed = reason || 'The engine stopped.'; refresh(); },
    hidden(v) { hidden = v; refresh(); },
    show() { hidden = false; toWindow('SHOW'); refresh(); },
    /** Opens the popup, or leaves it if it is up (the voice skill heard a wake phrase). */
    popup(voice = false) { if (!popupUp()) openPopup(voice); },
    ok: true,
    close() { clearInterval(timer); clearInterval(early); clearInterval(watch); try { popup?.kill(); } catch { /* gone */ } tray.close(); },
  };
}

/**
 * What the engine asked the launcher to show (interface/popup-window.ts writes launcher-ask.json): one of the app's
 * pages, or the popup. Read once, then deleted; an old note is ignored.
 */
export function takeAsk(dataDir, now = Date.now()) {
  const file = path.join(dataDir, 'launcher-ask.json');
  let a = null;
  try { a = JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
  rmSync(file, { force: true });
  if (!a || !(Math.abs(now - a.at) < 60_000)) return null;
  if (a.popup === true) return a.voice === true ? { popup: true, voice: true } : { popup: true };
  return typeof a.page === 'string' && /^\/(?!\/)[\x21-\x7e]{0,200}$/.test(a.page) ? { page: a.page } : null;
}

/** NeuroClaw's name and icon in the dock and the app menu, for a copy no package installed (scripts/desktop-entry.mjs). */
async function nameInDock(home) {
  try {
    const { syncDesktopEntry } = await import(pathToFileURL(path.join(HERE, 'desktop-entry.mjs')).href);
    const { renderIconPng } = await import(pathToFileURL(path.join(home, 'dist', 'interface', 'platform', 'icon.js')).href);
    const appHome = process.env.NEUROCLAW_APP_HOME ? path.resolve(process.env.NEUROCLAW_APP_HOME) : null;
    syncDesktopEntry({ node: process.execPath, launcher: fileURLToPath(import.meta.url), appHome, renderIcon: renderIconPng, log });
  } catch (e) { log(`app menu entry: not available (${e.message})`); }
}

/** The app window: the engine on a pipe, the window as a native program, this process in between. */
async function runWindow({ home, dataDir, logFile, port, hostIsParent, shape = windowShape([]) }) {
  const T = await import(pathToFileURL(path.join(home, 'dist', 'interface', 'platform', 'embedded-transport.js')).href);
  const pidFile = path.join(dataDir, `${shape.instance}.json`);
  try {
    const old = JSON.parse(readFileSync(pidFile, 'utf8'));
    if (old.launcherPid && old.launcherPid !== process.pid) {
      try {
        process.kill(old.launcherPid, 0);
        // The open one may be hidden in the top bar (started at sign-in, or closed into the icon): bring its window up.
        // Only a launcher that says it listens for this gets the signal (with no listener SIGUSR2 would end it).
        if (old.show === 'SIGUSR2' && !shape.hidden) { try { process.kill(old.launcherPid, 'SIGUSR2'); } catch { /* gone */ } }
        log('NeuroClaw is already open.');
        return;
      } catch { /* stale */ }
    }
  } catch { /* none */ }

  let host = null;
  let hostIn; let hostOut; // where lines for the window go / where the window's lines come from
  if (hostIsParent) { hostIn = process.stdout; hostOut = process.stdin; }
  else {
    const exe = windowHostPath();
    // Windows has no native window program yet (docs/PLATFORMS.md), so it keeps showing the app in Edge's or Chrome's
    // app window over the loopback server, exactly as before. It says so.
    if (!exe && TERMINAL_FALLBACK) { log('No window program for this system: using the terminal interface instead (no browser).'); return 'terminal'; }
    if (!exe && process.platform === 'win32') { log('No native window for Windows yet: opening the app in Edge or Chrome\'s app window over the loopback server.'); return 'legacy'; }
    if (!exe) return fatalWindow('This copy of NeuroClaw has no window program for this system, so it cannot open its window.', logFile);
    // Before the window opens, so the dock knows its name and icon from the first moment.
    if (process.platform === 'linux') await nameInDock(home);
    host = spawn(exe, shape.hostArgs, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: false });
    host.on('error', (e) => { if (!TERMINAL_FALLBACK) fatalWindow(`The window could not be started: ${e.message}`, logFile); });
    hostIn = host.stdin; hostOut = host.stdout;
    hostIn.on('error', () => { /* the window closed */ });
    host.stderr.on('data', (d) => { try { writeFileSync(logFile, d, { flag: 'a' }); } catch { /* the log is best effort */ } });
  }
  // Listened for from the moment it starts: a window that closes while the menu bar icon or the port check below is still
  // being waited on (no web view: it is gone in milliseconds) would otherwise be missed, and the launcher would hang.
  const windowClosed = host ? new Promise((r) => { host.on('exit', (code) => r(code)); host.on('error', () => r(-1)); }) : new Promise((r) => { hostOut.on('end', () => r(0)); hostOut.on('close', () => r(0)); });
  const toWindow = (line) => { if (!hostIn.destroyed) hostIn.write(`${line}\n`); };
  // A page asked for from the popup while no window was open yet: go there once this one is up.
  const goAsked = () => { const a = shape.instance === 'launcher' ? takeAsk(dataDir) : null; if (a?.page) toWindow(`GO ${b64(a.page)}`); };

  // An engine of our own, or the web server AI OS mode already keeps.
  let engine = null; let serveAttached = null; let stopping = false; let engineReady = false;
  // The launcher's own requests to the engine (the menu bar icon's status) and the tray's popup window share the
  // engine with the main window; their ids sit far above the window's (which count up from 1) and are mapped back.
  const own = ownRequests(T, (line) => {
    if (serveAttached) serveAttached(line).then((answer) => own.take(answer));
    else if (engine && !engine.stdin.destroyed) engine.stdin.write(`${line}\n`);
  });
  const tray = (process.platform === 'linux' && !hostIsParent && host && shape.instance === 'launcher')
    ? await menuBarIcon({ dataDir, own, toWindow, stopAll: () => { try { hostIn.end(); } catch { /* gone */ } }, isReady: () => engineReady || !!serveAttached, startedHidden: shape.hidden })
    : { failed() {}, hidden() {}, close() {}, ok: false };
  // Started hidden (at sign-in) with no icon to reach it by: nothing would ever show, so do not run unseen.
  if (shape.hidden && !tray.ok) {
    log('started hidden, but there is no top bar icon here to open it from: not starting.');
    try { hostIn.end(); } catch { /* gone */ }
    try { host?.kill(); } catch { /* gone */ }
    return;
  }
  if ((await probe(port)) === 'neuroclaw') { log(`using the NeuroClaw already running on port ${port}`); serveAttached = attachBackend(port, T); engineReady = true; toWindow('READY'); goAsked(); }
  else {
    try { if (existsSync(logFile) && statSync(logFile).size > 5 * 1024 * 1024) rmSync(logFile); } catch { /* keep appending */ }
    const out = openSync(logFile, 'a');
    engine = spawn(process.execPath, ['dist/interface/main.js', 'embedded'], {
      cwd: home, stdio: ['pipe', 'pipe', out], windowsHide: true, env: { ...process.env, NEUROCLAW_AUTO_UPDATE: '0' },
    });
    closeSync(out);
    engine.stdin.on('error', () => { /* the engine ended */ });
    eachLine(engine.stdout, (line) => {
      if (line === 'READY') engineReady = true;
      if (/^FAILED /.test(line)) tray.failed(Buffer.from(line.slice(7), 'base64').toString('utf8'));
      if (own.take(line)) return; // an answer to the launcher's own status question, or one for the popup
      if (TO_WINDOW.test(line)) toWindow(line);
      if (line === 'READY') goAsked();
    });
    engine.on('exit', (code) => {
      // Just updated and the engine never came up: 75 tells scripts/self-update.mjs to put the version before back.
      if (!stopping && !engineReady && process.env.NEUROCLAW_JUST_UPDATED) { stopping = true; log(`the new version's engine stopped while starting (exit code ${code})`); tray.close(); try { host?.kill(); } catch { /* gone */ } process.exit(75); }
      if (!stopping) { tray.failed(`The engine stopped (exit code ${code}).`); toWindow(`FAILED ${b64(`The engine stopped (exit code ${code}). Details are in ${logFile}`)}`); } });
    log(`engine started (pid ${engine.pid}), no network port`);
  }
  writeFileSync(pidFile, JSON.stringify({ launcherPid: process.pid, enginePid: engine?.pid ?? null, at: new Date().toISOString(), ...(tray.show ? { show: 'SIGUSR2', popup: true } : {}) }));
  // Opening NeuroClaw again (the app menu, Ctrl+Alt+N) while this one is hidden in the top bar shows this window.
  // With a note from the engine it shows that page, or the popup alone (interface/popup-window.ts).
  if (tray.show) process.on('SIGUSR2', () => {
    const a = takeAsk(dataDir);
    if (a?.popup) { tray.popup(a.voice === true); return; }
    tray.show();
    if (a?.page) toWindow(`GO ${b64(a.page)}`);
  });

  eachLine(hostOut, (line) => {
    if (line === 'HIDDEN') { tray.hidden(true); return; }
    if (!TO_ENGINE.test(line)) return;
    if (serveAttached) serveAttached(line).then(toWindow);
    else if (engine && !engine.stdin.destroyed) engine.stdin.write(`${line}\n`);
  });

  const stopEngine = () => {
    stopping = true;
    rmSync(pidFile, { force: true });
    if (!engine || engine.exitCode !== null) return;
    try { engine.stdin.end(); } catch { /* gone */ }
    setTimeout(() => { try { engine.kill(); } catch { /* gone */ } }, 8000).unref();
  };
  process.on('SIGTERM', () => { stopEngine(); setTimeout(() => process.exit(0), 300); });
  process.on('SIGINT', () => { stopEngine(); setTimeout(() => process.exit(0), 300); });
  process.on('exit', () => { rmSync(pidFile, { force: true }); try { engine?.kill(); } catch { /* gone */ } });

  // The window closing ends the session.
  const code = await windowClosed;
  tray.close();
  // 3 = no GTK/WebKitGTK, 4 = no display, -1 = the program would not start: the terminal instead, when asked for.
  if (host && TERMINAL_FALLBACK && (code === 3 || code === 4 || code === -1)) {
    stopEngine();
    await new Promise((r) => (engine && engine.exitCode === null ? engine.once('exit', r) : r()));
    log(code === 3 ? 'No system web view (WebKitGTK) for a window: using the terminal interface instead. For the window, install libwebkit2gtk-4.1-0.'
      : code === 4 ? 'No display to open a window on: using the terminal interface instead.'
        : 'The window program would not start: using the terminal interface instead.');
    return 'terminal';
  }
  if (code === 3 && host) { stopEngine(); return fatalWindow('NeuroClaw needs the system web view to draw its window, and it was not found. On Linux that is WebKitGTK (package libwebkit2gtk-4.1-0 on Debian and Ubuntu). Install it from your system, then open NeuroClaw again.', logFile); }
  stopEngine();
  await new Promise((r) => (engine && engine.exitCode === null ? engine.once('exit', r) : r()));
}

function fatalWindow(reason, logFile) {
  console.error(`[neuroclaw] ${reason}`);
  try { writeFileSync(logFile, `${new Date().toISOString()} ${reason}\n`, { flag: 'a' }); } catch { /* best effort */ }
  tellUser('NeuroClaw could not open', `${reason}\n\nDetails: ${logFile}`);
  process.exitCode = 1;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help')) { console.log('neuroclaw [--embedded] [--no-window] [--terminal] [--browser] [--stop] [--port <n>] [--page </path>] [--size <W>x<H>] [--keep-above] [--fullscreen] [--undecorated] [--title <t>] [--hidden]'); return; }
  const dataDir = process.env.CORONA_DATA_DIR || path.join(homedir(), '.neuroclaw');
  mkdirSync(path.join(dataDir, 'logs'), { recursive: true });
  const pidFile = path.join(dataDir, 'launcher.json');
  if (args.includes('--stop')) {
    try { const j = JSON.parse(readFileSync(pidFile, 'utf8')); process.kill(j.launcherPid ?? j.serverPid); log('stopped', j.launcherPid ?? j.serverPid); } catch { log('nothing started by the launcher is running'); }
    rmSync(pidFile, { force: true });
    return;
  }
  const noWindow = args.includes('--no-window');
  const portArg = args.indexOf('--port');
  let port = Number(portArg >= 0 ? args[portArg + 1] : process.env.PORT) || DEFAULT_PORT;

  // 1. The app copy.
  const payload = path.resolve(HERE, '..');
  const home = process.env.NEUROCLAW_APP_HOME || appHomeDir();
  const { syncAppHome } = await import(pathToFileURL(path.join(HERE, 'release', 'app-home.mjs')).href);
  const logFile = path.join(dataDir, 'logs', 'server.log');
  // Running straight from the source tree (`node --run app`: NEUROCLAW_APP_HOME is the repo itself) there is nothing to
  // copy, and copying a folder onto itself would only delete and recreate dist/.
  if (path.resolve(home) === path.resolve(payload)) {
    log(`running from the source tree in ${home}`);
    // Its own updates (scripts/self-update.mjs): switch to a new version that was prepared earlier, then keep looking
    // for the next one while the window is open. Only for the main window, and never the reason a start fails.
    if (!noWindow && !args.includes('--embedded') && windowShape(args).instance === 'launcher') {
      const updates = await import(pathToFileURL(path.join(HERE, 'self-update.mjs')).href).catch(() => null);
      const switched = await updates?.applyReady({ root: home, dataDir, port, log }).catch((e) => { log(`update: ${e.message}`); return false; });
      if (switched) { process.exitCode = await updates.handOver({ root: home, dataDir, script: fileURLToPath(import.meta.url), args, log }); return; }
      try { updates?.keepChecking({ root: home, dataDir }); } catch (e) { log(`update: ${e.message}`); }
    }
  } else {
    let sync;
    try { sync = syncAppHome({ payloadDir: payload, homeDir: home }); }
    catch (e) { return fatal(`Could not prepare the app's folder (${home}): ${e.message}`, logFile, noWindow); }
    log(`app ${sync.version} ${sync.action} in ${home}`);
  }

  // The macOS app is the window: it speaks the line protocol on this process's stdin and stdout.
  if (args.includes('--embedded')) { await runWindow({ home, dataDir, logFile, port, hostIsParent: true }); return; }
  if (args.includes('--terminal') || process.env.NEUROCLAW_WINDOW === 'terminal') { await runTerminal(home); return; }
  // The app's own window (the default): the engine on a pipe, no port, no browser.
  const wantsBrowser = args.includes('--browser') || process.env.NEUROCLAW_WINDOW === 'browser';
  if (!noWindow && !wantsBrowser) {
    const r = await runWindow({ home, dataDir, logFile, port, hostIsParent: false, shape: windowShape(args) });
    if (r === 'terminal') { await runTerminal(home); return; }
    if (r !== 'legacy') return;
  }

  // 2. Attach to a running server, or start one.
  let child = null;
  const state = await probe(port);
  if (state === 'other') port = await freePort(port + 1);
  if (state !== 'neuroclaw') {
    try { if (existsSync(logFile) && statSync(logFile).size > 5 * 1024 * 1024) rmSync(logFile); } catch { /* keep appending */ }
    const out = openSync(logFile, 'a');
    child = spawn(process.execPath, ['dist/interface/main.js', 'web', String(port)], {
      cwd: home, stdio: ['ignore', out, out], windowsHide: true,
      env: { ...process.env, NEUROCLAW_AUTO_UPDATE: '0', PORT: String(port) },
    });
    closeSync(out);
    let exited = null;
    child.on('exit', (code) => { exited = code; });
    writeFileSync(pidFile, JSON.stringify({ serverPid: child.pid, port, at: new Date().toISOString() }));
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline && exited === null && (await probe(port)) !== 'neuroclaw') await new Promise((r) => setTimeout(r, 400));
    if ((await probe(port)) !== 'neuroclaw') {
      return fatal(exited !== null ? `The engine stopped right after starting (exit code ${exited}).` : 'The engine did not answer within 90 seconds.', logFile, noWindow);
    }
    log(`engine started on port ${port} (pid ${child.pid})`);
  } else {
    log(`using the NeuroClaw already running on port ${port}`);
  }
  const url = `http://127.0.0.1:${port}/`;
  const stopServer = () => { if (child && !process.env.NEUROCLAW_KEEP_RUNNING) { try { child.kill(); } catch { /* gone */ } rmSync(pidFile, { force: true }); } };
  process.on('SIGTERM', () => { stopServer(); process.exit(0); });
  process.on('SIGINT', () => { stopServer(); process.exit(0); });
  process.on('exit', stopServer);

  // 3. The window (browser mode: a Chromium-based browser's app window, or your default browser).
  if (noWindow) { console.log(`READY ${url}`); await new Promise(() => {}); return; }
  const browser = findBrowser();
  if (!browser) {
    openDefault(url);
    log('no Chromium-based browser found for an app window; opened your default browser. The engine keeps running; run "neuroclaw --stop" to stop it.');
    if (child) child.unref();
    process.removeAllListeners('exit');
    return;
  }
  const profile = path.join(dataDir, 'browser-profile');
  mkdirSync(profile, { recursive: true });
  const { cmd, args: cargs } = windowCommand(browser, url, profile);
  const win = spawn(cmd, cargs, { stdio: 'ignore' });
  win.on('error', (e) => log('could not open a window:', e.message));
  // 4. The window closing ends the session.
  await new Promise((r) => win.on('exit', r));
  stopServer();
}

/**
 * The app in this terminal: no window, no port, no browser. The app's chat (interface/chat-terminal.ts), since the
 * window it stands in for is a chat; NEUROCLAW_TERMINAL=workbench gives the coding workbench (interface/workbench/tui.ts).
 */
async function runTerminal(home) {
  const which = process.env.NEUROCLAW_TERMINAL === 'workbench' ? 'tui' : 'chat';
  const tui = spawn(process.execPath, ['dist/interface/main.js', which], { cwd: home, stdio: 'inherit', env: { ...process.env, NEUROCLAW_AUTO_UPDATE: '0' } });
  const ignore = () => { /* the terminal interface handles Ctrl+C itself */ };
  process.on('SIGINT', ignore);
  process.exitCode = await new Promise((r) => { tui.on('exit', (c) => r(c ?? 0)); tui.on('error', (e) => { log('the terminal interface could not start:', e.message); r(1); }); });
  process.off('SIGINT', ignore);
}

function openDefault(url) {
  if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', detached: true, windowsHide: true }).unref();
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { stdio: 'ignore', detached: true }).unref();
}

function fatal(reason, logFile, noWindow) {
  console.error(`[neuroclaw] ${reason}`);
  if (noWindow) { console.log(`FAILED ${reason}`); process.exitCode = 1; return; }
  // A desktop dialog, never a page in the browser: NeuroClaw does not lean on a browser to tell you it failed
  // (AGENTS.md, "NO BROWSER").
  tellUser('NeuroClaw could not start', `${reason}\n\nDetails: ${logFile}`);
  process.exitCode = 1;
}

// Compare real paths: Node gives import.meta.url with symlinks resolved, so started through a symlinked folder
// (macOS's /var -> /private/var, a linked install) the plain comparison was false and the script silently did nothing.
const realOrSame = (p) => { try { return realpathSync(p); } catch { return path.resolve(p); } };
if (process.argv[1] && realOrSame(process.argv[1]) === realOrSame(fileURLToPath(import.meta.url))) {
  // `sudo neuroclaw`: run as the person who typed sudo, never as root (scripts/sudo-drop.mjs).
  const sudo = await import('./sudo-drop.mjs').catch(() => null);
  sudo?.dropSudo(fileURLToPath(import.meta.url), process.argv.slice(2), '[neuroclaw]');
  main().catch((e) => { console.error('[neuroclaw] failed:', e); process.exit(1); });
}
