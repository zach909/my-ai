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
 *   - Filling types into another program, so it goes through the tool gate as a risky tool and waits for the owner,
 *     unless they allowed it.
 *
 * Node built-ins and this repository's own modules only.
 */
import { randomBytes, randomInt } from 'node:crypto';
import path from 'node:path';
import { hideFound } from '../../models && skills/core/password-detector.js';
import { Vault, VaultError } from '../../models && skills/core/vault.js';
import { dataRoot } from '../platform/app-paths.js';
import type { AgentTool, ToolContext } from './agent-tools.js';

export interface Login { id: string; site: string; username: string; password: string; notes?: string; created: string; updated: string }
interface Store { logins: Login[] }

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
    this.touch();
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
    this.save({ logins });
    return { id: login.id, site, username };
  }
  remove(id: string): boolean {
    const s = this.store();
    const logins = s.logins.filter(l => l.id !== id);
    if (logins.length === s.logins.length) return false;
    this.save({ logins });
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
