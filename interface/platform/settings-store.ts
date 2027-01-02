/**
 * The app's own settings: the ones every platform's interface shares.
 *
 * One file (`settings.json` in the user's data folder), one schema, one
 * validator. The web page, the browser extension and the phone apps' web view
 * all read and write it through /api/app-settings, so a choice made on one
 * device is what every other device of the same server shows.
 *
 * Only options that do something are listed. Each field says what it does and
 * where the effect is applied, and test/platform/settings.test.mjs checks that
 * every field has an effect consumer. Anything not in the schema is rejected
 * rather than stored, so the file cannot grow settings nothing reads.
 *
 * Saving is atomic and reports failure: a read-only folder produces an error
 * that says so (and the in-memory value is NOT changed), never a silent loss
 * or a crash. A damaged file falls back to defaults and is left in place until
 * the next successful save.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from '../../models && skills/core/atomic-write.js';
import { configFile } from './app-paths.js';
import { isAcceptableManifestUrl } from './update.js';

export interface AppSettings {
  appearance: {
    /** Draw the coral ring and glow behind every page. */
    ambient: boolean;
    /** The 3D look: slabs, keys and a room with depth (interface/depth.ts). Off gives the flat page. */
    depth: boolean;
    /** "system" follows the OS reduce-motion setting; "on" always slows the ring to a near-still; "off" never does. */
    reduceMotion: 'system' | 'on' | 'off';
  };
  chat: {
    /** Keep the conversation shown on the home page in this browser, so a reload does not empty it. */
    keepLocalHistory: boolean;
    /** The AI gives each chat a short name for what it is about (core/chat-tidy.ts). Never replaces one a person typed. */
    autoName: boolean;
    /** The AI merges quiet chats about the same thing into one. Each merge can be taken apart again. */
    autoMerge: boolean;
  };
  model: {
    /** Who answers: NeuroClaw's own network (raw bytes, no tokens), or Kimi. */
    brain: 'own' | 'kimi';
    /** Where the open model is downloaded to: the SSD, memory (gone when the app closes, downloaded again next time), or the SSD with memory when it is full. */
    store: 'auto' | 'ssd' | 'ram';
  };
  plugins: {
    /** The apps plugin (plugins/apps.ts): open and use installed apps by name. NEUROCLAW_APPS wins over this. */
    apps: boolean;
  };
  /** What of this computer the AI may use (models && skills/core/hardware-flags.ts). NEUROCLAW_HARDWARE wins over these. */
  hardware: {
    /** CPU threads for the AI's math. */
    cpu: 'auto' | '1' | '2' | '3' | '4' | '6' | '8' | '10' | '12' | '16';
    /** Only the Python quantizer looks at a GPU; the AI itself runs on the CPU. */
    gpu: 'auto' | 'off' | 'amd' | 'intel';
    /** MB of memory for keeping Kimi's islands loaded. */
    ram: 'auto' | 'off' | '1024' | '2048' | '4096' | '8192';
    /** The Rust kernels made for this CPU. */
    native: 'auto' | 'off';
  };
  terminal: {
    /** The Terminal page may open shells on this computer. Turned on on that page (interface/route-plugins/terminal-page.ts). */
    on: boolean;
  };
  sources: {
    /** Ask the AI to back its claims with source links (interface/sources.ts). Off hides the chips and stops asking. */
    show: boolean;
    /** A source link opens /source at the passage that supports the claim (or the part of the picture that matters), instead of the bare page. */
    focus: boolean;
  };
  updates: {
    channel: 'stable' | 'beta';
    /** A git checkout on main updates itself: prepared in the background, in at the next start (scripts/self-update.mjs). */
    automatic: boolean;
    /** Check for a newer release on its own when Settings opens. Off by default: it contacts the update address. */
    checkAutomatically: boolean;
    /** Where release-manifest.json is published. Empty means never check. */
    manifestUrl: string;
  };
}

export const DEFAULT_SETTINGS: AppSettings = {
  appearance: { ambient: true, depth: true, reduceMotion: 'system' },
  chat: { keepLocalHistory: true, autoName: false, autoMerge: false },
  model: { brain: 'own', store: 'auto' },
  plugins: { apps: false },
  hardware: { cpu: 'auto', gpu: 'auto', ram: 'auto', native: 'auto' },
  terminal: { on: false },
  sources: { show: true, focus: true },
  updates: { automatic: true, channel: 'stable', checkAutomatically: false, manifestUrl: 'https://github.com/zach909/my-ai/releases/latest/download/release-manifest.json' },
};

/** What each field is, for the settings page and for the effects test. */
export const SETTINGS_FIELDS = [
  { path: 'appearance.ambient', type: 'boolean', label: 'Ring and glow background', help: 'Turn off for a plain dark background (saves battery on phones).', effect: 'interface/ambient.ts: hides #nc-ambient' },
  { path: 'appearance.depth', type: 'boolean', label: '3D look', help: 'Messages, buttons and panels stand out in 3D and turn a little with the mouse. Turn off for the flat look.', effect: 'interface/depth.ts: html.nc-3d' },
  { path: 'appearance.reduceMotion', type: 'enum', values: ['system', 'on', 'off'], label: 'Reduce motion', help: 'System follows your device. On keeps the ring nearly still. Off keeps full motion.', effect: 'interface/ambient.ts: ring speed' },
  { path: 'chat.keepLocalHistory', type: 'boolean', label: 'Remember chats', help: 'Keeps your chats in the chat list. Turn off and every new chat starts incognito (memory only).', effect: 'interface/chat-list.ts: new chats start incognito' },
  { path: 'chat.autoName', type: 'boolean', label: 'Name chats by themselves', help: 'The AI gives each chat a short name once it has been quiet for a minute. A name you type is never replaced. Needs Kimi as the one who answers.', effect: 'interface/web-server.ts: tidyChatsInBackground' },
  { path: 'chat.autoMerge', type: 'boolean', label: 'Merge chats by themselves', help: 'Chats about the same thing become one once both have been quiet for an hour. You can take a merged chat apart again. Needs Kimi as the one who answers.', effect: 'interface/web-server.ts: tidyChatsInBackground' },
  { path: 'model.brain', type: 'enum', values: ['own', 'kimi'], label: 'Who answers', help: 'Your own network reads raw bytes, with no tokens, but it has not learned to hold a conversation yet. Kimi can, and uses its own word table.', effect: 'models && skills/core/open-model/open-brain.ts: chosenBrain' },
  { path: 'model.store', type: 'enum', values: ['auto', 'ssd', 'ram'], label: 'Where the AI is downloaded to', help: 'RAM keeps nothing on the SSD: the AI is downloaded again each time the app starts. Automatic uses the SSD, and RAM when the SSD is full.', effect: 'models && skills/core/open-model/open-brain.ts: modelStore' },
  { path: 'plugins.apps', type: 'boolean', label: 'Apps plugin', help: 'The AI can open the apps installed on this computer by name, and type and click in the ones it opened. It asks before each step. Takes effect the next time the app starts.', effect: 'models && skills/core/installed-apps.ts: appsPluginOn' },
  { path: 'hardware.cpu', type: 'enum', values: ['auto', '1', '2', '3', '4', '6', '8', '10', '12', '16'], label: 'CPU threads', help: 'How many CPU threads the AI uses. Automatic: all of them, at most 8.', effect: 'models && skills/core/hardware-flags.ts: modelThreads, meshThreads' },
  { path: 'hardware.gpu', type: 'enum', values: ['auto', 'off', 'amd', 'intel'], label: 'GPU', help: 'The AI has no GPU code yet and runs on the CPU. Off makes the Python quantizer ignore an NVIDIA card too; AMD and Intel make it plan for that maker\'s card.', effect: 'quantize/hardware.py: detect_hardware' },
  { path: 'hardware.ram', type: 'enum', values: ['auto', 'off', '1024', '2048', '4096', '8192'], label: 'Memory for loaded parts', help: 'Memory (MB) for keeping parts of the AI loaded, on top of what the AI itself needs.', effect: 'models && skills/core/hardware-flags.ts: islandRamMB' },
  { path: 'hardware.native', type: 'enum', values: ['auto', 'off'], label: 'Fast CPU code', help: 'The Rust code made for this CPU. Off uses the slower general code, with the same answers.', effect: 'models && skills/core/hardware-flags.ts: nativeOff' },
  { path: 'terminal.on', type: 'boolean', label: 'Terminal', help: 'A terminal in NeuroClaw, on this computer only. Off until you turn it on on the Terminal page.', effect: 'interface/route-plugins/terminal-page.ts: opens shells only when on' },
  { path: 'sources.show', type: 'boolean', label: 'Show sources', help: 'The AI backs what it says with links to the pages, files or pictures it used.', effect: 'interface/chat-page.ts HTML_TEMPLATE: asks for and draws [[source: ...]] chips' },
  { path: 'sources.focus', type: 'boolean', label: 'Open sources at the passage', help: 'A source link opens on the sentence that proves the point, highlighted, or crops a picture to the part that matters.', effect: 'interface/sources.ts: chip address (/source viewer)' },
  { path: 'updates.automatic', type: 'boolean', label: 'Update by itself', help: 'Gets a new version ready while NeuroClaw is open and starts it the next time you open NeuroClaw. If it does not start, the version before comes back.', effect: 'scripts/self-update.mjs: selfUpdateOn' },
  { path: 'updates.channel', type: 'enum', values: ['stable', 'beta'], label: 'Update channel', help: 'Stable only offers finished releases.', effect: 'interface/platform/update.ts' },
  { path: 'updates.checkAutomatically', type: 'boolean', label: 'Check for updates when Settings opens', help: 'Contacts the update address below. Nothing is downloaded or installed.', effect: 'interface/platform/settings-page.ts' },
  { path: 'updates.manifestUrl', type: 'url', label: 'Update address', help: 'Where the release manifest is published. Must be https (or local http). Empty turns update checks off.', effect: 'interface/platform/update.ts' },
] as const;

export class SettingsError extends Error {
  constructor(message: string, readonly status = 400, readonly field?: string) {
    super(message);
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function clone(s: AppSettings): AppSettings { return JSON.parse(JSON.stringify(s)); }

/**
 * Apply a partial change to settings. Unknown groups or fields, and values of
 * the wrong type, throw SettingsError naming the field. Returns a new object.
 */
export function applyPatch(current: AppSettings, patch: unknown): AppSettings {
  if (!isObj(patch)) throw new SettingsError('Send a JSON object of settings to change.');
  const next = clone(current);
  for (const [group, values] of Object.entries(patch)) {
    if (!(group in DEFAULT_SETTINGS)) throw new SettingsError(`Unknown settings group "${group}".`, 400, group);
    if (!isObj(values)) throw new SettingsError(`"${group}" must be an object.`, 400, group);
    for (const [key, value] of Object.entries(values)) {
      const field = `${group}.${key}`;
      const spec = SETTINGS_FIELDS.find((f) => f.path === field);
      if (!spec) throw new SettingsError(`Unknown setting "${field}".`, 400, field);
      if (spec.type === 'boolean') {
        if (typeof value !== 'boolean') throw new SettingsError(`${spec.label} must be on or off.`, 400, field);
      } else if (spec.type === 'enum') {
        if (typeof value !== 'string' || !(spec.values as readonly string[]).includes(value)) throw new SettingsError(`${spec.label} must be one of: ${spec.values.join(', ')}.`, 400, field);
      } else if (spec.type === 'url') {
        if (typeof value !== 'string' || value.length > 500) throw new SettingsError(`${spec.label} must be text under 500 characters.`, 400, field);
        const v = value.trim();
        if (v !== '' && !isAcceptableManifestUrl(v)) throw new SettingsError(`${spec.label} must start with https:// (or be a local http:// address).`, 400, field);
        (next as unknown as Record<string, Record<string, unknown>>)[group][key] = v;
        continue;
      }
      (next as unknown as Record<string, Record<string, unknown>>)[group][key] = value;
    }
  }
  return next;
}

/** Fill gaps and drop anything invalid from whatever was on disk. Never throws. */
export function normalize(raw: unknown): AppSettings {
  let out = clone(DEFAULT_SETTINGS);
  if (!isObj(raw)) return out;
  // Apply field by field so one bad value does not discard the good ones.
  for (const [group, values] of Object.entries(raw)) {
    if (!isObj(values)) continue;
    for (const [key, value] of Object.entries(values)) {
      try { out = applyPatch(out, { [group]: { [key]: value } }); } catch { /* keep the default for this field */ }
    }
  }
  return out;
}

export interface SaveResult { ok: boolean; error: string | null; file: string }

export class SettingsStore {
  private cache: AppSettings | null = null;
  lastSave: SaveResult = { ok: true, error: null, file: '' };

  constructor(private readonly fileOverride?: string) {}

  get file(): string {
    return configFile('settings.json', this.fileOverride ?? process.env.NEUROCLAW_SETTINGS_FILE).write;
  }

  load(): AppSettings {
    if (this.cache) return clone(this.cache);
    const { read } = configFile('settings.json', this.fileOverride ?? process.env.NEUROCLAW_SETTINGS_FILE);
    let raw: unknown = null;
    try { if (existsSync(read)) raw = JSON.parse(readFileSync(read, 'utf8')); } catch { raw = null; }
    this.cache = normalize(raw);
    return clone(this.cache);
  }

  /** Validate, write atomically, and only then remember. Throws SettingsError (400 bad input, 500 cannot save). */
  update(patch: unknown): AppSettings {
    const next = applyPatch(this.load(), patch);
    const file = this.file;
    try {
      writeJsonAtomic(file, next);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      const why = code === 'EACCES' || code === 'EROFS' || code === 'EPERM'
        ? `${path.dirname(file)} is not writable for this user`
        : code === 'ENOSPC' ? 'the disk is full' : err instanceof Error ? err.message : String(err);
      this.lastSave = { ok: false, error: `Settings were not saved: ${why}.`, file };
      throw new SettingsError(this.lastSave.error!, 500);
    }
    this.lastSave = { ok: true, error: null, file };
    this.cache = next;
    return clone(next);
  }

  /** Forget the cached copy so the next load reads the file again (tests, and a restart in miniature). */
  reset(): void { this.cache = null; }
}

let shared: SettingsStore | null = null;
export function sharedSettings(): SettingsStore {
  if (!shared) shared = new SettingsStore();
  return shared;
}
export function resetSharedSettings(): void { shared = null; }

