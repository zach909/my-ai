import http from 'node:http';
import { reportError } from '../plugin_manager/observe.js';
import crypto from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { homedir } from 'node:os';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { NeuroclawRunner } from './runner.js';
import { AppLauncher } from './app-launcher.js';
import { EncryptionManager } from './encryption.js';
import { ChatHistoryStore } from '../models && skills/core/chat-history-store.js';
import type { NetworkStateSnapshot } from '../models && skills/core/onebrain.js';
import { injectAmbient, isAmbientRoute, isPwaRoute } from './ambient.js';
import { BrowserPlugin } from '../plugins/browser.js';
import { OsButtonStore } from '../models && skills/core/os-buttons.js';
import { VisualAppStore } from '../models && skills/core/visual-apps.js';
import { configFile } from './platform/app-paths.js';
import { runForPerson } from '../models && skills/core/ai-lane.js';
import { createServerHost, type ServerRouteContext } from './server-plugins.js';
import { sendBody } from './http-compress.js';
import { Readable } from 'node:stream';
import { CapturedResponse } from './captured-response.js';
import { HttpClientError, assertJsonContentType, isAuthPublicRoute, parseJsonBody, statusForError } from './server-kit.js';

export { HttpClientError, assertJsonContentType, isAuthPublicRoute, isSharedChatPublicRoute, isStorePublicRoute, isWikiPublicRoute, parseJsonBody, resolveDashboardFile, statusForError } from './server-kit.js';
import type { PluginHost } from '../plugin_manager/host.js';
import { type Ledgers } from './self-improvement-data.js';
import { withTimeout, runFolderSweep } from './commons-routes.js';
import { getAccounts, resolveWho, userMayReach, USER_COOKIE } from '../models && skills/core/accounts.js';
import { agentAlive } from '../models && skills/core/agent-profile.js';
import { recordEvent, standing, watchDecoy, watchHoneypot } from '../models && skills/core/danger-protocol.js';
import { ANONYMOUS, OWNER, dataDir, runAs, runAutonomously, who } from '../models && skills/core/user-context.js';
import { sharedToolGate } from '../models && skills/core/tool-safety.js';
import { titleGroupsWithAgent } from '../models && skills/core/agent-organizer.js';
import { cleanAppLines, openBrain } from '../models && skills/core/open-model/open-brain.js';
import { sharedSettings } from './platform/settings-store.js';
import { NAME_QUIET_MS, mergeAlikeChats, nameChats, type AskModel } from '../models && skills/core/chat-tidy.js';
import { getRemoteAccessStore, readCookie, SESSION_COOKIE } from '../models && skills/core/remote-access.js';
import { graftNetSkill, type SkillNeuron } from '../models && skills/core/net-skill-graft.js';
import { activeSkinCss } from './workbench/extensions.js';
import { type ImproveResult } from './workbench/self-improve.js';

type PyTorchTrainResult =
  { ok: true; torchVersion: string; epochsRun: number; converged: boolean; sampleLosses: number[]; sampleConverged: boolean[]; W: number[][]; b: number[][] }
  | { ok: false; error: string };

/**
 * Keeps exactly one `extension-builder/pytorch_trainer.py` subprocess alive
 * for the life of the server instead of spawning (and re-importing torch
 * in) a fresh one per request. `import torch` alone costs ~2s and a cold
 * python3+numpy+torch startup runs 4-25s depending on disk cache state --
 * dominating every single training call if paid per-request. Paying it once
 * here turns every call after the first into single-digit milliseconds
 * (the actual gradient descent), confirmed by timing the same spec run
 * three times through one persistent process vs. three fresh spawns.
 *
 * Protocol: one JSON object per line in on stdin, one JSON object per line
 * back on stdout, in request order -- see pytorch_trainer.py's own header
 * comment. Requests are queued and answered strictly FIFO (matches the
 * script's own single-threaded, line-at-a-time loop), so concurrent calls
 * to send() are safe: each just waits its turn in `pending`.
 */
class PyTorchTrainerWorker {
  private child: ChildProcessWithoutNullStreams | null = null;
  private pending: Array<{ resolve: (r: PyTorchTrainResult) => void }> = [];
  private stdoutBuf = '';
  private stderrBuf = '';
  // Serializes concurrent ensureSpawned() calls -- without this, two
  // requests racing in before the first spawn resolves would each see
  // `this.child === null` and spawn a second orphaned python3 process.
  private spawning: Promise<ChildProcessWithoutNullStreams | { error: string }> | null = null;

  private ensureSpawned(scriptPath: string): Promise<ChildProcessWithoutNullStreams | { error: string }> {
    if (this.child) return Promise.resolve(this.child);
    if (!this.spawning) {
      this.spawning = this.doSpawn(scriptPath).finally(() => { this.spawning = null; });
    }
    return this.spawning;
  }

  private async doSpawn(scriptPath: string): Promise<ChildProcessWithoutNullStreams | { error: string }> {
    let child: ChildProcessWithoutNullStreams;
    try {
      // Deferred import, not a top-level one: keeps `node:child_process`
      // (and the subprocess it can spawn) out of any code path that
      // doesn't actually use this optional backend.
      const { spawn } = await import('node:child_process');
      child = spawn('python3', [scriptPath], { stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (err) {
      return { error: `could not launch python3: ${err instanceof Error ? err.message : String(err)}` };
    }
    child.stdout.on('data', (d: Buffer) => this.onStdout(d));
    child.stderr.on('data', (d: Buffer) => { this.stderrBuf += d; });
    const onDown = (detail: string) => {
      // The process is gone (crashed, killed, or python3/torch missing) --
      // fail every request still waiting on it and drop the reference so
      // the next call respawns fresh instead of writing into a dead pipe.
      const err: PyTorchTrainResult = { ok: false, error: detail };
      const waiting = this.pending;
      this.pending = [];
      this.child = null;
      for (const p of waiting) p.resolve(err);
    };
    child.on('error', (err) => onDown(`python3 not available: ${err.message}`));
    child.on('exit', (code, signal) => {
      if (this.pending.length > 0) {
        onDown(this.stderrBuf.trim() || `pytorch_trainer.py exited (code=${code}, signal=${signal})`);
      } else {
        this.child = null;
      }
    });
    this.child = child;
    return child;
  }

  private onStdout(chunk: Buffer): void {
    this.stdoutBuf += chunk;
    let nl: number;
    while ((nl = this.stdoutBuf.indexOf('\n')) !== -1) {
      const line = this.stdoutBuf.slice(0, nl).trim();
      this.stdoutBuf = this.stdoutBuf.slice(nl + 1);
      if (!line) continue;
      const next = this.pending.shift();
      if (!next) continue; // stray output with nothing waiting on it
      try {
        next.resolve(JSON.parse(line));
      } catch {
        next.resolve({ ok: false, error: `could not parse pytorch_trainer.py output: ${line}` });
      }
    }
  }

  async send(scriptPath: string, spec: unknown): Promise<PyTorchTrainResult> {
    const child = await this.ensureSpawned(scriptPath);
    if (!('stdin' in child)) return { ok: false, error: child.error };
    return new Promise<PyTorchTrainResult>((resolve) => {
      this.pending.push({ resolve });
      child.stdin.write(JSON.stringify(spec) + '\n');
    });
  }

  /** Called from WebServer.stop() so a stopped server doesn't leave an orphaned python3 process behind. */
  shutdown(): void {
    this.child?.stdin.end();
    this.child?.kill();
    this.child = null;
    const err: PyTorchTrainResult = { ok: false, error: 'server is shutting down' };
    for (const p of this.pending) p.resolve(err);
    this.pending = [];
  }
}

/**
 * Manual on/off switch for scripts/self-improve.mjs (the RSI loop) from the
 * UI. "add start RSI server button in experiments": `node --run server`
 * (scripts/server.mjs) already launches this loop automatically, but that
 * is only one way this backend gets started -- the desktop app spawns
 * `dist/interface/main.js web <port>` directly (see desktop-app/src/main/
 * main.js) and never touches server.mjs at all, so on the desktop app (or
 * any other launch path outside `node --run server`) the RSI loop never runs
 * unless something starts it explicitly. This is that explicit start.
 *
 * One process at a time: self-improve.mjs owns a single on-disk scoreboard
 * (extension-builder/self-improvement-scoreboard.json) it isn't written to
 * expect two writers racing on, so start() is a no-op while one is already
 * running rather than spawning a second.
 */
export class SelfImprovementServerManager {
  private child: ChildProcessWithoutNullStreams | null = null;
  private startedAt: string | null = null;
  private lastExit: { code: number | null; signal: string | null; at: string } | null = null;

  /** @param scriptPath Injectable for tests -- defaults to the real RSI loop. */
  constructor(private readonly scriptPath: string = path.join(process.cwd(), 'scripts', 'self-improve.mjs')) {}

  status(): { running: boolean; pid: number | null; startedAt: string | null; lastExit: { code: number | null; signal: string | null; at: string } | null } {
    return {
      running: this.child !== null,
      pid: this.child?.pid ?? null,
      startedAt: this.startedAt,
      lastExit: this.lastExit,
    };
  }

  async start(): Promise<{ ok: true; pid: number } | { ok: false; error: string }> {
    if (this.child) return { ok: false, error: 'already running' };
    let child: ChildProcessWithoutNullStreams;
    try {
      // Deferred import, matching PyTorchTrainerWorker above -- keeps
      // node:child_process out of any code path that never starts this loop.
      const { spawn } = await import('node:child_process');
      // process.execPath, not a bare 'node': the same reasoning main.js
      // uses for its own backend spawn -- works even on a machine where
      // 'node' isn't on PATH but this process itself is clearly running.
      child = spawn(process.execPath, [this.scriptPath], { cwd: process.cwd(), stdio: 'ignore', env: process.env }) as ChildProcessWithoutNullStreams;
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    if (!child.pid) {
      return { ok: false, error: 'spawn did not return a pid' };
    }
    child.on('exit', (code, signal) => {
      this.lastExit = { code, signal, at: new Date().toISOString() };
      this.child = null;
    });
    child.on('error', (err) => {
      this.lastExit = { code: null, signal: null, at: new Date().toISOString() };
      this.child = null;
      // Surfaced only via status()'s lastExit -- there is no request still
      // waiting on this the way PyTorchTrainerWorker's pending queue has one.
      void err;
    });
    this.child = child;
    this.startedAt = new Date().toISOString();
    return { ok: true, pid: child.pid };
  }

  stop(): { ok: true } | { ok: false; error: string } {
    if (!this.child) return { ok: false, error: 'not running' };
    this.child.kill('SIGTERM');
    return { ok: true };
  }

  /** Called from WebServer.stop() so a stopped server doesn't leave an orphaned self-improve.mjs behind. */
  shutdown(): void {
    this.child?.kill();
    this.child = null;
  }
}

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

/**
 * A single password check, kept only in memory for the lifetime of one
 * running server process -- never written to disk, never persisted across
 * restarts. Compares with crypto.timingSafeEqual over a PBKDF2 hash (a
 * per-instance random salt) rather than comparing plaintext directly.
 */
class PasswordLock {
  private hash: Buffer | null = null;
  private salt: Buffer | null = null;
  private readonly encryption = new EncryptionManager();

  async set(password: string): Promise<void> {
    this.salt = crypto.randomBytes(16);
    this.hash = await this.encryption.hashPassword(password, this.salt);
  }

  get required(): boolean {
    return this.hash !== null;
  }

  async check(suppliedPassword: string): Promise<boolean> {
    if (!this.required) return true;
    const suppliedHash = await this.encryption.hashPassword(suppliedPassword || ' ', this.salt!).catch(() => null);
    if (!suppliedHash || suppliedHash.length !== this.hash!.length) return false;
    return crypto.timingSafeEqual(suppliedHash, this.hash!);
  }
}

export class WebServer {
  runner: NeuroclawRunner;
  launcher: AppLauncher;
  private server: http.Server | null = null;
  improving: Promise<void> | null = null;
  lastImprove: ImproveResult | null = null;
  improveLog: string[] = [];
  port = 0;
  /** True when the app window talks to this server through a pipe (interface/platform/embedded-transport.ts) and no port is open. */
  embedded = false;
  private loopbackStart: Promise<number> | null = null;
  /** Apps made from visuals (models && skills/core/visual-apps.ts). Saved on this device; a launcher is written only after a preview is approved. */
  visualApps = new VisualAppStore();
  /** Prompt buttons kept on this computer (app menu, desktop). Saved here; a launcher is written only after the owner approves the exact file. */
  osButtons = new OsButtonStore();
  sourceBrowser: BrowserPlugin | null = null;
  // Set only when start() is given a non-localhost host and a password --
  // see start()'s doc comment for why binding remotely without one is refused.
  readonly remoteAccessLock = new PasswordLock();
  /**
   * The password someone can set from the interface and use to log in from
   * another device, stored (hashed) so it survives a restart. Independent of
   * remoteAccessLock, which is the process-lifetime NEUROCLAW_WEB_PASSWORD and
   * stays exactly as it was -- either one being satisfied is enough.
   */
  readonly remoteAccess = getRemoteAccessStore();
  /**
   * True when this server is bound somewhere remote and has no password of any
   * kind yet. Nothing but the setup page answers while this is true: it is the
   * state between "reachable" and "claimed", and it ends the moment someone
   * sets a password.
   */
  setupOnly = false;
  /** The route plugins (interface/server-plugins.ts). Started once, by the first request or by start(). */
  private hostInstance: PluginHost<ServerRouteContext> | null = null;
  /** The one plugin host: what the server does at start (phase "boot") and what it answers (phase "request"). */
  private pluginHost(): PluginHost<ServerRouteContext> {
    return this.hostInstance ??= createServerHost(undefined, m => console.warn(`[plugins] ${m}`), this);
  }
  /** Every address and start-up job, and which of the two it is. */
  hostedPlugins(): Array<{ id: string; phase: string }> { return this.pluginHost().status().map(p => ({ id: p.id, phase: p.phase })); }
  private routePluginHost: Promise<PluginHost<ServerRouteContext>> | null = null;
  private routeHost(): Promise<PluginHost<ServerRouteContext>> {
    if (!this.routePluginHost) {
      const host = this.pluginHost();
      this.routePluginHost = host.startAll('request').then(() => host, err => {
        // A broken plugin set must not take the server down with it; what did start still answers.
        console.warn('[plugins] could not start every plugin:', err instanceof Error ? err.message : err);
        return host;
      });
    }
    return this.routePluginHost;
  }
  // Independent of remoteAccessLock: gates only /api/chat-groups/* (and the
  // /app/chat-groups page's own login prompt), even over an already-trusted
  // localhost connection -- set via NEUROCLAW_CHAT_GROUPS_PASSWORD.
  readonly chatGroupsLock = new PasswordLock();
  private readonly ownerChatHistory = new ChatHistoryStore();
  private readonly userChatHistories = new Map<string, ChatHistoryStore>();

  /**
   * The chat history of whoever this request is for. The owner and the admin use
   * the original store; everyone else has their own folder, so nobody can read
   * anyone else's chats. Not logged in has none.
   */
  get chatHistory(): ChatHistoryStore {
    const w = who();
    if (w.kind === 'anonymous') throw new Error('Not logged in.');
    if (w.kind === 'user' && w.role !== 'admin') {
      let store = this.userChatHistories.get(w.id);
      if (!store) {
        store = new ChatHistoryStore(path.join(dataDir(), 'chat-history'));
        this.userChatHistories.set(w.id, store);
      }
      return store;
    }
    return this.ownerChatHistory;
  }

  /**
   * Where a stopped run leaves what every neuron and every connection was.
   *
   * On disk as well as in the archive, because the archive goes back to
   * whoever asked and the point of saving state is that the NEXT run can pick
   * it up -- including a next run in a different process, after the machine
   * was turned off.
   */
  private networkStatePath(): string {
    return configFile('network-state.json').write;
  }

  /** Returns how many neurons' worth of state was written. */
  async saveNetworkState(snapshot: unknown): Promise<number> {
    const { writeJsonAtomic } = await import('../models && skills/core/atomic-write.js');
    writeJsonAtomic(this.networkStatePath(), snapshot);
    return (snapshot as { shape?: { neurons?: number } } | null)?.shape?.neurons ?? 0;
  }

  /**
   * The last saved state, or null. A missing or unreadable file is "nothing to
   * resume", not an error: the first run on a machine has no predecessor, and
   * a corrupt one is better started clean than half-restored.
   */
  async readSavedNetworkState(): Promise<NetworkStateSnapshot | null> {
    try {
      const file = configFile('network-state.json').read;
      if (!existsSync(file)) return null;
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as NetworkStateSnapshot | null;
      if (!parsed || typeof parsed !== 'object' || !parsed.shape) return null;
      return parsed;
    } catch {
      return null;
    }
  }
  // Lazily spawned on first POST /api/extension/train-pytorch call, then
  // reused for the life of this server -- see PyTorchTrainerWorker's own
  // doc comment for why (torch import cost dominates a per-request spawn).
  readonly pytorchWorker = new PyTorchTrainerWorker();
  // Off by default -- see SelfImprovementServerManager's doc comment.
  // Started only by an explicit POST /api/self-improvement/server/start
  // (the Experiments page's "Start RSI Server" button).
  readonly selfImprovementServer = new SelfImprovementServerManager();
  // Set once by loadSavedExtensions() during start() -- surfaced via
  // GET /api/status so "did the runner actually pick up my trained
  // network on this boot" is observable, not just assumed.
  /** Chat turns being worked on right now: /api/thinking, for the top bar icon's thinking frames. */
  thinkingTurns = 0;
  /** The Neurons dial of the latest chat turn (0 for Instant): which Platonic solid the top bar icon turns. */
  thinkingNeurons = 50;
  loadedExtensions: { files: number; remembered: number; graftedNeurons: number } = { files: 0, remembered: 0, graftedNeurons: 0 };

  constructor(runner: NeuroclawRunner, launcher?: AppLauncher) {
    this.runner = runner;
    this.launcher = launcher ?? new AppLauncher();
  }

  /**
   * Start the server. `host` defaults to loopback-only, matching every prior
   * version of this file -- passing anything else exposes the AI's full
   * capabilities (terminal-adjacent app launching, file/extension writes,
   * ...) to the local network, so that path requires `password` and gates
   * every request behind HTTP Basic Auth. Binding remotely with no password
   * is refused outright rather than silently serving unauthenticated.
   */
  async start(port: number = 3000, host: string = '127.0.0.1', password?: string, options: { listen?: boolean } = {}): Promise<void> {
    if (this.server) throw new Error('Web server already running');
    this.port = port;
    this.embedded = options.listen === false;
    const isLocal = LOCAL_HOSTS.has(host);
    if (!isLocal) {
      if (password) {
        await this.remoteAccessLock.set(password);
      } else if (!this.remoteAccess.isSet()) {
        // No password anywhere. This used to refuse to bind, which is safe and
        // also makes setting one from another device impossible -- the page
        // that would let you is behind the port that will not open.
        //
        // So it binds, and serves exactly one thing: the setup page. Every
        // other route is refused until a password exists, and setting the
        // first one from off the machine needs the code printed right below,
        // which only someone looking at this console can see. Reachable, and
        // still not open.
        this.setupOnly = true;
        console.log(
          `\nNeuroclaw is bound to ${host}:${port} with no password set yet.\n` +
          `Open http://<this machine>:${port}/login and enter this setup code:\n\n` +
          `    ${this.remoteAccess.firstTimeSetupCode}\n\n` +
          `Until a password is set, nothing else on this server will answer.\n`
        );
      }
    }
    // Every start-up job is a plugin: boot-plugins.ts. A critical one that fails throws from here.
    await this.pluginHost().startAll('boot');
    return new Promise<void>((resolve, reject) => {
      // No .catch() here used to mean one throwing request ended the whole process.
      this.server = http.createServer((req, res) => {
        this.handleRequest(req, res).catch((err) => {
          if (!res.headersSent) this.sendError(res, err);
          else res.end();
        });
      });
      // The desktop app's own window: requests arrive through serveEmbedded(), so no port is opened.
      if (options.listen === false) { resolve(); return; }
      this.server.listen(port, host, () => resolve());
      this.server.on('error', (err: Error) => { this.server = null; reject(err); });
    });
  }

  /**
   * Hand one connection to the HTTP server without a network socket. The desktop app's window sends each request
   * through a pipe (interface/platform/embedded-transport.ts) and the server parses and answers it exactly as it
   * would on a port, so every route, gate and limit applies unchanged.
   */
  serveEmbedded(connection: import('node:stream').Duplex): void {
    if (!this.server) throw new Error('Server not running');
    this.server.emit('connection', connection);
  }

  /**
   * The loopback port other programs on this computer can call. Normally the app window needs none. It is opened
   * only when the person places something that calls back into NeuroClaw from outside the window (an OS button or
   * a launcher for a visual app), because that program is a separate process and cannot use the pipe.
   */
  async ensureListening(): Promise<number> {
    if (!this.embedded) return this.port;
    const server = this.server;
    if (!server) throw new Error('Server not running');
    if (server.listening) return (server.address() as { port: number }).port;
    this.loopbackStart ??= new Promise<number>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => { this.port = (server.address() as { port: number }).port; resolve(this.port); });
    }).finally(() => { this.loopbackStart = null; });
    return this.loopbackStart;
  }

  /**
   * Is this request allowed past the blanket remote gate?
   *
   * Three ways in, and any one of them is enough:
   *   - the NEUROCLAW_WEB_PASSWORD given to start(), over HTTP Basic, exactly
   *     as before this file grew a login page;
   *   - a live session cookie, which is what the login page hands out;
   *   - the stored password over HTTP Basic, so scripts and curl can use the
   *     same credential a browser logs in with.
   *
   * With neither lock set -- a plain localhost run -- everything is allowed,
   * which is the behaviour this server has always had on loopback.
   */
  /**
   * Whether the request is logged in, by whoever it turned out to be (see
   * identify()). Not logged in is the only way to fail.
   */
  async isRemotelyAuthorized(_req: http.IncomingMessage): Promise<boolean> {
    return who().kind !== 'anonymous';
  }

  /** Who this request is for: an account's login cookie, or else the older shared-password rules (accounts.ts resolveWho). */
  private async identify(req: http.IncomingMessage) {
    const legacyAllowed = await this.isLegacyAuthorized(req);
    const legacyPasswordSet = this.remoteAccess.isSet() || this.remoteAccessLock.required;
    return resolveWho(getAccounts(), readCookie(req.headers.cookie, USER_COOKIE), legacyAllowed, legacyPasswordSet);
  }

  /** The login that existed before accounts: the shared password, or an open server with none. */
  private async isLegacyAuthorized(req: http.IncomingMessage): Promise<boolean> {
    if (this.remoteAccess.hasSession(readCookie(req.headers.cookie, SESSION_COOKIE))) return true;
    if (this.remoteAccessLock.required) {
      if (await this.isAuthorizedBasic(req, this.remoteAccessLock)) return true;
    }
    if (this.remoteAccess.isSet()) {
      const supplied = this.basicPassword(req);
      if (supplied !== null && await this.remoteAccess.check(supplied)) return true;
      return false;
    }
    // No stored password and no start()-time one: nothing to check against.
    return !this.remoteAccessLock.required;
  }

  /** Whether the request came from the machine this server runs on. */
  isFromThisMachine(req: http.IncomingMessage): boolean {
    const address = req.socket.remoteAddress ?? '';
    // ::ffff:127.0.0.1 is how a v4 loopback connection looks on a v6 socket.
    const bare = address.startsWith('::ffff:') ? address.slice(7) : address;
    return LOCAL_HOSTS.has(bare);
  }

  /** The password half of an `Authorization: Basic ...` header, or null if there is not one. */
  private basicPassword(req: http.IncomingMessage): string | null {
    const match = /^Basic\s+(\S+)$/i.exec(req.headers.authorization ?? '');
    if (!match) return null;
    let decoded: string;
    try {
      decoded = Buffer.from(match[1], 'base64').toString('utf8');
    } catch {
      return null;
    }
    const sep = decoded.indexOf(':');
    return sep === -1 ? decoded : decoded.slice(sep + 1);
  }

  /**
   * The login page: one box on a plain page, and the first thing anyone sees
   * when they open this instance from another device.
   *
   * It is one page doing two jobs, because from the visitor's side they are
   * the same moment. With no password set it is the SETUP page -- pick one,
   * and from off the machine also type the code on the server's console. With
   * one set it is the LOGIN page. It asks /api/auth/status which it is rather
   * than being told, so a page left open through a restart still behaves.
   *
   * Inline styles and script, no build step and nothing fetched from
   * anywhere: this page has to work on an instance whose assets have not been
   * built, and it is the one page that must never depend on the network.
   */
  loginPage(): string {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Neuroclaw</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; min-height:100vh; display:grid; place-items:center;
         background:#0e0e0e; color:#f0f0f0;
         font:15px/1.5 ui-rounded,"SF Pro Rounded",system-ui,-apple-system,"Segoe UI",sans-serif; }
  form { box-sizing:border-box; width:min(360px,90vw); padding:30px; background:rgba(244,244,244,.08);
         border:1px solid rgba(235,235,235,.2); border-radius:32px;
         backdrop-filter:blur(26px) saturate(1.5); -webkit-backdrop-filter:blur(26px) saturate(1.5);
         box-shadow:0 1px 0 rgba(255,255,255,.18) inset, 0 30px 80px rgba(0,0,0,.5), 0 0 90px rgba(168,168,168,.12); }
  h1 { margin:0 0 4px; font-size:19px; }
  p.sub { margin:0 0 20px; color:rgba(240,240,240,.62); font-size:13px; }
  label { display:block; margin:14px 0 6px; font-size:13px; color:rgba(240,240,240,.8); }
  input { width:100%; box-sizing:border-box; padding:11px 18px; font-size:15px;
          background:rgba(15,15,15,.4); color:#f0f0f0; border:1px solid rgba(235,235,235,.2); border-radius:999px; }
  input:focus { outline:none; border-color:rgba(185,185,185,.7); box-shadow:0 0 0 4px rgba(185,185,185,.14); }
  button { width:100%; margin-top:20px; padding:12px; font-size:15px; font-weight:700;
           background:rgba(185,185,185,.16); color:#d8d8d8; border:1px solid rgba(185,185,185,.5); border-radius:999px; cursor:pointer;
           box-shadow:0 1px 0 rgba(229,229,229,.3) inset, 0 8px 22px rgba(168,168,168,.18);
           transition:transform .3s cubic-bezier(.34,1.56,.64,1), background .2s, border-color .2s; }
  button:hover { background:rgba(185,185,185,.28); border-color:rgba(185,185,185,.8); transform:translateY(-2px); }
  button:active { transform:scale(.97); }
  button[disabled] { opacity:.6; cursor:default; }
  .msg { margin-top:14px; font-size:13px; min-height:1.2em; }
  .msg.bad { color:#ff9aa8; }
  .msg.good { color:#8fe3a8; }
  .hidden { display:none; }
</style>
</head>
<body>
<form id="f" autocomplete="on">
  <h1 id="title">Log in</h1>
  <p class="sub" id="sub">This Neuroclaw instance is password protected.</p>

  <div id="setup-code-row" class="hidden">
    <label for="setupCode">Setup code</label>
    <input id="setupCode" name="setupCode" autocomplete="off" spellcheck="false"
           placeholder="shown on the server&#39;s console">
  </div>

  <label for="password" id="passwordLabel">Password</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required>

  <div id="confirm-row" class="hidden">
    <label for="confirm">Confirm password</label>
    <input id="confirm" name="confirm" type="password" autocomplete="new-password">
  </div>

  <button id="go" type="submit">Log in</button>
  <div class="msg" id="msg" role="status" aria-live="polite"></div>
</form>
<script>
  var setting = false;
  var el = function (id) { return document.getElementById(id); };
  function after() {
    var n = new URLSearchParams(location.search).get('next');
    return n && n.charAt(0) === '/' && n.charAt(1) !== '/' && n.charAt(1) !== '\\\\' ? n : '/';
  }
  function say(text, ok) {
    var m = el('msg');
    m.textContent = text;
    m.className = 'msg ' + (ok ? 'good' : 'bad');
  }
  fetch('/api/auth/status').then(function (r) { return r.json(); }).then(function (s) {
    if (s.loggedIn && s.passwordSet) { location.href = after(); return; }
    setting = !s.passwordSet;
    if (!setting) return;
    el('title').textContent = 'Set a password';
    el('sub').textContent = 'Nobody has claimed this instance yet. Pick a password and it is yours -- '
      + 'it is what you will type to reach this from anywhere else. At least '
      + s.minPasswordLength + ' characters.';
    el('go').textContent = 'Set password';
    el('password').setAttribute('autocomplete', 'new-password');
    el('confirm-row').className = '';
    if (s.needsSetupCode) {
      el('setup-code-row').className = '';
      el('sub').textContent += ' Because you are not on the machine itself, it also needs '
        + 'the setup code printed on that machine\u2019s console.';
    }
  }).catch(function () { say('Could not reach the server.', false); });

  el('f').addEventListener('submit', function (event) {
    event.preventDefault();
    var password = el('password').value;
    if (setting && password !== el('confirm').value) { say('The two passwords do not match.', false); return; }
    el('go').disabled = true;
    say('', true);
    var body = setting
      ? { password: password, setupCode: el('setupCode').value }
      : { password: password };
    fetch(setting ? '/api/auth/password' : '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().then(function (data) { return { ok: r.ok, data: data }; });
    }).then(function (result) {
      if (!result.ok) { say(result.data.error || 'That did not work.', false); el('go').disabled = false; return; }
      say(setting ? 'Password set. Opening...' : 'Welcome back.', true);
      location.href = after();
    }).catch(function () {
      say('Could not reach the server.', false);
      el('go').disabled = false;
    });
  });
</script>
</body>
</html>`;
  }

  /** Constant-time check of an incoming `Authorization: Basic ...` header's password against `lock`. */
  async isAuthorizedBasic(req: http.IncomingMessage, lock: PasswordLock): Promise<boolean> {
    if (!lock.required) return true;
    const header = req.headers.authorization ?? '';
    const match = /^Basic\s+(\S+)$/i.exec(header);
    if (!match) return false;
    let decoded: string;
    try {
      decoded = Buffer.from(match[1], 'base64').toString('utf8');
    } catch {
      return false;
    }
    const sep = decoded.indexOf(':');
    const suppliedPassword = sep === -1 ? decoded : decoded.slice(sep + 1);
    return lock.check(suppliedPassword);
  }

  /**
   * Refuse an unauthenticated request.
   *
   * A browser asking for a page gets sent to the login page -- that is the
   * point of having one, and the native Basic-auth box it used to get instead
   * cannot say "set a password" or "here is where the setup code goes".
   * Anything else (fetch, curl, a script) gets the JSON 401 and the Basic
   * challenge it has always got, so nothing that worked before stops working.
   */
  requireAuth(req: http.IncomingMessage, res: http.ServerResponse): void {
    this.setSecurityHeaders(res);
    const wantsHtml = (req.headers.accept ?? '').includes('text/html');
    if (wantsHtml) {
      const next = (req.method ?? 'GET') === 'GET' && (req.url ?? '').startsWith('/') && !(req.url ?? '').startsWith('//')
        ? `?next=${encodeURIComponent(req.url as string)}` : '';
      res.writeHead(302, { Location: `/login${next}` });
      res.end();
      return;
    }
    res.setHeader('WWW-Authenticate', 'Basic realm="Neuroclaw", charset="UTF-8"');
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      error: this.setupOnly ? 'No password is set yet. Open /login to set one.' : 'Authentication required',
      login: '/login',
      passwordSet: this.remoteAccess.isSet(),
    }));
  }

  /**
   * Gate for /api/chat-groups/* specifically, checked via a plain header
   * (not Authorization: Basic -- the chat-groups page shows its own login
   * form rather than the browser's native basic-auth prompt) so it can be
   * locked independently of remoteAccessLock, including over an
   * already-trusted localhost connection.
   */
  async isChatGroupsAuthorized(req: http.IncomingMessage): Promise<boolean> {
    if (!this.chatGroupsLock.required) return true;
    const supplied = req.headers['x-chat-groups-password'];
    if (typeof supplied !== 'string') return false;
    return this.chatGroupsLock.check(supplied);
  }

  requireChatGroupsAuth(res: http.ServerResponse): void {
    this.setSecurityHeaders(res);
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Chat groups password required' }));
  }

  async stop(): Promise<void> {
    if (!this.server) throw new Error('Server not running');
    this.pytorchWorker.shutdown();
    this.selfImprovementServer.shutdown();
    const host = this.hostInstance;
    if (host) {
      await this.routePluginHost?.catch(() => undefined);
      this.routePluginHost = null;
      this.hostInstance = null;
      await host.stopAll().catch(() => undefined);
    }
    return new Promise<void>((resolve) => {
      this.server?.close(() => { this.server = null; resolve(); });
    });
  }

  getPort(): number { return this.port; }

  /**
   * What the mesh currently expects the user to say next (ContinuousLearner.currentPrediction), as a prediction record's
   * input, or null if it has none or cannot be asked quickly. Never throws and never waits long: the reply does not depend on it.
   */
  async currentNextMessageGuess(): Promise<{ predicted: string; source: 'mesh' } | null> {
    try {
      const guess = await Promise.race([
        (async () => (await (await import('../src/index.js')).getNeuroclawSystem()).continuousLearner.currentPrediction())(),
        new Promise<null>(resolve => setTimeout(() => resolve(null), 2000)),
      ]);
      return typeof guess === 'string' ? { predicted: guess, source: 'mesh' } : null;
    } catch {
      return null;
    }
  }

  setSecurityHeaders(res: http.ServerResponse): void {
    // Security: Restricted CORS and standard security headers
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    // img-src and media-src add only data: and blob: (the voice orb plays a reply's audio file from a blob and casts its picture
    // from a data: address). Nothing is fetched from outside; everything else still falls back to 'self'.
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:;");
  }

  sendJson(res: http.ServerResponse, data: unknown, statusCode = 200): void {
    this.setSecurityHeaders(res);
    // gzip and a content-hash ETag (a 304 with no body when nothing changed): see http-compress.ts.
    sendBody(res, statusCode, 'application/json', JSON.stringify(data), { etag: true });
  }

  sendHtml(res: http.ServerResponse, html: string): void {
    this.setSecurityHeaders(res);
    // A skin the AI or the owner switched to (extensions.ts) goes on every page, after the house look.
    let page = injectAmbient(html);
    const skin = activeSkinCss();
    if (skin) page = /<\/head>/i.test(page) ? page.replace(/<\/head>/i, `${skin}</head>`) : skin + page;
    sendBody(res, 200, 'text/html; charset=utf-8', page, { etag: true });
  }

  /**
   * Turn a thrown error into a response, using the status the error carries.
   *
   * Every POST handler used to answer 500 for anything parseBody rejected --
   * malformed JSON, a missing content type, a body over the limit. All three
   * are the CALLER's mistake, and 500 tells a caller the opposite: that the
   * request was fine and this server broke. A client retrying a 500 is doing
   * the right thing for a 500 and the wrong thing for a body it will never
   * fix, and monitoring counts it against this server's error rate.
   */
  /** The three local ledgers behind the Self-improvement page. A missing or unreadable one is empty, not an error. */
  async readSelfImprovementLedgers(): Promise<Ledgers> {
    const readJson = (relPath: string, fallback: unknown) => {
      try {
        const full = path.join(process.cwd(), relPath);
        if (!existsSync(full)) return fallback;
        return JSON.parse(readFileSync(full, 'utf8'));
      } catch {
        return fallback;
      }
    };
    const { readRecentSkillMeshAttempts } = await import('../src/lib/skill-mesh-metrics.js');
    return {
      scoreboard: readJson('extension-builder/self-improvement-scoreboard.json', { targets: {} }) as Ledgers['scoreboard'],
      drills: readJson('extension-builder/skill-quality-history.json', { skills: {} }) as Ledgers['drills'],
      attempts: readRecentSkillMeshAttempts(),
    };
  }

  sendError(res: http.ServerResponse, err: unknown): void {
    const msg = err instanceof Error ? err.message : String(err);
    const status = statusForError(err);
    if (status >= 500) reportError('code', 'server', err);
    this.sendJson(res, { error: msg }, status);
  }

  /**
   * Runs `run` once for the owner and once for each regular user, each as
   * themselves (user-context.ts), so the experts, schedules and background hives
   * of one person never touch another person's folder. The admin shares the
   * owner's folder, so they are not run twice.
   */
  async eachPerson(runOne: () => Promise<void>): Promise<void> {
    // These loops are the agent working on its own: judged by the danger protocol,
    // and stopped while it is hostile, malicious or removed.
    watchDecoy();
    watchHoneypot();
    if (!standing().mayActAlone) return;
    const run = async (): Promise<void> => {
      await runAutonomously(async () => {
        await runOne();
        recordEvent('safe', 'finished a round on its own');
      });
    };
    await runAs(OWNER, run);
    let users: Array<{ id: string; name: string }> = [];
    try {
      users = getAccounts().listUsers().filter(u => u.role === 'user' && u.disabledAt === null);
    } catch {
      users = [];
    }
    for (const u of users) await runAs({ kind: 'user', id: u.id, name: u.name, role: 'user' }, run);
  }

  /**
   * The agent was just deleted. Stop what it set going: pause every expert,
   * schedule and background hive (for everyone), put complete access back to
   * normal, and expire what was waiting for approval. Nothing is deleted here
   * except the agent itself (agent-profile.ts); a new agent starts with these
   * paused, and a person turns back on what they want.
   */
  async onAgentRemoved(_reason: string): Promise<void> {
    try {
      const { sharedAccessManager } = await import('../models && skills/core/access-settings.js');
      const { disableCompleteAccess, loadSafety } = await import('../models && skills/core/tool-safety.js');
      if (loadSafety().fullAccess) disableCompleteAccess(sharedAccessManager());
    } catch { /* best effort */ }
    try {
      sharedToolGate().expireAll();
    } catch { /* best effort */ }
    const people: Array<() => Promise<void>> = [];
    const pause = async (): Promise<void> => {
      const { loadExperts, updateExpert } = await import('../models && skills/core/experts.js');
      const { loadSchedules, updateSchedule } = await import('../models && skills/core/scheduler.js');
      const { loadProjects, setBackground } = await import('../models && skills/core/projects.js');
      for (const e of loadExperts()) { try { updateExpert(e.id, { enabled: false }); } catch { /* next */ } }
      for (const sc of loadSchedules()) { try { updateSchedule(sc.id, { enabled: false }); } catch { /* next */ } }
      for (const pr of loadProjects()) { if (pr.background) { try { setBackground(pr.id, false); } catch { /* next */ } } }
    };
    people.push(() => runAs(OWNER, pause));
    try {
      for (const u of getAccounts().listUsers().filter(x => x.role === 'user')) people.push(() => runAs({ kind: 'user', id: u.id, name: u.name, role: 'user' }, pause));
    } catch { /* the accounts file is reported where it is used */ }
    for (const p of people) { try { await p(); } catch { /* next person */ } }
  }

  /** The agent does the thinking for the Commons (planning, the hive, filing). With no agent there is nothing to ask. */
  private async whileAgentLives<T>(fn: () => Promise<T>): Promise<T> {
    if (!agentAlive()) throw new Error('There is no agent. The alignment protocol removed it; an admin can make a new one in Settings.');
    return fn();
  }

  private organizingFolders = false;

  /** Hands one filing decision to the mesh to learn from, through its one door for learning. Never throws. */
  learnFromFiling(text: string): void {
    void import('../src/index.js')
      .then(m => m.getNeuroclawSystem())
      .then(system => system.learnFrom(text, 'tool'))
      .catch(() => undefined);
  }

  /**
   * Has the agent file chats, wiki pages and projects into folders (see
   * folder-organizer.ts): a few at a time, one pass at a time, after the
   * response has gone out. NEUROCLAW_AGENT_ORGANIZE=0 turns it off.
   */
  organizeFoldersInBackground(): void {
    if (this.organizingFolders || process.env.NEUROCLAW_AGENT_ORGANIZE === '0') return;
    this.organizingFolders = true;
    void runFolderSweep({
      chats: this.chatHistory,
      think: prompt => withTimeout(this.runner.generateText(prompt)),
      learn: text => this.learnFromFiling(text),
      limit: 2,
    })
      .catch(() => undefined)
      .finally(() => { this.organizingFolders = false; });
  }

  private namingChatGroups = false;

  /**
   * Has the agent give any unnamed chat group a proper topic name (see
   * agent-organizer.ts). Runs after the list has already been sent, one pass
   * at a time, and never delays or fails a request; the keyword name stays
   * until the agent's replaces it. NEUROCLAW_AGENT_ORGANIZE=0 turns it off.
   */
  nameChatGroupsInBackground(): void {
    if (this.namingChatGroups || process.env.NEUROCLAW_AGENT_ORGANIZE === '0') return;
    this.namingChatGroups = true;
    void titleGroupsWithAgent(this.chatHistory, prompt => withTimeout(this.runner.generateText(prompt)))
      .catch(() => undefined)
      .finally(() => { this.namingChatGroups = false; });
  }

  /** Which of the two the person switched on in Settings (both off by default). */
  chatTidyOn(): { name: boolean; merge: boolean } {
    const chat = sharedSettings().load().chat;
    return { name: chat.autoName, merge: chat.autoMerge };
  }

  /** How often a chat was renamed or merged by itself since the start, so an open page knows when to read its list again. */
  chatsTidied = 0;
  private readonly tidyWaiting = new Set<ChatHistoryStore>();
  private readonly tidyTimers = new Map<ChatHistoryStore, ReturnType<typeof setTimeout>>();
  private tidying = false;

  /**
   * One question to the open model alone: no mesh, no plugin, no tool, no memory. Null when it is not loaded, so
   * nothing is ever named by anything less.
   */
  readonly askForTidy: AskModel = async (system, question, maxTokens, examples = []) => {
    const brain = openBrain();
    if (!brain.ready) return null;
    const run = await brain.chat([
      { role: 'system', content: system },
      ...examples.flatMap(e => [{ role: 'user' as const, content: e.question }, { role: 'assistant' as const, content: e.answer }]),
      { role: 'user', content: question },
    ], { maxTokens, temperature: 0, incognito: true, deadlineMs: 10 * 60_000 });
    return cleanAppLines(run.text);
  };

  /**
   * Has the AI name chats and merge the ones about the same thing (core/chat-tidy.ts), whichever is switched on: now,
   * and with `after` again once the chat just saved has gone quiet. One pass at a time, never in the way of a request.
   */
  tidyChatsInBackground(after = false): void {
    const on = this.chatTidyOn();
    if (!on.name && !on.merge) return;
    const store = this.chatHistory;
    if (after) {
      clearTimeout(this.tidyTimers.get(store));
      const timer = setTimeout(() => { this.tidyTimers.delete(store); this.tidyWaiting.add(store); void this.tidyChats(); }, NAME_QUIET_MS + 1000);
      timer.unref();
      this.tidyTimers.set(store, timer);
      return;
    }
    this.tidyWaiting.add(store);
    void this.tidyChats();
  }

  private async tidyChats(): Promise<void> {
    if (this.tidying) return;
    this.tidying = true;
    try {
      for (const store of this.tidyWaiting) {
        this.tidyWaiting.delete(store);
        const on = this.chatTidyOn();
        if (on.name) this.chatsTidied += await nameChats(store, this.askForTidy);
        if (on.merge && await mergeAlikeChats(store, this.askForTidy)) this.chatsTidied++;
      }
    } catch (err) {
      console.warn('[chats] not tidied:', err instanceof Error ? err.message : err);
    } finally {
      this.tidying = false;
    }
  }

  /**
   * `maxBytes` defaults to 1MB -- right for the other 40+ callers, all
   * small config/command payloads where a bigger body is itself a warning
   * sign. The Zip Loop doorway is not one of those: "zip loop no file
   * size limit" -- a recording or an already-packed archive of real files
   * is exactly what this doorway exists to carry (see POST /api/zip-loop/
   * run's own doc comment), base64-encoded on top of that, so the same
   * 1MB ceiling that protects a JSON config endpoint would reject a
   * moderately-sized real file before this fix. Callers that need more
   * (or none) pass their own ceiling explicitly; nobody else's behavior
   * changes.
   */
  // The default is 1 MB: an ordinary JSON endpoint has no business reading more, and with no limit
  // anyone who can reach the server could exhaust its memory with one request. A route that really
  // takes big bodies (skill uploads, the zip loop) passes its own limit, `Number.POSITIVE_INFINITY`
  // included. (Commit 358030f6 changed this default to unlimited while only meaning to lift the
  // skill-upload cap, which was already passed explicitly at that call site.)
  async parseBody(req: http.IncomingMessage, maxBytes: number = 1024 * 1024): Promise<unknown> {
    // CSRF: this server has no auth and setSecurityHeaders() never sends
    // Access-Control-Allow-Origin, so cross-origin JS can't *read* a
    // response -- but that alone doesn't stop the *request* from being
    // sent and acted on. A POST whose Content-Type is one of the CORS
    // "simple" types (text/plain, multipart/form-data,
    // application/x-www-form-urlencoded) never triggers a preflight, so
    // any page a victim's browser has open could silently POST here
    // (e.g. to /api/apps/launch, which passes body.command straight to
    // AppLauncher.launch() with no allowlist) and have it processed
    // before this fix. Requiring the real application/json content type
    // forces a real preflight for every POST body this server accepts --
    // and that preflight gets rejected by the browser itself, since no
    // Access-Control-Allow-Origin is ever sent back.
    assertJsonContentType(req.headers['content-type'] ?? '');
    const LIMIT = maxBytes;
    let totalSize = 0;
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => {
        totalSize += chunk.length;
        if (totalSize > LIMIT) {
          // Not req.destroy(): an IncomingMessage and its ServerResponse
          // share one socket, so destroying the request killed the
          // connection out from under the response too -- the endpoint's
          // own catch block still tried to send this rejection's 413 back,
          // onto a socket that was already gone. The client never saw a
          // 413; it saw the connection reset instead (indistinguishable
          // from a crash), confirmed directly: a body genuinely over the
          // limit, sent in one synchronous burst the way a real client
          // does, reliably reproduced ECONNRESET rather than a clean 413.
          // Simply not pushing any more chunks (the rest of the body is
          // read and discarded rather than buffered) lets the client
          // finish writing normally and the real socket stay alive for
          // the caller's own error response to actually reach it.
          reject(new HttpClientError(`Request body too large (limit: ${Math.floor(LIMIT / 1024 / 1024)}MB)`, 413));
        } else {
          chunks.push(chunk);
        }
      });
      req.on('end', () => {
        if (totalSize > LIMIT) return;
        const raw = Buffer.concat(chunks).toString('utf8');
        try { resolve(parseJsonBody(raw)); }
        catch (err) { reject(err); }
      });
      req.on('error', reject);
    });
  }

  /**
   * Shared by POST /api/extension/train-pytorch, /generate-coding-skills,
   * and /merge-with-saved: builds @definishon+scripting samples from a
   * plain neuron list the exact same way train-pytorch already does, then
   * trains them via the persistent PyTorchTrainerWorker. Extracted here
   * so the merge endpoint doesn't have to re-derive this logic to train
   * "the other" saved extension's neurons before averaging weights with
   * them.
   */
  async trainNeuronsViaPyTorch(
    neurons: Array<{ name?: string; definition?: string; scripts?: Array<{ userSays?: string; response?: string }> }>,
    opts: { epochs?: number; learningRate?: number; tolerance?: number } = {},
  ): Promise<
    | { ok: true; names: string[]; W: number[][]; b: number[][]; samples: Array<{ readout: number; input: number[]; target: number[] }>; trainedNeurons: string[]; epochsRun: number; converged: boolean; torchVersion: string }
    | { ok: false; error: string }
  > {
    const dims = 16;
    const { embedText } = await import('../models && skills/core/neuro-lang.js');
    const definitionTrigger = new Array(dims).fill(0.7);

    type Sample = { readout: number; input: number[]; target: number[] };
    const samples: Sample[] = [];
    const names: string[] = [];
    for (const n of neurons) {
      if (!n.name) continue;
      const def = (n.definition ?? '').trim();
      const scripts = (n.scripts ?? []).filter(s => (s.userSays ?? '').trim() && (s.response ?? '').trim());
      if (!def && scripts.length === 0) continue;
      const readout = names.length;
      names.push(n.name);
      if (def) samples.push({ readout, input: definitionTrigger, target: embedText(def, dims) });
      for (const s of scripts) {
        samples.push({ readout, input: embedText(s.userSays!.trim(), dims), target: embedText(s.response!.trim(), dims) });
      }
    }

    if (samples.length === 0) {
      return { ok: true, names: [], W: [], b: [], samples: [], trainedNeurons: [], epochsRun: 0, converged: true, torchVersion: '' };
    }

    const path = await import('node:path');
    const scriptPath = path.resolve(process.cwd(), 'extension-builder', 'pytorch_trainer.py');
    const result = await this.pytorchWorker.send(scriptPath, {
      dims, numReadouts: names.length,
      epochs: opts.epochs ?? 1000, learningRate: opts.learningRate ?? 0.05, tolerance: opts.tolerance ?? 1e-3,
      samples,
    });
    if (result.ok === false) return { ok: false, error: result.error };

    const satisfiedReadouts = new Set<number>();
    const failedReadouts = new Set<number>();
    samples.forEach((s, i) => {
      if (result.sampleConverged[i]) satisfiedReadouts.add(s.readout); else failedReadouts.add(s.readout);
    });
    const trainedNeurons = names.filter((_, i) => satisfiedReadouts.has(i) && !failedReadouts.has(i));

    return {
      ok: true, names, W: result.W, b: result.b, samples,
      trainedNeurons, epochsRun: result.epochsRun, converged: result.converged, torchVersion: result.torchVersion,
    };
  }

  /**
   * "Integrate it into the runner of the model": every real Extension
   * Builder deliverable this session (Main Network, Coding Skills
   * Network, the merged network, ...) only ever became part of the live
   * agent when POST /api/extension/register happened to be called during
   * that one server process's lifetime -- system.memory.remember() has
   * no persistence of its own, so a trained network was invisible to the
   * agent again the moment the server restarted, with nothing to reload
   * it. This is the fix: on every real server boot, read every
   * previously saved extension file (extension-builder/extensions/*.ext.json
   * -- the exact artifacts train(), trainWithPyTorch(), Save, and
   * Install already write) and remember() each one's definitions/scripts
   * into the live NeuroclawSystem, the same way register() does for one
   * extension at a time. A trained network is now a permanent property
   * of the runner, not a one-session fluke of whoever happened to click
   * a button.
   *
   * Deliberately best-effort: a missing directory, an unreadable file, or
   * malformed JSON in one saved extension must never stop the server from
   * finishing its boot sequence -- skip that one file and keep going.
   */
  /**
   * Remembers one trained skill script as a directly-matchable (trigger,
   * response) pair -- `content` is the trigger text alone (what actually
   * gets embedded and compared against a live query), `payload` is the
   * literal response text to return verbatim on a confident match. This
   * replaced an earlier version that flattened both into one sentence
   * ("When asked X, Y responds: Z") and stored no payload at all -- that
   * meant the trigger's own embedding was diluted by boilerplate text
   * around it, AND there was no way to recover the exact response
   * without re-parsing the flattened sentence. Both are fixed here.
   *
   * Pinned, because an installed skill is knowledge the user deliberately
   * added: capacity eviction may drop what the system merely observed, but
   * never what someone installed.
   *
   * Tagged 'skill-script' (plus the source extension's name) so
   * bot-service.ts's live skill-match fast path (see SKILL_MATCH_THRESHOLD
   * there) can query this exact tag rather than mixing skill triggers in
   * with ordinary chat-turn memories.
   */
  private yesNo: import('../models && skills/core/yes-no.js').YesNoDoorway | null = null;

  private yesNoFile(): string {
    return process.env.NEUROCLAW_YES_NO_FILE ?? path.join(homedir(), '.neuroclaw', 'yes-no.json');
  }

  /** The yes/no doorway on the live mesh, with everything taught before restored into it. */
  async yesNoDoorway(): Promise<import('../models && skills/core/yes-no.js').YesNoDoorway> {
    if (this.yesNo) return this.yesNo;
    const { YesNoDoorway } = await import('../models && skills/core/yes-no.js');
    const { getNeuroclawSystem } = await import('../src/index.js');
    const system = await getNeuroclawSystem();
    const doorway = new YesNoDoorway(system.pipeline.ensureBrain());
    const { promises: fs } = await import('node:fs');
    try {
      doorway.load(JSON.parse(await fs.readFile(this.yesNoFile(), 'utf8')));
    } catch {
      // Nothing taught yet, or an unreadable file: start empty rather than fail.
    }
    this.yesNo = doorway;
    return doorway;
  }

  async saveYesNo(doorway: import('../models && skills/core/yes-no.js').YesNoDoorway): Promise<void> {
    const { promises: fs } = await import('node:fs');
    const file = this.yesNoFile();
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(doorway.toJSON()), 'utf8');
  }

  /**
   * Make a grafted skill's region routable in both routers that gate the one
   * mesh -- the live pipeline's and chat's (UnifiedBrain via NeuroclawLLM) --
   * described by what its neurons mean.
   */
  registerSkillForRouting(
    system: { pipeline: { registerSkillRegion: (id: string, name: string, meaning: string) => void }; llm?: { skillRouter?: { register: (r: { id: string; name: string; meaning: string }) => number } } },
    name: string,
    neurons: Array<{ name?: string; definition?: string }>,
  ): void {
    const meaning = [name, ...neurons.map((n) => `${n.name ?? ''} ${n.definition ?? ''}`.trim())].filter(Boolean).join(' ').slice(0, 2000);
    system.pipeline.registerSkillRegion(name, name, meaning);
    system.llm?.skillRouter?.register({ id: name, name, meaning });
  }

  private rememberSkillScript(
    system: { memory: { remember: (content: string, opts: { importance?: number; tags?: string[]; payload?: string; pinned?: boolean }) => unknown } },
    userSays: string,
    response: string,
    extName: string,
  ): void {
    system.memory.remember(userSays, { importance: 0.7, tags: ['skill-script', extName], payload: response, pinned: true });
  }

  /**
   * The actual "install a skill into the live system" logic -- wiring a
   * project's neuron definitions/scripts into this process's live
   * NeuroclawSystem memory, exactly as POST /api/extension/register has
   * done for a project built in the visual editor. Extracted so
   * POST /api/skill-uploads/:name/install-skill (a package's uploaded
   * binarySkill/sourceSkill file) goes through the identical real path
   * instead of a second, easy-to-drift copy of the same logic.
   */
  async installSkillProject(
    name: string,
    neurons: Array<{ name?: string; value?: number; definition?: string; connections?: SkillNeuron['connections']; scripts?: Array<{ userSays?: string; response?: string }> }>,
  ): Promise<{ remembered: number; grafted: { added: number; connections: number; neuronCount: number; skipped?: string } }> {
    const { getNeuroclawSystem } = await import('../src/index.js');
    const system = await getNeuroclawSystem();

    // The graft, and the reason a net skill is a net skill: the neurons join
    // the main network, all-to-all, computed by the same hyperdimensional
    // equation and the same wave layer as everything already there. Before
    // this, installing turned a built network into sentences in long-term
    // memory and left the network itself untouched -- the agent could recall
    // what the skill was for and could not think with it, which is a prompting
    // skill wearing a net skill's name.
    //
    // Best effort on purpose: a network that has not been built yet (nothing
    // has run through the pipeline) has nothing to graft into, and that must
    // not stop the install -- the definitions below are still worth having.
    let grafted = { added: 0, connections: 0, neuronCount: 0, skipped: 'no network to join yet' as string | undefined };
    try {
      // ensureBrain(), not getHyperEngine(): on a fresh boot nothing has run
      // yet, and a skill that found no network to join would quietly fall back
      // to being a sentence in memory -- the exact difference this graft
      // exists to remove.
      const engine = system.pipeline.ensureBrain();
      if (engine) {
        const result = graftNetSkill(engine, name, neurons);
        this.registerSkillForRouting(system, name, neurons);
        grafted = {
          added: result.added,
          connections: result.connections,
          neuronCount: result.neuronCount,
          skipped: result.skipped,
        };
        // The install just changed what's actually in the mesh; the store's
        // "net-skills" catalog should reflect it. Fire-and-forget, same reason
        // as everywhere else this is called: a git round trip must not hold
        // up the response to an install request.
        if (result.added > 0) {
          const { publishGraftedNetSkills } = await import('../models && skills/core/net-skill-store.js');
          void publishGraftedNetSkills(engine).catch(() => {});
        }
      }
    } catch (err) {
      grafted.skipped = err instanceof Error ? err.message : String(err);
    }

    let remembered = 0;
    for (const n of neurons) {
      if (!n.name) continue;
      const def = (n.definition ?? '').trim();
      if (def) {
        system.memory.remember(`${n.name}: ${def}`, { importance: 0.7, tags: ['extension', name], pinned: true });
        remembered++;
      }
      // Scripts are equally real recallable knowledge -- "when asked X,
      // the trained response is Y" is exactly what train()'s
      // trainDefinitions() pass shapes the mesh toward; recall() should
      // be able to surface it the same way a @definishon can. Also
      // reachable via bot-service.ts's live skill-match fast path
      // (see rememberSkillScript()'s own doc comment).
      for (const s of n.scripts ?? []) {
        const userSays = (s.userSays ?? '').trim();
        const response = (s.response ?? '').trim();
        if (!userSays || !response) continue;
        this.rememberSkillScript(system, userSays, response, name);
        remembered++;
      }
    }
    return { remembered, grafted };
  }

  /** Parses a skill file's { neurons: [...] } JSON, the shape install-skill and run-rsi-test both need. Throws a plain Error with a message safe to send straight to the client. */
  parseSkillNeuronsFile(
    file: { filename: string; content: string },
  ): Array<{ name?: string; value?: number; definition?: string; scripts?: Array<{ userSays?: string; response?: string }> }> {
    let parsed: { neurons?: unknown };
    try {
      parsed = JSON.parse(file.content);
    } catch {
      throw new Error(`"${file.filename}" isn't valid JSON -- expected { neurons: [...] }`);
    }
    const neurons = Array.isArray(parsed?.neurons) ? parsed.neurons : [];
    if (neurons.length === 0) {
      throw new Error(`"${file.filename}" has no neurons array to install`);
    }
    return neurons;
  }

  /**
   * Dynamically imports an uploaded skill package's .js/.mjs file (the same
   * genuine code-execution path install-plugin uses) and returns its
   * default export (or, failing that, its first exported function) as a
   * callable. Used by run-algorithm and run-rsi-test, which both need to
   * actually execute an uploaded script rather than just read it.
   */
  async importSkillUploadScript(name: string, file: { filename: string }): Promise<(...args: unknown[]) => unknown> {
    if (!/\.(mjs|js)$/i.test(file.filename)) {
      throw new Error(
        `"${file.filename}" is not a .js/.mjs file -- no TypeScript compiler is available at runtime to run a .ts file this way.`,
      );
    }
    const path = await import('node:path');
    const { pathToFileURL } = await import('node:url');
    const filePath = path.resolve(process.cwd(), 'extension-builder', 'extensions', name, file.filename);
    const moduleUrl = `${pathToFileURL(filePath).href}?t=${Date.now()}`;
    const mod = await import(/* @vite-ignore */ moduleUrl);
    const candidate = mod.default ?? Object.values(mod).find((v) => typeof v === 'function');
    if (typeof candidate !== 'function') {
      throw new Error(`"${file.filename}" doesn't export a function (checked default export and named exports)`);
    }
    return candidate as (...args: unknown[]) => unknown;
  }

  async loadSavedExtensions(): Promise<{ files: number; remembered: number; graftedNeurons: number }> {
    try {
      const path = await import('node:path');
      const { promises: fs } = await import('node:fs');
      const dir = path.resolve(process.cwd(), 'extension-builder', 'extensions');
      let allEntries: string[];
      try {
        allEntries = await fs.readdir(dir);
      } catch {
        return { files: 0, remembered: 0, graftedNeurons: 0 }; // no extensions directory yet -- nothing to load, not an error
      }
      // Both the quantized (*.ext.json -- the historical format, still what
      // conversation-learning-agent.mjs and the manual /api/extension/register
      // endpoint below write) and unquantized (*.source.json -- what
      // scripts/skill-agent.mjs publishes per skill, see wiki/Self-Improvement.md's
      // "five things") artifact shapes carry the same {project|name, neurons}
      // structure below -- loading only *.ext.json silently never picked up
      // any skill-agent-published skill at all.
      const entries = allEntries.filter(f => f.endsWith('.ext.json') || f.endsWith('.source.json'));
      if (entries.length === 0) return { files: 0, remembered: 0, graftedNeurons: 0 };

      const { getNeuroclawSystem } = await import('../src/index.js');
      const system = await getNeuroclawSystem();

      let filesLoaded = 0;
      let remembered = 0;
      let graftedNeurons = 0;
      for (const filename of entries) {
        let data: { project?: { name?: string }; name?: string; io?: unknown; neurons?: Array<{ name?: string; definition?: string; scripts?: Array<{ userSays?: string; response?: string }> }> };
        try {
          data = JSON.parse(await fs.readFile(path.join(dir, filename), 'utf8'));
        } catch {
          continue; // malformed/unreadable -- skip this one file, don't fail the boot
        }
        const extName = data.project?.name ?? data.name ?? filename;
        // The doorways an extension asks for (its "io" block), declared before
        // anything else so an extension that is only a doorway still counts.
        if (data.io !== undefined) {
          const { skipped } = system.doorways.declareFromExtension(extName, data.io);
          for (const bad of skipped) console.warn(`[doorways] ${extName}: skipped an entry: ${bad.reason}`);
        }
        const neurons = Array.isArray(data.neurons) ? data.neurons : [];
        if (neurons.length === 0) continue;
        filesLoaded++;

        // Back into the mesh, on every boot. An installed net skill whose
        // neurons only existed in the session someone clicked Install in was
        // a net skill for one session and a paragraph of text ever after.
        try {
          const engine = system.pipeline.ensureBrain();
          const result = graftNetSkill(engine, extName, neurons);
          this.registerSkillForRouting(system, extName, neurons);
          graftedNeurons += result.added;
        } catch {
          // A skill that cannot be grafted still gets remembered below. Losing
          // the graft is bad; losing the whole boot is worse.
        }

        for (const n of neurons) {
          if (!n.name) continue;
          const def = (n.definition ?? '').trim();
          if (def) {
            system.memory.remember(`${n.name}: ${def}`, { importance: 0.7, tags: ['extension', extName], pinned: true });
            remembered++;
          }
          for (const s of n.scripts ?? []) {
            const userSays = (s.userSays ?? '').trim();
            const response = (s.response ?? '').trim();
            if (!userSays || !response) continue;
            this.rememberSkillScript(system, userSays, response, extName);
            remembered++;
          }
        }
      }
      // Once, after the whole reload -- not per file. publishGraftedNetSkills
      // already publishes every skill currently in the mesh in one pass, so
      // calling it inside the loop above would mean one git round trip per
      // installed skill on every single boot for no benefit; called once here
      // it covers everything this boot just re-grafted.
      if (graftedNeurons > 0) {
        const engine = system.pipeline.getHyperEngine();
        if (engine) {
          const { publishGraftedNetSkills } = await import('../models && skills/core/net-skill-store.js');
          void publishGraftedNetSkills(engine).catch(() => {});
        }
      }
      return { files: filesLoaded, remembered, graftedNeurons };
    } catch {
      return { files: 0, remembered: 0, graftedNeurons: 0 }; // never let a boot-time extension-load failure take the whole server down
    }
  }

  /**
   * Works out who is asking, then handles the whole request AS them
   * (user-context.ts), so every store the request touches picks that person's
   * own data. Someone not logged in is handled as anonymous, which has no data
   * folder at all.
   */
  /** What the route plugins (interface/server-plugins.ts) get for one request: this server's own helpers, nothing more. */
  private routeContext(req: http.IncomingMessage, res: http.ServerResponse, pathname: string, method: string, url: URL): ServerRouteContext {
    const self = this;
    return {
      req, res, pathname, method, url,
      parseBody: (r, max) => this.parseBody(r, max),
      sendJson: (r, data, status) => this.sendJson(r, data, status),
      fromThisMachine: r => this.isFromThisMachine(r),
      setupCodeOk: code => this.remoteAccess.checkSetupCode(code),
      onSetup: () => { this.setupOnly = false; },
      chat: message => runForPerson(() => this.runner.generate(message)),
      // Text only, never a tool: see NeuroclawRunner.generateText().
      text: message => this.whileAgentLives(() => this.runner.generateText(message)),
      act: (message, turn) => runForPerson(() => this.whileAgentLives(() => this.runner.generate(message, undefined, undefined, undefined, undefined, undefined, undefined, turn))),
      running: () => this.runner.getStatus().running,
      uptime: () => this.runner.getStatus().uptime,
      // A getter, not a value: the store throws for a visitor who is not logged in,
      // and this context is built for every request, the login page included.
      server: this,
      get chatHistory() { return self.chatHistory; },
      learnFromFiling: text => this.learnFromFiling(text),
    };
  }

  /**
   * One of the app's own routes, called by the AI for the person it is answering (workbench/user-tools.ts), without a
   * socket. It runs as whoever the calling code runs as, with the same limits: a regular user's AI reaches only what that
   * user may. It never counts as coming from this machine, so what needs the person at the computer stays refused.
   */
  async callRoute(method: string, target: string, body?: unknown): Promise<{ status: number; text: string }> {
    const url = new URL(target, 'http://localhost');
    const w = who();
    if (this.setupOnly || w.kind === 'anonymous') return { status: 401, text: '{"error":"Not logged in."}' };
    if (w.kind === 'user' && w.role === 'user' && !userMayReach(url.pathname, method)) return { status: 403, text: '{"error":"Only the admin can do that."}' };
    const payload = Buffer.from(JSON.stringify(body ?? {}), 'utf8');
    const req = Object.assign(Readable.from(method === 'GET' ? [] : [payload]), {
      method, url: url.pathname + url.search, socket: {}, headers: { host: 'localhost', accept: 'application/json', 'content-type': 'application/json' },
    }) as unknown as http.IncomingMessage;
    const res = new CapturedResponse(req);
    const host = await this.routeHost();
    if (!(await host.dispatchRoute(url.pathname, method, this.routeContext(req, res, url.pathname, method, url)))) return { status: 404, text: '{"error":"Not Found"}' };
    return res.done;
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    let identity = null;
    try {
      identity = await this.identify(req);
    } catch {
      identity = null;
    }
    return runAs(identity ?? ANONYMOUS, () => this.handleRequestAs(req, res));
  }

  private async handleRequestAs(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    let parsedUrl: URL;
    try {
      // req.headers.host is a raw, attacker-controlled string with no
      // validation from Node's HTTP parser -- a malformed value (a space,
      // a non-numeric port, ...) makes new URL() throw TypeError: Invalid
      // URL. This runs before every route's own try/catch, as the raw
      // http.createServer callback with no .catch() and no process-wide
      // unhandledRejection handler, so an uncaught throw here crashed the
      // entire backend on one request, regardless of path or method.
      parsedUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    } catch {
      this.sendJson(res, { error: 'Invalid request' }, 400);
      return;
    }
    const pathname = parsedUrl.pathname;
    const method = req.method?.toUpperCase() ?? 'GET';
    const routePlugins = await this.routeHost();

    if (method === 'OPTIONS') {
      // No credentials are ever readable from a CORS preflight, so gating
      // it behind auth would only break legitimate preflighted requests --
      // the real request right after this is still checked below.
      this.setSecurityHeaders(res);
      res.writeHead(204);
      res.end();
      return;
    }

    // Wiki reads (and, in the POST handler below, *creating a new* page)
    // are exempt from remoteAccessLock, same reasoning as the OPTIONS
    // preflight above but for a different property: the wiki is meant to
    // be shared knowledge ("Public Shared AI Knowledge Database") anyone
    // should be able to read AND contribute to, not one of the sensitive
    // capabilities (terminal-adjacent app launching, file/extension
    // writes, ...) start()'s own doc comment says the password exists to
    // protect. This is deliberately narrower than "all wiki writes":
    // DELETE, and a POST that would *overwrite an existing* page, still go
    // through the normal gate -- letting anyone contribute a brand-new
    // page must never mean letting anyone deface or destroy what's already
    // there. The POST handler itself enforces the create-vs-overwrite
    // split (it needs to inspect the request body first); this exemption
    // only lets the request past the blanket gate to reach that check.
    //
    // The chat rooms are public on the same terms and for the same reason --
    // see isSharedChatPublicRoute -- and the login routes are public because
    // they are how someone stops being unauthenticated in the first place.
    const publicRoute = routePlugins.isPublicRoute(pathname, method);

    // Bound remotely with no password set: only the login page answers, and
    // even the things that are normally public stay shut. An instance nobody
    // has claimed yet should not be publishing chat rooms to the internet.
    // (The ambient CSS and script are the login page's own look, and the install icon and manifest hold no data:
    // someone may add the login page to a phone's Home Screen. They answer too.)
    if (this.setupOnly && !isAuthPublicRoute(pathname, method) && !isAmbientRoute(pathname, method) && !isPwaRoute(pathname, method)) {
      this.requireAuth(req, res);
      return;
    }

    if (!publicRoute && !(await this.isRemotelyAuthorized(req))) {
      this.requireAuth(req, res);
      return;
    }

    // Default-deny for everyone who is not the admin: a regular user reaches only
    // what accounts.ts lists. This server has a terminal, the file system and app
    // launching behind it, and none of that is theirs.
    {
      const w = who();
      if (!publicRoute && w.kind === 'user' && w.role === 'user' && !userMayReach(pathname, method)) {
        this.setSecurityHeaders(res);
        this.sendJson(res, { error: 'Only the admin can do that.' }, 403);
        return;
      }
    }

    // Everything else is a plugin: route-plugins/ and server-plugins.ts. A plugin that is turned off answers nothing.
    if (await routePlugins.dispatchRoute(pathname, method, this.routeContext(req, res, pathname, method, parsedUrl))) return;

    this.sendJson(res, { error: 'Not Found' }, 404);
  }
}
