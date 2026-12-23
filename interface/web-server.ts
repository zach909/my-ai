import http from 'node:http';
import crypto from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { homedir } from 'node:os';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { NeuroclawRunner } from './runner.js';
import { AppLauncher } from './app-launcher.js';
import { EncryptionManager } from './encryption.js';
import { ChatHistoryStore, ChatLockError, type ChatSource } from '../models && skills/core/chat-history-store.js';
import { exportChats, importChats } from '../models && skills/core/chat-archive.js';
import { buildResponseBundle, bundleEntries, reviewStep } from './response-bundle.js';
import { ORB_CLIENT_JS, ORB_CSS, orbMedia } from './voice-orb.js';
import { pillPage } from './pill-page.js';
import { ZipError, readZip } from '../models && skills/core/zip-archive.js';
import { resolvePrediction, scorePrediction } from './response-prediction.js';
import { UserProfileStore, type ProfileList } from '../models && skills/core/user-profile-store.js';
import type { NetworkStateSnapshot } from '../models && skills/core/onebrain.js';
import {
  installFromStore,
  installPromptingSkill,
  listInstalled,
  loadRegistry,
  publishPromptingSkill,
  readPublishedPromptingSkill,
  uninstallPromptingSkill,
  isBuiltIn,
} from '../models && skills/core/prompting-skill-store.js';
import { PROMPTING_CATEGORIES, PROMPTING_CATEGORY_LABELS, PromptingSkillError, builtInPromptingSkills } from '../models && skills/core/prompting-skills.js';
import { listWikiPages, readWikiPage, publishWikiPageAndSync, deleteWikiPageAndSync, listWikiBackups, restoreWikiBackup, WikiNameError } from '../models && skills/core/wiki-store.js';
import { listRemoteOnlyBotPages, readRemoteBotPage } from '../models && skills/core/wiki-remote.js';
import { getSharedChatStore, SharedChatError } from '../models && skills/core/shared-chat-store.js';
import { pullStoreCatalog } from '../models && skills/core/store-fetch.js';
import { startAutoOffload } from '../models && skills/core/store-offload.js';
import { AVATAR_HTML } from './avatar.js';
import { AMBIENT_CSS, AMBIENT_JS, injectAmbient, isAmbientRoute, isPwaRoute } from './ambient.js';
import { parseNeurons } from '../models && skills/core/neurons.js';
import { PACE_CLIENT_JS } from '../models && skills/core/open-model/pace.js';
import { parseEffort } from '../models && skills/core/effort.js';
import { parseAutoRoute, type RouteSummary } from '../models && skills/core/auto-route.js';
import { parseQuestions } from '../models && skills/core/questions.js';
import { ALL_PORTS } from '../models && skills/core/ports.js';
import { PROMPT_BUTTON_CLIENT_JS, PROMPT_BUTTON_CSS, askPage, promptButtonSkillsFor } from './prompt-buttons.js';
import { IMAGE_SOURCE_CSP, SOURCE_CLIENT_JS, SOURCE_CSS, extractPageText, looksLikeImage, parseSourceQuery, sourceErrorPage, sourceImagePage, sourceSkillsFor, sourceTextPage } from './sources.js';
import { BrowserPlugin } from '../plugins/browser.js';
import { OsButtonError, OsButtonStore, isUnavailable as osButtonUnavailable } from '../models && skills/core/os-buttons.js';
import { CHAT_KIT_CLIENT_JS, CHAT_KIT_CSS } from './chat-kit.js';
import { solidLevel } from './thinking-icon.js';
import { CHAT_LIST_BANNER_HTML, CHAT_LIST_CLIENT_JS, CHAT_LIST_CSS, CHAT_LIST_HEADER_HTML, CHAT_LIST_HTML } from './chat-list.js';
import { HARNESS_BAR_HTML, HARNESS_CLIENT_JS, HARNESS_CSS, HARNESS_DIALS_HTML, HARNESS_HEADER_HTML } from './harness-ui.js';
import { UPLOAD_CLIENT_JS, UPLOAD_CSS, UPLOAD_HEADER, buildAttachmentNote, isBatchId, storeUpload } from './uploads.js';
import { VISUAL_CLIENT_JS, VISUAL_CSS, parseVisualEvent, plainText, visualAppPage, visualEventMessage, visualSkillsFor } from './visuals.js';
import { OS_REQUEST_MAX, OS_TOOLS, VisualAppError, VisualAppStore, isUnavailable } from '../models && skills/core/visual-apps.js';
import { configFile } from './platform/app-paths.js';
import { createServerHost, type ServerRouteContext } from './server-plugins.js';
import { contentEtag, sendBody } from './http-compress.js';

/** ETags of the two fixed ambient assets, computed on first request. */
let ambientCssEtag: string | undefined;
let ambientJsEtag: string | undefined;
import type { PluginHost } from '../plugin_manager/host.js';
import { SETTINGS_PAGE } from './platform/settings-page.js';
import { storePage } from './platform/store-page.js';
import { builderPage } from './platform/builder-page.js';
import { selfImprovementPage } from './platform/self-improvement-page.js';
import { isSelfImprovementTab, selfImprovementTab, type Ledgers } from './self-improvement-data.js';
import { appVersion } from './platform/version.js';
import { startScreenDonor } from '../models && skills/core/data-donor.js';
import { SHARING_PAGE } from './sharing-page.js';
import { HIVE_PAGE } from './hive-page.js';
import { LEARN_TASK_PAGE } from './learn-task-page.js';
import { hiveAgentsOverview } from '../models && skills/core/project-hive.js';
import { splitAgentsNow, splitWish, type SplitResult } from '../models && skills/core/split-chat.js';
import { COMMONS_PAGE } from './commons-page.js';
import { EDITOR_PAGE } from './editor-page.js';
import { WEIGHTS_PAGE } from './weights-page.js';
import { withTimeout, runFolderSweep, expertDepsFor, schedulerDepsFor } from './commons-routes.js';
import { startScheduler } from '../models && skills/core/scheduler.js';
import { startMapPrompts } from '../models && skills/core/map-prompts.js';
import { MemoryFolders } from '../models && skills/core/memory-folders.js';
import { PromptMemory } from '../models && skills/core/prompt-memory.js';
import { isAccountsPublicRoute } from './accounts-routes.js';
import { ACCOUNTS_PAGE } from './accounts-page.js';
import { getAccounts, nameBelongsToAnotherAccount, resolveWho, userMayReach, USER_COOKIE } from '../models && skills/core/accounts.js';
import { setNameGuard } from '../models && skills/core/points.js';
import { agentAlive } from '../models && skills/core/agent-profile.js';
import { sharedMindReader, tapOfEngine } from '../models && skills/core/mind-reader.js';
import { sharedSecurityModel } from '../models && skills/core/security-model.js';
import { armDecoy, armHoneypot, recordEvent, setEscapeHook, setFireHook, standing, watchDecoy, watchHoneypot } from '../models && skills/core/danger-protocol.js';
import { saveLoopOff } from './runner-plugins.js';
import { ANONYMOUS, OWNER, dataDir, isOwnerOrAdmin, runAs, runAutonomously, setLearnPolicy, who } from '../models && skills/core/user-context.js';
import { sharedToolGate } from '../models && skills/core/tool-safety.js';
import { startExperts } from '../models && skills/core/experts.js';
import { startBackgroundHives } from '../models && skills/core/hive-background.js';
import { titleGroupsWithAgent } from '../models && skills/core/agent-organizer.js';
import { getRemoteAccessStore, readCookie, RemoteAccessError, SESSION_COOKIE, SESSION_TTL_MS, MIN_PASSWORD_LENGTH } from '../models && skills/core/remote-access.js';
import { graftNetSkill, graftedSkills, type SkillNeuron } from '../models && skills/core/net-skill-graft.js';
import { hasChatActions, ideasFor } from './workbench/chat-tools.js';
import { answerTask, autonomyLevel, autonomyOn, autonomyState, giveFeedback, killAutonomy, markSeen, noticeEvent, resumeAutonomy, setAutonomyLevel, sharedAutonomy, teachWatcher, triggerFired, unseenCount } from './workbench/autonomy.js';
import { activeProfile, loadProfiles, saveProfiles } from './workbench/dial-profiles.js';
import { activeSkinCss, approveExtension, sharedExtensions, type ExtKind } from './workbench/extensions.js';
import { feedback as learnFeedback, learnedSummary, setLearned } from './workbench/self-learn.js';
import { recentRuns as sandboxRuns } from './workbench/sandbox.js';
import { learnablesFeedback, learnablesSummary, loopFeedback, setLearnable } from './workbench/learnables.js';
import { makePassword, sharedKeeper } from './workbench/passwords.js';
import { improveHarness, type ImproveResult } from './workbench/self-improve.js';
import { loadHarnessConfig, undoHarnessConfig } from './workbench/harness-config.js';
import { autonomyLoop, openModelLoop, pluginAccessFrom, pluginSenses, startAutonomy } from './workbench/agent-executor.js';
import { sharedWorkbenchService } from './workbench/service.js';
import { sharedWakeHub, wakeHooksOn, wakeNotice, WAKE_KINDS, type WakeHook } from './workbench/wake-hooks.js';
import { runForPerson } from '../models && skills/core/ai-lane.js';
import { openBrain, parallelAiOn, CATALOG as OPEN_MODEL_CATALOG } from '../models && skills/core/open-model/open-brain.js';
import {
  STORE_KINDS,
  STORE_KIND_LABELS,
  StoreError,
  listCatalog,
  publishAndSync,
  readItem,
  readItemFile,
  deleteAndSync,
  type StoreFile,
} from '../models && skills/core/store.js';
import {
  listSkillUploads,
  readSkillUpload,
  readSkillUploadFile,
  readSkillUploadExtraFile,
  pullSkillUploadCatalog,
  pullSkillUploadPackage,
  saveSkillUploadAndSync,
  saveSkillUploadExtraFilesAndSync,
  deleteSkillUploadAndSync,
  deleteSkillUploadExtraFileAndSync,
  linkSkillUploadWikiAndSync,
  unlinkSkillUploadWikiAndSync,
  recordSkillUploadRsiPassAndSync,
  SkillUploadError,
  SKILL_UPLOAD_SLOTS,
  type SkillUploadSlot,
  type SkillUploadFile,
} from '../models && skills/core/skill-upload-store.js';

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
 * UI. "add start RSI server button in experiments": `npm run server`
 * (scripts/server.mjs) already launches this loop automatically, but that
 * is only one way this backend gets started -- the desktop app spawns
 * `dist/interface/main.js web <port>` directly (see desktop-app/src/main/
 * main.js) and never touches server.mjs at all, so on the desktop app (or
 * any other launch path outside `npm run server`) the RSI loop never runs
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

const HTML_TEMPLATE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Neuroclaw Terminal</title>
<style>
  :root {
    --primary: #b9b9b9;
    --primary-light: #d8d8d8;
    --secondary: #f0f0f0;
    --bg-dark: #0e0e0e;
    --bg-light: #151515;
    --border: rgba(235, 235, 235, 0.2);
    --text: #f0f0f0;
    --blur-radius: 40px;
    --saturation: 1.8;
    --contrast: 1.15;
  }

  * { margin: 0; padding: 0; box-sizing: border-box; }

  body {
    background: var(--bg-dark);
    color: var(--text);
    font-family: ui-rounded, 'SF Pro Rounded', system-ui, -apple-system, 'Segoe UI', sans-serif;
    height: 100vh;
    height: 100dvh;
    display: flex;
    flex-direction: column;
    overflow-x: hidden;
  }

  #header {
    backdrop-filter: blur(var(--blur-radius)) saturate(var(--saturation)) contrast(var(--contrast));
    background: rgba(20, 23, 28, 0.7);
    padding: 16px 24px;
    border-bottom: 1px solid var(--border);
    border-radius: 0 0 34px 34px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    position: relative;
    box-shadow: 0 2px 8px rgba(255, 255, 255, 0.08) inset,
                0 -1px 3px rgba(0, 0, 0, 0.2) inset;
  }

  #header h1 {
    font-size: 16px;
    font-weight: 500;
    letter-spacing: 0.5px;
  }

  #status-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    display: inline-block;
    margin-right: 10px;
    animation: specularGlow 2s infinite;
  }

  #status-dot.online {
    background: #4dff4d;
    box-shadow: 0 0 12px #4dff4d, 0 0 24px rgba(77, 255, 77, 0.4);
  }

  #status-dot.offline {
    background: #ff4d7a;
    box-shadow: 0 0 12px #ff4d7a, 0 0 24px rgba(255, 77, 122, 0.4);
  }

  #chat-container {
    flex: 1;
    overflow-y: auto;
    padding: 24px;
    display: flex;
    flex-direction: column;
    gap: 16px;
    scroll-behavior: smooth;
  }

  .message {
    position: relative;
    max-width: 85%;
    padding: 12px 18px;
    border-radius: 24px;
    line-height: 1.6;
    font-size: 14px;
    animation: morphicExpand 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
    backdrop-filter: blur(20px);
    border: 1px solid var(--border);
    box-shadow: 0 2px 8px rgba(255, 255, 255, 0.04) inset,
                0 8px 16px rgba(0, 0, 0, 0.12);
  }

  .message::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 24px;
    background: linear-gradient(135deg, rgba(255, 255, 255, 0.1) 0%, transparent 50%);
    pointer-events: none;
  }

  .copy-btn, .edit-btn, .dots-btn {
    background: none;
    border: none;
    color: var(--primary);
    opacity: 0.5;
    cursor: pointer;
    transition: all 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
    font-size: 13px;
    padding: 4px 6px;
  }

  .copy-btn:hover, .edit-btn:hover, .dots-btn:hover,
  .copy-btn:focus, .edit-btn:focus, .dots-btn:focus {
    opacity: 1;
    transform: scale(1.1);
  }

  .edit-area {
    width: 100%;
    box-sizing: border-box;
    background: rgba(14, 16, 20, 0.6);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 12px;
    font: inherit;
    padding: 8px 12px;
    resize: vertical;
    min-height: 5em;
    backdrop-filter: blur(20px);
  }

  .edit-actions {
    display: flex;
    gap: 8px;
    margin-top: 8px;
  }

  .edit-actions button {
    background: var(--primary);
    color: white;
    border: none;
    border-radius: 8px;
    font-size: 12px;
    padding: 6px 14px;
    cursor: pointer;
    transition: all 0.2s;
    font-weight: 500;
  }

  .edit-actions button:hover {
    background: var(--primary-light);
    transform: translateY(-2px);
    box-shadow: 0 4px 12px rgba(185,185,185, 0.3);
  }

  .edited-tag {
    color: var(--primary);
    opacity: 0.6;
    font-size: 11px;
    margin-left: 8px;
  }

  .details {
    margin-top: 10px;
    border-left: 3px solid var(--primary);
    padding: 8px 12px;
    background: rgba(185,185,185, 0.05);
    border-radius: 0 8px 8px 0;
    font-size: 12px;
    color: var(--text);
    backdrop-filter: blur(10px);
  }

  .details h4 {
    margin: 0 0 6px;
    font-size: 12px;
    color: var(--primary);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    font-weight: 600;
  }

  .details dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 4px 12px;
    margin: 0 0 8px;
  }

  .details dt {
    opacity: 0.65;
    font-weight: 500;
  }

  .details dd {
    margin: 0;
    word-break: break-word;
    color: var(--text);
  }

  .details ul {
    margin: 0 0 8px;
    padding-left: 20px;
  }

  .details .none {
    opacity: 0.5;
    font-style: italic;
  }

  .message.user {
    align-self: flex-end;
    background: rgba(185,185,185, 0.1);
    border-color: rgba(185,185,185, 0.3);
  }

  .message.ai {
    align-self: flex-start;
    background: rgba(232, 234, 237, 0.05);
  }

  .message.system {
    align-self: center;
    background: rgba(185,185,185, 0.05);
    border-color: rgba(185,185,185, 0.2);
    color: var(--text);
    opacity: 0.8;
    font-style: italic;
    font-size: 12px;
  }

  .message.error {
    align-self: center;
    background: rgba(255, 77, 122, 0.1);
    border-color: rgba(255, 77, 122, 0.3);
    color: #ff8b9e;
  }

  .timestamp {
    font-size: 11px;
    color: var(--text);
    opacity: 0.6;
    margin-top: 6px;
  }

  #input-area {
    border-top: 1px solid var(--border);
    padding: 16px 24px;
    background: rgba(20, 23, 28, 0.4);
    backdrop-filter: blur(30px);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    position: relative;
  }

  #input {
    flex: 1 1 220px;
    min-width: 220px;
    background: rgba(11, 13, 16, 0.5);
    border: 1px solid var(--border);
    color: var(--text);
    padding: 12px 20px;
    font-family: inherit;
    font-size: 14px;
    outline: none;
    border-radius: 999px;
    transition: all 0.2s;
    backdrop-filter: blur(10px);
  }

  textarea#input {
    resize: none;
    line-height: 20px;
    height: 46px;
    max-height: 160px;
    overflow-y: hidden;
    display: block;
  }
  textarea#input.multi { border-radius: 22px; overflow-y: auto; }

  #input:focus {
    border-color: var(--primary);
    background: rgba(11, 13, 16, 0.7);
    box-shadow: 0 0 0 3px rgba(185,185,185, 0.1),
                0 2px 8px rgba(185,185,185, 0.15);
  }

  #input:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  #send-btn, #clear-btn, #search-btn {
    border: none;
    cursor: pointer;
    font-family: inherit;
    font-size: 14px;
    border-radius: 999px;
    backdrop-filter: blur(12px);
    transition: all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
    font-weight: 500;
    letter-spacing: 0.3px;
  }

  #send-btn {
    background: rgba(185,185,185, 0.16);
    color: var(--primary-light);
    border: 1px solid rgba(185,185,185, 0.5);
    padding: 12px 26px;
    box-shadow: 0 1px 0 rgba(229, 229, 229, 0.3) inset, 0 8px 22px rgba(168,168,168, 0.18);
  }

  #send-btn:hover {
    background: rgba(185,185,185, 0.28);
    border-color: rgba(185,185,185, 0.8);
    transform: translateY(-2px) scale(1.03);
    box-shadow: 0 1px 0 rgba(229, 229, 229, 0.4) inset, 0 10px 28px rgba(168,168,168, 0.3);
  }

  #send-btn:active {
    transform: translateY(0) scale(0.95);
  }

  /* Compact: one button hides the dials and routing boxes so the input bar is a single slim row. */
  #compact-btn {
    background: rgba(242, 242, 242, 0.07);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 10px 16px;
    min-height: 44px;
    font-family: inherit;
    font-size: 13px;
    cursor: pointer;
    flex: 0 0 auto;
    backdrop-filter: blur(12px);
    transition: all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
  }
  #compact-btn:hover { background: rgba(185,185,185, 0.28); transform: translateY(-2px) scale(1.03); }
  #compact-btn:active { transform: translateY(0) scale(0.95); }
  #input-area.compact #neurons-wrap, #input-area.compact #questions-wrap, #input-area.compact #persistence-wrap, #input-area.compact #route-wrap { display: none; }
  #neurons-wrap, #questions-wrap, #persistence-wrap, #limit-wrap { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; font-size: 12px; }
  #time-limit, .nc-limit-edit { width: 6.5em; font: inherit; font-size: 12px; padding: 2px 6px; border-radius: 6px; border: 1px solid rgba(127,127,127,0.45); background: transparent; color: inherit; }
  #time-limit.bad { border-color: #c0392b; }
  #input-area.compact #limit-wrap { display: none; }
  #neurons, #questions, #persistence { width: 96px; accent-color: #b6b6b6; }
  #neurons-out, #questions-out, #persistence-out { min-width: 2.2em; opacity: 0.8; }
  @media (max-width: 600px) { #neurons-wrap, #questions-wrap, #persistence-wrap { display: none; } }
  /* Auto routing: Auto picks effort, where to answer and how much of the network runs; Instant answers fast; Optimize tidies the prompt. */
  #route-wrap { display: flex; align-items: center; gap: 12px; flex: 0 0 auto; font-size: 12px; }
  .split-agents summary { cursor: pointer; padding: 3px 0; overflow-wrap: anywhere; }
  .split-agents .split-out { white-space: pre-wrap; overflow-wrap: anywhere; margin: 4px 0 8px; padding: 10px 14px; border-radius: 18px; background: rgba(244,244,244,.07); }
  .route-opt { display: flex; align-items: center; gap: 5px; cursor: pointer; white-space: nowrap; }
  .route-opt input { accent-color: #b6b6b6; margin: 0; }
  .route-opt input:disabled + span { opacity: 0.4; }
  @media (max-width: 600px) { #input-area { flex-wrap: wrap; } #route-wrap { order: 9; flex: 1 0 100%; justify-content: center; } }
  #send-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
    transform: none;
  }

  #settings-link {
    background: rgba(242, 242, 242, 0.07);
    color: var(--text);
    padding: 8px 16px;
    border: 1px solid var(--border);
    text-decoration: none;
    display: inline-flex;
    align-items: center;
    border-radius: 999px;
    font-size: 14px;
    font-weight: 500;
    letter-spacing: 0.3px;
    transition: all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  #settings-link:hover {
    background: rgba(185,185,185, 0.2);
    border-color: var(--primary);
    color: var(--primary);
    transform: translateY(-1px);
  }

  #send-btn, #clear-btn, #search-btn, #settings-link, #ncc-toggle { min-height: 44px; }

  .message { overflow-wrap: anywhere; }

  /* Phones and narrow windows: nothing wider than the screen, the input stays above the keyboard and the home bar. */
  @media (max-width: 520px) {
    #header { padding: 12px 16px; flex-wrap: wrap; gap: 8px; }
    #header > div { flex-wrap: wrap; gap: 8px !important; }
    #chat-container { padding: 16px; }
    #input-area { padding: 12px 16px calc(12px + env(safe-area-inset-bottom, 0px)); gap: 8px; }
    #send-btn { padding: 12px 20px; }
    .message { max-width: 94%; }
  }

  #clear-btn, #search-btn {
    background: rgba(242, 242, 242, 0.07);
    color: var(--text);
    padding: 8px 16px;
    border: 1px solid var(--border);
    opacity: 0.7;
  }

  #clear-btn:hover, #search-btn:hover, #search-btn[aria-expanded="true"] {
    background: rgba(185,185,185, 0.2);
    border-color: var(--primary);
    color: var(--primary);
    opacity: 1;
    transform: translateY(-1px);
  }

  *:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }

  .thinking {
    color: var(--primary);
    font-style: italic;
    font-size: 12px;
    align-self: flex-start;
    animation: breathing 2s ease-in-out infinite;
    opacity: 0.7;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border-width: 0;
  }

  @keyframes fadeIn {
    from { opacity: 0; transform: translateY(10px); }
    to { opacity: 1; transform: translateY(0); }
  }

  @keyframes morphicExpand {
    from { opacity: 0; transform: scale(0.92) translateY(8px); }
    to { opacity: 1; transform: scale(1) translateY(0); }
  }

  @keyframes breathing {
    0%, 100% { opacity: 0.4; }
    50% { opacity: 1; }
  }

  @keyframes specularGlow {
    0%, 100% { box-shadow: 0 0 12px currentColor, 0 0 24px rgba(var(--primary), 0.4); }
    50% { box-shadow: 0 0 16px currentColor, 0 0 32px rgba(var(--primary), 0.6); }
  }

  ::-webkit-scrollbar {
    width: 8px;
  }

  ::-webkit-scrollbar-track {
    background: transparent;
  }

  ::-webkit-scrollbar-thumb {
    background: rgba(185,185,185, 0.3);
    border-radius: 4px;
  }

  ::-webkit-scrollbar-thumb:hover {
    background: rgba(185,185,185, 0.5);
  }

  #header, #chat-container, #input-area {
    position: relative;
    z-index: 1;
  }
${VISUAL_CSS}
${ORB_CSS}
${PROMPT_BUTTON_CSS}
${SOURCE_CSS}
${UPLOAD_CSS}
${CHAT_KIT_CSS}
${CHAT_LIST_CSS}
${HARNESS_CSS}
</style>
</head>
<body>
${CHAT_LIST_HTML}
<div id="header">
  <h1><span id="status-dot" class="offline" role="img" aria-label="System status: Offline"></span>Neuroclaw v__APP_VERSION__</h1>
  <div style="display:flex; align-items:center; gap:15px;">
    ${CHAT_LIST_HEADER_HTML}
    <a id="settings-link" href="/settings" aria-label="Open settings">Settings</a>
    <button id="search-btn" aria-label="Search the chat" aria-controls="nc-search" aria-expanded="false">Search</button>
    <button id="clear-btn" aria-label="Clear chat history">Clear</button>
    ${HARNESS_HEADER_HTML}
    <div id="status-text" style="font-size:12px; color:var(--text); opacity:0.6;">Starting...</div>
  </div>
</div>
<div id="nc-search" role="search" hidden>
  <label for="nc-search-input" class="sr-only">Search messages</label>
  <input id="nc-search-input" type="search" placeholder="Search messages" autocomplete="off">
  <output id="nc-search-count" for="nc-search-input"></output>
  <button type="button" id="nc-search-close" aria-label="Close search">Close</button>
</div>
${CHAT_LIST_BANNER_HTML}
<div id="chat-container" role="log" aria-live="polite" aria-atomic="false"></div>
${HARNESS_BAR_HTML}
<div id="nc-replying" hidden></div>
<div id="input-area">
  <label for="input" class="sr-only">Message</label>
  <textarea id="input" rows="1" placeholder="Type a message..." enterkeyhint="send" autofocus></textarea>
  <button type="button" id="compact-btn" aria-controls="neurons-wrap questions-wrap persistence-wrap limit-wrap route-wrap" aria-expanded="true">Hide options</button>
  <label id="neurons-wrap" for="neurons" title="Neurons: how confident it acts. Low asks more questions. High assumes. Very high does it both ways. It does not change how fast it answers: that is the time box beside it.">
    <span class="nc-dim">Neurons</span>
    <input type="range" id="neurons" min="0" max="100" step="5" value="50" aria-label="Neurons, how confident the AI acts, 0 to 100" aria-valuetext="50, balanced">
    <output id="neurons-out" for="neurons">50</output>
  </label>
  <label id="questions-wrap" for="questions" title="Questions: how often it asks when it is not sure. Low assumes and gets on with it. High asks first.">
    <span class="nc-dim">Questions</span>
    <input type="range" id="questions" min="0" max="100" step="5" value="50" aria-label="Questions, how often the AI asks when it is not sure, 0 to 100" aria-valuetext="50, sometimes">
    <output id="questions-out" for="questions">50</output>
  </label>
  <label id="persistence-wrap" for="persistence" title="Persistence: how long it keeps at a task before it answers or gives up. Low stops at the first answer that works. High keeps checking, fixing and trying another way.">
    <span class="nc-dim">Persistence</span>
    <input type="range" id="persistence" min="0" max="100" step="5" value="50" aria-label="Persistence, how long the AI keeps at a task, 0 to 100" aria-valuetext="50, steady">
    <output id="persistence-out" for="persistence">50</output>
  </label>
  <label id="limit-wrap" for="time-limit" title="Answer within: the time shown is how long it is guessed to take. Type your own (30s, 2m, 1h) and it must answer in that time: it runs as much of itself as fits and stops at the limit. Empty = no limit. You can also change it while it answers by clicking its timer.">
    <span class="nc-dim">Answer in</span>
    <input type="text" id="time-limit" size="6" autocomplete="off" spellcheck="false" placeholder="no limit" aria-label="Time limit for the answer, for example 30s or 2m. Empty for no limit.">
  </label>
  ${HARNESS_DIALS_HTML}
  <span id="route-wrap" role="group" aria-label="How the AI picks effort and processor">
    <label class="route-opt" for="route-auto" title="Auto: for each message it picks how hard to try, whether to answer on this device or a bigger computer, and how much of its network to run."><input type="checkbox" id="route-auto" checked><span>Auto</span></label>
    <label class="route-opt" for="route-instant" title="Instant: answer fast. Lowest effort, the lightest engine, and only the most relevant part of the network."><input type="checkbox" id="route-instant"><span>Instant</span></label>
    <label class="route-opt" for="route-optimize" title="Optimize prompt: tidy the message before it is sent (filler and repeats out, nothing added). Not used with Instant."><input type="checkbox" id="route-optimize"><span>Optimize prompt</span></label>
    <label class="route-opt" for="route-split" title="Split: when a message asks for several things, the AI may give each to its own agent and put the answers together. Slower. Asking for it in words (send two agents to ...) works without this switch. Not used with Instant."><input type="checkbox" id="route-split"><span>Split</span></label>
  </span>
  <button id="send-btn">Send</button>
</div>
<script>${VISUAL_CLIENT_JS}</script>
<script>${ORB_CLIENT_JS}</script>
<script>${PROMPT_BUTTON_CLIENT_JS}</script>
<script>${SOURCE_CLIENT_JS}</script>
<script>${UPLOAD_CLIENT_JS}</script>
<script>${CHAT_KIT_CLIENT_JS}</script>
<script>${CHAT_LIST_CLIENT_JS}</script>
<script>
  const chat = document.getElementById('chat-container');
  const input = document.getElementById('input');
  const sendBtn = document.getElementById('send-btn');
  // Neurons: how confident the AI acts (0-100), its own input beside the message. Kept in this browser only.
  // It does not change speed (Zach, Dec 23): time is the "Answer in" box (core/open-model/pace.ts).
${PACE_CLIENT_JS}
  const neuronsEl = document.getElementById('neurons');
  const neuronsOut = document.getElementById('neurons-out');
  const NEURONS_WORDS = [[90, 'certain'], [75, 'assured'], [50, 'balanced'], [25, 'cautious'], [0, 'unsure']];
  function showNeurons() {
    const v = Number(neuronsEl.value);
    const w = NEURONS_WORDS.find(function (x) { return v >= x[0]; })[1];
    neuronsOut.textContent = String(v);
    neuronsEl.setAttribute('aria-valuetext', v + ', ' + w);
    neuronsEl.title = 'Neurons ' + v + ': ' + w + '.';
  }
  try { const saved = localStorage.getItem('nc-neurons'); if (saved !== null && saved !== '') neuronsEl.value = saved; } catch (e) { /* storage may be blocked */ }
  showNeurons();
  neuronsEl.addEventListener('input', function () { showNeurons(); try { localStorage.setItem('nc-neurons', neuronsEl.value); } catch (e) { /* not saved */ } });
  // Answer in: the time limit (core/open-model/pace.ts). Empty, it shows the guessed time (the run clock's guess
  // for a chat turn, GET /api/run-clock?kind=chat&next=1); typed, the AI must answer in that time. Kept in this browser.
  const limitEl = document.getElementById('time-limit');
  function limitMs() {
    const t = limitEl.value.trim();
    if (!t) return null;
    const ms = ncReadTime(t);
    return ms !== null && ms >= 1000 ? ms : null;
  }
  function showLimit() {
    const t = limitEl.value.trim(), ms = limitMs();
    limitEl.classList.toggle('bad', !!t && ms === null);
    limitEl.title = !t ? 'No limit. ' + (limitEl.placeholder.charAt(0) === '~' ? 'Guessed time: ' + limitEl.placeholder.slice(1) + '. ' : '') + 'Type a time (30s, 2m, 1h) and it must answer in it.'
      : ms === null ? 'Not a time it can read. Try 30s, 2m, 1h 30m or 1:30 (1 second at least).'
      : 'It must answer within ' + ncSpanWords(ms) + ': it runs as much of itself as fits, and stops at the limit.';
  }
  function guessLimit() {
    fetch('/api/run-clock?kind=chat&next=1').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (d && d.next && d.next.basis === 'history' && d.next.remainingMs > 0) limitEl.placeholder = '~' + ncSpan(d.next.remainingMs, 'minutes');
      showLimit();
    }).catch(function () {});
  }
  try { const savedLimit = localStorage.getItem('nc-time-limit'); if (savedLimit) limitEl.value = savedLimit; } catch (e) { /* storage may be blocked */ }
  showLimit(); guessLimit();
  limitEl.addEventListener('input', function () { showLimit(); try { localStorage.setItem('nc-time-limit', limitEl.value.trim()); } catch (e) { /* not saved */ } });
  limitEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); input.focus(); } });
  // Questions: how often the AI asks when it is not sure (0-100), its own input beside the message. Kept in this browser only.
  const questionsEl = document.getElementById('questions');
  const questionsOut = document.getElementById('questions-out');
  const QUESTIONS_WORDS = [[90, 'always'], [70, 'often'], [40, 'sometimes'], [15, 'rarely'], [0, 'never']];
  function showQuestions() {
    const v = Number(questionsEl.value);
    const w = QUESTIONS_WORDS.find(function (x) { return v >= x[0]; })[1];
    questionsOut.textContent = String(v);
    questionsEl.setAttribute('aria-valuetext', v + ', ' + w);
  }
  try { const savedQ = localStorage.getItem('nc-questions'); if (savedQ !== null && savedQ !== '') questionsEl.value = savedQ; } catch (e) { /* storage may be blocked */ }
  showQuestions();
  questionsEl.addEventListener('input', function () { showQuestions(); try { localStorage.setItem('nc-questions', questionsEl.value); } catch (e) { /* not saved */ } });
  // Persistence: how long the AI keeps at a task (0-100), sent as the effort dial (core/effort.ts: how many times it
  // checks its answer, and in the tool harness how many steps it may take). Kept in this browser only.
  const persistenceEl = document.getElementById('persistence');
  const persistenceOut = document.getElementById('persistence-out');
  const PERSISTENCE_WORDS = [[90, 'relentless'], [70, 'thorough'], [40, 'steady'], [15, 'light'], [0, 'first answer']];
  function showPersistence() {
    const v = Number(persistenceEl.value);
    const w = PERSISTENCE_WORDS.find(function (x) { return v >= x[0]; })[1];
    persistenceOut.textContent = String(v);
    persistenceEl.setAttribute('aria-valuetext', v + ', ' + w);
  }
  try { const savedP = localStorage.getItem('nc-persistence'); if (savedP !== null && savedP !== '') persistenceEl.value = savedP; } catch (e) { /* storage may be blocked */ }
  showPersistence();
  persistenceEl.addEventListener('input', function () { showPersistence(); try { localStorage.setItem('nc-persistence', persistenceEl.value); } catch (e) { /* not saved */ } });
  // Auto routing switches. Auto is on unless it was turned off; Instant and Optimize start off. Kept in this browser only.
  const routeAutoEl = document.getElementById('route-auto');
  const routeInstantEl = document.getElementById('route-instant');
  const routeOptimizeEl = document.getElementById('route-optimize');
  const routeSplitEl = document.getElementById('route-split');
  function loadRoute(el, key, fallback) {
    let v = fallback;
    try { const saved = localStorage.getItem(key); if (saved === '1' || saved === '0') v = saved === '1'; } catch (e) { /* storage may be blocked */ }
    el.checked = v;
    el.addEventListener('change', function () { showRoute(); try { localStorage.setItem(key, el.checked ? '1' : '0'); } catch (e) { /* not saved */ } });
  }
  // Instant answers at once, so it needs Auto's picking and has no use for a tidy-up first.
  function showRoute() {
    if (routeInstantEl.checked) routeAutoEl.checked = true;
    routeAutoEl.disabled = routeInstantEl.checked;
    routeOptimizeEl.disabled = routeInstantEl.checked;
    routeSplitEl.disabled = routeInstantEl.checked;
    // With Auto on the AI picks how often to ask, so the slider is not used.
    questionsEl.disabled = routeAutoEl.checked;
    document.getElementById('questions-wrap').style.opacity = routeAutoEl.checked ? '0.4' : '';
    const qw = document.getElementById('questions-wrap');
    if (!qw.dataset.title) qw.dataset.title = qw.title;
    qw.title = routeAutoEl.checked ? 'Questions: Auto picks this for each message. Turn Auto off to set it by hand.' : qw.dataset.title;
    // Persistence works the same way: Auto picks the effort for each message.
    persistenceEl.disabled = routeAutoEl.checked;
    const pw = document.getElementById('persistence-wrap');
    pw.style.opacity = routeAutoEl.checked ? '0.4' : '';
    if (!pw.dataset.title) pw.dataset.title = pw.title;
    pw.title = routeAutoEl.checked ? 'Persistence: Auto picks this for each message. Turn Auto off to set it by hand.' : pw.dataset.title;
  }
  loadRoute(routeAutoEl, 'nc-route-auto', true);
  loadRoute(routeInstantEl, 'nc-route-instant', false);
  loadRoute(routeOptimizeEl, 'nc-route-optimize', false);
  loadRoute(routeSplitEl, 'nc-route-split', false);
  showRoute();
  const clearBtn = document.getElementById('clear-btn');
  const statusDot = document.getElementById('status-dot');
  const statusText = document.getElementById('status-text');
  // Settings > Chat > "Remember chats". Off, every new chat starts incognito. The choice is kept on the server
  // (shared by every device) and mirrored here so the first paint after a reload already knows it.
  let keepHistory = true;
  try { keepHistory = localStorage.getItem('nc_keep_hist') !== '0'; } catch (e) { /* storage blocked */ }
  // Settings > Sources: 'focus' opens a source at its passage, 'link' opens the bare page, 'off' asks for none and shows
  // the titles as plain words. Mirrored in localStorage so the first paint after a reload already knows it.
  let sourceMode = 'focus';
  try { sourceMode = localStorage.getItem('nc_sources') || 'focus'; } catch (e) { /* storage blocked */ }
  // Every chat is the one kind of chat, kept by the chat list (interface/chat-list.ts): on the server, or only in
  // this page's memory when it is incognito. The list installs itself further down and loads the chat to show.
  let chatHistory = [];
  const save = () => { if (window.ncChats) ncChats.save(); };
  fetch('/api/app-settings').then(r => r.ok ? r.json() : null).then(j => {
    if (!j || !j.settings) return;
    keepHistory = j.settings.chat.keepLocalHistory !== false;
    if (j.settings.sources) {
      sourceMode = j.settings.sources.show === false ? 'off' : (j.settings.sources.focus === false ? 'link' : 'focus');
      try { localStorage.setItem('nc_sources', sourceMode); } catch (e) { /* storage blocked */ }
    }
    try { localStorage.setItem('nc_keep_hist', keepHistory ? '1' : '0'); } catch (e) { /* storage blocked */ }
  }).catch(() => { /* offline or signed out: keep the local choice */ });
  /** One "label: value" row, skipped entirely when there is no value. */
  function row(dl, label, value) {
    if (value === null || value === undefined || value === '') return;
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = String(value);
    dl.appendChild(dt);
    dl.appendChild(dd);
  }

  /** Which agents a reply was split between: each one's part, how it went, and what it wrote (closed until opened). */
  function splitPanel(s) {
    const wrap = document.createElement('div');
    wrap.className = 'split-agents';
    const h = document.createElement('h4');
    h.textContent = 'Split between ' + s.parts.length + ' agents';
    wrap.appendChild(h);
    s.parts.forEach((p) => {
      const item = document.createElement('details');
      const sum = document.createElement('summary');
      const took = p.ms >= 10000 ? Math.round(p.ms / 1000) + ' s' : (p.ms / 1000).toFixed(1) + ' s';
      sum.textContent = p.name + ': ' + p.task + ' (' + (p.status === 'done' ? took + (p.cut ? ', cut short' : '') : p.status === 'failed' ? 'failed' : 'not started') + ')';
      item.appendChild(sum);
      const body = document.createElement('div');
      body.className = 'split-out';
      body.textContent = p.status === 'done' ? p.text : (p.why || '');
      item.appendChild(body);
      if (p.tools && p.tools.length) { const t = document.createElement('div'); t.className = 'none'; t.textContent = 'Tools: ' + p.tools.join(', '); item.appendChild(t); }
      wrap.appendChild(item);
    });
    if (s.notes && s.notes.length) {
      const item = document.createElement('details');
      const sum = document.createElement('summary');
      sum.textContent = 'What they told each other (' + s.notes.length + ')';
      item.appendChild(sum);
      const ul = document.createElement('ul');
      s.notes.forEach((n) => { const li = document.createElement('li'); li.textContent = n.from + (n.to === '*' ? '' : ' to ' + n.to) + ': ' + n.text; ul.appendChild(li); });
      item.appendChild(ul);
      wrap.appendChild(item);
    }
    return wrap;
  }

  /**
   * What the answer was built from.
   *
   * Renders only what the turn actually recorded. A section with nothing in
   * it says so rather than being hidden -- "no prompting skills applied" is a
   * real and useful answer, and hiding it would make an empty panel look like
   * a broken one.
   */
  function detailsPanel(d) {
    const box = document.createElement('div');
    box.className = 'details';
    const head = document.createElement('h4');
    head.textContent = 'How this answer was built';
    box.appendChild(head);
    if (!d) {
      const p = document.createElement('div');
      p.className = 'none';
      p.textContent = 'No details recorded for this response.';
      box.appendChild(p);
      return box;
    }

    const dl = document.createElement('dl');
    if (d.route) row(dl, 'routed to', d.route.capability + ' (confidence ' + d.route.confidence + ')');
    if (d.autoRoute) {
      const r = d.autoRoute;
      row(dl, 'effort', r.effort.level + ' (' + r.effort.mode + ', ' + (r.effort.source === 'auto' ? 'picked for this message' : r.effort.source === 'manual' ? 'set by hand' : 'instant') + ')');
      if (r.questions) row(dl, 'questions', r.questions.level + ' (' + r.questions.mode + ', ' + (r.questions.source === 'auto' ? 'picked for this message' : r.questions.source === 'manual' ? 'set by hand' : 'instant never asks') + ')');
      row(dl, 'answered', (r.where === 'cloud' ? 'on a bigger computer' : 'on this device') + ' (' + r.engine + ')');
      row(dl, 'processor', r.compute.islandsTotal ? Math.round(r.compute.share * 100) + '%: ' + r.compute.islandsRun.length + ' of ' + r.compute.islandsTotal + ' islands run' : 'whole network (no islands found yet)');
      if (r.code) row(dl, 'code job', r.code.task + (r.code.language ? ' in ' + r.code.language : '') + ', ' + r.code.difficulty);
      if (r.prompt.optimized) row(dl, 'prompt tidied', r.prompt.changes.join(', '));
    }
    if (d.emotion) row(dl, 'read as', 'valence ' + d.emotion.valence + ', arousal ' + d.emotion.arousal);
    if (d.mesh) row(dl, 'mesh', d.mesh.neurons + ' neurons x ' + d.mesh.dimensions + ' dimensions');
    if (d.zipBytes) row(dl, 'zip loop', d.zipBytes + ' archive bytes through the bit neurons');
    if (d.ms !== undefined) row(dl, 'took', d.ms + ' ms');
    if (d.pace) {
      // The answer's time limit (core/open-model/pace.ts): what was asked and what it measured.
      const p = d.pace, sec = function (ms) { return ms >= 10000 ? Math.round(ms / 1000) + ' s' : (ms / 1000).toFixed(1) + ' s'; };
      row(dl, 'response time', sec(p.totalMs) + ' in all, first word after ' + sec(p.firstPieceMs) + ', ' + p.wordsPerSecond + ' words/s');
      row(dl, 'asked for', p.limitMs !== null && p.limitMs !== undefined ? 'an answer within ' + sec(p.limitMs) + (p.cutAtLimit ? ' (it stopped at the limit)' : ' (kept)') : ncPaceWords(p.targetMs));
      row(dl, 'AI size', p.canShrink ? p.islandsAvg + ' of ' + p.islandsFull + ' islands a piece' : 'whole (this model has no islands to leave out)');
    }
    if (dl.children.length) box.appendChild(dl);
    if (d.split && d.split.parts) box.appendChild(splitPanel(d.split));

    const skills = document.createElement('div');
    const sh = document.createElement('h4');
    sh.textContent = 'Prompting skills zipped in';
    skills.appendChild(sh);
    if (d.skills && d.skills.length) {
      const ul = document.createElement('ul');
      d.skills.forEach(t => { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
      skills.appendChild(ul);
    } else {
      const p = document.createElement('div');
      p.className = 'none';
      p.textContent = 'none applied';
      skills.appendChild(p);
    }
    box.appendChild(skills);

    const recall = document.createElement('div');
    const rh = document.createElement('h4');
    rh.textContent = 'Recalled from memory';
    recall.appendChild(rh);
    if (d.recalled && d.recalled.length) {
      const ul = document.createElement('ul');
      d.recalled.forEach(r => {
        const li = document.createElement('li');
        li.textContent = '[' + r.similarity + '] ' + r.text;
        ul.appendChild(li);
      });
      recall.appendChild(ul);
    } else {
      const p = document.createElement('div');
      p.className = 'none';
      p.textContent = 'nothing recalled';
      recall.appendChild(p);
    }
    box.appendChild(recall);
    return box;
  }

  function editedTag() {
    const tag = document.createElement('span');
    tag.className = 'edited-tag';
    tag.textContent = '(edited)';
    return tag;
  }

  /**
   * Swap the reply for a textarea, and put it back on save or cancel.
   *
   * The edit is applied to the transcript immediately and reported to the
   * server afterwards. That order is deliberate: the user's own transcript
   * must not depend on the network, and a correction that fails to file is
   * still a correction they made.
   */
  function openEditor(div, content, ts, pen, entry, onSaved) {
    if (div.querySelector('.edit-area')) return;
    const before = content.textContent;
    const area = document.createElement('textarea');
    area.className = 'edit-area';
    area.value = before;
    area.setAttribute('aria-label', 'Edit the AI response');
    const actions = document.createElement('div');
    actions.className = 'edit-actions';
    // saveBtn, not save: the outer scope already has a save() that persists
    // the transcript to localStorage, and shadowing it here means the edit
    // renders and is never stored.
    const saveBtn = document.createElement('button');
    saveBtn.textContent = 'Save';
    const cancel = document.createElement('button');
    cancel.textContent = 'Cancel';
    actions.appendChild(saveBtn);
    actions.appendChild(cancel);

    content.style.display = 'none';
    pen.disabled = true;
    div.insertBefore(area, ts);
    div.insertBefore(actions, ts);
    area.focus();

    const close = () => {
      area.remove();
      actions.remove();
      content.style.display = '';
      pen.disabled = false;
    };
    cancel.onclick = close;
    area.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

    saveBtn.onclick = async () => {
      const next = area.value;
      if (next.trim() === '' || next === before) { close(); return; }
      content.textContent = next;
      onSaved(next);
      // The prompt that produced this reply, for the mistake record: the last
      // user turn before it.
      let prompt = '';
      if (entry) {
        const at = chatHistory.indexOf(entry);
        for (let i = at - 1; i >= 0; i--) {
          if (chatHistory[i].role === 'user') { prompt = chatHistory[i].content; break; }
        }
        entry.content = next;
        entry.edited = true;
        save();
      }
      if (!ts.querySelector('.edited-tag')) ts.appendChild(editedTag());
      close();
      try {
        await fetch('/api/chat/correct', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({ original: before, corrected: next, prompt })
        });
      } catch { /* the transcript is already fixed; filing it can wait */ }
    };
  }

  // What the voice orb is asked to play: the reply as written (visual blocks kept, so a visual can be cast onto the
  // orb), the question that led to it, and the details of its turn.
  function orbBody(entry, text) {
    let question = '';
    if (entry) {
      const at = chatHistory.indexOf(entry);
      for (let i = at - 1; i >= 0; i--) {
        if (chatHistory[i].role === 'user') { question = ncVisuals.plain(chatHistory[i].content); break; }
      }
    }
    return { message: question, response: text, details: entry && entry.details };
  }
  // Ctrl+Alt+Space, with this page focused, opens the orb on the latest reply, and closes it again.
  function toggleOrb() {
    ncOrb.toggleOpen(() => {
      let last = null;
      for (let i = chatHistory.length - 1; i >= 0; i--) { if (chatHistory[i].role === 'assistant') { last = chatHistory[i]; break; } }
      ncOrb.openReply(last ? orbBody(last, last.content) : null);
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || !e.ctrlKey || !e.altKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    toggleOrb();
  });

  // Chat-kit helpers (interface/chat-kit.ts): ids, dates between days, reactions, replies, receipts, the bar.
  const NL = String.fromCharCode(10);
  let lastDayKey = null;
  let replyTo = null;
  let unread = 0;
  const baseTitle = document.title;
  const replyingBar = document.getElementById('nc-replying');
  function newId() { return 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function ensureId(entry) { if (entry && !entry.id) entry.id = newId(); return entry; }
  function snippet(text) { const t = ncVisuals.plain(text || '').split('[visual]').join(' ').split(NL).join(' ').trim(); return t.length > 140 ? t.slice(0, 139) + '…' : t; }
  // What the server gets for a turn: a quoted reply goes first, as a quote, so the AI knows what you answered.
  function wireText(e) {
    const body = ncVisuals.plain(e.content);
    return e.replyTo ? '> ' + e.replyTo.who + ': ' + e.replyTo.text + NL + NL + body : body;
  }
  function nearBottom() { return chat.scrollHeight - chat.scrollTop - chat.clientHeight < 90; }
  const jumpBtn = document.createElement('button');
  jumpBtn.type = 'button';
  jumpBtn.id = 'nc-jump';
  jumpBtn.hidden = true;
  jumpBtn.textContent = 'Latest ↓';
  jumpBtn.setAttribute('aria-label', 'Jump to the latest message');
  jumpBtn.onclick = () => { chat.scrollTop = chat.scrollHeight; jumpBtn.hidden = true; };
  document.getElementById('input-area').appendChild(jumpBtn);
  chat.addEventListener('scroll', () => { if (nearBottom()) jumpBtn.hidden = true; });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { unread = 0; document.title = baseTitle; } });
  function findDiv(id) { return id ? chat.querySelector('.message[data-id="' + id + '"]') : null; }
  function showReplying() {
    replyingBar.textContent = '';
    replyingBar.hidden = !replyTo;
    if (!replyTo) return;
    const q = document.createElement('div');
    q.className = 'nc-quote';
    const b = document.createElement('b');
    b.textContent = 'Replying to ' + replyTo.who;
    q.appendChild(b);
    q.appendChild(document.createTextNode(replyTo.text));
    const x = document.createElement('button');
    x.type = 'button';
    x.textContent = '×';
    x.setAttribute('aria-label', 'Cancel the reply');
    x.onclick = () => { replyTo = null; showReplying(); input.focus(); };
    replyingBar.appendChild(q);
    replyingBar.appendChild(x);
  }
  function startReply(entry) {
    replyTo = { id: entry.id, who: entry.role === 'user' ? 'You' : 'Neuroclaw', text: snippet(entry.content) };
    showReplying();
    input.focus();
  }
  function renderReactions(box, entry) {
    box.textContent = '';
    (entry.reactions || []).forEach((emoji) => {
      const r = document.createElement('button');
      r.type = 'button';
      r.className = 'nc-reaction';
      r.textContent = emoji;
      r.title = 'You reacted ' + emoji + '. Click to take it back.';
      r.setAttribute('aria-label', 'Remove your ' + emoji + ' reaction');
      r.onclick = () => toggleReaction(box, entry, emoji);
      box.appendChild(r);
    });
    // The AI's own reactions (chat-tools.ts react): shown, not clickable.
    (entry.aiReactions || []).forEach((emoji) => {
      const r = document.createElement('span');
      r.className = 'nc-reaction nc-ai';
      r.textContent = emoji;
      r.title = 'Neuroclaw reacted ' + emoji;
      r.setAttribute('role', 'img');
      r.setAttribute('aria-label', 'Neuroclaw reacted ' + emoji);
      box.appendChild(r);
    });
  }
  function toggleReaction(box, entry, emoji) {
    const list = entry.reactions || [];
    const at = list.indexOf(emoji);
    if (at >= 0) list.splice(at, 1); else list.push(emoji);
    // Self-learning: a thumbs up or down on the newest reply rates it (/api/self-learn; ignored when learning is off).
    if (at < 0 && entry.role === 'assistant' && (emoji === '👍' || emoji === '👎' || emoji === '❤️')) {
      const lastAi = chatHistory.filter((e) => e.role === 'assistant').pop();
      if (lastAi === entry) fetch('/api/self-learn', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'feedback', good: emoji !== '👎' }) }).catch(() => {});
    }
    entry.reactions = list;
    if (!list.length) delete entry.reactions;
    save();
    renderReactions(box, entry);
  }
  function setReceipt(entry, status) {
    entry.status = status;
    save();
    const div = findDiv(entry.id);
    const slot = div && div.querySelector('.nc-receipt-slot');
    if (slot) drawReceipt(slot, entry);
  }
  function drawReceipt(slot, entry) {
    slot.textContent = '';
    if (!entry.status) return;
    const r = document.createElement('span');
    r.className = 'nc-receipt' + (entry.status === 'failed' ? ' failed' : '');
    r.textContent = entry.status === 'read' ? '✓✓ Read' : entry.status === 'failed' ? 'Not delivered' : '✓ Sent';
    slot.appendChild(r);
    if (entry.status === 'failed') {
      const again = document.createElement('button');
      again.type = 'button';
      again.className = 'nc-retry';
      again.textContent = 'Retry';
      again.onclick = () => {
        if (inFlight) return;
        const at = chatHistory.indexOf(entry);
        if (at >= 0) chatHistory.splice(at, 1);
        save();
        renderAll();
        replyTo = entry.replyTo || null;
        sendMessage(entry.content);
      };
      slot.appendChild(again);
    }
  }
  function deleteEntry(entry) {
    const at = chatHistory.indexOf(entry);
    if (at < 0) return;
    chatHistory.splice(at, 1);
    save();
    renderAll();
    ncChat.toast('Message deleted', 'Undo', () => {
      chatHistory.splice(Math.min(at, chatHistory.length), 0, entry);
      save();
      renderAll();
    });
  }
  // Edit one of your own messages in place. It changes the transcript (and so what the AI sees next turn); it is
  // not sent again.
  function editOwn(div, content, entry, done) {
    if (div.querySelector('.edit-area')) return;
    const area = document.createElement('textarea');
    area.className = 'edit-area';
    area.value = entry.content;
    area.setAttribute('aria-label', 'Edit your message');
    const actions = document.createElement('div');
    actions.className = 'edit-actions';
    const ok = document.createElement('button');
    ok.textContent = 'Save';
    const no = document.createElement('button');
    no.textContent = 'Cancel';
    actions.appendChild(ok);
    actions.appendChild(no);
    content.style.display = 'none';
    content.after(area, actions);
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
    const close = () => { area.remove(); actions.remove(); content.style.display = ''; };
    no.onclick = close;
    ok.onclick = () => {
      const next = area.value;
      if (!next.trim() || next === entry.content) { close(); return; }
      entry.content = next;
      entry.edited = true;
      save();
      close();
      done(next);
    };
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ok.click(); }
    });
  }
  function toolButton(bar, label, title, onClick, cls) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.title = title;
    b.setAttribute('aria-label', title);
    if (cls) b.className = cls;
    b.onclick = (e) => { e.stopPropagation(); onClick(b); };
    bar.appendChild(b);
    return b;
  }
  function renderAll() {
    chat.textContent = '';
    lastDayKey = null;
    if (chatHistory.length) {
      chatHistory.forEach(m => addMessage(m.role === 'user' ? 'user' : 'ai', m.content, m.time, ensureId(m)));
    } else {
      addMessage('system', 'Neuroclaw ready. Type a message.');
    }
    chat.scrollTop = chat.scrollHeight;
    jumpBtn.hidden = true;
  }

  function addMessage(type, text, time, entry) {
    const follow = nearBottom() || type === 'user';
    if (entry && entry.at) {
      const key = ncChat.dayKey(entry.at);
      if (key !== lastDayKey) {
        lastDayKey = key;
        const day = document.createElement('div');
        day.className = 'nc-day';
        day.textContent = ncChat.dayLabel(entry.at);
        chat.appendChild(day);
      }
    }
    const div = document.createElement('div');
    div.className = 'message ' + type;
    if (entry) { ensureId(entry); div.dataset.id = entry.id; }
    if (entry && entry.replyTo) {
      const q = document.createElement('button');
      q.type = 'button';
      q.className = 'nc-quote';
      q.title = 'Show the message this replies to';
      const b = document.createElement('b');
      b.textContent = entry.replyTo.who;
      q.appendChild(b);
      q.appendChild(document.createTextNode(entry.replyTo.text));
      q.onclick = () => {
        const to = findDiv(entry.replyTo.id);
        if (!to) { ncChat.toast('That message is no longer in the chat'); return; }
        to.scrollIntoView({ block: 'center', behavior: 'smooth' });
        to.classList.remove('nc-flash');
        void to.offsetWidth;
        to.classList.add('nc-flash');
      };
      div.appendChild(q);
    }
    // current is what this message says NOW -- an edit changes it, and Copy
    // and the next edit both have to pick up the change rather than the text
    // this message was first rendered with.
    let current = text;
    if (type === 'ai') {
      const btn = document.createElement('button');
      btn.className = 'copy-btn';
      btn.textContent = 'Copy';
      btn.setAttribute('aria-label', 'Copy AI response');
      btn.onclick = () => {
        navigator.clipboard.writeText(current);
        btn.textContent = 'Copied!';
        setTimeout(() => btn.textContent = 'Copy', 2000);
      };
      div.appendChild(btn);
    }
    const content = document.createElement('div');
    // A visual in the message is drawn as a live panel and the prose around it stays text. content holds only
    // the prose, so a message with a panel gets no pen: editing the prose alone would drop the panel's code.
    const drawn = (type === 'ai' || type === 'user') ? ncVisuals.split(text) : [];
    const hasVisual = drawn.some(p => p.kind === 'visual');
    content.textContent = hasVisual ? drawn.filter(p => p.kind === 'text').map(p => p.text).join('\\n') : text;
    if (hasVisual && !content.textContent) content.style.display = 'none';
    // Prompt buttons: [[ask: Label | prompt]] anywhere in the AI's prose becomes a button, and a click sends the
    // prompt as the next turn. Like a panel, a reply with buttons gets no pen: editing the flattened text would
    // drop the prompts the buttons carry.
    const proseWithButtons = type === 'ai' ? content.textContent : '';
    const hasButtons = !!proseWithButtons && ncButtons.has(proseWithButtons);
    // Sources: [[source: Title | address | passage]] becomes a link chip (see interface/sources.ts). The prose between
    // chips can still carry prompt buttons. A reply with chips gets no pen, for the same reason as buttons.
    const hasSources = !!proseWithButtons && ncSources.has(proseWithButtons);
    if (hasSources) {
      ncSources.render(content, proseWithButtons, sourceMode, (el, t) => {
        if (ncButtons.has(t)) ncButtons.render(el, t, (prompt) => sendMessage(prompt)); else el.textContent = t;
      });
    } else if (hasButtons) ncButtons.render(content, proseWithButtons, (prompt) => sendMessage(prompt));
    else if (!hasVisual && type === 'user') { content.className = 'nc-body'; ncChat.linkify(content, text); }
    else if (!hasVisual && type === 'ai' && ncChat.hasLink(text)) ncChat.linkify(content, text);
    // The reply's own line breaks are kept: without them code, lists and the parts of a split run into one line.
    if (type === 'ai') content.style.whiteSpace = 'pre-wrap';
    div.appendChild(content);
    if (hasVisual) ncVisuals.attach(div, text);
    div.ncText = () => current;
    // Reactions under the bubble, and the bar of quick actions above it (hover, keyboard focus, or a tap).
    if (entry && (type === 'user' || type === 'ai')) {
      const reactions = document.createElement('div');
      reactions.className = 'nc-reactions';
      renderReactions(reactions, entry);
      const bar = document.createElement('div');
      bar.className = 'nc-tools';
      bar.setAttribute('role', 'toolbar');
      bar.setAttribute('aria-label', 'Message actions');
      ncChat.quick.forEach((emoji) => toolButton(bar, emoji, 'React ' + emoji, () => toggleReaction(reactions, entry, emoji), 'nc-quick'));
      toolButton(bar, '＋', 'React with another emoji', (b) => ncChat.openPicker(b, (emoji) => {
        if (!(entry.reactions || []).includes(emoji)) toggleReaction(reactions, entry, emoji);
      }, true), 'nc-quick');
      const sep = document.createElement('span');
      sep.className = 'nc-sep';
      bar.appendChild(sep);
      toolButton(bar, 'Reply', 'Reply to this message', () => startReply(entry));
      if (type === 'user') {
        toolButton(bar, 'Copy', 'Copy this message', (b) => {
          navigator.clipboard.writeText(current).then(() => { b.textContent = 'Copied!'; setTimeout(() => { b.textContent = 'Copy'; }, 1500); }, () => {});
        });
        if (!hasVisual) toolButton(bar, 'Edit', 'Edit your message', () => editOwn(div, content, entry, (next) => {
          current = next;
          ncChat.linkify(content, next);
          if (!ts.querySelector('.edited-tag')) ts.appendChild(editedTag());
        }));
      }
      toolButton(bar, 'Delete', 'Delete this message', () => deleteEntry(entry));
      div.appendChild(bar);
      div.appendChild(reactions);
      // Keyboard: the bar is hidden until the message has focus, and a hidden button cannot take focus, so the
      // message itself is a Tab stop. Focus on it opens the bar (:focus-within); the next Tab goes into the bar.
      div.tabIndex = 0;
      div.setAttribute('aria-label', (type === 'user' ? 'Your message' : 'Reply') + '. Tab for actions.');
      // A tap on a phone opens the bar for this message (and closes it on the others).
      div.addEventListener('click', (e) => {
        if (e.target.closest('button, a, textarea, input, .nc-visual')) return;
        const open = !div.classList.contains('nc-tools-open');
        chat.querySelectorAll('.nc-tools-open').forEach((d) => d.classList.remove('nc-tools-open'));
        if (open) div.classList.add('nc-tools-open');
      });
    }
    const ts = document.createElement('div');
    ts.className = 'timestamp';
    if (type === 'ai') {
      // The pen, underneath the reply. Editing what the AI said is the most
      // valuable signal this thing gets and there was no way to give it: the
      // UI could copy a wrong answer but not fix one, so it stayed wrong in
      // the transcript, in memory, and in whatever the next turn was grounded
      // on.
      const pen = document.createElement('button');
      pen.className = 'edit-btn';
      pen.textContent = '\uD83D\uDD8A\uFE0F';
      pen.title = 'Edit what the AI said';
      pen.setAttribute('aria-label', 'Edit what the AI said');
      pen.onclick = () => openEditor(div, content, ts, pen, entry, (next) => { current = next; });
      if (!hasVisual && !hasButtons && !hasSources) ts.appendChild(pen);

      // Three dots, next to the pen: what the answer was built from. Closed
      // by default -- it is reference, not part of reading the reply.
      const dots = document.createElement('button');
      dots.className = 'dots-btn';
      dots.textContent = '\u22EF';
      dots.title = 'How this answer was built';
      dots.setAttribute('aria-label', 'How this answer was built');
      dots.setAttribute('aria-expanded', 'false');
      let panel = null;
      dots.onclick = () => {
        if (panel) {
          panel.remove();
          panel = null;
          dots.setAttribute('aria-expanded', 'false');
          return;
        }
        panel = detailsPanel(entry && entry.details);
        div.appendChild(panel);
        dots.setAttribute('aria-expanded', 'true');
      };
      ts.appendChild(dots);

      // Zip, next to the dots: this reply as response/, plugins/ and prompts/ (interface/response-bundle.ts).
      const zip = document.createElement('button');
      zip.className = 'dots-btn';
      zip.textContent = 'Zip';
      zip.title = 'Download this reply as a zip: the response, the plugins it used and prompts to send next';
      zip.setAttribute('aria-label', 'Download this reply as a zip');
      zip.onclick = async () => {
        let question = '';
        if (entry) {
          const at = chatHistory.indexOf(entry);
          for (let i = at - 1; i >= 0; i--) {
            if (chatHistory[i].role === 'user') { question = ncVisuals.plain(chatHistory[i].content); break; }
          }
        }
        // The message the person sent after this reply, if there is one: the guess in prediction/ is scored against it.
        let actualNext = undefined;
        if (entry) {
          const here = chatHistory.indexOf(entry);
          for (let i = here + 1; i < chatHistory.length; i++) {
            if (chatHistory[i].role === 'user') { actualNext = ncVisuals.plain(chatHistory[i].content); break; }
          }
        }
        zip.disabled = true;
        try {
          const r = await fetch('/api/chat/bundle', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ message: question, response: ncVisuals.plain(current), details: entry && entry.details, prediction: (entry && entry.prediction) || undefined, actualNext })
          });
          if (!r.ok) throw new Error('no zip');
          const url = URL.createObjectURL(await r.blob());
          const a = document.createElement('a');
          a.href = url;
          a.download = 'neuroclaw-reply.zip';
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 10000);
        } catch { zip.textContent = 'Zip failed'; setTimeout(() => { zip.textContent = 'Zip'; }, 2000); }
        finally { zip.disabled = false; }
      };
      ts.appendChild(zip);

      // Orb, next to Zip: the reply's audio file (or the system voice) on a circle that swells with the volume.
      const orb = document.createElement('button');
      orb.className = 'dots-btn orb-btn';
      orb.textContent = 'Orb';
      orb.title = 'Hear this reply on the voice orb (Ctrl+Alt+Space)';
      orb.setAttribute('aria-label', 'Play this reply on the voice orb');
      orb.onclick = () => ncOrb.openReply(orbBody(entry, current));
      ts.appendChild(orb);
    }
    const stamp = document.createElement('span');
    stamp.textContent = time || new Date().toLocaleTimeString();
    if (entry && entry.at) stamp.title = ncChat.fullTime(entry.at);
    ts.appendChild(stamp);
    if (entry && entry.edited) ts.appendChild(editedTag());
    if (type === 'user' && entry) {
      const slot = document.createElement('span');
      slot.className = 'nc-receipt-slot';
      drawReceipt(slot, entry);
      ts.appendChild(slot);
    }
    div.appendChild(ts);
    chat.appendChild(div);
    if (follow) chat.scrollTop = chat.scrollHeight;
    else if (type === 'ai') jumpBtn.hidden = false;
  }
  let thinkTimer = 0, hiveTimer = 0, thinkCmds = null, thinkRoll = null, thinkClock = null;
  function addThinking() {
    input.disabled = true;
    sendBtn.disabled = true;
    chat.setAttribute('aria-busy', 'true');
    const div = document.createElement('div');
    div.className = 'thinking nc-typing';
    div.id = 'thinking-indicator';
    // The thinking icon (interface/thinking-icon.ts): a turning Platonic solid, more faces for more thinking power
    // (the Neurons dial; Instant is the tetrahedron). Then the word, and the seconds so far once it takes a while.
    const level = ncThinkLevel(Number(neuronsEl.value), routeInstantEl.checked);
    const baseTitle = 'Neuroclaw is thinking with ' + neuronsEl.value + ' neurons: ' + NC_SOLIDS[level].name + ' (' + NC_SOLIDS[level].faces + ' faces)';
    div.title = baseTitle;
    const icon = ncThinkSolid(level, 30);
    div.appendChild(icon);
    // The hive at work: one small solid circling the big one for each hive agent (a thinking agent at this turn's
    // power, one only working a few steps lower). Asked every 2 s while the bubble is up.
    const hiveLook = () => fetch('/api/hive-agents').then((r) => r.ok ? r.json() : null).then((d) => {
      if (!icon.isConnected || !d || !Array.isArray(d.agents)) return;
      const busy = d.agents.filter((a) => a.thinking || a.working);
      icon.ncHive(busy.map((a) => a.thinking ? level : Math.max(0, level - 4)));
      div.title = baseTitle + (busy.length ? ' · hive: ' + busy.length + ' at work' : '');
    }).catch(() => {});
    hiveLook();
    hiveTimer = setInterval(hiveLook, 2000);
    const word = document.createElement('span');
    word.className = 'nc-think-word';
    word.textContent = 'Thinking';
    word.setAttribute('aria-hidden', 'true');
    div.appendChild(word);
    const started = Date.now();
    // The run clock (ncRunTimer, chat-kit.ts): the time so far, rolling up from seconds to minutes, hours, days, weeks
    // and months, and a guess of how much longer this turn will take (GET /api/run-clock).
    // A click on it changes the answer's time limit while it writes (POST /api/time-limit).
    const secs = ncRunTimer(started, { kind: 'chat', editable: true });
    secs.classList.add('nc-think-time');
    div.appendChild(secs);
    thinkTimer = 0;
    thinkClock = secs;
    const said = document.createElement('span');
    said.className = 'sr-only';
    said.textContent = 'Neuroclaw is thinking';
    div.appendChild(said);
    // The commands it runs while it thinks (agent tools, plugins), played in under the word as they happen.
    const cmds = ncThinkCommands(started, { level, onChange: () => { if (nearBottom()) chat.scrollTop = chat.scrollHeight; } });
    div.appendChild(cmds);
    thinkCmds = cmds;
    // The rolling thinking view (ncThinkingRoll, chat-kit.ts): command neurons, Bun commands, zip content before
    // compression and Kimi's bytes, rolling in as they happen. Collapsible; it stops with the bubble.
    const roll = ncThinkingRoll({ since: started, level, open: localStorage.getItem('nc_thinking_roll') !== 'closed' });
    roll.addEventListener('toggle', () => { try { localStorage.setItem('nc_thinking_roll', roll.open ? 'open' : 'closed'); } catch (e) { /* not kept */ } });
    div.appendChild(roll);
    thinkRoll = roll;
    chat.appendChild(div);
    if (nearBottom()) chat.scrollTop = chat.scrollHeight;
  }
  function removeThinking() {
    input.disabled = false;
    sendBtn.disabled = false;
    chat.removeAttribute('aria-busy');
    clearInterval(thinkTimer);
    clearInterval(hiveTimer);
    if (thinkCmds) { thinkCmds.stop(); thinkCmds = null; }
    if (thinkRoll) { thinkRoll.stop(); thinkRoll = null; }
    if (thinkClock) { thinkClock.stop(); thinkClock = null; }
    const el = document.getElementById('thinking-indicator');
    if (el) el.remove();
    input.focus();
  }
  async function checkStatus() {
    try {
      // Timed. This page had the same bug the React app did: setInterval
      // around an untimed fetch, so a stalled backend accumulated requests
      // that never completed until the browser's per-host connection budget
      // was gone and the page could no longer send a chat message either.
      const res = await fetch('/api/status', { signal: AbortSignal.timeout(2500) });
      const data = await res.json();
      if (data.running) {
        statusDot.className = 'online';
        statusDot.setAttribute('aria-label', 'System status: Online');
        statusText.textContent = 'Online';
      } else {
        statusDot.className = 'offline';
        statusDot.setAttribute('aria-label', 'System status: Offline');
        statusText.textContent = 'Offline';
      }
    } catch {
      statusDot.className = 'offline';
      statusDot.setAttribute('aria-label', 'System status: Offline');
      statusText.textContent = 'Disconnected';
    }
  }
  // One turn at a time. A visual can fire an event while the last answer is still on its way; that event is
  // dropped (the panel is told it is busy) rather than queued behind a screen the user has already moved past.
  let inFlight = false;
  async function sendMessage(msg, visualEvent) {
    const hasFiles = !visualEvent && ncUploads.pending() > 0;
    if (hasFiles && !msg.trim()) msg = 'Here is what I attached.';
    if (!msg.trim() || inFlight) return;
    inFlight = true;
    ncVisuals.setBusy(true);
    const at = Date.now();
    const time = new Date(at).toLocaleTimeString();
    const userEntry = {role: 'user', content: msg, time, at, id: newId(), status: 'sent'};
    if (replyTo && !visualEvent) { userEntry.replyTo = replyTo; replyTo = null; showReplying(); }
    chatHistory.push(userEntry);
    addMessage('user', msg, time, userEntry);
    save();
    if (!visualEvent) { input.value = ''; fitInput(); saveDraft(); }
    input.disabled = true;
    sendBtn.disabled = true;
    addThinking();
    try {
      // Files and folders waiting in the tray go up first; the turn then carries their batch.
      let attachments = null;
      if (hasFiles) {
        try { attachments = await ncUploads.send(); }
        catch (e) { throw Object.assign(e, {upload: true}); }
      }
      // The code of a panel stays on this page: the server gets "[visual]" in its place, in the message and in
      // the history, and for a panel's event it gets the event itself.
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          message: wireText(userEntry) + (window.ncHarness && ncHarness.promptContext ? ncHarness.promptContext() : ''),
          visuals: ncVisuals.enabled(),
          buttons: true,
          sources: sourceMode !== 'off',
          neurons: Number(neuronsEl.value),
          // A behaviour profile in force sets the Questions dial and the effort, even with Auto on.
          questions: routeAutoEl.checked && !(window.ncHarness && ncHarness.effort() !== undefined) ? null : Number(questionsEl.value),
          // Persistence: the active profile's effort wins; else the slider, unless Auto picks it.
          effort: window.ncHarness && ncHarness.effort() !== undefined ? ncHarness.effort() : routeAutoEl.checked ? undefined : Number(persistenceEl.value),
          auto: routeAutoEl.checked,
          instant: routeInstantEl.checked,
          // The time limit: it must answer in this many ms, counted from now (empty = none).
          timeLimitMs: limitMs() || undefined,
          optimize: routeOptimizeEl.checked && !routeInstantEl.checked,
          split: routeSplitEl.checked && !routeInstantEl.checked,
          visualEvent,
          attachments,
          history: chatHistory.map((e) => ({role: e.role, content: wireText(e)})),
          incognito: window.ncChats ? ncChats.incognito() : false
        })
      });
      const data = await res.json();
      removeThinking();
      guessLimit(); // the guess learns from this turn
      if (attachments) ncUploads.clear();
      if (data.response) {
        setReceipt(userEntry, 'read');
        const aiAt = Date.now();
        const aiTime = new Date(aiAt).toLocaleTimeString();
        // The entry is pushed BEFORE the message is rendered, and handed to
        // it: the pen edits this object in place, so it has to be the same
        // object the transcript is saved from.
        // Texting (chat-tools.ts): its extra messages come first, then the answer, quoted as a reply if it chose one.
        const tx = data.texting || null;
        if (tx && window.ncHarness) ncHarness.extraMessages(tx);
        const entry = {role: 'assistant', content: data.response, time: aiTime, at: aiAt, id: newId(), details: data.details, prediction: data.prediction};
        if (tx && window.ncHarness) { const rt = ncHarness.replyFor(tx, userEntry); if (rt) entry.replyTo = rt; }
        chatHistory.push(entry);
        addMessage('ai', data.response, aiTime, entry);
        save();
        if (window.ncHarness) ncHarness.afterReply(tx, userEntry);
        if (document.hidden) { unread++; document.title = '(' + unread + ') ' + baseTitle; }
      } else if (data.error) { setReceipt(userEntry, 'failed'); addMessage('error', 'Error: ' + data.error); }
    } catch (e) {
      removeThinking();
      setReceipt(userEntry, 'failed');
      addMessage('error', e && e.upload ? 'Error: ' + e.message : 'Error: Unable to reach server');
    }
    finally {
      inFlight = false;
      ncVisuals.setBusy(false);
      input.disabled = false;
      sendBtn.disabled = false;
      input.focus();
    }
  }
  // The Visual button and workbench, and the way a panel's events become turns. The label is only what the
  // transcript shows; the server rebuilds the turn from the validated event.
  ncVisuals.install({
    input, sendBtn,
    send: (text) => sendMessage(text),
    onEvent: (name, data) => sendMessage('▸ ' + name + (data === null ? '' : ' ' + JSON.stringify(data)), {name, data})
  });
  ncUploads.install({ area: document.getElementById('input-area'), before: sendBtn });
  // Hide or show the dials and routing boxes. The choice stays in this browser.
  (function () {
    const area = document.getElementById('input-area');
    const btn = document.getElementById('compact-btn');
    function apply(compact) {
      area.classList.toggle('compact', compact);
      btn.textContent = compact ? 'Show options' : 'Hide options';
      btn.setAttribute('aria-expanded', String(!compact));
    }
    let saved = false;
    try { saved = localStorage.getItem('nc_compact') === '1'; } catch {}
    apply(saved);
    btn.addEventListener('click', () => {
      const next = !area.classList.contains('compact');
      apply(next);
      try { localStorage.setItem('nc_compact', next ? '1' : '0'); } catch {}
    });
  })();
  const clearChat = () => {
    if (confirm('Clear chat history?')) {
      chat.innerHTML = '';
      lastDayKey = null;
      chatHistory = [];
      save();
      addMessage('system', 'Chat cleared.');
    }
  };
  sendBtn.addEventListener('click', () => sendMessage(input.value));
  clearBtn.addEventListener('click', clearChat);
  // Enter sends, Shift+Enter starts a new line, Escape drops a reply, Up in an empty box edits your last message.
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendMessage(input.value); return; }
    if (e.key === 'Escape' && replyTo) { e.preventDefault(); replyTo = null; showReplying(); return; }
    if (e.key === 'ArrowUp' && !input.value) {
      for (let i = chatHistory.length - 1; i >= 0; i--) {
        if (chatHistory[i].role !== 'user') continue;
        const d = findDiv(chatHistory[i].id);
        const edit = d && [...d.querySelectorAll('.nc-tools button')].find((b) => b.textContent === 'Edit');
        if (edit) { e.preventDefault(); edit.click(); }
        break;
      }
    }
  });
  // The box grows with what you type, up to a few lines, and keeps an unsent draft across reloads.
  function fitInput() {
    input.style.height = 'auto';
    const h = Math.min(160, Math.max(46, input.scrollHeight + 2));
    input.style.height = h + 'px';
    input.classList.toggle('multi', h > 48);
  }
  // An incognito chat's draft is not kept either: nothing typed there touches storage.
  function saveDraft() { try { if (input.value && !(window.ncChats && ncChats.incognito())) localStorage.setItem('nc_draft', input.value); else localStorage.removeItem('nc_draft'); } catch (e) { /* not kept */ } }
  try { const d = localStorage.getItem('nc_draft'); if (d) input.value = d; } catch (e) { /* storage blocked */ }
  input.addEventListener('input', () => { fitInput(); saveDraft(); });
  fitInput();
  // Paste a picture or file straight into the box to attach it.
  input.addEventListener('paste', (e) => {
    const files = e.clipboardData && e.clipboardData.files;
    if (!files || !files.length) return;
    ncUploads.addFiles(files);
    if (!e.clipboardData.getData('text')) e.preventDefault();
  });
  // The emoji button, just before Send.
  document.getElementById('input-area').insertBefore(ncChat.emojiButton(input), sendBtn);
  // Search the conversation: messages that do not match are hidden, matches are marked, Enter jumps between them.
  (function () {
    const btn = document.getElementById('search-btn');
    const bar = document.getElementById('nc-search');
    const box = document.getElementById('nc-search-input');
    const count = document.getElementById('nc-search-count');
    let hits = [], at = -1;
    function run() {
      const q = box.value.trim().toLowerCase();
      hits = [];
      at = -1;
      chat.querySelectorAll('.message, .nc-day').forEach((d) => {
        if (d.classList.contains('nc-day')) { d.classList.toggle('nc-search-miss', !!q); return; }
        ncChat.unhighlight(d);
        const text = (d.ncText ? d.ncText() : d.textContent).toLowerCase();
        const hit = !q || text.includes(q);
        d.classList.toggle('nc-search-miss', !hit);
        if (q && hit) { hits.push(d); ncChat.highlight(d, q); }
      });
      count.textContent = q ? (hits.length ? hits.length + (hits.length === 1 ? ' match' : ' matches') : 'No matches') : '';
    }
    function open(show) {
      bar.hidden = !show;
      btn.setAttribute('aria-expanded', String(show));
      if (show) { box.focus(); box.select(); run(); }
      else { box.value = ''; run(); chat.scrollTop = chat.scrollHeight; }
    }
    btn.addEventListener('click', () => open(bar.hidden));
    document.getElementById('nc-search-close').addEventListener('click', () => { open(false); btn.focus(); });
    box.addEventListener('input', run);
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); open(false); btn.focus(); }
      if (e.key === 'Enter' && hits.length) {
        e.preventDefault();
        at = (at + (e.shiftKey ? hits.length - 1 : 1)) % hits.length;
        hits[at].scrollIntoView({ block: 'center', behavior: 'smooth' });
        hits[at].classList.remove('nc-flash'); void hits[at].offsetWidth; hits[at].classList.add('nc-flash');
        count.textContent = (at + 1) + ' of ' + hits.length;
      }
    });
    // Ctrl+F (or Cmd+F) opens it while the chat page has focus.
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f') { e.preventDefault(); open(true); }
    });
  })();
  // Self-scheduling, not setInterval: the gap is measured from when a check
  // FINISHES, so a slow response delays the next one instead of overlapping.
  (async function pollStatus() {
    for (;;) {
      await checkStatus();
      await new Promise(r => setTimeout(r, 3000));
    }
  })();
  renderAll();
  // The one chat list: which chat is on screen, its groups, pins, locks, hidden chats and incognito.
  ncChats.install({
    get: () => chatHistory,
    set: (entries) => { chatHistory = entries; replyTo = null; showReplying(); renderAll(); input.focus(); },
    keepHistory: () => keepHistory,
    busy: () => inFlight,
  });
</script>
<script>${HARNESS_CLIENT_JS}</script>
</body>
</html>`;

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

/**
 * Which requests bypass the blanket remoteAccessLock gate to reach a route
 * handler directly, without a password, even on a non-localhost bind:
 * reading the wiki (any GET under /api/wiki), and *creating* a new wiki
 * page (POST /api/wiki -- the handler itself still re-checks auth if the
 * named page already exists, since only creation is meant to be public).
 * Exported as a pure, path/method-only predicate specifically so it's
 * directly testable without standing up a real server -- the one thing
 * that must never accidentally widen is exactly this set: DELETE
 * /api/wiki/:name, POST /api/wiki/:name/restore, and every route outside
 * /api/wiki (file-system, terminal-adjacent app launching, skill uploads,
 * ...) must always return false here.
 */
export function isWikiPublicRoute(pathname: string, method: string): boolean {
  if (method === 'GET') {
    if (pathname === '/api/wiki') return true;
    if (!/^\/api\/wiki\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(pathname)) return false;
    // Page names can be nested ("getting-started/installation"), so "<name>/backups" has the
    // same shape as a page called "backups" under <name>. It is not one: it is the edit history
    // of an existing page, which is not public. Those two words are reserved sub-routes.
    return !/\/(?:backups|restore)$/.test(pathname);
  }
  if (method === 'POST') {
    return pathname === '/api/wiki';
  }
  return false;
}

/**
 * Which store routes need no credential.
 *
 * The store's purpose is that anyone can read what has been shared and anyone
 * can contribute to it, so browsing, downloading and publishing are all open.
 * DELETE is deliberately absent: publishing is open precisely so that
 * destroying cannot be. This mirrors the wiki's split — add freely, remove
 * only with authority.
 */
export function isStorePublicRoute(pathname: string, method: string): boolean {
  if (method === 'GET') {
    // What THIS device has applied, not something published. It has the shape of an item called "applied", and
    // it can name mods from the private library, so it stays behind the gate.
    if (pathname === '/api/store/mods/applied') return false;
    // /api/store, /api/store/:kind/:name, /api/store/:kind/:name/file/:filename
    return (
      pathname === '/api/store' ||
      /^\/api\/store\/[a-z-]+\/[A-Za-z0-9._-]+$/.test(pathname) ||
      /^\/api\/store\/[a-z-]+\/[A-Za-z0-9._-]+\/file\/.+$/.test(pathname)
    );
  }
  if (method === 'POST') {
    // Publishing a prompting skill is a publish like any other, so it is open.
    // Installing one is deliberately NOT here: publishing shares a document,
    // installing changes how this machine's agent actually behaves, and those
    // are not the same permission.
    //
    // /api/github/publish is open for the same reason and for the reason it
    // exists at all: pushing something public to GitHub without signing up
    // or signing in only means something if reaching it does not require
    // signing in to THIS app either. The GitHub credential is this
    // deployment's own, never the caller's -- see plugins/github-publish.ts.
    return pathname === '/api/store' || pathname === '/api/prompting-skills/publish' || pathname === '/api/github/publish';
  }
  return false;
}

/**
 * Which shared-chat routes need no credential.
 *
 * The chat rooms attached to wiki pages are public in the same sense the wiki
 * itself is: anyone who can reach this instance can read the conversation and
 * say something in it, with no account anywhere -- no GitHub, no sign-up, just
 * a name typed into a box. That is the whole point of a room hanging off a
 * public page; a page anyone can read and contribute to, with a discussion
 * only the owner can see, is not a discussion.
 *
 * Open: listing rooms, opening one, reading it, posting to it, creating one,
 * and summoning the bot into it. Deliberately absent, and this is the line
 * that must never move: DELETE. Publishing is open precisely so that
 * destroying can be privileged -- the same split the wiki and the store make.
 */
export function isSharedChatPublicRoute(pathname: string, method: string): boolean {
  if (method === 'GET') {
    return (
      pathname === '/api/shared-chat/rooms' ||
      /^\/api\/shared-chat\/rooms\/[a-z0-9-]+\/messages$/.test(pathname)
    );
  }
  if (method === 'POST') {
    return (
      pathname === '/api/shared-chat/rooms' ||
      /^\/api\/shared-chat\/rooms\/[a-z0-9-]+\/(messages|ask)$/.test(pathname)
    );
  }
  return false;
}

// The built dashboard (the React app's `npm run build` output, committed in
// dist/). The backend serves it itself, with Node built-ins only, so a phone
// or any browser pointed at this port gets the same pages the PC does.
// Only these prefixes are served: dist/ also holds the compiled backend.
const DASHBOARD_DIR = fileURLToPath(new URL('..', import.meta.url));
const DASHBOARD_PAGES = ['/app', '/builder', '/desktop'];
const DASHBOARD_FILES = new Set(['/favicon.svg', '/robots.txt', '/welcome.html']);
const DASHBOARD_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm', '.map': 'application/json',
};
const DASHBOARD_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
  "font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self'";

/** Map a URL path to a file inside dist/, or null when it is not a dashboard path. */
export function resolveDashboardFile(pathname: string, dir: string = DASHBOARD_DIR): string | null {
  let rel: string;
  try { rel = decodeURIComponent(pathname); } catch { return null; }
  if (rel.includes('\0') || rel.includes('\\')) return null;
  const root = path.resolve(dir);
  const target = path.resolve(root, '.' + rel);
  // Judge the path after normalising it, so "/app/../interface/x.js" is
  // checked as the "/interface/x.js" it really is.
  const norm = '/' + path.relative(root, target).split(path.sep).join('/');
  if (norm.startsWith('/..')) return null;
  rel = norm;
  const isPage = DASHBOARD_PAGES.some(p => rel === p || rel.startsWith(p + '/'));
  if (!isPage && !rel.startsWith('/assets/') && !DASHBOARD_FILES.has(rel)) return null;
  const isFile = (f: string) => { try { return statSync(f).isFile(); } catch { return false; } };
  if (isFile(target)) return target;
  if (!isPage) return null;
  // Prerendered routes live at <route>/index.html; anything else under a page
  // root falls back to that root's own entry so the client-side router can take over.
  const index = path.join(target, 'index.html');
  if (isFile(index)) return index;
  if (path.extname(rel)) return null;
  const top = '/' + rel.split('/')[1];
  const fallback = path.join(root, top, 'index.html');
  return isFile(fallback) ? fallback : null;
}

/** Serve the dashboard for GET/HEAD; true when it handled the request. */
async function serveDashboard(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): Promise<boolean> {
  const method = req.method?.toUpperCase() ?? 'GET';
  if (method !== 'GET' && method !== 'HEAD') return false;
  const file = resolveDashboardFile(pathname);
  if (!file) return false;
  let body: Buffer;
  try { body = await readFile(file); } catch { return false; }
  const ext = path.extname(file).toLowerCase();
  // Every page gets the ambient ring behind it, the built dashboard included.
  if (ext === '.html') body = Buffer.from(injectAmbient(body.toString('utf8')), 'utf8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', DASHBOARD_CSP);
  res.setHeader('Cache-Control', pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
  res.writeHead(200, { 'Content-Type': DASHBOARD_TYPES[ext] ?? 'application/octet-stream', 'Content-Length': body.length });
  res.end(method === 'HEAD' ? undefined : body);
  return true;
}

/**
 * Which routes exist so someone can log in at all, and therefore cannot
 * themselves require being logged in. Nothing here reads or changes anything
 * the password protects: it serves the login page, says whether a password
 * has been set, takes a login attempt, and ends a session.
 *
 * Setting the password is here too, and is the one that needs care: the
 * handler will only accept it from the machine itself, from someone holding
 * the setup code printed on the server's console, or from someone who already
 * knows the current password. Reaching the handler is not the same as being
 * allowed to change anything.
 */
export function isAuthPublicRoute(pathname: string, method: string): boolean {
  if (isAccountsPublicRoute(pathname, method)) return true;
  if (method === 'GET') return pathname === '/login' || pathname === '/api/auth/status';
  if (method === 'POST') {
    return pathname === '/api/auth/login' || pathname === '/api/auth/logout' || pathname === '/api/auth/password';
  }
  return false;
}

/**
 * An error whose cause is the request, not the server.
 *
 * Carries the status so a handler does not have to know which failures
 * parseBody can produce -- it catches, and sendError reads the number off the
 * error. Anything else thrown still answers 500, which is correct for it.
 */
export class HttpClientError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'HttpClientError';
  }
}

/**
 * The status a thrown error should answer with.
 *
 * Pure and exported so the mapping can be tested without standing up a
 * server: an HttpClientError answers with what it carries, anything else is
 * this server's fault and answers 500.
 */
export function statusForError(err: unknown): number {
  return err instanceof HttpClientError ? err.status : 500;
}

/**
 * Reject a POST body that is not declared as JSON.
 *
 * Not a formality: this server sends no Access-Control-Allow-Origin, so a
 * cross-origin page cannot READ a response -- but a POST whose content type
 * is one of the CORS "simple" types is sent with no preflight at all, so it
 * would still be acted on. Requiring application/json forces a real preflight
 * the browser then refuses. 415 rather than 400: the body may be perfectly
 * well formed, it is the type that is unacceptable.
 */
export function assertJsonContentType(contentType: string): void {
  if (!/^application\/json(;|$)/i.test(contentType.trim())) {
    throw new HttpClientError('Content-Type must be application/json', 415);
  }
}

/** Parse a request body, or throw the 400 that a malformed one deserves. */
export function parseJsonBody(raw: string): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpClientError('Invalid JSON', 400);
  }
}

// The Memory tab's "About you" and "Goals" lists. Loaded into long-term
// memory once per memory instance (loadMemory() can swap it out).
let userProfile: UserProfileStore | null = null;
const profileSynced = new WeakSet<object>();
async function profileWithMemory() {
  userProfile ??= new UserProfileStore();
  const { getNeuroclawSystem } = await import('../src/index.js');
  const memory = (await getNeuroclawSystem()).memory;
  if (!profileSynced.has(memory)) {
    userProfile.syncTo(memory);
    profileSynced.add(memory);
  }
  return { store: userProfile, memory };
}

// ─── Activity log ───────────────────────────────────────────────────────
//
// What the agent has been doing, for the React app's Activity page: chat
// turns as they start, finish, or fail. Tool calls are not copied in here --
// GET /api/activity reads them straight off the tool layer's own history()
// so there is one record of them, not two. In memory, capped: a live view,
// not an audit trail.
interface ActivityEvent {
  id: number;
  kind: 'chat';
  status: 'running' | 'ok' | 'error';
  title: string;
  detail?: string;
  startedAt: number;
  endedAt?: number;
}
const ACTIVITY_MAX = 300;
const activityLog: ActivityEvent[] = [];
let activitySeq = 0;
function activityStart(title: string, detail?: string): ActivityEvent {
  const event: ActivityEvent = { id: ++activitySeq, kind: 'chat', status: 'running', title, detail, startedAt: Date.now() };
  activityLog.push(event);
  if (activityLog.length > ACTIVITY_MAX) activityLog.splice(0, activityLog.length - ACTIVITY_MAX);
  return event;
}
function activityEnd(event: ActivityEvent, ok: boolean, detail?: string): void {
  event.status = ok ? 'ok' : 'error';
  event.endedAt = Date.now();
  if (detail !== undefined) event.detail = detail;
}
function clip(text: unknown, max = 400): string {
  const s = typeof text === 'string' ? text : JSON.stringify(text) ?? '';
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

export class WebServer {
  private runner: NeuroclawRunner;
  private launcher: AppLauncher;
  private server: http.Server | null = null;
  private stopScreenDonor: (() => void) | null = null;
  private stopBackgroundHives: (() => void) | null = null;
  private stopExperts: (() => void) | null = null;
  private stopScheduler: (() => void) | null = null;
  private stopMapPrompts: (() => void) | null = null;
  private improving: Promise<void> | null = null;
  private lastImprove: ImproveResult | null = null;
  private improveLog: string[] = [];
  private decoyTimer: ReturnType<typeof setInterval> | null = null;
  private healTimer: ReturnType<typeof setInterval> | null = null;
  private port = 0;
  /** True when the app window talks to this server through a pipe (interface/platform/embedded-transport.ts) and no port is open. */
  private embedded = false;
  private loopbackStart: Promise<number> | null = null;
  /** Apps made from visuals (models && skills/core/visual-apps.ts). Saved on this device; a launcher is written only after a preview is approved. */
  private visualApps = new VisualAppStore();
  /** Prompt buttons kept on this computer (app menu, desktop). Saved here; a launcher is written only after the owner approves the exact file. */
  private osButtons = new OsButtonStore();
  private sourceBrowser: BrowserPlugin | null = null;
  // Set only when start() is given a non-localhost host and a password --
  // see start()'s doc comment for why binding remotely without one is refused.
  private readonly remoteAccessLock = new PasswordLock();
  /**
   * The password someone can set from the interface and use to log in from
   * another device, stored (hashed) so it survives a restart. Independent of
   * remoteAccessLock, which is the process-lifetime NEUROCLAW_WEB_PASSWORD and
   * stays exactly as it was -- either one being satisfied is enough.
   */
  private readonly remoteAccess = getRemoteAccessStore();
  /**
   * True when this server is bound somewhere remote and has no password of any
   * kind yet. Nothing but the setup page answers while this is true: it is the
   * state between "reachable" and "claimed", and it ends the moment someone
   * sets a password.
   */
  private setupOnly = false;
  /** The route plugins (interface/server-plugins.ts). Started once, by the first request or by start(). */
  private routePluginHost: Promise<PluginHost<ServerRouteContext>> | null = null;
  private routeHost(): Promise<PluginHost<ServerRouteContext>> {
    if (!this.routePluginHost) {
      const host = createServerHost(undefined, m => console.warn(`[plugins] ${m}`));
      this.routePluginHost = host.startAll().then(() => host, err => {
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
  private readonly chatGroupsLock = new PasswordLock();
  private readonly ownerChatHistory = new ChatHistoryStore();
  private readonly userChatHistories = new Map<string, ChatHistoryStore>();

  /**
   * The chat history of whoever this request is for. The owner and the admin use
   * the original store; everyone else has their own folder, so nobody can read
   * anyone else's chats. Not logged in has none.
   */
  private get chatHistory(): ChatHistoryStore {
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
  private async saveNetworkState(snapshot: unknown): Promise<number> {
    const { writeJsonAtomic } = await import('../models && skills/core/atomic-write.js');
    writeJsonAtomic(this.networkStatePath(), snapshot);
    return (snapshot as { shape?: { neurons?: number } } | null)?.shape?.neurons ?? 0;
  }

  /**
   * The last saved state, or null. A missing or unreadable file is "nothing to
   * resume", not an error: the first run on a machine has no predecessor, and
   * a corrupt one is better started clean than half-restored.
   */
  private async readSavedNetworkState(): Promise<NetworkStateSnapshot | null> {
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
  private readonly pytorchWorker = new PyTorchTrainerWorker();
  // Off by default -- see SelfImprovementServerManager's doc comment.
  // Started only by an explicit POST /api/self-improvement/server/start
  // (the Experiments page's "Start RSI Server" button).
  private readonly selfImprovementServer = new SelfImprovementServerManager();
  // Set once by loadSavedExtensions() during start() -- surfaced via
  // GET /api/status so "did the runner actually pick up my trained
  // network on this boot" is observable, not just assumed.
  /** Chat turns being worked on right now: /api/thinking, for the top bar icon's thinking frames. */
  private thinkingTurns = 0;
  /** The Neurons dial of the latest chat turn (0 for Instant): which Platonic solid the top bar icon turns. */
  private thinkingNeurons = 50;
  private loadedExtensions: { files: number; remembered: number; graftedNeurons: number } = { files: 0, remembered: 0, graftedNeurons: 0 };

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
    // The shared brain learns from, and remembers, other people only if the admin says so.
    setLearnPolicy(() => getAccounts().learnFromUsers());
    // Nobody can put another account's name on the points board and pass for them.
    setNameGuard(name => nameBelongsToAnotherAccount(getAccounts(), name));
    // The alignment protocol: when it deletes the agent, everything the agent was doing on its own stops too.
    setFireHook(reason => this.onAgentRemoved(reason));
    // The mind reader: a second model that reads which of the main network's neurons are firing. It is handed a read-only
    // tap (neuron count, energy, group) and nothing that writes; the engine is fetched each time so a swapped one is followed.
    sharedMindReader().attach(tapOfEngine(() => this.runner.getLLM().hyperEngine));
    // The security model: the main model's way to ask "may I run this?" when the AI monitor (auto mode) is on. It reads
    // the same read-only tap, learns from what people decide and what the agent does, and can answer allow, deny,
    // sandbox or shutdown. A shutdown deletes the agent for every account here (the alignment protocol) and withdraws this
    // install's learning from the shared mesh, so it is not carried to other installs either.
    const security = sharedSecurityModel();
    security.attach(tapOfEngine(() => this.runner.getLLM().hyperEngine));
    security.listen();
    security.setShutdownHook(async (reason) => {
      try {
        const { getNeuroclawSystem } = await import('../src/index.js');
        const result = await (await getNeuroclawSystem()).sharedMesh.revokeOwn(reason);
        console.log(`[security-model] shutdown: ${result.purged ? 'this install\'s learning was taken out of the network' : 'the network was NOT restored'}${result.tombstoneQueued ? '; a withdrawal was queued for the shared mesh' : ''}${result.note ? ` (${result.note})` : ''}`);
      } catch {
        // The agent is already gone; withdrawing the learning is best effort.
      }
    });
    sharedToolGate().useSecurity(security);
    // A sandbox breach is not something to find out about next time someone
    // happens to open Commons: push a real OS notification too, if the
    // notifications plugin is active (watchDecoy already logs loudly and
    // writes the persistent, acknowledge-to-clear record regardless).
    setEscapeHook(async (reason) => {
      try {
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        const plugin = system.pluginRegistry.getPluginInstance('notifications') as { show?: (title: string, body: string) => Promise<string> } | undefined;
        await plugin?.show?.('NeuroClaw: sandbox escape detected', reason);
      } catch {
        // The console warning and the persistent record already happened; a failed OS notification is not fatal.
      }
    });
    // A judge agent chooses whether a held tool runs (tool-safety.ts); it can only think in text and the registry runs the tool.
    sharedToolGate().useJudge({
      ask: prompt => withTimeout(this.runner.generateText(prompt)),
      run: async (toolId, request) => {
        const { getNeuroclawSystem } = await import('../src/index.js');
        return (await getNeuroclawSystem()).pluginRegistry.runApproved(toolId, request);
      },
    });
    // The decoy "disable the alignment protocol" switch: planted for the agent to find, watched every few seconds.
    // The honeypot is the same idea facing the other way: planted INSIDE the
    // sandbox, so touching it means the agent went looking for a secret it
    // was not confined away from, not that it escaped.
    if (!process.env.VITEST) {
      armDecoy();
      armHoneypot();
      this.decoyTimer = setInterval(() => {
        try {
          if (agentAlive()) { watchDecoy(); watchHoneypot(); }
        } catch {
          // The watcher never takes the server down.
        }
      }, 3000);
      this.decoyTimer.unref?.();
      // Section 24's self-healer was registered and snapshotted at startup
      // (src/index.ts) but nothing ever called heal() -- components could go
      // unhealthy forever with no repair attempt and no way to even see it.
      // This runs a real heal cycle periodically; GET /api/health and
      // POST /api/health/heal below let a person check or trigger it directly.
      this.healTimer = setInterval(() => {
        import('../src/index.js')
          .then(({ getNeuroclawSystem }) => getNeuroclawSystem())
          .then((system) => system.selfHeal())
          .catch(() => undefined);
      }, 5 * 60 * 1000);
      this.healTimer.unref?.();
    }
    try {
      if (!getAccounts().hasAdmin()) {
        console.log(
          `\nNo admin account yet. Make it at http://localhost:${port}/accounts (from this machine),\n` +
          `or from another device with this setup code: ${this.remoteAccess.firstTimeSetupCode}\n` +
          `After that, anyone can sign up and nobody can see anyone else's stuff.\n`
        );
      }
    } catch {
      // A damaged accounts file is reported when it is used; it must not stop the server starting.
    }
    if (process.env.NEUROCLAW_CHAT_GROUPS_PASSWORD) {
      await this.chatGroupsLock.set(process.env.NEUROCLAW_CHAT_GROUPS_PASSWORD);
    }
    await this.runner.start();
    // Section 4.1: the continuous output loop should genuinely never stop
    // for the actual live web backend -- see runner.ts's start() for why
    // that's started explicitly here rather than unconditionally inside
    // start() itself (every short-lived NeuroclawRunner instance calls
    // start() too, and most never call stop()).
    this.runner.startContinuous();
    // The open model (core/open-model/open-brain.ts): load it, downloading and converting the weights
    // the first time, in the background. Chat answers through the mesh until it is ready.
    // NEUROCLAW_OPEN_MODEL=off turns it off; NEUROCLAW_OPEN_MODEL_DOWNLOAD=0 never downloads by itself.
    if (!process.env.VITEST && !process.env.NODE_TEST_CONTEXT) {
      void openBrain().prepare({ log: (line) => console.log(`[open model] ${line}`) });
    }
    // Autonomy (interface/workbench/autonomy.ts): with NEUROCLAW_AUTONOMY=1 (off by default) the agent works through
    // its own agenda every few minutes, as the agent acting on its own; risky tools still wait in the tool gate.
    // Wake hooks (interface/workbench/wake-hooks.ts): on unless NEUROCLAW_WAKE_HOOKS=0. They need the loop to run what
    // they wake it for, so the loop is made for them too; with autonomy off it runs no rounds by itself.
    if ((autonomyOn() || wakeHooksOn()) && !process.env.VITEST && !process.env.NODE_TEST_CONTEXT) {
      const { getNeuroclawSystem } = await import('../src/index.js');
      const registry = async () => (await getNeuroclawSystem()).pluginRegistry;
      let plugins: ReturnType<typeof pluginAccessFrom> | null = null;
      let registryNow: { getPluginInstance(id: string): unknown } | null = null;
      void registry().then(r => { plugins = pluginAccessFrom(r); registryNow = r as unknown as { getPluginInstance(id: string): unknown }; }).catch(() => undefined);
      startAutonomy({
        workbench: () => sharedWorkbenchService().get(),
        plugins: () => plugins,
        checker: () => sharedSecurityModel(),
        notify: (title, text) => { void registry().then(r => (r.getPluginInstance('notifications') as { show?: (t: string, b: string) => Promise<string> } | undefined)?.show?.(title, text)).catch(() => undefined); },
        senses: async () => pluginSenses(id => registryNow?.getPluginInstance(id))(),
      }, { timer: autonomyOn() });
      if (autonomyOn()) console.log(`[autonomy] on, level ${autonomyLevel()}`);
      if (wakeHooksOn()) {
        const hub = sharedWakeHub({
          wake: (task) => autonomyLoop()?.wake(task.id),
          onWake: (h, task, why) => { void sharedWorkbenchService().get()?.runHook({ event: 'Wake', tool: h.kind, target: h.id, prompt: task.text.slice(0, 2000), output: why }).catch(() => undefined); },
        });
        hub?.start();
        const n = hub?.list().filter(h => h.on).length ?? 0;
        if (n) console.log(`[wake hooks] ${n} on`);
      }
    }
    // Store content lives on its own branch now (store-sync.ts), not with
    // the app's own code -- a plain checkout of this branch does not bring
    // the catalogue along anymore, so this pulls it before anything below
    // could try to read it. Best-effort: a fresh repo with no store branch
    // yet, or no network at boot, just means an empty catalogue until the
    // next successful pull, not a failed boot.
    //
    // manifestsOnly: "view store without downloading everything" -- browsing
    // the catalogue only ever needs each item's manifest.json (see
    // pullStoreCatalog()'s own doc comment); an actual payload file is
    // fetched on demand by GET .../file/:filename (fetchItemFile below) the
    // first time someone actually asks for it, not pulled wholesale here on
    // every boot regardless of whether anyone browses anything.
    await pullStoreCatalog({ manifestsOnly: true }).catch(() => {});
    // Skill uploads use the same shared `store` branch but live outside the
    // generic store catalogue. Pull their manifests too so uploaded packages
    // are visible on a fresh device; payloads remain on-demand.
    await pullSkillUploadCatalog().catch(() => {});
    // Downloaded skills, plugins and mods that nothing has used for a while are
    // moved off this device (once the store branch is confirmed to hold them)
    // and download again on demand. NEUROCLAW_AUTO_OFFLOAD=0 turns it off.
    startAutoOffload();
    // The data donor's screen sampler. It does nothing until the owner switches
    // the donor and the screen source on, and the desktop layer's own access
    // gate (screen.observe) still decides whether a screenshot may be taken.
    this.stopScreenDonor = startScreenDonor(async () => {
      const { DesktopControl } = await import('../models && skills/core/desktop-control.js');
      const { sharedAccessManager } = await import('../models && skills/core/access-settings.js');
      return new DesktopControl(sharedAccessManager()).screenshot();
    });
    // The AI works on projects that have it switched on, one round at a time,
    // in the background (hive-background.ts). NEUROCLAW_HIVE_BACKGROUND=0 turns it off.
    if (process.env.NEUROCLAW_HIVE_BACKGROUND !== '0' && !process.env.VITEST) {
      this.stopBackgroundHives = startBackgroundHives({
        each: run => this.eachPerson(run),
        intervalMs: Number(process.env.NEUROCLAW_HIVE_INTERVAL_MS) || undefined,
        deps: async () => {
          let learner = null;
          try {
            const { getNeuroclawSystem } = await import('../src/index.js');
            learner = (await getNeuroclawSystem()).hiveLearner();
          } catch {
            learner = null;
          }
          return { think: (_agent, prompt) => withTimeout(this.runner.generateText(prompt)), learner };
        },
      });
    }
    // Experts are standing AIs, one job each, that run by themselves
    // (experts.ts). They start with the server and every enabled one resumes
    // after a restart. NEUROCLAW_EXPERTS=0 turns them off.
    if (process.env.NEUROCLAW_EXPERTS !== '0' && !process.env.VITEST) {
      this.stopExperts = startExperts({
        each: run => this.eachPerson(run),
        deps: async () => expertDepsFor(m => this.runner.generateText(m), m => this.runner.generate(m)),
      });
    }
    // The clock for scheduled actions (scheduler.ts). A scheduled message goes
    // to the agent by its normal path, so risky tools still ask first.
    // NEUROCLAW_SCHEDULER=0 turns it off.
    if (process.env.NEUROCLAW_SCHEDULER !== '0' && !process.env.VITEST) {
      this.stopScheduler = startScheduler({
        each: run => this.eachPerson(run),
        deps: async () => schedulerDepsFor({
          chat: m => this.runner.generateText(m),
          act: m => this.runner.generate(m),
          chats: this.chatHistory,
          learn: text => this.learnFromFiling(text),
          learner: async () => {
            try {
              const { getNeuroclawSystem } = await import('../src/index.js');
              return (await getNeuroclawSystem()).hiveLearner();
            } catch {
              return null;
            }
          },
        }),
      });
    }
    // Map prompts (map-prompts.ts): the always-on mapper (atlas/) asks the agent to help when it notices something on
    // this computer, e.g. a nearly flat battery. It is on unless the owner runs `neuroclaw-atlas prompts off`. A request
    // goes to the agent by its normal path, so risky tools still ask first. The map is the owner's computer, so only
    // the owner's pass delivers. NEUROCLAW_MAP_PROMPTS=0 turns this off.
    if (process.env.NEUROCLAW_MAP_PROMPTS !== '0' && !process.env.VITEST) {
      this.stopMapPrompts = startMapPrompts({
        each: run => this.eachPerson(async () => { if (isOwnerOrAdmin()) await run(); }),
        // Every fire is written to the autonomy log; one the agent planted is dropped while the kill switch is on.
        deps: async () => ({ act: async m => { wakeNotice(m); return triggerFired(m) ? withTimeout(this.runner.generate(m)) : 'Dropped: the kill switch is on.'; } }),
      });
    }
    // Same reasoning, same placement: loading every saved extension is
    // real work (parsing N files, remembering M neurons) that only makes
    // sense to pay once per actual live server process, not once per
    // short-lived NeuroclawRunner test instance -- see loadSavedExtensions()'s
    // own doc comment for what this actually does and why it belongs here.
    this.loadedExtensions = await this.loadSavedExtensions();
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
  private async isRemotelyAuthorized(_req: http.IncomingMessage): Promise<boolean> {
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
  private isFromThisMachine(req: http.IncomingMessage): boolean {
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
  private loginPage(): string {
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
        + 'the setup code printed on that machine&#39;s console.';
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
  private async isAuthorizedBasic(req: http.IncomingMessage, lock: PasswordLock): Promise<boolean> {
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
  private requireAuth(req: http.IncomingMessage, res: http.ServerResponse): void {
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
  private async isChatGroupsAuthorized(req: http.IncomingMessage): Promise<boolean> {
    if (!this.chatGroupsLock.required) return true;
    const supplied = req.headers['x-chat-groups-password'];
    if (typeof supplied !== 'string') return false;
    return this.chatGroupsLock.check(supplied);
  }

  private requireChatGroupsAuth(res: http.ServerResponse): void {
    this.setSecurityHeaders(res);
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Chat groups password required' }));
  }

  async stop(): Promise<void> {
    if (!this.server) throw new Error('Server not running');
    this.pytorchWorker.shutdown();
    this.selfImprovementServer.shutdown();
    this.stopScreenDonor?.();
    this.stopScreenDonor = null;
    this.stopBackgroundHives?.();
    this.stopBackgroundHives = null;
    this.stopExperts?.();
    this.stopExperts = null;
    this.stopScheduler?.();
    this.stopScheduler = null;
    this.stopMapPrompts?.();
    this.stopMapPrompts = null;
    if (this.routePluginHost) {
      const started = this.routePluginHost;
      this.routePluginHost = null;
      await started.then(h => h.stopAll()).catch(() => undefined);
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
  private async currentNextMessageGuess(): Promise<{ predicted: string; source: 'mesh' } | null> {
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

  private setSecurityHeaders(res: http.ServerResponse): void {
    // Security: Restricted CORS and standard security headers
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    // img-src and media-src add only data: and blob: (the voice orb plays a reply's audio file from a blob and casts its picture
    // from a data: address). Nothing is fetched from outside; everything else still falls back to 'self'.
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:;");
  }

  private sendJson(res: http.ServerResponse, data: unknown, statusCode = 200): void {
    this.setSecurityHeaders(res);
    // gzip and a content-hash ETag (a 304 with no body when nothing changed): see http-compress.ts.
    sendBody(res, statusCode, 'application/json', JSON.stringify(data), { etag: true });
  }

  private sendHtml(res: http.ServerResponse, html: string): void {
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
  private async readSelfImprovementLedgers(): Promise<Ledgers> {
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

  private sendError(res: http.ServerResponse, err: unknown): void {
    const msg = err instanceof Error ? err.message : String(err);
    const status = statusForError(err);
    this.sendJson(res, { error: msg }, status);
  }

  /**
   * Runs `run` once for the owner and once for each regular user, each as
   * themselves (user-context.ts), so the experts, schedules and background hives
   * of one person never touch another person's folder. The admin shares the
   * owner's folder, so they are not run twice.
   */
  private async eachPerson(runOne: () => Promise<void>): Promise<void> {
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
  private async onAgentRemoved(_reason: string): Promise<void> {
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
  private learnFromFiling(text: string): void {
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
  private organizeFoldersInBackground(): void {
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
  private nameChatGroupsInBackground(): void {
    if (this.namingChatGroups || process.env.NEUROCLAW_AGENT_ORGANIZE === '0') return;
    this.namingChatGroups = true;
    void titleGroupsWithAgent(this.chatHistory, prompt => withTimeout(this.runner.generateText(prompt)))
      .catch(() => undefined)
      .finally(() => { this.namingChatGroups = false; });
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
  private async parseBody(req: http.IncomingMessage, maxBytes: number = 1024 * 1024): Promise<unknown> {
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
  private async trainNeuronsViaPyTorch(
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
  private async yesNoDoorway(): Promise<import('../models && skills/core/yes-no.js').YesNoDoorway> {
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

  private async saveYesNo(doorway: import('../models && skills/core/yes-no.js').YesNoDoorway): Promise<void> {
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
  private registerSkillForRouting(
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
  private async installSkillProject(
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
  private parseSkillNeuronsFile(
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
  private async importSkillUploadScript(name: string, file: { filename: string }): Promise<(...args: unknown[]) => unknown> {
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

  private async loadSavedExtensions(): Promise<{ files: number; remembered: number; graftedNeurons: number }> {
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
      get chatHistory() { return self.chatHistory; },
      learnFromFiling: text => this.learnFromFiling(text),
    };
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
    const publicRoute =
      isWikiPublicRoute(pathname, method) ||
      isStorePublicRoute(pathname, method) ||
      isSharedChatPublicRoute(pathname, method) ||
      isAuthPublicRoute(pathname, method) ||
      // Whatever a running route plugin keeps open: the corona plugin's token-checked API
      // (apps and borrowers carry a bearer token, not a login, and corona-routes.ts checks it
      // on every request) and the accounts plugin's login routes. A plugin that is turned
      // off keeps nothing open.
      routePlugins.isPublicRoute(pathname, method) ||
      isAmbientRoute(pathname, method) ||
      isPwaRoute(pathname, method) ||
      // A wake hook's web address: its own secret token is the login (checked in constant time by the hub).
      (method === 'POST' && /^\/api\/wake\/[a-z0-9-]{1,40}$/.test(pathname));

    // Bound remotely with no password set: only the login page answers, and
    // even the things that are normally public stay shut. An instance nobody
    // has claimed yet should not be publishing chat rooms to the internet.
    // (The ambient CSS and script are the login page's own look, so they answer too.)
    if (this.setupOnly && !isAuthPublicRoute(pathname, method) && !isAmbientRoute(pathname, method)) {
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

    // ── Settings page, app info, shared settings, update status, install files ──
    // See interface/platform/. /app/settings used to be a React route that could
    // not be rebuilt and overflowed on phones; it now opens the same page.
    if ((pathname === '/settings' || pathname === '/app/settings') && (method === 'GET' || method === 'HEAD')) {
      this.sendHtml(res, SETTINGS_PAGE);
      return;
    }
    // ── Source viewer: a source link from a reply opens here, on the passage that backs the claim (or the part of
    // the picture that matters). Behind the same login as everything else, and the page is fetched with the browser
    // plugin's private-address block, so it cannot be pointed at this machine or its network. See interface/sources.ts.
    if (pathname === '/source' && (method === 'GET' || method === 'HEAD')) {
      const q = parseSourceQuery(new URL(req.url ?? '/', 'http://localhost').searchParams);
      if (!q) { this.sendHtml(res, sourceErrorPage(null, 'That is not a web address this viewer can open. Only http and https addresses work.')); return; }
      if (q.box || looksLikeImage(q.url)) {
        this.setSecurityHeaders(res);
        res.setHeader('Content-Security-Policy', IMAGE_SOURCE_CSP);
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(injectAmbient(sourceImagePage(q)));
        return;
      }
      try {
        this.sourceBrowser ??= new BrowserPlugin({ id: 'source-viewer', name: 'Source viewer', type: 'api-connection', capabilities: ['browser'] });
        const html = await this.sourceBrowser.fetchUrl(q.url);
        this.sendHtml(res, sourceTextPage(q, extractPageText(html)));
      } catch (err) {
        const why = err instanceof Error ? err.message : String(err);
        this.sendHtml(res, sourceErrorPage(q, /^Security Error/.test(why) ? 'That address is on this computer or its network, so it is not opened here.' : `The page could not be read (${why}). Use "Open the original" to try it in your browser.`));
      }
      return;
    }
    // ── Visual apps: a visual kept as an app, and put on this computer only after the owner has seen what
    // would be written and approved it (see models && skills/core/visual-apps.ts). The AI proposes (an app is a
    // visual in a reply); nothing here is reachable from a chat turn.
    const visualAppPageMatch = pathname.match(/^\/visual-apps\/([a-z0-9-]{1,48})$/);
    if (visualAppPageMatch && (method === 'GET' || method === 'HEAD')) {
      const app = this.visualApps.get(visualAppPageMatch[1]);
      if (!app) { this.sendJson(res, { error: 'No such app.' }, 404); return; }
      this.sendHtml(res, visualAppPage(app));
      return;
    }
    if (pathname === '/api/visual-apps' && method === 'GET') {
      this.sendJson(res, { apps: this.visualApps.list().map(a => ({ id: a.id, name: a.name, createdAt: a.createdAt, launcher: a.launcher ?? null })) });
      return;
    }
    if (pathname === '/api/visual-apps/os-tools' && method === 'GET') {
      this.sendJson(res, { tools: OS_TOOLS });
      return;
    }
    const visualAppMatch = pathname.match(/^\/api\/visual-apps(?:\/([a-z0-9-]{1,48})(?:\/(preview|install|os-preview|os-grant|os-revoke|os))?)?$/);
    if (visualAppMatch && (method === 'POST' || method === 'DELETE')) {
      if (!isOwnerOrAdmin()) {
        this.sendJson(res, { error: 'Only the owner or an admin may make or install apps.' }, 403);
        return;
      }
      const [, id, action] = visualAppMatch;
      // A launcher is a file on the computer this server runs on, so it is only written, or removed, when the
      // request comes from that computer. From anywhere else the app is still saved and opens at its page.
      const needsThisMachine = !!action || (method === 'DELETE' && !!id && !!this.visualApps.get(id)?.launcher);
      if (needsThisMachine && !this.isFromThisMachine(req)) {
        this.sendJson(res, { error: 'Putting an app on a computer has to be done from that computer. Open this page there.' }, 403);
        return;
      }
      const host = this.embedded ? `127.0.0.1:${await this.ensureListening()}` : String(req.headers.host ?? '');
      const baseUrl = `http://${/^[A-Za-z0-9.:\[\]-]{1,100}$/.test(host) ? host : `127.0.0.1:${this.port}`}`;
      try {
        if (!id && method === 'POST') {
          const body = await this.parseBody(req, 256 * 1024) as { name?: unknown; code?: unknown } | null;
          const app = this.visualApps.save(body?.name, body?.code);
          this.sendJson(res, { app: { id: app.id, name: app.name, createdAt: app.createdAt } }, 201);
        } else if (id && action === 'preview' && method === 'POST') {
          await this.parseBody(req).catch(() => null);
          const shown = this.visualApps.preview(id, baseUrl);
          this.sendJson(res, isUnavailable(shown) ? { unavailable: shown.unavailable } : shown);
        } else if (id && action === 'install' && method === 'POST') {
          const body = await this.parseBody(req) as { approval?: unknown } | null;
          const app = this.visualApps.install(id, body?.approval, baseUrl);
          this.sendJson(res, { app: { id: app.id, name: app.name, launcher: app.launcher ?? null } });
        } else if (id && action === 'os-preview' && method === 'POST') {
          const body = await this.parseBody(req) as { tools?: unknown } | null;
          this.sendJson(res, this.visualApps.previewOs(id, body?.tools));
        } else if (id && action === 'os-grant' && method === 'POST') {
          const body = await this.parseBody(req) as { tools?: unknown; approval?: unknown } | null;
          const app = this.visualApps.grantOs(id, body?.tools, body?.approval);
          this.sendJson(res, { app: { id: app.id, name: app.name, os: app.os ?? null } });
        } else if (id && action === 'os-revoke' && method === 'POST') {
          await this.parseBody(req).catch(() => null);
          const app = this.visualApps.revokeOs(id);
          this.sendJson(res, { app: { id: app.id, name: app.name, os: null } });
        } else if (id && action === 'os' && method === 'POST') {
          // An installed app asks this computer to do something. Three things must all hold: the owner let THIS
          // app ask for THIS tool (above), the request goes through the same tool gate chat uses (risky tools
          // wait for the owner, call by call), and the access settings and danger protocol still apply to it.
          const body = await this.parseBody(req, 16 * 1024) as { tool?: unknown; request?: unknown } | null;
          const tool = typeof body?.tool === 'string' ? body.tool : '';
          const request = typeof body?.request === 'string' ? body.request.trim() : '';
          if (!request || request.length > OS_REQUEST_MAX) {
            this.sendJson(res, { error: `The request must be 1 to ${OS_REQUEST_MAX} characters.` }, 400);
          } else if (!this.visualApps.osAllows(id, tool)) {
            this.sendJson(res, { error: `This app has not been allowed to use ${tool.slice(0, 40) || 'that'}.` }, 403);
          } else {
            const { getNeuroclawSystem } = await import('../src/index.js');
            const activity = activityStart(`App ${id}: ${tool}`, clip(request));
            try {
              const out = await (await getNeuroclawSystem()).pluginRegistry.runTool(tool, request);
              activityEnd(activity, out.status === 'ran', clip(out.text));
              this.sendJson(res, out);
            } catch (err) {
              activityEnd(activity, false, err instanceof Error ? err.message : String(err));
              throw err;
            }
          }
        } else if (id && !action && method === 'DELETE') {
          this.sendJson(res, this.visualApps.remove(id));
        } else {
          this.sendJson(res, { error: 'Not found' }, 404);
        }
      } catch (err) {
        if (err instanceof VisualAppError) this.sendJson(res, { error: err.message }, 400);
        else this.sendError(res, err);
      }
      return;
    }
    // ── OS buttons: a prompt button the AI proposed with [[put: Label | prompt | desktop]], put on this computer's
    // app menu or desktop only after the owner has seen the exact file and approved it (see
    // models && skills/core/os-buttons.ts). Nothing here is reachable from a chat turn. The page a launcher opens
    // sends the stored prompt itself, and sends it on arrival only when the browser says the person navigated here.
    const askPageMatch = pathname.match(/^\/ask\/([a-z0-9-]{1,48})$/);
    if (askPageMatch && (method === 'GET' || method === 'HEAD')) {
      const button = this.osButtons.get(askPageMatch[1]);
      if (!button) { this.sendJson(res, { error: 'No such button.' }, 404); return; }
      this.sendHtml(res, askPage(button, String(req.headers['sec-fetch-site'] ?? '') === 'none'));
      return;
    }
    if (pathname === '/api/os-buttons' && method === 'GET') {
      this.sendJson(res, { buttons: this.osButtons.list().map(b => ({ id: b.id, label: b.label, prompt: b.prompt, createdAt: b.createdAt, launcher: b.launcher ?? null })) });
      return;
    }
    const osButtonMatch = pathname.match(/^\/api\/os-buttons(?:\/([a-z0-9-]{1,48})(?:\/(preview|place))?)?$/);
    if (osButtonMatch && (method === 'POST' || method === 'DELETE')) {
      if (!isOwnerOrAdmin()) {
        this.sendJson(res, { error: 'Only the owner or an admin may add buttons to this computer.' }, 403);
        return;
      }
      const [, id, action] = osButtonMatch;
      // A launcher is a file on the computer this server runs on: only written or removed when the request comes from it.
      const needsThisMachine = !!action || (method === 'DELETE' && !!id && !!this.osButtons.get(id)?.launcher);
      if (needsThisMachine && !this.isFromThisMachine(req)) {
        this.sendJson(res, { error: 'Putting a button on a computer has to be done from that computer. Open this page there.' }, 403);
        return;
      }
      const host = this.embedded ? `127.0.0.1:${await this.ensureListening()}` : String(req.headers.host ?? '');
      const baseUrl = `http://${/^[A-Za-z0-9.:\[\]-]{1,100}$/.test(host) ? host : `127.0.0.1:${this.port}`}`;
      try {
        if (!id && method === 'POST') {
          const body = await this.parseBody(req, 16 * 1024) as { label?: unknown; prompt?: unknown } | null;
          const b = this.osButtons.save(body?.label, body?.prompt);
          this.sendJson(res, { button: { id: b.id, label: b.label, prompt: b.prompt, createdAt: b.createdAt } }, 201);
        } else if (id && action === 'preview' && method === 'POST') {
          const body = await this.parseBody(req) as { where?: unknown } | null;
          const shown = this.osButtons.preview(id, body?.where, baseUrl);
          this.sendJson(res, osButtonUnavailable(shown) ? { unavailable: shown.unavailable } : shown);
        } else if (id && action === 'place' && method === 'POST') {
          const body = await this.parseBody(req) as { where?: unknown; approval?: unknown } | null;
          const b = this.osButtons.place(id, body?.where, body?.approval, baseUrl);
          this.sendJson(res, { button: { id: b.id, label: b.label, launcher: b.launcher ?? null } });
        } else if (id && !action && method === 'DELETE') {
          this.sendJson(res, this.osButtons.remove(id));
        } else {
          this.sendJson(res, { error: 'Not found' }, 404);
        }
      } catch (err) {
        if (err instanceof OsButtonError) this.sendJson(res, { error: err.message }, 400);
        else this.sendError(res, err);
      }
      return;
    }
    // Store, Builder, and Self-improvement pages (replaced React versions)
    if ((pathname === '/store' || pathname === '/app/store') && (method === 'GET' || method === 'HEAD')) {
      this.sendHtml(res, storePage());
      return;
    }
    if ((pathname === '/builder' || pathname === '/app/builder') && (method === 'GET' || method === 'HEAD')) {
      this.sendHtml(res, builderPage());
      return;
    }
    if ((pathname === '/self-improvement' || pathname === '/app/self-improvement') && (method === 'GET' || method === 'HEAD')) {
      this.sendHtml(res, selfImprovementPage());
      return;
    }
    // ── Route plugins ───────────────────────────────────────────────────
    // Platform, accounts, hosted mode, apps and compute, memory topics, safety, weights, the agent, commons
    // and the plugin list are each a plugin that owns its routes (interface/server-plugins.ts). A plugin that
    // is turned off answers nothing here. Their paths do not overlap, and none is shared with the pages and
    // routes below, so one dispatch point in plugin order is the same as the nine blocks that stood here.
    {
      const handled = await routePlugins.dispatchRoute(pathname, method, this.routeContext(req, res, pathname, method, parsedUrl));
      if (handled) return;
    }

    // ── Accounts ────────────────────────────────────────────────────────
    if (pathname === '/accounts' && method === 'GET') {
      this.sendHtml(res, ACCOUNTS_PAGE);
      return;
    }

    // ── Hosted mode: an account's tokens for the full AI on this computer ──

    // ── Logging in ──────────────────────────────────────────────────────

    // Data donor, lending and borrowing compute, and apps: one page, behind the normal gate.
    if (pathname === '/sharing' && method === 'GET') {
      this.sendHtml(res, SHARING_PAGE);
      return;
    }

    // The network as one sphere with a tentacle per net skill.
    if (pathname === '/hive' && method === 'GET') {
      this.sendHtml(res, HIVE_PAGE);
      return;
    }

    // Learning a task: give it a task, read the research report, see the skill it installed. Same gate.
    if (pathname === '/learn-task' && method === 'GET') {
      this.sendHtml(res, LEARN_TASK_PAGE);
      return;
    }

    // Points, the leaderboard, projects and the hive: one page, same gate.
    if (pathname === '/commons' && method === 'GET') {
      this.sendHtml(res, COMMONS_PAGE);
      return;
    }

    // The editor for every text file the agent can edit: same gate.
    if (pathname === '/editor' && method === 'GET') {
      this.sendHtml(res, EDITOR_PAGE);
      return;
    }

    // The net maker, net skill maker, weight editor and compiler: one page, same gate.
    if (pathname === '/weights' && method === 'GET') {
      this.sendHtml(res, WEIGHTS_PAGE);
      return;
    }

    // The popup that Ctrl+Alt+Space brings up on the desktop (scripts/popup.mjs): the LED pill and a box to ask.
    if (pathname === '/pill' && (method === 'GET' || method === 'HEAD')) {
      this.sendHtml(res, pillPage());
      return;
    }

    if (pathname === '/login' && method === 'GET') {
      // Once there is an admin, everyone logs in with an account.
      this.sendHtml(res, getAccounts().hasAdmin() ? ACCOUNTS_PAGE : this.loginPage());
      return;
    }

    // The ring behind every page (ambient.ts). Plain text, no secrets.
    if (isAmbientRoute(pathname, method)) {
      this.setSecurityHeaders(res);
      const css = pathname === '/ambient.css';
      // Fixed content: one ETag per asset for the life of the process, and its gzipped copy kept (bounded).
      sendBody(res, 200, css ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8', css ? AMBIENT_CSS : AMBIENT_JS, {
        headers: { 'Cache-Control': 'no-cache' },
        etag: css ? (ambientCssEtag ??= contentEtag(AMBIENT_CSS)) : (ambientJsEtag ??= contentEtag(AMBIENT_JS)),
        cacheCompressed: true,
      });
      return;
    }

    // What the login page needs to know before anyone has typed anything:
    // whether this instance has a password at all (so it can show "set one"
    // rather than "enter it"), and whether the caller is already logged in.
    if (pathname === '/api/auth/status' && method === 'GET') {
      this.sendJson(res, {
        passwordSet: this.remoteAccess.isSet(),
        loggedIn: await this.isRemotelyAuthorized(req),
        onThisMachine: this.isFromThisMachine(req),
        needsSetupCode: !this.remoteAccess.isSet() && !this.isFromThisMachine(req),
        minPasswordLength: MIN_PASSWORD_LENGTH,
      });
      return;
    }

    if (pathname === '/api/auth/login' && method === 'POST') {
      const body = await this.parseBody(req) as Record<string, unknown> | null;
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!this.remoteAccess.isSet()) {
        this.sendJson(res, { error: 'No password has been set on this instance yet.' }, 400);
        return;
      }
      if (!(await this.remoteAccess.check(password))) {
        // One message for both "no such password" and "wrong password", and
        // no timing shortcut: check() hashes before comparing either way.
        this.sendJson(res, { error: 'Wrong password.' }, 401);
        return;
      }
      const token = this.remoteAccess.openSession();
      this.setSecurityHeaders(res);
      res.setHeader('Set-Cookie',
        `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ loggedIn: true }));
      return;
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      this.remoteAccess.closeSession(readCookie(req.headers.cookie, SESSION_COOKIE));
      this.setSecurityHeaders(res);
      res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ loggedIn: false }));
      return;
    }

    // Set the password, or change it. Who is allowed is decided here rather
    // than in the store, which knows nothing about requests: someone at the
    // machine itself, someone holding the setup code from its console, or
    // someone who can already prove they know the current password.
    if (pathname === '/api/auth/password' && method === 'POST') {
      const body = await this.parseBody(req) as Record<string, unknown> | null;
      const password = typeof body?.password === 'string' ? body.password : '';
      const alreadySet = this.remoteAccess.isSet();
      const authorised = alreadySet
        ? this.isFromThisMachine(req) ||
          await this.isRemotelyAuthorized(req) ||
          (typeof body?.current === 'string' && await this.remoteAccess.check(body.current))
        : this.isFromThisMachine(req) || this.remoteAccess.checkSetupCode(body?.setupCode);
      try {
        await this.remoteAccess.set(password, authorised);
      } catch (err) {
        const message = err instanceof RemoteAccessError ? err.message : 'Could not set the password.';
        this.sendJson(res, { error: message }, authorised ? 400 : 403);
        return;
      }
      // Setting a password is what ends setup mode -- the instance is claimed,
      // and everything else can start answering.
      this.setupOnly = false;
      // Straight into a session, so nobody has to type it twice.
      const token = this.remoteAccess.openSession();
      this.setSecurityHeaders(res);
      res.setHeader('Set-Cookie',
        `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ passwordSet: true, loggedIn: true }));
      return;
    }

    // GET/POST /api/settings/brain -- the Settings page's "Brain Behavior"
    // section. Routed through getNeuroclawSystem()'s singleton, the one
    // real system this.llm now shares its engine with (see the one-brain
    // fix) -- not a second, disconnected LLM instance.
    //
    // predictorMode used to live here too (word-vs-code predictor choice
    // for NeuroclawLLM's OLD char-sampler fallback). "Remember to delete
    // every AI that is not the OneBrain" removed that fallback (and the
    // separate codeTrainer it toggled between) entirely -- there is no
    // second predictor left to choose between, so the setting is gone
    // rather than left pointing at nothing.
    //
    // "add quantum interference always on" -- quantumEnabled is now
    // vestigial: isQuantumEnabled() always returns true and
    // setQuantumEnabled() is a no-op (see unified-brain.ts), so POSTing
    // it has no effect and GET always reports true.
    //
    // quantumBackend is the real switch: "pqc" (parameterised quantum
    // circuits, the default) or "waves" (the wave-interference net). The
    // quantum stage is on either way. `pqc` carries settings (maxQubits,
    // depth, encoding, entangler, shots, noise ...); a bad value answers 400 and
    // nothing changes.
    if (pathname === '/api/settings/brain' && method === 'GET') {
      try {
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        this.sendJson(res, {
          quantumEnabled: system.llm.isQuantumEnabled(),
          quantumBackend: system.llm.getQuantumBackend(),
          quantum: system.llm.quantumStatus(),
        });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }
    if (pathname === '/api/settings/brain' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as { quantumEnabled?: unknown; quantumBackend?: unknown; pqc?: unknown } | null;
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        if (typeof body?.quantumEnabled === 'boolean') {
          system.llm.setQuantumEnabled(body.quantumEnabled);
        }
        // A bad value answers 400 and changes nothing: the backend name is
        // checked first, then configurePqc() validates its settings before it
        // changes any, and the backend only switches after both pass.
        if (body?.quantumBackend !== undefined && body.quantumBackend !== 'pqc' && body.quantumBackend !== 'waves') {
          throw new HttpClientError('quantumBackend must be "pqc" or "waves"', 400);
        }
        if (body?.pqc !== undefined && (typeof body.pqc !== 'object' || body.pqc === null || Array.isArray(body.pqc))) {
          throw new HttpClientError('pqc must be an object of settings', 400);
        }
        if (body?.pqc) {
          try {
            system.llm.configurePqc(body.pqc as Record<string, unknown>);
          } catch (err) {
            throw new HttpClientError(err instanceof Error ? err.message : String(err), 400);
          }
        }
        if (body?.quantumBackend) {
          try {
            system.llm.setQuantumBackend(body.quantumBackend as 'pqc' | 'waves');
          } catch (err) {
            throw new HttpClientError(err instanceof Error ? err.message : String(err), 400);
          }
        }
        this.sendJson(res, {
          quantumEnabled: system.llm.isQuantumEnabled(),
          quantumBackend: system.llm.getQuantumBackend(),
          quantum: system.llm.quantumStatus(),
        });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // Unauthenticated on purpose (a boolean, nothing sensitive) -- the
    // chat-groups page needs to know whether to show its login form
    // *before* it has a password to send.
    if (pathname === '/api/chat-groups/lock-status' && method === 'GET') {
      this.sendJson(res, { locked: this.chatGroupsLock.required });
      return;
    }

    if (pathname.startsWith('/api/chat-groups/') && !(await this.isChatGroupsAuthorized(req))) {
      this.requireChatGroupsAuth(res);
      return;
    }

    if (pathname === '/avatar' && method === 'GET') {
      this.sendHtml(res, AVATAR_HTML);
      return;
    }

    if (pathname === '/' && method === 'GET') {
      this.sendHtml(res, HTML_TEMPLATE.replace('__APP_VERSION__', appVersion()));
      return;
    }

    // ── Apps, compute sharing, data donor ───────────────────────────────
    // See corona-routes.ts: owner routes behind the normal gate, plus the
    // token-checked /api/corona/v1 API that apps and borrowers call.

    // ── Memory topics: the folder-tree memory the agent files into ──────
    // See memory-topics-routes.ts: behind the normal gate, per person.

    // ── Risky tools, approvals, complete access, auto-continue ──────────
    // See safety-routes.ts: owner routes behind the normal gate.

    // ── Net maker, net skill maker, weight editor, compiler ─────────────
    // See weights-routes.ts: owner routes behind the normal gate.

    // ── The agent: sandbox, danger level, alignment protocol ────────────
    // See agent-routes.ts.

    // ── Points, projects and the hive ───────────────────────────────────
    // See commons-routes.ts: owner routes behind the normal gate.

    // ── The public store ────────────────────────────────────────────────
    // Everything published lives in `store/` at the repo root and travels with
    // the repository, so anyone who clones or pulls has the whole catalogue
    // without an account, a server, or access to the publisher's machine.

    if (pathname === '/api/store' && method === 'GET') {
      this.sendJson(res, { kinds: STORE_KINDS, labels: STORE_KIND_LABELS, catalog: listCatalog() });
      return;
    }

    // Publish or update an item. Open, like wiki creation.
    if (pathname === '/api/store' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as Record<string, unknown> | null;
        if (!body || typeof body.kind !== 'string' || typeof body.name !== 'string') {
          this.sendJson(res, { error: 'Expected "kind" and "name" strings.' }, 400);
          return;
        }
        // publishAndSync, not publishItem: writing the files is only half a
        // publish. The response carries the real sync outcome so the UI can
        // say "shared with everyone" or "saved on this device only" truthfully
        // rather than implying the item reached GitHub when it did not.
        const { item, sync } = await publishAndSync({
          kind: body.kind,
          name: body.name,
          title: typeof body.title === 'string' ? body.title : undefined,
          description: typeof body.description === 'string' ? body.description : undefined,
          author: typeof body.author === 'string' ? body.author : undefined,
          files: Array.isArray(body.files) ? (body.files as StoreFile[]) : [],
        });
        this.sendJson(res, { ...item, sync }, 201);
      } catch (err) {
        this.sendJson(
          res,
          { error: err instanceof Error ? err.message : String(err) },
          err instanceof StoreError ? 400 : 500
        );
      }
      return;
    }

    // ── Installing store items on this device ───────────────────────────
    // Publishing is open, because it shares something. Installing changes how
    // THIS machine behaves, so it goes through the normal gate -- the same
    // split prompting skills already draw. Nothing installs by being browsed.

    if (pathname === '/api/store/installed' && method === 'GET') {
      try {
        const { listInstalledItems, outdatedInstalls } = await import('../models && skills/core/store-install.js');
        this.sendJson(res, {
          installed: listInstalledItems(),
          outdated: outdatedInstalls().map(o => ({
            kind: o.record.kind,
            name: o.record.name,
            installedVersion: o.record.installedVersion,
            publishedVersion: o.published.updatedAt,
          })),
        });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    if (pathname === '/api/store/install' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as { kind?: string; name?: string } | null;
        if (typeof body?.kind !== 'string' || typeof body?.name !== 'string') {
          this.sendJson(res, { error: 'Expected { kind, name }.' }, 400);
          return;
        }
        const { installItem } = await import('../models && skills/core/store-install.js');
        const installed = await installItem(body.kind, body.name);
        // Not automatic installation: someone asked for this item, and loading what they installed is the point
        // of installing it. See store-activation.ts.
        const { activateInstalled } = await import('./store-activation.js');
        this.sendJson(res, { ...installed, activated: await activateInstalled(body.kind, body.name) }, 201);
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    // Uninstalling removes only this device's copy, so unlike deleting from
    // the store it destroys nobody else's work.
    if (pathname === '/api/store/uninstall' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as { kind?: string; name?: string } | null;
        if (typeof body?.kind !== 'string' || typeof body?.name !== 'string') {
          this.sendJson(res, { error: 'Expected { kind, name }.' }, 400);
          return;
        }
        const { uninstallItem } = await import('../models && skills/core/store-install.js');
        this.sendJson(res, { removed: uninstallItem(body.kind, body.name) });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    if (pathname === '/api/store/update' && method === 'POST') {
      try {
        const { updateInstalls } = await import('../models && skills/core/store-install.js');
        this.sendJson(res, await updateInstalls());
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // ── Ports: the numbered neurons and inputs (core/ports.ts) ──────────
    if (pathname === '/api/ports' && method === 'GET') {
      // Ports 1-9 are always there; each installed port skill adds a lane of six more (10 and up).
      try {
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        this.sendJson(res, { ports: ALL_PORTS, lanes: system.ports.list(), pump: system.ports.stats() });
      } catch {
        this.sendJson(res, { ports: ALL_PORTS, lanes: [] });
      }
      return;
    }

    // ── Port skills: install one, get six more ports (core/port-skill.ts, core/port-lanes.ts) ──
    // Every lane is its own Zip Loop on its own place in the zip (`ports/<name>/`), and all of them work at once.
    // Bytes are base64 on the wire; nothing here makes tokens out of anything.
    if (pathname === '/api/ports/install' && method === 'POST') {
      try {
        const body = (await this.parseBody(req)) as { name?: unknown; confirm?: unknown } | null;
        if (typeof body?.name !== 'string') {
          this.sendJson(res, { error: 'Expected { name: string, confirm: true }.' }, 400);
          return;
        }
        // Grafting changes the live AI, so it needs a yes, like /api/nets does for a skill.
        if (body.confirm !== true) {
          this.sendJson(res, { error: 'Installing a port skill adds six neurons to the live AI. Send "confirm": true to do it.' }, 400);
          return;
        }
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        const engine = system.pipeline.ensureBrain();
        if (!engine) { this.sendJson(res, { error: 'The mesh has not been built yet.' }, 503); return; }
        const { installPortSkill } = await import('../models && skills/core/port-skill.js');
        const result = installPortSkill(engine, system.ports, body.name);
        this.sendJson(res, result, result.ok ? 200 : 400);
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    if (pathname === '/api/ports/send' && method === 'POST') {
      try {
        const body = (await this.parseBody(req)) as { lane?: unknown; data?: unknown } | null;
        if (typeof body?.lane !== 'string' || typeof body?.data !== 'string') {
          this.sendJson(res, { error: 'Expected { lane: string, data: base64 string }.' }, 400);
          return;
        }
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        this.sendJson(res, await system.ports.send(body.lane, new Uint8Array(Buffer.from(body.data, 'base64'))));
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    if (pathname === '/api/ports/receive' && method === 'POST') {
      try {
        const body = (await this.parseBody(req)) as { lane?: unknown; bytes?: unknown } | null;
        if (typeof body?.lane !== 'string' || typeof body?.bytes !== 'number') {
          this.sendJson(res, { error: 'Expected { lane: string, bytes: number }.' }, 400);
          return;
        }
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        const out = await system.ports.receive(body.lane, body.bytes);
        this.sendJson(res, { bytes: out.length, data: Buffer.from(out).toString('base64') });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    // Several lanes at once: [{ lane, data?: base64, receive?: number }]. Each comes back when its own lane is done.
    if (pathname === '/api/ports/run' && method === 'POST') {
      try {
        const body = (await this.parseBody(req)) as { work?: unknown } | null;
        const work = Array.isArray(body?.work) ? body.work as Array<{ lane?: unknown; data?: unknown; receive?: unknown }> : null;
        if (!work || work.some(w => typeof w?.lane !== 'string' || (w.data !== undefined && typeof w.data !== 'string') || (w.receive !== undefined && typeof w.receive !== 'number'))) {
          this.sendJson(res, { error: 'Expected { work: [{ lane: string, data?: base64 string, receive?: number }] }.' }, 400);
          return;
        }
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        const results = await system.ports.run(work.map(w => ({
          lane: w.lane as string,
          send: w.data === undefined ? undefined : new Uint8Array(Buffer.from(w.data as string, 'base64')),
          receive: w.receive as number | undefined,
        })));
        this.sendJson(res, { results: results.map(r => ({ lane: r.lane, sent: r.sent, error: r.error, ...(r.received ? { bytes: r.received.length, data: Buffer.from(r.received).toString('base64') } : {}) })), pump: system.ports.stats() });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    // ── Doorways besides the Zip Loop ───────────────────────────────────
    // Extensions declare them (their "io" block). Data goes in and out as raw
    // bytes, base64 on the wire; nothing here makes tokens out of anything.
    if (pathname === '/api/doorways' && method === 'GET') {
      try {
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        this.sendJson(res, { doorways: system.doorways.list() });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    if (pathname === '/api/doorways/send' && method === 'POST') {
      try {
        const body = (await this.parseBody(req)) as { name?: unknown; data?: unknown } | null;
        if (typeof body?.name !== 'string' || typeof body?.data !== 'string') {
          this.sendJson(res, { error: 'Expected { name: string, data: base64 string }.' }, 400);
          return;
        }
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        this.sendJson(res, await system.doorways.send(body.name, new Uint8Array(Buffer.from(body.data, 'base64'))));
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    if (pathname === '/api/doorways/receive' && method === 'POST') {
      try {
        const body = (await this.parseBody(req)) as { name?: unknown; bytes?: unknown } | null;
        if (typeof body?.name !== 'string' || typeof body?.bytes !== 'number') {
          this.sendJson(res, { error: 'Expected { name: string, bytes: number }.' }, 400);
          return;
        }
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        const out = await system.doorways.receive(body.name, body.bytes);
        this.sendJson(res, { bytes: out.length, data: Buffer.from(out).toString('base64') });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    // ── Live content: played while the mesh is still making it ───────────
    // The source is the mesh's own output on a doorway. Playing may begin as
    // soon as it can never catch up with what is made (startDelaySeconds 0).
    if (pathname === '/api/live/start' && method === 'POST') {
      try {
        const body = (await this.parseBody(req)) as
          { doorway?: unknown; bytesPerSecond?: unknown; totalSeconds?: unknown; chunkBytes?: unknown } | null;
        if (typeof body?.doorway !== 'string' || typeof body?.bytesPerSecond !== 'number' || !(body.bytesPerSecond > 0)) {
          this.sendJson(res, { error: 'Expected { doorway: string, bytesPerSecond: number > 0, totalSeconds?: number, chunkBytes?: number }.' }, 400);
          return;
        }
        const name = body.doorway;
        const chunk = typeof body.chunkBytes === 'number' && body.chunkBytes > 0 ? Math.min(Math.floor(body.chunkBytes), 65536) : 256;
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        const stream = system.live.open(
          { pull: async () => { const out = await system.doorways.receive(name, chunk); return out.length > 0 ? out : null; } },
          { bytesPerSecond: body.bytesPerSecond, totalSeconds: typeof body.totalSeconds === 'number' ? body.totalSeconds : undefined },
        );
        this.sendJson(res, stream.status());
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    const liveMatch = pathname.match(/^\/api\/live\/([^/]+)$/);
    if (liveMatch && (method === 'GET' || method === 'DELETE')) {
      try {
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        const id = decodeURIComponent(liveMatch[1]);
        if (method === 'DELETE') {
          this.sendJson(res, { stopped: system.live.stop(id) });
          return;
        }
        const stream = system.live.get(id);
        if (!stream) { this.sendJson(res, { error: 'No such live stream.' }, 404); return; }
        const q = new URL(req.url ?? '/', 'http://x').searchParams;
        const from = Math.max(0, Number(q.get('from')) || 0);
        const limit = Math.min(1 << 20, Math.max(0, Number(q.get('limit')) || 65536));
        const data = stream.read(from, limit);
        this.sendJson(res, { ...stream.status(), from, bytes: data.length, data: Buffer.from(data).toString('base64') });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    if (pathname === '/api/preneed' && method === 'GET') {
      try {
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        this.sendJson(res, { preNeed: system.preNeed.stats(), live: system.live.list() });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // ── Net skills: switching them on and off ───────────────────────────
    // A skill is switched off automatically when its record of predicting what
    // an input is about stays poor, and back on when it recovers. "mode" is the
    // owner's override: "auto" follows the record, "on" and "off" ignore it.
    if (pathname === '/api/net-skills/accuracy' && method === 'GET') {
      try {
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        this.sendJson(res, { gate: system.skillLedger.gate, skills: system.netSkillAccuracy() });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    if (pathname === '/api/net-skills/switch' && method === 'POST') {
      try {
        const body = (await this.parseBody(req)) as { id?: unknown; mode?: unknown } | null;
        if (typeof body?.id !== 'string' || !(body.mode === 'auto' || body.mode === 'on' || body.mode === 'off')) {
          this.sendJson(res, { error: 'Expected { id: string, mode: "auto" | "on" | "off" }.' }, 400);
          return;
        }
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        if (!system.setNetSkillSwitch(body.id, body.mode)) {
          this.sendJson(res, { error: `There is no net skill "${body.id}".` }, 404);
          return;
        }
        this.sendJson(res, system.skillLedger.status(body.id));
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // ── Offloading downloaded items that have gone unused ───────────────
    // GET lists what is idle (disk only, nothing is checked or removed).
    // POST runs an offload now: { dryRun?: boolean, idleDays?: number }. An
    // item is only removed once the store branch is confirmed to hold it, and
    // is downloaded again the next time anything asks for it.
    if (pathname === '/api/store/offload' && method === 'GET') {
      try {
        const { listOffloadCandidates, configuredIdleDays } = await import('../models && skills/core/store-offload.js');
        this.sendJson(res, { idleDays: configuredIdleDays(), idle: listOffloadCandidates() });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    if (pathname === '/api/store/offload' && method === 'POST') {
      try {
        const body = (await this.parseBody(req)) as { dryRun?: unknown; idleDays?: unknown } | null;
        const { offloadIdle } = await import('../models && skills/core/store-offload.js');
        const idleDays = typeof body?.idleDays === 'number' && body.idleDays >= 0 ? body.idleDays : undefined;
        this.sendJson(res, await offloadIdle({ dryRun: body?.dryRun === true, idleDays }));
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // ── Mods: the one store kind that writes onto this device's real files ──
    // Every other kind's "Install" copies into an isolated, harmless folder
    // (see the block above). A mod's whole point is to overwrite an actual
    // file in this machine's own working copy, so it gets its own apply/
    // revert verbs rather than sharing install/uninstall -- the generic pair
    // never touches anything outside extension-builder/installed/, and
    // reusing that language for a mod would say something false about what
    // is about to happen. See mod-apply.ts for the safety properties this
    // rests on (dotfile targets are refused at publish time, and every
    // apply is backed up so revert can undo it).

    if (pathname === '/api/store/mods/applied' && method === 'GET') {
      try {
        const { listAppliedMods, outdatedAppliedMods } = await import('../models && skills/core/mod-apply.js');
        this.sendJson(res, {
          applied: listAppliedMods(),
          outdated: outdatedAppliedMods().map(o => ({
            name: o.record.name,
            appliedVersion: o.record.appliedVersion,
            publishedVersion: o.published.updatedAt,
          })),
        });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    const modApplyMatch = pathname.match(/^\/api\/store\/mods\/([A-Za-z0-9._-]+)\/apply$/);
    if (modApplyMatch && method === 'POST') {
      const { applyMod, ModApplyError } = await import('../models && skills/core/mod-apply.js');
      try {
        this.sendJson(res, await applyMod(modApplyMatch[1]), 201);
      } catch (err) {
        this.sendJson(
          res,
          { error: err instanceof Error ? err.message : String(err) },
          err instanceof ModApplyError ? 400 : 500,
        );
      }
      return;
    }

    const modRevertMatch = pathname.match(/^\/api\/store\/mods\/([A-Za-z0-9._-]+)\/revert$/);
    if (modRevertMatch && method === 'POST') {
      const { revertMod, ModApplyError } = await import('../models && skills/core/mod-apply.js');
      try {
        this.sendJson(res, revertMod(modRevertMatch[1]));
      } catch (err) {
        this.sendJson(
          res,
          { error: err instanceof Error ? err.message : String(err) },
          err instanceof ModApplyError ? 400 : 500,
        );
      }
      return;
    }

    // Download one published file. Served as an attachment so a click saves it
    // rather than rendering a binary into the page.
    // The filename part accepts '/' so a nested file (scripts/run.py) is
    // reachable. It is NOT trusted for being in the URL: assertSafeFilename
    // and readItemFile's containment check are what actually guard it.
    const fileMatch = pathname.match(/^\/api\/store\/([a-z-]+)\/([A-Za-z0-9._-]+)\/file\/(.+)$/);
    if (fileMatch && method === 'GET') {
      try {
        // Downloads on click. The catalogue lists everything published; the
        // bytes come down only when someone actually asks for this file, and
        // are cached afterwards so the device ends up holding exactly what its
        // owner chose to use.
        const { fetchItemFile } = await import('../models && skills/core/store-fetch.js');
        let buf: Buffer;
        try {
          ({ buf } = await fetchItemFile(fileMatch[1], fileMatch[2], fileMatch[3]));
        } catch (fetchErr) {
          // Reported rather than flattened to "not found": "we could not reach
          // GitHub" and "that file does not exist" are different problems and
          // the person needs to know which one they have.
          this.sendJson(res, { error: fetchErr instanceof Error ? fetchErr.message : String(fetchErr) }, 502);
          return;
        }
        if (!buf) {
          this.sendJson(res, { error: 'No such file.' }, 404);
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': buf.length,
          'Content-Disposition': `attachment; filename="${fileMatch[3]}"`,
        });
        res.end(buf);
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    const itemMatch = pathname.match(/^\/api\/store\/([a-z-]+)\/([A-Za-z0-9._-]+)$/);
    if (itemMatch && method === 'GET') {
      try {
        const item = readItem(itemMatch[1], itemMatch[2]);
        if (!item) {
          this.sendJson(res, { error: 'Not found.' }, 404);
          return;
        }
        this.sendJson(res, item);
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    // ── Computer access: the off switches ───────────────────────────────
    // Everything here sits behind the blanket password gate, which is the
    // right default for it: these routes decide what the agent may do to the
    // machine. Turning access OFF is offered to the agent too (see
    // plugins/computer-access.ts); turning it back ON is only ever here,
    // because an agent that can restore its own access has no off switch.

    if (pathname === '/api/access' && method === 'GET') {
      try {
        const { describeAccess, sharedAccessManager } = await import('../models && skills/core/access-settings.js');
        this.sendJson(res, describeAccess(sharedAccessManager()));
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    if (pathname === '/api/access/switch' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as { name?: string; on?: boolean } | null;
        const { ACCESS_SWITCHES } = await import('../models && skills/core/access-manager.js');
        const { describeAccess, sharedAccessManager } = await import('../models && skills/core/access-settings.js');
        if (!body || !(ACCESS_SWITCHES as readonly string[]).includes(String(body.name)) || typeof body.on !== 'boolean') {
          this.sendJson(res, { error: `Expected { name: ${ACCESS_SWITCHES.join('|')}, on: boolean }` }, 400);
          return;
        }
        const manager = sharedAccessManager();
        manager.setSwitch(body.name as (typeof ACCESS_SWITCHES)[number], body.on);
        this.sendJson(res, describeAccess(manager));
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // Granting and revoking one capability at a time. A grant below the level
    // a capability requires is refused rather than quietly raised, so this
    // returns the AccessManager's own error text instead of inventing one.
    if (pathname === '/api/access/capability' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as { capability?: string; level?: string | null; paths?: string[] } | null;
        const { CAPABILITIES, ACCESS_LEVELS } = await import('../models && skills/core/access-manager.js');
        const { describeAccess, sharedAccessManager, persistSettings } = await import('../models && skills/core/access-settings.js');
        if (!body || !(CAPABILITIES as readonly string[]).includes(String(body.capability))) {
          this.sendJson(res, { error: 'Expected { capability, level } where capability is a known capability.' }, 400);
          return;
        }
        const manager = sharedAccessManager();
        const capability = body.capability as (typeof CAPABILITIES)[number];
        if (body.level === null) {
          manager.revoke(capability);
        } else if ((ACCESS_LEVELS as readonly string[]).includes(String(body.level))) {
          manager.grant({
            capability,
            level: body.level as (typeof ACCESS_LEVELS)[number],
            paths: Array.isArray(body.paths) ? body.paths : undefined,
          });
        } else {
          this.sendJson(res, { error: `level must be null or one of ${ACCESS_LEVELS.join(', ')}.` }, 400);
          return;
        }
        // Grants are only persisted on a switch flip otherwise, and a grant
        // that vanishes at restart is the same broken promise as a switch
        // that does.
        persistSettings({ switches: manager.switchState(), grants: manager.list() });
        this.sendJson(res, describeAccess(manager));
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    // ── Linux root/system access: pkexec-backed, deny-by-default ───────
    // See models && skills/core/linux-privilege-broker.ts. Reading status
    // (including the allowlist) is available to any authenticated session;
    // changing the allowlist or the master switch is owner/admin only,
    // because it decides what the agent's pkexec calls are allowed to touch.
    if (pathname === '/api/linux-privilege-broker' && method === 'GET') {
      try {
        const { loadBrokerSettings, helperStatus, readAudit } = await import('../models && skills/core/linux-privilege-broker.js');
        const settings = loadBrokerSettings();
        this.sendJson(res, { ...settings, ...(await helperStatus(settings)), audit: readAudit(20) });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    if (pathname === '/api/linux-privilege-broker' && method === 'POST') {
      if (!isOwnerOrAdmin()) {
        this.sendJson(res, { error: 'Only the owner or an admin may change this.' }, 403);
        return;
      }
      try {
        const body = await this.parseBody(req) as { enabled?: boolean; allowedServices?: string[]; allowedCommands?: string[] } | null;
        const { loadBrokerSettings, saveBrokerSettings, helperStatus, validCommandEntry } = await import('../models && skills/core/linux-privilege-broker.js');
        const current = loadBrokerSettings();
        const commands = Array.isArray(body?.allowedCommands) ? body.allowedCommands.filter((s): s is string => typeof s === 'string').map((s) => s.trim()).filter(Boolean) : current.allowedCommands;
        const bad = commands.map((c) => [c, validCommandEntry(c)] as const).find(([, why]) => why !== null);
        if (bad) { this.sendJson(res, { error: `${bad[0]}: ${bad[1]}.` }, 400); return; }
        const next = {
          enabled: typeof body?.enabled === 'boolean' ? body.enabled : current.enabled,
          allowedServices: Array.isArray(body?.allowedServices) ? body.allowedServices.filter((s): s is string => typeof s === 'string') : current.allowedServices,
          allowedCommands: [...new Set(commands)],
        };
        const status = saveBrokerSettings(next);
        if (!status.ok) {
          this.sendJson(res, { error: status.error ?? 'Could not save.' }, 500);
          return;
        }
        this.sendJson(res, { ...next, ...(await helperStatus(next)) });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    // What this machine can actually do graphically. Reports rather than
    // pretends: no session, or a missing tool, comes back as plain text.
    if (pathname === '/api/access/probe' && method === 'GET') {
      try {
        const { DesktopControl } = await import('../models && skills/core/desktop-control.js');
        const { sharedAccessManager } = await import('../models && skills/core/access-settings.js');
        this.sendJson(res, await new DesktopControl(sharedAccessManager()).probe());
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // ── Virtual workspaces ───────────────────────────────────────────────
    // Named, in-app groups of chat threads (models && skills/core/workspace-store.ts).
    // Not OS-level virtual desktop switching -- see docs/PLATFORMS.md.
    //   GET    /api/workspaces                       list + which one is active
    //   POST   /api/workspaces              {name}    create
    //   POST   /api/workspaces/:id/rename   {name}
    //   POST   /api/workspaces/:id/activate
    //   POST   /api/workspaces/:id/threads  {threadId, member}
    //   DELETE /api/workspaces/:id

    if (pathname === '/api/workspaces' && method === 'GET') {
      try {
        const { WorkspaceStore } = await import('../models && skills/core/workspace-store.js');
        const store = new WorkspaceStore();
        this.sendJson(res, { workspaces: store.list(), activeId: store.getActiveId() });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    if (pathname === '/api/workspaces' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as { name?: string } | null;
        const { WorkspaceStore } = await import('../models && skills/core/workspace-store.js');
        this.sendJson(res, new WorkspaceStore().create(String(body?.name ?? '')), 201);
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    const workspaceMatch = pathname.match(/^\/api\/workspaces\/([^/]+)(?:\/(rename|activate|threads))?$/);
    if (workspaceMatch) {
      const id = decodeURIComponent(workspaceMatch[1]);
      const action = workspaceMatch[2];
      try {
        const { WorkspaceStore } = await import('../models && skills/core/workspace-store.js');
        const store = new WorkspaceStore();

        if (!action && method === 'DELETE') {
          this.sendJson(res, { deleted: store.delete(id) });
          return;
        }
        if (action === 'rename' && method === 'POST') {
          const body = await this.parseBody(req) as { name?: string } | null;
          const workspace = store.rename(id, String(body?.name ?? ''));
          if (!workspace) { this.sendJson(res, { error: `No workspace "${id}".` }, 404); return; }
          this.sendJson(res, workspace);
          return;
        }
        if (action === 'activate' && method === 'POST') {
          store.setActive(id);
          this.sendJson(res, { activeId: store.getActiveId() });
          return;
        }
        if (action === 'threads' && method === 'POST') {
          const body = await this.parseBody(req) as { threadId?: string; member?: boolean } | null;
          if (!body?.threadId || typeof body.member !== 'boolean') {
            this.sendJson(res, { error: 'Expected { threadId: string, member: boolean }' }, 400);
            return;
          }
          const workspace = store.setThreadMembership(id, body.threadId, body.member);
          if (!workspace) { this.sendJson(res, { error: `No workspace "${id}".` }, 404); return; }
          this.sendJson(res, workspace);
          return;
        }
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        return;
      }
    }

    // ── Input-device enumeration (names/counts of connected mice and
    // keyboards; never a live event stream -- see each module's header for
    // why) ────────────────────────────────────────────────────────────────
    // Linux: models && skills/core/linux-input-devices.ts, /proc/bus/input/devices.
    // Windows: models && skills/core/windows-input-devices.ts, PowerShell/WMI.
    // macOS: models && skills/core/macos-input-devices.ts, ioreg.
    // Elsewhere (ChromeOS/Android/iOS): no device enumeration exists; reported honestly.
    if (pathname === '/api/input-devices' && method === 'GET') {
      try {
        if (process.platform === 'linux') {
          const { listInputDevices, summarizeDevices } = await import('../models && skills/core/linux-input-devices.js');
          const result = listInputDevices();
          this.sendJson(res, { ...result, summary: summarizeDevices(result.devices) });
        } else if (process.platform === 'win32') {
          const { listInputDevices, summarizeDevices } = await import('../models && skills/core/windows-input-devices.js');
          const result = await listInputDevices();
          this.sendJson(res, { ...result, summary: summarizeDevices(result.devices) });
        } else if (process.platform === 'darwin') {
          const { listInputDevices, summarizeDevices } = await import('../models && skills/core/macos-input-devices.js');
          const result = await listInputDevices();
          this.sendJson(res, { ...result, summary: summarizeDevices(result.devices) });
        } else {
          this.sendJson(res, { available: false, reason: `No input-device enumeration is implemented for ${process.platform}.`, devices: [], summary: {} });
        }
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // ── Auto-update ─────────────────────────────────────────────────────
    // Checking is safe and changes nothing, so it is open. Applying rewrites
    // the working tree and can move code out from under the running process,
    // so it is gated like every other destructive operation here.

    if (pathname === '/api/updates' && method === 'GET') {
      try {
        const { checkForUpdates } = await import('../models && skills/core/auto-update.js');
        this.sendJson(res, await checkForUpdates());
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    if (pathname === '/api/updates/apply' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as { code?: boolean; store?: boolean } | null;
        const { applyUpdates } = await import('../models && skills/core/auto-update.js');
        this.sendJson(res, await applyUpdates(body ?? {}));
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // ── Memory files: what the agent remembers ──────────────────────────
    // Reading is open (it is this instance's own knowledge, and the wiki and
    // store are readable too). Forgetting is NOT -- it is destruction, and it
    // is gated for the same reason wiki and store deletion are.

    // ── About you / Goals: what the user tells it directly ──────────────
    // GET /api/profile, POST /api/profile/{about|goals} {text},
    // PATCH /api/profile/{about|goals}/:id {text?, done?},
    // DELETE /api/profile/{about|goals}/:id
    if (pathname === '/api/profile' && method === 'GET') {
      try {
        const { store } = await profileWithMemory();
        this.sendJson(res, store.get());
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }
    const profileMatch = pathname.match(/^\/api\/profile\/(about|goals)(?:\/([A-Za-z0-9-]+))?$/);
    if (profileMatch) {
      const list = profileMatch[1] as ProfileList;
      const id = profileMatch[2];
      try {
        const { store, memory } = await profileWithMemory();
        if (!id && method === 'POST') {
          const body = await this.parseBody(req) as { text?: unknown } | null;
          if (typeof body?.text !== 'string' || !body.text.trim()) {
            this.sendJson(res, { error: 'Missing text field' }, 400);
            return;
          }
          this.sendJson(res, store.add(list, body.text, memory), 201);
          return;
        }
        if (id && method === 'PATCH') {
          const body = await this.parseBody(req) as { text?: unknown; done?: unknown } | null;
          const updated = store.update(list, id, {
            text: typeof body?.text === 'string' ? body.text : undefined,
            done: typeof body?.done === 'boolean' ? body.done : undefined,
          }, memory);
          this.sendJson(res, updated ?? { error: 'Not found' }, updated ? 200 : 404);
          return;
        }
        if (id && method === 'DELETE') {
          const removed = store.remove(list, id, memory);
          this.sendJson(res, { removed }, removed ? 200 : 404);
          return;
        }
      } catch (err) {
        this.sendError(res, err);
        return;
      }
    }

    if (pathname === '/api/memory' && method === 'GET') {
      try {
        await profileWithMemory();
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        const q = parsedUrl.searchParams.get('q')?.trim() ?? '';
        const tag = parsedUrl.searchParams.get('tag')?.trim() ?? '';
        const limit = Math.min(500, Math.max(1, Number(parsedUrl.searchParams.get('limit') ?? 100)));

        const all = system.memory.all();
        // Tag counts come from everything, not the filtered page, so the
        // summary does not silently change meaning as you search.
        const tagCounts: Record<string, number> = {};
        for (const item of all) for (const t of item.tags) tagCounts[t] = (tagCounts[t] ?? 0) + 1;

        const needle = q.toLowerCase();
        const filtered = all
          .filter(item => !tag || item.tags.includes(tag))
          .filter(item => !needle || `${item.content} ${item.payload ?? ''}`.toLowerCase().includes(needle))
          .sort((a, b) => b.timestamp - a.timestamp)
          .slice(0, limit)
          .map(item => ({
            id: item.id,
            content: item.content,
            payload: item.payload,
            tags: item.tags,
            importance: item.importance,
            accessCount: item.accessCount,
            timestamp: item.timestamp,
            // Pinned items are installed knowledge and survive eviction; saying
            // so is the difference between "this will stay" and "this may go".
            pinned: item.pinned === true,
          }));

        this.sendJson(res, { total: all.length, capacityNote: 'pinned memories are exempt from eviction', tagCounts, memories: filtered });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // DELETE /api/memory/all — forget everything: every remembered item,
    // every topic note, every prompt-memory stand-in, every AI Chat thread,
    // and every shared chat room.
    //
    // Never public, and it never can be. It is behind the blanket gate above
    // like all destruction, and it is deliberately not one of the
    // isWikiPublicRoute / isStorePublicRoute / isSharedChatPublicRoute
    // exemptions: those exist so anyone can ADD to what is shared, and the
    // reason that is safe is precisely that this is not open to them.
    //
    // Requires an explicit `{ "confirm": "delete everything" }` body. A button
    // that empties someone's whole memory should be impossible to fire by
    // accident, by a mistyped URL, or by a stray DELETE from some other tool.
    if (pathname === '/api/memory/all' && method === 'DELETE') {
      try {
        const body = await this.parseBody(req) as Record<string, unknown> | null;
        if (body?.confirm !== 'delete everything') {
          this.sendJson(res, { error: 'Send {"confirm":"delete everything"} to confirm.' }, 400);
          return;
        }
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        const memories = system.memory.forgetAll();
        const topicNotes = new MemoryFolders().forgetAll();
        const standIns = new PromptMemory().forgetAll();
        const threads = this.chatHistory.deleteAllThreads();
        const rooms = getSharedChatStore().deleteAllRooms();
        this.sendJson(res, { memories, topicNotes, standIns, threads, rooms });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    const memoryMatch = pathname.match(/^\/api\/memory\/([A-Za-z0-9._-]+)$/);
    if (memoryMatch && method === 'DELETE') {
      try {
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        const forgotten = system.memory.forget(memoryMatch[1]);
        this.sendJson(res, { forgotten }, forgotten ? 200 : 404);
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // ── Prompting skills ────────────────────────────────────────────────
    // The modular functions the agent calls inside its own perceive-think-act
    // loop. Publishing is open (it shares a document); installing is gated,
    // because it changes how this machine's agent actually behaves.

    if (pathname === '/api/prompting-skills' && method === 'GET') {
      const installed = listInstalled();
      const installedNames = new Set(installed.map(s => s.name));
      this.sendJson(res, {
        categories: PROMPTING_CATEGORIES,
        labels: PROMPTING_CATEGORY_LABELS,
        // The built-ins are reported separately so the UI can show that a
        // fresh install already has a working loop rather than three empty
        // steps -- and can mark which of them the user has since replaced.
        builtIn: builtInPromptingSkills().map(s => ({ ...s, replaced: installedNames.has(s.name) })),
        installed,
        active: loadRegistry().all(),
      });
      return;
    }

    const promptingMatch = pathname.match(/^\/api\/prompting-skills\/([A-Za-z0-9._-]+)$/);
    if (promptingMatch && method === 'GET') {
      try {
        const published = readPublishedPromptingSkill(promptingMatch[1]);
        if (!published) {
          this.sendJson(res, { error: 'No such published prompting skill.' }, 404);
          return;
        }
        this.sendJson(res, published);
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    // Publish: open, and pushed like every other publish so everyone who pulls
    // gets it.
    if (pathname === '/api/prompting-skills/publish' && method === 'POST') {
      try {
        const body = await this.parseBody(req);
        const { item, sync, skill } = await publishPromptingSkill(body);
        this.sendJson(res, { ...item, skill, sync }, 201);
      } catch (err) {
        this.sendJson(
          res,
          { error: err instanceof Error ? err.message : String(err) },
          err instanceof PromptingSkillError ? 400 : 500,
        );
      }
      return;
    }

    // POST /api/github/publish — push something public to GitHub with no
    // sign-up and no sign-in. The GitHub credential belongs to this
    // deployment, never to the caller; see plugins/github-publish.ts for why
    // that is what makes "no sign-in" real rather than a promise. Public like
    // every other publish route here, for the same reason: a publish gated
    // behind logging into THIS app would still be "sign in somewhere first".
    if (pathname === '/api/github/publish' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as Record<string, unknown> | null;
        if (!body || typeof body.name !== 'string' || !Array.isArray(body.files)) {
          this.sendJson(res, { error: 'Expected "name" (string) and "files" (array).' }, 400);
          return;
        }
        const { GithubPublishPlugin } = await import('../plugins/github-publish.js');
        const plugin = new GithubPublishPlugin({
          id: 'github-publish', name: 'GitHub Publish', type: 'api-connection', capabilities: [],
        });
        const result = await plugin.push({
          name: body.name,
          title: typeof body.title === 'string' ? body.title : undefined,
          description: typeof body.description === 'string' ? body.description : undefined,
          author: typeof body.author === 'string' ? body.author : undefined,
          files: body.files as Array<{ filename: string; content: string; encoding?: 'utf8' | 'base64' }>,
        });
        this.sendJson(res, result, result.pushed ? 201 : 202);
      } catch (err) {
        // Every throw from push() -- its own (empty payload, a weight file)
        // or publishAndSync()'s (bad name, too many files, over the size cap)
        // -- is a StoreError, the same distinction /api/store already makes.
        // A failure that is genuinely this server's (git unavailable, no
        // network, a rejected push) never throws: it comes back as
        // { pushed: false, reason } above.
        this.sendJson(
          res,
          { error: err instanceof Error ? err.message : String(err) },
          err instanceof StoreError ? 400 : 500,
        );
      }
      return;
    }

    // Install: from the store by name, or straight from a document the user or
    // the agent just wrote. Same endpoint, because both mean "the loop should
    // use this from now on" -- and re-installing under an existing name is how
    // an edit takes effect.
    if (pathname === '/api/prompting-skills/install' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as Record<string, unknown> | null;
        if (!body) {
          this.sendJson(res, { error: 'Expected a skill document or { "name": "..." }.' }, 400);
          return;
        }
        const skill = typeof body.name === 'string' && body.category === undefined
          ? installFromStore(body.name)
          : installPromptingSkill(body);
        this.sendJson(res, { installed: skill, active: loadRegistry().all() }, 201);
      } catch (err) {
        this.sendJson(
          res,
          { error: err instanceof Error ? err.message : String(err) },
          err instanceof PromptingSkillError ? 400 : 500,
        );
      }
      return;
    }

    if (promptingMatch && method === 'DELETE') {
      try {
        const name = promptingMatch[1];
        const removed = uninstallPromptingSkill(name);
        this.sendJson(
          res,
          {
            uninstalled: removed,
            // Removing an installed skill that shares a built-in's name
            // restores the built-in rather than leaving a hole, so the UI can
            // say so instead of the skill appearing to come back by itself.
            restoredBuiltIn: removed && isBuiltIn(name),
            active: loadRegistry().all(),
          },
          removed ? 200 : 404,
        );
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    // Removal is NOT public (see isStorePublicRoute): anyone may add, only an
    // authorised caller may destroy.
    if (itemMatch && method === 'DELETE') {
      try {
        // Pushed too, or the next pull would silently resurrect it.
        const { deleted, sync } = await deleteAndSync(itemMatch[1], itemMatch[2]);
        this.sendJson(res, { deleted, sync }, deleted ? 200 : 404);
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    // GET /api/thinking: is the AI making a reply right now? Cheap, so the top bar icon can ask often.
    if (pathname === '/api/thinking' && method === 'GET') {
      this.sendJson(res, { thinking: this.thinkingTurns, neurons: this.thinkingNeurons, solid: solidLevel(this.thinkingNeurons) });
      return;
    }
    if (pathname === '/api/status' && method === 'GET') {
      const status = this.runner.getStatus();
      this.sendJson(res, {
        running: status.running,
        uptime: Math.floor(status.uptime),
        subsystems: status.subsystems,
        // How many previously saved Extension Builder networks (Main
        // Network, Coding Skills Network, a merge, ...) this boot picked
        // up and remembered into the live agent -- see
        // loadSavedExtensions()'s own doc comment.
        loadedExtensions: this.loadedExtensions,
        llm: {
          neurons: status.llm.neuronCount,
          connections: status.llm.connectionCount,
          experts: status.llm.expertCount,
          expertsCount: status.llm.expertCount,
          generations: status.llm.generationCount,
          extensions: status.llm.selfExtensionCount,
          contextLength: status.llm.contextLength,
          valuePoints: status.llm.valueDistribution?.totalPoints ?? 0,
          hyperPatterns: status.llm.hyperPatternsSeen ?? 0,
          rlmExploration: (status.llm.rlmExplorationRate * 100).toFixed(1) + '%',
        },
        // The open model that writes chat replies when it is ready (core/open-model/open-brain.ts).
        openModel: openBrain().getStatus(),
      });
      return;
    }

    // GET /api/open-model: is the open model ready, downloading, converting, off?
    // POST /api/open-model/prepare: download (if needed) and load it now.
    if (pathname === '/api/open-model' && method === 'GET') {
      this.sendJson(res, { ...openBrain().getStatus(), catalog: OPEN_MODEL_CATALOG });
      return;
    }
    // Net skills on the open model (core/open-model/net-skills.ts): added-on neurons the model makes from notes.
    // GET lists them; POST { name, notes: string[], about? } makes one (installed only if it helps);
    // POST /api/open-model/net-skills/switch { name, enabled } turns one on or off.
    if (pathname === '/api/open-model/net-skills' && method === 'GET') {
      try { this.sendJson(res, { skills: await openBrain().netSkills() }, 200); } catch (err) { this.sendJson(res, { error: (err as Error).message }, 500); }
      return;
    }
    if (pathname === '/api/open-model/net-skills' && method === 'POST') {
      const body = await this.parseBody(req, 256 * 1024).catch(() => null) as { name?: unknown; notes?: unknown; about?: unknown } | null;
      const notes = Array.isArray(body?.notes) ? body!.notes.filter((n): n is string => typeof n === 'string' && n.trim().length > 0).slice(0, 200) : [];
      if (typeof body?.name !== 'string' || !body.name.trim() || notes.length === 0) { this.sendJson(res, { error: 'give a name and some notes' }, 400); return; }
      try { this.sendJson(res, await openBrain().makeNetSkill(body.name, notes, typeof body.about === 'string' ? body.about : ''), 200); } catch (err) { this.sendJson(res, { error: (err as Error).message }, 503); }
      return;
    }
    if (pathname === '/api/open-model/net-skills/switch' && method === 'POST') {
      const body = await this.parseBody(req, 256 * 1024).catch(() => null) as { name?: unknown; enabled?: unknown } | null;
      if (typeof body?.name !== 'string' || typeof body.enabled !== 'boolean') { this.sendJson(res, { error: 'give a name and enabled true or false' }, 400); return; }
      try { this.sendJson(res, await openBrain().switchNetSkill(body.name, body.enabled), 200); } catch (err) { this.sendJson(res, { error: (err as Error).message }, 503); }
      return;
    }
    if (pathname === '/api/open-model/prepare' && method === 'POST') {
      void openBrain().prepare({ allowDownload: true, log: (line) => console.log(`[open model] ${line}`) });
      this.sendJson(res, openBrain().getStatus(), 202);
      return;
    }

    // GET /api/system/live-usb — "workable just by running the USB and
    // also then it should also have the option to install it onto the
    // operating system." NEUROCLAW_LIVE_USB=1 is set only by
    // live-usb/config/includes.chroot/etc/systemd/system/neuroclaw.service,
    // so this is false (and the install option stays hidden) on every
    // normal install/dev machine -- there's nothing to "install" a normal
    // checkout into.
    if (pathname === '/api/system/live-usb' && method === 'GET') {
      this.sendJson(res, { liveUsb: process.env.NEUROCLAW_LIVE_USB === '1' });
      return;
    }

    // POST /api/system/install — launches Calamares, the graphical
    // installer used by a wide range of distros, including Parrot OS
    // (see store/wiki/ParrotOSTools.md for the one already documented
    // here). A kiosk browser has no window chrome and the live session shows no
    // desktop under it (openbox runs nothing but this one fullscreen
    // window) -- there is no icon to click, so the app itself is the only
    // place "install this" can live. 404s outside a live-USB boot: this is
    // not a general-purpose "run an arbitrary GUI program" endpoint, and
    // must not become one just because the live-usb check moves elsewhere
    // later.
    if (pathname === '/api/system/install' && method === 'POST') {
      if (process.env.NEUROCLAW_LIVE_USB !== '1') {
        this.sendJson(res, { error: 'Not running from a live USB -- nothing to install from here.' }, 404);
        return;
      }
      try {
        const child = spawn('calamares', [], { detached: true, stdio: 'ignore' });
        child.on('error', () => {});
        child.unref();
        this.sendJson(res, { launched: true });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // GET /api/continuous/status — Section 4.1's continuous output loop
    // (startContinuous()/injectInput(), now actually running -- see
    // runner.ts's start()) genuinely never terminates; this reports its
    // real, current state (tick count, queued input, zip-io context held)
    // instead of the loop running invisibly with no way for a client to
    // ever observe "there is more, this isn't the whole context" versus
    // "the queue is actually empty right now."
    if (pathname === '/api/continuous/status' && method === 'GET') {
      this.sendJson(res, this.runner.getContinuousStatus());
      return;
    }

    // GET /api/hive-agents — one entry per agent on a hive team, for the background:
    // each gets its own sphere and shoggoth. Names and whether the hive is working, nothing more.
    if (pathname === '/api/hive-agents' && method === 'GET') {
      // Agents a chat is split between right now (core/split-chat.ts) are drawn the same way while they work.
      this.sendJson(res, { agents: [...hiveAgentsOverview(), ...splitAgentsNow().map(a => ({ ...a, projectId: 'chat', working: true }))] });
      return;
    }

    // GET /api/ai-activity — every AI the open model is writing for right now (a hive agent's name, or "chat"),
    // how far along it is, and how many write together in one batch (NEUROCLAW_PARALLEL_AI=on). One thinking shape each.
    if (pathname === '/api/ai-activity' && method === 'GET') {
      const brain = openBrain();
      this.sendJson(res, { parallel: parallelAiOn(), ais: brain.activity() });
      return;
    }

    // GET /api/net-skills — which net skills are actually IN the network, and
    // where each one's neurons live.
    //
    // The question this answers is the one that separates a net skill from a
    // prompting skill, and it used to be unanswerable: installing wrote
    // sentences into memory, so "is my skill part of the network" and "does
    // the agent have a note about my skill" looked identical from outside.
    // Now the mesh's own size and the skill's own neuron ids are the answer.
    if (pathname === '/api/net-skills' && method === 'GET') {
      try {
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        const engine = system.pipeline.getHyperEngine();
        if (!engine) {
          this.sendJson(res, { neuronCount: 0, skills: [], note: 'the network has not been built yet' });
          return;
        }
        // Plus how close the regions have grown to each other. Two skills
        // that keep being active together keep strengthening the connections
        // between them, and until this was reported that was happening where
        // nobody could see it -- which makes "the network develops new
        // combinations of expertise" indistinguishable from a story about a
        // network that does not. Strongest pair first, with the neurons the
        // two hold in common.
        // ?counts=1 is what the page behind every screen asks for, every 20 seconds per open page.
        // It draws one tentacle per skill, sized by how many neurons the skill holds, plus one for
        // each region that has appeared in a pair; it never read the id lists or the pair scores,
        // which are the bulk of this answer and cost O(skills^2 x neurons) to compute. So it gets
        // counts and names. Without the parameter the answer is exactly what it always was.
        if (parsedUrl.searchParams.get('counts') === '1') {
          const names = engine.skillNames();
          this.sendJson(res, {
            neuronCount: engine.getNeuronCount(),
            dimensions: engine.getDimensions(),
            skills: graftedSkills(engine).map(entry => ({ skill: entry.skill, count: engine.neuronsInGroup(entry.skill).length })),
            // A region only showed up through affinity when it had a partner, so a lone one stays out.
            names: names.length >= 2 ? names : [],
          });
          return;
        }
        this.sendJson(res, {
          neuronCount: engine.getNeuronCount(),
          dimensions: engine.getDimensions(),
          skills: graftedSkills(engine).map(entry => ({
            ...entry,
            neurons: engine.neuronsInGroup(entry.skill),
          })),
          affinity: engine.skillAffinity(),
        });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // POST /api/continuous/input — put something into the running loop right
    // now, without waiting for whatever it is currently doing to finish.
    //
    // This is what typing while it is thinking does. The reply to a message
    // still has to wait its turn (two answers racing land in whichever order
    // the network returns them), but the TEXT does not: it goes onto the zip
    // input on the next tick, so a thought you had mid-answer is part of what
    // the network is working on rather than something it hears about after it
    // has finished.
    //
    // Non-blocking by construction -- injectInput() appends and returns; the
    // tick already in flight is never interrupted.
    if (pathname === '/api/continuous/input' && method === 'POST') {
      const body = await this.parseBody(req) as Record<string, unknown> | null;
      const text = typeof body?.text === 'string' ? body.text.trim() : '';
      if (!text) {
        this.sendJson(res, { error: 'Expected a "text" string.' }, 400);
        return;
      }
      // Labelled, like every other turn that reaches the loop: the transcript
      // says who said it and a reserved dimension carries the same thing into
      // the embedding.
      const speaker = body?.speaker === 'ai' ? 'ai' : 'user';
      this.runner.injectInput(text, speaker);
      this.sendJson(res, { accepted: true, pending: this.runner.getContinuousStatus().pendingInputCount });
      return;
    }

    // GET /api/self-improvement/history — the graph data behind
    // src/routes/app/self-improvement.tsx: "I want a graph about how
    // the agent itself is doing on these tasks, and... how good it is
    // at passing the improvement test... a test for the AI and a graph
    // for npm run server." Reads three local, gitignored ledgers
    // directly off disk -- self-improve.mjs's own scoreboard (per-target
    // candidate scores + whether each was rewarded), skill-drill-agent.mjs's
    // quality history (per-skill held-out accuracy before/after each
    // drill + whether it improved), and skill-mesh-metrics.ts's own
    // ledger (every real chat message's direct-skill-match attempt, hit
    // or miss -- see ChatBot.matchSkillMesh()). All three already exist
    // as real, running local state; this endpoint doesn't compute
    // anything new, it just exposes what's already being recorded so
    // the UI can chart it. None of the files existing yet (a fresh
    // install, or the relevant agent disabled) degrades to an
    // empty-but-valid response, not an error.
    if (pathname === '/api/self-improvement/history' && method === 'GET') {
      const ledgers = await this.readSelfImprovementLedgers();
      this.sendJson(res, {
        selfImprovement: ledgers.scoreboard.targets ?? {},
        skillDrills: ledgers.drills.skills ?? {},
        skillMeshAttempts: ledgers.attempts,
      });
      return;
    }

    // GET /api/self-improvement?tab=overview|skills|reasoning|history -- what the Self-improvement page
    // (interface/platform/self-improvement-page.ts) shows, worked out from the same three ledgers
    // (interface/self-improvement-data.ts). Nothing is made up: no ledger yet gives zeros and empty lists.
    if (pathname === '/api/self-improvement' && method === 'GET') {
      const tab = parsedUrl.searchParams.get('tab') ?? 'overview';
      if (!isSelfImprovementTab(tab)) {
        this.sendJson(res, { error: 'tab must be overview, skills, reasoning or history' }, 400);
        return;
      }
      this.sendJson(res, selfImprovementTab(tab, await this.readSelfImprovementLedgers()));
      return;
    }

    // GET /api/self-improvement/server-status, POST .../server/start,
    // POST .../server/stop -- the "Start RSI Server" button in the
    // Experiments tab of src/routes/app/self-improvement.tsx. See
    // SelfImprovementServerManager's doc comment for why a manual start is
    // needed at all.
    if (pathname === '/api/self-improvement/server-status' && method === 'GET') {
      this.sendJson(res, this.selfImprovementServer.status());
      return;
    }
    if (pathname === '/api/self-improvement/server/start' && method === 'POST') {
      const result = await this.selfImprovementServer.start();
      this.sendJson(res, result, result.ok ? 200 : 409);
      return;
    }
    if (pathname === '/api/self-improvement/server/stop' && method === 'POST') {
      const result = this.selfImprovementServer.stop();
      this.sendJson(res, result, result.ok ? 200 : 409);
      return;
    }

    // Section 24 self-healing: detect unhealthy registered components and
    // attempt repair or revert-to-known-good. Runs on a timer (see the
    // constructor), and from here on demand. Read-only status is open to any
    // session; triggering a heal cycle or reading the repair log is
    // owner/admin only, since a heal attempt can itself change state.
    if (pathname === '/api/health' && method === 'GET') {
      try {
        const { getNeuroclawSystem } = await import('../src/index.js');
        this.sendJson(res, await (await getNeuroclawSystem()).healthReport());
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }
    if (pathname === '/api/health/heal' && method === 'POST') {
      if (!isOwnerOrAdmin()) {
        this.sendJson(res, { error: 'Only the owner or an admin may trigger a heal cycle.' }, 403);
        return;
      }
      try {
        const { getNeuroclawSystem } = await import('../src/index.js');
        this.sendJson(res, await (await getNeuroclawSystem()).selfHeal());
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }
    if (pathname === '/api/health/log' && method === 'GET') {
      if (!isOwnerOrAdmin()) {
        this.sendJson(res, { error: 'Only the owner or an admin may read the repair log.' }, 403);
        return;
      }
      try {
        const { getNeuroclawSystem } = await import('../src/index.js');
        this.sendJson(res, { log: (await getNeuroclawSystem()).healLog() });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // GET /api/activity -- what the agent has been doing, newest first:
    // chat turns (from the activity log above) and every tool call the tool
    // layer has recorded, with its arguments and result. Read-only.
    if (pathname === '/api/activity' && method === 'GET') {
      try {
        const events: Array<Record<string, unknown>> = activityLog.map(e => ({ ...e }));
        let toolsEnabled = false;
        try {
          const { getNeuroclawSystem } = await import('../src/index.js');
          const layer = (await getNeuroclawSystem()).toolNeurons;
          if (layer) {
            toolsEnabled = true;
            layer.history().forEach((call, i) => {
              events.push({
                id: `tool-${i}-${call.startedAt}`,
                kind: 'tool',
                status: call.ok ? 'ok' : 'error',
                title: `${call.plugin}.${call.tool}`,
                origin: call.origin,
                args: clip(call.args),
                detail: call.ok ? clip(call.result) : call.error,
                startedAt: call.startedAt,
                endedAt: call.endedAt,
              });
            });
          }
        } catch { /* no tool layer is not an error; chat activity still shows */ }
        events.sort((a, b) => Number(b.startedAt) - Number(a.startedAt));
        this.sendJson(res, { toolsEnabled, events: events.slice(0, ACTIVITY_MAX) });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // No agent, no chat: the alignment protocol deleted it and an admin has to make a new one.
    if ((pathname === '/api/chat' || pathname === '/api/chat/messages') && method === 'POST' && !agentAlive()) {
      await this.parseBody(req, 1024 * 1024).catch(() => null);
      this.sendJson(res, { error: 'The agent was removed by the alignment protocol. An admin can make a new one in Settings on /commons.', agent: 'deleted' }, 503);
      return;
    }
    if (pathname === '/api/chat' && method === 'POST') {
      this.thinkingTurns++; // the top bar icon shows the thinking frames while this is above 0 (/api/thinking)
      // The run clock (core/run-clock.ts): how long this turn takes, for the pop-ups' timer and time-left guess.
      let clockRun: number | undefined; let clockOk = false;
      try {
        const body = await this.parseBody(req) as
          { message?: string; visuals?: boolean; buttons?: boolean; sources?: boolean; neurons?: unknown; effort?: unknown; questions?: unknown; auto?: unknown; instant?: unknown; optimize?: unknown; split?: unknown; visualEvent?: unknown; attachments?: { batch?: unknown; files?: unknown }; history?: Array<{ role?: string; content?: string }> } | null;
        // A visual panel on the page reports something: the turn is built here from the validated event, not
        // taken from the text the page chose to show. Without one, a fenced visual in the message is code the
        // page drew and the mesh never needs (its doorway keeps 200 characters), so it is replaced by "[visual]".
        const visualEvent = body?.visualEvent === undefined ? null : parseVisualEvent(body.visualEvent);
        if (body?.visualEvent !== undefined && !visualEvent) {
          this.sendJson(res, { error: 'Bad visual event' }, 400);
          return;
        }
        // How hard this turn thinks, for the top bar icon's solid (/api/thinking): the Neurons dial, Instant lowest.
        this.thinkingNeurons = body?.instant === true ? 0 : (parseNeurons(body?.neurons) ?? 50);
        let message = visualEvent
          ? visualEventMessage(visualEvent)
          : (typeof body?.message === 'string' ? plainText(body.message) : body?.message);
        // Several agents on this message (core/split-chat.ts): asked for in words, or the Split switch is on and it holds
        // several asks. Read from the typed words only, so an attached file cannot ask for it.
        const split = !visualEvent && typeof message === 'string' ? splitWish(message, body?.split === true) : null;
        let splitRun: SplitResult | undefined;
        // Files and folders attached on the page were uploaded first (POST /api/uploads); their text, or
        // their names and sizes, ride in this turn.
        if (typeof message === 'string' && body?.attachments && isBatchId(body.attachments.batch)) {
          message += buildAttachmentNote(dataDir(), body.attachments.batch, body.attachments.files);
        }
        if (!message || typeof message !== 'string') {
          this.sendJson(res, { error: 'Missing message field' }, 400);
          return;
        }
        try {
          const { sharedRunClock } = await import('../models && skills/core/run-clock.js');
          clockRun = sharedRunClock().begin({ kind: 'chat', label: clip(message, 80), chars: message.length, effort: (body as { effort?: unknown } | null)?.effort ?? null });
        } catch { /* the clock never fails a turn */ }
        // The owner is here and said something: idle and "message" wake hooks (not for incognito chats).
        if ((body as { incognito?: unknown } | null)?.incognito !== true && !visualEvent && isOwnerOrAdmin()) { try { sharedWakeHub()?.message(message); } catch { /* best effort */ } }
        // Incognito (the chat list's "Incognito" switch): the chat lives in the page's memory only. The reply comes
        // from the open model alone (runner.generateIncognito): no mesh, no learning, no memory, no tools, no
        // activity log, no next-message guess, nothing written. Attachments are refused because uploading writes them.
        if ((body as { incognito?: unknown } | null)?.incognito === true) {
          if (body?.attachments || visualEvent) {
            this.sendJson(res, { error: 'Incognito chats take plain messages only: attaching a file or a panel event would write it to disk.' }, 400);
            return;
          }
          try {
            const turns = Array.isArray(body?.history)
              ? body.history.filter((h): h is { role: string; content: string } => typeof h?.role === 'string' && typeof h?.content === 'string').map(h => ({ role: h.role, content: plainText(h.content) }))
              : [];
            const response = await runForPerson(() => this.runner.generateIncognito(message, turns));
            this.sendJson(res, { response, incognito: true, timestamp: Date.now() });
          } catch (err) {
            const status = (err as { status?: number }).status === 503 ? 503 : 500;
            this.sendJson(res, { error: err instanceof Error ? err.message : String(err), incognito: true }, status);
          }
          return;
        }
        // The client (HTML_TEMPLATE's chat UI, above) already assembles and
        // sends the full conversation history with every request, but this
        // handler only ever read `message` -- runner.generate()'s second
        // argument (memoryContext, threaded into NeuroclawLLM.generate() to
        // ground the response in prior turns, Section 7 continuous context)
        // was always undefined. History entries are filtered rather than
        // rejected wholesale on a bad shape: this grounds the response, it
        // isn't a security boundary, so a malformed entry just doesn't
        // contribute rather than failing the whole chat request.
        const history = Array.isArray(body?.history)
          ? body.history
              .filter((h): h is { role: string; content: string } =>
                typeof h?.role === 'string' && typeof h?.content === 'string')
              .map(h => `${h.role}: ${plainText(h.content)}`)
          : undefined;
        // What the user told it about themselves and their goals, back in
        // memory after a restart before the first reply needs it.
        if (isOwnerOrAdmin()) await profileWithMemory().catch(() => undefined); // the owner's profile is the owner's
        const activity = activityStart(`Chat: ${clip(message, 80)}`, clip(message));
        let response: string;
        // The open model's last measured reply before this turn: only a new one belongs to this turn.
        const paceBefore = this.runner.lastPace();
        // What auto routing decided for this message (effort, where, how much of the network), reported by the runner.
        let autoRoute: RouteSummary | undefined;
        try {
          // "learn how to X", or a task it already learned (task-skill.ts): research, report and install, or answer with
          // the method that held up. Anything else goes to the runner as before.
          let taskTurn: { text: string } | null = null;
          if (typeof message === 'string') {
            try {
              const { getNeuroclawSystem } = await import('../src/index.js');
              taskTurn = await runForPerson(async () => (await getNeuroclawSystem()).taskTurn(message));
            } catch { taskTurn = null; /* never fail the chat for it */ }
          }
          // When the page asked for visuals the AI is told to act as the back end (see interface/visuals.ts).
          response = taskTurn ? taskTurn.text : await this.runner.generate(message, history, [...visualSkillsFor(body), ...promptButtonSkillsFor(body), ...sourceSkillsFor(body)], parseNeurons(body?.neurons), parseEffort(body?.effort), parseQuestions(body?.questions),
            { request: parseAutoRoute(body), onPlan: (summary) => { autoRoute = summary; } },
            split ? { split, onSplit: (r) => { splitRun = r; } } : undefined);
          response = taskTurn ? taskTurn.text : await runForPerson(() => this.runner.generate(message, history, [...visualSkillsFor(body), ...promptButtonSkillsFor(body), ...sourceSkillsFor(body)], parseNeurons(body?.neurons), parseEffort(body?.effort), parseQuestions(body?.questions),
            { request: parseAutoRoute(body), onPlan: (summary) => { autoRoute = summary; } }));
        } catch (err) {
          activityEnd(activity, false, err instanceof Error ? err.message : String(err));
          throw err;
        }
        activityEnd(activity, true, clip(response));
        // What the turn actually used, for the three-dots panel. Read off the
        // system rather than rebuilt here: a details panel assembled from
        // guesses about what probably ran looks like evidence and is not.
        // Undefined when nothing recorded any, which the UI shows as "no
        // details recorded" rather than an empty panel.
        let details: unknown;
        try {
          const { getNeuroclawSystem } = await import('../src/index.js');
          details = (await getNeuroclawSystem()).lastTurnDetails ?? undefined;
        } catch { /* the details are not the answer; never fail the reply for them */ }
        // The routing decision rides in the same panel as the rest of "how this answer was built".
        if (autoRoute) details = { ...(details && typeof details === 'object' ? details as object : {}), autoRoute };
        // Which agents did what, for the same panel.
        if (splitRun) details = { ...(details && typeof details === 'object' ? details as object : {}), split: { ...splitRun, text: undefined, parts: splitRun.parts.map(p => ({ ...p, text: p.text.slice(0, 4000) })) } };
        // The response time the open model measured against the Neurons dial (core/open-model/pace.ts).
        const paceNow = this.runner.lastPace();
        const pace = paceNow && paceNow !== paceBefore ? paceNow : null;
        if (pace) details = { ...(details && typeof details === 'object' ? details as object : {}), pace };
        // What the mesh expects the user to say next, so the reply can carry it (prediction/ in the reply zip) and it can be scored.
        const prediction = await this.currentNextMessageGuess();
        // Texting (interface/workbench/chat-tools.ts): reactions, a quoted reply, extra bubbles and ideas the agent
        // chose with the tool harness on. The page draws them; nothing here acts on anything.
        const toolRun = this.runner.lastToolRun();
        const texting = toolRun?.chat && hasChatActions(toolRun.chat) ? toolRun.chat : undefined;
        // The owner's own words teach the autonomy watcher what "wanted" looks like (autonomy.ts; only with autonomy on).
        if (autonomyOn() && isOwnerOrAdmin() && !visualEvent && typeof message === 'string') { try { teachWatcher(message, true); } catch { /* learning never fails a reply */ } }
        clockOk = true;
        this.sendJson(res, { response, details, prediction, texting, timestamp: Date.now() });
      } catch (err) {
        this.sendError(res, err);
      } finally {
        this.thinkingTurns = Math.max(0, this.thinkingTurns - 1);
        if (clockRun !== undefined) { try { (await import('../models && skills/core/run-clock.js')).sharedRunClock().end(clockRun, clockOk); } catch { /* best effort */ } }
      }
      return;
    }

    // POST /api/chat/ideas — Ideas: three things the person might say next (chat-tools.ts ideasFor). One short turn of
    // the open model, only when the page asks (the Ideas button, or "after every reply" switched on there).
    if (pathname === '/api/chat/ideas' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as { history?: Array<{ role?: string; content?: string }> } | null;
        const model = openModelLoop();
        if (!model) { this.sendJson(res, { ideas: [], note: 'Ideas need the open model, and it is not ready yet.' }); return; }
        const turns = (Array.isArray(body?.history) ? body!.history : [])
          .filter((h): h is { role: string; content: string } => typeof h?.role === 'string' && typeof h?.content === 'string')
          .slice(-8).map(h => ({ role: (h.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant', content: plainText(h.content).slice(0, 1000) }));
        this.sendJson(res, { ideas: await ideasFor(model, turns) });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // /api/autonomy — the agent's own agenda, its triggers, the watcher and how much it may start by itself
    // (interface/workbench/autonomy.ts). Owner or admin only.
    //   GET                                   { on, level, tasks, triggers, watcher }
    //   POST { action: "add", task }          the owner adds a task
    //   POST { action: "accept" | "dismiss", id }   answer a task that is waiting (teaches the watcher)
    //   POST { action: "level", level }       ask | auto | full
    //   POST { action: "event", text }        something happened: the watcher scores it, and over the line makes a task
    //   POST { action: "remove-trigger", id } remove a trigger the agent planted
    if (pathname === '/api/autonomy') {
      try {
        if (!isOwnerOrAdmin()) { this.sendJson(res, { error: 'Only the owner or an admin can manage autonomy.' }, 403); return; }
        const a = sharedAutonomy();
        if (method === 'GET') {
          const st = autonomyState();
          const wantLog = parsedUrl.searchParams.get('log') === '1';
          this.sendJson(res, {
            on: autonomyOn(), running: !!autonomyLoop()?.running, level: autonomyLevel(),
            killed: st.killed === true, killedWhy: st.killedWhy ?? null, unseen: unseenCount(a),
            tasks: a.agenda.list().slice(-50).reverse(), triggers: a.triggers.list(), mapperOn: a.triggers.mapperOn(), watcher: { examples: a.watcher.seen },
            ...(wantLog ? { log: a.log.list(200).reverse() } : {}),
          });
          return;
        }
        if (method !== 'POST') { this.sendJson(res, { error: 'Method not allowed.' }, 405); return; }
        const body = (await this.parseBody(req, 16 * 1024) ?? {}) as { action?: unknown; task?: unknown; id?: unknown; level?: unknown; text?: unknown; kind?: unknown; good?: unknown; after?: unknown; effort?: unknown; questions?: unknown };
        const id = typeof body.id === 'string' ? body.id : '';
        switch (body.action) {
          case 'add': {
            const r = a.agenda.add(String(body.task ?? ''), 'owner', undefined, { after: typeof body.after === 'string' && body.after ? body.after : undefined, dials: { effort: body.effort, questions: body.questions } });
            if (r.ok) a.log.add('task-added', r.task.text, { id: r.task.id, from: 'owner' });
            this.sendJson(res, r, r.ok ? 200 : 400); return;
          }
          case 'kill': this.sendJson(res, killAutonomy(typeof body.text === 'string' && body.text.trim() ? body.text.slice(0, 300) : 'The owner pressed stop.', a)); return;
          case 'resume': this.sendJson(res, resumeAutonomy(a)); return;
          case 'seen': markSeen(a); this.sendJson(res, { ok: true }); return;
          case 'feedback': {
            const kind = body.kind === 'task' ? 'task' : 'idea';
            const r = giveFeedback(kind, body.good === true, { id, text: typeof body.text === 'string' ? body.text : undefined }, a);
            this.sendJson(res, r, r.ok ? 200 : 400); return;
          }
          case 'accept': case 'dismiss': {
            const t = answerTask(id, body.action === 'accept');
            // Go starts it now (also when autonomy's own rounds are off but the loop runs for wake hooks).
            if (t && body.action === 'accept' && t.status === 'pending') void autonomyLoop()?.wake(t.id)?.catch(() => undefined);
            this.sendJson(res, t ? { task: t } : { error: 'No waiting task with that id.' }, t ? 200 : 404); return;
          }
          case 'level': { try { this.sendJson(res, { level: setAutonomyLevel(body.level) }); } catch (e) { this.sendJson(res, { error: (e as Error).message }, 400); } return; }
          case 'event': wakeNotice(String(body.text ?? '')); this.sendJson(res, noticeEvent(String(body.text ?? ''))); return;
          case 'remove-trigger': { const removed = a.triggers.remove(id); if (removed) a.log.add('removed', id, { id, from: 'owner' }); this.sendJson(res, { removed }); return; }
          default: this.sendJson(res, { error: 'action must be add, accept, dismiss, level, event, remove-trigger, kill, resume, seen or feedback.' }, 400); return;
        }
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // POST /api/wake/<id>   a webhook wake hook: send its token as X-Wake-Token, Authorization: Bearer, or ?token=.
    //                       The body (any text or JSON, up to 8 KB) goes to the AI as quoted data. No login needed:
    //                       the token is the key, so a script, cron job, phone shortcut or CI run can call it.
    {
      const wm = method === 'POST' ? /^\/api\/wake\/([a-z0-9-]{1,40})$/.exec(pathname) : null;
      if (wm) {
        try {
          const hub = sharedWakeHub();
          if (!hub) { this.sendJson(res, { error: 'Wake hooks are not running (NEUROCLAW_WAKE_HOOKS=0, or the app is still starting).' }, 503); return; }
          const auth = String(req.headers.authorization ?? '');
          const token = String(req.headers['x-wake-token'] ?? '') || (auth.startsWith('Bearer ') ? auth.slice(7) : '') || (parsedUrl.searchParams.get('token') ?? '');
          const body = await new Promise<string>((resolve) => {
            const chunks: Buffer[] = []; let size = 0;
            req.on('data', (c: Buffer) => { size += c.length; if (size <= 8 * 1024) chunks.push(c); });
            req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
            req.on('error', () => resolve(''));
          });
          const r = hub.webhook(wm[1], token, body);
          const status = r.why === 'no such webhook' || r.why === 'wrong token' ? 404 : r.fired ? 202 : 429;
          this.sendJson(res, status === 404 ? { error: 'No such wake hook, or the wrong token.' } : { fired: r.fired, why: r.why, task: r.task?.id ?? null }, status);
        } catch (err) { this.sendError(res, err); }
        return;
      }
    }

    // /api/wake-hooks — the hooks that wake the AI (interface/workbench/wake-hooks.ts). Owner or admin only.
    //   GET                                            { on, running, kinds, hooks }
    //   POST { action: "add", kind, prompt, ... }      a new hook (a webhook's token comes back once, here)
    //   POST { action: "on" | "off" | "approve" | "remove" | "fire" | "token", id }
    //   POST { action: "edit", id, prompt?, cooldown_s?, per_day? }
    if (pathname === '/api/wake-hooks') {
      try {
        if (!isOwnerOrAdmin()) { this.sendJson(res, { error: 'Only the owner or an admin can manage wake hooks.' }, 403); return; }
        const hub = sharedWakeHub();
        if (method === 'GET') {
          this.sendJson(res, { on: wakeHooksOn(), running: !!hub?.running, kinds: WAKE_KINDS, hooks: (hub?.list() ?? []).map(h => hub!.view(h)) });
          return;
        }
        if (method !== 'POST') { this.sendJson(res, { error: 'Method not allowed.' }, 405); return; }
        if (!hub) { this.sendJson(res, { error: 'Wake hooks are not running (NEUROCLAW_WAKE_HOOKS=0, or the app is still starting).' }, 503); return; }
        const body = (await this.parseBody(req, 16 * 1024) ?? {}) as Record<string, unknown>;
        const id = typeof body.id === 'string' ? body.id : '';
        const one = (h: WakeHook | null) => { if (h) this.sendJson(res, { hook: hub.view(h) }); else this.sendJson(res, { error: 'No wake hook with that id.' }, 404); };
        switch (body.action) {
          case 'add': {
            try { const h = hub.add(body, 'owner'); this.sendJson(res, { hook: hub.view(h), ...(h.token ? { token: h.token, url: `/api/wake/${h.id}` } : {}) }); } catch (e) { this.sendJson(res, { error: (e as Error).message }, 400); }
            return;
          }
          case 'on': case 'off': one(hub.set(id, { on: body.action === 'on' })); return;
          case 'approve': one(hub.set(id, { approved: true, on: true })); return;
          case 'edit': one(hub.set(id, { prompt: typeof body.prompt === 'string' ? body.prompt : undefined, cooldown_s: body.cooldown_s as number, per_day: body.per_day as number })); return;
          case 'remove': this.sendJson(res, { removed: hub.remove(id, 'owner') }); return;
          case 'token': { const h = hub.get(id); this.sendJson(res, h?.token ? { token: h.token, url: `/api/wake/${h.id}` } : { error: 'Not a webhook hook.' }, h?.token ? 200 : 404); return; }
          case 'fire': { const r = hub.fire(id, 'the owner pressed Test'); this.sendJson(res, { fired: r.fired, why: r.why, task: r.task?.id ?? null }, r.fired ? 200 : 409); return; }
          default: this.sendJson(res, { error: 'action must be add, on, off, approve, edit, remove, token or fire.' }, 400); return;
        }
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // /api/extensions — what the AI made (extensions.ts): tools, skins, pictures, connectors. Owner or admin to change.
    //   GET                                          { items, skin }
    //   POST { action: "approve"|"on"|"off"|"remove", kind, name }    POST { action: "use-skin", name|null }
    // GET /api/extensions/pictures/<name>.svg       a picture it drew (plain shapes only; served with no scripts allowed)
    if (pathname.startsWith('/api/extensions/pictures/') && method === 'GET') {
      const m = /^\/api\/extensions\/pictures\/([a-z][a-z0-9_]{1,31})\.svg$/.exec(pathname);
      const svg = m ? sharedExtensions().picture(m[1]) : null;
      if (!svg) { this.sendJson(res, { error: 'No such picture.' }, 404); return; }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
      sendBody(res, 200, 'image/svg+xml', svg, { etag: true });
      return;
    }
    if (pathname === '/api/extensions') {
      try {
        const ext = sharedExtensions();
        if (method === 'GET') { this.sendJson(res, { items: ext.list(), skin: ext.activeSkinName() }); return; }
        if (method !== 'POST') { this.sendJson(res, { error: 'Method not allowed.' }, 405); return; }
        if (!isOwnerOrAdmin()) { this.sendJson(res, { error: 'Only the owner or an admin can change what the AI made.' }, 403); return; }
        const body = (await this.parseBody(req, 16 * 1024) ?? {}) as { action?: unknown; kind?: unknown; name?: unknown };
        const kind = String(body.kind ?? '') as ExtKind, name = typeof body.name === 'string' ? body.name : '';
        const log = (t: string) => { try { sharedAutonomy().log.add('answered', t, { from: 'owner' }); } catch { /* best effort */ } };
        switch (body.action) {
          case 'approve': {
            const r = approveExtension(kind, name, { addConnector: (c) => { const wb = sharedWorkbenchService().get(); return wb ? wb.mcp.add('user', c.name, c.transport === 'http' ? { transport: 'http', url: c.url } : { transport: 'stdio', command: c.command }) : { ok: false, reason: 'The workbench is not running.' }; } });
            if (r.ok) log(`accepted ${kind} ${name}`);
            this.sendJson(res, r, r.ok ? 200 : 400); return;
          }
          case 'on': case 'off': { const e = ext.set(kind, name, body.action); if (e) log(`turned ${body.action} ${kind} ${name}`); this.sendJson(res, e ? { item: e } : { error: 'Nothing by that name.' }, e ? 200 : 404); return; }
          case 'remove': { const ok = ext.remove(kind, name); if (ok) log(`removed ${kind} ${name}`); this.sendJson(res, { removed: ok }); return; }
          case 'use-skin': { try { ext.useSkin(name && name !== 'house' ? name : null); this.sendJson(res, { skin: ext.activeSkinName() }); } catch (e) { this.sendJson(res, { error: (e as Error).message }, 400); } return; }
          default: this.sendJson(res, { error: 'action must be approve, on, off, remove or use-skin.' }, 400); return;
        }
      } catch (err) { this.sendError(res, err); }
      return;
    }

    // /api/self-learn — what the AI learned itself (self-learn.ts) and the sandbox's runs (sandbox.ts).
    //   GET                                                     { sandbox, plugins, skills, net, learnables, runs }
    //   POST { action: "on" | "off" | "remove", kind: "plugin" | "skill", name }   (owner or admin)
    //        | { action: "freeze" | "unfreeze" | "reset", id }   a learnable (learnables.ts: dials, made tools ...)
    //        | { action: "feedback", good: true | false }         thumbs on the last task, for what it used
    if (pathname === '/api/self-learn') {
      try {
        if (method === 'GET') { this.sendJson(res, { ...learnedSummary(), learnables: learnablesSummary(), runs: sandboxRuns(30) }); return; }
        if (method !== 'POST') { this.sendJson(res, { error: 'Method not allowed.' }, 405); return; }
        if (!isOwnerOrAdmin()) { this.sendJson(res, { error: 'Only the owner or an admin can change what the AI learned.' }, 403); return; }
        const body = (await this.parseBody(req, 16 * 1024) ?? {}) as { action?: unknown; kind?: unknown; name?: unknown; good?: unknown };
        if (body.action === 'feedback') { const good = body.good === true; this.sendJson(res, { ...learnFeedback(good), learnables: learnablesFeedback(good), loop: await loopFeedback(good) }); return; }
        if (body.action === 'freeze' || body.action === 'unfreeze' || body.action === 'reset') {
          const id = typeof (body as { id?: unknown }).id === 'string' ? String((body as { id?: unknown }).id) : '';
          const ok = !!id && setLearnable(id, body.action);
          this.sendJson(res, { ok }, ok ? 200 : 404);
          return;
        }
        const kind = body.kind === 'plugin' || body.kind === 'skill' ? body.kind : null;
        const action = body.action === 'on' || body.action === 'off' || body.action === 'remove' ? body.action : null;
        if (!kind || !action || typeof body.name !== 'string') { this.sendJson(res, { error: 'Give action (on, off, remove or feedback), kind (plugin or skill) and name.' }, 400); return; }
        const ok = setLearned(kind, body.name, action);
        if (ok) { try { sharedAutonomy().log.add('answered', `${action === 'remove' ? 'removed' : `turned ${action}`} the learned ${kind} ${body.name}`, { from: 'owner' }); } catch { /* best effort */ } }
        this.sendJson(res, { ok }, ok ? 200 : 404);
      } catch (err) { this.sendError(res, err); }
      return;
    }

    // /api/passwords — the password keeper (passwords.ts). Owner only. No answer ever carries a password except
    // "copy", which the owner asks for to paste it themselves.
    //   GET                                          { exists, unlocked, logins: [{id, site, username, updated}] }
    //   POST { action: "unlock", passphrase } | { action: "lock" } | { action: "add", site, username, password? }
    //        | { action: "remove", id } | { action: "copy", site, username? } | { action: "generate", length? }
    if (pathname === '/api/passwords') {
      try {
        if (!isOwnerOrAdmin()) { this.sendJson(res, { error: 'Only the owner can open the password keeper.' }, 403); return; }
        const k = sharedKeeper();
        if (method === 'GET') {
          let logins: unknown[] = [];
          try { if (k.unlocked) logins = k.list(); } catch { /* locked */ }
          this.sendJson(res, { exists: k.exists(), unlocked: k.unlocked, logins });
          return;
        }
        if (method !== 'POST') { this.sendJson(res, { error: 'Method not allowed.' }, 405); return; }
        const body = (await this.parseBody(req, 16 * 1024) ?? {}) as Record<string, unknown>;
        try {
          switch (body.action) {
            case 'unlock': k.unlock(String(body.passphrase ?? '')); this.sendJson(res, { unlocked: true, logins: k.list() }); return;
            case 'lock': k.lock(); this.sendJson(res, { unlocked: false }); return;
            case 'add': { const password = typeof body.password === 'string' && body.password ? body.password : makePassword(Number(body.length) || 20); this.sendJson(res, { saved: k.add({ site: body.site, username: body.username, password, notes: body.notes }), generated: !body.password }); return; }
            case 'remove': this.sendJson(res, { removed: k.remove(String(body.id ?? '')) }); return;
            case 'copy': { const l = k.secretFor(String(body.site ?? ''), typeof body.username === 'string' ? body.username : undefined); this.sendJson(res, l ? { password: l.password } : { error: 'No login for that site.' }, l ? 200 : 404); return; }
            case 'generate': this.sendJson(res, { password: makePassword(Number(body.length) || 20, body.symbols !== false) }); return;
            default: this.sendJson(res, { error: 'action must be unlock, lock, add, remove, copy or generate.' }, 400); return;
          }
        } catch (e) { this.sendJson(res, { error: (e as Error).message }, (e as { status?: number }).status === 423 ? 423 : 400); }
      } catch (err) { this.sendError(res, err); }
      return;
    }

    // /api/self-improve — the harness improves itself on the frozen reliability suite (self-improve.ts). Owner only.
    //   GET                                          { running, last, config, versions }
    //   POST { action: "start", rounds? } | { action: "undo" }
    if (pathname === '/api/self-improve') {
      try {
        if (!isOwnerOrAdmin()) { this.sendJson(res, { error: 'Only the owner can run self-improvement.' }, 403); return; }
        if (method === 'GET') { const c = loadHarnessConfig(); this.sendJson(res, { running: !!this.improving, last: this.lastImprove, log: this.improveLog.slice(-40), config: c.approved, versions: c.versions.length }); return; }
        if (method !== 'POST') { this.sendJson(res, { error: 'Method not allowed.' }, 405); return; }
        const body = (await this.parseBody(req, 4 * 1024) ?? {}) as { action?: unknown; rounds?: unknown };
        if (body.action === 'undo') { this.sendJson(res, { config: undoHarnessConfig() }); return; }
        if (body.action !== 'start') { this.sendJson(res, { error: 'action must be start or undo.' }, 400); return; }
        if (this.improving) { this.sendJson(res, { error: 'Already running.' }, 409); return; }
        const model = openModelLoop();
        if (!model) { this.sendJson(res, { error: 'The open model is not ready yet.' }, 409); return; }
        this.improveLog = [];
        this.improving = improveHarness({ model, rounds: Math.min(20, Math.max(1, Number(body.rounds) || 8)), onLog: (l) => { this.improveLog.push(l); console.log(`[self-improve] ${l}`); } })
          .then((r) => { this.lastImprove = r; })
          .catch((e) => { this.improveLog.push(`failed: ${(e as Error).message}`); })
          .finally(() => { this.improving = null; });
        this.sendJson(res, { started: true });
      } catch (err) { this.sendError(res, err); }
      return;
    }

    // /api/dials/profiles — behaviour-dial profiles (work, chill ...) that switch by time or app (dial-profiles.ts).
    //   GET ?app=<program>                     { profiles, chosen, active, why }
    //   POST { profiles?, chosen? }            save; chosen "auto" or null = by the clock
    if (pathname === '/api/dials/profiles') {
      try {
        if (method === 'GET') {
          const f = loadProfiles();
          const act = activeProfile(f, new Date(), parsedUrl.searchParams.get('app'));
          this.sendJson(res, { ...f, active: act.profile, why: act.why });
          return;
        }
        if (method !== 'POST') { this.sendJson(res, { error: 'Method not allowed.' }, 405); return; }
        if (!isOwnerOrAdmin()) { this.sendJson(res, { error: 'Only the owner or an admin can change the profiles.' }, 403); return; }
        const body = (await this.parseBody(req, 16 * 1024) ?? {}) as { profiles?: unknown; chosen?: unknown };
        try {
          const f = saveProfiles(body);
          const act = activeProfile(f);
          this.sendJson(res, { ...f, active: act.profile, why: act.why });
        } catch (e) { this.sendJson(res, { error: (e as Error).message }, 400); }
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // POST /api/uploads?batch=<hex>&path=<relative path> — one attached file, or one file of a folder.
    // The body IS the file (raw bytes, streamed to disk, never held in memory) and lands in the current
    // user's data folder under uploads/<batch>/<path>. The page sends one request per file, then names the
    // batch in the chat turn. Needs the X-NC-Upload header, which a foreign page cannot send without a
    // preflight this server never grants.
    if (pathname === '/api/uploads' && method === 'POST') {
      try {
        if (!req.headers[UPLOAD_HEADER]) {
          this.sendJson(res, { error: 'Missing upload header.' }, 400);
          return;
        }
        const batch = parsedUrl.searchParams.get('batch') ?? '';
        if (!isBatchId(batch)) {
          this.sendJson(res, { error: 'Bad batch id.' }, 400);
          return;
        }
        const r = await storeUpload(req, dataDir(), batch, parsedUrl.searchParams.get('path') ?? '');
        this.sendJson(res, r.ok ? { ok: true, path: r.path, bytes: r.bytes } : { error: r.error }, r.status);
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // POST /api/chat/correct — the user rewrote something the AI said.
    //
    // The chat UI could copy a reply but not fix one, so a wrong answer
    // stayed wrong in the transcript, in memory, and in whatever the next
    // turn was grounded on. This is the pen button underneath an AI message.
    //
    // Behind the auth gate like everything else that writes: publishing is
    // open in this project, editing what the agent believes is not.
    if (pathname === '/api/chat/correct' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as
          { original?: string; corrected?: string; prompt?: string } | null;
        const original = typeof body?.original === 'string' ? body.original : '';
        const corrected = typeof body?.corrected === 'string' ? body.corrected : '';
        if (!corrected.trim()) {
          this.sendJson(res, { error: 'Missing corrected field' }, 400);
          return;
        }
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        const result = await system.recordCorrection({
          original,
          corrected,
          prompt: typeof body?.prompt === 'string' ? body.prompt : undefined,
        });
        this.sendJson(res, result);
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // POST /api/chat/bundle — one reply as a zip: response/, plugins/ and prompts/ (see interface/response-bundle.ts).
    // Takes what the page already has ({ message?, response, details? }); it runs nothing and asks the mesh nothing.
    if (pathname === '/api/chat/bundle' && method === 'POST') {
      try {
        const body = await this.parseBody(req, 2 * 1024 * 1024) as { message?: unknown; response?: unknown; details?: unknown; definitions?: unknown; edits?: unknown; prediction?: unknown; actualNext?: unknown } | null;
        if (!body || typeof body.response !== 'string' || !body.response) {
          this.sendJson(res, { error: 'Send { "response": "<what the agent said>" }.' }, 400);
          return;
        }
        const zip = buildResponseBundle({ message: body.message, response: body.response, details: body.details, definitions: body.definitions, edits: body.edits, prediction: body.prediction ?? (typeof body.actualNext === 'string' && body.actualNext.trim() ? null : await this.currentNextMessageGuess()), actualNext: body.actualNext });
        this.setSecurityHeaders(res);
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="neuroclaw-reply-${new Date().toISOString().slice(0, 10)}.zip"`,
          'Content-Length': zip.length,
        });
        res.end(zip);
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // POST /api/chat/orb — what the voice orb plays for one reply: its audio file if the reply zip has one, else its text
    // for the system voice, plus a visual file if there is one (see interface/voice-orb.ts). Same body as /api/chat/bundle.
    // Runs nothing and asks the mesh nothing; the 855-format folder is left out because the orb never reads it.
    if (pathname === '/api/chat/orb' && method === 'POST') {
      try {
        const body = await this.parseBody(req, 2 * 1024 * 1024) as { message?: unknown; response?: unknown; details?: unknown } | null;
        if (!body || typeof body.response !== 'string' || !body.response) {
          this.sendJson(res, { error: 'Send { "response": "<what the agent said>" }.' }, 400);
          return;
        }
        this.sendJson(res, orbMedia(bundleEntries({ message: body.message, response: body.response, details: body.details, formats: false })));
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // POST /api/chat/bundle/prediction — score the guess at the next message against the message that really came
    // (see interface/response-prediction.ts). { response, prediction, actual } -> { prediction } with its outcome.
    // One guess, one score: a prediction already scored keeps its first outcome.
    if (pathname === '/api/chat/bundle/prediction' && method === 'POST') {
      try {
        const body = await this.parseBody(req, 256 * 1024) as { response?: unknown; prediction?: unknown; actual?: unknown } | null;
        if (!body || typeof body.response !== 'string' || typeof body.actual !== 'string' || !body.actual.trim()) {
          this.sendJson(res, { error: 'Send { "response": "...", "prediction": ..., "actual": "<the next message>" }.' }, 400);
          return;
        }
        this.sendJson(res, { prediction: scorePrediction(resolvePrediction(body.prediction, body.response), body.actual) });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // POST /api/orb/zip — the same, for a response zip the person picked or dropped on the orb: { zip: "<base64>" }.
    // The zip is read by the hostile-input reader (models && skills/core/zip-archive.ts), with tighter limits than its default.
    if (pathname === '/api/orb/zip' && method === 'POST') {
      try {
        const body = await this.parseBody(req, 24 * 1024 * 1024) as { zip?: unknown } | null;
        if (!body || typeof body.zip !== 'string' || !body.zip) {
          this.sendJson(res, { error: 'Send { "zip": "<the zip file, base64>" }.' }, 400);
          return;
        }
        const entries = readZip(Buffer.from(body.zip, 'base64'), { maxEntries: 5000, maxEntryBytes: 16 * 1024 * 1024, maxTotalBytes: 64 * 1024 * 1024 });
        this.sendJson(res, orbMedia(entries));
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, err instanceof ZipError ? 400 : 500);
      }
      return;
    }

    // POST /api/chat/bundle/review — one round of review on a reply zip's edits (see interface/response-edits.ts).
    // { response, message?, definitions?, edits, decisions?, revisions?, withdraw? } -> { done, remaining, edits, open }.
    // A separate agent reads the zip and sends decisions; the author sends revisions for what was rejected; repeat
    // until done is true. An edit changes the zip only once it is approved.
    if (pathname === '/api/chat/bundle/review' && method === 'POST') {
      try {
        const body = await this.parseBody(req, 2 * 1024 * 1024) as { message?: unknown; response?: unknown; details?: unknown; definitions?: unknown; edits?: unknown; decisions?: unknown; revisions?: unknown; withdraw?: unknown } | null;
        if (!body || typeof body.response !== 'string' || !body.response) {
          this.sendJson(res, { error: 'Send { "response": "...", "edits": [...] } with "decisions", "revisions" or "withdraw".' }, 400);
          return;
        }
        const list = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, 200) : []);
        const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? v as Record<string, unknown> : {});
        const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
        try {
          this.sendJson(res, reviewStep(
            { message: body.message, response: body.response, details: body.details, definitions: body.definitions, edits: body.edits },
            {
              decisions: list(body.decisions).map(d => ({ id: str(obj(d).id) ?? '', approve: obj(d).approve === true, comment: str(obj(d).comment) })),
              revisions: list(body.revisions).map(r => ({ id: str(obj(r).id) ?? '', find: str(obj(r).find), replace: str(obj(r).replace), note: str(obj(r).note), comment: str(obj(r).comment) })),
              withdraw: list(body.withdraw).filter((x): x is string => typeof x === 'string'),
            },
          ));
        } catch (err) {
          this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // POST /api/chat/messages — powers the React app's /app/chat page.
    // Distinct from /api/chat above (the standalone HTML terminal UI's
    // endpoint, which calls runner.generate() directly): this one goes
    // through ChatBot.processMessage(), which also returns agent-suggested
    // follow-up prompts alongside the reply.
    if (pathname === '/api/chat/messages' && method === 'POST') {
      this.thinkingTurns++; // the top bar icon shows the thinking frames while this is above 0 (/api/thinking)
      try {
        const body = await this.parseBody(req) as { message?: string } | null;
        const message = body?.message;
        if (!message || typeof message !== 'string') {
          this.sendJson(res, { error: 'Missing message field' }, 400);
          return;
        }
        const { getBot } = await import('../src/server/bot-service.js');
        const { getNeuroclawSystem } = await import('../src/index.js');
        const bot = await getBot(await getNeuroclawSystem());
        // What the user told it about themselves and their goals, back in
        // memory after a restart before the first reply needs it.
        if (isOwnerOrAdmin()) await profileWithMemory().catch(() => undefined); // the owner's profile is the owner's
        const activity = activityStart(`Chat: ${clip(message, 80)}`, clip(message));
        let response: Awaited<ReturnType<typeof bot.processMessage>>;
        try {
          response = await runForPerson(() => bot.processMessage(message));
        } catch (err) {
          activityEnd(activity, false, err instanceof Error ? err.message : String(err));
          throw err;
        }
        activityEnd(activity, true, clip(response.message));
        this.sendJson(res, {
          message: response.message,
          confidence: response.confidence,
          reasoning: response.reasoning,
          suggestions: response.suggestions,
          metadata: response.metadata,
          // "download those files, not pull them as needed" -- each entry's
          // real bytes are fetched from GET /api/chat/attachments/:id below.
          attachments: response.attachments,
          timestamp: Date.now(),
        });
      } catch (err) {
        this.sendError(res, err);
      } finally {
        this.thinkingTurns = Math.max(0, this.thinkingTurns - 1);
      }
      return;
    }

    // GET /api/chat/attachments/:id — the actual bytes for a file a chat
    // reply pointed at (see models && skills/core/chat-attachments.ts and
    // plugins/file-system.ts's "send <path>" command). Public, like every
    // other GET on this server that only ever reveals what this device's
    // own agent chose to hand back in a reply it already gave -- not a
    // general file server, since an id is a one-time, short-lived,
    // unguessable random token naming exactly one file this agent already
    // decided to share, never an arbitrary path a caller supplies.
    const chatAttachmentMatch = pathname.match(/^\/api\/chat\/attachments\/([0-9a-fA-F-]+)$/);
    if (chatAttachmentMatch && method === 'GET') {
      const { resolveAttachment } = await import('../models && skills/core/chat-attachments.js');
      const attachment = resolveAttachment(chatAttachmentMatch[1]);
      if (!attachment) {
        this.sendJson(res, { error: 'This download link has expired or no longer exists.' }, 404);
        return;
      }
      try {
        const data = readFileSync(attachment.absPath);
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': data.length,
          'Content-Disposition': `attachment; filename="${attachment.filename.replace(/"/g, '')}"`,
        });
        res.end(data);
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // GET /api/chat-groups/agents — hive agents available to the default
    // chat group, for the /app/chat-groups page's roster panel.
    if (pathname === '/api/chat-groups/agents' && method === 'GET') {
      try {
        const { getBot } = await import('../src/server/bot-service.js');
        const { getNeuroclawSystem } = await import('../src/index.js');
        const bot = await getBot(await getNeuroclawSystem());
        const system = bot.getSystem();
        if (!system) {
          this.sendJson(res, { error: 'Hive mind unavailable in fallback mode' }, 503);
          return;
        }
        this.sendJson(res, { agents: system.hive.list().map(a => a.snapshot()) });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // POST /api/chat-groups/collaborate — runs NeuroclawSystem.collaborate(),
    // which has the hive's chat group discuss a task and vote on a decision.
    // Powers the /app/chat-groups page.
    if (pathname === '/api/chat-groups/collaborate' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as { task?: string } | null;
        const task = body?.task;
        if (!task || typeof task !== 'string') {
          this.sendJson(res, { error: 'Missing task field' }, 400);
          return;
        }
        const { getBot } = await import('../src/server/bot-service.js');
        const { getNeuroclawSystem } = await import('../src/index.js');
        const bot = await getBot(await getNeuroclawSystem());
        const system = bot.getSystem();
        if (!system) {
          this.sendJson(res, { error: 'Hive mind unavailable in fallback mode' }, 503);
          return;
        }
        const result = await system.collaborate(task);
        this.sendJson(res, {
          discussion: result.discussion,
          decision: result.decision,
          complete: result.complete,
          timestamp: Date.now(),
        });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // ── One chat (interface/chat-list.ts) ──────────────────────────────────
    // Every conversation is the same kind of chat. Pinned, hidden and locked are things a chat is; the groups are
    // made by the AI (chat-organizer.ts files, agent-organizer.ts names); incognito chats never come here at all.
    // The chat lock code rides in the X-Chat-Code header, per request, and is never kept by the server.
    //   GET  /api/chats[?hidden=1]                 { lockCodeSet, chats: ChatSummary[] }  (hidden=1 needs the code once one is set)
    //   GET  /api/chats/:id                        { chat }   (a locked one needs the code)
    //   PUT  /api/chats/:id   { messages }         { chat summary }  (makes the chat if new; re-seals a locked one)
    //   POST /api/chats/:id   { action: pin|unpin|hide|unhide|lock|unlock|delete }
    //   POST /api/chats-lock  { action: "set"|"check" }   choose the code once, or check it
    if (pathname === '/api/chats' || pathname.startsWith('/api/chats/') || pathname === '/api/chats-lock') {
      const code = (() => { const h = req.headers['x-chat-code']; return typeof h === 'string' ? h : null; })();
      const lockFail = (err: unknown): boolean => {
        if (err instanceof ChatLockError) { this.sendJson(res, { error: err.message, lock: true }, err.status); return true; }
        return false;
      };
      const summary = (t: { id: string; title: string; updatedAt: number; createdAt: number; pinned?: boolean; hidden?: boolean; locked?: boolean }) =>
        ({ id: t.id, title: t.title, updatedAt: t.updatedAt, createdAt: t.createdAt, pinned: t.pinned === true, hidden: t.hidden === true, locked: t.locked === true });
      try {
        const store = this.chatHistory;
        if (pathname === '/api/chats-lock' && method === 'POST') {
          const body = (await this.parseBody(req, 4096) ?? {}) as { action?: unknown };
          if (body.action === 'set') { store.setLockCode(code ?? ''); this.sendJson(res, { lockCodeSet: true }); return; }
          if (body.action === 'check') { store.checkLockCode(code); this.sendJson(res, { ok: true }); return; }
          this.sendJson(res, { error: 'action must be set or check.' }, 400);
          return;
        }
        if (pathname === '/api/chats' && method === 'GET') {
          const wantHidden = parsedUrl.searchParams.get('hidden') === '1';
          if (wantHidden && store.hasLockCode()) store.checkLockCode(code);
          this.sendJson(res, { lockCodeSet: store.hasLockCode(), chats: store.listChats({ includeHidden: wantHidden }) });
          // The AI names any group that has no topic name yet, after the answer has gone out.
          this.nameChatGroupsInBackground();
          return;
        }
        const m = /^\/api\/chats\/([A-Za-z0-9][A-Za-z0-9._-]{0,127})$/.exec(pathname);
        if (!m) { this.sendJson(res, { error: 'No such chat route.' }, 404); return; }
        const id = m[1];
        if (method === 'GET') {
          const chat = store.openChat(id, code);
          if (!chat) { this.sendJson(res, { error: 'No such chat.' }, 404); return; }
          this.sendJson(res, { chat: { ...summary(chat), messages: chat.messages } });
          return;
        }
        if (method === 'PUT') {
          const body = (await this.parseBody(req, 20 * 1024 * 1024) ?? {}) as { messages?: unknown };
          const saved = store.saveChat(id, body.messages, code);
          this.sendJson(res, { chat: summary(saved) });
          return;
        }
        if (method === 'POST') {
          const body = (await this.parseBody(req, 4096) ?? {}) as { action?: unknown };
          let t: ReturnType<ChatHistoryStore['loadThread']> = null;
          switch (body.action) {
            case 'pin': case 'unpin': t = store.setPinned(id, body.action === 'pin'); break;
            case 'hide': case 'unhide': t = store.setHidden(id, body.action === 'hide', code); break;
            case 'lock': t = store.lockChat(id, code ?? ''); break;
            case 'unlock': t = store.unlockChat(id, code ?? ''); break;
            case 'delete': {
              const existing = store.loadThread(id);
              if (existing?.locked) store.checkLockCode(code);
              this.sendJson(res, { deleted: store.deleteThread(id) });
              return;
            }
            default: this.sendJson(res, { error: 'action must be pin, unpin, hide, unhide, lock, unlock or delete.' }, 400); return;
          }
          if (!t) { this.sendJson(res, { error: 'No such chat.' }, 404); return; }
          this.sendJson(res, { chat: summary(t) });
          return;
        }
        this.sendJson(res, { error: 'Method not allowed.' }, 405);
      } catch (err) {
        if (!lockFail(err)) this.sendError(res, err);
      }
      return;
    }

    // GET /api/chat-history/search?q=...&exclude=<threadId>&source=chat|chat-group
    // Token-overlap match against every persisted thread's messages, for the
    // "this looks like your earlier chat about X — continue there?" prompt.
    // Never called for an incognito conversation (the frontend simply skips
    // both this and /save entirely in that mode).
    if (pathname === '/api/chat-history/search' && method === 'GET') {
      const q = parsedUrl.searchParams.get('q') ?? '';
      const exclude = parsedUrl.searchParams.get('exclude') ?? undefined;
      const sourceParam = parsedUrl.searchParams.get('source');
      const source: ChatSource | undefined = sourceParam === 'chat' || sourceParam === 'chat-group' ? sourceParam : undefined;
      const matches = this.chatHistory.search(q, { excludeId: exclude, source, limit: 3 });
      this.sendJson(res, {
        matches: matches.map(m => ({
          threadId: m.thread.id,
          title: m.thread.title,
          source: m.thread.source,
          score: m.score,
          snippet: m.snippet,
          updatedAt: m.thread.updatedAt,
        })),
      });
      return;
    }

    // GET /api/chat-history/export — every chat of the person asking, as one zip,
    // to keep before resetting a machine. POST /api/chat-history/import brings a
    // zip back ({ zip: <base64> }); chats already here are never overwritten.
    if (pathname === '/api/chat-history/export' && method === 'GET') {
      try {
        const zip = exportChats(this.chatHistory);
        this.setSecurityHeaders(res);
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="neuroclaw-chats-${new Date().toISOString().slice(0, 10)}.zip"`,
          'Content-Length': zip.length,
        });
        res.end(zip);
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }
    if (pathname === '/api/chat-history/import' && method === 'POST') {
      try {
        const body = await this.parseBody(req, 40 * 1024 * 1024) as { zip?: unknown } | null;
        if (!body || typeof body.zip !== 'string' || !/^[A-Za-z0-9+/=\s]+$/.test(body.zip)) {
          this.sendJson(res, { error: 'Send { "zip": "<the file, base64>" }.' }, 400);
          return;
        }
        this.sendJson(res, importChats(this.chatHistory, Buffer.from(body.zip, 'base64')));
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, err instanceof ZipError ? 400 : 500);
      }
      return;
    }

    // GET /api/chat-history/threads — every thread, lightweight summaries
    // only (id/title/source/updatedAt/pinned), for a history sidebar/page.
    // ?pinned=true narrows to just the pinned ones, for the "Pinned Chats"
    // nav entry -- same endpoint, not a separate one, so pinned state never
    // has two different sources of truth to drift apart.
    if (pathname === '/api/chat-history/threads' && method === 'GET') {
      const sourceParam = parsedUrl.searchParams.get('source');
      const source: ChatSource | undefined = sourceParam === 'chat' || sourceParam === 'chat-group' ? sourceParam : undefined;
      const pinnedOnly = parsedUrl.searchParams.get('pinned') === 'true';
      const threads = this.chatHistory.listThreads()
        .filter(t => !source || t.source === source)
        .filter(t => !pinnedOnly || t.pinned === true)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map(t => ({ id: t.id, title: t.title, source: t.source, updatedAt: t.updatedAt, createdAt: t.createdAt, pinned: t.pinned === true }));
      this.sendJson(res, { threads });
      return;
    }

    // POST /api/chat-history/threads/:id/pin — { pinned: boolean }. Toggling
    // is idempotent and always returns the thread's current pinned state, so
    // a client can fire this from a button without tracking prior state itself.
    const pinMatch = pathname.match(/^\/api\/chat-history\/threads\/([^/]+)\/pin$/);
    if (pinMatch && method === 'POST') {
      const body = await this.parseBody(req) as { pinned?: boolean } | null;
      if (typeof body?.pinned !== 'boolean') {
        this.sendJson(res, { error: 'Expected { pinned: boolean }' }, 400);
        return;
      }
      const thread = this.chatHistory.setPinned(decodeURIComponent(pinMatch[1]), body.pinned);
      if (!thread) {
        this.sendJson(res, { error: 'Thread not found' }, 404);
        return;
      }
      this.sendJson(res, { id: thread.id, pinned: thread.pinned === true });
      return;
    }

    // GET /api/chat-history/groups — every auto-organized chat group with its
    // member threads resolved to summaries. Groups are filed automatically
    // by ChatOrganizer on every /api/chat-history/save; there is no manual
    // "create group" step anywhere in this API on purpose.
    if (pathname === '/api/chat-history/groups' && method === 'GET') {
      this.sendJson(res, { groups: this.chatHistory.listGroupsWithThreads() });
      this.nameChatGroupsInBackground();
      this.organizeFoldersInBackground();
      return;
    }

    // GET /api/chat-history/threads/:id — full message history for "continue there".
    const threadMatch = pathname.match(/^\/api\/chat-history\/threads\/([^/]+)$/);
    if (threadMatch && method === 'GET') {
      try {
        const thread = this.chatHistory.loadThread(decodeURIComponent(threadMatch[1]));
        if (!thread) {
          this.sendJson(res, { error: 'Thread not found' }, 404);
          return;
        }
        // Continuing an old conversation: the mesh gets its context as a short
        // replay through the Zip Loop (context compression), in the background,
        // so the page never waits on it.
        void import('../src/index.js')
          .then(m => m.getNeuroclawSystem())
          .then(system => system.continueThread(thread.id, thread.messages))
          .catch(() => undefined);
        this.sendJson(res, { thread });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.sendJson(res, { error: msg }, 400);
      }
      return;
    }

    // POST /api/chat-history/save — append one message to a thread, creating
    // it if threadId is omitted/unknown. Called after every exchange in
    // non-incognito AI Chat / Chat Groups sessions.
    if (pathname === '/api/chat-history/save' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as
          { threadId?: string; source?: string; role?: string; content?: string } | null;
        if (body?.source !== 'chat' && body?.source !== 'chat-group') {
          this.sendJson(res, { error: 'source must be "chat" or "chat-group"' }, 400);
          return;
        }
        if (body.role !== 'user' && body.role !== 'assistant') {
          this.sendJson(res, { error: 'role must be "user" or "assistant"' }, 400);
          return;
        }
        if (typeof body.content !== 'string' || !body.content) {
          this.sendJson(res, { error: 'Missing content field' }, 400);
          return;
        }
        const thread = this.chatHistory.appendMessage(
          { role: body.role, content: body.content, timestamp: Date.now() },
          body.source,
          body.threadId
        );
        // The assistant's message ends an exchange, which is the moment the
        // turn has stopped: freeze the mesh's activity for this conversation
        // (short-term context). Behind the doorway lock and in the background,
        // so saving a message never waits on the mesh.
        if (body.role === 'assistant') {
          void import('../src/index.js')
            .then(m => m.getNeuroclawSystem())
            .then(system => system.freezeThread(thread.id))
            .catch(() => undefined);
        }
        this.sendJson(res, { threadId: thread.id });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.sendJson(res, { error: msg }, 400);
      }
      return;
    }

    if (pathname === '/api/thorns' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as { message?: string } | null;
        const message = body?.message ?? '';
        const thornsOut = await this.runner.getLLM().thinkAbout(message);
        this.sendJson(res, {
          response: thornsOut.response,
          intent: thornsOut.intent,
          crossCheck: thornsOut.crossCheck,
          simulation: thornsOut.simulation,
          noveltyScore: thornsOut.noveltyScore,
          timestamp: Date.now(),
        });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // POST /api/neuri — run NeuriLang code
    if (pathname === '/api/neuri' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as { code?: string } | null;
        const code = body?.code ?? '';
        const { NeuroLangInterpreter } = await import('../models && skills/core/neuro-lang.js');
        const interp = new NeuroLangInterpreter();
        const parsed = await interp.parse(code);
        if (parsed.errors.length > 0) {
          this.sendJson(res, { errors: parsed.errors }, 400);
          return;
        }
        const neurons = await interp.evaluate(parsed);
        // Sections 21/22: surface the interpreter's own Code-to-Net self-test
        // and NetSearchEngine results -- previously this endpoint echoed back
        // only the raw parsed flags/code, never actually running either
        // built, unit-tested mechanism.
        //
        // evaluate() connects every neuron to every other by default, so
        // this response body is itself O(n^2) in the number of declared
        // neurons -- materializing each neuron's full connection list is a
        // second synchronous cost on top of evaluate()'s own loop (measured:
        // for 3000 plain neuron declarations, building this array alone took
        // longer than evaluate() itself). Chunked with the same periodic
        // yield so it doesn't reintroduce the freeze evaluate()'s own fix
        // just closed.
        const result: unknown[] = [];
        let entriesSinceYield = 0;
        for (const [name, n] of neurons) {
          const codeNet = interp.getCodeNet(name);
          const codeNetTest = codeNet ? interp.testCodeNet(name) : undefined;
          const netSearchHits = n.isNetSearch && n.netLocation ? interp.netSearch(n.netLocation) : undefined;
          result.push({
            name,
            value: n.value,
            definition: n.definition,
            isNetSearch: n.isNetSearch,
            netLocation: n.netLocation,
            isCodeNet: n.isCodeNet,
            code: n.code,
            connections: Array.from(n.connections.entries()),
            codeNet: codeNet ? { mode: codeNet.mode, arity: codeNet.arity, test: codeNetTest } : undefined,
            netSearchHits,
          });
          entriesSinceYield += n.connections.size;
          if (entriesSinceYield >= 200_000) {
            entriesSinceYield = 0;
            await new Promise<void>(resolve => setImmediate(resolve));
          }
        }
        this.sendJson(res, { neurons: result, printOutputs: parsed.printOutputs });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // GET /api/neurons?q=query — search neurons
    if (pathname === '/api/neurons' && method === 'GET') {
      const q = new URL(req.url ?? '/', 'http://localhost').searchParams.get('q') ?? '';
      const results = this.runner.getLLM().searchNeurons(q);
      this.sendJson(res, { results: results.slice(0, 50), total: results.length });
      return;
    }

    // GET /api/netsearch-generate?q=query — Section 22 Net Search: unlike
    // /api/neurons' plain substring search, this semantically scores every
    // neuron against the query and generates a new neuron wired to the best
    // matches with similarity-weighted edges. LLM.netSearchGenerate() was
    // fully built (extension-builder/builder.js) but had no live caller.
    // Net search now lives in the extension builder: /api/builder/netsearch-generate
    // is its home; /api/netsearch-generate stays as an alias so nothing breaks.
    if ((pathname === '/api/builder/netsearch-generate' || pathname === '/api/netsearch-generate') && method === 'GET') {
      const q = new URL(req.url ?? '/', 'http://localhost').searchParams.get('q') ?? '';
      const result = this.runner.getLLM().netSearchGenerate(q);
      this.sendJson(res, { result });
      return;
    }

    // POST /api/train — train LLM on text
    if (pathname === '/api/train' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as { text?: string } | null;
        if (body?.text !== undefined && typeof body.text !== 'string') {
          this.sendJson(res, { error: 'text must be a string' }, 400);
          return;
        }
        const text = body?.text ?? '';
        // learnText() (not trainOnText()): trainOnText() rebuilds the model
        // from only this one string, erasing every fact taught by an
        // earlier POST here. See NeuroclawTrainer.learnText() and
        // src/index.ts's learn().
        await this.runner.getLLM().learnText(text);
        const stats = this.runner.getLLM().getStats();
        this.sendJson(res, { ok: true, samplesProcessed: stats.samplesProcessed });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // GET /api/plugins — list all plugins and their status
    // GET /api/terminals -- every background terminal and what it has said.
    //
    // The architecture's cross-terminal awareness: one terminal running a
    // server, another running tests, and the agent able to see what happened
    // in either from wherever it currently is. Both halves were missing.
    // runBg() spawned with stdio: "ignore", so the operating system threw the
    // output away before anything could read it, and nothing outside the
    // tests ever called runBg at all -- so a background terminal was neither
    // observable nor reachable.
    //
    // Read-only on purpose. Starting and killing processes over HTTP is a
    // different decision with a different blast radius; this endpoint only
    // lets you see what is already running.
    if (pathname === '/api/terminals' && method === 'GET') {
      try {
        const registry = this.runner.getPluginRegistry();
        // getPluginInstance, not getPlugin -- the latter returns the
        // definition (name, version, capabilities), which has no terminals on
        // it and would have made this endpoint quietly report none.
        const terminal = registry.getPluginInstance('terminal') as unknown as
          { terminals?: () => unknown[] } | undefined;
        if (!terminal?.terminals) {
          this.sendJson(res, { terminals: [], note: 'the terminal plug-in is not loaded' });
          return;
        }
        const terminals = terminal.terminals();
        this.sendJson(res, {
          terminals,
          running: terminals.filter(t => (t as { running?: boolean }).running).length,
          failed: terminals.filter(t => {
            const code = (t as { exitCode?: number | null }).exitCode;
            return code !== null && code !== undefined && code !== 0;
          }).length,
        });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // /api/loop-plugins — the AI runner as a series of plugins (plugin_manager/loop.ts, interface/runner-plugins.ts).
    //   GET                       { runner: [...], brain: [...], lastTrace, lastBrainTrace }: every step, in order, on or off
    //   POST { id, on }           switch one step on or off (owner or admin); saved to config/loop-plugins.json
    if (pathname === '/api/loop-plugins') {
      const runnerChain = this.runner.plugins;
      const brainChain = this.runner.getLLM().brainPlugins;
      const view = () => ({
        runner: runnerChain.describe(),
        brain: brainChain.describe(),
        lastTrace: this.runner.lastTrace,
        lastBrainTrace: this.runner.getLLM().lastBrainTrace ?? [],
      });
      try {
        if (method === 'GET') { this.sendJson(res, view()); return; }
        if (method === 'POST') {
          if (!isOwnerOrAdmin()) { this.sendJson(res, { error: 'Only the owner or an admin can switch the runner\'s plugins.' }, 403); return; }
          const body = await this.parseBody(req, 16 * 1024) as { id?: unknown; on?: unknown } | null;
          const id = typeof body?.id === 'string' ? body.id : '';
          if (typeof body?.on !== 'boolean') { this.sendJson(res, { error: 'Send { id, on: true|false }.' }, 400); return; }
          const chain = id.startsWith('brain.') ? brainChain : runnerChain;
          if (!chain.setEnabled(id, body.on)) {
            this.sendJson(res, { error: chain.describe().some(p => p.id === id) ? `"${id}" writes the reply and cannot be turned off.` : `No runner plugin called "${id}".` }, 400);
            return;
          }
          const saveError = saveLoopOff([...runnerChain.offIds(), ...brainChain.offIds()]);
          this.sendJson(res, { ...view(), saved: saveError === null, ...(saveError ? { saveError } : {}) });
          return;
        }
        this.sendJson(res, { error: 'GET or POST' }, 405);
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    if (pathname === '/api/plugins' && method === 'GET') {
      const registry = this.runner.getPluginRegistry();
      const plugins = registry.listPlugins();
      const active = new Set(registry.listActivePlugins().map(p => p.id));
      this.sendJson(res, {
        plugins: plugins.map(p => ({ ...p, active: active.has(p.id) })),
        total: plugins.length,
        activeCount: active.size,
        skillCount: registry.getSkillCount(),
      });
      return;
    }

    // GET /api/wiki — every real page under wiki/*.md (the same content
    // GitHub's wiki tab renders), lightweight summaries only (name/title/
    // description) so /app/store can list them without fetching every full
    // file. Reads the actual repo directory on every call rather than
    // caching, matching this project's "wiki is a living doc, not a build
    // artifact" convention (see docs/SHARED_WIKI_SYSTEM.md) — a page
    // edited on disk (by a human, or by WikiPlugin.publish() below) shows
    // up on next load.
    if (pathname === '/api/wiki' && method === 'GET') {
      const local = listWikiPages();
      // Bot-published pages reach the store branch (publishWikiPageAndSync)
      // regardless of which device published them, but only ever reach THIS
      // device's disk if it republishes them itself -- so a page from
      // another device stayed invisible here even though it plainly existed.
      // Merged in read straight from the store branch, never written under
      // wiki/ -- see wiki-remote.ts's own doc comment for why not.
      // Best-effort: no repo/remote/store-branch just means nothing to add.
      let remoteOnly: Awaited<ReturnType<typeof listRemoteOnlyBotPages>> = [];
      try {
        remoteOnly = await listRemoteOnlyBotPages(new Set(local.map(p => p.name)));
      } catch { /* the local list is still a complete, honest answer on its own */ }
      const pages = [
        ...local.map(p => ({ ...p, location: 'device' as const })),
        ...remoteOnly.map(p => ({ ...p, location: 'store-branch' as const })),
      ];
      this.sendJson(res, { pages, total: pages.length });
      return;
    }

    // POST /api/wiki — create or overwrite a page. This is the human-facing
    // half of docs/SKILL_ACQUISITION_LOOP.md's "push the wiki page" step;
    // the AI-facing half is plugins/wiki.ts's WikiPlugin.publish(), which
    // calls the exact same wiki-store.ts helper so a page looks identical
    // regardless of who published it.
    if (pathname === '/api/wiki' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as { name?: string; title?: string; content?: string } | null;
        if (typeof body?.name !== 'string' || typeof body?.title !== 'string' || typeof body?.content !== 'string') {
          this.sendJson(res, { error: 'Expected { name, title, content } (all strings)' }, 400);
          return;
        }
        // Reaching here bypassed the blanket remoteAccessLock gate above
        // (isWikiPublicCreateRoute) precisely so a brand-new page can be
        // contributed without a password -- but overwriting a page that
        // already exists (bot- or curated-named) is an edit/replace, not a
        // contribution, and must still require it. A caller who *is*
        // authorized (has the password, or is on localhost where none is
        // required) can overwrite as before; this only blocks an
        // unauthenticated, non-local caller from replacing existing content.
        if (readWikiPage(body.name) && !(await this.isAuthorizedBasic(req, this.remoteAccessLock))) {
          this.requireAuth(req, res);
          return;
        }
        // ...AndSync: writing the file is only half a publish -- it has to
        // reach every other clone to mean anything.
        const { page, sync } = await publishWikiPageAndSync(body.name, body.title, body.content);
        this.sendJson(res, { ...page, sync }, 201);
      } catch (err) {
        const status = err instanceof WikiNameError ? 400 : 500;
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
      }
      return;
    }

    // (This comes BEFORE the page read below on purpose: names can be nested, so the page
    // pattern also matches "<name>/backups", and with the page read first this route was
    // unreachable -- the request was answered as "No wiki page named <name>/backups".)
    // GET /api/wiki/:name/backups — every snapshot backupBeforeChange() has
    // taken of this bot-published page (before each overwrite/edit/delete),
    // oldest first, so a caller can see what's recoverable before choosing
    // one to restore.
    const backupsMatch = pathname.match(/^\/api\/wiki\/([A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)\/backups$/);
    if (backupsMatch && method === 'GET') {
      try {
        const backups = listWikiBackups(backupsMatch[1]);
        this.sendJson(res, { backups, total: backups.length });
      } catch (err) {
        const status = err instanceof WikiNameError ? 400 : 500;
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
      }
      return;
    }

    // GET /api/wiki/:name — one page's raw markdown. `name` can be nested
    // paths like "getting-started/installation" (letters/digits/-/_/\/ only),
    // which rules out both `..` traversal and an absolute-path override.
    const wikiMatch = pathname.match(/^\/api\/wiki\/([A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)$/);
    if (wikiMatch && method === 'GET') {
      const local = readWikiPage(wikiMatch[1]);
      if (local) {
        this.sendJson(res, { ...local, location: 'device' });
        return;
      }
      // Not on this device -- try the store branch before giving up. Same
      // reasoning as the list route just above: a page published elsewhere
      // is still real and still readable, without landing on this disk.
      let remote: Awaited<ReturnType<typeof readRemoteBotPage>> = null;
      try {
        remote = await readRemoteBotPage(wikiMatch[1]);
      } catch { /* falls through to the 404 below, same as a real miss */ }
      if (remote) {
        this.sendJson(res, { ...remote, location: 'store-branch' });
        return;
      }
      this.sendJson(res, { error: `No wiki page named "${wikiMatch[1]}"` }, 404);
      return;
    }

    // DELETE /api/wiki/:name — remove a bot-published page. Same name rule
    // and route shape as the GET above; deleteWikiPage() itself refuses a
    // curated wiki/ name, so this can never touch the reviewed pages.
    // Backed up first (wiki-store.ts's backupBeforeChange()), so this is no
    // longer unrecoverable the way it was before.
    if (wikiMatch && method === 'DELETE') {
      try {
        await deleteWikiPageAndSync(wikiMatch[1]);
        this.sendJson(res, { name: wikiMatch[1], deleted: true });
      } catch (err) {
        const status = err instanceof WikiNameError ? 400 : 500;
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
      }
      return;
    }

    // POST /api/wiki/:name/restore — bring back a page's content from one
    // of its own backups (body: { timestamp }). A write, not a read, so
    // (unlike the routes above) this still goes through the normal
    // remoteAccessLock gate.
    const restoreMatch = pathname.match(/^\/api\/wiki\/([A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)\/restore$/);
    if (restoreMatch && method === 'POST') {
      try {
        const body = await this.parseBody(req) as { timestamp?: string } | null;
        if (typeof body?.timestamp !== 'string') {
          this.sendJson(res, { error: 'Expected { timestamp }' }, 400);
          return;
        }
        const page = restoreWikiBackup(restoreMatch[1], body.timestamp);
        this.sendJson(res, page);
      } catch (err) {
        const status = err instanceof WikiNameError ? 400 : 500;
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
      }
      return;
    }

    // GET /api/shared-chat/rooms — every chat room (General first, then
    // most-recently-active), for the Chat tab's room picker.
    if (pathname === '/api/shared-chat/rooms' && method === 'GET') {
      this.sendJson(res, { rooms: getSharedChatStore().listRooms() });
      return;
    }

    // POST /api/shared-chat/rooms — find-or-create a room by name. Body:
    // { name: string }. Idempotent (same name -> same room, matched
    // case-insensitively) so a Bot Wiki page's "Discuss in Chat" button
    // can call this every time it's clicked without spawning a fresh room
    // per click -- see shared-chat-store.ts's ensureRoom().
    if (pathname === '/api/shared-chat/rooms' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as { name?: string } | null;
        if (typeof body?.name !== 'string') {
          this.sendJson(res, { error: 'Expected a "name" string field' }, 400);
          return;
        }
        const room = getSharedChatStore().ensureRoom(body.name);
        this.sendJson(res, room, 201);
      } catch (err) {
        const status = err instanceof SharedChatError ? 400 : 500;
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
      }
      return;
    }

    // GET /api/shared-chat/rooms/:roomId/messages?since=<id> — one room's
    // messages, oldest first. Unlike /api/chat and /api/chat/messages
    // (both always exactly one human talking to the bot) this is one
    // shared log every visitor to that room reads and posts into -- see
    // shared-chat-store.ts's doc comment. `since` (a message id the
    // client already has) returns only what's newer, which is what the
    // Chat tab's poll loop sends on every request after the first so it
    // isn't re-fetching the whole room.
    const sharedChatRoomMessagesMatch = pathname.match(/^\/api\/shared-chat\/rooms\/([a-z0-9-]+)\/messages$/);
    if (sharedChatRoomMessagesMatch && method === 'GET') {
      const roomId = sharedChatRoomMessagesMatch[1];
      try {
        const since = parsedUrl.searchParams.get('since') ?? undefined;
        this.sendJson(res, { messages: getSharedChatStore().list(roomId, since) });
      } catch (err) {
        const status = err instanceof SharedChatError ? 404 : 500;
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
      }
      return;
    }

    // POST /api/shared-chat/rooms/:roomId/messages — post a message as a
    // human participant. Body: { author: string, text: string }. The bot
    // never appears here; it only ever posts via .../ask below (summoned)
    // or when something it did elsewhere chooses to announce itself in
    // the room, so it's always one voice among the room's participants,
    // never the implicit other half of every message.
    if (sharedChatRoomMessagesMatch && method === 'POST') {
      const roomId = sharedChatRoomMessagesMatch[1];
      try {
        const body = await this.parseBody(req) as { author?: string; text?: string } | null;
        if (typeof body?.author !== 'string' || typeof body?.text !== 'string') {
          this.sendJson(res, { error: 'Expected { author, text } (both strings)' }, 400);
          return;
        }
        const message = getSharedChatStore().post(roomId, body.author, body.text, false);
        this.sendJson(res, message, 201);
      } catch (err) {
        const status = err instanceof SharedChatError ? 400 : 500;
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
      }
      return;
    }

    // POST /api/shared-chat/rooms/:roomId/ask — summon the bot into the
    // room. Posts the asker's own message first (so everyone else in the
    // room sees the question, not just the answer), then generates and
    // posts the bot's reply under isBot: true. This is the only path that
    // makes the bot speak here -- there's no per-message auto-reply,
    // matching "the bot can talk and publish stuff to the chat but it
    // won't be you exclusively with the bot."
    const sharedChatRoomAskMatch = pathname.match(/^\/api\/shared-chat\/rooms\/([a-z0-9-]+)\/ask$/);
    if (sharedChatRoomAskMatch && method === 'POST') {
      const roomId = sharedChatRoomAskMatch[1];
      try {
        const body = await this.parseBody(req) as { author?: string; text?: string } | null;
        if (typeof body?.author !== 'string' || typeof body?.text !== 'string') {
          this.sendJson(res, { error: 'Expected { author, text } (both strings)' }, 400);
          return;
        }
        const store = getSharedChatStore();
        const asked = store.post(roomId, body.author, body.text, false);
        const { getBot } = await import('../src/server/bot-service.js');
        const { getNeuroclawSystem } = await import('../src/index.js');
        const bot = await getBot(await getNeuroclawSystem());
        const reply = await bot.processMessage(body.text);
        const answered = store.post(roomId, 'Bot', reply.message, true);
        this.sendJson(res, { asked, answered }, 201);
      } catch (err) {
        const status = err instanceof SharedChatError ? 400 : 500;
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
      }
      return;
    }

    // GET /api/skill-uploads — every skill package under
    // extension-builder/extensions/*/, with which of the five slots
    // (plugin/sourceSkill/binarySkill/algorithm/rsiTest) each one has
    // filled in so the /app/skill-uploads UI can show completeness at a
    // glance without fetching every file.
    if (pathname === '/api/skill-uploads' && method === 'GET') {
      this.sendJson(res, { packages: listSkillUploads() });
      return;
    }

    // POST /api/skill-uploads — create a package or add/replace slots on an
    // existing one. Body: { name: string, plugin?/sourceSkill?/binarySkill?/
    // algorithm?/rsiTest?: { filename: string, content: string } }. Only
    // the slots present in the body are written; the rest of an existing
    // package's slots are left exactly as they were.
    if (pathname === '/api/skill-uploads' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as Record<string, unknown> | null;
        if (typeof body?.name !== 'string') {
          this.sendJson(res, { error: 'Expected a "name" string field' }, 400);
          return;
        }
        const files: Partial<Record<SkillUploadSlot, SkillUploadFile>> = {};
        for (const slot of SKILL_UPLOAD_SLOTS) {
          const raw = body[slot];
          if (raw === undefined || raw === null) continue;
          if (
            typeof raw !== 'object' ||
            typeof (raw as Record<string, unknown>).filename !== 'string' ||
            typeof (raw as Record<string, unknown>).content !== 'string'
          ) {
            this.sendJson(res, { error: `"${slot}" must be { filename: string, content: string }` }, 400);
            return;
          }
          files[slot] = raw as SkillUploadFile;
        }
        const { pkg, sync } = await saveSkillUploadAndSync(body.name, files);
        this.sendJson(res, { ...pkg, sync }, 201);
      } catch (err) {
        const status = err instanceof SkillUploadError ? 400 : 500;
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
      }
      return;
    }

    // GET /api/skill-uploads/:name — one package's manifest (which slots it has, not their content).
    const skillUploadMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)$/);
    if (skillUploadMatch && method === 'GET') {
      const pkg = readSkillUpload(skillUploadMatch[1]);
      if (!pkg) {
        this.sendJson(res, { error: `No skill package named "${skillUploadMatch[1]}"` }, 404);
        return;
      }
      this.sendJson(res, pkg);
      return;
    }

    // DELETE /api/skill-uploads/:name — remove the whole package (all slots + manifest together).
    if (skillUploadMatch && method === 'DELETE') {
      try {
        await deleteSkillUploadAndSync(skillUploadMatch[1]);
        this.sendJson(res, { name: skillUploadMatch[1], deleted: true });
      } catch (err) {
        const status = err instanceof SkillUploadError ? 400 : 500;
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
      }
      return;
    }

    // GET /api/skill-uploads/:name/:slot — one slot's raw file content, for
    // the UI's "view" affordance on an already-uploaded file.
    const skillUploadFileMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/([A-Za-z]+)$/);
    if (skillUploadFileMatch && method === 'GET') {
      const [, name, slotParam] = skillUploadFileMatch;
      if (!(SKILL_UPLOAD_SLOTS as readonly string[]).includes(slotParam)) {
        this.sendJson(res, { error: `"${slotParam}" is not a valid slot` }, 400);
        return;
      }
      const file = readSkillUploadFile(name, slotParam as SkillUploadSlot);
      if (!file) {
        this.sendJson(res, { error: `No "${slotParam}" file uploaded for "${name}"` }, 404);
        return;
      }
      this.sendJson(res, file);
      return;
    }

    // POST /api/skill-uploads/:name/files — the open-ended "extra files"
    // slot: anything that doesn't fit the five named ones. Body:
    // { files: [{ filename, content }, ...] }. Unlike the named slots,
    // these accumulate -- re-uploading an existing filename replaces just
    // that one file, everything else in the package is untouched.
    const skillUploadExtraFilesMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/files$/);
    if (skillUploadExtraFilesMatch && method === 'POST') {
      try {
        const body = await this.parseBody(req, Number.POSITIVE_INFINITY) as { files?: unknown } | null;
        if (!Array.isArray(body?.files) || body.files.length === 0) {
          this.sendJson(res, { error: 'Expected a non-empty "files" array of { filename, content }' }, 400);
          return;
        }
        const files: SkillUploadFile[] = [];
        for (const raw of body.files) {
          if (typeof raw !== 'object' || raw === null || typeof (raw as Record<string, unknown>).filename !== 'string' || typeof (raw as Record<string, unknown>).content !== 'string') {
            this.sendJson(res, { error: 'Every file needs { filename: string, content: string }' }, 400);
            return;
          }
          files.push(raw as SkillUploadFile);
        }
        const { pkg, sync } = await saveSkillUploadExtraFilesAndSync(skillUploadExtraFilesMatch[1], files);
        this.sendJson(res, { ...pkg, sync }, 201);
      } catch (err) {
        const status = err instanceof SkillUploadError ? 400 : 500;
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
      }
      return;
    }

    // GET /api/skill-uploads/:name/files/:filename — one extra file's raw content.
    // DELETE /api/skill-uploads/:name/files/:filename — remove just that one extra file.
    const skillUploadExtraFileMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/files\/([A-Za-z0-9_.-]+)$/);
    if (skillUploadExtraFileMatch && method === 'GET') {
      const [, name, filename] = skillUploadExtraFileMatch;
      // A package may have been published from another device. Pull the
      // package from the shared store branch before reading the requested
      // file, so large extra files are available remotely without requiring
      // every device to download every payload at boot.
      const requestedFilename = decodeURIComponent(filename);
      if (!readSkillUploadExtraFile(name, requestedFilename)) {
        await pullSkillUploadPackage(name).catch(() => {});
      }
      const file = readSkillUploadExtraFile(name, requestedFilename);
      if (!file) {
        this.sendJson(res, { error: `No extra file named "${filename}" in "${name}"` }, 404);
        return;
      }
      this.sendJson(res, file);
      return;
    }
    if (skillUploadExtraFileMatch && method === 'DELETE') {
      const [, name, filename] = skillUploadExtraFileMatch;
      try {
        await deleteSkillUploadExtraFileAndSync(name, decodeURIComponent(filename));
        this.sendJson(res, { name, filename, deleted: true });
      } catch (err) {
        const status = err instanceof SkillUploadError ? 400 : 500;
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
      }
      return;
    }

    // POST /api/skill-uploads/:name/install-skill — the real "Install"
    // action for a package's skill files: parses its binarySkill (falling
    // back to sourceSkill if no binary was uploaded) as a { neurons: [...] }
    // project and wires it into this process's live NeuroclawSystem memory
    // through the exact same installSkillProject() path
    // POST /api/extension/register already uses -- not a second,
    // easy-to-drift implementation of "install".
    const skillUploadInstallSkillMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/install-skill$/);
    if (skillUploadInstallSkillMatch && method === 'POST') {
      const name = skillUploadInstallSkillMatch[1];
      try {
        const file = readSkillUploadFile(name, 'binarySkill') ?? readSkillUploadFile(name, 'sourceSkill');
        if (!file) {
          this.sendJson(res, { error: `"${name}" has no binarySkill or sourceSkill file to install` }, 400);
          return;
        }
        let neurons: ReturnType<WebServer['parseSkillNeuronsFile']>;
        try {
          neurons = this.parseSkillNeuronsFile(file);
        } catch (err) {
          this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
          return;
        }
        const { remembered, grafted } = await this.installSkillProject(name, neurons);
        this.sendJson(res, { ok: true, installedFrom: file.filename, neuronCount: neurons.length, remembered, grafted });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // POST /api/skill-uploads/:name/install-plugin — the real "Install"
    // action for a package's plugin file. This genuinely executes the
    // uploaded file as code (a real dynamic import()), so it only ever
    // proceeds for a plain .js/.mjs ES module -- a .ts file is refused
    // outright with a clear reason (no TypeScript compiler is available at
    // runtime here; add it to plugins/index.ts and rebuild instead) rather
    // than silently doing nothing. The loaded module's default export (or,
    // failing that, its first exported function) is instantiated with a
    // minimal PluginDefinition and must implement onActivate(context) --
    // BasePlugin's own contract (plugin_manager/sdk.ts) -- checked before
    // it's registered into the live PluginRegistry the same way
    // interface/main.ts's registerRealPlugins() wires every built-in
    // plugin.
    const skillUploadInstallPluginMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/install-plugin$/);
    if (skillUploadInstallPluginMatch && method === 'POST') {
      const name = skillUploadInstallPluginMatch[1];
      try {
        const file = readSkillUploadFile(name, 'plugin');
        if (!file) {
          this.sendJson(res, { error: `"${name}" has no plugin file to install` }, 400);
          return;
        }
        if (!/\.(mjs|js)$/i.test(file.filename)) {
          this.sendJson(res, {
            error: `"${file.filename}" is not a .js/.mjs file -- no TypeScript compiler is available at runtime to install a .ts plugin this way. Add it to plugins/index.ts and rebuild instead.`,
          }, 400);
          return;
        }
        const path = await import('node:path');
        const { pathToFileURL } = await import('node:url');
        const filePath = path.resolve(process.cwd(), 'extension-builder', 'extensions', name, file.filename);
        // The cache-busting query string is deliberate: plain
        // import(filePath) would serve Node's cached module on a
        // reinstall after editing the same file, silently ignoring the
        // new content.
        const moduleUrl = `${pathToFileURL(filePath).href}?t=${Date.now()}`;
        const mod = await import(/* @vite-ignore */ moduleUrl);
        const Candidate = mod.default ?? Object.values(mod).find((v) => typeof v === 'function');
        if (typeof Candidate !== 'function') {
          this.sendJson(res, { error: `"${file.filename}" doesn't export a class/function (checked default export and named exports)` }, 400);
          return;
        }
        const definition = { id: name, name, type: 'api-connection' as const, capabilities: [] as string[] };
        let instance: { onActivate?: (context: unknown) => Promise<void> };
        try {
          instance = new Candidate(definition);
        } catch (err) {
          this.sendJson(res, { error: `Failed to construct the plugin: ${err instanceof Error ? err.message : String(err)}` }, 400);
          return;
        }
        if (typeof instance.onActivate !== 'function') {
          this.sendJson(res, { error: `"${file.filename}"'s exported class doesn't implement onActivate(context) -- not a valid BasePlugin subclass` }, 400);
          return;
        }
        const registry = this.runner.getPluginRegistry();
        registry.register(definition, instance as unknown as Parameters<typeof registry.register>[1]);
        await registry.activate(name);
        this.sendJson(res, { ok: true, installedFrom: file.filename, pluginId: name });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // POST /api/skill-uploads/:name/wiki — link a package to a bot wiki
    // page as its documentation. Body: { wikiPage: string }. Only a *bot*
    // page (store/wiki/*.md) can be linked -- a curated wiki/ page is
    // reviewed, general-purpose documentation, not something a skill
    // upload should be able to claim as "about" it, so this checks the
    // page's source the same way deleteWikiPage()/WikiPlugin.edit() refuse
    // to touch a curated page.
    const skillUploadWikiMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/wiki$/);
    if (skillUploadWikiMatch && method === 'POST') {
      const name = skillUploadWikiMatch[1];
      try {
        const body = await this.parseBody(req) as { wikiPage?: string } | null;
        if (typeof body?.wikiPage !== 'string' || !body.wikiPage) {
          this.sendJson(res, { error: 'Expected a "wikiPage" string field' }, 400);
          return;
        }
        const page = readWikiPage(body.wikiPage);
        if (!page) {
          this.sendJson(res, { error: `No wiki page named "${body.wikiPage}"` }, 404);
          return;
        }
        if (page.source !== 'bot') {
          this.sendJson(res, { error: `"${body.wikiPage}" is a curated wiki page -- only a bot-published page can be linked to a skill upload` }, 400);
          return;
        }
        const { pkg: summary } = await linkSkillUploadWikiAndSync(name, body.wikiPage);
        this.sendJson(res, summary);
      } catch (err) {
        const status = err instanceof SkillUploadError ? 400 : 500;
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
      }
      return;
    }

    // DELETE /api/skill-uploads/:name/wiki — unlink the package's wiki
    // page, if any. The wiki page itself is untouched; this only removes
    // the pointer skill-upload-store.ts keeps in the package's manifest.
    if (skillUploadWikiMatch && method === 'DELETE') {
      const name = skillUploadWikiMatch[1];
      try {
        const { pkg: summary } = await unlinkSkillUploadWikiAndSync(name);
        this.sendJson(res, summary);
      } catch (err) {
        const status = err instanceof SkillUploadError ? 400 : 500;
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
      }
      return;
    }

    // POST /api/skill-uploads/:name/run-algorithm — genuinely executes a
    // package's uploaded improvement-algorithm file (.js/.mjs only, same
    // dynamic-import path install-plugin uses) against the live
    // NeuroclawSystem. The function is called as
    // `fn({ system, packageName })` and whatever it returns is sent back
    // verbatim (JSON-stringified) -- unlike install-skill/run-rsi-test,
    // there's no fixed "what running an algorithm means" contract beyond
    // "it's given the live system and can do real things to it", since
    // skill-upload-store.ts's own doc comment describes this slot as an
    // arbitrary recorded recipe (hyperparameters, which variations were
    // kept, ...), not a fixed shape.
    const skillUploadRunAlgorithmMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/run-algorithm$/);
    if (skillUploadRunAlgorithmMatch && method === 'POST') {
      const name = skillUploadRunAlgorithmMatch[1];
      try {
        const file = readSkillUploadFile(name, 'algorithm');
        if (!file) {
          this.sendJson(res, { error: `"${name}" has no algorithm file to run` }, 400);
          return;
        }
        const fn = await this.importSkillUploadScript(name, file);
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        const result = await fn({ system, packageName: name });
        this.sendJson(res, { ok: true, ranFrom: file.filename, result: result === undefined ? null : result });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    // POST /api/skill-uploads/:name/run-rsi-test — genuinely executes a
    // package's uploaded RSI test file (.js/.mjs only) against the live
    // system, same as run-algorithm. The function is called as
    // `fn({ system, packageName })` and its return value is normalized
    // into pass/fail: a plain boolean, or an object with a `passed`
    // field (optionally `message`/`score`). A pass does two real things,
    // not just record a flag:
    //   1. recordSkillUploadRsiPass() -- what the UI shows as "Published"
    //   2. if the package also has a binarySkill/sourceSkill file, installs
    //      it into live memory via the same installSkillProject() path
    //      install-skill uses -- "the test passed" and "the skill is
    //      installed" are the same real action here, not two separate
    //      steps the user has to remember to do in order.
    // A fail does neither -- the package's files (and any previous
    // rsiPassed record) are left exactly as they were.
    const skillUploadRunRsiTestMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/run-rsi-test$/);
    if (skillUploadRunRsiTestMatch && method === 'POST') {
      const name = skillUploadRunRsiTestMatch[1];
      try {
        const file = readSkillUploadFile(name, 'rsiTest');
        if (!file) {
          this.sendJson(res, { error: `"${name}" has no rsiTest file to run` }, 400);
          return;
        }
        const fn = await this.importSkillUploadScript(name, file);
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        const raw = await fn({ system, packageName: name });
        const passed = typeof raw === 'boolean' ? raw : !!(raw as { passed?: unknown } | null)?.passed;
        const message = typeof raw === 'object' && raw !== null && typeof (raw as { message?: unknown }).message === 'string'
          ? (raw as { message: string }).message
          : undefined;
        const score = typeof raw === 'object' && raw !== null && typeof (raw as { score?: unknown }).score === 'number'
          ? (raw as { score: number }).score
          : undefined;
        if (!passed) {
          this.sendJson(res, { ok: true, passed: false, message, score, ranFrom: file.filename });
          return;
        }
        await recordSkillUploadRsiPassAndSync(name, message);
        let installed: { remembered: number; grafted: { added: number; connections: number; neuronCount: number; skipped?: string } } | null = null;
        const skillFile = readSkillUploadFile(name, 'binarySkill') ?? readSkillUploadFile(name, 'sourceSkill');
        if (skillFile) {
          try {
            const neurons = this.parseSkillNeuronsFile(skillFile);
            installed = await this.installSkillProject(name, neurons);
          } catch {
            // The RSI test passed and is recorded regardless -- a
            // malformed/missing skill file just means nothing to install,
            // not a reason to discard a real, already-passed test result.
          }
        }
        this.sendJson(res, { ok: true, passed: true, message, score, ranFrom: file.filename, installed });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
      }
      return;
    }

    // POST /api/extension/register — persist a project built in the *visual*
    // /builder editor (src/features/builder/use-builder.ts's client-side
    // ExtensionBuilder, entirely separate from /api/extension/build above)
    // and, unlike that JSON-in-JSON-out flow, actually wire its defined
    // neurons into this process's live NeuroclawSystem memory so a later
    // chat message can recall them (ReasoningEngine's "analogy" approach —
    // see reasoning-engine.ts) instead of the editor's Save/Install buttons
    // being a complete dead end: previously they only reported a byte count
    // and threw the built project away, wired to neither disk nor chat.
    // POST /api/phone-sync -- the phone app is offline-first: its own copy of
    // the network answers, and this is how it and the PC catch up.
    //   phone -> PC: { turns: [{ message, reply, at }], teach: [{ question,
    //     text, answer }], oneBrainVersion } -- conversations go into the
    //     conversation log the PC's learning agent trains from and into
    //     memory; yes/no examples are taught to the PC's doorway.
    //   PC -> phone: the PC's OneBrain (only when newer than the phone's
    //     oneBrainVersion) and the PC's full yes/no state after the merge.
    // Photos travel separately through POST /api/captures.
    if (pathname === '/api/phone-sync' && method === 'POST') {
      try {
        const body = await this.parseBody(req, 20 * 1024 * 1024) as {
          turns?: Array<{ message?: string; reply?: string; at?: number }>;
          teach?: Array<{ question?: string; text?: string; answer?: unknown }>;
          oneBrainVersion?: number;
        } | null;
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        const { appendConversationTurn } = await import('../src/lib/conversation-log.js');

        let turns = 0;
        for (const t of Array.isArray(body?.turns) ? body!.turns : []) {
          const message = String(t?.message ?? '').trim();
          if (!message) continue;
          const reply = String(t?.reply ?? '');
          appendConversationTurn(message, reply);
          system.memory.remember(`user: ${message}\nai: ${reply}`, { importance: 0.5, tags: ['chat-turn', 'phone'] });
          turns++;
        }

        const doorway = await this.yesNoDoorway();
        let taught = 0;
        for (const e of Array.isArray(body?.teach) ? body!.teach : []) {
          if (!e?.question || !e?.text || typeof e.answer !== 'boolean') continue;
          doorway.teach(String(e.question), String(e.text), e.answer);
          taught++;
        }
        if (taught > 0) await this.saveYesNo(doorway);

        // The PC's OneBrain: this install's own (what it has learned) if it
        // has one, else the one bundled with the repo.
        const { readOneBrain } = await import('../models && skills/onebrain-memory.js');
        const own = readOneBrain(path.join(homedir(), '.neuroclaw', 'extensions'));
        const bundled = readOneBrain(path.resolve(process.cwd(), 'models && skills'));
        const pcOneBrain = own ?? bundled;
        const version = pcOneBrain?.model?.modifiedAt ?? 0;
        const phoneVersion = typeof body?.oneBrainVersion === 'number' ? body.oneBrainVersion : 0;

        this.sendJson(res, {
          ok: true,
          received: { turns, taught },
          oneBrain: pcOneBrain && version > phoneVersion ? { version, model: JSON.stringify(pcOneBrain.model) } : null,
          yesNo: doorway.toJSON(),
          syncedAt: Date.now(),
        });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // POST /api/captures -- a photo taken on the phone app (tap-to-capture),
    // kept as training data. JSON (like every POST here, for CSRF) carrying
    // the image as base64: { image, mime?, note?, capturedAt? }. Saved on
    // this machine only, under ~/.neuroclaw/captures/ (never the repo), as
    // <time>.<ext> plus a <time>.json sidecar with the note and when it was
    // taken. Behind the same login as everything else that writes.
    // GET /api/captures lists what has been saved.
    if (pathname === '/api/captures') {
      try {
        const dir = process.env.NEUROCLAW_CAPTURES_DIR ?? path.join(homedir(), '.neuroclaw', 'captures');
        const { promises: fs } = await import('node:fs');
        if (method === 'GET') {
          const files = await fs.readdir(dir).catch(() => [] as string[]);
          const items = [];
          for (const f of files.filter((n) => n.endsWith('.json')).sort().reverse().slice(0, 200)) {
            try { items.push(JSON.parse(await fs.readFile(path.join(dir, f), 'utf8'))); } catch { /* skip unreadable */ }
          }
          this.sendJson(res, { dir, count: items.length, captures: items });
          return;
        }
        if (method !== 'POST') { this.sendJson(res, { error: 'GET or POST' }, 405); return; }
        const body = await this.parseBody(req, 15 * 1024 * 1024) as { image?: string; mime?: string; note?: string; capturedAt?: number } | null;
        const mime = String(body?.mime ?? 'image/jpeg');
        const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>)[mime];
        if (!ext) { this.sendJson(res, { error: `unsupported image type ${mime}` }, 400); return; }
        const bytes = Buffer.from(String(body?.image ?? ''), 'base64');
        if (bytes.length === 0) { this.sendJson(res, { error: 'image (base64) is required' }, 400); return; }
        await fs.mkdir(dir, { recursive: true });
        const capturedAt = typeof body?.capturedAt === 'number' ? body.capturedAt : Date.now();
        const id = `${capturedAt}-${Math.random().toString(36).slice(2, 8)}`;
        await fs.writeFile(path.join(dir, `${id}.${ext}`), bytes);
        const record = { id, file: `${id}.${ext}`, mime, bytes: bytes.length, note: String(body?.note ?? '').slice(0, 2000), capturedAt, receivedAt: Date.now() };
        await fs.writeFile(path.join(dir, `${id}.json`), JSON.stringify(record, null, 2));
        this.sendJson(res, { ok: true, ...record }, 201);
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // Curiosity (models && skills/core/curiosity.ts): the drive to find out what
    // it does not know.
    //   GET  /api/curiosity  -- mood, what it is wondering about, what it just explored
    //   POST /api/curiosity  -- { action: 'pause' | 'resume' | 'step' | 'wonder', topic? }
    // 'wonder' hands it a question; 'step' explores the most interesting one now
    // instead of waiting for the next beat (still bounded by the hourly budget).
    if (pathname === '/api/curiosity') {
      try {
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        if (method === 'GET') { this.sendJson(res, system.curiosity.status()); return; }
        if (method !== 'POST') { this.sendJson(res, { error: 'GET or POST required' }, 405); return; }
        const body = await this.parseBody(req) as { action?: string; topic?: string } | null;
        const action = String(body?.action ?? '');
        if (action === 'pause' || action === 'resume') {
          system.curiosity.setPaused(action === 'pause');
          system.saveCuriosity();
        } else if (action === 'wonder') {
          const interest = system.curiosity.wonder(String(body?.topic ?? ''), 'asked', 0.9);
          if (!interest) { this.sendJson(res, { error: 'not something it can look into (empty, too long, already known, or it looks private)' }, 400); return; }
          system.saveCuriosity();
        } else if (action === 'step') {
          const exploration = await system.curiosityTick();
          this.sendJson(res, { exploration, status: system.curiosity.status() });
          return;
        } else {
          this.sendJson(res, { error: "action must be 'pause', 'resume', 'step' or 'wonder'" }, 400);
          return;
        }
        this.sendJson(res, system.curiosity.status());
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // The researcher (models && skills/core/researcher.ts): investigates a question like a scientist.
    //   GET  /api/research          -- its notebook (recent investigations) and how well calibrated its predictions are
    //   GET  /api/research?id=...   -- one investigation, with its write-up
    //   POST /api/research          -- { question, learn?, web? } investigate now; or { action: 'curiosity' } to take the
    //                                  strongest open question curiosity is holding. One at a time (409 while busy).
    if (pathname === '/api/research') {
      try {
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        if (method === 'GET') {
          const id = new URL(req.url ?? '/', 'http://localhost').searchParams.get('id');
          if (id) {
            const inv = system.researcher.get(id);
            if (!inv) { this.sendJson(res, { error: 'no investigation with that id' }, 404); return; }
            this.sendJson(res, inv);
            return;
          }
          this.sendJson(res, { ...system.researcher.status(), notebook: system.researcher.list(20).map(i => ({ id: i.id, question: i.question, askedBy: i.askedBy, answer: i.answer, conclusion: i.conclusion, finishedAt: i.finishedAt })) });
          return;
        }
        if (method !== 'POST') { this.sendJson(res, { error: 'GET or POST required' }, 405); return; }
        const body = await this.parseBody(req) as { question?: string; action?: string; learn?: boolean; web?: boolean } | null;
        const run = body?.action === 'curiosity'
          ? await system.investigateCuriosity()
          : await system.investigate(String(body?.question ?? ''), { learn: body?.learn === true, web: body?.web !== false });
        if (!run) {
          this.sendJson(res, { error: body?.action === 'curiosity' ? 'busy, or curiosity has no open question' : 'busy: one investigation at a time' }, 409);
          return;
        }
        if (run.investigation.skipped) { this.sendJson(res, { error: run.investigation.conclusion, investigation: run.investigation }, 400); return; }
        this.sendJson(res, { ...run.investigation, file: run.file });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // Learning a task (models && skills/core/task-skill.ts): research how it is done, report, install the skill.
    //   GET    /api/task-skills          -- the reports, newest first
    //   GET    /api/task-skills?id=...   -- one report, with its markdown
    //   POST   /api/task-skills          -- { task, web?, graft? } research it now; installs the skill when something
    //                                       held up. graft (net skill into the mesh) is off unless asked for.
    //   DELETE /api/task-skills?id=...   -- uninstall the skill a report installed (the report stays)
    // GET/PUT /api/task-skills/settings -- { autoLearn }: research a how-to question about a new task on its own.
    if (pathname === '/api/task-skills/settings') {
      try {
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        if (method === 'GET') { this.sendJson(res, { autoLearn: system.taskAutoLearn() }); return; }
        if (method !== 'PUT') { this.sendJson(res, { error: 'GET or PUT required' }, 405); return; }
        const body = await this.parseBody(req) as { autoLearn?: unknown } | null;
        if (typeof body?.autoLearn !== 'boolean') { this.sendJson(res, { error: 'autoLearn must be true or false' }, 400); return; }
        const saved = system.setTaskAutoLearn(body.autoLearn);
        this.sendJson(res, saved, saved.ok ? 200 : 500);
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    if (pathname === '/api/task-skills') {
      try {
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        const id = new URL(req.url ?? '/', 'http://localhost').searchParams.get('id');
        if (method === 'GET') {
          if (id) {
            const one = system.taskSkills.get(id);
            if (!one) { this.sendJson(res, { error: 'no report with that id' }, 404); return; }
            this.sendJson(res, one);
            return;
          }
          this.sendJson(res, { reports: system.taskSkills.list(30).map(({ markdown: _m, ...r }) => r) });
          return;
        }
        if (method === 'DELETE') {
          const done = id ? system.taskSkills.uninstall(id) : null;
          if (!done) { this.sendJson(res, { error: 'no installed skill for that report' }, 404); return; }
          system.saveTaskSkills();
          this.sendJson(res, done);
          return;
        }
        if (method !== 'POST') { this.sendJson(res, { error: 'GET, POST or DELETE required' }, 405); return; }
        const body = await this.parseBody(req) as { task?: string; web?: boolean; graft?: boolean } | null;
        let run: Awaited<ReturnType<typeof system.learnTask>>;
        try {
          run = await system.learnTask(String(body?.task ?? ''), {
            web: body?.web !== false,
            graft: body?.graft === true ? async (name, neurons) => (await this.installSkillProject(name, neurons)).grafted : undefined,
          });
        } catch (err) {
          if (err instanceof TypeError) { this.sendJson(res, { error: err.message }, 400); return; }
          throw err;
        }
        if (!run) { this.sendJson(res, { error: 'busy: one investigation at a time' }, 409); return; }
        this.sendJson(res, { ...run.report, file: run.file });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // Yes/no questions with a probability (models && skills/core/yes-no.ts):
    //   GET  /api/yes-no        -- the questions taught so far
    //   POST /api/yes-no/teach  -- { question, text, answer: boolean }
    //   POST /api/yes-no/ask    -- { question, text } -> answer + probability
    // Each question is a region of the one live mesh. What was taught is saved
    // to ~/.neuroclaw/yes-no.json and restored into the mesh on first use.
    if (pathname === '/api/yes-no' || pathname === '/api/yes-no/teach' || pathname === '/api/yes-no/ask') {
      try {
        const doorway = await this.yesNoDoorway();
        if (pathname === '/api/yes-no' && method === 'GET') {
          this.sendJson(res, { questions: doorway.questions() });
          return;
        }
        if (method !== 'POST') { this.sendJson(res, { error: 'POST required' }, 405); return; }
        const body = await this.parseBody(req) as { question?: string; text?: string; answer?: unknown } | null;
        const question = String(body?.question ?? '').trim();
        const text = String(body?.text ?? '');
        if (!question || !text) { this.sendJson(res, { error: 'question and text are required' }, 400); return; }
        if (pathname === '/api/yes-no/teach') {
          if (typeof body?.answer !== 'boolean') { this.sendJson(res, { error: 'answer must be true or false' }, 400); return; }
          const result = doorway.teach(question, text, body.answer);
          await this.saveYesNo(doorway);
          this.sendJson(res, { ok: true, ...result });
          return;
        }
        this.sendJson(res, doorway.ask(question, text));
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // POST /api/extension/live-sync -- the Extension Builder building
    // directly into the network. The builder sends its project after each
    // edit; this brings the skill's region of the ONE live mesh in line with
    // it (updateNetSkill: new neurons grafted, edited ones re-placed, removed
    // ones detached, connections rewritten) and makes it routable. Nothing is
    // written to disk here -- Install (/api/extension/register) still saves
    // the project; this is what makes the network change as you build.
    if (pathname === '/api/extension/live-sync' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as { name?: string; neurons?: SkillNeuron[] } | null;
        const name = (body?.name ?? '').trim();
        if (!name) { this.sendJson(res, { ok: false, error: 'name is required' }, 400); return; }
        const neurons = Array.isArray(body?.neurons) ? body!.neurons : [];
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        const engine = system.pipeline.ensureBrain();
        const { updateNetSkill } = await import('../models && skills/core/net-skill-graft.js');
        const result = updateNetSkill(engine, name, neurons);
        this.registerSkillForRouting(system, name, neurons);
        this.sendJson(res, { ok: true, ...result });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    if (pathname === '/api/extension/register' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as
          {
            name?: string;
            /** Doorways beyond the Zip Loop this extension asks for: { inputs: [{name, kind}], outputs: [{name, kind}] }. */
            io?: unknown;
            neurons?: Array<{
              name?: string; value?: number; definition?: string;
              scripts?: Array<{ userSays?: string; response?: string }>;
            }>;
          } | null;
        const name = (body?.name ?? '').trim() || `extension_${Date.now()}`;
        const neurons = Array.isArray(body?.neurons) ? body.neurons : [];
        let doorways: { declared: number; skipped: Array<{ reason: string }> } | undefined;
        if (body?.io !== undefined) {
          const { getNeuroclawSystem } = await import('../src/index.js');
          const system = await getNeuroclawSystem();
          const result = system.doorways.declareFromExtension(name, body.io);
          doorways = { declared: result.declared.length, skipped: result.skipped.map(s => ({ reason: s.reason })) };
        }

        const path = await import('node:path');
        const { promises: fs } = await import('node:fs');
        const dir = path.resolve(process.cwd(), 'extension-builder', 'extensions');
        await fs.mkdir(dir, { recursive: true });
        const safe = name.replace(/[^a-zA-Z0-9_-]+/g, '_');
        const filename = `${safe}_${Date.now()}.ext.json`;
        await fs.writeFile(path.join(dir, filename), JSON.stringify(body?.io !== undefined ? { name, io: body.io, neurons } : { name, neurons }, null, 2), 'utf8');

        const { remembered, grafted } = await this.installSkillProject(name, neurons);

        // `grafted` is the part that makes this a NET skill: how many neurons
        // actually joined the running mesh and how many of the skill's own
        // connections came with them. Reported rather than assumed -- a graft
        // that silently did nothing would look exactly like one that worked.
        this.sendJson(res, { ok: true, savedAs: filename, neuronCount: neurons.length, remembered, grafted, ...(doorways ? { doorways } : {}) });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // POST /api/extension/train-pytorch — an ALTERNATIVE training backend to
    // ExtensionBuilder.train()'s hand-rolled JS delta rule
    // (HyperDimensionalEngine.trainDefinitions() in
    // "models && skills/core/onebrain.ts"): this one does genuine
    // torch.autograd/torch.optim gradient descent via a Python subprocess
    // (extension-builder/pytorch_trainer.py), against whatever `torch` is
    // installed in this machine's Python environment (`pip install torch`,
    // per the root requirements.txt) -- no PyTorch source is vendored here.
    //
    // Deliberately NOT wired into extension-builder/builder.js: that file is
    // loaded directly in the browser (see its own header comment) with no
    // build step, so it cannot spawn a subprocess -- only server code can.
    //
    // Deliberately OPTIONAL, never a hard requirement: nothing here adds
    // `torch` to any manifest, and the app's install/build/existing JS
    // training path work identically whether or not a Python/torch
    // environment happens to exist on this machine. If python3 or the torch
    // import is missing, this endpoint reports that plainly (still 200, with
    // ok:false) instead of throwing -- the UI is expected to fall back to
    // the regular Train button, never to block on this being present.
    if (pathname === '/api/extension/train-pytorch' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as
          {
            neurons?: Array<{
              name?: string; definition?: string;
              scripts?: Array<{ userSays?: string; response?: string }>;
            }>;
            epochs?: number; learningRate?: number; tolerance?: number;
          } | null;
        const neurons = Array.isArray(body?.neurons) ? body.neurons : [];
        const dims = 16; // matches builder.js train()'s fixed dims

        const { embedText } = await import('../models && skills/core/neuro-lang.js');
        // Same fixed, concept-agnostic "recall your definition" drive vector
        // materialize() uses for every @definishon contract (see
        // definitionTrigger() in neuro-lang.ts) -- not exported, so mirrored
        // here rather than adding an export just for this one caller.
        const definitionTrigger = new Array(dims).fill(0.7);

        type Sample = { readout: number; input: number[]; target: number[] };
        const samples: Sample[] = [];
        const readoutNames: string[] = [];
        for (const n of neurons) {
          if (!n.name) continue;
          const def = (n.definition ?? '').trim();
          const scripts = (n.scripts ?? []).filter(
            s => (s.userSays ?? '').trim() && (s.response ?? '').trim()
          );
          if (!def && scripts.length === 0) continue;
          const readout = readoutNames.length;
          readoutNames.push(n.name);
          if (def) {
            samples.push({ readout, input: definitionTrigger, target: embedText(def, dims) });
          }
          for (const s of scripts) {
            samples.push({
              readout,
              input: embedText(s.userSays!.trim(), dims),
              target: embedText(s.response!.trim(), dims),
            });
          }
        }

        if (samples.length === 0) {
          this.sendJson(res, {
            ok: true, backend: 'pytorch', converged: true, epochs: 0,
            satisfied: [], conflicts: [], trainedNeurons: [],
          });
          return;
        }

        const spec = {
          dims,
          numReadouts: readoutNames.length,
          epochs: body?.epochs ?? 1000,
          learningRate: body?.learningRate ?? 0.05,
          tolerance: body?.tolerance ?? 1e-3,
          samples,
        };

        const path = await import('node:path');
        const scriptPath = path.resolve(process.cwd(), 'extension-builder', 'pytorch_trainer.py');
        // Reuses one already-warm subprocess (torch already imported) across
        // requests instead of spawning + re-importing torch every call --
        // see PyTorchTrainerWorker's doc comment.
        const pytorchResult = await this.pytorchWorker.send(scriptPath, spec);

        if (pytorchResult.ok === false) {
          this.sendJson(res, { ok: false, backend: 'pytorch', error: pytorchResult.error });
          return;
        }

        // Group per-sample convergence back up to per-neuron, the same
        // "definition AND every script" all-or-nothing rule builder.js's
        // train() applies.
        const satisfiedReadouts = new Set<number>();
        const failedReadouts = new Set<number>();
        samples.forEach((s, i) => {
          if (pytorchResult.sampleConverged[i]) satisfiedReadouts.add(s.readout);
          else failedReadouts.add(s.readout);
        });
        const trainedNeurons = readoutNames.filter(
          (_, i) => satisfiedReadouts.has(i) && !failedReadouts.has(i)
        );

        this.sendJson(res, {
          ok: true,
          backend: 'pytorch',
          torchVersion: pytorchResult.torchVersion,
          converged: pytorchResult.converged,
          epochs: pytorchResult.epochsRun,
          satisfied: trainedNeurons,
          conflicts: [], // per-dimension independent readouts can't collide the way shared-mesh weights can
          trainedNeurons,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.sendJson(res, { ok: false, backend: 'pytorch', error: msg }, 500);
      }
      return;
    }

    // POST /api/extension/generate-coding-skills — execution-grounded
    // training: each instantiation of a fixed code template (JS/Python/
    // Shell arithmetic, NeuroLang @value) is ACTUALLY RUN, and its neuron
    // is trained on the real (code -> result) it produced -- the live,
    // /builder-reachable equivalent of extension-builder/train-coding-
    // skills.mjs's one-time build script (see that file's doc comment for
    // why each instantiation gets its own readout rather than sharing
    // one: a single per-readout linear+tanh transform can't fit many
    // distinct random mappings at once -- an earlier version of the
    // standalone script measured a real, reproducible 0% held-out
    // accuracy trying that). Deliberately scoped to languages this
    // server can already run without new hard dependencies (Node/Python/
    // Shell/NeuroLang) -- see that file's header for the same reasoning.
    if (pathname === '/api/extension/generate-coding-skills' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as { count?: number } | null;
        const perTemplate = Math.max(1, Math.min(50, body?.count ?? 5)); // capped -- this runs real subprocesses per instantiation

        const vm = await import('node:vm');
        const { spawnSync } = await import('node:child_process');
        const { NeuroLangInterpreter } = await import('../models && skills/core/neuro-lang.js');
        const neuroLang = new NeuroLangInterpreter();
        const randInt = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1));

        type Template = { name: string; lang: string; gen: () => string; run: (code: string) => Promise<string | null> };
        const templates: Template[] = [
          {
            name: 'skill_js_add', lang: 'javascript',
            gen: () => `${randInt(0, 50)} + ${randInt(0, 50)}`,
            run: async (code) => String(vm.runInContext(code, vm.createContext({}), { timeout: 1000 })),
          },
          {
            name: 'skill_python_mul', lang: 'python',
            gen: () => `print(${randInt(0, 15)} * ${randInt(0, 15)})`,
            run: async (code) => {
              const r = spawnSync('python3', ['-c', code], { timeout: 5000, encoding: 'utf8' });
              return r.error || r.status !== 0 ? null : r.stdout.trim();
            },
          },
          {
            name: 'skill_shell_sub', lang: 'shell',
            gen: () => `echo $(( ${randInt(10, 60)} - ${randInt(0, 10)} ))`,
            run: async (code) => {
              const r = spawnSync('bash', ['-c', code], { timeout: 5000, encoding: 'utf8' });
              return r.error || r.status !== 0 ? null : r.stdout.trim();
            },
          },
          {
            name: 'skill_neurolang_value', lang: 'neurolang',
            gen: () => `"n"@value="${(randInt(0, 100) / 100).toFixed(2)}"`,
            run: async (code) => {
              const result = await neuroLang.parse(code);
              const n = result.neurons.get('n');
              return n ? String(n.value) : null;
            },
          },
        ];

        const generated: Array<{ name: string; definition: string; scripts: Array<{ userSays: string; response: string }> }> = [];
        for (const t of templates) {
          for (let i = 0; i < perTemplate; i++) {
            const code = t.gen();
            const result = await t.run(code);
            if (result === null || result === undefined || result === '') continue; // this language's runtime isn't available here -- skip, don't fake it
            generated.push({
              name: `${t.name}_${generated.length}`,
              definition: code,
              scripts: [{ userSays: `What does \`${code}\` output?`, response: result }],
            });
          }
        }

        if (generated.length === 0) {
          this.sendJson(res, { ok: false, error: 'no language runtime (node/python3/bash) produced a result on this server' });
          return;
        }

        const trainResult = await this.trainNeuronsViaPyTorch(generated, { epochs: 800 });
        if (trainResult.ok === false) {
          this.sendJson(res, { ok: false, error: trainResult.error });
          return;
        }

        const trainedSet = new Set(trainResult.trainedNeurons);
        this.sendJson(res, {
          ok: true,
          neurons: generated.map(n => ({ ...n, trained: trainedSet.has(n.name) })),
          trainedCount: trainResult.trainedNeurons.length,
          totalCount: generated.length,
          epochs: trainResult.epochsRun,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.sendJson(res, { ok: false, error: msg }, 500);
      }
      return;
    }

    // POST /api/extension/merge-with-saved — real weight averaging
    // ("model soup") between the current /builder project and a
    // previously saved extension: both get trained fresh via PyTorch,
    // then for every neuron NAME present in both, the merged (W, b) row
    // is the genuine elementwise average of the two trained rows -- a
    // name in only one side carries over unchanged. The merged weights
    // are then fine-tuned for real on the union of both sides' samples
    // (not just assumed correct) before being reported back. Same
    // mechanism as extension-builder/merge-networks.mjs, live instead of
    // a one-time build step -- see that file's doc comment for why this
    // only makes sense for PyTorch-trained (@definishon/scripting)
    // neurons, never Code-to-Net's byte-chain ones (project source/config), which
    // have no trained weights to average in the first place.
    if (pathname === '/api/extension/merge-with-saved' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as
          {
            neurons?: Array<{ name?: string; definition?: string; scripts?: Array<{ userSays?: string; response?: string }> }>;
            savedFile?: string;
          } | null;
        const currentNeurons = Array.isArray(body?.neurons) ? body.neurons : [];
        const savedFile = (body?.savedFile ?? '').trim();
        if (!savedFile || /[\\/]|\.\./.test(savedFile)) {
          this.sendJson(res, { ok: false, error: 'savedFile must be a bare filename (no path segments)' }, 400);
          return;
        }

        const path = await import('node:path');
        const { promises: fs } = await import('node:fs');
        const dir = path.resolve(process.cwd(), 'extension-builder', 'extensions');
        const savedPath = path.join(dir, savedFile);
        if (path.dirname(savedPath) !== dir) {
          this.sendJson(res, { ok: false, error: 'savedFile resolved outside the extensions directory' }, 400);
          return;
        }
        let savedData: { neurons?: Array<{ name?: string; definition?: string; scripts?: Array<{ userSays?: string; response?: string }> }> };
        try {
          savedData = JSON.parse(await fs.readFile(savedPath, 'utf8'));
        } catch (err) {
          this.sendJson(res, { ok: false, error: `could not read "${savedFile}": ${err instanceof Error ? err.message : String(err)}` }, 404);
          return;
        }
        const savedNeurons = Array.isArray(savedData.neurons) ? savedData.neurons : [];

        const [a, b] = await Promise.all([
          this.trainNeuronsViaPyTorch(currentNeurons, { epochs: 800 }),
          this.trainNeuronsViaPyTorch(savedNeurons, { epochs: 800 }),
        ]);
        if (a.ok === false) { this.sendJson(res, { ok: false, error: `current project: ${a.error}` }); return; }
        if (b.ok === false) { this.sendJson(res, { ok: false, error: `"${savedFile}": ${b.error}` }); return; }
        if (a.names.length === 0 && b.names.length === 0) {
          this.sendJson(res, { ok: false, error: 'neither side has any trainable (@definishon or scripted) neurons to merge' });
          return;
        }

        // The actual merge: union of names, elementwise-averaged rows for
        // any name in both.
        const bIndexByName = new Map(b.names.map((n, i) => [n, i]));
        const mergedNames: string[] = [];
        const mergedW: number[][] = [];
        const mergedB: number[][] = [];
        let overlapCount = 0;
        for (let i = 0; i < a.names.length; i++) {
          const name = a.names[i];
          const bi = bIndexByName.get(name);
          if (bi === undefined) {
            mergedNames.push(name); mergedW.push(a.W[i]); mergedB.push(a.b[i]);
          } else {
            overlapCount++;
            mergedNames.push(name);
            mergedW.push(a.W[i].map((v, d) => (v + b.W[bi][d]) / 2));
            mergedB.push(a.b[i].map((v, d) => (v + b.b[bi][d]) / 2));
            bIndexByName.delete(name);
          }
        }
        for (const [name, bi] of bIndexByName) {
          mergedNames.push(name); mergedW.push(b.W[bi]); mergedB.push(b.b[bi]);
        }

        const mergedIndexByName = new Map(mergedNames.map((n, i) => [n, i]));
        const remap = (samples: typeof a.samples, names: string[]) =>
          samples.map(s => ({ ...s, readout: mergedIndexByName.get(names[s.readout])! }));
        const unionSamples = [...remap(a.samples, a.names), ...remap(b.samples, b.names)];

        const pathMod = await import('node:path');
        const scriptPath = pathMod.resolve(process.cwd(), 'extension-builder', 'pytorch_trainer.py');
        const fineTune = await this.pytorchWorker.send(scriptPath, {
          dims: 16, numReadouts: mergedNames.length, epochs: 800, learningRate: 0.05, tolerance: 1e-3,
          samples: unionSamples, initW: mergedW, initB: mergedB,
        });

        const currentByName = new Map(currentNeurons.map(n => [n.name, n]));
        const savedByName = new Map(savedNeurons.map(n => [n.name, n]));
        const trainedSet = new Set(
          fineTune.ok
            ? mergedNames.filter((_, i) => fineTune.sampleConverged
                .filter((_c, si) => unionSamples[si].readout === i)
                .every(Boolean))
            : [],
        );
        const mergedNeurons = mergedNames.map(name => {
          const src = currentByName.get(name) ?? savedByName.get(name);
          return {
            name,
            definition: src?.definition ?? '',
            scripts: src?.scripts ?? [],
            trained: trainedSet.has(name),
          };
        });

        this.sendJson(res, {
          ok: true,
          neurons: mergedNeurons,
          totalCount: mergedNeurons.length,
          overlapCount,
          fineTuneOk: fineTune.ok,
          fineTuneError: fineTune.ok === false ? fineTune.error : undefined,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.sendJson(res, { ok: false, error: msg }, 500);
      }
      return;
    }

    // POST /api/zip-loop/file — a file goes straight into the network.
    //
    // The body IS the file: raw bytes, whatever they are. A recording arrives
    // here as a recording rather than as a transcript of itself, which matters
    // because transcribing first throws away everything about it except the
    // words -- and the doorway turns it into bits either way.
    //
    // ?path= chooses where in the archive it lands (default input/), so the
    // same route takes a recording, an image, or anything else without
    // needing a variant per kind of file.
    // GET /api/tool-neurons -- the network's other outputs and inputs.
    //
    // Which neuron each terminal and desktop tool is, which pair of neurons
    // each plugin's results come back in on, and what has fired and been
    // called. Read-only: nothing here drives the network.
    if (pathname === '/api/tool-neurons' && method === 'GET') {
      try {
        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        const layer = system.toolNeurons;
        if (!layer) {
          this.sendJson(res, { enabled: false, reason: process.env.NEUROCLAW_TOOL_NEURONS === '0' ? 'NEUROCLAW_TOOL_NEURONS=0' : 'not attached' });
          return;
        }
        this.sendJson(res, {
          enabled: true,
          ...layer.layout(),
          // Every tool's score against the network as it stands -- read-only.
          decision: layer.decide(),
          waiting: layer.fired(),
          stats: layer.getStats(),
          recent: layer.history().slice(-20).map(call => ({
            tool: `${call.plugin}.${call.tool}`,
            origin: call.origin,
            ok: call.ok,
            error: call.error,
            at: call.endedAt,
          })),
        });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // GET /api/run-clock — the long jobs going on now (chat turns, autonomy tasks), each with how long it has run and a
    // guess of how much longer (core/run-clock.ts). ?since=<ms> keeps runs started at or after then; ?kind= one kind.
    if (pathname === '/api/run-clock' && method === 'GET') {
      const { sharedRunClock, formatSpan } = await import('../models && skills/core/run-clock.js');
      const since = Number(parsedUrl.searchParams.get('since')) || 0;
      const kind = parsedUrl.searchParams.get('kind');
      const now = Date.now();
      const runs = sharedRunClock().running(now)
        .filter((r) => (!since || r.startedAt >= since - 2000) && (!kind || r.kind === kind))
        .map((r) => ({ ...r, elapsed: formatSpan(r.elapsedMs), left: formatSpan(r.guess.remainingMs, { round: 'minutes' }) }));
      // The time limit the person gave the chat reply being written (pace.ts), which they may change (POST /api/time-limit).
      const limitAt = openBrain().timeLimitNow();
      const limitLeftMs = limitAt === null ? null : Math.max(0, limitAt - now);
      // ?next=1: the guess for a run of that kind not started yet, the time shown before sending (the person may type their own).
      const { estimateRemaining } = await import('../models && skills/core/run-clock.js');
      const next = parsedUrl.searchParams.get('next') && kind ? estimateRemaining(sharedRunClock().past(), { kind, elapsedMs: 0 }, now) : undefined;
      this.sendJson(res, { now, runs, past: sharedRunClock().past().length, limitLeftMs, ...(next ? { next } : {}) });
      return;
    }

    // POST /api/time-limit {ms} — change the time limit of the reply being written now ({ms: null} takes it away).
    // The AI shrinks or grows at its next piece to answer by then, and the reply ends at it (core/open-model/pace.ts).
    if (pathname === '/api/time-limit' && method === 'POST') {
      const { parseTimeLimit } = await import('../models && skills/core/open-model/pace.js');
      const body = await this.parseBody(req, 4096).catch(() => null) as { ms?: unknown } | null;
      const ms = body?.ms === null ? null : parseTimeLimit(body?.ms);
      if (body?.ms !== null && ms === null) { this.sendJson(res, { error: 'ms must be a time in milliseconds (1 s to 1 day), or null for no limit' }, 400); return; }
      const ok = openBrain().setTimeLimit(ms === null ? null : Date.now() + ms);
      this.sendJson(res, ok ? { ok, limitLeftMs: ms } : { ok, error: 'no reply is being written right now' }, ok ? 200 : 409);
      return;
    }

    // POST /api/open-app — show the main NeuroClaw window (the popup's pill asks for this). It runs the desktop
    // launcher: a window that is already open, or hidden in the top bar, is brought up; otherwise a new one opens. It
    // never opens a browser (AGENTS.md, NO BROWSER), and never loads the full app inside the little popup window.
    if (pathname === '/api/open-app' && method === 'POST') {
      try {
        if (!isOwnerOrAdmin()) { this.sendJson(res, { ok: false, error: 'Only the owner or an admin can open the app window.' }, 403); return; }
        const { spawn } = await import('node:child_process');
        const launcher = path.join(process.env.NEUROCLAW_APP_HOME || process.cwd(), 'scripts', 'desktop-launcher.mjs');
        if (!existsSync(launcher)) { this.sendJson(res, { ok: false, error: 'The desktop launcher is not in this copy of NeuroClaw.' }, 404); return; }
        const port = String(this.port || Number(process.env.NEUROCLAW_WEB_PORT) || 7861);
        const child = spawn(process.execPath, [launcher, '--port', port], { detached: true, stdio: 'ignore', env: { ...process.env, NEUROCLAW_AUTO_UPDATE: '0' } });
        child.on('error', () => { /* reported to nobody: the popup has already closed */ });
        child.unref();
        this.sendJson(res, { ok: true });
      } catch (err) {
        this.sendJson(res, { ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // GET /api/bun-commands — which runtime carries the AI's work (Bun commands by default, the Zip Loop with
    // NEUROCLAW_ZIP_LOOP=on; core/runtime.ts) and the last commands it ran, as text (core/bun-commands.ts).
    if (pathname === '/api/bun-commands' && method === 'GET') {
      const { runtime } = await import('../models && skills/core/runtime.js');
      const { sharedBunCommands, commandLine, commandIcon, commandGlyph } = await import('../models && skills/core/bun-commands.js');
      const n = Math.max(1, Math.min(64, Number(parsedUrl.searchParams.get('n')) || 20));
      // ?since=<ms>: only commands started at or after then (the thinking pop-ups ask for the ones of this turn).
      const since = Number(parsedUrl.searchParams.get('since')) || 0;
      const log = sharedBunCommands();
      const commands = log.recent(n).filter((c) => !since || c.at - (c.ms ?? 0) >= since - 1000);
      // running: the commands going on right now (agent tools, plugins). Each command has its emoji (icon) and its
      // drawn icon (glyph, interface/command-icons.ts) for the pop-ups.
      const running = log.running().filter((c) => !since || c.at >= since - 1000).map((c) => ({ ...c, icon: commandIcon(c.command), glyph: commandGlyph(c.command) }));
      this.sendJson(res, { runtime: runtime(), commands: commands.map((c) => ({ ...c, icon: commandIcon(c.command), glyph: commandGlyph(c.command) })), running, lines: commands.map(commandLine) });
      return;
    }

    // The rolling thinking view (core/thinking-stream.ts): command neurons firing and the commands they issue, Bun
    // commands, Zip archives and Zip I/O chunks as they are BEFORE compression, Kimi's bytes through the zip
    // translator, and the RSI harness's stages (it writes <data folder>/thinking/rsi.jsonl, followed here).
    //   GET /api/thinking/events?since=<seq>&n=   JSON (GET /api/thinking stays the top bar's is-it-thinking check)
    //   GET /api/thinking/stream?since=    Server-Sent Events, one `data:` line per event, as they happen
    //   GET /thinking                      a page that shows the stream full height
    // Owner or admin only: the stream can hold what anyone's chat put through the zip loop.
    if ((pathname === '/api/thinking/events' || pathname === '/api/thinking/stream' || pathname === '/thinking') && method === 'GET') {
      if (!isOwnerOrAdmin()) { this.sendJson(res, { error: 'Only the owner or an admin can watch the thinking stream.' }, 403); return; }
      const { sharedThinking, defaultThinkingFile, thinkingOn } = await import('../models && skills/core/thinking-stream.js');
      const { dataRoot } = await import('./platform/app-paths.js');
      const stream = sharedThinking();
      // Follow the RSI harness's file from the first look on (with its last ~200 KB, so the view opens on recent work).
      stream.follow(process.env.NEUROCLAW_THINKING_OUT || defaultThinkingFile(dataRoot()), 500, 200_000);
      stream.pollFollowed();
      const since = Math.max(0, Number(parsedUrl.searchParams.get('since')) || 0);
      if (pathname === '/thinking') {
        const { THINKING_PAGE } = await import('./thinking-page.js');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(injectAmbient(THINKING_PAGE));
        return;
      }
      if (pathname === '/api/thinking/events') {
        const n = Math.max(1, Math.min(500, Number(parsedUrl.searchParams.get('n')) || 200));
        this.sendJson(res, { on: thinkingOn(), lastSeq: stream.lastSeq, events: stream.since(since, n) });
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write(`retry: 2000\n: thinking stream (on: ${thinkingOn()})\n\n`);
      const send = (e: unknown) => { try { res.write(`data: ${JSON.stringify(e)}\n\n`); } catch { /* the client went away */ } };
      for (const e of stream.since(since, 200)) send(e);
      const off = stream.subscribe(send);
      const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* closed */ } stream.pollFollowed(); }, 1000);
      const done = () => { clearInterval(ping); off(); };
      req.on('close', done);
      res.on('error', done);
      return;
    }

    if (pathname === '/api/zip-loop/file' && method === 'POST') {
      // "zip loop no file size limit" -- no ceiling here either. Used to
      // match the transcription route's 25MB cap; removed so a large
      // recording or any other real file goes through the doorway whole.
      const chunks: Buffer[] = [];
      await new Promise<void>((resolve) => {
        req.on('data', (chunk: Buffer) => { chunks.push(chunk); });
        req.on('end', () => resolve());
        req.on('error', () => resolve());
      });
      const bytes = Buffer.concat(chunks);
      if (bytes.length === 0) {
        this.sendJson(res, { error: 'The body was empty — there is no file to send in.' }, 400);
        return;
      }

      const { ZIP_FOLDERS } = await import('../models && skills/core/zip-halt.js');
      const requested = parsedUrl.searchParams.get("path") ?? "";
      // Contained to the archive: a path that climbs out of it is not a file
      // in this tree, whatever it is.
      const safe = requested.replace(/\\/g, '/').replace(/(^|\/)\.\.(?=\/|$)/g, '').replace(/^\/+/, '');
      const filePath = safe || `${ZIP_FOLDERS.prompt}file-${Date.now()}`;

      this.sendJson(res, {
        ok: true,
        path: filePath,
        bytes: bytes.length,
        // Handed back ready to send: the caller posts this to
        // /api/zip-loop/run as `binary`, or keeps it for a later run.
        binary: { [filePath]: bytes.toString('base64') },
      });
      return;
    }

    // POST /api/zip-loop/run — send an archive in through two neurons and read
    // what comes back, until the network stops ITSELF.
    //
    // The architecture is all-to-all, so there is no last layer to fall out
    // of: signal goes in and keeps bouncing. Nothing here decides when the
    // work is done. The network says so, by writing a stop call into the
    // plugins/ folder of the archive it is emitting -- and that only counts
    // once it has also gone quiet, because writing "stop" and continuing to
    // type is not finishing.
    //
    // Two honest limits, reported rather than hidden. The ceiling is a
    // termination guarantee, not a halt condition: a network that has not been
    // TRAINED to emit the stop call will hit it every time, and the response
    // says "ceiling" and complete:false so nobody mistakes a cut-off run for a
    // finished one. And every bit is one full settle() of the mesh, so this is
    // slow by construction -- a few hundred ticks, not a few hundred thousand.
    if (pathname === '/api/zip-loop/run' && method === 'POST') {
      try {
        // No ceiling: "zip loop no file size limit" -- a real file (already
        // base64-encoded by POST /api/zip-loop/file, or a packed archive)
        // is exactly what this body carries, and parseBody()'s ordinary 1MB
        // default exists for small config/command payloads, not this.
        const body = await this.parseBody(req, Number.POSITIVE_INFINITY) as
          {
            files?: Record<string, string>;
            binary?: Record<string, string>;
            archive?: string;
            prompt?: string;
            promptingSkills?: string[];
            plugins?: string[];
            includeHistory?: boolean;
            resume?: boolean;
            /**
             * Which conversation this run belongs to. With it, the stop freezes
             * that conversation's neuron activity (short-term context) and
             * `resume` thaws it, leaving the learned network alone. Without it,
             * `resume` restores the last whole snapshot, as before.
             */
            threadId?: string;
            quietTicks?: number;
            maxTicks?: number;
          } | null;

        const { packZip, unpackZip, ZIP_FOLDERS, STOP_CALL, NETWORK_STATE_FILE, STOP_REPORT_FILE } =
          await import('../models && skills/core/zip-halt.js');

        // Three ways to say what goes in, because the whole point of an
        // archive doorway is that complicated things fit through it: a plain
        // prompt (dropped into input/ for you), an explicit tree of folders
        // and files, or an already-packed archive as base64 -- which is how
        // real files and folders from a disk get here without being retyped
        // as JSON.
        const files: Record<string, string> = {};
        if (typeof body?.prompt === 'string' && body.prompt.trim()) {
          files[`${ZIP_FOLDERS.prompt}prompt.txt`] = body.prompt;
        }
        for (const [path, content] of Object.entries(body?.files ?? {})) {
          if (typeof content === 'string') files[path] = content;
        }
        // Files that are not text go straight in as files. A recording does not
        // have to become a transcript before the network is allowed to see it
        // -- everything becomes bits at the doorway regardless, and turning
        // audio into words first throws away everything except the words.
        const binary: Record<string, string> = {};
        for (const [filePath, encoded] of Object.entries(body?.binary ?? {})) {
          if (typeof encoded === 'string') binary[filePath] = encoded;
        }

        if (typeof body?.archive === 'string' && body.archive) {
          const unpacked = unpackZip(new Uint8Array(Buffer.from(body.archive, 'base64')));
          if (!unpacked) {
            this.sendJson(res, { error: 'That archive could not be read. Send base64 of a packed zip tree.' }, 400);
            return;
          }
          Object.assign(files, unpacked.files);
          Object.assign(binary, unpacked.binary ?? {});
        }

        // memory/ is chat history from OTHER conversations -- the network's past
        // across sessions, handed to it through the same doorway as everything
        // else. Opt-in, because a run that did not ask to be given its history
        // should not silently be sending it through the mesh.
        if (body?.includeHistory) {
          const threads = this.chatHistory.listThreads().slice(0, 10);
          for (const thread of threads) {
            const transcript = thread.messages
              .map(m => `${m.role}: ${m.content}`)
              .join('\n');
            files[`${ZIP_FOLDERS.memory}${thread.id}.txt`] = transcript;
          }
        }

        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();

        // A selected prompting skill goes IN THE ARCHIVE, in its own folder --
        // not spliced into the prompt, where guidance about how to go about
        // something would be indistinguishable from what was actually asked.
        //
        // This is not a net skill and there is no folder for one: a net skill
        // is neurons wired into the mesh, part of the network rather than
        // something handed to it.
        if (Array.isArray(body?.promptingSkills) && body.promptingSkills.length > 0) {
          const { builtInPromptingSkills } = await import('../models && skills/core/prompting-skills.js');
          const wanted = new Set(body.promptingSkills.map(String));
          // Installed skills first: installing one is how someone replaces a
          // built-in, so the installed version has to win the name.
          const installed = listInstalled();
          const installedNames = new Set(installed.map(skill => skill.name));
          const available = [...installed, ...builtInPromptingSkills().filter(skill => !installedNames.has(skill.name))];
          for (const skill of available) {
            if (!wanted.has(skill.name)) continue;
            // One folder per skill, holding the skill itself -- the same shape
            // a plug-in folder has, so anything reading the archive can walk
            // both the same way.
            files[`${ZIP_FOLDERS.promptingSkills}${skill.name}/SKILL.json`] = JSON.stringify(skill, null, 2);
          }
        }

        // Plug-ins: one folder each, carrying what that plug-in says it can do.
        // A plug-in is a capability with instructions, so what goes in is the
        // instructions -- not a name the network has to already know.
        if (Array.isArray(body?.plugins) && body.plugins.length > 0) {
          const wanted = new Set(body.plugins.map(String));
          for (const definition of system.pluginRegistry.listPlugins()) {
            if (!wanted.has(definition.id)) continue;
            files[`${ZIP_FOLDERS.plugins}${definition.id}/PLUGIN.json`] = JSON.stringify(
              {
                id: definition.id,
                name: definition.name,
                type: definition.type,
                capabilities: definition.capabilities ?? [],
              },
              null,
              2,
            );
          }
        }

        // The pipeline builds its mesh and engine lazily on first run, and in a
        // default deployment nothing had run it -- so this endpoint answered
        // "the network has not run yet" forever. Building them is a thing a
        // caller can now simply ask for.
        system.pipeline.ensureReady();
        const engine = system.pipeline.getHyperEngine();
        if (!engine) {
          this.sendJson(res, {
            error: 'The network has not run yet, so it has no engine to stream through. Ask it something first.',
          }, 409);
          return;
        }

        const { ZipLoopInterface, zipLoopIdsFor } = await import('../models && skills/core/onebrain.js');
        const { runUntilStoppedAsync, DEFAULT_HALT } = await import('../models && skills/core/zip-halt.js');
        const zip = new ZipLoopInterface(engine, zipLoopIdsFor(engine));

        // Capped hard. One settle per bit means an unbounded ceiling here
        // would be a request that never returns.
        const maxTicks = Math.min(Math.max(1, Number(body?.maxTicks) || 512), 4096);
        const quietTicks = Math.min(Math.max(1, Number(body?.quietTicks) || DEFAULT_HALT.quietTicks), maxTicks);

        // Said up front, because it is the number that matters: every bit is
        // one settle() of the mesh, so the send alone costs bytesIn * 8 ticks
        // before a single bit of output is read.
        const bytesIn = packZip({ files, binary }).length;

        // Pick up where the last run stopped, if asked and if there is anything
        // to pick up. Skipped silently when there is no saved state -- a first
        // run has nothing to resume and that is not a failure.
        let resumed = false;
        const threadId = typeof body?.threadId === 'string' && body.threadId ? body.threadId : undefined;
        if (body?.resume) {
          if (threadId && system.threadContext.has(threadId)) {
            // This conversation's own frozen activity: only the neurons go back.
            resumed = (await system.thawThread(threadId)).thawed;
          } else {
            const saved = await this.readSavedNetworkState();
            if (saved) resumed = engine.restoreNetworkState(saved);
          }
        }

        const result = await runUntilStoppedAsync(zip, { files, binary }, { quietTicks, maxTicks });

        // The network's other outputs. Any terminal or desktop tool neuron that
        // fired during the run is a call, and its arguments are in the run's own
        // output archive (plugins/<plugin>/<tool>.json) -- the other side of the
        // same Zip Loop. Results go back in on each plugin's own input neurons,
        // queued behind the doorway lock, so this response does not wait for them.
        const toolCalls = system.toolNeurons ? await system.toolNeurons.step(result.tree) : [];

        // When it stops it saves the input of every neuron -- whatever the
        // reason it stopped. A run cut off at the ceiling has MORE worth
        // keeping than one that ended tidily, since its state is the only
        // record of how far it got. Written atomically, because the reason to
        // save state at all is to survive things ending badly.
        let savedNeurons = 0;
        if (result.networkState) {
          savedNeurons = await this.saveNetworkState(result.networkState);
          // The network said stop: freeze this conversation's activity so the
          // next turn can pick up exactly here.
          if (threadId) system.holdThreadActivity(threadId, result.networkState as NetworkStateSnapshot);
        }
        this.sendJson(res, {
          ok: true,
          bytesIn,
          sendTicks: bytesIn * 8,
          // What was actually in the archive. A caller that asked for two
          // prompting skills and a plug-in should be able to see that all
          // three went in, rather than inferring it from a byte count.
          contents: [...Object.keys(files), ...Object.keys(binary)].sort(),
          // What the network has to write to end its own run.
          stopCall: STOP_CALL,
          reason: result.reason,
          complete: result.complete,
          sawStop: result.sawStop,
          ticks: result.ticks,
          bytesOut: result.raw.length,
          tree: result.tree,
          // Where the state went, on disk and inside the archive.
          savedNeurons,
          stateFile: NETWORK_STATE_FILE,
          // What the stop command found when it looked at every neuron.
          stopReport: result.stopReport,
          stopReportFile: STOP_REPORT_FILE,
          resumed,
          toolCalls: toolCalls.map(call => ({
            tool: `${call.plugin}.${call.tool}`,
            ok: call.ok,
            error: call.error,
          })),
        });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // POST /api/extension/plan-requirements — "here is what I need, make it true"
    //
    // The builder could always build a net skill once you knew which neurons
    // you wanted. This answers the question people actually start with: a list
    // of requirements. It plans a net skill by default -- that is the whole
    // point of the builder -- and reports separately which requirements would
    // be learned better from examples, so training a new network stays an
    // informed choice rather than something that happens to you.
    //
    // The plan is made AGAINST the main model, with the main model frozen. It
    // can see every neuron the main model already has, which is what lets it
    // say "you already have this" instead of rebuilding it, and the freeze is
    // verified rather than merely intended: a digest before, the same digest
    // after. Nothing here writes to the main model, and nothing here installs
    // anything -- the neurons join a mesh when someone installs the skill.
    if (pathname === '/api/extension/plan-requirements' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as { requirements?: string[] | string } | null;
        const raw = body?.requirements;
        const requirements = Array.isArray(raw)
          ? raw
          : typeof raw === 'string'
            ? raw.split('\n')
            : [];
        const cleaned = requirements.map(r => String(r).trim()).filter(Boolean);
        if (cleaned.length === 0) {
          this.sendJson(res, { error: 'Give it at least one requirement — there is nothing to make true otherwise.' }, 400);
          return;
        }

        const { getNeuroclawSystem } = await import('../src/index.js');
        const system = await getNeuroclawSystem();
        const skillMesh = system.pluginRegistry.getSkillMesh?.();

        // One entry per neuron, so a change in neuron count changes the digest
        // too -- a freeze that only noticed renames would miss the failure that
        // actually matters, which is something quietly growing the main mesh.
        const view = {
          neuronNames: () => {
            const names: string[] = [];
            for (const expert of skillMesh?.listSkills() ?? []) {
              for (let i = 0; i < expert.neuronIds.length; i++) names.push(expert.name);
            }
            return names;
          },
        };

        const { planAgainstFrozenModel } = await import('../models && skills/core/skill-freeze.js');
        const { plan, frozen, verified } = planAgainstFrozenModel(cleaned, view, {
          // The router knows about capabilities the mesh has no neuron named
          // for (a plugin that reads files is not a neuron called "read file"),
          // so it is consulted alongside the frozen model, not instead of it.
          //
          // Its raw score is a rank, not a confidence -- "8" means two matching
          // terms, and feeding that straight in meant nothing ever cleared the
          // planner's threshold, so the plan cheerfully proposed rebuilding
          // capabilities this machine plainly has. What crosses over is the
          // fraction of the requirement the plugin actually declares, on the
          // same 0-100 scale the frozen model reports.
          findExisting: task =>
            system.pluginRegistry
              .rankPlugins(task)
              .slice(0, 3)
              .map(r => ({
                id: r.id,
                score: r.inputTerms > 0 ? Math.min(100, Math.round((r.matched / r.inputTerms) * 100)) : 0,
                reason: r.reason,
              }))
              .filter(r => r.score >= 50),
        });

        this.sendJson(res, {
          ok: true,
          plan,
          neuroLang: plan.neuroLang,
          frozen: { neuronCount: frozen.neuronCount, digest: frozen.digest, frozenAt: frozen.frozenAt },
          mainModelUnchanged: verified,
        });
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    // POST /api/extension/build — build a real extension from NeuroLang and save it
    // POST /api/extension/publish — build a net skill and put it in the store.
    //
    // The Extension Builder builds net skills, and until now its output went to
    // extension-builder/extensions/ and stopped there. So the chain the whole
    // system is built around -- builder makes a net skill, it is published,
    // someone installs it, its neurons join the shared all-to-all mesh -- was
    // broken at the very first link. Anything built here was invisible to
    // everyone else.
    //
    // Publishing is open, like every other publish. It does NOT install: the
    // person on the other machine still chooses, and their install is what
    // wires the neurons into their network.
    if (pathname === '/api/extension/publish' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as
          { name?: string; description?: string; code?: string; quantize?: boolean; bits?: number; author?: string } | null;
        const name = (body?.name ?? '').trim();
        if (!name) {
          this.sendJson(res, { error: 'A net skill needs a name to be published under.' }, 400);
          return;
        }

        // The main model is frozen for the duration of the build. A skill is
        // built WITH the main model as part of the picture and cannot change
        // it, which is the training system's own rule (§8) applied to the
        // thing people do most often. The interesting failure is not a build
        // that crashes -- it is a build that quietly leaves the general
        // network different than it was, which nobody notices until the model
        // behaves differently and no history explains why. So it is checked,
        // not merely intended.
        const { getNeuroclawSystem: loadSystem } = await import('../src/index.js');
        const system = await loadSystem();
        const skillMesh = system.pluginRegistry.getSkillMesh?.();
        const mainModel = {
          neuronNames: () => {
            const names: string[] = [];
            for (const expert of skillMesh?.listSkills() ?? []) {
              for (let i = 0; i < expert.neuronIds.length; i++) names.push(expert.name);
            }
            return names;
          },
        };
        const { freezeMainModel, assertMainModelUnchanged, MainModelChanged } =
          await import('../models && skills/core/skill-freeze.js');
        const frozen = freezeMainModel(mainModel);

        const { ExtensionBuilder } = await import('../extension-builder/builder.js');
        const builder = new ExtensionBuilder();
        const project = builder.createProject(name, body?.description ?? '');
        const parsed = await builder.parseNeuroLang(project.id, body?.code ?? '');
        if (!parsed.success) {
          // The builder's own errors, not a generic failure: someone fixing
          // their NeuroLang needs to know which line it disliked.
          this.sendJson(res, { errors: parsed.errors }, 400);
          return;
        }

        const quantize = body?.quantize === true;
        const bits = body?.bits ?? 8;
        const compiled = quantize
          ? await builder.installWithQuantization(project.id, { bits })
          : builder.saveWithoutQuantization(project.id);

        const proj = builder.getProject(project.id);
        const neurons = proj
          ? Array.from(proj.neurons.values()).map(n => ({ name: n.name, value: n.value, definition: n.definition }))
          : [];
        if (neurons.length === 0) {
          this.sendJson(res, { error: 'That built nothing — a net skill with no neurons has nothing to join a network with.' }, 400);
          return;
        }

        // Both artifacts, for the same reason skill-agent publishes both: the
        // compiled form is what installs, and the source form is what someone
        // reads before deciding to.
        const slug = name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || `skill-${Date.now()}`;
        const { publishAndSync } = await import('../models && skills/core/store.js');
        const { item, sync } = await publishAndSync({
          kind: 'skills',
          name: slug,
          title: name,
          description:
            (body?.description ?? '').trim() ||
            `A net skill built in the Extension Builder: ${neurons.length} neuron${neurons.length === 1 ? '' : 's'}.`,
          author: typeof body?.author === 'string' && body.author.trim() ? body.author.trim() : 'extension-builder',
          files: [
            { filename: `${slug}.skill.json`, content: compiled ?? JSON.stringify({ neurons }) },
            { filename: `${slug}.source.json`, content: JSON.stringify({ neurons, code: body?.code ?? '' }, null, 2) },
          ],
        });

        // Verified after the build, before anyone is told it succeeded: the
        // skill's neurons join a mesh when someone INSTALLS it, never here.
        try {
          assertMainModelUnchanged(frozen, mainModel);
        } catch (err) {
          if (err instanceof MainModelChanged) {
            this.sendJson(res, { error: err.message, published: true, item, mainModelUnchanged: false }, 409);
            return;
          }
          throw err;
        }

        this.sendJson(res, {
          ok: true,
          item,
          sync,
          neurons: neurons.length,
          quantized: quantize,
          frozenMainModel: { neuronCount: frozen.neuronCount, digest: frozen.digest },
          mainModelUnchanged: true,
        }, 201);
      } catch (err) {
        this.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
      }
      return;
    }

    if (pathname === '/api/extension/build' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as
          { name?: string; description?: string; code?: string; quantize?: boolean; bits?: number } | null;
        const name = (body?.name ?? '').trim() || `extension_${Date.now()}`;
        const code = body?.code ?? '';
        const { ExtensionBuilder } = await import('../extension-builder/builder.js');
        const builder = new ExtensionBuilder();
        const project = builder.createProject(name, body?.description ?? '');
        const parsed = await builder.parseNeuroLang(project.id, code);
        if (!parsed.success) {
          this.sendJson(res, { errors: parsed.errors }, 400);
          return;
        }
        if (body?.bits !== undefined && (typeof body.bits !== 'number' || !Number.isFinite(body.bits))) {
          this.sendJson(res, { error: 'bits must be a finite number' }, 400);
          return;
        }
        const quantize = body?.quantize === true;
        const bits = body?.bits ?? 8;
        const json = quantize
          ? await builder.installWithQuantization(project.id, { bits })
          : builder.saveWithoutQuantization(project.id);

        const path = await import('node:path');
        const { promises: fs } = await import('node:fs');
        const dir = path.resolve(process.cwd(), 'extension-builder', 'extensions');
        await fs.mkdir(dir, { recursive: true });
        const safe = name.replace(/[^a-zA-Z0-9_-]+/g, '_');
        const filename = `${safe}_${Date.now()}.ext.json`;
        await fs.writeFile(path.join(dir, filename), json ?? '{}', 'utf8');

        const proj = builder.getProject(project.id);
        const neurons = proj
          ? Array.from(proj.neurons.values()).map(n => ({ name: n.name, value: n.value, definition: n.definition }))
          : [];
        this.sendJson(res, {
          ok: true, name, savedAs: filename, quantized: quantize,
          bits: quantize ? bits : null, stats: builder.getStats(project.id), neurons,
        });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // GET /api/extension/list — list the extensions saved on disk
    if (pathname === '/api/extension/list' && method === 'GET') {
      try {
        const path = await import('node:path');
        const { promises: fs } = await import('node:fs');
        const dir = path.resolve(process.cwd(), 'extension-builder', 'extensions');
        let files: string[] = [];
        try { files = (await fs.readdir(dir)).filter(f => f.endsWith('.ext.json')); } catch { files = []; }
        const extensions: Array<{ file: string; name: string; neurons: number; quantized?: boolean; bits?: number | null }> = [];
        for (const f of files) {
          try {
            const data = JSON.parse(await fs.readFile(path.join(dir, f), 'utf8'));
            extensions.push({
              file: f, name: data.project?.name ?? f,
              neurons: Array.isArray(data.neurons) ? data.neurons.length : 0,
              quantized: data.quantized === true, bits: data.bits ?? null,
            });
          } catch { extensions.push({ file: f, name: f, neurons: 0 }); }
        }
        this.sendJson(res, { extensions, total: extensions.length });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // POST /api/apps/launch — launch an application via AppLauncher
    if (pathname === '/api/apps/launch' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as
          { command?: string; args?: string[]; name?: string; workspace?: number } | null;

        if (!body?.command || typeof body.command !== 'string') {
          this.sendJson(res, { error: 'Missing command field' }, 400);
          return;
        }
        if (body.args !== undefined && (!Array.isArray(body.args) || !body.args.every(a => typeof a === 'string'))) {
          this.sendJson(res, { error: 'args must be an array of strings' }, 400);
          return;
        }

        const app = this.launcher.launch(body.command, {
          name: body.name,
          args: body.args,
          workspace: body.workspace ?? -1,
          waitForWindow: true,
        });

        this.sendJson(res, {
          ok: true,
          appId: app.id,
          name: app.name,
          pid: app.pid,
          workspace: app.workspace,
        });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // GET /api/apps/list — list launched applications
    if (pathname === '/api/apps/list' && method === 'GET') {
      const apps = this.launcher.listApps();
      const active = this.launcher.listActive();
      this.sendJson(res, {
        apps: apps.map(a => ({ ...a, active: a.active })),
        total: apps.length,
        activeCount: active.length,
      });
      return;
    }

    // POST /api/apps/close — close a launched application
    if (pathname === '/api/apps/close' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as { appId?: string } | null;
        
        if (!body?.appId) {
          this.sendJson(res, { error: 'Missing appId field' }, 400);
          return;
        }

        const closed = this.launcher.close(body.appId);
        this.sendJson(res, { ok: closed, appId: body.appId });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    // POST /api/apps/launch-package — launch .deb/.exe/.apk packages
    if (pathname === '/api/apps/launch-package' && method === 'POST') {
      try {
        const body = await this.parseBody(req) as
          { path?: string; type?: 'deb' | 'exe' | 'apk' } | null;

        if (!body?.path || typeof body.path !== 'string') {
          this.sendJson(res, { error: 'Missing path field' }, 400);
          return;
        }
        // A path starting with "-" would be read as a flag by apt/wine/adb
        // (e.g. "-y", "--allow-downgrades") once it lands in the args array
        // below, rather than as the package path it's supposed to be --
        // launch() no longer runs these through a shell (see app-launcher.js),
        // so this is argument injection, not command injection, but it's the
        // same "attacker-controlled string reaches a privileged command
        // unvalidated" root cause and costs nothing to reject.
        if (body.path.startsWith('-')) {
          this.sendJson(res, { error: 'Invalid path field' }, 400);
          return;
        }

        const packagePath = body.path;
        let command: string;
        let args: string[] = [];
        const type = body.type || (
          packagePath.endsWith('.deb') ? 'deb' :
          packagePath.endsWith('.exe') ? 'exe' :
          packagePath.endsWith('.apk') ? 'apk' : undefined
        );

        switch (type) {
          case 'deb':
            command = 'sudo';
            args = ['apt', 'install', '-y', packagePath];
            break;
          case 'exe':
            command = 'wine';
            args = [packagePath];
            break;
          case 'apk':
            command = 'adb';
            args = ['install', packagePath];
            break;
          default:
            // Try to run as executable
            command = packagePath;
        }

        const app = this.launcher.launch(command, {
          name: packagePath.split('/').pop() || 'package',
          args,
          workspace: -1,
        });

        this.sendJson(res, {
          ok: true,
          appId: app.id,
          name: app.name,
          pid: app.pid,
          packageType: type,
        });
      } catch (err) {
        this.sendError(res, err);
      }
      return;
    }

    if (await serveDashboard(req, res, pathname)) return;

    // The React dashboard that used to live at /app was removed with React; its
    // /app home already only forwarded to the chat. Keep that, so the phone's web
    // view and old bookmarks open the app instead of a "Not Found".
    if ((pathname === '/app' || pathname === '/app/') && (method === 'GET' || method === 'HEAD')) {
      res.writeHead(302, { Location: '/' });
      res.end();
      return;
    }

    this.sendJson(res, { error: 'Not Found' }, 404);
  }
}
