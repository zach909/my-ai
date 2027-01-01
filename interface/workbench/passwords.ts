/**
 * The password keeper: the owner's logins, encrypted on this computer, filled in for them, and never shown to the AI.
 *
 *   - Stored in <data>/passwords.vault with core/vault.ts (AES-256-GCM, a key from the owner's passphrase through
 *     scrypt, fails closed). The passphrase is typed by the owner (POST /api/passwords {action:"unlock"}, or
 *     NEUROCLAW_PASSWORDS_PASSPHRASE) and kept only in this process's memory; the keeper locks itself after
 *     LOCK_AFTER_MS without use, and on "lock".
 *   - The AI sees sites and user names only. Its tools are password_list, password_fill (types the login into a window
 *     whose title names the site, so a look-alike window gets nothing) and password_new (makes a strong password and
 *     saves it). No tool returns a password. Any saved password that turns up in text the model would see (a tool
 *     result, a page it fetched) is blanked out (redactSecrets), wherever it came from.
 *   - What the detector finds in the owner's own messages is kept here too (keepTyped). While the keeper is locked it
 *     waits in <keeper>.inbox, encrypted so that only the unlocked keeper can read it.
 *   - Filling types into another program, so it goes through the tool gate as a risky tool and waits for the owner,
 *     unless they allowed it.
 *
 * Node built-ins and this repository's own modules only.
 */
import { createCipheriv, createDecipheriv, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, randomInt, type KeyObject } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { findSecrets, hideFound, hideSecrets, passwordDetectorOn } from '../../models && skills/core/password-detector.js';
import { writeFileAtomic } from '../../models && skills/core/atomic-write.js';
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { Vault, VaultError } from '../../models && skills/core/vault.js';
import { dataRoot } from '../platform/app-paths.js';
import type { AgentTool, ToolContext } from './agent-tools.js';

export interface Login { id: string; site: string; username: string; password: string; notes?: string; created: string; updated: string }
/** `inboxKey`: opens what was found while the keeper was locked. It is only ever inside the encrypted file. */
interface Store { logins: Login[]; inboxKey?: string }
/** A password the detector found in what the owner typed, on its way into the keeper. */
export interface FoundLogin { id: string; site: string; username: string; password: string; found: string }
/** saved: in the keeper. sealed: the keeper is locked, so it waits encrypted beside it. setup: there is no keeper yet, nothing was kept. */
export interface KeptResult { state: 'none' | 'saved' | 'sealed' | 'setup'; kept: Array<{ id: string; site: string }> }

export const LOCK_AFTER_MS = 15 * 60_000;
export const MAX_LOGINS = 2000;
export const vaultFile = (): string => process.env.NEUROCLAW_PASSWORDS_FILE ? path.resolve(process.env.NEUROCLAW_PASSWORDS_FILE) : path.join(dataRoot(), 'passwords.vault');

/** A site as the keeper files it: the host name, lower case, without "www." (a full address is cut down to that). */
export function siteOf(s: unknown): string {
  let t = String(s ?? '').trim().toLowerCase();
  if (!t) return '';
  try { if (/^[a-z][a-z0-9+.-]*:\/\//.test(t)) t = new URL(t).hostname; } catch { /* plain name */ }
  return t.replace(/^www\./, '').replace(/[/?#].*$/, '').replace(/[^a-z0-9.-]/g, '').slice(0, 120);
}

const SETS = { lower: 'abcdefghijkmnopqrstuvwxyz', upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ', digit: '23456789', symbol: '!@#$%^&*-_=+?' };
/** A strong random password: at least one of each kind, from the system's own random source. */
export function makePassword(length = 20, symbols = true): string {
  const n = Math.min(128, Math.max(12, Math.floor(length) || 20));
  const sets = symbols ? [SETS.lower, SETS.upper, SETS.digit, SETS.symbol] : [SETS.lower, SETS.upper, SETS.digit];
  const all = sets.join('');
  const out = sets.map(s => s[randomInt(s.length)]);
  while (out.length < n) out.push(all[randomInt(all.length)]);
  for (let i = out.length - 1; i > 0; i--) { const j = randomInt(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out.join('');
}

const INBOX_INFO = Buffer.from('neuroclaw-passwords-inbox');
const inboxAesKey = (mine: KeyObject, theirs: KeyObject): Buffer => Buffer.from(hkdfSync('sha256', diffieHellman({ privateKey: mine, publicKey: theirs }), Buffer.alloc(0), INBOX_INFO, 32));
/** Locked with the inbox's public key: only the key inside the encrypted keeper opens it again. */
function sealFor(publicKey: string, item: FoundLogin): string {
  const once = generateKeyPairSync('x25519'), iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', inboxAesKey(once.privateKey, createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' })), iv);
  // Padded, so its length says nothing about the password's.
  const text = JSON.stringify(item), data = Buffer.concat([c.update(text.padEnd(Math.ceil((text.length + 1) / 512) * 512), 'utf8'), c.final()]);
  return [once.publicKey.export({ format: 'der', type: 'spki' }), iv, c.getAuthTag(), data].map(b => b.toString('base64')).join('.');
}
function openSealed(privateKey: string, line: string): FoundLogin {
  const [from, iv, tag, data] = line.split('.').map(b => Buffer.from(b, 'base64'));
  const d = createDecipheriv('aes-256-gcm', inboxAesKey(createPrivateKey({ key: Buffer.from(privateKey, 'base64'), format: 'der', type: 'pkcs8' }), createPublicKey({ key: from, format: 'der', type: 'spki' })), iv);
  d.setAuthTag(tag);
  return JSON.parse(Buffer.concat([d.update(data), d.final()]).toString('utf8')) as FoundLogin;
}

export class PasswordKeeper {
  private vault: Vault<Store> | null = null;
  private cache: Store | null = null;
  private timer: NodeJS.Timeout | null = null;
  constructor(private readonly file: () => string = vaultFile, private readonly lockAfterMs = LOCK_AFTER_MS) {}

  get unlocked(): boolean { return this.vault !== null; }
  exists(): boolean { return new Vault<Store>(this.file(), 'x'.repeat(12), 'neuroclaw-passwords', () => ({ logins: [] })).exists(); }

  /** Opens the keeper with the owner's passphrase. A wrong one throws and leaves it locked. */
  unlock(passphrase: string): void {
    const v = new Vault<Store>(this.file(), passphrase, 'neuroclaw-passwords', () => ({ logins: [] }));
    const store = v.read();
    if (!Array.isArray(store.logins)) throw new VaultError('The password file is not a password file.');
    this.vault = v;
    this.cache = store;
    this.takeInbox();
    this.touch();
  }

  // ── What was found while it was locked: <keeper>.inbox, a public key on the first line and one sealed login on each other line. ──
  private inboxFile(): string { return `${this.file()}.inbox`; }
  private inbox(): { key: string; lines: string[] } | null {
    if (!existsSync(this.inboxFile())) return null;
    const [key, ...lines] = readFileSync(this.inboxFile(), 'utf8').split('\n').filter(Boolean);
    return key ? { key, lines } : null;
  }
  private writeInbox(key: string, lines: string[]): void { writeFileAtomic(this.inboxFile(), [key, ...lines].join('\n') + '\n'); }
  /** On unlocking: what waited goes into the keeper. A line that does not open stays where it is. */
  private takeInbox(): void {
    const s = this.cache!;
    let key = s.inboxKey;
    const box = this.inbox();
    if (!key) key = generateKeyPairSync('x25519').privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
    const pub = createPublicKey(createPrivateKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'pkcs8' })).export({ format: 'der', type: 'spki' }).toString('base64');
    let logins = s.logins;
    const left: string[] = [];
    for (const line of box?.lines ?? []) { try { logins = this.withFound(logins, openSealed(key, line)); } catch { left.push(line); } }
    if (key !== s.inboxKey || logins !== s.logins) this.save({ ...s, logins, inboxKey: key });
    // Emptied only after the keeper has them.
    if (!box || box.key !== pub || left.length !== box.lines.length) this.writeInbox(pub, left);
  }
  /** Never writes over a login: another password under the same name gets a name of its own ("wifi-2"). */
  private withFound(logins: Login[], f: FoundLogin): Login[] {
    if (logins.some(l => l.password === f.password) || logins.length >= MAX_LOGINS) return logins;
    let site = f.site;
    for (let n = 2; logins.some(l => l.site === site && l.username === f.username); n++) site = `${f.site}-${n}`;
    return [...logins, { id: f.id, site, username: f.username, password: f.password, notes: 'Found in a message you typed.', created: f.found, updated: f.found }];
  }
  /** Keep what was found in the owner's words. Needs no passphrase once there is a keeper: while it is locked they wait sealed. */
  keepFound(found: FoundLogin[]): KeptResult {
    if (!found.length) return { state: 'none', kept: [] };
    if (!this.unlocked && process.env.NEUROCLAW_PASSWORDS_PASSPHRASE) this.store();
    if (this.unlocked) {
      const s = this.store();
      const logins = found.reduce((all, f) => this.withFound(all, f), s.logins);
      if (logins !== s.logins) this.save({ ...s, logins });
      return { state: 'saved', kept: found.flatMap(f => logins.filter(l => l.id === f.id || l.password === f.password).slice(0, 1).map(l => ({ id: l.id, site: l.site }))) };
    }
    const box = this.inbox();
    if (!box) return { state: 'setup', kept: [] };
    if (box.lines.length + found.length > MAX_LOGINS) throw new Error('Too many passwords are waiting. Unlock the password keeper first.');
    this.writeInbox(box.key, [...box.lines, ...found.map(f => sealFor(box.key, f))]);
    return { state: 'sealed', kept: found.map(f => ({ id: f.id, site: f.site })) };
  }
  lock(): void {
    this.vault = null;
    this.cache = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  private touch(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.lock(), this.lockAfterMs);
    this.timer.unref?.();
  }
  private store(): Store {
    if (!this.vault || !this.cache) {
      const env = process.env.NEUROCLAW_PASSWORDS_PASSPHRASE;
      if (env) this.unlock(env); else throw new VaultError('The password keeper is locked. The owner unlocks it in the app.', 423);
    }
    this.touch();
    return this.cache!;
  }
  private save(s: Store): void { this.vault!.write(s); this.cache = s; }

  /** Sites and user names, never passwords. */
  list(): Array<{ id: string; site: string; username: string; updated: string }> {
    return this.store().logins.map(l => ({ id: l.id, site: l.site, username: l.username, updated: l.updated }));
  }
  add(raw: { site?: unknown; username?: unknown; password?: unknown; notes?: unknown }): { id: string; site: string; username: string } {
    const s = this.store();
    const site = siteOf(raw.site), username = String(raw.username ?? '').trim().slice(0, 200), password = String(raw.password ?? '');
    if (!site) throw new Error('A login needs a site.');
    if (!password || password.length > 1000) throw new Error('A login needs a password (at most 1000 characters).');
    const now = new Date().toISOString();
    const old = s.logins.find(l => l.site === site && l.username === username);
    const login: Login = { id: old?.id ?? randomBytes(6).toString('hex'), site, username, password, ...(raw.notes ? { notes: String(raw.notes).slice(0, 1000) } : {}), created: old?.created ?? now, updated: now };
    const logins = [...s.logins.filter(l => l !== old), login];
    if (logins.length > MAX_LOGINS) throw new Error(`The keeper holds at most ${MAX_LOGINS} logins.`);
    this.save({ ...s, logins });
    return { id: login.id, site, username };
  }
  remove(id: string): boolean {
    const s = this.store();
    const logins = s.logins.filter(l => l.id !== id);
    if (logins.length === s.logins.length) return false;
    this.save({ ...s, logins });
    return true;
  }
  /** The one place a password leaves the keeper: to be typed or copied for the owner. Never to the model. */
  secretFor(site: string, username?: string): Login | null {
    const want = siteOf(site);
    const all = this.store().logins.filter(l => l.site === want || want.endsWith('.' + l.site));
    return (username ? all.find(l => l.username === username) : all[0]) ?? null;
  }
  /** Every saved password, for blanking out (only while unlocked; a locked keeper blanks nothing, and holds nothing). */
  secrets(): string[] { return this.cache ? this.cache.logins.map(l => l.password).filter(p => p.length >= 6) : []; }
}

let shared: PasswordKeeper | null = null;
export const sharedKeeper = (): PasswordKeeper => (shared ??= new PasswordKeeper());

/** NEUROCLAW_PASSWORD_SAVE=off: passwords found in what the owner types are hidden and not kept. */
export const savesFound = (env: NodeJS.ProcessEnv = process.env): boolean => passwordDetectorOn(env) && !/^(0|off|false|no)$/i.test((env.NEUROCLAW_PASSWORD_SAVE ?? '').trim());

const NOT_A_NAME = new Set('my the a an our your his her their new old is was for to on of and or use this that it here with as in at password passwords passcode passphrase pin code key token secret api access login'.split(' '));
/**
 * The passwords in what the owner typed, each with a name to find it by: "my wifi password is ..." is wifi, "password for
 * github.com: ..." is github.com, DB_PASSWORD is db. One-time codes are left out: they are worth nothing a minute later.
 */
export function loginsIn(text: string, now = new Date()): FoundLogin[] {
  const found = findSecrets(text);
  // Names are taken from the text without its passwords, so a password never becomes a name.
  const clean = (t: string): string => hideSecrets(t, findSecrets(t)).text.replace(/\[\w+ hidden\]/g, ' ');
  const who = /\b(?:user ?name|user|login|e-?mail|account)(?: name)?\s*(?:is|:|=)\s*([^\s,;]{2,100})/i.exec(clean(text))?.[1] ?? /[\w.+-]{1,64}@[\w-]+(?:\.[\w-]+)+/.exec(clean(text))?.[0] ?? '';
  return found.flatMap((f, i) => {
    const line = text.slice(Math.max(found[i - 1]?.end ?? 0, f.start - 200), f.start), before = line.slice(line.lastIndexOf('\n', line.length - 5) + 1);
    const after = text.slice(f.end, Math.min(found[i + 1]?.start ?? text.length, f.end + 80)).split('\n')[0];
    if (f.kind === 'code' && /verif|log-?in|sign-?in|auth|one[- ]time|2fa|otp|confirm|cv[vc]|security/i.test(`${before} ${after}`)) return [];
    const url = /:\/\/([^\s:@/]*):$/.exec(before), host = url ? /^@([^\s/:?#]+)/.exec(after)?.[1] : undefined;
    const named = host
      ?? /\b(?:for|to|on|of)\s+((?:(?:my|the|our)\s+)?[\w.-]+)/i.exec(before)?.[1]
      ?? /([\w.-]+?)[ _-]+(?:api[ _-]?key|access[ _-]?(?:key|token|code)|secret|token|code|pass[ _-]?\w*|pwd|pin)\b[^\w]*(?:(?:is|was)\b)?[^\w]*$/i.exec(before)?.[1]
      ?? /\b(?:is|as)\s+(?:my|the|our)\s+(?:new\s+|old\s+)?([\w.-]+)\s+(?:pass|pin|code|login)/i.exec(after)?.[1]
      ?? /^\s+(?:for|on|to)\s+((?:(?:my|the|our)\s+)?[\w.-]+)/i.exec(after)?.[1] ?? '';
    const name = siteOf(clean(named).trim().replace(/^(?:my|the|our)\s+/i, '')).replace(/^[.-]+|[.-]+$/g, '');
    return [{ id: randomBytes(6).toString('hex'), site: name && !NOT_A_NAME.has(name) ? name : `${f.kind.toLowerCase()}-${now.toISOString().slice(0, 10)}`, username: (url?.[1] || who).slice(0, 200), password: text.slice(f.start, f.end), found: now.toISOString() }];
  });
}

/** Keeps the passwords in what the owner typed. Never throws, and never for anybody but the owner. */
export function keepTyped(text: string, keeper: PasswordKeeper = sharedKeeper()): KeptResult {
  if (!text || !savesFound() || !isOwnerOrAdmin()) return { state: 'none', kept: [] };
  try { return keeper.keepFound(loginsIn(text)); } catch { return { state: 'none', kept: [] }; }
}

/** Blanks every saved password, and what is surely another password or key (core/password-detector.ts), out of a text the model is about to see. */
export function redactSecrets(text: string, keeper: PasswordKeeper | null = shared): string {
  if (!text) return text;
  let out = text;
  for (const s of keeper?.secrets() ?? []) if (out.includes(s)) out = out.split(s).join('[password hidden]');
  return hideFound(out);
}

/** What the fill tool needs from the desktop (models && skills/core/desktop/backends.ts). */
export interface FillDesktop { listWindows(): Promise<Array<{ id: string; title: string }>>; typeInto(id: string, text: string): Promise<void> }

/**
 * Whether a window may get a site's login: its title must name the site (its host, or the host's main name such as
 * "github" for github.com). A window that does not is refused, which is what stops a look-alike page getting it.
 */
export function windowNamesSite(title: string, site: string): boolean {
  const t = title.toLowerCase();
  if (t.includes(site)) return true;
  const parts = site.split('.');
  const main = parts.length >= 2 ? parts[parts.length - 2] : parts[0];
  return main.length >= 4 && new RegExp(`(^|[^a-z0-9])${main.replace(/[^a-z0-9-]/g, '')}([^a-z0-9]|$)`).test(t);
}

export function passwordTools(deps: { keeper?: () => PasswordKeeper; desktop?: () => Promise<FillDesktop | null> } = {}): AgentTool[] {
  const keeper = deps.keeper ?? sharedKeeper;
  const desktop = deps.desktop ?? (async () => {
    const { selectBackend } = await import('../../models && skills/core/desktop/backends.js');
    return selectBackend() as unknown as FillDesktop;
  });
  const guarded = async (ctx: ToolContext, tool: string, target: string, fn: () => Promise<string> | string): Promise<string> => {
    const out = await ctx.runTool<string>({ tool, target, agent: ctx.agent }, fn);
    return out.ok ? String(out.value ?? '') : `[not done] ${out.error ?? 'The tool did not run.'}`;
  };
  const locked = (e: unknown) => (e instanceof VaultError ? `[not done] ${e.message}` : `[not done] ${(e as Error).message}`);
  return [
    {
      name: 'password_list', permission: 'passwords',
      description: 'The sites and user names in the owner\'s password keeper (never the passwords).',
      parameters: { type: 'object', properties: {} },
      async run(_a, ctx) {
        return guarded(ctx, 'passwords', 'list', () => {
          try { const l = keeper().list(); return l.length ? l.map(x => `${x.site}  ${x.username || '(no user name)'}`).join('\n') : 'No logins saved.'; } catch (e) { return locked(e); }
        });
      },
    },
    {
      name: 'password_fill', permission: 'fill',
      description: 'Type the owner\'s saved login for a site into a window (from the desktop window list). The window\'s title must name the site. You never see the password. mode: "password" (default), "username", or "both" (user name, Tab, password).',
      parameters: { type: 'object', required: ['site', 'window'], properties: { site: { type: 'string' }, window: { type: 'string', description: 'The window id' }, username: { type: 'string' }, mode: { type: 'string', enum: ['password', 'username', 'both'] } } },
      async run(a, ctx) {
        const site = siteOf(a.site), win = String(a.window ?? '');
        return guarded(ctx, 'fill', `${site} -> window ${win}`, async () => {
          let login: Login | null;
          try { login = keeper().secretFor(site, typeof a.username === 'string' && a.username ? a.username : undefined); } catch (e) { return locked(e); }
          if (!login) return `[not done] No saved login for ${site}.`;
          const d = await desktop();
          if (!d) return '[not done] No desktop to type into here.';
          const w = (await d.listWindows()).find(x => x.id === win);
          if (!w) return `[not done] No window ${win}.`;
          if (!windowNamesSite(w.title, login.site)) return `[not done] That window ("${w.title.slice(0, 80)}") does not name ${login.site}, so the login was not typed into it.`;
          const mode = a.mode === 'username' || a.mode === 'both' ? a.mode : 'password';
          const text = mode === 'username' ? login.username : mode === 'both' ? `${login.username}\t${login.password}` : login.password;
          await d.typeInto(win, text);
          return `Filled the ${mode === 'both' ? 'user name and password' : mode} for ${login.site}${login.username ? ` (${login.username})` : ''}.`;
        });
      },
    },
    {
      name: 'password_new', permission: 'passwords',
      description: 'Make a strong new password for a site and save it in the keeper (you do not see it). Then fill it with password_fill.',
      parameters: { type: 'object', required: ['site'], properties: { site: { type: 'string' }, username: { type: 'string' }, length: { type: 'integer' }, symbols: { type: 'boolean' } } },
      async run(a, ctx) {
        const site = siteOf(a.site);
        return guarded(ctx, 'passwords', `new ${site}`, () => {
          try {
            const r = keeper().add({ site, username: a.username, password: makePassword(Number(a.length) || 20, a.symbols !== false) });
            return `Saved a new password for ${r.site}${r.username ? ` (${r.username})` : ''}. Fill it with password_fill.`;
          } catch (e) { return locked(e); }
        });
      },
    },
  ];
}
